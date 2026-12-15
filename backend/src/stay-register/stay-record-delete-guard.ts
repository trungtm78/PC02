import { StayEntryStatus, StayRecordKind, type Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { stayReadWhere } from './stay-entry-query.service';
import { StayRuleError } from './stay-errors';
import { STAY_ERROR } from './stay-register.codes';

/** The entry in force of a record, as far as the person asking may be told about it. */
export interface ActiveEntryOfRecord {
  entryId: string;
  code: string;
}

type Client = Pick<PrismaService, 'stayEntry'>;

/**
 * The words of a bulk delete that skips a record for this reason (the single delete answers with the code, which the
 * screen words). WIRE FORMAT: shown to the person as the reason of the skipped row.
 */
export const RECORD_HAS_ACTIVE_ENTRY_SKIP_MESSAGE =
  'Hồ sơ đang có bản ghi "Đang hiệu lực" trong Sổ Tạm đình chỉ / Đình chỉ nên không xoá được';

/**
 * The ACTIVE entry of each incident or case of `recordIds` in either register, when the person may read that register's
 * entry (BR-18, BR-36). A record with no such entry is absent from the answer; one whose entry the person may not read is
 * `null` (they are told that the record is in a register, not which entry); else the entry to lead them to. One read for
 * the entries, one more per register for the read policy of those found.
 */
export async function activeEntriesOfRecords(
  prisma: PrismaService,
  client: Client,
  recordKind: StayRecordKind,
  recordIds: readonly string[],
  actorId: string,
): Promise<Map<string, ActiveEntryOfRecord | null>> {
  const found = new Map<string, ActiveEntryOfRecord | null>();
  if (recordIds.length === 0) return found;
  const isIncident = recordKind === StayRecordKind.INCIDENT;
  const entries = await client.stayEntry.findMany({
    where: {
      status: StayEntryStatus.ACTIVE,
      ...(isIncident
        ? { incidentId: { in: [...recordIds] } }
        : { caseId: { in: [...recordIds] } }),
    },
    select: {
      id: true,
      code: true,
      register: true,
      incidentId: true,
      caseId: true,
    },
  });
  const readable = new Map<string, Prisma.StayEntryWhereInput>();
  for (const entry of entries) {
    if (!readable.has(entry.register))
      readable.set(
        entry.register,
        await stayReadWhere(prisma, { id: actorId }, entry.register),
      );
  }
  for (const entry of entries) {
    const recordId = (isIncident ? entry.incidentId : entry.caseId)!;
    const may =
      (await client.stayEntry.count({
        where: { AND: [{ id: entry.id }, readable.get(entry.register)!] },
      })) > 0;
    // A record has at most one entry in force per register; the first the person may read is the one they are led to.
    if (may) found.set(recordId, { entryId: entry.id, code: entry.code });
    else if (!found.has(recordId)) found.set(recordId, null);
  }
  return found;
}

/** The same for one record: `undefined` when it has no entry in force. */
export async function activeEntryOfRecord(
  prisma: PrismaService,
  client: Client,
  recordKind: StayRecordKind,
  recordId: string,
  actorId: string,
): Promise<ActiveEntryOfRecord | null | undefined> {
  return (
    await activeEntriesOfRecords(
      prisma,
      client,
      recordKind,
      [recordId],
      actorId,
    )
  ).get(recordId);
}

/**
 * A record that has an entry in force in a stay register is not deleted, whatever its own status says (BR-36, AC-103): the
 * entry would be left pointing at nothing. Refused with the entry to open when the person may read it; without the link
 * when they may not (they learn that the record is in a register, not what is in it). The soft-delete of a record has its
 * own rule, "only in Tiếp nhận", that this stands before: the answer names the entry rather than the status.
 */
export async function assertNoActiveStayEntry(
  prisma: PrismaService,
  recordKind: StayRecordKind,
  recordId: string,
  actorId: string,
  client: Client = prisma,
): Promise<void> {
  const active = await activeEntryOfRecord(
    prisma,
    client,
    recordKind,
    recordId,
    actorId,
  );
  if (active === undefined) return;
  throw new StayRuleError(
    STAY_ERROR.RECORD_HAS_ACTIVE_ENTRY,
    ...(active ? [{ entryId: active.entryId, code: active.code }] : []),
  );
}
