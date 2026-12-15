import {
  CapDoToiPham,
  StayRecordKind,
  StayRegisterKind,
  type Prisma,
} from '@prisma/client';
import type { CellValue, Worksheet } from 'exceljs';

/**
 * THE one declaration of the three sheets of the stay register workbook (SPEC AC-56, G-01, G-11). The import template
 * (`template.ts`), the import reader (`checkHeader`, `readDataRows` below, used by the preview) and the "Theo mẫu sổ"
 * export all read it; none of them keeps a column list of its own (the gate in `sheet-layout.spec.ts`).
 *
 * The layout is the owner's workbook `docs/Requirements/Mẫu Module quản lý Tạm đình chỉ.xlsx`, as it is:
 *  - row 1 holds the title over the right-hand columns and an empty merged range on the left; row 2 an empty merged
 *    range over the custody columns;
 *  - rows 3 and 4 are the two header rows. A column alone spans both (merged vertically); a group writes its title in
 *    row 3 over its columns (merged horizontally) and each column's title in row 4; the "Đơn vị lưu giữ" column writes
 *    its title in row 4 only, with row 3 empty and nothing merged;
 *  - data starts on row 5.
 * Header texts are kept with the owner's blanks and line breaks; the reader compares them ignoring blanks and case.
 *
 * "Vụ án ĐC" has no sheet in the owner's workbook: G-11 builds it from "Vụ án TĐC" by writing "đình chỉ" for "tạm đình
 * chỉ" and dropping the column of the accused's suspension decision.
 */

// ── Rows ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export const TITLE_ROW = 1;
export const SECOND_BANNER_ROW = 2;
export const UPPER_HEADER_ROW = 3;
export const LOWER_HEADER_ROW = 4;
export const FIRST_DATA_ROW = 5;
/** Rows of the template prepared for input (the "Phân loại" list): as many as one import may hold (AC-64, NF-02). */
export const TEMPLATE_INPUT_ROWS = 5000;

// ── Columns ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** WIRE FORMAT: the preview names a cell by these keys and the export writes by them; rename them together. */
export type ColumnKey =
  | 'rowNumber'
  | 'crimeArticle'
  | 'crimeAbbreviation'
  | 'content'
  | 'occurredOn'
  | 'severity'
  | 'assignmentDecisionNumber'
  | 'assignmentDecisionDate'
  | 'prosecutionDecisionNumber'
  | 'prosecutionDecisionDate'
  | 'decisionNumber'
  | 'decisionDate'
  | 'accusedProsecutionDecision'
  | 'accusedStayDecision'
  | 'accusedName'
  | 'accusedBirthYear'
  | 'legalBasisClause'
  | 'legalBasisContent'
  | 'limitationEndsOn'
  | 'fileStatus'
  | 'resolutionResult'
  | 'custodyTeam'
  | 'custodyOfficer'
  | 'note';

/** The field a column fills: a field of the entry, or of the accused person the row is about (case sheets). */
export type FieldRef =
  | { on: 'ENTRY'; field: keyof Prisma.StayEntryUncheckedCreateInput }
  | { on: 'ACCUSED'; field: keyof Prisma.StayEntryAccusedUncheckedCreateInput };

/** Where the text of a cell is looked up to become the id the field holds. */
export type LookupKind =
  | 'CRIME_ARTICLE'
  | 'FILE_STATUS'
  | 'RESOLUTION_RESULT'
  | 'TEAM'
  | 'OFFICER';

/**
 * How a cell is read, and into what:
 *  - ROW_NUMBER: the "STT" column, not read (the export numbers the rows);
 *  - TEXT: free text, several lines allowed;
 *  - CODE: one line, text or a whole number (`parseDecisionNumberCell` of `cell-parsers.ts`);
 *  - DATE: a date (`parseDateCell`);
 *  - RECEIVED_AND_OCCURRED: the date of receipt and the day of the offence in one cell
 *    (`parseReceivedAndOccurredCell`), two fields;
 *  - NUMBER_AND_DATE: "number ↵ date" in one cell (`parseNumberAndDateCell`), two fields;
 *  - SEVERITY: one of {@link SEVERITY_ABBREVIATION};
 *  - YEAR: a year of birth, a whole number.
 */
