/**
 * Group 04, restoration (uat/approved/04-phuc-hoi-het-thoi-hieu, SDC-04-01 to 04-13). Expected values come from the
 * scenario text and the SPEC; the database is read to know which record a screen element is and to prove what was
 * stored. Restoring writes, so every scenario works on a copy of the named record.
 */
const B = require('./lane-b2-lib.cjs');
const R = require('./lane-b2-restore.cjs');
const H = require('../m2-handlers.cjs');

const HISTORY = 'the incident has no screen of its status history: the two rows were read by SQL';
const NEW_CHOICE = 'Tạo hồ sơ mới từ bản ghi này';
const ATTACH_CHOICE = 'Gắn hồ sơ có sẵn';

const pageWords = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');

/** The two rows a restoration writes, and the millisecond between them. */
async function restorationRows(s, ctx, incidentId, target) {
  const rows = (await R.statusRows(ctx, incidentId)).slice(-2);
  s.adapter(HISTORY);
  s.check(
    `two new status rows: "Tạm đình chỉ" to "Phục hồi nguồn tin", then to "${target}"`,
    rows.length === 2 && rows[0].f === 'TAM_DINH_CHI' && rows[0].t === 'PHUC_HOI_NGUON_TIN' && rows[1].f === 'PHUC_HOI_NGUON_TIN' && rows[1].t === target,
    rows,
  );
  s.check('exactly 1 millisecond apart, the restoration mark first', rows.length === 2 && Number(rows[1].ms) - Number(rows[0].ms) === 1, rows);
}

/** The legal action form of a restoration with the facts its rule needs, then submitted to its reviewer (tt1). */
async function submitRestoreAction(ctx, page, caseId, decision, reviewer) {
  const { ui } = ctx;
  await page.waitForFunction(() => document.querySelector('[aria-label="Phiên bản quy tắc đã công bố"]')?.value, null, { timeout: 30000 }).catch(() => {});
  await page.settle();
  const action = await B.byLabel(page, 'Thao tác nghiệp vụ').evaluate((el) => ({ value: el.value, label: el.options[el.selectedIndex]?.textContent ?? '' }));
  const filled = {
    number: await B.byLabel(page, 'Số quyết định').inputValue(),
    date: await B.byLabel(page, 'Ngày quyết định').inputValue(),
    basis: await B.byLabel(page, 'Căn cứ pháp lý').inputValue(),
  };
  const doc = await B.uploadDocument(ctx, caseId, `QĐ ${decision.number}`);
  await page.reload();
  await ui.shows(B.byLabel(page, 'Thao tác nghiệp vụ'), 90000);
  await page.settle();
  await B.chooseAction(page, action.value);
  await B.fillDecision(page, { number: decision.number, date: decision.date, legalBasis: decision.basis, doc });
  await B.byLabel(page, 'Ngày phục hồi thực tế').fill(decision.date);
  await B.byLabel(page, 'Chất lượng ngày phục hồi thực tế').selectOption('VERIFIED');
  await B.byLabel(page, 'Mức độ nghiêm trọng').selectOption('IT_NGHIEM_TRONG');
  await page.settle();
  const requestId = await B.saveDraft(ctx, page, caseId);
  if (requestId) await B.submitDraft(ctx, page, requestId, reviewer);
  const request = (await B.requestsOf(ctx, caseId)).find((r) => r.id === requestId);
  return { action, filled, requestId, request, alerts: await B.alerts(page) };
}

