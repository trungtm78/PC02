import { StayEntryStatus, StayRecordKind } from '@prisma/client';
import type { StayRegisterKind } from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  recordInActionScope,
  recordInScope,
} from '../common/utils/scope-filter.util';
import { todayInVietnam } from './alert-level';
import { registerSubjectOf } from './stay-entry-query.service';
import {
  datesRestoreBlock,
  type StayRestoreDates,
  type StayRowReader,
} from './stay-list-rows';

/** The cells of an entry the verdict is judged from. */
export interface UnattachedEntryCells extends StayRestoreDates {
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
 * Whether the person may change the record "Tạo hồ sơ mới" would make for the entry (its team, its custody officer, the
 * kind the entry is about): the write reach the save asks, as ONE predicate, so that the box never offers a creation the
 * save then refuses (M-5). The reach of RESTORING the entry is another question, `unattachedVerdict` asks it too.
 */
export function mayWriteRecordOf(
  entry: Pick<
    UnattachedEntryCells,
    'recordKind' | 'assignedTeamId' | 'custodyOfficerId'
  >,
  scope: DataScope | null | undefined,
): boolean {
  return recordInScope(
    { assignedTeamId: entry.assignedTeamId, ownerId: entry.custodyOfficerId },
    scope,
    'write',
    entry.recordKind === StayRecordKind.INCIDENT ? 'Incident' : 'Case',
  );
}

/**
 * Judged by what `restoreWithNewRecord` asks: `restore` of the register within the reach of the entry, `write` of
 * the kind of record to create it, and the dates the restore door refuses (BR-32, AC-91; why is said by the row's
 * `restoreBlock`). The route checks all of it again.
 */
export async function unattachedVerdict(
  entry: UnattachedEntryCells,
  scope: DataScope | null,
  reader: StayRowReader,
  now: Date = new Date(),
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
  if (!restores || !recordInActionScope(reach, scope, subject, 'restore'))
    return none;
  const { limitationYears } = await reader.settings();
  if (datesRestoreBlock(entry, todayInVietnam(now), limitationYears))
    return none;
  return {
    canRestoreUnattached: true,
    canCreateRecord: creates && mayWriteRecordOf(entry, scope),
  };
}
