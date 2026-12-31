/**
 * The small Excel file the clip "Báo cáo động" brings its criteria from: ten criteria, numbered so that 1.1–1.3
 * are children of 1 and 3.1–3.2 children of 3, with a unit column. Invented content.
 *
 *   node tools/guide-recorder/demo/make-criteria-xlsx.cjs   → tools/guide-recorder/.work/chi-tieu-thong-ke-thang.xlsx
 */
const path = require('node:path');
const fs = require('node:fs');
const ExcelJS = require(path.join(__dirname, '../../../backend/node_modules/exceljs'));

const ROWS = [
  ['1', 'Đơn thư tiếp nhận trong tháng', 'đơn'],
  ['1.1', 'Đơn tố cáo', 'đơn'],
  ['1.2', 'Đơn khiếu nại', 'đơn'],
  ['1.3', 'Đơn kiến nghị, phản ánh', 'đơn'],
  ['2', 'Đơn thư đã giải quyết xong', 'đơn'],
  ['3', 'Vụ việc thụ lý mới', 'vụ'],
  ['3.1', 'Tin báo, tố giác tội phạm', 'vụ'],
  ['3.2', 'Kiến nghị khởi tố', 'vụ'],
  ['4', 'Vụ án khởi tố mới', 'vụ'],
  ['5', 'Bị can khởi tố mới', 'người'],
];
const OUT = path.join(__dirname, '../.work/chi-tieu-thong-ke-thang.xlsx');

(async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Chỉ tiêu tháng');
  sheet.columns = [{ width: 8 }, { width: 44 }, { width: 12 }];
  sheet.getRow(1).values = ['Mã', 'Tiêu chí thống kê', 'Đơn vị tính'];
  sheet.getRow(1).font = { bold: true };
  ROWS.forEach((row, i) => {
    sheet.getRow(i + 2).values = row;
    // The code is text: Excel must not turn "1.1" into a number.
    sheet.getCell(`A${i + 2}`).numFmt = '@';
    if (!row[0].includes('.')) sheet.getCell(`B${i + 2}`).font = { bold: true };
  });
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  await workbook.xlsx.writeFile(OUT);
  console.log(OUT);
})().catch((e) => { console.error(e.message); process.exit(1); });

module.exports = { ROWS, OUT };
