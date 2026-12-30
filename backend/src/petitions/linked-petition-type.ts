import { LoaiDon, type Prisma } from '@prisma/client';
import type { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import { holdsPetitionPermission, mayEditPetition } from './petition-rights';
import { takeWriteLocks } from './write-locks';

const isType = (value: unknown): value is LoaiDon =>
  Object.values(LoaiDon).includes(value as LoaiDon);

/**
 * The type a case is saved with also goes to the petition it came from, in the transaction of the case, and only when
 * the person may edit THAT petition (SPEC BR-06): editing a case gives no right over a petition. Otherwise the
 * petition stays as it is and the case is saved all the same.
 */
export async function syncLinkedPetitionType(
  tx: Prisma.TransactionClient,
  audit: AuditService,
  input: {
    caseId: string;
    petitionType: unknown;
    actorId: string;
    scope: DataScope | null | undefined;
    meta?: { ipAddress?: string; userAgent?: string };
  },
): Promise<void> {
  const { caseId, petitionType, actorId, scope, meta } = input;
  if (!isType(petitionType)) return;
  const linked = { linkedCaseId: caseId, deletedAt: null };
  const newest = await tx.petition.findFirst({
    where: linked,
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  if (!newest || !(await holdsPetitionPermission(tx, actorId, 'edit'))) return;
  await takeWriteLocks(tx, { actorId, petitionIds: [newest.id] });
  const petition = await tx.petition.findFirst({
    where: { id: newest.id, ...linked },
  });
  if (
    !petition ||
    petition.petitionType === petitionType ||
    !mayEditPetition(petition, scope)
  )
    return;
  await tx.petition.update({
    where: { id: petition.id },
    data: { petitionType },
  });
  await audit.log(
    {
      userId: actorId,
      action: 'PETITION_UPDATED',
      subject: 'Petition',
      subjectId: petition.id,
      metadata: {
        before: { petitionType: petition.petitionType },
        after: { petitionType },
        fromCaseId: caseId,
      },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    },
    tx,
  );
}
