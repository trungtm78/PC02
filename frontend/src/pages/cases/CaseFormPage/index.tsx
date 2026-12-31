import { randomUUID } from "@/lib/uuid";
import { DynamicLegacyFields } from "@/components/DynamicLegacyFields";
import { LegacyParityFields } from "@/components/LegacyParityFields";
import { LEGACY_PARITY_FIELDS } from "@/shared/legacy/legacyParityFields.generated";
import { LEGACY_FORM_OWNED_COLUMNS } from "@/features/cases/legacy-form-layout.def";
import { inMainForm } from "@/shared/legacy/shownFieldKeys";
import { LegacyRawPanel } from "@/components/LegacyRawPanel";
import { useState, useEffect, useMemo, useRef } from "react";
import { applyCaseFormDefaults } from './case-form-defaults';
import { caseDraftKey, clearCaseDraft, decodeCaseDraft, encodeCaseDraft, keepEditedCaseCode, legacyDraftMatches, LEGACY_CASE_DRAFT_KEY } from './draft-identity';
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "@/lib/api";
import { loiXungDot } from "@/lib/api-errors";
import { CaseRegisterLink } from "@/features/stay-register/components/CaseRegisterLink";
import { CaseFormStatusMove, type StayMoveRoute } from "@/features/stay-register/components/CaseFormStatusMove";
import { StayCaseDialog, type StayCaseResponse } from "@/features/stay-register/components/StayCaseDialog";
import { caseStayMove, opensDirectStayDialog } from "@/features/stay-register/caseStayMove";
import { CASE_REGISTER_OWNED_FIELDS } from "@/features/stay-register/registerOwnedFields";
import { stayCodeMessage } from "@/features/stay-register/errors";
import { documentNumbersApi } from "@/features/document-numbers/api";
import { BangChiXem } from "@/components/shared/BangChiXem";
import { FormActionBar } from "@/components/shared/FormActionBar";
import { formatHoSoCode } from "@/components/shared/ListPageShell/hoSoCode";
import { SaveSplitButton } from "@/features/petitions/components/SaveSplitButton";
import { DynamicExportDocumentsModal } from "@/features/document-templates/components/DynamicExportDocumentsModal";
import { PetitionCreateDocumentsStage, type PetitionStageHandle } from "@/features/petitions/components/PetitionCreateDocumentsStage";
import { RecordDuplicateReview, type RecordDuplicateReviewHandle } from "@/components/inputs/RecordDuplicateReview";
import { useFormDefaults } from "@/hooks/useFormDefaults";
import { CASE_LEGACY_SPEC, type CaseFieldPath } from "@/features/cases/legacy-form-layout.def";
import { OcrIntakeSection } from "@/features/ocr-import/OcrIntakeSection";
import { OcrRereadPanel } from "@/features/ocr-import/OcrRereadPanel";
import type { FormAccess } from "@/features/ocr-import/fillPlan";
import { useOcrFormIntake } from "@/features/ocr-import/useOcrFormIntake";
import { useFormShortcuts } from "@/hooks/useFormShortcuts";
import { useFormErrorNavigation } from "@/hooks/useFormErrorNavigation";
import { useDeleteResourceModalSafe } from "@/features/_shared/modals/DeleteResourceModalContext";
import { CaseStatus } from "@/shared/enums/generated";
import { useOfficerOptions } from "@/hooks/useOfficerOptions";
import { usePermission } from "@/hooks/usePermission";
import { PERMISSION_RESOURCE } from "@/shared/enums/permissions";
import { caseForm as caseFormLabels } from "@/locales/vi";
import { useLeaveGuard } from "@/lib/useLeaveGuard";
import { useTyped } from "@/hooks/useTyped";
import { cloneCaseState, hasUnchangedClonedDecisionNumber, mapPersistedCaseChildren } from "./clone-case";
import type { CaseCloneState, PersistedEvidence, PersistedSubject } from "./clone-case";
import {
  FileText,
  AlertTriangle,
  Scale,
  Users,
  Package,
  FolderOpen,
  BarChart3,
  Video,
  Shield,
  ArrowRightLeft,
} from "lucide-react";
import { TabBar } from "@/components/shared/TabBar";
import type { TabItem } from "@/components/shared/TabBar";
import type { TabId, Subject, Evidence, MediaFile, CaseFormData, TabProps } from "./types";
import { INITIAL_FORM_DATA } from "./types";
import { buildCreateCasePayload } from "./buildCreateCasePayload";
import { normalizeCanonicalCasePayload, preserveUnchangedCaseFallbacks } from '@/features/cases/canonical-fields';
import { CaseCustomFields } from '@/features/cases/CaseCustomFields';
import { useCaseFieldSchema } from '@/features/cases/useCaseFieldSchema';
import { useCaseCapabilities } from '@/features/cases/useCaseCapabilities';
import { CaseFieldPolicyProvider, nativeFieldAllowed, omitDeniedNativeFields, type NativeFieldPolicy } from '@/features/cases/native-field-policy';
import { hydrateFormFromUrl } from "./hydrateFormFromUrl"; // PR 3 + hotfix #112
import { PreSaveSummaryModal } from "./PreSaveSummaryModal"; // PR 3 v0.38.2.0
import { mergeCaseApiToFormData } from "./mergeCaseApiToFormData";
import { loadCaseMediaDocuments, prepareMediaFile, uploadPendingMedia } from './media-upload';
import { taiMucConDaCo } from "./taiMucConDaCo";
import { caseDetailReads } from "@/locales/caseDetailReads.vi";
import type { MucDaCo } from "./tabs";
import {
  TabInfo,
  TabIncident,
  TabCase,
  TabSubjects,
  TabIncidentTDC,
  TabCaseTDC,
  TabEvidence,
  TabBusinessFiles,
  TabStatistics,
  TabMedia,
  TabUyThac,
} from "./tabs";
import { SubjectModal, EvidenceModal } from "./modals";
import { formatVNDateTime, today } from "@/lib/dates";
import { RecordTabBody } from "@/features/processing-flow/record-tabs/RecordTabs";
import { recordTabItems, useRecordTabsAvailable, type RecordTabId } from "@/features/processing-flow/record-tabs/tabAvailability";
import { recordTabFromSearch } from "@/features/processing-flow/record-tabs/recordLink";

// ─── Tab Configuration ──────────────────────────────────────────────────────

const TABS: TabItem<TabId>[] = [
  { id: "info",           label: "Thông tin",       icon: <FileText className="w-4 h-4" /> },
  { id: "incident",       label: "Vụ việc",          icon: <AlertTriangle className="w-4 h-4" /> },
  { id: "case",           label: "Vụ án",            icon: <Scale className="w-4 h-4" /> },
  { id: "subjects",       label: "ĐTBS",             icon: <Users className="w-4 h-4" /> },
  { id: "incident-tdc",   label: "Vụ việc TĐC",      icon: <AlertTriangle className="w-4 h-4" /> },
  { id: "case-tdc",       label: "Vụ án TĐC",        icon: <Shield className="w-4 h-4" /> },
  { id: "evidence",       label: "Vật chứng",        icon: <Package className="w-4 h-4" /> },
  { id: "business-files", label: "Hồ sơ nghiệp vụ", icon: <FolderOpen className="w-4 h-4" /> },
  { id: "statistics",     label: "TK 48 trường",     icon: <BarChart3 className="w-4 h-4" /> },
  { id: "media",          label: "Ghi âm, ghi hình", icon: <Video className="w-4 h-4" /> },
];

// ─── Main Component ─────────────────────────────────────────────────────────

