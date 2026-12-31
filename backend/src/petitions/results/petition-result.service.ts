import { Injectable, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  Prisma,
  type PetitionResultEntry,
  type PetitionResultSource,
} from '@prisma/client';
import { AuditService } from '../../audit/audit.service';
import type { DataScope } from '../../auth/services/unit-scope.service';
import { stripHtmlTags } from '../../common/utils/sanitize.util';
import { hoTenCanBo } from '../../common/xuat-danh-sach/dinh-dang';
import { PetitionResultReportedEvent } from '../../notifications/events/notification.events';
import { PrismaService } from '../../prisma/prisma.service';
import { unitOfPerson } from '../author-unit';
import { mayReportResult } from '../petition-rights';
import { CHANGED_BY_ANOTHER, orConflict, takeWriteLocks } from '../write-locks';
import {
  PETITION_RESULT_AUDIT,
  PETITION_RESULT_ERROR,
  PETITION_RESULT_MAX_LENGTH,
  PETITION_RESULT_PAGE,
  PetitionResultError,
} from './petition-result.codes';

type Tx = Prisma.TransactionClient;

/** The two columns of a petition that mirror its latest entry. Written here and nowhere else. */
export const PETITION_RESULT_COLUMNS = [
  'ketQuaXuLyKhac',
  'ketQuaBaoCaoLuc',
] as const;

/** Data for a petition row without the mirrored result: what every other writer hands to Prisma. */
export function withoutPetitionResult<T extends Record<string, unknown>>(
  data: T,
): Omit<T, (typeof PETITION_RESULT_COLUMNS)[number]> {
  const rest = { ...data };
  for (const column of PETITION_RESULT_COLUMNS) delete rest[column];
  return rest;
}

/** What makes two results the same text: a form sends line ends its own way and the sanitiser strips tags. */
function comparable(text: string | null | undefined): string {
  return (stripHtmlTags(text ?? '') ?? '').replace(/\r\n?/g, '\n').trim();
}
export const isBlankResult = (text: string | null | undefined): boolean =>
  !(text ?? '').trim();
export const sameResult = (
  a: string | null | undefined,
  b: string | null | undefined,
): boolean => comparable(a) === comparable(b);

export interface AppendResultInput {
  petitionId: string;
  content: string;
  source: Exclude<PetitionResultSource, 'LEGACY'>;
  /** Null only for an import nobody is named for. */
  actorId: string | null;
  requestKey?: string;
  meta?: { ipAddress?: string; userAgent?: string };
}

const ENTRY_SHAPE = {
  id: true,
  seq: true,
  content: true,
  reportedAt: true,
  source: true,
  enteredBy: {
    select: { id: true, firstName: true, lastName: true, username: true },
  },
  enteredTeam: { select: { id: true, name: true } },
} satisfies Prisma.PetitionResultEntrySelect;

const shown = (
  entry: Prisma.PetitionResultEntryGetPayload<{ select: typeof ENTRY_SHAPE }>,
) => ({
  ...entry,
  enteredBy: entry.enteredBy && {
    id: entry.enteredBy.id,
    name: hoTenCanBo(entry.enteredBy),
  },
});

/**
 * The processing results of a petition: an append-only history whose latest entry is mirrored on the petition
 * (SPEC BR-08..BR-12). The ONLY writer of `petitions.ketQuaXuLyKhac` (gate: `petition-result-writers.gate.spec.ts`).
 */
