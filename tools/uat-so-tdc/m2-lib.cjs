/**
 * Shared parts of the milestone-2 HTTP UAT (workflow-m2.cjs, Task 106): the session, the additive fixtures, the
 * placeholders of the deep-test blocks and the executors of those blocks.
 *
 * LOCAL ONLY (lib.cjs guards: database on 127.0.0.1:5433 named pc02_uat_*, server on 127.0.0.1).
 *
 * ORACLE. Every expected value comes from the scenario text or the SPEC. Nothing is read from the product to decide
 * what it must answer. Fixtures are written by SQL (sample.cjs) so that they do not depend on the code under test.
 *
 * FIXTURES ARE ADDITIVE. `sample.cjs#loadSample` truncates the record tables; this run keeps the volume data of Task 103
 * on the same database, so it never calls it. The named set of `_bo-du-lieu-mau.md` was written once by `seed.cjs`
 * (ids `uat-e-<LABEL>`); a scenario that mutates something makes its OWN records with a label that carries its id.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const L = require('./lib.cjs');
const S = require('./sample.cjs');

const ROLES = ['cb1', 'cb2', 'ht', 'tt1', 'tt2', 'ld', 'qt', 'kq'];
const STANDARD_NOW = '2026-12-11T09:00:00+07:00';

class Unresolved extends Error {}

// ── server with the standard clock (the date of the sample set) ───────────────────────────────────────────────────
async function healthy(base) {
  try {
    return (await fetch(`${base}/health`, { signal: AbortSignal.timeout(3000) })).ok;
  } catch {
    return false;
  }
}

/** Starts the backend from source on `port` with the clock on the standard date. Returns { child, stop }. */
async function startServer(db, port, logFile, backend = L.BACKEND, now = STANDARD_NOW) {
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const log = fs.openSync(logFile, 'w');
  const child = spawn(
    process.execPath,
    ['--require', path.join(__dirname, 'fake-clock.cjs'), path.join(backend, 'node_modules/ts-node/dist/bin.js'), '--transpile-only', '-r', 'tsconfig-paths/register', 'src/main.ts'],
    {
      cwd: backend,
      stdio: ['ignore', log, log],
      env: { ...process.env, DATABASE_URL: db.url, PORT: String(port), THROTTLE_DISABLE: 'true', FEATURE_FLAG_CACHE_TTL_MS: '1000', NODE_ENV: 'development', UAT_FAKE_NOW: now },
    },
  );
  const base = `http://127.0.0.1:${port}/api/v1`;
  const until = Date.now() + 300_000;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error(`the backend stopped: see ${logFile}`);
    if (await healthy(base)) break;
    await L.sleep(1000);
  }
  if (!(await healthy(base))) throw new Error(`the backend did not become healthy: see ${logFile}`);
  const stop = () => {
    if (child.exitCode === null) {
      if (process.platform === 'win32') require('node:child_process').spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else child.kill();
    }
    fs.closeSync(log);
  };
  return { child, stop, base };
}

// ── the session ───────────────────────────────────────────────────────────────────────────────────────────────────
async function open(base) {
  const db = L.database();
  const accounts = L.readAccounts(db.name);
  const pg = await L.connect(db.url);
  const client = L.api(base);
  const who = {};
  for (const label of Object.keys(L.PEOPLE)) {
    who[label] = await client.login(L.username(label), accounts.password);
    if (!who[label].token) throw new Error(`${label} cannot sign in (HTTP ${who[label].status}); is the backend on ${db.name}?`);
  }
  const tk = Object.fromEntries(Object.entries(who).map(([k, v]) => [k, v.token]));
  const now = L.serverNow(tk.qt);
  const authz = await L.ensureAuthz(client, tk.qt, tk.qt2);
  const one = async (sql, params) => (await pg.query(sql, params)).rows[0] ?? null;
  const many = async (sql, params) => (await pg.query(sql, params)).rows;
  const q = {
    one,
    many,
    count: async (sql, params) => Number((await one(sql, params)).n),
    incident: (code) => one(`SELECT *, "status"::text AS status FROM "incidents" WHERE "code" = $1`, [code]),
    caseOf: (code) => one(`SELECT *, "status"::text AS status FROM "cases" WHERE "caseCode" = $1`, [code]),
    entryById: (id) => one(`SELECT e.*, e."status"::text AS status, e."register"::text AS register, to_char(e."limitationEndsOn", 'YYYY-MM-DD') AS d FROM "stay_entries" e WHERE e."id" = $1`, [id]),
    entry: (label) => one(`SELECT e.*, e."status"::text AS status, e."register"::text AS register, to_char(e."limitationEndsOn", 'YYYY-MM-DD') AS d FROM "stay_entries" e WHERE e."requestKey" = $1`, [`uat:${label}`]),
    entriesOfIncident: (code) =>
      many(`SELECT e.*, e."status"::text AS status, e."register"::text AS register FROM "stay_entries" e JOIN "incidents" i ON i."id" = e."incidentId" WHERE i."code" = $1 ORDER BY e."createdAt", e."code"`, [code]),
    entriesOfCase: (code) =>
      many(`SELECT e.*, e."status"::text AS status, e."register"::text AS register FROM "stay_entries" e JOIN "cases" c ON c."id" = e."caseId" WHERE c."caseCode" = $1 ORDER BY e."createdAt", e."code"`, [code]),
    history: (code) =>
      many(`SELECT h."fromStatus"::text AS "from", h."toStatus"::text AS "to" FROM "incident_status_history" h JOIN "incidents" i ON i."id" = h."incidentId" WHERE i."code" = $1 ORDER BY h."createdAt", h."id"`, [code]),
  };
  const call = (label, method, url, body) => client.call(tk[label], method, url, body);
  // An access token lives 15 minutes and a full run is longer: the sessions are renewed while the run goes on.
  setInterval(async () => {
    for (const label of Object.keys(L.PEOPLE)) {
      const again = await client.login(L.username(label), accounts.password).catch(() => null);
      if (again?.token) tk[label] = again.token;
    }
  }, 6 * 60_000).unref();
  return { db, pg, client, who, tk, now, authz, call, q, accounts, base };
}

