// ──────────────────────────────────────────────────────────────
// AUTO-GENERATED — DO NOT EDIT.
// Source: backend/prisma/schema.prisma
// Run: cd backend && npm run gen:enums
// ──────────────────────────────────────────────────────────────

export const CaseStatus = {
  TIEP_NHAN: 'TIEP_NHAN',
  DANG_XAC_MINH: 'DANG_XAC_MINH',
  DA_XAC_MINH: 'DA_XAC_MINH',
  DANG_DIEU_TRA: 'DANG_DIEU_TRA',
  TAM_DINH_CHI: 'TAM_DINH_CHI',
  DINH_CHI: 'DINH_CHI',
  DA_KET_LUAN: 'DA_KET_LUAN',
  DANG_TRUY_TO: 'DANG_TRUY_TO',
  DANG_XET_XU: 'DANG_XET_XU',
  DA_LUU_TRU: 'DA_LUU_TRU',
  DA_CHUYEN_DON_VI: 'DA_CHUYEN_DON_VI',
  DA_NHAP_VU_KHAC: 'DA_NHAP_VU_KHAC',
  CHUYEN_XPHC: 'CHUYEN_XPHC',
} as const;
export type CaseStatus = (typeof CaseStatus)[keyof typeof CaseStatus];

export const IncidentStatus = {
  TIEP_NHAN: 'TIEP_NHAN',
  DANG_XAC_MINH: 'DANG_XAC_MINH',
  DA_PHAN_CONG: 'DA_PHAN_CONG',
  DA_GIAI_QUYET: 'DA_GIAI_QUYET',
  TAM_DINH_CHI: 'TAM_DINH_CHI',
  QUA_HAN: 'QUA_HAN',
  DA_CHUYEN_VU_AN: 'DA_CHUYEN_VU_AN',
  KHONG_KHOI_TO: 'KHONG_KHOI_TO',
  CHUYEN_XPHC: 'CHUYEN_XPHC',
  TDC_HET_THOI_HIEU: 'TDC_HET_THOI_HIEU',
  TDC_HTH_KHONG_KT: 'TDC_HTH_KHONG_KT',
  PHUC_HOI_NGUON_TIN: 'PHUC_HOI_NGUON_TIN',
  DA_CHUYEN_DON_VI: 'DA_CHUYEN_DON_VI',
  DA_NHAP_VU_KHAC: 'DA_NHAP_VU_KHAC',
  PHAN_LOAI_DAN_SU: 'PHAN_LOAI_DAN_SU',
  DINH_CHI: 'DINH_CHI',
} as const;
export type IncidentStatus = (typeof IncidentStatus)[keyof typeof IncidentStatus];

export const PetitionStatus = {
  MOI_TIEP_NHAN: 'MOI_TIEP_NHAN',
  DANG_XU_LY: 'DANG_XU_LY',
  CHO_PHE_DUYET: 'CHO_PHE_DUYET',
  DA_LUU_DON: 'DA_LUU_DON',
  DA_GIAI_QUYET: 'DA_GIAI_QUYET',
  DA_CHUYEN_VU_VIEC: 'DA_CHUYEN_VU_VIEC',
  DA_CHUYEN_VU_AN: 'DA_CHUYEN_VU_AN',
  DA_TRA_DON: 'DA_TRA_DON',
  DA_HUONG_DAN: 'DA_HUONG_DAN',
  PHAN_LOAI_DAN_SU: 'PHAN_LOAI_DAN_SU',
  TAM_DINH_CHI: 'TAM_DINH_CHI',
  KHONG_KHOI_TO: 'KHONG_KHOI_TO',
  DA_CHUYEN_DON_VI: 'DA_CHUYEN_DON_VI',
  DA_NHAP_HO_SO_KHAC: 'DA_NHAP_HO_SO_KHAC',
  DINH_CHI: 'DINH_CHI',
  CHUYEN_XPHC: 'CHUYEN_XPHC',
} as const;
export type PetitionStatus = (typeof PetitionStatus)[keyof typeof PetitionStatus];

export const SubjectType = {
  SUSPECT: 'SUSPECT',
  VICTIM: 'VICTIM',
  WITNESS: 'WITNESS',
} as const;
export type SubjectType = (typeof SubjectType)[keyof typeof SubjectType];

