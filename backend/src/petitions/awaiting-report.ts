import type { Prisma, PrismaClient } from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import { TRANG_THAI_KET_THUC } from '../common/trang-thai/trang-thai-ket-thuc';

/** No processing result yet. The text decides, so a result from before the history counts as one. */
export const NOT_REPORTED: Prisma.PetitionWhereInput = {
  OR: [{ ketQuaXuLyKhac: null }, { ketQuaXuLyKhac: '' }],
};

/**
 * Given to this unit, which has not reported yet: there is no result at all, or every report is another unit's, as when
 * the petition was moved here (BH-61). A report without a unit (from before the history, or brought by the import) does
 * not say whose it is: it counts, so that nobody is asked again for what may be theirs.
 */
const owedBy = (
  teamId: string,
  reporters: readonly string[],
): Prisma.PetitionWhereInput => ({
  processingTeamId: teamId,
  OR: [
    NOT_REPORTED,
    {
      resultEntries: {
        some: {},
        none: {
          OR: [
            { enteredTeamId: { in: [...reporters] } },
            { enteredTeamId: null },
          ],
        },
      },
    },
  ],
});

/**
 * The unit and every unit merged into it, however many merges ago. A merge moves the petitions to the target and leaves
 * each report under the unit it was made by (SPEC BR-26), so what those units reported is the target's (BH-149). An
 * undone merge no longer counts.
 */
async function withMergedUnits(
  db: Pick<PrismaClient, 'teamMergeOperation'>,
  teamId: string,
): Promise<string[]> {
  const units = new Set([teamId]);
  for (let latest = [teamId]; latest.length > 0; ) {
    const merges = await db.teamMergeOperation.findMany({
      where: { targetTeamId: { in: latest }, status: 'APPLIED' },
      select: { sourceTeamId: true },
    });
    latest = merges
      .map((merge) => merge.sourceTeamId)
      .filter((source) => !units.has(source));
    latest.forEach((source) => units.add(source));
  }
  return [...units];
}

/**
 * The petitions that wait for a report of the person's own units: given to one of them to process, not finished, not
 * reported on by that unit (BH-25). Without a precise scope (an administrator) there is no "own unit": those given to any unit.
 */
export async function awaitingReport(
  db: Pick<PrismaClient, 'userTeam' | 'teamMergeOperation'>,
  scope: DataScope | null | undefined,
): Promise<Prisma.PetitionWhereInput> {
  const userId = scope?.precise?.userId;
  const units =
    userId &&
    (await db.userTeam.findMany({
      where: { userId, team: { isActive: true } },
      select: { teamId: true },
    }));
  const status = { notIn: [...TRANG_THAI_KET_THUC.petition] };
  if (!units)
    return { status, processingTeamId: { not: null }, ...NOT_REPORTED };
  // Somebody of no unit owes nothing. An empty OR inside the AND of a list would be read as "no condition".
  if (units.length === 0) return { id: { in: [] } };
  return {
    status,
    OR: await Promise.all(
      units.map(async ({ teamId }) =>
        owedBy(teamId, await withMergedUnits(db, teamId)),
      ),
    ),
  };
}
