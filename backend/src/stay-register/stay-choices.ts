import type { StayRegisterKind } from '@prisma/client';
import { withTeams } from '../admin/admin.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import { scopeTeamIds } from '../common/utils/scope-filter.util';
import type { PrismaService } from '../prisma/prisma.service';
import { stayCasePolicy } from './stay-case-mask';
import { unitChoosable } from './stay-entry-command.service';
import { registerSubjectOf, stayReadWhere } from './stay-entry-query.service';

/**
 * What the custody unit and officer of an entry of `register` are chosen from, on the form and in the filter panel.
 * It is a read of its own, under the register's `read`, because the roles of the registers hold neither `read:Team`
 * nor `read:User`: only what a picker shows and groups by travels.
 *
 * Both lists are bounded by the person's READ reach over the register (AC-75): a person who reads their team's tree is
 * not offered another team or its officers.
 *
 * `canCreate` / `canEdit`: whether the person holds `write` / `edit` of the register.
 *
 * `units`: the working teams (a ward police unit is not a custody unit) the person reads by team; all of them for a
 * reach without limit. `writable` marks those within the person's reach of changing entries, by the rule both commands
 * apply (`unitChoosable`); none for a person who may neither add nor change. The filter offers every unit returned,
 * the form the writable ones.
 *
 * `officers`, in the shape of `GET /admin/users` plus `isActive`: the active members of those units, the person
 * themself, and the custody officers of the entries the person can read (by `stayReadWhere`, so a filter never misses
 * the officer of a readable entry, even one whose account is locked: the form offers the active ones; an entry whose
 * case hides the officer from the reader gives none). For a reach without limit, every active account too. Of each
 * officer's teams, only those within the reach are named.
 *
 * `importBatches`: the Excel imports that added or changed at least one entry the person can read, newest first: the
 * box "Lượt nhập" of the filter panel (AC-06). Only the id and the moment travel; who imported which file is the
 * history of imports, for who may import.
 */
/** The imports the filter offers at most: the newest ones. */
const BATCH_CHOICES = 100;

export async function stayChoices(
  db: PrismaService,
  register: StayRegisterKind,
  scope: DataScope | null,
  actorId: string,
  may: { canCreate: boolean; canEdit: boolean },
) {
  const reached = scopeTeamIds(scope, 'read', registerSubjectOf(register));
  const [teams, readable, filter] = await Promise.all([
    db.team.findMany({
      where: {
        status: 'ACTIVE',
        wardId: null,
        ...(reached && { id: { in: reached } }),
      },
      select: { id: true, name: true },
      orderBy: [{ level: 'asc' }, { order: 'asc' }, { name: 'asc' }],
    }),
    stayReadWhere(db, { id: actorId }, register),
    stayCasePolicy(db, actorId, register).filter(),
  ]);
  const members = reached && {
    userTeams: { some: { teamId: { in: teams.map((team) => team.id) } } },
  };
  const users = await db.user.findMany({
    where: {
      OR: [
        { isActive: true, ...members },
        {
          stayEntriesInCustody: {
            some: { AND: [readable, filter.visible(['custodyOfficerId'])] },
          },
        },
        { id: actorId },
      ],
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      username: true,
      isActive: true,
      userTeams: {
        ...(reached && { where: { teamId: { in: reached } } }),
        select: {
          isLeader: true,
          team: { select: { id: true, name: true, wardId: true } },
        },
      },
    },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { username: 'asc' }],
  });
  const changes = may.canCreate || may.canEdit;
  const wrote = {
    action: { in: ['ADDED' as const, 'UPDATED' as const] },
    entry: readable,
  };
  const importBatches = await db.stayImportBatch.findMany({
    where: {
      register,
      kind: 'EXCEL',
      OR: [{ rows: { some: wrote } }, { createdEntries: { some: readable } }],
    },
    select: { id: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: BATCH_CHOICES,
  });
  return {
    importBatches,
    ...may,
    units: teams.map((team) => ({
      ...team,
      writable: changes && unitChoosable(team.id, scope, register),
    })),
    officers: users.map(withTeams),
  };
}
