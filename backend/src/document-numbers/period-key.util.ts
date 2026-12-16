export type ResetPeriod =
  | 'YEARLY'
  | 'MONTHLY'
  | 'WEEKLY'
  | 'NEVER'
  | 'MAX_NUMBER';

// v0.47 (Nghị định 30/2020): annual numbering resets at Jan 1 00:00 local time, not UTC.
// Default tz = Asia/Ho_Chi_Minh so callers don't have to remember.
const DEFAULT_TZ = 'Asia/Ho_Chi_Minh';

function tzParts(date: Date, tz: string): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: 'year' | 'month' | 'day') =>
    Number(parts.find((p) => p.type === type)!.value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

/** Year, month and day of `date` on the Vietnam calendar (the calendar every number is printed in). */
export function vnDateParts(date: Date): { y: number; m: number; d: number } {
  return tzParts(date, DEFAULT_TZ);
}

// Module-load ICU probe. Node binaries built with --with-intl=small-icu silently
// fall back to UTC for non-en-US timezones — Intl.DateTimeFormat doesn't throw,
// it just returns wrong values. That would silently regress the v0.47 P0 fix
// (Jan 1 06:30 ICT would stamp documents with year 2026 again, but no test fails
// in CI because CI Node has full-icu). Fail fast at import time instead.
function assertFullIcuVnTz(): void {
  // Dec 31 2026 23:30 UTC = Jan 1 2027 06:30 ICT — VN year MUST be 2027.
  const probeDate = new Date('2026-12-31T23:30:00Z');
  const { y } = tzParts(probeDate, DEFAULT_TZ);
  if (y !== 2027) {
    throw new Error(
      `[period-key.util] ICU full data missing or Asia/Ho_Chi_Minh unsupported. ` +
        `Probe Date(2026-12-31T23:30:00Z) in VN tz returned year ${y}, expected 2027. ` +
        `Rebuild Node with --with-intl=full-icu or set NODE_ICU_DATA. ` +
        `Refusing to boot — would silently corrupt document number annual reset.`,
    );
  }
}
assertFullIcuVnTz();

// Project date into tz, then compute ISO week. Returns { isoYear, isoWeek }.
// isoYear may differ from civil year at year edges (e.g. Jan 1 in a W53 of previous year).
function isoWeekParts(
  date: Date,
  tz: string,
): { isoYear: number; isoWeek: number } {
  const { y, m, d } = tzParts(date, tz);
  const utcMidnight = new Date(Date.UTC(y, m - 1, d));
  const dayNum = utcMidnight.getUTCDay() || 7; // Mon=1 ... Sun=7
  utcMidnight.setUTCDate(utcMidnight.getUTCDate() + 4 - dayNum); // shift to Thursday
  const isoYear = utcMidnight.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const isoWeek = Math.ceil(
    ((utcMidnight.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
  );
  return { isoYear, isoWeek };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * The day (month, day) on which the numbering year begins. The unit's numbering year begins on 15 December, so a
 * document made on 15/12/2026 carries the number of 2027 (owner's order, 16/12/2026). Absent means 1 January.
 */
export interface YearStart {
  month: number;
  day: number;
}

/**
 * The default of the setting `NAM_DANH_SO_BAT_DAU` (owner's order, 16/12/2026): what a fresh installation gets. The
 * running system reads the setting (`numbering-year-setting.ts`), never this constant.
 */
export const UNIT_NUMBERING_YEAR_STARTS_ON: YearStart = { month: 12, day: 15 };

/** Days of each month in a year that is NOT a leap year: a start day must exist every year, so 29/02 is refused. */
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

/**
 * The numbering year of `date` on the Vietnam calendar: the calendar year, plus one from `yearStartsOn` to 31
 * December. Without `yearStartsOn` (or with 1 January) it is the calendar year, the behaviour before 16/12/2026.
 */
export function numberingYear(
  date: Date,
  yearStartsOn: YearStart | undefined,
  tz: string = DEFAULT_TZ,
): number {
  const { y, m, d } = tzParts(date, tz);
  if (!yearStartsOn || (yearStartsOn.month === 1 && yearStartsOn.day === 1))
    return y;
  const reached =
    m > yearStartsOn.month ||
    (m === yearStartsOn.month && d >= yearStartsOn.day);
  return reached ? y + 1 : y;
}

/**
 * The key of the counter a template counts in at `date`. THE one place the period of a counter is decided: a yearly
 * counter counts in its numbering year, which begins on `yearStartsOn` (the setting `NAM_DANH_SO_BAT_DAU`, shared by
 * every series); the other periods ignore the start day. A `yearStartsOn` left in a template's `counterConfig` by the
 * hotfix of 16/12/2026 is NOT read: the setting is the one place.
 */
export function counterPeriodKey(
  config: { resetPeriod: ResetPeriod },
  date: Date,
  yearStartsOn: YearStart | undefined,
): string {
  if (config.resetPeriod === 'YEARLY')
    return String(numberingYear(date, yearStartsOn));
  return computePeriodKey(config.resetPeriod, date);
}

export function computePeriodKey(
  resetPeriod: ResetPeriod,
  date: Date,
  tz: string = DEFAULT_TZ,
): string {
  const { y, m } = tzParts(date, tz);

  switch (resetPeriod) {
    case 'YEARLY':
      return String(y);
    case 'MONTHLY':
      return `${y}-${pad2(m)}`;
    case 'WEEKLY': {
      const { isoYear, isoWeek } = isoWeekParts(date, tz);
      return `${isoYear}-W${pad2(isoWeek)}`;
    }
    case 'NEVER':
    case 'MAX_NUMBER':
      return 'global';
    default:
      throw new Error(`Unknown resetPeriod: ${String(resetPeriod)}`);
  }
}