@Injectable()
export class PetitionResultService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  /** Tells who waits for it that a result was reported. Called AFTER the commit, once per entry added. */
  announce(entryId: string): void {
    this.events?.emit(
      'petition.result_reported',
      new PetitionResultReportedEvent(entryId),
    );
  }

  /**
   * Adds one entry and mirrors it on the petition, in the caller's transaction. The caller has decided that the
   * person may do it. The same `requestKey` again returns the first entry and adds nothing.
   */
  async append(tx: Tx, input: AppendResultInput): Promise<PetitionResultEntry> {
    return (await this.appendOnce(tx, input)).entry;
  }

  private async appendOnce(
    tx: Tx,
    input: AppendResultInput,
  ): Promise<{ entry: PetitionResultEntry; added: boolean }> {
    const { petitionId, source, actorId, requestKey } = input;
    const content = input.content.trim();
    if (!content) throw new PetitionResultError(PETITION_RESULT_ERROR.EMPTY);
    if (source !== 'IMPORT' && content.length > PETITION_RESULT_MAX_LENGTH)
      throw new PetitionResultError(PETITION_RESULT_ERROR.TOO_LONG);

    await takeWriteLocks(tx, { actorId, petitionIds: [petitionId] });
    const petition = await tx.petition.findUnique({
      where: { id: petitionId },
      select: {
        ketQuaXuLyKhac: true,
        processingTeamId: true,
        assignedTeamId: true,
      },
    });
    if (!petition)
      throw new PetitionResultError(PETITION_RESULT_ERROR.PETITION_NOT_FOUND);
    if (requestKey) {
      const first = await tx.petitionResultEntry.findUnique({
        where: { petitionId_requestKey: { petitionId, requestKey } },
      });
      if (first) return { entry: first, added: false };
    }

    const last = await tx.petitionResultEntry.findFirst({
      where: { petitionId },
      orderBy: { seq: 'desc' },
      select: { seq: true, content: true },
    });
    let seq = last?.seq ?? 0;
    const current = petition.ketQuaXuLyKhac;
    // The code before this one, still running during a deploy, wrote the column alone: that result comes first
    // (BR-10). Neither its time nor its author is known.
    if (current && !isBlankResult(current) && current !== last?.content)
      await tx.petitionResultEntry.create({
        data: { petitionId, seq: ++seq, content: current, source: 'LEGACY' },
      });

    const enteredTeamId = await unitOfPerson(tx, actorId, [
      petition.processingTeamId,
      petition.assignedTeamId,
    ]);
    const reportedAt = new Date();
    const entry = await tx.petitionResultEntry.create({
      data: {
        petitionId,
        seq: ++seq,
        content,
        source,
        reportedAt,
        enteredById: actorId,
        enteredTeamId,
        requestKey: requestKey ?? null,
      },
    });
    await tx.petition.update({
      where: { id: petitionId },
      data: { ketQuaXuLyKhac: content, ketQuaBaoCaoLuc: reportedAt },
    });
    await this.audit.log(
      {
        userId: actorId ?? undefined,
        action: PETITION_RESULT_AUDIT.ADDED,
        subject: 'Petition',
        subjectId: petitionId,
        metadata: { entryId: entry.id, seq, source, enteredTeamId },
        ipAddress: input.meta?.ipAddress,
        userAgent: input.meta?.userAgent,
      },
      tx,
    );
    return { entry, added: true };
  }

  /** The history, newest first. Whether the person may read the petition is the caller's question. */
  async list(
    petitionId: string,
    {
      cursor,
      limit = PETITION_RESULT_PAGE,
    }: { cursor?: number; limit?: number },
  ) {
    const [rows, total] = await Promise.all([
      this.prisma.petitionResultEntry.findMany({
        where: { petitionId, ...(cursor && { seq: { lt: cursor } }) },
        orderBy: { seq: 'desc' },
        take: limit + 1,
        select: ENTRY_SHAPE,
      }),
      this.prisma.petitionResultEntry.count({ where: { petitionId } }),
    ]);
    const page = rows.slice(0, limit);
    return {
      data: page.map(shown),
      total,
      nextCursor: rows.length > limit ? page[page.length - 1].seq : null,
    };
  }

  /** Somebody reports a result: lock, right, entry, mirror and audit in one transaction. */
  async report(
    petitionId: string,
    input: { content?: string; requestKey?: string },
    actorId: string,
    scope: DataScope | null | undefined,
    meta?: { ipAddress?: string; userAgent?: string },
  ) {
    const { added, ...saved } = await orConflict(CHANGED_BY_ANOTHER, () =>
      this.prisma.$transaction(async (tx) => {
        await takeWriteLocks(tx, { actorId, petitionIds: [petitionId] });
        const petition = await tx.petition.findFirst({
          where: { id: petitionId, deletedAt: null },
          select: {
            enteredById: true,
            assignedTeamId: true,
            processingTeamId: true,
            createdTeamId: true,
          },
        });
        if (!petition)
          throw new PetitionResultError(
            PETITION_RESULT_ERROR.PETITION_NOT_FOUND,
          );
        if (!mayReportResult(petition, scope))
          throw new PetitionResultError(PETITION_RESULT_ERROR.FORBIDDEN);
        const { entry, added } = await this.appendOnce(tx, {
          petitionId,
          content: input.content ?? '',
          source: 'POPUP',
          actorId,
          requestKey: input.requestKey,
          meta,
        });
        return {
          added,
          data: shown(
            await tx.petitionResultEntry.findUniqueOrThrow({
              where: { id: entry.id },
              select: ENTRY_SHAPE,
            }),
          ),
          petition: await tx.petition.findUniqueOrThrow({
            where: { id: petitionId },
            select: {
              id: true,
              ketQuaXuLyKhac: true,
              ketQuaBaoCaoLuc: true,
              updatedAt: true,
            },
          }),
        };
      }),
    );
    if (added) this.announce(saved.data.id);
    return saved;
  }
}
