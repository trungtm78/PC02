/**
 * Vietnamese texts of the two cells an incident gives the stay register: the gravity class ("Phân loại tội phạm") and
 * the day the offence happened. The server answers a refused date with a CODE; the form turns the code into these words
 * next to the cell (AC-79, QR-09).
 */
export const incidentOffence = {
  classLabel: 'Phân loại tội phạm',
  classPlaceholder: 'Gõ để tìm mức phân loại',
  /** Under the box: why a class is asked at this stage (BR-08, BR-22). */
  classHint: 'Dùng để tính thời hiệu của sổ Tạm đình chỉ',
  dateLabel: 'Ngày tội phạm xảy ra',
  /** Client check before saving, and the server's reason under the code below: the offence date against "Ngày phát hiện". */
  dateAfterDetected: 'Ngày tội phạm xảy ra không được sau Ngày phát hiện',
  /** Server refusals of the offence date, by code (`stay-register.codes.ts`). */
  dateErrors: {
    STAY_OCCURRED_AFTER_RECEIPT:
      'Ngày tội phạm xảy ra không được sau ngày tiếp nhận nguồn tin',
    STAY_OCCURRED_IN_FUTURE:
      'Ngày tội phạm xảy ra không được sau hôm nay (chưa có ngày tiếp nhận để so)',
    STAY_OCCURRED_AFTER_DETECTED: 'Ngày tội phạm xảy ra không được sau Ngày phát hiện',
  } as Record<string, string>,
};
