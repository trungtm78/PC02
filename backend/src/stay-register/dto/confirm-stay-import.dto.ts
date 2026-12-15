import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  STAY_IMPORT_CHOICE,
  STAY_IMPORT_MAX_ROWS,
  type StayImportChoice,
} from '../stay-import/stay-import.codes';

/** What the person chose for one row the register has already. */
export class StayImportChoiceDto {
  @IsInt() @Min(1) rowNumber!: number;
  @IsIn(Object.values(STAY_IMPORT_CHOICE)) choice!: StayImportChoice;
}

/** `POST /stay-register/import/confirm`: the token of the preview, and a choice for each of its duplicate rows. */
export class ConfirmStayImportDto {
  @IsString() @MaxLength(64) previewId!: string;

  @IsArray()
  @ArrayMaxSize(STAY_IMPORT_MAX_ROWS)
  @ValidateNested({ each: true })
  @Type(() => StayImportChoiceDto)
  choices!: StayImportChoiceDto[];
}
