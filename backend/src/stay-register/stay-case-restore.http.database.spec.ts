// FIRST import: the application loads `AppModule` first, and that order decides which class of a cycle of imports is still
// `undefined` when a decorator reads it. A spec that builds the services by hand, or imports a module alone, cannot see it.
import '../app.module';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import type { StayEntry } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { DataScopeInterceptor } from '../auth/interceptors/data-scope.interceptor';
import { UnitScopeService } from '../auth/services/unit-scope.service';
import { AuthzModule } from '../authz/authz.module';
import { CasesModule } from '../cases/cases.module';
import { dangKyBoLocLoi } from '../common/filters/dang-ky-bo-loc-loi';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { IncidentsModule } from '../incidents/incidents.module';
import { MetricsModule } from '../metrics/metrics.module';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { TeamsService } from '../teams/teams.service';
import { StayRegisterModule } from './stay-register.module';
import { StayRegisterService } from './stay-register.service';

/**
 * `POST /stay-register/entries/:id/restore` for an entry of a CASE, over HTTP, through the real module graph (the
 * application's load order, the real guards, routes, services and PostgreSQL). Found by the sample-data loader of Task 103:
 * the route answered 500 `restoreCase needs StayCaseActionService` while every spec that built the service by hand was
 * green, because the dependency is `@Optional()` and a cycle of imports had left it out of the real application.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

/** The clock of the entry's opening: the case's own edit reads the real one, so the suite lives in the past. */
const OPENED = new Date('2019-12-31T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

run('Restoring an entry of a case through HTTP, real module graph', () => {
  jest.setTimeout(180_000);
  let scratch: ScratchDatabase;
  let app: INestApplication;
  const tag = `stay-case-http-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;

  const send = (path: string) =>
    request(app.getHttpServer() as App)
      .post(path)
      .set('x-user', id.officer);

  /** A case held by team A in the status of `register`, with its ACTIVE entry, opened the way the case's own door opens it. */
  const stayedCase = async (register: 'SUSPENSION' | 'DISCONTINUATION') => {
    n += 1;
    const made = await scratch.db.case.create({
      data: {
        name: `${tag} case ${n}`,
        moTaChiTiet: `${tag} what happened ${n}`,
        assignedTeamId: id.A,
        createdById: id.officer,
        investigatorId: id.officer,
        caseProvenance: 'DIRECT_DISCOVERY',
        status: 'DANG_DIEU_TRA',
        investigationPhase: 'INITIAL',
        crimeChinhId: id.crime,
        soQuyetDinhKhoiTo: '5/QĐ-KTVA',
        ngayKhoiTo: day('2019-01-15'),
        receiveDate: day('2019-01-10'),
        ngayXayRa: day('2019-01-02'),
        capDoToiPham: 'NGHIEM_TRONG',
      },
    });
    const door = app.get(StayRegisterService, { strict: false });
    const { entry } = await scratch.db.$transaction((tx) =>
      door.openForCase(
        tx,
        {
          register,
          caseRecord: made,
          decision: {
            number: `${tag}/QĐ-${n}`,
            date: day('2019-03-10'),
            reasonCodes:
              register === 'SUSPENSION' ? ['CHUA_XAC_DINH_BI_CAN'] : [],
            legalBasisClause: 'Điểm a khoản 1 Điều 229',
            legalBasisContent: 'Chưa xác định được bị can',
          },
        },
        { id: id.officer, ipAddress: '10.0.0.8', userAgent: 'jest' },
        OPENED,
      ),
    );
    const record = await scratch.db.case.update({
      where: { id: made.id },
      data: {
        status: register === 'SUSPENSION' ? 'TAM_DINH_CHI' : 'DINH_CHI',
        investigationPhase: null,
      },
    });
    return { record, entry };
  };

  const decision = (entry: StayEntry) => ({
    expectedUpdatedAt: entry.updatedAt.toISOString(),
    restoreDecisionNumber: '12/QĐ-PH',
    restoreDecisionDate: '2019-12-05',
    restoreBasis: 'The accused was found',
    restoreResult: 'DANG_DIEU_TRA_XAC_MINH',
  });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    const role = await db.role.create({ data: { name: `${tag}-officer` } });
    for (const [action, subject] of [
      ['read', 'SuspensionEntry'],
      ['restore', 'SuspensionEntry'],
      ['read', 'DiscontinuationEntry'],
      ['restore', 'DiscontinuationEntry'],
      ['read', 'Case'],
      ['edit', 'Case'],
    ] as const) {
      const permission = await db.permission.upsert({
        where: { action_subject: { action, subject } },
        update: {},
        create: { action, subject },
      });
      await db.rolePermission.create({
        data: { roleId: role.id, permissionId: permission.id },
      });
    }
    id.officer = (
      await db.user.create({
        data: {
          username: `${tag}-officer`,
          passwordHash: 'x',
          roleId: role.id,
        },
      })
    ).id;
    id.A = (
      await db.team.create({
        data: { code: `${tag}-A`, name: `${tag} Tổ A` },
      })
    ).id;
    await db.userTeam.create({ data: { userId: id.officer, teamId: id.A } });
    id.crime = (
      await db.crime.create({
        data: {
          code: `${tag}-C`,
          name: `${tag} crime`,
          articleNo: 994,
          chapter: 'XIV',
        },
      })
    ).id;

    const prisma = scratch.db as unknown as PrismaService;
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        ThrottlerModule.forRoot({ throttlers: [{ ttl: 60000, limit: 2000 }] }),
        ScheduleModule.forRoot(),
        EventEmitterModule.forRoot({ global: true }),
        PrismaModule,
        FeatureFlagsModule,
        MetricsModule,
        AuthzModule,
        CasesModule,
        IncidentsModule,
        StayRegisterModule,
      ],
      providers: [
        {
          // What `AppModule` provides: the scope of the request.
          provide: UnitScopeService,
          useValue: new UnitScopeService(
            prisma,
            new TeamsService(prisma, undefined as never, undefined as never),
          ),
        },
        { provide: APP_INTERCEPTOR, useClass: DataScopeInterceptor },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(FeatureFlagsService)
      .useValue({ isEnabled: () => Promise.resolve(true) })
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
    app = moduleRef.createNestApplication();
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
    if (!scratch) return;
    const { db, pg } = scratch;
    try {
      const cases = (
        await db.case.findMany({
          where: { name: { startsWith: tag } },
          select: { id: true },
        })
      ).map((m) => m.id);
      const entries = (
        await db.stayEntry.findMany({
          where: {
            OR: [{ caseId: { in: cases } }, { createdById: id.officer }],
          },
          select: { id: true },
        })
      ).map((e) => e.id);
      await db.auditLog.deleteMany({
        where: {
          OR: [
            { userId: id.officer },
            { subjectId: { in: [...cases, ...entries] } },
          ],
        },
      });
      await db.stayEntry.deleteMany({
        where: { id: { in: entries }, previousEntryId: { not: null } },
      });
      await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
      await db.caseStatusHistory.deleteMany({
        where: { caseId: { in: cases } },
      });
      await db.case.deleteMany({ where: { id: { in: cases } } });
      await db.userTeam.deleteMany({
        where: { user: { username: { startsWith: tag } } },
      });
      await db.crime.deleteMany({ where: { code: { startsWith: tag } } });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      await pg.query(`DELETE FROM stay_code_counters WHERE year = $1`, [2019]);
    } finally {
      await scratch.close();
    }
  });

  it.each([['SUSPENSION'], ['DISCONTINUATION']] as const)(
    'restores the case of a %s entry: 200 RESTORED, the entry closed and the case back in investigation (not a 500)',
    async (register) => {
      const { record, entry } = await stayedCase(register);
      const res = await send(`/stay-register/entries/${entry.id}/restore`).send(
        decision(entry),
      );
      expect({
        status: res.status,
        body: res.body as unknown,
      }).toMatchObject({
        status: 200,
        body: { outcome: 'RESTORED' },
      });
      const after = await scratch.db.stayEntry.findUniqueOrThrow({
        where: { id: entry.id },
      });
      expect(after.status).toBe('RESTORED');
      const moved = await scratch.db.case.findUniqueOrThrow({
        where: { id: record.id },
      });
      expect(moved.status).toBe('DANG_DIEU_TRA');
    },
  );
});