export const SubjectStatus = {
  INVESTIGATING: 'INVESTIGATING',
  DETAINED: 'DETAINED',
  RELEASED: 'RELEASED',
  WANTED: 'WANTED',
} as const;
export type SubjectStatus = (typeof SubjectStatus)[keyof typeof SubjectStatus];

export const ProposalStatus = {
  CHO_GUI: 'CHO_GUI',
  DA_GUI: 'DA_GUI',
  CO_PHAN_HOI: 'CO_PHAN_HOI',
  DA_XU_LY: 'DA_XU_LY',
} as const;
export type ProposalStatus = (typeof ProposalStatus)[keyof typeof ProposalStatus];

export const GuidanceStatus = {
  PENDING: 'PENDING',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const;
export type GuidanceStatus = (typeof GuidanceStatus)[keyof typeof GuidanceStatus];

export const ExchangeStatus = {
  OPEN: 'OPEN',
  CLOSED: 'CLOSED',
  PENDING: 'PENDING',
} as const;
export type ExchangeStatus = (typeof ExchangeStatus)[keyof typeof ExchangeStatus];

export const DelegationStatus = {
  PENDING: 'PENDING',
  RECEIVED: 'RECEIVED',
  COMPLETED: 'COMPLETED',
} as const;
export type DelegationStatus = (typeof DelegationStatus)[keyof typeof DelegationStatus];

export const ConclusionStatus = {
  DU_THAO: 'DU_THAO',
  CHO_DUYET: 'CHO_DUYET',
  DA_DUYET: 'DA_DUYET',
} as const;
export type ConclusionStatus = (typeof ConclusionStatus)[keyof typeof ConclusionStatus];

export const AccessLevel = {
  READ: 'READ',
  WRITE: 'WRITE',
} as const;
export type AccessLevel = (typeof AccessLevel)[keyof typeof AccessLevel];

export const ReportTdcStatus = {
  DRAFT: 'DRAFT',
  REVIEWING: 'REVIEWING',
  REJECTED: 'REJECTED',
  APPROVED: 'APPROVED',
  FINALIZED: 'FINALIZED',
} as const;
export type ReportTdcStatus = (typeof ReportTdcStatus)[keyof typeof ReportTdcStatus];

export const ReportTdcType = {
  VU_AN: 'VU_AN',
  VU_VIEC: 'VU_VIEC',
} as const;
export type ReportTdcType = (typeof ReportTdcType)[keyof typeof ReportTdcType];

export const TienDoKhacPhuc = {
  DANG_THUC_HIEN: 'DANG_THUC_HIEN',
  DAM_BAO: 'DAM_BAO',
  CHAM_TRE: 'CHAM_TRE',
  KHONG_DAT: 'KHONG_DAT',
} as const;
export type TienDoKhacPhuc = (typeof TienDoKhacPhuc)[keyof typeof TienDoKhacPhuc];

export const LyDoKhongKhoiTo = {
  KHONG_CO_SU_VIEC: 'KHONG_CO_SU_VIEC',
  HANH_VI_KHONG_CAU_THANH_TOI_PHAM: 'HANH_VI_KHONG_CAU_THANH_TOI_PHAM',
  NGUOI_THUC_HIEN_CHUA_DU_TUOI: 'NGUOI_THUC_HIEN_CHUA_DU_TUOI',
  NGUOI_PHAM_TOI_CHET: 'NGUOI_PHAM_TOI_CHET',
  HET_THOI_HIEU: 'HET_THOI_HIEU',
  TOI_PHAM_DA_DUOC_XOA_AN_TICH: 'TOI_PHAM_DA_DUOC_XOA_AN_TICH',
  TRUONG_HOP_KHAC: 'TRUONG_HOP_KHAC',
} as const;
export type LyDoKhongKhoiTo = (typeof LyDoKhongKhoiTo)[keyof typeof LyDoKhongKhoiTo];

export const LyDoTamDinhChiVuAn = {
  CHUA_XAC_DINH_BI_CAN: 'CHUA_XAC_DINH_BI_CAN',
  KHONG_BIET_BI_CAN_O_DAU: 'KHONG_BIET_BI_CAN_O_DAU',
  BI_CAN_BENH_TAM_THAN: 'BI_CAN_BENH_TAM_THAN',
  CHUA_CO_KET_QUA_GIAM_DINH: 'CHUA_CO_KET_QUA_GIAM_DINH',
  CHUA_CO_KET_QUA_DINH_GIA: 'CHUA_CO_KET_QUA_DINH_GIA',
  CHUA_CO_KET_QUA_TUONG_TRO: 'CHUA_CO_KET_QUA_TUONG_TRO',
  YEU_CAU_TAI_LIEU_CHUA_CO: 'YEU_CAU_TAI_LIEU_CHUA_CO',
  BAT_KHA_KHANG: 'BAT_KHA_KHANG',
} as const;
export type LyDoTamDinhChiVuAn = (typeof LyDoTamDinhChiVuAn)[keyof typeof LyDoTamDinhChiVuAn];

export const KetQuaPhucHoiVuAn = {
  KET_LUAN_DE_NGHI_TRUY_TO: 'KET_LUAN_DE_NGHI_TRUY_TO',
  DINH_CHI_DIEU_TRA: 'DINH_CHI_DIEU_TRA',
  TAM_DINH_CHI_LAI: 'TAM_DINH_CHI_LAI',
  DANG_DIEU_TRA_XAC_MINH: 'DANG_DIEU_TRA_XAC_MINH',
  CHUYEN_CO_QUAN_DIEU_TRA_KHAC: 'CHUYEN_CO_QUAN_DIEU_TRA_KHAC',
} as const;
export type KetQuaPhucHoiVuAn = (typeof KetQuaPhucHoiVuAn)[keyof typeof KetQuaPhucHoiVuAn];

export const LyDoTamDinhChiVuViec = {
  CHUA_CO_KET_QUA_GIAM_DINH: 'CHUA_CO_KET_QUA_GIAM_DINH',
  CHUA_CO_KET_QUA_DINH_GIA: 'CHUA_CO_KET_QUA_DINH_GIA',
  CHUA_CO_KET_QUA_TUONG_TRO: 'CHUA_CO_KET_QUA_TUONG_TRO',
  YEU_CAU_TAI_LIEU_CHUA_CO: 'YEU_CAU_TAI_LIEU_CHUA_CO',
  BAT_KHA_KHANG: 'BAT_KHA_KHANG',
  CAN_CU_KHAC: 'CAN_CU_KHAC',
} as const;
export type LyDoTamDinhChiVuViec = (typeof LyDoTamDinhChiVuViec)[keyof typeof LyDoTamDinhChiVuViec];

export const KetQuaPhucHoiVuViec = {
  QUYET_DINH_KHOI_TO: 'QUYET_DINH_KHOI_TO',
  QUYET_DINH_KHONG_KHOI_TO: 'QUYET_DINH_KHONG_KHOI_TO',
  TAM_DINH_CHI_LAI: 'TAM_DINH_CHI_LAI',
  DANG_XAC_MINH: 'DANG_XAC_MINH',
  CHUYEN_CO_QUAN_KHAC: 'CHUYEN_CO_QUAN_KHAC',
} as const;
export type KetQuaPhucHoiVuViec = (typeof KetQuaPhucHoiVuViec)[keyof typeof KetQuaPhucHoiVuViec];

export const LoaiDon = {
  TO_CAO: 'TO_CAO',
  KHIEU_NAI: 'KHIEU_NAI',
  KIEN_NGHI: 'KIEN_NGHI',
  PHAN_ANH: 'PHAN_ANH',
} as const;
export type LoaiDon = (typeof LoaiDon)[keyof typeof LoaiDon];

export const LoaiNguonTin = {
  TO_GIAC: 'TO_GIAC',
  TIN_BAO: 'TIN_BAO',
  KIEN_NGHI_KHOI_TO: 'KIEN_NGHI_KHOI_TO',
} as const;
export type LoaiNguonTin = (typeof LoaiNguonTin)[keyof typeof LoaiNguonTin];

export const NguonPhatTin = {
  CA_NHAN_TO_GIAC: 'CA_NHAN_TO_GIAC',
  CO_QUAN_NHA_NUOC: 'CO_QUAN_NHA_NUOC',
  TO_CHUC: 'TO_CHUC',
  CA_NHAN_BAO_TIN: 'CA_NHAN_BAO_TIN',
  PHUONG_TIEN_TRUYEN_THONG: 'PHUONG_TIEN_TRUYEN_THONG',
  VIEN_KIEM_SAT: 'VIEN_KIEM_SAT',
  THANH_TRA: 'THANH_TRA',
  KIEM_TOAN: 'KIEM_TOAN',
  TOA_AN: 'TOA_AN',
  CO_QUAN_KHAC: 'CO_QUAN_KHAC',
} as const;
export type NguonPhatTin = (typeof NguonPhatTin)[keyof typeof NguonPhatTin];

export const PhuongThucTiepNhan = {
  TRUC_TIEP_BANG_LOI: 'TRUC_TIEP_BANG_LOI',
  TRUC_TIEP_BANG_VAN_BAN: 'TRUC_TIEP_BANG_VAN_BAN',
  DIEN_THOAI: 'DIEN_THOAI',
  BUU_DIEN: 'BUU_DIEN',
  PHUONG_TIEN_DIEN_TU: 'PHUONG_TIEN_DIEN_TU',
} as const;
export type PhuongThucTiepNhan = (typeof PhuongThucTiepNhan)[keyof typeof PhuongThucTiepNhan];

export const CapDoToiPham = {
  IT_NGHIEM_TRONG: 'IT_NGHIEM_TRONG',
  NGHIEM_TRONG: 'NGHIEM_TRONG',
  RAT_NGHIEM_TRONG: 'RAT_NGHIEM_TRONG',
  DAC_BIET_NGHIEM_TRONG: 'DAC_BIET_NGHIEM_TRONG',
} as const;
export type CapDoToiPham = (typeof CapDoToiPham)[keyof typeof CapDoToiPham];

export const NotificationType = {
  CASE_STATUS_CHANGED: 'CASE_STATUS_CHANGED',
  CASE_DEADLINE_NEAR: 'CASE_DEADLINE_NEAR',
  CASE_OVERDUE: 'CASE_OVERDUE',
  CASE_ASSIGNED: 'CASE_ASSIGNED',
  PETITION_RECEIVED: 'PETITION_RECEIVED',
  PETITION_DEADLINE_NEAR: 'PETITION_DEADLINE_NEAR',
  PETITION_OVERDUE: 'PETITION_OVERDUE',
  INCIDENT_DEADLINE_NEAR: 'INCIDENT_DEADLINE_NEAR',
  INCIDENT_OVERDUE: 'INCIDENT_OVERDUE',
  DOCUMENT_UPLOADED: 'DOCUMENT_UPLOADED',
  SYSTEM: 'SYSTEM',
  DEADLINE_RULE_SUBMITTED: 'DEADLINE_RULE_SUBMITTED',
  DEADLINE_RULE_APPROVED: 'DEADLINE_RULE_APPROVED',
  DEADLINE_RULE_REJECTED: 'DEADLINE_RULE_REJECTED',
  DEADLINE_RULE_ACTIVATED: 'DEADLINE_RULE_ACTIVATED',
  DEADLINE_RULE_STALE_REVIEW: 'DEADLINE_RULE_STALE_REVIEW',
  DEADLINE_RULE_WITHDRAWN: 'DEADLINE_RULE_WITHDRAWN',
  DEADLINE_RULE_CHANGES_REQUESTED: 'DEADLINE_RULE_CHANGES_REQUESTED',
  INCIDENT_ASSIGNED: 'INCIDENT_ASSIGNED',
  PETITION_ASSIGNED: 'PETITION_ASSIGNED',
  PETITION_RESULT_REPORTED: 'PETITION_RESULT_REPORTED',
  UTDT_ASSIGNED: 'UTDT_ASSIGNED',
  INCIDENT_CREATED: 'INCIDENT_CREATED',
  DYN_REPORT_RETURNED: 'DYN_REPORT_RETURNED',
  DYN_REPORT_APPROVED: 'DYN_REPORT_APPROVED',
  DYN_REPORT_UNLOCK_GRANTED: 'DYN_REPORT_UNLOCK_GRANTED',
  DYN_REPORT_UNLOCK_REQUESTED: 'DYN_REPORT_UNLOCK_REQUESTED',
  DYN_REPORT_PERIOD_FINALIZED: 'DYN_REPORT_PERIOD_FINALIZED',
  DYN_REPORT_DEADLINE_REMINDER: 'DYN_REPORT_DEADLINE_REMINDER',
  WARD_ASSIGNMENT_SUBMITTED: 'WARD_ASSIGNMENT_SUBMITTED',
  WARD_ASSIGNMENT_RESUBMITTED: 'WARD_ASSIGNMENT_RESUBMITTED',
  WARD_ASSIGNMENT_RETURNED: 'WARD_ASSIGNMENT_RETURNED',
  WARD_ASSIGNMENT_APPROVED: 'WARD_ASSIGNMENT_APPROVED',
  WARD_ASSIGNMENT_DEADLINE_NEAR: 'WARD_ASSIGNMENT_DEADLINE_NEAR',
  WARD_ASSIGNMENT_OVERDUE: 'WARD_ASSIGNMENT_OVERDUE',
  STAY_ALERT_LEVEL: 'STAY_ALERT_LEVEL',
  STAY_ALERT_DIGEST: 'STAY_ALERT_DIGEST',
} as const;
export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];

