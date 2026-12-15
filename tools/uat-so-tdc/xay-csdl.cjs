/**
 * Builds an EMPTY, seeded database for the sample data of SPEC 7.3 (Task 103): `prisma db push`, then the statements
 * of the migrations that `db push` does not make (functions, triggers, partial and expression indexes, check
 * constraints, data rows), then the repository's seeds. Same steps as `seed.cjs` (the milestone-1 UAT database), minus
 * its people and its sample set: `gieo-du-lieu.cjs` writes its own. `prisma migrate deploy` cannot build an empty
 * database in this repository (the first migration alters a table no migration creates).
 *
 * Used by `gieo-du-lieu.cjs`; also runnable alone:
 *   node tools/uat-so-tdc/xay-csdl.cjs            new database (refused when it exists)
 *   node tools/uat-so-tdc/xay-csdl.cjs --recreate drop that one database first
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const L = require('./lib.cjs');

const PRISMA = path.join(L.BACKEND, 'node_modules/prisma/build/index.js');
const TSNODE = path.join(L.BACKEND, 'node_modules/ts-node/dist/bin.js');

function run(db, label, argv, env = {}) {
  const r = spawnSync(process.execPath, argv, {
    cwd: L.BACKEND,
    env: { ...process.env, ...env, DATABASE_URL: db.url },
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (r.status !== 0) {
    console.error(`${label} FAILED (exit ${r.status})\n${`${r.stdout}\n${r.stderr}`.slice(-4000)}`);
    process.exit(1);
  }
  console.log(`ok  ${label}`);
  return r.stdout;
}

/** Splits a migration into statements: comments dropped, quotes and dollar quotes kept whole. */
function statements(sql) {
  const out = [];
  let cur = '';
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (c === '-' && sql[i + 1] === '-') {
      const e = sql.indexOf('\n', i);
      i = e < 0 ? sql.length : e;
    } else if (c === '/' && sql[i + 1] === '*') {
      const e = sql.indexOf('*/', i + 2);
      i = e < 0 ? sql.length : e + 2;
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === c) {
          if (sql[j + 1] === c) j += 2;
          else break;
        } else j += 1;
      }
      cur += sql.slice(i, j + 1);
      i = j + 1;
    } else if (c === '$' && /^\$[A-Za-z_]*\$/.test(sql.slice(i))) {
      const tag = /^\$[A-Za-z_]*\$/.exec(sql.slice(i))[0];
      const e = sql.indexOf(tag, i + tag.length);
      cur += sql.slice(i, e + tag.length);
      i = e + tag.length;
    } else if (c === ';') {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      i += 1;
    } else {
      cur += c;
      i += 1;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** The statements of the migrations that add what `db push` does not. Nothing that removes what `db push` made. */
async function replayMigrations(db, pg) {
  const pushed = {
    indexes: new Set((await pg.query(`SELECT indexname AS n FROM pg_indexes WHERE schemaname = 'public'`)).rows.map((r) => r.n)),
    constraints: new Set((await pg.query(`SELECT conname AS n FROM pg_constraint`)).rows.map((r) => r.n)),
  };
  const name = (s, re) => re.exec(s)?.[1];
  const wanted = (s) => {
    if (/^(CREATE (OR REPLACE |EXTENSION |TRIGGER |CONSTRAINT TRIGGER |UNIQUE INDEX |INDEX |SEQUENCE |VIEW |POLICY )|DROP (TRIGGER|FUNCTION) |INSERT INTO )/i.test(s)) return true;
    if (/^DO /i.test(s)) return !/DROP (TABLE|COLUMN)/i.test(s);
    if (/^DROP INDEX /i.test(s)) return !pushed.indexes.has(name(s, /EXISTS\s+(?:"?public"?\.)?"?([A-Za-z0-9_]+)/i) ?? name(s, /INDEX\s+(?:CONCURRENTLY\s+)?"?([A-Za-z0-9_]+)/i));
    if (/^ALTER TABLE /i.test(s)) {
      if (/ADD CONSTRAINT "?[A-Za-z0-9_]+"? (CHECK|EXCLUDE)|ENABLE ROW LEVEL|FORCE ROW LEVEL/i.test(s)) return true;
      const dropped = name(s, /DROP CONSTRAINT (?:IF EXISTS )?"?([A-Za-z0-9_]+)/i);
      return !!dropped && !pushed.constraints.has(dropped);
    }
    return false;
  };
  const root = path.join(L.BACKEND, 'prisma/migrations');
  const failures = [];
  let done = 0;
  // Already there (made by db push or by an earlier migration): not a failure.
  const harmless = new Set(['42P07', '42710', '42701', '42723', '23505', '42P06']);
  for (const migration of fs.readdirSync(root).sort()) {
    const sqlFile = path.join(root, migration, 'migration.sql');
    if (!fs.existsSync(sqlFile)) continue;
    for (const s of statements(fs.readFileSync(sqlFile, 'utf8')).filter(wanted)) {
      try {
        await pg.query(s.replace(/\bCONCURRENTLY\b/i, ''));
        done += 1;
      } catch (err) {
        if (!harmless.has(err.code)) failures.push({ migration, code: err.code, message: String(err.message).slice(0, 160), statement: s.replace(/\s+/g, ' ').slice(0, 160) });
      }
    }
  }
  fs.mkdirSync(L.OUT, { recursive: true });
  fs.writeFileSync(path.join(L.OUT, `migration-replay-${db.name}.json`), JSON.stringify(failures, null, 1));
  console.log(`ok  replayed ${done} statements of the migrations; ${failures.length} failed (listed in ${L.OUT})`);
  return failures;
}

async function exists(db) {
  const pg = await L.connect(db.adminUrl);
  try {
    return (await pg.query('SELECT 1 FROM pg_database WHERE datname = $1', [db.name])).rowCount > 0;
  } finally {
    await pg.end();
  }
}

/** Creates the database (dropping it first when `recreate`) and fills it. `db` comes from `L.database()`. */
async function build(db, { recreate = false } = {}) {
  const admin = await L.connect(db.adminUrl);
  const there = (await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [db.name])).rowCount > 0;
  if (there && !recreate) {
    await admin.end();
    L.refuse(`${db.name} exists: pass --recreate to build it again`);
  }
  // db.name matched ^pc02_uat_[a-z0-9_]+$ in L.database().
  if (there) await admin.query(`DROP DATABASE "${db.name}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${db.name}"`);
  await admin.end();
  console.log(`ok  database ${db.name} created`);
  run(db, 'prisma db push', [PRISMA, 'db', 'push']);
  const pg = await L.connect(db.url);
  await replayMigrations(db, pg);
  await pg.end();
  // The repository's seeds. The first administrator's password is generated, never printed and not used by the run.
  const ts = [TSNODE, '--transpile-only'];
  run(db, 'db:seed', [...ts, 'prisma/seed.ts'], { SEED_ADMIN_PASSWORD: `Seed-${randomBytes(24).toString('base64url')}!9a` });
  run(db, 'db:seed:features', [...ts, 'prisma/seed-feature-flags.ts']);
  run(db, 'db:seed:crimes', [...ts, 'prisma/seed-crimes-blhs2015.ts']);
  run(db, 'db:seed:quyen', [...ts, 'prisma/seed-quyen.ts']);
  run(db, 'seed document numbers', [...ts, 'prisma/seed-document-numbers.ts']);
}

module.exports = { build, exists, statements };

if (require.main === module) {
  // No default: the default database of lib.cjs is the milestone-1 UAT one, which `--recreate` would drop.
  if (!process.env.E2E_DB) L.refuse('set E2E_DB (postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_m73)');
  const db = L.database(process.env.E2E_DB);
  build(db, { recreate: process.argv.includes('--recreate') }).catch((err) => {
    console.error(`BUILD FAILED: ${String(err?.stack ?? err).split('\n').slice(0, 5).join('\n')}`);
    process.exit(1);
  });
}
