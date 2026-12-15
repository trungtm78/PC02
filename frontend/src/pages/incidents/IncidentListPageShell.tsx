/**
 * IncidentListPageShell — PR2/T4 ListPageShell consumer cho Incidents.
 *
 * Mirror canonical CaseListPageShell pattern:
 * - useListPageUrlState('incidents') cho status + page + search + phase
 * - GET /api/v1/incidents/stats fetch + merge với INCIDENT_STATUS_CHIPS
 * - Toolbar search 300ms debounce
 * - Table state machine + overdue highlight
 * - Pagination 20 rows/page
 * - Phase tabs render giữa Header + StatusChips (positional child trong compound API)
 *
 * KHÔNG thay thế production IncidentListPage directly — swap qua feature flag
 * trong PR3 sau khi soak. PR2 ships shell-consumers alongside legacy pages.
 */
import { hienThiEdtf } from '@/shared/ngay-thieu/edtf';
import { BE_RONG_COT_THAO_TAC } from '@/components/shared/ListPageShell/cotThaoTac';
import { NutXuatTheoBoLoc } from '@/features/_shared/list-filters/NutXuatTheoBoLoc';
import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useListShortcuts } from '@/hooks/useListShortcuts';
import { ShortcutHint } from '@/components/ShortcutCheatSheet';
import {
  FileSearch,
  Plus,
  AlertCircle,
  X,
  Inbox,
  Search as SearchIcon,
  CheckCircle,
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
import { useBulkSelection } from '@/features/_shared/bulk/useBulkSelection';
import { BulkActionBar } from '@/features/_shared/bulk/BulkActionBar';
import { buildIncidentsAdapter } from '@/features/_shared/bulk/adapters/incidents';
import type { BulkAction, BulkResult } from '@/features/_shared/bulk/types';
import {
  CAP_DO_TOI_PHAM_LABEL,
  CAP_DO_TOI_PHAM_OPTIONS,
  INCIDENT_STATUS_CHIPS,
  INCIDENT_STATUS_LABEL,
  INCIDENT_STATUS_BADGE,
} from '@/shared/enums/status-labels';
import { IncidentStatus, type CapDoToiPham } from '@/shared/enums/generated';
import {
  BTN_PRIMARY,
  A11Y_FOCUS_RING,
  OVERDUE_ROW_HIGHLIGHT,
} from '@/constants/styles';
import {
  StatsCardsStrip,
  type StatCard,
} from '@/components/shared/StatsCardsStrip';
import { getIncidentStatusIcon } from '@/shared/enums/status-icons';
// v0.64 PR2 — registry-driven row actions + advanced filters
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
import { useStatusTransitionModal } from '@/features/_shared/modals/StatusTransitionModalContext';
import { useProsecuteModal } from '@/features/_shared/modals/ProsecuteModalContext';
import { useMergeIncidentModal } from '@/features/_shared/modals/MergeIncidentModalContext';
import { usePermission } from '@/hooks/usePermission';
import { useBamDong } from '@/hooks/useBamDong';
import type { ActionContext } from '@/features/_shared/row-actions/registry';
import { incidentsRowActions } from '@/features/incidents/row-actions';
import {
  incidentsListFilters,
  type IncidentFilterValue,
} from '@/features/incidents/list-filters';
import { hoTen } from '@/lib/hoTen';
import { TIM_KIEM_VU_VIEC } from '@/shared/tim-kiem/generated';
import { KHOA_TAT_CA } from '@/shared/tim-kiem/the';
import { useFeatureBatMacDinh } from '@/lib/features/useFeature';
import { OSuaNhanh } from '@/components/shared/ListPageShell/OSuaNhanh';
import { IncidentResultModal } from '@/features/incidents/components/IncidentResultModal';
import { BatchExportDocumentsModal } from '@/features/document-templates/components/BatchExportDocumentsModal';
import { useWordBatchExport } from '@/features/document-templates/useWordBatchExport';
import { fullExportMessages } from '@/features/_shared/list-filters/fullExportMessages';

// Trust boundary — URL `?incidents_status=__proto__` must not land in lookups.
const INCIDENT_STATUS_VALUES = new Set<string>(Object.values(IncidentStatus));
function isValidIncidentStatus(value: string | null): value is IncidentStatus {
  return value != null && INCIDENT_STATUS_VALUES.has(value);
}

/**
 * Tham số trước thời thẻ → khoá thẻ. Đường dẫn cũ (dấu trang, tin nhắn) mở ra vẫn đúng bộ lọc:
 * ô tìm kiếm `q` thành thẻ "tất cả các cột", các ô lọc chữ cũ thành thẻ theo cột.
 */
const THAM_SO_CU_VU_VIEC = {
  q: KHOA_TAT_CA,
  unit: 'donViGiaiQuyet',
  stt: 'stt',
  stt_cu: 'sttCu',
} as const;

/** Cột "Trạng thái" tìm theo MÃ; nhãn lấy từ đúng bảng nhãn mà cột trên bảng dùng. */
const GIA_TRI_CHON_VU_VIEC = {
  trangThai: Object.values(IncidentStatus).map((v) => ({
    value: v,
    label: INCIDENT_STATUS_LABEL[v],
  })),
  // Cột "Phân loại tội phạm" cũng tìm theo MÃ; nhãn lấy từ bảng nhãn mà ô chọn trên form dùng.
  capDoToiPham: CAP_DO_TOI_PHAM_OPTIONS,
};

// Phase = grouping of statuses per BCA TT28/2020 4-stage workflow.
// Values MUST match backend PHASE_STATUSES keys at
// backend/src/incidents/incidents.constants.ts:4-17 (kebab-case lowercase).
// /codex review found that UPPER_SNAKE_CASE silently no-ops because backend
// looks up keys directly, never throws on miss.
const PHASE_VALUES = [
  'tiep-nhan',
  'xac-minh',
  'ket-qua',
  'tam-dinh-chi',
] as const;
type IncidentPhase = (typeof PHASE_VALUES)[number];
const PHASE_VALUE_SET = new Set<string>(PHASE_VALUES);
function isValidPhase(value: string | null): value is IncidentPhase {
  return value != null && PHASE_VALUE_SET.has(value);
}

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
    return 'Không tải được danh sách vụ việc';
  }
  return 'Lỗi không xác định';
}

