import { Injectable } from '@nestjs/common';
import {
  Prisma,
  StayAlertLevel,
  StayEntryStatus,
  StayImportRowAction,
  StayLimitationMode,
  StayRecordKind,
  StayRegisterKind,
  StayReviewPeriod,
  type CapDoToiPham,
  type StaySource,
} from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { allColumnTerms } from '../cases/governance/case-policy-search';
import { thoatLike } from '../common/tim-kiem/bo-dau';
import { BoTimKiem } from '../common/tim-kiem/bo-tim-kiem';
import { docThe, KHOA_TAT_CA, noiVaoWhere } from '../common/tim-kiem/dieu-kien';
import type { TruongTimKiem } from '../common/tim-kiem/sinh/sinh-tim-kiem';
import { KHAI_TIM_KIEM_SO_TAM_DINH_CHI } from '../common/tim-kiem/khai/so-tam-dinh-chi.khai';
import { buildListOrderBy } from '../common/utils/list-sort.util';
import type { RecordSubject } from '../common/utils/precise-scope';
import {
  conditionsFilter,
  scopeConditions,
} from '../common/utils/scope-filter.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  addMonthsKeepingDay,
  todayInVietnam,
  type AlertThresholds,
} from './alert-level';
import { alertRunWhere } from './stay-alerts/stay-alert.dispatch';
import {
  MISSING_INFO_CELLS,
  stayCaseMask,
  stayCasePolicy,
  type StayCaseFilter,
  type StayCaseMask,
} from './stay-case-mask';
import { DUPLICATE_CELLS, duplicateKey } from './stay-entry.rules';
import {
  ENTRY_NAMING_KEYS,
  presentHistoryRow,
  REMOVED_CONTINUATION_KEY,
  STAY_HISTORY_MAX,
  type StayHistoryItem,
} from './stay-history';
import { STAY_ERROR } from './stay-register.codes';
import { StayRuleError } from './stay-errors';
import { reviewOverdueCutoff } from './stay-review.rules';
import { readStaySettings, type StaySettings } from './stay-settings';

type Tx = Prisma.TransactionClient;

/** Rows of a page of a register (AC-03). */
export const STAY_PAGE_SIZE = 20;

/**
 * The most rows a page may be asked to hold: what "Chọn tất cả N dòng khớp bộ lọc" reads the matching rows in, as many
 * as one bulk command takes (`STAY_BULK_MAX_ITEMS`).
 */
export const STAY_MAX_PAGE_SIZE = 100;

/**
 * The person reading, by id only. Their scope is NOT taken from the caller: `stayReadWhere` reads it from the server
 * (`currentActorScope`), the same source the case branch uses, so a caller without a request (a job, a notice) cannot
 * forget it and read everything, and no caller can widen it.
 */
export interface StayReader {
  id: string;
}

/** The permission resource of a register: its scope is the scope of the entries of that register only. */
export function registerSubjectOf(
  register: StayRegisterKind,
): Extract<RecordSubject, 'SuspensionEntry' | 'DiscontinuationEntry'> {
  return register === StayRegisterKind.SUSPENSION
    ? 'SuspensionEntry'
    : 'DiscontinuationEntry';
}

/** "Không tìm thấy" (AC-74, AC-75): the entry is not there, or the person may not see it; the two are not told apart. */
export function entryNotFound(): never {
  throw new StayRuleError(STAY_ERROR.ENTRY_NOT_FOUND);
}

/**
 * Entries whose record, if they have one, the person can read (BR-18): not linked; linked to an incident within their
 * reach over incidents; linked to a case the case policy lets them read (scope, restricted cases, representation:
 * `readableCaseWhere`, the condition of the case list itself). Without the right to read a kind of record, no entry
 * linked to one. A soft-deleted record still counts by these rules, so its entry does not vanish from the register.
 * Each branch also says the other link is empty, not leaving that to the database CHECK alone.
 */
async function sourceReadableWhere(
  governance: CaseGovernanceService,
  client: Tx,
  readerId: string,
  scope: DataScope | null,
): Promise<Prisma.StayEntryWhereInput> {
  const readable: Prisma.StayEntryWhereInput[] = [
    { incidentId: null, caseId: null },
  ];
  if (
    await governance.hasEntityPermission(client, readerId, 'Incident', 'read')
  ) {
    const incidents = conditionsFilter(
      scopeConditions(scope, 'read', 'Incident'),
    ) as Prisma.IncidentWhereInput | null;
    readable.push({
      caseId: null,
      incidentId: { not: null },
      incident: { is: incidents ?? {} },
    });
  }
  if (await governance.hasEntityPermission(client, readerId, 'Case', 'read')) {
    const cases = await governance.readableCaseWhere(
      client,
      { actorId: readerId },
      { includeDeleted: true },
    );
    readable.push({
      incidentId: null,
      caseId: { not: null },
      case: { is: cases },
    });
  }
  return { OR: readable };
}

/**
 * THE read policy of the registers (BR-18, F11): the entries of `register` a person may see. Every read path (list,
 * cards, search, export, pickers, history, duplicate warnings of an import, recipients of a notice) filters with this
 * and nothing else, so no path can show what another hides.
 *
 * An entry is seen when ALL of these hold:
 * - it is an entry of `register` (holding one register gives nothing of the other, whatever the reach);
 * - the person holds `read` of that register and the entry is within its reach (custody team, custody officer; an
 *   entry without a custody team only at reach ALL: BR-28, G-07);
 * - its record, if it has one, is one the person can read (`sourceReadableWhere`).
 *
 * The scope is the server's (`currentActorScope`: under permissions by team the enforced scope of the person, else the
 * one computed from their teams; `null` only for an administrator), read once for the register and the record branches.
 * An inactive or unknown person is refused (403), never read as unrestricted.
 *
 * `prisma` builds the case policy (`CaseGovernanceService` takes the service in its constructor; the methods used here
 * read through `client`); `client` is the transaction to read in, the service itself by default.
 *
 * "Nothing at all" is a condition no row meets, never `OR: []` (which Prisma reads as every row inside an AND).
 */
export async function stayReadWhere(
  prisma: PrismaService,
  reader: StayReader,
  register: StayRegisterKind,
  client: Tx = prisma,
  /**
   * `anyRegisterRows`: the reach of `register` asked of rows whatever register they are of. For one question only: may
   * the reader be told of a continuation that no longer exists (it had the custody of the entry it continued).
   */
  options: { anyRegisterRows?: boolean } = {},
): Promise<Prisma.StayEntryWhereInput> {
  if (typeof reader?.id !== 'string' || reader.id === '')
    throw new Error('stayReadWhere: the id of the reader is required');
  const governance = new CaseGovernanceService(prisma);
  const scope = await governance.currentActorScope(client, {
    actorId: reader.id,
  });
  const subject = registerSubjectOf(register);
  const holdsRead = await governance.hasEntityPermission(
    client,
    reader.id,
    subject,
    'read',
  );
  const reach = conditionsFilter(
    holdsRead ? scopeConditions(scope, 'read', subject) : [],
  ) as Prisma.StayEntryWhereInput | null;
  return {
    AND: [
      ...(options.anyRegisterRows ? [] : [{ register }]),
      ...(reach ? [reach] : []),
      await sourceReadableWhere(governance, client, reader.id, scope),
    ],
  };
}

