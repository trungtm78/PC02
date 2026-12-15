/**
 * The scenarios of the matrix that need the system BEFORE the deployment as well as after it, on copies of the
 * production snapshot of this machine: the migration and its rollback (SDC-10-05, 10-06, 10-08) and the clock of the
 * processing flow across the deployment (SDC-11-11).
 *
 *   node tools/uat-so-tdc/m2-migration.cjs prev          once: the copy at the previous version (about half an hour)
 *   node tools/uat-so-tdc/m2-migration.cjs 10-05 10-06 10-08 11-11      (10-06 and 10-08 use the copy 10-05 migrated)
 *
 * "Before" is the backend of the branch point at UAT_OLD_BACKEND (`git archive <base> backend`, dependencies and keys
 * copied, client generated), "after" the backend of this tree. Every database it writes is its own, named
 * pc02_uat_so_tdc_ag3*; the snapshot and the databases of other runs are only ever the TEMPLATE of a copy.
 * MIG_BASE names an already migrated copy of the same snapshot for 10-06 and 10-08 when the copy 10-05 migrates does not
 * exist yet (the previous version of the snapshot takes about an hour to build).
 * LOCAL ONLY (lib.cjs guards: 127.0.0.1:5433, server on 127.0.0.1). Nothing expected is read from the product.
 *
 * Results are merged into ket-qua/resultats-http-rerun.json. Exit 1 when a check fails or nothing ran.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { randomBytes, createHash } = require('node:crypto');

const PREFIX = 'pc02_uat_so_tdc_ag3';
const HOST = 'postgresql://postgres:postgres@127.0.0.1:5433';
const DB = {
  prev: `${PREFIX}_prev`,
  mig: `${PREFIX}_mig`,
  loaded: `${PREFIX}_loaded`,
  a: `${PREFIX}_back_a`,
  b: `${PREFIX}_back_b`,
  c: `${PREFIX}_back_c`,
  flowBefore: `${PREFIX}_flow_old`,
  flowAfter: `${PREFIX}_flow_new`,
};
const PORT = Number(process.env.UAT_API_PORT || 3983);
const WEB_PORT = Number(process.env.UAT_WEB_PORT || 5193);
const SHOTS = process.env.UAT_SHOTS || 'C:/PC02/Refs/uat-so-tdc/browser-ag3';
const OUT = process.env.UAT_MIGRATION_OUT || 'C:/PC02/Refs/uat-so-tdc/migration-ag3';
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
// The screen helpers read their ports and database from the environment when they are loaded.
// The pages are on the real clock, as the servers of the rollback scenarios are.
Object.assign(process.env, { UAT_API_PORT: String(PORT), UAT_WEB_PORT: String(WEB_PORT), UAT_SHOTS: SHOTS, E2E_DB: `${HOST}/${DB.a}`, UAT_CLOCK_OFFSET_MS: '0' });

const L = require('./lib.cjs');
const U = require('./browser-m2-lib.cjs');

const SOURCE = process.env.MIG_SOURCE || 'pc02_that';
const FLOW_SOURCE = process.env.FLOW_SOURCE || 'pc02_uat_so_tdc_b3old';
const OLD = process.env.UAT_OLD_BACKEND || 'C:/PC02/Refs/uat-so-tdc/oldmain/backend';
const NEW = L.BACKEND;
const PSQL = 'C:/Program Files/PostgreSQL/18/bin/psql.exe';
const ROLLBACK = path.join(NEW, 'scripts/rollback/stay-register-down.sql');
const RESULTS = path.join(__dirname, 'ket-qua/resultats-http-rerun.json');
const PASSWORD = `Ag3-${randomBytes(12).toString('base64url')}!9a`;
const REGISTER_SUBJECTS = ['SuspensionEntry', 'DiscontinuationEntry'];

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });

// ── results ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const results = new Map();
let current = null;
const short = (v) => String(typeof v === 'string' ? v : (JSON.stringify(v) ?? v)).slice(0, 600);
function scenario(id) {
  current = { id, checks: [], notes: [], failed: 0 };
  results.set(id, current);
  console.log(`-- ${id}`);
}
function check(name, ok, detail) {
  current.checks.push(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === undefined ? '' : ` -> ${short(detail)}`}`);
  if (!ok) current.failed += 1;
  console.log(`    ${current.checks.at(-1)}`);
  return !!ok;
}
function note(text) {
  current.notes.push(text);
  console.log(`    note ${text}`);
}

function save() {
  if (!results.size) return;
  const file = fs.existsSync(RESULTS) ? JSON.parse(fs.readFileSync(RESULTS, 'utf8')) : { results: [] };
  const merged = new Map(file.results.map((r) => [r.id, r]));
  for (const [id, r] of results) {
    const http = r.failed ? 'FAIL' : !r.checks.length ? 'NOT RUN' : 'PASS (adapter)';
    merged.set(id, { id, http, at: new Date().toISOString(), runner: 'm2-migration.cjs', checks: r.checks, notes: r.notes });
    console.log(`${http.padEnd(14)} ${id}`);
  }
  file.results = [...merged.values()];
  fs.writeFileSync(RESULTS, `${JSON.stringify(file, null, 1)}\n`);
}

// ── databases ───────────────────────────────────────────────────────────────────────────────────────────────────────
const urlOf = (name) => `${HOST}/${name}`;
const open = (name) => L.connect(urlOf(name));

async function copy(name, template) {
  if (!name.startsWith(PREFIX)) L.refuse(`${name} is not a database of this script`);
  const admin = await L.connect(`${HOST}/postgres`);
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${name}" TEMPLATE "${template}"`);
  } finally {
    await admin.end();
  }
}

function run(label, cmd, args, { cwd = NEW, env = {} } = {}) {
  const started = Date.now();
  const res = spawnSync(cmd, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const out = `${res.stdout || ''}${res.stderr ? `\n[stderr]\n${res.stderr}` : ''}`;
  fs.writeFileSync(path.join(OUT, `${label}.log`), out);
  return { status: res.status, out, seconds: Math.round((Date.now() - started) / 1000) };
}
const migrate = (label, backend, db) => run(label, process.execPath, [path.join(backend, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'], { cwd: backend, env: { DATABASE_URL: urlOf(db) } });
const rollback = (label, db) => run(label, PSQL, ['-h', '127.0.0.1', '-p', '5433', '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-f', ROLLBACK], { env: { PGPASSWORD: 'postgres' } });
const lastLines = (text, n = 3) => text.trim().split(/\r?\n/).slice(-n).join(' | ').slice(0, 500);

/** What the registers add to the database, counted from the catalogue. */
async function objects(pg) {
  const one = async (sql) => Number((await pg.query(sql)).rows[0].n);
  return {
    stayTables: await one(`SELECT count(*) AS n FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'stay\\_%'`),
    incidentColumns: await one(`SELECT count(*) AS n FROM information_schema.columns WHERE table_name = 'incidents' AND column_name IN ('capDoToiPham','ngayXayRa')`),
    crimeColumn: await one(`SELECT count(*) AS n FROM information_schema.columns WHERE table_name = 'crimes' AND column_name = 'defaultSeverity'`),
    teamShadows: await one(`SELECT count(*) AS n FROM information_schema.columns WHERE table_name = 'teams' AND column_name IN ('name_bd','tim_kiem_bd')`),
    flag: await one(`SELECT count(*) AS n FROM feature_flags WHERE key = 'stay-register'`),
  };
}

