import { Modal } from '@/components/shared/Modal';
import { BTN_SECONDARY } from '@/constants/styles';
import type { DataAccessHolder } from '@/features/permissions/dataAccess';
import { formatVNDateTime } from '@/lib/dates';
import { dataAccess as DA } from '@/locales/dataAccess.vi';
import { userDetail as L } from '@/locales/users.vi';
import { getRoleLabel } from '@/shared/enums/role-labels';

/** What the list already knows of a person (`GET /admin/users`). */
export interface UserDetail {
  fullName?: string;
  username: string;
  workId?: string | null;
  email?: string | null;
  phone?: string | null;
  role: { name: string } | null;
  teams?: { teamId: string; teamName: string; isLeader: boolean }[];
  isActive: boolean;
  canDispatch?: boolean;
  lastLoginAt: string | null;
}

/** One person, to read: every column of the list and what the list has no room for (their units, the dispatcher right). */
export function UserDetailDialog({
  user,
  locked,
  access,
  onClose,
}: {
  user: UserDetail;
  /** Locked for a while after too many wrong passwords. */
  locked: boolean;
  access?: DataAccessHolder;
  onClose: () => void;
}) {
  const units = (user.teams ?? []).map((t) => (t.isLeader ? L.leaderOf(t.teamName) : t.teamName)).join(', ');
  const rows: [string, string | null | undefined][] = [
    [L.workId, user.workId],
    [L.username, user.username],
    [L.email, user.email],
    [L.phone, user.phone],
    [L.role, getRoleLabel(user.role?.name)],
    [L.units, units || L.noUnit],
    [L.dispatcher, user.canDispatch ? L.yes : L.no],
    [L.dataAccess, access ? DA.held(access.view, access.update) : L.no],
    [L.status, !user.isActive ? L.off : locked ? L.locked : L.active],
    [L.lastLogin, user.lastLoginAt ? formatVNDateTime(user.lastLoginAt) : L.never],
  ];
  return (
    <Modal
      open
      onClose={onClose}
      title={L.title(user.fullName ?? user.username)}
      maxWidth="max-w-lg"
      footer={
        <button type="button" onClick={onClose} className={BTN_SECONDARY}>
          {L.close}
        </button>
      }
    >
      <dl className="grid grid-cols-[11rem_1fr] gap-x-4 gap-y-2 text-sm" data-testid="user-detail">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-slate-500">{label}</dt>
            <dd className="break-words text-slate-800">{value || '—'}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
