/**
 * CaseListPageShell — canonical reference implementation cho <ListPageShell>.
 *
 * PR1/T16: minimal-but-real demo consumer chứng minh API thực dùng được.
 * KHÔNG thay thế production CaseListPage trực tiếp — swap qua feature flag
 * trong PR2 sau khi soak.
 *
 * Demonstrates:
 * - useListPageUrlState cho status + page + search sync
 * - GET /api/v1/cases/stats fetch + merge với CASE_STATUS_CHIPS
 * - Toolbar search debounce qua URL state
 * - Table state machine (loading/error/empty/empty-filtered/ready)
 * - Pagination 20 rows/page
 */
import { hienThiEdtf } from '@/shared/ngay-thieu/edtf';
import { BE_RONG_COT_THAO_TAC } from '@/components/shared/ListPageShell/cotThaoTac';
import { NutXuatTheoBoLoc } from '@/features/_shared/list-filters/NutXuatTheoBoLoc';
import { fullExportMessages } from '@/features/_shared/list-filters/fullExportMessages';
import { BatchExportDocumentsModal } from '@/features/document-templates/components/BatchExportDocumentsModal';
import { useWordBatchExport } from '@/features/document-templates/useWordBatchExport';
import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CaseGovernanceFilters } from '@/features/cases/governance/CaseGovernanceFilters';
import { governanceFilterParams, governanceFilterKeys } from '@/features/cases/governance/governance-filters';
import { useCaseCapabilities } from '@/features/cases/useCaseCapabilities';
import { caseSummaryColumns } from '@/features/cases/governance/case-summary-columns';
import { useListShortcuts } from '@/hooks/useListShortcuts';
import { ShortcutHint } from '@/components/ShortcutCheatSheet';
import {
  Folder,
  Plus,
  Clock,
  CheckCircle,
  XCircle,
  PauseCircle,
} from 'lucide-react';
import axios from 'axios';
import { api } from '@/lib/api';
import {
  ListPageShell,
  useListPageUrlState,
  useListSort,
  DateCell,
  SummaryCell,
  ChonMatDo,
  useMatDoDong,
  formatHoSoCode,
  phanSttCu,
  type ColumnDef,
  type TableState,
  ColumnPicker,
  useBoCucCot,
  OTimKiemThe,
  DanhSachThe,
  useTheTimKiem,
  truongGoiY,
} from '@/components/shared/ListPageShell';
import { useOfficerOptions } from '@/hooks/useOfficerOptions';
import { DateRangePresets } from '@/features/_shared/list-filters/DateRangePresets';
import {
  CASE_STATUS_CHIPS,
  CASE_STATUS_LABEL,
  CASE_STATUS_BADGE,
} from '@/shared/enums/status-labels';
import { CaseStatus } from '@/shared/enums/generated';
import { BTN_PRIMARY, A11Y_FOCUS_RING } from '@/constants/styles';
import {
  StatsCardsStrip,
  type StatCard,
} from '@/components/shared/StatsCardsStrip';
import { getCaseStatusIcon } from '@/shared/enums/status-icons';
import { useBulkSelection } from '@/features/_shared/bulk/useBulkSelection';
import { BulkActionBar } from '@/features/_shared/bulk/BulkActionBar';
import { buildCasesAdapter } from '@/features/_shared/bulk/adapters/cases';
import type {
  BulkAction,
  BulkResult,
  BulkAdapter,
} from '@/features/_shared/bulk/types';
import { AlertCircle, X } from 'lucide-react';
// v0.63 PR1b — registry-driven row actions + advanced filters
import { RowActions } from '@/features/_shared/row-actions/RowActions';
import { Filters } from '@/features/_shared/list-filters/Filters';
import { useListFilters } from '@/features/_shared/list-filters/useListFilters';
import {
  ALERT_SORT_KEY,
  effectiveFilters,
  effectiveSort,
  exportableColumnKeys,
  useListAlerts,
  withAlertColumn,
  type ListAnswerWithAlert,
  type RowWithAlert,
} from '@/features/processing-flow/alerts/listAlert';
import { useAssignModal } from '@/features/_shared/modals/AssignModalContext';
import { usePrintDocumentsModal } from '@/features/_shared/modals/PrintDocumentsModalContext';
import { useDeleteResourceModal } from '@/features/_shared/modals/DeleteResourceModalContext';
import { nhanKyApDung } from '@/constants/thongKeSettings';
import { usePermission } from '@/hooks/usePermission';
import { useBamDong } from '@/hooks/useBamDong';
import type { ActionContext } from '@/features/_shared/row-actions/registry';
import { casesRowActions } from '@/features/cases/row-actions';
import {
  casesListFilters,
  type CaseFilterValue,
} from '@/features/cases/list-filters';
import { hoTen } from '@/lib/hoTen';
import { TIM_KIEM_VU_AN } from '@/shared/tim-kiem/generated';
import { KHOA_TAT_CA } from '@/shared/tim-kiem/the';
import { useFeatureBatMacDinh } from '@/lib/features/useFeature';

// AUTO-FIX #5 (security): validate URL status param against CaseStatus enum.
// Trust boundary — attacker URL `?cases_status=__proto__` cannot land in lookups.
const CASE_STATUS_VALUES = new Set<string>(Object.values(CaseStatus));
function isValidCaseStatus(value: string | null): value is CaseStatus {
  return value != null && CASE_STATUS_VALUES.has(value);
}

/**
 * Tham số trước thời thẻ → khoá thẻ. Đường dẫn cũ (dấu trang, tin nhắn) mở ra vẫn đúng bộ lọc:
 * ô tìm kiếm `q` thành thẻ "tất cả các cột", các ô lọc chữ cũ thành thẻ theo cột.
 */
const THAM_SO_CU_VU_AN = {
  q: KHOA_TAT_CA,
  unit: 'donViGiaiQuyet',
  investigator: 'dieuTraVien',
  charges: 'toiDanh',
  stt: 'stt',
  stt_cu: 'sttCu',
} as const;

/** Cột "Trạng thái" tìm theo MÃ; nhãn lấy từ đúng bảng nhãn mà cột trên bảng dùng. */
const GIA_TRI_CHON_VU_AN = {
  trangThai: Object.values(CaseStatus).map((v) => ({
    value: v,
    label: CASE_STATUS_LABEL[v],
  })),
};

