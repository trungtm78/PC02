/**
 * Builds the database of the milestone UAT of the suspension register and its sample data.
 *
 *   node tools/uat-so-tdc/seed.cjs              new database (refused when it already exists)
 *   node tools/uat-so-tdc/seed.cjs --recreate   drop that one database first
 *   node tools/uat-so-tdc/seed.cjs --reload     only put the sample data back
 *
 * E2E_DB  default postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_m1; host 127.0.0.1 and a name
 *         starting with pc02_uat_ are required, anything else is refused.
 * UAT_PASSWORD (optional) password of the test accounts, else generated.
 * UAT_ACCOUNTS_FILE (optional) default C:/PC02/Refs/uat-so-tdc/<database>.accounts.json, outside the repository.
 *
 * `prisma migrate deploy` cannot build an empty database in this repository (the first migration alters a table no
 * migration creates), so: `prisma db push`, then the statements of the migrations that `db push` does not make
 * (functions, triggers, partial and expression indexes, check constraints, data rows), then the repository's seeds.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const L = require('./lib.cjs');
const { loadSample } = require('./sample.cjs');

const args = new Set(process.argv.slice(2));
const db = L.database();
const file = L.accountsFile(db.name);
const PRISMA = path.join(L.BACKEND, 'node_modules/prisma/build/index.js');
const TSNODE = path.join(L.BACKEND, 'node_modules/ts-node/dist/bin.js');

function run(label, argv, env = {}) {
  const r = spawnSync(process.execPath, argv, {
    cwd: L.BACKEND,
    env: { ...process.env, ...env, DATABASE_URL: db.url },
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (r.status !== 0) {
    // The seeds print no password of ours; the database URL is the local default.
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
async function replayMigrations(pg) {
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

async function createDatabase() {
  const pg = await L.connect(db.adminUrl);
  const exists = (await pg.query('SELECT 1 FROM pg_database WHERE datname = $1', [db.name])).rowCount > 0;
  if (exists && !args.has('--recreate')) L.refuse(`${db.name} exists: pass --recreate to build it again, or --reload for the data only`);
  // db.name matched ^pc02_uat_[a-z0-9_]+$ above.
  if (exists) await pg.query(`DROP DATABASE "${db.name}" WITH (FORCE)`);
  await pg.query(`CREATE DATABASE "${db.name}"`);
  await pg.end();
  console.log(`ok  database ${db.name} created`);
}

/** Roles of the test accounts, the accounts and the teams. Stable ids, so a permission set-up survives a reload. */
async function createPeople(pg, password) {
  const bcrypt = L.fromBackend('bcrypt');
  const hash = await bcrypt.hash(password, 10);
  const admin = (await pg.query(`SELECT "id" FROM "roles" WHERE "name" = 'ADMIN'`)).rows[0]?.id;
  if (!admin) throw new Error('No ADMIN role: the repository seed did not run');
  await pg.query(`INSERT INTO "role_permissions" ("roleId","permissionId") SELECT $1, "id" FROM "permissions" ON CONFLICT DO NOTHING`, [admin]);
  const roleIds = { ADMIN: admin };
  for (const [key, keys] of [['officer', L.OFFICER_KEYS], ['leader', L.LEADER_KEYS]]) {
    roleIds[key] = `uat-role-${key}`;
    await pg.query(`INSERT INTO "roles" ("id","name","updatedAt") VALUES ($1,$1,now()) ON CONFLICT ("id") DO NOTHING`, [roleIds[key]]);
    await pg.query(`INSERT INTO "role_permissions" ("roleId","permissionId") SELECT $1, "id" FROM "permissions" WHERE "action" || ':' || "subject" = ANY($2) ON CONFLICT DO NOTHING`, [roleIds[key], keys]);
  }
  for (const t of Object.values(L.TEAMS)) {
    await pg.query(`INSERT INTO "teams" ("id","name","code","parentId","level","updatedAt") VALUES ($1,$2,$1,$3,$4,now()) ON CONFLICT ("id") DO NOTHING`, [t.id, t.name, t.parent, t.parent ? 1 : 0]);
  }
  for (const [label, [role, lastName, firstName]] of Object.entries(L.PEOPLE)) {
    await pg.query(
      `INSERT INTO "users" ("id","username","email","passwordHash","roleId","isActive","twoFaSetupRequired","firstName","lastName","phone","updatedAt")
       VALUES ($1,$2,$3,$4,$5,true,false,$6,$7,'0900000000',now())
       ON CONFLICT ("id") DO UPDATE SET "passwordHash" = EXCLUDED."passwordHash"`,
      [L.userId(label), L.username(label), `${label}@uat.local`, hash, roleIds[role], firstName, lastName],
    );
  }
}

