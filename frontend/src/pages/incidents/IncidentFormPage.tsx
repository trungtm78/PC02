import { Fragment, useState, useEffect, useRef } from "react";
import { randomUUID } from "@/lib/uuid";
import { PartialDateInput } from "@/components/inputs/PartialDateInput";
import { RecordNameSuggestions } from "@/components/inputs/RecordNameSuggestions";
import {
  RecordDuplicateReview,
  type RecordDuplicateReviewHandle,
} from "@/components/inputs/RecordDuplicateReview";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { IncidentHandoffPanel } from "@/features/incidents/IncidentHandoffPanel";
import { canProsecuteIncident } from "@/features/incidents/incident-business-readiness";
import { canSuspendIncident } from "@/features/incidents/row-actions";
import { api } from "@/lib/api";
import { extractApiError, loiXungDot } from "@/lib/api-errors";
import { stayCodeMessage } from "@/features/stay-register/errors";
import {
  AlertCircle,
  Calendar,
  Loader2,
  ChevronDown,
  ChevronRight,
  FileText,
  Target,
} from "lucide-react";
import { DynamicLegacyFields } from "@/components/DynamicLegacyFields";
import { LegacyParityFields } from "@/components/LegacyParityFields";
import { LEGACY_PARITY_FIELDS } from "@/shared/legacy/legacyParityFields.generated";
import { LegacyRawPanel } from "@/components/LegacyRawPanel";
import { BangChiXem } from "@/components/shared/BangChiXem";
import { FormActionBar } from "@/components/shared/FormActionBar";
import { formatHoSoCode } from "@/components/shared/ListPageShell/hoSoCode";
import { SaveSplitButton } from "@/features/petitions/components/SaveSplitButton";
import { DynamicExportDocumentsModal } from "@/features/document-templates/components/DynamicExportDocumentsModal";
import { DocNumberPreviewField } from "@/components/DocNumberPreviewField";
import { documentNumbersApi } from "@/features/document-numbers/api";
import { FKSelect } from "@/components/FKSelect";
import { useOfficerOptions } from "@/hooks/useOfficerOptions";
import { gomCanBoTheoTo } from "@/hooks/gomCanBoTheoTo";
import { PhoneInput } from "@/components/inputs/PhoneInput";
import { CatalogSelect } from "@/components/CatalogSelect";
import { CrimeSelect } from "@/components/CrimeSelect";
import { getPhaseForStatus } from "@/constants/incident-phases";
import {
  LOAI_NGUON_TIN_OPTIONS,
  NGUON_PHAT_TIN_BY_LOAI,
  PHUONG_THUC_TIEP_NHAN_OPTIONS,
  INCIDENT_STATUS_LABEL,
  INCIDENT_STATUS_BADGE,
  getNguonPhatTinOptions,
} from "@/shared/enums/status-labels";
import type { LoaiNguonTin, NguonPhatTin } from "@/shared/enums/generated";
import { useFormDefaults } from "@/hooks/useFormDefaults";
import { usePermission } from "@/hooks/usePermission";
import { useQuickCreateDirectoryModalSafe } from "@/features/_shared/modals/useQuickCreateDirectoryModal";
import { useFormShortcuts } from "@/hooks/useFormShortcuts";
import { useFormErrorNavigation } from "@/hooks/useFormErrorNavigation";
import { useDeleteResourceModalSafe } from "@/features/_shared/modals/DeleteResourceModalContext";
import { IncidentStatus, StayRecordKind } from "@/shared/enums/generated";
import { SuspendIncidentDialog } from "@/features/stay-register/components/SuspendIncidentDialog";
import { RegisterLinkBanner } from "@/features/stay-register/components/RegisterLinkBanner";
import { RegisterOwnedNotice } from "@/features/stay-register/components/RegisterOwnedNotice";
import { RegisterOwnedCell } from "@/features/stay-register/components/RegisterOwnedCell";
import { registerOwnedOverrides } from "@/features/stay-register/components/registerOwnedOverrides";
import { INCIDENT_REGISTER_OWNED_FIELDS, registerOwnedItems } from "@/features/stay-register/registerOwnedFields";
import { stayRegister as stayRegisterTexts } from "@/locales/stayRegister.vi";
import { EntityDocumentsTab } from "@/components/documents/EntityDocumentsTab";
import {
  PetitionCreateDocumentsStage,
  type PetitionStageHandle,
} from "@/features/petitions/components/PetitionCreateDocumentsStage";
import { buildIncidentPayload } from "./buildIncidentPayload";
import { mergeIncidentApiToFormData } from "./mergeIncidentApiToFormData";
import { computeIncidentErrors } from "./validate-incident";
import { LegacyTabBody } from "@/components/legacy-form/LegacyTabBody";
import { RecordTabBody, RecordTabButtons } from "@/features/processing-flow/record-tabs/RecordTabs";
import { useRecordTabsAvailable, type RecordTabId } from "@/features/processing-flow/record-tabs/tabAvailability";
import { recordTabFromSearch } from "@/features/processing-flow/record-tabs/recordLink";
import {
  LEGACY_TAB_LABEL,
  type LegacyTabId,
} from "@/features/cases/legacy-form-layout.def";
import {
  INCIDENT_LEGACY_SPEC,
  KHOA_NHANH_PHU,
  dichLuu,
  type IncidentFieldPath,
} from "@/features/incidents/legacy-form-binding";
import type { CaseFieldPath } from "@/features/cases/legacy-form-layout.def";
import { OcrIntakeSection } from "@/features/ocr-import/OcrIntakeSection";
import { OcrRereadPanel } from "@/features/ocr-import/OcrRereadPanel";
import type { FormAccess } from "@/features/ocr-import/fillPlan";
import { useOcrFormIntake } from "@/features/ocr-import/useOcrFormIntake";
import { NHOM_O_VU_VIEC } from "@/features/incidents/nhom-o.def";
import {
  INITIAL_INCIDENT_FORM,
  type IncidentFormData,
} from "./incident-form.types";
import { cloneIncidentState, type IncidentCloneState } from "./clone-incident";
import {
  TINH_TRANG_OPTIONS,
  optionsGiuGiaTriLa,
} from "@/shared/legacy/tinhTrangOptions";
import { formActions, incidentForm as incidentFormLabels } from "@/locales/vi";
import { flashSuccess } from "@/hooks/useFlashMessage";
import { useLeaveGuard } from "@/lib/useLeaveGuard";
import { useTyped } from "@/hooks/useTyped";
import { SourcePetitionLine } from "@/features/petitions/components/SourcePetitionLine";
import { incidentOffence } from "@/locales/incidentOffence.vi";
import { incidentStatus } from "@/locales/incidentStatus.vi";
import {
  changedOnBothSides,
  keepTyped,
  sameValues,
  useUnsavedChanges,
} from "./useUnsavedChanges";
import { RECORD_QUERY_KEYS } from "@/features/processing-flow/record-tabs/queryKeys";
import {
  IncidentOffenceFields,
  O_CUA_SO_TDC,
} from "./IncidentOffenceFields";
import { PERMISSION_RESOURCE } from "@/shared/enums/permissions";
import { useAssignModalSafe } from "@/features/_shared/modals/AssignModalContext";

function CollapsibleSection({
  title,
  expanded,
  onToggle,
  children,
  testId,
  disabled = false,
  action,
}: {
  title: string;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  testId?: string;
  disabled?: boolean;
  action?: React.ReactNode;
}) {
  return (
    <div
      className="bg-white rounded-lg border border-slate-200 shadow-sm"
      data-testid={testId}
    >
      <button
        type="button"
        onClick={onToggle}
        className="w-full border-b border-slate-200 px-6 py-4 flex items-center justify-between hover:bg-slate-50 transition-colors"
      >
        <h2 className="font-bold text-slate-800">{title}</h2>
        {expanded ? (
          <ChevronDown className="w-5 h-5 text-slate-500" />
        ) : (
          <ChevronRight className="w-5 h-5 text-slate-500" />
        )}
      </button>
      {expanded && (
        <fieldset disabled={disabled} className="border-0 p-6 space-y-4">
          {children}
        </fieldset>
      )}
      {expanded && action && <div className="px-6 pb-4">{action}</div>}
    </div>
  );
}

/** The form as the scan-intake code sees it: read and write a field by the name the layout gives it. */
const INCIDENT_OCR_ACCESS: FormAccess<IncidentFormData> = {
  read: (form, field) => INCIDENT_LEGACY_SPEC.read(form, field as IncidentFieldPath),
  write: (form, field, value) =>
    INCIDENT_LEGACY_SPEC.write(form, field as IncidentFieldPath, value),
};

/** The caption of each field on the form, for the lists that name fields outside their place in the layout. */
const INCIDENT_CAPTION_BY_FIELD: ReadonlyMap<string, string> = new Map(
  Object.values(INCIDENT_LEGACY_SPEC.layout).flatMap((items) =>
    items.map((item): [string, string] => [item.field, item.caption]),
  ),
);

