/**
 * Shared helpers of the UAT of the approved scenarios DVX-xx-yy (uat/approved): target guards, the run state file,
 * the backend, HTTP, sample data through the API and results.
 *
 * LOCAL ONLY: 127.0.0.1:5433 and databases named pc02_uat_dvx*. The database is a copy of production and holds
 * personal data: nothing of a record that this harness did not create itself is ever printed or written.
 * Passwords are generated per seed, kept in <OS temp>/pc02-uat-dvx/state.json, never printed, never in the repository.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const L = require('../uat-so-tdc/lib.cjs');
const S = require('../uat-so-tdc/may-chu.cjs');

const { ROOT, BACKEND, fromBackend, data, rowsOf, sleep } = L;
const RUN_DB = 'pc02_uat_dvx_run';
const ORIGIN_DB = 'pc02_uat_dvx_prod';
const PORT = Number(process.env.UAT_API_PORT || 3983);
const TMP = path.join(os.tmpdir(), 'pc02-uat-dvx');
const STATE = path.join(TMP, 'state.json');
const EVIDENCE = path.join(ROOT, 'docs/test-evidence/don-vi');
const WIDE = 'fromDate=1990-01-01&toDate=2100-12-31';

const urlOf = (name) => `postgresql://postgres:postgres@127.0.0.1:5433/${name}`;
/** Only the run database and the scratch copies of the command-line tools; never the untouched original. */
function database(name = RUN_DB) {
  if (name === ORIGIN_DB || !/^pc02_uat_dvx_(run|cli[a-z0-9_]*)$/.test(name)) L.refuse(`not a database of this UAT: ${name}`);
  return L.database(urlOf(name));
}
// `timestamp without time zone` holds UTC: without this pg writes a Date in local time, seven hours off.
fromBackend('pg').defaults.parseInputDatesAsUTC = true;
const connect = (url) => L.connect(url);

// ── people of uat/approved/_bo-du-lieu-mau.md ───────────────────────────────────────────────────────────────────
const UNIT = {
  root: 'cmphry7lw00023un8l1va8obw', d1: 'team_doi1_pc02', to1: 'team_doi1_to1_pc02', to2: 'team_doi1_to2_pc02', to3: 'team_doi1_to3_pc02',
  d2: 'team_doi2_pc02', d3: 'team_doi3_pc02', d4: 'team_doi4_pc02', d5: 'team_doi5_pc02', t1: 'team_ct01_pc02', t5: 'team_ct05_pc02', t7: 'team_ct07_pc02', t8: 'team_ct08_pc02', t10: 'team_ct10_pc02',
  cs1: 'team_cs1_pc02', cs2: 'team_cs2_pc02', d7: 'cmrxocjm30058omn84h19pl3m',
};
/** Accounts the account tool issues (label -> username). */
const UNIT_ACCOUNTS = {
  t7a: 'tct7.canbo', t7b: 'tct7.canbo2', t7c: 'tct7.canbo3', t7t: 'tct7.truong', t8a: 'tct8.canbo', t10a: 'tct10.canbo',
  d4a: 'doi4.canbo', d4t: 'doi4.truong', cs2a: 'cs2.canbo',
};
/** Accounts this UAT creates itself: [role, team, canDispatch]. */
const OWN_ACCOUNTS = {
  d1a: ['OFFICER', UNIT.d1], d1b: ['OFFICER', UNIT.to2], t1a: ['OFFICER', UNIT.to1], t3a: ['OFFICER', UNIT.to3],
  dp: ['OFFICER', UNIT.d7, true], cp: ['OFFICER', UNIT.d3], goc: ['OFFICER', UNIT.root],
  ql: ['ADMIN'], ql2: ['ADMIN'], ph: ['OFFICER', 'ward:0'], ph2: ['OFFICER', 'ward:1'], td: ['OFFICER', UNIT.d7],
};
const username = (label) => UNIT_ACCOUNTS[label] ?? `uatdv.${label}`;
/** The accounts an `access` block of the catalogue walks. */
const WALK = ['t7a', 't7b', 't7t', 't8a', 't10a', 'd4a', 'd4t', 'cs2a', 'd1a', 'd1b', 'dp', 'cp', 'ql', 'ql2', 'ph', 'ph2', 'td'];

