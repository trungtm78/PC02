/**
 * Khung thân tab: phần trên là bố cục hệ cũ, phần dưới là những ô chỉ hệ mới mới có.
 *
 * Cán bộ đang dùng hệ cũ mở tab ra là thấy đúng bộ ô họ quen, đúng thứ tự, đúng chữ — nhập
 * xong phần trên là xong việc. Những ô hệ mới thêm không bị xoá — chúng gắn với KPI, phân
 * quyền theo tổ và hành trình hồ sơ — mà dồn xuống một khối gập lại, mở ra khi cần.
 *
 * `pinnedTop` dành cho thứ KHÔNG được phép gập: ô bắt buộc ở máy chủ. Gập nó đi thì cán bộ
 * bấm Lưu, bị chặn bởi một ô không nhìn thấy được, và không hiểu vì sao — lỗi đã bấm trúng
 * trên máy thật ở epic Vụ án (PR #248).
 *
 * Dùng chung cho mọi thực thể: bảng bố cục lấy từ `LegacyFormSpec`, không tra bảng cứng.
 */

import { type ReactNode } from "react";
import { LegacyLayoutSection } from "./LegacyLayoutSection";
import type { NhomOKhai } from "./NhomOGap";
import type { LegacyFormSpec } from "@/features/legacy-form/types";

interface Props<TForm, TTab extends string, TField extends string> {
  spec: LegacyFormSpec<TForm, TTab, TField>;
  tabId: TTab;
  formData: TForm;
  setFormData: React.Dispatch<React.SetStateAction<TForm>>;
  errorFor?: (field: string) => string | undefined;
  onFieldTouched?: (field: string) => void;
  /** Thay ô mặc định bằng ô riêng cho vài trường cần hơn một ô chữ. */
  renderOverride?: Partial<Record<string, (label: string) => React.ReactNode>>;
  /** Chèn một khối ngay SAU một ô của bố cục hệ cũ — xem LegacyLayoutSection. */
  sauO?: Partial<Record<string, ReactNode>>;
  /**
   * Nhóm ô gập được. Tự lọc theo `tab` của từng nhóm, nên chỗ gọi truyền nguyên bảng khai
   * chứ không phải tự cắt — cắt tay ở mỗi chỗ gọi là mời chúng trôi khỏi nhau.
   */
  nhom?: readonly NhomOKhai<TForm>[];
  /** Tên các ô đang báo lỗi — chỉ dùng cho trạng thái nhóm. */
  oDangLoi?: readonly string[];
  /** Tên các ô KHÔNG dựng — xem LegacyLayoutSection. Mặc định `undefined` → không lọc gì. */
  oAn?: readonly string[];
  /** The fields that must be filled now — xem LegacyLayoutSection. */
  requiredFields?: readonly string[];
  /** Khối luôn hiện, đặt trên bố cục hệ cũ. Dùng cho ô bắt buộc của hệ mới. */
  pinnedTop?: ReactNode;
  /** Chèn giữa bố cục hệ cũ và khối gập — dùng cho bảng con của hệ cũ (vd ĐTBS). */
  afterLegacy?: ReactNode;
  /** Khối gập lại: giao diện hệ mới hiện có của tab. */
  children?: ReactNode;
  /** Khóa các ô nhập nhưng vẫn cho phép đổi tab và mở/đóng nhóm ở component cha. */
  disabled?: boolean;
}

export function LegacyTabBody<TForm, TTab extends string, TField extends string>({
  spec,
  tabId,
  formData,
  setFormData,
  errorFor,
  onFieldTouched,
  renderOverride,
  sauO,
  nhom,
  oDangLoi,
  oAn,
  requiredFields,
  pinnedTop,
  afterLegacy,
  children,
  disabled = false,
}: Props<TForm, TTab, TField>) {
  const items = spec.layout[tabId];

  return (
    <div className="space-y-6" data-testid={`tab-${tabId}`}>
      {pinnedTop}

      <div
        className="rounded-xl border border-slate-200 bg-white p-5"
        data-testid={`legacy-layout-${tabId}`}
      >
        <LegacyLayoutSection
          spec={spec}
          items={items}
          formData={formData}
          setFormData={setFormData}
          errorFor={errorFor}
          onFieldTouched={onFieldTouched}
          renderOverride={renderOverride}
          sauO={sauO}
          nhom={nhom?.filter((n) => n.tab === undefined || n.tab === tabId)}
          oDangLoi={oDangLoi}
          oAn={oAn}
          requiredFields={requiredFields}
          disabled={disabled}
        />
      </div>

      {afterLegacy}

      {children && (
        <details
          className="rounded-xl border border-slate-200 bg-slate-50"
          data-testid={`bo-sung-he-moi-${tabId}`}
        >
          <summary className="cursor-pointer px-5 py-3 text-sm font-medium text-slate-700">
            Bổ sung hệ mới — các ô hệ cũ không có
          </summary>
          <div className="border-t border-slate-200 p-5">{children}</div>
        </details>
      )}
    </div>
  );
}
