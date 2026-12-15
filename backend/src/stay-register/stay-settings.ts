import { Logger } from '@nestjs/common';
import type { CapDoToiPham } from '@prisma/client';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { DEFAULT_ALERT_THRESHOLDS, type AlertThresholds } from './alert-level';
import type { LimitationYears } from './limitation';
import { StayRuleError } from './stay-errors';
import { STAY_ERROR } from './stay-register.codes';

/**
 * The settings of the stay registers (SPEC AC-55): the years of the limitation period, the three alert thresholds, the
 * review period, the days between two reminders and the days an undone restoration can still be taken back.
 *
 * This module is the ONLY place that reads these keys (`readStaySettings`) and the only one that decides what may be
 * saved under them (`assertStaySettingsChange`, called by `SettingsService.updateValue`). There is no key for the
 * deadline after a restoration: that is the versioned deadline rule `THOI_HAN_PHUC_HOI` (BR-30).
 */

export type StaySettingKey =
  | typeof SETTINGS_KEY.NAM_THOI_HIEU_IT_NGHIEM_TRONG
  | typeof SETTINGS_KEY.NAM_THOI_HIEU_NGHIEM_TRONG
  | typeof SETTINGS_KEY.NAM_THOI_HIEU_RAT_NGHIEM_TRONG
  | typeof SETTINGS_KEY.NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG
  | typeof SETTINGS_KEY.CANH_BAO_THOI_HIEU_XANH_THANG
  | typeof SETTINGS_KEY.CANH_BAO_THOI_HIEU_VANG_THANG
  | typeof SETTINGS_KEY.CANH_BAO_THOI_HIEU_DO_THANG
  | typeof SETTINGS_KEY.KY_RA_SOAT_THANG
  | typeof SETTINGS_KEY.NHAC_LAI_HET_THOI_HIEU_NGAY
  | typeof SETTINGS_KEY.HAN_HUY_PHUC_HOI_NGAY;

/** What the settings come to, as the computations of the registers take them. */
export interface StaySettings {
  limitationYears: LimitationYears;
  alertThresholds: AlertThresholds;
  /** Months after the last review (or the decision) at which an ACTIVE entry is overdue for review (BR-13). */
  reviewPeriodMonths: number;
  /** Days between two reminders of an entry whose limitation has run out (BR-11). */
  reminderRepeatDays: number;
  /** Days an undone restoration can still be taken back (AC-55). */
  undoRestoreDays: number;
}

export interface StaySettingDescriptor {
  key: StaySettingKey;
  defaultValue: number;
  /**
   * The highest value saved. SPEC only asks for a positive number; the ceiling keeps every date computable (a year
   * count of a million is no date) and is far above any figure a register would use.
   */
  max: number;
  unit: 'năm' | 'tháng' | 'ngày';
  /** The label of the settings row (the screen of the block has its own translated one). */
  label: string;
}

const YEARS_MAX = 100;
const MONTHS_MAX = 120;
const DAYS_MAX = 365;

