import { CaseNullableBooleanField } from '@/features/cases/CaseNullableBooleanField';
import { confirmCaseFallback } from '@/features/cases/canonical-fields';
import {
  Hash,
  Calendar,
  Clock,
  MapPin,
  Users,
  Package,
  Plus,
  Upload,
  Video,
  Scale,
  Mail,
  DollarSign,
  AlertCircle,
  Radio,
  CheckCircle,
  Info,
  History,
} from "lucide-react";
import { PartialDateInput } from "@/components/inputs/PartialDateInput";
import { RecordNameSuggestions } from "@/components/inputs/RecordNameSuggestions";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { today } from "@/lib/dates";
import { useShortcut } from "@/hooks/useShortcut";
import { FormInput, FormSelect, FormTextarea, FormCurrency } from "@/components/form";
import { DocNumberPreviewField } from "@/components/DocNumberPreviewField";

import { CurrencyInput } from "@/components/inputs/CurrencyInput";
import { IntegerInput } from "@/components/inputs/IntegerInput";
import { Card, CardHeader, EmptyState, DataTable, ActionButtons, StatusBadge } from "@/components/shared";
import type { ColumnDef } from "@/components/shared";
import { FKSelect } from "@/components/FKSelect";
import { gomCanBoTheoTo } from "@/hooks/gomCanBoTheoTo";
import { useQuickCreateDirectoryModalSafe } from "@/features/_shared/modals/useQuickCreateDirectoryModal";
import { usePermission } from "@/hooks/usePermission";
import { ProvinceWardSelect } from "@/components/ProvinceWardSelect";
import type { TabProps, Subject, Evidence, MediaFile } from "./types";
import { EntityDocumentsTab } from "@/components/documents/EntityDocumentsTab";
import { caseForm as caseFormLabels } from "@/locales/vi";
import { statusOptionsFor } from "./createStatusOptions";
import {
  SUBJECT_TYPE_COLORS,
  CASE_PROVENANCE_OPTIONS,
} from "./constants";
import { CaseProvenancePicker } from "./CaseProvenancePicker";
import { LegacyTabBody } from "./LegacyTabBody";
import { LoaiThongTinPicker } from "./LoaiThongTinPicker";
import type { NhomOKhai } from "@/components/legacy-form/NhomOGap";
import { laNguonTrucTiep } from "@/shared/nguon-don/truc-tiep";
import { DTBSTable } from "./DTBSTable";
import { LinkedIncidentCard } from "./LinkedIncidentCard";
import { CaseProvenance } from "../../../shared/enums/generated";
import { TINH_TRANG_OPTIONS, optionsGiuGiaTriLa } from '@/shared/legacy/tinhTrangOptions';

// Branch-3 provenances that trigger Incident auto-create (module-level, not inside render)
const DIRECT_PROVENANCES = new Set([
  CaseProvenance.DIRECT_DISCOVERY,
  CaseProvenance.TRANSFERRED,
  CaseProvenance.SELF_SURRENDER,
  CaseProvenance.PROSECUTOR_PROPOSAL,
  CaseProvenance.OTHER_LEGAL_SOURCE,
]);

// ─── Helper ──────────────────────────────────────────────────────────────────

function useFieldUpdater(
  _formData: TabProps["formData"],
  setFormData: TabProps["setFormData"],
  errors: TabProps["errors"],
  setErrors: TabProps["setErrors"]
) {
  return (field: string, value: string | string[] | boolean) => {
    setFormData((prev) => ({ ...prev, [field]: value }) as TabProps["formData"]);
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: "" }));
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// Tab 1: Thông tin (50+ trường nghiệp vụ)
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Khối "Nguồn vụ án" (BLTTHS Đ.143) — hệ cũ không có, hệ mới bắt buộc.
 *
 * Tách riêng để `LegacyTabBody` ghim nó lên trên bố cục hệ cũ. Gập khối này lại thì cán bộ
 * không lưu được hồ sơ mà không hiểu vì sao — máy chủ từ chối khi thiếu `caseProvenance`.
 */
export function CardNguonVuAn({ formData, errors, update }: {
  formData: TabProps["formData"];
  errors: TabProps["errors"];
  update: (field: string, value: string | string[] | boolean) => void;
}) {
  const provenanceAnnouncement = formData.caseProvenance === 'FROM_PETITION'
    ? 'Đã hiển thị thêm trường: Chọn Đơn thư gốc'
    : formData.caseProvenance === 'FROM_INCIDENT'
    ? 'Đã hiển thị thêm trường: Chọn Vụ việc gốc'
    : formData.caseProvenance
    ? 'Đã hiển thị thêm trường: Ghi chú nguồn'
    : '';

  return (
    <>
      {/* Decision 6A 10/10 — aria-live region (visually hidden, screen-reader only) */}
      <div aria-live="polite" className="sr-only" data-testid="provenance-announce">
        {provenanceAnnouncement}
      </div>

      {/* ── v0.37.1: Nguồn vụ án Card (BLTTHS Đ.143) ─────────────────────── */}
      {/* Decision 1A 10/10: separate Card at top of form to maximize visual */}
      {/* hierarchy for legal provenance. Source-first per nghiệp vụ. */}
      <Card>
        <CardHeader title="Nguồn vụ án (BLTTHS Đ.143)" />
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            Theo Điều 143 BLTTHS 2015: nguồn tin về tội phạm gồm tố giác, tin báo,
            kiến nghị khởi tố, tự thú, hoặc CQĐT phát hiện trực tiếp. Chọn nguồn
            phù hợp để hệ thống ghi nhận đúng căn cứ pháp lý.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
            <FormSelect
              label="Nguồn vụ án"
              required
              autoFocus
              value={formData.caseProvenance}
              onChange={(v) => update("caseProvenance", v)}
              options={CASE_PROVENANCE_OPTIONS}
              error={errors.caseProvenance}
              placeholder="-- Chọn nguồn --"
              data-testid="select-case-provenance"
              disabled={formData.caseProvenance === 'UY_THAC_DIEU_TRA'}
            />
            {/* Conditional picker/textarea — sub-6 Decisions 2A/2B/2C 10/10 */}
            <div className="md:col-span-2">
              <CaseProvenancePicker
                provenance={formData.caseProvenance}
                linkedPetitionId={formData.linkedPetitionId}
                linkedIncidentId={formData.linkedIncidentId}
                sourceDocumentNote={formData.sourceDocumentNote}
                expectedPetitionUpdatedAt={formData.expectedPetitionUpdatedAt}
                expectedIncidentUpdatedAt={formData.expectedIncidentUpdatedAt}
                errors={errors}
                update={update}
              />
            </div>
          </div>
          {/* Helper text — show selected option's legal-basis description */}
          {formData.caseProvenance && (
            <p className="text-xs text-gray-500 italic">
              {CASE_PROVENANCE_OPTIONS.find((o) => o.value === formData.caseProvenance)?.helperText}
            </p>
          )}
        </div>
      </Card>

    </>
  );
}

