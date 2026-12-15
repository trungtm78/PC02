import { HttpException } from '@nestjs/common';
import {
  CapDoToiPham,
  type Prisma,
  type StayLimitationMode,
  type StayRecordKind,
} from '@prisma/client';
import type * as ExcelJS from 'exceljs';
import type { DataScope } from '../../auth/services/unit-scope.service';
import { CAP_DO_TOI_PHAM_LABEL } from '../../common/constants/status-labels.constants';
import { boDauTiengViet } from '../../common/utils/chuan-hoa-ten.util';
import type { PrismaService } from '../../prisma/prisma.service';
import { todayInVietnam } from '../alert-level';
import { computeLimitation } from '../limitation';
import { STAY_DIRECTORY_TYPE } from '../stay-directory-types';
import { unitChoosable } from '../stay-entry-command.service';
import {
  STAY_ACCUSED_TEXT_MAX,
  STAY_ENTRY_TEXT_MAX,
} from '../stay-entry.limits';
import {
  assertDecisionDateNotFuture,
  assertOccurredNotFuture,
  assertSanity,
} from '../stay-entry.rules';
import { readStaySettings } from '../stay-settings';
import {
  RECEIVED_MAX_LENGTH,
  parseDateCell,
  parseDecisionNumberCell,
  parseNumberAndDateCell,
  parseReceivedAndOccurredCell,
  type CellFailure,
  type CellPart,
} from './cell-parsers';
import {
  fieldRefsOf,
  SEVERITY_ABBREVIATION,
  cellText,
  type ColumnKey,
  type ColumnValue,
  type DataRow,
  type FieldRef,
  type LookupKind,
  type PlacedColumn,
  type SheetLayout,
} from './sheet-layout';
import {
  STAY_IMPORT_ISSUE,
  STAY_IMPORT_LOOKUP_CELL_MAX,
} from './stay-import.codes';
import type { ImportDuplicate } from './stay-import.duplicates';
import { safeCellValue, safeText, shownText } from './stay-import.file';

/**
 * One data row of the preview of an Excel import (SPEC AC-57 to AC-59, BR-27, BR-37): every cell read from THE
 * declaration of the sheets (`sheet-layout.ts`: which column holds what, which is required, how it is read; this file
 * keeps no column list of its own), matched against the catalogue of crimes, the teams, the accounts and the two
 * directories of the register. Each finding names the column and the cell.
 *
 * Decisions made here, on what the SPEC leaves open:
 *  - Every cell is held to a length before it is read: the limit of its field as the form holds it
 *    (`stay-entry.limits.ts`), or 500 characters for a cell that is only matched. A cell over it is a finding of its
 *    own and nothing of it is copied into the row (an untrusted file cannot make the preview hold more than it shows).
 *  - NUL and lone surrogates are dropped from every text (they cannot be stored).
 *  - Matching is exact first (accents kept, case and blanks ignored), then without accents, and a name that still
 *    matches several is not a match: an officer's name of several accounts is the blocking finding of E-03; a team or a
 *    directory value of several is "unknown". An officer is matched by the full name of an account, among ACTIVE
 *    accounts only: a locked account is no officer to give an entry to, so the name is kept as text (G-06).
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

/** A value as the preview sends and stores it: a date as `YYYY-MM-DD`. */
export type PreviewValue = string | number | null;

