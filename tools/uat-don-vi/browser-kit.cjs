/**
 * Shared part of the browser UAT (web scenarios of uat/approved) in Chromium 1366x768, LOCAL ONLY.
 *
 * Own backend on 3978 (database pc02_uat_dvx_run) and own web dev server on 5178 whose /api proxy points at it (the
 * proxy of frontend/vite.config is overridden in memory). Both are reused when already listening.
 *
 * Screenshots go to <OS temp>/pc02-uat-dvx/shots only: the database is a copy of production.
 */
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const L = require('./lib.cjs');
const S = require('../uat-so-tdc/may-chu.cjs');
const { wardKit } = require('./ward.cjs');

const API_PORT = Number(process.env.UAT_WEB_API_PORT || 3978);
const WEB_PORT = Number(process.env.UAT_WEB_PORT || 5178);
const API = `http://127.0.0.1:${API_PORT}/api/v1`;
const WEB = `http://127.0.0.1:${WEB_PORT}`;
const FRONTEND = path.join(L.ROOT, 'frontend');
const SHOTS = path.join(L.TMP, 'shots');
const { chromium } = require(path.join(__dirname, '../monkey-test/node_modules/playwright'));

const up = (url) => fetch(url).then((r) => r.ok, () => false);

async function startServers() {
  const stops = [];
  if (!(await up(`${API}/health`))) {
    fs.mkdirSync(L.TMP, { recursive: true });
    const log = fs.openSync(path.join(L.TMP, 'server-web.log'), 'w');
    const child = S.start(L.database(L.RUN_DB), API_PORT, ['ignore', log, log]);
    stops.push(() => S.stop(child));
    const t0 = Date.now();
    while (!(await up(`${API}/health`))) {
      if (child.exitCode !== null || Date.now() - t0 > 240000) throw new Error('the backend did not start: server-web.log');
      await L.sleep(500);
    }
  }
  if (!(await up(WEB))) {
    const before = process.cwd();
    process.chdir(FRONTEND);
    const vite = await import(pathToFileURL(path.join(FRONTEND, 'node_modules/vite/dist/node/index.js')).href);
    const server = await vite.createServer({
      root: FRONTEND,
      configFile: path.join(FRONTEND, 'vite.config.ts'),
      logLevel: 'error',
      server: { port: WEB_PORT, strictPort: true, host: '127.0.0.1', proxy: { '/api': { target: `http://127.0.0.1:${API_PORT}`, changeOrigin: true } } },
    });
    await server.listen();
    process.chdir(before);
    stops.push(() => server.close());
  }
  return async () => {
    for (const stop of stops) await stop();
  };
}