export type ColumnValue =
  | { kind: 'ROW_NUMBER' }
  | {
      kind: 'TEXT' | 'CODE';
      target: FieldRef;
      lookup?: LookupKind;
    }
  | { kind: 'DATE' | 'SEVERITY' | 'YEAR'; target: FieldRef }
  | { kind: 'NUMBER_AND_DATE'; number: FieldRef; date: FieldRef }
  | {
      kind: 'RECEIVED_AND_OCCURRED';
      received: FieldRef;
      occurred: FieldRef;
    };

/** The fields a column fills: two for a cell of two values, none for the row number. */
export function fieldRefsOf(value: ColumnValue): FieldRef[] {
  switch (value.kind) {
    case 'ROW_NUMBER':
      return [];
    case 'NUMBER_AND_DATE':
      return [value.number, value.date];
    case 'RECEIVED_AND_OCCURRED':
      return [value.received, value.occurred];
    default:
      return [value.target];
  }
}

/** A header as the owner writes it: plain, or a bold lead followed by a note in regular type ("(Số/ngày, …)"). */
export type HeaderText = string | { lead: string; note: string };

export interface LayoutColumn {
  key: ColumnKey;
  /** Its own title: over both header rows (SINGLE), or in row 4 (in a GROUP, or LOWER). */
  header: HeaderText;
  /** Column width in Excel characters, the owner's. */
  width: number;
  value: ColumnValue;
  /**
   * The cell must be filled for the row to be imported (BR-27 as it holds for an Excel row, AC-59): the crime article,
   * the content, the decision date and the custody unit. The decision number may be missing (the row is flagged "Thiếu
   * QĐ"), and so may the officer; the kind of record is the sheet's. No "number ↵ date" cell is required.
   */
  required?: true;
  /** What Excel shows on a selected cell of the column, saying how to write it (255 characters at most). */
  inputHint?: { title: string; text: string };
}

export type HeaderBlock =
  | { kind: 'SINGLE'; column: LayoutColumn }
  | { kind: 'LOWER'; column: LayoutColumn }
  | { kind: 'GROUP'; header: HeaderText; columns: LayoutColumn[] };

/** A merged range of row 1 or 2, from one column to another; the title has text. */
export interface Banner {
  row: typeof TITLE_ROW | typeof SECOND_BANNER_ROW;
  from: ColumnKey;
  to: ColumnKey;
  text?: string;
}

export interface SheetLayout {
  name: string;
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  banners: Banner[];
  titleFontSize: number;
  /** Heights of rows 1 to 4, the owner's. */
  rowHeights: [number, number, number, number];
  blocks: HeaderBlock[];
}

// ── "Phân loại" ───────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * WIRE FORMAT: how the owner's workbook writes the four levels (its list on "Phân loại tội phạm", and SPEC AC-44).
 * The template offers them, in this order, as the list of that column.
 */
export const SEVERITY_ABBREVIATION: Record<CapDoToiPham, string> = {
  [CapDoToiPham.IT_NGHIEM_TRONG]: 'INT',
  [CapDoToiPham.NGHIEM_TRONG]: 'NT',
  [CapDoToiPham.RAT_NGHIEM_TRONG]: 'RNT',
  [CapDoToiPham.DAC_BIET_NGHIEM_TRONG]: 'ĐBNT',
};

// ── The declaration ───────────────────────────────────────────────────────────────────────────────────────────────

const entry = (
  field: keyof Prisma.StayEntryUncheckedCreateInput,
): FieldRef => ({ on: 'ENTRY', field });
const accused = (
  field: keyof Prisma.StayEntryAccusedUncheckedCreateInput,
): FieldRef => ({ on: 'ACCUSED', field });

const single = (column: LayoutColumn): HeaderBlock => ({
  kind: 'SINGLE',
  column,
});

