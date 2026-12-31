import type { OfficerOption } from "@/hooks/useOfficerOptions";
// ─── Types for CaseForm ─────────────────────────────────────────────────────

export type TabId =
  | "info"
  | "uy-thac"
  | "incident"
  | "case"
  | "subjects"
  | "incident-tdc"
  | "case-tdc"
  | "evidence"
  | "business-files"
  | "statistics"
  | "media";

export interface Subject {
  id: string;
  type: "Bị can" | "Bị hại" | "Luật sư" | "Nhân chứng";
  name: string;
  idNumber: string;
  dateOfBirth: string;
  address: string;
  phone: string;
  gender?: string;
  nationality?: string;
  occupation?: string;
  criminalRecord?: string;
  detentionStatus?: string;
  crimeId?: string;
}

export interface Evidence {
  id: string;
  code: string;
  name: string;
  description: string;
  quantity: number;
  unit: string;
  storageLocation: string;
  receivedDate: string;
  status: string;
  evidenceType?: string;
  entryOrder?: string;
  warehouseReceipt?: string;
}

export interface MediaFile {
  id: string;
  name: string;
  type: string;
  size: string;
  uploadDate: string;
  uploader: string;
  recordDate?: string;
  file?: File;
}

export interface CaseFormData {
  /** Client source snapshots, not a server verification or approval flag. */
  _canonicalFallbacks?: Record<string, { column: string; source: string; value: unknown; original: unknown; storage?: 'flat' | 'nested' }>;
  // ── Tab 1: Thông tin chung ──────────────────────────────────────────────
  // Thông tin hồ sơ
  caseCode: string;           // Mã hồ sơ (bắt buộc, unique, HS-YYYY-NNN)
  receiveDate: string;        // Ngày tiếp nhận (bắt buộc, không tương lai)
  receiveTime: string;        // Giờ tiếp nhận
  // v0.37.1: Provenance model — BLTTHS Đ.143 source classification (Card "Nguồn vụ án" ở đầu form)
  caseProvenance: string;     // Nguồn vụ án (CaseProvenance enum, required)
  linkedPetitionId: string;   // FK Petition gốc (required khi caseProvenance=FROM_PETITION)
  linkedIncidentId: string;   // FK Incident gốc (required khi caseProvenance=FROM_INCIDENT)
  sourceDocumentNote: string; // Ghi chú nguồn (optional, dùng cho DIRECT_DISCOVERY/TRANSFERRED/OTHER)
  expectedPetitionUpdatedAt: string; // Optimistic lock token (ISO 8601) khi link Petition
  expectedIncidentUpdatedAt: string; // Optimistic lock token (ISO 8601) khi link Incident
  autoLinkedIncidentId: string;      // Populated from API.autoLinkedIncident?.id (Branch 3 auto-create)
  // ── Ô nghiệp vụ di trú từ hệ thống cũ (lưu trong Case.metadata) ──────────
  nguonDon: string;                  // Nguồn đơn / nơi chuyển đến
  nhanXet: string;                   // Nhận xét
  biHai: string;                     // Bị hại
  noiXayRa: string;                  // Nơi xảy ra
  nghiVanDoiTuong: string;           // Nghi can
  phuongThucThuDoan: string;         // Phương thức, thủ đoạn
  ketQuaXuLyKhac: string;            // Kết quả xử lý khác
  soPhieuChuyen: string;             // Số phiếu chuyển
  dieuTraVienText: string;           // Điều tra viên (theo hệ cũ)
  sttCu: string;                     // Số thứ tự hồ sơ cũ (stt_cu)
  soHoSoCu: string;                  // STT thụ lý hệ cũ (stt) — chỉ đọc
  tenCungCap: string;                // Tên cá nhân/cơ quan cung cấp, bị hại (hệ cũ)
  sinhNamCungCap: string;            // Sinh năm người cung cấp
  cccdCungCap: string;               // CCCD người cung cấp
  ngayCapCccd: string;               // Ngày cấp CCCD
  noiCapCccd: string;                // Nơi cấp CCCD
  sdtCungCap: string;                // SĐT người cung cấp
  tinhTrang: string;                 // Tình trạng hồ sơ
  toiDanhBanDau: string;             // Tội danh ban đầu (native, cạnh cụm tội danh)
  phanLoaiToiPhamLinhVuc: string;    // Phân loại tội phạm theo lĩnh vực
  deXuatXuLy: string;                // Đề xuất xử lý
  yeuCauBoSung: string;              // Yêu cầu bổ sung