/** The headless shell of this Playwright, else the newest one installed on the machine (nothing is downloaded). */
function installedShell() {
  if (fs.existsSync(chromium.executablePath())) return {};
  const cache = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  const exe = fs
    .readdirSync(cache)
    .filter((n) => n.startsWith('chromium_headless_shell-'))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    .map((n) => path.join(cache, n, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'))
    .find((f) => fs.existsSync(f));
  return exe ? { executablePath: exe } : {};
}

/** Everything one part needs; closed by `close()`. */
async function open() {
  const stopServers = await startServers();
  const state = L.readState();
  const pg = await L.connect(L.database(L.RUN_DB).url);
  const api = L.client(API);
  const data = L.sample(api, pg);
  // The form requires a sender address before it saves; the sample petitions of the API have none.
  for (const name of ['make', 'given', 'reported']) {
    const made = data[name];
    data[name] = async (...args) => {
      const p = await made(...args);
      await pg.query('UPDATE petitions SET "senderAddress" = $1 WHERE id = $2 AND "senderAddress" IS NULL', ['1 Đường UATDV', p.id]);
      return p;
    };
  }
  const browser = await chromium.launch(installedShell());
  const people = {};
  const problems = [];

  async function fresh(tag) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, timezoneId: 'Asia/Ho_Chi_Minh', locale: 'vi-VN', serviceWorkers: 'block', acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => problems.push(`${tag} page error: ${e.message.slice(0, 120)}`));
    page.on('console', (m) => {
      // Refusals (4xx) are the point of several scenarios; lost connections are provoked on purpose.
      if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|ERR_FAILED/.test(m.text())) problems.push(`${tag} console: ${m.text().slice(0, 120)}`);
    });
    page.on('response', (r) => r.status() >= 500 && problems.push(`${tag} ${r.status()} ${new URL(r.url()).pathname}`));
    page.on('dialog', (d) => {
      page.lastDialog = d.message();
      void (page.dismissNext ? d.dismiss() : d.accept());
    });
    return { context, page };
  }
  async function signIn(page, username, password) {
    await page.goto(`${WEB}/login`);
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await page.locator('button[type=submit]').click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  }
  /** The signed-in page of a sample account (one browser context per account, kept for the part). */
  async function as(label) {
    if (!people[label]) {
      people[label] = await fresh(label);
      await signIn(people[label].page, L.username(label), state.password);
    }
    return people[label].page;
  }

  const go = (page, url) => page.goto(`${WEB}${url}`);
  const id = (page, testId) => page.getByTestId(testId);
  const has = (page, testId) => page.getByTestId(testId).count().then((n) => n > 0);
  const appears = (locator, ms = 8000) => locator.first().waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);
  /** Opens the tab of the petition form that shows the cell. */
  async function show(page, testId) {
    const cell = page.getByTestId(testId);
    for (const tab of await page.locator('[data-testid^="tab-nut-"]').all()) {
      if (await cell.isVisible()) break;
      await tab.click();
      await L.sleep(200);
    }
    if (!(await cell.isVisible())) {
      // The cell is inside a collapsed block: open the blocks of the tab that shows the whole request.
      await page.getByTestId('tab-nut-info').click().catch(() => {});
      for (const head of await page.locator('[data-testid="petition-form-page"] [aria-expanded="false"]:visible, [data-testid="petition-form-page"] summary:visible').all()) {
        if (await cell.isVisible()) break;
        await head.click().catch(() => {});
        await L.sleep(150);
      }
    }
    return cell;
  }
  const textOf = async (locator) => ((await locator.count()) ? (await locator.first().innerText()).replace(/\s+/g, ' ').trim() : '');

  /** The petition list searched for `q`; returns the rows once the list has answered. */
  async function list(page, q = data.run, more = '') {
    await go(page, `/petitions?petitions_q=${encodeURIComponent(q)}${more}`);
    await appears(page.locator('tbody tr, [data-testid^="list-page-shell-table-empty"]'), 15000);
    await L.sleep(600);
    return page.locator('tbody tr');
  }
  const rowOf = (page, p) => page.locator('tbody tr').filter({ hasText: p.senderName });
  /** The buttons of a petition's row, the ⋮ menu included. */
  async function actions(page, p) {
    const names = [];
    for (const a of ['btn-view', 'btn-edit', 'btn-delete', 'btn-print', 'btn-assign']) if (await has(page, `${a}-${p.id}`)) names.push(a.slice(4));
    if (await has(page, `btn-action-menu-${p.id}`)) {
      await id(page, `btn-action-menu-${p.id}`).click();
      await L.sleep(250);
      for (const a of ['btn-delete', 'btn-assign']) if ((await has(page, `${a}-${p.id}`)) && !names.includes(a.slice(4))) names.push(a.slice(4));
      await page.keyboard.press('Escape');
    }
    return names;
  }
  /** Clicks an export button (inside the filter panel) and returns the rows of the workbook. */
  async function exported(page, button) {
    await appears(page.locator('tbody tr'), 15000);
    // The closed panel has no height and is inert, which Playwright still calls visible: ask the toggle.
    const toggle = page.locator('button[aria-expanded]:visible').filter({ hasText: 'Bộ lọc' }).first();
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    const waiting = page.waitForEvent('download', { timeout: 30000 }).catch(() => null);
    await button.click();
    const download = await waiting;
    if (!download) throw new Error('no file was downloaded');
    return L.sheet(fs.readFileSync(await download.path()));
  }
  async function openPopup(page, p) {
    await id(page, `o-ket-qua-${p.id}`).click();
    return appears(id(page, 'modal-ket-qua-xu-ly'));
  }
  /** Types a result and saves it; true when the confirmation shows. */
  async function report(page, content) {
    await id(page, 'o-ket-qua-xu-ly').fill(content);
    await id(page, 'btn-luu-ket-qua').click();
    return appears(id(page, 'da-luu-ket-qua'));
  }

  /**
   * QR-31 and QR-01 by machine: the page does not scroll sideways, the open dialog stays inside the window, and no
   * button, heading, column title, label or message is cut.
   */
  async function layout(t, page, where) {
    const bad = await page.evaluate(() => {
      const out = [];
      const root = document.documentElement;
      if (root.scrollWidth > root.clientWidth + 1) out.push(`page scrolls sideways by ${root.scrollWidth - root.clientWidth}px`);
      const dialog = document.querySelector('[data-testid="modal-container"], [data-testid="delete-confirm-modal"] > div, [data-testid="convert-modal"] > div');
      if (dialog) {
        const r = dialog.getBoundingClientRect();
        if (r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(`dialog leaves the window (${Math.round(r.top)}..${Math.round(r.bottom)} of ${innerHeight})`);
      }
      for (const el of document.querySelectorAll('button, h1, h2, h3, th, label, [role=status], [role=alert]')) {
        if (!el.getClientRects().length || el.closest('.sr-only')) continue;
        const s = getComputedStyle(el);
        const clips = s.overflowX !== 'visible' || el.tagName === 'BUTTON' || el.tagName === 'TH';
        if (clips && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && !el.querySelector('table')) out.push(`cut ${el.tagName.toLowerCase()} "${(el.textContent || '').trim().slice(0, 30)}"`);
      }
      return out.slice(0, 4);
    });
    t.ok(`QR-31 layout ${where}`, bad.length === 0, bad.join('; ') || 'ok');
  }
  /** Delays the next writes so that the busy state can be seen (QR-01, QR-03); returns the undo. */
  async function slow(page, pattern, ms = 1200) {
    await page.route(pattern, async (route) => {
      if (route.request().method() !== 'GET') await L.sleep(ms);
      await route.continue().catch(() => {});
    });
    return () => page.unroute(pattern);
  }
  async function shot(page, name) {
    fs.mkdirSync(SHOTS, { recursive: true });
    const file = path.join(SHOTS, `${name}.png`);
    await page.screenshot({ path: file }).catch(() => {});
    return file;
  }
  /** L.scenario plus: no console error or 5xx during it, a screenshot of every open page when it fails. */
  async function scenario(sid, body) {
    const from = problems.length;
    await L.scenario(sid, async (t) => {
      try {
        await body(t).catch((err) => {
          // Which locator was waited for and in which line: the first line alone does not say.
          const text = String(err?.stack ?? err);
          throw new Error(`${text.split('\n')[0]} ${/waiting for ([^\n]+)/.exec(text)?.[1] ?? ''} at ${/browser-[\w]+\.cjs:\d+/.exec(text)?.[0] ?? '?'}`);
        });
        const seen = problems.slice(from);
        t.ok('no console error or 5xx', seen.length === 0, seen.slice(0, 2).join('; ') || 'none');
      } finally {
        for (const [label, p] of Object.entries(people)) {
          p.page.dismissNext = false;
          await p.page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await p.context.setOffline(false).catch(() => {});
          await shot(p.page, `${sid}-${label}`);
        }
      }
    });
  }
  async function close(name) {
    const code = L.finish(name);
    console.log(`screenshots (outside the repository): ${SHOTS}`);
    await browser.close();
    await pg.end();
    await stopServers();
    process.exit(code);
  }
  const wards = () => wardKit(api, pg, data.run);
  /** A signed-in officer of a new tagged team that holds no record; `remove()` switches both off. */
  async function lonely() {
    const tag = `${data.run}-${Date.now() % 100000}`;
    const team = `uatdv-lone-${tag}`;
    const user = `uatdv-u-lone-${tag}`;
    const username = `uatdv.lone-${tag}`;
    const root = (await pg.query('SELECT "parentId", "level" FROM teams WHERE id = $1', [L.UNIT.t7])).rows[0];
    await pg.query('INSERT INTO teams (id, name, code, "parentId", "level", "updatedAt") VALUES ($1,$2,$1,$3,$4,now())', [team, `Tổ trống UATDV ${tag}`, root.parentId, root.level]);
    await pg.query(
      `INSERT INTO users (id, username, email, "passwordHash", "roleId", "isActive", "mustChangePassword", "twoFaSetupRequired", "firstName", "lastName", "updatedAt")
       SELECT $1,$2,$3,"passwordHash","roleId",true,false,false,'Trống','UATDV',now() FROM users WHERE id = 'uatdv-u-cp'`,
      [user, username, `${username}@uat.local`],
    );
    await pg.query('INSERT INTO user_teams ("userId", "teamId") VALUES ($1,$2)', [user, team]);
    const own = await fresh('lone');
    await signIn(own.page, username, state.password);
    const remove = async () => {
      await own.context.close();
      await pg.query('UPDATE users SET "isActive" = false WHERE id = $1', [user]);
      await pg.query('UPDATE teams SET "isActive" = false WHERE id = $1', [team]);
    };
    return { page: own.page, remove };
  }

  return { L, state, pg, api, data, show, as, fresh, signIn, go, id, has, appears, textOf, list, rowOf, actions, exported, openPopup, report, layout, slow, shot, scenario, close, wards, lonely, people, WEB, API };
}

module.exports = { open, WEB_PORT, API_PORT, startServers };
