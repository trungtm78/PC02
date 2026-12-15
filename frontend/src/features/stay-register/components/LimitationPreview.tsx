/**
 * The limitation of an entry as its form shows it (AC-15, AC-45 to AC-48): the date and the line that explains it, read
 * from the server's one rule while the cells are filled, before anything is saved. A limitation that is stored and not
 * computed (set by hand, "Không áp dụng", or frozen at the end of the entry) is shown as it is, and asks nothing.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { BTN_SECONDARY, LABEL_BASE } from '@/constants/styles';
import { formatVNDate } from '@/lib/dates';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayLimitationMode, type CapDoToiPham } from '@/shared/enums/generated';
import { STAY_QUERY_KEYS, stayRegisterApi } from '../api';
import type { StayLimitationPreview } from '../types';

const T = L.limitation;

/** A limitation as the entry stores it, when it is not the rule's to compute. */
export interface StoredLimitation {
  mode: StayLimitationMode;
  endsOn: string | null;
  reason: string | null;
  /** The entry has ended: the date is the one it ended with, whatever its cells say now. */
  ended?: boolean;
}

export interface LimitationPreviewProps {
  /** The cells as the form holds them; '' is empty. */
  severity: CapDoToiPham | '';
  occurredOn: string;
  receivedOn: string;
  stored?: StoredLimitation | null;
  /** The case's field policy hides the limitation from this person: nothing is computed from cells they cannot read. */
  restricted?: boolean;
}

/** True when the stored value stands in place of a computation. */
function holdsStored(stored: StoredLimitation | null | undefined): stored is StoredLimitation {
  return (
    !!stored &&
    (stored.ended === true ||
      stored.mode === StayLimitationMode.MANUAL ||
      stored.mode === StayLimitationMode.NOT_APPLICABLE)
  );
}

function Explanation({ preview }: { preview: Extract<StayLimitationPreview, { status: 'COMPUTED' }> }) {
  const { anchor, anchorOn, years } = preview.explanation;
  return (
    <p data-testid="limitation-explanation" className="text-sm text-slate-600">
      {T.explanation(T.anchors[anchor], formatVNDate(anchorOn), years)}
    </p>
  );
}

function Computed({ preview }: { preview: Extract<StayLimitationPreview, { status: 'COMPUTED' }> }) {
  return (
    <>
      <p className="flex flex-wrap items-center gap-2">
        <span data-testid="limitation-date" className="text-lg font-semibold text-slate-900">
          {formatVNDate(preview.endsOn)}
        </span>
        {preview.mode === 'PROVISIONAL' && (
          <span
            data-testid="limitation-provisional"
            className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800"
          >
            {T.provisional}
          </span>
        )}
      </p>
      <Explanation preview={preview} />
      {preview.mode === 'PROVISIONAL' && <p className="text-xs text-slate-600">{T.provisionalHint}</p>}
    </>
  );
}

function Stored({ stored }: { stored: StoredLimitation }) {
  if (stored.mode === StayLimitationMode.NOT_APPLICABLE) {
    return (
      <>
        <p data-testid="limitation-not-applicable" className="text-lg font-semibold text-slate-700">
          {T.notApplicable}
        </p>
        <p className="text-xs text-slate-600">{T.notApplicableHint}</p>
        {stored.reason && <p className="text-sm text-slate-600">{T.reason(stored.reason)}</p>}
      </>
    );
  }
  return (
    <>
      <p className="flex flex-wrap items-center gap-2">
        <span data-testid="limitation-date" className="text-lg font-semibold text-slate-900">
          {stored.endsOn ? formatVNDate(stored.endsOn) : T.insufficient}
        </span>
        {stored.mode === StayLimitationMode.MANUAL && (
          <span
            data-testid="limitation-by-hand"
            className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-xs font-medium text-blue-800"
          >
            {T.byHand}
          </span>
        )}
        {stored.mode === StayLimitationMode.PROVISIONAL && (
          <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800">
            {T.provisional}
          </span>
        )}
      </p>
      {stored.reason && <p className="text-sm text-slate-600">{T.reason(stored.reason)}</p>}
      {stored.ended && <p className="text-xs text-slate-600">{T.ended}</p>}
    </>
  );
}

export function LimitationPreview({ severity, occurredOn, receivedOn, stored, restricted }: LimitationPreviewProps) {
  const storedValue = holdsStored(stored) ? stored : null;
  const computes = !restricted && !storedValue;
  const input = { severity: severity || null, occurredOn: occurredOn || null, receivedOn: receivedOn || null };
  const preview = useQuery({
    queryKey: [...STAY_QUERY_KEYS.all, 'limitation-preview', input],
    queryFn: () => stayRegisterApi.previewLimitation(input),
    enabled: computes,
    retry: false,
    // The years are a setting: read each time the cells change, and the earlier answer stays up while the next comes.
    staleTime: 0,
    placeholderData: keepPreviousData,
  });

  let body;
  if (restricted) {
    body = (
      <p data-testid="limitation-restricted" className="text-sm text-slate-600">
        {L.restricted}
      </p>
    );
  } else if (storedValue) {
    body = <Stored stored={storedValue} />;
  } else if (preview.data?.status === 'COMPUTED') {
    body = <Computed preview={preview.data} />;
  } else if (preview.data?.status === 'INSUFFICIENT') {
    const needs = preview.data.missing.map((gap) => (gap === 'SEVERITY' ? T.needSeverity : T.needDates));
    body = (
      <p data-testid="limitation-insufficient" className="text-sm text-slate-700">
        <span className="font-semibold">{T.insufficient}</span>
        {needs.length > 0 && <span>. {T.needs(needs.join(', '))}</span>}
      </p>
    );
  } else if (preview.isError) {
    body = (
      <div data-testid="limitation-failed" role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700">
        <p className="flex-1">{T.failed}</p>
        <button type="button" className={BTN_SECONDARY} onClick={() => void preview.refetch()}>
          {T.retry}
        </button>
      </div>
    );
  } else {
    body = (
      <p data-testid="limitation-loading" className="flex items-center gap-2 text-sm text-slate-600">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        {T.calculating}
      </p>
    );
  }

  return (
    <div data-testid="limitation-preview" className="space-y-1" aria-live="polite">
      <span className={LABEL_BASE}>{T.endsOn}</span>
      {body}
    </div>
  );
}
