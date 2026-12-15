import { StayLimitationMode, type CapDoToiPham } from '@prisma/client';

/**
 * The end date of the limitation period of a register entry (SPEC BR-08, AC-44 to AC-46).
 *
 * Pure: no database, no clock. Dates are calendar dates (a `@db.Date` column), so they are read and written through the
 * UTC getters and setters only; the time zone of the process never moves a date by a day.
 *
 * The rule: end date = anchor + the number of years of the classification, keeping the day and the month. The anchor is
 * the day the offence happened; without it, the day the information was received, and the result is marked
 * PROVISIONAL. Without the classification, or without both dates, there is no date and the caller says "not enough data".
 * 29/02 becomes 28/02 when the target year is not a leap year (never 01/03).
 */

/** Number of years of the limitation period by classification: the settings table (SPEC BR-08, configurable). */
export type LimitationYears = Readonly<Record<CapDoToiPham, number>>;

/** The two ways the rule computes a date; the manual modes (MANUAL, NOT_APPLICABLE) are never computed. */
export type ComputedLimitationMode = Extract<
  StayLimitationMode,
  'BY_OCCURRENCE' | 'PROVISIONAL'
>;

/** What the explanation line is anchored on: the day of the offence, or (provisional) the day of receipt. */
export type LimitationAnchor = 'OCCURRED_ON' | 'RECEIVED_ON';

/** What is missing when no date can be computed. */
export type LimitationGap = 'SEVERITY' | 'DATES';

/**
 * The structured explanation line, e.g. "Ngày xảy ra 08/03/2018 + 10 năm". The screen formats it with its own
 * translation; the server only says which day was used and how many years were added.
 */
export interface LimitationExplanation {
  anchor: LimitationAnchor;
  anchorOn: Date;
  years: number;
  severity: CapDoToiPham;
}

export interface LimitationInput {
  severity: CapDoToiPham | null | undefined;
  /** "Ngày xảy ra". */
  occurredOn: Date | null | undefined;
  /** "Ngày tiếp nhận". */
  receivedOn: Date | null | undefined;
  years: LimitationYears;
}

export type LimitationResult =
  | {
      status: 'COMPUTED';
      endsOn: Date;
      mode: ComputedLimitationMode;
      explanation: LimitationExplanation;
      missing: [];
    }
  | {
      status: 'INSUFFICIENT';
      endsOn: null;
      mode: null;
      explanation: null;
      missing: LimitationGap[];
    };

/** Number of days of a month (`monthIndex` 0 to 11) of a year, from the calendar itself; shared with the alert levels. */
export function daysInMonthUtc(year: number, monthIndex: number): number {
  // Day 0 of the next month is the last day of this one; leap years come out of the calendar itself.
  const probe = new Date(0);
  probe.setUTCFullYear(year, monthIndex + 1, 0);
  return probe.getUTCDate();
}

/**
 * `date` plus whole calendar years, keeping the day and the month; a day the target month does not have (29/02 into a
 * year that is not a leap year) is cut back to the last day of that month.
 */
export function addYearsKeepingDay(date: Date, years: number): Date {
  const year = date.getUTCFullYear() + years;
  const monthIndex = date.getUTCMonth();
  const dayOfMonth = Math.min(
    date.getUTCDate(),
    daysInMonthUtc(year, monthIndex),
  );
  const result = new Date(0);
  result.setUTCFullYear(year, monthIndex, dayOfMonth);
  if (Number.isNaN(result.getTime())) {
    throw new RangeError(`Limitation target year ${year} is out of range`);
  }
  return result;
}

function assertValidDate(value: Date | null | undefined, name: string): void {
  if (value != null && Number.isNaN(value.getTime())) {
    throw new RangeError(`${name} is not a valid date`);
  }
}

function assertYears(years: number | undefined, severity: string): number {
  if (!Number.isInteger(years) || (years as number) <= 0) {
    throw new RangeError(
      `Limitation years of ${severity} must be a positive integer, got ${String(years)}`,
    );
  }
  return years as number;
}

export function computeLimitation(input: LimitationInput): LimitationResult {
  const { severity, years } = input;
  const occurredOn = input.occurredOn ?? null;
  const receivedOn = input.receivedOn ?? null;
  // A date that is not a date is a bug of the caller; it must not read as "no data" and hide the bug.
  assertValidDate(occurredOn, 'occurredOn');
  assertValidDate(receivedOn, 'receivedOn');

  const missing: LimitationGap[] = [];
  if (severity == null) missing.push('SEVERITY');
  if (occurredOn == null && receivedOn == null) missing.push('DATES');
  if (severity == null || missing.length > 0) {
    return {
      status: 'INSUFFICIENT',
      endsOn: null,
      mode: null,
      explanation: null,
      missing,
    };
  }

  const yearsOfSeverity = assertYears(years[severity], severity);
  const byOccurrence = occurredOn != null;
  const anchorOn = (byOccurrence ? occurredOn : receivedOn) as Date;
  return {
    status: 'COMPUTED',
    endsOn: addYearsKeepingDay(anchorOn, yearsOfSeverity),
    mode: byOccurrence ? 'BY_OCCURRENCE' : 'PROVISIONAL',
    explanation: {
      anchor: byOccurrence ? 'OCCURRED_ON' : 'RECEIVED_ON',
      anchorOn: new Date(anchorOn),
      years: yearsOfSeverity,
      severity,
    },
    missing: [],
  };
}

/** A calendar day as the wire carries it: `YYYY-MM-DD`. */
const dayText = (date: Date): string => date.toISOString().slice(0, 10);

/** What the form shows before saving (AC-15): the result of `computeLimitation` with its days as `YYYY-MM-DD`. */
export type LimitationPreview =
  | {
      status: 'COMPUTED';
      endsOn: string;
      mode: ComputedLimitationMode;
      explanation: Omit<LimitationExplanation, 'anchorOn'> & {
        anchorOn: string;
      };
      missing: [];
    }
  | {
      status: 'INSUFFICIENT';
      endsOn: null;
      mode: null;
      explanation: null;
      missing: LimitationGap[];
    };

/** The one rule of the limitation, for a form that has not saved yet: the same computation, days written as text. */
export function previewLimitation(input: LimitationInput): LimitationPreview {
  const result = computeLimitation(input);
  if (result.status === 'INSUFFICIENT') return result;
  return {
    ...result,
    endsOn: dayText(result.endsOn),
    explanation: {
      ...result.explanation,
      anchorOn: dayText(result.explanation.anchorOn),
    },
  };
}

/** The limitation as an entry stores it: the last day of the period and how it was set. */
interface StoredLimitation {
  limitationEndsOn: Date | null;
  limitationMode: StayLimitationMode;
}

/**
 * Whether the move of a limitation from `before` to `after` takes back an evaluation that it had run out (BR-12): it
 * became "Không áp dụng", or its end date moved to a day still running on the Vietnamese day `todayVn` (a date at
 * midnight UTC, as the stored ones are; G-18: the end date is the last day still running). A limitation that did not
 * move, moved between days already passed, or can no longer be computed says nothing against the evaluation.
 */
export function limitationUnsettlesExpiry(
  before: StoredLimitation,
  after: StoredLimitation,
  todayVn: Date,
): boolean {
  if (after.limitationMode === StayLimitationMode.NOT_APPLICABLE)
    return before.limitationMode !== StayLimitationMode.NOT_APPLICABLE;
  const endsOn = after.limitationEndsOn?.getTime();
  return (
    endsOn !== undefined &&
    endsOn !== before.limitationEndsOn?.getTime() &&
    endsOn >= todayVn.getTime()
  );
}
