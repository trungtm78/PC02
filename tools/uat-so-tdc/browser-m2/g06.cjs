/**
 * Group 06 — Excel import (uat/approved/06-nhap-excel). Expected values are copied from the scenario texts and the SPEC;
 * the owner's workbook F-GOC is transcribed by hand below. The database is read to check what a confirmation wrote.
 */
const fs = require('node:fs');
const path = require('node:path');
const B = require('./lane-b3-lib.cjs');
const Files = require('../m2-files.cjs');
const X = require('../sinh-tep-excel.cjs');

const { INC, CASE, incidentRow, caseRow, openImport, preview, rowText, choose, confirm, confirmButton, showBatch, entriesByNumber, formValues, allIn } = B;
const byRow = (read, n) => read.rows.find((r) => r.n === n) ?? { n, errors: [], warnings: [], choices: [], text: '', decision: '', content: '', tone: '' };

// ── records and files of the scenarios ──────────────────────────────────────────────────────────────────────────────
const theft = (ctx) => ctx.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`).then((r) => r.id);

/** An entry of T1 of this run, hand typed unless said otherwise. */
async function ownEntry(ctx, label, over = {}) {
  const crimeId = await theft(ctx);
  const id = await ctx.ui.fixture(ctx, (S) =>
    S.entry(ctx.pg, `${label}-${ctx.ui.uniq()}`, { source: 'MANUAL', crimeId, severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', D: '2030-10-10', ...over }),
  );
  return ctx.q.one(`SELECT "id", "code" FROM "stay_entries" WHERE "id" = $1`, [id]);
}

/**
 * The file of 300 rows of T1 on the template, six of which repeat an entry "Đang hiệu lực" of T1 made for it (so an
 * update touches no record of the named set). `bad` rows name a team that does not exist.
 */
async function file300(ctx, { bad = [] } = {}) {
  const tag = ctx.ui.uniq();
  const repeated = [];
  for (let i = 0; i < 6; i += 1) {
    const number = `LAP${tag}-${i}/QĐ-TĐC`;
    await ownEntry(ctx, `0611-${i}`, { decisionNumber: number, decisionDate: '2026-01-02' });
    repeated.push(number);
  }
  const rows = Array.from({ length: 300 }, (_, i) => incidentRow(ctx, `F${tag}-${i + 1}/QĐ-TĐC`));
  repeated.forEach((number, i) => {
    rows[140 + i * 7] = incidentRow(ctx, number, { date: '02/01/2026', content: `Dòng cập nhật ${number}` });
  });
  for (const n of bad) rows[n - B.FIRST_DATA_ROW] = { ...rows[n - B.FIRST_DATA_ROW], team: `${B.t1(ctx)}A` };
  const dupRows = repeated.map((_, i) => 140 + i * 7 + B.FIRST_DATA_ROW);
  return { tag, rows, repeated, dupRows, file: { name: `b3-300-${tag}.xlsx`, buffer: await B.workbook(ctx, INC, rows) } };
}

/** SDC-06-11: the run of the 300 rows with 4 updates and 2 skips. Kept on ctx for SDC-06-16. */
async function importThreeHundred(s, ctx, { observe = false } = {}) {
  const { ui } = ctx;
  const made = await file300(ctx);
  const page = await ctx.page('tt1');
  await ui.goList(page, 'tdc');
  const card = async () => Number((await ui.textOf(page.getByTestId('stay-card-active'))).replace(/\D+/g, ''));
  const before = await card();
  await openImport(ctx, page);
  const read = await preview(ctx, page, made.file, { sheet: INC.sheet });
  if (!s.check('the preview of the 300 rows: no blocked row, the 6 repeats reported', read.previewed && read.rows.length === 300 && read.rows.filter((r) => r.errors.length).length === 0 && read.rows.filter((r) => r.duplicate).length === 6, [read.summary, read.error])) return null;
  s.check('the confirmation is disabled before any choice', await confirmButton(page).isDisabled(), await confirmButton(page).innerText());
  for (const [i, n] of made.dupRows.entries()) {
    if (i === 5) s.check('with 5 of the 6 chosen the confirmation is still disabled', await confirmButton(page).isDisabled());
    await choose(page, n, i < 4 ? 'UPDATE' : 'SKIP');
  }
  const label = await confirmButton(page).innerText();
  s.check('the button names the rows that will be imported (298: 294 new and 4 updated) and is enabled', /Xác nhận nhập 298 dòng/.test(label) && (await confirmButton(page).isEnabled()), label);
  let result;
  if (observe) {
    await page.route('**/stay-register/import/confirm', async (route) => {
      await ui.L.sleep(2000);
      await route.continue();
    });
    await confirmButton(page).click();
    await ui.L.sleep(500);
    s.check('while writing, the button is disabled and shows that it is running', (await confirmButton(page).isDisabled()) && (await confirmButton(page).locator('.animate-spin').count()) === 1, await confirmButton(page).innerText());
    await page.getByTestId('stay-import-done').waitFor({ timeout: 120000 });
    await page.unroute('**/stay-register/import/confirm');
    result = await ui.textOf(page.getByTestId('stay-import-done'));
  } else result = (await confirm(ctx, page)).done;
  s.check('the message is "Đã thêm 294, cập nhật 4, bỏ qua 2"', /Đã thêm 294, cập nhật 4, bỏ qua 2/.test(result), result);
  const batch = await showBatch(ctx, page);
  const touched = batch ? (await ctx.q.many(`SELECT "entryId" FROM "stay_import_batch_rows" WHERE "batchId" = $1`, [batch])).map((r) => r.entryId) : [];
  const added = batch ? await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "importBatchId" = $1`, [batch]) : 0;
  s.check('the database holds 294 entries created by the run', added === 294, [batch, added]);
  const listed = await ui.total(page);
  s.check('the list is filtered by the run just done and holds at least the 294 new entries', !!batch && listed >= 294 && listed <= touched.length, [listed, touched.length]);
  const onPage = (await ui.table(page)).rows;
  s.check('every row on screen belongs to the run', onPage.length > 0 && onPage.every((r) => touched.includes(r.id)), onPage.filter((r) => !touched.includes(r.id)).slice(0, 3));
  await ui.goList(page, 'tdc');
  const after = await card();
  s.check('the card "Đang hiệu lực" (without the run filter) rose by exactly 294', after - before === 294, [before, after]);
  ctx.f300 = { batch, file: made.file.name };
  return ctx.f300;
}

