/**
 * HTTP UAT of the approved scenarios (folders 01, 02, 03, 04, 06, 07-01, 08; BS = uat/added) on pc02_uat_dvx_run.
 *
 *   node tools/uat-don-vi/seed.cjs                 once
 *   node tools/uat-don-vi/workflow.cjs [01 02 …]   folders to run (default all); UAT_ONLY=DVX-01-03 for single ids
 *
 * DVX-08-04 is compare-lists.cjs, the command-line folder cli.cjs, speed perf.cjs. Screen behaviour is not judged
 * here: a PASS on a `web` scenario says the server side of it holds.
 */
const L = require('./lib.cjs');

const FOLDERS = { '01': './cases/f01.cjs', '02': './cases/f02.cjs', '04': './cases/f04.cjs', '06': './cases/f06.cjs', '07': './cases/f07.cjs', '08': './cases/f08.cjs', BS: './cases/fbs.cjs' };
// Folder 03 lives with 02.
const ALIAS = { '03': '02' };

(async () => {
  const asked = process.argv.slice(2).map((a) => ALIAS[a] ?? a);
  const folders = asked.length ? [...new Set(asked)] : Object.keys(FOLDERS);
  const db = L.database(L.RUN_DB);
  const server = await L.server();
  const pg = await L.connect(db.url);
  const t0 = Date.now();
  let code = 1;
  try {
    const api = L.client(server.base);
    for (const folder of folders) {
      if (!FOLDERS[folder]) L.refuse(`no folder ${folder}`);
      // A fresh tag per folder: each sees only its own records.
      await require(FOLDERS[folder])({ L, api, pg, s: L.sample(api, pg) }).catch((err) => {
        L.results.push({ id: `DVX-${folder}-set-up`, status: 'FAIL', seen: err.message, checks: [] });
        console.log(`DVX-${folder}-set-up FAIL  ${err.message}`);
      });
    }
    code = L.finish('workflow');
    console.log(`${Math.round((Date.now() - t0) / 1000)} s`);
  } finally {
    await pg.end();
    server.stop();
  }
  process.exit(code);
})().catch((err) => {
  console.error(`STOPPED: ${String(err?.stack ?? err).split('\n').slice(0, 4).join('\n')}`);
  process.exit(1);
});
