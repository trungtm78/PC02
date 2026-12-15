import type { StayLimitationMode } from '@prisma/client';
import { boDauTiengViet } from '../../common/utils/chuan-hoa-ten.util';
import {
  ENTRY_FIELDS,
  storedValue,
  type EntryValues,
  type StayEntryFields,
} from '../stay-entry-command.service';
import { isGovernedCell } from '../stay-entry.rules';
import type { LimitationYears } from '../limitation';
import { limitationOfEntry } from '../stay-limitation.service';
import { todayInVietnam } from '../alert-level';
import { entryCells, textOf, yearOf } from './stay-import.cells';
import type { PreviewValue } from './stay-import.row';

/**
 * What "Cập nhật" of a duplicate row does (BR-15, AC-61), in one place for the confirmation that does it and the preview
 * that says it beforehand: only the cells the file fills, never the key cells that made the row a duplicate, never a
 * cell a case under legal governance keeps (BR-20), and the accused the entry does not have yet.
 */

/** The cells that make two rows the same decision: an update never changes them. */
const KEY_CELLS: ReadonlySet<string> = new Set([
  'decisionNumber',
  'decisionDate',
  'assignedTeamId',
]);

/** The cells of the entry an update hands to the entry command. */
export function cellsToUpdate(
  row: Record<string, PreviewValue>,
  governed: boolean,
): StayEntryFields {
  const cells = entryCells(row, true);
  for (const field of Object.keys(cells))
    if (KEY_CELLS.has(field) || (governed && isGovernedCell(field)))
      delete cells[field as keyof StayEntryFields];
  return cells;
}

/** An accused is the same person when the name without accents and the year of birth are the same. */
export const accusedKey = (name: string, birthYear: number | null): string =>
  `${boDauTiengViet(name)}|${birthYear ?? ''}`;

/** The accused of the file the entry does not have yet, each once, in the order of the file. */
export function newAccusedOf(
  held: readonly { fullName: string; birthYear: number | null }[],
  fromFile: readonly Record<string, PreviewValue>[],
): Record<string, PreviewValue>[] {
  const known = new Set(held.map((a) => accusedKey(a.fullName, a.birthYear)));
  return fromFile.filter((a) => {
    const key = accusedKey(a.fullName as string, yearOf(a.birthYear));
    if (known.has(key)) return false;
    known.add(key);
    return true;
  });
}

/** One cell an update changes, as the preview tells it. */
export interface ImportCellChange {
  /** A field of the entry, `custodyOfficerName` or `limitationEndsOn`. */
  field: string;
  /** A day as `YYYY-MM-DD`, a record by its name, the severity as its code; null: blank. */
  from: string | null;
  to: string | null;
  /** The person may not read the cell: nothing of it is told, and the register refuses to write it. */
  hidden?: true;
  /** The new end of the limitation has passed. */
  ranOut?: true;
}

export interface ImportUpdate {
  cells: ImportCellChange[];
  /** The names of the accused the update adds. */
  accused: string[];
}

/** The entry as stored, as far as an update can change it. */
export type UpdateTarget = EntryValues & {
  custodyOfficerName: string | null;
  limitationEndsOn: Date | null;
  limitationMode: StayLimitationMode;
  accused: readonly { fullName: string; birthYear: number | null }[];
};

export interface UpdatePreviewInput {
  stored: UpdateTarget;
  /** The cells of the entry the row fills. */
  row: Record<string, PreviewValue>;
  /** The accused of the record the row makes. */
  accused: readonly Record<string, PreviewValue>[];
  governed: boolean;
  /** Whether the person may not read a cell of this entry (the field policy of its case). */
  hides: (cell: string) => boolean;
  /** The name of the record an id cell points at. */
  named: (field: string, value: string) => string;
  years: LimitationYears;
  today: Date;
}

/** The cells that hold the id of a record. */
const RECORD_CELLS: ReadonlySet<string> = new Set([
  'crimeId',
  'custodyOfficerId',
  'fileStatusId',
  'resolutionResultId',
]);

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The changes `cellsToUpdate` will make on the stored entry. Nothing is told of a hidden cell the row fills, not even
 * whether it differs: the register refuses the write whatever the value.
 */
export function previewUpdate(input: UpdatePreviewInput): ImportUpdate {
  const { stored, row, governed, hides, named, years, today } = input;
  const shown = (field: string, value: unknown): string | null => {
    if (value === null || value === undefined || value === '') return null;
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    const text = String(value as string | number);
    return RECORD_CELLS.has(field) ? named(field, text) : text;
  };
  const given = cellsToUpdate(row, governed);
  const after = { ...stored };
  const cells: ImportCellChange[] = [];

  for (const field of ENTRY_FIELDS) {
    if (given[field] === undefined) continue;
    if (hides(field)) {
      cells.push({ field, from: null, to: null, hidden: true });
      continue;
    }
    const next = storedValue(field, given[field]);
    if (same(next, stored[field])) continue;
    Object.assign(after, { [field]: next });
    cells.push({
      field,
      from: shown(field, stored[field]),
      to: shown(field, next),
    });
  }

  const officer = textOf(row.custodyOfficerName);
  if (officer !== null && officer !== stored.custodyOfficerName)
    cells.push(
      hides('custodyOfficerName')
        ? { field: 'custodyOfficerName', from: null, to: null, hidden: true }
        : {
            field: 'custodyOfficerName',
            from: stored.custodyOfficerName,
            to: officer,
          },
    );

  // The limitation follows the cells it is computed from (BR-08), unless it was set by hand.
  if (!hides('limitationEndsOn')) {
    const { limitationEndsOn } = limitationOfEntry(
      {
        severity: after.severity,
        occurredOn: after.occurredOn,
        receivedOn: after.receivedOn,
      },
      stored,
      years,
    );
    if (!same(limitationEndsOn, stored.limitationEndsOn))
      cells.push({
        field: 'limitationEndsOn',
        from: shown('limitationEndsOn', stored.limitationEndsOn),
        to: shown('limitationEndsOn', limitationEndsOn),
        ...(limitationEndsOn !== null &&
          limitationEndsOn < todayInVietnam(today) && { ranOut: true }),
      });
  }

  return {
    cells,
    accused: newAccusedOf(stored.accused, input.accused).map((a) =>
      String(a.fullName),
    ),
  };
}
