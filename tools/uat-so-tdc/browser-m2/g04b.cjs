/**
 * Group 04, recognised expiry and the two undos (uat/approved/04-phuc-hoi-het-thoi-hieu, SDC-04-14 to 04-27).
 * Expected values come from the scenario text and the SPEC; the database is read to know which record a screen element
 * is and to prove what was stored.
 */
const B = require('./lane-b2-lib.cjs');
const R = require('./lane-b2-restore.cjs');
const H = require('../m2-handlers.cjs');

const EXPIRED_SENTENCE = 'Đã hết thời hiệu; muốn phục hồi phải có người có quyền sửa thời hiệu (kèm lý do) trước';
const ok2xx = (r) => r.status >= 200 && r.status < 300;
const refused = (r) => r.status >= 400 && r.status < 500;
const said = (r) => `${r.status} ${String(r.text ?? JSON.stringify(r.body)).slice(0, 300)}`;
const pageWords = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');

const historyWords = async (ctx, page) => {
  await B.entryTab(page, 'history');
  await ctx.ui.shows(ctx.ui.tid(page, 'stay-history-list').or(ctx.ui.tid(page, 'stay-history-empty')).first());
  return ctx.ui.textOf(ctx.ui.tid(page, 'stay-form'));
};
const head = (ctx, page) => ctx.ui.textOf(ctx.ui.tid(page, 'stay-record-history'));
const command = async (ctx, who, entryId, path, body) => {
  const e = await ctx.q.entryById(entryId);
  return ctx.call(who, 'POST', `/stay-register/entries/${entryId}/${path}`, { expectedUpdatedAt: B.iso(e.updatedAt), ...body });
};

/** The dialog of a recognised expiry, filled; `result` is the words of the choice. */
async function fillExpiry(ctx, page, { number, date = '2026-12-10', result, reason } = {}) {
  const { ui } = ctx;
  if (number !== undefined) await ui.tid(page, 'expiry-decision-number').fill(number);
  if (date !== undefined) await ui.tid(page, 'expiry-decision-date').fill(date);
  if (result !== undefined) await ui.pickTyped(page, 'expiry-result', '', result);
  if (reason !== undefined) await ui.tid(page, 'expiry-reason').fill(reason);
}
async function openExpiry(ctx, page) {
  await ctx.ui.tid(page, 'stay-recognise-expiry').click();
  await ctx.ui.shows(ctx.ui.tid(page, 'expiry-intro'));
  await page.settle(500);
}
async function confirmExpiry(page) {
  await page.locator('[data-testid="expiry-confirm"]').click();
  await page.waitForTimeout(600);
  await page.settle();
}

async function undo(ctx, page, action, reason) {
  const { ui } = ctx;
  await ui.tid(page, `stay-${action}`).click();
  await ui.shows(ui.tid(page, 'stay-lifecycle-reason'));
  const words = await ui.textOf(ui.tid(page, `stay-lifecycle-${action}`));
  if (reason !== undefined) await ui.tid(page, 'stay-lifecycle-reason').fill(reason);
  await ui.tid(page, 'stay-lifecycle-confirm').click();
  await page.waitForTimeout(600);
  await page.settle();
  return words;
}

/** An entry restored through the product, its ending then moved to the day given (the window is counted from it). */
async function restoredOn(ctx, tag, day, entry = {}) {
  const rec = await R.held(ctx, tag, entry);
  await B.restoreByApi(ctx, rec.entry.id);
  if (day) await ctx.pg.query(`UPDATE "stay_entries" SET "endedAt" = $2 WHERE "id" = $1`, [rec.entry.id, `${day} 02:00:00`]);
  return rec;
}

/** Runs `body` with the team templates of T1 and T2 denying a permission, and puts the configuration back. */
async function denied(ctx, permission, body) {
  const team = async (teamId) => ctx.ui.L.rowsOf((await ctx.call('qt', 'GET', '/authz/teams')).body).find((t) => t.teamId === teamId);
  const saved = [];
  for (const teamId of [ctx.ui.L.TEAMS.t1.id, ctx.ui.L.TEAMS.t2.id]) {
    const { config } = await team(teamId);
    const overrides = config.overrides.map(({ permission: p, effect, reach, audience, reason, expiresAt }) => ({ permission: p, effect, reach, audience, reason, ...(expiresAt && { expiresAt }) }));
    saved.push({ teamId, mode: config.mode, memberTemplateId: config.memberTemplateId, leaderTemplateId: config.leaderTemplateId, overrides });
  }
  const put = async ({ teamId, ...config }, overrides) => {
    const res = await ctx.call('qt', 'PUT', `/authz/teams/${teamId}`, { ...config, overrides, expectedRevision: (await team(teamId)).revision, reason: 'UAT SDC-04-14' });
    if (!ok2xx(res)) throw new Error(`precondition: the team configuration was not saved: ${said(res)}`);
  };
  try {
    for (const config of saved) {
      await put(config, [...config.overrides.filter((o) => o.permission !== permission), { permission, effect: 'MUTE', reach: 'ALL', audience: 'MEMBER', reason: 'UAT SDC-04-14' }]);
    }
    await ctx.ui.L.sleep(1500);
    return await body();
  } finally {
    for (const config of saved) await put(config, config.overrides);
    await ctx.ui.L.sleep(1500);
  }
}

const CODES = 'a route of the register answers a refusal with its code; the words are those the screens say for that code (read from the locale file)';
const LOCALE = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../../frontend/src/locales/stayRegister.vi.ts'), 'utf8');
/** The words the screens say for the code of a refusal. */
const wordsOf = (res) => {
  const code = res.body?.error?.code ?? res.body?.code ?? '';
  const found = new RegExp(`\\n\\s*${code}:\\s*'([^']*)'`).exec(LOCALE);
  return code && found ? found[1] : JSON.stringify(res.body);
};

