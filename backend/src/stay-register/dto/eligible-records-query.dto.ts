import { StayRecordKind, StayRegisterKind } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

/** The longest search text the box sends (a code or a part of a name). */
export const ELIGIBLE_SEARCH_MAX_LENGTH = 100;

/**
 * `GET /stay-register/eligible-records` ("Thêm từ hồ sơ", AC-29): the register that would take the record, the kind of
 * record asked for, and what the person typed (a part of the code or of the name; empty lists the latest).
 */
export class EligibleRecordsQueryDto {
  @IsIn(Object.values(StayRegisterKind)) register!: StayRegisterKind;
  @IsIn(Object.values(StayRecordKind)) recordKind!: StayRecordKind;
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(ELIGIBLE_SEARCH_MAX_LENGTH)
  q?: string;
}
