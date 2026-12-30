import type { Prisma } from '@prisma/client';
import { holdsPermission } from '../authz/enforcement';
import type { DataScope } from '../auth/services/unit-scope.service';
import type { PetitionUnits } from '../common/utils/precise-scope';
import {
  recordInActionScope,
  recordInScope,
} from '../common/utils/scope-filter.util';

/** What a petition must carry for any question about who may do what with it. */
export type PetitionInHand = PetitionUnits & { enteredById: string | null };

const subject = (petition: PetitionInHand) => ({
  assignedTeamId: petition.assignedTeamId,
  processingTeamId: petition.processingTeamId,
  createdTeamId: petition.createdTeamId,
  ownerId: petition.enteredById,
});

/** Change every field, convert (SPEC BR-06). */
export function mayEditPetition(
  petition: PetitionInHand,
  scope: DataScope | null | undefined,
): boolean {
  return recordInScope(subject(petition), scope, 'write', 'Petition');
}

/** Delete: as far as the permission to delete goes, which another unit may give without this one (SPEC BR-06, BR-15). */
export function mayDeletePetition(
  petition: PetitionInHand,
  scope: DataScope | null | undefined,
): boolean {
  return recordInActionScope(subject(petition), scope, 'Petition', 'delete');
}

/** Report a processing result: whoever edits the petition, or reaches it with "Nhập kết quả xử lý" (BR-07). */
export function mayReportResult(
  petition: PetitionInHand,
  scope: DataScope | null | undefined,
): boolean {
  return (
    mayEditPetition(petition, scope) ||
    recordInActionScope(subject(petition), scope, 'Petition', 'reportResult')
  );
}

/**
 * Assign the petition to a team or to officers. A dispatcher assigns any petition a unit already has; one no unit has
 * stays with its author and their unit, whatever the flag says (BR-04).
 */
export function mayAssignPetition(
  petition: PetitionInHand,
  scope: DataScope | null | undefined,
): boolean {
  return recordInScope(subject(petition), scope, 'assign', 'Petition');
}

/** Whether the person holds `<action>:Petition` at all; how far it reaches is the scope's question. */
export async function holdsPetitionPermission(
  database: Pick<Prisma.TransactionClient, 'user'>,
  userId: string,
  action: string,
): Promise<boolean> {
  return holdsPermission(userId, `${action}:Petition`, async () => {
    const holders = await database.user.count({
      where: {
        id: userId,
        role: {
          permissions: {
            some: { permission: { action, subject: 'Petition' } },
          },
        },
      },
    });
    return holders > 0;
  });
}
