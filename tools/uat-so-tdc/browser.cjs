/**
 * The screen scenarios of the suspension register that milestone 1 can satisfy, in Chromium, on a LOCAL stack only.
 * Expected values are the ones the scenario text states; where a step cannot be driven on screen yet, the script
 * says so (adapter), and a check that could not be made is NOT RUN, never a pass.
 *
 *   node tools/uat-so-tdc/run.cjs browser            (starts backend with the standard date + the web dev server)
 *   UAT_ONLY=SDC-02-04,SDC-03-02 node tools/uat-so-tdc/run.cjs browser
 *
 * Screenshots of every page of a scenario that did not pass go to .superpowers/sdd/PLAN/m1-uat/screens/.
 */
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.cjs');
const session = require('./session.cjs');

const WEB = L.localHttp(process.env.E2E_WEB || 'http://127.0.0.1:5199', 'E2E_WEB');
const { chromium } = require(path.join(__dirname, '../monkey-test/node_modules/playwright'));
const SHOTS = path.join(L.OUT, 'screens');
/** 11/12/2026 09:00 Viet Nam, the standard date of the sample set, for the browser as for the server. */
const NOW = new Date('2026-12-11T09:00:00+07:00');

const LIST = `${WEB}/so-tam-dinh-chi`;
const DC_LIST = `${WEB}/so-dinh-chi`;
const entryUrl = (label, edit) => `${LIST}/uat-e-${label}${edit ? '/edit' : ''}`;
const incidentUrl = (code) => `${WEB}/vu-viec/uat-inc-${code}/edit`;
const REASON = 'CHUA_CO_KET_QUA_GIAM_DINH';
const NO_RIGHT = /không có quyền/i;

