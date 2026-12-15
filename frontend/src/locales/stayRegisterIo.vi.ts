/**
 * Vietnamese texts of what goes in and out of the "Sổ Tạm đình chỉ" and "Sổ Đình chỉ" registers in bulk: the Excel
 * exports, the bar of the rows ticked on the list, the Excel import and the history of imports. The server answers with
 * CODES; the sentences of the codes are in `stayRegister.vi.ts` (`importErrors`). A separate file because the list, the
 * form and the case dialogs are written at the same time in `stayRegister.vi.ts`.
 */
export const stayRegisterIo = {
  export: {
    done: "Đã tải tệp Excel về máy.",
    list: 'Xuất Excel (đang xem)',
    full: 'Xuất Excel (mọi trường)',
    layout: 'Xuất theo mẫu sổ',
    layoutHint:
      'Tệp theo đúng mẫu nhập của sổ (mỗi bị can một dòng), điền thêm hoặc sửa rồi nhập lại được. Tối đa 5.000 dòng.',
    fullHint: 'Tệp gồm mọi trường của bản ghi, các bị can và các lần rà soát, trong phạm vi bạn được xem.',
    matched: (count: number) => `${count.toLocaleString('vi-VN')} dòng khớp bộ lọc`,
    fileName: {
      list: 'so-tam-dinh-chi-danh-sach.xlsx',
      full: 'so-tam-dinh-chi-day-du.xlsx',
      layout: 'so-tam-dinh-chi-theo-mau-so.xlsx',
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
    exportTooMany: (max: number) => `Xuất Excel các dòng đã chọn làm được với tối đa ${max.toLocaleString("vi-VN")} dòng.`,
    /** Under the bar, once the whole page is ticked and more rows match the filters (J-03). */
    selectAll: {
      onPage: (shown: number, total: number) =>
        `Đã chọn ${shown.toLocaleString("vi-VN")} bản ghi của trang này, trong ${total.toLocaleString("vi-VN")} bản ghi khớp bộ lọc.`,
      all: (total: number) => `Chọn cả ${total.toLocaleString("vi-VN")} bản ghi khớp bộ lọc`,
      reading: "Đang đọc các bản ghi…",
      chosen: (total: number) => `Đã chọn cả ${total.toLocaleString("vi-VN")} bản ghi khớp bộ lọc.`,
      tooMany: (total: number, max: number) =>
        `Có ${total.toLocaleString("vi-VN")} bản ghi khớp bộ lọc, nhiều hơn ${max.toLocaleString("vi-VN")} bản ghi mà một lần chọn lấy được. Thu hẹp bộ lọc rồi chọn tiếp.`,
      failed: "Không đọc được các bản ghi khớp bộ lọc. Vẫn đang chọn các dòng của trang này.",
    },
    delete: "Xoá các dòng đã chọn",
    deleteDialog: {
      title: (count: number) => `Xoá ${count.toLocaleString("vi-VN")} bản ghi`,
      message: (count: number) =>
        count === 0
          ? "Trong các dòng đã chọn không có bản ghi nào xoá được."
          : `Xoá ${count.toLocaleString("vi-VN")} bản ghi cùng các bị can và lần rà soát của chúng? Việc này không hoàn tác được.`,
      confirmCount: (count: number) => `Xoá ${count.toLocaleString("vi-VN")} bản ghi`,
      rule:
        "Chỉ xoá được bản ghi đang hiệu lực, nhập tay hoặc từ Excel và chưa gắn với hồ sơ. Các dòng không xoá được giữ nguyên.",
      cancel: "Không xoá",
      confirm: "Xoá",
      working: "Đang xoá…",
      close: "Đóng",
    },
    /** The line of each ticked row in the box of a command, before anything is sent. */
    eligibility: {
      deletable: "xoá được",
      archivable: "lưu trữ được",
      notDeletable: (reason: string) => `không xoá được: ${reason}`,
      notArchivable: (reason: string) => `không lưu trữ được: ${reason}`,
      notInForce: (status: string) => `trạng thái "${status}", chỉ xoá được bản ghi đang hiệu lực`,
      everLinked: "đã gắn hồ sơ gốc",
      notHandEntered: "chỉ xoá được bản ghi nhập tay hoặc nhập từ Excel",
      outOfReachDelete: "ngoài phạm vi bạn được xoá",
      stillInForce: "đang hiệu lực, chỉ lưu trữ được bản ghi đã kết thúc",
      alreadyArchived: "đã được lưu trữ",
      outOfReachArchive: "ngoài phạm vi bạn được sửa",
    },
    result: {
      deleted: (count: number) => `Đã xoá ${count.toLocaleString("vi-VN")} bản ghi.`,
      nothingDeleted: "Không xoá được bản ghi nào.",
      refusedTitle: (count: number) => `${count.toLocaleString("vi-VN")} bản ghi không xoá được:`,
    },
  },
  import: {
    open: 'Nhập từ Excel',
    title: 'Nhập từ Excel',
    close: 'Đóng',
    cancel: 'Huỷ',
    back: 'Chọn lại tệp',
    chooseAgain: 'Chọn lại tệp để nhập',
    lostPreview: (file: string) => `Trang đã được tải lại nên bản xem trước của tệp "${file}" không còn. Chưa có gì được ghi từ bản xem trước này: chọn lại tệp để nhập.`,
    stepFile: 'Bước 1: chọn tệp',
    stepPreview: 'Bước 2: xem trước, chưa có gì được ghi',
    fileHint:
      'Dùng tệp mẫu: mỗi sổ một sheet. Tệp .xlsx, tối đa 5 MB và 5.000 dòng. Tải lại trang khi đang xem trước thì phải chọn lại tệp.',
    template: 'Tải tệp mẫu',
    templating: 'Đang tải…',
    templateFailed: 'Không tải được tệp mẫu. Vui lòng thử lại.',
    chooseFile: 'Chọn tệp Excel',
    sheetLabel: 'Sheet cần nhập',
    sheetAuto: 'Tự chọn (sheet đầu tiên có dữ liệu)',
    sheetPick: 'Chọn sheet…',
    sheetNotPermitted: 'không có quyền nhập',
    preview: 'Xem trước',
    previewing: 'Đang đọc tệp…',
    summary: (rows: number, blocked: number, warnings: number, duplicates: number) =>
      `Đọc được ${rows.toLocaleString('vi-VN')} dòng: ${blocked.toLocaleString('vi-VN')} dòng có lỗi chặn, ${warnings.toLocaleString('vi-VN')} cảnh báo, ${duplicates.toLocaleString('vi-VN')} dòng trùng bản ghi đã có.`,
    legend: 'Đỏ: lỗi chặn. Vàng: cảnh báo, vẫn nhập được. Cam: trùng bản ghi đã có, cần chọn cách xử lý.',
    columns: {
      row: 'Dòng',
      decision: 'Quyết định',
      content: 'Nội dung',
      status: 'Kết quả đọc',
      choice: 'Cách xử lý',
    },
    rowOk: 'Hợp lệ',
    allCells: 'Xem mọi ô đã đọc',
    hideCells: 'Ẩn các ô đã đọc',
    cellOf: (cell: string) => `Ô ${cell}`,
    otherRow: (row: number) => `Liên quan dòng ${row}`,
    joinsRow: (row: number) => `Cùng vụ với dòng ${row}: gộp thành một bản ghi nhiều bị can.`,
    accusedOf: (name: string) => `Bị can: ${name}`,
    duplicate: {
      ACTIVE: (code: string, number: string, date: string) =>
        `Trùng bản ghi ${code} đang hiệu lực (số ${number}, ngày ${date}).`,
      ENDED: (code: string, number: string, date: string, status: string) =>
        `Trùng bản ghi ${code} đã kết thúc, trạng thái "${status}" (số ${number}, ngày ${date}).`,
      OUT_OF_REACH: 'Dòng này trùng với một bản ghi anh/chị không xem được. Chỉ được bỏ qua.',
    },
    createAnother: 'Tạo bản ghi mới (lần khác)',
    limitationOf: (day: string) => `Hết thời hiệu: ${day}`,
    limitationBoth: (inFile: string, computed: string) => `Tệp ghi ${inFile}, hệ thống tính ${computed}.`,
    ranOutOn: (day: string) => `Ngày hết: ${day}.`,
    accounts: (names: string) => `Các tài khoản trùng tên: ${names}.`,
    readAs: (day: string) => `Đã hiểu là ${day}.`,
    choices: {
      SKIP: 'Bỏ qua',
      UPDATE: 'Cập nhật bản ghi đã có',
      CREATE: 'Tạo bản ghi mới',
    },
    choiceGroup: (row: number) => `Cách xử lý dòng ${row}`,
    applyAll: 'Áp cho mọi dòng trùng',
    applyAllChoice: {
      SKIP: 'Bỏ qua tất cả',
      UPDATE: 'Cập nhật tất cả',
      CREATE: 'Tạo mới tất cả',
    },
    confirm: (count: number) => `Xác nhận nhập ${count.toLocaleString('vi-VN')} dòng`,
    confirming: 'Đang nhập…',
    whyDisabled: {
      blocked: (count: number) =>
        `Còn ${count.toLocaleString('vi-VN')} dòng có lỗi chặn nên chưa nhập được. Sửa tệp rồi chọn lại tệp, hoặc tải tệp lỗi để xem từng dòng.`,
      unchosen: (count: number) =>
        `Còn ${count.toLocaleString('vi-VN')} dòng trùng chưa chọn cách xử lý.`,
    },
    discardConfirm: 'Bỏ bản xem trước và tệp đã chọn? Chưa có gì được ghi.',
    blockedHint: (count: number) =>
      `Chưa xác nhận được: ${count.toLocaleString('vi-VN')} dòng có lỗi chặn. Tải tệp lỗi, sửa các ô được nêu rồi chọn lại tệp.`,
    /** What "Cập nhật bản ghi đã có" will change on the entry the register holds (BR-15). */
    update: {
      title: 'Cập nhật sẽ đổi:',
      nothing: 'Không ô nào thay đổi.',
      blank: '(trống)',
      ranOut: '(đã hết thời hiệu)',
      hidden: 'bạn không được xem ô này nên không cập nhật được; chọn Bỏ qua.',
      accused: (names: string) => `Thêm bị can: ${names}`,
      summary: (count: number, limitationRows: string) =>
        `Cập nhật sẽ đổi ô của ${count.toLocaleString('vi-VN')} bản ghi${limitationRows ? `; đổi ngày hết thời hiệu ở dòng ${limitationRows}` : ''}. Xem "cũ → mới" tại từng dòng.`,
    },
    errorFile: 'Tải tệp lỗi',
    errorFileWorking: 'Đang tạo tệp lỗi…',
    errorFileFailed: 'Không tạo được tệp lỗi. Vui lòng thử lại.',
    errorFileName: 'loi-nhap-so.xlsx',
    fileTooLarge: 'Tệp lớn hơn 5 MB. Tách tệp thành nhiều tệp nhỏ hơn rồi nhập lần lượt.',
    fileNotXlsx: 'Tệp phải là bảng tính Excel .xlsx.',
    /** One header cell that is not the template's, and how many more there are (SDC-06-15). */
    headerCell: (address: string, expected: string, found: string) =>
      `Ô ${address}: tiêu đề đúng là “${expected}”, tệp đang ${found ? `ghi “${found}”` : 'để trống'}.`,
    headerMore: (count: number) => `và còn ${count} ô khác`,
    failed: 'Không nhập được. Chưa có bản ghi nào được ghi. Vui lòng thử lại.',
    done: (added: number, updated: number, skipped: number) =>
      `Đã thêm ${added.toLocaleString('vi-VN')}, cập nhật ${updated.toLocaleString('vi-VN')}, bỏ qua ${skipped.toLocaleString('vi-VN')}.`,
    showBatch: 'Xem các bản ghi vừa nhập',
  },
  history: {
    open: 'Lịch sử nhập',
    title: 'Lịch sử nhập',
    close: 'Đóng',
    loading: 'Đang tải…',
    loadFailed: 'Không tải được lịch sử nhập. Vui lòng thử lại.',
    retry: 'Thử lại',
    empty: 'Chưa có lượt nhập nào',
    columns: {
      at: 'Lúc',
      by: 'Người nhập',
      file: 'Tệp',
      added: 'Thêm',
      updated: 'Cập nhật',
      skipped: 'Bỏ qua',
    },
    legacy: 'Dữ liệu cũ',
    legacyFile: 'Nạp dữ liệu cũ',
    unknownPerson: 'Không rõ',
    undone: 'Đã hoàn tác',
    openBatch: (file: string) => `Xem các bản ghi của lượt nhập ${file}`,
  },
} as const;
