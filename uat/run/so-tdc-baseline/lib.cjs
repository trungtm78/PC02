/**
 * Shared helpers of the baseline run of the suspension register spec (docs/spec/SPEC.md): HTTP, results, set-up.
 * LOCAL stack only. Direct SQL is used only for set-up the API cannot do (accounts, roles, teams, feature switches)
 * and for reading row versions the API does not return. Nothing expected is read back from the product.
 */
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');

const BASE = process.env.E2E_BASE || 'http://127.0.0.1:3927/api/v1';
const DB_URL = process.env.E2E_DB || '';
const BACKEND = path.join(__dirname, '../../../backend');

function isLocal(url) {
  try {
    const h = new URL(url).hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
  } catch {
    return false;
  }
}
if (!DB_URL) {
  console.error('Set E2E_DB (see the header of baseline.cjs).');
  process.exit(2);
}
if (!isLocal(BASE) || !isLocal(DB_URL) || !/\/pc02_uat_so_tdc(\?|$)/.test(DB_URL)) {
  console.error('REFUSED: this run only talks to a local server and to the scratch database pc02_uat_so_tdc.');
  process.exit(2);
}

const bcrypt = require(path.join(BACKEND, 'node_modules/bcrypt'));
const { Client } = require(path.join(BACKEND, 'node_modules/pg'));

const RUN = randomUUID().slice(0, 8);
const TAG = `sdc-${RUN}`;
const PASSWORD = `Uat-${randomUUID()}!`;

// ── results: one line per scenario, the worst of its checks ────────────────────────────────────────────────────
const results = [];
const short = (v) => (typeof v === 'string' ? v : JSON.stringify(v) ?? String(v)).slice(0, 700);
function makeScenario(id, title) {
  const checks = [];
  const s = {
    id,
    title,
    checks,
    check(name, ok, detail) {
      checks.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? undefined : short(detail) });
      console.log(`    ${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n         -> ${short(detail)}`}`);
      return ok;
    },
    notRun(name, reason) {
      checks.push({ name, status: 'NOT RUN', detail: reason });
      console.log(`    n/r  ${name}\n         -> ${reason}`);
    },
    note(text) {
      checks.push({ name: text, status: 'NOTE' });
      console.log(`    note ${text}`);
    },
  };
  return s;
}
function close(s) {
  const judged = s.checks.filter((c) => c.status !== 'NOTE');
  const status = judged.some((c) => c.status === 'FAIL') ? 'FAIL' : judged.length === 0 || judged.some((c) => c.status === 'NOT RUN') ? (judged.some((c) => c.status === 'PASS') ? 'PARTIAL' : 'NOT RUN') : 'PASS';
  // A scenario with a part that was not run is never reported as a pass.
  const final = status === 'PARTIAL' ? 'NOT RUN' : status;
  results.push({ id: s.id, title: s.title, status: final, partial: status === 'PARTIAL', checks: s.checks });
  console.log(`${final.padEnd(7)} ${s.id} ${s.title}${status === 'PARTIAL' ? '  (some parts ran and passed, one part was not run)' : ''}\n`);
}
async function scenario(id, title, body) {
  console.log(`-- ${id} ${title}`);
  const s = makeScenario(id, title);
  try {
    await body(s);
  } catch (err) {
    s.check('the script itself ran to its end', false, err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : String(err));
  }
  close(s);
}

// ── HTTP ───────────────────────────────────────────────────────────────────────────────────────────────────────
const log = [];
async function login(username) {
  const res = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: PASSWORD }) });
  const body = await res.json().catch(() => null);
  return body?.accessToken ?? body?.data?.accessToken ?? '';
}
async function call(token, method, url, body) {
  const res = await fetch(`${BASE}${url}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  log.push({ at: new Date().toISOString(), method, url, request: body ?? null, status: res.status, response: json ?? text.slice(0, 2000) });
  return { status: res.status, body: json, text };
}
async function fetchFile(token, url) {
  const res = await fetch(`${BASE}${url}`, { headers: { Authorization: `Bearer ${token}` } });
  const bytes = Buffer.from(await res.arrayBuffer());
  log.push({ at: new Date().toISOString(), method: 'GET', url, status: res.status, response: `<${bytes.length} bytes ${res.headers.get('content-type')}>` });
  return { status: res.status, type: res.headers.get('content-type') ?? '', bytes };
}
async function upload(token, url, name, type, bytes, fields = {}) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const res = await fetch(`${BASE}${url}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  log.push({ at: new Date().toISOString(), method: 'POST', url, request: `<file ${name} ${bytes.length} bytes>`, status: res.status, response: json ?? text.slice(0, 2000) });
  return { status: res.status, body: json, text };
}
const data = (res) => res.body?.data ?? res.body;
const idOf = (res) => res.body?.id ?? res.body?.data?.id ?? null;
const rowsOf = (body) => body?.data ?? body?.items ?? (Array.isArray(body) ? body : []);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VN = 7 * 3600 * 1000;
const todayVn = () => new Date(Date.now() + VN).toISOString().slice(0, 10);
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

function saveArtifacts(extra) {
  const safe = JSON.stringify(log, (k, v) => (typeof v === 'string' && /^eyJ[A-Za-z0-9_-]{10,}\./.test(v) ? '<token>' : k === 'password' || k === 'passwordHash' ? '<hidden>' : v), 1);
  fs.writeFileSync(path.join(__dirname, 'results', `request-response-log${extra.suffix ?? ''}.json`), safe);
  fs.writeFileSync(path.join(__dirname, 'results', `results${extra.suffix ?? ''}.json`), JSON.stringify({ run: RUN, base: BASE, database: 'pc02_uat_so_tdc', at: new Date().toISOString(), results, ...extra.more }, null, 1));
}

module.exports = { BASE, DB_URL, BACKEND, RUN, TAG, PASSWORD, bcrypt, Client, results, scenario, short, login, call, fetchFile, upload, data, idOf, rowsOf, sleep, todayVn, addDays, saveArtifacts, log };
