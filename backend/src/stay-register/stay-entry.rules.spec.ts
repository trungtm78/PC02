import {
  IncidentStatus,
  StayEntryStatus,
  StayRecordKind,
  StayRegisterKind,
  StaySource,
} from '@prisma/client';
import { STAY_ERROR } from './stay-register.codes';
import {
  BIRTH_YEAR_MIN,
  DECISION_NUMBER_MAX_LENGTH,
  STAY_REQUIRED_FIELDS,
  assertCanArchive,
  assertCanDelete,
  assertCanUnarchive,
  assertDecisionDateNotFuture,
  assertFieldsFilled,
  assertKnownDirectoryEntry,
  assertRegisterAcceptsRecord,
  assertRequiredOnSave,
  assertSanity,
  counterAfterOpening,
  decisionNumberKey,
  duplicateKey,
  entryFlags,
  incidentRestoreTarget,
  isBlank,
  isEnded,
  legacySequenceNo,
  nextSequenceNo,
  requiredFieldsFor,
  transitionTarget,
  type StayAction,
  type StayEntryFacts,
  type StayRequiredField,
} from './stay-entry.rules';

const {
  ACTIVE,
  RESTORED,
  EXPIRED,
  MOVED_TO_DISCONTINUATION,
  MERGED,
  RECONCILED,
} = StayEntryStatus;
const { SUSPENSION, DISCONTINUATION } = StayRegisterKind;
const { INCIDENT, CASE } = StayRecordKind;

/** A `@db.Date` value: midnight UTC of the day. */
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
/** 11/12/2026 at noon in Việt Nam. */
const TODAY = new Date('2026-12-11T05:00:00.000Z');

/** The error a call throws (the call must throw one). */
function thrown(fn: () => unknown): { code: string; details: unknown[] } {
  try {
    fn();
  } catch (e) {
    const response = (
      e as { getResponse?: () => { code: string; details: unknown[] } }
    ).getResponse?.();
    if (!response) throw e;
    return response;
  }
  throw new Error('expected the call to throw a rule error');
}

