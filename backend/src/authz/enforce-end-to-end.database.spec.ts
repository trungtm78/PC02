// AuthService pulls in the 2FA chain (otplib, qrcode: ESM only). The mock shapes MUST be exactly those of
// `app.bootstrap.spec.ts` / `two-fa.service.spec.ts`: suites share a worker's module registry, and a different shape
// here would leak into the 2FA suite and fail it.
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

import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import { PERMISSIONS_KEY } from '../auth/decorators/permissions.decorator';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { AuthService } from '../auth/auth.service';
import { UnitScopeService } from '../auth/services/unit-scope.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import {
  buildPetitionScopeFilter,
  buildScopeFilter,
  recordInScope,
  scopeConditions,
} from '../common/utils/scope-filter.util';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { wardReadConditions } from '../ward-assignments/ward-locks';
import { AuthzService, MAX_SNAPSHOT_AGE_MS } from './authz.service';
import { AuthzScopeService } from './authz-scope.service';
import {
  enforcement,
  holdsPermission,
  setEnforcement,
  userHoldingPermission,
} from './enforcement';

/**
 * Permissions by team ENFORCED, from the stored configuration to the rows a person gets, on a REAL PostgreSQL.
 *
 * Everything is the real thing: the configuration tables and their triggers, `AuthzService` loading them, the
 * registered `AuthzScopeService`, the route guard, `/auth/me`, the request scope and the record filter run as a
 * query. One thing is substituted: the MODE row is read through a wrapper that answers what this suite says. The
 * scratch database is shared by every database suite, and writing ENFORCE into it would switch the others over.
 *
 * Expected values come from the specification of the four reaches, not from running the code:
 *   OWN        records the person entered; never unassigned ones;
 *   TEAM       records assigned to exactly the team that gives the permission; never unassigned ones;
 *   TEAM_TREE  the team, the teams under it, records of its people, and unassigned records (as before);
 *   nothing configured up the line: what the ROLE holds, at TEAM_TREE.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

run('permissions by team enforced, end to end on PostgreSQL', () => {
  jest.setTimeout(60_000);
  let db: PrismaClient;
  let pg: Client;
  let authz: AuthzService;
  let scopes: AuthzScopeService;
  let mode: 'OFF' | 'SHADOW' | 'ENFORCE' = 'ENFORCE';
  const tag = `e2e-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const perm: Record<string, string> = {};
  const REVIEW = 'review_reset_request:EditWindowResetRequest';

  /** The real client, except that the mode row says what this suite says. */
  const withMode = (client: PrismaClient): PrismaClient =>
    new Proxy(client, {
      get(target, property, receiver) {
        if (property !== 'systemSetting')
          return Reflect.get(target, property, receiver) as unknown;
        return new Proxy(target.systemSetting, {
          get(setting, method, settingReceiver) {
            if (method !== 'findUnique')
              return Reflect.get(setting, method, settingReceiver) as unknown;
            return (args: { where: { key: string } }) =>
              args.where.key === SETTINGS_KEY.QUYEN_THEO_TO_CHE_DO
                ? Promise.resolve({ key: args.where.key, value: mode })
                : setting.findUnique(args as never);
          },
        });
      },
    });

  const switchTo = async (next: typeof mode): Promise<void> => {
    mode = next;
    // The mode is part of the snapshot, and a snapshot is rebuilt when the change log moved. In production the
    // trigger on the settings row logs the change of mode; here that row is not written, so something logged is.
    const bump = await db.team.create({
      data: {
        code: `${tag}-bump-${randomUUID().slice(0, 6)}`,
        name: `${tag} bump`,
      },
    });
    await db.team.delete({ where: { id: bump.id } });
    await authz.refresh();
  };

  const petition = (
    name: string,
    enteredById: string | null,
    assignedTeamId: string | null,
  ) =>
    db.petition.create({
      data: {
        stt: `${tag}-${name}`,
        receivedDate: new Date('2026-01-05T00:00:00Z'),
        senderName: name,
        enteredById,
        assignedTeamId,
      } as never,
    });

  beforeAll(async () => {
    const u = new URL(url!);
    if (
      u.hostname !== '127.0.0.1' ||
      ![
        '/pc02_dynamic_reports_test',
        '/pc02_goiy_scope_test',
        '/pc02_unit_chart_test',
      ].includes(u.pathname)
    ) {
      throw new Error(
        'Refused: DYN_REPORTS_DATABASE_URL must point at a local scratch database',
      );
    }
    db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url! }),
    });
    pg = new Client({ connectionString: url! });
    await pg.connect();
    await installTriggerSection(
      pg,
      '20261114100000_authz_foundation',
      'authz_bump',
    );

    for (const key of [
      'read:Petition',
      'edit:Petition',
      'delete:Petition',
      'read:Case',
      REVIEW,
    ]) {
      const [action, subject] = key.split(':');
      const row = await db.permission.upsert({
        where: { action_subject: { action, subject } },
        update: {},
        create: { action, subject },
      });
      perm[key] = row.id;
    }
    // The role holds everything but the review permission: only a team gives that one.
    id.role = (
      await db.role.create({
        data: {
          name: `${tag}-officer`,
          permissions: {
            create: [
              'read:Petition',
              'edit:Petition',
              'delete:Petition',
              'read:Case',
            ].map((p) => ({ permissionId: perm[p] })),
          },
        },
      })
    ).id;
    for (const name of ['member', 'leader', 'junior', 'outsider']) {
      id[name] = (
        await db.user.create({
          data: {
            username: `${tag}-${name}`,
            passwordHash: 'x',
            roleId: id.role,
            isActive: true,
          },
        })
      ).id;
    }
    // T (configured) with T1 under it; U has nothing configured anywhere up its line.
    const root = await db.team.create({
      data: { code: `${tag}-root`, name: `${tag} root` },
    });
    id.T = (
      await db.team.create({
        data: { code: `${tag}-T`, name: `${tag} Tổ T`, parentId: root.id },
      })
    ).id;
    id.T1 = (
      await db.team.create({
        data: { code: `${tag}-T1`, name: `${tag} Tổ T1`, parentId: id.T },
      })
    ).id;
    id.U = (
      await db.team.create({
        data: { code: `${tag}-U`, name: `${tag} Tổ U`, parentId: root.id },
      })
    ).id;
    await db.userTeam.createMany({
      data: [
        { userId: id.member, teamId: id.T },
        { userId: id.leader, teamId: id.T, isLeader: true },
        { userId: id.junior, teamId: id.T1 },
        { userId: id.outsider, teamId: id.U },
      ],
    });
    id.memberTpl = (
      await db.permissionTemplate.create({
        data: {
          code: `${tag}-m`,
          name: `${tag} Own records only`,
          entries: {
            create: [
              { permissionId: perm['read:Petition'], reach: 'OWN' },
              { permissionId: perm['edit:Petition'], reach: 'OWN' },
            ],
          },
        },
      })
    ).id;
    id.leaderTpl = (
      await db.permissionTemplate.create({
        data: {
          code: `${tag}-l`,
          name: `${tag} Team lead`,
          entries: {
            create: [
              { permissionId: perm['read:Petition'], reach: 'TEAM_TREE' },
              { permissionId: perm['edit:Petition'], reach: 'TEAM' },
              { permissionId: perm['delete:Petition'], reach: 'TEAM' },
              // Not about records: such a permission is held or not (ALL), it has no reach to a team.
              { permissionId: perm[REVIEW], reach: 'ALL' },
            ],
          },
        },
      })
    ).id;
    await db.teamPermissionConfig.create({
      data: {
        teamId: id.T,
        mode: 'EXPLICIT',
        memberTemplateId: id.memberTpl,
        leaderTemplateId: id.leaderTpl,
      },
    });

    await petition('by-member-in-T', id.member, id.T);
    await petition('by-leader-in-T', id.leader, id.T);
    await petition('by-junior-in-T1', id.junior, id.T1);
    await petition('by-outsider-in-U', id.outsider, id.U);
    await petition('by-member-unassigned', id.member, null);
    await petition('nobody-unassigned', null, null);

    AuthzService.enforceAvailable = true;
    authz = new AuthzService(withMode(db) as never);
    scopes = new AuthzScopeService(authz);
    await authz.refresh();
    scopes.onApplicationBootstrap();
  });

  afterAll(async () => {
    scopes?.onModuleDestroy();
    setEnforcement(null);
    AuthzService.enforceAvailable = false;
    authz?.onModuleDestroy();
    await db.petition.deleteMany({ where: { stt: { startsWith: tag } } });
    await db.teamPermissionConfig.deleteMany({
      where: { team: { code: { startsWith: tag } } },
    });
    await db.permissionTemplate.deleteMany({
      where: { code: { startsWith: tag } },
    });
    await db.userTeam.deleteMany({
      where: { team: { code: { startsWith: tag } } },
    });
    await db.team.deleteMany({
      where: { code: { startsWith: tag }, parentId: { not: null } },
    });
    await db.team.deleteMany({ where: { code: { startsWith: tag } } });
    await db.user.deleteMany({ where: { username: { startsWith: tag } } });
    await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    await pg.end();
    await db.$disconnect();
  });

  // ── the pieces of the request path, each the real class on the real database ────────────────────────────────────
  const guardAllows = async (
    who: string,
    action: string,
    subject: string,
  ): Promise<boolean> => {
    const context = {
      getHandler: () => 'handler',
      getClass: () => 'controller',
      switchToHttp: () => ({
        getRequest: () => ({ user: { id: id[who], roleId: id.role } }),
      }),
    } as unknown as ExecutionContext;
    const reflector = {
      getAllAndOverride: (key: string) =>
        key === PERMISSIONS_KEY ? [{ action, subject }] : undefined,
    } as unknown as Reflector;
    try {
      return await new PermissionsGuard(reflector, db as never).canActivate(
        context,
      );
    } catch {
      return false;
    }
  };
  const profilePermissions = async (who: string): Promise<string[]> => {
    const service = Object.assign(
      Object.create(AuthService.prototype) as object,
      { prisma: db },
    ) as unknown as AuthService;
    return [...(await service.getProfile(id[who])).permissions].sort();
  };
  /** The scope the interceptor puts on the request. Team lookups are not needed when enforced; refusing them proves it. */
  const requestScope = (
    who: string,
    teams: unknown = new Proxy(
      {},
      { get: () => () => Promise.reject(new Error('the role path was taken')) },
    ),
  ) =>
    new UnitScopeService(db as never, teams as never).resolveScope(
      id[who],
      `${tag}-officer`,
      false,
    );
  /** The petitions of this suite that the person's scope lets through, by the query the list endpoints run. */
  const petitionsFor = async (
    who: string,
    op: 'read' | 'write',
  ): Promise<string[]> => {
    const filter = buildPetitionScopeFilter(await requestScope(who), op);
    const rows = await db.petition.findMany({
      where: {
        AND: [{ stt: { startsWith: tag } }, ...(filter ? [filter] : [])],
      },
      select: { senderName: true },
    });
    return rows.map((r) => r.senderName).sort();
  };

  it('the enforcement of the process is the registered service, answering from the stored configuration', () => {
    expect(enforcement()).toBe(scopes);
    expect(authz.state()).toBe('ENFORCE');
  });

  describe('what a person may do (route guard and /auth/me agree)', () => {
    it('a member of a configured team holds what the member template gives, not what the role holds', async () => {
      expect(await profilePermissions('member')).toEqual([
        'edit:Petition',
        'read:Petition',
      ]);
      expect(await guardAllows('member', 'read', 'Petition')).toBe(true);
      expect(await guardAllows('member', 'edit', 'Petition')).toBe(true);
      // The role has both of these; the template does not.
      expect(await guardAllows('member', 'delete', 'Petition')).toBe(false);
      expect(await guardAllows('member', 'read', 'Case')).toBe(false);
    });

    it('the leader of that team holds the leader template, including a permission no role carries', async () => {
      expect(await profilePermissions('leader')).toEqual(
        ['delete:Petition', 'edit:Petition', 'read:Petition', REVIEW].sort(),
      );
      expect(await guardAllows('leader', 'delete', 'Petition')).toBe(true);
      expect(
        await guardAllows(
          'leader',
          'review_reset_request',
          'EditWindowResetRequest',
        ),
      ).toBe(true);
    });

    it('a team that sets nothing inherits its parent: the member of T1 gets the member template of T', async () => {
      expect(await profilePermissions('junior')).toEqual([
        'edit:Petition',
        'read:Petition',
      ]);
      expect(await guardAllows('junior', 'delete', 'Petition')).toBe(false);
    });

    it('with nothing configured up the line, a person keeps what the role holds', async () => {
      expect(await profilePermissions('outsider')).toEqual([
        'delete:Petition',
        'edit:Petition',
        'read:Case',
        'read:Petition',
      ]);
      expect(await guardAllows('outsider', 'delete', 'Petition')).toBe(true);
      expect(
        await guardAllows(
          'outsider',
          'review_reset_request',
          'EditWindowResetRequest',
        ),
      ).toBe(false);
    });

    it('code that checks a permission itself gets the same answer, and the role is not consulted', () => {
      const fromRole = jest.fn().mockReturnValue(true);
      expect(holdsPermission(id.member, 'delete:Petition', fromRole)).toBe(
        false,
      );
      expect(holdsPermission(id.leader, REVIEW, fromRole)).toBe(true);
      expect(fromRole).not.toHaveBeenCalled();
    });

    it('the people who hold a permission are found as people, whatever their role', async () => {
      const where = userHoldingPermission(
        'review_reset_request',
        'EditWindowResetRequest',
      );
      const holders = await db.user.findMany({
        where: { AND: [{ username: { startsWith: tag } }, where] },
        select: { id: true },
      });
      expect(holders.map((h) => h.id)).toEqual([id.leader]);
    });
  });

  describe('which records a person gets (the list query, run)', () => {
    it('OWN: the records the member entered, in a team or not, and nothing else', async () => {
      expect(await petitionsFor('member', 'read')).toEqual([
        'by-member-in-T',
        'by-member-unassigned',
      ]);
      expect(await petitionsFor('member', 'write')).toEqual([
        'by-member-in-T',
        'by-member-unassigned',
      ]);
    });

    it('TEAM_TREE to read: the team, the team under it, no petition nobody holds (SPEC BR-04); not another team', async () => {
      expect(await petitionsFor('leader', 'read')).toEqual([
        'by-junior-in-T1',
        'by-leader-in-T',
        'by-member-in-T',
      ]);
    });

    it('TEAM to change: exactly the team that gives it; not the team under it, not unassigned records', async () => {
      expect(await petitionsFor('leader', 'write')).toEqual([
        'by-leader-in-T',
        'by-member-in-T',
      ]);
    });

    it('nothing configured: the role at TEAM_TREE, the records of its own team (no petition nobody holds)', async () => {
      expect(await petitionsFor('outsider', 'read')).toEqual([
        'by-outsider-in-U',
      ]);
    });

    it('a service built by hand gets the very scope the request gets', async () => {
      const actor = {
        id: id.member,
        canDispatch: false,
        role: { name: `${tag}-officer`, permissions: [] },
      };
      const fromGovernance = await new CaseGovernanceService(
        db as never,
      ).currentScope(db as never, actor as never);
      expect(fromGovernance).toEqual(await requestScope('member'));
    });
  });

  describe('a change of the configuration reaches the request path by itself', () => {
    it('an override that mutes a permission for one person takes it away; removing it gives it back', async () => {
      expect(await guardAllows('leader', 'delete', 'Petition')).toBe(true);
      const override = await db.userPermissionOverride.create({
        data: {
          userId: id.leader,
          permissionId: perm['delete:Petition'],
          effect: 'MUTE',
          reason: `${tag} test`,
        } as never,
      });
      await authz.refresh();
      expect(await guardAllows('leader', 'delete', 'Petition')).toBe(false);
      expect(await profilePermissions('leader')).not.toContain(
        'delete:Petition',
      );
      await db.userPermissionOverride.delete({ where: { id: override.id } });
      await authz.refresh();
      expect(await guardAllows('leader', 'delete', 'Petition')).toBe(true);
    });
  });

  describe('when the configuration cannot be trusted, nothing is decided from the role', () => {
    it('a configuration confirmed too long ago refuses the question instead of answering from the role', () => {
      const tooLate = new Date(Date.now() + MAX_SNAPSHOT_AGE_MS + 60_000);
      expect(() => scopes.keysOf(id.member, tooLate)).toThrow(
        expect.objectContaining({
          response: { code: 'AUTHZ_UNAVAILABLE' },
        }) as unknown as Error,
      );
      expect(() => scopes.scopeOf(id.member, tooLate)).toThrow(
        expect.objectContaining({
          response: { code: 'AUTHZ_UNAVAILABLE' },
        }) as unknown as Error,
      );
    });
  });

  describe('rollback: the mode set back to OFF', () => {
    it('everybody is back on the role, at once after the next refresh', async () => {
      await switchTo('OFF');
      try {
        expect(authz.state()).toBe('OFF');
        expect(enforcement()!.keysOf(id.member)).toBeUndefined();
        // The role holds delete: the member has it again; the leader loses what only the team gave.
        expect(await guardAllows('member', 'delete', 'Petition')).toBe(true);
        expect(
          await guardAllows(
            'leader',
            'review_reset_request',
            'EditWindowResetRequest',
          ),
        ).toBe(false);
        expect(await profilePermissions('member')).toEqual([
          'delete:Petition',
          'edit:Petition',
          'read:Case',
          'read:Petition',
        ]);
        // And the scope is resolved from the teams again (the lookups that were refused above are used now).
        const teams = {
          getDescendantIds: (teamId: string) =>
            Promise.resolve(teamId === id.T ? [id.T1] : []),
          getUserIdsForTeams: (teamIds: string[]) =>
            db.userTeam
              .findMany({
                where: { teamId: { in: teamIds } },
                select: { userId: true },
              })
              .then((rows) => rows.map((r) => r.userId)),
        };
        const scope = await requestScope('member', teams);
        expect(scope).not.toHaveProperty('precise');
        expect([...scope!.teamIds].sort()).toEqual([id.T, id.T1].sort());
      } finally {
        await switchTo('ENFORCE');
      }
      expect(await guardAllows('member', 'delete', 'Petition')).toBe(false);
    });

    it('SHADOW enforces nothing either', async () => {
      await switchTo('SHADOW');
      try {
        expect(enforcement()!.keysOf(id.member)).toBeUndefined();
        expect(await guardAllows('member', 'delete', 'Petition')).toBe(true);
      } finally {
        await switchTo('ENFORCE');
      }
    });
  });
});

