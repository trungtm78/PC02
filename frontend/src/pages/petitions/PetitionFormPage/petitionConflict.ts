import { cellsChangedOnBothSides, keepTyped, sameValues, type CellShape } from "@/pages/incidents/useUnsavedChanges";
import { PETITION_LEGACY_SPEC } from "@/features/petitions/legacy-form-binding";
import { formatReportedAt } from "@/features/petitions/reportedAt";
import { HUONG_XU_LY_LABEL } from "@/shared/enums/huong-xu-ly";
import { formatVNDate } from "@/lib/dates";
import type { PetitionConflict } from "./PetitionConflictPanel";
import type { PetitionFormValues } from "./readPetition";

/** Cells that are one thing to the person, and the object whose entries are cells of their own. */
export const PETITION_CELLS: CellShape = {
  together: [
    ["petitionDate", "ngayVietDonEdtf", "ngayVietDonChu"],
    ["huongXuLy", "donViGiaiQuyet"],
  ],
  nested: ["legacyExtra"],
};

/** The caption of each field on the form, for the lists that name fields outside their place in the layout. */
export const PETITION_CAPTION_BY_FIELD: ReadonlyMap<string, string> = new Map([
  ...Object.values(PETITION_LEGACY_SPEC.layout).flatMap((items) =>
    items.map((item): [string, string] => [item.field, item.caption]),
  ),
  ["receivedDate", "Ngày tiếp nhận"],
  ["gioTiepNhan", "Giờ tiếp nhận"],
  ["stt", "Số tiếp nhận"],
  ["senderIsAnonymous", "Đơn nặc danh"],
  ["senderEmail", "Email"],
  ["suspectedAddress", "Địa chỉ đối tượng"],
  ["loaiToiPham", "Loại tội phạm"],
  ["priority", "Mức độ ưu tiên"],
  ["deadline", "Hạn xử lý"],
  ["assignedToId", "Người được giao xử lý"],
  ["notes", "Ghi chú thêm"],
  ["huongXuLy", "Hướng xử lý"],
  ["donViGiaiQuyet", "Đơn vị xử lý"],
  ["deXuat", "Đề xuất"],
  ["canBoDeXuatId", "Cán bộ đề xuất"],
  ["ngayVietDonChu", "Ngày viết đơn"],
]);

/** Said apart (the result), or worked out from another cell. */
const NOT_LISTED = new Set(["ketQuaXuLyKhac", "summary", "petitionDate", "ngayVietDonEdtf", "thuocThamQuyen", "baoCaoBanGiamDoc"]);
/** The value is the id of another record: the caption alone is said. */
const HOLDS_AN_ID = /Id$/;
const LONGEST_SHOWN = 200;

function shown(field: string, value: unknown): string | null {
  if (HOLDS_AN_ID.test(field)) return null;
  if (typeof value === "boolean") return value ? "Có" : "Không";
  const text = Array.isArray(value) ? value.join(", ") : String(value ?? "");
  if (field === "huongXuLy") return HUONG_XU_LY_LABEL[text as keyof typeof HUONG_XU_LY_LABEL] ?? text;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return formatVNDate(text);
  return text.length > LONGEST_SHOWN ? `${text.slice(0, LONGEST_SHOWN)}…` : text;
}

const at = (values: object, path: string): unknown =>
  path.split(".").reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], values);

export function describeConflict(
  { values: newer, reportedAt, mayEdit }: { values: PetitionFormValues; reportedAt: string | null; mayEdit: boolean },
  held: PetitionFormValues,
  typed: PetitionFormValues,
): PetitionConflict {
  const [is, was, now] = [newer.formData, held.formData, typed.formData];
  const text = is.ketQuaXuLyKhac;
  const both = [
    ...cellsChangedOnBothSides(is, was, now, PETITION_CELLS).map((field) => ({ field, theirs: at(is, field) })),
    ...cellsChangedOnBothSides(newer.metaState, held.metaState, typed.metaState).map((field) => ({
      field,
      theirs: newer.metaState[field],
    })),
    ...cellsChangedOnBothSides(newer.parityState, held.parityState, typed.parityState).map((field) => ({
      field,
      theirs: newer.parityState[field],
    })),
  ].filter(({ field }) => !NOT_LISTED.has(field));
  return {
    newResult:
      text.trim() !== "" && !sameValues(text, was.ketQuaXuLyKhac)
        ? { text, reportedAt: reportedAt ? formatReportedAt(reportedAt) : "" }
        : null,
    ownResult: !sameValues(now.ketQuaXuLyKhac, was.ketQuaXuLyKhac),
    bothChanged: both.map(({ field, theirs }) => ({
      caption: PETITION_CAPTION_BY_FIELD.get(field) ?? "Một ô trong phần bổ sung",
      theirs: shown(field, theirs),
    })),
    readOnly: !mayEdit,
  };
}

/** The newer version with everything the person changed kept in it. */
export const takeOver = (newer: PetitionFormValues, held: PetitionFormValues, typed: PetitionFormValues): PetitionFormValues => ({
  formData: keepTyped(newer.formData, held.formData, typed.formData, PETITION_CELLS),
  metaState: keepTyped(newer.metaState, held.metaState, typed.metaState),
  parityState: keepTyped(newer.parityState, held.parityState, typed.parityState),
});
