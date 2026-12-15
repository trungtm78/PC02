import { HttpException } from '@nestjs/common';
import type { StayRecordKind, StayRegisterKind } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import {
  assertMagicBytes,
  assertNoZipBomb,
  assertWorkbookLimits,
  HostileXlsxError,
  withParserTimeout,
} from '../../xlsx-imports/hostile-xlsx-guard';
import { RECEIVED_MAX_LENGTH, cutText } from './cell-parsers';
import {
  STAY_IMPORT_SHEETS,
  checkHeader,
  readDataRows,
  sheetLayoutNamed,
  type DataRow,
  type SheetLayout,
} from './sheet-layout';
import {
  STAY_IMPORT_ERROR,
  STAY_IMPORT_ERROR_STATUS,
  STAY_IMPORT_MAX_BYTES,
  STAY_IMPORT_MAX_ROWS,
  type StayImportErrorCode,
} from './stay-import.codes';

/**
 * The checks of an uploaded workbook as a whole (SPEC AC-64): the file is an .xlsx of at most 5 MB, a zip that is a
 * workbook, with no macro and no link outside itself, readable in time and within the general caps; the sheet is one of
 * the template with the template's header, and holds 1 to 5,000 data rows. A file that fails is refused with a code and
 * nothing is stored. Also here: what makes text taken from a file safe to store and to show.
 */

// ── Refusing a file ─────────────────────────────────────────────────────────────────────────────────────────────────

/** A file the import does not take: a code the dialog translates, and what it concerns. */
export class StayImportError extends HttpException {
  constructor(
    readonly code: StayImportErrorCode,
    ...details: Record<string, unknown>[]
  ) {
    super({ code, details }, STAY_IMPORT_ERROR_STATUS[code]);
    this.message = code;
  }
}

/** The one place a file is refused. */
export function refuse(
  code: StayImportErrorCode,
  ...details: Record<string, unknown>[]
): never {
  throw new StayImportError(code, ...details);
}

// ── Text taken from a file ──────────────────────────────────────────────────────────────────────────────────────────

/** NUL: PostgreSQL refuses it in text and JSON. */
const NUL = String.fromCharCode(0);
/** A surrogate without its other half: no UTF-8 can hold it. */
const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * Text a file gave, without the characters that cannot be stored. Excel writes them escaped (`_x0000_`, `_xD800_`) and
 * the Excel library hands them over decoded.
 */
export function safeText(text: string): string {
  return text.split(NUL).join('').replace(LONE_SURROGATE, '');
}

/** What a cell holds, as a finding shows it: on one line (breaks as " ↵ "), cut to 100 characters. */
export function shownText(text: string): string {
  const shown = text
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/[^\S\r\n]+/g, ' ').trim())
    .filter((line) => line !== '')
    .join(' ↵ ');
  return cutText(shown, RECEIVED_MAX_LENGTH);
}

/** A cell value with every text in it made safe: a string, the runs of rich text, a text result, the text of a link. */
export function safeCellValue(raw: ExcelJS.CellValue): ExcelJS.CellValue {
  if (typeof raw === 'string') return safeText(raw);
  if (raw === null || typeof raw !== 'object' || raw instanceof Date)
    return raw;
  if ('richText' in raw)
    return {
      ...raw,
      richText: raw.richText.map((run) => ({
        ...run,
        text: safeText(run.text),
      })),
    };
  if ('formula' in raw || 'sharedFormula' in raw) {
    const { result } = raw as { result?: unknown };
    return typeof result === 'string'
      ? ({ ...raw, result: safeText(result) } as ExcelJS.CellValue)
      : raw;
  }
  if ('text' in raw && typeof raw.text === 'string')
    return { ...raw, text: safeText(raw.text) } as ExcelJS.CellValue;
  return raw;
}

// ── The bytes ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** The workbook may unpack to this much: a 5 MB file of 5,000 rows unpacks to a few tens of MB. */
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
/** NF-02: the preview answers within 20 seconds; the reading of the file gets most of them. */
const PARSE_TIMEOUT_MS = 15_000;

