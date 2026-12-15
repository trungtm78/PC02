/**
 * Group 12 — the six user journeys J-01 to J-06 (uat/approved/12-hanh-trinh). Expected values are copied from the
 * scenario texts. Each journey works on its own copies of the named records, so it does not depend on what earlier
 * scenarios left behind; where the text counts over the whole sample set, the precondition is put back first.
 * The screen helpers of groups 03-05 (lane B2) are used as they are.
 */
const B = require('./lane-b3-lib.cjs');
const B2 = require('./lane-b2-lib.cjs');
const T = require('./lane-b2-limit.cjs');
const H = require('../m2-handlers.cjs');
const J = require('../m2-jobs.cjs');

const data = (res) => res.body?.data ?? res.body;
const said = (res) => `${res.status} ${JSON.stringify(res.body?.error ?? res.body ?? res.text).slice(0, 300)}`;
const digits = (text) => Number(String(text).replace(/\D+/g, ''));
const dbToday = async (ctx) => (await ctx.q.one(`SELECT to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY') AS d`)).d;

const entryRow = (ctx, id) =>
  ctx.q.one(
    `SELECT e.*, e."status"::text AS status, e."register"::text AS register, to_char(e."limitationEndsOn", 'YYYY-MM-DD') AS d
       FROM "stay_entries" e WHERE e."id" = $1`,
    [id],
  );
const byNumber = (ctx, number) => ctx.q.one(`SELECT "id", "code" FROM "stay_entries" WHERE "decisionNumber" = $1 ORDER BY "createdAt" LIMIT 1`, [number]);

const has = async (page, testId) => (await page.getByTestId(testId).count()) > 0;
const tab = async (page, id) => {
  await page.getByTestId(`tab-${id}`).first().click();
  await page.settle(300);
};
const chooseFirst = async (page, testId) => {
  await page.getByTestId(`${testId}-trigger`).click();
  await page.locator(`[data-testid^="${testId}-option-"]`).first().click();
};

/** Goes through the pages of the list on screen until the row is there. */
async function findRow(ctx, page, id) {
  for (let i = 0; i < 40; i += 1) {
    if (await has(page, `stay-row-${id}`)) return true;
    const p = await ctx.ui.pager(page);
    if (p.page >= p.pages) return false;
    await page.getByTestId('list-page-shell-pagination').getByRole('button', { name: 'Sau' }).click();
    await page.waitForTimeout(300);
    await ctx.ui.listReady(page);
  }
  return false;
}
const cellsOfRow = async (ctx, page, id) => (await ctx.ui.table(page)).rows.find((r) => r.id === id)?.cells ?? {};
async function clickRow(page, id) {
  // The code cell: a click on a link or a button of the row would do something else.
  await page.getByTestId(`stay-row-${id}`).locator('td').nth(2).click();
  await page.getByTestId('stay-form').waitFor({ timeout: 60000 });
  await page.settle();
}
const menu = async (ctx, page, name) => {
  await B.registerMenu(ctx, page);
  // The leaf is found by the words a person reads on it: its accessible name also holds the label of the favourite
  // star that sits inside the link, and a count of work may follow the words.
  const items = page.getByTestId('main-sidebar').locator('[data-testid^="sidebar-item-"]');
  await items.filter({ has: page.getByText(name, { exact: true }) }).first().click();
  await ctx.ui.listReady(page);
};

/** A second server whose clock can be set: the journeys that go on "the next day" need the server there too. */
async function onAnotherDay(ctx, body) {
  const server = await J.server({ db: ctx.db, port: 3975, name: 'b3-clock', clock: true });
  const pageAt = async (label, iso) => {
    await server.setNow(iso);
    // After a jump of the clock the permission configuration is re-confirmed before the server answers again.
    for (let i = 0; i < 20; i += 1) {
      const res = await server.call(label, 'GET', '/stay-register/entries?register=SUSPENSION&recordKind=INCIDENT');
      if (res.status !== 503) break;
      await ctx.ui.L.sleep(1000);
    }
    const offset = process.env.UAT_CLOCK_OFFSET_MS;
    const client = ctx.client;
    process.env.UAT_CLOCK_OFFSET_MS = String(Number(offset) + (Date.parse(iso) - Date.parse(ctx.ui.NOW)));
    ctx.client = ctx.ui.L.api(server.base);
    try {
      const page = await ctx.page(label);
      const origin = new URL(server.base).origin;
      await page.context().route(`${ctx.ui.WEB}/api/**`, (route) => route.continue({ url: route.request().url().replace(ctx.ui.WEB, origin) }));
      return page;
    } finally {
      process.env.UAT_CLOCK_OFFSET_MS = offset;
      ctx.client = client;
    }
  };
  try {
    return await body(pageAt);
  } finally {
    server.stop();
  }
}

/** Records the review dialog on screen and returns what it said. */
async function reviewDialog(ctx, page, content) {
  await page.getByTestId('review-content').waitFor();
  await ctx.ui.pickTyped(page, 'review-conclusion', '', 'Tiếp tục TĐC');
  await page.getByTestId('review-content').fill(content);
  await page.getByTestId('review-dialog-confirm').click();
  await page.waitForTimeout(800);
  await page.settle();
  const words = await ctx.ui.bodyText(page);
  if (await has(page, 'review-dialog-close')) await page.getByTestId('review-dialog-close').click();
  await page.settle();
  return words;
}

/** The restoration dialog, filled and confirmed. Returns { opening, done, link }. */
async function restoreDialog(ctx, page, { number, date, basis }) {
  await page.getByTestId('stay-restore').click();
  await page.getByTestId('restore-dialog').waitFor();
  await page.settle();
  const opening = await ctx.ui.textOf(page.getByTestId('restore-dialog'));
  await page.getByTestId('restore-decision-number').fill(number);
  await page.getByTestId('restore-decision-date').fill(date);
  await page.getByTestId('restore-basis').fill(basis);
  if (await has(page, 'restore-target-trigger')) await chooseFirst(page, 'restore-target');
  if (await has(page, 'restore-result-trigger')) await chooseFirst(page, 'restore-result');
  await page.getByTestId('btn-restore-confirm').click();
  await page.locator('[data-testid^="restore-done"], [data-testid="restore-error"]').first().waitFor({ timeout: 30000 }).catch(() => {});
  await page.settle(800);
  const done = await ctx.ui.textOf(page.locator('[data-testid^="restore-done"]'));
  const link = (await has(page, 'restore-record-link')) ? await page.getByTestId('restore-record-link').first().getAttribute('href') : null;
  const error = done ? '' : await ctx.ui.textOf(page.getByTestId('restore-dialog'));
  if (await has(page, 'btn-restore-close')) await page.getByTestId('btn-restore-close').click();
  await page.settle();
  return { opening, done: done || error, link };
}

async function attach(ctx, page, record) {
  await page.getByTestId('stay-attach').click();
  await page.getByTestId('attach-search').fill(record.code);
  await page.getByTestId(`attach-pick-${record.id}`).click();
  await page.locator('[data-testid="attach-sentence"], [data-testid="merge-compare"], [data-testid="attach-compare-failed"]').first().waitFor();
  const merging = (await page.getByTestId('merge-compare').count()) > 0;
  const compare = merging ? await ctx.ui.textOf(page.getByTestId('merge-compare')) : await ctx.ui.textOf(page.getByTestId('attach-sentence'));
  await page.getByTestId(merging ? 'attach-confirm-merge' : 'attach-confirm').click();
  await page.locator('[data-testid="attach-done"], [data-testid="attach-error"]').first().waitFor();
  await page.settle();
  const words = `${await ctx.ui.textOf(page.getByTestId('attach-done'))}${await ctx.ui.textOf(page.getByTestId('attach-error'))}`;
  if (await has(page, 'attach-close')) await page.getByTestId('attach-close').click();
  await page.settle(800);
  return { merging, compare, words };
}

/** Saves the suspension dialog that is open and returns the code of the new entry. */
async function saveSuspend(ctx, page) {
  await page.getByTestId('btn-suspend-save').click();
  const done = page.getByTestId('suspend-done');
  if (!(await ctx.ui.shows(done, 20000))) return { code: null, text: await ctx.ui.textOf(page.getByTestId('suspend-incident-dialog')) };
  const text = await ctx.ui.textOf(done);
  return { code: /TDC-\d{4}-\d{5}/.exec(text)?.[0] ?? null, text };
}

const incidentOf = (ctx, id) =>
  ctx.q.one(
    `SELECT "status"::text AS status, "soLanTamDinhChiVV" AS times, "soQuyetDinhTamDinhChiVV" AS number,
            to_char("ngayTamDinhChiVV", 'YYYY-MM-DD') AS day, to_char("ngayHetThoiHieuVV", 'YYYY-MM-DD') AS d,
            "soQuyetDinhPhucHoiVV" AS "restoreNumber", to_char("deadline" + interval '7 hours', 'DD/MM/YYYY') AS deadline
       FROM "incidents" WHERE "id" = $1`,
    [id],
  );

