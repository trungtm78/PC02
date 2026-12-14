import { StayLimitationMode, type StayRegisterKind } from '@prisma/client';
import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { stayCaseMask } from './stay-case-mask';
import { stayReadWhere, type StayReader } from './stay-entry-query.service';
import type { PreviousManualLimitation } from './stay-limitation.service';

/** The two ways a dialog names the record it is opened on: an incident or a case, never both. */
export type StayRecordQuery = { incidentId?: string; caseId?: string };

/** The record of a query: exactly one of the two ids (`400` for none or both). */
export function recordOfQuery(query: StayRecordQuery): {
  incidentId: string | null;
  caseId: string | null;
} {
  const incidentId = query.incidentId ?? null;
  const caseId = query.caseId ?? null;
  if ((incidentId === null) === (caseId === null))
    throw new BadRequestException(
      'Exactly one of incidentId and caseId is required',
    );
  return { incidentId, caseId };
}

const SET_BY_HAND: ReadonlySet<StayLimitationMode> = new Set([
  StayLimitationMode.MANUAL,
  StayLimitationMode.NOT_APPLICABLE,
]);

/**
 * The limitation set by hand the time before, for the dialog that suspends a record AGAIN (AC-123, BR-34): the dialog
 * only SUGGESTS it, the new entry's limitation is computed by the rule. Read before the new entry exists, so "the time
 * before" is the latest entry of the record in that register, whatever its status; an earlier one is not offered when a
 * later one was computed by the rule.
 *
 * Told only to who may read that entry (the read policy of the register, BR-18) AND the limitation of its case (the
 * field policy hides the date, and the reason that explains it, from some people). Nothing is said otherwise: `null`
 * is also what a first suspension, and an entry computed by the rule, get, so it never tells a hidden one from none.
 */
export async function previousManualLimitationFor(
  prisma: PrismaService,
  reader: StayReader,
  register: StayRegisterKind,
  record: { incidentId: string | null; caseId: string | null },
): Promise<PreviousManualLimitation | null> {
  const latest = await prisma.stayEntry.findFirst({
    where: {
      register,
      ...(record.incidentId !== null
        ? { incidentId: record.incidentId }
        : { caseId: record.caseId }),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      code: true,
      caseId: true,
      limitationEndsOn: true,
      limitationMode: true,
      limitationAdjustReason: true,
    },
  });
  if (!latest || !SET_BY_HAND.has(latest.limitationMode)) return null;
  const readable = await prisma.stayEntry.findFirst({
    where: {
      AND: [{ id: latest.id }, await stayReadWhere(prisma, reader, register)],
    },
    select: { id: true },
  });
  if (!readable) return null;
  const mask = await stayCaseMask(prisma, reader.id, register, [latest.caseId]);
  if (mask.hides(latest.caseId, 'limitationEndsOn')) return null;
  return {
    entryId: latest.id,
    code: latest.code,
    endsOn: latest.limitationEndsOn?.toISOString().slice(0, 10) ?? null,
    mode: latest.limitationMode as PreviousManualLimitation['mode'],
    reason: latest.limitationAdjustReason,
  };
}
