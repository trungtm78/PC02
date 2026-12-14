import {
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import {
  Prisma,
  StayRecordKind,
  StayRegisterKind,
  StayReviewPeriod,
  type StayEntry,
  type StayEntryReview,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import { recordInActionScope } from '../common/utils/scope-filter.util';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import { PrismaService } from '../prisma/prisma.service';
import { todayInVietnam } from './alert-level';
import { STAY_DIRECTORY_TYPE } from './stay-directory-types';
import { assertSameStamp } from './stay-entry-command.service';
import { StayRuleError } from './stay-errors';
import {
  entryNotFound,
  registerSubjectOf,
  stayReadWhere,
  type StayReader,
} from './stay-entry-query.service';
import {
  assertFieldsFilled,
  assertKnownDirectoryEntry,
} from './stay-entry.rules';
import { stayCaseMask } from './stay-case-mask';
import { StayLimitationService } from './stay-limitation.service';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';
import {
  writeRecordReview,
  type StayActor,
  type StayRecordRef,
} from './stay-register.service';
import {
  assertCorrectableReview,
  assertReviewDate,
  assertReviewOpen,
  correctedReviewIds,
  isReviewOverdue,
  latestValidReview,
  type StayReviewRow,
} from './stay-review.rules';
import { readStaySettings } from './stay-settings';

type Tx = Prisma.TransactionClient;
type Scope = DataScope | null | undefined;

/** One review as sent by the screen. */
export interface StayReviewInput {
  /** The `updatedAt` of the entry the person acted on (BR-20). */
  expectedUpdatedAt: string | Date;
  /** `YYYY-MM-DD`; left out: today in Việt Nam. */
  reviewedOn?: string | null;
  /** Left out: "Tháng". */
  period?: StayReviewPeriod | null;
  conclusionId?: string | null;
  content?: string | null;
}

/** One row ticked on the list: the entry and the stamp the screen last read it with (BR-20). */
export interface StayBulkReviewItem {
  id: string;
  expectedUpdatedAt: string | Date;
}

/** The review a person writes once for every ticked row (AC-53); the stamp is each row's own. */
export interface StayBulkReviewInput extends Omit<
  StayReviewInput,
  'expectedUpdatedAt'
> {
  items: readonly StayBulkReviewItem[];
}

/** One row a bulk command did not do: the code of the reason, which the screen turns into a sentence, and its details. */
export interface StayBulkReviewRefusal {
  id: string;
  code: string;
  details: Record<string, unknown>[];
}

export interface StayBulkReviewResult {
  reviewed: {
    id: string;
    code: string;
    reviewId: string;
    updatedAt: Date;
    lastReviewedOn: Date | null;
    overdue: boolean;
  }[];
  refused: StayBulkReviewRefusal[];
}

/** "Đính chính": what is right. */
export interface StayReviewCorrectionInput {
  expectedUpdatedAt: string | Date;
  content?: string | null;
}

/** "Rà soát gần nhất" and the flag "Quá kỳ rà soát" of an entry. */
export interface StayReviewState {
  lastReviewedOn: Date | null;
  overdue: boolean;
}

export interface StayReviewResult extends StayReviewState {
  review: StayEntryReview;
  /** The stamp of the entry after this command: the one the screen sends next. */
  updatedAt: Date;
}

const ROW_DETAILS = {
  conclusion: { select: { id: true, name: true } },
  createdBy: {
    select: { id: true, firstName: true, lastName: true, username: true },
  },
} as const satisfies Prisma.StayEntryReviewInclude;

/** A review row as the tab shows it: `corrected` rows are struck through. */
export type StayReviewItem = Prisma.StayEntryReviewGetPayload<{
  include: typeof ROW_DETAILS;
}> & { corrected: boolean };

export interface StayReviewHistory extends StayReviewState {
  /** Newest first. */
  items: StayReviewItem[];
}

/** What a command adds: the cells of the new row besides the entry and the person. */
type NewRow = Pick<
  Prisma.StayEntryReviewUncheckedCreateInput,
  'period' | 'conclusionId' | 'content' | 'correctsReviewId'
> & { reviewedOn: Date };

const trimmed = (value: string | null | undefined): string | null => {
  const text = value?.trim();
  return text ? text : null;
};

/** The record an entry is linked to, if any. */
function recordOf(entry: StayEntry): StayRecordRef | null {
  if (entry.incidentId !== null)
    return { kind: StayRecordKind.INCIDENT, id: entry.incidentId };
  if (entry.caseId !== null)
    return { kind: StayRecordKind.CASE, id: entry.caseId };
  return null;
}

/** The review date the record holds now. */
async function recordReviewDate(
  tx: Tx,
  record: StayRecordRef,
): Promise<Date | null> {
  if (record.kind === StayRecordKind.INCIDENT) {
    const row = await tx.incident.findUniqueOrThrow({
      where: { id: record.id },
      select: { ngayRaSoatVV: true },
    });
    return row.ngayRaSoatVV;
  }
  const row = await tx.case.findUniqueOrThrow({
    where: { id: record.id },
    select: { ngayRaSoat: true },
  });
  return row.ngayRaSoat;
}

/**
 * The review columns of the record linked to a suspension entry follow its latest review that counts (BR-21); the
 * discontinuation register writes none. When a correction leaves no review that counts, they are cleared only if the
 * record holds the date of the review struck through: a date written by another source stays.
 */
async function followOnRecord(
  tx: Tx,
  entry: StayEntry,
  latest: StayReviewRow | null,
  struckThrough: Date | null,
): Promise<void> {
  const record = recordOf(entry);
  if (record === null || entry.register !== StayRegisterKind.SUSPENSION) return;
  if (latest === null) {
    const held = await recordReviewDate(tx, record);
    if (held === null || struckThrough === null) return;
    if (ngayVN(held) !== ngayVN(struckThrough)) return;
  }
  await writeRecordReview(tx, record, latest?.reviewedOn ?? null);
}

/**
 * The reviews of a register entry (L7, BR-13): add-only. There is no edit and no delete of a row (the SPEC's exception
 * to "what is created can be edited and deleted"): a wrong row is corrected by a new row that names it.
 *
 * A command runs in ONE transaction: the record then the entry locked, the reach of `recordReview` and the read policy,
 * the entry ACTIVE, the stamp compared (BR-20), then the row, the entry's new stamp, the record's review columns, one
 * history row and one audit line of metadata (BR-24). Holding the permission at all is the route's question.
 */
@Injectable()
export class StayReviewService {
  private readonly logger = new Logger(StayReviewService.name);
  private readonly governance: CaseGovernanceService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly limitation: StayLimitationService,
  ) {
    this.governance = new CaseGovernanceService(prisma);
  }

  /** "Ghi nhận rà soát". @param now the clock: "today" of the date checks and of the flag. */
  async record(
    actor: StayActor,
    scope: Scope,
    entryId: string,
    input: StayReviewInput,
    now: Date = new Date(),
  ): Promise<StayReviewResult> {
    return this.prisma.$transaction(async (tx) => {
      const entry = await this.open(
        tx,
        actor,
        scope,
        entryId,
        input.expectedUpdatedAt,
      );
      const today = todayInVietnam(now);
      const reviewedOn = input.reviewedOn
        ? new Date(`${input.reviewedOn}T00:00:00.000Z`)
        : today;
      assertReviewDate(
        reviewedOn,
        (await this.hidesDecisionDate(tx, actor.id, entry))
          ? null
          : entry.decisionDate,
        today,
      );
      const conclusionId = await this.knownConclusion(tx, input.conclusionId);
      return this.add(tx, actor, entry, now, {
        reviewedOn,
        period: input.period ?? StayReviewPeriod.MONTH,
        conclusionId,
        content: trimmed(input.content),
      });
    });
  }

  /**
   * "Ghi nhận rà soát" of several rows at once (AC-53). The review (date, period, conclusion, content) is written once
   * and given to every row; each row is its OWN command with its own transaction, stamp, history row and audit line,
   * exactly as if the person had done it alone. A row that cannot take it (already ended, outside the reach, a date
   * before its own decision, a stale stamp, the right to review its register missing) is returned with the code of the
   * reason and the others go on. What is wrong with the review itself (no conclusion, an unknown one, a day in the
   * future) is wrong for every row: it refuses the whole request, before any row is written.
   * @param now the clock: "today" of the date checks and of the flags.
   */
  async recordMany(
    actor: StayActor,
    scope: Scope,
    input: StayBulkReviewInput,
    now: Date = new Date(),
  ): Promise<StayBulkReviewResult> {
    const reviewedOn = input.reviewedOn
      ? new Date(`${input.reviewedOn}T00:00:00.000Z`)
      : todayInVietnam(now);
    // The part of the date rule that does not depend on the row: the before-the-decision part is each row's.
    assertReviewDate(reviewedOn, null, todayInVietnam(now));
    await this.knownConclusion(this.prisma, input.conclusionId);

    const result: StayBulkReviewResult = { reviewed: [], refused: [] };
    const held = new Map<StayRegisterKind, boolean>();
    const seen = new Set<string>();
    for (const item of input.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      try {
        // The read policy first: an entry the person may not see is "not found", as for a single review.
        const entry = await this.prisma.stayEntry.findUnique({
          where: { id: item.id },
        });
        if (!entry || !(await this.readable(this.prisma, actor, entry)))
          entryNotFound();
        if (!held.has(entry.register))
          held.set(
            entry.register,
            await this.governance.hasEntityPermission(
              this.prisma,
              actor.id,
              registerSubjectOf(entry.register),
              'recordReview',
            ),
          );
        if (!held.get(entry.register))
          throw new StayRuleError(STAY_ERROR.BULK_FORBIDDEN);
        const done = await this.record(
          actor,
          scope,
          item.id,
          {
            expectedUpdatedAt: item.expectedUpdatedAt,
            reviewedOn: input.reviewedOn,
            period: input.period,
            conclusionId: input.conclusionId,
            content: input.content,
          },
          now,
        );
        result.reviewed.push({
          id: item.id,
          code: entry.code,
          reviewId: done.review.id,
          updatedAt: done.updatedAt,
          lastReviewedOn: done.lastReviewedOn,
          overdue: done.overdue,
        });
      } catch (error) {
        result.refused.push(this.refusalOf(item.id, error));
      }
    }
    return result;
  }

  /** The reason a row was not done: a rule's own code, the lack of a right, or (logged, never sent) a failure. */
  private refusalOf(id: string, error: unknown): StayBulkReviewRefusal {
    if (error instanceof HttpException) {
      const body = error.getResponse();
      const { code, details } =
        typeof body === 'object' && body !== null
          ? (body as { code?: unknown; details?: unknown })
          : { code: undefined, details: undefined };
      if (typeof code === 'string' && code.startsWith('STAY_'))
        return {
          id,
          code,
          details: Array.isArray(details)
            ? (details as Record<string, unknown>[])
            : [],
        };
      // A command refusing the person by itself (a scope): the same word as the door's.
      if (error instanceof ForbiddenException)
        return { id, code: STAY_ERROR.BULK_FORBIDDEN, details: [] };
    }
    this.logger.error(
      `Bulk review row failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return { id, code: STAY_ERROR.BULK_ITEM_FAILED, details: [] };
  }

  /** The conclusion of a review: required, and an active entry of the directory of conclusions; its id. */
  private async knownConclusion(
    client: Tx | PrismaService,
    value: string | null | undefined,
  ): Promise<string> {
    const conclusionId = trimmed(value);
    assertFieldsFilled({ conclusionId }, ['conclusionId']);
    const conclusion = await client.directory.findFirst({
      where: {
        id: conclusionId!,
        type: STAY_DIRECTORY_TYPE.REVIEW_CONCLUSION,
        isActive: true,
      },
      select: { id: true },
    });
    assertKnownDirectoryEntry(
      'conclusionId',
      conclusionId,
      conclusion ? [conclusion.id] : [],
    );
    return conclusionId!;
  }

  /**
   * "Đính chính": a new row naming the wrong one, saying what is right. Neither counts as a review afterwards; the row
   * carries the day it was written and the period of the row it corrects.
   */
  async correct(
    actor: StayActor,
    scope: Scope,
    entryId: string,
    reviewId: string,
    input: StayReviewCorrectionInput,
    now: Date = new Date(),
  ): Promise<StayReviewResult> {
    return this.prisma.$transaction(async (tx) => {
      const entry = await this.open(
        tx,
        actor,
        scope,
        entryId,
        input.expectedUpdatedAt,
      );
      const rows = await tx.stayEntryReview.findMany({
        where: { entryId: entry.id },
      });
      const wrong = assertCorrectableReview(rows, reviewId);
      const content = trimmed(input.content);
      assertFieldsFilled({ content }, ['content']);
      return this.add(
        tx,
        actor,
        entry,
        now,
        {
          reviewedOn: todayInVietnam(now),
          period: wrong.period,
          content,
          correctsReviewId: wrong.id,
        },
        wrong.reviewedOn,
      );
    });
  }

  /** The reviews of one entry, for whoever may read it (`ENTRY_NOT_FOUND` otherwise, as its detail). */
  async history(
    reader: StayReader,
    entryId: string,
    now: Date = new Date(),
  ): Promise<StayReviewHistory> {
    const entry = await this.prisma.stayEntry.findUnique({
      where: { id: entryId },
    });
    if (!entry || !(await this.readable(this.prisma, reader, entry)))
      entryNotFound();
    const rows = await this.prisma.stayEntryReview.findMany({
      where: { entryId },
      include: ROW_DETAILS,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const corrected = correctedReviewIds(rows);
    return {
      items: rows.map((row) => ({ ...row, corrected: corrected.has(row.id) })),
      ...(await this.state(
        this.prisma,
        reader.id,
        entry,
        latestValidReview(rows),
        now,
      )),
    };
  }

  /**
   * The entry a command acts on, locked: within the reach of `recordReview` and readable (else `ENTRY_NOT_FOUND`),
   * still ACTIVE, and the one the person saw. The record is locked first, the order the status door takes.
   */
  private async open(
    tx: Tx,
    actor: StayActor,
    scope: Scope,
    entryId: string,
    expectedUpdatedAt: string | Date,
  ): Promise<StayEntry> {
    await this.limitation.lockRecordOf(tx, entryId);
    await tx.$queryRaw`SELECT id FROM "stay_entries" WHERE id = ${entryId} FOR UPDATE`;
    const entry = await tx.stayEntry.findUnique({ where: { id: entryId } });
    if (
      !entry ||
      !recordInActionScope(
        {
          assignedTeamId: entry.assignedTeamId,
          ownerId: entry.custodyOfficerId,
        },
        scope,
        registerSubjectOf(entry.register),
        'recordReview',
      ) ||
      !(await this.readable(tx, { id: actor.id }, entry))
    )
      entryNotFound();
    assertReviewOpen(entry.status);
    assertSameStamp(entry, expectedUpdatedAt);
    return entry;
  }

  /** Whether the read policy of the registers gives this person the entry (BR-18). */
  private async readable(
    client: Tx,
    reader: StayReader,
    entry: StayEntry,
  ): Promise<boolean> {
    const policy = await stayReadWhere(
      this.prisma,
      reader,
      entry.register,
      client,
    );
    const found = await client.stayEntry.count({
      where: { AND: [{ id: entry.id }, policy] },
    });
    return found > 0;
  }

  private async hidesDecisionDate(
    client: Tx,
    readerId: string,
    entry: StayEntry,
  ): Promise<boolean> {
    const mask = await stayCaseMask(
      this.prisma,
      readerId,
      entry.register,
      [entry.caseId],
      client,
    );
    return mask.hides(entry.caseId, 'decisionDate');
  }

  private async state(
    client: Tx,
    readerId: string,
    entry: StayEntry,
    latest: StayReviewRow | null,
    now: Date,
  ): Promise<StayReviewState> {
    const { reviewPeriodMonths } = await readStaySettings(client);
    const lastReviewedOn = latest?.reviewedOn ?? null;
    // Without a review the period runs from the decision day: no flag for who may not read that day.
    const unknown =
      lastReviewedOn === null &&
      (await this.hidesDecisionDate(client, readerId, entry));
    return {
      lastReviewedOn,
      overdue:
        !unknown &&
        isReviewOverdue(
          entry,
          lastReviewedOn,
          reviewPeriodMonths,
          todayInVietnam(now),
        ),
    };
  }

  /** The new row and everything that goes with it, in the command's transaction. */
  private async add(
    tx: Tx,
    actor: StayActor,
    entry: StayEntry,
    now: Date,
    cells: NewRow,
    struckThrough: Date | null = null,
  ): Promise<StayReviewResult> {
    const review = await tx.stayEntryReview.create({
      data: { ...cells, entryId: entry.id, createdById: actor.id },
    });
    // The entry itself has no cell to change: its stamp moves so that a save sent twice, or one made from a screen that
    // has not seen this row, is refused (BR-20).
    const { updatedAt } = await tx.stayEntry.update({
      where: { id: entry.id },
      data: { updatedAt: new Date() },
      select: { updatedAt: true },
    });
    const latest = latestValidReview(
      await tx.stayEntryReview.findMany({ where: { entryId: entry.id } }),
    );
    await followOnRecord(tx, entry, latest, struckThrough);

    const correction = review.correctsReviewId !== null;
    await tx.stayEntryChange.create({
      data: {
        entryId: entry.id,
        kind: correction
          ? STAY_CHANGE_KIND.REVIEW_CORRECTION
          : STAY_CHANGE_KIND.REVIEW,
        newValue: {
          reviewId: review.id,
          reviewedOn: review.reviewedOn.toISOString().slice(0, 10),
          period: review.period,
          ...(correction && { correctsReviewId: review.correctsReviewId }),
        },
        changedById: actor.id,
      },
    });
    await this.audit.log(
      {
        userId: actor.id,
        action: correction
          ? STAY_AUDIT.ENTRY_REVIEW_CORRECTED
          : STAY_AUDIT.ENTRY_REVIEWED,
        subject: registerSubjectOf(entry.register),
        subjectId: entry.id,
        metadata: { code: entry.code, reviewId: review.id },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
    return {
      review,
      updatedAt,
      ...(await this.state(tx, actor.id, entry, latest, now)),
    };
  }
}
