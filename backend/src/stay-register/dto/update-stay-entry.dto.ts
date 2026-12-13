import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';
import { StayEntryFieldsDto } from './create-stay-entry.dto';

/**
 * `PATCH /stay-register/entries/:id`: the cells sent are the cells changed (left out = untouched, `null` = emptied).
 * The kind of record and the register are not cells of an edit.
 */
export class UpdateStayEntryDto extends StayEntryFieldsDto {
  /** The entry as the form last read it (BR-20): a later stamp on the server is a 409. */
  @IsNgayThat() expectedUpdatedAt!: string;
}
