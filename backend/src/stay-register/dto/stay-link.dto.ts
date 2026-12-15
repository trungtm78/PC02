import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';

/** The longest search text the picker sends (a code or a part of a name). */
export const ATTACHABLE_SEARCH_MAX_LENGTH = 100;

/** `GET /stay-register/entries/:id/attachable-records` (AC-18): what the person typed; empty lists the latest. */
export class AttachableRecordsQueryDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(ATTACHABLE_SEARCH_MAX_LENGTH)
  q?: string;
}

/** `GET /stay-register/entries/:id/merge-comparison` (AC-68): the record whose entry in force the entry is compared with. */
export class MergeComparisonQueryDto {
  @IsString() @MaxLength(100) recordId!: string;
}

/** `POST /stay-register/entries/:id/attach` (AC-18, AC-67): the record, and the entry as the screen last read it (BR-20). */
export class AttachStayEntryDto {
  @IsString() @MaxLength(100) recordId!: string;
  @IsNgayThat() expectedUpdatedAt!: string;
}

/** `POST /stay-register/entries/:id/merge` (AC-68): both entries as the comparison showed them (BR-20). */
export class MergeStayEntryDto extends AttachStayEntryDto {
  @IsNgayThat() targetExpectedUpdatedAt!: string;
}
