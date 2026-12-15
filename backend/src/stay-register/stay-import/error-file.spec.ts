import * as ExcelJS from 'exceljs';
import { CELL_PARSE_ERROR } from './cell-parsers';
import {
  ERROR_COLUMN_HEADER,
  ISSUE_TEXT,
  buildErrorFile,
  errorCellText,
  issueSentence,
} from './error-file';
import {
  FIRST_DATA_ROW,
  LOWER_HEADER_ROW,
  columnsOf,
  sheetLayoutNamed,
} from './sheet-layout';
import { STAY_IMPORT_ERROR, STAY_IMPORT_ISSUE } from './stay-import.codes';
import type { StoredImportPreview } from './stay-import.preview';
import type { PreviewRow, RowIssue } from './stay-import.row';
import { buildImportTemplate } from './template';

/**
 * The error file of an import (AC-65): the file the person sent plus the column "Lỗi", on the right row. Expected values
 * come from the SPEC: the original is kept as it is, each finding is said in words on the row it is about, a row without
 * a finding has an empty cell, and a file the import would have refused is not opened.
 */
const SHEET = 'Vụ việc TĐC';

const row = (
  rowNumber: number,
  errors: RowIssue[] = [],
  warnings: RowIssue[] = [],
): PreviewRow =>
  ({
    rowNumber,
    entry: {},
    accused: null,
    limitation: { endsOn: null, mode: null, inFile: null },
    flags: { missingDecision: false, officerUnassigned: false },
    errors,
    warnings,
    duplicate: null,
    mergedInto: null,
    mergedRows: [],
  }) as PreviewRow;

const stored = (rows: PreviewRow[]): StoredImportPreview => ({
  version: 1,
  fileName: 'tep.xlsx',
  fileHash: 'x',
  sheet: SHEET,
  register: 'SUSPENSION',
  recordKind: 'INCIDENT',
  rows,
});

async function workbookWithRows(): Promise<{
  buffer: Buffer;
  lastColumn: number;
}> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load((await buildImportTemplate()) as never);
  const sheet = workbook.getWorksheet(SHEET)!;
  const columns = columnsOf(sheetLayoutNamed(SHEET)!);
  const content = columns.find((c) => c.key === 'content')!;
  for (let i = 0; i < 3; i += 1)
    sheet.getCell(FIRST_DATA_ROW + i, content.index).value = `nội dung ${i}`;
  return {
    buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
    lastColumn: Math.max(...columns.map((c) => c.index)),
  };
}

const open = async (buffer: Buffer) => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as never);
  return workbook.getWorksheet(SHEET)!;
};

describe('the error file of an import (AC-65)', () => {
  it('says every code of a finding in words, so no finding reaches the file as a bare code', () => {
    const codes = [
      ...Object.values(STAY_IMPORT_ISSUE),
      ...Object.values(CELL_PARSE_ERROR),
    ];
    const missing = codes.filter((code) => !(code in ISSUE_TEXT));
    expect(missing).toEqual([]);
  });

  it('keeps the original cells and adds the column "Lỗi" after the last one, on the right rows', async () => {
    const { buffer, lastColumn } = await workbookWithRows();
    const content = columnsOf(sheetLayoutNamed(SHEET)!).find(
      (c) => c.key === 'content',
    )!;
    const preview = stored([
      row(FIRST_DATA_ROW),
      row(FIRST_DATA_ROW + 1, [
        {
          code: STAY_IMPORT_ISSUE.REQUIRED_CELL_EMPTY,
          column: 'decisionDate',
          cell: 'J6',
        },
        {
          code: CELL_PARSE_ERROR.DATE_UNREADABLE,
          column: 'occurredOn',
          cell: 'I6',
          received: 'hôm qua',
        },
      ]),
      row(
        FIRST_DATA_ROW + 2,
        [],
        [
          {
            code: STAY_IMPORT_ISSUE.DECISION_NUMBER_MISSING,
            column: null,
            cell: null,
          },
        ],
      ),
    ]);

    const sheet = await open(await buildErrorFile(buffer, 'tep.xlsx', preview));

    const column = lastColumn + 1;
    expect(sheet.getCell(LOWER_HEADER_ROW, column).value).toBe(
      ERROR_COLUMN_HEADER,
    );
    // The original is still there.
    for (let i = 0; i < 3; i += 1)
      expect(sheet.getCell(FIRST_DATA_ROW + i, content.index).value).toBe(
        `nội dung ${i}`,
      );
    expect(sheet.getCell(FIRST_DATA_ROW, column).value).toBeNull();
    const second = sheet.getCell(FIRST_DATA_ROW + 1, column).value as string;
    expect(second.split('\n')).toEqual([
      'Lỗi: Ô bắt buộc đang trống. Điền ô này rồi nhập lại. (ô J6)',
      'Lỗi: Không đọc được ngày. Ghi theo dạng ngày/tháng/năm, ví dụ 26/07/1999. (ô I6) Đang ghi: "hôm qua".',
    ]);
    expect(sheet.getCell(FIRST_DATA_ROW + 2, column).value as string).toMatch(
      /^Cảnh báo: Thiếu số quyết định/,
    );
  });

  it('names the other row of a repeated decision', () => {
    expect(
      issueSentence({
        code: STAY_IMPORT_ISSUE.DUPLICATE_IN_FILE,
        column: 'decisionNumber',
        cell: 'K9',
        otherRow: 6,
      }),
    ).toBe(
      'Dòng này trùng quyết định (số, ngày, đơn vị lưu giữ) với một dòng khác trong tệp. Bỏ dòng thừa hoặc sửa số quyết định. Sheet Vụ án: các dòng cùng vụ chỉ được gộp khi cùng ghi số và ngày quyết định khởi tố vụ án, mỗi dòng một bị can khác nhau. (ô K9) Xem dòng 6.',
    );
  });

  it('writes a code it has no sentence for as itself, and never starts a cell with a formula sign', () => {
    const text = errorCellText({
      errors: [{ code: 'STAY_SOMETHING_NEW', column: null, cell: null }],
      warnings: [],
    });
    expect(text).toBe('Lỗi: Mã lỗi STAY_SOMETHING_NEW.');
    expect(text.startsWith('=')).toBe(false);
  });

  it('does not open a file the import would have refused', async () => {
    await expect(
      buildErrorFile(Buffer.from('not a workbook'), 'tep.xlsx', stored([])),
    ).rejects.toMatchObject({ code: STAY_IMPORT_ERROR.FILE_NOT_XLSX });
    await expect(
      buildErrorFile(Buffer.from('PK'), 'tep.csv', stored([])),
    ).rejects.toMatchObject({ code: STAY_IMPORT_ERROR.FILE_NOT_XLSX });
  });
});
