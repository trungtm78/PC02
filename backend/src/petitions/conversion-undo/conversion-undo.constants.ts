/** Texts a person reads when a conversion cannot be taken back. */
export const CONVERSION_UNDO = {
  NOT_FOUND: 'Đơn thư không tồn tại',
  NOT_EDITABLE: 'Bạn không có quyền chỉnh sửa bản ghi này',
  NOT_CONVERTED: 'Đơn thư này chưa được chuyển thành Vụ việc hay Vụ án',
  NOT_MADE_FROM_IT: (kind: string) =>
    `${kind} này được liên kết với đơn, không phải được chuyển từ đơn, nên không hoàn tác được.`,
  NOT_THE_PERSON:
    'Chỉ người đã chuyển đơn hoặc quản trị viên mới được hoàn tác.',
  TOO_LATE: (hours: number) =>
    `Đã quá ${hours} giờ kể từ khi chuyển. Hãy nhờ quản trị viên hoàn tác.`,
  OUT_OF_REACH: (kind: string) =>
    `${kind} đã được giao cho đơn vị khác, bạn không còn quyền sửa.`,
  MOVED_ON: (kind: string) =>
    `${kind} không còn ở trạng thái Tiếp nhận nên không hoàn tác được.`,
  HAS_WORK: (kind: string, parts: string[]) =>
    `${kind} đã có ${parts.join(', ')}. Gỡ các mục này trước rồi mới hoàn tác được.`,
  DONE: 'Đã hoàn tác chuyển đổi. Đơn thư chuyển lại được.',
  SOURCE_NOTE: (stt: string) => `Đã hoàn tác chuyển đổi từ đơn thư ${stt}`,
} as const;

export const CONVERTED_KIND_LABEL = {
  INCIDENT: 'Vụ việc',
  CASE: 'Vụ án',
} as const;

/** How many hours the person who converted may take it back, when the setting says nothing. */
export const DEFAULT_UNDO_HOURS = 72;
