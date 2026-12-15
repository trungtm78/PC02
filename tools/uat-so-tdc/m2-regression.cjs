/**
 * The "second run, after deployment" of the regression scenarios of group 11 (uat/approved/11-hoi-quy). The control
 * snapshot was taken on the system BEFORE the registers were built, by uat/run/so-tdc-baseline on the database
 * `pc02_uat_so_tdc`. This script produces the figures to set against it, on the code of this branch:
 *
 *   old    the BASE code (the branch point) on a copy of the control database as the control run left it: the figures
 *          "before the deployment" read on the same data as "after". Needs that code at UAT_OLD_BACKEND (made with
 *          `git archive <base> backend`, its dependencies and keys copied, `prisma generate` run there);
 *   fresh  the same baseline script (same records, same requests) on a new database of the current schema;
 *   copy   a copy of the baseline database itself, brought to the current schema by the new migrations (the
 *          deployment), then the register permissions given to T1 and T2, then the load tool run for real.
 *
 * It writes `ket-qua/regression-after.json`; the claims are judged by `browser-m2/g11.cjs`. LOCAL databases only.
 *
 *   node tools/uat-so-tdc/m2-regression.cjs [old|fresh|copy]
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HOST = 'postgresql://postgres:postgres@127.0.0.1:5433';
const SOURCE = 'pc02_uat_so_tdc';
const FRESH = 'pc02_uat_so_tdc_b3fresh';
const COPY = 'pc02_uat_so_tdc_b3copy';
const COPY_OLD = 'pc02_uat_so_tdc_b3old';
const OLD_BACKEND = process.env.UAT_OLD_BACKEND || 'C:/PC02/Refs/uat-so-tdc/oldmain/backend';
const PORT = Number(process.env.UAT_REG_PORT || 3974);
const PSQL = 'C:/Program Files/PostgreSQL/18/bin/psql.exe';
process.env.E2E_DB = `${HOST}/${COPY}`;

const L = require('./lib.cjs');
const M = require('./m2-lib.cjs');
const J = require('./m2-jobs.cjs');

const ROOT = L.ROOT;
const BACKEND = L.BACKEND;
const BASELINE = path.join(ROOT, 'uat/run/so-tdc-baseline');
const AFTER_DIR = path.join(ROOT, 'uat/run/so-tdc-after-b3');
const OUT = path.join(__dirname, 'ket-qua/regression-after.json');
const LOGS = 'C:/PC02/Refs/uat-so-tdc/browser-m2-b3';
const PERIODS = { 'ky-kich-ban': ['2026-01-01', '2026-11-30'], 'ca-nam-2026': ['2026-01-01', '2026-12-31'] };
const BASE = `http://127.0.0.1:${PORT}/api/v1`;

const dbOf = (name) => L.database(`${HOST}/${name}`);
const data = (res) => res.body?.data ?? res.body;
const totalOf = (res) => res.body?.total ?? res.body?.meta?.total ?? res.body?.data?.total ?? null;

function sh(command, args, env = {}, cwd = BACKEND) {
  const res = spawnSync(command, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', shell: command === 'npx' || command === 'npm', maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) throw new Error(`${command} ${args.join(' ')} failed (${res.status}): ${`${res.stdout}\n${res.stderr}`.slice(-1500)}`);
  return res.stdout;
}

async function recreate(name, template) {
  const admin = await L.connect(dbOf(name).adminUrl);
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${name}"${template ? ` TEMPLATE "${template}"` : ''}`);
  } finally {
    await admin.end();
  }
}

// ── fresh: the baseline script again ────────────────────────────────────────────────────────────────────────────────
async function freshRun() {
  await recreate(FRESH);
  const env = { DATABASE_URL: `${HOST}/${FRESH}`, E2E_DB: `${HOST}/${FRESH}`, SEED_ADMIN_PASSWORD: `Seed-${require('node:crypto').randomUUID()}!` };
  sh('npx', ['prisma', 'db', 'push'], env);
  sh(process.execPath, ['../tools/uat-quy-trinh/install-triggers.cjs'], env);
  for (const script of ['db:seed', 'db:seed:features', 'db:seed:crimes', 'db:seed:quyen']) sh('npm', ['run', script], env);
  sh('npx', ['ts-node', 'prisma/seed-document-numbers.ts'], env);

  fs.mkdirSync(path.join(AFTER_DIR, 'results'), { recursive: true });
  fs.mkdirSync(path.join(AFTER_DIR, 'logs'), { recursive: true });
  for (const file of ['baseline.cjs', 'lib.cjs', 'setup.cjs']) {
    let text = fs.readFileSync(path.join(BASELINE, file), 'utf8');
    // Only the name of the database the script insists on changes; every request and every claim stays.
    text = text.split('pc02_uat_so_tdc(\\?|$)').join(`${FRESH}(\\?|$)`);
    fs.writeFileSync(path.join(AFTER_DIR, file), text);
  }
  // The baseline script files its petitions as received at 09:30 today: the afternoon of the standard date has that hour behind it.
  const now = M.STANDARD_NOW.replace('T09:00', 'T15:00');
  const server = await M.startServer(dbOf(FRESH), PORT, path.join(LOGS, 'backend-reg-fresh.log'), L.BACKEND, now);
  try {
    // The script's clock is the server's clock: it writes "today" into the records it makes.
    const res = spawnSync(process.execPath, ['--require', path.join(__dirname, 'm2-clock.cjs'), path.join(AFTER_DIR, 'baseline.cjs')], { cwd: ROOT, env: { ...process.env, E2E_DB: `${HOST}/${FRESH}`, E2E_BASE: BASE, UAT_FAKE_NOW: now }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    fs.writeFileSync(path.join(AFTER_DIR, 'results', 'console.txt'), `${res.stdout}\n${res.stderr}`);
    if (res.status !== 0) throw new Error(`the baseline script ended with ${res.status}: ${`${res.stdout}\n${res.stderr}`.slice(-1500)}`);
  } finally {
    server.stop();
  }
  const read = (name) => JSON.parse(fs.readFileSync(path.join(AFTER_DIR, 'results', name), 'utf8'));
  // What the two registers hold of the records of SDC-11-07 (cases acted on by a legal action) and SDC-11-14 (the
  // records named "R09 …" and what was made from them).
  const pg = await L.connect(dbOf(FRESH).url);
  const count = async (sql) => Number((await pg.query(sql)).rows[0].n);
  const stayOf = {
    '11-07': await count(`SELECT count(*) n FROM "stay_entries" WHERE "caseId" IS NOT NULL`),
    '11-14': await count(`SELECT count(*) n FROM "stay_entries" e LEFT JOIN "incidents" i ON i."id" = e."incidentId" LEFT JOIN "cases" c ON c."id" = e."caseId" WHERE i."name" LIKE '% R09 %' OR c."name" LIKE '% R09 %'`),
  };
  await pg.end();
  return { snapshot: read('snapshot.json'), results: read('results.json').results.map((r) => ({ id: r.id, status: r.status })), stayOf };
}

/** The figures of the scenarios, read through the requests the screens make. Returns the readings as functions. */
async function readers(pg, call, runTag, id) {
  const one = async (sql, params) => (await pg.query(sql, params)).rows[0]?.id;
  const other = {};
  for (const [team, suffix] of [['t1', 'T1'], ['t2', 'T2']]) {
    other[team] = {
      'Vụ việc': await one(`SELECT "id" FROM "incidents" WHERE "name" = $1`, [`${runTag} R11 việc ${suffix}`]),
      'Vụ án': await one(`SELECT "id" FROM "cases" WHERE "name" = $1`, [`${runTag} R11 án ${suffix}`]),
      'Đơn thư': await one(`SELECT "id" FROM "petitions" WHERE "senderName" = $1`, [`${runTag} R11 đơn ${suffix}`]),
    };
  }
  const scope = async () => {
    const seen = { totals: {}, direct: {} };
    for (const who of ['cb1', 'cb2', 'tt1', 'tt2', 'ld', 'qt', 'kq', 'ht']) {
      seen.totals[who] = {};
      for (const [name, url] of [['Đơn thư', '/petitions?limit=1'], ['Vụ việc', '/incidents?limit=1'], ['Vụ án', '/cases?limit=1'], ['Hồ sơ phân công', '/ward-assignments']]) {
        const res = await call(who, 'GET', url);
        seen.totals[who][name] = res.status === 200 ? totalOf(res) : `HTTP ${res.status}`;
      }
      const target = ['cb2', 'tt2'].includes(who) ? other.t1 : other.t2;
      seen.direct[who] = {};
      for (const [kind, url] of [['Vụ việc', 'incidents'], ['Vụ án', 'cases'], ['Đơn thư', 'petitions']]) seen.direct[who][kind] = (await call(who, 'GET', `/${url}/${target[kind]}`)).status;
    }
    return seen;
  };
  const cards = async () => {
    const seen = {};
    for (const who of ['qt', 'tt1']) {
      const inc = (await call(who, 'GET', '/incidents/stats')).body;
      const cs = (await call(who, 'GET', '/cases/stats')).body;
      seen[who] = {
        cards: { incTdc: inc?.byGroup?.['tam-dinh-chi'], caseTdc: cs?.byGroup?.['tam-dinh-chi'], caseDc: cs?.byGroup?.['dinh-chi'] },
        lists: {
          incTdc: totalOf(await call(who, 'GET', '/incidents?limit=1&phase=tam-dinh-chi')),
          caseTdc: totalOf(await call(who, 'GET', '/cases?limit=1&statusGroup=tam-dinh-chi')),
          caseDc: totalOf(await call(who, 'GET', '/cases?limit=1&statusGroup=dinh-chi')),
        },
      };
    }
    return seen;
  };
  const reports = async () => {
    const seen = {};
    for (const [label, [from, to]] of Object.entries(PERIODS)) {
      const q = `fromDate=${from}&toDate=${to}`;
      seen[label] = {};
      for (const [name, url] of [['tdac-vu-an', `/reports/tdac/vu-an?${q}`], ['tdac-vu-viec', `/reports/tdac/vu-viec?${q}`], ...[1, 2, 3, 4, 5, 6].map((n) => [`phu-luc-${n}`, `/reports/phu-luc-1-6/preview?loai=${n}&${q}`])]) {
        const res = await call('qt', 'GET', url);
        seen[label][name] = { status: res.status, body: res.body };
      }
    }
    return seen;
  };
  const monthly = async () => {
    const made = await call('qt', 'POST', '/reports/monthly-packages', { periodStart: '2026-11-01', periodEnd: '2026-11-30', unitName: 'PC02', teamIds: [] });
    if (made.status >= 300) return { status: made.status, body: made.body };
    const got = await call('qt', 'GET', `/reports/monthly-packages/${data(made).id}`);
    return { status: got.status, body: stable(data(got)) };
  };
  const measure = async () => ({ reports: await reports(), monthly: await monthly(), cards: await cards() });
  /** The permission mode production runs, asked for and approved on the screen's requests. */
  const toEnforce = async () => {
    const fingerprint = async (who) => (await call(who, 'GET', '/authz/mode/comparison')).body?.fingerprint;
    const asked = await call('qt', 'POST', '/authz/mode/requests', { reason: 'UAT hồi quy sau triển khai', acknowledge: await fingerprint('qt') });
    await call('qt2', 'POST', `/authz/mode/requests/${asked.body?.id}/approve`, { acknowledge: await fingerprint('qt2') });
    return (await call('qt', 'GET', '/authz/mode')).body?.mode;
  };
  return { one, scope, measure, toEnforce };
}

