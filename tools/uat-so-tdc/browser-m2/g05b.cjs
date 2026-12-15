/**
 * Group 05, settings, alerts and reviews (uat/approved/05-thoi-hieu-canh-bao-ra-soat, SDC-05-12 to 05-30). Expected
 * values come from the scenario text and the SPEC. The alert job has no screen: it is run as its cron runs it, with
 * the instant of the scenario, and the bells are then read on screen.
 */
const B = require('./lane-b2-lib.cjs');
const R = require('./lane-b2-restore.cjs');
const T = require('./lane-b2-limit.cjs');
const H = require('./list-helpers.cjs');
const J = require('../m2-jobs.cjs');

const DEFAULTS = {
  NAM_THOI_HIEU_IT_NGHIEM_TRONG: '5',
  NAM_THOI_HIEU_NGHIEM_TRONG: '10',
  NAM_THOI_HIEU_RAT_NGHIEM_TRONG: '15',
  NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG: '20',
  CANH_BAO_THOI_HIEU_XANH_THANG: '12',
  CANH_BAO_THOI_HIEU_VANG_THANG: '6',
  CANH_BAO_THOI_HIEU_DO_THANG: '3',
  KY_RA_SOAT_THANG: '1',
  NHAC_LAI_HET_THOI_HIEU_NGAY: '7',
  HAN_HUY_PHUC_HOI_NGAY: '7',
};
const thresholds = (green, yellow, red) => ({ CANH_BAO_THOI_HIEU_XANH_THANG: green, CANH_BAO_THOI_HIEU_VANG_THANG: yellow, CANH_BAO_THOI_HIEU_DO_THANG: red });
const NOON = '2026-12-12T07:00:00+07:00';
const LEVEL_WORD = /Đỏ|Vàng|Xanh|Đã hết/;

const stored = async (ctx) => {
  const res = await ctx.call('qt', 'GET', '/stay-register/settings');
  const body = res.body?.data ?? res.body;
  return Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v)]));
};
const restoreDefaults = (ctx) => ctx.call('qt', 'PUT', '/stay-register/settings', { values: DEFAULTS });

async function openSettings(ctx, page) {
  await page.goto(`${ctx.ui.WEB}/admin/settings`);
  await ctx.ui.shows(ctx.ui.tid(page, 'stay-setting-KY_RA_SOAT_THANG'), 90000);
  await page.settle(500);
}
const cellsOf = async (ctx, page) => Object.fromEntries(await Promise.all(Object.keys(DEFAULTS).map(async (k) => [k, await ctx.ui.tid(page, `stay-setting-${k}`).inputValue()])));
const settingsButton = (ctx, page, name) => ctx.ui.tid(page, 'stay-settings-section').getByRole('button', { name, exact: true });
async function typeSettings(ctx, page, values) {
  for (const [key, value] of Object.entries(values)) await ctx.ui.tid(page, `stay-setting-${key}`).fill(value);
}
/** "Lưu cài đặt sổ", then the confirmation when the block announces an impact. Returns the announced words. */
async function saveSettings(ctx, page) {
  await settingsButton(ctx, page, 'Lưu cài đặt sổ').click();
  const confirm = settingsButton(ctx, page, 'Lưu thay đổi');
  await ctx.ui.shows(confirm.or(ctx.ui.tid(page, 'stay-settings-section').getByText(/Đã lưu|không có gì để lưu|Sửa các ô/)).first(), 60000);
  let announced = '';
  if (await confirm.count()) {
    announced = await ctx.ui.textOf(page.getByRole('alertdialog'));
    await confirm.click();
    await ctx.ui.shows(ctx.ui.tid(page, 'stay-settings-section').getByText(/Đã lưu/).first(), 120000);
  }
  return announced;
}

/** Entries of R-DO kind that have just turned red for the job of `NOON` (limitation day 12/03/2027). */
const turningRed = (ctx, tag, over = {}) => B.newEntry(ctx, tag, { severity: 'IT_NGHIEM_TRONG', occurredOn: '2022-03-12', D: '2027-03-12', ...over });

const lockedOfficer = async (ctx) => {
  await ctx.pg.query(
    `INSERT INTO "users" ("id","username","email","passwordHash","roleId","isActive","twoFaSetupRequired","firstName","lastName","phone","updatedAt")
     SELECT 'uat-u-khoa','uat_khoa','khoa@uat.local',"passwordHash","roleId",false,false,'Khoá','Lê Văn','0900000000',now() FROM "users" WHERE "id" = $1
     ON CONFLICT ("id") DO NOTHING`,
    [ctx.ui.L.userId('cb1')],
  );
  return 'khoa';
};

async function record(ctx, page, { conclusion = 'Tiếp tục TĐC', content, period, day } = {}) {
  const { ui } = ctx;
  await ui.shows(ui.tid(page, 'review-reviewed-on'));
  if (day !== undefined) await ui.tid(page, 'review-reviewed-on').fill(day);
  if (period) await ui.pick(page, 'review-period', period);
  if (conclusion) await ui.pickTyped(page, 'review-conclusion', '', conclusion);
  if (content !== undefined) await ui.tid(page, 'review-content').fill(content);
  await ui.tid(page, 'review-dialog-confirm').click();
  await page.waitForTimeout(600);
  await page.settle();
  return (await ui.tid(page, 'review-dialog-done').count()) ? ui.textOf(ui.tid(page, 'review-dialog-done')) : null;
}
const closeReview = async (ctx, page) => {
  if (await ctx.ui.tid(page, 'review-dialog-close').count()) await ctx.ui.tid(page, 'review-dialog-close').click();
  else if (await ctx.ui.tid(page, 'review-dialog-cancel').count()) await ctx.ui.tid(page, 'review-dialog-cancel').click();
  await page.settle(500);
};
async function openReview(ctx, page, id) {
  await R.open(ctx, page, id);
  await B.entryTab(page, 'limitation');
  await ctx.ui.tid(page, 'review-record').click();
  await ctx.ui.shows(ctx.ui.tid(page, 'review-reviewed-on'));
  await page.settle(500);
}
const reviewsOf = async (ctx, id) => (await ctx.pg.query(`SELECT "id", to_char("reviewedOn",'YYYY-MM-DD') AS day, "period"::text AS period, "content", "createdById", "correctsReviewId" FROM "stay_entry_reviews" WHERE "entryId" = $1 ORDER BY "createdAt", "id"`, [id])).rows;
const reviewRows = async (ctx, page) => {
  await B.entryTab(page, 'limitation');
  await ctx.ui.shows(ctx.ui.tid(page, 'review-list').or(ctx.ui.tid(page, 'review-list-empty')).first());
  return (await page.locator('[data-testid="review-row"]').allInnerTexts()).map(ctx.ui.clean);
};

