/**
 * What the cells of an entry are chosen from: the custody units and officers of the register (its own route, which the
 * register's `read` is enough for), and the register's two directories of the form. The values are ids, as the entry
 * stores them. The filter panel of the list chooses from the same, plus the articles of law.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { FKOption } from '@/components/FKSelect';
import { useCrimeOptions } from '@/hooks/useCrimeOptions';
import { toOfficerOptions } from '@/hooks/useOfficerOptions';
import { formatVNDateTime } from '@/lib/dates';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRegisterKind, type StayRecordKind } from '@/shared/enums/generated';
import type { StayChoicesResponse } from './types';

/** The directory types of the entry's cells (wire format, `backend/src/stay-register/stay-directory-types.ts`). */
export const STAY_FORM_DIRECTORY = {
  FILE_STATUS: 'STAY_FILE_STATUS',
  RESOLUTION_RESULT: 'STAY_RESOLUTION_RESULT',
  REVIEW_CONCLUSION: 'STAY_REVIEW_CONCLUSION',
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

/**
 * The custody units and officers of `register`. `units` / `officers` are all the person reads (what a filter offers);
 * `writableUnits` / `activeOfficers` are those a form offers. A unit comes from `units` only, never from the teams of
 * an officer: those are not bounded by what the person reads.
 */
export function useStayRegisterChoices(register: StayRegisterKind) {
  return useQuery({
    queryKey: ['stay-register', 'choices', 'register', register],
    queryFn: async () => {
      const res = await api.get('/stay-register/choices', { params: { register } });
      const body = res.data as Partial<StayChoicesResponse> | undefined;
      const units = rowsOf<StayChoicesResponse['units'][number]>(body?.units);
      const accounts = rowsOf<StayChoicesResponse['officers'][number]>(body?.officers);
      const officers = toOfficerOptions(accounts);
      const active = new Set(accounts.filter((a) => a.isActive).map((a) => a.id));
      const option = (unit: (typeof units)[number]): FKOption => ({ value: unit.id, label: unit.name });
      return {
        importBatches: rowsOf<NonNullable<StayChoicesResponse['importBatches']>[number]>(body?.importBatches).map(
          (batch): FKOption => ({ value: batch.id, label: L.list.filters.batchAt(formatVNDateTime(batch.createdAt)) }),
        ),
        units: units.map(option),
        writableUnits: units.filter((unit) => unit.writable).map(option),
        officers,
        activeOfficers: officers.filter((officer) => active.has(officer.value)),
      };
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
export function useStayFilterChoices(register: StayRegisterKind = StayRegisterKind.SUSPENSION) {
  const choices = useStayRegisterChoices(register);
  const crimes = useCrimeOptions();
  const fileStatus = useStayDirectory(STAY_FORM_DIRECTORY.FILE_STATUS, '');
  const results = useStayDirectory(STAY_FORM_DIRECTORY.RESOLUTION_RESULT, '');
  const reads = [choices, crimes, fileStatus, results];
  return {
    options: {
      crimeId: (crimes.data ?? []).map((c) => ({ value: c.id, label: L.list.crime(c.articleNo, c.name) })),
      assignedTeamId: choices.data?.units ?? [],
      custodyOfficerId: choices.data?.officers ?? [],
      fileStatusId: fileStatus.options,
      resolutionResultId: results.options,
      importBatchId: choices.data?.importBatches ?? [],
    },
    /** A list that failed to load is not a list with nothing in it. */
    failed: reads.some((read) => read.isError),
    retry: () => {
      for (const read of reads) if (read.isError) void read.refetch();
    },
  };
}
