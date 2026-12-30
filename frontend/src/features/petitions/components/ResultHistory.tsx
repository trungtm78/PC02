import { petitionResults } from '@/locales/petitionResults.vi';
import { BTN_SECONDARY } from '@/constants/styles';
import { formatReportedAt } from '../reportedAt';
import { RESULT_SOURCE, type ResultEntry } from '../api/petitionResults';
import type { ResultHistoryState } from './useResultHistory';

const L = petitionResults.history;

function whoReported(entry: ResultEntry): string {
  const names = [entry.enteredBy?.name, entry.enteredTeam?.name].filter(Boolean);
  if (names.length > 0) return names.join(', ');
  return entry.source === RESULT_SOURCE.IMPORT ? L.imported : L.unknownPerson;
}

function Entry({ entry }: { entry: ResultEntry }) {
  const legacy = entry.source === RESULT_SOURCE.LEGACY;
  return (
    <li className="py-3" data-testid={`result-entry-${entry.seq}`}>
      <p className="text-xs text-slate-500">
        {legacy ? (
          L.legacy
        ) : (
          <>
            <span className="font-semibold text-slate-700">{formatReportedAt(entry.reportedAt)}</span>
            {' · '}
            {whoReported(entry)}
          </>
        )}
      </p>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-800">{entry.content}</p>
    </li>
  );
}

/** Every report of a petition, newest first. A report is never edited or deleted, so an entry has no button. */
export function ResultHistory({ history }: { history: ResultHistoryState }) {
  const { status, entries, total, hasMore, moreStatus, reload, loadMore } = history;
  return (
    <section aria-label={L.title} data-testid="result-history">
      <h3 className="text-sm font-semibold text-slate-800">
        {L.title}
        {status === 'ready' && total > 0 && <span className="ml-2 font-normal text-slate-500">{L.count(total)}</span>}
      </h3>
      {status === 'loading' && (
        <p role="status" className="py-3 text-sm text-slate-500">
          {L.loading}
        </p>
      )}
      {status === 'failed' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 py-3 text-sm text-red-700">
          <span>{L.failed}</span>
          <button type="button" onClick={reload} className={BTN_SECONDARY} data-testid="result-history-retry">
            {L.retry}
          </button>
        </div>
      )}
      {status === 'ready' && entries.length === 0 && <p className="py-3 text-sm text-slate-500">{L.empty}</p>}
      {status === 'ready' && entries.length > 0 && (
        <>
          <ol className="divide-y divide-slate-200">
            {entries.map((entry) => (
              <Entry key={entry.id} entry={entry} />
            ))}
          </ol>
          {moreStatus === 'failed' && (
            <p role="alert" className="pb-2 text-sm text-red-700">
              {L.moreFailed}
            </p>
          )}
          {hasMore && (
            <button
              type="button"
              onClick={loadMore}
              disabled={moreStatus === 'loading'}
              className={BTN_SECONDARY}
              data-testid="result-history-more"
            >
              {moreStatus === 'loading' ? L.loadingMore : moreStatus === 'failed' ? L.retry : L.more(total - entries.length)}
            </button>
          )}
        </>
      )}
    </section>
  );
}