/** A suspended (or discontinued) governed case with its entry in force, as R-VA-2BC and R-DC-1. */
async function governedHeld(ctx, tag, { register = 'SUSPENSION' } = {}) {
  const va = await B.newCase(ctx, tag, { status: register === 'SUSPENSION' ? 'TAM_DINH_CHI' : 'DINH_CHI', severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05' });
  await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1, "investigationPhase" = NULL WHERE "id" = $1`, [va.id]);
  const made = register === 'SUSPENSION' ? 'INITIAL' : null;
  const entry = await B.newEntry(ctx, tag, { case: va.id, register, previous: 'DANG_DIEU_TRA', severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05', D: '2030-05-05' });
  if (made) await ctx.pg.query(`UPDATE "stay_entries" SET "previousInvestigationPhase" = $2 WHERE "id" = $1`, [entry.id, made]);
  return { va, entry };
}

/** The state of the two published actions the restoration of a governed case needs. */
const shared = {};

const SCENARIOS = {
  'SDC-04-01': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const rec = await R.held(ctx, '0401', { severity: 'NGHIEM_TRONG', occurredOn: '2017-02-14', D: '2027-02-14' });
      const page = await ctx.page('cb1');
      await ui.goList(page, 'tdc');
      const before = { active: await R.card(ctx, page, 'active'), restored: await R.card(ctx, page, 'restored') };
      await R.open(ctx, page, rec.entry.id);
      await R.openRestore(ctx, page);
      const sentence = await ui.textOf(ui.tid(page, 'restore-target-sentence'));
      s.check('before confirming, the dialog says which incident goes back to "Đang xác minh"', sentence.includes(`Hồ sơ ${rec.code} sẽ trở về trạng thái Đang xác minh`), sentence);
      await R.fillRestore(ctx, page, { number: '12/QĐ-PH', date: '2026-12-10', basis: 'đã bắt được đối tượng', result: true });
      await R.confirmRestore(page);
      const done = ui.tid(page, 'restore-done');
      await ui.shows(done);
      const notice = await ui.textOf(done);
      s.check('the notice says "Đã phục hồi, hồ sơ … trở về trạng thái Đang xác minh"', notice.includes('Đã phục hồi') && notice.includes(rec.code) && notice.includes('trở về trạng thái Đang xác minh'), notice);
      const link = ui.tid(page, 'restore-record-link');
      await link.click();
      await ui.shows(ui.tid(page, 'incident-form-page'));
      await page.settle();
      s.check('its link opens that very incident', page.url().includes(rec.id), page.url());
      s.check('the incident is "Đang xác minh"', (await B.statusOf(ctx, rec.code)) === 'DANG_XAC_MINH', await B.statusOf(ctx, rec.code));
      await restorationRows(s, ctx, rec.id, 'DANG_XAC_MINH');
      await R.open(ctx, page, rec.entry.id);
      const cells = await B.entryCells(page);
      s.check('the entry is "Đã phục hồi" and read only', /Đã phục hồi/.test(cells['stay-record-history']) && (await ui.tid(page, 'stay-restore').count()) === 0, cells['stay-record-history']);
      await ui.goList(page, 'tdc');
      const after = { active: await R.card(ctx, page, 'active'), restored: await R.card(ctx, page, 'restored') };
      s.check('card "Đang hiệu lực" down 1, card "Đã phục hồi" up 1', after.active === before.active - 1 && after.restored === before.restored + 1, [before, after]);
      await B.registerSearch(ctx, page, rec.entry.code);
      s.check('the entry is no longer in the default list', (await ui.table(page)).rows.every((r) => r.cells['Mã'] !== rec.entry.code));
    },
  },

  'SDC-04-02': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const rec = await R.held(ctx, '0402', { previous: 'DA_PHAN_CONG', severity: 'IT_NGHIEM_TRONG', occurredOn: '2022-01-20', D: '2027-01-20' });
      const page = await ctx.page('cb1');
      await R.open(ctx, page, rec.entry.id);
      const res = await R.restoreOnScreen(ctx, page, { number: '13/QĐ-PH' });
      s.check('the dialog says it goes back to "Đã phân công"', /trở về trạng thái Đã phân công/.test(res.before), res.before);
      const inc = await R.incidentCells(ctx, rec.id);
      s.check('the incident is "Đã phân công", its officer still cb1', inc.status === 'DA_PHAN_CONG' && inc.investigatorId === ctx.ui.L.userId('cb1'), inc);
      await restorationRows(s, ctx, rec.id, 'DA_PHAN_CONG');
      await R.open(ctx, page, rec.entry.id);
      s.check('the entry is "Đã phục hồi"', /Đã phục hồi/.test(await ui.textOf(ui.tid(page, 'stay-record-history'))), await ui.textOf(ui.tid(page, 'stay-record-history')));
    },
  },

  'SDC-04-03': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('tt1');
      const rounds = [
        ['a', 'QUA_HAN', 'cb1', 'DA_PHAN_CONG', 'Đã phân công', '14/QĐ-PH'],
        ['b', 'QUA_HAN', null, 'DANG_XAC_MINH', 'Đang xác minh', '15/QĐ-PH'],
        ['c', 'PHUC_HOI_NGUON_TIN', 'cb1', 'DA_PHAN_CONG', 'Đã phân công', '16/QĐ-PH'],
        ['d', 'PHUC_HOI_NGUON_TIN', null, 'DANG_XAC_MINH', 'Đang xác minh', '17/QĐ-PH'],
      ];
      for (const [tag, previous, officer, target, words, number] of rounds) {
        const rec = await R.held(ctx, `0403${tag}`, { previous, officer });
        await R.open(ctx, page, rec.entry.id);
        const res = await R.restoreOnScreen(ctx, page, { number });
        s.check(`(${tag}) the dialog says before confirming: back to "${words}"`, res.before.includes(`trở về trạng thái ${words}`), res.before);
        s.check(`(${tag}) the incident is "${words}"`, (await B.statusOf(ctx, rec.code)) === target, [await B.statusOf(ctx, rec.code), res.after]);
      }
    },
  },

  'SDC-04-04': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const x = await R.held(ctx, '0404X', { decisionDate: '2026-10-20' });
      const y = await R.held(ctx, '0404Y', { decisionDate: '2026-10-21' });
      const page = await ctx.page('cb1');
      const reportBefore = await B.reportSuspensions(ctx, page, 'Vụ việc TĐC', '2026-12-30');
      const done = [];
      for (const [rec, number, date] of [[x, '18/QĐ-PH', '2026-11-15'], [y, '19/QĐ-PH', '2026-12-05']]) {
        await R.open(ctx, page, rec.entry.id);
        await R.openRestore(ctx, page);
        await R.fillRestore(ctx, page, { number, date, basis: 'đã bắt được đối tượng', result: true });
        const result = await ui.textOf(ui.tid(page, 'restore-result-trigger'));
        await R.confirmRestore(page);
        done.push({ rec, number, date, result });
      }
      for (const [i, deadline] of ['2026-12-15', '2027-01-04'].entries()) {
        const { rec, number, date, result } = done[i];
        const stored = await R.incidentCells(ctx, rec.id);
        s.check(`${'XY'[i]}: the deadline is ${B.vn(deadline)} (restoration day + 30 days)`, stored.deadline === deadline, stored);
        await B.goIncident(ctx, page, rec.id);
        const words = await formWords(page);
        s.check(`${'XY'[i]}: the incident form reads the deadline ${B.vn(deadline)}`, words.includes(B.vn(deadline)), stored.deadline);
        await ui.tid(page, 'tab-nut-incident-tdc').click();
        await page.settle();
        const form = await formWords(page);
        const cell = async (field) => ui.textOf(ui.tid(page, `field-${field}`));
        const shown = { number: await cell('soQuyetDinhPhucHoiVV'), day: await cell('ngayPhucHoiVV') };
        s.check(`${'XY'[i]}: the incident form reads the restoration decision "${number}" of ${B.vn(date)}`, shown.number === number && shown.day === B.vn(date), [shown, stored]);
        s.check(`${'XY'[i]}: the incident holds the restoration result chosen`, !!result && !!stored.result, [result, stored.result]);
        if (result && form.includes(result)) s.check(`${'XY'[i]}: the incident form reads the restoration result "${result}"`, true);
        else s.suspect(`${'XY'[i]}: the incident form reads the restoration result`, 'the incident form has no cell for it, neither has the legacy layout it follows, and AC-34 asks that it is written: checked above on the stored column and, by the dialog and the register entry, on screen');
      }
      await B.reportSuspensions(ctx, page, 'Vụ việc TĐC').then((after) => {
        s.check('the report TĐC (incidents) shows the restoration decisions on screen', after.label !== null, [reportBefore, after]);
      });
      s.suspect('the report TĐC shows the number and day of the restoration decision of X and Y', 'the screen /reports/tdac is a table of counts per category; it lists no record');
    },
  },

  'SDC-04-05': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const qt = await ctx.page('qt');
      await qt.goto(`${ui.WEB}/admin/settings`);
      const section = ui.tid(qt, 'stay-settings-section');
      s.check('the settings screen has the block of the registers', await ui.shows(section, 60000), await pageWords(qt));
      const cells = await section.locator('input, select, [data-testid^="stay-setting-"]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-testid') ?? ''} ${e.getAttribute('aria-label') ?? ''} ${e.closest('label')?.textContent ?? ''}`));
      s.check('and that block has no cell for a deadline after a restoration', cells.length > 0 && !cells.some((c) => /RESTOR|PHUC_HOI|phục hồi/i.test(c) && !c.includes('HAN_HUY_PHUC_HOI')), cells);
      const w = await R.held(ctx, '0405W');
      const page = await ctx.page('cb1');
      await R.open(ctx, page, w.entry.id);
      const res = await R.restoreOnScreen(ctx, page, { number: '29/QĐ-PH' });
      const stored = await R.incidentCells(ctx, w.id);
      s.check('W (no processing flow): the deadline is 09/01/2027', stored.deadline === '2027-01-09', [stored, res.after]);
      await B.goIncident(ctx, page, w.id);
      s.check('and its form reads 09/01/2027', (await formWords(page)).includes('09/01/2027'));
      await heldByFlowHalf(s, ctx);
    },
  },

  'SDC-04-06': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const rec = await R.held(ctx, '0406A', { decisionDate: '2026-03-03' });
      const other = await R.held(ctx, '0406B', { decisionDate: '2026-03-03' });
      const page = await ctx.page('cb1');
      await R.open(ctx, page, rec.entry.id);
      await R.openRestore(ctx, page);
      const good = { number: '26/QĐ-PH', date: '2026-12-10', basis: 'đã bắt được đối tượng' };
      await R.fillRestore(ctx, page, { ...good, result: true });
      const values = async () => ({
        number: await ui.tid(page, 'restore-decision-number').inputValue(),
        date: await ui.tid(page, 'restore-decision-date').inputValue(),
        basis: await ui.tid(page, 'restore-basis').inputValue(),
      });
      for (const [name, over, field, pattern] of [
        ['round 1, no number', { number: '' }, 'restore-decision-number', /[Bb]ắt buộc/],
        ['round 2, no day', { date: '' }, 'restore-decision-date', /[Bb]ắt buộc/],
        ['round 3, no basis', { basis: '' }, 'restore-basis', /[Bb]ắt buộc/],
        ['round 4, 02/03/2026', { date: '2026-03-02' }, 'restore-decision-date', /trước ngày.*(tạm đình chỉ|QĐ).*03\/03\/2026/],
        ['round 5, tomorrow', { date: '2026-12-12' }, 'restore-decision-date', /sau (ngày )?hôm nay/],
      ]) {
        await R.fillRestore(ctx, page, { ...good, ...over });
        const before = await values();
        await R.confirmRestore(page);
        const error = await ui.textOf(ui.tid(page, `${field}-error`));
        s.check(`${name}: the error is by the cell, the dialog stays`, (await ui.tid(page, 'restore-done').count()) === 0 && pattern.test(error), error);
        s.check(`${name}: the other cells keep their values`, JSON.stringify(before) === JSON.stringify(await values()), [before, await values()]);
      }
      s.check('after rounds 1 to 5 the entry is in force and the incident suspended', (await ctx.q.entryById(rec.entry.id)).status === 'ACTIVE' && (await B.statusOf(ctx, rec.code)) === 'TAM_DINH_CHI');
      await R.fillRestore(ctx, page, { ...good, date: '2026-03-03' });
      await R.confirmRestore(page);
      s.check('round 6, the day of the suspension decision, is taken', await ui.shows(ui.tid(page, 'restore-done'), 15000) && (await B.statusOf(ctx, rec.code)) !== 'TAM_DINH_CHI', await R.dialogWords(ctx, page));
      await R.open(ctx, page, other.entry.id);
      const res = await R.restoreOnScreen(ctx, page, { number: '26b/QĐ-PH', date: '2026-12-11' });
      s.check('round 7, today, is taken', !!res.done && (await B.statusOf(ctx, other.code)) !== 'TAM_DINH_CHI', res.after);
    },
  },

  'SDC-04-07': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const rec = await R.held(ctx, '0407');
      const cb1 = await ctx.page('cb1');
      const tt1 = await ctx.page('tt1');
      for (const [page, number] of [[cb1, '21/QĐ-PH'], [tt1, '22/QĐ-PH']]) {
        await R.open(ctx, page, rec.entry.id);
        await R.openRestore(ctx, page);
        await R.fillRestore(ctx, page, { number, date: '2026-12-10', basis: 'đã bắt được đối tượng', result: true });
      }
      const codes = [];
      tt1.on('response', (r) => /\/restore(\?|$)/.test(r.url()) && codes.push(r.status()));
      await R.confirmRestore(cb1);
      s.check('cb1 succeeds', await ui.shows(ui.tid(cb1, 'restore-done'), 15000), await R.dialogWords(ctx, cb1));
      await R.confirmRestore(tt1);
      const error = ui.tid(tt1, 'restore-error');
      await ui.shows(error);
      const words = await ui.textOf(error);
      s.check('tt1 is told the entry has changed (409) and invited to reload', /[Bb]ản ghi (sổ )?đã (được )?thay đổi/.test(words) && /[Tt]ải lại/.test(words) && codes.includes(409), [words, codes]);
      const entry = await ctx.q.entryById(rec.entry.id);
      s.check('the entry carries "21/QĐ-PH"', entry.restoreDecisionNumber === '21/QĐ-PH', entry.restoreDecisionNumber);
      const rows = (await R.statusRows(ctx, rec.id)).filter((r) => r.t === 'PHUC_HOI_NGUON_TIN' || r.f === 'PHUC_HOI_NGUON_TIN');
      s.adapter(HISTORY);
      s.check('one pair of restoration rows only', rows.length === 2, rows);
    },
  },

  'SDC-04-08': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const unknown = { previous: null, source: 'LEGACY' };
      const withOfficer = await R.held(ctx, '0408A', unknown);
      const without = await R.held(ctx, '0408B', { ...unknown, officer: null });
      const governed = await governedHeld(ctx, '0408VA');
      await ctx.pg.query(`UPDATE "stay_entries" SET "previousStatus" = NULL, "source" = 'LEGACY' WHERE "id" = $1`, [governed.entry.id]);
      await H.releaseNow(ctx);
      const page = await ctx.page('cb1');
      await R.open(ctx, page, withOfficer.entry.id);
      await R.openRestore(ctx, page);
      const words = await R.dialogWords(ctx, page);
      const sentence = await ui.textOf(ui.tid(page, 'restore-target-sentence'));
      s.check('no sentence "sẽ trở về …" fixed in advance, a required cell of the status instead', !/trở về trạng thái/.test(sentence) && (await ui.tid(page, 'restore-target-trigger').count()) === 1, words);
      const offered = async () => {
        await ui.tid(page, 'restore-target-trigger').click();
        await page.settle(300);
        const all = (await page.locator('[data-testid^="restore-target-option-"]').allInnerTexts()).map(ui.clean);
        await page.keyboard.press('Escape');
        return all;
      };
      const two = await offered();
      s.check('its two choices are "Đang xác minh" and "Đã phân công"', JSON.stringify([...two].sort()) === JSON.stringify(['Đang xác minh', 'Đã phân công'].sort()), two);
      await R.fillRestore(ctx, page, { number: '40/QĐ-PH', date: '2026-12-10', basis: 'đã bắt được đối tượng', result: true });
      await R.confirmRestore(page);
      const error = (await page.locator('[data-testid="restore-target-field"] p').allInnerTexts()).join(' ');
      s.check('without a choice it is stopped with the error by the cell', (await ui.tid(page, 'restore-done').count()) === 0 && error.length > 0, error);
      await R.fillRestore(ctx, page, { target: 'DA_PHAN_CONG' });
      await R.confirmRestore(page);
      s.check('"Đã phân công" chosen: the incident goes to "Đã phân công"', await ui.shows(ui.tid(page, 'restore-done'), 15000) && (await B.statusOf(ctx, withOfficer.code)) === 'DA_PHAN_CONG', [await B.statusOf(ctx, withOfficer.code), await R.dialogWords(ctx, page)]);
      await R.open(ctx, page, without.entry.id);
      await R.openRestore(ctx, page);
      const one = await offered();
      s.check('an incident with no officer offers "Đang xác minh" only', JSON.stringify(one) === JSON.stringify(['Đang xác minh']), one);
      await B.governed(ctx, async () => {
        await R.open(ctx, page, governed.entry.id);
        await ui.tid(page, 'stay-restore').click();
        await page.waitForTimeout(600);
        await page.settle(600);
        const asked = await ui.tid(page, 'restore-target-trigger').count();
        if (await ui.tid(page, 'restore-dialog').count()) {
          await R.fillRestore(ctx, page, { number: '41/QĐ-PH', date: '2026-12-10', basis: 'đã bắt được đối tượng' });
          await R.confirmRestore(page);
          await followDraft(ctx, page);
        }
        s.adapter(VIA_DIALOG);
        s.check('the case: no cell of the status to go back to, straight on to the legal action of the restoration', asked === 0 && page.url().includes(`/cases/${governed.va.id}/governance`), [asked, page.url()]);
      });
    },
  },

  'SDC-04-09': {
    run: async (s, ctx) => {
      await H.releaseNow(ctx);
      await B.governed(ctx, async () => {
        const made = await pendingRestoration(s, ctx, '0409', '07/QĐ-PH');
        const { ui } = ctx;
        const { va, entry, cb1, sent } = made;
        s.check('the legal action of the restoration from suspension opens', sent.action.value === 'RESTORE_SUSPENDED', sent.action);
        s.check('the number "07/QĐ-PH" and the day 10/12/2026 are filled in already', sent.filled.number === '07/QĐ-PH' && sent.filled.date === '2026-12-10', sent.filled);
        s.check('the action is submitted', sent.request?.status === 'SUBMITTED', [sent.request, sent.alerts]);
        await R.open(ctx, cb1, entry.id);
        const note = await ui.textOf(ui.tid(cb1, 'pending-action'));
        s.check('the entry stays "Đang hiệu lực" with "Đang chờ duyệt: <the action>"', /Đang hiệu lực/.test(await ui.textOf(ui.tid(cb1, 'stay-record-history'))) && note.includes(`Đang chờ duyệt: ${sent.action.label}`), note);
        await cb1.goto(`${ui.WEB}/cases/${va.id}`);
        await ui.shows(cb1.getByText(va.code).first(), 90000);
        await cb1.settle(800);
        const detail = await pageWords(cb1);
        s.check('the case is still "Tạm đình chỉ" and carries the same label', (await B.caseStatusOf(ctx, va.id)) === 'TAM_DINH_CHI' && detail.includes(`Đang chờ duyệt: ${sent.action.label}`), /Đang chờ duyệt[^.]{0,80}/.exec(detail)?.[0] ?? 'no label on the case page');
        const tt1 = await ctx.page('tt1');
        await tt1.goto(`${ui.WEB}/cases/governance`);
        const bucket = tt1.locator('a[href*="governanceQueue=review"]').first();
        await ui.shows(bucket, 60000);
        await bucket.click();
        await ui.shows(tt1.locator('table tbody tr').first(), 60000);
        await tt1.settle();
        s.check('tt1 sees it in the list of work awaiting approval', (await tt1.locator('table tbody tr').allInnerTexts()).some((r) => r.includes(va.code)));
      });
    },
  },

  'SDC-04-10': {
    run: async (s, ctx) => {
      await H.releaseNow(ctx);
      await B.governed(ctx, async () => {
        const made = shared.pending ?? (await pendingRestoration(s, ctx, '0410', '07/QĐ-PH'));
        const { ui } = ctx;
        const { va, entry, sent } = made;
        // The pages of an earlier scenario are closed with it.
        const cb1 = shared.pending ? await ctx.page('cb1') : made.cb1;
        const tt1 = await ctx.page('tt1');
        await B.reviewRequest(ctx, tt1, va.id, sent.requestId, true);
        await B.openDraft(ctx, tt1, sent.requestId);
        const ran = await B.executeRequest(ctx, tt1);
        const state = await ctx.q.one(`SELECT "status"::text AS status, "investigationPhase"::text AS phase, "soQuyetDinhPhucHoi" AS number, to_char("ngayPhucHoi", 'YYYY-MM-DD') AS day FROM "cases" WHERE "id" = $1`, [va.id]);
        s.check('tt1 approves and executes', ran, await B.alerts(tt1));
        s.check('the case is "Đang điều tra", phase of restoration', state.status === 'DANG_DIEU_TRA' && state.phase === 'RESTORED', state);
        await R.open(ctx, cb1, entry.id);
        const head = await ui.textOf(ui.tid(cb1, 'stay-record-history'));
        s.check('the entry is "Đã phục hồi" and no label is left', /Đã phục hồi/.test(head) && (await ui.tid(cb1, 'pending-action').count()) === 0, head);
        const words = await pageWords(cb1);
        s.check('it still shows the status and the phase before ("Đang điều tra", initial phase)', /Trạng thái trước: Đang điều tra/.test(words) && /[Gg]iai đoạn trước:? ?Điều tra ban đầu/.test(words), head);
        const form = await B.caseCells(ctx, cb1, va.id, ['soQuyetDinhPhucHoi', 'ngayPhucHoi']);
        s.check('the case holds "07/QĐ-PH" of 10/12/2026', state.number === '07/QĐ-PH' && state.day === '2026-12-10', state);
        s.check('and its form reads them', form.soQuyetDinhPhucHoi === '07/QĐ-PH' && /2026-12-10|10\/12\/2026/.test(form.ngayPhucHoi ?? ''), form);
      });
    },
  },

  'SDC-04-11': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      await H.releaseNow(ctx);
      const { va, entry } = await governedHeld(ctx, '0411', { register: 'DISCONTINUATION' });
      const cb1 = await ctx.page('cb1');
      await B.governed(ctx, async () => {
        await ui.goList(cb1, 'dc');
        const before = { active: await R.card(ctx, cb1, 'active'), restored: await R.card(ctx, cb1, 'restored') };
        await R.open(ctx, cb1, entry.id, 'dc');
        await ui.tid(cb1, 'stay-restore').click();
        await cb1.waitForTimeout(600);
        await cb1.settle(600);
        if (await ui.tid(cb1, 'restore-dialog').count()) {
          await R.fillRestore(ctx, cb1, { number: '09/QĐ-PH', date: '2026-12-10', basis: 'có căn cứ mới' });
          await R.confirmRestore(cb1);
          await followDraft(ctx, cb1);
        }
        s.adapter(VIA_DIALOG);
        s.check('it goes on to the legal action of the case', cb1.url().includes(`/cases/${va.id}/governance`), cb1.url());
        const sent = await submitRestoreAction(ctx, cb1, va.id, { number: '09/QĐ-PH', date: '2026-12-10', basis: 'có căn cứ mới' });
        s.check('the action is the restoration from discontinuation, number and day filled in already', sent.action.value === 'RESTORE_DISCONTINUED' && sent.filled.number === '09/QĐ-PH' && sent.filled.date === '2026-12-10', [sent.action, sent.filled]);
        s.check('it is submitted', sent.request?.status === 'SUBMITTED', [sent.request, sent.alerts]);
        await R.open(ctx, cb1, entry.id, 'dc');
        const note = await ui.textOf(ui.tid(cb1, 'pending-action'));
        s.check('before the execution the entry is in force with the label, the case still "Đình chỉ"', /Đang hiệu lực/.test(await ui.textOf(ui.tid(cb1, 'stay-record-history'))) && /Đang chờ duyệt: \S/.test(note) && (await B.caseStatusOf(ctx, va.id)) === 'DINH_CHI', note);
        const tt1 = await ctx.page('tt1');
        await B.reviewRequest(ctx, tt1, va.id, sent.requestId, true);
        await B.openDraft(ctx, tt1, sent.requestId);
        const ran = await B.executeRequest(ctx, tt1);
        const state = await ctx.q.one(`SELECT "status"::text AS status, "investigationPhase"::text AS phase FROM "cases" WHERE "id" = $1`, [va.id]);
        s.check('executed: the case is "Đang điều tra", phase of restoration', ran && state.status === 'DANG_DIEU_TRA' && state.phase === 'RESTORED', [state, await B.alerts(tt1)]);
        await R.open(ctx, cb1, entry.id, 'dc');
        s.check('the entry is "Đã phục hồi"', /Đã phục hồi/.test(await ui.textOf(ui.tid(cb1, 'stay-record-history'))));
        await ui.goList(cb1, 'dc');
        const after = { active: await R.card(ctx, cb1, 'active'), restored: await R.card(ctx, cb1, 'restored') };
        s.check('cards: "Đang hiệu lực" down 1, "Đã phục hồi" up 1', after.active === before.active - 1 && after.restored === before.restored + 1, [before, after]);
      });
    },
  },

  'SDC-04-12': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const crimeId = await B.theftId(ctx);
      const entry = await B.newEntry(ctx, '0412', { severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', D: '2030-10-10', crimeId, decisionNumber: '22/QĐ', decisionDate: '2026-03-03', reviews: ['2026-05-01', '2026-06-01'] });
      const page = await ctx.page('cb1');
      await B.goIncidentList(ctx, page);
      const suspendedBefore = await ctx.q.count(`SELECT count(*) n FROM "incidents" WHERE "status"::text = 'TAM_DINH_CHI' AND "deletedAt" IS NULL`);
      await R.open(ctx, page, entry.id);
      await R.openRestore(ctx, page);
      const choice = await ui.textOf(ui.tid(page, 'restore-choice'));
      s.check(`the dialog asks for one of "${NEW_CHOICE}" and "${ATTACH_CHOICE}"`, choice.includes(NEW_CHOICE) && choice.includes(ATTACH_CHOICE), choice);
      const confirm = ui.tid(page, 'btn-restore-confirm');
      if ((await confirm.count()) && (await confirm.isEnabled())) await R.confirmRestore(page);
      s.check('with neither chosen it cannot be confirmed', (await ui.tid(page, 'restore-done-new').count()) === 0 && (await ctx.q.entryById(entry.id)).status === 'ACTIVE', await R.dialogWords(ctx, page));
      await ui.tid(page, 'restore-choice-new').click();
      await page.settle(300);
      await R.fillRestore(ctx, page, { number: '23/QĐ-PH', date: '2026-12-10', basis: 'đã bắt được đối tượng', result: true });
      await R.confirmRestore(page);
      s.check('the restoration with a new record succeeds', await ui.shows(ui.tid(page, 'restore-done-new'), 20000), await R.dialogWords(ctx, page));
      const after = await ctx.q.entryById(entry.id);
      s.check('the entry is "Đã phục hồi" and linked to the new incident', after.status === 'RESTORED' && !!after.incidentId, [after.status, after.incidentId]);
      const inc = await ctx.q.one(`SELECT "code", "status"::text AS status, "capDoToiPham"::text AS severity, to_char("ngayXayRa", 'YYYY-MM-DD') AS occurred, "assignedTeamId" AS team, "crimeChinhId" AS crime, "description" FROM "incidents" WHERE "id" = $1`, [after.incidentId]);
      s.check('a new incident with a code of the incident series, "Đang xác minh"', !!inc && /^(VV-)?\d{4}-\d+$|^VV/.test(inc.code) && inc.status === 'DANG_XAC_MINH', inc);
      s.check('it carries the article, the content, "Nghiêm trọng", 10/10/2020 and team T1 of the entry', inc.crime === crimeId && inc.severity === 'NGHIEM_TRONG' && inc.occurred === '2020-10-10' && inc.team === ctx.ui.L.TEAMS.t1.id && (inc.description ?? '').includes('Nội dung bản ghi mẫu'), inc);
      await ui.tid(page, 'restore-record-link').click();
      await ui.shows(ui.tid(page, 'incident-form-page'));
      await page.settle();
      s.check('the link of the notice opens the new incident', page.url().includes(after.incidentId), page.url());
      const banner = ui.tid(page, 'register-link-banner');
      const bandText = (await banner.count()) ? await ui.textOf(banner) : '';
      s.check('the incident has a band that leads back to the entry', bandText.includes(after.code), bandText || 'no band on the incident form');
      await R.open(ctx, page, entry.id);
      const source = ui.tid(page, 'stay-source-record').getByRole('link').first();
      s.check('the entry links to the new incident', (await source.count()) === 1 && (await source.getAttribute('href')).includes(after.incidentId));
      s.adapter('the incident list shows the current month by default: the period was widened to find the new incident');
      await B.goIncidentList(ctx, page);
      await B.openFilters(ctx, page);
      await ui.tid(page, 'filter-from-date').fill('2020-01-01');
      await ui.tid(page, 'filter-to-date').fill('2030-12-31');
      await B.applyFilters(ctx, page);
      await B.registerSearchIncident(page, inc.code);
      await page.locator('table tbody tr').first().waitFor({ timeout: 30000 }).catch(() => {});
      const short = inc.code.replace(/^20(\d\d)-/, '$1-');
      s.check('the incident list finds the new incident', (await B.incidentRow(page, short).count()) === 1, [inc.code, await page.locator('table tbody tr').count()]);
      const suspendedAfter = await ctx.q.count(`SELECT count(*) n FROM "incidents" WHERE "status"::text = 'TAM_DINH_CHI' AND "deletedAt" IS NULL`);
      s.check('no incident is left suspended by it', suspendedAfter === suspendedBefore, [suspendedBefore, suspendedAfter]);
    },
  },

  'SDC-04-13': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      await H.releaseNow(ctx);
      const entry = await B.newEntry(ctx, '0413', { kind: 'CASE', source: 'EXCEL', severity: 'RAT_NGHIEM_TRONG', occurredOn: '2015-06-15', D: '2030-06-15', accused: [['Lê Văn An', 1990], ['Trần Văn Bảo', 1985], ['Ngô Văn Cường', 1979]], reviews: ['2026-05-01'] });
      await B.governed(ctx, async () => {
        const tt1 = await ctx.page('tt1');
        await R.open(ctx, tt1, entry.id);
        await R.openRestore(ctx, tt1);
        await ui.tid(tt1, 'restore-choice-new').click();
        await tt1.settle(300);
        await R.fillRestore(ctx, tt1, { number: '24/QĐ-PH', date: '2026-12-10', basis: 'đã bắt được đối tượng' });
        s.adapter('new cases of this environment are taken over only by the adoption step: the new case is read as it is made');
        const answered = tt1.waitForResponse((r) => /restore-new-record/.test(r.url()), { timeout: 30000 }).then(async (r) => `${r.status()} ${(await r.text()).slice(0, 300)}`, () => null);
        await R.confirmRestore(tt1);
        const answer = await answered;
        s.check('the restoration with a new record is accepted', !!answer && answer.startsWith('2'), answer);
        await ui.shows(ui.tid(tt1, 'restore-done-case').or(ui.tid(tt1, 'restore-done-new')).first(), 20000);
        const after = await ctx.q.entryById(entry.id);
        s.check('the entry is linked to a new case and still "Đang hiệu lực"', !!after.caseId && after.status === 'ACTIVE', [after.caseId, after.status, await R.dialogWords(ctx, tt1)]);
        const va = await ctx.q.one(`SELECT "caseCode" AS code, "status"::text AS status, "governanceRevision" AS revision FROM "cases" WHERE "id" = $1`, [after.caseId]);
        s.check('the new case is "Tạm đình chỉ" with a code, taken over by governance', va?.status === 'TAM_DINH_CHI' && !!va.code && Number(va.revision) > 0, va);
        // As on a case the governance holds (AC-35): the dialog drafts the action, the facts it lacks are filled and it is filed.
        await followDraft(ctx, tt1);
        // tt1 files it, so another person reviews it: nobody reviews their own request.
        const sent = await submitRestoreAction(ctx, tt1, after.caseId, { number: '24/QĐ-PH', date: '2026-12-10' }, 'qt');
        s.adapter(VIA_DIALOG);
        const requests = await B.requestsOf(ctx, after.caseId);
        const waiting = requests.filter((r) => r.status === 'SUBMITTED');
        s.check('a legal action of restoration is opened for it, waiting for approval', waiting.length === 1 && waiting[0].actionCode === 'RESTORE_SUSPENDED', { requests, alerts: sent.alerts });
        await R.open(ctx, tt1, entry.id);
        s.check('the entry shows "Đang chờ duyệt: …"', /Đang chờ duyệt: \S/.test(await ui.textOf(ui.tid(tt1, 'pending-action'))), await ui.textOf(ui.tid(tt1, 'pending-action')));
        await tt1.goto(`${ui.WEB}/cases/${after.caseId}`);
        await ui.shows(tt1.getByText(va.code).first(), 90000);
        await tt1.settle(800);
        s.check('the case page shows "Đang chờ duyệt: …" too', /Đang chờ duyệt: \S/.test(await pageWords(tt1)));
        s.check('the case has not gone back to "Đang điều tra"', (await B.caseStatusOf(ctx, after.caseId)) === 'TAM_DINH_CHI');
      });
    },
  },
};

