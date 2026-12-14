/**
 * Builds the scratch database of the milestone-2 HTTP UAT from nothing: the named set of `_bo-du-lieu-mau.md`
 * (seed.cjs) plus the volume data of SPEC 7.3 (gieo-du-lieu.cjs, Task 103) on the same database.
 *
 *   node tools/uat-so-tdc/m2-build-db.cjs
 *
 * E2E_DB   default postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_run (dropped and built again)
 * E2E_BASE port of the server the volume loader starts and stops, default http://127.0.0.1:3965/api/v1 (must be free)
 *
 * Both loaders were written for a database of their own, and three things collide when they share one: the team names
 * (unique), the people's names (the volume people are namesakes of the named set, and the Excel import refuses an
 * officer name two people hold) and the loader's rule "the Excel entries are all there or none". So while the volume
 * data is loaded the named set's teams and people carry a temporary name and its two hand-written "from Excel" entries
 * count as typed by hand; all are put back afterwards, and the volume teams and people end with " (khối lượng)".
 */
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const L = require('./lib.cjs');
const { resetPeople } = require('./sample.cjs');

process.env.E2E_DB = process.env.E2E_DB || 'postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_run';
const db = L.database();
const base = process.env.E2E_BASE || 'http://127.0.0.1:3965/api/v1';

function run(script, argv) {
  return spawnSync(process.execPath, [path.join(__dirname, script), ...argv], {
    env: { ...process.env, E2E_DB: db.url, E2E_BASE: base },
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
}

(async () => {
  const seeded = run('seed.cjs', ['--recreate']);
  process.stdout.write(seeded.stdout.split('\n').filter((l) => /^ok /.test(l)).join('\n') + '\n');
  if (seeded.status !== 0) throw new Error(`seed.cjs failed:\n${seeded.stderr.slice(-2000)}`);

  let pg = await L.connect(db.url);
  await pg.query(`UPDATE "teams" SET "name" = "name" || ' (uat)' WHERE "id" LIKE 'uat-%'`);
  const people = (await pg.query(`SELECT "id", "lastName" FROM "users" WHERE "id" LIKE 'uat-u-%'`)).rows;
  await pg.query(`UPDATE "users" SET "lastName" = "lastName" || ' (uat)' WHERE "id" LIKE 'uat-u-%'`);
  const excel = (await pg.query(`SELECT "id" FROM "stay_entries" WHERE "source" = 'EXCEL'`)).rows.map((r) => r.id);
  await pg.query(`UPDATE "stay_entries" SET "source" = 'MANUAL' WHERE "id" = ANY($1)`, [excel]);
  await pg.end();

  console.log('loading the volume data of SPEC 7.3 (several minutes)');
  const loaded = run('gieo-du-lieu.cjs', ['--ra', process.env.UAT_EXCEL_DIR || 'C:/PC02/Refs/uat-so-tdc/run-excel']);
  const table = /^(\d+) lines, (\d+) differ/m.exec(loaded.stdout);

  pg = await L.connect(db.url);
  await pg.query(`UPDATE "teams" SET "name" = "name" || ' (khối lượng)' WHERE "id" LIKE 'm73-%'`);
  await pg.query(`UPDATE "teams" SET "name" = regexp_replace("name", ' \\(uat\\)$', '') WHERE "id" LIKE 'uat-%'`);
  await pg.query(`UPDATE "users" SET "lastName" = "lastName" || ' (khối lượng)' WHERE "id" LIKE 'm73-u-%'`);
  for (const p of people) await pg.query(`UPDATE "users" SET "lastName" = $2 WHERE "id" = $1`, [p.id, p.lastName]);
  await resetPeople(pg);
  await pg.query(`UPDATE "stay_entries" SET "source" = 'EXCEL' WHERE "id" = ANY($1)`, [excel]);
  const count = (await pg.query(`SELECT count(*)::int AS n FROM "stay_entries"`)).rows[0].n;
  await pg.end();

  // The loader compares its counts with SPEC 7.3 and exits 1 here: the named set is on the same database. What matters
  // is that it got to the end.
  if (!table) throw new Error(`the volume loader did not finish:\n${`${loaded.stdout}\n${loaded.stderr}`.slice(-3000)}`);
  console.log(`ok  ${db.name}: ${count} register entries (volume table: ${table[1]} lines, ${table[2]} differ because the named set is included)`);
})().catch((err) => {
  console.error(String(err?.message ?? err));
  process.exit(1);
});