export const STAY_SETTING_DESCRIPTORS: readonly StaySettingDescriptor[] = [
  {
    key: SETTINGS_KEY.NAM_THOI_HIEU_IT_NGHIEM_TRONG,
    defaultValue: 5,
    max: YEARS_MAX,
    unit: 'năm',
    label: 'Sổ TĐC/ĐC — số năm thời hiệu: tội ít nghiêm trọng',
  },
  {
    key: SETTINGS_KEY.NAM_THOI_HIEU_NGHIEM_TRONG,
    defaultValue: 10,
    max: YEARS_MAX,
    unit: 'năm',
    label: 'Sổ TĐC/ĐC — số năm thời hiệu: tội nghiêm trọng',
  },
  {
    key: SETTINGS_KEY.NAM_THOI_HIEU_RAT_NGHIEM_TRONG,
    defaultValue: 15,
    max: YEARS_MAX,
    unit: 'năm',
    label: 'Sổ TĐC/ĐC — số năm thời hiệu: tội rất nghiêm trọng',
  },
  {
    key: SETTINGS_KEY.NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG,
    defaultValue: 20,
    max: YEARS_MAX,
    unit: 'năm',
    label: 'Sổ TĐC/ĐC — số năm thời hiệu: tội đặc biệt nghiêm trọng',
  },
  {
    key: SETTINGS_KEY.CANH_BAO_THOI_HIEU_XANH_THANG,
    defaultValue: DEFAULT_ALERT_THRESHOLDS.greenMonths,
    max: MONTHS_MAX,
    unit: 'tháng',
    label:
      'Sổ TĐC/ĐC — cảnh báo Xanh khi còn bao nhiêu tháng thời hiệu (phải lớn hơn ngưỡng Vàng)',
  },
  {
    key: SETTINGS_KEY.CANH_BAO_THOI_HIEU_VANG_THANG,
    defaultValue: DEFAULT_ALERT_THRESHOLDS.yellowMonths,
    max: MONTHS_MAX,
    unit: 'tháng',
    label:
      'Sổ TĐC/ĐC — cảnh báo Vàng khi còn bao nhiêu tháng thời hiệu (phải lớn hơn ngưỡng Đỏ)',
  },
  {
    key: SETTINGS_KEY.CANH_BAO_THOI_HIEU_DO_THANG,
    defaultValue: DEFAULT_ALERT_THRESHOLDS.redMonths,
    max: MONTHS_MAX,
    unit: 'tháng',
    label: 'Sổ TĐC/ĐC — cảnh báo Đỏ khi còn bao nhiêu tháng thời hiệu',
  },
  {
    key: SETTINGS_KEY.KY_RA_SOAT_THANG,
    defaultValue: 1,
    max: MONTHS_MAX,
    unit: 'tháng',
    label: 'Sổ TĐC/ĐC — kỳ rà soát (số tháng)',
  },
  {
    key: SETTINGS_KEY.NHAC_LAI_HET_THOI_HIEU_NGAY,
    defaultValue: 7,
    max: DAYS_MAX,
    unit: 'ngày',
    label: 'Sổ TĐC/ĐC — số ngày giữa hai lần nhắc bản ghi đã hết thời hiệu',
  },
  {
    key: SETTINGS_KEY.HAN_HUY_PHUC_HOI_NGAY,
    defaultValue: 7,
    max: DAYS_MAX,
    unit: 'ngày',
    label: 'Sổ TĐC/ĐC — số ngày còn huỷ được một lần phục hồi',
  },
];

/**
 * Said (EventEmitter) once the settings of the registers are stored: the years recomputed every auto-computed date and
 * the thresholds moved the levels, so the bells of the whole register are due at once (SPEC L9.1). The generic settings
 * route says it; the block of the registers asks the sender directly.
 */
export const STAY_SETTINGS_SAVED_EVENT = 'stay-register.settings-saved';

export const STAY_SETTING_KEYS: readonly StaySettingKey[] =
  STAY_SETTING_DESCRIPTORS.map((descriptor) => descriptor.key);

const DESCRIPTOR_OF = new Map<string, StaySettingDescriptor>(
  STAY_SETTING_DESCRIPTORS.map((descriptor) => [descriptor.key, descriptor]),
);

export function isStaySettingKey(key: string): key is StaySettingKey {
  return DESCRIPTOR_OF.has(key);
}

function defaultOf(key: StaySettingKey): number {
  return DESCRIPTOR_OF.get(key)!.defaultValue;
}

/** The settings of a database that has no row of ours: what SPEC says. */
export const DEFAULT_STAY_SETTINGS: Readonly<StaySettings> = Object.freeze({
  limitationYears: Object.freeze({
    IT_NGHIEM_TRONG: defaultOf(SETTINGS_KEY.NAM_THOI_HIEU_IT_NGHIEM_TRONG),
    NGHIEM_TRONG: defaultOf(SETTINGS_KEY.NAM_THOI_HIEU_NGHIEM_TRONG),
    RAT_NGHIEM_TRONG: defaultOf(SETTINGS_KEY.NAM_THOI_HIEU_RAT_NGHIEM_TRONG),
    DAC_BIET_NGHIEM_TRONG: defaultOf(
      SETTINGS_KEY.NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG,
    ),
  } satisfies Record<CapDoToiPham, number>),
  alertThresholds: DEFAULT_ALERT_THRESHOLDS,
  reviewPeriodMonths: defaultOf(SETTINGS_KEY.KY_RA_SOAT_THANG),
  reminderRepeatDays: defaultOf(SETTINGS_KEY.NHAC_LAI_HET_THOI_HIEU_NGAY),
  undoRestoreDays: defaultOf(SETTINGS_KEY.HAN_HUY_PHUC_HOI_NGAY),
});