const OCCURRED_ON = 'Ngày tiếp nhận nguồn tin/ Ngày xảy ra';
/** How the two dates of that column are read and written, the same on every sheet. */
const RECEIVED_AND_OCCURRED = {
  value: {
    kind: 'RECEIVED_AND_OCCURRED',
    received: { on: 'ENTRY', field: 'receivedOn' },
    occurred: { on: 'ENTRY', field: 'occurredOn' },
  },
  inputHint: {
    title: 'Cách ghi ngày',
    text: 'Một ngày dd/mm/yyyy là ngày xảy ra. Hai ngày: ngày tiếp nhận ở dòng trên, ngày xảy ra ở dòng dưới (Alt+Enter để xuống dòng). Chỉ có ngày tiếp nhận thì dòng dưới ghi "-".',
  },
} as const satisfies Pick<LayoutColumn, 'value' | 'inputHint'>;
const SEVERITY_HEADER = 'Phân loại tội phạm';
const LIMITATION_HEADER = 'Ngày/tháng/năm hết thời hiệu truy cứu TNHS';
const BASIS_CLAUSE = 'Điểm, Khoản, Điều luật';
const BASIS_CONTENT = 'Nội dung (xác minh, định giá, cung cấp tài liệu, …)';
const CUSTODY_TEAM = 'Đơn vị lưu giữ, bảo quản hồ sơ';
const SECOND_TITLE_LINE = 'CÒN THỜI HIỆU TRUY CỨU TRÁCH NHIỆM HÌNH SỰ';

/** The columns from "Tình trạng hồ sơ" to "Ghi chú", the same on every sheet but for widths and blanks. */
function custodyBlocks(
  widths: [number, number, number, number, number],
  noteHeader: string,
): HeaderBlock[] {
  return [
    single({
      key: 'fileStatus',
      header: 'Tình trạng hồ sơ',
      width: widths[0],
      value: {
        kind: 'TEXT',
        target: entry('fileStatusId'),
        lookup: 'FILE_STATUS',
      },
    }),
    single({
      key: 'resolutionResult',
      header: 'Kết quả giải quyết',
      width: widths[1],
      value: {
        kind: 'TEXT',
        target: entry('resolutionResultId'),
        lookup: 'RESOLUTION_RESULT',
      },
    }),
    {
      kind: 'LOWER',
      column: {
        key: 'custodyTeam',
        header: CUSTODY_TEAM,
        width: widths[2],
        value: {
          kind: 'TEXT',
          target: entry('assignedTeamId'),
          lookup: 'TEAM',
        },
        required: true,
      },
    },
    single({
      key: 'custodyOfficer',
      header: 'Cán bộ Quản lý hồ sơ',
      width: widths[3],
      value: {
        kind: 'TEXT',
        target: entry('custodyOfficerId'),
        lookup: 'OFFICER',
      },
    }),
    single({
      key: 'note',
      header: noteHeader,
      width: widths[4],
      value: { kind: 'TEXT', target: entry('note') },
    }),
  ];
}

