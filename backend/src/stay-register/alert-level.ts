import { StayAlertLevel } from '@prisma/client';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import { daysInMonthUtc } from './limitation';

/**
 * The alert level of a register entry from the end date D of its limitation (SPEC BR-10, AC-49).
 *
 * Pure: no database, no clock. The caller passes "today" (see `todayInVietnam`) and the thresholds (the settings).
 * Dates are calendar dates (a `@db.Date` column), read and written through the UTC accessors only, like `limitation.ts`.
 *
 * The rule: D is the last day the limitation still runs. The threshold date of X months is D minus X calendar months,
 * cut back to the last day of the target month when it is shorter (31/05 minus 3 months is 28/02, never 03/03).
 * Today before the 12-month date: NONE; from it: GREEN; from the 6-month date: YELLOW; from the 3-month date: RED;
 * after D: EXPIRED. "From" means the threshold day itself already counts, and D itself is still RED.
 */

/** The three thresholds in months before D; they must not increase from green to red (SPEC BR-10: 12 / 6 / 3). */
export interface AlertThresholds {
  greenMonths: number;
  yellowMonths: number;
  redMonths: number;
}

export const DEFAULT_ALERT_THRESHOLDS: Readonly<AlertThresholds> =
  Object.freeze({
    greenMonths: 12,
    yellowMonths: 6,
    redMonths: 3,
  });

/** The first day of each level, as calendar dates (midnight UTC); the level of D + 1 onward is EXPIRED. */
export interface AlertThresholdDates {
  greenFrom: Date;
  yellowFrom: Date;
  redFrom: Date;
}

/**
 * What the limitation column says next to the colour: "N months M days left" or "N days overdue". The screen formats it
 * with its own translation; the server only says the numbers.
 */
export type TimeLeft =
  | { kind: 'REMAINING'; months: number; days: number }
  | { kind: 'OVERDUE'; days: number };

export interface AlertAssessment {
  level: StayAlertLevel;
  timeLeft: TimeLeft;
}

const MS_PER_DAY = 86_400_000;

/** The calendar day of `date` read in UTC, as a fresh midnight-UTC date; a date that is not a date is a bug of the caller. */
function utcDay(date: Date, name: string): Date {
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`${name} is not a valid date`);
  }
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

/** `date` plus whole calendar months (negative goes back), keeping the day, cut back to the last day of a shorter month. */
export function addMonthsKeepingDay(date: Date, months: number): Date {
  const total = date.getUTCFullYear() * 12 + date.getUTCMonth() + months;
  const year = Math.floor(total / 12);
  const monthIndex = total - year * 12;
  const dayOfMonth = Math.min(
    date.getUTCDate(),
    daysInMonthUtc(year, monthIndex),
  );
  const result = new Date(0);
  result.setUTCFullYear(year, monthIndex, dayOfMonth);
  return result;
}

function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / MS_PER_DAY);
}

function assertThresholds(thresholds: AlertThresholds): void {
  const { greenMonths, yellowMonths, redMonths } = thresholds;
  for (const [name, months] of Object.entries({
    greenMonths,
    yellowMonths,
    redMonths,
  })) {
    if (!Number.isInteger(months) || months <= 0) {
      throw new RangeError(
        `Alert threshold ${name} must be a positive integer, got ${String(months)}`,
      );
    }
  }
  // Equal neighbours are well defined (the heavier level wins); thresholds that rise would make a level unreachable.
  if (greenMonths < yellowMonths || yellowMonths < redMonths) {
    throw new RangeError(
      `Alert thresholds must not increase from green to red, got ${greenMonths} / ${yellowMonths} / ${redMonths}`,
    );
  }
}

/**
 * The Vietnamese calendar day of an instant, as a date at midnight UTC: the "today" that `alertLevelOf` expects.
 * 00:00 in Vietnam is 17:00 UTC of the day before, so the day is read in the Vietnamese zone, never in UTC.
 */
export function todayInVietnam(now: Date): Date {
  if (Number.isNaN(now.getTime())) {
    throw new RangeError('now is not a valid instant');
  }
  return new Date(`${ngayVN(now)}T00:00:00.000Z`);
}

/**
 * The first day of the green, yellow and red levels for an end date D. The same arithmetic as `alertLevelOf`, handed out
 * so a list query can turn a level into a range of dates (the level is computed at query time, never stored).
 */
export function alertThresholdDates(
  expiresOn: Date,
  thresholds: AlertThresholds = DEFAULT_ALERT_THRESHOLDS,
): AlertThresholdDates {
  assertThresholds(thresholds);
  const end = utcDay(expiresOn, 'expiresOn');
  return {
    greenFrom: addMonthsKeepingDay(end, -thresholds.greenMonths),
    yellowFrom: addMonthsKeepingDay(end, -thresholds.yellowMonths),
    redFrom: addMonthsKeepingDay(end, -thresholds.redMonths),
  };
}

function levelOf(
  today: Date,
  end: Date,
  dates: AlertThresholdDates,
): StayAlertLevel {
  if (today.getTime() > end.getTime()) return StayAlertLevel.EXPIRED;
  if (today.getTime() >= dates.redFrom.getTime()) return StayAlertLevel.RED;
  if (today.getTime() >= dates.yellowFrom.getTime())
    return StayAlertLevel.YELLOW;
  if (today.getTime() >= dates.greenFrom.getTime()) return StayAlertLevel.GREEN;
  return StayAlertLevel.NONE;
}

/** Whole calendar months from `today` to D, then the days left over; `today` is on or before D. */
function remainingBetween(today: Date, end: Date): TimeLeft {
  let months =
    (end.getUTCFullYear() - today.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - today.getUTCMonth());
  // The difference of the month numbers can be one too many (today 20/01, D 15/02: 1 month would land on 20/02, after D).
  while (addMonthsKeepingDay(today, months).getTime() > end.getTime())
    months -= 1;
  return {
    kind: 'REMAINING',
    months,
    days: daysBetween(addMonthsKeepingDay(today, months), end),
  };
}

/**
 * The level of an entry whose limitation ends on `expiresOn`, on the Vietnamese day `todayVn`, with the numbers for the
 * limitation column. Only an ACTIVE register entry with a computed or manual end date has a level; the caller does not
 * ask for an entry that has none.
 */
export function alertLevelOf(
  expiresOn: Date,
  todayVn: Date,
  thresholds: AlertThresholds = DEFAULT_ALERT_THRESHOLDS,
): AlertAssessment {
  const end = utcDay(expiresOn, 'expiresOn');
  const today = utcDay(todayVn, 'todayVn');
  const dates = alertThresholdDates(end, thresholds);
  const level = levelOf(today, end, dates);
  const timeLeft: TimeLeft =
    level === StayAlertLevel.EXPIRED
      ? { kind: 'OVERDUE', days: daysBetween(end, today) }
      : remainingBetween(today, end);
  return { level, timeLeft };
}
