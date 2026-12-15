/**
 * Shared helpers of the screen scenarios of groups 06-12 and of the examples (g00): workbooks typed on the product's own
 * import template, the import dialog, and a few readers. The file is not a plugin (the runner loads gNN*.cjs only).
 */
const path = require('node:path');

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Columns of the owner's workbook (the same numbers SDC-06-01 compares the template with, header by header). */
const INC = { sheet: 'Vụ việc TĐC', crime: 2, abbr: 3, content: 4, occurred: 5, severity: 6, assignNo: 7, assignDate: 8, no: 9, date: 10, clause: 11, basis: 12, limit: 13, fileStatus: 14, result: 15, team: 16, officer: 17, note: 18 };
const CASE = { sheet: 'Vụ án TĐC', crime: 2, content: 3, occurred: 4, severity: 5, ktNo: 6, ktDate: 7, no: 8, date: 9, accKt: 10, accStay: 11, name: 12, year: 13, clause: 14, basis: 15, limit: 16, fileStatus: 17, result: 18, team: 19, officer: 20, note: 21 };
const FIRST_DATA_ROW = 5;

const fullName = (ctx, label) => {
  const [, last, first] = ctx.ui.L.PEOPLE[label];
  return `${last} ${first}`;
};
const t1 = (ctx) => ctx.ui.L.TEAMS.t1.name;

let template = null;
/** The template as the server gives it to tt1. */
async function templateBuffer(ctx) {
  if (!template) {
    const res = await fetch(`${ctx.base}/stay-register/import/template`, { headers: { Authorization: `Bearer ${ctx.tk.tt1}` } });
    if (!res.ok) throw new Error(`import template: HTTP ${res.status}`);
    template = Buffer.from(await res.arrayBuffer());
  }
  return template;
}

const excel = (ctx) => new (ctx.ui.L.fromBackend('exceljs').Workbook)();

async function loadBook(ctx, buffer) {
  const book = excel(ctx);
  await book.xlsx.load(buffer);
  return book;
}
const bytes = async (book) => Buffer.from(await book.xlsx.writeBuffer());

/** Writes `rows` (column name of `map` -> value) on the sheet of `map`, from row 5. A Date is written as a date cell. */
function writeRows(book, map, rows) {
  const sheet = book.getWorksheet(map.sheet);
  rows.forEach((row, i) => {
    for (const [key, value] of Object.entries(row)) {
      if (!map[key]) throw new Error(`the sheet ${map.sheet} has no column ${key}`);
      const cell = sheet.getCell(FIRST_DATA_ROW + i, map[key]);
      if (value instanceof Date) cell.numFmt = 'dd/mm/yyyy';
      cell.value = value;
    }
  });
}

/** The template with `rows` typed on the sheet of `map`. */
async function workbook(ctx, map, rows) {
  const book = await loadBook(ctx, await templateBuffer(ctx));
  writeRows(book, map, rows);
  return bytes(book);
}

/** A sound row of the incident sheet: unit T1, officer cb1. */
const incidentRow = (ctx, number, over = {}) => ({
  crime: '173', content: `Vụ việc của tệp ${number}`, occurred: '10/10/2022', severity: 'NT', no: number, date: '02/01/2026',
  clause: 'điểm a khoản 1 Điều 148 BLTTHS', team: t1(ctx), officer: fullName(ctx, 'cb1'), ...over,
});
/** A sound row of the case sheet: unit T1, officer cb1. */
const caseRow = (ctx, number, over = {}) => ({
  crime: '173', content: `Vụ án của tệp ${number}`, occurred: '10/10/2022', severity: 'NT', ktNo: `KT-${number}`, ktDate: '05/01/2026',
  no: number, date: '10/02/2026', team: t1(ctx), officer: fullName(ctx, 'cb1'), ...over,
});

// ── the import dialog ───────────────────────────────────────────────────────────────────────────────────────────────
async function openImport(ctx, page, register = 'tdc') {
  await ctx.ui.goList(page, register);
  await page.getByTestId('stay-import').click();
  await page.getByTestId('stay-import-file').waitFor();
}

/** The rows of the preview table as the screen draws them. */
const readRows = (page) =>
  page.evaluate(() => {
    const norm = (el) => String(el?.innerText ?? '').replace(/\s+/g, ' ').trim();
    return [...document.querySelectorAll('[data-testid^="stay-import-row-"]')].map((tr) => ({
      n: Number(tr.getAttribute('data-testid').slice('stay-import-row-'.length)),
      tone: /bg-red/.test(tr.className) ? 'red' : /bg-orange/.test(tr.className) ? 'orange' : /bg-amber/.test(tr.className) ? 'amber' : '',
      decision: norm(tr.children[1]),
      content: norm(tr.children[2]),
      text: norm(tr),
      errors: [...tr.querySelectorAll('[data-testid="stay-import-issue-error"]')].map(norm),
      warnings: [...tr.querySelectorAll('[data-testid="stay-import-issue-warning"]')].map(norm),
      duplicate: norm(tr.querySelector('[data-testid="stay-import-issue-duplicate"]')) || null,
      choices: [...tr.querySelectorAll('input[type="radio"]')].map((i) => ({ id: i.getAttribute('data-testid').split('-').pop(), label: norm(i.parentElement), checked: i.checked })),
    }));
  });

/**
 * Chooses a file (a path, or { name, buffer }) and asks for the preview. Returns what the dialog then shows:
 * { previewed, error, summary, rows, previewId }.
 */
