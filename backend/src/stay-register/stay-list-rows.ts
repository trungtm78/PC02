import { HttpException } from '@nestjs/common';
import {
  StayEntryStatus,
  StayLimitationMode,
  StayRecordKind,
  StayRegisterKind,
} from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  recordInActionScope,
  recordInScope,
} from '../common/utils/scope-filter.util';
import {
  alertLevelOf,
  todayInVietnam,
  type AlertAssessment,
  type AlertThresholds,
} from './alert-level';
import {
  registerSubjectOf,
  type StayListItem,
} from './stay-entry-query.service';
import { assertCanDelete } from './stay-entry.rules';

/** What the person may do with one row. The command checks all of it again. */
export interface StayRowCan {
  edit: boolean;
  delete: boolean;
  restore: boolean;
}

/** A row of the list with what it says beside its cells. */
export type StayListRow = StayListItem & {
  /** The limitation alert of BR-10; `null` for a row that has no level (ended, not computed, not applicable). */
  alert: AlertAssessment | null;
  can: StayRowCan;
};

/** Who is reading: the permissions the person holds, and the thresholds of the settings. */
export interface StayRowReader {
  holds(subject: string, action: string): Promise<boolean>;
  alertThresholds(): Promise<AlertThresholds>;
}

/** Only an entry of the suspension register that is in force and has a date has a level (BR-10, BR-29, AC-48). */
function alerted(
  row: StayListItem,
): row is StayListItem & { limitationEndsOn: Date } {
  return (
    row.register === StayRegisterKind.SUSPENSION &&
    row.status === StayEntryStatus.ACTIVE &&
    row.limitationMode !== StayLimitationMode.NOT_APPLICABLE &&
    row.limitationEndsOn !== null
  );
}

/** Whether a rule of the registers lets the act through; anything but its refusal is a fault and is thrown on. */
function passes(rule: () => void): boolean {
  try {
    rule();
    return true;
  } catch (error) {
    if (error instanceof HttpException) return false;
    throw error;
  }
}

/**
 * The rows of one page of `register` with their alert and their `can`, judged by the rules of the commands themselves
 * (`StayEntryCommandService`): changing by the `edit` reach, deleting and restoring by the reach of their own
 * permission, deleting only what BR-19 allows, restoring only an incident entry in force that is linked (L5, which
 * also changes the incident). Which rows may be READ is not decided here: they come from the read policy.
 */
export async function describeStayRows(
  rows: readonly StayListItem[],
  register: StayRegisterKind,
  scope: DataScope | null,
  reader: StayRowReader,
  now: Date = new Date(),
): Promise<StayListRow[]> {
  if (rows.length === 0) return [];
  const subject = registerSubjectOf(register);
  const [edits, deletes, restores, editsIncidents] = await Promise.all([
    reader.holds(subject, 'edit'),
    reader.holds(subject, 'delete'),
    reader.holds(subject, 'restore'),
    reader.holds('Incident', 'edit'),
  ]);
  const thresholds = rows.some(alerted)
    ? await reader.alertThresholds()
    : undefined;
  const today = todayInVietnam(now);

  return rows.map((row) => {
    const reached = {
      assignedTeamId: row.assignedTeamId,
      ownerId: row.custodyOfficerId,
    };
    return {
      ...row,
      alert: alerted(row)
        ? alertLevelOf(row.limitationEndsOn, today, thresholds)
        : null,
      can: {
        edit: edits && recordInScope(reached, scope, 'write', subject),
        delete:
          deletes &&
          recordInActionScope(reached, scope, subject, 'delete') &&
          passes(() => assertCanDelete(row, 'PLAIN')),
        restore:
          restores &&
          editsIncidents &&
          register === StayRegisterKind.SUSPENSION &&
          row.recordKind === StayRecordKind.INCIDENT &&
          row.incidentId !== null &&
          row.status === StayEntryStatus.ACTIVE &&
          row.archivedAt === null &&
          recordInActionScope(reached, scope, subject, 'restore'),
      },
    };
  });
}
