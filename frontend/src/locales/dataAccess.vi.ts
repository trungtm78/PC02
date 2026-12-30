/** Vietnamese texts of the dialog that lets one person see or update the records of other units (S-04). */
export const dataAccess = {
  button: 'Quyền dữ liệu',
  buttonFor: (name: string) => `Quyền dữ liệu của ${name}`,
  title: (name: string) => `Quyền quản lý dữ liệu của ${name}`,
  loading: 'Đang tải quyền dữ liệu...',
  loadFailed: 'Không tải được quyền dữ liệu.',
  retry: 'Thử lại',
  admin: 'Quản trị viên đã thấy toàn bộ dữ liệu',
  ownUnits: 'Đơn vị đang thuộc về',
  noOwnUnits: 'Chưa thuộc đơn vị nào',
  explain:
    'Xem: thấy Đơn thư, Vụ việc, Vụ án của đơn vị đó. Cập nhật: thêm quyền sửa như một thành viên của đơn vị đó.',
  search: 'Tìm đơn vị',
  noMatch: (text: string) => `Không có đơn vị nào khớp "${text}"`,
  noUnits: 'Không còn đơn vị nào khác để cấp quyền',
  unit: 'Đơn vị',
  view: 'Xem',
  update: 'Cập nhật',
  selectAll: (column: string, total: number) => `Chọn tất cả ${total} đơn vị, cột ${column}`,
  filterNote: (total: number) => `Ô chọn tất cả áp dụng cho cả ${total} đơn vị, gồm cả đơn vị đang bị ô tìm ẩn đi.`,
  cell: (column: string, unit: string) => `${column} ${unit}`,
  counts: (view: number, update: number) => `Đang chọn: xem ${view}, cập nhật ${update} đơn vị`,
  save: 'Lưu quyền dữ liệu',
  saving: 'Đang lưu...',
  close: 'Đóng',
  confirmDiscard: 'Thay đổi quyền dữ liệu chưa được lưu. Đóng và bỏ thay đổi?',
  saved: (name: string, view: number, update: number) =>
    `Đã lưu quyền dữ liệu của ${name}: xem ${view}, cập nhật ${update} đơn vị`,
  dismiss: 'Đóng thông báo',
  errors: {
    DATA_ACCESS_CONFLICT:
      'Người khác vừa đổi quyền dữ liệu của người này. Bảng dưới đây đã tải lại giá trị mới, hãy chọn lại rồi lưu.',
    DATA_ACCESS_UNIT_NOT_ALLOWED:
      'Có đơn vị vừa không còn được cấp nữa. Bảng dưới đây đã tải lại danh sách mới, hãy chọn lại rồi lưu.',
    DATA_ACCESS_ADMIN_TARGET: 'Người này vừa trở thành quản trị viên nên không cần cấp quyền dữ liệu.',
  } as Readonly<Record<string, string>>,
  forbidden: 'Bạn không có quyền đổi quyền dữ liệu của người dùng.',
  saveFailed: 'Chưa lưu được quyền dữ liệu. Các ô đã chọn vẫn còn, hãy thử lại.',
};
