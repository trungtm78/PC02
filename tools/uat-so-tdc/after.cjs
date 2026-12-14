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
// The whole regression part in the order of the "before" run: the counts of 11-13, 11-08 and 11-16 depend on the records
// the earlier ones leave behind.
const SCENARIOS = ['11-12', '11-03', '11-04', '11-05', '11-13', '11-08', '11-01', '11-14', '11-15', '11-07', '11-11', '11-16'];
const slash = (p) => p.replace(/\\/g, '/');

/** The launch options for the newest Chromium already on the machine (the pinned build is not installed). */
function installedChromium() {
  const home = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  const exe = (fs.existsSync(home) ? fs.readdirSync(home) : [])
    .filter((d) => /^chromium_headless_shell-\d+$/.test(d))
    .sort((p, r) => Number(r.split('-')[1]) - Number(p.split('-')[1]))
    .map((d) => path.join(home, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'))
    .find((f) => fs.existsSync(f));
  return exe ? { executablePath: exe } : {};
}

async function prepare(db) {
  const pg = await L.connect(db.url);
  await pg.query(`CREATE TEMP TABLE uat_keep_rules AS SELECT * FROM "deadline_rule_versions"`);
  await pg.query(`TRUNCATE "stay_entries", "stay_code_counters", "stay_import_batches", "petitions", "incidents", "cases" CASCADE`);
  await pg.query(`INSERT INTO "deadline_rule_versions" SELECT * FROM uat_keep_rules`);
  // The "before" database held the demo case of db:seed, which 11-13 and 11-01 count. db:seed skips it here (it only
  // warns), so it is written as the seed describes it, dated before the run.
  await pg.query(
    `INSERT INTO "cases" ("id", "name", "crime", "status", "unit", "deadline", "investigatorId", "caseProvenance", "createdAt", "updatedAt")
     SELECT 'uat-demo-case', 'Vụ án trộm cắp tài sản tại Quận 1 (Seed)', 'Trộm cắp tài sản', 'DANG_DIEU_TRA', 'Công an Quận 1', '2026-06-01', u."id", 'DIRECT_DISCOVERY', '2026-12-11 01:55:00', '2026-12-11 01:55:00'
     FROM "users" u JOIN "roles" r ON r."id" = u."roleId" WHERE r."name" = 'ADMIN' ORDER BY u."createdAt" LIMIT 1`,
  );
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

/**
 * What the scenarios ask of the system after the deploy and the baseline harness cannot see (it was written before the
 * register existed). Appended to the copy, run after its last scenario so that no count is moved.
 */
const AFTER_ONLY = String.raw`
async function afterOnly() {
  const entries = async (table, column, like) => countOf('SELECT count(*)::int AS n FROM "stay_entries" e JOIN "' + table + '" r ON e."' + column + '" = r."id" WHERE r."name" LIKE $1', [TAG + ' ' + like]);
  // The two cases SDC-11-14 makes: other scenarios make cases whose name starts the same way.
  const newCases = 'án từ (vụ việc|đơn)';
  await scenario('SDC-11-07-SO', 'after the deploy: neither register holds an entry of the two cases', async (s) => {
    const cases = await countOf('SELECT count(*)::int AS n FROM "cases" WHERE "name" LIKE $1', [TAG + ' R04 %']);
    s.check('the two cases exist and no entry is theirs', cases === 2 && (await entries('cases', 'caseId', 'R04 %')) === 0, [cases, await entries('cases', 'caseId', 'R04 %')]);
  });
  await scenario('SDC-11-14-SO', 'after the deploy: neither register holds an entry of the three new records', async (s) => {
    const made = [await countOf('SELECT count(*)::int AS n FROM "cases" WHERE "name" ~ $1', [TAG + ' ' + newCases + '$']), await countOf('SELECT count(*)::int AS n FROM "incidents" WHERE "name" = $1', [TAG + ' việc từ đơn'])];
    const found = [await entries('cases', 'caseId', 'án từ vụ việc') + await entries('cases', 'caseId', 'án từ đơn'), await entries('incidents', 'incidentId', 'việc từ đơn')];
    s.check('two new cases and one new incident, none with an entry', made[0] === 2 && made[1] === 1 && found[0] === 0 && found[1] === 0, { made, found });
  });
  await scenario('SDC-11-11-SO', 'after the deploy: restoring from the register moves the step deadline by the paused time', async (s) => {
    await pg.query('UPDATE "users" SET "isActive" = true WHERE "id" = ANY($1)', [[U.qt, U.cb1]]);
    const id = idOf(await newIncident(tk.cb1, 'R07 phục hồi từ sổ'));
    const rec = async () => { const r = await call(tk.qt, 'GET', '/processing/records/INCIDENT/' + id); return r.status === 200 ? r.body : null; };
    const poll = async (want, tries = 60) => { for (let i = 0; i < tries; i++) { const now = await rec(); if (want(now)) return now; await sleep(2000); } return null; };
    const flow = await poll((x) => !!x, 20);
    if (!flow) return s.notRun('the incident gets the default flow', 'no processing flow within 40 s');
    if (flow.confirmed === false) await call(tk.qt, 'POST', '/processing/records/INCIDENT/' + id + '/confirm', {});
    await moveTo(tk.cb1, id, 'DANG_XAC_MINH');
    const dueBefore = Date.parse((await rec())?.steps?.[0]?.regulatoryDueAt);
    const sus = await moveTo(tk.cb1, id, 'TAM_DINH_CHI', TDC_BODY('R07-SO-' + RUN));
    const paused = await poll((x) => !!x?.pausedSince);
    if (!s.check('suspended, the clock of the flow is stopped', sus.status === 200 && !!paused && Number.isFinite(dueBefore), [messageOf(sus), paused?.pausedSince, dueBefore])) return;
    await sleep(20000);
    const list = await call(tk.qt, 'GET', '/stay-register/entries?register=SUSPENSION&recordKind=INCIDENT&incidentId=' + id);
    const entry = rowsOf(list.body).find((e) => e.status === 'ACTIVE') ?? (list.body?.items ?? [])[0];
    if (!s.check('the suspension made one entry in force', !!entry, messageOf(list))) return;
    const full = data(await call(tk.qt, 'GET', '/stay-register/entries/' + entry.id));
    const resumeSent = Date.now();
    const res = await call(tk.qt, 'POST', '/stay-register/entries/' + entry.id + '/restore', { expectedUpdatedAt: full?.updatedAt, restoreDecisionNumber: 'R07-PH-SO-' + RUN, restoreDecisionDate: today, restoreBasis: 'UAT phục hồi từ sổ' });
    if (!s.check('restored by the command of the register dialog', res.status >= 200 && res.status < 300, messageOf(res))) return;
    const resumed = await poll((x) => x && !x.pausedSince);
    const seen = Date.now();
    const shift = resumed ? Date.parse(resumed.steps[0].regulatoryDueAt) - dueBefore : null;
    const from = Date.parse(paused.pausedSince);
    s.check('the step deadline moved by exactly the paused time (seconds scale)', resumed !== null && shift >= resumeSent - from && shift <= seen - from, { shiftMs: shift, lower: resumeSent - from, upper: seen - from });
  });
}
`;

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
    // The reminder run blocks this process for seconds; a connection kept open across it is closed by the server and
    // the next call would fail with "fetch failed".
    ["'Content-Type': 'application/json' }, body: body === undefined", "'Content-Type': 'application/json', Connection: 'close' }, body: body === undefined"],
    ["path.join(__dirname, '../../../backend')", JSON.stringify(slash(L.BACKEND))],
    ['/\\/pc02_uat_so_tdc(\\?|$)/', `/\\/${db.name}(\\?|$)/`],
    ["database: 'pc02_uat_so_tdc'", `database: '${db.name}'`],
  ]);
  copy('setup.cjs', []);
  copy('baseline.cjs', [
    // The hour of the new petitions, earlier than the standard clock (09:00): a later one is refused as in the future.
    ["gioTiepNhan: '09:30'", "gioTiepNhan: '08:30'"],
    ["path.join(__dirname, '../../../tools/uat-quy-trinh/reminder-tick.ts')", JSON.stringify(slash(path.join(L.ROOT, 'tools/uat-quy-trinh/reminder-tick.ts')))],
    ['    canary = await canaries();\n', '    await afterOnly();\n    canary = await canaries();\n'],
    ['async function main() {', `${AFTER_ONLY}\nasync function main() {`],
  ]);
  copy('web/tabs.cjs', [
    ["require('playwright')", `require(${JSON.stringify(slash(path.join(L.ROOT, 'tools/monkey-test/node_modules/playwright')))})`],
    ['chromium.launch()', `chromium.launch(${JSON.stringify(installedChromium())})`],
  ]);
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
  // SDC-11-09: every cell that held a value before the deploy still shows it.
  const webBefore = read(path.join(SOURCE, 'results/snapshot-web.json'));
  const webAfter = read(path.join(COPY, 'results/snapshot-web.json'));
  if (!webBefore || !webAfter) throw new Error('a screen snapshot is missing: the screen harness did not finish');
  const same = normal(webBefore.shownValues) === normal(webAfter.shownValues);
  report['SDC-11-09'] = same ? { same } : { same, before: webBefore.shownValues, after: webAfter.shownValues };
  console.log(`SDC-11-09: ${same ? 'same as before' : 'DIFFERS from before'}`);
  fs.writeFileSync(path.join(COPY, 'results/compare.json'), JSON.stringify(report, null, 1));
  process.exitCode = api.status || screen.status ? 1 : 0;
})().catch((err) => {
  console.error(`AFTER FAILED: ${String(err?.stack ?? err).split('\n').slice(0, 5).join('\n')}`);
  process.exit(1);
});
