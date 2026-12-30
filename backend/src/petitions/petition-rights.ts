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

/** Change every field, delete, convert (SPEC BR-06). */
export function mayEditPetition(
  petition: PetitionInHand,
  scope: DataScope | null | undefined,
): boolean {
  return recordInScope(subject(petition), scope, 'write', 'Petition');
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
