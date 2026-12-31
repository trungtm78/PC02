/**
 * Vietnamese UI labels — single source of truth for UI strings.
 *
 * STATUS LABELS are re-exported from shared/enums rather than duplicated.
 * To migrate a hardcoded label string to use vi.*: import the matching key.
 * To add multi-language support later: replace this file with i18next
 * namespaces using the same key structure — no call sites change.
 *
 * Migration priority: grep for strings that appear ≥3 times, migrate top-down.
 */

// ── Status labels (source: shared/enums — do NOT re-declare here) ────────────
export { PROPOSAL_STATUS_LABEL as proposalStatus } from '@/shared/enums/proposal-status';
export { CONCLUSION_STATUS_LABEL as conclusionStatus } from '@/shared/enums/conclusion-status';
export { REPORT_TDC_STATUS_LABEL as reportTdcStatus } from '@/shared/enums/report-tdc-status';
export { ROLE_LABEL as roles, getRoleLabel } from '@/shared/enums/role-labels';
export {
  AUDIT_ACTION_LABEL as auditActions,
  getAuditActionLabel,
} from '@/shared/enums/audit-action-labels';

export { llmConfig } from './llmConfig.vi';
export { ocrImport, ocrErrorText } from './ocrImport.vi';
export { ocrQuality } from './ocrQuality.vi';
export { teams } from './teams.vi';
export { multiFKSelect } from './multiFKSelect.vi';
export { reportCriteria } from './reportCriteria.vi';
export { permissions } from './permissions.vi';

// ── Error messages ────────────────────────────────────────────────────────────

export const errors = {
  loadFailed: 'Không thể tải dữ liệu. Vui lòng thử lại.',
  saveFailed: 'Không thể lưu. Vui lòng thử lại.',
  deleteFailed: 'Không thể xóa. Vui lòng thử lại.',
  updateFailed: 'Không thể cập nhật. Vui lòng thử lại.',
  unauthorized: 'Bạn không có quyền thực hiện thao tác này.',
  serverError: 'Lỗi máy chủ. Vui lòng thử lại sau.',
  notFound: 'Không tìm thấy dữ liệu.',
  invalidInput: 'Dữ liệu nhập không hợp lệ.',
  popupBlocked: 'Trình duyệt chặn popup. Vui lòng cho phép popup và thử lại.',
  sessionExpired: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
} as const;

export type ErrorKey = keyof typeof errors;

// ── Common UI actions ─────────────────────────────────────────────────────────

export const common = {
  save: 'Lưu',
  cancel: 'Hủy',
  delete: 'Xóa',
  edit: 'Sửa',
  add: 'Thêm mới',
  search: 'Tìm kiếm...',
  loading: 'Đang tải...',
  noData: 'Không có dữ liệu',
  confirm: 'Xác nhận',
  close: 'Đóng',
  retry: 'Thử lại',
  submit: 'Gửi',
  approve: 'Phê duyệt',
  reject: 'Từ chối',
  export: 'Xuất file',
  print: 'In',
  view: 'Xem chi tiết',
  assign: 'Phân công',
} as const;

export type CommonKey = keyof typeof common;

export const formActions = {
  back: 'Quay lại',
  cancel: 'Hủy',
  printDocuments: 'In chứng từ',
  saveDraft: 'Lưu tạm',
} as const;

export const petitionForm = {
  clone: {
    action: 'Tạo đơn mới từ đơn này',
    description: 'Sao chép toàn bộ ô đã nhập sang một đơn mới.',
    reviewNotice: 'Đã sao chép các ô đã nhập. Kiểm tra lại ngày, hạn xử lý, kết quả và phân công trước khi lưu.',
  },
} as const;

