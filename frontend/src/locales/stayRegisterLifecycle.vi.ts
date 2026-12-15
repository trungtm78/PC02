/**
 * Vietnamese texts of the operations that end or take back a state of an entry of the registers: "Lưu trữ" and
 * "Khôi phục lưu trữ", "Huỷ phục hồi", "Huỷ ghi nhận hết thời hiệu", "Bỏ gộp", "Đóng do đối soát" and "Xoá kèm dữ liệu"
 * (BR-16, BR-19, BR-35, AC-68, AC-69, AC-72, AC-102, AC-119). The server answers with CODES; the sentences of the codes
 * are in `stayRegister.vi.ts` (`errors`). A separate file because the list, the form and the case dialogs are written
 * at the same time in `stayRegister.vi.ts`.
 */
export const stayRegisterLifecycle = {
  actions: {
    archive: 'Lưu trữ',
    unarchive: 'Khôi phục lưu trữ',
    undoRestore: 'Huỷ phục hồi',
    undoExpiry: 'Huỷ ghi nhận hết thời hiệu',
    unmerge: 'Bỏ gộp',
    reconcile: 'Đóng do đối soát',
    purge: 'Xoá kèm dữ liệu',
  },
  dialog: {
    reasonLabel: 'Lý do',
    reasonPlaceholder: 'Nêu lý do thực hiện',
    reasonRequired: 'Bắt buộc nhập lý do.',
    cancel: 'Không thực hiện',
    close: 'Đóng',
    working: 'Đang thực hiện…',
    reload: 'Tải lại bản ghi',
    codeLine: (code: string) => `Bản ghi ${code}`,
    changedCells: (cells: string) => `Các ô đã đổi: ${cells}.`,
  },
  archive: {
    title: 'Lưu trữ bản ghi',
    explain:
      'Bản ghi đã kết thúc sẽ được ẩn khỏi các thẻ của sổ nhưng vẫn giữ nguyên dữ liệu và lịch sử. Có thể khôi phục lưu trữ bất cứ lúc nào.',
    confirm: 'Lưu trữ',
    done: (code: string) => `Đã lưu trữ bản ghi ${code}.`,
  },
  unarchive: {
    title: 'Khôi phục lưu trữ',
    explain: 'Bản ghi sẽ hiện lại ở thẻ của trạng thái hiện tại của nó.',
    confirm: 'Khôi phục lưu trữ',
    done: (code: string) => `Đã khôi phục lưu trữ bản ghi ${code}.`,
  },
  undoRestore: {
    title: 'Huỷ phục hồi',
    explain:
      'Bản ghi trở lại đang hiệu lực. Hồ sơ gốc quay về trạng thái Tạm đình chỉ như trước khi phục hồi: quyết định phục hồi, ngày giải quyết và các dòng lịch sử phục hồi của hồ sơ gốc được gỡ đi. Chỉ làm được trong thời hạn cho phép kể từ ngày phục hồi và khi hồ sơ gốc chưa bị ai thay đổi tiếp.',
    confirm: 'Huỷ phục hồi',
    done: (code: string) => `Đã huỷ phục hồi bản ghi ${code}: bản ghi đang hiệu lực trở lại.`,
  },
  undoExpiry: {
    title: 'Huỷ ghi nhận hết thời hiệu',
    explain:
      'Bản ghi trở lại đang hiệu lực và hồ sơ gốc quay về trạng thái trước khi ghi nhận hết thời hiệu. Nếu việc ghi nhận đã chuyển vụ án sang Sổ Đình chỉ, bản ghi mới ở sổ đó cũng được gỡ, trừ khi đã có người dùng đến nó. Chỉ làm được trong thời hạn cho phép kể từ ngày ghi nhận.',
    confirm: 'Huỷ ghi nhận',
    done: (code: string) => `Đã huỷ ghi nhận hết thời hiệu của bản ghi ${code}: bản ghi đang hiệu lực trở lại.`,
  },
  unmerge: {
    title: 'Bỏ gộp',
    explain:
      'Bản ghi đã gộp trở lại đang hiệu lực. Những ô của bản ghi đích đã được gộp từ bản này và những bị can đã sao chép sang được trả về như trước khi gộp. Chỉ làm được khi bản ghi đích chưa bị ai thay đổi sau lần gộp.',
    confirm: 'Bỏ gộp',
    done: (code: string) => `Đã bỏ gộp bản ghi ${code}.`,
  },
  reconcile: {
    title: 'Đóng do đối soát',
    explain:
      'Bản ghi không còn khớp với hồ sơ gốc (hồ sơ gốc đã bị xoá hoặc không còn ở trạng thái của sổ). Bản ghi được đóng lại, hồ sơ gốc không bị thay đổi. Chỉ quản trị viên làm được và phải nêu lý do; việc này được ghi vào lịch sử.',
    confirm: 'Đóng bản ghi',
    done: (code: string) => `Đã đóng bản ghi ${code} do đối soát.`,
  },
  purge: {
    title: 'Xoá kèm dữ liệu',
    loading: 'Đang đếm số liệu sẽ bị xoá…',
    explain: (code: string) =>
      `Bản ghi ${code} sẽ bị xoá hẳn cùng toàn bộ số liệu đi kèm. Việc này không hoàn tác được. Nếu chỉ muốn ẩn bản ghi đã kết thúc, hãy lưu trữ.`,
    linkedTitle: 'Bản ghi liên kết cũng bị xoá (số liệu bên dưới gồm cả bản ghi này):',
    linkedLine: (code: string, register: string) => `${code} (${register})`,
    countsTitle: 'Số liệu sẽ mất',
    counts: {
      accusedCount: 'bị can',
      reviewCount: 'lần rà soát',
      changeCount: 'dòng lịch sử',
      importRowCount: 'dòng nhập từ Excel',
      alertCount: 'cảnh báo',
    },
    typeLabel: (code: string) => `Gõ lại mã ${code} để xác nhận`,
    typePlaceholder: 'Mã bản ghi',
    mismatch: 'Mã gõ lại chưa khớp với mã của bản ghi.',
    confirm: 'Xoá kèm dữ liệu',
    done: (code: string) => `Đã xoá bản ghi ${code} cùng số liệu đi kèm.`,
  },
  bulk: {
    archive: 'Lưu trữ',
    archiveTitle: (count: number) => `Lưu trữ ${count.toLocaleString('vi-VN')} bản ghi`,
    confirmCount: (count: number) => `Lưu trữ ${count.toLocaleString('vi-VN')} bản ghi`,
    archiveExplain:
      'Các bản ghi đã chọn sẽ được ẩn khỏi các thẻ của sổ nhưng vẫn giữ nguyên dữ liệu. Chỉ lưu trữ được bản ghi đã kết thúc và chưa lưu trữ; các dòng khác giữ nguyên.',
    archiveDone: (count: number) => `Đã lưu trữ ${count.toLocaleString('vi-VN')} bản ghi.`,
    nothingDone: 'Không lưu trữ được bản ghi nào.',
    refusedTitle: (count: number) => `${count.toLocaleString('vi-VN')} bản ghi chưa lưu trữ được:`,
  },
  banner: {
    // The name of the flag (AC-103), said on the form and in the lists.
    flag: 'Lệch với hồ sơ gốc',
    recordDeleted: 'Hồ sơ gốc đã bị xoá. Bản ghi này không còn khớp với hồ sơ gốc.',
    diverges: 'Bản ghi không còn khớp với hồ sơ gốc (hồ sơ gốc không còn ở trạng thái của sổ).',
    reconcileHint: 'Quản trị viên có thể đóng bản ghi do đối soát.',
  },
};
