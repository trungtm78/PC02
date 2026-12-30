/**
 * Vietnamese labels for audit log `action` strings.
 *
 * Source of truth: `audit_logs.action` column, populated by backend services
 * (cases, petitions, incidents, auth, etc.). Backend keys grep'd from
 * `backend/src/**\/*.service.ts` action constants.
 *
 * When backend adds a new action constant, append a key here. Missing keys
 * fall back via `getAuditActionLabel` to lowercased+space-replaced text so
 * the activity log keeps rendering legibly until labeled.
 */
export const AUDIT_ACTION_LABEL: Record<string, string> = {
  // Cases
  CASE_CREATED: 'Tạo vụ án',
  CASE_UPDATED: 'Cập nhật vụ án',
  CASE_DELETED: 'Xóa vụ án',
  CASE_ASSIGNED: 'Phân công vụ án',
  CASE_STATUS_CHANGED: 'Đổi trạng thái vụ án',

  // Incidents
  INCIDENT_CREATED: 'Tạo vụ việc',
  INCIDENT_UPDATED: 'Cập nhật vụ việc',
  INCIDENT_DELETED: 'Xóa vụ việc',
  INCIDENT_ASSIGNED: 'Phân công vụ việc',
  INCIDENT_STATUS_CHANGED: 'Đổi trạng thái vụ việc',
  INCIDENT_DEADLINE_EXTENDED: 'Gia hạn thời hạn vụ việc',
  INCIDENT_TRANSFERRED: 'Chuyển vụ việc',
  INCIDENT_MERGED: 'Gộp vụ việc',
  INCIDENT_PROSECUTED: 'Khởi tố vụ việc',

  // Petitions
  PETITION_CREATED: 'Tiếp nhận đơn thư',
  PETITION_AUTO_CREATED: 'Tự động tạo đơn thư',
  PETITION_UPDATED: 'Cập nhật đơn thư',
  PETITION_DELETED: 'Xóa đơn thư',
  PETITION_ASSIGNED: 'Phân công đơn thư',
  PETITION_EXPORTED: 'Xuất đơn thư',
  PETITION_CONVERTED_TO_CASE: 'Chuyển đơn thư thành vụ án',
  PETITION_CONVERTED_TO_INCIDENT: 'Chuyển đơn thư thành vụ việc',

  // Conclusions / Proposals / Investigations
  CONCLUSION_CREATED: 'Tạo kết luận',
  CONCLUSION_UPDATED: 'Cập nhật kết luận',
  CONCLUSION_DELETED: 'Xóa kết luận',
  PROPOSAL_CREATED: 'Tạo đề xuất',
  PROPOSAL_UPDATED: 'Cập nhật đề xuất',
  PROPOSAL_DELETED: 'Xóa đề xuất',
  INVESTIGATION_SUPPLEMENT_CREATED: 'Tạo bổ sung điều tra',
  INVESTIGATION_SUPPLEMENT_DELETED: 'Xóa bổ sung điều tra',

  // Subjects / Documents / Lawyers
  SUBJECT_CREATED: 'Tạo đối tượng',
  SUBJECT_UPDATED: 'Cập nhật đối tượng',
  SUBJECT_DELETED: 'Xóa đối tượng',
  DOCUMENT_CREATED: 'Tạo tài liệu',
  DOCUMENT_UPDATED: 'Cập nhật tài liệu',
  DOCUMENT_DELETED: 'Xóa tài liệu',
  LAWYER_CREATED: 'Tạo luật sư',
  LAWYER_UPDATED: 'Cập nhật luật sư',
  LAWYER_DELETED: 'Xóa luật sư',

  // Workflow (transfer/exchange/delegation/guidance)
  EXCHANGE_CREATED: 'Tạo trao đổi vụ án',
  EXCHANGE_UPDATED: 'Cập nhật trao đổi',
  EXCHANGE_DELETED: 'Xóa trao đổi',
  DELEGATION_CREATED: 'Tạo ủy quyền điều tra',
  DELEGATION_UPDATED: 'Cập nhật ủy quyền',
  DELEGATION_DELETED: 'Xóa ủy quyền',
  GUIDANCE_CREATED: 'Tạo hướng dẫn nghiệp vụ',
  GUIDANCE_UPDATED: 'Cập nhật hướng dẫn',
  GUIDANCE_DELETED: 'Xóa hướng dẫn',

  // Master class
  MASTER_CLASS_CREATED: 'Tạo lớp phân loại',
  MASTER_CLASS_UPDATED: 'Cập nhật lớp phân loại',
  MASTER_CLASS_DELETED: 'Xóa lớp phân loại',

  // Auth
  USER_LOGIN: 'Đăng nhập',
  USER_LOGIN_FAILED: 'Đăng nhập thất bại',
  USER_LOGIN_BLOCKED_PENDING_PASSWORD_CHANGE: 'Đăng nhập bị chặn (chưa đổi mật khẩu)',
  TOKEN_REFRESHED: 'Làm mới phiên đăng nhập',
  PASSWORD_CHANGED: 'Đổi mật khẩu',
  PASSWORD_RESET: 'Đặt lại mật khẩu',
  ADMIN_PASSWORD_RESET: 'Quản trị viên đặt lại mật khẩu',
  FIRST_LOGIN_PASSWORD_CHANGED: 'Đổi mật khẩu lần đầu',

  // Users / roles / teams
  USER_CREATED: 'Tạo người dùng',
  USER_UPDATED: 'Cập nhật người dùng',
  USER_DELETED: 'Xóa người dùng',
  ROLE_PERMISSIONS_UPDATED: 'Cập nhật quyền của vai trò',
  TEAM_CREATED: 'Tạo tổ/đội',
  TEAM_UPDATED: 'Cập nhật tổ/đội',
  TEAM_DELETED: 'Xóa tổ/đội',
  TEAM_MEMBER_ADDED: 'Thêm thành viên tổ/đội',
  TEAM_MEMBER_REMOVED: 'Gỡ thành viên tổ/đội',

  // Units: processing results, accounts, access to data
  PETITION_RESULT_ADDED: 'Báo cáo kết quả xử lý đơn thư',
  PETITION_PROCESSING_UNIT_CHANGED: 'Đổi đơn vị xử lý đơn thư',
  PETITION_UNITS_LINKED: 'Nối đơn thư cũ với đơn vị xử lý',
  PETITION_UNITS_UNLINKED: 'Hoàn tác nối đơn thư với đơn vị xử lý',
  USER_DATA_ACCESS_SAVED: 'Đặt quyền dữ liệu của người dùng',
  UNIT_ACCOUNTS_ISSUED: 'Cấp tài khoản đơn vị',
  UNIT_ACCOUNTS_UNDONE: 'Hoàn tác cấp tài khoản đơn vị',
  WARD_CONTACTS_UPDATED: 'Cập nhật liên hệ hồ sơ phân công',

  // Data scope
  DATA_GRANT_CREATED: 'Cấp quyền truy cập dữ liệu',
  DATA_GRANT_REVOKED: 'Thu hồi quyền truy cập dữ liệu',

  // Stay registers (suspension and discontinuation)
  STAY_ENTRY_CREATED: 'Thêm bản ghi sổ',
  STAY_ENTRY_RESTORED: 'Phục hồi bản ghi sổ',
  STAY_ENTRY_EXPIRY_RECORDED: 'Ghi nhận hết thời hiệu',
  STAY_ENTRY_EXPIRY_CLEARED: 'Bỏ ghi nhận hết thời hiệu',
  STAY_ENTRY_MOVED_TO_DISCONTINUATION: 'Chuyển bản ghi sổ sang đình chỉ',
  STAY_ENTRY_UPDATED: 'Sửa bản ghi sổ',
  STAY_ENTRY_DELETED: 'Xoá bản ghi sổ',
  STAY_ENTRY_DELETED_WITH_DATA: 'Xoá bản ghi sổ kèm dữ liệu',
  STAY_ENTRY_ARCHIVED: 'Lưu trữ bản ghi sổ',
  STAY_ENTRY_UNARCHIVED: 'Khôi phục bản ghi sổ từ lưu trữ',
  STAY_ENTRY_RESTORE_UNDONE: 'Hoàn tác phục hồi trên sổ',
  STAY_ENTRY_EXPIRY_UNDONE: 'Hoàn tác hết thời hiệu',
  STAY_ENTRY_UNMERGED: 'Bỏ gộp bản ghi sổ',
  STAY_ENTRY_RECONCILED: 'Đóng bản ghi sổ lệch hồ sơ gốc',
  STAY_ENTRY_ATTACHED: 'Gắn hồ sơ gốc cho bản ghi sổ',
  STAY_ENTRY_MERGED: 'Gộp bản ghi sổ',
  STAY_RECORD_CREATED_FROM_ENTRY: 'Tạo hồ sơ từ bản ghi sổ',
  STAY_ENTRY_LIMITATION_ADJUSTED: 'Sửa thời hiệu trên sổ',
  STAY_ENTRY_REVIEWED: 'Rà soát bản ghi sổ',
  STAY_ENTRY_REVIEW_CORRECTED: 'Sửa dòng rà soát',
  STAY_ENTRIES_EXPORTED: 'Xuất Excel sổ',
  STAY_IMPORT_CONFIRMED: 'Nhập sổ từ Excel',
  STAY_BACKFILL_RUN: 'Nạp sổ từ hồ sơ có sẵn',
  STAY_BACKFILL_UNDONE: 'Hoàn tác lượt nạp sổ',

  // Generic CRUD (rarely used directly)
  CREATE: 'Tạo mới',
};

export function getAuditActionLabel(
  action: string | null | undefined,
): string {
  if (!action) return '';
  return AUDIT_ACTION_LABEL[action] ?? action.replace(/_/g, ' ').toLowerCase();
}