describe('lifecycle of an entry (SPEC 7.2)', () => {
  const entry = (over: Partial<StayEntryFacts> = {}): StayEntryFacts => ({
    register: SUSPENSION,
    recordKind: INCIDENT,
    status: ACTIVE,
    linked: true,
    ...over,
  });

  it('only an ACTIVE entry is not ended; every other status is', () => {
    expect(isEnded(ACTIVE)).toBe(false);
    for (const status of [
      RESTORED,
      EXPIRED,
      MOVED_TO_DISCONTINUATION,
      MERGED,
      RECONCILED,
    ])
      expect(isEnded(status)).toBe(true);
  });

  it('restoring an ACTIVE entry of either register and kind ends it as RESTORED', () => {
    for (const register of [SUSPENSION, DISCONTINUATION]) {
      for (const recordKind of [INCIDENT, CASE]) {
        expect(
          transitionTarget(entry({ register, recordKind }), 'RESTORE'),
        ).toBe(RESTORED);
      }
    }
  });

  it('recording the expiry of an incident ends its suspension entry as EXPIRED', () => {
    expect(transitionTarget(entry(), 'RECORD_EXPIRY')).toBe(EXPIRED);
    expect(transitionTarget(entry({ linked: false }), 'RECORD_EXPIRY')).toBe(
      EXPIRED,
    );
  });

  it('confirming the expiry of a case keeps the entry ACTIVE (REVIEW_EXPIRY); moving it on ends it as MOVED_TO_DISCONTINUATION', () => {
    expect(
      transitionTarget(
        entry({ recordKind: CASE, linked: true }),
        'CONFIRM_EXPIRY',
      ),
    ).toBe(ACTIVE);
    expect(
      transitionTarget(entry({ recordKind: CASE }), 'MOVE_TO_DISCONTINUATION'),
    ).toBe(MOVED_TO_DISCONTINUATION);
    expect(
      transitionTarget(
        entry({ recordKind: CASE, linked: false }),
        'MOVE_TO_DISCONTINUATION',
      ),
    ).toBe(MOVED_TO_DISCONTINUATION);
  });

  it('merging ends an entry that is not yet linked as MERGED; unmerging brings it back ACTIVE', () => {
    expect(transitionTarget(entry({ linked: false }), 'MERGE')).toBe(MERGED);
    expect(
      transitionTarget(entry({ status: MERGED, linked: false }), 'UNMERGE'),
    ).toBe(ACTIVE);
  });

  it('an administrator closing an ACTIVE entry by reconciliation ends it as RECONCILED, in either register', () => {
    expect(transitionTarget(entry(), 'RECONCILE')).toBe(RECONCILED);
    expect(
      transitionTarget(
        entry({ register: DISCONTINUATION, recordKind: CASE }),
        'RECONCILE',
      ),
    ).toBe(RECONCILED);
  });

  it('undoing a restoration or a recorded expiry puts an incident entry, or an unlinked one, back ACTIVE', () => {
    expect(transitionTarget(entry({ status: RESTORED }), 'UNDO_ENDING')).toBe(
      ACTIVE,
    );
    expect(transitionTarget(entry({ status: EXPIRED }), 'UNDO_ENDING')).toBe(
      ACTIVE,
    );
    expect(
      transitionTarget(
        entry({ status: RESTORED, recordKind: CASE, linked: false }),
        'UNDO_ENDING',
      ),
    ).toBe(ACTIVE);
  });

  it('undoing the recorded expiry of an unlinked case entry, which closed as MOVED_TO_DISCONTINUATION, is allowed (L6.5, L6.7)', () => {
    expect(
      transitionTarget(
        entry({
          status: MOVED_TO_DISCONTINUATION,
          recordKind: CASE,
          linked: false,
        }),
        'UNDO_ENDING',
      ),
    ).toBe(ACTIVE);
  });

  const illegal: [string, StayEntryFacts, StayAction][] = [
    [
      'restoring an entry already ended',
      entry({ status: RESTORED }),
      'RESTORE',
    ],
    [
      'restoring an expired entry through the lifecycle (BR-32 is a limitation rule, not this one)',
      entry({ status: EXPIRED }),
      'RESTORE',
    ],
    [
      'recording the expiry of a case entry (a case goes on to the discontinuation register)',
      entry({ recordKind: CASE }),
      'RECORD_EXPIRY',
    ],
    [
      'recording the expiry of an entry of the discontinuation register',
      entry({ register: DISCONTINUATION, recordKind: INCIDENT }),
      'RECORD_EXPIRY',
    ],
    [
      'recording the expiry of an entry already ended',
      entry({ status: EXPIRED }),
      'RECORD_EXPIRY',
    ],
    [
      'confirming the expiry of an incident entry',
      entry({ recordKind: INCIDENT }),
      'CONFIRM_EXPIRY',
    ],
    [
      'confirming the expiry of a case entry not linked to a case (it goes straight to the discontinuation register, L6.5)',
      entry({ recordKind: CASE, linked: false }),
      'CONFIRM_EXPIRY',
    ],
    [
      'confirming the expiry in the discontinuation register',
      entry({ register: DISCONTINUATION, recordKind: CASE }),
      'CONFIRM_EXPIRY',
    ],
    [
      'moving an incident entry to the discontinuation register',
      entry({ recordKind: INCIDENT }),
      'MOVE_TO_DISCONTINUATION',
    ],
    [
      'moving a discontinuation entry on',
      entry({ register: DISCONTINUATION, recordKind: CASE }),
      'MOVE_TO_DISCONTINUATION',
    ],
    [
      'moving an ended case entry on',
      entry({ recordKind: CASE, status: MOVED_TO_DISCONTINUATION }),
      'MOVE_TO_DISCONTINUATION',
    ],
    [
      'merging an entry that is linked to a record (BR-02: its record already has this entry)',
      entry({ linked: true }),
      'MERGE',
    ],
    [
      'merging an entry already merged',
      entry({ status: MERGED, linked: false }),
      'MERGE',
    ],
    [
      'unmerging an entry that is not merged',
      entry({ status: ACTIVE }),
      'UNMERGE',
    ],
    ['unmerging a reconciled entry', entry({ status: RECONCILED }), 'UNMERGE'],
    [
      'reconciling an entry linked to no record (there is nothing to diverge from: it is deleted)',
      entry({ linked: false }),
      'RECONCILE',
    ],
    [
      'reconciling an entry already ended',
      entry({ status: RESTORED }),
      'RECONCILE',
    ],
    ['undoing the end of an ACTIVE entry', entry(), 'UNDO_ENDING'],
    [
      'undoing a merge through the undo of a restoration',
      entry({ status: MERGED }),
      'UNDO_ENDING',
    ],
    [
      'undoing a move to the discontinuation register of a case entry linked to its record',
      entry({
        status: MOVED_TO_DISCONTINUATION,
        recordKind: CASE,
        linked: true,
      }),
      'UNDO_ENDING',
    ],
    [
      'undoing a move to the discontinuation register of an incident entry (it cannot have happened)',
      entry({
        status: MOVED_TO_DISCONTINUATION,
        recordKind: INCIDENT,
        linked: false,
      }),
      'UNDO_ENDING',
    ],
    [
      'undoing the end of a case entry linked to its record (a new legal action is needed instead)',
      entry({ status: RESTORED, recordKind: CASE, linked: true }),
      'UNDO_ENDING',
    ],
  ];

  it.each(illegal)(
    'refuses %s with one code and says what was tried',
    (_label, facts, action) => {
      expect(thrown(() => transitionTarget(facts, action))).toEqual({
        code: STAY_ERROR.TRANSITION_NOT_ALLOWED,
        details: [
          {
            status: facts.status,
            action,
            register: facts.register,
            recordKind: facts.recordKind,
          },
        ],
      });
    },
  );

  it('the discontinuation register takes cases only (BR-01)', () => {
    expect(() =>
      assertRegisterAcceptsRecord(SUSPENSION, INCIDENT),
    ).not.toThrow();
    expect(() => assertRegisterAcceptsRecord(SUSPENSION, CASE)).not.toThrow();
    expect(() =>
      assertRegisterAcceptsRecord(DISCONTINUATION, CASE),
    ).not.toThrow();
    expect(
      thrown(() => assertRegisterAcceptsRecord(DISCONTINUATION, INCIDENT)).code,
    ).toBe(STAY_ERROR.REGISTER_RECORD_KIND_INVALID);
  });

  it('archiving is for an ended entry that is not archived yet; restoring the archive for an archived one (L11)', () => {
    for (const status of [
      RESTORED,
      EXPIRED,
      MOVED_TO_DISCONTINUATION,
      MERGED,
      RECONCILED,
    ]) {
      expect(() => assertCanArchive({ status, archived: false })).not.toThrow();
    }
    expect(
      thrown(() => assertCanArchive({ status: ACTIVE, archived: false })).code,
    ).toBe(STAY_ERROR.ARCHIVE_NOT_ENDED);
    expect(
      thrown(() => assertCanArchive({ status: RESTORED, archived: true })).code,
    ).toBe(STAY_ERROR.ALREADY_ARCHIVED);
    expect(() => assertCanUnarchive({ archived: true })).not.toThrow();
    expect(thrown(() => assertCanUnarchive({ archived: false })).code).toBe(
      STAY_ERROR.NOT_ARCHIVED,
    );
  });

  describe('deleting (BR-19)', () => {
    const hand = {
      source: StaySource.MANUAL,
      status: ACTIVE,
      everLinked: false,
    };

    it('a plain delete is for an ACTIVE entry typed by hand or imported from Excel that was never linked', () => {
      expect(() => assertCanDelete(hand, 'PLAIN')).not.toThrow();
      expect(() =>
        assertCanDelete({ ...hand, source: StaySource.EXCEL }, 'PLAIN'),
      ).not.toThrow();
    });

    it('an entry that was ever linked is never deleted, by either way', () => {
      for (const mode of ['PLAIN', 'WITH_DATA'] as const) {
        expect(
          thrown(() => assertCanDelete({ ...hand, everLinked: true }, mode))
            .code,
        ).toBe(STAY_ERROR.DELETE_EVER_LINKED);
      }
    });

    it('a restored entry is told to archive it, linked or not (AC-71)', () => {
      for (const everLinked of [true, false]) {
        expect(
          thrown(() =>
            assertCanDelete({ ...hand, status: RESTORED, everLinked }, 'PLAIN'),
          ).code,
        ).toBe(STAY_ERROR.DELETE_NOT_ACTIVE);
      }
    });

    it('a plain delete refuses an entry that came from a record, a legacy load, or has ended', () => {
      for (const source of [
        StaySource.FROM_INCIDENT,
        StaySource.FROM_CASE,
        StaySource.LEGACY,
      ]) {
        expect(
          thrown(() => assertCanDelete({ ...hand, source }, 'PLAIN')).code,
        ).toBe(STAY_ERROR.DELETE_SOURCE_NOT_HAND_ENTERED);
      }
      expect(
        thrown(() => assertCanDelete({ ...hand, status: RESTORED }, 'PLAIN'))
          .code,
      ).toBe(STAY_ERROR.DELETE_NOT_ACTIVE);
    });

    it('delete with data (administrator) reaches an unlinked entry in any status and of any source', () => {
      for (const status of [
        ACTIVE,
        RESTORED,
        EXPIRED,
        MOVED_TO_DISCONTINUATION,
        MERGED,
        RECONCILED,
      ]) {
        expect(() =>
          assertCanDelete(
            { ...hand, status, source: StaySource.LEGACY },
            'WITH_DATA',
          ),
        ).not.toThrow();
      }
    });
  });
});

