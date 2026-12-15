import { HttpException } from '@nestjs/common';
import {
  CaseStatus,
  StayAlertLevel,
  StayEntryStatus,
  StayLimitationMode,
  StayRecordKind,
  StayRegisterKind,
  type IncidentStatus,
} from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  recordInActionScope,
  recordInScope,
} from '../common/utils/scope-filter.util';
import {
  REGISTER_RESTORE_TRANSITIONS,
  RESTORE_MARKER_STATUS,
} from '../incidents/incidents.constants';
import { ROLE_NAMES } from '../common/constants/role.constants';
import type { PrismaService } from '../prisma/prisma.service';
import {
  alertLevelOf,
  todayInVietnam,
  type AlertAssessment,
} from './alert-level';
import { computeLimitation } from './limitation';
import type { StayCaseMask } from './stay-case-mask';
import {
  chainPartners,
  chainReader,
  withLinkFlag,
  type StayChainReader,
} from './stay-entry-chain';
import {
  registerSubjectOf,
  type StayLimitationState,
  type StayListItem,
} from './stay-entry-query.service';
import {
  assertCanArchive,
  assertCanDelete,
  assertCanUnarchive,
} from './stay-entry.rules';
import { attachableStatus } from './stay-link.rules';
import { isReviewOverdue } from './stay-review.rules';
import { readStaySettings, type StaySettings } from './stay-settings';
import {
  NO_UNDO_OFFERS,
  undoOffers,
  type UndoOffers,
} from './stay-undo-verdict';

/** What the person may do with one row. The command checks all of it again. */
export interface StayRowCan {
  edit: boolean;
  delete: boolean;
  restore: boolean;
  /** "Lưu trữ": an entry that has ended and is not archived; `edit` of the register within the reach of changing. */
  archive: boolean;
  /** "Khôi phục lưu trữ": an archived entry, by the same right. */
  unarchive: boolean;
  /** "Gắn hồ sơ gốc" (L8): an entry in force with no record, by `edit` of the register and of the kind of record. */
  attach: boolean;
  /** "Huỷ phục hồi" (AC-102): the restoration is inside the window and the record is as the restoration left it. */
  undoRestore: boolean;
  /** "Huỷ ghi nhận hết thời hiệu" (AC-102): the same for a recorded expiry. */
  undoExpiry: boolean;
  /** "Bỏ gộp" (AC-68): the entry was merged and its target is as the merge left it. */
  unmerge: boolean;
  /** "Đóng do đối soát" (AC-103): an administrator, an entry in force linked to a record. */
  reconcile: boolean;
  /**
   * "Xoá kèm dữ liệu" (AC-72): an administrator, an entry never linked to a record, nothing merged into it; an entry of
   * a chain "Tạm đình chỉ → Đình chỉ" only where the whole chain may go with it.
   */
  purge: boolean;
}

/**
 * Why a restoration the person could otherwise make is not offered (SPEC L5): the limitation has run out (BR-32); the
 * case hides the limitation from them, so that they may not restore it (BR-18, BR-32); the incident is no longer
 * suspended (the entry and its record have diverged), with the status it is in; or the decision that suspended is dated
 * after today, so that every restoration date is refused. WIRE FORMAT: the screen words the reason.
 */
export type StayRestoreBlock =
  | { reason: 'LIMITATION_EXPIRED' }
  | { reason: 'LIMITATION_UNREADABLE' }
  | { reason: 'DECISION_DATE_IN_FUTURE' }
  | { reason: 'RECORD_NOT_SUSPENDED'; recordStatus: IncidentStatus };

/** What a row is judged from: a row of the list and one entry read by id both carry it. */
export type StayJudgedRow = Pick<
  StayListItem,
  | 'id'
  | 'register'
  | 'recordKind'
  | 'status'
  | 'caseId'
  | 'source'
  | 'everLinked'
  | 'incidentId'
  | 'previousEntryId'
  | 'archivedAt'
  | 'decisionDate'
  | 'assignedTeamId'
  | 'custodyOfficerId'
  | 'severity'
  | 'occurredOn'
  | 'receivedOn'
  | 'limitationEndsOn'
  | 'limitationMode'
  | 'expiryConfirmed'
  | 'endedAt'
  | 'mergedIntoId'