/**
 * REGRESSION CONTRACT (owner's order 16/11/2026, SPEC AC-R11, BR-18): the data scope of petitions, incidents, cases and
 * ward assignments does not change when record subjects are added to the permission engine.
 *
 * Every reach (OWN, TEAM, TEAM_OWN, TEAM_TREE, ALL) is held, for reading and for changing, over each of the four
 * subjects, by one person; the real configuration tables, `AuthzService` and `AuthzScopeService` turn it into a scope,
 * and the list query of each subject runs on the real database. What is pinned is the condition the filter generates
 * and the records that come back. The expected values come from the specification of each reach, not from running the
 * code:
 *   OWN        records the person owns, in any team and unassigned ones too;
 *   TEAM       records assigned to exactly the team that gives the reach: not the team under it, not unassigned ones;
 *   TEAM_OWN   exactly OWN and TEAM together;
 *   TEAM_TREE  the team and the teams under it, records of the people of those teams wherever they sit, and unassigned
 *              records ("as today");
 *   ALL        every record.
 * A ward assignment is reached by its team alone: its TEAM_TREE is the teams, never their people, and a request always
 * has a team (so it has no unassigned records).
 *
 * Do not edit these expectations to make a test pass. A change meant to alter one of them needs the owner's decision
 * first.
 */
