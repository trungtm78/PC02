import { useState, useEffect, useCallback, useMemo } from "react";
import { api } from "@/lib/api";
import { extractApiError } from "@/lib/api-errors";
import { LoadErrorBanner } from "@/components/shared/LoadErrorBanner";
import { soLieuHienThi } from "@/lib/soLieuHienThi";
import { auditLogToEntry, formatAuditValue, type ActionType, type LogEntry } from "./activity-log-entry";
import { getFieldLabel } from "@/shared/enums/audit-field-labels";
import { getAuditActionLabel, getAuditSubjectLabel } from "@/shared/enums/audit-action-labels";
import { today, formatVNDateTime } from "../../lib/dates";
import { ListPageShell, OTimKiemThe, DanhSachThe, useListPageUrlState, useTheTimKiem } from "@/components/shared/ListPageShell";
import { useFeatureBatMacDinh } from "@/lib/features/useFeature";
import { TIM_KIEM_NHAT_KY } from "@/shared/tim-kiem/generated";

/** Khai nhat-ky không có cột kiểu chọn — hằng số ngoài component để không đổi tham chiếu mỗi lượt vẽ. */
const GIA_TRI_CHON_NHAT_KY = {};
import {
  Search,
  Download,
  RotateCcw,
  Filter,
  ChevronDown,
  ChevronUp,
  Calendar,
  User,
  X,
  FileText,
  Eye,
  Activity,
  Clock,

  Plus,
  Edit,
  Trash2,
  Send,
  CheckCircle,
  Copy,
  Info,
} from "lucide-react";

/** Rows on one page. */
const PAGE_SIZE = 50;
const NO_FILTERS: FilterData = { quickSearch: "", fromDate: "", toDate: "", user: "", action: "", subject: "" };

/** What the server answered, and to which question: an answer to another question means the list is still loading. */
interface Answer {
  asked: string;
  rows: LogEntry[];
  total: number;
  error: string;
}

/** The codes of a filter with their words, in the order of the words. */
const choices = (codes: readonly string[], label: (code: string) => string) =>
  codes.map((code) => ({ code, label: label(code) })).sort((x, y) => x.label.localeCompare(y.label, "vi"));

interface FilterData {
  quickSearch: string;
  fromDate: string;
  toDate: string;
  user: string;
  /** Code of the action, as the server stores it. */
  action: string;
  /** Code of the kind of object. */
  subject: string;
}

