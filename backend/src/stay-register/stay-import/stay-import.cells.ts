import {
  ENTRY_FIELDS,
  type StayEntryFields,
} from '../stay-entry-command.service';
import type { PreviewRow, PreviewValue } from './stay-import.row';

/**
 * The cells of a preview row as the confirmation hands them on: the cells of the entry as the entry command takes them,
 * and the cells of the accused as the table of accused stores them. Shared by the one-by-one path (`stay-import.confirm`)
 * and the bulk path (`stay-import.bulk`), which must write the same thing.
 */

const ENTRY_FIELD_SET: ReadonlySet<string> = new Set(ENTRY_FIELDS);

/** The cells of a row as the entry command takes them: only the cells of the entry, and for an update only the filled. */
export function entryCells(
  entry: Record<string, PreviewValue>,
  onlyFilled: boolean,
): StayEntryFields {
  const cells: Record<string, PreviewValue> = {};
  for (const [field, value] of Object.entries(entry)) {
    if (!ENTRY_FIELD_SET.has(field)) continue;
    if (onlyFilled && (value === null || value === undefined || value === ''))
      continue;
    cells[field] = value;
  }
  return cells as StayEntryFields;
}

export const textOf = (value: PreviewValue | undefined): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

export const yearOf = (value: PreviewValue | undefined): number | null =>
  typeof value === 'number' ? value : null;

/** The row names an accused: the name is there (the preview made it required as soon as another cell is filled). */
export function namesAccused(
  accused: Record<string, PreviewValue> | null,
): accused is Record<string, PreviewValue> {
  return (
    accused !== null &&
    typeof accused.fullName === 'string' &&
    accused.fullName.trim() !== ''
  );
}

/** The accused of a record: those of its first row and of the rows that join it, in the order of the file. */
export function accusedOf(
  row: PreviewRow,
  byNumber: ReadonlyMap<number, PreviewRow>,
): Record<string, PreviewValue>[] {
  return [row, ...row.mergedRows.map((n) => byNumber.get(n)!)]
    .map((r) => r.accused)
    .filter((a): a is Record<string, PreviewValue> => namesAccused(a));
}

/** The columns of an accused row, the dates as days. */
export function accusedCells(a: Record<string, PreviewValue>) {
  const day = (v: PreviewValue | undefined): Date | null =>
    typeof v === 'string' ? new Date(`${v}T00:00:00.000Z`) : null;
  return {
    fullName: a.fullName as string,
    birthYear: yearOf(a.birthYear),
    prosecutionDecisionNumber: textOf(a.prosecutionDecisionNumber),
    prosecutionDecisionDate: day(a.prosecutionDecisionDate),
    stayDecisionNumber: textOf(a.stayDecisionNumber),
    stayDecisionDate: day(a.stayDecisionDate),
  };
}
