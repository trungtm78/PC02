import { HttpException, Injectable } from '@nestjs/common';
import {
  CapDoToiPham,
  Prisma,
  type StayLimitationMode,
  type StayRecordKind,
  type StayRegisterKind,
} from '@prisma/client';
import * as ExcelJS from 'exceljs';
import type { DataScope } from '../../auth/services/unit-scope.service';
import { CAP_DO_TOI_PHAM_LABEL } from '../../common/constants/status-labels.constants';
import { boDauTiengViet } from '../../common/utils/chuan-hoa-ten.util';
import { PrismaService } from '../../prisma/prisma.service';
import {
  assertMagicBytes,
  assertNoZipBomb,
  assertWorkbookLimits,
  computeSha256,
  HostileXlsxError,
  withParserTimeout,
} from '../../xlsx-imports/hostile-xlsx-guard';
import { computeLimitation } from '../limitation';
import { STAY_DIRECTORY_TYPE } from '../stay-directory-types';
import { unitChoosable } from '../stay-entry-command.service';
import {
  assertDecisionDateNotFuture,
  assertOccurredNotFuture,
  assertSanity,
} from '../stay-entry.rules';
import { readStaySettings } from '../stay-settings';
import {
  parseDateCell,
  parseDecisionNumberCell,
  parseNumberAndDateCell,
  type CellFailure,
  type CellPart,
} from './cell-parsers';
import {
  SEVERITY_ABBREVIATION,
  STAY_IMPORT_SHEETS,
  cellText,
  checkHeader,
  columnsOf,
  plainText,
  readDataRows,
  sheetLayoutNamed,
  type ColumnKey,
  type ColumnValue,
  type DataRow,
  type FieldRef,
  type LookupKind,
  type PlacedColumn,
  type SheetLayout,
} from './sheet-layout';
import {
  STAY_IMPORT_ERROR,
  STAY_IMPORT_ERROR_STATUS,
  STAY_IMPORT_ISSUE,
  STAY_IMPORT_MAX_BYTES,
  STAY_IMPORT_MAX_ROWS,
  STAY_IMPORT_PREVIEW_TTL_MS,
  type StayImportErrorCode,
} from './stay-import.codes';

/**
 * The preview of an Excel import of the stay registers (SPEC L4 steps 1–2, AC-57 to AC-59, AC-64, BR-14, BR-27, BR-37).
 *
 * The file is checked as a whole first (an .xlsx of at most 5 MB, no macro, no link outside itself, a sheet of the
 * template with its header, at most 5,000 data rows); a file that fails is refused with a code and nothing is stored.
 * Then every row of the chosen sheet is read cell by cell from THE declaration of the sheets (`sheet-layout.ts`: which
 * column holds what, which is required, how it is read; this file keeps no column list of its own) and matched against
 * the catalogue of crimes, the teams, the accounts and the two directories of the register. Each finding names the
 * column and the cell. The result is stored as a row of `StayImportPreview` (BR-14): its id is the token the
 * confirmation sends, so it outlives a restart of the server (F14); it expires after 30 minutes and is claimed once.
 *
 * Decisions made here, on what the SPEC leaves open:
 *  - Matching is exact first (accents kept, case and blanks ignored), then without accents, and a name that still
 *    matches several is not a match: an officer's name of several accounts is the blocking finding of E-03; a team or a
 *    directory value of several is "unknown".
 *  - An officer is matched among ACTIVE accounts only: a locked account is no officer to give an entry to, so the name
 *    is kept as text like that of an officer who left (G-06).
 *  - A file condition or a resolution result (the two directories) that matches nothing is a warning and the cell is
 *    left empty: AC-59 does not list them among the blocking findings, and the owner's own workbook writes the list of
 *    choices there.
 *  - The accused's name is required as soon as any other cell of the accused is filled (a person has a name).
 *  - The limitation cell of the file is never used (AC-58). A formula Excel could not compute (#REF!, as on the owner's
 *    case sheet) or an error value is no value; any other cell that cannot be read is a warning, never blocking.
 *  - What the register would refuse at confirmation (BR-27: a decision date after today, a number over 50 characters,
 *    a birth year out of range, an offence after today, the other decision dates after today) is refused here, under the
 *    code of the rule, so that a file that previews clean does not fail at confirmation.
 *  - Free text is kept as written (ends trimmed): a note that starts with "-" or "=" is text of the register, and the
 *    export escapes what a spreadsheet would run.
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
function refuse(
  code: StayImportErrorCode,
  ...details: Record<string, unknown>[]
): never {
  throw new StayImportError(code, ...details);
}

/**
 * A rule of the register broken, as the row finding it becomes: the code and the field it names. The rules checked on a
 * row (`checkRules`) refuse only with an HTTP exception carrying a code of the register (`StayRuleError`); anything
 * else is not a finding of a row and is thrown on.
 */
