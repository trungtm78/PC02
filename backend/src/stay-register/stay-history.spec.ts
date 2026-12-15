import { STAY_CHANGE_KIND } from './stay-register.codes';
import { presentHistoryRow, type StayChangeRow } from './stay-history';

const AT = new Date('2084-03-10T03:00:00.000Z');
const BY = { id: 'u1', firstName: 'An', lastName: 'Nguyen', username: 'an' };

const row = (over: Partial<StayChangeRow>): StayChangeRow => ({
  id: 'c1',
  kind: STAY_CHANGE_KIND.UPDATE,
  field: null,
  oldValue: null,
  newValue: null,
  reason: null,
  changedAt: AT,
  changedBy: BY,
  ...over,
});

const none = () => false;
const hides =
  (...cells: string[]) =>
  (cell: string) =>
    cells.includes(cell);

describe('presentHistoryRow (AC-21, AC-78)', () => {
  it('gives the kind, the time, the person and the values of a change as they were written', () => {
    expect(
      presentHistoryRow(
        row({
          field: 'decisionNumber',
          oldValue: '12/QĐ',
          newValue: '13/QĐ',
        }),
        none,
      ),
    ).toEqual({
      id: 'c1',
      kind: 'UPDATE',
      at: AT,
      by: BY,
      field: 'decisionNumber',
      oldValue: '12/QĐ',
      newValue: '13/QĐ',
      reason: null,
      restricted: false,
    });
  });

  it('keeps the reason of a limitation change', () => {
    const shown = presentHistoryRow(
      row({
        field: 'limitationEndsOn',
        oldValue: '2090-01-01',
        newValue: '2091-02-02',
        reason: 'Corrected after the expert report',
      }),
      none,
    );
    expect(shown).toMatchObject({
      reason: 'Corrected after the expert report',
      restricted: false,
    });
  });

  it('blanks the values and the reason of a cell the person may not read, and says so', () => {
    const shown = presentHistoryRow(
      row({
        field: 'limitationEndsOn',
        oldValue: '2090-01-01',
        newValue: '2091-02-02',
        reason: 'secret reason',
      }),
      hides('limitationEndsOn'),
    );
    expect(shown).toMatchObject({
      field: 'limitationEndsOn',
      oldValue: null,
      newValue: null,
      reason: null,
      restricted: true,
    });
  });

  it('blanks the cells of a record of the expiry that the person may not read, and keeps the rest', () => {
    const shown = presentHistoryRow(
      row({
        kind: STAY_CHANGE_KIND.CONFIRM_EXPIRY,
        oldValue: { expiryConfirmed: false, expiryDecisionNumber: null },
        newValue: {
          expiryConfirmed: true,
          expiryDecisionNumber: '99/QĐ-HTH',
          expiryReason: 'why',
        },
      }),
      hides('expiryDecisionNumber', 'expiryReason'),
    );
    expect(shown.newValue).toEqual({
      expiryConfirmed: true,
      expiryDecisionNumber: null,
      expiryReason: null,
    });
    expect(shown.restricted).toBe(true);
    expect(JSON.stringify(shown)).not.toContain('99/QĐ-HTH');
  });

  it('never carries the name or the year of an accused an import added (AC-78)', () => {
    const shown = presentHistoryRow(
      row({
        kind: STAY_CHANGE_KIND.ACCUSED_ADDED_BY_IMPORT,
        newValue: {
          fullName: 'Tran Van Secret',
          birthYear: 1980,
          importBatchId: 'b1',
        },
      }),
      none,
    );
    expect(shown.newValue).toEqual({ importBatchId: 'b1' });
    expect(JSON.stringify(shown)).not.toContain('Secret');
    expect(JSON.stringify(shown)).not.toContain('1980');
  });

  it('keeps the counts of a saved list of accused', () => {
    const counts = { count: 3, added: 1, edited: 1, removed: 0, moved: 1 };
    expect(
      presentHistoryRow(
        row({ kind: STAY_CHANGE_KIND.ACCUSED_UPDATED, newValue: counts }),
        none,
      ).newValue,
    ).toEqual(counts);
  });

  describe('the rows the merge and the attachment write (the shapes of StayLinkService)', () => {
    const merged = (role: 'TARGET' | 'SOURCE') =>
      row({
        kind: STAY_CHANGE_KIND.MERGE,
        newValue:
          role === 'TARGET'
            ? {
                role,
                entryId: 'e2',
                code: 'TDC-2',
                fields: ['decisionNumber', 'missingDecision'],
                accusedAdded: 2,
              }
            : { role, status: 'MERGED', entryId: 'e1', code: 'TDC-1' },
      });

    it('names the entry merged in, and what was copied by count, only to a reader who was given its id; never the cells', () => {
      expect(
        presentHistoryRow(merged('TARGET'), none, new Set(), new Set(['e2']))
          .newValue,
      ).toEqual({
        role: 'TARGET',
        entryId: 'e2',
        code: 'TDC-2',
        accusedAdded: 2,
      });
      expect(
        presentHistoryRow(merged('SOURCE'), none, new Set(), new Set(['e1']))
          .newValue,
      ).toEqual({
        role: 'SOURCE',
        status: 'MERGED',
        entryId: 'e1',
        code: 'TDC-1',
      });
    });

    it('does not name an entry the reader may not read: the role and the count stay, the id and the code go', () => {
      const shown = presentHistoryRow(merged('TARGET'), none);
      expect(shown.newValue).toEqual({ role: 'TARGET', accusedAdded: 2 });
      expect(JSON.stringify(shown)).not.toContain('TDC-2');
    });

    it('never carries a name or a text of a merge', () => {
      const shown = presentHistoryRow(
        row({
          kind: STAY_CHANGE_KIND.MERGE,
          newValue: {
            role: 'TARGET',
            entryId: 'e2',
            code: 'TDC-2',
            fullName: 'Name',
            content: 'text',
          },
        }),
        none,
        new Set(),
        new Set(['e2']),
      );
      expect(shown.newValue).toEqual({
        role: 'TARGET',
        entryId: 'e2',
        code: 'TDC-2',
      });
    });

    const attached = row({
      kind: STAY_CHANGE_KIND.ATTACH,
      newValue: {
        recordKind: 'CASE',
        recordId: 'r1',
        recordCode: 'VA-1',
        previousStatus: 'DANG_DIEU_TRA',
        recordLimitationEndsOn: '2034-01-02',
        requestKey: 'key-1',
      },
    });

    it('names the record an entry was attached to, with its code, and never the limitation date nor the request key', () => {
      expect(presentHistoryRow(attached, none).newValue).toEqual({
        recordKind: 'CASE',
        recordId: 'r1',
        recordCode: 'VA-1',
        previousStatus: 'DANG_DIEU_TRA',
      });
    });

    it('does not name the code of a record the case policy hides from the reader', () => {
      const shown = presentHistoryRow(attached, hides('sourceCode'));
      expect(shown.newValue).toEqual({
        recordKind: 'CASE',
        recordId: 'r1',
        recordCode: null,
        previousStatus: 'DANG_DIEU_TRA',
      });
      expect(shown.restricted).toBe(true);
    });
  });

  describe('values computed from a cell the reader may not read (BR-18)', () => {
    const flag = (field: string, oldValue: unknown, newValue: unknown) =>
      row({ field, oldValue, newValue, reason: 'because' });

    it.each([
      ['missingDecision', 'decisionNumber', true, false],
      ['missingInfo', 'decisionNumber', true, false],
      ['missingInfo', 'content', true, false],
      ['officerUnassigned', 'custodyOfficerId', false, true],
      ['limitationMode', 'limitationEndsOn', 'PROVISIONAL', 'BY_OCCURRENCE'],
    ])(
      'blanks the change of %s when the reader may not read %s, and says so',
      (field, hidden, oldValue, newValue) => {
        const shown = presentHistoryRow(
          flag(field, oldValue, newValue),
          hides(hidden),
        );
        expect(shown).toMatchObject({
          field,
          oldValue: null,
          newValue: null,
          reason: null,
          restricted: true,
        });
      },
    );

    it('keeps the change of a flag when none of the cells it is computed from is hidden', () => {
      expect(
        presentHistoryRow(
          flag('missingDecision', true, false),
          hides('limitationEndsOn'),
        ),
      ).toMatchObject({ oldValue: true, newValue: false, restricted: false });
    });

    it('blanks a derived flag inside a record as well', () => {
      const shown = presentHistoryRow(
        row({
          kind: STAY_CHANGE_KIND.CONFIRM_EXPIRY,
          newValue: { expiryConfirmed: true, missingDecision: false },
        }),
        hides('decisionNumber'),
      );
      expect(shown.newValue).toEqual({
        expiryConfirmed: true,
        missingDecision: null,
      });
      expect(shown.restricted).toBe(true);
    });
  });

  describe('duplicateOf of a new entry (BR-18)', () => {
    const created = (duplicateOf: unknown) =>
      row({
        kind: STAY_CHANGE_KIND.CREATE,
        newValue: {
          source: 'MANUAL',
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          duplicateOf,
        },
      });

    it('names no entry unless the reader was given its id', () => {
      expect(presentHistoryRow(created(['e1', 'e2']), none).newValue).toEqual({
        source: 'MANUAL',
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
      });
    });

    it('names only the entries the reader was given, and drops the key when none is left', () => {
      expect(
        presentHistoryRow(created(['e1', 'e2']), none, new Set(['e2']))
          .newValue,
      ).toMatchObject({ duplicateOf: ['e2'] });
      expect(
        presentHistoryRow(created(['e1']), none, new Set(['e9'])).newValue,
      ).not.toHaveProperty('duplicateOf');
      expect(
        presentHistoryRow(created('e1'), none, new Set(['e1'])).newValue,
      ).not.toHaveProperty('duplicateOf');
    });
  });
});

