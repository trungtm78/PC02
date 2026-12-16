import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { toDateInput } from '@/lib/dates';
import type { YearStart } from './types';

/**
 * The day the numbering year of EVERY number begins is ONE setting, `NAM_DANH_SO_BAT_DAU` (`DD/MM`, 15/12 by the
 * owner's order of 16/12/2026), edited on "Cấu hình hệ thống". The server decides the number
 * (`backend/src/document-numbers/numbering-year-setting.ts`); this copy only draws the admin screen with the same rule.
 */
export const NUMBERING_YEAR_SETTING_KEY = 'NAM_DANH_SO_BAT_DAU';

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

/** `15/12` → { month: 12, day: 15 }; anything that is not a day of every year → null. */
export function parseYearStart(value: string | null | undefined): YearStart | null {
  const match = /^\s*(\d{1,2})\/(\d{1,2})\s*$/.exec(value ?? '');
  if (!match) return null;
  const start = { day: Number(match[1]), month: Number(match[2]) };
  return isValidYearStart(start) ? start : null;
}

/**
 * The setting as the server reads it: `value` as stored (null when the row is missing or cannot be read) and the start
 * day (undefined = calendar year, as the server does for a missing or broken value).
 */
export function useNumberingYearStart(): { value: string | null; start: YearStart | undefined } {
  const { data } = useQuery({
    queryKey: ['settings', NUMBERING_YEAR_SETTING_KEY],
    queryFn: async () => {
      const res = await api.get<{ data: Array<{ key: string; value: string }> }>('/settings');
      return res.data.data.find((s) => s.key === NUMBERING_YEAR_SETTING_KEY)?.value ?? null;
    },
    staleTime: 60_000,
  });
  const value = data ?? null;
  return { value, start: parseYearStart(value) ?? undefined };
}

/** The numbering year of `date` on the Vietnam calendar: the calendar year, plus one from `yearStartsOn` on. */
export function numberingYear(date: Date, yearStartsOn: YearStart | undefined): number {
  const [y, m, d] = toDateInput(date).split('-').map(Number);
  if (!yearStartsOn || (yearStartsOn.month === 1 && yearStartsOn.day === 1)) return y;
  const reached = m > yearStartsOn.month || (m === yearStartsOn.month && d >= yearStartsOn.day);
  return reached ? y + 1 : y;
}
