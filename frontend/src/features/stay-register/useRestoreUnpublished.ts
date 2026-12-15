/**
 * What the legal actions of a case say about "Phục hồi" of an entry about it: whether the case is under them (the
 * restoration is then only drafted), and whether it is out of use because no published rule version names the restoring
 * action yet (BR-42, AC-113). Read by the entry page, which locks its button, and by the restore dialog.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { StayRegisterKind } from '@/shared/enums/generated';

type RestoreEntry = { caseId?: string | null; register?: StayRegisterKind } | null | undefined;

function useRestoreReadiness(entry: RestoreEntry, enabled: boolean) {
  const caseId = entry?.caseId ?? '';
  return useQuery({
    queryKey: ['cases', caseId, 'restore-readiness'],
    queryFn: async () => {
      const res = await api.get<{ data: { governed?: boolean; actions?: { code: string; reasons: string[] }[] } }>(
        `/cases/${encodeURIComponent(caseId)}/actions/capabilities`,
      );
      const { governed, actions } = res.data.data;
      // A case not taken over is restored by the server without a legal action: nothing about rules locks it.
      return { governed, actions: governed === false ? [] : (actions ?? []) };
    },
    // Only a case under legal actions answers this; where it cannot be read nothing is locked, the server decides.
    enabled: enabled && !!caseId,
    retry: false,
    staleTime: 0,
  });
}

export function useRestoreUnpublished(entry: RestoreEntry, enabled: boolean): boolean {
  const readiness = useRestoreReadiness(entry, enabled);
  const code = entry?.register === StayRegisterKind.DISCONTINUATION ? 'RESTORE_DISCONTINUED' : 'RESTORE_SUSPENDED';
  return (
    enabled &&
    !!readiness.data?.actions.find((action) => action.code === code)?.reasons.includes('ACTION_NOT_IN_PUBLISHED_RULE')
  );
}

/** Whether the case of the entry is under legal actions; `undefined` while unknown, or where it cannot be read. */
export function useRestoreGoverned(entry: RestoreEntry, enabled: boolean): boolean | undefined {
  const readiness = useRestoreReadiness(entry, enabled);
  return enabled ? readiness.data?.governed : undefined;
}