/** The numbers of the reports, ids and moments left out, to be compared before and after. */
async function reportNumbers(ctx) {
  const period = 'fromDate=2026-01-01&toDate=2026-12-31';
  const clean = (value) => {
    if (Array.isArray(value)) return value.map(clean);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([k]) => !/^(id|createdAt|updatedAt|generatedAt|computedAt|requestId|timestamp|createdById|code|version|sequence\w*)$/i.test(k)).map(([k, v]) => [k, clean(v)]));
    return value;
  };
  const seen = {};
  for (const [name, url] of [['tdac-vu-viec', `/reports/tdac/vu-viec?${period}`], ...[1, 2, 3, 4, 5, 6].map((n) => [`phu-luc-${n}`, `/reports/phu-luc-1-6/preview?loai=${n}&${period}`])]) {
    const res = await ctx.call('qt', 'GET', url);
    seen[name] = { status: res.status, body: clean(res.body) };
  }
  const made = await ctx.call('qt', 'POST', '/reports/monthly-packages', { periodStart: '2026-12-01', periodEnd: '2026-12-31', unitName: 'PC02', teamIds: [] });
  const id = made.body?.data?.id ?? made.body?.id;
  const got = id ? await ctx.call('qt', 'GET', `/reports/monthly-packages/${id}`) : made;
  const body = got.body?.data ?? got.body;
  seen.monthly = { status: got.status, body: clean(body?.snapshot ?? body?.sections ?? body) };
  return seen;
}

