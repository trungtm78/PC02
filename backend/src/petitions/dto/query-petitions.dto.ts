import {
  IsOptional,
  IsString,
  IsInt,
  Min,
  Max,
  IsEnum,
  IsIn,
  IsBoolean,
  MaxLength,
} from 'class-validator';
import { BANDS } from '../../processing-flow/contract/processing-codes';
import { Transform, Type } from 'class-transformer';
import { LoaiDon } from '@prisma/client';
import { PetitionStatus } from './create-petition.dto';
import { PETITION_STATUS_GROUP_KEYS } from '../petitions.constants';
import { TheTimKiem } from '../../common/tim-kiem/the-tim-kiem.decorator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';

export class QueryPetitionsDto {
  /** Ô tìm cũ — máy chủ quy về thẻ "tất cả các cột" (`*`). Giữ để đường dẫn cũ vẫn dùng được. */
  @IsOptional()
  @IsString()
  search?: string;

  /**
   * Thẻ của ô tìm dạng thẻ: `khoá~giá trị`, lặp được (`?tk=nguoiGui~An&tk=stt~2026-1`). Khoá và
   * giá trị được kiểm ở `common/tim-kiem/dieu-kien.ts` (khoá lạ → 400). Giới hạn ở đây chỉ chặn
   * yêu cầu quá cỡ trước khi tới service.
   */
  @TheTimKiem()
  tk?: string[];

  @IsOptional()
  @IsEnum(PetitionStatus)
  status?: PetitionStatus;

  /**
   * Nhóm trạng thái cho drill-down thẻ thống kê (vd 'dang-xu-ly' = DANG_XU_LY +
   * CHO_PHE_DUYET). Thắng `status` khi cả hai cùng có.
   *
   * `@IsIn` chứ không phải `@IsString`: chặn key rác ngay ở cổng, fail-fast 400 thay vì
   * để lọt xuống service.
   */
  @IsOptional()
  @IsIn(PETITION_STATUS_GROUP_KEYS)
  statusGroup?: string;

  @IsOptional()
  @IsString()
  unit?: string;

  @IsOptional()
  @IsString()
  senderName?: string;

  @IsOptional()
  @IsNgayThat()
  fromDate?: string;

  @IsOptional()
  @IsNgayThat()
  toDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number = 0;

  @IsOptional()
  @IsString()
  // KHONG dat mac dinh o day: moi module co truong mac dinh rieng, quyet dinh o
  // service qua buildListOrderBy. Dat mac dinh o DAY se de len mac dinh do.
  sortBy?: string;

  @IsOptional()
  @Transform(({ value }) => (value === 'asc' ? 'asc' : 'desc'))
  sortOrder?: 'asc' | 'desc' = 'desc';

  // ── The alert column (processing flow). Read only while the switch `processing_flow_records` is on. ──
  /** Only the records whose alert is in this band. */
  @IsOptional()
  @IsIn([...BANDS])
  alertBand?: (typeof BANDS)[number];

  /** The instant the alerts are judged at: the `alertAsOf` an earlier answer of this list gave (ISO 8601). */
  @IsOptional()
  @IsNgayThat()
  @MaxLength(40)
  alertAsOf?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  overdue?: boolean;

  // v0.36.0.0: Lọc theo phường công tác (Team.wardId — cross-ward view PC02/ADMIN)
  @IsOptional()
  @IsString()
  wardTeamId?: string;

  /**
   * Màn phường/xã chưa chọn phường cụ thể: chỉ hồ sơ của tổ CÓ gắn phường (xem common/utils/to-phuong.util.ts).
   */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  chiToPhuong?: boolean;

  /**
   * Loại đơn (mã enum `LoaiDon`). Màn Đơn thư phường/xã lọc ở MÁY CHỦ từ 17/09/2026 — trước đó tải
   * 100/47.352 đơn rồi lọc tại chỗ. Mã lạ → 400 ở đây, không để lọt tới Prisma (500).
   */
  @IsOptional()
  @IsEnum(LoaiDon)
  petitionType?: LoaiDon;

  // ── Bộ lọc theo kiểu hệ cũ (25/08/2026) ─────────────────────────────────────
  // Cán bộ quen bảng lọc của hệ cũ; ba ô dưới đây là phần hệ mới còn thiếu.

  /** Mã hồ sơ. Nhận CẢ HAI dạng: `26-11171` (hệ cũ hiện) và `2026-11171` (hệ mới lưu). */
  @IsOptional()
  @IsString()
  stt?: string;

  /** STT cũ hơn (`stt_cu` của hệ cũ) — cột đã có chỉ mục. */
  @IsOptional()
  @IsString()
  sttCu?: string;

  /**
   * `NO`: the petitions with no processing result yet; `YES`: those with one, whenever it was written; `WAITING`: given to
   * a unit of the reader, not finished and not reported, whatever their date unless one is asked for.
   */
  @IsOptional()
  @IsIn(['YES', 'NO', 'WAITING'])
  reported?: 'YES' | 'NO' | 'WAITING';

  /** Cán bộ nhập hồ sơ. */
  @IsOptional()
  @IsString()
  enteredById?: string;
  /**
   * Kỳ thống kê tính theo ngày nào — `NGAY_TIEP_NHAN`, `NGAY_TAO`, hoặc `THOI_DIEM_BAO_CAO` (`PERIOD_OF_REPORT`).
   *
   * Không gửi thì lấy mặc định admin đặt trong Cài đặt hệ thống. Đây là lựa chọn TẠM THỜI
   * của cán bộ trên trang, không ghi đè cấu hình chung.
   */
  @IsOptional()
  @IsString()
  thongKeTruongNgay?: string;
}
