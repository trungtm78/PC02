/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";
import { extractApiError } from "@/lib/api-errors";
import { LoadErrorBanner } from "@/components/shared/LoadErrorBanner";
import { soLieuHienThi } from "@/lib/soLieuHienThi";
import { getRoleLabel } from "@/shared/enums/role-labels";
import { getAuditActionLabel } from "@/shared/enums/audit-action-labels";
import { getFieldLabel } from "@/shared/enums/audit-field-labels";
import { today, toDateInput, formatVNDateTime } from "../../lib/dates";
import { OTimKiemThe, DanhSachThe, useTheTimKiem } from "@/components/shared/ListPageShell";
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

type ActionType = "create" | "update" | "delete" | "export" | "approve" | "transfer" | "view";
type ObjectType =
  | "complaint"
  | "denunciation"
  | "case"
  | "document"
  | "user"
  | "suspensionEntry"
  | "discontinuationEntry"
  | "stayImport";

const OBJECT_TYPE_LABELS: Record<ObjectType, string> = {
  complaint: "Khiếu nại",
  denunciation: "Tố cáo",
  case: "Vụ án",
  document: "Tài liệu",
  user: "Người dùng",
  suspensionEntry: "Sổ tạm đình chỉ",
  discontinuationEntry: "Sổ đình chỉ",
  stayImport: "Lượt nhập sổ",
};

interface LogEntry {
  id: string;
  timestamp: string;
  user: string;
  userId: string;
  userRole: string;
  actionType: ActionType;
  actionLabel: string;
  objectType: ObjectType;
  objectId: string;
  objectLabel: string;
  description: string;
  ipAddress: string;
  details?: {
    before?: Record<string, any>;
    after?: Record<string, any>;
    metadata?: Record<string, any>;
    // v0.29: backend computeFieldDiff result attached to each row
    changedFields?: Array<{
      field: string;
      oldValue: unknown;
      newValue: unknown;
      changeType: 'added' | 'removed' | 'modified';
    }>;
  };
}

interface FilterData {
  quickSearch: string;
  fromDate: string;
  toDate: string;
  user: string;
  actionType: string;
  objectType: string;
}

// v0.30: Format an audit field value for human display in the inline diff.
// null/undefined → "—", string → as-is, Date string ISO → as-is, object → JSON.
export function formatAuditValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

// Map AuditLog from API to local LogEntry shape
export function auditLogToEntry(log: any): LogEntry {
  const actionMap: Record<string, ActionType> = {
    CASE_CREATED: "create",
    CASE_UPDATED: "update",
    CASE_DELETED: "delete",
    PETITION_CREATED: "create",
    PETITION_UPDATED: "update",
    PETITION_DELETED: "delete",
    INCIDENT_CREATED: "create",
    INCIDENT_UPDATED: "update",
    INCIDENT_DELETED: "delete",
    USER_LOGIN: "view",
    USER_LOGOUT: "view",
    DOCUMENT_UPLOADED: "create",
    DOCUMENT_DELETED: "delete",
    STAY_ENTRY_CREATED: "create",
    STAY_RECORD_CREATED_FROM_ENTRY: "create",
    STAY_ENTRY_UPDATED: "update",
    STAY_ENTRY_LIMITATION_ADJUSTED: "update",
    STAY_ENTRY_REVIEW_CORRECTED: "update",
    STAY_ENTRY_DELETED: "delete",
    STAY_ENTRY_DELETED_WITH_DATA: "delete",
    STAY_ENTRIES_EXPORTED: "export",
  };
  const objectTypeMap: Record<string, ObjectType> = {
    Case: "case",
    Petition: "complaint",
    Incident: "denunciation",
    Document: "document",
    User: "user",
    SuspensionEntry: "suspensionEntry",
    DiscontinuationEntry: "discontinuationEntry",
    StayImportBatch: "stayImport",
  };

  const action = log.action ?? "";
  const subject = log.subject ?? "";
  const userName = log.user
    ? `${log.user.firstName ?? ""} ${log.user.lastName ?? ""}`.trim() || log.user.username || log.user.email || ""
    : "Hệ thống";

  return {
    id: log.id,
    timestamp: log.createdAt ?? "",
    user: userName,
    userId: log.userId ?? "",
    userRole: getRoleLabel(log.user?.role?.name),
    actionType: actionMap[action] ?? "view",
    actionLabel: getAuditActionLabel(action),
    objectType: objectTypeMap[subject] ?? "case",
    objectId: log.subjectId ?? "",
    objectLabel: `${subject} ${log.subjectId?.slice(0, 8) ?? ""}`,
    description: getAuditActionLabel(action),
    ipAddress: log.ipAddress ?? "",
    details: (log.metadata || log.changedFields) ? {
      metadata: log.metadata,
      // v0.29: backend now attaches changedFields[] computed from before/after diff
      changedFields: log.changedFields,
    } : undefined,
  };
}