function TabInfoBoSung({ formData, setFormData, errors, setErrors, isDraftCodeLoading = false, onCaseCodeOverride, isManualCaseCode = false, isCreateMode = false, statusMove }: TabProps) {
  const update = useFieldUpdater(formData, setFormData, errors, setErrors);

  // ── Administrative reform: 2-tier address (Province → Ward) ──
  // Records loaded from DB that already have a district are "existing legacy" — show read-only badge
  const isExistingLegacy = !!formData.district;
  const [legacyMode, setLegacyMode] = useState(!!formData.district);

  const handleLegacyToggle = () => {
    if (legacyMode && !isExistingLegacy) {
      // Only clear district if user set it in this session — never clear DB-loaded values
      update("district", "");
    }
    setLegacyMode((prev) => !prev);
  };

  // Migrated to centralized shortcut registry (Ctrl+Shift+L default).
  useShortcut('toggleLegacyMode', handleLegacyToggle);

  // Abolished districts — lazy-loaded only when legacy toggle is open
  // Note: ward selection (post-reform) handled by ProvinceWardSelect below. The
  // dead `wardOptions` + `legacyWardOptions` queries were removed in v0.34.0.2
  // — they pulled 10k entries from /directories on every form mount.
  const { data: districtOptions } = useQuery({
    queryKey: ["directories", "DISTRICT", "legacy"],
    queryFn: () =>
      api.get<{ data: Array<{ code: string; name: string; abolishedAt?: string | null }> }>("/directories?type=DISTRICT&isActive=false").then((r) =>
        (r.data.data ?? []).map((d) => ({
          value: d.code,
          label: `${d.name} (trước ${d.abolishedAt ? new Date(d.abolishedAt).toLocaleDateString("vi-VN", { year: "numeric", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" }) : "07/2025"})`,
        }))
      ),
    enabled: legacyMode && !isExistingLegacy,
  });


  return (
    <div className="space-y-6" data-testid="tab-info-bo-sung">
      {/* ── Nhóm 1: Thông tin hồ sơ ── */}
      <Card>
        <CardHeader title="Thông tin hồ sơ" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {formData.caseProvenance === 'UY_THAC_DIEU_TRA' ? 'Số ủy thác' : 'Mã hồ sơ'}
            </label>
            <DocNumberPreviewField
              inputMode={isManualCaseCode ? "MANUAL" : "AUTO_WITH_OVERRIDE"}
              value={formData.caseCode}
              onChange={(v) => {
                update("caseCode", v);
                onCaseCodeOverride?.();
              }}
              loading={isDraftCodeLoading}
              placeholder={formData.caseProvenance === 'UY_THAC_DIEU_TRA' ? 'UTDT-2026-00001' : 'HS-2026-001'}
            />
            {errors.caseCode && (
              <p className="text-xs text-red-600 mt-1">{errors.caseCode}</p>
            )}
          </div>
          <FormInput
            label="Giờ tiếp nhận"
            type="time"
            icon={<Clock className="w-4 h-4" />}
            value={formData.receiveTime}
            onChange={(v) => update("receiveTime", v)}
          />
          {/* v0.37.1: "Loại hồ sơ" FormSelect removed (vestigial). Replaced by "Nguồn vụ án" Card at top of form (sub-5). */}
          <FKSelect
            label="Phân loại vụ án"
            value={formData.caseClassification}
            onChange={(v) => update("caseClassification", v)}
            directoryType="CASE_CLASSIFICATION"
            placeholder="-- Chọn phân loại --"
            canCreate={false}
          />
          <FormSelect
            label="Trạng thái"
            value={formData.status}
            onChange={(v) => {
              if (statusMove?.intercept(v)) return;
              update("status", v);
            }}
            options={statusOptionsFor(isCreateMode)}
            placeholder="-- Chọn trạng thái --"
          />
          {statusMove && <div className="md:col-span-2">{statusMove.slot}</div>}
          <FKSelect
            label="Mức độ ưu tiên"
            value={formData.priority}
            onChange={(v) => update("priority", v)}
            directoryType="PRIORITY"
            placeholder="-- Chọn mức độ --"
            canCreate={false}
          />
          {formData.caseProvenance !== 'UY_THAC_DIEU_TRA' && (
            <FKSelect
              label="Đơn vị thụ lý"
              value={formData.supervisingUnit}
              onChange={(v) => update("supervisingUnit", v)}
              directoryType="UNIT"
              placeholder="-- Chọn đơn vị --"
              canCreate={false}
              testId="fk-unit"
            />
          )}
          {/* v0.37.1: "Loại đơn thư" (petitionType LoaiDon) removed — now property of linked Petition record, not Case. Captured via Petition picker in Nguồn vụ án Card (sub-6). */}
        </div>
      </Card>

      {/* ── Nhóm 2: Tiêu đề & Mô tả ── */}
      <Card>
        <CardHeader title="Nội dung hồ sơ" />
        {/* Reorg cluster theo dòng tố tụng (không đụng data — chỉ sắp xếp lại vị trí nhập cho logic). */}
        <div className="space-y-6">
          {/* ── Sự việc & mô tả ── */}
          <div className="space-y-4">
            <FormTextarea
              label="Mô tả chi tiết"
              value={formData.description}
              onChange={(v) => update("description", v)}
              placeholder="Mô tả tóm tắt diễn biến và nội dung hồ sơ..."
              rows={4}
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormInput
                label="Bị hại"
                value={formData.biHai}
                onChange={(v) => update("biHai", v)}
              />
            </div>
          </div>

          {/* ── Tiếp nhận & truy nguyên hệ cũ ── */}
          <div>
            <p className="text-sm font-semibold text-slate-600 mb-2">Tiếp nhận & truy nguyên</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormInput
                label="Điều tra viên (hệ cũ, tham chiếu)"
                value={formData.dieuTraVienText}
                onChange={(v) => update("dieuTraVienText", v)}
              />
              <FormInput
                label="Số thứ tự hồ sơ cũ"
                value={formData.sttCu}
                onChange={(v) => update("sttCu", v)}
              />
              <FormInput
                label="Số thứ tự thụ lý (hệ cũ)"
                value={formData.soHoSoCu}
                onChange={(v) => update("soHoSoCu", v)}
              />
            </div>
          </div>

          {/* ── Phân loại ── */}
          <div>
            <p className="text-sm font-semibold text-slate-600 mb-2">Phân loại</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Ô CHỌN, không phải ô gõ — xem chú thích ở IncidentFormPage. Vụ án 2026-11139
                  hiện `-1` vì ô này từng là ô gõ nhận thẳng mã hệ cũ. */}
              <FormSelect
                label="Tình trạng hồ sơ"
                value={formData.tinhTrang}
                onChange={(v) => update("tinhTrang", v)}
                options={optionsGiuGiaTriLa(TINH_TRANG_OPTIONS.VU_AN, formData.tinhTrang)}
                placeholder="-- Chưa chọn --"
                data-testid="field-tinhTrang"
              />
              <FormInput
                label="Phân loại tội phạm theo lĩnh vực"
                value={formData.phanLoaiToiPhamLinhVuc}
                onChange={(v) => update("phanLoaiToiPhamLinhVuc", v)}
              />
            </div>
          </div>

          {/* ── Kết quả & xử lý ── */}
          <div className="space-y-4">
            <p className="text-sm font-semibold text-slate-600">Kết quả & xử lý</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormCurrency
                label="Thiệt hại ước tính (VNĐ)"
                icon={<DollarSign className="w-4 h-4" />}
                value={formData.damageAmount}
                onChange={(v) => {
                  setFormData((prev) => ({
                    ...prev,
                    damageAmount: v,
                    statistic: { ...prev.statistic, soTienBiThietHai: v },
                  }));
                  if (errors.damageAmount) setErrors((prev) => ({ ...prev, damageAmount: "" }));
                }}
                placeholder="0"
              />
              <FormTextarea
                label="Mô tả thiệt hại"
                value={formData.damageDescription}
                onChange={(v) => update("damageDescription", v)}
                placeholder="Chi tiết thiệt hại về người và tài sản..."
                rows={2}
              />
            </div>
            <FormTextarea
              label="Đề xuất xử lý"
              value={formData.deXuatXuLy}
              onChange={(v) => update("deXuatXuLy", v)}
              rows={3}
            />
            <FormTextarea
              label="Yêu cầu bổ sung"
              value={formData.yeuCauBoSung}
              onChange={(v) => update("yeuCauBoSung", v)}
              rows={3}
            />
          </div>

          {/* ── Khác ── */}
          <div className="space-y-4">
            <FormInput
              label="Mã vụ án liên quan"
              icon={<Hash className="w-4 h-4" />}
              value={formData.relatedCaseCode}
              onChange={(v) => update("relatedCaseCode", v)}
              placeholder="Nhập mã vụ án liên quan (nếu có)"
            />
            <FormTextarea
              label="Ghi chú"
              value={formData.note}
              onChange={(v) => update("note", v)}
              placeholder="Các lưu ý đặc biệt, cảnh báo nghiệp vụ..."
              rows={2}
            />
          </div>
        </div>
      </Card>

      {/* ── Nhóm 3: Thông tin điều tra ── */}
      <Card>
        <CardHeader title="Thông tin điều tra" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FormInput
            label="Ngày bắt đầu điều tra"
            type="date"
            icon={<Calendar className="w-4 h-4" />}
            value={formData.investigationStartDate}
            onChange={(v) => update("investigationStartDate", v)}
          />
          <FormInput
            label="Hạn điều tra"
            type="date"
            icon={<Clock className="w-4 h-4" />}
            value={formData.investigationDeadline}
            onChange={(v) => update("investigationDeadline", v)}
          />
          <FKSelect
            label="VKS được phân công"
            value={formData.prosecutionOfficeAssigned}
            onChange={(v) => update("prosecutionOfficeAssigned", v)}
            directoryType="PROSECUTION_OFFICE"
            placeholder="-- Chọn VKS --"
            canCreate={false}
            testId="fk-prosecution-assigned"
          />
        </div>
      </Card>

      {/* ── Nhóm 4: Người tố cáo/báo tin ── */}
      {/*
        MỘT CỘT — MỘT Ô. Năm ô đã gỡ khỏi khối này vì tab Thông tin (bố cục hệ cũ) đã có ô
        chủ cho đúng cột ấy: Họ và tên · Số CCCD/CMND · Ngày cấp CCCD · Nơi cấp CCCD · Số
        điện thoại. Màn Sửa nạp cùng một cột vào cả hai ô, nên để cả hai thì xoá trắng ô hệ
        cũ xong ô kia gửi lại giá trị cũ — cán bộ xoá mà không xoá được.
      */}
      <Card>
        <CardHeader title="Người tố cáo / Báo tin" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormInput
            label="Ngày sinh"
            type="date"
            icon={<Calendar className="w-4 h-4" />}
            value={formData.reporterDateOfBirth}
            onChange={(v) => update("reporterDateOfBirth", v)}
          />
          <FormSelect
            label="Giới tính"
            value={formData.reporterGender}
            onChange={(v) => update("reporterGender", v)}
            options={[
              { value: "nam", label: "Nam" },
              { value: "nu", label: "Nữ" },
              { value: "khac", label: "Khác" },
            ]}
            placeholder="-- Chọn giới tính --"
          />
          <FormInput
            label="Email"
            type="email"
            icon={<Mail className="w-4 h-4" />}
            value={formData.reporterEmail}
            onChange={(v) => update("reporterEmail", v)}
            placeholder="email@example.com"
          />
          <FormInput
            label="Quốc tịch"
            value={formData.reporterNationality}
            onChange={(v) => update("reporterNationality", v)}
            placeholder="Việt Nam"
          />
          <FormInput
            label="Nghề nghiệp"
            value={formData.reporterOccupation}
            onChange={(v) => update("reporterOccupation", v)}
            placeholder="Nghề nghiệp"
          />
          {/*
            Ô "Địa chỉ thường trú" đã GỠ 26/08/2026 — MỘT CỘT, MỘT Ô.
            Nó ghi cùng cột `diaChiCungCap` với ô "Địa chỉ cá nhân, cơ quan, tổ chức cung
            cấp, bị hại" ở tab Thông tin (đúng chữ hệ cũ). Khi còn cả hai, ô hệ cũ luôn
            thắng lúc lưu, nên ô này là ô gõ vào không có tác dụng — tệ hơn là không có ô.
          */}
          <FormSelect
            label="Quan hệ với vụ án"
            value={formData.reporterRelationToCase}
            onChange={(v) => update("reporterRelationToCase", v)}
            options={[
              { value: "bi-hai", label: "Bị hại" },
              { value: "nguoi-than", label: "Người thân bị hại" },
              { value: "nhan-chung", label: "Nhân chứng" },
              { value: "co-quan", label: "Cơ quan, tổ chức" },
              { value: "khac", label: "Khác" },
            ]}
            placeholder="-- Chọn quan hệ --"
            colSpan={2}
          />
        </div>
      </Card>

      {/* ── Nhóm 5: Khu vực xảy ra ── */}
      <Card>
        <CardHeader title="Khu vực xảy ra" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <ProvinceWardSelect
            provinceCode={formData.province ?? ''}
            ward={formData.ward ?? ''}
            onProvinceChange={(code) => update("province", code)}
            onWardChange={(w) => update("ward", w)}
            errors={{ province: errors?.province, ward: errors?.ward }}
            testIdPrefix="case-address"
          />
          {/* Legacy district — existing records show read-only badge; new records show toggle */}
          <div className="md:col-span-2">
            {isExistingLegacy ? (
              <div className="flex items-center gap-2 mb-3">
                <span className="inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded border bg-amber-50 border-amber-300 text-amber-700">
                  <History className="w-3.5 h-3.5" />
                  Địa chỉ cũ — {formData.district} (trước 01/07/2025)
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 mb-3">
                <button
                  type="button"
                  onClick={handleLegacyToggle}
                  aria-pressed={legacyMode}
                  title="Ctrl+Shift+L để bật/tắt"
                  className={`flex items-center gap-1.5 text-xs px-2 py-1 rounded border transition-colors ${
                    legacyMode
                      ? "bg-amber-50 border-amber-300 text-amber-700"
                      : "border-gray-200 text-gray-400 hover:text-gray-600"
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  {legacyMode ? "Dữ liệu cũ (có quận)" : "Nhập dữ liệu cũ"}
                </button>
              </div>
            )}
            {legacyMode && !isExistingLegacy && (
              <div className="mb-3">
                <FKSelect
                  label="Quận / Huyện (địa chỉ cũ — trước 01/07/2025)"
                  value={formData.district}
                  onChange={(v) => update("district", v)}
                  options={districtOptions ?? []}
                  placeholder="-- Chọn quận/huyện --"
                  canCreate={false}
                  testId="fk-district"
                />
              </div>
            )}
          </div>
          {/* Ward is now handled by ProvinceWardSelect above */}
          <FormInput
            label="Địa chỉ cụ thể"
            icon={<MapPin className="w-4 h-4" />}
            value={formData.specificAddress}
            onChange={(v) => update("specificAddress", v)}
            placeholder="Số nhà, tên đường..."
          />
        </div>
      </Card>

    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// Tab 2: Vụ việc
// ═════════════════════════════════════════════════════════════════════════════

function TabIncidentBoSung({ formData, setFormData, errors, setErrors }: TabProps) {
  const update = useFieldUpdater(formData, setFormData, errors, setErrors);

  const fromIncidentId = formData.linkedIncidentId;
  const autoLinkedId = formData.autoLinkedIncidentId;
  const hasLinkedIncident =
    (fromIncidentId && formData.caseProvenance === CaseProvenance.FROM_INCIDENT) ||
    (autoLinkedId && (DIRECT_PROVENANCES as Set<string>).has(formData.caseProvenance));

  if (hasLinkedIncident) {
    return (
      <Card data-testid="tab-incident-bo-sung">
        <CardHeader title="Thông tin vụ việc (đã liên kết)" />
        <LinkedIncidentCard
          key={(fromIncidentId || autoLinkedId) as string}
          incidentId={(fromIncidentId || autoLinkedId) as string}
          canUnlink={formData.caseProvenance === CaseProvenance.FROM_INCIDENT}
          onUnlink={() => {
            setFormData((prev) => ({
              ...prev,
              linkedIncidentId: "",
              autoLinkedIncidentId: "",
              expectedIncidentUpdatedAt: "",
              // Only reset caseProvenance for FROM_INCIDENT — Branch 3 keeps its provenance
              ...(prev.caseProvenance === CaseProvenance.FROM_INCIDENT ? { caseProvenance: "" } : {}),
            }));
          }}
        />
      </Card>
    );
  }

  return (
    <Card data-testid="tab-incident-bo-sung">
      <CardHeader title="Thông tin vụ việc" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormInput
          label="Mã vụ việc"
          icon={<Hash className="w-4 h-4" />}
          value={formData.incidentCode}
          onChange={(v) => update("incidentCode", v)}
          placeholder="VV-2026-001"
        />
        <FormInput
          label="Ngày xảy ra"
          type="date"
          icon={<Calendar className="w-4 h-4" />}
          value={formData.incidentDate}
          onChange={(v) => update("incidentDate", v)}
        />
        <FormInput
          label="Giờ xảy ra"
          type="time"
          icon={<Clock className="w-4 h-4" />}
          value={formData.incidentTime}
          onChange={(v) => update("incidentTime", v)}
        />
        <FKSelect
          label="Loại vụ việc"
          value={formData.incidentType}
          onChange={(v) => update("incidentType", v)}
          directoryType="INCIDENT_TYPE"
          placeholder="-- Chọn loại --"
          canCreate={false}
        />
        <FKSelect
          label="Mức độ nghiêm trọng"
          value={formData.incidentLevel}
          onChange={(v) => update("incidentLevel", v)}
          directoryType="INCIDENT_LEVEL"
          placeholder="-- Chọn mức độ --"
          canCreate={false}
        />
        <FormInput
          label="Địa điểm xảy ra"
          icon={<MapPin className="w-4 h-4" />}
          value={formData.incidentLocation}
          onChange={(v) => update("incidentLocation", v)}
          placeholder="Địa điểm cụ thể"
          colSpan={2}
        />
        <FormTextarea
          label="Nguyên nhân"
          value={formData.incidentCause}
          onChange={(v) => update("incidentCause", v)}
          placeholder="Nguyên nhân dẫn đến vụ việc..."
          rows={3}
          colSpan={2}
        />
        <FormTextarea
          label="Phương thức thủ đoạn"
          value={formData.incidentMethod}
          onChange={(v) => update("incidentMethod", v)}
          placeholder="Mô tả phương thức, thủ đoạn thực hiện..."
          rows={3}
          colSpan={2}
        />
        <FormTextarea
          label="Diễn biến vụ việc"
          value={formData.incidentDescription}
          onChange={(v) => update("incidentDescription", v)}
          placeholder="Mô tả chi tiết diễn biến vụ việc..."
          rows={5}
          colSpan={2}
        />
      </div>
    </Card>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// Tab 3: Vụ án
// ═════════════════════════════════════════════════════════════════════════════

function TabCaseBoSung({ formData, setFormData, errors, setErrors }: TabProps) {
  const update = useFieldUpdater(formData, setFormData, errors, setErrors);

  return (
    <Card data-testid="tab-case-bo-sung">
      <CardHeader title="Thông tin vụ án" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormInput
          label="Mã vụ án"
          icon={<Hash className="w-4 h-4" />}
          value={formData.criminalCode}
          onChange={(v) => update("criminalCode", v)}
          placeholder="VA-2026-001"
        />
        <FormInput
          label="Ngày khởi tố"
          type="date"
          icon={<Calendar className="w-4 h-4" />}
          value={formData.criminalDate}
          onChange={(v) => update("criminalDate", v)}
        />
        {/* 27/08/2026: gỡ ô "Tội danh chính" viết tay. Bố cục hệ cũ đã có ô ấy ở 5 tab với
            đúng nhãn "Tội danh BLHS 2015 (nhận định ban đầu)" và cùng bộ chọn tra 316 điều —
            `kind: "crime"`. Hai ô cho một cột chỉ làm cán bộ phải đoán nên chọn ở ô nào. */}
        <FKSelect
          label="Tội danh phụ"
          value={formData.criminalSecondaryType}
          onChange={(v) => update("criminalSecondaryType", v)}
          masterClassType="07"
          placeholder="Tội danh phụ (nếu có)..."
          canCreate={false}
          testId="fk-criminal-secondary"
        />
        <FKSelect
          label="Viện kiểm sát"
          value={formData.prosecutionOffice}
          onChange={(v) => update("prosecutionOffice", v)}
          directoryType="PROSECUTION_OFFICE"
          placeholder="-- Chọn VKS --"
          canCreate={false}
          testId="fk-prosecution"
        />
        <FormInput
          label="Tên tòa án"
          icon={<Scale className="w-4 h-4" />}
          value={formData.courtName}
          onChange={(v) => update("courtName", v)}
          placeholder="Tên tòa án có thẩm quyền"
        />
        <FormInput
          label="Ngày xét xử"
          type="date"
          icon={<Calendar className="w-4 h-4" />}
          value={formData.courtHearingDate}
          onChange={(v) => update("courtHearingDate", v)}
        />
        <FormInput
          label="Địa điểm xảy ra vụ án"
          icon={<MapPin className="w-4 h-4" />}
          value={formData.criminalLocation}
          onChange={(v) => update("criminalLocation", v)}
          placeholder="Địa điểm cụ thể"
          colSpan={2}
        />
        <FormTextarea
          label="Căn cứ khởi tố"
          value={formData.accusation}
          onChange={(v) => update("accusation", v)}
          placeholder="Căn cứ pháp lý và sự kiện để khởi tố vụ án..."
          rows={4}
          colSpan={2}
        />
        <FormInput
          label="Phán quyết / Bản án"
          value={formData.verdict}
          onChange={(v) => update("verdict", v)}
          placeholder="Kết quả phán quyết tòa án"
        />
        <FormInput
          label="Mức án"
          value={formData.sentence}
          onChange={(v) => update("sentence", v)}
          placeholder="VD: 5 năm tù giam"
        />
        {/* PR-M2 — field-parity: tội danh khác (multi) + ghi chú tự do */}
        <FormInput
          label="Tội danh khác (mã, cách nhau dấu phẩy)"
          value={formData.toiDanhKhacIds.join(", ")}
          onChange={(v) =>
            setFormData((prev) => ({
              ...prev,
              toiDanhKhacIds: v
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            }))
          }
          placeholder="VD: D173, D174"
        />
      </div>
    </Card>
  );
}

/** Một mục con ĐÃ CÓ của vụ án, dạng hiển thị gọn (chỉ xem). */
export interface MucDaCo {
  id: string;
  chinh: string;
  phu?: string;
}

/**
 * Form SỬA: bảng của tab mục con chỉ chứa mục THÊM MỚI trong lần sửa này — máy chủ ghi các mục gửi lên là mục
 * THÊM (PUT /cases/:id, 19/09/2026). Mục ĐÃ CÓ hiện ở danh sách chỉ-xem ngay trên bảng: rà mã độc lập 19/09/2026
 * chỉ ra bản đầu bảo cán bộ "xem ở trang chi tiết", mà trang ấy không có vật chứng và không hiện nhân chứng — tìm
 * không thấy thì cán bộ nhập lại, sinh bản ghi TRÙNG.
 */
/** `mucDaCo`: `undefined` = đang tải; `null` = tải hỏng; mảng = kết quả (có thể rỗng). */
function MucConKhiSua({ loai, mucDaCo }: { loai: string; mucDaCo?: MucDaCo[] | null }) {
  return (
    <div className="mx-4 mt-3 space-y-2">
      <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2" data-testid="muc-da-co">
        <p className="text-sm font-medium text-slate-700">
          Đã có trong vụ án{Array.isArray(mucDaCo) ? ` (${mucDaCo.length})` : ""}
        </p>
        {mucDaCo === undefined ? (
          <p className="mt-1 text-sm text-slate-500">Đang tải…</p>
        ) : mucDaCo === null ? (
          <p className="mt-1 text-sm text-red-700">
            Không tải được danh sách {loai} đã có. Tải lại trang trước khi thêm để tránh nhập trùng.
          </p>
        ) : mucDaCo.length > 0 ? (
          <ul className="mt-1 space-y-0.5 text-sm text-slate-700">
            {mucDaCo.map((m) => (
              <li key={m.id}>
                {m.chinh}
                {m.phu ? <span className="text-slate-500"> — {m.phu}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-slate-500">Vụ án chưa có {loai} nào.</p>
        )}
      </div>
      <p
        className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900"
        data-testid="ghi-chu-muc-them-moi"
      >
        Bảng dưới chỉ gồm {loai} thêm mới trong lần sửa này, sẽ được lưu khi bấm Lưu. {loai[0].toUpperCase()}
        {loai.slice(1)} đã có liệt kê ở trên, không cần nhập lại.
      </p>
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// Tab 4: ĐTBS
// ═════════════════════════════════════════════════════════════════════════════

function TabSubjectsBoSung({
  subjects,
  onAdd,
  onEdit,
  onDelete,
  cheDoSua,
  mucDaCo,
}: {
  subjects: Subject[];
  onAdd: () => void;
  onEdit: (subject: Subject) => void;
  onDelete: (id: string) => void;
  /** Form đang SỬA vụ án có sẵn → bảng chỉ là mục thêm mới. */
  cheDoSua?: boolean;
  /** Mục đã có của vụ án (chỉ xem) — hiện khi `cheDoSua`. `null` = tải hỏng. */
  mucDaCo?: MucDaCo[] | null;
}) {
  const columns: ColumnDef<Subject>[] = [
    {
      key: "type",
      header: "Loại đối tượng",
      render: (item) => (
        <StatusBadge
          label={item.type}
          color={SUBJECT_TYPE_COLORS[item.type] || "bg-slate-100 text-slate-700"}
        />
      ),
    },
    { key: "name", header: "Họ và tên", cellClassName: "px-4 py-3 text-sm text-slate-800 font-medium" },
    { key: "idNumber", header: "CCCD/CMND" },
    { key: "dateOfBirth", header: "Ngày sinh" },
    { key: "address", header: "Địa chỉ", cellClassName: "px-4 py-3 text-sm text-slate-700 max-w-xs truncate" },
    { key: "phone", header: "SĐT" },
    {
      key: "actions",
      header: "Thao tác",
      width: "w-24",
      render: (item) => (
        <ActionButtons
          onEdit={() => onEdit(item)}
          onDelete={() => onDelete(item.id)}
        />
      ),
    },
  ];

  return (
    <Card data-testid="tab-subjects-bo-sung">
      <CardHeader
        title="Đối tượng, Bị can, Bị hại, Luật sư"
        actions={
          <button
            onClick={onAdd}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
            data-testid="btn-add-subject"
          >
            <Plus className="w-4 h-4" />
            Thêm đối tượng
          </button>
        }
      />
      {cheDoSua && <MucConKhiSua loai="đối tượng" mucDaCo={mucDaCo} />}
      <DataTable
        columns={columns}
        data={subjects}
        rowKey={(s) => s.id}
        emptyState={
          <EmptyState
            icon={Users}
            message="Chưa có đối tượng nào"
            subMessage='Nhấn "Thêm đối tượng" để bắt đầu'
          />
        }
      />
    </Card>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// Tab 5: Vụ việc TĐC
// ═════════════════════════════════════════════════════════════════════════════

function TabIncidentTDCBoSung({ formData, setFormData, errors, setErrors }: TabProps) {
  const update = useFieldUpdater(formData, setFormData, errors, setErrors);

  return (
    <Card data-testid="tab-incident-tdc-bo-sung">
      <CardHeader title="Vụ việc – Tố giác, Tin báo tội phạm" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormInput
          label="Mã vụ việc TĐC"
          icon={<Hash className="w-4 h-4" />}
          value={formData.tdcIncidentCode}
          onChange={(v) => update("tdcIncidentCode", v)}
          placeholder="TDC-VV-2026-001"
        />
        <FKSelect
          label="Nguồn tiếp nhận"
          value={formData.tdcSource}
          onChange={(v) => update("tdcSource", v)}
          directoryType="TDC_SOURCE"
          placeholder="-- Chọn nguồn --"
          canCreate={false}
        />
        <FormInput
          label="Ngày tiếp nhận"
          type="date"
          icon={<Calendar className="w-4 h-4" />}
          value={formData.tdcReceiveDate}
          onChange={(v) => update("tdcReceiveDate", v)}
        />
        <FormInput
          label="Ngày chuyển xử lý"
          type="date"
          icon={<Calendar className="w-4 h-4" />}
          value={formData.tdcTransferDate}
          onChange={(v) => update("tdcTransferDate", v)}
        />
        <FormTextarea
          label="Nội dung tố giác / tin báo"
          value={formData.tdcContent}
          onChange={(v) => update("tdcContent", v)}
          placeholder="Nội dung chi tiết tố giác hoặc tin báo tội phạm..."
          rows={5}
          colSpan={2}
        />
        <FormTextarea
          label="Kết quả xử lý"
          value={formData.tdcResult}
          onChange={(v) => update("tdcResult", v)}
          placeholder="Kết quả xử lý ban đầu..."
          rows={3}
          colSpan={2}
        />
      </div>
    </Card>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// Tab 6: Vụ án TĐC
// ═════════════════════════════════════════════════════════════════════════════

function TabCaseTDCBoSung({ formData, setFormData, errors, setErrors }: TabProps) {
  const update = useFieldUpdater(formData, setFormData, errors, setErrors);

  return (
    <Card data-testid="tab-case-tdc-bo-sung">
      <CardHeader title="Vụ án từ Tố giác, Tin báo tội phạm" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormInput
          label="Mã vụ án TĐC"
          icon={<Hash className="w-4 h-4" />}
          value={formData.tdcCaseCode}
          onChange={(v) => update("tdcCaseCode", v)}
          placeholder="TDC-VA-2026-001"
        />
        <FKSelect
          label="Loại vụ án TĐC"
          value={formData.tdcCaseType}
          onChange={(v) => update("tdcCaseType", v)}
          directoryType="TDC_CASE_TYPE"
          placeholder="-- Chọn loại --"
          canCreate={false}
        />
        <FormInput
          label="Ngày kết thúc"
          type="date"
          icon={<Calendar className="w-4 h-4" />}
          value={formData.tdcClosedDate}
          onChange={(v) => update("tdcClosedDate", v)}
        />
        <FormTextarea
          label="Kết quả xử lý"
          value={formData.tdcProcessingResult}
          onChange={(v) => update("tdcProcessingResult", v)}
          placeholder="Kết quả xử lý vụ án TĐC..."
          rows={5}
          colSpan={2}
        />
      </div>

      {/* 27/08/2026: gỡ khối "Tạm đình chỉ & phục hồi điều tra vụ án" viết tay.
          Cả 8 ô của nó — số/ngày QĐ tạm đình chỉ, lý do, ngày hết thời hiệu, số/ngày QĐ phục
          hồi, hai ô khắc phục — đều đã nằm trong bố cục hệ cũ, ĐÚNG nhãn và ĐÚNG chỗ, và ô
          "Lý do tạm đình chỉ" ở đó cũng là chọn-nhiều theo danh mục động. Hai ô cho một cột
          chỉ làm cán bộ phải đoán nên gõ ở ô nào. */}
    </Card>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// Tab 7: Vật chứng
// ═════════════════════════════════════════════════════════════════════════════

function TabEvidenceBoSung({
  evidences,
  onAdd,
  onEdit,
  onDelete,
  cheDoSua,
  mucDaCo,
}: {
  evidences: Evidence[];
  onAdd: () => void;
  onEdit: (evidence: Evidence) => void;
  onDelete: (id: string) => void;
  /** Form đang SỬA vụ án có sẵn → bảng chỉ là mục thêm mới. */
  cheDoSua?: boolean;
  /** Mục đã có của vụ án (chỉ xem) — hiện khi `cheDoSua`. `null` = tải hỏng. */
  mucDaCo?: MucDaCo[] | null;
}) {
  const columns: ColumnDef<Evidence>[] = [
    { key: "code", header: "Mã VC", cellClassName: "px-4 py-3 text-sm font-medium text-blue-600" },
    { key: "name", header: "Tên vật chứng", cellClassName: "px-4 py-3 text-sm text-slate-800 font-medium" },
    { key: "description", header: "Mô tả", cellClassName: "px-4 py-3 text-sm text-slate-700 max-w-xs truncate" },
    {
      key: "quantity",
      header: "Số lượng",
      render: (item) => <>{item.quantity} {item.unit}</>,
    },
    { key: "storageLocation", header: "Nơi lưu trữ" },
    {
      key: "status",
      header: "Trạng thái",
      render: (item) => <StatusBadge label={item.status} color="green" />,
    },
    {
      key: "actions",
      header: "Thao tác",
      width: "w-24",
      render: (item) => (
        <ActionButtons
          onEdit={() => onEdit(item)}
          onDelete={() => onDelete(item.id)}
        />
      ),
    },
  ];

  return (
    <Card data-testid="tab-evidence-bo-sung">
      <CardHeader
        title="Danh sách vật chứng"
        actions={
          <button
            onClick={onAdd}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
            data-testid="btn-add-evidence"
          >
            <Plus className="w-4 h-4" />
            Thêm vật chứng
          </button>
        }
      />
      {cheDoSua && <MucConKhiSua loai="vật chứng" mucDaCo={mucDaCo} />}
      <DataTable
        columns={columns}
        data={evidences}
        rowKey={(e) => e.id}
        emptyState={
          <EmptyState
            icon={Package}
            message="Chưa có vật chứng nào"
            subMessage='Nhấn "Thêm vật chứng" để bắt đầu'
          />
        }
      />
    </Card>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// Tab 8: Hồ sơ nghiệp vụ — upload/download tài liệu thật qua API
// ═════════════════════════════════════════════════════════════════════════════

// v0.52 Cycle 8 — TabBusinessFiles is now a thin wrapper around EntityDocumentsTab.
// All upload/list/download logic moved to components/documents/EntityDocumentsTab.tsx
// for reuse by Petition + Incident tabs.
export function TabBusinessFiles({ caseId, chiXem }: { caseId?: string; chiXem?: boolean }) {
  return <EntityDocumentsTab entityKind="case" entityId={caseId} chiXem={chiXem} />;
}

// ═════════════════════════════════════════════════════════════════════════════
// Tab 9: Thống kê 48 trường – full implementation từ Refs
// ═════════════════════════════════════════════════════════════════════════════

// Helper input nhỏ cho case_statistics (text/date/number/bool).
const CS_LABEL = "block text-xs font-medium text-slate-600 mb-1";
const CS_INPUT = "w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500";
function CSText({ label, v, on, t }: { label: string; v: string; on: (x: string) => void; t: string }) {
  return (<div><label className={CS_LABEL}>{label}</label><input type="text" value={v} onChange={(e) => on(e.target.value)} className={CS_INPUT} data-testid={t} /></div>);
}
function CSNum({ label, v, on, t }: { label: string; v: string; on: (x: string) => void; t: string }) {
  return (<div><label className={CS_LABEL}>{label}</label><input type="number" min={0} value={v} onChange={(e) => on(e.target.value)} className={CS_INPUT} data-testid={t} /></div>);
}
function CSDate({ label, v, on, t }: { label: string; v: string; on: (x: string) => void; t: string }) {
  return (<div><label className={CS_LABEL}>{label}</label><input type="date" value={v} onChange={(e) => on(e.target.value)} className={CS_INPUT} data-testid={t} /></div>);
}
function CSBool({ label, v, on, t }: { label: string; v: boolean; on: (x: boolean) => void; t: string }) {
  return (<label className="flex items-center gap-2 text-sm text-slate-700 mt-5"><input type="checkbox" checked={v} onChange={(e) => on(e.target.checked)} className="w-4 h-4" data-testid={t} />{label}</label>);
}

function TabStatisticsBoSung({ formData, setFormData }: TabProps) {
  const update = (field: keyof typeof formData, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };
  // Cập nhật field nested trong case_statistics (hybrid).
  const cs = formData.statistic;
  const updateStat = (field: keyof typeof cs, value: string | boolean | null) => {
    setFormData((prev) => ({
      ...confirmCaseFallback(prev, `statistic.${field}`),
      statistic: { ...prev.statistic, [field]: value },
      ...(field === "soTienBiThietHai" && typeof value === "string" && { damageAmount: value }),
    }));
  };

  const filledCount = [
    "stat_sourceType","stat_sourceOrigin","stat_informantType","stat_receiveMethod",
    "stat_urgencyLevel","stat_reportingUnit","stat_incidentDate","stat_incidentTime",
    "stat_incidentProvince","stat_incidentDistrict","stat_incidentWard","stat_initialClassification",
    "stat_primaryCrime","stat_secondaryCrime","stat_crimeField","stat_crimeMethod",
    "stat_damageAmount","stat_recoveredAmount","stat_victimCount","stat_deathCount",
    "stat_injuryCount","stat_propertyDamage","stat_organizedCrime","stat_repeatOffender",
    "stat_suspectCount","stat_suspectArrested","stat_suspectDetained","stat_suspectGender",
    "stat_suspectAge","stat_suspectEthnicity","stat_suspectNationality","stat_suspectOccupation",
    "stat_suspectEducation","stat_suspectCriminalRecord","stat_suspectDrugRelated","stat_suspectWeaponUsed",
    "stat_processingStatus","stat_investigationResult","stat_prosecutionResult","stat_trialResult",
    "stat_sentencingResult","stat_closedDate","stat_processingDays","stat_evidenceCollected",
    "stat_witnessCount","stat_propertySeized","stat_caseTransferred","stat_reportSubmitted",
  ].filter((k) => (formData as unknown as Record<string, string>)[k] !== "").length;

  const pct = Math.round((filledCount / 48) * 100);

  const sel = (className = "") =>
    `w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white text-sm ${className}`;
  const inp = (className = "") =>
    `w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm ${className}`;
  return (
    <div className="space-y-6" data-testid="tab-statistics-bo-sung">
      {/* Warning */}
      <div className="bg-amber-50 border-2 border-amber-400 rounded-lg p-4 flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-bold text-amber-900 mb-1">Lưu ý quan trọng</p>
          <p className="text-sm text-amber-800">
            Các trường này dùng để báo cáo lên cấp trên theo quy định Bộ Công an. Vui lòng điền đầy đủ, chính xác.
          </p>
        </div>
      </div>

      {/* Progress */}
      <div className="bg-white rounded-lg border border-slate-200 p-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="text-sm font-medium text-slate-700">Tiến độ hoàn thành</p>
            <p className="text-xs text-slate-500 mt-0.5">Đã điền {filledCount}/48 trường</p>
          </div>
          <p className="text-2xl font-bold text-blue-600">{pct}%</p>
        </div>
        <div className="w-full bg-slate-200 rounded-full h-3 overflow-hidden">
          <div className="bg-blue-600 h-full transition-all duration-300 rounded-full" style={{ width: `${pct}%` }} />
        </div>
      </div>

      {/* Nhóm 1 */}
      <div className="bg-white rounded-lg border border-slate-200 p-6">
        <h4 className="text-base font-bold text-slate-800 mb-4 flex items-center gap-2 pb-3 border-b border-slate-200">
          <Radio className="w-5 h-5 text-blue-600" />
          Nhóm 1: Chỉ tiêu nguồn tin (12 trường)
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Loại nguồn tin <span className="text-red-500">*</span></label>
            <select value={formData.stat_sourceType} onChange={(e) => update("stat_sourceType", e.target.value)} className={sel()} data-testid="stat-sourceType">
              <option value="">-- Chọn loại --</option>
              <option value="denunciation">Tố giác tội phạm</option>
              <option value="complaint">Khiếu nại</option>
              <option value="report">Báo cáo</option>
              <option value="discovery">Phát hiện qua công tác</option>
              <option value="informant">Nguồn tin mật</option>
              <option value="other">Khác</option>
            </select>

          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Nguồn gốc</label>
            <select value={formData.stat_sourceOrigin} onChange={(e) => update("stat_sourceOrigin", e.target.value)} className={sel()}>
              <option value="">-- Chọn nguồn gốc --</option>
              <option value="citizen">Công dân</option>
              <option value="agency">Cơ quan nhà nước</option>
              <option value="organization">Tổ chức</option>
              <option value="police">Lực lượng công an</option>
              <option value="anonymous">Ẩn danh</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Loại người báo tin</label>
            <select value={formData.stat_informantType} onChange={(e) => update("stat_informantType", e.target.value)} className={sel()}>
              <option value="">-- Chọn loại --</option>
              <option value="victim">Bị hại</option>
              <option value="witness">Người chứng kiến</option>
              <option value="relative">Người thân</option>
              <option value="informant">Người cung cấp tin</option>
              <option value="other">Khác</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Hình thức tiếp nhận</label>
            <select value={formData.stat_receiveMethod} onChange={(e) => update("stat_receiveMethod", e.target.value)} className={sel()}>
              <option value="">-- Chọn hình thức --</option>
              <option value="direct">Trực tiếp</option>
              <option value="phone">Điện thoại</option>
              <option value="mail">Thư tín</option>
              <option value="email">Email</option>
              <option value="online">Trực tuyến</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Mức độ khẩn</label>
            <select value={formData.stat_urgencyLevel} onChange={(e) => update("stat_urgencyLevel", e.target.value)} className={sel()}>
              <option value="">-- Chọn mức độ --</option>
              <option value="normal">Bình thường</option>
              <option value="urgent">Khẩn</option>
              <option value="very-urgent">Thượng khẩn</option>
              <option value="emergency">Hỏa tốc</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Đơn vị tiếp báo</label>
            <input value={formData.stat_reportingUnit} onChange={(e) => update("stat_reportingUnit", e.target.value)} placeholder="Tên đơn vị..." className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Ngày xảy ra vụ việc</label>
            <input type="date" value={formData.stat_incidentDate} onChange={(e) => update("stat_incidentDate", e.target.value)} className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Giờ xảy ra</label>
            <input type="time" value={formData.stat_incidentTime} onChange={(e) => update("stat_incidentTime", e.target.value)} className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Tỉnh/TP</label>
            <input value={formData.stat_incidentProvince} onChange={(e) => update("stat_incidentProvince", e.target.value)} placeholder="TP. Hồ Chí Minh" className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Quận/Huyện</label>
            <input value={formData.stat_incidentDistrict} onChange={(e) => update("stat_incidentDistrict", e.target.value)} placeholder="Quận 1" className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Phường/Xã</label>
            <input value={formData.stat_incidentWard} onChange={(e) => update("stat_incidentWard", e.target.value)} placeholder="Phường 1" className={inp()} />
          </div>
          <div>
            <FKSelect label="Phân loại ban đầu" masterClassType="07" value={formData.stat_initialClassification} onChange={(v) => update("stat_initialClassification", v)} placeholder="-- Chọn phân loại --" />
          </div>
        </div>
      </div>

      {/* Nhóm 2 */}
      <div className="bg-white rounded-lg border border-slate-200 p-6">
        <h4 className="text-base font-bold text-slate-800 mb-4 flex items-center gap-2 pb-3 border-b border-slate-200">
          <Scale className="w-5 h-5 text-red-600" />
          Nhóm 2: Chỉ tiêu tội phạm (12 trường)
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <FKSelect label="Tội danh chính" required directoryType="CRIME" value={formData.stat_primaryCrime} onChange={(v) => update("stat_primaryCrime", v)} placeholder="-- Chọn tội danh --" testId="stat-primaryCrime" />
          </div>
          <div>
            <FKSelect label="Tội danh phụ" directoryType="CRIME" value={formData.stat_secondaryCrime} onChange={(v) => update("stat_secondaryCrime", v)} placeholder="-- Chọn tội danh phụ --" />
          </div>
          <div>
            <FKSelect label="Lĩnh vực" masterClassType="07" value={formData.stat_crimeField} onChange={(v) => update("stat_crimeField", v)} placeholder="-- Chọn lĩnh vực --" />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Phương thức thủ đoạn</label>
            <input value={formData.stat_crimeMethod} onChange={(e) => update("stat_crimeMethod", e.target.value)} placeholder="Mô tả phương thức..." className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Thiệt hại (VNĐ)</label>
            <CurrencyInput value={formData.stat_damageAmount} onValueChange={(v) => update("stat_damageAmount", v)} placeholder="0 ₫" className={inp()} data-testid="stat-damageAmount" />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Đã thu hồi (VNĐ)</label>
            <CurrencyInput value={formData.stat_recoveredAmount} onValueChange={(v) => update("stat_recoveredAmount", v)} placeholder="0 ₫" className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Số bị hại</label>
            <IntegerInput value={formData.stat_victimCount} onValueChange={(v) => update("stat_victimCount", v)} placeholder="0" className={inp()} data-testid="stat-victimCount" />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Số người chết</label>
            <IntegerInput value={formData.stat_deathCount} onValueChange={(v) => update("stat_deathCount", v)} placeholder="0" className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Số người bị thương</label>
            <IntegerInput value={formData.stat_injuryCount} onValueChange={(v) => update("stat_injuryCount", v)} placeholder="0" className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Thiệt hại tài sản</label>
            <input value={formData.stat_propertyDamage} onChange={(e) => update("stat_propertyDamage", e.target.value)} placeholder="Mô tả thiệt hại..." className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Tội phạm có tổ chức</label>
            <select value={formData.stat_organizedCrime} onChange={(e) => update("stat_organizedCrime", e.target.value)} className={sel()}>
              <option value="">-- Chọn --</option><option value="yes">Có</option><option value="no">Không</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Tái phạm</label>
            <select value={formData.stat_repeatOffender} onChange={(e) => update("stat_repeatOffender", e.target.value)} className={sel()}>
              <option value="">-- Chọn --</option><option value="yes">Có</option><option value="no">Không</option>
            </select>
          </div>
        </div>
      </div>

      {/* Nhóm 3 */}
      <div className="bg-white rounded-lg border border-slate-200 p-6">
        <h4 className="text-base font-bold text-slate-800 mb-4 flex items-center gap-2 pb-3 border-b border-slate-200">
          <Users className="w-5 h-5 text-green-600" />
          Nhóm 3: Chỉ tiêu đối tượng (12 trường)
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { field: "stat_suspectCount", label: "Số đối tượng", placeholder: "0" },
            { field: "stat_suspectArrested", label: "Đã bắt giữ", placeholder: "0" },
            { field: "stat_suspectDetained", label: "Đã tạm giam", placeholder: "0" },
          ].map(({ field, label, placeholder }) => (
            <div key={field}>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">{label}</label>
              <IntegerInput value={(formData as unknown as Record<string, string>)[field]} onValueChange={(v) => update(field as keyof typeof formData, v)} placeholder={placeholder} className={inp()} />
            </div>
          ))}
          <div>
            <FKSelect label="Giới tính" masterClassType="00" value={formData.stat_suspectGender} onChange={(v) => update("stat_suspectGender", v)} placeholder="-- Chọn --" />
          </div>
          <div>
            <FKSelect label="Độ tuổi" masterClassType="04" value={formData.stat_suspectAge} onChange={(v) => update("stat_suspectAge", v)} placeholder="-- Chọn --" />
          </div>
          {[
            { field: "stat_suspectEthnicity", label: "Dân tộc", placeholder: "Kinh" },
            { field: "stat_suspectNationality", label: "Quốc tịch", placeholder: "Việt Nam" },
            { field: "stat_suspectOccupation", label: "Nghề nghiệp", placeholder: "Nghề nghiệp..." },
          ].map(({ field, label, placeholder }) => (
            <div key={field}>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">{label}</label>
              <input value={(formData as unknown as Record<string, string>)[field]} onChange={(e) => update(field as keyof typeof formData, e.target.value)} placeholder={placeholder} className={inp()} />
            </div>
          ))}
          <div>
            <FKSelect label="Trình độ học vấn" masterClassType="05" value={formData.stat_suspectEducation} onChange={(v) => update("stat_suspectEducation", v)} placeholder="-- Chọn --" />
          </div>
          {[
            { field: "stat_suspectCriminalRecord", label: "Tiền án tiền sự" },
            { field: "stat_suspectDrugRelated", label: "Liên quan ma túy" },
            { field: "stat_suspectWeaponUsed", label: "Sử dụng vũ khí" },
          ].map(({ field, label }) => (
            <div key={field}>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">{label}</label>
              <select value={(formData as unknown as Record<string, string>)[field]} onChange={(e) => update(field as keyof typeof formData, e.target.value)} className={sel()}>
                <option value="">-- Chọn --</option><option value="yes">Có</option><option value="no">Không</option>
              </select>
            </div>
          ))}
        </div>
      </div>

      {/* Nhóm 4 */}
      <div className="bg-white rounded-lg border border-slate-200 p-6">
        <h4 className="text-base font-bold text-slate-800 mb-4 flex items-center gap-2 pb-3 border-b border-slate-200">
          <CheckCircle className="w-5 h-5 text-purple-600" />
          Nhóm 4: Chỉ tiêu kết quả (12 trường)
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Trạng thái xử lý</label>
            <select value={formData.stat_processingStatus} onChange={(e) => update("stat_processingStatus", e.target.value)} className={sel()}>
              <option value="">-- Chọn --</option>
              <option value="investigating">Đang điều tra</option>
              <option value="prosecuting">Đang truy tố</option>
              <option value="trial">Đang xét xử</option>
              <option value="closed">Đã kết thúc</option>
              <option value="suspended">Tạm đình chỉ</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Kết quả điều tra</label>
            <select value={formData.stat_investigationResult} onChange={(e) => update("stat_investigationResult", e.target.value)} className={sel()}>
              <option value="">-- Chọn --</option>
              <option value="completed">Hoàn thành</option><option value="incomplete">Chưa hoàn thành</option><option value="suspended">Đình chỉ</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Kết quả truy tố</label>
            <select value={formData.stat_prosecutionResult} onChange={(e) => update("stat_prosecutionResult", e.target.value)} className={sel()}>
              <option value="">-- Chọn --</option>
              <option value="prosecuted">Đã truy tố</option><option value="not-prosecuted">Không truy tố</option><option value="pending">Đang xem xét</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Kết quả xét xử</label>
            <select value={formData.stat_trialResult} onChange={(e) => update("stat_trialResult", e.target.value)} className={sel()}>
              <option value="">-- Chọn --</option>
              <option value="convicted">Kết án</option><option value="acquitted">Tuyên trắng án</option><option value="pending">Chưa xét xử</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Mức án</label>
            <input value={formData.stat_sentencingResult} onChange={(e) => update("stat_sentencingResult", e.target.value)} placeholder="VD: 5 năm tù" className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Ngày kết thúc</label>
            <input type="date" value={formData.stat_closedDate} onChange={(e) => update("stat_closedDate", e.target.value)} className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Số ngày xử lý</label>
            <IntegerInput value={formData.stat_processingDays} onValueChange={(v) => update("stat_processingDays", v)} placeholder="0" className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Chứng cứ thu thập</label>
            <IntegerInput value={formData.stat_evidenceCollected} onValueChange={(v) => update("stat_evidenceCollected", v)} placeholder="Số lượng" className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Số nhân chứng</label>
            <IntegerInput value={formData.stat_witnessCount} onValueChange={(v) => update("stat_witnessCount", v)} placeholder="0" className={inp()} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Tài sản thu giữ</label>
            <input value={formData.stat_propertySeized} onChange={(e) => update("stat_propertySeized", e.target.value)} placeholder="Mô tả tài sản..." className={inp()} />
          </div>
          {[
            { field: "stat_caseTransferred", label: "Chuyển vụ án" },
            { field: "stat_reportSubmitted", label: "Đã báo cáo" },
          ].map(({ field, label }) => (
            <div key={field}>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">{label}</label>
              <select value={(formData as unknown as Record<string, string>)[field]} onChange={(e) => update(field as keyof typeof formData, e.target.value)} className={sel()}>
                <option value="">-- Chọn --</option><option value="yes">Có</option><option value="no">Không</option>
              </select>
            </div>
          ))}
        </div>
      </div>

      {/* Footer save */}
      {/* ── Thống kê mở rộng (hybrid — lưu bảng case_statistics, query được cho KPI) ── */}
      <details className="bg-white rounded-lg border border-slate-200" data-testid="cs-section">
        <summary className="px-4 py-3 font-semibold text-slate-800 cursor-pointer">
          Thống kê mở rộng (báo cáo) — ghi âm/ghi hình, VPHC, vũ khí, mốc thời gian, hồ sơ nghiệp vụ
        </summary>
        <div className="p-4 space-y-5">
          {/* Hồ sơ nghiệp vụ */}
          <fieldset>
            <legend className="text-sm font-medium text-slate-700 mb-2">Hồ sơ nghiệp vụ</legend>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <CSText label="Số đăng ký hồ sơ" v={cs.soDangKyHoSo} on={(x)=>updateStat("soDangKyHoSo",x)} t="cs-soDangKyHoSo" />
              <CSDate label="Ngày đăng ký hồ sơ" v={cs.ngayDangKyHoSo} on={(x)=>updateStat("ngayDangKyHoSo",x)} t="cs-ngayDangKyHoSo" />
              <CSText label="Số hồ sơ lưu" v={cs.hoSoLuu} on={(x)=>updateStat("hoSoLuu",x)} t="cs-hoSoLuu" />
              <CSDate label="Ngày nộp lưu hồ sơ" v={cs.ngayNopLuuHoSo} on={(x)=>updateStat("ngayNopLuuHoSo",x)} t="cs-ngayNopLuuHoSo" />
              <CSText label="Đơn vị bảo quản hồ sơ" v={cs.donViBaoQuanHoSo} on={(x)=>updateStat("donViBaoQuanHoSo",x)} t="cs-donViBaoQuanHoSo" />
            </div>
          </fieldset>
          {/* Ghi âm, ghi hình */}
          <fieldset>
            <legend className="text-sm font-medium text-slate-700 mb-2">Ghi âm, ghi hình</legend>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <CSBool label="Có ghi âm/ghi hình" v={cs.coGhiAmGhiHinh} on={(x)=>updateStat("coGhiAmGhiHinh",x)} t="cs-coGhiAmGhiHinh" />
              <CSNum label="Tổng BB ghi lời khai" v={cs.tongSoBienBanGhiLoiKhai} on={(x)=>updateStat("tongSoBienBanGhiLoiKhai",x)} t="cs-tongSoBienBanGhiLoiKhai" />
              <CSNum label="BB ghi lời khai có ghi âm/hình" v={cs.soBienBanGhiLoiKhaiCoGhiAm} on={(x)=>updateStat("soBienBanGhiLoiKhaiCoGhiAm",x)} t="cs-soBienBanGhiLoiKhaiCoGhiAm" />
              <CSBool label="Vụ án có ghi âm/ghi hình" v={cs.laVuAnGhiAmGhiHinh} on={(x)=>updateStat("laVuAnGhiAmGhiHinh",x)} t="cs-laVuAnGhiAmGhiHinh" />
              <CSNum label="Tổng BB hỏi cung bị can" v={cs.tongSoBienBanHoiCung} on={(x)=>updateStat("tongSoBienBanHoiCung",x)} t="cs-tongSoBienBanHoiCung" />
              <CSNum label="BB hỏi cung có ghi âm/hình" v={cs.tongSoBienBanHoiCungCoGhiAm} on={(x)=>updateStat("tongSoBienBanHoiCungCoGhiAm",x)} t="cs-tongSoBienBanHoiCungCoGhiAm" />
              <CSNum label="Số bị can có ghi âm/hình" v={cs.soBiCanCoGhiAm} on={(x)=>updateStat("soBiCanCoGhiAm",x)} t="cs-soBiCanCoGhiAm" />
              <CSBool label="VKS yêu cầu ghi âm/hình" v={cs.vksYeuCauGhiAm} on={(x)=>updateStat("vksYeuCauGhiAm",x)} t="cs-vksYeuCauGhiAm" />
              <CSNum label="Số bị can VKS yêu cầu" v={cs.soBiCanVksYeuCauGhiAm} on={(x)=>updateStat("soBiCanVksYeuCauGhiAm",x)} t="cs-soBiCanVksYeuCauGhiAm" />
            </div>
          </fieldset>
          {/* VPHC */}
          <fieldset>
            <legend className="text-sm font-medium text-slate-700 mb-2">Vi phạm hành chính</legend>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <CSBool label="Có VPHC" v={cs.coVPHC} on={(x)=>updateStat("coVPHC",x)} t="cs-coVPHC" />
              <CSNum label="Số đối tượng VPHC" v={cs.soDoiTuongVPHC} on={(x)=>updateStat("soDoiTuongVPHC",x)} t="cs-soDoiTuongVPHC" />
              <CSNum label="Số người bị phạt tiền" v={cs.soNguoiBiPhatTien} on={(x)=>updateStat("soNguoiBiPhatTien",x)} t="cs-soNguoiBiPhatTien" />
              <CSNum label="Tổng tiền phạt HC (triệu)" v={cs.tongTienPhatHanhChinh} on={(x)=>updateStat("tongTienPhatHanhChinh",x)} t="cs-tongTienPhatHanhChinh" />
            </div>
          </fieldset>
          {/* Đối tượng / vũ khí / băng nhóm */}
          <fieldset>
            <legend className="text-sm font-medium text-slate-700 mb-2">Đối tượng / vũ khí / băng nhóm</legend>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <CSNum label="Tổng số đối tượng" v={cs.soDoiTuong} on={(x)=>updateStat("soDoiTuong",x)} t="cs-soDoiTuong" />
              <CSNum label="Số đối tượng đã bắt" v={cs.soDoiTuongDaBat} on={(x)=>updateStat("soDoiTuongDaBat",x)} t="cs-soDoiTuongDaBat" />
              <CSNum label="Số ĐT bị bắt vụ án khác" v={cs.soDoiTuongBiBatVuAnKhac} on={(x)=>updateStat("soDoiTuongBiBatVuAnKhac",x)} t="cs-soDoiTuongBiBatVuAnKhac" />
              <CSNum label="Điều tra mở rộng (số vụ)" v={cs.dieuTraMoRong} on={(x)=>updateStat("dieuTraMoRong",x)} t="cs-dieuTraMoRong" />
              <CSText label="Sử dụng vũ khí nóng" v={cs.suDungVuKhiNong} on={(x)=>updateStat("suDungVuKhiNong",x)} t="cs-suDungVuKhiNong" />
              <CSBool label="Có băng nhóm" v={cs.coBangNhom} on={(x)=>updateStat("coBangNhom",x)} t="cs-coBangNhom" />
              <CSNum label="Số lượng băng nhóm" v={cs.soBangNhom} on={(x)=>updateStat("soBangNhom",x)} t="cs-soBangNhom" />
              <CSNum label="Số băng nhóm bắt được" v={cs.soBangNhomBatDuoc} on={(x)=>updateStat("soBangNhomBatDuoc",x)} t="cs-soBangNhomBatDuoc" />
              <CSNum label="Số súng thu hồi" v={cs.soSungThuHoi} on={(x)=>updateStat("soSungThuHoi",x)} t="cs-soSungThuHoi" />
              <CSNum label="Số thuốc nổ thu hồi" v={cs.soThuocNoThuHoi} on={(x)=>updateStat("soThuocNoThuHoi",x)} t="cs-soThuocNoThuHoi" />
              <CSNum label="Số ĐT sưu tra/hiềm nghi" v={cs.soDoiTuongSuuTraHiemNghi} on={(x)=>updateStat("soDoiTuongSuuTraHiemNghi",x)} t="cs-soDoiTuongSuuTraHiemNghi" />
            </div>
          </fieldset>
          {/* Bị hại, thiệt hại, xét xử — field-parity hệ thống cũ */}
          <fieldset>
            <legend className="text-sm font-medium text-slate-700 mb-2">Bị hại &amp; Thiệt hại</legend>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <CSNum label="Số lượng bị hại" v={cs.soLuongBiHai} on={(x)=>updateStat("soLuongBiHai",x)} t="cs-soLuongBiHai" />
              <CSNum label="Số người bị thương" v={cs.soNguoiBiThuong} on={(x)=>updateStat("soNguoiBiThuong",x)} t="cs-soNguoiBiThuong" />
              <CSNum label="Số lượng người chết" v={cs.soLuongNguoiChet} on={(x)=>updateStat("soLuongNguoiChet",x)} t="cs-soLuongNguoiChet" />
              <CSNum label="Tiền bị thiệt hại (VNĐ)" v={cs.soTienBiThietHai} on={(x)=>updateStat("soTienBiThietHai",x)} t="cs-soTienBiThietHai" />
              <CSNum label="Tiền thu hồi (VNĐ)" v={cs.soTienThuHoi} on={(x)=>updateStat("soTienThuHoi",x)} t="cs-soTienThuHoi" />
              <CSBool label="Vụ án đã được xét xử" v={cs.vuAnDaDuocXetXu} on={(x)=>updateStat("vuAnDaDuocXetXu",x)} t="cs-vuAnDaDuocXetXu" />
              <CaseNullableBooleanField label="Ghi âm-ghi hình đã được xét xử" value={cs.ghiAmGhiHinhDaDuocXetXu} onChange={(x)=>updateStat("ghiAmGhiHinhDaDuocXetXu",x)} testId="cs-ghiAmGhiHinhDaDuocXetXu" />
              <CaseNullableBooleanField label="Có sử dụng KQ ghi âm trong xét xử" value={cs.coSuDungKQGhiAmTrongXetXu} onChange={(x)=>updateStat("coSuDungKQGhiAmTrongXetXu",x)} testId="cs-coSuDungKQGhiAmTrongXetXu" />
              <CaseNullableBooleanField label="Không GAGH nhưng tòa yêu cầu" value={cs.khongGAGHNhungToaYeuCau} onChange={(x)=>updateStat("khongGAGHNhungToaYeuCau",x)} testId="cs-khongGAGHNhungToaYeuCau" />
            </div>
          </fieldset>
          {/* Mốc thời gian thống kê */}
          <fieldset>
            <legend className="text-sm font-medium text-slate-700 mb-2">Mốc thời gian thống kê</legend>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <CSDate label="Ngày tổng hợp thống kê" v={cs.ngayThongKe} on={(x)=>updateStat("ngayThongKe",x)} t="cs-ngayThongKe" />
              <CSDate label="Ngày phân công GQ tố giác" v={cs.ngayPhanCongGiaiQuyetToGiac} on={(x)=>updateStat("ngayPhanCongGiaiQuyetToGiac",x)} t="cs-ngayPhanCongGiaiQuyetToGiac" />
              <CSDate label="Ngày tiếp nhận tin" v={cs.ngayTiepNhanTin} on={(x)=>updateStat("ngayTiepNhanTin",x)} t="cs-ngayTiepNhanTin" />
              <CSDate label="Ngày đầu thú/tự thú" v={cs.ngayDauThu} on={(x)=>updateStat("ngayDauThu",x)} t="cs-ngayDauThu" />
              <CSDate label="Ngày phạm tội quả tang" v={cs.ngayPhamToiQuaTang} on={(x)=>updateStat("ngayPhamToiQuaTang",x)} t="cs-ngayPhamToiQuaTang" />
              <CSDate label="Ngày bị bắt khẩn cấp" v={cs.ngayBatKhanCap} on={(x)=>updateStat("ngayBatKhanCap",x)} t="cs-ngayBatKhanCap" />
              <CSDate label="Ngày CQĐT phát hiện dấu hiệu" v={cs.ngayPhatHienDauHieu} on={(x)=>updateStat("ngayPhatHienDauHieu",x)} t="cs-ngayPhatHienDauHieu" />
            </div>
          </fieldset>
        </div>
      </details>

      <div className="flex items-center justify-end gap-3 bg-white rounded-lg border border-slate-200 p-4">
        <div className="flex-1 flex items-center gap-2 text-sm text-slate-600">
          <Info className="w-4 h-4" />
          <span>Đã điền {filledCount}/48 trường ({pct}%)</span>
        </div>
        <p className="text-sm text-slate-500 italic">
          Dữ liệu thống kê được lưu cùng khi bấm &ldquo;Lưu hồ sơ&rdquo; bên trên.
        </p>
      </div>
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// Tab 10: Ghi âm, ghi hình – upgraded với drag-drop từ Refs
// ═════════════════════════════════════════════════════════════════════════════

export function TabMediaBoSung({
  mediaFiles,
  onUpload,
  onDelete,
  onDownload,
  chiXem,
  error,
}: {
  mediaFiles: MediaFile[];
  onUpload: (file: File, recordDate: string) => void;
  onDelete: (id: string) => void;
  onDownload?: (id: string) => void;
  chiXem?: boolean;
  error?: string;
}) {
  const [isDragging, setIsDragging] = useState(false);
  const [recordDate, setRecordDate] = useState(today());
  const [validationError, setValidationError] = useState('');

  const allowedTypes = new Set(["mp3", "mp4", "avi", "wav", "mov", "wmv"]);

  const handleFiles = (files: File[]) => {
    if (chiXem) return;
    if (!recordDate || recordDate > today()) {
      setValidationError(caseFormLabels.media.invalidDate);
      return;
    }
    files.forEach((file) => {
      const ext = file.name.split(".").pop()?.toLowerCase();
      if (!ext || !allowedTypes.has(ext)) {
        setValidationError(`${file.name}: ${caseFormLabels.media.invalidFormat}`);
        return;
      }
      if (file.size > 100 * 1024 * 1024) {
        setValidationError(`${file.name}: ${caseFormLabels.media.tooLarge}`);
        return;
      }
      setValidationError('');
      onUpload(file, recordDate);
    });
  };

  return (
    <Card data-testid="tab-media-bo-sung">
      <CardHeader title={caseFormLabels.media.title} />

      <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg flex items-start gap-2 mb-4">
        <Video className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
        <p className="text-sm text-blue-800">{caseFormLabels.media.hint}</p>
      </div>

      {/* Record date */}
      <div className="mb-4">
        <label htmlFor="media-record-date" className="block text-sm font-medium text-slate-700 mb-1.5">{caseFormLabels.media.recordingDate} <span className="text-red-500">*</span></label>
        <div className="relative max-w-xs">
          <input
            type="date"
            id="media-record-date"
            value={recordDate}
            max={today()}
            disabled={chiXem}
            onChange={(e) => setRecordDate(e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm"
          />
        </div>
      </div>

      {/* Drop zone */}
      {!chiXem && <div
        onDragEnter={(e) => { e.preventDefault(); setIsDragging(true); }}
        onDragLeave={(e) => { e.preventDefault(); setIsDragging(false); }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); setIsDragging(false); handleFiles(Array.from(e.dataTransfer.files)); }}
        onClick={() => document.getElementById("media-upload-input-tab")?.click()}
        className={`border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-all mb-4 ${
          isDragging ? "border-blue-500 bg-blue-50" : "border-slate-300 hover:border-blue-400 hover:bg-slate-50"
        }`}
        data-testid="media-dropzone"
      >
        <input
          id="media-upload-input-tab"
          type="file"
          accept=".mp3,.mp4,.avi,.wav,.mov,.wmv"
          multiple
          className="hidden"
          onChange={(e) => e.target.files && handleFiles(Array.from(e.target.files))}
          data-testid="media-upload-input"
        />
        <Upload className="w-8 h-8 text-blue-400 mx-auto mb-2" />
        <p className="text-sm font-medium text-slate-700">{caseFormLabels.media.choose}</p>
        <p className="text-xs text-slate-500 mt-1">MP3, MP4, AVI, WAV, MOV, WMV (Tối đa 100MB)</p>
      </div>}

      {validationError && <p role="alert" className="text-sm text-red-600 mb-3">{validationError}</p>}
      {error && <p role="alert" className="text-sm text-red-600 mb-3">{error}</p>}

      {mediaFiles.length === 0 ? (
        <EmptyState icon={Video} message={caseFormLabels.media.empty} />
      ) : (
        <div className="space-y-3">
          {mediaFiles.map((file) => (
            <div key={file.id} className="flex items-center justify-between p-4 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors" data-testid={`media-file-${file.id}`}>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-purple-100 rounded-lg flex items-center justify-center">
                  <Video className="w-5 h-5 text-purple-600" />
                </div>
                <div>
                  <p className="font-medium text-slate-800">{file.name}</p>
                  <p className="text-sm text-slate-600">{file.size} • {caseFormLabels.media.recorded}: {file.recordDate || '—'}{file.file ? ` • ${caseFormLabels.media.staged}` : ''}</p>
                </div>
              </div>
              <div className="flex gap-2">
                {!file.file && onDownload && <button type="button" onClick={() => onDownload(file.id)} className="text-blue-700 hover:underline">{caseFormLabels.media.download}</button>}
                {!chiXem && <button type="button" onClick={() => { if (window.confirm(caseFormLabels.media.confirmDelete)) onDelete(file.id); }} className="text-red-700 hover:underline">{caseFormLabels.media.remove}</button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export { CaseFormTab1UyThac as TabUyThac } from './CaseFormTab1UyThac';

const NHOM_DINH_DANH_UY_THAC: readonly NhomOKhai<TabProps['formData']>[] = [{
  khoa: 'dinh-danh-nguyen-don',
  nhan: 'Thông tin định danh nguyên đơn',
  tab: 'info',
  o: ['sinhNamCungCap', 'cccdCungCap', 'ngayCapCccd', 'noiCapCccd'],
  moKhi: (fd) => laNguonTrucTiep(fd.nguonDon),
}];


// ═════════════════════════════════════════════════════════════════════════════
// Tab công khai = BỐ CỤC HỆ CŨ + khối "Bổ sung hệ mới" gập lại
// ═════════════════════════════════════════════════════════════════════════════
//
// Mọi tab đi qua `LegacyTabBody` nên bộ ô, thứ tự và chữ nhãn đều lấy từ
// `legacy-form-layout.def.ts` — một nguồn sự thật, dùng chung cho cả màn Tạo mới lẫn màn
// Chỉnh sửa. Giao diện hệ mới trước đây của từng tab giữ nguyên, chỉ chuyển xuống khối gập.

export function TabInfo(props: TabProps) {
  const laUyThac = props.formData.caseProvenance === 'UY_THAC_DIEU_TRA';
  const update = (field: string, value: string | string[] | boolean) => {
    props.setFormData((prev) => ({ ...prev, [field]: value }) as TabProps["formData"]);
    if (props.errors[field]) props.setErrors((prev) => ({ ...prev, [field]: "" }));
  };
  /**
   * GHIM người hồ sơ đang trỏ tới.
   *
   * `useOfficerOptions` lọc `status: active`, mà lời gọi cũ thì không — nên một điều tra viên
   * ĐÃ BỊ KHOÁ trước đây vẫn hiện tên, giờ thì biến mất khỏi danh sách. Ô hiện chữ gợi ý,
   * trông như chưa chọn ai, và cán bộ chọn người khác: đổi điều tra viên NGẦM.
   */
  const handlerGroups = gomCanBoTheoTo(props.dsCanBo ?? [], props.formData.handler);
  const taoNhanh = useQuickCreateDirectoryModalSafe();
  const { canCreate, canEdit } = usePermission();
  const canQuickCreateDirectory = Boolean(
    taoNhanh && (
      canCreate('cases') || canEdit('cases') ||
      canCreate('petitions') || canEdit('petitions')
    ),
  );
  /**
   * "Nguồn đơn/Đơn vị giao" chọn từ danh mục `NGUON_DON` — CÙNG danh mục với Đơn thư.
   *
   * `cases.nguonDon` và `petitions.nguonDon` là một khái niệm: đơn chuyển thành vụ án vẫn
   * mang nguồn ấy. Hai danh mục riêng là hai danh mục trôi khỏi nhau.
   */
  const oRieng: Partial<Record<string, (label: string) => React.ReactNode>> = {
    /*
      Ngày viết đơn — Ô CHỮ TỰ DO (21/09/2026), cùng hợp đồng với màn Đơn thư.

      Trước hôm nay màn này dựng ô ngày TRƠN (`kind: "date"` trong bộ khai bố cục), nên ngày
      thiếu thành phần (`../../2026`) mất hẳn khi nhập, và chữ ghi nguyên văn như trên giấy thì
      không nhập nổi. Hỏng nặng hơn Đơn thư chứ không nhẹ hơn — chỉ là chưa ai báo.

      Giữ nguyên chữ để in đúng ra Word; vẫn suy ra ngày khi đọc được để hồ sơ còn lọc.
    */
    ngayVietDon: (label) => (
      <PartialDateInput
        label={label}
        chuTuDo
        value={props.formData.ngayVietDonEdtf || null}
        valueChu={props.formData.ngayVietDonChu || null}
        onDoc={(ra) => {
          update("ngayVietDon", ra.ngayThat ?? "");
          update("ngayVietDonEdtf", ra.edtf ?? "");
          update("ngayVietDonChu", ra.chu ?? "");
        }}
        onChange={() => {}}
        testId="field-ngayVietDon"
      />
    ),
    nguonDon: (label) => (
      <FKSelect
        label={label}
        directoryType="NGUON_DON"
        value={String(props.formData.nguonDon ?? "")}
        onChange={(v) => update("nguonDon", v)}
        placeholder="Gõ để tìm, không có thì nhấn Enter để tạo mới"
        testId="field-nguonDon"
        /*
         * PHẢI có đường tạo mới, như ô bên Đơn thư.
         *
         * Danh mục `NGUON_DON` còn RỖNG trên bản đang chạy cho tới khi CLI nạp xong (đang
         * chờ anh duyệt bảng gộp). Đổi ô chữ tự do thành ô chọn mà không có đường tạo mới
         * nghĩa là một ô vốn điền được cho hàng nghìn vụ án bỗng KHÔNG điền được, và không
         * có thông báo nào nói vì sao.
         */
        canCreate={canQuickCreateDirectory}
        onCreateNew={(tenGoiY) =>
          taoNhanh?.open({
            type: "NGUON_DON",
            tenGoiY,
            onCreated: (ten) => update("nguonDon", ten),
          })
        }
      />
    ),
    // Catalogue picker like the Petition and Incident forms; the shared layout keeps `kind: "text"`.
    loaiThongTin: (label) => (
      <LoaiThongTinPicker
        label={label}
        value={props.formData.loaiThongTin}
        onChange={(name) => update("loaiThongTin", name)}
      />
    ),
    ...(laUyThac ? {
      supervisingUnit: (label: string) => (
        <FKSelect
          label={label}
          directoryType="DON_VI"
          value={props.formData.supervisingUnit}
          onChange={(v) => update('supervisingUnit', v)}
          placeholder="Gõ để tìm, không có thì tạo mới"
          testId="field-supervisingUnit"
          canCreate={canQuickCreateDirectory}
          onCreateNew={(tenGoiY) => taoNhanh?.open({
            type: 'DON_VI',
            tenGoiY,
            onCreated: (ten) => update('supervisingUnit', ten),
          })}
        />
      ),
    } : {}),
  };
  return (
    <LegacyTabBody
      tabId="info"
      renderOverride={oRieng}
      nhom={laUyThac ? NHOM_DINH_DANH_UY_THAC : undefined}
      formData={props.formData}
      setFormData={props.setFormData}
      errors={props.errors}
      setErrors={props.setErrors}
      pinnedTop={
        <>
          <CardNguonVuAn formData={props.formData} errors={props.errors} update={update} />
          {/*
            Ô BẮT BUỘC không được nằm trong khối gập. Ô này trước đây đi theo khối "Bổ sung hệ
            mới" đóng sẵn, nên cán bộ điền xong tab, bấm Lưu, và nhận "Vui lòng nhập tiêu đề hồ
            sơ" cho một ô không nhìn thấy được. Cùng lý do đã ghim Nguồn vụ án lên trên.
          */}
          <Card>
            <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="input-case-title">
              Tiêu đề hồ sơ <span className="text-red-500">*</span>
            </label>
            <RecordNameSuggestions
              kind={laUyThac ? 'delegation' : 'case'}
              value={props.formData.caseTitle}
              onChange={(value) => update('caseTitle', value)}
              testId="input-case-title"
            />
            {props.errors.caseTitle && <p className="mt-1 text-xs text-red-600">{props.errors.caseTitle}</p>}
            {/* Two more cells without which nothing is saved (BH-17): they too were inside the closed block. */}
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <FormInput
                label="Ngày tiếp nhận hồ sơ"
                required
                type="date"
                icon={<Calendar className="w-4 h-4" />}
                value={props.formData.receiveDate}
                onChange={(v) => update("receiveDate", v)}
                error={props.errors.receiveDate}
                data-testid="input-receive-date"
              />
              <FKSelect
                label="Điều tra viên chính"
                required
                value={props.formData.handler}
                onChange={(v) => update("handler", v)}
                groups={handlerGroups}
                loading={props.handlerLoading ?? false}
                  loadFailed={props.handlerFailed}
                searchPlaceholder="Gõ tên cán bộ hoặc tên tổ"
                error={props.errors.handler}
                placeholder="Tìm kiếm ĐTV..."
                canCreate={false}
                testId="fk-handler"
              />
            </div>
          </Card>
        </>
      }
    >
      <TabInfoBoSung {...props} />
    </LegacyTabBody>
  );
}

export function TabIncident(props: TabProps) {
  return (
    <LegacyTabBody tabId="incident" {...props}>
      <TabIncidentBoSung {...props} />
    </LegacyTabBody>
  );
}

export function TabCase(props: TabProps) {
  return (
    <LegacyTabBody tabId="case" {...props}>
      <TabCaseBoSung {...props} />
    </LegacyTabBody>
  );
}

export function TabSubjects(
  props: Parameters<typeof TabSubjectsBoSung>[0] & TabProps & { caseId?: string; chiXem?: boolean },
) {
  return (
    <LegacyTabBody
      tabId="subjects"
      formData={props.formData}
      setFormData={props.setFormData}
      errors={props.errors}
      setErrors={props.setErrors}
      // Bảng "Danh sách điều tra bổ sung" là phần CHÍNH của tab ĐTBS ở hệ cũ, đứng dưới bốn
      // ô gương. Bảng đối tượng của hệ mới nằm trong khối gập.
      afterLegacy={<DTBSTable caseId={props.caseId} chiXem={props.chiXem} />}
    >
      <TabSubjectsBoSung {...props} />
    </LegacyTabBody>
  );
}

export function TabIncidentTDC(props: TabProps) {
  return (
    <LegacyTabBody tabId="incident-tdc" {...props}>
      <TabIncidentTDCBoSung {...props} />
    </LegacyTabBody>
  );
}

export function TabCaseTDC(props: TabProps) {
  return (
    <LegacyTabBody tabId="case-tdc" {...props}>
      <TabCaseTDCBoSung {...props} />
    </LegacyTabBody>
  );
}

export function TabEvidence(props: Parameters<typeof TabEvidenceBoSung>[0] & TabProps) {
  return (
    <LegacyTabBody
      tabId="evidence"
      formData={props.formData}
      setFormData={props.setFormData}
      errors={props.errors}
      setErrors={props.setErrors}
    >
      <TabEvidenceBoSung {...props} />
    </LegacyTabBody>
  );
}

export function TabStatistics(props: TabProps) {
  return (
    <LegacyTabBody tabId="statistics" {...props}>
      <TabStatisticsBoSung {...props} />
    </LegacyTabBody>
  );
}

export function TabMedia(props: Parameters<typeof TabMediaBoSung>[0] & TabProps) {
  return (
    <LegacyTabBody
      tabId="media"
      formData={props.formData}
      setFormData={props.setFormData}
      errors={props.errors}
      setErrors={props.setErrors}
    >
      <TabMediaBoSung {...props} />
    </LegacyTabBody>
  );
}
