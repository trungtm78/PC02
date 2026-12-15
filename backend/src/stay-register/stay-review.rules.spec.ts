import { StayEntryStatus, StayRegisterKind } from '@prisma/client';
import { STAY_ERROR } from './stay-register.codes';
import {
  assertCorrectableReview,
  assertReviewDate,
  assertReviewOpen,
  correctedReviewIds,
  isReviewOverdue,
  latestValidReview,
  reviewOverdueCutoff,
  type ReviewedEntry,
  type StayReviewRow,
} from './stay-review.rules';

/**
 * The review of a register entry (SPEC L7, BR-13, BR-29, AC-52, AC-54, E-24), as pure functions. Expected dates come
 * from the SPEC: overdue when today is AFTER (the latest review that counts, else the decision date, else the day the
 * entry was created) plus the configured number of months.
 */
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const entry = (over: Partial<ReviewedEntry> = {}): ReviewedEntry => ({
  register: StayRegisterKind.SUSPENSION,
  status: StayEntryStatus.ACTIVE,
  decisionDate: day('2026-01-01'),
  createdAt: new Date('2026-01-02T03:00:00.000Z'),
  ...over,
});

const row = (
  id: string,
  reviewedOn: string,
  over: Partial<StayReviewRow> = {},
): StayReviewRow => ({
  id,
  reviewedOn: day(reviewedOn),
  createdAt: new Date(`${reviewedOn}T05:00:00.000Z`),
  correctsReviewId: null,
  ...over,
});

const refusedWith = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    const http = error as {
      getStatus(): number;
      getResponse(): { code: string; details: unknown[] };
    };
    return { status: http.getStatus(), ...http.getResponse() };
  }
  throw new Error('expected a refusal');
};

describe('isReviewOverdue (BR-13, AC-54)', () => {
  const overdue = (
    over: Partial<ReviewedEntry>,
    last: string | null,
    today: string,
    months = 1,
  ) =>
    isReviewOverdue(
      entry(over),
      last === null ? null : day(last),
      months,
      day(today),
    );

  it.each<[string, string, boolean]>([
    // reviewed 10/11 with a period of 1 month: not overdue on 10/12, overdue on 11/12.
    ['2026-11-10', '2026-12-10', false],
    ['2026-11-10', '2026-12-11', true],
    ['2026-11-11', '2026-12-11', false],
  ])('last review %s, today %s: overdue %s', (last, today, expected) => {
    expect(overdue({}, last, today)).toBe(expected);
  });

  it.each<[string, string, number, boolean]>([
    // End of month: 31/01 + 1 month is 28/02, never 03/03.
    ['2026-01-31', '2026-02-28', 1, false],
    ['2026-01-31', '2026-03-01', 1, true],
    // Leap year: 31/01/2028 + 1 month is 29/02/2028.
    ['2028-01-31', '2028-02-29', 1, false],
    ['2028-01-31', '2028-03-01', 1, true],
    // Across the end of the year.
    ['2026-12-15', '2027-01-15', 1, false],
    ['2026-12-15', '2027-01-16', 1, true],
    ['2026-11-30', '2027-02-28', 3, false],
    ['2026-11-30', '2027-03-01', 3, true],
  ])(
    'month arithmetic: from %s, today %s, %i month(s): overdue %s',
    (last, today, months, expected) => {
      expect(overdue({}, last, today, months)).toBe(expected);
    },
  );

  it('never reviewed: counted from the decision date', () => {
    const decided = { decisionDate: day('2026-11-10') };
    expect(overdue(decided, null, '2026-12-11')).toBe(true);
    expect(overdue(decided, null, '2026-12-10')).toBe(false);
  });

  it('never reviewed and no decision date: counted from the day in Việt Nam the entry was created (E-24)', () => {
    // 17:30 UTC on 10/11 is 00:30 on 11/11 in Việt Nam.
    const lateEvening = {
      decisionDate: null,
      createdAt: new Date('2026-11-10T17:30:00.000Z'),
    };
    expect(overdue(lateEvening, null, '2026-12-11')).toBe(false);
    expect(overdue(lateEvening, null, '2026-12-12')).toBe(true);
    const morning = {
      decisionDate: null,
      createdAt: new Date('2026-11-10T03:00:00.000Z'),
    };
    expect(overdue(morning, null, '2026-12-11')).toBe(true);
  });

  it('a review counts instead of an older decision date', () => {
    expect(overdue({}, '2026-12-01', '2026-12-11')).toBe(false);
  });

  it.each(
    Object.values(StayEntryStatus).filter((s) => s !== StayEntryStatus.ACTIVE),
  )('an entry that has ended (%s) has no flag (BR-29)', (status) => {
    expect(overdue({ status }, null, '2027-12-11')).toBe(false);
  });

  it('an entry of the discontinuation register has no flag', () => {
    expect(
      overdue(
        { register: StayRegisterKind.DISCONTINUATION },
        null,
        '2027-12-11',
      ),
    ).toBe(false);
  });
});

describe('which review rows count (BR-13)', () => {
  const good = row('good', '2026-09-10');
  const wrong = row('wrong', '2026-12-05');
  const correction = row('fix', '2026-12-11', { correctsReviewId: 'wrong' });

  it('the latest row by review date, whatever the order it was written in', () => {
    const backdated = row('old', '2026-08-01', {
      createdAt: new Date('2026-12-09T00:00:00.000Z'),
    });
    expect(latestValidReview([good, wrong, backdated])?.id).toBe('wrong');
  });

  it('two rows of the same day: the one written last', () => {
    const later = row('later', '2026-09-10', {
      createdAt: new Date('2026-09-10T09:00:00.000Z'),
    });
    expect(latestValidReview([later, good])?.id).toBe('later');
    expect(latestValidReview([good, later])?.id).toBe('later');
  });

  it('neither a corrected row nor the correction itself counts', () => {
    expect(latestValidReview([good, wrong, correction])?.id).toBe('good');
    expect([...correctedReviewIds([good, wrong, correction])]).toEqual([
      'wrong',
    ]);
  });

  it('no row that counts: nothing', () => {
    expect(latestValidReview([wrong, correction])).toBeNull();
    expect(latestValidReview([])).toBeNull();
  });
});