  // ── Ô hệ cũ bổ sung để form khớp bố cục `/doi-1/Them` (epic 26/08/2026) ──
  // Trước đây các ô này chỉ hiện ở panel "Thông tin nghiệp vụ bổ sung" cuối trang
  // (LegacyParityFields) hoặc không hiện ở đâu. Nay chúng nằm đúng vị trí hệ cũ.
  ngayDeXuat: string;                // Ngày/Tháng/Năm đề xuất
  phanLoaiNguonTinBanDau: string;    // Phân loại ban đầu
  loaiThongTin: string;              // Loại thông tin
  ngayPhieuChuyen: string;           // Ngày phiếu chuyển/ Công văn/ Ủy thác điều tra
  ngayTiepNhanNguonTin: string;      // Ngày tiếp nhận (theo biên bản tiếp nhận nguồn tin)
  diaChiCungCap: string;             // Địa chỉ cá nhân, cơ quan, tổ chức cung cấp, bị hại
  doVatTaiLieuKemTheo: string;       // Đồ vật, tài liệu kèm theo
  ngayVietDon: string;               // Ngày viết đơn
  ngayVietDonEdtf: string;           // Ngày viết đơn thiếu thành phần (EDTF) — 21/09/2026
  ngayVietDonChu: string;            // Ngày viết đơn GHI NGUYÊN VĂN như trên giấy
  ghiChuTrungDon: string;            // Ghi chú trùng đơn
  baoCaoBanGiamDoc: string;          // Trường hợp báo cáo Ban Giám đốc (hệ cũ là ô chữ)
  ngayGiaoDonViGiaiQuyet: string;    // Ngày giao đơn vị giải quyết
  laCongNgheCao: boolean;            // Bấm chọn nếu xác định đây là tội phạm công nghệ cao
  lanhDaoToTung: string;             // Lãnh đạo phụ trách tố tụng
  ngayXayRa: string;                 // Ngày tội phạm xảy ra
  noiXayRaPhuongXa: string;          // Nơi xảy ra (cấp phường/xã)

  // ── Tab Vụ việc hệ cũ ────────────────────────────────────────────────────
  soQDPhanCongNguonTin: string;      // Quyết định phân công giải quyết nguồn tin tội phạm
  ngayQDPhanCongNguonTin: string;
  soQDKhongKhoiTo: string;           // Quyết định Không khởi tố
  ngayQDKhongKhoiTo: string;
  canCuKhongKhoiTo: string;          // Căn cứ để ra Quyết định Không khởi tố
  lyDoKhongKhoiTo: string[];         // Lý do ra QĐ không khởi tố vụ án (BLTTHS Đ.157)
  chuyenVuViecDonViKhac: string;     // Chuyển vụ việc cho đơn vị khác
  nhapVaoVuViecSo: string;           // Nhập vào vụ việc hồ sơ khác
  phanLoaiDanSu: string;             // Phân loại dân sự

  // ── Tab Vụ việc TĐC hệ cũ ────────────────────────────────────────────────
  vuViecTamDungTruoc2015: boolean | null;   // null = chưa xác minh
  soQDTamDinhChiNguonTin: string;    // Quyết định Tạm đình chỉ nguồn tin
  ngayQDTamDinhChiNguonTin: string;
  canCuTamDinhChiNguonTin: string;
  lyDoTamDinhChiNguonTin: string[];  // Lý do tạm đình chỉ nguồn tin (BLTTHS Đ.148)
  ngayHetThoiHieuVuViec: string;     // Ngày tháng năm hết thời hiệu truy cứu TNHS
  khacPhucLyDoTDCVuViec: string;     // Biên bản, báo cáo, kế hoạch khắc phục lý do TĐC vụ việc
  tienDoKhacPhucTDCVuViec: string;   // Tiến độ khắc phục TĐC vụ việc
  soPhucHoiNguonTin: string;         // Số Phục hồi nguồn tin tội phạm
  ngayPhucHoiNguonTin: string;

