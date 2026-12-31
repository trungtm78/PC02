/**
 * Kiem tra du lieu form Don thu truoc khi luu.
 *
 * Tra danh sach loi theo DUNG THU TU HIEN THI tren form (tren -> duoi) de: (1) dua con tro
 * vao o loi dau tien khi bam Luu, (2) phim tat "loi tiep theo" nhay dung o ke.
 *
 * Tach khoi than trang de kiem duoc ma khong phai dung ca trang 1.167 dong.
 */
import { today } from "@/lib/dates";
import { LOI_GIO_KHONG_HOP_LE, LOI_GIO_TUONG_LAI, laGioPhutHopLe, laGioTuongLai } from "@/lib/gioPhut";
import { laNguonTrucTiep } from "@/shared/nguon-don/truc-tiep";
import { loiEdtf } from "@/shared/ngay-thieu/edtf";
import { petitionForm } from "@/locales/petitionForm.vi";
import type { PetitionFormData } from "./types";

/** Dinh dang email va so dien thoai Viet Nam (10 so, bat dau bang 0). */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_RE = /^0\d{9}$/;
/**
 * Khong kiem "Loai thong tin": he cu khong bat buoc o ay, va nhom han giai quyet do may chu
 * suy tu danh muc Loai thong tin (14/09/2026 - go o "Loai don thu" rieng).
 */
/**
 * Lỗi của ô Giờ tiếp nhận, hoặc `null`. Ô KHÔNG bắt buộc (rỗng = không biết giờ → bản in giữ khung trống), nhưng nếu có chữ
 * thì phải là HH:mm đầy đủ ("8:3" đang gõ dở không được lưu) và — khi ngày là hôm nay — không ở tương lai (cùng luật máy chủ).
 */
export function loiGioTiepNhan(fd: Pick<PetitionFormData, "gioTiepNhan" | "receivedDate">): string | null {
  // `?? ""`: form dựng từ nguồn cũ/trích một phần (ca kiểm, đường nạp cũ) có thể chưa có khoá — thiếu = chưa khai giờ, không phải lỗi.
  const gio = (fd.gioTiepNhan ?? "").trim();
  if (gio === "") return null;
  if (!laGioPhutHopLe(gio)) return LOI_GIO_KHONG_HOP_LE;
  if (laGioTuongLai(fd.receivedDate, gio)) return LOI_GIO_TUONG_LAI;
  return null;
}

const L = petitionForm.errors;
/** The cells that can be wrong, as they stand on the screen from top to bottom: the first one is where Save leads. */
const FIELD_ORDER = [
  "receivedDate", "gioTiepNhan", "senderName", "senderPhone", "senderBirthYear", "senderIdNumber", "senderIdIssueDate",
  "senderAddress", "crimeChinhId", "detailContent", "petitionDate", "senderEmail", "ngayXayRa",
];
const FIRST_YEAR = 1900;
/** CCCD (12 digits), the old CMND (9), or a passport. */
const ID_NUMBER = /^(?:\d{12}|\d{9}|[A-Z]{1,2}\d{6,8})$/;

/**
 * A birth year, an identity number or a date that cannot be true: the same rules as the server's
 * `sender-identity.rule.ts`. Only what differs from `stored` is judged: records of the old system hold notes and
 * several numbers in these cells, and must stay savable.
 */
function impossibleValues(fd: PetitionFormData, stored?: PetitionFormData | null): { msg: string; testid: string }[] {
  const changed = (key: keyof PetitionFormData): string => {
    const value = String(fd[key] ?? "").trim();
    return value !== String(stored?.[key] ?? "").trim() ? value : "";
  };
  const found: { msg: string; testid: string }[] = [];
  const thisYear = Number(today().slice(0, 4));
  const received = changed("receivedDate");
  if (received && Number(received.slice(0, 4)) < FIRST_YEAR)
    found.push({ msg: L.oldDate(L.receivedDate, FIRST_YEAR), testid: "field-receivedDate" });
  const birthYear = changed("senderBirthYear");
  if (birthYear && (!/^\d{4}$/.test(birthYear) || Number(birthYear) < FIRST_YEAR || Number(birthYear) > thisYear))
    found.push({ msg: L.birthYear(FIRST_YEAR, thisYear), testid: "field-senderBirthYear" });
  const idNumber = changed("senderIdNumber");
  if (idNumber && !ID_NUMBER.test(idNumber.replace(/[\s.-]/g, "").toUpperCase()))
    found.push({ msg: L.idNumber, testid: "field-senderIdNumber" });
  for (const [key, caption] of [
    ["senderIdIssueDate", L.idIssueDate],
    ["ngayXayRa", L.offenceDate],
  ] as const) {
    const value = changed(key);
    if (value && value > today()) found.push({ msg: L.futureDate(caption), testid: `field-${key}` });
    else if (value && Number(value.slice(0, 4)) < FIRST_YEAR)
      found.push({ msg: L.oldDate(caption, FIRST_YEAR), testid: `field-${key}` });
  }
  return found;
}

