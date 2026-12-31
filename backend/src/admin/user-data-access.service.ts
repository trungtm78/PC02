import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { ROLE_NAMES } from '../common/constants/role.constants';
import { PrismaService } from '../prisma/prisma.service';
import { guardCaseAuthority } from './case-authority.guard';
import type { SaveUserDataAccessDto } from './dto/save-user-data-access.dto';

type Tx = Prisma.TransactionClient;

export const DATA_ACCESS_ERROR = {
  USER_NOT_FOUND: 'DATA_ACCESS_USER_NOT_FOUND',
  ADMIN_TARGET: 'DATA_ACCESS_ADMIN_TARGET',
  UNIT_NOT_ALLOWED: 'DATA_ACCESS_UNIT_NOT_ALLOWED',
  CONFLICT: 'DATA_ACCESS_CONFLICT',
} as const;

export interface UserDataAccess {
  user: { id: string; name: string; isAdmin: boolean };
  /** The units the person belongs to: theirs already, never granted. */
  ownUnits: { id: string; name: string }[];
  /** Every unit access can be given to, with what the person has now. Empty for an administrator. */
  units: { id: string; name: string; view: boolean; update: boolean }[];
  /** Fingerprint of the grants stored now: sent back when saving. */
  version: string;
}

interface GrantRow {
  id: string;
  teamId: string;
  accessLevel: 'READ' | 'WRITE';
  expiresAt: Date | null;
}

/** How many units one person may see and update besides their own. Updating includes seeing. */
export interface DataAccessHolder {
  userId: string;
  view: number;
  update: number;
}

const versionOf = (rows: readonly GrantRow[]): string =>
  createHash('sha256')
    .update(
      rows
        .map(
          (r) =>
            `${r.teamId}|${r.accessLevel}|${r.expiresAt?.toISOString() ?? ''}`,
        )
        .sort()
        .join('\n'),
    )
    .digest('hex');

const personOf = async (db: Tx, userId: string) => {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      firstName: true,
      lastName: true,
      role: { select: { name: true } },
      userTeams: { select: { team: { select: { id: true, name: true } } } },
    },
  });
  if (!user)
    throw new NotFoundException({ code: DATA_ACCESS_ERROR.USER_NOT_FOUND });
  return user;
};

/** The units access can be given to: active, not a ward unit, not the root, not one the person belongs to (BR-16). */
const grantableUnits = (db: Tx, userId: string) =>
  db.team.findMany({
    where: {
      status: 'ACTIVE',
      wardId: null,
      parentId: { not: null },
      members: { none: { userId } },
    },
    select: { id: true, name: true },
    orderBy: [{ order: 'asc' }, { name: 'asc' }],
  });

/**
 * Refuses a grant BR-16 forbids: to an administrator (who sees everything), or on a unit that is not listed. Asked by
 * BOTH ways of granting, inside the transaction that writes, after the grantee's row is locked.
 */
export async function assertGrantable(
  tx: Tx,
  granteeId: string,
  teamIds: readonly string[],
): Promise<void> {
  const person = await personOf(tx, granteeId);
  if (person.role.name === ROLE_NAMES.ADMIN)
    throw new BadRequestException({ code: DATA_ACCESS_ERROR.ADMIN_TARGET });
  const allowed = new Set(
    (await grantableUnits(tx, granteeId)).map((team) => team.id),
  );
  const refused = teamIds.filter((id) => !allowed.has(id));
  if (refused.length > 0)
    throw new BadRequestException({
      code: DATA_ACCESS_ERROR.UNIT_NOT_ALLOWED,
      details: refused.map((id) => ({ id })),
    });
}

