/**
 * <ListPageShell.Table> — data table với state machine.
 *
 * States: loading | error | empty | empty-filtered | offline | ready.
 *
 * A11y:
 * - table id từ Context tableId → matches StatusChips aria-controls
 * - caption sr-only chứa title + totalCount
 *
 * Mobile: defer to consumer (T16+) — current implementation desktop-first table.
 */
import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { AlertCircle, Inbox, WifiOff, FilterX } from 'lucide-react';
import {
  BulkSelectionHeaderCell,
  BulkSelectionRowCell,
} from '@/features/_shared/bulk/BulkSelectionColumn';
import type { UseBulkSelectionResult } from '@/features/_shared/bulk/useBulkSelection';
import {
  TABLE_WRAPPER,
  TABLE_BASE,
  TABLE_HEADER,
  TABLE_HEADER_CELL,
  TABLE_HEADER_STICKY_BG,
  TABLE_BODY,
  TABLE_CELL,
  TABLE_CELL_WRAP,
  TABLE_SECTION_CARD,
  TABLE_SECTION_HEADER,
  TABLE_SECTION_HEADER_TITLE,
  TABLE_SECTION_HEADER_COUNT,
  EMPTY_STATE_WRAPPER,
  EMPTY_STATE_ICON,
  EMPTY_STATE_TEXT,
  EMPTY_STATE_SUBTEXT,
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_OUTLINE_SLATE,
  A11Y_FOCUS_RING,
} from '@/constants/styles';
import { SortableHeader } from './SortableHeader';
import { ThanhCuonNgangTren } from './ThanhCuonNgangTren';
import { uncoverFocusHandlers } from './uncoverFocused';
import { MAT_DO_MAC_DINH, MatDoContext, type MatDo } from './matDo';
import { useListPageShellContext } from './ListPageShell';
import { xuLyAuxClickDong, xuLyClickDong, xuLyDoubleClickDong } from './bamDong';

/**
 * Đổi bề rộng khai trong mã sang số điểm ảnh, để tay nắm biết bắt đầu kéo từ đâu.
 *
 * `rem` quy ra 16px — cỡ gốc mặc định của trình duyệt và của dự án. Sai một chút cũng không
 * hại: đây chỉ là MỐC bắt đầu; ngay lần kéo đầu tiên người dùng đặt bề rộng thật bằng px và
 * mọi lần sau đọc thẳng số ấy.
 */
const PX_MOI_REM = 16;
/** Lề ô của cột thu gọn trên điện thoại: `px-1` (0.25rem) thay `px-4`. Phải khớp phép tính ở `index.css` (--be-rong-cot-thao-tac). */
const LOP_THU_GON_DIEN_THOAI = 'max-md:px-1';

/** Bề rộng ô tick chọn nhiều dòng — khớp `w-10` ở `BulkSelectionColumn`. */
const BE_RONG_O_TICK = '2.5rem';

/**
 * A pinned column after the first is pinned from `md` up: on a phone the first one plus this would take most of the
 * frame. It is put back where it was (no offset), below the column still pinned.
 */
const PINNED_FROM_MD = 'max-md:relative max-md:!left-0 max-md:z-0';
/**
 * The frame of `stickyHeader`: no taller than the screen under the application header, so that once the page is scrolled
 * to it its header and its own scrollbar are both in view. When the screen opens its foot may still be below the fold.
 */
const FRAME_CLASS = 'overflow-auto max-h-[max(20rem,calc(100dvh-10rem))]';
/** The header of that frame: opaque, rows pass under it; the line below is a shadow, a border would not stay. */
const STICKY_HEADER_CLASS = `sticky top-0 z-[2] ${TABLE_HEADER_STICKY_BG} shadow-[0_1px_0_0_#e2e8f0]`;
/**
 * A cell of `compactOneLine`: the column's own classes stay, blocks its renderer stacks flow inline and the line is cut
 * with "…". Only the first levels inside the cell are touched: a dialog drawn inside a cell (`.fixed`) keeps its layout.
 */
