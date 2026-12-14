/**
 * The "after the deploy" half of the baseline comparison (SDC-11-07..09, 11..16): the baseline harness
 * uat/run/so-tdc-baseline, unchanged, run against the milestone database, then compared with its "before" snapshot.
 *
 *   node tools/uat-so-tdc/run.cjs after       (recreates the database, starts both servers, runs this)
 *
 * The harness only accepts the database of its own "before" run, which is evidence and is not touched. So a copy is
 * written to the output folder with that guard and its relative paths pointed here; every other line is as committed.
 * AFTER_STEP=prepare only empties the record tables (the harness needs a database without records or default flows).
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const L = require('./lib.cjs');

const SOURCE = path.join(L.ROOT, 'uat/run/so-tdc-baseline');
const COPY = path.join(L.OUT, 'baseline-after');
const SCENARIOS = ['11-07', '11-08', '11-11', '11-12', '11-13', '11-14', '11-15', '11-16'];
const slash = (p) => p.replace(/\\/g, '/');

async function prepare(db) {
  const pg = await L.connect(db.url);
  await pg.query(`CREATE TEMP TABLE uat_keep_rules AS SELECT * FROM "deadline_rule_versions"`);
  await pg.query(`TRUNCATE "stay_entries", "stay_code_counters", "stay_import_batches", "petitions", "incidents", "cases" CASCADE`);
  await pg.query(`INSERT INTO "deadline_rule_versions" SELECT * FROM uat_keep_rules`);
  await pg.query(`UPDATE "deadline_rule_versions" SET "effectiveFrom" = '2026-01-01' WHERE "effectiveFrom" > '2026-01-01'`);
  await pg.query(`UPDATE "feature_flags" SET "enabled" = true WHERE "key" = 'stay-register'`);
  await pg.end();
  console.log('ok  record tables of the milestone database emptied for the baseline harness');
}

/** A copy of one harness file with the listed replacements, each of which must find its text. */
function copy(file, replacements) {
  let text = fs.readFileSync(path.join(SOURCE, file), 'utf8');
  for (const [from, to] of replacements) {
    if (!text.includes(from)) throw new Error(`${file}: "${from}" is not there any more`);
    text = text.split(from).join(to);
  }
  const target = path.join(COPY, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
}

/** Run tags and generated ids differ between two runs: they are replaced before comparing. */
const normal = (value) =>
  JSON.stringify(value, null, 1)
    ?.replace(/sdc-[0-9a-f]{8}/g, 'sdc-RUN')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, 'ID')
    .replace(/\bc[a-z0-9]{24}\b/g, 'ID')
    .replace(/(-|\()[0-9a-f]{8}\b/g, '$1RUN');

(async () => {
  const db = L.database();
  if (process.env.AFTER_STEP === 'prepare') return prepare(db);
  const base = process.env.E2E_BASE;
  const web = process.env.E2E_WEB;
  L.localHttp(base, 'E2E_BASE');
  L.localHttp(web, 'E2E_WEB');
  copy('lib.cjs', [
    ["path.join(__dirname, '../../../backend')", JSON.stringify(slash(L.BACKEND))],
    ['/\\/pc02_uat_so_tdc(\\?|$)/', `/\\/${db.name}(\\?|$)/`],
    ["database: 'pc02_uat_so_tdc'", `database: '${db.name}'`],
  ]);
  copy('setup.cjs', []);
  copy('baseline.cjs', [["path.join(__dirname, '../../../tools/uat-quy-trinh/reminder-tick.ts')", JSON.stringify(slash(path.join(L.ROOT, 'tools/uat-quy-trinh/reminder-tick.ts')))]]);
  copy('web/tabs.cjs', [["require('playwright')", `require(${JSON.stringify(slash(path.join(L.ROOT, 'tools/monkey-test/node_modules/playwright')))})`]]);
  fs.mkdirSync(path.join(COPY, 'results'), { recursive: true });
  const env = {
    ...process.env,
    E2E_DB: db.url,
    E2E_BASE: base,
    WEB_BASE: web,
    ONLY: SCENARIOS.join(','),
    UAT_FAKE_NOW: '2026-12-11T09:00:00+07:00',
    NODE_OPTIONS: `--require ${slash(path.join(__dirname, 'fake-clock.cjs'))}`,
  };
  const api = spawnSync(process.execPath, [path.join(COPY, 'baseline.cjs')], { env, stdio: 'inherit' });
  const screen = spawnSync(process.execPath, [path.join(COPY, 'web/tabs.cjs')], { env, stdio: 'inherit' });

  const suffix = `-${SCENARIOS.join('_')}`;
  const read = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
  const before = read(path.join(SOURCE, 'results/snapshot.json'));
  const after = read(path.join(COPY, 'results', `snapshot${suffix}.json`));
  if (!before || !after) throw new Error('a snapshot is missing: the harness did not finish');
  const report = {};
  for (const id of Object.keys(after)) {
    const [b, a] = [normal(before[id]), normal(after[id])];
    report[id] = b === undefined ? { same: null } : b === a ? { same: true } : { same: false, before: JSON.parse(b), after: JSON.parse(a) };
    console.log(`${id}: ${report[id].same === null ? 'no before snapshot' : report[id].same ? 'same as before' : 'DIFFERS from before'}`);
  }
  fs.writeFileSync(path.join(COPY, 'results/compare.json'), JSON.stringify(report, null, 1));
  process.exitCode = api.status || screen.status ? 1 : 0;
})().catch((err) => {
  console.error(`AFTER FAILED: ${String(err?.stack ?? err).split('\n').slice(0, 5).join('\n')}`);
  process.exit(1);
});
