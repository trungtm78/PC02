/**
 * Lớp bọc mỏng cho Vụ án quanh khung thân tab ở tầng chung.
 *
 * Khung (pinnedTop → bố cục hệ cũ → afterLegacy → khối gập "Bổ sung hệ mới") đã chuyển sang
 * `@/components/legacy-form/LegacyTabBody` để Đơn thư dùng chung. Tệp này chỉ còn khai chỗ
 * lưu của Vụ án và bắc cầu mô hình lỗi.
 *
 * Giữ nguyên tên và chữ ký để mọi nơi đang gọi — và mọi ca kiểm Vụ án — không phải sửa.
 */

import { announceChoice } from '@/hooks/useTyped';
import { type ReactNode } from "react";
import { LegacyTabBody as LegacyTabBodyChung } from "@/components/legacy-form/LegacyTabBody";
import type { NhomOKhai } from "@/components/legacy-form/NhomOGap";
import { CASE_LEGACY_SPEC, type CaseFieldPath, type LegacyTabId } from "@/features/cases/legacy-form-layout.def";
import type { CaseFormData, TabProps } from "./types";
import { giaTriONgay } from '@/features/legacy-form/gia-tri-o-ngay';
import { CASE_NULLABLE_BOOLEAN_FIELDS, readCasePath, unchangedCaseFallback, confirmCaseFallback } from '@/features/cases/canonical-fields';
import { CaseNullableBooleanField } from '@/features/cases/CaseNullableBooleanField';
import { nativeFieldAllowed, useNativeFieldPolicies } from '@/features/cases/native-field-policy';
import { RegisterOwnedNotice } from '@/features/stay-register/components/RegisterOwnedNotice';
import { registerOwnedOverrides } from '@/features/stay-register/components/registerOwnedOverrides';
import { CASE_REGISTER_OWNED_FIELDS, registerOwnedItems } from '@/features/stay-register/registerOwnedFields';
import { StayRecordKind } from '@/shared/enums/generated';

interface Props extends Pick<TabProps, "formData" | "setFormData" | "errors" | "setErrors" | "ocrNotes" | "caseId"> {
  tabId: LegacyTabId;
  /** Khối luôn hiện, đặt trên bố cục hệ cũ. Dùng cho ô bắt buộc của hệ mới. */
  pinnedTop?: ReactNode;
  /** Khối gập lại: giao diện hệ mới hiện có của tab. */
  children?: ReactNode;
  /** Chèn giữa bố cục hệ cũ và khối gập — dùng cho bảng con của hệ cũ (vd ĐTBS). */
  afterLegacy?: ReactNode;
  /** Thay ô mặc định bằng ô riêng — vd "Nguồn đơn/Đơn vị giao" chọn từ danh mục. */
  renderOverride?: Partial<Record<string, (label: string) => ReactNode>>;
  nhom?: readonly NhomOKhai<CaseFormData>[];
}

/** Puts the scan-intake notes after whatever annotation a field already has. */
function withOcrNotes(
  annotations: Record<string, ReactNode>,
  notes: Record<string, ReactNode> | undefined,
): Record<string, ReactNode> {
  if (!notes) return annotations;
  const merged: Record<string, ReactNode> = { ...annotations };
  for (const [field, note] of Object.entries(notes)) {
    merged[field] = annotations[field] ? (
      <div className="space-y-1">
        {annotations[field]}
        {note}
      </div>
    ) : (
      note
    );
  }
  return merged;
}