export const StayRegisterKind = {
  SUSPENSION: 'SUSPENSION',
  DISCONTINUATION: 'DISCONTINUATION',
} as const;
export type StayRegisterKind = (typeof StayRegisterKind)[keyof typeof StayRegisterKind];

export const StayRecordKind = {
  INCIDENT: 'INCIDENT',
  CASE: 'CASE',
} as const;
export type StayRecordKind = (typeof StayRecordKind)[keyof typeof StayRecordKind];

export const StaySource = {
  MANUAL: 'MANUAL',
  EXCEL: 'EXCEL',
  FROM_INCIDENT: 'FROM_INCIDENT',
  FROM_CASE: 'FROM_CASE',
  LEGACY: 'LEGACY',
} as const;
export type StaySource = (typeof StaySource)[keyof typeof StaySource];

export const StayEntryStatus = {
  ACTIVE: 'ACTIVE',
  RESTORED: 'RESTORED',
  EXPIRED: 'EXPIRED',
  MOVED_TO_DISCONTINUATION: 'MOVED_TO_DISCONTINUATION',
  MERGED: 'MERGED',
  RECONCILED: 'RECONCILED',
} as const;
export type StayEntryStatus = (typeof StayEntryStatus)[keyof typeof StayEntryStatus];

export const StayLimitationMode = {
  BY_OCCURRENCE: 'BY_OCCURRENCE',
  PROVISIONAL: 'PROVISIONAL',
  MANUAL: 'MANUAL',
  NOT_APPLICABLE: 'NOT_APPLICABLE',
} as const;
export type StayLimitationMode = (typeof StayLimitationMode)[keyof typeof StayLimitationMode];

