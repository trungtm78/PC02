/**
 * <ListPageShell.Toolbar> — search input + filter toggle + reset button.
 *
 * Children (optional) = advanced filter content rendered trong CSS grid
 * accordion (FILTER_ACCORDION_* tokens). Toggle button có aria-expanded.
 *
 * Reset button conditional (activeFilterCount > 0 + onResetFilters provided).
 */
import { useState, useId, useRef, type ReactNode } from 'react';
import { Search, SlidersHorizontal, RotateCcw } from 'lucide-react';
import {
  INPUT_WITH_ICON,
  ICON_INPUT_POSITION,
  BTN_OUTLINE_SLATE,
  BTN_OUTLINE_BLUE,
  FILTER_ACCORDION_COLLAPSED,
  FILTER_ACCORDION_EXPANDED,
  FILTER_ACCORDION_CONTENT,
  A11Y_FOCUS_RING,
  TOOLBAR_CARD,
  TOOLBAR_STRIP,
} from '@/constants/styles';
import { useOChuDongBo } from './useOChuDongBo';

const KHONG_LAM_GI = () => {};

export interface ToolbarProps {
  searchValue?: string;
  onSearchChange?(value: string): void;
  /**
   * Ô tìm kiếm thay cho ô chữ mặc định (vd ô thẻ `OTimKiemThe`). Có slot thì `searchValue`,
   * `onSearchChange`, `searchPlaceholder` không dùng — trang không bao giờ có hai ô tìm kiếm.
   */
  searchSlot?: ReactNode;
  searchPlaceholder?: string;
  /** Số filter đang active (hiển thị badge cạnh nút "Bộ lọc"). */
  activeFilterCount?: number;
  /** Callback khi user click "Xóa lọc" — only rendered nếu activeFilterCount > 0. */
  onResetFilters?(): void;
  /** Advanced filter content rendered trong accordion khi expanded. */
  children?: ReactNode;
  /** Khi true: render như card với shadow thay vì border-bottom strip. */
  cardStyle?: boolean;
  /**
   * Nút chọn cột hiển thị, đặt cạnh nút "Bộ lọc".
   *
   * Ở thanh công cụ chứ không ở góc phải hàng tiêu đề như Odoo: bảng cuộn ngang, nút ở hàng
   * tiêu đề sẽ trôi khỏi màn hình đúng lúc người dùng cần nó nhất.
   */
  columnPicker?: ReactNode;
}

export function Toolbar({
  searchValue = '',
  onSearchChange = KHONG_LAM_GI,
  searchSlot,
  searchPlaceholder = 'Tìm kiếm...',
  activeFilterCount = 0,
  onResetFilters,
  children,
  cardStyle,
  columnPicker,
}: ToolbarProps) {
  const [expanded, setExpanded] = useState(false);
  const filterPanelId = useId();
  const ref = useRef<HTMLDivElement>(null);
  // `searchValue` của sáu màn danh sách đọc từ URL và về trễ — xem `useOChuDongBo`.
  const oTimKiem = useOChuDongBo(searchValue, onSearchChange);

  const hasAdvancedFilters = children != null;
  const showReset = activeFilterCount > 0 && onResetFilters != null;
  // Row 1 is only rendered when there's at least one button to show.
  // Without this guard, an empty Row 1 creates ~16px dead space above search.
  const hasRow1 = hasAdvancedFilters || showReset || columnPicker != null;

  return (
    <div
      ref={ref}
      data-testid="list-page-shell-toolbar"
      className={cardStyle ? TOOLBAR_CARD : TOOLBAR_STRIP}
    >
      {/* Row 1: Action buttons — Filter left, Reset right (matches KN VKS pattern) */}
      {hasRow1 && <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {hasAdvancedFilters && (
            <button
              type="button"
              data-testid="list-page-shell-filter-toggle"
              aria-expanded={expanded}
              aria-controls={filterPanelId}
              onClick={() => setExpanded((v) => !v)}
              className={`${activeFilterCount > 0 ? BTN_OUTLINE_BLUE : BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING} flex items-center gap-2`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Bộ lọc</span>
              {activeFilterCount > 0 && (
                <span
                  data-testid="list-page-shell-filter-count"
                  className="inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded-full bg-blue-600 text-white text-xs font-semibold"
                >
                  {activeFilterCount}
                </span>
              )}
            </button>
          )}
          {columnPicker}
        </div>

        {showReset && (
          <button
            type="button"
            data-testid="list-page-shell-reset-filters"
            onClick={onResetFilters}
            className={`${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING} flex items-center gap-2`}
          >
            <RotateCcw className="w-4 h-4" />
            <span>Xóa lọc</span>
          </button>
        )}
      </div>}

      {/* Row 2: Search input — full width below action row (mt-4 only when Row 1 exists) */}
      <div className={hasRow1 ? "relative mt-4" : "relative"}>
        {searchSlot ?? (
          <>
            <Search className={ICON_INPUT_POSITION} aria-hidden="true" />
            <input
              type="search"
              role="searchbox"
              aria-label="Tìm kiếm trong danh sách"
              value={oTimKiem.value}
              onChange={oTimKiem.onChange}
              onCompositionStart={oTimKiem.onCompositionStart}
              onCompositionEnd={oTimKiem.onCompositionEnd}
              placeholder={searchPlaceholder}
              className={`${INPUT_WITH_ICON} ${A11Y_FOCUS_RING}`}
            />
          </>
        )}
      </div>

      {/* Filter accordion — below search */}
      {hasAdvancedFilters && (
        <div
          id={filterPanelId}
          // Collapsed to zero height is not hidden from the keyboard: inert takes the closed panel out of the Tab order.
          inert={!expanded}
          className={`${expanded ? FILTER_ACCORDION_EXPANDED : FILTER_ACCORDION_COLLAPSED} mt-3`}
        >
          <div className={FILTER_ACCORDION_CONTENT}>{children}</div>
        </div>
      )}
    </div>
  );
}
