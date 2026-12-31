import { HuongXuLyDon } from "@/shared/enums/generated";
import { laHuongNoiBo } from "@/shared/enums/huong-xu-ly";
import { petitionResults } from "@/locales/petitionResults.vi";
import { petitionForm } from "@/locales/petitionForm.vi";
import { findInternalUnit, unitsAfterChange, type StoredUnits, type TeamChoice } from "@/features/petitions/internalUnit";

/**
 * Câu chỉ đường khi ô "Đơn vị xử lý" đang ở nguồn NỘI BỘ.
 *
 * Nói ĐÚNG thứ xảy ra khi bấm Tạo mới: mục mới vào DANH MỤC đơn vị, KHÔNG đẻ ra một Tổ thật.
 * Hứa "tạo Tổ" là hứa sai — Tổ gắn với thành viên, quyền và phạm vi dữ liệu.
 */
export const CHI_DAN_NOI_BO =
  "Danh sách là Tổ/Nhóm trong đơn vị. Đơn vị chưa có thì gõ tên rồi bấm Tạo mới — mục mới vào danh mục đơn vị, không tạo thêm Tổ.";

/**
 * Vì sao cần câu này: ô "Đơn vị xử lý" đổi hẳn NGUỒN theo Hướng xử lý, nhưng nhãn ô giống hệt
 * nhau ở cả ba hướng.
 *
 * · Giao đơn / Trả đơn-Lưu đơn → 26 Tổ/Nhóm nội bộ, **không tạo mới được**.
 * · Chuyển đơn → danh mục đơn vị (~1.433 mục), **có tạo mới**.
 *
 * Từ chỗ cán bộ ngồi thì hai ô ấy trông y hệt, nên "lúc tạo được lúc không" đọc ra như một lỗi
 * của hệ thống — đúng điều anh báo ngày 20/09/2026.
 *
 * Quyết định 20/09: KHÔNG cho tạo Tổ nội bộ từ form đơn thư. Tổ gắn với thành viên, quyền và
 * phạm vi dữ liệu; tạo từ đây sẽ đẻ ra tổ rỗng không ai thuộc về, và hồ sơ giao vào đó thì
 * không ai nhìn thấy. Thay vào đó nói rõ ranh giới và chỉ đường.
 */
export function ChiDanDonViXuLy({
  huong,
  donVi = "",
  teams,
  stored,
}: {
  huong: HuongXuLyDon | "" | undefined;
  /** What the cell holds now. */
  donVi?: string;
  /** Every active team; `undefined` while they load or could not be loaded, and then no consequence is claimed. */
  teams?: readonly TeamChoice[];
  /** The units of the saved petition: with them the cell also says who will no longer see it (BH-55). */
  stored?: StoredUnits | null;
}) {
  const chosen = donVi.trim();
  const unit = teams && chosen ? findInternalUnit(chosen, teams) : null;
  const change = teams && stored ? unitsAfterChange(donVi, stored, teams) : null;
  return (
    <>
      {teams && chosen && (
        <p
          role="status"
          className={`mt-1 text-sm font-medium ${unit ? "text-blue-800" : "text-slate-700"}`}
          data-testid="he-qua-don-vi-xu-ly"
        >
          {unit ? petitionResults.form.unitWillSee(unit.name) : petitionResults.form.notInternal}
        </p>
      )}
      {change?.losing.map((name) => (
        <p key={name} role="status" className="mt-1 text-sm font-medium text-amber-800" data-testid="don-vi-mat-quyen-xem">
          {petitionForm.unit.noLonger(name)}
        </p>
      ))}
      {change?.keeping && (
        <p role="status" className="mt-1 text-sm text-slate-700" data-testid="don-vi-tao-van-thay">
          {petitionForm.unit.keepsAsCreator(change.keeping)}
        </p>
      )}
      {laHuongNoiBo(huong) && (
        <p className="mt-1 text-xs text-slate-500" data-testid="chi-dan-don-vi-xu-ly">
          {CHI_DAN_NOI_BO}
        </p>
      )}
    </>
  );
}

/**
 * Chú đi kèm giá trị "Đơn vị xử lý" không nằm trong danh sách Tổ/Nhóm.
 *
 * Đặt cạnh câu chỉ dẫn vì cùng một việc: nói rõ ranh giới của ô này. Dùng với
 * `optionsGiuGiaTriLa(..., { ghimDau: true, nhanPhu: NHAN_NGOAI_DANH_SACH })`.
 */
export const NHAN_NGOAI_DANH_SACH = "ngoài danh sách — giá trị đang lưu";
