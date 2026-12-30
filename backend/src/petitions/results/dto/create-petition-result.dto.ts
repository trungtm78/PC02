import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { stripHtmlTags } from '../../../common/utils/sanitize.util';

export class CreatePetitionResultDto {
  /** Blank or too long is answered by the service with its own code, so the length is not limited here. */
  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  content?: string;

  /** Made by the client once per intended save: the same key again adds nothing. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  requestKey?: string;
}