function writeAccounts(password) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ database: db.name, password, accounts: Object.fromEntries(Object.keys(L.PEOPLE).map((label) => [label, L.username(label)])) }, null, 1));
  console.log(`ok  accounts written to ${file} (outside the repository)`);
}

async function build() {
  await createDatabase();
  run('prisma db push', [PRISMA, 'db', 'push']);
  let pg = await L.connect(db.url);
  await replayMigrations(pg);
  await pg.end();
  // The repository's seeds. The first administrator's password is generated, never printed and not used by the run.
  const ts = [TSNODE, '--transpile-only'];
  run('db:seed', [...ts, 'prisma/seed.ts'], { SEED_ADMIN_PASSWORD: `Seed-${randomBytes(24).toString('base64url')}!9a` });
  run('db:seed:features', [...ts, 'prisma/seed-feature-flags.ts']);
  run('db:seed:crimes', [...ts, 'prisma/seed-crimes-blhs2015.ts']);
  run('db:seed:quyen', [...ts, 'prisma/seed-quyen.ts']);
  run('seed document numbers', [...ts, 'prisma/seed-document-numbers.ts']);
  const password = L.newPassword();
  pg = await L.connect(db.url);
  await createPeople(pg, password);
  writeAccounts(password);
  return pg;
}

(async () => {
  const pg = args.has('--reload') ? await L.connect(db.url) : await build();
  await loadSample(pg);
  const count = async (sql) => Number((await pg.query(sql)).rows[0].n);
  const summary = {
    database: db.name,
    accounts: Object.keys(L.PEOPLE).length,
    teams: Object.keys(L.TEAMS).length,
    incidents: await count('SELECT count(*) n FROM "incidents"'),
    cases: await count('SELECT count(*) n FROM "cases"'),
    registerEntries: await count('SELECT count(*) n FROM "stay_entries"'),
    accused: await count('SELECT count(*) n FROM "stay_entry_accused"'),
    reviews: await count('SELECT count(*) n FROM "stay_entry_reviews"'),
    uniqueIndexesOfTheRegister: await count(`SELECT count(*) n FROM pg_indexes WHERE indexname LIKE 'stay_entries_one_active%'`),
    checkConstraintsOfTheRegister: await count(`SELECT count(*) n FROM pg_constraint WHERE contype = 'c' AND conrelid = 'stay_entries'::regclass`),
    stayDirectories: await count(`SELECT count(*) n FROM "directories" WHERE "type" LIKE 'STAY_%'`),
    staySettings: await count(`SELECT count(*) n FROM "system_settings" WHERE "key" ~ 'THOI_HIEU|RA_SOAT|PHUC_HOI'`),
    triggers: await count(`SELECT count(*) n FROM pg_trigger WHERE NOT tgisinternal`),
  };
  console.log(JSON.stringify(summary, null, 1));
  await pg.end();
})().catch((err) => {
  console.error(`SEED FAILED: ${String(err?.stack ?? err).split('\n').slice(0, 5).join('\n')}${err?.detail ? `\n${err.detail}` : ''}`);
  process.exit(1);
});
