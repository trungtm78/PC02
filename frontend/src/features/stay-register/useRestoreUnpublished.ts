/**
 * Whether "Phục hồi" of an entry about a case is out of use because no published rule version names the restoring
 * legal action yet (BR-42, AC-113). Read by the entry page, which locks its button, and by the restore dialog.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { StayRegisterKind } from '@/shared/enums/generated';

export function useRestoreUnpublished(
  entry: { caseId?: string | null; register?: StayRegisterKind } | null | undefined,
  enabled: boolean,
): boolean {
  const caseId = entry?.caseId ?? '';
  const code = entry?.register === StayRegisterKind.DISCONTINUATION ? 'RESTORE_DISCONTINUED' : 'RESTORE_SUSPENDED';
  const readiness = useQuery({
    queryKey: ['cases', caseId, 'restore-readiness'],
    queryFn: async () => {
      const res = await api.get<{ data: { governed?: boolean; actions?: { code: string; reasons: string[] }[] } }>(
        `/cases/${encodeURIComponent(caseId)}/actions/capabilities`,
      );
      // A case not taken over is restored by the server without a legal action: nothing about rules locks it.
      return res.data.data.governed === false ? [] : (res.data.data.actions ?? []);
    },
    // Only a case under legal actions answers this; where it cannot be read nothing is locked, the server decides.
    enabled: enabled && !!caseId,
    retry: false,
    staleTime: 0,
  });
  return (
    enabled && !!readiness.data?.find((action) => action.code === code)?.reasons.includes('ACTION_NOT_IN_PUBLISHED_RULE')
  );
}