// ── servers ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const healthy = async () => {
  try {
    const res = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(2500) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
};

/** A backend of `backend` on `db`; `clock`: its time starts there and is moved with `setNow`. */
async function serve(backend, db, label, clock) {
  if (await healthy()) L.refuse(`port ${PORT} is already serving`);
  const log = fs.openSync(path.join(OUT, `server-${label}.log`), 'w');
  const env = { ...process.env, DATABASE_URL: urlOf(db), PORT: String(PORT), THROTTLE_DISABLE: 'true', FEATURE_FLAG_CACHE_TTL_MS: '1000', NODE_ENV: 'development' };
  delete env.UAT_FAKE_NOW;
  // The copy of the previous version holds no signing keys of its own: it signs with the development keys of this tree.
  if (backend === OLD) Object.assign(env, { JWT_PRIVATE_KEY_PATH: path.join(NEW, 'keys/private.pem'), JWT_PUBLIC_KEY_PATH: path.join(NEW, 'keys/public.pem') });
  const preload = clock ? ['--require', path.join(__dirname, 'm2-clock.cjs')] : [];
  if (clock) env.UAT_FAKE_NOW = clock;
  const child = spawn(process.execPath, [...preload, path.join(backend, 'node_modules/ts-node/dist/bin.js'), '--transpile-only', '-r', 'tsconfig-paths/register', 'src/main.ts'], { cwd: backend, env, stdio: ['ignore', log, log, 'ipc'] });
  // A start from source compiles the whole backend: several minutes on a loaded machine.
  const until = Date.now() + 600_000;
  while (Date.now() < until && !(await healthy())) {
    if (child.exitCode !== null) throw new Error(`the backend ${label} stopped: see ${OUT}/server-${label}.log`);
    await L.sleep(1000);
  }
  if (!(await healthy())) throw new Error(`the backend ${label} did not become healthy`);
  const client = L.api(BASE);
  const tokens = {};
  const call = async (who, method, url, body) => {
    const login = async () => {
      const res = await client.login(L.username(who), PASSWORD);
      if (!res.token) throw new Error(`${who} cannot sign in on ${label} (HTTP ${res.status})`);
      tokens[who] = res.token;
    };
    if (!tokens[who]) await login();
    let answer = await client.call(tokens[who], method, url, body);
    if (answer.status === 401) {
      await login();
      answer = await client.call(tokens[who], method, url, body);
    }
    // After a jump of the clock the permission configuration in memory is refused until it is confirmed again.
    for (let i = 0; i < 15 && answer.status === 503; i += 1) {
      await L.sleep(1000);
      answer = await client.call(tokens[who], method, url, body);
    }
    return answer;
  };
  return {
    call,
    client,
    health: healthy,
    async setNow(iso) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('the server did not answer the clock message')), 10_000);
        child.once('message', () => (clearTimeout(timer), resolve()));
        child.send({ uatNow: iso });
      });
      for (const who of Object.keys(tokens)) delete tokens[who];
    },
    async stop() {
      if (child.exitCode === null) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      fs.closeSync(log);
      const end = Date.now() + 30_000;
      while (Date.now() < end && (await healthy())) await L.sleep(500);
      await L.sleep(1500);
    },
  };
}

const ok2xx = (res) => res.status >= 200 && res.status < 300;
const said = (res) => `HTTP ${res.status} ${ok2xx(res) ? '' : String(res.text).slice(0, 300)}`;
const body = (res) => res.body?.data ?? res.body;
const totalOf = (res) => res.body?.total ?? res.body?.meta?.total ?? res.body?.data?.total ?? null;

// ── accounts ────────────────────────────────────────────────────────────────────────────────────────────────────────
/** The permissions of the registry of `backend` (rows a deployment seeds), all given to ADMIN. */
async function seedPermissions(pg) {
  L.fromBackend('ts-node').register({ transpileOnly: true, project: path.join(NEW, 'tsconfig.json') });
  const registry = require(path.join(NEW, 'prisma/seed-permissions.ts')).SEED_PERMISSIONS;
  for (const x of registry) await pg.query(`INSERT INTO permissions (id, action, subject, description) VALUES (gen_random_uuid()::text, $1, $2, $3) ON CONFLICT (action, subject) DO NOTHING`, [x.action, x.subject, x.description ?? null]);
}

/**
 * The accounts of the run on a copy: `qt` (ADMIN), `cb1` (officer) and `tt1` (leader) of `team`. The officer and the
 * leader get the record rights of an officer and the rights of the two registers.
 */
