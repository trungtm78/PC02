import { StayRecordKind, StayRegisterKind } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, Min } from 'class-validator';
import { TheTimKiem } from '../../common/tim-kiem/the-tim-kiem.decorator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';

/** `true` / `false` of a query string; anything else is left as it came, for the validation to refuse. */
function booleanOfQuery({ value }: { value: unknown }): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

/** `GET /stay-register/entries`: one register and one kind of record, a page at a time (AC-03). */
export class ListStayEntriesQueryDto {
  @IsIn(Object.values(StayRegisterKind)) register!: StayRegisterKind;
  @IsIn(Object.values(StayRecordKind)) recordKind!: StayRecordKind;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  /** The "Đã lưu trữ" tab. */
  @IsOptional() @Transform(booleanOfQuery) @IsBoolean() archived?: boolean;
  /** Search tags `key~value`, `*` for every column (so-tam-dinh-chi.khai.ts). */
  @TheTimKiem() tk?: string[];
}

/** `DELETE /stay-register/entries/:id`: the entry as the screen last read it (BR-20). */
export class DeleteStayEntryQueryDto {
  @IsNgayThat() expectedUpdatedAt!: string;
}
