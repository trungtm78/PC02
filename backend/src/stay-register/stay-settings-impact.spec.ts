import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import {
  impactOfSettings,
  staySettingValues,
  withSettingChanges,
  type SettingsImpactEntry,
} from './stay-limitation.service';
import { DEFAULT_STAY_SETTINGS, STAY_SETTING_KEYS } from './stay-settings';

/**
 * What a change of the settings does to the register before it is saved (SPEC AC-55, BR-10, F16): the number of entries
 * whose alert level moves, and of auto-computed entries whose end date moves. Expected values are worked out by hand
 * from the SPEC: D = the day of the offence + the years of the classification; the threshold of X months is D minus X
 * calendar months; from the green threshold GREEN, from the yellow one YELLOW, from the red one RED, after D EXPIRED.
 * "Today" is 11/12/2026, the reference day of the locked UAT.
 */
const K = SETTINGS_KEY;
const TODAY = new Date('2026-12-11T00:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const entry = (over: Partial<SettingsImpactEntry>): SettingsImpactEntry => ({
  register: 'SUSPENSION',
  limitationMode: 'BY_OCCURRENCE',
  limitationEndsOn: null,
  severity: null,
  occurredOn: null,
  receivedOn: null,
  ...over,
});

/** R-XANH of the UAT: Nghiêm trọng (10 years), offence 15/08/2017, D 15/08/2027. */
const R_XANH = entry({
  severity: 'NGHIEM_TRONG',
  occurredOn: day('2017-08-15'),
  limitationEndsOn: day('2027-08-15'),
});

const proposed = (changes: Record<string, string>) =>
  withSettingChanges(DEFAULT_STAY_SETTINGS, changes);

