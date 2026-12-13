import {
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  Matches,
} from 'class-validator';
import {
  CapDoToiPham,
  IncidentStatus,
  KetQuaPhucHoiVuViec,
  LyDoKhongKhoiTo,
  LyDoTamDinhChiVuViec,
} from '@prisma/client';
import { IsCatalogValue } from '../../common/validators/is-catalog-value.validator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';

export class UpdateStatusDto {
  @IsOptional() @IsString() @MaxLength(100) decisionNumber?: string;
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsNgayThat()
  decisionDate?: string;
  /**
   * "Căn cứ" of the legacy body: of a suspension it is the clause of the register's basis, of a restoration its basis
   * (SPEC BR-31), of "Không khởi tố" the basis of that decision.
   */
  @IsOptional() @IsString() @MaxLength(2000) canCu?: string;
  @IsOptional()
  @IsCatalogValue('LY_DO_TAM_DINH_CHI_VU_VIEC', { each: true })
  lyDoTamDinhChiVuViec?: LyDoTamDinhChiVuViec[];
  @IsEnum(IncidentStatus, { message: 'Trạng thái không hợp lệ' })
  status: IncidentStatus;

  @IsOptional()
  @IsString()
  note?: string;

  // Bắt buộc khi status = KHONG_KHOI_TO (Điều 157 BLTTHS 2015)
  @IsOptional()
  @IsCatalogValue('LY_DO_KHONG_KHOI_TO', {
    message:
      'lyDoKhongKhoiTo phải là căn cứ thuộc danh mục theo Điều 157 BLTTHS 2015',
  })
  lyDoKhongKhoiTo?: LyDoKhongKhoiTo;

  @IsOptional()
  @IsNgayThat({ message: 'expectedUpdatedAt không đúng định dạng ISO 8601' })
  expectedUpdatedAt?: string;

  // ── Optional cells of the register (SPEC section 10 "API": the route takes extra optional cells) ──

  /** Suspension: the clause of the basis (điểm, khoản, điều); takes the place of `canCu` when both are sent. */
  @IsOptional() @IsString() @MaxLength(500) legalBasisClause?: string;
  /** Suspension: the content of the basis. */
  @IsOptional() @IsString() @MaxLength(5000) legalBasisContent?: string;
  /**
   * Suspension, dialog S-10: "Đơn vị lưu giữ". Left out (or the team holding the incident), that team; another one
   * must be within the person's reach of changing an entry of the register, by team.
   */
  @IsOptional() @IsString() @MaxLength(64) assignedTeamId?: string;
  /** Suspension, dialog S-10: "Cán bộ quản lý hồ sơ"; the investigator when left out. */
  @IsOptional() @IsString() @MaxLength(64) custodyOfficerId?: string;
  /** Suspension, dialog S-10: "Tình trạng hồ sơ" (directory `STAY_FILE_STATUS`). */
  @IsOptional() @IsString() @MaxLength(64) fileStatusId?: string;
  /**
   * Suspension, dialog S-10: the class of the offence and its day, the incident's own cells (BR-34), checked as an
   * edit of the incident checks them. Left out, untouched; `null` empties.
   */
  @IsOptional()
  @IsCatalogValue('CAP_DO_TOI_PHAM', {
    message:
      'capDoToiPham phải là IT_NGHIEM_TRONG, NGHIEM_TRONG, RAT_NGHIEM_TRONG hoặc DAC_BIET_NGHIEM_TRONG',
  })
  capDoToiPham?: CapDoToiPham | null;
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsNgayThat({ message: 'Ngày xảy ra không đúng định dạng' })
  ngayXayRa?: string | null;
  /** Restoration: its basis; takes the place of `canCu` when both are sent. Left out, it stays empty (BR-31). */
  @IsOptional() @IsString() @MaxLength(5000) restoreBasis?: string;
  /** Restoration: "Kết quả phục hồi". */
  @IsOptional()
  @IsEnum(KetQuaPhucHoiVuViec)
  restoreResult?: KetQuaPhucHoiVuViec;
  /**
   * Restoration of an incident whose status before is unknown (AC-38): where it goes back to. Left out, Đã phân công
   * when it has an investigator, else Đang xác minh (the rule BR-05 gives a status before that is not a working one).
   */
  @IsOptional()
  @IsIn([IncidentStatus.DANG_XAC_MINH, IncidentStatus.DA_PHAN_CONG])
  restoreTargetStatus?: IncidentStatus;
}
