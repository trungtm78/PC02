/**
 * Vietnamese texts of what goes in and out of the "Sổ Tạm đình chỉ" and "Sổ Đình chỉ" registers in bulk: the Excel
 * exports, the bar of the rows ticked on the list, the Excel import and the history of imports. The server answers with
 * CODES; the sentences of the codes are in `stayRegister.vi.ts` (`importErrors`). A separate file because the list, the
 * form and the case dialogs are written at the same time in `stayRegister.vi.ts`.
 */
export const stayRegisterIo = {
  export: {
    list: 'Xuất Excel (đang xem)',
    full: 'Xuất Excel (mọi trường)',
    fullHint: 'Tệp gồm mọi trường của bản ghi, các bị can và các lần rà soát, trong phạm vi bạn được xem.',
    matched: (count: number) => `${count.toLocaleString('vi-VN')} dòng khớp bộ lọc`,
    fileName: {
      list: 'so-tam-dinh-chi-danh-sach.xlsx',
      full: 'so-tam-dinh-chi-day-du.xlsx',
    },
  },
  bulk: {
    selected: (count: number) => `Đã chọn ${count.toLocaleString("vi-VN")} bản ghi`,
    clear: "Bỏ chọn",
    rowsLabel: "bản ghi",
    rowLabel: (code: string) => `bản ghi ${code}`,
    barLabel: "Thao tác trên các bản ghi đã chọn",
    export: "Xuất Excel các dòng đã chọn",
    exporting: "Đang xuất…",
    exportFailed: "Không xuất được tệp Excel. Vui lòng thử lại.",
    exportFileName: "so-tam-dinh-chi-dong-da-chon.xlsx",
    delete: "Xoá các dòng đã chọn",
    deleteDialog: {
      title: (count: number) => `Xoá ${count.toLocaleString("vi-VN")} bản ghi`,
      message: (count: number) =>
        `Xoá ${count.toLocaleString("vi-VN")} bản ghi đã chọn cùng các bị can và lần rà soát của chúng? Việc này không hoàn tác được.`,
      rule:
        "Chỉ xoá được bản ghi đang hiệu lực, nhập tay hoặc từ Excel và chưa gắn với hồ sơ. Bản ghi không xoá được sẽ được liệt kê kèm lý do; các bản ghi còn lại vẫn được xoá.",
      cancel: "Không xoá",
      confirm: "Xoá",
      working: "Đang xoá…",
      close: "Đóng",
    },
    result: {
      deleted: (count: number) => `Đã xoá ${count.toLocaleString("vi-VN")} bản ghi.`,
      nothingDeleted: "Không xoá được bản ghi nào.",
      refusedTitle: (count: number) => `${count.toLocaleString("vi-VN")} bản ghi không xoá được:`,
    },
  },
} as const;
