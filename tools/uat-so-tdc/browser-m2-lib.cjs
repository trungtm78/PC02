/**
 * Shared parts of the milestone-2 screen UAT (browser-m2.cjs, Task 106): the database of the run, the two local servers,
 * Chromium, one signed-in browser context per account, and the helpers that read a screen.
 *
 * LOCAL ONLY (lib.cjs guards: database on 127.0.0.1:5433 named pc02_uat_*, servers on 127.0.0.1).
 *
 * E2E_DB            default postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_ui1
 * UAT_TEMPLATE_DB   the Task 103 database the run database is copied from (never written): pc02_uat_so_tdc_m73
 * UAT_API_PORT      3971    UAT_WEB_PORT  5181
 * UAT_SHOTS         C:/PC02/Refs/uat-so-tdc/browser-m2
 *
 * Several runs can go side by side: give each its own E2E_DB, UAT_API_PORT and UAT_WEB_PORT.
 *
 * DATA. The run database holds the volume data of Task 103 (teams m73-*) plus the people, teams and named records of
 * `_bo-du-lieu-mau.md` (teams uat-*). The accounts of the scenarios see only the uat teams, so what cb1 and tt1 see is
 * exactly the named set. Scenarios that write make their own records, or put the named record back afterwards.
 *
 * ORACLE. Expected values come from the scenario text and the SPEC. Locators come from the screens (test ids, words).
 */
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomBytes } = require('node:crypto');

const DEFAULT_DB = 'postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_ui1';
process.env.E2E_DB = process.env.E2E_DB || DEFAULT_DB;

const L = require('./lib.cjs');
const M = require('./m2-lib.cjs');
const S = require('./sample.cjs');

const TEMPLATE = process.env.UAT_TEMPLATE_DB || 'pc02_uat_so_tdc_m73';
const API_PORT = Number(process.env.UAT_API_PORT || 3971);
const WEB_PORT = Number(process.env.UAT_WEB_PORT || 5181);
const BASE = `http://127.0.0.1:${API_PORT}/api/v1`;
const WEB = `http://127.0.0.1:${WEB_PORT}`;
const SHOTS = process.env.UAT_SHOTS || 'C:/PC02/Refs/uat-so-tdc/browser-m2';
const NOW = M.STANDARD_NOW;
// One offset for the server, this process and every page: they all say 11/12/2026 09:00 and then run.
if (!process.env.UAT_CLOCK_OFFSET_MS) process.env.UAT_CLOCK_OFFSET_MS = String(Date.parse(NOW) - Date.now());

const PATHS = { tdc: '/so-tam-dinh-chi', dc: '/so-dinh-chi' };

// ── the database of the run ─────────────────────────────────────────────────────────────────────────────────────────
async function exists(db) {
  const admin = await L.connect(db.adminUrl);
  try {
    return (await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [db.name])).rowCount > 0;
  } finally {
    await admin.end();
  }
}

/** The people of the named set, as seed.cjs creates them (that file builds its own database and exports nothing). */
async function createPeople(pg, password) {
  const hash = await L.fromBackend('bcrypt').hash(password, 10);
  const admin = (await pg.query(`SELECT "id" FROM "roles" WHERE "name" = 'ADMIN'`)).rows[0]?.id;
  if (!admin) throw new Error('no ADMIN role in the template database');
  await pg.query(`INSERT INTO "role_permissions" ("roleId","permissionId") SELECT $1, "id" FROM "permissions" ON CONFLICT DO NOTHING`, [admin]);
  const roleIds = { ADMIN: admin };
  for (const [key, keys] of [['officer', L.OFFICER_KEYS], ['leader', L.LEADER_KEYS]]) {
    roleIds[key] = `uat-role-${key}`;
    await pg.query(`INSERT INTO "roles" ("id","name","updatedAt") VALUES ($1,$1,now()) ON CONFLICT ("id") DO NOTHING`, [roleIds[key]]);
    await pg.query(`INSERT INTO "role_permissions" ("roleId","permissionId") SELECT $1, "id" FROM "permissions" WHERE "action" || ':' || "subject" = ANY($2) ON CONFLICT DO NOTHING`, [roleIds[key], keys]);
  }
  for (const t of Object.values(L.TEAMS)) {
    await pg.query(`INSERT INTO "teams" ("id","name","code","parentId","level","updatedAt") VALUES ($1,$2,$1,$3,$4,now()) ON CONFLICT ("id") DO NOTHING`, [t.id, t.name, t.parent, t.parent ? 1 : 0]);
  }
  for (const [label, [role, lastName, firstName]] of Object.entries(L.PEOPLE)) {
    await pg.query(
      `INSERT INTO "users" ("id","username","email","passwordHash","roleId","isActive","twoFaSetupRequired","firstName","lastName","phone","updatedAt")
       VALUES ($1,$2,$3,$4,$5,true,false,$6,$7,'0900000000',now())
       ON CONFLICT ("id") DO UPDATE SET "passwordHash" = EXCLUDED."passwordHash"`,
      [L.userId(label), L.username(label), `${label}@uat.local`, hash, roleIds[role], firstName, lastName],
    );
  }
}