const SCENARIOS = {
  'SDC-06-01': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('tt1');
      await openImport(ctx, page);
      const got = await ui.download(page, () => page.getByTestId('stay-import-template').click(), 'sdc-06-01-mau');
      s.check('the file is an .xlsx', /\.xlsx$/i.test(got.name), got.name);
      const own = await B.loadBook(ctx, fs.readFileSync(got.path));
      const theirs = await B.loadBook(ctx, fs.readFileSync(path.join(ui.L.ROOT, 'docs/Requirements/Mẫu Module quản lý Tạm đình chỉ.xlsx')));
      const names = own.worksheets.map((w) => w.name);
      s.check('the three sheets: Vụ việc TĐC, Vụ án TĐC, Vụ án ĐC', JSON.stringify(names) === JSON.stringify(['Vụ việc TĐC', 'Vụ án TĐC', 'Vụ án ĐC']), names);
      const plain = (v) => String(v?.richText ? v.richText.map((r) => r.text).join('') : (v ?? '')).replace(/\s+/g, ' ').trim().toLowerCase();
      const headers = (sheet, count) => [3, 4].map((r) => Array.from({ length: count }, (_, i) => plain(sheet.getCell(r, i + 1).value)));
      const merges = (sheet) => (sheet.model.merges ?? []).filter((m) => /^[A-Z]+[34]:[A-Z]+[34]$/.test(m)).sort();
      for (const [name, count] of [['Vụ việc TĐC', 18], ['Vụ án TĐC', 21]]) {
        const [a, b] = [own.getWorksheet(name), theirs.getWorksheet(name)];
        const [ha, hb] = [headers(a, count), headers(b, count)];
        const differing = [];
        for (let r = 0; r < 2; r += 1) for (let c = 0; c < count; c += 1) if (ha[r][c] !== hb[r][c]) differing.push({ row: r + 3, column: c + 1, template: ha[r][c], owner: hb[r][c] });
        s.check(`${name}: the two header rows name the same columns in the same order as F-GOC`, differing.length === 0, differing.slice(0, 6));
        s.check(`${name}: the merged cells of the two header rows are those of F-GOC`, JSON.stringify(merges(a)) === JSON.stringify(merges(b)), { template: merges(a), owner: merges(b) });
        s.check(`${name}: no header beyond column ${count}`, !plain(a.getCell(3, count + 1).value) && !plain(a.getCell(4, count + 1).value));
      }
      const dc = own.getWorksheet('Vụ án ĐC');
      const [h3, h4] = headers(dc, 20);
      const all = `${h3.join(' | ')} || ${h4.join(' | ')}`;
      s.check('Vụ án ĐC: built after Vụ án TĐC, with "QĐ đình chỉ" in the place of "QĐ TĐC" and no column of the accused suspension decision', /quyết định đình chỉ/.test(all) && !/quyết định tđc bị can|tạm đình chỉ vụ án\b|quyết định tđc vụ án/.test(all) && !plain(dc.getCell(4, 21).value), all.slice(0, 700));
      const list = own.getWorksheet('Vụ việc TĐC').getCell('F5').dataValidation;
      const caseList = own.getWorksheet('Vụ án TĐC').getCell('E5').dataValidation;
      const four = (v) => v?.type === 'list' && /INT,NT,RNT,ĐBNT/.test(String(v.formulae?.[0]));
      s.check('a cell of the column Phân loại offers the list of the four levels', four(list) && four(caseList), [list, caseList]);
      const book = await B.loadBook(ctx, fs.readFileSync(got.path));
      B.writeRows(book, INC, [incidentRow(ctx, `M${ui.uniq()}/QĐ-TĐC`)]);
      await openImport(ctx, page);
      const read = await preview(ctx, page, { name: 'mau-da-dien.xlsx', buffer: await B.bytes(book) });
      s.check('the downloaded template with one row filled is read by the preview without any error', read.previewed && read.rows.length === 1 && read.rows[0].errors.length === 0, [read.summary, read.error, read.rows]);
    },
  },

  'SDC-06-02': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const T1 = B.t1(ctx);
      const owner = fs.readFileSync(path.join(ui.L.ROOT, 'docs/Requirements/Mẫu Module quản lý Tạm đình chỉ.xlsx'));
      const renamed = await B.loadBook(ctx, owner);
      for (const [sheet, column, rows] of [['Vụ việc TĐC', 16, [5, 6]], ['Vụ án TĐC', 19, [6, 7]]]) for (const r of rows) renamed.getWorksheet(sheet).getCell(r, column).value = T1;
      const file = { name: 'F-GOC.xlsx', buffer: await B.bytes(renamed) };
      // Copied by hand from F-GOC, cell by cell (dates as the person reads them).
      const incidents = {
        5: ['173', 'TCTS', 'Mất trộm két sắt bên trong có 10,000 USD', /Nghiêm trọng|\bNT\b/, '149', '08/03/2018', /\b22\b/, '08/07/2018', 'Truy tìm Ngọc', T1, 'Lê Tấn Thành'],
        6: ['174', 'Lừa đảo CĐTS', 'Xảy ra tại số 6C Phú Định', /Nghiêm trọng|\bNT\b/, '21', '16/11/2018', /\b27\b/, '08/03/2019', 'Chưa làm việc đối tượng', T1, 'Huỳnh Trọng Nghĩa'],
      };
      const cases = {
        6: ['142', 'Mua dâm trẻ em ngày 05/12/1999', /Ít nghiêm trọng|\bINT\b/, /\b47\b/, '11/01/2000', 'Nguyễn Văn Sơn', '1968', T1, 'Trần Thanh Tùng'],
        7: ['175', 'Lạm dụng tín nhiệm chiếm đoạt tài sản', /Ít nghiêm trọng|\bINT\b/, /\b49\b/, '26/07/1999', /\b270\b/, '20/04/1999', 'Phạm Mạnh Cương', '1977', T1, 'Trần Thanh Tùng'],
      };
      const page = await ctx.page('tt1');
      await openImport(ctx, page);
      const read = await preview(ctx, page, file, { sheet: INC.sheet });
      s.check('sheet Vụ việc: each row of the file gives one row of the preview (rows 5 and 6)', read.previewed && JSON.stringify(read.rows.map((r) => r.n)) === '[5,6]', [read.summary, read.error, read.rows.map((r) => r.n)]);
      for (const [n, values] of Object.entries(incidents)) allIn(s, `sheet Vụ việc row ${n}: every filled cell of the file can be read in the preview`, await rowText(page, n), values);
      await page.getByTestId('stay-import-back').click();
      const caseRead = await preview(ctx, page, file, { sheet: CASE.sheet });
      s.check('sheet Vụ án: each row of the file gives one row of the preview (rows 6 and 7)', caseRead.previewed && JSON.stringify(caseRead.rows.map((r) => r.n)) === '[6,7]', [caseRead.summary, caseRead.error, caseRead.rows.map((r) => r.n)]);
      for (const [n, values] of Object.entries(cases)) allIn(s, `sheet Vụ án row ${n}: the accused, birth year, decisions and unit can be read in the preview`, await rowText(page, n), values);
      const six = await rowText(page, 6);
      s.check('the cell "47 ↵ 11/01/2000" of the accused is split: number 47 and day 11/01/2000', /(?<![\d/])47(?![\d/])/.test(six) && six.includes('11/01/2000') && !/47\s*↵/.test(six), six);

      // "Ngày tiếp nhận nguồn tin/ Ngày xảy ra" is empty in F-GOC: a day is typed into E5 of the copy that is confirmed, to
      // see into which field the column goes. The decision numbers of that copy are made new so a second run can confirm it.
      s.adapter('F-GOC has no value in "Ngày tiếp nhận/Ngày xảy ra": a day was typed into E5 of the copy that is confirmed, and its decision numbers were made new');
      const tag = ui.uniq();
      const sheet = renamed.getWorksheet(INC.sheet);
      sheet.getCell(5, 5).value = '05/03/2018';
      sheet.getCell(5, 9).value = `22-${tag}`;
      sheet.getCell(6, 9).value = `27-${tag}`;
      await page.getByTestId('stay-import-back').click();
      const confirmed = await preview(ctx, page, { name: `F-GOC-${tag}.xlsx`, buffer: await B.bytes(renamed) }, { sheet: INC.sheet });
      s.check('the copy to confirm has no blocked row', confirmed.previewed && confirmed.rows.every((r) => r.errors.length === 0), confirmed.rows.map((r) => r.errors));
      const done = await confirm(ctx, page);
      if (!s.check('the two incident rows are imported', /Đã thêm 2/.test(done.done), done)) return;
      const batch = await showBatch(ctx, page);
      const [one] = await entriesByNumber(ctx, `22-${tag}`);
      await ui.goList(page, 'tdc', `?stdc_luot_nhap=${batch}&stdc_nguon=EXCEL`);
      s.check('the imported entries have the source "Excel": the list filtered by source Excel holds them', (await ui.table(page)).rows.length === 2, (await ui.table(page)).rows);
      s.check('the code carries the year of the decision day (TDC-2018-…)', /^TDC-2018-\d{5}$/.test(one?.code ?? ''), one);
      await ui.goEntry(page, one.id);
      const form = await formValues(page);
      const expected = { decisionNumber: `22-${tag}`, decisionDate: '2018-07-08', assignmentDecisionNumber: '149', assignmentDecisionDate: '2018-03-08', occurredOn: '2018-03-05', receivedOn: '', legalBasisContent: 'Truy tìm Ngọc', crimeAbbreviation: 'TCTS' };
      const wrong = Object.fromEntries(Object.entries(expected).filter(([k, v]) => form[k] !== v).map(([k, v]) => [k, { expected: v, shown: form[k] }]));
      s.check('the record shows the cells as previewed; the day of the column "Ngày tiếp nhận/ Ngày xảy ra" is in Ngày xảy ra and Ngày tiếp nhận is empty', Object.keys(wrong).length === 0, wrong);
      s.check('the record shows the content, the unit and the officer kept as text', (form.content ?? '').startsWith('Mất trộm két sắt') && (form.assignedTeamId ?? '').includes(T1) && (await ui.bodyText(page)).includes('Lê Tấn Thành'), [form.content, form.assignedTeamId, form.custodyOfficerId]);
    },
  },

  'SDC-06-03': {
    run: async (s, ctx) => {
      s.suspect('the incident sheet has no single "QĐ TĐC" cell', 'the owner layout (F-GOC) writes the number and the day of the QĐ TĐC in two columns of "Vụ việc TĐC"; the combined "số ↵ ngày" cells are the two accused columns of the case sheets, so the six forms are typed there, and as number + day on the incident sheet');
      const excelDay = new Date(Date.UTC(1999, 6, 26));
      const forms = [
        { no: '47', date: '11/01/2000', combined: '47\n11/01/2000' },
        { no: '', date: '\n26/7/1999', combined: '\n26/7/1999' },
        { no: '1949A/QĐ-ĐTTH', date: excelDay, combined: '1949A/QĐ-ĐTTH\n26/07/1999' },
        { no: '105/QĐ', date: '02/06/2026', combined: '105/QĐ\n02/06/2026' },
        { no: '88', date: '31/02/2020', combined: '88\n31/02/2020' },
        { no: '99', date: 'ngày mười tháng ba', combined: '99\nngày mười tháng ba' },
      ];
      const page = await ctx.page('tt1');
      await openImport(ctx, page);
      const incidents = await B.workbook(ctx, INC, forms.map((f, i) => incidentRow(ctx, f.no || null, { date: f.date, content: `Dạng ô ${i + 1}` })));
      const read = await preview(ctx, page, { name: 'dang-o.xlsx', buffer: incidents }, { sheet: INC.sheet });
      if (!s.check('the six rows are previewed', read.previewed && read.rows.length === 6, [read.summary, read.error])) return;
      const want = [[5, /(?<![\d/])47(?![\d/])/, '11/01/2000'], [6, null, '26/07/1999'], [7, /1949A\/QĐ-ĐTTH/, '26/07/1999'], [8, /105\/QĐ/, '02/06/2026']];
      for (const [n, number, day] of want) {
        const row = byRow(read, n);
        s.check(`row ${n - 4}: number ${number ? number.source : 'empty'}, day ${day} shown as dd/mm/yyyy, no blocking finding`, row.errors.length === 0 && (number ? number.test(row.decision) : row.decision.startsWith(day)) && row.decision.includes(day) && !/\d{4}-\d{2}-\d{2}/.test(row.decision), [row.decision, row.errors]);
      }
      const two = byRow(read, 6);
      s.check('row 2 (day only) carries the yellow warning "Thiếu QĐ", not a blocking finding', two.tone === 'amber' && two.errors.length === 0 && two.warnings.some((w) => /Thiếu QĐ/.test(w)), [two.tone, two.warnings, two.errors]);
      for (const n of [9, 10]) {
        const row = byRow(read, n);
        s.check(`row ${n - 4}: a red blocking finding on the cell, saying the day cannot be read and how to write it (dd/mm/yyyy)`, row.tone === 'red' && row.errors.length > 0 && /ngày/i.test(row.errors.join(' ')) && /ngày\/tháng\/năm|dd\/mm\/yyyy/i.test(row.errors.join(' ')) && /Ô [A-Z]+\d+/.test(row.errors.join(' ')), row.errors);
      }
      await page.getByTestId('stay-import-back').click();
      const tag = ctx.ui.uniq();
      const cases = await B.workbook(ctx, CASE, forms.map((f, i) => caseRow(ctx, `DO${tag}-${i}`, { ktNo: `KT-DO-${i}-${tag}`, accKt: f.combined, name: `Bị Can Dạng ${i + 1}`, year: 1980 + i })));
      const caseRead = await preview(ctx, page, { name: 'dang-o-vu-an.xlsx', buffer: cases }, { sheet: CASE.sheet });
      if (!s.check('the six case rows with combined cells are previewed', caseRead.previewed && caseRead.rows.length === 6, [caseRead.summary, caseRead.error])) return;
      for (const [n, pieces] of [[5, [/(?<![\d/])47(?![\d/])/, '11/01/2000']], [6, ['26/07/1999']], [7, ['1949A/QĐ-ĐTTH', '26/07/1999']], [8, ['105/QĐ', '02/06/2026']]]) {
        allIn(s, `case sheet row ${n - 4}: the combined cell is split into its number and its day (shown dd/mm/yyyy)`, await rowText(page, n), pieces);
        s.check(`case sheet row ${n - 4}: no blocking finding`, byRow(caseRead, n).errors.length === 0, byRow(caseRead, n).errors);
      }
      for (const n of [9, 10]) {
        const row = byRow(caseRead, n);
        s.check(`case sheet row ${n - 4}: blocking finding on the combined cell that says how to write the day`, row.errors.length > 0 && /ngày\/tháng\/năm|dd\/mm\/yyyy/i.test(row.errors.join(' ')), row.errors);
      }
    },
  },

  'SDC-06-04': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const [a, b] = [`TH1-${ui.uniq()}`, `TH2-${ui.uniq()}`];
      const file = await B.workbook(ctx, INC, [
        incidentRow(ctx, a, { severity: 'NT', occurred: '08/03/2018', limit: '08/03/2030' }),
        incidentRow(ctx, b, { severity: 'INT', occurred: '10/10/2022', limit: '10/10/2027' }),
      ]);
      const page = await ctx.page('tt1');
      await openImport(ctx, page);
      const read = await preview(ctx, page, { name: 'thoi-hieu.xlsx', buffer: file }, { sheet: INC.sheet });
      if (!s.check('the two rows are previewed', read.previewed && read.rows.length === 2, [read.summary, read.error])) return;
      const [one, two] = [byRow(read, 5), byRow(read, 6)];
      const words = one.warnings.join(' ');
      s.check('row 1 has a yellow warning that names both days: the file says 08/03/2030, the system computes 08/03/2028', one.tone === 'amber' && /08\/03\/2030/.test(words) && /08\/03\/2028/.test(words), one.warnings);
      s.check('row 2 has no warning on the limitation', two.warnings.every((w) => !/thời hiệu/i.test(w)) && two.errors.length === 0, two.warnings);
      allIn(s, 'row 1: the limitation the system understands (08/03/2028) can be read in the preview', await rowText(page, 5), ['08/03/2028']);
      allIn(s, 'row 2: the limitation the system understands (10/10/2027) can be read in the preview', await rowText(page, 6), ['10/10/2027']);
      s.check('the warning does not block: the confirmation is enabled', await confirmButton(page).isEnabled());
      const done = await confirm(ctx, page);
      if (!s.check('the two rows are imported', /Đã thêm 2/.test(done.done), done)) return;
      for (const [number, day] of [[a, '08/03/2028'], [b, '10/10/2027']]) {
        const [entry] = await entriesByNumber(ctx, number);
        await ui.goEntry(page, entry.id);
        const section = await ui.textOf(page.getByTestId('limitation-section'));
        s.check(`the record of ${number} ends its limitation on ${day}, counted from the day of occurrence, not typed by hand`, section.includes(day) && /ngày xảy ra/i.test(section) && !/sửa tay ngày|đã sửa tay/i.test(section), section);
      }
    },
  },

  'SDC-06-05': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      for (const n of [1, 2]) {
        await ctx.pg.query(
          `INSERT INTO "users" ("id","username","email","passwordHash","roleId","isActive","firstName","lastName","updatedAt")
           VALUES ($1,$1,$2,'x',(SELECT "id" FROM "roles" WHERE "name" = 'uat-role-officer' LIMIT 1),true,'An','Nguyễn Văn',now()) ON CONFLICT ("id") DO NOTHING`,
          [`uat-an-${n}`, `uat-an-${n}@uat.local`],
        );
      }
      const tag = ui.uniq();
      const no = (i) => `L${tag}-${i}/QĐ`;
      const rows = [
        incidentRow(ctx, no(1)),
        incidentRow(ctx, no(2), { content: '' }),
        incidentRow(ctx, no(3), { team: '' }),
        incidentRow(ctx, no(4), { date: '32/13/2020' }),
        incidentRow(ctx, no(5), { severity: 'Hơi nghiêm trọng' }),
        incidentRow(ctx, no(6), { crime: 'Điều 999' }),
        incidentRow(ctx, no(7), { team: `${B.t1(ctx)}A` }),
        incidentRow(ctx, no(8), { team: ui.L.TEAMS.t2.name }),
        incidentRow(ctx, no(9), { officer: 'Nguyễn Văn An' }),
        incidentRow(ctx, no(1)),
      ];
      const page = await ctx.page('tt1');
      await openImport(ctx, page);
      const read = await preview(ctx, page, { name: 'loi-chan.xlsx', buffer: await B.workbook(ctx, INC, rows) }, { sheet: INC.sheet });
      if (!s.check('the ten rows are previewed, numbered as the Excel rows 5 to 14', read.previewed && JSON.stringify(read.rows.map((r) => r.n)) === JSON.stringify([5, 6, 7, 8, 9, 10, 11, 12, 13, 14]), [read.summary, read.error])) return;
      s.check('row 1 has no error', byRow(read, 5).errors.length === 0, byRow(read, 5));
      const columns = [null, /Nội dung nguồn tin/i, /Đơn vị lưu giữ/i, /Tạm đình chỉ.*Ngày|Ngày.*Tạm đình chỉ|QĐ TĐC|Ô J\d+ \(Ngày\)/i, /Phân loại/i, /Tội danh|Điều luật/i, /Đơn vị lưu giữ/i, /Đơn vị lưu giữ/i, /Cán bộ/i, /quyết định|Số/i];
      const todo = /Điền|Ghi|Chọn|Để trống|Bỏ|Sửa|Rút/;
      for (let i = 1; i <= 9; i += 1) {
        const row = byRow(read, 5 + i);
        const text = row.errors.join(' ');
        s.check(`row ${i + 1}: a red blocking finding that names the column in Vietnamese and says what to do`, row.tone === 'red' && row.errors.length >= 1 && columns[i].test(text) && todo.test(text), row.errors);
      }
      const said = (i) => byRow(read, 4 + i).errors.join(' ');
      s.check('row 7: the team name matches no team', /không khớp tổ/i.test(said(7)), said(7));
      s.check('row 8: the unit is outside what the person may import', /ngoài phạm vi/i.test(said(8)), said(8));
      s.check('row 9: the name matches several people and the two accounts are named', /nhiều tài khoản|nhiều người/i.test(said(9)) && said(9).includes('uat-an-1') && said(9).includes('uat-an-2'), said(9));
      s.check('row 10: it repeats row 1 of the file (Excel row 5)', /trùng/i.test(said(10)) && /dòng 5\b/.test(said(10)), said(10));
      s.check('the preview counts 9 rows with a blocking finding', /\b9 dòng có lỗi chặn/.test(read.summary), read.summary);
      s.check('"Xác nhận nhập" is disabled', await confirmButton(page).isDisabled());
    },
  },

  'SDC-06-06': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const tag = ui.uniq();
      const [n2, n3] = [`CB2-${tag}`, `CB3-${tag}`];
      const file = await B.workbook(ctx, INC, [
        incidentRow(ctx, '', { content: `Thiếu QĐ ${tag}` }),
        incidentRow(ctx, n2, { officer: 'Lê Thị Đã Nghỉ', content: `Cán bộ nghỉ ${tag}` }),
        incidentRow(ctx, n3, { officer: '', content: `Không cán bộ ${tag}` }),
      ]);
      const page = await ctx.page('tt1');
      await openImport(ctx, page);
      const read = await preview(ctx, page, { name: 'canh-bao.xlsx', buffer: file }, { sheet: INC.sheet });
      if (!s.check('the three rows are previewed', read.previewed && read.rows.length === 3, [read.summary, read.error])) return;
      for (const [n, what] of [[5, /Thiếu QĐ|số quyết định/i], [6, /Cán bộ/i]]) {
        const row = byRow(read, n);
        s.check(`row ${n - 4}: a yellow warning, no red error`, row.tone === 'amber' && row.errors.length === 0 && row.warnings.some((w) => what.test(w)), [row.tone, row.warnings, row.errors]);
      }
      s.check('"Xác nhận nhập" is enabled', await confirmButton(page).isEnabled());
      const done = await confirm(ctx, page);
      if (!s.check('"Đã thêm 3, cập nhật 0, bỏ qua 0"', /Đã thêm 3, cập nhật 0, bỏ qua 0/.test(done.done), done)) return;
      const ids = async (content) => (await ctx.q.one(`SELECT "id" FROM "stay_entries" WHERE "content" = $1`, [content]))?.id;
      const [e1, e2, e3] = [await ids(`Thiếu QĐ ${tag}`), await ids(`Cán bộ nghỉ ${tag}`), await ids(`Không cán bộ ${tag}`)];
      await ui.goList(page, 'tdc', '?stdc_thieu_qd=true');
      s.check('the filter "Thiếu QĐ" holds row 1', (await ui.allRows(page)).some((r) => r.id === e1), e1);
      await ui.goList(page, 'tdc', '?stdc_thieu_can_bo=true');
      const noOfficer = (await ui.allRows(page)).map((r) => r.id);
      s.check('the filter "Chưa gán cán bộ hoặc cán bộ đã ngừng" holds row 2', noOfficer.includes(e2), e2);
      s.check('row 3 is saved although it has no officer', !!e3 && noOfficer.includes(e3), e3);
      await ui.goEntry(page, e2);
      s.check('the record of row 2 keeps the name "Lê Thị Đã Nghỉ" as text', (await ui.bodyText(page)).includes('Lê Thị Đã Nghỉ'), await ui.textOf(page.getByTestId('stay-field-custodyOfficerId')));
    },
  },

  'SDC-06-07': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const made = await Files.ensureFiles(ctx.pg, ctx.ui.M.EXCEL_DIR);
      const file = path.join(made.dir, Files.NAMES['F-300-LOI']);
      const all = async () => ctx.q.count(`SELECT count(*) n FROM "stay_entries"`);
      const ld = await ctx.page('ld');
      await ui.goList(ld, 'tdc');
      const [screenBefore, before] = [await ui.total(ld), await all()];
      const page = await ctx.page('tt1');
      await openImport(ctx, page);
      const read = await preview(ctx, page, file);
      if (!s.check('F-300-LOI is previewed (300 rows)', read.previewed && read.rows.length === 300, [read.summary, read.error])) return;
      const red = read.rows.filter((r) => r.errors.length);
      s.check('4 blocking rows: 17, 58, 120, 233, the team name matching no team', JSON.stringify(red.map((r) => r.n)) === '[17,58,120,233]' && red.every((r) => /không khớp tổ/i.test(r.errors.join(' '))), red.map((r) => [r.n, r.errors]));
      s.check('6 repeated rows are reported', read.rows.filter((r) => r.duplicate).length === 6, read.rows.filter((r) => r.duplicate).map((r) => r.n));
      await confirmButton(page).hover({ force: true });
      const why = await ui.textOf(page.getByTestId('stay-import-why'));
      s.check('"Xác nhận nhập" is disabled and says why: 4 blocked rows are left', (await confirmButton(page).isDisabled()) && /\b4 dòng.*lỗi chặn/.test(why), why);
      const choices = read.rows.filter((r) => r.duplicate).map((r) => ({ rowNumber: r.n, choice: 'SKIP' }));
      const direct = await ctx.call('tt1', 'POST', '/stay-register/import/confirm', { previewId: read.previewId, choices });
      const words = String(direct.body?.error?.message ?? direct.body?.message ?? '');
      s.check('the confirmation sent straight to the server is refused with words', direct.status >= 400 && direct.status < 500 && words.length > 0, [direct.status, direct.body]);
      await ui.goList(ld, 'tdc');
      s.check('the number of entries of the register did not move (database and the list of ld)', (await all()) === before && (await ui.total(ld)) === screenBefore, [before, await all(), screenBefore]);
      await ui.goList(page, 'tdc');
      await page.getByTestId('stay-import-history-open').click();
      await page.getByTestId('stay-import-history').waitFor();
      await page.settle();
      const history = await ui.textOf(page.getByTestId('stay-import-history'));
      s.check('the history of imports has no run of this file', !history.includes(Files.NAMES['F-300-LOI']), history.slice(0, 500));
    },
  },

  'SDC-06-08': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      s.adapter('R-TAY-1, R-XL-VA and R-VA-2BC are made anew for this run with the fields of the precondition (the named set stays as it is); the governed case is one with governance revision 1');
      const tag = ui.uniq();
      const status = await ctx.q.one(`SELECT "id" FROM "directories" WHERE "type" = 'STAY_FILE_STATUS' AND "name" = 'Kiểm diện'`);
      const tay = await ownEntry(ctx, '0608-TAY', { decisionNumber: `22/QĐ-${tag}`, decisionDate: '2026-03-03', note: 'sổ quyển 3', content: 'Nội dung bản ghi tay' });
      await ctx.pg.query(`UPDATE "stay_entries" SET "fileStatusId" = $2 WHERE "id" = $1`, [tay.id, status.id]);
      const xl = await ownEntry(ctx, '0608-XL', { kind: 'CASE', source: 'EXCEL', decisionNumber: `XL/QĐ-${tag}`, decisionDate: '2026-03-03', content: 'Vụ án chưa gắn', accused: [['Nguyễn Văn Bình', 1980], ['Vũ Văn Hai', 1981], ['Vũ Văn Ba', 1982]] });
      const caseId = await ui.fixture(ctx, (S) => S.legalCase(ctx.pg, `VA-0608-${tag}`, { severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05', subjects: [] }));
      await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1 WHERE "id" = $1`, [caseId]);
      const va = await ownEntry(ctx, '0608-VA', { case: caseId, source: 'FROM_CASE', decisionNumber: `08/QĐ-TĐC-${tag}`, decisionDate: '2026-03-03', content: 'Vụ án đã nhận quản trị' });

      const page = await ctx.page('tt1');
      const tep = (content) => ({ content, no: ` 22/qđ-${tag.toLowerCase()} `, date: '03/03/2026', fileStatus: 'Mất', note: '', clause: '', officer: '' });
      const fileA = { name: `tep-a-${tag}.xlsx`, buffer: await B.workbook(ctx, INC, [incidentRow(ctx, '', tep('Nội dung bản ghi tay'))]) };
      await openImport(ctx, page);
      let read = await preview(ctx, page, fileA, { sheet: INC.sheet });
      if (!s.check('file A is previewed', read.previewed && read.rows.length === 1, [read.summary, read.error])) return;
      const row = byRow(read, 5);
      s.check('row 1 is orange, reported as repeating, and names the code of the entry (" 22/qđ " is "22/QĐ")', row.tone === 'orange' && (row.duplicate ?? '').includes(tay.code), [row.tone, row.duplicate]);
      s.check('nothing chosen: "Xác nhận nhập" is disabled', await confirmButton(page).isDisabled());
      await choose(page, 5, 'UPDATE');
      let done = await confirm(ctx, page);
      s.check('after "Cập nhật": updated 1', /cập nhật 1\b/.test(done.done), done);
      await ui.goEntry(page, tay.id);
      let form = await formValues(page);
      s.check('R-TAY-1: the file condition is now "Mất"', /Mất/.test(form.fileStatusId ?? ''), form.fileStatusId);
      s.check('R-TAY-1: the note stays "sổ quyển 3" (an empty Excel cell erases nothing)', form.note === 'sổ quyển 3', form.note);
      s.check('R-TAY-1: the code did not change', (await ui.bodyText(page)).includes(tay.code));

      const fileB = await B.workbook(ctx, CASE, [
        caseRow(ctx, `XL/QĐ-${tag}`, { date: '03/03/2026', content: 'Vụ án chưa gắn', ktNo: `KT-B-${tag}`, ktDate: '05/01/2026', name: 'nguyen van binh', year: 1980, officer: '' }),
        caseRow(ctx, `XL/QĐ-${tag}`, { date: '03/03/2026', content: 'Vụ án chưa gắn', ktNo: `KT-B-${tag}`, ktDate: '05/01/2026', name: 'Trần Thị Mới', year: 1991, officer: '' }),
      ]);
      await openImport(ctx, page);
      read = await preview(ctx, page, { name: `tep-b-${tag}.xlsx`, buffer: fileB }, { sheet: CASE.sheet });
      const dups = read.rows.filter((r) => r.duplicate);
      s.check('file B: the row repeats R-XL-VA', read.previewed && dups.length >= 1 && dups[0].duplicate.includes(xl.code), [read.summary, read.error, read.rows.map((r) => [r.errors, r.duplicate])]);
      for (const d of dups) if (d.choices.length) await choose(page, d.n, 'UPDATE');
      done = await confirm(ctx, page);
      s.check('file B: confirmed with "Cập nhật"', /cập nhật 1\b/.test(done.done), done);
      await ui.goEntry(page, xl.id);
      await page.settle();
      const names = (await page.locator('[data-testid^="stay-accused-"][data-testid$="-fullName"]').evaluateAll((els) => els.map((e) => e.value ?? e.textContent))).filter((name) => !/^Họ và tên/.test(name));
      s.check('R-XL-VA has 4 accused: the 3 old ones and "Trần Thị Mới"; "nguyen van binh" 1980 was not added again', JSON.stringify(names) === JSON.stringify(['Nguyễn Văn Bình', 'Vũ Văn Hai', 'Vũ Văn Ba', 'Trần Thị Mới']), names);

      const fileC = await B.workbook(ctx, CASE, [
        caseRow(ctx, `08/QĐ-TĐC-${tag}`, { date: '03/03/2026', content: 'Vụ án đã nhận quản trị', ktNo: '', ktDate: '', clause: 'điểm c khoản 1 Điều 229 BLTTHS', basis: 'căn cứ khác', note: 'ghi chú từ tệp C', officer: '' }),
      ]);
      await openImport(ctx, page);
      read = await preview(ctx, page, { name: `tep-c-${tag}.xlsx`, buffer: fileC }, { sheet: CASE.sheet });
      s.check('file C: the row repeats the governed entry', read.previewed && (read.rows[0]?.duplicate ?? '').includes(va.code), [read.summary, read.error, read.rows.map((r) => [r.errors, r.duplicate])]);
      await choose(page, 5, 'UPDATE');
      done = await confirm(ctx, page);
      s.check('file C: confirmed with "Cập nhật"', /cập nhật 1\b/.test(done.done), done);
      await ui.goEntry(page, va.id);
      form = await formValues(page);
      s.check('governed entry: number, day and basis unchanged (locked cells)', form.decisionNumber === `08/QĐ-TĐC-${tag}` && form.decisionDate === '2026-03-03' && form.legalBasisClause === 'điểm a khoản 1 Điều 148 BLTTHS' && form.legalBasisContent === 'chưa có kết quả giám định', [form.decisionNumber, form.decisionDate, form.legalBasisClause, form.legalBasisContent]);
      s.check('governed entry: the other cells of the file are written (note)', form.note === 'ghi chú từ tệp C', form.note);

      const beforeSkip = JSON.stringify(await ctx.q.one(`SELECT to_jsonb(e) AS j FROM "stay_entries" e WHERE "id" = $1`, [tay.id]));
      await openImport(ctx, page);
      read = await preview(ctx, page, fileA, { sheet: INC.sheet });
      await choose(page, 5, 'SKIP');
      if (s.check('file A again with "Bỏ qua": the confirmation can be pressed', await confirmButton(page).isEnabled(), await ui.textOf(page.getByTestId('stay-import-why')))) {
        done = await confirm(ctx, page);
        s.check('"bỏ qua 1"', /bỏ qua 1\b/.test(done.done), done);
      }
      s.check('R-TAY-1 did not change', JSON.stringify(await ctx.q.one(`SELECT to_jsonb(e) AS j FROM "stay_entries" e WHERE "id" = $1`, [tay.id])) === beforeSkip);
    },
  },

  'SDC-06-09': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      s.adapter('R-PH-CU is made anew for this run: an entry "Đã phục hồi" with QĐ "61/QĐ-…" of 02/02/2026, T1');
      const tag = ui.uniq();
      const number = `61/QĐ-${tag}`;
      const old = await ownEntry(ctx, '0609', { decisionNumber: number, decisionDate: '2026-02-02', status: 'RESTORED', restore: ['04/QĐ-PH', '2026-11-01'] });
      const snapshot = async () => JSON.stringify(await ctx.q.one(`SELECT to_jsonb(e) AS j FROM "stay_entries" e WHERE "id" = $1`, [old.id]));
      const before = await snapshot();
      const page = await ctx.page('tt1');
      await openImport(ctx, page);
      const file = await B.workbook(ctx, INC, [incidentRow(ctx, number, { date: '02/02/2026' })]);
      const read = await preview(ctx, page, { name: `ket-thuc-${tag}.xlsx`, buffer: file }, { sheet: INC.sheet });
      if (!s.check('the row is previewed', read.previewed && read.rows.length === 1, [read.summary, read.error])) return;
      const row = byRow(read, 5);
      s.check('the repeat names the code of R-PH-CU and its status "Đã phục hồi"', (row.duplicate ?? '').includes(old.code) && /Đã phục hồi/i.test(row.duplicate ?? ''), row.duplicate);
      const labels = row.choices.map((c) => c.label);
      s.check('the two choices are "Bỏ qua" and "Tạo bản ghi mới (lần khác)", no "Cập nhật"', JSON.stringify(labels) === JSON.stringify(['Bỏ qua', 'Tạo bản ghi mới (lần khác)']), labels);
      if (!row.choices.some((c) => c.id === 'CREATE')) return;
      await choose(page, 5, 'CREATE');
      const done = await confirm(ctx, page);
      s.check('the result says "Đã thêm 1"', /Đã thêm 1\b/.test(done.done), done);
      const two = await entriesByNumber(ctx, number);
      s.check('two entries of the same QĐ: the new one "Đang hiệu lực" with its own code', two.length === 2 && two.some((e) => e.id !== old.id && e.status === 'ACTIVE' && e.code !== old.code), two);
      s.check('R-PH-CU is exactly as copied before the import', (await snapshot()) === before);
      const fresh = two.find((e) => e.id !== old.id);
      const found = async (status) => {
        await ui.goList(page, 'tdc', `?stdc_status=${status}&stdc_tk=${encodeURIComponent(`*~${number}`)}`);
        return (await ui.table(page)).rows.map((r) => r.id);
      };
      const [active, ended] = [await found('ACTIVE'), await found('RESTORED')];
      s.check('the list searched by the QĐ number shows the new entry among those in force and the old one among the ended', active.includes(fresh?.id) && ended.includes(old.id), [active, ended]);
    },
  },

  'SDC-06-10': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const hc = await ctx.q.one(`SELECT "id", "code", to_jsonb(e) AS j FROM "stay_entries" e WHERE "id" = 'uat-e-R-HC-2'`);
      const count = () => ctx.q.count(`SELECT count(*) n FROM "stay_entries"`);
      const n0 = await count();
      const file = await B.workbook(ctx, CASE, [caseRow(ctx, '70/QĐ-TĐC', { date: '04/04/2026', content: 'Dòng của tệp kiểm trùng ngoài phạm vi' })]);
      const page = await ctx.page('tt1');
      await openImport(ctx, page);
      const read = await preview(ctx, page, { name: 'ngoai-pham-vi.xlsx', buffer: file }, { sheet: CASE.sheet });
      if (!s.check('the row is previewed', read.previewed && read.rows.length === 1, [read.summary, read.error])) return;
      const row = byRow(read, 5);
      s.check('the row says it repeats an entry "anh/chị không xem được" (SPEC L4 step 3)', /trùng với một bản ghi anh\/chị không xem được/i.test(row.duplicate ?? ''), row.duplicate);
      const whole = `${await ui.textOf(page.getByTestId('stay-import-dialog'))} ${await rowText(page, 5)}`;
      s.check('nothing of the hidden entry: no code, content, case code or accused', ![hc.code, 'Nội dung bản ghi mẫu R-HC-2', 'VA-HC-2'].some((x) => whole.includes(x)), whole.slice(0, 600));
      s.check('the only choice is "Bỏ qua"', JSON.stringify(row.choices.map((c) => c.id)) === '["SKIP"]', row.choices);
      if (row.choices.length) await choose(page, 5, 'SKIP');
      if (s.check('with "Bỏ qua" chosen the confirmation can be pressed', await confirmButton(page).isEnabled(), await ui.textOf(page.getByTestId('stay-import-why')))) {
        const done = await confirm(ctx, page);
        s.check('"Đã thêm 0, cập nhật 0, bỏ qua 1"', /Đã thêm 0, cập nhật 0, bỏ qua 1/.test(done.done), done);
      }
      const after = await ctx.q.one(`SELECT to_jsonb(e) AS j FROM "stay_entries" e WHERE "id" = 'uat-e-R-HC-2'`);
      s.check('R-HC-2 did not change and no entry was made for the row', JSON.stringify(after.j) === JSON.stringify(hc.j) && (await count()) === n0, [n0, await count()]);
    },
  },

  'SDC-06-11': { run: async (s, ctx) => void (await importThreeHundred(s, ctx, { observe: true })) },

  'SDC-06-13': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const tag = ui.uniq();
      const five = async (p) => ({ name: `ma-${p}-${tag}.xlsx`, buffer: await B.workbook(ctx, INC, Array.from({ length: 5 }, (_, i) => incidentRow(ctx, `${p}${tag}-${i}`))) });
      const [a, b] = [await five('M1-'), await five('M2-')];
      const made = (p) => ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "decisionNumber" LIKE $1`, [`${p}${tag}-%`]);
      const batches = () => ctx.q.count(`SELECT count(*) n FROM "stay_import_batches"`);
      const second = await ctx.page('tt1');
      await openImport(ctx, second);
      const m2 = await preview(ctx, second, b);
      const page = await ctx.page('tt1');
      await openImport(ctx, page);
      const m1 = await preview(ctx, page, a);
      if (!s.check('precondition: tt1 has the two preview codes of two clean files of 5 rows', !!m1.previewId && !!m2.previewId && m1.rows.length === 5 && m2.rows.length === 5, [m1.error, m2.error])) return;
      const total = () => ctx.q.count(`SELECT count(*) n FROM "stay_entries"`);
      const [n0, batches0] = [await total(), await batches()];
      let sent = 0;
      page.on('request', (r) => {
        if (r.url().includes('/stay-register/import/confirm')) sent += 1;
      });
      await confirmButton(page).dblclick();
      await page.locator('[data-testid="stay-import-done"], [data-testid="stay-import-error"]').first().waitFor({ timeout: 120000 });
      await page.settle(1500);
      const [done, error] = [await ui.textOf(page.getByTestId('stay-import-done')), await ui.textOf(page.getByTestId('stay-import-error'))];
      s.note(`the double click sent ${sent} confirmation request(s)`);
      s.check('step 1: the first click succeeds with 5 entries and the second writes nothing', /Đã thêm 5/.test(done) && !error && (await made('M1-')) === 5 && (await total()) === n0 + 5, { done, error, made: await made('M1-') });
      const again = await ctx.call('tt1', 'POST', '/stay-register/import/confirm', { previewId: m1.previewId, choices: [] });
      s.check('step 2: the same code sent again is refused', again.status >= 400 && again.status < 500, [again.status, JSON.stringify(again.body).slice(0, 200)]);
      const other = await ctx.call('tt2', 'POST', '/stay-register/import/confirm', { previewId: m2.previewId, choices: [] });
      s.check('step 3: tt2 cannot use the code of tt1', other.status >= 400 && other.status < 500 && (await made('M2-')) === 0, [other.status, JSON.stringify(other.body).slice(0, 200), await made('M2-')]);
      s.check('step 4: the total rose by exactly 5 and there is exactly one new run of import', (await total()) === n0 + 5 && (await batches()) === batches0 + 1, { total: [n0, await total()], batches: [batches0, await batches()] });
      await ui.goList(page, 'tdc');
      await page.getByTestId('stay-import-history-open').click();
      await page.getByTestId('stay-import-history').waitFor();
      await page.settle(800);
      const history = await ui.textOf(page.getByTestId('stay-import-history'));
      s.check('step 4: the history of imports lists the first file once and not the second', history.split(a.name).length === 2 && !history.includes(b.name), history.slice(0, 600));
    },
  },

  'SDC-06-14': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      s.adapter('"09:29 / 09:31": the age of the stored preview is moved back 29 and 31 minutes in the database (the clock of the running server is fixed)');
      const tag = ui.uniq();
      const five = async (p) => ({ name: `han-${p}-${tag}.xlsx`, buffer: await B.workbook(ctx, INC, Array.from({ length: 5 }, (_, i) => incidentRow(ctx, `${p}${tag}-${i}`))) });
      const [a, b] = [await five('M3-'), await five('M4-')];
      const age = (id, minutes) => ctx.pg.query(`UPDATE "stay_import_previews" SET "createdAt" = "createdAt" - make_interval(mins => $2), "expiresAt" = "expiresAt" - make_interval(mins => $2) WHERE "id" = $1`, [id, minutes]);
      const made = (p) => ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "decisionNumber" LIKE $1`, [`${p}${tag}-%`]);
      const page = await ctx.page('tt1');
      await openImport(ctx, page);
      let read = await preview(ctx, page, a);
      await age(read.previewId, 29);
      let done = await confirm(ctx, page);
      s.check('29 minutes after the preview the confirmation succeeds', /Đã thêm 5/.test(done.done) && (await made('M3-')) === 5, done);
      await openImport(ctx, page);
      read = await preview(ctx, page, b);
      await age(read.previewId, 31);
      done = await confirm(ctx, page);
      s.check('31 minutes after: refused, the preview has expired and the file is to be chosen again', /hết hiệu lực|hết hạn|quá 30 phút/i.test(done.error) && /chọn lại tệp|tải lại tệp/i.test(done.error), done);
      s.check('no row was written', (await made('M4-')) === 0, await made('M4-'));
      s.check('the dialog is back at the choice of the file', (await page.getByTestId('stay-import-file').count()) === 1);
      read = await preview(ctx, page, b);
      done = await confirm(ctx, page);
      s.check('the file chosen again is previewed and imported', /Đã thêm 5/.test(done.done) && (await made('M4-')) === 5, done);
    },
  },

  'SDC-06-15': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const made = await Files.ensureFiles(ctx.pg, ui.M.EXCEL_DIR);
      const tag = ui.uniq();
      const team = { t1: B.t1(ctx) };
      const officers = { cb1: { lastName: ui.L.PEOPLE.cb1[1], firstName: ui.L.PEOPLE.cb1[2] } };
      const sheetFile = (n) => X.sheetFile(Files.rows(`V${tag}-`, n).map((r) => ({ ...r, officer: 'cb1' })), team, officers);
      const renamed = await B.loadBook(ctx, await sheetFile(3));
      renamed.worksheets[0].name = 'Sheet1';
      const JSZip = ui.L.fromBackend('jszip');
      const outside = await JSZip.loadAsync(await B.workbook(ctx, INC, [incidentRow(ctx, `N${tag}`)]));
      outside.file('xl/externalLinks/externalLink1.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><externalLink xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"/>');
      const xlsx = (name, buffer) => ({ name, buffer });
      const csv = Buffer.from('STT,Tội danh\n1,173\n');
      const refusedFiles = [
        ['(1) an .xls file', xlsx('so.xls', csv), /\.xlsx/],
        ['(2) a .csv renamed .xlsx', xlsx('so-csv.xlsx', csv), /\.xlsx/],
        ['(3) a file over 5 MB', xlsx('to.xlsx', Buffer.alloc(6 * 1024 * 1024, 7)), /5 MB/],
        ['(4) 5,001 data rows', xlsx('5001.xlsx', await sheetFile(5001)), /5\.000 dòng/],
        ['(6) the sheet renamed "Sheet1"', xlsx('sheet1.xlsx', await B.bytes(renamed)), /Vụ việc TĐC.*Vụ án TĐC.*Vụ án ĐC/],
        ['(7) a changed header', path.join(made.dir, Files.NAMES['F-SAI-TIEU-DE']), /Ô D\d+.*Nội dung nguồn tin.*sai tiêu đề/i],
        ['(8) a file with a macro', path.join(made.dir, Files.NAMES['F-MACRO']), /macro/i],
        ['(9) a link to another file', xlsx('ct-ngoai.xlsx', Buffer.from(await outside.generateAsync({ type: 'nodebuffer' }))), /trỏ ra|ngoài/i],
      ];
      const page = await ctx.page('tt1');
      await openImport(ctx, page);
      for (const [what, file, words] of refusedFiles) {
        const read = await preview(ctx, page, file);
        s.check(`${what}: refused with words that say why`, !read.previewed && words.test(read.error), [read.previewed, read.error]);
        s.check(`${what}: the words are Vietnamese, no bare code or library message`, /[àáảãạăâđêôơưếềểễệốồổỗộớờởỡợứừửữựíìỉĩịýỳỷỹỵ]/i.test(read.error) && !/STAY_|[A-Z]{3,}_[A-Z_]+|Error:|zip|end of central/i.test(read.error), read.error);
        s.check(`${what}: another file can be chosen right away`, await page.getByTestId('stay-import-file').isEnabled());
      }
      const read = await preview(ctx, page, xlsx('5000.xlsx', await sheetFile(5000)), { timeout: 180000 });
      s.check('(5) 5,000 data rows: accepted, the preview table shows them', read.previewed && /5\.000 dòng/.test(read.summary), [read.summary, read.error]);
    },
  },

  'SDC-06-16': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      if (!ctx.f300) {
        const silent = { check: (name, ok, detail) => (ok ? ok : s.check(`(import of F-300-SUA) ${name}`, ok, detail)), notRun: s.notRun, adapter: s.adapter, suspect: s.suspect, note: s.note };
        await importThreeHundred(silent, ctx);
      }
      const run = ctx.f300;
      if (!s.check('the run of 294 added, 4 updated, 2 skipped exists', !!run?.batch)) return;
      const page = await ctx.page('tt1');
      await ui.goList(page, 'tdc');
      await page.getByTestId('stay-import-history-open').click();
      await page.getByTestId('stay-history-table').waitFor();
      const line = page.getByTestId(`stay-history-row-${run.batch}`);
      const cells = (await line.locator('td').allInnerTexts()).map(ui.clean);
      s.check('the line of the run: the date and time of Viet Nam, the person tt1, the file name, 294 / 4 / 2', /11\/12\/2026/.test(cells[0]) && /\d{2}:\d{2}/.test(cells[0]) && cells[1] === B.fullName(ctx, 'tt1') && cells[2].includes(run.file) && cells.slice(3).join('/') === '294/4/2', cells);
      await page.getByTestId(`stay-history-open-${run.batch}`).click();
      await ui.listReady(page);
      const rows = (await ui.table(page)).rows;
      s.check('pressing it opens the register filtered by the run, with the 294 entries it added', new URL(page.url()).pathname === ui.PATHS.tdc && page.url().includes(run.batch) && (await ui.total(page)) >= 294 && rows.length > 0, [page.url(), await ui.total(page)]);
      await page.goBack();
      await ui.listReady(page);
      s.check('there is a way back to the history of imports (the button is on the filtered list)', await ui.shows(page.getByTestId('stay-import-history-open')), page.url());

      const tt2 = await ctx.page('tt2');
      await ui.goList(tt2, 'tdc');
      await tt2.getByTestId('stay-import-history-open').click();
      await tt2.getByTestId('stay-import-history').waitFor();
      await tt2.settle();
      const theirs = await ui.textOf(tt2.getByTestId('stay-import-history'));
      s.check('tt2 does not see the run of T1', !theirs.includes(run.file) && (await tt2.getByTestId(`stay-history-row-${run.batch}`).count()) === 0, theirs.slice(0, 300));
      const own = await ctx.q.count(`SELECT count(*) n FROM "stay_import_batches" WHERE "createdById" = $1`, [ui.L.userId('tt2')]);
      if (own === 0) s.check('with no run of their own tt2 reads "Chưa có lượt nhập nào"', /Chưa có lượt nhập nào/.test(theirs), theirs.slice(0, 300));
      else s.note(`tt2 has ${own} run(s) of an earlier scenario, so the empty sentence cannot be shown on this database`);

      const cb1 = await ctx.page('cb1');
      await ui.goList(cb1, 'tdc');
      s.check('cb1 (no right to import) has neither "Lịch sử nhập" nor "Nhập từ Excel"', (await cb1.getByTestId('stay-import-history-open').count()) === 0 && (await cb1.getByTestId('stay-import').count()) === 0);
    },
  },

  'SDC-06-17': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const tag = ui.uniq();
      const shared = { ktNo: `KT-3BC-${tag}`, ktDate: '05/01/2026', date: '10/02/2026', content: `Vụ ba bị can ${tag}` };
      const people = [
        ['Lê Văn Một', 1980, '11/QĐ\n12/01/2026', '21/QĐ\n10/02/2026'],
        ['Lê Văn Hai', 1981, '12/QĐ\n13/01/2026', '22/QĐ\n10/02/2026'],
        ['Lê Văn Ba', 1982, '13/QĐ\n14/01/2026', '23/QĐ\n10/02/2026'],
      ];
      const rows = [
        ...people.map(([name, year, accKt, accStay]) => caseRow(ctx, `3BC-${tag}`, { ...shared, name, year, accKt, accStay })),
        caseRow(ctx, `KHAC-${tag}`, { name: 'Phạm Văn Khác', year: 1990 }),
      ];
      const page = await ctx.page('tt1');
      await openImport(ctx, page);
      const read = await preview(ctx, page, { name: `va-3bc-${tag}.xlsx`, buffer: await B.workbook(ctx, CASE, rows) }, { sheet: CASE.sheet });
      if (!s.check('the four rows are previewed', read.previewed && read.rows.length === 4, [read.summary, read.error])) return;
      s.check('no blocking finding and no repeat among the three rows of the same case', read.rows.every((r) => r.errors.length === 0 && !r.duplicate), read.rows.map((r) => [r.errors, r.duplicate]));
      s.check('the preview shows that rows 6 and 7 join the record of row 5', /dòng 5/.test(byRow(read, 6).text) && /dòng 5/.test(byRow(read, 7).text) && /gộp/i.test(byRow(read, 6).text), [byRow(read, 6).text, byRow(read, 7).text]);
      const done = await confirm(ctx, page);
      if (!s.check('"Đã thêm 2" (two records for four rows)', /Đã thêm 2\b/.test(done.done), done)) return;
      const [entry] = await entriesByNumber(ctx, `3BC-${tag}`);
      await ui.goEntry(page, entry.id);
      await page.settle();
      const shown = await page.evaluate(() =>
        [...document.querySelectorAll('[data-testid^="stay-accused-row-"]')].map((row) => Object.fromEntries([...row.querySelectorAll('[data-testid^="stay-accused-field-"]')].map((f) => {
          const name = f.getAttribute('data-testid').split('-').pop();
          const input = f.querySelector('input, textarea');
          return [name, input ? input.value : f.textContent.trim()];
        }))),
      );
      const wrong = people.filter(([name, year, accKt, accStay], i) => {
        const p = shown[i] ?? {};
        const [kn, kd] = accKt.split('\n');
        const [sn, sd] = accStay.split('\n');
        const iso = (d) => d.split('/').reverse().join('-');
        const values = Object.values(p);
        return !(p.fullName === name && p.birthYear === String(year) && values.includes(kn) && values.includes(iso(kd)) && values.includes(sn) && values.includes(iso(sd)));
      });
      s.check('the record has exactly the 3 accused with name, birth year and both decisions of each row', shown.length === 3 && wrong.length === 0, shown);
      await ui.goList(page, 'tdc', `?stdc_loai=CASE&stdc_tk=${encodeURIComponent(`*~3BC-${tag}`)}`);
      const list = (await ui.table(page)).rows;
      const header = (await ui.table(page)).headers.find((h) => /số bị can/i.test(h));
      s.check('the column "Số bị can" of the list says 3', list.length === 1 && !!header && list[0].cells[header] === '3', [header, list[0]?.cells]);
    },
  },

  'SDC-06-18': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const bad = await file300(ctx, { bad: [17, 58, 120, 233] });
      const good = await file300(ctx);
      const page = await ctx.page('tt1');
      await openImport(ctx, page);
      await page.getByTestId('stay-import-file').setInputFiles({ name: bad.file.name, mimeType: B.XLSX_TYPE, buffer: bad.file.buffer });
      await page.getByTestId('stay-import-sheet-trigger').click();
      const searchable = (await page.getByTestId('stay-import-sheet-search').count()) === 1;
      const offered = (await page.locator('[data-testid^="stay-import-sheet-option-"]').allInnerTexts()).map(ui.clean);
      s.check('the sheet box is type-to-search and lists the importable sheets of the file', searchable && ['Vụ việc TĐC', 'Vụ án TĐC', 'Vụ án ĐC'].every((n) => offered.some((o) => o.startsWith(n))), { searchable, offered });
      await page.keyboard.press('Escape');
      const read = await preview(ctx, page, bad.file, { sheet: INC.sheet });
      if (!s.check('F-300-LOI is previewed', read.previewed && read.rows.length === 300, [read.summary, read.error])) return;
      const got = await ui.download(page, () => page.getByTestId('stay-import-error-file').click(), 'sdc-06-18-loi');
      const [file] = (await ui.readWorkbook(got.path)).filter((w) => w.name === INC.sheet);
      const data = file.rows.slice(4);
      const column = file.rows.slice(0, 4).reduce((at, row) => Math.max(at, row.findIndex((c) => c.trim() === 'Lỗi')), -1);
      s.check('the error file has the added column "Lỗi"', column >= 18, [column, file.rows[3]]);
      s.check('it is the original file: 300 rows in the same order with the same columns', data.filter((r) => r[INC.content - 1]).length === 300 && data.slice(0, 300).every((r, i) => r[INC.no - 1] === bad.rows[i].no && r[INC.team - 1] === bad.rows[i].team), [data.length, data[0]]);
      const filled = data.map((r, i) => (String(r[column] ?? '').trim() ? i + 5 : null)).filter(Boolean);
      s.check('"Lỗi" is filled at rows 17, 58, 120, 233 only', JSON.stringify(filled) === '[17,58,120,233]', filled);

      await page.getByTestId('stay-import-back').click();
      const fixed = await preview(ctx, page, good.file, { sheet: INC.sheet });
      if (!s.check('F-300-SUA is previewed with its 6 repeats', fixed.previewed && fixed.rows.filter((r) => r.duplicate).length === 6, [fixed.summary, fixed.error])) return;
      await choose(page, good.dupRows[0], 'UPDATE');
      await page.getByTestId('stay-import-apply-UPDATE').click();
      let rows = await B.readRows(page);
      const chosen = (list) => good.dupRows.map((n) => list.find((r) => r.n === n)?.choices.find((c) => c.checked)?.id);
      s.check('"Cập nhật tất cả" sets the 6 repeated rows to "Cập nhật" in one press', chosen(rows).every((c) => c === 'UPDATE'), chosen(rows));
      const all = await confirmButton(page).innerText();
      await choose(page, good.dupRows[2], 'SKIP');
      rows = await B.readRows(page);
      const one = await confirmButton(page).innerText();
      s.check('one row can still be changed alone, and the number of the button follows', chosen(rows)[2] === 'SKIP' && chosen(rows).filter((c) => c === 'UPDATE').length === 5 && /nhập 300 dòng/.test(all) && /nhập 299 dòng/.test(one), [all, one, chosen(rows)]);
    },
  },
};

module.exports = {
  SCENARIOS,
  PREPARE: B.ownNamesUnique,
  SEEDED_FAULT: {
    // The number of the hidden entry R-HC-2 is changed: the row of SDC-06-10 no longer repeats it, so the run goes red.
    break: async (ctx) => {
      await ctx.pg.query(`UPDATE "stay_entries" SET "decisionNumber" = '70/QĐ-KHAC' WHERE "id" = 'uat-e-R-HC-2'`);
    },
    restore: async (ctx) => {
      await ctx.pg.query(`UPDATE "stay_entries" SET "decisionNumber" = '70/QĐ-TĐC' WHERE "id" = 'uat-e-R-HC-2'`);
    },
  },
};