> & {
  /** Read by the list only: without them a row says nothing of its review. */
  createdAt?: Date;
  reviews?: readonly { reviewedOn: Date }[];
};

/** What a row says beside its cells. */
export interface StayRowVerdict {
  /**
   * The entry is in force but its record is deleted or no longer in the status of the register (AC-67, AC-103), judged
   * now from the record: the stored column of the same name is not read. `false` for an entry that is not in force.
   */
  divergesFromRecord: boolean;
  /** The limitation alert of BR-10; `null` for a row that has no level (ended, not computed, not applicable). */
  alert: AlertAssessment | null;
  /**
   * What the discontinuation register says of the limitation instead of an alert (AC-97, BR-29): `RUNNING` ("Còn thời
   * hiệu tới …"), `EXPIRED` ("Đã hết thời hiệu"); `null` for the suspension register and for an entry that has no
   * date, no limitation or no longer is in force.
   */
  limitationState: StayLimitationState | null;
  can: StayRowCan;
  /** "Quá kỳ rà soát" (BR-13, AC-54): the flag of the list beside "Rà soát gần nhất". */
  reviewOverdue: boolean;
  /** `null` when a restoration is offered, and when there is none to explain. */
  restoreBlock: StayRestoreBlock | null;
  /**
   * "Ghi nhận hết thời hiệu" is offered (BR-12, AC-41): the entry is in force in the suspension register, its limitation
   * has run out or cannot be computed, and the person may restore it and change its record.
   */
  canRecogniseExpiry: boolean;
  /** With `canRecogniseExpiry`: no date can be judged by, so the person's reason stands in for it (BR-12). */
  expiryNeedsReason: boolean;
}

/** A row of the list with what it says beside its cells. */
export type StayListRow = StayListItem & StayRowVerdict;

/** The incident an entry is linked to, as far as restoring the entry asks about it. */
export interface LinkedIncident {
  id: string;
  status: IncidentStatus;
  assignedTeamId: string | null;
  investigatorId: string | null;
}

/** A record an entry points at, as far as saying whether the entry still matches it (AC-67). */
export interface RecordState {
  id: string;
  status: string;
  deleted: boolean;
  /** Who holds the record: the reach of changing it is judged on the record, not on the entry. */
  assignedTeamId?: string | null;
  investigatorId?: string | null;
}

/** A link from one entry to another, which stops a plain delete of the entry linked to. */
export interface EntryLink {
  mergedIntoId: string | null;
  previousEntryId: string | null;
}

/** Who is reading, and what one page asks of the database beyond its own rows: each read at most once a page. */
export interface StayRowReader {
  holds(subject: string, action: string): Promise<boolean>;
  settings(): Promise<
    Pick<
      StaySettings,
      'alertThresholds' | 'limitationYears' | 'reviewPeriodMonths'
    >
  >;
  /** Those of `ids` that are not deleted. */
  incidents(ids: string[]): Promise<LinkedIncident[]>;
  /** The links that point at one of `ids`, whoever holds the entry they come from. */
  entryLinks(ids: string[]): Promise<EntryLink[]>;
  /** The reads of the chains the rows stand in (`chainPartners`). */
  chainLinks: StayChainReader;
  /** Whether the person is an active administrator (the role is read from the database, not from the request). */
  isAdmin(): Promise<boolean>;
  /** The state of the incidents and cases named, deleted ones included. */
  recordStates(
    incidentIds: string[],
    caseIds: string[],
  ): Promise<{ incidents: RecordState[]; cases: RecordState[] }>;
  /** What the rows still have to take back (`undoOffers`). */
  undoOffers(rows: readonly StayJudgedRow[], now: Date): Promise<UndoOffers>;
}

