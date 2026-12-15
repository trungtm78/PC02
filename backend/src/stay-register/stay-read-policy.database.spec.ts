// The modules load in the order the application loads them: the register and the case services refer to each other.
import '../app.module';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaClient, type StayEntry } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import * as ExcelJS from 'exceljs';
import { AuthzModule } from '../authz/authz.module';
import { AuthzService } from '../authz/authz.service';
import { setEnforcement } from '../authz/enforcement';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { DataScopeInterceptor } from '../auth/interceptors/data-scope.interceptor';
import { UnitScopeService } from '../auth/services/unit-scope.service';
import { CasesModule } from '../cases/cases.module';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { dangKyBoLocLoi } from '../common/filters/dang-ky-bo-loc-loi';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { IncidentsModule } from '../incidents/incidents.module';
import { MetricsModule } from '../metrics/metrics.module';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { TeamsService } from '../teams/teams.service';
import { stayAlertRecipients } from './stay-alerts/stay-alert.recipients';
import { StayLimitationService } from './stay-limitation.service';
import { StayRegisterModule } from './stay-register.module';
import {
  removeJwtKeyFiles,
  writeJwtKeyFiles,
} from '../test-support/jwt-key-files';

// AuthService reads the JWT key files when the real container builds, and a CI runner has none.
beforeAll(writeJwtKeyFiles);
afterAll(removeJwtKeyFiles);

