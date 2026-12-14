import { ForbiddenException } from '@nestjs/common';
import { StayRuleError } from './stay-errors';
import { STAY_ERROR } from './stay-register.codes';
import {
  planAccused,
  type SentAccused,
  type StoredAccused,
} from './stay-accused';

/**
 * The plan of a save of the accused list (AC-19): which rows are added, edited, removed or moved, from the list stored
 * and the list the form sent. Pure: nothing is read or written here.
 *
 * Expected values come from the SPEC: a row without an id is a new person; a row with the id of a stored one is that
 * person; a stored row the form no longer sends is removed; the order of the list sent is the order stored; the name is
 * required; the birth year is 1900 to this year.
 */
const TODAY = new Date('2084-12-31T03:00:00.000Z');
const ENTRY = { updatedAt: new Date('2084-12-01T00:00:00.000Z') };
const NONE = new Set<never>();

const stored = (
  over: Partial<StoredAccused> & { id: string },
): StoredAccused => ({
  fullName: 'Nguyen Van A',
  birthYear: 1980,
  prosecutionDecisionNumber: '12/QĐ-KT',
  prosecutionDecisionDate: new Date('2084-02-01T00:00:00.000Z'),
  stayDecisionNumber: '7/QĐ-TĐC',
  stayDecisionDate: new Date('2084-03-01T00:00:00.000Z'),
  subjectId: null,
  position: 1,
  ...over,
});

/** The row as the form sends it back unchanged. */
const echo = (row: StoredAccused): SentAccused => ({
  id: row.id,
  fullName: row.fullName,
  birthYear: row.birthYear,
  prosecutionDecisionNumber: row.prosecutionDecisionNumber,
  prosecutionDecisionDate: row.prosecutionDecisionDate
    ?.toISOString()
    .slice(0, 10),
  stayDecisionNumber: row.stayDecisionNumber,
  stayDecisionDate: row.stayDecisionDate?.toISOString().slice(0, 10),
  subjectId: row.subjectId,
});

const refusedWith = (run: () => unknown): StayRuleError => {
  try {
    run();
  } catch (error) {
    if (error instanceof StayRuleError) return error;
    throw error;
  }
  throw new Error('expected a refusal');
};