run(
  'the scope of every reach over the four record subjects, on PostgreSQL',
  () => {
    jest.setTimeout(120_000);
    type Reach = 'OWN' | 'TEAM' | 'TEAM_OWN' | 'TEAM_TREE' | 'ALL';
    const REACHES: readonly Reach[] = [
      'OWN',
      'TEAM',
      'TEAM_OWN',
      'TEAM_TREE',
      'ALL',
    ];
    const SUBJECTS = [
      'Case',
      'Incident',
      'Petition',
      'WardAssignment',
    ] as const;
    type Subject = (typeof SUBJECTS)[number];
    /** The person who holds each reach; all five sit in team T. */
    const HOLDER: Record<Reach, string> = {
      OWN: 'own',
      TEAM: 'team',
      TEAM_OWN: 'teamOwn',
      TEAM_TREE: 'tree',
      ALL: 'all',
    };
    const HOLDERS = REACHES.map((r) => HOLDER[r]);
    const OWNER_COLUMN: Record<Subject, 'investigatorId' | 'enteredById'> = {
      Case: 'investigatorId',
      Incident: 'investigatorId',
      Petition: 'enteredById',
      WardAssignment: 'enteredById',
    };
    const isTeamBound = (subject: Subject): boolean =>
      subject === 'WardAssignment';

    let db: PrismaClient;
    let pg: Client;
    let authz: AuthzService;
    let scopes: AuthzScopeService;
    const tag = `rm-${randomUUID().slice(0, 8)}`;
    const id: Record<string, string> = {};

    /** The real client, except that the mode row says ENFORCE (the scratch database is shared; it is not written). */
    const enforced = (client: PrismaClient): PrismaClient =>
      new Proxy(client, {
        get(target, property, receiver) {
          if (property !== 'systemSetting')
            return Reflect.get(target, property, receiver) as unknown;
          return new Proxy(target.systemSetting, {
            get(setting, method, settingReceiver) {
              if (method !== 'findUnique')
                return Reflect.get(setting, method, settingReceiver) as unknown;
              return (args: { where: { key: string } }) =>
                args.where.key === SETTINGS_KEY.QUYEN_THEO_TO_CHE_DO
                  ? Promise.resolve({ key: args.where.key, value: 'ENFORCE' })
                  : setting.findUnique(args as never);
            },
          });
        },
      });

    interface GridRecord {
      label: string;
      team: 'T' | 'T1' | 'U' | null;
      owner: string;
    }
    const gridRecord = (
      team: GridRecord['team'],
      owner: string,
    ): GridRecord => ({ label: `${team ?? 'none'}-by-${owner}`, team, owner });
    /** Records that have a team: the grid of a ward assignment (a request always belongs to a ward unit). */
    const ASSIGNED_GRID: GridRecord[] = [
      gridRecord('T', 'mate'),
      gridRecord('T1', 'kid'),
      gridRecord('U', 'stranger'),
      gridRecord('U', 'mate'),
      ...HOLDERS.map((h) => gridRecord('U', h)),
    ];
    /** Plus the unassigned records the other three subjects can have. */
    const UNASSIGNED_GRID: GridRecord[] = [
      ...HOLDERS.map((h) => gridRecord(null, h)),
      gridRecord(null, 'mate'),
      gridRecord(null, 'stranger'),
    ];
    const gridOf = (subject: Subject): GridRecord[] =>
      isTeamBound(subject)
        ? ASSIGNED_GRID
        : [...ASSIGNED_GRID, ...UNASSIGNED_GRID];

    /** The labels a person holding `reach` gets, from the specification of the reach (see the header above). */
    function expectedLabels(
      reach: Reach,
      holder: string,
      subject: Subject,
    ): string[] {
      const bound = isTeamBound(subject);
      const mine = [`U-by-${holder}`, ...(bound ? [] : [`none-by-${holder}`])];
      switch (reach) {
        case 'OWN':
          return mine;
        case 'TEAM':
          return ['T-by-mate'];
        case 'TEAM_OWN':
          return ['T-by-mate', ...mine];
        case 'TEAM_TREE':
          return bound
            ? ['T-by-mate', 'T1-by-kid']
            : subject === 'Petition'
              ? ['T-by-mate', 'T1-by-kid', ...mine]
              : [
                  'T-by-mate',
                  'T1-by-kid',
                  'U-by-mate',
                  ...HOLDERS.map((h) => `U-by-${h}`),
                  ...HOLDERS.map((h) => `none-by-${h}`),
                  'none-by-mate',
                  'none-by-stranger',
                ];
        case 'ALL':
          // A petition no unit holds stays with its author (SPEC BR-04): ALL does not open it.
          return gridOf(subject)
            .map((r) => r.label)
            .filter(
              (label) =>
                subject !== 'Petition' ||
                !label.startsWith('none-') ||
                label === `none-by-${holder}`,
            );
      }
    }

    /** The conditions (to be OR-ed) the filter must hold for `reach`; `null` = no condition at all. */
    function expectedConditions(
      reach: Reach,
      holder: string,
      subject: Subject,
      roots: readonly string[],
    ): Record<string, unknown>[] | null {
      const owner = OWNER_COLUMN[subject];
      if (subject === 'Petition' && reach === 'ALL') {
        const aUnit = { not: null, notIn: [...roots] };
        return [
          { enteredById: id[holder] },
          { assignedTeamId: aUnit },
          { processingTeamId: aUnit },
          { createdTeamId: { in: [id.T] } },
        ];
      }
      if (subject === 'Petition') {
        const mine = reach === 'TEAM' ? [] : [{ enteredById: id[holder] }];
        if (reach === 'OWN') return mine;
        const teams = reach === 'TEAM_TREE' ? [id.T, id.T1] : [id.T];
        return [
          ...mine,
          { assignedTeamId: { in: teams } },
          { processingTeamId: { in: teams } },
          { createdTeamId: { in: teams } },
        ];
      }
      switch (reach) {
        case 'OWN':
          return [{ [owner]: id[holder] }];
        case 'TEAM':
          return [{ assignedTeamId: { in: [id.T] } }];
        case 'TEAM_OWN':
          return [{ [owner]: id[holder] }, { assignedTeamId: { in: [id.T] } }];
        case 'TEAM_TREE':
          return [
            ...(isTeamBound(subject)
              ? []
              : [
                  {
                    [owner]: {
                      in: [...HOLDERS, 'mate', 'kid'].map((p) => id[p]),
                    },
                  },
                ]),
            { assignedTeamId: { in: [id.T, id.T1] } },
            // A ward request always has a unit: "unassigned" is not asked of it (the column takes no null).
            ...(subject === 'WardAssignment' ? [] : [{ assignedTeamId: null }]),
          ];
        case 'ALL':
          return null;
      }
    }

    /** Lists inside a condition do not promise an order: compare them sorted. */
    const canonical = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(canonical);
      if (value && typeof value === 'object') {
        return Object.fromEntries(
          Object.entries(value).map(([key, inner]) => [
            key,
            key === 'in' && Array.isArray(inner)
              ? [...(inner as string[])].sort()
              : canonical(inner),
          ]),
        );
      }
      return value;
    };

    /** The filter the list of each subject runs, from the helper its module uses. */
    const listFilter = (
      subject: Subject,
      scope: Awaited<ReturnType<typeof scopeOf>>,
      op: 'read' | 'write',
    ): Record<string, unknown> | null => {
      if (subject === 'Petition') return buildPetitionScopeFilter(scope, op);
      if (subject === 'WardAssignment') {
        // Reading: the real ward read rule. Changing has no list of its own: the conditions of the write reach.
        const conditions =
          op === 'read'
            ? wardReadConditions(scope)
            : scopeConditions(scope, op, 'WardAssignment');
        return conditions === null ? null : { OR: conditions };
      }
      return buildScopeFilter(scope, op, subject);
    };

    /** The records of this suite, of one subject, that the filter lets through, by label. */
    async function listed(
      subject: Subject,
      filter: Record<string, unknown> | null,
    ): Promise<string[]> {
      const and = (own: Record<string, unknown>) => ({
        AND: [own, ...(filter ? [filter] : [])],
      });
      const strip = (name: string) => name.slice(tag.length + 1);
      switch (subject) {
        case 'Case':
          return (
            await db.case.findMany({
              where: and({ name: { startsWith: `${tag}:` } }) as never,
              select: { name: true },
            })
          )
            .map((r) => strip(r.name))
            .sort();
        case 'Incident':
          return (
            await db.incident.findMany({
              where: and({ code: { startsWith: `${tag}:` } }) as never,
              select: { code: true },
            })
          )
            .map((r) => strip(r.code))
            .sort();
        case 'Petition':
          return (
            await db.petition.findMany({
              where: and({ stt: { startsWith: `${tag}:` } }) as never,
              select: { stt: true },
            })
          )
            .map((r) => strip(r.stt))
            .sort();
        case 'WardAssignment':
          return (
            await db.wardAssignment.findMany({
              where: and({ summary: { startsWith: `${tag}:` } }) as never,
              select: { summary: true },
            })
          )
            .map((r) => strip(r.summary))
            .sort();
      }
    }

    const scopeOf = (who: string) =>
      new UnitScopeService(
        db as never,
        new Proxy(
          {},
          {
            get: () => () =>
              Promise.reject(new Error('the role path was taken')),
          },
        ) as never,
      ).resolveScope(id[who], `${tag}-officer`, false);

    beforeAll(async () => {
      const u = new URL(url!);
      if (
        u.hostname !== '127.0.0.1' ||
        ![
          '/pc02_dynamic_reports_test',
          '/pc02_goiy_scope_test',
          '/pc02_unit_chart_test',
        ].includes(u.pathname)
      ) {
        throw new Error(
          'Refused: DYN_REPORTS_DATABASE_URL must point at a local scratch database',
        );
      }
      db = new PrismaClient({
        adapter: new PrismaPg({ connectionString: url! }),
      });
      pg = new Client({ connectionString: url! });
      await pg.connect();
      await installTriggerSection(
        pg,
        '20261114100000_authz_foundation',
        'authz_bump',
      );

      const perm: Record<string, string> = {};
      for (const subject of SUBJECTS) {
        for (const action of ['read', 'edit']) {
          perm[`${action}:${subject}`] = (
            await db.permission.upsert({
              where: { action_subject: { action, subject } },
              update: {},
              create: { action, subject },
            })
          ).id;
        }
      }
      // The role holds nothing and no team is configured: what a person has is exactly the personal grants below.
      id.role = (await db.role.create({ data: { name: `${tag}-officer` } })).id;
      for (const name of [...HOLDERS, 'mate', 'kid', 'stranger']) {
        id[name] = (
          await db.user.create({
            data: {
              username: `${tag}-${name}`,
              passwordHash: 'x',
              roleId: id.role,
              isActive: true,
            },
          })
        ).id;
      }
      // T has T1 under it; U is another team.
      id.root = (
        await db.team.create({
          data: { code: `${tag}-root`, name: `${tag} root` },
        })
      ).id;
      id.T = (
        await db.team.create({
          data: { code: `${tag}-T`, name: `${tag} T`, parentId: id.root },
        })
      ).id;
      id.T1 = (
        await db.team.create({
          data: { code: `${tag}-T1`, name: `${tag} T1`, parentId: id.T },
        })
      ).id;
      id.U = (
        await db.team.create({
          data: { code: `${tag}-U`, name: `${tag} U`, parentId: id.root },
        })
      ).id;
      await db.userTeam.createMany({
        data: [...HOLDERS, 'mate']
          .map((name) => ({ userId: id[name], teamId: id.T }))
          .concat([
            { userId: id.kid, teamId: id.T1 },
            { userId: id.stranger, teamId: id.U },
          ]),
      });
      // One person per reach, the reach given for reading and for changing every subject.
      await db.userPermissionOverride.createMany({
        data: REACHES.flatMap((reach) =>
          Object.values(perm).map((permissionId) => ({
            userId: id[HOLDER[reach]],
            permissionId,
            effect: 'GRANT' as const,
            reach,
            reason: `${tag} reach matrix`,
          })),
        ),
      });

      const teamOf = (team: GridRecord['team']): string | null =>
        team === null ? null : id[team];
      for (const subject of SUBJECTS) {
        for (const r of gridOf(subject)) {
          const owner = id[r.owner];
          const assignedTeamId = teamOf(r.team);
          const key = `${tag}:${r.label}`;
          if (subject === 'Case')
            await db.case.create({
              data: {
                name: key,
                caseProvenance: 'DIRECT_DISCOVERY',
                investigatorId: owner,
                assignedTeamId,
              } as never,
            });
          if (subject === 'Incident')
            await db.incident.create({
              data: {
                code: key,
                name: key,
                investigatorId: owner,
                assignedTeamId,
              } as never,
            });
          if (subject === 'Petition') {
            await db.petition.create({
              data: {
                stt: key,
                receivedDate: new Date('2026-01-05T00:00:00Z'),
                senderName: key,
                enteredById: owner,
                assignedTeamId,
              } as never,
            });
          }
          if (subject === 'WardAssignment') {
            await db.wardAssignment.create({
              data: {
                status: 'SUBMITTED',
                assignedTeamId: assignedTeamId!,
                enteredById: owner,
                caseType: 'CASE',
                summary: key,
                content: 'c',
                entryOfficerName: 'x',
                submissionCount: 1,
              },
            });
          }
        }
      }

      AuthzService.enforceAvailable = true;
      authz = new AuthzService(enforced(db) as never);
      scopes = new AuthzScopeService(authz);
      await authz.refresh();
      scopes.onApplicationBootstrap();
    });

    afterAll(async () => {
      scopes?.onModuleDestroy();
      setEnforcement(null);
      AuthzService.enforceAvailable = false;
      authz?.onModuleDestroy();
      await db.wardAssignment.deleteMany({
        where: { summary: { startsWith: `${tag}:` } },
      });
      await db.petition.deleteMany({
        where: { stt: { startsWith: `${tag}:` } },
      });
      await db.incident.deleteMany({
        where: { code: { startsWith: `${tag}:` } },
      });
      await db.case.deleteMany({ where: { name: { startsWith: `${tag}:` } } });
      await db.userPermissionOverride.deleteMany({
        where: { user: { username: { startsWith: tag } } },
      });
      await db.userTeam.deleteMany({
        where: { team: { code: { startsWith: tag } } },
      });
      await db.team.deleteMany({
        where: { code: { startsWith: tag }, parentId: { not: null } },
      });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      await pg.end();
      await db.$disconnect();
    });

    const CASES = REACHES.flatMap((reach) =>
      SUBJECTS.flatMap((subject) =>
        (['read', 'write'] as const).map((op) => [reach, subject, op] as const),
      ),
    );

    it('covers five reaches, four subjects and two operations', () => {
      expect(CASES).toHaveLength(40);
    });

    it.each(CASES)(
      '%s over %s (%s): the condition generated and the records the database returns',
      async (reach, subject, op) => {
        const holder = HOLDER[reach];
        const scope = await scopeOf(holder);
        // The database is shared: other suites have root teams of their own.
        const roots = scope!.precise!.subjects.Petition.read.rootTeamIds ?? [];
        expect(roots).toContain(id.root);
        expect(roots).not.toContain(id.T);
        const conditions = expectedConditions(reach, holder, subject, roots);

        expect(canonical(scopeConditions(scope, op, subject))).toEqual(
          canonical(conditions),
        );
        const filter = listFilter(subject, scope, op);
        expect(canonical(filter)).toEqual(
          canonical(conditions === null ? null : { OR: conditions }),
        );

        const expected = expectedLabels(reach, holder, subject).sort();
        expect(await listed(subject, filter)).toEqual(expected);

        // The check of one record in hand agrees with the list on every record of the grid.
        const agreeing = gridOf(subject)
          .filter((r) =>
            recordInScope(
              {
                assignedTeamId: r.team === null ? null : id[r.team],
                processingTeamId: null,
                createdTeamId: null,
                ownerId: id[r.owner],
              },
              scope,
              op,
              subject,
            ),
          )
          .map((r) => r.label)
          .sort();
        expect(agreeing).toEqual(expected);
      },
    );
  },
);
