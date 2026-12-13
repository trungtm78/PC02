/**
 * What the cells of an entry are chosen from: the custody units (teams), the register's two directories of the form.
 * The values are ids, as the entry stores them. The custody officers come from `useOfficerOptions`. The filter panel
 * of the list chooses from the same, plus the articles of law.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { FKOption } from '@/components/FKSelect';
import { useCrimeOptions } from '@/hooks/useCrimeOptions';
import { useOfficerOptions } from '@/hooks/useOfficerOptions';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import type { StayRecordKind } from '@/shared/enums/generated';

/** The directory types of the entry's cells (wire format, `backend/src/stay-register/stay-directory-types.ts`). */
export const STAY_FORM_DIRECTORY = {
  FILE_STATUS: 'STAY_FILE_STATUS',
  RESOLUTION_RESULT: 'STAY_RESOLUTION_RESULT',
} as const;

type StayFormDirectory = (typeof STAY_FORM_DIRECTORY)[keyof typeof STAY_FORM_DIRECTORY];

interface DirectoryRow {
  id: string;
  name: string;
  metadata?: { recordKinds?: string[] } | null;
}

/** The answer of a list route: a bare array or `{ data: [...] }`; anything else is nothing. */
function rowsOf<T>(body: unknown): T[] {
  if (Array.isArray(body)) return body as T[];
  const data = (body as { data?: unknown } | null | undefined)?.data;
  return Array.isArray(data) ? (data as T[]) : [];
}

/** The working teams (a ward police unit is not a custody unit of the register: `wardId` set). */
export function useStayTeams() {
  return useQuery({
    queryKey: ['stay-register', 'choices', 'teams'],
    queryFn: async (): Promise<FKOption[]> => {
      const res = await api.get('/teams/options');
      return rowsOf<{ id: string; name: string; wardId?: string | null }>(res.data)
        .filter((t) => t.wardId == null)
        .map((t) => ({ value: t.id, label: t.name }));
    },
    staleTime: 10 * 60_000,
    retry: false,
  });
}

/**
 * The active items of a directory of the register. An item that names the kinds of record it serves
 * (`metadata.recordKinds`) is offered for those only; one without (added by an administrator) for every kind.
 */
export function useStayDirectory(type: StayFormDirectory, kind: StayRecordKind | '') {
  const q = useQuery({
    queryKey: ['stay-register', 'choices', type],
    queryFn: async (): Promise<DirectoryRow[]> => {
      const res = await api.get('/directories', { params: { type, isActive: 'true', limit: 200 } });
      return rowsOf<DirectoryRow>(res.data);
    },
    staleTime: 10 * 60_000,
    retry: false,
  });
  const options: FKOption[] = (q.data ?? [])
    .filter((row) => {
      const kinds = row.metadata?.recordKinds;
      return !Array.isArray(kinds) || kind === '' || kinds.includes(kind);
    })
    .map((row) => ({ value: row.id, label: row.name }));
  return { options, isLoading: q.isLoading, isError: q.isError, refetch: q.refetch };
}

/**
 * The choices of the list's filter panel read from the server, keyed as the fields of `STAY_LIST_FILTERS`. The items of
 * a directory are those of both kinds of record: the panel keeps one choice for the two tabs.
 */
export function useStayFilterChoices() {
  const teams = useStayTeams();
  const crimes = useCrimeOptions();
  const officers = useOfficerOptions();
  const fileStatus = useStayDirectory(STAY_FORM_DIRECTORY.FILE_STATUS, '');
  const results = useStayDirectory(STAY_FORM_DIRECTORY.RESOLUTION_RESULT, '');
  const reads = [teams, crimes, officers, fileStatus, results];
  return {
    options: {
      crimeId: (crimes.data ?? []).map((c) => ({ value: c.id, label: L.list.crime(c.articleNo, c.name) })),
      assignedTeamId: teams.data ?? [],
      custodyOfficerId: officers.data ?? [],
      fileStatusId: fileStatus.options,
      resolutionResultId: results.options,
    },
    /** A list that failed to load is not a list with nothing in it. */
    failed: reads.some((read) => read.isError),
    retry: () => {
      for (const read of reads) if (read.isError) void read.refetch();
    },
  };
}
