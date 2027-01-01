/** Vietnamese texts of the petition form, its conversion and its deletion. */
const list = (parts: string[]) => parts.join(', ');

export const petitionForm = {
  saved: {
    created: (code: string) => `Đã lưu đơn thư mới, mã ${code}.`,
    createdNoCode: 'Đã lưu đơn thư mới.',
    updated: (code: string) => `Đã cập nhật đơn ${code}.`,
    toIncident: (code: string, target: string) => `Đã chuyển đơn ${code} thành vụ việc${target ? ` ${target}` : ''}.`,
    toCase: (code: string, target: string) => `Đã chuyển đơn ${code} thành vụ án${target ? ` ${target}` : ''}.`,
  },
  leave: 'Đơn thư đang nhập chưa được lưu. Rời trang này thì mất phần vừa nhập. Vẫn rời?',
  cancel: 'Bạn có chắc chắn muốn hủy? Dữ liệu chưa lưu sẽ bị mất.',
  saveBeforeConverting: 'Đơn đang có nội dung chưa lưu. Bấm Cập nhật để lưu rồi mới chuyển đổi, để vụ việc hoặc vụ án nhận đủ nội dung.',
  conflict: {
    title: 'Chưa lưu: đơn vừa được người khác cập nhật',
    kept: 'Nội dung bạn đã nhập vẫn còn trên màn hình.',
    newResult: (when: string) =>
      `Có báo cáo kết quả xử lý mới${when ? ` lúc ${when}` : ''}. Báo cáo này được giữ nguyên trong lịch sử.`,
    newResultText: 'Nội dung báo cáo mới:',
    ownResult: 'Bạn cũng đã sửa ô kết quả xử lý: nếu lưu, nội dung của bạn thành một lần báo cáo mới, sau báo cáo trên.',
    bothChanged: 'Hai bên cùng sửa các ô sau. Bản của bạn đang được giữ, hãy xem lại trước khi lưu:',
    theirs: (value: string) => `bản mới: ${value}`,
    empty: '(để trống)',
    take: 'Lấy bản mới, giữ nội dung tôi đã nhập',
    taken: 'Đã lấy bản mới nhất và giữ nội dung bạn đã nhập. Xem lại rồi bấm Cập nhật để lưu.',
    readFailed: 'Đơn vừa được người khác cập nhật nhưng chưa tải được bản mới. Nội dung bạn đã nhập vẫn còn, hãy bấm Cập nhật để thử lại.',
    noLongerEditable: 'Bạn không còn quyền sửa đơn này. Hãy chép lại nội dung cần giữ trước khi rời trang.',
  },
  errors: {
    birthYear: (from: number, to: number) => `Năm sinh không hợp lệ: nhập 4 chữ số, từ ${from} đến ${to}`,
    idNumber: 'Số CCCD không hợp lệ: CCCD có 12 số, CMND có 9 số, hoặc nhập số hộ chiếu',
    futureDate: (caption: string) => `${caption} không được là ngày tương lai`,
    oldDate: (caption: string, from: number) => `${caption} không hợp lệ: năm phải từ ${from}`,
    idIssueDate: 'Ngày cấp CCCD',
    offenceDate: 'Ngày tội phạm xảy ra',
    receivedDate: 'Ngày tiếp nhận',
  },
  direction: {
    /** The status the direction gives, said only when this save really gives it. */
    willBecome: (status: string) => `Lưu xong, đơn chuyển sang "${status}".`,
    newStays: 'Đơn mới lưu ở trạng thái "Mới tiếp nhận".',
    unchanged: 'Trạng thái của đơn không đổi khi lưu.',
  },
  unit: {
    noLonger: (unit: string) => `${unit} sẽ không còn thấy đơn này`,
    keepsAsCreator: (unit: string) => `${unit} vẫn thấy đơn này vì là đơn vị tạo đơn`,
  },
  remove: {
    loading: 'Đang kiểm tra đơn có báo cáo, tệp hoặc hồ sơ liên kết...',
    failed: 'Chưa đọc được thông tin của đơn nên chưa xoá được.',
    retry: 'Thử lại',
    petition: (code: string, sender: string) => `đơn ${code}${sender ? `, người gửi ${sender}` : ''}`,
    anonymous: 'nặc danh',
    goesWithIt: (parts: string[]) => `Mất theo đơn: ${list(parts)}.`,
    reports: (n: number) => `${n.toLocaleString('vi-VN')} lần báo cáo kết quả xử lý`,
    files: (n: number) => `${n.toLocaleString('vi-VN')} tệp đính kèm`,
    unknownFiles: 'các tệp đính kèm nếu có (bạn không có quyền xem số tệp)',
    nothing: 'Đơn chưa có báo cáo kết quả hay tệp đính kèm.',
    linkedIncident: (name: string) =>
      `Đơn đã chuyển thành vụ việc ${name}. Vụ việc và các tệp đã chuyển sang không bị xoá, nhưng không còn mở được đơn gốc.`,
    linkedCase: (name: string) =>
      `Đơn đã chuyển thành vụ án ${name}. Vụ án và các tệp đã chuyển sang không bị xoá, nhưng không còn mở được đơn gốc.`,
    final: 'Xoá rồi đơn không còn hiện ở danh sách, tìm kiếm và thống kê. Muốn khôi phục phải nhờ quản trị viên.',
  },
  source: {
    label: 'Đơn thư gốc',
    open: 'Mở đơn gốc',
    loading: 'Đang tải đơn gốc...',
    notReadable: 'Có đơn thư gốc, nhưng bạn không xem được đơn này.',
    missing: 'Đơn thư gốc đã bị xoá.',
    failed: 'Chưa tải được đơn thư gốc.',
  },
  convert: {
    carried: 'Người gửi, địa chỉ, số điện thoại, tội danh, ngày tháng, nội dung và tệp của đơn được chuyển sang theo.',
    beforeYouDo:
      'Chuyển xong, đơn chuyển sang trạng thái đã chuyển. Nếu chuyển nhầm, chính bạn mở lại đơn này và bấm "Hoàn tác chuyển đổi" được trong thời hạn cho phép (mặc định 72 giờ), khi hồ sơ mới còn ở trạng thái Tiếp nhận và chưa có dữ liệu thêm. Sau đó phải nhờ quản trị viên.',
  },
  undo: {
    action: 'Hoàn tác chuyển đổi',
    kind: { INCIDENT: 'Vụ việc', CASE: 'Vụ án' },
    loading: 'Đang kiểm tra hồ sơ đã chuyển...',
    failed: 'Chưa kiểm tra được hồ sơ đã chuyển.',
    retry: 'Thử lại',
    target: (kind: string, name: string) => `${kind}: ${name}`,
    willDelete: (kind: string) => `${kind} này bị xoá khỏi danh sách, cùng những gì đã sửa trên đó. Quản trị viên khôi phục được.`,
    alreadyDeleted: (kind: string) => `${kind} này đã bị xoá trước đó. Hoàn tác chỉ gỡ liên kết để đơn chuyển lại được.`,
    petitionBack: (files: number) =>
      `Đơn trở lại trạng thái trước khi chuyển và chuyển lại được.${files > 0 ? ` ${files.toLocaleString('vi-VN')} tệp của đơn vẫn nằm ở đơn.` : ''}`,
    blocked: 'Chưa hoàn tác được:',
    reason: 'Lý do hoàn tác',
    reasonRequired: 'Nhập lý do hoàn tác.',
    cancel: 'Đóng',
    confirm: 'Hoàn tác',
    busy: 'Đang hoàn tác...',
    error: 'Chưa hoàn tác được. Hãy thử lại.',
    saveFirst: 'Đơn đang có nội dung chưa lưu. Bấm Cập nhật để lưu rồi mới hoàn tác chuyển đổi.',
    done: (code: string) => `Đã hoàn tác chuyển đổi của đơn ${code}.`,
  },
};
