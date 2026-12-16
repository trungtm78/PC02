import {
  computePeriodKey,
  counterPeriodKey,
  isValidYearStart,
  numberingYear,
} from './period-key.util';

// The numbering year of the unit begins on 15 December (owner's order, 16/12/2026): a document made on
// 15/12/2026 or later carries the number of 2027. Instants are written in UTC; Vietnam is UTC+7.
describe('numberingYear', () => {
  const FROM_15_DEC = { month: 12, day: 15 };

  it('14/12/2026 23:59 in Vietnam is still the numbering year 2026', () => {
    expect(numberingYear(new Date('2026-12-14T16:59:00Z'), FROM_15_DEC)).toBe(
      2026,
    );
  });

  it('15/12/2026 00:00 in Vietnam (14/12 17:00 UTC) is already the numbering year 2027', () => {
    expect(numberingYear(new Date('2026-12-14T17:00:00Z'), FROM_15_DEC)).toBe(
      2027,
    );
  });

  it('16/12/2026, the day the switch was made, is 2027', () => {
    expect(numberingYear(new Date('2026-12-16T02:00:00Z'), FROM_15_DEC)).toBe(
      2027,
    );
  });

  it('1 January 2027 does not start another year: still 2027', () => {
    expect(numberingYear(new Date('2026-12-31T17:30:00Z'), FROM_15_DEC)).toBe(
      2027,
    );
    expect(numberingYear(new Date('2027-06-01T03:00:00Z'), FROM_15_DEC)).toBe(
      2027,
    );
  });

  it('14/12/2027 is the last day of 2027 and 15/12/2027 opens 2028', () => {
    expect(numberingYear(new Date('2027-12-14T16:59:00Z'), FROM_15_DEC)).toBe(
      2027,
    );
    expect(numberingYear(new Date('2027-12-14T17:00:00Z'), FROM_15_DEC)).toBe(
      2028,
    );
  });

  it('without a start day the numbering year is the calendar year in Vietnam, as before', () => {
    expect(numberingYear(new Date('2026-12-16T02:00:00Z'), undefined)).toBe(
      2026,
    );
    // 1 January 2027 00:30 in Vietnam is 31 December 2026 17:30 UTC.
    expect(numberingYear(new Date('2026-12-31T17:30:00Z'), undefined)).toBe(
      2027,
    );
    expect(
      numberingYear(new Date('2026-12-16T02:00:00Z'), { month: 1, day: 1 }),
    ).toBe(2026);
  });
});

describe('counterPeriodKey', () => {
  // The start day comes from the ONE setting `NAM_DANH_SO_BAT_DAU`, passed in; the template's own key is not read.
  it('a yearly counter takes the numbering year of the start day it is given', () => {
    expect(
      counterPeriodKey(
        { resetPeriod: 'YEARLY' },
        new Date('2026-12-16T02:00:00Z'),
        { month: 12, day: 15 },
      ),
    ).toBe('2027');
  });

  it('without a start day it keeps the calendar year', () => {
    expect(
      counterPeriodKey(
        { resetPeriod: 'YEARLY' },
        new Date('2026-12-16T02:00:00Z'),
        undefined,
      ),
    ).toBe('2026');
  });

  it('a yearStartsOn left on the template is not read: the setting decides', () => {
    const template = {
      resetPeriod: 'YEARLY' as const,
      yearStartsOn: { month: 12, day: 15 },
    };
    expect(
      counterPeriodKey(template, new Date('2026-12-16T02:00:00Z'), undefined),
    ).toBe('2026');
  });

  it('the start day means nothing to the other periods', () => {
    const at = new Date('2026-12-16T02:00:00Z');
    const yearStartsOn = { month: 12, day: 15 };
    expect(counterPeriodKey({ resetPeriod: 'MONTHLY' }, at, yearStartsOn)).toBe(
      '2026-12',
    );
    expect(counterPeriodKey({ resetPeriod: 'NEVER' }, at, yearStartsOn)).toBe(
      'global',
    );
  });
});

describe('isValidYearStart', () => {
  it('takes a day that exists in every year', () => {
    expect(isValidYearStart({ month: 12, day: 15 })).toBe(true);
    expect(isValidYearStart({ month: 1, day: 1 })).toBe(true);
    expect(isValidYearStart({ month: 2, day: 28 })).toBe(true);
  });

  it('refuses a day that some year has not, or not at all', () => {
    expect(isValidYearStart({ month: 2, day: 29 })).toBe(false);
    expect(isValidYearStart({ month: 2, day: 30 })).toBe(false);
    expect(isValidYearStart({ month: 4, day: 31 })).toBe(false);
    expect(isValidYearStart({ month: 13, day: 1 })).toBe(false);
    expect(isValidYearStart({ month: 12, day: 0 })).toBe(false);
    expect(isValidYearStart({ month: 1.5, day: 1 })).toBe(false);
  });
});

