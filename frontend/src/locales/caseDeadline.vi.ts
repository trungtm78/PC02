/**
 * The words of the facts a new investigation deadline is calculated from, and of the refusals that name them
 * (`DEADLINE_INPUTS_NOT_READY`, `DEADLINE_DURATION_NOT_CONFIGURED`). The form of the legal action labels its cells
 * with the same words, so what a refusal names is what the person reads on the screen.
 */
const panel = 'Căn cứ thời hạn thực tế';

export const caseDeadline = {
  panel,
  /** By `input` of a refusal; the dated ones also key the cells of the form. */
  inputs: {
    restoration: 'Ngày phục hồi thực tế',
    dossierReceipt: 'Ngày nhận hồ sơ',
    requestReceipt: 'Ngày nhận yêu cầu',
    gravity: 'Mức độ nghiêm trọng',
    authority: 'Cơ quan yêu cầu',
  },
  gravities: {
    IT_NGHIEM_TRONG: 'Ít nghiêm trọng',
    NGHIEM_TRONG: 'Nghiêm trọng',
    RAT_NGHIEM_TRONG: 'Rất nghiêm trọng',
    DAC_BIET_NGHIEM_TRONG: 'Đặc biệt nghiêm trọng',
  },
  qualityOf: (title: string) => `Chất lượng ${title.toLowerCase()}`,
  dated: (title: string) => `${title} (kèm chất lượng ngày, không sau hôm nay)`,
  missingOnForm: (cells: string[]) =>
    `Chưa tính được thời hạn mới. Hãy điền ở khối "${panel}": ${cells.join(', ')}; rồi lưu dự thảo và trình lại.`,
  missingOnCase: (cells: string[]) =>
    `Chưa tính được thời hạn mới vì hồ sơ Vụ án còn thiếu: ${cells.join(', ')}. Hãy bổ sung ở hồ sơ rồi trình lại.`,
  durationNotConfigured: (gravity: string) =>
    `Phiên bản quy tắc đã công bố không có thời hạn cho mức độ "${gravity}". Hãy kiểm tra ô "${caseDeadline.inputs.gravity}" ở khối "${panel}"; nếu đã đúng, đề nghị người quản trị quy tắc bổ sung thời hạn cho mức độ này.`,
} as const;