describe('where a restored incident goes back to (BR-05, AC-33, AC-38)', () => {
  const target = (
    previousStatus: string | null,
    hasInvestigator: boolean,
    chosen?: string | null,
  ) => incidentRestoreTarget({ previousStatus, hasInvestigator, chosen });

  it('goes back to the status it had when it was Đang xác minh or Đã phân công, whoever is assigned now', () => {
    expect(target('DANG_XAC_MINH', false)).toBe(IncidentStatus.DANG_XAC_MINH);
    expect(target('DANG_XAC_MINH', true)).toBe(IncidentStatus.DANG_XAC_MINH);
    expect(target('DA_PHAN_CONG', true)).toBe(IncidentStatus.DA_PHAN_CONG);
    expect(target('DA_PHAN_CONG', false)).toBe(IncidentStatus.DA_PHAN_CONG);
  });

  it('after Quá hạn or Phục hồi nguồn tin it is Đã phân công when it has an investigator and Đang xác minh when it has none', () => {
    for (const previous of ['QUA_HAN', 'PHUC_HOI_NGUON_TIN']) {
      expect(target(previous, true)).toBe(IncidentStatus.DA_PHAN_CONG);
      expect(target(previous, false)).toBe(IncidentStatus.DANG_XAC_MINH);
    }
  });

  it('a choice the user made is ignored when the previous status is known', () => {
    expect(target('DANG_XAC_MINH', true, 'DA_PHAN_CONG')).toBe(
      IncidentStatus.DANG_XAC_MINH,
    );
    expect(target('QUA_HAN', false, 'DA_PHAN_CONG')).toBe(
      IncidentStatus.DANG_XAC_MINH,
    );
  });

  it('with no previous status the user has to choose: Đang xác minh, or Đã phân công only when there is an investigator', () => {
    for (const unknown of [
      null,
      '',
      'TIEP_NHAN',
      'DA_GIAI_QUYET',
      'NOT_A_STATUS',
    ]) {
      expect(thrown(() => target(unknown, true)).code).toBe(
        STAY_ERROR.RESTORE_TARGET_REQUIRED,
      );
      expect(thrown(() => target(unknown, true, null)).code).toBe(
        STAY_ERROR.RESTORE_TARGET_REQUIRED,
      );
    }
    expect(target(null, false, 'DANG_XAC_MINH')).toBe(
      IncidentStatus.DANG_XAC_MINH,
    );
    expect(target(null, true, 'DANG_XAC_MINH')).toBe(
      IncidentStatus.DANG_XAC_MINH,
    );
    expect(target(null, true, 'DA_PHAN_CONG')).toBe(
      IncidentStatus.DA_PHAN_CONG,
    );
    expect(thrown(() => target(null, false, 'DA_PHAN_CONG')).code).toBe(
      STAY_ERROR.RESTORE_TARGET_NOT_ALLOWED,
    );
    expect(thrown(() => target(null, true, 'TAM_DINH_CHI')).code).toBe(
      STAY_ERROR.RESTORE_TARGET_NOT_ALLOWED,
    );
    expect(thrown(() => target('TIEP_NHAN', true, 'DA_GIAI_QUYET')).code).toBe(
      STAY_ERROR.RESTORE_TARGET_NOT_ALLOWED,
    );
  });
});

