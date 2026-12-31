// AuthService-adjacent imports can pull the 2FA chain (ESM only). Same mock shapes as the other database suites.
jest.mock('otplib', () => ({
  generateSecret: jest.fn().mockReturnValue('JBSWY3DPEHPK3PXP'),
  generateURI: jest
    .fn()
    .mockReturnValue(
      'otpauth://totp/PC02:user@test.com?secret=JBSWY3DPEHPK3PXP&issuer=PC02',
    ),
  verify: jest.fn().mockResolvedValue({ valid: true }),
  generate: jest.fn().mockResolvedValue('123456'),
}));
jest.mock('qrcode', () => ({
  toDataURL: jest.fn().mockResolvedValue('data:image/png;base64,fake'),
}));

import { HttpException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { PERMISSIONS_KEY } from '../auth/decorators/permissions.decorator';
import { AuthzService } from '../authz/authz.service';
import { ROLE_NAMES } from '../common/constants/role.constants';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import {
  ensurePermissions,
  openScratchDatabase,
  type EnsuredPermissions,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import {
  petitionConditions,
  preciseConditions,
} from '../common/utils/precise-scope';
import { conditionsFilter } from '../common/utils/scope-filter.util';
import { recordScope } from '../authz/engine/scope';
import { TeamsService } from '../teams/teams.service';
import { AdminService } from './admin.service';
import {
  DataAccessHoldersController,
  UserDataAccessController,
} from './user-data-access.controller';
import {
  DATA_ACCESS_ERROR,
  UserDataAccessService,
} from './user-data-access.service';

/**
 * "Quyền quản lý dữ liệu" on a real PostgreSQL (SPEC BR-15..BR-17, AC-28..AC-35, AC-61): what may be given, saving the
 * whole set, two administrators at once, and that a person given a unit reaches exactly what a plain member reaches.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

run('access to the data of other units, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let db: PrismaClient;
  let permissions: EnsuredPermissions;
  let access: UserDataAccessService;
  let admin: AdminService;
  let authz: AuthzService;
  let createdAdminRole = false;
  const tag = `uda-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};

  const KEYS = [
    'read:Petition',
    'edit:Petition',
    'reportResult:Petition',
    'read:Incident',
    'edit:Incident',
    'read:Case',
    'edit:Case',
  ];
  const GRANTER_KEYS = ['write:User', 'manage_access:CaseGovernance'];

  const refusal = async (attempt: Promise<unknown>) => {
    try {
      await attempt;
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      const body = error.getResponse() as { code?: string; details?: unknown };
      return {
        status: error.getStatus(),
        code: body.code,
        details: body.details,
      };
    }
    return null;
  };
  const save = async (view: string[], update: string[], version?: string) =>
    access.save(
      id.guest,
      {
        version: version ?? (await access.read(id.guest)).version,
        view: view.map((k) => id[k]),
        update: update.map((k) => id[k]),
      },
      id.boss,
    );
  /** What the suite's units show for the person, by key. */
  const shown = (
    r: Awaited<ReturnType<UserDataAccessService['read']>>,
  ): Record<string, string> =>
    Object.fromEntries(
      r.units
        .filter((u) => u.view || u.update)
        .map((u) => [
          Object.keys(id).find((k) => id[k] === u.id) ?? u.id,
          u.update ? 'update' : 'view',
        ]),
    );

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    db = scratch.db;
    await installTriggerSection(
      scratch.pg,
      '20261114100000_authz_foundation',
      'authz_bump',
    );
    permissions = await ensurePermissions(scratch, [...KEYS, ...GRANTER_KEYS]);
    id.role = (await db.role.create({ data: { name: `${tag}-role` } })).id;
    const existing = await db.role.findUnique({
      where: { name: ROLE_NAMES.ADMIN },
    });
    createdAdminRole = !existing;
    id.adminRole = (
      existing ?? (await db.role.create({ data: { name: ROLE_NAMES.ADMIN } }))
    ).id;
    const ward = await db.team.findFirst({
      where: { wardId: { not: null } },
      select: { wardId: true },
    });
    id.wardOf =
      ward?.wardId ??
      (
        await db.directory.create({
          data: { type: 'WARD', code: `${tag}-w`, name: `${tag} ward` },
        })
      ).id;
    for (const [key, parent, over] of [
      ['root', null, {}],
      ['home', 'root', {}],
      ['d4', 'root', {}],
      ['d1', 'root', {}],
      ['to1', 'd1', {}],
      ['closed', 'root', { status: 'INACTIVE', isActive: false }],
      ['ward', 'root', { wardId: id.wardOf }],
    ] as const)
      id[key] = (
        await db.team.create({
          data: {
            code: `${tag}-${key}`,
            name: `${tag} ${key}`,
            parentId: parent && id[parent],
            ...over,
          },
        })
      ).id;
    for (const [key, team, roleId] of [
      ['boss', null, id.adminRole],
      ['guest', 'home', id.role],
      ['member4', 'd4', id.role],
      ['member1', 'd1', id.role],
      ['kid', 'to1', id.role],
      ['other', 'home', id.role],
    ] as const) {
      id[key] = (
        await db.user.create({
          data: {
            username: `${tag}-${key}`,
            firstName: key,
            lastName: tag,
            passwordHash: 'x',
            roleId,
            isActive: true,
          },
        })
      ).id;
      if (team)
        await db.userTeam.create({
          data: { userId: id[key], teamId: id[team] },
        });
    }
    const template = async (name: string, entries: Record<string, string>) =>
      (
        await db.permissionTemplate.create({
          data: {
            code: `${tag}-${name}`,
            name: `${tag} ${name}`,
            entries: {
              create: Object.entries(entries).map(([key, reach]) => ({
                permissionId: permissions.ids[key],
                reach: reach as never,
              })),
            },
          },
        })
      ).id;
    const processing = await template('processing', {
      'read:Petition': 'TEAM_OWN',
      'reportResult:Petition': 'TEAM_OWN',
      'edit:Petition': 'TEAM_CREATED',
      'read:Incident': 'TEAM_OWN',
      'edit:Incident': 'TEAM_OWN',
      'read:Case': 'TEAM_OWN',
      'edit:Case': 'TEAM_OWN',
    });
    const tree = await template(
      'tree',
      Object.fromEntries(KEYS.map((key) => [key, 'TEAM_TREE'])),
    );
    const nothing = await template('nothing', {});
    for (const [team, memberTemplateId] of [
      ['home', nothing],
      ['d4', processing],
      ['d1', tree],
    ] as const)
      await db.teamPermissionConfig.create({
        data: { teamId: id[team], mode: 'EXPLICIT', memberTemplateId },
      });
    // Every mix of units and people that tells a right answer from a wrong one.
    const units = [null, 'd4', 'd1', 'to1', 'home'] as const;
    const people = ['member4', 'member1', 'kid', 'guest', 'other'] as const;
    const at = (key: string | null) => key && id[key];
    await db.petition.createMany({
      data: units.flatMap((a) =>
        units.flatMap((p) =>
          units.flatMap((c) =>
            people.map((by) => ({
              stt: `${tag}:${a}/${p}/${c}/${by}`,
              receivedDate: new Date('2026-01-05T00:00:00Z'),
              senderName: tag,
              assignedTeamId: at(a),
              processingTeamId: at(p),
              createdTeamId: at(c),
              enteredById: id[by],
            })),
          ),
        ),
      ),
    });
    for (const a of units)
      for (const by of people) {
        await db.incident.create({
          data: {
            code: `${tag}:${a}/${by}`,
            name: tag,
            assignedTeamId: at(a),
            investigatorId: id[by],
          },
        });
        await db.case.create({
          data: {
            name: `${tag}:${a}/${by}`,
            caseProvenance: 'DIRECT_DISCOVERY',
            assignedTeamId: at(a),
            investigatorId: id[by],
          },
        });
      }
    const audit = new AuditService(db as never);
    access = new UserDataAccessService(db as never, audit);
    admin = new AdminService(
      db as never,
      audit,
      new TeamsService(db as never, audit, {} as never),
      {} as never,
    );
    authz = new AuthzService(db as never);
  });

  afterEach(async () => {
    await db.dataAccessGrant.deleteMany({ where: { granteeId: id.guest } });
    await db.team.update({
      where: { id: id.d4 },
      data: { status: 'ACTIVE', isActive: true },
    });
  });

  afterAll(async () => {
    if (!scratch) return;
    authz?.onModuleDestroy();
    const mine = { startsWith: `${tag}:` };
    await db.petition.deleteMany({ where: { stt: mine } });
    await db.incident.deleteMany({ where: { code: mine } });
    await db.case.deleteMany({ where: { name: mine } });
    await db.auditLog.deleteMany({ where: { userId: id.boss } });
    await db.teamPermissionConfig.deleteMany({
      where: { team: { code: { startsWith: tag } } },
    });
    await db.permissionTemplate.deleteMany({
      where: { code: { startsWith: tag } },
    });
    await db.userTeam.deleteMany({
      where: { user: { username: { startsWith: tag } } },
    });
    await db.user.deleteMany({ where: { username: { startsWith: tag } } });
    for (const key of ['to1', 'home', 'd4', 'd1', 'closed', 'ward', 'root'])
      await db.team.delete({ where: { id: id[key] } });
    await db.directory.deleteMany({ where: { code: { startsWith: tag } } });
    await db.rolePermission.deleteMany({
      where: { role: { name: { startsWith: tag } } },
    });
    await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    if (createdAdminRole) await db.role.delete({ where: { id: id.adminRole } });
    await permissions.dropCreated();
    await scratch.close();
  });

  describe('what may be given (AC-31)', () => {
    it('lists active units under the root; not the person’s own, a ward unit, the root or a closed one', async () => {
      const r = await access.read(id.guest);
      expect(r.user).toEqual({
        id: id.guest,
        name: `${tag} guest`,
        isAdmin: false,
      });
      expect(r.ownUnits).toEqual([{ id: id.home, name: `${tag} home` }]);
      const listed = r.units.map((u) => u.id);
      for (const key of ['d4', 'd1', 'to1']) expect(listed).toContain(id[key]);
      for (const key of ['root', 'home', 'closed', 'ward'])
        expect(listed).not.toContain(id[key]);
    });

    it.each(['root', 'home', 'closed', 'ward'])(
      '%s is refused with 400 by both ways of granting, and nothing is written',
      async (key) => {
        const want = {
          status: 400,
          code: DATA_ACCESS_ERROR.UNIT_NOT_ALLOWED,
          details: [{ id: id[key] }],
        };
        expect(await refusal(save(['d4', key], []))).toEqual(want);
        expect(
          await refusal(
            admin.createDataAccessGrant(
              {
                granteeId: id.guest,
                teamId: id[key],
                accessLevel: 'READ',
              } as never,
              id.boss,
            ),
          ),
        ).toEqual(want);
        expect(
          await db.dataAccessGrant.count({ where: { granteeId: id.guest } }),
        ).toBe(0);
      },
    );

    it('a closed unit is a wrong request (400), not a missing authority, also for an account with business authority', async () => {
      const steward = await db.user.create({
        data: {
          username: `${tag}-steward`,
          passwordHash: 'x',
          roleId: id.role,
          isActive: true,
          caseAccessMode: 'REPRESENTATION_ONLY',
        },
      });
      const role = await db.role.create({
        data: {
          name: `${tag}-granter`,
          permissions: {
            create: GRANTER_KEYS.map((key) => ({
              permissionId: permissions.ids[key],
            })),
          },
        },
      });
      const granter = await db.user.create({
        data: {
          username: `${tag}-granter`,
          passwordHash: 'x',
          roleId: role.id,
          isActive: true,
        },
      });
      // The granter leads the steward's unit, so only the unit given decides.
      for (const [userId, isLeader] of [
        [steward.id, false],
        [granter.id, true],
      ] as const)
        await db.userTeam.create({
          data: { userId, teamId: id.home, isLeader },
        });
      const give = (unit: string) =>
        refusal(
          admin.createDataAccessGrant(
            {
              granteeId: steward.id,
              teamId: id[unit],
              accessLevel: 'READ',
            } as never,
            granter.id,
          ),
        );
      expect(await give('closed')).toMatchObject({
        status: 400,
        code: DATA_ACCESS_ERROR.UNIT_NOT_ALLOWED,
      });
      // An open unit the granter has no authority over is still refused for that reason.
      expect(await give('d4')).toMatchObject({ status: 403 });
    });

    it('an administrator is given nothing: they see everything', async () => {
      const r = await access.read(id.boss);
      expect(r.user.isAdmin).toBe(true);
      expect(r.units).toEqual([]);
      const want = { status: 400, code: DATA_ACCESS_ERROR.ADMIN_TARGET };
      expect(
        await refusal(
          access.save(
            id.boss,
            { version: r.version, view: [id.d4], update: [] },
            id.boss,
          ),
        ),
      ).toMatchObject(want);
      expect(
        await refusal(
          admin.createDataAccessGrant(
            {
              granteeId: id.boss,
              teamId: id.d4,
              accessLevel: 'READ',
            } as never,
            id.boss,
          ),
        ),
      ).toMatchObject(want);
    });

    it('somebody who does not exist is 404; both routes ask for write:User', async () => {
      expect(await refusal(access.read('nobody'))).toMatchObject({
        status: 404,
      });
      expect(
        Reflect.getMetadata(PERMISSIONS_KEY, UserDataAccessController),
      ).toEqual([{ action: 'write', subject: 'User' }]);
    });
  });

  describe('saving the whole set (AC-33, AC-34)', () => {
    it('replaces everything at once; updating implies seeing; clearing leaves nothing', async () => {
      expect(shown(await save(['d4', 'to1'], ['d1']))).toEqual({
        d4: 'view',
        to1: 'view',
        d1: 'update',
      });
      expect(shown(await save(['d1'], ['d4']))).toEqual({
        d1: 'view',
        d4: 'update',
      });
      expect(shown(await save([], []))).toEqual({});
      expect(
        await db.dataAccessGrant.count({ where: { granteeId: id.guest } }),
      ).toBe(0);
    });

    it('the list of people says who holds access, and over how many units (BH-28)', async () => {
      expect(
        Reflect.getMetadata(PERMISSIONS_KEY, DataAccessHoldersController),
      ).toEqual([{ action: 'write', subject: 'User' }]);
      const held = async () =>
        (await access.holders()).filter((h) => h.userId === id.guest);
      await save(['d4'], ['d1']);
      expect(await held()).toEqual([{ userId: id.guest, view: 2, update: 1 }]);
      await db.dataAccessGrant.updateMany({
        where: { granteeId: id.guest, teamId: id.d4 },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      expect(await held()).toEqual([{ userId: id.guest, view: 1, update: 1 }]);
      await db.dataAccessGrant.deleteMany({ where: { granteeId: id.guest } });
      expect(await held()).toEqual([]);
    });

    it('a grant left as it was keeps who gave it and until when; an ended one is given anew', async () => {
      const row = (key: string, expiresAt: Date) =>
        db.dataAccessGrant.create({
          data: {
            granteeId: id.guest,
            teamId: id[key],
            accessLevel: 'READ',
            grantedById: id.other,
            expiresAt,
          },
        });
      const later = new Date('2999-01-01T00:00:00Z');
      await row('d4', later);
      await row('d1', new Date('2020-01-01T00:00:00Z'));
      expect(shown(await access.read(id.guest))).toEqual({ d4: 'view' });
      await save(['d4', 'd1'], []);
      const rows = await db.dataAccessGrant.findMany({
        where: { granteeId: id.guest },
      });
      expect(
        Object.fromEntries(
          rows.map((r) => [r.teamId, [r.grantedById, r.expiresAt]]),
        ),
      ).toEqual({ [id.d4]: [id.other, later], [id.d1]: [id.boss, null] });
    });

    it('whoever saves from an older reading is refused, whichever way it changed since', async () => {
      const { version } = await access.read(id.guest);
      await admin.createDataAccessGrant(
        { granteeId: id.guest, teamId: id.d4, accessLevel: 'READ' } as never,
        id.boss,
      );
      expect(await refusal(save(['d1'], [], version))).toMatchObject({
        status: 409,
        code: DATA_ACCESS_ERROR.CONFLICT,
      });
      expect(shown(await access.read(id.guest))).toEqual({ d4: 'view' });
    });

    it('two administrators at the same moment: one is saved, the other is told', async () => {
      const { version } = await access.read(id.guest);
      const both = await Promise.all([
        refusal(save(['d4'], [], version)),
        refusal(save(['d1'], [], version)),
      ]);
      expect(both.filter((r) => r === null)).toHaveLength(1);
      expect(both.filter((r) => r !== null)).toEqual([
        expect.objectContaining({
          status: 409,
          code: DATA_ACCESS_ERROR.CONFLICT,
        }),
      ]);
      expect(Object.keys(shown(await access.read(id.guest)))).toHaveLength(1);
    });

    it('one audit line per save, with the ids of the units and no name', async () => {
      const before = await db.auditLog.count({
        where: { action: 'USER_DATA_ACCESS_SAVED', subjectId: id.guest },
      });
      await save(['d1'], ['d4']);
      const lines = await db.auditLog.findMany({
        where: { action: 'USER_DATA_ACCESS_SAVED', subjectId: id.guest },
        orderBy: { createdAt: 'desc' },
      });
      expect(lines).toHaveLength(before + 1);
      expect(lines[0]).toMatchObject({
        userId: id.boss,
        metadata: {
          before: { view: [], update: [] },
          after: { view: [id.d1, id.d4].sort(), update: [id.d4] },
        },
      });
      expect(JSON.stringify(lines[0].metadata)).not.toContain(tag);
    });
  });

  describe('what it gives: exactly a plain member (AC-28..AC-30, AC-61)', () => {
    const SUBJECTS = [
      ['Petition', 'petition', 'stt'],
      ['Incident', 'incident', 'code'],
      ['Case', 'case', 'name'],
    ] as const;
    /** The rows of the suite a permission of the person reaches, run by the database. */
    const reached = async (who: string, permission: string) => {
      const snapshot = await authz.snapshot();
      const effective = authz.effectiveIn(snapshot, id[who]);
      const [action, subject] = permission.split(':');
      const [, model, label] = SUBJECTS.find(([s]) => s === subject)!;
      const scope = recordScope(
        snapshot.org,
        effective,
        permission,
        action === 'read' ? 'read' : 'write',
      );
      const where = conditionsFilter(
        scope.all
          ? null
          : subject === 'Petition'
            ? petitionConditions(scope, id[who])
            : preciseConditions(scope, id[who], 'investigatorId'),
      );
      const rows = await (
        db[model] as unknown as {
          findMany(args: unknown): Promise<Record<string, string>[]>;
        }
      ).findMany({
        where: {
          AND: [{ [label]: { startsWith: `${tag}:` } }, where ?? {}],
        },
        select: { [label]: true },
      });
      return rows.map((r) => r[label].slice(tag.length + 1)).sort();
    };
    const ownerOf = (label: string) => label.slice(label.lastIndexOf('/') + 1);
    const unitsOf = (label: string) => label.split('/').slice(0, -1);
    /** Rows a member reaches only because they are the member's OWN: no unit that counts for the permission is d4. */
    const onlyTheirs = (permission: string) => (label: string) => {
      const units = unitsOf(label);
      const counts = permission === 'edit:Petition' ? [units[2]] : units;
      return ownerOf(label) === 'member4' && !counts.includes('d4');
    };

    it('a unit that only reports results, given to update: the same rows as its member for every permission', async () => {
      await save([], ['d4']);
      for (const permission of KEYS) {
        const member = await reached('member4', permission);
        const guest = await reached('guest', permission);
        expect(guest.length).toBeGreaterThan(0);
        expect(guest).toEqual(
          member.filter((label) => !onlyTheirs(permission)(label)),
        );
      }
      // Changing goes to what was entered for the unit, reporting to everything of the unit (AC-29).
      const edits = await reached('guest', 'edit:Petition');
      expect(edits.every((label) => unitsOf(label)[2] === 'd4')).toBe(true);
      expect(await reached('guest', 'reportResult:Petition')).toEqual(
        await reached('guest', 'read:Petition'),
      );
    });

    it('given to view: seeing alone', async () => {
      await save(['d4'], []);
      const effective = await authz.effective(id.guest);
      expect(effective.keys).toEqual([
        'read:Case',
        'read:Incident',
        'read:Petition',
      ]);
      expect(await reached('guest', 'reportResult:Petition')).toEqual([]);
    });

    it('a unit that reaches its tree: the units under it and its people, never a record without a unit', async () => {
      await save([], ['d1']);
      for (const permission of [
        'read:Petition',
        'read:Incident',
        'read:Case',
      ]) {
        const member = await reached('member1', permission);
        const guest = await reached('guest', permission);
        // A petition is reached by its units alone (BR-03): the member's own elsewhere are not lent.
        const held = (label: string) =>
          permission === 'read:Petition'
            ? unitsOf(label).some((u) => ['d1', 'to1'].includes(u))
            : unitsOf(label)[0] !== 'null';
        expect(guest).toEqual(member.filter(held));
        expect(guest.length).toBeGreaterThan(0);
      }
    });

    it('a unit nobody configured gives what the role of the person holds, on that unit alone', async () => {
      await db.rolePermission.create({
        data: { roleId: id.role, permissionId: permissions.ids['read:Case'] },
      });
      const free = await db.team.create({
        data: {
          code: `${tag}-free`,
          name: `${tag} free`,
          parentId: id.root,
        },
      });
      id.free = free.id;
      const row = await db.case.create({
        data: {
          name: `${tag}:free/member4`,
          caseProvenance: 'DIRECT_DISCOVERY',
          assignedTeamId: free.id,
          investigatorId: id.member4,
        },
      });
      try {
        await save([], ['free']);
        expect(await reached('guest', 'read:Case')).toEqual(['free/member4']);
        expect(await reached('guest', 'edit:Case')).toEqual([]);
      } finally {
        await db.dataAccessGrant.deleteMany({ where: { teamId: free.id } });
        await db.case.delete({ where: { id: row.id } });
        await db.team.delete({ where: { id: free.id } });
        await db.rolePermission.deleteMany({ where: { roleId: id.role } });
        delete id.free;
      }
    });

    it('clearing the set, or closing the unit, ends it without signing in again', async () => {
      await save([], ['d4']);
      expect(await reached('guest', 'read:Petition')).not.toEqual([]);
      await db.team.update({
        where: { id: id.d4 },
        data: { status: 'INACTIVE', isActive: false },
      });
      expect(await reached('guest', 'read:Petition')).toEqual([]);
      await db.team.update({
        where: { id: id.d4 },
        data: { status: 'ACTIVE', isActive: true },
      });
      expect(await reached('guest', 'read:Petition')).not.toEqual([]);
      await save([], []);
      expect(await reached('guest', 'read:Petition')).toEqual([]);
    });
  });
});
