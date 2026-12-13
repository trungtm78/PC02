import {
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  Matches,
} from 'class-validator';
import {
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
