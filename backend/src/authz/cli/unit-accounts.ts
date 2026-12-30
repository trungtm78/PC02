import { CHART_UNITS, type ChartUnit } from './pc02-unit-chart';

/**
 * The four shared accounts of each of the 17 processing units of PC02 (SPEC BR-18): who they are, and the plan that
 * turns the accounts there are into them. PURE: it works on a snapshot, so the plan is shown before anything is
 * written.
 */

/** The template that lets a unit only report results on petitions given to it (`starter-templates.ts`). */
export const PROCESSING_TEMPLATE_CODE = 'STARTER_PROCESSING_UNIT';
/** `UnitToolBatch.kind` of the two tools. The account batch is undone after the link batch, never before (BR-27). */
export const ACCOUNT_BATCH_KIND = 'UNIT_ACCOUNTS';
export const LINK_BATCH_KIND = 'PROCESSING_UNIT_LINK';

/** Đội 2-6, Cơ sở 1-2, Tổ công tác Số 1-10: the chart without Đội 1 and its three teams, in the owner's order. */
export const PROCESSING_UNITS: readonly ChartUnit[] = [
  'doi',
  'cs',
  'tct',
].flatMap((prefix) =>
  CHART_UNITS.filter(
    (unit) =>
      new RegExp(`^${prefix}\\d+$`).test(unit.slug) && unit.slug !== 'doi1',
  ),
);

export const UNIT_ACCOUNT_KINDS = [
  { suffix: 'truong', title: 'Trưởng', isLeader: true, workIdNo: '01' },
  { suffix: 'canbo', title: '1', isLeader: false, workIdNo: '02' },
  { suffix: 'canbo2', title: '2', isLeader: false, workIdNo: '03' },
  { suffix: 'canbo3', title: '3', isLeader: false, workIdNo: '04' },
] as const;

export interface SnapshotAccount {
  id: string;
  username: string;
  firstName: string | null;
  lastName: string | null;
  roleName: string;
  isActive: boolean;
  canDispatch: boolean;
  everLoggedIn: boolean;
  workId: string | null;
  teams: readonly { teamId: string; isLeader: boolean }[];
}

export interface AccountSnapshot {
  accounts: readonly SnapshotAccount[];
  /** userId -> the batch still in effect that gave the account its password. */
  issuedIn: ReadonlyMap<string, string>;
  /** Accounts an undone batch had created and locked: the tool's own, so it may open them again. */
  lockedByUndo: ReadonlySet<string>;
}

export type PasswordState =
  | { kind: 'NEW' }
  | { kind: 'KEPT_IN_USE' }
  | { kind: 'KEPT_ISSUED'; batchId: string }
  | { kind: 'LOCKED' };

export interface PlannedUnitAccount {
  unit: ChartUnit;
  username: string;
  lastName: string;
  firstName: string;
  isLeader: boolean;
  workId: string;
  /** Null = to be created. */
  existing: SnapshotAccount | null;
  reopen: boolean;
  password: PasswordState;
}

export interface AccountPlan {
  /** Anything here stops the run before it writes anything. */
  blockers: string[];
  accounts: PlannedUnitAccount[];
  /** Every account of the 17 units that still has the dispatcher flag: with it a unit reads all petitions (BR-20). */
  dispatchOff: SnapshotAccount[];
}

export const fullName = (a: {
  lastName: string | null;
  firstName: string | null;
}): string => `${a.lastName ?? ''} ${a.firstName ?? ''}`.trim();

export function planAccounts(snapshot: AccountSnapshot): AccountPlan {
  const blockers: string[] = [];
  const byName = new Map(
    snapshot.accounts.map((a) => [a.username.toLowerCase(), a]),
  );
  const byWorkId = new Map(
    snapshot.accounts
      .filter((a) => a.workId)
      .map((a) => [a.workId as string, a]),
  );
  const accounts: PlannedUnitAccount[] = [];

  for (const unit of PROCESSING_UNITS) {
    for (const kind of UNIT_ACCOUNT_KINDS) {
      const username = `${unit.slug}.${kind.suffix}`;
      const existing = byName.get(username) ?? null;
      const workId = `MD-${unit.slug.toUpperCase()}-${kind.workIdNo}`;
      if (existing && !existing.teams.some((t) => t.teamId === unit.teamId)) {
        blockers.push(
          `Tài khoản "${username}" đã có nhưng không thuộc ${unit.label}.`,
        );
        continue;
      }
      if (existing?.roleName === 'ADMIN') {
        blockers.push(`Tài khoản "${username}" đang là quản trị viên.`);
        continue;
      }
      if (!existing && byWorkId.has(workId)) {
        blockers.push(
          `Mã cán bộ ${workId} (cho "${username}") đã thuộc "${byWorkId.get(workId)!.username}".`,
        );
        continue;
      }
      const reopen =
        !!existing &&
        !existing.isActive &&
        snapshot.lockedByUndo.has(existing.id);
      accounts.push({
        unit,
        username,
        lastName: 'Tổng hợp',
        firstName: `${unit.label} (${kind.title})`,
        isLeader: kind.isLeader,
        workId,
        existing,
        reopen,
        password: passwordOf(existing, reopen, snapshot),
      });
    }
  }

  const unitTeams = new Set(PROCESSING_UNITS.map((u) => u.teamId));
  const dispatchOff = snapshot.accounts.filter(
    (a) =>
      a.canDispatch &&
      a.roleName !== 'ADMIN' &&
      a.teams.some((t) => unitTeams.has(t.teamId)),
  );
  return { blockers, accounts, dispatchOff };
}

/** BR-19: a password somebody uses, or was already given, is never replaced; a locked account gets none. */
function passwordOf(
  existing: SnapshotAccount | null,
  reopen: boolean,
  snapshot: AccountSnapshot,
): PasswordState {
  if (!existing || reopen) return { kind: 'NEW' };
  if (!existing.isActive) return { kind: 'LOCKED' };
  const batchId = snapshot.issuedIn.get(existing.id);
  if (batchId) return { kind: 'KEPT_ISSUED', batchId };
  return existing.everLoggedIn ? { kind: 'KEPT_IN_USE' } : { kind: 'NEW' };
}

/** What the "Ghi chú" column says about the password. */
export function passwordNote(state: PasswordState): string {
  switch (state.kind) {
    case 'NEW':
      return 'Phải đổi mật khẩu ở lần đăng nhập đầu';
    case 'KEPT_IN_USE':
      return 'Giữ mật khẩu đang dùng';
    case 'KEPT_ISSUED':
      return `Đã cấp ở lô ${state.batchId}`;
    case 'LOCKED':
      return 'Tài khoản đang bị khoá, chưa mở';
  }
}
