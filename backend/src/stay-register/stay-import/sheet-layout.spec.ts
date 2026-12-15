import * as fs from 'fs';
import * as path from 'path';
import * as ExcelJS from 'exceljs';
import {
  FIRST_DATA_ROW,
  STAY_IMPORT_SHEETS,
  TEMPLATE_INPUT_ROWS,
  cellText,
  checkHeader,
  columnsOf,
  plainText,
  readDataRows,
  sheetLayoutNamed,
  type SheetLayout,
} from './sheet-layout';
import { buildImportTemplate } from './template';

/**
 * Oracles, never taken from the code under test:
 *  - the header cells and merged ranges of "Vụ việc TĐC" and "Vụ án TĐC" are copied, cell by cell, from the owner's
 *    workbook `docs/Requirements/Mẫu Module quản lý Tạm đình chỉ.xlsx` (rows 1 to 4; that folder is not in git, so the
 *    texts are written here as literals and CI checks them without the file);
 *  - "Vụ án ĐC" follows SPEC G-11 and uat/approved/06-nhap-excel SDC-06-01: the "Vụ án TĐC" sheet with "QĐ TĐC" written
 *    "QĐ đình chỉ" and no "QĐ TĐC bị can" column (the columns after it move one to the left);
 *  - the four levels of the "Phân loại" list are the ones the owner's workbook offers (F5: "INT,NT,RNT,ĐBNT");
 *  - SPEC G-01: one date in the column "Ngày tiếp nhận nguồn tin/ Ngày xảy ra" is the occurrence date; two dates are the
 *    date of receipt then the occurrence date, as the header orders them (docs/decisions.md, 15/12/2026).
 */

const OWNER_WORKBOOK = path.resolve(
  __dirname,
  '../../../../docs/Requirements/Mẫu Module quản lý Tạm đình chỉ.xlsx',
);

const SHEET_NAMES = ['Vụ việc TĐC', 'Vụ án TĐC', 'Vụ án ĐC'];

const ORACLE: Record<
  string,
  { cells: Array<[string, string]>; merges: string[] }
