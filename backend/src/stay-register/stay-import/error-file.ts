import * as ExcelJS from 'exceljs';
import { CELL_PARSE_ERROR } from './cell-parsers';
import {
  FIRST_DATA_ROW,
  LOWER_HEADER_ROW,
  UPPER_HEADER_ROW,
  columnsOf,
  sheetLayoutNamed,
} from './sheet-layout';
import { STAY_IMPORT_ISSUE } from './stay-import.codes';
import { openImportWorkbook } from './stay-import.file';
import type { StoredImportPreview } from './stay-import.preview';
import type { RowIssue } from './stay-import.row';

/**
 * The error file of an Excel import (SPEC AC-65; L4): the file the person sent, with one more column on the right, "Lỗi",
 * that says in words what is wrong with each row, on that row. The person fixes the cells in the same workbook and sends
 * it again. Nothing of the original is changed but that column: every other cell, merged range and width stays.
 *
 * The words are the ones of the import dialog (`importErrors` of `stayRegister.vi.ts`); the file is an Excel file the
 * person keeps, so its text is written here, in Vietnamese, one sentence for each code a preview can give a row. A code
 * with no sentence here is still written, as itself, so no finding is ever dropped from the file.
 */

export const ERROR_COLUMN_HEADER = 'Lỗi';

/** What a row's finding says, by its code. Every code of `STAY_IMPORT_ISSUE` and `CELL_PARSE_ERROR` has one. */
export const ISSUE_TEXT: Readonly<Record<string, string>> = {
  [STAY_IMPORT_ISSUE.REQUIRED_CELL_EMPTY]: 'Ô bắt buộc đang trống. Điền ô này.',
  [STAY_IMPORT_ISSUE.SEVERITY_UNKNOWN]:
    'Phân loại tội phạm không hợp lệ. Ghi một trong: INT, NT, RNT, ĐBNT.',
  [STAY_IMPORT_ISSUE.CRIME_UNKNOWN]:
    'Điều luật không có trong danh mục tội danh. Ghi số điều, ví dụ 173.',
  [STAY_IMPORT_ISSUE.TEAM_UNKNOWN]:
    'Đơn vị lưu giữ không trùng tên tổ nào đang hoạt động. Ghi đúng tên tổ.',
  [STAY_IMPORT_ISSUE.TEAM_OUT_OF_REACH]:
    'Đơn vị lưu giữ là tổ ngoài phạm vi bạn được ghi. Chọn tổ trong phạm vi của bạn.',
  [STAY_IMPORT_ISSUE.OFFICER_AMBIGUOUS]:
    'Tên cán bộ trùng với nhiều tài khoản. Ghi rõ hơn để chỉ một người.',
  [STAY_IMPORT_ISSUE.YEAR_UNREADABLE]:
    'Năm sinh phải là một số nguyên, ví dụ 1980.',
  [STAY_IMPORT_ISSUE.CELL_TOO_LONG]:
    'Ô có nhiều chữ hơn mức cho phép. Rút ngắn lại.',
  [STAY_IMPORT_ISSUE.DUPLICATE_IN_FILE]:
    'Quyết định này đã có ở một dòng khác của tệp. Chỉ giữ một dòng.',
  [STAY_IMPORT_ISSUE.DECISION_NUMBER_MISSING]:
    'Thiếu số quyết định: bản ghi sẽ được gắn cờ "Thiếu QĐ".',
  [STAY_IMPORT_ISSUE.OFFICER_UNMATCHED]:
    'Tên cán bộ không khớp tài khoản nào: giữ nguyên chữ, bản ghi gắn cờ "Chưa gán cán bộ".',
  [STAY_IMPORT_ISSUE.LIMITATION_DIFFERS]:
    'Ngày hết thời hiệu trong tệp khác ngày sổ tính ra; sổ dùng ngày do sổ tính.',
  [STAY_IMPORT_ISSUE.LIMITATION_UNREADABLE]:
    'Không đọc được ngày hết thời hiệu trong tệp; sổ tự tính ngày này.',
  [STAY_IMPORT_ISSUE.TWO_DIGIT_YEAR]:
    'Ngày ghi năm hai chữ số, đã đọc thành năm đầy đủ. Kiểm tra lại.',
  [STAY_IMPORT_ISSUE.DIRECTORY_VALUE_UNMATCHED]:
    'Giá trị không có trong danh mục nên ô này được để trống.',
  [STAY_IMPORT_ISSUE.MERGED_CELL_DIFFERS]:
    'Ô này khác dòng đầu của bản ghi; sổ giữ giá trị của dòng đầu.',
  [CELL_PARSE_ERROR.DATE_UNREADABLE]:
    'Không đọc được ngày. Ghi dạng dd/mm/yyyy.',
  [CELL_PARSE_ERROR.DATE_NOT_A_DAY]: 'Ngày không có trong lịch. Kiểm tra lại.',
  [CELL_PARSE_ERROR.DATE_YEAR_OUT_OF_RANGE]:
    'Năm của ngày nằm ngoài khoảng cho phép.',
  [CELL_PARSE_ERROR.VALUE_UNSUPPORTED]:
    'Ô chứa loại giá trị không đọc được. Nhập lại bằng chữ hoặc số.',
  [CELL_PARSE_ERROR.TOO_MANY_LINES]: 'Ô có nhiều dòng hơn mức cho phép.',
  [CELL_PARSE_ERROR.NUMBER_CONTAINS_DATE]:
    'Số và ngày phải ở hai dòng của ô (xuống dòng giữa số và ngày).',
  // The rules of the register a preview checks on the cells it read (written as codes: the code of a rule is thrown in one place only).
  STAY_DECISION_DATE_IN_FUTURE: 'Ngày quyết định không được sau hôm nay.',
  STAY_DECISION_NUMBER_TOO_LONG:
    'Số quyết định dài quá mức cho phép (50 ký tự).',
  STAY_BIRTH_YEAR_OUT_OF_RANGE: 'Năm sinh nằm ngoài khoảng cho phép.',
  STAY_DATE_INVALID: 'Ngày không hợp lệ.',
  STAY_OCCURRED_IN_FUTURE: 'Ngày xảy ra không được sau hôm nay.',
  STAY_OCCURRED_AFTER_RECEIPT: 'Ngày xảy ra không được sau ngày tiếp nhận.',
  STAY_OCCURRED_AFTER_DETECTED: 'Ngày xảy ra không được sau ngày phát hiện.',
  STAY_DECISION_DATE_BEFORE_RECEIPT:
    'Ngày quyết định không được trước ngày tiếp nhận.',
};

