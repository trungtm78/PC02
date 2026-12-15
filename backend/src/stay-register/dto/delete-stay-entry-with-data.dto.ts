import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';
import { BulkStayItemDto } from './bulk-delete-stay-entries.dto';

/**
 * `DELETE /stay-register/entries/:id/with-data`: the code typed back and the entry as the screen last read it (AC-72,
 * BR-20). An empty or wrong code is the service's refusal (`STAY_DELETE_CODE_MISMATCH`), not a validation error: the
 * person is told what to do about it.
 */
export class DeleteStayEntryWithDataDto {
  @IsString() @MaxLength(64) confirmCode!: string;
  @IsNgayThat() expectedUpdatedAt!: string;

  /** The other entries of the chain the confirmation named, which are deleted with this one. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => BulkStayItemDto)
  linked?: BulkStayItemDto[];
}
