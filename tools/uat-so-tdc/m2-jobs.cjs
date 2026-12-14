/**
 * The processes the milestone-2 runner starts besides its server: a server whose clock it can set, a second server with
 * other switches, one run of the alert job, and the command-line tools of the product. All against the local scratch
 * database only (lib.cjs refuses anything else); passwords come from the accounts file and are never printed.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const L = require('./lib.cjs');
const M = require('./m2-lib.cjs');

const LOG_DIR = path.join(L.OUT, '../m2-http');
const TS_NODE = path.join(L.BACKEND, 'node_modules/ts-node/dist/bin.js');
const FAKE_CLOCK = path.join(__dirname, 'fake-clock.cjs');
const SET_CLOCK = path.join(__dirname, 'm2-clock.cjs');

function kill(child) {
  if (child.exitCode !== null) return;
  if (process.platform === 'win32') require('node:child_process').spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill();
}

/**
 * A backend from source of its own. `clock` true: its time is set with `setNow(iso)`. `env` overrides; a key set to
 * `undefined` is removed. Returns { base, setNow, login, stop }.
 */
async function server({ db, port, name, env = {}, clock = false }) {
  if (await M.healthy(`http://127.0.0.1:${port}/api/v1`)) throw new Error(`port ${port} is already serving: stop that server first`);
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const log = fs.openSync(path.join(LOG_DIR, `server-${name}.log`), 'w');
  const full = { ...process.env, DATABASE_URL: db.url, PORT: String(port), THROTTLE_DISABLE: 'true', FEATURE_FLAG_CACHE_TTL_MS: '1000', NODE_ENV: 'development', UAT_FAKE_NOW: M.STANDARD_NOW, ...env };
  for (const key of Object.keys(full)) if (full[key] === undefined) delete full[key];
  const child = spawn(process.execPath, ['--require', clock ? SET_CLOCK : FAKE_CLOCK, TS_NODE, '--transpile-only', '-r', 'tsconfig-paths/register', 'src/main.ts'], {
    cwd: L.BACKEND,
    stdio: ['ignore', log, log, 'ipc'],
    env: full,
  });
  const base = `http://127.0.0.1:${port}/api/v1`;
  const until = Date.now() + 300_000;
  while (Date.now() < until && !(await M.healthy(base))) {
    if (child.exitCode !== null) throw new Error(`the backend ${name} stopped: see ${LOG_DIR}/server-${name}.log`);
    await L.sleep(1000);
  }
  if (!(await M.healthy(base))) throw new Error(`the backend ${name} did not become healthy`);
  const client = L.api(base);
  const password = L.readAccounts(db.name).password;
  const tokens = {};
  const login = async (who) => {
    const res = await client.login(L.username(who), password);
    if (!res.token) throw new Error(`${who} cannot sign in on ${name} (HTTP ${res.status})`);
    tokens[who] = res.token;
    return res.token;
  };
  return {
    base,
    /** Moves the clock of this server; the sessions opened before are dropped (their tokens are of another time). */
    async setNow(iso) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('the server did not answer the clock message')), 10_000);
        child.once('message', () => {
          clearTimeout(timer);
          resolve();
        });
        child.send({ uatNow: iso });
      });
      for (const who of Object.keys(tokens)) delete tokens[who];
    },
    async call(who, method, url, body) {
      if (!tokens[who]) await login(who);
      let answer = await client.call(tokens[who], method, url, body);
      if (answer.status === 401) {
        await login(who);
        answer = await client.call(tokens[who], method, url, body);
      }
      // After a jump of the clock the permission configuration in memory looks older than it is allowed to be until
      // the next re-confirmation (every few seconds): the server refuses with AUTHZ_UNAVAILABLE meanwhile.
      for (let i = 0; i < 15 && answer.status === 503 && JSON.stringify(answer.body ?? '').includes('AUTHZ_UNAVAILABLE'); i += 1) {
        await L.sleep(1000);
        answer = await client.call(tokens[who], method, url, body);
      }
      return answer;
    },
    token: async (who) => tokens[who] ?? login(who),
    stop() {
      kill(child);
      fs.closeSync(log);
    },
  };
}

/** A process of the backend from source (a command-line tool or a script), with the output collected. */
function run({ db, args, env = {}, cwd = L.BACKEND, timeoutMs = 600_000 }) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd, env: { ...process.env, DATABASE_URL: db.url, E2E_DB: db.url, ...env } });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const timer = setTimeout(() => kill(child), timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, out });
    });
  });
}

/**
 * One run of the alert job at the instant `now` (ISO), limited to `entryIds` when given; `startAt` (real epoch ms) makes
 * two processes start the run together. Returns { code, result, out }.
 */
async function alertJob(db, { now, entryIds, startAt }) {
  const args = [
    '-r', path.join(L.BACKEND, 'node_modules/ts-node/register/transpile-only.js'),
    '-r', path.join(L.BACKEND, 'node_modules/tsconfig-paths/register.js'),
    path.join(__dirname, 'm2-alert-job.cjs'), '--now', now,
    ...(entryIds ? ['--entries', entryIds.join(',')] : []),
    ...(startAt ? ['--start-at', String(startAt)] : []),
  ];
  const done = await run({ db, args, env: { UAT_FAKE_NOW: undefined } });
  const line = done.out.split('\n').find((l) => l.startsWith('RESULT '));
  return { code: done.code, result: line ? JSON.parse(line.slice(7)) : null, out: done.out };
}

/** The register load command (`npm run stay:nap-so`), from source, with the clock of the sample set. */
function napSo(db, args) {
  return run({
    db,
    args: ['--require', FAKE_CLOCK, TS_NODE, '--transpile-only', '-r', 'tsconfig-paths/register', 'src/stay-register/cli/nap-so-tu-ho-so.ts', ...args],
    env: { UAT_FAKE_NOW: M.STANDARD_NOW },
  });
}

module.exports = { server, run, alertJob, napSo, LOG_DIR };
