/**
 * Group 08 — permissions, scope, audit trail, bad data, choice boxes, the switch, leaving the form and the session
 * (uat/approved/08-quyen-nhat-ky). Expected values are copied from the scenario texts and the SPEC. Records a scenario
 * writes on are made for it; the named set of the sample file is only read.
 */
const { randomUUID } = require('node:crypto');
const B = require('./lane-b3-lib.cjs');

const data = (res) => res.body?.data ?? res.body;
const said = (res) => `${res.status} ${JSON.stringify(res.body?.error ?? res.body ?? res.text).slice(0, 300)}`;
/** A refusal for lack of permission or reach: nothing else (a 400 would mean the guard let the request through). */
const forbidden = (res) => res.status === 403 || res.status === 404;

// ── records of the scenarios ────────────────────────────────────────────────────────────────────────────────────────
const crime = (ctx) => ctx.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`).then((r) => r.id);
const entryOf = (ctx, id) =>
  ctx.q.one(
    `SELECT e.*, e."status"::text AS status, e."register"::text AS register, to_char(e."limitationEndsOn", 'YYYY-MM-DD') AS d,
            (e."archivedAt" IS NOT NULL) AS archived
       FROM "stay_entries" e WHERE e."id" = $1`,
    [id],
  );
const statusOfEntry = async (ctx, id) => (await entryOf(ctx, id))?.status ?? 'GONE';

async function unlinked(ctx, label, over = {}) {
  const crimeId = await crime(ctx);
  const id = await ctx.ui.fixture(ctx, (S) => S.entry(ctx.pg, `${label}-${ctx.ui.uniq()}`, { crimeId, severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', D: '2030-10-10', ...over }));
  return entryOf(ctx, id);
}
/** An ended entry with no record behind it: restored, so it can be archived or deleted with its data. */
const ended = (ctx, label, over = {}) => unlinked(ctx, label, { status: 'RESTORED', restore: [`${label}-PH`, '2026-12-01'], ...over });

async function incident(ctx, label, o = {}) {
  const code = `VV-${label}-${ctx.ui.uniq()}`;
  const id = await ctx.ui.fixture(ctx, (S) => S.incident(ctx.pg, code, { status: 'TAM_DINH_CHI', decisionNumber: `${code}/QĐ`, decisionDate: '2026-03-03', history: 'DANG_XAC_MINH', ...o }));
  return { id, code };
}
async function linked(ctx, label, o = {}, record = {}) {
  const code = `VV-${label}-${ctx.ui.uniq()}`;
  const crimeId = await crime(ctx);
  const id = await ctx.ui.fixture(ctx, (S) => S.linked(ctx.pg, `${label}-${ctx.ui.uniq()}`, { crimeId, severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', D: '2030-10-10', ...o }, { code, ...record }));
  const entry = await entryOf(ctx, id);
  return { ...entry, record: { id: entry.incidentId, code } };
}
/** An entry that no longer matches its record: what an administrator closes (BR-36). */
const diverged = (ctx, label) => linked(ctx, label, { diverges: true }, { status: 'DA_GIAI_QUYET' });

const stamp = async (ctx, id) => data(await ctx.call('qt', 'GET', `/stay-register/entries/${id}`)).updatedAt;
const settingsNow = (ctx) => ctx.call('qt', 'GET', '/stay-register/settings').then((r) => JSON.stringify(data(r)));

// ── screen ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const has = async (page, testId) => (await page.getByTestId(testId).count()) > 0;
const tabOf = async (page, id) => {
  await page.getByTestId(`tab-${id}`).click();
  await page.settle(200);
};
async function chooseFirst(page, testId) {
  await page.getByTestId(`${testId}-trigger`).click();
  await page.locator(`[data-testid^="${testId}-option-"]`).first().click();
}
const listNotice = async (ctx, page) => {
  await ctx.ui.shows(page.getByTestId('stay-list-notice'), 30000);
  return ctx.ui.textOf(page.getByTestId('stay-list-notice'));
};
/** What the form says about a save or an operation that did not go through. */
const formTrouble = async (ctx, page) => `${await ctx.ui.textOf(page.getByTestId('stay-errors'))} ${await ctx.ui.textOf(page.getByTestId('stay-error'))}`.trim();

async function openFilters(ctx, page) {
  const toggle = page.getByTestId('list-page-shell-filter-toggle');
  await toggle.waitFor();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await page.getByTestId('btn-apply-filters').waitFor();
}

/** Fills the new form as a person does and saves. Returns what the list then says, and the stored entry. */
async function addByHand(ctx, page, o) {
  const { ui } = ctx;
  await ui.goNew(page, 'tdc');
  await ui.pick(page, 'stay-recordKind', o.kind ?? 'INCIDENT');
  await ui.pickTyped(page, 'stay-crimeId', '173');
  await ui.pick(page, 'stay-severity', 'NGHIEM_TRONG');
  await page.getByTestId('stay-content').fill(o.content ?? `Bản ghi nhập tay ${o.number}`);
  await page.getByTestId('stay-receivedOn').fill(o.receivedOn ?? '2026-02-02');
  await page.getByTestId('stay-occurredOn').fill(o.occurredOn ?? '2025-12-01');
  if (o.teamId) await ui.pick(page, 'stay-assignedTeamId', o.teamId);
  if (o.officerId) await ui.pick(page, 'stay-custodyOfficerId', o.officerId);
  await tabOf(page, 'decision');
  await page.getByTestId('stay-decisionNumber').fill(o.number);
  await page.getByTestId('stay-decisionDate').fill(o.decisionDate ?? '2026-03-03');
  await page.getByTestId('stay-save').click();
  await page.locator('[data-testid="stay-list-notice"], [data-testid="stay-errors"], [data-testid="stay-error"]').first().waitFor({ timeout: 30000 });
  await page.settle();
  const entry = await ctx.q.one(`SELECT "id", "code" FROM "stay_entries" WHERE "decisionNumber" = $1`, [o.number]);
  return { entry, notice: await ui.textOf(page.getByTestId('stay-list-notice')), trouble: await formTrouble(ctx, page) };
}

/** Changes the note on the edit form and saves. */
async function editNote(ctx, page, id, note) {
  await ctx.ui.goEntry(page, id, { edit: true });
  await tabOf(page, 'general');
  await page.getByTestId('stay-note').fill(note);
  await page.getByTestId('stay-save').click();
  await page.locator('[data-testid="stay-list-notice"], [data-testid="stay-errors"], [data-testid="stay-error"]').first().waitFor({ timeout: 30000 });
  await page.settle();
}

async function deleteOnScreen(ctx, page, id) {
  await ctx.ui.goEntry(page, id);
  await page.getByTestId('stay-delete').click();
  await page.getByTestId('stay-delete-confirm').click();
  await page.settle(800);
}

/** A lifecycle operation of the form. Returns the words of the notice. */
async function lifecycle(ctx, page, action, reason) {
  await page.getByTestId(`stay-${action}`).click();
  await page.getByTestId(`stay-lifecycle-${action}`).waitFor();
  if (reason !== undefined && (await has(page, 'stay-lifecycle-reason'))) await page.getByTestId('stay-lifecycle-reason').fill(reason);
  await page.getByTestId('stay-lifecycle-confirm').click();
  await page.settle(1000);
  return ctx.ui.textOf(page.getByTestId('stay-lifecycle-notice'));
}

async function restoreOnScreen(ctx, page, id, { createNew = false } = {}) {
  await ctx.ui.goEntry(page, id);
  await page.getByTestId('stay-restore').click();
  await page.getByTestId('restore-dialog').waitFor();
  if (createNew) await page.getByTestId('restore-choice-new').check();
  await page.getByTestId('restore-decision-number').fill(`PH-${ctx.ui.uniq()}`);
  await page.getByTestId('restore-decision-date').fill('2026-12-10');
  await page.getByTestId('restore-basis').fill('đã có kết quả giám định');
  if (await has(page, 'restore-target-trigger')) await chooseFirst(page, 'restore-target');
  if (await has(page, 'restore-result-trigger')) await chooseFirst(page, 'restore-result');
  await page.getByTestId('btn-restore-confirm').click();
  await page.locator('[data-testid^="restore-done"], [data-testid="restore-error"]').first().waitFor({ timeout: 30000 }).catch(() => {});
  await page.settle(800);
  const done = await ctx.ui.textOf(page.locator('[data-testid^="restore-done"]'));
  const error = await ctx.ui.textOf(page.getByTestId('restore-error'));
  if (await has(page, 'btn-restore-close')) await page.getByTestId('btn-restore-close').click();
  return { done, error: error || (done ? '' : await ctx.ui.textOf(page.getByTestId('restore-dialog'))) };
}

async function expireOnScreen(ctx, page, id) {
  await ctx.ui.goEntry(page, id);
  await page.getByTestId('stay-recognise-expiry').click();
  await page.getByTestId('expiry-decision-number').fill(`HTH-${ctx.ui.uniq()}`);
  await page.getByTestId('expiry-decision-date').fill('2026-12-10');
  if (await has(page, 'expiry-result-trigger')) await chooseFirst(page, 'expiry-result');
  await page.getByTestId('expiry-confirm').click();
  await page.locator('[data-testid="expiry-done"], [data-testid="expiry-error"]').first().waitFor({ timeout: 30000 }).catch(() => {});
  await page.settle(800);
  const done = await ctx.ui.textOf(page.getByTestId('expiry-done'));
  const error = await ctx.ui.textOf(page.getByTestId('expiry-error'));
  if (await has(page, 'expiry-close')) await page.getByTestId('expiry-close').click();
  return { done, error };
}

async function reviewOnScreen(ctx, page, id, content) {
  await ctx.ui.goEntry(page, id);
  await tabOf(page, 'limitation');
  await page.getByTestId('review-record').click();
  await page.getByTestId('review-content').fill(content);
  const conclusion = page.getByTestId('review-field-conclusionId').locator('[data-testid$="-trigger"]');
  if (await conclusion.count()) {
    await conclusion.first().click();
    await page.getByTestId('review-field-conclusionId').locator('[data-testid*="-option-"]').first().click().catch(async () => page.locator('[data-testid*="conclusion"][data-testid*="-option-"]').first().click());
  }
  await page.getByTestId('review-dialog-confirm').click();
  await page.locator('[data-testid="review-dialog-done"], [data-testid="review-dialog-result"], [data-testid="review-dialog-error"]').first().waitFor({ timeout: 30000 }).catch(() => {});
  await page.settle();
  const words = await ctx.ui.textOf(page.locator('[data-testid="review-dialog-reviewed"], [data-testid="review-dialog-result"], [data-testid="review-dialog-error"]'));
  if (await has(page, 'review-dialog-done')) await page.getByTestId('review-dialog-done').click();
  return words;
}

async function openAttach(ctx, page, id, record) {
  await ctx.ui.goEntry(page, id);
  await page.getByTestId('stay-attach').click();
  await page.getByTestId('attach-search').fill(record.code);
  await page.getByTestId(`attach-pick-${record.id}`).click();
  await page.locator('[data-testid="attach-sentence"], [data-testid="merge-compare"], [data-testid="attach-compare-failed"]').first().waitFor();
}
async function confirmAttach(ctx, page, merging) {
  await page.getByTestId(merging ? 'attach-confirm-merge' : 'attach-confirm').click();
  await page.locator('[data-testid="attach-done"], [data-testid="attach-error"]').first().waitFor();
  await page.settle();
  const words = `${await ctx.ui.textOf(page.getByTestId('attach-done'))}${await ctx.ui.textOf(page.getByTestId('attach-error'))}`;
  if (await has(page, 'attach-close')) await page.getByTestId('attach-close').click();
  return words;
}

async function adjustLimitation(ctx, page, id, day) {
  await ctx.ui.goEntry(page, id);
  await tabOf(page, 'limitation');
  await page.getByTestId('limitation-action-manual').click();
  await page.getByTestId('limitation-adjust-ends-on').fill(day);
  await page.getByTestId('limitation-adjust-reason').fill('điều chỉnh theo quyết định của viện kiểm sát');
  await page.getByTestId('limitation-adjust-confirm').click();
  await page.locator('[data-testid="limitation-adjust-done"], [data-testid="limitation-adjust-error"]').first().waitFor({ timeout: 30000 });
  await page.settle();
  const words = `${await ctx.ui.textOf(page.getByTestId('limitation-adjust-done'))}${await ctx.ui.textOf(page.getByTestId('limitation-adjust-error'))}`;
  if (await has(page, 'limitation-adjust-close')) await page.getByTestId('limitation-adjust-close').click();
  return words;
}

/** Downloads an export of the list on screen; returns every text of the file, or '' when the button is missing. */
async function exportList(ctx, page, testId, name) {
  await openFilters(ctx, page);
  if (!(await has(page, testId))) return { text: '', rows: 0, missing: true };
  const file = await ctx.ui.download(page, () => page.getByTestId(testId).click(), name);
  const sheets = await ctx.ui.readWorkbook(file.path);
  return { text: sheets.flatMap((s) => s.rows.map((r) => r.join(' | '))).join('\n'), rows: sheets.reduce((n, s) => n + s.rows.length, 0), missing: false };
}

// ── the matrix of permissions ───────────────────────────────────────────────────────────────────────────────────────
/** Every "Có" cell of the officer column, done on screen by `who` on records of the unit `team`. */
async function officerCells(s, ctx, who, { team = 't1', officer } = {}) {
  const { ui } = ctx;
  const page = await ctx.page(who);
  const me = officer ?? who;
  const teamId = ui.L.TEAMS[team].id;
  const tag = ui.uniq();
  const mine = { team, officer: me };

  const own = await unlinked(ctx, `08own-${tag}`, mine);
  await ui.goList(page, 'tdc', `?stdc_tk=${encodeURIComponent(`*~${own.code}`)}`);
  s.check(`${who}: the list shows a record of the unit`, await ui.shows(ui.rowOf(page, own.id)), await ui.bodyText(page).then((t) => t.slice(0, 300)));
  await ui.goEntry(page, own.id);
  await tabOf(page, 'history');
  s.check(`${who}: the detail and its history open`, (await ui.shows(page.getByTestId('stay-panel-history'))) && !(await has(page, 'stay-error')));

  const number = `08-TAY-${tag}/QĐ`;
  const added = await addByHand(ctx, page, { number, teamId, officerId: ui.L.userId(me) });
  s.check(`${who}: adds an entry by hand, said in words`, !!added.entry && added.notice.includes(added.entry.code), [added.notice, added.trouble]);

  await editNote(ctx, page, own.id, `ghi chú ${tag}`);
  s.check(`${who}: edits it`, (await entryOf(ctx, own.id)).note === `ghi chú ${tag}`, await formTrouble(ctx, page));

  await deleteOnScreen(ctx, page, own.id);
  s.check(`${who}: deletes an unlinked entry of which they are the custody officer`, (await statusOfEntry(ctx, own.id)) === 'GONE' || (await entryOf(ctx, own.id)).deletedAt != null, await formTrouble(ctx, page));

  const over = await ended(ctx, `08end-${tag}`, mine);
  await ui.goEntry(page, over.id);
  const archived = await lifecycle(ctx, page, 'archive', 'đưa vào lưu trữ');
  s.check(`${who}: archives an ended entry, said in words`, (await entryOf(ctx, over.id)).archived && archived.length > 0, archived);
  const back = await lifecycle(ctx, page, 'unarchive', 'lấy khỏi lưu trữ');
  s.check(`${who}: takes it out of the archive`, !(await entryOf(ctx, over.id)).archived && back.length > 0, back);

  const toRestore = await linked(ctx, '08ph', mine);
  const restored = await restoreOnScreen(ctx, page, toRestore.id);
  s.check(`${who}: restores a suspension`, (await statusOfEntry(ctx, toRestore.id)) === 'RESTORED' && restored.done.length > 0, restored);
  await ui.goEntry(page, toRestore.id);
  const undone = await lifecycle(ctx, page, 'undoRestore', 'ghi nhầm quyết định');
  s.check(`${who}: takes the restoration back`, (await statusOfEntry(ctx, toRestore.id)) === 'ACTIVE', undone);

  const due = await linked(ctx, '08hth', { ...mine, occurredOn: '2015-01-01', D: '2025-01-01' });
  const expired = await expireOnScreen(ctx, page, due.id);
  s.check(`${who}: records that the limitation has run out`, (await statusOfEntry(ctx, due.id)) === 'EXPIRED' && expired.done.length > 0, expired);
  await ui.goEntry(page, due.id);
  const unexpired = await lifecycle(ctx, page, 'undoExpiry', 'ghi nhầm quyết định');
  s.check(`${who}: takes that record back`, (await statusOfEntry(ctx, due.id)) === 'ACTIVE', unexpired);

  const loose = await unlinked(ctx, `08new-${tag}`, mine);
  const fresh = await restoreOnScreen(ctx, page, loose.id, { createNew: true });
  const afterNew = await entryOf(ctx, loose.id);
  s.check(`${who}: restores an entry with no record by creating one`, afterNew.status === 'RESTORED' && !!(afterNew.incidentId || afterNew.caseId), fresh);

  const reviewed = await linked(ctx, '08rv', mine);
  const review = await reviewOnScreen(ctx, page, reviewed.id, `Rà soát ${tag}`);
  s.check(`${who}: records a review`, (await ctx.q.count(`SELECT count(*) n FROM "stay_entry_reviews" WHERE "entryId" = $1 AND "content" = $2`, [reviewed.id, `Rà soát ${tag}`])) === 1, review);

  const toAttach = await unlinked(ctx, `08at-${tag}`, mine);
  const free = await incident(ctx, '08at', { team, officer: me });
  await openAttach(ctx, page, toAttach.id, free);
  const attached = await confirmAttach(ctx, page, false);
  s.check(`${who}: attaches an entry to its record`, (await entryOf(ctx, toAttach.id)).incidentId === free.id, attached);

  const target = await linked(ctx, '08mg', mine);
  const source = await unlinked(ctx, `08src-${tag}`, mine);
  await openAttach(ctx, page, source.id, target.record);
  const merged = await confirmAttach(ctx, page, true);
  s.check(`${who}: merges an entry into the one of the record`, (await statusOfEntry(ctx, source.id)) === 'MERGED', merged);
  await ui.goEntry(page, source.id);
  const unmerged = await lifecycle(ctx, page, 'unmerge', 'gộp nhầm');
  s.check(`${who}: takes the merge back`, (await statusOfEntry(ctx, source.id)) === 'ACTIVE', unmerged);

  const moved = await unlinked(ctx, `08mv-${tag}`, mine);
  await ui.goEntry(page, moved.id, { edit: true });
  await tabOf(page, 'general');
  await ui.pick(page, 'stay-assignedTeamId', ui.L.TEAMS.t1n.id).catch(() => {});
  await page.getByTestId('stay-save').click();
  await page.settle(1000);
  s.check(`${who}: changes the holding unit inside their reach`, team !== 't1' || (await entryOf(ctx, moved.id)).assignedTeamId === ui.L.TEAMS.t1n.id, await formTrouble(ctx, page));

  await ui.goList(page, 'tdc', `?stdc_tk=${encodeURIComponent(`*~${toAttach.code}`)}`);
  for (const [testId, name] of [['stay-export-list', 'Danh sách'], ['stay-export-layout', 'Theo mẫu sổ']]) {
    const file = await exportList(ctx, page, testId, `${s.id}-${who}-${testId}`);
    s.check(`${who}: exports "${name}"`, !file.missing && file.rows > 0, file);
  }
  return page;
}

/** The "Có" cells the team leader has beyond the officer's. */
async function leaderCells(s, ctx, who, page, { team = 't1' } = {}) {
  const { ui } = ctx;
  const tag = ui.uniq();
  const number = `08-NK-${tag}/QĐ`;

  await B.openImport(ctx, page, 'tdc');
  const file = await B.workbook(ctx, B.INC, [B.incidentRow(ctx, number), B.incidentRow(ctx, `${number}-loi`, { team: 'Tổ không có thật' })]);
  const shown = await B.preview(ctx, page, { name: `${s.id}-${tag}.xlsx`, buffer: file });
  s.check(`${who}: previews an Excel file`, shown.previewed, shown.error);
  if (shown.previewed) {
    if (await has(page, 'stay-import-error-file')) {
      const errors = await ui.download(page, () => page.getByTestId('stay-import-error-file').click(), `${s.id}-errors`);
      s.check(`${who}: downloads the error file`, (await ui.readWorkbook(errors.path)).some((sheet) => sheet.rows.length > 1), errors);
    } else s.check(`${who}: downloads the error file`, false, 'the preview with a wrong row offers no error file');
    // A file with a blocking row is not imported (the box says so): the import itself is of the file with that row removed.
    await B.openImport(ctx, page, 'tdc');
    const clean = await B.preview(ctx, page, { name: `${s.id}-${tag}.xlsx`, buffer: await B.workbook(ctx, B.INC, [B.incidentRow(ctx, number)]) });
    s.check(`${who}: previews the corrected file`, clean.previewed, clean.error);
    const done = await B.confirm(ctx, page);
    s.check(`${who}: imports it`, (await B.entriesByNumber(ctx, number)).length === 1, done);
    await ui.goList(page, 'tdc');
    await page.getByTestId('stay-import-history-open').click();
    await page.waitForTimeout(300);
    await page.settle();
    const history = await ui.bodyText(page);
    s.check(`${who}: reads the import history`, history.includes(`${s.id}-${tag}.xlsx`), history.slice(0, 400));
    await page.keyboard.press('Escape');
  }

  const adjust = await linked(ctx, '08adj', { team });
  const words = await adjustLimitation(ctx, page, adjust.id, '2031-01-01');
  s.check(`${who}: sets a limitation day by hand`, (await entryOf(ctx, adjust.id)).d === '2031-01-01', words);
  await ui.goEntry(page, adjust.id);
  await tabOf(page, 'limitation');
  s.check(`${who}: is offered "không áp dụng thời hiệu"`, await has(page, 'limitation-action-not-applicable'), await ui.textOf(page.getByTestId('limitation-section')));

  await ui.goList(page, 'tdc', `?stdc_tk=${encodeURIComponent(`*~${adjust.code}`)}`);
  const full = await exportList(ctx, page, 'stay-export-full', `${s.id}-${who}-full`);
  s.check(`${who}: exports "Đầy đủ"`, !full.missing && full.text.includes(adjust.code), full);

  const others = await unlinked(ctx, `08nkx-${tag}`, { team, officer: 'ht' });
  await deleteOnScreen(ctx, page, others.id);
  s.check(`${who}: deletes an unlinked entry of another officer of the team`, (await statusOfEntry(ctx, others.id)) === 'GONE' || (await entryOf(ctx, others.id)).deletedAt != null, await formTrouble(ctx, page));
}

/** Every command of the register, each with data the server would take from someone who may. */
async function commands(ctx) {
  const tag = ctx.ui.uniq();
  const active = await unlinked(ctx, `08x-${tag}`, { officer: 'ht' });
  const over = await ended(ctx, `08xe-${tag}`, { officer: 'ht' });
  const tied = await linked(ctx, '08xl', { occurredOn: '2015-01-01', D: '2025-01-01', officer: 'ht' });
  const off = await diverged(ctx, '08xd');
  const free = await incident(ctx, '08xi');
  const at = {};
  for (const e of [active, over, tied, off]) at[e.id] = await stamp(ctx, e.id);
  const base = '/stay-register/entries';
  const stamped = (e, body = {}) => ({ expectedUpdatedAt: at[e.id], ...body });
  const create = {
    register: 'SUSPENSION', recordKind: 'INCIDENT', crimeId: await crime(ctx), content: 'lệnh gọi thẳng', decisionNumber: `08-X-${tag}`, decisionDate: '2026-03-03',
    receivedOn: '2026-02-02', assignedTeamId: ctx.ui.L.TEAMS.t1.id, custodyOfficerId: ctx.ui.L.userId('cb1'), requestKey: randomUUID(),
  };
  const list = 'register=SUSPENSION&recordKind=INCIDENT';
  return {
    targets: [active, over, tied, off],
    add: ['add', 'POST', base, create],
    edit: ['edit', 'PATCH', `${base}/${active.id}`, stamped(active, { note: 'lệnh gọi thẳng' })],
    remove: ['delete', 'DELETE', `${base}/${active.id}?expectedUpdatedAt=${encodeURIComponent(at[active.id])}`],
    archive: ['archive', 'POST', `${base}/${over.id}/archive`, stamped(over)],
    unarchive: ['unarchive', 'POST', `${base}/${over.id}/unarchive`, stamped(over)],
    preview: ['import preview', 'POST', '/stay-register/import/preview', {}],
    confirm: ['import confirm', 'POST', '/stay-register/import/confirm', { previewId: randomUUID(), choices: {} }],
    batches: ['import history', 'GET', '/stay-register/import/batches?register=SUSPENSION'],
    errorFile: ['import error file', 'POST', `/stay-register/import/preview/${randomUUID()}/errors`, {}],
    restore: ['restore', 'POST', `${base}/${tied.id}/restore`, stamped(tied, { restoreDecisionNumber: 'PH-X', restoreDecisionDate: '2026-12-10', restoreBasis: 'căn cứ', restoreResult: 'DANG_XAC_MINH' })],
    expiry: ['expiry', 'POST', `${base}/${tied.id}/recognise-expiry`, stamped(tied, { expiryDecisionNumber: 'HTH-X', expiryDecisionDate: '2026-12-10', expiryResult: 'DINH_CHI' })],
    undoRestore: ['undo restore', 'POST', `${base}/${over.id}/undo-restore`, stamped(over, { reason: 'lệnh gọi thẳng' })],
    limitation: ['manual limitation', 'POST', `${base}/${active.id}/limitation/manual`, stamped(active, { endsOn: '2031-01-01', reason: 'lệnh gọi thẳng' })],
    attach: ['attach', 'POST', `${base}/${active.id}/attach`, stamped(active, { recordId: free.id })],
    merge: ['merge', 'POST', `${base}/${active.id}/merge`, stamped(active, { recordId: tied.record.id })],
    unmerge: ['unmerge', 'POST', `${base}/${active.id}/unmerge`, stamped(active, { reason: 'lệnh gọi thẳng' })],
    move: ['change unit', 'PATCH', `${base}/${active.id}`, stamped(active, { assignedTeamId: ctx.ui.L.TEAMS.t1n.id })],
    reconcile: ['reconcile', 'POST', `${base}/${off.id}/reconcile`, stamped(off, { reason: 'lệnh gọi thẳng' })],
    purge: ['delete with data', 'DELETE', `${base}/${over.id}/with-data`, stamped(over, { confirmCode: over.code })],
    settings: ['settings', 'PUT', '/stay-register/settings', { CANH_BAO_THOI_HIEU_XANH_THANG: '13' }],
    catalogue: ['stay catalogue', 'POST', '/directories', { type: 'STAY_FILE_STATUS', code: `UAT${tag}`, name: `Giá trị thử ${tag}` }],
    review: ['review', 'POST', `${base}/${active.id}/reviews`, { reviewedOn: '2026-12-10', content: 'lệnh gọi thẳng' }],
    list: ['list', 'GET', `${base}?${list}`],
    stats: ['cards', 'GET', `${base}/list-stats?${list}`],
    detail: ['detail', 'GET', `${base}/${active.id}`],
    history: ['history', 'GET', `${base}/${active.id}/history`],
    exportList: ['export list', 'GET', `/stay-register/export/list?${list}`],
    exportLayout: ['export layout', 'GET', `/stay-register/export/layout?${list}`],
    exportFull: ['export full', 'GET', `/stay-register/export/full?${list}`],
  };
}

/** What the targets of the direct commands hold, to show that nothing changed. */
async function snapshot(ctx, targets) {
  const ids = targets.map((t) => t.id);
  const rows = await ctx.q.many(`SELECT "id", "status"::text AS status, "note", "assignedTeamId", "incidentId", "mergedIntoId", "updatedAt", "archivedAt" FROM "stay_entries" WHERE "id" = ANY($1) ORDER BY "id"`, [ids]);
  const reviews = await ctx.q.count(`SELECT count(*) n FROM "stay_entry_reviews" WHERE "entryId" = ANY($1)`, [ids]);
  const values = await ctx.q.count(`SELECT count(*) n FROM "directories" WHERE "type" LIKE 'STAY_%'`);
  return JSON.stringify({ rows, reviews, values, settings: await settingsNow(ctx) });
}

async function refusals(s, ctx, who, all, keys, status = forbidden) {
  const taken = [];
  for (const key of keys) {
    const [name, method, url, body] = all[key];
    const res = await ctx.call(who, method, url, body);
    if (!status(res)) taken.push(`${name}: ${said(res)}`);
  }
  s.check(`${who}: every direct command of the "Không" cells is refused (${keys.length} commands)`, taken.length === 0, taken);
}

const absent = async (s, page, name, testIds) => {
  const shown = [];
  for (const id of testIds) if (await has(page, id)) shown.push(id);
  s.check(name, shown.length === 0, shown);
};

/** Looks for the buttons of the officer's "Không" cells on the list, on a form and on the settings screen. */
async function hiddenFromOfficer(s, ctx, page, who, all) {
  const [active, over, , off] = all.targets;
  await ctx.ui.goList(page, 'tdc');
  await openFilters(ctx, page);
  await absent(s, page, `${who}: no import, import history or full export on the list`, ['stay-import', 'stay-import-history-open', 'stay-export-full']);
  await ctx.ui.goEntry(page, active.id);
  await tabOf(page, 'limitation');
  await absent(s, page, `${who}: no manual limitation on the form`, ['limitation-action-manual', 'limitation-action-not-applicable']);
  await ctx.ui.goEntry(page, off.id);
  await absent(s, page, `${who}: no "Đóng do đối soát"`, ['stay-reconcile']);
  await ctx.ui.goEntry(page, over.id);
  await absent(s, page, `${who}: no "Xoá kèm dữ liệu"`, ['stay-purge']);
  await page.goto(`${ctx.ui.WEB}/admin/settings`);
  await page.settle(1500);
  await absent(s, page, `${who}: no settings block of the registers`, ['stay-settings-section']);
}

// ── authorization of a test team ────────────────────────────────────────────────────────────────────────────────────
const teamConfig = async (ctx, teamId) => {
  const rows = data(await ctx.call('qt', 'GET', '/authz/teams'));
  const list = Array.isArray(rows) ? rows : (rows?.items ?? []);
  const row = list.find((t) => (t.teamId ?? t.id) === teamId);
  return row && { ...row, mode: row.config?.mode };
};

const SCENARIOS = {
  'SDC-08-01': {
    run: async (s, ctx) => {
      const page = await officerCells(s, ctx, 'cb1');
      const all = await commands(ctx);
      await hiddenFromOfficer(s, ctx, page, 'cb1', all);
      // "Xoá": the officer deletes only what they keep; R-NK here is an unlinked entry of T1 kept by someone else.
      const others = all.targets[0];
      await ctx.ui.goEntry(page, others.id);
      await absent(s, page, 'cb1: no "Xoá" on an entry of T1 that another officer keeps', ['stay-delete']);
      const before = await snapshot(ctx, all.targets);
      await refusals(s, ctx, 'cb1', all, ['preview', 'batches', 'errorFile', 'limitation', 'exportFull', 'reconcile', 'purge', 'settings', 'catalogue', 'remove']);
      s.check('nothing changed after the refused commands', (await snapshot(ctx, all.targets)) === before, { before, after: await snapshot(ctx, all.targets) });
    },
  },

  'SDC-08-02': {
    run: async (s, ctx) => {
      const page = await officerCells(s, ctx, 'tt1');
      await leaderCells(s, ctx, 'tt1', page);
      const all = await commands(ctx);
      const [, over, , off] = all.targets;
      await ctx.ui.goEntry(page, off.id);
      await absent(s, page, 'tt1: no "Đóng do đối soát"', ['stay-reconcile']);
      await ctx.ui.goEntry(page, over.id);
      await absent(s, page, 'tt1: no "Xoá kèm dữ liệu"', ['stay-purge']);
      await page.goto(`${ctx.ui.WEB}/admin/settings`);
      await page.settle(1500);
      await absent(s, page, 'tt1: no settings block of the registers', ['stay-settings-section']);
      const before = await snapshot(ctx, all.targets);
      await refusals(s, ctx, 'tt1', all, ['reconcile', 'purge', 'settings', 'catalogue'], (r) => r.status === 403);
      s.check('R-LECH is still in force, the ended entry whole, the settings unchanged', (await snapshot(ctx, all.targets)) === before, { before, after: await snapshot(ctx, all.targets) });
    },
  },

  'SDC-08-03': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('ld');
      for (const id of ['uat-e-R-DO-1', 'uat-e-R-T2-1']) {
        await ui.goEntry(page, id);
        s.check(`ld opens ${id.slice(6)} read only, with no "Sửa"`, (await has(page, 'stay-form')) && !(await has(page, 'stay-edit')) && !(await has(page, 'stay-save')), await ui.bodyText(page).then((t) => t.slice(0, 300)));
      }
      await reviewOnScreen(ctx, page, 'uat-e-R-DO-1', 'Rà soát của lãnh đạo');
      s.check('the review is recorded with ld as its writer', (await ctx.q.count(`SELECT count(*) n FROM "stay_entry_reviews" WHERE "entryId" = 'uat-e-R-DO-1' AND "createdById" = $1 AND "content" = 'Rà soát của lãnh đạo'`, [ui.L.userId('ld')])) === 1);
      await ui.goList(page, 'tdc');
      for (const [testId, name] of [['stay-export-list', 'Danh sách'], ['stay-export-layout', 'Theo mẫu sổ'], ['stay-export-full', 'Đầy đủ']]) {
        const file = await exportList(ctx, page, testId, `08-03-${testId}`);
        s.check(`ld downloads "${name}"`, !file.missing && file.rows > 0, file.missing ? 'no button' : file.rows);
      }
      await absent(s, page, 'ld: no add, import or import history on the list', ['stay-create', 'stay-import', 'stay-import-history-open', 'stay-add-from-record']);
      await absent(s, page, 'ld: no edit, delete or archive on the rows', ['btn-edit-uat-e-R-DO-1', 'btn-delete-uat-e-R-DO-1', 'btn-archive-uat-e-R-DO-1', 'btn-restore-uat-e-R-DO-1']);
      const url = page.url();
      await page.keyboard.press('Alt+n');
      await page.keyboard.press('F3');
      await page.settle(800);
      s.check('Alt+N and F3 open nothing', page.url().split('?')[0] === url.split('?')[0] && !(await has(page, 'stay-form')), page.url());
      await ui.goEntry(page, 'uat-e-R-TAY-1');
      await absent(s, page, 'ld: no restore, attach or delete on the form', ['stay-restore', 'stay-attach', 'stay-delete', 'stay-recognise-expiry', 'stay-archive']);
      const all = await commands(ctx);
      const before = await snapshot(ctx, all.targets);
      await refusals(s, ctx, 'ld', all, ['add', 'edit', 'remove', 'archive', 'unarchive', 'preview', 'batches', 'restore', 'expiry', 'undoRestore', 'limitation', 'attach', 'merge', 'unmerge', 'move', 'reconcile', 'purge', 'settings'], (r) => r.status === 403);
      s.check('no record changed', (await snapshot(ctx, all.targets)) === before, { before, after: await snapshot(ctx, all.targets) });
    },
  },

  'SDC-08-04': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('qt');
      const off = await diverged(ctx, '0804d');
      await ui.goEntry(page, off.id);
      const closed = await lifecycle(ctx, page, 'reconcile', 'hồ sơ gốc đã giải quyết');
      s.check('qt closes the diverged entry by reconciliation, said in words', (await statusOfEntry(ctx, off.id)) === 'RECONCILED' && closed.length > 0, closed);

      const over = await ended(ctx, `0804e-${ui.uniq()}`);
      await ui.goEntry(page, over.id);
      await page.getByTestId('stay-purge').click();
      await page.getByTestId('stay-purge-code').fill(over.code);
      await page.getByTestId('stay-purge-confirm').click();
      await page.settle(1500);
      s.check('qt deletes an ended entry with its data', (await statusOfEntry(ctx, over.id)) === 'GONE', await ui.bodyText(page).then((t) => t.slice(0, 300)));

      const key = 'CANH_BAO_THOI_HIEU_XANH_THANG';
      await page.goto(`${ui.WEB}/admin/settings`);
      await page.getByTestId(`stay-setting-${key}`).waitFor({ timeout: 90000 });
      const stored = await page.getByTestId(`stay-setting-${key}`).inputValue();
      const section = page.getByTestId('stay-settings-section');
      const saveSetting = async (value) => {
        await page.getByTestId(`stay-setting-${key}`).fill(value);
        await section.getByRole('button', { name: /^Lưu/ }).click();
        await page.settle(800);
        const confirm = section.getByRole('alertdialog').getByRole('button').first();
        if (await confirm.count()) await confirm.click();
        await page.settle(800);
        return ui.textOf(section);
      };
      try {
        const words = await saveSetting(String(Number(stored) + 1));
        s.check('qt changes a setting of the registers, said in words', /Đã lưu/.test(words) && (await settingsNow(ctx)).includes(String(Number(stored) + 1)), words.slice(-300));
      } finally {
        await saveSetting(stored);
      }

      await ctx.pg.query(`DELETE FROM "directories" WHERE "type" = 'STAY_FILE_STATUS' AND "name" = 'Đang mượn'`);
      const names = async (type) => (await ctx.q.many(`SELECT "name" FROM "directories" WHERE "type" = $1 AND "isActive" ORDER BY "order", "name"`, [type])).map((r) => r.name);
      const status = await names('STAY_FILE_STATUS');
      s.check('"Tình trạng hồ sơ" is loaded with Kiểm diện, Chưa kiểm diện, Mất', ['Kiểm diện', 'Chưa kiểm diện', 'Mất'].every((n) => status.includes(n)), status);
      const conclusions = await names('STAY_REVIEW_CONCLUSION');
      s.check('"Kết luận rà soát" has its four values', ['Tiếp tục TĐC', 'Đề xuất phục hồi', 'Đề xuất đình chỉ', 'Khác'].every((n) => conclusions.includes(n)), conclusions);
      const results = await ctx.q.many(`SELECT "name", "metadata"->'recordKinds' AS kinds FROM "directories" WHERE "type" = 'STAY_RESOLUTION_RESULT' AND "isActive" ORDER BY "order"`);
      s.check('"Kết quả giải quyết" is loaded with values for incidents and for cases', results.some((r) => !r.kinds || r.kinds.includes('INCIDENT')) && results.some((r) => !r.kinds || r.kinds.includes('CASE')), results);
      s.note(`"Kết quả giải quyết của sổ": ${JSON.stringify(results)}`);

      await page.goto(`${ui.WEB}/danh-muc`);
      await page.getByTestId('directories-page').waitFor({ timeout: 90000 });
      await page.settle();
      await page.getByRole('button', { name: /Tình trạng hồ sơ/ }).first().click();
      await page.settle();
      const listed = await ui.bodyText(page);
      s.check('the screen "Danh mục" lists them', ['Kiểm diện', 'Chưa kiểm diện', 'Mất'].every((n) => listed.includes(n)), listed.slice(0, 600));
      await page.getByTestId('btn-add-directory').click();
      const dialog = page.getByRole('dialog');
      await dialog.locator('select').first().selectOption('STAY_FILE_STATUS');
      await dialog.locator('#dir-field-code').fill(`DM${ui.uniq()}`);
      await dialog.locator('#dir-field-name').fill('Đang mượn');
      await dialog.getByRole('button', { name: /^(Thêm mới|Lưu|Tạo|Cập nhật)/ }).last().click();
      await page.settle(800);
      s.check('qt adds the value "Đang mượn"', (await names('STAY_FILE_STATUS')).includes('Đang mượn'), await ui.textOf(dialog));
      const sample = await unlinked(ctx, `0804f-${ui.uniq()}`);
      await ui.goEntry(page, sample.id, { edit: true });
      await page.getByTestId('stay-fileStatusId-trigger').click();
      const offered = (await page.locator('[data-testid^="stay-fileStatusId-option-"]').allInnerTexts()).map(ui.clean);
      s.check('the form offers "Đang mượn" at once', offered.includes('Đang mượn'), offered);
      await page.keyboard.press('Escape');

      // The team leader's operations, on records of another team.
      const number = `0804-T2-${ui.uniq()}/QĐ`;
      const added = await addByHand(ctx, page, { number, teamId: ui.L.TEAMS.t2.id, officerId: ui.L.userId('cb2') });
      s.check('qt adds an entry for T2', !!added.entry, [added.notice, added.trouble]);
      if (added.entry) {
        await editNote(ctx, page, added.entry.id, 'sửa bởi quản trị');
        s.check('qt edits it', (await entryOf(ctx, added.entry.id)).note === 'sửa bởi quản trị', await formTrouble(ctx, page));
        const words = await adjustLimitation(ctx, page, added.entry.id, '2032-02-02');
        s.check('qt sets its limitation day by hand', (await entryOf(ctx, added.entry.id)).d === '2032-02-02', words);
        await ui.goList(page, 'tdc', `?stdc_tk=${encodeURIComponent(`*~${added.entry.code}`)}`);
        const full = await exportList(ctx, page, 'stay-export-full', '08-04-full');
        s.check('qt exports "Đầy đủ"', !full.missing && full.text.includes(added.entry.code), full.rows);
      }
      const rows = [1, 2].map((i) => B.incidentRow(ctx, `${number}-X${i}`, { team: ui.L.TEAMS.t2.name, officer: B.fullName(ctx, 'cb2') }));
      await B.openImport(ctx, page, 'tdc');
      const shown = await B.preview(ctx, page, { name: '08-04-t2.xlsx', buffer: await B.workbook(ctx, B.INC, rows) });
      const done = shown.previewed ? await B.confirm(ctx, page) : shown;
      s.check('qt imports a two-row file of T2', (await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "decisionNumber" LIKE $1 AND "assignedTeamId" = $2`, [`${number}-X%`, ui.L.TEAMS.t2.id])) === 2, done);
    },
  },

  'SDC-08-05': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('kq');
      await ui.goList(page, 'tdc').catch(() => {});
      const addresses = ['/so-tam-dinh-chi', '/so-dinh-chi', '/so-tam-dinh-chi/uat-e-R-DO-1', '/so-tam-dinh-chi?lich_su_nhap=1'];
      for (const address of addresses) {
        await page.goto(`${ui.WEB}${address}`);
        await page.settle(1500);
        const words = await ui.bodyText(page);
        s.check(`${address}: said in Vietnamese that there is no permission, with a way back`, /không có quyền|không được phân quyền|Không có quyền/i.test(words) && /trang chủ|trang chính|Quay lại|Về/i.test(words), words.slice(0, 400));
        s.check(`${address}: no data of the register is shown`, !/TDC-\d{4}-\d{5}|QĐ-R-DO-1|Nội dung bản ghi mẫu/.test(words), words.slice(0, 400));
      }
      // Read in the sidebar only: the no-permission page itself names the register.
      await page.goto(`${ui.WEB}/dashboard`);
      await page.getByTestId('main-sidebar').waitFor({ timeout: 60000 });
      await page.settle(1500);
      const menu = await ui.textOf(page.getByTestId('main-sidebar'));
      // The group is shut until it is opened, so its own title is looked for as well as its two entries.
      s.check('the menu has no group of the registers', /Vụ việc/.test(menu) && !/Sổ tạm đình chỉ|Sổ đình chỉ|Tạm đình chỉ\s*[–-]\s*Đình chỉ/.test(menu), menu);
      const all = await commands(ctx);
      const keys = ['list', 'stats', 'detail', 'history', 'add', 'edit', 'remove', 'archive', 'preview', 'confirm', 'restore', 'review', 'limitation', 'attach', 'exportList', 'exportLayout', 'exportFull'];
      const leaks = [];
      const taken = [];
      for (const key of keys) {
        const [name, method, url, body] = all[key];
        const res = await ctx.call('kq', method, url, body);
        if (!forbidden(res)) taken.push(`${name}: ${said(res)}`);
        if (/TDC-\d{4}-\d{5}|Nội dung bản ghi mẫu/.test(res.text ?? '')) leaks.push(name);
      }
      s.check(`every direct command of kq is refused (${keys.length} commands)`, taken.length === 0, taken);
      s.check('no answer carries a code, a content or a name', leaks.length === 0, leaks);
      const anonymous = await fetch(`${ctx.base}/stay-register/entries?register=SUSPENSION&recordKind=INCIDENT`);
      s.check('a call with no session is refused as not signed in', anonymous.status === 401, anonymous.status);
    },
  },

  'SDC-08-06': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('cb1');
      const all = 'ACTIVE,RESTORED,EXPIRED,MOVED_TO_DISCONTINUATION,MERGED,RECONCILED'.replaceAll(',', '&stdc_status=');
      for (const text of ['88/QĐ-T2', 'kho hang binh tan']) {
        await ui.goList(page, 'tdc', `?stdc_tk=${encodeURIComponent(`*~${text}`)}&stdc_status=${all}`);
        s.check(`searching "${text}" does not find R-T2-1`, !(await ui.shows(ui.rowOf(page, 'uat-e-R-T2-1'), 2000)) && (await ui.total(page)) === 0, await ui.total(page));
      }
      await ui.goList(page, 'tdc');
      await openFilters(ctx, page);
      for (const [testId, typed, hidden] of [['filter-don-vi', 'so 2', ui.L.TEAMS.t2.name], ['filter-can-bo', 'Hoa', B.fullName(ctx, 'cb2')]]) {
        await page.getByTestId(`${testId}-trigger`).click();
        const search = page.getByTestId(`${testId}-search`);
        if (await search.count()) await search.fill(typed);
        await page.settle(300);
        const offered = (await page.locator(`[data-testid^="${testId}-option-"]`).allInnerTexts()).map(ui.clean);
        s.check(`the filter does not list "${hidden}"`, !offered.some((o) => o.includes(hidden)), offered);
        await page.keyboard.press('Escape');
      }
      await ui.goList(page, 'tdc');
      const file = await exportList(ctx, page, 'stay-export-list', '08-06-list');
      s.check('the export holds no row of T2', !file.missing && !file.text.includes('88/QĐ-T2') && !file.text.includes(ui.L.TEAMS.t2.name), file.text.slice(0, 400));
      const root = await ctx.q.one(`SELECT i."code", i."id" FROM "stay_entries" e JOIN "incidents" i ON i."id" = e."incidentId" WHERE e."id" = 'uat-e-R-T2-1'`);
      await ui.goEntry(page, 'uat-e-R-TAY-1');
      await page.getByTestId('stay-attach').click();
      await page.getByTestId('attach-search').fill(root.code);
      await page.settle(1200);
      s.check('the box of the source record does not offer the incident of T2', !(await has(page, `attach-pick-${root.id}`)), await ui.textOf(page.getByTestId('attach-list')));
      await page.goto(ui.entryUrl('uat-e-R-T2-1'));
      await page.locator('[data-testid^="stay-unreadable-"]').waitFor({ timeout: 45000 }).catch(() => {});
      await page.settle(1500);
      const words = await ui.bodyText(page);
      const alert = () => ui.textOf(page.locator('[data-testid^="stay-unreadable-"]'));
      const hidden = await alert();
      s.check('the address of R-T2-1 says "không tìm thấy", with a way back to the list', /không tìm thấy/i.test(hidden) && /danh sách/i.test(words), words.slice(-600));
      await page.goto(ui.entryUrl('uat-e-khong-co'));
      await page.locator('[data-testid^="stay-unreadable-"]').waitFor({ timeout: 45000 }).catch(() => {});
      await page.settle(1500);
      // "not found, or you may not view it" is one sentence for both: it is not the refusal for a missing permission.
      s.check('it is not the refusal for a missing permission: the words are those of an entry that does not exist', !!hidden && hidden === (await alert()) && !/không có quyền/i.test(words.replaceAll('hoặc bạn không có quyền xem bản ghi này', '')), [hidden, await alert()]);
      s.check('no code and no content of R-T2-1 is told', !words.includes('88/QĐ-T2') && !words.includes('Bình Tân'), words.slice(0, 400));
      const card = async (p) => Number((await ui.textOf(p.getByTestId('stay-card-active'))).replace(/\D+/g, ''));
      await ui.goList(page, 'tdc');
      const mine = await card(page);
      const ld = await ctx.page('ld');
      let ofUnit = 0;
      for (const team of [ui.L.TEAMS.t1.id, ui.L.TEAMS.t1n.id]) {
        await ui.goList(ld, 'tdc', `?stdc_don_vi=${team}`);
        ofUnit += await card(ld);
      }
      s.check('the card "Đang hiệu lực" of cb1 is the number of T1 and T1N', mine === ofUnit, { cb1: mine, ofUnit });
    },
  },

  'SDC-08-07': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const hc = await ctx.q.one(`SELECT e."id", e."code", e."decisionNumber" FROM "stay_entries" e WHERE e."id" = 'uat-e-R-HC'`);
      const all = 'ACTIVE,RESTORED,EXPIRED,MOVED_TO_DISCONTINUATION,MERGED,RECONCILED'.replaceAll(',', '&stdc_status=');
      const caseCard = async (page) => {
        await ui.goList(page, 'tdc', `?stdc_loai=CASE`);
        return { card: Number((await ui.textOf(page.getByTestId('tab-CASE'))).replace(/\D+/g, '')), total: await ui.total(page) };
      };
      const tt1 = await ctx.page('tt1');
      await ui.goList(tt1, 'tdc', `?stdc_loai=CASE&stdc_tk=${encodeURIComponent(`*~${hc.code}`)}&stdc_status=${all}`);
      s.check('tt1 finds R-HC', await ui.shows(ui.rowOf(tt1, hc.id)), await ui.total(tt1));
      const theirs = await caseCard(tt1);
      const cb1 = await ctx.page('cb1');
      for (const text of [hc.code, hc.decisionNumber]) {
        await ui.goList(cb1, 'tdc', `?stdc_loai=CASE&stdc_tk=${encodeURIComponent(`*~${text}`)}&stdc_status=${all}`);
        s.check(`cb1 does not find R-HC by "${text}"`, !(await ui.shows(ui.rowOf(cb1, hc.id), 2000)) && (await ui.total(cb1)) === 0, await ui.total(cb1));
      }
      const mine = await caseCard(cb1);
      // The restricted entries of the reach of T1 that tt1 reads and cb1 does not.
      const unreadable = await ctx.q.count(
        `SELECT count(*) n FROM "stay_entries" e JOIN "cases" c ON c."id" = e."caseId"
          WHERE e."register"::text = 'SUSPENSION' AND c."sensitivity"::text = 'RESTRICTED' AND e."status"::text = 'ACTIVE' AND e."archivedAt" IS NULL
            AND EXISTS (SELECT 1 FROM "case_governance_grants" g WHERE g."caseId" = c."id" AND g."granteeId" = $1)
            AND NOT EXISTS (SELECT 1 FROM "case_governance_grants" g WHERE g."caseId" = c."id" AND g."granteeId" = $2)`,
        [ui.L.userId('tt1'), ui.L.userId('cb1')],
      );
      s.check('the number of the kind "Vụ án" of cb1 is smaller by exactly the restricted entries cb1 cannot read', theirs.card - mine.card === unreadable && unreadable >= 1, { tt1: theirs, cb1: mine, unreadable });
      await ui.goList(cb1, 'tdc', `?stdc_loai=CASE`);
      const file = await exportList(ctx, cb1, 'stay-export-list', '08-07-list');
      s.check('the export of cb1 has no R-HC', !file.missing && !file.text.includes(hc.code), file.text.slice(0, 400));
      await cb1.goto(ui.entryUrl(hc.id));
      await cb1.locator('[data-testid^="stay-unreadable-"]').waitFor({ timeout: 45000 }).catch(() => {});
      await cb1.settle(1500);
      const words = await ui.bodyText(cb1);
      s.check('the address of R-HC says "không tìm thấy"', /không tìm thấy/i.test(words) && !words.includes(hc.code), words.slice(0, 400));
      const res = await ctx.call('cb1', 'POST', `/stay-register/entries/${hc.id}/reviews`, { reviewedOn: '2026-12-10', content: 'thử ghi của cb1', expectedUpdatedAt: await stamp(ctx, hc.id) });
      s.check('the review command of cb1 is refused', forbidden(res), said(res));
      s.check('R-HC has no new review', (await ctx.q.count(`SELECT count(*) n FROM "stay_entry_reviews" WHERE "entryId" = $1 AND "content" = 'thử ghi của cb1'`, [hc.id])) === 0);
    },
  },

  'SDC-08-08': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const { L } = ui;
      const qt = await ctx.page('qt');
      const open = async (query) => {
        await qt.goto(`${ui.WEB}/admin/phan-quyen${query}`);
        await qt.getByTestId('permissions-page').waitFor({ timeout: 90000 });
        await qt.settle(1000);
      };
      await open('?tab=templates');
      const templates = await ui.textOf(qt.getByTestId('templates-tab'));
      s.check('the templates "Sổ: cán bộ", "Sổ: tổ trưởng" and the leadership one are offered', templates.includes('Sổ: cán bộ') && templates.includes('Sổ: tổ trưởng') && /Lãnh đạo/.test(templates), templates.slice(0, 600));
      const all = data(await ctx.call('qt', 'GET', '/authz/templates'));
      const list = Array.isArray(all) ? all : (all?.items ?? []);
      const leadership = list.find((t) => t.code === 'STARTER_LEADERSHIP');
      await qt.getByTestId(`template-edit-${leadership.id}`).click();
      await qt.getByTestId('template-editor').waitFor();
      const matrix = await ui.textOf(qt.getByTestId('perm-matrix'));
      s.check('the screen has the two resources "Sổ TĐC" and "Sổ ĐC"', matrix.includes('Sổ TĐC') && matrix.includes('Sổ ĐC'), matrix.slice(0, 800));
      const checked = async (resource) => qt.locator(`[data-testid^="perm-view-${resource}-"]:checked`).getAttribute('data-testid').catch(() => null);
      s.check('the leadership template views both registers', !/NONE$/.test((await checked('suspensionEntries')) ?? 'NONE') && !/NONE$/.test((await checked('discontinuationEntries')) ?? 'NONE'), [await checked('suspensionEntries'), await checked('discontinuationEntries')]);
      await qt.getByTestId('template-cancel').click();

      const t10 = L.TEAMS.t10.id;
      const before = await teamConfig(ctx, t10);
      try {
        await open(`?tab=teams&team=${t10}`);
        await qt.getByTestId('team-config-panel').waitFor();
        await qt.getByTestId('team-mode-EXPLICIT').check();
        await qt.getByTestId('team-member-template').selectOption({ label: 'Sổ: cán bộ' });
        await qt.getByTestId('team-reason').fill('UAT gán mẫu Sổ: cán bộ cho tổ 10');
        await qt.getByTestId('team-save').click();
        // A team takes one template per role and the new one replaces the old (decision QĐ-16), so the screen first says what the
        // team loses and nothing is written until it is confirmed. The lines are read and checked: the register rights are not
        // among what is lost; then the administrator confirms knowingly.
        const lossConfirm = qt.getByTestId('loss-confirm');
        await ui.shows(lossConfirm, 60000);
        const lossLines = (await qt.locator('[data-testid^="loss-permission-"]').allInnerTexts()).map(ui.clean);
        s.check('before saving, the screen names what the team loses, and the register rights are not among them', lossLines.length > 0 && !lossLines.some((l) => /Sổ|đình chỉ/i.test(l)), lossLines);
        await lossConfirm.click();
        await qt.settle(1500);
        const saved = await teamConfig(ctx, t10);
        s.check('qt gives the template "Sổ: cán bộ" to T10 on the screen', saved?.mode === 'EXPLICIT', saved);
        const records = await ctx.call('kq', 'GET', '/incidents?limit=1');
        if (records.status !== 200) s.note(`after the team gets "Sổ: cán bộ" as its member template, kq is refused the list of Vụ việc (HTTP ${records.status}): the register template replaces what the role gave, and a team holds one member template only`);

        await open(`?tab=lookup&user=${L.userId('kq')}`);
        await qt.getByTestId('lookup-resource-suspensionEntries').waitFor({ timeout: 30000 });
        const lines = await ui.textOf(qt.getByTestId('lookup-resource-suspensionEntries'));
        s.check('the lookup of kq says where the view of "Sổ TĐC" comes from', /Cả tổ/.test(lines) && lines.includes('Sổ: cán bộ') && lines.includes(L.TEAMS.t10.name), lines);

        const kq = await ctx.page('kq');
        await ui.goList(kq, 'tdc');
        const menu = await B.registerMenu(ctx, kq);
        s.check('kq sees both registers in the menu', menu.includes('Sổ tạm đình chỉ') && menu.includes('Sổ đình chỉ'), menu.slice(0, 500));
        s.check('kq has no "Nhập từ Excel"', (await has(kq, 'stay-create')) && !(await has(kq, 'stay-import')));
        const number = `0808-${ui.uniq()}/QĐ`;
        const added = await addByHand(ctx, kq, { number, teamId: t10, officerId: L.userId('kq') });
        s.check('kq adds an entry by hand for T10', !!added.entry, [added.notice, added.trouble]);

        await open(`?tab=teams&team=${t10}`);
        await qt.getByTestId('team-config-panel').waitFor();
        await qt.getByTestId('team-remove-own').click();
        await qt.settle(500);
        if (await has(qt, 'team-reason')) await qt.getByTestId('team-reason').fill('UAT gỡ mẫu khỏi tổ 10').catch(() => {});
        if ((await has(qt, 'team-save')) && (await qt.getByTestId('team-save').isEnabled())) await qt.getByTestId('team-save').click();
        // Taking the template away takes its rights away, so the screen says what is lost before it writes anything; here the
        // register rights are exactly what the person means to take, so they must be among the lines, then it is confirmed.
        const removalConfirm = qt.getByTestId('loss-confirm');
        const asked = await ui.shows(removalConfirm, 60000);
        const removalLines = asked ? (await qt.locator('[data-testid^="loss-permission-"]').allInnerTexts()).map(ui.clean) : [];
        s.check('before taking the template away, the screen names what the team loses, the register rights among them', asked && removalLines.some((l) => /Sổ|đình chỉ/i.test(l)), removalLines);
        if (asked) await removalConfirm.click();
        await qt.settle(1500);
        const removed = await teamConfig(ctx, t10);
        s.check('qt takes the template away from T10 on the screen', removed?.mode !== 'EXPLICIT', removed);
        await kq.reload();
        await kq.settle(1500);
        await kq.goto(`${ui.WEB}/so-tam-dinh-chi`);
        await kq.settle(1500);
        const words = await ui.bodyText(kq);
        s.check('kq has lost the menu and is refused in words', /không có quyền|Không có quyền/i.test(words) && !words.includes(number), words.slice(0, 500));
        if (added.entry) s.check('the entry kq made is still there for qt', (await ctx.call('qt', 'GET', `/stay-register/entries/${added.entry.id}`)).status === 200);
      } finally {
        const now = await teamConfig(ctx, t10);
        const wanted = before?.mode ?? 'INHERIT';
        if (now && (now.mode ?? 'INHERIT') !== wanted) {
          await ctx.call('qt', 'PUT', `/authz/teams/${t10}`, { mode: wanted, overrides: [], expectedRevision: now.revision, reason: 'UAT trả lại tổ 10' });
        }
      }
    },
  },

  'SDC-08-09': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const { L } = ui;
      const t1 = L.TEAMS.t1.id;
      const current = await teamConfig(ctx, t1);
      const own = await ctx.q.many(`SELECT "teamId","isLeader" FROM "user_teams" WHERE "userId" = $1`, [L.userId('ht')]);
      const code = `UAT_PHAM_VI_${ui.uniq()}`;
      const made = await ctx.call('qt', 'POST', '/authz/templates', { name: code, code, entries: { 'read:SuspensionEntry': 'TEAM_TREE' }, reason: 'UAT bốn mức phạm vi xem' });
      if (made.status >= 300) return s.check('a template for the four levels can be made', false, said(made));
      const template = data(made);
      // There is no read of one team: the list row carries the whole configuration.
      const held = current?.config;
      const keep = {
        mode: held?.mode ?? 'INHERIT',
        memberTemplateId: held?.memberTemplateId ?? undefined,
        leaderTemplateId: held?.leaderTemplateId ?? undefined,
        overrides: (held?.overrides ?? []).map(({ permission, effect, reach, audience, reason, expiresAt }) => ({ permission, effect, reach: reach ?? undefined, audience, reason, expiresAt: expiresAt ?? undefined })),
      };
      const put = async (config) => ctx.call('qt', 'PUT', `/authz/teams/${t1}`, { ...config, expectedRevision: (await teamConfig(ctx, t1))?.revision ?? 0, reason: 'UAT bốn mức phạm vi xem' });
      // Precondition BR-18: an entry is read only with its source record, so ht reads every incident and case through a
      // second team that grants those two rights and nothing of the register (as the milestone-1 run does).
      const reading = `uat-ty-${code}`;
      await ctx.pg.query(`INSERT INTO "teams" ("id", "name", "code", "updatedAt") VALUES ($1, $1, $1, now())`, [reading]);
      const reader = await ctx.call('qt', 'POST', '/authz/templates', { name: `UAT_DOC_${code}`, code: `UAT_DOC_${code}`, entries: { 'read:Incident': 'ALL', 'read:Case': 'ALL' }, reason: 'UAT điều kiện BR-18' });
      const readingSet = await ctx.call('qt', 'PUT', `/authz/teams/${reading}`, { mode: 'EXPLICIT', memberTemplateId: data(reader)?.id, overrides: [], expectedRevision: 0, reason: 'UAT điều kiện BR-18' });
      if (readingSet.status !== 200) return s.check('ht can be given read of every source record', false, [said(reader), said(readingSet)]);
      s.adapter('ht reads every incident and case (BR-18) through a second team that grants nothing of the register');
      try {
        const set = await put({ ...keep, memberTemplateId: template.id });
        if (set.status !== 200) return s.check('the template is given to T1', false, said(set));
        await ctx.pg.query(`DELETE FROM "user_teams" WHERE "userId" = $1 AND "teamId" <> $2`, [L.userId('ht'), t1]);
        await ctx.pg.query(`INSERT INTO "user_teams" ("userId","teamId","isLeader") VALUES ($1,$2,false)`, [L.userId('ht'), reading]);

        const ofCb1 = await unlinked(ctx, `0809a-${ui.uniq()}`, { officer: 'cb1' });
        const cases = {
          'R-HT': 'uat-e-R-HT-1', 'bản ghi của cb1': ofCb1.id, 'R-T1N': 'uat-e-R-T1N', 'R-T2-1': 'uat-e-R-T2-1', 'R-KHONG-TO': 'uat-e-R-KHONG-TO',
        };
        const expected = {
          OWN: ['R-HT'],
          TEAM: ['R-HT', 'bản ghi của cb1'],
          TEAM_TREE: ['R-HT', 'bản ghi của cb1', 'R-T1N'],
          ALL: Object.keys(cases),
        };
        const words = { OWN: 'Chỉ của mình', TEAM: 'Đúng tổ', TEAM_TREE: 'Cả tổ', ALL: 'Toàn bộ' };
        const qt = await ctx.page('qt');
        const totals = {};
        for (const reach of Object.keys(expected)) {
          await qt.goto(`${ui.WEB}/admin/phan-quyen?tab=templates`);
          await qt.getByTestId(`template-edit-${template.id}`).click();
          await qt.getByTestId('template-editor').waitFor();
          if (await has(qt, 'template-advanced')) {
            if (!(await has(qt, `perm-view-suspensionEntries-${reach}`))) await qt.getByTestId('template-advanced').click();
          }
          const radio = qt.getByTestId(`perm-view-suspensionEntries-${reach}`);
          if (!(await radio.isChecked())) {
            await radio.check();
            await qt.getByTestId('template-reason').fill(`UAT mức ${words[reach]}`);
            await qt.getByTestId('template-save').click();
            await qt.settle(1200);
          } else await qt.getByTestId('template-cancel').click();
          const ht = await ctx.page('ht');
          const found = [];
          for (const [name, id] of Object.entries(cases)) {
            const entry = await entryOf(ctx, id);
            await ui.goList(ht, 'tdc', `?stdc_tk=${encodeURIComponent(`*~${entry.code}`)}&stdc_status=${'ACTIVE,RESTORED,EXPIRED,MOVED_TO_DISCONTINUATION,MERGED,RECONCILED'.replaceAll(',', '&stdc_status=')}`);
            if (await ui.shows(ui.rowOf(ht, id), expected[reach].includes(name) ? 15000 : 3000)) found.push(name);
          }
          s.check(`${words[reach]}: ht sees exactly ${expected[reach].join(', ')}`, JSON.stringify(found) === JSON.stringify(expected[reach]), { found });
          await ui.goList(ht, 'tdc');
          totals[reach] = await ui.total(ht);
          if (reach === 'OWN') {
            const mine = await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "custodyOfficerId" = $1 AND "status"::text = 'ACTIVE' AND "register"::text = 'SUSPENSION' AND "recordKind"::text = 'INCIDENT' AND "archivedAt" IS NULL`, [L.userId('ht')]);
            s.check('Chỉ của mình: the total line is the number of entries ht keeps', totals.OWN === mine, { total: totals.OWN, mine });
          }
          await qt.goto(`${ui.WEB}/admin/phan-quyen?tab=lookup&user=${L.userId('ht')}`);
          await qt.getByTestId('lookup-resource-suspensionEntries').waitFor({ timeout: 30000 });
          const said_ = await ui.textOf(qt.getByTestId('lookup-resource-suspensionEntries'));
          s.check(`${words[reach]}: the lookup of ht says that level`, said_.toLocaleLowerCase('vi').includes(words[reach].toLocaleLowerCase('vi')), said_);
          await ht.close();
        }
        s.check('the totals grow from level to level', totals.OWN < totals.TEAM && totals.TEAM < totals.TEAM_TREE && totals.TEAM_TREE < totals.ALL, totals);
      } finally {
        await ctx.pg.query(`DELETE FROM "user_teams" WHERE "userId" = $1`, [L.userId('ht')]);
        for (const m of own) await ctx.pg.query(`INSERT INTO "user_teams" ("userId","teamId","isLeader") VALUES ($1,$2,$3)`, [L.userId('ht'), m.teamId, m.isLeader]);
        const back = await put(keep);
        if (back.status !== 200) s.check('the permissions of T1 are put back', false, said(back));
      }
    },
  },

  'SDC-08-10': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      // Every line written before this scenario: a setting an earlier one changed has its own line, of another action.
      const known = (await ctx.q.many(`SELECT "id" FROM "audit_logs"`)).map((r) => r.id);
      const content = 'ZXQ-NOIDUNG-KIEMTRA lừa đảo qua mạng';
      const accused = 'ZXQ-BICAN Nguyễn Văn Kiểm';
      const tag = ui.uniq();
      const must = async (label, promise) => {
        const res = await promise;
        if (res.status >= 300) s.check(`precondition of the audit chain: ${label}`, false, said(res));
        return data(res);
      };
      const act = async (who, method, id, tail, body) => must(`${method} ${tail}`, ctx.call(who, method, `/stay-register/entries/${id}${tail}`, { expectedUpdatedAt: await stamp(ctx, id), ...body }));
      const made = await must('create', ctx.call('cb1', 'POST', '/stay-register/entries', {
        register: 'SUSPENSION', recordKind: 'CASE', crimeId: await crime(ctx), content, severity: 'NGHIEM_TRONG', occurredOn: '2020-01-01', receivedOn: '2026-02-02',
        decisionNumber: `0810-${tag}/QĐ`, decisionDate: '2026-03-03', assignedTeamId: ui.L.TEAMS.t1.id, custodyOfficerId: ui.L.userId('cb1'), requestKey: randomUUID(),
        accused: [{ fullName: accused, birthYear: 1990 }],
      }));
      const entry = made?.entry ?? made;
      const id = entry.id;
      const chain = [['tạo', 'STAY_ENTRY_CREATED', id]];
      await act('cb1', 'PATCH', id, '', { note: 'sửa để có dòng nhật ký' });
      chain.push(['sửa', 'STAY_ENTRY_UPDATED', id]);
      const conclusion = (await ctx.q.one(`SELECT "id" FROM "directories" WHERE "type" = 'STAY_REVIEW_CONCLUSION' AND "name" = 'Tiếp tục TĐC' LIMIT 1`)).id;
      await act('cb1', 'POST', id, '/reviews', { reviewedOn: '2026-12-10', conclusionId: conclusion, content: 'Đã rà soát' });
      chain.push(['ghi nhận rà soát', 'STAY_ENTRY_REVIEWED', id]);
      await act('tt1', 'POST', id, '/limitation/manual', { endsOn: '2031-05-05', reason: 'sửa tay' });
      chain.push(['sửa tay thời hiệu', 'STAY_ENTRY_LIMITATION_ADJUSTED', id]);
      const caseId = await ctx.ui.fixture(ctx, (S) => S.legalCase(ctx.pg, `VA-0810-${tag}`, { severity: 'NGHIEM_TRONG', occurredOn: '2020-01-01' }));
      await act('cb1', 'POST', id, '/attach', { recordId: caseId });
      chain.push(['gắn hồ sơ gốc', 'STAY_ENTRY_ATTACHED', id]);
      const source = await unlinked(ctx, `0810s-${tag}`, { kind: 'CASE', accused: [['ZXQ-BICAN Trần Thị Hai', 1991]], content });
      await act('cb1', 'POST', source.id, '/merge', { recordId: caseId, targetExpectedUpdatedAt: await stamp(ctx, id) });
      chain.push(['gộp', 'STAY_ENTRY_MERGED', source.id]);
      await act('cb1', 'POST', source.id, '/unmerge', { reason: 'gộp nhầm' });
      chain.push(['bỏ gộp', 'STAY_ENTRY_UNMERGED', source.id]);
      await act('cb1', 'POST', id, '/restore', { restoreDecisionNumber: `PH-${tag}`, restoreDecisionDate: '2026-12-10', restoreBasis: 'căn cứ phục hồi', restoreResult: 'DANG_DIEU_TRA_XAC_MINH' });
      chain.push(['phục hồi', 'STAY_ENTRY_RESTORED', id]);
      await act('cb1', 'POST', id, '/archive', {});
      chain.push(['lưu trữ', 'STAY_ENTRY_ARCHIVED', id]);
      await act('cb1', 'POST', id, '/unarchive', {});
      chain.push(['khôi phục lưu trữ', 'STAY_ENTRY_UNARCHIVED', id]);
      const due = await linked(ctx, '0810h', { occurredOn: '2015-01-01', D: '2025-01-01' });
      await act('cb1', 'POST', due.id, '/recognise-expiry', { decisionNumber: `HTH-${tag}`, decisionDate: '2026-12-10', result: 'TDC_HET_THOI_HIEU' });
      chain.push(['ghi nhận hết thời hiệu', 'STAY_ENTRY_EXPIRY_RECORDED', due.id]);

      const page = await ctx.page('tt1');
      await B.openImport(ctx, page, 'tdc');
      const shown = await B.preview(ctx, page, { name: `0810-${tag}.xlsx`, buffer: await B.workbook(ctx, B.CASE, [B.caseRow(ctx, `0810-X-${tag}`, { content, name: accused, year: '1990' })]) });
      const done = shown.previewed ? await B.confirm(ctx, page) : shown;
      const batch = await ctx.q.one(`SELECT "id" FROM "stay_import_batches" WHERE "fileName" = $1`, [`0810-${tag}.xlsx`]);
      s.check('precondition of the audit chain: an Excel run', !!batch, done);
      chain.push(['nhập Excel', 'STAY_IMPORT_CONFIRMED', batch?.id]);
      await must('export full', ctx.call('tt1', 'GET', `/stay-register/export/full?register=SUSPENSION&recordKind=CASE`).then((r) => ({ ...r, body: r.body ?? {} })));
      chain.push(['xuất Đầy đủ', 'STAY_ENTRIES_EXPORTED', null]);
      const setting = 'CANH_BAO_THOI_HIEU_XANH_THANG';
      const stored = JSON.parse(await settingsNow(ctx));
      const old = stored[setting] ?? stored.values?.[setting];
      await must('setting', ctx.call('qt', 'PUT', '/stay-register/settings', { values: { [setting]: String(Number(old) + 1) } }));
      const other = await unlinked(ctx, `0810d-${tag}`, { officer: 'cb1' });
      await must('delete', ctx.call('cb1', 'DELETE', `/stay-register/entries/${other.id}?expectedUpdatedAt=${encodeURIComponent(await stamp(ctx, other.id))}`));
      chain.push(['xoá', 'STAY_ENTRY_DELETED', other.id]);
      // A command of somebody without the permission: it must leave no "done" line.
      const denied = await ctx.call('cb1', 'PUT', '/stay-register/settings', { values: { [setting]: String(old) } });
      s.check('the refused command is refused', denied.status === 403, said(denied));

      const rows = await ctx.q.many(`SELECT "id","action","subject","subjectId","userId","createdAt","metadata"::text AS metadata FROM "audit_logs" WHERE NOT ("id" = ANY($1)) AND "action" NOT LIKE 'USER_%' ORDER BY "createdAt"`, [known]);
      for (const [name, action, subjectId] of chain) {
        const lines = rows.filter((r) => r.action === action && (subjectId == null || r.subjectId === subjectId || String(r.metadata).includes(subjectId)));
        s.check(`one line for "${name}"`, lines.length === 1 && !!lines[0].userId, { action, subjectId, found: lines.length, actions: rows.map((r) => r.action) });
      }
      const settingsLines = rows.filter((r) => String(r.metadata).includes(setting));
      s.check('one line for the changed setting, by qt', settingsLines.length === 1 && settingsLines[0].userId === ui.L.userId('qt'), settingsLines.map((r) => [r.action, r.userId]));
      const dirty = rows.filter((r) => /ZXQ-(NOIDUNG|BICAN)/.test(`${r.metadata} ${r.subject} ${r.subjectId}`));
      s.check('no line of the trail carries the content or a name of an accused', dirty.length === 0, dirty.map((r) => [r.action, r.metadata?.slice(0, 200)]));

      const qt = await ctx.page('qt');
      await qt.goto(`${ui.WEB}/activity-log`);
      await qt.settle(2000);
      const screen = await ui.bodyText(qt);
      s.check('the audit screen says the operations in words, not codes', !/STAY_[A-Z_]+/.test(screen), (screen.match(/STAY_[A-Z_]+/g) ?? []).slice(0, 10));
      const found = await ctx.call('qt', 'GET', `/audit-logs?tk=${encodeURIComponent('*~ZXQ-')}&search=ZXQ-&limit=50`);
      const hits = data(found);
      s.check('the search of the audit screen finds no line with the two markers', Array.isArray(hits) ? hits.length === 0 : (hits?.items ?? []).length === 0, said(found));
      const csv = await ctx.call('qt', 'GET', '/audit-logs/export.csv');
      s.check('the exported trail holds neither marker', csv.status === 200 && !/ZXQ-(NOIDUNG|BICAN)/.test(csv.text), csv.status);
      await ctx.call('qt', 'PUT', '/stay-register/settings', { values: { [setting]: String(old) } });
    },
  },

  'SDC-08-11': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('cb1');
      const tag = ui.uniq();
      const t1 = ui.L.TEAMS.t1.id;
      const crimeId = await crime(ctx);
      const fill = async (o) => {
        await ui.goNew(page, 'tdc');
        await ui.pick(page, 'stay-recordKind', 'CASE');
        await ui.pickTyped(page, 'stay-crimeId', '173');
        await ui.pick(page, 'stay-severity', 'NGHIEM_TRONG');
        await page.getByTestId('stay-content').fill(`0811 ${o.name}`);
        await page.getByTestId('stay-receivedOn').fill('2026-02-02');
        await page.getByTestId('stay-occurredOn').fill(o.occurredOn ?? '2025-12-01');
        await ui.pick(page, 'stay-assignedTeamId', t1);
        await tabOf(page, 'decision');
        await page.getByTestId('stay-decisionNumber').fill(o.number);
        await page.getByTestId('stay-decisionDate').fill(o.decisionDate ?? '2026-03-03');
        if (o.birthYear !== undefined) {
          await tabOf(page, 'accused');
          await page.getByRole('button', { name: /Thêm bị can/ }).first().click();
          await page.getByTestId('stay-accused-0-fullName').fill('Nguyễn Văn Thử');
          await page.getByTestId('stay-accused-0-birthYear').fill(String(o.birthYear));
        }
        await page.keyboard.press('F2');
        await page.locator('[data-testid="stay-list-notice"], [data-testid="stay-errors"], [data-testid="stay-error"], [role="alert"]').first().waitFor({ timeout: 30000 }).catch(() => {});
        await page.settle(600);
      };
      const stored = (number) => ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "decisionNumber" = $1`, [number]);
      const long = (n) => `${tag}-${'Q'.repeat(n)}`.slice(0, n);
      const bad = [
        { name: 'lượt 1: ngày QĐ ngày mai', number: `0811-1-${tag}`, decisionDate: '2026-12-12', field: 'stay-field-decisionDate', says: /sau hôm nay|tương lai/i },
        { name: 'lượt 2: ngày QĐ trước ngày tiếp nhận', number: `0811-2-${tag}`, decisionDate: '2026-02-01', field: 'stay-field-decisionDate', says: /trước ngày tiếp nhận/i },
        { name: 'lượt 3: ngày xảy ra sau ngày tiếp nhận', number: `0811-3-${tag}`, occurredOn: '2026-02-03', field: 'stay-field-occurredOn', says: /sau ngày tiếp nhận|tiếp nhận/i },
        { name: 'lượt 4: năm sinh 1899', number: `0811-4-${tag}`, birthYear: 1899, field: 'stay-panel-accused', says: /1900|năm sinh/i },
        { name: 'lượt 4d: năm sinh 2027', number: `0811-4d-${tag}`, birthYear: 2027, field: 'stay-panel-accused', says: /2026|năm sinh/i },
      ];
      for (const o of bad) {
        await fill(o);
        const beside = await ui.textOf(page.getByTestId(o.field));
        const whole = await ui.bodyText(page);
        s.check(`${o.name}: not saved`, (await stored(o.number)) === 0);
        s.check(`${o.name}: said in Vietnamese beside the field, with no code`, o.says.test(beside) && !/STAY_[A-Z_]+|decisionDate|occurredOn|birthYear/.test(whole), beside.slice(0, 400));
        s.check(`${o.name}: the other cells keep what was typed`, (await page.getByTestId('stay-content').inputValue()) === `0811 ${o.name}`);
      }
      await fill({ name: 'lượt 5: số QĐ 51 ký tự', number: long(51) });
      const typed = await page.getByTestId('stay-decisionNumber').inputValue().catch(() => null);
      const kept = await ctx.q.many(`SELECT length("decisionNumber") AS n FROM "stay_entries" WHERE "content" = '0811 lượt 5: số QĐ 51 ký tự'`);
      s.check('lượt 5: a decision number of 51 characters is not stored whole', !kept.some((r) => r.n > 50), { kept, typed });
      if (kept.length) s.note(`the form cuts the 51st character (maxlength) and saves ${kept[0].n}: the scenario expects a message beside the field instead`);
      s.check('lượt 5: said beside the field that the number is too long', kept.length === 0 && /50/.test(await ui.textOf(page.getByTestId('stay-field-decisionNumber'))), { kept });
      const good = [
        { name: 'lượt 1b: ngày QĐ hôm nay', number: `0811-1b-${tag}`, decisionDate: '2026-12-11' },
        { name: 'lượt 2b: ngày QĐ bằng ngày tiếp nhận', number: `0811-2b-${tag}`, decisionDate: '2026-02-02' },
        { name: 'lượt 3b: ngày xảy ra bằng ngày tiếp nhận', number: `0811-3b-${tag}`, occurredOn: '2026-02-02' },
        { name: 'lượt 4b: năm sinh 1900', number: `0811-4b-${tag}`, birthYear: 1900 },
        { name: 'lượt 4c: năm sinh 2026', number: `0811-4c-${tag}`, birthYear: 2026 },
        { name: 'lượt 5b: số QĐ 50 ký tự', number: long(50) },
      ];
      for (const o of good) {
        await fill(o);
        s.check(`${o.name}: saved`, (await stored(o.number)) === 1, await formTrouble(ctx, page));
      }
      const body = (over) => ({
        register: 'SUSPENSION', recordKind: 'CASE', crimeId, content: '0811 gọi thẳng', receivedOn: '2026-02-02', occurredOn: '2025-12-01',
        decisionNumber: `0811-API-${tag}`, decisionDate: '2026-03-03', assignedTeamId: t1, requestKey: randomUUID(), ...over,
      });
      const direct = {
        'lượt 1': body({ decisionDate: '2026-12-12' }),
        'lượt 2': body({ decisionDate: '2026-02-01' }),
        'lượt 3': body({ occurredOn: '2026-02-03' }),
        'lượt 4': body({ accused: [{ fullName: 'Nguyễn Văn Thử', birthYear: 1899 }] }),
        'lượt 4d': body({ accused: [{ fullName: 'Nguyễn Văn Thử', birthYear: 2027 }] }),
        'lượt 5': body({ decisionNumber: long(51) }),
        'lượt 6': body({ fileStatusId: 'khong-co-that' }),
      };
      const before = await ctx.q.count(`SELECT count(*) n FROM "stay_entries"`);
      for (const [name, payload] of Object.entries(direct)) {
        const res = await ctx.call('cb1', 'POST', '/stay-register/entries', payload);
        const error = res.body?.error ?? res.body;
        s.check(`${name} sent directly: refused with a code`, res.status >= 400 && res.status < 500 && typeof (error?.code ?? res.body?.code) === 'string', said(res));
      }
      s.check('no entry was made by the direct commands', (await ctx.q.count(`SELECT count(*) n FROM "stay_entries"`)) === before);
    },
  },

  'SDC-08-12': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('tt1');
      const bad = [];
      const native = async (where) => {
        const n = await page.locator('main select, [role="dialog"] select').count();
        if (n) bad.push(`${where}: ${n} native select`);
      };
      /** Opens a box and says whether it has a search field and narrows on an unaccented part. */
      const typeable = async (where, testId) => {
        const trigger = page.getByTestId(`${testId}-trigger`);
        if (!(await trigger.count())) return;
        await trigger.first().click();
        const options = page.locator(`[data-testid^="${testId}-option-"]`);
        await ui.shows(options, 4000);
        const search = page.getByTestId(`${testId}-search`);
        const count = await options.count();
        if (count > 0 && !(await search.count())) bad.push(`${where} ${testId}: no search field (${count} options)`);
        else if (count > 1) {
          const target = ui.clean(await options.last().innerText());
          // The words of the name itself: an article is shown as "Điều N · name", some with a note after it.
          const name = target.replace(/^Điều \d+\s*·\s*/, '').replace(/\s*\(ngoài PC02\)$/, '');
          const words = name.split(/\s+/).filter(Boolean); // a number is a word: "Tổ 1" abbreviates to "t1"
          const bare = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
          const tries = [['unaccented part', bare(words.slice(-2).join(' '))]];
          if (words.length > 1) tries.push(['abbreviation', bare(words.slice(0, 4).map((w) => w[0]).join(''))]);
          for (const [kind, typed] of tries) {
            if (!typed) continue;
            await search.fill(typed);
            await page.settle(250);
            const shown = (await options.allInnerTexts()).map(ui.clean);
            if (!shown.includes(target)) bad.push(`${where} ${testId}: ${kind} "${typed}" does not find "${target}"`);
          }
        }
        await page.keyboard.press('Escape');
      };
      for (const [register, where] of [['tdc', 'S-01'], ['dc', 'S-03']]) {
        await ui.goList(page, register);
        await openFilters(ctx, page);
        await native(where);
        const boxes = await page.locator('[data-testid^="filter-"][data-testid$="-trigger"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').slice(0, -8)));
        for (const box of boxes) await typeable(where, box);
      }
      for (const [id, where] of [['uat-e-R-TAY-1', 'S-02'], ['uat-e-R-DC-1', 'S-04']]) {
        await page.goto(ui.entryUrl(id, { register: where === 'S-04' ? 'dc' : 'tdc', edit: true }));
        await page.getByTestId('stay-form').waitFor({ timeout: 90000 });
        await page.settle();
        for (const box of ['stay-crimeId', 'stay-severity', 'stay-fileStatusId', 'stay-resolutionResultId', 'stay-assignedTeamId', 'stay-custodyOfficerId']) await typeable(where, box);
        await native(where);
      }
      const dialogs = [
        ['S-05', 'tdc', 'stay-import', ['stay-import-sheet']],
        ['S-11', 'tdc', 'stay-import-history-open', []],
        ['Thêm từ Vụ việc/Vụ án', 'tdc', 'stay-add-from-record', ['add-from-record', 'add-record']],
      ];
      for (const [where, register, opener, boxes] of dialogs) {
        await ui.goList(page, register);
        await page.getByTestId(opener).click();
        await page.settle(800);
        await native(where);
        for (const box of boxes) await typeable(where, box);
        const open = await page.locator('[role="dialog"] [data-testid$="-trigger"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').slice(0, -8)));
        for (const box of open) await typeable(where, box);
      }
      await ui.goEntry(page, 'uat-e-R-DO-1');
      for (const [where, button] of [['S-06', 'stay-restore'], ['S-07', 'stay-recognise-expiry'], ['S-08', 'review-record']]) {
        if (!(await has(page, button))) {
          s.note(`${where}: no button ${button} on R-DO-1`);
          continue;
        }
        // The reviews are on the tab of the limitation; the other two buttons are on the bar of the form.
        if (button === 'review-record') await tabOf(page, 'limitation');
        await page.getByTestId(button).click();
        await page.settle(800);
        await native(where);
        const boxes = await page.locator('[role="dialog"] [data-testid$="-trigger"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').slice(0, -8)));
        for (const box of boxes) await typeable(where, box);
        await ui.goEntry(page, 'uat-e-R-DO-1');
      }
      await ui.goEntry(page, 'uat-e-R-TAY-1');
      await page.getByTestId('stay-attach').click();
      await page.getByTestId('attach-search').waitFor();
      await native('S-09');
      const incidents = await ctx.page('cb1');
      const open = await ctx.q.one(`SELECT "id" FROM "incidents" WHERE "code" = 'VV-XM-1'`);
      await incidents.goto(`${ui.WEB}/vu-viec/${open.id}/edit`);
      await incidents.settle(2500);
      const suspend = incidents.getByRole('button', { name: /^Tạm đình chỉ$/ }).first();
      if (await suspend.count()) {
        await suspend.click();
        await incidents.settle(800);
        const n = await incidents.locator('[role="dialog"] select').count();
        if (n) bad.push(`S-10: ${n} native select`);
      } else s.note('S-10: no "Tạm đình chỉ" button on the form of VV-XM-1');
      const qt = await ctx.page('qt');
      await qt.goto(`${ui.WEB}/admin/settings`);
      await qt.getByTestId('stay-settings-section').waitFor({ timeout: 90000 });
      const inSettings = await qt.getByTestId('stay-settings-section').locator('select').count();
      if (inSettings) bad.push(`S-12: ${inSettings} native select`);
      s.check('every choice box of the new screens and dialogs is a type-to-search box', bad.length === 0, bad);
    },
  },

  'SDC-08-14': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const incidentOf = await incident(ctx, '0814', { status: 'DA_PHAN_CONG', decisionNumber: undefined, history: undefined });
      const qt = await ctx.page('qt');
      const flag = async (on) => {
        await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = $1 WHERE "key" = 'stay-register'`, [on]);
        await ui.L.sleep(1300);
      };
      s.adapter('the switch "stay-register" was turned in the database: the product has no screen and no command for feature switches');
      await flag(false);
      try {
        const cb1 = await ctx.page('cb1');
        await cb1.goto(`${ui.WEB}/so-tam-dinh-chi`);
        await cb1.settle(2000);
        const words = await ui.bodyText(cb1);
        s.check('switched off: cb1 has no menu group of the registers', !/Sổ tạm đình chỉ\s*Sổ đình chỉ/.test(words), words.slice(0, 500));
        s.check('switched off: the address says so in Vietnamese with a way back', /đang tắt|chưa được bật|không khả dụng|không sử dụng được|Không tìm thấy/i.test(words) && /trang chủ|trang chính|Quay lại|Về/i.test(words), words.slice(0, 500));
        const direct = await ctx.call('cb1', 'GET', '/stay-register/entries?register=SUSPENSION&recordKind=INCIDENT');
        s.check('switched off: the direct command is refused', direct.status === 403 || direct.status === 404, said(direct));
        await cb1.goto(`${ui.WEB}/vu-viec/${incidentOf.id}/edit`);
        await cb1.settle(2500);
        await cb1.getByRole('button', { name: /^Tạm đình chỉ$/ }).first().click();
        await cb1.getByTestId('suspend-decision-number').fill('160/QĐ-TĐC');
        await cb1.getByTestId('suspend-decision-date').fill('2026-12-10');
        await cb1.getByTestId('suspend-reasons-trigger').click();
        await cb1.locator('[data-testid^="suspend-reasons-option-"]').first().click();
        await cb1.keyboard.press('Escape');
        await cb1.getByTestId('suspend-basis-clause').fill('điểm a khoản 1 Điều 148 BLTTHS');
        await cb1.getByTestId('suspend-basis-content').fill('chưa xác định được đối tượng');
        if (await has(cb1, 'suspend-severity-trigger')) await ui.pick(cb1, 'suspend-severity', 'NGHIEM_TRONG').catch(() => {});
        if (await has(cb1, 'suspend-occurred-on')) await cb1.getByTestId('suspend-occurred-on').fill('2025-12-01');
        await cb1.getByTestId('btn-suspend-save').click();
        await cb1.settle(2000);
        const after = await ui.bodyText(cb1);
        const entry = await ctx.q.one(`SELECT "id", "code" FROM "stay_entries" WHERE "incidentId" = $1`, [incidentOf.id]);
        s.check('switched off: the suspension is saved and makes its entry', (await ctx.q.incident(incidentOf.code)).status === 'TAM_DINH_CHI' && !!entry, after.slice(0, 500));
        s.check('switched off: the message names the register code but offers no link', !!entry && after.includes(entry.code) && (await cb1.locator(`a[href*="/so-tam-dinh-chi/"]`).count()) === 0, after.slice(0, 500));
        s.check('switched off: the form of the incident has no band to the register', !(await has(cb1, 'register-link-banner')));
      } finally {
        await flag(true);
      }
      const cb1 = await ctx.page('cb1');
      await qt.close();
      await ui.goList(cb1, 'tdc', `?stdc_tk=${encodeURIComponent(`*~${incidentOf.code}`)}`);
      const entries = await ctx.q.many(`SELECT "id","status"::text AS status,"decisionNumber","previousStatus"::text AS previous FROM "stay_entries" WHERE "incidentId" = $1`, [incidentOf.id]);
      s.check('switched on again: exactly one entry in force, with the decision and the status before', entries.length === 1 && entries[0].status === 'ACTIVE' && entries[0].decisionNumber === '160/QĐ-TĐC' && entries[0].previous === 'DA_PHAN_CONG', entries);
      s.check('the list finds it by the code of the incident', !!entries[0] && (await ui.shows(ui.rowOf(cb1, entries[0].id))), await ui.total(cb1));
      await cb1.goto(`${ui.WEB}/vu-viec/${incidentOf.id}`);
      s.check('the form of the incident now has the band', await ui.shows(cb1.getByTestId('register-link-banner'), 60000));
    },
  },

  'SDC-08-15': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('tt1');
      const count = () => ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "register"::text = 'DISCONTINUATION'`);
      const before = await count();
      await ui.goNew(page, 'dc');
      const trigger = page.getByTestId('stay-recordKind-trigger');
      let offered = [];
      if ((await trigger.count()) && (await trigger.isEnabled())) {
        await trigger.click();
        offered = (await page.locator('[data-testid^="stay-recordKind-option-"]').allInnerTexts()).map(ui.clean);
        await page.keyboard.press('Escape');
      }
      const shownKind = await ui.textOf(page.getByTestId('stay-field-recordKind'));
      s.check('the new form of the discontinuation register has the kind "Vụ án" only', /Vụ án/.test(shownKind) && !offered.some((o) => /Vụ việc/.test(o)), { shownKind, offered });
      const res = await ctx.call('tt1', 'POST', '/stay-register/entries', {
        register: 'DISCONTINUATION', recordKind: 'INCIDENT', crimeId: await crime(ctx), content: '0815', decisionNumber: `0815-${ui.uniq()}`, decisionDate: '2026-03-03',
        receivedOn: '2026-02-02', assignedTeamId: ui.L.TEAMS.t1.id, requestKey: randomUUID(),
      });
      s.check('the direct command is refused, saying that the register takes cases only', res.status >= 400 && res.status < 500 && /Vụ án|STAY_[A-Z_]*(KIND|CASE)/.test(JSON.stringify(res.body)), said(res));
      await B.openImport(ctx, page, 'dc');
      const file = await B.workbook(ctx, B.INC, [B.incidentRow(ctx, `0815-${ui.uniq()}`), B.incidentRow(ctx, `0815-${ui.uniq()}`)]);
      await page.getByTestId('stay-import-file').setInputFiles({ name: '0815.xlsx', mimeType: B.XLSX_TYPE, buffer: file });
      await page.settle(1000);
      const sheet = page.getByTestId('stay-import-sheet-trigger');
      let sheets = [];
      if ((await sheet.count()) && (await sheet.isEnabled())) {
        await sheet.click();
        sheets = (await page.locator('[data-testid^="stay-import-sheet-option-"]').allInnerTexts()).map(ui.clean);
        await page.keyboard.press('Escape');
      }
      const field = await ui.textOf(page.getByTestId('stay-import-sheet-field'));
      s.check('the import of the discontinuation register offers the sheet "Vụ án ĐC" only', !sheets.some((t) => /Vụ việc/.test(t)) && /Vụ án ĐC/.test(`${field} ${sheets.join(' ')}`), { field, sheets });
      const form = new FormData();
      form.append('file', new Blob([file], { type: B.XLSX_TYPE }), '0815.xlsx');
      form.append('register', 'DISCONTINUATION');
      form.append('sheet', B.INC.sheet);
      const direct = await fetch(`${ctx.base}/stay-register/import/preview`, { method: 'POST', headers: { Authorization: `Bearer ${ctx.tk.tt1}` }, body: form });
      const answer = await direct.text();
      s.check('the preview with the incident sheet is refused in words', direct.status >= 400 && direct.status < 500, `${direct.status} ${answer.slice(0, 300)}`);
      s.check('the discontinuation register holds what it held, and no incident', (await count()) === before && (await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "register"::text = 'DISCONTINUATION' AND "recordKind"::text = 'INCIDENT'`)) === 0, { before, after: await count() });
    },
  },

  'SDC-08-16': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('cb1');
      const typed = 'đang gõ dở';
      // Edit mode is reached the way a person reaches it: from the record, by "Sửa". The step before the form is then a
      // step of the app, which "back" takes without loading another page. (A form opened by its address has another
      // document behind it, and "back" raises the browser's own leave question, which the runner answers yes.)
      await ui.goList(page, 'tdc');
      await ui.goEntry(page, 'uat-e-R-TAY-1');
      await page.getByTestId('stay-edit').first().click();
      await ui.shows(page.getByTestId('stay-note'), 60000);
      await page.settle();
      const old = (await entryOf(ctx, 'uat-e-R-TAY-1')).note;
      const note = () => page.getByTestId('stay-note').inputValue().catch(() => null);
      const here = () => new URL(page.url()).pathname.endsWith('/uat-e-R-TAY-1/edit');
      await page.getByTestId('stay-note').fill(typed);
      /** The leaf "Vụ việc" of the sidebar, its group opened when shut. */
      const incidentsLink = async () => {
        const link = page.locator('[data-testid="main-sidebar"] a[href="/vu-viec"]').first();
        if (!(await link.isVisible())) await page.getByTestId('main-sidebar').getByRole('button', { name: /^Vụ việc/ }).first().click();
        return link;
      };
      const menu = await incidentsLink();
      const asked = async (leave) => {
        const before = page.confirms.length;
        page.confirmNext = false;
        await leave();
        await page.waitForTimeout(600);
        const dialog = page.getByRole('dialog').or(page.getByRole('alertdialog'));
        let words = page.confirms.slice(before).join(' ');
        if (!words && (await dialog.count())) {
          words = ui.clean(await dialog.first().innerText());
          await dialog.first().getByRole('button', { name: /Ở lại|Tiếp tục sửa|Huỷ|Hủy|Không/ }).first().click();
        }
        await page.settle();
        return words;
      };
      const viaMenu = await asked(() => menu.click());
      s.check('the menu item asks before leaving', !!viaMenu && here() && (await note()) === typed, { viaMenu, url: page.url(), note: await note() });
      const viaBack = await asked(() => page.goBack().catch(() => {}));
      s.check('the back button asks before leaving', !!viaBack && here() && (await note()) === typed, { viaBack, url: page.url(), note: await note() });
      // A reload is a "beforeunload" of the browser: it is dismissed here, so the page and its text stay.
      let unload = false;
      page.removeAllListeners('dialog');
      page.on('dialog', (d) => {
        unload = d.type() === 'beforeunload';
        void d.dismiss();
      });
      await page.keyboard.press('F5').catch(() => {});
      await page.evaluate(() => window.location.reload()).catch(() => {});
      await page.waitForTimeout(800);
      s.check('a reload or a closed tab asks before losing the text', unload && here() && (await note()) === typed, { unload, note: await note() });
      page.removeAllListeners('dialog');
      page.on('dialog', (d) => {
        page.confirms.push(d.message());
        void d.accept();
      });
      try {
        await page.getByTestId('stay-note').focus();
        await page.keyboard.press('F2');
        await page.settle(1500);
        const before = page.confirms.length;
        await (await incidentsLink()).click();
        await page.settle(1000);
        s.check('after saving, leaving asks nothing', page.confirms.length === before && new URL(page.url()).pathname.startsWith('/vu-viec'), { asked: page.confirms.slice(before), url: page.url() });
      } finally {
        await ctx.pg.query(`UPDATE "stay_entries" SET "note" = $1 WHERE "id" = 'uat-e-R-TAY-1'`, [old]);
      }
    },
  },

  'SDC-08-17': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('cb1');
      await ui.goEntry(page, 'uat-e-R-DO-1');
      const before = new URL(page.url()).pathname;
      await page.evaluate(() => {
        sessionStorage.setItem('accessToken', 'het.han.roi');
        localStorage.removeItem('refreshToken');
        sessionStorage.removeItem('refreshToken');
      });
      await page.context().clearCookies();
      await tabOf(page, 'history');
      await page.waitForTimeout(1500);
      await page.settle();
      // The history was already read with the form: when the tab asks the server nothing, a command of the record does.
      if (!/login|dang-nhap/.test(page.url())) {
        s.adapter('the tab "Lịch sử" sent no request (read with the form): the server was asked by recording a review');
        // Opening the box already asks the server for its choices: the ended session may take the page away here, with
        // nothing left to type into.
        await tabOf(page, 'limitation').catch(() => {});
        await page.getByTestId('review-record').click().catch(() => {});
        await page.waitForTimeout(1500);
        if (!/login|dang-nhap/.test(page.url())) {
          await page.getByTestId('review-content').fill('hết phiên', { timeout: 5000 }).catch(() => {});
          await ui.pickTyped(page, 'review-conclusion', '', 'Tiếp tục TĐC').catch(() => {});
          await page.getByTestId('review-dialog-confirm').click({ timeout: 5000 }).catch(() => {});
        }
        await page.waitForTimeout(1500);
        await page.settle();
      }
      const words = await ui.bodyText(page);
      s.check('the person is told that the session has ended and is brought to the sign-in', /phiên[^.]*(hết|đã hết)|đăng nhập lại/i.test(words) && /login|dang-nhap/.test(page.url()), { url: page.url(), words: words.slice(0, 300) });
      s.check('no blank page', words.length > 20, words);
      await page.locator('input[type="password"]').first().waitFor({ timeout: 30000 });
      await page.locator('input:not([type="password"]):not([type="hidden"]):not([type="checkbox"])').first().fill(ui.L.username('cb1'));
      await page.locator('input[type="password"]').first().fill(ctx.accounts.password);
      await page.locator('button[type="submit"]').first().click();
      await page.getByTestId('stay-form').waitFor({ timeout: 60000 }).catch(() => {});
      await page.settle();
      s.check('after signing in again the form of R-DO-1 is open', new URL(page.url()).pathname === before, page.url());
    },
  },

  'SDC-08-18': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('tt1');
      const total = () => ctx.q.count(`SELECT count(*) n FROM "stay_entries"`);
      const batches = () => ctx.q.count(`SELECT count(*) n FROM "stay_import_batches"`);
      const tag = ui.uniq();
      // F-300 of the sample file: 300 sound rows of the incident sheet.
      const file = await B.workbook(ctx, B.INC, Array.from({ length: 300 }, (_, i) => B.incidentRow(ctx, `0818-${tag}-${i + 1}`)));
      await B.openImport(ctx, page, 'tdc');
      const shown = await B.preview(ctx, page, { name: `F-300-${tag}.xlsx`, buffer: file });
      s.check('F-300 is previewed and not yet confirmed', shown.previewed, shown.error);
      const [n, b] = [await total(), await batches()];
      await page.reload();
      await page.getByTestId('stay-search').waitFor({ timeout: 90000 });
      await page.settle(1000);
      const words = await ui.bodyText(page);
      s.check('after the reload the preview is gone', !(await has(page, 'stay-import-step-preview')));
      s.check('the screen says that the preview was lost and the file must be chosen again', /xem trước[^.]*(mất|không còn)|chọn lại tệp|chọn tệp lại/i.test(words), words.slice(0, 600));
      s.check('nothing was written, no import run made', (await total()) === n && (await batches()) === b);
      await page.getByTestId('stay-import-history-open').click();
      await page.settle(800);
      // The history itself is read, not the page: the notice of the lost preview behind it names the file too.
      const history = page.getByTestId('stay-import-history');
      await history.locator('[data-testid="stay-history-table"], [data-testid="stay-history-empty"]').waitFor({ timeout: 60000 });
      const listedRuns = await ui.textOf(history);
      s.check('the import history has no new run', !listedRuns.includes(`F-300-${tag}.xlsx`), listedRuns.slice(0, 600));
      await page.keyboard.press('Escape');
      await B.openImport(ctx, page, 'tdc');
      const again = await B.preview(ctx, page, { name: `F-300-${tag}.xlsx`, buffer: file });
      const done = again.previewed ? await B.confirm(ctx, page) : again;
      s.check('chosen again, the file is previewed and imported', (await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "decisionNumber" LIKE $1`, [`0818-${tag}-%`])) === 300, done);
    },
  },

  'SDC-08-19': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const { L } = ui;
      const tag = ui.uniq();
      const numbers = [`70-${tag}/QĐ-TĐC`, `0819-${tag}-2`, `0819-${tag}-3`];
      const importer = await ctx.page('tt1');
      await B.openImport(ctx, importer, 'tdc');
      const rows = numbers.map((no, i) => B.caseRow(ctx, no, { date: i === 0 ? '04/04/2026' : '10/02/2026', occurred: i === 0 ? '12/03/2022' : '10/10/2022', severity: i === 0 ? 'INT' : 'NT' }));
      const file = `L-HC-${tag}.xlsx`;
      const shown = await B.preview(ctx, importer, { name: file, buffer: await B.workbook(ctx, B.CASE, rows) });
      const done = shown.previewed ? await B.confirm(ctx, importer) : shown;
      const made = await B.entriesByNumber(ctx, numbers[0]);
      if (!s.check('precondition: the run L-HC has three entries', made.length === 1 && (await B.entriesByNumber(ctx, numbers[2])).length === 1, [done, shown.rows])) return;
      const id = made[0].id;
      const caseCode = `VA-HC-2-${tag}`;
      const caseId = await ui.fixture(ctx, (S) => S.legalCase(ctx.pg, caseCode, { restricted: true }));
      for (const reader of ['ld', 'qt']) {
        await ctx.pg.query(
          `INSERT INTO "case_governance_grants" ("id","caseId","granteeId","capabilities","startsAt","createdById") VALUES ($1,$2,$3,$4,'2026-01-01',$5)`,
          [`uat-grant-${tag}-${reader}`, caseId, L.userId(reader), JSON.stringify(['read_sensitive']), L.userId('qt')],
        );
      }
      const attached = await ctx.call('qt', 'POST', `/stay-register/entries/${id}/attach`, { recordId: caseId, expectedUpdatedAt: await stamp(ctx, id) });
      if (!s.check('precondition: the entry is attached to the restricted case', attached.status < 300, said(attached))) return;
      await ctx.pg.query(`UPDATE "stay_entries" SET "custodyOfficerId" = $2, "limitationEndsOn" = '2027-03-12' WHERE "id" = $1`, [id, L.userId('cb1')]);
      const hc = await entryOf(ctx, id);
      const all = 'ACTIVE,RESTORED,EXPIRED,MOVED_TO_DISCONTINUATION,MERGED,RECONCILED'.replaceAll(',', '&stdc_status=');

      const look = async (who) => {
        const page = await ctx.page(who);
        await ui.goList(page, 'tdc', `?stdc_loai=CASE&stdc_status=${all}`);
        const cards = await page.locator('[data-testid^="stay-card-"]').evaluateAll((els) => Object.fromEntries(els.map((e) => [e.getAttribute('data-testid'), Number(e.innerText.replace(/\D+/g, ''))])));
        const out = { page, total: await ui.total(page), tab: Number((await ui.textOf(page.getByTestId('tab-CASE'))).replace(/\D+/g, '')), cards };
        const found = {};
        for (const [name, text] of [['number', numbers[0]], ['code', hc.code]]) {
          await ui.goList(page, 'tdc', `?stdc_loai=CASE&stdc_tk=${encodeURIComponent(`*~${text}`)}&stdc_status=${all}`);
          found[name] = await ui.shows(ui.rowOf(page, id), 2500);
        }
        return { ...out, found };
      };
      const ld = await look('ld');
      s.check('ld finds the entry by its decision number', ld.found.number, ld.found);
      const tt = await look('tt1');
      s.check('tt1 finds it neither by the number nor by the code', !tt.found.number && !tt.found.code, tt.found);
      const hidden = await ctx.q.count(
        `SELECT count(*) n FROM "stay_entries" e JOIN "cases" c ON c."id" = e."caseId"
          WHERE e."register"::text = 'SUSPENSION' AND c."sensitivity"::text = 'RESTRICTED' AND e."assignedTeamId" IN ('uat-t1','uat-t1n')
            AND NOT EXISTS (SELECT 1 FROM "case_governance_grants" g WHERE g."caseId" = c."id" AND g."granteeId" = $1)`,
        [L.userId('tt1')],
      );
      s.note(`ld (all teams): total ${ld.total}, tab ${ld.tab}; tt1 (T1 tree): total ${tt.total}, tab ${tt.tab}; restricted entries of T1 tt1 cannot read: ${hidden}`);
      // ld also reads other teams: the comparison is made on the unit of the entry.
      const ofUnit = async (who) => {
        const page = await ctx.page(who);
        await ui.goList(page, 'tdc', `?stdc_loai=CASE&stdc_status=${all}&stdc_don_vi=uat-t1`);
        const out = { total: await ui.total(page), card: Number((await ui.textOf(page.getByTestId('stay-card-active'))).replace(/\D+/g, '')) };
        await page.close();
        return out;
      };
      const [a, b] = [await ofUnit('ld'), await ofUnit('tt1')];
      const unreadableOfT1 = await ctx.q.count(
        `SELECT count(*) n FROM "stay_entries" e JOIN "cases" c ON c."id" = e."caseId"
          WHERE e."register"::text = 'SUSPENSION' AND c."sensitivity"::text = 'RESTRICTED' AND e."assignedTeamId" = 'uat-t1' AND e."archivedAt" IS NULL
            AND NOT EXISTS (SELECT 1 FROM "case_governance_grants" g WHERE g."caseId" = c."id" AND g."granteeId" = $1)
            AND EXISTS (SELECT 1 FROM "case_governance_grants" g WHERE g."caseId" = c."id" AND g."granteeId" = $2)`,
        [L.userId('tt1'), L.userId('ld')],
      );
      // The reverse as well: the sample data holds a restricted case of T1 that only tt1 was granted.
      const unreadableByLdOnly = await ctx.q.count(
        `SELECT count(*) n FROM "stay_entries" e JOIN "cases" c ON c."id" = e."caseId"
          WHERE e."register"::text = 'SUSPENSION' AND c."sensitivity"::text = 'RESTRICTED' AND e."assignedTeamId" = 'uat-t1' AND e."archivedAt" IS NULL
            AND EXISTS (SELECT 1 FROM "case_governance_grants" g WHERE g."caseId" = c."id" AND g."granteeId" = $1)
            AND NOT EXISTS (SELECT 1 FROM "case_governance_grants" g WHERE g."caseId" = c."id" AND g."granteeId" = $2)`,
        [L.userId('tt1'), L.userId('ld')],
      );
      const expected = unreadableOfT1 - unreadableByLdOnly;
      s.check('for one unit, the total lines differ by exactly the cases each cannot read', a.total - b.total === expected && unreadableOfT1 >= 1, { ld: a, tt1: b, unreadableOfT1, unreadableByLdOnly });
      s.check('and so does the card "Đang hiệu lực"', a.card - b.card === expected, { ld: a, tt1: b, expected });

      const page = tt.page;
      await ui.goList(page, 'tdc', `?stdc_loai=CASE`);
      for (const testId of ['stay-export-list', 'stay-export-layout', 'stay-export-full']) {
        const out = await exportList(ctx, page, testId, `08-19-${testId}`);
        s.check(`${testId}: no row carries the decision number`, !out.missing && !out.text.includes(numbers[0]) && !out.text.includes(hc.code), out.missing ? 'no button' : out.rows);
      }
      await ui.goList(page, 'tdc');
      await page.getByTestId('stay-add-from-record').click();
      await page.settle(800);
      const search = page.getByRole('dialog').locator('input[type="text"], input[type="search"], input[role="combobox"]').first();
      if (await search.count()) {
        await search.fill(caseCode);
        await page.settle(1200);
      }
      const offered = await ui.textOf(page.getByRole('dialog'));
      s.check('"Thêm từ Vụ án" does not offer the restricted case', !offered.includes(`Vụ án mẫu ${caseCode}`), offered.slice(0, 400));
      await ui.goList(page, 'tdc', `?stdc_loai=CASE`);
      await page.getByTestId('stay-import-history-open').click();
      await page.settle(800);
      const run = page.getByRole('dialog').getByText(file, { exact: false }).first();
      if (s.check('the run L-HC is in the import history', (await run.count()) > 0, await ui.textOf(page.getByRole('dialog')))) {
        const batch = await ctx.q.one(`SELECT "id" FROM "stay_import_batches" WHERE "fileName" = $1`, [file]);
        await ui.goList(page, 'tdc', `?stdc_loai=CASE&stdc_luot_nhap=${batch.id}&stdc_status=${all}`);
        s.check('the run shows the two ordinary entries only', (await ui.total(page)) === 2 && !(await has(page, `stay-row-${id}`)), await ui.total(page));
      }
      await page.goto(`${ui.entryUrl(id)}?tab=history`);
      await page.locator('[data-testid^="stay-unreadable-"]').waitFor({ timeout: 45000 }).catch(() => {});
      await page.settle(1500);
      const words = await ui.bodyText(page);
      s.check('the address of the entry says "không tìm thấy" and tells nothing of it', /không tìm thấy/i.test(words) && !words.includes(hc.code) && !words.includes(numbers[0]), words.slice(0, 400));
      const history = await ctx.call('tt1', 'GET', `/stay-register/entries/${id}/history`);
      s.check('its history is "not found" to the direct command', history.status === 404 && !JSON.stringify(history.body).includes(hc.code), said(history));

      await B.openImport(ctx, page, 'tdc');
      const dup = await B.preview(ctx, page, { name: `08-19-dup-${tag}.xlsx`, buffer: await B.workbook(ctx, B.CASE, [B.caseRow(ctx, numbers[0], { date: '04/04/2026', severity: 'IT', occurred: '12/03/2022' })]) });
      const row = dup.rows[0];
      s.check('the duplicate line says only "trùng với một bản ghi anh/chị không xem được"', !!row && /trùng với một bản ghi anh\/chị không xem được/i.test(row.duplicate ?? '') && !String(row.duplicate).includes(hc.code), row);
      s.check('and offers only "Bỏ qua"', !!row && row.choices.every((c) => c.id === 'SKIP'), row?.choices);

      const bells = (who) => ctx.q.many(`SELECT "id","title","message","link" FROM "notifications" WHERE "userId" = $1`, [L.userId(who)]);
      const before = [await bells('tt1'), await bells('cb1')].map((l) => new Set(l.map((r) => r.id)));
      const J = require('../m2-jobs.cjs');
      const job = await J.alertJob(ctx.db, { now: '2026-12-12T07:00:00+07:00' });
      s.check('the alert job ran', job.code === 0, job.out.slice(-400));
      for (const [i, who] of ['tt1', 'cb1'].entries()) {
        const fresh = (await bells(who)).filter((r) => !before[i].has(r.id));
        s.check(`${who} gets no bell about the entry`, !fresh.some((r) => `${r.title} ${r.message} ${r.link}`.includes(hc.code) || String(r.link).includes(id)), fresh);
      }
      s.note(`alert job: ${String(job.out ?? '').slice(-200)}`);
    },
  },
};

module.exports = {
  SCENARIOS,
  PREPARE: B.ownNamesUnique,
  SEEDED_FAULT: {
    // R-T2-1 is moved into the unit of cb1: the scope scenario (SDC-08-06) must see it and fail.
    break: (ctx) => ctx.pg.query(`UPDATE "stay_entries" SET "assignedTeamId" = 'uat-t1' WHERE "id" = 'uat-e-R-T2-1'`),
    restore: (ctx) => ctx.pg.query(`UPDATE "stay_entries" SET "assignedTeamId" = 'uat-t2' WHERE "id" = 'uat-e-R-T2-1'`),
  },
};
