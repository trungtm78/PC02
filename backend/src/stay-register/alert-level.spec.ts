import { readFileSync } from 'fs';
import { join } from 'path';
import { StayAlertLevel } from '@prisma/client';
import {
  alertLevelOf,
  alertThresholdDates,
  DEFAULT_ALERT_THRESHOLDS,
  todayInVietnam,
  type AlertThresholds,
} from './alert-level';

/** A calendar date column (`@db.Date`) as Prisma hands it over: midnight UTC. */
function day(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function levelOn(
  expiresOn: string,
  today: string,
  thresholds?: AlertThresholds,
): StayAlertLevel {
  return alertLevelOf(day(expiresOn), day(today), thresholds).level;
}

const { NONE, GREEN, YELLOW, RED, EXPIRED } = StayAlertLevel;

describe('DEFAULT_ALERT_THRESHOLDS', () => {
  it('is 12 / 6 / 3 months (SPEC BR-10)', () => {
    expect(DEFAULT_ALERT_THRESHOLDS).toEqual({
      greenMonths: 12,
      yellowMonths: 6,
      redMonths: 3,
    });
  });
});

describe('alertLevelOf', () => {
  // Every expected level below is a value written in SPEC AC-49 and in the approved scenarios SDC-05-08 to SDC-05-11,
  // not a value taken from the code under test.
  describe('boundaries of the red level, D = 28/02/2027 (scenario SDC-05-08)', () => {
    it.each([
      ['2026-11-27', YELLOW],
      ['2026-11-28', RED],
      ['2026-08-27', GREEN],
      ['2026-08-28', YELLOW],
      ['2026-02-27', NONE],
      ['2026-02-28', GREEN],
    ])('on %s the level is %s', (today, expected) => {
      expect(levelOn('2027-02-28', today)).toBe(expected);
    });
  });

  describe('a threshold date is cut back to the last day of a shorter month (scenario SDC-05-09, D = 31/05/2027)', () => {
    it.each([
      ['2027-02-27', YELLOW],
      ['2027-02-28', RED],
      ['2026-11-29', GREEN],
      ['2026-11-30', YELLOW],
      ['2026-05-30', NONE],
      ['2026-05-31', GREEN],
    ])('on %s the level is %s', (today, expected) => {
      expect(levelOn('2027-05-31', today)).toBe(expected);
    });

    it('never lets a threshold date spill into the next month', () => {
      const dates = alertThresholdDates(day('2027-05-31'));
      expect(iso(dates.redFrom)).toBe('2027-02-28');
      expect(iso(dates.yellowFrom)).toBe('2026-11-30');
      expect(iso(dates.greenFrom)).toBe('2026-05-31');
    });
  });

  describe('boundaries of the green and yellow levels, D = 15/08/2027 (scenario SDC-05-10)', () => {
    it.each([
      ['2026-08-14', NONE],
      ['2026-08-15', GREEN],
      ['2027-02-14', GREEN],
      ['2027-02-15', YELLOW],
      ['2027-05-14', YELLOW],
      ['2027-05-15', RED],
    ])('on %s the level is %s', (today, expected) => {
      expect(levelOn('2027-08-15', today)).toBe(expected);
    });
  });

  describe('the last day of the limitation is still red, the day after has expired (scenario SDC-05-11)', () => {
    it('is RED on D and EXPIRED on D + 1', () => {
      expect(levelOn('2027-02-28', '2027-02-27')).toBe(RED);
      expect(levelOn('2027-02-28', '2027-02-28')).toBe(RED);
      expect(levelOn('2027-02-28', '2027-03-01')).toBe(EXPIRED);
    });

    it('stays EXPIRED long after D', () => {
      expect(levelOn('2027-02-28', '2027-03-02')).toBe(EXPIRED);
      expect(levelOn('2027-02-28', '2031-01-01')).toBe(EXPIRED);
    });

    it('is NONE far before the first threshold', () => {
      expect(levelOn('2027-02-28', '2020-01-01')).toBe(NONE);
    });

    it('reads the day in Vietnam, not in UTC: 23:59, 00:00 and 06:30 around 01/03/2027 (VN)', () => {
      const expiresOn = day('2027-02-28');
      // 28/02/2027 23:59 VN is 16:59 UTC; 01/03/2027 00:00 VN is 17:00 UTC; 01/03/2027 06:30 VN is 23:30 UTC of 28/02.
      const beforeMidnight = alertLevelOf(
        expiresOn,
        todayInVietnam(new Date('2027-02-28T16:59:00.000Z')),
      );
      const atMidnight = alertLevelOf(
        expiresOn,
        todayInVietnam(new Date('2027-02-28T17:00:00.000Z')),
      );
      const earlyMorning = alertLevelOf(
        expiresOn,
        todayInVietnam(new Date('2027-02-28T23:30:00.000Z')),
      );

      expect(beforeMidnight.level).toBe(RED);
      expect(atMidnight.level).toBe(EXPIRED);
      expect(atMidnight.timeLeft).toEqual({ kind: 'OVERDUE', days: 1 });
      expect(earlyMorning.level).toBe(EXPIRED);
    });
  });

  describe('end dates that need the cut-back', () => {
    it('cuts 29/02/2028 back to 28/02/2027 for the 12-month threshold', () => {
      const dates = alertThresholdDates(day('2028-02-29'));
      expect(iso(dates.greenFrom)).toBe('2027-02-28');
      expect(iso(dates.yellowFrom)).toBe('2027-08-29');
      expect(iso(dates.redFrom)).toBe('2027-11-29');
      expect(levelOn('2028-02-29', '2027-02-27')).toBe(NONE);
      expect(levelOn('2028-02-29', '2027-02-28')).toBe(GREEN);
      expect(levelOn('2028-02-29', '2028-02-29')).toBe(RED);
      expect(levelOn('2028-02-29', '2028-03-01')).toBe(EXPIRED);
    });

    it('goes back across a year boundary (D = 15/01/2027)', () => {
      const dates = alertThresholdDates(day('2027-01-15'));
      expect(iso(dates.greenFrom)).toBe('2026-01-15');
      expect(iso(dates.yellowFrom)).toBe('2026-07-15');
      expect(iso(dates.redFrom)).toBe('2026-10-15');
    });

    it('keeps the last day of a 31-day month when the target month has 31 days too (D = 31/10/2027)', () => {
      const dates = alertThresholdDates(day('2027-10-31'));
      expect(iso(dates.yellowFrom)).toBe('2027-04-30');
      expect(iso(dates.redFrom)).toBe('2027-07-31');
    });
  });

  describe('thresholds are injected', () => {
    // The SPEC example of a changed setting (18 / 9 / 3).
    const custom: AlertThresholds = {
      greenMonths: 18,
      yellowMonths: 9,
      redMonths: 3,
    };

    it('uses the injected months instead of 12 / 6 / 3', () => {
      expect(levelOn('2027-08-15', '2026-02-14', custom)).toBe(NONE);
      expect(levelOn('2027-08-15', '2026-02-15', custom)).toBe(GREEN);
      expect(levelOn('2027-08-15', '2026-11-14', custom)).toBe(GREEN);
      expect(levelOn('2027-08-15', '2026-11-15', custom)).toBe(YELLOW);
      expect(levelOn('2027-08-15', '2027-05-15', custom)).toBe(RED);
      // The same day reads differently under the defaults: it is a threshold of neither.
      expect(levelOn('2027-08-15', '2026-02-15')).toBe(NONE);
    });

    it('falls back to the defaults when no thresholds are given', () => {
      expect(alertLevelOf(day('2027-08-15'), day('2026-08-15'))).toEqual(
        alertLevelOf(
          day('2027-08-15'),
          day('2026-08-15'),
          DEFAULT_ALERT_THRESHOLDS,
        ),
      );
    });

    it('accepts equal neighbouring thresholds: the heavier level wins', () => {
      const equal: AlertThresholds = {
        greenMonths: 6,
        yellowMonths: 6,
        redMonths: 3,
      };
      expect(levelOn('2027-08-15', '2027-02-14', equal)).toBe(NONE);
      expect(levelOn('2027-08-15', '2027-02-15', equal)).toBe(YELLOW);
    });

    it.each([
      ['zero', { greenMonths: 12, yellowMonths: 6, redMonths: 0 }],
      ['negative', { greenMonths: 12, yellowMonths: 6, redMonths: -3 }],
      ['not an integer', { greenMonths: 12, yellowMonths: 6.5, redMonths: 3 }],
      [
        'not a number',
        { greenMonths: 12, yellowMonths: 6, redMonths: Number.NaN },
      ],
    ])('refuses a threshold that is %s', (_name, thresholds) => {
      expect(() =>
        alertLevelOf(day('2027-02-28'), day('2026-12-01'), thresholds),
      ).toThrow(RangeError);
      expect(() => alertThresholdDates(day('2027-02-28'), thresholds)).toThrow(
        RangeError,
      );
    });

    it.each([
      ['green below yellow', { greenMonths: 5, yellowMonths: 6, redMonths: 3 }],
      ['yellow below red', { greenMonths: 12, yellowMonths: 2, redMonths: 3 }],
    ])('refuses thresholds that increase: %s', (_name, thresholds) => {
      expect(() =>
        alertLevelOf(day('2027-02-28'), day('2026-12-01'), thresholds),
      ).toThrow(RangeError);
    });
  });

  describe('the time left, for the Thời hiệu column', () => {
    it('is exactly 3 months and 0 days on the red threshold (D = 28/02/2027)', () => {
      expect(
        alertLevelOf(day('2027-02-28'), day('2026-11-28')).timeLeft,
      ).toEqual({
        kind: 'REMAINING',
        months: 3,
        days: 0,
      });
    });

    it('counts whole calendar months and then days: 2 months 3 days (SPEC AC-05 example)', () => {
      expect(
        alertLevelOf(day('2027-02-28'), day('2026-12-25')).timeLeft,
      ).toEqual({
        kind: 'REMAINING',
        months: 2,
        days: 3,
      });
    });

    it('is 0 months 0 days on the last day, and 0 months 1 day the day before', () => {
      expect(
        alertLevelOf(day('2027-02-28'), day('2027-02-28')).timeLeft,
      ).toEqual({
        kind: 'REMAINING',
        months: 0,
        days: 0,
      });
      expect(
        alertLevelOf(day('2027-02-28'), day('2027-02-27')).timeLeft,
      ).toEqual({
        kind: 'REMAINING',
        months: 0,
        days: 1,
      });
    });

    it('is also given before the first threshold, when there is no colour', () => {
      const result = alertLevelOf(day('2027-02-28'), day('2020-02-28'));
      expect(result.level).toBe(NONE);
      expect(result.timeLeft).toEqual({
        kind: 'REMAINING',
        months: 84,
        days: 0,
      });
    });

    it('cuts a month back to the last day of a short month (31/01 to 28/02 is one month)', () => {
      expect(
        alertLevelOf(day('2027-02-28'), day('2027-01-31')).timeLeft,
      ).toEqual({
        kind: 'REMAINING',
        months: 1,
        days: 0,
      });
      expect(
        alertLevelOf(day('2027-03-01'), day('2027-01-30')).timeLeft,
      ).toEqual({
        kind: 'REMAINING',
        months: 1,
        days: 1,
      });
    });

    it('counts the days over once expired: 1 day on D + 1, 30 days a month later', () => {
      expect(
        alertLevelOf(day('2027-02-28'), day('2027-03-01')).timeLeft,
      ).toEqual({ kind: 'OVERDUE', days: 1 });
      expect(
        alertLevelOf(day('2027-02-28'), day('2027-03-30')).timeLeft,
      ).toEqual({ kind: 'OVERDUE', days: 30 });
      expect(
        alertLevelOf(day('2027-02-28'), day('2028-02-28')).timeLeft,
      ).toEqual({ kind: 'OVERDUE', days: 365 });
    });

    it('never grows as the day goes by, and reaches 0 months 0 days on the last day', () => {
      const expiresOn = day('2027-05-31');
      let previous = Number.POSITIVE_INFINITY;
      for (let offset = 0; offset <= 410; offset += 1) {
        const today = new Date(
          day('2026-04-25').getTime() + offset * 86_400_000,
        );
        const { timeLeft } = alertLevelOf(expiresOn, today);
        if (timeLeft.kind === 'OVERDUE') break;
        // Months first, days second: one number that must not go up while the calendar moves forward.
        const order = timeLeft.months * 100 + timeLeft.days;
        expect(order).toBeLessThanOrEqual(previous);
        previous = order;
      }
      expect(previous).toBe(0);
    });
  });

  describe('input checks', () => {
    it('refuses an end date or a today that is not a date', () => {
      expect(() => alertLevelOf(new Date('nope'), day('2026-12-01'))).toThrow(
        RangeError,
      );
      expect(() => alertLevelOf(day('2027-02-28'), new Date('nope'))).toThrow(
        RangeError,
      );
      expect(() => alertThresholdDates(new Date('nope'))).toThrow(RangeError);
    });

    it('does not change the dates it is given', () => {
      const expiresOn = day('2027-05-31');
      const today = day('2026-12-01');
      alertLevelOf(expiresOn, today);
      alertThresholdDates(expiresOn);
      expect(iso(expiresOn)).toBe('2027-05-31');
      expect(iso(today)).toBe('2026-12-01');
    });

    it('returns fresh dates that the caller may change', () => {
      const first = alertThresholdDates(day('2027-05-31'));
      first.redFrom.setUTCFullYear(1999);
      expect(iso(alertThresholdDates(day('2027-05-31')).redFrom)).toBe(
        '2027-02-28',
      );
    });

    it('reads the calendar date in UTC, so a time of day does not move the level', () => {
      const lateOnTheLastDay = new Date('2027-02-28T23:59:59.999Z');
      expect(alertLevelOf(day('2027-02-28'), lateOnTheLastDay).level).toBe(RED);
    });
  });

  describe('purity', () => {
    it('reads dates only through UTC accessors and never the clock', () => {
      // Jest gives a test its own copy of process.env, so changing TZ inside a test proves nothing. What keeps the
      // function independent of the zone and of the clock is what the source never calls; this pins exactly that.
      const source = readFileSync(
        join(__dirname, 'alert-level.ts'),
        'utf8',
      ).replace(/\/\/.*$/gm, '');
      expect(source).not.toMatch(
        /\.(get|set)(FullYear|Month|Date|Hours|Minutes|Seconds|Milliseconds|Day)\(/,
      );
      expect(source).not.toMatch(/Date\.now\(|new Date\(\)/);
      expect(source).toMatch(/\.getUTCFullYear\(/);
    });
  });
});

describe('todayInVietnam', () => {
  it.each([
    ['2027-02-28T16:59:59.999Z', '2027-02-28'],
    ['2027-02-28T17:00:00.000Z', '2027-03-01'],
    ['2027-12-31T17:00:00.000Z', '2028-01-01'],
    ['2027-03-01T00:00:00.000Z', '2027-03-01'],
  ])(
    'maps the instant %s to the Vietnamese calendar day %s at midnight UTC',
    (instant, expected) => {
      const result = todayInVietnam(new Date(instant));
      expect(result.toISOString()).toBe(`${expected}T00:00:00.000Z`);
    },
  );

  it('refuses an instant that is not valid', () => {
    expect(() => todayInVietnam(new Date('nope'))).toThrow(RangeError);
  });
});