describe('withSettingChanges: the settings a save would leave', () => {
  it('replaces only the keys that are changed', () => {
    const after = proposed({
      [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: '6',
      [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '18',
      [K.KY_RA_SOAT_THANG]: '2',
    });
    expect(after.limitationYears).toEqual({
      IT_NGHIEM_TRONG: 6,
      NGHIEM_TRONG: 10,
      RAT_NGHIEM_TRONG: 15,
      DAC_BIET_NGHIEM_TRONG: 20,
    });
    expect(after.alertThresholds).toEqual({
      greenMonths: 18,
      yellowMonths: 6,
      redMonths: 3,
    });
    expect(after.reviewPeriodMonths).toBe(2);
    expect(after.reminderRepeatDays).toBe(7);
    expect(after.undoRestoreDays).toBe(7);
  });

  it('every key reaches its own field and back (staySettingValues is its inverse)', () => {
    const changes = Object.fromEntries(
      STAY_SETTING_KEYS.map((key, i) => [key, String(40 - i)]),
    );
    expect(
      staySettingValues(withSettingChanges(DEFAULT_STAY_SETTINGS, changes)),
    ).toEqual(
      Object.fromEntries(STAY_SETTING_KEYS.map((key, i) => [key, 40 - i])),
    );
  });
});

describe('impactOfSettings: N entries will change level (AC-55)', () => {
  it('thresholds 18/9/3 move R-XANH from green to yellow: its 9-month threshold 15/11/2026 has passed', () => {
    const far = entry({
      severity: 'NGHIEM_TRONG',
      occurredOn: day('2025-01-01'),
      limitationEndsOn: day('2035-01-01'),
    });
    expect(
      impactOfSettings(
        [R_XANH, far],
        DEFAULT_STAY_SETTINGS,
        proposed({
          [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '18',
          [K.CANH_BAO_THOI_HIEU_VANG_THANG]: '9',
        }),
        TODAY,
      ),
    ).toEqual({ levelChanges: 1, dateChanges: 0 });
  });

  it('a date set by hand changes level with the thresholds, never its date with the years', () => {
    const manual = entry({
      limitationMode: 'MANUAL',
      severity: 'IT_NGHIEM_TRONG',
      occurredOn: day('2022-10-10'),
      limitationEndsOn: day('2027-08-15'),
    });
    const thresholds = proposed({
      [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '18',
      [K.CANH_BAO_THOI_HIEU_VANG_THANG]: '9',
    });
    expect(
      impactOfSettings([manual], DEFAULT_STAY_SETTINGS, thresholds, TODAY),
    ).toEqual({
      levelChanges: 1,
      dateChanges: 0,
    });
    expect(
      impactOfSettings(
        [manual],
        DEFAULT_STAY_SETTINGS,
        proposed({ [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: '6' }),
        TODAY,
      ),
    ).toEqual({ levelChanges: 0, dateChanges: 0 });
  });

  it('5 → 6 years of Ít nghiêm trọng: D 20/12/2026 (red) becomes 20/12/2027 (no colour), D 01/01/2026 (expired) becomes 01/01/2027 (red)', () => {
    const red = entry({
      severity: 'IT_NGHIEM_TRONG',
      occurredOn: day('2021-12-20'),
      limitationEndsOn: day('2026-12-20'),
    });
    const expired = entry({
      severity: 'IT_NGHIEM_TRONG',
      occurredOn: day('2021-01-01'),
      limitationEndsOn: day('2026-01-01'),
    });
    const otherClass = entry({
      severity: 'NGHIEM_TRONG',
      occurredOn: day('2016-12-20'),
      limitationEndsOn: day('2026-12-20'),
    });
    expect(
      impactOfSettings(
        [red, expired, otherClass],
        DEFAULT_STAY_SETTINGS,
        proposed({ [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: '6' }),
        TODAY,
      ),
    ).toEqual({ levelChanges: 2, dateChanges: 2 });
  });

  it('a provisional entry is computed from the day of receipt, 29/02 becoming 28/02', () => {
    // 29/02/2020 + 5 = 28/02/2025 (expired); + 6 = 28/02/2026 (expired too): the date moves, the level does not.
    const provisional = entry({
      limitationMode: 'PROVISIONAL',
      severity: 'IT_NGHIEM_TRONG',
      receivedOn: day('2020-02-29'),
      limitationEndsOn: day('2025-02-28'),
    });
    expect(
      impactOfSettings(
        [provisional],
        DEFAULT_STAY_SETTINGS,
        proposed({ [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: '6' }),
        TODAY,
      ),
    ).toEqual({ levelChanges: 0, dateChanges: 1 });
  });

  it('the discontinuation register has no level: its dates move, its levels are not counted', () => {
    const discontinued = entry({
      register: 'DISCONTINUATION',
      severity: 'IT_NGHIEM_TRONG',
      occurredOn: day('2021-12-20'),
      limitationEndsOn: day('2026-12-20'),
    });
    expect(
      impactOfSettings(
        [discontinued],
        DEFAULT_STAY_SETTINGS,
        proposed({ [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: '6' }),
        TODAY,
      ),
    ).toEqual({ levelChanges: 0, dateChanges: 1 });
  });

  it('"Không áp dụng thời hiệu" and an entry that cannot be computed change nothing', () => {
    const notApplicable = entry({
      limitationMode: 'NOT_APPLICABLE',
      severity: 'IT_NGHIEM_TRONG',
      occurredOn: day('2021-12-20'),
    });
    const insufficient = entry({ occurredOn: day('2021-12-20') });
    expect(
      impactOfSettings(
        [notApplicable, insufficient],
        DEFAULT_STAY_SETTINGS,
        proposed({
          [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: '6',
          [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '18',
        }),
        TODAY,
      ),
    ).toEqual({ levelChanges: 0, dateChanges: 0 });
  });

  it('an auto entry whose stored date drifted from the rule is counted when the years change (the save recomputes it)', () => {
    const drifted = entry({
      severity: 'RAT_NGHIEM_TRONG',
      occurredOn: day('2020-05-05'),
      limitationEndsOn: day('2030-05-05'),
    });
    expect(
      impactOfSettings(
        [drifted],
        DEFAULT_STAY_SETTINGS,
        proposed({ [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: '6' }),
        TODAY,
      ),
    ).toEqual({ levelChanges: 0, dateChanges: 1 });
    // A change of the thresholds alone recomputes no date.
    expect(
      impactOfSettings(
        [drifted],
        DEFAULT_STAY_SETTINGS,
        proposed({ [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '13' }),
        TODAY,
      ),
    ).toEqual({ levelChanges: 0, dateChanges: 0 });
  });

  it('no change: nothing moves', () => {
    expect(
      impactOfSettings(
        [R_XANH],
        DEFAULT_STAY_SETTINGS,
        DEFAULT_STAY_SETTINGS,
        TODAY,
      ),
    ).toEqual({ levelChanges: 0, dateChanges: 0 });
  });
});
