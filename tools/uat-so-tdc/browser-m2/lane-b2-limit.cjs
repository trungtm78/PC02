/**
 * Shared steps of group 05: a hand-typed entry made on the form, the cell of the list, the register export, the alert
 * job and the bell. Not a module of scenarios: the runner loads `gNN*.cjs` only.
 */
const B = require('./lane-b2-lib.cjs');
const H = require('./list-helpers.cjs');
const J = require('../m2-jobs.cjs');

const said = (r) => `${r.status} ${String(r.text ?? JSON.stringify(r.body)).slice(0, 300)}`;
const pageWords = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');

/** Creates a hand-typed entry of an incident of T1 on the form. Returns what the form said before saving, and the row. */
async function typeEntry(ctx, page, { severity, occurredOn, receivedOn, content, number = `05/QĐ-${B.uniq()}`, decisionDate = '2026-06-02' }) {
  const { ui } = ctx;
  await ui.goNew(page, 'tdc');
  await ui.pick(page, 'stay-recordKind', 'INCIDENT');
  const crime = (await ctx.pg.query(`SELECT "id", "code" FROM "crimes" WHERE "articleNo" = 173 AND "isActive" ORDER BY "code" LIMIT 1`)).rows[0];
  await ui.tid(page, 'stay-crimeId-trigger').click();
  await ui.tid(page, 'stay-crimeId-search').fill('trom cap');
  await ui.tid(page, `stay-crimeId-option-${crime.code}`).click();
  await ui.tid(page, 'stay-content').fill(content);
  if (severity) await ui.pick(page, 'stay-severity', severity);
  if (occurredOn) await ui.tid(page, 'stay-occurredOn').fill(occurredOn);
  await ui.pick(page, 'stay-assignedTeamId', ui.L.TEAMS.t1.id);
  if (receivedOn) {
    if (!(await ui.tid(page, 'stay-receivedOn').isVisible())) await B.entryTab(page, 'limitation');
    if (!(await ui.tid(page, 'stay-receivedOn').isVisible())) await B.entryTab(page, 'general');
    await ui.tid(page, 'stay-receivedOn').fill(receivedOn);
  }
  await B.entryTab(page, 'decision');
  await ui.tid(page, 'stay-decisionNumber').fill(number);
  await ui.tid(page, 'stay-decisionDate').fill(decisionDate);
  await B.entryTab(page, 'limitation');
  await ui.shows(ui.tid(page, 'limitation-date').or(ui.tid(page, 'limitation-insufficient')).first(), 20000);
  await page.settle(500);
  const form = await ui.textOf(ui.tid(page, 'limitation-section'));
  await ui.tid(page, 'stay-save').first().click();
  await ui.shows(page.getByRole('status').filter({ hasText: /Đã lưu bản ghi/ }), 30000);
  await ui.listReady(page);
  const row = (await ctx.pg.query(`SELECT "id", "code", to_char("limitationEndsOn", 'YYYY-MM-DD') AS d, "limitationMode"::text AS mode FROM "stay_entries" WHERE "decisionNumber" = $1`, [number])).rows[0];
  if (!row) throw new Error(`the entry was not saved: ${(await pageWords(page)).slice(0, 400)}`);
  return { ...row, form };
}

/** The "Thời hiệu" cell of an entry in the list: its words, the level of its badge and whether it is flagged overdue. */
async function cellOf(ctx, page, entry, { register = 'tdc', everyStatus = false, tab } = {}) {
  const { ui } = ctx;
  await ui.goList(page, register);
  if (tab) await ui.tid(page, `tab-${tab}`).click();
  await ui.listReady(page);
  if (everyStatus) await H.allStatuses(ctx, page);
  await H.search(ctx, page, entry.code);
  const row = ui.rowOf(page, entry.id);
  if (!(await ui.shows(row, 8000))) return { found: false, text: '', level: null, cells: {}, row: '' };
  const cells = (await ui.table(page)).rows.find((r) => r.id === entry.id).cells;
  const badge = row.locator('[data-level]');
  return {
    found: true,
    cells,
    row: ui.clean(await row.innerText()),
    text: cells['Thời hiệu'] ?? '',
    level: (await badge.count()) ? await badge.first().getAttribute('data-level') : null,
  };
}