/** The sentence of a finding: its text, the cell it concerns and what was read there. */
export function issueSentence(issue: RowIssue): string {
  const text = ISSUE_TEXT[issue.code] ?? `Mã lỗi ${issue.code}.`;
  const cell = issue.cell ? ` (ô ${issue.cell})` : '';
  const other =
    issue.otherRow === undefined ? '' : ` Xem dòng ${issue.otherRow}.`;
  const received =
    issue.received === undefined || issue.received === ''
      ? ''
      : ` Đang ghi: "${issue.received}".`;
  return `${text}${cell}${other}${received}`;
}

/** The text of the column for one row: the blocking findings first, then the warnings, one per line. */
export function errorCellText(row: {
  errors: RowIssue[];
  warnings: RowIssue[];
}): string {
  return [
    ...row.errors.map((issue) => `Lỗi: ${issueSentence(issue)}`),
    ...row.warnings.map((issue) => `Cảnh báo: ${issueSentence(issue)}`),
  ].join('\n');
}

const ERROR_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFDE2E2' },
};
const WARNING_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFFF4CC' },
};

/**
 * The original workbook with the column "Lỗi" after its last column. A row with nothing to say has an empty cell there.
 * The workbook goes through the same checks as an upload first: this never opens what the preview would have refused.
 */
export async function buildErrorFile(
  original: Buffer,
  fileName: string,
  stored: StoredImportPreview,
): Promise<Buffer> {
  const workbook = await openImportWorkbook(original, fileName);
  const sheet = workbook.worksheets.find(
    (candidate) => sheetLayoutNamed(candidate.name)?.name === stored.sheet,
  );
  if (!sheet) return Buffer.from(await workbook.xlsx.writeBuffer());

  const layout = sheetLayoutNamed(stored.sheet);
  const lastColumn = Math.max(
    sheet.columnCount,
    layout ? Math.max(...columnsOf(layout).map((c) => c.index)) : 0,
  );
  const target = lastColumn + 1;
  const header = sheet.getCell(LOWER_HEADER_ROW, target);
  header.value = ERROR_COLUMN_HEADER;
  header.font = { bold: true, color: { argb: 'FFB91C1C' } };
  header.alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.getCell(UPPER_HEADER_ROW, target).value = null;
  sheet.getColumn(target).width = 70;

  for (const row of stored.rows) {
    if (row.rowNumber < FIRST_DATA_ROW) continue;
    if (row.errors.length === 0 && row.warnings.length === 0) continue;
    const cell = sheet.getCell(row.rowNumber, target);
    cell.value = errorCellText(row);
    cell.alignment = { wrapText: true, vertical: 'top' };
    cell.fill = row.errors.length > 0 ? ERROR_FILL : WARNING_FILL;
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
