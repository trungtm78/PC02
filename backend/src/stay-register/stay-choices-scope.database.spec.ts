import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { DataScopeInterceptor } from '../auth/interceptors/data-scope.interceptor';
import { UnitScopeService } from '../auth/services/unit-scope.service';
import { AuthzScopeService } from '../authz/authz-scope.service';
import { AuthzService } from '../authz/authz.service';
import { setEnforcement } from '../authz/enforcement';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { dangKyBoLocLoi } from '../common/filters/dang-ky-bo-loc-loi';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { PrismaService } from '../prisma/prisma.service';
import { TeamsService } from '../teams/teams.service';
import { StayChoicesController } from './stay-register.controller';

/**
 * `GET /stay-register/choices` under permissions by team ENFORCED (SDC-08-06, AC-75): the units and officers offered
 * are those of the person's READ reach over the register, over HTTP on PostgreSQL with the real authz scopes.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

interface Choices {
  units: { id: string; writable: boolean }[];
  officers: {
    id: string;
    isActive: boolean;
    teams: { teamId: string }[];
  }[];
}

run('The choices of the stay registers are bounded by the read reach', () => {
  jest.setTimeout(120_000);
  const tag = `chs-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const name: Record<string, string> = {};
  let db: PrismaClient;
  let pg: Client;
  let authz: AuthzService;
  let scopes: AuthzScopeService;
  let app: INestApplication;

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

  /** What `who` is offered, narrowed to the units and people of this suite (the database is shared). */
  const offered = async (who: string) => {
    const res = await request(app.getHttpServer() as App)
      .get('/stay-register/choices?register=SUSPENSION')
      .set('x-user', id[who])
      .expect(200);
    const body = res.body as Choices;
    return {
      units: body.units
        .filter((unit) => name[unit.id])
        .map((unit) => `${name[unit.id]}${unit.writable ? ' writable' : ''}`)
        .sort(),
      officers: body.officers
        .filter((officer) => name[officer.id])
        .map(
          (officer) =>
            `${name[officer.id]}${officer.isActive ? '' : ' locked'}`,
        )
        .sort(),
    };
  };

  beforeAll(async () => {
    const u = new URL(url!);
    if (
      u.hostname !== '127.0.0.1' ||
      !['/pc02_dynamic_reports_test', '/pc02_goiy_scope_test'].includes(
        u.pathname,
      )
    ) {
      throw new Error(
        'Refused: DYN_REPORTS_DATABASE_URL must point at the local scratch database',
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

    const permission: Record<string, string> = {};
    for (const action of ['read', 'write', 'edit']) {
      permission[action] = (
        await db.permission.upsert({
          where: {
            action_subject: { action, subject: 'SuspensionEntry' },
          },
          update: {},
          create: { action, subject: 'SuspensionEntry' },
        })
      ).id;
    }
    const role = await db.role.create({ data: { name: `${tag}-officer` } });
    const admin = await db.role.upsert({
      where: { name: 'ADMIN' },
      update: {},
      create: { name: 'ADMIN' },
    });

    const team = async (key: string, parentId?: string) => {
      id[key] = (
        await db.team.create({
          data: { code: `${tag}-${key}`, name: `${tag} ${key}`, parentId },
        })
      ).id;
      name[id[key]] = key;
    };
    await team('T1');
    await team('T1child', id.T1);
    await team('T2');

    for (const [who, teamKey] of [
      ['tree', 'T1'],
      ['own', 'T1'],
      ['leader', 'T1'],
      ['admin', null],
      ['mate', 'T1'],
      ['junior', 'T1child'],
      ['cb2', 'T2'],
      // Of team 2, yet keeping an entry of team 1.
      ['lent', 'T2'],
      ['gone', 'T2'],
      ['teamless', null],
      // Reads only their own entries and keeps none yet.
      ['fresh', null],
      ['both', 'T1'],
    ] as const) {
      id[who] = (
        await db.user.create({
          data: {
            username: `${tag}-${who}`,
            passwordHash: 'x',
            roleId: who === 'admin' ? admin.id : role.id,
            isActive: who !== 'gone',
          },
        })
      ).id;
      name[id[who]] = who;
      if (teamKey)
        await db.userTeam.create({
          data: { userId: id[who], teamId: id[teamKey] },
        });
    }

    await db.userTeam.create({ data: { userId: id.both, teamId: id.T2 } });

    const grant = (
      who: string,
      action: string,
      reach: 'OWN' | 'TEAM' | 'TEAM_TREE' | 'ALL',
    ) =>
      db.userPermissionOverride.create({
        data: {
          userId: id[who],
          permissionId: permission[action],
          effect: 'GRANT',
          reach,
          reason: `${tag} spec`,
        },
      });
    await grant('tree', 'read', 'TEAM_TREE');
    await grant('tree', 'write', 'TEAM');
    await grant('tree', 'edit', 'TEAM');
    await grant('own', 'read', 'OWN');
    await grant('own', 'edit', 'OWN');
    await grant('leader', 'read', 'ALL');
    await grant('fresh', 'read', 'OWN');

    for (const [key, teamKey, officer] of [
      ['lent', 'T1', 'lent'],
      ['gone', 'T1', 'gone'],
      ['cb2', 'T2', 'cb2'],
      ['own', 'T2', 'own'],
    ] as const) {
      await db.stayEntry.create({
        data: {
          code: `${tag}-${key}`,
          register: 'SUSPENSION',
          recordKind: 'CASE',
          source: 'MANUAL',
          assignedTeamId: id[teamKey],
          custodyOfficerId: id[officer],
        },
      });
    }

    // Two Excel imports of the register, one of an entry of team 1 and one of an entry of team 2; a third that only
    // skipped its rows, and so has nothing to list.
    for (const [key, entryKey, action] of [
      ['ofT1', 'lent', 'ADDED'],
      ['ofT2', 'cb2', 'UPDATED'],
      ['skipped', 'gone', 'SKIPPED'],
    ] as const) {
      const entry = await db.stayEntry.findUniqueOrThrow({
        where: { code: `${tag}-${entryKey}` },
        select: { id: true },
      });
      id[`batch-${key}`] = (
        await db.stayImportBatch.create({
          data: {
            kind: 'EXCEL',
            register: 'SUSPENSION',
            fileName: `${tag}-${key}.xlsx`,
            createdById: id.admin,
            rows: { create: { entryId: entry.id, action } },
          },
        })
      ).id;
      name[id[`batch-${key}`]] = key;
    }

    AuthzService.enforceAvailable = true;
    authz = new AuthzService(enforced(db) as never);
    scopes = new AuthzScopeService(authz);
    await authz.refresh();
    scopes.onApplicationBootstrap();

    const prisma = enforced(db) as unknown as PrismaService;
    const module = await Test.createTestingModule({
      controllers: [StayChoicesController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        {
          provide: FeatureFlagsService,
          useValue: { isEnabled: () => Promise.resolve(true) },
        },
        {
          provide: UnitScopeService,
          useValue: new UnitScopeService(
            prisma,
            new TeamsService(prisma, undefined as never, undefined as never),
          ),
        },
        { provide: APP_INTERCEPTOR, useClass: DataScopeInterceptor },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: async (context: {
          switchToHttp(): {
            getRequest(): { headers: Record<string, string>; user?: unknown };
          };
        }) => {
          const req = context.switchToHttp().getRequest();
          const user = await db.user.findUniqueOrThrow({
            where: { id: req.headers['x-user'] },
            include: { role: true },
          });
          req.user = {
            id: user.id,
            role: user.role.name,
            roleId: user.roleId,
            canDispatch: false,
          };
          return true;
        },
      })
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    dangKyBoLocLoi(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    scopes?.onModuleDestroy();
    setEnforcement(null);
    AuthzService.enforceAvailable = false;
    authz?.onModuleDestroy();
    const own = { startsWith: tag };
    await db.stayEntry.deleteMany({ where: { code: own } });
    await db.stayImportBatch.deleteMany({ where: { fileName: own } });
    await db.userPermissionOverride.deleteMany({
      where: { reason: `${tag} spec` },
    });
    await db.userTeam.deleteMany({ where: { user: { username: own } } });
    await db.user.deleteMany({ where: { username: own } });
    await db.team.deleteMany({ where: { code: own, parentId: { not: null } } });
    await db.team.deleteMany({ where: { code: own } });
    // The ADMIN role is the database's own.
    await db.role.deleteMany({ where: { name: own } });
    await pg.end();
    await db.$disconnect();
  });

  it('team tree: the units of the tree, their members, who holds a readable entry, and oneself; not team 2', async () => {
    expect(await offered('tree')).toEqual({
      units: ['T1 writable', 'T1child'],
      officers: [
        'both',
        'gone locked',
        'junior',
        'leader',
        'lent',
        'mate',
        'own',
        'tree',
      ],
    });
  });

  it('the import batches offered are those that wrote an entry the person reads (AC-06)', async () => {
    const batches = async (who: string) => {
      const res = await request(app.getHttpServer() as App)
        .get('/stay-register/choices?register=SUSPENSION')
        .set('x-user', id[who])
        .expect(200);
      return (res.body as { importBatches: { id: string }[] }).importBatches
        .filter((batch) => name[batch.id])
        .map((batch) => name[batch.id])
        .sort();
    };
    expect(await batches('tree')).toEqual(['ofT1']);
    expect(await batches('leader')).toEqual(['ofT1', 'ofT2']);
    expect(await batches('fresh')).toEqual([]);
  });

  it('own entries only: no unit, the officers of those entries and oneself', async () => {
    expect(await offered('own')).toEqual({ units: [], officers: ['own'] });
  });

  it('oneself is always offered, keeping no entry and reaching no unit', async () => {
    expect(await offered('fresh')).toEqual({
      units: [],
      officers: ['fresh'],
    });
  });

  it('names of each officer only the teams within the reach', async () => {
    const teamsOf = async (who: string) => {
      const res = await request(app.getHttpServer() as App)
        .get('/stay-register/choices?register=SUSPENSION')
        .set('x-user', id[who])
        .expect(200);
      return Object.fromEntries(
        (res.body as Choices).officers
          .filter((officer) => name[officer.id])
          .map((officer) => [
            name[officer.id],
            officer.teams.map((team) => name[team.teamId]).sort(),
          ]),
      );
    };
    // `lent` is of team 2 and keeps an entry of team 1; `both` is of team 1 and team 2.
    expect(await teamsOf('tree')).toMatchObject({
      lent: [],
      both: ['T1'],
      junior: ['T1child'],
    });
    expect(await teamsOf('leader')).toMatchObject({
      lent: ['T2'],
      both: ['T1', 'T2'],
    });
  });

  it.each(['leader', 'admin'])(
    'read without limit (%s): every working unit and every account',
    async (who) => {
      const { units, officers } = await offered(who);
      expect(units.map((unit) => unit.split(' ')[0])).toEqual([
        'T1',
        'T1child',
        'T2',
      ]);
      expect(officers).toEqual([
        'admin',
        'both',
        'cb2',
        'fresh',
        'gone locked',
        'junior',
        'leader',
        'lent',
        'mate',
        'own',
        'teamless',
        'tree',
      ]);
    },
  );
});
