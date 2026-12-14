import {
  CaseStatus,
  IncidentStatus,
  StayRecordKind,
  StayRegisterKind,
  type CapDoToiPham,
} from '@prisma/client';
import { boDauTiengViet } from '../common/utils/chuan-hoa-ten.util';
import { isGovernedCell } from './stay-entry.rules';
import { StayRuleError } from './stay-errors';
import { STAY_ERROR } from './stay-register.codes';

/**
 * The rules of attaching an entry to its record and of merging it into the entry of the record (L8, BR-16, BR-34): what
 * is decided by the entries and the record alone, with nothing read or written here. `stay-link.service.ts` carries them
 * out in one transaction.
 */

/**
 * The cells of the case whose hiding makes the case one the person neither lists nor attaches to: its code and name
 * (what the picker shows) and the limitation (what the attachment writes over, from the class and the days, BR-34). A
 * write over a cell the person may not read is refused as the limitation commands refuse it (BR-18).
 */
export const LINK_HIDDEN_CELLS = [
  'sourceCode',
  'sourceName',
  'limitationEndsOn',
] as const;

/**
 * The status a record must be in to take an entry of `register` (BR-16): suspended for the suspension register,
 * discontinued for the discontinuation register. `null` when the register takes no record of that kind (BR-01: the
 * discontinuation register takes cases only).
 */
export function attachableStatus(
  register: StayRegisterKind,
  recordKind: StayRecordKind,
): IncidentStatus | CaseStatus | null {
  if (recordKind === StayRecordKind.INCIDENT)
    return register === StayRegisterKind.SUSPENSION
      ? IncidentStatus.TAM_DINH_CHI
      : null;
  return register === StayRegisterKind.SUSPENSION
    ? CaseStatus.TAM_DINH_CHI
    : CaseStatus.DINH_CHI;
}

/** The one place that raises `LINK_RECORD_NOT_ATTACHABLE`: the record cannot take the entry, and why. */
function refuseNotAttachable(details: Record<string, unknown>): never {
  throw new StayRuleError(STAY_ERROR.LINK_RECORD_NOT_ATTACHABLE, details);
}

/** The one place that raises `LINK_RECORD_HAS_NO_ACTIVE_ENTRY`: there is nothing to merge into (BR-16). */
export function refuseNoActiveEntry(recordKind: StayRecordKind): never {
  throw new StayRuleError(STAY_ERROR.LINK_RECORD_HAS_NO_ACTIVE_ENTRY, {
    recordKind,
  });
}

/** A record in the wrong status for the register is refused (BR-16). */
export function assertAttachableStatus(
  entry: { register: StayRegisterKind; recordKind: StayRecordKind },
  record: { status: string },
): void {
  const expected = attachableStatus(entry.register, entry.recordKind);
  if (expected === null || record.status !== expected)
    refuseNotAttachable({
      reason: 'STATUS',
      status: record.status,
      expected,
    });
}

/** An entry is merged into an entry of its own register only: a case is in one register at a time (BR-03). */
export function assertSameRegister(
  source: { register: StayRegisterKind },
  target: { register: StayRegisterKind },
): void {
  if (source.register !== target.register)
    refuseNotAttachable({
      reason: 'REGISTER',
      register: target.register,
    });
}

// ── The shared cells (BR-34) ────────────────────────────────────────────────────────────────────────────────────

/** The three cells an entry shares with its record, besides the limitation computed from them. */
export const SHARED_CELLS = ['severity', 'occurredOn', 'receivedOn'] as const;

export interface SharedValues {
  severity: CapDoToiPham | null;
  occurredOn: Date | null;
  receivedOn: Date | null;
}

/**
 * The values the entry holds once attached (BR-34): the record's wins where it has one, otherwise the record takes the
 * entry's (the push to the record follows from the entry differing from it). Days compare as the calendar day.
 */
export function sharedValuesOnAttach(
  entry: SharedValues,
  record: SharedValues,
): SharedValues {
  return {
    severity: record.severity ?? entry.severity,
    occurredOn: record.occurredOn ?? entry.occurredOn,
    receivedOn: record.receivedOn ?? entry.receivedOn,
  };
}

// ── Merging (BR-16, AC-68) ──────────────────────────────────────────────────────────────────────────────────────

/**
 * What the merge does with one cell of the entry of the record (the target) given the value of the entry merged in (the
 * source):
 * - `FILL`: the target is empty and the source is not, the target takes it;
 * - `SAME`: both hold the same value; `KEEP`: both hold one and they differ, the target's stays; `EMPTY`: the source has
 *   nothing to give;
 * - `HIDDEN`: the person may not read the cell of the target (the field policy of its case, BR-18): not compared, not
 *   filled, so that nothing depends on a value they cannot see;
 * - `GOVERNED`: a decision cell of a case under legal actions, which only a legal action writes (BR-20): not filled.
 */
export type MergeOutcome =
  | 'FILL'
  | 'SAME'
  | 'KEEP'
  | 'EMPTY'
  | 'HIDDEN'
  | 'GOVERNED';

export interface MergeCellPlan {
  field: string;
  outcome: MergeOutcome;
}

const isEmpty = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  value === '' ||
  (Array.isArray(value) && value.length === 0);

const keyOf = (value: unknown): string =>
  value instanceof Date ? value.toISOString() : JSON.stringify(value ?? null);

/**
 * One outcome per cell, in the order of `fields`. `hidden(field)`: the person may not read it on the target.
 * `governed`: the target's case is under legal actions.
 */
export function planMergeCells(
  fields: readonly string[],
  source: Record<string, unknown>,
  target: Record<string, unknown>,
  hidden: (field: string) => boolean,
  governed: boolean,
): MergeCellPlan[] {
  return fields.map((field) => {
    if (hidden(field)) return { field, outcome: 'HIDDEN' };
    const given = source[field];
    const held = target[field];
    if (isEmpty(given))
      return { field, outcome: isEmpty(held) ? 'EMPTY' : 'KEEP' };
    if (!isEmpty(held))
      return { field, outcome: keyOf(given) === keyOf(held) ? 'SAME' : 'KEEP' };
    if (governed && isGovernedCell(field))
      return { field, outcome: 'GOVERNED' };
    return { field, outcome: 'FILL' };
  });
}

/** The person as the merge identifies them: the name without accents, case or extra spaces, and the birth year. */
export function accusedKey(person: {
  fullName: string;
  birthYear: number | null;
}): string {
  return `${boDauTiengViet(person.fullName)}|${person.birthYear ?? ''}`;
}

/**
 * The accused of the source the target does not have yet (BR-16): the same name (without accents) and birth year is the
 * same person, so nobody is doubled, and a person named twice in the source is copied once. Order is kept.
 */
export function accusedToCopy<
  S extends { fullName: string; birthYear: number | null },
>(
  source: readonly S[],
  target: readonly { fullName: string; birthYear: number | null }[],
): { copy: S[]; duplicates: number } {
  const known = new Set(target.map(accusedKey));
  const copy: S[] = [];
  for (const person of source) {
    const key = accusedKey(person);
    if (known.has(key)) continue;
    known.add(key);
    copy.push(person);
  }
  return { copy, duplicates: source.length - copy.length };
}