/** The fields that must be filled, as `computeFormErrors` asks: marked on the form before anything is saved (BH-33). */
export function requiredFields(fd: PetitionFormData, effectiveEdit: boolean): string[] {
  const named = fd.senderIsAnonymous ? [] : ["senderName", "senderAddress"];
  const onCreate = effectiveEdit || fd.senderIsAnonymous
    ? []
    : ["crimeChinhId", ...(laNguonTrucTiep(fd.nguonDon) ? ["senderPhone"] : [])];
  return [...named, ...onCreate, "detailContent"];
}

export function computeFormErrors(
  fd: PetitionFormData,
  effectiveEdit: boolean,
  /** The values of the saved petition, when there is one. */
  stored?: PetitionFormData | null,
): { msgs: string[]; fields: string[]; byField: Record<string, string> } {
  const items: { msg: string; testid: string }[] = [];
  const anon = fd.senderIsAnonymous;
  if (!fd.receivedDate) items.push({ msg: "Ngày tiếp nhận là bắt buộc", testid: "field-receivedDate" });
  else if (fd.receivedDate > today())
    items.push({ msg: "Ngày tiếp nhận không được là ngày tương lai", testid: "field-receivedDate" });
  const loiGio = loiGioTiepNhan(fd);
  if (loiGio) items.push({ msg: loiGio, testid: "field-gioTiepNhan" });
  if (!anon && !fd.senderName.trim()) items.push({ msg: "Tên người gửi là bắt buộc", testid: "field-senderName" });
  if (!anon && !fd.senderAddress.trim()) items.push({ msg: "Địa chỉ người gửi là bắt buộc", testid: "field-senderAddress" });
  // SĐT nguyên đơn bắt buộc CÓ ĐIỀU KIỆN: chỉ khi người nộp đứng trước mặt. Đơn đến bằng bưu
  // điện hay do đơn vị khác chuyển thì không lấy được số, ép nhập là ép cán bộ BỊA.
  //
  // `laNguonTrucTiep` là ĐÚNG hàm máy chủ gọi ở `sdt-nguyen-don.validator.ts`, và cả hai đầu
  // đều bị chấm trên `shared/nguon-don/truc-tiep.corpus.json` — không thể lệch nhau.
  if (!effectiveEdit && !anon && laNguonTrucTiep(fd.nguonDon) && !fd.senderPhone.trim())
    items.push({
      msg: "Số điện thoại nguyên đơn là bắt buộc khi nguồn đơn là nộp trực tiếp",
      testid: "field-senderPhone",
    });
  else if (fd.senderPhone && !PHONE_RE.test(fd.senderPhone))
    items.push({ msg: "Số điện thoại không đúng định dạng (10 số, bắt đầu bằng 0)", testid: "field-senderPhone" });
  if (fd.senderEmail && !EMAIL_RE.test(fd.senderEmail)) items.push({ msg: "Email không đúng định dạng", testid: "field-senderEmail" });
  if (!effectiveEdit && !anon && !fd.crimeChinhId)
    items.push({ msg: "Tội danh chính là bắt buộc (trừ đơn nặc danh)", testid: "field-crimeChinhId" });
  if (!fd.detailContent.trim()) items.push({ msg: "Nội dung là bắt buộc", testid: "field-detailContent" });
  // Ngày viết đơn ráp lại phải CÓ THẬT. Chữ đỏ dưới ô mà vẫn Lưu được thì máy chủ trả 400,
  // và thông báo ấy khó hiểu hơn hẳn lỗi tại chỗ.
  /*
    Phép kiểm này GIỮ NGUYÊN sau đợt chữ tự do 21/09/2026, và đó là chủ ý.

    Đã thử nới ("có chữ nguyên văn thì thôi kiểm") rồi bỏ đi: gieo lỗi cho thấy nhánh nới KHÔNG
    BAO GIỜ chạy. Bộ đọc mới chỉ trả EDTF hợp lệ hoặc rỗng, mà `loiEdtf('')` là null — nên chữ
    tự do vốn đã qua được. Nhánh nới chỉ là mã chết đọc lên tưởng có canh gì đó.

    Phép kiểm vẫn cần cho hồ sơ mang EDTF hỏng từ đường khác (bộ nạp hệ cũ, API gọi thẳng).
  */
  const loiNgayDon = loiEdtf(fd.ngayVietDonEdtf);
  if (loiNgayDon) items.push({ msg: `Ngày viết đơn: ${loiNgayDon}`, testid: "field-petitionDate" });
  items.push(...impossibleValues(fd, stored));
  const order = Object.fromEntries(FIELD_ORDER.map((name, i) => [`field-${name}`, i]));
  items.sort((a, b) => (order[a.testid] ?? FIELD_ORDER.length) - (order[b.testid] ?? FIELD_ORDER.length));
  const byField: Record<string, string> = {};
  for (const { testid, msg } of items) byField[testid.replace(/^field-/, "")] ??= msg;
  return { msgs: items.map((i) => i.msg), fields: items.map((i) => i.testid), byField };
}
