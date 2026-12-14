import {
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import {
  IncidentIntakeStage,
  IncidentStatus,
  Prisma,
  StayEntryStatus,
  StayRecordKind,
  type CaseStatus,
  type StayEntry,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  buildScopeFilter,
  recordInScope,
} from '../common/utils/scope-filter.util';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ACCUSED_CELLS,
  stayCaseMask,
  type StayCaseMask,
} from './stay-case-mask';
import { StayCaseActionService } from './stay-case-action.service';
import {
  assertCustodyInReach,
  ENTRY_FIELDS,
  reachableEntry,
  StayEntryCommandService,
  type RestoreCaseEntryResult,
  type RestoreStayEntryInput,
} from './stay-entry-command.service';
import {
  entryNotFound,
  registerSubjectOf,
  stayReadWhere,
} from './stay-entry-query.service';
import { assertSameStamp } from './stay-entry-stamp';
import { OUT_OF_ARCHIVE, recordLeftArchive } from './stay-leave-archive';
import {
  assertFieldsFilled,
  assertSanity,
  entryFlags,
  isCaseUnderGovernance,
  transitionTarget,
} from './stay-entry.rules';
import {
  accusedToCopy,
  assertAttachableStatus,
  assertSameRegister,
  attachableStatus,
  LINK_HIDDEN_CELLS,
  planMergeCells,
  refuseNoActiveEntry,
  SHARED_CELLS,
  sharedValuesOnAttach,
  type MergeCellPlan,
  type SharedValues,
} from './stay-link.rules';
import { StayAlertDispatchService } from './stay-alerts/stay-alert.dispatch';
import {
  cellFromSnapshot,
  cellsChangedSince,
  mergeSnapshotOf,
  refuseNothingToUndo,
  refuseUnmergeTargetChanged,
  type MergeSnapshot,
} from './stay-undo.rules';
import {
  clearUnsettledExpiry,
  StayLimitationService,
} from './stay-limitation.service';
import { STAY_AUDIT, STAY_CHANGE_KIND } from './stay-register.codes';
import { mayWriteRecordOf } from './stay-unattached-verdict';
import {
  assertCaseEntryRestorable,
  assertIncidentReceived,
  calendarDay,
  lockCase,
  lockIncident,
  refuseMissingRecord,
  refuseSecondActive,
  StayRegisterService,
  type StayActor,
} from './stay-register.service';

type Tx = Prisma.TransactionClient;
type Scope = DataScope | null | undefined;

/** How many records one answer of the picker carries. */
export const ATTACHABLE_RECORDS_LIMIT = 20;
/** A record the person may not read, or whose entry they may not change, is dropped after the read: more are read. */
const OVERFETCH = 3;

/** A record an entry may be attached to (or merged into), as the picker lists it (WIRE FORMAT). */
export interface AttachableRecord {
  kind: StayRecordKind;
  id: string;
  code: string;
  name: string | null;
  /** The status of the record, as its own enum names it. */
  status: string;
  /** The entry in force of the record: when there is one, the entry is merged into it instead of attached (BR-16). */
  activeEntry: { id: string; code: string } | null;
}

export interface AttachStayEntryInput {
  recordId: string;
  /** The `updatedAt` of the entry the person acted on (BR-20). */
  expectedUpdatedAt: string | Date;
}

export interface AttachStayEntryResult {
  entry: StayEntry;
  record: { kind: StayRecordKind; id: string; code: string };
}

export interface MergeStayEntryInput extends AttachStayEntryInput {
  /** The `updatedAt` of the entry of the record as the comparison showed it: a merge never writes over a newer one. */
  targetExpectedUpdatedAt: string | Date;
}

/** `POST /stay-register/entries/:id/unmerge`: the entry merged in as the screen last read it, and why it is taken back. */
export interface UnmergeStayEntryInput {
  expectedUpdatedAt: string | Date;
  reason?: string | null;
}

export interface UnmergeStayEntryResult {
  /** The entry that was merged in, ACTIVE again. */
  unmerged: StayEntry;
  /** The entry of the record, with the cells it had before the merge. */
  target: StayEntry;
}

export interface MergeStayEntryResult {
  /** The entry merged in, now "Đã gộp". */
  merged: StayEntry;
  /** The entry of the record, which took the cells it lacked. */
  target: StayEntry;
}

/** What an id of a cell points at, as the person reads it (WIRE FORMAT). `articleNo` only for the crime. */
export interface MergeCellRef {
  name: string;
  articleNo?: number;
}

/** One row of the comparison, by cell. `target` is `null` for a cell the person may not read. */
export interface MergeComparisonCell extends MergeCellPlan {
  source: unknown;
  target: unknown;
  /** Only on a cell that holds an id: what each side points at, `null` where the cell is empty or not readable. */
  sourceRef?: MergeCellRef | null;
  targetRef?: MergeCellRef | null;
}

/** The relations behind the id cells of the comparison. */
const MERGE_REF_SELECT = {
  id: true,
  crime: { select: { articleNo: true, name: true } },
  fileStatus: { select: { name: true } },
  resolutionResult: { select: { name: true } },
  assignedTeam: { select: { name: true } },
  custodyOfficer: {
    select: { firstName: true, lastName: true, username: true },
  },
} satisfies Prisma.StayEntrySelect;

type MergeRefRow = Prisma.StayEntryGetPayload<{
  select: typeof MERGE_REF_SELECT;
}>;

const MERGE_REF_OF: Record<string, (row: MergeRefRow) => MergeCellRef | null> =
  {
    crimeId: ({ crime }) =>
      crime && { name: crime.name, articleNo: crime.articleNo },
    fileStatusId: ({ fileStatus }) => fileStatus,
    resolutionResultId: ({ resolutionResult }) => resolutionResult,
    assignedTeamId: ({ assignedTeam }) => assignedTeam,
    custodyOfficerId: ({ custodyOfficer: officer }) =>
      officer && {
        name:
          [officer.lastName, officer.firstName].filter(Boolean).join(' ') ||
          officer.username,
      },
  };

export interface MergeComparison {
  record: { kind: StayRecordKind; id: string; code: string };
  source: { id: string; code: string; updatedAt: Date };
  target: { id: string; code: string; updatedAt: Date };
  cells: MergeComparisonCell[];
  /** The accused of the entry merged in, and whether the target has the person already (same name and birth year). */
  accused: {
    fullName: string;
    birthYear: number | null;
    duplicate: boolean;
  }[];
}

/** A record of the picker before the person's rights are applied, whichever kind it is. */
interface PickerRow {
  kind: StayRecordKind;
  id: string;
  code: string;
  name: string | null;
  status: string;
  holders: Pick<
    StayEntry,
    'id' | 'code' | 'register' | 'assignedTeamId' | 'custodyOfficerId'
  >[];
}

/** What "Tạo hồ sơ mới" did (WIRE FORMAT): the entry as it is now, the record made, and where the restoration stands. */
export interface RestoreWithNewRecordResult {
  /** `RESTORED`, or `ACTION_DRAFTED` for a case under legal actions (the entry stays ACTIVE). */
  outcome: 'RESTORED' | 'ACTION_DRAFTED';
  entry: StayEntry;
  record: { kind: StayRecordKind; id: string; code: string };
  /** The status the incident came back to; `null` for a case. */
  status: string | null;
  action: RestoreCaseEntryResult['action'];
  /** False when the request key had already done this restoration: it is answered again, nothing is written (I-2). */
  applied: boolean;
}