/** The form as the scan-intake code sees it: read and write a field by the name the layout gives it. */
const CASE_OCR_ACCESS: FormAccess<CaseFormData> = {
  read: (form, field) => CASE_LEGACY_SPEC.read(form, field as CaseFieldPath),
  write: (form, field, value) => CASE_LEGACY_SPEC.write(form, field as CaseFieldPath, value),
};

/** The caption of each field on the form, for the lists that name fields outside their place in the layout. */
const CASE_CAPTION_BY_FIELD: ReadonlyMap<string, string> = new Map(
  Object.values(CASE_LEGACY_SPEC.layout).flatMap((items) =>
    items.map((item): [string, string] => [item.field, item.caption]),
  ),
);

function CaseFormPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { canCreate } = usePermission();
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams(); // PR 3 v0.38.2.0 — URL param hydration
  const isEditMode = !!id;
  const routeClone = (location.state as { cloneCase?: unknown } | null)?.cloneCase;
  const cloneInput = !isEditMode && routeClone && typeof routeClone === 'object' && 'formData' in routeClone
    ? routeClone as CaseCloneState
    : null;
  const draftProvenance = searchParams.get('caseProvenance');
  const draftKey = caseDraftKey(draftProvenance);
  // Máy chủ: người mở có GHI được hồ sơ không (luật checkWriteScope, 20/09/2026). false → chỉ xem: ẩn nút ghi, chặn lưu.
  // Thiếu trường (máy chủ cũ) → như trước.
  const [quyenGhi, setQuyenGhi] = useState<boolean | undefined>(undefined);
  const chiXem = isEditMode && quyenGhi === false;

  const returnPath = searchParams.get('returnPath');
  const safeReturn = ['/uy-thac-dieu-tra', '/cases'].includes(returnPath ?? '') ? returnPath! : '/cases';

  // Hai tab "Phân công xử lý" / "Kết quả xử lý" đứng SAU các tab của form, cùng thanh, id riêng (không thuộc TabId).
  const [activeTab, setActiveTab] = useState<TabId | RecordTabId>("info");
  const [manualCaseCodeState, setManualCaseCodeState] = useState({ routeKey: location.key, manual: false });
  const manualCaseCode = manualCaseCodeState.routeKey === location.key && manualCaseCodeState.manual;
  const [showSubjectModal, setShowSubjectModal] = useState(false);
  const [showEvidenceModal, setShowEvidenceModal] = useState(false);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [editingEvidence, setEditingEvidence] = useState<Evidence | null>(null);

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [evidences, setEvidences] = useState<Evidence[]>([]);
  // Form SỬA: mục con ĐÃ CÓ của vụ án (chỉ xem). `subjects`/`evidences` ở trên chỉ là mục THÊM trong lần sửa này.
  // undefined = đang tải, null = tải hỏng.
  const [doiTuongDaCo, setDoiTuongDaCo] = useState<MucDaCo[] | null | undefined>(undefined);
  const [vatChungDaCo, setVatChungDaCo] = useState<MucDaCo[] | null | undefined>(undefined);
  const napMucConDaCo = (caseId: string) => {
    setDoiTuongDaCo(undefined);
    setVatChungDaCo(undefined);
    void taiMucConDaCo(caseId).then((kq) => {
      setDoiTuongDaCo(kq.doiTuong);
      setVatChungDaCo(kq.vatChung);
    });
  };
  const [mediaFiles, setMediaFiles] = useState<MediaFile[]>([]);
  const [mediaError, setMediaError] = useState('');
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const load = async () => {
      try {
        const documents = await loadCaseMediaDocuments(id, async (url) => {
          const response = await api.get<{ data: Array<{ id: string; originalName: string; mimeType: string; size: number; createdAt: string; recordedAt?: string | null; uploadedBy?: { firstName?: string; lastName?: string } }>; total: number }>(url);
          return response.data;
        });
        if (cancelled) return;
        setMediaFiles(documents.map((doc) => ({
          id: doc.id,
          name: doc.originalName,
          type: doc.mimeType,
          size: `${(doc.size / 1024 / 1024).toFixed(2)} MB`,
          uploadDate: formatVNDateTime(new Date(doc.createdAt)),
          uploader: [doc.uploadedBy?.firstName, doc.uploadedBy?.lastName].filter(Boolean).join(' '),
          recordDate: doc.recordedAt ?? undefined,
        })));
        setMediaError('');
      } catch {
        if (!cancelled) setMediaError(caseFormLabels.media.listFailed);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [id]);
  // PR 3 v0.38.2.0 — Pre-save summary modal state
  const [showPreSaveSummary, setShowPreSaveSummary] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const customFieldSchema = useCaseFieldSchema(id ?? createdId ?? cloneInput?.cloneSourceCaseId ?? undefined);
  const governanceAccess = useCaseCapabilities(id ?? createdId ?? undefined);
  const nativePolicies: NativeFieldPolicy[] = [...(customFieldSchema.schema?.definition.fieldPolicies ?? []), ...(isEditMode && governanceAccess.capabilities.enabled === true ? ['handler', 'assignedTeamId', 'status'].map(key => ({ key, sensitivity: 'NORMAL', readable: true, writable: false })) : [])];
  const documentStageRef = useRef<PetitionStageHandle>(null);
  const duplicateReviewRef = useRef<RecordDuplicateReviewHandle>(null);
  const [isCloning, setIsCloning] = useState(false);
  const [cloneError, setCloneError] = useState<string | null>(null);
  // Export chứng từ động (epic vụ việc/vụ án PR3) — id record để mở modal sau khi lưu / In trực tiếp.
  const [exportForId, setExportForId] = useState<string | null>(null);
  // Khi mở modal qua "Lưu và xuất file" → đóng modal thì điều hướng về danh sách;
  // khi mở qua nút "In chứng từ" (edit mode) → ở lại form.
  const [exportNavigateOnClose, setExportNavigateOnClose] = useState(false);
  // intent của lượt lưu hiện tại (ref tránh stale closure khi confirm qua PreSaveSummaryModal).
  const exportAfterSaveRef = useRef(false);
  // [codex P2] guard in-flight đồng bộ: chặn lượt lưu thứ 2 chồng lấn (đổi intent / double-submit)
  // trước khi setIsSaving kịp disable nút.
  const savingRef = useRef(false);

  const [formData, setFormData] = useState<CaseFormData>(INITIAL_FORM_DATA);
  // Reload, back and menu clicks ask before typed cells are lost (BH-13). A person who may only read types nothing.
  const typing = useTyped();
  useLeaveGuard(typing.typed && !chiXem, caseFormLabels.leave);
  const manualCaseCodeInput = manualCaseCode || (isEditMode && !!formData.caseCode && !/^\d{4}-\d+$/.test(formData.caseCode));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [showDraftBanner, setShowDraftBanner] = useState(false);
  const [isDraftCodeLoading, setIsDraftCodeLoading] = useState(!isEditMode);

  const defaults = useFormDefaults();

  useEffect(() => {
    if (!cloneInput) return;
    setFormData(cloneInput.formData);
    setParityState(cloneInput.parityState);
    setMetaState(cloneInput.metaState);
    setSubjects(cloneInput.subjects);
    setEvidences(cloneInput.evidences);
    setShowDraftBanner(false);
  }, [cloneInput]);

  // v0.42 — Fetch draft caseCode preview on create mode mount.
  useEffect(() => {
    if (isEditMode) return;
    setIsDraftCodeLoading(true);
    documentNumbersApi.draft('CASE')
      .then((r) => setFormData((prev) => ({ ...prev, caseCode: keepEditedCaseCode(prev.caseCode, r.previewNumber) })))
      .catch((err) => console.error('draft fetch failed:', err))
      .finally(() => setIsDraftCodeLoading(false));
  }, [isEditMode, searchParams]);

  // A restored draft that pointed at scans: the reference waits here until the scan-intake hook (declared below) exists.
  const [pendingOcrRestore, setPendingOcrRestore] = useState<{ sessionId: string; analysisId: string } | undefined>(undefined);

  // Load draft from localStorage on mount (only when creating, not editing)
  useEffect(() => {
    if (!isEditMode && !cloneInput) {
      try {
        const saved = localStorage.getItem(draftKey);
        if (saved) {
          const restored = decodeCaseDraft(saved);
          if (restored) {
            setFormData(restored.formData);
            setParityState(restored.parityState);
            setMetaState(restored.metaState);
            setSubjects(restored.subjects);
            setEvidences(restored.evidences);
            setShowDraftBanner(true);
            setPendingOcrRestore(restored.ocr);
          }
        } else {
          const legacy = localStorage.getItem(LEGACY_CASE_DRAFT_KEY);
          if (legacy) {
            const parsed: unknown = JSON.parse(legacy);
            if (legacyDraftMatches(parsed, draftProvenance)) {
              const restored = decodeCaseDraft(legacy);
              if (restored) {
                setFormData(restored.formData);
                setParityState(restored.parityState);
                setMetaState(restored.metaState);
                setSubjects(restored.subjects);
                setEvidences(restored.evidences);
                setShowDraftBanner(true);
              }
            }
          }
        }
      } catch (error) { console.warn('Unable to restore case draft', error); }
    }
  }, [isEditMode, draftKey, draftProvenance, cloneInput]);

  // PR 3 v0.38.2.0 + Hotfix #112 — URL param hydration extracted to testable helper.
  // Entry path 2/3: button "Khởi tố thành vụ án" navigate với linkedIncidentId +
  // caseProvenance + expectedIncidentUpdatedAt. Helper hydrate vào formData.
  // Tested: urlHydration.test.ts (TDD red-green-restore verified).
  //
  // Bug 1 fix: Edit mode KHÔNG skip toàn bộ — chỉ skip các trường link (linkedIncidentId,
  // expectedIncidentUpdatedAt) vì chúng đã có từ API. Nhưng caseProvenance cần được set
  // ngay từ URL để tab UTDT hiển thị tức thì (không flash trống trước khi API trả về).
  // API response sau đó sẽ override đúng giá trị từ DB qua mergeCaseApiToFormData.
  useEffect(() => {
    const urlCaseProvenance = searchParams.get('caseProvenance');
    if (isEditMode) {
      // Trong edit mode: chỉ apply caseProvenance từ URL (để tab hiện ngay)
      // linkedIncidentId / expectedIncidentUpdatedAt bỏ qua — API sẽ lo
      if (urlCaseProvenance) {
        setFormData((prev) => ({ ...prev, caseProvenance: urlCaseProvenance }));
      }
      return;
    }
    const updates = hydrateFormFromUrl(searchParams);
    if (Object.keys(updates).length > 0) {
      setFormData((prev) => ({ ...prev, ...updates }));
    }
  }, [isEditMode, searchParams]);

  // Apply form defaults (today, current user, primary team) on create mode once profile is hydrated.
  // `prev.x ||` guard preserves user keystrokes if they typed before profile loaded.
  useEffect(() => {
    if (isEditMode || !defaults.isLoaded) return;
    setFormData((prev) => applyCaseFormDefaults(prev, {
      today: defaults.today,
      userId: defaults.userId,
      primaryTeamName: defaults.primaryTeamName,
      primaryTeamId: defaults.primaryTeamId,
    }));
  }, [isEditMode, defaults.isLoaded, defaults.today, defaults.userId, defaults.primaryTeamId, defaults.primaryTeamName]);
  // ── Entering the record from scanned images (feature flag ocr_import) ──
  // The form as a fresh create screen starts, defaults included: what "the officer has not touched" is measured against.
  const [ocrBaseline, setOcrBaseline] = useState<CaseFormData | undefined>(undefined);
  useEffect(() => {
    // A copied record starts from a blank form plus the copied values, which are the officer's, not defaults.
    if (cloneInput) {
      setOcrBaseline(INITIAL_FORM_DATA);
      return;
    }
    if (isEditMode || !defaults.isLoaded) return;
    setOcrBaseline(
      applyCaseFormDefaults(INITIAL_FORM_DATA, {
        today: defaults.today,
        userId: defaults.userId,
        primaryTeamName: defaults.primaryTeamName,
        primaryTeamId: defaults.primaryTeamId,
      }),
    );
  }, [isEditMode, cloneInput, defaults.isLoaded, defaults.today, defaults.userId, defaults.primaryTeamId, defaults.primaryTeamName]);
  const ocr = useOcrFormIntake({
    entity: 'CASE',
    access: CASE_OCR_ACCESS,
    form: formData,
    setForm: setFormData,
    baseline: ocrBaseline,
    saved: isEditMode || createdId !== null,
  });
  useEffect(() => {
    if (!pendingOcrRestore) return;
    void ocr.restoreFromDraft(pendingOcrRestore);
    setPendingOcrRestore(undefined);
    // Runs once per restored draft; the hook object changes every render and must not retrigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingOcrRestore]);
  const [recordUpdatedAt, setRecordUpdatedAt] = useState<string | null>(null);
  // The status the case has as saved, the stay-related status chosen on the select (never put on the form: the
  // register records those moves), and the dialog that records it.
  const [storedStatus, setStoredStatus] = useState<string | null>(null);
  const [chosenStayStatus, setChosenStayStatus] = useState<string | null>(null);
  const [stayDialogTarget, setStayDialogTarget] = useState<string | null>(null);
  // The dialog read the case again after somebody else changed it: this form no longer holds that version, so its
  // own stamp stays old and a later save is refused by the server instead of overwriting the other person's edit.
  const stayStampStale = useRef(false);
  const [legacyRaw, setLegacyRaw] = useState<Record<string, unknown> | null>(null);
  const [metaState, setMetaState] = useState<Record<string, unknown>>({});
  const [parityState, setParityState] = useState<Record<string, unknown>>({});

  /**
   * MỘT nguồn cán bộ duy nhất cho cả ứng dụng, gom nhóm theo Tổ.
   *
   * Bản cũ tự gọi `/admin/users?limit=200` ngay tại đây — cùng lỗi đã vá ở màn Đơn thư và
   * Vụ việc: prod có 245 tài khoản đang hoạt động nên ô chọn THIẾU ~45 người, lại kéo cả tài
   * khoản đã khoá vào vì lời gọi riêng không lọc `status`. Hỏng im lặng.
   * Cổng `motNguonCanBoVuViec` chặn lời gọi thẳng mọc lại.
   */
  const { data: dsCanBo = [], isLoading: handlerLoading, isError: handlerFailed } = useOfficerOptions();

  // ─── Fetch data in edit mode ────────────────────────────────────────────

  useEffect(() => {
    if (isEditMode && id) napMucConDaCo(id);
  }, [id, isEditMode]);

  useEffect(() => {
    if (!isEditMode) return;
    setIsLoading(true);
    api.get(`/cases/${id}`)
      .then((res) => {
        const d = res.data.data;
        if (!d) return;
        setQuyenGhi(d.quyenGhi as boolean | undefined);
        // v0.37.2.5: extracted to mergeCaseApiToFormData helper. Now loads
        // caseProvenance + linkedPetitionId + linkedIncidentId + sourceDocumentNote
        // which were previously omitted (caused PUT 400 on EditMode submit).
        setFormData((prev) => mergeCaseApiToFormData(d, prev));
        setRecordUpdatedAt((d.updatedAt as string) ?? null);
        setStoredStatus((d.status as string | undefined) ?? null);
        setLegacyRaw((d.legacyRaw as Record<string, unknown>) ?? null);
        setMetaState((d.metadata as Record<string, unknown>) ?? {});
        // CHỈ giữ cột mà form KHÔNG có ô. `parityState` được spread SAU payload khi lưu, nên
        // cột nào tab đã có ô mà vẫn nằm ở đây thì giá trị cán bộ vừa gõ bị hoàn nguyên về
        // giá trị lúc mở hồ sơ — màn hình vẫn báo lưu thành công. Ẩn ô ở panel là CHƯA ĐỦ:
        // ô ẩn nhưng giá trị vẫn nằm trong `parityState` và vẫn ghi đè.
        const ps: Record<string, unknown> = {};
        for (const f of LEGACY_PARITY_FIELDS.case) {
          if (LEGACY_FORM_OWNED_COLUMNS.has(f.col) || inMainForm('case', f.col)) continue;
          if ((d as Record<string, unknown>)[f.col] != null) ps[f.col] = (d as Record<string, unknown>)[f.col];
        }
        setParityState(ps);
      })
      .catch((err) => {
        console.error("[CaseFormPage] Failed to load case:", err);
      })
      .finally(() => setIsLoading(false));
  }, [id, isEditMode]);

  // ─── Validation ────────────────────────────────────────────────────────

  // Map field lỗi → data-testid để focus (field tab chính; utdt ở tab khác → bỏ qua, fallback scroll).
  const ERROR_FIELD_TESTID: Record<string, string> = {
    receiveDate: "input-receive-date",
    caseProvenance: "select-case-provenance",
    linkedPetitionId: "select-case-provenance",
    linkedIncidentId: "select-case-provenance",
    caseTitle: "input-case-title",
    handler: "fk-handler",
    utdt_donViGiao: "field-utdt_donViGiao",
    utdt_soQuyetDinhUyThac: "field-utdt_soQuyetDinhUyThac",
  };
  // Lỗi + testid theo THỨ TỰ hiển thị → dùng chung msgs (banner) + điều hướng ô lỗi.
  const buildErrors = (): { errors: Record<string, string>; fields: string[] } => {
    const errs: Record<string, string> = {};
    const order: string[] = [];
    const add = (key: string, msg: string) => { if (!nativeFieldAllowed(nativePolicies, key, 'writable')) return; errs[key] = msg; order.push(key); };
    if (!formData.receiveDate) add("receiveDate", "Vui lòng chọn Ngày tiếp nhận hồ sơ (khác với Ngày tiếp nhận nguồn tin)");
    else if (formData.receiveDate > today()) add("receiveDate", "Ngày tiếp nhận không được ở tương lai");
    // v0.37.1 Decision 7A 10/10 — validation 10/10 (multi-channel error display)
    if (!formData.caseProvenance) add("caseProvenance", "Vui lòng chọn Nguồn vụ án (BLTTHS Đ.143)");
    else if (formData.caseProvenance === "FROM_PETITION" && !formData.linkedPetitionId) add("linkedPetitionId", "Vui lòng chọn Đơn thư gốc");
    else if (formData.caseProvenance === "FROM_INCIDENT" && !formData.linkedIncidentId) add("linkedIncidentId", "Vui lòng chọn Vụ việc gốc");
    if (!formData.caseTitle.trim()) add("caseTitle", "Vui lòng nhập tiêu đề hồ sơ");
    if (!formData.handler) add("handler", "Vui lòng chọn điều tra viên");
    // v0.67.3 — UTDT requires donViGiao (field-specific message ở banner; field ở tab Ủy thác).
    if (formData.caseProvenance === 'UY_THAC_DIEU_TRA' && !formData.utdt_donViGiao?.trim())
      add("utdt_donViGiao", "Vui lòng nhập Đơn vị giao ủy thác (tab Thông tin Ủy thác)");
    if (hasUnchangedClonedDecisionNumber(
      formData.caseProvenance,
      formData.utdt_soQuyetDinhUyThac ?? '',
      cloneInput?.originalDecisionNumber,
    )) add('utdt_soQuyetDinhUyThac', caseFormLabels.clone.decisionNumberRequired);
    const fields = [...new Set(order.map((k) => ERROR_FIELD_TESTID[k]).filter(Boolean))];
    return { errors: errs, fields };
  };
  const validateForm = () => {
    const { errors: errs } = buildErrors();
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };
  // Focus ô lỗi đầu khi lưu + phím "Lỗi tiếp theo" (Shift+Enter) nhảy ô lỗi kế.
  const { focusFirstError, handleFormKeyDown } = useFormErrorNavigation(() => buildErrors().fields);

  // ─── Handlers ──────────────────────────────────────────────────────────

  // PR 3 v0.38.2.0: handleSave splits into 2 phases:
  // 1. handleSave → validate + show Pre-save Summary Modal (NEW gate)
  // 2. handleConfirmSave → actual POST after user confirms
  const handleSave = async () => {
    exportAfterSaveRef.current = false;
    await beginSave();
  };

  // "Lưu và xuất file" → lưu xong mở popup xuất chứng từ động (không điều hướng ngay).
  const handleSaveAndExport = async () => {
    exportAfterSaveRef.current = true;
    await beginSave();
  };

  const beginSave = async () => {
    if (chiXem) return; // chỉ xem: máy chủ sẽ 403 — không gửi
    if (customFieldSchema.loading || customFieldSchema.error || governanceAccess.error || governanceAccess.capabilities.canEdit === false) {
      setErrors({ governance: customFieldSchema.error || governanceAccess.error || 'Đang xác minh chính sách trường và quyền ghi. Vui lòng tải lại hồ sơ trước khi lưu.' });
      return;
    }
    if (!validateForm()) {
      const firstError = Object.keys(buildErrors().errors)[0];
      if (firstError?.startsWith('utdt_') && activeTab !== 'uy-thac') {
        setActiveTab('uy-thac');
        const testId = ERROR_FIELD_TESTID[firstError];
        requestAnimationFrame(() => {
          const field = testId ? document.querySelector<HTMLElement>(`[data-testid="${testId}"]`) : null;
          field?.focus();
          field?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        return;
      }
      // Every other required cell stands on the first tab: open it, then lead to the cell.
      setActiveTab('info');
      setTimeout(() => {
        if (!focusFirstError()) window.scrollTo({ top: 0, behavior: "smooth" });
      }, 0);
      return;
    }
    // Reuse the saved record when an upload needs another attempt.
    if (isEditMode || createdId) {
      await handleConfirmSave();
      return;
    }
    setShowPreSaveSummary(true);
  };

  const handleConfirmSave = async () => {
    if (savingRef.current) return; // chống lưu chồng lấn (codex P2)
    if (chiXem) return;
    if (customFieldSchema.loading || customFieldSchema.error || governanceAccess.error || governanceAccess.capabilities.canEdit === false) return;
    savingRef.current = true;
    setIsSaving(true);
    // Thu thập mục bị loại khỏi danh sách đối tượng để báo lại sau khi lưu xong.
    const subjectBiLoai: string[] = [];
    try {
      const duplicateReview = await duplicateReviewRef.current?.verify();
      if (!duplicateReview?.ok) {
        setShowPreSaveSummary(false);
        return;
      }
      // v0.37.2.3: payload helper extracted + tested.
      // Subjects and evidence are saved with the case; media bytes upload after the record exists.
      const payload = omitDeniedNativeFields(normalizeCanonicalCasePayload(preserveUnchangedCaseFallbacks({
        ...buildCreateCasePayload(formData, {
          subjects,
          evidences,
          includeFalseStatisticFlags: Boolean(id || createdId),
          includeClearedArrays: Boolean(id || createdId),
          manualCaseCode,
          createMode: !(id || createdId),
          // Mục nào không gửi lên được thì phải nói ra. Loại im lặng là cách chắc chắn nhất
          // để dữ liệu biến mất mà cán bộ vẫn tưởng đã lưu.
          onSubjectBiLoai: (ten, lyDo) => subjectBiLoai.push(`${ten} — ${lyDo}`),
          legacyMetadata: metaState, // gộp trường hệ cũ động (editable) — form field thắng, giữ phần còn lại
        }),
        // Cột typed field-parity (di trú) → ghi thẳng cột (top-level)
        ...parityState,
        acknowledgedDuplicateIds: duplicateReview.acknowledgedIds,
      }, formData)), nativePolicies);
      if (payload.metadata._customFields && customFieldSchema.schema) {
        const allowedKeys = new Set(customFieldSchema.schema.definition.fields.filter(field => field.readable !== false && field.writable !== false).map(field => field.key));
        payload.metadata._customFields = Object.fromEntries(Object.entries(payload.metadata._customFields as Record<string, unknown>).filter(([key]) => allowedKeys.has(key)));
      }
      if (cloneInput?.cloneSourceCaseId && cloneInput.expectedCloneSourceUpdatedAt) Object.assign(payload, { cloneSourceCaseId: cloneInput.cloneSourceCaseId, expectedCloneSourceUpdatedAt: cloneInput.expectedCloneSourceUpdatedAt });
      let savedId: string | null;
      let savedUpdatedAt: string | undefined;
      if (id || createdId) {
        savedId = id ?? createdId;
        const res = await api.put(`/cases/${savedId}`, { ...payload, expectedUpdatedAt: recordUpdatedAt ?? undefined });
        const saved = (res?.data as { data?: Record<string, unknown> & { updatedAt?: string } } | undefined)?.data;
        savedUpdatedAt = saved?.updatedAt;
      } else {
        const res = await api.post("/cases", { ...payload, ...ocr.bindingForSave() });
        // Envelope {success, data:{id,updatedAt}} (cases.service.create) → bắt id + updatedAt.
        const data = (res?.data as { data?: { id?: string; updatedAt?: string; status?: string } } | undefined)?.data;
        savedId = data?.id ?? null;
        savedUpdatedAt = data?.updatedAt;
        if (savedId) {
          setCreatedId(savedId);
          // The status the case was made with (the server answers it): the one a later choice on the select moves from.
          setStoredStatus(data?.status ?? (formData.status || null));
          // The scans now belong to the saved record; this screen must not offer them again.
          ocr.afterCreated();
          setSubjects([]);
          setEvidences([]);
          napMucConDaCo(savedId);
        }
      }
      // Refresh optimistic-lock baseline từ response → lưu lần 2 (sau "Lưu và xuất file" ở lại form)
      // không gửi recordUpdatedAt cũ gây 409 "đã được chỉnh sửa bởi người dùng khác".
      if (savedUpdatedAt) setRecordUpdatedAt(savedUpdatedAt);
      typing.forget();
      const documentUploadFailed = savedId && documentStageRef.current?.hasStaged()
        ? (await documentStageRef.current.uploadAll(savedId)).failed.length
        : 0;
      const mediaResult = savedId && mediaFiles.some((media) => media.file)
        ? await uploadPendingMedia(savedId, mediaFiles, async (body) => {
          const response = await api.post<{ data: { id: string } }>('/documents', body, {
            headers: { 'Content-Type': 'multipart/form-data' },
          });
          return response.data.data;
        })
        : null;
      if (mediaResult) setMediaFiles(mediaResult.files);
      if (mediaResult) setMediaError(mediaResult.failed ? caseFormLabels.uploadFailed.replace('{count}', String(mediaResult.failed)) : '');
      const uploadFailed = documentUploadFailed + (mediaResult?.failed ?? 0);
      if (uploadFailed) {
        setShowPreSaveSummary(false);
        setErrors({ documents: caseFormLabels.uploadFailed.replace('{count}', String(uploadFailed)) });
        return;
      }
      // Sửa xong: mục vừa thêm đã thành mục ĐÃ CÓ. Xoá khỏi danh sách "thêm mới" và nạp lại danh sách đã có —
      // nếu cán bộ ở lại form ("Lưu và xuất file") rồi lưu lần nữa, mục ấy không bị gửi lại thành bản TRÙNG.
      if (isEditMode && id) {
        setSubjects([]);
        setEvidences([]);
        napMucConDaCo(id);
      }
      clearCaseDraft(localStorage, formData.caseProvenance || draftProvenance);
      setShowPreSaveSummary(false);
      // Cảnh báo mục bị loại phải hiện ở CẢ HAI nhánh. Nhánh "Lưu và xuất file" thoát sớm
      // nên trước đây nuốt luôn cảnh báo — đúng thứ mà `onSubjectBiLoai` sinh ra để chặn.
      if (subjectBiLoai.length > 0) {
        alert(["Các mục sau KHÔNG được lưu vào danh sách đối tượng:", ...subjectBiLoai].join("\n"));
      }
      // "Lưu và xuất file" → mở popup xuất chứng từ động (không alert/điều hướng ngay).
      if (exportAfterSaveRef.current && savedId) {
        setExportNavigateOnClose(true);
        setExportForId(savedId);
        return;
      }
      alert(isEditMode ? "Cập nhật hồ sơ thành công!" : "Lưu hồ sơ thành công!");
      navigate(safeReturn);
    } catch (err: unknown) {
      const response = (err as { response?: { status?: number; data?: { code?: string } } })?.response;
      const status = response?.status;
      if (status === 409 && response?.data?.code === 'DUPLICATE_REVIEW_REQUIRED') {
        setShowPreSaveSummary(false);
        await duplicateReviewRef.current?.verify();
        return;
      }
      // The edit also reaches the linked entry of the registers, which may refuse it: said in its words.
      const ofRegisters = response?.data?.code ? stayCodeMessage(response.data.code) : undefined;
      if (ofRegisters) {
        alert(ofRegisters);
        return;
      }
      if (status === 409) {
        // Lời của máy chủ: trùng giá trị khác với "người khác vừa sửa" — không gộp làm một.
        alert(loiXungDot(err, "Hồ sơ đã được chỉnh sửa bởi người dùng khác.\nVui lòng tải lại trang để xem phiên bản mới nhất trước khi chỉnh sửa."));
        return;
      }
      // v0.67.3 — surface client-side Errors (no `response` field) with their
      // own message instead of swallowing them into the generic alert.
      const isHttpError = !!(err as { response?: unknown })?.response;
      if (!isHttpError && err instanceof Error && err.message) {
        console.error("[CaseFormPage] Save error:", err);
        alert(err.message);
        return;
      }
      console.error("[CaseFormPage] Save error:", err);
      alert("Lưu hồ sơ thất bại. Vui lòng thử lại.");
    } finally {
      setIsSaving(false);
      savingRef.current = false;
    }
  };

  const handleSaveDraft = () => {
    // The record exists now (an upload may have failed and left this page open): a draft of it would only be a copy
    // of saved personal data in the browser.
    if (createdId) return;
    // Values read from scans are not kept in the browser: the draft remembers which scans they came from instead.
    localStorage.setItem(caseDraftKey(formData.caseProvenance || draftProvenance), encodeCaseDraft({ formData: ocr.withoutScanValues(formData), parityState, metaState, subjects, evidences, ocr: ocr.draftReference() }));
    setShowDraftBanner(false);
  };

  const handleClone = async () => {
    if (!id || !canCreate(PERMISSION_RESOURCE.CASES) || isCloning) return;
    if (governanceAccess.capabilities.canClone === false || governanceAccess.loading || governanceAccess.error || !recordUpdatedAt) { setCloneError('Chưa xác minh được quyền sao chép và phiên bản nguồn. Vui lòng tải lại hồ sơ.'); return; }
    setCloneError(null);
    setIsCloning(true);
    try {
      const [subjectResponse, evidenceResponse] = await Promise.all([
        api.get<{ data: PersistedSubject[]; detailsWithheld?: boolean }>(`/cases/${id}/subjects`),
        api.get<{ data: PersistedEvidence[] }>(`/cases/${id}/evidences`),
      ]);
      // A copy made without the identity details would look like people who have none: said first (read:Subject).
      const copied = subjectResponse.data.data ?? [];
      if (subjectResponse.data.detailsWithheld && copied.length > 0 && !window.confirm(caseDetailReads.cloneWithoutDetails(copied.length))) return;
      const persisted = mapPersistedCaseChildren(
        copied,
        evidenceResponse.data.data ?? [],
      );
      const cloned = { ...cloneCaseState({
        formData,
        metaState,
        parityState,
        subjects: [...persisted.subjects, ...subjects],
        evidences: [...persisted.evidences, ...evidences],
      }, (kind) => `${kind}-${randomUUID()}`), cloneSourceCaseId: id, expectedCloneSourceUpdatedAt: recordUpdatedAt ?? undefined };
      navigate(`/cases/new?caseProvenance=${encodeURIComponent(formData.caseProvenance)}`, {
        state: { cloneCase: cloned },
      });
    } catch (error) {
      console.error('[CaseFormPage] Failed to load clone children', error);
      setCloneError(caseFormLabels.clone.loadError);
    } finally {
      setIsCloning(false);
    }
  };

  const handleCancel = () => {
    if (chiXem || confirm("Bạn có chắc muốn hủy? Các thay đổi sẽ không được lưu.")) {
      navigate(safeReturn);
    }
  };

  // Phím tắt form: F2 Lưu, Esc Hủy, F4 In chứng từ, F3 Xóa (chỉ khi SỬA).
  const deleteModal = useDeleteResourceModalSafe();
  useFormShortcuts({
    onSave: () => void handleSave(),
    onCancel: handleCancel,
    onExportDocs: () => {
      if (id) { setExportNavigateOnClose(false); setExportForId(id); }
      else void handleSaveAndExport();
    },
    onDelete: () => {
      if (id && deleteModal) {
        deleteModal.open({ resourceType: "cases", recordId: id, recordLabel: formatHoSoCode(formData.caseCode) || formData.caseTitle || undefined, onSuccess: () => navigate("/cases") });
      }
    },
    // Đồng bộ rule với danh sách: chỉ xóa khi trạng thái = Tiếp nhận (cases/row-actions.ts).
    canDelete: isEditMode && !chiXem && formData.status === CaseStatus.TIEP_NHAN,
    onReset: () => {
      // EDIT → route tạo mới (tránh ghi đè bản ghi cũ + sót ĐTBS/vật chứng/media).
      // CREATE → xoá draft + reload để sạch mọi state phụ.
      if (!confirm("Làm trống form và nhập lại từ đầu? Dữ liệu chưa lưu sẽ mất.")) return;
      if (isEditMode) { navigate("/cases/new"); return; }
      clearCaseDraft(localStorage, draftProvenance);
      window.location.reload();
    },
  });

  const handleSaveSubject = (subject: Subject) => {
    if (editingSubject) {
      setSubjects(subjects.map((s) => (s.id === subject.id ? subject : s)));
    } else {
      setSubjects([...subjects, { ...subject, id: `SUB-${Date.now()}` }]);
    }
    setShowSubjectModal(false);
    setEditingSubject(null);
  };

  const handleSaveEvidence = (evidence: Evidence) => {
    if (editingEvidence) {
      setEvidences(evidences.map((e) => (e.id === evidence.id ? evidence : e)));
    } else {
      setEvidences([...evidences, { ...evidence, id: `EV-${Date.now()}` }]);
    }
    setShowEvidenceModal(false);
    setEditingEvidence(null);
  };

  const handleUploadMedia = (file: File, recordDate: string) => {
    const prepared = prepareMediaFile(file);
    const newFile: MediaFile = {
      id: `MF-${randomUUID()}`,
      name: prepared.name,
      type: prepared.type,
      size: `${(prepared.size / 1024 / 1024).toFixed(2)} MB`,
      uploadDate: formatVNDateTime(new Date()),
      uploader: "Nguyễn Văn A",
      recordDate,
      file: prepared,
    };
    setMediaFiles((previous) => [...previous, newFile]);
  };

  // ─── Dynamic tab list — UTDT tab inserted at position 2 when relevant ──

  const visibleTabs: TabItem<TabId>[] = useMemo(() => (
    formData.caseProvenance === 'UY_THAC_DIEU_TRA'
      ? [
          TABS[0],
          { id: 'uy-thac' as TabId, label: 'Thông tin Ủy thác', icon: <ArrowRightLeft className="w-4 h-4" /> },
          ...TABS.slice(1),
        ]
      : TABS
  ), [formData.caseProvenance]);

  // Reset to "info" if UTDT tab becomes invisible (e.g. caseProvenance changed)
  useEffect(() => {
    if (activeTab === 'uy-thac' && !visibleTabs.find((t) => t.id === 'uy-thac')) {
      setActiveTab('info');
    }
  }, [visibleTabs, activeTab]);

  const recordIdSaved = id ?? createdId;
  const coTabQuyTrinh = useRecordTabsAvailable(recordIdSaved);
  const barTabs: TabItem<TabId | RecordTabId>[] = useMemo(
    // Right after "Thông tin" (the first tab), before the other tabs.
    () => (coTabQuyTrinh ? [visibleTabs[0], ...recordTabItems(), ...visibleTabs.slice(1)] : visibleTabs),
    [coTabQuyTrinh, visibleTabs],
  );
  const activeRecordTab: RecordTabId | null = coTabQuyTrinh && (activeTab === 'phan-cong-xu-ly' || activeTab === 'ket-qua-xu-ly') ? activeTab : null;
  // A link may ask for one of the two tabs (`?tab=phan-cong-xu-ly`, e.g. from "Theo dõi xử lý"). Read ONCE, and opened
  // only when the tabs exist: with the switch off or without the permission the form stays on "Thông tin".
  const linkedRecordTab = useRef<RecordTabId | null>(recordTabFromSearch(location.search));
  useEffect(() => {
    if (!coTabQuyTrinh || !linkedRecordTab.current) return;
    setActiveTab(linkedRecordTab.current);
    linkedRecordTab.current = null;
  }, [coTabQuyTrinh]);

  // ─── Shared tab props ──────────────────────────────────────────────────

  const readableFormData = { ...INITIAL_FORM_DATA, ...omitDeniedNativeFields(formData as unknown as Record<string, unknown>, nativePolicies, 'readable') } as CaseFormData;
  // Where a stay-related status choice goes: the register dialog for a case not taken over, the governed legal actions
  // for a taken-over one (switch on), and the detail page while neither is known.
  const stayRoute: StayMoveRoute = opensDirectStayDialog(governanceAccess.capabilities)
    ? 'dialog'
    : governanceAccess.capabilities.enabled === true
      ? 'legal'
      : 'detail';
  // A case made on this page is a saved case too ("Lưu và xuất file" stays here): its stay status goes to the register as well.
  const statusMove: TabProps['statusMove'] = recordIdSaved
    ? {
        intercept: (status) => {
          if (!caseStayMove(storedStatus, status)) {
            setChosenStayStatus(null);
            return false;
          }
          setChosenStayStatus(status);
          return true;
        },
        slot: (
          <CaseFormStatusMove
            caseId={recordIdSaved}
            storedStatus={storedStatus}
            chosenStatus={chosenStayStatus}
            route={stayRoute}
            onOpenDialog={() => setStayDialogTarget(chosenStayStatus)}
            onDismiss={() => setChosenStayStatus(null)}
          />
        ),
      }
    : undefined;
  // The dialog recorded the move: the status and the cells the register wrote follow the case, and nothing else on
  // the form is touched, so what was typed stays.
  const handleStaySaved = (response: StayCaseResponse) => {
    const saved = response.data as unknown as Record<string, unknown>;
    const fresh = mergeCaseApiToFormData(saved, INITIAL_FORM_DATA) as unknown as Record<string, unknown>;
    setFormData((prev) => {
      const next = { ...prev, status: fresh.status } as Record<string, unknown>;
      for (const field of CASE_REGISTER_OWNED_FIELDS) next[field] = fresh[field];
      return next as unknown as CaseFormData;
    });
    setStoredStatus((saved.status as string | undefined) ?? null);
    if (!stayStampStale.current) setRecordUpdatedAt((saved.updatedAt as string | undefined) ?? null);
    setChosenStayStatus(null);
  };
  const tabProps = { statusMove, formData: readableFormData, setFormData, errors, setErrors, dsCanBo, handlerLoading, handlerFailed, isDraftCodeLoading, isCreateMode: !(id || createdId), caseId: id ?? createdId ?? undefined, ocrNotes: ocr.notes, isManualCaseCode: manualCaseCodeInput, onCaseCodeOverride: () => setManualCaseCodeState({ routeKey: location.key, manual: true }) };

  // ─── Render ────────────────────────────────────────────────────────────

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center bg-slate-50">
        <p className="text-slate-500">Đang tải dữ liệu...</p>
      </div>
    );
  }

  return (
    <CaseFieldPolicyProvider policies={nativePolicies}><div className="h-full flex flex-col bg-slate-50" data-testid="case-form-page" onKeyDown={handleFormKeyDown} {...typing.watch}>
      {cloneInput && !isEditMode && (
        <div role="status" className="bg-amber-50 border-b border-amber-200 px-6 py-3 text-sm text-amber-800" data-testid="case-clone-review">
          {caseFormLabels.clone.reviewNotice}
        </div>
      )}
      {cloneError && <div role="alert" className="bg-red-50 border-b border-red-200 px-6 py-3 text-sm text-red-700">{cloneError}</div>}
      {showDraftBanner && !isEditMode && (
        <div className="bg-amber-50 border-b border-amber-200 px-6 py-3 flex items-center justify-between">
          <span className="text-sm text-amber-800">Bản nháp được tìm thấy từ lần trước — dữ liệu đã được khôi phục.</span>
          <button onClick={() => { clearCaseDraft(localStorage, draftProvenance); setFormData(INITIAL_FORM_DATA); setShowDraftBanner(false); ocr.discardRestore(); }} className="text-xs text-amber-600 hover:text-amber-800 underline ml-4">Bỏ qua</button>
        </div>
      )}
      {/* Header — F4 inline (was <PageHeader /> wrapper, deleted in this PR) */}
      <FormActionBar
        contained
        title={formData.caseProvenance === 'UY_THAC_DIEU_TRA'
          ? (isEditMode ? "Chỉnh sửa ủy thác điều tra" : "Ủy thác điều tra — Tạo mới")
          : (isEditMode ? "Chỉnh sửa vụ án" : "Khởi tố vụ án mới")}
        subtitle={formData.caseProvenance === 'UY_THAC_DIEU_TRA'
          ? (isEditMode ? `Cập nhật thông tin ủy thác điều tra${formData.caseCode ? ` · STT ${formatHoSoCode(formData.caseCode)}` : ""}` : "Nhập thông tin theo Điều 171 BLTTHS 2015")
          : (isEditMode ? `Cập nhật thông tin vụ án${formData.caseCode ? ` · STT ${formatHoSoCode(formData.caseCode)}` : ""}` : "Nhập đầy đủ thông tin vụ án — chọn Nguồn vụ án (BLTTHS Đ.143) trước")}
        onBack={handleCancel}
        onCancel={chiXem ? undefined : handleCancel}
        cancelTestId="btn-cancel"
        cloneAction={isEditMode && canCreate(PERMISSION_RESOURCE.CASES) && governanceAccess.capabilities.canClone !== false ? {
          label: caseFormLabels.clone.action,
          loadingLabel: caseFormLabels.clone.loading,
          loading: isCloning,
          onClick: () => void handleClone(),
          disabled: isCloning || isLoading || governanceAccess.loading || !!governanceAccess.error,
          testId: "btn-clone-case",
        } : undefined}
        printAction={isEditMode && id && governanceAccess.capabilities.canExport !== false ? {
          label: "In chứng từ",
          onClick: () => { setExportNavigateOnClose(false); setExportForId(id); },
          testId: "btn-print-docs",
        } : undefined}
        saveAction={!chiXem ? <SaveSplitButton
              onSave={handleSave}
              onSaveAndExport={handleSaveAndExport}
              onSaveDraft={handleSaveDraft}
              isSubmitting={isSaving}
              disabled={customFieldSchema.loading || !!customFieldSchema.error || governanceAccess.capabilities.canEdit === false}
              label="Lưu hồ sơ"
              idPrefix="btn-save"
              mainTestId="btn-save"
            /> : undefined}
      />

      {chiXem && <div className="mx-6 mt-4"><BangChiXem loai="Vụ án" /></div>}

      {/* The register of stays the case is in, with the action of it that waits (AC-35, AC-98). */}
      {isEditMode && id && <div className="mx-6 mt-4"><CaseRegisterLink caseId={id} /></div>}

      {/* v0.37.2.5 Decision 7A: top-level validation summary (aria-assertive) */}
      {Object.keys(errors).length > 0 && (
        <div
          role="alert"
          aria-live="assertive"
          className="mx-6 mt-4 rounded-lg border border-red-300 bg-red-50 p-4"
          data-testid="form-error-summary"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-5 h-5 text-red-600 mt-0.5 shrink-0" />
            <div className="flex-1">
              <p className="font-semibold text-red-700 mb-2">
                Vui lòng kiểm tra các lỗi sau:
              </p>
              <ul className="list-disc pl-5 space-y-1 text-sm text-red-700">
                {Object.entries(errors).map(([field, msg]) => (
                  <li key={field}>{msg}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      <div className="px-6 pt-4 empty:hidden">
        {isEditMode && id && (
          <OcrRereadPanel
            entity="CASE"
            recordId={id}
            access={CASE_OCR_ACCESS}
            form={formData}
            setForm={setFormData}
            captionOf={(field) => CASE_CAPTION_BY_FIELD.get(field) ?? field}
            visible={!chiXem}
          />
        )}
        <OcrIntakeSection
          ocr={ocr}
          visible={!isEditMode && createdId === null && !chiXem}
          captionOf={(field) => CASE_CAPTION_BY_FIELD.get(field) ?? field}
        />
      </div>

      {/* Tabs */}
      <TabBar tabs={barTabs} activeTab={activeTab} onTabChange={setActiveTab} />
      {!chiXem && <div className="px-6 pt-4">
        <RecordDuplicateReview
          ref={duplicateReviewRef}
          kind={formData.caseProvenance === 'UY_THAC_DIEU_TRA' ? 'delegation' : 'case'}
          name={formData.caseTitle}
          decisionNumber={formData.utdt_soQuyetDinhUyThac}
          excludeId={id}
        />
      </div>}

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6">
        <div className="max-w-6xl mx-auto min-w-0">
          <fieldset disabled={chiXem} className="min-w-0 border-0 p-0">
          {activeTab === "info" && <TabInfo {...tabProps} />}
          {customFieldSchema.error && activeTab === 'info' && <p role="alert" className="text-sm text-amber-700">{customFieldSchema.error}</p>}
          {customFieldSchema.schema && <CaseCustomFields schema={customFieldSchema.schema} tab={activeTab} values={{ ...customFieldSchema.schema.values, ...((metaState._customFields as Record<string, unknown> | undefined) ?? {}) }} readOnly={chiXem} onChange={values => setMetaState(previous => ({ ...previous, _customFields: values }))} />}
          {activeTab === "uy-thac" && <TabUyThac {...tabProps} />}
          {activeTab === "incident" && <TabIncident {...tabProps} />}
          {activeTab === "case" && <TabCase {...tabProps} />}
          {activeTab === "subjects" && (
            <TabSubjects
              {...tabProps}
              caseId={id ?? createdId ?? undefined}
              chiXem={chiXem || isSaving}
              cheDoSua={!!(id || createdId)}
              mucDaCo={doiTuongDaCo}
              subjects={subjects}
              onAdd={() => { setEditingSubject(null); setShowSubjectModal(true); }}
              onEdit={(s) => { setEditingSubject(s); setShowSubjectModal(true); }}
              onDelete={(id) => {
                if (confirm("Bạn có chắc muốn xóa đối tượng này?")) {
                  setSubjects(subjects.filter((s) => s.id !== id));
                }
              }}
            />
          )}
          {activeTab === "incident-tdc" && <TabIncidentTDC {...tabProps} />}
          {activeTab === "case-tdc" && <TabCaseTDC {...tabProps} />}
          {activeTab === "evidence" && (
            <TabEvidence
              {...tabProps}
              cheDoSua={!!(id || createdId)}
              mucDaCo={vatChungDaCo}
              evidences={evidences}
              onAdd={() => { setEditingEvidence(null); setShowEvidenceModal(true); }}
              onEdit={(e) => { setEditingEvidence(e); setShowEvidenceModal(true); }}
              onDelete={(id) => {
                if (confirm("Bạn có chắc muốn xóa vật chứng này?")) {
                  setEvidences(evidences.filter((e) => e.id !== id));
                }
              }}
            />
          )}
          {isEditMode ? (
            activeTab === "business-files" && <TabBusinessFiles caseId={id} chiXem={chiXem} />
          ) : (
            <div className={activeTab === "business-files" ? "" : "hidden"}>
              <PetitionCreateDocumentsStage ref={documentStageRef} entityKind="case" />
            </div>
          )}
          {activeTab === "statistics" && <TabStatistics {...tabProps} />}
          {activeTab === "media" && (
            <TabMedia
              {...tabProps}
              mediaFiles={mediaFiles}
              onUpload={handleUploadMedia}
              chiXem={chiXem}
              error={mediaError}
              onDownload={(documentId) => {
                void api.get<Blob>(`/documents/${documentId}/download`, { responseType: 'blob' })
                  .then((response) => {
                    const url = URL.createObjectURL(response.data);
                    const link = document.createElement('a');
                    link.href = url;
                    link.download = mediaFiles.find((item) => item.id === documentId)?.name ?? 'media';
                    link.click();
                    URL.revokeObjectURL(url);
                  })
                  .catch(() => setMediaError(caseFormLabels.media.downloadFailed));
              }}
              onDelete={(documentId) => {
                const media = mediaFiles.find((item) => item.id === documentId);
                if (media?.file) {
                  setMediaFiles((previous) => previous.filter((item) => item.id !== documentId));
                  return;
                }
                void api.delete(`/documents/${documentId}`)
                  .then(() => setMediaFiles((previous) => previous.filter((item) => item.id !== documentId)))
                  .catch(() => setMediaError(caseFormLabels.media.deleteFailed));
              }}
            />
          )}
          </fieldset>
          {/* Ngoài <fieldset disabled={chiXem}>: hai tab này có nút thao tác riêng, quyền do máy chủ xét, không theo cờ chỉ-xem của form. */}
          {recordIdSaved && <RecordTabBody kind="CASE" recordId={recordIdSaved} active={activeRecordTab} />}
          {/* Cột typed field-parity (di trú) — ô nhập chính thức, ghi thẳng cột */}
          {(isEditMode || !!cloneInput || Object.keys(parityState).length > 0) && (
            <LegacyParityFields
              entity="case"
              values={omitDeniedNativeFields(parityState, nativePolicies, 'readable')}
              onChange={(col, v) => setParityState((prev) => ({ ...prev, [col]: v }))}
              readOnly={chiXem}
            />
          )}
          {/* Dữ liệu gốc hệ cũ — đầy đủ, tham khảo (pháp lý: không sót field) */}
          {(isEditMode || !!cloneInput || Object.keys(metaState).length > 0) && (
            <DynamicLegacyFields
              entity="case"
              values={omitDeniedNativeFields({ metadata: metaState }, nativePolicies, 'readable').metadata}
              onChange={(k, v) => setMetaState((prev) => ({ ...prev, [k]: v }))}
              readOnly={chiXem}
            />
          )}
          {isEditMode && <LegacyRawPanel raw={legacyRaw} />}
        </div>
      </div>

      {/* Modals */}
      {showSubjectModal && (
        <SubjectModal
          subject={editingSubject}
          onClose={() => { setShowSubjectModal(false); setEditingSubject(null); }}
          onSave={handleSaveSubject}
        />
      )}
      {showEvidenceModal && (
        <EvidenceModal
          evidence={editingEvidence}
          onClose={() => { setShowEvidenceModal(false); setEditingEvidence(null); }}
          onSave={handleSaveEvidence}
        />
      )}

      {/* PR 3 v0.38.2.0 — Pre-save Summary Modal (anti-bug data-loss gate) */}
      <PreSaveSummaryModal
        open={showPreSaveSummary}
        formData={formData}
        subjects={subjects}
        evidences={evidences}
        mediaFiles={mediaFiles}
        linkedIncidentCode={formData.incidentCode || undefined}
        linkedIncidentName={formData.incidentDescription || undefined}
        isSaving={isSaving}
        onConfirm={handleConfirmSave}
        onCancel={() => setShowPreSaveSummary(false)}
      />

      {stayDialogTarget && id && (
        <StayCaseDialog
          caseId={id}
          targetStatus={stayDialogTarget}
          expectedUpdatedAt={recordUpdatedAt}
          onClose={() => setStayDialogTarget(null)}
          onSaved={handleStaySaved}
          onReload={() => { stayStampStale.current = true; }}
        />
      )}

      {/* Epic vụ việc/vụ án PR3 — popup xuất chứng từ động (mẫu admin upload) */}
      {exportForId && (
        <DynamicExportDocumentsModal
          chiXem={chiXem}
          entity="cases"
          entityId={exportForId}
          onClose={() => {
            setExportForId(null);
            if (exportNavigateOnClose) navigate(safeReturn);
          }}
        />
      )}
    </div></CaseFieldPolicyProvider>
  );
}

export default CaseFormPage;