/**
 * `sample.cjs#loadSample` empties the record tables before it writes the named set; here the volume data of Task 103
 * stays, so its emptying statements are left out and the register counters are continued instead of restarted.
 */
async function addNamedSet(pg) {
  await M.seedCounters(pg);
  const clear = S.counters.clear;
  S.counters.clear = () => {};
  const keepers = /^(TRUNCATE|CREATE TEMP TABLE uat_keep_rules|INSERT INTO "deadline_rule_versions"|DROP TABLE uat_keep_rules)/;
  const additive = {
    query: (sql, params) => {
      const text = sql.trim();
      if (keepers.test(text)) return Promise.resolve({ rows: [], rowCount: 0 });
      if (text.startsWith('INSERT INTO "stay_code_counters"'))
        return pg.query(`${text} ON CONFLICT ("register","year") DO UPDATE SET "lastNumber" = GREATEST("stay_code_counters"."lastNumber", EXCLUDED."lastNumber")`, params);
      return pg.query(sql, params);
    },
  };
  try {
    await S.loadSample(additive);
  } finally {
    S.counters.clear = clear;
  }
  // `_bo-du-lieu-mau.md`: R-QH-01..12 are the ONLY entries of T1 past their review period at the standard date. The
  // milestone-1 loader wrote no review for the others (and April / May ones for R-TAY-1 and R-XL-VA).
  await pg.query(`UPDATE "stay_entry_reviews" SET "reviewedOn" = CASE "id" WHEN 'uat-e-R-TAY-1-r1' THEN DATE '2026-10-30' ELSE DATE '2026-11-30' END WHERE "entryId" IN ('uat-e-R-TAY-1','uat-e-R-XL-VA')`);
  await pg.query(
    `INSERT INTO "stay_entry_reviews" ("id","entryId","reviewedOn","period","content","createdById")
     SELECT e."id" || '-rv', e."id", DATE '2026-12-01', 'MONTH', 'Đã rà soát', $1 FROM "stay_entries" e
      WHERE e."id" LIKE 'uat-e-%' AND e."id" NOT LIKE 'uat-e-R-QH-%' AND e."status" = 'ACTIVE' AND e."register" = 'SUSPENSION'
        AND NOT EXISTS (SELECT 1 FROM "stay_entry_reviews" r WHERE r."entryId" = e."id")`,
    [L.userId('cb1')],
  );
}

/** Drops the run database and copies it again from the Task 103 one; then adds the accounts and the named set. */
async function buildDatabase() {
  const db = L.database();
  if (!/^pc02_uat_[a-z0-9_]+$/.test(TEMPLATE) || TEMPLATE === db.name) L.refuse(`template database ${TEMPLATE} is not usable`);
  const admin = await L.connect(db.adminUrl);
  await admin.query(`DROP DATABASE IF EXISTS "${db.name}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${db.name}" TEMPLATE "${TEMPLATE}"`);
  await admin.end();
  const pg = await L.connect(db.url);
  try {
    // The volume teams carry the same names as two teams of the named set (a team name is unique).
    await pg.query(`UPDATE "teams" SET "name" = "name" || ' (m73)' WHERE "id" LIKE 'm73-%' AND "name" = ANY($1)`, [Object.values(L.TEAMS).map((t) => t.name)]);
    // The people of the volume data carry the names of the named accounts: an officer named in an Excel file must be one.
    await pg.query(`UPDATE "users" SET "lastName" = "lastName" || ' (m73)' WHERE "id" LIKE 'm73-u-%'`);
    const password = L.newPassword();
    await createPeople(pg, password);
    const file = L.accountsFile(db.name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ database: db.name, password, accounts: Object.fromEntries(Object.keys(L.PEOPLE).map((l) => [l, L.username(l)])) }, null, 1));
    await addNamedSet(pg);
  } finally {
    await pg.end();
  }
  console.log(`database ${db.name} built from ${TEMPLATE} plus the named set`);
}

