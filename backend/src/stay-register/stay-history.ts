import { hidesDerived } from './stay-case-mask';

/** One row of `StayEntryChange` with the person who wrote it, as it is read. */
export interface StayChangeRow {
  id: string;
  kind: string;
  field: string | null;
  oldValue: unknown;
  newValue: unknown;
  reason: string | null;
  changedAt: Date;
  changedBy: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    username: string;
  };
}

/** One row of the tab "Lịch sử", newest first. WIRE FORMAT: the tab translates `kind` and `field`. */
export interface StayHistoryItem {
  id: string;
  kind: string;
  at: Date;
  by: StayChangeRow['changedBy'];
  field: string | null;
  oldValue: unknown;
  newValue: unknown;
  reason: string | null;
  /** The row says a cell the person may not read changed: the cell is named, its values are not given. */
  restricted: boolean;
}

/** The most rows one entry's history gives: a register entry has dozens, not thousands. */
export const STAY_HISTORY_MAX = 500;

/**
 * What the values of a kind that carries more than cells and counts may show. A row written for a kind not named here
 * and not a plain cell change gives its scalar identifiers only: a name or a text never travels in a history (AC-78).
 * The keys are the ones the writers emit (`StayLinkService.merge`, `unmerge`, `writeAttachment`): a merge and an
 * un-merge name the entry on the other side (`entryId`, `code`), their role and how many accused were copied or removed,
 * never the cells they filled or put back.
 */
const SAFE_KEYS: Record<string, readonly string[]> = {
  ACCUSED_ADDED_BY_IMPORT: ['importBatchId'],
  MERGE: ['role', 'status', 'entryId', 'code', 'accusedAdded'],
  UNMERGE: ['role', 'status', 'entryId', 'code', 'accusedRemoved'],
  ATTACH: ['recordId', 'recordKind', 'recordCode', 'status', 'previousStatus'],
};

/**
 * The keys of a row that name ANOTHER entry, each with the key of the row holding that entry's id: given only to a reader
 * who may read that entry (BR-18). The other side of a merge and of an un-merge is of the same register; the
 * continuation of an entry, and the entry a continuation continues, are of the other register.
 */
export const ENTRY_NAMING_KEYS: Readonly<Record<string, string>> = {
  entryId: 'entryId',
  code: 'entryId',
  continuedById: 'continuedById',
  continuedByCode: 'continuedById',
  previousEntryId: 'previousEntryId',
};

/** A continuation an undo removed: nothing is left to read, so the reader is judged on what they read of its register. */
export const REMOVED_CONTINUATION_KEY = 'removedContinuationCode';

/** The kinds whose `entryId` / `code` name the other entry (other kinds name no entry by those keys). */
const PARTNER_KINDS: ReadonlySet<string> = new Set(['MERGE', 'UNMERGE']);

/** A key of a row that is another name of a cell of the case policy (`recordCode` is the code of the case). */
const CELL_OF_KEY: Record<string, string> = { recordCode: 'sourceCode' };

const PERSONAL_KEYS = /^(fullName|birthYear|name|content|accused|note)$/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A row of the history as one person may read it. A cell that person may not read (`hides`, the case policy) is blanked
 * wherever it appears: as the field of a change, and as a key of the cells a record of the expiry carries.
 */
export function presentHistoryRow(
  row: StayChangeRow,
  hides: (cell: string) => boolean,
  /**
   * The ids a row of a new entry may name as `duplicateOf` (the entries with its decision that the save could not tell
   * of): those the reader reads, with the decision cells of both entries. None given, none shown (BR-18).
   */
  duplicates: ReadonlySet<string> = new Set(),
  /**
   * The ids of the other entries a row may name (`ENTRY_NAMING_KEYS`): those the reader reads. None given, none named:
   * the other entry of a merge, or of a move between the registers, may be one the reader may not know of (BR-18).
   */
  named: ReadonlySet<string> = new Set(),
  /** Whether the reader may be told the code of a continuation that an undo removed (`REMOVED_CONTINUATION_KEY`). */
  namesRemoved = false,
): StayHistoryItem {
  const hidden = (cell: string) => hides(cell) || hidesDerived(cell, hides);
  let restricted = row.field !== null && hidden(row.field);
  const project = (value: unknown): unknown => {
    if (row.field !== null) return restricted ? null : value;
    if (!isObject(value)) return value ?? null;
    const safe = SAFE_KEYS[row.kind];
    /** Whether `key` names another entry that this reader may not be told of. */
    const untold = (key: string): boolean => {
      if (key === REMOVED_CONTINUATION_KEY) return !namesRemoved;
      const holder = ENTRY_NAMING_KEYS[key];
      if (holder === undefined) return false;
      if (holder === 'entryId' && !PARTNER_KINDS.has(row.kind)) return false;
      const id = value[holder];
      return !(typeof id === 'string' && named.has(id));
    };
    const shown: Record<string, unknown> = {};
    for (const [key, cell] of Object.entries(value)) {
      // Naming an entry of the same decision confirms a guess of a cell the reader may not read: filtered by the reader.
      if (key === 'duplicateOf') {
        const told = Array.isArray(cell)
          ? cell.filter((id) => typeof id === 'string' && duplicates.has(id))
          : [];
        if (told.length > 0) shown[key] = told;
        continue;
      }
      if (safe ? !safe.includes(key) : PERSONAL_KEYS.test(key)) continue;
      if (untold(key)) continue;
      if (hidden(CELL_OF_KEY[key] ?? key)) {
        shown[key] = null;
        restricted = true;
      } else shown[key] = cell;
    }
    return shown;
  };
  const oldValue = project(row.oldValue);
  const newValue = project(row.newValue);
  return {
    id: row.id,
    kind: row.kind,
    at: row.changedAt,
    by: row.changedBy,
    field: row.field,
    oldValue,
    newValue,
    reason: restricted ? null : row.reason,
    restricted,
  };
}
