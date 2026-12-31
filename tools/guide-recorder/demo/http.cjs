/**
 * HTTP helpers of the demo tools. Only a local API is accepted; the password comes from the environment or from the
 * ignored file `tools/guide-recorder/.work/demo.env` and is never printed.
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

const WORK = path.join(__dirname, '../.work');
const ENV_FILE = path.join(WORK, 'demo.env');
const API = process.env.GUIDE_API_URL || 'http://127.0.0.1:3936/api/v1';

if (!['127.0.0.1', 'localhost'].includes(new URL(API).hostname)) {
  console.error('REFUSED: the demo tools only talk to a local API.');
  process.exit(2);
}

/** The one password of every demo account: generated once, kept in the ignored work folder. */
function demoPassword() {
  if (process.env.GUIDE_DEMO_PASS) return process.env.GUIDE_DEMO_PASS;
  if (fs.existsSync(ENV_FILE)) {
    const m = fs.readFileSync(ENV_FILE, 'utf8').match(/^GUIDE_DEMO_PASS=(.+)$/m);
    if (m) return m[1].trim();
  }
  const value = `Dm${randomBytes(9).toString('base64url')}7!a`;
  fs.mkdirSync(WORK, { recursive: true });
  fs.writeFileSync(ENV_FILE, `GUIDE_DEMO_PASS=${value}\n`);
  return value;
}

const { session } = require('./tokens.cjs');

async function login(username) {
  return (await session(API, username, signIn)).accessToken;
}

async function signIn(username) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: demoPassword() }),
  });
  const body = await r.json().catch(() => ({}));
  const token = body.accessToken ?? body.data?.accessToken;
  if (!token) throw new Error(`login of ${username} failed: HTTP ${r.status} ${JSON.stringify(body).slice(0, 200)}`);
  return { accessToken: token, refreshToken: body.refreshToken ?? body.data?.refreshToken ?? token };
}

/** One call. `body` may be a plain object (JSON) or a FormData. Returns { status, body }. */
async function call(username, method, url, body) {
  const token = await login(username);
  const headers = { Authorization: `Bearer ${token}` };
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const r = await fetch(`${API}${url}`, { method, headers, body: payload });
  const text = await r.text();
  let parsed = text;
  try { parsed = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, body: parsed };
}

/** A call that must succeed; returns the body (the `data` envelope removed when there is one). */
async function must(username, method, url, body) {
  const r = await call(username, method, url, body);
  if (r.status < 200 || r.status >= 300) {
    throw new Error(`${method} ${url} as ${username}: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 600)}`);
  }
  return r.body;
}

module.exports = { API, WORK, demoPassword, login, call, must };