// ── J-02: the file of 300 rows ──────────────────────────────────────────────────────────────────────────────────────
async function journeyFiles(ctx) {
  const tag = ctx.ui.uniq();
  const repeated = [];
  for (let i = 0; i < 6; i += 1) {
    const number = `J02${tag}-R${i}/QĐ-TĐC`;
    await B2.newEntry(ctx, `1202R${i}`, { source: 'MANUAL', severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', D: '2030-10-10', decisionNumber: number, decisionDate: '2026-01-02' });
    repeated.push(number);
  }
  // Two suspended incidents already loaded from the old data (no decision number), one with no entry.
  const loaded = [];
  for (const key of ['L1', 'L2']) loaded.push(await B2.linkedIncident(ctx, `1202${key}`, { source: 'LEGACY', decisionNumber: null, decisionDate: null }));
  const bare = await B2.newIncident(ctx, '1202CU', { status: 'TAM_DINH_CHI', history: 'DANG_XAC_MINH', decisionNumber: '31/QĐ-TĐC-CU', decisionDate: '2026-03-03' });
  const records = [bare, loaded[0], loaded[1]];
  const numbers = records.map((_, i) => `J02${tag}-H${i}/QĐ-TĐC`);

  const rows = Array.from({ length: 300 }, (_, i) => B.incidentRow(ctx, `J02${tag}-${i + 1}/QĐ-TĐC`));
  repeated.forEach((number, i) => (rows[140 + i * 7] = B.incidentRow(ctx, number, { date: '02/01/2026' })));
  numbers.forEach((number, i) => (rows[9 + i] = B.incidentRow(ctx, number, { content: `Sổ cũ của ${records[i].code}` })));
  const bad = rows.map((r, i) => ([17, 58, 120, 233].includes(i + B.FIRST_DATA_ROW) ? { ...r, team: `${B.t1(ctx)}A` } : r));
  const dupRows = repeated.map((_, i) => 140 + i * 7 + B.FIRST_DATA_ROW);
  const file = async (name, list) => ({ name, buffer: await B.workbook(ctx, B.INC, list) });
  return { tag, records, numbers, dupRows, loi: await file(`F-300-LOI-${tag}.xlsx`, bad), sua: await file(`F-300-SUA-${tag}.xlsx`, rows), badRows: bad };
}

// ── J-05: legal actions ─────────────────────────────────────────────────────────────────────────────────────────────
/** tt1 approves and executes a submitted action of the case. */
async function approveAndRun(ctx, page, caseId, requestId) {
  await B2.reviewRequest(ctx, page, caseId, requestId, true);
  await B2.openDraft(ctx, page, requestId);
  return B2.executeRequest(ctx, page);
}
const statusLine = async (ctx, page, id, register = 'tdc') => {
  await ctx.ui.goEntry(page, id, { register });
  return ctx.ui.textOf(page.getByTestId('stay-record-history'));
};
const registerGroup = (ctx, over = {}) => async (page) => {
  if (await has(page, 'register-group')) await B2.fillRegisterGroup(ctx, page, over);
};

const SCENARIOS = {
  'SDC-12-01': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const a = await B2.linkedIncident(ctx, '1201A', { severity: 'NGHIEM_TRONG', occurredOn: '2017-02-14', D: '2027-02-14' });
      const b = await B2.linkedIncident(ctx, '1201B', { severity: 'IT_NGHIEM_TRONG', occurredOn: '2022-01-20', D: '2027-01-20', previous: 'DA_PHAN_CONG' });
      await ctx.pg.query(`UPDATE "notifications" SET "isRead" = true WHERE "userId" = $1`, [ui.L.userId('cb1')]);
      await T.alertJob(ctx, '2026-12-11T07:00:00+07:00', [a.entry.id, b.entry.id]);
      s.adapter('the alert job of the morning was run as its cron runs it; the older bells of cb1 were marked read first');

      const page = await ctx.page('cb1');
      await ui.goList(page, 'tdc');
      s.check('step 1: the bell says 2', (await T.badge(ctx, page)) === 2, await ui.textOf(page.getByTestId('notification-badge')));
      const items = await T.openBell(ctx, page);
      const mine = [a, b].map((r) => items.find((t) => t.includes(r.entry.code)));
      s.check('step 2: two notices, each with the code and "Đỏ"', mine.every((t) => t && /Đỏ/.test(t)), [mine, items.slice(0, 3)]);
      await T.bellItem(page, a.entry.code).click();
      await page.getByTestId('stay-form').waitFor({ timeout: 60000 });
      await page.settle();
      s.check('step 3: the form of R-DO-1 opens in view mode', page.url().endsWith(a.entry.id) && !(await has(page, 'stay-save')), page.url());
      await tab(page, 'limitation');
      const limitation = await ui.textOf(page.getByTestId('stay-form'));
      s.check('step 3: the limitation says "14/02/2027", "Đỏ · còn 2 tháng 3 ngày", in the colour of red', limitation.includes('14/02/2027') && limitation.includes('Đỏ · còn 2 tháng 3 ngày') && (await page.locator('[data-testid="stay-form"] [data-level="RED"]').count()) > 0, limitation.slice(0, 500));
      s.check('step 3: the bell is down to 1', (await T.badge(ctx, page)) === 1, await ui.textOf(page.getByTestId('notification-badge')));

      await page.getByTestId('review-record').click();
      const reviewed = await reviewDialog(ctx, page, 'chưa có thông tin mới về đối tượng');
      s.check('step 4: "Đã ghi nhận rà soát 1 bản ghi"', /Đã ghi nhận rà soát 1 bản ghi/.test(reviewed), reviewed.slice(-600));
      // The form is read again once the dialog is closed.
      if (!(await ui.shows(page.locator('[data-testid="review-row"]'), 20000)) && (await has(page, 'tab-limitation'))) {
        s.note('step 4: after the dialog the form is back on its first tab; the new line was read on "Thời hiệu và rà soát"');
        await tab(page, 'limitation');
      }
      const line = await ui.textOf(page.locator('[data-testid="review-row"]'));
      s.check('step 4: the tab has a new line of 11/12/2026, period "Tháng", by cb1; the person is still on the form', line.includes('11/12/2026') && /Tháng/.test(line) && line.includes(B.fullName(ctx, 'cb1')) && page.url().endsWith(a.entry.id), [line, page.url()]);

      await menu(ctx, page, 'Sổ tạm đình chỉ');
      await B2.chooseMany(ctx, page, 'filter-canh-bao', ['RED']);
      await B2.applyFilters(ctx, page);
      const levels = await page.locator('[data-testid^="stay-row-"]').evaluateAll((els) => els.map((e) => e.querySelector('[data-level]')?.getAttribute('data-level')));
      s.check('step 5: the list holds red rows only and the address holds the filter', levels.length > 0 && levels.every((l) => l === 'RED') && page.url().includes('canh_bao=RED'), [levels, page.url()]);
      const foundA = await findRow(ctx, page, a.entry.id);
      s.check('step 5: "Rà soát gần nhất" of R-DO-1 is 11/12/2026', foundA && JSON.stringify(await cellsOfRow(ctx, page, a.entry.id)).includes('11/12/2026'), await cellsOfRow(ctx, page, a.entry.id));

      await ui.goList(page, 'tdc', '?stdc_canh_bao=RED');
      const foundB = await findRow(ctx, page, b.entry.id);
      const listAt = page.url();
      if (!s.check('R-DO-2 is on the red list', foundB, listAt)) return;
      await clickRow(page, b.entry.id);
      s.check('step 6: the form of R-DO-2 opens', page.url().endsWith(b.entry.id), page.url());
      await page.goBack();
      await ui.listReady(page);
      s.check('step 6: back keeps the filter and the page', page.url() === listAt && (await has(page, `stay-row-${b.entry.id}`)), [listAt, page.url()]);

      await clickRow(page, b.entry.id);
      const restored = await restoreDialog(ctx, page, { number: `41/QĐ-PH`, date: '2026-12-11', basis: 'đã bắt được đối tượng' });
      s.check('step 7: the dialog says "Hồ sơ <code> sẽ trở về trạng thái Đã phân công"', restored.opening.includes(`Hồ sơ ${b.code} sẽ trở về trạng thái Đã phân công`), restored.opening.slice(0, 400));
      s.check('step 8: "Đã phục hồi, hồ sơ … trở về trạng thái Đã phân công" with a link', /Đã phục hồi/.test(restored.done) && /trở về trạng thái Đã phân công/.test(restored.done) && restored.done.includes(b.code) && !!restored.link, restored);
      const head = await ui.textOf(page.getByTestId('stay-record-history'));
      s.check('step 8: the form is read only, "Đã phục hồi", without "Phục hồi"', /Đã phục hồi/.test(head) && !(await has(page, 'stay-restore')) && !(await has(page, 'stay-save')), head);

      if (restored.link) await page.goto(new URL(restored.link, ui.WEB).href);
      else await B2.goIncident(ctx, page, b.id);
      await ui.shows(page.getByTestId('incident-form-page'), 90000);
      await page.settle();
      const incident = await incidentOf(ctx, b.id);
      const lines = await ctx.q.many(`SELECT "toStatus"::text AS "to", "createdAt" FROM "incident_status_history" WHERE "incidentId" = $1 ORDER BY "createdAt" DESC LIMIT 2`, [b.id]);
      s.check('step 9: the incident is "Đã phân công" on screen', incident.status === 'DA_PHAN_CONG' && /Đã phân công/.test(await ui.bodyText(page)), incident);
      s.check('step 9: two new history lines 1 ms apart, the restoration first', lines.length === 2 && lines[1].to === 'PHUC_HOI_NGUON_TIN' && lines[0].to === 'DA_PHAN_CONG' && lines[0].createdAt - lines[1].createdAt === 1, lines);
      s.check('step 9: the deadline is 10/01/2027', incident.deadline === '10/01/2027', incident.deadline);

      await ui.goList(page, 'tdc');
      await page.keyboard.press('Alt+N');
      await page.getByTestId('stay-form').waitFor({ timeout: 60000 });
      await page.settle();
      await ui.pick(page, 'stay-recordKind', 'INCIDENT');
      await ui.pickTyped(page, 'stay-crimeId', '173');
      await ui.pick(page, 'stay-severity', 'NGHIEM_TRONG');
      await page.getByTestId('stay-content').fill('Trộm cắp tài sản tại kho số 4');
      await page.getByTestId('stay-occurredOn').fill('2019-04-02');
      await ui.pick(page, 'stay-assignedTeamId', ui.L.TEAMS.t1.id);
      await tab(page, 'decision');
      await page.getByTestId('stay-decisionDate').fill('2019-05-14');
      await page.keyboard.press('F2');
      await page.settle(800);
      const errors = await ui.textOf(page.getByTestId('stay-errors'));
      const beside = await ui.textOf(page.getByTestId('stay-field-decisionNumber'));
      s.check('step 10: not saved; the error is by the cell "Số QĐ" and in the summary', (await has(page, 'stay-form')) && /số/i.test(errors) && /[Bb]ắt buộc|[Nn]hập/.test(beside), [errors, beside]);
      s.check('step 10: what was typed is still there', (await page.getByTestId('stay-decisionDate').inputValue()) === '2019-05-14', await page.getByTestId('stay-decisionDate').inputValue());
      await tab(page, 'general');
      s.check('step 10: the content, the severity and the offence day are kept', (await page.getByTestId('stay-content').inputValue()) === 'Trộm cắp tài sản tại kho số 4' && (await page.getByTestId('stay-occurredOn').inputValue()) === '2019-04-02', await page.getByTestId('stay-content').inputValue());
      await tab(page, 'limitation');
      await ui.shows(page.getByTestId('limitation-date'), 20000);
      s.check('step 10: the limitation on the form already says 02/04/2029', (await ui.textOf(page.getByTestId('limitation-section'))).includes('02/04/2029'), await ui.textOf(page.getByTestId('limitation-section')));

      const number = `63/QĐ-${ui.uniq()}`;
      await tab(page, 'decision');
      await page.getByTestId('stay-decisionNumber').fill(number);
      await page.keyboard.press('F2');
      await page.locator('[data-testid="stay-list-notice"], [data-testid="stay-errors"], [data-testid="stay-error"]').first().waitFor({ timeout: 30000 });
      await ui.listReady(page);
      const notice = await ui.textOf(page.getByTestId('stay-list-notice'));
      const saved = await byNumber(ctx, number);
      s.check('step 11: saved without a basis, "Đã lưu bản ghi TDC-2019-…"', !!saved && /Đã lưu bản ghi TDC-2019-/.test(notice), [notice, await ui.textOf(page.getByTestId('stay-errors'))]);
      if (!saved) return;
      const row = page.getByTestId(`stay-row-${saved.id}`);
      s.check('step 11: the new row is highlighted', (await row.count()) === 1 && /bg-amber-50/.test(await row.getAttribute('class')), (await row.count()) ? await row.getAttribute('class') : 'no row');
      await ui.goList(page, 'tdc', `?stdc_tk=${encodeURIComponent(`*~${b.entry.code}`)}`);
      s.check('step 11: R-DO-2 is no longer on the default list', !(await has(page, `stay-row-${b.entry.id}`)), await ui.total(page));

      await onAnotherDay(ctx, async (pageAt) => {
        const next = await pageAt('cb1', '2026-12-12T09:00:00+07:00');
        await ui.goList(next, 'tdc');
        await B2.chooseMany(ctx, next, 'filter-nguon', ['MANUAL']);
        await B2.applyFilters(ctx, next);
        await B2.registerSearch(ctx, next, number);
        if (!s.check('step 13: the entry of yesterday is found under "Nhập tay"', await findRow(ctx, next, saved.id), next.url())) return;
        await clickRow(next, saved.id);
        await next.getByTestId('stay-edit').click();
        await next.settle();
        await tab(next, 'general');
        const kept = await next.getByTestId('stay-content').inputValue();
        await tab(next, 'decision');
        s.check('step 13: everything typed yesterday is there', kept === 'Trộm cắp tài sản tại kho số 4' && (await next.getByTestId('stay-decisionNumber').inputValue()) === number, kept);
        await next.getByTestId('stay-legalBasisContent').fill('chưa xác định được đối tượng');
        await next.keyboard.press('F2');
        await next.locator('[data-testid="stay-list-notice"], [data-testid="stay-errors"], [data-testid="stay-error"]').first().waitFor({ timeout: 30000 });
        await next.settle();
        const stored = await entryRow(ctx, saved.id);
        s.check('step 13: the basis is saved', stored.legalBasisContent === 'chưa xác định được đối tượng', stored.legalBasisContent);
        await ui.goEntry(next, saved.id);
        const history = (await T.historyRows(ctx, next)).join(' || ');
        const today = await dbToday(ctx);
        if (history.includes(today)) s.notRun('step 13: the history says 11/12/2026 and 12/12/2026', `the history takes its time from the database clock (${today}), which the harness cannot move`);
        else s.check('step 13: the history has the creation of 11/12/2026 and the change of 12/12/2026, both by cb1', history.includes('11/12/2026') && history.includes('12/12/2026') && history.includes(B.fullName(ctx, 'cb1')), history.slice(0, 600));
      });
    },
  },

  'SDC-12-02': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const made = await journeyFiles(ctx);
      const page = await ctx.page('tt1');
      await ui.goList(page, 'tdc');
      const card = async (key) => {
        await ui.goList(page, 'tdc');
        return digits(await ui.textOf(page.getByTestId(`stay-card-${key}`)));
      };
      const activeBefore = await card('active');
      await B.openImport(ctx, page);
      const loi = await B.preview(ctx, page, made.loi, { sheet: B.INC.sheet });
      const red = loi.rows.filter((r) => r.errors.length);
      s.check('step 2: 300 rows, red at 17, 58, 120, 233', loi.previewed && loi.rows.length === 300 && JSON.stringify(red.map((r) => r.n)) === '[17,58,120,233]', [loi.summary, loi.error, red.map((r) => r.n)]);
      s.check('step 2: each says the team name matches no team, and how to mend it', red.length === 4 && red.every((r) => /tổ không khớp|không khớp tổ/i.test(r.errors.join(' ')) && /chọn|sửa|ghi đúng|dùng/i.test(r.errors.join(' '))), red.map((r) => r.errors));
      const dups = loi.rows.filter((r) => r.duplicate);
      s.check('step 2: 6 orange rows naming the code of the entry they repeat', dups.length === 6 && dups.every((r) => r.tone === 'orange' && /TDC-\d{4}-\d{5}/.test(r.duplicate)), dups.map((r) => [r.n, r.tone, r.duplicate]));
      const why = await ui.textOf(page.getByTestId('stay-import-why'));
      s.check('step 2: the confirmation is disabled and says 4 blocking errors are left', (await B.confirmButton(page).isDisabled()) && /4/.test(why), why);
      const got = await ui.download(page, () => page.getByTestId('stay-import-error-file').click(), 'sdc-12-02-loi');
      const sheet = (await ui.readWorkbook(got.path)).find((w) => w.name === B.INC.sheet);
      const body = sheet.rows.slice(4);
      const column = sheet.rows.slice(0, 4).reduce((at, row) => Math.max(at, row.findIndex((c) => c.trim() === 'Lỗi')), -1);
      const filled = body.map((r, i) => (String(r[column] ?? '').trim() ? i + 5 : null)).filter(Boolean);
      s.check('step 3: the original 300 rows plus a column "Lỗi" filled at those 4 rows only', column > 0 && body.filter((r) => r[B.INC.content - 1]).length === 300 && JSON.stringify(filled) === '[17,58,120,233]', [column, filled]);

      await page.getByTestId('stay-import-back').click();
      const sua = await B.preview(ctx, page, made.sua, { sheet: B.INC.sheet });
      s.check('step 4: no red row, 6 orange rows, confirmation still disabled', sua.previewed && !sua.rows.some((r) => r.errors.length) && sua.rows.filter((r) => r.duplicate).length === 6 && (await B.confirmButton(page).isDisabled()), [sua.summary, sua.error]);
      await B.choose(page, made.dupRows[0], 'UPDATE');
      await page.getByTestId('stay-import-apply-UPDATE').click();
      const rows = await B.readRows(page);
      const chosen = made.dupRows.map((n) => rows.find((r) => r.n === n)?.choices.find((c) => c.checked)?.id);
      const label = await B.confirmButton(page).innerText();
      s.check('step 5: one press sets the 6 to "Cập nhật"; the button is enabled and names 300 rows', chosen.every((c) => c === 'UPDATE') && (await B.confirmButton(page).isEnabled()) && /300/.test(label), [chosen, label]);

      await page.route('**/stay-register/import/confirm', async (route) => {
        await ui.L.sleep(2000);
        await route.fallback();
      });
      await B.confirmButton(page).click();
      await ui.L.sleep(500);
      s.check('step 6: while writing the button is disabled and shows it is running', (await B.confirmButton(page).isDisabled()) && (await B.confirmButton(page).locator('.animate-spin').count()) === 1, await B.confirmButton(page).innerText());
      await page.getByTestId('stay-import-done').waitFor({ timeout: 120000 });
      await page.unroute('**/stay-register/import/confirm');
      await page.settle();
      const done = await ui.textOf(page.getByTestId('stay-import-done'));
      s.check('step 6: "Đã thêm 294, cập nhật 6, bỏ qua 0"', /Đã thêm 294, cập nhật 6, bỏ qua 0/.test(done), done);
      const batch = await B.showBatch(ctx, page);
      const listed = await ui.total(page);
      s.check('step 6: the list is filtered by the run just done', !!batch && listed === 300, [batch, listed]);
      const activeAfter = await card('active');
      s.check('step 6: the card "Đang hiệu lực" rose by 294', activeAfter - activeBefore === 294, [activeBefore, activeAfter]);
      const unlinkedAfter = await card('unlinked');

      const results = [];
      s.adapter('each row of the run was opened by its entry (found by its decision number)');
      for (const [i, record] of made.records.entries()) {
        const entry = await byNumber(ctx, made.numbers[i]);
        if (!s.check(`the row of record ${i + 1} became an entry`, !!entry, made.numbers[i])) return;
        await ui.goEntry(page, entry.id);
        results.push({ entry, record, ...(await attach(ctx, page, record)) });
        results[i].form = await ui.textOf(page.getByTestId('stay-form'));
        results[i].after = await entryRow(ctx, entry.id);
      }
      const [first, second] = results;
      s.check('step 7: attached straight away, the form links to the record and says "Đang xác minh" as previous status', !first.merging && first.form.includes(first.record.code) && /Trạng thái trước: Đang xác minh/.test(first.form), [first.merging, first.words, first.form.slice(0, 400)]);
      const receiver = await entryRow(ctx, second.record.entry.id);
      s.check('step 8: the two are compared cell by cell; after merging the imported one is "Đã gộp" and points to the entry of the record', second.merging && second.after.status === 'MERGED' && second.after.mergedIntoId === second.record.entry.id, [second.merging, second.words, second.after.status]);
      s.check('step 8: the entry of the record got the cells it lacked', receiver.decisionNumber === made.numbers[1], receiver.decisionNumber);
      const unlinkedNow = await card('unlinked');
      s.check('step 9: the card "Chưa gắn hồ sơ gốc" is down by 3', unlinkedAfter - unlinkedNow === 3, [unlinkedAfter, unlinkedNow]);
      const inForce = await ctx.q.many(`SELECT "incidentId", count(*)::int AS n FROM "stay_entries" WHERE "incidentId" = ANY($1) AND "status" = 'ACTIVE' GROUP BY "incidentId"`, [made.records.map((r) => r.id)]);
      s.check('step 9: each of the three incidents has exactly one entry in force', inForce.length === 3 && inForce.every((r) => r.n === 1), inForce);

      await ui.goList(page, 'tdc');
      await page.getByTestId('stay-import-history-open').click();
      await page.getByTestId('stay-history-table').waitFor();
      const line = await ui.textOf(page.getByTestId(`stay-history-row-${batch}`));
      s.check('step 10: the run is listed: tt1, Vietnamese time of 11/12/2026, the file, 294 / 6 / 0', line.includes(B.fullName(ctx, 'tt1')) && /11\/12\/2026/.test(line) && line.includes(made.sua.name) && /294\D+6\D+0/.test(line), line);
      await page.getByTestId(`stay-history-open-${batch}`).click();
      await ui.listReady(page);
      s.check('step 10: opening it lists the rows of that run', page.url().includes(batch) && (await ui.total(page)) > 0, [page.url(), await ui.total(page)]);
    },
  },

  'SDC-12-03': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      // "T1 has exactly the 12 entries R-QH past their review period": every other one is reviewed, the 12 are not.
      await ctx.pg.query(`DELETE FROM "stay_entry_reviews" WHERE "entryId" LIKE 'uat-e-R-QH-%'`);
      await ctx.pg.query(
        `INSERT INTO "stay_entry_reviews" ("id","entryId","reviewedOn","period","content","createdById")
         SELECT gen_random_uuid()::text, e."id", DATE '2026-12-01', 'MONTH', 'Đã rà soát', $1 FROM "stay_entries" e
          WHERE e."register" = 'SUSPENSION' AND e."status" = 'ACTIVE' AND e."id" NOT LIKE 'uat-e-R-QH-%'
            AND NOT EXISTS (SELECT 1 FROM "stay_entry_reviews" r WHERE r."entryId" = e."id" AND r."reviewedOn" > DATE '2026-11-11')`,
        [ui.L.userId('cb1')],
      );
      const page = await ctx.page('tt1');
      await ui.goList(page, 'tdc');
      const overdue = async () => digits(await ui.textOf(page.getByTestId('stay-card-reviewOverdue')));
      if (!s.check('step 1: the card "Quá kỳ rà soát" says 12', (await overdue()) === 12, await overdue())) return;
      await page.getByTestId('stay-card-reviewOverdue').click();
      await page.settle(800);
      await ui.listReady(page);
      const rows = (await ui.table(page)).rows;
      const flags = rows.filter((r) => /[Qq]uá kỳ/.test(JSON.stringify(r.cells))).length;
      s.check('step 2: exactly 12 rows, each flagged overdue', rows.length === 12 && flags === 12, [rows.length, flags, rows[0]?.cells]);
      await page.locator('[data-testid="stay-list-table"] thead input[type="checkbox"]').first().check();
      s.check('step 3: the bulk bar says "Đã chọn 12"', /Đã chọn 12/.test(await ui.textOf(page.getByTestId('stay-bulk-count'))), await ui.textOf(page.getByTestId('stay-bulk-count')));
      await page.getByTestId('stay-bulk-review').click();
      await page.getByTestId('review-content').waitFor();
      await page.settle(800);
      const dialog = await ui.bodyText(page);
      const day = await page.getByTestId('review-reviewed-on').inputValue();
      s.check('step 4: the dialog lists 12 rows to be written, none refused, on 11/12/2026', day === '2026-12-11' && /\b12\b/.test(dialog) && !(await has(page, 'review-dialog-refused')), [day, dialog.slice(-600)]);
      const after = await reviewDialog(ctx, page, 'rà soát định kỳ tháng 12/2026');
      await page.settle(800);
      s.check('step 4: "Đã ghi nhận rà soát 12 bản ghi"', /Đã ghi nhận rà soát 12 bản ghi/.test(after), after.slice(-600));
      await ui.listReady(page);
      s.check('step 5: the card is 0 at once', (await overdue()) === 0, await overdue());
      const empty = await ui.bodyText(page);
      s.check('step 5: the list under the card says nothing matches the filter, not an error', (await ui.rows(page).count()) === 0 && /[Kk]hông có (kết quả|bản ghi)/.test(empty) && !/Không tải được/.test(empty), empty.slice(-400));

      await page.getByTestId('stay-card-expiringSoon').click();
      await ui.listReady(page);
      const soon = digits(await ui.textOf(page.getByTestId('stay-card-expiringSoon')));
      const listed = await ui.allRows(page);
      const stored = await ctx.q.many(`SELECT "id", to_char("limitationEndsOn", 'YYYY-MM-DD') AS d FROM "stay_entries" WHERE "id" = ANY($1)`, [listed.map((r) => r.id)]);
      const days = listed.map((r) => stored.find((x) => x.id === r.id)?.d);
      const cells = listed.map((r) => r.cells['Thời hiệu'] ?? '');
      s.check('step 6: green, yellow and red rows only, the nearest limitation first, as many as the card says', listed.length === soon && cells.every((c) => /Xanh|Vàng|Đỏ/.test(c)) && days.every((d, i) => i === 0 || days[i - 1] <= d), [listed.length, soon, days.slice(0, 8), cells.slice(0, 4)]);

      await ui.goList(page, 'tdc');
      await page.getByTestId('stay-card-expiringSoon').click();
      await ui.listReady(page);
      const shownHeaders = (await ui.table(page)).headers.filter(Boolean);
      await B2.openFilters(ctx, page);
      const file = await ui.download(page, () => page.getByTestId('stay-export-list').click(), 'sdc-12-03');
      const [out] = await ui.readWorkbook(file.path);
      const headerAt = out.rows.findIndex((r) => r.some((c) => c.trim() === 'Thời hiệu'));
      const header = out.rows[headerAt] ?? [];
      const body = out.rows.slice(headerAt + 1).filter((r) => r.some((c) => /TDC-\d{4}-\d{5}/.test(c)));
      s.check('step 7: the file has as many data rows as the card says', body.length === soon, [body.length, soon]);
      // "STT" numbers the rows of the file, as in every list export of the system; it is no column of the list.
      const missing = header.filter((h) => h.trim() && h.trim() !== 'STT' && !shownHeaders.some((x) => x === h.trim()));
      s.check('step 7: its columns are the ones on screen', headerAt >= 0 && missing.length === 0, { header, shownHeaders });
      const dates = body.flat().filter((c) => /\d{4}-\d{2}-\d{2}/.test(c) && !/TDC|QĐ/.test(c));
      s.check('step 7: days are written dd/mm/yyyy', dates.length === 0, dates.slice(0, 5));
      const reviewColumn = header.findIndex((h) => h.trim() === 'Rà soát gần nhất');
      const qh = await ctx.q.many(`SELECT "code" FROM "stay_entries" WHERE "id" LIKE 'uat-e-R-QH-%'`);
      const reviewed = body.filter((r) => qh.some((q) => r.includes(q.code)));
      if (reviewColumn >= 0) s.check('step 7: "Rà soát gần nhất" of those just reviewed is 11/12/2026', reviewed.every((r) => r[reviewColumn].includes('11/12/2026')), reviewed.slice(0, 3));
    },
  },

  'SDC-12-04': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const name = `Vụ việc hành trình bốn ${ui.uniq()}`;
      const vv = await B2.newIncident(ctx, '1204XM', { name, description: name, listedOn: '2026-12-01' });
      const cb1 = await ctx.page('cb1');
      await B2.goIncident(ctx, cb1, vv.id);
      s.check('step 1: "Đang xác minh" with the button "Tạm đình chỉ"', /Đang xác minh/.test(await ui.bodyText(cb1)) && (await has(cb1, 'btn-suspend-incident')), (await ui.bodyText(cb1)).slice(0, 300));
      await cb1.getByTestId('btn-suspend-incident').click();
      await cb1.getByTestId('suspend-decision-number').waitFor();
      await cb1.settle();
      const opened = await ui.textOf(cb1.getByTestId('suspend-incident-dialog'));
      s.check('step 2: the custody unit T1 and the officer cb1 are filled in', opened.includes(B.t1(ctx)) && opened.includes(B.fullName(ctx, 'cb1')), opened.slice(0, 800));
      await B2.fillSuspend(ctx, cb1, { decisionNumber: '145/QĐ-TĐC', decisionDate: '2026-12-10', reason: true, basisClause: 'điểm a khoản 1 Điều 148 BLTTHS', basisContent: 'chưa xác định được đối tượng', severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08' });
      await cb1.settle(800);
      s.check('step 3: the dialog already says 08/03/2028', (await ui.textOf(cb1.getByTestId('suspend-incident-dialog'))).includes('08/03/2028'), (await ui.textOf(cb1.getByTestId('suspend-incident-dialog'))).slice(-600));
      const first = await saveSuspend(ctx, cb1);
      s.check('step 3: "Đã tạm đình chỉ, mã sổ TDC-2026-…"', /Đã tạm đình chỉ/.test(first.text) && /TDC-2026-/.test(first.code ?? ''), first.text);
      if (!first.code) return;
      if (await has(cb1, 'btn-suspend-close')) await cb1.getByTestId('btn-suspend-close').click();
      await cb1.settle(800);
      const banner = await ui.textOf(cb1.getByTestId('register-link-banner'));
      s.check('step 3: the incident is "Tạm đình chỉ" in place, with the banner to the register', (await incidentOf(ctx, vv.id)).status === 'TAM_DINH_CHI' && banner.includes(first.code), banner);
      // The band is itself the link.
      await cb1.getByTestId('register-link-banner').click();
      await cb1.getByTestId('stay-form').waitFor({ timeout: 60000 });
      await cb1.settle();
      const one = await ctx.q.one(`SELECT "id" FROM "stay_entries" WHERE "code" = $1`, [first.code]);
      const card = await ui.textOf(cb1.getByTestId('stay-form'));
      s.check('step 4: "Đang hiệu lực", from the incident, previous status "Đang xác minh", "Lần thứ 1"', /Đang hiệu lực/.test(card) && /Từ Vụ việc/.test(card) && /Trạng thái trước: Đang xác minh/.test(card) && /Lần thứ 1\b/.test(card), card.slice(0, 500));

      await onAnotherDay(ctx, async (pageAt) => {
        const later = await pageAt('cb1', '2027-02-11T09:00:00+07:00');
        await ui.goList(later, 'tdc');
        s.adapter('the register has no search over the code of the incident: the entry was searched by its own code');
        await B2.registerSearch(ctx, later, first.code);
        await clickRow(later, one.id);
        const restored = await restoreDialog(ctx, later, { number: '02/QĐ-PH', date: '2027-02-10', basis: 'đã bắt được đối tượng' });
        s.check('step 5: "Hồ sơ … sẽ trở về trạng thái Đang xác minh"', restored.opening.includes(`Hồ sơ ${vv.code} sẽ trở về trạng thái Đang xác minh`), restored.opening.slice(0, 400));
        s.check('step 6: "Đã phục hồi …" with a link to the record', /Đã phục hồi/.test(restored.done) && !!restored.link, restored);
        const back = await incidentOf(ctx, vv.id);
        s.check('step 6: the incident is "Đang xác minh", new deadline 12/03/2027, the restoration cells are filled', back.status === 'DANG_XAC_MINH' && back.deadline === '12/03/2027' && back.restoreNumber === '02/QĐ-PH', back);

        const day3 = await pageAt('cb1', '2027-02-12T09:00:00+07:00');
        await B2.goIncident(ctx, day3, vv.id);
        await day3.getByTestId('btn-suspend-incident').click();
        await day3.getByTestId('suspend-decision-number').waitFor();
        await day3.settle();
        await B2.fillSuspend(ctx, day3, { decisionNumber: '201/QĐ-TĐC', decisionDate: '2027-02-12', reason: true, basisClause: 'điểm a khoản 1 Điều 148 BLTTHS', basisContent: 'chưa xác định được đối tượng', severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08' });
        const second = await saveSuspend(ctx, day3);
        s.check('step 7: a new register code', !!second.code && second.code !== first.code, second.text);
        if (!second.code) return;
        await ui.goList(day3, 'tdc');
        await B2.registerSearch(ctx, day3, name);
        await B2.allStatuses(ctx, day3);
        const rows = (await ui.table(day3)).rows;
        const words = rows.map((r) => Object.values(r.cells).join(' | '));
        const old = words.find((w) => w.includes(first.code)) ?? '';
        const fresh = words.find((w) => w.includes(second.code)) ?? '';
        s.check('step 8: two rows: the old one "Đã phục hồi" with 145/QĐ-TĐC, the new one "Đang hiệu lực" with 201/QĐ-TĐC', rows.length === 2 && /Đã phục hồi/.test(old) && old.includes('145/QĐ-TĐC') && /Đang hiệu lực/.test(fresh) && fresh.includes('201/QĐ-TĐC') && /TDC-2027-/.test(second.code), words);
        const stored = await ctx.q.many(`SELECT "code", "sequenceNo", "restoreDecisionNumber", to_char("limitationEndsOn", 'YYYY-MM-DD') AS d FROM "stay_entries" WHERE "incidentId" = $1 ORDER BY "sequenceNo"`, [vv.id]);
        s.check('step 8: "Lần thứ" 1 keeps its restoration 02/QĐ-PH; the new one is 2', stored.length === 2 && stored[0].sequenceNo === 1 && stored[0].restoreDecisionNumber === '02/QĐ-PH' && stored[1].sequenceNo === 2, stored);
        const vvNow = await incidentOf(ctx, vv.id);
        s.check('step 9: 2 suspensions, the number and day of the second, limitation 08/03/2028 on both', vvNow.times === 2 && vvNow.number === '201/QĐ-TĐC' && vvNow.day === '2027-02-12' && vvNow.d === '2028-03-08' && stored[1]?.d === '2028-03-08', [vvNow, stored[1]]);
      });
    },
  },

  'SDC-12-05': {
    last: true,
    run: async (s, ctx) => {
      const { ui } = ctx;
      await H.releaseNow(ctx);
      await B2.governed(ctx, async () => {
        const va = await B2.governedCase(ctx, '1205DT', { subjects: ['Lê Văn An', 'Trần Văn Bảo'] });
        const cb1 = await ctx.page('cb1');
        const tt1 = await ctx.page('tt1');
        const doc = await B2.uploadDocument(ctx, va.id, 'QĐ 08/QĐ-TĐC');
        await B2.goLegal(ctx, cb1, va.id);
        await B2.chooseAction(cb1, 'SUSPEND_INITIAL');
        const cells = ['register-severity-trigger', 'register-occurred-on', 'register-team-trigger', 'register-officer-trigger', 'register-file-status-trigger', 'register-accused-add'];
        const offered = await Promise.all(cells.map((c) => has(cb1, c)));
        const group = await ui.textOf(cb1.getByTestId('register-group'));
        s.check('step 1: the form of the action has the register cells, unit and officer filled in', offered.every(Boolean) && group.includes(B.t1(ctx)) && group.includes(B.fullName(ctx, 'cb1')), [cells.filter((_, i) => !offered[i]), group.slice(0, 400)]);
        await B2.fillDecision(cb1, { number: '08/QĐ-TĐC', date: '2026-12-09', doc });
        await B2.fillRegisterGroup(ctx, cb1, { severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05', reason: true, accused: ['Lê Văn An', 'Trần Văn Bảo'] });
        const suspendId = await B2.saveDraft(ctx, cb1, va.id);
        if (!s.check('step 2: cb1 submits the suspension', !!suspendId, await B2.alerts(cb1))) return;
        await B2.submitDraft(ctx, cb1, suspendId);
        await cb1.goto(`${ui.WEB}/cases/${va.id}`);
        await cb1.settle(1500);
        const form = await ui.bodyText(cb1);
        s.check('step 2: the case is still "Đang điều tra" and says "Đang chờ duyệt: …"; no entry yet', (await B2.caseStatusOf(ctx, va.id)) === 'DANG_DIEU_TRA' && /Đang chờ duyệt: /.test(form) && (await B2.entriesOfCaseId(ctx, va.id)).length === 0, form.slice(0, 500));

        await tt1.goto(`${ui.WEB}/`);
        await tt1.settle(2000);
        const home = await ui.bodyText(tt1);
        s.check('step 3: the first screen of tt1 shows work awaiting approval with a number', /\d+[^.]{0,60}chờ (phê )?duyệt|chờ (phê )?duyệt[^.]{0,60}\d+/i.test(home), home.slice(0, 500));
        s.check('step 3: tt1 approves and executes', await approveAndRun(ctx, tt1, va.id, suspendId), await B2.alerts(tt1));
        const [entry] = await B2.entriesOfCaseId(ctx, va.id);
        const link = tt1.locator('a[href*="/so-tam-dinh-chi/"]').first();
        if (!s.check('step 3: after executing there is a link to the new register entry', !!entry && (await link.count()) > 0, await ui.bodyText(tt1).then((t) => t.slice(-400)))) {
          if (!entry) return;
          await ui.goEntry(tt1, entry.id);
        } else {
          await link.click();
          await tt1.getByTestId('stay-form').waitFor({ timeout: 60000 });
          await tt1.settle();
        }
        const card = await ui.textOf(tt1.getByTestId('stay-form'));
        const accused = await ctx.q.count(`SELECT count(*) n FROM "stay_entry_accused" WHERE "entryId" = $1`, [entry.id]);
        s.check('step 4: "Đang hiệu lực", from the case, previous status "Đang điều tra" and its phase, 2 accused, limitation 05/05/2030', /Đang hiệu lực/.test(card) && /Từ Vụ án/.test(card) && /Trạng thái trước: Đang điều tra/.test(card) && /ban đầu/i.test(card) && accused === 2 && entry.d === '2030-05-05', [card.slice(0, 500), accused, entry.d]);
        await tab(tt1, 'limitation');
        s.check('step 4: the screen says 05/05/2030', (await ui.textOf(tt1.getByTestId('limitation-section'))).includes('05/05/2030'), await ui.textOf(tt1.getByTestId('limitation-section')));
        const tabAfter = await B2.caseCells(ctx, cb1, va.id, ['soQuyetDinhTamDinhChi', 'ngayTamDinhChi']);
        s.check('the tab "Vụ án TĐC" has the number and day of the register', tabAfter.soQuyetDinhTamDinhChi === '08/QĐ-TĐC' && /09\/12\/2026|2026-12-09/.test(tabAfter.ngayTamDinhChi ?? ''), tabAfter);

        const endId = await B2.draftAndSubmit(ctx, cb1, va.id, 'DISCONTINUE_SUSPENDED', { number: '06/QĐ-ĐC', date: '2026-12-10', legalBasis: 'hành vi không cấu thành tội phạm' }, async (p) => {
          await ui.pick(p, 'discontinue-ground', 'HANH_VI_KHONG_CAU_THANH_TOI_PHAM');
          await registerGroup(ctx)(p);
        });
        const waiting = await statusLine(ctx, cb1, entry.id);
        const note = await ui.textOf(cb1.getByTestId('pending-action'));
        s.check('step 5: the suspension entry stays "Đang hiệu lực" with "Đang chờ duyệt: <the discontinuation>"', /Đang hiệu lực/.test(waiting) && /Đang chờ duyệt: .*[Đđ]ình chỉ/.test(note), [waiting, note, await B2.alerts(cb1)]);
        s.check('step 6: tt1 approves and executes', !!endId && (await approveAndRun(ctx, tt1, va.id, endId)), await B2.alerts(tt1));
        const moved = await statusLine(ctx, cb1, entry.id);
        const dc = (await B2.entriesOfCaseId(ctx, va.id)).find((e) => e.register === 'DISCONTINUATION');
        s.check('step 6: "Chuyển đình chỉ" with a link to the discontinuation entry', /Chuyển đình chỉ/.test(moved) && (await has(cb1, 'stay-link-continued')) && !!dc, moved);
        if (!dc) return;
        await cb1.getByTestId('stay-link-continued').click();
        await cb1.getByTestId('stay-link-previous').waitFor();
        await cb1.settle();
        const previous = await ui.textOf(cb1.getByTestId('stay-link-previous'));
        const headDc = await ui.textOf(cb1.getByTestId('stay-record-history'));
        await tab(cb1, 'limitation');
        const still = await ui.textOf(cb1.getByTestId('limitation-section'));
        const coloured = await cb1.locator('[data-testid="limitation-section"] [data-level]:not([data-level="NONE"])').count();
        s.check('step 6: "Đang hiệu lực", DC-2026-…, "Sinh từ bản ghi TDC-…", "Còn thời hiệu tới 05/05/2030" without colour, with "Phục hồi"', /Đang hiệu lực/.test(headDc) && /^DC-2026-/.test(dc.code) && previous === `Sinh từ bản ghi ${entry.code}` && still.includes('Còn thời hiệu tới 05/05/2030') && coloured === 0 && (await has(cb1, 'stay-restore')), [dc.code, previous, still.slice(0, 200), coloured]);
        const tabDc = await B2.caseCells(ctx, cb1, va.id, ['soQDDinhChiVuAn']);
        s.check('the case shows the discontinuation decision of the register', tabDc.soQDDinhChiVuAn === '06/QĐ-ĐC', tabDc);

        const doc3 = await B2.uploadDocument(ctx, va.id, 'QĐ 09/QĐ-PH');
        await ui.goEntry(cb1, dc.id, { register: 'dc' });
        await cb1.getByTestId('stay-restore').click();
        await cb1.getByTestId('restore-dialog').waitFor();
        await cb1.getByTestId('restore-decision-number').fill('09/QĐ-PH');
        await cb1.getByTestId('restore-decision-date').fill('2026-12-11');
        await cb1.getByTestId('restore-basis').fill('có căn cứ mới');
        await cb1.getByTestId('btn-restore-confirm').click();
        await cb1.waitForTimeout(800);
        await cb1.settle();
        if (!cb1.url().includes('/governance') && (await cb1.locator('[data-testid="restore-dialog"] a[href*="/governance"]').count())) await cb1.locator('[data-testid="restore-dialog"] a[href*="/governance"]').first().click();
        await cb1.waitForURL(/\/governance/, { timeout: 30000 }).catch(() => {});
        if (!s.check('step 7: the legal action opens', cb1.url().includes(`/cases/${va.id}/governance`), [cb1.url(), await ui.textOf(cb1.getByTestId('restore-dialog'))])) return;
        await cb1.waitForFunction(() => document.querySelector('[aria-label="Phiên bản quy tắc đã công bố"]')?.value, null, { timeout: 30000 }).catch(() => {});
        await cb1.settle();
        const prefilled = [await B2.byLabel(cb1, 'Số quyết định').inputValue(), await B2.byLabel(cb1, 'Ngày quyết định').inputValue()];
        s.check('step 7: the number and day are filled in already', prefilled[0] === '09/QĐ-PH' && prefilled[1] === '2026-12-11', prefilled);
        await B2.fillDecision(cb1, { number: '09/QĐ-PH', date: '2026-12-11', legalBasis: 'có căn cứ mới', doc: doc3 });
        await registerGroup(ctx)(cb1);
        // The published rule computes the new deadline from facts only a person can state: without them nothing is filed.
        await B2.byLabel(cb1, 'Ngày phục hồi thực tế').fill('2026-12-11');
        await B2.byLabel(cb1, 'Chất lượng ngày phục hồi thực tế').selectOption('VERIFIED');
        await B2.byLabel(cb1, 'Mức độ nghiêm trọng').selectOption('NGHIEM_TRONG');
        await cb1.settle();
        // "Phục hồi" of the register may leave a draft behind: it is saved again with the source document, else a new one.
        let backId = (await B2.requestsOf(ctx, va.id)).find((r) => r.status === 'DRAFT')?.id;
        if (backId) await B2.pressAndWait(cb1, 'Lưu sửa dự thảo và hủy phê duyệt cũ');
        else backId = await B2.saveDraft(ctx, cb1, va.id);
        if (!s.check('step 7: it is submitted', !!backId, await B2.alerts(cb1))) return;
        await B2.submitDraft(ctx, cb1, backId);
        s.check('step 7: the action waits for its review', (await B2.requestsOf(ctx, va.id)).find((r) => r.id === backId)?.status === 'SUBMITTED', await B2.alerts(cb1));
        const pendingDc = await statusLine(ctx, cb1, dc.id, 'dc');
        s.check('step 7: the discontinuation entry stays "Đang hiệu lực" with the waiting label', /Đang hiệu lực/.test(pendingDc) && /Đang chờ duyệt/.test(await ui.textOf(cb1.getByTestId('pending-action'))), [pendingDc, await ui.textOf(cb1.getByTestId('pending-action'))]);
        s.check('step 8: tt1 approves and executes', await approveAndRun(ctx, tt1, va.id, backId), await B2.alerts(tt1));
        const state = await ctx.q.one(`SELECT "status"::text AS status, "investigationPhase"::text AS phase FROM "cases" WHERE "id" = $1`, [va.id]);
        const restoredDc = await statusLine(ctx, cb1, dc.id, 'dc');
        const oldStays = await statusLine(ctx, cb1, entry.id);
        s.check('step 8: the case is "Đang điều tra" in the restoration phase; DC "Đã phục hồi"; the old entry stays "Chuyển đình chỉ"', state.status === 'DANG_DIEU_TRA' && state.phase === 'RESTORED' && /Đã phục hồi/.test(restoredDc) && /Chuyển đình chỉ/.test(oldStays), [state, restoredDc, oldStays]);

        // The second case: suspended, its limitation over.
        const het = await B2.governedCase(ctx, '1205HET', { status: 'TAM_DINH_CHI', severity: 'IT_NGHIEM_TRONG', occurredOn: '2021-06-01' });
        const gone = await B2.newEntry(ctx, '1205HET', { case: het.id, severity: 'IT_NGHIEM_TRONG', occurredOn: '2021-06-01', D: '2026-06-01', previous: 'DANG_DIEU_TRA', accused: [['Ngô Văn Hết', 1990]] });
        await ui.goList(cb1, 'tdc');
        await cb1.getByTestId('tab-CASE').click();
        await ui.listReady(cb1);
        await cb1.getByTestId('stay-card-expired').click();
        await ui.listReady(cb1);
        if (!s.check('step 9: the entry is under "Đã hết thời hiệu"', await findRow(ctx, cb1, gone.id), cb1.url())) return;
        await clickRow(cb1, gone.id);
        const words = await ui.bodyText(cb1);
        s.check('step 9: "Ghi nhận hết thời hiệu" is offered; instead of "Phục hồi" the sentence about who may', (await has(cb1, 'stay-recognise-expiry')) && !(await has(cb1, 'stay-restore')) && words.includes('Đã hết thời hiệu; muốn phục hồi phải có người có quyền sửa thời hiệu (kèm lý do) trước'), words.slice(0, 500));
        const doc4 = await B2.uploadDocument(ctx, het.id, 'QĐ 35/QĐ');
        const doc5 = await B2.uploadDocument(ctx, het.id, 'QĐ 10/QĐ-ĐC');
        await cb1.getByTestId('stay-recognise-expiry').click();
        await cb1.getByTestId('expiry-decision-number').fill('35/QĐ');
        await cb1.getByTestId('expiry-decision-date').fill('2026-12-11');
        if (await has(cb1, 'expiry-result-trigger')) await chooseFirst(cb1, 'expiry-result');
        await cb1.getByTestId('expiry-confirm').click();
        await cb1.waitForTimeout(800);
        await cb1.settle();
        if (await has(cb1, 'expiry-open-action')) await cb1.getByTestId('expiry-open-action').click();
        await cb1.waitForURL(/\/governance/, { timeout: 30000 }).catch(() => {});
        if (!s.check('step 10: the legal action opens', cb1.url().includes(`/cases/${het.id}/governance`), [cb1.url(), await ui.textOf(cb1.getByTestId('expiry-error'))])) return;
        await cb1.waitForFunction(() => document.querySelector('[aria-label="Phiên bản quy tắc đã công bố"]')?.value, null, { timeout: 30000 }).catch(() => {});
        await cb1.settle();
        const act = async (number, doc) => {
          await B2.fillDecision(cb1, { number, date: '2026-12-11', doc });
          const evaluation = B2.byLabel(cb1, 'Kết quả đánh giá hết thời hạn');
          if (await evaluation.count()) await evaluation.selectOption('EXPIRED_VERIFIED');
          await registerGroup(ctx, { team: B.t1(ctx), officer: B.fullName(ctx, 'cb1') })(cb1);
          // The recognition leaves a draft, which is saved again with the source document; otherwise a new one.
          let id = (await B2.requestsOf(ctx, het.id)).find((r) => r.status === 'DRAFT')?.id;
          if (id) await B2.pressAndWait(cb1, 'Lưu sửa dự thảo và hủy phê duyệt cũ');
          else id = await B2.saveDraft(ctx, cb1, het.id);
          if (id) await B2.submitDraft(ctx, cb1, id);
          return id;
        };
        const review = await act('35/QĐ', doc4);
        s.check('step 10: tt1 approves and executes REVIEW_EXPIRY', !!review && (await approveAndRun(ctx, tt1, het.id, review)), await B2.alerts(tt1));
        const marked = await statusLine(ctx, cb1, gone.id);
        const confirmed = await ui.bodyText(cb1);
        const dcBefore = (await B2.entriesOfCaseId(ctx, het.id)).filter((e) => e.register === 'DISCONTINUATION').length;
        s.check('step 10: still "Đang hiệu lực" with "Đã xác nhận hết thời hiệu"; the case "Tạm đình chỉ"; nothing discontinued yet', /Đang hiệu lực/.test(marked) && /Đã xác nhận hết thời hiệu/.test(confirmed) && (await B2.caseStatusOf(ctx, het.id)) === 'TAM_DINH_CHI' && dcBefore === 0, [marked, dcBefore]);
        await B2.goLegal(ctx, cb1, het.id);
        await B2.chooseAction(cb1, 'DISCONTINUE_EXPIRED');
        const end = await act('10/QĐ-ĐC', doc5);
        s.check('step 11: tt1 approves and executes DISCONTINUE_EXPIRED', !!end && (await approveAndRun(ctx, tt1, het.id, end)), await B2.alerts(tt1));
        const closed = await statusLine(ctx, cb1, gone.id);
        s.check('step 11: the case "Đình chỉ", the suspension entry "Chuyển đình chỉ"', (await B2.caseStatusOf(ctx, het.id)) === 'DINH_CHI' && /Chuyển đình chỉ/.test(closed), [closed, await B2.caseStatusOf(ctx, het.id)]);
        if (await has(cb1, 'stay-link-continued')) {
          await cb1.getByTestId('stay-link-continued').click();
          await cb1.getByTestId('stay-link-previous').waitFor();
          await cb1.settle();
        }
        const final = await ui.bodyText(cb1);
        s.check('step 11: the discontinuation entry says "Đã hết thời hiệu" and has no "Phục hồi"', /Đã hết thời hiệu/.test(final) && !(await has(cb1, 'stay-restore')), final.slice(0, 500));
      });
    },
  },

  'SDC-12-06': {
    last: true,
    run: async (s, ctx) => {
      const { ui } = ctx;
      const DEFAULTS = { CANH_BAO_THOI_HIEU_XANH_THANG: '12', CANH_BAO_THOI_HIEU_VANG_THANG: '6', CANH_BAO_THOI_HIEU_DO_THANG: '3', KY_RA_SOAT_THANG: '1' };
      const t10 = ui.L.TEAMS.t10.id;
      const configOf = async () => {
        const rows = data(await ctx.call('qt', 'GET', '/authz/teams'));
        const row = (Array.isArray(rows) ? rows : (rows?.items ?? [])).find((r) => r.teamId === t10);
        return row ? { ...row, mode: row.config?.mode } : null;
      };
      const before = await configOf();
      await ctx.pg.query(`UPDATE "directories" SET "name" = "name" || ' (cũ ' || substr("id", 1, 6) || ')', "isActive" = false WHERE "type" = 'STAY_FILE_STATUS' AND "name" = 'Đang cho mượn'`);
      const green = await B2.newEntry(ctx, '1206X', { severity: 'IT_NGHIEM_TRONG', occurredOn: '2022-08-15', D: '2027-08-15' });
      const wrong = await B2.newEntry(ctx, '1206N', { source: 'MANUAL', status: 'EXPIRED', severity: 'IT_NGHIEM_TRONG', occurredOn: '2020-01-01', D: '2025-01-01', reviews: ['2026-05-04', '2026-06-04'] });
      const qt = await ctx.page('qt');
      try {
        await qt.goto(`${ui.WEB}/admin/settings`);
        await ui.shows(qt.getByTestId('stay-setting-KY_RA_SOAT_THANG'), 90000);
        await qt.settle(800);
        const block = await ui.textOf(qt.getByTestId('stay-settings-section'));
        const cells = await qt.locator('[data-testid^="stay-setting-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').slice('stay-setting-'.length)));
        const wanted = ['NAM_THOI_HIEU_IT_NGHIEM_TRONG', 'NAM_THOI_HIEU_NGHIEM_TRONG', 'NAM_THOI_HIEU_RAT_NGHIEM_TRONG', 'NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG', 'CANH_BAO_THOI_HIEU_XANH_THANG', 'CANH_BAO_THOI_HIEU_VANG_THANG', 'CANH_BAO_THOI_HIEU_DO_THANG', 'KY_RA_SOAT_THANG', 'NHAC_LAI_HET_THOI_HIEU_NGAY', 'HAN_HUY_PHUC_HOI_NGAY'];
        s.check('step 1: four year cells, three thresholds, review period, reminder days, undo period; no deadline after restoration', wanted.every((k) => cells.includes(k)) && cells.length === wanted.length && !/sau phục hồi.*(ngày|hạn)/i.test(block.replace(/huỷ phục hồi|hủy phục hồi/gi, '')), [cells, block.slice(0, 500)]);
        await qt.getByTestId('stay-setting-CANH_BAO_THOI_HIEU_XANH_THANG').fill('18');
        await qt.getByTestId('stay-setting-CANH_BAO_THOI_HIEU_VANG_THANG').fill('9');
        const settingsButton = (name) => qt.getByTestId('stay-settings-section').getByRole('button', { name, exact: true });
        await settingsButton('Lưu cài đặt sổ').click();
        await ui.shows(settingsButton('Lưu thay đổi'), 60000);
        const announced = await ui.textOf(qt.getByRole('alertdialog'));
        s.check('step 2: before saving the screen says how many entries change level', /\d+[^.]*(bản ghi)/.test(announced), announced);
        await settingsButton('Lưu thay đổi').click();
        await ui.shows(qt.getByTestId('stay-settings-section').getByText(/Đã lưu/), 120000);
        s.check('step 2: "Đã lưu"', (await qt.getByTestId('stay-settings-section').getByText(/Đã lưu/).count()) > 0, await ui.textOf(qt.getByTestId('stay-settings-section')));
        const cell = await T.cellOf(ctx, qt, green);
        s.check('step 3: R-XANH is yellow at the first reading', cell.level === 'YELLOW', cell);
        await ui.goList(qt, 'tdc');
        const soon = digits(await ui.textOf(qt.getByTestId('stay-card-expiringSoon')));
        await qt.getByTestId('stay-card-expiringSoon').click();
        // The list is read only after the card is the chosen filter and the list drawn for it is not busy.
        await qt.waitForFunction(() => document.querySelector('[data-testid="stay-card-expiringSoon"]')?.getAttribute('aria-pressed') === 'true', null, { timeout: 30000 });
        await qt.waitForTimeout(250);
        await ui.listReady(qt);
        const opened = await ui.total(qt);
        s.check('step 3: the card agrees with the list it opens', opened === soon, [soon, opened]);

        await qt.goto(`${ui.WEB}/danh-muc`);
        await qt.getByTestId('directories-page').waitFor({ timeout: 90000 });
        await qt.settle();
        await qt.getByRole('button', { name: /Tình trạng hồ sơ/ }).first().click();
        await qt.settle();
        const listed = await ui.bodyText(qt);
        s.check('step 4: the three loaded values', ['Kiểm diện', 'Chưa kiểm diện', 'Mất'].every((n) => listed.includes(n)), listed.slice(0, 500));
        await qt.getByTestId('btn-add-directory').click();
        const dialog = qt.getByRole('dialog');
        await dialog.locator('select').first().selectOption('STAY_FILE_STATUS');
        await dialog.locator('#dir-field-code').fill(`CM${ui.uniq()}`);
        await dialog.locator('#dir-field-name').fill('Đang cho mượn');
        await dialog.getByRole('button', { name: /^(Thêm mới|Lưu|Tạo|Cập nhật)/ }).last().click();
        await qt.settle(800);
        s.check('step 4: the new value is saved', (await ctx.q.count(`SELECT count(*) n FROM "directories" WHERE "type" = 'STAY_FILE_STATUS' AND "name" = 'Đang cho mượn' AND "isActive"`)) === 1, await ui.textOf(dialog));
        await ui.goEntry(qt, green.id, { edit: true });
        await tab(qt, 'general');
        if (!(await qt.getByTestId('stay-fileStatusId-trigger').isVisible())) await tab(qt, 'decision');
        await qt.getByTestId('stay-fileStatusId-trigger').click();
        const search = qt.getByTestId('stay-fileStatusId-search');
        if (await search.count()) await search.fill('muon');
        await qt.settle(500);
        const offered = (await qt.locator('[data-testid^="stay-fileStatusId-option-"]').allInnerTexts()).map(ui.clean);
        s.check('step 5: typing "muon" offers "Đang cho mượn"', offered.some((o) => o === 'Đang cho mượn'), offered);
        await qt.keyboard.press('Escape');

        await qt.goto(`${ui.WEB}/admin/phan-quyen?tab=teams&team=${t10}`);
        await qt.getByTestId('team-config-panel').waitFor({ timeout: 90000 });
        await qt.settle(1000);
        await qt.getByTestId('team-mode-EXPLICIT').check();
        await qt.getByTestId('team-member-template').selectOption({ label: 'Sổ: cán bộ' });
        await qt.getByTestId('team-reason').fill('UAT hành trình sáu: gán mẫu cho tổ 10');
        await qt.getByTestId('team-save').click();
        // A team takes one template per role and the new one replaces the old (decision QĐ-16), so the screen first says what the
        // team loses and nothing is written until it is confirmed. The administrator of this journey confirms knowingly: the
        // lines the confirmation shows are read and checked, the register rights are not among what is lost, then it is confirmed.
        const lossConfirm = qt.getByTestId('loss-confirm');
        await ui.shows(lossConfirm, 60000);
        const lossLines = (await qt.locator('[data-testid^="loss-permission-"]').allInnerTexts()).map(ui.clean);
        s.check('step 6: before saving, the screen names what the team loses, and the register rights are not among them', lossLines.length > 0 && !lossLines.some((l) => /Sổ|đình chỉ/i.test(l)), lossLines);
        await lossConfirm.click();
        await qt.settle(1500);
        const saved = await ui.bodyText(qt);
        s.check('step 6: the screen says the template is given', (await configOf())?.mode === 'EXPLICIT' && /Đã (lưu|gán|cập nhật|áp dụng)/.test(saved), saved.slice(-500));
        await qt.goto(`${ui.WEB}/admin/phan-quyen?tab=lookup&user=${ui.L.userId('kq')}`);
        await qt.getByTestId('lookup-resource-suspensionEntries').waitFor({ timeout: 30000 });
        const lines = await ui.textOf(qt.getByTestId('lookup-resource-suspensionEntries'));
        s.check('step 7: the lookup of kq says "Xem: Cả tổ" from the template of T10', /Cả tổ/.test(lines) && lines.includes('Sổ: cán bộ') && lines.includes(ui.L.TEAMS.t10.name), lines);

        const count = () => ctx.q.count(`SELECT count(*) n FROM "stay_entries"`);
        const legacy = () => ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "source" = 'LEGACY'`);
        const lacking = async (table, column, status, register) =>
          ctx.q.count(
            `SELECT count(*) n FROM "${table}" r WHERE r."status"::text = $1 AND r."deletedAt" IS NULL
               AND NOT EXISTS (SELECT 1 FROM "stay_entries" e WHERE e."${column}" = r."id" AND e."register"::text = $2 AND e."status" = 'ACTIVE')`,
            [status, register],
          );
        const expected = {
          incidents: await lacking('incidents', 'incidentId', 'TAM_DINH_CHI', 'SUSPENSION'),
          cases: await lacking('cases', 'caseId', 'TAM_DINH_CHI', 'SUSPENSION'),
          ended: await lacking('cases', 'caseId', 'DINH_CHI', 'DISCONTINUATION'),
        };
        const rowsBefore = [await count(), await legacy()];
        const dry = await J.napSo(ctx.db, []);
        const printed = String(dry.out);
        const reported = (label) => Number(new RegExp(`${label}[^\\n]*\\): (\\d+)`).exec(printed)?.[1] ?? -1);
        s.adapter('the run database holds more suspended records than the sample set: the counts the dry run must report were read by SQL');
        s.check('step 8: the dry run says how many entries of each kind it would make', dry.code === 0 && reported('Vụ việc Tạm đình chỉ') === expected.incidents && reported('Vụ án Tạm đình chỉ') === expected.cases && reported('Vụ án Đình chỉ') === expected.ended, [expected, printed.slice(0, 900)]);
        s.check('step 8: it says what is missing, shows sample rows, and that no limitation exists until a classification is given', /thiếu số QĐ \d+, thiếu ngày QĐ \d+, thiếu phân loại \d+/.test(printed) && /dòng mẫu:/.test(printed) && /chưa có thời hiệu cho tới khi bổ sung phân loại/.test(printed), printed.slice(0, 1500));
        s.check('step 8: nothing was written', JSON.stringify([await count(), await legacy()]) === JSON.stringify(rowsBefore), [rowsBefore, await count(), await legacy()]);

        await ui.goEntry(qt, wrong.id);
        await qt.getByTestId('stay-purge').click();
        await qt.getByTestId('stay-purge-code').waitFor();
        const warning = await ui.bodyText(qt);
        s.check('step 9: the confirmation names the code and "2 lần rà soát"', warning.includes(wrong.code) && /2 lần rà soát/.test(warning), warning.slice(-600));
        await qt.getByTestId('stay-purge-code').fill(`${wrong.code.slice(0, -1)}X`);
        if (await qt.getByTestId('stay-purge-confirm').isEnabled()) await qt.getByTestId('stay-purge-confirm').click();
        await qt.settle(800);
        const refusedWords = await ui.bodyText(qt);
        s.check('step 9: a wrong code gives an error by the cell and the entry stays', !!(await entryRow(ctx, wrong.id)) && /không khớp|không đúng|gõ lại|chưa đúng/i.test(refusedWords), refusedWords.slice(-500));
        await qt.getByTestId('stay-purge-code').fill(wrong.code);
        await qt.getByTestId('stay-purge-confirm').click();
        await ui.shows(qt.getByTestId('stay-list-notice'), 30000);
        const notice = await ui.textOf(qt.getByTestId('stay-list-notice'));
        s.check('step 9: with the right code it is deleted, back on the list', /[Đđ]ã xoá/.test(notice) && !(await entryRow(ctx, wrong.id)), notice);
        await ui.goList(qt, 'tdc');
        await B2.registerSearch(ctx, qt, wrong.code);
        await B2.allStatuses(ctx, qt);
        s.check('step 9: it is found under no status', (await ui.rows(qt).count()) === 0, (await ui.table(qt)).rows.length);

        const t10Entries = await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "assignedTeamId" = $1`, [t10]);
        const kq = await ctx.page('kq');
        await ui.goList(kq, 'tdc');
        const nav = await ui.bodyText(kq);
        const menu = await B.registerMenu(ctx, kq);
        s.check('step 10: kq sees the menu group with its two entries', /Tạm đình chỉ\s*[–-]\s*Đình chỉ/i.test(menu) && menu.includes('Sổ tạm đình chỉ') && menu.includes('Sổ đình chỉ'), menu);
        if (t10Entries === 0) s.check('step 10: the register of T10 is empty and says "chưa có bản ghi"', (await ui.rows(kq).count()) === 0 && /chưa có bản ghi/i.test(nav), nav.slice(-400));
        else s.note(`T10 already holds ${t10Entries} entries of earlier scenarios in this run database: the empty state was not looked at`);
      } finally {
        await ctx.call('qt', 'PUT', '/stay-register/settings', { values: DEFAULTS }).then((r) => (r.status >= 300 ? console.log(`settings not restored: ${said(r)}`) : null));
        const now = await configOf();
        const wanted = before?.mode ?? 'INHERIT';
        if (now && (now.mode ?? 'INHERIT') !== wanted) await ctx.call('qt', 'PUT', `/authz/teams/${t10}`, { mode: wanted, overrides: [], expectedRevision: now.revision, reason: 'UAT trả lại tổ 10' });
      }
    },
  },
};

module.exports = {
  PREPARE: B.ownNamesUnique,
  SCENARIOS,
  // The fault: every review is stored under a day long past, so the reviews of J-01 and J-03 must go red.
  SEEDED_FAULT: {
    break: async (ctx) => {
      await ctx.pg.query(`CREATE OR REPLACE FUNCTION uat_b3_old_review() RETURNS trigger AS $$ BEGIN NEW."reviewedOn" := DATE '2020-01-01'; RETURN NEW; END $$ LANGUAGE plpgsql`);
      await ctx.pg.query(`CREATE TRIGGER uat_b3_old_review BEFORE INSERT ON "stay_entry_reviews" FOR EACH ROW EXECUTE FUNCTION uat_b3_old_review()`);
    },
    restore: async (ctx) => {
      await ctx.pg.query(`DROP TRIGGER IF EXISTS uat_b3_old_review ON "stay_entry_reviews"`);
      await ctx.pg.query(`DROP FUNCTION IF EXISTS uat_b3_old_review()`);
    },
  },
};
