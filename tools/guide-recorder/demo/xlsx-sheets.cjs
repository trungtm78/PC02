/**
 * Prints the sheets of an .xlsx and the first rows of each, to check what a clip SAYS about a downloaded file
 * against the file itself.
 *
 *   node tools/guide-recorder/demo/xlsx-sheets.cjs <file.xlsx> [rows]
 */
const path = require('node:path');
const ExcelJS = require(path.join(__dirname, '../../../backend/node_modules/exceljs'));

(async () => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(process.argv[2]);
  const rows = Number(process.argv[3] || 6);
  workbook.eachSheet((sheet) => {
    console.log(`── ${sheet.name} (${sheet.rowCount} rows)`);
    for (let r = 1; r <= Math.min(rows, sheet.rowCount); r++) {
      const cells = [];
      sheet.getRow(r).eachCell({ includeEmpty: false }, (cell) => cells.push(String(cell.result ?? cell.text ?? cell.value).slice(0, 28)));
      if (cells.length) console.log('   ', cells.join(' | '));
    }
  });
})().catch((e) => { console.error(e.message); process.exit(1); });
