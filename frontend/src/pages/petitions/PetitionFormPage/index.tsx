/**
 * PetitionFormPage - Thêm mới / Chỉnh sửa Đơn thư
 * TASK-ID: TASK-2026-260202
 */

import { buildPetitionPayload } from "./buildPetitionPayload";
import { useDauHieuDangSua } from '@/lib/cap-nhat/formDoDang';
// Kiểu và giá trị khởi tạo tách sang tệp riêng để hàm dựng payload và ca kiểm dùng được
// mà không phải nạp cả trang. Giữ tên cục bộ `FormData`/`INITIAL_FORM` cho phần còn lại.
import {
  INITIAL_PETITION_FORM as INITIAL_FORM,
  taoFormDonThuMoi,
  type PetitionFormData as FormData,
} from "./types";
import { DynamicLegacyFields } from "@/components/DynamicLegacyFields";
import { LegacyParityFields } from "@/components/LegacyParityFields";
import {
  KHOA_NHANH_PHU,
  PETITION_LEGACY_SPEC,
  dichLuu,
} from "@/features/petitions/legacy-form-binding";
import type { CaseFieldPath } from "@/features/cases/legacy-form-layout.def";
import { OcrIntakeSection } from "@/features/ocr-import/OcrIntakeSection";
import { OcrRereadPanel } from "@/features/ocr-import/OcrRereadPanel";
import { useOcrFormIntake } from "@/features/ocr-import/useOcrFormIntake";
import { PETITION_OCR_ACCESS } from "./petitionOcrAccess";
import { LegacyTabBody } from "@/components/legacy-form/LegacyTabBody";
import { LEGACY_TAB_LABEL, type LegacyTabId } from "@/features/cases/legacy-form-layout.def";
import { RecordTabBody, RecordTabButtons } from "@/features/processing-flow/record-tabs/RecordTabs";
import { useRecordTabsAvailable, type RecordTabId } from "@/features/processing-flow/record-tabs/tabAvailability";
import { recordTabFromSearch } from "@/features/processing-flow/record-tabs/recordLink";
import { LEGACY_PARITY_FIELDS } from "@/shared/legacy/legacyParityFields.generated";
import { LegacyRawPanel } from "@/components/LegacyRawPanel";
import { Fragment, useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { api } from "@/lib/api";
import { extractApiError } from "@/lib/api-errors";
import { AlertCircle, Calendar, MapPin, Phone, Mail } from "lucide-react";
import { FKSelect } from "@/components/FKSelect";
import { PhoneInput } from "@/components/inputs/PhoneInput";
import { GioPhutInput } from "@/components/inputs/GioPhutInput";
import { RecordDuplicateReview, type RecordDuplicateReviewHandle } from '@/components/inputs/RecordDuplicateReview';
import { DocNumberPreviewField } from "@/components/DocNumberPreviewField";
import { documentNumbersApi } from "@/features/document-numbers/api";
import { PetitionReadOnlyBanner } from "@/features/petitions/components/PetitionReadOnlyBanner";
import { PetitionLoadFailure, type PetitionLoadProblem } from "@/features/petitions/components/PetitionLoadFailure";
import { KetQuaXuLyModal } from "@/features/petitions/components/KetQuaXuLyModal";
import { RESULT_ERROR, RESULT_MAX_LENGTH, type PetitionAfterResult } from "@/features/petitions/api/petitionResults";
import { mayReport } from "@/features/petitions/petitionRights";
import { formatReportedAt } from "@/features/petitions/reportedAt";
import { petitionsListPath } from "@/features/petitions/petitionsListPath";
import { petitionResults } from "@/locales/petitionResults.vi";
import { CheDoXemProvider } from "@/components/form/CheDoXem";
import { FormActionBar } from "@/components/shared/FormActionBar";
import { formatHoSoCode } from "@/components/shared/ListPageShell/hoSoCode";
import { SaveSplitButton } from "@/features/petitions/components/SaveSplitButton";
import { DynamicExportDocumentsModal } from "@/features/document-templates/components/DynamicExportDocumentsModal";
import { useFormDefaults } from "@/hooks/useFormDefaults";
import { useTeamChoices, useTeamOptions } from "@/hooks/useTeamOptions";
import { ChiDanDonViXuLy, NHAN_NGOAI_DANH_SACH } from "./ChiDanDonViXuLy";
import { optionsGiuGiaTriLa } from "@/shared/legacy/tinhTrangOptions";
import { useFormShortcuts } from "@/hooks/useFormShortcuts";
import { useFormErrorNavigation } from "@/hooks/useFormErrorNavigation";
import { useDeleteResourceModalSafe } from "@/features/_shared/modals/DeleteResourceModalContext";
import { useQuickCreateDirectoryModalSafe } from "@/features/_shared/modals/useQuickCreateDirectoryModal";
import { today, toDateInput } from "@/lib/dates";
import { HUONG_XU_LY_OPTIONS, laHuongNoiBo, moTaHuong } from "@/shared/enums/huong-xu-ly";
import { EntityDocumentsTab } from "@/components/documents/EntityDocumentsTab";
import { PetitionCreateDocumentsStage, type PetitionStageHandle } from "@/features/petitions/components/PetitionCreateDocumentsStage";
import { PetitionAssignmentSection } from "../PetitionAssignmentSection";
import { usePermission } from "@/hooks/usePermission";
import { PERMISSION_RESOURCE } from "@/shared/enums/permissions";
import { ConvertPetitionModal, type ConvertToIncidentPayload, type ConvertToCasePayload } from "../ConvertPetitionModal";

import { computeFormErrors, loiGioTiepNhan } from "./validate";
import { useOfficerOptions } from "@/hooks/useOfficerOptions";
import { authStore, type AuthUser } from "@/stores/auth.store";
import { giuCanBoDaChon, type CanBoTuHoSo } from "./canBoDaChon";
import { PartialDateInput } from "@/components/inputs/PartialDateInput";
import { ONhapGoiY } from "@/components/inputs/ONhapGoiY";
import { LOAI_TEP_KET_QUA } from "@/features/petitions/loai-tep.def";

import { gomCanBoTheoTo } from "@/hooks/gomCanBoTheoTo";
import { NHOM_O_DON_THU } from "@/features/petitions/nhom-o.def";
import { O_AN_KHOI_DON_THU } from "@/features/petitions/o-an.def";
import { chepSangDonMoi } from "./chepSangDonMoi";
import { lamTrongForm } from "./lamTrongForm";
import { phanNapLaiSauKhiTao, type PhanHoiTaoDon } from "./ketQuaTao";
import { GoiYDonThu, type GoiYDon } from "./GoiYDonThu";
import { cloneUserMetadata } from '@/shared/legacy/cloneMetadata';

/** Refusals of a save that are about the result cell: shown at that cell. */
const RESULT_CELL_CODES: ReadonlySet<string> = new Set([
  RESULT_ERROR.TOO_LONG,
  RESULT_ERROR.CANNOT_BE_CLEARED,
]);

interface PetitionCloneState {
  formData: FormData;
  metaState: Record<string, unknown>;
  parityState: Record<string, unknown>;
}

/**
 * `cheDo`: `/petitions/:id` mở ở chế độ **xem** (`'xem'`, ô chỉ-đọc, muốn sửa phải bấm "Sửa"), `/petitions/:id/edit` ở
 * chế độ sửa (`'sua'`). Không truyền (tạo mới, hoặc nơi gọi cũ) thì như `'sua'`.
 *
 * Trước đây hai route cùng dựng MỘT form sửa được, nên bấm vào dòng danh sách hay nút "Xem" đều rơi vào form sửa:
 * cán bộ bôi đen chữ trên danh sách để chép rồi bị đưa thẳng vào form có thể gõ nhầm (yêu cầu 08/10/2026).
 */
export type CheDoDonThu = 'xem' | 'sua';

/** The caption of each field on the form, for the lists that name fields outside their place in the layout. */
const PETITION_CAPTION_BY_FIELD: ReadonlyMap<string, string> = new Map(
  Object.values(PETITION_LEGACY_SPEC.layout).flatMap((items) =>
    items.map((item): [string, string] => [item.field, item.caption]),
  ),
);

export function PetitionFormPage({ cheDo }: { cheDo?: CheDoDonThu } = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { id } = useParams<{ id: string }>();
  const isEditMode = !!id;
  /*
    "Tạo đơn mới từ đơn này" — nút ở chế độ SỬA gửi NGUYÊN trạng thái form qua route tạo mới;
    phép đặt lại mốc hồ sơ chạy Ở ĐÂY, tại nơi nhận.

    Đặt lại ở nơi nhận chứ không ở nút, vì đây là chỗ duy nhất mọi đường vào form tạo mới đi
    qua: thêm một đường điều hướng khác về sau mà quên gọi `chepSangDonMoi` thì vẫn không có
    hồ sơ nào mang được mã số, hạn xử lý hay kết quả xử lý của đơn cũ sang.
  */
  const cloneInput = useMemo(() => {
    const routeState = location.state as {
      clonePetition?: PetitionCloneState;
      /** Tương thích lịch sử điều hướng cũ; không còn được tạo bởi UI hiện tại. */
      chepTu?: FormData;
    } | null;
    return routeState?.clonePetition ?? (routeState?.chepTu
      ? { formData: routeState.chepTu, metaState: {}, parityState: {} }
      : null);
  }, [location.state]);
  // PR2 — tạo mới đơn thư có đính file: sau khi POST tạo đơn, giữ id mới ở createdId →
  // (1) lưu lần kế = PUT (không tạo đơn TRÙNG), (2) cho upload/retry file đã stage.
  // effectiveEdit/effectiveId dùng trong saveOnly + validateForm.
  const [createdId, setCreatedId] = useState<string | null>(null);
  const effectiveId = id ?? createdId;
  const effectiveEdit = isEditMode || createdId !== null;
  const stageRef = useRef<PetitionStageHandle>(null);
  const duplicateReviewRef = useRef<RecordDuplicateReviewHandle>(null);
  const duplicateReviewContainerRef = useRef<HTMLDivElement>(null);
  // Hàng đợi RIÊNG cho khu tệp "Kết quả xử lý" — hai khu, hai hàng đợi, cả hai tải sau khi Lưu.
  const stageKetQuaRef = useRef<PetitionStageHandle>(null);
  // Khoá submit ĐỒNG BỘ (ref, không đợi re-render) — chặn 2 click nhanh/Enter chạy saveOnly
  // song song trước khi createdId render → cả hai POST → tạo 2 đơn TRÙNG (Codex PR2).
  const savingRef = useRef(false);

  const [formData, setFormData] = useState<FormData>(() =>
    !id && cloneInput ? chepSangDonMoi(cloneInput.formData) : taoFormDonThuMoi(),
  );
  const [legacyRaw, setLegacyRaw] = useState<Record<string, unknown> | null>(null);
  const [metaState, setMetaState] = useState<Record<string, unknown>>(() =>
    !id && cloneInput ? cloneUserMetadata(cloneInput.metaState) : {},
  );
  const [parityState, setParityState] = useState<Record<string, unknown>>(() =>
    !id && cloneInput ? structuredClone(cloneInput.parityState) : {},
  );
  const [errors, setErrors] = useState<string[]>([]);
  // Tab đang mở. Hệ cũ dùng đúng bộ 10 tab này cho cả Đơn thư, Vụ việc và Vụ án.
  const [tabDangMo, setTabDangMo] = useState<LegacyTabId>("info");
  // Hai tab "Phân công xử lý" / "Kết quả xử lý" nằm NGOÀI bộ 10 tab của hệ cũ: trạng thái riêng, không đụng tabDangMo.
  // A link may ask for one of them (`?tab=phan-cong-xu-ly`, e.g. from "Theo dõi xử lý"): read ONCE, when the form mounts.
  const [tabQuyTrinh, setTabQuyTrinh] = useState<RecordTabId | null>(() => recordTabFromSearch(location.search));
  const idHoSoDaLuu = id ?? createdId;
  const coTabQuyTrinh = useRecordTabsAvailable(idHoSoDaLuu);
  const tabQuyTrinhDangMo = coTabQuyTrinh ? tabQuyTrinh : null;
  // Options Tổ/Nhóm cho "Đơn vị xử lý" khi thuộc thẩm quyền (YC6).
  const { data: teamOptions = [] } = useTeamOptions();
  const { data: teamChoices } = useTeamChoices();
  // Điều hướng ô lỗi: focus ô lỗi đầu khi lưu + phím "Lỗi tiếp theo" nhảy ô lỗi kế (YC3, hook chung).
  const { focusFirstError, handleFormKeyDown } = useFormErrorNavigation(
    () => computeFormErrors(formData, effectiveEdit).fields,
  );
  /**
   * Ô đang báo lỗi, bỏ tiền tố `field-` của testid. Nhóm gập cần biết để tự bung và hiện viền
   * đỏ — bấm Lưu mà bị chặn bởi một ô nằm trong nhóm đóng là cán bộ không có cách nào biết
   * phải mở cái gì ra.
   */
  /**
   * CHỈ tính sau khi cán bộ đã bấm Lưu một lần.
   *
   * Không có cổng này thì vừa chọn Nguồn đơn = Trực tiếp là nhóm định danh đã viền đỏ và có
   * chấm đỏ, cho một số điện thoại người ta đang định gõ — mắng trước khi ai làm gì sai. Phần
   * còn lại của form cũng không báo lỗi trước khi bấm Lưu, nên làm khác đi là lệch.
   */
  const [daBamLuu, setDaBamLuu] = useState(false);
  /** Why the server refused the result cell at the last save; gone as soon as the cell is typed in. */
  const [resultError, setResultError] = useState("");
  const oDangLoi = useMemo(
    () => [
      ...(daBamLuu
        ? computeFormErrors(formData, effectiveEdit).fields.map((f) => f.replace(/^field-/, ""))
        : []),
      ...(resultError ? ["ketQuaXuLyKhac"] : []),
    ],
    [formData, effectiveEdit, daBamLuu, resultError],
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Mở popup "Xuất chứng từ" sau "Lưu và xuất file" (giữ petitionId vừa lưu).
  const [exportModalForId, setExportModalForId] = useState<string | null>(null);
  // "Lưu và xuất file" → đóng popup thì về danh sách; nút "In chứng từ" độc lập → ở lại form.
  const [exportNavigateOnClose, setExportNavigateOnClose] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(isEditMode);
  // Máy chủ: người mở có GHI được hồ sơ không (luật checkWriteScope, 20/09/2026). false → chỉ xem: ẩn nút ghi, chặn lưu.
  // Thiếu trường (máy chủ cũ) → như trước.
  const [quyenGhi, setQuyenGhi] = useState<boolean | undefined>(undefined);
  const [quyenXoa, setQuyenXoa] = useState<boolean | undefined>(undefined);
  const [quyenNhapKetQua, setQuyenNhapKetQua] = useState<boolean | undefined>(undefined);
  /** When the latest result was reported; `null` = never, or a result from before results had a history. */
  const [reportedAt, setReportedAt] = useState<string | null>(null);
  /** The result the STORED petition carries, whatever the cell holds now. */
  const [storedResult, setStoredResult] = useState("");
  const resultLength = formData.ketQuaXuLyKhac.trim().length;
  // An old result may be longer than the limit; left as it is, it is not a report and nothing refuses it (BR-09).
  const resultTooLong =
    resultLength > RESULT_MAX_LENGTH && formData.ketQuaXuLyKhac.trim() !== storedResult.trim();
  /** The popup of the results: to report one, or only to read the ones before. */
  const [resultPopup, setResultPopup] = useState<"report" | "history" | null>(null);
  const [loadProblem, setLoadProblem] = useState<PetitionLoadProblem | null>(null);
  const [loadRound, setLoadRound] = useState(0);
  // Chỉ xem vì HAI lý do khác nhau: người mở chọn xem trước (route `:id`), hoặc không có quyền ghi hồ sơ này.
  const laTrangXem = isEditMode && cheDo === 'xem';
  const chiXem = isEditMode && (cheDo === 'xem' || quyenGhi === false);
  // Phân công: điều phối viên được làm cả ngoài phạm vi ghi (quyết định 19/09/2026) — chỉ ẩn với người thường.
  const { canDispatch, canCreate, canEdit } = usePermission();
  // In a form being edited the result cell itself is the input: a second one in the popup would leave two texts to
  // reconcile, so there the popup only shows the history.
  const reportsInPopup = chiXem && mayReport({ quyenGhi, quyenNhapKetQua }, canEdit(PERMISSION_RESOURCE.PETITIONS));
  // Snapshot formData đã lưu gần nhất — cập nhật khi save/patch để onPetitionPatched (popup In
  // chứng từ "Lưu bổ sung") không khiến form bị coi là dirty.
  const savedSnapshotRef = useRef<string>(JSON.stringify(INITIAL_FORM));
  /**
   * MỘT nguồn cán bộ duy nhất cho cả ứng dụng.
   *
   * Bản cũ tự gọi `/admin/users?limit=200` ngay tại đây: prod có 245 tài khoản đang hoạt động
   * nên ô chọn THIẾU ~45 người, lại còn kéo cả tài khoản đã khoá vào vì lời gọi riêng không
   * lọc `status`. Hook dùng chung phân trang 500 và lọc `status: active`. Cổng
   * `motNguonCanBo.gate` chặn lời gọi thẳng mọc lại.
   */
  const { data: dsCanBo = [], isLoading: dangTaiCanBo, isSuccess: officersLoaded } = useOfficerOptions();
  /**
   * Cán bộ mà hồ sơ ĐANG trỏ tới, lấy từ chính chi tiết đơn (`assignedTo`, `canBoDeXuat`).
   * Cần giữ riêng vì danh sách chọn chỉ nạp người đang hoạt động — xem `giuCanBoDaChon`.
   */
  const [canBoCuaHoSo, setCanBoCuaHoSo] = useState<{
    assignedTo?: CanBoTuHoSo | null;
    canBoDeXuat?: CanBoTuHoSo | null;
  }>({});

  /** Danh sách cho từng ô: luôn chứa người hồ sơ đang trỏ tới, kể cả khi người ấy đã ngừng hoạt động. */
  const dsNguoiDuocGiao = giuCanBoDaChon(dsCanBo, formData.assignedToId, canBoCuaHoSo.assignedTo, officersLoaded);
  // A new petition proposes the person signed in, whose name needs no list.
  const me = authStore.getUser() as Partial<AuthUser> | null;
  const dsCanBoDeXuat = giuCanBoDaChon(
    dsCanBo,
    formData.canBoDeXuatId,
    canBoCuaHoSo.canBoDeXuat ?? (me?.id && me.id === formData.canBoDeXuatId ? { ...me, id: me.id } : null),
    officersLoaded,
  );
  // Không bọc `useMemo`: `giuCanBoDaChon` trả mảng MỚI mỗi lần dựng khi phải thêm người đã
  // ngừng hoạt động, nên memo không bao giờ trúng — chỉ thêm chữ mà không tiết kiệm gì.
  // Người đang chọn được GHIM đầu danh sách thay vì rơi xuống "Chưa có tổ" ở tận đáy.
  const nhomNguoiDuocGiao = gomCanBoTheoTo(dsNguoiDuocGiao, formData.assignedToId);
  const nhomCanBoDeXuat = gomCanBoTheoTo(dsCanBoDeXuat, formData.canBoDeXuatId);
  // Khai với app "đang sửa dở" khi dữ liệu khác bản đã lưu — app không tự lên bản mới lúc này.
  useDauHieuDangSua(!isLoadingData && JSON.stringify(formData) !== savedSnapshotRef.current);
  const [recordUpdatedAt, setRecordUpdatedAt] = useState<string | null>(null);
  const [isDraftLoading, setIsDraftLoading] = useState(!isEditMode);
  // Nhóm II: convert state
  const [linkedIncidentId, setLinkedIncidentId] = useState<string | null>(null);
  const [linkedCaseId, setLinkedCaseId] = useState<string | null>(null);
  const [showConvertModal, setShowConvertModal] = useState(false);
  const canConvert = isEditMode && !linkedIncidentId && !linkedCaseId;

  /*
    ── Nhóm V: ô tổ hợp tra đơn trùng ──────────────────────────────────────────

    Ô tra TIỀN ÁN đi cùng ô "Tội danh cũ trước đây" (gỡ 20/09/2026 theo yêu cầu của anh). Giữ
    lại phần dựng mà ô đã ẩn là để lại mã chết cùng một lượt gọi mạng không ai nhìn thấy kết
    quả. Đầu API `/petitions/suspect-search` vẫn còn — đảo lại chỉ là dựng lại phần này.
  */
  type DupResult = { id: string; stt: string; senderName: string; receivedDate: string; summary: string | null };

  /** Tra đơn trùng cho ô "Ghi chú trùng đơn". Lỗi mạng → không có gợi ý, ô vẫn gõ được. */
  const timDonTrung = useCallback(
    async (q: string): Promise<DupResult[]> => {
      const params: Record<string, string> = { q };
      if (id) params.excludeId = id;
      const res = await api.get<DupResult[]>("/petitions/duplicate-search", { params });
      return Array.isArray(res.data) ? res.data : [];
    },
    [id],
  );

  /**
   * Tra các đơn đã có theo tên người gửi, xếp theo tần suất của tên (anh yêu cầu 22/09/2026), nay kèm từng
   * đơn với STT, ngày, trạng thái và Tóm tắt nội dung (anh yêu cầu 08/10/2026) để nhận ra đúng người, đúng việc.
   */
  const timDonTheoTen = useCallback(async (q: string): Promise<GoiYDon[]> => {
    const res = await api.get<GoiYDon[]>("/petitions/goi-y-don-theo-ten", { params: { q } });
    return Array.isArray(res.data) ? res.data : [];
  }, []);


  const defaults = useFormDefaults();

  // ── Entering the record from scanned images (feature flag ocr_import) ──
  // The form as a fresh create screen starts, defaults included: what "the officer has not touched" is measured against.
  const [ocrBaseline, setOcrBaseline] = useState<FormData | undefined>(undefined);
  useEffect(() => {
    // A copied petition starts from a blank form plus the copied values, which are the officer's: they are not
    // defaults, so the baseline is the blank form.
    if (cloneInput) {
      setOcrBaseline(taoFormDonThuMoi());
      return;
    }
    if (isEditMode || !defaults.isLoaded) return;
    setOcrBaseline({
      ...taoFormDonThuMoi(),
      receivedDate: defaults.today,
      unit: defaults.primaryTeamName || "",
      assignedTeamId: defaults.primaryTeamId || "",
      canBoDeXuatId: defaults.userId || "",
    });
  }, [isEditMode, cloneInput, defaults.isLoaded, defaults.today, defaults.primaryTeamId, defaults.primaryTeamName, defaults.userId]);
  const ocr = useOcrFormIntake({
    entity: "PETITION",
    access: PETITION_OCR_ACCESS,
    form: formData,
    setForm: setFormData,
    baseline: ocrBaseline,
    saved: effectiveEdit,
    // The server names fields as the shared layout does; this form keeps some of them under its own column names.
    toFormPath: (field) => dichLuu(field as CaseFieldPath),
  });

  // v0.42 — Auto-generate stt via engine in create mode.
  useEffect(() => {
    if (isEditMode) return;
    setIsDraftLoading(true);
    documentNumbersApi.draft('PETITION')
      // Chỉ set preview khi stt CÒN RỖNG — tránh race: nếu user lưu nhanh (create đã set stt THẬT
      // từ response) thì draft resolve muộn KHÔNG được ghi đè số thật bằng preview (codex).
      .then((r) => setFormData((prev) => (prev.stt ? prev : { ...prev, stt: r.previewNumber })))
      .catch((err) => console.error('draft fetch failed:', err))
      .finally(() => setIsDraftLoading(false));
  }, [isEditMode]);

  // Apply defaults on create mode (today, primary team text + FK).
  // assignedToId intentionally NOT defaulted — petition assignment is a dispatcher decision,
  // pre-filling self bypasses the workflow.
  useEffect(() => {
    if (isEditMode || cloneInput || !defaults.isLoaded) return;
    setFormData((prev) => ({
      ...prev,
      receivedDate:   prev.receivedDate   || defaults.today,
      unit:           prev.unit           || defaults.primaryTeamName  || "",
      assignedTeamId: prev.assignedTeamId || defaults.primaryTeamId    || "",
      // Cán bộ đề xuất mặc định = người đang đăng nhập (KHÁC assignedToId ở trên —
      // phân công là quyết định của điều phối, còn đề xuất là người tự ký).
      canBoDeXuatId:  prev.canBoDeXuatId  || defaults.userId           || "",
    }));
  }, [isEditMode, cloneInput, defaults.isLoaded, defaults.today, defaults.primaryTeamId, defaults.primaryTeamName, defaults.userId]);

  // Load petition data in edit mode
  useEffect(() => {
    if (!isEditMode) return;
    setIsLoadingData(true);
    setLoadProblem(null);
    api
      .get<{ success: boolean; data: Record<string, unknown> }>(`/petitions/${id}`)
      .then((res) => {
        const d = res.data.data;
        setQuyenGhi(d.quyenGhi as boolean | undefined);
        setQuyenXoa(d.quyenXoa as boolean | undefined);
        setQuyenNhapKetQua(d.quyenNhapKetQua as boolean | undefined);
        setReportedAt((d.ketQuaBaoCaoLuc as string | null | undefined) ?? null);
        setStoredResult((d.ketQuaXuLyKhac as string | null | undefined) ?? "");
        setLegacyRaw((d.legacyRaw as Record<string, unknown>) ?? null);
        // Tách đôi metadata đọc về: khoá nào bố cục hệ cũ đã có ô thì thuộc `legacyExtra`,
        // còn lại để `metaState` cho panel động. Cùng giữ một khoá ở hai vùng thì lúc gộp lại
        // vùng ghi sau đè vùng kia — cán bộ sửa ở panel động, bấm Lưu, không đổi gì.
        const metaDoc = (d.metadata as Record<string, unknown>) ?? {};
        const metaConLai: Record<string, unknown> = {};
        const metaTheoBoCuc: Record<string, string | string[] | boolean> = {};
        for (const [k, v] of Object.entries(metaDoc)) {
          if (KHOA_NHANH_PHU.has(k)) metaTheoBoCuc[k] = v as string | string[] | boolean;
          else metaConLai[k] = v;
        }
        setMetaState(metaConLai);
        const ps: Record<string, unknown> = {};
        for (const f of LEGACY_PARITY_FIELDS.petition) if (d[f.col] != null) ps[f.col] = d[f.col];
        setParityState(ps);
        setFormData({
          stt: (d.stt as string) ?? "",
          receivedDate: d.receivedDate
            ? toDateInput(d.receivedDate as string)
            : today(),
          // KHÔNG mặc định "bây giờ": hồ sơ cũ chưa có giờ thì ô để TRỐNG (NULL), bản in giữ khung điền tay.
          gioTiepNhan: (d.gioTiepNhan as string | null) ?? "",
          unit: (d.unit as string) ?? "",
          assignedTeamId: (d.assignedTeamId as string) ?? "",
          senderName: (d.senderName as string) ?? "",
          senderBirthYear: d.senderBirthYear ? String(d.senderBirthYear) : "",
          senderAddress: (d.senderAddress as string) ?? "",
          senderPhone: (d.senderPhone as string) ?? "",
          senderEmail: (d.senderEmail as string) ?? "",
          suspectedPerson: (d.suspectedPerson as string) ?? "",
          suspectedAddress: (d.suspectedAddress as string) ?? "",
          priority: (d.priority as string) ?? "",
          summary: (d.summary as string) ?? "",
          detailContent: (d.detailContent as string) ?? "",
          attachmentsNote: (d.attachmentsNote as string) ?? "",
          deadline: toDateInput(d.deadline as string | null | undefined),
          assignedToId: d.assignedToId ? String(d.assignedToId) : "",
          canBoDeXuatId: d.canBoDeXuatId ? String(d.canBoDeXuatId) : "",
          notes: (d.notes as string) ?? "",
          nhanThay: (d.nhanThay as string) ?? "",
          deXuat: (d.deXuat as string) ?? "",
          raSoatTrung: (d.raSoatTrung as string) ?? "Không",
          baoCaoBanGiamDoc: Boolean(d.baoCaoBanGiamDoc),
          senderIdNumber: (d.senderIdNumber as string) ?? "",
          senderIdIssueDate: toDateInput(d.senderIdIssueDate as string | null | undefined),
          senderIdIssuePlace: (d.senderIdIssuePlace as string) ?? "",
          senderIsAnonymous: Boolean(d.senderIsAnonymous),
          loaiThongTin: (d.loaiThongTin as string) ?? "",
          soPhieuChuyen: (d.soPhieuChuyen as string) ?? "",
          ngayPhieuChuyen: toDateInput(d.ngayPhieuChuyen as string | null | undefined),
          ngayTiepNhanNguonTin: toDateInput(d.ngayTiepNhanNguonTin as string | null | undefined),
          toiDanhBanDau: (d.toiDanhBanDau as string) ?? "",
          crimeChinhId: (d.crimeChinhId as string) ?? "",
          noiXayRa: (d.noiXayRa as string) ?? "",
          noiXayRaPhuongXa: (d.noiXayRaPhuongXa as string) ?? "",
          ngayXayRa: toDateInput(d.ngayXayRa as string | null | undefined),
          loaiToiPham: (d.loaiToiPham as string) ?? "",
          phuongThucThuDoan: (d.phuongThucThuDoan as string) ?? "",
          ngayGiaoDonViGiaiQuyet: toDateInput(d.ngayGiaoDonViGiaiQuyet as string | null | undefined),
          laCongNgheCao: Boolean(d.laCongNgheCao),
          lanhDaoToTung: (d.lanhDaoToTung as string) ?? "",
          ketQuaXuLyKhac: (d.ketQuaXuLyKhac as string) ?? "",
          thoiHanUTDT: toDateInput(d.thoiHanUTDT as string | null | undefined),
          // Field-parity bổ sung tab "Thông tin" form cũ /doi-1/Them (2026-06-26)
          nguonDon: (d.nguonDon as string) ?? "",
          petitionDate: toDateInput(d.petitionDate as string | null | undefined),
          /*
            Hồ sơ CŨ chỉ có cột ngày thật (trước bản này, hoặc tạo bằng CLI di trú / API sau
            đó): suy cột EDTF ra từ nó. Không suy thì ba ô hiện TRẮNG cho một đơn CÓ ngày, và
            chỉ cần cán bộ gõ rồi xoá là `petitionDate` bị xoá theo.
          */
          ngayVietDonEdtf:
            (d.ngayVietDonEdtf as string) ||
            (d.petitionDate ? toDateInput(d.petitionDate as string) : ""),
          /*
            Hồ sơ DI TRÚ: bản gốc nằm ở `legacyRaw.ngay_viet_don`, ba cột đều rỗng.
            
            Đo prod 21/09/2026: 4.454 đơn thư + 7 vụ việc + 15 vụ án rơi vào trạng thái ấy. Hàm hiển thị
            phía máy chủ vẫn IN ra chữ gốc (đường lùi cuối), nhưng form mở ra thì ô TRỐNG — cán bộ không
            nhìn thấy thứ hệ sắp in, nên không sửa được nó và cũng không biết nó tồn tại.
            
            Nạp vào ô: thấy được thì sửa được. Chữ chỉ được dùng khi ba cột kia đều rỗng, nên hồ sơ cán bộ
            đã sửa trên hệ mới không bị bản gốc chưa sửa đè lên.
          */
          ngayVietDonChu:
            (d.ngayVietDonChu as string) ||
            (!d.petitionDate && !d.ngayVietDonEdtf
              ? (((d.legacyRaw ?? {}) as Record<string, unknown>)[
                  "ngay_viet_don"
                ] as string) ?? ""
              : ""),
          ngayDeXuat: toDateInput(d.ngayDeXuat as string | null | undefined),
          phanLoaiNguonTin: (d.phanLoaiNguonTin as string) ?? "",
          dieuTraVien: (d.dieuTraVien as string) ?? "",
          donViGiaiQuyet: (d.donViGiaiQuyet as string) ?? "",
          // Hồ sơ chưa qua backfill (hoặc tạo bằng đường không đi qua form) thì `huongXuLy`
          // rỗng — để trống chứ không đoán, vì đoán sai sẽ đổi trạng thái hồ sơ lúc lưu.
          huongXuLy: (d.huongXuLy as FormData["huongXuLy"]) ?? "",
          thuocThamQuyen: (d.thuocThamQuyen as boolean) ?? true,
          // ── Cột hệ cũ thêm 26/08/2026 ──
          baoCaoBanGiamDocText: (d.baoCaoBanGiamDocText as string) ?? "",
          tinhTrang: (d.tinhTrang as string) ?? "",
          soQDPhanCongNguonTin: (d.soQDPhanCongNguonTin as string) ?? "",
          ngayQDPhanCongNguonTin: toDateInput(d.ngayQDPhanCongNguonTin as string | null | undefined),
          soQDTamDinhChiNguonTin: (d.soQDTamDinhChiNguonTin as string) ?? "",
          ngayQDTamDinhChiNguonTin: toDateInput(d.ngayQDTamDinhChiNguonTin as string | null | undefined),
          canCuTamDinhChiNguonTin: (d.canCuTamDinhChiNguonTin as string) ?? "",
          soPhucHoiNguonTin: (d.soPhucHoiNguonTin as string) ?? "",
          ngayPhucHoiNguonTin: toDateInput(d.ngayPhucHoiNguonTin as string | null | undefined),
          ghiChuKhac: (d.ghiChuKhac as string) ?? "",
          phanLoaiToiPhamLinhVuc: (d.phanLoaiToiPhamLinhVuc as string) ?? "",
          yeuCauBoSung: (d.yeuCauBoSung as string) ?? "",
          soTienBiThietHai: d.soTienBiThietHai != null ? String(d.soTienBiThietHai) : "",
          soLuongBiHai: d.soLuongBiHai != null ? String(d.soLuongBiHai) : "",
          sttCu: (d.sttCu as string) ?? "",
          // Ô hệ cũ chưa có cột riêng — nằm trong metadata của máy chủ.
          legacyExtra: metaTheoBoCuc,
        });
        // Giữ hồ sơ cán bộ mà đơn đang trỏ tới: danh sách chọn chỉ nạp người đang hoạt động,
        // nên nếu người được giao đã nghỉ thì chỉ chỗ này còn biết tên họ.
        setCanBoCuaHoSo({
          assignedTo: (d.assignedTo as CanBoTuHoSo | null) ?? null,
          canBoDeXuat: (d.canBoDeXuat as CanBoTuHoSo | null) ?? null,
        });
        setRecordUpdatedAt((d.updatedAt as string) ?? null);
        // Nhóm II: track linked IDs to show/hide convert button
        setLinkedIncidentId((d.linkedIncidentId as string) ?? null);
        setLinkedCaseId((d.linkedCaseId as string) ?? null);
        // Snapshot the loaded values so isDirty is false until the officer types.
        // Must match the next setFormData state shape — recompute on next render via setTimeout fallback.
        setTimeout(() => {
          setFormData((curr) => {
            savedSnapshotRef.current = JSON.stringify(curr);
            return curr;
          });
        }, 0);
      })
      .catch((err: unknown) => {
        const { status } = extractApiError(err);
        setLoadProblem(status === 403 ? "forbidden" : status === 404 ? "missing" : "failed");
      })
      .finally(() => setIsLoadingData(false));
  }, [id, isEditMode, loadRound]);

  const validateForm = (): boolean => {
    // Từ đây trở đi nhóm gập được phép hiện trạng thái lỗi — xem `daBamLuu`.
    setDaBamLuu(true);
    // priority optional (backend @IsOptional); summary KHÔNG còn bắt buộc (đã ẩn — YC2).
    const { msgs } = computeFormErrors(formData, effectiveEdit);
    setErrors(msgs);
    return msgs.length === 0;
  };

  // Tách phần LƯU (không điều hướng) → trả { ok, id } để onSave/onSaveAndExport
  // quyết định điều hướng hay mở popup xuất chứng từ. [F2] create bắt id từ response.
  const refuseResult = (code: string) => {
    setErrors([petitionResults.errors[code]]);
    setResultError(petitionResults.errors[code]);
    setTabDangMo("info");
    setTabQuyTrinh(null);
    setTimeout(() => {
      const cell = document.querySelector<HTMLElement>('[data-testid="field-ketQuaXuLyKhac"]');
      cell?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      cell?.focus({ preventScroll: true });
    }, 0);
  };

  const saveOnly = async (): Promise<{ ok: boolean; id: string | null; uploadFailed?: number }> => {
    if (savingRef.current) return { ok: false, id: null }; // đang lưu → bỏ qua click lặp
    if (chiXem || loadProblem) return { ok: false, id: null }; // chỉ xem: máy chủ sẽ 403 — không gửi
    if (!validateForm()) {
      // Mọi ô có thể báo lỗi đều nằm ở tab Thông tin. Đang đứng ở tab khác mà bấm Lưu thì ô
      // lỗi nằm trong khối ẩn — cán bộ thấy thông báo mà không thấy ô nào để sửa. Nhảy về
      // trước, rồi mới đưa con trỏ vào ô.
      setTabDangMo("info");
      setTabQuyTrinh(null);
      // Focus ô lỗi đầu tiên (thay vì chỉ scroll top) — YC3. Chờ một nhịp để tab kịp hiện.
      setTimeout(() => {
        if (!focusFirstError()) window.scrollTo({ top: 0, behavior: "smooth" });
      }, 0);
      return { ok: false, id: null };
    }
    if (resultTooLong) {
      refuseResult(RESULT_ERROR.TOO_LONG);
      return { ok: false, id: null };
    }
    savingRef.current = true;
    setIsSubmitting(true);
    try {
      const duplicateReview = await duplicateReviewRef.current?.verify();
      if (duplicateReview && !duplicateReview.ok) {
        duplicateReviewContainerRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        return { ok: false, id: null };
      }
      const payload = buildPetitionPayload(formData, {
        effectiveEdit,
        parityState,
        metaState,
      });
      let savedId: string | null;
      let savedUpdatedAt: string | undefined;
      if (effectiveEdit) {
        const res = await api.put(`/petitions/${effectiveId}`, { ...payload, acknowledgedDuplicateIds: duplicateReview?.acknowledgedIds ?? [], expectedUpdatedAt: recordUpdatedAt ?? undefined });
        savedId = effectiveId ?? null;
        const saved = (res?.data as { data?: { updatedAt?: string; ketQuaBaoCaoLuc?: string | null } } | undefined)?.data;
        savedUpdatedAt = saved?.updatedAt;
        if (saved?.ketQuaBaoCaoLuc !== undefined) setReportedAt(saved.ketQuaBaoCaoLuc);
      } else {
        const res = await api.post("/petitions", { ...payload, ...ocr.bindingForSave(), acknowledgedDuplicateIds: duplicateReview?.acknowledgedIds ?? [] });
        // Envelope {success, data:{id,updatedAt,stt}} — không auto-unwrap (xem lib/api).
        const data = (res?.data as { data?: PhanHoiTaoDon } | undefined)?.data;
        savedId = data?.id ?? null;
        savedUpdatedAt = data?.updatedAt;
        // PR2: chuyển sang "effective edit" để lưu lần kế = PUT (không tạo đơn trùng).
        if (savedId) setCreatedId(savedId);
        // The scans now belong to the saved record; this screen must not offer them again.
        ocr.afterCreated();
        // Nạp lại giá trị do backend cấp để form khỏi lệch: SỐ TIẾP NHẬN THẬT (khác preview draft) và HẠN
        // giải quyết vừa tính — thiếu hạn thì lần lưu kế (PUT) gửi null và xoá nó (xem `ketQuaTao.ts`).
        const napLai = phanNapLaiSauKhiTao(data);
        if (Object.keys(napLai).length > 0) setFormData((p) => ({ ...p, ...napLai }));
      }
      // Refresh optimistic-lock baseline từ response: nếu không, lưu lần 2 (vd sau "Lưu và xuất
      // file" ở lại form) gửi recordUpdatedAt CŨ → BE P2025 → 409 "đã được chỉnh sửa bởi người
      // dùng khác" dù chỉ mình mình sửa. + snapshot để isDirty không lệch.
      if (savedUpdatedAt) setRecordUpdatedAt(savedUpdatedAt);
      savedSnapshotRef.current = JSON.stringify(formData);
      setStoredResult(formData.ketQuaXuLyKhac);
      // PR2: tạo mới có đính file → upload các file đã stage vào đơn vừa tạo (tuần tự).
      // Upload-fail một phần → GIỮ file lỗi trong stage để retry, KHÔNG mất; báo uploadFailed.
      let uploadFailed = 0;
      for (const kho of [stageRef, stageKetQuaRef]) {
        if (savedId && kho.current?.hasStaged()) {
          const r = await kho.current.uploadAll(savedId);
          uploadFailed += r.failed.length;
        }
      }
      return { ok: true, id: savedId, uploadFailed };
    } catch (err: unknown) {
      const response = (err as { response?: { status?: number; data?: { code?: string } } })?.response;
      if (response?.status === 409 && response.data?.code === 'DUPLICATE_REVIEW_REQUIRED') {
        await duplicateReviewRef.current?.verify();
        duplicateReviewContainerRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        return { ok: false, id: null };
      }
      // Luôn hiển thị MESSAGE THẬT của backend: phân biệt đúng "đã được chỉnh sửa bởi người dùng
      // khác" (optimistic-lock P2025) vs "Số tiếp nhận đã tồn tại" (trùng số P2002) — không gán
      // cứng 1 message cho mọi 409 (bug cũ làm tạo-mới hiểu nhầm thành optimistic-lock).
      const { code, messages } = extractApiError(err, "Có lỗi xảy ra khi lưu đơn thư. Vui lòng thử lại.");
      if (code && RESULT_CELL_CODES.has(code)) {
        // Everything typed stays; the person is taken to the one cell that was refused, with the way to do it right.
        refuseResult(code);
        return { ok: false, id: null };
      }
      setErrors(messages);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return { ok: false, id: null };
    } finally {
      savingRef.current = false;
      setIsSubmitting(false);
    }
  };

  // "Lưu" thường → lưu xong về danh sách (hành vi cũ).
  const onSave = async () => {
    const r = await saveOnly();
    if (!r.ok) return;
    if (r.uploadFailed) {
      // Đơn ĐÃ lưu (createdId set → lưu lại = PUT, không trùng); ở lại để retry upload.
      setErrors([`Đã lưu đơn thư nhưng ${r.uploadFailed} file tải lên lỗi. Bấm "Thử lại tải lên" rồi lưu lại.`]);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    navigate(petitionsListPath());
  };

  // "Lưu và xuất file" → lưu xong mở popup xuất chứng từ (KHÔNG điều hướng tới khi đóng popup).
  const onSaveAndExport = async () => {
    const r = await saveOnly();
    if (!r.ok) return;
    if (r.uploadFailed) {
      setErrors([`Đã lưu đơn thư nhưng ${r.uploadFailed} file tải lên lỗi. Bấm "Thử lại tải lên" trước khi xuất.`]);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (r.id) { setExportNavigateOnClose(true); setExportModalForId(r.id); }
    else navigate(petitionsListPath()); // không lấy được id → về danh sách (degrade an toàn)
  };

  // Form submit (phím Enter) → lưu thường.
  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    void onSave();
  };

  const handleCancel = () => {
    // Nothing can have been typed in a petition that is only being read.
    if (chiXem || confirm("Bạn có chắc chắn muốn hủy? Dữ liệu chưa lưu sẽ bị mất.")) navigate(petitionsListPath());
  };

  const handleClone = () => {
    navigate('/petitions/new', {
      state: {
        clonePetition: {
          formData,
          metaState: cloneUserMetadata(metaState),
          parityState: structuredClone(parityState),
        } satisfies PetitionCloneState,
      },
    });
  };

  // Phím tắt form: F2 Lưu, Esc Hủy, F4 Xuất/In chứng từ, F3 Xóa (chỉ khi SỬA).
  const deleteModal = useDeleteResourceModalSafe();
  // Tạo nhanh mục danh mục (Đơn vị xử lý, Loại thông tin) ngay trên ô tìm. Bản "Safe": form này
  // còn được dựng ở vài chỗ không bọc CompositeModalProvider (ca kiểm, màn nhúng) — ném ở đó là
  // trắng màn hình vì tính năng phụ.
  const taoNhanh = useQuickCreateDirectoryModalSafe();
  useFormShortcuts({
    onSave: () => void onSave(),
    onCancel: handleCancel,
    onExportDocs: () => {
      if (effectiveId) { setExportNavigateOnClose(false); setExportModalForId(effectiveId); }
      else void onSaveAndExport();
    },
    onDelete: () => {
      if (id && deleteModal) {
        deleteModal.open({ resourceType: "petitions", recordId: id, onSuccess: () => navigate(petitionsListPath()) });
      }
    },
    canDelete: isEditMode && !chiXem && !loadProblem && quyenXoa !== false,
    onReset: () =>
      lamTrongForm({
        isEditMode,
        xacNhan: () =>
          confirm('Làm trống form và nhập lại từ đầu? Dữ liệu chưa lưu sẽ mất.'),
        diToi: navigate,
        taiLai: () => window.location.reload(),
      }),
  });

  const update = (field: keyof FormData, value: string | boolean) =>
    setFormData((prev) => ({ ...prev, [field]: value }));

  const applyResult = (petition: PetitionAfterResult) => {
    setReportedAt(petition.ketQuaBaoCaoLuc);
    setStoredResult(petition.ketQuaXuLyKhac ?? "");
    setRecordUpdatedAt(petition.updatedAt);
    setFormData((prev) => {
      const next = { ...prev, ketQuaXuLyKhac: petition.ketQuaXuLyKhac ?? "" };
      savedSnapshotRef.current = JSON.stringify(next);
      return next;
    });
  };

  if (isLoadingData) {
    return (
      <div className="p-6 flex items-center justify-center min-h-64">
        <p className="text-slate-500">Đang tải dữ liệu...</p>
      </div>
    );
  }

  if (loadProblem) {
    return (
      <PetitionLoadFailure
        problem={loadProblem}
        onBack={() => navigate(petitionsListPath())}
        onRetry={() => setLoadRound((n) => n + 1)}
      />
    );
  }

  /**
   * Ô riêng cho vài trường mà hệ mới mạnh hơn hẳn ô chữ của hệ cũ.
   *
   * Bố cục hệ cũ quyết nhãn, thứ tự và chỗ đứng; các ô này giữ nguyên chỗ nhưng đổi ruột —
   * số điện thoại có định dạng, "Ghi chú trùng đơn" tra được đơn trùng, "Tội danh cũ trước
   * đây" tra được tiền án, "Loại thông tin" chọn từ danh mục. Bỏ chúng đi để giống hệ cũ là
   * hạ cấp năng lực.
   */
  const oRieng: Partial<Record<string, (label: string) => React.ReactNode>> = {
    /**
     * Nguồn đơn/Đơn vị giao — cùng khuôn "Loại thông tin".
     *
     * Hệ cũ để ô này là chữ tự do. Đo trên bản chạy thật 20/09/2026: 47.456 đơn có giá trị
     * nhưng **1.431 cách viết** cho cùng vài chục nguồn (Bưu điện 14.758, Trực tiếp 10.656,
     * "trực tiếp" 956). Vừa mất thời gian gõ, vừa làm thống kê theo nguồn vô nghĩa.
     *
     * Giá trị vẫn lưu là CHUỖI TÊN vào cột `nguonDon`, nên không phải di trú cột và cột bóng
     * tìm kiếm `nguon_don_bd` không đổi.
     */
    nguonDon: (label) => (
      <FKSelect
        label={label}
        directoryType="NGUON_DON"
        value={formData.nguonDon}
        onChange={(v) => update("nguonDon", v)}
        placeholder="Gõ để tìm, không có thì nhấn Enter để tạo mới"
        testId="field-nguonDon"
        canCreate={!!taoNhanh}
        onCreateNew={(tenGoiY) =>
          taoNhanh?.open({
            type: "NGUON_DON",
            tenGoiY,
            onCreated: (ten) => update("nguonDon", ten),
          })
        }
      />
    ),
    /**
     * Ngày viết đơn — MỘT Ô CHỮ, cho phép thiếu thành phần.
     *
     * Giấy tờ nhiều khi chỉ ghi tháng/năm. Ô cũ là `<input type="date">` bắt buộc đủ ngày nên
     * cán bộ đành để TRỐNG HẲN, mất luôn năm/tháng vốn đã biết.
     *
     * Bản 19/09 dùng ba ô phân đoạn; anh đảo lại sau một ngày dùng thật vì thao tác thường
     * xuyên là CHÉP ngày từ đơn giấy hay từ Word rồi dán một lần, mà ba ô làm việc ấy khó hơn.
     *
     * Nhập đủ → ghi cả `petitionDate` (cột ngày thật, để lọc/sắp xếp/in không đổi) lẫn chuỗi
     * EDTF. Nhập thiếu → chỉ ghi EDTF, cột ngày để TRỐNG: không bao giờ bịa ngày 01.
     */
    petitionDate: (label) => (
      <PartialDateInput
        label={label}
        /*
          CHỮ TỰ DO (21/09/2026). Ô này từng chặn mọi chữ không đọc ra một ngày, nên cán bộ gõ
          `../../2026, 31/01/2026 (đơn không có chữ ký người đứng đơn)` là bị mắng "Năm phải đủ
          4 chữ số" — trong khi năm đã đủ bốn chữ số.

          Đo prod: 4.454/46.129 hồ sơ mang giá trị không đọc ra được một ngày, vì đây là hồ sơ
          GỘP nhiều đơn. Hệ đọc được thứ nó không cho phép tạo ra.

          Nay giữ nguyên văn để in đúng ra Word, và vẫn suy ra ngày khi đọc được để hồ sơ còn
          lọc/sắp được. `onDoc` trả cả ba nên form không phải tự đoán lại lần nữa.
        */
        chuTuDo
        value={formData.ngayVietDonEdtf || null}
        valueChu={formData.ngayVietDonChu || null}
        onDoc={(ra) =>
          setFormData((prev) => ({
            ...prev,
            ngayVietDonEdtf: ra.edtf ?? "",
            petitionDate: ra.ngayThat ?? "",
            ngayVietDonChu: ra.chu ?? "",
          }))
        }
        onChange={() => {}}
        testId="field-petitionDate"
      />
    ),
    // Một ô duy nhất hỏi loại, như hệ cũ (14/09/2026). Chọn từ danh mục để cùng một loại không
    // bị gõ thành nhiều biến thể; chưa có thì tạo nhanh. Nhóm hạn giải quyết do máy chủ suy từ
    // danh mục, form không gửi `petitionType`.
    loaiThongTin: (label) => (
      <FKSelect
        label={label}
        directoryType="LOAI_THONG_TIN"
        value={formData.loaiThongTin}
        onChange={(v) => update("loaiThongTin", v)}
        placeholder="Gõ để tìm, không có thì nhấn Enter để tạo mới"
        testId="field-loaiThongTin"
        canCreate={!!taoNhanh}
        onCreateNew={(tenGoiY) =>
          taoNhanh?.open({
            type: "LOAI_THONG_TIN",
            tenGoiY,
            onCreated: (ten) => update("loaiThongTin", ten),
          })
        }
      />
    ),
    senderPhone: (label) => (
      <>
        <label className="block text-sm font-medium text-slate-700 mb-1.5">{label}</label>
        <div className="relative">
          <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <PhoneInput value={formData.senderPhone} onValueChange={(v) => update("senderPhone", v)} className="w-full pl-9 pr-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="09xx xxx xxx" readOnly={chiXem} data-testid="field-senderPhone" />
        </div>
      </>
    ),
    /*
      Ô "Tên cá nhân, cơ quan, tổ chức cung cấp, bị hại" — anh yêu cầu 22/09/2026 cho tra lại
      dữ liệu cũ trong khi gõ.

      Vẫn là ô CHỮ TỰ DO: gõ một tên chưa từng có luôn phải lưu được. Đo bản sao prod cùng ngày:
      25.818 cách viết tên khác nhau trên 47.169 hồ sơ, gõ `tran` ra 3.517 tên — nên gợi ý xếp
      theo TẦN SUẤT, để cán bộ nhập lại đúng cách viết đã dùng thay vì đẻ biến thể thứ 25.819.
    */
    /*
      "Kết quả xử lý, giải quyết khác" — anh yêu cầu 22/09/2026 thêm khu tải tệp NGAY CẠNH ô
      này, cho tệp NHẬN VỀ từ các đơn vị xử lý.

      Ô chữ giữ nguyên hình dạng cũ (textarea 4 dòng của bố cục hệ cũ); khu tệp đứng ngay dưới,
      lọc đúng loại `KET_QUA_DON_VI_XU_LY` nên không lẫn tệp nghiệp vụ khác.

      Chế độ SỬA dùng `EntityDocumentsTab` (tải lên thẳng, có id). Chế độ TẠO MỚI chưa có id nên
      dùng `PetitionCreateDocumentsStage` — xếp hàng rồi tải sau khi Lưu, đúng khuôn khu tệp
      chung đang chạy. Hai khu, hai hàng đợi riêng, cả hai đều được tải lên sau khi lưu.
    */
    ketQuaXuLyKhac: (label) => (
      <>
        <label className="block text-sm font-medium text-slate-700 mb-1.5">{label}</label>
        <textarea
          rows={4}
          value={formData.ketQuaXuLyKhac}
          onChange={(e) => {
            setResultError("");
            update("ketQuaXuLyKhac", e.target.value);
          }}
          aria-invalid={resultError !== "" || resultTooLong}
          className="w-full px-4 py-2.5 text-base sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          placeholder="Các trường hợp xử lý giải quyết khác"
          readOnly={chiXem}
          data-testid="field-ketQuaXuLyKhac"
        />
        {!chiXem && (
          <p
            className={`mt-1 text-xs ${resultTooLong ? "text-red-700" : "text-slate-500"}`}
            data-testid="dem-ky-tu-field-ketQuaXuLyKhac"
          >
            {petitionResults.popup.counter(resultLength, RESULT_MAX_LENGTH)}
          </p>
        )}
        {resultError && (
          <p role="alert" className="mt-1 text-sm text-red-700" data-testid="loi-field-ketQuaXuLyKhac">
            {resultError}
          </p>
        )}
        {isEditMode && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600" data-testid="bao-cao-gan-nhat">
            <span>
              {reportedAt
                ? petitionResults.form.latest(formatReportedAt(reportedAt))
                : storedResult
                  ? petitionResults.form.latest(petitionResults.form.latestUnknown)
                  : petitionResults.form.none}
            </span>
            <button
              type="button"
              onClick={() => setResultPopup(reportsInPopup ? "report" : "history")}
              className="font-medium text-blue-700 hover:underline"
              data-testid="lien-ket-lich-su-ket-qua"
            >
              {petitionResults.form.openHistory}
            </button>
          </div>
        )}
        <div className="mt-3" data-testid="khu-tep-ket-qua">
          {effectiveId ? (
            <EntityDocumentsTab
              entityKind="petition"
              entityId={effectiveId}
              chiXem={chiXem}
              chiLoai={[LOAI_TEP_KET_QUA]}
              loaiMacDinh={LOAI_TEP_KET_QUA}
              tieuDe="Tệp nhận từ đơn vị xử lý"
            />
          ) : (
            <PetitionCreateDocumentsStage
              ref={stageKetQuaRef}
              tienToTestId="stage-ket-qua"
              chiLoai={[LOAI_TEP_KET_QUA]}
              loaiMacDinh={LOAI_TEP_KET_QUA}
              tieuDe="Tệp nhận từ đơn vị xử lý"
            />
          )}
        </div>
      </>
    ),
    senderName: (label) => (
      <>
        <label className="block text-sm font-medium text-slate-700 mb-1.5">{label}</label>
        <ONhapGoiY<GoiYDon>
          value={formData.senderName}
          onChange={(v) => update("senderName", v)}
          timGoiY={timDonTheoTen}
          // Mỗi hàng là MỘT ĐƠN: khoá theo mã đơn (cùng một tên xuất hiện nhiều hàng), chọn thì điền tên.
          khoa={(g) => g.id}
          nhan={(g) => g.ten}
          hien={(g, ngu) => <GoiYDonThu don={g} dangTo={ngu.dangTo} />}
          // Người dùng bàn phím không với tới liên kết "Mở" (Tab đóng danh sách): Ctrl/Cmd+Enter trên hàng đang tô.
          moHang={(g) => window.open(`/petitions/${g.id}`, '_blank', 'noopener,noreferrer')}
          placeholder="Gõ tên để tra lại dữ liệu đã có, hoặc nhập tên mới"
          testId="field-senderName"
        />
      </>
    ),
    raSoatTrung: (label) => (
      <>
        <label className="block text-sm font-medium text-slate-700 mb-1.5">{label}</label>
        <ONhapGoiY<DupResult>
          value={formData.raSoatTrung}
          onChange={(v) => update("raSoatTrung", v)}
          timGoiY={timDonTrung}
          khoa={(r) => r.id}
          nhan={(r) =>
            `${r.stt} - ${r.senderName} (${new Date(r.receivedDate).toLocaleDateString('vi-VN')})`
          }
          hien={(r) => (
            <>
              <span className="font-medium">{r.stt}</span>
              <span className="text-slate-600 ml-2">{r.senderName}</span>
              {r.summary && <div className="text-slate-500 text-xs truncate">{r.summary}</div>}
            </>
          )}
          placeholder="Gõ tên/STT để tìm đơn trùng, hoặc nhập 'Không'"
          testId="duplicate-search-input"
        />
      </>
        ),
  };

  /**
   * Khối "Nội dung phiếu đề xuất" — cắm NGAY SAU ô "Nhận xét" của bố cục hệ cũ.
   *
   * Vị trí không phải chuyện thẩm mỹ: đọc tới Nhận xét là tới bước quyết định hướng xử
   * lý. Đặt ở cuối tab thì cán bộ điền xong Nhận xét không thấy bước kế tiếp; đặt trong
   * khối gập "Bổ sung hệ mới" thì không thấy gì cả (lỗi 09/09/2026).
   */
  const khoiNoiDungDeXuat = (
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm" data-testid="section-noi-dung-phieu-de-xuat">
              <div className="border-b border-slate-200 px-6 py-4">
                <h2 className="font-bold text-slate-800">Nội dung phiếu đề xuất</h2>
                <p className="text-xs text-slate-500 mt-1">Nội dung nghiệp vụ phục vụ xuất Phiếu đề xuất, Phiếu chuyển, Thông báo. Bắt buộc khi xuất Phiếu đề xuất.</p>
              </div>
              <div className="p-4 sm:p-6 space-y-4">
                {/* Hướng xử lý — thay ô tích "Thuộc thẩm quyền" (09/09/2026).
                    Quyết định ba thứ cùng lúc: nguồn của ô Đơn vị xử lý, câu in ở dòng "Đề xuất"
                    trên Phiếu đề xuất, và trạng thái hồ sơ. */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <span className="block text-sm font-medium text-slate-700 mb-2">Hướng xử lý</span>
                  <div className="flex flex-wrap gap-2 mb-3" role="radiogroup" aria-label="Hướng xử lý">
                    {HUONG_XU_LY_OPTIONS.map((o) => (
                      <button
                        key={o.value}
                        type="button"
                        role="radio"
                        aria-checked={formData.huongXuLy === o.value}
                        // Chế độ xem: khoá hẳn nhưng vẫn hiện lựa chọn đang chọn (nền xanh).
                        disabled={chiXem}
                        onClick={() => {
                          // Đổi hướng → xoá đơn vị đã chọn: tên tổ nội bộ và tên đơn vị ngoài là
                          // hai tập khác nhau, giữ lại sẽ ghi một giá trị không có trong nguồn mới.
                          setFormData((prev) =>
                            prev.huongXuLy === o.value
                              ? prev
                              : { ...prev, huongXuLy: o.value, donViGiaiQuyet: "" },
                          );
                        }}
                        className={`px-3 py-2 text-sm rounded-lg border transition-colors ${
                          formData.huongXuLy === o.value
                            ? "bg-blue-600 border-blue-600 text-white font-medium"
                            : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
                        }`}
                        data-testid={`field-huongXuLy-${o.value}`}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                  {laHuongNoiBo(formData.huongXuLy) ? (
                    <FKSelect
                      label="Đơn vị xử lý"
                      /*
                        GHIM giá trị đang lưu lên đầu: 64% đơn thư (30.285/47.484) mang tên đơn vị
                        hệ cũ không khớp tổ nội bộ nào. Không ghim thì ô hiện placeholder — trông
                        như RỖNG — và cán bộ chọn tổ khác đè mất đơn vị gốc.

                        Dùng ĐÚNG primitive đã có cho ô Tình trạng (`optionsGiuGiaTriLa`), không
                        dựng hàm thứ hai cùng việc.
                      */
                      options={optionsGiuGiaTriLa(teamOptions, formData.donViGiaiQuyet, {
                        ghimDau: true,
                        nhanPhu: NHAN_NGOAI_DANH_SACH,
                      })}
                      value={formData.donViGiaiQuyet}
                      onChange={(v) => update("donViGiaiQuyet", v)}
                      placeholder="Chọn Tổ/Nhóm xử lý, hoặc gõ tên đơn vị rồi Tạo mới"
                      testId="field-donViGiaiQuyet"
                      /*
                        Tạo mới ghi vào DANH MỤC đơn vị, KHÔNG đẻ ra một Tổ thật: Tổ gắn với
                        thành viên, quyền và phạm vi dữ liệu, nên tạo từ form đơn thư sẽ sinh ra
                        tổ rỗng không ai thuộc về và hồ sơ giao vào đó thì không ai nhìn thấy.

                        Danh sách vẫn chỉ 26 Tổ/Nhóm, KHÔNG trộn 1.433 mục danh mục vào: ô chọn
                        chỉ lọc tại chỗ trên 200 dòng đầu, nên trộn vào là cán bộ gõ đúng tên có
                        thật mà không thấy rồi tạo bản trùng. Thay vào đó `POST /directories/quick`
                        chặn trùng phía máy chủ — gõ tên đã có thì nó trả về mục cũ và chọn luôn.
                      */
                      canCreate={!!taoNhanh}
                      onCreateNew={(tenGoiY) =>
                        taoNhanh?.open({
                          type: "DON_VI",
                          tenGoiY,
                          onCreated: (ten) => update("donViGiaiQuyet", ten),
                        })
                      }
                    />
                  ) : (
                    <FKSelect
                      label="Đơn vị xử lý"
                      directoryType="DON_VI"
                      value={formData.donViGiaiQuyet}
                      onChange={(v) => update("donViGiaiQuyet", v)}
                      placeholder="Gõ để tìm, không có thì nhấn Enter để tạo mới"
                      testId="field-donViGiaiQuyet"
                      canCreate={!!taoNhanh}
                      onCreateNew={(tenGoiY) =>
                        taoNhanh?.open({
                          type: "DON_VI",
                          tenGoiY,
                          // Tạo xong thì chọn ngay — nếu không, cán bộ vừa tạo lại phải tự đi tìm.
                          onCreated: (ten) => update("donViGiaiQuyet", ten),
                        })
                      }
                    />
                  )}
                  {/* Ô này KHÔNG tạo mới được ở hướng nội bộ — nói rõ ranh giới và chỉ đường,
                      thay vì để cán bộ tưởng hệ thống hỏng. Xem `ChiDanDonViXuLy`. */}
                  <ChiDanDonViXuLy huong={formData.huongXuLy} donVi={formData.donViGiaiQuyet} teams={teamChoices} />
                  <p className="mt-1 text-xs text-slate-500">{moTaHuong(formData.huongXuLy)}</p>
                </div>
                {/* Đề xuất — trước đây KHÔNG có ô nhập trên form, cán bộ chỉ sửa được qua popup
                    lúc in. Bỏ trống thì bản in tự ghép câu theo hướng xử lý ở trên. */}
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">Đề xuất</label>
                  <textarea
                    value={formData.deXuat}
                    onChange={(e) => update("deXuat", e.target.value)}
                    rows={3}
                    className="w-full px-4 py-2.5 text-base sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="Để trống: bản in tự ghép câu theo hướng xử lý đã chọn"
                    readOnly={chiXem}
                    data-testid="field-deXuat"
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    Chữ nhập ở đây sẽ được in nguyên văn, thay cho câu tự ghép.
                  </p>
                </div>
                {/* Cán bộ ĐỀ XUẤT — người ký mục "Cán bộ đề xuất" trên Phiếu đề xuất.
                    Mặc định người đang đăng nhập, cho phép chọn cán bộ khác (in hộ). */}
                <div>
                  <FKSelect
                    label="Cán bộ đề xuất"
                    value={formData.canBoDeXuatId}
                    onChange={(v) => update("canBoDeXuatId", v)}
                    groups={nhomCanBoDeXuat}
                    loading={dangTaiCanBo}
                    placeholder="-- Chọn cán bộ --"
                    searchPlaceholder="Gõ tên cán bộ hoặc tên tổ"
                    testId="field-canBoDeXuatId"
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    Tên in ở mục "Cán bộ đề xuất" của Phiếu đề xuất. Mặc định là bạn; đổi nếu lập hộ cán bộ khác.
                  </p>
                </div>
              </div>
            </div>
  );

  return (
    // Mọi ô nhập bên trong đọc chế độ chỉ xem từ ngữ cảnh này: ô chữ thành readOnly (vẫn chép được), ô chọn bị khoá.
    <CheDoXemProvider xem={chiXem}>
    <div className="p-6 space-y-6" data-testid="petition-form-page">
      <FormActionBar
        title={laTrangXem ? "Chi tiết Đơn thư" : isEditMode ? "Cập nhật Đơn thư" : "Thêm mới Đơn thư"}
        subtitle={
          laTrangXem
            ? `Xem thông tin đơn thư${formData.stt ? ` · STT ${formatHoSoCode(formData.stt)}` : ""}`
            : isEditMode
              ? `Chỉnh sửa thông tin đơn thư${formData.stt ? ` · STT ${formatHoSoCode(formData.stt)}` : ""}`
              : "Nhập thông tin đơn thư mới"
        }
        onBack={handleCancel}
        onCancel={handleCancel}
        cancelTestId="btn-cancel-top"
        // "Sửa" chỉ hiện khi xem trước VÀ được ghi hồ sơ này: người chỉ có quyền đọc không có nút dẫn vào form sửa
        // rồi mới bị máy chủ chặn lúc Lưu.
        editAction={
          laTrangXem && id
            ? quyenGhi !== false && canEdit(PERMISSION_RESOURCE.PETITIONS)
              ? {
                  label: "Sửa",
                  onClick: () => navigate(`/petitions/${id}/edit`),
                  testId: "btn-sua-don",
                  title: "Mở form sửa đơn thư này",
                }
              : // Điều phối viên được PHÂN CÔNG cả ngoài phạm vi ghi (quyết định 19/09/2026): không có nút "Sửa" cho
                // họ, nhưng phải còn đường vào màn phân công — trước đây màn này tự có sẵn khối phân công.
                quyenGhi === false && canDispatch
                ? {
                    label: "Phân công",
                    onClick: () => navigate(`/petitions/${id}/edit`),
                    testId: "btn-phan-cong-don",
                    title: "Mở màn phân công cán bộ (bạn không có quyền sửa nội dung đơn thư này)",
                  }
                : undefined
            : undefined
        }
        cloneAction={isEditMode && id && canCreate(PERMISSION_RESOURCE.PETITIONS) ? {
          label: "Tạo đơn mới từ đơn này",
          onClick: handleClone,
          testId: "btn-chep-don",
          title: petitionResults.form.copyHint,
        } : undefined}
        printAction={isEditMode && id ? {
          label: "In chứng từ",
          onClick: () => { setExportNavigateOnClose(false); setExportModalForId(id); },
          testId: "btn-print-docs",
        } : undefined}
        saveAction={!chiXem ? <SaveSplitButton
            onSave={onSave}
            onSaveAndExport={onSaveAndExport}
            isSubmitting={isSubmitting}
            label={isEditMode ? "Cập nhật" : "Lưu đơn thư"}
            idPrefix="btn-save-top"
          /> : undefined}
      />

      {errors.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4" data-testid="validation-errors">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <h3 className="font-medium text-red-800 mb-2">Vui lòng kiểm tra các lỗi sau:</h3>
              <ul className="list-disc list-inside space-y-1">
                {errors.map((error, index) => (
                  <li key={index} className="text-sm text-red-700">{error}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {chiXem && quyenGhi === false && (
        <PetitionReadOnlyBanner onReport={reportsInPopup ? () => setResultPopup("report") : undefined} />
      )}
      {laTrangXem && quyenGhi !== false && (
        <div
          role="status"
          data-testid="bang-che-do-xem"
          className="rounded-lg border border-slate-300 bg-slate-100 px-4 py-3 text-sm text-slate-700"
        >
          <span className="font-semibold">Đang xem.</span> Các ô chỉ để đọc và chép; bấm <span className="font-semibold">Sửa</span> để chỉnh sửa đơn thư này.
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} onKeyDown={handleFormKeyDown} className="space-y-6">
        {!chiXem && (
          <div ref={duplicateReviewContainerRef}>
            <RecordDuplicateReview
              ref={duplicateReviewRef}
              kind="petition"
              name={formData.senderName}
              idNumber={formData.senderIdNumber}
              phone={formData.senderPhone}
              excludeId={effectiveId ?? undefined}
            />
          </div>
        )}
        {/* Truy nguyên hệ cũ — STT + STT cũ (đơn thư di trú) */}
        {isEditMode && legacyRaw && Boolean(legacyRaw.stt || legacyRaw.stt_cu) && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2 text-sm text-amber-800">
            <span className="font-semibold">Mã hồ sơ gốc (hệ cũ):</span>{" "}
            {legacyRaw.stt ? `STT ${String(legacyRaw.stt)}` : ""}
            {legacyRaw.stt_cu ? ` · STT cũ ${String(legacyRaw.stt_cu)}` : ""}
            <span className="text-amber-600"> — để tra lại dữ liệu hệ thống cũ</span>
          </div>
        )}
        {isEditMode && id && (
          <OcrRereadPanel
            entity="PETITION"
            recordId={id}
            access={PETITION_OCR_ACCESS}
            form={formData}
            setForm={setFormData}
            toFormPath={(field) => dichLuu(field as CaseFieldPath)}
            captionOf={(field) => PETITION_CAPTION_BY_FIELD.get(field) ?? field}
            visible={!chiXem}
          />
        )}
        <OcrIntakeSection
          ocr={ocr}
          visible={!effectiveEdit && !chiXem}
          captionOf={(field) => PETITION_CAPTION_BY_FIELD.get(field) ?? field}
        />
        {/* Thanh tab theo đúng bộ 10 tab của hệ cũ — đúng tên, đúng thứ tự. */}
        <div className="flex flex-wrap gap-1 border-b border-slate-200" data-testid="thanh-tab-don-thu">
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

        {coTabQuyTrinh && idHoSoDaLuu && <RecordTabBody kind="PETITION" recordId={idHoSoDaLuu} active={tabQuyTrinhDangMo} />}

        {tabQuyTrinhDangMo === null && tabDangMo !== "info" && (
          <LegacyTabBody
            spec={PETITION_LEGACY_SPEC}
            tabId={tabDangMo}
            formData={formData}
            setFormData={setFormData}
            renderOverride={oRieng}
            nhom={NHOM_O_DON_THU}
            oDangLoi={oDangLoi}
            oAn={O_AN_KHOI_DON_THU}
            sauO={ocr.notes}
          />
        )}

        {/* Tab Thông tin luôn ở trong cây — ẩn bằng CSS chứ không tháo, để trạng thái ô nhập
            và ô tải tệp không bị dựng lại mỗi lần đổi tab. */}
        <div className={tabQuyTrinhDangMo === null && tabDangMo === "info" ? "space-y-6" : "hidden"}>
          <LegacyTabBody
            spec={PETITION_LEGACY_SPEC}
            tabId="info"
            formData={formData}
            setFormData={setFormData}
            renderOverride={oRieng}
            nhom={NHOM_O_DON_THU}
            oDangLoi={oDangLoi}
            oAn={O_AN_KHOI_DON_THU}
            // Khoá là tên ô SAU khi dịch sang Đơn thư (doiTab: nhanXet -> nhanThay), không phải tên hệ cũ.
            sauO={{ ...ocr.notes, nhanThay: khoiNoiDungDeXuat }}
            pinnedTop={
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                {/*
                  Ô BẮT BUỘC không được nằm trong khối gập. Ô này máy chủ đòi mà bố cục hệ
                  cũ không có, nên nó phải ở ngoài — gập đi thì cán bộ bấm Lưu, bị chặn bởi
                  một ô không nhìn thấy được và không hiểu vì sao. Đúng lỗi đã bấm trúng trên
                  máy thật ở epic Vụ án (PR #248).
                */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-2">Ngày tiếp nhận <span className="text-red-500">*</span></label>
          <div className="relative">
            <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input type="date" value={formData.receivedDate} onChange={(e) => {
              const v = e.target.value;
              // YC1: "Ngày tiếp nhận nguồn tin" & "Ngày đề xuất" mirror theo Ngày tiếp nhận — cập nhật khi
              // đang trống HOẶC còn khớp giá trị cũ (chưa bị sửa tay); nếu đã sửa tay khác đi thì GIỮ nguyên.
              setFormData((prev) => {
                const mirror = (cur: string) => !cur || cur === prev.receivedDate;
                return {
                  ...prev,
                  receivedDate: v,
                  ngayTiepNhanNguonTin: mirror(prev.ngayTiepNhanNguonTin) ? v : prev.ngayTiepNhanNguonTin,
                  ngayDeXuat: mirror(prev.ngayDeXuat) ? v : prev.ngayDeXuat,
                };
              });
            }} max={today()} className="w-full pl-9 pr-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" readOnly={chiXem} data-testid="field-receivedDate" />
          </div>
        </div>
        {/* Giờ tiếp nhận (HH:MM 24 giờ) cạnh Ngày tiếp nhận — "Hồi … giờ …" của Giấy biên nhận lấy từ ô này. */}
        <div>
          <label htmlFor="field-gioTiepNhan" className="block text-sm font-medium text-slate-700 mb-2">Giờ tiếp nhận</label>
          <GioPhutInput
            id="field-gioTiepNhan"
            value={formData.gioTiepNhan}
            onValueChange={(v) => update("gioTiepNhan", v)}
            loiNgoai={daBamLuu ? loiGioTiepNhan(formData) : null}
          />
        </div>
                </div>
              </div>
            }
          >
        {/* Section 1: Thông tin tiếp nhận */}
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="font-bold text-slate-800">Thông tin tiếp nhận</h2>
          </div>
          <div className="p-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Số tiếp nhận</label>
                <DocNumberPreviewField
                  inputMode={isEditMode ? 'MANUAL' : 'AUTO'}
                  value={formData.stt}
                  onChange={(v) => update('stt', v)}
                  loading={isDraftLoading}
                  placeholder="DT-2026-00001"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Thông tin người gửi */}
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="font-bold text-slate-800">Thông tin người gửi đơn</h2>
          </div>
          <div className="p-6 space-y-4">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={formData.senderIsAnonymous}
                onChange={(e) => {
                  const anon = e.target.checked;
                  setFormData((prev) => ({
                    ...prev,
                    senderIsAnonymous: anon,
                    ...(anon && { senderName: "", senderAddress: "", senderPhone: "", senderIdNumber: "", senderIdIssueDate: "", senderIdIssuePlace: "" }),
                  }));
                }}
                className="w-4 h-4"
                disabled={chiXem}
                data-testid="field-senderIsAnonymous"
              />
              Đơn nặc danh / không rõ người gửi (bỏ qua bắt buộc SĐT, tội danh)
            </label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Họ và tên <span className="text-red-500">*</span></label>
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-slate-700 mb-2">Địa chỉ <span className="text-red-500">*</span></label>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Email</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input type="email" value={formData.senderEmail} onChange={(e) => update("senderEmail", e.target.value)} className="w-full pl-9 pr-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="Nhập email" readOnly={chiXem} data-testid="field-senderEmail" />
                </div>
              </div>
              {/* Giấy tờ tùy thân (CCCD) — field-parity */}
            </div>
          </div>
        </div>

        {/* Section: Tiếp nhận & luân chuyển nguồn tin — field-parity hệ thống cũ */}
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="font-bold text-slate-800">Tiếp nhận &amp; luân chuyển nguồn tin</h2>
          </div>
          <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Loại tội phạm</label>
              <select value={formData.loaiToiPham} onChange={(e) => update("loaiToiPham", e.target.value)} className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white" disabled={chiXem} data-testid="field-loaiToiPham">
                <option value="">-- Chọn loại tội phạm --</option>
                <option value="TTXH">TTXH</option>
                <option value="Kinh tế-Ma túy">Kinh tế-Ma túy</option>
                <option value="Khác">Khác</option>
              </select>
            </div>
          </div>
        </div>

        {/* Section 3: Thông tin nghi vấn đối tượng */}
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="font-bold text-slate-800">Thông tin nghi vấn đối tượng</h2>
          </div>
          <div className="p-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Tên đối tượng nghi vấn</label>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Địa chỉ đối tượng</label>
                <div className="relative">
                  <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input type="text" value={formData.suspectedAddress} onChange={(e) => update("suspectedAddress", e.target.value)} className="w-full pl-9 pr-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="Nhập địa chỉ đối tượng (nếu có)" readOnly={chiXem} data-testid="field-suspectedAddress" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Section 4: Nội dung đơn thư */}
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="font-bold text-slate-800">Nội dung đơn thư</h2>
          </div>
          <div className="p-6 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <FKSelect
                  label="Mức độ ưu tiên"
                  masterClassType="03"
                  value={formData.priority}
                  onChange={(v) => update("priority", v)}
                  placeholder="Chọn mức độ"
                  testId="field-priority"
                />
              </div>
            </div>
            {/* Ô "Đơn vị giải quyết" đã nằm ở ĐÚNG VỊ TRÍ HỆ CŨ trong tab Thông tin từ
                27/08/2026, nên bản viết tay ở đây gỡ đi. Hai ô cùng ghi một cột thì cán bộ
                phải đoán nên gõ ở ô nào, và ca kiểm bám `field-donViGiaiQuyet` gặp hai phần
                tử là hỏng. */}
            {/* YC2: ẩn ô "Tóm tắt nội dung" — khi lưu tự lấy tóm tắt từ Nội dung. */}
          </div>
        </div>

        {/* Section 4b: Tài liệu thực tế.
            - Edit (đã có id): EntityDocumentsTab (list + upload trực tiếp như cũ).
            - Create (chưa có id): PetitionCreateDocumentsStage — cho ĐÍNH file ngay, tự upload sau khi Lưu.
              Giữ stage suốt phiên create (kể cả sau createdId) để retry upload-fail không mất file. */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
          {isEditMode ? (
            <EntityDocumentsTab entityKind="petition" entityId={id} chiXem={chiXem} />
          ) : (
            <PetitionCreateDocumentsStage ref={stageRef} />
          )}
        </div>

        {/* Section 5: Phân công xử lý */}
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="font-bold text-slate-800">Phân công xử lý</h2>
          </div>
          <div className="p-6 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Hạn xử lý</label>
                <div className="relative">
                  <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input type="date" value={formData.deadline} onChange={(e) => update("deadline", e.target.value)} className="w-full pl-9 pr-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" readOnly={chiXem} data-testid="field-deadline" />
                </div>
              </div>
              <div>
                <FKSelect
                  label="Người được giao xử lý"
                  value={formData.assignedToId}
                  onChange={(v) => update("assignedToId", v)}
                  groups={nhomNguoiDuocGiao}
                  loading={dangTaiCanBo}
                  placeholder="Chưa phân công"
                  searchPlaceholder="Gõ tên cán bộ hoặc tên tổ"
                  testId="field-assignedToId"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Ghi chú thêm</label>
              <textarea value={formData.notes} onChange={(e) => update("notes", e.target.value)} rows={3} className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="Các ghi chú bổ sung khác" readOnly={chiXem} data-testid="field-notes" />
            </div>
          </div>
        </div>

          </LegacyTabBody>
        </div>

        {/* Nhóm I: Phân công cán bộ — edit mode only */}
        {isEditMode && id && (!chiXem || canDispatch || laTrangXem) && (
          // Provider LỒNG: khối này chỉ chuyển sang đọc khi người dùng CHỌN xem trước (`laTrangXem`), không phải khi
          // chỉ thiếu quyền ghi hồ sơ — điều phối viên vẫn phân công được ngoài phạm vi ghi (quyết định 19/09/2026).
          <CheDoXemProvider xem={laTrangXem}>
            <PetitionAssignmentSection petitionId={id} userOptions={dsCanBo} dangTaiCanBo={dangTaiCanBo} />
          </CheDoXemProvider>
        )}

        {/* Cột typed field-parity (di trú) — ô nhập chính thức, ghi thẳng cột */}
        {isEditMode && (
          <LegacyParityFields
            entity="petition"
            values={parityState}
            onChange={(col, v) => setParityState((prev) => ({ ...prev, [col]: v }))}
            readOnly={chiXem}
          />
        )}
        {/* Dữ liệu gốc hệ cũ — đầy đủ, tham khảo (pháp lý: không sót field) */}
        {isEditMode && (
          <DynamicLegacyFields
            entity="petition"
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
          cancelTestId="btn-cancel"
          cloneAction={isEditMode && id && canCreate(PERMISSION_RESOURCE.PETITIONS) ? {
            label: "Tạo đơn mới từ đơn này",
            onClick: handleClone,
            testId: "btn-chep-don-bottom",
            title: petitionResults.form.copyHint,
          } : undefined}
          printAction={isEditMode && id ? {
            label: "In chứng từ",
            onClick: () => { setExportNavigateOnClose(false); setExportModalForId(id); },
            testId: "btn-print-docs-bottom",
          } : undefined}
          saveAction={!chiXem ? <SaveSplitButton
            onSave={onSave}
            onSaveAndExport={onSaveAndExport}
            isSubmitting={isSubmitting}
            label={isEditMode ? "Cập nhật" : "Lưu đơn thư"}
            idPrefix="btn-save"
          /> : undefined}
        />
        <div className="flex items-center justify-end gap-3 flex-wrap">
          {(linkedCaseId || linkedIncidentId) && (
            // Đơn đã chuyển (kể cả đơn gắn kèm hồ sơ hệ cũ lệch loại, 18/09/2026): mở thẳng hồ sơ đích.
            <Link
              to={linkedCaseId ? `/cases/${linkedCaseId}` : `/vu-viec/${linkedIncidentId}`}
              data-testid="link-ho-so-da-chuyen"
              className="flex items-center gap-2 px-4 sm:px-6 py-2.5 min-h-[44px] border border-primary text-primary rounded-lg hover:bg-primary/5 transition-colors font-medium"
            >
              {linkedCaseId ? "Mở vụ án đã chuyển" : "Mở vụ việc đã chuyển"}
            </Link>
          )}
          {canConvert && !chiXem && (
            <button
              type="button"
              data-testid="btn-convert-petition"
              onClick={() => setShowConvertModal(true)}
              className="flex items-center gap-2 px-4 sm:px-6 py-2.5 min-h-[44px] bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors font-medium"
            >
              Chuyển đổi
            </button>
          )}
        </div>
      </form>

      {resultPopup && id && (
        <CheDoXemProvider xem={false}>
          <KetQuaXuLyModal
            petitionId={id}
            stt={formData.stt}
            senderName={formData.senderName}
            canReport={resultPopup === "report"}
            readOnlyNote={chiXem ? undefined : petitionResults.form.editInForm}
            onClose={() => setResultPopup(null)}
            onSaved={applyResult}
          />
        </CheDoXemProvider>
      )}

      {/* Nhóm II: ConvertPetitionModal */}
      {showConvertModal && id && (
        <ConvertPetitionModal
          petitionUpdatedAt={recordUpdatedAt}
          onClose={() => setShowConvertModal(false)}
          onSubmitIncident={async (payload: ConvertToIncidentPayload) => {
            const res = await api.post(`/petitions/${id}/convert-incident`, payload);
            setShowConvertModal(false);
            const incidentId = res?.data?.data?.incident?.id;
            navigate(incidentId ? `/incidents/${incidentId}/edit` : `/incidents`);
          }}
          onSubmitCase={async (payload: ConvertToCasePayload) => {
            const res = await api.post(`/petitions/${id}/convert-case`, payload);
            setShowConvertModal(false);
            const caseId = res?.data?.data?.case?.id;
            navigate(caseId ? `/cases/${caseId}/edit` : `/cases`);
          }}
        />
      )}

      {/* Popup "Xuất chứng từ" sau "Lưu và xuất file" — đóng popup → về danh sách. */}
      {exportModalForId && (
        <DynamicExportDocumentsModal
          chiXem={chiXem}
          entity="petitions"
          entityId={exportModalForId}
          onClose={() => {
            setExportModalForId(null);
            if (exportNavigateOnClose) navigate(petitionsListPath());
          }}
          onEntityPatched={(updatedAt, fields) => {
            // Popup vừa PUT bổ sung trường thiếu → đồng bộ form: refresh mốc optimistic-lock +
            // các field vừa lưu. Cập nhật LUÔN savedSnapshotRef để form KHÔNG bị coi là dirty
            // (các field đã lưu vào DB) → không chặn nút export cũ (ExportDocumentDropdown) (codex#2).
            if (updatedAt) setRecordUpdatedAt(updatedAt);
            setFormData((prev) => {
              const next = { ...prev, ...(fields as Partial<typeof prev>) };
              savedSnapshotRef.current = JSON.stringify(next);
              return next;
            });
          }}
        />
      )}
    </div>
    </CheDoXemProvider>
  );
}

export default PetitionFormPage;