// ── additive fixtures ─────────────────────────────────────────────────────────────────────────────────────────────
/** Reads the register counters of the database into sample.cjs's map, so a new entry gets a code nobody holds. */
async function seedCounters(pg) {
  S.counters.clear();
  const rows = (await pg.query(`SELECT "register"::text AS register, "year", "lastNumber" FROM "stay_code_counters"`)).rows;
  for (const r of rows) S.counters.set(`${r.register}:${r.year}`, r.lastNumber);
}

/** Writes the counters sample.cjs advanced back (never lower than what the database already has). */
async function syncCounters(pg) {
  for (const [key, last] of S.counters) {
    const [register, year] = key.split(':');
    const res = await pg.query(`UPDATE "stay_code_counters" SET "lastNumber" = GREATEST("lastNumber", $3), "updatedAt" = now() WHERE "register"::text = $1 AND "year" = $2`, [register, Number(year), last]);
    if (!res.rowCount) await S.insert(pg, 'stay_code_counters', { id: `uat-cnt-${register}-${year}`, register, year: Number(year), lastNumber: last, updatedAt: new Date().toISOString() });
  }
}

/** Runs a fixture writer on top of the current data; the codes it takes are saved. */
async function fixture(pg, write) {
  await seedCounters(pg);
  const out = await write(S);
  await syncCounters(pg);
  return out;
}

// ── placeholders of the deep-test blocks ──────────────────────────────────────────────────────────────────────────
const TEAM_IDS = { T1: L.TEAMS.t1.id, T1N: L.TEAMS.t1n.id, T2: L.TEAMS.t2.id, T10: L.TEAMS.t10.id, TL: L.TEAMS.tl.id };
const EXCEL_FILES = require('./m2-files.cjs').NAMES;
const EXCEL_DIR = process.env.UAT_EXCEL_DIR || 'C:/PC02/Refs/uat-so-tdc/run-excel';

/**
 * `ctx.labels` holds what the scenario's own fixture made: { entry: {label: id}, case: {...}, preview: {...} }.
 * A label nobody defined is Unresolved: the scenario is then NOT RUN with that reason, never guessed.
 */
function makeResolver(ctx) {
  const { q } = ctx;
  const own = (kind, label) => ctx.labels?.[kind]?.[label];
  async function one(kind, label) {
    switch (kind) {
      case 'user':
        if (!L.PEOPLE[label]) throw new Unresolved(`user ${label}`);
        return L.userId(label);
      case 'team':
        if (!TEAM_IDS[label]) throw new Unresolved(`team ${label}`);
        return TEAM_IDS[label];
      case 'entry': {
        const id = own('entry', label) ?? `uat-e-${label}`;
        if (!(await q.entryById(id))) throw new Unresolved(`entry ${label} (no such entry on this database)`);
        return id;
      }
      case 'code': {
        const id = own('entry', label) ?? `uat-e-${label}`;
        const e = await q.entryById(id);
        if (!e) throw new Unresolved(`code of ${label}`);
        return e.code;
      }
      case 'updatedAt': {
        const id = own('entry', label) ?? `uat-e-${label}`;
        const e = await q.entryById(id);
        if (!e) throw new Unresolved(`updatedAt of ${label}`);
        return new Date(e.updatedAt).toISOString();
      }
      case 'case': {
        const id = own('case', label);
        if (id) return id;
        const inc = await q.incident(label);
        if (inc) return inc.id;
        const c = await q.caseOf(label);
        if (c) return c.id;
        throw new Unresolved(`record ${label}`);
      }
      case 'file': {
        const name = EXCEL_FILES[label];
        if (!name) throw new Unresolved(`file ${label}`);
        return name;
      }
      case 'preview': {
        const id = own('preview', label);
        if (!id) throw new Unresolved(`preview ${label} (no preview was made for it)`);
        return id;
      }
      default:
        throw new Unresolved(`placeholder kind ${kind}`);
    }
  }
  const RE = /\{(entry|case|user|team|code|file|preview|updatedAt):([^}]+)\}/g;
  async function resolveString(text) {
    const matches = [...text.matchAll(RE)];
    let out = text;
    for (const m of matches) out = out.replace(m[0], await one(m[1], m[2]));
    return out;
  }
  async function resolve(value) {
    if (typeof value === 'string') return resolveString(value);
    if (Array.isArray(value)) return Promise.all(value.map(resolve));
    if (value && typeof value === 'object') return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await resolve(v)])));
    return value;
  }
  return { resolve, resolveString };
}

