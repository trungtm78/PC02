import { StayEntryStatus, StayRecordKind } from '@prisma/client';
import { ENTRY_FIELDS } from './stay-entry-command.service';
import {
  assertLockedFieldsKept,
  lockedFields,
  type GovernanceMarks,
} from './stay-locked-fields';
import { STAY_ERROR } from './stay-register.codes';
import { StayRuleError } from './stay-errors';

/**
 * The cells an entry's form may not change (BR-05, BR-20; AC-40, AC-73), as one function the server asks before it writes
 * and the screen reads from the detail. Expected values come from the SPEC:
 *   a restored entry: every cell read-only but the note (AC-40);
 *   an entry of a case that took legal governance: the number, the date and the grounds of the decision are read-only
 *   (AC-73, BR-20: "số, ngày QĐ và căn cứ"), the other cells stay the register's;
 *   an entry that ended otherwise (expired, moved, merged, reconciled) is not restored, so it stays editable: BR-05 locks
 *   the restored one only, and a legacy entry that expired still has cells to complete (AC-13).
 */
const FIELDS = ENTRY_FIELDS;
const NOT_GOVERNED: GovernanceMarks = {
  governanceRuleVersionId: null,
  fieldDefinitionVersionId: null,
  governanceRevision: 0,
};
const GOVERNED_CELLS = [
  'decisionNumber',
  'decisionDate',
  'reasonCodes',
  'legalBasisClause',
  'legalBasisContent',
];
const CASE = { kind: StayRecordKind.CASE } as const;
const INCIDENT = { kind: StayRecordKind.INCIDENT } as const;
const ENDED = [
  StayEntryStatus.EXPIRED,
  StayEntryStatus.MOVED_TO_DISCONTINUATION,
  StayEntryStatus.MERGED,
  StayEntryStatus.RECONCILED,
];

const locked = (
  status: StayEntryStatus,
  parent: { kind: StayRecordKind } | null,
  governance: GovernanceMarks | null,
) => lockedFields({ status }, parent, governance, FIELDS);
const names = (list: ReturnType<typeof lockedFields>) =>
  list.map((entry) => entry.field);

describe('lockedFields', () => {
  it('locks nothing on an entry in force with no record', () => {
    expect(locked(StayEntryStatus.ACTIVE, null, null)).toEqual([]);
  });

  it('locks nothing on an entry of a case that has not taken legal governance', () => {
    expect(locked(StayEntryStatus.ACTIVE, CASE, NOT_GOVERNED)).toEqual([]);
  });

  it.each([
    ['a rule version', { governanceRuleVersionId: 'rv' }],
    ['a field definition version', { fieldDefinitionVersionId: 'fd' }],
    ['a revision above zero', { governanceRevision: 1 }],
  ])(
    'locks the number, the date and the grounds of the decision when the case has %s (AC-73)',
    (_label, marks) => {
      const result = locked(StayEntryStatus.ACTIVE, CASE, {
        ...NOT_GOVERNED,
        ...marks,
      });
      expect(names(result)).toEqual(GOVERNED_CELLS);
      expect(result.every((entry) => entry.reason === 'GOVERNED_BY_CASE')).toBe(
        true,
      );
    },
  );

  it('leaves the other cells of a governed entry to the register, the note included', () => {
    const result = names(
      locked(StayEntryStatus.ACTIVE, CASE, {
        ...NOT_GOVERNED,
        governanceRevision: 3,
      }),
    );
    for (const field of FIELDS.filter((f) => !GOVERNED_CELLS.includes(f)))
      expect(result).not.toContain(field);
  });

  it('never locks the cells of an entry of an incident, whatever its marks say', () => {
    expect(
      locked(StayEntryStatus.ACTIVE, INCIDENT, {
        ...NOT_GOVERNED,
        governanceRevision: 3,
      }),
    ).toEqual([]);
  });

  it('locks every cell but the note, and the accused, on a restored entry (AC-40)', () => {
    const result = locked(StayEntryStatus.RESTORED, CASE, NOT_GOVERNED);
    expect(names(result)).toEqual([
      ...FIELDS.filter((field) => field !== 'note'),
      'accused',
    ]);
    expect(result.every((entry) => entry.reason === 'RESTORED')).toBe(true);
  });

  it.each(ENDED)(
    'locks nothing on an entry ended as %s that has no governed case: only the restored one is read-only',
    (status) => {
      expect(locked(status, null, null)).toEqual([]);
    },
  );

  it('an ended entry of a governed case keeps the governed cells locked, as it did before it ended', () => {
    const result = locked(StayEntryStatus.EXPIRED, CASE, {
      ...NOT_GOVERNED,
      governanceRevision: 1,
    });
    expect(names(result)).toEqual(GOVERNED_CELLS);
    expect(result.every((entry) => entry.reason === 'GOVERNED_BY_CASE')).toBe(
      true,
    );
  });
});

const detailsOf = (error: StayRuleError | null) =>
  (error?.getResponse() as { details: unknown[] } | undefined)?.details;

describe('assertLockedFieldsKept', () => {
  const refusal = (
    list: ReturnType<typeof lockedFields>,
    changed: readonly string[],
  ) => {
    try {
      assertLockedFieldsKept(list, changed);
    } catch (error) {
      expect(error).toBeInstanceOf(StayRuleError);
      return error as StayRuleError;
    }
    return null;
  };

  const governed = locked(StayEntryStatus.ACTIVE, CASE, {
    ...NOT_GOVERNED,
    governanceRevision: 1,
  });

  it('lets a cell that is not locked through, and a note on every entry', () => {
    expect(refusal(governed, ['note', 'severity'])).toBeNull();
    expect(
      refusal(locked(StayEntryStatus.RESTORED, null, null), ['note']),
    ).toBeNull();
    expect(refusal([], ['decisionNumber'])).toBeNull();
  });

  it('refuses the locked cells of a governed case, one detail each, in the order sent (BR-20)', () => {
    const error = refusal(governed, [
      'decisionNumber',
      'severity',
      'reasonCodes',
    ]);
    expect(error?.code).toBe(STAY_ERROR.DECISION_GOVERNED_BY_CASE);
    expect(detailsOf(error)).toEqual([
      { field: 'decisionNumber' },
      { field: 'reasonCodes' },
    ]);
  });

  it('refuses a change of a restored entry other than its note (BR-05)', () => {
    const error = refusal(locked(StayEntryStatus.RESTORED, null, null), [
      'note',
      'content',
      'accused',
    ]);
    expect(error?.code).toBe(STAY_ERROR.ENTRY_RESTORED_NOTE_ONLY);
    expect(detailsOf(error)).toEqual([
      { field: 'content' },
      { field: 'accused' },
    ]);
  });

  it('lets an entry that ended otherwise be changed: nothing of it is locked', () => {
    expect(
      refusal(locked(StayEntryStatus.EXPIRED, null, null), ['decisionDate']),
    ).toBeNull();
  });
});
