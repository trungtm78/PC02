import { describe, it, expect } from "vitest";
import { buildCreateCasePayload } from "../buildCreateCasePayload";
import { INITIAL_FORM_DATA, type CaseFormData } from "../types";
import {
  LEGACY_FORM_LAYOUT,
  LEGACY_FIELD_TO_COLUMN,
  type LegacyLayoutItem,
} from "@/features/cases/legacy-form-layout.def";
import { CASE_REGISTER_OWNED_FIELDS } from "@/features/stay-register/registerOwnedFields";

/**
 * CỔNG: mọi ô CHỮ/NGÀY/SỐ của bố cục hệ cũ, khi cán bộ xoá trắng rồi bấm Lưu, phải gửi
 * `null` lên máy chủ.
 *
 * Máy chủ chỉ ghi những khoá CÓ MẶT trong lời gọi. Ô rỗng bị bỏ khỏi payload thì thao tác
 * xoá báo thành công mà giá trị cũ vẫn nằm nguyên dưới cơ sở dữ liệu — cán bộ mở lại thấy
 * thứ mình vừa xoá. Ca kiểm trước liệt kê tay 7 ô nên chỉ chứng minh 7 ô ấy đúng.
 *
 * NGOẠI LỆ DUY NHẤT: ô do sổ ghi (BR-21, AC-R06). Chúng chỉ đọc trên form và KHÔNG BAO GIỜ được gửi, kể cả
 * khi rỗng — gửi null sẽ xoá quyết định mà sổ đã ghi. Cổng thứ hai bên dưới canh đúng điều ngược lại.
 */

const O_VO_HUONG = new Set(["text", "date", "textarea", "number", "select", "crime", "fk"]);

const MUC: LegacyLayoutItem[] = Object.values(LEGACY_FORM_LAYOUT)
  .flat()
  .filter((it) => !it.field.startsWith("statistic.") && O_VO_HUONG.has(it.kind));

const KHOA_DUY_NHAT = Array.from(new Map(MUC.map((it) => [it.field, it])).values()).filter(
  (it) => !CASE_REGISTER_OWNED_FIELDS.has(it.field),
);
const O_CUA_SO = Array.from(CASE_REGISTER_OWNED_FIELDS);


describe("Xoá trắng bất kỳ ô hệ cũ nào thì giá trị cũ phải mất theo", () => {
  it.each(
    KHOA_DUY_NHAT.map((it) => [
      it.field,
      LEGACY_FIELD_TO_COLUMN[it.field] ?? it.field,
      it.caption,
    ]),
  )(
    'ô "%s" (cột %s — "%s") xoá trắng thì gửi null',
    (field, cot) => {
      const form = { ...INITIAL_FORM_DATA, caseTitle: "Vụ án thử", [field]: "" } as CaseFormData;
      const p = buildCreateCasePayload(form) as Record<string, unknown>;
      expect(p).toHaveProperty(cot as string);
      expect(p[cot as string]).toBeNull();
    },
  );
});

describe("Ô do sổ ghi không bao giờ được gửi, kể cả khi xoá trắng", () => {
  it.each(O_CUA_SO)('ô "%s" không có mặt trong payload dù rỗng hay có giá trị', (field) => {
    const cot = LEGACY_FIELD_TO_COLUMN[field] ?? field;
    for (const value of ["", "giá trị cũ", [], ["BAT_KHA_KHANG"]]) {
      const form = { ...INITIAL_FORM_DATA, caseTitle: "Vụ án thử", [field]: value } as CaseFormData;
      const p = buildCreateCasePayload(form, { includeClearedArrays: true }) as Record<string, unknown>;
      expect(p).not.toHaveProperty(cot);
    }
  });
});