/** The record as the attachment reads it, whichever kind it is. */
interface HostRecord {
  kind: StayRecordKind;
  id: string;
  code: string;
  status: string;
  assignedTeamId: string | null;
  investigatorId: string | null;
  governed: boolean;
  /** The cells shared with an entry (BR-34), as the entry stores them. */
  shared: SharedValues;
  /** The legacy column that holds the last day of the limitation. */
  limitation: Date | null;
  /** How far the handover of an incident has come; `null` for a case. */
  intakeStage: IncidentIntakeStage | null;
}

/** The cells a merge or an attachment may change on an entry besides the limitation, for history and the snapshot. */
const SNAPSHOT_CELLS = [
  ...ENTRY_FIELDS,
  'limitationEndsOn',
  'limitationMode',
  'limitationAdjustReason',
  'expiryConfirmed',
  'expiryDecisionNumber',
  'expiryDecisionDate',
  'expiryResult',
  'expiryReason',
  'missingInfo',
  'missingDecision',
  'officerUnassigned',
] as const satisfies readonly (keyof StayEntry)[];

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** A cell for a snapshot: a day as `YYYY-MM-DD`, nothing as null. */
function plain(value: unknown): Prisma.InputJsonValue | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value as Prisma.InputJsonValue;
}

/** A cell for a history row: nothing is SQL NULL, as every history row of the register writes it. */
function historyCell(
  value: unknown,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return plain(value) ?? Prisma.DbNull;
}

/** The data of the record made for an entry: the entry's own, named by its content (its code when it has none). */
function seedOf(entry: StayEntry) {
  const text = (entry.content ?? '').trim();
  return {
    name: text.split(/\r?\n/)[0].slice(0, 200).trim() || entry.code,
    description: text || null,
    severity: entry.severity,
    occurredOn: entry.occurredOn,
    receivedOn: entry.receivedOn,
    crimeId: entry.crimeId,
    assignedTeamId: entry.assignedTeamId,
    investigatorId: entry.custodyOfficerId,
    decisionNumber: entry.decisionNumber,
    decisionDate: entry.decisionDate,
  };
}

/** The calendar day a restoration was typed with (`YYYY-MM-DD`); anything else is handed on as an invalid date. */
function restoreDay(value: string | null | undefined): Date | null {
  const text = value?.trim();
  if (!text) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? new Date(`${text}T00:00:00.000Z`)
    : new Date(Number.NaN);
}

const dayText = (value: Date | null): string | null =>
  value ? value.toISOString().slice(0, 10) : null;

/**
 * Attaching an entry to the record it is about and merging it into the entry the record already has (L8, S-09, BR-16,
 * BR-34, AC-18, AC-67, AC-68). Each is ONE transaction in the order of the door: the record locked, then the entries;
 * the stamps compared (BR-20), the rules, then the writes with their history rows and one audit line of metadata
 * (BR-24). There is no way to detach: an entry attached to the wrong record is closed by an administrator (BR-36).
 *
 * The person needs `edit` of the register and of the kind of record (the route asks), the entry within the reach of
 * changing, and the record within the write scope. A case that hides its code, its name or its limitation from the
 * person (BR-18) is neither listed nor taken: the attachment writes the shared cells over it.
 */
