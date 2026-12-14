import { IsOptional, IsString, MaxLength } from 'class-validator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';

/**
 * `POST /stay-register/entries/:id/undo-restore`, `/undo-expiry`, `/unmerge` and `/reconcile` (BR-16, BR-35, BR-36):
 * the entry as the screen last read it (BR-20) and the reason, which is kept on the entry's history and never in the
 * audit. A reason left out or blank is the service's refusal (`STAY_REQUIRED_FIELD_MISSING` naming `reason`), not a
 * validation error: the person is told which cell to fill.
 */
export class StayCorrectionDto {
  @IsNgayThat() expectedUpdatedAt!: string;
  @IsOptional() @IsString() @MaxLength(2000) reason?: string | null;
}