/**
 * The read policy of the registers on EVERY read path, on PostgreSQL (Task 118; BR-18, AC-111, AC-75, AC-76, AC-96).
 *
 * The SPEC says it in one sentence (AC-111): a person who may not read the case an entry is attached to does not see the
 * entry in the list, the cards, the search, the export files, the pickers or the history; an Excel import that matches
 * it says only "trùng với một bản ghi anh/chị không xem được"; and the person who would be told by a bell is checked
 * again at the time the bell is sent. The expected values come from that sentence, not from the code.
 *
 * The seed is the one the SPEC names: an entry attached to a RESTRICTED Vụ án (`sensitivity = RESTRICTED`), and two
 * people who hold the same rights over the register and over cases (reach ALL, so that nothing but the restricted case
 * can hide it): the READER, who holds no right over restricted cases, and the GRANTEE, who holds the grant
 * `read_sensitive` on this one case. Each path is asked as both: the grantee sees the entry (so the reader's silence is
 * not an empty database) and the reader sees nothing of it, neither its code, nor its text, nor the id or the name of its
 * case, anywhere in the answer.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

run('read policy of the registers on every read path, on PostgreSQL', () => {
  jest.setTimeout(60_000);
  let db: PrismaClient;
  let app: INestApplication;
  let pgEnd: () => Promise<void> = () => Promise.resolve();
  const tag = `rpol-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  /** What the reader must not learn of the restricted entry, anywhere in an answer. */
  let secrets: string[] = [];
  let restricted: StayEntry;
  let normal: StayEntry;

  const as = (who: string) => {
    const server = app.getHttpServer() as App;
    const withUser = (test: request.Test) => test.set('x-user', id[who]);
    return {
      get: (path: string) => withUser(request(server).get(path)),
      post: (path: string) => withUser(request(server).post(path)),
      patch: (path: string) => withUser(request(server).patch(path)),
      delete: (path: string) => withUser(request(server).delete(path)),
    };
  };
  const text = (res: request.Response) => JSON.stringify(res.body);
  const leaks = (res: request.Response) =>
    secrets.filter((secret) => text(res).includes(secret));

  const entryRow = (
    code: string,
    over: Record<string, unknown> = {},
  ): Promise<StayEntry> => {
    return db.stayEntry.create({
      data: {
        code: `${tag}-${code}`,
        register: 'SUSPENSION',
        recordKind: 'CASE',
        source: 'MANUAL',
        content: `${tag} content ${code}`,
        decisionNumber: `${tag}/${code}`,
        decisionDate: new Date('2026-03-10T00:00:00.000Z'),
        assignedTeamId: id.A,
        custodyOfficerId: id.reader,
        ...over,
      } as never,
    });
  };
  const mkCase = (
    name: string,
    sensitivity: 'NORMAL' | 'RESTRICTED',
    status: 'TAM_DINH_CHI' | 'DANG_DIEU_TRA' = 'TAM_DINH_CHI',
  ) =>
    db.case.create({
      data: {
        name: `${tag} ${name}`,
        assignedTeamId: id.A,
        createdById: id.mate,
        investigatorId: id.mate,
        caseProvenance: 'DIRECT_DISCOVERY',
        status,
        sensitivity,
      },
    });
  /** A restricted case the grantee may read (and the reader may not). */
  const restrictedForGrantee = async (
    name: string,
    status: 'TAM_DINH_CHI' | 'DANG_DIEU_TRA' = 'TAM_DINH_CHI',
  ) => {
    const made = await mkCase(name, 'RESTRICTED', status);
    await db.caseGovernanceGrant.create({
      data: {
        caseId: made.id,
        granteeId: id.grantee,
        capabilities: ['read_sensitive'],
        startsAt: new Date(Date.now() - 60_000),
        createdById: id.mate,
      },
    });
    return made;
  };

  beforeAll(async () => {
    const u = new URL(url!);
    // Any of the local scratch databases, the one of the CI gate among them.
    const scratch = [
      '/pc02_dynamic_reports_test',
      '/pc02_goiy_scope_test',
      '/pc02_lane_r_test',
    ];
    if (u.hostname !== '127.0.0.1' || !scratch.includes(u.pathname)) {
      throw new Error(
        'Refused: DYN_REPORTS_DATABASE_URL must point at the scratch database of this suite',
      );
    }
    db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url! }),
    });
    const pg = new Client({ connectionString: url! });
    await pg.connect();
    pgEnd = () => pg.end();
    await installTriggerSection(
      pg,
      '20261114100000_authz_foundation',
      'authz_bump',
    );

    id.role = (await db.role.create({ data: { name: `${tag}-plain` } })).id;
    const user = async (name: string, isActive = true) =>
      (id[name] = (
        await db.user.create({
          data: {
            username: `${tag}-${name}`,
            passwordHash: 'x',
            roleId: id.role,
            isActive,
          },
        })
      ).id);
    for (const name of ['mate', 'reader', 'grantee', 'scoped', 'admin'])
      await user(name);
    // The custody officer of the restricted entry only: a locked account, so that only "the officers of the entries the
    // person may read" can offer it.
    await user('keeper', false);
    const adminRole =
      (await db.role.findFirst({ where: { name: 'ADMIN' } })) ??
      (await db.role.create({ data: { name: 'ADMIN' } }));
    await db.user.update({
      where: { id: id.admin },
      data: { roleId: adminRole.id },
    });

    id.A = (
      await db.team.create({ data: { code: `${tag}-A`, name: `${tag} A` } })
    ).id;
    id.B = (
      await db.team.create({ data: { code: `${tag}-B`, name: `${tag} B` } })
    ).id;
    id.Z = (
      await db.team.create({ data: { code: `${tag}-Z`, name: `${tag} Z` } })
    ).id;
    await db.userTeam.createMany({
      data: [
        { userId: id.reader, teamId: id.A, isLeader: true },
        { userId: id.grantee, teamId: id.A },
        { userId: id.scoped, teamId: id.A },
        { userId: id.keeper, teamId: id.Z },
      ],
    });

    const permissionId = async (key: string) => {
      const at = key.indexOf(':');
      const where = {
        action_subject: {
          action: key.slice(0, at),
          subject: key.slice(at + 1),
        },
      };
      return (
        await db.permission.upsert({
          where,
          update: {},
          create: where.action_subject,
        })
      ).id;
    };
    const grant = async (who: string, key: string, reach: string) =>
      db.userPermissionOverride.create({
        data: {
          userId: id[who],
          permissionId: await permissionId(key),
          effect: 'GRANT',
          reach: reach as never,
          reason: `${tag} spec`,
        },
      });
    const REGISTER_ACTIONS = [
      'read',
      'write',
      'edit',
      'delete',
      'import',
      'exportFull',
      'recordReview',
    ];
    for (const who of ['reader', 'grantee']) {
      for (const subject of ['SuspensionEntry', 'DiscontinuationEntry'])
        for (const action of REGISTER_ACTIONS)
          await grant(who, `${action}:${subject}`, 'ALL');
      for (const subject of ['Case', 'Incident'])
        for (const action of ['read', 'write', 'edit'])
          await grant(who, `${action}:${subject}`, 'ALL');
    }
    // A reader whose reach over the REGISTER is the team tree: the entries of another team are beyond it.
    for (const action of ['read', 'write', 'edit'])
      await grant('scoped', `${action}:SuspensionEntry`, 'TEAM_TREE');
    for (const action of ['read', 'write', 'edit'])
      await grant('scoped', `${action}:Case`, 'ALL');

    // The cases: the restricted one (the grantee holds `read_sensitive` of it), a normal one, a second restricted one
    // with no entry (for the pickers), a normal case that holds an entry of team B (for the scope-only paths).
    const restrictedCase = await mkCase('restricted', 'RESTRICTED');
    const normalCase = await mkCase('normal', 'NORMAL');
    const restrictedEligible = await restrictedForGrantee(
      'restricted-eligible',
      'DANG_DIEU_TRA',
    );
    const restrictedAttachable = await restrictedForGrantee(
      'restricted-attachable',
    );
    const heldByB = await mkCase('held-by-b', 'NORMAL');
    const attachTarget = await mkCase('attach-target', 'NORMAL');
    Object.assign(id, {
      restrictedCase: restrictedCase.id,
      normalCase: normalCase.id,
      restrictedEligible: restrictedEligible.id,
      restrictedAttachable: restrictedAttachable.id,
      heldByB: heldByB.id,
      attachTarget: attachTarget.id,
    });
    await db.caseGovernanceGrant.create({
      data: {
        caseId: restrictedCase.id,
        granteeId: id.grantee,
        capabilities: ['read_sensitive'],
        startsAt: new Date(Date.now() - 60_000),
        createdById: id.mate,
      },
    });

    restricted = await entryRow('restricted', {
      caseId: restrictedCase.id,
      everLinked: true,
      source: 'FROM_CASE',
      custodyOfficerId: id.keeper,
      note: `${tag} NOTE-SECRET`,
    });
    normal = await entryRow('normal', {
      caseId: normalCase.id,
      everLinked: true,
      source: 'FROM_CASE',
      decisionNumber: `${tag}/normal`,
    });
    await entryRow('free'); // no record: everybody who reads the register reads it
    secrets = [
      restricted.code,
      `${tag} content restricted`,
      `${tag} NOTE-SECRET`,
      restrictedCase.id,
      `${tag} restricted`,
      restricted.id,
    ];

    const enforced = new Proxy(db, {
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
    AuthzService.enforceAvailable = true;
    const prisma = db as unknown as PrismaService;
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
      .overrideProvider(AuthzService)
      .useFactory({ factory: () => new AuthzService(enforced as never) })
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
          const found = await db.user.findUniqueOrThrow({
            where: { id: req.headers['x-user'] },
            include: { role: true },
          });
          req.user = {
            id: found.id,
            role: found.role.name,
            roleId: found.roleId,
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
    await moduleRef.get(AuthzService).refresh();
  });

  afterAll(async () => {
    await app?.close();
    setEnforcement(null);
    AuthzService.enforceAvailable = false;
    if (!db) return;
    // Everything this suite ever made begins with its prefix, so a run that died before its clean-up is taken back too.
    const prefix = tag.slice(0, tag.indexOf('-') + 1);
    const teams = { code: { startsWith: prefix } };
    const userIds = (
      await db.user.findMany({
        where: { username: { startsWith: prefix } },
        select: { id: true },
      })
    ).map((x) => x.id);
    const mine = { code: { startsWith: prefix } };
    await db.stayEntry.updateMany({
      where: mine,
      data: { mergedIntoId: null, previousEntryId: null },
    });
    await db.stayImportBatchRow.deleteMany({
      where: { batch: { createdById: { in: userIds } } },
    });
    await db.stayImportBatch.deleteMany({
      where: { createdById: { in: userIds } },
    });
    await db.stayImportPreview.deleteMany({
      where: { createdById: { in: userIds } },
    });
    await db.stayEntry.deleteMany({ where: mine });
    await db.auditLog.deleteMany({ where: { userId: { in: userIds } } });
    await db.caseGovernanceGrant.deleteMany({
      where: { case: { name: { startsWith: prefix } } },
    });
    const cases = (
      await db.case.findMany({
        where: { name: { startsWith: prefix } },
        select: { id: true },
      })
    ).map((x) => x.id);
    await db.caseStatusHistory
      .deleteMany({ where: { caseId: { in: cases } } })
      .catch(() => undefined);
    await db.case
      .deleteMany({ where: { id: { in: cases } } })
      .catch(() => undefined);
    await db.userPermissionOverride.deleteMany({
      where: { reason: { startsWith: prefix } },
    });
    await db.userTeam.deleteMany({ where: { team: teams } });
    await db.user
      .deleteMany({ where: { username: { startsWith: prefix } } })
      .catch(() => undefined);
    await db.role.deleteMany({ where: { name: { startsWith: prefix } } });
    await db.team.deleteMany({ where: teams });
    await pgEnd();
    await db.$disconnect();
  });

  const LIST = '/stay-register/entries';
  const QUERY = { register: 'SUSPENSION', recordKind: 'CASE' };
  const codesIn = (res: request.Response) =>
    (res.body as { items: { code: string }[] }).items.map((i) => i.code);

  // ------------------------------------------------------------------------------------------------------------------
  // The grantee reads it: the paths below are not silent because there is nothing to find.
  // ------------------------------------------------------------------------------------------------------------------
  describe('the entry exists for who may read its case', () => {
    it('the grantee finds it in the list, the detail and the history', async () => {
      const list = await as('grantee').get(LIST).query(QUERY);
      expect(codesIn(list)).toContain(restricted.code);
      expect((await as('grantee').get(`${LIST}/${restricted.id}`)).status).toBe(
        200,
      );
      expect(
        (await as('grantee').get(`${LIST}/${restricted.id}/history`)).status,
      ).toBe(200);
    });
  });

  // ------------------------------------------------------------------------------------------------------------------
  // The reader sees nothing of it, on every path of AC-111.
  // ------------------------------------------------------------------------------------------------------------------
  describe('the reader, who may not read the restricted case, learns nothing of its entry', () => {
    it('list: the entry is not in it, a normal one and one with no record are', async () => {
      const res = await as('reader').get(LIST).query(QUERY);
      expect(res.status).toBe(200);
      expect(codesIn(res)).not.toContain(restricted.code);
      expect(codesIn(res)).toEqual(
        expect.arrayContaining([normal.code, `${tag}-free`]),
      );
      expect(leaks(res)).toEqual([]);
    });

    it('cards: the numbers count what the list shows, so the entry is in none of them', async () => {
      const total = async (who: string) =>
        (
          (
            await as(who)
              .get(`${LIST}/list-stats`)
              .query({ ...QUERY, tk: `*~${tag}` })
          ).body as { recordKinds: { CASE: number } }
        ).recordKinds.CASE;
      expect(await total('grantee')).toBe(3);
      expect(await total('reader')).toBe(2);
    });

    it('search: no tag finds it, by its code, its text, its decision, or "all columns"', async () => {
      for (const tk of [
        `ma~${restricted.code}`,
        `*~${tag} content restricted`,
        `*~NOTE-SECRET`,
        `*~${restricted.decisionNumber}`,
      ]) {
        const res = await as('reader')
          .get(LIST)
          .query({ ...QUERY, tk });
        expect({ tk, found: codesIn(res) }).toEqual({ tk, found: [] });
        expect(leaks(res)).toEqual([]);
      }
      const seen = await as('grantee')
        .get(LIST)
        .query({ ...QUERY, tk: `ma~${restricted.code}` });
      expect(codesIn(seen)).toEqual([restricted.code]);
    });

    const sheet = async (who: string, kind: 'list' | 'layout' | 'full') => {
      const res = await as(who)
        .get(`/stay-register/export/${kind}`)
        .query(QUERY)
        .buffer(true)
        .parse((response, done) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => done(null, Buffer.concat(chunks)));
        });
      expect(res.status).toBe(200);
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(res.body as never);
      const cells: string[] = [];
      book.eachSheet((s) =>
        s.eachRow((r) =>
          r.eachCell((cell) => cells.push(JSON.stringify(cell.value ?? ''))),
        ),
      );
      return { text: cells.join('\n'), buffer: res.body as Buffer };
    };

    it.each(['list', 'layout', 'full'] as const)(
      'export "%s": the file of the reader holds the other rows and nothing of the entry; the grantee\'s holds it',
      async (kind) => {
        const reader = await sheet('reader', kind);
        // The file of the register's own layout has no column of the code: it is told by what the entry says.
        expect(reader.text).toContain(`${tag} content free`);
        for (const secret of secrets.slice(0, 3))
          expect(reader.text).not.toContain(secret);
        const grantee = await sheet('grantee', kind);
        expect(grantee.text).toContain(`${tag} content restricted`);
      },
    );

    it('open by address: detail, history, reviews, the impact of a delete, a change and a review are "not found", with nothing of the entry', async () => {
      const asks = [
        as('reader').get(`${LIST}/${restricted.id}`),
        as('reader').get(`${LIST}/${restricted.id}/history`),
        as('reader').get(`${LIST}/${restricted.id}/reviews`),
        as('reader').get(`${LIST}/${restricted.id}/deletion-impact`),
        as('reader').patch(`${LIST}/${restricted.id}`).send({
          expectedUpdatedAt: restricted.updatedAt.toISOString(),
          note: 'x',
        }),
        as('reader').post(`${LIST}/${restricted.id}/reviews`).send({
          expectedUpdatedAt: restricted.updatedAt.toISOString(),
          conclusionId: 'x',
        }),
      ];
      for (const res of await Promise.all(asks)) {
        expect([res.status, (res.body as { code?: string }).code]).toEqual([
          404,
          'STAY_ENTRY_NOT_FOUND',
        ]);
        // The answer repeats the address the person typed (its `path`), which holds the id they asked for: not a leak.
        expect(
          leaks({
            body: { ...(res.body as object), path: undefined },
          } as request.Response),
        ).toEqual([]);
      }
      // The answer is the one of an id that is nothing: it does not say the entry exists.
      const gone = await as('reader').get(`${LIST}/no-such-entry`);
      const hidden = await as('reader').get(`${LIST}/${restricted.id}`);
      expect([hidden.status, (hidden.body as { code?: string }).code]).toEqual([
        gone.status,
        (gone.body as { code?: string }).code,
      ]);
    });

    it('pickers: "Thêm từ hồ sơ" and "Gắn hồ sơ gốc" offer the restricted cases to the grantee only', async () => {
      const lone = await entryRow('lone');
      const eligible = (who: string) =>
        as(who)
          .get('/stay-register/eligible-records')
          .query({ register: 'SUSPENSION', recordKind: 'CASE' });
      const attachable = (who: string) =>
        as(who).get(`${LIST}/${lone.id}/attachable-records`);
      const grantee = [await eligible('grantee'), await attachable('grantee')];
      expect(grantee.map((r) => r.status)).toEqual([200, 200]);
      expect([
        text(grantee[0]).includes(`${tag} restricted-eligible`),
        text(grantee[1]).includes(`${tag} restricted-attachable`),
      ]).toEqual([true, true]);
      const reader = [await eligible('reader'), await attachable('reader')];
      expect(reader.map((r) => r.status)).toEqual([200, 200]);
      for (const res of reader) {
        expect(text(res)).not.toContain(`${tag} restricted`);
        expect(text(res)).not.toContain(id.restrictedEligible);
        expect(text(res)).not.toContain(id.restrictedAttachable);
        expect(text(res)).not.toContain(id.restrictedCase);
      }
    });

    it('pickers: the custody officers offered in the filters are those of entries the person reads', async () => {
      const officers = async (who: string) =>
        (
          (
            await as(who)
              .get('/stay-register/choices')
              .query({ register: 'SUSPENSION' })
          ).body as { officers: { id: string }[] }
        ).officers.map((o) => o.id);
      // The keeper holds a locked account and keeps this entry only: only a reader of the entry is offered them.
      expect(await officers('grantee')).toContain(id.keeper);
      expect(await officers('reader')).not.toContain(id.keeper);
    });

    it('import: a row that matches the entry says only "out of reach" and offers only to skip; the grantee is told which entry', async () => {
      const file = await sheet('grantee', 'layout');
      const preview = async (who: string) =>
        as(who)
          .post('/stay-register/import/preview')
          .attach('file', file.buffer, { filename: 'so.xlsx' });
      const duplicates = (res: request.Response) =>
        (
          res.body as {
            rows: {
              duplicate: { kind: string; entry?: { code: string } } | null;
            }[];
          }
        ).rows
          .map((row) => row.duplicate)
          .filter((d) => d !== null);
      const readerSees = await preview('reader');
      expect(readerSees.status).toBe(200);
      const told = duplicates(readerSees);
      expect(told.some((d) => d?.kind === 'OUT_OF_REACH')).toBe(true);
      for (const duplicate of told) {
        if (duplicate?.kind === 'OUT_OF_REACH') {
          expect(duplicate).toEqual({
            kind: 'OUT_OF_REACH',
            choices: ['SKIP'],
          });
        }
        // Nothing of the restricted entry in what is said of ANY duplicate.
        expect(JSON.stringify(duplicate)).not.toContain(restricted.code);
        expect(JSON.stringify(duplicate)).not.toContain(restricted.id);
      }
      const granteeSees = duplicates(await preview('grantee'));
      expect(granteeSees.some((d) => d?.entry?.code === restricted.code)).toBe(
        true,
      );
    });

    it('bells: the officer who may not read the case is not told, at the time of sending, the one who may is', async () => {
      // One entry in force per case: each of the three has a case of its own, two of them restricted.
      const kept = async (who: string) =>
        entryRow(`bell-${who}`, {
          caseId: (await restrictedForGrantee(`bell-case-${who}`)).id,
          everLinked: true,
          source: 'FROM_CASE',
          custodyOfficerId: id[who],
          decisionNumber: `${tag}/bell-${who}`,
        });
      const byReader = await kept('reader');
      const byGrantee = await kept('grantee');
      const control = await entryRow('bell-control', {
        caseId: (await mkCase('bell-case-control', 'NORMAL')).id,
        everLinked: true,
        source: 'FROM_CASE',
        custodyOfficerId: id.reader,
        decisionNumber: `${tag}/bell-control`,
      });
      const told = await stayAlertRecipients(
        db as unknown as PrismaService,
        db as never,
        [byReader.id, byGrantee.id, control.id],
      );
      // The reader is the leader of team A too, and holds the register: only the restricted case keeps them out.
      expect(told.get(byReader.id)).toEqual([]);
      expect(told.get(byGrantee.id)).toEqual([id.grantee]);
      expect(told.get(control.id)).toEqual([id.reader]);
    });
  });

  // ------------------------------------------------------------------------------------------------------------------
  // Paths that are not a read of the register but say something of an entry: what they say follows the same policy.
  // ------------------------------------------------------------------------------------------------------------------
  describe('commands that name an entry the person may not read', () => {
    it('"Gắn hồ sơ gốc" to a record whose entry in force is out of the reach of the person says it is held, and does not name the entry', async () => {
      const held = await entryRow('held-by-b', {
        assignedTeamId: id.B,
        caseId: id.heldByB,
        everLinked: true,
        source: 'FROM_CASE',
        custodyOfficerId: null,
        decisionNumber: `${tag}/held-by-b`,
      });
      const lone = await entryRow('lone-scoped', { custodyOfficerId: null });
      const res = await as('scoped').post(`${LIST}/${lone.id}/attach`).send({
        recordId: id.heldByB,
        expectedUpdatedAt: lone.updatedAt.toISOString(),
      });
      // The person cannot read the entry of team B: neither its code nor its id is told.
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(text(res)).not.toContain(held.code);
      expect(text(res)).not.toContain(held.id);
      expect(
        (await db.stayEntry.findUniqueOrThrow({ where: { id: lone.id } }))
          .caseId,
      ).toBeNull();
    });

    it('the suggestion of "the limitation set by hand the time before" is not told when that entry is out of the reach of the person', async () => {
      const record = await mkCase('suggestion', 'NORMAL');
      const before = await entryRow('before', {
        assignedTeamId: id.B,
        caseId: record.id,
        everLinked: true,
        source: 'FROM_CASE',
        custodyOfficerId: null,
        decisionNumber: `${tag}/before`,
        status: 'RESTORED',
        endedAt: new Date(),
        limitationMode: 'MANUAL',
        limitationEndsOn: new Date('2031-01-01T00:00:00.000Z'),
        limitationAdjustReason: `${tag} REASON-SECRET`,
      });
      const opened = await entryRow('opened', {
        caseId: record.id,
        everLinked: true,
        source: 'FROM_CASE',
        custodyOfficerId: null,
        decisionNumber: `${tag}/opened`,
      });
      const suggestions = await app
        .get(StayLimitationService)
        .openingSuggestions(db as never, { entry: opened }, id.scoped);
      expect(JSON.stringify(suggestions)).not.toContain(before.code);
      expect(JSON.stringify(suggestions)).not.toContain('REASON-SECRET');
      expect(suggestions.previousManualLimitation).toBeNull();
    });
  });
});
