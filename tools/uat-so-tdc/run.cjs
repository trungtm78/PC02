/**
 * One foreground command for the whole milestone UAT: starts the backend on the UAT database with its clock on the
 * standard date, starts the web dev server pointing at it, runs workflow.cjs then browser.cjs, and stops both.
 *
 *   node tools/uat-so-tdc/seed.cjs            (once)
 *   node tools/uat-so-tdc/run.cjs             (everything)
 *   node tools/uat-so-tdc/run.cjs workflow    (only the API and command-line scenarios)
 *   node tools/uat-so-tdc/run.cjs browser     (only the screen scenarios)
 *   node tools/uat-so-tdc/run.cjs after       (the baseline comparison; recreates the database first)
 *
 * UAT_ONLY=SDC-03-03,SDC-04-26 narrows either runner. Ports: UAT_API_PORT (3947), UAT_WEB_PORT (5199).
 * The backend is run from source (ts-node, transpile only): no build step writes into the product tree.
 */
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const L = require('./lib.cjs');

const what = process.argv[2] || 'all';
const API_PORT = Number(process.env.UAT_API_PORT || 3947);
const WEB_PORT = Number(process.env.UAT_WEB_PORT || 5199);
const db = L.database();
L.readAccounts(db.name);
const BASE = `http://127.0.0.1:${API_PORT}/api/v1`;
const WEB = `http://127.0.0.1:${WEB_PORT}`;
// One offset for the server and for the baseline harness: started at different moments, each would otherwise run its own
// clock, seconds apart, and a duration measured across the two would be wrong.
const NOW = '2026-12-11T09:00:00+07:00';
process.env.UAT_CLOCK_OFFSET_MS = String(Date.parse(NOW) - Date.now());

const free = (port) =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '127.0.0.1');
  });

async function healthy(child, limitMs) {
  const until = Date.now() + limitMs;
  while (Date.now() < until) {
    if (child.exitCode !== null) return false;
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return true;
    } catch {
      /* not listening yet */
    }
    await L.sleep(1000);
  }
  return false;
}

const run = (script, env, args = []) =>
  new Promise((resolve) => {
    spawn(process.execPath, [path.join(__dirname, script), ...args],{ stdio: 'inherit', env: { ...process.env, ...env } }).on('exit', resolve);
  });

(async () => {
  if (!(await free(API_PORT))) L.refuse(`port ${API_PORT} is in use (set UAT_API_PORT)`);
  if (what !== 'workflow' && !(await free(WEB_PORT))) L.refuse(`port ${WEB_PORT} is in use (set UAT_WEB_PORT)`);
  fs.mkdirSync(L.OUT, { recursive: true });
  // The baseline comparison needs a new database, built before the server holds a connection to it.
  if (what === 'after' && ((await run('seed.cjs', { E2E_DB: db.url }, ['--recreate'])) || (await run('after.cjs', { E2E_DB: db.url, AFTER_STEP: 'prepare' })))) {
    process.exitCode = 1;
    return;
  }
  const logFile = path.join(L.OUT, 'backend.log');
  const log = fs.openSync(logFile, 'w');
  const backend = spawn(
    process.execPath,
    ['--require', path.join(__dirname, 'fake-clock.cjs'), path.join(L.BACKEND, 'node_modules/ts-node/dist/bin.js'), '--transpile-only', '-r', 'tsconfig-paths/register', 'src/main.ts'],
    {
      cwd: L.BACKEND,
      stdio: ['ignore', log, log],
      env: { ...process.env, DATABASE_URL: db.url, PORT: String(API_PORT), THROTTLE_DISABLE: 'true', FEATURE_FLAG_CACHE_TTL_MS: '1000', NODE_ENV: 'development', UAT_FAKE_NOW: NOW },
    },
  );
  let web = null;
  let exit = 0;
  try {
    if (!(await healthy(backend, 300_000))) {
      console.error(`The backend did not become healthy; see ${logFile}\n${fs.readFileSync(logFile, 'utf8').slice(-3000)}`);
      process.exitCode = 1;
      return;
    }
    console.log(`backend up on ${BASE} (database ${db.name})`);
    const env = { E2E_DB: db.url, E2E_BASE: BASE, E2E_WEB: WEB };
    if (what === 'all' || what === 'workflow') exit |= (await run('workflow.cjs', env)) ? 1 : 0;
    if (what === 'all' || what === 'browser' || what === 'after') {
      const frontend = path.join(L.ROOT, 'frontend');
      const vite = await import(pathToFileURL(path.join(frontend, 'node_modules/vite/dist/node/index.js')).href);
      web = await vite.createServer({
        configFile: path.join(frontend, 'vite.config.ts'),
        root: frontend,
        logLevel: 'warn',
        server: { host: '127.0.0.1', port: WEB_PORT, strictPort: true, proxy: { '/api': { target: `http://127.0.0.1:${API_PORT}`, changeOrigin: true } } },
      });
      await web.listen();
      console.log(`web up on ${WEB}`);
      exit |= (await run(what === 'after' ? 'after.cjs' : 'browser.cjs', env)) ? 1 : 0;
    }
    process.exitCode = exit;
  } finally {
    if (web) await web.close();
    backend.kill();
    fs.closeSync(log);
  }
})();
