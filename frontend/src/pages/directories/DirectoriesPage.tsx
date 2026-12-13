import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Database,
  FolderTree,
  Plus,
  Search,
  Edit2,
  Trash2,
  Check,
  CheckCircle2,
  XCircle,
  Loader2,
  X,
  Save,
  AlertTriangle,
  ChevronRight,
  Filter,
} from 'lucide-react';
import { api } from '@/lib/api';
import { LoadErrorBanner } from '@/components/shared/LoadErrorBanner';
import { soLieuHienThi } from '@/lib/soLieuHienThi';
import { extractApiError } from '@/lib/api-errors';
import { useDirectoryOptions } from '@/hooks/useDirectoryOptions';
import { usePermission } from '@/hooks/usePermission';
import { OTimKiemThe, DanhSachThe, useTheTimKiem } from '@/components/shared/ListPageShell';
import { useFeatureBatMacDinh } from '@/lib/features/useFeature';
import { TIM_KIEM_DANH_MUC } from '@/shared/tim-kiem/generated';
import { crimeDefaults } from '@/locales/crimeDefaults.vi';
import { stayDirectoryTypes } from '@/locales/stayDirectoryTypes.vi';
import { CrimeDefaultSeverityPanel } from './CrimeDefaultSeverityPanel';

// ─── Types ────────────────────────────────────────────────────────────────────

type Directory = {
  id: string;
  type: string;
  code: string;
  name: string;
  description: string | null;
  parentId: string | null;
  order: number;
  isActive: boolean;
  /**
   * Dữ liệu kèm theo, tuỳ loại danh mục. Với `DON_VI` mang cờ `choDuyet` và dấu vết nguồn
   * (nạp từ dữ liệu cũ hay cán bộ tự tạo trên ô tìm), để quản trị rà lại được.
   */
  metadata?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
};

type FormData = {
  type: string;
  code: string;
  name: string;
  description: string;
  parentId: string;
  order: number;
  isActive: boolean;
};

// Labels for all known directory types — unknown types fall back to their key
/**
 * A pseudo type of the type list: not a `Directory` type but the crime article master (`/crimes`), whose default gravity
 * is edited here (BR-22). Choosing it shows the crime panel instead of the directory table.
 */
const CRIME_ARTICLE_TYPE = 'CRIME_ARTICLE';

/** The type list with the crime article entry right after the `CRIME` directory type (or last when there is none). */
function withCrimeArticleType(types: string[]): string[] {
  const at = types.indexOf('CRIME');
  return at < 0 ? [...types, CRIME_ARTICLE_TYPE] : [...types.slice(0, at + 1), CRIME_ARTICLE_TYPE, ...types.slice(at + 1)];
}

const DIRECTORY_TYPE_LABELS: Record<string, string> = {
  WARD:               'Phường/Xã',
  PROVINCE:           'Tỉnh/Thành phố',
  DISTRICT:           'Quận/Huyện (cũ)',
  UNIT:               'Đơn vị công an',
  CRIME:              'Tội danh (BLHS)',
  [CRIME_ARTICLE_TYPE]: crimeDefaults.typeLabel,
  // The suspension / discontinuation register's three types.
  ...stayDirectoryTypes,
  INCIDENT_TYPE:      'Loại vụ việc',
  INCIDENT_LEVEL:     'Mức độ nghiêm trọng',
  CASE_CLASSIFICATION:'Phân loại vụ án',
  TDC_SOURCE:         'Nguồn tin TĐC',
  TDC_CASE_TYPE:      'Loại vụ TĐC',
  PROSECUTION_OFFICE: 'Viện kiểm sát',
  PRIORITY:           'Mức độ ưu tiên',
  PETITION_TYPE:      'Loại đơn thư',
  DOCUMENT_TYPE:      'Loại tài liệu',
  EVIDENCE_TYPE:      'Loại vật chứng',
  OCCUPATION:         'Ngành nghề',
  NATIONALITY:        'Quốc tịch',
  GENDER:             'Giới tính',
  AGE_GROUP:          'Nhóm tuổi',
  EDUCATION_LEVEL:    'Trình độ học vấn',
  ORG:                'Tổ chức/Đơn vị',
  DON_VI:             'Đơn vị',
  LOAI_THONG_TIN:     'Loại thông tin',
  NGUON_DON:          'Nguồn đơn/Đơn vị giao',
  // Legacy types still in DB
  LOCATION:           'Địa bàn (cũ)',
  STATUS:             'Trạng thái (cũ)',
};

