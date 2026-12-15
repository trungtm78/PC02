import { StayReviewPeriod } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';
import {
  BulkStayItemDto,
  STAY_BULK_MAX_ITEMS,
} from './bulk-delete-stay-entries.dto';
import { IsDay } from './create-stay-entry.dto';

/**
 * `POST /stay-register/entries/:id/reviews`: one review of an entry (L7). Shapes only: the conclusion is required and
 * the date judged by the service, with a code the screen puts beside the cell.
 */
export class CreateStayReviewDto {
  /** The entry as the screen last read it (BR-20). */
  @IsNgayThat() expectedUpdatedAt!: string;
  /** "Ngày rà soát", `YYYY-MM-DD`; left out: today. */
  @IsOptional() @IsDay() reviewedOn?: string | null;
  /** "Kỳ"; left out: "Tháng". */
  @IsOptional()
  @IsIn(Object.values(StayReviewPeriod))
  period?: StayReviewPeriod | null;
  /** "Kết luận" (directory entry). */
  @IsOptional() @IsString() @MaxLength(100) conclusionId?: string | null;
  /** "Nội dung". */
  @IsOptional() @IsString() @MaxLength(5000) content?: string | null;
}

/**
 * `POST /stay-register/entries/:id/reviews/:reviewId/correction` ("Đính chính"): what is right, nothing else. A
 * correction has no date, period or conclusion of its own; the right review, if there was one, is recorded anew.
 */
export class CorrectStayReviewDto {
  @IsNgayThat() expectedUpdatedAt!: string;
  @IsOptional() @IsString() @MaxLength(5000) content?: string | null;
}

/**
 * `POST /stay-register/reviews/bulk` (AC-53): one review for every ticked row, each row with the stamp the screen last
 * read it with. The review has the cells of `CreateStayReviewDto` but its stamp, which is the row's.
 */
export class BulkCreateStayReviewDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(STAY_BULK_MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => BulkStayItemDto)
  items!: BulkStayItemDto[];
  /** "Ngày rà soát", `YYYY-MM-DD`; left out: today. */
  @IsOptional() @IsDay() reviewedOn?: string | null;
  /** "Kỳ"; left out: "Tháng". */
  @IsOptional()
  @IsIn(Object.values(StayReviewPeriod))
  period?: StayReviewPeriod | null;
  /** "Kết luận" (directory entry). */
  @IsOptional() @IsString() @MaxLength(100) conclusionId?: string | null;
  /** "Nội dung". */
  @IsOptional() @IsString() @MaxLength(5000) content?: string | null;
}
