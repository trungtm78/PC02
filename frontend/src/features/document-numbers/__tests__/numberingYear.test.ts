import { describe, it, expect } from 'vitest';
import { isValidYearStart, numberingYear, parseYearStart } from '../numberingYear';

const UNIT_YEAR_START = { month: 12, day: 15 };

// Same cases as the server (`period-key.util.spec.ts`): the preview of the admin screen must agree with the number.
describe('numberingYear', () => {
  it('14/12/2026 23:59 in Vietnam is still 2026; 15/12/2026 00:00 is 2027', () => {
    expect(numberingYear(new Date('2026-12-14T16:59:00Z'), UNIT_YEAR_START)).toBe(2026);
    expect(numberingYear(new Date('2026-12-14T17:00:00Z'), UNIT_YEAR_START)).toBe(2027);
  });

  it('1 January 2027 does not start another year; 15/12/2027 opens 2028', () => {
    expect(numberingYear(new Date('2026-12-31T17:30:00Z'), UNIT_YEAR_START)).toBe(2027);
    expect(numberingYear(new Date('2027-12-14T17:00:00Z'), UNIT_YEAR_START)).toBe(2028);
  });

  it('without a start day it is the calendar year in Vietnam', () => {
    expect(numberingYear(new Date('2026-12-16T02:00:00Z'), undefined)).toBe(2026);
    expect(numberingYear(new Date('2026-12-31T17:30:00Z'), undefined)).toBe(2027);
  });
});

describe('isValidYearStart', () => {
  it('takes 15/12 and 28/02, refuses 29/02, 31/04 and month 13', () => {
    expect(isValidYearStart({ month: 12, day: 15 })).toBe(true);
    expect(isValidYearStart({ month: 2, day: 28 })).toBe(true);
    expect(isValidYearStart({ month: 2, day: 29 })).toBe(false);
    expect(isValidYearStart({ month: 4, day: 31 })).toBe(false);
    expect(isValidYearStart({ month: 13, day: 1 })).toBe(false);
  });
});

describe('parseYearStart (the shared setting NAM_DANH_SO_BAT_DAU)', () => {
  it('reads DD/MM and refuses a day some year has not', () => {
    expect(parseYearStart('15/12')).toEqual({ month: 12, day: 15 });
    expect(parseYearStart('1/1')).toEqual({ month: 1, day: 1 });
    expect(parseYearStart('29/02')).toBeNull();
    expect(parseYearStart('15-12')).toBeNull();
    expect(parseYearStart(null)).toBeNull();
  });
});