export const StayAlertLevel = {
  NONE: 'NONE',
  GREEN: 'GREEN',
  YELLOW: 'YELLOW',
  RED: 'RED',
  EXPIRED: 'EXPIRED',
} as const;
export type StayAlertLevel = (typeof StayAlertLevel)[keyof typeof StayAlertLevel];

export const StayReviewPeriod = {
  MONTH: 'MONTH',
  HALF_YEAR: 'HALF_YEAR',
  YEAR: 'YEAR',
} as const;
export type StayReviewPeriod = (typeof StayReviewPeriod)[keyof typeof StayReviewPeriod];

export const DeadlineRuleStatus = {
  draft: 'draft',
  submitted: 'submitted',
  approved: 'approved',
  active: 'active',
  superseded: 'superseded',
  rejected: 'rejected',
} as const;
export type DeadlineRuleStatus = (typeof DeadlineRuleStatus)[keyof typeof DeadlineRuleStatus];

export const CaseProvenance = {
  FROM_PETITION: 'FROM_PETITION',
  FROM_INCIDENT: 'FROM_INCIDENT',
  DIRECT_DISCOVERY: 'DIRECT_DISCOVERY',
  TRANSFERRED: 'TRANSFERRED',
  SELF_SURRENDER: 'SELF_SURRENDER',
  PROSECUTOR_PROPOSAL: 'PROSECUTOR_PROPOSAL',
  OTHER_LEGAL_SOURCE: 'OTHER_LEGAL_SOURCE',
  UY_THAC_DIEU_TRA: 'UY_THAC_DIEU_TRA',
} as const;
export type CaseProvenance = (typeof CaseProvenance)[keyof typeof CaseProvenance];

