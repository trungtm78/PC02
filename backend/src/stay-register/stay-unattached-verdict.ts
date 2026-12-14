import { StayEntryStatus, StayRecordKind } from '@prisma/client';
import type { StayRegisterKind } from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import { recordInActionScope } from '../common/utils/scope-filter.util';
import { registerSubjectOf } from './stay-entry-query.service';
import type { StayRowReader } from './stay-list-rows';

/** The cells of an entry the verdict is judged from. */
export interface UnattachedEntryCells {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  status: StayEntryStatus;
  archivedAt: Date | null;
  incidentId: string | null;
  caseId: string | null;
  assignedTeamId: string | null;
  custodyOfficerId: string | null;
}

/** What the restore box of an entry with no record offers (BR-17, AC-38, AC-39). WIRE FORMAT. */
export interface UnattachedVerdict {
  /** The entry is in force with no record, and the person may restore it within their reach: the box is offered. */
  canRestoreUnattached: boolean;
  /** "Tạo hồ sơ mới từ bản ghi này": the person may also create the kind of record the entry is about. */
  canCreateRecord: boolean;
}

/**
 * Judged by what `restoreWithNewRecord` asks: `restore` of the register within the reach of the entry, and `write` of
 * the kind of record to create it. The route checks all of it again.
 */
export async function unattachedVerdict(
  entry: UnattachedEntryCells,
  scope: DataScope | null,
  reader: StayRowReader,
): Promise<UnattachedVerdict> {
  const none = { canRestoreUnattached: false, canCreateRecord: false };
  if (
    entry.status !== StayEntryStatus.ACTIVE ||
    entry.archivedAt !== null ||
    entry.incidentId !== null ||
    entry.caseId !== null
  )
    return none;
  const subject = registerSubjectOf(entry.register);
  const [restores, creates] = await Promise.all([
    reader.holds(subject, 'restore'),
    reader.holds(
      entry.recordKind === StayRecordKind.INCIDENT ? 'Incident' : 'Case',
      'write',
    ),
  ]);
  const reach = {
    assignedTeamId: entry.assignedTeamId,
    ownerId: entry.custodyOfficerId,
  };
  const mayRestore =
    restores && recordInActionScope(reach, scope, subject, 'restore');
  return {
    canRestoreUnattached: mayRestore,
    canCreateRecord: mayRestore && creates,
  };
}
