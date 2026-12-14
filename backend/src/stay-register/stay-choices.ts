import type { StayRegisterKind } from '@prisma/client';
import { withTeams } from '../admin/admin.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import type { PrismaService } from '../prisma/prisma.service';
import { unitChoosable } from './stay-entry-command.service';

/**
 * What the custody unit and officer of an entry of `register` are chosen from, on the form and in the filter panel.
 * It is a read of its own, under the register's `read`, because the roles of the registers hold neither `read:Team`
 * nor `read:User`: only what a picker shows and groups by travels.
 *
 * `units`: the working teams (a ward police unit is not a custody unit). `writable` marks those the person may put an
 * entry in, by the rule the commands apply (`unitChoosable`); none for a person who changes nothing (`changes`).
 * The filter offers every unit, the form the writable ones.
 *
 * `officers`: the active accounts with their teams, in the shape of `GET /admin/users`.
 */
export async function stayChoices(
  db: PrismaService,
  register: StayRegisterKind,
  scope: DataScope | null,
  changes: boolean,
) {
  const [teams, users] = await Promise.all([
    db.team.findMany({
      where: { status: 'ACTIVE', wardId: null },
      select: { id: true, name: true },
      orderBy: [{ level: 'asc' }, { order: 'asc' }, { name: 'asc' }],
    }),
    db.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        username: true,
        userTeams: {
          select: {
            isLeader: true,
            team: { select: { id: true, name: true, wardId: true } },
          },
        },
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { username: 'asc' }],
    }),
  ]);
  return {
    units: teams.map((team) => ({
      ...team,
      writable: changes && unitChoosable(team.id, scope, register),
    })),
    officers: users.map(withTeams),
  };
}