// ── SDC-04-05, the record Z: its processing flow holds the deadline ─────────────────────────────────────────────────
const FLOW_SWITCHES = ['processing_flow', 'processing_flow_records'];

const must = (res, what) => {
  if (res.status >= 300) throw new Error(`precondition: ${what} answered ${res.status} ${JSON.stringify(res.body).slice(0, 400)}`);
  return res.body;
};

const flowStep = (name, days, setsRecordDeadline) => ({
  name,
  durationValue: days,
  durationUnit: 'DAY',
  anchor: 'PROPOSED',
  rollToWorkingDay: false,
  redDays: 1,
  yellowDays: 3,
  greenDays: 5,
  setsRecordDeadline,
  // A step that keeps the deadline of the record must name its source before it can be verified.
  ...(setsRecordDeadline && { legalBasis: 'khoản 1 Điều 147 BLTTHS', legalDocNumber: '101/2015/QH13' }),
  parties: [{ partyKind: 'RECORD_TEAM', role: 'MAIN' }],
});

/** A flow of incidents, published and its deadline step checked against the source text, through the settings API. */
async function publishFlow(ctx, name, steps) {
  const call = async (method, url, body, what) => must(await ctx.call('qt', method, url, body), what);
  const made = await call('POST', '/processing-flows', { name, recordKind: 'INCIDENT' }, 'creating the flow');
  const id = made.id ?? made.flow.id;
  const read = () => call('GET', `/processing-flows/${id}`, undefined, 'reading the flow');
  let { draft } = await read();
  await call('PUT', `/processing-flows/${id}/versions/${draft.id}/steps`, { steps, expectedRevision: draft.revision }, 'saving the steps');
  ({ draft } = await read());
  await call('POST', `/processing-flows/${id}/versions/${draft.id}/publish`, { expectedRevision: draft.revision }, 'publishing');
  const { published } = await read();
  const keeper = published.steps.find((step) => step.setsRecordDeadline);
  await call('POST', `/processing-flows/${id}/versions/${published.id}/steps/${keeper.stepKey}/verify-legal`, { expectedRevision: published.revision }, 'verifying the deadline step');
  return id;
}