@Injectable()
export class StayLinkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly stayLimitation?: StayLimitationService,
    @Optional() private readonly alerts?: StayAlertDispatchService,
    @Optional() private readonly door?: StayRegisterService,
    @Optional() private readonly commands?: StayEntryCommandService,
    // `forwardRef`: the case services load in a cycle with this file (see `StayEntryCommandService`); a class still
    // undefined when the decorator reads it would be left out silently, and `@Optional()` hides that until a request.
    @Optional()
    @Inject(forwardRef(() => StayCaseActionService))
    private readonly records?: StayCaseActionService,
  ) {}

  private get limitation(): StayLimitationService {
    return this.stayLimitation ?? new StayLimitationService(this.audit);
  }

  // ── The picker ─────────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * The records the entry may be attached to, to type-to-search: the same kind, in the status of the register, within
   * what the person may change, not handed on and unreceived. A record that has an entry in force is listed with it
   * (the entry is then merged into it), unless the person may not read or change that entry. Nothing for an entry that
   * is attached already or has ended.
   */
  async attachableRecords(
    actor: StayActor,
    scope: Scope,
    entryId: string,
    text: string,
  ): Promise<{ items: AttachableRecord[] }> {
    const entry = await reachableEntry(
      this.prisma,
      this.prisma,
      actor,
      scope,
      entryId,
      'change',
      false,
    );
    const status = attachableStatus(entry.register, entry.recordKind);
    if (
      status === null ||
      entry.status !== StayEntryStatus.ACTIVE ||
      entry.incidentId !== null ||
      entry.caseId !== null
    )
      return { items: [] };
    const search = text.trim();
    const rows: PickerRow[] =
      entry.recordKind === StayRecordKind.INCIDENT
        ? await this.listIncidents(scope, status as IncidentStatus, search)
        : await this.listCases(actor, scope, status as CaseStatus, search);
    const mask = await stayCaseMask(
      this.prisma,
      actor.id,
      entry.register,
      rows.map((row) => (row.kind === StayRecordKind.CASE ? row.id : null)),
      this.prisma,
      { unregistered: true },
    );
    const holders = rows.flatMap((row) => row.holders);
    const readable = await this.readableHolders(actor, entry, holders);
    const items: AttachableRecord[] = [];
    for (const row of rows) {
      if (
        row.kind === StayRecordKind.CASE &&
        LINK_HIDDEN_CELLS.some((cell) => mask.hides(row.id, cell))
      )
        continue;
      const [holder] = row.holders;
      if (holder) {
        const mergeable =
          row.holders.length === 1 &&
          holder.register === entry.register &&
          readable.has(holder.id) &&
          recordInScope(
            {
              assignedTeamId: holder.assignedTeamId,
              ownerId: holder.custodyOfficerId,
            },
            scope,
            'write',
            registerSubjectOf(entry.register),
          );
        if (!mergeable) continue;
      }
      items.push({
        kind: row.kind,
        id: row.id,
        code: row.code,
        name: row.name,
        status: row.status,
        activeEntry: holder ? { id: holder.id, code: holder.code } : null,
      });
      if (items.length === ATTACHABLE_RECORDS_LIMIT) break;
    }
    return { items };
  }

  private async listIncidents(
    scope: Scope,
    status: IncidentStatus,
    search: string,
  ) {
    const rows = await this.prisma.incident.findMany({
      where: {
        AND: [
          {
            deletedAt: null,
            status,
            OR: [
              { intakeStage: null },
              { intakeStage: IncidentIntakeStage.DA_NHAN },
            ],
          },
          (buildScopeFilter(scope ?? null, 'write', 'Incident') ??
            {}) as Prisma.IncidentWhereInput,
          search
            ? {
                OR: [
                  { code: { contains: search, mode: 'insensitive' } },
                  { name: { contains: search, mode: 'insensitive' } },
                ],
              }
            : {},
        ],
      },
      select: {
        id: true,
        code: true,
        name: true,
        status: true,
        stayEntries: {
          where: { status: StayEntryStatus.ACTIVE },
          select: HOLDER_SELECT,
        },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: ATTACHABLE_RECORDS_LIMIT * OVERFETCH,
    });
    return rows.map((row) => ({
      kind: StayRecordKind.INCIDENT,
      id: row.id,
      code: row.code,
      name: row.name as string | null,
      status: row.status as string,
      holders: row.stayEntries,
    }));
  }

  private async listCases(
    actor: StayActor,
    scope: Scope,
    status: CaseStatus,
    search: string,
  ) {
    // A case is offered only to a person who may READ it, by the condition of the case list itself (restricted cases,
    // grants, representation; BR-18, AC-111): a picker is a read path of the register, and its row names the case.
    const governance = new CaseGovernanceService(this.prisma);
    if (
      !(await governance.hasEntityPermission(
        this.prisma,
        actor.id,
        'Case',
        'read',
      ))
    )
      return [];
    const readable = await governance.readableCaseWhere(this.prisma, {
      actorId: actor.id,
    });
    const rows = await this.prisma.case.findMany({
      where: {
        AND: [
          { deletedAt: null, status },
          readable,
          (buildScopeFilter(scope ?? null, 'write', 'Case') ??
            {}) as Prisma.CaseWhereInput,
          search
            ? {
                OR: [
                  { caseCode: { contains: search, mode: 'insensitive' } },
                  { name: { contains: search, mode: 'insensitive' } },
                ],
              }
            : {},
        ],
      },
      select: {
        id: true,
        caseCode: true,
        name: true,
        status: true,
        stayEntries: {
          where: { status: StayEntryStatus.ACTIVE },
          select: HOLDER_SELECT,
        },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: ATTACHABLE_RECORDS_LIMIT * OVERFETCH,
    });
    return rows.map((row) => ({
      kind: StayRecordKind.CASE,
      id: row.id,
      code: row.caseCode ?? row.id,
      name: row.name as string | null,
      status: row.status as string,
      holders: row.stayEntries,
    }));
  }

  /** The entries among `holders` the person may read, by THE read policy of the registers (BR-18). */
  private async readableHolders(
    actor: StayActor,
    entry: StayEntry,
    holders: readonly { id: string }[],
  ): Promise<Set<string>> {
    if (holders.length === 0) return new Set();
    const policy = await stayReadWhere(this.prisma, actor, entry.register);
    const found = await this.prisma.stayEntry.findMany({
      where: { AND: [{ id: { in: holders.map((h) => h.id) } }, policy] },
      select: { id: true },
    });
    return new Set(found.map((row) => row.id));
  }

  // ── Attaching ──────────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * "Gắn hồ sơ gốc" (L8, BR-16, BR-34, AC-18, AC-67, AC-93): the entry (ACTIVE, not attached) gets the record. The
   * record must be of the entry's kind, in the status of its register, received, within the person's write scope and
   * without an entry in force (BR-02: the entry is then merged, not attached). The status before comes from the latest
   * row of the history of the record into that status; the shared cells follow BR-34 (the record's value wins, the
   * record takes the entry's where it has none) and the limitation is computed again over them; "đã từng gắn hồ sơ"
   * is set for good (BR-19). A confirmed expiry that the new limitation unsettles is taken off (BR-12).
   */
  async attach(
    actor: StayActor,
    scope: Scope,
    entryId: string,
    input: AttachStayEntryInput,
    now: Date = new Date(),
  ): Promise<AttachStayEntryResult> {
    const result = await this.prisma.$transaction(async (tx) => {
      const { entry, host } = await this.lockedPair(
        tx,
        actor,
        scope,
        entryId,
        input,
      );
      transitionTarget(factsOf(entry), 'ATTACH');
      await this.assertHostTakesEntry(tx, actor, scope, entry, host);
      return this.writeAttachment(tx, actor, entry, host, now);
    });
    await this.alerts?.runAfterCommand([result.entry.id]);
    return result;
  }

  /**
   * The writes of an attachment, once the entry and the record are locked and judged: the same for "Gắn hồ sơ gốc" and for
   * the record "Tạo hồ sơ mới" has just made (BR-17).
   */
  private async writeAttachment(
    tx: Tx,
    actor: StayActor,
    entry: StayEntry,
    host: HostRecord,
    now: Date,
    requestKey: string | null = null,
  ): Promise<AttachStayEntryResult> {
    const holder = await tx.stayEntry.findFirst({
      where: { ...keyOf(host), status: StayEntryStatus.ACTIVE },
      select: { id: true, code: true, register: true },
    });
    // BR-18: the refusal names the entry that holds the record's place only to a person who may read that entry.
    if (holder)
      await refuseSecondActive(tx, { prisma: this.prisma, actor }, holder);

    const previousStatus = await this.statusBefore(tx, host);
    const shared = sharedValuesOnAttach(
      {
        severity: entry.severity,
        occurredOn: entry.occurredOn,
        receivedOn: entry.receivedOn,
      },
      host.shared,
    );
    const limitation = await this.limitation.limitationFor(tx, shared, entry);
    const after = {
      ...shared,
      limitationEndsOn: limitation.limitationEndsOn,
      limitationMode: limitation.limitationMode,
    };
    const changed = (
      [...SHARED_CELLS, 'limitationEndsOn', 'limitationMode'] as const
    ).filter((cell) => !same(entry[cell], after[cell]));
    const updated = await tx.stayEntry.update({
      where: { id: entry.id },
      data: {
        ...keyOf(host),
        everLinked: true,
        previousStatus: previousStatus ?? entry.previousStatus,
        ...Object.fromEntries(changed.map((cell) => [cell, after[cell]])),
      },
    });
    await tx.stayEntryChange.createMany({
      data: [
        ...changed.map((cell) => ({
          entryId: entry.id,
          kind: STAY_CHANGE_KIND.UPDATE,
          field: cell,
          oldValue: historyCell(entry[cell]),
          newValue: historyCell(after[cell]),
          changedById: actor.id,
        })),
        {
          entryId: entry.id,
          kind: STAY_CHANGE_KIND.ATTACH,
          oldValue: Prisma.DbNull,
          newValue: {
            recordKind: host.kind,
            recordId: host.id,
            recordCode: host.code,
            previousStatus,
            recordLimitationEndsOn: dayText(host.limitation),
            // The key of "Tạo hồ sơ mới" that made the record: a request sent again is found by it (I-2).
            ...(requestKey !== null && { requestKey }),
          },
          changedById: actor.id,
        },
      ],
    });
    await this.audit.log(
      {
        userId: actor.id,
        action: STAY_AUDIT.ENTRY_ATTACHED,
        subject: registerSubjectOf(entry.register),
        subjectId: entry.id,
        metadata: {
          code: entry.code,
          register: entry.register,
          recordKind: host.kind,
          recordId: host.id,
          previousStatus,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
    // BR-12: the limitation may have moved to a day still running: the confirmation of its expiry goes with it.
    const cleared =
      (await clearUnsettledExpiry(
        tx,
        this.audit,
        entry,
        limitation,
        actor,
        now,
      )) ?? updated;
    // BR-34: the record takes what it lacked, and its legacy limitation column follows the entry.
    await this.limitation.pushToRecord(
      tx,
      cleared,
      [...SHARED_CELLS, 'limitationEndsOn', 'limitationMode'],
      actor,
      entry.limitationEndsOn,
    );
    return {
      entry: await tx.stayEntry.findUniqueOrThrow({
        where: { id: entry.id },
      }),
      record: { kind: host.kind, id: host.id, code: host.code },
    };
  }

  // ── "Tạo hồ sơ mới" (BR-17) ────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Restoring an entry that has no record by making one (BR-17, AC-39). The person needs the right to create the kind
   * of record (the route asks) and the record's data is the entry's, with the next code of its counter.
   *
   * An incident: in ONE transaction the incident is created in Tạm đình chỉ, the entry is attached and restored, and the
   * incident ends in Đang xác minh; a failure anywhere leaves nothing behind. A case: in one transaction the case is
   * created in Tạm đình chỉ / Đình chỉ with the entry attached and still ACTIVE, then the restoration goes on as for
   * any case (its own edit, or the draft of the legal action when the case is under legal actions). Everything the
   * restoration can refuse for its own fields (the typed decision, the limitation, the day) is judged in that first
   * transaction, by the function of the door, so a refusal leaves no case behind. What can still refuse after it is
   * what no one can know before: the entry touched by someone else between the two transactions, the person's reach
   * changed, the case's own validation. That leaves a case in the phase with its entry in force, which the ordinary
   * "Phục hồi" of the entry restores (the case's edit cannot be run inside another transaction).
   */
  async restoreWithNewRecord(
    actor: StayActor,
    scope: Scope,
    entryId: string,
    input: RestoreStayEntryInput,
    now: Date = new Date(),
  ): Promise<RestoreWithNewRecordResult> {
    const records = this.records;
    if (!records)
      throw new Error(
        'StayLinkService.restoreWithNewRecord needs StayCaseActionService',
      );
    const probe = await this.prisma.stayEntry.findUnique({
      where: { id: entryId },
      select: { recordKind: true, register: true },
    });
    if (!probe) entryNotFound();
    // A request sent again with the key that made this restoration is answered with it (`applied: false`), whatever the
    // stamp has become since: the screen guards a double click, this guards a network retry (I-2).
    const requestKey = input.requestKey?.trim() || null;
    if (requestKey !== null) {
      const replay = await this.replayOf(actor, scope, entryId, requestKey);
      if (replay) return replay;
    }
    if (probe.recordKind === StayRecordKind.CASE) {
      const door = this.commands;
      if (!door)
        throw new Error(
          'StayLinkService.restoreWithNewRecord needs StayEntryCommandService',
        );
      const made = await this.prisma.$transaction(async (tx) => {
        const entry = await this.lockedUnattached(
          tx,
          actor,
          scope,
          entryId,
          input,
          now,
        );
        const created = await records.createCase(
          tx,
          { register: entry.register, ...seedOf(entry) },
          actor.id,
        );
        const host = await this.lockHost(tx, StayRecordKind.CASE, created.id);
        await this.audit.log(this.createdLine(actor, entry, host), tx);
        const attached = await this.writeAttachment(
          tx,
          actor,
          entry,
          host,
          now,
          requestKey,
        );
        // What the case's own edit refuses a restoration for (a limitation that has run out, a day before the decision
        // that suspended) is judged HERE, on the entry as the attachment left it and by the very function the door runs:
        // a refusal rolls back the case, its code and the attachment together (BR-17, I-1).
        await assertCaseEntryRestorable(
          tx,
          actor,
          attached.entry,
          {
            number: input.restoreDecisionNumber,
            date: restoreDay(input.restoreDecisionDate),
            basis: input.restoreBasis,
          },
          now,
        );
        return attached;
      });
      const restored: RestoreCaseEntryResult = await door.restoreCase(
        actor,
        scope,
        entryId,
        { ...input, expectedUpdatedAt: made.entry.updatedAt },
        now,
      );
      await this.alerts?.runAfterCommand([restored.entry.id]);
      return {
        outcome: restored.outcome,
        entry: restored.entry,
        record: made.record,
        status: null,
        action: restored.action,
        applied: true,
      };
    }
    const door = this.door;
    if (!door)
      throw new Error(
        'StayLinkService.restoreWithNewRecord needs StayRegisterService',
      );
    const result = await this.prisma.$transaction(async (tx) => {
      const entry = await this.lockedUnattached(
        tx,
        actor,
        scope,
        entryId,
        input,
        now,
      );
      const created = await records.createIncident(tx, seedOf(entry), actor.id);
      const host = await this.lockHost(tx, StayRecordKind.INCIDENT, created.id);
      await this.audit.log(this.createdLine(actor, entry, host), tx);
      const attached = await this.writeAttachment(
        tx,
        actor,
        entry,
        host,
        now,
        requestKey,
      );
      const restored = await door.restoreIncident(
        tx,
        {
          incidentId: host.id,
          entryId: entry.id,
          expectedEntryUpdatedAt: attached.entry.updatedAt,
          requestKey,
          restoreDecisionNumber: input.restoreDecisionNumber,
          restoreDecisionDate: restoreDay(input.restoreDecisionDate),
          restoreBasis: input.restoreBasis,
          restoreResult: input.restoreResult as never,
          // A record made now has no status before: it comes back to the first status of a verified incident (BR-17).
          chosenStatus: IncidentStatus.DANG_XAC_MINH,
        },
        actor,
        now,
      );
      return {
        outcome: 'RESTORED' as const,
        entry: restored.entry,
        record: attached.record,
        status: restored.status as string,
        action: null,
        applied: true,
      };
    });
    await this.alerts?.runAfterCommand([result.entry.id]);
    return result;
  }

  /**
   * The restoration a request key of "Tạo hồ sơ mới" already did, as it was answered: the key is kept on the attachment
   * row of the entry it restored. `null` when this entry was not restored under this key (a key of another entry is not
   * a replay). The person needs the same reach as for the restoration itself.
   */
  private async replayOf(
    actor: StayActor,
    scope: Scope,
    entryId: string,
    requestKey: string,
  ): Promise<RestoreWithNewRecordResult | null> {
    const entry = await reachableEntry(
      this.prisma,
      this.prisma,
      actor,
      scope,
      entryId,
      'restore',
      false,
    );
    if (entry.status !== StayEntryStatus.RESTORED) return null;
    const row = await this.prisma.stayEntryChange.findFirst({
      where: {
        entryId,
        kind: STAY_CHANGE_KIND.ATTACH,
        newValue: { path: ['requestKey'], equals: requestKey },
      },
      select: { id: true },
    });
    if (!row) return null;
    if (entry.incidentId !== null) {
      const incident = await this.prisma.incident.findUniqueOrThrow({
        where: { id: entry.incidentId },
        select: { id: true, code: true, status: true },
      });
      const snapshot = entry.recordSnapshot as { restoredTo?: string } | null;
      return {
        outcome: 'RESTORED',
        entry,
        record: {
          kind: StayRecordKind.INCIDENT,
          id: incident.id,
          code: incident.code,
        },
        status: snapshot?.restoredTo ?? incident.status,
        action: null,
        applied: false,
      };
    }
    if (entry.caseId === null) return null;
    const record = await this.prisma.case.findUniqueOrThrow({
      where: { id: entry.caseId },
      select: { id: true, caseCode: true },
    });
    return {
      outcome: 'RESTORED',
      entry,
      record: {
        kind: StayRecordKind.CASE,
        id: record.id,
        code: record.caseCode ?? record.id,
      },
      status: null,
      action: null,
      applied: false,
    };
  }

  /**
   * The entry of "Tạo hồ sơ mới", locked, ACTIVE, with no record, its stamp the one the person saw, the restoration it
   * is asked for typed and sane, and the record it will have within what the person may change.
   */
  private async lockedUnattached(
    tx: Tx,
    actor: StayActor,
    scope: Scope,
    entryId: string,
    input: RestoreStayEntryInput,
    now: Date,
  ): Promise<StayEntry> {
    const entry = await reachableEntry(
      this.prisma,
      tx,
      actor,
      scope,
      entryId,
      'restore',
      true,
    );
    assertSameStamp(entry, input.expectedUpdatedAt);
    transitionTarget(factsOf(entry), 'ATTACH');
    const date = restoreDay(input.restoreDecisionDate);
    assertFieldsFilled(
      {
        restoreDecisionNumber: input.restoreDecisionNumber?.trim(),
        restoreDecisionDate: date,
        restoreBasis: input.restoreBasis?.trim(),
      },
      ['restoreDecisionNumber', 'restoreDecisionDate', 'restoreBasis'],
    );
    assertSanity(
      { decisionNumber: input.restoreDecisionNumber, decisionDate: date },
      {
        today: now,
        changed: ['decisionNumber', 'decisionDate'],
        decisionNumberField: 'restoreDecisionNumber',
      },
    );
    if (!mayWriteRecordOf(entry, scope))
      throw new ForbiddenException('Insufficient permissions');
    return entry;
  }

  /** The audit line of a record made for an entry: which record, never its content (BR-24). */
  private createdLine(actor: StayActor, entry: StayEntry, host: HostRecord) {
    return {
      userId: actor.id,
      action: STAY_AUDIT.RECORD_CREATED_FROM_ENTRY,
      subject: registerSubjectOf(entry.register),
      subjectId: entry.id,
      metadata: {
        code: entry.code,
        register: entry.register,
        recordKind: host.kind,
        recordId: host.id,
        recordCode: host.code,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    };
  }

  // ── Comparing and merging ──────────────────────────────────────────────────────────────────────────────────────

  /**
   * The comparison of an entry not attached with the entry in force of `recordId`, cell by cell (AC-68): what the merge
   * would give the entry of the record, and what stays. Writes nothing. A cell of the target the person may not read
   * is not compared (`HIDDEN`): nothing here depends on a value they cannot see (BR-18).
   */
  async compare(
    actor: StayActor,
    scope: Scope,
    entryId: string,
    recordId: string,
  ): Promise<MergeComparison> {
    return this.prisma.$transaction(async (tx) => {
      const probe = await this.probeKind(tx, entryId);
      const host = await this.readHost(tx, probe, recordId);
      const source = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        entryId,
        'change',
        false,
      );
      transitionTarget(factsOf(source), 'MERGE');
      await this.assertHostTakesEntry(tx, actor, scope, source, host);
      const target = await this.targetOf(tx, actor, scope, source, host);
      const mask = await this.maskOf(tx, actor, target);
      const plan = planMergeCells(
        ENTRY_FIELDS,
        source,
        target,
        (field) => mask.hides(target.caseId, field),
        host.governed,
      );
      const shown = mask.apply(target);
      const accused = await this.accusedOf(tx, source, target);
      const refs = new Map(
        (
          await tx.stayEntry.findMany({
            where: { id: { in: [source.id, target.id] } },
            select: MERGE_REF_SELECT,
          })
        ).map((row) => [row.id, row]),
      );
      return {
        record: { kind: host.kind, id: host.id, code: host.code },
        source: {
          id: source.id,
          code: source.code,
          updatedAt: source.updatedAt,
        },
        target: {
          id: target.id,
          code: target.code,
          updatedAt: target.updatedAt,
        },
        cells: plan.map((cell) => {
          const field = cell.field as keyof StayEntry;
          const seen = cell.outcome === 'HIDDEN' ? null : shown[field];
          const refOf = MERGE_REF_OF[cell.field];
          return {
            ...cell,
            source: source[field],
            target: seen,
            ...(refOf && {
              sourceRef: refOf(refs.get(source.id)!),
              // Never what stands behind a value the person may not read (BR-18).
              targetRef: seen ? refOf(refs.get(target.id)!) : null,
            }),
          };
        }),
        accused: accused.shown,
      };
    });
  }

  /**
   * "Gộp" (L8, BR-16, AC-68): the entry of the record takes the cells it lacks and the accused it has not, the entry
   * merged in becomes "Đã gộp" and names it. The snapshot kept on the merged entry holds what "Bỏ gộp" needs: the values
   * of the target before and after, the accused copied, what the record held before, and the stamp of the target right
   * after the merge. Cells the person may not read are not touched. The limitation is computed again and the record
   * follows (BR-34); a confirmed expiry that the new limitation unsettles goes (BR-12).
   */
  async merge(
    actor: StayActor,
    scope: Scope,
    entryId: string,
    input: MergeStayEntryInput,
    now: Date = new Date(),
  ): Promise<MergeStayEntryResult> {
    const result = await this.prisma.$transaction(async (tx) => {
      const probe = await this.probeKind(tx, entryId);
      const host = await this.lockHost(tx, probe, input.recordId);
      const holder = await tx.stayEntry.findFirst({
        where: { ...keyOf(host), status: StayEntryStatus.ACTIVE },
        select: { id: true },
      });
      // The two entries, locked in id order: two merges that meet over the same pair never wait for each other in a cycle.
      await tx.$queryRaw`SELECT id FROM "stay_entries" WHERE id IN (${entryId}, ${holder?.id ?? entryId}) ORDER BY id FOR UPDATE`;
      const source = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        entryId,
        'change',
        true,
      );
      assertSameStamp(source, input.expectedUpdatedAt);
      // Within the person's reach first: whether the record has an entry in force, or what it is, is theirs to be told
      // only once they may change the record (M-1, BR-18).
      await this.assertHostWithinReach(tx, actor, scope, source, host);
      if (!holder) refuseNoActiveEntry(host.kind);
      const target = await this.targetOf(tx, actor, scope, source, host);
      assertSameStamp(target, input.targetExpectedUpdatedAt);
      transitionTarget(factsOf(source), 'MERGE');
      assertAttachableStatus(source, host);
      const mask = await this.maskOf(tx, actor, target);
      if (LINK_HIDDEN_CELLS.some((cell) => mask.hides(target.caseId, cell)))
        throw new ForbiddenException(
          'Protected native field write: limitationEndsOn',
        );

      const plan = planMergeCells(
        ENTRY_FIELDS,
        source,
        target,
        (field) => mask.hides(target.caseId, field),
        host.governed,
      );
      const filled = plan
        .filter((cell) => cell.outcome === 'FILL')
        .map((cell) => cell.field) as (typeof ENTRY_FIELDS)[number][];
      const values = {
        ...Object.fromEntries(ENTRY_FIELDS.map((f) => [f, target[f]])),
        ...Object.fromEntries(filled.map((f) => [f, source[f]])),
      } as Pick<StayEntry, (typeof ENTRY_FIELDS)[number]>;
      const moved = (['assignedTeamId', 'custodyOfficerId'] as const).filter(
        (field) => filled.includes(field),
      );
      if (moved.length > 0)
        assertCustodyInReach(
          values,
          scope,
          target.register,
          filled.includes('assignedTeamId'),
          moved[0],
        );

      const limitation = await this.limitation.limitationFor(
        tx,
        values,
        target,
      );
      const flags = entryFlags(target.source, {
        recordKind: target.recordKind,
        crimeId: values.crimeId,
        content: values.content,
        decisionNumber: values.decisionNumber,
        decisionDate: values.decisionDate,
        assignedTeamId: values.assignedTeamId,
      });
      const accused = await this.accusedOf(tx, source, target);
      const hiddenAccused = new Set(
        (
          Object.entries(ACCUSED_CELLS) as [
            keyof typeof ACCUSED_CELLS,
            string,
          ][]
        )
          .filter(([, cell]) => mask.hides(target.caseId, cell))
          .map(([column]) => column),
      );
      const record = { kind: host.kind, id: host.id };
      const recordBefore = await this.limitation.recordColumnsOf(tx, record);

      const updatedTarget = await tx.stayEntry.update({
        where: { id: target.id },
        data: {
          ...Object.fromEntries(filled.map((f) => [f, values[f]])),
          limitationEndsOn: limitation.limitationEndsOn,
          limitationMode: limitation.limitationMode,
          // Raised, never lowered: a cell the merge did not fill keeps the flag it had earned (BR-27).
          missingInfo: target.missingInfo && flags.missingInfo,
          missingDecision: target.missingDecision && flags.missingDecision,
          officerUnassigned: values.custodyOfficerId === null,
        },
      });
      const copied: {
        id: string;
        fullName: string;
        birthYear: number | null;
      }[] = [];
      if (accused.toCopy.length > 0) {
        const position = accused.targetCount;
        for (const [index, person] of accused.toCopy.entries()) {
          const created = await tx.stayEntryAccused.create({
            data: {
              entryId: target.id,
              fullName: person.fullName,
              birthYear: person.birthYear,
              prosecutionDecisionNumber: hiddenAccused.has(
                'prosecutionDecisionNumber',
              )
                ? null
                : person.prosecutionDecisionNumber,
              prosecutionDecisionDate: hiddenAccused.has(
                'prosecutionDecisionDate',
              )
                ? null
                : person.prosecutionDecisionDate,
              stayDecisionNumber: hiddenAccused.has('stayDecisionNumber')
                ? null
                : person.stayDecisionNumber,
              stayDecisionDate: hiddenAccused.has('stayDecisionDate')
                ? null
                : person.stayDecisionDate,
              // A subject belongs to ONE case: the person of the merged entry names none of the target's.
              subjectId: null,
              position: position + index + 1,
            },
          });
          copied.push({
            id: created.id,
            fullName: person.fullName,
            birthYear: person.birthYear,
          });
        }
      }
      const written =
        (await clearUnsettledExpiry(
          tx,
          this.audit,
          target,
          limitation,
          actor,
          now,
        )) ?? updatedTarget;
      await this.limitation.pushToRecord(
        tx,
        written,
        [...SHARED_CELLS, 'limitationEndsOn', 'limitationMode'],
        actor,
        target.limitationEndsOn,
      );
      const targetAfter = await tx.stayEntry.findUniqueOrThrow({
        where: { id: target.id },
      });
      const changedCells = SNAPSHOT_CELLS.filter(
        (cell) => !same(target[cell], targetAfter[cell]),
      );
      await tx.stayEntryChange.createMany({
        data: [
          ...changedCells.map((cell) => ({
            entryId: target.id,
            kind: STAY_CHANGE_KIND.UPDATE,
            field: cell,
            oldValue: historyCell(target[cell]),
            newValue: historyCell(targetAfter[cell]),
            changedById: actor.id,
          })),
          {
            entryId: target.id,
            kind: STAY_CHANGE_KIND.MERGE,
            oldValue: Prisma.DbNull,
            newValue: {
              role: 'TARGET',
              entryId: source.id,
              code: source.code,
              fields: changedCells,
              accusedAdded: copied.length,
            },
            changedById: actor.id,
          },
        ],
      });

      // Read after every write to the target: this is the stamp "Bỏ gộp" compares (BR-16).
      const stamp = (
        await tx.stayEntry.findUniqueOrThrow({
          where: { id: target.id },
          select: { updatedAt: true },
        })
      ).updatedAt;
      const snapshot = {
        version: 1,
        targetId: target.id,
        targetCode: target.code,
        record: { kind: host.kind, id: host.id, code: host.code },
        target: {
          before: Object.fromEntries(
            changedCells.map((cell) => [cell, plain(target[cell])]),
          ),
          after: Object.fromEntries(
            changedCells.map((cell) => [cell, plain(targetAfter[cell])]),
          ),
          updatedAt: stamp.toISOString(),
        },
        accusedCopied: copied,
        recordBefore,
        recordAfter: await this.limitation.recordColumnsOf(tx, record),
      };
      const merged = await tx.stayEntry.update({
        where: { id: source.id },
        data: {
          status: transitionTarget(factsOf(source), 'MERGE'),
          mergedIntoId: target.id,
          endedAt: now,
          mergeSnapshot: snapshot as unknown as Prisma.InputJsonObject,
        },
      });
      await tx.stayEntryChange.create({
        data: {
          entryId: source.id,
          kind: STAY_CHANGE_KIND.MERGE,
          oldValue: { status: source.status },
          newValue: {
            role: 'SOURCE',
            status: merged.status,
            entryId: target.id,
            code: target.code,
          },
          changedById: actor.id,
        },
      });
      await this.audit.log(
        {
          userId: actor.id,
          action: STAY_AUDIT.ENTRY_MERGED,
          subject: registerSubjectOf(source.register),
          subjectId: source.id,
          metadata: {
            code: source.code,
            into: target.code,
            register: source.register,
            recordKind: host.kind,
            recordId: host.id,
            cells: changedCells.length,
            accusedAdded: copied.length,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
      return {
        merged,
        target: await tx.stayEntry.findUniqueOrThrow({
          where: { id: target.id },
        }),
      };
    });
    await this.alerts?.runAfterCommand([result.target.id]);
    return result;
  }

  /**
   * "Bỏ gộp" (L8, BR-16, AC-68, AC-121): takes a merge back, in one transaction. The record locked first, then the two
   * entries in id order; the stamp of the entry merged in compared (BR-20), a reason given; and the target must still be
   * as the merge left it (its stamp is the one the snapshot kept): when it is not, nothing is written and the cells that
   * changed are named, so that nothing a person or a process did since is written over. Then the target's cells go back to
   * the values before the merge (the expiry mark the merge took off included), the accused the merge copied are removed by
   * their ids, the record follows (BR-34), and the entry merged in is ACTIVE again with no link and no snapshot. Each entry
   * has its history rows (the reason on them) and one audit line names no value.
   */
  async unmerge(
    actor: StayActor,
    scope: Scope,
    entryId: string,
    input: UnmergeStayEntryInput,
  ): Promise<UnmergeStayEntryResult> {
    const result = await this.prisma.$transaction(async (tx) => {
      const probe = await tx.stayEntry.findUnique({
        where: { id: entryId },
        select: { status: true, mergeSnapshot: true, mergedIntoId: true },
      });
      if (!probe) entryNotFound();
      const kept = mergeSnapshotOf(probe);
      if (kept === null || probe.mergedIntoId === null)
        return refuseNothingToUndo(probe.status);
      // The record locked first, then the entries in id order (the order every command of the register takes).
      const host = await this.lockHost(tx, kept.record.kind, kept.record.id);
      await tx.$queryRaw`SELECT id FROM "stay_entries" WHERE id IN (${entryId}, ${kept.targetId}) ORDER BY id FOR UPDATE`;
      const source = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        entryId,
        'change',
        true,
      );
      assertSameStamp(source, input.expectedUpdatedAt);
      const snapshot = mergeSnapshotOf(source);
      if (snapshot === null || source.mergedIntoId !== snapshot.targetId)
        return refuseNothingToUndo(source.status);
      const status = transitionTarget(factsOf(source), 'UNMERGE');
      const reason = input.reason?.trim() || null;
      assertFieldsFilled({ reason }, ['reason']);
      const target = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        snapshot.targetId,
        'change',
        true,
      );
      if (target.updatedAt.toISOString() !== snapshot.target.updatedAt)
        return refuseUnmergeTargetChanged(
          await this.cellsChangedAfterMerge(tx, source, target, snapshot),
          target.status,
        );
      await this.assertHostTakesEntry(tx, actor, scope, target, host);

      const mask = await this.maskOf(tx, actor, target);
      const cells = Object.keys(snapshot.target.before);
      if (
        [...cells, ...LINK_HIDDEN_CELLS].some((cell) =>
          mask.hides(target.caseId, cell),
        )
      )
        throw new ForbiddenException(
          'Protected native field write: limitationEndsOn',
        );
      const restored = await tx.stayEntry.update({
        where: { id: target.id },
        data: Object.fromEntries(
          cells.map((cell) => [
            cell,
            cellFromSnapshot(
              snapshot.target.before[cell],
              target[cell as keyof StayEntry],
            ),
          ]),
        ) as Prisma.StayEntryUncheckedUpdateInput,
      });
      await tx.stayEntryAccused.deleteMany({
        where: {
          id: { in: snapshot.accusedCopied.map((person) => person.id) },
          entryId: target.id,
        },
      });
      const record = { kind: host.kind, id: host.id };
      const found = await this.limitation.recordColumnsOf(tx, record);
      await this.limitation.pushToRecord(
        tx,
        restored,
        [...SHARED_CELLS, 'limitationEndsOn', 'limitationMode'],
        actor,
        target.limitationEndsOn,
      );
      if (snapshot.recordAfter)
        await this.limitation.giveBackRecordColumns(
          tx,
          record,
          { before: snapshot.recordBefore, after: snapshot.recordAfter },
          found,
          actor,
          target.id,
        );
      const back = await tx.stayEntry.update({
        where: { id: source.id },
        data: {
          status,
          mergedIntoId: null,
          endedAt: null,
          mergeSnapshot: Prisma.DbNull,
          ...OUT_OF_ARCHIVE,
        },
      });
      await tx.stayEntryChange.createMany({
        data: [
          ...cells.map((cell) => ({
            entryId: target.id,
            kind: STAY_CHANGE_KIND.UPDATE,
            field: cell,
            oldValue: historyCell(target[cell as keyof StayEntry]),
            newValue: historyCell(restored[cell as keyof StayEntry]),
            changedById: actor.id,
          })),
          {
            entryId: target.id,
            kind: STAY_CHANGE_KIND.UNMERGE,
            reason,
            oldValue: Prisma.DbNull,
            newValue: {
              role: 'TARGET',
              entryId: source.id,
              code: source.code,
              fields: cells,
              accusedRemoved: snapshot.accusedCopied.length,
            },
            changedById: actor.id,
          },
          {
            entryId: source.id,
            kind: STAY_CHANGE_KIND.UNMERGE,
            reason,
            oldValue: { status: source.status },
            newValue: {
              role: 'SOURCE',
              status: back.status,
              entryId: target.id,
              code: target.code,
            },
            changedById: actor.id,
          },
        ],
      });
      await recordLeftArchive(tx, this.audit, actor, source, back);
      await this.audit.log(
        {
          userId: actor.id,
          action: STAY_AUDIT.ENTRY_UNMERGED,
          subject: registerSubjectOf(source.register),
          subjectId: source.id,
          metadata: {
            code: source.code,
            from: target.code,
            register: source.register,
            recordKind: host.kind,
            recordId: host.id,
            cells: cells.length,
            accusedRemoved: snapshot.accusedCopied.length,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
      return {
        unmerged: back,
        target: await tx.stayEntry.findUniqueOrThrow({
          where: { id: target.id },
        }),
      };
    });
    await this.alerts?.runAfterCommand([result.target.id, result.unmerged.id]);
    return result;
  }

  /**
   * The cells of the target that were changed since the merge, to name them in the refusal: those its own change rows
   * after the merge row say, and those whose value is no longer the one the merge left (a write that kept no row).
   */
  private async cellsChangedAfterMerge(
    tx: Tx,
    source: StayEntry,
    target: StayEntry,
    snapshot: MergeSnapshot,
  ): Promise<string[]> {
    const mergeRow = await tx.stayEntryChange.findFirst({
      where: {
        entryId: target.id,
        kind: STAY_CHANGE_KIND.MERGE,
        newValue: { path: ['entryId'], equals: source.id },
      },
      orderBy: { changedAt: 'desc' },
      select: { changedAt: true },
    });
    const later = mergeRow
      ? await tx.stayEntryChange.findMany({
          where: {
            entryId: target.id,
            kind: STAY_CHANGE_KIND.UPDATE,
            changedAt: { gt: mergeRow.changedAt },
            field: { not: null },
          },
          select: { field: true },
        })
      : [];
    const cells = new Set<string>([
      ...later.flatMap((row) => (row.field ? [row.field] : [])),
      ...cellsChangedSince(
        snapshot,
        target as unknown as Record<string, unknown>,
      ),
    ]);
    return [...cells];
  }

  // ── Shared steps ───────────────────────────────────────────────────────────────────────────────────────────────

  private async probeKind(tx: Tx, entryId: string): Promise<StayRecordKind> {
    const probe = await tx.stayEntry.findUnique({
      where: { id: entryId },
      select: { recordKind: true },
    });
    if (!probe) entryNotFound();
    return probe.recordKind;
  }

  /** The record locked first, then the entry (the door's order), and the entry's stamp compared. */
  private async lockedPair(
    tx: Tx,
    actor: StayActor,
    scope: Scope,
    entryId: string,
    input: AttachStayEntryInput,
  ): Promise<{ entry: StayEntry; host: HostRecord }> {
    const kind = await this.probeKind(tx, entryId);
    const host = await this.lockHost(tx, kind, input.recordId);
    const entry = await reachableEntry(
      this.prisma,
      tx,
      actor,
      scope,
      entryId,
      'change',
      true,
    );
    assertSameStamp(entry, input.expectedUpdatedAt);
    return { entry, host };
  }

  /** The record of `kind` locked for the rest of the transaction (`RECORD_NOT_FOUND` when absent or deleted). */
  private async lockHost(
    tx: Tx,
    kind: StayRecordKind,
    recordId: string,
  ): Promise<HostRecord> {
    if (kind === StayRecordKind.INCIDENT) await lockIncident(tx, recordId);
    else await lockCase(tx, recordId);
    return this.readHost(tx, kind, recordId);
  }

  private async readHost(
    tx: Tx,
    kind: StayRecordKind,
    recordId: string,
  ): Promise<HostRecord> {
    if (kind === StayRecordKind.INCIDENT) {
      const row = await tx.incident.findFirst({
        where: { id: recordId, deletedAt: null },
      });
      if (!row) refuseMissingRecord(kind);
      return {
        kind,
        id: row.id,
        code: row.code,
        status: row.status,
        assignedTeamId: row.assignedTeamId,
        investigatorId: row.investigatorId,
        governed: false,
        shared: {
          severity: row.capDoToiPham,
          occurredOn: calendarDay(row.ngayXayRa),
          receivedOn: calendarDay(row.ngayTiepNhanNguonTin),
        },
        limitation: row.ngayHetThoiHieuVV,
        intakeStage: row.intakeStage,
      };
    }
    const row = await tx.case.findFirst({
      where: { id: recordId, deletedAt: null },
    });
    if (!row) refuseMissingRecord(kind);
    return {
      kind,
      id: row.id,
      code: row.caseCode ?? row.id,
      status: row.status,
      assignedTeamId: row.assignedTeamId,
      investigatorId: row.investigatorId,
      governed: isCaseUnderGovernance(row),
      shared: {
        severity: row.capDoToiPham,
        occurredOn: calendarDay(row.ngayXayRa),
        receivedOn: calendarDay(row.receiveDate),
      },
      limitation: row.ngayHetThoiHieu,
      intakeStage: null,
    };
  }

  /**
   * What the record must be for the entry (BR-16): in the status of the register, within the person's write scope, and
   * a case that hides its code, name or limitation from them (BR-18) is refused as a write over a cell they cannot read.
   */
  private async assertHostTakesEntry(
    tx: Tx,
    actor: StayActor,
    scope: Scope,
    entry: StayEntry,
    host: HostRecord,
  ): Promise<void> {
    await this.assertHostWithinReach(tx, actor, scope, entry, host);
    // Only a person who may change the record and read what the entry writes over is told its status (BR-18).
    assertAttachableStatus(entry, host);
  }

  /**
   * The record is within the person's write scope, and a case that hides its code, name or limitation from them is not
   * one they take an entry to. Judged BEFORE anything else is said about the record (that its handover is not received,
   * its status, whether it has an entry in force): a refusal of those would tell what the person may not know (M-1,
   * BR-18). An incident within reach must have been received.
   */
  private async assertHostWithinReach(
    tx: Tx,
    actor: StayActor,
    scope: Scope,
    entry: Pick<StayEntry, 'register'>,
    host: HostRecord,
  ): Promise<void> {
    if (
      !recordInScope(
        { assignedTeamId: host.assignedTeamId, ownerId: host.investigatorId },
        scope,
        'write',
        host.kind === StayRecordKind.INCIDENT ? 'Incident' : 'Case',
      )
    )
      throw new ForbiddenException('Insufficient permissions');
    if (host.kind === StayRecordKind.CASE) {
      const mask = await stayCaseMask(
        this.prisma,
        actor.id,
        entry.register,
        [host.id],
        tx,
        { unregistered: true },
      );
      if (LINK_HIDDEN_CELLS.some((cell) => mask.hides(host.id, cell)))
        throw new ForbiddenException(
          'Protected native field write: limitationEndsOn',
        );
    }
    assertIncidentReceived(host);
  }

  /**
   * The entry in force of the record, within the person's reach of changing and readable by them (else "not found", as
   * for every command on an entry), of the same register as the entry merged in.
   */
  private async targetOf(
    tx: Tx,
    actor: StayActor,
    scope: Scope,
    source: StayEntry,
    host: HostRecord,
  ): Promise<StayEntry> {
    const holder = await tx.stayEntry.findFirst({
      where: { ...keyOf(host), status: StayEntryStatus.ACTIVE },
      select: { id: true },
    });
    if (!holder) refuseNoActiveEntry(host.kind);
    const target = await reachableEntry(
      this.prisma,
      tx,
      actor,
      scope,
      holder.id,
      'change',
      false,
    );
    assertSameRegister(source, target);
    return target;
  }

  private maskOf(
    tx: Tx,
    actor: StayActor,
    target: StayEntry,
  ): Promise<StayCaseMask> {
    return stayCaseMask(
      this.prisma,
      actor.id,
      target.register,
      [target.caseId],
      tx,
    );
  }

  /** The accused of the entry merged in, those the target has not, and how many the target has. */
  private async accusedOf(tx: Tx, source: StayEntry, target: StayEntry) {
    const [given, held] = await Promise.all([
      tx.stayEntryAccused.findMany({
        where: { entryId: source.id },
        orderBy: { position: 'asc' },
      }),
      tx.stayEntryAccused.findMany({
        where: { entryId: target.id },
        orderBy: { position: 'asc' },
      }),
    ]);
    const { copy } = accusedToCopy(given, held);
    const copying = new Set(copy.map((person) => person.id));
    return {
      toCopy: copy,
      targetCount: held.length,
      shown: given.map((person) => ({
        fullName: person.fullName,
        birthYear: person.birthYear,
        duplicate: !copying.has(person.id),
      })),
    };
  }

  /** The status the record had before it entered the status it is in (BR-04), from its history; `null` when unknown. */
  private async statusBefore(tx: Tx, host: HostRecord): Promise<string | null> {
    if (host.kind === StayRecordKind.INCIDENT) {
      const into = await tx.incidentStatusHistory.findFirst({
        where: { incidentId: host.id, toStatus: host.status as IncidentStatus },
        orderBy: { createdAt: 'desc' },
        select: { fromStatus: true },
      });
      return into?.fromStatus ?? null;
    }
    const into = await tx.caseStatusHistory.findFirst({
      where: { caseId: host.id, toStatus: host.status as CaseStatus },
      orderBy: { changedAt: 'desc' },
      select: { fromStatus: true },
    });
    return into?.fromStatus ?? null;
  }
}

/** What the picker reads of an entry in force of a record: enough to judge whether the person may merge into it. */
const HOLDER_SELECT = {
  id: true,
  code: true,
  register: true,
  assignedTeamId: true,
  custodyOfficerId: true,
} as const;

function factsOf(entry: StayEntry) {
  return {
    register: entry.register,
    recordKind: entry.recordKind,
    status: entry.status,
    linked: entry.incidentId !== null || entry.caseId !== null,
  };
}

/** The key that links an entry to the record. */
function keyOf(host: HostRecord): { incidentId: string } | { caseId: string } {
  return host.kind === StayRecordKind.INCIDENT
    ? { incidentId: host.id }
    : { caseId: host.id };
}