/** The columns the list sorts by (AC-03, AC-05); any other asked for falls back to the default order. */
export const STAY_SORT_FIELDS = [
  'code',
  'limitationEndsOn',
  'decisionDate',
  'decisionNumber',
  'receivedOn',
  'occurredOn',
  'assignmentDecisionDate',
  'prosecutionDecisionDate',
  'severity',
  'status',
  'createdAt',
  'updatedAt',
] as const;

/** Sorted columns that can be empty: empty values go last, in either direction. */
const NULLABLE_SORT_FIELDS: readonly string[] = [
  'limitationEndsOn',
  'decisionDate',
  'decisionNumber',
  'receivedOn',
  'occurredOn',
  'assignmentDecisionDate',
  'prosecutionDecisionDate',
  'severity',
];

/**
 * Where the limitation of an ACTIVE entry stands (S-03, AC-97): `RUNNING` up to its last day included, `EXPIRED` from the
 * day after. The words of the discontinuation register, which has no alert level (BR-29); entries without a date or
 * with "Không áp dụng thời hiệu" are in neither.
 */
export const STAY_LIMITATION_STATES = ['RUNNING', 'EXPIRED'] as const;
export type StayLimitationState = (typeof STAY_LIMITATION_STATES)[number];

export interface StayListQuery {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  /** From 1; below 1, or not a number, is page 1; above `STAY_MAX_PAGE` is that page. */
  page?: number;
  /** Rows a page holds: `STAY_PAGE_SIZE` unless asked, at most `STAY_MAX_PAGE_SIZE`. */
  pageSize?: number;
  /** The "Đã lưu trữ" tab: archived entries only. Otherwise archived entries are left out (L11). */
  archived?: boolean;
  /** Search tags `key~value` of `KHAI_TIM_KIEM_SO_TAM_DINH_CHI`, `*` for every column; an unknown key is a 400. */
  tk?: string | readonly string[];
  /** The entries of one incident only (the register link on the incident's form, BR-39); the policy still applies. */
  incidentId?: string;
  /** The entries of one case only (the register link on the case); the policy still applies. */
  caseId?: string;
  /** These entries only (the rows ticked on the list, for an export); the policy still applies. */
  ids?: readonly string[];

  // Filters of AC-06. An empty list is no filter.
  /** Replaces the default status (ACTIVE); the "Đã lưu trữ" tab has no default status. */
  status?: readonly StayEntryStatus[];
  /** The alert level of BR-10, turned into a range of limitation dates at query time: only ACTIVE suspension entries. */
  alertLevel?: readonly StayAlertLevel[];
  /** The words of the limitation (`STAY_LIMITATION_STATES`), for the discontinuation register's cards; only ACTIVE entries. */
  limitationState?: readonly StayLimitationState[];
  severity?: readonly CapDoToiPham[];
  source?: readonly StaySource[];
  crimeId?: readonly string[];
  assignedTeamId?: readonly string[];
  custodyOfficerId?: readonly string[];
  fileStatusId?: readonly string[];
  resolutionResultId?: readonly string[];
  /** The batch that created the entry or updated it (not one that skipped it). */
  importBatchId?: readonly string[];
  /** The alert runs (instants) whose summary the reader opened: the entries that run told THEM of (AC-104). */
  alertRun?: readonly string[];
  /** Calendar days `YYYY-MM-DD`, both bounds included. */
  decisionDateFrom?: string;
  decisionDateTo?: string;
  limitationEndsFrom?: string;
  limitationEndsTo?: string;
  /** Yes/no filters: `true` keeps the entries that are so, `false` exactly the others. */
  linked?: boolean;
  limitationUncomputed?: boolean;
  missingDecision?: boolean;
  missingInfo?: boolean;
  officerMissing?: boolean;
  noTeam?: boolean;
  /** "Quá kỳ rà soát" (BR-13): `true` the ACTIVE entries whose review is overdue, `false` exactly the others. */
  reviewOverdue?: boolean;
  /** "Kỳ của lần rà soát gần nhất": the period of the latest review that counts (BR-13). Never-reviewed entries match none. */
  lastReviewPeriod?: readonly StayReviewPeriod[];

  /** One of `STAY_SORT_FIELDS`; anything else is the default order (nearest limitation date first). */
  sortBy?: string;
  /** Ascending unless `desc`. */
  sortOrder?: 'asc' | 'desc';
}

/**
 * A row of the list, named column by column: what the list and the form read (`StayListItem` of
 * `frontend/src/features/stay-register/types.ts`). A column added to the table does not travel until it is named here,
 * so the snapshots, the request key, the bookkeeping of the bell and the search shadows stay on the server. Beside the
 * columns (AC-02): the names behind the ids, the number of accused and the last review that counts (BR-13: neither
 * corrected nor itself a correction).
 */
export const LIST_ROW_SELECT = {
  id: true,
  code: true,
  register: true,
  recordKind: true,
  incidentId: true,
  caseId: true,
  source: true,
  importBatchId: true,
  sequenceNo: true,
  status: true,
  previousStatus: true,
  previousInvestigationPhase: true,
  crimeId: true,
  crimeAbbreviation: true,
  content: true,
  receivedOn: true,
  occurredOn: true,
  severity: true,
  assignmentDecisionNumber: true,
  assignmentDecisionDate: true,
  prosecutionDecisionNumber: true,
  prosecutionDecisionDate: true,
  decisionNumber: true,
  decisionDate: true,
  reasonCodes: true,
  legalBasisClause: true,
  legalBasisContent: true,
  limitationEndsOn: true,
  limitationMode: true,
  limitationAdjustReason: true,
  fileStatusId: true,
  resolutionResultId: true,
  assignedTeamId: true,
  custodyOfficerId: true,
  custodyOfficerName: true,
  missingInfo: true,
  missingDecision: true,
  officerUnassigned: true,
  divergesFromRecord: true,
  everLinked: true,
  expiryConfirmed: true,
  note: true,
  restoreDecisionNumber: true,
  restoreDecisionDate: true,
  restoreBasis: true,
  restoreResult: true,
  expiryDecisionNumber: true,
  expiryDecisionDate: true,
  expiryResult: true,
  expiryReason: true,
  endedAt: true,
  previousEntryId: true,
  mergedIntoId: true,
  archivedAt: true,
  archivedById: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  crime: { select: { articleNo: true, name: true } },
  fileStatus: { select: { name: true } },
  resolutionResult: { select: { name: true } },
  assignedTeam: { select: { name: true, status: true } },
  custodyOfficer: {
    select: { firstName: true, lastName: true, username: true },
  },
  reviews: {
    where: { correctsReviewId: null, correctedBy: { none: {} } },
    orderBy: [{ reviewedOn: 'desc' }, { createdAt: 'desc' }],
    take: 1,
    select: { reviewedOn: true },
  },
  _count: { select: { accused: true } },
} satisfies Prisma.StayEntrySelect;

export type StayListItem = Prisma.StayEntryGetPayload<{
  select: typeof LIST_ROW_SELECT;
}>;

/** One end of the link between a suspension entry and its continuation in the discontinuation register. */
export interface StayEntryLink {
  id: string;
  code: string;
  register: StayRegisterKind;
}

export interface StayEntryLinks {
  /** The entry this one continues (a discontinuation entry born of a suspension entry). */
  previous: StayEntryLink | null;
  /** The entry that continues this one (a suspension entry moved on to the discontinuation register). */
  continuedBy: StayEntryLink | null;
}