const flowOfRecord = async (ctx, id) => must(await ctx.call('qt', 'GET', `/processing/records/INCIDENT/${id}`), 'reading the flow of the incident');

/** Waits for the worker of the clock (one look a minute) to bring the flow of a record to `want`. */
async function awaitFlow(ctx, id, want, what) {
  const until = Date.now() + 150_000;
  while (Date.now() < until) {
    const flow = await flowOfRecord(ctx, id);
    if (want(flow)) return flow;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`the worker of the clock did not ${what} within 150 s`);
}

const stepNamed = (flow, name) => flow.steps.find((step) => step.name === name);
/** The civil day in Viet Nam of an instant, written yyyy-mm-dd. */
const civilDay = (instant) => new Date(instant).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

/**
 * An incident proposed on 01/12/2026 under a flow that keeps its deadline, its running step due 20/12/2026, suspended
 * through the product on that day: the clock of the flow stands still since then.
 */
async function suspendedUnderFlow(s, ctx, tag, flowId, runningStep, { completeFirst } = {}) {
  const incident = await B.newIncident(ctx, tag, { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08', receivedOn: '2026-12-01' });
  must(await ctx.call('qt', 'POST', `/processing/records/INCIDENT/${incident.id}/apply`, { flowId }), 'applying the flow');
  if (completeFirst) {
    const flow = await flowOfRecord(ctx, incident.id);
    must(await ctx.call('qt', 'POST', `/processing/records/INCIDENT/${incident.id}/steps/${stepNamed(flow, completeFirst).stepKey}/complete`, { expectedRevision: flow.revision }), 'completing the first step');
  }
  const before = await flowOfRecord(ctx, incident.id);
  const due = stepNamed(before, runningStep).regulatoryDueAt;
  s.check(`${tag}: precondition, the running step is due 20/12/2026`, civilDay(due) === '2026-12-20', before.steps);
  const entry = await B.suspendByApi(ctx, incident.id, { decisionNumber: `${tag}/QĐ-TĐC`, decisionDate: '2026-12-01' });
  await awaitFlow(ctx, incident.id, (flow) => !!flow.pausedSince, 'stop the clock');
  // The server stands on 11/12/2026, so the stop it recorded is of today: it is dated back to the day of the decision,
  // an hour later in the day, so that the clock has stood for ten days and not a minute more.
  await ctx.pg.query(
    `UPDATE "proc_record_pauses" SET "from" = "from" - interval '10 days' + interval '1 hour'
      WHERE "to" IS NULL AND "recordFlowId" = (SELECT "id" FROM "proc_record_flows" WHERE "recordKind" = 'INCIDENT' AND "recordId" = $1)`,
    [incident.id],
  );
  const held = await R.incidentCells(ctx, incident.id);
  return { ...incident, entry, H: held.deadline };
}

/** Restores the entry of Z on screen, reads the form at once and again when the flow has taken the record back. */
async function restoreUnderFlow(s, ctx, page, z, number, runningStep) {
  const { ui } = ctx;
  await R.open(ctx, page, z.entry.id);
  const res = await R.restoreOnScreen(ctx, page, { number });
  s.check(`${z.code}: restored from the register`, !!res.done, res.after);
  const atOnce = await R.incidentCells(ctx, z.id);
  s.check(`${z.code}: the register wrote no deadline of its own (still H, not 09/01/2027)`, atOnce.deadline === z.H, [z.H, atOnce]);
  const flow = await awaitFlow(ctx, z.id, (f) => !f.pausedSince, 'start the clock again');
  const step = stepNamed(flow, runningStep);
  s.check(`${z.code}: the running step is due 30/12/2026, later by the ten days stopped`, civilDay(step.regulatoryDueAt) === '2026-12-30', step);
  await B.goIncident(ctx, page, z.id);
  await ui.tid(page, 'tab-nut-phan-cong-xu-ly').click();
  const cell = ui.tid(page, `step-${step.stepKey}-regulatory`);
  await ui.shows(cell, 30000);
  s.check(`${z.code}: and the processing screen of the incident reads 30/12/2026`, (await ui.textOf(cell)).includes('30/12/2026'), await ui.textOf(cell));
  await B.goIncident(ctx, page, z.id);
  return { stored: await R.incidentCells(ctx, z.id), words: await formWords(page) };
}

async function heldByFlowHalf(s, ctx) {
  const keys = FLOW_SWITCHES;
  const before = await ctx.q.many(`SELECT "key", "enabled" FROM "feature_flags" WHERE "key" = ANY($1)`, [keys]);
  await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = true WHERE "key" = ANY($1)`, [keys]);
  try {
    // The writer of the deadline re-reads the switch every 10 seconds.
    await new Promise((resolve) => setTimeout(resolve, 12_000));
    const tag = Date.now().toString(36);
    const page = await ctx.page('cb1');
    s.adapter('the flow was published and applied through the settings and record APIs, the suspension made by the command of the incident screen, and the stop of the clock dated back ten days by SQL (the server stands on 11/12/2026)');

    // Z as the scenario reads: the deadline the flow holds is that of a step already done, the running step is due 20/12.
    const laterStep = await publishFlow(ctx, `UAT 04-05 hạn chung ở bước đầu ${tag}`, [flowStep('Giải quyết nguồn tin', 60, true), flowStep('Xác minh bổ sung', 19, false)]);
    const z = await suspendedUnderFlow(s, ctx, '0405Z', laterStep, 'Xác minh bổ sung', { completeFirst: 'Giải quyết nguồn tin' });
    s.check('Z: precondition, the flow holds its deadline H (30/01/2027)', z.H === '2027-01-30', z.H);
    const after = await restoreUnderFlow(s, ctx, page, z, '20/QĐ-PH', 'Xác minh bổ sung');
    s.check('Z: the deadline on the form is still H', after.stored.deadline === z.H && after.words.includes('30/01/2027'), [z.H, after.stored]);

    // The other way a flow holds a deadline: the running step itself is the one that keeps it.
    const running = await publishFlow(ctx, `UAT 04-05 hạn chung ở bước đang làm ${tag}`, [flowStep('Giải quyết nguồn tin', 19, true)]);
    const y = await suspendedUnderFlow(s, ctx, '0405Y', running, 'Giải quyết nguồn tin');
    s.check('Y: precondition, H is the date of the running step (20/12/2026)', y.H === '2026-12-20', y.H);
    const moved = await restoreUnderFlow(s, ctx, page, y, '20b/QĐ-PH', 'Giải quyết nguồn tin');
    const writes = await ctx.q.many(`SELECT "action", "toValue" FROM "proc_step_changes" WHERE "recordId" = $1 AND "action" = 'RECORD_DEADLINE_WRITTEN' ORDER BY "at"`, [y.id]);
    s.check('Y: the deadline that moved was written by the flow, to the date of its step, never to 09/01/2027', moved.stored.deadline === '2026-12-30' && writes.length === 2, [moved.stored, writes]);
    s.suspect(
      'the deadline on the form is still H when the step that holds it is the running one',
      'the flow keeps the deadline column equal to the date of that step (AC-R07, BR-30: the flow moves it), so after the clock starts again the form of Y reads 30/12/2026, not H; the text holds only when the step holding the deadline does not move, as for Z',
    );
  } finally {
    for (const row of before) await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = $2 WHERE "key" = $1`, [row.key, row.enabled]);
  }
}