describe('required fields by source (BR-27, AC-13)', () => {
  const full: Record<StayRequiredField, unknown> = {
    recordKind: INCIDENT,
    crimeId: 'crime-1',
    content: 'Nội dung',
    decisionNumber: '22/QĐ',
    decisionDate: day('2026-12-01'),
    assignedTeamId: 'team-1',
  };
  const without = (...fields: StayRequiredField[]) => ({
    ...full,
    ...Object.fromEntries(fields.map((f) => [f, null])),
  });

  it('the six required cells are the record kind, the offence, the content, the decision number and date, and the unit', () => {
    expect([...STAY_REQUIRED_FIELDS]).toEqual([
      'recordKind',
      'crimeId',
      'content',
      'decisionNumber',
      'decisionDate',
      'assignedTeamId',
    ]);
  });

  const LENIENT = [
    StaySource.FROM_INCIDENT,
    StaySource.FROM_CASE,
    StaySource.LEGACY,
  ];

  it('creating: a hand entry needs all six; an Excel row may miss the decision number; the rest are saved however incomplete', () => {
    expect(requiredFieldsFor(StaySource.MANUAL, 'CREATE')).toEqual([
      ...STAY_REQUIRED_FIELDS,
    ]);
    expect(requiredFieldsFor(StaySource.EXCEL, 'CREATE')).toEqual(
      STAY_REQUIRED_FIELDS.filter((f) => f !== 'decisionNumber'),
    );
    for (const source of LENIENT)
      expect(requiredFieldsFor(source, 'CREATE')).toEqual([]);
  });

  it('editing: the same, except that an entry of a lenient source has all six cells again', () => {
    expect(requiredFieldsFor(StaySource.MANUAL, 'EDIT')).toEqual([
      ...STAY_REQUIRED_FIELDS,
    ]);
    expect(requiredFieldsFor(StaySource.EXCEL, 'EDIT')).toEqual(
      STAY_REQUIRED_FIELDS.filter((f) => f !== 'decisionNumber'),
    );
    for (const source of LENIENT)
      expect(requiredFieldsFor(source, 'EDIT')).toEqual([
        ...STAY_REQUIRED_FIELDS,
      ]);
  });

  it('blank is nothing, an empty string, a string of spaces or tabs; a date, zero or false are values', () => {
    expect(isBlank(null)).toBe(true);
    expect(isBlank(undefined)).toBe(true);
    expect(isBlank('')).toBe(true);
    expect(isBlank(' \t\n ')).toBe(true);
    expect(isBlank(' a ')).toBe(false);
    expect(isBlank(day('2026-12-01'))).toBe(false);
    expect(isBlank(0)).toBe(false);
    expect(isBlank(false)).toBe(false);
  });

  it('a complete hand entry passes', () => {
    expect(() =>
      assertRequiredOnSave({
        source: StaySource.MANUAL,
        operation: 'CREATE',
        values: full,
      }),
    ).not.toThrow();
  });

  it('a missing cell is refused with its name, every missing cell in the same error', () => {
    expect(
      thrown(() =>
        assertRequiredOnSave({
          source: StaySource.MANUAL,
          operation: 'CREATE',
          values: without('content', 'assignedTeamId'),
        }),
      ),
    ).toEqual({
      code: STAY_ERROR.REQUIRED_FIELD_MISSING,
      details: [{ field: 'content' }, { field: 'assignedTeamId' }],
    });
    expect(
      thrown(() =>
        assertRequiredOnSave({
          source: StaySource.MANUAL,
          operation: 'CREATE',
          values: { ...full, decisionNumber: '   ' },
        }),
      ).details,
    ).toEqual([{ field: 'decisionNumber' }]);
    expect(
      thrown(() =>
        assertRequiredOnSave({
          source: StaySource.MANUAL,
          operation: 'CREATE',
          values: {},
        }),
      ).details,
    ).toHaveLength(6);
  });

  it('an Excel row without a decision number is accepted, one without a decision date is not', () => {
    expect(() =>
      assertRequiredOnSave({
        source: StaySource.EXCEL,
        operation: 'CREATE',
        values: without('decisionNumber'),
      }),
    ).not.toThrow();
    expect(
      thrown(() =>
        assertRequiredOnSave({
          source: StaySource.EXCEL,
          operation: 'CREATE',
          values: without('decisionDate'),
        }),
      ).details,
    ).toEqual([{ field: 'decisionDate' }]);
  });

  it('an entry from a record or a legacy load is created with nothing filled', () => {
    for (const source of LENIENT) {
      expect(() =>
        assertRequiredOnSave({ source, operation: 'CREATE', values: {} }),
      ).not.toThrow();
    }
  });

  describe('editing an entry of a lenient source forces only the cells just changed (BR-27, AC-13)', () => {
    const edit = (
      source: StaySource,
      values: Partial<Record<StayRequiredField, unknown>>,
      changed: StayRequiredField[] | undefined,
      missingInfo: boolean,
    ) =>
      assertRequiredOnSave({
        source,
        operation: 'EDIT',
        values,
        missingInfo,
        changed,
      });

    it.each(LENIENT)(
      'a flagged %s entry is saved when only another cell changes, however much is missing',
      (source) => {
        const values = without('content', 'decisionDate');
        expect(() => edit(source, values, [], true)).not.toThrow();
        expect(() => edit(source, values, undefined, true)).not.toThrow();
        expect(() => edit(source, values, ['crimeId'], true)).not.toThrow();
      },
    );

    it.each(LENIENT)(
      'a flagged %s entry refuses a cell just changed to blank, naming it',
      (source) => {
        const values = without('content', 'decisionDate');
        expect(thrown(() => edit(source, values, ['content'], true))).toEqual({
          code: STAY_ERROR.REQUIRED_FIELD_MISSING,
          details: [{ field: 'content' }],
        });
        expect(
          thrown(() => edit(source, values, ['content', 'decisionDate'], true))
            .details,
        ).toEqual([{ field: 'content' }, { field: 'decisionDate' }]);
      },
    );

    it.each(LENIENT)(
      'a complete unflagged %s entry cannot be emptied cell by cell',
      (source) => {
        for (const field of STAY_REQUIRED_FIELDS) {
          expect(
            thrown(() => edit(source, without(field), [field], false)).details,
          ).toEqual([{ field }]);
        }
        expect(() => edit(source, full, ['content'], false)).not.toThrow();
      },
    );

    it('a changed cell that is filled is accepted', () => {
      expect(() =>
        edit(StaySource.FROM_CASE, without('content'), ['crimeId'], true),
      ).not.toThrow();
    });

    it('a flagged hand entry is also held only to what it changed', () => {
      expect(() =>
        edit(StaySource.MANUAL, without('content'), ['crimeId'], true),
      ).not.toThrow();
      expect(
        thrown(() =>
          edit(StaySource.MANUAL, without('content'), ['content'], true),
        ).details,
      ).toEqual([{ field: 'content' }]);
    });

    it('an unflagged hand entry is held to every cell whatever was changed', () => {
      expect(
        thrown(() =>
          edit(StaySource.MANUAL, without('content'), ['crimeId'], false),
        ).details,
      ).toEqual([{ field: 'content' }]);
    });

    it('an Excel row missing only its decision number keeps the normal rules: "Thiếu QĐ" is no leniency', () => {
      // not flagged "Thiếu thông tin": every cell the source requires is asked, whatever was changed
      expect(
        thrown(() =>
          edit(
            StaySource.EXCEL,
            without('decisionNumber', 'content'),
            ['crimeId'],
            false,
          ),
        ).details,
      ).toEqual([{ field: 'content' }]);
      expect(() =>
        edit(StaySource.EXCEL, without('decisionNumber'), ['content'], false),
      ).not.toThrow();
    });

    it('a cell the source does not require is not forced even when just changed', () => {
      expect(() =>
        edit(
          StaySource.EXCEL,
          without('decisionNumber'),
          ['decisionNumber'],
          true,
        ),
      ).not.toThrow();
    });
  });

  it('flags: an entry from a record or a legacy load that misses a cell is "Thiếu thông tin"; a missing decision number is "Thiếu QĐ"', () => {
    expect(entryFlags(StaySource.FROM_INCIDENT, without('crimeId'))).toEqual({
      missingInfo: true,
      missingDecision: false,
    });
    expect(entryFlags(StaySource.FROM_CASE, without('decisionNumber'))).toEqual(
      { missingInfo: true, missingDecision: true },
    );
    expect(entryFlags(StaySource.LEGACY, full)).toEqual({
      missingInfo: false,
      missingDecision: false,
    });
    expect(entryFlags(StaySource.EXCEL, without('decisionNumber'))).toEqual({
      missingInfo: false,
      missingDecision: true,
    });
    expect(entryFlags(StaySource.EXCEL, without('crimeId'))).toEqual({
      missingInfo: false,
      missingDecision: false,
    });
    expect(entryFlags(StaySource.MANUAL, full)).toEqual({
      missingInfo: false,
      missingDecision: false,
    });
  });

  it('the generic check names every blank among the fields given and nothing else', () => {
    expect(() =>
      assertFieldsFilled({ a: 'x', b: 1 }, ['a', 'b']),
    ).not.toThrow();
    expect(
      thrown(() => assertFieldsFilled({ a: '', b: null, c: '' }, ['a', 'b']))
        .details,
    ).toEqual([{ field: 'a' }, { field: 'b' }]);
  });
});