  // ── Tab Vật chứng hệ cũ (ba ô chữ, khác bảng vật chứng của hệ mới) ───────
  vatChungMoTa: string;              // Loại, đặc điểm đồ vật, tài liệu, vật chứng
  lenhNhapKho: string;               // Lệnh nhập, phiếu nhập kho
  noiLuuTruBaoQuan: string;          // Nơi lưu trữ, bảo quản, kê biên, phong tỏa

  // ── Tab Vụ án hệ cũ ──────────────────────────────────────────────────────
  toiDanhChinhKhoiToId: string;      // Tội danh chính KHI KHỞI TỐ (khác tội danh nhận định ban đầu)
  caseTitle: string;          // Tiêu đề hồ sơ (bắt buộc)
  description: string;        // Mô tả chi tiết
  status: string;             // Trạng thái
  priority: string;           // Mức độ ưu tiên
  handler: string;            // Điều tra viên chính (bắt buộc)
  supervisingUnit: string;    // Đơn vị giải quyết (nhãn chữ, lưu vào Case.donViGiaiQuyet)
  assignedTeamId: string;     // FK Team đơn vị thụ lý (Case.assignedTeamId) — DataScope hoạt động dựa trên field này
  // v0.37.1: 'petitionType' (LoaiDon) removed — now a property of linked Petition, not Case.
  caseClassification: string; // Phân loại vụ án
  capDoToiPham: string;       // Mức độ tội phạm (BLHS 2015 Điều 9) — dùng cho KPI-4

  // Thông tin người tố cáo/báo tin
  reporter: string;           // Họ và tên người báo tin
  reporterIdNumber: string;   // Số CMND/CCCD
  reporterDateOfBirth: string;// Ngày sinh
  reporterDateOfBirthPrecision: string; // 'year' | 'date' — giữ ngữ nghĩa năm-only hệ cũ
  reporterGender: string;     // Giới tính
  reporterPhone: string;      // Số điện thoại
  reporterEmail: string;      // Email
  reporterAddress: string;    // Địa chỉ thường trú
  reporterNationality: string;// Quốc tịch
  reporterOccupation: string; // Nghề nghiệp
  reporterRelationToCase: string; // Quan hệ với vụ án

  // Khu vực xảy ra
  province: string;           // Tỉnh/Thành phố
  district: string;           // Quận/Huyện
  ward: string;               // Phường/Xã
  specificAddress: string;    // Địa chỉ cụ thể

  // Thông tin điều tra
  investigationStartDate: string;   // Ngày bắt đầu điều tra
  investigationDeadline: string;    // Hạn điều tra
  prosecutionOfficeAssigned: string;// VKS được phân công
  relatedCaseCode: string;          // Mã vụ án liên quan
  damageAmount: string;             // Thiệt hại ước tính
  damageDescription: string;        // Mô tả thiệt hại
  note: string;                     // Ghi chú

  // ── v0.44 UTDT fields (only relevant when caseProvenance=UY_THAC_DIEU_TRA) ──
  utdt_caseType: string;           // 'UY_THAC_DIEU_TRA' when UTDT
  utdt_donViGiao: string;          // Đơn vị giao ủy thác
  utdt_soQuyetDinhUyThac: string;  // Số QĐ/Phiếu (Mẫu 58)
  utdt_ngayTiepNhan: string;       // Ngày tiếp nhận ủy thác
  utdt_thoiHanUyThac: string;      // Thời hạn thực hiện
  utdt_loaiUyThac: string;         // LoaiUyThac enum value
  utdt_loaiThongTin: string;       // Tố giác / Trình báo ...
  utdt_ketQuaUyThac: string;       // Kết quả điều tra
  utdt_ngayTraKetQua: string;      // Ngày trả kết quả
  // Metadata UTDT fields
  utdt_lyDoKhongThucHienDuoc: string;
  utdt_ngayThongBaoKhongThucHien: string;