const INCIDENT_SUSPENSION: SheetLayout = {
  name: 'Vụ việc TĐC',
  register: StayRegisterKind.SUSPENSION,
  recordKind: StayRecordKind.INCIDENT,
  banners: [
    { row: TITLE_ROW, from: 'rowNumber', to: 'content' },
    {
      row: TITLE_ROW,
      from: 'decisionDate',
      to: 'note',
      text: `DANH SÁCH VỤ VIỆC TẠM ĐÌNH CHỈ\n${SECOND_TITLE_LINE}`,
    },
    { row: SECOND_BANNER_ROW, from: 'custodyTeam', to: 'note' },
  ],
  titleFontSize: 12,
  rowHeights: [33, 39, 46.5, 66.75],
  blocks: [
    single({
      key: 'rowNumber',
      header: 'STT',
      width: 6.15,
      value: { kind: 'ROW_NUMBER' },
    }),
    single({
      key: 'crimeArticle',
      header: ' Tội danh\n(Theo điều luật giống bên đơn)',
      width: 6.15,
      value: {
        kind: 'CODE',
        target: entry('crimeId'),
        lookup: 'CRIME_ARTICLE',
      },
      required: true,
    }),
    single({
      key: 'crimeAbbreviation',
      header: ' Tội danh',
      width: 22.38,
      value: { kind: 'TEXT', target: entry('crimeAbbreviation') },
    }),
    single({
      key: 'content',
      header: 'Nội dung nguồn tin ',
      width: 25.15,
      value: { kind: 'TEXT', target: entry('content') },
      required: true,
    }),
    single({
      key: 'occurredOn',
      header: OCCURRED_ON,
      width: 11.61,
      ...RECEIVED_AND_OCCURRED,
    }),
    single({
      key: 'severity',
      header: SEVERITY_HEADER,
      width: 15,
      value: { kind: 'SEVERITY', target: entry('severity') },
    }),
    {
      kind: 'GROUP',
      header: {
        lead: ' Phân công\n giải quyết nguồn tin\n',
        note: '(Số/ngày,tháng, năm)',
      },
      columns: [
        {
          key: 'assignmentDecisionNumber',
          header: 'Số',
          width: 21.3,
          value: { kind: 'CODE', target: entry('assignmentDecisionNumber') },
        },
        {
          key: 'assignmentDecisionDate',
          header: 'Ngày',
          width: 15.15,
          value: { kind: 'DATE', target: entry('assignmentDecisionDate') },
        },
      ],
    },
    {
      kind: 'GROUP',
      header: {
        lead: ' Quyết định \nTạm đình chỉ\n',
        note: '(Số/ngày,tháng, năm)',
      },
      columns: [
        {
          key: 'decisionNumber',
          header: 'Số',
          width: 13.38,
          value: { kind: 'CODE', target: entry('decisionNumber') },
        },
        {
          key: 'decisionDate',
          header: 'Ngày',
          width: 14.69,
          value: { kind: 'DATE', target: entry('decisionDate') },
          required: true,
        },
      ],
    },
    {
      kind: 'GROUP',
      header: 'Căn cứ\n Tạm đình chỉ',
      columns: [
        {
          key: 'legalBasisClause',
          header: BASIS_CLAUSE,
          width: 14.69,
          value: { kind: 'TEXT', target: entry('legalBasisClause') },
        },
        {
          key: 'legalBasisContent',
          header: BASIS_CONTENT,
          width: 19.3,
          value: { kind: 'TEXT', target: entry('legalBasisContent') },
        },
      ],
    },
    single({
      key: 'limitationEndsOn',
      header: LIMITATION_HEADER,
      width: 14.84,
      value: { kind: 'DATE', target: entry('limitationEndsOn') },
    }),
    ...custodyBlocks([14.84, 14.84, 11.15, 13.38, 10.15], 'Ghi chú'),
  ],
};

