import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import {
  CaseStatus,
  IncidentStatus,
  KetQuaPhucHoiVuAn,
  KetQuaPhucHoiVuViec,
  LyDoTamDinhChiVuAn,
  LyDoTamDinhChiVuViec,
  Prisma,
  StayEntryStatus,
  StayRecordKind,
  StayRegisterKind,
  StaySource,
  TeamStatus,
  type CapDoToiPham,
  type StayEntry,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  recordInActionScope,
  recordInScope,
} from '../common/utils/scope-filter.util';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import { PrismaService } from '../prisma/prisma.service';
import { STAY_DIRECTORY_TYPE } from './stay-directory-types';
import { nextStayCode } from './stay-entry-code';
import {
  entryNotFound,
  type StayReader,
  registerSubjectOf,
  sameDecisionEntries,
  stayReadWhere,
} from './stay-entry-query.service';
import {
  ACCUSED_CELLS,
  stayCaseMask,
  type StayCaseMask,
} from './stay-case-mask';
import {
  assertAccusedAllowed,
  assertSubjectsOfCase,
  planAccused,
  writeAccused,
  type AccusedDecisionColumn,
  type AccusedPlan,
  type SentAccused,
} from './stay-accused';
import {
  assertCanDelete,
  assertDecisionDateNotFuture,
  assertDiscontinuationNotBeforeSuspension,
  assertKnownDirectoryEntry,
  assertRegisterAcceptsRecord,
  assertRequiredOnSave,
  assertSanity,
  DUPLICATE_CELLS,
  duplicateKey,
  entryFlags,
  assertFieldsFilled,
  caseTakesLegalActions,
  STAY_REQUIRED_FIELDS,
  transitionTarget,
  type StayRequiredField,
  type StaySanityField,
  type StaySanityInput,
} from './stay-entry.rules';
import { assertLockedFieldsKept, lockedFields } from './stay-locked-fields';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';
import {
  assertCaseEntryRestorable,
  isUniqueViolation,
  StayRegisterService,
  writeRecordDecision,
  type StayActor,
} from './stay-register.service';
import { StayRuleError } from './stay-errors';
import { assertSameStamp, refuseChangedEntry } from './stay-entry-stamp';
import {
  clearUnsettledExpiry,
  sameRecordLink,
  StayLimitationService,
  type LimitationCommand,
} from './stay-limitation.service';
import { StayAlertDispatchService } from './stay-alerts/stay-alert.dispatch';
import {
  StayCaseActionService,
  type DraftedCaseAction,
} from './stay-case-action.service';

type Tx = Prisma.TransactionClient;
type Scope = DataScope | null | undefined;

/** A calendar day: a `YYYY-MM-DD` string (the body of a route) or a date (read as a day in Việt Nam). */
export type DayInput = Date | string | null | undefined;

/**
 * The cells of an entry a person types, in the order of the form. Left out (`undefined`) = not given (an edit leaves the
 * cell as it is); `null` or blank = emptied.
 */
export interface StayEntryFields {
  crimeId?: string | null;
  crimeAbbreviation?: string | null;
  content?: string | null;
  receivedOn?: DayInput;
  occurredOn?: DayInput;
  severity?: CapDoToiPham | null;
  assignmentDecisionNumber?: string | null;
  assignmentDecisionDate?: DayInput;
  prosecutionDecisionNumber?: string | null;
  prosecutionDecisionDate?: DayInput;
  decisionNumber?: string | null;
  decisionDate?: DayInput;
  reasonCodes?: string[] | null;
  legalBasisClause?: string | null;
  legalBasisContent?: string | null;
  fileStatusId?: string | null;
  resolutionResultId?: string | null;
  assignedTeamId?: string | null;
  custodyOfficerId?: string | null;
  note?: string | null;
}

export interface CreateStayEntryInput extends StayEntryFields {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  /** Against a save sent twice: the same key gives back the same entry. */
  requestKey?: string | null;
  /** "Vẫn lưu" (AC-17): saved although the register has the same decision. */
  confirmDuplicate?: boolean;
  /** The accused of an entry of a case, in order (AC-19). */
  accused?: readonly SentAccused[];
}

/**
 * What makes an entry not typed by hand: the Excel import creates entries of source `EXCEL`, keeps the officer's name
 * when it matches no account (BR-37) and names the batch it was created by.
 */
export interface CreateOrigin {
  source?: StaySource;
  custodyOfficerName?: string | null;
  importBatchId?: string | null;
  /** The confirmation of the duplicate covers an ended entry only (the Excel choice "Tạo bản ghi mới"). */
  confirmEndedOnly?: boolean;
}

/** What an edit not typed by hand adds: "Cập nhật" of the Excel import. */
export interface UpdateOrigin {
  /** The officer the file names when the name matches no account (BR-37). Blank or left out: the stored name stays. */
  custodyOfficerName?: string | null;
}

export interface UpdateStayEntryInput extends StayEntryFields {
  /** The `updatedAt` of the entry the person acted on (BR-20). */
  expectedUpdatedAt: string | Date;
  /** The whole list of accused as the form holds it (left out: untouched; `[]`: nobody accused; AC-19). */
  accused?: readonly SentAccused[];
}

/** "Phục hồi" from the register (L5, S-06): the restoration decision, as the dialog sends it. */
export interface RestoreStayEntryInput {
  /** The `updatedAt` of the entry the person acted on (E-08). */
  expectedUpdatedAt: string | Date;
  requestKey?: string | null;
  restoreDecisionNumber?: string | null;
  /** A calendar day `YYYY-MM-DD`. */
  restoreDecisionDate?: string | null;
  restoreBasis?: string | null;
  /** The catalogue of the record's column: `KetQuaPhucHoiVuViec` for an incident, `KetQuaPhucHoiVuAn` for a case. */
  restoreResult?: string | null;
  /** Where the incident goes back to when its status before is unknown (AC-38). */
  chosenStatus?: string | null;
}

/** What a restoration did: the entry, the status the incident went back to, and the incident to link to. */
export interface RestoreStayEntryResult {
  entry: StayEntry;
  status: IncidentStatus;
  /** False when the request key had already restored this entry. */
  applied: boolean;
  incident: { id: string; code: string };
}

/** "Ghi nhận hết thời hiệu" (L6): what the person typed. */
export interface RecogniseExpiryInput {
  /** The `updatedAt` of the entry the person acted on (E-08). */
  expectedUpdatedAt: string | Date;
  requestKey?: string | null;
  decisionNumber?: string | null;
  /** A calendar day `YYYY-MM-DD`. */
  decisionDate?: string | null;
  /** An incident: `TDC_HET_THOI_HIEU` or `TDC_HTH_KHONG_KT`. */
  result?: string | null;
  /** Required when the limitation cannot be computed (BR-12). */
  reason?: string | null;
}

/**
 * What the recording did: `RECORDED` (the entry ended, or the case discontinued) or `ACTION_DRAFTED` (a case under legal
 * actions: the draft `REVIEW_EXPIRY` the screen opens, the entry untouched).
 */
export interface RecogniseExpiryResult {
  outcome: 'RECORDED' | 'ACTION_DRAFTED';
  entry: StayEntry;
  /** The status an incident went to. */
  recordStatus: IncidentStatus | null;
  /** A case discontinued, or an unlinked case entry moved: the entry of the discontinuation register that continues it. */
  continuation: StayEntry | null;
  action: DraftedCaseAction | null;
  /** False when the request key had already recorded this expiry. */
  applied: boolean;
}

/**
 * What the restoration of an entry linked to a case did: `RESTORED` (the case went back to investigation and the entry
 * is closed) or `ACTION_DRAFTED` (a case under legal actions: the draft the screen opens, the entry untouched).
 */
export interface RestoreCaseEntryResult {
  outcome: 'RESTORED' | 'ACTION_DRAFTED';
  entry: StayEntry;
  action: DraftedCaseAction | null;
  case: { id: string };
}

export interface CreateStayEntryResult {
  entry: StayEntry;
  /** False when the request key had already created this entry: nothing was written this time. */
  created: boolean;
}

/** What the confirmation of a delete names (AC-70), and what a delete took away. */
export interface StayEntryDeletion {
  id: string;
  code: string;
  accusedCount: number;
  reviewCount: number;
}

/** The confirmation of a delete, with the stamp the delete must then carry. */
export interface StayEntryDeletionImpact extends StayEntryDeletion {
  updatedAt: Date;
}