export const CaseType = {
  REGULAR: 'REGULAR',
  UY_THAC_DIEU_TRA: 'UY_THAC_DIEU_TRA',
} as const;
export type CaseType = (typeof CaseType)[keyof typeof CaseType];

export const LoaiUyThac = {
  UY_THAC_DIEU_TRA: 'UY_THAC_DIEU_TRA',
  CHUYEN_DON_NGUON_TIN: 'CHUYEN_DON_NGUON_TIN',
  UY_THAC_GIAI_QUYET: 'UY_THAC_GIAI_QUYET',
} as const;
export type LoaiUyThac = (typeof LoaiUyThac)[keyof typeof LoaiUyThac];

export const HuongXuLyDon = {
  GIAO_DON: 'GIAO_DON',
  CHUYEN_DON: 'CHUYEN_DON',
  TRA_LUU_DON: 'TRA_LUU_DON',
} as const;
export type HuongXuLyDon = (typeof HuongXuLyDon)[keyof typeof HuongXuLyDon];

export const LlmProviderKind = {
  ANTHROPIC: 'ANTHROPIC',
  GEMINI: 'GEMINI',
  OPENAI: 'OPENAI',
  SELF_HOSTED: 'SELF_HOSTED',
} as const;
export type LlmProviderKind = (typeof LlmProviderKind)[keyof typeof LlmProviderKind];