interface IncidentRow extends RowWithAlert {
  id: string;
  code: string;
  name: string;
  /** Người cung cấp tin (`ten_ca_nhan_co_quan_to_chuc_cung_cap` hệ cũ) — KHÁC `doiTuongCaNhan`
   *  là đối tượng bị tố giác. Cột "Tên cá nhân…" trên danh sách đọc trường này. */
  benVu?: string | null;
  status: IncidentStatus;
  deadline?: string | null;
  investigator?: {
    firstName?: string;
    lastName?: string;
    username: string;
  } | null;
  donViGiaiQuyet?: string | null;
  /** Nguồn đơn / đơn vị giao — cột thứ ba của danh sách hệ cũ. */
  chuyenTuDonVi?: string | null;
  ngayDeXuat?: string | null;
  createdAt: string;
  updatedAt?: string;
  // Các cột hệ cũ hiển thị trên danh sách (25/08/2026). `description` phủ 99,98% vụ việc.
  description?: string | null;
  ketQuaXuLy?: string | null;
  sttCu?: string | null;
  doiTuongCaNhan?: string | null;
  canBoNhap?: {
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    username?: string;
  } | null;
  /*
    Cột ngày mở cho tìm kiếm 21/09/2026 — cột hiển thị ẩn sẵn, nhưng kiểu dòng phải khai để
    phần dựng đọc được, và máy chủ phải TRẢ VỀ (xem `select` của service).
  */
  ngayTiepNhanNguonTin?: string | null;
  ngayQDPhanCongNguonTin?: string | null;
  ngayGiaoDonViGiaiQuyet?: string | null;
  ngayVietDon?: string | null;
  ngayVietDonEdtf?: string | null;
  ngayVietDonChu?: string | null;
  ngayPhieuChuyen?: string | null;
  ngayCapCccd?: string | null;
  /** Gravity class and offence date (AC-26): hidden columns of the list; the server returns both on every row. */
  capDoToiPham?: string | null;
  ngayXayRa?: string | null;
  quyenGhi?: boolean;
}

interface KyDaGiaiFE {
  ky: string;
  truong: string;
  tuNgay: string | null;
  denNgay: string | null;
}

interface IncidentsStatsResponse {
  total: number;
  byStatus: Record<IncidentStatus, number>;
  /** Số theo 4 giai đoạn BCA, do server đếm (PHASE_STATUSES). */
  byGroup: Record<string, number>;
  /** Kỳ MÁY CHỦ thật sự đã áp — nhãn hiện trên thanh thẻ lấy từ đây, không tự đoán. */
  ky?: KyDaGiaiFE;
}

const PAGE_SIZE = 20;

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
 * 4 thẻ trạng thái của Vụ việc trùng KHÍT 4 giai đoạn BCA (`PHASE_STATUSES`), nên
 * `filterValue` dùng luôn khoá giai đoạn — không cần param lọc mới, tái dùng `phase`
 * mà backend đã có sẵn.
 */
