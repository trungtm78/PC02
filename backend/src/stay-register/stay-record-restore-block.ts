/**
 * Why "Phục hồi" of a suspended or discontinued record would be refused on the dates of its ACTIVE register entry,
 * asked by the screen of the record itself before any cell is typed (BR-32). The same rule as the screen of the entry
 * (`datesRestoreBlock`). Whether the record may be read at all is the caller's to check.
 */
import { StayEntryStatus } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { todayInVietnam } from './alert-level';
import { stayCellsHiddenFrom } from './stay-case-mask';
import { datesRestoreBlock } from './stay-list-rows';
import { readStaySettings } from './stay-settings';

/** The two blocks the dates of an entry give, and the one a hidden limitation gives. */
export type RecordRestoreBlock =
  | NonNullable<ReturnType<typeof datesRestoreBlock>>
  | { reason: 'LIMITATION_UNREADABLE' };

export async function recordRestoreBlock(
  prisma: PrismaService,
  actorId: string,
  record: { caseId: string } | { incidentId: string },
  now: Date = new Date(),
): Promise<RecordRestoreBlock | null> {
  // A record holds at most one ACTIVE entry across the two registers (BR-02, BR-03).
  const entry = await prisma.stayEntry.findFirst({
    where: { ...record, status: StayEntryStatus.ACTIVE },
  });
  if (!entry) return null;
  // BR-18: who may not read the limitation of a case restores nothing (BR-32), and is not told what it holds.
  const unseen = await stayCellsHiddenFrom(prisma, actorId, entry);
  if (unseen('limitationEndsOn')) return { reason: 'LIMITATION_UNREADABLE' };
  return datesRestoreBlock(
    unseen('decisionDate') ? { ...entry, decisionDate: null } : entry,
    todayInVietnam(now),
    (await readStaySettings(prisma)).limitationYears,
  );
}