export function LegacyTabBody({
  tabId,
  formData,
  setFormData,
  errors,
  setErrors,
  pinnedTop,
  afterLegacy,
  renderOverride,
  nhom,
  ocrNotes,
  caseId,
  children,
}: Props) {
  const policies = useNativeFieldPolicies();
  const hiddenFields = CASE_LEGACY_SPEC.layout[tabId].filter(item => !nativeFieldAllowed(policies, item.field)).map(item => item.field);
  const readonlyOverrides = Object.fromEntries(CASE_LEGACY_SPEC.layout[tabId].filter(item => !nativeFieldAllowed(policies, item.field, 'writable')).map(item => [item.field, (label: string) => <div><p className="text-sm text-slate-500">{label}</p><p className="text-sm">{String(CASE_LEGACY_SPEC.read(formData, item.field) ?? '—')}</p></div>]));
  const nullableOverrides = Object.fromEntries(CASE_LEGACY_SPEC.layout[tabId]
    .filter(item => CASE_NULLABLE_BOOLEAN_FIELDS.has(item.field))
    .map(item => [item.field, (label: string) => {
      const value = readCasePath(formData as unknown as Record<string, unknown>, item.field);
      return <CaseNullableBooleanField label={label} value={typeof value === 'boolean' ? value : null} testId={`field-${item.field}`} onChange={next => setFormData(previous => CASE_LEGACY_SPEC.write(confirmCaseFallback(previous, item.field), item.field, next as unknown as boolean))} />;
    }]));
  const dateSources = Object.fromEntries(CASE_LEGACY_SPEC.layout[tabId]
    .filter(item => item.kind === 'date')
    .map(item => ({ key: item.field, value: CASE_LEGACY_SPEC.read(formData, item.field) }))
    .filter(item => item.value !== '' && !giaTriONgay(item.value))
    .map(item => [item.key, <p key={item.key} data-testid={`legacy-date-source-${item.key}`} className="text-sm text-amber-700">Ngày gốc chưa xác minh: {String(item.value)}</p>]));
  // The cells the registers write (BR-21, AC-R06): shown read-only, never sent.
  const registerOwned = registerOwnedItems(CASE_LEGACY_SPEC.layout[tabId], CASE_REGISTER_OWNED_FIELDS);
  const registerOwnedCells = registerOwnedOverrides(registerOwned, (field) => CASE_LEGACY_SPEC.read(formData, field as CaseFieldPath));
  const sourceAnnotations = Object.fromEntries(CASE_LEGACY_SPEC.layout[tabId].filter(item => !CASE_REGISTER_OWNED_FIELDS.has(item.field)).map(item => {
    const fallback = unchangedCaseFallback(formData, item.field);
    if (!fallback) return [item.field, dateSources[item.field]];
    const canConfirm = item.kind !== 'date' || Boolean(giaTriONgay(fallback.value));
    return [item.field, <div className="space-y-1" data-testid={`legacy-source-${item.field}`}>
      <p className="text-sm text-amber-700" title={fallback.source}>Dữ liệu hệ cũ chưa xác minh</p>
      {dateSources[item.field]}
      {canConfirm && nativeFieldAllowed(policies, item.field, 'writable') && <button type="button" className="text-sm text-blue-700 underline" onClick={(event) => { setFormData(previous => confirmCaseFallback(previous, item.field)); announceChoice(event.currentTarget); }}>Xác nhận giá trị này</button>}
    </div>];
  }));
  return (
    <LegacyTabBodyChung
      spec={CASE_LEGACY_SPEC}
      tabId={tabId}
      formData={formData}
      setFormData={setFormData}
      errorFor={(field) => errors[field]}
      onFieldTouched={(field) => {
        if (errors[field]) setErrors((prev) => ({ ...prev, [field]: "" }));
      }}
      pinnedTop={registerOwned.length > 0 ? <>{pinnedTop}<RegisterOwnedNotice kind={StayRecordKind.CASE} recordId={caseId} /></> : pinnedTop}
      afterLegacy={afterLegacy}
      renderOverride={{ ...nullableOverrides, ...renderOverride, ...readonlyOverrides, ...registerOwnedCells }}
      oAn={hiddenFields}
      sauO={withOcrNotes(sourceAnnotations, ocrNotes)}
      nhom={nhom}
    >
      {children}
    </LegacyTabBodyChung>
  );
}
