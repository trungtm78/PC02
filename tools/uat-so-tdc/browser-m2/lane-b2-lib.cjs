/**
 * Shared steps of groups 03, 04 and 05 (lane B2). Not a module of scenarios: the runner loads `gNN*.cjs` only.
 *
 * DATA. A scenario that writes works on its own copy of the named record (same attributes, a new code), which stands
 * for "reload the sample data" of `_bo-du-lieu-mau.md` without emptying the run database.
 */
const M = require('../m2-lib.cjs');

const DAY = (offset = 0) => new Date(Date.parse('2026-12-11T09:00:00+07:00') + offset * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
const vn = (iso) => String(iso).split('-').reverse().join('/');
const iso = (d) => new Date(d).toISOString();

let SEQ = 0;
const RUN = Date.now().toString(36).slice(-4).toUpperCase();
const uniq = () => `${RUN}${(++SEQ).toString(36).toUpperCase()}`;

// ── records ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const theftId = async (ctx) => (await ctx.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).id;

/** A copy of a named incident: T1, officer cb1, received 02/02/2026, article 173. Returns { id, code }. */
async function newIncident(ctx, tag, over = {}) {
  const code = `VV-${tag}-${uniq()}`;
  const crimeId = await theftId(ctx);
  const { listedOn, ...rest } = over;
  const id = await M.fixture(ctx.pg, (S) => S.incident(ctx.pg, code, { crimeId, receivedOn: '2026-02-02', ...rest }));
  // The incident list shows the current month by default, by "ngayDeXuat": `listedOn` puts the copy in it.
  if (listedOn) await ctx.pg.query(`UPDATE "incidents" SET "ngayDeXuat" = $2 WHERE "id" = $1`, [id, `${listedOn} 00:00:00`]);
  return { id, code };
}

/** A copy of a named case (status, phase, subjects). Returns { id, code }. */
async function newCase(ctx, tag, over = {}) {
  const code = `VA-${tag}-${uniq()}`;
  const id = await M.fixture(ctx.pg, (S) => S.legalCase(ctx.pg, code, over));
  return { id, code };
}

/** A suspended incident of its own with its entry in force (sample.cjs#linked). Returns { id, code, entry }. */
async function linkedIncident(ctx, tag, entryOpts = {}, record = {}) {
  const code = `VV-${tag}-${uniq()}`;
  const label = `${tag}-${uniq()}`;
  const entryId = await M.fixture(ctx.pg, (S) =>
    S.linked(ctx.pg, label, { previous: 'DANG_XAC_MINH', D: '2030-01-01', ...entryOpts }, { code, history: entryOpts.previous === undefined ? 'DANG_XAC_MINH' : (entryOpts.previous ?? undefined), ...record }),
  );
  const entry = await ctx.q.entryById(entryId);
  const incident = await ctx.q.incident(code);
  return { id: incident.id, code, entry };
}

/** An entry written as it is (not through the product): `over` is sample.cjs#entry's. Returns the row. */
async function newEntry(ctx, tag, over = {}) {
  const label = `${tag}-${uniq()}`;
  // The form asks for the article on every save (AC-13): a fixture that a person edits carries one.
  const withArticle = { crimeId: await theftId(ctx), ...over };
  const id = await M.fixture(ctx.pg, (S) => S.entry(ctx.pg, label, withArticle));
  return ctx.q.entryById(id);
}

const dayOf = async (ctx, table, column, id) => (await ctx.q.one(`SELECT to_char("${column}", 'YYYY-MM-DD') AS d FROM "${table}" WHERE "id" = $1`, [id]))?.d ?? null;
const statusOf = async (ctx, code) => (await ctx.q.incident(code)).status;
const caseStatusOf = async (ctx, id) => (await ctx.q.one(`SELECT "status"::text AS status FROM "cases" WHERE "id" = $1`, [id])).status;
const entriesOfCaseId = (ctx, caseId) =>
  ctx.q.many(`SELECT *, "status"::text AS status, "register"::text AS register, to_char("limitationEndsOn", 'YYYY-MM-DD') AS d FROM "stay_entries" WHERE "caseId" = $1 ORDER BY "createdAt", "code"`, [caseId]);

// ── the same commands the screens send, for PRECONDITIONS only ──────────────────────────────────────────────────────
const REASON = 'CHUA_CO_KET_QUA_GIAM_DINH';
const suspendBody = (over = {}) => ({
  status: 'TAM_DINH_CHI',
  decisionNumber: '145/QĐ-TĐC',
  decisionDate: '2026-12-10',
  lyDoTamDinhChiVuViec: [REASON],
  legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS',
  legalBasisContent: 'chưa xác định được đối tượng',
  ...over,
});
async function suspendByApi(ctx, incidentId, over = {}, who = 'cb1') {
  const res = await ctx.call(who, 'PATCH', `/incidents/${incidentId}/status`, suspendBody(over));
  if (res.status >= 300) throw new Error(`precondition: suspension answered ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`);
  return res.body.stayEntry;
}
async function restoreByApi(ctx, entryId, over = {}, who = 'cb1') {
  const e = await ctx.q.entryById(entryId);
  const res = await ctx.call(who, 'POST', `/stay-register/entries/${entryId}/restore`, {
    expectedUpdatedAt: iso(e.updatedAt),
    restoreDecisionNumber: '02/QĐ-PH',
    restoreDecisionDate: '2026-12-10',
    restoreBasis: 'đã bắt được đối tượng',
    restoreResult: e.recordKind === 'CASE' ? 'DANG_DIEU_TRA_XAC_MINH' : 'DANG_XAC_MINH',
    ...over,
  });
  if (res.status >= 300) throw new Error(`precondition: restore answered ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`);
  return res.body;
}

// ── screens ─────────────────────────────────────────────────────────────────────────────────────────────────────────
async function goIncident(ctx, page, id, edit = false) {
  await page.goto(`${ctx.ui.WEB}/vu-viec/${id}${edit ? '/edit' : ''}`);
  await ctx.ui.shows(ctx.ui.tid(page, 'incident-form-page'), 90000);
  await page.settle();
}

/** The incident list narrowed to one code (the tag box of the list, as a person types it). */
async function goIncidentList(ctx, page, code) {
  await page.goto(`${ctx.ui.WEB}/vu-viec`);
  await page.locator('input[role="combobox"]').first().waitFor({ timeout: 90000 });
  // The list opens on the current month, which may hold nothing: no row is not a failure to open it.
  await page.locator('table tbody tr').first().waitFor({ timeout: 15000 }).catch(() => {});
  await page.settle();
  if (code) {
    const box = page.locator('input[role="combobox"]').first();
    await box.fill(code);
    await page.waitForTimeout(200);
    await box.press('Enter');
    await page.waitForTimeout(300);
    await page.settle();
  }
}

const incidentRow = (page, code) => page.locator('table tbody tr').filter({ hasText: code });

/** Types a code into the search box of the incident list on screen. */
async function registerSearchIncident(page, code) {
  const box = page.locator('input[role="combobox"]').first();
  await box.fill(code);
  await page.waitForTimeout(200);
  await box.press('Enter');
  await page.waitForTimeout(400);
  await page.settle();
}

/** Opens the menu of a row and returns the menu item of `testid`. */
async function rowMenu(ctx, page, id) {
  await ctx.ui.tid(page, `btn-action-menu-${id}`).first().click();
  await page.waitForTimeout(200);
}

/** The date inputs of the app are native `type=date`: filled with the ISO day. */
const fillDate = (locator, day) => locator.fill(day);

/** Fills the cells of the suspension dialog that are given; a cell left out is left as the dialog drew it. */
async function fillSuspend(ctx, page, o = {}) {
  const { ui } = ctx;
  if (o.decisionNumber !== undefined) await ui.tid(page, 'suspend-decision-number').fill(o.decisionNumber);
  if (o.decisionDate !== undefined) await fillDate(ui.tid(page, 'suspend-decision-date'), o.decisionDate);
  if (o.reason !== undefined) await pickFirstReason(ctx, page, 'suspend-reasons');
  if (o.basisClause !== undefined) await ui.tid(page, 'suspend-basis-clause').fill(o.basisClause);
  if (o.basisContent !== undefined) await ui.tid(page, 'suspend-basis-content').fill(o.basisContent);
  if (o.severity !== undefined) await ui.pick(page, 'suspend-severity', o.severity);
  if (o.occurredOn !== undefined) await fillDate(ui.tid(page, 'suspend-occurred-on'), o.occurredOn);
  if (o.fileStatus !== undefined) await ui.pickTyped(page, 'suspend-file-status', '', o.fileStatus);
}

/** Ticks the first reason of a many-choice box and closes it. */
async function pickFirstReason(ctx, page, testId) {
  const { ui } = ctx;
  await ui.tid(page, `${testId}-trigger`).click();
  const option = page.locator(`[data-testid^="${testId}-option-"]`).first();
  await ui.shows(option);
  const label = ui.clean(await option.innerText());
  await option.click();
  await page.keyboard.press('Escape');
  return label;
}

/** The entry's read form: its header lines and every cell of the general part, as text. */
async function entryText(ctx, page) {
  return ctx.ui.textOf(ctx.ui.tid(page, 'stay-form'));
}
const valueOf = async (ctx, page, testId) => {
  const el = ctx.ui.tid(page, testId).first();
  if (!(await el.count())) return null;
  return el.evaluate((node) => ('value' in node && node.tagName !== 'BUTTON' ? node.value : node.innerText.replace(/\s+/g, ' ').trim()));
};
/** A tab of the entry form. */
async function entryTab(page, name) {
  await page.locator(`[data-testid="tab-${name}"]`).first().click();
  await page.settle(200);
}

/** The tag box of a register list: typed, then Enter (a search over every column). */
async function registerSearch(ctx, page, text) {
  const box = ctx.ui.tid(page, 'stay-search').locator('input[role="combobox"]');
  await box.fill(text);
  await page.waitForTimeout(150);
  await box.press('Enter');
  await page.waitForTimeout(250);
  await ctx.ui.listReady(page);
}
/** Opens the filter panel when it is closed. */
async function openFilters(ctx, page) {
  const toggle = ctx.ui.tid(page, 'list-page-shell-filter-toggle');
  await toggle.waitFor();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await ctx.ui.tid(page, 'btn-apply-filters').waitFor();
}
async function applyFilters(ctx, page) {
  const button = ctx.ui.tid(page, 'btn-apply-filters');
  if (await button.isEnabled()) await button.click();
  await page.waitForTimeout(200);
  await ctx.ui.listReady(page);
}
/** Ticks the options (by value) of a many-choice box of the panel, or every option. */
async function chooseMany(ctx, page, testId, values) {
  const { ui } = ctx;
  await openFilters(ctx, page);
  await ui.tid(page, `${testId}-trigger`).click();
  const options = page.locator(`[data-testid^="${testId}-option-"]`);
  await ui.shows(options);
  const ids = values ? values.map((v) => `${testId}-option-${v}`) : await options.evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  for (const id of ids) await ui.tid(page, id).click();
  await page.keyboard.press('Escape');
}
/** "mọi trạng thái": every status of the record ticked, applied. */
async function allStatuses(ctx, page) {
  await chooseMany(ctx, page, 'filter-status');
  await applyFilters(ctx, page);
}

/** Every cell of the entry form, { testid without "stay-": value or words }. */
async function entryCells(page) {
  return page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('[data-testid^="stay-"], [data-testid^="limitation-"], [data-testid^="review-"]')].map((e) => [
        e.getAttribute('data-testid'),
        'value' in e && e.tagName !== 'BUTTON' ? e.value : (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim(),
      ]),
    ),
  );
}

