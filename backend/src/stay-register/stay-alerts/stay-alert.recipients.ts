import type { StayRegisterKind } from '@prisma/client';
import { enforcement } from '../../authz/enforcement';
import { readersOf } from '../../authz/record-readers';
import type { PrismaService } from '../../prisma/prisma.service';
import { stayCasePolicy } from '../stay-case-mask';
import { registerSubjectOf, stayReadWhere } from '../stay-entry-query.service';
import type { StayAlertDb, StayAlertItem } from './stay-alert.calculator';

/**
 * Who is told about the bells of the suspension register, and in how many notices (SPEC L9.2, L9.4, BR-11, BR-18,
 * BR-37, BR-38, F11; AC-51, AC-104, AC-105, AC-111).
 *
 * The people of an entry are its custody officer and the members marked leader (`UserTeam.isLeader`) of its custody
 * team, exactly that team. The officer is left out when the entry is "Chưa gán cán bộ" or the officer's account is
 * locked: the leaders are told alone (BR-37, E-06). A locked account is never told.
 *
 * Each of them is then checked NOW, at the time the notice is made, not when they were chosen:
 * - `readersOf` (in memory): they hold `read` of the register and the entry is within its reach;
 * - `stayReadWhere`, THE read policy of the registers, run in the pass's own transaction: the same check plus the record
 *   the entry is linked to (a restricted case, an incident out of reach). Whoever cannot open the entry from the
 *   register is not told of it (F11).
 * The policy is built once per person for the whole batch (it reloads the person each time it is built) and applied
 * with one query per person and chunk of entries.
 *
 * A third check, the field policy of the case (BR-18): a bell says the level of the limitation, and the level says the date.
 * Whoever may not read the limitation of the case the entry copies it from (`stayCaseMask`, cell `limitationEndsOn`) is not
 * told, however much of the entry they may open: telling them would be a read path around the mask.
 *
 * Inactive people are left out BEFORE the policy is built: it refuses them (403). One locked between that read and the
 * policy makes the pass fail and be taken back whole; the next pass leaves them out.
 *
 * When the permission configuration cannot be trusted (`AUTHZ_UNAVAILABLE`) the error is THROWN, before anybody is
 * filtered: `readersOf` would swallow it and answer "nobody", and a pass that committed on that answer would have
 * raised the level generations with nobody told, losing those bells for good. Thrown, the whole pass is taken back
 * and the next one tells them.
 */

/** More entries than this for one recipient in one pass: one summary notice instead of one each (L9.4, BR-38). */
export const STAY_ALERT_DIGEST_ABOVE = 5;

/** Entry ids per query, well under the bind-parameter limit of the driver. */
export const RECIPIENT_QUERY_CHUNK = 5000;

/**
 * What to tell one person: one entry's bell, or a summary of the entries of the pass.
 *
 * NOTE for the text of the summary (Task 81, Task 82): its items are not all level changes. A repeat of "Đã hết thời
 * hiệu" (`repeatSequence > 0`) counts towards the threshold too, so the text must not say every item "đổi mức": name
 * the changes and the repeats apart (e.g. "N bản ghi đổi mức cảnh báo, M bản ghi vẫn đã hết thời hiệu"), or use a
 * wording true of both (docs/decisions.md).
 */
export type StayAlertNotice =
  | { kind: 'LEVEL'; recipientId: string; item: StayAlertItem }
  | { kind: 'DIGEST'; recipientId: string; items: StayAlertItem[] };

interface RecipientEntry {
  id: string;
  register: StayRegisterKind;
  caseId: string | null;
  assignedTeamId: string | null;
  custodyOfficerId: string | null;
  officerUnassigned: boolean;
  custodyOfficer: { isActive: boolean } | null;
}

function chunks<T>(values: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let start = 0; start < values.length; start += RECIPIENT_QUERY_CHUNK) {
    out.push(values.slice(start, start + RECIPIENT_QUERY_CHUNK));
  }
  return out;
}

async function readEntries(
  db: StayAlertDb,
  entryIds: readonly string[],
): Promise<RecipientEntry[]> {
  const entries: RecipientEntry[] = [];
  for (const chunk of chunks(entryIds)) {
    entries.push(
      ...(await db.stayEntry.findMany({
        where: { id: { in: chunk } },
        select: {
          id: true,
          register: true,
          caseId: true,
          assignedTeamId: true,
          custodyOfficerId: true,
          officerUnassigned: true,
          custodyOfficer: { select: { isActive: true } },
        },
      })),
    );
  }
  return entries;
}

/**
 * Whether bells of the register can be addressed now (call it BEFORE the calculator: a pass run while this is false
 * would consume the levels with nobody told).
 * - permissions by team ENFORCED: true;
 * - not enforced (no enforcement registered, or its mode is not ENFORCE): false, nobody may be told about an entry of a
 *   register (`readersOf`: a register has no recipients rule from before permissions by team);
 * - it cannot be told (`AUTHZ_UNAVAILABLE`): THROWS, so that the caller's transaction is taken back.
 */
export function stayAlertsAddressable(register: StayRegisterKind): boolean {
  const current = enforcement();
  if (!current) return false;
  return current.holdersOf(`read:${registerSubjectOf(register)}`) !== undefined;
}