const EMPTY_FORM: FormData = {
  type: 'CRIME',
  code: '',
  name: '',
  description: '',
  parentId: '',
  order: 0,
  isActive: true,
};

// ─── Component ────────────────────────────────────────────────────────────────

const PAGE_SIZE = 50;

/** Mã thẻ Trạng thái — đúng bảng `giaTriCot` của khai danh-muc (máy chủ đổi sang isActive). */
const GIA_TRI_CHON_DANH_MUC = {
  trangThai: [
    { value: 'active', label: 'Hoạt động' },
    { value: 'inactive', label: 'Vô hiệu' },
  ],
};

export default function DirectoriesPage() {
  const { canEdit } = usePermission();
  const canEditRow = canEdit('directories');
  const [activeType, setActiveType] = useState('CRIME');
  const [availableTypes, setAvailableTypes] = useState<string[]>([]);
  const [typesLoading, setTypesLoading] = useState(true);
  const [items, setItems] = useState<Directory[]>([]);
  const [total, setTotal] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  /**
   * Lọc nhóm CHỜ DUYỆT — mục nạp từ dữ liệu cũ mà đợt phân loại trước không xác nhận được có
   * phải tên đơn vị hay không, cộng mục cán bộ tự tạo trên ô tìm của form.
   *
   * Không có bộ lọc này thì ~1.263 mục chờ duyệt nằm lẫn trong danh mục chính và không có
   * đường nào tìm ra chúng để rà — tức là chúng sẽ không bao giờ được rà.
   */
  const [locChoDuyet, setLocChoDuyet] = useState<'all' | 'cho' | 'da'>('all');

  // Ô tìm dạng thẻ — tìm ở MÁY CHỦ (bỏ dấu, chọn cột). Thẻ trên URL `directories_tk`. Cờ tắt → ô chữ cũ.
  const theBat = useFeatureBatMacDinh('TIM_KIEM_THE');
  const timKiem = useTheTimKiem({
    prefix: 'directories',
    khai: TIM_KIEM_DANH_MUC,
    giaTriChon: GIA_TRI_CHON_DANH_MUC,
    bat: theBat,
  });
  // Khoá theo GIÁ TRỊ: `tkGui` đổi tham chiếu mỗi lần URL đổi.
  const tkKey = JSON.stringify(timKiem.tkGui);
  // Thẻ đổi → về trang đầu (trang cũ có thể vượt tổng số mục mới).
  useEffect(() => {
    setCurrentPage(1);
  }, [tkKey]);

  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState<Directory | null>(null);
  const [formData, setFormData] = useState<FormData>({ ...EMPTY_FORM, type: activeType });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletingItem, setDeletingItem] = useState<Directory | null>(null);

  // ─── Hierarchy drill-down (PROVINCE → WARD children) ───────────────────────
  const [drillParentId, setDrillParentId] = useState<string | null>(null);
  const [drillParentName, setDrillParentName] = useState<string>('');

  // ─── Form modal: parent selector state ────────────────────────────────────
  const [formParentType, setFormParentType] = useState<string>('');

  // ─── Filter: parent cascade state ─────────────────────────────────────────
  const [filterParentType, setFilterParentType] = useState<string>('');
  const [filterParentId, setFilterParentId] = useState<string>('');

  // ─── Load available types from API ─────────────────────────────────────────
  useEffect(() => {
    api.get('/directories/types')
      .then((res) => {
        const types: string[] = res.data ?? [];
        // Sort: priority types first, then alphabetical
        const priority = ['WARD', 'PROVINCE', 'CRIME', 'INCIDENT_TYPE', 'PETITION_TYPE', 'DON_VI', 'PRIORITY', 'UNIT'];
        const sorted = [
          ...priority.filter(t => types.includes(t)),
          ...types.filter(t => !priority.includes(t)).sort(),
        ];
        setAvailableTypes(withCrimeArticleType(sorted));
        if (sorted.length > 0 && !sorted.includes(activeType)) {
          setActiveType(sorted[0]);
        }
      })
      .catch(() => {
        // Fallback to static list if API unavailable
        setAvailableTypes(withCrimeArticleType(['CRIME', 'ORG', 'LOCATION', 'STATUS']));
      })
      .finally(() => setTypesLoading(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Parent options for form modal (loads when formParentType changes) ───────
  const { data: formParentOptions = [], isLoading: formParentLoading } =
    useDirectoryOptions(formParentType || undefined, { limit: 500, returnId: true });

  // ─── Parent options for filter cascade (loads when filterParentType changes) ─
  const { data: filterParentOptions = [] } =
    useDirectoryOptions(filterParentType || undefined, { limit: 500, returnId: true });

  // Map parentId → label for display in table
  const filterParentMap = useMemo(
    () => Object.fromEntries(filterParentOptions.map(o => [o.value, o.label])),
    [filterParentOptions],
  );

  // ─── Load data ─────────────────────────────────────────────────────────────

  /**
   * Mã lượt nạp — chỉ lượt MỚI NHẤT được phép ghi vào state.
   *
   * Đổi loại danh mục / gõ tìm kiếm nhanh thì nhiều lượt nạp chạy song song. Trước đây `catch`
   * im lặng nên một lượt cũ hỏng muộn là vô hại. Từ khi `catch` dọn dữ liệu và báo lỗi, lượt cũ
   * hỏng muộn sẽ XOÁ kết quả của lượt mới đã xong và bày lỗi cho một câu hỏi người dùng không
   * còn xem — tức bản vá tự tạo ra một cuộc đua.
   */
  const luotNap = useRef(0);

  const loadItems = useCallback(async () => {
    // The crime article panel loads its own data; there is no directory list to fetch for it.
    if (activeType === CRIME_ARTICLE_TYPE) return;
    const luot = ++luotNap.current;
    const conMoiNhat = () => luot === luotNap.current;
    setLoading(true);
    setLoadError("");
    try {
      const offset = (currentPage - 1) * PAGE_SIZE;
      const params: Record<string, string | number | string[]> = { type: activeType, limit: PAGE_SIZE, offset };
      // Cờ bật → chỉ gửi thẻ: `search` cũng quy về thẻ "*" ở máy chủ, gửi kèm là lọc hai lần.
      if (theBat) {
        const tk = JSON.parse(tkKey) as string[];
        if (tk.length) params.tk = tk;
      } else if (searchQuery) {
        params.search = searchQuery;
      }
      if (filterStatus !== 'all') params.isActive = filterStatus === 'active' ? 'true' : 'false';
      if (locChoDuyet !== 'all') params.choDuyet = locChoDuyet === 'cho' ? 'true' : 'false';
      if (drillParentId) params.parentId = drillParentId;
      else if (filterParentId) params.parentId = filterParentId;
      const res = await api.get('/directories', { params });
      if (!conMoiNhat()) return;
      setItems(res.data.data ?? []);
      setTotal(res.data.total ?? 0);
    } catch (e) {
      // "silently fail" ở đây nghĩa là màn hình khẳng định "0 mục" cho danh mục đang chọn —
      // một câu trả lời dứt khoát về thứ chưa hề hỏi được máy chủ.
      //
      // Dọn luôn dữ liệu cũ: giữ lại hàng của truy vấn TRƯỚC trong khi báo lỗi cho truy vấn SAU
      // là bày ra dữ liệu thuộc một câu hỏi khác — và cán bộ bấm sửa/xoá ngay trên đó được.
      if (!conMoiNhat()) return;
      setItems([]);
      setTotal(0);
      setLoadError(extractApiError(e, "Không tải được danh mục. Vui lòng thử lại.").messages.join(", "));
    } finally {
      if (conMoiNhat()) setLoading(false);
    }
  }, [activeType, searchQuery, filterStatus, locChoDuyet, currentPage, drillParentId, filterParentId, theBat, tkKey]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  // ─── Handlers ──────────────────────────────────────────────────────────────

  /**
   * Mục này có đang chờ duyệt không.
   *
   * Cờ nằm trong `metadata` chứ không phải cột riêng: bảng `Directory` dùng chung cho khoảng
   * 30 loại danh mục, thêm một cột chỉ một loại cần là bắt 29 loại kia mang theo.
   */
  const laChoDuyet = (item: Directory): boolean =>
    (item.metadata as Record<string, unknown> | null)?.choDuyet === true;

  /**
   * Duyệt một mục: bỏ cờ chờ duyệt và đưa về thứ tự bình thường để nó nổi lên trong ô tìm.
   *
   * Giữ nguyên phần còn lại của `metadata` (nguồn, nhóm, số hồ sơ) — người duyệt sau còn cần
   * biết mục này từ đâu ra.
   */
  const duyetMuc = async (item: Directory) => {
    const meta = { ...((item.metadata as Record<string, unknown> | null) ?? {}) };
    meta.choDuyet = false;
    meta.duyetLuc = new Date().toISOString();
    try {
      await api.patch(`/directories/${item.id}`, { metadata: meta, order: 0 });
      await loadItems();
    } catch (e) {
      setLoadError(extractApiError(e, "Không duyệt được mục này.").messages.join(", "));
    }
  };

  const handleOpenAdd = () => {
    setEditingItem(null);
    setFormData({ ...EMPTY_FORM, type: activeType });
    setFormParentType('');
    setFormError('');
    setShowModal(true);
  };

  const handleOpenEdit = (item: Directory) => {
    setEditingItem(item);
    setFormData({
      type: item.type,
      code: item.code,
      name: item.name,
      description: item.description ?? '',
      parentId: item.parentId ?? '',
      order: item.order,
      isActive: item.isActive,
    });
    // Pre-populate parent type selector if item has a parent
    if (item.parentId) {
      api.get(`/directories/${item.parentId}`)
        .then(res => setFormParentType(res.data?.type ?? ''))
        .catch(() => setFormParentType(''));
    } else {
      setFormParentType('');
    }
    setFormError('');
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!formData.code || !formData.name) {
      setFormError('Vui lòng điền Mã danh mục và Tên danh mục.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const payload = {
        type: formData.type,
        code: formData.code.toUpperCase(),
        name: formData.name,
        description: formData.description || undefined,
        parentId: formData.parentId || undefined,
        order: formData.order,
        isActive: formData.isActive,
      };
      if (editingItem) {
        await api.patch(`/directories/${editingItem.id}`, payload);
      } else {
        await api.post('/directories', payload);
      }
      setShowModal(false);
      void loadItems();
    } catch (err: unknown) {
      setFormError(extractApiError(err, 'Có lỗi xảy ra. Vui lòng thử lại.').messages.join(', '));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingItem) return;
    try {
      await api.delete(`/directories/${deletingItem.id}`);
      setShowDeleteConfirm(false);
      setDeletingItem(null);
      void loadItems();
    } catch (err: unknown) {
      alert(extractApiError(err, 'Không thể xóa danh mục.').message);
    }
  };

  const handleSeedSample = async () => {
    if (!window.confirm('Seed dữ liệu mẫu cho tất cả loại danh mục?')) return;
    try {
      await api.post('/directories/seed');
      void loadItems();
    } catch {
      alert('Lỗi khi seed dữ liệu.');
    }
  };

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <div data-testid="directories-page" className="p-6">
      {/* Page Header */}
      <div className="mb-6">
        <div className="flex items-center gap-2 text-sm text-slate-600 mb-2">
          <Database className="w-4 h-4" />
          <span>Hệ thống</span>
          <ChevronRight className="w-4 h-4" />
          <span className="text-slate-800 font-medium">Danh mục</span>
        </div>
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[#003973] mb-1">Quản lý danh mục</h1>
            <p className="text-slate-600">
              Quản lý các danh mục nghiệp vụ dùng cho hệ thống
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={handleSeedSample}
              className="px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors text-sm"
            >
              Seed dữ liệu mẫu
            </button>
            {activeType !== CRIME_ARTICLE_TYPE && (
            <button
              onClick={handleOpenAdd}
              data-testid="btn-add-directory"
              className="flex items-center gap-2 px-4 py-2 bg-[#003973] text-white rounded-lg hover:bg-[#002a5c] transition-colors text-sm"
            >
              <Plus className="w-4 h-4" />
              Thêm danh mục
            </button>
            )}
          </div>
        </div>
      </div>

      <LoadErrorBanner error={loadError} what="danh mục" data-testid="directories-load-error" />

      <div className="grid grid-cols-4 gap-6">
        {/* Left: Type selector */}
        <div className="col-span-1">
          <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-200 bg-slate-50">
              <h3 className="font-semibold text-slate-800 flex items-center gap-2">
                <Database className="w-4 h-4 text-[#003973]" />
                Loại danh mục
              </h3>
            </div>
            <div className="divide-y divide-slate-200">
              {typesLoading ? (
                <div className="p-4 text-slate-400 text-sm flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Đang tải...
                </div>
              ) : availableTypes.map((typeId) => {
                const active = activeType === typeId;
                const label = DIRECTORY_TYPE_LABELS[typeId] ?? typeId;
                const isLegacy = typeId === 'DISTRICT' || typeId === 'LOCATION' || typeId === 'STATUS';
                return (
                  <button
                    key={typeId}
                    onClick={() => {
                      setActiveType(typeId);
                      setSearchQuery('');
                      setFilterStatus('all');
                      setCurrentPage(1);
                      setDrillParentId(null);
                      setDrillParentName('');
                      setFilterParentType('');
                      setFilterParentId('');
                    }}
                    className={`w-full text-left p-4 border-l-4 transition-all ${
                      active
                        ? 'bg-[#003973]/5 border-[#003973]'
                        : 'border-transparent hover:bg-slate-50'
                    } ${isLegacy ? 'opacity-60' : ''}`}
                  >
                    <div className="flex items-center gap-3">
                      <FolderTree
                        className={`w-5 h-5 ${active ? 'text-[#003973]' : 'text-slate-500'}`}
                      />
                      <div>
                        <div
                          className={`font-semibold text-sm ${
                            active ? 'text-[#003973]' : 'text-slate-800'
                          }`}
                        >
                          {label}
                        </div>
                        {active && typeId !== CRIME_ARTICLE_TYPE && (
                          <div className="text-xs text-slate-500 mt-0.5">{soLieuHienThi(total, !!loadError)} mục</div>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Table */}
        <div className="col-span-3">
          {activeType === CRIME_ARTICLE_TYPE ? (
            <CrimeDefaultSeverityPanel canEdit={canEditRow} />
          ) : (
          <div className="bg-white rounded-lg border border-slate-200">
            {/* Breadcrumb when drilling into province wards */}
            {drillParentId && (
              <div className="px-4 py-2 border-b border-blue-100 bg-blue-50 flex items-center gap-2 text-sm">
                <button
                  onClick={() => {
                    setDrillParentId(null);
                    setDrillParentName('');
                    setActiveType('PROVINCE');
                    setCurrentPage(1);
                  }}
                  className="text-blue-600 hover:underline flex items-center gap-1"
                >
                  ← Tỉnh/Thành phố
                </button>
                <span className="text-slate-400">›</span>
                <span className="font-medium text-slate-800">{drillParentName}</span>
                <span className="text-slate-500 ml-auto text-xs">{total.toLocaleString('vi-VN')} phường/xã</span>
              </div>
            )}

            {/* Filters */}
            <div className="p-4 border-b border-slate-200 bg-slate-50">
              <div className="flex gap-3">
                {theBat ? (
                  <div className="flex-1">
                    <OTimKiemThe
                      the={timKiem.the}
                      truong={TIM_KIEM_DANH_MUC}
                      khai={TIM_KIEM_DANH_MUC}
                      giaTriChon={GIA_TRI_CHON_DANH_MUC}
                      onThem={timKiem.them}
                      onBoThe={timKiem.boThe}
                      onBoGiaTri={timKiem.boGiaTri}
                      placeholder="Tìm trong mọi cột — gõ rồi chọn cột (phím /)"
                    />
                  </div>
                ) : (
                  <div className="flex-1 relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Tìm theo mã hoặc tên..."
                      value={searchQuery}
                      onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                      className="w-full pl-10 pr-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#003973] text-sm"
                    />
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <Filter className="w-4 h-4 text-slate-500" />
                  <select
                    value={filterStatus}
                    onChange={(e) => { setFilterStatus(e.target.value); setCurrentPage(1); }}
                    className="px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#003973] text-sm"
                  >
                    <option value="all">Tất cả</option>
                    <option value="active">Hoạt động</option>
                    <option value="inactive">Vô hiệu</option>
                  </select>
                  <select
                    value={locChoDuyet}
                    onChange={(e) => { setLocChoDuyet(e.target.value as 'all' | 'cho' | 'da'); setCurrentPage(1); }}
                    className="px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#003973] text-sm"
                    data-testid="loc-cho-duyet"
                  >
                    <option value="all">Mọi mục</option>
                    <option value="cho">Chờ duyệt</option>
                    <option value="da">Đã duyệt</option>
                  </select>
                </div>
              </div>

              {/* ── Filter theo danh mục cha ────────────────────────────────── */}
              {!drillParentId && (
                <div className="flex items-center gap-2 mt-3 pt-3 border-t border-slate-200">
                  <FolderTree className="w-4 h-4 text-slate-400 flex-shrink-0" />
                  <select
                    value={filterParentType}
                    onChange={(e) => {
                      setFilterParentType(e.target.value);
                      setFilterParentId('');
                      setCurrentPage(1);
                    }}
                    className="px-3 py-1.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#003973] text-sm bg-white"
                    data-testid="filter-parentType"
                  >
                    <option value="">-- Lọc theo loại cha --</option>
                    {availableTypes.map((typeId) => (
                      <option key={typeId} value={typeId}>
                        {DIRECTORY_TYPE_LABELS[typeId] ?? typeId}
                      </option>
                    ))}
                  </select>

                  {filterParentType && filterParentOptions.length > 0 && (
                    <select
                      value={filterParentId}
                      onChange={(e) => { setFilterParentId(e.target.value); setCurrentPage(1); }}
                      className="px-3 py-1.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#003973] text-sm flex-1 bg-white"
                      data-testid="filter-parentId"
                    >
                      <option value="">-- Tất cả --</option>
                      {filterParentOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  )}

                  {filterParentId && (
                    <button
                      onClick={() => { setFilterParentType(''); setFilterParentId(''); setCurrentPage(1); }}
                      className="p-1.5 hover:bg-slate-100 rounded text-slate-400 hover:text-slate-600"
                      title="Xóa filter cha"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <th className="text-left py-3 px-3 font-semibold text-slate-700 text-sm w-28 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">Thao tác</th>
                    {['Mã', 'Tên danh mục', ...(filterParentId || drillParentId ? ['Cha'] : []), 'Mô tả', 'Thứ tự', 'Trạng thái'].map(
                      (h) => (
                        <th
                          key={h}
                          className="text-left py-3 px-4 font-semibold text-slate-700 text-sm"
                        >
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center">
                        <Loader2 className="w-8 h-8 animate-spin text-[#003973] mx-auto mb-2" />
                        <p className="text-slate-600">Đang tải dữ liệu...</p>
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center">
                        <FolderTree className="w-12 h-12 text-slate-300 mx-auto mb-2" />
                        {/* "Chưa có danh mục nào" là một KHẲNG ĐỊNH — chỉ nói khi biết chắc.
                            Đang lỗi mà vẫn nói câu ấy là trình bày một lần hỏi thất bại như
                            một tập dữ liệu rỗng. */}
                        <p className="text-slate-600 font-medium mb-1">
                          {loadError ? 'Chưa hỏi được máy chủ' : 'Chưa có danh mục nào'}
                        </p>
                        {!loadError && theBat && timKiem.the.length > 0 ? (
                          <div className="flex flex-wrap items-center justify-center gap-1.5 text-sm text-slate-600">
                            <span>Không tìm thấy với:</span>
                            <DanhSachThe
                              the={timKiem.the}
                              khai={TIM_KIEM_DANH_MUC}
                              giaTriChon={GIA_TRI_CHON_DANH_MUC}
                              onBoThe={timKiem.boThe}
                            />
                          </div>
                        ) : (
                          <p className="text-sm text-slate-500">
                            {loadError
                              ? 'Xem thông báo phía trên rồi thử lại.'
                              : 'Nhấn "Thêm danh mục" hoặc "Seed dữ liệu mẫu"'}
                          </p>
                        )}
                      </td>
                    </tr>
                  ) : (
                    items.map((item) => (
                      <tr
                        key={item.id}
                        onClick={canEditRow ? () => handleOpenEdit(item) : undefined}
                        onKeyDown={canEditRow ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleOpenEdit(item); } } : undefined}
                        tabIndex={canEditRow ? 0 : undefined}
                        className={`border-b border-slate-200 transition-colors ${canEditRow ? "cursor-pointer hover:bg-blue-50" : "hover:bg-slate-50"}`}
                      >
                        {/* Thao tác — FIRST, sticky */}
                        <td
                          className="py-3 px-3 whitespace-nowrap sticky left-0 z-10 bg-white border-r border-slate-100"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center gap-2">
                            {/* Drill-down button: visible only for PROVINCE type */}
                            {activeType === 'PROVINCE' && !drillParentId && (
                              <button
                                onClick={() => {
                                  setDrillParentId(item.id);
                                  setDrillParentName(item.name);
                                  setActiveType('WARD');
                                  setCurrentPage(1);
                                  setSearchQuery('');
                                }}
                                className="px-2 py-1 text-xs text-blue-600 hover:bg-blue-50 rounded border border-blue-200 transition-colors"
                                title="Xem phường/xã của tỉnh này"
                                data-testid="btn-drill-down"
                              >
                                Xem phường/xã →
                              </button>
                            )}
                            {laChoDuyet(item) && (
                              <button
                                onClick={() => void duyetMuc(item)}
                                className="p-1.5 hover:bg-emerald-50 rounded transition-colors"
                                title="Duyệt — đưa vào danh mục chính"
                                data-testid={`btn-duyet-${item.id}`}
                              >
                                <Check className="w-4 h-4 text-emerald-600" />
                              </button>
                            )}
                            <button
                              onClick={() => handleOpenEdit(item)}
                              className="p-1.5 hover:bg-slate-100 rounded transition-colors"
                              title="Chỉnh sửa"
                            >
                              <Edit2 className="w-4 h-4 text-slate-600" />
                            </button>
                            <button
                              onClick={() => {
                                setDeletingItem(item);
                                setShowDeleteConfirm(true);
                              }}
                              className="p-1.5 hover:bg-red-50 rounded transition-colors"
                              title="Xóa"
                              data-testid="btn-delete"
                            >
                              <Trash2 className="w-4 h-4 text-red-600" />
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-mono text-sm font-medium text-[#003973]">
                            {item.code}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-800 text-sm">{item.name}</div>
                        </td>
                        {/* Parent badge column — only visible when filtering by parent or drilling */}
                        {(filterParentId || drillParentId) && (
                          <td className="py-3 px-4">
                            {item.parentId ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-blue-700 rounded text-xs border border-blue-100">
                                <FolderTree className="w-3 h-3" />
                                {filterParentMap[item.parentId]
                                  ? filterParentMap[item.parentId].split(' (')[0]
                                  : item.parentId.slice(0, 8) + '...'}
                              </span>
                            ) : '—'}
                          </td>
                        )}
                        <td className="py-3 px-4">
                          <div className="text-sm text-slate-600 line-clamp-1 max-w-xs">
                            {item.description ?? '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-600 text-sm text-center">
                          {item.order}
                        </td>
                        <td className="py-3 px-4">
                          {item.isActive ? (
                            <span className="inline-flex items-center gap-1 px-2 py-1 bg-green-100 text-green-700 rounded text-xs font-medium">
                              <CheckCircle2 className="w-3 h-3" />
                              Hoạt động
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 text-slate-600 rounded text-xs font-medium">
                              <XCircle className="w-3 h-3" />
                              Vô hiệu
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            {!loading && total > 0 && (
              <div className="p-4 border-t border-slate-200 flex items-center justify-between text-sm text-slate-600">
                <span>
                  Hiển thị{' '}
                  <span className="font-medium">{(currentPage - 1) * PAGE_SIZE + 1}</span>–
                  <span className="font-medium">{Math.min(currentPage * PAGE_SIZE, total)}</span>{' '}
                  trong tổng số <span className="font-medium">{loadError ? '—' : total.toLocaleString('vi-VN')}</span> mục
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="px-3 py-1.5 rounded border border-slate-300 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 text-xs font-medium"
                  >
                    ← Trước
                  </button>
                  <span className="text-xs text-slate-500">
                    Trang {currentPage}/{Math.ceil(total / PAGE_SIZE)}
                  </span>
                  <button
                    onClick={() => setCurrentPage(p => Math.min(Math.ceil(total / PAGE_SIZE), p + 1))}
                    disabled={currentPage >= Math.ceil(total / PAGE_SIZE)}
                    className="px-3 py-1.5 rounded border border-slate-300 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 text-xs font-medium"
                  >
                    Sau →
                  </button>
                </div>
              </div>
            )}
          </div>
          )}
        </div>
      </div>

      {/* ── Add/Edit Modal ── */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-lg w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-slate-200 p-6 flex items-center justify-between z-10">
              <h3 className="text-lg font-bold text-slate-800">
                {editingItem ? 'Chỉnh sửa danh mục' : 'Thêm danh mục mới'}
              </h3>
              <button
                onClick={() => setShowModal(false)}
                className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
              >
                <X className="w-5 h-5 text-slate-600" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Loại danh mục <span className="text-red-600">*</span>
                </label>
                <select
                  value={formData.type}
                  onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                  disabled={!!editingItem}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#003973] text-sm disabled:bg-slate-50"
                >
                  {availableTypes.map((typeId) => (
                    <option key={typeId} value={typeId}>
                      {DIRECTORY_TYPE_LABELS[typeId] ?? typeId}
                    </option>
                  ))}
                </select>
              </div>

              {/* ── Quan hệ cha-con (tùy chọn) ─────────────────────────────── */}
              <div className="border border-slate-200 rounded-lg p-3 bg-slate-50 space-y-3">
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                  Danh mục cha (tùy chọn)
                </p>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Loại danh mục cha
                  </label>
                  <select
                    value={formParentType}
                    onChange={(e) => {
                      setFormParentType(e.target.value);
                      setFormData({ ...formData, parentId: '' });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#003973] text-sm bg-white"
                    data-testid="dir-field-parentType"
                  >
                    <option value="">-- Không có danh mục cha --</option>
                    {availableTypes.map((typeId) => (
                      <option key={typeId} value={typeId}>
                        {DIRECTORY_TYPE_LABELS[typeId] ?? typeId}
                      </option>
                    ))}
                  </select>
                </div>

                {formParentType && (
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      Chọn danh mục cha
                    </label>
                    {formParentLoading ? (
                      <div className="flex items-center gap-2 text-slate-400 text-sm py-2">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Đang tải...
                      </div>
                    ) : formParentOptions.length === 0 ? (
                      <p className="text-xs text-amber-600 py-1">
                        Không có danh mục loại "{DIRECTORY_TYPE_LABELS[formParentType] ?? formParentType}"
                      </p>
                    ) : (
                      <select
                        value={formData.parentId}
                        onChange={(e) => setFormData({ ...formData, parentId: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#003973] text-sm bg-white"
                        data-testid="dir-field-parentId"
                      >
                        <option value="">-- Chọn danh mục cha --</option>
                        {formParentOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                {formData.parentId && !formParentType && (
                  <p className="text-xs text-slate-500">
                    Có danh mục cha (id: {formData.parentId.slice(0, 8)}...)
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="dir-field-code" className="block text-sm font-medium text-slate-700 mb-1">
                    Mã danh mục <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="dir-field-code"
                    type="text"
                    value={formData.code}
                    onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                    placeholder="VD: TH001"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#003973] text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="dir-field-order" className="block text-sm font-medium text-slate-700 mb-1">
                    Thứ tự hiển thị
                  </label>
                  <input
                    id="dir-field-order"
                    type="number"
                    value={formData.order}
                    onChange={(e) => setFormData({ ...formData, order: parseInt(e.target.value) || 0 })}
                    min="0"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#003973] text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="dir-field-name" className="block text-sm font-medium text-slate-700 mb-1">
                  Tên danh mục <span className="text-red-600">*</span>
                </label>
                <input
                  id="dir-field-name"
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Nhập tên danh mục"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#003973] text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Mô tả</label>
                <textarea
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Nhập mô tả chi tiết"
                  rows={3}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#003973] text-sm resize-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Trạng thái
                </label>
                <select
                  value={formData.isActive ? 'active' : 'inactive'}
                  onChange={(e) =>
                    setFormData({ ...formData, isActive: e.target.value === 'active' })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#003973] text-sm"
                >
                  <option value="active">Hoạt động</option>
                  <option value="inactive">Vô hiệu hóa</option>
                </select>
              </div>
            </div>

            <div className="sticky bottom-0 bg-white border-t border-slate-200 p-6 flex gap-3">
              <button
                onClick={() => setShowModal(false)}
                disabled={saving}
                className="flex-1 px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors text-sm disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                onClick={handleSave}
                disabled={saving || !formData.code || !formData.name}
                className="flex-1 px-4 py-2 bg-[#003973] text-white rounded-lg hover:bg-[#002a5c] transition-colors flex items-center justify-center gap-2 text-sm disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                {editingItem ? 'Cập nhật' : 'Thêm mới'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delete Confirm Modal ── */}
      {showDeleteConfirm && deletingItem && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-lg w-full max-w-md">
            <div className="p-6">
              <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <AlertTriangle className="w-6 h-6 text-red-600" />
              </div>
              <h3 className="text-lg font-bold text-slate-800 text-center mb-2">
                Xác nhận xóa danh mục
              </h3>
              <p className="text-slate-600 text-center mb-6">
                Bạn có chắc chắn muốn xóa danh mục{' '}
                <strong>{deletingItem.name}</strong> ({deletingItem.code})?
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setShowDeleteConfirm(false);
                    setDeletingItem(null);
                  }}
                  className="flex-1 px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors text-sm"
                >
                  Hủy
                </button>
                <button
                  onClick={handleDeleteConfirm}
                  className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors text-sm"
                >
                  Xóa
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
