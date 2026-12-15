/**
 * The chain "Tạm đình chỉ → Đình chỉ" (BR-33): a discontinuation entry names the suspension entry it continues, and the
 * link is RESTRICT. Its entries are deleted with their data together or not at all (AC-72); the list and the command
 * judge that by what is here.
 */
import type { Prisma, StayEntry } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

/** An entry of a chain, as far as a delete with data asks about it. */
export type StayChainEntry = Pick<
  StayEntry,
  | 'id'
  | 'code'
  | 'register'
  | 'status'
  | 'source'
  | 'previousEntryId'
  | 'everLinked'
  | 'incidentId'
  | 'caseId'
  | 'assignedTeamId'
  | 'custodyOfficerId'
  | 'updatedAt'
>;

const CHAIN_SELECT = {
  id: true,
  code: true,
  register: true,
  status: true,
  source: true,
  previousEntryId: true,
  everLinked: true,
  incidentId: true,
  caseId: true,
  assignedTeamId: true,
  custodyOfficerId: true,
  updatedAt: true,
} satisfies Prisma.StayEntrySelect;

/** The entries that continue one of `continuedIds`, or are one of `previousIds`. */
export type StayChainReader = (
  continuedIds: string[],
  previousIds: string[],
) => Promise<StayChainEntry[]>;

export function chainReader(
  db: Pick<PrismaService, 'stayEntry'>,
): StayChainReader {
  return (continuedIds, previousIds) =>
    db.stayEntry.findMany({
      where: {
        OR: [
          { previousEntryId: { in: continuedIds } },
          { id: { in: previousIds } },
        ],
      },
      select: CHAIN_SELECT,
    });
}

type ChainStart = Pick<StayChainEntry, 'id' | 'previousEntryId'>;

/**
 * For each of `starts`, the OTHER entries of its chain: what it continues and what continues it, step by step. One read
 * a step of the longest chain, however many the starts.
 */
export async function chainPartners(
  starts: readonly ChainStart[],
  linksOf: StayChainReader,
): Promise<Map<string, StayChainEntry[]>> {
  const known = new Map<string, StayChainEntry>();
  let frontier: readonly ChainStart[] = starts;
  while (frontier.length > 0) {
    const found = await linksOf(
      frontier.map((entry) => entry.id),
      frontier.flatMap((entry) => entry.previousEntryId ?? []),
    );
    const fresh = found.filter((entry) => !known.has(entry.id));
    for (const entry of fresh) known.set(entry.id, entry);
    frontier = fresh;
  }
  return new Map(
    starts.map((start) => {
      const members: ChainStart[] = [start];
      const partners: StayChainEntry[] = [];
      // `members` grows while it is walked: each new member brings its own neighbours.
      for (const member of members)
        for (const entry of known.values())
          if (
            !members.some((other) => other.id === entry.id) &&
            (entry.previousEntryId === member.id ||
              entry.id === member.previousEntryId)
          ) {
            members.push(entry);
            partners.push(entry);
          }
      return [start.id, partners];
    }),
  );
}

/** The order the entries of a chain are deleted in: one no other of them still names goes first. */
export function continuationsFirst<Entry extends ChainStart>(
  entries: readonly Entry[],
): Entry[] {
  const rest = [...entries];
  const ordered: Entry[] = [];
  while (rest.length > 0) {
    const free = rest.findIndex(
      (entry) => !rest.some((other) => other.previousEntryId === entry.id),
    );
    ordered.push(...rest.splice(Math.max(free, 0), 1));
  }
  return ordered;
}

/**
 * The entry as the delete rules see it: an entry that points to an incident or a case counts as linked even when its
 * flag was never set (BR-19), so the one refusal `DELETE_EVER_LINKED` serves both.
 */
export function withLinkFlag<
  Entry extends Pick<StayEntry, 'everLinked' | 'incidentId' | 'caseId'>,
>(entry: Entry): Entry {
  return {
    ...entry,
    everLinked: entry.everLinked || Boolean(entry.incidentId ?? entry.caseId),
  };
}
