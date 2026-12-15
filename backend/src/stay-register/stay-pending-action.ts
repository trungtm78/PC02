import type { Prisma, StayEntry } from '@prisma/client';
import { StayEntryStatus } from '@prisma/client';
import { StayRuleError } from './stay-errors';
import { STAY_ERROR } from './stay-register.codes';

/**
 * The legal actions of a case that, while they wait for a decision or for their execution, put the label "Đang chờ
 * duyệt: <action>" on the ACTIVE entry of the case and on the case itself (AC-35, AC-98, L2.7): a restoration, a
 * discontinuation (by expiry or on another ground) and the review of the expiry. Opening actions (`SUSPEND_*`,
 * `DISCONTINUE_INITIAL`) have no entry to label yet.
 */
export const PENDING_ACTION_CODES = [
  'RESTORE_SUSPENDED',
  'RESTORE_DISCONTINUED',
  'DISCONTINUE_SUSPENDED',
  'DISCONTINUE_EXPIRED',
  'REVIEW_EXPIRY',
] as const;

export type PendingActionCode = (typeof PENDING_ACTION_CODES)[number];

/**
 * A request is "waiting" from the moment its author files it until it is executed or refused: filed (`SUBMITTED`) or
 * approved and not yet executed (`APPROVED`). A `DRAFT` is not waiting for anybody: it has no route to be withdrawn, so
 * a draft that is never filed would keep the label for ever.
 */
export const PENDING_REQUEST_STATUSES = ['SUBMITTED', 'APPROVED'] as const;

/** The action of a case that waits, as the label of its entry names it. */
export interface PendingAction {
  actionCode: PendingActionCode;
  status: (typeof PENDING_REQUEST_STATUSES)[number];
  /** The request, to open its form. */
  requestId: string;
}

/**
 * The waiting action of each ACTIVE entry of a case among `entries`, by entry id (the latest request of the case when
 * several wait). An entry that is ended, or not linked to a case, has none. The label goes away by itself: a refused or
 * an executed request is no longer filed or approved.
 */
export async function pendingActionsOf(
  client: Pick<Prisma.TransactionClient, 'caseActionRequest'>,
  entries: readonly Pick<StayEntry, 'id' | 'caseId' | 'status'>[],
): Promise<Map<string, PendingAction>> {
  const active = entries.filter(
    (entry) => entry.caseId !== null && entry.status === StayEntryStatus.ACTIVE,
  );
  const answer = new Map<string, PendingAction>();
  if (active.length === 0) return answer;
  const requests = await client.caseActionRequest.findMany({
    where: {
      caseId: { in: [...new Set(active.map((entry) => entry.caseId!))] },
      status: { in: [...PENDING_REQUEST_STATUSES] },
      actionCode: { in: [...PENDING_ACTION_CODES] },
    },
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    select: { id: true, caseId: true, actionCode: true, status: true },
  });
  const latestOf = new Map<string, PendingAction>();
  for (const request of requests)
    if (!latestOf.has(request.caseId))
      latestOf.set(request.caseId, {
        actionCode: request.actionCode as PendingActionCode,
        status: request.status as PendingAction['status'],
        requestId: request.id,
      });
  for (const entry of active) {
    const waiting = latestOf.get(entry.caseId!);
    if (waiting) answer.set(entry.id, waiting);
  }
  return answer;
}

/**
 * E-10: while a suspension of the case waits (filed or approved), another one is not filed: each would open its own
 * entry at its execution. `requestId` is the one being filed.
 */
export async function refuseWhileSuspensionWaits(
  client: Pick<Prisma.TransactionClient, 'caseActionRequest'>,
  caseId: string,
  requestId: string,
): Promise<void> {
  const waiting = await client.caseActionRequest.findFirst({
    where: {
      caseId,
      id: { not: requestId },
      actionCode: { startsWith: 'SUSPEND_' },
      status: { in: [...PENDING_REQUEST_STATUSES] },
    },
    select: { id: true },
  });
  if (waiting)
    throw new StayRuleError(STAY_ERROR.SUSPENSION_ALREADY_PENDING, {
      requestId: waiting.id,
    });
}