  // ── Tab 2: Vụ việc ─────────────────────────────────────────────────────
  incidentCode: string;
  incidentDate: string;
  incidentTime: string;
  incidentLocation: string;
  incidentDescription: string;
  incidentType: string;
  incidentLevel: string;
  incidentCause: string;
  incidentMethod: string;

  // ── Field-parity KLĐT + QĐ điều tra lại ────────────────────────────────
  soKLDT: string;           // Số kết luận điều tra
  ngayKLDT: string;         // Ngày kết luận điều tra
  soQDDieuTraLai: string;   // Số QĐ điều tra lại
  ngayQDDieuTraLai: string; // Ngày QĐ điều tra lại

  // ── Field-parity: số QĐ giai đoạn vụ án (15 cột, tất cả optional) ──────
  soQuyetDinhKhoiTo: string;   // Số QĐ khởi tố vụ án
  ngayKhoiTo: string;          // Ngày QĐ khởi tố vụ án (old ngay_quyet_dinh_khoi_to_vu_an)
  soQDNhapVuAn: string;        // Số QĐ nhập vụ án
  ngayNhapVuAn: string;        // Ngày nhập vụ án
  ghiChuNhapHoSo: string;      // Ghi chú nhập vào hồ sơ nào
  soQDTachVuAn: string;        // Số QĐ tách vụ án
  ngayTachVuAn: string;        // Ngày tách vụ án
  soQDTachHanhVi: string;      // Số QĐ tách hành vi
  ngayTachHanhVi: string;      // Ngày tách hành vi
  soQDDinhChiVuAn: string;     // Số QĐ đình chỉ vụ án
  ngayDinhChiVuAn: string;     // Ngày đình chỉ vụ án
  chuyenVuAnChoCQK: string;    // Chuyển vụ án cho CQĐT khác
  soBanAnCoHieuLuc: string;    // Số bản án có hiệu lực pháp luật
  ngayBanAnCoHieuLuc: string;  // Ngày bản án có hiệu lực pháp luật
  canCuTamDinhChiVuAn: string; // Căn cứ tạm đình chỉ vụ án
  canCuPhucHoiVuAn: string;    // Căn cứ phục hồi điều tra vụ án
  // ── PR-3 (2026-06-26): field tab "Vụ án TĐC" form cũ /doi-1/Them ──────────
  soQuyetDinhTamDinhChi: string;   // Số QĐ tạm đình chỉ vụ án
  ngayTamDinhChi: string;          // Ngày QĐ tạm đình chỉ vụ án
  lyDoTamDinhChiVuAn: string[];    // PR-8 MULTI: chọn nhiều lý do TĐC (enum LyDoTamDinhChiVuAn[])
  ngayHetThoiHieu: string;         // Ngày hết thời hiệu truy cứu TNHS vụ án
  soQuyetDinhPhucHoi: string;      // Số QĐ phục hồi điều tra vụ án
  ngayPhucHoi: string;             // Ngày QĐ phục hồi điều tra
  tdcKhacPhucLyDoBienPhap: string; // Lý do/biện pháp khắc phục TĐC
  tdcKhacPhucBienBan: string;      // Biên bản khắc phục TĐC
  // ── PR-M2: ghi chú tự do + tội danh khác cấp vụ án (multi crime id) ──────
  ghiChuKhac: string;          // Ghi chú khác (free text)
  toiDanhKhacIds: string[];    // Tội danh khác (mảng crime id)

  // ── Tab 3: Vụ án ────────────────────────────────────────────────────────
  criminalCode: string;
  criminalDate: string;
  criminalLocation: string;
  criminalType: string;
  crimeChinhId: string; // FK master Crime — tội danh chính (chuẩn như Petition)
  criminalSecondaryType: string;
  accusation: string;
  prosecutionOffice: string;
  courtName: string;
  courtHearingDate: string;
  verdict: string;
  sentence: string;

  // ── Tab 5: Vụ việc TĐC ─────────────────────────────────────────────────
  tdcIncidentCode: string;
  tdcSource: string;
  tdcReceiveDate: string;
  tdcContent: string;
  tdcResult: string;
  tdcTransferDate: string;

