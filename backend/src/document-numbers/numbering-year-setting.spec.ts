import {
  formatYearStart,
  NUMBERING_YEAR_START_DEFAULT,
  parseYearStart,
  readNumberingYearStart,
} from './numbering-year-setting';

describe('the setting of the day the numbering year begins (NAM_DANH_SO_BAT_DAU)', () => {
  describe('parseYearStart', () => {
    it.each([
      ['15/12', { month: 12, day: 15 }],
      ['01/01', { month: 1, day: 1 }],
      ['1/1', { month: 1, day: 1 }],
      [' 28/02 ', { month: 2, day: 28 }],
    ])('reads %s', (value, expected) => {
      expect(parseYearStart(value)).toEqual(expected);
    });

    it.each([
      '29/02',
      '31/04',
      '15/13',
      '00/12',
      '12-15',
      '2026-12-15',
      'abc',
      '',
      null,
      undefined,
    ])('refuses %s', (value) => {
      expect(parseYearStart(value)).toBeNull();
    });
  });

  it('writes DD/MM, and the default is 15/12', () => {
    expect(formatYearStart({ month: 1, day: 1 })).toBe('01/01');
    expect(NUMBERING_YEAR_START_DEFAULT).toBe('15/12');
  });

  describe('readNumberingYearStart', () => {
    const client = (value: string | null) => ({
      systemSetting: {
        findUnique: jest
          .fn()
          .mockResolvedValue(value === null ? null : { value }),
      },
    });

    it('reads the row of the setting', async () => {
      const db = client('15/12');
      expect(await readNumberingYearStart(db)).toEqual({ month: 12, day: 15 });
      expect(db.systemSetting.findUnique).toHaveBeenCalledWith({
        where: { key: 'NAM_DANH_SO_BAT_DAU' },
        select: { value: true },
      });
    });

    it('no row: the calendar year', async () => {
      expect(await readNumberingYearStart(client(null))).toBeUndefined();
    });

    it('a broken value: the calendar year', async () => {
      expect(await readNumberingYearStart(client('31/02'))).toBeUndefined();
    });
  });
});