/** The build this Playwright asks for, else the newest Chromium already on the machine (nothing is downloaded). */
async function launch() {
  try {
    return await chromium.launch({ headless: true });
  } catch (err) {
    const home = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
    const exe = (fs.existsSync(home) ? fs.readdirSync(home) : [])
      .filter((d) => /^chromium_headless_shell-\d+$/.test(d))
      .sort((p, r) => Number(r.split('-')[1]) - Number(p.split('-')[1]))
      .map((d) => path.join(home, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'))
      .find((f) => fs.existsSync(f));
    if (!exe) throw err;
    console.log(`browser: ${path.basename(path.dirname(path.dirname(exe)))} (the pinned build is not installed)`);
    return chromium.launch({ headless: true, executablePath: exe });
  }
}

(async () => {
  const x = await session.open(`${WEB}/api/v1`);
  const { q, pg, scenario, sample, call } = x;
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await launch();

  /** One scenario with its own browser contexts, closed (and photographed when something failed) at the end. */
  async function web(id, title, fn) {
    await scenario(id, title, { clock: true }, async (s) => {
      const opened = [];
      const trouble = [];
      let failed = false;
      const check = s.check;
      s.check = (name, ok, detail) => {
        if (!ok) failed = true;
        return check(name, ok, detail);
      };
      s.person = async (label) => {
        const who = await x.client.login(L.username(label), x.accounts.password);
        const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, timezoneId: 'Asia/Ho_Chi_Minh', locale: 'vi-VN', serviceWorkers: 'block' });
        await context.addInitScript(({ token, user, origin }) => {
          if (location.origin === origin && !sessionStorage.getItem('accessToken')) {
            sessionStorage.setItem('accessToken', token);
            sessionStorage.setItem('authProfile', JSON.stringify(user));
          }
        }, { token: who.token, user: who.user, origin: new URL(WEB).origin });
        const page = await context.newPage();
        await page.clock.setSystemTime(NOW);
        page.setDefaultTimeout(Number(process.env.UAT_STEP_MS || 15000));
        // The dev server compiles a screen the first time it is asked for.
        page.setDefaultNavigationTimeout(90000);
        page.on('dialog', (d) => d.accept());
        page.on('pageerror', (e) => trouble.push(`${label} pageerror: ${e.message}`));
        page.on('response', (r) => { if (r.status() >= 500) trouble.push(`${label} HTTP ${r.status()} ${r.request().method()} ${r.url().replace(WEB, '')}`); });
        page.token = who.token;
        opened.push({ label, page, context });
        return page;
      };
      try {
        await fn(s);
      } catch (err) {
        failed = true;
        throw err;
      } finally {
        if (trouble.length) s.check('no page error and no 5xx answer', false, trouble);
        for (const [i, o] of opened.entries()) {
          if (failed) await o.page.screenshot({ path: path.join(SHOTS, `${id}-${i}-${o.label}.png`), fullPage: true }).catch(() => {});
          await o.context.close().catch(() => {});
        }
      }
    });
  }

  // ── what the screens are made of ────────────────────────────────────────────────────────────────────────────
  const tid = (page, id) => page.getByTestId(id);
  const shows = (locator, ms = 8000) => locator.first().waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);
  const textOf = async (locator) => ((await locator.count()) ? (await locator.first().innerText()).replace(/\s+/g, ' ').trim() : '');
  const body = (page) => textOf(page.locator('body'));
  const rows = (page) => page.locator('[data-testid^="stay-row-"]');
  const rowOf = (page, entryId) => tid(page, `stay-row-${entryId}`);
  async function goList(page, query = '') {
    await page.goto(`${LIST}${query}`);
    await tid(page, 'stay-list-table').waitFor();
    await page.waitForFunction(() => !document.querySelector('[data-testid="stay-list-table"][aria-busy="true"]'));
    await page.waitForTimeout(600);
  }
  async function pick(page, testId, value) {
    await tid(page, `${testId}-trigger`).click();
    await tid(page, `${testId}-option-${value}`).click();
  }
  async function pickText(page, testId, text) {
    await tid(page, `${testId}-trigger`).click();
    await page.locator(`[data-testid^="${testId}-option-"]`).filter({ hasText: text }).first().click();
  }
  async function pickTheft(page) {
    await tid(page, 'stay-crimeId-trigger').click();
    await tid(page, 'stay-crimeId-search').fill('173');
    await page.locator('[data-testid^="stay-crimeId-option-"]').first().click();
  }
  /** The new-entry form filled with `v`; a key that is null is left empty. */
  async function fillEntry(page, v) {
    if (v.kind) await pick(page, 'stay-recordKind', v.kind);
    if (v.crime) await pickTheft(page);
    if (v.content) await tid(page, 'stay-content').fill(v.content);
    if (v.number) await tid(page, 'stay-decisionNumber').fill(v.number);
    if (v.date) await tid(page, 'stay-decisionDate').fill(v.date);
    if (v.team) await pick(page, 'stay-assignedTeamId', v.team);
    else if (await tid(page, 'stay-assignedTeamId-clear').count()) await tid(page, 'stay-assignedTeamId-clear').click();
    if (v.note) await tid(page, 'stay-note').fill(v.note);
  }
  async function openNew(page) {
    await page.goto(`${LIST}/new`);
    await tid(page, 'stay-form').waitFor();
    await page.waitForTimeout(800);
  }
  /** Back on the list with the notice of the save AND its rows read. */
  const saved = async (page) => {
    if (!(await shows(tid(page, 'stay-list-notice')))) return false;
    await shows(rows(page));
    await page.waitForTimeout(600);
    return true;
  };
  const countEntries = (where = 'TRUE', params = []) => q.count(`SELECT count(*) n FROM "stay_entries" WHERE ${where}`, params);
  const entryById = (id) => q.one(`SELECT *, "status"::text AS status, "source"::text AS source FROM "stay_entries" WHERE "id" = $1`, [id]);
  const incidentStatus = async (code) => (await q.incident(code))?.status;

  async function openSuspend(page, code) {
    await page.goto(incidentUrl(code));
    await tid(page, 'btn-suspend-incident').click();
    await tid(page, 'suspend-decision-number').waitFor();
  }
  /** The suspension dialog filled; a key that is null is left empty. */
  async function fillSuspend(page, v = {}) {
    const f = { number: '146/QĐ-TĐC', date: '2026-12-10', reason: REASON, clause: 'điểm a khoản 1 Điều 148 BLTTHS', content: 'chưa xác định được đối tượng', ...v };
    await tid(page, 'suspend-decision-number').fill(f.number ?? '');
    await tid(page, 'suspend-decision-date').fill(f.date ?? '');
    const chosen = tid(page, `suspend-reasons-chip-${REASON}`);
    if (!!f.reason !== !!(await chosen.count())) {
      await pick(page, 'suspend-reasons', REASON);
      await tid(page, 'suspend-incident-dialog').locator('h2').click();
    }
    await tid(page, 'suspend-basis-clause').fill(f.clause ?? '');
    await tid(page, 'suspend-basis-content').fill(f.content ?? '');
  }
  const suspendSave = (page) => tid(page, 'btn-suspend-save').click();

  async function openRestore(page, label) {
    await page.goto(entryUrl(label));
    await tid(page, 'stay-restore').click();
    await tid(page, 'restore-decision-number').waitFor();
  }
  async function fillRestore(page, v) {
    await tid(page, 'restore-decision-number').fill(v.number ?? '');
    await tid(page, 'restore-decision-date').fill(v.date ?? '');
    await tid(page, 'restore-basis').fill(v.basis ?? '');
  }
  const confirmRestore = (page) => tid(page, 'btn-restore-confirm').click();

  // ── folder 01: menu and switch ──────────────────────────────────────────────────────────────────────────────
  const GROUP = 'Tạm đình chỉ – Đình chỉ';
  async function menu(page) {
    await page.goto(`${WEB}/dashboard`);
    const side = page.locator('nav, aside').first();
    await side.waitFor();
    await page.waitForTimeout(2000);
    const group = side.getByText(GROUP, { exact: false });
    const hasGroup = (await group.count()) > 0;
    let suspension = await side.getByText('Sổ tạm đình chỉ', { exact: true }).count();
    let discontinuation = await side.getByText('Sổ đình chỉ', { exact: true }).count();
    if (hasGroup && !suspension && !discontinuation) {
      await group.first().click();
      await page.waitForTimeout(500);
      suspension = await side.getByText('Sổ tạm đình chỉ', { exact: true }).count();
      discontinuation = await side.getByText('Sổ đình chỉ', { exact: true }).count();
    }
    return { hasGroup, suspension, discontinuation };
  }
  async function refusedScreen(s, page, url, who) {
    await page.goto(url);
    await page.waitForTimeout(2500);
    const text = await body(page);
    s.check(`${who}: the address answers with "no right to view" in Vietnamese`, NO_RIGHT.test(text), text.slice(-300));
    s.check(`${who}: a way back to the main page`, (await page.locator('a[href="/dashboard"], a[href="/"]').count()) > 0);
    s.check(`${who}: no data row shown`, (await rows(page).count()) === 0);
  }

  await web('SDC-01-02', 'the register menu is hidden without the right and shows only the register granted', async (s) => {
    s.adapter('the test team with the right to view the suspension register only was set up by SQL and the permission API');
    const kq = await s.person('kq');
    const none = await menu(kq);
    s.check('kq sees no group of the registers', !none.hasGroup, none);
    await refusedScreen(s, kq, LIST, 'kq');

    await pg.query(`INSERT INTO "teams" (id, name, code, "updatedAt") VALUES ('uat-tx','Tổ thử quyền','uat-tx',now()) ON CONFLICT (id) DO NOTHING`);
    const teams = L.rowsOf((await x.client.call(x.tk.qt, 'GET', '/authz/teams')).body);
    const current = teams.find((t) => (t.teamId ?? t.id) === 'uat-tx');
    const templates = async () => L.rowsOf((await x.client.call(x.tk.qt, 'GET', '/authz/templates')).body);
    if (!(await templates()).some((t) => t.code === 'UAT_CHI_XEM_TDC')) {
      const made = await x.client.call(x.tk.qt, 'POST', '/authz/templates', { name: 'UAT: chỉ xem Sổ TĐC', code: 'UAT_CHI_XEM_TDC', entries: { 'read:SuspensionEntry': 'TEAM_TREE' }, reason: 'UAT chỉ xem Sổ TĐC' });
      if (made.status >= 300) return s.notRun('ht with the right to view only the suspension register', `creating the template answered ${made.status} ${made.text.slice(0, 300)}`);
    }
    const memberTemplateId = (await templates()).find((t) => t.code === 'UAT_CHI_XEM_TDC')?.id;
    const set = await x.client.call(x.tk.qt, 'PUT', '/authz/teams/uat-tx', {
      mode: 'EXPLICIT',
      memberTemplateId,
      overrides: [],
      expectedRevision: current?.revision ?? 0,
      reason: 'UAT chỉ xem Sổ TĐC',
    });
    if (set.status !== 200) return s.notRun('ht with the right to view only the suspension register', `configuring the test team answered ${set.status} ${L.short(set.body)}`);
    await pg.query(`DELETE FROM "user_teams" WHERE "userId" = $1`, [L.userId('ht')]);
    await pg.query(`INSERT INTO "user_teams" ("userId","teamId","isLeader") VALUES ($1,'uat-tx',false)`, [L.userId('ht')]);
    await x.settle();
    const ht = await s.person('ht');
    const one = await menu(ht);
    s.check('ht sees the group with exactly the item "Sổ tạm đình chỉ"', one.hasGroup && one.suspension === 1 && one.discontinuation === 0, one);
    await refusedScreen(s, ht, DC_LIST, 'ht on the discontinuation register');
  });

  // ── folder 02: typing entries by hand ───────────────────────────────────────────────────────────────────────
  await web('SDC-02-04', 'a required cell left empty: the error sits next to it and what was typed stays', async (s) => {
    const page = await s.person('cb1');
    await openNew(page);
    const full = { kind: 'INCIDENT', crime: true, content: 'Trộm cắp xe máy tại hẻm 12', number: '105/QĐ', date: '2026-06-02', team: 'uat-t1', note: 'sổ giấy quyển 3' };
    const required = { recordKind: 'kind', crimeId: 'crime', content: 'content', decisionNumber: 'number', decisionDate: 'date', assignedTeamId: 'team' };
    const marked = async (f) => (await textOf(tid(page, `stay-field-${f}`).locator('label').first())).includes('*');
    for (const f of Object.keys(required)) s.check(`${f} carries * before anything is typed`, await marked(f), await textOf(tid(page, `stay-field-${f}`)));
    for (const f of ['custodyOfficerId', 'fileStatusId', 'note']) s.check(`${f} carries no *`, !(await marked(f)), await textOf(tid(page, `stay-field-${f}`)));
    const start = await countEntries();
    const errorOf = (f) => tid(page, `stay-field-${f}`).getByText(/bắt buộc|chưa nhập|chưa chọn|vui lòng/i);
    for (const [field, key] of Object.entries(required)) {
      await page.keyboard.press('F8');
      await page.waitForTimeout(400);
      await fillEntry(page, { ...full, [key]: null });
      await page.keyboard.press('F2');
      s.check(`without ${field}: Vietnamese error next to that cell`, await shows(errorOf(field), 4000), await textOf(tid(page, `stay-field-${field}`)));
      s.check(`without ${field}: the summary of errors is shown`, await shows(tid(page, 'stay-errors'), 2000));
      const kept = (await tid(page, 'stay-note').inputValue()) === full.note;
      s.check(`without ${field}: typed cells (note) stay, nothing is created`, kept && (await countEntries()) === start, [await tid(page, 'stay-note').inputValue(), (await countEntries()) - start]);
    }
    await page.keyboard.press('F8');
    await page.waitForTimeout(400);
    await fillEntry(page, { ...full, number: null, date: null });
    await page.keyboard.press('F2');
    s.check('number and date empty: two errors, one next to each', (await shows(errorOf('decisionNumber'), 4000)) && (await shows(errorOf('decisionDate'), 1000)));
    await tid(page, 'stay-decisionNumber').fill(full.number);
    await tid(page, 'stay-decisionDate').fill(full.date);
    await page.keyboard.press('F2');
    s.check('after filling the two cells F2 saves', await saved(page), await body(page).then((t) => t.slice(0, 300)));
    s.check('exactly one new entry after the whole run', (await countEntries()) === start + 1, (await countEntries()) - start);
  });

  await web('SDC-02-05', 'an entry flagged "Thiếu thông tin" saves when only other cells change', async (s) => {
    s.adapter('the flagged entry (no content, no article) was written by SQL, not through the old API');
    const id = await sample.linked(pg, 'R-THIEU', { content: null });
    await pg.query(`UPDATE "stay_entries" SET "missingInfo" = true WHERE "id" = $1`, [id]);
    const page = await s.person('cb1');
    await goList(page, '?stdc_thieu_tt=true');
    if (!s.check('the "Thiếu thông tin" filter lists the entry', await shows(rowOf(page, id)), await rows(page).count())) await page.goto(`${LIST}/${id}`);
    else await rowOf(page, id).click();
    const edit = async () => {
      await page.goto(`${LIST}/${id}/edit`);
      await tid(page, 'stay-form').waitFor();
      await page.waitForTimeout(800);
    };
    await edit();
    await tid(page, 'stay-note').fill('đã đối chiếu sổ giấy');
    await pickText(page, 'stay-fileStatusId', 'Kiểm diện');
    await page.keyboard.press('F2');
    s.check('step 2: saved, with a notice', await saved(page));
    let row = await entryById(id);
    s.check('step 2: note stored and still flagged "Thiếu thông tin"', row.note === 'đã đối chiếu sổ giấy' && row.missingInfo === true && !!row.fileStatusId, [row.note, row.missingInfo]);
    await edit();
    await tid(page, 'stay-content').fill('abc');
    await tid(page, 'stay-content').fill('');
    await page.keyboard.press('F2');
    s.check('step 3: blocked with an error next to "Nội dung"', await shows(tid(page, 'stay-field-content').getByText(/bắt buộc|chưa nhập/i), 4000), await body(page).then((t) => t.slice(0, 300)));
    s.check('step 3: no error on the untouched article cell', (await tid(page, 'stay-field-crimeId').getByText(/bắt buộc|chưa/i).count()) === 0);
    await edit();
    await tid(page, 'stay-decisionNumber').fill('');
    await page.keyboard.press('F2');
    s.check('control (BR-27): clearing a required cell that had a value is blocked next to it', await shows(tid(page, 'stay-field-decisionNumber').getByText(/bắt buộc|chưa nhập/i), 4000), await body(page).then((t) => t.slice(0, 300)));
    await edit();
    await tid(page, 'stay-content').fill('Cố ý gây thương tích tại quán ăn');
    await page.keyboard.press('F2');
    s.check('step 4: saved', await saved(page));
    s.check('step 4: the new content shows in the list', (await textOf(rowOf(page, id))).includes('Cố ý gây thương tích tại quán ăn'), await textOf(rowOf(page, id)));
    row = await entryById(id);
    s.check('step 4: the content is stored', row.content === 'Cố ý gây thương tích tại quán ăn', row.content);
  });

  const valid = (number, date = '2026-10-01', over = {}) => ({ kind: 'INCIDENT', crime: true, content: 'Nội dung kiểm thử lưu bản ghi', number, date, team: 'uat-t1', ...over });
  const withNumber = (number) => countEntries(`"decisionNumber" = $1`, [number]);

  await web('SDC-02-09', 'F2 twice in a row creates one entry only', async (s) => {
    const page = await s.person('cb1');
    await page.route('**/api/v1/stay-register/entries', async (route) => {
      if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 2000));
      await route.continue();
    });
    await openNew(page);
    await fillEntry(page, valid('909/QĐ-TEST'));
    await page.keyboard.press('F2');
    await page.keyboard.press('F2');
    const button = tid(page, 'stay-save');
    s.check('after the first press the Save button is disabled and shows it is working', (await button.isDisabled()) && (await button.locator('.animate-spin').count()) === 1, await textOf(button));
    await button.click({ force: true, timeout: 1000 }).catch(() => {});
    s.check('saved', await saved(page));
    s.check('exactly one entry "909/QĐ-TEST", one code', (await withNumber('909/QĐ-TEST')) === 1, await withNumber('909/QĐ-TEST'));
    s.check('the list shows one row with "909/QĐ-TEST"', (await rows(page).filter({ hasText: '909/QĐ-TEST' }).count()) === 1);
    s.check('no "duplicate decision" box', (await page.getByText('Trùng quyết định').count()) === 0);
  });

  await web('SDC-02-10', 'network lost while saving: an error, the form keeps its data, saving again makes no duplicate', async (s) => {
    const page = await s.person('cb1');
    await openNew(page);
    await fillEntry(page, valid('910/QĐ-TEST'));
    await page.context().setOffline(true);
    await page.keyboard.press('F2');
    const shown = await shows(tid(page, 'stay-error'));
    const message = await textOf(tid(page, 'stay-error'));
    s.check('a Vietnamese message says the connection is lost, no bare error code', shown && /kết nối|mạng/i.test(message) && !/ERR_|Network Error|\b\d{3}\b/.test(message), message);
    s.check('the cells keep their values and Save can be pressed again', (await tid(page, 'stay-decisionNumber').inputValue()) === '910/QĐ-TEST' && (await tid(page, 'stay-content').inputValue()) === 'Nội dung kiểm thử lưu bản ghi' && (await tid(page, 'stay-save').isEnabled()));
    await page.context().setOffline(false);
    await page.keyboard.press('F2');
    s.check('after reconnecting F2 saves', await saved(page));
    s.check('exactly one entry with that number', (await withNumber('910/QĐ-TEST')) === 1, await withNumber('910/QĐ-TEST'));
  });

  await web('SDC-02-11', 'saving an entry with the same decision as an existing one: asked to open it or save anyway', async (s) => {
    const page = await s.person('tt1');
    const old = await q.entry('R-TAY-1');
    const start = await countEntries();
    const dup = valid(' 22/qđ ', '2026-03-03', { content: 'Bản ghi trùng quyết định' });
    const enter = async (v) => {
      await openNew(page);
      await fillEntry(page, v);
      await page.keyboard.press('F2');
    };
    await enter(dup);
    const asked = await shows(page.getByRole('button', { name: 'Mở bản ghi đã có' }));
    s.check('step 1: a box asks, naming the code of R-TAY-1', asked && (await body(page)).includes(old.code), { expected: old.code, said: /Bản ghi \S+ đã có QĐ này|nằm ngoài phạm vi[^.]*/.exec(await body(page))?.[0] ?? null });
    s.check('step 1: nothing created yet', (await countEntries()) === start);
    await page.getByRole('button', { name: 'Mở bản ghi đã có' }).click();
    await page.waitForTimeout(800);
    s.check('step 2: R-TAY-1 is opened', page.url().includes('uat-e-R-TAY-1'), page.url());
    await enter(dup);
    await page.getByRole('button', { name: 'Vẫn lưu' }).click();
    s.check('step 3: "Vẫn lưu" creates a new entry with its own code', (await saved(page)) && (await countEntries()) === start + 1, (await countEntries()) - start);
    s.check('step 3: R-TAY-1 unchanged', (await q.entry('R-TAY-1')).updatedAt.getTime() === old.updatedAt.getTime());
    for (const [step, v] of [['step 4 (unit T1N)', { ...dup, team: 'uat-t1n' }], ['step 5 (day 04/03)', { ...dup, date: '2026-03-04' }]]) {
      const before = await countEntries();
      await enter(v);
      const through = await saved(page);
      s.check(`${step}: saved straight, no box`, through && (await countEntries()) === before + 1, [(await countEntries()) - before, await page.getByText('Trùng quyết định').count()]);
    }
  });

  await web('SDC-02-15', 'two people edit one entry: the later one is told and overwrites nothing', async (s) => {
    const a = await s.person('cb1');
    const b = await s.person('tt1');
    for (const page of [a, b]) {
      await page.goto(entryUrl('R-TAY-1', true));
      await tid(page, 'stay-note').waitFor();
      await page.waitForTimeout(1000);
    }
    const before = await q.entry('R-TAY-1');
    await tid(a, 'stay-note').fill('ghi chú của cb1');
    await a.keyboard.press('F2');
    s.check('cb1 saves', await saved(a));
    await pickText(b, 'stay-fileStatusId', 'Mất');
    await b.keyboard.press('F2');
    const told = await shows(tid(b, 'stay-conflict'));
    const message = await textOf(tid(b, 'stay-conflict'));
    s.check('tt1 is told "Bản ghi đã được người khác thay đổi" with a reload button', told && message.includes('Bản ghi đã được người khác thay đổi') && (await tid(b, 'stay-conflict').locator('button').count()) === 1, message);
    s.check('nothing of tt1 is written', (await q.entry('R-TAY-1')).fileStatusId === before.fileStatusId);
    await tid(b, 'stay-conflict').locator('button').click();
    await b.waitForTimeout(1500);
    s.check('after reloading tt1 sees the note of cb1', (await tid(b, 'stay-note').inputValue()) === 'ghi chú của cb1', await tid(b, 'stay-note').inputValue());
    await pickText(b, 'stay-fileStatusId', 'Mất');
    await b.keyboard.press('F2');
    s.check('tt1 saves the second time', await saved(b));
    const after = await q.entry('R-TAY-1');
    s.check('the entry holds both changes', after.note === 'ghi chú của cb1' && after.fileStatusId && after.fileStatusId !== before.fileStatusId, [after.note, after.fileStatusId]);
  });

  // ── folder 03: from the record to the register ──────────────────────────────────────────────────────────────
  const suspended = async (s, page, code, number) => {
    await openSuspend(page, code);
    await fillSuspend(page, { number });
    await suspendSave(page);
    const done = await shows(tid(page, 'suspend-done'));
    s.check(`${code}: the dialog saves`, done, await textOf(tid(page, 'suspend-incident-dialog')));
    return done;
  };
  const activeOf = async (code) => (await q.entriesOf(code)).filter((e) => e.status === 'ACTIVE');

  await web('SDC-03-02', '"Tạm đình chỉ" only from the allowed statuses, and the status before is remembered', async (s) => {
    const page = await s.person('cb1');
    await suspended(s, page, 'VV-PC-1', '146/QĐ-TĐC');
    await suspended(s, page, 'VV-QH-1', '147/QĐ-TĐC');
    for (const code of ['VV-PC-1', 'VV-QH-1']) s.check(`${code}: suspended with one entry in force`, (await incidentStatus(code)) === 'TAM_DINH_CHI' && (await activeOf(code)).length === 1);
    await page.goto(incidentUrl('VV-GQ-1'));
    await tid(page, 'incident-current-status').waitFor();
    s.check('VV-GQ-1: no "Tạm đình chỉ" on the form', (await tid(page, 'btn-suspend-incident').count()) === 0);
    await page.goto(`${WEB}/vu-viec?incidents_from_date=2026-01-01&incidents_to_date=2026-12-31&incidents_q=VV-GQ-1`);
    s.check('VV-GQ-1: its row is in the list', await shows(tid(page, 'btn-view-uat-inc-VV-GQ-1'), 30000));
    // A row with nothing left to do has no menu button at all.
    if (await tid(page, 'btn-action-menu-uat-inc-VV-GQ-1').count()) await tid(page, 'btn-action-menu-uat-inc-VV-GQ-1').click();
    await page.waitForTimeout(400);
    s.check('VV-GQ-1: no "Tạm đình chỉ" on the list row', (await tid(page, 'btn-suspend-uat-inc-VV-GQ-1').count()) === 0);
    for (const [code, words] of [['VV-PC-1', 'Đã phân công'], ['VV-QH-1', 'Quá hạn']]) {
      const [e] = await activeOf(code);
      if (!e) continue;
      await page.goto(`${LIST}/${e.id}`);
      await tid(page, 'stay-form').waitFor();
      await page.waitForTimeout(800);
      const text = await body(page);
      s.check(`${code}: the entry screen says "Trạng thái trước: ${words}"`, new RegExp(`Trạng thái trước\\s*:?\\s*${words}`).test(text), `stored previousStatus=${e.previousStatus}; on screen: ${/Trạng thái trước/.test(text) ? 'label present' : 'no "Trạng thái trước" at all'}`);
    }
  });

  await web('SDC-03-05', 'the suspension dialog with a missing or impossible cell: the error sits next to it, nothing is written', async (s) => {
    const page = await s.person('cb1');
    await openSuspend(page, 'VV-XM-1');
    const error = (id) => textOf(tid(page, `${id}-error`));
    const reasons = () => textOf(tid(page, 'suspend-reasons-field'));
    const turns = [
      ['1 no number', { number: null }, () => error('suspend-decision-number'), /bắt buộc|chưa nhập|nhập/i],
      ['2 no day', { date: null }, () => error('suspend-decision-date'), /bắt buộc|chưa nhập|nhập|chọn/i],
      ['3 no reason', { reason: null }, reasons, /bắt buộc|chưa chọn|chọn ít nhất/i],
      ['4 no basis', { clause: null, content: null }, async () => `${await error('suspend-basis-clause')}${await error('suspend-basis-content')}`, /bắt buộc|chưa nhập|nhập/i],
      ['5 day in the future', { date: '2026-12-12' }, () => error('suspend-decision-date'), /tương lai|sau hôm nay/i],
      ['6 day before receipt', { date: '2026-02-01' }, () => error('suspend-decision-date'), /trước ngày tiếp nhận/i],
    ];
    for (const [name, values, read, wanted] of turns) {
      await fillSuspend(page, values);
      await suspendSave(page);
      await page.waitForTimeout(1200);
      const open = (await tid(page, 'suspend-incident-dialog').count()) === 1 && (await tid(page, 'suspend-done').count()) === 0;
      const said = await read();
      s.check(`turn ${name}: dialog stays open with the error next to the cell`, open && wanted.test(said), [said, await textOf(tid(page, 'suspend-error'))]);
      if (values.number === undefined) s.check(`turn ${name}: the other cells keep their values`, (await tid(page, 'suspend-decision-number').inputValue()) === '146/QĐ-TĐC');
    }
    await tid(page, 'btn-suspend-x').click();
    s.check('VV-XM-1 still "Đang xác minh" and no entry of it', (await incidentStatus('VV-XM-1')) === 'DANG_XAC_MINH' && (await q.entriesOf('VV-XM-1')).length === 0);
  });

  await web('SDC-03-06', 'with the right to view the register: a link to the entry and a band on the incident', async (s) => {
    const page = await s.person('cb1');
    if (!(await suspended(s, page, 'VV-PC-1', '146/QĐ-TĐC'))) return;
    const [e] = await activeOf('VV-PC-1');
    s.check('the notice carries the register code and a link', (await textOf(tid(page, 'suspend-done'))).includes(e.code) && (await tid(page, 'suspend-entry-link').count()) === 1, await textOf(tid(page, 'suspend-done')));
    await tid(page, 'suspend-entry-link').click();
    await tid(page, 'stay-form').waitFor();
    s.check('the link opens the entry of VV-PC-1', page.url().includes(e.id) && (await body(page)).includes(e.code), page.url());
    await page.goto(incidentUrl('VV-PC-1'));
    const band = tid(page, 'register-link-banner');
    const there = await shows(band);
    s.check('the incident form has the band "Đang tạm đình chỉ, bản ghi sổ TDC-…" with that code', there && (await textOf(band)).includes(`Đang tạm đình chỉ, bản ghi sổ ${e.code}`), await textOf(band));
    if (!there) return;
    await band.click();
    await tid(page, 'stay-form').waitFor();
    s.check('the band opens the right entry', page.url().includes(e.id), page.url());
    await page.waitForTimeout(800);
    const back = page.locator('a[href*="/vu-viec/uat-inc-VV-PC-1"]');
    if (!s.check('the entry has a link back to VV-PC-1', await shows(back, 5000), await textOf(tid(page, 'stay-source-record')))) return;
    await back.first().click();
    s.check('the link opens the incident', await shows(tid(page, 'incident-current-status'), 30000) && page.url().includes('uat-inc-VV-PC-1'), page.url());
  });

  await web('SDC-03-07', 'without any right on the register: suspension works, no link and no band', async (s) => {
    const page = await s.person('kq');
    await openSuspend(page, 'VV-T10-1');
    await fillSuspend(page, { number: '12/QĐ-TĐC' });
    await suspendSave(page);
    s.check('kq opens the dialog and saves', await shows(tid(page, 'suspend-done')), await textOf(tid(page, 'suspend-incident-dialog')));
    const [e] = await activeOf('VV-T10-1');
    if (!s.check('an entry in force exists', !!e)) return;
    s.check('the notice carries the code but no link', (await textOf(tid(page, 'suspend-done'))).includes(e.code) && (await tid(page, 'suspend-entry-link').count()) === 0, await textOf(tid(page, 'suspend-done')));
    await page.goto(incidentUrl('VV-T10-1'));
    await tid(page, 'incident-current-status').waitFor();
    await page.waitForTimeout(1500);
    s.check('the incident form has no band to the register', (await tid(page, 'register-link-banner').count()) === 0);
    const qt = await s.person('qt');
    await goList(qt, '?stdc_don_vi=uat-t10');
    const found = await shows(rowOf(qt, e.id));
    s.check('qt sees the entry in force in the register', found);
    s.check('its custody unit is T10', e.assignedTeamId === 'uat-t10' && (await textOf(rowOf(qt, e.id))).includes('Tổ công tác Số 10'), await textOf(rowOf(qt, e.id)));
  });

  await web('SDC-03-08', 'an incident that already has an entry in force is refused and led to that entry', async (s) => {
    s.adapter('step 3 (filter by source record) read from the list API: the screen has no such filter');
    const page = await s.person('cb1');
    await page.goto(incidentUrl('VV-DO-1'));
    await tid(page, 'incident-current-status').waitFor();
    s.check('no "Tạm đình chỉ" button on a suspended incident', (await tid(page, 'btn-suspend-incident').count()) === 0);
    const inc = await q.incident('VV-DO-1');
    const old = await q.entry('R-DO-1');
    const res = await call('cb1', 'PATCH', `/incidents/${inc.id}/status`, {
      status: 'TAM_DINH_CHI', decisionNumber: '999/QĐ-TĐC', decisionDate: '2026-12-10', lyDoTamDinhChiVuViec: [REASON],
      legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS', legalBasisContent: 'chưa xác định được đối tượng',
    });
    s.check('the direct command is refused, naming the code of R-DO-1', res.status >= 400 && res.status < 500 && res.text.includes(old.code), `${res.status} ${res.text.slice(0, 300)}`);
    const answer = await call('cb1', 'GET', `/stay-register/entries?register=SUSPENSION&recordKind=INCIDENT&incidentId=${inc.id}`);
    s.check('the list of entries of VV-DO-1 answers', answer.status === 200, `${answer.status} ${answer.text.slice(0, 300)}`);
    const listed = L.rowsOf(answer.body);
    const active = listed.filter((e) => e.status === 'ACTIVE');
    s.check('one entry in force only, R-DO-1, number unchanged', active.length === 1 && active[0].id === old.id && (await q.entry('R-DO-1')).decisionNumber === old.decisionNumber, active.map((e) => e.code));
    s.check('the suspension count of the incident did not grow', (await q.incident('VV-DO-1')).soLanTamDinhChiVV === inc.soLanTamDinhChiVV);
  });

  await web('SDC-03-09', 'the incident changed meanwhile: "Hồ sơ đã thay đổi" and nothing written', async (s) => {
    s.adapter('the change of tt1 (step 2) was sent through the incident API');
    const page = await s.person('cb1');
    await openSuspend(page, 'VV-XM-1');
    await fillSuspend(page, { number: '150/QĐ-TĐC' });
    const inc = await q.incident('VV-XM-1');
    const other = await call('tt1', 'PUT', `/incidents/${inc.id}`, { ghiChuKhac: 'ghi chú của tt1' });
    s.check('tt1 saves a change', other.status === 200, `${other.status} ${other.text.slice(0, 200)}`);
    await suspendSave(page);
    const told = await shows(tid(page, 'suspend-error'));
    const message = await textOf(tid(page, 'suspend-error'));
    s.check('cb1 is told "Hồ sơ đã thay đổi" and to reload', told && message.includes('Hồ sơ đã thay đổi') && /tải lại/i.test(message), message);
    s.check('still "Đang xác minh", no entry, change of tt1 kept', (await incidentStatus('VV-XM-1')) === 'DANG_XAC_MINH' && (await q.entriesOf('VV-XM-1')).length === 0 && (await q.incident('VV-XM-1')).ghiChuKhac === 'ghi chú của tt1');
    await page.reload();
    await suspended(s, page, 'VV-XM-1', '150/QĐ-TĐC');
    s.check('after reloading: exactly one entry', (await q.entriesOf('VV-XM-1')).length === 1);
  });

  /** "Lần thứ N" as the entry screen says it. */
  const sequenceOnScreen = async (s, page, entry, n) => {
    await page.goto(`${LIST}/${entry.id}`);
    await tid(page, 'stay-form').waitFor();
    await page.waitForTimeout(800);
    const text = await body(page);
    s.check(`the entry screen says "Lần thứ ${n}"`, new RegExp(`Lần thứ\\s*:?\\s*${n}\\b`).test(text), `stored sequenceNo=${entry.sequenceNo}; on screen: ${/Lần thứ/.test(text) ? 'label present' : 'no "Lần thứ" at all'}`);
  };

  await web('SDC-03-20', 'second suspension of a restored incident: a new entry "Lần thứ 2", the old one untouched', async (s) => {
    s.adapter('precondition (first suspension and its restoration) set up through the old incident API; step 3 read from the database');
    const inc = await q.incident('VV-XM-1');
    const one = await call('cb1', 'PATCH', `/incidents/${inc.id}/status`, {
      status: 'TAM_DINH_CHI', decisionNumber: '145/QĐ-TĐC', decisionDate: '2026-12-09', lyDoTamDinhChiVuViec: [REASON],
      legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS', legalBasisContent: 'chưa xác định được đối tượng',
    });
    const two = await call('cb1', 'PATCH', `/incidents/${inc.id}/status`, { status: 'PHUC_HOI_NGUON_TIN', decisionNumber: '02/QĐ-PH', decisionDate: '2026-12-10' });
    const first = (await q.entriesOf('VV-XM-1'))[0];
    if (one.status !== 200 || two.status !== 200 || first?.status !== 'RESTORED') {
      return s.notRun('the precondition', `suspend answered ${one.status}, restore ${two.status} ${two.text.slice(0, 200)}, entry ${first?.status}`);
    }
    const page = await s.person('cb1');
    await openSuspend(page, 'VV-XM-1');
    await fillSuspend(page, { number: '201/QĐ-TĐC', date: '2026-12-11' });
    await suspendSave(page);
    s.check('the second suspension saves', await shows(tid(page, 'suspend-done')), await textOf(tid(page, 'suspend-incident-dialog')));
    const all = await q.entriesOf('VV-XM-1');
    const old = all.find((e) => e.id === first.id);
    const next = all.find((e) => e.id !== first.id);
    s.check('two entries: old "Đã phục hồi" turn 1, new "Đang hiệu lực" turn 2, another code', all.length === 2 && old?.status === 'RESTORED' && old.sequenceNo === 1 && next?.status === 'ACTIVE' && next.sequenceNo === 2 && next.code !== old.code, all.map((e) => [e.code, e.status, e.sequenceNo]));
    s.check('every cell of the old entry is as copied', JSON.stringify(old) === JSON.stringify(first), [first, old]);
    const after = await q.incident('VV-XM-1');
    s.check('suspension count 2; number and day of the second suspension on the incident', after.soLanTamDinhChiVV === 2 && after.soQuyetDinhTamDinhChiVV === '201/QĐ-TĐC', [after.soLanTamDinhChiVV, after.soQuyetDinhTamDinhChiVV]);
    if (next) await sequenceOnScreen(s, page, next, 2);
  });

  await web('SDC-03-21', '"Lần thứ" is the larger of the record count and the entries there are, plus one', async (s) => {
    const page = await s.person('cb1');
    if (!(await suspended(s, page, 'VV-3-LAN', '77/QĐ-TĐC'))) return;
    const [e] = await activeOf('VV-3-LAN');
    s.check('the new entry is turn 4', e?.sequenceNo === 4, e?.sequenceNo);
    s.check('the suspension count of the incident is 4', (await q.incident('VV-3-LAN')).soLanTamDinhChiVV === 4, (await q.incident('VV-3-LAN')).soLanTamDinhChiVV);
    if (e) await sequenceOnScreen(s, page, e, 4);
  });

  // ── folder 04: restoring from the register ──────────────────────────────────────────────────────────────────
  /** The two status rows a restoration adds, one millisecond apart. */
  const restorePair = async (code, skip) => (await q.history(code)).slice(skip);

  await web('SDC-04-02', 'restoring an incident whose status before was "Đã phân công"', async (s) => {
    s.adapter('the status history (step 3) read from the database');
    const before = (await q.history('VV-DO-2')).length;
    const page = await s.person('cb1');
    await openRestore(page, 'R-DO-2');
    const sentence = await textOf(tid(page, 'restore-target-sentence'));
    s.check('the dialog says it goes back to "Đã phân công"', sentence.includes('Đã phân công'), sentence);
    await fillRestore(page, { number: '13/QĐ-PH', date: '2026-12-10', basis: 'đã có kết quả giám định' });
    await tid(page, 'restore-result-trigger').click();
    await page.locator('[data-testid^="restore-result-option-"]').first().click();
    await confirmRestore(page);
    s.check('restored', await shows(tid(page, 'restore-done')), await textOf(tid(page, 'restore-dialog')));
    const inc = await q.incident('VV-DO-2');
    s.check('VV-DO-2 is "Đã phân công", investigator still cb1', inc.status === 'DA_PHAN_CONG' && inc.investigatorId === L.userId('cb1'), [inc.status, inc.investigatorId]);
    const pair = await restorePair('VV-DO-2', before);
    s.check('two rows 1 ms apart: to "Phục hồi nguồn tin", then to "Đã phân công"', pair.length === 2 && pair[0].to === 'PHUC_HOI_NGUON_TIN' && pair[1].to === 'DA_PHAN_CONG' && Number(pair[1].ms) - Number(pair[0].ms) === 1, pair);
    s.check('R-DO-2 is "Đã phục hồi"', (await q.entry('R-DO-2')).status === 'RESTORED');
  });

  await web('SDC-04-03', 'status before "Quá hạn" or "Phục hồi nguồn tin": to assigned with an investigator, verifying without', async (s) => {
    const cases = [
      ['R-A', 'QUA_HAN', 'cb1', 'Đã phân công', 'DA_PHAN_CONG', '14/QĐ-PH'],
      ['R-B', 'QUA_HAN', null, 'Đang xác minh', 'DANG_XAC_MINH', '15/QĐ-PH'],
      ['R-C', 'PHUC_HOI_NGUON_TIN', 'cb1', 'Đã phân công', 'DA_PHAN_CONG', '16/QĐ-PH'],
      ['R-D', 'PHUC_HOI_NGUON_TIN', null, 'Đang xác minh', 'DANG_XAC_MINH', '17/QĐ-PH'],
    ];
    for (const [label, previous, officer] of cases) await sample.linked(pg, label, { previous, officer, D: '2030-01-01' }, { history: previous });
    const page = await s.person('tt1');
    for (const [label, , , words, status, number] of cases) {
      await openRestore(page, label);
      const sentence = await textOf(tid(page, 'restore-target-sentence'));
      s.check(`${label}: the dialog names "${words}" before confirming`, sentence.includes(words), sentence);
      await fillRestore(page, { number, date: '2026-12-10', basis: 'căn cứ phục hồi' });
      await confirmRestore(page);
      s.check(`${label}: restored`, await shows(tid(page, 'restore-done')), await textOf(tid(page, 'restore-dialog')));
      s.check(`${label}: the incident is "${words}"`, (await incidentStatus(`VV-${label}`)) === status, await incidentStatus(`VV-${label}`));
    }
  });

  await web('SDC-04-04', 'after restoration: deadline = decision day + 30 days, and the restoration cells are written', async (s) => {
    s.adapter('the restoration cells of the incident read from the database where the form does not show them');
    for (const label of ['R-X', 'R-Y']) await sample.linked(pg, label, { D: '2030-01-01' }, { history: 'DANG_XAC_MINH' });
    const plan = [
      ['R-X', '18/QĐ-PH', '2026-11-15', '2026-12-15', 0],
      ['R-Y', '19/QĐ-PH', '2026-12-05', '2027-01-04', 1],
    ];
    const page = await s.person('cb1');
    const results = {};
    const restoredRow = async (toDate) => {
      const res = await x.client.call(x.tk.qt, 'GET', '/reports/tdac/vu-viec?fromDate=2026-01-01&toDate=' + toDate);
      return { status: res.status, total: (res.body?.rows ?? L.data(res)?.rows ?? []).find((r) => r.rowKey === '3')?.total };
    };
    const restoredBefore = await restoredRow('2026-12-11');
    for (const [label, number, date, , index] of plan) {
      await openRestore(page, label);
      await fillRestore(page, { number, date, basis: 'căn cứ phục hồi' });
      await tid(page, 'restore-result-trigger').click();
      const option = page.locator('[data-testid^="restore-result-option-"]').nth(index);
      results[label] = (await option.getAttribute('data-testid')).replace('restore-result-option-', '');
      await option.click();
      await confirmRestore(page);
      s.check(`${label}: restored`, await shows(tid(page, 'restore-done')), await textOf(tid(page, 'restore-dialog')));
    }
    for (const [label, number, date, deadline] of plan) {
      await page.goto(incidentUrl(`VV-${label}`));
      await tid(page, 'incident-current-status').waitFor();
      await page.waitForTimeout(1000);
      const onForm = await tid(page, 'field-deadline').inputValue();
      s.check(`${label}: the form shows the deadline ${deadline}`, onForm.startsWith(deadline), onForm);
      const row = await q.one(`SELECT "soQuyetDinhPhucHoiVV" AS number, to_char("ngayPhucHoiVV",'YYYY-MM-DD') AS day, "ketQuaPhucHoiVuViec"::text AS result, to_char("deadline" + interval '7 hours','YYYY-MM-DD') AS deadline FROM "incidents" WHERE "code" = $1`, [`VV-${label}`]);
      s.check(`${label}: number, day and result of the restoration, and the deadline, as entered`, row.number === number && row.day === date && row.result === results[label] && row.deadline === deadline, row);
    }
    await page.goto(`${WEB}/reports/tdac`);
    await page.getByRole('button', { name: 'Vụ việc TĐC' }).click();
    await page.locator('input[type="date"]').first().fill('2026-01-01');
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await page.waitForTimeout(4000);
    const report = await body(page);
    s.check('the suspension report (incidents) shows its rows', /Hàng 3 — Số vụ phục hồi/.test(report), report.slice(0, 300));
    // The screen holds counts per team only: it has no line per incident, so the decision numbers cannot be read there.
    const restoredAfter = await restoredRow('2026-12-10');
    s.check('the report counts the two restorations (row 3 grows by 2)', restoredAfter.status === 200 && restoredAfter.total === restoredBefore.total + 2, [restoredBefore, restoredAfter]);
  });

  await web('SDC-04-06', 'the restore dialog blocks missing cells and impossible days next to the cell', async (s) => {
    for (const label of ['R-V1', 'R-V2']) await sample.linked(pg, label, { D: '2030-01-01' }, { history: 'DANG_XAC_MINH' });
    const page = await s.person('cb1');
    await openRestore(page, 'R-V1');
    const full = { number: '20/QĐ-PH', date: '2026-12-10', basis: 'căn cứ phục hồi' };
    const turns = [
      ['1 no number', { number: '' }, 'restore-decision-number', /bắt buộc|chưa|nhập/i],
      ['2 no day', { date: '' }, 'restore-decision-date', /bắt buộc|chưa|nhập|chọn/i],
      ['3 no basis', { basis: '' }, 'restore-basis', /bắt buộc|chưa|nhập/i],
      ['4 day before the suspension', { date: '2026-03-02' }, 'restore-decision-date', /trước.*03\/03\/2026/i],
      ['5 day after today', { date: '2026-12-12' }, 'restore-decision-date', /sau hôm nay|tương lai/i],
    ];
    for (const [name, over, cell, wanted] of turns) {
      await fillRestore(page, { ...full, ...over });
      await confirmRestore(page);
      await page.waitForTimeout(800);
      const said = await textOf(tid(page, `${cell}-error`));
      s.check(`turn ${name}: error next to the cell, dialog stays`, wanted.test(said) && (await tid(page, 'restore-done').count()) === 0, said);
      if (!('number' in over)) s.check(`turn ${name}: the other cells keep their values`, (await tid(page, 'restore-decision-number').inputValue()) === full.number);
    }
    s.check('after turns 1 to 5: entry in force, incident suspended', (await q.entry('R-V1')).status === 'ACTIVE' && (await incidentStatus('VV-R-V1')) === 'TAM_DINH_CHI');
    await fillRestore(page, { ...full, date: '2026-03-03' });
    await confirmRestore(page);
    s.check('turn 6 (day of the suspension decision) is accepted', (await shows(tid(page, 'restore-done'))) && (await q.entry('R-V1')).status === 'RESTORED');
    await openRestore(page, 'R-V2');
    await fillRestore(page, { ...full, date: '2026-12-11' });
    await confirmRestore(page);
    s.check('turn 7 (today) is accepted', (await shows(tid(page, 'restore-done'))) && (await q.entry('R-V2')).status === 'RESTORED');
  });

  await web('SDC-04-07', 'two people restore one entry: one succeeds, the other is told the entry changed', async (s) => {
    await sample.linked(pg, 'R-2N', { D: '2030-01-01' }, { history: 'DANG_XAC_MINH' });
    const before = (await q.history('VV-R-2N')).length;
    const a = await s.person('cb1');
    const b = await s.person('tt1');
    await openRestore(a, 'R-2N');
    await openRestore(b, 'R-2N');
    await fillRestore(a, { number: '21/QĐ-PH', date: '2026-12-10', basis: 'căn cứ của cb1' });
    await fillRestore(b, { number: '22/QĐ-PH', date: '2026-12-10', basis: 'căn cứ của tt1' });
    await confirmRestore(a);
    s.check('cb1 succeeds', await shows(tid(a, 'restore-done')));
    const answer = b.waitForResponse((r) => r.url().includes('/restore') && r.request().method() === 'POST').then((r) => r.status(), () => 0);
    await confirmRestore(b);
    s.check('the server answers tt1 with 409', (await answer) === 409, await answer);
    const told = await shows(tid(b, 'restore-error'));
    const message = await textOf(tid(b, 'restore-error'));
    s.check('tt1 is told "Bản ghi đã thay đổi" and offered to reload', told && message.includes('Bản ghi đã thay đổi') && (await tid(b, 'btn-restore-reload').count()) === 1, message);
    const entry = await q.entry('R-2N');
    s.check('the entry holds "21/QĐ-PH" and the history has one pair of rows', entry.restoreDecisionNumber === '21/QĐ-PH' && (await q.history('VV-R-2N')).length === before + 2, [entry.restoreDecisionNumber, (await q.history('VV-R-2N')).length - before]);
  });

  // ── folder 07: delete, units ────────────────────────────────────────────────────────────────────────────────
  await web('SDC-07-11', 'an entry linked to a record or restored cannot be deleted', async (s) => {
    s.adapter('the direct delete answers an error code only (STAY_DELETE_NOT_ACTIVE); the invitation to archive is the wording the screens give that code, read from the locale file');
    const page = await s.person('tt1');
    const before = [await q.entry('R-DO-1'), await q.entry('R-PH-CU')];
    for (const label of ['R-DO-1', 'R-PH-CU']) {
      await page.goto(entryUrl(label));
      await tid(page, 'stay-form').waitFor();
      await page.waitForTimeout(1000);
      s.check(`${label}: no Delete button`, (await tid(page, 'stay-delete').count()) === 0);
      await page.keyboard.press('F3');
      await page.waitForTimeout(700);
      s.check(`${label}: F3 does nothing`, (await tid(page, 'stay-delete-confirm').count()) === 0);
    }
    const del = async (e) => call('tt1', 'DELETE', `/stay-register/entries/${e.id}?expectedUpdatedAt=${encodeURIComponent(e.updatedAt.toISOString())}`);
    const one = await del(before[0]);
    const two = await del(before[1]);
    s.check('deleting R-DO-1 is refused: linked to its record', one.status >= 400 && one.status < 500 && !/STAY_ENTRY_CHANGED/.test(one.text) && /gắn|LINKED/i.test(one.text), `${one.status} ${one.text.slice(0, 300)}`);
    s.check('deleting R-PH-CU is refused, inviting to archive', two.status >= 400 && two.status < 500 && !/STAY_ENTRY_CHANGED/.test(two.text) && /STAY_DELETE_NOT_ACTIVE/.test(two.text) && /STAY_DELETE_NOT_ACTIVE: '[^']*lưu trữ/.test(fs.readFileSync(path.join(L.ROOT, 'frontend/src/locales/stayRegister.vi.ts'), 'utf8')), `${two.status} ${two.text.slice(0, 300)}`);
    s.check('both entries still there', !!(await q.entry('R-DO-1')) && !!(await q.entry('R-PH-CU')));
  });

  await web('SDC-07-19', 'moving the custody unit outside the write scope is refused', async (s) => {
    const page = await s.person('cb1');
    await page.goto(entryUrl('R-TAY-1', true));
    await tid(page, 'stay-note').waitFor();
    await page.waitForTimeout(1000);
    await tid(page, 'stay-assignedTeamId-trigger').click();
    await tid(page, 'stay-assignedTeamId-search').fill('so 2');
    await page.waitForTimeout(800);
    s.check('the unit box does not offer T2', (await tid(page, 'stay-assignedTeamId-option-uat-t2').count()) === 0);
    await tid(page, 'stay-assignedTeamId-search').fill('');
    await tid(page, 'stay-assignedTeamId-option-uat-t1n').click();
    await page.keyboard.press('F2');
    s.check('moving to T1N saves', (await saved(page)) && (await q.entry('R-TAY-1')).assignedTeamId === 'uat-t1n', (await q.entry('R-TAY-1')).assignedTeamId);
    s.check('the list shows the unit T1N', (await textOf(rowOf(page, 'uat-e-R-TAY-1'))).includes('Nhóm 1 thuộc Tổ công tác Số 1'), await textOf(rowOf(page, 'uat-e-R-TAY-1')));
    const e = await q.entry('R-TAY-1');
    const res = await call('cb1', 'PATCH', `/stay-register/entries/${e.id}`, { expectedUpdatedAt: e.updatedAt.toISOString(), assignedTeamId: 'uat-t2' });
    const words = res.body?.error?.message ?? res.body?.message;
    s.check('the direct move to T2 is refused in words; unit still T1N', res.status >= 400 && res.status < 500 && !/STAY_ENTRY_CHANGED/.test(res.text) && !!words && (await q.entry('R-TAY-1')).assignedTeamId === 'uat-t1n', `${res.status} ${res.text.slice(0, 300)}`);
  });

  await web('SDC-07-21', 'merging a team moves its register entries; undoing brings them back', async (s) => {
    s.adapter('the merge and its undo (team management) were sent through the team API');
    const labels = ['R-T1N', 'R-T1N-2', 'R-T1N-3', 'R-T1N-4', 'R-T1N-5'];
    const ld = await s.person('ld');
    const count = async (team) => {
      await goList(ld, `?stdc_don_vi=${team}`);
      return rows(ld).count();
    };
    const [n1, n2] = [await count('uat-t1n'), await count('uat-t2')];
    s.check('before: five entries under T1N', n1 === 5, n1);
    const merge = await x.client.call(x.tk.qt, 'POST', '/teams/uat-t1n/merge', { targetTeamId: 'uat-t2' });
    if (!s.check('qt merges T1N into T2', merge.status === 200, `${merge.status} ${merge.text.slice(0, 300)}`)) return;
    await x.settle();
    const teamOfAll = async () => Promise.all(labels.map(async (l) => (await q.entry(l)).assignedTeamId));
    s.check('the five entries of T1N are now of T2', (await teamOfAll()).every((t) => t === 'uat-t2'), await teamOfAll());
    s.check('T2 grew by exactly 5', (await count('uat-t2')) === n2 + 5, [n2, await rows(ld).count()]);
    await ld.goto(entryUrl('R-T1N'));
    s.check('ld opens R-T1N', await shows(tid(ld, 'stay-form')));
    const tt2 = await s.person('tt2');
    await goList(tt2, '?stdc_don_vi=uat-t2');
    s.check('tt2 sees R-T1N in the list', await shows(rowOf(tt2, 'uat-e-R-T1N'), 4000));
    const merges = L.rowsOf((await x.client.call(x.tk.qt, 'GET', '/teams/merges')).body);
    const operation = L.data(merge)?.operationId ?? L.data(merge)?.id ?? merges[0]?.id;
    const undo = await x.client.call(x.tk.qt, 'POST', `/teams/merges/${operation}/undo`, {});
    if (!s.check('qt undoes the merge', undo.status === 200 || undo.status === 201, `${undo.status} ${undo.text.slice(0, 300)}`)) return;
    await x.settle();
    s.check('the five entries are back under T1N', (await teamOfAll()).every((t) => t === 'uat-t1n'), await teamOfAll());
    s.check('counts of T1N and T2 as at the start', (await count('uat-t1n')) === n1 && (await count('uat-t2')) === n2);
    await goList(tt2, '?stdc_don_vi=uat-t2');
    s.check('tt2 no longer sees R-T1N', (await rowOf(tt2, 'uat-e-R-T1N').count()) === 0);
  });

  // ── folder 08: permissions and switch ───────────────────────────────────────────────────────────────────────
  await web('SDC-08-09', 'the four view reaches: own only, the team, the team tree, everything', async (s) => {
    s.adapter('the reach of the template was changed through the permission API (with the view reach, no other permission of the register may stay wider: the system refuses); ht was given read of every incident and case (BR-18) through a second team; the list read page by page through the API the screen uses');
    await pg.query(`DELETE FROM "user_teams" WHERE "userId" = $1 AND "teamId" <> 'uat-t1'`, [L.userId('ht')]);
    // Precondition BR-18: an entry is read only with its source record, so ht reads every incident and case through a
    // second team that grants those two rights and nothing of the register.
    const qtCall = (method, url, payload) => x.client.call(x.tk.qt, method, url, payload);
    await pg.query(`INSERT INTO "teams" (id, name, code, "updatedAt") VALUES ('uat-ty','Tổ đọc hồ sơ','uat-ty',now()) ON CONFLICT (id) DO NOTHING`);
    const templatesNow = async () => L.rowsOf((await qtCall('GET', '/authz/templates')).body);
    if (!(await templatesNow()).some((t) => t.code === 'UAT_DOC_HO_SO')) {
      const made = await qtCall('POST', '/authz/templates', { name: 'UAT: đọc mọi hồ sơ', code: 'UAT_DOC_HO_SO', entries: { 'read:Incident': 'ALL', 'read:Case': 'ALL' }, reason: 'UAT điều kiện BR-18' });
      if (made.status >= 300) return s.notRun('ht reads every source record', `creating the template answered ${made.status} ${made.text.slice(0, 300)}`);
    }
    const reader = L.rowsOf((await qtCall('GET', '/authz/teams')).body).find((t) => (t.teamId ?? t.id) === 'uat-ty');
    if (reader?.mode !== 'EXPLICIT') {
      const set = await qtCall('PUT', '/authz/teams/uat-ty', { mode: 'EXPLICIT', memberTemplateId: (await templatesNow()).find((t) => t.code === 'UAT_DOC_HO_SO')?.id, overrides: [], expectedRevision: reader?.revision ?? 0, reason: 'UAT điều kiện BR-18' });
      if (set.status !== 200) return s.notRun('ht reads every source record', `configuring the reading team answered ${set.status} ${L.short(set.body)}`);
    }
    await pg.query(`INSERT INTO "user_teams" ("userId","teamId","isLeader") VALUES ($1,'uat-ty',false)`, [L.userId('ht')]);
    const statuses = (await q.many(`SELECT unnest(enum_range(NULL::"StayEntryStatus"))::text AS v`)).map((r) => r.v);
    const template = L.rowsOf((await x.client.call(x.tk.qt, 'GET', '/authz/templates')).body).find((t) => t.code === 'STARTER_STAY_OFFICER');
    const read = async () => L.data(await x.client.call(x.tk.qt, 'GET', `/authz/templates/${template.id}`));
    const asRecord = (entries) => (Array.isArray(entries) ? Object.fromEntries(entries.map((e) => [e.permission ?? `${e.action}:${e.subject}`, e.reach ?? e.depth])) : { ...entries });
    const original = asRecord((await read()).entries);
    const setReach = async (reach) => {
      const now = await read();
      const ORDER = ['OWN', 'TEAM', 'TEAM_TREE', 'ALL'];
      const narrower = (v) => (ORDER.indexOf(v) > ORDER.indexOf(reach) ? reach : v);
      const entries = Object.fromEntries(Object.entries(original).map(([k, v]) => [k, k.endsWith(':SuspensionEntry') ? narrower(v) : v]));
      entries['read:SuspensionEntry'] = reach;
      return x.client.call(x.tk.qt, 'PATCH', `/authz/templates/${template.id}`, { entries, expectedRevision: now.revision, reason: 'UAT bốn mức phạm vi' });
    };
    const listed = async () => {
      const found = new Map();
      let total = 0;
      for (const kind of ['INCIDENT', 'CASE']) {
        for (let page = 1; page < 30; page += 1) {
          const res = await call('ht', 'GET', `/stay-register/entries?register=SUSPENSION&recordKind=${kind}&page=${page}&${statuses.map((v) => `status=${v}`).join('&')}`);
          if (res.status !== 200) throw new Error(`the list answered ${res.status} ${res.text.slice(0, 200)}`);
          const items = L.rowsOf(res.body);
          if (page === 1) total += L.data(res)?.total ?? res.body?.total ?? 0;
          for (const e of items) found.set(e.id, e);
          if (!items.length) break;
        }
      }
      return { found, total };
    };
    // Entries of restricted cases are another rule (who may read the case): left out of the comparison.
    const all = await q.many(`SELECT e."id", e."assignedTeamId" AS team, e."custodyOfficerId" AS officer FROM "stay_entries" e LEFT JOIN "cases" c ON c."id" = e."caseId" WHERE e."register"::text = 'SUSPENSION' AND e."archivedAt" IS NULL AND coalesce(c."sensitivity"::text,'NORMAL') = 'NORMAL'`);
    const levels = [
      ['Chỉ của mình', 'OWN', (e) => e.officer === L.userId('ht')],
      ['Đúng tổ', 'TEAM', (e) => e.team === 'uat-t1'],
      ['Cả tổ', 'TEAM_TREE', (e) => e.team === 'uat-t1' || e.team === 'uat-t1n'],
      ['Toàn bộ', 'ALL', () => true],
    ];
    const cellsOfReach = (node, out = []) => {
      if (Array.isArray(node)) node.forEach((n) => cellsOfReach(n, out));
      else if (node && typeof node === 'object') {
        if (node['read:SuspensionEntry']) out.push(node['read:SuspensionEntry']);
        if (node.permission === 'read:SuspensionEntry' || (node.action === 'read' && node.subject === 'SuspensionEntry')) out.push(node);
        Object.values(node).forEach((n) => cellsOfReach(n, out));
      }
      return out;
    };
    try {
      for (const [words, reach, inScope] of levels) {
        const set = await setReach(reach);
        if (set.status !== 200) {
          s.notRun(`${words}`, `changing the template answered ${set.status} ${set.text.slice(0, 250)}`);
          continue;
        }
        await x.settle();
        const { found, total } = await listed();
        const want = new Set(all.filter(inScope).map((e) => e.id));
        const comparable = new Set(all.map((e) => e.id));
        const missing = [...want].filter((id) => !found.has(id));
        const extra = [...found.keys()].filter((id) => comparable.has(id) && !want.has(id));
        s.check(`${words}: exactly the entries of the scope are listed`, !missing.length && !extra.length, { missing: missing.slice(0, 6), extra: extra.slice(0, 6), listed: found.size, expected: want.size });
        s.check(`${words}: the total equals the number of entries listed`, total === found.size, [total, found.size]);
        const effective = await x.client.call(x.tk.qt, 'GET', `/authz/effective/${L.userId('ht')}`);
        const cells = cellsOfReach(effective.body);
        if (!cells.length) s.notRun(`${words}: the permission lookup names the reach`, `no read:SuspensionEntry found in the answer (${effective.status})`);
        else s.check(`${words}: the permission lookup names the reach ${reach}`, JSON.stringify(cells).includes(`"${reach}"`), JSON.stringify(cells).slice(0, 300));
      }
    } finally {
      const now = await read();
      await x.client.call(x.tk.qt, 'PATCH', `/authz/templates/${template.id}`, { entries: original, expectedRevision: now.revision, reason: 'UAT trả lại mẫu' });
    }
  });

  await web('SDC-08-14', 'the switch off: no menu and no route, but suspending an incident still makes the entry', async (s) => {
    s.adapter('the switch was turned off and on in the database, not on the administration screen');
    const flag = async (on) => {
      await pg.query(`UPDATE "feature_flags" SET "enabled" = $1 WHERE "key" = 'stay-register'`, [on]);
      await x.settle();
    };
    try {
      await flag(false);
      const page = await s.person('cb1');
      const off = await menu(page);
      s.check('off: cb1 sees no group of the registers', !off.hasGroup, off);
      await page.goto(LIST);
      await page.waitForTimeout(2500);
      const text = await body(page);
      s.check('off: the address says so in Vietnamese with a way to the main page', (await rows(page).count()) === 0 && (await page.locator('a[href="/dashboard"]').count()) > 0 && (await tid(page, 'stay-list-table').count()) === 0, text.slice(-300));
      const direct = await call('cb1', 'GET', '/stay-register/entries?register=SUSPENSION');
      s.check('off: the direct list command is refused', direct.status >= 400 && direct.status < 500, direct.status);
      await openSuspend(page, 'VV-PC-1');
      await fillSuspend(page, { number: '160/QĐ-TĐC' });
      await suspendSave(page);
      s.check('off: the dialog saves and the incident is suspended', (await shows(tid(page, 'suspend-done'))) && (await incidentStatus('VV-PC-1')) === 'TAM_DINH_CHI', await textOf(tid(page, 'suspend-incident-dialog')));
      const [e] = await activeOf('VV-PC-1');
      s.check('off: the notice has the register code and no link', !!e && (await textOf(tid(page, 'suspend-done'))).includes(e.code) && (await tid(page, 'suspend-entry-link').count()) === 0, await textOf(tid(page, 'suspend-done')));
      await page.goto(incidentUrl('VV-PC-1'));
      await tid(page, 'incident-current-status').waitFor();
      await page.waitForTimeout(1500);
      s.check('off: the incident form has no band', (await tid(page, 'register-link-banner').count()) === 0);
      await flag(true);
      const again = await s.person('cb1');
      await goList(again, '?stdc_qd_tu=2026-12-10');
      const entries = await q.entriesOf('VV-PC-1');
      s.check('on again: exactly one entry in force, "160/QĐ-TĐC", status before "Đã phân công"', entries.length === 1 && entries[0].status === 'ACTIVE' && entries[0].decisionNumber === '160/QĐ-TĐC' && entries[0].previousStatus === 'DA_PHAN_CONG', entries.map((r) => [r.status, r.decisionNumber, r.previousStatus]));
      s.check('on again: the register lists it', !!entries[0] && (await shows(rowOf(again, entries[0].id), 4000)));
      await again.goto(incidentUrl('VV-PC-1'));
      s.check('on again: the incident form has the band', await shows(tid(again, 'register-link-banner')));
    } finally {
      await flag(true);
    }
  });

  // ── partial scenarios: the steps that exist in milestone 1 run; the others are NOT RUN and name their task ────
  const allStatuses = async () => (await q.many(`SELECT unnest(enum_range(NULL::"StayEntryStatus"))::text AS v`)).map((r) => `stdc_status=${r.v}`).join('&');
  const notices = async (page) => textOf(tid(page, 'stay-list-notice'));

  await web('SDC-01-01', 'the menu group of the two registers sits right under "Vụ án" and opens them', async (s) => {
    const page = await s.person('cb1');
    const state = await menu(page);
    const lines = (await page.locator('nav, aside').first().innerText()).split('\n').map((t) => t.trim()).filter(Boolean);
    const at = lines.findIndex((t) => t.toLowerCase() === GROUP.toLowerCase());
    s.check('the group "Tạm đình chỉ – Đình chỉ" has exactly the two items', state.hasGroup && state.suspension === 1 && state.discontinuation === 1, state);
    const above = lines.slice(Math.max(0, at - 6), at);
    s.check('the group sits right under the "Vụ án" entry of the menu', at > 0 && /vụ án/i.test(lines[at - 1]), above);
    const side = page.locator('nav, aside').first();
    await side.getByText('Sổ tạm đình chỉ', { exact: true }).click();
    await tid(page, 'stay-list-table').waitFor();
    const titled = (name) => shows(page.getByRole('heading', { name, exact: true }));
    s.check('"Sổ tạm đình chỉ" opens its list with the same title', /\/so-tam-dinh-chi/.test(page.url()) && (await titled('Sổ tạm đình chỉ')), [page.url(), (await body(page)).slice(-200)]);
    await side.getByText('Sổ đình chỉ', { exact: true }).click();
    await page.waitForTimeout(1500);
    s.check('"Sổ đình chỉ" opens the address of its register with the same title', /\/so-dinh-chi/.test(page.url()) && (await titled('Sổ đình chỉ')), [page.url(), (await body(page)).slice(-200)]);
    await page.goBack();
    await page.waitForTimeout(1500);
    s.check('back returns to the suspension list without an error', /\/so-tam-dinh-chi/.test(page.url()) && (await shows(tid(page, 'stay-list-table'))), page.url());
    s.notRun('the list of the discontinuation register', 'a title page until Task 84');
  });

  await web('SDC-02-01', 'the three modes of the form carry the titles of the register', async (s) => {
    const page = await s.person('tt1');
    const title = async (words) => page.getByRole('heading', { name: words, exact: true }).first().waitFor({ timeout: 8000 }).then(() => true, () => false);
    const barButtons = async (id) => (await tid(page, id).locator('button').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').replace(/(Ctrl|Alt|Shift)\+?\S*|\bF\d\b|\bEsc\b/g, '').trim()).filter((t) => t && !/quay lại|về danh sách/i.test(t)).sort();
    const sameBars = async (mode) => {
      const [top, bottom] = [await barButtons('form-action-bar'), await barButtons('form-action-bar-bottom')];
      s.check(`${mode}: the bar above and the bar below hold the same buttons`, top.length > 0 && JSON.stringify(top) === JSON.stringify(bottom), { top, bottom });
    };
    await goList(page);
    await tid(page, 'stay-create').click();
    await tid(page, 'stay-form').waitFor();
    s.check('create: "Thêm mới bản ghi sổ tạm đình chỉ"', await title('Thêm mới bản ghi sổ tạm đình chỉ'), (await body(page)).slice(0, 200));
    await sameBars('create');
    await page.goto(entryUrl('R-TAY-1'));
    await tid(page, 'stay-form').waitFor();
    await page.waitForTimeout(1000);
    s.check('view: "Chi tiết bản ghi sổ tạm đình chỉ"', await title('Chi tiết bản ghi sổ tạm đình chỉ'));
    s.check('view: the band "Đang xem, bấm Sửa để thay đổi"', (await body(page)).includes('Đang xem, bấm Sửa để thay đổi'));
    const editableCells = () => page.locator('[data-testid="stay-form"] input:not([readonly]):not([disabled]):not([type="hidden"]), [data-testid="stay-form"] textarea:not([readonly]):not([disabled])').count();
    s.check('view: no cell can be typed in', (await editableCells()) === 0, await editableCells());
    await sameBars('view');
    await tid(page, 'stay-edit').click();
    s.check('edit: "Cập nhật bản ghi sổ tạm đình chỉ"', await title('Cập nhật bản ghi sổ tạm đình chỉ'));
    await page.waitForTimeout(800);
    s.check('edit: the cells open', (await editableCells()) > 0);
    await sameBars('edit');
    s.check('a way back to the list exists', (await page.getByRole('button', { name: /quay lại|về danh sách|huỷ|hủy/i }).count()) > 0);
    s.notRun('the same three modes on the discontinuation register with R-DC-1', 'its list and form come with Task 84 and 85');
  });

  await web('SDC-02-08', 'saving a hand-typed entry: a code by the year of the decision, back on the list, the row highlighted', async (s) => {
    s.adapter('source, status and turn of the new entry read from the database');
    const page = await s.person('cb1');
    await goList(page);
    await page.keyboard.press('Alt+n');
    await tid(page, 'stay-form').waitFor();
    await page.waitForTimeout(800);
    const one = valid('311/QĐ', '2026-09-14', { content: 'Cướp giật dây chuyền trên đường Lê Lợi' });
    await fillEntry(page, one);
    await page.keyboard.press('F2');
    s.check('saved and back on the list', await saved(page), (await body(page)).slice(0, 300));
    const row = await q.one(`SELECT "id","code","source"::text AS source,"status"::text AS status,"sequenceNo" FROM "stay_entries" WHERE "decisionNumber" = '311/QĐ'`);
    const notice = await notices(page);
    s.check('the notice says "Đã lưu bản ghi TDC-2026-NNNNN"', !!row && /^TDC-2026-\d{5}$/.test(row.code) && notice.includes(`Đã lưu bản ghi ${row.code}`), [notice, row?.code]);
    const line = rowOf(page, row?.id);
    s.check('the new row is in the list', await shows(line, 5000));
    s.check('and highlighted', /bg-amber-50/.test((await line.count()) ? await line.getAttribute('class') : ''));
    s.check('source "Nhập tay", in force, turn 1', row?.source === 'MANUAL' && row.status === 'ACTIVE' && row.sequenceNo === 1, row);
    await page.goto(`${LIST}/${row.id}`);
    await tid(page, 'stay-form').waitFor();
    await page.waitForTimeout(800);
    s.check('the opened entry says "Lần thứ 1"', /Lần thứ\s*:?\s*1\b/.test(await body(page)));
    await openNew(page);
    await fillEntry(page, { ...one, number: '47', date: '2000-01-11' });
    await page.keyboard.press('F2');
    s.check('record 2 is saved', await saved(page), (await body(page)).slice(0, 300));
    const two = await q.one(`SELECT "code" FROM "stay_entries" WHERE "decisionNumber" = '47'`);
    s.check('its code is TDC-2000-NNNNN and differs from the first', /^TDC-2000-\d{5}$/.test(two?.code ?? '') && two.code !== row?.code, [row?.code, two?.code]);
    s.notRun('the cards "Đang hiệu lực" and "Chưa gắn hồ sơ gốc" each grow by 1', 'the count cards come with Task 53');
  });

  await web('SDC-02-12', 'the hand-typed form has no cell for the source record', async (s) => {
    const page = await s.person('cb1');
    await openNew(page);
    await pick(page, 'stay-recordKind', 'INCIDENT');
    const cells = await page.locator('[data-testid^="stay-field-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').replace('stay-field-', '')));
    const labels = await textOf(tid(page, 'stay-form'));
    s.check('no cell chooses a source record', !cells.some((c) => /incidentId|caseId|hoSo|record$/i.test(c)) && !/hồ sơ gốc/i.test(labels), cells);
    s.notRun('the button "Gắn hồ sơ gốc" of a saved entry, its choices and closing it', 'attaching a record comes with Task 74');
  });

  await web('SDC-07-10', 'deleting an allowed entry: the box names what is lost, then the entry is gone', async (s) => {
    const page = await s.person('cb1');
    const entry = await q.entry('R-XL-VA');
    const id = entry.id;
    await page.goto(`${LIST}/${id}/edit`);
    await tid(page, 'stay-form').waitFor();
    await page.waitForTimeout(1000);
    await page.keyboard.press('F3');
    const box = tid(page, 'stay-delete-confirm');
    s.check('F3 opens the confirmation', await shows(box, 5000));
    await page.waitForFunction(() => !document.body.innerText.includes('Đang đếm dữ liệu'), null, { timeout: 15000 }).catch(() => {});
    const dialog = page.getByRole('dialog').first();
    const words = (await dialog.count()) ? await textOf(dialog) : await body(page);
    s.check('it names the code, "3 bị can" and "1 lần rà soát"', words.includes(entry.code) && words.includes('3 bị can') && /1 (lần|dòng) rà soát/.test(words), words.slice(0, 400));
    await page.getByRole('button', { name: /^(Huỷ|Hủy|Không|Quay lại)/ }).last().click();
    await page.waitForTimeout(600);
    s.check('cancel deletes nothing', !!(await q.entry('R-XL-VA')));
    await page.keyboard.press('F3');
    await box.click();
    s.check('after confirming: the list with a notice', await shows(tid(page, 'stay-list-notice')) && /xoá|xóa/i.test(await notices(page)), await notices(page));
    s.check('the entry and its accused and reviews are gone', (await countEntries(`"id" = $1`, [id])) === 0);
    for (const kind of ['INCIDENT', 'CASE']) {
      await goList(page, `?stdc_loai=${kind}&${await allStatuses()}`);
      s.check(`not listed on the tab ${kind} with every status`, (await rowOf(page, id).count()) === 0 && !(await textOf(tid(page, 'stay-list-table'))).includes(entry.code));
    }
    await page.goto(`${LIST}/${id}`);
    await page.waitForTimeout(2500);
    const text = await body(page);
    s.check('the old address says "không tìm thấy" with a way back to the list', /không tìm thấy/i.test(text) && (await page.locator('a[href*="/so-tam-dinh-chi"], button').filter({ hasText: /danh sách/i }).count()) > 0, text.slice(-300));
    s.notRun('the three cards each shrink by 1', 'the count cards come with Task 53');
  });

  /** A text typed in the tag box of the list and entered: the codes of the entries then listed, over both tabs. */
  async function searchBoth(page, words) {
    const found = [];
    for (const kind of ['INCIDENT', 'CASE']) {
      await goList(page, `?stdc_loai=${kind}&${await allStatuses()}`);
      const box = tid(page, 'stay-search').locator('input[role="combobox"]');
      await box.fill(words);
      const answered = page.waitForResponse((r) => r.url().includes('/stay-register/entries?') && r.url().includes(`recordKind=${kind}`) && r.url().includes('tk='));
      await box.press('Enter');
      await answered;
      await page.waitForTimeout(2000);
      await page.waitForFunction(() => !document.querySelector('[data-testid="stay-list-table"][aria-busy="true"]'));
      found.push(...(await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').replace('stay-row-', '')))));
    }
    return found;
  }
  const kindCount = async (page, label) => {
    const text = await body(page);
    const m = new RegExp(`${label} \\(([\\d.]+)\\)`).exec(text);
    return m ? Number(m[1].replace(/\./g, '')) : null;
  };

  await web('SDC-08-06', 'an officer of one team sees nothing of another team', async (s) => {
    const theirs = await q.entry('R-T2-1');
    const page = await s.person('cb1');
    // Positive control: the same way of searching does find an entry of the own team.
    const own = await searchBoth(page, '22/QĐ');
    s.check('control: searching "22/QĐ" finds R-TAY-1', own.includes('uat-e-R-TAY-1'), own);
    for (const words of ['88/QĐ-T2', 'kho hang binh tan']) {
      const found = await searchBoth(page, words);
      s.check(`searching "${words}" does not find R-T2-1`, !found.includes(theirs.id), found);
    }
    await goList(page);
    await tid(page, 'list-page-shell-filter-toggle').click();
    await tid(page, 'filter-don-vi-trigger').click();
    await page.waitForTimeout(800);
    const units = await page.locator('[data-testid^="filter-don-vi-option-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').replace('filter-don-vi-option-', '')));
    s.check('the unit filter does not offer T2', units.includes('uat-t1') && !units.includes('uat-t2'), units);
    await goList(page);
    await tid(page, 'list-page-shell-filter-toggle').click();
    await tid(page, 'filter-can-bo-trigger').click();
    await page.waitForTimeout(800);
    const officers = await page.locator('[data-testid^="filter-can-bo-option-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').replace('filter-can-bo-option-', '')));
    s.check('the officer filter does not offer cb2', officers.length > 0 && !officers.includes(L.userId('cb2')), officers);
    await page.goto(entryUrl('R-T2-1'));
    await page.waitForTimeout(2500);
    const text = await body(page);
    s.check('its address says "không tìm thấy" with a way back, not "không có quyền", and shows no code or content', /không tìm thấy/i.test(text) && !/không có quyền(?! xem bản ghi)/i.test(text.replace(/hoặc bạn không có quyền xem bản ghi này/i, '')) && !text.includes(theirs.code) && !text.includes('kho hàng Bình Tân') && (await page.locator('a[href*="/so-tam-dinh-chi"], button').filter({ hasText: /danh sách/i }).count()) > 0, text.slice(-300));
    s.notRun('the export holds no row of T2', 'export comes with Task 54');
    s.notRun('the box "Gắn hồ sơ gốc" offers no incident of T2', 'attaching comes with Task 74');
    s.notRun('the card "Đang hiệu lực" of cb1 equals the entries of T1 and T1N', 'the count cards come with Task 53');
  });

  await web('SDC-08-07', 'who sees the register but cannot read the restricted case does not see its entry', async (s) => {
    s.adapter('step 4 (recording a review) sent to the server by direct call, as the scenario says');
    const hc = await q.entry('R-HC');
    const tt1 = await s.person('tt1');
    const byLeader = await searchBoth(tt1, hc.code);
    s.check('tt1 finds R-HC by its code', byLeader.includes(hc.id), { code: hc.code, id: hc.id, found: byLeader });
    await goList(tt1, `?stdc_loai=CASE&${await allStatuses()}`);
    const seenByLeader = await kindCount(tt1, 'Vụ án');
    const page = await s.person('cb1');
    for (const words of [hc.code, hc.decisionNumber]) {
      const found = await searchBoth(page, words);
      s.check(`cb1 searching "${words}" does not find R-HC`, !found.includes(hc.id), found);
    }
    await goList(page, `?stdc_loai=CASE&${await allStatuses()}`);
    const seenByOfficer = await kindCount(page, 'Vụ án');
    // The entries on restricted cases inside the units of T1 that cb1 cannot read and tt1 can: R-HC alone (R-HC-2 neither).
    s.check('the count of the tab "Vụ án" of cb1 is smaller than that of tt1 by exactly 1', seenByLeader !== null && seenByOfficer === seenByLeader - 1, { tt1: seenByLeader, cb1: seenByOfficer });
    await page.goto(`${LIST}/${hc.id}`);
    await page.waitForTimeout(2500);
    const text = await body(page);
    s.check('its address says "không tìm thấy"', /không tìm thấy/i.test(text) && !text.includes(hc.code), text.slice(-300));
    const reviews = () => q.count(`SELECT count(*) n FROM "stay_entry_reviews" WHERE "entryId" = $1`, [hc.id]);
    const before = await reviews();
    const res = await call('cb1', 'POST', `/stay-register/entries/${hc.id}/reviews`, { expectedUpdatedAt: hc.updatedAt.toISOString(), content: 'thử ghi rà soát' });
    s.check('the review command of cb1 is refused and writes nothing', (res.status === 403 || res.status === 404) && (await reviews()) === before, `${res.status} ${res.text.slice(0, 300)}`);
    s.notRun('the export of cb1 holds no R-HC', 'export comes with Task 54');
  });

  await web('SDC-08-11', 'wrong data is refused by the server and said next to the cell', async (s) => {
    const page = await s.person('cb1');
    let n = 0;
    const base = () => valid(`8110${(n += 1)}/QĐ`, '2026-12-10', { kind: 'CASE', content: 'Kiểm dữ liệu biên', note: 'ghi chú giữ nguyên' });
    const attempt = async (v, more = {}) => {
      await openNew(page);
      await fillEntry(page, v);
      await tid(page, 'stay-receivedOn').fill(more.receivedOn ?? '2026-02-02');
      if (more.occurredOn) await tid(page, 'stay-occurredOn').fill(more.occurredOn);
      await page.keyboard.press('F2');
      await page.waitForTimeout(2000);
    };
    const bad = [
      ['1 decision day tomorrow', { date: '2026-12-12' }, {}, 'decisionDate', /sau hôm nay|tương lai/i],
      ['2 decision day before receipt', { date: '2026-02-01' }, {}, 'decisionDate', /trước ngày tiếp nhận/i],
      ['3 occurrence after receipt', {}, { occurredOn: '2026-02-03' }, 'occurredOn', /ngày tiếp nhận/i],
      ['5 decision number of 51 characters', { number: 'Q'.repeat(51) }, {}, 'decisionNumber', /50|quá dài|tối đa/i],
    ];
    for (const [name, over, more, field, wanted] of bad) {
      const v = { ...base(), ...over };
      const before = await countEntries();
      await attempt(v, more);
      const stayed = (await tid(page, 'stay-form').count()) === 1 && (await countEntries()) === before;
      const said = stayed ? await textOf(tid(page, `stay-field-${field}`)) : '(saved)';
      s.check(`turn ${name}: not saved, Vietnamese error next to the cell, no bare code`, stayed && wanted.test(said) && !/STAY_|\b[a-z]+[A-Z][a-z]+\b/.test(said), [said, (await body(page)).slice(0, 200)]);
      if (stayed) s.check(`turn ${name}: the other cells keep their values`, (await tid(page, 'stay-note').inputValue()) === 'ghi chú giữ nguyên');
    }
    const good = [
      ['1b today', { date: '2026-12-11' }, {}],
      ['2b the day of receipt', { date: '2026-02-02' }, {}],
      ['3b occurrence on the day of receipt', {}, { occurredOn: '2026-02-02' }],
      ['5b decision number of 50 characters', { number: 'R'.repeat(50) }, {}],
    ];
    for (const [name, over, more] of good) {
      const before = await countEntries();
      await attempt({ ...base(), ...over }, more);
      s.check(`turn ${name}: saved`, (await countEntries()) === before + 1, (await body(page)).slice(0, 300));
    }
    const crime = (await q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).id;
    const direct = (over) => call('cb1', 'POST', '/stay-register/entries', { register: 'SUSPENSION', recordKind: 'CASE', crimeId: crime, content: 'gọi thẳng', decisionNumber: '8199/QĐ', decisionDate: '2026-12-10', receivedOn: '2026-02-02', assignedTeamId: L.TEAMS.t1.id, ...over });
    for (const [name, over] of [['1', { decisionDate: '2026-12-12' }], ['2', { decisionDate: '2026-02-01' }], ['3', { occurredOn: '2026-02-03' }], ['5', { decisionNumber: 'Q'.repeat(51) }], ['6 unknown file status', { fileStatusId: 'khong-co' }]]) {
      const before = await countEntries();
      const res = await direct(over);
      const code = res.body?.error?.code ?? res.body?.code;
      s.check(`direct call ${name}: refused with an error code, nothing created`, res.status >= 400 && res.status < 500 && !!code && (await countEntries()) === before, `${res.status} ${res.text.slice(0, 300)}`);
    }
    s.notRun('turns 4 to 4d, the birth year of an accused (form and direct call)', 'the accused tab comes with Task 57');
  });

  await browser.close();
  await pg.end();
  process.exitCode = L.finish(process.env.UAT_RESULT_NAME || 'browser', { base: WEB, database: x.db.name });
})().catch((err) => {
  console.error(`browser stopped: ${String(err?.stack ?? err).split('\n').slice(0, 5).join('\n')}`);
  process.exit(1);
});