export default function ActivityLogPage() {
  const [showAdvancedFilter, setShowAdvancedFilter] = useState(false);
  const [showDetailDrawer, setShowDetailDrawer] = useState(false);
  const [selectedLog, setSelectedLog] = useState<LogEntry | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [todayCount, setTodayCount] = useState<number | null>(null);
  const [actionCodes, setActionCodes] = useState<string[]>([]);
  const [subjectCodes, setSubjectCodes] = useState<string[]>([]);
  /** Counts the presses of "Làm mới": the same question, asked again. */
  const [round, setRound] = useState(0);
  const [filters, setFilters] = useState<FilterData>(NO_FILTERS);
  /** The name being typed; it becomes a filter with Enter or on leaving the box. */
  const [typedUser, setTypedUser] = useState("");

  // The page lives in the address (`activityLog_page`); a new search tag drops it, and so does every filter below.
  const { getNumberParam, setParam } = useListPageUrlState("activityLog");
  const page = Math.max(1, getNumberParam("page", 1));
  const goToPage = useCallback((n: number) => setParam("page", n > 1 ? String(n) : null), [setParam]);
  const changeFilters = (change: Partial<FilterData>) => {
    setFilters((prev) => ({ ...prev, ...change }));
    goToPage(1);
  };

  // Ô tìm dạng thẻ — tìm ở MÁY CHỦ (bỏ dấu, chọn cột; "*" ra cả tên người thực hiện). Thẻ trên URL
  // `activityLog_tk`. Cờ tắt → ô chữ cũ.
  const theBat = useFeatureBatMacDinh("TIM_KIEM_THE");
  const timKiem = useTheTimKiem({
    prefix: "activityLog",
    khai: TIM_KIEM_NHAT_KY,
    giaTriChon: GIA_TRI_CHON_NHAT_KY,
    bat: theBat,
  });
  // Khoá theo GIÁ TRỊ: `tkGui` đổi tham chiếu mỗi lần URL đổi.
  const tkKey = JSON.stringify(timKiem.tkGui);

  /** The filters, the same for the list and for the exported file. */
  const filterParams = useMemo(() => {
    const params = new URLSearchParams();
    if (filters.fromDate) params.set("dateFrom", filters.fromDate);
    if (filters.toDate) params.set("dateTo", filters.toDate);
    if (filters.action) params.set("action", filters.action);
    if (filters.subject) params.set("subject", filters.subject);
    if (theBat) for (const t of JSON.parse(tkKey) as string[]) params.append("tk", t);
    else if (filters.quickSearch) params.set("search", filters.quickSearch);
    if (filters.user) params.append("tk", `nguoiThucHien~${filters.user}`);
    return params.toString();
  }, [theBat, tkKey, filters]);

  // The figures and the choices that do not depend on the filters. One that fails leaves "—", or a list to type in.
  useEffect(() => {
    let current = true;
    const day = today();
    api
      .get(`/audit-logs?limit=1&dateFrom=${day}&dateTo=${day}`)
      .then((res) => {
        if (current) setTodayCount(typeof res.data?.total === "number" ? res.data.total : null);
      })
      .catch(() => {
        if (current) setTodayCount(null);
      });
    return () => {
      current = false;
    };
  }, [round]);
  useEffect(() => {
    let current = true;
    const load = (path: string, set: (codes: string[]) => void) =>
      api
        .get(path)
        .then((res) => {
          if (current && Array.isArray(res.data)) set(res.data);
        })
        .catch(() => undefined);
    void load("/audit-logs/actions", setActionCodes);
    void load("/audit-logs/subjects", setSubjectCodes);
    return () => {
      current = false;
    };
  }, []);

  const question = `limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}${filterParams ? `&${filterParams}` : ""}`;
  const asked = `${round}|${question}`;
  useEffect(() => {
    let current = true;
    api
      .get(`/audit-logs?${question}`)
      .then((res) => {
        if (!current) return;
        const data = res.data.data ?? res.data ?? [];
        const rows = Array.isArray(data) ? data.map(auditLogToEntry) : [];
        const total = typeof res.data.total === "number" ? res.data.total : rows.length;
        // The address asks for a page that is no longer there: the last one instead.
        if (rows.length === 0 && total > 0 && page > 1) goToPage(Math.ceil(total / PAGE_SIZE));
        else setAnswer({ asked, rows, total, error: "" });
      })
      .catch((e: unknown) => {
        if (!current) return;
        // KHÔNG biến "không hỏi được máy chủ" thành "không có gì cả": mảng rỗng làm mọi thẻ thống
        // kê ra số 0, và số 0 đọc như một câu trả lời. Giữ lỗi lại để giao diện nói ra.
        const error = extractApiError(e, "Không tải được dữ liệu. Vui lòng thử lại.").messages.join(", ");
        setAnswer({ asked, rows: [], total: 0, error });
      });
    return () => {
      current = false;
    };
  }, [asked, question, page, goToPage]);

  const loading = answer?.asked !== asked;
  const loadError = loading ? "" : (answer?.error ?? "");
  const rows = answer?.rows ?? [];
  const total = answer?.total ?? 0;
  /** No figure to show: nothing answered yet, or the question failed. */
  const unknown = answer === null || !!answer.error;

  // Đếm từ chính các bản ghi đang hiện (một trang), và nhãn nói đúng như vậy.
  const soLoaiThaoTac = new Set(rows.map((r) => r.actionLabel)).size;
  const soNguoi = new Set(rows.map((r) => r.user)).size;

  const handleResetFilters = () => {
    timKiem.xoaHet();
    setTypedUser("");
    changeFilters(NO_FILTERS);
    setRound((n) => n + 1);
  };

  const handleViewDetail = (log: LogEntry) => {
    setSelectedLog(log);
    setShowDetailDrawer(true);
  };

  const handleExport = async () => {
    // v0.29 fix: redirect to backend /audit-logs/export.csv endpoint —
    // backend đã sanitize formula injection (=/+/-/@/tab/CR), apply same filters,
    // cap 10k rows, audit-of-export, streaming. KHÔNG client-side generate (bypass sanitize).
    try {
      const res = await api.get(`/audit-logs/export.csv?${filterParams}`, {
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `NhatKy_${today()}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      alert('Không xuất được nhật ký. Vui lòng thử lại.');
    }
  };


  const getActionBadge = (actionType: ActionType, label: string) => {
    const styles = {
      create: "bg-green-100 text-green-800 border border-green-300",
      update: "bg-blue-100 text-blue-800 border border-blue-300",
      delete: "bg-red-100 text-red-800 border border-red-300",
      export: "bg-purple-100 text-purple-800 border border-purple-300",
      approve: "bg-emerald-100 text-emerald-800 border border-emerald-300",
      transfer: "bg-orange-100 text-orange-800 border border-orange-300",
      view: "bg-slate-100 text-slate-700 border border-slate-300",
    };

    const icons = {
      create: <Plus className="w-3 h-3" />,
      update: <Edit className="w-3 h-3" />,
      delete: <Trash2 className="w-3 h-3" />,
      export: <Download className="w-3 h-3" />,
      approve: <CheckCircle className="w-3 h-3" />,
      transfer: <Send className="w-3 h-3" />,
      view: <Eye className="w-3 h-3" />,
    };

  return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${styles[actionType]}`}
      >
        {icons[actionType]}
        {label}
      </span>
    );
  };

  const getObjectTypeBadge = (objectType: string) => {
    if (!objectType) return null;
    return (
      <span className="inline-flex items-center px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-xs">
        {objectType}
      </span>
    );
  };

  return (
    <div className="p-6 space-y-6">
      {/* Tiêu đề */}
      <div>
        <h1 className="text-2xl font-bold text-slate-800">Nhật ký nghiệp vụ</h1>
        <p className="text-slate-600 text-sm mt-1">
          Theo dõi và truy vết các thao tác trong hệ thống
        </p>
      </div>

      {/* Thống kê */}
      <LoadErrorBanner error={loadError} what="nhật ký hoạt động" data-testid="activity-log-load-error" />

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-600 mb-1">Tổng bản ghi</p>
              <p className="text-3xl font-bold text-slate-800">{soLieuHienThi(total, unknown)}</p>
            </div>
            <div className="w-12 h-12 bg-slate-100 rounded-lg flex items-center justify-center">
              <Activity className="w-6 h-6 text-slate-600" />
            </div>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-600 mb-1">Hôm nay</p>
              <p className="text-3xl font-bold text-blue-600">
                {soLieuHienThi(todayCount, unknown)}
              </p>
            </div>
            <div className="w-12 h-12 bg-blue-100 rounded-lg flex items-center justify-center">
              <Clock className="w-6 h-6 text-blue-600" />
            </div>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-600 mb-1">Người thực hiện (trang này)</p>
              <p className="text-3xl font-bold text-slate-800">{soLieuHienThi(soNguoi, unknown)}</p>
            </div>
            <div className="w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center">
              <User className="w-6 h-6 text-green-600" />
            </div>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-600 mb-1">Loại thao tác (trang này)</p>
              <p className="text-3xl font-bold text-slate-800">{soLieuHienThi(soLoaiThaoTac, unknown)}</p>
            </div>
            <div className="w-12 h-12 bg-purple-100 rounded-lg flex items-center justify-center">
              <FileText className="w-6 h-6 text-purple-600" />
            </div>
          </div>
        </div>
      </div>

      {/* Thanh hành động */}
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm text-slate-600" role="status" data-testid="activity-log-count">
          {loading ? (
            "Đang tải nhật ký..."
          ) : unknown ? null : (
            <>
              Hiển thị <span className="font-medium text-slate-800">{rows.length}</span> trên{" "}
              <span className="font-medium text-slate-800">{total.toLocaleString("vi-VN")}</span> bản ghi
            </>
          )}
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowAdvancedFilter(!showAdvancedFilter)}
            className={`flex items-center gap-2 px-4 py-2.5 border rounded-lg transition-colors ${
              showAdvancedFilter
                ? "bg-blue-50 border-blue-300 text-blue-700"
                : "border-slate-300 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Filter className="w-4 h-4" />
            Bộ lọc
            {showAdvancedFilter ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>

          <button
            onClick={handleExport}
            className="flex items-center gap-2 px-4 py-2.5 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
          >
            <Download className="w-4 h-4" />
            Xuất Excel
          </button>

          <button
            onClick={handleResetFilters}
            className="flex items-center gap-2 px-4 py-2.5 border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            Làm mới
          </button>
        </div>
      </div>

      {/* Tìm kiếm và bộ lọc */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 space-y-4">
        {/* Tìm kiếm nhanh */}
        {theBat ? (
          <OTimKiemThe
            the={timKiem.the}
            truong={TIM_KIEM_NHAT_KY}
            khai={TIM_KIEM_NHAT_KY}
            giaTriChon={GIA_TRI_CHON_NHAT_KY}
            onThem={timKiem.them}
            onBoThe={timKiem.boThe}
            onBoGiaTri={timKiem.boGiaTri}
            placeholder="Tìm trong mọi cột (gồm người thực hiện) — gõ rồi chọn cột (phím /)"
          />
        ) : (
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
            <input
              type="text"
              value={filters.quickSearch}
              onChange={(e) => changeFilters({ quickSearch: e.target.value })}
              placeholder="Tìm kiếm theo người thực hiện, đối tượng, mô tả..."
              className="w-full pl-10 pr-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
        )}

        {/* Bộ lọc nâng cao */}
        {showAdvancedFilter && (
          <div className="pt-4 border-t border-slate-200">
            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              {/* Từ ngày */}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Từ ngày</label>
                <div className="relative">
                  <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="date"
                    value={filters.fromDate}
                    onChange={(e) => changeFilters({ fromDate: e.target.value })}
                    className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Đến ngày */}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Đến ngày</label>
                <div className="relative">
                  <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="date"
                    value={filters.toDate}
                    onChange={(e) => changeFilters({ toDate: e.target.value })}
                    className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Người thực hiện */}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  Người thực hiện
                </label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    aria-label="Người thực hiện"
                    placeholder="Gõ tên rồi Enter"
                    value={typedUser}
                    onChange={(e) => setTypedUser(e.target.value)}
                    onBlur={() => typedUser.trim() !== filters.user && changeFilters({ user: typedUser.trim() })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") changeFilters({ user: typedUser.trim() });
                    }}
                    className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Loại thao tác */}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  Thao tác
                </label>
                <select
                  aria-label="Thao tác"
                  value={filters.action}
                  onChange={(e) => changeFilters({ action: e.target.value })}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                >
                  <option value="">Tất cả</option>
                  {choices(actionCodes, getAuditActionLabel).map(({ code, label }) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Đối tượng tác động */}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  Đối tượng tác động
                </label>
                <select
                  aria-label="Loại đối tượng"
                  value={filters.subject}
                  onChange={(e) => changeFilters({ subject: e.target.value })}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                >
                  <option value="">Tất cả</option>
                  {choices(subjectCodes, getAuditSubjectLabel).map(({ code, label }) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bảng dữ liệu */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50 border-b-2 border-slate-200">
              <tr>
                <th className="px-3 py-3 text-left text-xs font-bold text-slate-700 uppercase tracking-wider w-28 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                  Thao tác
                </th>
                <th className="px-4 py-3 text-left text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Thời gian
                </th>
                <th className="px-4 py-3 text-left text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Người thực hiện
                </th>
                <th className="px-4 py-3 text-left text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Loại thao tác
                </th>
                <th className="px-4 py-3 text-left text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Chi tiết thao tác
                </th>
                <th className="px-4 py-3 text-left text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Đối tượng tác động
                </th>
                <th className="px-4 py-3 text-left text-xs font-bold text-slate-700 uppercase tracking-wider">
                  IP
                </th>
              </tr>
            </thead>
            <tbody className={`divide-y divide-slate-200 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
              {rows.length === 0 && loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-16 text-center text-slate-500">
                    Đang tải nhật ký...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-16 text-center">
                    <Activity className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                    <p className="text-slate-500 font-medium">{loadError ? 'Chưa hỏi được máy chủ — xem thông báo phía trên' : 'Không tìm thấy bản ghi nào'}</p>
                    {!loadError && theBat && timKiem.the.length > 0 ? (
                      <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5 text-sm text-slate-600">
                        <span>Không tìm thấy với:</span>
                        <DanhSachThe
                          the={timKiem.the}
                          khai={TIM_KIEM_NHAT_KY}
                          giaTriChon={GIA_TRI_CHON_NHAT_KY}
                          onBoThe={timKiem.boThe}
                        />
                      </div>
                    ) : (
                      <p className="text-sm text-slate-400 mt-1">Thử điều chỉnh bộ lọc</p>
                    )}
                  </td>
                </tr>
              ) : (
                rows.map((log) => (
                  <tr
                    key={log.id}
                    onClick={() => handleViewDetail(log)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleViewDetail(log); } }}
                    tabIndex={0}
                    className="cursor-pointer hover:bg-blue-50 transition-colors"
                  >
                    <td
                      className="px-3 py-3 whitespace-nowrap sticky left-0 z-10 bg-white border-r border-slate-100"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        onClick={() => handleViewDetail(log)}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 text-blue-600 hover:bg-blue-50 rounded transition-colors text-xs font-medium"
                        title="Xem chi tiết"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Chi tiết
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        <span className="text-sm text-slate-700 font-mono">
                          {formatVNDateTime(log.timestamp)}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-slate-400" />
                          <span className="text-sm font-medium text-slate-800">{log.user}</span>
                        </div>
                        <p className="text-xs text-slate-500 pl-5">{log.userRole}</p>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {getActionBadge(log.actionType, log.actionLabel)}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-sm text-slate-700 line-clamp-2 max-w-md">
                        {log.description}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <div>
                        <div className="flex items-center gap-1.5 mb-1">
                          <FileText className="w-3.5 h-3.5 text-blue-600" />
                          <span className="text-sm font-bold text-blue-600">{log.objectId}</span>
                        </div>
                        {getObjectTypeBadge(log.objectType)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs font-mono text-slate-600">{log.ipAddress}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <ListPageShell className="">
          <ListPageShell.Pagination
            page={page}
            totalPages={Math.max(1, Math.ceil(total / PAGE_SIZE))}
            totalCount={total}
            onPageChange={goToPage}
          />
        </ListPageShell>
      </div>

      {/* Drawer chi tiết */}
      {showDetailDrawer && selectedLog && (
        <>
          {/* Overlay */}
          <div
            className="fixed inset-0 bg-black/50 z-40"
            onClick={() => setShowDetailDrawer(false)}
          />

          {/* Drawer */}
          <div className="fixed top-0 right-0 h-full w-full md:w-[600px] bg-white shadow-2xl z-50 flex flex-col">
            {/* Header */}
            <div className="p-6 border-b border-slate-200 flex-shrink-0">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-lg font-bold text-slate-800">Chi tiết nhật ký</h3>
                <button
                  onClick={() => setShowDetailDrawer(false)}
                  className="p-1 hover:bg-slate-100 rounded transition-colors"
                >
                  <X className="w-5 h-5 text-slate-500" />
                </button>
              </div>
              <p className="text-sm text-slate-600">ID: {selectedLog.id}</p>
            </div>

            {/* Content */}
            <div className="p-6 space-y-6 overflow-y-auto flex-1">
              {/* Thông tin cơ bản */}
              <div>
                <h4 className="text-sm font-bold text-slate-700 uppercase mb-3 flex items-center gap-2">
                  <Info className="w-4 h-4" />
                  Thông tin cơ bản
                </h4>
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <Clock className="w-4 h-4 text-slate-400 mt-0.5" />
                    <div className="flex-1">
                      <p className="text-xs text-slate-600">Thời gian</p>
                      <p className="text-sm font-medium text-slate-800 font-mono">
                        {formatVNDateTime(selectedLog.timestamp)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <User className="w-4 h-4 text-slate-400 mt-0.5" />
                    <div className="flex-1">
                      <p className="text-xs text-slate-600">Người thực hiện</p>
                      <p className="text-sm font-medium text-slate-800">{selectedLog.user}</p>
                      {selectedLog.userRole && <p className="text-xs text-slate-500">{selectedLog.userRole}</p>}
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <Activity className="w-4 h-4 text-slate-400 mt-0.5" />
                    <div className="flex-1">
                      <p className="text-xs text-slate-600">Loại thao tác</p>
                      <div className="mt-1">
                        {getActionBadge(selectedLog.actionType, selectedLog.actionLabel)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <FileText className="w-4 h-4 text-slate-400 mt-0.5" />
                    <div className="flex-1">
                      <p className="text-xs text-slate-600">Đối tượng tác động</p>
                      <p className="text-sm font-bold text-blue-600 mt-1">{selectedLog.objectId}</p>
                      <div className="mt-1">{getObjectTypeBadge(selectedLog.objectType)}</div>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <Copy className="w-4 h-4 text-slate-400 mt-0.5" />
                    <div className="flex-1">
                      <p className="text-xs text-slate-600">Địa chỉ IP</p>
                      <p className="text-sm font-mono text-slate-800">{selectedLog.ipAddress}</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Mô tả */}
              <div className="pt-4 border-t border-slate-200">
                <h4 className="text-sm font-bold text-slate-700 uppercase mb-3">Mô tả</h4>
                <p className="text-sm text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  {selectedLog.description}
                </p>
              </div>

              {/* Dữ liệu trước/sau */}
              {selectedLog.details && (selectedLog.details.before || selectedLog.details.after) && (
                <div className="pt-4 border-t border-slate-200">
                  <h4 className="text-sm font-bold text-slate-700 uppercase mb-3">Thay đổi dữ liệu</h4>
                  <div className="space-y-4">
                    {selectedLog.details.before && (
                      <div>
                        <p className="text-xs font-medium text-slate-600 mb-2">Trước:</p>
                        <pre className="text-xs bg-red-50 text-red-900 p-3 rounded border border-red-200 overflow-x-auto">
                          {JSON.stringify(selectedLog.details.before, null, 2)}
                        </pre>
                      </div>
                    )}

                    {selectedLog.details.after && (
                      <div>
                        <p className="text-xs font-medium text-slate-600 mb-2">Sau:</p>
                        <pre className="text-xs bg-green-50 text-green-900 p-3 rounded border border-green-200 overflow-x-auto">
                          {JSON.stringify(selectedLog.details.after, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* v0.30: Inline diff "Field: old → new" với border-l màu theo changeType.
                  Long values (>60 chars) → stacked layout (label trên, old/arrow/new dưới). */}
              {selectedLog.details?.changedFields && selectedLog.details.changedFields.length > 0 && (
                <div className="pt-4 border-t border-slate-200">
                  <h4 className="text-sm font-bold text-slate-700 uppercase mb-3">Trường thay đổi</h4>
                  <div>
                    {selectedLog.details.changedFields.map((cf, i) => {
                      const borderClass =
                        cf.changeType === 'added'
                          ? 'border-l-green-500 bg-green-50'
                          : cf.changeType === 'removed'
                          ? 'border-l-red-500 bg-red-50'
                          : 'border-l-amber-500 bg-amber-50';
                      const oldStr = formatAuditValue(cf.oldValue);
                      const newStr = formatAuditValue(cf.newValue);
                      const isLong = oldStr.length > 60 || newStr.length > 60;
                      const valueClass = 'break-words whitespace-pre-wrap';
                      const label = getFieldLabel(cf.field);
                      return (
                        <div
                          key={`${cf.field}-${i}`}
                          className={`border-l-4 ${borderClass} px-3 py-2 mb-2 rounded-r text-sm`}
                          data-testid={`changed-field-${cf.field}`}
                        >
                          <span className="font-medium text-slate-800">{label}</span>
                          {isLong ? (
                            <div className="mt-1 space-y-1">
                              {cf.changeType !== 'added' && (
                                <div className={`text-slate-500 line-through ${valueClass}`}>{oldStr}</div>
                              )}
                              {cf.changeType === 'modified' && <div className="text-slate-400">↓</div>}
                              {cf.changeType !== 'removed' && (
                                <div className={`text-slate-900 font-medium ${valueClass}`}>
                                  {cf.changeType === 'added' && '+ '}
                                  {newStr}
                                </div>
                              )}
                              {cf.changeType === 'removed' && (
                                <div className="text-red-700 text-xs italic">(đã xoá)</div>
                              )}
                            </div>
                          ) : (
                            <>
                              {': '}
                              {cf.changeType === 'added' ? (
                                <span className="text-green-700 font-medium">+ {newStr}</span>
                              ) : cf.changeType === 'removed' ? (
                                <>
                                  <span className="text-slate-500 line-through mr-2">{oldStr}</span>
                                  <span className="text-red-700 text-xs italic">(đã xoá)</span>
                                </>
                              ) : (
                                <>
                                  <span className="text-slate-500 line-through mr-2">{oldStr}</span>
                                  <span className="text-slate-400">→</span>
                                  <span className="text-slate-900 ml-2 font-medium">{newStr}</span>
                                </>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* v0.30: Legacy fallback — UPDATE rows pre-v0.30 KHÔNG có before/after.
                  Detect via `metadata.fields` key (old shape) hoặc `metadata.before`
                  partial subset. Show informative badge thay vì raw JSON dump.
                  v0.30.0.1: distinguish "legacy" vs "no-changes" (user clicked Save
                  without modifications) — second gets a friendlier message. */}
              {selectedLog.details?.changedFields !== undefined &&
                selectedLog.details.changedFields.length === 0 &&
                selectedLog.actionType === 'update' &&
                selectedLog.details.metadata?.fields !== undefined && (
                  <div className="pt-4 border-t border-slate-200">
                    <div
                      className="bg-slate-100 border border-slate-300 text-slate-600 px-4 py-3 rounded text-sm italic"
                      data-testid="legacy-audit-badge"
                    >
                      Bản ghi cũ (trước v0.30) — không có chi tiết thay đổi
                    </div>
                  </div>
                )}

              {/* v0.30.0.1: "No changes" — user saved form without modifying any field.
                  metadata is null (before/after were stripped by backend), changedFields=[].
                  NOT legacy. */}
              {selectedLog.details?.changedFields !== undefined &&
                selectedLog.details.changedFields.length === 0 &&
                selectedLog.actionType === 'update' &&
                !selectedLog.details.metadata && (
                  <div className="pt-4 border-t border-slate-200">
                    <div
                      className="bg-blue-50 border border-blue-200 text-blue-700 px-4 py-3 rounded text-sm italic"
                      data-testid="no-changes-badge"
                    >
                      Người dùng đã lưu nhưng không thay đổi giá trị nào.
                    </div>
                  </div>
                )}

              {/* Metadata (fallback raw JSON cho actions không phải before/after pair) */}
              {selectedLog.details?.metadata && Object.keys(selectedLog.details.metadata).length > 0 && (
                <div className="pt-4 border-t border-slate-200">
                  <h4 className="text-sm font-bold text-slate-700 uppercase mb-3">Thông tin bổ sung</h4>
                  <pre className="text-xs bg-blue-50 text-blue-900 p-3 rounded border border-blue-200 overflow-x-auto">
                    {JSON.stringify(selectedLog.details.metadata, null, 2)}
                  </pre>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-6 border-t border-slate-200 flex-shrink-0">
              <button
                onClick={() => setShowDetailDrawer(false)}
                className="w-full px-4 py-2 bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 transition-colors font-medium"
              >
                Đóng
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
