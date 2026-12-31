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
const owedBy = (teamId: string): Prisma.PetitionWhereInput => ({
  processingTeamId: teamId,
  OR: [
    NOT_REPORTED,
    {
      resultEntries: {
        some: {},
        none: { OR: [{ enteredTeamId: teamId }, { enteredTeamId: null }] },
      },
    },
  ],
});

/**
 * The petitions that wait for a report of the person's own units: given to one of them to process, not finished, not
 * reported on by that unit (BH-25). Without a precise scope (an administrator) there is no "own unit": those given to any unit.
 */
export async function awaitingReport(
  db: Pick<PrismaClient, 'userTeam'>,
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
  return units
    ? { status, OR: units.map((unit) => owedBy(unit.teamId)) }
    : { status, processingTeamId: { not: null }, ...NOT_REPORTED };
}
