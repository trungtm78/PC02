import * as ExcelJS from 'exceljs';
import type { Prisma } from '@prisma/client';
import {
  CapDoToiPham,
  StayEntryStatus,
  StayLimitationMode,
} from '@prisma/client';
import { NO_DATE_MARK } from './cell-parsers';
import {
  FIRST_DATA_ROW,
  SEVERITY_ABBREVIATION,
  columnsOf,
  fieldRefsOf,
  type ColumnKey,
  type ColumnValue,
  type FieldRef,
  type PlacedColumn,
  type SheetLayout,
} from './sheet-layout';
import { addTemplateSheet } from './template';

/**
 * The "Theo mẫu sổ" export (SPEC AC-08): the entries of one register and kind of record laid out as the import sheet of
 * `sheet-layout.ts` lays them, so that the file can be filled in, corrected and imported again. THE layout is the one
 * declaration the importer reads; this writer walks the same columns and writes each one the way the cell readers of
 * `cell-parsers.ts` and `stay-import.row.ts` read it back:
 *  - a lookup column (the crime article, the file status, the resolution result, the custody team and officer) holds the
 *    NAME the importer matches by, never an id;
 *  - the cell of the two dates is the day of the offence alone, or the date of receipt, a line break and the day of the
 *    offence ("-" when there is none);
 *  - a date is `dd/mm/yyyy` text, a "number ↵ date" cell is the number, a line break and the date (the number alone or
 *    the date alone are both read);
 *  - the severity is the abbreviation of the owner's workbook;
 *  - on a case sheet one row is written per accused person, the cells of the entry repeated identically on each row so
 *    the importer joins them (a row of the same decision with other accused joins the first only when they carry the
 *    same prosecution decision, AC-66); an entry without an accused is one row with the accused cells blank.
 * A cell the reader may not see (the field policy of the case, already applied by `StayCaseMask.apply`) is written
 * blank, never as a placeholder: a placeholder would be imported as a value.
 *
 * What the layout cannot carry (the file is a register page, not a backup): the reviews, the archive state and the
 * status door of an entry, and an entry with SEVERAL accused but no prosecution decision (number and date), whose rows
 * the importer takes for a repeated decision (DUPLICATE_IN_FILE). The limitation date is written, and never read back:
 * the register computes it again (AC-58).
 */

/** The entry as the layout needs it: scalars by their name, the lookups as the name written, the accused in order. */
export const LAYOUT_ENTRY_SELECT = {
  id: true,
  caseId: true,
  status: true,
  limitationMode: true,
  expiryConfirmed: true,
  crime: { select: { articleNo: true } },
  crimeAbbreviation: true,
  content: true,
  receivedOn: true,
  occurredOn: true,
  severity: true,
  assignmentDecisionNumber: true,
  assignmentDecisionDate: true,
  prosecutionDecisionNumber: true,
  prosecutionDecisionDate: true,
  decisionNumber: true,
  decisionDate: true,
  legalBasisClause: true,
  legalBasisContent: true,
  limitationEndsOn: true,
  fileStatus: { select: { name: true } },
  resolutionResult: { select: { name: true } },
  assignedTeam: { select: { name: true } },
  custodyOfficer: { select: { firstName: true, lastName: true } },
  custodyOfficerName: true,
  note: true,
  accused: {
    select: {
      fullName: true,
      birthYear: true,
      prosecutionDecisionNumber: true,
      prosecutionDecisionDate: true,
      stayDecisionNumber: true,
      stayDecisionDate: true,
    },
    orderBy: { position: 'asc' },
  },
} as const satisfies Prisma.StayEntrySelect;

export type LayoutEntry = Prisma.StayEntryGetPayload<{
  select: typeof LAYOUT_ENTRY_SELECT;
}>;
type LayoutAccused = LayoutEntry['accused'][number];

type Cell = ExcelJS.CellValue;
export type LayoutRowCells = Partial<Record<ColumnKey, Cell>>;

/**
 * Whether the limitation of an entry has run out on `today` (the Vietnamese day, at UTC midnight): recorded as such, or
 * past the last day it runs. "Không áp dụng thời hiệu" and an entry with no date yet have not.
 */
export function limitationRanOut(
  entry: Pick<
    LayoutEntry,
    'status' | 'limitationMode' | 'limitationEndsOn' | 'expiryConfirmed'
  >,
  today: Date,
): boolean {
  if (entry.status === StayEntryStatus.EXPIRED || entry.expiryConfirmed)
    return true;
  return (
    entry.limitationMode !== StayLimitationMode.NOT_APPLICABLE &&
    entry.limitationEndsOn !== null &&
    entry.limitationEndsOn < today
  );
}

/** A date-only value as `dd/mm/yyyy` (the columns hold the day, at UTC midnight). */
export function dayText(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '';
  const part = (n: number, width: number) => String(n).padStart(width, '0');
  return `${part(date.getUTCDate(), 2)}/${part(date.getUTCMonth() + 1, 2)}/${part(date.getUTCFullYear(), 4)}`;
}

const fullNameOf = (user: {
  firstName: string | null;
  lastName: string | null;
}): string =>
  [user.lastName, user.firstName]
    .filter((part) => part && part.trim() !== '')
    .join(' ');