function ruleRefusalOf(
  error: unknown,
): { code: string; field?: string } | undefined {
  if (!(error instanceof HttpException)) return undefined;
  const body = error.getResponse() as {
    code?: unknown;
    details?: { field?: string }[];
  };
  if (typeof body.code !== 'string' || !body.code.startsWith('STAY_'))
    return undefined;
  return { code: body.code, field: body.details?.[0]?.field };
}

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

/** The names of the members of a zip, read from its central directory (nothing is unpacked). */
export function zipMemberNames(buffer: Buffer): string[] {
  const names: string[] = [];
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) return names;
  const size = buffer.readUInt32LE(eocd + 12);
  let pos = buffer.readUInt32LE(eocd + 16);
  const end = Math.min(pos + size, buffer.length);
  while (pos + 46 <= end && buffer.readUInt32LE(pos) === 0x02014b50) {
    const nameLength = buffer.readUInt16LE(pos + 28);
    const extraLength = buffer.readUInt16LE(pos + 30);
    const commentLength = buffer.readUInt16LE(pos + 32);
    names.push(buffer.toString('utf8', pos + 46, pos + 46 + nameLength));
    pos += 46 + nameLength + extraLength + commentLength;
  }
  return names;
}

/**
 * The workbook of an upload, or the refusal (AC-64): the name ends in .xlsx, the bytes are at most 5 MB and are a zip
 * that is a workbook, with no macro and no external link, readable in time and within the general caps. Every check that
 * can run on the bytes runs before the Excel library touches them.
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
  } catch {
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

interface ChosenSheet {
  worksheet: ExcelJS.Worksheet;
  layout: SheetLayout;
  sheets: ImportableSheet[];
}

/**
 * The sheet to read: the one chosen (by its name, blanks, accents and case aside), else the first sheet of the template
 * the person may import that holds a row (the template carries all three sheets, most of them left empty), else the
 * first the person may import. Refused when the file has no such sheet, or it is of a register the person does not
 * import.
 */