export default function ActivityLogPage() {
  const [showAdvancedFilter, setShowAdvancedFilter] = useState(false);
  const [showDetailDrawer, setShowDetailDrawer] = useState(false);
  const [selectedLog, setSelectedLog] = useState<LogEntry | null>(null);
  const [allData, setAllData] = useState<LogEntry[]>([]);
  const [loadError, setLoadError] = useState("");
  const [page] = useState(1);
  const PAGE_SIZE = 50;

  const [filters, setFilters] = useState<FilterData>({
    quickSearch: "",
    fromDate: "",
    toDate: "",
    user: "",
    actionType: "",
    objectType: "",
  });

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

  /** Tham số tìm chung cho danh sách và xuất CSV — xuất phải áp đúng thứ màn đang lọc. */
  const ganThamSoTim = useCallback(
    (params: URLSearchParams) => {
      if (theBat) {
        for (const t of JSON.parse(tkKey) as string[]) params.append("tk", t);
      } else if (filters.quickSearch) {
        params.set("search", filters.quickSearch);
      }
    },
    [theBat, tkKey, filters.quickSearch],
  );

  const fetchLogs = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String((page - 1) * PAGE_SIZE),
      });
      // v0.29: backend uses dateFrom/dateTo (ISO 8601) — fix mismatch with v0.28
      if (filters.fromDate) params.set("dateFrom", filters.fromDate);
      if (filters.toDate) params.set("dateTo", filters.toDate);
      if (filters.actionType) params.set("action", filters.actionType.toUpperCase());
      // Tìm ở máy chủ: thẻ (cờ bật) hoặc `search` cũ.
      ganThamSoTim(params);
      setLoadError("");
      const res = await api.get(`/audit-logs?${params}`);
      const data = res.data.data ?? res.data ?? [];
      setAllData(Array.isArray(data) ? data.map(auditLogToEntry) : []);
    } catch (e) {
      // KHÔNG biến "không hỏi được máy chủ" thành "không có gì cả": mảng rỗng làm mọi thẻ thống
      // kê ra số 0, và số 0 đọc như một câu trả lời. Giữ lỗi lại để giao diện nói ra.
      setAllData([]);
      setLoadError(extractApiError(e, "Không tải được dữ liệu. Vui lòng thử lại.").messages.join(", "));
    }
  }, [page, filters.fromDate, filters.toDate, filters.actionType, ganThamSoTim]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  // Lọc trên trang đã tải chỉ còn cho hai ô chọn nâng cao (người/loại đối tượng). Ô tìm KHÔNG lọc lại
  // ở đây: máy chủ đã tìm (bỏ dấu, gồm tên người) — lọc lại theo chữ có dấu từng giấu đúng dòng máy
  // chủ trả về (gõ "nguyen" không ra "Nguyễn").
  const filteredData = allData.filter((log) => {
    if (filters.user && log.user !== filters.user) return false;
    if (filters.objectType && log.objectType !== filters.objectType) return false;
    return true;
  });

  // Số 7 ở đây từng là hằng số viết thẳng trong JSX — nó không đổi dù dữ liệu có gì.
  // Đếm từ chính các bản ghi đang hiện thì con số mới nói đúng thứ nó xưng.
  const soLoaiThaoTac = new Set(filteredData.map((r) => r.actionType)).size;

  const handleResetFilters = () => {
    timKiem.xoaHet();
    setFilters({
      quickSearch: "",
      fromDate: "",
      toDate: "",
      user: "",
      actionType: "",
      objectType: "",
    });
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
      const params = new URLSearchParams();
      if (filters.fromDate) params.set('dateFrom', filters.fromDate);
      if (filters.toDate) params.set('dateTo', filters.toDate);
      if (filters.actionType) params.set('action', filters.actionType.toUpperCase());
      ganThamSoTim(params);

      const res = await api.get(`/audit-logs/export.csv?${params}`, {
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `NhatKy_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      alert('Không thể xuất audit log. Vui lòng thử lại.');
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

  const getObjectTypeBadge = (objectType: ObjectType) => {
    return (
      <span className="inline-flex items-center px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-xs">
        {OBJECT_TYPE_LABELS[objectType]}
      </span>
    );
  };

  // Unique users for filter (client-side from loaded data)
  const uniqueUsers = Array.from(new Set(allData.map((log) => log.user)));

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
              <p className="text-3xl font-bold text-slate-800">{soLieuHienThi(filteredData.length, !!loadError)}</p>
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
                {soLieuHienThi(
                  allData.filter((log) => toDateInput(log.timestamp) === today()).length,
                  !!loadError,
                )}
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
              <p className="text-sm text-slate-600 mb-1">Người dùng</p>
              <p className="text-3xl font-bold text-slate-800">{soLieuHienThi(uniqueUsers.length, !!loadError)}</p>
            </div>
            <div className="w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center">
              <User className="w-6 h-6 text-green-600" />
            </div>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-600 mb-1">Loại thao tác</p>
              <p className="text-3xl font-bold text-slate-800">{soLieuHienThi(soLoaiThaoTac, !!loadError)}</p>
            </div>
            <div className="w-12 h-12 bg-purple-100 rounded-lg flex items-center justify-center">
              <FileText className="w-6 h-6 text-purple-600" />
            </div>
          </div>
        </div>
      </div>

      {/* Thanh hành động */}
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm text-slate-600">
          Hiển thị <span className="font-medium text-slate-800">{filteredData.length}</span> bản ghi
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
              onChange={(e) => setFilters({ ...filters, quickSearch: e.target.value })}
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
                    onChange={(e) => setFilters({ ...filters, fromDate: e.target.value })}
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
                    onChange={(e) => setFilters({ ...filters, toDate: e.target.value })}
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
                  <select
                    value={filters.user}
                    onChange={(e) => setFilters({ ...filters, user: e.target.value })}
                    className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                  >
                    <option value="">Tất cả</option>
                    {uniqueUsers.map((user) => (
                      <option key={user} value={user}>
                        {user}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Loại thao tác */}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  Loại thao tác
                </label>
                <select
                  value={filters.actionType}
                  onChange={(e) => setFilters({ ...filters, actionType: e.target.value })}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                >
                  <option value="">Tất cả</option>
                  <option value="create">Tạo mới</option>
                  <option value="update">Cập nhật</option>
                  <option value="delete">Xóa</option>
                  <option value="export">Xuất báo cáo</option>
                  <option value="approve">Phê duyệt</option>
                  <option value="transfer">Chuyển hồ sơ</option>
                  <option value="view">Xem</option>
                </select>
              </div>

              {/* Đối tượng tác động */}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  Đối tượng tác động
                </label>
                <select
                  value={filters.objectType}
                  onChange={(e) => setFilters({ ...filters, objectType: e.target.value })}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                >
                  <option value="">Tất cả</option>
                  {Object.entries(OBJECT_TYPE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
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
            <tbody className="divide-y divide-slate-200">
              {filteredData.length === 0 ? (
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
                filteredData.map((log) => (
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
                      <p className="text-xs text-slate-500">
                        {selectedLog.userRole} • ID: {selectedLog.userId}
                      </p>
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
                      <p className="text-xs text-slate-600 mt-0.5">{selectedLog.objectLabel}</p>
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
