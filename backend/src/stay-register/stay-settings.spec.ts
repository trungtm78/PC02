import { readFileSync } from 'fs';
import { join } from 'path';
import { Logger } from '@nestjs/common';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { DEFAULT_ALERT_THRESHOLDS } from './alert-level';
import { StayRuleError } from './stay-errors';
import { STAY_ERROR } from './stay-register.codes';
import {
  DEFAULT_STAY_SETTINGS,
  STAY_SETTING_DESCRIPTORS,
  STAY_SETTING_KEYS,
  assertStaySettingChange,
  assertStaySettingsChange,
  checkStaySettingValue,
  isStaySettingKey,
  readStaySettings,
  type StaySettingKey,
  type StaySettingsReader,
} from './stay-settings';

/** A reader over an in-memory table of rows; remembers the query it was asked. */
function readerOf(rows: Record<string, string>): {
  db: StaySettingsReader;
  findMany: jest.Mock;
} {
  const findMany = jest.fn(({ where }: { where: { key: { in: string[] } } }) =>
    Promise.resolve(
      Object.entries(rows)
        .filter(([key]) => where.key.in.includes(key))
        .map(([key, value]) => ({ key, value })),
    ),
  );
  return {
    db: { systemSetting: { findMany } } as StaySettingsReader,
    findMany,
  };
}

const K = SETTINGS_KEY;

/** What a call rejected with, as a stay rule error (fails the test when it resolved or threw something else). */
async function refusal(promise: Promise<unknown>): Promise<StayRuleError> {
  const error: unknown = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(StayRuleError);
  return error as StayRuleError;
}

describe('the keys and the defaults of the stay register settings', () => {
  it('has the ten keys of AC-55 and none for the deadline after a restoration (that is the versioned rule)', () => {
    expect([...STAY_SETTING_KEYS].sort()).toEqual(
      [
        K.NAM_THOI_HIEU_IT_NGHIEM_TRONG,
        K.NAM_THOI_HIEU_NGHIEM_TRONG,
        K.NAM_THOI_HIEU_RAT_NGHIEM_TRONG,
        K.NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG,
        K.CANH_BAO_THOI_HIEU_XANH_THANG,
        K.CANH_BAO_THOI_HIEU_VANG_THANG,
        K.CANH_BAO_THOI_HIEU_DO_THANG,
        K.KY_RA_SOAT_THANG,
        K.NHAC_LAI_HET_THOI_HIEU_NGAY,
        K.HAN_HUY_PHUC_HOI_NGAY,
      ].sort(),
    );
    expect(STAY_SETTING_KEYS).not.toContain(K.THOI_HAN_PHUC_HOI);
    expect(STAY_SETTING_KEYS.every((key) => !key.startsWith('THOI_HAN_'))).toBe(
      true,
    );
  });

  it('describes every key once, with a default that its own check accepts', () => {
    expect(STAY_SETTING_DESCRIPTORS.map((d) => d.key).sort()).toEqual(
      [...STAY_SETTING_KEYS].sort(),
    );
    for (const d of STAY_SETTING_DESCRIPTORS) {
      expect(checkStaySettingValue(d.key, String(d.defaultValue))).toEqual({
        ok: true,
        value: d.defaultValue,
      });
      expect(d.label.length).toBeGreaterThan(0);
    }
  });

  it('defaults are the SPEC values: 5/10/15/20 years, 12/6/3 months, review 1 month, reminder 7 days, undo window 7 days', () => {
    expect(DEFAULT_STAY_SETTINGS).toEqual({
      limitationYears: {
        IT_NGHIEM_TRONG: 5,
        NGHIEM_TRONG: 10,
        RAT_NGHIEM_TRONG: 15,
        DAC_BIET_NGHIEM_TRONG: 20,
      },
      alertThresholds: { greenMonths: 12, yellowMonths: 6, redMonths: 3 },
      reviewPeriodMonths: 1,
      reminderRepeatDays: 7,
      undoRestoreDays: 7,
    });
    expect(DEFAULT_STAY_SETTINGS.alertThresholds).toEqual(
      DEFAULT_ALERT_THRESHOLDS,
    );
  });

  it('knows its own keys and nobody else’s', () => {
    expect(isStaySettingKey(K.KY_RA_SOAT_THANG)).toBe(true);
    expect(isStaySettingKey(K.THOI_HAN_PHUC_HOI)).toBe(false);
    expect(isStaySettingKey(K.TWO_FA_ENABLED)).toBe(false);
    expect(isStaySettingKey('toString')).toBe(false);
  });
});

