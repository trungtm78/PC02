/**
 * Kiem du lieu form Vu viec truoc khi luu.
 *
 * Tra danh sach loi theo DUNG THU TU HIEN THI tren form (tren -> duoi) de dua con tro vao o
 * loi dau tien khi bam Luu, va de phim tat "loi tiep theo" nhay dung o ke.
 *
 * Tach khoi than trang de kiem duoc ma khong phai dung ca trang.
 */
import type { IncidentFormData } from './incident-form.types';
import { incidentOffence } from '@/locales/incidentOffence.vi';

export function computeIncidentErrors(formData: IncidentFormData): {
  msgs: string[];
  fields: string[];
} {
  const items: { msg: string; testid: string }[] = [];
  // Phép kiểm trỏ vào ô "Tóm tắt nội dung" — ô DUY NHẤT cán bộ nhìn thấy. Máy chủ đòi `name`
  // ≥5 ký tự, nhưng `name` nay được suy từ chính ô ấy (xem `buildIncidentPayload`), nên báo
  // lỗi về "Tên vụ việc" là chỉ vào một ô không tồn tại trên màn hình.
  const noiDung = formData.description.trim() || formData.name.trim();
  if (noiDung.length < 5)
    items.push({ msg: "Tóm tắt nội dung phải có ít nhất 5 ký tự", testid: "field-description" });
  // EC-05: trước đây "Từ ngày ≤ Đến ngày" (`fromDate`, nhãn "Ngày xảy ra" ≤ "Ngày phát hiện"); nay cùng phép so ấy trên `ngayXayRa`.
  if (formData.ngayXayRa && formData.toDate && new Date(formData.ngayXayRa) > new Date(formData.toDate))
    items.push({ msg: incidentOffence.dateAfterDetected, testid: "field-ngayXayRa" });
  return { msgs: items.map((i) => i.msg), fields: items.map((i) => i.testid) };
}