const ONE_LINE_CELL = [
  '!whitespace-nowrap overflow-hidden text-ellipsis leading-5',
  '[&>div]:inline [&>div>div:not(.fixed)]:inline [&>div>*+*:not(.fixed)]:ml-2',
  '[&>span]:!whitespace-nowrap',
  '[&>div>span]:!inline [&>div>span]:!whitespace-nowrap [&>div>span]:!leading-5',
  '[&>div>div:not(.fixed)>span]:!inline [&>div>div:not(.fixed)>span]:!whitespace-nowrap [&>div>div:not(.fixed)>span]:!leading-5',
  '[&>span>svg]:inline [&>div>span>svg]:inline',
].join(' ');
function doBeRong(w?: string): number {
  if (!w) return 150;
  const n = parseFloat(w);
  if (!Number.isFinite(n)) return 150;
  return w.trim().endsWith('rem') ? Math.round(n * PX_MOI_REM) : Math.round(n);
}

export type TableState = 'loading' | 'error' | 'empty' | 'empty-filtered' | 'offline' | 'ready';

export interface ColumnDef<TRow> {
  key: string;
  header: string;
  render(row: TRow): ReactNode;
  /** Column width hint (CSS value). */
  width?: string;
  /**
   * Cột chỉ chứa nút icon (vd Thao tác). Trên điện thoại (≤767px): ẩn chữ tiêu đề và thu lề ô từ 1rem xuống 0.25rem để
   * cột chỉ rộng bằng nút — nhường chỗ cho dữ liệu (anh yêu cầu 08/10/2026: cột Thao tác còn dấu ⋮ mà vẫn rộng).
   */
  thuGonTrenDienThoai?: boolean;
  /**
   * Bề rộng cột KHÔNG cho người dùng đặt: bỏ tay nắm kéo, và bỏ qua bề rộng đã lưu.
   *
   * Dành cho cột mà nội dung do TA quyết chứ không do dữ liệu — cụ thể là cột "Thao tác", chứa
   * các nút icon cỡ cố định mà số lượng đổi mỗi lần thêm một hành động.
   *
   * Vì sao phải bỏ qua bề rộng ĐÃ LƯU chứ không chỉ khoá kéo: 21/09/2026 cán bộ báo mất nút
   * "In chứng từ". Đo ra ô 113px trong khi mã khai 12rem — 113px là giá trị người ấy kéo từ
   * TRƯỚC khi nút In tồn tại, lưu theo tài khoản, và không bao giờ tự cập nhật. Thêm một nút
   * vào cột là âm thầm làm hỏng cho đúng những người đã từng tuỳ chỉnh, còn mã nguồn thì vẫn
   * khai 12rem nên không cổng nào thấy.
   */
  khongDoiBeRong?: boolean;
  /** Header className override. */
  headerClassName?: string;
  /** Cell className override. */
  cellClassName?: string;
  /**
   * Tên trường gửi lên máy chủ khi bấm tiêu đề cột này để sắp xếp.
   * Không khai thì tiêu đề là chữ trơn, không bấm được (vd cột "Thao tác").
   * Phải nằm trong danh sách trắng của module ở backend, nếu không máy chủ bỏ qua.
   */
  sortKey?: string;
  /**
   * The direction the FIRST click on this header sorts in. Left out: descending (newest first), the rule of every
   * other column. `asc` for a column whose natural reading is ascending, e.g. an alert ordered most urgent first.
   */
  sortFirst?: 'asc' | 'desc';
  /**
   * Pins this column at the left while the table scrolls sideways.
   *
   * After the tick column when there is one (`left-10`, its width). Only for the controls of a row and the column that
   * names the record: any other pinned column hides the very data being scrolled to. Several pinned columns stand side
   * by side, each starting where the earlier ones end.
   */
  sticky?: boolean;
  /**
   * Cột có cho người dùng bật/tắt không — mượn đúng ngữ nghĩa `optional` của treeview Odoo.
   *
   *   không khai → luôn hiện, KHÔNG vào menu chọn cột (cột định danh: Thao tác, STT)
   *   `show`     → vào menu, tích sẵn
   *   `hide`     → vào menu, chưa tích
   *
   * Khai ngay cạnh cột thay vì một danh sách riêng ở chỗ khác: danh sách riêng sẽ lệch khỏi
   * cột ngay lần đầu ai đó thêm cột mà quên cập nhật, và không có gì báo.
   */
  optional?: 'show' | 'hide';
  /**
   * Khoá thẻ tìm kiếm (trong `shared/tim-kiem/generated.ts`) mà cột này hiển thị. Ô tìm kiếm
   * gợi ý đúng các cột ĐANG HIỆN theo thứ tự trên bảng; ẩn cột là cột ấy rời khỏi gợi ý. Một cột
   * có thể mang nhiều khoá (cột STT hiện cả STT cũ).
   */
  timKiem?: string | readonly string[];
}

