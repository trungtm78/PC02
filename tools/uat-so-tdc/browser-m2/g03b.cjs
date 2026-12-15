/**
 * Group 03, the case half (uat/approved/03-chuyen-tu-ho-so): legal actions, the direct edit, the release of the two new
 * actions and the refused creation. Expected values come from the scenario text and the SPEC; the database is read to
 * know which record a screen element is and to prove what was stored (said as an adapter).
 */
const B = require('./lane-b2-lib.cjs');
const R = require('./lane-b2-restore.cjs');
const H = require('../m2-handlers.cjs');

const PENDING = /Đang chờ duyệt/;
const RELEASE_SENTENCE = 'Chưa dùng được: phiên bản quy tắc chứa hành động này chưa được phát hành';
const ACTION_LABEL = 'Thao tác nghiệp vụ';

const ok2xx = (r) => r.status >= 200 && r.status < 300;
const refused = (r) => r.status >= 400 && r.status < 500;
const said = (r) => `${r.status} ${String(r.text ?? JSON.stringify(r.body)).slice(0, 300)}`;

/** A published version with the old actions, as right after the deployment; nothing to do when one is published. */
async function ensureBaseRule(ctx) {
  if (await ctx.q.one(`SELECT "id" FROM "case_rule_versions" WHERE "status" = 'PUBLISHED' LIMIT 1`)) return;
  // The rule routes answer only while the governance switch is on.
  await B.governed(ctx, async () => {
    const draft = await H.ruleTools.ruleDraft(ctx, 'qt', 'UATSDC-BASE', H.ruleTools.OLD_ACTIONS);
    const id = draft.body?.data?.id;
    if (!id) throw new Error(`precondition: the rule version was not drafted: ${said(draft)}`);
    for (const [who, step] of [['qt', 'validate'], ['qt2', 'review'], ['qt2', 'publish']]) {
      const done = await H.ruleTools.ruleStep(ctx, who, id, step);
      if (!ok2xx(done)) throw new Error(`precondition: the rule version was not published (${step}: ${said(done)})`);
    }
  });
}

const governedDt = (ctx, tag, over = {}) => B.governedCase(ctx, tag, { subjects: ['Lê Văn An', 'Trần Văn Bảo'], ...over });

const chosenLabel = (page) => B.byLabel(page, ACTION_LABEL).evaluate((el) => el.options[el.selectedIndex]?.textContent ?? '');

/** Every word of the page, one line. */
const pageWords = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');

const caseRow = (ctx, id) =>
  ctx.q.one(
    `SELECT "status"::text AS status, "soQuyetDinhTamDinhChi" AS number, to_char("ngayTamDinhChi", 'YYYY-MM-DD') AS day, "soLanTamDinhChi" AS times, "soQDDinhChiVuAn" AS "endNumber", to_char("ngayDinhChiVuAn", 'YYYY-MM-DD') AS "endDay" FROM "cases" WHERE "id" = $1`,
    [id],
  );

const SUSPEND = { number: '08/QĐ-TĐC', date: '2026-12-09' };
const SUSPEND_GROUP = {
  severity: 'NGHIEM_TRONG',
  occurredOn: '2020-05-05',
  team: 'Tổ công tác Số 1',
  officer: 'Nguyễn Văn Bình',
  fileStatus: 'Kiểm diện',
  reason: true,
  accused: ['Lê Văn An', 'Trần Văn Bảo'],
};

/** cb1 fills the suspension action of a case up to (not including) the save. */
async function fillSuspendAction(ctx, page, caseId, decision = SUSPEND, group = SUSPEND_GROUP) {
  const doc = await B.uploadDocument(ctx, caseId, `QĐ ${decision.number}`);
  await B.goLegal(ctx, page, caseId);
  await B.chooseAction(page, 'SUSPEND_INITIAL');
  await B.fillDecision(page, { ...decision, doc });
  await B.fillRegisterGroup(ctx, page, group);
}

/** A case whose suspension is submitted and waits for tt1. */
async function submitted(ctx, tag) {
  await ensureBaseRule(ctx);
  const va = await governedDt(ctx, tag);
  const cb1 = await ctx.page('cb1');
  await fillSuspendAction(ctx, cb1, va.id);
  const requestId = await B.saveDraft(ctx, cb1, va.id);
  if (!requestId) throw new Error(`precondition: the draft was not saved: ${JSON.stringify(await B.alerts(cb1))}`);
  const action = await chosenLabel(cb1);
  await B.submitDraft(ctx, cb1, requestId);
  return { va, requestId, action, cb1 };
}

/** Kept between SDC-03-12 and SDC-03-19, which continues it. */
const shared = {};

async function executedSuspension(ctx, { tag = '0312', to = '2026-12-30' } = {}) {
  if (shared[tag]) return shared[tag];
  const made = await submitted(ctx, tag);
  const tt1 = await ctx.page('tt1');
  const reportBefore = await B.reportSuspensions(ctx, tt1, 'Vụ án TĐC', to);
  await B.reviewRequest(ctx, tt1, made.va.id, made.requestId, true);
  await B.openDraft(ctx, tt1, made.requestId);
  const ran = await B.executeRequest(ctx, tt1);
  await tt1.settle();
  shared[tag] = { ...made, tt1, reportBefore, ran, afterExecute: { words: await pageWords(tt1), alerts: await B.alerts(tt1) } };
  return shared[tag];
}

/** The entry page of a case's only entry in a register. */
async function entryOf(ctx, caseId, register = 'SUSPENSION') {
  return (await B.entriesOfCaseId(ctx, caseId)).filter((e) => e.register === register);
}

const viewEntry = async (ctx, page, id, register = 'tdc') => {
  await ctx.ui.goEntry(page, id, { register });
  return B.entryCells(page);
};

/** The register list narrowed to the code of an entry, every status. */
async function listed(ctx, page, code, register = 'tdc') {
  await ctx.ui.goList(page, register);
  if (register === 'tdc') await ctx.ui.tid(page, 'tab-CASE').click();
  await ctx.ui.listReady(page);
  await B.registerSearch(ctx, page, code);
  await B.allStatuses(ctx, page);
  return (await ctx.ui.table(page)).rows;
}

async function stayDialog(ctx, page, caseId, button, { number, date, suspension }) {
  const { ui } = ctx;
  await page.goto(`${ui.WEB}/cases/${caseId}`);
  await ui.shows(ui.tid(page, button), 90000);
  await ui.tid(page, button).click();
  await ui.shows(ui.tid(page, 'stay-case-decision-number'));
  await page.settle();
  await ui.tid(page, 'stay-case-decision-number').fill(number);
  await ui.tid(page, 'stay-case-decision-date').fill(date);
  if (suspension) {
    await B.pickFirstReason(ctx, page, 'stay-case-reasons');
    await ui.tid(page, 'stay-case-basis').fill('điểm a khoản 1 Điều 229 BLTTHS');
  } else {
    // The discontinuation dialog asks its own required ground ("Căn cứ đình chỉ"), in the same cell as the suspension basis.
    await ui.tid(page, 'stay-case-basis').fill('khoản 1 Điều 230 BLTTHS');
  }
  await ui.tid(page, 'btn-stay-case-save').click();
  await ui.shows(ui.tid(page, 'stay-case-done'));
  return ui.textOf(ui.tid(page, 'stay-case-done').or(ui.tid(page, 'stay-case-dialog')).first());
}

