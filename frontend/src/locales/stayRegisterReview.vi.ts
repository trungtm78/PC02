/**
 * Vietnamese texts of the reviews of the "Sổ Tạm đình chỉ" ("Ghi nhận rà soát" of one entry or of several rows, the list of
 * reviews of an entry, "Đính chính"). The server answers with CODES; the sentences of the codes are in
 * `stayRegister.vi.ts` (`errors`), the words of the periods in `stayRegister.vi.ts` (`list.filters.reviewPeriods`).
 * A separate file because the list, the form and the case dialogs are written at the same time in `stayRegister.vi.ts`.
 */
export const stayRegisterReview = {
  dialog: {
    title: 'Ghi nhận rà soát',
    titleMany: (count: number) => `Ghi nhận rà soát ${count.toLocaleString('vi-VN')} bản ghi`,
    manyRule:
      'Cùng một lần rà soát được ghi cho từng bản ghi đã chọn. Bản ghi nào không ghi được sẽ được liệt kê kèm lý do; các bản ghi còn lại vẫn được ghi.',
    fields: {
      reviewedOn: 'Ngày rà soát',
      period: 'Kỳ',
      conclusion: 'Kết luận',
      content: 'Nội dung',
    },
    pickConclusion: 'Chọn kết luận…',
    required: 'Bắt buộc nhập.',
    confirm: 'Ghi nhận',
    cancel: 'Huỷ',
    saving: 'Đang ghi nhận…',
    close: 'Đóng',
    reload: 'Tải lại bản ghi',
    done: 'Đã ghi nhận rà soát 1 bản ghi',
    doneMany: (count: number) => `Đã ghi nhận rà soát ${count.toLocaleString('vi-VN')} bản ghi`,
    nothingDone: 'Không ghi nhận được bản ghi nào.',
    stopped: (remaining: number) =>
      `Việc ghi nhận bị dừng giữa chừng: ${remaining.toLocaleString('vi-VN')} bản ghi chưa được gửi. Các bản ghi đã ghi nhận vẫn được giữ; hãy chọn lại các bản ghi còn lại và ghi nhận lần nữa.`,
    refusedTitle: (count: number) => `${count.toLocaleString('vi-VN')} bản ghi chưa ghi nhận được:`,
    reviewedTitle: (count: number) => `${count.toLocaleString('vi-VN')} bản ghi đã ghi nhận:`,
    willWrite: (written: number, not: number) =>
      `${written.toLocaleString('vi-VN')} bản ghi sẽ được ghi, ${not.toLocaleString('vi-VN')} bản ghi không ghi được:`,
    written: 'sẽ được ghi',
    notWritten: (reason: string) => `không ghi được: ${reason}`,
    ended: (status: string) => `bản ghi đã kết thúc (trạng thái "${status}")`,
  },
  list: {
    title: 'Các lần rà soát',
    empty: 'Chưa có lần rà soát nào.',
    last: 'Rà soát gần nhất',
    never: 'Chưa rà soát',
    overdue: 'Quá kỳ rà soát',
    onTime: 'Chưa quá kỳ',
    loadFailed: 'Không tải được các lần rà soát.',
    retry: 'Tải lại',
    columns: {
      reviewedOn: 'Ngày rà soát',
      period: 'Kỳ',
      conclusion: 'Kết luận',
      content: 'Nội dung',
      by: 'Người ghi',
      actions: 'Thao tác',
    },
    correction: 'Đính chính',
    corrected: 'đã đính chính',
    correctionOf: 'Đính chính cho lần rà soát trước',
    correctAction: 'Đính chính',
    correctDialog: {
      title: 'Đính chính lần rà soát',
      intro:
        'Lần rà soát này sẽ được gạch bỏ và không còn được tính. Dòng rà soát không sửa hay xoá được: ghi vào đây điều đúng.',
      content: 'Nội dung đúng',
      confirm: 'Đính chính',
      cancel: 'Huỷ',
      saving: 'Đang đính chính…',
      required: 'Bắt buộc nhập.',
    },
    record: 'Ghi nhận rà soát',
  },
};