// ── executors of the deep-test blocks ─────────────────────────────────────────────────────────────────────────────
const ok2xx = (r) => r.status >= 200 && r.status < 300;
const said = (r) => [r.status, r.body?.error?.code, r.body?.error?.message ?? r.body?.message].join(' ');

/** Runs one read-only query (the contract of `db_assert`): in a READ ONLY transaction, so a block cannot change data. */
async function readOnly(pg, sql) {
  await pg.query('BEGIN READ ONLY');
  try {
    return (await pg.query(sql)).rows;
  } finally {
    await pg.query('ROLLBACK');
  }
}

async function runDbAssert(s, ctx, block, name = 'db_assert') {
  const sql = await ctx.res.resolveString(block.query);
  const rows = await readOnly(ctx.pg, sql);
  const expect = block.expect ?? {};
  const first = rows[0] ? Object.values(rows[0])[0] : undefined;
  if (expect.rows !== undefined) s.check(`${name}: ${expect.rows} row(s)`, rows.length === expect.rows, `rows=${rows.length} for ${sql.slice(0, 160)}`);
  if (expect.min_rows !== undefined) s.check(`${name}: at least ${expect.min_rows} row(s)`, rows.length >= expect.min_rows, `rows=${rows.length} for ${sql.slice(0, 160)}`);
  if (expect.value !== undefined) s.check(`${name}: value ${JSON.stringify(expect.value)}`, String(first) === String(expect.value), `got ${JSON.stringify(first)} for ${sql.slice(0, 200)}`);
}

async function runAuditAssert(s, ctx, block) {
  const sql = await ctx.res.resolveString(block.query);
  const rows = await readOnly(ctx.pg, sql);
  s.check(`audit_assert: ${block.expect_rows} audit row(s)`, rows.length === block.expect_rows, `rows=${rows.length}`);
  const row = rows[0] ?? {};
  for (const f of block.fields ?? []) s.check(`audit_assert: field ${f} is present`, row[f] !== undefined && row[f] !== null && row[f] !== '', row);
}

/**
 * `access`: the person of the scenario (`auth_role`) calls each route of the block. Allowed -> not refused; refused ->
 * 401/403/404 (or the exact status of `expected_status_by_role`) and none of `must_not_contain` in the answer.
 * A route the person may call that changes data is sent with an EMPTY body: the guard lets it through and the body
 * validation answers 400, so the named set is not changed by the probe itself; a route the person may NOT call is sent
 * with its declared body, so a wrongly open door shows up as a change in the database (the db_assert of the block).
 */