> = {
  'Vụ việc TĐC': {
    cells: [
      [
        'J1',
        'DANH SÁCH VỤ VIỆC TẠM ĐÌNH CHỈ\nCÒN THỜI HIỆU TRUY CỨU TRÁCH NHIỆM HÌNH SỰ',
      ],
      ['A3', 'STT'],
      ['B3', ' Tội danh\n(Theo điều luật giống bên đơn)'],
      ['C3', ' Tội danh'],
      ['D3', 'Nội dung nguồn tin '],
      ['E3', 'Ngày tiếp nhận nguồn tin/ Ngày xảy ra'],
      ['F3', 'Phân loại tội phạm'],
      ['G3', ' Phân công\n giải quyết nguồn tin\n(Số/ngày,tháng, năm)'],
      ['I3', ' Quyết định \nTạm đình chỉ\n(Số/ngày,tháng, năm)'],
      ['K3', 'Căn cứ\n Tạm đình chỉ'],
      ['M3', 'Ngày/tháng/năm hết thời hiệu truy cứu TNHS'],
      ['N3', 'Tình trạng hồ sơ'],
      ['O3', 'Kết quả giải quyết'],
      ['Q3', 'Cán bộ Quản lý hồ sơ'],
      ['R3', 'Ghi chú'],
      ['G4', 'Số'],
      ['H4', 'Ngày'],
      ['I4', 'Số'],
      ['J4', 'Ngày'],
      ['K4', 'Điểm, Khoản, Điều luật'],
      ['L4', 'Nội dung (xác minh, định giá, cung cấp tài liệu, …)'],
      ['P4', 'Đơn vị lưu giữ, bảo quản hồ sơ'],
    ],
    merges: [
      'A1:D1',
      'J1:R1',
      'P2:R2',
      'A3:A4',
      'B3:B4',
      'C3:C4',
      'D3:D4',
      'E3:E4',
      'F3:F4',
      'G3:H3',
      'I3:J3',
      'K3:L3',
      'M3:M4',
      'N3:N4',
      'O3:O4',
      'Q3:Q4',
      'R3:R4',
    ],
  },
  'Vụ án TĐC': {
    cells: [
      [
        'G1',
        'DANH SÁCH CÁC VỤ ÁN TẠM ĐÌNH CHỈ \nCÒN THỜI HIỆU TRUY CỨU TRÁCH NHIỆM HÌNH SỰ',
      ],
      ['A3', 'Stt'],
      ['B3', ' Tội danh'],
      ['C3', 'Tóm tắt nội dung vụ án'],
      ['D3', 'Ngày tiếp nhận nguồn tin/ Ngày xảy ra'],
      ['E3', 'Phân loại tội phạm'],
      ['F3', 'Quyết định KTVAHS \n'],
      ['H3', ' Quyết định \nTĐC vụ án\n(Số/ngày/tháng/năm)'],
      ['J3', ' Quyết định \nKhởi tố bị can\n(Số/ngày/tháng/năm)'],
      ['K3', ' Quyết định TĐC bị can\n(Số/ngày/tháng/năm)'],
      ['L3', 'Họ tên bị can'],
      ['M3', 'Năm sinh'],
      ['N3', 'Căn cứ tạm đình chỉ vụ án, bị can'],
      ['P3', 'Ngày/tháng/năm hết thời hiệu truy cứu TNHS'],
      ['Q3', 'Tình trạng hồ sơ'],
      ['R3', 'Kết quả giải quyết'],
      ['T3', 'Cán bộ Quản lý hồ sơ'],
      ['U3', 'Ghi chú '],
      ['F4', '(Số)'],
      ['G4', 'ngày/tháng/năm'],
      ['H4', '(Số)'],
      ['I4', 'ngày/tháng/năm'],
      ['N4', 'Điểm, Khoản, Điều luật'],
      ['O4', 'Nội dung (xác minh, định giá, cung cấp tài liệu, …)'],
      ['S4', 'Đơn vị lưu giữ, bảo quản hồ sơ'],
    ],
    merges: [
      'A1:C1',
      'G1:U1',
      'S2:T2',
      'A3:A4',
      'B3:B4',
      'C3:C4',
      'D3:D4',
      'E3:E4',
      'F3:G3',
      'H3:I3',
      'J3:J4',
      'K3:K4',
      'L3:L4',
      'M3:M4',
      'N3:O3',
      'P3:P4',
      'Q3:Q4',
      'R3:R4',
      'T3:T4',
      'U3:U4',
    ],
  },
  'Vụ án ĐC': {
    cells: [
      [
        'G1',
        'DANH SÁCH CÁC VỤ ÁN ĐÌNH CHỈ \nCÒN THỜI HIỆU TRUY CỨU TRÁCH NHIỆM HÌNH SỰ',
      ],
      ['A3', 'Stt'],
      ['B3', ' Tội danh'],
      ['C3', 'Tóm tắt nội dung vụ án'],
      ['D3', 'Ngày tiếp nhận nguồn tin/ Ngày xảy ra'],
      ['E3', 'Phân loại tội phạm'],
      ['F3', 'Quyết định KTVAHS \n'],
      ['H3', ' Quyết định \nđình chỉ vụ án\n(Số/ngày/tháng/năm)'],
      ['J3', ' Quyết định \nKhởi tố bị can\n(Số/ngày/tháng/năm)'],
      ['K3', 'Họ tên bị can'],
      ['L3', 'Năm sinh'],
      ['M3', 'Căn cứ đình chỉ vụ án, bị can'],
      ['O3', 'Ngày/tháng/năm hết thời hiệu truy cứu TNHS'],
      ['P3', 'Tình trạng hồ sơ'],
      ['Q3', 'Kết quả giải quyết'],
      ['S3', 'Cán bộ Quản lý hồ sơ'],
      ['T3', 'Ghi chú '],
      ['F4', '(Số)'],
      ['G4', 'ngày/tháng/năm'],
      ['H4', '(Số)'],
      ['I4', 'ngày/tháng/năm'],
      ['M4', 'Điểm, Khoản, Điều luật'],
      ['N4', 'Nội dung (xác minh, định giá, cung cấp tài liệu, …)'],
      ['R4', 'Đơn vị lưu giữ, bảo quản hồ sơ'],
    ],
    merges: [
      'A1:C1',
      'G1:T1',
      'R2:S2',
      'A3:A4',
      'B3:B4',
      'C3:C4',
      'D3:D4',
      'E3:E4',
      'F3:G3',
      'H3:I3',
      'J3:J4',
      'K3:K4',
      'L3:L4',
      'M3:N3',
      'O3:O4',
      'P3:P4',
      'Q3:Q4',
      'S3:S4',
      'T3:T4',
    ],
  },
};

