/**
 * The screens of group 04 as a person drives them (restoration, recognised expiry, their undo), shared by the two
 * modules of that group. Not a module of scenarios.
 */
const B = require('./lane-b2-lib.cjs');

/** A suspended incident of T1 with its entry in force, the decision of 03/03/2026. Returns { id, code, entry }. */
const held = (ctx, tag, entry = {}, record = {}) =>
  B.linkedIncident(ctx, tag, { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08', D: '2028-03-08', ...entry }, record);

/** The same, its limitation passed 12 days ago (R-HET-1). */
const expired = (ctx, tag, entry = {}, record = {}) => held(ctx, tag, { severity: 'IT_NGHIEM_TRONG', occurredOn: '2021-11-29', D: '2026-11-29', ...entry }, record);

async function open(ctx, page, entryId, register = 'tdc') {
  await ctx.ui.goEntry(page, entryId, { register });
}

/** The test ids of the action bar of the entry that are on screen (the top bar only). */
const barOf = (page) =>
  page.evaluate(() =>
    ['stay-restore', 'stay-recognise-expiry', 'stay-undoRestore', 'stay-undoExpiry', 'stay-edit', 'stay-delete', 'stay-archive', 'stay-review', 'stay-attach'].filter((id) => document.querySelector(`[data-testid="${id}"]`)),
  );

async function openRestore(ctx, page) {
  await ctx.ui.tid(page, 'stay-restore').click();
  await ctx.ui.shows(ctx.ui.tid(page, 'restore-dialog'));
  await page.settle(600);
}

/** Every word of the dialog, one line. */
const dialogWords = (ctx, page, testId = 'restore-dialog') => ctx.ui.textOf(ctx.ui.tid(page, testId));

/** Fills the cells given; `result` is true for "the first of the catalogue", `target` a value of the two statuses. */
async function fillRestore(ctx, page, { number, date, basis, result, target } = {}) {
  const { ui } = ctx;
  if (target !== undefined) await ui.pick(page, 'restore-target', target);
  if (number !== undefined) await ui.tid(page, 'restore-decision-number').fill(number);
  if (date !== undefined) await ui.tid(page, 'restore-decision-date').fill(date);
  if (basis !== undefined) await ui.tid(page, 'restore-basis').fill(basis);
  if (result && (await ui.tid(page, 'restore-result-trigger').count())) {
    await ui.tid(page, 'restore-result-trigger').click();
    const option = page.locator('[data-testid^="restore-result-option-"]').first();
    await ui.shows(option);
    await option.click();
  }
}

async function confirmRestore(page) {
  await page.locator('[data-testid="btn-restore-confirm"]').click();
  await page.waitForTimeout(600);
  await page.settle();
}

/** Restores the entry on screen with a full, valid form. Returns the words of the notice (or of the dialog). */
async function restoreOnScreen(ctx, page, { number, date = '2026-12-10', basis = 'đã bắt được đối tượng', target } = {}) {
  await openRestore(ctx, page);
  const before = await dialogWords(ctx, page);
  await fillRestore(ctx, page, { number, date, basis, result: true, target });
  await confirmRestore(page);
  const done = ctx.ui.tid(page, 'restore-done');
  await ctx.ui.shows(done, 15000);
  return { before, done: (await done.count()) ? await ctx.ui.textOf(done) : null, after: await dialogWords(ctx, page) };
}

/** The history rows of an incident's status, oldest first, with their instant in milliseconds. */
const statusRows = (ctx, incidentId) =>
  ctx.q.many(
    `SELECT "fromStatus"::text AS f, "toStatus"::text AS t, (extract(epoch FROM "createdAt") * 1000)::bigint::text AS ms FROM "incident_status_history" WHERE "incidentId" = $1 ORDER BY "createdAt"`,
    [incidentId],
  );

const incidentCells = async (ctx, id) =>
  ctx.q.one(
    `SELECT "status"::text AS status, "investigatorId", to_char("deadline", 'YYYY-MM-DD') AS deadline, "soQuyetDinhPhucHoiVV" AS number, to_char("ngayPhucHoiVV", 'YYYY-MM-DD') AS day, "ketQuaPhucHoiVuViec"::text AS result, "soLanTamDinhChiVV" AS times FROM "incidents" WHERE "id" = $1`,
    [id],
  );

const card = async (ctx, page, key) => {
  const el = ctx.ui.tid(page, `stay-card-${key}`);
  await ctx.ui.shows(el);
  await page.settle();
  return Number(/\d[\d.]*/.exec(await el.innerText())?.[0].replace(/\./g, ''));
};

module.exports = { held, expired, open, barOf, openRestore, dialogWords, fillRestore, confirmRestore, restoreOnScreen, statusRows, incidentCells, card };