describe('presentHistoryRow: rows that name another entry (I1, BR-18)', () => {
  it('names the other side of an un-merge only to who reads it, and never the cells', () => {
    const unmerged = row({
      kind: STAY_CHANGE_KIND.UNMERGE,
      newValue: {
        role: 'TARGET',
        entryId: 'e2',
        code: 'TDC-2',
        fields: ['note'],
        accusedRemoved: 1,
      },
    });
    expect(presentHistoryRow(unmerged, none).newValue).toEqual({
      role: 'TARGET',
      accusedRemoved: 1,
    });
    expect(
      presentHistoryRow(unmerged, none, new Set(), new Set(['e2'])).newValue,
    ).toEqual({
      role: 'TARGET',
      entryId: 'e2',
      code: 'TDC-2',
      accusedRemoved: 1,
    });
  });

  it.each([
    STAY_CHANGE_KIND.MOVE_TO_DISCONTINUATION,
    STAY_CHANGE_KIND.RECORD_EXPIRY,
  ])(
    'names the continuation of a %s row only to who reads that entry',
    (kind) => {
      const ended = row({
        kind,
        newValue: {
          status: 'MOVED_TO_DISCONTINUATION',
          continuedById: 'd1',
          continuedByCode: 'DC-1',
        },
      });
      expect(presentHistoryRow(ended, none).newValue).toEqual({
        status: 'MOVED_TO_DISCONTINUATION',
      });
      expect(
        presentHistoryRow(ended, none, new Set(), new Set(['d1'])).newValue,
      ).toEqual({
        status: 'MOVED_TO_DISCONTINUATION',
        continuedById: 'd1',
        continuedByCode: 'DC-1',
      });
    },
  );

  it('names the entry a continuation continues only to who reads it', () => {
    const created = row({
      kind: STAY_CHANGE_KIND.CREATE,
      newValue: { source: 'FROM_CASE', previousEntryId: 'e1' },
    });
    expect(presentHistoryRow(created, none).newValue).toEqual({
      source: 'FROM_CASE',
    });
    expect(
      presentHistoryRow(created, none, new Set(), new Set(['e1'])).newValue,
    ).toEqual({ source: 'FROM_CASE', previousEntryId: 'e1' });
  });

  it('names a continuation that was removed only when the reader may be told of that register', () => {
    const undone = row({
      kind: STAY_CHANGE_KIND.UNDO_EXPIRY,
      newValue: { status: 'ACTIVE', removedContinuationCode: 'DC-9' },
    });
    expect(presentHistoryRow(undone, none).newValue).toEqual({
      status: 'ACTIVE',
    });
    expect(
      presentHistoryRow(undone, none, new Set(), new Set(), true).newValue,
    ).toEqual({ status: 'ACTIVE', removedContinuationCode: 'DC-9' });
  });
});
