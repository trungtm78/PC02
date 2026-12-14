/**
 * Starts the backend on the scratch database of the sample data (SPEC 7.3) and keeps it running until Ctrl+C.
 *
 *   node tools/uat-so-tdc/may-chu.cjs
 *
 * E2E_DB   default postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_m73 (host 127.0.0.1 and a name
 *          starting with pc02_uat_ are required; the baseline database is refused).
 * UAT_API_PORT  default 3961.
 *
 * The backend runs from source (ts-node, transpile only): no build step writes into the product tree. The clock is the
 * real one (the alert levels of the sample data are written relative to the day it is loaded). Rate limiting is off and
 * the feature-switch cache is short, as in the other UAT harnesses of this folder.
 *
 * `gieo-du-lieu.cjs` uses `start` and `stop` from here when no server answers on its port.
 */
const net = require('node:net');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const L = require('./lib.cjs');

const DEFAULT_DB = 'postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_m73';
const DEFAULT_PORT = 3961;

/** True when nothing listens on the port (checked on all addresses, as the backend binds). */
const free = (port) =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port);
  });

/** Starts the backend of `db` (from `L.database()`) on `port`; returns the child process. `stdio` as of `spawn`. */
function start(db, port, stdio = 'inherit') {
  return spawn(
    process.execPath,
    [path.join(L.BACKEND, 'node_modules/ts-node/dist/bin.js'), '--transpile-only', '-r', 'tsconfig-paths/register', 'src/main.ts'],
    {
      cwd: L.BACKEND,
      stdio,
      env: { ...process.env, DATABASE_URL: db.url, PORT: String(port), THROTTLE_DISABLE: 'true', FEATURE_FLAG_CACHE_TTL_MS: '1000', NODE_ENV: 'development' },
    },
  );
}

/** Stops a child started by `start` together with the processes under it. */
function stop(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill();
}

module.exports = { DEFAULT_DB, DEFAULT_PORT, free, start, stop };

if (require.main === module) {
  const db = L.database(process.env.E2E_DB || DEFAULT_DB);
  const port = Number(process.env.UAT_API_PORT || DEFAULT_PORT);
  (async () => {
    if (!(await free(port))) L.refuse(`port ${port} is in use (set UAT_API_PORT)`);
    const child = start(db, port);
    console.log(`backend of ${db.name} starting on http://127.0.0.1:${port}/api/v1 (health: /health)`);
    const end = () => stop(child);
    process.on('SIGINT', end);
    process.on('SIGTERM', end);
    child.on('exit', (code) => process.exit(code ?? 0));
  })();
}
