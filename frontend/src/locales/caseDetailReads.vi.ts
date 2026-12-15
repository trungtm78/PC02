/**
 * Vietnamese texts for what the case screens could NOT read: a refusal and a failed load are said as such, never as an
 * empty list.
 */
export const caseDetailReads = {
  /** A count that is not known to this reader: never shown as zero. */
  unknownCount: '—',
  retry: 'Tải lại',
  born: (date: string) => `Ngày sinh: ${date}`,
  accused: {
    accusedHeading: 'Bị can',
    victimHeading: 'Bị hại',
    refused: 'Bạn không có quyền xem chi tiết bị can, bị hại.',
    refusedNames: 'Dưới đây chỉ là họ tên và ngày sinh ghi trong hồ sơ vụ án.',
    failed: 'Không tải được danh sách bị can. Vụ án vẫn có thể đang có bị can.',
    victimsFailed: 'Không tải được danh sách bị hại.',
  },
  lawyers: {
    refused: 'Bạn không có quyền xem luật sư của vụ án này.',
    failed: 'Không tải được danh sách luật sư.',
  },
  /** Asked before a copy when the identity details of the people of the source case are withheld from the reader. */
  cloneWithoutDetails: (count: number) =>
    `Bạn không có quyền xem số CCCD, địa chỉ, điện thoại của đối tượng. Bản sao chỉ chép họ tên, loại và ngày sinh của ${count} đối tượng. Tiếp tục sao chép?`,
} as const;
