import { type ReactNode } from 'react';
import { type LucideIcon } from 'lucide-react';
import { STATS_CARD, A11Y_FOCUS_RING } from '@/constants/styles';

export interface StatCard {
  label: string;
  value: number | null;
  icon: LucideIcon;
  iconBgClass: string;
  iconColorClass: string;
  valueColorClass: string;
  /**
   * Khoá nhóm trạng thái để lọc khi bấm thẻ (drill-down). `null` = thẻ "Tổng" (bỏ lọc).
   *
   * Có mặt + trang truyền `onCardSelect` thì thẻ mới bấm được. Không có thì thẻ render
   * y hệt trước đây — 16+ trang khác đang dùng component này không đổi một byte DOM nào.
   */
  filterValue?: string | null;
  /** `data-testid` of the card, for a screen whose tests must find one card among several. */
  testId?: string;
}

export interface StatsCardsStripProps {
  cards: StatCard[];
  loading?: boolean;
  /**
   * The numbers could not be read. Each card says "—" (never a skeleton that waits for ever, never a 0 that reads as an
   * answer) and none can be clicked: a filter chosen by a number that is not there is a filter of nothing.
   */
  failed?: boolean;
  className?: string;
  /** Nhóm đang lọc. `null`/bỏ trống = không lọc → thẻ "Tổng" tự sáng. */
  activeValue?: string | null;
  /** Truyền vào để bật drill-down. Không truyền = thẻ chỉ để xem như cũ. */
  onCardSelect?: (filterValue: string | null) => void;
  /**
   * Nhãn kỳ thống kê đang áp, vd "Tháng 8/2026".
   *
   * Bắt buộc phải hiện khi con số bị giới hạn theo kỳ: không có nhãn thì cán bộ thấy 128 mà
   * không biết vì sao không phải 4.717, và kết luận hệ thống đếm sai.
   */
  periodLabel?: string | null;
  /**
   * Clicking the chosen card again clears the filter (`onCardSelect(null)`). For a strip with no "total" card, where
   * the chosen card is the only way back. Left out: the chosen card is inert, as on every other screen.
   */
  allowDeselect?: boolean;
  /** The grid of the cards. Left out: two columns on a phone, five on a desktop, with the page's side padding. */
  gridClassName?: string;
}

function CardValue({
  value,
  valueColorClass,
  loading,
  failed,
}: {
  value: number | null;
  valueColorClass: string;
  loading: boolean;
  failed: boolean;
}): ReactNode {
  if (failed) return <p className="text-2xl font-bold mt-1 text-slate-400">—</p>;
  if (loading || value === null) {
    return <div className="h-8 w-12 bg-slate-200 rounded animate-pulse mt-1" />;
  }
  return <p className={`text-2xl font-bold mt-1 ${valueColorClass}`}>{value}</p>;
}

function CardBody({ card, loading, failed }: { card: StatCard; loading: boolean; failed: boolean }): ReactNode {
  return (
    <div className="flex items-center justify-between">
      <div>
        <p className="text-sm text-slate-600">{card.label}</p>
        <CardValue value={card.value} valueColorClass={card.valueColorClass} loading={loading} failed={failed} />
      </div>
      <div className={`w-12 h-12 ${card.iconBgClass} rounded-lg flex items-center justify-center`}>
        <card.icon className={`w-6 h-6 ${card.iconColorClass}`} />
      </div>
    </div>
  );
}

export function StatsCardsStrip({
  cards,
  loading = false,
  failed = false,
  className,
  activeValue,
  onCardSelect,
  periodLabel,
  allowDeselect = false,
  gridClassName = 'grid grid-cols-2 md:grid-cols-5 gap-4 px-6 py-4',
}: StatsCardsStripProps) {
  return (
    <div className={className ?? ''}>
      {periodLabel && (
        <p
          data-testid="stats-period-label"
          className="px-6 pt-4 text-xs font-medium text-slate-500"
        >
          Thống kê: <span className="text-slate-700">{periodLabel}</span>
        </p>
      )}
      <div className={gridClassName}>
      {cards.map((card, i) => {
        const interactive = onCardSelect != null && 'filterValue' in card;
        if (!interactive) {
          return (
            <div key={card.filterValue ?? card.label ?? i} className={STATS_CARD} data-testid={card.testId}>
              <CardBody card={card} loading={loading} failed={failed} />
            </div>
          );
        }

        // Thẻ "Tổng" mang filterValue null nên tự sáng khi không lọc gì — không cần nhánh riêng.
        const isActive = (card.filterValue ?? null) === (activeValue ?? null);
        // Chặn bấm khi đang tải: lọc theo con số chưa tải xong là vô nghĩa.
        const blocked = (isActive && !allowDeselect) || loading || failed;

        return (
          <button
            key={card.filterValue ?? card.label ?? i}
            type="button"
            // KHÔNG dùng thuộc tính `disabled`: trình duyệt sẽ vứt focus về <body> ngay khi
            // bấm và loại thẻ khỏi thứ tự Tab, khiến người dùng bàn phím mất dấu đang lọc gì.
            // aria-disabled giữ nguyên hành vi "không bấm được" mà không hỏng điều hướng.
            aria-disabled={blocked}
            aria-pressed={isActive}
            data-testid={card.testId}
            onClick={() => {
              if (blocked) return;
              onCardSelect(isActive ? null : (card.filterValue ?? null));
            }}
            className={[
              STATS_CARD,
              A11Y_FOCUS_RING,
              'text-left w-full transition-colors',
              isActive ? 'ring-2 ring-blue-500 border-blue-300' : 'hover:bg-slate-50',
              loading && !isActive ? 'cursor-default' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <CardBody card={card} loading={loading} failed={failed} />
          </button>
        );
      })}
      </div>
    </div>
  );
}