export const caseForm = {
  leave: 'Vụ án đang nhập chưa được lưu. Rời trang này thì mất phần vừa nhập. Vẫn rời?',
  clone: {
    action: 'Tạo mới từ hồ sơ này',
    loading: 'Đang sao chép...',
    loadError: 'Không thể tải đầy đủ đối tượng và vật chứng. Vui lòng thử lại.',
    reviewNotice: 'Đã sao chép các ô đã nhập. Kiểm tra lại ngày, hạn xử lý, kết quả và phân công trước khi lưu.',
    decisionNumberRequired: 'Số quyết định ủy thác mới phải khác hồ sơ gốc.',
  },
  uploadFailed: 'Đã lưu hồ sơ nhưng {count} file tải lên lỗi. Hãy thử lại tải lên.',
  media: {
    title: 'Tài liệu ghi âm, ghi hình',
    hint: 'Tệp ghi âm, ghi hình là chứng cứ quan trọng. Tối đa 100 MB/tệp; MP3, MP4, AVI, WAV, MOV, WMV.',
    recordingDate: 'Ngày ghi',
    choose: 'Kéo thả tệp vào đây hoặc bấm để chọn',
    empty: 'Chưa có tệp ghi âm, ghi hình',
    staged: 'Chờ lưu hồ sơ để tải lên',
    recorded: 'Ngày ghi',
    invalidFormat: 'Định dạng tệp không được hỗ trợ',
    tooLarge: 'Tệp vượt quá 100 MB',
    invalidDate: 'Chọn ngày ghi hợp lệ trước khi thêm tệp',
    download: 'Tải xuống',
    remove: 'Xóa',
    confirmDelete: 'Xóa tệp ghi âm, ghi hình này?',
    downloadFailed: 'Không thể tải tệp xuống. Vui lòng thử lại.',
    deleteFailed: 'Không thể xóa tệp. Vui lòng thử lại.',
    listFailed: 'Không thể tải danh sách ghi âm, ghi hình. Vui lòng thử lại.',
  },
} as const;

export const incidentForm = {
  saved: {
    created: 'Đã lưu vụ việc mới.',
    updated: (code: string) => `Đã cập nhật vụ việc${code ? ` ${code}` : ''}.`,
  },
  leave: 'Vụ việc đang sửa chưa được lưu. Rời trang này thì mất phần vừa nhập. Vẫn rời?',
  clone: {
    action: 'Tạo mới từ vụ việc này',
    reviewNotice: 'Đã sao chép các ô đã nhập. Kiểm tra lại ngày, hạn xử lý, kết quả và phân công trước khi lưu.',
  },
  uploadFailed: 'Đã lưu vụ việc nhưng {count} file tải lên lỗi. Hãy thử lại tải lên.',
} as const;

export const recordReview = {
  reasons: {
    NAME_MATCH: 'Trùng tên',
    NAME_SIMILAR: 'Tên có phần tương tự',
    DECISION_NUMBER_MATCH: 'Trùng số quyết định',
    ID_NUMBER_MATCH: 'Trùng số CCCD',
    PHONE_MATCH: 'Trùng số điện thoại',
    CONTENT_MATCH: 'Nội dung tương tự',
    DATE_MATCH: 'Trùng ngày liên quan',
    LOCATION_MATCH: 'Trùng địa điểm',
    OTHER: 'Thông tin tương tự',
  },
  namePlaceholder: 'Gõ để gợi ý tên đã có hoặc nhập tên mới',
  usedCount: 'Đã dùng {count} lần',
  sectionLabel: 'Rà soát hồ sơ có thể trùng',
  reviewAction: 'Rà soát trùng',
  reviewLoading: 'Đang rà soát...',
  reviewUnavailable: 'Không thể rà soát hồ sơ trùng. Vui lòng thử lại trước khi lưu.',
  noMatches: 'Chưa thấy hồ sơ trùng trong phạm vi được xem.',
  highConfidence: 'Khả năng trùng cao',
  possibleMatch: 'Có thể trùng',
  acknowledgeAction: 'Đã rà soát các hồ sơ trùng',
  acknowledged: 'Đã xác nhận rà soát.',
  continueForm: 'Có thể tiếp tục nhập thông tin hoặc lưu hồ sơ.',
  collapseAction: 'Thu nhỏ kết quả rà soát',
  expandAction: 'Mở lại kết quả rà soát',
  candidateDetails: 'Thông tin hồ sơ cần rà soát',
  closeDetails: 'Đóng thông tin hồ sơ',
  minimizeDetails: 'Thu nhỏ và tiếp tục nhập',
  recordNumber: 'STT/Mã hồ sơ',
  candidateName: 'Tên',
  confidence: 'Mức độ',
  reason: 'Lý do',
  candidateCount: 'Có {count} hồ sơ cần xem',
  popupTitle: 'Cảnh báo: có hồ sơ trùng',
  popupWarning:
    'Có {count} hồ sơ đã có trong hệ thống trùng cao với hồ sơ đang nhập. Bấm vào mã từng hồ sơ để xem chi tiết trước khi quyết định tạo mới.',
  popupBack: 'Quay lại sửa',
  popupContinue: 'Đã rà soát, vẫn tạo mới',
  receivedDate: 'Ngày tiếp nhận',
  summary: 'Tóm tắt nội dung',
} as const;