/** The register exported as the list shows it, both kinds of record: { code: the "Thời hiệu" words }. */
async function exportedLimitations(ctx, page, name) {
  const { ui } = ctx;
  const out = {};
  for (const tab of ['INCIDENT', 'CASE']) {
    await ui.goList(page, 'tdc');
    await ui.tid(page, `tab-${tab}`).click();
    await ui.listReady(page);
    // The export buttons stand in the filter panel.
    await B.openFilters(ctx, page);
    if (!(await ui.tid(page, 'stay-export-list').count())) throw new Error('the list offers no export of what it shows');
    const file = await ui.download(page, () => ui.tid(page, 'stay-export-list').click(), `${name}-${tab}`);
    const [sheet] = await ui.readWorkbook(file.path);
    const { header, rows, codeColumn } = H.dataRows(sheet);
    const column = header.findIndex((h) => /Thời hiệu/.test(h));
    if (column < 0 || codeColumn < 0) throw new Error(`the exported file has no "Mã" or "Thời hiệu" column: ${header.join(' | ')}`);
    for (const r of rows) out[String(r[codeColumn]).trim()] = String(r[column] ?? '').replace(/\s+/g, ' ').trim();
  }
  return out;
}

/** The alert job at the instant given, limited to the entries of the scenario. */
async function alertJob(ctx, now, entryIds) {
  const done = await J.alertJob(ctx.db, { now, entryIds });
  if (done.code !== 0) throw new Error(`the alert job failed: ${String(done.out).slice(-600)}`);
  return done.result;
}

const noticesOf = async (ctx, who) => ctx.q.many(`SELECT "id", "type"::text AS type, "title", "message", "link", "isRead", "metadata" FROM "notifications" WHERE "userId" = $1`, [ctx.ui.L.userId(who)]);
/** How many bells `who` holds about one entry. */
const bellsAbout = async (ctx, who, entry) => (await noticesOf(ctx, who)).filter((n) => n.metadata?.entryId === entry.id || String(n.link ?? '').includes(entry.id)).length;

/** Opens the bell of the header and returns the words of each notification shown. */
async function openBell(ctx, page) {
  const { ui } = ctx;
  await ui.tid(page, 'notification-bell').click();
  await ui.shows(ui.tid(page, 'notification-dropdown'));
  await page.settle(600);
  return (await page.locator('[data-testid="notification-item"]').allInnerTexts()).map(ui.clean);
}
const badge = async (ctx, page) => Number(/\d+/.exec(await ctx.ui.textOf(ctx.ui.tid(page, 'notification-badge')))?.[0] ?? 0);
const bellItem = (page, code) => page.locator('[data-testid="notification-item"]').filter({ hasText: code }).first();

/** The history tab of the entry on screen, its lines newest first. */
async function historyRows(ctx, page) {
  await B.entryTab(page, 'history');
  await ctx.ui.shows(ctx.ui.tid(page, 'stay-history-list').or(ctx.ui.tid(page, 'stay-history-empty')).first());
  return (await page.locator('[data-testid="stay-history-row"]').allInnerTexts()).map(ctx.ui.clean);
}

/** A command of an entry sent straight to the server, with the stamp of now. */
async function command(ctx, who, entryId, path, body) {
  const e = await ctx.q.entryById(entryId);
  return ctx.call(who, 'POST', `/stay-register/entries/${entryId}/${path}`, { expectedUpdatedAt: B.iso(e.updatedAt), ...body });
}

/** A button of the limitation tab, its dialog filled and confirmed. Returns the dialog's words after the click. */
async function adjustLimitation(ctx, page, action, { endsOn, reason, close = true } = {}) {
  const { ui } = ctx;
  // A box left open by a refusal covers the tabs.
  if (!(await ui.tid(page, 'limitation-adjust-confirm').count())) {
    await B.entryTab(page, 'limitation');
    await ui.tid(page, `limitation-action-${action}`).click();
  }
  await ui.shows(ui.tid(page, 'limitation-adjust-confirm'));
  if (endsOn !== undefined) await ui.tid(page, 'limitation-adjust-ends-on').fill(endsOn);
  if (reason !== undefined) await ui.tid(page, 'limitation-adjust-reason').fill(reason);
  await ui.tid(page, 'limitation-adjust-confirm').click();
  await page.waitForTimeout(600);
  await page.settle();
  const done = (await ui.tid(page, 'limitation-adjust-done').count()) === 1;
  const words = ui.clean(await page.locator('[role="dialog"]').last().innerText().catch(() => ''));
  if (done && close) {
    await ui.tid(page, 'limitation-adjust-close').click();
    await page.settle(600);
  }
  return { done, words };
}

module.exports = { said, pageWords, typeEntry, cellOf, exportedLimitations, alertJob, noticesOf, bellsAbout, openBell, badge, bellItem, historyRows, command, adjustLimitation };
