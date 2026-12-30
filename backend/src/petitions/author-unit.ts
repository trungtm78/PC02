import type { Prisma } from '@prisma/client';

/** A unit is a team with a parent, or a ward's: the root team "PC02" is none (SPEC BR-01). */
const UNIT_TEAM = {
  isActive: true,
  OR: [{ parentId: { not: null } }, { wardId: { not: null } }],
} satisfies Prisma.TeamWhereInput;

/**
 * The unit a person acts for: their only unit; with several, the first of `preferred` they belong to, otherwise the
 * one they joined first. Null when they belong to none.
 */
export async function unitOfPerson(
  tx: Prisma.TransactionClient,
  userId: string | null | undefined,
  preferred: readonly (string | null | undefined)[] = [],
): Promise<string | null> {
  if (!userId) return null;
  const memberships = await tx.userTeam.findMany({
    where: { userId, team: UNIT_TEAM },
    select: { teamId: true },
    orderBy: [{ joinedAt: 'asc' }, { teamId: 'asc' }],
  });
  const units = memberships.map((m) => m.teamId);
  return preferred.find((id) => !!id && units.includes(id)) ?? units[0] ?? null;
}
