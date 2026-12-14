/**
 * Vietnamese texts of the tab "Lịch sử" of an entry of the "Sổ Tạm đình chỉ" / "Sổ Đình chỉ" (AC-21): what changed, by whom
 * and when. The server answers with CODES (the kind of a row, the name of a cell); the words are here. A separate file
 * because the form and the dialogs are written at the same time in `stayRegister.vi.ts`.
 */
import { StayLimitationMode } from '@/shared/enums/generated';

export const stayRegisterHistory = {
  loading: 'Đang tải lịch sử…',
  loadFailed: 'Không tải được lịch sử của bản ghi. Dữ liệu bản ghi không bị ảnh hưởng.',
  retry: 'Thử lại',
  empty: 'Bản ghi chưa có thay đổi nào được ghi lại.',
  truncated: (count: number) => `Chỉ hiện ${count.toLocaleString('vi-VN')} thay đổi gần nhất.`,
  unknownPerson: 'Không rõ người thực hiện',
  openOtherEntry: (code: string) => `Mở bản ghi ${code}`,
  /** A value the person may not read, and a value that is no longer there. */
  restricted: 'Ô này bị giới hạn xem: không hiện giá trị.',
  blank: '(trống)',
  yes: 'Có',
  no: 'Không',
  /** For a cell whose value is an id or a list of codes: the change is told, the value is not. */
  changedWithoutValue: 'đã được thay đổi',
  reason: (text: string) => `Lý do: ${text}`,
  change: (old: string, next: string) => `${old} → ${next}`,
  /** What a row of each kind says (`STAY_CHANGE_KIND`). */
  kinds: {
    CREATE: 'Tạo bản ghi',
    createAgain: (times: number) => `Tạo bản ghi (lần thứ ${times})`,
    UPDATE: (cell: string) => `Sửa ô “${cell}”`,
    updateOther: 'Sửa một ô',
    RESTORE: 'Phục hồi bản ghi',
    CONFIRM_EXPIRY: 'Ghi nhận hết thời hiệu (bản ghi còn hiệu lực)',
    CLEAR_EXPIRY: 'Gỡ ghi nhận hết thời hiệu',
    RECORD_EXPIRY: 'Ghi nhận hết thời hiệu và kết thúc bản ghi',
    MOVE_TO_DISCONTINUATION: 'Chuyển sang Sổ Đình chỉ',
    movedTo: (code: string) => `Chuyển sang Sổ Đình chỉ: bản ghi ${code}`,
    ARCHIVE: 'Chuyển vào lưu trữ',
    UNARCHIVE: 'Đưa ra khỏi lưu trữ',
    ATTACH: 'Gắn bản ghi với hồ sơ gốc',
    MERGE: 'Gộp bản ghi',
    UNMERGE: 'Bỏ gộp bản ghi',
    UNDO_RESTORE: 'Huỷ phục hồi',
    UNDO_EXPIRY: 'Huỷ ghi nhận hết thời hiệu',
    RECONCILE: 'Đóng do đối soát',
    ACCUSED_ADDED_BY_IMPORT: 'Nhập từ Excel: thêm một bị can',
    ACCUSED_UPDATED: 'Cập nhật danh sách bị can',
    accusedCounts: (counts: { count: number; added: number; edited: number; removed: number; moved: number }) =>
      [
        `${counts.count.toLocaleString('vi-VN')} bị can`,
        ...(counts.added ? [`thêm ${counts.added}`] : []),
        ...(counts.edited ? [`sửa ${counts.edited}`] : []),
        ...(counts.removed ? [`xoá ${counts.removed}`] : []),
        ...(counts.moved ? [`đổi vị trí ${counts.moved}`] : []),
      ].join(', '),
    REVIEW: 'Ghi nhận rà soát',
    reviewOn: (day: string) => `Ghi nhận rà soát ngày ${day}`,
    REVIEW_CORRECTION: 'Đính chính một dòng rà soát',
    other: 'Thay đổi khác',
  },
  /** The cells of the limitation and of the record of the expiry; the other cells are worded by the form (`form.fields`). */
  fields: {
    limitationEndsOn: 'Ngày hết thời hiệu',
    limitationMode: 'Cách tính thời hiệu',
    limitationAdjustReason: 'Lý do sửa thời hiệu',
    expiryConfirmed: 'Đã ghi nhận hết thời hiệu',
    expiryDecisionNumber: 'Số QĐ hết thời hiệu',
    expiryDecisionDate: 'Ngày QĐ hết thời hiệu',
    expiryResult: 'Kết quả khi hết thời hiệu',
    expiryReason: 'Lý do hết thời hiệu',
    status: 'Trạng thái',
    missingInfo: 'Thiếu thông tin',
    missingDecision: 'Thiếu quyết định',
    custodyOfficerName: 'Cán bộ quản lý (ghi bằng tên)',
  },
  limitationModes: {
    [StayLimitationMode.BY_OCCURRENCE]: 'Tính từ ngày xảy ra',
    [StayLimitationMode.PROVISIONAL]: 'Tạm tính từ ngày tiếp nhận',
    [StayLimitationMode.MANUAL]: 'Sửa tay',
    [StayLimitationMode.NOT_APPLICABLE]: 'Không áp dụng',
  },
} as const;
