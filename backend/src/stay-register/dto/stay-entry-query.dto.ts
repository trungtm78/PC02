import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';

/** `DELETE /stay-register/entries/:id`: the entry as the screen last read it (BR-20). */
export class DeleteStayEntryQueryDto {
  @IsNgayThat() expectedUpdatedAt!: string;
}
