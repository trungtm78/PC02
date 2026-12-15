import { IntersectionType, OmitType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { CotXuatDto } from '../../common/xuat-danh-sach/cot-xuat.dto';
import { ListStayEntriesQueryDto } from './list-stay-entries.dto';

/** The most rows one selection on the list can name: a page of the list holds 20; the ceiling is generous, not a limit. */
export const STAY_EXPORT_MAX_IDS = 200;

/** The rows ticked on the list: `?ids=a&ids=b`, one value is a list of one. */
class ExportSelectionDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === undefined || Array.isArray(value) ? value : [value],
  )
  @IsArray()
  @ArrayMaxSize(STAY_EXPORT_MAX_IDS)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  ids?: string[];
}

/**
 * `GET /stay-register/export/...`: the filters, search tags and sort of the list (every page: no `page`), the columns
 * the person has on the screen (`cot`) and, for the rows ticked on the list, their ids.
 */
export class ExportStayEntriesQueryDto extends IntersectionType(
  OmitType(ListStayEntriesQueryDto, ['page'] as const),
  IntersectionType(CotXuatDto, ExportSelectionDto),
) {}
