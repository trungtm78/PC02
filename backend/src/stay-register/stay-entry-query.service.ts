import { Injectable } from '@nestjs/common';
import {
  Prisma,
  StayRegisterKind,
  type StayEntry,
  type StayEntryAccused,
  type StayRecordKind,
} from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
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

/** The person reading: who they are, and the scope their request carries (`null` = unrestricted). */
export interface StayReader {
  id: string;
  scope: DataScope | null | undefined;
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
 */
async function sourceReadableWhere(
  governance: CaseGovernanceService,
  client: Tx,
  reader: StayReader,
): Promise<Prisma.StayEntryWhereInput> {
  const readable: Prisma.StayEntryWhereInput[] = [
    { incidentId: null, caseId: null },
  ];
  if (
    await governance.hasEntityPermission(client, reader.id, 'Incident', 'read')
  ) {
    const incidents = conditionsFilter(
      scopeConditions(reader.scope, 'read', 'Incident'),
    ) as Prisma.IncidentWhereInput | null;
    readable.push({
      incidentId: { not: null },
      incident: { is: incidents ?? {} },
    });
  }
  if (await governance.hasEntityPermission(client, reader.id, 'Case', 'read')) {
    const cases = await governance.readableCaseWhere(
      client,
      { actorId: reader.id },
      { includeDeleted: true },
    );
    readable.push({ caseId: { not: null }, case: { is: cases } });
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
 * "Nothing at all" is a condition no row meets, never `OR: []` (which Prisma reads as every row inside an AND).
 */
export async function stayReadWhere(
  prisma: PrismaService,
  reader: StayReader,
  register: StayRegisterKind,
  client: Tx = prisma,
): Promise<Prisma.StayEntryWhereInput> {
  const governance = new CaseGovernanceService(prisma);
  const subject = registerSubjectOf(register);
  const holdsRead = await governance.hasEntityPermission(
    client,
    reader.id,
    subject,
    'read',
  );
  const reach = conditionsFilter(
    holdsRead ? scopeConditions(reader.scope, 'read', subject) : [],
  ) as Prisma.StayEntryWhereInput | null;
  return {
    AND: [
      { register },
      ...(reach ? [reach] : []),
      await sourceReadableWhere(governance, client, reader),
    ],
  };
}

export interface StayListQuery {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  /** From 1; anything below is page 1. */
  page?: number;
  /** The "Đã lưu trữ" tab: archived entries only. Otherwise archived entries are left out (L11). */
  archived?: boolean;
}

export interface StayListPage {
  items: StayEntry[];
  total: number;
  page: number;
  pageSize: number;
}

export type StayEntryDetail = StayEntry & { accused: StayEntryAccused[] };

/**
 * Reading the registers: a page of one register and one kind of record, and one entry. Both filter with
 * `stayReadWhere` alone.
 */
@Injectable()
export class StayEntryQueryService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * A page of 20 (AC-03): the nearest limitation date first, entries whose limitation is not computed last, then by
   * code, which is unique, so the order is the same on every request and a row never moves between two pages.
   */
  async list(reader: StayReader, query: StayListQuery): Promise<StayListPage> {
    const page = Math.max(1, Math.trunc(query.page ?? 1) || 1);
    const where: Prisma.StayEntryWhereInput = {
      AND: [
        await stayReadWhere(this.prisma, reader, query.register),
        {
          recordKind: query.recordKind,
          archivedAt: query.archived ? { not: null } : null,
        },
      ],
    };
    const [items, total] = await Promise.all([
      this.prisma.stayEntry.findMany({
        where,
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
   * person to see, the same answer for both. The policy is computed even for an id that does not exist, so the two do
   * not differ in the work done either.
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
          include: { accused: { orderBy: { position: 'asc' } } },
        })
      : null;
    return entry ?? entryNotFound();
  }
}