/** The fields of the entry a lookup column reads, by the field the column fills. */
function lookupText(entry: LayoutEntry, target: string): string {
  switch (target) {
    case 'crimeId':
      return entry.crime === null ? '' : String(entry.crime.articleNo);
    case 'fileStatusId':
      return entry.fileStatus?.name ?? '';
    case 'resolutionResultId':
      return entry.resolutionResult?.name ?? '';
    case 'assignedTeamId':
      return entry.assignedTeam?.name ?? '';
    case 'custodyOfficerId':
      // The account when there is one, else the name kept as text (BR-37): both come back as the same cell.
      return entry.custodyOfficer !== null
        ? fullNameOf(entry.custodyOfficer)
        : (entry.custodyOfficerName ?? '');
    default:
      throw new Error(`The layout export has no lookup for "${target}"`);
  }
}

/** The raw value of a field of the entry or the accused. A field the select does not carry is a bug, not a blank. */
function rawField(
  entry: LayoutEntry,
  accused: LayoutAccused | null,
  ref: FieldRef,
): unknown {
  const source: Record<string, unknown> | null =
    ref.on === 'ENTRY' ? entry : accused;
  if (source === null) return null;
  if (!(ref.field in source))
    throw new Error(
      `The layout names "${ref.field}" of the ${ref.on.toLowerCase()}, which the export does not read`,
    );
  return source[ref.field];
}

const asText = (raw: unknown): string => {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date) return dayText(raw);
  return String(raw as string | number);
};

function cellOf(
  column: PlacedColumn,
  entry: LayoutEntry,
  accused: LayoutAccused | null,
  ordinal: number,
): Cell {
  const value: ColumnValue = column.value;
  switch (value.kind) {
    case 'ROW_NUMBER':
      return ordinal;
    case 'TEXT':
    case 'CODE': {
      const text =
        value.lookup !== undefined
          ? lookupText(entry, value.target.field)
          : asText(rawField(entry, accused, value.target));
      return text === '' ? null : text;
    }
    case 'DATE': {
      const text = asText(rawField(entry, accused, value.target));
      return text === '' ? null : text;
    }
    case 'NUMBER_AND_DATE': {
      const number = asText(rawField(entry, accused, value.number));
      const date = asText(rawField(entry, accused, value.date));
      const text = [number, date].filter((part) => part !== '').join('\n');
      return text === '' ? null : text;
    }
    case 'RECEIVED_AND_OCCURRED': {
      const received = asText(rawField(entry, accused, value.received));
      const occurred = asText(rawField(entry, accused, value.occurred));
      if (received === '') return occurred === '' ? null : occurred;
      return `${received}\n${occurred === '' ? NO_DATE_MARK : occurred}`;
    }
    case 'SEVERITY': {
      const level = rawField(entry, accused, value.target);
      return level === null || level === undefined
        ? null
        : SEVERITY_ABBREVIATION[level as CapDoToiPham];
    }
    case 'YEAR': {
      const year = rawField(entry, accused, value.target);
      return typeof year === 'number' ? year : null;
    }
  }
}

/** Whether a sheet has columns of the accused person (the case sheets): then one row is written per accused. */
export function hasAccusedColumns(sheet: SheetLayout): boolean {
  return columnsOf(sheet).some(({ value }) =>
    fieldRefsOf(value).some((ref) => ref.on === 'ACCUSED'),
  );
}

/** How many data rows the entries take on the sheet. */
export function layoutRowCount(
  sheet: SheetLayout,
  entries: readonly Pick<LayoutEntry, 'accused'>[],
): number {
  if (!hasAccusedColumns(sheet)) return entries.length;
  return entries.reduce((sum, e) => sum + Math.max(1, e.accused.length), 0);
}

/** The rows of the sheet, in the order of the entries; the "STT" of every row of one entry is the entry's ordinal. */
export function layoutRowsOf(
  sheet: SheetLayout,
  entries: readonly LayoutEntry[],
): LayoutRowCells[] {
  const columns = columnsOf(sheet);
  const perAccused = hasAccusedColumns(sheet);
  const rows: LayoutRowCells[] = [];
  entries.forEach((entry, i) => {
    const people: (LayoutAccused | null)[] =
      perAccused && entry.accused.length > 0 ? entry.accused : [null];
    for (const person of people) {
      const row: LayoutRowCells = {};
      for (const column of columns)
        row[column.key] = cellOf(column, entry, person, i + 1);
      rows.push(row);
    }
  });
  return rows;
}

/**
 * The workbook: the sheet of the register and kind exactly as the template draws it (title, two header rows, widths,
 * the list on the severity column), the entries from row 5. `sheet` is the declaration to write by: the real one, or a
 * copy a test seeds a fault in.
 */
export async function buildRegisterLayoutFile(
  sheet: SheetLayout,
  entries: readonly LayoutEntry[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const worksheet = addTemplateSheet(workbook, sheet);
  const columns = columnsOf(sheet);
  layoutRowsOf(sheet, entries).forEach((cells, i) => {
    const row = worksheet.getRow(FIRST_DATA_ROW + i);
    for (const column of columns) {
      const cell = row.getCell(column.index);
      const value = cells[column.key] ?? null;
      if (value !== null) cell.value = value;
      cell.alignment = { vertical: 'top', wrapText: true };
    }
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
