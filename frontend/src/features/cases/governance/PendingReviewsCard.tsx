/**
 * The legal actions that wait for this person's opinion, on the first screen with their number (QR-16). The server says
 * which they are. Nothing is drawn when none waits or the person may not read them; a load that failed says so.
 */
import { formatHoSoCode } from '@/components/shared/ListPageShell/hoSoCode';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { pendingReviews as T } from '@/locales/pendingReviews.vi';

interface Waiting {
  total: number;
  items: {
    requestId: string;
    caseId: string;
    caseCode: string | null;
    actionCode: string;
    actionLabel: string | null;
  }[];
}

export function PendingReviewsCard() {
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    api
      .get<{ data: Waiting }>('/cases/governance/pending-reviews')
      .then((res) => {
        if (!active) return;
        setWaiting(res.data.data);
        setFailed(false);
      })
      .catch((error: { response?: { status?: number } }) => {
        if (active) setFailed(error?.response?.status !== 403);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  if (failed)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        <span>{T.failed}</span>
        <button type="button" className="font-medium underline" onClick={retry}>
          {T.retry}
        </button>
      </div>
    );
  if (!waiting?.total) return null;
  const rest = waiting.total - waiting.items.length;
  return (
    <section data-testid="pending-reviews" className="rounded-lg border border-amber-200 bg-amber-50 p-4">
      <h2 className="text-sm font-semibold text-amber-900">{T.title(waiting.total)}</h2>
      <ul className="mt-2 space-y-1">
        {waiting.items.map((item) => (
          <li key={item.requestId}>
            <Link
              className="text-sm font-medium text-blue-700 underline"
              to={`/cases/${item.caseId}/governance?tab=legal&action=${item.requestId}`}
            >
              {[item.actionLabel ?? T.someAction, formatHoSoCode(item.caseCode)].filter(Boolean).join(' · ')}
            </Link>
          </li>
        ))}
      </ul>
      {rest > 0 && <p className="mt-2 text-xs text-amber-900">{T.more(rest)}</p>}
    </section>
  );
}