/** "Quyền quản lý dữ liệu": the units a person may see or update besides their own, read and saved as one set. */
@Injectable()
export class UserDataAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Everybody who holds access to other units now, and over how many: the mark in the list of people. */
  async holders(): Promise<DataAccessHolder[]> {
    const rows = await this.prisma.dataAccessGrant.findMany({
      where: {
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        // An administrator sees everything: what is left from before says nothing about them.
        grantee: { role: { name: { not: ROLE_NAMES.ADMIN } } },
        // Units that no longer count give nothing (the engine skips them).
        team: { status: 'ACTIVE' },
      },
      select: { granteeId: true, teamId: true, accessLevel: true },
    });
    const byPerson = new Map<
      string,
      { view: Set<string>; update: Set<string> }
    >();
    for (const row of rows) {
      const held = byPerson.get(row.granteeId) ?? {
        view: new Set<string>(),
        update: new Set<string>(),
      };
      byPerson.set(row.granteeId, held);
      held.view.add(row.teamId);
      if (row.accessLevel === 'WRITE') held.update.add(row.teamId);
    }
    return [...byPerson].map(([userId, held]) => ({
      userId,
      view: held.view.size,
      update: held.update.size,
    }));
  }

  async read(userId: string, db: Tx = this.prisma): Promise<UserDataAccess> {
    const person = await personOf(db, userId);
    const isAdmin = person.role.name === ROLE_NAMES.ADMIN;
    const rows = await this.rowsOf(db, userId);
    const now = Date.now();
    const live = rows.filter(
      (r) => r.expiresAt === null || r.expiresAt.getTime() > now,
    );
    const updates = new Set(
      live.filter((r) => r.accessLevel === 'WRITE').map((r) => r.teamId),
    );
    const views = new Set(live.map((r) => r.teamId));
    const units = isAdmin ? [] : await grantableUnits(db, userId);
    return {
      user: {
        id: person.id,
        name:
          [person.lastName, person.firstName].filter(Boolean).join(' ') ||
          person.username,
        isAdmin,
      },
      ownUnits: person.userTeams.map(({ team }) => team),
      units: units.map((unit) => ({
        ...unit,
        view: views.has(unit.id),
        update: updates.has(unit.id),
      })),
      version: versionOf(rows),
    };
  }

  /**
   * Replaces the whole set (BR-17). The grantee's row is locked first, by the same guard the row-by-row API uses, so
   * two administrators, or the two APIs, take turns; what the second one read is then no longer what is stored, and
   * its save is refused. READ COMMITTED on purpose: the grants are read AFTER the wait, not as they were before it.
   */
  async save(
    userId: string,
    dto: SaveUserDataAccessDto,
    actorId: string,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ): Promise<UserDataAccess> {
    const update = [...new Set(dto.update)];
    const view = [...new Set([...dto.view, ...update])];
    return this.prisma.$transaction(
      async (tx) => {
        await guardCaseAuthority(tx, actorId, { targetUserId: userId });
        const rows = await this.rowsOf(tx, userId);
        if (versionOf(rows) !== dto.version)
          throw new ConflictException({ code: DATA_ACCESS_ERROR.CONFLICT });
        await assertGrantable(tx, userId, view);

        const now = Date.now();
        const wanted = new Map<string, 'READ' | 'WRITE'>(
          view.map((id) => [id, update.includes(id) ? 'WRITE' : 'READ']),
        );
        // A grant that says exactly what is wanted stays as it is (who gave it, until when); an expired one does not.
        const kept = rows.filter(
          (r) =>
            wanted.get(r.teamId) === r.accessLevel &&
            (r.expiresAt === null || r.expiresAt.getTime() > now),
        );
        const keptTeams = new Set(kept.map((r) => r.teamId));
        const added = view.filter((id) => !keptTeams.has(id));
        // The rule for accounts with business authority is asked of each unit newly given, as the other API does.
        for (const destinationTeamId of added)
          await guardCaseAuthority(tx, actorId, {
            targetUserId: userId,
            destinationTeamId,
          });
        await tx.dataAccessGrant.deleteMany({
          where: {
            granteeId: userId,
            id: { notIn: kept.map((r) => r.id) },
          },
        });
        await tx.dataAccessGrant.createMany({
          data: added.map((teamId) => ({
            granteeId: userId,
            teamId,
            accessLevel: wanted.get(teamId)!,
            grantedById: actorId,
          })),
        });
        await this.audit.log(
          {
            userId: actorId,
            action: 'USER_DATA_ACCESS_SAVED',
            subject: 'User',
            subjectId: userId,
            metadata: {
              before: this.setOf(rows),
              after: { view: [...view].sort(), update: [...update].sort() },
            },
            ...meta,
          },
          tx,
        );
        return this.read(userId, tx);
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
  }

  private rowsOf(db: Tx, userId: string): Promise<GrantRow[]> {
    return db.dataAccessGrant.findMany({
      where: { granteeId: userId },
      select: { id: true, teamId: true, accessLevel: true, expiresAt: true },
    });
  }

  private setOf(rows: readonly GrantRow[]) {
    return {
      view: [...new Set(rows.map((r) => r.teamId))].sort(),
      update: rows
        .filter((r) => r.accessLevel === 'WRITE')
        .map((r) => r.teamId)
        .sort(),
    };
  }
}
