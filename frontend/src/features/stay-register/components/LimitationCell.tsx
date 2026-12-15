/**
 * The "Thời hiệu" cell of a register list (AC-05): the last day of the limitation, then the level of BR-10 as a colour
 * WITH its words ("Đỏ · còn 2 tháng 3 ngày", "Đã hết 12 ngày"). The level is judged by the server; a row without one
 * (ended, or not yet near its end) has no colour. A date counted from the day of receipt is marked "Tạm tính".
 *
 * The discontinuation register has no level and no colour (BR-29, AC-97): its rows carry `limitationState` and the cell
 * says "Còn thời hiệu tới …" or "Đã hết thời hiệu" in words alone.
 */
import { DateCell } from '@/components/shared/ListPageShell';
import { formatVNDate } from '@/lib/dates';
import { stayDiscontinuation } from '@/locales/stayDiscontinuation.vi';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayAlertLevel, StayLimitationMode } from '@/shared/enums/generated';
import type { StayAlert, StayListItem } from '../types';

const T = L.list.limitation;

const COLOURS: Record<Exclude<StayAlertLevel, 'NONE'>, string> = {
  [StayAlertLevel.GREEN]: 'border-green-200 bg-green-50 text-green-800',
  [StayAlertLevel.YELLOW]: 'border-amber-200 bg-amber-50 text-amber-800',
  [StayAlertLevel.RED]: 'border-red-200 bg-red-50 text-red-700',
  [StayAlertLevel.EXPIRED]: 'border-red-300 bg-red-100 text-red-900',
};

function words({ level, timeLeft }: StayAlert): string {
  if (timeLeft.kind === 'OVERDUE') return T.overdue(timeLeft.days);
  const left = timeLeft.months || timeLeft.days ? T.remaining(timeLeft.months, timeLeft.days) : T.lastDay;
  return `${L.list.filters.alertLevels[level]} · ${left}`;
}

/** The level of the alert as a colour WITH its words; nothing for a row or an entry that has no level. */
export function LimitationAlertBadge({ alert }: { alert: StayAlert | null | undefined }) {
  if (!alert || alert.level === StayAlertLevel.NONE) return null;
  return (
    <span
      data-level={alert.level}
      className={`rounded border px-1.5 py-0.5 text-xs font-medium whitespace-normal ${COLOURS[alert.level]}`}
    >
      {words(alert)}
    </span>
  );
}

export function LimitationCell({
  row,
}: {
  row: Pick<StayListItem, 'limitationEndsOn' | 'limitationMode' | 'alert'> & Partial<Pick<StayListItem, 'limitationState'>>;
}) {
  const { limitationEndsOn, limitationMode, alert, limitationState } = row;
  if (limitationMode === StayLimitationMode.NOT_APPLICABLE)
    return <span className="text-slate-600">{T.notApplicable}</span>;
  if (!limitationEndsOn) return <span className="text-slate-500">{T.insufficient}</span>;
  if (limitationState) {
    const words = stayDiscontinuation.list.limitation;
    return (
      <div className="flex flex-col items-start gap-1">
        {limitationState === 'RUNNING' ? (
          <span data-state={limitationState} className="text-slate-800">
            {words.running(formatVNDate(limitationEndsOn))}
          </span>
        ) : (
          <>
            <DateCell value={limitationEndsOn} />
            <span data-state={limitationState} className="font-medium text-slate-900">
              {words.expired}
            </span>
          </>
        )}
        {limitationMode === StayLimitationMode.PROVISIONAL && (
          <span className="text-xs italic text-slate-600">{T.provisional}</span>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <DateCell value={limitationEndsOn} />
      <LimitationAlertBadge alert={alert} />
      {limitationMode === StayLimitationMode.PROVISIONAL && (
        <span className="text-xs italic text-slate-600">{T.provisional}</span>
      )}
    </div>
  );
}
