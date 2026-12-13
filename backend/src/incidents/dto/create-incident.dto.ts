import { OcrOutcomeDto } from '../../ocr-import/dto/ocr-outcome.dto';
import { stripHtmlTags } from '../../common/utils/sanitize.util';
import { Transform, Type } from 'class-transformer';
import {
  IsObject,
  IsString,
  IsOptional,
  IsBoolean,
  IsArray,
  MaxLength,
  MinLength,
  ArrayMaxSize,
  ValidateNested,
} from 'class-validator';
import { IsEdtfNgayThat } from '../../common/validators/is-edtf-ngay-that.validator';
import {
  CapDoToiPham,
  LoaiNguonTin,
  LyDoKhongKhoiTo,
  LyDoTamDinhChiVuViec,
  NguonPhatTin,
  PhuongThucTiepNhan,
} from '@prisma/client';
import { IsNguonPhatTinMatchLoaiDonVu } from '../../common/validators/nguon-phat-tin-match.validator';
import { IsCatalogValue } from '../../common/validators/is-catalog-value.validator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';

export class CreateIncidentDto {
  /** Scan-intake session the form was filled from, and the analysis it was filled with. Both or neither. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  ocrPhienId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  ocrPhienBan?: string;

  /** What the officer did with each field the scans filled (names and outcomes only), for quality statistics. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => OcrOutcomeDto)
  ocrKetQua?: OcrOutcomeDto[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  acknowledgedDuplicateIds?: string[];

  // Tên vụ việc — bắt buộc, 5–255 ký tự (Table 2.2.A)
  @IsString()
  @MinLength(5, { message: 'Tên vụ việc phải có ít nhất 5 ký tự' })
  @MaxLength(255, { message: 'Tên vụ việc không được vượt quá 255 ký tự' })
  name: string;

  // Loại vụ việc — tuỳ chọn
  @IsOptional()
  @IsString()
  @MaxLength(100)
  incidentType?: string;

  // Mô tả
  @IsOptional()
  @IsString()
  description?: string;

  // Từ ngày (fromDate) — EC-05: fromDate <= toDate
  @IsOptional()
  @IsNgayThat({ message: 'Từ ngày không đúng định dạng' })
  fromDate?: string;

  // Đến ngày (toDate)
  @IsOptional()
  @IsNgayThat({ message: 'Đến ngày không đúng định dạng' })
  toDate?: string;

  // Hạn xử lý
  @IsOptional()
  @IsNgayThat({ message: 'Hạn xử lý không đúng định dạng' })
  deadline?: string;

  // Đơn vị thụ lý (ID)
  @IsOptional()
  @IsString()
  unitId?: string;

  // Điều tra viên thụ lý (ID)
  @IsOptional()
  @IsString()
  investigatorId?: string;

  // Nguồn từ đơn thư
  @IsOptional()
  @IsString()
  sourcePetitionId?: string;

  // New fields for full VuViec workflow
  @IsOptional()
  @IsString()
  doiTuongCaNhan?: string;

  @IsOptional()
  @IsString()
  doiTuongToChuc?: string;

  @IsOptional()
  @IsCatalogValue('LOAI_NGUON_TIN', {
    message: 'loaiDonVu phải là TO_GIAC, TIN_BAO hoặc KIEN_NGHI_KHOI_TO',
  })
  loaiDonVu?: LoaiNguonTin;

  // v0.31.0.0 — Nguồn phát tin (Đ.144 BLTTHS): cascading từ loaiDonVu.
  // @IsCatalogValue kiểm thuộc danh mục; @IsNguonPhatTinMatchLoaiDonVu kiểm quan hệ cha-con (cùng nguồn registry).
  @IsOptional()
  @IsCatalogValue('NGUON_PHAT_TIN', {
    message: 'nguonPhatTin không hợp lệ (Đ.144 BLTTHS)',
  })
  @IsNguonPhatTinMatchLoaiDonVu()
  nguonPhatTin?: NguonPhatTin;

  // v0.31.0.0 — Phương thức tiếp nhận (TT 28/2020/TT-BCA Đ.6): 5 phương thức.
  @IsOptional()
  @IsCatalogValue('PHUONG_THUC_TIEP_NHAN', {
    message:
      'phuongThucTiepNhan phải là một trong 5 phương thức TT 28/2020/TT-BCA Đ.6',
  })
  phuongThucTiepNhan?: PhuongThucTiepNhan;

  @IsOptional()
  @IsString()
  benVu?: string;

  @IsOptional()
  @IsString()
  donViGiaiQuyet?: string;

  @IsOptional()
  @IsNgayThat({ message: 'Ngày đề xuất không đúng định dạng' })
  ngayDeXuat?: string;

  @IsOptional()
  @IsString()
  canBoNhapId?: string;

  @IsOptional()
  @IsString()
  assignedTeamId?: string;

  @IsOptional()
  @IsString()
  linkedPetitionId?: string;

  // Nghiệp vụ BLTTHS
  @IsOptional()
  @IsString()
  soQuyetDinh?: string;

  @IsOptional()
  @IsNgayThat()
  ngayQuyetDinh?: string;

  // Field-parity hệ thống cũ (giai đoạn nguồn tin)
  @IsOptional()
  @IsString()
  soQDPhanCongNguonTin?: string;

  @IsOptional()
  @IsNgayThat()
  ngayQDPhanCongNguonTin?: string;

  @IsOptional()
  @IsString()
  canCuKhongKhoiTo?: string;

  @IsOptional()
  @IsString()
  canCuTamDinhChi?: string;

  @IsOptional()
  @IsString()
  phanLoaiDanSuText?: string;

  @IsOptional()
  @IsArray()
  @IsCatalogValue('LY_DO_KHONG_KHOI_TO', {
    each: true,
    message:
      'lyDoKhongKhoiTo phải là căn cứ thuộc danh mục theo Điều 157 BLTTHS 2015',
  })
  lyDoKhongKhoiTo?: LyDoKhongKhoiTo[];

  // PR-8 MULTI: căn cứ tạm đình chỉ vụ việc (Đ.148) — chọn nhiều
  @IsOptional()
  @IsArray()
  @IsCatalogValue('LY_DO_TAM_DINH_CHI_VU_VIEC', { each: true })
  lyDoTamDinhChiVuViec?: LyDoTamDinhChiVuViec[];

  @IsOptional()
  @IsString()
  lyDoTamDinhChi?: string;

  @IsOptional()
  @IsString()
  lyDoTamDinhChiText?: string;

  @IsOptional()
  @IsString()
  diaChiXayRa?: string;

  // Gravity of the crime (BLHS 2015 art. 9) and the day it happened: the base and the start of the limitation period
  // (BR-08, BR-22). Both optional; an empty cell arrives as null.
  @IsOptional()
  @IsCatalogValue('CAP_DO_TOI_PHAM', {
    message:
      'capDoToiPham phải là IT_NGHIEM_TRONG, NGHIEM_TRONG, RAT_NGHIEM_TRONG hoặc DAC_BIET_NGHIEM_TRONG',
  })
  capDoToiPham?: CapDoToiPham;

  @IsOptional()
  @IsNgayThat({ message: 'Ngày xảy ra không đúng định dạng' })
  ngayXayRa?: string;

  @IsOptional()
  @IsString()
  sdtNguoiToGiac?: string;

  @IsOptional()
  @IsString()
  diaChiNguoiToGiac?: string;

  @IsOptional()
  @IsString()
  cmndNguoiToGiac?: string;

  // Kết quả + tình trạng (accepted on create so the form can set them
  // when a case is entered retrospectively with results already known)
  @IsOptional()
  @IsString()
  ketQuaXuLy?: string;

  // PR 5 v0.38.4.0: Wireframe 5 — Loại kết quả chuẩn hóa + Căn cứ khởi tố Đ.143
  @IsOptional()
  @IsString()
  loaiKetQua?: string;

  @IsOptional()
  @IsString()
  canCuKhoiToCode?: string;

  @IsOptional()
  @IsString()
  tinhTrangHoSo?: string;

  @IsOptional()
  @IsString()
  tinhTrangThoiHieu?: string;

  @IsOptional()
  @IsString()
  nguoiQuyetDinh?: string;

  // Field-parity hệ thống cũ — TĐC tracking + tiến độ khắc phục
  @IsOptional()
  @IsString()
  tienDoKhacPhucTDC?: string;

  @IsOptional()
  @IsString()
  tdcKhacPhucLyDoBienPhap?: string;

  @IsOptional()
  @IsString()
  tdcKhacPhucBienBan?: string;

  @IsOptional()
  @IsString()
  soQuyetDinhTamDinhChiVV?: string;

  @IsOptional()
  @IsNgayThat()
  ngayTamDinhChiVV?: string;

  @IsOptional()
  @IsString()
  soQuyetDinhPhucHoiVV?: string;

  @IsOptional()
  @IsNgayThat()
  ngayPhucHoiVV?: string;

  // Field-parity tab "Vụ việc TĐC" form cũ (old: ngay_thang_nam_het_thoi_hieu_vu_viec)
  @IsOptional()
  @IsNgayThat()
  ngayHetThoiHieuVV?: string;

  // PR-6 — QĐ không khởi tố riêng + cờ xác định tạm dừng (parity Vụ việc)
  @IsOptional()
  @IsString()
  soQDKhongKhoiTo?: string;

  @IsOptional()
  @IsNgayThat()
  ngayQDKhongKhoiTo?: string;

  @IsOptional()
  @IsBoolean()
  xacDinhVuViecTamDung?: boolean;

  @IsOptional()
  laCongNgheCaoVV?: boolean;

  // ── Field-parity ĐẦY ĐỦ (feat/legacy-field-parity): field intake hệ cũ Vụ việc ──
  @IsOptional() @IsString() nhanXet?: string;
  @IsOptional() @IsNgayThat() ngayTiepNhanNguonTin?: string;
  @IsOptional() @IsString() loaiThongTin?: string;
  @IsOptional() @IsNgayThat() ngayVietDon?: string;
  /** Ngày viết đơn thiếu thành phần (EDTF) — cùng quy ước Đơn thư, thêm 21/09/2026. */
  @IsOptional() @IsEdtfNgayThat() ngayVietDonEdtf?: string;
  /**
   * Ngày viết đơn GHI NGUYÊN VĂN như trên giấy. KHÔNG kiểm hình dạng, có chủ ý: đặt luật nào
   * ở đây là chặn lại đúng thứ cột này sinh ra để chứa (hồ sơ gộp nhiều đơn, "Không ghi ngày").
   */
  // Lọc HTML như Đơn thư: một cột, một luật làm sạch. Giá trị chảy vào CÙNG hàm in.
  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(1000)
  ngayVietDonChu?: string;
  @IsOptional() @IsString() ghiChuTrungDon?: string;
  @IsOptional() @IsBoolean() baoCaoBanGiamDoc?: boolean;
  @IsOptional() @IsNgayThat() ngayGiaoDonViGiaiQuyet?: string;
  @IsOptional() @IsString() toiDanhBanDau?: string;
  @IsOptional() @IsString() soPhieuChuyen?: string;
  @IsOptional() @IsNgayThat() ngayPhieuChuyen?: string;
  @IsOptional() @IsString() doVatTaiLieuKemTheo?: string;
  @IsOptional() @IsString() phanLoaiToiPhamLinhVuc?: string;
  @IsOptional() @IsString() phanLoaiHoSoNoiBo?: string;
  @IsOptional() @IsString() lanhDaoToTung?: string;
  @IsOptional() @IsString() dieuTraVien?: string;
  @IsOptional() @IsString() dieuTraVienPhuongXa?: string;
  @IsOptional() @IsString() noiCapCccd?: string;
  @IsOptional() @IsNgayThat() ngayCapCccd?: string;
  @IsOptional() @IsString() deXuat?: string;
  @IsOptional() @IsString() yeuCauBoSung?: string;
  @IsOptional() @IsString() ghiChuKhac?: string;

