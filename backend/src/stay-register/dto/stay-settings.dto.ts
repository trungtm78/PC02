import { IsObject } from 'class-validator';

/**
 * `POST /stay-register/settings/impact` and `PUT /stay-register/settings`: a block of the settings of the registers,
 * key → value as typed (AC-55). Shape only: the values are judged by `assertStaySettingsChange`, which answers with the
 * code of the field (`STAY_SETTING_NOT_POSITIVE`, `STAY_SETTING_TOO_LARGE`, `STAY_SETTING_THRESHOLDS_NOT_DECREASING`).
 */
export class StaySettingsChangeDto {
  @IsObject() values!: Record<string, string>;
}