export const documentStage = {
  createHint: {
    petition: 'Chọn file khi tạo mới; hệ thống tải lên sau khi lưu đơn thư.',
    incident: 'Chọn file khi tạo mới; hệ thống tải lên sau khi lưu vụ việc.',
    case: 'Chọn file khi tạo mới; hệ thống tải lên sau khi lưu hồ sơ.',
  },
} as const;

// ── Navigation labels ─────────────────────────────────────────────────────────

export const nav = {
  dashboard: 'Tổng quan',
  cases: 'Quản lý Vụ án',
  incidents: 'Quản lý Vụ việc',
  petitions: 'Quản lý Đơn thư',
  objects: 'Quản lý Đối tượng',
  reports: 'Báo cáo',
  kpi: 'KPI Dashboard',
  calendar: 'Lịch công tác',
  settings: 'Cài đặt hệ thống',
  activityLog: 'Nhật ký hoạt động',
  lawyers: 'Luật sư',
} as const;

export type NavKey = keyof typeof nav;

// ── Form field labels (frequently duplicated) ─────────────────────────────────

export const fields = {
  status: 'Trạng thái',
  deadline: 'Thời hạn',
  investigator: 'Điều tra viên',
  unit: 'Đơn vị',
  notes: 'Ghi chú',
  createdAt: 'Ngày tạo',
  updatedAt: 'Cập nhật lần cuối',
  createdBy: 'Người tạo',
  assignedTo: 'Người phụ trách',
  action: 'Thao tác',
} as const;

export type FieldKey = keyof typeof fields;

// ── Popup tạo nhanh mục danh mục trên ô tìm ──────────────────────────────────

interface KhaiTaoNhanh {
  /** Danh từ chỉ mục đang tạo, viết thường — ghép vào mọi câu của popup. */
  danhTu: string;
  tieuDe: string;
  nhanTen: string;
  goiY: string;
}

const hoaChuDau = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const KHAI_TAO_NHANH_CHUNG: KhaiTaoNhanh = {
  danhTu: 'mục danh mục',
  tieuDe: 'Tạo mục danh mục',
  nhanTen: 'Tên mục danh mục',
  goiY: '',
};

/** Khoá là `Directory.type` mà máy chủ cho tạo nhanh (`LOAI_TAO_NHANH_DUOC`). */
const KHAI_TAO_NHANH_THEO_LOAI: Record<string, KhaiTaoNhanh> = {
  DON_VI: {
    danhTu: 'đơn vị',
    tieuDe: 'Tạo đơn vị xử lý',
    nhanTen: 'Tên đơn vị',
    goiY: 'Ví dụ: Công an phường Bến Nghé',
  },
  LOAI_THONG_TIN: {
    danhTu: 'loại thông tin',
    tieuDe: 'Tạo loại thông tin',
    nhanTen: 'Tên loại thông tin',
    goiY: 'Ví dụ: Tố giác, Khiếu nại (Quyết định tố tụng)',
  },
  NGUON_DON: {
    danhTu: 'nguồn đơn',
    tieuDe: 'Tạo nguồn đơn/đơn vị giao',
    nhanTen: 'Tên nguồn đơn/đơn vị giao',
    goiY: 'Ví dụ: Bưu điện, Trực tiếp, PC01 Công an TP. Hồ Chí Minh',
  },
};

/** Câu chữ popup tạo nhanh cho một loại danh mục; loại chưa khai dùng câu chữ chung. */
export function taoNhanhDanhMuc(type: string) {
  const khai = Object.prototype.hasOwnProperty.call(KHAI_TAO_NHANH_THEO_LOAI, type)
    ? KHAI_TAO_NHANH_THEO_LOAI[type]
    : KHAI_TAO_NHANH_CHUNG;
  const { danhTu } = khai;
  return {
    tieuDe: khai.tieuDe,
    nhanTen: khai.nhanTen,
    goiY: khai.goiY,
    moTa: `${hoaChuDau(danhTu)} tạo ở đây dùng được ngay và cần quản trị duyệt lại sau.`,
    loiRong: `${khai.nhanTen} không được để trống`,
    daCo: (ten: string) =>
      `${hoaChuDau(danhTu)} này đã có trong danh mục với tên "${ten}". Bấm "Dùng ${danhTu} đã có" để chọn, tránh tạo hai dòng cho cùng một ${danhTu}.`,
    nutDungDaCo: `Dùng ${danhTu} đã có`,
    nutTao: 'Tạo',
    dangTao: 'Đang tạo…',
    nutHuy: common.cancel,
  };
}