async function accounts(pg, team) {
  const hash = await L.fromBackend('bcrypt').hash(PASSWORD, 10);
  const admin = (await pg.query(`SELECT id FROM roles WHERE name = 'ADMIN'`)).rows[0].id;
  await pg.query(`INSERT INTO role_permissions ("roleId","permissionId") SELECT $1, id FROM permissions ON CONFLICT DO NOTHING`, [admin]);
  const roles = { qt: admin };
  for (const [label, keys] of [['cb1', L.OFFICER_KEYS], ['tt1', L.LEADER_KEYS]]) {
    roles[label] = `ag3-role-${label}`;
    await pg.query(`INSERT INTO roles (id, name, "updatedAt") VALUES ($1, $1, now()) ON CONFLICT (id) DO NOTHING`, [roles[label]]);
    await pg.query(`INSERT INTO role_permissions ("roleId","permissionId") SELECT $1, id FROM permissions WHERE action || ':' || subject = ANY($2) OR subject = ANY($3) ON CONFLICT DO NOTHING`, [roles[label], keys, REGISTER_SUBJECTS]);
  }
  for (const [label, last, first] of [['qt', 'Lý Quản', 'Trị'], ['cb1', 'Nguyễn Văn', 'Bình'], ['tt1', 'Phạm Quốc', 'Tuấn']]) {
    await pg.query(
      `INSERT INTO users (id, username, email, "passwordHash", "roleId", "isActive", "twoFaSetupRequired", "firstName", "lastName", phone, "updatedAt")
       VALUES ($1,$2,$3,$4,$5,true,false,$6,$7,'0900000000',now()) ON CONFLICT (id) DO UPDATE SET "passwordHash" = EXCLUDED."passwordHash"`,
      [L.userId(label), L.username(label), `${label}@ag3.local`, hash, roles[label], first, last],
    );
    if (label !== 'qt' && team) await pg.query(`INSERT INTO user_teams ("userId","teamId","isLeader") VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [L.userId(label), team, label === 'tt1']);
  }
}

// ── the copy at the previous version ────────────────────────────────────────────────────────────────────────────────
async function makePrevious() {
  console.log(`copy ${SOURCE} -> ${DB.prev}, then the migrations of the previous version (about half an hour)`);
  await copy(DB.prev, SOURCE);
  const res = migrate('prev-migrate-deploy', OLD, DB.prev);
  console.log(`exit ${res.status} in ${res.seconds} s`);
  if (res.status !== 0) process.exitCode = 1;
}

// ── SDC-10-05 ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** The control figures of the scenario, read through the requests the screens make, and the rows of the tables. */
async function controlFigures(server, db) {
  const pg = await open(db);
  const count = async (table) => Number((await pg.query(`SELECT count(*) AS n FROM "${table}" WHERE "deletedAt" IS NULL`)).rows[0].n);
  const rows = { incidents: await count('incidents'), cases: await count('cases'), petitions: await count('petitions') };
  await pg.end();
  const read = async (url) => {
    const res = await server.call('qt', 'GET', url);
    if (!ok2xx(res)) throw new Error(`${url}: ${said(res)}`);
    return res;
  };
  // A period wide enough for every record of the snapshot: without one the screens count the current month only.
  const inc = 'fromDateRange=2000-01-01&toDateRange=2026-12-31';
  const cas = 'fromDate=2000-01-01&toDate=2026-12-31';
  const incidents = (await read(`/incidents/stats?${inc}`)).body;
  const cases = (await read(`/cases/stats?${cas}`)).body;
  const reports = {};
  for (const kind of ['vu-an', 'vu-viec']) reports[kind] = body(await read(`/reports/tdac/${kind}?fromDate=2000-01-01&toDate=2026-12-31`));
  return {
    rows,
    cards: { incidentsSuspended: incidents.byGroup?.['tam-dinh-chi'], casesSuspended: cases.byGroup?.['tam-dinh-chi'], casesDiscontinued: cases.byGroup?.['dinh-chi'] },
    lists: {
      incidents: totalOf(await read(`/incidents?limit=1&phase=tam-dinh-chi&${inc}`)),
      cases: totalOf(await read(`/cases?limit=1&statusGroup=tam-dinh-chi&${cas}`)),
      discontinued: totalOf(await read(`/cases?limit=1&statusGroup=dinh-chi&${cas}`)),
    },
    reports,
  };
}

/** Everything of the reports but the instant they were made at. */
const steady = (figures) => JSON.stringify(figures, (key, value) => (/^(generatedAt|createdAt|timestamp|asOf)$/.test(key) ? undefined : value));
const digest = (figures) => createHash('sha256').update(steady(figures)).digest('hex').slice(0, 12);

/** A hash of the columns the two record tables had before the migration (the search shadows left out). */
async function fingerprint(db, columns) {
  const pg = await open(db);
  const out = { columns: {} };
  for (const table of ['cases', 'incidents']) {
    const now = (await pg.query(`SELECT column_name AS c, data_type || ' ' || udt_name AS t FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`, [table])).rows;
    out.columns[table] = columns?.[table] ?? now;
    const left = now.map((r) => r.c).filter((c) => !out.columns[table].some((b) => b.c === c) || /_bd$/.test(c));
    out[table] = (await pg.query(`SELECT count(*)::int AS n, md5(coalesce(string_agg(md5((to_jsonb(t) - $1::text[])::text), '' ORDER BY t.id), '')) AS h FROM "${table}" t`, [left])).rows[0];
    out[`${table}Types`] = out.columns[table].every((b) => now.some((r) => r.c === b.c && r.t === b.t));
  }
  await pg.end();
  return out;
}

async function sdc1005() {
  scenario('SDC-10-05');
  await copy(DB.mig, DB.prev);
  let pg = await open(DB.mig);
  await seedPermissions(pg);
  await accounts(pg);
  const before = await objects(pg);
  await pg.end();
  check('precondition: the copy is at the previous version (no object of the registers)', before.stayTables === 0 && before.incidentColumns === 0 && before.flag === 0, before);
  const print = await fingerprint(DB.mig);

  let server = await serve(OLD, DB.mig, '10-05-old');
  const figures = await controlFigures(server, DB.mig);
  await server.stop();
  fs.writeFileSync(path.join(OUT, '10-05-before.json'), JSON.stringify(figures, null, 1));
  note(`figures before: ${short({ rows: figures.rows, cards: figures.cards, reports: digest(figures.reports) })}`);
  check('precondition: the figures of the control are not all empty', figures.rows.incidents > 0 && figures.rows.cases > 0 && figures.rows.petitions > 0 && figures.cards.incidentsSuspended > 0, figures.rows);

  const deploy = migrate('10-05-migrate-deploy', NEW, DB.mig);
  check('`prisma migrate deploy` ends without an error', deploy.status === 0, `exit ${deploy.status} in ${deploy.seconds} s on this machine; ${lastLines(deploy.out, 2)}`);

  const epic = fs.readdirSync(path.join(NEW, 'prisma/migrations')).filter((name) => !fs.existsSync(path.join(OLD, 'prisma/migrations', name)));
  const audit = run('10-05-audit', process.execPath, [path.join(__dirname, 'thu-lui-tren-ban-sao.cjs'), '--only', 'audit'], { env: { UAT_MIGRATION_OUT: OUT } });
  check(`the ${epic.length} migration files of this epic drop no column and no table, truncate, delete and rename nothing`, audit.status === 0 && epic.length > 0, lastLines(audit.out, 2));
  note(`besides tables, columns and enum values the files create indexes, functions and triggers, insert settings and catalogue rows and backfill the new column incidents."ngayXayRa": ${lastLines(audit.out.split('total')[1]?.split('PASS')[0] ?? '', 14)}`);

  server = await serve(NEW, DB.mig, '10-05-new');
  const health = await server.health();
  check('the server starts and GET /api/v1/health answers "ok"', (health?.status ?? health?.data?.status) === 'ok', health);
  const after = await controlFigures(server, DB.mig);
  await server.stop();
  fs.writeFileSync(path.join(OUT, '10-05-after.json'), JSON.stringify(after, null, 1));
  check('the number of Vụ việc, Vụ án and Đơn thư is that before the migration', steady(after.rows) === steady(figures.rows), [figures.rows, after.rows]);
  check('the figures of the cards "Tạm đình chỉ" and "Đình chỉ" and the totals behind them are those before', steady([after.cards, after.lists]) === steady([figures.cards, figures.lists]), [figures.cards, figures.lists, after.cards, after.lists]);
  // AC-R01: the one difference allowed between the builds is in the rows grouped by reason (2.x and 5.6.x).
  const byReason = (row) => /^(2|5\.6)\./.test(row.rowKey);
  const kept = (reports) => Object.fromEntries(Object.entries(reports).map(([kind, report]) => [kind, report.rows.filter((row) => !byReason(row))]));
  check('the reports TĐC (/reports/tdac, vụ án and vụ việc) answer the same as before, the rows grouped by reason aside (AC-R01)', steady(kept(after.reports)) === steady(kept(figures.reports)) && Object.values(figures.reports).every((r) => r.rows.length > 0), [digest(kept(figures.reports)), digest(kept(after.reports))]);
  for (const [kind, report] of Object.entries(after.reports)) {
    const apart = report.rows.filter((row) => byReason(row) && row.total !== figures.reports[kind].rows.find((r) => r.rowKey === row.rowKey)?.total).map((row) => `${row.rowKey}: ${figures.reports[kind].rows.find((r) => r.rowKey === row.rowKey)?.total} then ${row.total}`);
    if (apart.length) note(`rows by reason of the report ${kind} that changed with the build (${apart.join('; ')}): the branch counts each reason in its own row (commit 5055c61b), as AC-R01 allows`);
  }
  const printed = await fingerprint(DB.mig, print.columns);
  check('no column that existed before on cases or incidents changed its type or a value (search shadows left out)', printed.casesTypes && printed.incidentsTypes && printed.cases.h === print.cases.h && printed.incidents.h === print.incidents.h && printed.cases.n === print.cases.n && printed.incidents.n === print.incidents.n, { cases: printed.cases.n, incidents: printed.incidents.n });
}

// ── the registers loaded from the records: the state the rollback scenarios start from ──────────────────────────────
function loadRegisters(label, db, actor) {
  const args = [path.join(NEW, 'node_modules/ts-node/dist/bin.js'), '--transpile-only', '-r', 'tsconfig-paths/register', 'src/stay-register/cli/nap-so-tu-ho-so.ts'];
  const env = { DATABASE_URL: urlOf(db) };
  const dry = run(`${label}-load-dry`, process.execPath, args, { env });
  const n = Number(/Bản ghi sẽ tạo:\s*(\d+)/.exec(dry.out)?.[1]);
  if (dry.status !== 0 || !Number.isFinite(n)) throw new Error(`the dry run of the load failed: ${lastLines(dry.out)}`);
  if (n === 0) return 0;
  const real = run(`${label}-load`, process.execPath, [...args, '--that', '--nguoi-thuc-hien', actor, '--xac-nhan', String(n)], { env });
  if (real.status !== 0) throw new Error(`the load failed: ${lastLines(real.out)}`);
  return n;
}

async function ensureLoaded() {
  const admin = await L.connect(`${HOST}/postgres`);
  const has = (await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB.loaded])).rowCount > 0;
  await admin.end();
  if (!has) {
    const source = process.env.MIG_BASE || DB.mig;
    await copy(DB.loaded, source);
    let pg = await open(DB.loaded);
    await seedPermissions(pg);
    await accounts(pg);
    await pg.end();
    const n = loadRegisters('loaded', DB.loaded, L.username('qt'));
    pg = await open(DB.loaded);
    await pg.query(`UPDATE feature_flags SET enabled = true WHERE key = 'stay-register'`);
    await pg.end();
    console.log(`${DB.loaded}: copied from ${source}, ${n} entries loaded from the records`);
  }
  if (process.env.MIG_BASE) note(`the migrated copy is ${process.env.MIG_BASE}, a copy of the same snapshot brought to this version by the migrations of this tree`);
}

const registerCounts = async (pg) =>
  (await pg.query(`SELECT (SELECT count(*) FROM stay_entries)::int AS entries, (SELECT count(*) FROM stay_entries WHERE source = 'MANUAL')::int AS manual, (SELECT count(*) FROM stay_entries WHERE source = 'EXCEL')::int AS excel, (SELECT count(*) FROM stay_entry_reviews)::int AS reviews`)).rows[0];

// ── SDC-10-06 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function sdc1006() {
  scenario('SDC-10-06');
  await ensureLoaded();
  await copy(DB.a, DB.loaded);
  let pg = await open(DB.a);
  await accounts(pg);
  const only = await registerCounts(pg);
  check('precondition: the register holds only entries made from the records (none typed, none imported, no review)', only.entries > 0 && only.manual === 0 && only.excel === 0 && only.reviews === 0, only);
  const record = (await pg.query(`SELECT i.id, i.code FROM incidents i WHERE i.status = 'TIEP_NHAN' AND i."deletedAt" IS NULL AND i."assignedTeamId" IS NOT NULL AND i."capDoToiPham" IS NULL AND NOT EXISTS (SELECT 1 FROM stay_entries e WHERE e."incidentId" = i.id) ORDER BY i."createdAt" DESC LIMIT 1`)).rows[0];
  await pg.end();

  let server = await serve(NEW, DB.a, '10-06-new');
  // A report keeps the figures of one period for five minutes: the reading before uses a period a day shorter.
  const reportUrl = '/reports/tdac/vu-viec?fromDate=2000-01-01&toDate=2026-12-31';
  const earlierUrl = '/reports/tdac/vu-viec?fromDate=2000-01-01&toDate=2026-12-30';
  // The incidents of the snapshot are all new or already suspended: this one is taken into verification first.
  const verifying = await server.call('qt', 'PATCH', `/incidents/${record.id}/status`, { status: 'DANG_XAC_MINH' });
  check(`precondition: ${record.code} is taken into verification by the new version`, ok2xx(verifying), said(verifying));
  const reportBefore = body(await server.call('qt', 'GET', earlierUrl));
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  const suspended = await server.call('qt', 'PATCH', `/incidents/${record.id}/status`, {
    status: 'TAM_DINH_CHI',
    decisionNumber: 'AG3-1006/QĐ-TĐC',
    decisionDate: today,
    lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
    legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS',
    legalBasisContent: 'chưa xác định được đối tượng',
  });
  const reportWith = body(await server.call('qt', 'GET', reportUrl));
  await server.stop();
  check(`precondition: the new version suspends the Vụ việc ${record.code}`, ok2xx(suspended), said(suspended));
  pg = await open(DB.a);
  const stored = async () => (await pg.query(`SELECT status::text AS status, "soQuyetDinhTamDinhChiVV" AS number, to_char("ngayTamDinhChiVV", 'YYYY-MM-DD') AS day FROM incidents WHERE id = $1`, [record.id])).rows[0];
  const written = await stored();
  const inRegister = Number((await pg.query(`SELECT count(*) AS n FROM stay_entries WHERE "incidentId" = $1 AND status = 'ACTIVE'`, [record.id])).rows[0].n);
  check('precondition: the data is in the new tables and in the old columns', inRegister === 1 && written.status === 'TAM_DINH_CHI' && written.number === 'AG3-1006/QĐ-TĐC' && written.day === today, [inRegister, written]);
  await pg.end();

  const down = rollback('10-06-rollback', DB.a);
  check('the rollback script runs without an error', down.status === 0, `exit ${down.status}; ${lastLines(down.out)}`);
  pg = await open(DB.a);
  const left = await objects(pg);
  check('no table, column or switch of the registers is left', Object.values(left).every((n) => n === 0), left);
  await pg.end();

  server = await serve(OLD, DB.a, '10-06-old');
  const health = await server.health();
  check('the build of the previous version starts and answers "ok"', (health?.status ?? health?.data?.status) === 'ok', health);
  const lists = [await server.call('qt', 'GET', '/incidents?limit=20&fromDateRange=2000-01-01&toDateRange=2026-12-31'), await server.call('qt', 'GET', '/cases?limit=20&fromDate=2000-01-01&toDate=2026-12-31')];
  const report = await server.call('qt', 'GET', reportUrl);
  const opened = await server.call('qt', 'GET', `/incidents/${record.id}`);
  await server.stop();
  check('the lists of Vụ việc and Vụ án and the report TĐC open on the old build', lists.every((r) => ok2xx(r) && totalOf(r) > 0) && ok2xx(report), [...lists.map(said), said(report)]);
  fs.writeFileSync(path.join(OUT, '10-06-reports.json'), JSON.stringify({ before: reportBefore, withTheNewBuild: reportWith, oldBuild: body(report) }, null, 1));
  const seen = body(opened);
  check('the Vụ việc opens "Tạm đình chỉ" with the number and the day of the decision in the old cells', ok2xx(opened) && seen.status === 'TAM_DINH_CHI' && seen.soQuyetDinhTamDinhChiVV === 'AG3-1006/QĐ-TĐC' && String(seen.ngayTamDinhChiVV).slice(0, 10) === today, [said(opened), seen.status, seen.soQuyetDinhTamDinhChiVV, seen.ngayTamDinhChiVV]);
  // The rows of the decisions of the period (2) and of the stock at its end (5) are the line of this Vụ việc.
  const counted = (figures) => ['2', '5'].map((key) => figures.rows.find((row) => row.rowKey === key)?.total);
  check('the report TĐC of the old build has the line of that Vụ việc: rows 2 and 5 count one more than before', steady(counted(reportBefore)) === '[0,0]' && steady(counted(body(report))) === '[1,1]', [counted(reportBefore), counted(reportWith), counted(body(report))]);
  const apart = body(report).rows.filter((row, i) => row.total !== reportWith.rows[i]?.total).map((row) => `${row.rowKey}: old ${row.total}, new ${reportWith.rows.find((r) => r.rowKey === row.rowKey)?.total}`);
  if (apart.length) note(`rows of reasons that differ between the two builds (${apart.join('; ')}): the previous version does not count this reason in its own row, which the branch changed on purpose (commit 5055c61b)`);
}

// ── SDC-10-08 ───────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * An incident entry loaded from the records, the unit its officer and leader work in, and the article. The suspended
 * incidents of the snapshot hold no unit, so the entry and its incident are both given one before the round starts.
 */
async function subjects(pg) {
  const entry = (await pg.query(`SELECT e.id, e.code, e."incidentId" FROM stay_entries e WHERE e."incidentId" IS NOT NULL AND e.status = 'ACTIVE' AND e.register = 'SUSPENSION' ORDER BY e.code LIMIT 1`)).rows[0];
  const team = (await pg.query(`SELECT t.id, t.name FROM teams t WHERE t.status::text = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM teams o WHERE o.id <> t.id AND lower(o.name) = lower(t.name)) ORDER BY t.name LIMIT 1`)).rows[0];
  await pg.query('UPDATE incidents SET "assignedTeamId" = $2 WHERE id = $1', [entry.incidentId, team.id]);
  await pg.query('UPDATE stay_entries SET "assignedTeamId" = $2 WHERE id = $1', [entry.id, team.id]);
  const crime = (await pg.query(`SELECT id, "articleNo" FROM crimes WHERE "articleNo" = 173 LIMIT 1`)).rows[0];
  return { entry: { ...entry, team: team.id, teamName: team.name }, crime };
}

/** Runs the rollback script on a register in use and proves that it refused and changed nothing. */
async function refusal(label, db, round, pg) {
  const before = { objects: await objects(pg), counts: await registerCounts(pg) };
  const down = rollback(label, db);
  const reason = /STAY_REGISTER_IN_USE:[^\n]*/.exec(down.out)?.[0] ?? lastLines(down.out);
  check(`(${round}) the rollback script refuses and says why in words`, down.status !== 0 && /STAY_REGISTER_IN_USE: \d+ register entries entered by hand or imported, \d+ review rows/.test(reason), `exit ${down.status}; ${reason}`);
  const after = { objects: await objects(pg), counts: await registerCounts(pg) };
  check(`(${round}) no table, column, entry or review row is gone`, steady(before) === steady(after), after);
}

async function sdc1008() {
  scenario('SDC-10-08');
  await ensureLoaded();
  const X = require('./sinh-tep-excel.cjs');

  // (b) and (c) first, so that the copy of (a) is the one left for the screens.
  for (const round of ['b', 'c', 'a']) {
    const db = DB[round];
    await copy(db, DB.loaded);
    const pg = await open(db);
    const { entry, crime } = await subjects(pg);
    await accounts(pg, entry.team);
    const before = await registerCounts(pg);
    check(`(${round}) precondition: the register holds only entries made from the records`, before.entries > 0 && before.manual === 0 && before.excel === 0 && before.reviews === 0, before);
    let server = await serve(NEW, db, `10-08-${round}`);
    if (round === 'a') {
      const made = await server.call('tt1', 'POST', '/stay-register/entries', {
        register: 'SUSPENSION', recordKind: 'INCIDENT', requestKey: 'ag3:412', crimeId: crime.id, content: 'Nhập tay để thử đường lùi', decisionNumber: '412/QĐ', decisionDate: '2026-12-09',
        occurredOn: '2020-05-01', receivedOn: '2020-05-02', severity: 'NGHIEM_TRONG', reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'], legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS', assignedTeamId: entry.team,
      });
      check('(a) precondition: tt1 adds the entry "412/QĐ" of 09/12/2026 by hand', ok2xx(made), said(made));
    } else if (round === 'b') {
      const row = (n) => ({ id: `AG3-${n}`, article: crime.articleNo, content: `Dòng ${n} của tệp thử đường lùi`, occurredOn: '2019-03-01', severity: 'NGHIEM_TRONG', decisionNumber: `AG3-X${n}/QĐ-TĐC`, decisionDate: '2026-10-05', team: 'x', officer: null, D: '2029-03-01', note: null, legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS' });
      const file = await X.sheetFile([row(1), row(2)], { x: entry.teamName }, {});
      const form = new FormData();
      form.append('file', new Blob([file], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'ag3-2-dong.xlsx');
      const token = (await server.client.login(L.username('tt1'), PASSWORD)).token;
      const pre = await fetch(`${BASE}/stay-register/import/preview`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
      const json = await pre.json().catch(() => ({}));
      const preview = json.data ?? json;
      const confirm = pre.ok ? await server.call('tt1', 'POST', '/stay-register/import/confirm', { previewId: preview.previewId ?? preview.id, choices: [] }) : null;
      check('(b) precondition: tt1 imports an Excel file of 2 rows', !!confirm && ok2xx(confirm), confirm ? said(confirm) : `preview HTTP ${pre.status} ${short(json)}`);
    } else {
      const stamp = body(await server.call('cb1', 'GET', `/stay-register/entries/${entry.id}`))?.updatedAt;
      const conclusion = (await pg.query(`SELECT id FROM directories WHERE type = 'STAY_REVIEW_CONCLUSION' ORDER BY "order" LIMIT 1`)).rows[0]?.id;
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
      const review = await server.call('cb1', 'POST', `/stay-register/entries/${entry.id}/reviews`, { expectedUpdatedAt: stamp, reviewedOn: today, period: 'MONTH', conclusionId: conclusion, content: 'Rà soát để thử đường lùi' });
      check(`(c) precondition: cb1 records a review of ${entry.code}, an entry made from a Vụ việc`, ok2xx(review), said(review));
    }
    await server.stop();
    const now = await registerCounts(pg);
    check(`(${round}) the register is in use: ${round === 'a' ? '1 entry typed by hand' : round === 'b' ? '2 imported rows' : '1 review row'}`, round === 'a' ? now.manual === 1 : round === 'b' ? now.excel === 2 : now.reviews === 1, now);
    await refusal(`10-08-${round}-rollback`, db, round, pg);
    if (round === 'a') await wayBack(db, pg, entry, now);
    await pg.end();
  }
}

/** Steps 2 to 4 of SDC-10-08 on the copy of round (a): full export, switch off, the screens, switch on again. */
async function wayBack(db, pg, loaded, recorded) {
  let server = await serve(NEW, db, '10-08-way-back');
  const token = (await server.client.login(L.username('qt'), PASSWORD)).token;
  const ExcelJS = L.fromBackend('exceljs');
  const files = [];
  for (const [register, recordKind] of [['SUSPENSION', 'INCIDENT'], ['SUSPENSION', 'CASE'], ['DISCONTINUATION', 'CASE']]) {
    const res = await fetch(`${BASE}/stay-register/export/full?register=${register}&recordKind=${recordKind}`, { headers: { Authorization: `Bearer ${token}` } });
    const bytes = Buffer.from(await res.arrayBuffer());
    const file = path.join(OUT, `10-08-full-${register}-${recordKind}.xlsx`);
    fs.writeFileSync(file, bytes);
    const held = Number((await pg.query(`SELECT count(*) AS n FROM stay_entries WHERE register::text = $1 AND "recordKind"::text = $2`, [register, recordKind])).rows[0].n);
    files.push({ register, recordKind, held, status: res.status, file });
  }
  check('qt downloads the "Đầy đủ" file of every part of the two registers that holds an entry', files.every((f) => (f.held ? f.status === 200 : true)) && files.some((f) => f.held), files.map((f) => `${f.register}/${f.recordKind}: ${f.held} entries, HTTP ${f.status}`));
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(files[0].file);
  let found = null;
  for (const sheet of book.worksheets) {
    sheet.eachRow((row) => {
      const cells = [];
      row.eachCell((c) => cells.push(c.value instanceof Date ? c.value.toISOString().slice(0, 10) : String(c.value?.text ?? c.value ?? '')));
      if (!found && cells.includes('412/QĐ')) found = cells;
    });
  }
  const text = (found ?? []).join(' | ');
  const fields = { number: /412\/QĐ/, decisionDay: /09\/12\/2026|2026-12-09/, content: /Nhập tay để thử đường lùi/, occurred: /01\/05\/2020|2020-05-01/, team: new RegExp((await pg.query('SELECT name FROM teams WHERE id = $1', [loaded.team])).rows[0].name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), legalBasis: /Điều 148/, article: /173/, severity: /[Nn]ghiêm trọng/ };
  const missing = Object.entries(fields).filter(([, pattern]) => !pattern.test(text)).map(([name]) => name);
  check('the file holds the entry "412/QĐ" with its number, day, content, day of the offence, team, legal basis, article and gravity', !!found && !missing.length, missing.length ? { missing, text } : text);

  const code = (await pg.query(`SELECT code FROM stay_entries WHERE "decisionNumber" = '412/QĐ'`)).rows[0].code;
  await pg.query(`UPDATE feature_flags SET enabled = false WHERE key = 'stay-register'`);
  await L.sleep(2500);

  const web = await U.ensureServers();
  const browser = await U.launch();
  const ctx = { client: server.client, accounts: { password: PASSWORD } };
  try {
    const first = await U.signedInPage(ctx, browser, 'tt1');
    const page = first.page;
    const words = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    await page.goto(`${U.WEB}/vu-viec`);
    await page.locator('table').first().waitFor({ timeout: 90000 });
    await page.settle();
    check('with the switch off the menu has no register', (await page.locator('a[href*="so-tam-dinh-chi"], a[href*="so-dinh-chi"]').count()) === 0 && !/Sổ tạm đình chỉ|Sổ đình chỉ/.test(await words()));
    check('the list of Vụ việc works', (await page.locator('table tbody tr').count()) > 0 || /Không có|Chưa có/.test(await words()));
    await page.goto(`${U.WEB}/so-tam-dinh-chi`);
    await L.sleep(3000);
    await page.settle();
    const shown = await words();
    await page.screenshot({ path: path.join(SHOTS, '10-08-switch-off.png') });
    check('the address of the register cannot be used: no register on the page', (await page.locator('[data-testid="stay-list-table"], [data-testid^="stay-card-"], [data-testid="stay-form"]').count()) === 0, `${page.url()} ${shown.slice(0, 200)}`);
    await page.goto(`${U.WEB}/reports/tdac`);
    await L.sleep(3000);
    await page.settle();
    check('the report TĐC (/reports/tdac) works', /tạm đình chỉ|TĐC/i.test(await words()) && !/Không tìm thấy trang/.test(await words()), (await words()).slice(0, 160));
    check('no page error and no 5xx answer on the screens', !first.page.problems.length, first.page.problems);
    await first.context.close();

    await pg.query(`UPDATE feature_flags SET enabled = true WHERE key = 'stay-register'`);
    await L.sleep(2500);
    const second = await U.signedInPage(ctx, browser, 'tt1');
    const id = (await pg.query(`SELECT id FROM stay_entries WHERE code = $1`, [code])).rows[0].id;
    await U.goEntry(second.page, id, { register: 'tdc' });
    const entry = (await second.page.locator('body').innerText()).replace(/\s+/g, ' ');
    const values = await second.page.locator('input, textarea').evaluateAll((els) => els.map((e) => e.value));
    await second.page.screenshot({ path: path.join(SHOTS, '10-08-switch-on.png') });
    check(`switched on again, tt1 finds "412/QĐ" whole under its old code ${code}`, `${entry} ${values.join(' ')}`.includes('412/QĐ') && `${entry} ${values.join(' ')}`.includes(code), entry.slice(0, 200));
    await second.context.close();
  } finally {
    await browser.close();
    await web.stop();
    await server.stop();
  }
  const total = await registerCounts(pg);
  check('the number of entries is the number recorded', steady(total) === steady(recorded), [recorded, total]);
}

// ── SDC-11-11 ───────────────────────────────────────────────────────────────────────────────────────────────────────
const FLOW_TEAM = 'ag3-flow-t1';
const civilDay = (instant) => (instant ? new Date(instant).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }) : null);
const must = (res, what) => {
  if (!ok2xx(res)) throw new Error(`precondition: ${what}: ${said(res)}`);
  return body(res);
};

const recordFlow = async (server, id) => must(await server.call('qt', 'GET', `/processing/records/INCIDENT/${id}`), 'reading the flow of the incident');

async function awaitFlow(server, id, want, what) {
  const until = Date.now() + 150_000;
  while (Date.now() < until) {
    const flow = await recordFlow(server, id);
    if (want(flow)) return flow;
    await L.sleep(2000);
  }
  throw new Error(`the worker of the clock did not ${what} within 150 s`);
}

const DECISION = { canCu: 'Điều 148 BLTTHS 2015', lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'] };

/** Steps 1 to 4 of the scenario on one incident; `restore` is how it comes back on 11/12. */
async function clockedSuspension(server, db, incident, when, restore) {
  await server.setNow('2026-12-01T10:00:00+07:00');
  const suspended = await server.call('cb1', 'PATCH', `/incidents/${incident.id}/status`, { status: 'TAM_DINH_CHI', decisionNumber: `${incident.tag}/QĐ-TĐC`, decisionDate: '2026-12-01', ...DECISION });
  check(`${when}: on 01/12 cb1 suspends ${incident.tag} by PATCH /incidents/:id/status`, ok2xx(suspended), said(suspended));
  await awaitFlow(server, incident.id, (f) => !!f.pausedSince, 'stop the clock');

  await server.setNow('2026-12-05T10:00:00+07:00');
  const paused = await recordFlow(server, incident.id);
  const step = paused.steps[0];
  check(`${when}: on 05/12 the clock of the flow stands (since 01/12), the step is not overdue`, civilDay(paused.pausedSince) === '2026-12-01' && civilDay(step.regulatoryDueAt) === '2026-12-20' && step.band === 'NONE' && step.remainingDays === null, [paused.pausedSince, step.regulatoryDueAt, step.status, step.band, step.remainingDays]);

  await server.setNow('2026-12-11T09:00:00+07:00');
  const back = await restore();
  check(`${when}: on 11/12 the incident comes back`, ok2xx(back), said(back));
  const resumed = await awaitFlow(server, incident.id, (f) => !f.pausedSince, 'start the clock again');
  const due = resumed.steps[0].regulatoryDueAt;
  check(`${when}: the step is due 30/12/2026, later by the ten days stopped`, civilDay(due) === '2026-12-30', due);
  return civilDay(due);
}

const byStatusRoute = (server, incident) => () => server.call('cb1', 'PATCH', `/incidents/${incident.id}/status`, { status: 'PHUC_HOI_NGUON_TIN', decisionNumber: `${incident.tag}/QĐ-PH`, decisionDate: '2026-12-11', ...DECISION });

async function flowSetUp(db) {
  await copy(db, FLOW_SOURCE);
  const pg = await open(db);
  await pg.query(`INSERT INTO teams (id, name, code, level, "updatedAt") VALUES ($1, 'Tổ công tác Số 1 (11-11)', $1, 0, now()) ON CONFLICT (id) DO NOTHING`, [FLOW_TEAM]);
  await seedPermissionRows(pg);
  await accounts(pg, FLOW_TEAM);
  await pg.query(`UPDATE feature_flags SET enabled = true WHERE key IN ('processing_flow', 'processing_flow_records')`);
  // The flow of this scenario is the only one that is applied: nothing is picked by itself.
  await pg.query(`UPDATE proc_flows SET "isDefault" = false`);
  // The control run left the team permission mode on; the persona of this scenario is given its rights by its role.
  await pg.query(`UPDATE system_settings SET value = 'OFF' WHERE key = 'QUYEN_THEO_TO_CHE_DO'`);
  await pg.end();
}

/** The register rights exist only in the new build's registry; the old one has no use for them. */
async function seedPermissionRows(pg) {
  if ((await pg.query(`SELECT 1 FROM permissions WHERE subject = 'ProcessingFlow' LIMIT 1`)).rowCount) return;
  await seedPermissions(pg);
}

async function sdc1111() {
  scenario('SDC-11-11');
  await flowSetUp(DB.flowBefore);
  note('permissions: the role of cb1 decides (team permission mode set to OFF on the copy); the data is the control database of the baseline run, which holds the permissions, switches and accounts of the previous version');
  let server = await serve(OLD, DB.flowBefore, '11-11-setup', '2026-12-01T09:00:00+07:00');
  const call = async (method, url, what, data) => must(await server.call('qt', method, url, data), what);
  const made = await call('POST', '/processing-flows', 'creating the flow', { name: `UAT 11-11 ${Date.now().toString(36)}`, recordKind: 'INCIDENT' });
  const flowId = made.id ?? made.flow.id;
  const read = () => call('GET', `/processing-flows/${flowId}`, 'reading the flow');
  let { draft } = await read();
  await call('PUT', `/processing-flows/${flowId}/versions/${draft.id}/steps`, 'saving the steps', {
    expectedRevision: draft.revision,
    steps: [{ name: 'Giải quyết nguồn tin', durationValue: 19, durationUnit: 'DAY', anchor: 'PROPOSED', rollToWorkingDay: false, redDays: 1, yellowDays: 3, greenDays: 5, setsRecordDeadline: true, legalBasis: 'khoản 1 Điều 147 BLTTHS', legalDocNumber: '101/2015/QH13', parties: [{ partyKind: 'RECORD_TEAM', role: 'MAIN' }] }],
  });
  ({ draft } = await read());
  await call('POST', `/processing-flows/${flowId}/versions/${draft.id}/publish`, 'publishing', { expectedRevision: draft.revision });
  const { published } = await read();
  await call('POST', `/processing-flows/${flowId}/versions/${published.id}/steps/${published.steps[0].stepKey}/verify-legal`, 'verifying the step', { expectedRevision: published.revision });
  const incidents = [];
  for (const tag of ['AG3-1111-A', 'AG3-1111-B']) {
    const created = await call('POST', '/incidents', 'creating the incident', { name: `UAT ${tag}`, ngayDeXuat: '2026-12-01', assignedTeamId: FLOW_TEAM });
    const id = created.id;
    const applied = await server.call('qt', 'POST', `/processing/records/INCIDENT/${id}/apply`, { flowId });
    if (!ok2xx(applied)) throw new Error(`applying the flow: ${said(applied)}`);
    await call('PATCH', `/incidents/${id}/status`, 'starting the verification', { status: 'DANG_XAC_MINH' });
    const flow = await recordFlow(server, id);
    check(`precondition: ${tag} is "Đang xác minh" of T1, its step due 20/12/2026`, civilDay(flow.steps[0].regulatoryDueAt) === '2026-12-20', flow.steps[0].regulatoryDueAt);
    incidents.push({ id, tag });
  }
  await server.stop();
  // The same data for the run after the deployment.
  await copy(DB.flowAfter, DB.flowBefore);

  server = await serve(OLD, DB.flowBefore, '11-11-before', '2026-12-01T09:00:00+07:00');
  const before = await clockedSuspension(server, DB.flowBefore, incidents[0], 'before the deployment', byStatusRoute(server, incidents[0]));
  await server.stop();

  // The control database was built by `db push`, so it has no migration records: the new migration files are run on it
  // in order, as m2-regression.cjs brings its copy of the same database to this version.
  const added = fs.readdirSync(path.join(NEW, 'prisma/migrations')).filter((name) => /^\d{14}_/.test(name) && !fs.existsSync(path.join(OLD, 'prisma/migrations', name))).sort();
  const broken = added.map((name) => ({ name, ...run(`11-11-${name}`, PSQL, ['-h', '127.0.0.1', '-p', '5433', '-U', 'postgres', '-d', DB.flowAfter, '-v', 'ON_ERROR_STOP=1', '-q', '-f', path.join(NEW, 'prisma/migrations', name, 'migration.sql')], { env: { PGPASSWORD: 'postgres' } }) })).filter((r) => r.status !== 0);
  check(`the deployment migrates the same data (${added.length} new migrations)`, added.length > 0 && !broken.length, broken.map((r) => `${r.name}: ${lastLines(r.out)}`));
  const pg = await open(DB.flowAfter);
  await seedPermissions(pg);
  await accounts(pg, FLOW_TEAM);
  await pg.query(`INSERT INTO feature_flags (key, enabled, label, "updatedAt") VALUES ('stay-register', true, 'stay-register', now()) ON CONFLICT (key) DO UPDATE SET enabled = true`);

  server = await serve(NEW, DB.flowAfter, '11-11-after', '2026-12-01T09:00:00+07:00');
  const after = await clockedSuspension(server, DB.flowAfter, incidents[0], 'after the deployment', byStatusRoute(server, incidents[0]));
  check('the result is the same before and after the deployment', before === after, [before, after]);
  const dialog = incidents[1];
  await clockedSuspension(server, DB.flowAfter, dialog, 'after the deployment, restored from the dialog of the register', async () => {
    const entry = (await pg.query(`SELECT id FROM stay_entries WHERE "incidentId" = $1 AND status = 'ACTIVE'`, [dialog.id])).rows[0];
    const full = body(await server.call('cb1', 'GET', `/stay-register/entries/${entry.id}`));
    return server.call('cb1', 'POST', `/stay-register/entries/${entry.id}/restore`, { expectedUpdatedAt: full.updatedAt, restoreDecisionNumber: `${dialog.tag}/QĐ-PH`, restoreDecisionDate: '2026-12-11', restoreBasis: 'đã bắt được đối tượng', restoreResult: 'DANG_XAC_MINH' });
  });
  await server.stop();
  await pg.end();
  note('the suspension was made at 10:00 and the restoration at 09:00: the flow moves a deadline by the exact time stopped (engine/pauses.ts), so a restoration later in the day than the suspension moves an end-of-day deadline into the next day (31/12 instead of 30/12); this is the same before and after the deployment');
}

const SCENARIOS = { '10-05': sdc1005, '10-06': sdc1006, '10-08': sdc1008, '11-11': sdc1111 };

(async () => {
  const asked = process.argv.slice(2);
  if (asked[0] === 'prev') return makePrevious();
  const chosen = asked.length ? asked : Object.keys(SCENARIOS);
  for (const name of chosen) {
    if (!SCENARIOS[name]) L.refuse(`no scenario ${name}`);
    try {
      await SCENARIOS[name]();
    } catch (error) {
      check('the script ran to its end', false, String(error?.stack ?? error).split('\n').slice(0, 4).join(' | '));
    }
  }
  save();
  const failed = [...results.values()].some((r) => r.failed);
  if (failed || !results.size) process.exitCode = 1;
  // A server or a connection left by a failed step must not keep the run alive.
  process.exit(process.exitCode ?? 0);
})().catch((error) => {
  console.error(String(error?.stack ?? error));
  process.exit(1);
});
