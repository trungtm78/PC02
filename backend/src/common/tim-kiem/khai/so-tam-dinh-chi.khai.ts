import { CapDoToiPham, StayEntryStatus } from '@prisma/client';
import type { KhaiThucThe } from '../sinh/sinh-tim-kiem';
import {
  CAP_DO_TOI_PHAM_LABEL,
  STAY_ENTRY_STATUS_LABEL,
} from '../../constants/status-labels.constants';

/**
 * The searchable fields of the two registers "Sổ Tạm đình chỉ" and "Sổ Đình chỉ" (one table, `stay_entries`), in the
 * order of their columns (SPEC AC-02, AC-03). The search never stands alone: the list ANDs it with the read policy
 * `stayReadWhere`.
 *
 * Not a tag: "Rà soát gần nhất" (the LAST review of an entry: a relation filter would match any review), the reason
 * codes (not a column of the list) and computed text (alert level, number of accused).
 *
 * The officer in charge is an account, or a name typed as written when no account matches (BR-37): one tag each.
 */
export const KHAI_TIM_KIEM_SO_TAM_DINH_CHI: KhaiThucThe = {
  thucThe: 'so-tam-dinh-chi',
  bang: 'stay_entries',
  model: 'StayEntry',
  // The register is small: its migration loads the rows that exist.
  refreshExisting: true,
  tatCaGomQuanHe: [
    'dieuLuat',
    'tinhTrangHoSo',
    'ketQuaGiaiQuyet',
    'donViLuuGiu',
    'biCan',
  ],
  truong: [
    { key: 'ma', nhan: 'Mã', kieu: 'ma', cot: 'code' },
    // The crime is found by its code, its article number (part of the code) or its name.
    {
      key: 'dieuLuat',
      nhan: 'Điều luật',
      kieu: 'quan-he',
      quanHe: 'crime',
      modelDich: 'Crime',
      cotDich: 'timKiemBd',
      cotNguonDich: ['code', 'name'],
    },
    { key: 'toiDanh', nhan: 'Tội danh', kieu: 'chu', cot: 'crimeAbbreviation' },
    { key: 'noiDung', nhan: 'Nội dung', kieu: 'chu', cot: 'content' },
    {
      key: 'ngayTiepNhan',
      nhan: 'Ngày tiếp nhận',
      kieu: 'ngay',
      cot: 'receivedOn',
      chiNgay: true,
    },
    {
      key: 'ngayXayRa',
      nhan: 'Ngày xảy ra',
      kieu: 'ngay',
      cot: 'occurredOn',
      chiNgay: true,
    },
    {
      key: 'phanLoai',
      nhan: 'Phân loại',
      kieu: 'chon',
      cot: 'severity',
      giaTriHopLe: Object.values(CapDoToiPham),
      nhanGiaTri: CAP_DO_TOI_PHAM_LABEL,
    },
    {
      key: 'soQDPhanCong',
      nhan: 'Số QĐ phân công',
      kieu: 'chu',
      cot: 'assignmentDecisionNumber',
    },
    {
      key: 'ngayQDPhanCong',
      nhan: 'Ngày QĐ phân công',
      kieu: 'ngay',
      cot: 'assignmentDecisionDate',
      chiNgay: true,
    },
    {
      key: 'soQDKhoiTo',
      nhan: 'Số QĐ khởi tố vụ án',
      kieu: 'chu',
      cot: 'prosecutionDecisionNumber',
    },
    {
      key: 'ngayQDKhoiTo',
      nhan: 'Ngày QĐ khởi tố vụ án',
      kieu: 'ngay',
      cot: 'prosecutionDecisionDate',
      chiNgay: true,
    },
    {
      key: 'soQuyetDinh',
      nhan: 'Số QĐ TĐC/ĐC',
      kieu: 'chu',
      cot: 'decisionNumber',
    },
    {
      key: 'ngayQuyetDinh',
      nhan: 'Ngày QĐ TĐC/ĐC',
      kieu: 'ngay',
      cot: 'decisionDate',
      chiNgay: true,
    },
    {
      key: 'canCuDieuLuat',
      nhan: 'Căn cứ (điểm, khoản, điều)',
      kieu: 'chu',
      cot: 'legalBasisClause',
    },
    {
      key: 'canCuNoiDung',
      nhan: 'Căn cứ (nội dung)',
      kieu: 'chu',
      cot: 'legalBasisContent',
    },
    {
      key: 'thoiHieu',
      nhan: 'Ngày hết thời hiệu',
      kieu: 'ngay',
      cot: 'limitationEndsOn',
      chiNgay: true,
    },
    {
      key: 'tinhTrangHoSo',
      nhan: 'Tình trạng hồ sơ',
      kieu: 'quan-he',
      quanHe: 'fileStatus',
      modelDich: 'Directory',
      cotDich: 'nameBd',
      cotNguonDich: ['name'],
    },
    {
      key: 'ketQuaGiaiQuyet',
      nhan: 'Kết quả giải quyết',
      kieu: 'quan-he',
      quanHe: 'resolutionResult',
      modelDich: 'Directory',
      cotDich: 'nameBd',
      cotNguonDich: ['name'],
    },
    {
      key: 'donViLuuGiu',
      nhan: 'Đơn vị lưu giữ',
      kieu: 'quan-he',
      quanHe: 'assignedTeam',
      modelDich: 'Team',
      cotDich: 'nameBd',
      cotNguonDich: ['name'],
    },
    {
      key: 'canBoQuanLy',
      nhan: 'Cán bộ quản lý',
      kieu: 'nguoi',
      quanHe: 'custodyOfficer',
    },
    {
      key: 'canBoGhiTay',
      nhan: 'Cán bộ quản lý (chưa có tài khoản)',
      kieu: 'chu',
      cot: 'custodyOfficerName',
    },
    {
      key: 'biCan',
      nhan: 'Bị can',
      kieu: 'quan-he',
      quanHe: 'accused',
      nhieu: true,
      modelDich: 'StayEntryAccused',
      cotDich: 'fullNameBd',
      cotNguonDich: ['fullName'],
    },
    {
      key: 'trangThai',
      nhan: 'Trạng thái',
      kieu: 'chon',
      cot: 'status',
      giaTriHopLe: Object.values(StayEntryStatus),
      nhanGiaTri: STAY_ENTRY_STATUS_LABEL,
    },
    { key: 'ghiChu', nhan: 'Ghi chú', kieu: 'chu', cot: 'note' },
  ],
};
