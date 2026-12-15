import { toDateInput } from '@/lib/dates';
import type { YearStart } from './types';

/**
 * The day the unit's numbering year begins (owner's order, 16/12/2026): a document made on 15/12/2026 or later carries
 * the number of 2027. The server decides the number (`backend/src/document-numbers/period-key.util.ts`); this copy only
 * draws the preview of the admin screen with the same rule.
 */
export const UNIT_YEAR_START: YearStart = { month: 12, day: 15 };

/** Days of each month in a year that is not a leap year: a start day must exist every year (29/02 refused). */
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isValidYearStart(start: YearStart): boolean {
  const { month, day } = start;
  return (
    Number.isInteger(month) &&
    Number.isInteger(day) &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= DAYS_IN_MONTH[month - 1]
  );
}

/** The numbering year of `date` on the Vietnam calendar: the calendar year, plus one from `yearStartsOn` on. */
export function numberingYear(date: Date, yearStartsOn: YearStart | undefined): number {
  const [y, m, d] = toDateInput(date).split('-').map(Number);
  if (!yearStartsOn || (yearStartsOn.month === 1 && yearStartsOn.day === 1)) return y;
  const reached = m > yearStartsOn.month || (m === yearStartsOn.month && d >= yearStartsOn.day);
  return reached ? y + 1 : y;
}