/** Makes the accounts of the control run usable on `db` and signs them in. */
async function signIn(pg, id, password) {
  const client = L.api(BASE);
  const tk = {};
  for (const who of ['qt', 'qt2', 'cb1', 'cb2', 'tt1', 'tt2', 'ld', 'kq', 'ht']) tk[who] = (await client.login(id(who), password)).token;
  if (!Object.values(tk).every(Boolean)) throw new Error('not every account of the control run can sign in');
  return (who, method, url, body) => client.call(tk[who], method, url, body);
}
const openAccounts = async (pg, runTag, password) => pg.query(`UPDATE "users" SET "passwordHash" = $1, "isActive" = true WHERE "id" LIKE $2`, [await L.fromBackend('bcrypt').hash(password, 10), `${runTag}-%`]);

// ── old: before the deployment, on the data of the control run ──────────────────────────────────────────────────────
async function oldRun(runTag) {
  if (!fs.existsSync(path.join(OLD_BACKEND, 'src/main.ts'))) throw new Error(`no base code at ${OLD_BACKEND}`);
  await recreate(COPY_OLD, SOURCE);
  const db = dbOf(COPY_OLD);
  const pg = await L.connect(db.url);
  const id = (label) => `${runTag}-${label}`;
  const password = L.newPassword();
  await openAccounts(pg, runTag, password);
  const server = await M.startServer(db, PORT, path.join(LOGS, 'backend-reg-old.log'), OLD_BACKEND);
  const out = {};
  try {
    const { scope, measure, toEnforce } = await readers(pg, await signIn(pg, id, password), runTag, id);
    out.off = await scope();
    out.before = await measure();
    out.mode = await toEnforce();
    out.enforce = await scope();
  } finally {
    server.stop();
    await pg.query(`UPDATE "users" SET "isActive" = false WHERE "id" LIKE $1`, [`${runTag}-%`]);
    await pg.end();
  }
  return out;
}