describe('computePeriodKey', () => {
  const thu = new Date('2026-01-01T10:00:00Z'); // Thursday — ISO W01
  const mon = new Date('2026-05-25T10:00:00Z'); // Monday  — ISO W22

  describe('YEARLY', () => {
    it('returns 4-digit year string', () => {
      expect(computePeriodKey('YEARLY', thu)).toBe('2026');
      expect(computePeriodKey('YEARLY', mon)).toBe('2026');
    });

    // v0.47 — Vietnamese timezone fix (Nghị định 30/2020)
    // Annual numbering must reset at Jan 1 00:00 ICT (UTC+7), not Jan 1 00:00 UTC.
    // Before fix: 7-hour window each Jan 1 (00:00–06:59 ICT) stamps documents with previous year.

    it('Dec 31 23:30 ICT (= Dec 31 16:30 UTC) → "2026" — same year both views', () => {
      // VN time: 2026-12-31 23:30. UTC: 2026-12-31 16:30. Both agree year=2026.
      const date = new Date('2026-12-31T16:30:00Z');
      expect(computePeriodKey('YEARLY', date, 'Asia/Ho_Chi_Minh')).toBe('2026');
    });

    it('Jan 1 06:30 ICT (= Dec 31 23:30 UTC) → "2027" — VN year is 2027, UTC year is 2026', () => {
      // VN time: 2027-01-01 06:30 (already new year). UTC: 2026-12-31 23:30 (still old year).
      // Nghị định 30/2020: counter must read VN year → "2027".
      // Current UTC-only code returns "2026" → wrong year on document = P0 bug.
      const date = new Date('2026-12-31T23:30:00Z');
      expect(computePeriodKey('YEARLY', date, 'Asia/Ho_Chi_Minh')).toBe('2027');
    });

    it('Jan 1 07:30 ICT (= Jan 1 00:30 UTC) → "2027" — both views agree', () => {
      const date = new Date('2027-01-01T00:30:00Z');
      expect(computePeriodKey('YEARLY', date, 'Asia/Ho_Chi_Minh')).toBe('2027');
    });

    it('defaults to Asia/Ho_Chi_Minh when tz omitted', () => {
      // Same boundary date as Jan 1 06:30 ICT case but no explicit tz argument.
      // Default must be VN to satisfy Nghị định 30/2020 without per-call wiring.
      const date = new Date('2026-12-31T23:30:00Z');
      expect(computePeriodKey('YEARLY', date)).toBe('2027');
    });
  });

  describe('MONTHLY', () => {
    it('returns YYYY-MM zero-padded', () => {
      expect(computePeriodKey('MONTHLY', thu)).toBe('2026-01');
      expect(computePeriodKey('MONTHLY', mon)).toBe('2026-05');
    });

    // v0.47 — month boundary across ICT vs UTC. Jan 31 23:30 UTC = Feb 1 06:30 ICT,
    // so VN month must be "2026-02" while UTC month is "2026-01".
    it('Feb 1 06:30 ICT (= Jan 31 23:30 UTC) → "2026-02" under default tz', () => {
      const date = new Date('2026-01-31T23:30:00Z');
      expect(computePeriodKey('MONTHLY', date)).toBe('2026-02');
    });

    it('Feb 1 06:30 ICT under explicit tz=UTC → "2026-01" (escape hatch still works)', () => {
      const date = new Date('2026-01-31T23:30:00Z');
      expect(computePeriodKey('MONTHLY', date, 'UTC')).toBe('2026-01');
    });
  });

  describe('WEEKLY', () => {
    it('returns YYYY-WNN ISO week zero-padded', () => {
      expect(computePeriodKey('WEEKLY', thu)).toBe('2026-W01');
      expect(computePeriodKey('WEEKLY', mon)).toBe('2026-W22');
    });

    it('handles year boundary — Jan 5 2026 (Monday) = W02', () => {
      const jan5 = new Date('2026-01-05T10:00:00Z');
      expect(computePeriodKey('WEEKLY', jan5)).toBe('2026-W02');
    });

    // v0.47 — ISO week year boundaries where civil year != ISO year.
    it('Dec 29 2025 (Monday) → "2026-W01" (ISO year ahead of civil year)', () => {
      const date = new Date('2025-12-29T10:00:00Z');
      expect(computePeriodKey('WEEKLY', date)).toBe('2026-W01');
    });

    it('Jan 1 2027 (Friday) → "2026-W53" (ISO year behind civil year)', () => {
      const date = new Date('2027-01-01T10:00:00Z');
      expect(computePeriodKey('WEEKLY', date)).toBe('2026-W53');
    });

    // ICT vs UTC week boundary — Sunday Jan 4 23:30 UTC = Mon Jan 5 06:30 ICT,
    // which is in W02 not W01 under VN tz.
    it('Mon Jan 5 06:30 ICT (= Sun Jan 4 23:30 UTC) → "2026-W02" under default tz', () => {
      const date = new Date('2026-01-04T23:30:00Z');
      expect(computePeriodKey('WEEKLY', date)).toBe('2026-W02');
    });
  });

  describe('NEVER', () => {
    it('returns "global"', () => {
      expect(computePeriodKey('NEVER', thu)).toBe('global');
    });
  });

  describe('MAX_NUMBER', () => {
    it('returns "global"', () => {
      expect(computePeriodKey('MAX_NUMBER', mon)).toBe('global');
    });
  });

  describe('unknown reset period', () => {
    it('throws on unrecognised reset period', () => {
      expect(() => computePeriodKey('DAILY' as never, thu)).toThrow(
        'Unknown resetPeriod: DAILY',
      );
    });
  });
});