const CASE_SUSPENSION: SheetLayout = {
  name: 'Vụ án TĐC',
  register: StayRegisterKind.SUSPENSION,
  recordKind: StayRecordKind.CASE,
  banners: [
    { row: TITLE_ROW, from: 'rowNumber', to: 'content' },
    {
      row: TITLE_ROW,
      from: 'prosecutionDecisionDate',
      to: 'note',
      text: `DANH SÁCH CÁC VỤ ÁN TẠM ĐÌNH CHỈ \n${SECOND_TITLE_LINE}`,
    },
    { row: SECOND_BANNER_ROW, from: 'custodyTeam', to: 'custodyOfficer' },
  ],
  titleFontSize: 14,
  rowHeights: [36, 18.75, 38.25, 83.25],
  blocks: [
    single({
      key: 'rowNumber',
      header: 'Stt',
      width: 8.15,
      value: { kind: 'ROW_NUMBER' },
    }),
    single({
      key: 'crimeArticle',
      header: ' Tội danh',
      width: 5.54,
      value: {
        kind: 'CODE',
        target: entry('crimeId'),
        lookup: 'CRIME_ARTICLE',
      },
      required: true,
    }),
    single({
      key: 'content',
      header: 'Tóm tắt nội dung vụ án',
      width: 26.84,
      value: { kind: 'TEXT', target: entry('content') },
      required: true,
    }),
    single({
      key: 'occurredOn',
      header: OCCURRED_ON,
      width: 22.84,
      ...RECEIVED_AND_OCCURRED,
    }),
    single({
      key: 'severity',
      header: SEVERITY_HEADER,
      width: 21.3,
      value: { kind: 'SEVERITY', target: entry('severity') },
    }),
    {
      kind: 'GROUP',
      header: 'Quyết định KTVAHS \n',
      columns: [
        {
          key: 'prosecutionDecisionNumber',
          header: '(Số)',
          width: 16.3,
          value: { kind: 'CODE', target: entry('prosecutionDecisionNumber') },
        },
        {
          key: 'prosecutionDecisionDate',
          header: 'ngày/tháng/năm',
          width: 16.38,
          value: { kind: 'DATE', target: entry('prosecutionDecisionDate') },
        },
      ],
    },
    {
      kind: 'GROUP',
      header: {
        lead: ' Quyết định \nTĐC vụ án\n',
        note: '(Số/ngày/tháng/năm)',
      },
      columns: [
        {
          key: 'decisionNumber',
          header: '(Số)',
          width: 13.69,
          value: { kind: 'CODE', target: entry('decisionNumber') },
        },
        {
          key: 'decisionDate',
          header: 'ngày/tháng/năm',
          width: 19,
          value: { kind: 'DATE', target: entry('decisionDate') },
          required: true,
        },
      ],
    },
    single({
      key: 'accusedProsecutionDecision',
      header: {
        lead: ' Quyết định \nKhởi tố bị can\n',
        note: '(Số/ngày/tháng/năm)',
      },
      width: 14.54,
      value: {
        kind: 'NUMBER_AND_DATE',
        number: accused('prosecutionDecisionNumber'),
        date: accused('prosecutionDecisionDate'),
      },
    }),
    single({
      key: 'accusedStayDecision',
      header: { lead: ' Quyết định TĐC bị can\n', note: '(Số/ngày/tháng/năm)' },
      width: 13.15,
      value: {
        kind: 'NUMBER_AND_DATE',
        number: accused('stayDecisionNumber'),
        date: accused('stayDecisionDate'),
      },
    }),
    single({
      key: 'accusedName',
      header: 'Họ tên bị can',
      width: 22.3,
      value: { kind: 'TEXT', target: accused('fullName') },
    }),
    single({
      key: 'accusedBirthYear',
      header: 'Năm sinh',
      width: 8.15,
      value: { kind: 'YEAR', target: accused('birthYear') },
    }),
    {
      kind: 'GROUP',
      header: 'Căn cứ tạm đình chỉ vụ án, bị can',
      columns: [
        {
          key: 'legalBasisClause',
          header: BASIS_CLAUSE,
          width: 11.84,
          value: { kind: 'TEXT', target: entry('legalBasisClause') },
        },
        {
          key: 'legalBasisContent',
          header: BASIS_CONTENT,
          width: 12.84,
          value: { kind: 'TEXT', target: entry('legalBasisContent') },
        },
      ],
    },
    single({
      key: 'limitationEndsOn',
      header: LIMITATION_HEADER,
      width: 16.15,
      value: { kind: 'DATE', target: entry('limitationEndsOn') },
    }),
    ...custodyBlocks([16.15, 16.15, 8.15, 13.69, 9.69], 'Ghi chú '),
  ],
};

/**
 * The sheet without the second line of its title, "còn thời hiệu truy cứu trách nhiệm hình sự": for a file that holds
 * a row the line would be false of. The reader never looks at the title (`checkHeader` reads rows 3 and 4).
 */
export function withoutLimitationClaim(sheet: SheetLayout): SheetLayout {
  return {
    ...sheet,
    banners: sheet.banners.map((banner) =>
      banner.text === undefined
        ? banner
        : { ...banner, text: banner.text.split('\n')[0].trimEnd() },
    ),
  };
}

/** G-11: "tạm đình chỉ" (and its abbreviation) becomes "đình chỉ". */
function discontinuationText(text: string): string {
  return text
    .replace(/TẠM ĐÌNH CHỈ/g, 'ĐÌNH CHỈ')
    .replace(/tạm đình chỉ/gi, 'đình chỉ')
    .replace(/TĐC/g, 'đình chỉ');
}

