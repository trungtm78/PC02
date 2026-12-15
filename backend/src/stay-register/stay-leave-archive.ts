import type { Prisma, StayEntry } from '@prisma/client';
import type { AuditService } from '../audit/audit.service';
import { registerSubjectOf } from './stay-entry-query.service';
import { STAY_AUDIT, STAY_CHANGE_KIND } from './stay-register.codes';
import type { StayActor } from './stay-register.service';

/**
 * The cells that take an entry out of the archive. Only an ended entry is archived (BR-19, AC-69, L11), so whatever
 * puts one back in force (an ending taken back, a merge taken apart) writes these with the status.
 */
export const OUT_OF_ARCHIVE = {
  archivedAt: null,
  archivedById: null,
} satisfies Prisma.StayEntryUncheckedUpdateInput;

/**
 * The history row and the audit line of an entry that left the archive by coming back in force, as "Khôi phục lưu trữ"
 * writes them; nothing for an entry that was not archived.
 *
 * @param before the entry as it was before the command wrote it.
 * @param after the same entry as the command left it.
 */
export async function recordLeftArchive(
  tx: Prisma.TransactionClient,
  audit: AuditService,
  actor: StayActor,
  before: Pick<StayEntry, 'archivedAt'>,
  after: StayEntry,
): Promise<void> {
  if (before.archivedAt === null) return;
  await tx.stayEntryChange.create({
    data: {
      entryId: after.id,
      kind: STAY_CHANGE_KIND.UNARCHIVE,
      newValue: { status: after.status },
      changedById: actor.id,
    },
  });
  await audit.log(
    {
      userId: actor.id,
      action: STAY_AUDIT.ENTRY_UNARCHIVED,
      subject: registerSubjectOf(after.register),
      subjectId: after.id,
      metadata: {
        code: after.code,
        register: after.register,
        recordKind: after.recordKind,
        status: after.status,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    },
    tx,
  );
}