export type StaySettingCheck =
  | { ok: true; value: number }
  | { ok: false; reason: 'NOT_POSITIVE' }
  | { ok: false; reason: 'TOO_LARGE'; max: number };

/**
 * Whether `raw` (the text of a settings row, or what a form sent) is a value `key` may hold: a positive whole number,
 * written in ASCII digits, at most the ceiling of the key. Pure; the text "06" is 6, "6.5" and "" are not numbers
 * of this kind.
 */
export function checkStaySettingValue(
  key: StaySettingKey,
  raw: string,
): StaySettingCheck {
  // The route takes `@Body("value")` unvalidated, so a JSON number or null can arrive: read it as text, never throw.
  const text = String(raw ?? '').trim();
  if (!/^\d+$/.test(text)) return { ok: false, reason: 'NOT_POSITIVE' };
  const value = Number(text);
  if (value < 1) return { ok: false, reason: 'NOT_POSITIVE' };
  const { max } = DESCRIPTOR_OF.get(key)!;
  if (value > max) return { ok: false, reason: 'TOO_LARGE', max };
  return { ok: true, value };
}

/** The part of a database client this module needs: a client or a transaction of Prisma both fit. */
export interface StaySettingsReader {
  systemSetting: {
    findMany(args: {
      where: { key: { in: string[] } };
      select: { key: true; value: true };
    }): Promise<{ key: string; value: string }[]>;
  };
}

const logger = new Logger('StaySettings');

const THRESHOLD_KEYS = [
  SETTINGS_KEY.CANH_BAO_THOI_HIEU_XANH_THANG,
  SETTINGS_KEY.CANH_BAO_THOI_HIEU_VANG_THANG,
  SETTINGS_KEY.CANH_BAO_THOI_HIEU_DO_THANG,
] as const;

/** Strictly falling from green to red: a level that is equal to its neighbour would be one nobody could reach. */
function fallsStrictly({
  greenMonths,
  yellowMonths,
  redMonths,
}: AlertThresholds): boolean {
  return greenMonths > yellowMonths && yellowMonths > redMonths;
}

/** The value of each key as stored; a key with no row, or with a value its check refuses, has the default. */
async function readValues(
  db: StaySettingsReader,
): Promise<Record<StaySettingKey, number>> {
  const rows = await db.systemSetting.findMany({
    where: { key: { in: [...STAY_SETTING_KEYS] } },
    select: { key: true, value: true },
  });
  const stored = new Map(rows.map((row) => [row.key, row.value]));
  const values = {} as Record<StaySettingKey, number>;
  for (const { key, defaultValue } of STAY_SETTING_DESCRIPTORS) {
    const raw = stored.get(key);
    if (raw === undefined) {
      values[key] = defaultValue;
      continue;
    }
    const checked = checkStaySettingValue(key, raw);
    if (checked.ok) {
      values[key] = checked.value;
    } else {
      // A row that was edited by hand in the database. A list query must go on, so the default applies, loudly.
      logger.warn(
        `Setting ${key} holds ${JSON.stringify(raw)}, which is not allowed (${checked.reason}); using the default ${defaultValue}`,
      );
      values[key] = defaultValue;
    }
  }
  return values;
}

function thresholdsOf(values: Record<StaySettingKey, number>): AlertThresholds {
  return {
    greenMonths: values[SETTINGS_KEY.CANH_BAO_THOI_HIEU_XANH_THANG],
    yellowMonths: values[SETTINGS_KEY.CANH_BAO_THOI_HIEU_VANG_THANG],
    redMonths: values[SETTINGS_KEY.CANH_BAO_THOI_HIEU_DO_THANG],
  };
}