/** A finding about one row: what (a code), where (the column and the cell), and what the screen needs to say it. */
export interface RowIssue {
  code: string;
  column: ColumnKey | null;
  /** The cell as Excel names it ("J7"). */
  cell: string | null;
  /** What the cell holds, on one line, at most 100 characters. */
  received?: string;
  /** Which part of a "number ↵ date" cell the finding is about. */
  part?: CellPart;
  /** The most characters the cell takes. */
  maxLength?: number;
  /** The accounts an officer's name matches (E-03). */
  accounts?: { id: string; username: string; fullName: string }[];
  /** The team a unit outside the reach names. */
  teamName?: string;
  /** The limitation date of the file and the one computed (AC-58). */
  inFile?: string | null;
  computed?: string | null;
  /** The date a two-digit year was read as. */
  readAs?: string;
  /** The row a duplicate or a merged cell is told against. */
  otherRow?: number;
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
  /** The entry of the register that has this row's decision (`stay-import.duplicates.ts`). */
  duplicate: ImportDuplicate | null;
  /** The first row of the record this row joins (several accused of one case, AC-66). */
  mergedInto: number | null;
  /** On the first row of a record: the rows that join it. */
  mergedRows: number[];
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
  RECEIVED_AND_OCCURRED: parseReceivedAndOccurredCell,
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
  return last !== undefined && TWO_DIGIT_YEAR.test(last)
    ? shownText(text)
    : null;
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

/** The limit of a field as the form holds it, or the limit of a matched cell. */
function fieldLimit(target: FieldRef): number {
  const limits: Readonly<Record<string, number>> =
    target.on === 'ENTRY' ? STAY_ENTRY_TEXT_MAX : STAY_ACCUSED_TEXT_MAX;
  return limits[target.field] ?? STAY_IMPORT_LOOKUP_CELL_MAX;
}

/** Room for the line break and the date of a "number ↵ date" cell. */
const DATE_LINE_ALLOWANCE = 20;

/** The most characters a cell of the column is read from. */
function cellLimit(value: ColumnValue): number {
  switch (value.kind) {
    case 'TEXT':
      if (value.lookup === 'OFFICER')
        return STAY_ENTRY_TEXT_MAX.custodyOfficerName;
      return value.lookup === undefined
        ? fieldLimit(value.target)
        : STAY_IMPORT_LOOKUP_CELL_MAX;
    case 'CODE':
      return value.lookup === undefined
        ? fieldLimit(value.target)
        : STAY_IMPORT_LOOKUP_CELL_MAX;
    case 'NUMBER_AND_DATE':
      return fieldLimit(value.number) + DATE_LINE_ALLOWANCE;
    default:
      return STAY_IMPORT_LOOKUP_CELL_MAX;
  }
}

/** A day of the row as a date-only value, or null. */
export function dayIn(values: Record<string, PreviewValue>, field: string) {
  const value = values[field];
  return typeof value === 'string' ? new Date(`${value}T00:00:00.000Z`) : null;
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

export interface References {
  crimeByCode: Map<string, string>;
  crimesByArticle: Map<number, string[]>;
  teams: NameIndex<Named>;
  officers: NameIndex<Account>;
  fileStatuses: NameIndex<Named>;
  resolutionResults: NameIndex<Named>;
  limitationYears: Awaited<
    ReturnType<typeof readStaySettings>
  >['limitationYears'];
  /** Each record a looked-up cell can name, by its id, as a person knows it (the preview shows it for the id). */
  labels: Map<string, string>;
}

const fullNameOf = (user: {
  firstName: string | null;
  lastName: string | null;
}): string =>
  [user.lastName, user.firstName]
    .filter((part) => part && part.trim() !== '')
    .join(' ');

/** What every row of a preview is matched against, read once. */
export async function loadReferences(
  prisma: PrismaService,
  recordKind: StayRecordKind,
): Promise<References> {
  const [crimes, teams, users, directories, settings] = await Promise.all([
    prisma.crime.findMany({
      where: { isActive: true },
      select: { id: true, code: true, articleNo: true, name: true },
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
    labels: new Map<string, string>([
      ...crimes.map((c) => [c.id, `${c.articleNo} – ${c.name}`] as const),
      ...teams.map((t) => [t.id, t.name] as const),
      ...users.map((u) => [u.id, fullNameOf(u)] as const),
      ...directories.map((d) => [d.id, d.name] as const),
    ]),
  };
}

/** The crime an article names: the catalogue's code "D<article>", else the one active crime of that article. */
function crimeOf(refs: References, article: number): string | undefined {
  const byCode = refs.crimeByCode.get(`D${article}`);
  if (byCode !== undefined) return byCode;
  const byArticle = refs.crimesByArticle.get(article) ?? [];
  return byArticle.length === 1 ? byArticle[0] : undefined;
}

/**
 * A rule of the register broken, as the row finding it becomes: the code and the field it names. The rules checked on a
 * row refuse only with an HTTP exception carrying a code of the register (`StayRuleError`); anything else is not a
 * finding of a row and is thrown on.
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

// ── Reading a row ───────────────────────────────────────────────────────────────────────────────────────────────────

export interface RowContext {
  layout: SheetLayout;
  columns: PlacedColumn[];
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

  private valueOf(target: FieldRef): PreviewValue {
    return (
      (target.on === 'ENTRY' ? this.entry : this.accused)[target.field] ?? null
    );
  }

  /** The start of an oversized cell, as a finding shows it (only the start is ever looked at). */
  private shownStart(text: string): string {
    return shownText(safeText(text.slice(0, 2 * RECEIVED_MAX_LENGTH)));
  }

  private tooLong(column: PlacedColumn, text: string, maxLength: number) {
    this.error(column, {
      code: STAY_IMPORT_ISSUE.CELL_TOO_LONG,
      maxLength,
      received: this.shownStart(text),
    });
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

  read(): PreviewRow {
    for (const column of this.context.columns) this.readColumn(column);
    this.requireFilled();
    this.checkRules();
    return this.finish();
  }

  private readColumn(column: PlacedColumn): void {
    const value = column.value;
    if (value.kind === 'ROW_NUMBER') return;
    const untrusted = this.row.cells[column.key] ?? null;
    // Held to its length before anything else is done with it: nothing of an oversized cell is copied.
    const limit = cellLimit(value);
    const length = cellText(untrusted).length;
    if (length > limit) {
      // The limitation cell is never used (AC-58): over the length it is only unreadable, never blocking.
      if (value.kind === 'DATE' && value.target.field === 'limitationEndsOn')
        return this.warn(column, {
          code: STAY_IMPORT_ISSUE.LIMITATION_UNREADABLE,
          received: this.shownStart(cellText(untrusted)),
        });
      return this.tooLong(column, cellText(untrusted), limit);
    }
    const raw = safeCellValue(untrusted);
    switch (value.kind) {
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
        const numberLimit = fieldLimit(value.number);
        if ((read.number?.length ?? 0) > numberLimit)
          return this.tooLong(column, read.number ?? '', numberLimit);
        this.set(value.number, read.number);
        return this.set(value.date, this.dateOf(column, raw, read.date));
      }
      case 'RECEIVED_AND_OCCURRED': {
        const read = CELL_PARSER_OF_KIND.RECEIVED_AND_OCCURRED(
          raw,
          this.context.today,
        );
        if (!read.ok) return this.cellFailure(column, read);
        // A row with no date of receipt says nothing of it (G-01).
        if (read.received !== null)
          this.set(
            value.received,
            this.dateOf(column, read.written.received, read.received),
          );
        return this.set(
          value.occurred,
          this.dateOf(column, read.written.occurred ?? raw, read.occurred),
        );
      }
      case 'SEVERITY': {
        const text = cellText(raw).trim();
        const level = text === '' ? null : severityOf(text);
        if (level === undefined)
          return this.error(column, {
            code: STAY_IMPORT_ISSUE.SEVERITY_UNKNOWN,
            received: shownText(text),
          });
        return this.set(value.target, level);
      }
      case 'YEAR': {
        const text = cellText(raw).trim();
        if (text === '') return this.set(value.target, null);
        if (!/^\d+$/.test(text))
          return this.error(column, {
            code: STAY_IMPORT_ISSUE.YEAR_UNREADABLE,
            received: shownText(text),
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
    const received = shownText(text);
    switch (lookup) {
      case 'CRIME_ARTICLE': {
        const article = articleOf(text);
        const crime =
          article === undefined ? undefined : crimeOf(refs, article);
        if (crime === undefined)
          return this.error(column, {
            code: STAY_IMPORT_ISSUE.CRIME_UNKNOWN,
            received,
          });
        return this.set(target, crime);
      }
      case 'TEAM': {
        const teams = refs.teams.find(text);
        if (teams.length !== 1)
          return this.error(column, {
            code: STAY_IMPORT_ISSUE.TEAM_UNKNOWN,
            received,
          });
        const [team] = teams;
        if (!unitChoosable(team.id, scope, layout.register))
          return this.error(column, {
            code: STAY_IMPORT_ISSUE.TEAM_OUT_OF_REACH,
            received,
            teamName: team.name,
          });
        return this.set(target, team.id);
      }
      case 'OFFICER': {
        const accounts = refs.officers.find(text);
        if (accounts.length > 1)
          return this.error(column, {
            code: STAY_IMPORT_ISSUE.OFFICER_AMBIGUOUS,
            received,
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
            received,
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
            received,
          });
          return this.set(target, null);
        }
        return this.set(target, items[0].id);
      }
    }
  }

  /** The required cells (the declaration's), and the accused's name when the row names an accused at all. */
  private requireFilled(): void {
    const { columns } = this.context;
    const filled = (column: PlacedColumn): boolean =>
      fieldRefsOf(column.value).some((target) => this.valueOf(target) !== null);
    const namesAccused = columns.some(
      (column) =>
        fieldRefsOf(column.value).some((target) => target.on === 'ACCUSED') &&
        (filled(column) || this.failed.has(column.key)),
    );
    for (const column of columns) {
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
  private columnOfField(field: string): PlacedColumn | undefined {
    return this.context.columns.find((column) =>
      fieldRefsOf(column.value).some((target) => target.field === field),
    );
  }

  /** What the register refuses at confirmation (BR-27), checked on the cells that were read. */
  private checkRules(): void {
    const { today } = this.context;
    const birthYear = this.accused.birthYear;
    const checks: Array<() => void> = [
      () =>
        assertSanity(
          {
            decisionNumber: this.entry.decisionNumber as string | null,
            decisionDate: dayIn(this.entry, 'decisionDate'),
            receivedOn: dayIn(this.entry, 'receivedOn'),
            occurredOn: dayIn(this.entry, 'occurredOn'),
            accusedBirthYears: typeof birthYear === 'number' ? [birthYear] : [],
          },
          { today },
        ),
      () => assertOccurredNotFuture(dayIn(this.entry, 'occurredOn'), today),
      ...['assignmentDecisionDate', 'prosecutionDecisionDate'].map(
        (field) => () =>
          assertDecisionDateNotFuture(field, dayIn(this.entry, field), today),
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
  private finish(): PreviewRow {
    const decision = this.columnOfField('decisionNumber');
    const missingDecision = (this.entry.decisionNumber ?? null) === null;
    if (
      missingDecision &&
      decision !== undefined &&
      !this.failed.has(decision.key)
    )
      this.warn(decision, { code: STAY_IMPORT_ISSUE.DECISION_NUMBER_MISSING });

    const computed = computeLimitation({
      severity: (this.entry.severity as CapDoToiPham | null) ?? null,
      occurredOn: dayIn(this.entry, 'occurredOn'),
      receivedOn: dayIn(this.entry, 'receivedOn'),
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
    // A paper register holds old files: a limitation that has run out is said, never refused.
    if (
      computed.endsOn !== null &&
      computed.endsOn < todayInVietnam(this.context.today) &&
      limitationColumn !== undefined
    )
      this.warn(limitationColumn, {
        code: STAY_IMPORT_ISSUE.LIMITATION_RAN_OUT,
        computed: endsOn,
      });
    if (!this.officerUnmatched && 'custodyOfficerId' in this.entry)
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
      // Known once every row is read.
      duplicate: null,
      mergedInto: null,
      mergedRows: [],
    };
  }
}

/** One data row of the sheet, as the preview shows it and the confirmation reads it. */
export function readRow(row: DataRow, context: RowContext): PreviewRow {
  return new RowReader(row, context).read();
}
