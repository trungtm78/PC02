import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';

/**
 * The three commands on the limitation of an entry (BR-09). Shapes only: a reason or a date left out comes back as
 * `STAY_REQUIRED_FIELD_MISSING` naming the cell, next to it, from the service.
 */
export class RecomputeLimitationDto {
  /** The entry as the screen last read it (BR-20). */
  @IsNgayThat() expectedUpdatedAt!: string;
}

/** `POST /stay-register/entries/:id/limitation/not-applicable`: "Không áp dụng thời hiệu". */
export class NotApplicableLimitationDto extends RecomputeLimitationDto {
  @IsOptional() @IsString() @MaxLength(2000) reason?: string | null;
}

/** `POST /stay-register/entries/:id/limitation/manual`: "Sửa tay" the last day of the limitation. */
export class ManualLimitationDto extends NotApplicableLimitationDto {
  /** A calendar day `YYYY-MM-DD` that exists (a full timestamp would be a day of some time zone). */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsNgayThat()
  endsOn?: string | null;
}
