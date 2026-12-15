/**
 * The control snapshot of SDC-11-17: the same two assignment calls on the system as it was before the feature.
 *
 *   node tools/uat-so-tdc/control.cjs            (after a workflow run, on the same database)
 *
 * The backend sources of UAT_BASE_REF (default: the merge base with origin/main, what production runs) are exported
 * into the output folder and started from there, with today's node_modules, on the UAT database (the migrations of the
 * feature only add). Writes control-1117.json, which workflow.cjs compares with what the new system writes.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');
const S = require('./sample.cjs');

const PORT = Number(process.env.UAT_CONTROL_PORT || 3949);
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const CODES = ['VV-1117-1', 'VV-1117-2', 'VV-1117-3'];

function git(args) {
  const r = spawnSync('git', args, { cwd: L.ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr}`);
  return r.stdout.trim();
}

/** The backend sources of the base commit, with a link to the installed packages. */
function exportSources(ref) {
  const dir = path.join(L.OUT, 'control-code');
  const link = path.join(dir, 'backend/node_modules');
  if (fs.existsSync(link)) fs.rmdirSync(link);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  git(['archive', '--format=tar', '-o', path.join(dir, 'base.tar'), ref, 'backend', 'VERSION']);
  const tar = spawnSync('tar', ['-xf', 'base.tar'], { cwd: dir, encoding: 'utf8' });
  if (tar.status !== 0) throw new Error(`tar failed: ${tar.stderr}`);
  fs.symlinkSync(path.join(L.BACKEND, 'node_modules'), link, 'junction');
  return { dir, link };
}

(async () => {
  const db = L.database();
  const accounts = L.readAccounts(db.name);
  const ref = process.env.UAT_BASE_REF || git(['merge-base', 'origin/main', 'HEAD']);
  const { dir, link } = exportSources(ref);
  const log = fs.openSync(path.join(L.OUT, 'backend-control.log'), 'w');
  // Working folder: the real backend (its environment files and keys); code: the exported sources.
  const server = spawn(
    process.execPath,
    ['--require', path.join(__dirname, 'fake-clock.cjs'), path.join(L.BACKEND, 'node_modules/ts-node/dist/bin.js'), '--transpile-only', '-r', 'tsconfig-paths/register', path.join(dir, 'backend/src/main.ts')],
    {
      cwd: L.BACKEND,
      stdio: ['ignore', log, log],
      env: { ...process.env, TS_NODE_PROJECT: path.join(dir, 'backend/tsconfig.json'), DATABASE_URL: db.url, PORT: String(PORT), THROTTLE_DISABLE: 'true', FEATURE_FLAG_CACHE_TTL_MS: '1000', NODE_ENV: 'development', UAT_FAKE_NOW: '2026-12-11T09:00:00+07:00' },
    },
  );
  const pg = await L.connect(db.url);
  try {
    let up = false;
    for (let i = 0; i < 300 && !up && server.exitCode === null; i += 1) {
      up = await fetch(`${BASE}/health`).then((r) => r.ok, () => false);
      if (!up) await L.sleep(1000);
    }
    if (!up) throw new Error('the server of the base commit did not start; see backend-control.log');
    await S.loadSample(pg);
    for (const code of CODES) await S.incident(pg, code, { status: 'TIEP_NHAN', officer: null });
    await pg.query(`UPDATE "users" SET "canDispatch" = true WHERE "id" = $1`, [L.userId('tt1')]);
    await L.sleep(2500);
    const client = L.api(BASE);
    const { token } = await client.login(L.username('tt1'), accounts.password);
    const incident = async (code) => (await pg.query(`SELECT "id", "status"::text AS status, "investigatorId" FROM "incidents" WHERE "code" = $1`, [code])).rows[0];
    const history = async (id) => (await pg.query(`SELECT "fromStatus"::text || '>' || "toStatus"::text AS h FROM "incident_status_history" WHERE "incidentId" = $1 ORDER BY "createdAt", "id"`, [id])).rows.map((r) => r.h);
    const one = await client.call(token, 'PATCH', `/incidents/${(await incident(CODES[0])).id}/assign`, { investigatorId: L.userId('cb1'), deadline: '2026-12-30' });
    const ids = [(await incident(CODES[1])).id, (await incident(CODES[2])).id];
    const many = await client.call(token, 'POST', '/incidents/bulk-assign', { ids, investigatorId: L.userId('cb1'), reason: 'UAT phân công hàng loạt', idempotencyKey: randomUUID() });
    const rows = {};
    for (const code of CODES) {
      const row = await incident(code);
      rows[code] = { status: row.status, investigator: row.investigatorId, history: await history(row.id) };
    }
    const out = { ref, at: new Date().toISOString(), answers: [one.status, many.status], rows };
    fs.writeFileSync(path.join(L.OUT, 'control-1117.json'), JSON.stringify(out, null, 1));
    console.log(JSON.stringify(out, null, 1));
  } finally {
    await pg.query(`UPDATE "users" SET "canDispatch" = false WHERE "id" = $1`, [L.userId('tt1')]).catch(() => {});
    await pg.end();
    server.kill();
    fs.closeSync(log);
    if (fs.existsSync(link)) fs.rmdirSync(link);
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(`CONTROL FAILED: ${String(err?.stack ?? err).split('\n').slice(0, 5).join('\n')}`);
  process.exit(1);
});
