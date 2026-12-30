import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { PETITION_RESULT_PAGE_MAX } from '../petition-result.codes';

export class QueryPetitionResultsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PETITION_RESULT_PAGE_MAX)
  limit?: number;

  /** `nextCursor` of the page before: entries older than this number. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  cursor?: number;
}
