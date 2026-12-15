/**
 * What a case's legal action puts on its entry and on the case itself: "Đang chờ duyệt: <action>" while a request that
 * touches the register waits for a decision or its execution (AC-35, AC-98); "Đã xác nhận hết thời hiệu" with the step
 * that follows once the expiry of a case under legal actions is confirmed (AC-43). Both go away by themselves: the label
 * is read from the requests, never stored.
 */
import { Link } from 'react-router-dom';
import { Hourglass } from 'lucide-react';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayEntryStatus, StayRegisterKind } from '@/shared/enums/generated';
import type { StayEntry, StayPendingAction } from '../types';
import { pendingActionLabel } from '../pendingActionLabel';
import { legalActionAddress } from './legalActionAddress';

const T = L.pending;
const BOX = 'flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900';

/** "Đang chờ duyệt: <action name>", with the way to the request. `caseId` is `null` where the page cannot link to it. */
export function PendingActionNotice({ pending, caseId }: { pending: StayPendingAction; caseId: string | null }) {
  return (
    <div data-testid="pending-action" role="status" className={BOX}>
      <Hourglass className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
      <p className="flex-1 font-medium">{pendingActionLabel(pending)}</p>
      {caseId && (
        <Link data-testid="pending-action-open" className="font-medium text-blue-700 hover:underline" to={legalActionAddress(caseId, pending.requestId)}>
          {T.openAction}
        </Link>
      )}
    </div>
  );
}

/** The expiry of a case's entry is confirmed and the entry stays in force: the discontinuation is the next step. */
export function ExpiryConfirmedNotice({
  entry,
}: {
  entry: Pick<StayEntry, 'register' | 'status' | 'caseId' | 'expiryConfirmed'>;
}) {
  if (
    !entry.expiryConfirmed ||
    entry.caseId === null ||
    entry.register !== StayRegisterKind.SUSPENSION ||
    entry.status !== StayEntryStatus.ACTIVE
  )
    return null;
  return (
    <div data-testid="expiry-confirmed" role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">
      <p className="font-medium">{T.expiryConfirmed}</p>
      <p>{T.expiryConfirmedNext}</p>
      <Link data-testid="expiry-confirmed-open" className="font-medium text-blue-700 hover:underline" to={legalActionAddress(entry.caseId)}>
        {T.openAction}
      </Link>
    </div>
  );
}