const SEVERITY_LIST = '"INT,NT,RNT,ĐBNT"';

// ── Helpers that read a workbook the way Excel shows it (no code under test) ─────────────────────────────────────

function textOf(value: ExcelJS.CellValue): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object' && 'richText' in value)
    return value.richText.map((run) => run.text).join('');
  return String(value as string | number);
}

/** The non-empty cells of rows 1 to 4, a merged range counted once at its top-left cell. */
function headerCells(sheet: ExcelJS.Worksheet): Array<[string, string]> {
  const cells: Array<[string, string]> = [];
  for (let row = 1; row <= 4; row++) {
    sheet.getRow(row).eachCell((cell) => {
      if (cell.isMerged && cell.master !== cell) return;
      const text = textOf(cell.value);
      if (text !== null) cells.push([cell.address, text]);
    });
  }
  return cells.sort(([a], [b]) => a.localeCompare(b));
}

/** The merged ranges that start in rows 1 to 4 (the owner's sheet also merges two footer ranges in row 15). */
function headerMerges(sheet: ExcelJS.Worksheet): string[] {
  const merges = (sheet.model as unknown as { merges: string[] }).merges;
  return merges
    .filter((range) => Number(/^[A-Z]+(\d+)/.exec(range)![1]) <= 4)
    .sort();
}

const sorted = <T extends [string, string]>(cells: T[]): T[] =>
  [...cells].sort(([a], [b]) => a.localeCompare(b));

async function load(buffer: Buffer | ArrayBuffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as ArrayBuffer);
  return workbook;
}

/** The column letter under a header text of the lower or upper header row, found the way a person finds it. */
function letterUnder(sheet: ExcelJS.Worksheet, header: string): string {
  for (const row of [3, 4]) {
    let found: string | null = null;
    sheet.getRow(row).eachCell((cell) => {
      if (cell.isMerged && cell.master !== cell) return;
      if (textOf(cell.value) === header && found === null)
        found = cell.address.replace(/\d+$/, '');
    });
    if (found !== null) return found;
  }
  throw new Error(`no header "${header}"`);
}

function renamed(
  layouts: readonly SheetLayout[],
  sheetName: string,
  key: string,
  header: string,
): SheetLayout[] {
  const copy = structuredClone(layouts) as SheetLayout[];
  const sheet = copy.find((s) => s.name === sheetName)!;
  for (const block of sheet.blocks) {
    const columns = block.kind === 'GROUP' ? block.columns : [block.column];
    for (const column of columns)
      if (column.key === key) column.header = header;
  }
  return copy;
}

// ── The template ──────────────────────────────────────────────────────────────────────────────────────────────────