// AUTO-FIX #4 (i18n): axios English messages mapped to Vietnamese.
function getVietnameseErrorMessage(e: unknown): string {
  if (axios.isAxiosError(e)) {
    const status = e.response?.status;
    if (status === 401)
      return 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại';
    if (status === 403) return 'Bạn không có quyền xem dữ liệu này';
    if (status && status >= 500) return 'Lỗi máy chủ, vui lòng thử lại sau';
    const serverMsg = (e.response?.data as { message?: string } | undefined)
      ?.message;
    if (serverMsg) return serverMsg;
    if (e.code === 'ECONNABORTED') return 'Quá thời gian chờ, vui lòng thử lại';
    return 'Không tải được danh sách vụ án';
  }
  return 'Lỗi không xác định';
}

interface CaseRow extends RowWithAlert {
  id: string;
  caseCode: string | null;
  name: string;
  /** Người cung cấp tin (`ten_ca_nhan_co_quan_to_chuc_cung_cap` hệ cũ) — KHÁC `name` là tên
   *  vụ án. Cột "Tên cá nhân…" trên danh sách đọc trường này. */
  tenCungCap?: string | null;
  status: CaseStatus;
  /** Đơn vị GIẢI QUYẾT (`don_vi_giai_quyet` hệ cũ) — khác `unit` = đơn vị tiếp nhận. */
  donViGiaiQuyet: string | null;
  investigator: {
    firstName?: string;
    lastName?: string;
    username: string;
  } | null;
  ngayDeXuat?: string | null;
  createdAt: string;
  updatedAt: string;
  // Các cột hệ cũ hiển thị trên danh sách (25/08/2026). `moTaChiTiet` phủ 98% vụ án di trú.
  moTaChiTiet?: string | null;
  sttCu?: string | null;
  nguonDon?: string | null;
  ketQuaXuLyKhac?: string | null;
  /** Tội danh (chữ) — cột ẩn sẵn; mang thẻ `toiDanh` thay cho ô lọc "Tội danh" đã gỡ. */
  crime?: string | null;
  /** Bị can đã khởi tố — server cắt sẵn ở LIST_SUSPECT_NAMES_LIMIT tên. */
  subjects?: { id: string; fullName: string }[] | null;
  /** Server đếm, cùng điều kiện với danh sách tên. Dùng để tính phần dư "+N". */
  _count?: { subjects?: number } | null;
  createdBy?: {
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    username?: string;
  } | null;
  /*
    Cột ngày mở cho tìm kiếm 21/09/2026 — cột hiển thị ẩn sẵn, nhưng kiểu dòng phải khai để
    phần dựng đọc được, và máy chủ phải TRẢ VỀ (xem `select` của service).
  */
  receiveDate?: string | null;
  ngayPhieuChuyen?: string | null;
  ngayKhoiTo?: string | null;
  ngayVietDon?: string | null;
  ngayVietDonEdtf?: string | null;
  ngayVietDonChu?: string | null;
  ngayCapCccd?: string | null;
}

interface KyDaGiaiFE {
  ky: string;
  truong: string;
  tuNgay: string | null;
  denNgay: string | null;
}

interface CasesStatsResponse {
  total: number;
  byStatus: Record<CaseStatus, number>;
  /** Số theo NHÓM trạng thái, do server đếm (CASE_STATUS_GROUPS). */
  byGroup: Record<string, number>;
  /** Kỳ MÁY CHỦ thật sự đã áp — nhãn hiện trên thanh thẻ lấy từ đây, không tự đoán. */
  ky?: KyDaGiaiFE;
}

const PAGE_SIZE = 20;

/**
 * Chuỗi hiển thị cột "Đối tượng bị can".
 *
 * Server chỉ trả tối đa 5 tên (`LIST_SUSPECT_NAMES_LIMIT`) để bảng bố cục cố định không bị
 * một hồ sơ nhiều bị can kéo cao bất thường, kèm `_count.subjects` đếm ĐÚNG cùng điều kiện.
 *
 * KHÔNG dùng cột `subjectsCount`: cột ấy do cán bộ tự nhập và đếm mọi loại đối tượng (cả bị
 * hại, nhân chứng), nên lấy nó trừ số tên sẽ ra "+N" sai theo cả hai chiều.
 */
function formatDoiTuongBiCan(r: Pick<CaseRow, 'subjects' | '_count'>): string {
  const ten = (r.subjects ?? []).map((s) => s.fullName).filter(Boolean);
  if (ten.length === 0) return '—';
  const tong = r._count?.subjects ?? ten.length;
  const du = Math.max(0, tong - ten.length);
  return du > 0 ? `${ten.join(', ')} +${du}` : ten.join(', ');
}

/**
 * Giá trị "đang lọc bằng thứ khác" cho `activeValue` của thanh thẻ.
 *
 * Khi user lọc bằng CHIP trạng thái (không phải thẻ), nhóm là null → thẻ "Tổng"
 * (filterValue null) sẽ tự sáng và bị khoá, dù danh sách ĐANG bị lọc. Vừa nói dối vừa
 * khiến user không bấm "Tổng" để xoá lọc được. Sentinel này không khớp thẻ nào nên không
 * thẻ nào sáng, và "Tổng" bấm được để xoá sạch.
 */
const OTHER_FILTER_ACTIVE = '__other__';

/**
 * Số trên thẻ lấy thẳng từ `stats.byGroup` do server đếm — không cộng tay ở client nữa.
 * `filterValue` = khoá nhóm ở backend (`CASE_STATUS_GROUPS`). Thẻ "Tổng" mang `null`.
 */
function buildCasesCards(stats: CasesStatsResponse | null): StatCard[] {
  const g = stats?.byGroup;
  const at = (key: string) => (g ? (g[key] ?? 0) : null);
  return [
    {
      label: 'Tổng vụ án',
      value: stats?.total ?? null,
      filterValue: null,
      icon: Folder,
      iconBgClass: 'bg-[#003973]/10',
      iconColorClass: 'text-[#003973]',
      valueColorClass: 'text-[#003973]',
    },
    {
      // Six statuses, from intake to trial: "Đang điều tra" is the name of ONE of them, whose chip has its own number.
      label: 'Đang giải quyết',
      value: at('dang-dieu-tra'),
      filterValue: 'dang-dieu-tra',
      icon: Clock,
      iconBgClass: 'bg-amber-100',
      iconColorClass: 'text-amber-600',
      valueColorClass: 'text-amber-600',
    },
    {
      label: 'Đã kết luận',
      value: at('da-ket-luan'),
      filterValue: 'da-ket-luan',
      icon: CheckCircle,
      iconBgClass: 'bg-green-100',
      iconColorClass: 'text-green-600',
      valueColorClass: 'text-green-600',
    },
    {
      label: 'Đình chỉ',
      value: at('dinh-chi'),
      filterValue: 'dinh-chi',
      icon: XCircle,
      iconBgClass: 'bg-red-100',
      iconColorClass: 'text-red-600',
      valueColorClass: 'text-red-600',
    },
    {
      label: 'Tạm đình chỉ',
      value: at('tam-dinh-chi'),
      filterValue: 'tam-dinh-chi',
      icon: PauseCircle,
      iconBgClass: 'bg-slate-100',
      iconColorClass: 'text-slate-600',
      valueColorClass: 'text-slate-600',
    },
  ];
}

