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
} as const;