describe('the import template (AC-56, SDC-06-01)', () => {
  let workbook: ExcelJS.Workbook;

  beforeAll(async () => {
    workbook = await load(await buildImportTemplate());
  });

  it('has exactly the three sheets of G-11, in order', () => {
    expect(workbook.worksheets.map((s) => s.name)).toEqual(SHEET_NAMES);
  });

  it.each(SHEET_NAMES)(
    '%s: every header cell of rows 1 to 4 holds the owner text, and no other cell holds any',
    (name) => {
      const sheet = workbook.getWorksheet(name)!;
      expect(headerCells(sheet)).toEqual(sorted(ORACLE[name].cells));
    },
  );

  it.each(SHEET_NAMES)(
    '%s: the merged ranges of rows 1 to 4 are the owner ones',
    (name) => {
      const sheet = workbook.getWorksheet(name)!;
      expect(headerMerges(sheet)).toEqual([...ORACLE[name].merges].sort());
    },
  );

  it.each(SHEET_NAMES)(
    '%s: the "Phân loại tội phạm" column offers the four levels as a list on every input row',
    (name) => {
      const sheet = workbook.getWorksheet(name)!;
      const letter = letterUnder(sheet, 'Phân loại tội phạm');
      for (const row of [
        FIRST_DATA_ROW,
        FIRST_DATA_ROW + TEMPLATE_INPUT_ROWS - 1,
      ]) {
        expect(sheet.getCell(`${letter}${row}`).dataValidation).toMatchObject({
          type: 'list',
          allowBlank: true,
          showErrorMessage: true,
          formulae: [SEVERITY_LIST],
        });
      }
      expect(
        sheet.getCell(`${letter}${FIRST_DATA_ROW + TEMPLATE_INPUT_ROWS}`)
          .dataValidation,
      ).toBeUndefined();
      expect(sheet.getCell(`${letter}4`).dataValidation).toBeUndefined();
    },
  );

  it('covers 5,000 input rows, the most an import may hold (AC-64, NF-02)', () => {
    expect(TEMPLATE_INPUT_ROWS).toBe(5000);
  });

  it.each(SHEET_NAMES)(
    '%s: its own header passes the header check, and the template has no data row',
    (name) => {
      const sheet = workbook.getWorksheet(name)!;
      const layout = sheetLayoutNamed(name)!;
      expect(checkHeader(sheet, layout)).toEqual([]);
      expect(readDataRows(sheet, layout)).toEqual([]);
    },
  );
});

// ── The declaration ───────────────────────────────────────────────────────────────────────────────────────────────