export interface TableProps<TRow, TId extends string | number = string> {
  state: TableState;
  columns: ColumnDef<TRow>[];
  data: TRow[];
  rowKey(row: TRow): TId;
  /** Title for sr-only caption. */
  title?: string;
  /** Total count for sr-only caption and "Hiển thị X / Y" display. */
  totalCount?: number;
  /** Section header title inside card (e.g. "Danh sách vụ án"). */
  sectionTitle?: string;
  /** Error message (state=error). */
  error?: string;
  /** Ask the server again (state=error). Without it the error has no button. */
  onRetry?: { label: string; onClick(): void };
  /** Trường đang sắp (tên gửi lên máy chủ). Bỏ trống = dùng mặc định của máy chủ. */
  /**
   * Bố cục cột CỐ ĐỊNH: `width` khai trên mỗi cột trở thành LỆNH thay vì gợi ý.
   *
   * Bố cục `auto` mặc định lấy bề rộng nội dung tối thiểu của ô làm mốc. Ô đang
   * `whitespace-nowrap` nên chuỗi dài nhất kéo cột rộng bao nhiêu tuỳ nó, `width` bị bỏ
   * qua, và `truncate` không bao giờ cắt vì ô cứ nở ra vừa nội dung. Bật cờ này thì bề rộng
   * do NGƯỜI THIẾT KẾ quyết theo dữ liệu thật, không do chuỗi dài nhất quyết.
   *
   * Chỉ bật cho bảng đã khai width cho MỌI cột — cột thiếu width sẽ bị chia đều phần dư.
   */
  fixedLayout?: boolean;
  /**
   * Bật kéo giãn bề rộng cột. KHÔNG truyền = bảng giữ nguyên y như trước, nên bảng nào chưa
   * nối vào bố cục người dùng không đổi một chút nào.
   *
   * Bật thì bảng có TỔNG bề rộng tường minh và cuộn ngang: kéo rộng một cột làm bảng dài ra,
   * cột bên cạnh giữ nguyên. Để `w-full` thì các cột bị chia lại theo tỷ lệ, và kéo cột này
   * co cột kia — anh chốt 28/08/2026 là bảng phải dài thêm.
   */
  onKeoGian?: (key: string, px: number) => void;
  /** Bấm đúp tay nắm — trả riêng cột ấy về bề rộng khai trong mã. */
  onVeMacDinhCot?: (key: string) => void;
  /**
   * Người dùng đã tự đặt bề rộng cột nào chưa.
   *
   * Chỉ khi có thì bảng mới chuyển sang tổng-bề-rộng-tường-minh và cuộn ngang. Chưa có thì giữ
   * `w-full` y như trước — người không yêu cầu gì không được thấy bảng đổi hình.
   */
  datTongBeRong?: boolean;
  /**
   * Chế độ XUỐNG DÒNG (anh yêu cầu 18/09/2026): ô mặc định xuống dòng + canh trên, bảng LUÔN rộng tối
   * thiểu bằng tổng bề rộng khai của các cột (chữ xuống dòng trong cột, bảng rộng hơn khung thì vẫn cuộn
   * ngang), và có thanh cuộn ngang ở TRÊN bảng. Không bật = bảng giữ nguyên như cũ.
   */
  xuongDong?: boolean;
  /**
   * Mật độ dòng (PR-F2): Gọn = mỗi ô một dòng (cắt bằng dấu …), Tóm tắt 1 dòng; Đọc = xuống dòng, Tóm tắt 5 dòng
   * (mặc định); Đầy đủ = xuống dòng, Tóm tắt không kẹp. Truyền xuống ô Tóm tắt qua `MatDoContext`.
   */
  matDo?: MatDo;
  /**
   * The rows scroll inside a frame of bounded height, under a header that stays; the horizontal scrollbar is then at the
   * foot of the frame and not at the end of the page. For a list much taller and wider than the screen.
   */
  stickyHeader?: boolean;
  /**
   * With `stickyHeader`: change it when another set of rows is asked for (page, filters, order) and the frame starts at
   * its top again. Rows read again under the same key stay where they are.
   */
  scrollResetKey?: string;
  /** In the compact density, hold every data cell to one line, whatever its renderer stacks or its own classes say. */
  compactOneLine?: boolean;
  sortBy?: string;
  /** Chiều đang sắp. Mặc định 'desc'. */
  sortOrder?: 'asc' | 'desc';
  /** Bấm tiêu đề cột. KHÔNG truyền thì mọi tiêu đề đều là chữ trơn (giữ nguyên như cũ). */
  onSort?: (key: string, first?: 'asc' | 'desc') => void;
  /** Empty state CTA (state=empty). */
  emptyState?: {
    title: string;
    description?: string;
    actionLabel?: string;
    onAction?(): void;
    /** A second way in, beside the first (e.g. an import next to "create"). */
    secondary?: { label: string; onAction(): void };
  };
  /** Filtered-empty state CTA (state=empty-filtered). */
  emptyFilteredState?: {
    onClearFilters(): void;
    /** Nói rõ đang lọc bởi gì (vd các thẻ tìm kiếm, bỏ được tại chỗ). */
    chiTiet?: ReactNode;
  };
  /**
   * Hành động khi bấm vào dòng. Tham số `event` là TUỲ CHỌN nên hàm cũ `(row) => ...` vẫn chạy.
   * Bảng luôn chặn khi người dùng đang bôi chữ trong dòng và khi bấm vào nút/liên kết con (xem `bamDong.ts`).
   */
  onRowClick?(row: TRow, event?: MouseEvent<HTMLElement>): void;
  /** With `onRowClick`: the rows it does something on. Left out = every row. */
  rowClickable?(row: TRow): boolean;
  /** Bấm đúp vào dòng (cấu hình "2 cú bấm"). */
  onRowDoubleClick?(row: TRow, event?: MouseEvent<HTMLElement>): void;
  /** Đích mở ở TAB MỚI khi Ctrl/⌘+bấm hoặc bấm nút giữa. Trả rỗng = dòng này không có đích. */
  rowHref?(row: TRow): string | null | undefined;
  getRowClassName?(row: TRow): string;
  /** `data-testid` of a row, for a screen whose tests must find one row among several. */
  rowTestId?(row: TRow): string;
  /**
   * /investigate v0.61 fix — bulk selection integration. When passed, table
   * prepends sticky-left checkbox column (header + per-row). Pair with
   * BulkActionBar consumer-side for actions UI.
   */
  bulkSelection?: UseBulkSelectionResult;
  /** Pluralized label for header aria-label ("vụ án", "vụ việc"...). */
  bulkRowsLabel?: string;
  /** Per-row label for checkbox aria-label ("vụ án PC02-001"...). */
  bulkRowLabel?(row: TRow): string;
  /** Per-row eligibility hint — return null=eligible, string=disabled+tooltip. */
  bulkRowEligible?(row: TRow): string | null;
}

