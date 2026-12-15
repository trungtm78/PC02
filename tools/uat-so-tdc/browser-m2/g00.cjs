/**
 * Group "00" — the ids of browser-todo.json that are not of the form SDC-nn-nn (V-01 to V-18 and REL-RULE): the screen
 * half of checks whose HTTP half already ran. Each one does the step of its title on screen, on records of its own.
 */
const B = require('./lane-b3-lib.cjs');
const B2 = require('./lane-b2-lib.cjs');
const T = require('./lane-b2-limit.cjs');
const H = require('../m2-handlers.cjs');
const M = require('../m2-lib.cjs');

const data = (res) => res.body?.data ?? res.body;
const said = (res) => `${res.status} ${JSON.stringify(res.body?.error ?? res.body ?? res.text).slice(0, 300)}`;
const has = async (page, testId) => (await page.getByTestId(testId).count()) > 0;
const tab = async (page, id) => {
  await page.getByTestId(`tab-${id}`).first().click();
  await page.settle(300);
};
const incidentOf = (ctx, id) =>
  ctx.q.one(
    `SELECT "status"::text AS status, "investigatorId", "soQuyetDinhTamDinhChiVV" AS number, to_char("deadline" + interval '7 hours', 'DD/MM/YYYY') AS deadline
       FROM "incidents" WHERE "id" = $1`,
    [id],
  );
const entriesOf = (ctx, incidentId) =>
  ctx.q.many(
    `SELECT "id", "code", "status"::text AS status, "sequenceNo", "previousStatus"::text AS "previousStatus", "decisionNumber", "restoreDecisionNumber", "custodyOfficerId"
       FROM "stay_entries" WHERE "incidentId" = $1 ORDER BY "sequenceNo"`,
    [incidentId],
  );