export function CaseListPageShell() {
  const navigate = useNavigate();
  const url = useListPageUrlState('cases');
  // The alert column of the processing flow. While the list answers no alerts, alert state left in the address (a
  // band, an order by alert) is not honoured: `sort` and `appliedFilters` below are the EFFECTIVE ones.
  const alerts = useListAlerts();
  const sortInAddress = useListSort('cases');
  const sort = effectiveSort(sortInAddress, alerts.on);

  // AUTO-FIX #5: validate URL status param immediately at trust boundary.
  const rawStatus = url.getParam('status');
  const statusFilter = isValidCaseStatus(rawStatus) ? rawStatus : null;
  // Nhóm trạng thái do bấm thẻ thống kê (backend validate bằng @IsIn).
  const groupFilter = url.getParam('statusGroup');
  // /codex review fix: clamp page >= 1. URL như ?cases_page=0 hoặc =-1
  // gây offset âm → backend 400 → stuck error state forever.
  const page = Math.max(1, url.getNumberParam('page', 1));
  const searchQuery = url.getParam('q') ?? '';
  // Ô tìm kiếm dạng thẻ. Cờ `TIM_KIEM_THE` là công tắc khẩn: quản trị tắt thì trang trở lại ô
  // chữ `q` → `search` như trước, không cần deploy. Máy chủ nhận cả hai.
  const theBat = useFeatureBatMacDinh('TIM_KIEM_THE');
  const timKiem = useTheTimKiem({
    prefix: 'cases',
    khai: TIM_KIEM_VU_AN,
    thamSoCu: THAM_SO_CU_VU_AN,
    bat: theBat,
  });

  // AUTO-FIX #1: debounce search query 300ms để tránh keystroke=2-API-calls.
  // Local input state syncs to URL on debounce timer. Cancelled via cleanup.
  const [debouncedSearch, setDebouncedSearch] = useState(searchQuery);
  useEffect(() => {
    const handle = setTimeout(() => setDebouncedSearch(searchQuery), 300);
    return () => clearTimeout(handle);
  }, [searchQuery]);

  const [rows, setRows] = useState<CaseRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [stats, setStats] = useState<CasesStatsResponse | null>(null);
  const [tableState, setTableState] = useState<TableState>('loading');
  const [error, setError] = useState<string | undefined>();
  const [refetchCounter, setRefetchCounter] = useState(0);
  useListShortcuts({
    onNew: () => navigate('/cases/new'),
    onRefresh: () => setRefetchCounter((n) => n + 1),
  });

  // v0.63 PR1b — Action context (perms + modal openers).
  const { canDispatch, canEdit, canDelete, hasPermission } = usePermission();
  const bamDong = useBamDong<{ id: string }>('VU_AN', {
    hrefXem: (r) => `/cases/${r.id}`,
    hrefSua: (r) => `/cases/${r.id}/edit`,
    coQuyenSua: () => canEdit('cases'),
  });
  const governanceAccess = useCaseCapabilities();
  const representationOnly = governanceAccess.capabilities.caseAccessMode === 'REPRESENTATION_ONLY';
  const canGeneralExport = governanceAccess.capabilities.canExport !== false && !representationOnly;
  const activeRowActions = useMemo(() => ({ ...casesRowActions, all: () => casesRowActions.all().filter(action => representationOnly ? action.key === 'view' : canGeneralExport || action.key !== 'print') }), [representationOnly, canGeneralExport]);
  const assignModal = useAssignModal();
  const printModal = usePrintDocumentsModal();
  const deleteModal = useDeleteResourceModal();
  const actionCtx: ActionContext = useMemo(
    () => ({
      navigate,
      perms: {
        canDispatch: governanceAccess.capabilities.enabled === true ? governanceAccess.capabilities.canDispatch === true : canDispatch,
        caseGovernanceEnabled: governanceAccess.capabilities.enabled === true,
        canEdit: canEdit('cases'),
        canDelete: canDelete('cases'),
      },
      assignModal: { open: args => governanceAccess.capabilities.enabled === true ? navigate(`/cases/${args.recordId}/governance?tab=handoff`) : assignModal.open(args) },
      printModal,
      deleteModal: {
        open: (args) =>
          deleteModal.open({
            ...args,
            onSuccess: () => {
              args.onSuccess?.();
              setRefetchCounter((n) => n + 1);
            },
          }),
      },
    }),
    [navigate, canDispatch, canEdit, canDelete, assignModal, printModal, deleteModal, governanceAccess.capabilities.enabled, governanceAccess.capabilities.canDispatch],
  );

  // v0.63 PR1b — Advanced filter state + URL sync.
  const listFilters = useListFilters<CaseFilterValue>({
    prefix: 'cases',
    registry: casesListFilters,
  });
  const appliedFilters = useMemo(() => effectiveFilters(listFilters.applied, alerts.on), [listFilters.applied, alerts.on]);
  const alertInAddress = Boolean(listFilters.applied.alertBand) || sortInAddress.sortBy === ALERT_SORT_KEY;
  const [governanceParams] = useSearchParams();
  const governanceQueryKey = JSON.stringify(governanceFilterParams(governanceParams));

  /**
   * Param dùng CHUNG cho cả request danh sách lẫn request thống kê — một nguồn duy nhất
   * thì số trên thẻ không lệch khỏi danh sách được.
   *
   * Tên param phải KHỚP `QueryCasesDto`: `investigatorName` (không phải `investigator`).
   * Backend bật `forbidNonWhitelisted` nên gửi sai tên là 400 — lỗi đang tồn tại.
   */

  const baseQueryParams = useMemo(
    () => ({
      // The alert band of the processing flow: in this object so the list, the cards and the export all get it.
      ...(appliedFilters.alertBand && { alertBand: appliedFilters.alertBand }),
      ...JSON.parse(governanceQueryKey),
      // Thẻ đi xuống CẢ danh sách lẫn thống kê qua object này — số trên thẻ thống kê khớp dòng.
      // Các ô lọc chữ cũ (đơn vị, điều tra viên, tội danh, STT, STT cũ) nay là thẻ, không gửi riêng.
      ...(theBat
        ? timKiem.tkGui.length > 0 && { tk: timKiem.tkGui }
        : debouncedSearch && { search: debouncedSearch }),
      ...(appliedFilters.fromDate && { fromDate: appliedFilters.fromDate }),
      ...(appliedFilters.toDate && { toDate: appliedFilters.toDate }),
      // Thiếu dòng này thì ô lọc chỉ ghi vào địa chỉ trang mà KHÔNG đi xuống API — người dùng
      // thấy ô lọc đổi còn danh sách đứng yên.
      ...(appliedFilters.createdById && {
        createdById: appliedFilters.createdById,
      }),
      // `fromDate`/`toDate` đã khai ở trên — hai ô ngày là MỘT, dùng chung khoá. Khai lại
      // lần nữa ở đây là tàn dư của lúc màn hình còn hai mặt lọc.
      // Cán bộ đổi TẠM kỳ tính theo ngày nào; rỗng thì máy chủ dùng cấu hình hệ thống.
      ...(appliedFilters.thongKeTruongNgay && {
        thongKeTruongNgay: appliedFilters.thongKeTruongNgay,
      }),
    }),
    [theBat, timKiem.tkGui, debouncedSearch, appliedFilters, governanceQueryKey],
  );

  /**
   * Khoá deps theo GIÁ TRỊ chứ không theo tham chiếu: `appliedFilters` đổi identity mỗi
   * lần URL đổi (react-router trả object mới), nên đưa thẳng `baseQueryParams` vào deps
   * sẽ khiến stats refetch mỗi lần bấm thẻ/đổi trang → nháy khung xương.
   */
  const baseQueryKey = JSON.stringify(baseQueryParams);

  // `alertListKey` is what makes it the same list across pages: every page of a list filtered or ordered by alert is
  // judged at ONE instant, and so are the cards and the exports of a list filtered by band (`alertClock`).
  const byAlert = Boolean(appliedFilters.alertBand) || sort.sortBy === ALERT_SORT_KEY;
  const alertListKey = JSON.stringify([baseQueryKey, statusFilter, groupFilter, sort.sortBy, sort.sortOrder]);
  const alertClock = appliedFilters.alertBand ? alerts.clockOf(alertListKey) : null;
  const waitsForAlertClock = Boolean(appliedFilters.alertBand) && alertClock === null;

  const handleCardSelect = useCallback(
    (value: string | null) => {
      url.setParams(
        { statusGroup: value, status: null, page: '1' },
        { history: 'push' },
      );
    },
    [url],
  );

  // AUTO-FIX #1 (cont.): AbortController cancels in-flight requests on
  // dependency change → no stale state from late responses.
  const abortRef = useRef<AbortController | null>(null);

  // AUTO-FIX #2: split list vs stats fetch. List depends on status+page+search,
  // stats depends ONLY on search (status purposely stripped per backend
  // contract, page-independent by design). Stats no longer re-fires on page
  // navigation hoặc chip click.

  // Fetch LIST (status + page + search)
  useEffect(() => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setTableState('loading');
    setError(undefined);

    const params = {
      ...baseQueryParams,
      ...(statusFilter && { status: statusFilter }),
      ...(groupFilter && { statusGroup: groupFilter }),
      ...sort.params,
      ...alerts.requestParams(alertListKey, page, byAlert),
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    };

    api
      .get<{ data: CaseRow[]; total: number } & ListAnswerWithAlert>('/cases', {
        params,
        signal: ctrl.signal,
      })
      .then((listRes) => {
        if (ctrl.signal.aborted) return;
        // Asked under the wrong guess of the switch while the address holds alert state: not drawn, asked again.
        if (!alerts.onAnswer(alertListKey, page, listRes.data, alertInAddress)) return;
        setRows(listRes.data.data);
        setTotalCount(listRes.data.total);
        if (listRes.data.total === 0) {
          setTableState(
            // Có lọc ở mặt lọc (ngày, cán bộ nhập…) cũng là "lọc không ra" — không mời tạo hồ sơ đầu tiên.
            debouncedSearch ||
              statusFilter ||
              groupFilter ||
              timKiem.the.length > 0 ||
              Object.values(appliedFilters).some((v) => v)
              ? 'empty-filtered'
              : 'empty',
          );
        } else {
          setTableState('ready');
        }
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted || axios.isCancel(e)) return;
        // AUTO-FIX #4: i18n error message.
        setError(getVietnameseErrorMessage(e));
        setTableState('error');
      });

    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    statusFilter,
    groupFilter,
    page,
    baseQueryKey,
    refetchCounter,
    sort.sortBy,
    sort.sortOrder,
  ]);

  // Stats dùng CHUNG baseQueryParams với danh sách (backend strip status/statusGroup).
  // Trước đây chỉ truyền `search` nên bật bộ lọc nâng cao là số trên thẻ lệch khỏi danh
  // sách. KHÔNG phụ thuộc groupFilter → bấm thẻ không refetch stats (tránh nháy skeleton).
  useEffect(() => {
    // Filtered by alert band: the cards are counted at the instant the list was. Wait for the list to answer,
    // then follow its clock (this effect runs again when the clock is known or changes).
    if (waitsForAlertClock) return;
    const ctrl = new AbortController();
    const statsParams = { ...baseQueryParams, ...(alertClock && { alertAsOf: alertClock }) };
    api
      .get<CasesStatsResponse>('/cases/stats', {
        params: statsParams,
        signal: ctrl.signal,
      })
      .then((statsRes) => {
        if (ctrl.signal.aborted) return;
        setStats(statsRes.data);
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted || axios.isCancel(e)) return;
        // Stats failure is non-blocking — chips just show no counts.
      });

    return () => ctrl.abort();
    // `baseQueryKey` (chuỗi JSON) chứ không phải `baseQueryParams`: object đổi identity
    // mỗi lần URL đổi nên dùng thẳng sẽ refetch stats mỗi lần bấm thẻ.
    // `refetchCounter` cần có: xoá/đổi trạng thái hàng loạt mà chỉ refetch danh sách thì
    // thẻ giữ số cũ → lệch với danh sách.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseQueryKey, refetchCounter, alertClock, waitsForAlertClock]);

  const chipOptions = useMemo(
    () =>
      CASE_STATUS_CHIPS.map((c) => ({
        value: c.value,
        shortLabel: c.shortLabel,
        label: c.label,
        count: stats?.byStatus[c.value],
      })),
    [stats],
  );

  // /investigate v0.61 fix Bug 2 — bulk integration.
  const selection = useBulkSelection<CaseRow>({
    rowKey: 'id',
    pageRows: rows,
    totalCountMatchingFilter: totalCount,
  });
  const wordBatch = useWordBatchExport({ entity: 'cases', caseType: 'REGULAR' });
  const adapter = useMemo(
    () => {
      const result = buildCasesAdapter({
        enableDelete: true,
        onExportWord: wordBatch.setIds,
        caseType: 'REGULAR',
      });
      return { ...result, actions: result.actions.filter(action => representationOnly ? false : canGeneralExport || !['export', 'export-word'].includes(action.key)) };
    },
    [wordBatch.setIds, representationOnly, canGeneralExport],
  );
  // Clear stale selection on URL change (Codex PR4 P2 pattern).
  const selectionClearRef = useRef(selection.clear);
  selectionClearRef.current = selection.clear;
  useEffect(() => {
    // Đổi bộ lọc (gồm thẻ) → bỏ chọn, tránh thao tác hàng loạt lên các dòng không còn hiển thị.
    selectionClearRef.current();
  }, [statusFilter, groupFilter, page, baseQueryKey]);

  const [transientBanner, setTransientBanner] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const handleBulkSuccess = useCallback(
    (result: BulkResult | void, action: BulkAction<CaseRow>) => {
      if (action.key === 'export') {
        setTransientBanner({ kind: 'success', text: 'Đã xuất Excel' });
        return;
      }
      if (action.key === 'export-word') return;
      if (result && typeof result === 'object') {
        const { succeeded, skipped, failed } = result;
        const parts: string[] = [];
        if (succeeded?.length) parts.push(`Đã xử lý ${succeeded.length} vụ án`);
        if (skipped?.length) parts.push(`Bỏ qua ${skipped.length}`);
        if (failed?.length) parts.push(`Lỗi ${failed.length}`);
        setTransientBanner({
          kind: failed?.length ? 'error' : 'success',
          text: parts.join(' · ') || 'Hoàn tất',
        });
        setRefetchCounter((c) => c + 1);
      }
    },
    [],
  );
  const handleBulkError = useCallback(
    (err: unknown, action: BulkAction<CaseRow>) => {
      setTransientBanner({
        kind: 'error',
        text: `Thao tác "${action.label}" thất bại: ${getVietnameseErrorMessage(err)}`,
      });
    },
    [],
  );
  useEffect(() => {
    if (!transientBanner) return;
    const t = setTimeout(() => setTransientBanner(null), 5000);
    return () => clearTimeout(t);
  }, [transientBanner]);

  const baseColumns: ColumnDef<CaseRow>[] = useMemo(
    () => [
      // BỀ RỘNG CỘT LẤY TỪ SỐ ĐO DỮ LIỆU THẬT (bản chạy thật, 25/08/2026) — không đoán.
      // Độ dài nội dung, trung vị / phân vị 90:
      //   Tóm tắt nội dung  309 / 1332  → 30rem, cột rộng nhất
      //   Tên cá nhân…       40 /  117  → 16rem
      // Anh nêu đích danh: Tóm tắt phải rộng hơn Tên cá nhân. Có ca kiểm chốt.
      // Thao tác là cột ĐẦU, ngay sau ô tick — CỐ Ý KHÁC hệ cũ (hệ cũ để cuối).
      // Bảng này rộng nên phải cuộn ngang; để Thao tác ở cuối thì mỗi lần muốn bấm là cuộn
      // sang phải rồi cuộn ngược về. Anh quyết định 25/08/2026, ưu tiên thao tác nhanh.
      // Ghim ở mép trái khi cuộn ngang. Không ghim thì cột này trôi mất ngay khi cuộn, và
      // việc đưa nó lên đầu hôm qua thành vô nghĩa.
      {
        key: 'actions',
        header: 'Thao tác',
        width: BE_RONG_COT_THAO_TAC,
        thuGonTrenDienThoai: true,
        // Bề rộng KHÔNG cho người dùng đặt: cột này chứa nút icon cỡ cố định, số lượng do ta
        // quyết. Bề rộng lưu trước khi thêm một nút sẽ cắt mất nút mới và không tự sửa —
        // ca hỏng thật 21/09/2026, ô lưu 113px cắt mất nút "In chứng từ" và nút ⋮.
        khongDoiBeRong: true,
        sticky: true,
        render: (r) => (
          <RowActions
            registry={activeRowActions}
            row={{
              id: r.id,
              status: r.status as unknown as string,
              caseCode: r.caseCode,
              name: r.name,
              updatedAt: r.updatedAt,
            }}
            ctx={actionCtx}
            tieuDe={`Vụ án ${formatHoSoCode(r.caseCode) || r.name}`}
          />
        ),
      },
      // Các cột nội dung giữ NGUYÊN thứ tự hệ cũ — chỉ riêng Thao tác đứng trước chúng.

      {
        key: 'caseCode',
        header: 'STT',
        timKiem: ['stt', 'sttCu'],
        width: '6rem',
        // Anh yêu cầu 27/08/2026: bấm tiêu đề cột STT để đổi chiều sắp xếp, như cột ngày.
        // Máy chủ sắp trên cột số `sttSort`; tên khoá gửi đi vẫn là `stt`.
        sortKey: 'stt',
        render: (r) => (
          // Hệ cũ hiện `26-9893`; dữ liệu trong CSDL vẫn là `2026-9893`, không đổi.
          <span className="font-mono text-xs text-slate-700">
            {formatHoSoCode(r.caseCode)}
            {/* STT cũ ghép ngay sau, đúng chữ và kiểu nghiêng-đỏ của hệ cũ
                (`doi_1_xem.tpl:44`). Vắng hẳn khi hồ sơ không có số cũ. */}
            {r.sttCu?.trim() && (
              <em className="italic text-red-600">{phanSttCu(r.sttCu)}</em>
            )}
          </span>
        ),
      },

      {
        key: 'ngayDeXuat',
        header: 'Ngày đề xuất',
        timKiem: 'ngayDeXuat',
        width: '7rem',
        optional: 'show',
        sortKey: 'ngayDeXuat',
        render: (r) => <DateCell value={r.ngayDeXuat} />,
      },

      // Cột thứ ba của bảng Vụ án ở màn `/VuAn` — màn chuẩn anh chốt 26/08/2026.
      //
      // 27/08/2026 anh lại chỉ sang màn `/doi-1/vu-an-da-phan-loai` (menu "Phân loại đơn, vụ
      // việc, vụ án"), và màn ấy TẮT cột này còn BẬT "Nguồn đơn/Đơn vị giao". Hai màn hệ cũ
      // khác nhau đúng ở hai cột ấy, nên hai lần anh chốt cũng khác nhau.
      //
      // Giữ CẢ HAI cùng hiện: bỏ cột nào cũng là lấy đi một thứ cán bộ đang nhìn thấy, mà cả
      // hai đều có dữ liệu thật. Ai không cần thì tắt từ menu chọn cột.
      {
        key: 'doiTuongBiCan',
        header: 'Đối tượng bị can',
        timKiem: 'doiTuongBiCan',
        width: '11rem',
        optional: 'show',
        render: (r) => (
          <span data-testid="cell-doi-tuong-bi-can">
            {formatDoiTuongBiCan(r)}
          </span>
        ),
      },

      // HIỆN MẶC ĐỊNH. Đọc mã nguồn màn `/doi-1/vu-an-da-phan-loai` ngày 27/08/2026 — đúng
      // màn "Vụ án" trong menu "Phân loại đơn, vụ việc, vụ án" mà cán bộ dùng: nó khai cột
      // này. Bản trước đo màn `/VuAn` (một màn KHÁC) nên ẩn nhầm đi.
      {
        key: 'nguonDon',
        header: 'Nguồn đơn/Đơn vị giao',
        timKiem: 'nguonDon',
        width: '9rem',
        optional: 'show',
        render: (r) => r.nguonDon || '—',
      },
      {
        key: 'name',
        header: 'Tên cá nhân, cơ quan, tổ chức cung cấp, bị hại',
        timKiem: 'nguoiGui',
        width: '11rem',
        optional: 'show',
        // Đọc `tenCungCap` — cột giữ `ten_ca_nhan_co_quan_to_chuc_cung_cap`, cũng là cột ô
        // cùng nhãn trên form ghi vào. `name` là TÊN VỤ ÁN: cột đầy dữ liệu nên nhìn qua
        // tưởng đúng, nhưng khớp bản gốc 0%. Hệ cũ chỉ có 746/3.359 hồ sơ điền ô này — 2.613
        // dòng trống là ĐÚNG, không phải mất dữ liệu.
        render: (r) => (
          <span className="font-medium text-slate-800">
            {r.tenCungCap || '—'}
          </span>
        ),
      },

      {
        key: 'moTaChiTiet',
        header: 'Tóm tắt nội dung',
        timKiem: 'tomTat',
        width: '22rem',
        optional: 'show',
        render: (r) => <SummaryCell value={r.moTaChiTiet} />,
      },

      {
        key: 'donViGiaiQuyet',
        header: 'Đơn vị giải quyết',
        timKiem: 'donViGiaiQuyet',
        width: '10rem',
        optional: 'show',
        render: (r) => r.donViGiaiQuyet ?? '—',
      },

      {
        key: 'ketQuaXuLyKhac',
        header: 'Kết quả xử lý, giải quyết khác',
        timKiem: 'ketQuaXuLyKhac',
        width: '10rem',
        optional: 'show',
        render: (r) => r.ketQuaXuLyKhac || '—',
      },
      {
        key: 'createdBy',
        header: 'Người nhập',
        timKiem: 'nguoiNhap',
        width: '8rem',
        optional: 'show',
        render: (r) =>
          r.createdBy
            ? `${r.createdBy.lastName ?? ''} ${r.createdBy.firstName ?? ''}`.trim() ||
              (r.createdBy.username ?? '—')
            : '—',
      },

      {
        key: 'status',
        header: 'Trạng thái',
        timKiem: 'trangThai',
        width: '9rem',
        optional: 'show',
        render: (r) => (
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium ${CASE_STATUS_BADGE[r.status]}`}
          >
            {getCaseStatusIcon(r.status)}
            {CASE_STATUS_LABEL[r.status]}
          </span>
        ),
      },

      {
        key: 'investigator',
        header: 'Điều tra viên',
        timKiem: 'dieuTraVien',
        width: '10rem',
        optional: 'hide',
        render: (r) => {
          if (!r.investigator) return '—';
          const name = hoTen(r.investigator);
          return name || r.investigator.username;
        },
      },

      {
        // Hệ cũ không có cột này nên ẩn sẵn. Có mặt vì ô lọc "Tội danh" đã chuyển thành thẻ: không cột
        // nào mang khoá `toiDanh` thì cán bộ ở màn này không còn lối chọn thẻ ấy (cổng timKiemCotKhai).
        key: 'crime',
        header: 'Tội danh',
        timKiem: 'toiDanh',
        width: '10rem',
        optional: 'hide',
        render: (r) => r.crime || '—',
      },

      {
        key: 'createdAt',
        header: 'Ngày tạo',
        timKiem: 'ngayTao',
        width: '7rem',
        optional: 'hide',
        sortKey: 'createdAt',
        render: (r) => <DateCell value={r.createdAt} />,
      },

      /*
        Cột ngày CÓ dữ liệu mở cho tìm kiếm ngày 21/09/2026 — đo riêng từng màn, không chép của
        Đơn thư. Ẩn sẵn vì bảng đã đủ rộng; cán bộ bật được khi cần nhìn.

        Cột phải CÓ THẬT: cổng `timKiemCotKhai` đòi mọi trường tìm được có một cột mang khoá ấy,
        và đòi hỏi ấy đúng — tìm theo một thứ không bao giờ xem được là nửa vời.
      */
      {
        key: 'receiveDate',
        header: 'Ngày nhận',
        timKiem: 'ngayNhan',
        width: '7rem',
        optional: 'hide',
        render: (r) => <DateCell value={r.receiveDate} />,
      },
      {
        key: 'ngayPhieuChuyen',
        header: 'Ngày phiếu chuyển',
        timKiem: 'ngayPhieuChuyen',
        width: '7rem',
        optional: 'hide',
        render: (r) => <DateCell value={r.ngayPhieuChuyen} />,
      },
      {
        key: 'ngayKhoiTo',
        header: 'Ngày khởi tố',
        timKiem: 'ngayKhoiTo',
        width: '7rem',
        optional: 'hide',
        render: (r) => <DateCell value={r.ngayKhoiTo} />,
      },
      {
        key: 'ngayVietDon',
        header: 'Ngày viết đơn',
        timKiem: 'ngayVietDon',
        width: '7rem',
        optional: 'hide',
        /*
          Ba nguồn, đúng thứ tự hàm hiển thị dùng chung: chữ NGUYÊN VĂN → EDTF → ngày thật.
          Từ 21/09/2026 màn này nhập được cả hai dạng kia; đọc thẳng cột ngày là hồ sơ chỉ có
          chữ hoặc chỉ có ngày thiếu sẽ hiện trống mà không ai biết.
        */
        render: (r) =>
          r.ngayVietDonChu?.trim() ? (
            <span className="text-slate-500">{r.ngayVietDonChu}</span>
          ) : r.ngayVietDon ? (
            <DateCell value={r.ngayVietDon} />
          ) : (
            <span className="text-slate-500">
              {hienThiEdtf(r.ngayVietDonEdtf) || '—'}
            </span>
          ),
      },
      {
        key: 'ngayCapCccd',
        header: 'Ngày cấp CCCD',
        timKiem: 'ngayCapCCCD',
        width: '7rem',
        optional: 'hide',
        render: (r) => <DateCell value={r.ngayCapCccd} />,
      },
    ],
    [actionCtx, activeRowActions],
  );

  // Chọn cột hiển thị kiểu treeview Odoo. Cột nào vào menu và tích sẵn hay không là do
  // `optional` khai ngay trên từng cột ở khối trên, không phải một danh sách riêng ở đây.
  // Bố cục cột lưu trên MÁY CHỦ theo tài khoản: bề rộng, ẩn/hiện và thứ tự cùng một chỗ.
  // Trước đây ẩn/hiện lưu ở trình duyệt từng máy nên đổi máy là mất.
  // "Cảnh báo" sits right before "Trạng thái", and only while the server answers alerts. A saved layout that never
  // saw the column gets it at this place too (`sapXepCot` slots a new column next to its neighbour in the code).
  const columns = useMemo(() => withAlertColumn(baseColumns, alerts.on, 'status'), [baseColumns, alerts.on]);
  const {
    coGhiDeBeRong,
    visibleColumns,
    toggleableColumns,
    isVisible,
    batTat: toggle,
    datBeRong,
    xoaBeRong,
    doiCho,
    datLai: resetColumns,
  } = useBoCucCot('cases', columns);
  const [matDo, datMatDo] = useMatDoDong('cases');
  // Gợi ý của ô thẻ = cột đang hiện, đúng thứ tự; ẩn cột là cột ấy rời khỏi gợi ý. Các trường
  // riêng Ủy thác điều tra (đơn vị giao, số QĐ…) gợi ý ở màn UTDT, nơi có cột mang chúng.
  const truongTimKiem = useMemo(
    () => truongGoiY(visibleColumns, TIM_KIEM_VU_AN),
    [visibleColumns],
  );

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const handleStatusChange = useCallback(
    (value: string | null) => {
      // Chip và thẻ loại trừ nhau — chọn trạng thái đơn lẻ thì bỏ nhóm đang lọc.
      url.setParams({ status: value, statusGroup: null, page: '1' });
    },
    [url],
  );

  const handleSearchChange = useCallback(
    (value: string) => {
      url.setParams({ q: value, page: '1' });
    },
    [url],
  );

  const handlePageChange = useCallback(
    (newPage: number) => {
      url.setParam('page', String(newPage));
    },
    [url],
  );

  // Danh sách cán bộ cho ô "Cán bộ nhập" — nạp lúc chạy nên truyền qua `dynamicOptions`
  // của mặt lọc chung, không khai cứng được trong registry.
  const { data: officerOptions } = useOfficerOptions();

  const handleResetFilters = useCallback(() => {
    // Thứ tự có nghĩa — `clearAll` phải là lần ghi URL cuối. Xem cổng xoaLocGhiUrlCuoi.gate.test.ts.
    listFilters.reset();
    url.clearAll(governanceFilterKeys);
  }, [url, listFilters]);

  const appliedFilterCount = Object.values(appliedFilters).filter(
    (v) => v && v !== '',
  ).length;
  const activeFilterCount =
    (statusFilter ? 1 : 0) +
    (groupFilter ? 1 : 0) +
    (theBat ? timKiem.the.length : searchQuery ? 1 : 0) +
    appliedFilterCount;

  return (
    <ListPageShell>
      <ListPageShell.Header
        icon={Folder}
        title="Danh sách vụ án"
        subtitle="Quản lý toàn bộ vụ án trong hệ thống"
        actions={!representationOnly && governanceAccess.capabilities.canWrite !== false ?
          <button
            type="button"
            onClick={() => navigate('/cases/new')}
            className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING} flex items-center gap-2`}
          >
            <Plus className="w-4 h-4" />
            <span>Tạo mới</span>
            <ShortcutHint action="newRecord" className="ml-1" />
          </button> : undefined
        }
      />
      <StatsCardsStrip
        cards={buildCasesCards(stats)}
        loading={stats == null}
        periodLabel={
          stats?.ky
            ? nhanKyApDung(
                stats.ky,
                appliedFilters.fromDate,
                appliedFilters.toDate,
              )
            : null
        }
        activeValue={groupFilter ?? (statusFilter ? OTHER_FILTER_ACTIVE : null)}
        onCardSelect={handleCardSelect}
      />
      <ListPageShell.StatusChips
        options={chipOptions}
        activeValue={statusFilter}
        onChange={handleStatusChange}
        totalCount={stats?.total}
        countsLoading={stats == null}
        groupActive={groupFilter != null}
      />
      <ListPageShell.Toolbar
        searchValue={searchQuery}
        onSearchChange={handleSearchChange}
        searchSlot={
          theBat ? (
            <OTimKiemThe
              the={timKiem.the}
              truong={truongTimKiem}
              khai={TIM_KIEM_VU_AN}
              giaTriChon={GIA_TRI_CHON_VU_AN}
              onThem={timKiem.them}
              onBoThe={timKiem.boThe}
              onBoGiaTri={timKiem.boGiaTri}
              placeholder="Tìm trong mọi cột — gõ rồi chọn cột (phím /)"
            />
          ) : undefined
        }
        searchPlaceholder="Tìm kiếm theo mã, tên, đơn vị..."
        activeFilterCount={activeFilterCount}
        onResetFilters={handleResetFilters}
        cardStyle
        columnPicker={
          <div className="flex items-center gap-2">
            {/* Mật độ dòng cạnh nút "Cột" (PR-F2, 18/09/2026) — nhớ theo cán bộ ở máy chủ. */}
            <ChonMatDo giaTri={matDo} onDoi={datMatDo} />
            <ColumnPicker
              columns={toggleableColumns}
              isVisible={isVisible}
              onToggle={toggle}
              onReset={resetColumns}
              onDoiCho={doiCho}
            />
          </div>
        }
      >
        <Filters<CaseFilterValue>
          registry={casesListFilters}
          hiddenKeys={alerts.hiddenFilterKeys}
          value={listFilters.draft}
          onChange={listFilters.setField}
          onApply={listFilters.apply}
          onReset={listFilters.reset}
          hasUnappliedChanges={listFilters.hasUnappliedChanges}
          hanhDongPhu={
            // Xuất ĐÚNG bộ tham số của bảng (thẻ, trạng thái, ngày, cán bộ, sắp xếp) và các cột đang hiện.
            <>
              {tableState !== 'loading' && (
                <span className="text-xs text-slate-500" data-testid="so-dong-khop-bo-loc">
                  {totalCount.toLocaleString('vi-VN')} dòng khớp bộ lọc
                </span>
              )}
              {canGeneralExport && <NutXuatTheoBoLoc
                duongDan="/cases/export/danh-sach"
                thamSo={{
                  ...baseQueryParams,
                  ...(statusFilter && { status: statusFilter }),
                  ...(groupFilter && { statusGroup: groupFilter }),
                  ...sort.params,
                  ...(alertClock && { alertAsOf: alertClock }),
                }}
                // The export has no alert column: asking for it is a 400.
                cot={exportableColumnKeys(visibleColumns.map((c) => c.key).filter((k) => k !== 'actions'))}
                tong={tableState === 'loading' ? null : totalCount}
                hasUnappliedChanges={listFilters.hasUnappliedChanges}
                onApply={listFilters.apply}
                tenDuPhong="danh-sach-vu-an.xlsx"
                nhanRieng="Xuất Excel (đang xem)"
              />}
              {canGeneralExport && hasPermission('cases', 'view') && <NutXuatTheoBoLoc
                duongDan="/cases/export/day-du"
                thamSo={{
                  ...baseQueryParams,
                  ...(statusFilter && { status: statusFilter }),
                  ...(groupFilter && { statusGroup: groupFilter }),
                  ...sort.params,
                  ...(alertClock && { alertAsOf: alertClock }),
                }}
                cot={[]}
                boQuaCot
                tong={tableState === 'loading' ? null : totalCount}
                hasUnappliedChanges={listFilters.hasUnappliedChanges}
                onApply={listFilters.apply}
                tenDuPhong={fullExportMessages.caseFilename}
                nhanRieng={fullExportMessages.label}
                testId="btn-xuat-day-du"
                goiY={fullExportMessages.hint}
              />}
            </>
          }
          dynamicOptions={{
            createdById: [
              { value: '', label: 'Tất cả' },
              ...(officerOptions ?? []),
            ],
          }}
        >
          <CaseGovernanceFilters />
          <DateRangePresets
            onPick={(khoang) => {
              // Ghi vào ĐÚNG hai ô ngày của mặt lọc này — không tạo trạng thái thứ hai.
              listFilters.setField('fromDate', khoang.fromDate);
              listFilters.setField('toDate', khoang.toDate);
            }}
          />
        </Filters>
      </ListPageShell.Toolbar>
      {transientBanner && (
        <div
          data-testid="cases-bulk-banner"
          role="status"
          aria-live="polite"
          className={`flex items-center justify-between gap-3 px-4 py-2 border-b border-slate-200 text-sm ${
            transientBanner.kind === 'success'
              ? 'bg-green-50 text-green-800'
              : 'bg-red-50 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{transientBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setTransientBanner(null)}
            className={`p-1 rounded hover:bg-white/40 ${A11Y_FOCUS_RING}`}
            aria-label="Đóng thông báo"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <ListPageShell.Table<CaseRow>
        // Bố cục cột CỐ ĐỊNH: bề rộng dưới đây do dữ liệu thật quyết, không do chuỗi dài
        // nhất trong cột quyết. Xem chú thích ở khối `columns`.
        fixedLayout
        // Anh yêu cầu 18/09/2026: các cột xuống dòng để thấy đủ nội dung + thanh cuộn ngang ở trên bảng.
        xuongDong
        matDo={matDo}
        onKeoGian={datBeRong}
        datTongBeRong={coGhiDeBeRong}
        onVeMacDinhCot={xoaBeRong}
        sortBy={sort.sortBy}
        sortOrder={sort.sortOrder}
        onSort={sort.onSort}
        state={tableState}
        columns={representationOnly ? caseSummaryColumns<CaseRow>() : visibleColumns}
        data={rows}
        rowKey={(r) => r.id}
        title="Danh sách vụ án"
        sectionTitle="Danh sách vụ án"
        totalCount={totalCount}
        error={error}
        emptyState={{
          title: 'Chưa có vụ án nào',
          description: 'Tạo vụ án đầu tiên để bắt đầu.',
          ...(!representationOnly && governanceAccess.capabilities.canWrite !== false && {
            actionLabel: 'Tạo vụ án mới',
            onAction: () => navigate('/cases/new'),
          }),
        }}
        emptyFilteredState={{
          onClearFilters: handleResetFilters,
          chiTiet:
            timKiem.the.length > 0 ? (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-sm text-slate-600">
                <span>Không tìm thấy với:</span>
                <DanhSachThe
                  the={timKiem.the}
                  khai={TIM_KIEM_VU_AN}
                  giaTriChon={GIA_TRI_CHON_VU_AN}
                  onBoThe={timKiem.boThe}
                />
              </div>
            ) : undefined,
        }}
        onRowClick={bamDong.onRowClick}
        onRowDoubleClick={bamDong.onRowDoubleClick}
        rowHref={bamDong.rowHref}
        bulkSelection={representationOnly ? undefined : selection}
        bulkRowsLabel="vụ án"
        bulkRowLabel={(r) => `vụ án ${formatHoSoCode(r.caseCode) || r.name}`}
      />
      <ListPageShell.Pagination
        page={page}
        totalPages={totalPages}
        totalCount={totalCount}
        onPageChange={handlePageChange}
      />
      {!representationOnly && <BulkActionBar<CaseRow>
        selection={selection}
        adapter={adapter as unknown as BulkAdapter<CaseRow>}
        pageRows={rows}
        onSuccess={handleBulkSuccess}
        onError={handleBulkError}
      />}
      {wordBatch.status && (
        <div role="status" className={wordBatch.status.kind === 'error' ? 'text-red-700' : 'text-green-700'}>
          {wordBatch.status.text}
        </div>
      )}
      {wordBatch.ids && (
        <BatchExportDocumentsModal
          entity="cases"
          entityIds={wordBatch.ids}
          onClose={() => wordBatch.setIds(null)}
          onConfirm={wordBatch.confirm}
        />
      )}
    </ListPageShell>
  );
}

export default CaseListPageShell;
