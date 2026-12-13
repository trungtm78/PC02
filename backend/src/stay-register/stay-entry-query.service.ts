import { Injectable } from '@nestjs/common';
import { Prisma, StayRegisterKind, type StayRecordKind } from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { BoTimKiem } from '../common/tim-kiem/bo-tim-kiem';
import { noiVaoWhere } from '../common/tim-kiem/dieu-kien';
import { KHAI_TIM_KIEM_SO_TAM_DINH_CHI } from '../common/tim-kiem/khai/so-tam-dinh-chi.khai';
import type { RecordSubject } from '../common/utils/precise-scope';
import {
  conditionsFilter,
  scopeConditions,
} from '../common/utils/scope-filter.util';
import { PrismaService } from '../prisma/prisma.service';
import { STAY_ERROR } from './stay-register.codes';
import { StayRuleError } from './stay-errors';

type Tx = Prisma.TransactionClient;

/** Rows of a page of a register (AC-03). */
export const STAY_PAGE_SIZE = 20;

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
      { register },
      ...(reach ? [reach] : []),
      await sourceReadableWhere(governance, client, reader.id, scope),
    ],
  };
}

export interface StayListQuery {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  /** From 1; below 1, or not a number, is page 1; above `STAY_MAX_PAGE` is that page. */
  page?: number;
  /** The "Đã lưu trữ" tab: archived entries only. Otherwise archived entries are left out (L11). */
  archived?: boolean;
  /** Search tags `key~value` of `KHAI_TIM_KIEM_SO_TAM_DINH_CHI`, `*` for every column; an unknown key is a 400. */
  tk?: string | readonly string[];
  /** The entries of one incident only (the register link on the incident's form, BR-39); the policy still applies. */
  incidentId?: string;
}

/**
 * What a row of the list shows beside the columns of the entry (AC-02): the names behind its ids, the number of its
 * accused and the last review that counts (BR-13: neither corrected nor itself a correction).
 */
const LIST_ROW_RELATIONS = {
  crime: { select: { articleNo: true, name: true } },
  fileStatus: { select: { name: true } },
  resolutionResult: { select: { name: true } },
  assignedTeam: { select: { name: true } },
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
} satisfies Prisma.StayEntryInclude;

export type StayListItem = Prisma.StayEntryGetPayload<{
  include: typeof LIST_ROW_RELATIONS;
}>;

export interface StayListPage {
  items: StayListItem[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * What the form of one entry names beside its ids, so a stored value shows even when it is no longer offered for
 * choosing (a team merged or stopped, an officer locked, a directory item or article made inactive).
 */
const DETAIL_RELATIONS = {
  accused: { orderBy: { position: 'asc' } },
  crime: { select: { articleNo: true, name: true } },
  fileStatus: { select: { name: true } },
  resolutionResult: { select: { name: true } },
  assignedTeam: { select: { name: true } },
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
   * A page of 20 (AC-03): the nearest limitation date first, entries whose limitation is not computed last, then by
   * code, which is unique, so the order is the same on every request and a row never moves between two pages.
   * `noiVaoWhere` appends each search tag to the AND of the policy: a search can never show more than the policy.
   */
  async list(reader: StayReader, query: StayListQuery): Promise<StayListPage> {
    const page = pageOf(query.page);
    const where: Prisma.StayEntryWhereInput = {
      AND: [
        await stayReadWhere(this.prisma, reader, query.register),
        {
          recordKind: query.recordKind,
          archivedAt: query.archived ? { not: null } : null,
          ...(query.incidentId !== undefined && {
            incidentId: query.incidentId,
          }),
        },
      ],
    };
    noiVaoWhere(
      where as Record<string, unknown>,
      await this.search.dieuKien(query),
    );
    const [items, total] = await Promise.all([
      this.prisma.stayEntry.findMany({
        where,
        include: LIST_ROW_RELATIONS,
        orderBy: [
          { limitationEndsOn: { sort: 'asc', nulls: 'last' } },
          { code: 'asc' },
        ],
        skip: (page - 1) * STAY_PAGE_SIZE,
        take: STAY_PAGE_SIZE,
      }),
      this.prisma.stayEntry.count({ where }),
    ]);
    return { items, total, page, pageSize: STAY_PAGE_SIZE };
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
}