/** Parts of a workbook that hold macros: VBA, and the macro sheets of Excel 4. */
const MACRO_PART = /(^|\/)vbaProject\.bin$|^xl\/macrosheets\//i;
/** Parts that reach outside the workbook: links to other workbooks, external data connections. */
const EXTERNAL_PART = /^xl\/externalLinks\/|^xl\/connections\.xml$/i;
/** A formula on another workbook: "[1]Sheet1!A1", "'C:\x\[Book.xlsx]Sheet1'!A1". */
const EXTERNAL_FORMULA = /\[[^\]]+\][^[\]!]*!/;

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
/** The fixed part of the end record; a comment of up to 65,535 bytes may follow it. */
const END_RECORD_LENGTH = 22;
const CENTRAL_ENTRY_LENGTH = 46;

/** Where the end-of-directory record starts: searched back from the last place a whole record fits, as zip readers do. */
function endOfDirectory(buffer: Buffer): number {
  const last = buffer.length - END_RECORD_LENGTH;
  const first = Math.max(0, buffer.length - END_RECORD_LENGTH - 0xffff);
  for (let i = last; i >= first; i--)
    if (buffer.readUInt32LE(i) === END_OF_DIRECTORY) return i;
  return -1;
}

/**
 * The names of the members of a zip, read from its central directory (nothing is unpacked). Bytes that are no zip, or a
 * directory that points outside them, list nothing: every read stays within the bytes.
 */
export function zipMemberNames(buffer: Buffer): string[] {
  const eocd = endOfDirectory(buffer);
  if (eocd < 0) return [];
  const size = buffer.readUInt32LE(eocd + 12);
  const start = buffer.readUInt32LE(eocd + 16);
  if (start + size > eocd) return [];
  const names: string[] = [];
  const end = start + size;
  let pos = start;
  while (
    pos + CENTRAL_ENTRY_LENGTH <= end &&
    buffer.readUInt32LE(pos) === DIRECTORY_ENTRY
  ) {
    const nameLength = buffer.readUInt16LE(pos + 28);
    const extraLength = buffer.readUInt16LE(pos + 30);
    const commentLength = buffer.readUInt16LE(pos + 32);
    const nameEnd = pos + CENTRAL_ENTRY_LENGTH + nameLength;
    if (nameEnd > end) break;
    names.push(buffer.toString('utf8', pos + CENTRAL_ENTRY_LENGTH, nameEnd));
    pos = nameEnd + extraLength + commentLength;
  }
  return names;
}

/**
 * The workbook of an upload, or the refusal (AC-64). Every check that can run on the bytes runs before the Excel library
 * touches them.
 */
export async function openImportWorkbook(
  buffer: Buffer,
  fileName: string,
): Promise<ExcelJS.Workbook> {
  if (!/\.xlsx$/i.test(fileName.trim()))
    refuse(STAY_IMPORT_ERROR.FILE_NOT_XLSX);
  if (buffer.length > STAY_IMPORT_MAX_BYTES)
    refuse(STAY_IMPORT_ERROR.FILE_TOO_LARGE, {
      maxBytes: STAY_IMPORT_MAX_BYTES,
    });
  try {
    await assertMagicBytes(buffer);
    assertNoZipBomb(buffer, MAX_UNCOMPRESSED_BYTES);
  } catch (error) {
    if (!(error instanceof HostileXlsxError)) throw error;
    refuse(
      error.code === 'INVALID_MIME'
        ? STAY_IMPORT_ERROR.FILE_NOT_XLSX
        : STAY_IMPORT_ERROR.FILE_UNREADABLE,
    );
  }
  const members = zipMemberNames(buffer);
  if (!members.includes('xl/workbook.xml'))
    refuse(STAY_IMPORT_ERROR.FILE_NOT_XLSX);
  if (members.some((name) => MACRO_PART.test(name)))
    refuse(STAY_IMPORT_ERROR.FILE_HAS_MACRO);
  if (members.some((name) => EXTERNAL_PART.test(name)))
    refuse(STAY_IMPORT_ERROR.FILE_HAS_EXTERNAL_LINK);

  const workbook = new ExcelJS.Workbook();
  try {
    await withParserTimeout(
      async () => workbook.xlsx.load(buffer as never),
      PARSE_TIMEOUT_MS,
    );
    assertWorkbookLimits(workbook);
  } catch (error) {
    // A sheet beyond the general row cap is a file of too many rows, said as such.
    if (error instanceof HostileXlsxError && error.code === 'TOO_MANY_ROWS')
      refuse(STAY_IMPORT_ERROR.TOO_MANY_ROWS, {
        maxRows: STAY_IMPORT_MAX_ROWS,
      });
    refuse(STAY_IMPORT_ERROR.FILE_UNREADABLE);
  }
  return workbook;
}

