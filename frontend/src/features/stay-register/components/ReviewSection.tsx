/**
 * The reviews of an entry on its form (S-07, "Rà soát"): the latest review that counts, the flag "Quá kỳ rà soát", the
 * button "Ghi nhận rà soát" for who holds `recordReview` of the register while the entry is in effect, and the list of
 * reviews with its only action, "Đính chính" (`ReviewList`). Shown in the form's own place for it, whichever tab or block
 * that is.
 */
import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BTN_SECONDARY } from '@/constants/styles';
import { usePermission } from '@/hooks/usePermission';
import { formatVNDate } from '@/lib/dates';
import { stayRegisterReview } from '@/locales/stayRegisterReview.vi';
import { StayEntryStatus, type StayRegisterKind } from '@/shared/enums/generated';
import { stayResourceOf } from '../formModel';
import { STAY_REVIEW_QUERY_KEYS, stayReviewApi } from '../review.api';
import { ReviewDialog } from './ReviewDialog';
import { ReviewList } from './ReviewList';

const T = stayRegisterReview.list;

interface Props {
  register: StayRegisterKind;
  entry: { id: string; code: string; status: StayEntryStatus; updatedAt: string };
  /** The entry changed (a review was written or corrected): every screen that shows it reads it again. */
  onChanged: () => void;
  /** The entry changed meanwhile: read it again. */
  onReload: () => void;
}

export function ReviewSection({ register, entry, onChanged, onReload }: Props) {
  const { permissions } = usePermission();
  const queryClient = useQueryClient();
  const [writing, setWriting] = useState(false);
  const history = useQuery({
    queryKey: STAY_REVIEW_QUERY_KEYS.history(entry.id),
    queryFn: () => stayReviewApi.history(entry.id),
    // The stamp of the entry moves with every review: never the rows of an earlier reading.
    staleTime: 0,
    retry: false,
  });

  const holds = permissions === null || permissions.includes(`recordReview:${stayResourceOf(register)}`);
  const open = entry.status === StayEntryStatus.ACTIVE;
  const canRecord = open && holds;

  const changed = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: STAY_REVIEW_QUERY_KEYS.history(entry.id) });
    onChanged();
  }, [queryClient, entry.id, onChanged]);

  return (
    <div data-testid="review-section" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {history.data && (
            <span data-testid="review-last" className="text-slate-700">
              {T.last}: {history.data.lastReviewedOn ? formatVNDate(history.data.lastReviewedOn) : T.never}
            </span>
          )}
          {history.data && open && (
            <span
              data-testid="review-overdue-flag"
              className={
                history.data.overdue
                  ? 'rounded bg-red-100 px-2 py-0.5 font-medium text-red-800'
                  : 'rounded bg-green-100 px-2 py-0.5 text-green-800'
              }
            >
              {history.data.overdue ? T.overdue : T.onTime}
            </span>
          )}
        </div>
        {canRecord && (
          <button type="button" data-testid="review-record" className={BTN_SECONDARY} onClick={() => setWriting(true)}>
            {T.record}
          </button>
        )}
      </div>

      {history.isLoading && <p className="text-sm text-slate-600">…</p>}
      {history.isError && (
        <div role="alert" data-testid="review-load-error" className="flex items-center gap-3 text-sm text-red-700">
          <p>{T.loadFailed}</p>
          <button type="button" className={BTN_SECONDARY} onClick={() => void history.refetch()}>
            {T.retry}
          </button>
        </div>
      )}
      {history.data && (
        <ReviewList
          items={history.data.items}
          correctable={canRecord ? { entryId: entry.id, updatedAt: entry.updatedAt } : null}
          onChanged={changed}
          onReload={onReload}
        />
      )}

      {writing && (
        <ReviewDialog
          target={{ kind: 'one', entry: { id: entry.id, code: entry.code, updatedAt: entry.updatedAt } }}
          onClose={() => setWriting(false)}
          onReload={onReload}
          onDone={() => {
            setWriting(false);
            changed();
          }}
        />
      )}
    </div>
  );
}
