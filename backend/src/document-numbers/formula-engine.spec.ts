import { formatValue } from './formula-engine';

describe('formatValue', () => {
  const date = new Date('2026-05-03T08:30:00Z');

  describe('date patterns from NOW source', () => {
    it('YYYY → 4-digit year', () => {
      expect(formatValue(date, 'YYYY')).toBe('2026');
    });

    it('YY → 2-digit year', () => {
      expect(formatValue(date, 'YY')).toBe('26');
    });

    it('MM → zero-padded month', () => {
      expect(formatValue(date, 'MM')).toBe('05');
    });

    it('DD → zero-padded day', () => {
      expect(formatValue(date, 'DD')).toBe('03');
    });

    it('YYYYMM → 6-char year-month', () => {
      expect(formatValue(date, 'YYYYMM')).toBe('202605');
    });

    it('YYYYMMDD → 8-char full date', () => {
      expect(formatValue(date, 'YYYYMMDD')).toBe('20260503');
    });
  });

  // The counter decides its period on the Vietnam calendar; the date printed in the number must use the same
  // calendar, or the first seven hours of a year print the previous year next to a counter that restarted at 1.
  describe('date patterns read the Vietnam calendar, not UTC', () => {
    // 1 January 2027 00:30 in Vietnam = 31 December 2026 17:30 UTC.
    const newYearNight = new Date('2026-12-31T17:30:00Z');

    it('prints 2027-01-01 for the first half hour of 2027 in Vietnam', () => {
      expect(formatValue(newYearNight, 'YYYY')).toBe('2027');
      expect(formatValue(newYearNight, 'YY')).toBe('27');
      expect(formatValue(newYearNight, 'MM')).toBe('01');
      expect(formatValue(newYearNight, 'DD')).toBe('01');
      expect(formatValue(newYearNight, 'YYYYMMDD')).toBe('20270101');
    });

    it('a date-only value (midnight UTC) stays on its own day', () => {
      expect(formatValue(new Date('2026-12-15T00:00:00Z'), 'YYYYMMDD')).toBe(
        '20261215',
      );
    });
  });

  describe('the numbering year, when the template counts by one', () => {
    it('YYYY and YY print the numbering year instead of the calendar year', () => {
      const sixteenDecember = new Date('2026-12-16T02:00:00Z');
      expect(
        formatValue(sixteenDecember, 'YYYY', { numberingYear: 2027 }),
      ).toBe('2027');
      expect(formatValue(sixteenDecember, 'YY', { numberingYear: 2027 })).toBe(
        '27',
      );
    });

    it('the month and the day stay those of the calendar', () => {
      const sixteenDecember = new Date('2026-12-16T02:00:00Z');
      expect(formatValue(sixteenDecember, 'MM', { numberingYear: 2027 })).toBe(
        '12',
      );
      expect(
        formatValue(sixteenDecember, 'YYYYMMDD', { numberingYear: 2027 }),
      ).toBe('20261216');
    });
  });

  describe('zero-pad pattern (N zeros)', () => {
    it('pads integer with leading zeros to length equal to pattern length', () => {
      expect(formatValue(42, '00000')).toBe('00042');
      expect(formatValue(1, '000')).toBe('001');
      expect(formatValue(9999, '0000')).toBe('9999');
    });

    it('number larger than pad width: keeps full number', () => {
      expect(formatValue(123456, '000')).toBe('123456');
    });
  });

  describe('empty pattern (raw value)', () => {
    it('returns string representation of value as-is', () => {
      expect(formatValue('PC02', '')).toBe('PC02');
      expect(formatValue(42, '')).toBe('42');
      expect(formatValue(date, '')).toBe(date.toISOString());
    });
  });

  describe('string passthrough', () => {
    it('returns string value unchanged when no matching pattern', () => {
      expect(formatValue('T01', 'YYYY')).toBe('T01'); // string, not a Date — passthrough
    });
  });

  describe('unknown date pattern on a Date value', () => {
    it('falls back to ISO string when pattern is unrecognised for Date', () => {
      expect(formatValue(date, 'HH')).toBe(date.toISOString());
    });
  });
});
