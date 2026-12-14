/**
 * The line a dialog that suspends a record AGAIN shows when the limitation of the entry before was set by hand (AC-123,
 * BR-34): "Lần trước đã sửa tay: <ngày>, lý do <…>". It only says so. The limitation of the new entry is the one the rule
 * computes, and nothing of the old value is put in a cell: whoever may adjust the limitation sets it by hand again, as
 * on any entry.
 *
 * The server answers the hint to who reads that earlier entry and its limitation (BR-18), and `null` to everybody else,
 * so a person who may not read it sees nothing, exactly as for a record that was never suspended. A failed read draws
 * nothing and no alarm either: the hint is a suggestion and the dialog does not depend on it.
 */
import { useQuery } from '@tanstack/react-query';
import { formatVNDate } from '@/lib/dates';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import type { StayRegisterKind } from '@/shared/enums/generated';
import { STAY_QUERY_KEYS, stayRegisterApi } from '../api';

const T = L.limitation.previousManual;

export interface PreviousManualLimitationHintProps {
  register: StayRegisterKind;
  /** The record the dialog is opened on: an incident or a case. */
  incidentId?: string;
  caseId?: string;
}

export function PreviousManualLimitationHint({ register, incidentId, caseId }: PreviousManualLimitationHintProps) {
  const recordId = incidentId ?? caseId;
  const hint = useQuery({
    queryKey: [...STAY_QUERY_KEYS.all, 'previous-manual-limitation', register, incidentId ?? null, caseId ?? null],
    queryFn: () => stayRegisterApi.previousManualLimitation({ register, incidentId, caseId }),
    enabled: !!recordId,
    retry: false,
    // Read again each time a dialog opens: an entry may have been adjusted since.
    staleTime: 0,
  });
  const previous = hint.data?.previousManualLimitation;
  if (!previous) return null;
  const said =
    previous.mode === 'NOT_APPLICABLE' || !previous.endsOn
      ? T.notApplicable(previous.reason)
      : T.byHand(formatVNDate(previous.endsOn), previous.reason);
  return (
    <div
      data-testid="previous-manual-limitation"
      role="note"
      className="space-y-1 rounded border border-blue-200 bg-blue-50 p-2 text-sm text-blue-900"
    >
      <p>{said}</p>
      <p className="text-xs text-blue-800">{T.byRule}</p>
    </div>
  );
}