// ── the two local servers ───────────────────────────────────────────────────────────────────────────────────────────
const listening = (port) =>
  new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });

/** Starts what does not already answer. Returns { stop }, which stops only what this call started. */
async function ensureServers() {
  const db = L.database();
  const started = [];
  if (!(await M.healthy(BASE))) {
    // A page holds the token of its one sign-in; some scenarios stay on it for longer than the usual 15 minutes.
    process.env.JWT_ACCESS_TOKEN_EXPIRES_IN ||= '12h';
    console.log(`starting the backend on ${db.name}, port ${API_PORT}, clock ${NOW}`);
    const server = await M.startServer(db, API_PORT, path.join(SHOTS, `backend-${API_PORT}.log`));
    started.push(() => server.stop());
  }
  if (!(await listening(WEB_PORT))) {
    const frontend = path.join(L.ROOT, 'frontend');
    const vite = await import(pathToFileURL(path.join(frontend, 'node_modules/vite/dist/node/index.js')).href);
    const web = await vite.createServer({
      configFile: path.join(frontend, 'vite.config.ts'),
      root: frontend,
      logLevel: 'error',
      // No hot update: another change to the sources while a scenario runs must not redraw the page under it.
      server: { host: '127.0.0.1', port: WEB_PORT, strictPort: true, hmr: false, proxy: { '/api': { target: `http://127.0.0.1:${API_PORT}`, changeOrigin: true } } },
    });
    await web.listen();
    started.push(() => web.close());
    console.log(`web dev server on ${WEB}`);
  }
  return {
    stop: async () => {
      for (const stop of started.reverse()) await stop();
    },
  };
}

// ── Chromium ────────────────────────────────────────────────────────────────────────────────────────────────────────
const { chromium } = require(path.join(__dirname, '../monkey-test/node_modules/playwright'));