/** The active members marked leader of each of these teams. */
async function leadersOf(
  db: StayAlertDb,
  teamIds: readonly string[],
): Promise<Map<string, string[]>> {
  const leaders = new Map<string, string[]>();
  if (teamIds.length === 0) return leaders;
  const rows = await db.userTeam.findMany({
    where: {
      teamId: { in: [...teamIds] },
      isLeader: true,
      user: { isActive: true },
    },
    select: { teamId: true, userId: true },
    orderBy: { userId: 'asc' },
  });
  for (const row of rows) {
    const team = leaders.get(row.teamId);
    if (team) team.push(row.userId);
    else leaders.set(row.teamId, [row.userId]);
  }
  return leaders;
}

/** The people of an entry before the read check: its active officer, if it has one, and the leaders of its team. */
function chosenFor(
  entry: RecipientEntry,
  leaders: ReadonlyMap<string, readonly string[]>,
): string[] {
  const people = new Set<string>();
  if (
    !entry.officerUnassigned &&
    entry.custodyOfficerId &&
    entry.custodyOfficer?.isActive
  ) {
    people.add(entry.custodyOfficerId);
  }
  for (const leader of entry.assignedTeamId
    ? (leaders.get(entry.assignedTeamId) ?? [])
    : []) {
    people.add(leader);
  }
  return [...people];
}

/**
 * The people to tell about each of these entries, checked now (see above). Every entry asked about is a key of the
 * result, with no one when nobody may be told; an id that is not an entry is not.
 */
export async function stayAlertRecipients(
  prisma: PrismaService,
  db: StayAlertDb,
  entryIds: readonly string[],
): Promise<Map<string, string[]>> {
  const recipients = new Map<string, string[]>();
  if (entryIds.length === 0) return recipients;
  const entries = await readEntries(db, entryIds);
  for (const register of new Set(entries.map((entry) => entry.register))) {
    if (!stayAlertsAddressable(register)) {
      for (const entry of entries) recipients.set(entry.id, []);
      return recipients;
    }
  }
  const caseOf = new Map(entries.map((entry) => [entry.id, entry.caseId]));
  const leaders = await leadersOf(db, [
    ...new Set(
      entries.flatMap((entry) =>
        entry.assignedTeamId ? [entry.assignedTeamId] : [],
      ),
    ),
  ]);

  /** Per person and register, the entries that passed `readersOf` and still need the read policy. */
  const toCheck = new Map<
    string,
    { register: StayRegisterKind; userId: string; entryIds: string[] }
  >();
  for (const entry of entries) {
    recipients.set(entry.id, []);
    const readers = readersOf(
      chosenFor(entry, leaders),
      registerSubjectOf(entry.register),
      { assignedTeamId: entry.assignedTeamId, ownerId: entry.custodyOfficerId },
    );
    for (const userId of readers) {
      const key = `${entry.register}:${userId}`;
      const pending = toCheck.get(key) ?? {
        register: entry.register,
        userId,
        entryIds: [],
      };
      pending.entryIds.push(entry.id);
      toCheck.set(key, pending);
    }
  }

  for (const { register, userId, entryIds: candidates } of toCheck.values()) {
    const policy = await stayReadWhere(prisma, { id: userId }, register, db);
    for (const chunk of chunks(candidates)) {
      const readable = await db.stayEntry.findMany({
        where: { AND: [policy, { id: { in: chunk } }] },
        select: { id: true },
      });
      const mask = await stayCasePolicy(prisma, userId, register, db).maskOf(
        readable.map(({ id }) => caseOf.get(id) ?? null),
      );
      for (const { id } of readable) {
        if (mask.hides(caseOf.get(id) ?? null, 'limitationEndsOn')) continue;
        recipients.get(id)!.push(userId);
      }
    }
  }
  return recipients;
}

/**
 * The notices of a pass: for each recipient, one per entry when the pass has at most `STAY_ALERT_DIGEST_ABOVE` of their
 * entries, else ONE summary naming them all. Counted per recipient: a leader of 300 entries gets a summary while the
 * officer of 3 of them gets 3 bells. Every item to tell counts, a repeat of "Đã hết thời hiệu" too: 300 entries that
 * expired together repeat together, and must not come back as 300 bells a week later.
 *
 * Ordered by recipient, then as the items were given.
 */
export function composeStayAlertNotices(
  items: readonly StayAlertItem[],
  recipients: ReadonlyMap<string, readonly string[]>,
): StayAlertNotice[] {
  const byRecipient = new Map<string, StayAlertItem[]>();
  for (const item of items) {
    for (const recipientId of recipients.get(item.entryId) ?? []) {
      const told = byRecipient.get(recipientId);
      if (told) told.push(item);
      else byRecipient.set(recipientId, [item]);
    }
  }
  const notices: StayAlertNotice[] = [];
  for (const recipientId of [...byRecipient.keys()].sort()) {
    const told = byRecipient.get(recipientId)!;
    const entries = new Set(told.map((item) => item.entryId));
    if (entries.size > STAY_ALERT_DIGEST_ABOVE) {
      notices.push({ kind: 'DIGEST', recipientId, items: told });
    } else {
      for (const item of told)
        notices.push({ kind: 'LEVEL', recipientId, item });
    }
  }
  return notices;
}

/** The notices for the items of one pass, with their recipients checked in `db` (the pass's transaction). */
export async function stayAlertNotices(
  prisma: PrismaService,
  db: StayAlertDb,
  items: readonly StayAlertItem[],
): Promise<StayAlertNotice[]> {
  if (items.length === 0) return [];
  const recipients = await stayAlertRecipients(prisma, db, [
    ...new Set(items.map((item) => item.entryId)),
  ]);
  return composeStayAlertNotices(items, recipients);
}