describe('checkStaySettingValue: one value of one key', () => {
  const years = K.NAM_THOI_HIEU_IT_NGHIEM_TRONG;
  const days = K.NHAC_LAI_HET_THOI_HIEU_NGAY;

  it('never throws on a value that is not a string (the route does not validate the body): a number is read as text, the rest is refused', () => {
    // `@Body('value')` is not validated, so JSON can carry a number, a boolean, null or an object.
    expect(checkStaySettingValue(years, 7 as unknown as string)).toEqual({
      ok: true,
      value: 7,
    });
    expect(checkStaySettingValue(years, 0 as unknown as string)).toEqual({
      ok: false,
      reason: 'NOT_POSITIVE',
    });
    for (const odd of [true, null, undefined, {}, [], 1.5] as unknown[]) {
      expect(checkStaySettingValue(years, odd as string)).toEqual({
        ok: false,
        reason: 'NOT_POSITIVE',
      });
    }
  });

  it('accepts a positive whole number and normalises it (spaces, leading zeros)', () => {
    expect(checkStaySettingValue(years, '6')).toEqual({ ok: true, value: 6 });
    expect(checkStaySettingValue(years, ' 06 ')).toEqual({
      ok: true,
      value: 6,
    });
  });

  it.each(['0', '-1', '', '   ', 'abc', '7.5', '1e3', '+3', '٣'])(
    'refuses %p as not a positive whole number',
    (raw) => {
      expect(checkStaySettingValue(years, raw)).toEqual({
        ok: false,
        reason: 'NOT_POSITIVE',
      });
    },
  );

  it('refuses a value above the ceiling of its key, a ceiling that keeps every date computable', () => {
    expect(checkStaySettingValue(years, '100')).toEqual({
      ok: true,
      value: 100,
    });
    expect(checkStaySettingValue(years, '101')).toEqual({
      ok: false,
      reason: 'TOO_LARGE',
      max: 100,
    });
    expect(checkStaySettingValue(days, '365')).toEqual({
      ok: true,
      value: 365,
    });
    expect(checkStaySettingValue(days, '366')).toEqual({
      ok: false,
      reason: 'TOO_LARGE',
      max: 365,
    });
    expect(checkStaySettingValue(days, '9'.repeat(40))).toMatchObject({
      ok: false,
      reason: 'TOO_LARGE',
    });
  });
});