describe('planAccused', () => {
  const a = stored({ id: 'a', position: 1 });
  const b = stored({ id: 'b', position: 2, fullName: 'Tran Thi B' });

  it('changes nothing when the list comes back as it was read', () => {
    const plan = planAccused(ENTRY, [a, b], [echo(a), echo(b)], NONE, TODAY);
    expect(plan.changed).toBe(false);
    expect(plan.create).toEqual([]);
    expect(plan.update).toEqual([]);
    expect(plan.remove).toEqual([]);
  });

  it('adds a row without an id at its place in the list, trimmed, with the day as a date', () => {
    const plan = planAccused(
      ENTRY,
      [a],
      [
        echo(a),
        {
          fullName: '  Le Van C  ',
          birthYear: 1990,
          prosecutionDecisionNumber: ' 5/QĐ ',
          prosecutionDecisionDate: '2084-04-05',
        },
      ],
      NONE,
      TODAY,
    );
    expect(plan.changed).toBe(true);
    expect(plan.create).toEqual([
      {
        position: 2,
        data: {
          fullName: 'Le Van C',
          birthYear: 1990,
          prosecutionDecisionNumber: '5/QĐ',
          prosecutionDecisionDate: new Date('2084-04-05T00:00:00.000Z'),
          stayDecisionNumber: null,
          stayDecisionDate: null,
          subjectId: null,
        },
      },
    ]);
    expect(plan.counts).toEqual({
      added: 1,
      edited: 0,
      removed: 0,
      moved: false,
    });
  });

  it('edits only the cells that differ, one update per changed row', () => {
    const plan = planAccused(
      ENTRY,
      [a, b],
      [echo(a), { ...echo(b), fullName: 'Tran Thi Bich', birthYear: null }],
      NONE,
      TODAY,
    );
    expect(plan.update).toEqual([
      {
        id: 'b',
        position: 2,
        data: { fullName: 'Tran Thi Bich', birthYear: null },
      },
    ]);
    expect(plan.counts).toEqual({
      added: 0,
      edited: 1,
      removed: 0,
      moved: false,
    });
  });

  it('removes a stored row the form no longer sends and renumbers the rest', () => {
    const plan = planAccused(ENTRY, [a, b], [echo(b)], NONE, TODAY);
    expect(plan.remove).toEqual(['a']);
    expect(plan.update).toEqual([{ id: 'b', position: 1, data: {} }]);
    expect(plan.counts).toEqual({
      added: 0,
      edited: 0,
      removed: 1,
      moved: true,
    });
  });

  it('keeps the order of the list sent: swapping two rows moves both', () => {
    const plan = planAccused(ENTRY, [a, b], [echo(b), echo(a)], NONE, TODAY);
    expect(plan.changed).toBe(true);
    expect(plan.update.map((u) => [u.id, u.position])).toEqual([
      ['b', 1],
      ['a', 2],
    ]);
    expect(plan.counts.moved).toBe(true);
    expect(plan.counts.edited).toBe(0);
  });

  it('an empty list is allowed: nobody accused yet (E-13) removes every row', () => {
    const plan = planAccused(ENTRY, [a, b], [], NONE, TODAY);
    expect(plan.remove).toEqual(['a', 'b']);
    expect(plan.counts.removed).toBe(2);
  });

  it('a name is required, trimmed first', () => {
    const error = refusedWith(() =>
      planAccused(ENTRY, [], [{ fullName: '   ' }], NONE, TODAY),
    );
    expect(error.code).toBe(STAY_ERROR.REQUIRED_FIELD_MISSING);
    expect(error.getResponse()).toMatchObject({
      details: [{ field: 'fullName' }],
    });
  });

  it('refuses a birth year before 1900 or after this year, naming the row (counted from 1)', () => {
    for (const birthYear of [1899, 2085]) {
      const error = refusedWith(() =>
        planAccused(
          ENTRY,
          [a],
          [echo(a), { fullName: 'X', birthYear }],
          NONE,
          TODAY,
        ),
      );
      expect(error.code).toBe(STAY_ERROR.BIRTH_YEAR_OUT_OF_RANGE);
      expect(error.getResponse()).toMatchObject({
        details: [{ field: 'birthYear', position: 2 }],
      });
    }
  });

  it('takes the first and the last year of the range', () => {
    const plan = planAccused(
      ENTRY,
      [],
      [
        { fullName: 'X', birthYear: 1900 },
        { fullName: 'Y', birthYear: 2084 },
      ],
      NONE,
      TODAY,
    );
    expect(plan.create).toHaveLength(2);
  });

  it('a row that keeps an out-of-range year it already had is not refused for it (the year is not what changed)', () => {
    const old = stored({ id: 'o', birthYear: 1850 });
    const plan = planAccused(
      ENTRY,
      [old],
      [{ ...echo(old), fullName: 'Renamed' }],
      NONE,
      TODAY,
    );
    expect(plan.update).toEqual([
      { id: 'o', position: 1, data: { fullName: 'Renamed' } },
    ]);
  });

  it('an id the entry does not hold means the list changed under the person: 409 with the stamp stored now', () => {
    const error = refusedWith(() =>
      planAccused(ENTRY, [a], [{ id: 'gone', fullName: 'X' }], NONE, TODAY),
    );
    expect(error.code).toBe(STAY_ERROR.ENTRY_CHANGED);
    expect(error.getResponse()).toMatchObject({
      details: [{ updatedAt: ENTRY.updatedAt.toISOString() }],
    });
  });

  it('the same id twice in one list is the same refusal', () => {
    const error = refusedWith(() =>
      planAccused(ENTRY, [a], [echo(a), echo(a)], NONE, TODAY),
    );
    expect(error.code).toBe(STAY_ERROR.ENTRY_CHANGED);
  });

  describe('decision cells the person may not read (the case field policy)', () => {
    const hidden = new Set([
      'prosecutionDecisionNumber',
      'stayDecisionDate',
    ] as const);

    it('a blank sent for a hidden cell keeps what is stored: the person never saw it', () => {
      const plan = planAccused(
        ENTRY,
        [a],
        [
          {
            ...echo(a),
            prosecutionDecisionNumber: null,
            stayDecisionDate: null,
            fullName: 'Renamed',
          },
        ],
        hidden,
        TODAY,
      );
      expect(plan.update).toEqual([
        { id: 'a', position: 1, data: { fullName: 'Renamed' } },
      ]);
    });

    it('a value sent for a hidden cell is refused: 403', () => {
      expect(() =>
        planAccused(
          ENTRY,
          [a],
          [{ ...echo(a), prosecutionDecisionNumber: '99/QĐ' }],
          hidden,
          TODAY,
        ),
      ).toThrow(ForbiddenException);
    });

    it('a new row gets nothing in a hidden cell', () => {
      const plan = planAccused(
        ENTRY,
        [],
        [{ fullName: 'X', stayDecisionNumber: '1/QĐ' }],
        hidden,
        TODAY,
      );
      expect(plan.create[0].data).toMatchObject({
        prosecutionDecisionNumber: null,
        stayDecisionDate: null,
        stayDecisionNumber: '1/QĐ',
      });
    });
  });
});