async function suspendOnForm(ctx, page, incidentId, number) {
  await B2.goIncident(ctx, page, incidentId);
  await page.getByTestId('btn-suspend-incident').click();
  await page.getByTestId('suspend-decision-number').waitFor();
  await page.settle();
  await B2.fillSuspend(ctx, page, { decisionNumber: number, decisionDate: '2026-12-10', reason: true, basisClause: 'điểm a khoản 1 Điều 148 BLTTHS', basisContent: 'chưa xác định được đối tượng', severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08' });
  await page.getByTestId('btn-suspend-save').click();
  await ctx.ui.shows(page.getByTestId('suspend-done'), 20000);
  const words = await ctx.ui.textOf(page.getByTestId('suspend-done'));
  if (await has(page, 'btn-suspend-close')) await page.getByTestId('btn-suspend-close').click();
  await page.settle(600);
  return words;
}

async function restoreOnEntry(ctx, page, entryId, choose) {
  await ctx.ui.goEntry(page, entryId);
  await page.getByTestId('stay-restore').click();
  await page.getByTestId('restore-dialog').waitFor();
  await page.settle();
  if (choose) await choose();
  await page.getByTestId('restore-decision-number').fill(`PH-${ctx.ui.uniq()}`);
  await page.getByTestId('restore-decision-date').fill('2026-12-11');
  await page.getByTestId('restore-basis').fill('đã bắt được đối tượng');
  for (const box of ['restore-target', 'restore-result']) {
    if (await has(page, `${box}-trigger`)) {
      await page.getByTestId(`${box}-trigger`).click();
      await page.locator(`[data-testid^="${box}-option-"]`).first().click();
    }
  }
  await page.getByTestId('btn-restore-confirm').click();
  await page.locator('[data-testid^="restore-done"], [data-testid="restore-error"]').first().waitFor({ timeout: 30000 }).catch(() => {});
  await page.settle(800);
  const words = `${await ctx.ui.textOf(page.locator('[data-testid^="restore-done"]'))}${await ctx.ui.textOf(page.getByTestId('restore-error'))}`;
  if (await has(page, 'btn-restore-close')) await page.getByTestId('btn-restore-close').click();
  await page.settle();
  return words;
}

const DECISION_SOURCE = [
  ['Văn bản nguồn', 'SYNTHETIC TEST ONLY - no statutory certification'],
  ['Điều khoản', 'TEST-2'],
  ['URL nguồn', 'https://example.test/synthetic-provision'],
  ['Thẩm quyền nguồn', 'Synthetic competent test authority'],
  ['Nguồn có hiệu lực từ', '2026-01-01'],
];

/** Every text and box value of the entry on screen, all its tabs opened one after the other. */
async function entryScreen(ctx, page, id) {
  await ctx.ui.goEntry(page, id);
  const seen = [];
  const tabs = await page.locator('[data-testid^="tab-"]').evaluateAll((els) => els.filter((e) => e.tagName === 'BUTTON').map((e) => e.getAttribute('data-testid')));
  for (const testId of tabs) {
    await page.getByTestId(testId).first().click();
    await page.settle(300);
    seen.push(await page.evaluate(() => {
      const form = document.querySelector('[data-testid="stay-form"]');
      return `${form?.innerText ?? ''} ${[...(form?.querySelectorAll('input, textarea') ?? [])].map((i) => i.value).join(' | ')}`;
    }));
  }
  return seen.join(' ').replace(/\s+/g, ' ');
}

// ── legal actions of a case, on screen (V-12, V-15, V-17) ───────────────────────────────────────────────────────────
/** tt1 approves and executes a submitted action of the case. */
async function approveAndRun(ctx, page, caseId, requestId) {
  await B2.reviewRequest(ctx, page, caseId, requestId, true);
  await B2.openDraft(ctx, page, requestId);
  return B2.executeRequest(ctx, page);
}
const statusLine = async (ctx, page, id) => {
  await ctx.ui.goEntry(page, id);
  return ctx.ui.textOf(page.getByTestId('stay-record-history'));
};
const registerGroup = async (ctx, page, over = {}) => {
  if (await has(page, 'register-group')) await B2.fillRegisterGroup(ctx, page, over);
};
const suspendedCaseEntry = (ctx, tag, caseId, occurredOn, D) =>
  B2.newEntry(ctx, tag, { case: caseId, severity: 'IT_NGHIEM_TRONG', occurredOn, D, previous: 'DANG_DIEU_TRA', accused: [['Ngô Văn Hết', 1990]] });
/** The number the accounts and teams of the example carry. */
const t1Officer = (ctx) => ({ team: B.t1(ctx), officer: B.fullName(ctx, 'cb1') });

const SCENARIOS = {
  'V-06': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const DAY = 24 * 3600 * 1000;
      // The day of the product under test, not of this machine.
      const now = new Date(Date.parse(M.STANDARD_NOW) + 7 * 3600 * 1000);
      const day = (d) => d.toISOString().slice(0, 10);
      const at = (d) => `${day(d)}T07:00:00+07:00`;
      const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 3, now.getUTCDate()));
      const occurred = new Date(Date.UTC(end.getUTCFullYear() - 10, end.getUTCMonth(), end.getUTCDate()));
      const made = await B2.linkedIncident(ctx, 'V06', { severity: 'NGHIEM_TRONG', occurredOn: day(occurred), D: day(end) });
      const entry = made.entry;
      const cb1 = await ctx.page('cb1');
      const cell = await T.cellOf(ctx, cb1, entry);
      s.check(`three months left (${day(end)}): the row is red`, cell.found && cell.level === 'RED', [cell.level, cell.text]);
      s.adapter('the alert job of the morning was run as its cron runs it, limited to the entry of the example');
      await T.alertJob(ctx, at(now), [entry.id]);
      await T.alertJob(ctx, at(new Date(now.getTime() + DAY)), [entry.id]);
      for (const who of ['cb1', 'tt1']) {
        const page = await ctx.page(who);
        await ui.goList(page, 'tdc');
        const items = (await T.openBell(ctx, page)).filter((t) => t.includes(entry.code));
        const kept = await T.bellsAbout(ctx, who, entry);
        s.check(`${who} reads one bell about the entry, not repeated the next day`, items.length === 1 && kept === 1, { items, kept });
      }
    },
  },

  'V-07': {
    run: async (s, ctx) => {
      const tag = ctx.ui.uniq();
      const number = `V07-${tag}/QĐ`;
      const page = await ctx.page('tt1');
      await B.openImport(ctx, page);
      const row = B.caseRow(ctx, number, { name: 'Trần Văn Bảy', accKt: '47\n11/01/2000' });
      const read = await B.preview(ctx, page, { name: 'v-07.xlsx', buffer: await B.workbook(ctx, B.CASE, [row]) }, { sheet: B.CASE.sheet });
      const words = read.rows.length ? await B.rowText(page, read.rows[0].n) : '';
      s.check('the preview reads the row without an error', read.previewed && read.rows.length === 1 && !read.rows[0].errors.length, [read.error, read.rows.map((r) => r.errors)]);
      s.check('the preview shows the number 47 and the day 11/01/2000 split apart', /(^|[^\d/])47($|[^\d/])/.test(words) && words.includes('11/01/2000'), words);
      const done = await B.confirm(ctx, page);
      const [entry] = await B.entriesByNumber(ctx, number);
      if (!s.check('the row is written', !!entry, done)) return;
      const screen = await entryScreen(ctx, page, entry.id);
      s.check('the accused of the entry has number 47 and day 11/01/2000 in their own places', /(^|[\s|])47([\s|]|$)/.test(screen) && /11\/01\/2000|2000-01-11/.test(screen), screen.slice(0, 900));
    },
  },

  'V-12': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      await H.releaseNow(ctx);
      await B2.governed(ctx, async () => {
        const va = await B2.governedCase(ctx, 'V12', { status: 'TAM_DINH_CHI', severity: 'IT_NGHIEM_TRONG', occurredOn: '2021-06-01' });
        const gone = await suspendedCaseEntry(ctx, 'V12', va.id, '2021-06-01', '2026-06-01');
        const cb1 = await ctx.page('cb1');
        const tt1 = await ctx.page('tt1');
        const doc1 = await B2.uploadDocument(ctx, va.id, 'QĐ 35/QĐ');
        const doc2 = await B2.uploadDocument(ctx, va.id, 'QĐ 10/QĐ-ĐC');
        await ui.goEntry(cb1, gone.id);
        await cb1.getByTestId('stay-recognise-expiry').click();
        await cb1.getByTestId('expiry-decision-number').fill('35/QĐ');
        await cb1.getByTestId('expiry-decision-date').fill('2026-12-11');
        if (await has(cb1, 'expiry-result-trigger')) {
          await cb1.getByTestId('expiry-result-trigger').click();
          await cb1.locator('[data-testid^="expiry-result-option-"]').first().click();
        }
        await cb1.getByTestId('expiry-confirm').click();
        await cb1.waitForTimeout(800);
        await cb1.settle();
        if (await has(cb1, 'expiry-open-action')) await cb1.getByTestId('expiry-open-action').click();
        await cb1.waitForURL(/\/governance/, { timeout: 30000 }).catch(() => {});
        if (!s.check('the legal action opens', cb1.url().includes(`/cases/${va.id}/governance`), cb1.url())) return;
        await cb1.waitForFunction(() => document.querySelector('[aria-label="Phiên bản quy tắc đã công bố"]')?.value, null, { timeout: 30000 }).catch(() => {});
        await cb1.settle();
        const act = async (number, doc) => {
          await B2.fillDecision(cb1, { number, date: '2026-12-11', doc });
          const evaluation = B2.byLabel(cb1, 'Kết quả đánh giá hết thời hạn');
          if (await evaluation.count()) await evaluation.selectOption('EXPIRED_VERIFIED');
          await registerGroup(ctx, cb1, t1Officer(ctx));
          // The recognition leaves a draft, which is saved again with the source document; otherwise a new one.
          let id = (await B2.requestsOf(ctx, va.id)).find((r) => r.status === 'DRAFT')?.id;
          if (id) await B2.pressAndWait(cb1, 'Lưu sửa dự thảo và hủy phê duyệt cũ');
          else id = await B2.saveDraft(ctx, cb1, va.id);
          if (id) await B2.submitDraft(ctx, cb1, id);
          return id;
        };
        const review = await act('35/QĐ', doc1);
        s.check('tt1 approves and executes REVIEW_EXPIRY', !!review && (await approveAndRun(ctx, tt1, va.id, review)), await B2.alerts(tt1));
        const marked = await statusLine(ctx, cb1, gone.id);
        const words = await ui.bodyText(cb1);
        s.check('after step one the row is still in force, labelled "Đã xác nhận hết thời hiệu"', /Đang hiệu lực/.test(marked) && /Đã xác nhận hết thời hiệu/.test(words), marked);
        await B2.goLegal(ctx, cb1, va.id);
        await B2.chooseAction(cb1, 'DISCONTINUE_EXPIRED');
        const end = await act('10/QĐ-ĐC', doc2);
        s.check('tt1 approves and executes DISCONTINUE_EXPIRED', !!end && (await approveAndRun(ctx, tt1, va.id, end)), await B2.alerts(tt1));
        const closed = await statusLine(ctx, cb1, gone.id);
        const linked = await has(cb1, 'stay-link-continued');
        s.check('the case is "Đình chỉ", the suspension row "Chuyển đình chỉ" with its link', (await B2.caseStatusOf(ctx, va.id)) === 'DINH_CHI' && /Chuyển đình chỉ/.test(closed) && linked, closed);
        if (!linked) return;
        await cb1.getByTestId('stay-link-continued').click();
        await cb1.getByTestId('stay-link-previous').waitFor();
        await cb1.settle();
        const previous = await ui.textOf(cb1.getByTestId('stay-link-previous'));
        s.check('the discontinuation register has a new row that says it comes from this one', previous.includes(gone.code) && /DC-\d{4}-\d{5}/.test(await ui.bodyText(cb1)), previous);
      });
    },
  },

  'V-15': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      await H.releaseNow(ctx);
      await B2.governed(ctx, async () => {
        const va = await B2.governedCase(ctx, 'V15', { subjects: ['Lê Văn An'] });
        const cb1 = await ctx.page('cb1');
        const id = await B2.draftAndSubmit(ctx, cb1, va.id, 'SUSPEND_INITIAL', { number: '15/QĐ-TĐC', date: '2026-12-09' }, async (p) => {
          await B2.fillRegisterGroup(ctx, p, { severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05', reason: true, accused: ['Lê Văn An'] });
        });
        if (!s.check('the suspension is submitted on screen', !!id, await B2.alerts(cb1))) return;
        await cb1.goto(`${ui.WEB}/cases/${va.id}`);
        await cb1.settle(1500);
        const form = await ui.bodyText(cb1);
        s.check('the case has not changed status and says it is waiting for approval', (await B2.caseStatusOf(ctx, va.id)) === 'DANG_DIEU_TRA' && /Đang chờ duyệt/.test(form), form.slice(0, 500));
        await ui.goList(cb1, 'tdc', `?stdc_loai=CASE&stdc_tk=${encodeURIComponent(`*~${va.code}`)}`);
        s.check('the register has no row for the case', (await ui.rows(cb1).count()) === 0 && (await B2.entriesOfCaseId(ctx, va.id)).length === 0, (await ui.table(cb1)).rows);
      });
    },
  },

  'V-16': {
    run: async (s, ctx) => {
      const tag = ctx.ui.uniq();
      const number = `V16-${tag}/QĐ`;
      const names = ['Lê Văn Một', 'Lê Văn Hai', 'Lê Văn Ba'];
      const page = await ctx.page('tt1');
      await B.openImport(ctx, page);
      const rows = names.map((name, i) => B.caseRow(ctx, number, { name, year: 1980 + i }));
      const read = await B.preview(ctx, page, { name: 'v-16.xlsx', buffer: await B.workbook(ctx, B.CASE, rows) }, { sheet: B.CASE.sheet });
      s.check('the three rows are not reported as duplicates', read.previewed && read.rows.every((r) => !r.duplicate && !r.errors.length), [read.summary, read.error, read.rows.map((r) => [r.errors, r.duplicate])]);
      const done = await B.confirm(ctx, page);
      const entries = await B.entriesByNumber(ctx, number);
      if (!s.check('one entry is written', entries.length === 1, [done, entries])) return;
      const screen = await entryScreen(ctx, page, entries[0].id);
      s.check('the entry shows the three accused', names.every((n) => screen.includes(n)), screen.slice(0, 900));
    },
  },

  'V-17': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      await H.releaseNow(ctx);
      await B2.governed(ctx, async () => {
        const va = await B2.governedCase(ctx, 'V17', { status: 'TAM_DINH_CHI', severity: 'IT_NGHIEM_TRONG', occurredOn: '2024-06-01' });
        const entry = await suspendedCaseEntry(ctx, 'V17', va.id, '2024-06-01', '2029-06-01');
        const cb1 = await ctx.page('cb1');
        const tt1 = await ctx.page('tt1');
        const id = await B2.draftAndSubmit(ctx, cb1, va.id, 'DISCONTINUE_SUSPENDED', { number: '17/QĐ-ĐC', date: '2026-12-10', legalBasis: 'hành vi không cấu thành tội phạm' }, async (p) => {
          await ui.pick(p, 'discontinue-ground', 'HANH_VI_KHONG_CAU_THANH_TOI_PHAM');
          await registerGroup(ctx, p, t1Officer(ctx));
        });
        s.check('tt1 approves and executes the discontinuation', !!id && (await approveAndRun(ctx, tt1, va.id, id)), await B2.alerts(tt1));
        const moved = await statusLine(ctx, cb1, entry.id);
        const linked = await has(cb1, 'stay-link-continued');
        s.check('the case is "Đình chỉ" and the suspension row "Chuyển đình chỉ"', (await B2.caseStatusOf(ctx, va.id)) === 'DINH_CHI' && /Chuyển đình chỉ/.test(moved) && linked, moved);
        const dc = (await B2.entriesOfCaseId(ctx, va.id)).find((e) => e.register === 'DISCONTINUATION');
        if (!s.check('the discontinuation register has a new row', !!dc)) return;
        await ui.goList(cb1, 'dc', `?sdc_loai=CASE&sdc_tk=${encodeURIComponent(`*~${va.code}`)}`);
        s.check('and the list of that register shows it', (await ui.rowOf(cb1, dc.id).count()) === 1, (await ui.table(cb1)).rows);
      });
    },
  },

  'V-01': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const vv = await B2.newIncident(ctx, 'V01');
      const page = await ctx.page('cb1');
      const words = await suspendOnForm(ctx, page, vv.id, '101/QĐ-TĐC');
      const rows = await entriesOf(ctx, vv.id);
      s.check('the incident is "Tạm đình chỉ" and the register has one row', (await incidentOf(ctx, vv.id)).status === 'TAM_DINH_CHI' && rows.length === 1, [words, rows]);
      if (!rows[0]) return;
      await ui.goEntry(page, rows[0].id);
      const card = await ui.textOf(page.getByTestId('stay-record-history'));
      s.check('the row says "Trạng thái trước: Đang xác minh"', /Trạng thái trước: Đang xác minh/.test(card), card);
    },
  },

  'V-02': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const made = await B2.linkedIncident(ctx, 'V02', { previous: 'DANG_XAC_MINH', D: '2030-01-01' });
      const page = await ctx.page('cb1');
      const words = await restoreOnEntry(ctx, page, made.entry.id);
      const vv = await incidentOf(ctx, made.id);
      s.check('the incident is back to "Đang xác minh"', vv.status === 'DANG_XAC_MINH', [vv, words]);
      s.check('the new deadline is the decision day + 30 days (10/01/2027)', vv.deadline === '10/01/2027', vv.deadline);
      await ui.goEntry(page, made.entry.id);
      const card = await ui.textOf(page.getByTestId('stay-record-history'));
      s.check('the row says "Đã phục hồi"', /Đã phục hồi/.test(card), card);
    },
  },

  'V-03': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const made = await B2.linkedIncident(ctx, 'V03', { previous: 'DANG_XAC_MINH', D: '2030-01-01' });
      await B2.restoreByApi(ctx, made.entry.id);
      s.adapter('the first restoration (precondition) was made by the command the screen sends');
      const before = (await entriesOf(ctx, made.id))[0];
      const page = await ctx.page('cb1');
      const words = await suspendOnForm(ctx, page, made.id, '202/QĐ-TĐC');
      const rows = await entriesOf(ctx, made.id);
      s.check('a new row, the second of this incident', rows.length === 2 && rows[1].sequenceNo === 2 && rows[1].status === 'ACTIVE', [words, rows]);
      s.check('the old row is untouched', JSON.stringify(rows[0]) === JSON.stringify(before), [before, rows[0]]);
      if (!rows[1]) return;
      await ui.goEntry(page, rows[1].id);
      const card = await ui.textOf(page.getByTestId('stay-record-history'));
      s.check('the screen says "Lần thứ 2"', /Lần thứ 2\b/.test(card), card);
    },
  },

  'V-04': {
    run: async (s, ctx) => {
      const page = await ctx.page('cb1');
      const made = await T.typeEntry(ctx, page, { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08', content: `Bản ghi V-04 ${ctx.ui.uniq()}` });
      s.check('the form says 08/03/2028 before saving', made.form.includes('08/03/2028'), made.form);
      s.check('and the saved entry holds it', made.d === '2028-03-08', made.d);
    },
  },

  'V-05': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('cb1');
      const made = await T.typeEntry(ctx, page, { severity: 'NGHIEM_TRONG', receivedOn: '2019-05-20', content: `Bản ghi V-05 ${ui.uniq()}` });
      s.check('counted from the receipt day (20/05/2029), labelled "Tạm tính"', made.d === '2029-05-20' && made.form.includes('20/05/2029') && /Tạm tính/.test(made.form), [made.d, made.form]);
      await ui.goEntry(page, made.id);
      await tab(page, 'limitation');
      s.check('the saved entry still says "Tạm tính"', /Tạm tính/.test(await ui.textOf(page.getByTestId('limitation-section'))), await ui.textOf(page.getByTestId('limitation-section')));
    },
  },

  'V-08': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const number = `V08-${ui.uniq()}/QĐ`;
      await B2.newEntry(ctx, 'V08', { source: 'MANUAL', decisionNumber: number, decisionDate: '2026-01-02' });
      const count = () => ctx.q.count(`SELECT count(*) n FROM "stay_entries"`);
      const before = await count();
      const page = await ctx.page('tt1');
      await B.openImport(ctx, page);
      const file = { name: 'v-08.xlsx', buffer: await B.workbook(ctx, B.INC, [B.incidentRow(ctx, number, { date: '02/01/2026' })]) };
      const read = await B.preview(ctx, page, file, { sheet: B.INC.sheet });
      const row = read.rows[0];
      s.check('the row is reported as a duplicate, with "Bỏ qua" and "Cập nhật"', !!row?.duplicate && row.choices.some((c) => c.id === 'SKIP') && row.choices.some((c) => c.id === 'UPDATE'), [read.summary, read.error, row]);
      s.check('nothing can be written until one is chosen', (await B.confirmButton(page).isDisabled()) && (await count()) === before, await count());
      if (!row?.duplicate) return;
      await B.choose(page, row.n, 'UPDATE');
      s.check('after the choice the confirmation is enabled', await B.confirmButton(page).isEnabled(), await ui.textOf(page.getByTestId('stay-import-why')));
    },
  },

  'V-09': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const tag = ui.uniq();
      const count = () => ctx.q.count(`SELECT count(*) n FROM "stay_entries"`);
      const before = await count();
      const rows = [B.incidentRow(ctx, `V09-${tag}-1/QĐ`), B.incidentRow(ctx, `V09-${tag}-2/QĐ`, { team: 'Tổ công tác Số 99' })];
      const page = await ctx.page('tt1');
      await B.openImport(ctx, page);
      const read = await B.preview(ctx, page, { name: 'v-09.xlsx', buffer: await B.workbook(ctx, B.INC, rows) }, { sheet: B.INC.sheet });
      const bad = read.rows.filter((r) => r.errors.length);
      s.check('the row of the unknown team is an error', bad.length === 1 && /tổ/i.test(bad[0].errors.join(' ')), [read.summary, read.rows.map((r) => r.errors)]);
      s.check('no row of the file can be written', (await B.confirmButton(page).isDisabled()) && (await count()) === before, await count());
    },
  },

  'V-10': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const content = `Vụ việc từ sổ cũ V-10 ${ui.uniq()}`;
      const entry = await B2.newEntry(ctx, 'V10', { source: 'EXCEL', severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', D: '2030-10-10', content });
      const page = await ctx.page('tt1');
      await ui.goEntry(page, entry.id);
      await page.getByTestId('stay-restore').click();
      await page.getByTestId('restore-dialog').waitFor();
      await page.settle();
      s.check('the dialog offers a new record and an existing one', (await has(page, 'restore-choice-new')) && (await has(page, 'restore-choice-attach')), await ui.textOf(page.getByTestId('restore-dialog')));
      await page.getByTestId('btn-restore-cancel').click().catch(() => {});
      const words = await restoreOnEntry(ctx, page, entry.id, () => page.getByTestId('restore-choice-new').check());
      const made = await ctx.q.one(`SELECT i."id", i."name", i."description", i."status"::text AS status, e."status"::text AS entry FROM "stay_entries" e JOIN "incidents" i ON i."id" = e."incidentId" WHERE e."id" = $1`, [entry.id]);
      s.check('a new incident was made, its data filled in from the entry, the entry "Đã phục hồi"', !!made && made.entry === 'RESTORED' && `${made.name} ${made.description}`.includes(content), [words, made]);
    },
  },

  'V-11': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('cb1');
      await ui.goList(page, 'tdc');
      const cards = async () => {
        await page.settle(600);
        return Object.fromEntries(await Promise.all(['active', 'expiringSoon', 'unlinked'].map(async (k) => [k, await ui.textOf(page.getByTestId(`stay-card-${k}`))])));
      };
      const before = await cards();
      const content = `Vụ việc của tổ 2 ${ui.uniq()}`;
      const theirs = await B2.newEntry(ctx, 'V11', { source: 'MANUAL', team: 't2', officer: 'cb2', content, severity: 'NGHIEM_TRONG', D: '2027-02-01' });
      await ui.goList(page, 'tdc');
      const after = await cards();
      s.check('the cards do not count the row of team B', JSON.stringify(before) === JSON.stringify(after), [before, after]);
      s.check('the list does not show it', !(await has(page, `stay-row-${theirs.id}`)), theirs.code);
      for (const text of [theirs.code, content]) {
        await ui.goList(page, 'tdc');
        await B2.registerSearch(ctx, page, text);
        s.check(`the search for "${text.slice(0, 40)}" finds nothing`, (await ui.rows(page).count()) === 0, (await ui.table(page)).rows.length);
      }
      await ui.goList(page, 'tdc', `?stdc_tk=${encodeURIComponent(`*~${theirs.code}`)}`);
      const other = await ctx.page('tt2');
      await ui.goList(other, 'tdc', `?stdc_tk=${encodeURIComponent(`*~${theirs.code}`)}`);
      s.check('precondition: the leader of team B does see it', await has(other, `stay-row-${theirs.id}`), theirs.code);
    },
  },

  'V-13': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const made = await B2.linkedIncident(ctx, 'V13', { status: 'RESTORED', restore: ['04/QĐ-PH-MAU', '2026-11-01'] }, { status: 'DANG_XAC_MINH' });
      const page = await ctx.page('tt1');
      await ui.goEntry(page, made.entry.id);
      s.check('a linked entry has no "Xoá"', !(await has(page, 'stay-delete')));
      s.check('"Lưu trữ" is offered instead', await has(page, 'stay-archive'), await ui.textOf(page.getByTestId('stay-form')));
      const res = await ctx.call('tt1', 'DELETE', `/stay-register/entries/${made.entry.id}?expectedUpdatedAt=${encodeURIComponent(data(await ctx.call('tt1', 'GET', `/stay-register/entries/${made.entry.id}`)).updatedAt)}`);
      s.check('a delete sent directly is refused and the entry is still there', res.status >= 400 && res.status < 500 && !!(await ctx.q.entryById(made.entry.id)), said(res));
    },
  },

  'V-14': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const entry = await B2.newEntry(ctx, 'V14', { source: 'MANUAL', severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', D: '2030-10-10' });
      const page = await ctx.page('tt1');
      await ui.goEntry(page, entry.id);
      const bare = await T.adjustLimitation(ctx, page, 'manual', { endsOn: '2031-01-15', reason: '' });
      s.check('without a reason the change is not made', !bare.done && (await ctx.q.entryById(entry.id)).d === '2030-10-10', bare.words);
      // The dialog stays open with what was typed: the person writes the reason there and confirms again.
      await page.getByTestId('limitation-adjust-reason').fill('theo văn bản của viện kiểm sát');
      await page.getByTestId('limitation-adjust-confirm').click();
      const made = await ui.shows(page.getByTestId('limitation-adjust-done'), 10000);
      const words = await ui.textOf(page.locator('[role="dialog"]').last());
      s.check('with a reason it is', made && (await ctx.q.entryById(entry.id)).d === '2031-01-15', words);
      if (made) await page.getByTestId('limitation-adjust-close').click();
      await page.settle(600);
      const history = (await T.historyRows(ctx, page)).join(' || ');
      s.check('the history keeps the old day, the new one and the person', history.includes('10/10/2030') && history.includes('15/01/2031') && history.includes(B.fullName(ctx, 'tt1')), history.slice(0, 600));
    },
  },

  'V-18': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const made = await B2.linkedIncident(ctx, 'V18', { previous: 'DANG_XAC_MINH', D: '2030-01-01' });
      const before = { vv: await incidentOf(ctx, made.id), rows: await entriesOf(ctx, made.id) };
      const page = await ctx.page('qt');
      await B2.goIncident(ctx, page, made.id, true);
      const opener = page.getByTestId('btn-assign-incident-form');
      // The button is in the section "Phân công & Xác minh" of the first tab, itself inside a folded block.
      const section = page.getByTestId('section-phan-cong');
      if (!(await ui.shows(opener, 3000))) {
        const folded = page.locator('details').filter({ has: section });
        if (!(await folded.evaluate((el) => el.open))) await folded.locator(':scope > summary').click();
        // The header of the section is a toggle: pressed only while the section is shut, or it would shut an open one.
        if (!(await ui.shows(opener, 5000)) && !(await section.locator('fieldset').count())) await section.getByRole('button').first().click();
      }
      if (!s.check('the form of the suspended incident offers to assign again', await ui.shows(opener, 5000), (await ui.textOf(section)).slice(0, 500) || (await ui.bodyText(page)).slice(-500))) return;
      await opener.click();
      const dialog = page.getByRole('dialog');
      await dialog.locator('select').nth(0).selectOption(ui.L.TEAMS.t1.id);
      await dialog.locator('select').nth(1).selectOption(ui.L.userId('tt1'));
      await dialog.getByRole('button', { name: 'Phân công', exact: true }).click();
      await page.settle(1200);
      const after = { vv: await incidentOf(ctx, made.id), rows: await entriesOf(ctx, made.id) };
      s.check('the investigator changed', after.vv.investigatorId === ui.L.userId('tt1'), [after.vv, await ui.textOf(dialog)]);
      s.check('the incident stays "Tạm đình chỉ" with its decision', after.vv.status === 'TAM_DINH_CHI' && after.vv.number === before.vv.number, after.vv);
      s.check('the entry stays in force, unchanged', JSON.stringify(after.rows) === JSON.stringify(before.rows) && after.rows[0]?.status === 'ACTIVE', [before.rows, after.rows]);
    },
  },

  'REL-RULE': {
    last: true,
    run: async (s, ctx) => {
      const { ui } = ctx;
      const flag = (await ctx.q.one(`SELECT "enabled" FROM "feature_flags" WHERE "key" = 'CASE_GOVERNANCE_V1'`))?.enabled;
      await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = true WHERE "key" = 'CASE_GOVERNANCE_V1'`);
      await ui.L.sleep(1500);
      try {
        await H.ruleTools.resetRelease(ctx);
        ctx.release = undefined;
        // The published version the runbook starts from: the old actions, plus the restoration whose deadline form is long.
        const code = `UATSDC-B3-${ui.uniq()}`;
        const base = data(await H.ruleTools.ruleDraft(ctx, 'qt', code, [...H.ruleTools.OLD_ACTIONS, 'RESTORE_DISCONTINUED']));
        const steps = [await H.ruleTools.ruleStep(ctx, 'qt', base.id, 'validate'), await H.ruleTools.ruleStep(ctx, 'qt2', base.id, 'review'), await H.ruleTools.ruleStep(ctx, 'qt2', base.id, 'publish')];
        if (!s.check('precondition: a published version without "Đình chỉ vụ án tạm đình chỉ"', steps.every((r) => r.status < 300), steps.map(said))) return;
        s.adapter('the version of the start holds "Phục hồi vụ án từ vụ án đình chỉ" already (its deadline rule is not typed on screen); the other new action is added on screen');

        const choose = async (page, id) => {
          await page.goto(`${ui.WEB}/cases/governance/configuration`);
          const list = B2.byLabel(page, 'Phiên bản cấu hình cần xem');
          await ui.shows(list, 90000);
          await page.settle(800);
          await list.selectOption(id);
          await page.settle(500);
        };
        const author = await ctx.page('qt');
        await choose(author, base.id);
        await B2.button(author, 'Tạo bản thay thế từ phiên bản này').click();
        await author.settle(500);
        const count = await author.locator('[aria-label^="Thao tác quy tắc "]').count();
        s.check('"Tạo bản thay thế" keeps the configuration code and the old actions', (await B2.byLabel(author, 'Mã cấu hình').inputValue()) === code && count === H.ruleTools.OLD_ACTIONS.length + 1, [count, await B2.byLabel(author, 'Mã cấu hình').inputValue()]);
        await B2.byLabel(author, 'Có hiệu lực từ').fill('2026-01-01');
        await B2.button(author, 'Thêm thao tác quy tắc').click();
        const n = count + 1;
        await B2.byLabel(author, `Thao tác quy tắc ${n}`).selectOption('DISCONTINUE_SUSPENDED');
        for (const [title, value] of DECISION_SOURCE) await B2.byLabel(author, `${title} ${n}.1`).fill(value);
        await B2.button(author, 'Lưu dự thảo cấu hình').click();
        await author.settle(1500);
        const draft = await ctx.q.one(`SELECT "id", "status"::text AS status, "revision" FROM "case_rule_versions" WHERE "code" = $1 AND "id" <> $2 ORDER BY "createdAt" DESC LIMIT 1`, [code, base.id]);
        if (!s.check('"Lưu dự thảo cấu hình" makes a draft', draft?.status === 'DRAFT', [draft, await B2.alerts(author)])) return;
        await choose(author, draft.id);
        await B2.button(author, 'Kiểm tra cấu hình').click();
        await author.settle(1500);
        const statusOf = async () => (await ctx.q.one(`SELECT "status"::text AS status FROM "case_rule_versions" WHERE "id" = $1`, [draft.id])).status;
        s.check('"Kiểm tra cấu hình" passes', (await statusOf()) === 'VALIDATED', [await statusOf(), await B2.alerts(author)]);
        const own = B2.button(author, 'Thẩm định độc lập cấu hình');
        if (await own.isEnabled()) await own.click();
        await author.settle(1500);
        s.check('the author cannot review his own draft', (await statusOf()) === 'VALIDATED', [await statusOf(), await B2.alerts(author)]);

        const second = await ctx.page('qt2');
        await choose(second, draft.id);
        await B2.button(second, 'Thẩm định độc lập cấu hình').click();
        await second.settle(1500);
        s.check('the second person reviews', (await statusOf()) === 'REVIEWED', [await statusOf(), await B2.alerts(second)]);
        await choose(second, draft.id);
        await B2.button(second, 'Công bố bản đã thẩm định').click();
        await second.settle(1500);
        s.check('and publishes', (await statusOf()) === 'PUBLISHED', [await statusOf(), await B2.alerts(second)]);

        const va = await B2.governedCase(ctx, 'RELR', { status: 'TAM_DINH_CHI' });
        const caps = data(await ctx.call('cb1', 'GET', `/cases/${va.id}/actions/capabilities`))?.actions ?? [];
        const action = caps.find((a) => a.code === 'DISCONTINUE_SUSPENDED');
        s.check('section 4: the capability no longer says ACTION_NOT_IN_PUBLISHED_RULE and names the new version', !!action && !action.reasons.includes('ACTION_NOT_IN_PUBLISHED_RULE') && action.ruleVersionIds.includes(draft.id), action);
        const cb1 = await ctx.page('cb1');
        // The buttons of the legal actions are on the case's screen of legal actions.
        await B2.goLegal(ctx, cb1, va.id);
        const button = B2.button(cb1, 'Đình chỉ vụ án tạm đình chỉ (căn cứ khác thời hiệu)');
        s.check('section 4: on the form of the suspended case the button can be pressed', (await ui.shows(button, 60000)) && (await button.isEnabled()) && !/Chưa dùng được/.test(await ui.bodyText(cb1)), (await ui.bodyText(cb1)).slice(0, 500));
      } finally {
        await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = $1 WHERE "key" = 'CASE_GOVERNANCE_V1'`, [flag ?? false]);
        ctx.release = undefined;
      }
    },
  },
};

module.exports = {
  PREPARE: B.ownNamesUnique,
  SCENARIOS,
  // The fault: every entry is stored as the first of its record, so V-03 must go red ("Lần thứ 2").
  SEEDED_FAULT: {
    break: async (ctx) => {
      await ctx.pg.query(`CREATE OR REPLACE FUNCTION uat_b3_first_time() RETURNS trigger AS $$ BEGIN NEW."sequenceNo" := 1; RETURN NEW; END $$ LANGUAGE plpgsql`);
      await ctx.pg.query(`CREATE TRIGGER uat_b3_first_time BEFORE INSERT ON "stay_entries" FOR EACH ROW EXECUTE FUNCTION uat_b3_first_time()`);
    },
    restore: async (ctx) => {
      await ctx.pg.query(`DROP TRIGGER IF EXISTS uat_b3_first_time ON "stay_entries"`);
      await ctx.pg.query(`DROP FUNCTION IF EXISTS uat_b3_first_time()`);
    },
  },
};