function discontinuationHeader(header: HeaderText): HeaderText {
  return typeof header === 'string'
    ? discontinuationText(header)
    : { lead: discontinuationText(header.lead), note: header.note };
}

/** G-11: the "Vụ án TĐC" sheet, reworded, without the column of the accused's suspension decision. */
function discontinuationOf(sheet: SheetLayout): SheetLayout {
  const reworded = (column: LayoutColumn): LayoutColumn => ({
    ...column,
    header: discontinuationHeader(column.header),
  });
  return {
    ...sheet,
    name: 'Vụ án ĐC',
    register: StayRegisterKind.DISCONTINUATION,
    banners: sheet.banners.map((banner) =>
      banner.text === undefined
        ? banner
        : { ...banner, text: discontinuationText(banner.text) },
    ),
    blocks: sheet.blocks
      .filter(
        (block) =>
          block.kind === 'GROUP' || block.column.key !== 'accusedStayDecision',
      )
      .map((block) =>
        block.kind === 'GROUP'
          ? {
              ...block,
              header: discontinuationHeader(block.header),
              columns: block.columns.map(reworded),
            }
          : { ...block, column: reworded(block.column) },
      ),
  };
}

/** The three sheets, in the order of the workbook. */
export const STAY_IMPORT_SHEETS: readonly SheetLayout[] = [
  INCIDENT_SUSPENSION,
  CASE_SUSPENSION,
  discontinuationOf(CASE_SUSPENSION),
];

// ── Reading the declaration ───────────────────────────────────────────────────────────────────────────────────────

export interface PlacedColumn extends LayoutColumn {
  /** 1-based column number. */
  index: number;
  letter: string;
}

export function columnLetter(index: number): string {
  let letter = '';
  for (let n = index; n > 0; n = Math.floor((n - 1) / 26))
    letter = String.fromCharCode(65 + ((n - 1) % 26)) + letter;
  return letter;
}

/** The columns of a sheet, left to right, with where each sits. */
export function columnsOf(sheet: SheetLayout): PlacedColumn[] {
  const columns = sheet.blocks.flatMap((block) =>
    block.kind === 'GROUP' ? block.columns : [block.column],
  );
  return columns.map((column, i) => ({
    ...column,
    index: i + 1,
    letter: columnLetter(i + 1),
  }));
}

export function plainText(header: HeaderText): string {
  return typeof header === 'string' ? header : header.lead + header.note;
}

/** One cell of rows 1 to 4 that holds text; `merge` is the range it heads, if any. */
export interface LayoutCell {
  row: number;
  column: number;
  address: string;
  text: HeaderText;
  /** A header (rows 3–4) rather than a banner. */
  isHeader: boolean;
  merge?: string;
}

function columnIndex(sheet: PlacedColumn[], key: ColumnKey): number {
  const found = sheet.find((column) => column.key === key);
  if (found === undefined) throw new RangeError(`no column "${key}"`);
  return found.index;
}

/**
 * The cells of rows 1 to 4, left to right and top to bottom within a column, each with the range it heads. Empty
 * merged ranges (the banners without text) are cells with empty text. The template writes exactly these; the reader
 * checks the header ones.
 */
export function layoutCellsOf(sheet: SheetLayout): LayoutCell[] {
  const placed = columnsOf(sheet);
  const cells: LayoutCell[] = [];
  const add = (
    row: number,
    from: number,
    text: HeaderText,
    isHeader: boolean,
    to?: { row: number; column: number },
  ) => {
    const address = `${columnLetter(from)}${row}`;
    cells.push({
      row,
      column: from,
      address,
      text,
      isHeader,
      merge:
        to === undefined
          ? undefined
          : `${address}:${columnLetter(to.column)}${to.row}`,
    });
  };
  for (const banner of sheet.banners) {
    const from = columnIndex(placed, banner.from);
    const to = columnIndex(placed, banner.to);
    add(banner.row, from, banner.text ?? '', false, {
      row: banner.row,
      column: to,
    });
  }
  let index = 1;
  for (const block of sheet.blocks) {
    if (block.kind === 'SINGLE') {
      add(UPPER_HEADER_ROW, index, block.column.header, true, {
        row: LOWER_HEADER_ROW,
        column: index,
      });
      index += 1;
    } else if (block.kind === 'LOWER') {
      add(LOWER_HEADER_ROW, index, block.column.header, true);
      index += 1;
    } else {
      const last = index + block.columns.length - 1;
      add(UPPER_HEADER_ROW, index, block.header, true, {
        row: UPPER_HEADER_ROW,
        column: last,
      });
      for (const column of block.columns) {
        add(LOWER_HEADER_ROW, index, column.header, true);
        index += 1;
      }
    }
  }
  return cells.sort((a, b) => a.column - b.column || a.row - b.row);
}