/** The bell notifications of a user (the server's own rows), newest first. */
const bellsOf = (ctx, label) =>
  ctx.q.many(`SELECT "id", "type"::text AS type, "title", "message", "link", "isRead", "createdAt" FROM "notifications" WHERE "userId" = $1 ORDER BY "createdAt" DESC, "id"`, [ctx.ui.L.userId(label)]);

/** Runs `body` with the governance switch on, and puts it back (the server caches the flags for a second). */
async function governed(ctx, body) {
  const flag = (await ctx.q.one(`SELECT "enabled" FROM "feature_flags" WHERE "key" = 'CASE_GOVERNANCE_V1'`))?.enabled;
  await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = true WHERE "key" = 'CASE_GOVERNANCE_V1'`);
  await ctx.ui.L.sleep(1300);
  try {
    return await body();
  } finally {
    await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = $1 WHERE "key" = 'CASE_GOVERNANCE_V1'`, [flag ?? false]);
    await ctx.ui.L.sleep(1100);
  }
}

// ── legal actions of a case the governed workflow has taken over ───────────────────────────────────────────────────
/** A copy of a named case that governance has taken over (as every case on production). */
async function governedCase(ctx, tag, { phase, ...over } = {}) {
  const made = await newCase(ctx, tag, { status: 'DANG_DIEU_TRA', ...over });
  // A suspended or discontinued case taken over by governance holds no investigation phase (the legal action catalogue).
  if (phase === undefined) phase = ['TAM_DINH_CHI', 'DINH_CHI'].includes(over.status) ? null : 'INITIAL';
  await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1, "investigationPhase" = $2 WHERE "id" = $1`, [made.id, phase]);
  return made;
}

/** The source document of a decision, stored by the same upload the document screen sends. */
async function uploadDocument(ctx, caseId, title, who = 'cb1') {
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4\n%%EOF\n')], { type: 'application/pdf' }), 'quyet-dinh.pdf');
  form.append('title', title);
  form.append('caseId', caseId);
  const res = await fetch(`${ctx.base}/documents`, { method: 'POST', headers: { Authorization: `Bearer ${ctx.tk[who]}` }, body: form });
  const body = await res.json().catch(() => ({}));
  const id = body?.data?.id ?? body?.id;
  if (!id) throw new Error(`precondition: the source document was not stored: HTTP ${res.status}`);
  return id;
}

const byLabel = (page, label) => page.getByLabel(label, { exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });

/** The legal tab of a case, drawn with its actions. */
async function goLegal(ctx, page, caseId) {
  await page.goto(`${ctx.ui.WEB}/cases/${caseId}/governance?tab=legal`);
  await ctx.ui.shows(byLabel(page, 'Thao tác nghiệp vụ'), 90000);
  await page.settle();
}

const optionsOf = (page, label) => byLabel(page, label).evaluate((el) => [...el.options].map((o) => ({ value: o.value, label: o.textContent })).filter((o) => o.value));

/** Chooses an action and waits until its published rule version is filled in. */
async function chooseAction(page, code) {
  await byLabel(page, 'Thao tác nghiệp vụ').selectOption(code);
  await page.waitForFunction(() => document.querySelector('[aria-label="Phiên bản quy tắc đã công bố"]')?.value, null, { timeout: 20000 }).catch(() => {});
  await page.settle();
}

/** Types the decision cells that are given. `doc` is the id of the source document. */
async function fillDecision(page, { type = 'DECISION', number, date = '2026-12-10', effectiveDate = date, issuer = 'Cơ quan CSĐT (UAT)', signatory = 'Thủ trưởng (UAT)', legalBasis = 'Điều 148 BLTTHS 2015', doc } = {}) {
  const cells = [['Loại quyết định', type], ['Số quyết định', number], ['Ngày quyết định', date], ['Ngày có hiệu lực', effectiveDate], ['Cơ quan ban hành', issuer], ['Người ký', signatory], ['Căn cứ pháp lý', legalBasis]];
  for (const [label, value] of cells) if (value !== undefined) await byLabel(page, label).fill(value);
  await page.settle();
  if (doc) await byLabel(page, 'Tài liệu quyết định gốc').selectOption(doc);
}

/** The words of the refusals on screen. */
const alerts = async (page) => (await page.getByRole('alert').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);

const requestsOf = (ctx, caseId) => ctx.q.many(`SELECT "id", "actionCode", "status"::text AS status, "createdAt" FROM "case_action_requests" WHERE "caseId" = $1 ORDER BY "createdAt", "id"`, [caseId]);

/** Presses a button of the form and waits for the answer of the server. */
async function pressAndWait(page, name) {
  await button(page, name).click();
  await page.waitForTimeout(400);
  await page.settle();
}

/** "Lưu dự thảo quyết định". Returns the id of the new draft, or null when none was made. */
async function saveDraft(ctx, page, caseId) {
  const before = new Set((await requestsOf(ctx, caseId)).map((r) => r.id));
  await pressAndWait(page, 'Lưu dự thảo quyết định');
  return (await requestsOf(ctx, caseId)).find((r) => !before.has(r.id))?.id ?? null;
}

async function openDraft(ctx, page, requestId) {
  await byLabel(page, 'Dự thảo cần xử lý').selectOption(requestId);
  await page.settle(300);
}

/** Submits the draft to tt1. */
async function submitDraft(ctx, page, requestId, reviewer = 'tt1') {
  await openDraft(ctx, page, requestId);
  await byLabel(page, 'Người thẩm định độc lập').selectOption(ctx.ui.L.userId(reviewer));
  await pressAndWait(page, 'Gửi thẩm định quyết định');
}

/** The whole draft: choose, type, fill the register group (`group` writes it), save, submit. */
async function draftAndSubmit(ctx, page, caseId, code, decision, group) {
  const doc = await uploadDocument(ctx, caseId, `QĐ ${decision.number}`);
  await goLegal(ctx, page, caseId);
  await chooseAction(page, code);
  await fillDecision(page, { ...decision, doc });
  if (group) await group(page);
  const requestId = await saveDraft(ctx, page, caseId);
  if (requestId) await submitDraft(ctx, page, requestId);
  return requestId;
}

/** tt1 writes the opinion and approves (or refuses). */
async function reviewRequest(ctx, page, caseId, requestId, approve, note = 'Đã đối chiếu hồ sơ') {
  await goLegal(ctx, page, caseId);
  await openDraft(ctx, page, requestId);
  await byLabel(page, 'Ý kiến thẩm định quyết định').fill(note);
  await pressAndWait(page, approve ? 'Phê duyệt quyết định' : 'Từ chối quyết định');
}

async function executeRequest(ctx, page) {
  const execute = button(page, 'Thực hiện quyết định đã phê duyệt');
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Thực hiện quyết định đã phê duyệt' && !b.disabled), null, { timeout: 20000 }).catch(() => {});
  if (await execute.isDisabled()) return false;
  await pressAndWait(page, 'Thực hiện quyết định đã phê duyệt');
  return true;
}

/** The cells of the register group of a suspension or a discontinuation. */
async function fillRegisterGroup(ctx, page, { severity, occurredOn, team, officer, fileStatus, reason, accused } = {}) {
  const { ui } = ctx;
  if (severity) await ui.pick(page, 'register-severity', severity);
  if (occurredOn) await ui.tid(page, 'register-occurred-on').fill(occurredOn);
  if (team) await ui.pickTyped(page, 'register-team', '', team);
  if (officer) await ui.pickTyped(page, 'register-officer', '', officer);
  if (fileStatus) await ui.pickTyped(page, 'register-file-status', '', fileStatus);
  if (reason) await pickFirstReason(ctx, page, 'register-reasons');
  for (const [i, name] of (accused ?? []).entries()) {
    await ui.tid(page, 'register-accused-add').click();
    await ui.pickTyped(page, `register-accused-${i}-subject`, '', name);
  }
}

// ── other screens ──────────────────────────────────────────────────────────────────────────────────────────────────
/** "Số ra QĐ TĐC trong kỳ" (row 2) of the report /reports/tdac for December 2026. `kind`: 'Vụ án TĐC' | 'Vụ việc TĐC'. */
// The server keeps the figures of one period for five minutes: a reading taken before a change asks for a period one day
// shorter than the reading taken after it, so that the second one is computed and not remembered.
async function reportSuspensions(ctx, page, kind, to = '2026-12-31') {
  const { ui } = ctx;
  await page.goto(`${ui.WEB}/reports/tdac`);
  await page.getByRole('button', { name: kind, exact: true }).click();
  const days = page.locator('input[type="date"]');
  await days.nth(0).fill('2026-12-01');
  await days.nth(1).fill(to);
  const answered = page.waitForResponse((r) => /\/reports\/tdac\/vu-(an|viec)\?/.test(r.url()), { timeout: 60000 }).then((r) => r.json(), () => null);
  await page.getByRole('button', { name: 'Xem trước' }).click();
  const sent = await answered;
  await page.locator('table tbody tr').first().waitFor({ timeout: 60000 });
  await page.settle();
  const rows = await page.locator('table tbody tr').evaluateAll((els) => els.map((e) => [...e.querySelectorAll('td')].map((td) => td.textContent.trim())));
  const row = rows.find((cells) => cells[0] === '2');
  const serverRow = (sent?.data?.rows ?? sent?.rows ?? []).find((r) => r.rowKey === '2');
  // `server` is what the same request answered: it tells a broken table from a report that counts nothing.
  return { label: row?.[1] ?? null, count: row ? Number(row[2]) : null, server: serverRow?.total ?? null, screen: row ? undefined : rows.flat().join(' ').slice(0, 120) };
}

/** The cells of the case form, read tab by tab: { field: words or value }. */
async function caseCells(ctx, page, id, fields) {
  const { ui } = ctx;
  await page.goto(`${ui.WEB}/cases/${id}/edit`);
  await ui.shows(page.locator('[data-testid="tab-list"]').first(), 90000);
  await page.settle();
  const found = {};
  const tabs = await page.locator('[data-testid="tab-list"] button').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  for (const tab of tabs) {
    if (fields.every((f) => f in found)) break;
    // The panel of a tab may carry the test id of its button.
    await page.locator(`[data-testid="tab-list"] [data-testid="${tab}"]`).click();
    await page.settle(150);
    for (const field of fields) {
      if (field in found) continue;
      const value = await valueOf(ctx, page, `field-${field}`);
      if (value !== null) found[field] = value;
    }
  }
  return found;
}

module.exports = {
  M, DAY, vn, iso, uniq, REASON, suspendBody, suspendByApi, restoreByApi,
  theftId, newIncident, newCase, linkedIncident, newEntry, dayOf, statusOf, caseStatusOf, entriesOfCaseId,
  goIncident, goIncidentList, incidentRow, rowMenu, fillDate, fillSuspend, pickFirstReason, entryText, valueOf, entryTab,
  bellsOf, governed, governedCase, uploadDocument, byLabel, button, goLegal, optionsOf, chooseAction, fillDecision, alerts,
  registerSearchIncident, requestsOf, pressAndWait, saveDraft, openDraft, submitDraft, draftAndSubmit, reviewRequest, executeRequest, fillRegisterGroup, reportSuspensions, caseCells, registerSearch, openFilters, applyFilters, chooseMany, allStatuses, entryCells,
};
