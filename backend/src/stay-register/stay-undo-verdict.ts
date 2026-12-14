import { StayEntryStatus, type IncidentStatus } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { readStaySettings } from './stay-settings';
import {
  endedBy,
  mergeSnapshotOf,
  recordMovedOn,
  undoSnapshotOf,
  withinUndoWindow,
} from './stay-undo.rules';

/**
 * Which rows of a page still have something to take back (BR-16, BR-35, AC-68, AC-102): the facts only, judged by the
 * same rules as the commands (`stay-undo.rules`). Who may act (permission, reach) is the caller's question: this says
 * what the ROWS allow. No snapshot leaves this file: the row says "offered", never what the snapshot keeps.
 */

/** What a row says that decides whether an ending or a merge can be taken back. */
export interface UndoCandidate {
  id: string;
  status: StayEntryStatus;
  caseId: string | null;
  incidentId: string | null;
  endedAt: Date | null;
  mergedIntoId: string | null;
}

/** The ids of the rows that offer each undo, by the facts of the rows and of the records they point at. */
export interface UndoOffers {
  /** "Huỷ phục hồi". */
  restore: ReadonlySet<string>;
  /** "Huỷ ghi nhận hết thời hiệu". */
  expiry: ReadonlySet<string>;
  /** "Bỏ gộp". */
  unmerge: ReadonlySet<string>;
}

export const NO_UNDO_OFFERS: UndoOffers = {
  restore: new Set(),
  expiry: new Set(),
  unmerge: new Set(),
};

const ENDED = new Set<StayEntryStatus>([
  StayEntryStatus.RESTORED,
  StayEntryStatus.EXPIRED,
  StayEntryStatus.MOVED_TO_DISCONTINUATION,
]);

/**
 * The undos the rows offer, at "now". An ending is offered while it is inside the window, kept a snapshot and, for an
 * entry linked to an incident, the incident is still as the ending left it and nobody has changed it since (the same
 * test as the door). An entry of a case is never offered one (a new legal action takes it back). A merge is offered while
 * its target is as the merge left it.
 */
export async function undoOffers(
  db: PrismaService,
  rows: readonly UndoCandidate[],
  now: Date = new Date(),
): Promise<UndoOffers> {
  const { undoRestoreDays } = await readStaySettings(db);
  const endings = rows.filter(
    (row) =>
      ENDED.has(row.status) &&
      row.caseId === null &&
      withinUndoWindow(row.endedAt, now, undoRestoreDays),
  );
  const merges = rows.filter(
    (row) => row.status === StayEntryStatus.MERGED && row.mergedIntoId !== null,
  );
  if (endings.length === 0 && merges.length === 0) return NO_UNDO_OFFERS;

  const kept = await db.stayEntry.findMany({
    where: { id: { in: [...endings, ...merges].map((row) => row.id) } },
    select: { id: true, recordSnapshot: true, mergeSnapshot: true },
  });
  const keptOf = new Map(kept.map((entry) => [entry.id, entry]));

  const incidentIds = [
    ...new Set(
      endings.flatMap((row) =>
        row.incidentId === null ? [] : [row.incidentId],
      ),
    ),
  ];
  const incidentOf = new Map<string, IncidentStatus>();
  const newestOf = new Map<string, string>();
  if (incidentIds.length > 0) {
    const [incidents, newest] = await Promise.all([
      db.incident.findMany({
        where: { id: { in: incidentIds }, deletedAt: null },
        select: { id: true, status: true },
      }),
      db.incidentStatusHistory.findMany({
        where: { incidentId: { in: incidentIds } },
        orderBy: { createdAt: 'desc' },
        distinct: ['incidentId'],
        select: { id: true, incidentId: true },
      }),
    ]);
    for (const incident of incidents)
      incidentOf.set(incident.id, incident.status);
    for (const row of newest) newestOf.set(row.incidentId, row.id);
  }

  const restore = new Set<string>();
  const expiry = new Set<string>();
  for (const row of endings) {
    const entry = keptOf.get(row.id);
    const snapshot = entry ? undoSnapshotOf(entry) : null;
    if (snapshot === null || !endedBy(snapshot.action, row.status)) continue;
    if (row.incidentId === null) {
      // An entry with no record: only an expiry has anything to take back (a restoration needs a record, BR-17).
      if (snapshot.action === 'RECORD_EXPIRY') expiry.add(row.id);
      continue;
    }
    const recordStatus = incidentOf.get(row.incidentId);
    const endedWith =
      snapshot.action === 'RESTORE' ? snapshot.restoredTo : snapshot.recordedAs;
    if (
      recordStatus === undefined ||
      endedWith === null ||
      snapshot.status === null ||
      recordMovedOn({
        recordStatus,
        endedWith,
        newestHistoryId: newestOf.get(row.incidentId) ?? null,
        historyIds: snapshot.historyIds,
      })
    )
      continue;
    (snapshot.action === 'RESTORE' ? restore : expiry).add(row.id);
  }

  const targetIds = [
    ...new Set(
      merges.flatMap((row) =>
        row.mergedIntoId === null ? [] : [row.mergedIntoId],
      ),
    ),
  ];
  const targets = new Map<string, Date>(
    (targetIds.length === 0
      ? []
      : await db.stayEntry.findMany({
          where: { id: { in: targetIds } },
          select: { id: true, updatedAt: true },
        })
    ).map((target): [string, Date] => [target.id, target.updatedAt]),
  );
  const unmerge = new Set<string>();
  for (const row of merges) {
    const entry = keptOf.get(row.id);
    const snapshot = entry ? mergeSnapshotOf(entry) : null;
    if (snapshot === null || snapshot.targetId !== row.mergedIntoId) continue;
    if (
      targets.get(snapshot.targetId)?.toISOString() ===
      snapshot.target.updatedAt
    )
      unmerge.add(row.id);
  }
  return { restore, expiry, unmerge };
}