// ── The sheet ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A sheet of the template the file has, and whether the person may import it. */
export interface ImportableSheet {
  name: string;
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  permitted: boolean;
}

export interface ChosenSheet {
  worksheet: ExcelJS.Worksheet;
  layout: SheetLayout;
  sheets: ImportableSheet[];
}

/**
 * The sheet to read: the one chosen (by its name, blanks, accents and case aside), else the first sheet of the template
 * the person may import that holds a row (the template carries all three sheets, most of them left empty), else the
 * first the person may import. Refused when the file has no such sheet, or it is of a register the person does not
 * import. An import opened for one register (`register`) sees the sheets of that register only, and refuses a sheet of
 * the other one.
 */
export function chooseSheet(
  workbook: ExcelJS.Workbook,
  chosen: string | null | undefined,
  importable: readonly StayRegisterKind[],
  register?: StayRegisterKind,
): ChosenSheet {
  const ofRegister = (layout: SheetLayout) =>
    register === undefined || layout.register === register;
  const asked = chosen?.trim() ? sheetLayoutNamed(chosen) : undefined;
  if (asked !== undefined && !ofRegister(asked))
    refuse(STAY_IMPORT_ERROR.SHEET_OF_OTHER_REGISTER, {
      register,
      expected: STAY_IMPORT_SHEETS.filter(ofRegister).map(
        (sheet) => sheet.name,
      ),
    });
  const found = workbook.worksheets.flatMap((worksheet) => {
    const layout = sheetLayoutNamed(worksheet.name);
    return layout === undefined || !ofRegister(layout)
      ? []
      : [{ worksheet, layout }];
  });
  const sheets = found.map(({ layout }) => ({
    name: layout.name,
    register: layout.register,
    recordKind: layout.recordKind,
    permitted: importable.includes(layout.register),
  }));
  const permitted = found.filter(({ layout }) =>
    importable.includes(layout.register),
  );
  const wanted =
    chosen === null || chosen === undefined || chosen.trim() === ''
      ? (permitted.find(
          ({ worksheet, layout }) => readDataRows(worksheet, layout).length > 0,
        ) ??
        permitted[0] ??
        found[0])
      : found.find(({ layout }) => layout === asked);
  if (wanted === undefined)
    refuse(STAY_IMPORT_ERROR.SHEET_NOT_FOUND, {
      expected: STAY_IMPORT_SHEETS.filter(ofRegister).map(
        (sheet) => sheet.name,
      ),
    });
  if (!importable.includes(wanted.layout.register))
    refuse(STAY_IMPORT_ERROR.SHEET_NOT_PERMITTED, {
      register: wanted.layout.register,
    });
  return { ...wanted, sheets };
}

/** True when a cell holds a formula on another workbook. */
function linksOutside(value: ExcelJS.CellValue): boolean {
  if (value === null || typeof value !== 'object') return false;
  const formula =
    'formula' in value
      ? value.formula
      : 'sharedFormula' in value
        ? value.sharedFormula
        : undefined;
  return typeof formula === 'string' && EXTERNAL_FORMULA.test(formula);
}

/** The data rows of the sheet, or the refusal: a header that is not the template's, no row, too many, a link outside. */
export function dataRowsOf(chosen: ChosenSheet): DataRow[] {
  const mismatches = checkHeader(chosen.worksheet, chosen.layout);
  if (mismatches.length > 0)
    refuse(
      STAY_IMPORT_ERROR.HEADER_MISMATCH,
      ...mismatches.map((m) => ({
        address: m.address,
        expected: m.expected,
        found: shownText(safeText(m.found.slice(0, 2 * RECEIVED_MAX_LENGTH))),
      })),
    );
  const rows = readDataRows(chosen.worksheet, chosen.layout);
  if (rows.length === 0) refuse(STAY_IMPORT_ERROR.NO_ROWS);
  if (rows.length > STAY_IMPORT_MAX_ROWS)
    refuse(STAY_IMPORT_ERROR.TOO_MANY_ROWS, {
      maxRows: STAY_IMPORT_MAX_ROWS,
      rows: rows.length,
    });
  if (rows.some((row) => Object.values(row.cells).some(linksOutside)))
    refuse(STAY_IMPORT_ERROR.FILE_HAS_EXTERNAL_LINK);
  return rows;
}
