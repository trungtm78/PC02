import { ForbiddenException } from '@nestjs/common';
import { StayRecordKind, type Prisma, type StayEntry } from '@prisma/client';
import {
  assertFieldsFilled,
  assertKnownDirectoryEntry,
  assertSanity,
} from './stay-entry.rules';
import { StayRuleError } from './stay-errors';
import { refuseChangedEntry } from './stay-entry-stamp';
import { STAY_ERROR } from './stay-register.codes';

/**
 * The accused of an entry ("Bị can", AC-19): the list the form sends replaces the list stored, row by row. A row with
 * the id of a stored one is that person (edited, moved); a row without an id is a new person; a stored row the form no
 * longer sends is removed; the order of the list sent is the order stored. Nothing here reads or writes the database:
 * `planAccused` is the decision, `writeAccused` carries it out.
 */

/** The decision cells of an accused, the ones a case's field policy may hide. */
export const ACCUSED_DECISION_COLUMNS = [
  'prosecutionDecisionNumber',
  'prosecutionDecisionDate',
  'stayDecisionNumber',
  'stayDecisionDate',
] as const;
export type AccusedDecisionColumn = (typeof ACCUSED_DECISION_COLUMNS)[number];

/** A row as stored. */
export interface StoredAccused {
  id: string;
  fullName: string;
  birthYear: number | null;
  prosecutionDecisionNumber: string | null;
  prosecutionDecisionDate: Date | null;
  stayDecisionNumber: string | null;
  stayDecisionDate: Date | null;
  subjectId: string | null;
  position: number;
}

/** A row as the form sends it: days are `YYYY-MM-DD`, a cell left out or blank is empty. */
export interface SentAccused {
  /** Present for a person already on the entry. */
  id?: string | null;
  fullName?: string | null;
  birthYear?: number | null;
  prosecutionDecisionNumber?: string | null;
  prosecutionDecisionDate?: string | null;
  stayDecisionNumber?: string | null;
  stayDecisionDate?: string | null;
  /** The subject of the entry's case the person is, when known. */
  subjectId?: string | null;
}

type Cells = Omit<StoredAccused, 'id' | 'position'>;

export interface AccusedPlan {
  /** Rows to add, with their place in the list (counted from 1). */
  create: { position: number; data: Cells }[];
  /** Rows to write: the cells that differ, and the place when it moved (always given). */
  update: { id: string; position: number; data: Partial<Cells> }[];
  remove: string[];
  /** Anything to write at all. */
  changed: boolean;
  /** What the history says of it: counts only, never a name. */
  counts: { added: number; edited: number; removed: number; moved: boolean };
}

const text = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

const day = (value: string | null | undefined): Date | null =>
  value ? new Date(`${value}T00:00:00.000Z`) : null;

const same = (a: unknown, b: unknown): boolean =>
  a instanceof Date || b instanceof Date
    ? a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
    : a === b;

const CELL_KEYS: readonly (keyof Cells)[] = [
  'fullName',
  'birthYear',
  'prosecutionDecisionNumber',
  'prosecutionDecisionDate',
  'stayDecisionNumber',
  'stayDecisionDate',
  'subjectId',
];

/**
 * What a save of the list does. `hidden` is the decision cells the person may not read: they cannot have changed them,
 * so a blank sent for one keeps what is stored (a new row gets none) and a value sent for one is refused (403).
 */
