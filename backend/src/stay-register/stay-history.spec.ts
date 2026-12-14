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

  it('carries only the identifiers of a merge, never a name or a text', () => {
    const shown = presentHistoryRow(
      row({
        kind: 'MERGE',
        newValue: {
          role: 'KEPT',
          otherEntryCode: 'TDC-1',
          fullName: 'Name',
          content: 'text',
        },
      }),
      none,
    );
    expect(shown.newValue).toEqual({ role: 'KEPT', otherEntryCode: 'TDC-1' });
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
