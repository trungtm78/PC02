import 'reflect-metadata';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';
import { STAY_ACCUSED_MAX } from '../stay-entry.limits';
import { StayEntryFieldsDto } from './create-stay-entry.dto';
import { StayAccusedDto } from './stay-accused.dto';

/**
 * `PATCH /stay-register/entries/:id`: the cells sent are the cells changed (left out = untouched, `null` = emptied).
 * The kind of record and the register are not cells of an edit.
 */
export class UpdateStayEntryDto extends StayEntryFieldsDto {
  /** The entry as the form last read it (BR-20): a later stamp on the server is a 409. */
  @IsNgayThat() expectedUpdatedAt!: string;
  /**
   * The WHOLE list of accused as the form holds it (left out = untouched, `[]` = nobody accused): rows with the id of a
   * stored one are edited, rows without are added, stored rows not sent are removed, the order sent is the order stored.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(STAY_ACCUSED_MAX)
  @ValidateNested({ each: true })
  @Type(() => StayAccusedDto)
  accused?: StayAccusedDto[];
}
