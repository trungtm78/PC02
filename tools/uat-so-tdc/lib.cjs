/**
 * Shared helpers of the milestone UAT of the suspension register (uat/approved, ids SDC-xx-yy): target guards,
 * the accounts file, database, HTTP, results and the permission set-up.
 *
 * LOCAL ONLY. The database must be on 127.0.0.1:5433 and its name must start with pc02_uat_; the servers must be on
 * 127.0.0.1. Passwords live in a file OUTSIDE the repository and are never printed.
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

const ROOT = path.join(__dirname, '../..');
const BACKEND = path.join(ROOT, 'backend');
const OUT = path.join(ROOT, '.superpowers/sdd/PLAN/m1-uat');
const DEFAULT_DB = 'postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_m1';
/** The database of the "before the deploy" baseline run (uat/run/so-tdc-baseline). It is evidence: never touched. */
const RESERVED = new Set(['pc02_uat_so_tdc']);

function refuse(message) {
  console.error(`REFUSED: ${message}`);
  process.exit(2);
}

/** The database URL of this run, checked. Returns { url, name, adminUrl }. */
function database(raw = process.env.E2E_DB || DEFAULT_DB) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    refuse('E2E_DB is not a URL');
  }
  if (!['postgresql:', 'postgres:'].includes(u.protocol)) refuse('E2E_DB is not a PostgreSQL URL');
  if (u.hostname !== '127.0.0.1') refuse('the database host must be 127.0.0.1');
  if (u.port !== '5433') refuse('the database port must be 5433 (PostgreSQL 18)');
  // A query string can name another host (?host=...), so none is accepted.
  if (u.search || u.hash) refuse('E2E_DB takes no query string');
  const name = u.pathname.slice(1);
  if (!/^pc02_uat_[a-z0-9_]+$/.test(name)) refuse('the database name must start with pc02_uat_');
  if (RESERVED.has(name)) refuse(`${name} holds the baseline run; use another name`);
  const admin = new URL(u);
  admin.pathname = '/postgres';
  return { url: u.toString(), name, adminUrl: admin.toString() };
}

function localHttp(raw, what) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    refuse(`${what} is not a URL`);
  }
  if (u.protocol !== 'http:' || u.hostname !== '127.0.0.1') refuse(`${what} must be http://127.0.0.1:<port>`);
  return raw.replace(/\/$/, '');
}

