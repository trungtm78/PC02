/** The card of the first screen that lists the legal actions waiting for the person's opinion (QR-16). */
export const pendingReviews = {
  title: (total: number) => `${total} quyết định đang chờ phê duyệt của bạn`,
  someAction: 'Quyết định nghiệp vụ',
  more: (rest: number) => `và ${rest} quyết định khác trong "Tiếp nhận và công việc vụ án"`,
  failed: 'Chưa tải được danh sách quyết định đang chờ phê duyệt.',
  retry: 'Thử lại',
};
