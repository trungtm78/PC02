import { useCallback, useEffect, useRef, useState } from 'react';
import { petitionResultsApi, type ResultEntry, type ResultPage } from '../api/petitionResults';

type LoadStatus = 'loading' | 'ready' | 'failed';

export interface ResultHistoryState {
  status: LoadStatus;
  entries: ResultEntry[];
  total: number;
  hasMore: boolean;
  moreStatus: 'idle' | 'loading' | 'failed';
  reload(): void;
  loadMore(): void;
  /** Put an entry that has just been saved on top. */
  add(entry: ResultEntry): void;
}

interface Loaded {
  entries: ResultEntry[];
  total: number;
  nextCursor: number | null;
}

/** How often an open popup looks for the reports of others; two people of a unit often work on the same petition. */
export const REFRESH_EVERY_MS = 15_000;

/** The first page as it is now, over what is on screen: older pages already read stay, unless there is a gap between. */
function withFirstPage(prev: Loaded, page: ResultPage): Loaded {
  const fresh = page.data.filter((e) => !prev.entries.some((known) => known.id === e.id));
  if (fresh.length === 0) return prev;
  if (fresh.length === page.data.length && page.nextCursor !== null)
    return { entries: page.data, total: page.total, nextCursor: page.nextCursor };
  return {
    entries: [...fresh, ...prev.entries].sort((a, b) => b.seq - a.seq),
    total: Math.max(prev.total, page.total),
    nextCursor: prev.nextCursor,
  };
}

const NOTHING: Loaded = { entries: [], total: 0, nextCursor: null };

/** The reports of one petition, newest first, a page at a time. */
export function useResultHistory(petitionId: string): ResultHistoryState {
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [moreStatus, setMoreStatus] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [loaded, setLoaded] = useState<Loaded>(NOTHING);
  const [round, setRound] = useState(0);
  /** Answers of an earlier round (another petition, a reload) are dropped. */
  const current = useRef(0);

  useEffect(() => {
    const mine = ++current.current;
    petitionResultsApi
      .list(petitionId)
      .then((page) => {
        if (current.current !== mine) return;
        setLoaded({ entries: page.data, total: page.total, nextCursor: page.nextCursor });
        setStatus('ready');
      })
      .catch(() => {
        if (current.current === mine) setStatus('failed');
      });
    return () => {
      current.current += 1;
    };
  }, [petitionId, round]);

  // Somebody else may report while the popup is open: their entry shows, and "the latest" moves to it, without a word
  // and without touching what is being typed. A failure is left for the next turn; the list on screen is still true.
  useEffect(() => {
    if (status !== 'ready') return undefined;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      const mine = current.current;
      petitionResultsApi
        .list(petitionId)
        .then((page) => {
          if (current.current === mine) setLoaded((prev) => withFirstPage(prev, page));
        })
        .catch(() => {});
    };
    const timer = setInterval(refresh, REFRESH_EVERY_MS);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [petitionId, status]);

  const reload = useCallback(() => {
    setStatus('loading');
    setMoreStatus('idle');
    setRound((n) => n + 1);
  }, []);

  const loadMore = () => {
    if (loaded.nextCursor === null || moreStatus === 'loading') return;
    const mine = current.current;
    setMoreStatus('loading');
    petitionResultsApi
      .list(petitionId, loaded.nextCursor)
      .then((page) => {
        if (current.current !== mine) return;
        setLoaded((prev) => {
          const known = new Set(prev.entries.map((e) => e.id));
          return {
            entries: [...prev.entries, ...page.data.filter((e) => !known.has(e.id))],
            total: Math.max(prev.total, page.total),
            nextCursor: page.nextCursor,
          };
        });
        setMoreStatus('idle');
      })
      .catch(() => {
        if (current.current === mine) setMoreStatus('failed');
      });
  };

  const add = (entry: ResultEntry) => {
    const newest = loaded.entries[0]?.seq ?? 0;
    // Not loaded, or somebody else reported meanwhile: the list on screen has a gap, so it is read again.
    if (status !== 'ready' || entry.seq > newest + 1) {
      reload();
      return;
    }
    setLoaded((prev) =>
      prev.entries.some((e) => e.id === entry.id)
        ? prev
        : { ...prev, entries: [entry, ...prev.entries], total: prev.total + 1 },
    );
  };

  return {
    status,
    entries: loaded.entries,
    total: loaded.total,
    hasMore: loaded.nextCursor !== null,
    moreStatus,
    reload,
    loadMore,
    add,
  };
}
