/**
 * The note over the tab of a case or incident form whose cells the register writes (AC-R06): the cells are read-only
 * here, and, for a reader of the register with the switch on (BR-39), a link to the entry of the record that holds them.
 * For anybody else nothing is asked of the server and no link is drawn: the note says what that person can do instead.
 * A record not saved yet has no entry to link.
 */
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { usePermission } from '@/hooks/usePermission';
import { stayRegisterOwned as L } from '@/locales/stayRegisterOwned.vi';
import { StayEntryStatus, StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { STAY_QUERY_KEYS, stayRegisterApi } from '../api';
import { STAY_PATHS } from '../menu';
import type { StayListItem, StayListQuery } from '../types';
import { useCanOpenRegister } from '../useRegisterLink';

interface Props {
  kind: StayRecordKind;
  /** The id of the saved record; absent while the record is being created. */
  recordId?: string;
}

/** The query of the entries of one record in one register, every status: the latest one is still worth a link. */
function entriesQuery(kind: StayRecordKind, register: StayRegisterKind, recordId: string): StayListQuery {
  return {
    register,
    recordKind: kind,
    ...(kind === StayRecordKind.CASE ? { caseId: recordId } : { incidentId: recordId }),
    status: Object.values(StayEntryStatus),
    sortBy: 'createdAt',
    sortOrder: 'desc',
  };
}

function useRecordEntries(kind: StayRecordKind, register: StayRegisterKind, recordId: string | undefined) {
  const allowed = useCanOpenRegister(register);
  const enabled = allowed && !!recordId;
  const query = entriesQuery(kind, register, recordId ?? '');
  const entries = useQuery({
    queryKey: STAY_QUERY_KEYS.list(query),
    queryFn: () => stayRegisterApi.list(query),
    enabled,
    retry: false,
  });
  return { allowed, enabled, entries };
}

/** The entry in force, else the newest one. */
function entryToLink(items: readonly StayListItem[]): StayListItem | undefined {
  return (
    items.find((entry) => entry.status === StayEntryStatus.ACTIVE) ??
    [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  );
}

export function RegisterOwnedNotice({ kind, recordId }: Props) {
  const suspension = useRecordEntries(kind, StayRegisterKind.SUSPENSION, recordId);
  // An incident is in the suspension register only: the discontinuation one is asked about a case.
  const discontinuation = useRecordEntries(
    StayRecordKind.CASE,
    StayRegisterKind.DISCONTINUATION,
    kind === StayRecordKind.CASE ? recordId : undefined,
  );
  const asked = [suspension, discontinuation].filter((part) => part.enabled);
  const failed = asked.some((part) => part.entries.isError);
  const settled = asked.length > 0 && asked.every((part) => part.entries.isSuccess);
  const entry = entryToLink(asked.flatMap((part) => part.entries.data?.items ?? []));
  // Before the profile is read nobody is told they may not: the link would contradict it a moment later.
  const { permissions } = usePermission();
  const mayOpen = suspension.allowed || (kind === StayRecordKind.CASE && discontinuation.allowed);

  return (
    <div
      data-testid="register-owned-notice"
      className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700"
    >
      <p>{L.notice.text}</p>
      {mayOpen ? <p>{L.notice.howToChange}</p> : permissions ? <p>{L.notice.noAccess[kind]}</p> : null}
      {entry ? (
        <Link
          to={STAY_PATHS[entry.register].view(entry.id)}
          data-testid="register-owned-link"
          className="font-medium text-blue-700 underline"
        >
          {L.notice.openEntry(entry.code)}
        </Link>
      ) : failed ? (
        <p role="alert" data-testid="register-owned-failed" className="text-amber-700">
          {L.notice.loadFailed}
        </p>
      ) : settled ? (
        <p data-testid="register-owned-no-entry">{L.notice.noEntry}</p>
      ) : null}
    </div>
  );
}