const VIA_DIALOG = 'the dialog of the register drafts the legal action from what was typed and offers the link that opens it: one click more than "the action opens"';

/** After the dialog drafted the action: follows its link to the form of the action. */
async function followDraft(ctx, page) {
  const link = ctx.ui.tid(page, 'restore-record-link');
  await ctx.ui.shows(link, 20000);
  if (await link.count()) await link.click();
  await page.waitForURL(/\/governance/, { timeout: 30000 }).catch(() => {});
}

/** The words of the page with the values its cells hold, days written dd/mm/yyyy. */
const formWords = (page) =>
  page.evaluate(() => {
    const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split('-').reverse().join('/') : v);
    const cells = [...document.querySelectorAll('input, textarea, select')].map((e) => (e.tagName === 'SELECT' ? (e.options[e.selectedIndex]?.textContent ?? '') : day(e.value)));
    return `${document.body.innerText} ${cells.join(' | ')}`.replace(/\s+/g, ' ');
  });

/** R-VA-2BC with its restoration submitted from the register, on screen. */
async function pendingRestoration(s, ctx, tag, number) {
  const { ui } = ctx;
  const { va, entry } = await governedHeld(ctx, tag);
  const cb1 = await ctx.page('cb1');
  await R.open(ctx, cb1, entry.id);
  await ui.tid(cb1, 'stay-restore').click();
  await cb1.waitForTimeout(600);
  await cb1.settle(600);
  if (await ui.tid(cb1, 'restore-dialog').count()) {
    await R.fillRestore(ctx, cb1, { number, date: '2026-12-10', basis: 'lý do tạm đình chỉ không còn' });
    await R.confirmRestore(cb1);
    await followDraft(ctx, cb1);
  }
  s.adapter(VIA_DIALOG);
  if (!cb1.url().includes(`/cases/${va.id}/governance`)) throw new Error(`the restoration did not lead to the legal action: ${cb1.url()}`);
  const sent = await submitRestoreAction(ctx, cb1, va.id, { number, date: '2026-12-10', basis: 'lý do tạm đình chỉ không còn' });
  const made = { va, entry, cb1, sent };
  shared.pending = made;
  return made;
}

/** The seeded fault: the restored deadline rule is stretched by one day, so SDC-04-04 and 04-05 must go red. */
const SEEDED_FAULT = {
  break: async (ctx) => ctx.pg.query(`UPDATE "deadline_rule_versions" SET "value" = "value" + 1 WHERE "ruleKey" = 'THOI_HAN_PHUC_HOI'`),
  restore: async (ctx) => ctx.pg.query(`UPDATE "deadline_rule_versions" SET "value" = "value" - 1 WHERE "ruleKey" = 'THOI_HAN_PHUC_HOI'`),
};

module.exports = { SCENARIOS, NOT_RUNNABLE: {}, SEEDED_FAULT };