/** The reads of a page on the database, for a person whose permissions `holds` answers. */
export function stayRowReader(
  db: PrismaService,
  holds: StayRowReader['holds'],
  actorId?: string,
): StayRowReader {
  return {
    holds,
    isAdmin: async () => {
      if (actorId === undefined) return false;
      const user = await db.user.findUnique({
        where: { id: actorId },
        select: { isActive: true, role: { select: { name: true } } },
      });
      return user?.isActive === true && user.role.name === ROLE_NAMES.ADMIN;
    },
    recordStates: async (incidentIds, caseIds) => {
      const state = (record: {
        id: string;
        status: string;
        deletedAt: Date | null;
        assignedTeamId: string | null;
        investigatorId: string | null;
      }) => ({
        id: record.id,
        status: record.status,
        deleted: record.deletedAt !== null,
        assignedTeamId: record.assignedTeamId,
        investigatorId: record.investigatorId,
      });
      const select = {
        id: true,
        status: true,
        deletedAt: true,
        assignedTeamId: true,
        investigatorId: true,
      } as const;
      const [incidents, cases] = await Promise.all([
        incidentIds.length === 0
          ? []
          : db.incident.findMany({
              where: { id: { in: incidentIds } },
              select,
            }),
        caseIds.length === 0
          ? []
          : db.case.findMany({ where: { id: { in: caseIds } }, select }),
      ]);
      return { incidents: incidents.map(state), cases: cases.map(state) };
    },
    undoOffers: (rows, now) => undoOffers(db, rows, now),
    settings: () => readStaySettings(db),
    incidents: (ids) =>
      db.incident.findMany({
        where: { id: { in: ids }, deletedAt: null },
        select: {
          id: true,
          status: true,
          assignedTeamId: true,
          investigatorId: true,
        },
      }),
    entryLinks: (ids) =>
      db.stayEntry.findMany({
        where: {
          OR: [{ mergedIntoId: { in: ids } }, { previousEntryId: { in: ids } }],
        },
        select: { mergedIntoId: true, previousEntryId: true },
      }),
    chainLinks: chainReader(db),
  };
}

/** Only an entry of the suspension register that is in force and has a date has a level (BR-10, BR-29, AC-48). */
function alerted<Row extends StayJudgedRow>(
  row: Row,
): row is Row & { limitationEndsOn: Date } {
  return (
    row.register === StayRegisterKind.SUSPENSION &&
    row.status === StayEntryStatus.ACTIVE &&
    row.limitationMode !== StayLimitationMode.NOT_APPLICABLE &&
    row.limitationEndsOn !== null
  );
}

/** The words of the limitation of an entry of the discontinuation register in force and with a date (AC-97). */
function limitationStateOf(
  row: StayJudgedRow,
  today: Date,
): StayLimitationState | null {
  if (
    row.register !== StayRegisterKind.DISCONTINUATION ||
    row.status !== StayEntryStatus.ACTIVE ||
    row.limitationMode === StayLimitationMode.NOT_APPLICABLE ||
    row.limitationEndsOn === null
  )
    return null;
  return alertLevelOf(row.limitationEndsOn, today).level ===
    StayAlertLevel.EXPIRED
    ? 'EXPIRED'
    : 'RUNNING';
}

/** The cells the restore door judges an entry by, whatever record it is about. */
export type StayRestoreDates = Pick<
  StayJudgedRow,
  | 'limitationMode'
  | 'limitationEndsOn'
  | 'severity'
  | 'occurredOn'
  | 'receivedOn'
  | 'decisionDate'
>;

/**
 * Whether the limitation of an entry has run out, as the restore door judges it (BR-32, AC-91): its date, else the
 * date of the rule from its own values; never for "Không áp dụng thời hiệu".
 */