// ── First-login forced password change (D1) ──────────────────────────────────

export const firstLoginPasswordChange = {
  title: 'Đổi mật khẩu lần đầu',
  hint: 'Anh/chị phải đổi mật khẩu trước khi sử dụng hệ thống. Mật khẩu tạm thời chỉ dùng để đăng nhập lần đầu — vui lòng đặt mật khẩu mới của riêng anh/chị. Quản trị viên không thể xem mật khẩu mới.',
  newPasswordLabel: 'Mật khẩu mới',
  confirmPasswordLabel: 'Nhập lại mật khẩu mới',
  submitButton: 'Đổi mật khẩu và vào hệ thống',
  submitting: 'Đang đổi mật khẩu...',
  successMessage: 'Đổi mật khẩu thành công. Đang chuyển vào hệ thống sau 3 giây...',
  errorWeak: 'Mật khẩu chưa đủ mạnh, vui lòng kiểm tra danh sách yêu cầu bên trên.',
  errorSameAsTemp: 'Mật khẩu mới không được trùng mật khẩu tạm thời.',
  errorMismatch: 'Hai mật khẩu chưa trùng nhau.',
  errorTokenExpired: 'Phiên đổi mật khẩu đã hết hạn. Vui lòng đăng nhập lại.',
  errorNetwork: 'Không kết nối được máy chủ. Mật khẩu chưa được đổi, vui lòng thử lại.',
  countdownLabel: (minutes: number) => `Phiên đổi mật khẩu hết hạn sau ${minutes} phút.`,
  countdownExpiringSoon: (minutes: number) => `Còn ${minutes} phút trước khi phiên hết hạn — vui lòng hoàn tất.`,
  showPassword: 'Hiện mật khẩu mới',
  hidePassword: 'Ẩn mật khẩu mới',
  showConfirmPassword: 'Hiện xác nhận mật khẩu',
  hideConfirmPassword: 'Ẩn xác nhận mật khẩu',
} as const;

// ── Admin temp password handover modal (F1) ──────────────────────────────────

export const tempPasswordHandover = {
  title: 'Mật khẩu tạm thời',
  warning:
    '⚠ Mật khẩu này chỉ hiển thị MỘT LẦN. Sau khi đóng, hệ thống không thể xem lại — anh/chị phải reset lại nếu mất.',
  userLabel: 'Cán bộ',
  copyButton: 'Sao chép mật khẩu',
  copySuccess: '✓ Đã sao chép mật khẩu tạm thời.',
  copyFallback:
    'Trình duyệt không hỗ trợ tự động sao chép. Vui lòng bôi đen mật khẩu bên trên và nhấn Ctrl+C.',
  acknowledgeCheckbox:
    'Tôi đã bàn giao mật khẩu cho cán bộ và hiểu rằng mật khẩu sẽ không hiển thị lại.',
  closeButton: 'Đóng',
  passwordLabel: 'Mật khẩu',
} as const;

// ── Mobile app download (LoginPage section) ──────────────────────────────────

export const mobileDownload = {
  sectionTitle: 'Tải ứng dụng di động',
  androidLabel: 'Android',
  androidDownloadLink: 'Tải APK trực tiếp',
  iosLabel: 'iOS',
  // No "Sắp ra mắt" / "Đang phát triển" status captions — placeholder visuals
  // (dashed border + brand logo / striped overlay) communicate disabled state.
  // Screen readers receive explicit context via placeholderAriaLabel below.
  qrAriaLabel: (platform: string) => `Mã QR tải ứng dụng ${platform}`,
  placeholderAriaLabel: (platform: string) =>
    `Ứng dụng ${platform} chưa sẵn sàng`,
  qrErrorFallback: (url: string) => `Truy cập trực tiếp: ${url}`,
} as const;

export const incidentResult = {
  title: (code: string) => `Kết quả xử lý — vụ việc ${code}`,
  label: 'Kết quả xử lý, giải quyết khác',
  close: 'Đóng',
  save: 'Lưu',
  saving: 'Đang lưu...',
  saveError: 'Không lưu được kết quả. Vui lòng thử lại.',
} as const;
