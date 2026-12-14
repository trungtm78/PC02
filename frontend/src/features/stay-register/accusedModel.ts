/**
 * The list of accused of an entry (AC-19) as the form edits it: every cell a string ('' for empty, days `YYYY-MM-DD`), a
 * stable key per row for the screen, and the conversions to and from the wire. Pure.
 *
 * The rules mirror the server's (`backend/src/stay-register/stay-accused.ts`): the screen says what is wrong before
 * anything is sent, the server still decides.
 */
import { randomUUID } from '@/lib/uuid';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import type { StayRegisterKind } from '@/shared/enums/generated';
import type { StayAccusedInput, StayEntryAccused } from './types';

/** The decision cells of an accused: the ones the case's field policy may hide. */
export type AccusedDecisionColumn =
  | 'prosecutionDecisionNumber'
  | 'prosecutionDecisionDate'
  | 'stayDecisionNumber'
  | 'stayDecisionDate';

/** The cell of the entry each decision cell of an accused follows when it comes to what the person may read. */
const FOLLOWS: Record<AccusedDecisionColumn, string> = {
  prosecutionDecisionNumber: 'prosecutionDecisionNumber',
  prosecutionDecisionDate: 'prosecutionDecisionDate',
  stayDecisionNumber: 'decisionNumber',
  stayDecisionDate: 'decisionDate',
};

export interface AccusedRow {
  /** For the screen only: stable while the row is on it, however the list is reordered. */
  key: string;
  /** The stored person; `null` for a row not saved yet. */
  id: string | null;
  fullName: string;
  birthYear: string;
  prosecutionDecisionNumber: string;
  prosecutionDecisionDate: string;
  stayDecisionNumber: string;
  stayDecisionDate: string;
  subjectId: string;
}

export type AccusedCell = Exclude<keyof AccusedRow, 'key' | 'id'>;
export type AccusedRowErrors = Partial<Record<AccusedCell, string>>;

export const ACCUSED_BIRTH_YEAR_MIN = 1900;

const text = (value: string | null | undefined): string => value ?? '';
const day = (value: string | null | undefined): string => (value ? value.slice(0, 10) : '');

export function blankAccusedRow(): AccusedRow {
  return {
    key: randomUUID(),
    id: null,
    fullName: '',
    birthYear: '',
    prosecutionDecisionNumber: '',
    prosecutionDecisionDate: '',
    stayDecisionNumber: '',
    stayDecisionDate: '',
    subjectId: '',
  };
}

/** The stored rows in the order stored. */
export function accusedRowsFrom(list: readonly StayEntryAccused[]): AccusedRow[] {
  return [...list]
    .sort((a, b) => a.position - b.position)
    .map((person) => ({
      key: randomUUID(),
      id: person.id,
      fullName: person.fullName,
      birthYear: person.birthYear === null ? '' : String(person.birthYear),
      prosecutionDecisionNumber: text(person.prosecutionDecisionNumber),
      prosecutionDecisionDate: day(person.prosecutionDecisionDate),
      stayDecisionNumber: text(person.stayDecisionNumber),
      stayDecisionDate: day(person.stayDecisionDate),
      subjectId: text(person.subjectId),
    }));
}

const CELLS: readonly AccusedCell[] = [
  'fullName',
  'birthYear',
  'prosecutionDecisionNumber',
  'prosecutionDecisionDate',
  'stayDecisionNumber',
  'stayDecisionDate',
  'subjectId',
];

/** Whether the two lists hold the same people in the same order with the same cells (keys are not compared). */
export function sameAccused(a: readonly AccusedRow[], b: readonly AccusedRow[]): boolean {
  return a.length === b.length && a.every((row, index) => row.id === b[index].id && CELLS.every((cell) => row[cell] === b[index][cell]));
}

const blank = (value: string) => value.trim() === '';
const orNull = (value: string): string | null => (blank(value) ? null : value.trim());

/**
 * The list as the server takes it: the WHOLE list, every row whole. A decision cell the person may not read is sent
 * empty (the server keeps what it holds; a value there is refused).
 */
export function toAccusedInput(rows: readonly AccusedRow[], hidden: ReadonlySet<AccusedDecisionColumn>): StayAccusedInput[] {
  return rows.map((row) => {
    const cell = (column: AccusedDecisionColumn) => (hidden.has(column) ? null : orNull(row[column]));
    return {
      ...(row.id ? { id: row.id } : {}),
      fullName: row.fullName.trim(),
      birthYear: blank(row.birthYear) ? null : Number(row.birthYear),
      prosecutionDecisionNumber: cell('prosecutionDecisionNumber'),
      prosecutionDecisionDate: cell('prosecutionDecisionDate'),
      stayDecisionNumber: cell('stayDecisionNumber'),
      stayDecisionDate: cell('stayDecisionDate'),
      subjectId: orNull(row.subjectId),
    };
  });
}

/** The decision cells of the accused hidden from the person, from the cells of the entry hidden from them. */
export function hiddenAccusedColumns(maskedCells: readonly string[]): Set<AccusedDecisionColumn> {
  return new Set((Object.keys(FOLLOWS) as AccusedDecisionColumn[]).filter((column) => maskedCells.includes(FOLLOWS[column])));
}

/** The label of a cell of an accused, as the register names it. */
export function accusedCellLabel(cell: AccusedCell, register: StayRegisterKind): string {
  if (cell === 'stayDecisionNumber' || cell === 'stayDecisionDate') return L.form.accused.fields[cell][register];
  if (cell === 'subjectId') return L.form.accused.pickSubject;
  return L.form.accused.fields[cell];
}

/**
 * What the server refused on the rows, put next to the cells it names: a year out of range names the row (`position`
 * counted from 1), a missing name is the first row without one. Anything else is for the banner.
 */
export function accusedErrorsOf(
  error: { code?: string; message: string; details: readonly Record<string, unknown>[] },
  rows: readonly AccusedRow[],
): Record<string, AccusedRowErrors> {
  const out: Record<string, AccusedRowErrors> = {};
  for (const detail of error.details) {
    if (detail.field === 'birthYear' && typeof detail.position === 'number') {
      const row = rows[detail.position - 1];
      if (row) out[row.key] = { ...out[row.key], birthYear: error.message };
    } else if (detail.field === 'fullName') {
      const row = rows.find((candidate) => blank(candidate.fullName));
      if (row) out[row.key] = { ...out[row.key], fullName: L.form.required };
    }
  }
  return out;
}

/** What is wrong with the rows before they are sent, by the key of the row: the name, and the year in range. */
export function validateAccused(rows: readonly AccusedRow[], thisYear: number): Record<string, AccusedRowErrors> {
  const out: Record<string, AccusedRowErrors> = {};
  for (const row of rows) {
    const errors: AccusedRowErrors = {};
    if (blank(row.fullName)) errors.fullName = L.form.accused.nameRequired;
    const year = row.birthYear.trim();
    if (year !== '' && !(/^\d{4}$/.test(year) && Number(year) >= ACCUSED_BIRTH_YEAR_MIN && Number(year) <= thisYear))
      errors.birthYear = L.form.accused.birthYearRange(thisYear);
    if (Object.keys(errors).length > 0) out[row.key] = errors;
  }
  return out;
}