function runOut(
  row: StayRestoreDates,
  today: Date,
  years: StaySettings['limitationYears'],
): boolean {
  if (row.limitationMode === StayLimitationMode.NOT_APPLICABLE) return false;
  const endsOn =
    row.limitationEndsOn ??
    computeLimitation({
      severity: row.severity,
      occurredOn: row.occurredOn,
      receivedOn: row.receivedOn,
      years,
    }).endsOn;
  return (
    endsOn !== null &&
    alertLevelOf(endsOn, today).level === StayAlertLevel.EXPIRED
  );
}

/**
 * Why the restore door refuses an entry on its own dates, `null` where it does not: the limitation has run out, or the
 * decision that suspended is dated after today (a restoration is dated neither after today nor before that decision).
 * The one rule for an entry with a record and for one without.
 */
export function datesRestoreBlock(
  row: StayRestoreDates,
  today: Date,
  years: StaySettings['limitationYears'],
): StayRestoreBlock | null {
  if (runOut(row, today, years)) return { reason: 'LIMITATION_EXPIRED' };
  if (row.decisionDate !== null && row.decisionDate > today)
    return { reason: 'DECISION_DATE_IN_FUTURE' };
  return null;
}

/**
 * What "Ghi nhận hết thời hiệu" meets in an entry (BR-12): `RUN_OUT` (its last day is past), `UNCOMPUTABLE` (no date to
 * judge by, a reason is required), or `null` (still running, or "Không áp dụng thời hiệu"). The same date as `runOut`.
 */