describe('readStaySettings: the one place that reads these keys', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it('gives every default when the database has no row, without a warning', async () => {
    const { db } = readerOf({});
    expect(await readStaySettings(db)).toEqual(DEFAULT_STAY_SETTINGS);
    expect(warn).not.toHaveBeenCalled();
  });

  it('asks for its own ten keys only, in one query', async () => {
    const { db, findMany } = readerOf({});
    await readStaySettings(db);
    expect(findMany).toHaveBeenCalledTimes(1);
    const [args] = findMany.mock.calls[0] as [
      { where: { key: { in: string[] } } },
    ];
    expect([...args.where.key.in].sort()).toEqual(
      [...STAY_SETTING_KEYS].sort(),
    );
  });

  it('reads what is stored, key by key, leaving the others at their default', async () => {
    const { db } = readerOf({
      [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: '6',
      [K.NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG]: '25',
      [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '18',
      [K.CANH_BAO_THOI_HIEU_VANG_THANG]: '9',
      [K.KY_RA_SOAT_THANG]: '2',
      [K.NHAC_LAI_HET_THOI_HIEU_NGAY]: '14',
      [K.HAN_HUY_PHUC_HOI_NGAY]: '3',
    });
    expect(await readStaySettings(db)).toEqual({
      limitationYears: {
        IT_NGHIEM_TRONG: 6,
        NGHIEM_TRONG: 10,
        RAT_NGHIEM_TRONG: 15,
        DAC_BIET_NGHIEM_TRONG: 25,
      },
      alertThresholds: { greenMonths: 18, yellowMonths: 9, redMonths: 3 },
      reviewPeriodMonths: 2,
      reminderRepeatDays: 14,
      undoRestoreDays: 3,
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('a corrupted value falls back to the default of that key alone, with a warning naming the key', async () => {
    const { db } = readerOf({
      [K.NAM_THOI_HIEU_NGHIEM_TRONG]: '0',
      [K.KY_RA_SOAT_THANG]: 'monthly',
      [K.NHAC_LAI_HET_THOI_HIEU_NGAY]: '99999',
      [K.HAN_HUY_PHUC_HOI_NGAY]: '4',
    });
    const settings = await readStaySettings(db);
    expect(settings.limitationYears.NGHIEM_TRONG).toBe(10);
    expect(settings.reviewPeriodMonths).toBe(1);
    expect(settings.reminderRepeatDays).toBe(7);
    expect(settings.undoRestoreDays).toBe(4);
    const said = (warn.mock.calls as unknown[][]).map(([line]) => String(line));
    expect(said).toHaveLength(3);
    expect(said.join('\n')).toContain(K.NAM_THOI_HIEU_NGHIEM_TRONG);
    expect(said.join('\n')).toContain(K.KY_RA_SOAT_THANG);
    expect(said.join('\n')).toContain(K.NHAC_LAI_HET_THOI_HIEU_NGAY);
  });

  it.each([
    ['rising from green to red', '6', '12', '3'],
    ['equal neighbours', '12', '6', '6'],
    ['all equal', '6', '6', '6'],
    ['a rising pair after a default fills the gap', '5', null, null],
  ])(
    'thresholds that do not strictly fall (%s) come back as the three defaults, so the alert level never throws',
    async (_name, green, yellow, red) => {
      const rows: Record<string, string> = {
        [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: '7',
        [K.CANH_BAO_THOI_HIEU_XANH_THANG]: green,
      };
      if (yellow !== null) rows[K.CANH_BAO_THOI_HIEU_VANG_THANG] = yellow;
      if (red !== null) rows[K.CANH_BAO_THOI_HIEU_DO_THANG] = red;
      const settings = await readStaySettings(readerOf(rows).db);
      expect(settings.alertThresholds).toEqual(DEFAULT_ALERT_THRESHOLDS);
      // The other settings are not touched by the thresholds' fallback.
      expect(settings.limitationYears.IT_NGHIEM_TRONG).toBe(7);
      expect(warn).toHaveBeenCalledTimes(1);
      const [[line]] = warn.mock.calls as unknown[][];
      expect(String(line)).toContain('thresholds');
    },
  );

  it('a corrupted threshold counts as its default before the order is judged', async () => {
    const { db } = readerOf({
      [K.CANH_BAO_THOI_HIEU_VANG_THANG]: 'six',
      [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '9',
    });
    const settings = await readStaySettings(db);
    // yellow fell back to 6, then 9 / 6 / 3 is a valid order and is kept.
    expect(settings.alertThresholds).toEqual({
      greenMonths: 9,
      yellowMonths: 6,
      redMonths: 3,
    });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('works inside a transaction: only a systemSetting.findMany is needed', async () => {
    const reader: StaySettingsReader = {
      systemSetting: { findMany: jest.fn().mockResolvedValue([]) },
    };
    await expect(readStaySettings(reader)).resolves.toEqual(
      DEFAULT_STAY_SETTINGS,
    );
  });
});

describe('assertStaySettingsChange: what an admin may save (AC-55)', () => {
  const none = (): StaySettingsReader => readerOf({}).db;

  it('returns the normalised text of each accepted value', async () => {
    await expect(
      assertStaySettingsChange(none(), {
        [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: ' 06 ',
        [K.KY_RA_SOAT_THANG]: '2',
      }),
    ).resolves.toEqual({
      [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: '6',
      [K.KY_RA_SOAT_THANG]: '2',
    });
  });

  it.each([
    ['zero threshold', K.CANH_BAO_THOI_HIEU_DO_THANG, '0'],
    ['zero years', K.NAM_THOI_HIEU_NGHIEM_TRONG, '0'],
    ['negative years', K.NAM_THOI_HIEU_IT_NGHIEM_TRONG, '-1'],
    ['zero review period', K.KY_RA_SOAT_THANG, '0'],
    ['empty reminder days', K.NHAC_LAI_HET_THOI_HIEU_NGAY, ''],
    ['text for the undo window', K.HAN_HUY_PHUC_HOI_NGAY, 'seven'],
  ] as [string, StaySettingKey, string][])(
    'refuses %s with the "not positive" code and the field',
    async (_name, key, raw) => {
      const error = await refusal(
        assertStaySettingsChange(none(), { [key]: raw }),
      );
      expect(error.code).toBe(STAY_ERROR.SETTING_NOT_POSITIVE);
      expect(error.getResponse()).toEqual({
        code: STAY_ERROR.SETTING_NOT_POSITIVE,
        details: [{ field: key }],
      });
    },
  );

  it('refuses a value above the ceiling with the "too large" code, the field and the ceiling', async () => {
    const error = await refusal(
      assertStaySettingsChange(none(), {
        [K.NAM_THOI_HIEU_NGHIEM_TRONG]: '101',
      }),
    );
    expect(error.code).toBe(STAY_ERROR.SETTING_TOO_LARGE);
    expect(error.getResponse()).toEqual({
      code: STAY_ERROR.SETTING_TOO_LARGE,
      details: [{ field: K.NAM_THOI_HIEU_NGHIEM_TRONG, max: 100 }],
    });
  });

  it('a value that is not positive is reported before the order of the thresholds (UAT lượt 3: 12/6/0)', async () => {
    const error = await refusal(
      assertStaySettingsChange(none(), {
        [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '12',
        [K.CANH_BAO_THOI_HIEU_VANG_THANG]: '6',
        [K.CANH_BAO_THOI_HIEU_DO_THANG]: '0',
      }),
    );
    expect(error.code).toBe(STAY_ERROR.SETTING_NOT_POSITIVE);
  });

  it.each([
    ['6/12/3 (rising)', '6', '12', '3'],
    ['12/6/6 (equal)', '12', '6', '6'],
    ['3/3/3', '3', '3', '3'],
  ])(
    'refuses the three thresholds %s with the "not decreasing" code naming all three fields',
    async (_name, green, yellow, red) => {
      const error = await refusal(
        assertStaySettingsChange(none(), {
          [K.CANH_BAO_THOI_HIEU_XANH_THANG]: green,
          [K.CANH_BAO_THOI_HIEU_VANG_THANG]: yellow,
          [K.CANH_BAO_THOI_HIEU_DO_THANG]: red,
        }),
      );
      expect(error.code).toBe(STAY_ERROR.SETTING_THRESHOLDS_NOT_DECREASING);
      expect(error.getResponse()).toEqual({
        code: STAY_ERROR.SETTING_THRESHOLDS_NOT_DECREASING,
        details: [
          { field: K.CANH_BAO_THOI_HIEU_XANH_THANG },
          { field: K.CANH_BAO_THOI_HIEU_VANG_THANG },
          { field: K.CANH_BAO_THOI_HIEU_DO_THANG },
        ],
      });
    },
  );

  it('accepts a strictly falling set, 18/9/3 among others', async () => {
    await expect(
      assertStaySettingsChange(none(), {
        [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '18',
        [K.CANH_BAO_THOI_HIEU_VANG_THANG]: '9',
        [K.CANH_BAO_THOI_HIEU_DO_THANG]: '3',
      }),
    ).resolves.toEqual({
      [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '18',
      [K.CANH_BAO_THOI_HIEU_VANG_THANG]: '9',
      [K.CANH_BAO_THOI_HIEU_DO_THANG]: '3',
    });
  });

  it('one threshold alone is judged against the two stored ones (default 12/6/3: green 6 is refused, 18 is accepted)', async () => {
    const error = await refusal(
      assertStaySettingsChange(none(), {
        [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '6',
      }),
    );
    expect(error.code).toBe(STAY_ERROR.SETTING_THRESHOLDS_NOT_DECREASING);
    await expect(
      assertStaySettingsChange(none(), {
        [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '18',
      }),
    ).resolves.toEqual({ [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '18' });
    await expect(
      assertStaySettingsChange(none(), {
        [K.CANH_BAO_THOI_HIEU_DO_THANG]: '5',
      }),
    ).resolves.toEqual({ [K.CANH_BAO_THOI_HIEU_DO_THANG]: '5' });
    const tooHigh = await refusal(
      assertStaySettingsChange(none(), {
        [K.CANH_BAO_THOI_HIEU_DO_THANG]: '6',
      }),
    );
    expect(tooHigh.code).toBe(STAY_ERROR.SETTING_THRESHOLDS_NOT_DECREASING);
  });

  it('uses the stored thresholds, not the defaults, as the neighbours of the one being changed', async () => {
    const { db } = readerOf({
      [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '24',
      [K.CANH_BAO_THOI_HIEU_VANG_THANG]: '18',
      [K.CANH_BAO_THOI_HIEU_DO_THANG]: '12',
    });
    await expect(
      assertStaySettingsChange(db, { [K.CANH_BAO_THOI_HIEU_DO_THANG]: '15' }),
    ).resolves.toEqual({ [K.CANH_BAO_THOI_HIEU_DO_THANG]: '15' });
    await refusal(
      assertStaySettingsChange(db, { [K.CANH_BAO_THOI_HIEU_DO_THANG]: '18' }),
    );
  });

  it('a change that leaves the thresholds alone does not look at them (a corrupted stored set cannot block a years edit)', async () => {
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    const { db, findMany } = readerOf({
      [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '1',
      [K.CANH_BAO_THOI_HIEU_VANG_THANG]: '5',
    });
    await expect(
      assertStaySettingsChange(db, { [K.NAM_THOI_HIEU_NGHIEM_TRONG]: '11' }),
    ).resolves.toEqual({ [K.NAM_THOI_HIEU_NGHIEM_TRONG]: '11' });
    expect(findMany).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('refuses a key that is not a stay setting', async () => {
    await expect(
      assertStaySettingsChange(none(), { [K.TWO_FA_ENABLED]: '1' }),
    ).rejects.toThrow(RangeError);
  });
});

describe('assertStaySettingChange: one key', () => {
  it('gives the text to store for it, or refuses with the same codes as the set', async () => {
    const { db } = readerOf({});
    await expect(
      assertStaySettingChange(db, K.KY_RA_SOAT_THANG, ' 03 '),
    ).resolves.toBe('3');
    const error = await refusal(
      assertStaySettingChange(db, K.KY_RA_SOAT_THANG, '0'),
    );
    expect(error.code).toBe(STAY_ERROR.SETTING_NOT_POSITIVE);
  });
});

describe('the migration that seeds the rows says what the code says', () => {
  const sql = readFileSync(
    join(
      __dirname,
      '../../prisma/migrations/20261213100000_stay_register_settings/migration.sql',
    ),
    'utf8',
  );
  const rows = [
    ...sql.matchAll(
      /\('cfg_[a-z_]+', '([A-Z_]+)', '(\d+)', '([^']+)', '([^']+)', CURRENT_TIMESTAMP\)/g,
    ),
  ].map(([, key, value, label, unit]) => ({ key, value, label, unit }));

  it('seeds every key with the default, the label and the unit of its descriptor, and nothing else', () => {
    expect(rows.map((r) => r.key).sort()).toEqual(
      [...STAY_SETTING_KEYS].sort(),
    );
    for (const d of STAY_SETTING_DESCRIPTORS) {
      expect(rows.find((r) => r.key === d.key)).toEqual({
        key: d.key,
        value: String(d.defaultValue),
        label: d.label,
        unit: d.unit,
      });
    }
  });

  it('never overwrites a row an admin has set', () => {
    expect(sql).toContain('ON CONFLICT ("key") DO NOTHING');
  });
});
