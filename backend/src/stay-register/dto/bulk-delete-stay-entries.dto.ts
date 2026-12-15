import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';

/** The most rows one bulk command takes: far above a page of the list (20), far below what holds a request for long. */
export const STAY_BULK_MAX_ITEMS = 100;

/** One row ticked on the list: the entry and the stamp the screen last read it with (BR-20), as a single delete sends. */
export class BulkStayItemDto {
  @IsString() @MaxLength(64) id!: string;
  @IsNgayThat() expectedUpdatedAt!: string;
}

/** `POST /stay-register/bulk/delete`. */
export class BulkDeleteStayEntriesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(STAY_BULK_MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => BulkStayItemDto)
  items!: BulkStayItemDto[];
}

/** `POST /stay-register/bulk/archive` and `/unarchive`: the same rows, each with its stamp. */
export class BulkArchiveStayEntriesDto extends BulkDeleteStayEntriesDto {}