export const LlmProviderRole = {
  PRIMARY: 'PRIMARY',
  FALLBACK: 'FALLBACK',
  OFF: 'OFF',
} as const;
export type LlmProviderRole = (typeof LlmProviderRole)[keyof typeof LlmProviderRole];

export const DynReportStatus = {
  DRAFT: 'DRAFT',
  PUBLISHED: 'PUBLISHED',
  SUSPENDED: 'SUSPENDED',
  ARCHIVED: 'ARCHIVED',
} as const;
export type DynReportStatus = (typeof DynReportStatus)[keyof typeof DynReportStatus];

export const DynReportPeriodType = {
  DAILY: 'DAILY',
  WEEKLY: 'WEEKLY',
  MONTHLY: 'MONTHLY',
  QUARTERLY: 'QUARTERLY',
  SEMI_ANNUAL: 'SEMI_ANNUAL',
  YEARLY: 'YEARLY',
  ONE_TIME: 'ONE_TIME',
} as const;
export type DynReportPeriodType = (typeof DynReportPeriodType)[keyof typeof DynReportPeriodType];

export const DynReportSubmissionState = {
  NOT_STARTED: 'NOT_STARTED',
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',
  RETURNED: 'RETURNED',
  APPROVED: 'APPROVED',
} as const;
export type DynReportSubmissionState = (typeof DynReportSubmissionState)[keyof typeof DynReportSubmissionState];

export const DynReportVersionStatus = {
  DRAFT: 'DRAFT',
  PUBLISHED: 'PUBLISHED',
  RETIRED: 'RETIRED',
} as const;
export type DynReportVersionStatus = (typeof DynReportVersionStatus)[keyof typeof DynReportVersionStatus];

export const DynReportRuleOperator = {
  EQ: 'EQ',
  NEQ: 'NEQ',
  GT: 'GT',
  GTE: 'GTE',
  LT: 'LT',
  LTE: 'LTE',
  COMPULSORY_PAIR: 'COMPULSORY_PAIR',
  EXCLUSIVE_PAIR: 'EXCLUSIVE_PAIR',
} as const;
export type DynReportRuleOperator = (typeof DynReportRuleOperator)[keyof typeof DynReportRuleOperator];

export const DynReportRuleSeverity = {
  ERROR: 'ERROR',
  WARNING: 'WARNING',
} as const;
export type DynReportRuleSeverity = (typeof DynReportRuleSeverity)[keyof typeof DynReportRuleSeverity];