// ── Reading a workbook ────────────────────────────────────────────────────────────────────────────────────────────

/** Header and sheet names compare by letters only: accents in one form, blanks and line breaks as one space, any case. */
function comparable(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('vi');
}

/**
 * The text a cell shows: rich text joined, a number or a date written out, a formula by its last result, nothing as "".
 * A formula Excel could not compute has no date: the owner's "Vụ án TĐC" sheet refers to a deleted column (#REF!), and
 * the Excel library hands its empty result over as an invalid date.
 */
export function cellText(value: CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value);
  if (value instanceof Date)
    return Number.isNaN(value.getTime())
      ? ''
      : value.toISOString().slice(0, 10);
  if ('richText' in value)
    return value.richText.map((run) => run.text).join('');
  if ('text' in value && typeof value.text === 'string') return value.text;
  if ('result' in value && value.result !== undefined)
    return cellText(value.result as CellValue);
  return '';
}

/** The declared sheet of that name (compared by letters only), if it is one of the three. */
export function sheetLayoutNamed(
  name: string,
  layouts: readonly SheetLayout[] = STAY_IMPORT_SHEETS,
): SheetLayout | undefined {
  const wanted = comparable(name);
  return layouts.find((sheet) => comparable(sheet.name) === wanted);
}

export interface HeaderMismatch {
  /** The cell, as Excel names it ("R3"). */
  address: string;
  expected: string;
  found: string;
}

/** The header cells (rows 3 and 4) of a worksheet that do not say what the declaration says, left to right. */
export function checkHeader(
  worksheet: Worksheet,
  sheet: SheetLayout,
): HeaderMismatch[] {
  return layoutCellsOf(sheet)
    .filter((cell) => cell.isHeader)
    .flatMap((cell) => {
      const expected = plainText(cell.text);
      const found = cellText(worksheet.getCell(cell.address).value);
      return comparable(found) === comparable(expected)
        ? []
        : [{ address: cell.address, expected, found }];
    });
}

export interface DataRow {
  /** The row number in the sheet, as Excel shows it. */
  rowNumber: number;
  /** The raw value of each column the sheet declares (null when empty), for the cell readers of `cell-parsers.ts`. */
  cells: Partial<Record<ColumnKey, CellValue>>;
}

/**
 * The data rows of a worksheet (from row 5), each cell under the key of its declared column. A row with nothing but
 * its row number or its limitation date is not a data row (a sheet numbered in advance, or with the limitation formula
 * copied down: the register never takes that date from the file, AC-58), nor is an empty one.
 */
export function readDataRows(
  worksheet: Worksheet,
  sheet: SheetLayout,
): DataRow[] {
  const columns = columnsOf(sheet);
  const counted = new Set(
    columns
      .filter(
        ({ value }) =>
          value.kind !== 'ROW_NUMBER' &&
          !(value.kind === 'DATE' && value.target.field === 'limitationEndsOn'),
      )
      .map((column) => column.key),
  );
  const rows: DataRow[] = [];
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber < FIRST_DATA_ROW) return;
    const cells: Partial<Record<ColumnKey, CellValue>> = {};
    let filled = false;
    for (const column of columns) {
      const value = row.getCell(column.index).value ?? null;
      cells[column.key] = value;
      if (counted.has(column.key) && cellText(value).trim() !== '')
        filled = true;
    }
    if (filled) rows.push({ rowNumber, cells });
  });
  return rows;
}