/** The build this Playwright asks for, else the newest Chromium already on the machine (nothing is downloaded). */
async function launch(headed = false) {
  try {
    return await chromium.launch({ headless: !headed });
  } catch (err) {
    const home = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
    const exe = (fs.existsSync(home) ? fs.readdirSync(home) : [])
      .filter((d) => /^chromium_headless_shell-\d+$/.test(d))
      .sort((p, r) => Number(r.split('-')[1]) - Number(p.split('-')[1]))
      .map((d) => path.join(home, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'))
      .find((f) => fs.existsSync(f));
    if (!exe) throw err;
    return chromium.launch({ headless: !headed, executablePath: exe });
  }
}

/** The page's clock on the server's: `Date` only is moved, timers run as they do. */
function shiftClock(offset) {
  const Real = Date;
  function Shifted(...args) {
    if (!new.target) return new Real(Real.now() + offset).toString();
    return Reflect.construct(Real, args.length ? args : [Real.now() + offset], new.target);
  }
  Shifted.prototype = Real.prototype;
  Object.setPrototypeOf(Shifted, Real);
  Shifted.now = () => Real.now() + offset;
  globalThis.Date = Shifted;
}

/** The notification stream never ends, so "the network is idle" never comes: it is left out of what is waited for. */
const isStream = (request) => request.resourceType() === 'eventsource' || /\/stream(\?|$)/.test(request.url());

/**
 * One signed-in page of `label` in its own context. The session is the one the sign-in answers, put where the app keeps
 * it (signing in itself is not under test). The page carries:
 *   page.settle()        waits until no API call has been in flight for a moment
 *   page.confirmNext     what the next browser confirm() is answered (default true); page.confirms lists what was asked
 *   page.problems        page errors and 5xx answers
 *   page.apiCalls        `METHOD path status` of every API answer
 */
async function signedInPage(ctx, browser, label, opts = {}) {
  const who = await ctx.client.login(L.username(label), ctx.accounts.password);
  if (!who.token) throw new Error(`${label} cannot sign in (HTTP ${who.status})`);
  const context = await browser.newContext({
    viewport: opts.viewport ?? { width: 1366, height: 768 },
    timezoneId: 'Asia/Ho_Chi_Minh',
    locale: 'vi-VN',
    serviceWorkers: 'block',
    acceptDownloads: true,
  });
  await context.addInitScript(shiftClock, Number(process.env.UAT_CLOCK_OFFSET_MS));
  await context.addInitScript(
    ({ token, user, origin }) => {
      if (location.origin === origin && !sessionStorage.getItem('accessToken')) {
        sessionStorage.setItem('accessToken', token);
        sessionStorage.setItem('authProfile', JSON.stringify(user));
      }
    },
    { token: who.token, user: who.user, origin: new URL(WEB).origin },
  );
  const page = await context.newPage();
  page.setDefaultTimeout(Number(process.env.UAT_STEP_MS || 15000));
  // The dev server compiles a screen the first time it is asked for.
  page.setDefaultNavigationTimeout(120000);
  page.label = label;
  page.token = who.token;
  page.confirms = [];
  page.confirmNext = true;
  page.problems = [];
  page.apiCalls = [];
  const pending = new Set();
  page.on('dialog', (d) => {
    page.confirms.push(d.message());
    if (d.type() === 'beforeunload' || page.confirmNext) void d.accept();
    else void d.dismiss();
    page.confirmNext = true;
  });
  page.on('pageerror', (e) => page.problems.push(`${label} pageerror: ${e.message}`));
  page.on('request', (r) => {
    if (r.url().includes('/api/') && !isStream(r)) pending.add(r);
  });
  page.on('requestfinished', (r) => pending.delete(r));
  page.on('requestfailed', (r) => pending.delete(r));
  page.on('response', (r) => {
    if (!r.url().includes('/api/')) return;
    const line = `${r.request().method()} ${r.url().replace(/^.*?\/api\/v1/, '')} ${r.status()}`;
    page.apiCalls.push(line);
    if (r.status() >= 500) page.problems.push(`${label} HTTP ${line}`);
  });
  page.settle = async (quiet = 400, limit = 20000) => {
    const until = Date.now() + limit;
    let calm = Date.now();
    while (Date.now() < until) {
      if (pending.size) calm = Date.now();
      else if (Date.now() - calm >= quiet) return;
      await L.sleep(50);
    }
  };
  return { page, context };
}

// ── reading a screen ────────────────────────────────────────────────────────────────────────────────────────────────
const tid = (page, id) => page.getByTestId(id);
const shows = (locator, ms = 8000) => locator.first().waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);
const hides = (locator, ms = 8000) => locator.first().waitFor({ state: 'hidden', timeout: ms }).then(() => true, () => false);
const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const textOf = async (locator) => ((await locator.count()) ? clean(await locator.first().innerText()) : '');
const bodyText = (page) => textOf(page.locator('body'));
const rows = (page) => page.locator('[data-testid^="stay-row-"]');
const rowOf = (page, entryId) => tid(page, `stay-row-${entryId}`);

/** Waits until the list has answered: rows, or one of its empty / failed states; nothing in flight. */
async function listReady(page) {
  await page.settle();
  await page
    .waitForFunction(
      () =>
        !document.querySelector('[data-testid="stay-list-table"][aria-busy="true"]') &&
        !document.querySelector('[data-testid="list-page-shell-table-loading"]'),
      null,
      { timeout: 20000 },
    )
    .catch(() => {});
  await page.settle(200);
}

/** Opens a register list (`tdc` or `dc`) with an address query and waits for it. */
async function goList(page, register = 'tdc', query = '') {
  await page.goto(`${WEB}${PATHS[register]}${query}`);
  await shows(tid(page, 'stay-search'), 90000);
  await listReady(page);
}

const entryUrl = (id, { register = 'tdc', edit = false } = {}) => `${WEB}${PATHS[register]}/${id}${edit ? '/edit' : ''}`;

/** Opens the form of an entry (read, or edit) and waits until it is drawn with its lists. */
async function goEntry(page, id, opts) {
  await page.goto(entryUrl(id, opts));
  await shows(tid(page, 'stay-form'), 90000);
  await page.settle();
}

async function goNew(page, register = 'tdc') {
  await page.goto(`${WEB}${PATHS[register]}/new`);
  await shows(tid(page, 'stay-form'), 90000);
  await page.settle();
}

/** The table on screen: headers and one object per row, { id, cells: { header: text } }. */
async function table(page) {
  return page.evaluate(() => {
    const norm = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
    const root = document.querySelector('[data-testid="stay-list-table"] table');
    if (!root) return { headers: [], rows: [] };
    const headers = [...root.querySelectorAll('thead th')].map((th) => norm(th.innerText || th.textContent));
    const list = [...root.querySelectorAll('tbody tr[data-testid^="stay-row-"]')].map((tr) => ({
      id: tr.getAttribute('data-testid').slice('stay-row-'.length),
      cells: Object.fromEntries([...tr.children].map((td, i) => [headers[i] || `#${i}`, norm(td.innerText)])),
    }));
    return { headers, rows: list };
  });
}

/** The number of the current page and how many there are (1 / 1 when the list has no pager). */
async function pager(page) {
  const current = tid(page, 'list-page-shell-pagination-current');
  if (!(await current.count())) return { page: 1, pages: 1, total: null };
  const [, p, n] = /(\d+)\s*\/\s*(\d+)/.exec(await textOf(current)) ?? [0, 1, 1];
  const total = /Tổng cộng ([\d.]+)/.exec(await textOf(tid(page, 'list-page-shell-pagination')))?.[1];
  return { page: Number(p), pages: Number(n), total: total ? Number(total.replace(/\./g, '')) : null };
}

/** The number of rows of the list: the total line of the pager, or the rows themselves when there is one page. */
async function total(page) {
  const p = await pager(page);
  return p.total ?? (await rows(page).count());
}

/** Every row of the list, page after page (bounded). Starts from the page on screen, which should be the first. */
async function allRows(page, limit = 40) {
  const out = [];
  for (let i = 0; i < limit; i += 1) {
    out.push(...(await table(page)).rows);
    const p = await pager(page);
    if (p.page >= p.pages) break;
    await tid(page, 'list-page-shell-pagination').getByRole('button', { name: 'Sau' }).click();
    await page.waitForFunction((n) => document.querySelector('[data-testid="list-page-shell-pagination-current"] strong')?.textContent === String(n), p.page + 1);
    await listReady(page);
  }
  return out;
}

/** Chooses an option of a type-to-search box by its value. */
async function pick(page, testId, value) {
  await tid(page, `${testId}-trigger`).click();
  await tid(page, `${testId}-option-${value}`).click();
}
/** Opens a type-to-search box, types `typed` and clicks the first option whose text matches `label`. Returns the options. */
async function pickTyped(page, testId, typed, label) {
  await tid(page, `${testId}-trigger`).click();
  const search = tid(page, `${testId}-search`);
  const searchable = (await search.count()) > 0;
  if (searchable) await search.fill(typed);
  await page.settle(250);
  const options = page.locator(`[data-testid^="${testId}-option-"]`);
  await shows(options, 6000);
  const offered = (await options.allInnerTexts()).map(clean);
  const wanted = label ? options.filter({ hasText: label }) : options;
  const found = (await wanted.count()) > 0;
  if (found) await wanted.first().click();
  return { searchable, offered, found };
}

/** Downloads what a click starts; returns the path (under the shots folder) and the name. */
async function download(page, click, name) {
  const wait = page.waitForEvent('download', { timeout: 60000 });
  wait.catch(() => {}); // a click that fails leaves this waiting; its later rejection must not end the whole run
  await click();
  const file = await wait;
  const to = path.join(SHOTS, 'downloads', `${name}-${Date.now()}.xlsx`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  await file.saveAs(to);
  return { path: to, name: file.suggestedFilename() };
}

/** The sheets of a workbook as rows of texts (dates as dd/mm/yyyy when the cell holds a date value). */
async function readWorkbook(file) {
  const ExcelJS = L.fromBackend('exceljs');
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(file);
  const text = (v) => {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) return v.toISOString().slice(0, 10).split('-').reverse().join('/');
    if (typeof v === 'object') return v.richText ? v.richText.map((r) => r.text).join('') : String(v.text ?? v.result ?? '');
    return String(v);
  };
  return book.worksheets.map((sheet) => {
    const out = [];
    sheet.eachRow({ includeEmpty: true }, (row) => {
      const cells = [];
      for (let c = 1; c <= sheet.columnCount; c += 1) cells.push(text(row.getCell(c).value));
      out.push(cells);
    });
    return { name: sheet.name, rows: out, merges: sheet.model.merges ?? [] };
  });
}

/** A tag that is new on every run, so a second run on the same database never meets its own records. */
let SEQ = 0;
const RUN = Date.now().toString(36).slice(-4).toUpperCase();
const uniq = () => `${RUN}${(++SEQ).toString(36).toUpperCase()}`;

/** Writes fixtures with sample.cjs's writers on top of the data that is there. */
const fixture = (ctx, write) => M.fixture(ctx.pg, write);

module.exports = {
  L, M, S, DEFAULT_DB, TEMPLATE, API_PORT, WEB_PORT, BASE, WEB, SHOTS, NOW, PATHS,
  exists, buildDatabase, addNamedSet, ensureServers, launch, signedInPage,
  tid, shows, hides, clean, textOf, bodyText, rows, rowOf, listReady, goList, goEntry, goNew, entryUrl,
  table, pager, total, allRows, pick, pickTyped, download, readWorkbook, uniq, fixture,
};
