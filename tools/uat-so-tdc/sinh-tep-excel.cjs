/**
 * The Excel files of the sample data of SPEC 7.3 "Tệp Excel": 300 clean rows, 300 rows with 4 faults + 6 duplicates,
 * 2,000 rows, a wrong header, a file with a macro. Every sheet is written by the PRODUCT'S OWN layout code
 * (`backend/src/stay-register/stay-import/sheet-layout.ts`, `template.ts`, `register-layout-export.ts`: the one
 * declaration of the three sheets that Lane C wrote and the importer reads), so a file made here is exactly as valid as
 * a file the register exports "Theo mẫu sổ". Nothing here keeps a column list of its own.
 *
 *   node tools/uat-so-tdc/sinh-tep-excel.cjs [--ra <folder>]
 *
 * writes the five files (plus a file of the 300 clean rows that the load imports) into the folder, deterministic for
 * a given day and seed, and prints what each holds. `gieo-du-lieu.cjs` calls `buildFiles` and imports the clean file
 * through the real API: the 300 entries of source "Excel" of the sample data ARE the rows of that file.
 *
 * The TypeScript of the product is read by `ts-node` (transpile only), as the other tools of this repository do.
 */
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.cjs');
const K = require('./ke-hoach.cjs');

let product = null;
/** The product's layout code, loaded once. */
function loadProduct() {
  if (product) return product;
  L.fromBackend('ts-node').register({
    transpileOnly: true,
    project: path.join(L.BACKEND, 'tsconfig.json'),
  });
  const dir = path.join(L.BACKEND, 'src/stay-register/stay-import');
  const layout = require(path.join(dir, 'sheet-layout.ts'));
  const exporter = require(path.join(dir, 'register-layout-export.ts'));
  const sheet = layout.STAY_IMPORT_SHEETS.find((s) => s.register === 'SUSPENSION' && s.recordKind === 'INCIDENT');
  if (!sheet) throw new Error('the layout has no sheet of the suspension register for incidents');
  product = { layout, exporter, sheet };
  return product;
}

const day = (text) => (text ? new Date(`${text}T00:00:00.000Z`) : null);

/** A plan row as the entry the layout writer reads (the shape of `LAYOUT_ENTRY_SELECT`). */
function layoutEntryOf(row, teamNames, officerNames) {
  return {
    id: row.id,
    caseId: null,
    crime: row.article ? { articleNo: row.article } : null,
    crimeAbbreviation: null,
    content: row.content,
    // The two-date cell of the layout reads both days of the entry (`receivedOn` is in `LAYOUT_ENTRY_SELECT`).
    receivedOn: day(row.receivedOn),
    occurredOn: day(row.occurredOn),
    severity: row.severity ?? null,
    assignmentDecisionNumber: null,
    assignmentDecisionDate: null,
    prosecutionDecisionNumber: null,
    prosecutionDecisionDate: null,
    decisionNumber: row.decisionNumber ?? null,
    decisionDate: day(row.decisionDate),
    legalBasisClause: row.legalBasisClause ?? null,
    legalBasisContent: null,
    // Written and never read back: the register computes the limitation again (AC-58).
    limitationEndsOn: day(row.D),
    fileStatus: null,
    resolutionResult: null,
    assignedTeam: row.team ? { name: teamNames[row.team] } : null,
    custodyOfficer: row.officer ? officerNames[row.officer] : null,
    custodyOfficerName: null,
    note: row.note ?? null,
    accused: [],
  };
}

/** The workbook of the given plan rows on the sheet "Vụ việc TĐC". */
async function sheetFile(rows, teamNames, officerNames) {
  const { exporter, sheet } = loadProduct();
  return exporter.buildRegisterLayoutFile(sheet, rows.map((r) => layoutEntryOf(r, teamNames, officerNames)));
}

/** The same workbook with one header cell of row 4 changed: the preview refuses it (AC-64). */
async function withWrongHeader(buffer) {
  const ExcelJS = L.fromBackend('exceljs');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const worksheet = workbook.worksheets[0];
  const cell = worksheet.getCell(4, 4);
  cell.value = `${typeof cell.value === 'string' ? cell.value : 'Nội dung'} (sai tiêu đề)`;
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** The same workbook with a VBA part inside: the preview refuses it (AC-64, FILE_HAS_MACRO). */
async function withMacro(buffer) {
  const JSZip = L.fromBackend('jszip');
  const zip = await JSZip.loadAsync(buffer);
  // The part is only named like a macro project: its bytes are not a real VBA project and are never run.
  zip.file('xl/vbaProject.bin', Buffer.from('M73 sample: a part named like a macro project, not a project.'));
  return Buffer.from(await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}

/** The ids of the files, in the order of SPEC 7.3. */
const FILE_NAMES = {
  clean300: 'm73-300-dong-sach.xlsx',
  faults300: 'm73-300-dong-4-loi-6-trung.xlsx',
  rows2000: 'm73-2000-dong.xlsx',
  wrongHeader: 'm73-sai-tieu-de.xlsx',
  macro: 'm73-co-macro.xlsx',
};

/**
 * The five files, from the plan of the day. Returns { name: Buffer }.
 * `teamNames` maps a team key to the name written in the cell, `officerNames` a label to { firstName, lastName }.
 */
async function buildFiles(plan, teamNames, officerNames) {
  const clean = await sheetFile(plan.excel.clean, teamNames, officerNames);
  return {
    [FILE_NAMES.clean300]: clean,
    [FILE_NAMES.faults300]: await sheetFile(plan.excel.faults, teamNames, officerNames),
    [FILE_NAMES.rows2000]: await sheetFile(plan.excel.rows2000, teamNames, officerNames),
    [FILE_NAMES.wrongHeader]: await withWrongHeader(await sheetFile(plan.excel.clean.slice(0, 20), teamNames, officerNames)),
    [FILE_NAMES.macro]: await withMacro(await sheetFile(plan.excel.clean.slice(0, 20), teamNames, officerNames)),
  };
}

module.exports = { loadProduct, layoutEntryOf, sheetFile, withWrongHeader, withMacro, buildFiles, FILE_NAMES };

if (require.main === module) {
  (async () => {
    const People = require('./nguoi-va-to.cjs');
    const out = path.resolve(process.argv.includes('--ra') ? process.argv[process.argv.indexOf('--ra') + 1] : 'C:/PC02/Refs/uat-so-tdc/m73-excel');
    const plan = K.buildPlan({ today: K.todayVn() });
    const teamNames = Object.fromEntries(Object.entries(People.TEAMS).map(([k, t]) => [k, t.name]));
    const officerNames = Object.fromEntries(Object.entries(People.PEOPLE).map(([k, p]) => [k, { lastName: p[1], firstName: p[2] }]));
    const files = await buildFiles(plan, teamNames, officerNames);
    fs.mkdirSync(out, { recursive: true });
    for (const [name, bytes] of Object.entries(files)) {
      fs.writeFileSync(path.join(out, name), bytes);
      console.log(`${name}  ${bytes.length} bytes`);
    }
    console.log(`written to ${out}`);
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