const SCENARIOS = {
  'SDC-04-14': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const old = await B.newIncident(ctx, '0414CU', { status: 'TAM_DINH_CHI' });
      await ctx.pg.query(`INSERT INTO "incident_status_history" ("id","incidentId","fromStatus","toStatus","changedById","createdAt") VALUES ($1,$2,'DANG_XAC_MINH','TAM_DINH_CHI',$3,'2026-03-03 02:00:00')`, [`uat-h-${B.uniq()}`, old.id, ctx.ui.L.userId('cb1')]);
      const entry = await B.newEntry(ctx, '0414', { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08', D: '2028-03-08' });
      await denied(ctx, 'write:Incident', async () => {
        const direct = await ctx.call('ht', 'POST', '/incidents', { name: 'x' });
        s.check('precondition: ht may not create an incident', direct.status === 403, said(direct));
        const ht = await ctx.page('ht');
        await R.open(ctx, ht, entry.id);
        await R.openRestore(ctx, ht);
        s.check('ht is offered "Gắn hồ sơ có sẵn" only, never "Tạo hồ sơ mới từ bản ghi này"', (await ui.tid(ht, 'restore-choice-attach').count()) === 1 && (await ui.tid(ht, 'restore-choice-new').count()) === 0, await R.dialogWords(ctx, ht));
        await ui.tid(ht, 'restore-choice-attach').click();
        await ht.waitForTimeout(400);
        await ht.settle();
        if (!(await ui.tid(ht, 'attach-search').count()) && (await ui.tid(ht, 'btn-restore-confirm').count())) await R.confirmRestore(ht);
        await ui.shows(ui.tid(ht, 'attach-search'));
        await ui.tid(ht, 'attach-search').fill(old.code);
        await ht.waitForTimeout(700);
        await ht.settle();
        await ui.tid(ht, `attach-pick-${old.id}`).click();
        await ui.shows(ui.tid(ht, 'attach-confirm').or(ui.tid(ht, 'attach-confirm-merge')).first());
        await ui.tid(ht, 'attach-confirm').or(ui.tid(ht, 'attach-confirm-merge')).first().click();
        await ht.waitForTimeout(800);
        await ht.settle();
        const linked = await ctx.q.entryById(entry.id);
        s.check('the entry is attached to the chosen incident', linked.incidentId === old.id, [linked.incidentId, await pageWords(ht).then((w) => w.slice(0, 300))]);
        if (!(await ui.tid(ht, 'restore-dialog').count())) {
          if (await ui.tid(ht, 'attach-close').count()) await ui.tid(ht, 'attach-close').click();
          await ht.settle();
        }
        const continued = (await ui.tid(ht, 'restore-dialog').count()) === 1;
        s.check('after attaching, the restoration dialog carries on by itself', continued, await pageWords(ht).then((w) => w.slice(0, 300)));
        if (!continued) await R.openRestore(ctx, ht);
        await ht.settle(600);
        const sentence = await ui.textOf(ui.tid(ht, 'restore-target-sentence'));
        s.check('it says "sẽ trở về trạng thái Đang xác minh" (from the history of the incident)', /trở về trạng thái Đang xác minh/.test(sentence), sentence || (await R.dialogWords(ctx, ht)));
        await R.fillRestore(ctx, ht, { number: '25/QĐ-PH', date: '2026-12-10', basis: 'đã bắt được đối tượng', result: true });
        await R.confirmRestore(ht);
        const after = await ctx.q.entryById(entry.id);
        s.check('restored: the incident is "Đang xác minh", the entry "Đã phục hồi" and attached to it', (await B.statusOf(ctx, old.code)) === 'DANG_XAC_MINH' && after.status === 'RESTORED' && after.incidentId === old.id, [await B.statusOf(ctx, old.code), after.status, await R.dialogWords(ctx, ht)]);
      });
    },
  },

  'SDC-04-15': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const rec = await restoredOn(ctx, '0415', '2026-11-01');
      const page = await ctx.page('cb1');
      await ui.goList(page, 'tdc');
      // A card is a button once its number has come.
      await page.waitForFunction(() => /\d/.test(document.querySelector('[data-testid="stay-card-restored"]')?.textContent ?? ''), null, { timeout: 30000 });
      await ui.tid(page, 'stay-card-restored').click();
      await page.waitForFunction(() => /[?&]the=restored/.test(location.search), null, { timeout: 15000 }).catch(() => {});
      await ui.listReady(page);
      await B.registerSearch(ctx, page, rec.entry.code);
      const rows = (await ui.table(page)).rows;
      s.check('it is in the card "Đã phục hồi"', rows.length === 1, rows);
      const colours = await page.evaluate((id) => {
        const tr = document.querySelector(`[data-testid="btn-view-${id}"]`)?.closest('tr');
        return tr ? [...tr.querySelectorAll('td *')].map((e) => e.getAttribute('class') ?? '').filter((c) => /(bg|text)-(red|amber|orange|yellow)-/.test(c)) : null;
      }, rec.entry.id);
      s.check('its "Thời hiệu" cell carries no warning colour', colours !== null && colours.length === 0, colours);
      await ui.tid(page, `btn-view-${rec.entry.id}`).click();
      await ui.shows(ui.tid(page, 'stay-form'));
      await page.settle();
      const bar = await R.barOf(page);
      s.check('no "Phục hồi", no "Ghi nhận hết thời hiệu"', !bar.includes('stay-restore') && !bar.includes('stay-recognise-expiry'), bar);
      await B.entryTab(page, 'limitation');
      s.check('no "Ghi nhận rà soát"', (await ui.tid(page, 'review-record').count()) === 0);
      const reviews = () => ctx.q.count(`SELECT count(*) n FROM "stay_entry_reviews" WHERE "entryId" = $1`, [rec.entry.id]);
      const before = { reviews: await reviews(), entry: await ctx.q.entryById(rec.entry.id) };
      await ui.tid(page, 'stay-edit').click();
      await ui.shows(ui.tid(page, 'stay-restored-note-only'));
      await page.settle(500);
      const open = await ui.tid(page, 'stay-form').evaluate((form) =>
        [...form.querySelectorAll('input, textarea, select, [data-testid$="-trigger"]')]
          .filter((e) => !e.readOnly && !e.disabled && e.getAttribute('aria-disabled') !== 'true' && e.type !== 'hidden' && !e.closest('fieldset:disabled'))
          .map((e) => e.getAttribute('data-testid') ?? e.getAttribute('aria-label') ?? e.outerHTML.slice(0, 80)),
      );
      s.check('in "Sửa" every cell is locked but "Ghi chú"', open.length === 1 && open[0] === 'stay-note', open);
      await ui.tid(page, 'stay-note').fill('đã lưu hồ sơ giấy tại kho');
      await ui.tid(page, 'stay-save').first().click();
      await page.waitForTimeout(600);
      await page.settle();
      s.check('the new note is saved', (await ctx.q.entryById(rec.entry.id)).note === 'đã lưu hồ sơ giấy tại kho');
      const again = await command(ctx, 'cb1', rec.entry.id, 'restore', { restoreDecisionNumber: '99/QĐ-PH', restoreDecisionDate: '2026-12-10', restoreBasis: 'thử', restoreResult: 'DANG_XAC_MINH' });
      s.check('a second restoration sent straight to the server is refused in words', refused(again) && /[a-zà-ỹ]{3,}/i.test(JSON.stringify(again.body)), said(again));
      const review = await command(ctx, 'cb1', rec.entry.id, 'reviews', { reviewedOn: '2026-12-10', period: 'MONTH', content: 'thử' });
      s.check('a review sent straight to the server is refused too', refused(review), said(review));
      const after = await ctx.q.entryById(rec.entry.id);
      s.check('the entry did not change and the review tab has no new line', after.status === 'RESTORED' && after.restoreDecisionNumber === before.entry.restoreDecisionNumber && (await reviews()) === before.reviews);
    },
  },

  'SDC-04-16': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const gone = await R.expired(ctx, '0416HET');
      const red = await R.held(ctx, '0416DO', { occurredOn: '2017-02-14', D: '2027-02-14' });
      const far = await R.held(ctx, '0416XA');
      const none = await R.held(ctx, '0416KAD', { D: null, mode: 'NOT_APPLICABLE' });
      const page = await ctx.page('cb1');
      for (const [name, rec, wanted] of [['R-HET-1', gone, true], ['R-DO-1', red, false], ['R-KHONG-MAU', far, false], ['R-KAD', none, false]]) {
        await R.open(ctx, page, rec.entry.id);
        const has = (await ui.tid(page, 'stay-recognise-expiry').count()) === 1;
        s.check(`${name} ${wanted ? 'has' : 'does not have'} "Ghi nhận hết thời hiệu"`, has === wanted, await R.barOf(page));
      }
      const direct = await command(ctx, 'cb1', red.entry.id, 'recognise-expiry', { decisionNumber: '30/QĐ', decisionDate: '2026-12-10', result: 'TDC_HET_THOI_HIEU' });
      s.adapter(CODES);
      s.check('sent straight to the server for R-DO-1 it is refused with words about the limitation still running', refused(direct) && /còn thời hiệu/i.test(wordsOf(direct)), [said(direct), wordsOf(direct)]);
      s.check('the entry is still in force, the incident still suspended', (await ctx.q.entryById(red.entry.id)).status === 'ACTIVE' && (await B.statusOf(ctx, red.code)) === 'TAM_DINH_CHI');
    },
  },

  'SDC-04-17': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const rec = await R.held(ctx, '0417', { severity: null, D: null });
      const page = await ctx.page('cb1');
      await R.open(ctx, page, rec.entry.id);
      s.check('R-CDL has "Ghi nhận hết thời hiệu"', (await ui.tid(page, 'stay-recognise-expiry').count()) === 1, await R.barOf(page));
      await openExpiry(ctx, page);
      await fillExpiry(ctx, page, { number: '31/QĐ', result: 'Tạm đình chỉ hết thời hiệu' });
      const field = await ui.textOf(ui.tid(page, 'expiry-field-reason'));
      s.check('the dialog marks "Lý do" as required', /Lý do[^*]{0,40}\*/.test(field) || (await ui.tid(page, 'expiry-reason').getAttribute('aria-required')) === 'true', field);
      await confirmExpiry(page);
      const after = await ui.textOf(ui.tid(page, 'expiry-field-reason'));
      s.check('left empty: the error is by the cell, the other cells keep their values', (await ui.tid(page, 'expiry-done').count()) === 0 && /[Bb]ắt buộc/.test(after) && (await ui.tid(page, 'expiry-decision-number').inputValue()) === '31/QĐ', after);
      const reason = 'sổ giấy ghi tội ít nghiêm trọng, xảy ra năm 2015';
      await fillExpiry(ctx, page, { number: undefined, date: undefined, reason });
      await confirmExpiry(page);
      s.check('with the reason it is recorded', (await ui.tid(page, 'expiry-done').count()) === 1, await ui.textOf(ui.tid(page, 'expiry-error')));
      const entry = await ctx.q.entryById(rec.entry.id);
      s.check('the entry is "Hết thời hiệu" and the incident "TĐC hết thời hiệu"', entry.status === 'EXPIRED' && (await B.statusOf(ctx, rec.code)) === 'TDC_HET_THOI_HIEU', [entry.status, await B.statusOf(ctx, rec.code)]);
      await R.open(ctx, page, rec.entry.id);
      const history = await historyWords(ctx, page);
      s.check('the history holds the reason typed', history.includes(reason), history.slice(-600));
    },
  },

  'SDC-04-18': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const first = await R.expired(ctx, '0418A');
      const second = await R.expired(ctx, '0418B');
      const page = await ctx.page('cb1');
      await ui.goList(page, 'tdc');
      const before = { active: await R.card(ctx, page, 'active'), expired: await R.card(ctx, page, 'expired') };
      await R.open(ctx, page, first.entry.id);
      await openExpiry(ctx, page);
      await ui.tid(page, 'expiry-result-trigger').click();
      await page.settle(300);
      const choices = (await page.locator('[data-testid^="expiry-result-option-"]').allInnerTexts()).map(ui.clean);
      await page.keyboard.press('Escape');
      s.check('the result has exactly "TĐC hết thời hiệu" and "TĐC hết thời hiệu, không khởi tố"', JSON.stringify(choices) === JSON.stringify(['Tạm đình chỉ hết thời hiệu', 'Tạm đình chỉ hết thời hiệu, không khởi tố']), choices);
      await fillExpiry(ctx, page, { result: 'Tạm đình chỉ hết thời hiệu' });
      await confirmExpiry(page);
      const missing = await ui.textOf(ui.tid(page, 'expiry-field-decisionNumber'));
      s.check('without the number the error is by the cell', (await ui.tid(page, 'expiry-done').count()) === 0 && /[Bb]ắt buộc/.test(missing), missing);
      await fillExpiry(ctx, page, { number: '32/QĐ', date: undefined });
      await confirmExpiry(page);
      s.check('complete, it is recorded', (await ui.tid(page, 'expiry-done').count()) === 1, await ui.textOf(ui.tid(page, 'expiry-error')));
      await R.open(ctx, page, second.entry.id);
      await openExpiry(ctx, page);
      await fillExpiry(ctx, page, { number: '33/QĐ', result: 'Tạm đình chỉ hết thời hiệu, không khởi tố' });
      await confirmExpiry(page);
      s.check('VV-HET-1 is "TĐC hết thời hiệu"', (await B.statusOf(ctx, first.code)) === 'TDC_HET_THOI_HIEU', await B.statusOf(ctx, first.code));
      s.check('VV-HET-2 is "TĐC hết thời hiệu, không khởi tố"', (await B.statusOf(ctx, second.code)) === 'TDC_HTH_KHONG_KT', await B.statusOf(ctx, second.code));
      for (const rec of [first, second]) {
        await R.open(ctx, page, rec.entry.id);
        s.check(`${rec.entry.code} is "Hết thời hiệu"`, /Hết thời hiệu/.test(await head(ctx, page)), await head(ctx, page));
      }
      await ui.goList(page, 'tdc');
      const after = { active: await R.card(ctx, page, 'active'), expired: await R.card(ctx, page, 'expired') };
      s.check('cards "Đã hết thời hiệu" and "Đang hiệu lực" each down 2', after.active === before.active - 2 && after.expired === before.expired - 2, [before, after]);
    },
  },

  'SDC-04-19': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      await H.releaseNow(ctx);
      const va = await B.newCase(ctx, '0419', { status: 'TAM_DINH_CHI', severity: 'IT_NGHIEM_TRONG', occurredOn: '2021-06-01', subjects: ['Lê Văn An'] });
      await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1, "investigationPhase" = NULL WHERE "id" = $1`, [va.id]);
      const entry = await B.newEntry(ctx, '0419', { case: va.id, previous: 'DANG_DIEU_TRA', severity: 'IT_NGHIEM_TRONG', occurredOn: '2021-06-01', D: '2026-06-01', accused: [['Lê Văn An', 1990, `uat-case-${va.code}-s1`]] });
      await B.governed(ctx, async () => {
        const cb1 = await ctx.page('cb1');
        const tt1 = await ctx.page('tt1');
        const doc1 = await B.uploadDocument(ctx, va.id, 'QĐ 35/QĐ');
        const doc2 = await B.uploadDocument(ctx, va.id, 'QĐ 10/QĐ-ĐC');
        await R.open(ctx, cb1, entry.id);
        await openExpiry(ctx, cb1);
        await fillExpiry(ctx, cb1, { number: '35/QĐ' });
        await confirmExpiry(cb1);
        if (await ui.tid(cb1, 'expiry-open-action').count()) await ui.tid(cb1, 'expiry-open-action').click();
        await cb1.waitForURL(/\/governance/, { timeout: 30000 }).catch(() => {});
        if (!cb1.url().includes(`/cases/${va.id}/governance`)) throw new Error(`the recognition did not lead to the legal action: ${await ui.textOf(ui.tid(cb1, 'expiry-error'))} ${cb1.url()}`);
        await cb1.waitForFunction(() => document.querySelector('[aria-label="Phiên bản quy tắc đã công bố"]')?.value, null, { timeout: 30000 }).catch(() => {});
        await cb1.settle();
        const opened = await B.byLabel(cb1, 'Thao tác nghiệp vụ').evaluate((el) => ({ value: el.value, label: el.options[el.selectedIndex]?.textContent }));
        const filled = [await B.byLabel(cb1, 'Số quyết định').inputValue(), await B.byLabel(cb1, 'Ngày quyết định').inputValue()];
        s.check('the action opened is the recognition (REVIEW_EXPIRY), not a discontinuation', opened.value === 'REVIEW_EXPIRY', opened);
        s.check('the number and day typed are filled in already', filled[0] === '35/QĐ' && filled[1] === '2026-12-10', filled);
        const act = async (number, date, doc) => {
          await B.fillDecision(cb1, { number, date, doc });
          const evaluation = B.byLabel(cb1, 'Kết quả đánh giá hết thời hạn');
          if (await evaluation.count()) await evaluation.selectOption('EXPIRED_VERIFIED');
          if (await ui.tid(cb1, 'register-group').count()) await B.fillRegisterGroup(ctx, cb1, { team: 'Tổ công tác Số 1', officer: 'Nguyễn Văn Bình' });
          // The recognition dialog leaves a draft, which is saved again with the source document; otherwise a new one.
          const drafted = (await B.requestsOf(ctx, va.id)).find((r) => r.status === 'DRAFT');
          let id = drafted?.id;
          if (id) await B.pressAndWait(cb1, 'Lưu sửa dự thảo và hủy phê duyệt cũ');
          else id = await B.saveDraft(ctx, cb1, va.id);
          if (id) await B.submitDraft(ctx, cb1, id);
          return { id, row: (await B.requestsOf(ctx, va.id)).find((r) => r.id === id), alerts: await B.alerts(cb1) };
        };
        const review = await act('35/QĐ', '2026-12-10', doc1);
        s.check('it is submitted', review.row?.status === 'SUBMITTED', review);
        await R.open(ctx, cb1, entry.id);
        const note = await ui.textOf(ui.tid(cb1, 'pending-action'));
        s.check('while it waits: entry in force with "Đang chờ duyệt: <the action>", case "Tạm đình chỉ"', /Đang hiệu lực/.test(await head(ctx, cb1)) && /Đang chờ duyệt: \S/.test(note) && (await B.caseStatusOf(ctx, va.id)) === 'TAM_DINH_CHI', note);
        const approveAndRun = async (id) => {
          await B.reviewRequest(ctx, tt1, va.id, id, true);
          await B.openDraft(ctx, tt1, id);
          return B.executeRequest(ctx, tt1);
        };
        s.check('tt1 approves and executes REVIEW_EXPIRY', await approveAndRun(review.id), await B.alerts(tt1));
        await R.open(ctx, cb1, entry.id);
        const confirmed = await ui.textOf(ui.tid(cb1, 'expiry-confirmed'));
        s.check('the entry stays "Đang hiệu lực" with "Đã xác nhận hết thời hiệu"', /Đang hiệu lực/.test(await head(ctx, cb1)) && /Đã xác nhận hết thời hiệu/.test(confirmed || (await pageWords(cb1))), [await head(ctx, cb1), confirmed]);
        s.check('the case stays "Tạm đình chỉ" and the discontinuation register has nothing of it', (await B.caseStatusOf(ctx, va.id)) === 'TAM_DINH_CHI' && (await B.entriesOfCaseId(ctx, va.id)).every((e) => e.register === 'SUSPENSION'));

        await B.goLegal(ctx, cb1, va.id);
        await B.chooseAction(cb1, 'DISCONTINUE_EXPIRED');
        const end = await act('10/QĐ-ĐC', '2026-12-11', doc2);
        s.check('the discontinuation for expiry is submitted', end.row?.status === 'SUBMITTED', end);
        s.check('tt1 approves and executes it', end.id && (await approveAndRun(end.id)), await B.alerts(tt1));
        s.check('the case is "Đình chỉ"', (await B.caseStatusOf(ctx, va.id)) === 'DINH_CHI', await B.caseStatusOf(ctx, va.id));
        await R.open(ctx, cb1, entry.id);
        s.check('the suspension entry is "Chuyển đình chỉ"', /Chuyển đình chỉ/.test(await head(ctx, cb1)), await head(ctx, cb1));
        const dc = (await B.entriesOfCaseId(ctx, va.id)).find((e) => e.register === 'DISCONTINUATION');
        s.check('a new entry of the discontinuation register with "10/QĐ-ĐC"', dc?.decisionNumber === '10/QĐ-ĐC', dc && [dc.code, dc.decisionNumber]);
        await ui.tid(cb1, 'stay-link-continued').click();
        await ui.shows(ui.tid(cb1, 'stay-link-previous'));
        await cb1.settle();
        s.check('from the old entry to the new one', cb1.url().endsWith(dc.id), cb1.url());
        const words = await pageWords(cb1);
        s.check('the discontinuation entry says "Đã hết thời hiệu" and has no "Phục hồi"', /Đã hết thời hiệu/.test(words) && (await ui.tid(cb1, 'stay-restore').count()) === 0, (await ui.textOf(ui.tid(cb1, 'limitation-section'))).slice(0, 300));
        await ui.tid(cb1, 'stay-link-previous').click();
        await ui.shows(ui.tid(cb1, 'stay-link-continued'));
        s.check('and back to the suspension entry', cb1.url().endsWith(entry.id), cb1.url());
      });
    },
  },

  'SDC-04-20': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const old = await B.newEntry(ctx, '0420VV', { severity: 'IT_NGHIEM_TRONG', occurredOn: '1999-03-01', D: '2004-03-01', officer: null, officerName: 'Trần Văn Cũ', source: 'EXCEL', decisionNumber: '1949A/QĐ-ĐTTH', decisionDate: '1999-07-26' });
      const oldCase = await B.newEntry(ctx, '0420VA', { kind: 'CASE', severity: 'IT_NGHIEM_TRONG', occurredOn: '2015-01-01', D: '2020-01-01', source: 'EXCEL' });
      const total = async () => [await ctx.q.count(`SELECT count(*) n FROM "incidents"`), await ctx.q.count(`SELECT count(*) n FROM "cases"`), await ctx.q.count(`SELECT count(*) n FROM "case_action_requests"`)];
      const before = await total();
      const page = await ctx.page('tt1');
      for (const [entry, number] of [[old, '34/QĐ'], [oldCase, '11/QĐ-ĐC']]) {
        await R.open(ctx, page, entry.id);
        await openExpiry(ctx, page);
        await fillExpiry(ctx, page, { number });
        if (await ui.tid(page, 'expiry-result-trigger').count()) await fillExpiry(ctx, page, { date: undefined, result: 'Tạm đình chỉ hết thời hiệu' });
        await confirmExpiry(page);
        s.check(`${entry.code}: recorded at once in the register`, (await ui.tid(page, 'expiry-done').count()) === 1, await ui.textOf(ui.tid(page, 'expiry-error')));
      }
      s.check('the incident entry is "Hết thời hiệu"', (await ctx.q.entryById(old.id)).status === 'EXPIRED', (await ctx.q.entryById(old.id)).status);
      await R.open(ctx, page, oldCase.id);
      s.check('the case entry is "Chuyển đình chỉ"', /Chuyển đình chỉ/.test(await head(ctx, page)), await head(ctx, page));
      const forward = ui.tid(page, 'stay-link-continued');
      s.check('with a link to a new entry of the discontinuation register', (await forward.count()) === 1, await ui.textOf(forward));
      await forward.click();
      await ui.shows(ui.tid(page, 'stay-link-previous'));
      await page.settle();
      const newId = page.url().split('/').pop();
      const made = await ctx.q.entryById(newId);
      s.check('the new one is attached to no record and says "Sinh từ bản ghi" with the old code', !made.caseId && !made.incidentId && (await ui.textOf(ui.tid(page, 'stay-link-previous'))) === `Sinh từ bản ghi ${oldCase.code}`, [made.caseId, await ui.textOf(ui.tid(page, 'stay-link-previous'))]);
      await ui.goList(page, 'dc');
      await ui.tid(page, 'stay-card-unlinked').click();
      await page.settle();
      await B.registerSearch(ctx, page, made.code);
      s.check('it is in the card "Chưa gắn hồ sơ gốc" of the discontinuation register', (await ui.table(page)).rows.some((r) => r.cells['Mã'] === made.code), (await ui.table(page)).rows);
      const after = await total();
      s.check('no incident or case was created, no legal action opened', JSON.stringify(before) === JSON.stringify(after), [before, after]);
    },
  },

  'SDC-04-21': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const gone = await R.expired(ctx, '0421');
      const va = await B.newCase(ctx, '0421', { status: 'DINH_CHI' });
      await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1 WHERE "id" = $1`, [va.id]);
      const dc = await B.newEntry(ctx, '0421DC', { case: va.id, register: 'DISCONTINUATION', previous: 'DANG_DIEU_TRA', severity: 'IT_NGHIEM_TRONG', occurredOn: '2021-06-01', D: '2026-06-01' });
      const page = await ctx.page('tt1');
      for (const [name, id, register] of [['R-HET-1', gone.entry.id, 'tdc'], ['R-DC-HET', dc.id, 'dc']]) {
        await R.open(ctx, page, id, register);
        const words = await pageWords(page);
        s.check(`${name} has no "Phục hồi" and says why in its place`, (await ui.tid(page, 'stay-restore').count()) === 0 && words.includes(EXPIRED_SENTENCE), await ui.textOf(ui.tid(page, 'stay-restore-blocked')));
      }
      s.adapter(CODES);
      await B.governed(ctx, async () => {
        for (const [name, id] of [['R-HET-1', gone.entry.id], ['R-DC-HET', dc.id]]) {
          const res = await command(ctx, 'tt1', id, 'restore', { restoreDecisionNumber: '26/QĐ-PH', restoreDecisionDate: '2026-12-10', restoreBasis: 'thử' });
          s.check(`${name}: the restoration sent straight to the server is refused with words about the expiry`, refused(res) && /hết thời hiệu/i.test(wordsOf(res)), [said(res), wordsOf(res)]);
        }
      });
      s.check('the two entries and records are unchanged, no legal action opened', (await ctx.q.entryById(gone.entry.id)).status === 'ACTIVE' && (await ctx.q.entryById(dc.id)).status === 'ACTIVE' && (await B.statusOf(ctx, gone.code)) === 'TAM_DINH_CHI' && (await B.caseStatusOf(ctx, va.id)) === 'DINH_CHI' && (await B.requestsOf(ctx, va.id)).length === 0);
    },
  },

  'SDC-04-22': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const rec = await R.expired(ctx, '0422');
      const page = await ctx.page('tt1');
      await R.open(ctx, page, rec.entry.id);
      await B.entryTab(page, 'limitation');
      await ui.tid(page, 'limitation-action-manual').click();
      await ui.shows(ui.tid(page, 'limitation-adjust-ends-on'));
      const reason = 'có thời gian đối tượng trốn, tính lại theo kết luận của VKS';
      await ui.tid(page, 'limitation-adjust-ends-on').fill('2031-11-29');
      await ui.tid(page, 'limitation-adjust-reason').fill(reason);
      await ui.tid(page, 'limitation-adjust-confirm').click();
      await ui.shows(ui.tid(page, 'limitation-adjust-done'));
      await ui.tid(page, 'limitation-adjust-close').click();
      await page.settle(600);
      const section = await ui.textOf(ui.tid(page, 'limitation-section'));
      const bar = await R.barOf(page);
      s.check('"Thời hiệu" reads 29/11/2031, no "Đã hết"', section.includes('29/11/2031') && !/Đã hết/.test(section), section);
      s.check('"Ghi nhận hết thời hiệu" is gone and "Phục hồi" appears, on the same screen', !bar.includes('stay-recognise-expiry') && bar.includes('stay-restore'), bar);
      const res = await R.restoreOnScreen(ctx, page, { number: '27/QĐ-PH' });
      s.check('the restoration succeeds: the incident goes back to "Đang xác minh", the entry "Đã phục hồi"', !!res.done && (await B.statusOf(ctx, rec.code)) === 'DANG_XAC_MINH' && (await ctx.q.entryById(rec.entry.id)).status === 'RESTORED', res.after);
      await R.open(ctx, page, rec.entry.id);
      const history = await historyWords(ctx, page);
      const rows = (await page.locator('[data-testid="stay-history-row"]').allInnerTexts()).map(ui.clean);
      const limit = rows.findIndex((r) => r.includes('29/11/2031') && r.includes(reason));
      const restore = rows.findIndex((r) => /[Pp]hục hồi/.test(r) && !r.includes(reason));
      s.check('the history has the line of the limitation (29/11/2026 → 29/11/2031, reason, tt1)', limit >= 0 && rows[limit].includes('29/11/2026') && /Phạm Quốc Tuấn/.test(rows[limit]), rows);
      s.check('before the line of the restoration (the list is newest first, so it stands below it)', limit >= 0 && restore >= 0 && restore < limit, { rows, history: history.slice(-200) });
    },
  },

  'SDC-04-23': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const rec = await R.held(ctx, '0423', {});
      const before = await R.incidentCells(ctx, rec.id);
      const n = (await R.statusRows(ctx, rec.id)).length;
      await B.restoreByApi(ctx, rec.entry.id, { restoreDecisionDate: '2026-12-08' });
      await ctx.pg.query(`UPDATE "stay_entries" SET "endedAt" = '2026-12-08 02:00:00' WHERE "id" = $1`, [rec.entry.id]);
      const page = await ctx.page('cb1');
      await R.open(ctx, page, rec.entry.id);
      s.check('R-PH-1 has "Huỷ phục hồi"', (await ui.tid(page, 'stay-undoRestore').count()) === 1, await R.barOf(page));
      const words = await undo(ctx, page, 'undoRestore');
      s.check('the box says the incident goes back to "Tạm đình chỉ" and the entry to "Đang hiệu lực"', /Tạm đình chỉ/.test(words) && /đang hiệu lực/i.test(words), words);
      const error = await ui.textOf(ui.tid(page, 'stay-lifecycle-undoRestore'));
      s.check('without a reason it is stopped with the error by the cell', (await ctx.q.entryById(rec.entry.id)).status === 'RESTORED' && /[Bb]ắt buộc|[Nn]hập lý do/.test(error), error);
      const reason = 'nhập nhầm quyết định của vụ khác';
      await ui.tid(page, 'stay-lifecycle-reason').fill(reason);
      await ui.tid(page, 'stay-lifecycle-confirm').click();
      await page.waitForTimeout(800);
      await page.settle();
      const entry = await ctx.q.entryById(rec.entry.id);
      const after = await R.incidentCells(ctx, rec.id);
      s.check('the incident is "Tạm đình chỉ", the entry "Đang hiệu lực" with no restoration decision', after.status === 'TAM_DINH_CHI' && entry.status === 'ACTIVE' && !entry.restoreDecisionNumber, [after.status, entry.status, entry.restoreDecisionNumber]);
      s.check('the restoration cells and the deadline of the incident are as before', JSON.stringify(after) === JSON.stringify(before), [before, after]);
      s.check('its status history has no line of the restoration left and none added', (await R.statusRows(ctx, rec.id)).length === n, [n, await R.statusRows(ctx, rec.id)]);
      s.adapter('the status history and the cells of the incident were read by SQL');
      await R.open(ctx, page, rec.entry.id);
      const history = await historyWords(ctx, page);
      s.check('the history of the entry has the line of the cancellation with reason and person', history.includes(reason) && /Nguyễn Văn Bình/.test(history), history.slice(-600));
      await B.entryTab(page, 'general');
      const bar = await R.barOf(page);
      s.check('"Phục hồi" is back', bar.includes('stay-restore'), bar);
      const qt = await ctx.page('qt');
      await qt.goto(`${ui.WEB}/admin/audit-logs`);
      await qt.settle(800);
      const audit = await ctx.q.many(`SELECT "action" FROM "audit_logs" WHERE "subjectId" = $1 AND "action" = 'STAY_ENTRY_RESTORE_UNDONE'`, [rec.entry.id]);
      s.check('the audit log has one cancellation line for this entry', audit.length === 1, audit);
      s.adapter('the audit log was read by SQL, not on its screen');
    },
  },

  'SDC-04-24': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const a = await restoredOn(ctx, '0424A', '2026-11-01');
      const b = await restoredOn(ctx, '0424B', '2026-12-03');
      const c = await restoredOn(ctx, '0424C', '2026-12-04');
      const d = await restoredOn(ctx, '0424D', '2026-12-09');
      for (const status of ['DA_PHAN_CONG', 'DA_GIAI_QUYET']) {
        const res = await ctx.call('cb1', 'PATCH', `/incidents/${d.id}/status`, { status });
        if (!ok2xx(res)) await ctx.pg.query(`UPDATE "incidents" SET "status" = $2 WHERE "id" = $1`, [d.id, status]);
      }
      await H.releaseNow(ctx);
      const va = await B.newCase(ctx, '0424E', { status: 'DANG_DIEU_TRA' });
      await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1, "investigationPhase" = 'RESTORED' WHERE "id" = $1`, [va.id]);
      const e = await B.newEntry(ctx, '0424E', { case: va.id, status: 'RESTORED', previous: 'DANG_DIEU_TRA', restore: ['08/QĐ-PH', '2026-12-09'] });
      const page = await ctx.page('cb1');
      for (const [name, id, wanted] of [['(a) 40 days', a.entry.id, false], ['(b) the 8th day', b.entry.id, false], ['(c) the 7th day', c.entry.id, true], ['(d) the record moved on', d.entry.id, false], ['(e) a governed case', e.id, false]]) {
        await R.open(ctx, page, id);
        const has = (await ui.tid(page, 'stay-undoRestore').count()) === 1;
        s.check(`${name}: ${wanted ? 'has' : 'no'} "Huỷ phục hồi"`, has === wanted, await R.barOf(page));
      }
      const answers = [];
      for (const [name, id, pattern] of [
        ['(a)', a.entry.id, /quá|ngày/i],
        ['(b)', b.entry.id, /quá|ngày/i],
        ['(d)', d.entry.id, /đã (được )?(đổi|chuyển|thay đổi|sang trạng thái khác)/i],
        ['(e)', e.id, /hành động pháp lý/i],
      ]) {
        const res = await command(ctx, 'cb1', id, 'undo-restore', { reason: 'nhập nhầm' });
        answers.push(res.status);
        s.check(`${name}: sent straight to the server it is refused in words that give the reason`, refused(res) && pattern.test(wordsOf(res)), [said(res), wordsOf(res)]);
      }
      s.check('nothing changed', (await ctx.q.entryById(a.entry.id)).status === 'RESTORED' && (await ctx.q.entryById(b.entry.id)).status === 'RESTORED' && (await ctx.q.entryById(d.entry.id)).status === 'RESTORED' && (await B.statusOf(ctx, d.code)) === 'DA_GIAI_QUYET' && (await ctx.q.entryById(e.id)).status === 'RESTORED');
      s.adapter('(a) to (c): restored through the product, then the day of the ending moved by SQL; (e): a fixture entry, not one restored by a legal action');
      s.adapter(CODES);
    },
  },

  'SDC-04-25': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const linked = await R.expired(ctx, '0425A');
      const n = (await R.statusRows(ctx, linked.id)).length;
      const alone = await B.newEntry(ctx, '0425B', { severity: 'IT_NGHIEM_TRONG', occurredOn: '1999-03-01', D: '2004-03-01', officer: null, officerName: 'Trần Văn Cũ', source: 'EXCEL' });
      for (const [id, number] of [[linked.entry.id, '32/QĐ'], [alone.id, '34/QĐ']]) {
        const res = await command(ctx, 'tt1', id, 'recognise-expiry', { decisionNumber: number, decisionDate: '2026-12-10', result: 'TDC_HET_THOI_HIEU' });
        if (!ok2xx(res)) throw new Error(`precondition: the recognition answered ${said(res)}`);
      }
      const reason = 'chọn nhầm bản ghi';
      const cb1 = await ctx.page('cb1');
      await R.open(ctx, cb1, linked.entry.id);
      s.check('R-HET-1 has "Huỷ ghi nhận"', (await ui.tid(cb1, 'stay-undoExpiry').count()) === 1, await R.barOf(cb1));
      await undo(ctx, cb1, 'undoExpiry', reason);
      const back = await ctx.q.entryById(linked.entry.id);
      await R.open(ctx, cb1, linked.entry.id);
      const section = await ui.textOf(ui.tid(cb1, 'stay-form'));
      s.check('it is "Đang hiệu lực" again, "Đã hết thời hiệu", with "Ghi nhận hết thời hiệu" back', back.status === 'ACTIVE' && /hết thời hiệu/i.test(section) && (await ui.tid(cb1, 'stay-recognise-expiry').count()) === 1, [back.status, await R.barOf(cb1)]);
      s.check('the incident is "Tạm đình chỉ" again and its history has no line of the recognition', (await B.statusOf(ctx, linked.code)) === 'TAM_DINH_CHI' && (await R.statusRows(ctx, linked.id)).length === n, await R.statusRows(ctx, linked.id));
      const tt1 = await ctx.page('tt1');
      await R.open(ctx, tt1, alone.id);
      await undo(ctx, tt1, 'undoExpiry', reason);
      s.check('R-1999 is "Đang hiệu lực" again', (await ctx.q.entryById(alone.id)).status === 'ACTIVE', (await ctx.q.entryById(alone.id)).status);
      for (const [page, id] of [[cb1, linked.entry.id], [tt1, alone.id]]) {
        await R.open(ctx, page, id);
        const history = await historyWords(ctx, page);
        s.check('the history has the line of the cancellation with the reason', history.includes(reason), history.slice(-500));
      }
      const va = await B.newCase(ctx, '0425C', { status: 'DINH_CHI' });
      await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1 WHERE "id" = $1`, [va.id]);
      const moved = await B.newEntry(ctx, '0425C', { case: va.id, status: 'MOVED_TO_DISCONTINUATION', previous: 'DANG_DIEU_TRA', D: '2026-06-01' });
      await R.open(ctx, cb1, moved.id);
      s.check('an entry of a governed case moved on by a legal action has no "Huỷ ghi nhận"', (await ui.tid(cb1, 'stay-undoExpiry').count()) === 0, await R.barOf(cb1));
      s.adapter('the two recognitions were made by the command of the dialog (SDC-04-18 and 04-20 drive the dialog itself); the moved entry of the governed case is a fixture');
    },
  },

  'SDC-04-27': {
    last: true,
    run: async (s, ctx) => {
      const { ui } = ctx;
      const rec = await R.held(ctx, '0427', { D: '2030-01-01', severity: 'NGHIEM_TRONG', occurredOn: '2020-01-01' });
      const n = (await R.statusRows(ctx, rec.id)).length;
      const times = (await R.incidentCells(ctx, rec.id)).times;
      const before = await reportNumbers(ctx);
      s.check('snapshot A: every report answered', Object.values(before).every((v) => v.status < 300), Object.fromEntries(Object.entries(before).map(([k, v]) => [k, v.status])));
      const page = await ctx.page('cb1');
      await R.open(ctx, page, rec.entry.id);
      await R.restoreOnScreen(ctx, page, { number: '28/QĐ-PH' });
      s.check(`after the restoration the history has N + 2 lines (N = ${n})`, (await R.statusRows(ctx, rec.id)).length === n + 2, await R.statusRows(ctx, rec.id));
      const during = await reportNumbers(ctx);
      s.check('control: while it is restored the same comparison sees a difference', JSON.stringify(during) !== JSON.stringify(before));
      await R.open(ctx, page, rec.entry.id);
      const reason = 'nhập nhầm quyết định của vụ khác';
      await undo(ctx, page, 'undoRestore', reason);
      s.check('after the undo the history is back to exactly N lines', (await R.statusRows(ctx, rec.id)).length === n, await R.statusRows(ctx, rec.id));
      const after = await reportNumbers(ctx);
      const changed = Object.keys(before).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
      s.check('every number of the TĐC report, Phụ lục 1 to 6 and the monthly package is as before', changed.length === 0, changed.map((k) => [k, JSON.stringify(before[k]).slice(0, 200), JSON.stringify(after[k]).slice(0, 200)]));
      s.check('the incident was not counted one more suspension', (await R.incidentCells(ctx, rec.id)).times === times);
      await R.open(ctx, page, rec.entry.id);
      const history = await historyWords(ctx, page);
      s.check('the history tab of the entry has the restoration and its cancellation with the reason', history.includes(reason) && /28\/QĐ-PH|[Pp]hục hồi/.test(history), history.slice(-600));
      const audit = await ctx.q.many(`SELECT "action", "userId", "metadata"::text AS metadata FROM "audit_logs" WHERE "subjectId" = $1 AND "action" IN ('STAY_ENTRY_RESTORED','STAY_ENTRY_RESTORE_UNDONE')`, [rec.entry.id]);
      s.check('the audit log has both lines of cb1, with no content of the record', audit.length === 2 && audit.every((r) => r.userId === ctx.ui.L.userId('cb1') && !/Vụ việc mẫu|Nội dung/.test(r.metadata ?? '')), audit);
      s.adapter('the report numbers were read from the report routes with the session of qt, the history lines and the audit log by SQL; the TĐC report screen shows no rows at all (see SDC-03-18)');
    },
  },
};

/** The seeded fault: the officer's name the history lines show is changed, so SDC-04-22 and 04-23 must go red. */
const SEEDED_FAULT = {
  break: async (ctx) => ctx.pg.query(`UPDATE "users" SET "firstName" = 'Tấn' WHERE "id" = 'uat-u-tt1'`),
  restore: async (ctx) => ctx.pg.query(`UPDATE "users" SET "firstName" = 'Tuấn' WHERE "id" = 'uat-u-tt1'`),
};

module.exports = { SCENARIOS, NOT_RUNNABLE: {}, SEEDED_FAULT };
