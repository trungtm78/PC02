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
import { STAY_DIRECTORY_TYPE } from './stay-directory-types';
import { StayRegisterModule } from './stay-register.module';
import { StayRegisterService } from './stay-register.service';
import {
  removeJwtKeyFiles,
  writeJwtKeyFiles,
} from '../test-support/jwt-key-files';

// AuthService reads the JWT key files when the real container builds, and a CI runner has none.
beforeAll(writeJwtKeyFiles);
afterAll(removeJwtKeyFiles);

/**
 * `POST /stay-register/entries/:id/restore` for an entry of a CASE, over HTTP, through the real module graph (the
 * application's load order, the real guards, routes, services and PostgreSQL). Found by the sample-data loader of Task 103:
 * the route answered 500 `restoreCase needs StayCaseActionService` while every spec that built the service by hand was
 * green, because the dependency is `@Optional()` and a cycle of imports had left it out of the real application.
 *
 * Also here, because only the real validation pipe can show what survives the body: `PUT /cases/:id` with the register's
 * own cells (`register`, AC-28), the group a legal action carries, taken and refused the same way.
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
      ['edit', 'SuspensionEntry'],
      ['edit', 'DiscontinuationEntry'],
      ['read', 'Incident'],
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
      await db.subject.deleteMany({ where: { caseId: { in: cases } } });
      await db.directory.deleteMany({ where: { code: { startsWith: tag } } });
      await db.case.deleteMany({ where: { id: { in: cases } } });
      await db.incident.deleteMany({ where: { code: { startsWith: tag } } });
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

  const put = (path: string, body: Record<string, unknown>) =>
    request(app.getHttpServer() as App)
      .put(path)
      .set('x-user', id.officer)
      .send(body);
  const patch = (path: string, body: Record<string, unknown>) =>
    request(app.getHttpServer() as App)
      .patch(path)
      .set('x-user', id.officer)
      .send(body);
  const get = (path: string) =>
    request(app.getHttpServer() as App)
      .get(path)
      .set('x-user', id.officer);
  /** What the "Đình chỉ" dialog sends; the suspensions of this suite are decided on 2019-03-10. */
  const discontinuation = (extra: Record<string, unknown> = {}) => ({
    status: 'DINH_CHI',
    decisionTypedNow: true,
    soQDDinhChiVuAn: `${tag}/QĐ-ĐC`,
    ngayDinhChiVuAn: '2019-04-01',
    canCuDinhChiVuAn: 'Point a, clause 1, article 230',
    ...extra,
  });
  const activeEntries = (caseId: string) =>
    scratch.db.stayEntry.findMany({ where: { caseId, status: 'ACTIVE' } });

  describe('PUT /cases/:id discontinuing a suspended case (BR-33, L2)', () => {
    it('refuses a decision dated before the suspension, naming the cell, and writes nothing', async () => {
      const { record, entry } = await stayedCase('SUSPENSION');
      const res = await put(
        `/cases/${record.id}`,
        discontinuation({ ngayDinhChiVuAn: '2019-02-01' }),
      );
      expect({ status: res.status, body: res.body as unknown }).toMatchObject({
        status: 400,
        body: {
          code: 'STAY_DISCONTINUE_DATE_BEFORE_SUSPENSION',
          error: { details: [{ field: 'decisionDate' }] },
        },
      });
      expect((await activeEntries(record.id)).map((e) => e.id)).toEqual([
        entry.id,
      ]);
      expect(
        await scratch.db.case.findUniqueOrThrow({ where: { id: record.id } }),
      ).toMatchObject({ status: 'TAM_DINH_CHI', updatedAt: record.updatedAt });
    });

    it('refuses the dialog without the basis of the discontinuation, naming the cell', async () => {
      const { record } = await stayedCase('SUSPENSION');
      const res = await put(
        `/cases/${record.id}`,
        discontinuation({ canCuDinhChiVuAn: '  ' }),
      );
      expect({ status: res.status, body: res.body as unknown }).toMatchObject({
        status: 400,
        body: {
          code: 'STAY_REQUIRED_FIELD_MISSING',
          error: { details: [{ field: 'legalBasisClause' }] },
        },
      });
      expect(
        await scratch.db.case.findUniqueOrThrow({ where: { id: record.id } }),
      ).toMatchObject({ status: 'TAM_DINH_CHI' });
    });

    it('puts the basis on the discontinuation entry, from a suspended case and from one under investigation', async () => {
      const { record } = await stayedCase('SUSPENSION');
      const moved = await put(`/cases/${record.id}`, discontinuation());
      expect(moved.status).toBe(200);
      const [entry] = await activeEntries(record.id);
      expect(entry).toMatchObject({
        register: 'DISCONTINUATION',
        legalBasisClause: 'Point a, clause 1, article 230',
      });

      n += 1;
      const investigated = await scratch.db.case.create({
        data: {
          name: `${tag} case ${n}`,
          assignedTeamId: id.A,
          createdById: id.officer,
          investigatorId: id.officer,
          caseProvenance: 'DIRECT_DISCOVERY',
          status: 'DANG_DIEU_TRA',
          investigationPhase: 'INITIAL',
          receiveDate: day('2019-01-10'),
        },
      });
      const direct = await put(`/cases/${investigated.id}`, discontinuation());
      expect(direct.status).toBe(200);
      expect((await activeEntries(investigated.id))[0]).toMatchObject({
        legalBasisClause: 'Point a, clause 1, article 230',
      });
    });

    it('still takes a body of the old API that states no basis (no dialog flag)', async () => {
      const { record } = await stayedCase('SUSPENSION');
      const res = await put(`/cases/${record.id}`, {
        status: 'DINH_CHI',
        soQDDinhChiVuAn: `${tag}/QĐ-ĐC-old`,
        ngayDinhChiVuAn: '2019-04-01',
      });
      expect(res.status).toBe(200);
    });
  });

  describe('PATCH /stay-register/entries/:id keeps the two decisions of a chain in order', () => {
    const chain = async () => {
      const { record, entry } = await stayedCase('SUSPENSION');
      expect((await put(`/cases/${record.id}`, discontinuation())).status).toBe(
        200,
      );
      const [continuation] = await activeEntries(record.id);
      const suspension = await scratch.db.stayEntry.findUniqueOrThrow({
        where: { id: entry.id },
      });
      return { suspension, continuation };
    };
    const redate = (entry: StayEntry, decisionDate: string) =>
      patch(`/stay-register/entries/${entry.id}`, {
        expectedUpdatedAt: entry.updatedAt.toISOString(),
        decisionDate,
      });
    const refused = {
      status: 400,
      body: {
        code: 'STAY_DISCONTINUE_DATE_BEFORE_SUSPENSION',
        error: { details: [{ field: 'decisionDate' }] },
      },
    };

    it('refuses the discontinuation moved before its suspension', async () => {
      const { continuation } = await chain();
      const res = await redate(continuation, '2019-03-09');
      expect({
        status: res.status,
        body: res.body as unknown,
      }).toMatchObject(refused);
      expect((await redate(continuation, '2019-03-10')).status).toBe(200);
    });

    it('refuses the suspension moved after the discontinuation that continues it', async () => {
      const { suspension } = await chain();
      const res = await redate(suspension, '2019-04-02');
      expect({
        status: res.status,
        body: res.body as unknown,
      }).toMatchObject(refused);
      expect((await redate(suspension, '2019-04-01')).status).toBe(200);
    });
  });

  describe('GET …/stay-restore-block: why "Phục hồi" is not offered, asked before the cells are typed (BR-32)', () => {
    const blockOf = async (caseId: string) => {
      const res = await get(`/cases/${caseId}/stay-restore-block`);
      expect(res.status).toBe(200);
      return (res.body as { data: { restoreBlock: unknown } }).data
        .restoreBlock;
    };

    it.each([['SUSPENSION'], ['DISCONTINUATION']] as const)(
      'says the limitation of a %s case has run out, and nothing while it runs',
      async (register) => {
        const { record, entry } = await stayedCase(register);
        await scratch.db.stayEntry.update({
          where: { id: entry.id },
          data: { limitationEndsOn: day('2099-01-01') },
        });
        expect(await blockOf(record.id)).toBeNull();
        await scratch.db.stayEntry.update({
          where: { id: entry.id },
          data: { limitationEndsOn: day('2019-12-01') },
        });
        expect(await blockOf(record.id)).toEqual({
          reason: 'LIMITATION_EXPIRED',
        });
      },
    );

    it('answers 404 for a case that does not exist', async () => {
      const res = await get('/cases/no-such-case/stay-restore-block');
      expect(res.status).toBe(404);
    });

    it('says the same of a suspended incident', async () => {
      n += 1;
      const incident = await scratch.db.incident.create({
        data: {
          code: `${tag}-VV-${n}`,
          name: `${tag} incident ${n}`,
          assignedTeamId: id.A,
          investigatorId: id.officer,
          createdById: id.officer,
          status: 'TAM_DINH_CHI',
        },
      });
      await scratch.db.stayEntry.create({
        data: {
          code: `${tag}-TDC-${n}`,
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          source: 'FROM_INCIDENT',
          incidentId: incident.id,
          everLinked: true,
          limitationEndsOn: day('2019-12-01'),
          createdById: id.officer,
        },
      });
      const res = await get(`/incidents/${incident.id}/stay-restore-block`);
      expect({ status: res.status, body: res.body as unknown }).toMatchObject({
        status: 200,
        body: { data: { restoreBlock: { reason: 'LIMITATION_EXPIRED' } } },
      });
    });
  });

  describe('PUT /cases/:id with the register cells of the stay dialog (AC-28)', () => {
    /** A case under investigation, with one accused and a file status of the register to choose. */
    const investigated = async () => {
      n += 1;
      const record = await scratch.db.case.create({
        data: {
          name: `${tag} case ${n}`,
          assignedTeamId: id.A,
          createdById: id.officer,
          investigatorId: id.officer,
          caseProvenance: 'DIRECT_DISCOVERY',
          status: 'DANG_DIEU_TRA',
          investigationPhase: 'INITIAL',
          crimeChinhId: id.crime,
          receiveDate: day('2019-01-10'),
          ngayXayRa: day('2019-01-02'),
          capDoToiPham: 'NGHIEM_TRONG',
        },
      });
      const subject = await scratch.db.subject.create({
        data: { fullName: `${tag} accused ${n}`, caseId: record.id },
      });
      const fileStatus = await scratch.db.directory.create({
        data: {
          type: STAY_DIRECTORY_TYPE.FILE_STATUS,
          code: `${tag}-FS-${n}`,
          name: `${tag} file status ${n}`,
        },
      });
      return { record, subject, fileStatus };
    };
    const suspend = (caseId: string, extra: Record<string, unknown>) =>
      request(app.getHttpServer() as App)
        .put(`/cases/${caseId}`)
        .set('x-user', id.officer)
        .send({
          status: 'TAM_DINH_CHI',
          decisionTypedNow: true,
          soQuyetDinhTamDinhChi: `${tag}/QĐ-TĐC`,
          ngayTamDinhChi: '2019-12-01',
          lyDoTamDinhChiVuAn: ['CHUA_XAC_DINH_BI_CAN'],
          canCuTamDinhChiVuAn: 'Điều 229',
          ...extra,
        });
    const entriesOf = (caseId: string) =>
      scratch.db.stayEntry.findMany({
        where: { caseId },
        include: { accused: true },
      });

    it('writes them on the entry, and the classification and the day on the case', async () => {
      const { record, subject, fileStatus } = await investigated();
      const res = await suspend(record.id, {
        register: {
          severity: 'RAT_NGHIEM_TRONG',
          occurredOn: '2019-01-05',
          assignedTeamId: id.A,
          custodyOfficerId: id.officer,
          fileStatusId: fileStatus.id,
          accused: [
            {
              fullName: subject.fullName,
              birthYear: 1990,
              stayDecisionNumber: '22/QĐ-TĐCBC',
              stayDecisionDate: '2019-12-01',
              subjectId: subject.id,
            },
          ],
        },
      });
      expect({ status: res.status, body: res.body as unknown }).toMatchObject({
        status: 200,
      });
      const [entry] = await entriesOf(record.id);
      expect(entry).toMatchObject({
        severity: 'RAT_NGHIEM_TRONG',
        occurredOn: day('2019-01-05'),
        assignedTeamId: id.A,
        custodyOfficerId: id.officer,
        fileStatusId: fileStatus.id,
        accused: [
          {
            fullName: subject.fullName,
            birthYear: 1990,
            stayDecisionNumber: '22/QĐ-TĐCBC',
            stayDecisionDate: day('2019-12-01'),
            subjectId: subject.id,
          },
        ],
      });
      expect(
        await scratch.db.case.findUniqueOrThrow({ where: { id: record.id } }),
      ).toMatchObject({
        status: 'TAM_DINH_CHI',
        capDoToiPham: 'RAT_NGHIEM_TRONG',
        ngayXayRa: day('2019-01-05'),
      });
    });

    it.each([
      ['a unit that does not exist', { assignedTeamId: 'no-such-team' }],
      ['an unknown cell', { unit: 'x' }],
      [
        'the reasons, which the edit sends as its own column',
        { reasonCodes: ['CHUA_XAC_DINH_BI_CAN'] },
      ],
      ['an unknown classification', { severity: 'MINOR' }],
    ])('refuses %s and writes nothing', async (_, register) => {
      const { record } = await investigated();
      const res = await suspend(record.id, { register });
      expect(res.status).toBe(400);
      expect(await entriesOf(record.id)).toEqual([]);
      expect(
        await scratch.db.case.findUniqueOrThrow({ where: { id: record.id } }),
      ).toMatchObject({ status: 'DANG_DIEU_TRA', updatedAt: record.updatedAt });
    });

    // As the register's own create and edit (AC-106): the dialog offers only the units the person writes in.
    it('refuses a custody unit outside what the person writes, and writes nothing', async () => {
      const { record } = await investigated();
      const other = await scratch.db.team.create({
        data: { code: `${tag}-OTHER`, name: `${tag} Tổ khác` },
      });
      try {
        const res = await suspend(record.id, {
          register: { assignedTeamId: other.id },
        });
        expect({ status: res.status, body: res.body as unknown }).toMatchObject(
          { status: 400, body: { code: 'STAY_CUSTODY_OUT_OF_REACH' } },
        );
        expect(await entriesOf(record.id)).toEqual([]);
        expect(
          await scratch.db.case.findUniqueOrThrow({ where: { id: record.id } }),
        ).toMatchObject({
          status: 'DANG_DIEU_TRA',
          updatedAt: record.updatedAt,
        });
      } finally {
        await scratch.db.team.delete({ where: { id: other.id } });
      }
    });

    it('refuses the cells with an edit that opens no entry: nothing typed is dropped in silence', async () => {
      const { record } = await investigated();
      const res = await request(app.getHttpServer() as App)
        .put(`/cases/${record.id}`)
        .set('x-user', id.officer)
        .send({ register: { severity: 'RAT_NGHIEM_TRONG' } });
      expect(res.status).toBe(400);
      expect(
        await scratch.db.case.findUniqueOrThrow({ where: { id: record.id } }),
      ).toMatchObject({
        capDoToiPham: 'NGHIEM_TRONG',
        updatedAt: record.updatedAt,
      });
    });
  });
});