const SCENARIOS = {
  'SDC-03-11': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      await ensureBaseRule(ctx);
      await B.governed(ctx, async () => {
        const va = await governedDt(ctx, '0311');
        const cb1 = await ctx.page('cb1');
        await fillSuspendAction(ctx, cb1, va.id);
        await cb1.settle(800);
        const group = await ui.textOf(ui.tid(cb1, 'register-group'));
        const cells = ['register-severity-trigger', 'register-occurred-on', 'register-team-trigger', 'register-officer-trigger', 'register-file-status-trigger', 'register-accused-add'];
        const missing = [];
        for (const id of cells) if (!(await ui.tid(cb1, id).count())) missing.push(id);
        s.check('the action form has the register group: class, offence day, custody unit and officer, file status, accused', missing.length === 0, missing);
        const words = await pageWords(cb1);
        s.check('the limitation day 05/05/2030 is shown while the cells are filled (AC-15)', /05\/05\/2030/.test(words), group);
        const action = await chosenLabel(cb1);
        const requestId = await B.saveDraft(ctx, cb1, va.id);
        s.check('the draft is saved', !!requestId, await B.alerts(cb1));
        await B.submitDraft(ctx, cb1, requestId);
        const request = (await B.requestsOf(ctx, va.id)).find((r) => r.id === requestId);
        s.check('the action is submitted', request?.status === 'SUBMITTED', [request, await B.alerts(cb1)]);

        await cb1.goto(`${ui.WEB}/cases/${va.id}`);
        await ui.shows(cb1.getByText(va.code).first(), 90000);
        await cb1.settle(800);
        const detail = await pageWords(cb1);
        s.check('the case is still "Đang điều tra"', (await B.caseStatusOf(ctx, va.id)) === 'DANG_DIEU_TRA' && /Đang điều tra/.test(detail), await B.caseStatusOf(ctx, va.id));
        s.check(`the case shows "Đang chờ duyệt: ${action}" (SPEC L2 step 7)`, detail.includes(`Đang chờ duyệt: ${action}`), PENDING.exec(detail) ? detail.slice(detail.search(PENDING), detail.search(PENDING) + 120) : 'no "Đang chờ duyệt" anywhere on the case page');

        s.check('the register holds no entry of the case', (await B.entriesOfCaseId(ctx, va.id)).length === 0);
        s.adapter('the register has no filter or column for the code of the source record: "no entry of the case" was read by SQL');

        const tt1 = await ctx.page('tt1');
        await tt1.goto(`${ui.WEB}/cases/governance`);
        const bucket = tt1.locator('a[href*="governanceQueue=review"]').first();
        s.check('the first screen with work awaiting approval offers "Chờ thẩm định" to tt1', await ui.shows(bucket, 60000), await pageWords(tt1));
        await bucket.click();
        await ui.shows(tt1.locator('table tbody tr').first(), 60000);
        await tt1.settle();
        const rows = await tt1.locator('table tbody tr').allInnerTexts();
        const dashboard = await ctx.call('tt1', 'GET', '/cases/governance/dashboard');
        const stored = await ctx.q.one(`SELECT c."assignedTeamId", c."receiveDate", c."investigatorId", r."status"::text AS request FROM "cases" c JOIN "case_action_requests" r ON r."caseId" = c."id" WHERE c."id" = $1`, [va.id]);
        s.check('its list holds this case', rows.some((r) => r.includes(va.code)), [rows.length, (dashboard.body?.data?.buckets ?? []).find((b) => b.key === 'review')?.count, stored]);
        s.note('a case taken over by governance has no "Tạm đình chỉ" button on its page: the person has to open its legal actions tab and choose the action there');
      });
    },
  },

  'SDC-03-12': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      await B.governed(ctx, async () => {
        const made = await executedSuspension(ctx);
        const { va, tt1 } = made;
        s.check('tt1 approves and executes the action', made.ran && (await B.caseStatusOf(ctx, va.id)) === 'TAM_DINH_CHI', made.afterExecute.alerts);
        const entries = await entryOf(ctx, va.id);
        s.check('exactly one suspension entry of the case', entries.length === 1, entries.map((e) => [e.code, e.status]));
        const entry = entries[0];
        const link = tt1.getByTestId(`case-register-link-${entry.id}`);
        s.check('the person who executed is shown a link to the new entry', await ui.shows(link, 15000), made.afterExecute.words.slice(0, 600));
        await link.click();
        await ui.shows(ui.tid(tt1, 'stay-form'));
        await tt1.settle();
        s.check('the link opens that very entry', tt1.url().endsWith(`/so-tam-dinh-chi/${entry.id}`), tt1.url());
        const cells = await B.entryCells(tt1);
        const head = cells['stay-record-history'] ?? '';
        s.check('"Đang hiệu lực", "Trạng thái trước: Đang điều tra"', /Đang hiệu lực/.test(head) && /Trạng thái trước: Đang điều tra/.test(head), head);
        s.check('number "08/QĐ-TĐC" of 09/12/2026', cells['stay-decisionNumber'] === '08/QĐ-TĐC' && cells['stay-decisionDate'] === '2026-12-09', [cells['stay-decisionNumber'], cells['stay-decisionDate']]);
        s.check('the previous phase stored is the initial one', entry.previousInvestigationPhase === 'INITIAL', entry.previousInvestigationPhase);
        const words = await pageWords(tt1);
        s.check('and the entry says the previous phase', /[Gg]iai đoạn trước:? ?Điều tra ban đầu/.test(words), head);
        await B.entryTab(tt1, 'accused');
        const form = await ui.textOf(ui.tid(tt1, 'stay-form'));
        const names = await tt1.locator('[data-testid="stay-form"] input, [data-testid="stay-form"] table tbody tr, [data-testid^="stay-accused"]').evaluateAll((els) => els.map((e) => ('value' in e && e.tagName === 'INPUT' ? e.value : e.innerText)).join(' | '));
        const stored = await ctx.q.many(`SELECT "fullName" FROM "stay_entry_accused" WHERE "entryId" = $1 ORDER BY "fullName"`, [entry.id]).catch(() => null);
        s.check('the "Bị can" tab holds the two chosen accused', /Lê Văn An/.test(`${form} ${names}`) && /Trần Văn Bảo/.test(`${form} ${names}`) && (stored === null || stored.length === 2), { stored, names: names.slice(0, 300) });
        const source = await listedUnder(ctx, tt1, entry.code, 'FROM_CASE');
        s.check('its source is "Từ Vụ án" (the Nguồn filter)', source.kept === 1 && source.other === 0, source);

        await tt1.goto(`${ui.WEB}/cases/${va.id}`);
        await ui.shows(tt1.getByText(va.code).first(), 90000);
        await tt1.settle(800);
        const detail = await pageWords(tt1);
        s.check('the case is "Tạm đình chỉ" and no "Đang chờ duyệt" label is left', /Tạm đình chỉ/.test(detail) && !PENDING.test(detail), detail.slice(0, 400));
        s.check('the case page has a band that leads to the entry', (await tt1.locator(`[data-testid="case-register-link-${entry.id}"]`).count()) === 1, await ui.textOf(tt1.getByTestId('case-register-link')));

        const cb1 = made.cb1;
        await B.goLegal(ctx, cb1, va.id);
        await B.openDraft(ctx, cb1, made.requestId);
        const state = await pageWords(cb1);
        const line = /[^.|]{0,60}· Phiên bản \d+ · Người lập/.exec(state)?.[0] ?? '';
        s.check('cb1 sees the action as executed', /Đã thực hiện|Đã thi hành|Đã thực thi/.test(line), line);
      });
    },
  },

  'SDC-03-13': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      await B.governed(ctx, async () => {
        const made = await submitted(ctx, '0313');
        const { va } = made;
        const before = await caseRow(ctx, va.id);
        const tt1 = await ctx.page('tt1');
        await B.reviewRequest(ctx, tt1, va.id, made.requestId, false, 'chưa đủ căn cứ');
        const request = (await B.requestsOf(ctx, va.id)).find((r) => r.id === made.requestId);
        s.check('tt1 refuses the action with the reason', request?.status === 'REJECTED', [request, await B.alerts(tt1)]);
        const cb1 = made.cb1;
        await cb1.goto(`${ui.WEB}/cases/${va.id}`);
        await ui.shows(cb1.getByText(va.code).first(), 90000);
        await cb1.settle(800);
        const detail = await pageWords(cb1);
        s.check('the case is still "Đang điều tra" with no "Đang chờ duyệt" label', (await B.caseStatusOf(ctx, va.id)) === 'DANG_DIEU_TRA' && !PENDING.test(detail), detail.slice(0, 300));
        s.check('the register holds no entry of the case, in any status', (await B.entriesOfCaseId(ctx, va.id)).length === 0);
        s.adapter('the register has no filter for the code of the source record: read by SQL');
        const after = await caseRow(ctx, va.id);
        s.check('the suspension cells of the case did not change (number, day, times)', JSON.stringify(before) === JSON.stringify(after), [before, after]);
      });
    },
  },

  'SDC-03-14': {
    run: async (s, ctx) => {
      await B.governed(ctx, async () => {
        const made = await submitted(ctx, '0314');
        const { va } = made;
        const tt1 = await ctx.page('tt1');
        const doc = await B.uploadDocument(ctx, va.id, 'QĐ 09/QĐ-TĐC', 'cb1');
        await B.goLegal(ctx, tt1, va.id);
        const offered = (await B.optionsOf(tt1, ACTION_LABEL)).map((o) => o.value);
        let words = '';
        let second = null;
        if (offered.includes('SUSPEND_INITIAL')) {
          await B.chooseAction(tt1, 'SUSPEND_INITIAL');
          await B.fillDecision(tt1, { number: '09/QĐ-TĐC', date: '2026-12-09', doc });
          await B.fillRegisterGroup(ctx, tt1, SUSPEND_GROUP);
          const save = B.button(tt1, 'Lưu dự thảo quyết định');
          if (await save.isEnabled()) {
            second = await B.saveDraft(ctx, tt1, va.id);
            if (second) await B.submitDraft(ctx, tt1, second, 'qt');
          }
          words = `${(await B.alerts(tt1)).join(' | ')} || ${/Chưa đủ điều kiện[^|]{0,200}/.exec(await pageWords(tt1))?.[0] ?? ''}`;
        }
        const requests = await B.requestsOf(ctx, va.id);
        const pending = requests.filter((r) => r.status === 'SUBMITTED');
        s.check('the second submission is refused with words that say an action is already waiting for approval', /chờ duyệt|chờ thẩm định|đang chờ/i.test(words), words || offered);
        s.check('the list of actions holds one suspension waiting for approval only', pending.length === 1 && pending[0].id === made.requestId, requests.map((r) => [r.actionCode, r.status]));
        s.check('the register holds no entry', (await B.entriesOfCaseId(ctx, va.id)).length === 0);
      });
    },
  },

  'SDC-03-15': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      await ensureBaseRule(ctx);
      await B.governed(ctx, async () => {
        const va = await governedDt(ctx, '0315');
        const cb1 = await ctx.page('cb1');
        const requestId = await B.draftAndSubmit(ctx, cb1, va.id, 'DISCONTINUE_INITIAL', { number: '03/QĐ-ĐC', date: '2026-12-08', legalBasis: 'khoản 1 Điều 230 BLTTHS' }, (page) =>
          B.fillRegisterGroup(ctx, page, { severity: 'IT_NGHIEM_TRONG', occurredOn: '2022-10-10', team: 'Tổ công tác Số 1', officer: 'Nguyễn Văn Bình' }),
        );
        const request = (await B.requestsOf(ctx, va.id)).find((r) => r.id === requestId);
        s.check('cb1 submits the discontinuation', request?.status === 'SUBMITTED', [request, await B.alerts(cb1)]);
        s.check('before the execution the discontinuation register holds nothing of the case', (await entryOf(ctx, va.id, 'DISCONTINUATION')).length === 0);
        const tt1 = await ctx.page('tt1');
        await B.reviewRequest(ctx, tt1, va.id, requestId, true);
        await B.openDraft(ctx, tt1, requestId);
        const ran = await B.executeRequest(ctx, tt1);
        s.check('tt1 approves and executes it', ran && (await B.caseStatusOf(ctx, va.id)) === 'DINH_CHI', await B.alerts(tt1));
        const entries = await entryOf(ctx, va.id, 'DISCONTINUATION');
        s.check('exactly one entry "Đang hiệu lực" in the discontinuation register, code DC-2026-…', entries.length === 1 && entries[0].status === 'ACTIVE' && /^DC-2026-\d{5}$/.test(entries[0].code), entries.map((e) => [e.code, e.status]));
        s.check('no entry in the suspension register', (await entryOf(ctx, va.id, 'SUSPENSION')).length === 0);
        s.adapter('the register has no filter for the code of the source record: the counts were read by SQL');
        const [entry] = entries;
        const rows = await listed(ctx, cb1, entry.code, 'dc');
        const row = rows.find((r) => r.cells['Mã'] === entry.code);
        const text = JSON.stringify(row?.cells ?? {});
        s.check('the list says "Còn thời hiệu tới 10/10/2027"', /Còn thời hiệu tới 10\/10\/2027/.test(text), text);
        const colours = await cb1.evaluate((id) => {
          const tr = document.querySelector(`[data-testid="btn-view-${id}"]`)?.closest('tr');
          const cell = tr && [...tr.querySelectorAll('td')].find((td) => /Còn thời hiệu tới/.test(td.innerText));
          return cell ? [cell, ...cell.querySelectorAll('*')].map((e) => e.getAttribute('class') ?? '').join(' ') : null;
        }, entry.id);
        s.check('with no colour', colours !== null && !/(bg|text)-(red|amber|orange|yellow)-/.test(colours), colours);
        const cells = await viewEntry(ctx, cb1, entry.id, 'dc');
        s.check('"Trạng thái trước: Đang điều tra"', /Trạng thái trước: Đang điều tra/.test(cells['stay-record-history'] ?? ''), cells['stay-record-history']);
        const source = await listedUnder(ctx, cb1, entry.code, 'FROM_CASE', 'dc');
        s.check('its source is "Từ Vụ án" (the Nguồn filter)', source.kept === 1 && source.other === 0, source);
        const own = await B.caseCells(ctx, cb1, va.id, ['soQDDinhChiVuAn', 'ngayDinhChiVuAn']);
        const stored = await caseRow(ctx, va.id);
        s.check('the case holds the number "03/QĐ-ĐC" of 08/12/2026', stored.endNumber === '03/QĐ-ĐC' && stored.endDay === '2026-12-08', stored);
        s.check('and its form reads them', own.soQDDinhChiVuAn === '03/QĐ-ĐC' && /2026-12-08|08\/12\/2026/.test(own.ngayDinhChiVuAn ?? ''), own);
      });
    },
  },

  'SDC-03-16': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const a = await B.newCase(ctx, '0316A', { status: 'DANG_DIEU_TRA' });
      const b = await B.newCase(ctx, '0316B', { status: 'DANG_DIEU_TRA' });
      const page = await ctx.page('cb1');
      const first = await stayDialog(ctx, page, a.id, 'btn-case-suspend', { number: '21/QĐ-TĐC', date: '2026-12-09', suspension: true });
      s.check('saving the suspension says the register code', /TDC-2026-\d{5}/.test(first), first);
      s.check('VA-A is "Tạm đình chỉ" at once, with no approval', (await B.caseStatusOf(ctx, a.id)) === 'TAM_DINH_CHI' && (await B.requestsOf(ctx, a.id)).length === 0, await B.caseStatusOf(ctx, a.id));
      const second = await stayDialog(ctx, page, b.id, 'btn-case-discontinue', { number: '05/QĐ-ĐC', date: '2026-12-09' });
      s.check('saving the discontinuation says the register code', /DC-2026-\d{5}/.test(second), second);
      s.check('VA-B is "Đình chỉ" at once', (await B.caseStatusOf(ctx, b.id)) === 'DINH_CHI', await B.caseStatusOf(ctx, b.id));
      const tdc = await entryOf(ctx, a.id, 'SUSPENSION');
      const dc = await entryOf(ctx, b.id, 'DISCONTINUATION');
      s.adapter('the register has no filter for the code of the source record: each entry was found by its own code');
      const rowsA = tdc.length === 1 ? await listed(ctx, page, tdc[0].code, 'tdc') : [];
      const rowsB = dc.length === 1 ? await listed(ctx, page, dc[0].code, 'dc') : [];
      s.check('one entry in force in each register', rowsA.length === 1 && /Đang hiệu lực/.test(JSON.stringify(rowsA[0].cells)) && rowsB.length === 1 && /Đang hiệu lực/.test(JSON.stringify(rowsB[0].cells)), [rowsA, rowsB]);
      for (const [entry, reg] of [[tdc[0], 'tdc'], [dc[0], 'dc']]) {
        const cells = await viewEntry(ctx, page, entry.id, reg);
        s.check(`${entry.code}: "Trạng thái trước: Đang điều tra"`, /Trạng thái trước: Đang điều tra/.test(cells['stay-record-history'] ?? ''), cells['stay-record-history']);
      }

      await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1, "investigationPhase" = NULL WHERE "id" = $1`, [a.id]);
      await viewEntry(ctx, page, tdc[0].id);
      const kept = await entryOf(ctx, a.id, 'SUSPENSION');
      s.check('after VA-A is taken over, the entry is kept as it was', kept.length === 1 && kept[0].status === 'ACTIVE' && kept[0].code === tdc[0].code);
      // Step 5: "Phục hồi" opens the dialog, and what it confirms goes the way of the case now: a legal action to approve
      // (AC-35: what is typed in the dialog fills the action), not a change saved at once.
      await ensureBaseRule(ctx);
      await B.governed(ctx, async () => {
        await viewEntry(ctx, page, tdc[0].id);
        await R.openRestore(ctx, page);
        await R.fillRestore(ctx, page, { number: '22/QĐ-PH', date: '2026-12-10', basis: 'đã bắt được đối tượng', result: true });
        await R.confirmRestore(page);
        const done = ui.tid(page, 'restore-done-case');
        await ui.shows(done, 15000);
        const link = ui.tid(page, 'restore-record-link');
        const target = (await link.count()) ? await link.getAttribute('href') : null;
        const requests = await B.requestsOf(ctx, a.id);
        s.check('"Phục hồi" now drafts the legal action of the case and leads to it', requests.some((r) => r.actionCode === 'RESTORE_SUSPENDED') && !!target?.includes(`/cases/${a.id}/governance`), [target, requests, await B.alerts(page)]);
        s.check('nothing is restored before the approval: the case stays "Tạm đình chỉ"', (await B.caseStatusOf(ctx, a.id)) === 'TAM_DINH_CHI', await B.caseStatusOf(ctx, a.id));
      });
      s.check('the entry is still in force', (await entryOf(ctx, a.id, 'SUSPENSION'))[0].status === 'ACTIVE');
    },
  },

  'SDC-03-19': {
    run: async (s, ctx) => {
      await B.governed(ctx, async () => {
        // Its own case, executed here: the report is read just before and just after, with nothing suspended in between.
        const made = await executedSuspension(ctx, { tag: '0319', to: '2026-12-29' });
        const { va } = made;
        // The pages of an earlier scenario are closed with it.
        const cb1 = await ctx.page('cb1');
        const [entry] = await entryOf(ctx, va.id);
        const form = await B.caseCells(ctx, cb1, va.id, ['soQuyetDinhTamDinhChi', 'ngayTamDinhChi', 'lyDoTamDinhChiVuAn', 'soLanTamDinhChi', 'ngayHetThoiHieu']);
        const cells = await viewEntry(ctx, cb1, entry.id);
        s.check('the case form reads "08/QĐ-TĐC" of 09/12/2026', form.soQuyetDinhTamDinhChi === '08/QĐ-TĐC' && /2026-12-09|09\/12\/2026/.test(form.ngayTamDinhChi ?? ''), form);
        s.check('its reason is the one chosen', /giám định|Chưa|chưa/.test(form.lyDoTamDinhChiVuAn ?? ''), form.lyDoTamDinhChiVuAn);
        s.check('its limitation day is 05/05/2030', /2030-05-05|05\/05\/2030/.test(form.ngayHetThoiHieu ?? ''), form.ngayHetThoiHieu);
        const stored = await caseRow(ctx, va.id);
        s.check('the stored count of suspensions is 1', Number(stored.times) === 1, stored);
        if (form.soLanTamDinhChi === undefined) {
          s.note('no tab of the case form says how many times the case was suspended; only the register entry says "Lần thứ N"');
          s.suspect('the tab "Vụ án TĐC" reads "số lần TĐC = 1"', 'no case form of the product, new or legacy, has that cell and no AC asks for one; AC-30 is about the stored column, checked above');
        } else s.check('the form reads 1 suspension', form.soLanTamDinhChi === '1', form.soLanTamDinhChi);
        s.check('the values are those of the register entry', cells['stay-decisionNumber'] === '08/QĐ-TĐC' && cells['stay-decisionDate'] === '2026-12-09' && cells['limitation-date'] === '05/05/2030', [cells['stay-decisionNumber'], cells['stay-decisionDate'], cells['limitation-date']]);
        const after = await B.reportSuspensions(ctx, cb1, 'Vụ án TĐC');
        s.check('the report TĐC (cases) counts one more decision of suspension in the period', made.reportBefore.count !== null && after.count === made.reportBefore.count + 1, [made.reportBefore, after]);
        s.suspect('the report TĐC lists VA-DT-1 with the same figures', 'the screen /reports/tdac is a table of counts per category; it lists no record, so there is no row of one case to read');
      });
    },
  },

  'SDC-03-23': {
    last: true,
    run: async (s, ctx) => {
      const { ui } = ctx;
      await H.releaseNow(ctx);
      await B.governed(ctx, async () => {
        const va = await B.newCase(ctx, '0323', { status: 'DANG_DIEU_TRA' });
        const cb1 = await ctx.page('cb1');
        // The suspended case with its entry in force, as R-VA-2BC: made through the dialog, then taken over.
        await withFlagOff(ctx, () => stayDialog(ctx, cb1, va.id, 'btn-case-suspend', { number: '88/QĐ-TĐC', date: '2026-12-09', suspension: true }));
        await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1, "investigationPhase" = NULL, "ngayHetThoiHieu" = '2030-05-05' WHERE "id" = $1`, [va.id]);
        const [entry] = await entryOf(ctx, va.id);
        await ctx.pg.query(`UPDATE "stay_entries" SET "limitationEndsOn" = '2030-05-05', "limitationMode" = 'MANUAL', "limitationAdjustReason" = 'UAT' WHERE "id" = $1`, [entry.id]);
        const requestId = await B.draftAndSubmit(ctx, cb1, va.id, 'DISCONTINUE_SUSPENDED', { number: '06/QĐ-ĐC', date: '2026-12-10', legalBasis: 'hành vi không cấu thành tội phạm' }, async (page) => {
          await ui.pick(page, 'discontinue-ground', 'HANH_VI_KHONG_CAU_THANH_TOI_PHAM');
          if (await ui.tid(page, 'register-team-trigger').count()) await B.fillRegisterGroup(ctx, page, { team: 'Tổ công tác Số 1', officer: 'Nguyễn Văn Bình' });
        });
        const request = (await B.requestsOf(ctx, va.id)).find((r) => r.id === requestId);
        s.check('cb1 has submitted the discontinuation of the suspended case', request?.status === 'SUBMITTED', [request, await B.alerts(cb1)]);
        const waiting = await viewEntry(ctx, cb1, entry.id);
        const note = await ui.textOf(ui.tid(cb1, 'pending-action'));
        s.check('while it waits, the entry stays "Đang hiệu lực" with "Đang chờ duyệt: <the action>"', /Đang hiệu lực/.test(waiting['stay-record-history']) && /Đang chờ duyệt: .*[Đđ]ình chỉ/.test(note), [waiting['stay-record-history'], note]);
        s.check('and the discontinuation register has nothing of the case yet', (await entryOf(ctx, va.id, 'DISCONTINUATION')).length === 0);

        const tt1 = await ctx.page('tt1');
        await B.goLegal(ctx, tt1, va.id);
        await B.openDraft(ctx, tt1, requestId);
        s.check('tt1 cannot execute before approving', await B.button(tt1, 'Thực hiện quyết định đã phê duyệt').isDisabled());
        await B.reviewRequest(ctx, tt1, va.id, requestId, true);
        await B.openDraft(ctx, tt1, requestId);
        const ran = await B.executeRequest(ctx, tt1);
        s.check('tt1 approves and executes it', ran && (await B.caseStatusOf(ctx, va.id)) === 'DINH_CHI', await B.alerts(tt1));

        const old = await viewEntry(ctx, cb1, entry.id);
        s.check('the suspension entry is "Chuyển đình chỉ"', /Chuyển đình chỉ/.test(old['stay-record-history']), old['stay-record-history']);
        const dc = await entryOf(ctx, va.id, 'DISCONTINUATION');
        s.check('one entry in force in the discontinuation register, decision "06/QĐ-ĐC"', dc.length === 1 && dc[0].status === 'ACTIVE' && dc[0].decisionNumber === '06/QĐ-ĐC', dc.map((e) => [e.code, e.status, e.decisionNumber]));
        const forward = ui.tid(cb1, 'stay-link-continued');
        s.check('the old entry links to the new one', (await forward.count()) === 1 && (await ui.textOf(forward)).includes(dc[0]?.code), await ui.textOf(forward));
        await forward.click();
        await ui.shows(ui.tid(cb1, 'stay-link-previous'));
        await cb1.settle();
        const back = ui.tid(cb1, 'stay-link-previous');
        s.check('the new entry says "Sinh từ bản ghi" with the code of the old one', cb1.url().endsWith(dc[0].id) && (await ui.textOf(back)) === `Sinh từ bản ghi ${entry.code}`, [cb1.url(), await ui.textOf(back)]);
        await back.click();
        await ui.shows(ui.tid(cb1, 'stay-link-continued'));
        s.check('and the link leads back to the old entry', cb1.url().endsWith(entry.id), cb1.url());
        const stored = await caseRow(ctx, va.id);
        const own = await B.caseCells(ctx, cb1, va.id, ['soQDDinhChiVuAn', 'ngayDinhChiVuAn']);
        s.check('the case is "Đình chỉ" with "06/QĐ-ĐC" of 10/12/2026', stored.status === 'DINH_CHI' && stored.endNumber === '06/QĐ-ĐC' && stored.endDay === '2026-12-10' && own.soQDDinhChiVuAn === '06/QĐ-ĐC', [stored, own]);
      });
    },
  },

  'SDC-03-24': {
    run: async (s, ctx) => {
      const va = await B.newCase(ctx, '0324', { status: 'DANG_DIEU_TRA', severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05' });
      const res = await ctx.call('cb1', 'PUT', `/cases/${va.id}`, { status: 'TAM_DINH_CHI', ngayTamDinhChi: '2026-12-09', lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH'] });
      s.check('the direct edit succeeds and the case is "Tạm đình chỉ"', ok2xx(res) && (await B.caseStatusOf(ctx, va.id)) === 'TAM_DINH_CHI', said(res));
      const entries = await entryOf(ctx, va.id);
      s.check('exactly one entry in force, previous status "Đang điều tra", flagged as missing information', entries.length === 1 && entries[0].status === 'ACTIVE' && entries[0].previousStatus === 'DANG_DIEU_TRA' && entries[0].missingInfo === true, entries.map((e) => [e.status, e.previousStatus, e.missingInfo]));
      const page = await ctx.page('cb1');
      s.adapter('the register has no filter for the code of the source record: the entry was found by its own code');
      const rows = entries.length === 1 ? await listed(ctx, page, entries[0].code) : [];
      s.check('the register on screen lists it "Đang hiệu lực"', rows.length === 1 && /Đang hiệu lực/.test(JSON.stringify(rows[0].cells)), rows);
      const card = await viewEntry(ctx, page, entries[0].id);
      const words = await pageWords(page);
      s.check('the entry says "Trạng thái trước: Đang điều tra"', /Trạng thái trước: Đang điều tra/.test(card['stay-record-history'] ?? ''), card['stay-record-history']);
      // The flag "Thiếu thông tin" is read where the register shows it: its filter.
      const flagged = async (value) => {
        await listed(ctx, page, entries[0].code);
        await B.openFilters(ctx, page);
        await ctx.ui.pick(page, 'filter-thieu-tt', value);
        await B.applyFilters(ctx, page);
        return (await ctx.ui.table(page)).rows.filter((r) => r.cells['Mã'] === entries[0].code).length;
      };
      const marked = entries.length === 1 ? [await flagged('true'), await flagged('false')] : [];
      s.check('the register keeps it under "Thiếu thông tin: Có" and not under "Không"', marked[0] === 1 && marked[1] === 0, marked);
      if (!/Thiếu thông tin/.test(words)) s.note('the page of the entry does not say it is missing information: only the filter of the list shows the flag');
      s.check('the number of suspensions of the case is 1', Number((await caseRow(ctx, va.id)).times) === 1, await caseRow(ctx, va.id));
      s.check('entry says "Lần thứ 1"', /Lần thứ 1\b/.test(card['stay-record-history'] ?? ''), card['stay-record-history']);
    },
  },

  'SDC-03-25': {
    run: async (s, ctx) => {
      const va = await B.newCase(ctx, '0325', { status: 'DANG_DIEU_TRA', severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05' });
      const put = (body) => ctx.call('cb1', 'PUT', `/cases/${va.id}`, body);
      const first = await put({ status: 'TAM_DINH_CHI', ngayTamDinhChi: '2026-12-09', lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH'] });
      s.check('precondition: the case is suspended with one entry in force', ok2xx(first) && (await entryOf(ctx, va.id)).filter((e) => e.status === 'ACTIVE').length === 1, said(first));
      const asWritten = { status: 'DANG_DIEU_TRA', soQuyetDinhPhucHoi: '04/QĐ-PH', ngayPhucHoi: '2026-12-10' };
      const bare = await put(asWritten);
      s.suspect('the body of the scenario (status, number, day) restores the case', 'BR-05 / AC-37 require the basis of the restoration; the body holds none, only the old incident route may leave it empty (BR-31). The steps were run again with the basis added');
      s.check('the body as written is refused and the answer names the basis', refused(bare) && /basis|canCu|căn cứ/i.test(JSON.stringify(bare.body?.error ?? bare.body)), said(bare));
      const back = await put({ ...asWritten, canCuPhucHoiVuAn: 'đã bắt được đối tượng' });
      s.check('with the basis the case goes back to "Đang điều tra"', ok2xx(back) && (await B.caseStatusOf(ctx, va.id)) === 'DANG_DIEU_TRA', said(back));
      const [entry] = await entryOf(ctx, va.id);
      const page = await ctx.page('cb1');
      s.adapter('the register has no filter for the code of the source record: the entries were found by their own codes');
      const rows = await listed(ctx, page, entry.code);
      s.check('its entry is "Đã phục hồi" on screen', rows.length === 1 && /Đã phục hồi/.test(JSON.stringify(rows[0].cells)), rows);
      s.check('no entry of the case is left in force', (await entryOf(ctx, va.id)).every((e) => e.status !== 'ACTIVE'));
      const end = await put({ status: 'DINH_CHI', ngayDinhChiVuAn: '2026-12-10', soQDDinhChiVuAn: '05/QĐ-ĐC' });
      s.check('the edit to "Đình chỉ" succeeds', ok2xx(end), said(end));
      const dc = await entryOf(ctx, va.id, 'DISCONTINUATION');
      const dcRows = dc.length === 1 ? await listed(ctx, page, dc[0].code, 'dc') : [];
      s.check('the discontinuation register has exactly one entry "Đang hiệu lực" of the case', dc.length === 1 && dcRows.length === 1 && /Đang hiệu lực/.test(JSON.stringify(dcRows[0].cells)), [dc.map((e) => [e.code, e.status]), dcRows]);
    },
  },

  'SDC-03-26': {
    run: async (s, ctx) => {
      const va = await B.governedCase(ctx, '0326DT', {});
      const held = await B.newCase(ctx, '0326TC', { status: 'DANG_DIEU_TRA' });
      const cb1 = await ctx.page('cb1');
      await stayDialog(ctx, cb1, held.id, 'btn-case-suspend', { number: '87/QĐ-TĐC', date: '2026-12-09', suspension: true });
      await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1, "investigationPhase" = NULL WHERE "id" = $1`, [held.id]);
      const histories = () => ctx.q.count(`SELECT count(*) n FROM "case_status_history" WHERE "caseId" = ANY($1)`, [[va.id, held.id]]);
      const entries = async () => (await ctx.q.many(`SELECT "caseId", "status"::text AS status, "register"::text AS register FROM "stay_entries" WHERE "caseId" = ANY($1) ORDER BY "createdAt"`, [[va.id, held.id]]));
      const before = { history: await histories(), entries: JSON.stringify(await entries()) };
      const bodies = [
        ['the investigated case to "Tạm đình chỉ"', va.id, { status: 'TAM_DINH_CHI', ngayTamDinhChi: '2026-12-09', lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH'] }],
        ['the investigated case to "Đình chỉ"', va.id, { status: 'DINH_CHI', ngayDinhChiVuAn: '2026-12-10', soQDDinhChiVuAn: '05/QĐ-ĐC' }],
        ['the suspended case to "Đang điều tra"', held.id, { status: 'DANG_DIEU_TRA', soQuyetDinhPhucHoi: '04/QĐ-PH', ngayPhucHoi: '2026-12-10', canCuPhucHoiVuAn: 'đã bắt được đối tượng' }],
      ];
      const round = async (state) => {
        const answers = [];
        for (const [what, id, body] of bodies) {
          const r = await ctx.call('cb1', 'PUT', `/cases/${id}`, body);
          const code = r.body?.error?.code ?? r.body?.code ?? null;
          answers.push([r.status, code]);
          s.check(`${state}, ${what}: refused (no server error), with a code and words naming the legal action`, refused(r) && !!code && /hành động pháp lý|governed legal action/i.test(JSON.stringify(r.body)), said(r));
        }
        return answers;
      };
      const flag = (await ctx.q.one(`SELECT "enabled" FROM "feature_flags" WHERE "key" = 'CASE_GOVERNANCE_V1'`))?.enabled ?? false;
      const set = async (value) => {
        await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = $1 WHERE "key" = 'CASE_GOVERNANCE_V1'`, [value]);
        await ctx.ui.L.sleep(1300);
      };
      const first = await round(`switch ${flag ? 'on' : 'off'}`);
      await set(!flag);
      const second = await round(`switch ${!flag ? 'on' : 'off'}`);
      await set(flag);
      s.adapter('the governance switch was turned by SQL, not by a call of qt');
      s.check('the same answers in both switch states', JSON.stringify(first) === JSON.stringify(second), [first, second]);
      s.check('both cases keep their status', (await B.caseStatusOf(ctx, va.id)) === 'DANG_DIEU_TRA' && (await B.caseStatusOf(ctx, held.id)) === 'TAM_DINH_CHI');
      s.check('the registers are as before: nothing of the first, the second still in force', JSON.stringify(await entries()) === before.entries, [before.entries, await entries()]);
      s.check('no new line of status history', (await histories()) === before.history, [before.history, await histories()]);
    },
  },

  'SDC-03-27': {
    last: true,
    run: async (s, ctx) => {
      const { ui } = ctx;
      await H.releaseNow(ctx);
      const cb1 = await ctx.page('cb1');
      const held = await B.newCase(ctx, '0327TC', { status: 'DANG_DIEU_TRA' });
      await stayDialog(ctx, cb1, held.id, 'btn-case-suspend', { number: '86/QĐ-TĐC', date: '2026-12-09', suspension: true });
      await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1, "investigationPhase" = NULL WHERE "id" = $1`, [held.id]);
      const [entry] = await entryOf(ctx, held.id);
      const investigated = await B.governedCase(ctx, '0327DT', {});
      const ended = await B.governedCase(ctx, '0327DC', { status: 'DINH_CHI' });
      await B.governed(ctx, async () => {
        const doc = await B.uploadDocument(ctx, held.id, 'QĐ 12/QĐ-ĐC');
        await B.goLegal(ctx, cb1, held.id);
        await B.chooseAction(cb1, 'DISCONTINUE_SUSPENDED');
        const good = { number: '12/QĐ-ĐC', date: '2026-12-10', legalBasis: 'hành vi không cấu thành tội phạm' };
        await B.fillDecision(cb1, { ...good, doc });
        await ui.pick(cb1, 'discontinue-ground', 'HANH_VI_KHONG_CAU_THANH_TOI_PHAM');
        const kept = () => Promise.all(['Số quyết định', 'Ngày quyết định', 'Cơ quan ban hành', 'Người ký'].map((l) => B.byLabel(cb1, l).inputValue()));
        const attempt = async (name, label, value, restore) => {
          await B.byLabel(cb1, label).fill(value);
          const before = await kept();
          const made = await B.saveDraft(ctx, cb1, held.id);
          const message = await B.byLabel(cb1, label).evaluate((el) => el.validationMessage);
          s.check(`${name}: nothing can be submitted, the cell itself says it is missing`, made === null && !!message, [made, message, await B.alerts(cb1)]);
          s.check(`${name}: the other cells keep their values`, JSON.stringify(before) === JSON.stringify(await kept()), [before, await kept()]);
          await B.byLabel(cb1, label).fill(restore);
        };
        await attempt('round 1, no decision number', 'Số quyết định', '', good.number);
        await attempt('round 2, no decision day', 'Ngày quyết định', '', good.date);
        await attempt('round 3, no basis', 'Căn cứ pháp lý', '', good.legalBasis);
        s.adapter('the empty required cells are refused by the browser bubble of the native form, in the language of the browser, not by a text of the product');

        const options = await ui.tid(cb1, 'discontinue-ground-trigger').click().then(async () => {
          await cb1.settle(200);
          const all = await cb1.locator('[data-testid^="discontinue-ground-option-"]').evaluateAll((els) => els.map((e) => [e.getAttribute('data-testid').slice('discontinue-ground-option-'.length), e.innerText.trim()]));
          await cb1.keyboard.press('Escape');
          return all;
        });
        const expiry = options.find(([, label]) => /thời hiệu/i.test(label));
        if (!expiry) s.note('round 4 not run: the catalogue of grounds has no "hết thời hiệu" item');
        else {
          await ui.pick(cb1, 'discontinue-ground', expiry[0]);
          const made = await B.saveDraft(ctx, cb1, held.id);
          if (made) await B.submitDraft(ctx, cb1, made);
          const words = (await B.alerts(cb1)).join(' | ');
          const status = made ? (await B.requestsOf(ctx, held.id)).find((r) => r.id === made)?.status : null;
          s.check('round 4, the ground of expiry: not submitted, the words say only a ground other than expiry is taken', status !== 'SUBMITTED' && /thời hiệu/i.test(words), [status, words]);
          if (made) await ctx.pg.query(`DELETE FROM "case_action_requests" WHERE "id" = $1`, [made]);
          await B.goLegal(ctx, cb1, held.id);
          await B.chooseAction(cb1, 'DISCONTINUE_SUSPENDED');
          await B.fillDecision(cb1, { ...good, doc });
          await ui.pick(cb1, 'discontinue-ground', 'HANH_VI_KHONG_CAU_THANH_TOI_PHAM');
        }
        const requestId = await B.saveDraft(ctx, cb1, held.id);
        const action = await chosenLabel(cb1);
        if (requestId) await B.submitDraft(ctx, cb1, requestId);
        const request = (await B.requestsOf(ctx, held.id)).find((r) => r.id === requestId);
        s.check('round 5: submitted, waiting for approval', request?.status === 'SUBMITTED', [request, await B.alerts(cb1)]);
        const cells = await viewEntry(ctx, cb1, entry.id);
        const note = await ui.textOf(ui.tid(cb1, 'pending-action'));
        s.check('the entry stays "Đang hiệu lực" with "Đang chờ duyệt: <the action>", the case "Tạm đình chỉ"', /Đang hiệu lực/.test(cells['stay-record-history']) && note.includes(`Đang chờ duyệt: ${action}`) && (await B.caseStatusOf(ctx, held.id)) === 'TAM_DINH_CHI', [cells['stay-record-history'], note]);

        for (const [who, va] of [['the investigated case', investigated], ['the discontinued case', ended]]) {
          await B.goLegal(ctx, cb1, va.id);
          const offered = (await B.optionsOf(cb1, ACTION_LABEL)).map((o) => o.value);
          s.check(`${who} does not offer the action`, !offered.includes('DISCONTINUE_SUSPENDED') && (await B.button(cb1, action).count()) === 0, offered);
          const c = await ctx.q.one(`SELECT "updatedAt" FROM "cases" WHERE "id" = $1`, [va.id]);
          const source = await B.uploadDocument(ctx, va.id, 'QĐ 12/QĐ-ĐC');
          const decision = { type: 'DECISION', number: good.number, date: good.date, effectiveDate: good.date, issuer: 'Cơ quan CSĐT (UAT)', signatory: 'Thủ trưởng (UAT)', legalBasis: good.legalBasis, sourceDocumentId: source };
          const direct = await ctx.call('cb1', 'POST', `/cases/${va.id}/actions`, { requestKey: `b2-0327-${B.uniq()}`, expectedUpdatedAt: B.iso(c.updatedAt), actionCode: 'DISCONTINUE_SUSPENDED', ruleVersionId: ctx.release.versionId, payload: { decision, register: { reasonCodes: ['HANH_VI_KHONG_CAU_THANH_TOI_PHAM'] } } });
          // Step 4 is "create and file": a draft may be written for any case, the refusal is due when it is filed.
          let answer = direct;
          const draftId = direct.body?.data?.id;
          if (draftId) {
            const now = await ctx.q.one(`SELECT c."updatedAt" AS record, r."updatedAt" AS request, r."revision" FROM "cases" c, "case_action_requests" r WHERE c."id" = $1 AND r."id" = $2`, [va.id, draftId]);
            answer = await ctx.call('cb1', 'POST', `/cases/${va.id}/actions/${draftId}/submit`, { requestKey: `b2-0327s-${B.uniq()}`, expectedUpdatedAt: B.iso(now.record), expectedAggregateUpdatedAt: B.iso(now.request), expectedRevision: now.revision, reviewerId: ctx.ui.L.userId('tt1') });
          }
          s.check(`${who}: the direct call is refused and says the case is not "Tạm đình chỉ"`, refused(answer) && answer.body?.error?.code === 'STAY_DISCONTINUE_CASE_NOT_SUSPENDED', said(answer));
          s.check(`${who} has no action waiting`, (await B.requestsOf(ctx, va.id)).every((r) => r.status !== 'SUBMITTED'), await B.requestsOf(ctx, va.id));
        }
        const tt1 = await ctx.page('tt1');
        await B.goLegal(ctx, tt1, held.id);
        await B.openDraft(ctx, tt1, requestId);
        s.check('tt1 sees it waiting and cannot execute it before approving', await B.button(tt1, 'Thực hiện quyết định đã phê duyệt').isDisabled());
      });
    },
  },

  'SDC-03-28': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      await H.ruleTools.resetRelease(ctx);
      await ensureBaseRule(ctx);
      const cb1 = await ctx.page('cb1');
      const held = await B.newCase(ctx, '0328TC', { status: 'DANG_DIEU_TRA' });
      await stayDialog(ctx, cb1, held.id, 'btn-case-suspend', { number: '85/QĐ-TĐC', date: '2026-12-09', suspension: true });
      const ended = await B.newCase(ctx, '0328DC', { status: 'DANG_DIEU_TRA' });
      await stayDialog(ctx, cb1, ended.id, 'btn-case-discontinue', { number: '84/QĐ-ĐC', date: '2026-12-09' });
      for (const va of [held, ended]) await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1, "investigationPhase" = NULL WHERE "id" = $1`, [va.id]);
      const [dcEntry] = await entryOf(ctx, ended.id, 'DISCONTINUATION');
      await B.governed(ctx, async () => {
        const unpublished = async (caseId) => {
          await B.goLegal(ctx, cb1, caseId);
          const sentence = cb1.getByText(RELEASE_SENTENCE);
          const buttons = cb1.locator('button:disabled').filter({ hasText: /chỉ|[Pp]hục hồi/ });
          return { sentence: await sentence.count(), disabled: (await buttons.allInnerTexts()).map(ui.clean) };
        };
        const before = { held: await unpublished(held.id), ended: await unpublished(ended.id) };
        s.check('before the release, VA-2BC shows its discontinuation action disabled with the sentence', before.held.sentence === 1 && before.held.disabled.some((t) => /[Đđ]ình chỉ/.test(t)), before.held);
        s.check('before the release, the case of R-DC-1 shows its restoration action disabled with the sentence', before.ended.sentence === 1 && before.ended.disabled.some((t) => /[Pp]hục hồi/.test(t)), before.ended);
        await viewEntry(ctx, cb1, dcEntry.id, 'dc');
        const restore = ui.tid(cb1, 'stay-restore');
        const state = (await restore.count()) ? { disabled: await restore.isDisabled(), text: await ui.textOf(restore) } : null;
        const words = await pageWords(cb1);
        s.check('before the release, "Phục hồi" on the entry R-DC-1 is shown disabled with the sentence', !!state?.disabled && words.includes(RELEASE_SENTENCE), [state, /Chưa dùng được[^.]*/.exec(words)?.[0] ?? null]);

        // qt and qt2 publish the replacement version (the release of the runner), with the direct calls before and after.
        const memo = await H.releaseNow(ctx);
        s.adapter('the replacement rule version was drafted, reviewed and published through the product API, not through the configuration screen');
        for (const c of memo.checks) s.check(c.name, c.ok, c.detail);

        const after = { held: await unpublished(held.id), ended: await unpublished(ended.id) };
        s.check('after the release the sentence "Chưa dùng được" is gone from both cases', after.held.sentence === 0 && after.ended.sentence === 0, after);
        const draft = async (va, code, decision, extra) => {
          const id = await B.draftAndSubmit(ctx, cb1, va.id, code, decision, extra);
          return { id, row: (await B.requestsOf(ctx, va.id)).find((r) => r.id === id), alerts: await B.alerts(cb1) };
        };
        const stop = await draft(held, 'DISCONTINUE_SUSPENDED', { number: '13/QĐ-ĐC', date: '2026-12-10', legalBasis: 'hành vi không cấu thành tội phạm' }, async (page) => {
          await ui.pick(page, 'discontinue-ground', 'HANH_VI_KHONG_CAU_THANH_TOI_PHAM');
        });
        s.check('the discontinuation of VA-2BC is submitted and waits', stop.row?.status === 'SUBMITTED', stop);
        const back = await draft(ended, 'RESTORE_DISCONTINUED', { number: '11/QĐ-PH', date: '2026-12-10', legalBasis: 'có căn cứ mới' }, async (page) => {
          await B.byLabel(page, 'Ngày phục hồi thực tế').fill('2026-12-10');
          await B.byLabel(page, 'Chất lượng ngày phục hồi thực tế').selectOption('VERIFIED');
          await B.byLabel(page, 'Mức độ nghiêm trọng').selectOption('IT_NGHIEM_TRONG');
        });
        s.check('the restoration of R-DC-1 is submitted and waits', back.row?.status === 'SUBMITTED', back);
        const [tdcEntry] = await entryOf(ctx, held.id);
        for (const [what, entryId, reg] of [['R-VA-2BC', tdcEntry.id, 'tdc'], ['R-DC-1', dcEntry.id, 'dc']]) {
          await viewEntry(ctx, cb1, entryId, reg);
          const note = await ui.textOf(ui.tid(cb1, 'pending-action'));
          s.check(`${what} shows "Đang chờ duyệt: <the action>"`, /Đang chờ duyệt: \S/.test(note), note);
        }
      });
    },
  },

  'SDC-03-29': {
    run: async (s, ctx) => {
      const t1 = ctx.ui.L.teamId ? ctx.ui.L.teamId('t1') : (await ctx.q.one(`SELECT "id" FROM "teams" WHERE "name" = 'Tổ công tác Số 1'`)).id;
      const count = () => ctx.q.count(`SELECT count(*) n FROM "cases"`);
      const before = await count();
      const body = (over) => ({ name: `Vụ án mẫu 0329 ${B.uniq()}`, caseProvenance: 'DIRECT_DISCOVERY', assignedTeamId: t1, investigatorId: ctx.ui.L.userId('cb1'), receiveDate: '2026-12-10', soQuyetDinhKhoiTo: `KT-${B.uniq()}`, ngayKhoiTo: '2026-12-09', ...over });
      for (const [what, over] of [
        ['with "Tạm đình chỉ"', { status: 'TAM_DINH_CHI', ngayTamDinhChi: '2026-12-10', lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH'] }],
        ['with "Đình chỉ"', { status: 'DINH_CHI', ngayDinhChiVuAn: '2026-12-10', soQDDinhChiVuAn: '05/QĐ-ĐC' }],
      ]) {
        const r = await ctx.call('cb1', 'POST', '/cases', body(over));
        s.check(`POST /cases ${what} is refused with an error code, not a server error`, refused(r) && r.body?.error?.code === 'STAY_CASE_CREATE_STATUS_NOT_ALLOWED', said(r));
      }
      s.check('no case was created', (await count()) === before, [before, await count()]);
      const control = await ctx.call('cb1', 'POST', '/cases', body({}));
      s.check('control: the same body without the status creates a case (so the refusal is about the status)', ok2xx(control), said(control));
    },
  },
};

/** The list narrowed by code and by one source value, then by another: says where the entry came from. */
async function listedUnder(ctx, page, code, source, register = 'tdc') {
  const count = async (value) => {
    await ctx.ui.goList(page, register);
    if (register === 'tdc') await ctx.ui.tid(page, 'tab-CASE').click();
    await ctx.ui.listReady(page);
    await B.registerSearch(ctx, page, code);
    await B.chooseMany(ctx, page, 'filter-nguon', [value]);
    await B.applyFilters(ctx, page);
    return (await ctx.ui.table(page)).rows.filter((r) => r.cells['Mã'] === code).length;
  };
  return { kept: await count(source), other: await count('MANUAL') };
}

/** The case dialogs of a case not taken over are on screen with the governance switch off, as the sample set has it. */
async function withFlagOff(ctx, body) {
  const set = async (value) => {
    await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = $1 WHERE "key" = 'CASE_GOVERNANCE_V1'`, [value]);
    await ctx.ui.L.sleep(1300);
  };
  await set(false);
  try {
    return await body();
  } finally {
    await set(true);
  }
}

/** The seeded fault: the officer the action form picks by name is renamed, so SDC-03-11 must go red. */
const SEEDED_FAULT = {
  break: async (ctx) => ctx.pg.query(`UPDATE "users" SET "firstName" = 'Bính' WHERE "id" = 'uat-u-cb1'`),
  restore: async (ctx) => ctx.pg.query(`UPDATE "users" SET "firstName" = 'Bình' WHERE "id" = 'uat-u-cb1'`),
};

module.exports = { SCENARIOS, NOT_RUNNABLE: {}, SEEDED_FAULT };
