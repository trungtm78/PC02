import { StayEntryStatus, StayRegisterKind } from '@prisma/client';
import { addMonthsKeepingDay, todayInVietnam } from './alert-level';
import { isEnded } from './stay-entry.rules';
import { STAY_ERROR } from './stay-register.codes';
import { StayRuleError } from './stay-errors';

/**
 * The review of a register entry (SPEC L7, BR-13) as pure functions: no database, no clock of their own. Review rows
 * are add-only: a wrong one is corrected by a new row that names it, and then neither of the two counts as a review.
 *
 * Every day here (`reviewedOn`, `decisionDate`, `todayVn`) is a calendar day held as midnight UTC, as a `@db.Date`
 * column reads; "today" is the day in Việt Nam (`todayInVietnam`).
 */

/** What the rules need of a review row. */
export interface StayReviewRow {
  id: string;
  reviewedOn: Date;
  createdAt: Date;
  /** The row this one strikes through; null for a review. */
  correctsReviewId: string | null;
}

/** What the overdue flag needs of an entry. */
export interface ReviewedEntry {
  register: StayRegisterKind;
  status: StayEntryStatus;
  decisionDate: Date | null;
  createdAt: Date;
}

/** The ids of the rows a correction names: shown struck through, never counted. */
export function correctedReviewIds(
  rows: readonly StayReviewRow[],
): ReadonlySet<string> {
  return new Set(
    rows.flatMap((row) =>
      row.correctsReviewId === null ? [] : [row.correctsReviewId],
    ),
  );
}

/**
 * The review that counts as the latest ("Rà soát gần nhất"): of the rows neither corrected nor themselves a
 * correction, the latest review date, and of two of the same day the one written last. `null` when none counts.
 */
export function latestValidReview<T extends StayReviewRow>(
  rows: readonly T[],
): T | null {
  const corrected = correctedReviewIds(rows);
  let latest: T | null = null;
  for (const row of rows) {
    if (row.correctsReviewId !== null || corrected.has(row.id)) continue;
    const later =
      latest === null ||
      row.reviewedOn.getTime() - latest.reviewedOn.getTime() > 0 ||
      (row.reviewedOn.getTime() === latest.reviewedOn.getTime() &&
        row.createdAt.getTime() > latest.createdAt.getTime());
    if (later) latest = row;
  }
  return latest;
}

/**
 * "Quá kỳ rà soát" (BR-13, AC-54): an ACTIVE entry of the suspension register whose latest review that counts (else its
 * decision date, else the day it was created: E-24) plus the configured months is before today. The day the period
 * ends is not overdue yet. An ended entry and the discontinuation register have no flag (BR-29).
 */
export function isReviewOverdue(
  entry: ReviewedEntry,
  lastReviewedOn: Date | null,
  periodMonths: number,
  todayVn: Date,
): boolean {
  if (entry.register !== StayRegisterKind.SUSPENSION || isEnded(entry.status))
    return false;
  const anchor =
    lastReviewedOn ?? entry.decisionDate ?? todayInVietnam(entry.createdAt);
  return (
    todayVn.getTime() > addMonthsKeepingDay(anchor, periodMonths).getTime()
  );
}

const DAY_MS = 86_400_000;

/**
 * The last anchor day that is overdue today, so that the rule of `isReviewOverdue` can be asked of the database as a
 * condition on dates: an entry is overdue exactly when its anchor (latest review that counts, else the decision date,
 * else the day it was created) is on or before this day. "Plus N months" cuts back to the last day of a shorter month
 * (31/01 + 1 month is 28/02) and never goes back as the anchor grows, so the overdue anchors are all the days up to
 * one; it is found by stepping from the calendar subtraction, a few days at most.
 */
export function reviewOverdueCutoff(todayVn: Date, periodMonths: number): Date {
  const overdue = (anchor: Date) =>
    todayVn.getTime() > addMonthsKeepingDay(anchor, periodMonths).getTime();
  let cutoff = addMonthsKeepingDay(todayVn, -periodMonths);
  while (overdue(new Date(cutoff.getTime() + DAY_MS)))
    cutoff = new Date(cutoff.getTime() + DAY_MS);
  while (!overdue(cutoff)) cutoff = new Date(cutoff.getTime() - DAY_MS);
  return cutoff;
}

/** A review is dated neither after today nor before the decision that opened the entry (AC-52). */
export function assertReviewDate(
  reviewedOn: Date,
  /** Null also when the person may not read it: the refusal would tell it (it can be found by trying days). */
  decisionDate: Date | null,
  todayVn: Date,
): void {
  if (reviewedOn.getTime() > todayVn.getTime())
    throw new StayRuleError(STAY_ERROR.REVIEW_DATE_IN_FUTURE, {
      field: 'reviewedOn',
    });
  if (decisionDate !== null && reviewedOn.getTime() < decisionDate.getTime())
    throw new StayRuleError(STAY_ERROR.REVIEW_DATE_BEFORE_DECISION, {
      field: 'reviewedOn',
      decisionDate: decisionDate.toISOString().slice(0, 10),
    });
}

/** Only an ACTIVE entry is reviewed or has its reviews corrected (AC-40, BR-29). */
export function assertReviewOpen(status: StayEntryStatus): void {
  if (isEnded(status))
    throw new StayRuleError(STAY_ERROR.REVIEW_ENTRY_ENDED, { status });
}

/** The row `reviewId` of an entry's rows, when it can still be corrected: a review nothing has corrected yet. */
export function assertCorrectableReview<T extends StayReviewRow>(
  rows: readonly T[],
  reviewId: string,
): T {
  const row = rows.find((candidate) => candidate.id === reviewId);
  if (!row) throw new StayRuleError(STAY_ERROR.REVIEW_NOT_FOUND);
  if (row.correctsReviewId !== null || correctedReviewIds(rows).has(row.id))
    throw new StayRuleError(STAY_ERROR.REVIEW_NOT_CORRECTABLE);
  return row;
}
