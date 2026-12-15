/** Strings of the incident screens around a change of status: the incident form and "Chuyển trạng thái". */
export const incidentStatus = {
  /** The incident form: "Tạm đình chỉ" pressed while the form holds unsaved changes. */
  unsaved: {
    saveFirst:
      'Form đang có thay đổi chưa lưu. Hộp thoại tạm đình chỉ lấy thông tin Vụ việc đã lưu, không lấy chữ đang gõ: hãy lưu trước.',
    saveThenSuspend: 'Lưu rồi tạm đình chỉ',
    saveFirstOnView:
      'Còn thay đổi chưa lưu từ màn sửa, màn xem không lưu được. Mở lại màn sửa để lưu trước khi tạm đình chỉ.',
    openToSave: 'Mở màn sửa',
  },
  /** The incident form read the record again (suspension, hand-over) while cells still held typed changes. */
  reread: {
    running: 'Đang đọc lại Vụ việc. Đọc xong mới lưu được.',
    failed: 'Chưa đọc lại được Vụ việc nên chưa lưu được. Chữ đang gõ vẫn còn trên màn hình.',
    retry: 'Thử lại',
    changedByOther:
      'Vụ việc vừa được đọc lại: có ô bạn đang sửa cũng được người khác vừa sửa. Màn hình giữ chữ đang gõ, bấm Cập nhật sẽ ghi đè bản mới.',
    viewOnly: 'Vụ việc vừa được đọc lại và giờ chỉ xem được. Chữ đang gõ còn trên màn hình nhưng chưa được lưu.',
  },
  /** The dialog "Chuyển trạng thái Vụ việc". */
  transition: {
    fields: {
      target: 'Chuyển sang trạng thái',
      transferUnit: 'Đơn vị nhận',
      decisionNumber: 'Số quyết định',
      decisionDate: 'Ngày quyết định',
      reasonNotProsecuted: 'Lý do không khởi tố',
    },
    missing: (names: string[]) => `Còn thiếu: ${names.join(', ')}.`,
    /** The two expiry statuses record the expiry in the register with the decision (L6.3, BR-12): said before it is asked. */
    expiry: {
      notice:
        'Đây là ghi nhận hết thời hiệu: bản ghi đang hiệu lực trong Sổ tạm đình chỉ được kết thúc với kết quả bạn chọn cùng quyết định bạn nhập, và Vụ việc đổi trạng thái trong cùng một lần. Chỉ ghi nhận được khi thời hiệu đã qua; nếu hệ thống chưa tính được thời hiệu thì ghi lý do vào ô bên dưới. Cần số và ngày quyết định.',
      basis: 'Căn cứ / lý do (bắt buộc khi hệ thống chưa tính được thời hiệu)',
    },
    /** The older way to restore a suspended incident (BR-31): where the incident really goes. */
    restores:
      'Đây là phục hồi: Vụ việc trở về trạng thái trước khi tạm đình chỉ (không dừng ở “Phục hồi nguồn tin”) và bản ghi đang hiệu lực trong Sổ tạm đình chỉ được đóng. Trạng thái trước là Quá hạn hoặc không rõ thì về Đã phân công khi có điều tra viên, chưa có thì về Đang xác minh.',
  },
};