  // ── Tab 6: Vụ án TĐC ────────────────────────────────────────────────────
  tdcCaseCode: string;
  tdcCaseType: string;
  tdcProcessingResult: string;
  tdcClosedDate: string;

  // ── Tab 9: Thống kê 48 trường ────────────────────────────────────────────
  // Nhóm 1: Nguồn tin
  stat_sourceType: string;
  stat_sourceOrigin: string;
  stat_informantType: string;
  stat_receiveMethod: string;
  stat_urgencyLevel: string;
  stat_reportingUnit: string;
  stat_incidentDate: string;
  stat_incidentTime: string;
  stat_incidentProvince: string;
  stat_incidentDistrict: string;
  stat_incidentWard: string;
  stat_initialClassification: string;
  // Nhóm 2: Tội phạm
  stat_primaryCrime: string;
  stat_secondaryCrime: string;
  stat_crimeField: string;
  stat_crimeMethod: string;
  stat_damageAmount: string;
  stat_recoveredAmount: string;
  stat_victimCount: string;
  stat_deathCount: string;
  stat_injuryCount: string;
  stat_propertyDamage: string;
  stat_organizedCrime: string;
  stat_repeatOffender: string;
  // Nhóm 3: Đối tượng
  stat_suspectCount: string;
  stat_suspectArrested: string;
  stat_suspectDetained: string;
  stat_suspectGender: string;
  stat_suspectAge: string;
  stat_suspectEthnicity: string;
  stat_suspectNationality: string;
  stat_suspectOccupation: string;
  stat_suspectEducation: string;
  stat_suspectCriminalRecord: string;
  stat_suspectDrugRelated: string;
  stat_suspectWeaponUsed: string;
  // Nhóm 4: Kết quả
  stat_processingStatus: string;
  stat_investigationResult: string;
  stat_prosecutionResult: string;
  stat_trialResult: string;
  stat_sentencingResult: string;
  stat_closedDate: string;
  stat_processingDays: string;
  stat_evidenceCollected: string;
  stat_witnessCount: string;
  stat_propertySeized: string;
  stat_caseTransferred: string;
  stat_reportSubmitted: string;
  // Thống kê mở rộng (hybrid) — lưu bảng case_statistics (số/ngày/bool báo cáo). Nested.
  statistic: CaseStatisticForm;
}

// Form shape cho case_statistics — số/ngày là string (input), bool là boolean (checkbox).
export interface CaseStatisticForm {
  soDangKyHoSo: string; ngayDangKyHoSo: string; hoSoLuu: string; ngayNopLuuHoSo: string; donViBaoQuanHoSo: string;
  coGhiAmGhiHinh: boolean; tongSoBienBanGhiLoiKhai: string; soBienBanGhiLoiKhaiCoGhiAm: string;
  laVuAnGhiAmGhiHinh: boolean; tongSoBienBanHoiCung: string; tongSoBienBanHoiCungCoGhiAm: string;
  soBiCanCoGhiAm: string; vksYeuCauGhiAm: boolean; soBiCanVksYeuCauGhiAm: string;
  coVPHC: boolean; soDoiTuongVPHC: string; soNguoiBiPhatTien: string; tongTienPhatHanhChinh: string;
  soDoiTuong: string; soDoiTuongDaBat: string; soDoiTuongBiBatVuAnKhac: string; dieuTraMoRong: string; suDungVuKhiNong: string;
  coBangNhom: boolean; soBangNhom: string; soBangNhomBatDuoc: string; soSungThuHoi: string; soThuocNoThuHoi: string; soDoiTuongSuuTraHiemNghi: string;
  // Field-parity hệ thống cũ — bị hại, thiệt hại, xét xử
  soLuongBiHai: string; soNguoiBiThuong: string; soLuongNguoiChet: string;
  soTienBiThietHai: string; soTienThuHoi: string; vuAnDaDuocXetXu: boolean;
  // PR-M2 (Codex P1#9): 3 cờ xét-xử RIÊNG
  ghiAmGhiHinhDaDuocXetXu: boolean | null; coSuDungKQGhiAmTrongXetXu: boolean | null; khongGAGHNhungToaYeuCau: boolean | null;
  ngayThongKe: string; ngayPhanCongGiaiQuyetToGiac: string; ngayTiepNhanTin: string; ngayDauThu: string;
  ngayPhamToiQuaTang: string; ngayBatKhanCap: string; ngayPhatHienDauHieu: string;
}

