/**
 * The people of the case an entry is about, for the tab "Bị can" to choose from (AC-19). Read from the case's own list of
 * subjects: the accused only (a victim or a witness is not one). A refusal or a failure is said by the tab, which still
 * lets the person be typed. Without a case there is nothing to read.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { AccusedSubjects } from './components/AccusedTable';

interface SubjectRow {
  id: string;
  fullName?: string | null;
  dateOfBirth?: string | null;
  type?: string;
}

export function useAccusedSubjects(caseId: string | null | undefined, enabled: boolean): AccusedSubjects | undefined {
  const query = useQuery({
    queryKey: ['stay-register', 'accused-subjects', caseId],
    enabled: enabled && !!caseId,
    queryFn: async (): Promise<SubjectRow[]> => {
      const res = await api.get(`/cases/${encodeURIComponent(caseId as string)}/subjects`);
      const body = res.data as unknown;
      const data = (body as { data?: unknown } | null)?.data ?? body;
      const rows = Array.isArray(data) ? data : ((data as { items?: unknown } | null)?.items ?? []);
      return (rows as SubjectRow[]).filter((row) => row.type === undefined || row.type === 'SUSPECT');
    },
    staleTime: 60_000,
    retry: false,
  });
  if (!caseId) return undefined;
  if (query.isError) return { state: 'failed', items: [] };
  if (!query.data) return { state: 'loading', items: [] };
  return {
    state: 'ready',
    items: query.data
      .filter((row) => !!row.fullName)
      .map((row) => {
        const year = row.dateOfBirth ? new Date(row.dateOfBirth).getUTCFullYear() : NaN;
        return { id: row.id, fullName: row.fullName as string, birthYear: Number.isFinite(year) ? year : null };
      }),
  };
}