/**
 * The settings of the registers, ready to compute with: the ONLY reader of these keys. It never returns a value the
 * computations would refuse, because a corrupted row must not break a list query (`alertLevelOf` throws on thresholds
 * that do not fall): a bad value falls back to the default of its key, and thresholds that do not strictly fall come back
 * as the three defaults. Each fallback is logged as a warning naming the key; it is not an audit event (nobody changed a
 * setting). A missing row is not a fault: the default applies silently.
 */
export async function readStaySettings(
  db: StaySettingsReader,
): Promise<StaySettings> {
  const values = await readValues(db);
  let alertThresholds = thresholdsOf(values);
  if (!fallsStrictly(alertThresholds)) {
    logger.warn(
      `Alert thresholds ${alertThresholds.greenMonths} / ${alertThresholds.yellowMonths} / ${alertThresholds.redMonths} do not strictly fall from green to red; using the default thresholds`,
    );
    alertThresholds = DEFAULT_ALERT_THRESHOLDS;
  }
  return {
    limitationYears: {
      IT_NGHIEM_TRONG: values[SETTINGS_KEY.NAM_THOI_HIEU_IT_NGHIEM_TRONG],
      NGHIEM_TRONG: values[SETTINGS_KEY.NAM_THOI_HIEU_NGHIEM_TRONG],
      RAT_NGHIEM_TRONG: values[SETTINGS_KEY.NAM_THOI_HIEU_RAT_NGHIEM_TRONG],
      DAC_BIET_NGHIEM_TRONG:
        values[SETTINGS_KEY.NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG],
    },
    alertThresholds,
    reviewPeriodMonths: values[SETTINGS_KEY.KY_RA_SOAT_THANG],
    reminderRepeatDays: values[SETTINGS_KEY.NHAC_LAI_HET_THOI_HIEU_NGAY],
    undoRestoreDays: values[SETTINGS_KEY.HAN_HUY_PHUC_HOI_NGAY],
  };
}

/**
 * What an admin may save (AC-55): every value positive, at most its ceiling, and the three thresholds, once the change is
 * applied to what is stored, strictly falling from green to red. Returns the normalised text to store for each key.
 * Refuses with a code the screen puts beside the field, and changes nothing: the caller runs this and the write in
 * one transaction, so the thresholds it judged are the ones it overwrites.
 *
 * A change that leaves the thresholds alone does not read them: a stored set that was corrupted by hand must not stop
 * an admin from correcting a year count. (The stored thresholds the change is judged against go through the same
 * fallback as `readStaySettings`.)
 */
export async function assertStaySettingsChange(
  db: StaySettingsReader,
  changes: Partial<Record<string, string>>,
): Promise<Partial<Record<StaySettingKey, string>>> {
  const normalised: Partial<Record<StaySettingKey, string>> = {};
  const numbers: Partial<Record<StaySettingKey, number>> = {};
  for (const [key, raw] of Object.entries(changes)) {
    if (!isStaySettingKey(key)) {
      throw new RangeError(`${key} is not a setting of the stay registers`);
    }
    const checked = checkStaySettingValue(key, raw ?? '');
    if (!checked.ok) {
      if (checked.reason === 'TOO_LARGE') {
        throw new StayRuleError(STAY_ERROR.SETTING_TOO_LARGE, {
          field: key,
          max: checked.max,
        });
      }
      throw new StayRuleError(STAY_ERROR.SETTING_NOT_POSITIVE, { field: key });
    }
    numbers[key] = checked.value;
    normalised[key] = String(checked.value);
  }

  if (THRESHOLD_KEYS.some((key) => key in numbers)) {
    const current = await readValues(db);
    const after = thresholdsOf({ ...current, ...numbers });
    if (!fallsStrictly(after)) {
      throw new StayRuleError(
        STAY_ERROR.SETTING_THRESHOLDS_NOT_DECREASING,
        ...THRESHOLD_KEYS.map((field) => ({ field })),
      );
    }
  }
  return normalised;
}

/** One key of `assertStaySettingsChange`: the normalised text to store under it. */
export async function assertStaySettingChange(
  db: StaySettingsReader,
  key: StaySettingKey,
  raw: string,
): Promise<string> {
  const accepted = await assertStaySettingsChange(db, { [key]: raw });
  return accepted[key] as string;
}
