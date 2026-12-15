import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';

/** `POST /stay-register/entries/:id/archive` and `/unarchive`: the entry as the screen last read it (BR-20). */
export class ArchiveStayEntryDto {
  @IsNgayThat() expectedUpdatedAt!: string;
}