describe('data that makes no sense (BR-27, AC-79)', () => {
  const sane = {
    decisionNumber: '22/QĐ-ĐTTH',
    decisionDate: day('2026-12-01'),
    receivedOn: day('2026-11-01'),
    occurredOn: day('2026-10-01'),
    accusedBirthYears: [1980, null, undefined],
  };

  it('a sane set passes, and so does an empty one', () => {
    expect(() => assertSanity(sane, { today: TODAY })).not.toThrow();
    expect(() => assertSanity({}, { today: TODAY })).not.toThrow();
  });

  describe('the decision date is not in the future, by the day in Việt Nam', () => {
    it('today is allowed, tomorrow is not', () => {
      expect(() =>
        assertSanity({ decisionDate: day('2026-12-11') }, { today: TODAY }),
      ).not.toThrow();
      expect(
        thrown(() =>
          assertSanity({ decisionDate: day('2026-12-12') }, { today: TODAY }),
        ),
      ).toEqual({
        code: STAY_ERROR.DECISION_DATE_IN_FUTURE,
        details: [{ field: 'decisionDate' }],
      });
    });

    it('the day turns at midnight in Việt Nam, not at midnight UTC', () => {
      const lastSecond = new Date('2026-12-11T16:59:59.000Z'); // 23:59:59 on 11/12 in Việt Nam
      const firstSecond = new Date('2026-12-11T17:00:00.000Z'); // 00:00:00 on 12/12 in Việt Nam
      expect(
        thrown(() =>
          assertSanity(
            { decisionDate: day('2026-12-12') },
            { today: lastSecond },
          ),
        ).code,
      ).toBe(STAY_ERROR.DECISION_DATE_IN_FUTURE);
      expect(() =>
        assertSanity(
          { decisionDate: day('2026-12-12') },
          { today: firstSecond },
        ),
      ).not.toThrow();
    });

    it('is also what a restoration decision date is held to, named by the field the caller gives', () => {
      expect(() =>
        assertDecisionDateNotFuture(
          'restoreDecisionDate',
          day('2026-12-11'),
          TODAY,
        ),
      ).not.toThrow();
      expect(() =>
        assertDecisionDateNotFuture('restoreDecisionDate', null, TODAY),
      ).not.toThrow();
      expect(
        thrown(() =>
          assertDecisionDateNotFuture(
            'restoreDecisionDate',
            day('2026-12-12'),
            TODAY,
          ),
        ).details,
      ).toEqual([{ field: 'restoreDecisionDate' }]);
    });
  });

  describe('the decision date is not before the receipt date', () => {
    it('the same day is allowed, the day before is not', () => {
      expect(() =>
        assertSanity(
          { decisionDate: day('2026-11-01'), receivedOn: day('2026-11-01') },
          { today: TODAY },
        ),
      ).not.toThrow();
      expect(
        thrown(() =>
          assertSanity(
            { decisionDate: day('2026-10-31'), receivedOn: day('2026-11-01') },
            { today: TODAY },
          ),
        ),
      ).toEqual({
        code: STAY_ERROR.DECISION_DATE_BEFORE_RECEIPT,
        details: [{ field: 'decisionDate' }],
      });
    });

    it('is not asked when either date is missing', () => {
      expect(() =>
        assertSanity({ decisionDate: day('1999-01-01') }, { today: TODAY }),
      ).not.toThrow();
      expect(() =>
        assertSanity({ receivedOn: day('2026-12-11') }, { today: TODAY }),
      ).not.toThrow();
    });
  });

  describe('the offence is not dated after the receipt', () => {
    it('the same day is allowed, the day after is not', () => {
      expect(() =>
        assertSanity(
          { occurredOn: day('2026-11-01'), receivedOn: day('2026-11-01') },
          { today: TODAY },
        ),
      ).not.toThrow();
      expect(
        thrown(() =>
          assertSanity(
            { occurredOn: day('2026-11-02'), receivedOn: day('2026-11-01') },
            { today: TODAY },
          ),
        ),
      ).toEqual({
        code: STAY_ERROR.OCCURRED_AFTER_RECEIPT,
        details: [{ field: 'occurredOn' }],
      });
    });

    it('is not asked when either date is missing', () => {
      expect(() =>
        assertSanity({ occurredOn: day('2026-12-11') }, { today: TODAY }),
      ).not.toThrow();
      expect(() =>
        assertSanity({ receivedOn: day('2026-01-01') }, { today: TODAY }),
      ).not.toThrow();
    });
  });

  describe('the birth year of an accused person is from 1900 to this year', () => {
    it('the bounds themselves are allowed; one outside is refused with its position', () => {
      expect(BIRTH_YEAR_MIN).toBe(1900);
      expect(() =>
        assertSanity({ accusedBirthYears: [1900, 2026] }, { today: TODAY }),
      ).not.toThrow();
      expect(
        thrown(() =>
          assertSanity({ accusedBirthYears: [1980, 1899] }, { today: TODAY }),
        ),
      ).toEqual({
        code: STAY_ERROR.BIRTH_YEAR_OUT_OF_RANGE,
        details: [{ field: 'birthYear', position: 2 }],
      });
      expect(
        thrown(() =>
          assertSanity({ accusedBirthYears: [2027] }, { today: TODAY }),
        ).details,
      ).toEqual([{ field: 'birthYear', position: 1 }]);
    });

    it('this year is the year in Việt Nam: after midnight on New Year there the new year is allowed', () => {
      const newYear = new Date('2026-12-31T17:00:00.000Z'); // 00:00 on 01/01/2027 in Việt Nam
      expect(() =>
        assertSanity({ accusedBirthYears: [2027] }, { today: newYear }),
      ).not.toThrow();
      expect(
        thrown(() =>
          assertSanity({ accusedBirthYears: [2028] }, { today: newYear }),
        ).code,
      ).toBe(STAY_ERROR.BIRTH_YEAR_OUT_OF_RANGE);
    });

    it('a year that is not a whole number is refused, an absent one is not asked', () => {
      for (const bad of [1990.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(
          thrown(() =>
            assertSanity({ accusedBirthYears: [bad] }, { today: TODAY }),
          ).code,
        ).toBe(STAY_ERROR.BIRTH_YEAR_OUT_OF_RANGE);
      }
      expect(() =>
        assertSanity(
          { accusedBirthYears: [null, undefined] },
          { today: TODAY },
        ),
      ).not.toThrow();
    });
  });

  describe('the decision number is at most 50 characters', () => {
    it('50 is allowed, 51 is not', () => {
      expect(DECISION_NUMBER_MAX_LENGTH).toBe(50);
      expect(() =>
        assertSanity({ decisionNumber: 'a'.repeat(50) }, { today: TODAY }),
      ).not.toThrow();
      expect(
        thrown(() =>
          assertSanity({ decisionNumber: 'a'.repeat(51) }, { today: TODAY }),
        ),
      ).toEqual({
        code: STAY_ERROR.DECISION_NUMBER_TOO_LONG,
        details: [{ field: 'decisionNumber' }],
      });
    });

    it('counts characters as a person reads them: the spaces around the number do not count, a letter with marks is one', () => {
      expect(() =>
        assertSanity(
          { decisionNumber: `  ${'a'.repeat(50)}  ` },
          { today: TODAY },
        ),
      ).not.toThrow();
      expect(() =>
        assertSanity({ decisionNumber: 'Đ'.repeat(50) }, { today: TODAY }),
      ).not.toThrow();
      expect(() =>
        assertSanity({ decisionNumber: 'ệ'.repeat(50) }, { today: TODAY }),
      ).not.toThrow();
      expect(() =>
        assertSanity({ decisionNumber: 'ệ'.repeat(50) }, { today: TODAY }),
      ).not.toThrow();
      expect(() =>
        assertSanity({ decisionNumber: '😀'.repeat(50) }, { today: TODAY }),
      ).not.toThrow();
      expect(
        thrown(() =>
          assertSanity({ decisionNumber: '😀'.repeat(51) }, { today: TODAY }),
        ).code,
      ).toBe(STAY_ERROR.DECISION_NUMBER_TOO_LONG);
    });

    it('a missing number is not asked here (the required-cell rule does that)', () => {
      expect(() =>
        assertSanity({ decisionNumber: null }, { today: TODAY }),
      ).not.toThrow();
    });
  });

  describe('a date that is not a date is refused, never compared', () => {
    it('names the field', () => {
      for (const field of [
        'decisionDate',
        'receivedOn',
        'occurredOn',
      ] as const) {
        expect(
          thrown(() =>
            assertSanity({ [field]: new Date('nonsense') }, { today: TODAY }),
          ),
        ).toEqual({
          code: STAY_ERROR.DATE_INVALID,
          details: [{ field }],
        });
      }
    });

    it('is also refused in the restoration date check', () => {
      expect(
        thrown(() =>
          assertDecisionDateNotFuture(
            'restoreDecisionDate',
            new Date('x'),
            TODAY,
          ),
        ).details,
      ).toEqual([{ field: 'restoreDecisionDate' }]);
    });
  });

  it('the first thing wrong is the one reported, in the order of the form', () => {
    expect(
      thrown(() =>
        assertSanity(
          {
            decisionNumber: 'a'.repeat(51),
            decisionDate: day('2026-12-12'),
            receivedOn: day('2027-01-01'),
            accusedBirthYears: [1800],
          },
          { today: TODAY },
        ),
      ).code,
    ).toBe(STAY_ERROR.DECISION_NUMBER_TOO_LONG);
    expect(
      thrown(() =>
        assertSanity(
          {
            decisionDate: day('2026-12-12'),
            receivedOn: day('2027-01-01'),
            accusedBirthYears: [1800],
          },
          { today: TODAY },
        ),
      ).code,
    ).toBe(STAY_ERROR.DECISION_DATE_IN_FUTURE);
  });

  describe('editing a flagged entry asks only about what was just changed', () => {
    const bad = {
      decisionNumber: 'a'.repeat(60),
      decisionDate: day('2026-12-12'),
      receivedOn: day('2027-01-01'),
      occurredOn: day('2027-02-01'),
      accusedBirthYears: [1800],
    };

    it('nothing changed asks nothing', () => {
      expect(() =>
        assertSanity(bad, { today: TODAY, changed: [] }),
      ).not.toThrow();
    });

    it('each changed field brings back the checks it is in', () => {
      expect(
        thrown(() =>
          assertSanity(bad, { today: TODAY, changed: ['decisionNumber'] }),
        ).code,
      ).toBe(STAY_ERROR.DECISION_NUMBER_TOO_LONG);
      expect(
        thrown(() =>
          assertSanity(bad, { today: TODAY, changed: ['decisionDate'] }),
        ).code,
      ).toBe(STAY_ERROR.DECISION_DATE_IN_FUTURE);
      expect(
        thrown(() =>
          assertSanity(bad, { today: TODAY, changed: ['occurredOn'] }),
        ).code,
      ).toBe(STAY_ERROR.OCCURRED_AFTER_RECEIPT);
      expect(
        thrown(() =>
          assertSanity(bad, { today: TODAY, changed: ['receivedOn'] }),
        ).code,
      ).toBe(STAY_ERROR.DECISION_DATE_BEFORE_RECEIPT);
      expect(
        thrown(() => assertSanity(bad, { today: TODAY, changed: ['accused'] }))
          .code,
      ).toBe(STAY_ERROR.BIRTH_YEAR_OUT_OF_RANGE);
    });

    it('an unreadable date that was not touched is not read', () => {
      expect(() =>
        assertSanity(
          { decisionDate: new Date('x') },
          { today: TODAY, changed: ['occurredOn'] },
        ),
      ).not.toThrow();
    });
  });

  describe('a code of a directory that does not exist (AC-79)', () => {
    it('is refused with the field; a known one, or none, passes', () => {
      expect(() =>
        assertKnownDirectoryEntry('fileStatusId', 'a', new Set(['a', 'b'])),
      ).not.toThrow();
      expect(() =>
        assertKnownDirectoryEntry('fileStatusId', 'a', ['a']),
      ).not.toThrow();
      expect(() =>
        assertKnownDirectoryEntry('fileStatusId', null, new Set()),
      ).not.toThrow();
      expect(() =>
        assertKnownDirectoryEntry('fileStatusId', undefined, new Set()),
      ).not.toThrow();
      expect(
        thrown(() =>
          assertKnownDirectoryEntry('fileStatusId', 'zzz', new Set(['a'])),
        ),
      ).toEqual({
        code: STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN,
        details: [{ field: 'fileStatusId' }],
      });
      expect(
        thrown(() =>
          assertKnownDirectoryEntry('resolutionResultId', 'zzz', ['a']),
        ).code,
      ).toBe(STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN);
    });
  });
});

describe('the key two entries are duplicates by (BR-15, AC-61)', () => {
  const key = (over: Partial<Parameters<typeof duplicateKey>[0]> = {}) =>
    duplicateKey({
      register: SUSPENSION,
      recordKind: INCIDENT,
      decisionNumber: '22/QĐ',
      decisionDate: day('2026-12-01'),
      assignedTeamId: 'team-1',
      ...over,
    });

  it('the decision number is compared without white space and without regard to case', () => {
    expect(key({ decisionNumber: ' 22/qđ ' })).toBe(
      key({ decisionNumber: '22/QĐ' }),
    );
    expect(key({ decisionNumber: '22 / QĐ' })).toBe(
      key({ decisionNumber: '22/QĐ' }),
    );
    expect(key({ decisionNumber: '22/\tQĐ\n' })).toBe(
      key({ decisionNumber: '22/QĐ' }),
    );
    expect(key({ decisionNumber: '1949a/qđ-đtth' })).toBe(
      key({ decisionNumber: '1949A/QĐ-ĐTTH' }),
    );
  });

  it('the marks of Vietnamese are not folded: a number with another mark, or none, is another number', () => {
    expect(key({ decisionNumber: '22/QD' })).not.toBe(
      key({ decisionNumber: '22/QĐ' }),
    );
    expect(key({ decisionNumber: '22/qd' })).not.toBe(
      key({ decisionNumber: '22/QĐ' }),
    );
    expect(key({ decisionNumber: 'số 1' })).not.toBe(
      key({ decisionNumber: 'so 1' }),
    );
  });

  it('the same letter written composed or decomposed is the same letter', () => {
    expect(key({ decisionNumber: 'Đệ' })).toBe(key({ decisionNumber: 'Đệ' }));
    expect(decisionNumberKey('ệ')).toBe(decisionNumberKey('ệ'));
  });

  it('two numbers that differ in what is inside are different, and the key cannot be confused by a separator', () => {
    expect(key({ decisionNumber: '22/QĐ' })).not.toBe(
      key({ decisionNumber: '23/QĐ' }),
    );
    expect(key({ decisionNumber: 'a|b', assignedTeamId: 'c' })).not.toBe(
      key({ decisionNumber: 'a', assignedTeamId: 'b|c' }),
    );
  });

  it('the register, the kind of record, the decision date and the unit each make another key', () => {
    expect(key({ register: DISCONTINUATION })).not.toBe(key());
    expect(key({ recordKind: CASE })).not.toBe(key());
    expect(key({ decisionDate: day('2026-12-02') })).not.toBe(key());
    expect(key({ assignedTeamId: 'team-2' })).not.toBe(key());
  });

  it('the date is the day, whatever the time of day it was written with', () => {
    expect(key({ decisionDate: new Date('2026-12-01T05:00:00.000Z') })).toBe(
      key({ decisionDate: day('2026-12-01') }),
    );
  });

  it('a row without a decision number has no key and is never a duplicate', () => {
    for (const decisionNumber of [null, undefined, '', '   '])
      expect(key({ decisionNumber })).toBeNull();
  });

  it('a missing date or unit is a part of the key as nothing, so two rows that miss it alike are alike', () => {
    expect(key({ decisionDate: null, assignedTeamId: null })).toBe(
      key({ decisionDate: undefined, assignedTeamId: undefined }),
    );
    expect(key({ decisionDate: null })).not.toBe(key());
    expect(key({ assignedTeamId: null })).not.toBe(key());
  });

  it('a date that is not a date is refused, not keyed', () => {
    expect(thrown(() => key({ decisionDate: new Date('x') })).details).toEqual([
      { field: 'decisionDate' },
    ]);
  });
});

describe('"Lần thứ" of an entry (BR-07, AC-31)', () => {
  it('the first suspension of a record is 1', () => {
    expect(nextSequenceNo({ recordCounter: 0, existingEntries: 0 })).toBe(1);
    expect(nextSequenceNo({ recordCounter: null, existingEntries: 0 })).toBe(1);
    expect(
      nextSequenceNo({ recordCounter: undefined, existingEntries: 0 }),
    ).toBe(1);
  });

  it('the second after a restoration is 2: the column and the entries agree', () => {
    expect(nextSequenceNo({ recordCounter: 1, existingEntries: 1 })).toBe(2);
  });

  it('is one more than the greater of the column on the record and the entries it has', () => {
    expect(nextSequenceNo({ recordCounter: 3, existingEntries: 1 })).toBe(4);
    expect(nextSequenceNo({ recordCounter: 1, existingEntries: 3 })).toBe(4);
    expect(nextSequenceNo({ recordCounter: null, existingEntries: 2 })).toBe(3);
  });

  it('refuses counts that cannot be: negative, fractional, not a number', () => {
    for (const bad of [-1, 1.5, Number.NaN]) {
      expect(() =>
        nextSequenceNo({ recordCounter: bad, existingEntries: 0 }),
      ).toThrow(RangeError);
      expect(() =>
        nextSequenceNo({ recordCounter: 0, existingEntries: bad }),
      ).toThrow(RangeError);
    }
  });

  it('an entry loaded from legacy data takes the column as it is, 1 at least', () => {
    expect(legacySequenceNo(null)).toBe(1);
    expect(legacySequenceNo(undefined)).toBe(1);
    expect(legacySequenceNo(0)).toBe(1);
    expect(legacySequenceNo(1)).toBe(1);
    expect(legacySequenceNo(4)).toBe(4);
    expect(() => legacySequenceNo(-2)).toThrow(RangeError);
  });

  it('the column on the record never goes down', () => {
    expect(counterAfterOpening(null, 1)).toBe(1);
    expect(counterAfterOpening(0, 2)).toBe(2);
    expect(counterAfterOpening(1, 2)).toBe(2);
    expect(counterAfterOpening(5, 2)).toBe(5);
    expect(counterAfterOpening(5, 5)).toBe(5);
  });
});