/** The cells, in the order of the form (a history row, an audit line and an error name them in this order). */
export const ENTRY_FIELDS = [
  'crimeId',
  'crimeAbbreviation',
  'content',
  'receivedOn',
  'occurredOn',
  'severity',
  'assignmentDecisionNumber',
  'assignmentDecisionDate',
  'prosecutionDecisionNumber',
  'prosecutionDecisionDate',
  'decisionNumber',
  'decisionDate',
  'reasonCodes',
  'legalBasisClause',
  'legalBasisContent',
  'fileStatusId',
  'resolutionResultId',
  'assignedTeamId',
  'custodyOfficerId',
  'note',
] as const satisfies readonly (keyof StayEntryFields & keyof StayEntry)[];
export type EntryField = (typeof ENTRY_FIELDS)[number];

/** The cells as the entry stores them. */
export type EntryValues = { [F in EntryField]: StayEntry[F] };

const DAY_FIELDS: ReadonlySet<EntryField> = new Set([
  'receivedOn',
  'occurredOn',
  'assignmentDecisionDate',
  'prosecutionDecisionDate',
  'decisionDate',
]);
/** The limitation cells an edit computes again (BR-08); never typed in the form (Task 32 sets them by hand). */
const LIMITATION_FIELDS = ['limitationEndsOn', 'limitationMode'] as const;

const SANITY_FIELDS: readonly StaySanityField[] = [
  'decisionNumber',
  'decisionDate',
  'receivedOn',
  'occurredOn',
];

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** The dates of the other decisions an entry names (assignment, prosecution): outside the sanity checks of BR-27. */
export const OTHER_DECISION_DATES = [
  'assignmentDecisionDate',
  'prosecutionDecisionDate',
] as const;

/**
 * The other decision dates among `fields` are days, and not after today: a value that is not a day is refused with the
 * code of the cell (`STAY_DATE_INVALID`) instead of reaching the database.
 */
export function assertOtherDecisionDates(
  values: Pick<EntryValues, (typeof OTHER_DECISION_DATES)[number]>,
  fields: readonly (typeof OTHER_DECISION_DATES)[number][],
  now: Date,
): void {
  for (const field of fields)
    assertDecisionDateNotFuture(field, values[field], now);
}

const trimmed = (value: string | null | undefined): string | null => {
  const text = value?.trim();
  return text ? text : null;
};

/**
 * The date-only value (midnight UTC) of a calendar day. A value that is not a day is handed on as an invalid date, for
 * the sanity check of the register to name the cell (`STAY_DATE_INVALID`).
 */
function dayOf(value: DayInput): Date | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    return DATE_ONLY.test(value)
      ? new Date(`${value}T00:00:00.000Z`)
      : new Date(Number.NaN);
  }
  const day = ngayVN(value);
  return day === '' ? value : new Date(`${day}T00:00:00.000Z`);
}

/** A cell as the entry stores it: text trimmed (blank is nothing), a day date-only, reasons without blanks or repeats. */
export function storedValue<F extends EntryField>(
  field: F,
  raw: StayEntryFields[F],
): EntryValues[F] {
  if (field === 'reasonCodes') {
    const codes = ((raw as string[] | null) ?? [])
      .map((code) => code.trim())
      .filter((code) => code !== '');
    return [...new Set(codes)] as EntryValues[F];
  }
  if (DAY_FIELDS.has(field)) return dayOf(raw as DayInput) as EntryValues[F];
  if (field === 'severity') return (raw ?? null) as EntryValues[F];
  return trimmed(raw as string | null) as EntryValues[F];
}