async function preview(ctx, page, file, { sheet, timeout = 90000 } = {}) {
  const input = page.getByTestId('stay-import-file');
  await input.setInputFiles(typeof file === 'string' ? file : { name: file.name, mimeType: XLSX_TYPE, buffer: file.buffer });
  if (sheet) await ctx.ui.pick(page, 'stay-import-sheet', sheet);
  const button = page.getByTestId('stay-import-preview');
  const shownError = () => ctx.ui.textOf(page.getByTestId('stay-import-error'));
  if (await button.isDisabled()) return { previewed: false, error: await shownError(), rows: [] };
  const answer = page.waitForResponse((r) => r.url().includes('/stay-register/import/preview'), { timeout }).catch(() => null);
  await button.click();
  const res = await answer;
  await page.locator('[data-testid="stay-import-step-preview"], [data-testid="stay-import-error"]').first().waitFor({ timeout });
  const previewed = (await page.getByTestId('stay-import-step-preview').count()) > 0;
  const body = res ? await res.json().catch(() => null) : null;
  return {
    previewed,
    status: res?.status(),
    previewId: (body?.data ?? body)?.previewId,
    error: await shownError(),
    summary: await ctx.ui.textOf(page.getByTestId('stay-import-summary')),
    rows: previewed ? await readRows(page) : [],
  };
}

/** Everything the screen says about one row, its "all cells" panel opened when it has one. */
async function rowText(page, n) {
  const row = page.getByTestId(`stay-import-row-${n}`);
  const more = page.getByTestId(`stay-import-more-${n}`);
  if ((await more.count()) && (await more.getAttribute('aria-expanded')) !== 'true') await more.click();
  return (await row.innerText()).replace(/\s+/g, ' ').trim();
}

const choose = (page, n, choice) => page.getByTestId(`stay-import-choice-${n}-${choice}`).check();
const confirmButton = (page) => page.getByTestId('stay-import-confirm');

/** Confirms and waits for the answer. Returns { done, error } as shown. */
async function confirm(ctx, page, timeout = 120000) {
  if (await confirmButton(page).isDisabled()) {
    const why = await ctx.ui.textOf(page.getByTestId('stay-import-why'));
    const rows = (await readRows(page)).filter((r) => r.errors.length || r.duplicate).map((r) => [r.n, r.errors, r.duplicate]);
    return { done: '', error: `the confirmation is disabled: ${why}; ${JSON.stringify(rows).slice(0, 500)}` };
  }
  await confirmButton(page).click();
  await page.locator('[data-testid="stay-import-done"], [data-testid="stay-import-error"]').first().waitFor({ timeout });
  await page.settle();
  return { done: await ctx.ui.textOf(page.getByTestId('stay-import-done')), error: await ctx.ui.textOf(page.getByTestId('stay-import-error')) };
}

/** From the answer of an import to the list of the rows just imported. */
async function showBatch(ctx, page) {
  await page.getByTestId('stay-import-show-batch').click();
  await ctx.ui.listReady(page);
  return new URL(page.url()).searchParams.get('stdc_luot_nhap');
}

/** The entry (row of the database) of a decision number, to know which screen to open. */
const entriesByNumber = (ctx, number) =>
  ctx.q.many(`SELECT "id", "code", "status"::text AS status, "source"::text AS source FROM "stay_entries" WHERE "decisionNumber" = $1 ORDER BY "createdAt", "id"`, [number]);

/** The values of the form on screen by field: what an input holds, or what a choice box shows. */
const formValues = (page) =>
  page.evaluate(() => {
    const out = {};
    for (const el of document.querySelectorAll('[data-testid^="stay-field-"]')) {
      const input = el.querySelector('input:not([type="checkbox"]):not([type="file"]):not([type="radio"]), textarea');
      out[el.getAttribute('data-testid').slice('stay-field-'.length)] = input ? input.value : String(el.textContent ?? '').replace(/\s+/g, ' ').trim();
    }
    return out;
  });

const escapeRe = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Checks that every expected piece is in `text`; reports the missing ones. */
function allIn(s, name, text, pieces) {
  const missing = pieces.filter((p) => !(p instanceof RegExp ? p : new RegExp(escapeRe(p))).test(text)).map(String);
  return s.check(name, missing.length === 0, { missing, text: text.slice(0, 600) });
}

/** The words of the sidebar with the group of the registers opened (it is shut until it is clicked). */
async function registerMenu(ctx, page) {
  const bar = page.getByTestId('main-sidebar');
  const title = /Tạm đình chỉ\s*[–-]\s*Đình chỉ/;
  let words = await ctx.ui.textOf(bar);
  if (title.test(words) && !words.includes('Sổ đình chỉ')) {
    await bar.getByText(title).first().click();
    await page.waitForTimeout(500);
    words = await ctx.ui.textOf(bar);
  }
  return words;
}

const downloads = (ctx) => path.join(ctx.ui.SHOTS, 'downloads');

/**
 * The volume accounts of the Task 103 database carry the same names as the accounts of the sample set, which would make
 * every officer's name of a file ambiguous (E-03): in the run database only, theirs get a suffix, as the team names do.
 */
async function ownNamesUnique(ctx) {
  await ctx.pg.query(
    `UPDATE "users" m SET "firstName" = m."firstName" || ' (m73)'
      WHERE m."id" LIKE 'm73-%' AND EXISTS (SELECT 1 FROM "users" u WHERE u."id" LIKE 'uat-u-%' AND u."lastName" = m."lastName" AND u."firstName" = m."firstName")`,
  );
}

module.exports = {
  ownNamesUnique,
  XLSX_TYPE, INC, CASE, FIRST_DATA_ROW, fullName, t1, templateBuffer, loadBook, bytes, excel, writeRows, workbook, incidentRow, caseRow,
  openImport, readRows, preview, rowText, choose, confirmButton, confirm, showBatch, entriesByNumber, formValues, allIn, escapeRe, downloads, registerMenu,
};
