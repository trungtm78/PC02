/**
 * Builds the scratch database of baseline.cjs: a copy of pc02_uat_so_tdc_run (small, made by `db push` plus the
 * triggers of the migrations), brought to the schema of this checkout. Drops and creates ONLY pc02_uat_don_vi_base.
 *
 *   node uat/run/don-vi-baseline/prepare-db.cjs
 *
 * `prisma migrate deploy` cannot run on such a copy (it has no _prisma_migrations), so: the additive part of the
 * schema difference, the generated columns `db push` makes as plain ones, the four data migrations of 16/12/2026, and
 * the repository's document templates (production has them; the copy has none).
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const L = require('../../../tools/uat-so-tdc/lib.cjs');

const SOURCE = 'pc02_uat_so_tdc_run';
const db = L.database('postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_don_vi_base');
const MIGRATIONS = path.join(L.BACKEND, 'prisma/migrations');
const node = (argv) => {
  const r = spawnSync(process.execPath, argv, { cwd: L.BACKEND, env: { ...process.env, DATABASE_URL: db.url }, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`${argv.join(' ')}: ${r.stderr.slice(-1500)}`);
  return r.stdout;
};
const sqlOf = (name) => fs.readFileSync(path.join(MIGRATIONS, name, 'migration.sql'), 'utf8');
const split = (sql) => sql.replace(/^\s*--.*$/gm, '').split(/;\s*(?:\r?\n|$)/).map((s) => s.trim()).filter(Boolean);

(async () => {
  const admin = await L.connect(db.adminUrl);
  await admin.query(`DROP DATABASE IF EXISTS "${db.name}"`);
  await admin.query(`CREATE DATABASE "${db.name}" TEMPLATE "${SOURCE}"`);
  await admin.end();
  const pg = await L.connect(db.url);
  // Only what adds: the "DROP INDEX" lines of the difference are the partial and trigram indexes Prisma cannot describe.
  const diff = split(node(['node_modules/prisma/build/index.js', 'migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--script']));
  const adds = diff.filter((s) => /^(CREATE|ALTER TABLE)/.test(s) && !/\bDROP\b/.test(s));
  for (const s of adds) await pg.query(s);
  let generated = 0;
  for (const name of fs.readdirSync(MIGRATIONS).filter((m) => fs.existsSync(path.join(MIGRATIONS, m, 'migration.sql')) && sqlOf(m).includes('GENERATED ALWAYS'))) {
    const all = split(sqlOf(name));
    const made = all.filter((s) => s.includes('GENERATED ALWAYS'));
    for (const s of made) {
      const table = /ALTER TABLE\s+"?(\w+)"?/.exec(s)[1];
      const columns = [...s.matchAll(/ADD COLUMN (?:IF NOT EXISTS )?"(\w+)"/g)].map((m) => m[1]);
      for (const c of columns) await pg.query(`ALTER TABLE "${table}" DROP COLUMN IF EXISTS "${c}"`);
      await pg.query(s);
      generated += columns.length;
    }
    for (const s of all.filter((x) => /^CREATE (UNIQUE )?INDEX/.test(x))) await pg.query(s).catch((e) => { if (e.code !== '42P07') throw e; });
  }
  for (const name of fs.readdirSync(MIGRATIONS).filter((m) => m.startsWith('20261216'))) await pg.query(sqlOf(name));
  await pg.end();
  node(['node_modules/ts-node/dist/bin.js', '--transpile-only', 'prisma/seed-document-templates.ts']);
  console.log(`${db.name}: copied from ${SOURCE}; ${adds.length} additive statements; ${generated} generated columns; document templates seeded`);
})().catch((e) => { console.error(e); process.exit(1); });