async function runAccess(s, ctx, tc, block) {
  const persona = block.auth_role ?? tc.determinism?.auth_role;
  const specs = [block, ...(block.also ?? [])];
  for (const spec of specs) {
    const method = spec.method ?? block.method ?? 'GET';
    const url = (await ctx.res.resolveString(spec.url)).replace(/^\/api\/v1/, '');
    const deny = spec.deny_status ?? block.deny_status ?? [401, 403, 404];
    const exact = (spec.expected_status_by_role ?? block.expected_status_by_role ?? {})[persona];
    const allowed = (spec.allow ?? block.allow ?? []).includes(persona);
    const must = await ctx.res.resolve(spec.must_not_contain ?? (spec === block ? [] : block.must_not_contain ?? []));
    const declared = spec.body ? await ctx.res.resolve(spec.body) : undefined;
    // A refused (or exactly-answered) route gets a body the route would accept, so the refusal is the permission check and
    // not a body validation that happens to come first; an allowed route keeps the empty body (see above).
    const needsReal = !allowed || exact !== undefined;
    const body = method === 'GET' ? undefined : needsReal ? declared ?? (await validBodyFor(ctx, url, method)) : {};
    const res = await ctx.call(persona, method, url, body);
    const label = `${persona} ${method} ${url.replace(/uat-e-/g, '').slice(0, 90)}`;
    if (exact !== undefined) s.check(`${label}: exactly ${exact}`, res.status === exact, said(res));
    else if (allowed) s.check(`${label}: allowed (not ${deny.join('/')}, not 5xx)`, !deny.includes(res.status) && res.status < 500, said(res));
    else s.check(`${label}: refused (${deny.join('/')})`, deny.includes(res.status), said(res));
    if (!allowed || exact !== undefined) {
      // The error envelope of a refusal carries its own `"code"` key (the error code); a scenario that forbids `"code"` means
      // the entry's code field, so the envelope is taken out before looking. Recorded as an adapter.
      const shown = envelopeless(res);
      if (must.includes('"code"') && shown !== String(res.text)) s.adapter('the refusal envelope {"error":{"code":..}} is not counted as a leaked entry code (SDC-01-02 wording)');
      const leaked = must.filter((m) => m && shown.includes(m));
      if (must.length) s.check(`${label}: the answer holds none of ${must.map((m) => JSON.stringify(m)).join(', ')}`, leaked.length === 0, `found ${leaked.join(', ')} in ${String(res.text).slice(0, 200)}`);
    }
  }
}

/** The text of an answer without its error envelope: what is left of a refusal is what it would leak. */
function envelopeless(res) {
  const b = res.body;
  if (!b || typeof b !== 'object' || !('error' in b)) return String(res.text);
  const { error, ...rest } = b; // eslint-disable-line no-unused-vars
  return JSON.stringify(rest);
}

/** A body the route would accept for the entry named in the url, built from the entry as it is now. */
async function validBodyFor(ctx, url, method) {
  const m = /\/stay-register\/entries\/([^/?]+)(?:\/([a-z-]+(?:\/[a-z-]+)?))?/.exec(url);
  if (!m) return {};
  const row = await ctx.pg.query(`SELECT "code", "recordKind"::text AS "recordKind", "updatedAt" FROM "stay_entries" WHERE "id" = $1`, [m[1]]);
  const e = row.rows[0];
  const expectedUpdatedAt = e ? new Date(e.updatedAt).toISOString() : new Date().toISOString();
  const action = m[2] ?? '';
  const today = '2026-12-11';
  switch (action) {
    case 'with-data': return { confirmCode: e?.code ?? 'TDC-0000-00000', expectedUpdatedAt };
    case 'reviews': return { expectedUpdatedAt, reviewedOn: today, content: 'UAT probe' };
    case 'restore': return { expectedUpdatedAt, restoreDecisionNumber: 'PROBE/QĐ', restoreDecisionDate: today, restoreBasis: 'UAT probe', restoreResult: e?.recordKind === 'CASE' ? 'DANG_DIEU_TRA_XAC_MINH' : 'DANG_XAC_MINH' };
    case 'recognise-expiry': return { expectedUpdatedAt, decisionNumber: 'PROBE/QĐ', decisionDate: today, result: 'TDC_HET_THOI_HIEU', reason: 'UAT probe' };
    case 'limitation/manual': return { expectedUpdatedAt, endsOn: '2030-01-01', reason: 'UAT probe' };
    case 'limitation/not-applicable': return { expectedUpdatedAt, reason: 'UAT probe' };
    case 'attach': return { expectedUpdatedAt, recordId: 'uat-probe' };
    case 'merge': return { expectedUpdatedAt, recordId: 'uat-probe' };
    default: return { expectedUpdatedAt, reason: 'UAT probe' };
  }
}

/** Uploads a workbook of the sample set to `POST /stay-register/import/preview` as `who`; answers like `call`. */
async function uploadPreview(ctx, who, fileKey, recordKind = 'INCIDENT') {
  const name = EXCEL_FILES[fileKey];
  const buf = fs.readFileSync(path.join(EXCEL_DIR, name));
  const form = new FormData();
  form.append('file', new Blob([buf]), name);
  form.append('recordKind', recordKind);
  const res = await fetch(`${ctx.base}/stay-register/import/preview`, { method: 'POST', headers: { Authorization: `Bearer ${ctx.tk[who]}` }, body: form });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, body, text, data: body?.data ?? body };
}

module.exports = {
  uploadPreview, ROLES, STANDARD_NOW, Unresolved, TEAM_IDS, EXCEL_FILES, EXCEL_DIR,
  healthy, startServer, open, seedCounters, syncCounters, fixture, makeResolver, ok2xx, said, readOnly,
  runDbAssert, runAuditAssert, runAccess,
};