export function planAccused(
  entry: Pick<StayEntry, 'updatedAt'>,
  stored: readonly StoredAccused[],
  sent: readonly SentAccused[],
  hidden: ReadonlySet<AccusedDecisionColumn>,
  today: Date,
): AccusedPlan {
  const byId = new Map(stored.map((row) => [row.id, row]));
  const seen = new Set<string>();
  const plan: AccusedPlan = {
    create: [],
    update: [],
    remove: [],
    changed: false,
    counts: { added: 0, edited: 0, removed: 0, moved: false },
  };
  const years: (number | null)[] = [];

  sent.forEach((row, index) => {
    const position = index + 1;
    const known = row.id ? byId.get(row.id) : undefined;
    // The list changed under the person (a row they edit is gone, or named twice): the stamp says so too, but a list
    // is never written over rows it does not match.
    if (row.id && (!known || seen.has(row.id))) refuseChangedEntry(entry);
    if (known) seen.add(known.id);

    const fullName = text(row.fullName);
    assertFieldsFilled({ fullName }, ['fullName']);
    const cells: Cells = {
      fullName: fullName as string,
      birthYear: row.birthYear ?? null,
      prosecutionDecisionNumber: text(row.prosecutionDecisionNumber),
      prosecutionDecisionDate: day(row.prosecutionDecisionDate),
      stayDecisionNumber: text(row.stayDecisionNumber),
      stayDecisionDate: day(row.stayDecisionDate),
      subjectId: text(row.subjectId),
    };
    for (const column of hidden) {
      const blank = cells[column] === null;
      if (!blank)
        throw new ForbiddenException(`Protected accused cell: ${column}`);
      (cells as Record<string, unknown>)[column] = known ? known[column] : null;
    }

    if (!known) {
      plan.create.push({ position, data: cells });
      plan.counts.added += 1;
      years.push(cells.birthYear);
      return;
    }
    const data: Partial<Cells> = {};
    for (const key of CELL_KEYS) {
      if (!same(cells[key], known[key]))
        (data as Record<string, unknown>)[key] = cells[key];
    }
    // The year is judged when it changed: a year stored by an older import is not the person's mistake to fix now.
    years.push('birthYear' in data ? cells.birthYear : null);
    const moved = known.position !== position;
    if (Object.keys(data).length === 0 && !moved) return;
    plan.update.push({ id: known.id, position, data });
    if (Object.keys(data).length > 0) plan.counts.edited += 1;
    if (moved) plan.counts.moved = true;
  });

  plan.remove = stored.filter((row) => !seen.has(row.id)).map((row) => row.id);
  plan.counts.removed = plan.remove.length;
  plan.changed =
    plan.create.length + plan.update.length + plan.remove.length > 0;
  assertSanity({ accusedBirthYears: years }, { today, changed: ['accused'] });
  return plan;
}

/** Accused are listed on an entry of a case; an entry of an incident has none to write (the one place this is refused). */
export function assertAccusedAllowed(
  entry: Pick<StayEntry, 'recordKind'>,
): void {
  if (entry.recordKind !== StayRecordKind.CASE)
    throw new StayRuleError(STAY_ERROR.ACCUSED_ONLY_FOR_CASE, {
      field: 'accused',
    });
}

/**
 * A subject named on a row must be a live subject of THIS entry's case: an entry without a case names none. Only the
 * subjects the plan adds or changes are asked, so a subject deleted since does not block the other cells of its row.
 */
export async function assertSubjectsOfCase(
  tx: Prisma.TransactionClient,
  entry: Pick<StayEntry, 'caseId'>,
  plan: AccusedPlan,
): Promise<void> {
  const named = new Set<string>();
  for (const row of plan.create)
    if (row.data.subjectId) named.add(row.data.subjectId);
  for (const row of plan.update)
    if (row.data.subjectId) named.add(row.data.subjectId);
  if (named.size === 0) return;
  const found =
    entry.caseId === null
      ? []
      : await tx.subject.findMany({
          where: {
            id: { in: [...named] },
            caseId: entry.caseId,
            deletedAt: null,
          },
          select: { id: true },
        });
  const known = new Set(found.map((subject) => subject.id));
  for (const id of named) assertKnownDirectoryEntry('subjectId', id, known);
}

/** Carries the plan out. The stamp of the entry is the caller's to move. */
export async function writeAccused(
  tx: Prisma.TransactionClient,
  entryId: string,
  plan: AccusedPlan,
): Promise<void> {
  if (plan.remove.length > 0)
    await tx.stayEntryAccused.deleteMany({
      where: { entryId, id: { in: plan.remove } },
    });
  for (const row of plan.update)
    await tx.stayEntryAccused.update({
      where: { id: row.id },
      data: { ...row.data, position: row.position },
    });
  if (plan.create.length > 0)
    await tx.stayEntryAccused.createMany({
      data: plan.create.map((row) => ({
        ...row.data,
        entryId,
        position: row.position,
      })),
    });
}