function LoadingSkeleton({ colCount }: { colCount: number }) {
  return (
    <div data-testid="list-page-shell-table-loading" className="py-12 px-4 space-y-3">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="flex gap-3 animate-pulse">
          {Array.from({ length: colCount }).map((__, j) => (
            <div key={j} className="h-4 bg-slate-200 rounded flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

function ErrorState({ error, onRetry }: { error?: string; onRetry?: TableProps<unknown>['onRetry'] }) {
  return (
    <div
      data-testid="list-page-shell-table-error"
      role="alert"
      className={EMPTY_STATE_WRAPPER}
    >
      <AlertCircle className={`${EMPTY_STATE_ICON} text-red-400`} aria-hidden="true" />
      <p className={`${EMPTY_STATE_TEXT} text-red-700`}>Có lỗi xảy ra khi tải dữ liệu</p>
      {error && <p className={EMPTY_STATE_SUBTEXT}>{error}</p>}
      {onRetry && (
        <button type="button" onClick={onRetry.onClick} className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING} mt-4`}>
          {onRetry.label}
        </button>
      )}
    </div>
  );
}

function EmptyState({ emptyState }: { emptyState?: TableProps<unknown>['emptyState'] }) {
  return (
    <div data-testid="list-page-shell-table-empty" className={EMPTY_STATE_WRAPPER}>
      <Inbox className={EMPTY_STATE_ICON} aria-hidden="true" />
      <p className={EMPTY_STATE_TEXT}>{emptyState?.title ?? 'Chưa có dữ liệu'}</p>
      {emptyState?.description && (
        <p className={EMPTY_STATE_SUBTEXT}>{emptyState.description}</p>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2 empty:hidden">
        {emptyState?.actionLabel && emptyState.onAction && (
          <button type="button" onClick={emptyState.onAction} className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING}`}>
            {emptyState.actionLabel}
          </button>
        )}
        {emptyState?.secondary && (
          <button type="button" onClick={emptyState.secondary.onAction} className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING}`}>
            {emptyState.secondary.label}
          </button>
        )}
      </div>
    </div>
  );
}

function EmptyFilteredState({
  emptyFilteredState,
}: {
  emptyFilteredState?: TableProps<unknown>['emptyFilteredState'];
}) {
  return (
    <div
      data-testid="list-page-shell-table-empty-filtered"
      className={EMPTY_STATE_WRAPPER}
    >
      <FilterX className={EMPTY_STATE_ICON} aria-hidden="true" />
      <p className={EMPTY_STATE_TEXT}>Không có kết quả phù hợp bộ lọc</p>
      <p className={EMPTY_STATE_SUBTEXT}>Thử xoá bộ lọc hoặc đổi từ khoá tìm kiếm.</p>
      {emptyFilteredState?.chiTiet}
      {emptyFilteredState?.onClearFilters && (
        <button
          type="button"
          onClick={emptyFilteredState.onClearFilters}
          className={`${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING} mt-4`}
        >
          Xóa bộ lọc
        </button>
      )}
    </div>
  );
}

function OfflineState() {
  return (
    <div
      data-testid="list-page-shell-table-offline"
      role="status"
      className={EMPTY_STATE_WRAPPER}
    >
      <WifiOff className={`${EMPTY_STATE_ICON} text-amber-500`} aria-hidden="true" />
      <p className={EMPTY_STATE_TEXT}>Không có kết nối mạng (offline)</p>
      <p className={EMPTY_STATE_SUBTEXT}>Hiển thị dữ liệu cache. Kết nối lại để cập nhật.</p>
    </div>
  );
}

function SectionHeader({
  sectionTitle,
  totalCount,
  displayCount,
  headingId,
}: {
  sectionTitle?: string;
  totalCount?: number;
  displayCount?: number;
  headingId?: string;
}) {
  if (!sectionTitle) return null;
  return (
    <div className={TABLE_SECTION_HEADER}>
      <h2 id={headingId} className={TABLE_SECTION_HEADER_TITLE}>{sectionTitle}</h2>
      {totalCount != null && displayCount != null && (
        <p className={TABLE_SECTION_HEADER_COUNT}>
          Hiển thị {displayCount} / {totalCount} bản ghi
        </p>
      )}
    </div>
  );
}

function StateCard({
  sectionTitle,
  totalCount,
  displayCount,
  headingId,
  children,
}: {
  sectionTitle?: string;
  totalCount?: number;
  displayCount?: number;
  headingId?: string;
  children: ReactNode;
}) {
  return (
    <div className={TABLE_SECTION_CARD} data-testid="list-page-shell-table-card">
      <SectionHeader sectionTitle={sectionTitle} totalCount={totalCount} displayCount={displayCount} headingId={headingId} />
      {children}
    </div>
  );
}

export function Table<TRow, TId extends string | number = string>({
  state,
  columns,
  data,
  rowKey,
  title,
  totalCount,
  sectionTitle,
  error,
  onRetry,
  emptyState,
  emptyFilteredState,
  onRowClick,
  rowClickable,
  onRowDoubleClick,
  rowHref,
  getRowClassName,
  rowTestId,
  bulkSelection,
  bulkRowsLabel,
  bulkRowLabel,
  bulkRowEligible,
  sortBy,
  sortOrder,
  onSort,
  fixedLayout,
  onKeoGian,
  onVeMacDinhCot,
  datTongBeRong,
  xuongDong,
  matDo = MAT_DO_MAC_DINH,
  stickyHeader,
  scrollResetKey,
  compactOneLine,
}: TableProps<TRow, TId>) {
  const { tableId } = useListPageShellContext();
  // Khung cuộn của bảng — thanh cuộn ngang trên bám theo nó.
  const khungRef = useRef<HTMLDivElement>(null);
  // Other rows asked for are read from their top, not from where the last ones were left.
  useLayoutEffect(() => {
    if (khungRef.current) khungRef.current.scrollTop = 0;
  }, [scrollResetKey]);
  // Ô ghim buộc phải có nền ĐỤC, nếu không nội dung cuộn bên dưới hiện xuyên qua. Nền phải
  // là nền THẬT của hàng chứ không phải màu cứng — xem chú thích ở `nenHang` bên dưới.
  // Neo SAU ô tick (`left-10` = bề rộng ô tick) chỉ khi bảng CÓ ô tick. Bảng không có ô tick mà vẫn neo ở `left-10`
  // thì cột ghim bị đẩy sang phải 2.5rem ngay cả khi chưa cuộn và đè lên cột kế bên — đo trên Chromium 17/11/2026 ở
  // danh sách Hồ sơ phân công với người không có quyền xoá (không ô tick): tiêu đề cột "Mã" bị che mất.
  const LOP_GHIM = bulkSelection ? 'sticky left-10 z-[1]' : 'sticky left-0 z-[1]';
  // Nền ô ghim: bám theo nền hàng thay vì khai màu riêng. Xem chú thích ở `nenHang`.
  const NEN_O_GHIM = 'bg-inherit';
  // Where a later pinned column starts: after the tick column and the pinned ones before it. The first one keeps its
  // class. An inline `left` wins over that class.
  const pinnedWidths: string[] = bulkSelection ? [BE_RONG_O_TICK] : [];
  const pinnedLeft = new Map<string, string>();
  for (const col of columns) {
    if (!col.sticky) continue;
    if (pinnedWidths.length > (bulkSelection ? 1 : 0)) pinnedLeft.set(col.key, `calc(${pinnedWidths.join(' + ')})`);
    pinnedWidths.push(col.width ?? '150px');
  }
  const colSpan = columns.length + (bulkSelection ? 1 : 0);
  const pinnedClass = (col: ColumnDef<TRow>) => `${LOP_GHIM}${pinnedLeft.has(col.key) ? ` ${PINNED_FROM_MD}` : ''}`;
  // Only show count when table is ready — during loading data holds stale rows
  // from the previous fetch (parents don't reset rows to [] before refetch).
  // headingId: when sectionTitle is provided, the h2 serves as the accessible
  // label for the table via aria-labelledby, eliminating the duplicate sr-only caption.
  const headingId = sectionTitle ? `${tableId}-heading` : undefined;
  const cardProps = { sectionTitle, totalCount, displayCount: state === 'ready' ? data.length : undefined, headingId };

  if (state === 'loading') return (
    <StateCard {...cardProps}><LoadingSkeleton colCount={colSpan} /></StateCard>
  );
  if (state === 'error') return (
    <StateCard {...cardProps}><ErrorState error={error} onRetry={onRetry} /></StateCard>
  );
  if (state === 'empty') return (
    <StateCard {...cardProps}><EmptyState emptyState={emptyState} /></StateCard>
  );
  if (state === 'empty-filtered') return (
    <StateCard {...cardProps}><EmptyFilteredState emptyFilteredState={emptyFilteredState} /></StateCard>
  );
  if (state === 'offline') return (
    <StateCard {...cardProps}><OfflineState /></StateCard>
  );

  // ── Tổng bề rộng bảng ──
  //
  // CHỈ đặt khi người dùng ĐÃ tự kéo một cột nào đó (`datTongBeRong`). Người chưa hề kéo phải
  // thấy bảng y hệt hôm qua: với `w-full` thì `table-fixed` chia lại cột theo tỷ lệ cho vừa
  // màn hình; đặt tổng tường minh làm bảng cuộn ngang thay vì co lại. Bật cho tất cả là đổi
  // bố cục đã cân chỉnh từ dữ liệu thật, cho 46.000 hồ sơ của những người không yêu cầu gì —
  // Codex bắt 28/08/2026.
  //
  // Cộng bằng `calc()` để KHỎI quy đổi `rem` sang px: quy đổi bằng tay là đoán cỡ chữ gốc và
  // sai lặng lẽ trên máy đặt cỡ chữ khác.
  //
  // Ô tick chọn nhiều dòng là một CỘT THẬT chèn trước mọi cột (`BulkSelectionColumn`, `w-10`).
  // Bỏ nó ra khỏi tổng thì bảng hụt đúng 2.5rem và cột cuối bị cắt.
  const tongKhai = `calc(${[...(bulkSelection ? [BE_RONG_O_TICK] : []), ...columns.map((c) => c.width ?? '150px')].join(' + ')})`;
  const tongBeRong = onKeoGian && datTongBeRong ? tongKhai : undefined;
  // Chế độ xuống dòng: chưa kéo cột nào thì bảng vẫn `w-full` nhưng KHÔNG được hẹp hơn tổng bề rộng khai —
  // thiếu sàn này là chữ xuống dòng làm bảng co khít khung và mất thanh cuộn ngang (bẫy 25/08/2026).
  const kieuBang = tongBeRong
    ? { width: tongBeRong, minWidth: '100%' }
    : xuongDong
      ? { minWidth: tongKhai }
      : undefined;
  // Mật độ "Gọn": mỗi ô một dòng (TABLE_CELL cắt bằng dấu …) — cán bộ tự chọn để xem được nhiều hồ sơ.
  const oMacDinh = xuongDong && matDo !== 'gon' ? TABLE_CELL_WRAP : TABLE_CELL;
  const oneLine = compactOneLine && matDo === 'gon';

  // state === 'ready'
  return (
    <StateCard {...cardProps}>
      {xuongDong && <ThanhCuonNgangTren khung={khungRef} />}
      <div
        ref={khungRef}
        className={stickyHeader ? FRAME_CLASS : TABLE_WRAPPER}
        {...(stickyHeader && uncoverFocusHandlers)}
      >
        <table
          id={tableId}
          className={`${TABLE_BASE}${fixedLayout ? ' table-fixed' : ''}`}
          style={kieuBang}
          aria-labelledby={headingId}
        >
          {/* sr-only caption only when no visible h2 (sectionTitle) exists to label the table.
              When headingId is set, aria-labelledby on the table references the h2 instead. */}
          {title && !headingId && (
            <caption className="sr-only">
              {title}
              {totalCount != null ? ` — ${totalCount} bản ghi` : ''}
            </caption>
          )}
          <thead className={stickyHeader ? STICKY_HEADER_CLASS : TABLE_HEADER}>
            <tr>
              {bulkSelection && (
                <BulkSelectionHeaderCell
                  selection={bulkSelection}
                  totalRowsLabel={bulkRowsLabel}
                />
              )}
              {columns.map((col) => (
                <SortableHeader
                  key={col.key}
                  label={col.header}
                  // Chỉ cột nào khai sortKey VÀ trang có truyền onSort mới bấm được.
                  sortKey={onSort ? col.sortKey : undefined}
                  sort={{ sortBy, sortOrder: sortOrder ?? 'desc' }}
                  onSort={onSort ? (key) => onSort(key, col.sortFirst) : () => {}}
                  width={col.width}
                  left={pinnedLeft.get(col.key)}
                  anNhanTrenDienThoai={col.thuGonTrenDienThoai}
                  className={`${col.headerClassName ?? TABLE_HEADER_CELL} ${
                    col.sticky ? `${pinnedClass(col)} ${TABLE_HEADER_STICKY_BG}` : ''
                  } ${col.thuGonTrenDienThoai ? LOP_THU_GON_DIEN_THOAI : ''}`.trim()}
                  keoGian={
                    onKeoGian && !col.khongDoiBeRong
                      ? {
                          tenCot: col.key,
                          beRongHienTai: doBeRong(col.width),
                          onXong: (px: number) => onKeoGian(col.key, px),
                          onVeMacDinh: onVeMacDinhCot
                            ? () => onVeMacDinhCot(col.key)
                            : undefined,
                        }
                      : undefined
                  }
                />
              ))}
            </tr>
          </thead>
          <tbody className={TABLE_BODY}>
            {data.map((row) => {
              const key = rowKey(row);
              const customClass = getRowClassName?.(row) ?? '';
              const isSelected = bulkSelection
                ? bulkSelection.isSelected(String(key))
                : false;
              // [D2] Compute hover inline — skip default blue hover when customClass
              // is non-empty. Using .length > 0 instead of truthy to be explicit:
              // empty string = no custom class = apply default hover.
              // Contract: if getRowClassName returns a non-empty string containing
              // a background override, it should include its own hover:* variant.
              const rowHover = customClass.length > 0 ? '' : 'hover:bg-blue-50';
              // Hàng LUÔN phải có nền đục khai rõ, không được để trong suốt.
              //
              // Ô ghim dùng `bg-inherit` để bám theo nền hàng (xem NEN_O_GHIM). `inherit`
              // lấy giá trị TÍNH ĐƯỢC của hàng, nên nó tự đúng cả khi rê chuột — chép lớp
              // nền sang ô thì `hover:` chỉ ăn khi trỏ đúng ô ấy, rê ở ô khác là hàng đổi
              // màu mà ô ghim vẫn trắng. Nhưng `inherit` trên một hàng TRONG SUỐT thì cho
              // ra trong suốt, và nội dung cuộn ngang hiện xuyên qua ô ghim. Vì vậy nền mặc
              // định `bg-white` dưới đây là điều kiện CẦN, không phải trang trí.
              const nenHang = customClass.length > 0
                ? ''
                : isSelected
                  ? 'bg-blue-50'
                  : 'bg-white';
              const clickable = onRowClick !== undefined && (rowClickable?.(row) ?? true);
              return (
                <tr
                  key={key}
                  data-testid={rowTestId?.(row)}
                  onClick={
                    clickable || rowHref
                      ? (e) =>
                          xuLyClickDong(e, {
                            mo: clickable ? () => onRowClick(row, e) : undefined,
                            href: rowHref ? () => rowHref(row) : undefined,
                          })
                      : undefined
                  }
                  onDoubleClick={onRowDoubleClick ? (e) => xuLyDoubleClickDong(e, () => onRowDoubleClick(row, e)) : undefined}
                  onAuxClick={rowHref ? (e) => xuLyAuxClickDong(e, () => rowHref(row)) : undefined}
                  className={`${rowHover} ${clickable || onRowDoubleClick ? 'cursor-pointer' : ''} ${
                    nenHang
                  } ${customClass}`.trim()}
                >
                  {bulkSelection && (
                    <BulkSelectionRowCell
                      id={String(key)}
                      selection={bulkSelection}
                      rowLabel={bulkRowLabel?.(row)}
                      ineligibleReason={bulkRowEligible?.(row) ?? null}
                      bgClass={NEN_O_GHIM}
                      canhTren={xuongDong}
                    />
                  )}
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`${col.cellClassName ?? oMacDinh} ${
                        col.sticky ? `${pinnedClass(col)} ${NEN_O_GHIM}` : ''
                      } ${col.thuGonTrenDienThoai ? LOP_THU_GON_DIEN_THOAI : oneLine ? ONE_LINE_CELL : ''}`.trim()}
                      style={pinnedLeft.has(col.key) ? { left: pinnedLeft.get(col.key) } : undefined}
                    >
                      <MatDoContext.Provider value={matDo}>{col.render(row)}</MatDoContext.Provider>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </StateCard>
  );
}
