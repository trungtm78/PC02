/**
 * Vietnamese texts of the status choice on the case edit form (plan Task 44 follow-up): the moves into and out of
 * Tạm đình chỉ / Đình chỉ are recorded by a decision in the register, so the form never sends them and hands the
 * choice over to the dialog (case not taken over) or to the governed legal actions (case taken over). A separate file
 * because `stayRegister.vi.ts` is written by several tasks at the same time.
 */
export const stayCaseForm = {
  /** Always under the status select while editing: said before the choice is made. */
  hint: 'Chuyển vào hoặc ra khỏi Tạm đình chỉ, Đình chỉ phải có quyết định ghi vào sổ, nên không đổi ngay ở ô này: chọn các trạng thái đó sẽ chuyển sang bước nhập quyết định.',
  notice: {
    /** What was chosen and what the form keeps. */
    chosen: (from: string, to: string) =>
      `Bạn chọn chuyển Vụ án từ “${from}” sang “${to}”. Form này không gửi thay đổi trạng thái đó, trạng thái vẫn giữ là “${from}”.`,
    dialog:
      'Bấm “Mở hộp thoại” để nhập quyết định. Chữ đã gõ trên form được giữ nguyên, vẫn lưu bằng nút Cập nhật như thường.',
    openDialog: 'Mở hộp thoại',
    legal:
      'Vụ án này do quy trình pháp lý có quản trị xử lý: trạng thái chỉ đổi bằng thao tác pháp lý của Vụ án. Thao tác mở ở thẻ mới nên chữ đang gõ ở đây không mất.',
    openLegal: 'Mở thao tác pháp lý (thẻ mới)',
    unknown:
      'Chưa xác định được Vụ án này đổi trạng thái theo cách nào (chưa đọc được phạm vi quản trị). Mở trang chi tiết Vụ án ở thẻ mới để thử lại; chữ đang gõ ở đây không mất.',
    openDetail: 'Mở trang chi tiết (thẻ mới)',
    keepCurrent: 'Giữ trạng thái hiện tại',
  },
} as const;