function buildIncidentsCards(stats: IncidentsStatsResponse | null): StatCard[] {
  const g = stats?.byGroup;
  const at = (key: string) => (g ? (g[key] ?? 0) : null);
  return [
    {
      label: 'Tổng vụ việc',
      value: stats?.total ?? null,
      filterValue: null,
      icon: FileSearch,
      iconBgClass: 'bg-[#003973]/10',
      iconColorClass: 'text-[#003973]',
      valueColorClass: 'text-[#003973]',
    },
    {
      label: 'Tiếp nhận',
      value: at('tiep-nhan'),
      filterValue: 'tiep-nhan',
      icon: Inbox,
      iconBgClass: 'bg-blue-100',
      iconColorClass: 'text-blue-600',
      valueColorClass: 'text-blue-600',
    },
    {
      label: 'Xác minh',
      value: at('xac-minh'),
      filterValue: 'xac-minh',
      icon: SearchIcon,
      iconBgClass: 'bg-amber-100',
      iconColorClass: 'text-amber-600',
      valueColorClass: 'text-amber-600',
    },
    {
      label: 'Kết quả',
      value: at('ket-qua'),
      filterValue: 'ket-qua',
      icon: CheckCircle,
      iconBgClass: 'bg-green-100',
      iconColorClass: 'text-green-600',
      valueColorClass: 'text-green-600',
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

function isOverdue(deadline?: string | null): boolean {
  if (!deadline) return false;
  return new Date(deadline) < new Date(new Date().setHours(0, 0, 0, 0));
}

export function IncidentListPageShell({
  view = 'management',
}: { view?: 'management' | 'intake' } = {}) {
  const navigate = useNavigate();
  const url = useListPageUrlState('incidents');
  // The alert column of the processing flow. While the list answers no alerts, alert state left in the address (a
  // band, an order by alert) is not honoured: `sort` and `appliedFilters` below are the EFFECTIVE ones.
  const alerts = useListAlerts();
  const sortInAddress = useListSort('incidents');
  const sort = effectiveSort(sortInAddress, alerts.on);

  const rawStatus = url.getParam('status');
  const statusFilter = isValidIncidentStatus(rawStatus) ? rawStatus : null;
  const rawPhase = url.getParam('phase');
  const phaseFilter = isValidPhase(rawPhase) ? rawPhase : null;
  const page = Math.max(1, url.getNumberParam('page', 1));
  const searchQuery = url.getParam('q') ?? '';
  // Ô tìm kiếm dạng thẻ. Cờ `TIM_KIEM_THE` là công tắc khẩn: quản trị tắt thì trang trở lại ô
  // chữ `q` → `search` như trước, không cần deploy. Máy chủ nhận cả hai.
  const theBat = useFeatureBatMacDinh('TIM_KIEM_THE');
  const timKiem = useTheTimKiem({
    prefix: 'incidents',
    khai: TIM_KIEM_VU_VIEC,
    thamSoCu: THAM_SO_CU_VU_VIEC,
    bat: theBat,
  });

  const [debouncedSearch, setDebouncedSearch] = useState(searchQuery);
  useEffect(() => {
    const handle = setTimeout(() => setDebouncedSearch(searchQuery), 300);
    return () => clearTimeout(handle);
  }, [searchQuery]);

  const [rows, setRows] = useState<IncidentRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [stats, setStats] = useState<IncidentsStatsResponse | null>(null);
  const [tableState, setTableState] = useState<TableState>('loading');
  const [refetchCounter, setRefetchCounter] = useState(0);
  useListShortcuts({
    onNew: () =>
      navigate(view === 'intake' ? '/vu-viec/tiep-nhan/new' : '/vu-viec/new'),
    onRefresh: () => setRefetchCounter((n) => n + 1),
  });
  const [error, setError] = useState<string | undefined>();
  const [resultModal, setResultModal] = useState<{
    id: string;
    code: string;
    value: string;
    updatedAt: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  // v0.64 PR2 — Action context (perms + modal openers).
  // v0.67 PR1 PR2-bis — wire StatusTransition + Prosecute modals.
  const { canDispatch, canEdit, canDelete, hasPermission } = usePermission();
  const bamDong = useBamDong<{ id: string; quyenGhi?: boolean }>('VU_VIEC', {
    hrefXem: (r) => `/incidents/${r.id}`,
    hrefSua: (r) => `/incidents/${r.id}/edit`,
    coQuyenSua: (r) => canEdit('incidents') && r.quyenGhi !== false,
  });
  const assignModal = useAssignModal();
  const printModal = usePrintDocumentsModal();
  const deleteModal = useDeleteResourceModal();
  const statusTransitionModal = useStatusTransitionModal();
  const prosecuteModal = useProsecuteModal();
  const mergeIncidentModal = useMergeIncidentModal();
  const actionCtx: ActionContext = useMemo(
    () => ({
      navigate,
      perms: {
        canDispatch,
        canEdit: canEdit('incidents'),
        canDelete: canDelete('incidents'),
      },
      assignModal,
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
      statusTransition: {
        open: (args) =>
          statusTransitionModal.open({
            ...args,
            onSuccess: () => {
              args.onSuccess?.();
              setRefetchCounter((n) => n + 1);
            },
          }),
      },
      prosecute: {
        open: (args) =>
          prosecuteModal.open({
            ...args,
            onSuccess: (caseId) => {
              args.onSuccess?.(caseId);
              // Navigate sang Vụ án mới sau khi atomic transaction tạo Case.
              navigate(`/cases/${caseId}`);
            },
          }),
      },
      mergeIncident: {
        open: (args) =>
          mergeIncidentModal.open({
            ...args,
            onSuccess: () => {
              args.onSuccess?.();
              setRefetchCounter((n) => n + 1);
            },
          }),
      },
    }),
    [
      navigate,
      canDispatch,
      canEdit,
      canDelete,
      assignModal,
      printModal,
      deleteModal,
      statusTransitionModal,
      prosecuteModal,
      mergeIncidentModal,
    ],
  );

  // v0.64 PR2 — Advanced filter state + URL sync.
  const listFilters = useListFilters<IncidentFilterValue>({
    prefix: 'incidents',
    registry: incidentsListFilters,
  });
  const appliedFilters = useMemo(() => effectiveFilters(listFilters.applied, alerts.on), [listFilters.applied, alerts.on]);
  const alertInAddress = Boolean(listFilters.applied.alertBand) || sortInAddress.sortBy === ALERT_SORT_KEY;

  /**
   * Param dùng CHUNG cho cả request danh sách lẫn thống kê — một nguồn duy nhất thì số
   * trên thẻ không lệch khỏi danh sách được.
   *
   * Tên param phải KHỚP `QueryIncidentsDto`. Trước đây gửi `keyword`/`reporter`/`unit`
   * mà DTO không có → `forbidNonWhitelisted` trả 400, bộ lọc nâng cao GÃY hoàn toàn:
   *  - `keyword` đã gỡ khỏi registry vì trùng chức năng với ô tìm kiếm trên thanh công cụ
   *  - `reporter` nay tra theo CCCD/SĐT (schema không có cột TÊN người tố giác)
   *  - Đơn vị / STT / STT cũ nay là thẻ tìm kiếm (15/09/2026), đi xuống qua `tk`
   */

  const baseQueryParams = useMemo(
    () => ({
      // The alert band of the processing flow: in this object so the list, the cards and the export all get it.
      ...(appliedFilters.alertBand && { alertBand: appliedFilters.alertBand }),
      view,
      ...(appliedFilters.tinhTrangHoSo && {
        tinhTrangHoSo: appliedFilters.tinhTrangHoSo,
      }),
      ...(appliedFilters.tinhTrangThoiHieu && {
        tinhTrangThoiHieu: appliedFilters.tinhTrangThoiHieu,
      }),
      ...(appliedFilters.emptyField && {
        emptyField: appliedFilters.emptyField,
      }),
      ...(appliedFilters.historyStatus && {
        historyStatus: appliedFilters.historyStatus,
      }),
      ...(appliedFilters.intakeStage && {
        intakeStage: appliedFilters.intakeStage,
      }),
      // Thẻ đi xuống CẢ danh sách lẫn thống kê qua object này — số trên thẻ thống kê khớp dòng.
      ...(theBat
        ? timKiem.tkGui.length > 0 && { tk: timKiem.tkGui }
        : debouncedSearch && { search: debouncedSearch }),
      ...(appliedFilters.loaiDonVu && { loaiDonVu: appliedFilters.loaiDonVu }),
      ...(appliedFilters.capDoToiPham && { capDoToiPham: appliedFilters.capDoToiPham }),
      ...(appliedFilters.reporter && { reporter: appliedFilters.reporter }),
      // Thiếu dòng này thì ô lọc chỉ ghi vào địa chỉ trang mà KHÔNG đi xuống API — người dùng
      // thấy ô lọc đổi còn danh sách đứng yên.
      ...(appliedFilters.canBoNhapId && {
        canBoNhapId: appliedFilters.canBoNhapId,
      }),
      ...(appliedFilters.fromDateRange && {
        fromDateRange: appliedFilters.fromDateRange,
      }),
      ...(appliedFilters.toDateRange && {
        toDateRange: appliedFilters.toDateRange,
      }),
      // Cán bộ đổi TẠM kỳ tính theo ngày nào; rỗng thì máy chủ dùng cấu hình hệ thống.
      ...(appliedFilters.thongKeTruongNgay && {
        thongKeTruongNgay: appliedFilters.thongKeTruongNgay,
      }),
    }),
    [view, theBat, timKiem.tkGui, debouncedSearch, appliedFilters],
  );
  const baseQueryKey = JSON.stringify(baseQueryParams);

  // `alertListKey` is what makes it the same list across pages: every page of a list filtered or ordered by alert is
  // judged at ONE instant, and so are the cards and the exports of a list filtered by band (`alertClock`).
  const byAlert = Boolean(appliedFilters.alertBand) || sort.sortBy === ALERT_SORT_KEY;
  const alertListKey = JSON.stringify([baseQueryKey, statusFilter, phaseFilter, sort.sortBy, sort.sortOrder]);
  const alertClock = appliedFilters.alertBand ? alerts.clockOf(alertListKey) : null;
  const waitsForAlertClock = Boolean(appliedFilters.alertBand) && alertClock === null;

  useEffect(() => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setTableState('loading');
    setError(undefined);

    const params = {
      ...baseQueryParams,
      ...(statusFilter && { status: statusFilter }),
      ...(phaseFilter && { phase: phaseFilter }),
      ...sort.params,
      ...alerts.requestParams(alertListKey, page, byAlert),
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    };

    api
      .get<{ data: IncidentRow[]; total: number } & ListAnswerWithAlert>('/incidents', {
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
              phaseFilter ||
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
        setError(getVietnameseErrorMessage(e));
        setTableState('error');
      });

    return () => ctrl.abort();
    // refetchCounter forces refetch after bulk action success (declared below for hoisting OK at runtime)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    statusFilter,
    phaseFilter,
    page,
    baseQueryKey,
    refetchCounter,
    sort.sortBy,
    sort.sortOrder,
  ]);

  // Stats fetch: search + phase pass-through, status purposely stripped.
  useEffect(() => {
    // Filtered by alert band: the cards are counted at the instant the list was. Wait for the list to answer,
    // then follow its clock (this effect runs again when the clock is known or changes).
    if (waitsForAlertClock) return;
    const ctrl = new AbortController();
    setStats(null);
    // KHÔNG gửi `phase`: thẻ phải đếm toàn bộ, nếu lọc theo giai đoạn đang chọn thì 3 thẻ
    // kia về 0 và hết chỗ bấm sang. Backend cũng đã chặn `phase` ở DTO stats.
    // Nhưng PHẢI gửi các bộ lọc còn lại, nếu không số trên thẻ lệch khỏi danh sách.
    const statsParams = { ...baseQueryParams, ...(alertClock && { alertAsOf: alertClock }) };
    api
      .get<IncidentsStatsResponse>('/incidents/stats', {
        params: statsParams,
        signal: ctrl.signal,
      })
      .then((statsRes) => {
        if (ctrl.signal.aborted) return;
        setStats(statsRes.data);
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted || axios.isCancel(e)) return;
        setStats(null);
      });

    return () => ctrl.abort();
    // KHÔNG phụ thuộc phaseFilter → bấm thẻ không refetch stats (tránh nháy khung xương).
    // Khoá theo GIÁ TRỊ (`baseQueryKey`) vì `appliedFilters` đổi identity mỗi lần URL đổi.
    // `refetchCounter`: xoá/đổi trạng thái hàng loạt cũng phải cập nhật lại số trên thẻ.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseQueryKey, refetchCounter, alertClock, waitsForAlertClock]);

  const chipOptions = useMemo(
    () =>
      INCIDENT_STATUS_CHIPS.map((c) => ({
        value: c.value,
        shortLabel: c.shortLabel,
        label: c.label,
        count: stats?.byStatus[c.value],
      })),
    [stats],
  );

  // /investigate v0.61 fix Bug 2 — bulk integration mirror Cases pattern.
  const selection = useBulkSelection<IncidentRow>({
    rowKey: 'id',
    pageRows: rows,
    totalCountMatchingFilter: totalCount,
  });
  const wordBatch = useWordBatchExport({ entity: 'incidents' });
  const adapter = useMemo(
    () =>
      buildIncidentsAdapter({
        enableDelete: true,
        onExportWord: wordBatch.setIds,
      }),
    [wordBatch.setIds],
  );
  const selectionClearRef = useRef(selection.clear);
  selectionClearRef.current = selection.clear;
  useEffect(() => {
    // Đổi bộ lọc (gồm thẻ) → bỏ chọn, tránh thao tác hàng loạt lên các dòng không còn hiển thị.
    selectionClearRef.current();
  }, [statusFilter, phaseFilter, page, baseQueryKey]);
  const [transientBanner, setTransientBanner] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const handleBulkSuccess = useCallback(
    (result: BulkResult | void, action: BulkAction<IncidentRow>) => {
      if (action.key === 'export') {
        setTransientBanner({ kind: 'success', text: 'Đã xuất Excel' });
        return;
      }
      if (action.key === 'export-word') return;
      if (result && typeof result === 'object') {
        const { succeeded, skipped, failed } = result;
        const parts: string[] = [];
        if (succeeded?.length)
          parts.push(`Đã xử lý ${succeeded.length} vụ việc`);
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
    (err: unknown, action: BulkAction<IncidentRow>) => {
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

  const baseColumns: ColumnDef<IncidentRow>[] = useMemo(
    () => [
      // BỀ RỘNG CỘT LẤY TỪ SỐ ĐO DỮ LIỆU THẬT (bản chạy thật, 25/08/2026) — không đoán.
      //   Tóm tắt nội dung  855 / 1776  → 30rem, cột rộng nhất
      //   Kết quả xử lý                 → 16rem
      //   Tên cá nhân…      855 / 1776  → 14rem  ← xem cảnh báo dưới
      //
      // CẢNH BÁO DỮ LIỆU: 4.598/4.716 vụ việc (97,5%) có ô "Tên" TRÙNG Y HỆT ô "Tóm tắt" —
      // di trú hệ cũ đổ mô tả vào cả hai cột. Vì vậy bề rộng cột Tên đặt theo NGHĨA của nó
      // (tên người / cơ quan) chứ không theo độ dài đang có; đặt theo độ dài đang có là hợp
      // thức hoá một lỗi dữ liệu và tốn thêm 30rem để hiện lại đúng thứ cột bên cạnh đã hiện.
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
            registry={incidentsRowActions}
            row={{
              id: r.id,
              status: r.status as unknown as string,
              name: r.name,
              updatedAt: r.updatedAt,
            }}
            ctx={{
              ...actionCtx,
              perms: {
                ...actionCtx.perms,
                canEdit:
                  actionCtx.perms.canEdit === true && r.quyenGhi !== false,
                canDelete:
                  actionCtx.perms.canDelete === true && r.quyenGhi !== false,
              },
            }}
            tieuDe={`Vụ việc ${r.name}`}
          />
        ),
      },
      // Các cột nội dung giữ NGUYÊN thứ tự hệ cũ — chỉ riêng Thao tác đứng trước chúng.

      {
        key: 'code',
        header: 'STT',
        timKiem: ['stt', 'sttCu'],
        width: '6rem',
        // Anh yêu cầu 27/08/2026: bấm tiêu đề cột STT để đổi chiều sắp xếp, như cột ngày.
        // Máy chủ sắp trên cột số `sttSort`; tên khoá gửi đi vẫn là `stt`.
        sortKey: 'stt',
        render: (r) => (
          <span className="font-mono text-xs text-slate-700">
            {formatHoSoCode(r.code)}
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

      {
        // Cột thứ ba của danh sách hệ cũ, HIỆN MẶC ĐỊNH. Đọc mã nguồn màn
        // `/doi-1/vu-viec-da-phan-loai` ngày 27/08/2026 — đúng màn "Vụ việc" trong menu "Phân
        // loại đơn, vụ việc, vụ án": cả ba màn của menu ấy đều khai cột này. (Màn `/VuViec`
        // riêng thì không có, nhưng đó là màn khác.) Dữ liệu nằm sẵn ở `chuyenTuDonVi` —
        // 3.454 hồ sơ; mất cột là cán bộ phải mở từng hồ sơ mới biết hồ sơ từ đâu tới.
        key: 'chuyenTuDonVi',
        header: 'Nguồn đơn/Đơn vị giao',
        timKiem: 'nguonDon',
        width: '10rem',
        optional: 'show',
        render: (r) => (
          <span className="text-slate-700">{r.chuyenTuDonVi || '—'}</span>
        ),
      },

      {
        key: 'name',
        header: 'Tên cá nhân, cơ quan, tổ chức cung cấp, bị hại',
        timKiem: 'nguoiGui',
        width: '11rem',
        optional: 'show',
        // Đọc `benVu` — cột giữ `ten_ca_nhan_co_quan_to_chuc_cung_cap` của hệ cũ, và là cột
        // mà ô cùng nhãn trên form ghi vào. `doiTuongCaNhan` là ĐỐI TƯỢNG BỊ TỐ GIÁC
        // (`nghi_van_doi_tuong`) — người khác hẳn: khớp bản gốc 0%, trong khi `benVu` khớp
        // 4.265/4.265. Bỏ luôn dự phòng `|| r.name`: rơi về tên vụ việc là bịa dữ liệu vào
        // một ô mà hệ cũ để trống.
        render: (r) => (
          <span className="font-medium text-slate-800">{r.benVu || '—'}</span>
        ),
      },

      {
        key: 'description',
        header: 'Tóm tắt nội dung',
        timKiem: 'tomTat',
        width: '22rem',
        optional: 'show',
        render: (r) => <SummaryCell value={r.description} />,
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
        key: 'ketQuaXuLy',
        header: 'Kết quả xử lý, giải quyết khác',
        timKiem: 'ketQuaXuLyKhac',
        width: '11rem',
        optional: 'show',
        render: (r) => (
          <OSuaNhanh
            giaTri={r.ketQuaXuLy}
            nhanThem="Nhập kết quả"
            moTa={`kết quả xử lý vụ việc ${r.code}`}
            chiXem={!canEdit('incidents') || r.quyenGhi === false}
            onSua={() =>
              setResultModal({
                id: r.id,
                code: r.code,
                value: r.ketQuaXuLy ?? '',
                updatedAt: r.updatedAt ?? '',
              })
            }
            testId={`o-ket-qua-${r.id}`}
          />
        ),
      },

      {
        key: 'canBoNhap',
        header: 'Người nhập',
        timKiem: 'nguoiNhap',
        width: '8rem',
        optional: 'show',
        render: (r) =>
          r.canBoNhap
            ? `${r.canBoNhap.lastName ?? ''} ${r.canBoNhap.firstName ?? ''}`.trim() ||
              (r.canBoNhap.username ?? '—')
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
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium ${INCIDENT_STATUS_BADGE[r.status]}`}
          >
            {getIncidentStatusIcon(r.status)}
            {INCIDENT_STATUS_LABEL[r.status]}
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
        key: 'deadline',
        header: 'Hạn xử lý',
        timKiem: 'hanXuLy',
        width: '8rem',
        optional: 'hide',
        sortKey: 'deadline',
        render: (r) => (
          <DateCell
            value={r.deadline}
            quaHan={!!r.deadline && isOverdue(r.deadline)}
          />
        ),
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
        key: 'ngayTiepNhanNguonTin',
        header: 'Ngày tiếp nhận nguồn tin',
        timKiem: 'ngayTiepNhanNguonTin',
        width: '8rem',
        optional: 'hide',
        render: (r) => <DateCell value={r.ngayTiepNhanNguonTin} />,
      },
      {
        key: 'ngayQDPhanCongNguonTin',
        header: 'Ngày QĐ phân công nguồn tin',
        timKiem: 'ngayQDPhanCongNguonTin',
        width: '8rem',
        optional: 'hide',
        render: (r) => <DateCell value={r.ngayQDPhanCongNguonTin} />,
      },
      {
        key: 'ngayGiaoDonViGiaiQuyet',
        header: 'Ngày giao đơn vị giải quyết',
        timKiem: 'ngayGiaoDonViGiaiQuyet',
        width: '8rem',
        optional: 'hide',
        render: (r) => <DateCell value={r.ngayGiaoDonViGiaiQuyet} />,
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
        key: 'ngayPhieuChuyen',
        header: 'Ngày phiếu chuyển',
        timKiem: 'ngayPhieuChuyen',
        width: '7rem',
        optional: 'hide',
        render: (r) => <DateCell value={r.ngayPhieuChuyen} />,
      },
      {
        key: 'ngayCapCccd',
        header: 'Ngày cấp CCCD',
        timKiem: 'ngayCapCCCD',
        width: '7rem',
        optional: 'hide',
        render: (r) => <DateCell value={r.ngayCapCccd} />,
      },
      // AC-26: ẩn sẵn như các cột ngày trên; cán bộ bật khi cần nhìn phân loại của kết quả lọc.
      {
        key: 'ngayXayRa',
        header: 'Ngày tội phạm xảy ra',
        timKiem: 'ngayXayRa',
        width: '7rem',
        optional: 'hide',
        render: (r) => <DateCell value={r.ngayXayRa} />,
      },
      {
        key: 'capDoToiPham',
        header: 'Phân loại tội phạm',
        timKiem: 'capDoToiPham',
        width: '9rem',
        optional: 'hide',
        render: (r) =>
          r.capDoToiPham
            ? (CAP_DO_TOI_PHAM_LABEL[r.capDoToiPham as CapDoToiPham] ?? r.capDoToiPham)
            : '—',
      },
    ],
    [actionCtx, canEdit],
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
  } = useBoCucCot('incidents', columns);
  const [matDo, datMatDo] = useMatDoDong('incidents');
  // Gợi ý của ô thẻ = cột đang hiện, đúng thứ tự; ẩn cột là cột ấy rời khỏi gợi ý.
  const truongTimKiem = useMemo(
    () => truongGoiY(visibleColumns, TIM_KIEM_VU_VIEC),
    [visibleColumns],
  );

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const handleStatusChange = useCallback(
    (value: string | null) => {
      // Chip và thẻ/tab giai đoạn loại trừ nhau. Backend cho `phase` thắng `status`, nên
      // để cả hai cùng bật thì chip sáng mà danh sách không lọc theo nó — giao diện nói dối.
      url.setParams({ status: value, phase: null, page: '1' });
    },
    [url],
  );

  const handlePhaseChange = useCallback(
    (value: IncidentPhase | null) => {
      // history push để nút Back quay lại được giai đoạn trước (thẻ thống kê cũng gọi hàm này).
      url.setParams(
        { phase: value, status: null, page: '1' },
        { history: 'push' },
      );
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
    url.clearAll();
  }, [url, listFilters]);

  const appliedFilterCount = Object.values(appliedFilters).filter(
    (v) => v && v !== '',
  ).length;
  const activeFilterCount =
    (statusFilter ? 1 : 0) +
    (phaseFilter ? 1 : 0) +
    (theBat ? timKiem.the.length : searchQuery ? 1 : 0) +
    appliedFilterCount;

  return (
    <ListPageShell>
      <ListPageShell.Header
        icon={FileSearch}
        title={
          view === 'intake'
            ? 'Tiếp nhận / Phân loại vụ việc'
            : 'Danh sách vụ việc'
        }
        subtitle="Nguồn tin tội phạm (Đ.144 BLTTHS) — tiếp nhận, xác minh, kết quả"
        actions={
          <button
            type="button"
            onClick={() =>
              navigate(
                view === 'intake' ? '/vu-viec/tiep-nhan/new' : '/incidents/new',
              )
            }
            className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING} flex items-center gap-2`}
          >
            <Plus className="w-4 h-4" />
            <span>Tạo mới</span>
            <ShortcutHint action="newRecord" className="ml-1" />
          </button>
        }
      />
      {appliedFilters.historyStatus && (
        <p
          role="status"
          className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
        >
          Kết quả chỉ gồm nghiệp vụ có lịch sử được ghi nhận trong phạm vi được
          xem. Lịch sử hồ sơ cũ chưa xác minh hoặc thiếu sự kiện không chứng
          minh nghiệp vụ chưa từng xảy ra.
        </p>
      )}
      <StatsCardsStrip
        cards={buildIncidentsCards(stats)}
        loading={stats == null}
        periodLabel={
          stats?.ky
            ? nhanKyApDung(
                stats.ky,
                appliedFilters.fromDateRange,
                appliedFilters.toDateRange,
              )
            : null
        }
        activeValue={phaseFilter ?? (statusFilter ? OTHER_FILTER_ACTIVE : null)}
        onCardSelect={(v) => handlePhaseChange(v as IncidentPhase | null)}
      />
      <ListPageShell.StatusChips
        options={chipOptions}
        activeValue={statusFilter}
        onChange={handleStatusChange}
        totalCount={stats?.total}
        countsLoading={stats == null}
        groupActive={phaseFilter != null}
      />
      <ListPageShell.Toolbar
        searchValue={searchQuery}
        onSearchChange={handleSearchChange}
        searchSlot={
          theBat ? (
            <OTimKiemThe
              the={timKiem.the}
              truong={truongTimKiem}
              khai={TIM_KIEM_VU_VIEC}
              giaTriChon={GIA_TRI_CHON_VU_VIEC}
              onThem={timKiem.them}
              onBoThe={timKiem.boThe}
              onBoGiaTri={timKiem.boGiaTri}
              placeholder="Tìm trong mọi cột — gõ rồi chọn cột (phím /)"
            />
          ) : undefined
        }
        searchPlaceholder="Tìm kiếm theo mã, tên, đối tượng..."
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
        <Filters<IncidentFilterValue>
          registry={incidentsListFilters}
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
                <span
                  className="text-xs text-slate-500"
                  data-testid="so-dong-khop-bo-loc"
                >
                  {totalCount.toLocaleString('vi-VN')} dòng khớp bộ lọc
                </span>
              )}
              <NutXuatTheoBoLoc
                duongDan="/incidents/export/danh-sach"
                thamSo={{
                  ...baseQueryParams,
                  ...(statusFilter && { status: statusFilter }),
                  ...(phaseFilter && { phase: phaseFilter }),
                  ...sort.params,
                  ...(alertClock && { alertAsOf: alertClock }),
                }}
                // The export has no alert column: asking for it is a 400.
                cot={exportableColumnKeys(visibleColumns.map((c) => c.key).filter((k) => k !== 'actions'))}
                tong={tableState === 'loading' ? null : totalCount}
                hasUnappliedChanges={listFilters.hasUnappliedChanges}
                onApply={listFilters.apply}
                tenDuPhong="danh-sach-vu-viec.xlsx"
                nhanRieng="Xuất Excel (đang xem)"
              />
              {hasPermission('incidents', 'view') && (
                <NutXuatTheoBoLoc
                  duongDan="/incidents/export/day-du"
                  thamSo={{
                    ...baseQueryParams,
                    ...(statusFilter && { status: statusFilter }),
                    ...(phaseFilter && { phase: phaseFilter }),
                    ...sort.params,
                    ...(alertClock && { alertAsOf: alertClock }),
                  }}
                  cot={[]}
                  boQuaCot
                  tong={tableState === 'loading' ? null : totalCount}
                  hasUnappliedChanges={listFilters.hasUnappliedChanges}
                  onApply={listFilters.apply}
                  tenDuPhong="vu-viec-day-du.xlsx"
                  nhanRieng={fullExportMessages.label}
                  testId="btn-xuat-day-du"
                  goiY={fullExportMessages.hint}
                />
              )}
            </>
          }
          dynamicOptions={{
            canBoNhapId: [
              { value: '', label: 'Tất cả' },
              ...(officerOptions ?? []),
            ],
          }}
        >
          <DateRangePresets
            onPick={(khoang) => {
              // Ghi vào ĐÚNG hai ô ngày của mặt lọc này — không tạo trạng thái thứ hai.
              listFilters.setField('fromDateRange', khoang.fromDate);
              listFilters.setField('toDateRange', khoang.toDate);
            }}
          />
        </Filters>
      </ListPageShell.Toolbar>
      {transientBanner && (
        <div
          data-testid="incidents-bulk-banner"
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
      <ListPageShell.Table<IncidentRow>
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
        columns={visibleColumns}
        data={rows}
        rowKey={(r) => r.id}
        title={
          view === 'intake'
            ? 'Tiếp nhận / Phân loại vụ việc'
            : 'Danh sách vụ việc'
        }
        sectionTitle="Danh sách vụ việc"
        totalCount={totalCount}
        error={error}
        emptyState={{
          title: 'Chưa có vụ việc nào',
          description: 'Tạo vụ việc đầu tiên để bắt đầu xác minh nguồn tin.',
          actionLabel: 'Tạo vụ việc mới',
          onAction: () =>
            navigate(
              view === 'intake' ? '/vu-viec/tiep-nhan/new' : '/incidents/new',
            ),
        }}
        emptyFilteredState={{
          onClearFilters: handleResetFilters,
          chiTiet:
            timKiem.the.length > 0 ? (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-sm text-slate-600">
                <span>Không tìm thấy với:</span>
                <DanhSachThe
                  the={timKiem.the}
                  khai={TIM_KIEM_VU_VIEC}
                  giaTriChon={GIA_TRI_CHON_VU_VIEC}
                  onBoThe={timKiem.boThe}
                />
              </div>
            ) : undefined,
        }}
        onRowClick={bamDong.onRowClick}
        onRowDoubleClick={bamDong.onRowDoubleClick}
        rowHref={bamDong.rowHref}
        getRowClassName={(r) =>
          isOverdue(r.deadline) ? OVERDUE_ROW_HIGHLIGHT : ''
        }
        bulkSelection={selection}
        bulkRowsLabel="vụ việc"
        bulkRowLabel={(r) => `vụ việc ${r.code}`}
      />
      <ListPageShell.Pagination
        page={page}
        totalPages={totalPages}
        totalCount={totalCount}
        onPageChange={handlePageChange}
      />
      <BulkActionBar
        selection={selection}
        adapter={adapter}
        pageRows={rows}
        onSuccess={handleBulkSuccess}
        onError={handleBulkError}
      />
      {resultModal && (
        <IncidentResultModal
          incidentId={resultModal.id}
          code={resultModal.code}
          value={resultModal.value}
          updatedAt={resultModal.updatedAt}
          onClose={() => setResultModal(null)}
          onSaved={() => setRefetchCounter((value) => value + 1)}
        />
      )}
      {wordBatch.ids && (
        <BatchExportDocumentsModal
          entity="incidents"
          entityIds={wordBatch.ids}
          onClose={() => wordBatch.setIds(null)}
          onConfirm={wordBatch.confirm}
        />
      )}
      {wordBatch.status && (
        <div role="status" className="sr-only">
          {wordBatch.status.text}
        </div>
      )}
    </ListPageShell>
  );
}

export default IncidentListPageShell;