// ── accounts file (outside the repository) ─────────────────────────────────────────────────────────────────────
function accountsFile(dbName) {
  const file = path.resolve(process.env.UAT_ACCOUNTS_FILE || `C:/PC02/Refs/uat-so-tdc/${dbName}.accounts.json`);
  const rel = path.relative(path.resolve(ROOT), file);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) refuse('the accounts file must be outside the repository');
  return file;
}
function newPassword() {
  return process.env.UAT_PASSWORD || `Uat-${randomBytes(18).toString('base64url')}!9a`;
}
function readAccounts(dbName) {
  const file = accountsFile(dbName);
  if (!fs.existsSync(file)) refuse(`no accounts file for ${dbName}: run seed.cjs first`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// ── the sample set's people and teams (uat/approved/_bo-du-lieu-mau.md) ────────────────────────────────────────
const TEAMS = {
  t1: { id: 'uat-t1', name: 'Tổ công tác Số 1', parent: null },
  t1n: { id: 'uat-t1n', name: 'Nhóm 1 thuộc Tổ công tác Số 1', parent: 'uat-t1' },
  t2: { id: 'uat-t2', name: 'Tổ công tác Số 2', parent: null },
  t10: { id: 'uat-t10', name: 'Tổ công tác Số 10', parent: null },
  tl: { id: 'uat-tl', name: 'Ban chỉ huy', parent: null },
};
/** [role, lastName, firstName, [[team, isLeader]]]. cbn (an officer of T1N) and qt2 (second approver) are set-up only. */
const PEOPLE = {
  cb1: ['officer', 'Nguyễn Văn', 'Bình', [['t1', false]]],
  cb2: ['officer', 'Trần Thị', 'Hoa', [['t2', false]]],
  tt1: ['leader', 'Phạm Quốc', 'Tuấn', [['t1', true]]],
  tt2: ['leader', 'Võ Minh', 'Khang', [['t2', true]]],
  ld: ['leader', 'Đặng Hữu', 'Lâm', [['tl', false]]],
  qt: ['ADMIN', 'Lý Quản', 'Trị', []],
  kq: ['officer', 'Hồ Thị', 'Mai', [['t10', false]]],
  ht: ['officer', 'Bùi Văn', 'Tài', [['t1', false], ['t2', false]]],
  cbn: ['officer', 'Dương Thị', 'Nhung', [['t1n', false]]],
  qt2: ['ADMIN', 'Lý Quản', 'Trị Hai', []],
};
const userId = (label) => `uat-u-${label}`;
/** The login name of a label (the server wants at least three characters). */
const username = (label) => `uat_${label}`;

// ── database ───────────────────────────────────────────────────────────────────────────────────────────────────
const fromBackend = (name) => require(path.join(BACKEND, 'node_modules', name));
async function connect(url) {
  const { Client, types } = fromBackend('pg');
  // `timestamp without time zone` (1114) holds UTC, as Prisma writes it: pg would otherwise read it as local time and
  // every value sent back to the API (expectedUpdatedAt) would be seven hours off.
  types.setTypeParser(1114, (value) => new Date(`${value.replace(' ', 'T')}Z`));
  const pg = new Client({ connectionString: url });
  await pg.connect();
  // Prisma reads and writes `timestamp without time zone` as UTC; now() in a SQL fixture must do the same.
  await pg.query(`SET TIME ZONE 'UTC'`);
  return pg;
}

// ── HTTP ───────────────────────────────────────────────────────────────────────────────────────────────────────
function api(base) {
  async function call(token, method, url, body) {
    const res = await fetch(`${base}${url}`, {
      method,
      headers: { ...(token && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: res.status, body: json, text };
  }
  async function login(username, password) {
    const res = await call(null, 'POST', '/auth/login', { username, password });
    const b = res.body?.data ?? res.body ?? {};
    return { token: b.accessToken ?? '', user: b.user ?? null, status: res.status, label: username };
  }
  return { call, login };
}
const data = (res) => res.body?.data ?? res.body;
const rowsOf = (body) => body?.data?.items ?? body?.items ?? body?.data ?? (Array.isArray(body) ? body : []);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ymd = (v) => (v ? new Date(v).toISOString().slice(0, 10) : null);
/** The day in Viet Nam (UTC+7) of an instant. */
const vnDay = (ms) => new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 10);
/** What time the SERVER thinks it is: the `iat` of a token it has just issued. */
function serverNow(token) {
  const part = String(token).split('.')[1];
  if (!part) return null;
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')).iat * 1000;
}

// ── results: one line per scenario, the worst of its checks. A NOT RUN is never a pass. ────────────────────────
const results = [];
const short = (v) => String(typeof v === 'string' ? v : (JSON.stringify(v) ?? v)).slice(0, 600);
async function scenario(id, title, body) {
  console.log(`-- ${id} ${title}`);
  const checks = [];
  let adapter = null;
  const s = {
    id,
    check(name, ok, detail) {
      checks.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? undefined : short(detail) });
      console.log(`    ${ok ? 'ok  ' : 'FAIL'} ${name}${ok || detail === undefined ? '' : `\n         -> ${short(detail)}`}`);
      return !!ok;
    },
    notRun(name, reason) {
      checks.push({ name, status: 'NOT RUN', detail: reason });
      console.log(`    n/r  ${name}\n         -> ${reason}`);
    },
    /** A step the scenario describes on screen but that was driven by a direct call. */
    adapter(reason) {
      adapter = reason;
    },
  };
  try {
    await body(s);
  } catch (err) {
    s.check('the script ran to its end', false, String(err?.stack ?? err).split('\n').slice(0, 3).join(' | '));
  }
  let status = 'PASS';
  if (checks.some((c) => c.status === 'FAIL')) status = 'FAIL';
  else if (checks.length === 0 || checks.some((c) => c.status === 'NOT RUN')) status = 'NOT RUN';
  else if (adapter) status = 'PASS (adapter)';
  results.push({ id, title, status, adapter: adapter ?? undefined, checks });
  console.log(`${status.padEnd(7)} ${id}\n`);
}
function finish(name, more = {}) {
  fs.mkdirSync(OUT, { recursive: true });
  const count = results.reduce((n, r) => ({ ...n, [r.status]: (n[r.status] ?? 0) + 1 }), {});
  const file = path.join(OUT, `results-${name}.json`);
  fs.writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), count, ...more, results }, null, 1));
  console.log(JSON.stringify(count));
  console.log(`results: ${file}`);
  return results.some((r) => r.status === 'FAIL') ? 1 : 0;
}

