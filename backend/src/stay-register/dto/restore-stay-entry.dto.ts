import {
  IncidentStatus,
  KetQuaPhucHoiVuAn,
  KetQuaPhucHoiVuViec,
} from '@prisma/client';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';
import { IsDay } from './create-stay-entry.dto';

/**
 * `POST /stay-register/entries/:id/restore`: "Phục hồi" (L5, S-06). Shapes only: a number, date or basis left out comes
 * back from the service as `STAY_REQUIRED_FIELD_MISSING` naming the cell, next to it (AC-37).
 */
export class RestoreStayEntryDto {
  /** The entry as the screen last read it: of two people restoring it, the second is told it changed (E-08). */
  @IsNgayThat() expectedUpdatedAt!: string;
  /** Against a confirmation sent twice: the same key gives back the restoration already done. */
  @IsOptional() @IsString() @MaxLength(100) requestKey?: string | null;
  @IsOptional() @IsString() @MaxLength(200) restoreDecisionNumber?:
    | string
    | null;
  @IsOptional() @IsDay() restoreDecisionDate?: string | null;
  @IsOptional() @IsString() @MaxLength(5000) restoreBasis?: string | null;
  /**
   * "Kết quả phục hồi": the catalogue of the column of the record the entry is linked to (an incident's, or a case's:
   * the service refuses a value of the other one).
   */
  @IsOptional()
  @IsIn([
    ...Object.values(KetQuaPhucHoiVuViec),
    ...Object.values(KetQuaPhucHoiVuAn),
  ])
  restoreResult?: string | null;
  /** Where the incident goes back to when its status before is unknown (AC-38); the rules judge the choice. */
  @IsOptional()
  @IsIn([IncidentStatus.DANG_XAC_MINH, IncidentStatus.DA_PHAN_CONG])
  chosenStatus?: string | null;
}
