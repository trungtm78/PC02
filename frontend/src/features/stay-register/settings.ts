/**
 * The settings block of the registers (S-12, AC-55): the keys, the shapes the server answers with, and its client
 * (`StaySettingsController` of `backend/src/stay-register/stay-register.controller.ts`). Values are sent as typed; the
 * server refuses with the code of the field (`STAY_SETTING_NOT_POSITIVE`, `STAY_SETTING_TOO_LARGE`,
 * `STAY_SETTING_THRESHOLDS_NOT_DECREASING`, `details[].field` naming the key).
 */
import { api } from '@/lib/api';

/** The keys, as `backend/src/stay-register/stay-settings.ts` names them, in the order of the block. */
export const STAY_SETTING_KEYS = [
  'NAM_THOI_HIEU_IT_NGHIEM_TRONG',
  'NAM_THOI_HIEU_NGHIEM_TRONG',
  'NAM_THOI_HIEU_RAT_NGHIEM_TRONG',
  'NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG',
  'CANH_BAO_THOI_HIEU_XANH_THANG',
  'CANH_BAO_THOI_HIEU_VANG_THANG',
  'CANH_BAO_THOI_HIEU_DO_THANG',
  'KY_RA_SOAT_THANG',
  'NHAC_LAI_HET_THOI_HIEU_NGAY',
  'HAN_HUY_PHUC_HOI_NGAY',
] as const;
export type StaySettingKey = (typeof STAY_SETTING_KEYS)[number];

export type StaySettingValues = Record<StaySettingKey, number>;

/** "N bản ghi sẽ đổi mức" before a save (`POST /stay-register/settings/impact`). */
export interface StaySettingsImpact {
  levelChanges: number;
  dateChanges: number;
}

/** `PUT /stay-register/settings`. */
export interface StaySettingsSaved {
  values: StaySettingValues;
  changedKeys: StaySettingKey[];
  recomputedEntries: number;
}

const SETTINGS = '/stay-register/settings';
const data = <T>(response: { data: T }): T => response.data;

export const staySettingsApi = {
  read: () => api.get<StaySettingValues>(SETTINGS).then(data),
  /** What the change would do, writing nothing. */
  impact: (values: Record<string, string>) =>
    api.post<StaySettingsImpact>(`${SETTINGS}/impact`, { values }).then(data),
  /** One transaction: a change of the years has recomputed the auto-computed dates when it answers. */
  save: (values: Record<string, string>) => api.put<StaySettingsSaved>(SETTINGS, { values }).then(data),
};