// ── permissions: ENFORCE with the register's starter templates (as production runs) ────────────────────────────
/** What the ordinary officer role gives besides the register: a configured team gives ONLY template + overrides. */
const OFFICER_KEYS = ['read:Petition', 'write:Petition', 'edit:Petition', 'read:Incident', 'write:Incident', 'edit:Incident', 'read:Case', 'write:Case', 'edit:Case', 'read:Document', 'write:Document', 'read:WardAssignment', 'read:Report', 'read:Team', 'read:User', 'read:Calendar', 'read:DeadlineRuleVersion', 'read:Directory', 'operate:CaseGovernance', 'read:CaseGovernance', 'read:ProcessingStep'];
const LEADER_KEYS = [...OFFICER_KEYS, 'review:CaseGovernance'];

/** Idempotent. Returns null on success, else the reason it could not be done. */
async function ensureAuthz(client, admin, admin2) {
  const { call } = client;
  const mode = async () => data(await call(admin, 'GET', '/authz/mode'));
  await call(admin, 'POST', '/authz/templates/starters');
  const templates = rowsOf((await call(admin, 'GET', '/authz/templates')).body);
  const of = (code) => templates.find((t) => t.code === code)?.id;
  const officer = of('STARTER_STAY_OFFICER');
  const leader = of('STARTER_STAY_LEADER');
  const board = of('STARTER_LEADERSHIP');
  if (!officer || !leader || !board) return 'the starter templates of the register are not offered';
  const teams = rowsOf((await call(admin, 'GET', '/authz/teams')).body);
  const revisionOf = (id) => teams.find((t) => (t.teamId ?? t.id) === id)?.revision ?? 0;
  const configured = (id) => teams.find((t) => (t.teamId ?? t.id) === id)?.mode === 'EXPLICIT';
  const reason = 'UAT sổ tạm đình chỉ';
  const grants = (keys, audience) => keys.map((permission) => ({ permission, effect: 'GRANT', reach: 'TEAM_TREE', audience, reason }));
  const wanted = [
    ...[TEAMS.t1.id, TEAMS.t2.id].map((id) => [id, { memberTemplateId: officer, leaderTemplateId: leader, overrides: [...grants(OFFICER_KEYS, 'MEMBER'), ...grants(LEADER_KEYS, 'LEADER')] }]),
    [TEAMS.tl.id, { memberTemplateId: board, overrides: [] }],
  ];
  for (const [teamId, config] of wanted) {
    if (configured(teamId)) continue;
    const save = () => call(admin, 'PUT', `/authz/teams/${teamId}`, { mode: 'EXPLICIT', ...config, expectedRevision: revisionOf(teamId), reason });
    let saved = await save();
    // A permission with no narrower reach than "everything" is granted at ALL, as the starter templates do.
    const fixed = (saved.body?.error?.details ?? []).filter((d) => d.code === 'REACH_NOT_ALLOWED').map((d) => d.permission);
    if (fixed.length) {
      for (const o of config.overrides) if (fixed.includes(o.permission)) o.reach = 'ALL';
      saved = await save();
    }
    if (saved.status !== 200) return `saving the permissions of ${teamId} answered ${saved.status}: ${short(saved.body)}`;
  }
  if ((await mode())?.mode === 'ENFORCE') return null;
  const fingerprint = async (token) => data(await call(token, 'GET', '/authz/mode/comparison'))?.fingerprint;
  const asked = await call(admin, 'POST', '/authz/mode/requests', { reason, acknowledge: await fingerprint(admin) });
  const approved = await call(admin2, 'POST', `/authz/mode/requests/${data(asked)?.id}/approve`, { acknowledge: await fingerprint(admin2) });
  const now = await mode();
  return now?.mode === 'ENFORCE' ? null : `ENFORCE not reached: ${asked.status}/${approved.status} ${short(approved.body)}`;
}

module.exports = {
  ROOT, BACKEND, OUT, DEFAULT_DB, refuse, database, localHttp, accountsFile, newPassword, readAccounts,
  TEAMS, PEOPLE, userId, username, fromBackend, connect, api, data, rowsOf, sleep, ymd, vnDay, serverNow,
  results, short, scenario, finish, ensureAuthz, OFFICER_KEYS, LEADER_KEYS,
};
