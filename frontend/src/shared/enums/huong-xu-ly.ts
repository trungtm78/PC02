import { petitionForm } from '@/locales/petitionForm.vi';
import { HuongXuLyDon, PetitionStatus } from './generated';
import { PETITION_STATUS_LABEL } from './status-labels';

/**
 * Ba hướng xử lý đơn thư — nhãn và mô tả cho form.
 *
 * Nhãn ở đây phải khớp chữ anh dùng khi giao việc; đừng đổi cho "gọn". "Trả đơn/Lưu đơn" là MỘT
 * lựa chọn theo quyết định nghiệp vụ 09/09/2026, dù hệ thống có hai trạng thái riêng.
 */
export const HUONG_XU_LY_LABEL: Record<HuongXuLyDon, string> = {
  [HuongXuLyDon.GIAO_DON]: 'Giao đơn',
  [HuongXuLyDon.CHUYEN_DON]: 'Chuyển đơn',
  [HuongXuLyDon.TRA_LUU_DON]: 'Trả đơn/Lưu đơn',
};

export const HUONG_XU_LY_OPTIONS = (
  Object.keys(HUONG_XU_LY_LABEL) as HuongXuLyDon[]
).map((value) => ({ value, label: HUONG_XU_LY_LABEL[value] }));

/**
 * Hướng nào chọn TỔ NỘI BỘ (khác với chọn đơn vị ngoài trong danh mục).
 *
 * Chưa chọn hướng thì coi là nội bộ — giữ đúng hành vi cũ của ô tích "Thuộc thẩm quyền" vốn mặc
 * định bật, để hồ sơ đang mở dở không nhảy sang nguồn khác.
 */
export function laHuongNoiBo(huong: HuongXuLyDon | '' | undefined): boolean {
  return huong !== HuongXuLyDon.CHUYEN_DON;
}

export function moTaHuong(huong: HuongXuLyDon | '' | undefined): string {
  switch (huong) {
    case HuongXuLyDon.GIAO_DON:
      return 'Giao Tổ/Nhóm nội bộ tiếp nhận, kiểm tra, xác minh.';
    case HuongXuLyDon.CHUYEN_DON:
      return 'Chuyển đơn vị ngoài giải quyết theo thẩm quyền.';
    case HuongXuLyDon.TRA_LUU_DON:
      return 'Trả đơn cho người gửi hoặc lưu đơn.';
    default:
      return 'Chưa chọn hướng: bản in ghép câu "Đề xuất" theo mẫu Giao đơn như trước đây.';
  }
}

/** The status the server gives a petition whose direction CHANGES (`trangThaiTheoHuong`, backend huong-xu-ly.rule.ts). */
const STATUS_OF_DIRECTION: Record<HuongXuLyDon, PetitionStatus> = {
  [HuongXuLyDon.GIAO_DON]: PetitionStatus.DANG_XU_LY,
  [HuongXuLyDon.CHUYEN_DON]: PetitionStatus.DA_CHUYEN_DON_VI,
  [HuongXuLyDon.TRA_LUU_DON]: PetitionStatus.DA_TRA_DON,
};

/**
 * What the status will be once saved (BH-34). `stored`: the direction the saved petition carries, `null` for a petition
 * not saved yet: creating one always leaves it "Mới tiếp nhận", and an edit moves the status only when the direction
 * is another than the stored one.
 */
export function statusAfterSaving(huong: HuongXuLyDon | '' | undefined, stored: HuongXuLyDon | '' | null): string {
  if (stored === null) return petitionForm.direction.newStays;
  if (!huong || huong === stored) return petitionForm.direction.unchanged;
  return petitionForm.direction.willBecome(PETITION_STATUS_LABEL[STATUS_OF_DIRECTION[huong]]);
}
