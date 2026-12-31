/**
 * What `GET /petitions/:id` answers, as the form holds it.
 *
 * Read when the petition is opened, and again when somebody else saved it meanwhile (BH-11): one reading for both, so
 * that a cell can never differ between them.
 */
import { today, toDateInput } from "@/lib/dates";
import { KHOA_NHANH_PHU } from "@/features/petitions/legacy-form-binding";
import { LEGACY_PARITY_FIELDS } from "@/shared/legacy/legacyParityFields.generated";
import type { PetitionFormData as FormData } from "./types";

/** Everything the person can change on the form. */
export interface PetitionFormValues {
  formData: FormData;
  metaState: Record<string, unknown>;
  parityState: Record<string, unknown>;
}

export function readPetition(d: Record<string, unknown>): PetitionFormValues {
  // Tách đôi metadata đọc về: khoá nào bố cục hệ cũ đã có ô thì thuộc `legacyExtra`,
  // còn lại để `metaState` cho panel động. Cùng giữ một khoá ở hai vùng thì lúc gộp lại
  // vùng ghi sau đè vùng kia — cán bộ sửa ở panel động, bấm Lưu, không đổi gì.
  const metaState: Record<string, unknown> = {};
  const metaTheoBoCuc: Record<string, string | string[] | boolean> = {};
  for (const [k, v] of Object.entries((d.metadata as Record<string, unknown>) ?? {})) {
    if (KHOA_NHANH_PHU.has(k)) metaTheoBoCuc[k] = v as string | string[] | boolean;
    else metaState[k] = v;
  }
  const parityState: Record<string, unknown> = {};
  for (const f of LEGACY_PARITY_FIELDS.petition) if (d[f.col] != null) parityState[f.col] = d[f.col];
  const formData: FormData = {
    stt: (d.stt as string) ?? "",
    receivedDate: d.receivedDate
      ? toDateInput(d.receivedDate as string)
      : today(),
    // KHÔNG mặc định "bây giờ": hồ sơ cũ chưa có giờ thì ô để TRỐNG (NULL), bản in giữ khung điền tay.
    gioTiepNhan: (d.gioTiepNhan as string | null) ?? "",
    unit: (d.unit as string) ?? "",
    assignedTeamId: (d.assignedTeamId as string) ?? "",
    senderName: (d.senderName as string) ?? "",
    senderBirthYear: d.senderBirthYear ? String(d.senderBirthYear) : "",
    senderAddress: (d.senderAddress as string) ?? "",
    senderPhone: (d.senderPhone as string) ?? "",
    senderEmail: (d.senderEmail as string) ?? "",
    suspectedPerson: (d.suspectedPerson as string) ?? "",
    suspectedAddress: (d.suspectedAddress as string) ?? "",
    priority: (d.priority as string) ?? "",
    summary: (d.summary as string) ?? "",
    detailContent: (d.detailContent as string) ?? "",
    attachmentsNote: (d.attachmentsNote as string) ?? "",
    deadline: toDateInput(d.deadline as string | null | undefined),
    assignedToId: d.assignedToId ? String(d.assignedToId) : "",
    canBoDeXuatId: d.canBoDeXuatId ? String(d.canBoDeXuatId) : "",
    notes: (d.notes as string) ?? "",
    nhanThay: (d.nhanThay as string) ?? "",
    deXuat: (d.deXuat as string) ?? "",
    raSoatTrung: (d.raSoatTrung as string) ?? "Không",
    baoCaoBanGiamDoc: Boolean(d.baoCaoBanGiamDoc),
    senderIdNumber: (d.senderIdNumber as string) ?? "",
    senderIdIssueDate: toDateInput(d.senderIdIssueDate as string | null | undefined),
    senderIdIssuePlace: (d.senderIdIssuePlace as string) ?? "",
    senderIsAnonymous: Boolean(d.senderIsAnonymous),
    loaiThongTin: (d.loaiThongTin as string) ?? "",
    soPhieuChuyen: (d.soPhieuChuyen as string) ?? "",
    ngayPhieuChuyen: toDateInput(d.ngayPhieuChuyen as string | null | undefined),
    ngayTiepNhanNguonTin: toDateInput(d.ngayTiepNhanNguonTin as string | null | undefined),
    toiDanhBanDau: (d.toiDanhBanDau as string) ?? "",
    crimeChinhId: (d.crimeChinhId as string) ?? "",
    noiXayRa: (d.noiXayRa as string) ?? "",
    noiXayRaPhuongXa: (d.noiXayRaPhuongXa as string) ?? "",
    ngayXayRa: toDateInput(d.ngayXayRa as string | null | undefined),
    loaiToiPham: (d.loaiToiPham as string) ?? "",
    phuongThucThuDoan: (d.phuongThucThuDoan as string) ?? "",
    ngayGiaoDonViGiaiQuyet: toDateInput(d.ngayGiaoDonViGiaiQuyet as string | null | undefined),
    laCongNgheCao: Boolean(d.laCongNgheCao),
    lanhDaoToTung: (d.lanhDaoToTung as string) ?? "",
    ketQuaXuLyKhac: (d.ketQuaXuLyKhac as string) ?? "",
    thoiHanUTDT: toDateInput(d.thoiHanUTDT as string | null | undefined),
    // Field-parity bổ sung tab "Thông tin" form cũ /doi-1/Them (2026-06-26)
    nguonDon: (d.nguonDon as string) ?? "",
    petitionDate: toDateInput(d.petitionDate as string | null | undefined),
    /*
      Hồ sơ CŨ chỉ có cột ngày thật (trước bản này, hoặc tạo bằng CLI di trú / API sau
      đó): suy cột EDTF ra từ nó. Không suy thì ba ô hiện TRẮNG cho một đơn CÓ ngày, và
      chỉ cần cán bộ gõ rồi xoá là `petitionDate` bị xoá theo.
    */
    ngayVietDonEdtf:
      (d.ngayVietDonEdtf as string) ||
      (d.petitionDate ? toDateInput(d.petitionDate as string) : ""),
    /*
      Hồ sơ DI TRÚ: bản gốc nằm ở `legacyRaw.ngay_viet_don`, ba cột đều rỗng.
      
      Đo prod 21/09/2026: 4.454 đơn thư + 7 vụ việc + 15 vụ án rơi vào trạng thái ấy. Hàm hiển thị
      phía máy chủ vẫn IN ra chữ gốc (đường lùi cuối), nhưng form mở ra thì ô TRỐNG — cán bộ không
      nhìn thấy thứ hệ sắp in, nên không sửa được nó và cũng không biết nó tồn tại.
      
      Nạp vào ô: thấy được thì sửa được. Chữ chỉ được dùng khi ba cột kia đều rỗng, nên hồ sơ cán bộ
      đã sửa trên hệ mới không bị bản gốc chưa sửa đè lên.
    */
    ngayVietDonChu:
      (d.ngayVietDonChu as string) ||
      (!d.petitionDate && !d.ngayVietDonEdtf
        ? (((d.legacyRaw ?? {}) as Record<string, unknown>)[
            "ngay_viet_don"
          ] as string) ?? ""
        : ""),
    ngayDeXuat: toDateInput(d.ngayDeXuat as string | null | undefined),
    phanLoaiNguonTin: (d.phanLoaiNguonTin as string) ?? "",
    dieuTraVien: (d.dieuTraVien as string) ?? "",
    donViGiaiQuyet: (d.donViGiaiQuyet as string) ?? "",
    // Hồ sơ chưa qua backfill (hoặc tạo bằng đường không đi qua form) thì `huongXuLy`
    // rỗng — để trống chứ không đoán, vì đoán sai sẽ đổi trạng thái hồ sơ lúc lưu.
    huongXuLy: (d.huongXuLy as FormData["huongXuLy"]) ?? "",
    thuocThamQuyen: (d.thuocThamQuyen as boolean) ?? true,
    // ── Cột hệ cũ thêm 26/08/2026 ──
    baoCaoBanGiamDocText: (d.baoCaoBanGiamDocText as string) ?? "",
    tinhTrang: (d.tinhTrang as string) ?? "",
    soQDPhanCongNguonTin: (d.soQDPhanCongNguonTin as string) ?? "",
    ngayQDPhanCongNguonTin: toDateInput(d.ngayQDPhanCongNguonTin as string | null | undefined),
    soQDTamDinhChiNguonTin: (d.soQDTamDinhChiNguonTin as string) ?? "",
    ngayQDTamDinhChiNguonTin: toDateInput(d.ngayQDTamDinhChiNguonTin as string | null | undefined),
    canCuTamDinhChiNguonTin: (d.canCuTamDinhChiNguonTin as string) ?? "",
    soPhucHoiNguonTin: (d.soPhucHoiNguonTin as string) ?? "",
    ngayPhucHoiNguonTin: toDateInput(d.ngayPhucHoiNguonTin as string | null | undefined),
    ghiChuKhac: (d.ghiChuKhac as string) ?? "",
    phanLoaiToiPhamLinhVuc: (d.phanLoaiToiPhamLinhVuc as string) ?? "",
    yeuCauBoSung: (d.yeuCauBoSung as string) ?? "",
    soTienBiThietHai: d.soTienBiThietHai != null ? String(d.soTienBiThietHai) : "",
    soLuongBiHai: d.soLuongBiHai != null ? String(d.soLuongBiHai) : "",
    sttCu: (d.sttCu as string) ?? "",
    // Ô hệ cũ chưa có cột riêng — nằm trong metadata của máy chủ.
    legacyExtra: metaTheoBoCuc,
  };
  return { formData, metaState, parityState };
}
