import { IncidentStatus, type Prisma } from '@prisma/client';
import { TRANG_THAI_KET_THUC } from '../common/trang-thai/trang-thai-ket-thuc';

// Cạnh nghiệp vụ vẫn hợp lệ, nhưng phải qua handler tạo/kiểm entity đích.
export const BUSINESS_RESULT_STATUSES: ReadonlySet<IncidentStatus> = new Set([
  IncidentStatus.DA_CHUYEN_VU_AN,
  IncidentStatus.DA_NHAP_VU_KHAC,
  IncidentStatus.DA_CHUYEN_DON_VI,
]);

/** The default list of incidents (the menu entry with the badge): what the unit works on, without the intake queue. */
export const MANAGEMENT_VIEW = {
  handledIncidentId: null,
  OR: [{ intakeStage: null }, { intakeStage: 'DA_NHAN' }],
} satisfies Prisma.IncidentWhereInput;

// 4 BCA workflow phases (TT28/2020/TT-BCA)
export const PHASE_STATUSES: Record<string, IncidentStatus[]> = {
  'tiep-nhan': [IncidentStatus.TIEP_NHAN],
  'xac-minh': [
    IncidentStatus.DANG_XAC_MINH,
    IncidentStatus.DA_PHAN_CONG,
    IncidentStatus.QUA_HAN,
  ],
  'ket-qua': [
    IncidentStatus.DA_CHUYEN_VU_AN,
    IncidentStatus.KHONG_KHOI_TO,
    IncidentStatus.CHUYEN_XPHC,
    IncidentStatus.PHAN_LOAI_DAN_SU,
    IncidentStatus.DA_CHUYEN_DON_VI,
    IncidentStatus.DA_NHAP_VU_KHAC,
    IncidentStatus.DA_GIAI_QUYET, // Legacy catch-all terminal
  ],
  'tam-dinh-chi': [
    IncidentStatus.TAM_DINH_CHI,
    IncidentStatus.PHUC_HOI_NGUON_TIN,
    IncidentStatus.TDC_HET_THOI_HIEU,
    IncidentStatus.TDC_HTH_KHONG_KT,
  ],
};

export const PHASE_LABELS: Record<string, string> = {
  'tiep-nhan': 'Tiếp nhận & Phân loại',
  'xac-minh': 'Xác minh & Giải quyết',
  'ket-qua': 'Kết quả',
  'tam-dinh-chi': 'Tạm đình chỉ & Phục hồi',
};

// Trạng thái kết thúc — khai ở NGUỒN CHUNG cho cả ba thực thể, tái xuất ở đây để mọi chỗ gọi
// cũ không phải đổi. Nuôi hai định nghĩa của cùng một khái niệm là hẹn ngày chúng lệch nhau.
export const TERMINAL_STATUSES: IncidentStatus[] = [
  ...TRANG_THAI_KET_THUC.incident,
];

// Valid status transitions
export const VALID_TRANSITIONS: Record<string, IncidentStatus[]> = {
  [IncidentStatus.TIEP_NHAN]: [
    IncidentStatus.DANG_XAC_MINH,
    IncidentStatus.DA_PHAN_CONG,
    IncidentStatus.DA_CHUYEN_DON_VI,
    IncidentStatus.PHAN_LOAI_DAN_SU,
  ],
  [IncidentStatus.DANG_XAC_MINH]: [
    IncidentStatus.DA_PHAN_CONG,
    IncidentStatus.KHONG_KHOI_TO,
    IncidentStatus.CHUYEN_XPHC,
    IncidentStatus.TAM_DINH_CHI,
    IncidentStatus.DA_CHUYEN_VU_AN,
    IncidentStatus.DA_CHUYEN_DON_VI,
    IncidentStatus.DA_NHAP_VU_KHAC,
    IncidentStatus.PHAN_LOAI_DAN_SU,
    IncidentStatus.DA_GIAI_QUYET,
  ],
  [IncidentStatus.DA_PHAN_CONG]: [
    IncidentStatus.DANG_XAC_MINH,
    IncidentStatus.KHONG_KHOI_TO,
    IncidentStatus.CHUYEN_XPHC,
    IncidentStatus.TAM_DINH_CHI,
    IncidentStatus.DA_CHUYEN_VU_AN,
    IncidentStatus.DA_GIAI_QUYET,
  ],
  [IncidentStatus.TAM_DINH_CHI]: [
    IncidentStatus.PHUC_HOI_NGUON_TIN,
    IncidentStatus.TDC_HET_THOI_HIEU,
    IncidentStatus.TDC_HTH_KHONG_KT,
  ],
  [IncidentStatus.PHUC_HOI_NGUON_TIN]: [
    IncidentStatus.DANG_XAC_MINH,
    IncidentStatus.DA_PHAN_CONG,
    IncidentStatus.KHONG_KHOI_TO,
    IncidentStatus.DA_CHUYEN_DON_VI,
    IncidentStatus.DA_CHUYEN_VU_AN,
    IncidentStatus.TAM_DINH_CHI,
  ],
  [IncidentStatus.QUA_HAN]: [
    IncidentStatus.DANG_XAC_MINH,
    IncidentStatus.DA_PHAN_CONG,
    IncidentStatus.TAM_DINH_CHI,
  ],
  // Terminal statuses have no outgoing transitions
};

/**
 * The restoration of a suspended incident (SPEC K-04, BR-05): its own path, walked only by the register's door
 * (`StayRegisterService.restoreIncident`) in one transaction. The incident leaves Tạm đình chỉ through the marker
 * Phục hồi nguồn tin (the legal milestone the history keeps) and goes on, 1 ms later, to the status it had before.
 * Kept apart from `VALID_TRANSITIONS`: the map the other writers ask is not widened by it.
 */
export const REGISTER_RESTORE_TRANSITIONS: Record<string, IncidentStatus[]> = {
  [IncidentStatus.TAM_DINH_CHI]: [IncidentStatus.PHUC_HOI_NGUON_TIN],
  [IncidentStatus.PHUC_HOI_NGUON_TIN]: [
    IncidentStatus.DANG_XAC_MINH,
    IncidentStatus.DA_PHAN_CONG,
  ],
};

/**
 * Whether assigning an investigator moves an incident to Đang xác minh, one by one and in bulk. A suspended incident
 * stays suspended: only the register's door takes it out of Tạm đình chỉ, so only its investigator changes (AC-R12,
 * BR-40). Every other status that accepts an assignment moves as before.
 */
export function assignmentMovesToVerification(status: IncidentStatus): boolean {
  return status !== IncidentStatus.TAM_DINH_CHI;
}

/** The status the history marks a restoration with, between Tạm đình chỉ and the status before. */
export const RESTORE_MARKER_STATUS = IncidentStatus.PHUC_HOI_NGUON_TIN;