  // ── Ba cột hệ cũ thêm 27/08/2026 ────────────────────────────────────────────────────
  // Thiếu khai ở đây thì `forbidNonWhitelisted` đá CẢ lời gọi bằng 400, tức không tạo/sửa
  // được vụ việc nào — kể cả vụ không đụng gì tới ba ô này. Đúng sự cố `sttCu` (#259).
  @IsOptional() @IsString() crimeChinhId?: string;
  @IsOptional() @IsString() phanLoaiNguonTinBanDau?: string;
  @IsOptional() @IsString() baoCaoBanGiamDocText?: string;

  // ── Ba ô hệ cũ mà form 10 tab (27/08/2026) bắt đầu gửi lên ────────────────────────────
  // Cột đã có sẵn trong lược đồ và bộ di trú vẫn đổ vào, chỉ là form chưa từng hiện chúng.
  // Thiếu khai ở đây thì `forbidNonWhitelisted` đá CẢ lời gọi bằng 400.
  @IsOptional() @IsString() chuyenTuDonVi?: string;
  @IsOptional() @IsString() chuyenDenDonVi?: string;
  @IsOptional() @IsString() sinhNamNguoiToGiac?: string;

  /**
   * Field hệ cũ dạng cấu trúc — ô của bố cục 10 tab mà Vụ việc chưa có cột riêng.
   *
   * Form gửi ngay ở màn TẠO MỚI. Thiếu khai ở đây thì `forbidNonWhitelisted` đá cả lời gọi
   * bằng 400, tức không tạo được vụ việc nào.
   */
  @IsOptional() @IsObject() metadata?: Record<string, unknown>;
}