// ── state file ──────────────────────────────────────────────────────────────────────────────────────────────────
function readState() {
  if (!fs.existsSync(STATE)) L.refuse('no state file: run tools/uat-don-vi/seed.cjs first');
  return JSON.parse(fs.readFileSync(STATE, 'utf8'));
}
function writeState(patch) {
  fs.mkdirSync(TMP, { recursive: true });
  const old = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {};
  fs.writeFileSync(STATE, JSON.stringify({ ...old, ...patch }, null, 1), { mode: 0o600 });
}
const newPassword = () => `Uat-${randomBytes(18).toString('base64url')}!9a`;

// ── processes ───────────────────────────────────────────────────────────────────────────────────────────────────
/** A backend script run with ts-node on `dbName`; returns { code, out }. */
function tool(script, args, dbName, root = BACKEND) {
  const r = spawnSync(
    process.execPath,
    [path.join(BACKEND, 'node_modules/ts-node/dist/bin.js'), '--transpile-only', '-r', 'tsconfig-paths/register', script, ...args],
    { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26, env: { ...process.env, DATABASE_URL: database(dbName).url, TS_NODE_PROJECT: path.join(root, 'tsconfig.json') } },
  );
  return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

const healthy = (base) => fetch(`${base}/health`).then((r) => r.ok, () => false);

/**
 * The backend of the run database: the one already listening on PORT (server.cjs), else one started here and stopped
 * by `stop()`. Never a second one.
 */
async function server(dbName = RUN_DB, port = PORT) {
  const base = `http://127.0.0.1:${port}/api/v1`;
  if (await healthy(base)) {
    const who = fs.existsSync(path.join(TMP, 'server.json')) ? JSON.parse(fs.readFileSync(path.join(TMP, 'server.json'), 'utf8')) : {};
    if (who.db !== dbName) L.refuse(`port ${port} serves a backend this harness did not start for ${dbName}`);
    return { base, stop: () => {} };
  }
  if (!(await S.free(port))) L.refuse(`port ${port} is in use (set UAT_API_PORT)`);
  fs.mkdirSync(TMP, { recursive: true });
  const log = fs.openSync(path.join(TMP, `server-${dbName}.log`), 'w');
  const child = S.start(database(dbName), port, ['ignore', log, log]);
  fs.writeFileSync(path.join(TMP, 'server.json'), JSON.stringify({ db: dbName, port, pid: child.pid }));
  const stop = () => {
    S.stop(child);
    fs.rmSync(path.join(TMP, 'server.json'), { force: true });
  };
  const t0 = Date.now();
  while (!(await healthy(base))) {
    if (child.exitCode !== null) throw new Error(`the backend stopped: see ${path.join(TMP, `server-${dbName}.log`)}`);
    if (Date.now() - t0 > 240000) {
      stop();
      throw new Error('the backend did not answer in 4 minutes');
    }
    await sleep(500);
  }
  return { base, stop, log: path.join(TMP, `server-${dbName}.log`) };
}

// ── the product before the change ───────────────────────────────────────────────────────────────────────────────
const BASE_REF = '29205033';
/**
 * The backend of the commit before the work, started from a `git archive` of it in the OS temp folder, with the
 * installed packages linked. Same port as the other one, so both can never run at once.
 */
async function baseServer(dbName, port = PORT) {
  if (!(await S.free(port))) L.refuse(`port ${port} is in use: stop the other backend first`);
  const dir = path.join(TMP, 'base-code');
  const link = path.join(dir, 'backend/node_modules');
  const clean = () => {
    // The link first: a recursive delete must never walk into the real node_modules.
    if (fs.existsSync(link)) fs.rmdirSync(link);
    fs.rmSync(dir, { recursive: true, force: true });
  };
  clean();
  fs.mkdirSync(dir, { recursive: true });
  const sh = (cmd, args, cwd) => {
    const r = spawnSync(cmd, args, { cwd, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${cmd} ${args[0]}: ${r.stderr}`);
  };
  sh('git', ['archive', '--format=tar', '-o', path.join(dir, 'base.tar'), BASE_REF, 'backend', 'VERSION'], ROOT);
  sh('tar', ['-xf', 'base.tar'], dir);
  fs.symlinkSync(path.join(BACKEND, 'node_modules'), link, 'junction');
  const log = fs.openSync(path.join(TMP, 'server-base.log'), 'w');
  const child = spawn(
    process.execPath,
    [path.join(BACKEND, 'node_modules/ts-node/dist/bin.js'), '--transpile-only', '-r', 'tsconfig-paths/register', path.join(dir, 'backend/src/main.ts')],
    { cwd: BACKEND, stdio: ['ignore', log, log], env: { ...process.env, TS_NODE_PROJECT: path.join(dir, 'backend/tsconfig.json'), DATABASE_URL: database(dbName).url, PORT: String(port), THROTTLE_DISABLE: 'true', FEATURE_FLAG_CACHE_TTL_MS: '1000', NODE_ENV: 'development' } },
  );
  const base = `http://127.0.0.1:${port}/api/v1`;
  const stop = () => {
    S.stop(child);
    clean();
  };
  const t0 = Date.now();
  while (!(await healthy(base))) {
    if (child.exitCode !== null || Date.now() - t0 > 240000) {
      stop();
      throw new Error(`the backend of ${BASE_REF} did not start: see ${path.join(TMP, 'server-base.log')}`);
    }
    await sleep(500);
  }
  return { base, stop };
}

// ── HTTP ────────────────────────────────────────────────────────────────────────────────────────────────────────
const d = (r) => data(r);
/** Status and error code only: a message may carry a name out of the production copy. */
const brief = (r) => `${r.status}${r.status < 300 ? '' : ` ${[r.body?.code ?? r.body?.error?.code, ...(r.status === 400 ? [].concat(r.body?.message ?? []) : [])].filter(Boolean).join(' ').slice(0, 160)}`}`;

function client(base, state = readState()) {
  const http = L.api(base);
  const tokens = {};
  async function token(label) {
    if (!tokens[label]) {
      const res = await http.login(username(label), state.password);
      if (!res.token) throw new Error(`no login for ${label} (${res.status})`);
      tokens[label] = res.token;
    }
    return tokens[label];
  }
  const call = async (who, method, url, body) => http.call(who === null ? null : await token(who), method, url, body);
  async function bytes(who, method, url, body) {
    const res = await fetch(`${base}${url}`, { method, headers: { Authorization: `Bearer ${await token(who)}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, buf: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') };
  }
  async function upload(who, url, fields, name, type, buf) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('file', new Blob([buf], { type }), name);
    const res = await fetch(`${base}${url}`, { method: 'POST', headers: { Authorization: `Bearer ${await token(who)}` }, body: form });
    return { status: res.status, body: await res.json().catch(() => null) };
  }
  return { base, call, bytes, upload, token, login: http.login, raw: http.call };
}

/** Personal overrides, as an administrator sets them (Tổ 2 – Đội 1 is view-only since 22/12; officers hold no file right). */
const OVERRIDES = {
  d1a: { 'write:Document': null, 'read:Document': null, 'delete:Document': null, 'write:Petition': 'TEAM_TREE', 'edit:Petition': 'TEAM_TREE' },
  d1b: { 'write:Petition': 'TEAM_OWN', 'edit:Petition': 'TEAM_OWN', 'delete:Petition': 'TEAM_OWN', 'write:Document': null, 'read:Document': null, 'delete:Document': null },
  t1a: { 'write:Petition': 'TEAM_OWN', 'edit:Petition': 'TEAM_OWN' },
  t3a: { 'write:Petition': 'TEAM_OWN', 'edit:Petition': 'TEAM_OWN' },
  ph: { 'read:WardAssignment': 'TEAM_TREE', 'write:WardAssignment': 'TEAM_TREE', 'edit:WardAssignment': 'TEAM_TREE', 'delete:WardAssignment': 'TEAM_TREE' },
  ph2: { 'read:WardAssignment': 'TEAM_TREE', 'write:WardAssignment': 'TEAM_TREE', 'edit:WardAssignment': 'TEAM_TREE' },
  td: { 'read:WardAssignment': 'ALL', 'review:WardAssignment': 'ALL', 'matchSubjects:WardAssignment': 'ALL' },
};

/** Saves the override list of an account of this UAT (`entries` = OVERRIDES[label]; {} removes all). */
async function overrides(api, label, entries = OVERRIDES[label]) {
  const userId = `uatdv-u-${label}`;
  const save = async (list) => {
    const now = d(await api.call('ql', 'GET', `/authz/users/${userId}/overrides`));
    return api.call('ql', 'PUT', `/authz/users/${userId}/overrides`, {
      expectedToken: now?.token,
      reason: 'UATDV: quyền như quản trị viên cấp cho tài khoản kiểm thử',
      overrides: list.map(([permission, reach]) => ({ permission, effect: 'GRANT', reason: 'UATDV', ...(reach && { reach }) })),
    });
  };
  const list = Object.entries(entries);
  let res = await save(list);
  if (res.status !== 200) {
    // A permission with no narrower reach than "everything" is granted at ALL.
    const fixed = (res.body?.error?.details ?? res.body?.details ?? []).filter((x) => /REACH/.test(x.code)).map((x) => x.permission);
    res = await save(list.map(([p, r]) => [p, fixed.includes(p) || r === null ? 'ALL' : r]));
  }
  if (res.status !== 200) console.log(`  overrides of ${label}: ${brief(res)} ${short(res.body?.error?.details ?? res.body?.details ?? '')}`);
  return res.status === 200;
}

/** Cells of the first sheet of a workbook, as text. */
async function sheet(buf) {
  const ExcelJS = fromBackend('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const rows = [];
  wb.worksheets[0].eachRow((r) => rows.push(Array.from(r.values).slice(1).map((v) => (v === null || v === undefined ? '' : String(v)))));
  return rows;
}
const docxText = (buf) => {
  const PizZip = fromBackend('pizzip');
  return new PizZip(buf).file('word/document.xml').asText().replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
};
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%'), Buffer.alloc(200 * 1024, 'a'), Buffer.from('\ntrailer<<>>\n%%EOF\n')]);

// ── sample data ─────────────────────────────────────────────────────────────────────────────────────────────────
const yesterday = () => new Date(Date.now() - 86400000).toISOString().slice(0, 10);
/**
 * Records of one run. Every name carries `run`, so a list asked for `run` shows the records of this run only.
 */
function sample(api, pg, run = randomBytes(4).toString('hex')) {
  const state = readState();
  let n = 0;
  const senderOf = (label) => `${label} UATDV ${run}`;
  /** A petition entered through the API by `who`. */
  async function make(label, who, over = {}) {
    n += 1;
    const body = { receivedDate: yesterday(), senderName: over.senderName ?? senderOf(`${label} ${n}`), crimeChinhId: state.crimeId, detailContent: `UATDV ${run} ${label}`, ...over };
    const res = await api.call(who, 'POST', '/petitions', body);
    if (res.status !== 201) throw new Error(`set-up ${label} by ${who}: ${brief(res)}`);
    return { id: d(res).id, stt: d(res).stt, senderName: body.senderName };
  }
  const given = (label, unit, who = 'd1b', over = {}) => make(label, who, { huongXuLy: 'GIAO_DON', donViGiaiQuyet: unit, ...over });
  /** A petition as data written before the application linked units: by SQL. */
  async function old(label, row) {
    n += 1;
    const id = `uatdv-${run}-${label.toLowerCase()}-${n}`;
    const full = {
      id, stt: `1997-${parseInt(run.slice(0, 6), 16)}${n}`, senderName: senderOf(`${label} ${n}`), receivedDate: new Date(Date.now() - 86400000), detailContent: `UATDV ${run} ${label}`,
      crimeChinhId: state.crimeId, updatedAt: new Date(), ngayDeXuat: new Date(Date.now() - 86400000), ...row,
    };
    const keys = Object.keys(full);
    await pg.query(`INSERT INTO "petitions" (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')})`, Object.values(full));
    return { id, stt: full.stt, senderName: full.senderName };
  }
  const report = async (p, who, content, more = {}) => api.call(who, 'POST', `/petitions/${p.id}/results`, { content, ...more });
  const history = async (p, who, query = '') => api.call(who, 'GET', `/petitions/${p.id}/results${query}`);
  const detail = async (p, who = 'ql') => d(await api.call(who, 'GET', `/petitions/${p.id}`));
  const edit = async (p, who, body) => api.call(who, 'PUT', `/petitions/${p.id}`, { expectedUpdatedAt: (await detail(p))?.updatedAt, ...body });
  /** The rows of the list that belong to this run (or to `search`), as `who` sees them. */
  async function list(who, search = run, more = '') {
    const res = await api.call(who, 'GET', `/petitions?${WIDE}&limit=100&search=${encodeURIComponent(search)}${more}`);
    if (res.status !== 200) throw new Error(`list by ${who}: ${brief(res)}`);
    return rowsOf(res.body);
  }
  const sees = async (who, p) => (await list(who)).some((r) => r.id === p.id);
  /** d1b's petition for Tổ 7 with `count` reports by t7a. */
  async function reported(label, count) {
    const p = await given(label, 'Tổ công tác Số 7');
    for (let i = 1; i <= count; i += 1) {
      const r = await report(p, 't7a', `Báo cáo ${i} UATDV ${run}`);
      if (r.status !== 201) throw new Error(`set-up report ${i}: ${brief(r)}`);
    }
    return p;
  }
  return { run, make, given, old, report, history, detail, edit, list, sees, reported, senderOf };
}

// ── results ─────────────────────────────────────────────────────────────────────────────────────────────────────
const results = [];
const short = (v) => String(typeof v === 'string' ? v : (JSON.stringify(v) ?? v)).slice(0, 220);
/**
 * One scenario id. `body(t)` calls t.ok(what, condition, seen) / t.note(text) / t.notRun(reason).
 * PASS only with at least one check and no failed one; NOT RUN when it says so and nothing failed.
 */
async function scenario(id, body) {
  const only = process.env.UAT_ONLY;
  if (only && !only.split(',').includes(id)) return;
  const checks = [];
  const notes = [];
  let blocked = null;
  const t = {
    ok(what, cond, seen) {
      checks.push({ what, ok: !!cond, seen: seen === undefined ? undefined : short(seen) });
      return !!cond;
    },
    note: (text) => notes.push(text),
    notRun: (reason) => {
      blocked = reason;
    },
  };
  try {
    await body(t);
  } catch (err) {
    checks.push({ what: 'script error', ok: false, seen: short(String(err?.stack ?? err).split('\n').slice(0, 2).join(' ')) });
  }
  const bad = checks.filter((c) => !c.ok);
  const status = bad.length ? 'FAIL' : blocked || checks.length === 0 ? 'NOT RUN' : 'PASS';
  const show = (c) => `${c.what}${c.seen === undefined ? '' : `=${c.seen}`}`;
  const seen = [...notes, blocked, bad.length ? `NOT MET: ${bad.map(show).join(' | ')}` : checks.map(show).join(' | ')].filter(Boolean).join('; ');
  results.push({ id, status, seen, checks });
  console.log(`${id} ${status}  ${seen.slice(0, 900)}`);
}
/** Writes results-<name>.json, keeping the ids of earlier partial runs; exit code 1 on any FAIL. */
function finish(name) {
  fs.mkdirSync(EVIDENCE, { recursive: true });
  const file = path.join(EVIDENCE, `results-${name}.json`);
  const before = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).results : [];
  const all = [...before.filter((b) => !results.some((r) => r.id === b.id)), ...results].sort((a, b) => a.id.localeCompare(b.id));
  const countOf = (list) => list.reduce((n, r) => ({ ...n, [r.status]: (n[r.status] ?? 0) + 1 }), {});
  fs.writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), count: countOf(all), results: all }, null, 1));
  console.log(`${JSON.stringify(countOf(results))} -> ${file}`);
  return results.some((r) => r.status === 'FAIL') ? 1 : 0;
}

/** Walks every sample account against an `access` block: allowed must be 2xx, the others one of `deny`. */
async function access(t, api, { method, url, body, allow, deny = [403], mustNotContain = [] }) {
  const wrong = [];
  for (const who of WALK) {
    const res = await api.call(who, method, url, typeof body === 'function' ? await body(who) : body);
    const allowed = allow.includes(who);
    if (allowed ? res.status >= 300 : !deny.includes(res.status)) wrong.push(`${who}:${res.status}(expected ${allowed ? '2xx' : deny.join('/')})`);
    else if (!allowed && mustNotContain.some((s) => res.text.includes(s))) wrong.push(`${who}:refusal carries data`);
  }
  t.ok(`access ${method} walked ${WALK.length} accounts, allow=${allow.join(',')}`, wrong.length === 0, wrong.length ? wrong.join(' ') : 'as listed');
}

module.exports = {
  ROOT, BACKEND, RUN_DB, ORIGIN_DB, PORT, TMP, STATE, EVIDENCE, WIDE, UNIT, UNIT_ACCOUNTS, OWN_ACCOUNTS, WALK, PDF,
  database, connect, urlOf, readState, writeState, newPassword, username, tool, server, baseServer, client, sample, scenario, finish, access,
  results, OVERRIDES, overrides, d, brief, rowsOf, sleep, sheet, docxText, fromBackend, short, refuse: L.refuse,
};
