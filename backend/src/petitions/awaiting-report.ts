import type { Prisma, PrismaClient } from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import { TRANG_THAI_KET_THUC } from '../common/trang-thai/trang-thai-ket-thuc';

/** No processing result yet. The text decides, so a result from before the history counts as one. */
export const NOT_REPORTED: Prisma.PetitionWhereInput = {
  OR: [{ ketQuaXuLyKhac: null }, { ketQuaXuLyKhac: '' }],
};

/**
 * The petitions that wait for a report of the person's own units: given to one of them to process, not finished, nothing
 * reported (BH-25). Without a precise scope (an administrator) there is no "own unit": those given to any unit.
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
  return {
    processingTeamId: units
      ? { in: units.map((unit) => unit.teamId) }
      : { not: null },
    status: { notIn: [...TRANG_THAI_KET_THUC.petition] },
    ...NOT_REPORTED,
  };
}