export const INITIAL_CASE_STATISTIC: CaseStatisticForm = {
  soDangKyHoSo: "", ngayDangKyHoSo: "", hoSoLuu: "", ngayNopLuuHoSo: "", donViBaoQuanHoSo: "",
  coGhiAmGhiHinh: false, tongSoBienBanGhiLoiKhai: "", soBienBanGhiLoiKhaiCoGhiAm: "",
  laVuAnGhiAmGhiHinh: false, tongSoBienBanHoiCung: "", tongSoBienBanHoiCungCoGhiAm: "",
  soBiCanCoGhiAm: "", vksYeuCauGhiAm: false, soBiCanVksYeuCauGhiAm: "",
  coVPHC: false, soDoiTuongVPHC: "", soNguoiBiPhatTien: "", tongTienPhatHanhChinh: "",
  soDoiTuong: "", soDoiTuongDaBat: "", soDoiTuongBiBatVuAnKhac: "", dieuTraMoRong: "", suDungVuKhiNong: "",
  coBangNhom: false, soBangNhom: "", soBangNhomBatDuoc: "", soSungThuHoi: "", soThuocNoThuHoi: "", soDoiTuongSuuTraHiemNghi: "",
  soLuongBiHai: "", soNguoiBiThuong: "", soLuongNguoiChet: "",
  soTienBiThietHai: "", soTienThuHoi: "", vuAnDaDuocXetXu: false,
  ghiAmGhiHinhDaDuocXetXu: null, coSuDungKQGhiAmTrongXetXu: null, khongGAGHNhungToaYeuCau: null,
  ngayThongKe: "", ngayPhanCongGiaiQuyetToGiac: "", ngayTiepNhanTin: "", ngayDauThu: "",
  ngayPhamToiQuaTang: "", ngayBatKhanCap: "", ngayPhatHienDauHieu: "",
};

export interface TabProps {
  formData: CaseFormData;
  setFormData: React.Dispatch<React.SetStateAction<CaseFormData>>;
  errors: Record<string, string>;
  setErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  /** Danh sách điều tra viên fetch từ API — dùng trong FKSelect handler */
  /**
   * Danh sách cán bộ THÔ từ `useOfficerOptions` (nguồn duy nhất). Tab tự gom nhóm để GHIM được
   * người hồ sơ đang trỏ tới — chỉ tab mới biết ô nào đang giữ id nào.
   */
  dsCanBo?: OfficerOption[];
  handlerLoading?: boolean;
  handlerFailed?: boolean;
  /** v0.42: loading state cho draft caseCode (DocNumberPreviewField) */
  isDraftCodeLoading?: boolean;
  onCaseCodeOverride?: () => void;
  isManualCaseCode?: boolean;
  /** The record is not saved yet: the status choices leave out the two stay statuses (the register records them). */
  isCreateMode?: boolean;
  /** Notes shown under fields that were filled from scanned images, by field. */
  ocrNotes?: Record<string, React.ReactNode>;
  /** The saved case, for the link to its register entry on the cells the register writes; absent while creating. */
  caseId?: string;
  /**
   * Edit form only: a status that enters or leaves Tạm đình chỉ / Đình chỉ is never put on the form (the register
   * records it). `intercept` returns true when it took the choice over; `slot` is drawn under the select.
   */
  statusMove?: { intercept: (status: string) => boolean; slot: React.ReactNode };
}

