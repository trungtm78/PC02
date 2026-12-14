/** Strings of the incident screens around a change of status: the incident form and "Chuyển trạng thái". */
export const incidentStatus = {
  /** The incident form: "Tạm đình chỉ" pressed while the form holds unsaved changes. */
  unsaved: {
    saveFirst:
      'Form đang có thay đổi chưa lưu. Tạm đình chỉ xong form đọc lại Vụ việc từ hệ thống nên chữ chưa lưu sẽ mất: hãy lưu trước.',
    saveThenSuspend: 'Lưu rồi tạm đình chỉ',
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
    /** The older way to restore a suspended incident (BR-31): where the incident really goes. */
    restores:
      'Đây là phục hồi: Vụ việc trở về trạng thái trước khi tạm đình chỉ (không dừng ở “Phục hồi nguồn tin”) và bản ghi đang hiệu lực trong Sổ tạm đình chỉ được đóng. Trạng thái trước là Quá hạn hoặc không rõ thì về Đã phân công khi có điều tra viên, chưa có thì về Đang xác minh.',
  },
};
