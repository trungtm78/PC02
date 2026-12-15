import { IncidentStatus } from '@prisma/client';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';
import { IsDay } from './create-stay-entry.dto';

/**
 * `POST /stay-register/entries/:id/recognise-expiry`: "Ghi nhận hết thời hiệu" (L6, S-11). Shapes only: a number, date,
 * result or reason left out comes back from the service as `STAY_REQUIRED_FIELD_MISSING` naming the cell (AC-41).
 */
export class RecogniseExpiryDto {
  /** The entry as the screen last read it: of two people recording it, the second is told it changed (E-08). */
  @IsNgayThat() expectedUpdatedAt!: string;
  /** Against a confirmation sent twice: the same key gives back the recording already done. */
  @IsOptional() @IsString() @MaxLength(100) requestKey?: string | null;
  @IsOptional() @IsString() @MaxLength(200) decisionNumber?: string | null;
  @IsOptional() @IsDay() decisionDate?: string | null;
  /** An incident: the status it goes to. Left out for a case, which has no choice. */
  @IsOptional()
  @IsIn([IncidentStatus.TDC_HET_THOI_HIEU, IncidentStatus.TDC_HTH_KHONG_KT])
  result?: string | null;
  /** Required when the limitation cannot be computed (BR-12). */
  @IsOptional() @IsString() @MaxLength(5000) reason?: string | null;
}