export const INITIAL_FORM_DATA: CaseFormData = {
  // Tab 1
  caseCode: "",
  receiveDate: "",
  receiveTime: "",
  // v0.37.1 — Provenance (default empty = require user choice; never silent default)
  caseProvenance: "",
  linkedPetitionId: "",
  linkedIncidentId: "",
  sourceDocumentNote: "",
  expectedPetitionUpdatedAt: "",
  expectedIncidentUpdatedAt: "",
  autoLinkedIncidentId: "",
  caseTitle: "",
  description: "",
  nguonDon: "",
  nhanXet: "",
  biHai: "",
  noiXayRa: "",
  nghiVanDoiTuong: "",
  phuongThucThuDoan: "",
  ketQuaXuLyKhac: "",
  soPhieuChuyen: "",
  dieuTraVienText: "",
  sttCu: "",
  soHoSoCu: "",
  tenCungCap: "",
  sinhNamCungCap: "",
  cccdCungCap: "",
  ngayCapCccd: "",
  noiCapCccd: "",
  sdtCungCap: "",
  tinhTrang: "",
  toiDanhBanDau: "",
  phanLoaiToiPhamLinhVuc: "",
  deXuatXuLy: "",
  yeuCauBoSung: "",
  ngayDeXuat: "",
  phanLoaiNguonTinBanDau: "",
  loaiThongTin: "",
  ngayPhieuChuyen: "",
  ngayTiepNhanNguonTin: "",
  diaChiCungCap: "",
  doVatTaiLieuKemTheo: "",
  ngayVietDon: "", ngayVietDonEdtf: "", ngayVietDonChu: "",
  ghiChuTrungDon: "",
  baoCaoBanGiamDoc: "",
  ngayGiaoDonViGiaiQuyet: "",
  laCongNgheCao: false,
  lanhDaoToTung: "",
  ngayXayRa: "",
  noiXayRaPhuongXa: "",
  soQDPhanCongNguonTin: "",
  ngayQDPhanCongNguonTin: "",
  soQDKhongKhoiTo: "",
  ngayQDKhongKhoiTo: "",
  canCuKhongKhoiTo: "",
  lyDoKhongKhoiTo: [],
  chuyenVuViecDonViKhac: "",
  nhapVaoVuViecSo: "",
  phanLoaiDanSu: "",
  vuViecTamDungTruoc2015: null,
  soQDTamDinhChiNguonTin: "",
  ngayQDTamDinhChiNguonTin: "",
  canCuTamDinhChiNguonTin: "",
  lyDoTamDinhChiNguonTin: [],
  ngayHetThoiHieuVuViec: "",
  khacPhucLyDoTDCVuViec: "",
  tienDoKhacPhucTDCVuViec: "",
  soPhucHoiNguonTin: "",
  ngayPhucHoiNguonTin: "",
  vatChungMoTa: "",
  lenhNhapKho: "",
  noiLuuTruBaoQuan: "",
  toiDanhChinhKhoiToId: "",

  status: "",
  priority: "",
  handler: "",
  supervisingUnit: "",
  assignedTeamId: "",
  caseClassification: "",
  capDoToiPham: "",
  reporter: "",
  reporterIdNumber: "",
  reporterDateOfBirth: "",
  reporterDateOfBirthPrecision: "",
  reporterGender: "",
  reporterPhone: "",
  reporterEmail: "",
  reporterAddress: "",
  reporterNationality: "Việt Nam",
  reporterOccupation: "",
  reporterRelationToCase: "",
  province: "TP. Hồ Chí Minh",
  district: "",
  ward: "",
  specificAddress: "",
  investigationStartDate: "",
  investigationDeadline: "",
  prosecutionOfficeAssigned: "",
  relatedCaseCode: "",
  damageAmount: "",
  damageDescription: "",
  note: "",
  // UTDT fields (v0.44)
  utdt_caseType: '',
  utdt_donViGiao: '',
  utdt_soQuyetDinhUyThac: '',
  utdt_ngayTiepNhan: '',
  utdt_thoiHanUyThac: '',
  utdt_loaiUyThac: '',
  utdt_loaiThongTin: '',
  utdt_ketQuaUyThac: '',
  utdt_ngayTraKetQua: '',
  utdt_lyDoKhongThucHienDuoc: '',
  utdt_ngayThongBaoKhongThucHien: '',
  // Tab 2
  incidentCode: "",
  incidentDate: "",
  incidentTime: "",
  incidentLocation: "",
  incidentDescription: "",
  incidentType: "",
  incidentLevel: "",
  incidentCause: "",
  incidentMethod: "",
  // Field-parity KLĐT + QĐ điều tra lại
  soKLDT: "", ngayKLDT: "", soQDDieuTraLai: "", ngayQDDieuTraLai: "",
  // Field-parity: số QĐ giai đoạn vụ án
  soQuyetDinhKhoiTo: "", ngayKhoiTo: "", soQDNhapVuAn: "", ngayNhapVuAn: "", ghiChuNhapHoSo: "",
  soQDTachVuAn: "", ngayTachVuAn: "", soQDTachHanhVi: "", ngayTachHanhVi: "",
  soQDDinhChiVuAn: "", ngayDinhChiVuAn: "", chuyenVuAnChoCQK: "",
  soBanAnCoHieuLuc: "", ngayBanAnCoHieuLuc: "",
  canCuTamDinhChiVuAn: "", canCuPhucHoiVuAn: "",
  soQuyetDinhTamDinhChi: "", ngayTamDinhChi: "", lyDoTamDinhChiVuAn: [], ngayHetThoiHieu: "",
  soQuyetDinhPhucHoi: "", ngayPhucHoi: "", tdcKhacPhucLyDoBienPhap: "", tdcKhacPhucBienBan: "",
  // PR-M2: ghi chú tự do + tội danh khác
  ghiChuKhac: "", toiDanhKhacIds: [],
  // Tab 3
  criminalCode: "",
  criminalDate: "",
  criminalLocation: "",
  criminalType: "",
  crimeChinhId: "",
  criminalSecondaryType: "",
  accusation: "",
  prosecutionOffice: "",
  courtName: "",
  courtHearingDate: "",
  verdict: "",
  sentence: "",
  // Tab 5
  tdcIncidentCode: "",
  tdcSource: "",
  tdcReceiveDate: "",
  tdcContent: "",
  tdcResult: "",
  tdcTransferDate: "",
  // Tab 6
  tdcCaseCode: "",
  tdcCaseType: "",
  tdcProcessingResult: "",
  tdcClosedDate: "",
  // Tab 9 – nhóm 1
  stat_sourceType: "",
  stat_sourceOrigin: "",
  stat_informantType: "",
  stat_receiveMethod: "",
  stat_urgencyLevel: "",
  stat_reportingUnit: "",
  stat_incidentDate: "",
  stat_incidentTime: "",
  stat_incidentProvince: "",
  stat_incidentDistrict: "",
  stat_incidentWard: "",
  stat_initialClassification: "",
  // nhóm 2
  stat_primaryCrime: "",
  stat_secondaryCrime: "",
  stat_crimeField: "",
  stat_crimeMethod: "",
  stat_damageAmount: "",
  stat_recoveredAmount: "",
  stat_victimCount: "",
  stat_deathCount: "",
  stat_injuryCount: "",
  stat_propertyDamage: "",
  stat_organizedCrime: "",
  stat_repeatOffender: "",
  // nhóm 3
  stat_suspectCount: "",
  stat_suspectArrested: "",
  stat_suspectDetained: "",
  stat_suspectGender: "",
  stat_suspectAge: "",
  stat_suspectEthnicity: "",
  stat_suspectNationality: "Việt Nam",
  stat_suspectOccupation: "",
  stat_suspectEducation: "",
  stat_suspectCriminalRecord: "",
  stat_suspectDrugRelated: "",
  stat_suspectWeaponUsed: "",
  // nhóm 4
  stat_processingStatus: "",
  stat_investigationResult: "",
  stat_prosecutionResult: "",
  stat_trialResult: "",
  stat_sentencingResult: "",
  stat_closedDate: "",
  stat_processingDays: "",
  stat_evidenceCollected: "",
  stat_witnessCount: "",
  stat_propertySeized: "",
  stat_caseTransferred: "",
  stat_reportSubmitted: "",
  statistic: INITIAL_CASE_STATISTIC,
};