export interface StayListPage {
  items: StayListItem[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * What the form of one entry names beside its ids, so a stored value shows even when it is no longer offered for
 * choosing (a team merged or stopped, an officer locked, a directory item or article made inactive); and the record
 * the entry is about, which the read policy has found readable before the entry is given at all (BR-18).
 */
const DETAIL_RELATIONS = {
  accused: { orderBy: { position: 'asc' } },
  incident: { select: { id: true, code: true, name: true, deletedAt: true } },
  case: {
    select: {
      id: true,
      caseCode: true,
      name: true,
      deletedAt: true,
      // The marks of legal governance: what the form may not write (`lockedFields`, BR-20). Never sent as they are.
      governanceRuleVersionId: true,
      fieldDefinitionVersionId: true,
      governanceRevision: true,
    },
  },
  crime: { select: { articleNo: true, name: true } },
  fileStatus: { select: { name: true } },
  resolutionResult: { select: { name: true } },
  assignedTeam: { select: { name: true, status: true } },
  custodyOfficer: {
    select: { firstName: true, lastName: true, username: true },
  },
} satisfies Prisma.StayEntryInclude;

export type StayEntryDetail = Prisma.StayEntryGetPayload<{
  include: typeof DETAIL_RELATIONS;
}>;

/** The last page asked for that is served as itself (2 000 000 rows deep); a page further is that page. */
export const STAY_MAX_PAGE = 100_000;

/** The page to serve: a whole number from 1 to `STAY_MAX_PAGE`; anything not a finite number is page 1. */
function pageOf(asked: number | undefined): number {
  if (asked === undefined || !Number.isFinite(asked)) return 1;
  return Math.min(STAY_MAX_PAGE, Math.max(1, Math.trunc(asked)));
}

/** The rows of a page: the usual 20, or the size asked for, from 1 to `STAY_MAX_PAGE_SIZE`. */
function pageSizeOf(asked: number | undefined): number {
  if (asked === undefined || !Number.isFinite(asked)) return STAY_PAGE_SIZE;
  return Math.min(STAY_MAX_PAGE_SIZE, Math.max(1, Math.trunc(asked)));
}

const DAY_MS = 86_400_000;

/** A calendar day `YYYY-MM-DD` as the date of a `@db.Date` column (midnight UTC). */
function calendarDay(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/**
 * The last end date D whose X-month threshold date (D minus X calendar months, cut back to the end of a shorter month)
 * is on or before `today`: from that threshold on, D is at that level or heavier. The threshold date never decreases as
 * D grows, so the dates that qualify are exactly those up to this one. `today + X months` qualifies; the days after it
 * qualify too while their threshold is cut back onto `today` (31/05 minus 3 months is 28/02, like 28/05), at most 3 days.
 */
function lastEndReached(today: Date, months: number): Date {
  let last = addMonthsKeepingDay(today, months);
  for (;;) {
    const next = new Date(last.getTime() + DAY_MS);
    if (addMonthsKeepingDay(next, -months).getTime() > today.getTime())
      return last;
    last = next;
  }
}

/**
 * The alert levels asked for as ranges of the limitation end date D (BR-10), the same arithmetic as `alertLevelOf`:
 * EXPIRED before today, RED from today to the last D whose red date is reached, YELLOW and GREEN the next ranges, NONE
 * after. A level only exists for an ACTIVE entry of the suspension register with a date that is not "not applicable"
 * (BR-29, AC-48). The thresholds are those of the settings at this request, so a change holds from the next read.
 */
function alertLevelWhere(
  levels: readonly StayAlertLevel[],
  today: Date,
  thresholds: AlertThresholds,
): Prisma.StayEntryWhereInput {
  const redEnd = lastEndReached(today, thresholds.redMonths);
  const yellowEnd = lastEndReached(today, thresholds.yellowMonths);
  const greenEnd = lastEndReached(today, thresholds.greenMonths);
  const range: Record<StayAlertLevel, Prisma.DateTimeNullableFilter> = {
    [StayAlertLevel.EXPIRED]: { lt: today },
    [StayAlertLevel.RED]: { gte: today, lte: redEnd },
    [StayAlertLevel.YELLOW]: { gt: redEnd, lte: yellowEnd },
    [StayAlertLevel.GREEN]: { gt: yellowEnd, lte: greenEnd },
    [StayAlertLevel.NONE]: { gt: greenEnd },
  };
  return {
    register: StayRegisterKind.SUSPENSION,
    status: StayEntryStatus.ACTIVE,
    limitationMode: { not: StayLimitationMode.NOT_APPLICABLE },
    OR: levels.map((level) => ({ limitationEndsOn: range[level] })),
  };
}

/**
 * `limitationState` as a condition on the last day of the limitation, judged at `today` (the Vietnamese day of the
 * request): the same arithmetic as `alertLevelWhere` for "expired" (before today), without levels or thresholds.
 */
function limitationStateWhere(
  states: readonly StayLimitationState[],
  today: Date,
): Prisma.StayEntryWhereInput {
  const range: Record<StayLimitationState, Prisma.DateTimeNullableFilter> = {
    RUNNING: { gte: today },
    EXPIRED: { lt: today },
  };
  return {
    status: StayEntryStatus.ACTIVE,
    limitationMode: { not: StayLimitationMode.NOT_APPLICABLE },
    OR: states.map((state) => ({ limitationEndsOn: range[state] })),
  };
}

/** A yes/no filter: `true` the condition, `false` exactly the entries it leaves out, absent nothing. */
function yesNo(
  asked: boolean | undefined,
  condition: Prisma.StayEntryWhereInput,
): Prisma.StayEntryWhereInput[] {
  if (asked === undefined) return [];
  return [asked ? condition : { NOT: condition }];
}

/** A review that counts (BR-13): neither a correction nor corrected by one. */
const VALID_REVIEW: Prisma.StayEntryReviewWhereInput = {
  correctsReviewId: null,
  correctedBy: { none: {} },
};

/** Viet Nam is UTC+7 all year: the instant a Vietnamese calendar day begins is its midnight UTC minus seven hours. */
const VN_OFFSET_MS = 7 * 3_600_000;

/**
 * "Quá kỳ rà soát" as a condition (BR-13, AC-54), the rule of `isReviewOverdue` asked of the database: an ACTIVE entry of
 * the suspension register whose anchor day is on or before the cutoff (`reviewOverdueCutoff`). The anchor is the latest
 * review that counts; without one the decision date; without that the Vietnamese day the entry was created.
 *
 * `overdue = false` is the complement written out, NOT `NOT` of the condition: the decision date is often empty, and a
 * negated comparison on an empty value is neither true nor false in SQL, so it would drop those entries from BOTH answers.
 *
 * The answer agrees with the flag of the row (`StayReviewService.state`): an entry with a review that counts is judged by
 * the date of that review, which the person reads whatever the case hides, so it is in one answer or the other. Only an
 * entry NEVER reviewed is judged by the decision date (or the day it was created, when there is none), and it is in
 * neither answer for a person whose case hides that date (BR-18): either answer would tell it.
 */
function reviewOverdueWhere(
  today: Date,
  periodMonths: number,
  overdue: boolean,
  filter: StayCaseFilter,
): Prisma.StayEntryWhereInput {
  const cutoff = reviewOverdueCutoff(today, periodMonths);
  const unreviewedAndReadable: Prisma.StayEntryWhereInput = {
    AND: [
      { reviews: { none: VALID_REVIEW } },
      filter.visible(['decisionDate']),
    ],
  };
  const endOfCutoffDay = new Date(cutoff.getTime() + DAY_MS - VN_OFFSET_MS);
  if (overdue)
    return {
      register: StayRegisterKind.SUSPENSION,
      status: StayEntryStatus.ACTIVE,
      OR: [
        {
          AND: [
            { reviews: { some: VALID_REVIEW } },
            {
              reviews: {
                none: { ...VALID_REVIEW, reviewedOn: { gt: cutoff } },
              },
            },
          ],
        },
        { AND: [unreviewedAndReadable, { decisionDate: { lte: cutoff } }] },
        {
          AND: [
            unreviewedAndReadable,
            { decisionDate: null },
            { createdAt: { lt: endOfCutoffDay } },
          ],
        },
      ],
    };
  return {
    OR: [
      { register: { not: StayRegisterKind.SUSPENSION } },
      { status: { not: StayEntryStatus.ACTIVE } },
      { reviews: { some: { ...VALID_REVIEW, reviewedOn: { gt: cutoff } } } },
      { AND: [unreviewedAndReadable, { decisionDate: { gt: cutoff } }] },
      {
        AND: [
          unreviewedAndReadable,
          { decisionDate: null },
          { createdAt: { gte: endOfCutoffDay } },
        ],
      },
    ],
  };
}

/** A filter of several values: absent or empty is no filter. */
function oneOf<T>(values: readonly T[] | undefined): { in: T[] } | undefined {
  return values?.length ? { in: [...values] } : undefined;
}

/** A range of calendar days, both bounds included; absent bounds are open. */
function dayRange(
  from: string | undefined,
  to: string | undefined,
): Prisma.DateTimeNullableFilter | undefined {
  if (from === undefined && to === undefined) return undefined;
  return {
    ...(from !== undefined && { gte: calendarDay(from) }),
    ...(to !== undefined && { lte: calendarDay(to) }),
  };
}

/**
 * The search tags that decide the status themselves: a tag on the status ("Trạng thái"), and a tag on the code, which
 * names an entry whatever its status (the row pinned after a save). Read from the declaration of the search, so a
 * renamed key follows.
 */
const TAGS_DECIDING_STATUS: ReadonlySet<string> = new Set(
  KHAI_TIM_KIEM_SO_TAM_DINH_CHI.truong
    .filter(
      (field) =>
        'cot' in field && (field.cot === 'status' || field.cot === 'code'),
    )
    .map((field) => field.key),
);

/**
 * Whether `query` names its entries instead of asking for a view of the register: rows by their ids (the rows ticked on
 * the list, for an export) or the run of an import (AC-65). Those are listed with whatever status they have now, archived
 * or not; the default view does not narrow them, only the read policy and what else is chosen.
 */
const namesItsEntries = (query: StayListQuery): boolean =>
  !!(query.ids?.length || query.importBatchId?.length);

/**
 * The default status of the list (AC-03): ACTIVE, unless a status is chosen, the tab is "Đã lưu trữ" (its entries are
 * all ended), the query names its entries (`namesItsEntries`), or a search tag decides the status itself
 * (`TAGS_DECIDING_STATUS`; ANDing ACTIVE to "Trạng thái: Đã phục hồi" would always give nothing).
 */
function statusOf(
  query: StayListQuery,
): Prisma.StayEntryWhereInput['status'] | undefined {
  const chosen = oneOf(query.status);
  if (chosen) return chosen;
  if (query.archived || namesItsEntries(query)) return undefined;
  const tags = docThe(query.tk, KHAI_TIM_KIEM_SO_TAM_DINH_CHI);
  if (tags.some((tag) => TAGS_DECIDING_STATUS.has(tag.key))) return undefined;
  return StayEntryStatus.ACTIVE;
}

/** "Chưa gán cán bộ hoặc cán bộ đã ngừng": no account, a name typed as written (BR-37), or a locked account. */
const OFFICER_MISSING: Prisma.StayEntryWhereInput = {
  OR: [
    { custodyOfficerId: null },
    { officerUnassigned: true },
    { custodyOfficer: { is: { isActive: false } } },
  ],
};

/**
 * The policy, narrowed to the entries the alert runs `runs` told this reader of when the address names them (the link of
 * a summary notice, AC-104): what the list and the cards start from.
 */
function toldOnly(
  readable: Prisma.StayEntryWhereInput,
  readerId: string,
  runs: readonly string[] | undefined,
): Prisma.StayEntryWhereInput {
  return runs?.length
    ? { AND: [readable, alertRunWhere(readerId, runs)] }
    : readable;
}

/**
 * The filters of AC-06 (other than the two review ones), each a condition ANDed to the policy. Without a status the
 * list shows the ACTIVE entries (AC-03); the "Đã lưu trữ" tab, whose entries are all ended, has no default status.
 * `alertLevel` is asked only when the level is filtered on (it reads the settings).
 */
async function filterConditions(
  query: StayListQuery,
  alertLevel: (
    levels: readonly StayAlertLevel[],
  ) => Promise<Prisma.StayEntryWhereInput>,
): Promise<Prisma.StayEntryWhereInput[]> {
  // A key left `undefined` is no condition for Prisma.
  const columns: Prisma.StayEntryWhereInput = {
    recordKind: query.recordKind,
    archivedAt: query.archived
      ? { not: null }
      : namesItsEntries(query)
        ? undefined
        : null,
    status: statusOf(query),
    incidentId: query.incidentId,
    caseId: query.caseId,
    id: oneOf(query.ids),
    severity: oneOf(query.severity),
    source: oneOf(query.source),
    crimeId: oneOf(query.crimeId),
    assignedTeamId: oneOf(query.assignedTeamId),
    custodyOfficerId: oneOf(query.custodyOfficerId),
    fileStatusId: oneOf(query.fileStatusId),
    resolutionResultId: oneOf(query.resolutionResultId),
    decisionDate: dayRange(query.decisionDateFrom, query.decisionDateTo),
    limitationEndsOn: dayRange(
      query.limitationEndsFrom,
      query.limitationEndsTo,
    ),
  };

  const conditions: Prisma.StayEntryWhereInput[] = [
    columns,
    ...yesNo(query.linked, {
      OR: [{ incidentId: { not: null } }, { caseId: { not: null } }],
    }),
    ...yesNo(query.limitationUncomputed, {
      limitationEndsOn: null,
      limitationMode: { not: StayLimitationMode.NOT_APPLICABLE },
    }),
    ...yesNo(query.missingDecision, { missingDecision: true }),
    ...yesNo(query.missingInfo, { missingInfo: true }),
    ...yesNo(query.officerMissing, OFFICER_MISSING),
    ...yesNo(query.noTeam, { assignedTeamId: null }),
  ];
  const batches = oneOf(query.importBatchId);
  if (batches)
    conditions.push({
      OR: [
        { importBatchId: batches },
        {
          batchRows: {
            some: {
              batchId: batches,
              action: {
                in: [StayImportRowAction.ADDED, StayImportRowAction.UPDATED],
              },
            },
          },
        },
      ],
    });
  if (query.alertLevel?.length)
    conditions.push(await alertLevel(query.alertLevel));
  return conditions;
}

/** The cell a search tag matches on: its column, or the relation it looks through. */
const cellOf = (field: TruongTimKiem): string =>
  field.quanHe ?? (field.cot as string);

/** Every cell the search looks at. */
const SEARCHED_CELLS: readonly string[] =
  KHAI_TIM_KIEM_SO_TAM_DINH_CHI.truong.map(cellOf);

/**
 * The cells the filters of `query` match on. A filter on a value is a reading of it: an entry that hides the cell from
 * the reader is matched by neither side of the filter.
 */
function filteredCells(query: StayListQuery): string[] {
  const asked: [boolean, string][] = [
    [!!query.severity?.length, 'severity'],
    [!!query.crimeId?.length, 'crimeId'],
    [
      !!query.assignedTeamId?.length || query.noTeam !== undefined,
      'assignedTeamId',
    ],
    [
      !!query.custodyOfficerId?.length || query.officerMissing !== undefined,
      'custodyOfficerId',
    ],
    // `reviewOverdue` is not here: it reads the decision date only for an entry never reviewed (`reviewOverdueWhere`).
    [!!query.decisionDateFrom || !!query.decisionDateTo, 'decisionDate'],
    // The flags say whether a cell is blank (BR-27): asking for them is a reading of those cells, as `DERIVED_FROM` says.
    [query.missingDecision !== undefined, 'decisionNumber'],
    ...MISSING_INFO_CELLS.map((cell): [boolean, string] => [
      query.missingInfo !== undefined,
      cell,
    ]),
    [
      !!query.limitationEndsFrom ||
        !!query.limitationEndsTo ||
        query.limitationUncomputed !== undefined ||
        !!query.alertLevel?.length ||
        !!query.limitationState?.length,
      'limitationEndsOn',
    ],
  ];
  return asked.filter(([filtered]) => filtered).map(([, cell]) => cell);
}

/**
 * The order of the list, by the one rule of the list and of its export: the sorted column, nearest limitation date first
 * by default, empty values last, then by code. Entries that hide the sorted cell take no place in the order (their place
 * would tell the value): `behind` says there are such entries, `ahead` is the condition of the others; the others
 * follow, by code.
 */
function listOrdering(
  query: Pick<StayListQuery, 'sortBy' | 'sortOrder'>,
  filter: StayCaseFilter,
  where: Prisma.StayEntryWhereInput,
) {
  const orderBy = buildListOrderBy({
    sortBy: query.sortBy,
    sortOrder: query.sortOrder === 'desc' ? 'desc' : 'asc',
/**
 * "All columns" also finds an entry by the code of the record it comes from: officers look a record up by its code. It
 * only widens the search, which is ANDed to the read policy, so an entry of a record the person may not read stays
 * hidden; a case code the field policy hides from the person matches nothing.
 */
function bySourceCode(
  values: readonly string[],
  filter: StayCaseFilter,
): Prisma.StayEntryWhereInput[] {
  return values.flatMap((value) => {
    const like = { contains: thoatLike(value), mode: 'insensitive' as const };
    return [
      { incident: { is: { code: like } } },
      {
        AND: [
          { case: { is: { caseCode: like } } },
          filter.visible(['sourceCode']),
        ],
      },
    ];
  });
}

    allowed: STAY_SORT_FIELDS,
    defaultField: 'limitationEndsOn',
    nullableFields: NULLABLE_SORT_FIELDS,
    tieBreakField: 'code',
  }) as Prisma.StayEntryOrderByWithRelationInput[];
  const sorted =
    STAY_SORT_FIELDS.find((field) => field === query.sortBy) ??
    'limitationEndsOn';
  const behind = filter.hidesAny([sorted]);
  const ahead: Prisma.StayEntryWhereInput = behind
    ? { AND: [where, filter.visible([sorted])] }
    : where;
  return { orderBy, sorted, behind, ahead };
}

/** The list as it is now filtered, for an export: how many rows, which ids in which order, and what to hide of them. */
export interface StayExportPlan {
  where: Prisma.StayEntryWhereInput;
  count(): Promise<number>;
  /** The ids in the order the list shows them (every page), at most `max`. */
  orderedIds(max: number): Promise<string[]>;
  maskOf: (caseIds: readonly (string | null)[]) => Promise<StayCaseMask>;
}

/**
 * What the cards of the list stand for (AC-04): clicking a card sets these filters of the list to the card's and
 * leaves every other filter and search tag as it is. Absent from a card is "not filtered" (for `archived`, the live
 * list).
 */
export const STAY_CARD_DIMENSIONS = [
  'archived',
  'status',
  'alertLevel',
  'limitationState',
  'linked',
  'reviewOverdue',
] as const;

export type StayCardFilter = Pick<
  StayListQuery,
  (typeof STAY_CARD_DIMENSIONS)[number]
>;

/**
 * The cards of the suspension register, in the order of AC-04, each as the filter of the list it stands for.
 * "Sắp hết thời hiệu" and "Đã hết thời hiệu" are the alert levels of BR-10 (Xanh+Vàng+Đỏ, and "Đã hết thời hiệu"),
 * which only ACTIVE entries have; "Chưa gắn hồ sơ gốc" keeps the default status of the list. "Quá kỳ rà soát" is the
 * overdue-review condition of BR-13 (AC-54), the same filter the list takes.
 */
export const STAY_CARDS = [
  { key: 'active', filter: { status: [StayEntryStatus.ACTIVE] } },
  {
    key: 'expiringSoon',
    filter: {
      alertLevel: [
        StayAlertLevel.GREEN,
        StayAlertLevel.YELLOW,
        StayAlertLevel.RED,
      ],
    },
  },
  { key: 'expired', filter: { alertLevel: [StayAlertLevel.EXPIRED] } },
  { key: 'reviewOverdue', filter: { reviewOverdue: true } },
  { key: 'unlinked', filter: { linked: false } },
  { key: 'restored', filter: { status: [StayEntryStatus.RESTORED] } },
  { key: 'archived', filter: { archived: true } },
] as const satisfies readonly {
  key: string;
  filter: StayCardFilter | null;
}[];

/**
 * The cards of the discontinuation register (S-03, AC-10), in the order of the SPEC: no alert level and no overdue
 * review (BR-29), the words of the limitation instead. "Đã hết thời hiệu" is the limitation that has run out of an
 * entry still in force, as for the suspension register, and "Chưa gắn hồ sơ gốc" keeps the default status.
 */
export const STAY_DISCONTINUATION_CARDS = [
  { key: 'active', filter: { status: [StayEntryStatus.ACTIVE] } },
  { key: 'running', filter: { limitationState: ['RUNNING'] } },
  { key: 'expired', filter: { limitationState: ['EXPIRED'] } },
  { key: 'unlinked', filter: { linked: false } },
  { key: 'restored', filter: { status: [StayEntryStatus.RESTORED] } },
  { key: 'archived', filter: { archived: true } },
] as const satisfies readonly {
  key: string;
  filter: StayCardFilter | null;
}[];

export type StayCardKey =
  | (typeof STAY_CARDS)[number]['key']
  | (typeof STAY_DISCONTINUATION_CARDS)[number]['key'];

/** The cards a register shows. */
export function stayCardsOf(
  register: StayRegisterKind,
): readonly { key: StayCardKey; filter: StayCardFilter | null }[] {
  return register === StayRegisterKind.DISCONTINUATION
    ? STAY_DISCONTINUATION_CARDS
    : STAY_CARDS;
}

/** `GET /stay-register/entries/list-stats`: the cards with their numbers and filters, and the two kinds of record. */
export interface StayListStats {
  cards: { key: StayCardKey; count: number; filter: StayCardFilter | null }[];
  recordKinds: Record<StayRecordKind, number>;
}

/**
 * The entries with the same decision as `of` (BR-15: register, kind of record, number without blanks nor case, date,
 * custody unit), oldest first, `of` included when it is stored. None for an entry without a number.
 */
export async function sameDecisionEntries(
  client: Tx,
  of: Parameters<typeof duplicateKey>[0],
) {
  const key = duplicateKey(of);
  if (key === null) return [];
  const candidates = await client.stayEntry.findMany({
    where: {
      register: of.register,
      recordKind: of.recordKind,
      decisionDate: of.decisionDate,
      assignedTeamId: of.assignedTeamId,
      decisionNumber: { not: null },
    },
    select: {
      id: true,
      code: true,
      register: true,
      recordKind: true,
      decisionNumber: true,
      decisionDate: true,
      assignedTeamId: true,
      status: true,
      caseId: true,
    },
    orderBy: { createdAt: 'asc' },
  });
  return candidates.filter((candidate) => duplicateKey(candidate) === key);
}

/**
 * Reading the registers: a page of one register and one kind of record, and one entry. What may be seen is decided by
 * `stayReadWhere` alone; the tab and the search tags only narrow it.
 */
@Injectable()
export class StayEntryQueryService {
  private readonly search: BoTimKiem;

  constructor(private readonly prisma: PrismaService) {
    this.search = new BoTimKiem(prisma, KHAI_TIM_KIEM_SO_TAM_DINH_CHI);
  }

  /**
   * The condition of the list: the read policy, then the tab, the filters and the search tags, all ANDed to it
   * (`noiVaoWhere` appends each search tag to the AND), so nothing can show more than the policy. `now` is the instant
   * the alert levels are judged at, read as a Vietnamese calendar day.
   */
  async listWhere(
    reader: StayReader,
    query: StayListQuery,
    now: Date = new Date(),
  ): Promise<Prisma.StayEntryWhereInput> {
    return (await this.listCondition(reader, query, now)).where;
  }

  /** `listWhere` with the case policy it was built with, which the list also orders and masks by. */
  private async listCondition(
    reader: StayReader,
    query: StayListQuery,
    now: Date,
  ) {
    const readable = toldOnly(
      await stayReadWhere(this.prisma, reader, query.register),
      reader.id,
      query.alertRun,
    );
    const policy = stayCasePolicy(this.prisma, reader.id, query.register);
    const filter = await policy.filter();
    const where = await this.whereWithin(
      readable,
      filter,
      await this.searchConditions(query, filter),
      query,
      now,
      () => readStaySettings(this.prisma),
      (asked) => this.lastReviewPeriodIds(asked),
    );
    return { policy, filter, where };
  }

  /**
   * The search tags of `query` as conditions. "All columns" also matches the code of the source record (`bySourceCode`).
   * Where the reader may not see a cell of a case's entries, a tag on that cell does not match them, and "all columns"
   * matches them column by column, by what the reader may see.
   */
  private async searchConditions(
    query: StayListQuery,
    filter: StayCaseFilter,
  ): Promise<Record<string, unknown>[]> {
    // Read first either way: an unknown key or an unreadable value is a 400.
    const plain = await this.search.dieuKien(query);
    const tags = docThe(query.tk, KHAI_TIM_KIEM_SO_TAM_DINH_CHI);
    const hides = filter.hidesAny(SEARCHED_CELLS);
    if (!hides && !tags.some((tag) => tag.key === KHOA_TAT_CA)) return plain;

    const conditions: Record<string, unknown>[] = [];
    for (const { key, giaTri } of tags) {
      const own = await this.search.dieuKien({
        tk: giaTri.map((value) => `${key}~${value}`),
      });
      if (key !== KHOA_TAT_CA) {
        const field = KHAI_TIM_KIEM_SO_TAM_DINH_CHI.truong.find(
          (truong) => truong.key === key,
        )!;
        conditions.push({
          AND: hides ? [...own, filter.visible([cellOf(field)])] : own,
        });
        continue;
      }
      conditions.push({
        OR: [
          { AND: hides ? [...own, filter.visible(SEARCHED_CELLS)] : own },
          ...filter.groupsHiding(SEARCHED_CELLS).map(({ entries, hidden }) => {
            const terms = giaTri.flatMap((value) =>
              allColumnTerms(KHAI_TIM_KIEM_SO_TAM_DINH_CHI, value, (field) =>
                hidden.has(cellOf(field)),
              ),
            );
            return {
              AND: [entries, terms.length ? { OR: terms } : { id: { in: [] } }],
            };
          }),
        ],
      });
    }
    return conditions;
  }

  /**
   * The condition of the list once the policy (`readable`) and the search tags of `query` (`search`) are known: the
   * one place the list and the cards build it, so a card cannot count otherwise than the list shows.
   */
  private async whereWithin(
    readable: Prisma.StayEntryWhereInput,
    filter: StayCaseFilter,
    search: readonly Record<string, unknown>[],
          ...bySourceCode(giaTri, filter),
    query: StayListQuery,
    now: Date,
    settings: () => Promise<StaySettings>,
    reviewedIn: (query: StayListQuery) => Promise<string[]>,
  ): Promise<Prisma.StayEntryWhereInput> {
    const today = todayInVietnam(now);
    const where: Prisma.StayEntryWhereInput = {
      AND: [
        readable,
        filter.visible(filteredCells(query)),
        ...(await filterConditions(query, async (levels) =>
          alertLevelWhere(levels, today, (await settings()).alertThresholds),
        )),
        ...(query.limitationState?.length
          ? [limitationStateWhere(query.limitationState, today)]
          : []),
        ...(query.reviewOverdue === undefined
          ? []
          : [
              reviewOverdueWhere(
                today,
                (await settings()).reviewPeriodMonths,
                query.reviewOverdue,
                filter,
              ),
            ]),
        ...(query.lastReviewPeriod?.length
          ? [{ id: { in: await reviewedIn(query) } }]
          : []),
      ],
    };
    noiVaoWhere(where as Record<string, unknown>, search);
    return where;
  }

  /**
   * The entries of the register and kind of `query` whose latest review that counts has one of its periods (BR-13: the
   * latest date, of two of the same day the one written last; neither a correction nor corrected). Prisma cannot say
   * "the latest row of a relation" as a condition (it has no way to name the outer row in a nested filter), so the
   * answer is a list of ids, the one place the list holds ids: it is cut to the register and the kind asked, and the
   * cards share one answer (`listStats`).
   */
  private async lastReviewPeriodIds(query: StayListQuery): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ entryId: string }[]>(Prisma.sql`
      SELECT latest."entryId"
      FROM (
        SELECT DISTINCT ON (r."entryId") r."entryId", r."period"
        FROM "stay_entry_reviews" r
        JOIN "stay_entries" e ON e."id" = r."entryId"
        WHERE r."correctsReviewId" IS NULL
          AND e."register"::text = ${query.register}
          AND e."recordKind"::text = ${query.recordKind}
          AND NOT EXISTS (
            SELECT 1 FROM "stay_entry_reviews" c WHERE c."correctsReviewId" = r."id"
          )
        ORDER BY r."entryId", r."reviewedOn" DESC, r."createdAt" DESC
      ) latest
      WHERE latest."period"::text = ANY(${[...(query.lastReviewPeriod ?? [])]}::text[])
    `);
    return rows.map((row) => row.entryId);
  }

  /**
   * The numbers of the cards (AC-04) and of the two kinds of record (AC-02), in one answer. Each card counts the list
   * of `query` with the card's filter in place of what the cards stand for (`STAY_CARD_DIMENSIONS`), so its number is
   * the number of rows the list shows when it is clicked; a kind of record counts the list as it is filtered now,
   * with that kind. The policy, the search tags and the settings are read once and shared by every count, which
   * therefore never counts an entry the person may not see (AC-75).
   */
  async listStats(
    reader: StayReader,
    query: StayListQuery,
    now: Date = new Date(),
  ): Promise<StayListStats> {
    const readable = toldOnly(
      await stayReadWhere(this.prisma, reader, query.register),
      reader.id,
      query.alertRun,
    );
    const filter = await stayCasePolicy(
      this.prisma,
      reader.id,
      query.register,
    ).filter();
    const search = await this.searchConditions(query, filter);
    let read: Promise<StaySettings> | undefined;
    const settings = () => (read ??= readStaySettings(this.prisma));
    // The ~9 counts of the cards ask the same periods of the same register: one query answers them all.
    const reviewed = new Map<string, Promise<string[]>>();
    const reviewedIn = (asked: StayListQuery) => {
      const key = [
        asked.register,
        asked.recordKind,
        ...(asked.lastReviewPeriod ?? []),
      ].join(' ');
      let ids = reviewed.get(key);
      if (!ids) reviewed.set(key, (ids = this.lastReviewPeriodIds(asked)));
      return ids;
    };
    const count = async (asked: StayListQuery) =>
      this.prisma.stayEntry.count({
        where: await this.whereWithin(
          readable,
          filter,
          search,
          asked,
          now,
          settings,
          reviewedIn,
        ),
      });
    const others: StayListQuery = { ...query };
    for (const dimension of STAY_CARD_DIMENSIONS) delete others[dimension];
    const [cards, incidents, cases] = await Promise.all([
      Promise.all(
        stayCardsOf(query.register).map(async ({ key, filter }) => ({
          key,
          count: filter ? await count({ ...others, ...filter }) : 0,
          filter,
        })),
      ),
      count({ ...query, recordKind: StayRecordKind.INCIDENT }),
      count({ ...query, recordKind: StayRecordKind.CASE }),
    ]);
    return {
      cards,
      recordKinds: {
        [StayRecordKind.INCIDENT]: incidents,
        [StayRecordKind.CASE]: cases,
      },
    };
  }

  /**
   * A page of 20 (AC-03; up to 100 when asked). By default the nearest limitation date first, entries whose limitation is not computed last;
   * sorted by a column, its empty values last in either direction. Then by code, which is unique, so the order is the
   * same on every request and a row never moves between two pages.
   */
  async list(
    reader: StayReader,
    query: StayListQuery,
    now: Date = new Date(),
  ): Promise<StayListPage & { mask: StayCaseMask }> {
    const page = pageOf(query.page);
    const size = pageSizeOf(query.pageSize);
    const { policy, filter, where } = await this.listCondition(
      reader,
      query,
      now,
    );
    const { orderBy, behind, ahead, sorted } = listOrdering(
      query,
      filter,
      where,
    );
    const [total, aheadTotal] = await Promise.all([
      this.prisma.stayEntry.count({ where }),
      behind ? this.prisma.stayEntry.count({ where: ahead }) : 0,
    ]);
    const skip = (page - 1) * size;
    const items = await this.prisma.stayEntry.findMany({
      where: ahead,
      select: LIST_ROW_SELECT,
      orderBy,
      skip,
      take: size,
    });
    if (behind && items.length < size)
      items.push(
        ...(await this.prisma.stayEntry.findMany({
          where: { AND: [where, filter.hiding([sorted])] },
          select: LIST_ROW_SELECT,
          orderBy: { code: 'asc' },
          skip: Math.max(0, skip - aheadTotal),
          take: size - items.length,
        })),
      );
    const mask = await policy.maskOf(items.map((item) => item.caseId));
    return { items, total, page, pageSize: size, mask };
  }

  /**
   * The list as it is now filtered, every page of it, for an export: the SAME condition and order as `list` (the read
   * policy, the filters, the search tags, the sorted column), so the file holds the rows the screen shows and no other.
   * `narrow` is a further condition the caller adds (the reach of an export in full), ANDed to the policy.
   */
  async exportPlan(
    reader: StayReader,
    query: StayListQuery,
    now: Date = new Date(),
    narrow: Prisma.StayEntryWhereInput = {},
  ): Promise<StayExportPlan> {
    const {
      policy,
      filter,
      where: listed,
    } = await this.listCondition(reader, query, now);
    const where: Prisma.StayEntryWhereInput = { AND: [listed, narrow] };
    const { orderBy, behind, ahead, sorted } = listOrdering(
      query,
      filter,
      where,
    );
    return {
      where,
      maskOf: (caseIds) => policy.maskOf(caseIds),
      count: () => this.prisma.stayEntry.count({ where }),
      orderedIds: async (max) => {
        const first = await this.prisma.stayEntry.findMany({
          where: ahead,
          orderBy,
          select: { id: true },
          take: max,
        });
        if (!behind || first.length >= max) return first.map((r) => r.id);
        const rest = await this.prisma.stayEntry.findMany({
          where: { AND: [where, filter.hiding([sorted])] },
          orderBy: { code: 'asc' },
          select: { id: true },
          take: max - first.length,
        });
        return [...first, ...rest].map((r) => r.id);
      },
    };
  }

  /**
   * The other entries with the same decision as `entry`, for the warning on its detail (BR-15): within the reader's
   * reach, and only when the reader sees the matching cells of both, the warning being otherwise a reading of a hidden
   * value. Asked at read time, so a pair saved by who could not be told of it is still found.
   */
  async duplicatesOf(
    reader: StayReader,
    entry: StayEntryDetail,
  ): Promise<{ id: string; code: string }[]> {
    const others = (await sameDecisionEntries(this.prisma, entry)).filter(
      (other) => other.id !== entry.id,
    );
    if (others.length === 0) return [];
    const mask = await stayCaseMask(this.prisma, reader.id, entry.register, [
      entry.caseId,
      ...others.map((other) => other.caseId),
    ]);
    const hidesMatch = ({ caseId }: { caseId: string | null }) =>
      DUPLICATE_CELLS.some((cell) => mask.hides(caseId, cell));
    if (hidesMatch(entry)) return [];
    const readable = await stayReadWhere(this.prisma, reader, entry.register);
    return this.prisma.stayEntry.findMany({
      where: {
        AND: [
          {
            id: {
              in: others
                .filter((other) => !hidesMatch(other))
                .map((other) => other.id),
            },
          },
          readable,
        ],
      },
      select: { id: true, code: true },
      orderBy: { code: 'asc' },
    });
  }

  /**
   * The two ends of the link between a suspension entry and the discontinuation entry that continues it (BR-33, AC-43):
   * `previous` is the entry this one continues, `continuedBy` the entry that continues this one. An end is given only
   * when the reader may read the OTHER register (the same read policy as every read path, BR-18); otherwise it is
   * `null`, as when there is no link, so the answer never tells that an entry of an unreadable register exists.
   */
  async linksOf(
    reader: StayReader,
    entry: Pick<StayEntryDetail, 'id' | 'register' | 'previousEntryId'>,
  ): Promise<StayEntryLinks> {
    const other =
      entry.register === StayRegisterKind.SUSPENSION
        ? StayRegisterKind.DISCONTINUATION
        : StayRegisterKind.SUSPENSION;
    const readable = await stayReadWhere(this.prisma, reader, other);
    const select = { id: true, code: true, register: true } as const;
    const [previous, continuedBy] = await Promise.all([
      entry.previousEntryId
        ? this.prisma.stayEntry.findFirst({
            where: { AND: [{ id: entry.previousEntryId }, readable] },
            select,
          })
        : null,
      this.prisma.stayEntry.findFirst({
        where: { AND: [{ previousEntryId: entry.id }, readable] },
        select,
      }),
    ]);
    return { previous, continuedBy };
  }

  /** Whether the read policy of its register admits this entry for the reader (BR-18). */
  async mayRead(
    reader: StayReader,
    entry: { id: string; register: StayRegisterKind },
  ): Promise<boolean> {
    const rows = await this.prisma.stayEntry.count({
      where: {
        AND: [
          { id: entry.id },
          await stayReadWhere(this.prisma, reader, entry.register),
        ],
      },
    });
    return rows > 0;
  }

  /**
   * Whether the reader may be told the code of a continuation that an undo removed: it can no longer be read by anyone,
   * so it is told to who reaches, in the discontinuation register, the custody of the entry it was made from, as the
   * history of that entry tells it (BR-18).
   */
  async mayBeToldRemovedContinuation(
    reader: StayReader,
    originId: string,
  ): Promise<boolean> {
    const rows = await this.prisma.stayEntry.count({
      where: {
        AND: [
          { id: originId },
          await stayReadWhere(
            this.prisma,
            reader,
            StayRegisterKind.DISCONTINUATION,
            this.prisma,
            { anyRegisterRows: true },
          ),
        ],
      },
    });
    return rows > 0;
  }

  /**
   * One entry with its accused in order, archived or not; `ENTRY_NOT_FOUND` when it is not there or not for this
   * person to see, the same answer for both. The policy is computed even for an id that does not exist, which keeps
   * the work of the two paths close (not identical: the entry itself is only read when it exists).
   */
  async detail(reader: StayReader, id: string): Promise<StayEntryDetail> {
    const located = await this.prisma.stayEntry.findUnique({
      where: { id },
      select: { register: true },
    });
    const readable = await stayReadWhere(
      this.prisma,
      reader,
      located?.register ?? StayRegisterKind.SUSPENSION,
    );
    const entry = located
      ? await this.prisma.stayEntry.findFirst({
          where: { AND: [{ id }, readable] },
          include: DETAIL_RELATIONS,
        })
      : null;
    return entry ?? entryNotFound();
  }

  /**
   * The ids the history of `entry` may name as `duplicateOf` for this reader: the same rule as `duplicatesOf`: an entry
   * the reader reads, when they read the decision cells of both it and `entry` (BR-18, BR-15). Asked at read time, since
   * the row keeps the ids of the entries the CREATOR could not be told of, which says nothing of the reader.
   */
  private async readableDuplicates(
    reader: StayReader,
    entry: { id: string; register: StayRegisterKind; caseId: string | null },
    rows: readonly { newValue: unknown }[],
  ): Promise<Set<string>> {
    const named = new Set<string>();
    for (const { newValue } of rows) {
      const ids = (newValue as { duplicateOf?: unknown } | null)?.duplicateOf;
      if (Array.isArray(ids))
        for (const id of ids) if (typeof id === 'string') named.add(id);
    }
    if (named.size === 0) return new Set();
    const others = await this.prisma.stayEntry.findMany({
      where: {
        AND: [
          { id: { in: [...named] }, register: entry.register },
          await stayReadWhere(this.prisma, reader, entry.register),
        ],
      },
      select: { id: true, caseId: true },
    });
    const mask = await stayCaseMask(this.prisma, reader.id, entry.register, [
      entry.caseId,
      ...others.map((other) => other.caseId),
    ]);
    const hidesMatch = (caseId: string | null) =>
      DUPLICATE_CELLS.some((cell) => mask.hides(caseId, cell));
    if (hidesMatch(entry.caseId)) return new Set();
    return new Set(
      others.filter((other) => !hidesMatch(other.caseId)).map((o) => o.id),
    );
  }

  /**
   * The other entries the rows name (`ENTRY_NAMING_KEYS`) that this reader may be told of: those they read, each in its
   * own register (BR-18): the other side of a merge or an un-merge in this one, the continuation of this entry (or the
   * entry it continues) in the other one. A row keeps the id and the code of the other entry, which says nothing of what
   * the reader may know. `namesRemoved`: a continuation that an undo removed can no longer be read by anyone; its code is
   * told to a reader of that register whose reach covers this entry, whose custody it was made with.
   */
  private async readableEntriesNamed(
    reader: StayReader,
    entry: { id: string; register: StayRegisterKind },
    rows: readonly { newValue: unknown }[],
  ): Promise<{ named: Set<string>; namesRemoved: boolean }> {
    const named = new Set<string>();
    let removed = false;
    for (const { newValue } of rows) {
      // A row of one cell holds the value itself, not an object: it names nothing.
      if (typeof newValue !== 'object' || newValue === null) continue;
      const value = newValue as Record<string, unknown>;
      for (const key of new Set(Object.values(ENTRY_NAMING_KEYS))) {
        const id = value[key];
        if (typeof id === 'string') named.add(id);
      }
      if (REMOVED_CONTINUATION_KEY in value) removed = true;
    }
    const other =
      entry.register === StayRegisterKind.SUSPENSION
        ? StayRegisterKind.DISCONTINUATION
        : StayRegisterKind.SUSPENSION;
    const readable =
      named.size === 0
        ? []
        : await this.prisma.stayEntry.findMany({
            where: {
              AND: [
                { id: { in: [...named] } },
                {
                  OR: [
                    await stayReadWhere(this.prisma, reader, entry.register),
                    await stayReadWhere(this.prisma, reader, other),
                  ],
                },
              ],
            },
            select: { id: true },
          });
    const namesRemoved =
      removed &&
      (await this.prisma.stayEntry.count({
        where: {
          AND: [
            { id: entry.id },
            await stayReadWhere(this.prisma, reader, other, this.prisma, {
              anyRegisterRows: true,
            }),
          ],
        },
      })) > 0;
    return { named: new Set(readable.map(({ id }) => id)), namesRemoved };
  }

  /**
   * The history of one entry, newest first (AC-21, AC-78): one row per change of `StayEntryChange`, with the person and
   * the time. `ENTRY_NOT_FOUND` when the entry is not there or not for this person to read, as its detail. The cells the
   * case policy hides from this person are blank in it, and no row carries a name (`presentHistoryRow`).
   */
  async entryHistory(
    reader: StayReader,
    id: string,
  ): Promise<{ items: StayHistoryItem[]; truncated: boolean }> {
    const located = await this.prisma.stayEntry.findUnique({
      where: { id },
      select: { register: true },
    });
    const readable = await stayReadWhere(
      this.prisma,
      reader,
      located?.register ?? StayRegisterKind.SUSPENSION,
    );
    const entry = located
      ? await this.prisma.stayEntry.findFirst({
          where: { AND: [{ id }, readable] },
          select: { id: true, register: true, caseId: true },
        })
      : null;
    if (!entry) return entryNotFound();
    const mask = await stayCaseMask(this.prisma, reader.id, entry.register, [
      entry.caseId,
    ]);
    const rows = await this.prisma.stayEntryChange.findMany({
      where: { entryId: entry.id },
      orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
      take: STAY_HISTORY_MAX + 1,
      include: {
        changedBy: {
          select: { id: true, firstName: true, lastName: true, username: true },
        },
      },
    });
    const shown = rows.slice(0, STAY_HISTORY_MAX);
    const duplicates = await this.readableDuplicates(reader, entry, shown);
    const { named, namesRemoved } = await this.readableEntriesNamed(
      reader,
      entry,
      shown,
    );
    return {
      items: shown.map((row) =>
        presentHistoryRow(
          row,
          (cell) => mask.hides(entry.caseId, cell),
          duplicates,
          named,
          namesRemoved,
        ),
      ),
      truncated: rows.length > STAY_HISTORY_MAX,
    };
  }
}