// ── copy: deploy onto the data of the control run ───────────────────────────────────────────────────────────────────
function newMigrations() {
  return fs.readdirSync(path.join(BACKEND, 'prisma/migrations')).filter((n) => /^\d{14}_/.test(n) && n >= '20261211' && !n.startsWith('99999999999999')).sort();
}

const VOLATILE = /^(id|.*Id|createdAt|updatedAt|generatedAt|version|code)$/;
const stable = (value) => (Array.isArray(value) ? value.map(stable) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([k]) => !VOLATILE.test(k)).map(([k, v]) => [k, stable(v)])) : value);

async function copyRun(runTag) {
  await recreate(COPY, SOURCE);
  const applied = newMigrations();
  for (const name of applied) sh(PSQL, [`${HOST}/${COPY}`, '-v', 'ON_ERROR_STOP=1', '-q', '-f', path.join(BACKEND, 'prisma/migrations', name, 'migration.sql')]);
  sh('npm', ['run', 'db:seed:quyen'], { DATABASE_URL: `${HOST}/${COPY}` });

  const password = L.newPassword();
  const db = dbOf(COPY);
  const pg = await L.connect(db.url);
  const id = (label) => `${runTag}-${label}`;
  await openAccounts(pg, runTag, password);
  const server = await M.startServer(db, PORT, path.join(LOGS, 'backend-reg-copy.log'));
  const out = { migrations: applied };
  try {
    const call = await signIn(pg, id, password);
    const { one, scope, measure, toEnforce } = await readers(pg, call, runTag, id);

    // (1) deployed, permission mode as the control run left it (OFF), nothing given, nothing loaded
    out.off = await scope();
    out.before = await measure();
    // (2) the mode production runs, with the team templates of the control run
    out.mode = await toEnforce();
    out.enforce = await scope();
    // (3) "quản trị đã gán ba mẫu quyền của sổ cho T1, T2 như bộ mẫu": on the team screen a team takes one template for
    // its members and one for its leader. A configured team gives ONLY template + overrides, so as the sample set does
    // (lib.cjs ensureAuthz) what the team already gave stays, as the team's own grants; a register template alone would
    // take the everyday rights away.
    await call('qt', 'POST', '/authz/templates/starters');
    const templates = L.rowsOf((await call('qt', 'GET', '/authz/templates')).body);
    const officer = templates.find((t) => t.code === 'STARTER_STAY_OFFICER')?.id;
    const leader = templates.find((t) => t.code === 'STARTER_STAY_LEADER')?.id;
    const teams = L.rowsOf((await call('qt', 'GET', '/authz/teams')).body);
    out.templatesGiven = [];
    for (const team of [id('t1'), id('t2')]) {
      const row = teams.find((t) => t.teamId === team);
      const reason = 'UAT: gán mẫu quyền của sổ như bộ mẫu';
      const before = templates.find((t) => t.id === row?.config?.memberTemplateId);
      const kept = Object.entries(before?.entries ?? {}).map(([permission, reach]) => ({ permission, effect: 'GRANT', reach, audience: 'ALL', reason }));
      const res = await call('qt', 'PUT', `/authz/teams/${team}`, { mode: 'EXPLICIT', memberTemplateId: officer, leaderTemplateId: leader, overrides: [...(row?.config?.overrides ?? []), ...kept], expectedRevision: row?.revision ?? 0, reason });
      out.templatesGiven.push({ team, status: res.status, memberBefore: before?.name ?? null, keptAsGrants: kept.length });
    }
    out.stayTemplates = await scope();
    // The register rights are kept, the earlier template put back, so that the figures below are read as before.
    for (const team of [id('t1'), id('t2')]) {
      const now = L.rowsOf((await call('qt', 'GET', '/authz/teams')).body).find((t) => t.teamId === team);
      const previous = teams.find((t) => t.teamId === team)?.config;
      await call('qt', 'PUT', `/authz/teams/${team}`, { ...previous, expectedRevision: now.revision, reason: 'UAT: trả lại mẫu của tổ' });
    }
    out.beforeLoad = await measure();
    // (4) the load tool, for real
    const args = ['--that', '--nguoi-thuc-hien', id('qt')];
    const user = await one(`SELECT "username" AS id FROM "users" WHERE "id" = $1`, [id('qt')]);
    args[2] = user;
    const preview = await J.napSo(db, args);
    const confirm = /--xac-nhan (\d+)/.exec(preview.out)?.[1];
    const written = confirm ? await J.napSo(db, [...args, '--xac-nhan', confirm]) : preview;
    out.load = { code: written.code, asked: confirm ?? null, out: written.out.slice(-2500), entries: Number((await pg.query(`SELECT count(*) n FROM "stay_entries"`)).rows[0].n) };
    out.after = await measure();
  } finally {
    server.stop();
    await pg.query(`UPDATE "users" SET "isActive" = false WHERE "id" LIKE $1`, [`${runTag}-%`]);
    await pg.end();
  }
  return out;
}

(async () => {
  const runTag = `sdc-${JSON.parse(fs.readFileSync(path.join(BASELINE, 'results/results.json'), 'utf8')).run}`;
  const only = process.argv[2];
  const kept = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
  const result = { ...kept, at: new Date().toISOString(), control: runTag };
  if (!only || only === 'old') result.old = await oldRun(runTag);
  if (!only || only === 'fresh') result.fresh = await freshRun();
  if (!only || only === 'copy') result.copy = await copyRun(runTag);
  fs.writeFileSync(OUT, `${JSON.stringify(result, null, 1)}\n`);
  console.log(`written: ${OUT}`);
})().catch((err) => {
  console.error(`m2-regression stopped: ${String(err?.stack ?? err).split('\n').slice(0, 8).join('\n')}`);
  process.exit(1);
});
