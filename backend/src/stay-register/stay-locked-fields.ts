import { StayEntryStatus, StayRecordKind } from '@prisma/client';
import { isCaseUnderGovernance, isGovernedCell } from './stay-entry.rules';
import { StayRuleError } from './stay-errors';
import { STAY_ERROR } from './stay-register.codes';

/** The marks of a case that say it took legal governance (`isCaseUnderGovernance`). */
export interface GovernanceMarks {
  governanceRuleVersionId: string | null;
  fieldDefinitionVersionId: string | null;
  governanceRevision: number;
}

/**
 * Why a cell is read-only: the entry was restored (BR-05, AC-40), or a legal action of its case owns the cell (BR-20,
 * AC-73). WIRE FORMAT: the form words each one.
 */
export type StayLockReason = 'RESTORED' | 'GOVERNED_BY_CASE';

export interface StayLockedField {
  /** A cell of the entry, or `accused` for the list of accused. */
  field: string;
  reason: StayLockReason;
}

/** The list of accused is not a cell but is written by the same save, so it is locked with them. */
const ACCUSED = 'accused';

/**
 * The cells of an entry that no edit may write, as ONE function: the command asks it before it writes and the detail
 * hands the answer to the form, so that what the screen shows read-only is exactly what the server refuses.
 * - restored: every cell but the note, and the accused (BR-05). The other ended entries stay editable: a legacy entry
 *   that ended by expiry still has cells to complete, and completing them clears its flag (AC-13);
 * - about a case under legal governance, whatever its status: the number and the date of the decision, its reasons and
 *   its basis;
 * - otherwise nothing. An entry of an incident is never governed.
 * `cells` are the cells the form edits, in the order the form keeps them.
 */
export function lockedFields(
  entry: { status: StayEntryStatus },
  parent: { kind: StayRecordKind } | null,
  governance: GovernanceMarks | null,
  cells: readonly string[],
): StayLockedField[] {
  if (entry.status === StayEntryStatus.RESTORED)
    return [...cells.filter((cell) => cell !== 'note'), ACCUSED].map(
      (field) => ({ field, reason: 'RESTORED' }),
    );
  if (
    parent?.kind === StayRecordKind.CASE &&
    governance !== null &&
    isCaseUnderGovernance(governance)
  )
    return cells
      .filter(isGovernedCell)
      .map((field) => ({ field, reason: 'GOVERNED_BY_CASE' }));
  return [];
}

/**
 * Refuses a save that writes a locked cell, one detail `{ field }` per cell in the order sent. The reason decides the
 * code, and a restored entry is told so before anything else (the two throws below are the one site of their code).
 */
export function assertLockedFieldsKept(
  locked: readonly StayLockedField[],
  changed: readonly string[],
): void {
  const reasonOf = new Map(locked.map(({ field, reason }) => [field, reason]));
  const refused = changed.filter((field) => reasonOf.has(field));
  const of = (reason: StayLockReason) =>
    refused
      .filter((field) => reasonOf.get(field) === reason)
      .map((field) => ({ field }));
  const restored = of('RESTORED');
  if (restored.length > 0)
    throw new StayRuleError(STAY_ERROR.ENTRY_RESTORED_NOTE_ONLY, ...restored);
  const governed = of('GOVERNED_BY_CASE');
  if (governed.length > 0)
    throw new StayRuleError(STAY_ERROR.DECISION_GOVERNED_BY_CASE, ...governed);
}