describe('the date of a review (AC-52)', () => {
  const decision = day('2026-03-03');
  const today = day('2026-12-11');

  it('accepts the decision date itself and today', () => {
    expect(() => assertReviewDate(decision, decision, today)).not.toThrow();
    expect(() => assertReviewDate(today, decision, today)).not.toThrow();
  });

  it('refuses tomorrow, naming the cell', () => {
    expect(
      refusedWith(() => assertReviewDate(day('2026-12-12'), decision, today)),
    ).toEqual({
      status: 400,
      code: STAY_ERROR.REVIEW_DATE_IN_FUTURE,
      details: [{ field: 'reviewedOn' }],
    });
  });

  it('refuses a day before the decision, naming the cell and the decision date', () => {
    expect(
      refusedWith(() => assertReviewDate(day('2026-03-02'), decision, today)),
    ).toEqual({
      status: 400,
      code: STAY_ERROR.REVIEW_DATE_BEFORE_DECISION,
      details: [{ field: 'reviewedOn', decisionDate: '2026-03-03' }],
    });
  });

  it('has no lower bound for an entry without a decision date', () => {
    expect(() =>
      assertReviewDate(day('1999-01-01'), null, today),
    ).not.toThrow();
  });
});

describe('which entry takes a review, and which row takes a correction', () => {
  it('an ACTIVE entry takes reviews', () => {
    expect(() => assertReviewOpen(StayEntryStatus.ACTIVE)).not.toThrow();
  });

  it.each(
    Object.values(StayEntryStatus).filter((s) => s !== StayEntryStatus.ACTIVE),
  )('an entry that has ended (%s) takes none (AC-40)', (status) => {
    expect(refusedWith(() => assertReviewOpen(status))).toEqual({
      status: 409,
      code: STAY_ERROR.REVIEW_ENTRY_ENDED,
      details: [{ status }],
    });
  });

  const good = row('good', '2026-09-10');
  const wrong = row('wrong', '2026-12-05');
  const correction = row('fix', '2026-12-11', { correctsReviewId: 'wrong' });
  const rows = [good, wrong, correction];

  it('gives back the row to correct', () => {
    expect(assertCorrectableReview(rows, 'good')).toBe(good);
  });

  it('refuses a row that is not of this entry', () => {
    expect(refusedWith(() => assertCorrectableReview(rows, 'other'))).toEqual({
      status: 404,
      code: STAY_ERROR.REVIEW_NOT_FOUND,
      details: [],
    });
  });

  it.each(['wrong', 'fix'])(
    'refuses a row already corrected, and a correction (%s)',
    (id) => {
      expect(refusedWith(() => assertCorrectableReview(rows, id))).toEqual({
        status: 409,
        code: STAY_ERROR.REVIEW_NOT_CORRECTABLE,
        details: [],
      });
    },
  );
});

/**
 * `reviewOverdueCutoff` turns the rule into a date condition for the list and the cards (Task 77): an entry is overdue
 * exactly when its anchor day (latest review that counts, else the decision, else the day it was created) is on or
 * before the cutoff. Checked against `isReviewOverdue` itself over every day of two years, for every period the settings
 * allow, so the two can never part ways at a month end (31/01 + 1 month is 28/02).
 */
describe('reviewOverdueCutoff: the same rule as isReviewOverdue, as a date condition (Task 77)', () => {
  const DAY = 86_400_000;
  const base = day('2026-01-01').getTime();
  const days = (count: number, from = 0) =>
    Array.from({ length: count }, (_, n) => new Date(base + (from + n) * DAY));

  it.each([1, 2, 3, 6, 12])(
    'for a period of %i months: an anchor is overdue exactly when it is on or before the cutoff',
    (months) => {
      for (const today of days(800, 400)) {
        const cutoff = reviewOverdueCutoff(today, months);
        for (const anchor of days(
          7,
          Math.round((cutoff.getTime() - base) / DAY) - 3,
        )) {
          const overdue = isReviewOverdue(entry(), anchor, months, today);
          expect([
            today.toISOString(),
            anchor.toISOString(),
            anchor.getTime() <= cutoff.getTime(),
          ]).toEqual([today.toISOString(), anchor.toISOString(), overdue]);
        }
      }
    },
  );

  it('the day the period ends is not overdue yet: a review on 15/12 with 1 month is overdue from 16/01, so on 15/01 the cutoff is 14/12', () => {
    expect(reviewOverdueCutoff(day('2027-01-15'), 1)).toEqual(
      day('2026-12-14'),
    );
    expect(
      isReviewOverdue(entry(), day('2026-12-15'), 1, day('2027-01-15')),
    ).toBe(false);
    expect(
      isReviewOverdue(entry(), day('2026-12-14'), 1, day('2027-01-15')),
    ).toBe(true);
  });

  it('at a month end: with 1 month, a review on 31/01 runs until 28/02 inclusive, so on 01/03 the cutoff is 31/01 and on 28/02 it is 30/01', () => {
    expect(reviewOverdueCutoff(day('2027-03-01'), 1)).toEqual(
      day('2027-01-31'),
    );
    expect(reviewOverdueCutoff(day('2027-02-28'), 1)).toEqual(
      day('2027-01-27'),
    );
  });
});