/** The cells the input gives, as stored. */
function givenValues(input: StayEntryFields): Partial<EntryValues> {
  const given: Partial<Record<EntryField, unknown>> = {};
  for (const field of ENTRY_FIELDS) {
    if (input[field] !== undefined)
      given[field] = storedValue(field, input[field]);
  }
  return given as Partial<EntryValues>;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) {
    return (
      a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
    );
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * A form read under the case's mask sends the hidden cells back blank: those are not written. A value for a cell the
 * person may not read is refused, as the case screen refuses it, whatever the value (an answer that told a right guess
 * from a wrong one would reveal the cell).
 */
function withoutHidden(
  given: Partial<EntryValues>,
  mask: StayCaseMask,
  caseId: string | null,
): Partial<EntryValues> {
  const kept = { ...given };
  for (const field of ENTRY_FIELDS) {
    if (!(field in kept) || !mask.hides(caseId, field)) continue;
    const value = kept[field];
    const blank = value === null || (Array.isArray(value) && !value.length);
    if (!blank)
      throw new ForbiddenException(`Protected native field write: ${field}`);
    delete kept[field];
  }
  return kept;
}

/**
 * The values the checks of BR-27 compare: nothing for a cell the person may not read. A refusal from comparing with it
 * would tell the value (it can be found by trying days), so that comparison is not made.
 */
function comparable(
  values: EntryValues,
  mask: StayCaseMask,
  caseId: string | null,
): StaySanityInput {
  const seen = <F extends EntryField>(field: F): EntryValues[F] | null =>
    mask.hides(caseId, field) ? null : values[field];
  return {
    decisionNumber: values.decisionNumber,
    decisionDate: seen('decisionDate'),
    receivedOn: values.receivedOn,
    occurredOn: seen('occurredOn'),
  };
}

/**
 * The two decisions of a chain stay in order when either day is changed (BR-33): the discontinuation is not before the
 * suspension it continues, nor the suspension after what continues it. As `comparable`: a person who may not read the
 * decision day is told nothing by comparing with it.
 */
async function assertChainOrder(
  tx: Tx,
  entry: StayEntry,
  decisionDate: Date | null,
  mask: StayCaseMask,
): Promise<void> {
  if (mask.hides(entry.caseId, 'decisionDate')) return;
  if (entry.previousEntryId !== null) {
    const continued = await tx.stayEntry.findUnique({
      where: { id: entry.previousEntryId },
      select: { decisionDate: true },
    });
    assertDiscontinuationNotBeforeSuspension(
      decisionDate,
      continued?.decisionDate ?? null,
    );
  }
  const continuations = await tx.stayEntry.findMany({
    where: { previousEntryId: entry.id },
    select: { decisionDate: true },
  });
  for (const continuation of continuations)
    assertDiscontinuationNotBeforeSuspension(
      continuation.decisionDate,
      decisionDate,
    );
}

/** A cell for a history row: a day as `YYYY-MM-DD`, nothing as SQL NULL. */
function historyValue(
  value: unknown,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (value === null || value === undefined) return Prisma.DbNull;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value as Prisma.InputJsonValue;
}

const pick = <T extends object, K extends keyof T>(
  values: T,
  keys: readonly K[],
): Pick<T, K> =>
  Object.fromEntries(keys.map((key) => [key, values[key]])) as Pick<T, K>;

export const requiredOf = (
  recordKind: StayRecordKind,
  values: EntryValues,
) => ({
  recordKind,
  ...pick(values, [
    'crimeId',
    'content',
    'decisionNumber',
    'decisionDate',
    'assignedTeamId',
  ]),
});

const isRequiredField = (
  field: EntryField,
): field is EntryField & StayRequiredField =>
  (STAY_REQUIRED_FIELDS as readonly string[]).includes(field);
const isSanityField = (
  field: EntryField,
): field is EntryField & StaySanityField =>
  (SANITY_FIELDS as readonly string[]).includes(field);

/**
 * One entry against the person's reach of CHANGING: its team is the custody unit, its owner the custody officer. What a
 * person may READ is never decided here but by the read policy of the registers (`readableEntryIds`).
 */
function reachesForChange(
  entry: { assignedTeamId: string | null; custodyOfficerId: string | null },
  scope: Scope,
  register: StayRegisterKind,
): boolean {
  return recordInScope(
    { assignedTeamId: entry.assignedTeamId, ownerId: entry.custodyOfficerId },
    scope,
    'write',
    registerSubjectOf(register),
  );
}

/**
 * The ids among `ids` (entries of `register`) the person may read, by THE read policy of the registers (`stayReadWhere`,
 * BR-18): the reach of the register, and the record linked to the entry readable (restricted cases included).
 */
async function readableEntryIds(
  prisma: PrismaService,
  client: Tx,
  reader: StayReader,
  register: StayRegisterKind,
  ids: readonly string[],
): Promise<Set<string>> {
  const policy = await stayReadWhere(prisma, reader, register, client);
  const rows = await client.stayEntry.findMany({
    where: { AND: [{ id: { in: [...ids] } }, policy] },
    select: { id: true },
  });
  return new Set(rows.map((row) => row.id));
}

/**
 * The reasons of a suspension, per kind of record (the TĐC catalogues of the incidents and of the cases); `null` for
 * the discontinuation register, which has no catalogue of its own yet: its reasons are not checked.
 */
export function reasonCatalogue(
  register: StayRegisterKind,
  recordKind: StayRecordKind,
): readonly string[] | null {
  if (register !== StayRegisterKind.SUSPENSION) return null;
  return recordKind === StayRecordKind.INCIDENT
    ? Object.values(LyDoTamDinhChiVuViec)
    : Object.values(LyDoTamDinhChiVuAn);
}

/**
 * The entry a request key already created: given back when it is this command's own (typed by hand by the same
 * person, in the same register, for the same kind of record) AND the person still reaches it for reading and changing
 * (a creator who lost the permission meanwhile is not handed the entry by a retry); `ENTRY_REQUEST_KEY_REUSED`
 * otherwise.
 */
async function replayOf(
  prisma: PrismaService,
  client: Tx,
  sent: StayEntry,
  input: CreateStayEntryInput,
  actor: StayActor,
  scope: Scope,
): Promise<CreateStayEntryResult> {
  const readable = await readableEntryIds(
    prisma,
    client,
    { id: actor.id },
    sent.register,
    [sent.id],
  );
  if (
    !readable.has(sent.id) ||
    !reachesForChange(sent, scope, sent.register) ||
    sent.source !== StaySource.MANUAL ||
    sent.createdById !== actor.id ||
    sent.register !== input.register ||
    sent.recordKind !== input.recordKind
  ) {
    throw new StayRuleError(STAY_ERROR.ENTRY_REQUEST_KEY_REUSED);
  }
  return { entry: sent, created: false };
}

/**
 * The entry, admitted by the read policy of the registers (its reach, and its linked record readable, restricted cases
 * included: BR-18) AND within the person's reach for the command, else `ENTRY_NOT_FOUND` (an entry one may read but not
 * act on is not there for a command: AC-74). Changing is measured by the `edit` reach; deleting, and adjusting the
 * limitation, by the reach of their own permission (scoped actions: "Sổ: cán bộ" edits the team's entries and deletes
 * only its own). `lock` holds the row for the rest of the transaction first.
 */
export async function reachableEntry(
  prisma: PrismaService,
  client: Tx,
  actor: StayActor,
  scope: Scope,
  id: string,
  command: 'change' | 'delete' | 'adjustLimitation' | 'restore',
  lock: boolean,
): Promise<StayEntry> {
  if (lock)
    await client.$queryRaw`SELECT id FROM "stay_entries" WHERE id = ${id} FOR UPDATE`;
  const entry = await client.stayEntry.findUnique({ where: { id } });
  if (!entry) entryNotFound();
  const actsOn =
    command === 'change'
      ? reachesForChange(entry, scope, entry.register)
      : recordInActionScope(
          {
            assignedTeamId: entry.assignedTeamId,
            ownerId: entry.custodyOfficerId,
          },
          scope,
          registerSubjectOf(entry.register),
          command,
        );
  const readable =
    actsOn &&
    (
      await readableEntryIds(prisma, client, { id: actor.id }, entry.register, [
        entry.id,
      ])
    ).has(entry.id);
  if (!readable) entryNotFound();
  return entry;
}

/** The one place that refuses a restoration the entry's record cannot take: the incident route and the case route each take their own kind. */
function refuseRestoreOfRecord(
  entry: { recordKind: StayRecordKind },
  linked: boolean,
): never {
  throw new StayRuleError(STAY_ERROR.RESTORE_RECORD_UNSUPPORTED, {
    recordKind: entry.recordKind,
    linked,
  });
}

/** 403 unless the person may change the case (as the case edit asks: the write scope of the case). */
function assertCaseReach(
  record: { assignedTeamId: string | null; investigatorId: string | null },
  scope: Scope,
): void {
  if (
    !recordInScope(
      { assignedTeamId: record.assignedTeamId, ownerId: record.investigatorId },
      scope,
      'write',
      'Case',
    )
  )
    throw new ForbiddenException('Insufficient permissions');
}

/** A value of a Prisma enum, or a 400: the route accepts both restoration catalogues, the record takes one. */
function catalogValue<T extends string>(
  value: string | null | undefined,
  catalogue: Record<string, T>,
): T | null | undefined {
  if (value === null || value === undefined) return value;
  if (!Object.values(catalogue).includes(value as T))
    throw new BadRequestException('Restoration result of another record');
  return value as T;
}

/** The request key a restoration of the entry was made with (kept in its `recordSnapshot` by the door). */
function snapshotKeyOf(entry: StayEntry): string | null {
  const snapshot = entry.recordSnapshot;
  if (
    snapshot === null ||
    typeof snapshot !== 'object' ||
    Array.isArray(snapshot)
  )
    return null;
  return typeof snapshot.requestKey === 'string' ? snapshot.requestKey : null;
}

/** BR-20: re-exported, the review service compares the stamp with it too. */
export { assertSameStamp };

/**
 * Whether the person may CHOOSE `teamId` as the custody unit of an entry of `register`: reached as a unit, by team,
 * never through being the officer oneself (the rule below). What a list of units to choose from offers.
 */
export function unitChoosable(
  teamId: string | null,
  scope: Scope,
  register: StayRegisterKind,
): boolean {
  return reachesForChange(
    { assignedTeamId: teamId, custodyOfficerId: null },
    scope,
    register,
  );
}

/**
 * The custody unit and officer of an entry must leave it within the person's reach of changing (matrix of section 2:
 * "đơn vị mới phải trong phạm vi ghi của người sửa"; AC-106). Two questions:
 * - a unit being CHOSEN (`unitChosen`: every create, an edit that changes it) must be a unit the person reaches as a
 *   UNIT, by team, whoever keeps the entry: being the custody officer oneself ("own" reach) gives no unit, otherwise
 *   naming oneself the officer would carry an entry into any team. A person who reaches only their own entries
 *   therefore cannot choose a unit: they keep the unit their entry has (docs/decisions.md);
 * - the entry as it will be (unit and officer) must stay within the reach of changing.
 * `field` names the cell that moved it when the unit is not the cause.
 */
export function assertCustodyInReach(
  values: Pick<EntryValues, 'assignedTeamId' | 'custodyOfficerId'>,
  scope: Scope,
  register: StayRegisterKind,
  unitChosen: boolean,
  field: 'assignedTeamId' | 'custodyOfficerId',
): void {
  const unitReached =
    !unitChosen || unitChoosable(values.assignedTeamId, scope, register);
  if (!unitReached || !reachesForChange(values, scope, register))
    throw new StayRuleError(STAY_ERROR.CUSTODY_OUT_OF_REACH, {
      field: unitReached ? field : 'assignedTeamId',
    });
}

/**
 * The commands of an entry of the register itself (L3, L11): typed by hand, edited, deleted. The entries that follow
 * the status of a record are opened and closed by `StayRegisterService`, never here.
 *
 * Every command runs in ONE transaction: the row locked, the stamp compared (BR-20), the reach (the scope of the
 * register's resource: the `edit` reach to create and edit, the `delete` reach to delete; holding the permission at all
 * is the route's), the
 * rules, then the write, its history rows and one audit line of metadata (BR-24).
 */
@Injectable()
export class StayEntryCommandService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly stayLimitation?: StayLimitationService,
    @Optional() private readonly stayDoor?: StayRegisterService,
    @Optional() private readonly alerts?: StayAlertDispatchService,
    // `forwardRef`: the case services this one calls load in a cycle with this file, and the class can still be undefined
    // when the decorator metadata is written; without it the dependency is silently left out and a restoration of a
    // case answers 500.
    @Optional()
    @Inject(forwardRef(() => StayCaseActionService))
    private readonly caseActions?: StayCaseActionService,
  ) {}

  /**
   * `work` in the caller's transaction when it gives one (the Excel import writes all its rows in one), else in a
   * transaction of its own.
   */
  private inTransaction<T>(
    within: Tx | undefined,
    work: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    return within ? work(within) : this.prisma.$transaction(work);
  }

  /** The limitation of the registers (the module provides it; a service built by hand makes its own, stateless). */
  private get limitation(): StayLimitationService {
    return this.stayLimitation ?? new StayLimitationService(this.audit);
  }

  /**
   * "+ Tạo mới" (L3): an ACTIVE entry of source MANUAL, "Lần thứ" 1, with a code of the decision year (BR-25). The six
   * cells marked * are required (BR-27), the data must make sense, the directory values exist, the custody unit is within
   * the person's reach; a decision already in the register is answered with the entry that has it unless confirmed.
   *
   * @param now the clock: "today" of the date checks.
   */
  async create(
    actor: StayActor,
    scope: Scope,
    input: CreateStayEntryInput,
    now: Date = new Date(),
    within?: Tx,
    origin: CreateOrigin = {},
  ): Promise<CreateStayEntryResult> {
    const made = await this.createIn(actor, scope, input, now, within, origin);
    // The bell of the new entry (L9.1). In a caller's transaction (the Excel import) nothing is committed yet: the
    // caller asks once, for all its rows.
    if (!within) await this.alerts?.runAfterCommand([made.entry.id]);
    return made;
  }

  private async createIn(
    actor: StayActor,
    scope: Scope,
    input: CreateStayEntryInput,
    now: Date,
    within: Tx | undefined,
    origin: CreateOrigin,
  ): Promise<CreateStayEntryResult> {
    const source = origin.source ?? StaySource.MANUAL;
    return this.inTransaction(within, async (tx) => {
      assertRegisterAcceptsRecord(input.register, input.recordKind);
      // The accused judged before anything is written: a list that is refused makes no entry.
      const accused =
        input.accused && input.accused.length > 0
          ? (assertAccusedAllowed({ recordKind: input.recordKind }),
            planAccused({ updatedAt: now }, [], input.accused, new Set(), now))
          : null;
      const requestKey = trimmed(input.requestKey);
      if (requestKey !== null) {
        const sent = await tx.stayEntry.findUnique({ where: { requestKey } });
        if (sent) return replayOf(this.prisma, tx, sent, input, actor, scope);
      }

      const all = Object.fromEntries(
        ENTRY_FIELDS.map((field) => [field, storedValue(field, input[field])]),
      ) as EntryValues;
      assertRequiredOnSave({
        source,
        operation: 'CREATE',
        values: requiredOf(input.recordKind, all),
      });
      assertSanity(all, { today: now });
      assertOtherDecisionDates(all, OTHER_DECISION_DATES, now);
      await assertReferences(tx, input.register, input.recordKind, all);
      assertCustodyInReach(all, scope, input.register, true, 'assignedTeamId');
      const untold = await judgeDuplicates(
        this.prisma,
        tx,
        { id: actor.id },
        input.register,
        input.recordKind,
        all,
        input.confirmDuplicate === true,
        origin.confirmEndedOnly === true,
      );
      // "Thiếu thông tin" is set only where saving incomplete is allowed: never for an entry typed by hand.
      const flagsOf = entryFlags(source, requiredOf(input.recordKind, all));
      // BR-08: computed from the entry's own cells (an entry typed by hand is not linked to a record).
      const limitation = await this.limitation.limitationFor(tx, all, null);

      // Under a savepoint: a save sent twice at the same moment meets the unique request key here, and is answered
      // with the entry of the first, the number of the code given back.
      await tx.$executeRawUnsafe('SAVEPOINT stay_manual_entry');
      let entry: StayEntry;
      try {
        const code = await nextStayCode(
          tx,
          input.register,
          all.decisionDate,
          now,
        );
        entry = await tx.stayEntry.create({
          data: {
            ...all,
            ...limitation,
            code,
            register: input.register,
            recordKind: input.recordKind,
            source,
            ...flagsOf,
            officerUnassigned: all.custodyOfficerId === null,
            custodyOfficerName: origin.custodyOfficerName ?? null,
            importBatchId: origin.importBatchId ?? null,
            requestKey,
            createdById: actor.id,
          },
        });
        await tx.$executeRawUnsafe('RELEASE SAVEPOINT stay_manual_entry');
      } catch (error) {
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT stay_manual_entry');
        if (isUniqueViolation(error) && requestKey !== null) {
          const sent = await tx.stayEntry.findUnique({ where: { requestKey } });
          if (sent) return replayOf(this.prisma, tx, sent, input, actor, scope);
        }
        throw error;
      }

      await tx.stayEntryChange.create({
        data: {
          entryId: entry.id,
          kind: STAY_CHANGE_KIND.CREATE,
          newValue: {
            source: entry.source,
            register: entry.register,
            recordKind: entry.recordKind,
            ...untold,
          },
          changedById: actor.id,
        },
      });
      if (accused !== null) {
        await assertSubjectsOfCase(tx, entry, accused);
        await this.writeAccusedList(tx, actor, entry, accused);
      }
      await this.audit.log(
        {
          userId: actor.id,
          action: STAY_AUDIT.ENTRY_CREATED,
          subject: registerSubjectOf(entry.register),
          subjectId: entry.id,
          metadata: {
            code: entry.code,
            register: entry.register,
            recordKind: entry.recordKind,
            source: entry.source,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
      return { entry, created: true };
    });
  }

  /**
   * "Sửa" (L11): the cells sent that differ from the stored ones are written, one history row each (old and new value)
   * and one audit line naming the cells. A cell changed to blank is refused when required; an entry saved incomplete is
   * held only to the cells changed (BR-27). The code never changes, whatever the decision date becomes (BR-39). Nothing
   * changed: nothing is written.
   */
  async update(
    actor: StayActor,
    scope: Scope,
    id: string,
    input: UpdateStayEntryInput,
    now: Date = new Date(),
    within?: Tx,
    origin: UpdateOrigin = {},
  ): Promise<StayEntry> {
    const saved = await this.updateIn(
      actor,
      scope,
      id,
      input,
      now,
      within,
      origin,
    );
    // As for a new entry: its date may have moved, and a new officer or unit is told what is still due (L9.1).
    if (!within) await this.alerts?.runAfterCommand([saved.id]);
    return saved;
  }

  private async updateIn(
    actor: StayActor,
    scope: Scope,
    id: string,
    input: UpdateStayEntryInput,
    now: Date,
    within: Tx | undefined,
    origin: UpdateOrigin,
  ): Promise<StayEntry> {
    return this.inTransaction(within, async (tx) => {
      // The record first, then the entry: the order of the door, which an edit of a linked entry also writes (BR-34).
      const lockedLink = await this.limitation.lockRecordOf(tx, id);
      const entry = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        id,
        'change',
        true,
      );
      // Linked to another record between the two reads: the record locked is not the one the edit would write.
      if (!sameRecordLink(lockedLink, entry)) refuseChangedEntry(entry);
      assertSameStamp(entry, input.expectedUpdatedAt);

      const mask = await stayCaseMask(
        this.prisma,
        actor.id,
        entry.register,
        [entry.caseId],
        tx,
      );
      const given = withoutHidden(givenValues(input), mask, entry.caseId);
      const changed = ENTRY_FIELDS.filter(
        (field) => field in given && !sameValue(given[field], entry[field]),
      );
      // The name is part of the officer cell: its field policy, its lock and its history. It goes beside an account the
      // entry has, which stays: an import removes nothing (AC-61).
      const officerName = trimmed(origin.custodyOfficerName);
      if (
        officerName !== null &&
        mask.hides(entry.caseId, 'custodyOfficerName')
      )
        throw new ForbiddenException(
          'Protected native field write: custodyOfficerName',
        );
      const renamed =
        officerName !== null && officerName !== entry.custodyOfficerName;
      // The list of accused (AC-19): planned against what is stored, before anything is written.
      const accusedPlan =
        input.accused === undefined
          ? null
          : await this.planAccusedSave(tx, entry, input.accused, mask, now);
      if (changed.length === 0 && !renamed && accusedPlan === null)
        return entry;
      // What a restored entry, or a case under legal governance, keeps from this edit (BR-05, BR-20): the same
      // list the detail hands the form. Read under the lock of the case taken above: an adoption committed before it is seen.
      const linked =
        entry.caseId === null
          ? null
          : await tx.case.findUniqueOrThrow({
              where: { id: entry.caseId },
              select: {
                governanceRuleVersionId: true,
                fieldDefinitionVersionId: true,
                governanceRevision: true,
              },
            });
      assertLockedFieldsKept(
        lockedFields(
          entry,
          linked === null ? null : { kind: StayRecordKind.CASE },
          linked,
          ENTRY_FIELDS,
        ),
        [
          ...changed,
          ...(renamed ? ['custodyOfficerId'] : []),
          ...(accusedPlan === null ? [] : ['accused']),
        ],
      );
      await assertUnitKeptWorking(tx, entry, changed);
      if (changed.length === 0 && !renamed && accusedPlan !== null)
        return this.saveAccusedOnly(tx, actor, entry, accusedPlan, now);
      const after: EntryValues = {
        ...pick(entry, ENTRY_FIELDS),
        ...pick(given as EntryValues, changed),
      };

      assertRequiredOnSave({
        source: entry.source,
        operation: 'EDIT',
        values: requiredOf(entry.recordKind, after),
        missingInfo: entry.missingInfo,
        changed: changed.filter(isRequiredField),
        unseen: (field) => mask.hides(entry.caseId, field),
      });
      assertSanity(comparable(after, mask, entry.caseId), {
        today: now,
        changed: changed.filter(isSanityField),
      });
      assertOtherDecisionDates(
        after,
        OTHER_DECISION_DATES.filter((field) => changed.includes(field)),
        now,
      );
      if (changed.includes('decisionDate'))
        await assertChainOrder(tx, entry, after.decisionDate, mask);
      await assertReferences(
        tx,
        entry.register,
        entry.recordKind,
        pick(after, changed),
      );
      const moved = (['assignedTeamId', 'custodyOfficerId'] as const).filter(
        (field) => changed.includes(field),
      );
      if (moved.length > 0)
        assertCustodyInReach(
          after,
          scope,
          entry.register,
          changed.includes('assignedTeamId'),
          moved[0],
        );

      // An ended entry keeps the values it ended with (BR-34, AC-40): its limitation is not computed again. Its flags
      // are left alone only when nothing but the note changes; filling a missing cell of an ended entry that may still
      // be edited must still clear its flag, or the "missing information" filters would go on listing it.
      const active = entry.status === StayEntryStatus.ACTIVE;
      const onlyNote = !active && changed.every((field) => field === 'note');
      const flags = entryFlags(
        entry.source,
        requiredOf(entry.recordKind, after),
      );
      // BR-08: computed again from the cells as they will be, unless the date was set by hand (BR-09).
      const limitation = active
        ? await this.limitation.limitationFor(tx, after, entry)
        : pick(entry, LIMITATION_FIELDS);
      const limitationChanged = LIMITATION_FIELDS.filter(
        (field) => !sameValue(limitation[field], entry[field]),
      );
      let updated = await tx.stayEntry.update({
        where: { id: entry.id },
        data: {
          ...pick(after, changed),
          ...pick(limitation, limitationChanged),
          ...(renamed && { custodyOfficerName: officerName }),
          ...(!onlyNote && {
            // An entry opened from an incident without a basis is incomplete too (the door's rule, AC-23).
            missingInfo:
              flags.missingInfo ||
              (entry.source === StaySource.FROM_INCIDENT &&
                after.legalBasisClause === null &&
                after.legalBasisContent === null),
            missingDecision: flags.missingDecision,
            officerUnassigned: after.custodyOfficerId === null,
          }),
        },
      });
      await tx.stayEntryChange.createMany({
        data: [
          ...changed.map((field) => ({
            field,
            oldValue: historyValue(entry[field]),
            newValue: historyValue(after[field]),
          })),
          ...limitationChanged.map((field) => ({
            field,
            oldValue: historyValue(entry[field]),
            newValue: historyValue(limitation[field]),
          })),
          ...(renamed
            ? [
                {
                  field: 'custodyOfficerName',
                  oldValue: historyValue(entry.custodyOfficerName),
                  newValue: historyValue(officerName),
                },
              ]
            : []),
        ].map((cell) => ({
          ...cell,
          entryId: entry.id,
          kind: STAY_CHANGE_KIND.UPDATE,
          changedById: actor.id,
        })),
      });
      if (accusedPlan !== null)
        await this.writeAccusedList(tx, actor, entry, accusedPlan);
      await this.audit.log(
        {
          userId: actor.id,
          action: STAY_AUDIT.ENTRY_UPDATED,
          subject: registerSubjectOf(entry.register),
          subjectId: entry.id,
          metadata: {
            code: entry.code,
            fields: [
              ...changed,
              ...limitationChanged,
              ...(renamed ? ['custodyOfficerName'] : []),
              ...(accusedPlan === null ? [] : ['accused']),
            ],
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
      // BR-12: a limitation moved to a day still running takes the confirmation of its expiry off.
      updated =
        (await clearUnsettledExpiry(
          tx,
          this.audit,
          entry,
          limitation,
          actor,
          now,
        )) ?? updated;
      // BR-21: the decision columns of the record follow its current entry, in force or not.
      const written = await writeRecordDecision(tx, updated, changed);
      if (written) await this.auditRecordWrite(tx, actor, entry.id, written);
      // An ACTIVE linked entry shares its classification, days and limitation with its record (BR-34).
      await this.limitation.pushToRecord(
        tx,
        updated,
        [...changed, ...limitationChanged],
        actor,
        entry.limitationEndsOn,
      );
      return updated;
    });
  }

  /**
   * The plan of a save of the list of accused, or `null` when the list is as stored: an entry of a case only, the
   * subjects named belong to its case, the decision cells the case's field policy hides are kept as they are.
   */
  private async planAccusedSave(
    tx: Tx,
    entry: StayEntry,
    sent: readonly SentAccused[],
    mask: StayCaseMask,
    now: Date,
  ): Promise<AccusedPlan | null> {
    assertAccusedAllowed(entry);
    const stored = await tx.stayEntryAccused.findMany({
      where: { entryId: entry.id },
      orderBy: { position: 'asc' },
    });
    const hidden = new Set(
      (Object.entries(ACCUSED_CELLS) as [AccusedDecisionColumn, string][])
        .filter(([, cell]) => mask.hides(entry.caseId, cell))
        .map(([column]) => column),
    );
    const plan = planAccused(entry, stored, sent, hidden, now);
    if (!plan.changed) return null;
    await assertSubjectsOfCase(tx, entry, plan);
    return plan;
  }

  /** Writes the list and its history row: counts only, never a name (AC-19, BR-24). */
  private async writeAccusedList(
    tx: Tx,
    actor: StayActor,
    entry: StayEntry,
    plan: AccusedPlan,
  ): Promise<void> {
    const before = await tx.stayEntryAccused.count({
      where: { entryId: entry.id },
    });
    await writeAccused(tx, entry.id, plan);
    await tx.stayEntryChange.create({
      data: {
        entryId: entry.id,
        kind: STAY_CHANGE_KIND.ACCUSED_UPDATED,
        oldValue: { count: before },
        newValue: {
          count: before + plan.counts.added - plan.counts.removed,
          ...plan.counts,
        },
        changedById: actor.id,
      },
    });
  }

  /** An edit that changes the list of accused and no cell of the entry: the stamp moves, the entry is otherwise as it was. */
  private async saveAccusedOnly(
    tx: Tx,
    actor: StayActor,
    entry: StayEntry,
    plan: AccusedPlan,
    now: Date,
  ): Promise<StayEntry> {
    await this.writeAccusedList(tx, actor, entry, plan);
    const updated = await tx.stayEntry.update({
      where: { id: entry.id },
      data: { updatedAt: now },
    });
    await this.audit.log(
      {
        userId: actor.id,
        action: STAY_AUDIT.ENTRY_UPDATED,
        subject: registerSubjectOf(entry.register),
        subjectId: entry.id,
        metadata: { code: entry.code, fields: ['accused'] },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
    return updated;
  }

  /** One line of metadata on the record an edit at the register wrote (BR-24), as the shared cells are audited. */
  private auditRecordWrite(
    tx: Tx,
    actor: StayActor,
    entryId: string,
    written: NonNullable<Awaited<ReturnType<typeof writeRecordDecision>>>,
  ): Promise<unknown> {
    const incident = written.record.kind === StayRecordKind.INCIDENT;
    return this.audit.log(
      {
        userId: actor.id,
        action: incident ? 'INCIDENT_UPDATED' : 'CASE_UPDATED',
        subject: incident ? 'Incident' : 'Case',
        subjectId: written.record.id,
        metadata: { fields: written.columns, origin: 'REGISTER', entryId },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
  }

  /**
   * "Phục hồi" from the register (L5, S-06, BR-05) in one transaction: the entry within the reach of `restore` and
   * readable; an entry linked to an incident only (a case's entry is restored through its case, an entry without a
   * record needs one first, BR-17); the incident one the person may change ("restore + sửa được hồ sơ gốc"). The door
   * (`StayRegisterService.restoreIncident`) then compares the entry's stamp, checks the decision and writes everything.
   */
  async restore(
    actor: StayActor,
    scope: Scope,
    id: string,
    input: RestoreStayEntryInput,
    now: Date = new Date(),
  ): Promise<RestoreStayEntryResult> {
    const door = this.stayDoor;
    if (!door)
      throw new Error(
        'StayEntryCommandService.restore needs the register door (StayRegisterService)',
      );
    return this.prisma.$transaction(async (tx) => {
      const entry = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        id,
        'restore',
        false,
      );
      // A confirmation sent again with the key that restored this entry is answered by the door with that restoration
      // (`applied: false`), whatever the stamp has become since.
      const requestKey = trimmed(input.requestKey);
      const replay =
        requestKey !== null &&
        entry.status === StayEntryStatus.RESTORED &&
        snapshotKeyOf(entry) === requestKey;
      // Otherwise read before the door locks anything (it reads its versioned rule first, on another connection): a
      // person acting on an entry restored meanwhile is told the ENTRY changed. Two confirmations at the very same
      // moment meet again under the door's lock, which compares the same stamp with the same answer.
      if (!replay) assertSameStamp(entry, input.expectedUpdatedAt);
      if (entry.incidentId === null)
        refuseRestoreOfRecord(entry, entry.caseId !== null);
      // "Số QĐ phục hồi" over 50 characters, as the register refuses any decision number (AC-79), next to its cell.
      assertSanity(
        { decisionNumber: input.restoreDecisionNumber },
        {
          today: now,
          changed: ['decisionNumber'],
          decisionNumberField: 'restoreDecisionNumber',
        },
      );
      const restored = await door.restoreIncident(
        tx,
        {
          incidentId: entry.incidentId,
          entryId: entry.id,
          expectedEntryUpdatedAt: input.expectedUpdatedAt,
          requestKey,
          restoreDecisionNumber: input.restoreDecisionNumber,
          restoreDecisionDate: dayOf(input.restoreDecisionDate),
          restoreBasis: input.restoreBasis,
          restoreResult: catalogValue(input.restoreResult, KetQuaPhucHoiVuViec),
          chosenStatus: input.chosenStatus,
          // Judged on the rows as they are once the door holds the incident: an assignment committed since the read
          // above counts. The entry is locked here too (record, then entry: the door's order).
          assertReach: async (locked) => {
            await reachableEntry(
              this.prisma,
              tx,
              actor,
              scope,
              id,
              'restore',
              true,
            );
            if (
              !recordInScope(
                {
                  assignedTeamId: locked.assignedTeamId,
                  ownerId: locked.investigatorId,
                },
                scope,
                'write',
                'Incident',
              )
            )
              throw new ForbiddenException('Insufficient permissions');
          },
        },
        actor,
        now,
      );
      const { code } = await tx.incident.findUniqueOrThrow({
        where: { id: entry.incidentId },
        select: { code: true },
      });
      return { ...restored, incident: { id: entry.incidentId, code } };
    });
  }

  /**
   * "Phục hồi" of an entry linked to a CASE (L5, S-06, BR-05, AC-28, AC-35): the entry within the reach of `restore` and
   * readable, the case one the person may change, the number, the date and the basis given. A case under legal actions
   * is not restored here: the draft `RESTORE_SUSPENDED` / `RESTORE_DISCONTINUED` is made with them (the entry stays
   * ACTIVE; an action absent from the published rule: `ACTION_NOT_IN_PUBLISHED_RULE`). A case not under them goes back to
   * investigation at once, by the case's own edit, which closes the entry in its transaction.
   */
  async restoreCase(
    actor: StayActor,
    scope: Scope,
    id: string,
    input: RestoreStayEntryInput,
    now: Date = new Date(),
  ): Promise<RestoreCaseEntryResult> {
    const requestKey = trimmed(input.requestKey);
    const number = trimmed(input.restoreDecisionNumber);
    const date = dayOf(input.restoreDecisionDate);
    const basis = trimmed(input.restoreBasis);
    const result = catalogValue(input.restoreResult, KetQuaPhucHoiVuAn);
    const read = await this.prisma.$transaction(async (tx) => {
      const entry = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        id,
        'restore',
        false,
      );
      if (entry.caseId === null) refuseRestoreOfRecord(entry, false);
      assertSameStamp(entry, input.expectedUpdatedAt);
      transitionTarget(
        {
          register: entry.register,
          recordKind: entry.recordKind,
          status: entry.status,
          linked: true,
        },
        'RESTORE',
      );
      const record = await tx.case.findUniqueOrThrow({
        where: { id: entry.caseId },
      });
      assertCaseReach(record, scope);
      assertFieldsFilled(
        {
          restoreDecisionNumber: number,
          restoreDecisionDate: date,
          restoreBasis: basis,
        },
        ['restoreDecisionNumber', 'restoreDecisionDate', 'restoreBasis'],
      );
      assertSanity(
        { decisionNumber: number, decisionDate: date },
        {
          today: now,
          changed: ['decisionNumber', 'decisionDate'],
          decisionNumberField: 'restoreDecisionNumber',
        },
      );
      // Judged before a legal action is drafted, by the very function the door runs at its execution: an entry whose
      // limitation has run out is not restored in either register (AC-91, SPEC L5).
      await assertCaseEntryRestorable(
        tx,
        actor,
        entry,
        { number, date, basis },
        now,
      );
      return { entry, record };
    });
    const { entry, record } = read;
    const actions = this.caseActions;
    if (!actions)
      throw new Error(
        'StayEntryCommandService.restoreCase needs StayCaseActionService',
      );
    if (await caseTakesLegalActions(this.prisma, record)) {
      const code =
        entry.register === StayRegisterKind.SUSPENSION
          ? 'RESTORE_SUSPENDED'
          : 'RESTORE_DISCONTINUED';
      const action = await actions.draft(
        record.id,
        code,
        {
          decision: {
            type: code,
            number,
            date: date?.toISOString().slice(0, 10) ?? null,
            legalBasis: basis,
          },
        },
        { id: actor.id, dataScope: scope },
        requestKey,
      );
      return {
        outcome: 'ACTION_DRAFTED',
        entry,
        action,
        case: { id: record.id },
      };
    }
    // Not under legal actions: the case's edit moves the registers; its stamp is the one read just now.
    await actions.editCase(
      record.id,
      {
        status: CaseStatus.DANG_DIEU_TRA,
        soQuyetDinhPhucHoi: number as string,
        ngayPhucHoi: date?.toISOString(),
        canCuPhucHoiVuAn: basis as string,
        ...(result ? { ketQuaPhucHoiVuAn: result } : {}),
        expectedUpdatedAt: record.updatedAt.toISOString(),
      },
      actor,
      scope,
    );
    return {
      outcome: 'RESTORED',
      entry: await this.prisma.stayEntry.findUniqueOrThrow({ where: { id } }),
      action: null,
      case: { id: record.id },
    };
  }

  /**
   * "Ghi nhận hết thời hiệu" (L6, S-11, BR-12, AC-41-43, AC-90) from the register. The entry within the reach of `restore`
   * and readable; the recording needs the number and the date of the decision. By what the entry is linked to:
   * an incident - the door ends the entry EXPIRED and moves the incident to the status chosen; a case under legal
   * actions - only the draft `REVIEW_EXPIRY` is made (the entry stays ACTIVE until it is executed, then the person files
   * `DISCONTINUE_EXPIRED`); a case not under them - the expiry is recorded and the case discontinued, in one
   * transaction; no record - the entry alone changes (an incident entry EXPIRED, a case entry moved to the discontinuation
   * register). Only once the limitation has run out, or cannot be computed and a reason is given (the door's rule).
   */
  async recogniseExpiry(
    actor: StayActor,
    scope: Scope,
    id: string,
    input: RecogniseExpiryInput,
    now: Date = new Date(),
  ): Promise<RecogniseExpiryResult> {
    const door = this.stayDoor;
    if (!door)
      throw new Error(
        'StayEntryCommandService.recogniseExpiry needs the register door (StayRegisterService)',
      );
    const requestKey = trimmed(input.requestKey);
    const decisionNumber = trimmed(input.decisionNumber);
    const decisionDate = dayOf(input.decisionDate);
    const reason = trimmed(input.reason);

    // A case under legal actions is not changed here: the person is handed the action, drafted with what was typed.
    const governed = await this.prisma.$transaction(async (tx) => {
      const entry = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        id,
        'restore',
        false,
      );
      if (entry.caseId === null) return null;
      const record = await tx.case.findUniqueOrThrow({
        where: { id: entry.caseId },
      });
      if (!(await caseTakesLegalActions(tx, record))) return null;
      assertSameStamp(entry, input.expectedUpdatedAt);
      transitionTarget(
        {
          register: entry.register,
          recordKind: entry.recordKind,
          status: entry.status,
          linked: true,
        },
        'CONFIRM_EXPIRY',
      );
      assertCaseReach(record, scope);
      assertFieldsFilled(
        {
          expiryDecisionNumber: decisionNumber,
          expiryDecisionDate: decisionDate,
        },
        ['expiryDecisionNumber', 'expiryDecisionDate'],
      );
      await door.checkExpiryRecordable(tx, entry, actor, reason, now);
      return { entry, caseId: record.id };
    });
    if (governed) {
      const drafts = this.caseActions;
      if (!drafts)
        throw new Error(
          'StayEntryCommandService.recogniseExpiry needs StayCaseActionService for a case under legal actions',
        );
      const action = await drafts.draft(
        governed.caseId,
        'REVIEW_EXPIRY',
        {
          decision: {
            type: 'REVIEW_EXPIRY',
            number: decisionNumber,
            date: decisionDate?.toISOString().slice(0, 10) ?? null,
            legalBasis: reason,
          },
          expirationEvaluation: 'EXPIRED_VERIFIED',
        },
        { id: actor.id, dataScope: scope },
        requestKey,
      );
      return {
        outcome: 'ACTION_DRAFTED',
        entry: governed.entry,
        recordStatus: null,
        continuation: null,
        action,
        applied: true,
      };
    }

    return this.prisma.$transaction(async (tx) => {
      const entry = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        id,
        'restore',
        false,
      );
      const recorded = {
        outcome: 'RECORDED' as const,
        action: null,
        applied: true,
      };
      if (entry.incidentId !== null) {
        const done = await door.recordExpiryForIncident(
          tx,
          {
            incidentId: entry.incidentId,
            entryId: entry.id,
            expectedEntryUpdatedAt: input.expectedUpdatedAt,
            requestKey,
            decisionNumber,
            decisionDate,
            result: input.result,
            reason,
            // Judged on the rows as they are once the door holds the incident, as a restoration is.
            assertReach: async (locked) => {
              await reachableEntry(
                this.prisma,
                tx,
                actor,
                scope,
                id,
                'restore',
                true,
              );
              if (
                !recordInScope(
                  {
                    assignedTeamId: locked.assignedTeamId,
                    ownerId: locked.investigatorId,
                  },
                  scope,
                  'write',
                  'Incident',
                )
              )
                throw new ForbiddenException('Insufficient permissions');
            },
          },
          actor,
          now,
        );
        return {
          ...recorded,
          entry: done.entry,
          recordStatus: done.status,
          continuation: null,
          applied: done.applied,
        };
      }
      if (entry.caseId !== null) {
        assertSameStamp(entry, input.expectedUpdatedAt);
        const done = await door.discontinueCaseByExpiry(
          tx,
          {
            caseId: entry.caseId,
            expectedEntryUpdatedAt: input.expectedUpdatedAt,
            decision: {
              number: decisionNumber,
              date: decisionDate,
              result: 'EXPIRED_VERIFIED',
              reason,
            },
            assertReach: async (locked) => {
              await reachableEntry(
                this.prisma,
                tx,
                actor,
                scope,
                id,
                'restore',
                true,
              );
              assertCaseReach(locked, scope);
            },
          },
          actor,
          now,
        );
        return {
          ...recorded,
          entry: done.closed,
          recordStatus: null,
          continuation: done.entry,
        };
      }
      // An entry linked to no record: the entry alone changes (L6.5, AC-90).
      await reachableEntry(this.prisma, tx, actor, scope, id, 'restore', true);
      const done = await door.recordExpiryOfUnlinked(
        tx,
        {
          entryId: entry.id,
          expectedUpdatedAt: input.expectedUpdatedAt,
          decisionNumber,
          decisionDate,
          result: input.result,
          reason,
        },
        actor,
        now,
      );
      return {
        ...recorded,
        entry: done.entry,
        recordStatus:
          (done.entry.expiryResult as IncidentStatus | null) ?? null,
        continuation: done.continuation,
      };
    });
  }

  /**
   * "Sửa tay", "Không áp dụng thời hiệu", "Tính lại theo quy tắc" (BR-09, AC-47, AC-48) in one transaction: the record
   * then the entry locked, as for an edit; the entry within the reach of `adjustLimitation` and readable, the one the
   * person saw (BR-20). The limitation service writes it (`StayLimitationService.adjust`).
   */
  async adjustLimitation(
    actor: StayActor,
    scope: Scope,
    id: string,
    command: LimitationCommand,
  ): Promise<StayEntry> {
    const adjusted = await this.prisma.$transaction(async (tx) => {
      const lockedLink = await this.limitation.lockRecordOf(tx, id);
      const entry = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        id,
        'adjustLimitation',
        true,
      );
      if (!sameRecordLink(lockedLink, entry)) refuseChangedEntry(entry);
      const mask = await stayCaseMask(
        this.prisma,
        actor.id,
        entry.register,
        [entry.caseId],
        tx,
      );
      // Each command writes over the limitation: not for who may not read it, or what it is computed from.
      if (mask.hides(entry.caseId, 'limitationEndsOn'))
        throw new ForbiddenException(
          'Protected native field write: limitationEndsOn',
        );
      assertSameStamp(entry, command.expectedUpdatedAt);
      return this.limitation.adjust(tx, entry, command, actor);
    });
    // The bell of the entry follows its new date at once (L9.1); the command is committed and is not failed by it.
    await this.alerts?.runAfterCommand([id]);
    return adjusted;
  }

  /**
   * What the confirmation of a delete names (AC-70): the code, the accused and the review rows that go with the entry.
   * An entry that may not be deleted is refused here already, with the code of the reason (BR-19, AC-71).
   */
  async deletionImpact(
    actor: StayActor,
    scope: Scope,
    id: string,
  ): Promise<StayEntryDeletionImpact> {
    const entry = await reachableEntry(
      this.prisma,
      this.prisma,
      actor,
      scope,
      id,
      'delete',
      false,
    );
    assertCanDelete(entry, 'PLAIN');
    await assertNoEntryLinks(this.prisma, entry);
    return {
      ...(await this.dependants(this.prisma, entry)),
      updatedAt: entry.updatedAt,
    };
  }

  /**
   * "Xoá" (F3, L11): an ACTIVE entry typed by hand or imported, never linked to a record (BR-19); anything else is
   * refused with the code of the reason, which the screen turns into an invitation to archive. The entry's own rows
   * (accused, review rows, history, batch rows, alert marks) go with it by the schema's CASCADE; the links between
   * entries are RESTRICT, so an entry another entry was merged into, or one that continues or is continued by another,
   * is refused beforehand (`ENTRY_DELETE_HAS_LINKS`). The code is not given again (BR-25). The audit line keeps the code
   * and the counts, no content.
   */
  async remove(
    actor: StayActor,
    scope: Scope,
    id: string,
    expectedUpdatedAt: string | Date,
  ): Promise<StayEntryDeletion> {
    return this.prisma.$transaction(async (tx) => {
      const entry = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        id,
        'delete',
        true,
      );
      assertSameStamp(entry, expectedUpdatedAt);
      assertCanDelete(entry, 'PLAIN');
      await assertNoEntryLinks(tx, entry);
      const deletion = await this.dependants(tx, entry);

      await tx.stayEntry.delete({ where: { id: entry.id } });

      await this.audit.log(
        {
          userId: actor.id,
          action: STAY_AUDIT.ENTRY_DELETED,
          subject: registerSubjectOf(entry.register),
          subjectId: entry.id,
          metadata: {
            code: entry.code,
            register: entry.register,
            recordKind: entry.recordKind,
            source: entry.source,
            accusedCount: deletion.accusedCount,
            reviewCount: deletion.reviewCount,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
      return deletion;
    });
  }

  private async dependants(
    client: Tx,
    entry: StayEntry,
  ): Promise<StayEntryDeletion> {
    const own = { entryId: entry.id };
    return {
      id: entry.id,
      code: entry.code,
      accusedCount: await client.stayEntryAccused.count({ where: own }),
      reviewCount: await client.stayEntryReview.count({ where: own }),
    };
  }
}

/**
 * The links between entries are RESTRICT (schema `StayEntry`): an entry other entries were merged into ("Đã gộp" ones
 * name it), one that continues a suspension entry (TĐC → ĐC, BR-33) or one continued by a discontinuation entry would
 * leave a link dangling or fail on the foreign key. Refused with the links found; the way out is archiving, or the
 * administrator's delete with data.
 */
export async function assertNoEntryLinks(
  client: Tx,
  entry: StayEntry,
): Promise<void> {
  const links: { link: string }[] = [];
  if (await client.stayEntry.count({ where: { mergedIntoId: entry.id } }))
    links.push({ link: 'mergedFrom' });
  if (entry.previousEntryId !== null) links.push({ link: 'previousEntry' });
  if (await client.stayEntry.count({ where: { previousEntryId: entry.id } }))
    links.push({ link: 'continuedBy' });
  if (links.length > 0) refuseEntryLinks(links);
}

/** The one place the refusal of a delete for the links of an entry is raised. */
function refuseEntryLinks(links: { link: string }[]): never {
  throw new StayRuleError(STAY_ERROR.ENTRY_DELETE_HAS_LINKS, ...links);
}

/** Refused while any entry was merged into one of `ids`: that one is deleted first, it is not part of their chain. */
export async function assertNothingMergedInto(
  client: Tx,
  ids: string[],
): Promise<void> {
  if (await client.stayEntry.count({ where: { mergedIntoId: { in: ids } } }))
    refuseEntryLinks([{ link: 'mergedFrom' }]);
}

/**
 * Whether a directory item is offered for `recordKind`: an item with `metadata.recordKinds` only for those kinds, one
 * without it (an item an administrator added) for every kind.
 */
export function servesKind(
  metadata: Prisma.JsonValue,
  recordKind: StayRecordKind,
): boolean {
  const kinds =
    metadata !== null &&
    typeof metadata === 'object' &&
    !Array.isArray(metadata)
      ? metadata.recordKinds
      : undefined;
  return !Array.isArray(kinds) || kinds.includes(recordKind);
}

/**
 * The directory values among `values` exist (AC-79): the crime, the two directory items of the register's own types
 * (a "Kết quả giải quyết" offered for the entry's kind of record; switched on, since `values` holds only cells being
 * set, so an entry still pointing at an item switched off later keeps saving), the custody officer, a
 * custody unit that is still working (a stopped team is not chosen again, E-05; its row is held for share so that a
 * merge or a stop of the team waits for this transaction), and every reason in the register's catalogue.
 */
async function assertReferences(
  tx: Tx,
  register: StayRegisterKind,
  recordKind: StayRecordKind,
  values: Partial<EntryValues>,
): Promise<void> {
  const known = async (
    field: EntryField,
    id: string | null | undefined,
    find: (id: string) => Promise<unknown>,
  ) => {
    if (id === null || id === undefined) return;
    assertKnownDirectoryEntry(field, id, (await find(id)) ? [id] : []);
  };
  await known('crimeId', values.crimeId, (id) =>
    tx.crime.findUnique({ where: { id }, select: { id: true } }),
  );
  for (const [field, type] of [
    ['fileStatusId', STAY_DIRECTORY_TYPE.FILE_STATUS],
    ['resolutionResultId', STAY_DIRECTORY_TYPE.RESOLUTION_RESULT],
  ] as const) {
    await known(field, values[field], async (id) => {
      const item = await tx.directory.findFirst({
        where: { id, type },
        select: { id: true, metadata: true, isActive: true },
      });
      return (
        item !== null && item.isActive && servesKind(item.metadata, recordKind)
      );
    });
  }
  await known('assignedTeamId', values.assignedTeamId, async (id) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "teams" WHERE id = ${id} AND status = 'ACTIVE' FOR SHARE`;
    return rows.length > 0;
  });
  await known('custodyOfficerId', values.custodyOfficerId, (id) =>
    tx.user.findUnique({ where: { id }, select: { id: true } }),
  );
  const catalogue = reasonCatalogue(register, recordKind);
  if (catalogue !== null) {
    for (const code of values.reasonCodes ?? [])
      assertKnownDirectoryEntry('reasonCodes', code, catalogue);
  }
}

/**
 * An entry kept by a team that was stopped stays in the register (E-05), but a save may not leave it there: the person
 * chooses a working team in the same save (AC-110). A unit being changed is judged by `assertReferences` (a stopped team
 * is not a known value); this is the unit the save leaves as it is. A restored entry is note-only (its unit is locked),
 * so its note stays saveable.
 */
async function assertUnitKeptWorking(
  tx: Tx,
  entry: Pick<StayEntry, 'status' | 'assignedTeamId'>,
  changed: readonly string[],
): Promise<void> {
  if (
    entry.assignedTeamId === null ||
    changed.includes('assignedTeamId') ||
    entry.status === StayEntryStatus.RESTORED
  )
    return;
  const team = await tx.team.findUnique({
    where: { id: entry.assignedTeamId },
    select: { status: true },
  });
  if (team !== null && team.status !== TeamStatus.ACTIVE)
    throw new StayRuleError(STAY_ERROR.UNIT_STOPPED, {
      field: 'assignedTeamId',
    });
}

/**
 * The name of the transaction lock two saves of the same decision take before looking for each other (BR-15). A unique
 * index cannot do it: "Vẫn lưu" (AC-17) creates the same decision again on purpose.
 */
export function duplicateLockName(key: string): string {
  return `stay-duplicate-decision:${key}`;
}

/**
 * BR-15 for a form: an entry of the same register and kind of record with the same decision (number without spaces nor
 * case, date, custody unit) refuses the save with the entry that has it, or without naming it when the person may not
 * read it, unless the person confirmed ("Vẫn lưu"). Every status counts: a decision already recorded is the same
 * decision.
 *
 * An entry that hides one of the three cells from the person (the field policy of its case) is not a match FOR THEM:
 * saying anything would confirm a guess of the hidden value. The save goes on, and the ids of such entries are given
 * back as `duplicateOf`, which the new entry's history row keeps (not the audit line: the audit log is read with a
 * permission that gives no sensitive access). The detail of either entry warns of the pair to who reads both
 * (`duplicatesOf`).
 *
 * Two saves of the same decision at the same moment would both look before either wrote: the lookup runs under a
 * transaction-scoped advisory lock on the key, so the second waits for the first to commit and then finds its entry.
 */
async function judgeDuplicates(
  prisma: PrismaService,
  tx: Tx,
  reader: StayReader,
  register: StayRegisterKind,
  recordKind: StayRecordKind,
  values: EntryValues,
  confirmed: boolean,
  /** With `confirmed`: only an ended entry of the decision is confirmed; an ACTIVE one still refuses (Excel "Tạo bản ghi mới"). */
  confirmedEndedOnly = false,
): Promise<{ duplicateOf?: string[] }> {
  const key = duplicateKey({ register, recordKind, ...values });
  if (key === null) return {};
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${duplicateLockName(key)}))`;
  const same = await sameDecisionEntries(tx, {
    register,
    recordKind,
    ...values,
  });
  if (same.length === 0) return {};
  const mask = await stayCaseMask(
    prisma,
    reader.id,
    register,
    same.map((c) => c.caseId),
    tx,
  );
  const matchHidden = (c: (typeof same)[number]) =>
    DUPLICATE_CELLS.some((cell) => mask.hides(c.caseId, cell));
  const told = same.filter((c) => !matchHidden(c));
  const untold = same.filter(matchHidden).map((c) => c.id);
  const standing = confirmed
    ? told.filter(
        (c) => confirmedEndedOnly && c.status === StayEntryStatus.ACTIVE,
      )
    : told;
  if (standing.length > 0) {
    // The ACTIVE one first: it is the one the person most likely means.
    standing.sort(
      (a, b) =>
        Number(b.status === StayEntryStatus.ACTIVE) -
        Number(a.status === StayEntryStatus.ACTIVE),
    );
    const readable = await readableEntryIds(
      prisma,
      tx,
      reader,
      register,
      standing.map((c) => c.id),
    );
    const visible = standing.find((c) => readable.has(c.id));
    throw new StayRuleError(
      STAY_ERROR.DUPLICATE_DECISION,
      visible
        ? { entryId: visible.id, code: visible.code }
        : { visible: false },
    );
  }
  return untold.length > 0 ? { duplicateOf: untold } : {};
}