export function chooseSheet(
  workbook: ExcelJS.Workbook,
  chosen: string | null | undefined,
  importable: readonly StayRegisterKind[],
): ChosenSheet {
  const found = workbook.worksheets.flatMap((worksheet) => {
    const layout = sheetLayoutNamed(worksheet.name);
    return layout === undefined ? [] : [{ worksheet, layout }];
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
      : found.find(({ layout }) => layout === sheetLayoutNamed(chosen));
  if (wanted === undefined)
    refuse(STAY_IMPORT_ERROR.SHEET_NOT_FOUND, {
      expected: STAY_IMPORT_SHEETS.map((sheet) => sheet.name),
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
function dataRowsOf(chosen: ChosenSheet): DataRow[] {
  const mismatches = checkHeader(chosen.worksheet, chosen.layout);
  if (mismatches.length > 0)
    refuse(
      STAY_IMPORT_ERROR.HEADER_MISMATCH,
      ...mismatches.map((m) => ({ ...m })),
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

// ── What a row becomes ──────────────────────────────────────────────────────────────────────────────────────────────

/** A value as the preview sends and stores it: a date as `YYYY-MM-DD`. */
export type PreviewValue = string | number | null;

/** A finding about one row: what (a code), where (the column and the cell), and what the screen needs to say it. */
export interface RowIssue {
  code: string;
  column: ColumnKey | null;
  /** The cell as Excel names it ("J7"). */
  cell: string | null;
  /** What the cell holds, on one line. */
  received?: string;
  /** Which part of a "number ↵ date" cell the finding is about. */
  part?: CellPart;
  /** The accounts an officer's name matches (E-03). */
  accounts?: { id: string; username: string; fullName: string }[];
  /** The team a unit outside the reach names. */
  teamName?: string;
  /** The limitation date of the file and the one computed (AC-58). */
  inFile?: string | null;
  computed?: string | null;
  /** The date a two-digit year was read as. */
  readAs?: string;
}

export interface PreviewRow {
  /** The row number in the sheet, as Excel shows it. */
  rowNumber: number;
  /** The cells of the entry, by field of the entry (only the fields the sheet's columns fill). */
  entry: Record<string, PreviewValue>;
  /** The accused the row is about (case sheets), or null when no cell of the accused is filled. */
  accused: Record<string, PreviewValue> | null;
  /** The register's own limitation (BR-08), and the date the file wrote, not used (AC-58). */
  limitation: {
    endsOn: string | null;
    mode: Extract<StayLimitationMode, 'BY_OCCURRENCE' | 'PROVISIONAL'> | null;
    inFile: string | null;
  };
  flags: { missingDecision: boolean; officerUnassigned: boolean };
  errors: RowIssue[];
  warnings: RowIssue[];
}

export interface PreviewColumn {
  key: ColumnKey;
  letter: string;
  header: string;
  required: boolean;
}

export interface StayImportPreviewResult {
  /** The token of the confirmation: the id of the stored preview. */
  previewId: string;
  expiresAt: string;
  fileName: string;
  sheet: string;
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  /** The sheets of the template the file has, in its order: what the choice of sheet offers. */
  sheets: ImportableSheet[];
  columns: PreviewColumn[];
  rows: PreviewRow[];
  totals: {
    rows: number;
    blockedRows: number;
    errors: number;
    warnings: number;
  };
  /** No row has a blocking finding. */
  canConfirm: boolean;
}

/** What is stored in `StayImportPreview.payload` for the confirmation. */
export interface StoredImportPreview {
  version: 1;
  fileName: string;
  fileHash: string;
  sheet: string;
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  rows: PreviewRow[];
}

// ── Reading a cell ──────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The reader of `cell-parsers.ts` of each kind of column that has one. TEXT, SEVERITY and YEAR are read below; a
 * ROW_NUMBER is not read.
 */
export const CELL_PARSER_OF_KIND = {
  CODE: parseDecisionNumberCell,
  DATE: parseDateCell,
  NUMBER_AND_DATE: parseNumberAndDateCell,
} as const satisfies Partial<Record<ColumnValue['kind'], unknown>>;

const iso = (date: Date): string => date.toISOString().slice(0, 10);

/** Accents, case and runs of blanks aside: how a name is compared when the exact form matches nothing. */
const loose = (text: string): string => boDauTiengViet(text);
/** Case and runs of blanks aside, accents kept. */
const exact = (text: string): string =>
  text.normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('vi');

/** The four levels, by their abbreviation and by their label, compared without accents or case. */
const SEVERITY_BY_TEXT = new Map<string, CapDoToiPham>(
  Object.values(CapDoToiPham).flatMap((level) => [
    [loose(SEVERITY_ABBREVIATION[level]), level],
    [loose(CAP_DO_TOI_PHAM_LABEL[level]), level],
  ]),
);

export function severityOf(text: string): CapDoToiPham | undefined {
  return SEVERITY_BY_TEXT.get(loose(text));
}

/** The article an article cell names: "173", "Điều 173", "Đ.173", "điều  173". */
export function articleOf(text: string): number | undefined {
  const found = /^(?:d(?:ieu)?\.?\s*)?(\d{1,4})$/.exec(loose(text));
  return found === null ? undefined : Number(found[1]);
}

/** A two-digit year at the end of a date: "26/7/99", "47 ↵ 1/2/03". */
const TWO_DIGIT_YEAR = /(^|[^\d])\d{1,2} ?([/.-]) ?\d{1,2} ?\2 ?\d{2}$/;

function writtenWithTwoDigitYear(raw: unknown): string | null {
  // Only what a person typed has digits of a year: a number or a date cell carries the whole date.
  if (raw === null || typeof raw === 'number' || raw instanceof Date)
    return null;
  const text = cellText(raw as ExcelJS.CellValue);
  const last = text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .pop();
  return last !== undefined && TWO_DIGIT_YEAR.test(last) ? text.trim() : null;
}

/** A formula Excel could not compute, or an error value: no value at all (the owner's #REF! limitation cells). */
function isBrokenValue(raw: unknown): boolean {
  if (raw === null || typeof raw !== 'object') return false;
  if ('error' in raw) return true;
  if (!('formula' in raw) && !('sharedFormula' in raw)) return false;
  const result = (raw as { result?: unknown }).result;
  return (
    result === undefined ||
    result === null ||
    (result instanceof Date && Number.isNaN(result.getTime())) ||
    (typeof result === 'object' && 'error' in result)
  );
}

/** The limitation date a file writes: a date, nothing, or a cell that could not be read (said, never blocking). */
export function limitationInFile(
  raw: unknown,
  today: Date,
): { date: Date | null; unreadable?: string } {
  if (isBrokenValue(raw)) return { date: null };
  const read = parseDateCell(raw, today);
  return read.ok
    ? { date: read.date }
    : { date: null, unreadable: read.received };
}

// ── The references a row is matched against ─────────────────────────────────────────────────────────────────────────

interface Named {
  id: string;
  name: string;
}

/** Names to ids: the exact form first, then without accents; a key two names share matches neither. */
class NameIndex<T extends Named> {
  private readonly byExact = new Map<string, T[]>();
  private readonly byLoose = new Map<string, T[]>();

  constructor(items: readonly T[], aliases: (item: T) => string[] = () => []) {
    for (const item of items)
      for (const name of [item.name, ...aliases(item)]) {
        this.add(this.byExact, exact(name), item);
        this.add(this.byLoose, loose(name), item);
      }
  }

  private add(map: Map<string, T[]>, key: string, item: T): void {
    const list = map.get(key) ?? [];
    if (!list.includes(item)) list.push(item);
    map.set(key, list);
  }

  /** Every item the text names, by the first form that names any. */
  find(text: string): T[] {
    return this.byExact.get(exact(text)) ?? this.byLoose.get(loose(text)) ?? [];
  }
}

interface Account extends Named {
  username: string;
}

interface References {
  crimeByCode: Map<string, string>;
  crimesByArticle: Map<number, string[]>;
  teams: NameIndex<Named>;
  officers: NameIndex<Account>;
  fileStatuses: NameIndex<Named>;
  resolutionResults: NameIndex<Named>;
  limitationYears: Awaited<
    ReturnType<typeof readStaySettings>
  >['limitationYears'];
}

const fullNameOf = (user: {
  firstName: string | null;
  lastName: string | null;
}): string =>
  [user.lastName, user.firstName]
    .filter((part) => part && part.trim() !== '')
    .join(' ');

async function loadReferences(
  prisma: PrismaService,
  recordKind: StayRecordKind,
): Promise<References> {
  const [crimes, teams, users, directories, settings] = await Promise.all([
    prisma.crime.findMany({
      where: { isActive: true },
      select: { id: true, code: true, articleNo: true },
    }),
    prisma.team.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, name: true, code: true },
    }),
    prisma.user.findMany({
      where: {
        isActive: true,
        OR: [{ firstName: { not: null } }, { lastName: { not: null } }],
      },
      select: { id: true, username: true, firstName: true, lastName: true },
    }),
    prisma.directory.findMany({
      where: {
        type: {
          in: [
            STAY_DIRECTORY_TYPE.FILE_STATUS,
            STAY_DIRECTORY_TYPE.RESOLUTION_RESULT,
          ],
        },
        isActive: true,
      },
      select: { id: true, type: true, name: true, metadata: true },
    }),
    readStaySettings(prisma),
  ]);
  const crimesByArticle = new Map<number, string[]>();
  for (const crime of crimes)
    crimesByArticle.set(crime.articleNo, [
      ...(crimesByArticle.get(crime.articleNo) ?? []),
      crime.id,
    ]);
  const offeredFor = (metadata: Prisma.JsonValue): boolean => {
    const kinds = (metadata as { recordKinds?: unknown } | null)?.recordKinds;
    return !Array.isArray(kinds) || kinds.includes(recordKind);
  };
  return {
    crimeByCode: new Map(crimes.map((crime) => [crime.code, crime.id])),
    crimesByArticle,
    teams: new NameIndex(teams, (team) => [team.code]),
    officers: new NameIndex(
      users.map((user) => ({
        id: user.id,
        username: user.username,
        name: fullNameOf(user),
      })),
    ),
    fileStatuses: new NameIndex(
      directories.filter((d) => d.type === STAY_DIRECTORY_TYPE.FILE_STATUS),
    ),
    resolutionResults: new NameIndex(
      directories.filter(
        (d) =>
          d.type === STAY_DIRECTORY_TYPE.RESOLUTION_RESULT &&
          offeredFor(d.metadata),
      ),
    ),
    limitationYears: settings.limitationYears,
  };
}

/** The crime an article names: the catalogue's code "D<article>", else the one active crime of that article. */
function crimeOf(refs: References, article: number): string | undefined {
  const byCode = refs.crimeByCode.get(`D${article}`);
  if (byCode !== undefined) return byCode;
  const byArticle = refs.crimesByArticle.get(article) ?? [];
  return byArticle.length === 1 ? byArticle[0] : undefined;
}

// ── Reading a row ───────────────────────────────────────────────────────────────────────────────────────────────────

interface RowContext {
  layout: SheetLayout;
  refs: References;
  scope: DataScope | null;
  today: Date;
}

class RowReader {
  readonly entry: Record<string, PreviewValue> = {};
  readonly accused: Record<string, PreviewValue> = {};
  readonly errors: RowIssue[] = [];
  readonly warnings: RowIssue[] = [];
  /** Columns whose cell could not be read: their emptiness is not a second finding. */
  private readonly failed = new Set<ColumnKey>();
  private limitationFile: string | null = null;
  private officerUnmatched = false;

  constructor(
    private readonly row: DataRow,
    private readonly columns: PlacedColumn[],
    private readonly context: RowContext,
  ) {}

  private where(column: PlacedColumn): Pick<RowIssue, 'column' | 'cell'> {
    return {
      column: column.key,
      cell: `${column.letter}${this.row.rowNumber}`,
    };
  }

  private error(
    column: PlacedColumn,
    issue: Omit<RowIssue, 'column' | 'cell'>,
  ) {
    this.failed.add(column.key);
    this.errors.push({ ...issue, ...this.where(column) });
  }

  private warn(column: PlacedColumn, issue: Omit<RowIssue, 'column' | 'cell'>) {
    this.warnings.push({ ...issue, ...this.where(column) });
  }

  private set(target: FieldRef, value: PreviewValue): void {
    (target.on === 'ENTRY' ? this.entry : this.accused)[target.field] = value;
  }

  private cellFailure(column: PlacedColumn, failure: CellFailure): void {
    this.error(column, {
      code: failure.code,
      part: failure.part,
      received: failure.received,
    });
  }

  private dateOf(column: PlacedColumn, raw: unknown, date: Date | null) {
    if (date === null) return null;
    const written = writtenWithTwoDigitYear(raw);
    if (written !== null)
      this.warn(column, {
        code: STAY_IMPORT_ISSUE.TWO_DIGIT_YEAR,
        received: written,
        readAs: iso(date),
      });
    return iso(date);
  }

  read(): void {
    for (const column of this.columns) this.readColumn(column);
    this.requireFilled();
  }

  private readColumn(column: PlacedColumn): void {
    const raw = this.row.cells[column.key] ?? null;
    const value = column.value;
    switch (value.kind) {
      case 'ROW_NUMBER':
        return;
      case 'TEXT': {
        const text = cellText(raw).trim();
        if (value.lookup !== undefined)
          return this.lookUp(column, value.lookup, value.target, text);
        return this.set(value.target, text === '' ? null : text);
      }
      case 'CODE': {
        const read = CELL_PARSER_OF_KIND.CODE(raw);
        if (!read.ok) return this.cellFailure(column, read);
        if (value.lookup !== undefined)
          return this.lookUp(
            column,
            value.lookup,
            value.target,
            read.number ?? '',
          );
        return this.set(value.target, read.number);
      }
      case 'DATE': {
        if (value.target.field === 'limitationEndsOn')
          return this.readLimitation(column, raw);
        const read = CELL_PARSER_OF_KIND.DATE(raw, this.context.today);
        if (!read.ok) return this.cellFailure(column, read);
        return this.set(value.target, this.dateOf(column, raw, read.date));
      }
      case 'NUMBER_AND_DATE': {
        const read = CELL_PARSER_OF_KIND.NUMBER_AND_DATE(
          raw,
          this.context.today,
        );
        if (!read.ok) return this.cellFailure(column, read);
        this.set(value.number, read.number);
        return this.set(value.date, this.dateOf(column, raw, read.date));
      }
      case 'SEVERITY': {
        const text = cellText(raw).trim();
        const level = text === '' ? null : severityOf(text);
        if (level === undefined)
          return this.error(column, {
            code: STAY_IMPORT_ISSUE.SEVERITY_UNKNOWN,
            received: text,
          });
        return this.set(value.target, level);
      }
      case 'YEAR': {
        const text = cellText(raw).trim();
        if (text === '') return this.set(value.target, null);
        if (!/^\d+$/.test(text))
          return this.error(column, {
            code: STAY_IMPORT_ISSUE.YEAR_UNREADABLE,
            received: text,
          });
        return this.set(value.target, Number(text));
      }
    }
  }

  private readLimitation(column: PlacedColumn, raw: unknown): void {
    const read = limitationInFile(raw, this.context.today);
    if (read.unreadable !== undefined)
      this.warn(column, {
        code: STAY_IMPORT_ISSUE.LIMITATION_UNREADABLE,
        received: read.unreadable,
      });
    this.limitationFile =
      read.date === null ? null : this.dateOf(column, raw, read.date);
  }

  private lookUp(
    column: PlacedColumn,
    lookup: LookupKind,
    target: FieldRef,
    text: string,
  ): void {
    if (text === '') return this.set(target, null);
    const { refs, scope, layout } = this.context;
    switch (lookup) {
      case 'CRIME_ARTICLE': {
        const article = articleOf(text);
        const crime =
          article === undefined ? undefined : crimeOf(refs, article);
        if (crime === undefined)
          return this.error(column, {
            code: STAY_IMPORT_ISSUE.CRIME_UNKNOWN,
            received: text,
          });
        return this.set(target, crime);
      }
      case 'TEAM': {
        const teams = refs.teams.find(text);
        if (teams.length !== 1)
          return this.error(column, {
            code: STAY_IMPORT_ISSUE.TEAM_UNKNOWN,
            received: text,
          });
        const [team] = teams;
        if (!unitChoosable(team.id, scope, layout.register))
          return this.error(column, {
            code: STAY_IMPORT_ISSUE.TEAM_OUT_OF_REACH,
            received: text,
            teamName: team.name,
          });
        return this.set(target, team.id);
      }
      case 'OFFICER': {
        const accounts = refs.officers.find(text);
        if (accounts.length > 1)
          return this.error(column, {
            code: STAY_IMPORT_ISSUE.OFFICER_AMBIGUOUS,
            received: text,
            accounts: accounts.map((a) => ({
              id: a.id,
              username: a.username,
              fullName: a.name,
            })),
          });
        if (accounts.length === 0) {
          this.officerUnmatched = true;
          this.warn(column, {
            code: STAY_IMPORT_ISSUE.OFFICER_UNMATCHED,
            received: text,
          });
          this.entry.custodyOfficerName = text;
          return this.set(target, null);
        }
        return this.set(target, accounts[0].id);
      }
      case 'FILE_STATUS':
      case 'RESOLUTION_RESULT': {
        const index =
          lookup === 'FILE_STATUS' ? refs.fileStatuses : refs.resolutionResults;
        const items = index.find(text);
        if (items.length !== 1) {
          this.warn(column, {
            code: STAY_IMPORT_ISSUE.DIRECTORY_VALUE_UNMATCHED,
            received: text,
          });
          return this.set(target, null);
        }
        return this.set(target, items[0].id);
      }
    }
  }

  /** The required cells (the declaration's), and the accused's name when the row names an accused at all. */
  private requireFilled(): void {
    const filled = (column: PlacedColumn): boolean => {
      const value = column.value;
      if (value.kind === 'ROW_NUMBER') return false;
      const targets =
        value.kind === 'NUMBER_AND_DATE'
          ? [value.number, value.date]
          : [value.target];
      return targets.some(
        (target) =>
          ((target.on === 'ENTRY' ? this.entry : this.accused)[target.field] ??
            null) !== null,
      );
    };
    const accusedColumns = this.columns.filter(
      (column) =>
        column.value.kind !== 'ROW_NUMBER' &&
        (column.value.kind === 'NUMBER_AND_DATE'
          ? column.value.number.on
          : column.value.target.on) === 'ACCUSED',
    );
    const namesAccused = accusedColumns.some(
      (column) => filled(column) || this.failed.has(column.key),
    );
    for (const column of this.columns) {
      const isAccusedName =
        column.value.kind === 'TEXT' &&
        column.value.target.on === 'ACCUSED' &&
        column.value.target.field === 'fullName';
      const required =
        column.required === true || (isAccusedName && namesAccused);
      if (required && !filled(column) && !this.failed.has(column.key))
        this.error(column, { code: STAY_IMPORT_ISSUE.REQUIRED_CELL_EMPTY });
    }
  }

  /** The column that fills an entry or accused field, for a finding a rule names by its field. */
  columnOfField(field: string): PlacedColumn | undefined {
    return this.columns.find((column) => {
      const value = column.value;
      if (value.kind === 'ROW_NUMBER') return false;
      const targets =
        value.kind === 'NUMBER_AND_DATE'
          ? [value.number, value.date]
          : [value.target];
      return targets.some((target) => target.field === field);
    });
  }

  /** What the register refuses at confirmation (BR-27), checked on the cells that were read. */
  checkRules(): void {
    const day = (field: string): Date | null => {
      const value = this.entry[field];
      return typeof value === 'string'
        ? new Date(`${value}T00:00:00.000Z`)
        : null;
    };
    const birthYear = this.accused.birthYear;
    const checks: Array<() => void> = [
      () =>
        assertSanity(
          {
            decisionNumber: this.entry.decisionNumber as string | null,
            decisionDate: day('decisionDate'),
            occurredOn: day('occurredOn'),
            accusedBirthYears: typeof birthYear === 'number' ? [birthYear] : [],
          },
          { today: this.context.today },
        ),
      () => assertOccurredNotFuture(day('occurredOn'), this.context.today),
      ...['assignmentDecisionDate', 'prosecutionDecisionDate'].map(
        (field) => () =>
          assertDecisionDateNotFuture(field, day(field), this.context.today),
      ),
    ];
    for (const check of checks) {
      try {
        check();
      } catch (error) {
        const refused = ruleRefusalOf(error);
        if (refused === undefined) throw error;
        const column = this.columnOfField(refused.field ?? '');
        if (column === undefined) throw error;
        if (!this.failed.has(column.key))
          this.error(column, { code: refused.code });
      }
    }
  }

  /** The warning "Thiếu QĐ" (BR-15), the limitation of the register and the file's (AC-58), the flags. */
  finish(): PreviewRow {
    const decision = this.columnOfField('decisionNumber');
    const missingDecision = (this.entry.decisionNumber ?? null) === null;
    if (
      missingDecision &&
      decision !== undefined &&
      !this.failed.has(decision.key)
    )
      this.warn(decision, { code: STAY_IMPORT_ISSUE.DECISION_NUMBER_MISSING });

    const day = (field: string): Date | null => {
      const value = this.entry[field];
      return typeof value === 'string'
        ? new Date(`${value}T00:00:00.000Z`)
        : null;
    };
    const computed = computeLimitation({
      severity: (this.entry.severity as CapDoToiPham | null) ?? null,
      occurredOn: day('occurredOn'),
      receivedOn: day('receivedOn'),
      years: this.context.refs.limitationYears,
    });
    const endsOn = computed.endsOn === null ? null : iso(computed.endsOn);
    const limitationColumn = this.columnOfField('limitationEndsOn');
    if (
      this.limitationFile !== null &&
      this.limitationFile !== endsOn &&
      limitationColumn !== undefined
    )
      this.warn(limitationColumn, {
        code: STAY_IMPORT_ISSUE.LIMITATION_DIFFERS,
        inFile: this.limitationFile,
        computed: endsOn,
      });
    if (this.officerUnmatched === false && 'custodyOfficerId' in this.entry)
      this.entry.custodyOfficerName = null;

    const namesAccused = Object.values(this.accused).some((v) => v !== null);
    return {
      rowNumber: this.row.rowNumber,
      entry: this.entry,
      accused:
        this.context.layout.recordKind === 'CASE' && namesAccused
          ? this.accused
          : null,
      limitation: {
        endsOn,
        mode: computed.mode,
        inFile: this.limitationFile,
      },
      flags: {
        missingDecision,
        officerUnassigned: (this.entry.custodyOfficerId ?? null) === null,
      },
      errors: this.errors,
      warnings: this.warnings,
    };
  }
}

// ── The service ─────────────────────────────────────────────────────────────────────────────────────────────────────

export interface StayImportPreviewInput {
  buffer: Buffer;
  /** The name the person gave the file. */
  fileName: string;
  /** The sheet chosen; none: the first sheet of the template the person may import. */
  sheet?: string | null;
}

export interface StayImportPreviewContext {
  actorId: string;
  /** The person's reach (null: an administrator): the custody unit of each row must be one they write (BR-37). */
  scope: DataScope | null;
  /** The registers the person holds the `import` permission of. */
  importable: readonly StayRegisterKind[];
  /** The clock: "today" of the dates, and the start of the 30 minutes. */
  now?: Date;
}

@Injectable()
export class StayImportPreviewService {
  constructor(private readonly prisma: PrismaService) {}

  async preview(
    input: StayImportPreviewInput,
    context: StayImportPreviewContext,
  ): Promise<StayImportPreviewResult> {
    const now = context.now ?? new Date();
    const workbook = await openImportWorkbook(input.buffer, input.fileName);
    const chosen = chooseSheet(workbook, input.sheet, context.importable);
    const dataRows = dataRowsOf(chosen);
    const { layout } = chosen;
    const refs = await loadReferences(this.prisma, layout.recordKind);
    const columns = columnsOf(layout);

    const rows = dataRows.map((dataRow) => {
      const reader = new RowReader(dataRow, columns, {
        layout,
        refs,
        scope: context.scope,
        today: now,
      });
      reader.read();
      reader.checkRules();
      return reader.finish();
    });

    const payload: StoredImportPreview = {
      version: 1,
      fileName: input.fileName.trim(),
      fileHash: computeSha256(input.buffer),
      sheet: layout.name,
      register: layout.register,
      recordKind: layout.recordKind,
      rows,
    };
    const expiresAt = new Date(now.getTime() + STAY_IMPORT_PREVIEW_TTL_MS);
    const stored = await this.prisma.stayImportPreview.create({
      data: {
        createdById: context.actorId,
        payload: payload as unknown as Prisma.InputJsonValue,
        expiresAt,
      },
      select: { id: true },
    });

    const blockedRows = rows.filter((row) => row.errors.length > 0).length;
    return {
      previewId: stored.id,
      expiresAt: expiresAt.toISOString(),
      fileName: payload.fileName,
      sheet: layout.name,
      register: layout.register,
      recordKind: layout.recordKind,
      sheets: chosen.sheets,
      columns: columns
        .filter((column) => column.value.kind !== 'ROW_NUMBER')
        .map((column) => ({
          key: column.key,
          letter: column.letter,
          header: plainText(column.header).replace(/\s+/g, ' ').trim(),
          required: column.required === true,
        })),
      rows,
      totals: {
        rows: rows.length,
        blockedRows,
        errors: rows.reduce((n, row) => n + row.errors.length, 0),
        warnings: rows.reduce((n, row) => n + row.warnings.length, 0),
      },
      canConfirm: blockedRows === 0,
    };
  }
}