/** The form with no "Nguồn phát tin" that its "Loại nguồn tin" does not offer. */
function withAllowedSource(form: IncidentFormData): IncidentFormData {
  if (!form.loaiDonVu || !form.nguonPhatTin) return form;
  const allowed = NGUON_PHAT_TIN_BY_LOAI[form.loaiDonVu as LoaiNguonTin] ?? [];
  if (allowed.includes(form.nguonPhatTin as NguonPhatTin)) return form;
  return { ...form, nguonPhatTin: "" };
}

/** The cells of the form a re-read may not split, and the one that holds cells of its own. */
const FORM_CELLS = {
  together: [
    // One date, held three ways: its day, its partial day and the words on paper.
    ["ngayVietDon", "ngayVietDonEdtf", "ngayVietDonChu"],
    // The source belongs to its type.
    ["loaiDonVu", "nguonPhatTin"],
  ],
  // The old-layout cells with no column of their own.
  nested: ["legacyExtra"],
} as const;

const NOTICE_BUTTON =
  "rounded-lg border border-amber-400 bg-white px-3 py-1.5 font-medium text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50";

export function IncidentFormPage({ readOnly = false }: { readOnly?: boolean }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { canCreate, canEdit, canDispatch } = usePermission();
  const assignModal = useAssignModalSafe();
  const queryClient = useQueryClient();
  const quickCreateDirectory = useQuickCreateDirectoryModalSafe();
  const { id } = useParams<{ id: string }>();
  const isEditMode = !!id;
  const routeClone = (location.state as { cloneIncident?: unknown } | null)
    ?.cloneIncident;
  const cloneInput =
    !isEditMode &&
    routeClone &&
    typeof routeClone === "object" &&
    "formData" in routeClone
      ? (routeClone as IncidentCloneState)
      : null;
  const [legacyRaw, setLegacyRaw] = useState<Record<string, unknown> | null>(
    null,
  );
  const [metaState, setMetaState] = useState<Record<string, unknown>>({});
  // Cột typed field-parity (di trú hệ cũ) — đọc/ghi cột thật, khác metaState (metadata JSON).
  const [parityState, setParityState] = useState<Record<string, unknown>>({});
  const [formData, setFormData] = useState<IncidentFormData>(
    INITIAL_INCIDENT_FORM,
  );
  const [recordCode, setRecordCode] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  // Server refusal of the offence date, in words, shown next to the cell (the code is translated by `incidentOffence`).
  const [offenceDateServerError, setOffenceDateServerError] = useState<string | undefined>();
  const [tabDangMo, setTabDangMo] = useState<LegacyTabId>("info");
  // Hai tab "Phân công xử lý" / "Kết quả xử lý" nằm NGOÀI bộ 10 tab của hệ cũ: trạng thái riêng, không đụng tabDangMo.
  // A link may ask for one of them (`?tab=phan-cong-xu-ly`, e.g. from "Theo dõi xử lý"): read ONCE, when the form mounts.
  const [tabQuyTrinh, setTabQuyTrinh] = useState<RecordTabId | null>(() => recordTabFromSearch(location.search));

  /**
   * Thay ô chữ trần bằng ô riêng cho hai chỗ hệ mới mạnh hơn hẳn.
   *
   * Bố cục hệ cũ quyết NHÃN, THỨ TỰ và CHỖ ĐỨNG — ba thứ anh yêu cầu giống hệ cũ. Nhưng tội
   * danh của hệ mới tra được bảng 316 điều BLHS, và số điện thoại có kiểm định dạng. Xoá
   * chúng đi để giống hệ cũ là hạ cấp năng lực; giữ đúng chỗ, đúng nhãn, chỉ đổi ruột.
   */
  const oRieng: Partial<Record<string, (label: string) => React.ReactNode>> = {
    chuyenTuDonVi: (label) => (
      <FKSelect
        label={label}
        directoryType="NGUON_DON"
        value={formData.chuyenTuDonVi}
        onChange={(value) => update("chuyenTuDonVi", value)}
        placeholder="Gõ để tìm, không có thì nhấn Enter để tạo mới"
        testId="field-nguonDon"
        canCreate={!!quickCreateDirectory}
        onCreateNew={(suggestedName) =>
          quickCreateDirectory?.open({
            type: "NGUON_DON",
            tenGoiY: suggestedName,
            onCreated: (name) => update("chuyenTuDonVi", name),
          })
        }
      />
    ),
    loaiThongTin: (label) => (
      <FKSelect
        label={label}
        directoryType="LOAI_THONG_TIN"
        value={formData.loaiThongTin}
        onChange={(value) => update("loaiThongTin", value)}
        placeholder="Gõ để tìm, không có thì nhấn Enter để tạo mới"
        testId="field-loaiThongTin"
        canCreate={!!quickCreateDirectory}
        onCreateNew={(suggestedName) =>
          quickCreateDirectory?.open({
            type: "LOAI_THONG_TIN",
            tenGoiY: suggestedName,
            onCreated: (name) => update("loaiThongTin", name),
          })
        }
      />
    ),
    donViGiaiQuyet: (label) => (
      <FKSelect
        label={label}
        directoryType="DON_VI"
        value={formData.donViGiaiQuyet}
        onChange={(value) => update("donViGiaiQuyet", value)}
        placeholder="Gõ để tìm, không có thì nhấn Enter để tạo mới"
        testId="field-supervisingUnit"
        canCreate={!!quickCreateDirectory}
        onCreateNew={(suggestedName) =>
          quickCreateDirectory?.open({
            type: "DON_VI",
            tenGoiY: suggestedName,
            onCreated: (name) => update("donViGiaiQuyet", name),
          })
        }
      />
    ),
    benVu: (label) => (
      <div>
        <label className={labelClass}>{label}</label>
        <RecordNameSuggestions
          kind="incident"
          incidentField="reporter"
          value={formData.benVu}
          onChange={(value) => update("benVu", value)}
          testId="field-benVu"
          className={inputClass}
        />
      </div>
    ),
    /*
      Ngày viết đơn — Ô CHỮ TỰ DO (21/09/2026), cùng hợp đồng với màn Đơn thư.

      Trước hôm nay màn này dựng ô ngày TRƠN (`kind: "date"` trong bộ khai bố cục), nên ngày
      thiếu thành phần (`../../2026`) mất hẳn khi nhập, và chữ ghi nguyên văn như trên giấy thì
      không nhập nổi. Hỏng nặng hơn Đơn thư chứ không nhẹ hơn — chỉ là chưa ai báo.

      Giữ nguyên chữ để in đúng ra Word; vẫn suy ra ngày khi đọc được để hồ sơ còn lọc.
    */
    ngayVietDon: (label) => (
      <PartialDateInput
        key={readAgain}
        label={label}
        chuTuDo
        value={formData.ngayVietDonEdtf || null}
        valueChu={formData.ngayVietDonChu || null}
        onDoc={(ra) => {
          update("ngayVietDon", ra.ngayThat ?? "");
          update("ngayVietDonEdtf", ra.edtf ?? "");
          update("ngayVietDonChu", ra.chu ?? "");
        }}
        onChange={() => {}}
        testId="field-ngayVietDon"
      />
    ),
    crimeChinhId: (label) => (
      <CrimeSelect
        label={label}
        value={formData.crimeChinhId}
        onChange={(v) => update("crimeChinhId", v)}
        testId="field-crimeChinhId"
      />
    ),
    /**
     * Hai ô chọn-nhiều đi theo DANH MỤC ĐỘNG (`CatalogSelect`), không phải danh sách viết
     * cứng: nhãn pháp lý lấy từ registry, thêm căn cứ mới thì ô tự có. Ô chọn-nhiều mặc định
     * của bố cục chỉ dựng được danh sách tĩnh, nên gỡ chúng đi là hạ cấp năng lực — giữ đúng
     * chỗ, đúng nhãn hệ cũ, chỉ đổi ruột.
     */
    lyDoKhongKhoiTo: (label) => (
      <div data-testid="field-lyDoKhongKhoiTo">
        <label className={labelClass}>{label}</label>
        <CatalogSelect
          catalogKey="LY_DO_KHONG_KHOI_TO"
          value={formData.lyDoKhongKhoiTo}
          onChange={(v) => update("lyDoKhongKhoiTo", v as string[])}
        />
      </div>
    ),
    lyDoTamDinhChiVuViec: (label) => (
      <div data-testid="field-lyDoTamDinhChiVuViec">
        <label className={labelClass}>{label}</label>
        <CatalogSelect
          catalogKey="LY_DO_TAM_DINH_CHI_VU_VIEC"
          value={formData.lyDoTamDinhChiVuViec}
          onChange={(v) => update("lyDoTamDinhChiVuViec", v as string[])}
        />
      </div>
    ),
    sdtNguoiToGiac: (label) => (
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1.5">
          {label}
        </label>
        <PhoneInput
          value={formData.sdtNguoiToGiac}
          onValueChange={(v: string) => update("sdtNguoiToGiac", v)}
          data-testid="field-sdtNguoiToGiac"
        />
      </div>
    ),
  };
  // The cells the registers write (BR-21, AC-R06): read-only on the tab that has them, never sent.
  const registerOwnedOnTab = registerOwnedItems(INCIDENT_LEGACY_SPEC.layout[tabDangMo], INCIDENT_REGISTER_OWNED_FIELDS);
  const registerOwnedCells = registerOwnedOverrides(
    registerOwnedOnTab,
    (field) => INCIDENT_LEGACY_SPEC.read(formData, field as IncidentFieldPath),
    (item) => (item.field === "lyDoTamDinhChiVuViec" ? "LY_DO_TAM_DINH_CHI_VU_VIEC" : undefined),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Trạng thái bản ghi (edit) — để gate phím tắt Xóa (F3) theo rule danh sách (chỉ TIEP_NHAN).
  const [recordStatus, setRecordStatus] = useState("");
  const [recordIntakeStage, setRecordIntakeStage] = useState<string | null>(
    null,
  );
  const [handoffReload, setHandoffReload] = useState(0);
  // S-10 (L1): the suspension dialog, and whether the record changed under it (suspended, or changed by another
  // person): the form is read again once it closes.
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [rereadOnClose, setRereadOnClose] = useState(false);
  // "Tạm đình chỉ" was pressed over unsaved changes: the form says to save first (BH-1).
  const [saveFirstAsked, setSaveFirstAsked] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(false);
  // How often the record has been read again, and what that read found about the cells still being typed.
  const [readAgain, setReadAgain] = useState(0);
  const [rereadNotice, setRereadNotice] = useState<"changedByOther" | "viewOnly" | null>(null);
  // While the record is read again, or after that failed, the stamp on screen is old: nothing is saved.
  const [reread, setReread] = useState<"running" | "failed" | null>(null);
  const readRecordAgain = () => {
    setReread("running");
    setHandoffReload((value) => value + 1);
  };
  const {
    dirty,
    accept: recordHolds,
    rebase: rebaseRecord,
    held: heldRecord,
    latest: latestForm,
  } = useUnsavedChanges({ formData, metaState, parityState });
  // A new incident is compared with nothing: what counts is whether the person typed (the form fills cells by itself).
  const typing = useTyped();
  useLeaveGuard(dirty || (!isEditMode && typing.typed), incidentFormLabels.leave);
  /** The petition this incident was made from (BH-36). */
  const [sourcePetitionId, setSourcePetitionId] = useState<string | null>(null);
  // Máy chủ: người mở có GHI được hồ sơ không (luật checkWriteScope, 20/09/2026). false → chỉ xem: ẩn nút ghi, chặn lưu.
  // Thiếu trường (máy chủ cũ) → như trước.
  const [quyenGhi, setQuyenGhi] = useState<boolean | undefined>(undefined);
  const chiXem =
    isEditMode &&
    (readOnly || quyenGhi === false || recordIntakeStage === "CHO_NHAN");
  /**
   * MỘT nguồn cán bộ duy nhất cho cả ứng dụng.
   *
   * Bản cũ tự gọi `/admin/users?limit=200` ngay tại đây — cùng lỗi đã vá ở màn Đơn thư: prod
   * có 245 tài khoản đang hoạt động nên ô chọn THIẾU ~45 người, lại kéo cả tài khoản đã khoá
   * vào vì lời gọi riêng không lọc `status`. Cổng `motNguonCanBoVuViec` chặn nó mọc lại.
   */
  const { data: dsCanBo = [], isLoading: dangTaiCanBo, isError: officersFailed } = useOfficerOptions();
  /**
   * GHIM người hồ sơ đang trỏ tới.
   *
   * `useOfficerOptions` lọc `status: active`, mà lời gọi cũ thì không — nên một điều tra viên
   * ĐÃ BỊ KHOÁ trước đây vẫn hiện tên, giờ thì biến mất khỏi danh sách. Ô hiện chữ gợi ý,
   * trông như chưa phân công, và cán bộ chọn người khác: phân công lại NGẦM.
   */
  const nhomDieuTraVien = gomCanBoTheoTo(dsCanBo, formData.investigatorId);
  const nhomCanBoNhap = gomCanBoTheoTo(dsCanBo, formData.canBoNhapId);
  const [recordUpdatedAt, setRecordUpdatedAt] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const effectiveId = id ?? createdId;
  const coTabQuyTrinh = useRecordTabsAvailable(effectiveId);
  const tabQuyTrinhDangMo = coTabQuyTrinh ? tabQuyTrinh : null;
  const createRequestKeyRef = useRef(randomUUID());
  const duplicateReviewRef = useRef<RecordDuplicateReviewHandle>(null);
  const documentStageRef = useRef<PetitionStageHandle>(null);
  const [draftIncidentCode, setDraftIncidentCode] = useState("");
  const [isDraftLoading, setIsDraftLoading] = useState(!isEditMode);
  // Export chứng từ động (epic vụ việc/vụ án PR3).
  const [exportForId, setExportForId] = useState<string | null>(null);
  const [exportNavigateOnClose, setExportNavigateOnClose] = useState(false);
  // Guard in-flight đồng bộ chống double-submit (đối xứng CaseFormPage, codex P2).
  const savingRef = useRef(false);

  // Section expanded states
  const [section1Open, setSection1Open] = useState(true);
  const [section2Open, setSection2Open] = useState(false);
  const [section3Open, setSection3Open] = useState(false);
  const [section4Open, setSection4Open] = useState(false);

  const defaults = useFormDefaults();

  useEffect(() => {
    if (!cloneInput) return;
    setFormData(cloneInput.formData);
    setMetaState(cloneInput.metaState);
    setParityState(cloneInput.parityState);
  }, [cloneInput]);

  // v0.42 — Fetch draft incident code preview on create mode mount.
  useEffect(() => {
    if (isEditMode) return;
    setIsDraftLoading(true);
    documentNumbersApi
      .draft("INCIDENT")
      .then((r) => setDraftIncidentCode(r.previewNumber))
      .catch((err) => console.error("draft fetch failed:", err))
      .finally(() => setIsDraftLoading(false));
  }, [isEditMode]);

  // v0.31.0.0 — Cascading guard: khi user đổi `loaiDonVu`, reset `nguonPhatTin`
  // nếu giá trị đang chọn không thuộc group mới. UX để user không submit value
  // mismatch (defense-in-depth — BE validator vẫn reject nếu UI bị bypass).
  useEffect(() => {
    setFormData(withAllowedSource);
  }, [formData.loaiDonVu]);

  // Apply defaults on create mode (today, current user, primary team).
  // `prev.x ||` guard preserves user typing if they type before profile loads.
  useEffect(() => {
    if (isEditMode || cloneInput || !defaults.isLoaded) return;
    setFormData((prev) => ({
      ...prev,
      ngayDeXuat: prev.ngayDeXuat || defaults.today,
      canBoNhapId: prev.canBoNhapId || defaults.userId || "",
      investigatorId: prev.investigatorId || defaults.userId || "",
      donViGiaiQuyet: prev.donViGiaiQuyet || defaults.primaryTeamName || "",
      assignedTeamId: prev.assignedTeamId || defaults.primaryTeamId || "",
    }));
  }, [
    isEditMode,
    cloneInput,
    defaults.isLoaded,
    defaults.today,
    defaults.userId,
    defaults.primaryTeamId,
    defaults.primaryTeamName,
  ]);

  // ── Entering the record from scanned images (feature flag ocr_import) ──
  // The form as a fresh create screen starts, defaults included: what "the officer has not touched" is measured against.
  const [ocrBaseline, setOcrBaseline] = useState<IncidentFormData | undefined>(undefined);
  useEffect(() => {
    // A copied record starts from a blank form plus the copied values, which are the officer's, not defaults.
    if (cloneInput) {
      setOcrBaseline(INITIAL_INCIDENT_FORM);
      return;
    }
    if (isEditMode || !defaults.isLoaded) return;
    setOcrBaseline({
      ...INITIAL_INCIDENT_FORM,
      ngayDeXuat: defaults.today,
      canBoNhapId: defaults.userId || "",
      investigatorId: defaults.userId || "",
      donViGiaiQuyet: defaults.primaryTeamName || "",
      assignedTeamId: defaults.primaryTeamId || "",
    });
  }, [
    isEditMode,
    cloneInput,
    defaults.isLoaded,
    defaults.today,
    defaults.userId,
    defaults.primaryTeamId,
    defaults.primaryTeamName,
  ]);
  const ocr = useOcrFormIntake({
    entity: "INCIDENT",
    access: INCIDENT_OCR_ACCESS,
    form: formData,
    setForm: setFormData,
    baseline: ocrBaseline,
    saved: isEditMode || createdId !== null,
    // The server names fields as the shared layout does; this form keeps some of them under its own column names.
    toFormPath: (field) => dichLuu(field as CaseFieldPath),
  });

  // Load users for investigator / canBoNhap pickers
  // Fetch existing data in edit mode
  useEffect(() => {
    if (!isEditMode || !id) return;
    let active = true;
    // The spinner replaces the page body, and whatever is typed anywhere in it: for the first read only.
    if (heldRecord() === null) setIsLoadingData(true);
    api
      .get<{ success: boolean; data: Record<string, unknown> }>(
        `/incidents/${id}`,
      )
      .then((res) => {
        if (!active) return;
        const d = res.data.data;
        if (d) {
          setRecordCode(typeof d.code === "string" ? d.code : "");
          setQuyenGhi(d.quyenGhi as boolean | undefined);
          setLegacyRaw((d.legacyRaw as Record<string, unknown>) ?? null);
          setSourcePetitionId((d.sourcePetitionId as string | null | undefined) ?? null);
          // Tach doi metadata: khoa nao bo cuc he cu da co o trong tab thi thuoc `legacyExtra`,
          // con lai de panel dong. Cung giu mot khoa o hai vung thi luc gop lai vung ghi sau de
          // vung kia - can bo sua o panel dong, bam Luu, khong doi gi.
          const meta = Object.fromEntries(
            Object.entries(
              (d.metadata as Record<string, unknown>) ?? {},
            ).filter(([k]) => !KHOA_NHANH_PHU.has(k)),
          );
          const ps: Record<string, unknown> = {};
          for (const f of LEGACY_PARITY_FIELDS.incident)
            if (d[f.col] != null) ps[f.col] = d[f.col];
          const answer = {
            formData: withAllowedSource(mergeIncidentApiToFormData(d)),
            metaState: meta,
            parityState: ps,
          };
          const held = heldRecord();
          if (held) {
            // Read again: what the person typed stays, the other cells follow the record.
            const typed = latestForm();
            const viewOnly = d.quyenGhi === false || d.intakeStage === "CHO_NHAN";
            const bothChanged =
              changedOnBothSides(answer.formData, held.formData, typed.formData, FORM_CELLS) ||
              changedOnBothSides(answer.metaState, held.metaState, typed.metaState) ||
              changedOnBothSides(answer.parityState, held.parityState, typed.parityState);
            setRereadNotice((said) => {
              if (sameValues(typed, held)) return null;
              if (viewOnly) return "viewOnly";
              // Said once, it holds until the save: the record's change is still under what was typed.
              return bothChanged || said === "changedByOther" ? "changedByOther" : null;
            });
            setFormData((current) =>
              withAllowedSource(keepTyped(answer.formData, held.formData, current, FORM_CELLS)),
            );
            setMetaState((current) => keepTyped(answer.metaState, held.metaState, current));
            setParityState((current) => keepTyped(answer.parityState, held.parityState, current));
            setReadAgain((count) => count + 1);
            // The processing tabs stay mounted: their steps are asked for again.
            void queryClient.invalidateQueries({ queryKey: RECORD_QUERY_KEYS.flow("INCIDENT", id) });
            void queryClient.invalidateQueries({ queryKey: RECORD_QUERY_KEYS.allResults("INCIDENT", id) });
          } else {
            setFormData(answer.formData);
            setMetaState(answer.metaState);
            setParityState(answer.parityState);
          }
          recordHolds(answer);
          setReread(null);
          setRecordUpdatedAt((d.updatedAt as string) ?? null);
          setRecordStatus((d.status as string) ?? "");
          setRecordIntakeStage((d.intakeStage as string | null) ?? null);
          // Auto-expand sections based on phase (fix: dùng status của record vừa tải, không phải biến ngoài rỗng)
          const phase = getPhaseForStatus((d.status as string) ?? "");
          if (!held) setSection2Open(true); // always expand in edit mode
          // Never closed again by a later read: the person may have the section open.
          if (phase === "ket-qua") setSection3Open(true);
          if (phase === "tam-dinh-chi") setSection4Open(true);
        } else if (heldRecord()) setReread("failed");
      })
      .catch(() => {
        if (!active) return;
        // A first read that failed has nothing to keep; a later one is offered again, over what is typed.
        if (heldRecord()) setReread("failed");
        else setErrors(["Không thể tải dữ liệu vụ việc"]);
      })
      .finally(() => {
        if (active) setIsLoadingData(false);
      });
    return () => {
      active = false;
    };
  }, [id, isEditMode, handoffReload, recordHolds, heldRecord, latestForm, queryClient]);

  // Lỗi kèm testid theo THỨ TỰ hiển thị → dùng chung cho msgs + điều hướng ô lỗi.
  const buildErrors = () => computeIncidentErrors(formData);
  const oDangLoi =
    errors.length > 0
      ? buildErrors().fields.map((field) => field.replace(/^field-/, ""))
      : [];
  const validateForm = (): boolean => {
    const { msgs } = buildErrors();
    setErrors(msgs);
    return msgs.length === 0;
  };
  // Focus ô lỗi đầu khi lưu + phím "Lỗi tiếp theo" (Shift+Enter) nhảy ô lỗi kế.
  const { focusFirstError, handleFormKeyDown } = useFormErrorNavigation(
    () => buildErrors().fields,
  );

  // Tách phần LƯU (không điều hướng) → trả { ok, id } để onSave/onSaveAndExport
  // quyết định điều hướng hay mở popup xuất chứng từ động.
  const doSave = async (): Promise<{
    ok: boolean;
    id: string | null;
    uploadFailed?: number;
    /** What the save sent, when it went through. */
    sent?: unknown;
  }> => {
    if (savingRef.current) return { ok: false, id: null }; // chống lưu chồng lấn
    if (chiXem) return { ok: false, id: null }; // chỉ xem: máy chủ sẽ 403 — không gửi
    if (reread !== null) return { ok: false, id: null }; // the old stamp would be refused as another person's change
    if (!validateForm()) {
      if (!focusFirstError()) window.scrollTo({ top: 0, behavior: "smooth" });
      return { ok: false, id: null };
    }
    savingRef.current = true;
    setIsSubmitting(true);
    const sent = { formData, metaState, parityState };
    try {
      setOffenceDateServerError(undefined);
      const duplicateReview = await duplicateReviewRef.current?.verify();
      if (duplicateReview && !duplicateReview.ok)
        return { ok: false, id: null };
      const payload = buildIncidentPayload(formData, {
        isEditMode: !!effectiveId,
        metaState,
        parityState,
      });
      let savedId: string | null;
      let savedUpdatedAt: string | undefined;
      if (effectiveId) {
        const res = await api.put(`/incidents/${effectiveId}`, {
          ...payload,
          acknowledgedDuplicateIds: duplicateReview?.acknowledgedIds ?? [],
          expectedUpdatedAt: recordUpdatedAt ?? undefined,
        });
        savedId = effectiveId;
        savedUpdatedAt = (
          res?.data as { data?: { updatedAt?: string } } | undefined
        )?.data?.updatedAt;
      } else {
        const res = await api.post(
          location.pathname.startsWith("/vu-viec/tiep-nhan/")
            ? "/incidents/intake"
            : "/incidents",
          {
            ...payload,
            ...ocr.bindingForSave(),
            acknowledgedDuplicateIds: duplicateReview?.acknowledgedIds ?? [],
          },
          {
            headers: { "Idempotency-Key": createRequestKeyRef.current },
          },
        );
        // Envelope {success, data:{id,updatedAt}} (incidents.service.create) → bắt id + updatedAt.
        const data = (
          res?.data as
            { data?: { id?: string; updatedAt?: string } } | undefined
        )?.data;
        savedId = data?.id ?? null;
        savedUpdatedAt = data?.updatedAt;
        if (savedId) {
          setCreatedId(savedId);
          // The scans now belong to the saved record; this screen must not offer them again.
          ocr.afterCreated();
        }
      }
      // Refresh optimistic-lock baseline từ response → lưu lần 2 không gửi recordUpdatedAt cũ gây 409.
      if (savedUpdatedAt) setRecordUpdatedAt(savedUpdatedAt);
      recordHolds(sent);
      typing.forget();
      setRereadNotice(null);
      const uploadFailed =
        savedId && documentStageRef.current?.hasStaged()
          ? (await documentStageRef.current.uploadAll(savedId)).failed.length
          : 0;
      return { ok: true, id: savedId, uploadFailed, sent };
    } catch (err: unknown) {
      const response = (
        err as { response?: { status?: number; data?: { code?: string } } }
      )?.response;
      const status = response?.status;
      if (
        status === 409 &&
        response?.data?.code === "DUPLICATE_REVIEW_REQUIRED"
      ) {
        await duplicateReviewRef.current?.verify();
        return { ok: false, id: null };
      }
      if (status === 409) {
        // Lời của máy chủ: trùng giá trị khác với "người khác vừa sửa" — không gộp làm một.
        setErrors([
          loiXungDot(
            err,
            "Vụ việc đã được chỉnh sửa bởi người dùng khác. Vui lòng tải lại trang để xem phiên bản mới nhất trước khi chỉnh sửa.",
          ),
        ]);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        const refused = extractApiError(err);
        const dateReason = refused.code
          ? incidentOffence.dateErrors[refused.code]
          : undefined;
        if (dateReason) {
          // A refused offence date is said next to its cell, and at the top as the other refusals are.
          setOffenceDateServerError(dateReason);
          setErrors([dateReason]);
          document.getElementById("field-ngayXayRa")?.focus();
        } else {
          // The edit also reaches the linked entry of the registers, which may refuse it: said in its words.
          const ofRegisters = refused.code ? stayCodeMessage(refused.code) : undefined;
          setErrors(ofRegisters ? [ofRegisters] : refused.messages);
        }
      }
      return { ok: false, id: null };
    } finally {
      setIsSubmitting(false);
      savingRef.current = false;
    }
  };

  // "Lưu" thường → lưu xong về danh sách (hành vi cũ).
  const onSave = async () => {
    const r = await doSave();
    if (r.uploadFailed) {
      setErrors([
        incidentFormLabels.uploadFailed.replace(
          "{count}",
          String(r.uploadFailed),
        ),
      ]);
      return;
    }
    if (!r.ok) return;
    flashSuccess(isEditMode ? incidentFormLabels.saved.updated(formatHoSoCode(recordCode)) : incidentFormLabels.saved.created);
    navigate("/vu-viec");
  };

  // "Lưu và xuất file" → lưu xong mở popup xuất chứng từ động (không điều hướng tới khi đóng popup).
  const onSaveAndExport = async () => {
    const r = await doSave();
    if (!r.ok) return;
    if (r.uploadFailed) {
      setErrors([
        incidentFormLabels.uploadFailed.replace(
          "{count}",
          String(r.uploadFailed),
        ),
      ]);
      return;
    }
    if (r.id) {
      setExportNavigateOnClose(true);
      setExportForId(r.id);
    } else navigate("/vu-viec"); // không lấy được id → về danh sách (degrade an toàn)
  };

  // Saves without leaving the screen, then opens the suspension dialog on the saved record.
  const saveThenSuspend = async () => {
    const r = await doSave();
    if (!r.ok) return;
    // Typed while the save was on its way: the form holds unsaved changes again, and the notice stays.
    if (!sameValues(latestForm(), r.sent)) return;
    setSaveFirstAsked(false);
    setSuspendOpen(true);
  };

  // Form submit (phím Enter) → lưu thường.
  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    void onSave();
  };

  const handleCancel = () => {
    if (chiXem || confirm("Bạn có chắc muốn hủy? Dữ liệu chưa lưu sẽ mất."))
      navigate("/vu-viec");
  };

  const handleClone = () => {
    if (!id || !canCreate(PERMISSION_RESOURCE.INCIDENTS)) return;
    navigate("/vu-viec/new", {
      state: {
        cloneIncident: cloneIncidentState({ formData, metaState, parityState }),
      },
    });
  };

  // Phím tắt form: F2 Lưu, Esc Hủy, F4 In chứng từ, F3 Xóa (chỉ khi SỬA).
  const deleteModal = useDeleteResourceModalSafe();
  useFormShortcuts({
    onSave: () => void onSave(),
    onCancel: handleCancel,
    onExportDocs: () => {
      if (id) {
        setExportNavigateOnClose(false);
        setExportForId(id);
      } else void onSaveAndExport();
    },
    onDelete: () => {
      if (id && deleteModal) {
        deleteModal.open({
          resourceType: "incidents",
          recordId: id,
          recordLabel: formatHoSoCode(recordCode) || undefined,
          onSuccess: () => navigate("/vu-viec"),
        });
      }
    },
    // Đồng bộ rule với danh sách: chỉ xóa khi trạng thái = Tiếp nhận (incidents/row-actions.ts).
    canDelete:
      isEditMode && !chiXem && recordStatus === IncidentStatus.TIEP_NHAN,
    onReset: () => {
      // EDIT → route tạo mới (tránh ghi đè bản ghi cũ); CREATE → reload để sạch mọi state.
      if (
        !confirm("Làm trống form và nhập lại từ đầu? Dữ liệu chưa lưu sẽ mất.")
      )
        return;
      if (isEditMode) navigate("/vu-viec/new");
      else window.location.reload();
    },
  });
  const update = <K extends keyof IncidentFormData>(
    field: K,
    value: IncidentFormData[K],
  ) => setFormData((prev) => ({ ...prev, [field]: value }));

  const inputClass =
    "w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500";
  const labelClass = "block text-sm font-medium text-slate-700 mb-2";

  // The rule of the list's row action: received, writable (unsaid = as before), a status that may be suspended.
  const maySuspend =
    isEditMode &&
    Boolean(id) &&
    canSuspendIncident({
      status: recordStatus,
      intakeStage: recordIntakeStage,
      quyenGhi,
    }) &&
    canEdit(PERMISSION_RESOURCE.INCIDENTS);

  if (isLoadingData) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <Loader2 className="w-8 h-8 text-blue-500 mx-auto mb-3 animate-spin" />
          <p className="text-slate-500 font-medium">
            Đang tải dữ liệu vụ việc...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6" data-testid="incident-form-page" {...typing.watch}>
      {cloneInput && !isEditMode ? (
        <div
          role="status"
          data-testid="incident-clone-review"
          className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        >
          {incidentFormLabels.clone.reviewNotice}
        </div>
      ) : null}
      {isEditMode && id && recordUpdatedAt && (
        <IncidentHandoffPanel
          incidentId={id}
          updatedAt={recordUpdatedAt}
          intakeStage={recordIntakeStage}
          onChanged={readRecordAgain}
        />
      )}
      {readOnly &&
        id &&
        quyenGhi === true &&
        canEdit(PERMISSION_RESOURCE.INCIDENTS) &&
        canProsecuteIncident({
          status: recordStatus,
          intakeStage: recordIntakeStage,
        }) && (
          <button
            type="button"
            data-testid="incident-detail-prosecute-btn"
            className="rounded-lg bg-amber-600 px-4 py-2 font-medium text-white"
            onClick={() => {
              if (window.confirm("Khởi tố thành vụ án từ vụ việc này?"))
                navigate(
                  "/cases/new?linkedIncidentId=" +
                    encodeURIComponent(id) +
                    "&caseProvenance=FROM_INCIDENT&expectedIncidentUpdatedAt=" +
                    encodeURIComponent(recordUpdatedAt ?? ""),
                );
            }}
          >
            Khởi tố thành vụ án
          </button>
        )}
      <FormActionBar
        title={
          readOnly
            ? "Xem Vụ việc"
            : isEditMode
              ? "Cập nhật Vụ việc"
              : "Thêm mới Vụ việc"
        }
        subtitle={
          readOnly
            ? `Thông tin vụ việc${recordCode ? ` · STT ${formatHoSoCode(recordCode)}` : ""}`
            : isEditMode
              ? `Chỉnh sửa vụ việc${recordCode ? ` · STT ${formatHoSoCode(recordCode)}` : ""}`
              : "Nhập thông tin vụ việc mới"
        }
        onBack={handleCancel}
        onCancel={chiXem ? undefined : handleCancel}
        cancelTestId="btn-cancel-top"
        editAction={
          readOnly &&
          quyenGhi === true &&
          canEdit(PERMISSION_RESOURCE.INCIDENTS)
            ? {
                label: "Chỉnh sửa",
                onClick: () => navigate(`/vu-viec/${id}/edit`),
                testId: "btn-edit-incident",
              }
            : undefined
        }
        cloneAction={
          isEditMode && canCreate(PERMISSION_RESOURCE.INCIDENTS)
            ? {
                label: incidentFormLabels.clone.action,
                onClick: handleClone,
                testId: "btn-clone-incident",
              }
            : undefined
        }
        printAction={
          isEditMode && id
            ? {
                label: "In chứng từ",
                onClick: () => {
                  setExportNavigateOnClose(false);
                  setExportForId(id);
                },
                testId: "btn-print-docs",
              }
            : undefined
        }
        saveAction={
          !chiXem ? (
            <SaveSplitButton
              onSave={onSave}
              onSaveAndExport={onSaveAndExport}
              isSubmitting={isSubmitting}
              disabled={reread !== null}
              label={isEditMode ? "Cập nhật" : "Lưu vụ việc"}
              idPrefix="btn-save-top"
              mainTestId="btn-save-top"
            />
          ) : undefined
        }
      />
      {isEditMode && recordStatus ? (
        <div
          className="flex items-center gap-2 text-sm"
          data-testid="incident-current-status"
        >
          <span className="font-medium text-slate-600">Trạng thái:</span>
          <span
            className={`rounded-full px-2.5 py-1 font-medium ${INCIDENT_STATUS_BADGE[recordStatus as IncidentStatus] ?? "bg-slate-100 text-slate-700"}`}
          >
            {INCIDENT_STATUS_LABEL[recordStatus as IncidentStatus] ??
              recordStatus}
          </span>
          {maySuspend && (
            <button
              type="button"
              data-testid="btn-suspend-incident"
              className="ml-2 rounded-lg border border-amber-300 bg-white px-3 py-1 font-medium text-amber-800 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={reread !== null}
              onClick={() => (dirty ? setSaveFirstAsked(true) : setSuspendOpen(true))}
            >
              {stayRegisterTexts.suspendIncident.action}
            </button>
          )}
        </div>
      ) : null}
      {reread ? (
        <div
          role={reread === "failed" ? "alert" : "status"}
          data-testid="reread-state"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <p>{incidentStatus.reread[reread]}</p>
          {reread === "failed" && (
            <button type="button" data-testid="btn-reread-retry" className={NOTICE_BUTTON} onClick={readRecordAgain}>
              {incidentStatus.reread.retry}
            </button>
          )}
        </div>
      ) : null}
      {rereadNotice && dirty ? (
        <div
          role="alert"
          data-testid="reread-notice"
          className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          {incidentStatus.reread[rereadNotice]}
        </div>
      ) : null}
      {saveFirstAsked && dirty && maySuspend ? (
        <div
          role="alert"
          data-testid="suspend-save-first"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <p>{chiXem ? incidentStatus.unsaved.saveFirstOnView : incidentStatus.unsaved.saveFirst}</p>
          {chiXem ? (
            // The view screen saves nothing: the edit screen still holds what was typed.
            <button
              type="button"
              data-testid="btn-open-to-save"
              className={NOTICE_BUTTON}
              onClick={() => navigate(`/vu-viec/${id}/edit`)}
            >
              {incidentStatus.unsaved.openToSave}
            </button>
          ) : (
            <button
              type="button"
              data-testid="btn-save-then-suspend"
              className={NOTICE_BUTTON}
              onClick={() => void saveThenSuspend()}
              disabled={isSubmitting || reread !== null}
            >
              {incidentStatus.unsaved.saveThenSuspend}
            </button>
          )}
        </div>
      ) : null}
      {/* Not only while suspended: after a restoration the band still leads back to the entry (AC-39). */}
      {isEditMode && id ? <RegisterLinkBanner incidentId={id} /> : null}
      {suspendOpen && id ? (
        <SuspendIncidentDialog
          incidentId={id}
          expectedUpdatedAt={recordUpdatedAt}
          onSuspended={() => setRereadOnClose(true)}
          onReload={() => setRereadOnClose(true)}
          onClose={() => {
            setSuspendOpen(false);
            // Read the incident again once the dialog is closed, so the form does not change under its notice.
            if (rereadOnClose) {
              setRereadOnClose(false);
              readRecordAgain();
            }
          }}
        />
      ) : null}

      {errors.length > 0 && (
        <div
          className="bg-red-50 border border-red-200 rounded-lg p-4"
          data-testid="validation-errors"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div>
              <h3 className="font-medium text-red-800 mb-2">
                Vui lòng kiểm tra:
              </h3>
              <ul className="list-disc list-inside">
                {errors.map((e, i) => (
                  <li key={i} className="text-sm text-red-700">
                    {e}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* The view page is read-only by itself: "outside your write scope" only when the server says so (BH-5). */}
      {chiXem && quyenGhi === false && <BangChiXem loai="Vụ việc" />}

      <form
        onSubmit={(e) => void handleSubmit(e)}
        onKeyDown={handleFormKeyDown}
        className="space-y-6"
      >
        {isEditMode && sourcePetitionId && <SourcePetitionLine petitionId={sourcePetitionId} />}
        {/* Truy nguyên hệ cũ — STT + STT cũ (vụ việc di trú) */}
        {isEditMode &&
          legacyRaw &&
          Boolean(legacyRaw.stt || legacyRaw.stt_cu) && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2 text-sm text-amber-800">
              <span className="font-semibold">Mã hồ sơ gốc (hệ cũ):</span>{" "}
              {legacyRaw.stt ? `STT ${String(legacyRaw.stt)}` : ""}
              {legacyRaw.stt_cu ? ` · STT cũ ${String(legacyRaw.stt_cu)}` : ""}
              <span className="text-amber-600">
                {" "}
                — để tra lại dữ liệu hệ thống cũ
              </span>
            </div>
          )}
        {/* Submit ẩn: giữ hành vi Enter-to-submit của <form> sau khi nút Lưu chuyển sang
            SaveSplitButton (type=button). Không hiển thị, không phá layout. */}
        <button
          type="submit"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          disabled={isSubmitting}
        />

        {!chiXem && (
          <RecordDuplicateReview
            ref={duplicateReviewRef}
            kind="incident"
            name={formData.name}
            reporter={formData.benVu}
            idNumber={formData.cmndNguoiToGiac}
            phone={formData.sdtNguoiToGiac}
            content={formData.description}
            date={formData.ngayDeXuat || formData.ngayXayRa}
            location={formData.diaChiXayRa}
            excludeId={effectiveId ?? undefined}
          />
        )}

        {isEditMode && id && (
          <OcrRereadPanel
            entity="INCIDENT"
            recordId={id}
            access={INCIDENT_OCR_ACCESS}
            form={formData}
            setForm={setFormData}
            toFormPath={(field) => dichLuu(field as CaseFieldPath)}
            captionOf={(field) => INCIDENT_CAPTION_BY_FIELD.get(field) ?? field}
            visible={!chiXem}
          />
        )}
        <OcrIntakeSection
          ocr={ocr}
          visible={!isEditMode && createdId === null && !chiXem}
          captionOf={(field) => INCIDENT_CAPTION_BY_FIELD.get(field) ?? field}
        />

        {/* Thanh tab theo đúng bộ 10 tab của hệ cũ — đúng tên, đúng thứ tự.
            Hệ cũ dùng chung form `/doi-1/Them` cho Đơn thư, Vụ việc và Vụ án; đo lại
            27/08/2026 thì nút "Thêm mới" trên màn vụ việc trỏ thẳng tới đó. */}
        <div
          className="flex flex-wrap gap-1 border-b border-slate-200"
          data-testid="thanh-tab-vu-viec"
        >
          {(Object.keys(LEGACY_TAB_LABEL) as LegacyTabId[]).map((t) => (
            <Fragment key={t}>
            <button
              type="button"
              onClick={() => {
                setTabDangMo(t);
                setTabQuyTrinh(null);
              }}
              data-testid={`tab-nut-${t}`}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                tabQuyTrinhDangMo === null && tabDangMo === t
                  ? "border-blue-600 text-blue-700"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              {LEGACY_TAB_LABEL[t]}
            </button>
            {/* The two flow tabs come right after "Thông tin", before the other legacy tabs. */}
            {t === "info" && coTabQuyTrinh && <RecordTabButtons active={tabQuyTrinhDangMo} onSelect={setTabQuyTrinh} />}
            </Fragment>
          ))}
        </div>

        {coTabQuyTrinh && effectiveId && <RecordTabBody kind="INCIDENT" recordId={effectiveId} active={tabQuyTrinhDangMo} />}

        {tabQuyTrinhDangMo === null && tabDangMo !== "info" && (
          <LegacyTabBody
            spec={INCIDENT_LEGACY_SPEC}
            tabId={tabDangMo}
            formData={formData}
            setFormData={setFormData}
            renderOverride={{ ...oRieng, ...registerOwnedCells }}
            pinnedTop={
              registerOwnedOnTab.length > 0 ? (
                <RegisterOwnedNotice kind={StayRecordKind.INCIDENT} recordId={isEditMode ? id : undefined} />
              ) : undefined
            }
            oAn={O_CUA_SO_TDC}
            nhom={NHOM_O_VU_VIEC}
            oDangLoi={oDangLoi}
            sauO={ocr.notes}
            disabled={chiXem}
          />
        )}

        {/* Tab Thông tin luôn ở trong cây — ẩn bằng CSS chứ không tháo, để trạng thái ô nhập
            và ô tải tệp không bị dựng lại mỗi lần đổi tab. */}
        <div className={tabQuyTrinhDangMo === null && tabDangMo === "info" ? "space-y-6" : "hidden"}>
          <LegacyTabBody
            spec={INCIDENT_LEGACY_SPEC}
            tabId="info"
            formData={formData}
            setFormData={setFormData}
            renderOverride={oRieng}
            pinnedTop={
              <IncidentOffenceFields
                capDoToiPham={formData.capDoToiPham}
                ngayXayRa={formData.ngayXayRa}
                onCapDoToiPham={(value) => update("capDoToiPham", value)}
                onNgayXayRa={(value) => {
                  setOffenceDateServerError(undefined);
                  update("ngayXayRa", value);
                }}
                dateError={
                  offenceDateServerError ??
                  (errors.length > 0 &&
                  buildErrors().fields.includes("field-ngayXayRa")
                    ? incidentOffence.dateAfterDetected
                    : undefined)
                }
                dateNote={ocr.notes.ngayXayRa}
                disabled={chiXem}
              />
            }
            nhom={NHOM_O_VU_VIEC}
            oDangLoi={oDangLoi}
            sauO={ocr.notes}
            disabled={chiXem}
          >
            {/* Section 1: Tiep nhan nguon tin */}
            <CollapsibleSection
              title="Tiếp nhận nguồn tin"
              expanded={section1Open}
              onToggle={() => setSection1Open(!section1Open)}
              testId="section-tiep-nhan"
              disabled={chiXem}
            >
              {!isEditMode && (
                <div>
                  <label className={labelClass}>Mã vụ việc</label>
                  <DocNumberPreviewField
                    inputMode="AUTO"
                    value={draftIncidentCode}
                    onChange={() => {}}
                    loading={isDraftLoading}
                  />
                </div>
              )}
              <div>
                <label className={labelClass}>
                  Tên vụ việc <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <FileText className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) => update("name", e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="Nhập tên vụ việc"
                    data-testid="field-name"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <FKSelect
                    label="Loại vụ việc"
                    masterClassType="01"
                    value={formData.incidentType}
                    onChange={(v) => update("incidentType", v)}
                    placeholder="Chọn loại vụ việc"
                    testId="field-incidentType"
                  />
                </div>
                <div>
                  <FKSelect
                    label="Loại nguồn tin (Điều 144 BLTTHS)"
                    value={formData.loaiDonVu}
                    onChange={(v) => update("loaiDonVu", v)}
                    options={LOAI_NGUON_TIN_OPTIONS}
                    placeholder="-- Chọn loại nguồn tin --"
                    canCreate={false}
                    testId="field-loaiDonVu"
                  />
                </div>
              </div>
              {/* v0.31.0.0 — sub-types theo Đ.144 BLTTHS + TT 28/2020/TT-BCA Đ.6 */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <FKSelect
                    label="Nguồn phát tin"
                    value={formData.nguonPhatTin}
                    onChange={(v) => update("nguonPhatTin", v)}
                    options={getNguonPhatTinOptions(formData.loaiDonVu)}
                    placeholder={
                      formData.loaiDonVu
                        ? "-- Chọn nguồn phát tin --"
                        : "Vui lòng chọn Loại nguồn tin trước"
                    }
                    canCreate={false}
                    testId="field-nguonPhatTin"
                  />
                </div>
                <div>
                  <FKSelect
                    label="Phương thức tiếp nhận (TT28 Đ.6)"
                    value={formData.phuongThucTiepNhan}
                    onChange={(v) => update("phuongThucTiepNhan", v)}
                    options={PHUONG_THUC_TIEP_NHAN_OPTIONS}
                    placeholder="-- Chọn phương thức tiếp nhận --"
                    canCreate={false}
                    testId="field-phuongThucTiepNhan"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4"></div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4"></div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>Tổ chức liên quan</label>
                  <input
                    type="text"
                    value={formData.doiTuongToChuc}
                    onChange={(e) => update("doiTuongToChuc", e.target.value)}
                    className={inputClass}
                    placeholder="Tên tổ chức liên quan (nếu có)"
                    data-testid="field-doiTuongToChuc"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className={labelClass}>Ngày phát hiện</label>
                  <div className="relative">
                    <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type="date"
                      value={formData.toDate}
                      onChange={(e) => update("toDate", e.target.value)}
                      className="w-full pl-9 pr-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      data-testid="field-toDate"
                    />
                  </div>
                </div>
                <div>
                  <label className={labelClass}>Ngày tiếp nhận</label>
                </div>
              </div>
            </CollapsibleSection>

            {/* Section 2: Phan cong & Xac minh */}
            <CollapsibleSection
              title="Phân công & Xác minh"
              expanded={section2Open}
              onToggle={() => setSection2Open(!section2Open)}
              testId="section-phan-cong"
              disabled={chiXem}
              action={
                isEditMode &&
                (canDispatch && assignModal && id ? (
                  <button
                    type="button"
                    className="text-sm font-medium text-blue-700 hover:text-blue-800"
                    onClick={() =>
                      assignModal.open({
                        resourceType: "incidents",
                        recordId: id,
                        currentTeamId: formData.assignedTeamId || null,
                        currentInvestigatorId: formData.investigatorId || null,
                        currentUpdatedAt: recordUpdatedAt ?? undefined,
                        onSuccess: (response) => {
                          const envelope =
                            response && typeof response === "object"
                              ? (response as { data?: Record<string, unknown> })
                              : null;
                          const record =
                            envelope?.data ??
                            (response as Record<string, unknown> | null);
                          if (!record || typeof record !== "object") return;
                          const assigned = (current: IncidentFormData) => ({
                            ...current,
                            assignedTeamId:
                              typeof record.assignedTeamId === "string"
                                ? record.assignedTeamId
                                : current.assignedTeamId,
                            investigatorId:
                              typeof record.investigatorId === "string"
                                ? record.investigatorId
                                : "",
                          });
                          setFormData(assigned);
                          // Already saved by the dispatch window: not an unsaved change of this form.
                          rebaseRecord((saved) => ({ ...saved, formData: assigned(saved.formData) }));
                          if (typeof record.updatedAt === "string")
                            setRecordUpdatedAt(record.updatedAt);
                          if (typeof record.status === "string")
                            setRecordStatus(record.status);
                        },
                      })
                    }
                    data-testid="btn-assign-incident-form"
                  >
                    Phân công lại qua quy trình điều phối
                  </button>
                ) : (
                  <p className="text-xs text-slate-500">
                    Phân công chỉ được thay đổi bởi người có quyền điều phối.
                  </p>
                ))
              }
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <fieldset disabled={isEditMode} className="contents">
                    <FKSelect
                      label="Điều tra viên"
                      value={formData.investigatorId}
                      onChange={(v) => update("investigatorId", v)}
                      groups={nhomDieuTraVien}
                      loading={dangTaiCanBo}
                      loadFailed={officersFailed}
                      placeholder="Chọn điều tra viên"
                      searchPlaceholder="Gõ tên cán bộ hoặc tên tổ"
                      testId="field-investigatorId"
                    />
                  </fieldset>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>Thời hạn giải quyết</label>
                  <div className="relative">
                    <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type="date"
                      value={formData.deadline}
                      onChange={(e) => update("deadline", e.target.value)}
                      className="w-full pl-9 pr-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      data-testid="field-deadline"
                    />
                  </div>
                </div>
                <div>
                  <FKSelect
                    label="Cán bộ nhập"
                    value={formData.canBoNhapId}
                    onChange={(v) => update("canBoNhapId", v)}
                    groups={nhomCanBoNhap}
                    loading={dangTaiCanBo}
                    loadFailed={officersFailed}
                    placeholder="Chọn cán bộ nhập"
                    searchPlaceholder="Gõ tên cán bộ hoặc tên tổ"
                    testId="field-canBoNhapId"
                  />
                </div>
              </div>
            </CollapsibleSection>

            {/* Section 3: Ket qua giai quyet — PR 5 v0.38.4.0 theo Wireframe 5 plan */}
            <CollapsibleSection
              title="Kết quả xử lý vụ việc"
              expanded={section3Open}
              onToggle={() => setSection3Open(!section3Open)}
              testId="section-ket-qua"
              disabled={chiXem}
            >
              {/* Loại kết quả (chuẩn hóa enum) + Số quyết định */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>Loại kết quả</label>
                  <select
                    value={formData.loaiKetQua}
                    onChange={(e) => update("loaiKetQua", e.target.value)}
                    className={inputClass}
                    data-testid="field-loaiKetQua"
                  >
                    <option value="">-- Chọn loại kết quả --</option>
                    <option value="KHOI_TO">Khởi tố vụ án</option>
                    <option value="KHONG_KHOI_TO">Không khởi tố</option>
                    <option value="TAM_DINH_CHI">Tạm đình chỉ</option>
                    <option value="CHUYEN_HO_SO">Chuyển hồ sơ cấp khác</option>
                    <option value="DINH_CHI">Đình chỉ</option>
                    <option value="KHAC">Khác</option>
                  </select>
                  <p className="mt-1 text-xs text-slate-500">
                    Loại kết quả chuẩn hóa cho báo cáo TT28/2020/TT-BCA.
                  </p>
                </div>
                <div>
                  <label className={labelClass}>Số quyết định</label>
                  <input
                    type="text"
                    value={formData.soQuyetDinh}
                    onChange={(e) => update("soQuyetDinh", e.target.value)}
                    className={inputClass}
                    placeholder="VD: QD-2026-042"
                    data-testid="field-soQuyetDinh"
                  />
                </div>
                {/* Field-parity hệ thống cũ (giai đoạn nguồn tin) */}
              </div>

              {/* Mô tả chi tiết (free-form text — giữ field ketQuaXuLy cũ, đổi caption) */}

              {/* Ngày + Người ra quyết định */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>Ngày ra quyết định</label>
                  <div className="relative">
                    <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type="date"
                      value={formData.ngayQuyetDinh}
                      onChange={(e) => update("ngayQuyetDinh", e.target.value)}
                      className="w-full pl-9 pr-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      data-testid="field-ngayQuyetDinh"
                    />
                  </div>
                </div>
                <div>
                  <label className={labelClass}>Người ra quyết định</label>
                  <input
                    type="text"
                    value={formData.nguoiQuyetDinh}
                    onChange={(e) => update("nguoiQuyetDinh", e.target.value)}
                    className={inputClass}
                    placeholder="Người ra quyết định"
                    data-testid="field-nguoiQuyetDinh"
                  />
                </div>
              </div>

              {/* 📌 Sub-group Tham chiếu pháp lý — Wireframe 5 plan */}
              <div className="mt-6 pt-6 border-t border-slate-200">
                <p className="text-sm font-medium text-slate-700 mb-3">
                  📌 Tham chiếu pháp lý (tùy chọn — ghi nhận khi cần audit)
                </p>

                {/* Căn cứ khởi tố (Đ.143 BLTTHS) — code khớp CaseProvenance enum */}
                <FKSelect
                  label="Căn cứ khởi tố vụ án (Đ.143 BLTTHS) — nếu khởi tố"
                  value={formData.canCuKhoiToCode}
                  onChange={(v) => update("canCuKhoiToCode", v)}
                  directoryType="CAN_CU_KHOI_TO"
                  placeholder="-- Chọn căn cứ (nếu có) --"
                  canCreate={false}
                  testId="field-canCuKhoiToCode"
                />
                <p className="mt-1 mb-4 text-xs text-slate-500">
                  7 căn cứ chuẩn theo BLTTHS Đ.143. Có thể bỏ trống. Khi convert
                  vụ việc → vụ án, giá trị này tự transfer sang
                  Case.caseProvenance.
                </p>

                {/* Lý do không khởi tố Đ.157 — PR-8 MULTI: chọn nhiều căn cứ */}
                <p className="mt-1 text-xs text-slate-500">
                  7 căn cứ chuẩn theo BLTTHS Đ.157. Luôn hiển thị (pháp lý quan
                  trọng).
                </p>
              </div>

              {/* Entry path 3 — Button "Khởi tố thành vụ án" (anh confirm) */}
              {!isEditMode ||
              !id ||
              chiXem ||
              !canProsecuteIncident({
                status: recordStatus,
                intakeStage: recordIntakeStage,
              }) ? null : (
                <div className="mt-6 pt-6 border-t border-slate-200">
                  <p className="text-sm text-slate-600 mb-3">
                    ℹ️ Nếu đã quyết định khởi tố, click nút bên dưới để tạo hồ
                    sơ vụ án:
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          "Khởi tố vụ án từ vụ việc này?\n\n" +
                            "Sẽ tạo vụ án mới liên kết với vụ việc " +
                            (formData.name || id) +
                            ".\n" +
                            "Bạn có thể bổ sung thông tin chi tiết ở bước sau.",
                        )
                      ) {
                        // HOTFIX (codex P1): include expectedIncidentUpdatedAt cho optimistic lock
                        const updatedAt =
                          recordUpdatedAt ?? new Date().toISOString();
                        navigate(
                          `/cases/new?linkedIncidentId=${id}&caseProvenance=FROM_INCIDENT&expectedIncidentUpdatedAt=${encodeURIComponent(updatedAt)}`,
                        );
                      }
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 text-sm font-medium"
                    data-testid="incident-form-prosecute-btn"
                  >
                    <Target className="w-4 h-4" />
                    Khởi tố thành vụ án
                  </button>
                </div>
              )}
            </CollapsibleSection>

            {/* Section 4: Tam dinh chi & Phuc hoi */}
            <CollapsibleSection
              title="Tạm đình chỉ & Phục hồi"
              expanded={section4Open}
              onToggle={() => setSection4Open(!section4Open)}
              testId="section-tam-dinh-chi"
              disabled={chiXem}
            >
              {/* A column the registers write: shown, not typed, since a save does not send it (BR-21, AC-R06). */}
              <RegisterOwnedCell
                field="lyDoTamDinhChi"
                label="Lý do tạm đình chỉ (ghi chú thêm)"
                kind="text"
                value={formData.lyDoTamDinhChi}
              />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>Tình trạng thời hiệu</label>
                  <input
                    type="text"
                    value={formData.tinhTrangThoiHieu}
                    onChange={(e) =>
                      update("tinhTrangThoiHieu", e.target.value)
                    }
                    className={inputClass}
                    placeholder="Tình trạng thời hiệu"
                    data-testid="field-tinhTrangThoiHieu"
                  />
                </div>
                <div>
                  {/* Ô CHỌN, không phải ô gõ: hệ cũ vốn là `<select>` lưu bằng mã. Để ô gõ thì cán
                  bộ nhập chữ tự do và cột lại lẫn số với chữ như trước 28/08/2026.
                  `optionsGiuGiaTriLa` giữ 118 hồ sơ đang mang chữ ngoài danh sách — thiếu nó là
                  lần lưu kế tiếp xoá mất chữ ấy mà không ai biết. */}
                  <label className={labelClass} htmlFor="field-tinhTrangHoSo">
                    Tình trạng hồ sơ
                  </label>
                  <select
                    id="field-tinhTrangHoSo"
                    value={formData.tinhTrangHoSo}
                    onChange={(e) => update("tinhTrangHoSo", e.target.value)}
                    className={inputClass}
                    data-testid="field-tinhTrangHoSo"
                  >
                    <option value="">-- Chưa chọn --</option>
                    {optionsGiuGiaTriLa(
                      TINH_TRANG_OPTIONS.VU_VIEC,
                      formData.tinhTrangHoSo,
                    ).map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4"></div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4"></div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4"></div>
            </CollapsibleSection>
          </LegacyTabBody>
        </div>
        {/* Tài liệu: tạo mới giữ file tạm; hồ sơ đã có id tải trực tiếp. */}
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6">
          {isEditMode && id ? (
            <EntityDocumentsTab
              entityKind="incident"
              entityId={id}
              chiXem={chiXem}
            />
          ) : (
            <PetitionCreateDocumentsStage
              ref={documentStageRef}
              entityKind="incident"
            />
          )}
        </div>

        {/* Actions */}
        {/* Cột typed field-parity (di trú) — ô nhập chính thức, ghi thẳng cột */}
        {isEditMode && (
          <LegacyParityFields
            entity="incident"
            values={parityState}
            onChange={(col, v) =>
              setParityState((prev) => ({ ...prev, [col]: v }))
            }
            readOnly={chiXem}
          />
        )}
        {/* Trường hệ cũ chỉnh sửa được (mọi field cũ) + panel tham khảo đầy đủ */}
        {isEditMode && (
          <DynamicLegacyFields
            entity="incident"
            values={metaState}
            onChange={(k, v) => setMetaState((prev) => ({ ...prev, [k]: v }))}
            readOnly={chiXem}
          />
        )}
        {isEditMode && <LegacyRawPanel raw={legacyRaw} />}

        <FormActionBar
          actionsOnly
          testId="form-action-bar-bottom"
          onCancel={handleCancel}
          cancelLabel={chiXem ? formActions.back : undefined}
          cancelTestId="btn-cancel"
          cloneAction={
            isEditMode && canCreate(PERMISSION_RESOURCE.INCIDENTS)
              ? {
                  label: incidentFormLabels.clone.action,
                  onClick: handleClone,
                  testId: "btn-clone-incident-bottom",
                }
              : undefined
          }
          printAction={
            isEditMode && id
              ? {
                  label: "In chứng từ",
                  onClick: () => {
                    setExportNavigateOnClose(false);
                    setExportForId(id);
                  },
                  testId: "btn-print-docs-bottom",
                }
              : undefined
          }
          saveAction={
            !chiXem ? (
              <SaveSplitButton
                onSave={onSave}
                onSaveAndExport={onSaveAndExport}
                isSubmitting={isSubmitting}
                disabled={reread !== null}
                label={isEditMode ? "Cập nhật" : "Lưu vụ việc"}
                idPrefix="btn-save"
                mainTestId="btn-save"
              />
            ) : undefined
          }
        />
      </form>

      {/* Epic vụ việc/vụ án PR3 — popup xuất chứng từ động (mẫu admin upload) */}
      {exportForId && (
        <DynamicExportDocumentsModal
          chiXem={chiXem}
          entity="incidents"
          entityId={exportForId}
          onClose={() => {
            setExportForId(null);
            if (exportNavigateOnClose) navigate("/vu-viec");
          }}
        />
      )}
    </div>
  );
}

export default IncidentFormPage;
