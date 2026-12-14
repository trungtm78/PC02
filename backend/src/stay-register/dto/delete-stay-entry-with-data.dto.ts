import { IsString, MaxLength } from 'class-validator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';

/**
 * `DELETE /stay-register/entries/:id/with-data`: the code typed back and the entry as the screen last read it (AC-72,
 * BR-20). An empty or wrong code is the service's refusal (`STAY_DELETE_CODE_MISMATCH`), not a validation error: the
 * person is told what to do about it.
 */
export class DeleteStayEntryWithDataDto {
  @IsString() @MaxLength(64) confirmCode!: string;
  @IsNgayThat() expectedUpdatedAt!: string;
}
