import { readFileSync } from 'fs';
import { join } from 'path';
import { CapDoToiPham, StayLimitationMode } from '@prisma/client';
import {
  addYearsKeepingDay,
  computeLimitation,
  limitationUnsettlesExpiry,
  type LimitationYears,
} from './limitation';

/** The default table of the settings (SPEC BR-08): 5 / 10 / 15 / 20 years. */
const YEARS: LimitationYears = {
  [CapDoToiPham.IT_NGHIEM_TRONG]: 5,
  [CapDoToiPham.NGHIEM_TRONG]: 10,
  [CapDoToiPham.RAT_NGHIEM_TRONG]: 15,
  [CapDoToiPham.DAC_BIET_NGHIEM_TRONG]: 20,
};

/** A calendar date column (`@db.Date`) as Prisma hands it over: midnight UTC. */
function day(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function iso(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

describe('computeLimitation', () => {
  describe('from the day the offence happened (AC-44)', () => {
    // Expected dates are the ones written in the approved scenario SDC-05-01 and in SPEC AC-44, not derived from the code.
    it.each([
      [CapDoToiPham.IT_NGHIEM_TRONG, '2022-10-10', '2027-10-10', 5],
      [CapDoToiPham.NGHIEM_TRONG, '2018-03-08', '2028-03-08', 10],
      [CapDoToiPham.RAT_NGHIEM_TRONG, '2015-06-15', '2030-06-15', 15],
      [CapDoToiPham.DAC_BIET_NGHIEM_TRONG, '2010-12-20', '2030-12-20', 20],
    ])(
      'gives %s + %s -> %s (%i years)',
      (severity, occurredOn, expected, years) => {
        const result = computeLimitation({
          severity,
          occurredOn: day(occurredOn),
          receivedOn: null,
          years: YEARS,
        });

        expect(result.status).toBe('COMPUTED');
        expect(iso(result.endsOn)).toBe(expected);
        expect(result.mode).toBe('BY_OCCURRENCE');
        expect(result.explanation).toEqual({
          anchor: 'OCCURRED_ON',
          anchorOn: day(occurredOn),
          years,
          severity,
        });
      },
    );

    it('takes the day the offence happened even when a receipt date exists, a month later', () => {
      const result = computeLimitation({
        severity: CapDoToiPham.NGHIEM_TRONG,
        occurredOn: day('2018-03-08'),
        receivedOn: day('2018-04-08'),
        years: YEARS,
      });

      expect(iso(result.endsOn)).toBe('2028-03-08');
      expect(result.mode).toBe('BY_OCCURRENCE');
    });

    it('reads the number of years from the table it is given, not from a constant', () => {
      const result = computeLimitation({
        severity: CapDoToiPham.IT_NGHIEM_TRONG,
        occurredOn: day('2022-02-28'),
        receivedOn: null,
        years: { ...YEARS, [CapDoToiPham.IT_NGHIEM_TRONG]: 6 },
      });

      expect(iso(result.endsOn)).toBe('2028-02-28');
      expect(result.explanation?.years).toBe(6);
    });
  });

  describe('the 29th of February (AC-44, scenario SDC-05-02)', () => {
    it.each([
      // The target year is a leap year: 29/02 stays.
      [CapDoToiPham.DAC_BIET_NGHIEM_TRONG, '2004-02-29', '2024-02-29'],
      // The target year is not a leap year: 29/02 becomes 28/02, never 01/03.
      [CapDoToiPham.IT_NGHIEM_TRONG, '2020-02-29', '2025-02-28'],
      [CapDoToiPham.NGHIEM_TRONG, '2016-02-29', '2026-02-28'],
    ])('gives %s + %s -> %s', (severity, occurredOn, expected) => {
      const result = computeLimitation({
        severity,
        occurredOn: day(occurredOn),
        receivedOn: null,
        years: YEARS,
      });

      expect(iso(result.endsOn)).toBe(expected);
    });

    it('treats the century year 2100 as not a leap year and 2400 as one', () => {
      expect(iso(addYearsKeepingDay(day('2000-02-29'), 100))).toBe(
        '2100-02-28',
      );
      expect(iso(addYearsKeepingDay(day('2000-02-29'), 400))).toBe(
        '2400-02-29',
      );
    });
  });

  describe('other boundary dates', () => {
    it.each([
      ['the last day of the year', '2019-12-31', '2029-12-31'],
      ['the first day of the year', '2019-01-01', '2029-01-01'],
      ['the 28th of February in a leap year', '2020-02-28', '2030-02-28'],
      ['the 1st of March after a leap day', '2020-03-01', '2030-03-01'],
      ['the 31st of a long month', '2019-07-31', '2029-07-31'],
    ])('keeps the day and the month on %s', (_label, occurredOn, expected) => {
      const result = computeLimitation({
        severity: CapDoToiPham.NGHIEM_TRONG,
        occurredOn: day(occurredOn),
        receivedOn: null,
        years: YEARS,
      });

      expect(iso(result.endsOn)).toBe(expected);
    });

    it('computes a very old record from the past (E-12): a decision of 1999 is long expired but still computed', () => {
      const result = computeLimitation({
        severity: CapDoToiPham.IT_NGHIEM_TRONG,
        occurredOn: day('1999-05-17'),
        receivedOn: null,
        years: YEARS,
      });

      expect(iso(result.endsOn)).toBe('2004-05-17');
    });

    it('returns a new Date and leaves the input untouched', () => {
      const occurredOn = day('2020-02-29');
      const result = computeLimitation({
        severity: CapDoToiPham.IT_NGHIEM_TRONG,
        occurredOn,
        receivedOn: null,
        years: YEARS,
      });

      expect(result.endsOn).not.toBe(occurredOn);
      expect(iso(occurredOn)).toBe('2020-02-29');
    });
  });

  describe('calendar arithmetic is done in UTC only', () => {
    it('uses no local-time accessor, so the result cannot depend on the time zone of the process', () => {
      // Jest gives a test its own copy of process.env, so changing TZ inside a test proves nothing. What keeps the
      // function independent of the zone is that it never touches a local getter or setter; this pins exactly that.
      const source = readFileSync(
        join(__dirname, 'limitation.ts'),
        'utf8',
      ).replace(/\/\/.*$/gm, '');
      expect(source).not.toMatch(
        /\.(get|set)(FullYear|Month|Date|Hours|Minutes|Seconds|Milliseconds|Day)\(/,
      );
      expect(source).toMatch(/\.getUTCFullYear\(/);
    });
  });

  describe('no day the offence happened: from the receipt date, provisional (AC-45)', () => {
    it('computes from the receipt date and marks it PROVISIONAL (scenario SDC-05-03: 20/05/2019 + 10 years)', () => {
      const result = computeLimitation({
        severity: CapDoToiPham.NGHIEM_TRONG,
        occurredOn: null,
        receivedOn: day('2019-05-20'),
        years: YEARS,
      });

      expect(result.status).toBe('COMPUTED');
      expect(iso(result.endsOn)).toBe('2029-05-20');
      expect(result.mode).toBe('PROVISIONAL');
      expect(result.explanation).toEqual({
        anchor: 'RECEIVED_ON',
        anchorOn: day('2019-05-20'),
        years: 10,
        severity: CapDoToiPham.NGHIEM_TRONG,
      });
    });

    it('treats a missing offence date given as undefined the same way', () => {
      const result = computeLimitation({
        severity: CapDoToiPham.RAT_NGHIEM_TRONG,
        occurredOn: undefined,
        receivedOn: day('2020-02-29'),
        years: YEARS,
      });

      expect(iso(result.endsOn)).toBe('2035-02-28');
      expect(result.mode).toBe('PROVISIONAL');
    });

    it('drops the PROVISIONAL mark as soon as the day the offence happened is added (scenario SDC-05-03 step 3)', () => {
      const input = {
        severity: CapDoToiPham.NGHIEM_TRONG,
        receivedOn: day('2019-05-20'),
        years: YEARS,
      };

      const before = computeLimitation({ ...input, occurredOn: null });
      const after = computeLimitation({
        ...input,
        occurredOn: day('2018-03-08'),
      });

      expect(before.mode).toBe('PROVISIONAL');
      expect(iso(before.endsOn)).toBe('2029-05-20');
      expect(after.mode).toBe('BY_OCCURRENCE');
      expect(iso(after.endsOn)).toBe('2028-03-08');
    });
  });

  describe('not enough data (AC-46)', () => {
    it('gives no date and says the classification is missing', () => {
      const result = computeLimitation({
        severity: null,
        occurredOn: day('2018-03-08'),
        receivedOn: day('2018-04-08'),
        years: YEARS,
      });

      expect(result).toEqual({
        status: 'INSUFFICIENT',
        endsOn: null,
        mode: null,
        explanation: null,
        missing: ['SEVERITY'],
      });
    });

    it('gives no date and says both dates are missing', () => {
      const result = computeLimitation({
        severity: CapDoToiPham.NGHIEM_TRONG,
        occurredOn: null,
        receivedOn: null,
        years: YEARS,
      });

      expect(result).toEqual({
        status: 'INSUFFICIENT',
        endsOn: null,
        mode: null,
        explanation: null,
        missing: ['DATES'],
      });
    });

    it('lists both gaps when the classification and both dates are missing', () => {
      const result = computeLimitation({
        severity: undefined,
        occurredOn: undefined,
        receivedOn: undefined,
        years: YEARS,
      });

      expect(result.status).toBe('INSUFFICIENT');
      expect(result.endsOn).toBeNull();
      expect(result.missing).toEqual(['SEVERITY', 'DATES']);
    });

    it('never guesses a date, whichever single input is missing', () => {
      const full = {
        severity: CapDoToiPham.IT_NGHIEM_TRONG,
        occurredOn: day('2022-10-10'),
        receivedOn: day('2022-11-10'),
        years: YEARS,
      };

      expect(computeLimitation({ ...full }).endsOn).not.toBeNull();
      expect(computeLimitation({ ...full, severity: null }).endsOn).toBeNull();
      expect(
        computeLimitation({ ...full, occurredOn: null, receivedOn: null })
          .endsOn,
      ).toBeNull();
    });
  });

  describe('input that is a bug of the caller, not a gap in the data', () => {
    const base = {
      severity: CapDoToiPham.NGHIEM_TRONG,
      occurredOn: day('2018-03-08'),
      receivedOn: null,
      years: YEARS,
    };

    it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
      'refuses %p as a number of years',
      (bad) => {
        expect(() =>
          computeLimitation({
            ...base,
            years: { ...YEARS, [CapDoToiPham.NGHIEM_TRONG]: bad },
          }),
        ).toThrow(RangeError);
      },
    );

    it('refuses a table that has no entry for the severity', () => {
      const withoutSeverity = Object.fromEntries(
        Object.entries(YEARS).filter(
          ([severity]) => severity !== CapDoToiPham.NGHIEM_TRONG,
        ),
      );

      expect(() =>
        computeLimitation({
          ...base,
          years: withoutSeverity as unknown as LimitationYears,
        }),
      ).toThrow(RangeError);
    });

    it('refuses an invalid Date instead of turning it into "no data"', () => {
      expect(() =>
        computeLimitation({ ...base, occurredOn: new Date('not a date') }),
      ).toThrow(RangeError);
      expect(() =>
        computeLimitation({
          ...base,
          occurredOn: null,
          receivedOn: new Date('not a date'),
        }),
      ).toThrow(RangeError);
    });

    it('refuses a year so large that the target date is not a date', () => {
      expect(() =>
        computeLimitation({
          ...base,
          years: { ...YEARS, [CapDoToiPham.NGHIEM_TRONG]: 1e9 },
        }),
      ).toThrow(RangeError);
    });
  });
});

describe('limitationUnsettlesExpiry (BR-12, G-18)', () => {
  const TODAY = day('2026-12-14');
  const at = (
    endsOn: string | null,
    limitationMode: StayLimitationMode = StayLimitationMode.MANUAL,
  ) => ({ limitationEndsOn: endsOn ? day(endsOn) : null, limitationMode });
  const PASSED = at('2025-01-01', StayLimitationMode.BY_OCCURRENCE);
  const NONE = at(null, StayLimitationMode.NOT_APPLICABLE);

  it.each([
    ['moves to a later day', PASSED, at('2030-01-01'), true],
    // The end date is the last day still running: expired from the day after.
    ['moves to today', PASSED, at('2026-12-14'), true],
    ['moves to yesterday', PASSED, at('2026-12-13'), false],
    ['moves to another day already passed', PASSED, at('2020-01-01'), false],
    ['becomes not applicable', PASSED, NONE, true],
    ['was already not applicable', NONE, NONE, false],
    [
      'keeps its day, though it is still running',
      at('2030-01-01', StayLimitationMode.BY_OCCURRENCE),
      at('2030-01-01'),
      false,
    ],
    ['can no longer be computed', PASSED, at(null), false],
  ])('a limitation that %s', (_, before, after, unsettles) => {
    expect(limitationUnsettlesExpiry(before, after, TODAY)).toBe(unsettles);
  });
});

describe('addYearsKeepingDay', () => {
  it('adds whole calendar years to a UTC calendar date', () => {
    expect(iso(addYearsKeepingDay(day('2018-03-08'), 10))).toBe('2028-03-08');
  });

  it('clamps the day to the end of a shorter target month', () => {
    expect(iso(addYearsKeepingDay(day('2024-02-29'), 1))).toBe('2025-02-28');
    expect(iso(addYearsKeepingDay(day('2024-02-29'), 4))).toBe('2028-02-29');
  });

  it('adds zero years as the same date', () => {
    expect(iso(addYearsKeepingDay(day('2024-02-29'), 0))).toBe('2024-02-29');
  });
});
