/**
 * The band on an incident that is suspended: "Đang tạm đình chỉ, bản ghi sổ TDC-…", a link to that very entry
 * (AC-24). Drawn only for a reader of the register with the switch on (BR-39); for anybody else nothing is asked of the
 * server and nothing is drawn. The entry is the incident's ACTIVE one in the suspension register, read under the
 * register's read policy.
 */
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { PauseCircle } from 'lucide-react';
import { StayEntryStatus, StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { STAY_QUERY_KEYS, stayRegisterApi } from '../api';
import { STAY_PATHS } from '../menu';
import type { StayListQuery } from '../types';
import { useCanOpenRegister } from '../useRegisterLink';

export function RegisterLinkBanner({ incidentId }: { incidentId: string }) {
  const allowed = useCanOpenRegister(StayRegisterKind.SUSPENSION);
  const query: StayListQuery = {
    register: StayRegisterKind.SUSPENSION,
    recordKind: StayRecordKind.INCIDENT,
    incidentId,
  };
  const entries = useQuery({
    queryKey: STAY_QUERY_KEYS.list(query),
    queryFn: () => stayRegisterApi.list(query),
    enabled: allowed,
    retry: false,
  });
  if (!allowed) return null;
  if (entries.isError) {
    return (
      <p role="alert" data-testid="register-link-failed" className="text-sm text-amber-700">
        {L.recordLink.loadFailed}
      </p>
    );
  }
  const active = entries.data?.items.find((entry) => entry.status === StayEntryStatus.ACTIVE);
  if (!active) return null;
  return (
    <Link
      to={STAY_PATHS[StayRegisterKind.SUSPENSION].view(active.id)}
      data-testid="register-link-banner"
      className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100"
    >
      <PauseCircle className="h-4 w-4 flex-shrink-0" />
      {L.recordLink.suspended(active.code)}
    </Link>
  );
}