/** The codes a list filtered to one tag shows. */
async function listedIds(ctx, page, tag, narrow) {
  await ctx.ui.goList(page, 'tdc');
  await B.registerSearch(ctx, page, tag);
  if (narrow) await narrow();
  return (await ctx.ui.allRows(page)).map((r) => r.id);
}

const SCENARIOS = {
  'SDC-05-12': {
    last: true,
    run: async (s, ctx) => {
      const { ui } = ctx;
      await restoreDefaults(ctx);
      const green = await B.linkedIncident(ctx, '0512X', { severity: 'IT_NGHIEM_TRONG', occurredOn: '2022-08-15', D: '2027-08-15' });
      const hand = await B.newEntry(ctx, '0512T', { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08', D: '2030-03-08', mode: 'MANUAL' });
      const auto = await B.linkedIncident(ctx, '0512A', { severity: 'IT_NGHIEM_TRONG', occurredOn: '2022-10-10', D: '2027-10-10' });
      await ctx.pg.query(`UPDATE "incidents" SET "ngayHetThoiHieuVV" = '2027-10-10' WHERE "id" = $1`, [auto.id]);
      const qt = await ctx.page('qt');
      const reader = await ctx.page('tt1');
      try {
        const first = await T.cellOf(ctx, reader, green.entry);
        s.check('precondition: R-XANH is green', first.level === 'GREEN', first);
        await openSettings(ctx, qt);
        await typeSettings(ctx, qt, thresholds('18', '9', '3'));
        await saveSettings(ctx, qt);
        const said = await ui.textOf(ui.tid(qt, 'stay-settings-section'));
        s.check('saving says "Đã lưu"', /Đã lưu/.test(said), said.slice(-200));
        const next = await T.cellOf(ctx, reader, green.entry);
        s.check('R-XANH reads "Vàng" at the very next read', next.level === 'YELLOW' && /Vàng/.test(next.text), next);
        const matches = async (when) => {
          await ui.goList(reader, 'tdc');
          const card = await H.cardNumber(ctx, reader, 'expiringSoon');
          await H.cardClick(ctx, reader, 'expiringSoon');
          const total = (await ui.pager(reader)).total ?? (await ui.table(reader)).rows.length;
          s.check(`${when}: the card "Sắp hết thời hiệu" equals the list it opens`, card === total, [card, total]);
        };
        await matches('after the thresholds');
        await openSettings(ctx, qt);
        await typeSettings(ctx, qt, { NAM_THOI_HIEU_IT_NGHIEM_TRONG: '6' });
        await saveSettings(ctx, qt);
        const moved = await T.cellOf(ctx, reader, auto.entry);
        s.check('the computed entry reads 10/10/2028 at the very next read', moved.text.includes('10/10/2028'), moved.text);
        const incident = (await ctx.q.one(`SELECT to_char("ngayHetThoiHieuVV",'YYYY-MM-DD') d FROM "incidents" WHERE "id" = $1`, [auto.id])).d;
        s.check('the day on its incident moved too', incident === '2028-10-10', incident);
        const kept = await T.cellOf(ctx, reader, hand);
        s.check('the day set by hand stays 08/03/2030', kept.text.includes('08/03/2030'), kept.text);
        await matches('after the years');
        await openSettings(ctx, qt);
        await typeSettings(ctx, qt, { ...thresholds('12', '6', '3'), NAM_THOI_HIEU_IT_NGHIEM_TRONG: '5' });
        await saveSettings(ctx, qt);
        const back = [await T.cellOf(ctx, reader, green.entry), await T.cellOf(ctx, reader, auto.entry)];
        s.check('with the old settings the entries are back to their level and day', back[0].level === 'GREEN' && back[1].text.includes('10/10/2027'), back.map((c) => [c.level, c.text]));
      } finally {
        await restoreDefaults(ctx);
      }
    },
  },

  'SDC-05-13': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const entry = await turningRed(ctx, '0513');
      const page = await ctx.page('cb1');
      const first = await T.cellOf(ctx, page, entry);
      s.check('precondition: yellow on the standard date', first.level === 'YELLOW', first);
      const who = ['cb1', 'tt1', 'cb2', 'tt2', 'ld'];
      const counts = async () => Object.fromEntries(await Promise.all(who.map(async (w) => [w, await T.bellsAbout(ctx, w, entry)])));
      await T.alertJob(ctx, NOON, [entry.id]);
      const one = await counts();
      s.check('cb1 and tt1 have exactly one bell about it', one.cb1 === 1 && one.tt1 === 1, one);
      for (const w of ['cb1', 'tt1']) {
        const p = await ctx.page(w);
        await ui.goList(p, 'tdc');
        const items = (await T.openBell(ctx, p)).filter((t) => t.includes(entry.code));
        s.check(`the bell of ${w} shows one notice with the code and "Đỏ"`, items.length === 1 && /Đỏ/.test(items[0]), items);
      }
      await T.alertJob(ctx, NOON, [entry.id]);
      await T.alertJob(ctx, '2026-12-12T15:00:00+07:00', [entry.id]);
      const again = await counts();
      s.check('two more runs the same day add nothing', again.cb1 === 1 && again.tt1 === 1, again);
      s.check('cb2, tt2 and ld have none', again.cb2 === 0 && again.tt2 === 0 && again.ld === 0, again);
      s.adapter('the alert job was run as its cron runs it, with the instant of the scenario; the counts of cb2, tt2 and ld were read by SQL');
    },
  },

  'SDC-05-15': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const a = await turningRed(ctx, '0515A');
      const b = await turningRed(ctx, '0515B');
      await T.alertJob(ctx, NOON, [a.id, b.id]);
      const page = await ctx.page('cb1');
      await ui.goList(page, 'tdc');
      const unread = await T.badge(ctx, page);
      const items = await T.openBell(ctx, page);
      for (const entry of [a, b]) {
        const item = items.find((t) => t.includes(entry.code));
        s.check(`the notice of ${entry.code} names the code and the level in words`, !!item && /Đỏ/.test(item), item ?? items.slice(0, 3));
      }
      await T.bellItem(page, a.code).click();
      await ui.shows(ui.tid(page, 'stay-form'), 60000);
      await page.settle();
      s.check('clicking the first opens the form of the first', page.url().endsWith(`/so-tam-dinh-chi/${a.id}`), page.url());
      await page.locator('[data-testid="btn-back"]').first().click();
      await ui.listReady(page);
      s.check('the form leads back to the suspension register', new URL(page.url()).pathname.endsWith('/so-tam-dinh-chi'), page.url());
      await T.openBell(ctx, page);
      await T.bellItem(page, b.code).click();
      await page.waitForURL((u) => String(u).includes(b.id), { timeout: 60000 }).catch(() => {});
      await ui.shows(ui.tid(page, 'stay-form'), 60000);
      s.check('clicking the second opens the second', page.url().endsWith(`/so-tam-dinh-chi/${b.id}`), page.url());
      await page.settle(800);
      const left = await T.badge(ctx, page);
      s.check('the two are marked read and the number on the bell is down by 2', (await T.noticesOf(ctx, 'cb1')).filter((n) => [a.id, b.id].includes(n.metadata?.entryId)).every((n) => n.isRead) && left === unread - 2, [unread, left]);
    },
  },

  'SDC-05-16': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const va = await B.newCase(ctx, '0516HC', { status: 'TAM_DINH_CHI', restricted: true });
      // As for VA-HC of the sample: tt1 reads it by an explicit grant, cb1 has none.
      await ctx.pg.query(`INSERT INTO "case_governance_grants" ("id","caseId","granteeId","capabilities","startsAt","createdById") VALUES ($1,$2,$3,$4,'2026-01-01',$5)`, [`uat-grant-${B.uniq()}`, va.id, ui.L.userId('tt1'), JSON.stringify(['read_sensitive']), ui.L.userId('qt')]);
      const entry = await turningRed(ctx, '0516', { case: va.id, previous: 'DANG_DIEU_TRA' });
      await T.alertJob(ctx, NOON, [entry.id]);
      s.check('cb1 has no bell about it', (await T.bellsAbout(ctx, 'cb1', entry)) === 0, await T.bellsAbout(ctx, 'cb1', entry));
      s.check('tt1 has exactly one', (await T.bellsAbout(ctx, 'tt1', entry)) === 1, await T.bellsAbout(ctx, 'tt1', entry));
      const cb1 = await ctx.page('cb1');
      await ui.goList(cb1, 'tdc');
      const items = await T.openBell(ctx, cb1);
      s.check('the bell of cb1 shows nothing of it', !items.some((t) => t.includes(entry.code) || t.includes(va.code)), items.filter((t) => t.includes(entry.code)));
      await cb1.goto(`${ui.WEB}/thong-bao`);
      await cb1.settle(800);
      s.check('nor does any page cb1 reads it from', !(await T.pageWords(cb1)).includes(entry.code), cb1.url());
      await ui.goList(cb1, 'tdc');
      await B.registerSearch(ctx, cb1, entry.code);
      s.check('nor the list of cb1', (await ui.table(cb1)).rows.length === 0, (await ui.table(cb1)).rows);
      const tt1 = await ctx.page('tt1');
      await ui.goList(tt1, 'tdc');
      await T.openBell(ctx, tt1);
      await T.bellItem(tt1, entry.code).click();
      await ui.shows(ui.tid(tt1, 'stay-form'), 60000);
      await tt1.settle();
      s.check('tt1 opens the entry from the bell', tt1.url().endsWith(entry.id) && (await T.pageWords(tt1)).includes(entry.code), tt1.url());
    },
  },

  'SDC-05-17': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const entry = await B.newEntry(ctx, '0517', { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08', D: '2028-03-08', decisionDate: '2026-03-03' });
      const page = await ctx.page('tt1');
      await ui.goList(page, 'tdc');
      const card = await H.cardNumber(ctx, page, 'reviewOverdue');
      await openReview(ctx, page, entry.id);
      s.check('the day defaults to 11/12/2026', (await ui.tid(page, 'review-reviewed-on').inputValue()) === '2026-12-11', await ui.tid(page, 'review-reviewed-on').inputValue());
      s.check('"Kỳ" defaults to "Tháng"', /Tháng/.test(await ui.textOf(ui.tid(page, 'review-period-trigger'))), await ui.textOf(ui.tid(page, 'review-period-trigger')));
      const options = async (testId) => {
        await ui.tid(page, `${testId}-trigger`).click();
        await page.settle(400);
        const list = (await page.locator(`[data-testid^="${testId}-option-"]`).allInnerTexts()).map(ui.clean);
        const searchable = (await ui.tid(page, `${testId}-search`).count()) === 1;
        await page.keyboard.press('Escape');
        return { list, searchable };
      };
      const periods = await options('review-period');
      s.check('"Kỳ" offers Tháng, 6 tháng, Năm', JSON.stringify(periods.list) === JSON.stringify(['Tháng', '6 tháng', 'Năm']), periods.list);
      const conclusions = await options('review-conclusion');
      s.check('"Kết luận" is type-to-search with the four conclusions', conclusions.searchable && ['Tiếp tục TĐC', 'Đề xuất phục hồi', 'Đề xuất đình chỉ', 'Khác'].every((w) => conclusions.list.some((o) => o.includes(w))), conclusions);
      const content = 'đã xác minh lại nơi cư trú, chưa có thông tin mới';
      const notice = await record(ctx, page, { content });
      s.check('the notice says "Đã ghi nhận rà soát 1 bản ghi"', /Đã ghi nhận rà soát 1 bản ghi/.test(notice ?? ''), notice);
      await closeReview(ctx, page);
      const rows = await reviewRows(ctx, page);
      s.check('the tab has one line: 11/12/2026, Tháng, the conclusion, the words, tt1', rows.length === 1 && ['11/12/2026', 'Tháng', 'Tiếp tục TĐC', content, 'Phạm Quốc Tuấn'].every((w) => rows[0].includes(w)), rows);
      const cell = await T.cellOf(ctx, page, entry);
      s.check('"Rà soát gần nhất" is 11/12/2026 and the overdue flag is off', (cell.cells['Rà soát gần nhất'] ?? '').includes('11/12/2026') && !/Quá kỳ/.test(cell.row), [cell.cells['Rà soát gần nhất'], cell.row]);
      await ui.goList(page, 'tdc');
      const now = await H.cardNumber(ctx, page, 'reviewOverdue');
      s.check('the card "Quá kỳ rà soát" is down by 1', now === card - 1, [card, now]);
    },
  },

  'SDC-05-18': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const entry = await B.newEntry(ctx, '0518', { decisionDate: '2026-03-03', D: '2030-01-01' });
      const page = await ctx.page('cb1');
      await openReview(ctx, page, entry.id);
      const cell = () => ui.textOf(ui.tid(page, 'review-field-reviewedOn'));
      const chosen = () => ui.textOf(ui.tid(page, 'review-conclusion-trigger'));
      await record(ctx, page, { day: '2026-12-12' });
      s.check('12/12/2026: refused by the day cell, about the future', (await reviewsOf(ctx, entry.id)).length === 0 && /tương lai|sau hôm nay/i.test(await cell()), await cell());
      s.check('the conclusion chosen is kept', /Tiếp tục TĐC/.test(await chosen()), await chosen());
      await record(ctx, page, { day: '2026-03-02', conclusion: null });
      s.check('02/03/2026: refused by the day cell, naming the day of the decision', (await reviewsOf(ctx, entry.id)).length === 0 && /03\/03\/2026|quyết định/i.test(await cell()), await cell());
      const third = await record(ctx, page, { day: '2026-03-03', conclusion: null });
      s.check('03/03/2026 is accepted', !!third, await ui.textOf(ui.tid(page, 'review-dialog-error')));
      await closeReview(ctx, page);
      await ui.tid(page, 'review-record').click();
      const fourth = await record(ctx, page, { day: '2026-12-11' });
      s.check('11/12/2026 is accepted', !!fourth, await ui.textOf(ui.tid(page, 'review-dialog-error')));
      await closeReview(ctx, page);
      const rows = await reviewRows(ctx, page);
      s.check('the tab gained exactly 2 lines', rows.length === 2 && (await reviewsOf(ctx, entry.id)).length === 2, rows);
    },
  },

  'SDC-05-19': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const entry = await B.newEntry(ctx, '0519', { decisionDate: '2026-06-01', D: '2030-01-01', reviews: ['2026-09-10', '2026-12-05'] });
      const page = await ctx.page('cb1');
      await R.open(ctx, page, entry.id);
      await reviewRows(ctx, page);
      const lines = page.locator('[data-testid="review-row"]');
      const buttons = async () => Promise.all([...Array(await lines.count()).keys()].map((i) => lines.nth(i).getByRole('button').allInnerTexts()));
      s.check('each line has "Đính chính" only, no edit and no delete', (await buttons()).every((b) => b.length === 1 && /Đính chính/.test(b[0])), await buttons());
      const wrong = lines.filter({ hasText: '05/12/2026' });
      await wrong.getByTestId('review-correct').click();
      const words = 'ghi nhầm bản ghi, chưa rà soát';
      await ui.tid(page, 'review-correct-content').fill(words);
      await ui.tid(page, 'review-correct-confirm').click();
      await page.waitForTimeout(800);
      await page.settle();
      const rows = await reviewRows(ctx, page);
      const all = await reviewsOf(ctx, entry.id);
      const added = all.find((r) => r.correctsReviewId);
      s.check('one more line, pointing at the line of 05/12/2026', rows.length === 3 && !!added && all.find((r) => r.id === added.correctsReviewId)?.day === '2026-12-05', all);
      s.check('the new line reads "Đính chính" with the words', rows.some((r) => /Đính chính/.test(r) && r.includes(words)), rows);
      const struck = lines.filter({ hasText: 'đã đính chính' });
      const through = (await struck.count()) === 1 ? await struck.locator('td').first().evaluate((td) => getComputedStyle(td).textDecorationLine) : null;
      s.check('the line of 05/12/2026 is struck through with "đã đính chính" and still readable', through === 'line-through' && /05\/12\/2026/.test(await struck.innerText()), [through, rows]);
      const cell = await T.cellOf(ctx, page, entry);
      s.check('"Rà soát gần nhất" is back to 10/09/2026', (cell.cells['Rà soát gần nhất'] ?? '').includes('10/09/2026'), cell.cells['Rà soát gần nhất']);
      s.check('the flag "Quá kỳ rà soát" is on again', /Quá kỳ/.test(cell.row), cell.row);
    },
  },

  'SDC-05-20': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const tag = `ZQ0520${B.uniq()}`;
      const make = (label, over = {}) => B.newEntry(ctx, `0520${label}`, { decisionDate: '2026-03-03', D: '2030-01-01', content: `${tag} ${label}`, ...over });
      const live = [await make('a'), await make('b'), await make('c')];
      const restored = await make('d', { status: 'RESTORED', restore: ['01/QĐ-PH', '2026-09-01'] });
      const gone = await make('e', { status: 'EXPIRED', D: '2026-06-01' });
      const page = await ctx.page('tt1');
      await ui.goList(page, 'tdc');
      await H.allStatuses(ctx, page);
      await H.search(ctx, page, tag);
      for (const e of [...live, restored, gone]) await ui.rowOf(page, e.id).getByRole('checkbox').check();
      await ui.tid(page, 'stay-bulk-review').click();
      await ui.shows(ui.tid(page, 'review-reviewed-on'));
      await page.settle(800);
      const listing = await T.pageWords(page);
      const dialog = ui.clean(await page.locator('[role="dialog"]').last().innerText().catch(() => listing));
      s.check('the dialog says 3 lines will be written and 2 will not, each with the reason', /3/.test(dialog) && live.every((e) => dialog.includes(e.code)) && [restored, gone].every((e) => dialog.includes(e.code)) && /phục hồi/i.test(dialog) && /kết thúc|hết thời hiệu/i.test(dialog), dialog);
      const notice = await record(ctx, page, { content: 'rà soát định kỳ tháng 12' });
      s.check('the notice says "Đã ghi nhận rà soát 3 bản ghi"', /Đã ghi nhận rà soát 3 bản ghi/.test(notice ?? ''), notice);
      const result = await ui.textOf(ui.tid(page, 'review-dialog-result'));
      s.check('the result names the two refused and why', [restored, gone].every((e) => result.includes(e.code)) && /phục hồi/i.test(result), result);
      await closeReview(ctx, page);
      const counts = await Promise.all([...live, restored, gone].map(async (e) => (await reviewsOf(ctx, e.id)).filter((r) => r.day === '2026-12-11').length));
      s.check('one line of 11/12/2026 on each of the three, none on the two', JSON.stringify(counts) === '[1,1,1,0,0]', counts);
      await R.open(ctx, page, live[1].id);
      s.check('the tab of R-QH-02 shows its line', (await reviewRows(ctx, page)).some((r) => r.includes('11/12/2026')));
      await R.open(ctx, page, restored.id);
      s.check('the tab of R-PH-CU shows none', (await reviewRows(ctx, page)).length === 0);

      const other = await make('t2', { team: 't2', officer: 'cb2', content: `${tag} t2` });
      const stamps = await Promise.all([live[2], other].map(async (e) => ({ id: e.id, expectedUpdatedAt: B.iso((await ctx.q.entryById(e.id)).updatedAt) })));
      const conclusion = (await reviewsOf(ctx, live[0].id)).length ? (await ctx.q.one(`SELECT "conclusionId" FROM "stay_entry_reviews" WHERE "entryId" = $1 AND "conclusionId" IS NOT NULL LIMIT 1`, [live[0].id])).conclusionId : null;
      const res = await ctx.call('cb2', 'POST', '/stay-register/reviews/bulk', { items: stamps, content: 'thử', conclusionId: conclusion, reviewedOn: '2026-12-11', period: 'MONTH' });
      const body = res.body?.data ?? res.body;
      s.check('the command of cb2 does not fail as a whole', res.status < 300, T.said(res));
      s.check('R-T2-1 is written', (await reviewsOf(ctx, other.id)).length === 1);
      s.check('R-QH-03 is reported as not allowed, without its content', (await reviewsOf(ctx, live[2].id)).length === 1 && body?.refused?.some((r) => r.id === live[2].id) && !JSON.stringify(res.body).includes(tag) && !JSON.stringify(res.body).includes(live[2].code), T.said(res));
    },
  },

  'SDC-05-21': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      await restoreDefaults(ctx);
      const page = await ctx.page('tt2');
      await ui.goList(page, 'tdc');
      const base = await H.cardNumber(ctx, page, 'reviewOverdue');
      const tag = `ZQ0521${B.uniq()}`;
      const make = async (label, over) => B.newEntry(ctx, `0521${label}`, { team: 't2', officer: 'cb2', D: '2030-01-01', content: `${tag} ${label}`, ...over });
      const a = await make('a', { decisionDate: '2026-11-10' });
      const b = await make('b', { decisionDate: '2026-11-11' });
      const c = await make('c', { decisionDate: '2026-01-01', reviews: ['2026-11-10'] });
      const d = await make('d', { decisionDate: '2026-01-01', reviews: ['2026-11-11'] });
      const old = { decisionDate: null, decisionNumber: null, source: 'LEGACY' };
      const e = await make('e', old);
      const f = await make('f', old);
      await ctx.pg.query(`UPDATE "stay_entries" SET "createdAt" = '2026-11-10 02:00:00' WHERE "id" = $1`, [e.id]);
      await ctx.pg.query(`UPDATE "stay_entries" SET "createdAt" = '2026-11-11 02:00:00' WHERE "id" = $1`, [f.id]);
      const wanted = [a.id, c.id, e.id].sort();
      try {
        await ui.goList(page, 'tdc');
        const card = await H.cardNumber(ctx, page, 'reviewOverdue');
        s.check('the card "Quá kỳ rà soát" of tt2 counts 3 more for the six entries', card === base + 3, [base, card]);
        await H.cardClick(ctx, page, 'reviewOverdue');
        await B.registerSearch(ctx, page, tag);
        const byCard = (await ui.allRows(page)).map((r) => r.id).sort();
        s.check('the card opens exactly (a), (c), (e) of the six', JSON.stringify(byCard) === JSON.stringify(wanted), byCard.map((id) => id.slice(6)));
        const byFilter = (await listedIds(ctx, page, tag, () => H.setMulti(ctx, page, 'filter-qua-ky-ra-soat', ['Có']))).sort();
        s.check('the filter "Quá kỳ rà soát" gives the same three', JSON.stringify(byFilter) === JSON.stringify(wanted), byFilter.map((id) => id.slice(6)));
        const flags = [];
        for (const [label, entry] of [['a', a], ['b', b], ['c', c], ['d', d], ['e', e], ['f', f]]) flags.push([label, /Quá kỳ/.test((await T.cellOf(ctx, page, entry)).row)]);
        s.check('the flag stands on (a), (c), (e) only', JSON.stringify(flags) === JSON.stringify([['a', true], ['b', false], ['c', true], ['d', false], ['e', true], ['f', false]]), flags);
        const qt = await ctx.page('qt');
        await openSettings(ctx, qt);
        await typeSettings(ctx, qt, { KY_RA_SOAT_THANG: '2' });
        await saveSettings(ctx, qt);
        const left = (await listedIds(ctx, page, tag, () => H.setMulti(ctx, page, 'filter-qua-ky-ra-soat', ['Có']))).length;
        s.check('with a period of 2 months none of the six is flagged', left === 0, left);
        await ui.goList(page, 'tdc');
        const now = await H.cardNumber(ctx, page, 'reviewOverdue');
        s.check('and the card no longer counts them', now <= base, [base, now]);
      } finally {
        await restoreDefaults(ctx);
      }
    },
  },

  'SDC-05-22': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      await restoreDefaults(ctx);
      const qt = await ctx.page('qt');
      await openSettings(ctx, qt);
      s.check('the block has the ten cells with their defaults', JSON.stringify(await cellsOf(ctx, qt)) === JSON.stringify(DEFAULTS), await cellsOf(ctx, qt));
      const words = await ui.textOf(ui.tid(qt, 'stay-settings-section'));
      const inputs = await ui.tid(qt, 'stay-settings-section').locator('input').count();
      s.check('there is no cell for the deadline after a restoration', inputs === 10, [inputs, words.slice(0, 300)]);
      const rounds = [
        [1, thresholds('6', '12', '3'), /giảm dần/],
        [2, thresholds('12', '6', '6'), /giảm dần/],
        [3, thresholds('12', '6', '0'), /số (nguyên )?dương|lớn hơn 0/i],
        [4, { NAM_THOI_HIEU_NGHIEM_TRONG: '0' }, /số (nguyên )?dương|lớn hơn 0/i],
        [5, { NAM_THOI_HIEU_IT_NGHIEM_TRONG: '-1' }, /số (nguyên )?dương|lớn hơn 0/i],
        [6, { KY_RA_SOAT_THANG: '0' }, /số (nguyên )?dương|lớn hơn 0/i],
        [7, { NHAC_LAI_HET_THOI_HIEU_NGAY: '' }, /số (nguyên )?dương|bắt buộc|lớn hơn 0/i],
      ];
      for (const [n, values, message] of rounds) {
        await openSettings(ctx, qt);
        await typeSettings(ctx, qt, values);
        const typed = await cellsOf(ctx, qt);
        await settingsButton(ctx, qt, 'Lưu cài đặt sổ').click();
        await qt.waitForTimeout(600);
        await qt.settle();
        const changed = Object.keys(values).filter((k) => values[k] !== DEFAULTS[k]);
        const errors = await Promise.all(changed.map(async (k) => ui.textOf(ui.tid(qt, `stay-setting-${k}-error`))));
        s.check(`round ${n}: refused, the error beside the cell`, errors.length > 0 && errors.every((e) => message.test(e)) && (await settingsButton(ctx, qt, 'Lưu thay đổi').count()) === 0, errors);
        s.check(`round ${n}: the stored values did not change`, JSON.stringify(await stored(ctx)) === JSON.stringify({ ...(await stored(ctx)), ...DEFAULTS }), await stored(ctx));
        s.check(`round ${n}: the cells on screen keep what was typed`, JSON.stringify(typed) === JSON.stringify(await cellsOf(ctx, qt)), await cellsOf(ctx, qt));
      }
      const tt1 = await ctx.page('tt1');
      await tt1.goto(`${ui.WEB}/admin/settings`);
      await tt1.settle(1500);
      s.check('tt1 does not reach the block', (await ui.tid(tt1, 'stay-settings-section').count()) === 0 || (await ui.tid(tt1, 'stay-setting-KY_RA_SOAT_THANG').count()) === 0, (await T.pageWords(tt1)).slice(0, 200));
      const direct = await ctx.call('tt1', 'PUT', '/stay-register/settings', { values: { KY_RA_SOAT_THANG: '3' } });
      s.check('and its direct command is refused (403)', direct.status === 403, T.said(direct));
    },
  },

  'SDC-05-23': {
    last: true,
    run: async (s, ctx) => {
      await restoreDefaults(ctx);
      await B.newEntry(ctx, '0523', { severity: 'IT_NGHIEM_TRONG', occurredOn: '2022-08-15', D: '2027-08-15' });
      const ld = await ctx.page('ld');
      const before = await T.exportedLimitations(ctx, ld, 'SDC-05-23-truoc');
      const qt = await ctx.page('qt');
      try {
        await openSettings(ctx, qt);
        await typeSettings(ctx, qt, thresholds('18', '9', '3'));
        await settingsButton(ctx, qt, 'Lưu cài đặt sổ').click();
        await ctx.ui.shows(qt.getByRole('alertdialog'), 60000);
        const words = await ctx.ui.textOf(qt.getByRole('alertdialog'));
        const told = /([\d.]+) bản ghi đang hiệu lực/.exec(words)?.[1];
        s.check('before saving the screen says how many entries will change level', told !== undefined, words);
        await settingsButton(ctx, qt, 'Lưu thay đổi').click();
        await ctx.ui.shows(ctx.ui.tid(qt, 'stay-settings-section').getByText(/Đã lưu/).first(), 120000);
        const after = await T.exportedLimitations(ctx, ld, 'SDC-05-23-sau');
        const level = (text) => LEVEL_WORD.exec(text ?? '')?.[0] ?? '';
        const moved = Object.keys(before).filter((code) => level(before[code]) !== level(after[code]));
        s.check('the exported list carries the level in words', Object.values(before).some((t) => LEVEL_WORD.test(t)), Object.values(before).slice(0, 5));
        // The number counts every entry; the leader's export leaves out those of restricted cases, counted here by the
        // database: they change level when the day lies in the new green (12 to 18 months) or yellow (6 to 9) band.
        const unseen = (await ctx.q.many(
          `SELECT e."code" FROM "stay_entries" e JOIN "cases" c ON c."id" = e."caseId" WHERE e."status" = 'ACTIVE' AND e."register" = 'SUSPENSION' AND c."sensitivity" <> 'NORMAL' AND e."limitationMode" <> 'NOT_APPLICABLE' AND (e."limitationEndsOn" BETWEEN '2027-06-12' AND '2027-09-11' OR e."limitationEndsOn" BETWEEN '2027-12-12' AND '2028-06-11')`,
        )).map((r) => r.code).filter((code) => !(code in before));
        s.adapter(`the export of the leader leaves out ${unseen.length} entry(ies) of restricted cases, added to the count by SQL`);
        s.check('as many entries really changed level as the screen said', Number(String(told).replace(/\./g, '')) === moved.length + unseen.length, { told, moved: moved.length, unseen, sample: moved.slice(0, 5).map((c) => [c, before[c], after[c]]) });
        await openSettings(ctx, qt);
        await settingsButton(ctx, qt, 'Lưu cài đặt sổ').click();
        await qt.waitForTimeout(800);
        s.check('saving with nothing changed announces no change of level', (await qt.getByRole('alertdialog').count()) === 0, await ctx.ui.textOf(ctx.ui.tid(qt, 'stay-settings-section')));
      } finally {
        await restoreDefaults(ctx);
      }
    },
  },

  'SDC-05-24': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const red = await B.newEntry(ctx, '0524D', { severity: 'IT_NGHIEM_TRONG', occurredOn: '2022-01-20', D: '2027-01-20' });
      const gone = await B.newEntry(ctx, '0524H', { severity: 'IT_NGHIEM_TRONG', occurredOn: '2021-11-29', D: '2026-11-29' });
      const AT = '2026-12-11T07:00:00+07:00';
      const counts = async () => ({ cb1: [await T.bellsAbout(ctx, 'cb1', red), await T.bellsAbout(ctx, 'cb1', gone)], tt1: [await T.bellsAbout(ctx, 'tt1', red), await T.bellsAbout(ctx, 'tt1', gone)] });
      await T.alertJob(ctx, AT, [red.id, gone.id]);
      const start = await counts();
      s.check('precondition: cb1 and tt1 have the bells of the two', JSON.stringify(start) === JSON.stringify({ cb1: [1, 1], tt1: [1, 1] }), start);
      const page = await ctx.page('tt1');
      await R.open(ctx, page, red.id);
      const manual = await T.adjustLimitation(ctx, page, 'manual', { endsOn: '2027-04-20', reason: 'tính lại theo văn bản của VKS' });
      s.check('the day is set by hand to 20/04/2027', manual.done, manual.words);
      await T.alertJob(ctx, AT, [red.id, gone.id]);
      const lighter = await counts();
      const cell = await T.cellOf(ctx, page, red);
      s.check('it now reads "Vàng"', cell.level === 'YELLOW', cell);
      s.check('no bell more', JSON.stringify(lighter) === JSON.stringify(start), lighter);
      await R.open(ctx, page, red.id);
      const back = await T.adjustLimitation(ctx, page, 'recompute');
      s.check('"Tính lại theo quy tắc" is done', back.done, back.words);
      await T.alertJob(ctx, AT, [red.id, gone.id]);
      const again = await counts();
      s.check('red again: cb1 and tt1 each get exactly one new bell', again.cb1[0] === start.cb1[0] + 1 && again.tt1[0] === start.tt1[0] + 1, again);
      s.check('it reads "Đỏ"', (await T.cellOf(ctx, page, red)).level === 'RED');
      await T.alertJob(ctx, AT, [red.id, gone.id]);
      s.check('a run right after adds nothing', JSON.stringify(await counts()) === JSON.stringify(again), await counts());
      await ui.goEntry(page, gone.id, { edit: true });
      await B.entryTab(page, 'general');
      await ui.pick(page, 'stay-severity', 'NGHIEM_TRONG');
      await ui.tid(page, 'stay-save').first().click();
      await ui.shows(page.getByRole('status').filter({ hasText: /Đã lưu bản ghi/ }), 30000);
      await T.alertJob(ctx, AT, [red.id, gone.id]);
      const eased = await T.cellOf(ctx, page, gone);
      s.check('R-HET-1 is no longer "Đã hết", no colour', eased.text.includes('29/11/2031') && !/Đã hết/.test(eased.text) && eased.level === null, eased);
      s.check('nobody gets a bell for it', JSON.stringify(await counts()) === JSON.stringify(again), await counts());
    },
  },

  'SDC-05-25': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const tag = `ZQ0525${B.uniq()}`;
      const past = { severity: 'IT_NGHIEM_TRONG', occurredOn: '2022-01-20', D: '2027-01-20', decisionDate: '2026-03-03', content: tag };
      const ended = [];
      for (const [label, status, over] of [
        ['hth', 'EXPIRED', { D: '2026-06-01' }],
        ['cdc', 'MOVED_TO_DISCONTINUATION', {}],
        ['gop', 'MERGED', {}],
        ['dong', 'RECONCILED', {}],
        ['ph', 'RESTORED', { restore: ['01/QĐ-PH', '2026-09-01'] }],
      ]) {
        ended.push(await B.newEntry(ctx, `0525${label}`, { ...past, status, ...over }));
      }
      const dc = await B.newEntry(ctx, '0525DC', { kind: 'CASE', register: 'DISCONTINUATION', severity: 'IT_NGHIEM_TRONG', occurredOn: '2025-05-05', D: '2030-05-05', content: tag });
      const dcGone = await B.newEntry(ctx, '0525DCH', { kind: 'CASE', register: 'DISCONTINUATION', severity: 'IT_NGHIEM_TRONG', occurredOn: '2021-06-01', D: '2026-06-01', content: tag });
      const all = [...ended, dc, dcGone];
      const bells = async () => (await Promise.all(all.flatMap((e) => ['cb1', 'tt1'].map((w) => T.bellsAbout(ctx, w, e))))).reduce((x, y) => x + y, 0);
      await T.alertJob(ctx, '2026-12-11T07:00:00+07:00', all.map((e) => e.id));
      const page = await ctx.page('tt1');
      for (const entry of ended) {
        const cell = await T.cellOf(ctx, page, entry, { everyStatus: true });
        s.check(`${entry.code} (ended): no warning colour, no overdue flag`, cell.found && cell.level === null && !/Quá kỳ/.test(cell.row), cell);
      }
      const inForce = await T.cellOf(ctx, page, dc, { register: 'dc' });
      s.check('R-DC-1 reads "Còn thời hiệu tới 05/05/2030", no colour', /Còn thời hiệu tới 05\/05\/2030/.test(inForce.text) && inForce.level === null, inForce);
      const out = await T.cellOf(ctx, page, dcGone, { register: 'dc' });
      s.check('R-DC-HET reads "Đã hết thời hiệu", no colour', /Đã hết thời hiệu/.test(out.text) && out.level === null, out);
      const second = await J.server({ db: ctx.db, port: 3977, name: 'b2-0525', clock: true });
      try {
        for (const [now, wanted] of [['2030-02-06T07:00:00+07:00', /Còn thời hiệu tới 05\/05\/2030/], ['2030-05-06T07:00:00+07:00', /Đã hết thời hiệu/]]) {
          await T.alertJob(ctx, now, all.map((e) => e.id));
          await second.setNow(now);
          // The words of the discontinuation register are a field of its list rows.
          const res = await second.call('tt1', 'GET', `/stay-register/entries?register=DISCONTINUATION&recordKind=CASE&tk=${encodeURIComponent(`*~${tag}`)}`);
          const body = res.body?.data ?? res.body;
          const row = (body?.items ?? []).find((x) => x.id === dc.id);
          const running = wanted.source.startsWith('Còn');
          s.check(`at ${now.slice(0, 10)} R-DC-1 ${running ? 'is still within its limitation, not red' : 'has run out'}`, row?.limitationState === (running ? 'RUNNING' : 'EXPIRED') && !row?.alert, [res.status, row?.limitationState, row?.alert]);
        }
      } finally {
        second.stop();
      }
      s.check('over the three runs no bell about the seven entries', (await bells()) === 0, await bells());
      s.adapter('the readings of 2030 were taken from a second server with its clock set (the screen of this run stays on 11/12/2026)');
    },
  },

  'SDC-05-26': {
    last: true,
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('tt1');
      // A summary opens what ITS run told the reader of, and a run is known by its instant. In production every run has
      // an instant of its own (the clock moves); the job here takes the instant from the command line, so each round is
      // given one that no other run of this database has.
      const instantOf = (round) => new Date(Date.parse('2026-12-11T07:00:00+07:00') + round * 60_000 + (Date.now() % 60_000)).toISOString();
      const rounds = [
        [1, 300, { D: '2004-03-01', occurredOn: '1999-03-01', source: 'EXCEL' }],
        [2, 3, { D: '2027-02-01', occurredOn: '2022-02-01' }],
        [3, 5, { D: '2027-02-02', occurredOn: '2022-02-02' }],
        [4, 6, { D: '2027-02-03', occurredOn: '2022-02-03' }],
      ];
      for (const [round, n, over] of rounds) {
        const ids = [];
        const tag = `ZQ0526${round}${B.uniq()}`;
        for (let i = 0; i < n; i += 1) {
          ids.push((await B.newEntry(ctx, `0526${round}-${i}`, { severity: 'IT_NGHIEM_TRONG', officer: null, officerName: 'Trần Văn Cũ', content: tag, ...over })).id);
        }
        const before = new Set((await T.noticesOf(ctx, 'tt1')).map((x) => x.id));
        await T.alertJob(ctx, instantOf(round), ids);
        const fresh = (await T.noticesOf(ctx, 'tt1')).filter((x) => !before.has(x.id));
        await ui.goList(page, 'tdc');
        const items = await T.openBell(ctx, page);
        if (n > 5) {
          s.check(`round ${round}: exactly one summary "${n} bản ghi đổi mức cảnh báo"`, fresh.length === 1 && `${fresh[0].title} ${fresh[0].message}`.includes(`${n} bản ghi đổi mức cảnh báo`) && items.some((t) => t.includes(`${n} bản ghi đổi mức cảnh báo`)), fresh.length > 3 ? fresh.length : fresh);
          await page.locator('[data-testid="notification-item"]').filter({ hasText: `${n} bản ghi đổi mức cảnh báo` }).first().click();
          await page.waitForTimeout(800);
          await ui.listReady(page);
          await page.settle(800);
          const total = (await ui.pager(page)).total ?? (await ui.table(page)).rows.length;
          s.check(`round ${round}: the summary opens the suspension register already filtered`, new URL(page.url()).pathname.endsWith('/so-tam-dinh-chi') && /canh_bao=/.test(page.url()), page.url());
          s.check(`round ${round}: the total of that list equals the ${n} of the notice`, total === n, [total, page.url()]);
        } else {
          const own = fresh.filter((x) => ids.includes(x.metadata?.entryId));
          s.check(`round ${round}: ${n} separate notices, one per entry`, fresh.length === n && own.length === n && new Set(own.map((x) => x.link)).size === n, fresh.length);
          await page.locator('[data-testid="notification-item"]').first().click();
          await ui.shows(ui.tid(page, 'stay-form'), 60000);
          s.check(`round ${round}: a notice opens its one entry`, ids.some((id) => page.url().endsWith(id)), page.url());
        }
      }
      s.adapter('the entries were written as fixtures (not imported through the screen); the alert job was run as its cron runs it');
    },
  },

  'SDC-05-27': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      await lockedOfficer(ctx);
      const a = await turningRed(ctx, '0527a');
      const b = await turningRed(ctx, '0527b', { officer: null, officerName: 'Trần Văn Cũ' });
      const c = await turningRed(ctx, '0527c', { officer: 'khoa' });
      await T.alertJob(ctx, NOON, [a.id, b.id, c.id]);
      const of = async (w) => Promise.all([a, b, c].map((e) => T.bellsAbout(ctx, w, e)));
      s.check('tt1 has one bell for each of the three', JSON.stringify(await of('tt1')) === '[1,1,1]', await of('tt1'));
      s.check('cb1 has one for (a) only', JSON.stringify(await of('cb1')) === '[1,0,0]', await of('cb1'));
      s.check('ht has none', JSON.stringify(await of('ht')) === '[0,0,0]', await of('ht'));
      s.check('the locked account has none', JSON.stringify(await of('khoa')) === '[0,0,0]', await of('khoa'));
      for (const [who, wanted] of [['tt1', [a, b, c]], ['cb1', [a]], ['ht', []]]) {
        const page = await ctx.page(who);
        await ui.goList(page, 'tdc');
        const items = await T.openBell(ctx, page);
        const seen = [a, b, c].filter((e) => items.some((t) => t.includes(e.code)));
        s.check(`on screen ${who} reads exactly its notices`, JSON.stringify(seen.map((e) => e.code)) === JSON.stringify(wanted.map((e) => e.code)), seen.map((e) => e.code));
      }
      s.adapter('the box of the locked account was read by SQL');
    },
  },

  'SDC-05-28': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const tag = `ZQ0528${B.uniq()}`;
      const make = (label, over = {}) => B.newEntry(ctx, `0528${label}`, { team: 't2', officer: 'cb2', D: '2030-01-01', decisionDate: '2026-03-03', content: `${tag} ${label}`, ...over });
      const a = await make('a', { reviews: ['2026-12-01'] });
      const b = await make('b', { reviews: ['2026-10-01'] });
      await ctx.pg.query(`INSERT INTO "stay_entry_reviews" ("id","entryId","reviewedOn","period","content","createdById") VALUES ($1,$2,DATE '2026-12-01','HALF_YEAR','kỳ 6 tháng',$3)`, [`uat-rv-${B.uniq()}`, b.id, ui.L.userId('cb2')]);
      const c = await make('c');
      const page = await ctx.page('tt2');
      await openReview(ctx, page, c.id);
      const notice = await record(ctx, page, { period: 'YEAR', content: 'kỳ năm' });
      s.check('tt2 records a review of the year for (c)', /1 bản ghi/.test(notice ?? ''), notice ?? (await ui.textOf(ui.tid(page, 'review-dialog-error'))));
      await closeReview(ctx, page);
      for (const [label, wanted] of [['Tháng', a], ['6 tháng', b], ['Năm', c]]) {
        const ids = await listedIds(ctx, page, tag, () => H.setMulti(ctx, page, 'filter-ky-ra-soat', [label]));
        s.check(`filter "${label}": that entry only`, JSON.stringify(ids) === JSON.stringify([wanted.id]), ids.map((id) => id.slice(6)));
      }
      await R.open(ctx, page, b.id);
      const rows = await reviewRows(ctx, page);
      s.check('each line of (b) says its period in words', rows.length === 2 && rows.some((r) => r.includes('6 tháng')) && rows.some((r) => /(?<!\b6 )Tháng/.test(r)), rows);
    },
  },

  'SDC-05-30': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const red = await turningRed(ctx, '0530a');
      const gone = await B.newEntry(ctx, '0530b', { severity: 'IT_NGHIEM_TRONG', occurredOn: '2021-12-11', D: '2026-12-11' });
      const page = await ctx.page('cb1');
      const open = async () => {
        await page.goto(`${ui.WEB}/settings`);
        await ui.tid(page, 'settings-menu-notifications').click();
        await ui.shows(ui.tid(page, 'stay-alerts-always-on'), 60000);
        await page.settle(800);
        return (await page.locator('input[type="checkbox"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).filter(Boolean);
      };
      const stayTypes = /Sổ tạm đình chỉ|[Tt]hời hiệu|đổi mức cảnh báo/;
      try {
        const listed = await open();
        s.check('the choices of notification hold no type of the register', listed.length > 0 && !listed.some((l) => stayTypes.test(l)), listed.filter((l) => stayTypes.test(l)));
        const boxes = page.locator('input[type="checkbox"][aria-label]');
        for (let i = 0; i < (await boxes.count()); i += 1) {
          if (await boxes.nth(i).isChecked()) {
            const saved = page.waitForResponse((r) => r.url().includes('/notification-preferences/') && r.request().method() === 'PUT', { timeout: 30000 });
            await boxes.nth(i).click();
            await saved;
          }
        }
        await open();
        const still = await page.locator('input[type="checkbox"][aria-label]:checked').count();
        s.check('every other type is switched off and stays off', still === 0, still);
        for (const type of ['STAY_ALERT_LEVEL', 'STAY_ALERT_DIGEST']) {
          const res = await ctx.call('cb1', 'PUT', `/notification-preferences/${type}`, { inApp: false, push: false });
          s.check(`switching ${type} off directly is refused in words, no server error`, res.status >= 400 && res.status < 500 && /không (thể )?tắt|bắt buộc|cannot be switched off/i.test(JSON.stringify(res.body)), T.said(res));
        }
        const after = await open();
        s.check('the screen still does not list them', !after.some((l) => stayTypes.test(l)));
        const before = new Set((await T.noticesOf(ctx, 'cb1')).map((n) => n.id));
        await T.alertJob(ctx, NOON, [red.id, gone.id]);
        const fresh = (await T.noticesOf(ctx, 'cb1')).filter((n) => !before.has(n.id));
        s.check('cb1 gets exactly two new bells of the register', fresh.length === 2 && fresh.every((n) => n.type === 'STAY_ALERT_LEVEL'), fresh.map((n) => [n.title, n.message]));
        for (const [entry, word] of [[red, /Đỏ/], [gone, /[Đđ]ã hết/]]) {
          await ui.goList(page, 'tdc');
          const items = await T.openBell(ctx, page);
          s.check(`the bell of ${entry.code} says its level`, items.some((t) => t.includes(entry.code) && word.test(t)), items.slice(0, 3));
          await T.bellItem(page, entry.code).click();
          await page.waitForURL((u) => String(u).includes(entry.id), { timeout: 60000 }).catch(() => {});
          s.check(`and opens ${entry.code}`, page.url().endsWith(entry.id), page.url());
        }
      } finally {
        await ctx.call('cb1', 'POST', '/notification-preferences/reset');
      }
    },
  },
};

/** The seeded fault: the name the review lines show is changed, so SDC-05-17 must go red. */
const SEEDED_FAULT = {
  break: async (ctx) => ctx.pg.query(`UPDATE "users" SET "firstName" = 'Tấn' WHERE "id" = 'uat-u-tt1'`),
  restore: async (ctx) => ctx.pg.query(`UPDATE "users" SET "firstName" = 'Tuấn' WHERE "id" = 'uat-u-tt1'`),
};

module.exports = { SCENARIOS, NOT_RUNNABLE: {}, SEEDED_FAULT };
