/**
 * Vietnamese texts of the cells of the case and incident forms that the registers of stays write (AC-R06, BR-21): they
 * stay on screen, read-only, with a link to the entry that holds them. A separate file because the list, the form and
 * the case dialogs are written at the same time in `stayRegister.vi.ts`.
 */
export const stayRegisterOwned = {
  /** Under the value of a cell the register writes. */
  cellHint: 'Do sổ ghi, chỉ xem ở đây',
  /** What a read-only cell without a value shows. */
  empty: '—',
  notice: {
    text: 'Các ô số và ngày quyết định, lý do, căn cứ, thời hiệu và phục hồi ở tab này do sổ ghi, nên ở đây chỉ xem.',
    howToChange: 'Muốn đổi, mở bản ghi của hồ sơ trong sổ.',
    /** For a person who may open no register that holds this kind of record. */
    noAccess: {
      INCIDENT:
        'Tài khoản của bạn chưa mở được Sổ Tạm đình chỉ. Muốn đổi, nhờ cán bộ mở được sổ này sửa giúp, hoặc đề nghị quản trị viên cấp quyền xem sổ.',
      CASE:
        'Tài khoản của bạn chưa mở được Sổ Tạm đình chỉ và Sổ Đình chỉ. Muốn đổi, nhờ cán bộ mở được sổ sửa giúp, hoặc đề nghị quản trị viên cấp quyền xem sổ.',
    },
    openEntry: (code: string) => `Mở bản ghi ${code} trong sổ`,
    noEntry: 'Hồ sơ này chưa có bản ghi trong sổ.',
    loadFailed: 'Không đọc được bản ghi của hồ sơ trong sổ. Tải lại trang để thử lại.',
  },
} as const;
