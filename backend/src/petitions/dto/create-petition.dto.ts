import { OcrOutcomeDto } from '../../ocr-import/dto/ocr-outcome.dto';
import { DAU_GIO_PHUT } from '../../common/utils/thoi-gian-vn.util';
import {
  IsString,
  IsArray,
  IsObject,
  IsOptional,
  IsEnum,
  IsEmail,
  IsNotEmpty,
  MaxLength,
  Matches,
  IsBoolean,
  IsNumber,
  ValidateIf,
  IsIn,
  ArrayMaxSize,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { PetitionStatus, LoaiDon, HuongXuLyDon } from '@prisma/client';
import { stripHtmlTags } from '../../common/utils/sanitize.util';
import { IsCatalogValue } from '../../common/validators/is-catalog-value.validator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';
import { IsEdtfNgayThat } from '../../common/validators/is-edtf-ngay-that.validator';
import { SdtNguyenDonHopLe } from '../../common/validators/sdt-nguyen-don.validator';

// Giá trị hợp lệ của discriminator "phân loại nguồn tin ban đầu" (khớp form cũ /doi-1/Them).
// Bảo vệ integrity ở tầng API (FE đã giới hạn bằng <select>).
export const PHAN_LOAI_NGUON_TIN_VALUES = [
  'don-cong-van-ban-dau',
  'vu-viec-ban-dau',
  'vu-viec-nguon-tin',
  'vu-an-ban-dau',
  'tra-ho-so-ban-dau',
  'huong-dan-ban-dau',
  'trao-doi-chuyen-an',
  'luat-su',
  'uy-thac-dieu-tra',
  'kien-nghi-vks',
  'cong-van-don-doc-phuc-hoi-tdc',
] as const;

// Re-export so other modules can import from this DTO file
export { PetitionStatus, LoaiDon };

export class CreatePetitionDto {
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
  // Số tiếp nhận — unique. Optional: engine sinh khi không cung cấp
  @IsOptional()
  @Transform(({ value }) => {
    const stripped = stripHtmlTags(value);
    return typeof stripped === 'string'
      ? stripped.trim() || undefined
      : stripped;
  })
  @IsString()
  @MaxLength(50)
  stt?: string;

  // Ngày tiếp nhận — bắt buộc, không được là tương lai
  @IsNgayThat()
  receivedDate: string;

  // Giờ tiếp nhận "HH:mm" 24 giờ (giờ VN), tuỳ chọn. `null` = không biết giờ / xoá giờ khi sửa (IsOptional bỏ qua null và
  // undefined). Rỗng "" KHÔNG hợp lệ: FE gửi null khi ô trống (quy ước `oHeCu`).
  @IsOptional()
  @IsString()
  @Matches(DAU_GIO_PHUT, { message: 'Giờ tiếp nhận phải theo dạng HH:mm 24 giờ (ví dụ 09:30)' })
  gioTiepNhan?: string | null;

  // Tên người gửi — bắt buộc khi tạo mới, TRỪ đơn nặc danh (khớp validate FE).
  @ValidateIf((o) => !o.senderIsAnonymous)
  @IsNotEmpty({ message: 'Tên người gửi là bắt buộc (trừ đơn nặc danh)' })
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(255)
  senderName?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(255)
  unit?: string;

  @IsOptional()
  @IsString()
  enteredById?: string;

  // The shape is judged by `sender-identity.rule.ts`, and only when the value changes: old records hold notes here
  // ("1980 và 1985", up to 81 characters) and must stay savable for their other fields.
  @IsOptional()
  @IsString()
  @MaxLength(100)
  senderBirthYear?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(500)
  senderAddress?: string;

  /**
   * Bắt buộc khi TẠO MỚI và CHỈ KHI nguồn đơn là nộp trực tiếp (trừ đơn nặc danh).
   *
   * Người nộp đứng trước mặt thì lấy được số; đơn đến bằng bưu điện hay do đơn vị khác chuyển
   * thì không, nên ép nhập là ép cán bộ BỊA một số — dữ liệu rác mà vẫn tốn thời gian gõ.
   *
   * `laNguonTrucTiep` là hàm THUẦN trên tên đã chuẩn hoá, nên chạy được ngay trong `ValidateIf`
   * (đồng bộ, không chạm cơ sở dữ liệu) và trình duyệt gọi ĐÚNG hàm ấy ở `validate.ts`. Một
   * luật, một bản cài đặt, hai đầu không thể lệch nhau.
   *
   * Nới "bắt buộc" KHÔNG phải nới "hợp lệ": `@Matches` vẫn áp cho mọi nguồn.
   *
   * `UpdatePetitionDto = PartialType` → tự optional khi cập nhật.
   */
  /**
   * KHÔNG `@IsOptional()`: nó bỏ qua mọi validator khi ô vắng mặt, mà "vắng mặt" CHÍNH LÀ
   * trường hợp cần chặn khi nguồn đơn là nộp trực tiếp. Validator tự xử lý ô rỗng/vắng.
   */
  @SdtNguyenDonHopLe()
  senderPhone?: string;

  @IsOptional()
  @IsEmail({}, { message: 'Email không đúng định dạng' })
  @MaxLength(255)
  senderEmail?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(255)
  suspectedPerson?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(500)
  suspectedAddress?: string;

  // Nhóm hạn — TUỲ CHỌN từ 14/09/2026: form chỉ còn ô "Loại thông tin", máy chủ tự suy nhóm hạn
  // từ danh mục (petitions/loai-thong-tin.rule.ts). Gửi thì vẫn phải thuộc danh mục.
  @IsOptional()
  @IsCatalogValue('LOAI_DON', {
    message:
      'Loại đơn thư không hợp lệ — chọn: Tố cáo, Khiếu nại, Kiến nghị hoặc Phản ánh',
  })
  petitionType: LoaiDon;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  priority?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(1000)
  summary?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  detailContent?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  attachmentsNote?: string;

  @IsOptional()
  @IsNgayThat()
  deadline?: string;

  @IsOptional()
  @IsString()
  assignedToId?: string;

  // Cán bộ ĐỀ XUẤT — người ký mục "Cán bộ đề xuất" trên Phiếu đề xuất.
  // FE mặc định điền người đang đăng nhập, cho phép đổi sang cán bộ khác.
  @IsOptional()
  @IsString()
  @MaxLength(30)
  canBoDeXuatId?: string;

  // FK Team (Petition.assignedTeamId) — paired with `unit` text label.
  // FE pre-fills both so DataScope team-filter matches the user's primary team.
  @IsOptional()
  @IsString()
  assignedTeamId?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  notes?: string;

  @IsOptional()
  @IsEnum(PetitionStatus)
  status?: PetitionStatus;

  // v0.47 PR3.1 — Nội dung phiếu đề xuất (T11). Tất cả optional vì chỉ cần khi
  // officer chuẩn bị xuất docx, và phục vụ nhiều doc types khác nhau.

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(5000)
  nhanThay?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(5000)
  deXuat?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(1000)
  raSoatTrung?: string;

  @IsOptional()
  @IsBoolean()
  baoCaoBanGiamDoc?: boolean;

  /** Ngày ghi trên đơn — chỉ có giá trị khi cán bộ nhập ĐỦ ba phần (xem `ngayVietDonEdtf`). */
  @IsOptional()
  @IsNgayThat()
  petitionDate?: string;

  /**
   * Ngày viết đơn theo EDTF Level 1 (ISO 8601-2) khi giấy tờ ghi THIẾU thành phần:
   * `2026-12-15` · `2026-12-XX` · `2026-XX-XX`.
   *
   * Nhập đủ thì đi kèm `petitionDate`; nhập thiếu thì `petitionDate` để TRỐNG — không bao giờ
   * bịa ngày 01. Chuỗi EDTF sắp xếp đúng thứ tự thời gian bằng so chuỗi, và lọc tháng chạy
   * bằng tiền tố.
   */
  @IsOptional()
  @IsEdtfNgayThat()
  ngayVietDonEdtf?: string;

  /**
   * Ngày viết đơn GHI NGUYÊN VĂN như trên giấy.
   *
   * Không kiểm hình dạng, CÓ CHỦ Ý. Đo prod 21/09/2026: 4.454/46.129 hồ sơ mang giá trị không
   * đọc ra được một ngày — hồ sơ GỘP nhiều đơn ("19/4/2021 (03 đơn), 20/4/2021 (9 đơn), …")
   * hoặc ghi chú ("Không ghi ngày"). Đặt bất kỳ luật hình dạng nào ở đây là chặn lại đúng thứ
   * cột này sinh ra để chứa.
   *
   * Vẫn chốt ĐỘ DÀI: chuỗi thật dài nhất đo được ~230 ký tự, nên 1.000 là rộng rãi mà không
   * để ai nhét cả một tệp vào cột in ra chứng từ.
   */
  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(1000)
  ngayVietDonChu?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(500)
  nguonDon?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(255)
  subTeamAssigned?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(2000)
  lyDoChuyen?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(1000)
  canCuPhapLy?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(5000)
  huongDanKhoiKien?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(2000)
  lyDoTraDon?: string;

  // ── Field-parity hệ thống cũ (giai đoạn tiếp nhận) ──
  // Same as `senderBirthYear`: judged by `sender-identity.rule.ts` when it changes.
  @IsOptional()
  @IsString()
  @MaxLength(100)
  senderIdNumber?: string;

  @IsOptional()
  @IsNgayThat()
  senderIdIssueDate?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(255)
  senderIdIssuePlace?: string;

  @IsOptional()
  @IsBoolean()
  senderIsAnonymous?: boolean;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(255)
  loaiThongTin?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(255)
  soPhieuChuyen?: string;

  @IsOptional()
  @IsNgayThat()
  ngayPhieuChuyen?: string;

  @IsOptional()
  @IsNgayThat()
  ngayTiepNhanNguonTin?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(500)
  toiDanhBanDau?: string;

  // Tội danh chính — FK master Crime. Required khi tạo mới (trừ nặc danh).
  @ValidateIf((o) => !o.senderIsAnonymous)
  @IsNotEmpty({ message: 'Tội danh chính là bắt buộc (trừ đơn nặc danh)' })
  @IsString()
  crimeChinhId?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(500)
  noiXayRa?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(255)
  noiXayRaPhuongXa?: string;

  @IsOptional()
  @IsNgayThat()
  ngayXayRa?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(100)
  loaiToiPham?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(1000)
  phuongThucThuDoan?: string;

  @IsOptional()
  @IsNgayThat()
  ngayGiaoDonViGiaiQuyet?: string;

  @IsOptional()
  @IsBoolean()
  laCongNgheCao?: boolean;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(255)
  lanhDaoToTung?: string;

  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  // No length here: `PetitionResultService.append` refuses a new text that is too long with its own code, and an old
  // result longer than that must not stop the form from saving the other fields (SPEC BR-09).
  ketQuaXuLyKhac?: string;

  // Field-parity hệ thống cũ — Ủy thác điều tra
  @IsOptional()
  @IsNgayThat()
  thoiHanUTDT?: string;

  // ── Field-parity bổ sung tab "Thông tin" form cũ /doi-1/Them (2026-06-26) ──
  @IsOptional()
  @IsNgayThat()
  ngayDeXuat?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(100)
  @IsIn(PHAN_LOAI_NGUON_TIN_VALUES as unknown as string[])
  phanLoaiNguonTin?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(255)
  dieuTraVien?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  // 500 chứ không phải 255: đo dữ liệu cũ ngày 27/08/2026, giá trị dài nhất là 329 ký tự.
  // Giới hạn ngắn hơn dữ liệu thật không chặn được gì — nó chỉ khiến hồ sơ di trú mở ra sửa
  // được nhưng lưu lại không được, và cán bộ không có cách nào biết vì sao.
  @MaxLength(500)
  donViGiaiQuyet?: string;

  // Thẩm quyền: true → xử lý nội bộ theo Tổ/Nhóm (assignedTeamId); false → chuyển đơn vị xử lý ngoài
  //
  // Đã BỎ khỏi form (09/09/2026) — nay suy ra từ `huongXuLy`. Giữ lại trong DTO cho các đường
  // gọi cũ (bộ di trú, ca kiểm) và vì cột vẫn còn; gửi cả hai thì `huongXuLy` thắng.
  @IsOptional()
  @IsBoolean()
  thuocThamQuyen?: boolean;

  /**
   * Hướng xử lý — thay ô tích "Thuộc thẩm quyền" trên form.
   *
   * Quyết định nguồn của ô "Đơn vị xử lý", câu in ở dòng "Đề xuất", ô "Kính gửi", và (chỉ khi
   * hướng THỰC SỰ đổi) trạng thái hồ sơ.
   */
  @IsOptional()
  @IsEnum(HuongXuLyDon)
  huongXuLy?: HuongXuLyDon;

  // KHÔNG DÙNG NỮA từ 10/09/2026 — form gộp còn một ô, ghi vào `donViGiaiQuyet`.
  // Giữ trong DTO để đường gọi cũ gửi lên không bị 400; máy chủ nhận rồi bỏ qua.
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(255)
  donViXuLy?: string;

  // ── Field-parity ĐẦY ĐỦ (feat/legacy-field-parity): field hệ cũ chưa có cột trên Đơn thư ──
  @IsOptional() @IsString() phanLoaiToiPhamLinhVuc?: string;
  @IsOptional() @IsString() phanLoaiHoSoNoiBo?: string;
  @IsOptional() @IsString() ghiChuKhac?: string;
  @IsOptional() @IsString() yeuCauBoSung?: string;
  @IsOptional() @IsNumber() soTienBiThietHai?: number;
  @IsOptional() @IsNumber() soLuongBiHai?: number;

  // ── Ô hệ cũ đưa về đúng vị trí trên form Đơn thư (26/08/2026) ──
  // Cột có trong lược đồ mà DTO không khai thì `forbidNonWhitelisted` đá CẢ lời gọi bằng 400,
  // chứ không bỏ qua lặng lẽ — cán bộ bấm Lưu và không lưu được gì, kể cả ô chẳng liên quan.
  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  baoCaoBanGiamDocText?: string;
  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  tinhTrang?: string;
  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  soQDPhanCongNguonTin?: string;
  @IsOptional() @IsNgayThat() ngayQDPhanCongNguonTin?: string;
  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  soQDTamDinhChiNguonTin?: string;
  @IsOptional() @IsNgayThat() ngayQDTamDinhChiNguonTin?: string;
  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  canCuTamDinhChiNguonTin?: string;
  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  soPhucHoiNguonTin?: string;
  @IsOptional() @IsNgayThat() ngayPhucHoiNguonTin?: string;

  /**
   * Ô hệ cũ CHƯA có cột riêng trên Đơn thư — máy chủ GỘP vào `metadata`.
   *
   * Đường SỬA nhận `metadata` từ `UpdatePetitionDto`, nhưng đường TẠO thì chưa khai. Vì
   * `forbidNonWhitelisted` đang bật, gửi `metadata` lúc tạo sẽ bị đá CẢ lời gọi bằng 400 —
   * tức không tạo được đơn thư nào.
   */
  /**
   * Số thứ tự ở hệ cũ — 31.460 đơn thư có dữ liệu, và form nay có ô sửa được.
   *
   * Thiếu khai ở đây thì `forbidNonWhitelisted` đá CẢ lời gọi bằng 400, tức không tạo được
   * đơn thư nào. Bấm thử trên máy thật 26/08/2026 mới lộ — ca kiểm không bắt được vì không
   * ca nào đối chiếu thân lời gọi với DTO.
   */
  @IsOptional()
  @Transform(({ value }) => stripHtmlTags(value))
  @IsString()
  @MaxLength(50)
  sttCu?: string;

  @IsOptional() @IsObject() metadata?: Record<string, unknown>;
}
