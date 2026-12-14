/**
 * The strip on a case that is in a register of stays: "Đang trong Sổ tạm đình chỉ, bản ghi TDC-…", a link to that very
 * entry, and "Đang chờ duyệt: <action>" while a legal action of the case that touches the register waits (AC-35, AC-98).
 * An action that will open an entry has none to carry that label yet: the case itself says it waits (L2 step 7).
 * Drawn only for a reader of the register with the switch on (BR-39); for anybody else nothing is asked of the server
 * and nothing is drawn. With `includeEnded`, a case that is in no register any more shows its latest entry, so that
 * the link is still there right after an action ended it (a restoration, a move to the discontinuation register).
 */
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { PauseCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayEntryStatus, StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { STAY_QUERY_KEYS, stayRegisterApi } from '../api';
import { STAY_PATHS } from '../menu';
import type { StayListItem, StayListQuery } from '../types';
import { useCanOpenRegister } from '../useRegisterLink';
import { PendingActionNotice } from './PendingActionNotice';

const LINK =
  'flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100';

function useCaseEntries(caseId: string, register: StayRegisterKind, includeEnded: boolean) {
  const allowed = useCanOpenRegister(register);
  const query: StayListQuery = {
    register,
    recordKind: StayRecordKind.CASE,
    caseId,
    ...(includeEnded && { status: Object.values(StayEntryStatus) }),
    sortBy: 'createdAt',
    sortOrder: 'desc',
  };
  const entries = useQuery({
    queryKey: STAY_QUERY_KEYS.list(query),
    queryFn: () => stayRegisterApi.list(query),
    enabled: allowed,
    retry: false,
  });
  return { allowed, entries };
}

/** The legal actions that open an entry, with the register each opens. */
const OPENING_ACTIONS: Record<string, StayRegisterKind> = {
  SUSPEND_INITIAL: StayRegisterKind.SUSPENSION,
  SUSPEND_RESTORED: StayRegisterKind.SUSPENSION,
  SUSPEND_REINVESTIGATION: StayRegisterKind.SUSPENSION,
  DISCONTINUE_INITIAL: StayRegisterKind.DISCONTINUATION,
  DISCONTINUE_RESTORED: StayRegisterKind.DISCONTINUATION,
  DISCONTINUE_REINVESTIGATION: StayRegisterKind.DISCONTINUATION,
};
/** A request waits from the moment it is filed until it is executed or refused; a draft waits for nobody. */
const WAITING_STATUSES = ['SUBMITTED', 'APPROVED'] as const;

/** What this strip reads of a legal action request of the case. */
export interface CaseActionSummary {
  id: string;
  actionCode: string;
  status: string;
}

export function CaseRegisterLink({
  caseId,
  includeEnded = false,
  requests,
}: {
  caseId: string;
  includeEnded?: boolean;
  /** The requests a page already holds (and keeps fresh); without them the strip reads them itself. */
  requests?: readonly CaseActionSummary[];
}) {
  const suspension = useCaseEntries(caseId, StayRegisterKind.SUSPENSION, includeEnded);
  const discontinuation = useCaseEntries(caseId, StayRegisterKind.DISCONTINUATION, includeEnded);
  const read = useQuery({
    queryKey: [...STAY_QUERY_KEYS.all, 'case-actions', caseId],
    queryFn: async () => {
      const res = await api.get(`/cases/${encodeURIComponent(caseId)}/actions`);
      return (res.data as { data: { requests: CaseActionSummary[] } }).data.requests;
    },
    enabled: requests === undefined && (suspension.allowed || discontinuation.allowed),
    retry: false,
  });
  if (!suspension.allowed && !discontinuation.allowed) return null;

  const failed = suspension.entries.isError || discontinuation.entries.isError || read.isError;
  const readable = (register: StayRegisterKind) =>
    register === StayRegisterKind.SUSPENSION ? suspension.allowed : discontinuation.allowed;
  const opening = (requests ?? read.data ?? []).find(
    (row) =>
      (WAITING_STATUSES as readonly string[]).includes(row.status) &&
      row.actionCode in OPENING_ACTIONS &&
      readable(OPENING_ACTIONS[row.actionCode]),
  );
  const all: StayListItem[] = [
    ...(suspension.entries.data?.items ?? []),
    ...(discontinuation.entries.data?.items ?? []),
  ];
  const active = all.filter((entry) => entry.status === StayEntryStatus.ACTIVE);
  // The newest ended entry stands in when none is in force (only asked for after an action).
  const latest = includeEnded && active.length === 0
    ? [...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 1)
    : [];
  const shown = [...active, ...latest];

  if (failed && shown.length === 0 && !opening)
    return (
      <p role="alert" data-testid="case-register-link-failed" className="text-sm text-amber-700">
        {L.caseLink.loadFailed}
      </p>
    );
  if (shown.length === 0 && !opening) return null;
  return (
    <div data-testid="case-register-link" className="space-y-2">
      {opening && (
        <PendingActionNotice
          pending={{
            actionCode: opening.actionCode,
            status: opening.status as (typeof WAITING_STATUSES)[number],
            requestId: opening.id,
          }}
          caseId={caseId}
        />
      )}
      {shown.map((entry) => (
        <div key={entry.id} className="space-y-2">
          <Link
            to={STAY_PATHS[entry.register].view(entry.id)}
            data-testid={`case-register-link-${entry.id}`}
            className={LINK}
          >
            <PauseCircle className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
            {entry.status === StayEntryStatus.ACTIVE
              ? entry.register === StayRegisterKind.SUSPENSION
                ? L.caseLink.suspended(entry.code)
                : L.caseLink.discontinued(entry.code)
              : L.caseLink.latest(entry.code, L.status[entry.status])}
          </Link>
          {entry.pendingAction && <PendingActionNotice pending={entry.pendingAction} caseId={caseId} />}
        </div>
      ))}
    </div>
  );
}
