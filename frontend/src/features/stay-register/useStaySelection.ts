import { useCallback, useMemo, useState } from 'react';
import { useBulkSelection, type UseBulkSelectionResult } from '@/features/_shared/bulk/useBulkSelection';
import { stayRegisterApi } from './api';
import { STAY_LIST_MAX_PAGE_SIZE, STAY_SELECT_ALL_MAX } from './bulk.api';
import type { StayListItem, StayListQuery } from './types';

/**
 * The rows ticked on a register list, and the way to tick every row that matches the filters (J-03): the header tick
 * takes the rows of the page, the notice under the bar offers the rest. A row needs its stamp (BR-20) for every command, so
 * "all matching" reads the rows themselves, not only their ids, in the order of the list.
 */
export interface StaySelection {
  selection: UseBulkSelectionResult;
  /** The rows ticked, with the stamps they were read with: those of the page and those read for "all matching". */
  chosen: StayListItem[];
  /** Every row that matches is ticked, read in from beyond the page. */
  allMatching: boolean;
  /** Whether the rows are being read. */
  reading: boolean;
  /** The rows could not be read: nothing was added to the ticks of the page. */
  failed: boolean;
  selectAllMatching: () => Promise<void>;
}

interface Options {
  rows: StayListItem[];
  /** What makes a new selection: another tab, filter, order or page. */
  resetKey: string;
  /** How many rows match the filters. */
  total: number;
  /** The query of the list as it is now, without the page. */
  query: StayListQuery;
}

/** Every matching row, `STAY_LIST_MAX_PAGE_SIZE` a request, of the list as `query` filters and orders it. */
async function readMatching(query: StayListQuery, total: number): Promise<StayListItem[]> {
  const found: StayListItem[] = [];
  for (let page = 1; found.length < total; page += 1) {
    const part = await stayRegisterApi.list({ ...query, page, pageSize: STAY_LIST_MAX_PAGE_SIZE });
    if (part.items.length === 0) break;
    found.push(...part.items);
  }
  return found;
}

export function useStaySelection({ rows, resetKey, total, query }: Options): StaySelection {
  const [matching, setMatching] = useState<StayListItem[]>([]);
  const [reading, setReading] = useState(false);
  const [failed, setFailed] = useState(false);
  // The rows read are kept beside the ticks; `fetchAllIdsMatchingFilter` is how the shared hook asks for them.
  const readAll = useCallback(async () => {
    const found = await readMatching(query, total);
    setMatching(found);
    return found.map((row) => row.id);
  }, [query, total]);
  const selection = useBulkSelection<StayListItem>({
    rowKey: 'id',
    pageRows: rows,
    resetKey,
    totalCountMatchingFilter: total,
    fetchAllIdsMatchingFilter: readAll,
  });

  const chosen = useMemo(() => {
    const pool = new Map<string, StayListItem>();
    for (const row of [...matching, ...rows]) if (!pool.has(row.id)) pool.set(row.id, row);
    return [...pool.values()].filter((row) => selection.isSelected(row.id));
  }, [matching, rows, selection]);

  const selectAllMatching = useCallback(async () => {
    if (total > STAY_SELECT_ALL_MAX) return;
    setReading(true);
    setFailed(false);
    try {
      await selection.selectAllMatchingFilter();
    } catch {
      setFailed(true);
    } finally {
      setReading(false);
    }
  }, [selection, total]);

  return { selection, chosen, allMatching: selection.mode === 'all-matching-filter', reading, failed, selectAllMatching };
}
