/**
 * Why "Phục hồi" of a case or an incident would be refused on the dates of its register entry, asked before any cell
 * is typed (BR-32). The words are those of the register entry's own screen (`RestoreBlockedNotice`).
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { STAY_QUERY_KEYS } from './api';
import type { StayRestoreBlock } from './types';

export type RestorableRecord = 'cases' | 'incidents';

/** The read alone, for a screen with no query client of its own. `null`: nothing stands in the way, or not known. */
export async function readRestoreBlock(kind: RestorableRecord, id: string): Promise<StayRestoreBlock | null> {
  const res = await api.get<{ data?: { restoreBlock?: StayRestoreBlock | null } }>(
    `/${kind}/${encodeURIComponent(id)}/stay-restore-block`,
  );
  return res.data?.data?.restoreBlock ?? null;
}

/**
 * `block` is `null` when a restoration may be asked, also where the answer could not be read: the server judges the
 * restoration again when it is sent. `pending` while the answer is on its way.
 */
export function useRecordRestoreBlock(kind: RestorableRecord, id: string, enabled: boolean) {
  const read = useQuery({
    queryKey: [...STAY_QUERY_KEYS.all, 'restore-block', kind, id],
    queryFn: () => readRestoreBlock(kind, id),
    enabled,
    retry: false,
    staleTime: 0,
  });
  return { block: enabled ? (read.data ?? null) : null, pending: enabled && read.isLoading };
}