describe('the declaration of the three sheets', () => {
  it('names the register and the kind of record of each sheet', () => {
    expect(
      STAY_IMPORT_SHEETS.map((s) => [s.name, s.register, s.recordKind]),
    ).toEqual([
      ['Vụ việc TĐC', 'SUSPENSION', 'INCIDENT'],
      ['Vụ án TĐC', 'SUSPENSION', 'CASE'],
      ['Vụ án ĐC', 'DISCONTINUATION', 'CASE'],
    ]);
  });

  it.each(SHEET_NAMES)(
    '%s: "Ngày tiếp nhận nguồn tin/ Ngày xảy ra" holds both dates, receipt and occurrence',
    (name) => {
      const combined = columnsOf(sheetLayoutNamed(name)!).find(
        (c) => plainText(c.header) === 'Ngày tiếp nhận nguồn tin/ Ngày xảy ra',
      )!;
      expect(combined.value).toEqual({
        kind: 'RECEIVED_AND_OCCURRED',
        received: { on: 'ENTRY', field: 'receivedOn' },
        occurred: { on: 'ENTRY', field: 'occurredOn' },
      });
    },
  );

  it.each(SHEET_NAMES)(
    '%s: the template says, on the cells of that column, how to write one or two dates',
    async (name) => {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load((await buildImportTemplate()) as never);
      const column = columnsOf(sheetLayoutNamed(name)!).find(
        (c) => c.key === 'occurredOn',
      )!;
      for (const row of [
        FIRST_DATA_ROW,
        FIRST_DATA_ROW + TEMPLATE_INPUT_ROWS - 1,
      ]) {
        const hint = workbook
          .getWorksheet(name)!
          .getCell(`${column.letter}${row}`).dataValidation;
        expect(hint).toMatchObject({ showInputMessage: true });
        expect(hint.prompt).toContain('ngày tiếp nhận');
        expect(hint.prompt).toContain('ngày xảy ra');
        expect(hint.prompt).toContain('Alt+Enter');
        // Excel cuts, then refuses, a longer input message or title.
        expect(hint.prompt!.length).toBeLessThanOrEqual(255);
        expect(hint.promptTitle!.length).toBeLessThanOrEqual(32);
      }
    },
  );

  it('"Vụ án ĐC" has no column for the suspension decision of an accused (G-11)', () => {
    const fields = columnsOf(sheetLayoutNamed('Vụ án ĐC')!).flatMap((c) =>
      c.value.kind === 'NUMBER_AND_DATE'
        ? [c.value.number.field, c.value.date.field]
        : [],
    );
    expect(fields).not.toContain('stayDecisionNumber');
    expect(fields).toContain('prosecutionDecisionNumber');
  });

  it('finds a sheet by its name however its blanks, accents or case are written, and nothing for another name', () => {
    expect(sheetLayoutNamed('  vụ ÁN   tđc ')?.name).toBe('Vụ án TĐC');
    expect(sheetLayoutNamed('Vụ án TĐC'.normalize('NFD'))?.name).toBe(
      'Vụ án TĐC',
    );
    expect(sheetLayoutNamed('Sheet1')).toBeUndefined();
  });

  it('gives every column of a sheet its own key', () => {
    for (const sheet of STAY_IMPORT_SHEETS) {
      const keys = columnsOf(sheet).map((c) => c.key);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});

// ── The reader ────────────────────────────────────────────────────────────────────────────────────────────────────

describe('reading a filled template', () => {
  it('reads each value under its header into the column the declaration names', async () => {
    const workbook = await load(await buildImportTemplate());
    const sheet = workbook.getWorksheet('Vụ án TĐC')!;
    const written: Array<[string, ExcelJS.CellValue]> = [
      ['Stt', 1],
      [' Tội danh', 142],
      ['Ngày tiếp nhận nguồn tin/ Ngày xảy ra', '08/03/2018'],
      ['Phân loại tội phạm', 'INT'],
      ['(Số)', 47],
      [' Quyết định \nKhởi tố bị can\n(Số/ngày/tháng/năm)', '47\n11/01/2000'],
      ['Họ tên bị can', 'Bị can A'],
      ['Năm sinh', 1968],
      ['Đơn vị lưu giữ, bảo quản hồ sơ', 'Tổ 1'],
      ['Ghi chú ', 'ghi chú thử'],
    ];
    for (const [header, value] of written)
      sheet.getCell(`${letterUnder(sheet, header)}7`).value = value;
    const reloaded = await load(await workbook.xlsx.writeBuffer());

    const rows = readDataRows(
      reloaded.getWorksheet('Vụ án TĐC')!,
      sheetLayoutNamed('Vụ án TĐC')!,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].rowNumber).toBe(7);
    expect(rows[0].cells).toMatchObject({
      rowNumber: 1,
      crimeArticle: 142,
      occurredOn: '08/03/2018',
      severity: 'INT',
      prosecutionDecisionNumber: 47,
      accusedProsecutionDecision: '47\n11/01/2000',
      accusedName: 'Bị can A',
      accusedBirthYear: 1968,
      custodyTeam: 'Tổ 1',
      note: 'ghi chú thử',
      content: null,
      decisionNumber: null,
    });
  });

  it('names the header cell that differs, with the text expected and the text found', async () => {
    const workbook = await load(await buildImportTemplate());
    const sheet = workbook.getWorksheet('Vụ việc TĐC')!;
    sheet.getCell('R3').value = 'Ghi chu khac';
    sheet.getCell('H4').value = null;
    expect(checkHeader(sheet, sheetLayoutNamed('Vụ việc TĐC')!)).toEqual([
      { address: 'H4', expected: 'Ngày', found: '' },
      { address: 'R3', expected: 'Ghi chú', found: 'Ghi chu khac' },
    ]);
  });

  it('accepts a header written with other blanks, line breaks or case', async () => {
    const workbook = await load(await buildImportTemplate());
    const sheet = workbook.getWorksheet('Vụ việc TĐC')!;
    sheet.getCell('G3').value =
      'PHÂN CÔNG giải quyết nguồn tin (Số/ngày,tháng, năm)';
    sheet.getCell('A3').value = { richText: [{ text: 'S' }, { text: 'tt ' }] };
    expect(checkHeader(sheet, sheetLayoutNamed('Vụ việc TĐC')!)).toEqual([]);
  });
});

describe('the text of a cell', () => {
  it('shows a formula Excel could not compute (#REF!, an invalid date) as nothing, and a computed one by its result', () => {
    expect(
      cellText({
        formula: 'DATE(#REF!)',
        result: new Date(Number.NaN),
      } as ExcelJS.CellValue),
    ).toBe('');
    expect(
      cellText({
        formula: 'DATE(2028,3,8)',
        result: new Date('2028-03-08T00:00:00.000Z'),
      } as ExcelJS.CellValue),
    ).toBe('2028-03-08');
  });

  it('shows a link by its text, a boolean as written, an error cell as nothing', () => {
    expect(
      cellText({ text: 'Tổ 1', hyperlink: 'https://example.invalid' }),
    ).toBe('Tổ 1');
    expect(cellText(true)).toBe('true');
    expect(cellText({ error: '#N/A' } as ExcelJS.CellValue)).toBe('');
  });

  it('does not count a row holding only its row number and a formula with no result as a data row', async () => {
    const workbook = await load(await buildImportTemplate());
    const sheet = workbook.getWorksheet('Vụ án TĐC')!;
    sheet.getCell('A5').value = 1;
    sheet.getCell(
      `${letterUnder(sheet, 'Ngày/tháng/năm hết thời hiệu truy cứu TNHS')}5`,
    ).value = {
      formula: 'DATE(#REF!)',
      result: new Date(Number.NaN),
    } as ExcelJS.CellValue;
    expect(readDataRows(sheet, sheetLayoutNamed('Vụ án TĐC')!)).toEqual([]);
  });
});

// ── Gate: the template and the reader read one declaration ────────────────────────────────────────────────────────

describe('gate: the template and the reader use the one declaration', () => {
  const NEW_HEADER = 'Ghi chú của tổ';

  it('seeded fault: renaming a column in the declaration changes the template and the reader together', async () => {
    const changed = renamed(
      STAY_IMPORT_SHEETS,
      'Vụ việc TĐC',
      'note',
      NEW_HEADER,
    );
    const changedSheet = changed.find((s) => s.name === 'Vụ việc TĐC')!;
    const original = sheetLayoutNamed('Vụ việc TĐC')!;

    const fromChanged = (
      await load(await buildImportTemplate(changed))
    ).getWorksheet('Vụ việc TĐC')!;
    const fromOriginal = (await load(await buildImportTemplate())).getWorksheet(
      'Vụ việc TĐC',
    )!;

    // The template follows the declaration (a template with its own column list would still write "Ghi chú").
    expect(textOf(fromChanged.getCell('R3').value)).toBe(NEW_HEADER);
    // The reader follows the declaration (a reader with its own column list would refuse the first, accept the second).
    expect(checkHeader(fromChanged, changedSheet)).toEqual([]);
    expect(checkHeader(fromOriginal, changedSheet)).toEqual([
      { address: 'R3', expected: NEW_HEADER, found: 'Ghi chú' },
    ]);
    expect(checkHeader(fromChanged, original)).toEqual([
      { address: 'R3', expected: 'Ghi chú', found: NEW_HEADER },
    ]);
  });

  it('seeded fault: swapping two columns in the declaration moves them in the template and in the reader', async () => {
    const changed = structuredClone(STAY_IMPORT_SHEETS) as SheetLayout[];
    const sheet = changed.find((s) => s.name === 'Vụ việc TĐC')!;
    const last = sheet.blocks.length - 1;
    [sheet.blocks[last - 1], sheet.blocks[last]] = [
      sheet.blocks[last],
      sheet.blocks[last - 1],
    ];
    const workbook = await load(await buildImportTemplate(changed));
    const ws = workbook.getWorksheet('Vụ việc TĐC')!;
    expect(textOf(ws.getCell('Q3').value)).toBe('Ghi chú');
    expect(textOf(ws.getCell('R3').value)).toBe('Cán bộ Quản lý hồ sơ');
    ws.getCell('Q5').value = 'ghi chú';
    ws.getCell('R5').value = 'Cán bộ B';
    expect(checkHeader(ws, sheet)).toEqual([]);
    expect(readDataRows(ws, sheet)[0].cells).toMatchObject({
      note: 'ghi chú',
      custodyOfficer: 'Cán bộ B',
    });
  });

  it.each([
    'template.ts',
    'stay-import.preview.ts',
    'stay-import.file.ts',
    'stay-import.row.ts',
    'stay-import.duplicates.ts',
  ])(
    'the source of %s holds no sheet name or header text of its own: every one comes from the declaration',
    (file) => {
      const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
      for (const name of SHEET_NAMES) {
        expect(source).not.toContain(name);
        for (const [, text] of ORACLE[name].cells)
          expect(source).not.toContain(text.trim().split('\n')[0].trim());
      }
    },
  );
});

// ── Local cross-check against the owner's file ────────────────────────────────────────────────────────────────────

/**
 * A second check against the owner's workbook itself, run where that file is present (on the developer machine; the
 * folder is git-ignored, so CI has only the literals above). Skipped with this reason when the file is absent.
 */
const withOwnerWorkbook = fs.existsSync(OWNER_WORKBOOK)
  ? describe
  : describe.skip;

withOwnerWorkbook(
  'local cross-check against the owner workbook (skipped where the git-ignored file is absent)',
  () => {
    let owner: ExcelJS.Workbook;
    let template: ExcelJS.Workbook;

    beforeAll(async () => {
      owner = new ExcelJS.Workbook();
      await owner.xlsx.readFile(OWNER_WORKBOOK);
      template = await load(await buildImportTemplate());
    });

    it.each(['Vụ việc TĐC', 'Vụ án TĐC'])(
      '%s: the generated header cells and merged ranges equal the owner file, cell by cell',
      (name) => {
        const mine = template.getWorksheet(name)!;
        const theirs = owner.getWorksheet(name)!;
        expect(headerCells(mine)).toEqual(headerCells(theirs));
        expect(headerMerges(mine)).toEqual(headerMerges(theirs));
        expect(headerCells(theirs)).toEqual(sorted(ORACLE[name].cells));
      },
    );

    it('the "Phân loại" list is the one of the owner file', () => {
      expect(
        owner.getWorksheet('Vụ việc TĐC')!.getCell('F5').dataValidation,
      ).toMatchObject({ type: 'list', formulae: [SEVERITY_LIST] });
    });

    it.each(['Vụ việc TĐC', 'Vụ án TĐC'])(
      '%s: the owner file passes the header check and its rows are read under the declared columns',
      (name) => {
        const sheet = owner.getWorksheet(name)!;
        const layout = sheetLayoutNamed(name)!;
        expect(checkHeader(sheet, layout)).toEqual([]);
        expect(readDataRows(sheet, layout)).toHaveLength(2);
      },
    );

    it('reads the "47 ↵ 11/01/2000" cell of AC-57 under the accused prosecution decision', () => {
      const rows = readDataRows(
        owner.getWorksheet('Vụ án TĐC')!,
        sheetLayoutNamed('Vụ án TĐC')!,
      );
      expect(rows[0].rowNumber).toBe(6);
      expect(rows[0].cells.accusedProsecutionDecision).toBe('47\n11/01/2000');
      expect(rows[0].cells.prosecutionDecisionNumber).toBe(47);
    });
  },
);