function expiryVerdict(
  row: StayJudgedRow,
  today: Date,
  years: StaySettings['limitationYears'],
): 'RUN_OUT' | 'UNCOMPUTABLE' | null {
  if (row.limitationMode === StayLimitationMode.NOT_APPLICABLE) return null;
  const endsOn =
    row.limitationEndsOn ??
    computeLimitation({
      severity: row.severity,
      occurredOn: row.occurredOn,
      receivedOn: row.receivedOn,
      years,
    }).endsOn;
  if (endsOn === null) return 'UNCOMPUTABLE';
  return alertLevelOf(endsOn, today).level === StayAlertLevel.EXPIRED
    ? 'RUN_OUT'
    : null;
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

function reachOf(
  row: Pick<StayJudgedRow, 'assignedTeamId' | 'custodyOfficerId'>,
) {
  return {
    assignedTeamId: row.assignedTeamId,
    ownerId: row.custodyOfficerId,
  };
}

/**
 * The rows a restore is asked for (incident entries in force, linked): `null` where it is offered; the reason where it
 * is not; no key where there is nothing to say (the incident is deleted, or is not one the person may change, which L5
 * does too). Judged in the order of the restore door: the incident's status, the limitation, the dates.
 */
async function restoreVerdicts(
  rows: readonly StayJudgedRow[],
  scope: DataScope | null,
  reader: StayRowReader,
  today: Date,
  years: StaySettings['limitationYears'],
): Promise<Map<string, StayRestoreBlock | null>> {
  const incidents = new Map(
    (await reader.incidents(rows.map((row) => row.incidentId!))).map(
      (incident) => [incident.id, incident],
    ),
  );
  const verdicts = new Map<string, StayRestoreBlock | null>();
  for (const row of rows) {
    const incident = incidents.get(row.incidentId!);
    const changes =
      incident !== undefined &&
      recordInScope(
        {
          assignedTeamId: incident.assignedTeamId,
          ownerId: incident.investigatorId,
        },
        scope,
        'write',
        'Incident',
      );
    if (!changes) continue;
    if (
      !REGISTER_RESTORE_TRANSITIONS[incident.status]?.includes(
        RESTORE_MARKER_STATUS,
      )
    )
      verdicts.set(row.id, {
        reason: 'RECORD_NOT_SUSPENDED',
        recordStatus: incident.status,
      });
    else verdicts.set(row.id, datesRestoreBlock(row, today, years));
  }
  return verdicts;
}

/** The status a case is in while its entry of a register is in force. */
const CASE_STATUS_OF_REGISTER: Record<StayRegisterKind, CaseStatus> = {
  [StayRegisterKind.SUSPENSION]: CaseStatus.TAM_DINH_CHI,
  [StayRegisterKind.DISCONTINUATION]: CaseStatus.DINH_CHI,
};

/**
 * "Phục hồi" of the entries about a case (SPEC L5), by what `restoreCase` asks: a case still in the status of the
 * register and theirs to change, and a limitation that has not run out. A case that moved on is offered nothing: the
 * row already says that it differs from its case.
 */
async function caseRestoreVerdicts(
  rows: readonly StayJudgedRow[],
  register: StayRegisterKind,
  scope: DataScope | null,
  reader: StayRowReader,
  today: Date,
  years: StaySettings['limitationYears'],
): Promise<Map<string, StayRestoreBlock | null>> {
  const { cases } = await reader.recordStates(
    [],
    [...new Set(rows.map((row) => row.caseId!))],
  );
  const records = new Map(cases.map((record) => [record.id, record]));
  const verdicts = new Map<string, StayRestoreBlock | null>();
  for (const row of rows) {
    const record = records.get(row.caseId!);
    if (
      !record ||
      record.deleted ||
      record.status !== CASE_STATUS_OF_REGISTER[register] ||
      !recordInScope(
        {
          assignedTeamId: record.assignedTeamId ?? null,
          ownerId: record.investigatorId ?? null,
        },
        scope,
        'write',
        'Case',
      )
    )
      continue;
    verdicts.set(row.id, datesRestoreBlock(row, today, years));
  }
  return verdicts;
}

/** The ids of `rows` no other entry points at and that continue none: the links are RESTRICT (L11). */
async function unlinkedIds(
  rows: readonly StayJudgedRow[],
  reader: StayRowReader,
): Promise<Set<string>> {
  const free = rows.filter((row) => row.previousEntryId === null);
  if (free.length === 0) return new Set();
  const links = await reader.entryLinks(free.map((row) => row.id));
  const pointedAt = new Set(
    links.flatMap((link) => [link.mergedIntoId, link.previousEntryId]),
  );
  return new Set(
    free.filter((row) => !pointedAt.has(row.id)).map((row) => row.id),
  );
}

/**
 * The ids of `rows` a delete with data takes (AC-72), judged as `StayLifecycleService` judges it: with each row go the
 * other entries of its chain, each never linked, within reach and in a register the person may delete in; and nothing is
 * merged into any of them.
 */
async function purgeableIds(
  rows: readonly StayJudgedRow[],
  scope: DataScope | null,
  reader: StayRowReader,
): Promise<Set<string>> {
  if (rows.length === 0) return new Set();
  const chains = await chainPartners(rows, reader.chainLinks);
  const members = rows.flatMap((row) => [row, ...chains.get(row.id)!]);
  const links = await reader.entryLinks([
    ...new Set(members.map((member) => member.id)),
  ]);
  const mergedInto = new Set(links.map((link) => link.mergedIntoId));
  const offered = new Set<string>();
  for (const row of rows) {
    const partners = chains.get(row.id)!;
    const goes = await Promise.all(
      partners.map(async (partner) => {
        const subject = registerSubjectOf(partner.register);
        return (
          recordInActionScope(reachOf(partner), scope, subject, 'delete') &&
          passes(() => assertCanDelete(withLinkFlag(partner), 'WITH_DATA')) &&
          (await reader.holds(subject, 'delete'))
        );
      }),
    );
    if (
      goes.every(Boolean) &&
      [row, ...partners].every((member) => !mergedInto.has(member.id))
    )
      offered.add(row.id);
  }
  return offered;
}

/**
 * The ids of the rows in force whose record is deleted or no longer in the status of the register (AC-67, AC-103): the
 * entry and its record have diverged. Judged on the record now; nothing is stored.
 */
export async function divergentIds(
  rows: readonly Pick<
    StayJudgedRow,
    | 'id'
    | 'register'
    | 'recordKind'
    | 'status'
    | 'incidentId'
    | 'caseId'
    | 'archivedAt'
  >[],
  reader: Pick<StayRowReader, 'recordStates'>,
): Promise<Set<string>> {
  const live = rows.filter(
    (row) =>
      row.status === StayEntryStatus.ACTIVE &&
      row.archivedAt === null &&
      (row.incidentId !== null || row.caseId !== null),
  );
  if (live.length === 0) return new Set();
  const unique = (ids: (string | null)[]) => [
    ...new Set(ids.filter((id): id is string => id !== null)),
  ];
  const states = await reader.recordStates(
    unique(live.map((row) => row.incidentId)),
    unique(live.map((row) => row.caseId)),
  );
  const incidents = new Map(
    states.incidents.map((record) => [record.id, record]),
  );
  const cases = new Map(states.cases.map((record) => [record.id, record]));
  return new Set(
    live
      .filter((row) => {
        const wanted = attachableStatus(row.register, row.recordKind);
        if (wanted === null) return false;
        const record =
          row.incidentId !== null
            ? incidents.get(row.incidentId)
            : cases.get(row.caseId!);
        return (
          record === undefined || record.deleted || record.status !== wanted
        );
      })
      .map((row) => row.id),
  );
}

/** The rows that offer an undo of an ending whose incident the person may change (BR-35: the record is changed too). */
async function incidentsToUndo(
  rows: readonly StayJudgedRow[],
  offers: UndoOffers,
  scope: DataScope | null,
  reader: StayRowReader,
): Promise<Set<string>> {
  const linked = rows.filter(
    (row) =>
      row.incidentId !== null &&
      (offers.restore.has(row.id) || offers.expiry.has(row.id)),
  );
  if (linked.length === 0) return new Set();
  const incidents = new Map(
    (await reader.incidents(linked.map((row) => row.incidentId!))).map(
      (incident) => [incident.id, incident],
    ),
  );
  return new Set(
    linked
      .filter((row) => {
        const incident = incidents.get(row.incidentId!);
        return (
          incident !== undefined &&
          recordInScope(
            {
              assignedTeamId: incident.assignedTeamId,
              ownerId: incident.investigatorId,
            },
            scope,
            'write',
            'Incident',
          )
        );
      })
      .map((row) => row.id),
  );
}

/**
 * The rows of one page of `register` (or the one entry read by id) with their alert, their `can` and why a restore is
 * not offered, judged by what the commands themselves ask
 * (`StayEntryCommandService` and the restore door): changing by the `edit` reach; deleting by the reach of `delete`,
 * BR-19 and the links between entries; restoring by the reach of `restore`, the limitation, and the incident (still
 * suspended, and within the person's reach of changing incidents). A case entry is restored through its case, so
 * nothing is offered for it here; `mask` says who may not restore it at all (the door refuses them). Which rows may be
 * READ is not decided here: they come from the read policy.
 */
export async function describeStayRows<Row extends StayJudgedRow>(
  rows: readonly Row[],
  register: StayRegisterKind,
  scope: DataScope | null,
  reader: StayRowReader,
  now: Date = new Date(),
  mask?: StayCaseMask,
): Promise<(Row & StayRowVerdict)[]> {
  if (rows.length === 0) return [];
  const subject = registerSubjectOf(register);
  const [edits, deletes, restores, editsIncidents, editsCases] =
    await Promise.all([
      reader.holds(subject, 'edit'),
      reader.holds(subject, 'delete'),
      reader.holds(subject, 'restore'),
      reader.holds('Incident', 'edit'),
      reader.holds('Case', 'edit'),
    ]);
  const today = todayInVietnam(now);

  const deletable = rows.filter(
    (row) =>
      deletes &&
      recordInActionScope(reachOf(row), scope, subject, 'delete') &&
      passes(() => assertCanDelete(row, 'PLAIN')),
  );
  const restoreAsked = rows.filter(
    (row) =>
      restores &&
      editsIncidents &&
      register === StayRegisterKind.SUSPENSION &&
      row.recordKind === StayRecordKind.INCIDENT &&
      row.incidentId !== null &&
      row.status === StayEntryStatus.ACTIVE &&
      row.archivedAt === null &&
      recordInActionScope(reachOf(row), scope, subject, 'restore'),
  );
  const caseRestoreAsked = rows.filter(
    (row) =>
      restores &&
      editsCases &&
      row.recordKind === StayRecordKind.CASE &&
      row.caseId !== null &&
      row.status === StayEntryStatus.ACTIVE &&
      row.archivedAt === null &&
      mask?.hides(row.caseId, 'limitationEndsOn') !== true &&
      recordInActionScope(reachOf(row), scope, subject, 'restore'),
  );
  const unreadable = new Set(
    rows
      .filter(
        (row) =>
          restores &&
          row.recordKind === StayRecordKind.CASE &&
          row.status === StayEntryStatus.ACTIVE &&
          row.archivedAt === null &&
          mask?.hides(row.caseId, 'limitationEndsOn') === true &&
          recordInActionScope(reachOf(row), scope, subject, 'restore'),
      )
      .map((row) => row.id),
  );
  // "Ghi nhận hết thời hiệu" (BR-12): in force in the suspension register, not yet confirmed, and the person may restore
  // it and change the record it is linked to; a case that hides its limitation from the person is never offered it
  // (BR-18: the answer would tell the date).
  const expiryAsked = rows.filter(
    (row) =>
      restores &&
      row.register === StayRegisterKind.SUSPENSION &&
      row.status === StayEntryStatus.ACTIVE &&
      row.archivedAt === null &&
      !row.expiryConfirmed &&
      (row.incidentId !== null
        ? editsIncidents
        : row.caseId !== null
          ? editsCases
          : true) &&
      mask?.hides(row.caseId, 'limitationEndsOn') !== true &&
      recordInActionScope(reachOf(row), scope, subject, 'restore'),
  );
  // An entry with no record is restored from the box of its own screen (BR-17), never from its row: the row carries
  // only why that box is not there.
  const unattachedAsked = rows.filter(
    (row) =>
      restores &&
      row.incidentId === null &&
      row.caseId === null &&
      row.status === StayEntryStatus.ACTIVE &&
      row.archivedAt === null &&
      recordInActionScope(reachOf(row), scope, subject, 'restore'),
  );
  // Only a suspension entry in force is reviewed; a row read without its reviews says nothing of them.
  const reviewJudged = (row: Row) =>
    row.register === StayRegisterKind.SUSPENSION &&
    row.status === StayEntryStatus.ACTIVE &&
    row.reviews !== undefined &&
    row.createdAt !== undefined;
  const settings =
    rows.some(reviewJudged) ||
    rows.some(alerted) ||
    restoreAsked.length > 0 ||
    caseRestoreAsked.length > 0 ||
    unattachedAsked.length > 0 ||
    expiryAsked.length > 0
      ? await reader.settings()
      : undefined;
  const unattachedBlockOf = new Map(
    unattachedAsked.map((row) => [
      row.id,
      datesRestoreBlock(row, today, settings!.limitationYears),
    ]),
  );
  const expiryOf = new Map(
    expiryAsked.map((row) => [
      row.id,
      expiryVerdict(row, today, settings!.limitationYears),
    ]),
  );
  const [deleteOffered, restoreOf, caseRestoreOf] = await Promise.all([
    unlinkedIds(deletable, reader),
    restoreAsked.length > 0
      ? restoreVerdicts(
          restoreAsked,
          scope,
          reader,
          today,
          settings!.limitationYears,
        )
      : new Map<string, StayRestoreBlock | null>(),
    caseRestoreAsked.length > 0
      ? caseRestoreVerdicts(
          caseRestoreAsked,
          register,
          scope,
          reader,
          today,
          settings!.limitationYears,
        )
      : new Map<string, StayRestoreBlock | null>(),
  ]);
  // Beyond restore and delete: what the rows still have to take back, who is an administrator, and whether the record
  // still matches the entry.
  const admin = edits || deletes ? await reader.isAdmin() : false;
  const purgeable = rows.filter(
    (row) =>
      admin &&
      deletes &&
      recordInActionScope(reachOf(row), scope, subject, 'delete') &&
      passes(() => assertCanDelete(withLinkFlag(row), 'WITH_DATA')),
  );
  const [purgeOffered, offers, divergent] = await Promise.all([
    purgeableIds(purgeable, scope, reader),
    restores || edits ? reader.undoOffers(rows, now) : NO_UNDO_OFFERS,
    divergentIds(rows, reader),
  ]);
  const undoReach = await incidentsToUndo(rows, offers, scope, reader);

  return rows.map((row) => ({
    ...row,
    divergesFromRecord: divergent.has(row.id),
    alert: alerted(row)
      ? alertLevelOf(row.limitationEndsOn, today, settings?.alertThresholds)
      : null,
    limitationState: limitationStateOf(row, today),
    // Without a review the period runs from the decision day, which is not told to who may not read it.
    reviewOverdue:
      reviewJudged(row) &&
      !(
        row.reviews!.length === 0 &&
        mask?.hides(row.caseId, 'decisionDate') === true
      ) &&
      isReviewOverdue(
        { ...row, createdAt: row.createdAt! },
        row.reviews![0]?.reviewedOn ?? null,
        settings!.reviewPeriodMonths,
        today,
      ),
    can: {
      edit: edits && recordInScope(reachOf(row), scope, 'write', subject),
      delete: deleteOffered.has(row.id),
      restore:
        restoreOf.get(row.id) === null || caseRestoreOf.get(row.id) === null,
      archive:
        edits &&
        recordInScope(reachOf(row), scope, 'write', subject) &&
        passes(() =>
          assertCanArchive({
            status: row.status,
            archived: row.archivedAt !== null,
          }),
        ),
      unarchive:
        edits &&
        recordInScope(reachOf(row), scope, 'write', subject) &&
        passes(() => assertCanUnarchive({ archived: row.archivedAt !== null })),
      attach:
        edits &&
        (row.recordKind === StayRecordKind.INCIDENT
          ? editsIncidents
          : editsCases) &&
        recordInScope(reachOf(row), scope, 'write', subject) &&
        row.status === StayEntryStatus.ACTIVE &&
        row.archivedAt === null &&
        row.incidentId === null &&
        row.caseId === null &&
        attachableStatus(row.register, row.recordKind) !== null,
      undoRestore:
        restores &&
        editsIncidents &&
        offers.restore.has(row.id) &&
        undoReach.has(row.id) &&
        recordInActionScope(reachOf(row), scope, subject, 'restore'),
      undoExpiry:
        restores &&
        offers.expiry.has(row.id) &&
        (row.incidentId === null ||
          (editsIncidents && undoReach.has(row.id))) &&
        recordInActionScope(reachOf(row), scope, subject, 'restore'),
      unmerge:
        edits &&
        (row.recordKind === StayRecordKind.INCIDENT
          ? editsIncidents
          : editsCases) &&
        offers.unmerge.has(row.id) &&
        recordInScope(reachOf(row), scope, 'write', subject),
      reconcile:
        admin &&
        edits &&
        row.status === StayEntryStatus.ACTIVE &&
        row.archivedAt === null &&
        (row.incidentId !== null || row.caseId !== null) &&
        recordInScope(reachOf(row), scope, 'write', subject),
      purge: purgeOffered.has(row.id),
    },
    restoreBlock: unreadable.has(row.id)
      ? { reason: 'LIMITATION_UNREADABLE' as const }
      : (restoreOf.get(row.id) ??
        caseRestoreOf.get(row.id) ??
        unattachedBlockOf.get(row.id) ??
        null),
    canRecogniseExpiry: (expiryOf.get(row.id) ?? null) !== null,
    expiryNeedsReason: expiryOf.get(row.id) === 'UNCOMPUTABLE',
  }));
}
