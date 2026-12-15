import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PrismaClient, type Prisma, type StayEntry } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuditService } from '../audit/audit.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { DataScopeInterceptor } from '../auth/interceptors/data-scope.interceptor';
import { UnitScopeService } from '../auth/services/unit-scope.service';
import { dangKyBoLocLoi } from '../common/filters/dang-ky-bo-loc-loi';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { PrismaService } from '../prisma/prisma.service';
import { TeamsService } from '../teams/teams.service';
import { StayEntryCommandService } from './stay-entry-command.service';
import { StayEntryQueryService } from './stay-entry-query.service';
import { StayLimitationService } from './stay-limitation.service';
import { StayLifecycleService } from './stay-lifecycle.service';
import { StayRegisterController } from './stay-register.controller';
import { StayRegisterService } from './stay-register.service';
import type { SheetLayout } from './stay-import/sheet-layout';
import { markDuplicates } from './stay-import/stay-import.duplicates';
import type { PreviewRow } from './stay-import/stay-import.row';
import { StayReviewService } from './stay-review.service';

/**
 * The write side of the case's field policy on the register (BR-18): no write, and no refusal of a write, tells a person
 * a cell they may not read, nor lets them write over it. Over HTTP on PostgreSQL. Each question is put to two entries
 * that differ only in their hidden values: the answer is the same.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const BASE = '/stay-register/entries';
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const ALL_RESTRICTED = [
  'crimeChinhId',
  'description',
  'capDoToiPham',
  'ngayXayRa',
  'assignedTeamId',
  'investigatorId',
  'soQuyetDinhKhoiTo',
  'ngayKhoiTo',
  'soQuyetDinhTamDinhChi',
  'ngayTamDinhChi',
  'lyDoTamDinhChiVuAn',
  'canCuTamDinhChiVuAn',
];

type Over = Partial<Prisma.StayEntryUncheckedCreateInput>;

run('Case field policy on the writes of the stay registers', () => {
  jest.setTimeout(120_000);
  const tag = `msw-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let db: PrismaClient;
  let app: INestApplication;
  let n = 0;

  const server = () => app.getHttpServer() as App;
  const send = (
    who: string,
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
  ) => {
    const sent = request(server())[method](path).set('x-user', id[who]);
    return body ? sent.send(body) : sent;
  };

  /** What the person is told: the status and the code. */
  const answer = (res: { status: number; body: unknown }) => ({
    status: res.status,
    code:
      (res.body as { error?: { code?: string } } | undefined)?.error?.code ??
      null,
  });

  /** A case entry, its case under the definition `definition` (a key of `id`). */
  const caseEntry = async (
    over: Over = {},
    definition = 'all',
  ): Promise<StayEntry> => {
    n += 1;
    const record = await db.case.create({
      data: {
        name: `${tag} case ${n}`,
        assignedTeamId: id.A,
        caseProvenance: 'DIRECT_DISCOVERY',
        fieldDefinitionVersionId: id[definition],
      },
    });
    return db.stayEntry.create({
      data: {
        code: `${tag}-E${n}`,
        register: 'SUSPENSION',
        recordKind: 'CASE',
        source: 'FROM_CASE',
        caseId: record.id,
        everLinked: true,
        crimeId: id.crime,
        content: `${tag} noidung`,
        receivedOn: day('2019-02-03'),
        occurredOn: day('2019-01-02'),
        severity: 'RAT_NGHIEM_TRONG',
        decisionNumber: `${tag}-QD-${n}`,
        decisionDate: day('2019-05-09'),
        assignedTeamId: id.A,
        custodyOfficerId: id.officer,
        limitationEndsOn: day('2034-01-02'),
        ...over,
      } as Prisma.StayEntryUncheckedCreateInput,
    });
  };

  /** Two entries of which the hidden values differ: decided and committed early, or late. */
  const EARLY: Over = {
    decisionDate: day('2019-05-09'),
    occurredOn: day('2019-01-02'),
  };
  const LATE: Over = {
    decisionDate: day('2019-09-09'),
    occurredOn: day('2019-04-04'),
  };

  const stored = (entryId: string) =>
    db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });
  const patch = (who: string, row: StayEntry, body: object) =>
    send(who, 'patch', `${BASE}/${row.id}`, {
      expectedUpdatedAt: row.updatedAt.toISOString(),
      ...body,
    });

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

    const keys = [
      ...[
        'read',
        'write',
        'edit',
        'delete',
        'restore',
        'recordReview',
        'adjustLimitation',
      ].map((action) => `${action}:SuspensionEntry`),
      'read:Case',
      'read_sensitive:CaseGovernance',
    ];
    const permission: Record<string, string> = {};
    for (const key of keys) {
      const [action, subject] = key.split(':');
      permission[key] = (
        await db.permission.upsert({
          where: { action_subject: { action, subject } },
          update: {},
          create: { action, subject },
        })
      ).id;
    }
    for (const key of ['A', 'B']) {
      id[key] = (
        await db.team.create({
          data: { code: `${tag}-${key}`, name: `${tag} ${key}` },
        })
      ).id;
    }
    const plain = keys.filter((key) => !key.startsWith('read_sensitive'));
    for (const [who, held, teamKey] of [
      ['officer', plain, 'A'],
      ['sensitive', keys, 'A'],
    ] as [string, string[], string][]) {
      const role = await db.role.create({ data: { name: `${tag}-${who}` } });
      await db.rolePermission.createMany({
        data: held.map((key) => ({
          roleId: role.id,
          permissionId: permission[key],
        })),
      });
      id[who] = (
        await db.user.create({
          data: {
            username: `${tag}-${who}`,
            firstName: `${who}name`,
            lastName: tag,
            passwordHash: 'x',
            roleId: role.id,
          },
        })
      ).id;
      await db.userTeam.create({
        data: { userId: id[who], teamId: id[teamKey] },
      });
    }
    id.crime = (
      await db.crime.create({
        data: {
          code: `${tag}-crime`,
          name: `${tag} toi`,
          articleNo: 999,
          chapter: 'XIV',
        },
      })
    ).id;
    for (const [key, restricted] of [
      ['all', ALL_RESTRICTED],
      ['dayOnly', ['ngayXayRa']],
      ['textOnly', ['description']],
    ] as [string, string[]][]) {
      id[key] = (
        await db.caseFieldDefinitionVersion.create({
          data: {
            code: `${tag}-${key}`,
            status: 'PUBLISHED',
            publishedAt: new Date(),
            authorId: id.officer,
            contentHash: `${tag}-${key}`,
            definition: {
              fields: [],
              fieldPolicies: restricted.map((field) => ({
                key: field,
                sensitivity: 'RESTRICTED',
              })),
            },
          },
        })
      ).id;
    }

    const prisma = db as unknown as PrismaService;
    const module = await Test.createTestingModule({
      controllers: [StayRegisterController],
      providers: [
        StayEntryCommandService,
        StayEntryQueryService,
        StayLimitationService,
        StayLifecycleService,
        StayReviewService,
        // A case entry is refused restoration before the door is asked anything.
        { provide: StayRegisterService, useValue: {} },
        AuditService,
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
    const own = { startsWith: tag };
    await db.stayEntry.deleteMany({
      where: { OR: [{ code: own }, { decisionNumber: own }] },
    });
    await db.case.deleteMany({ where: { name: own } });
    await db.caseFieldDefinitionVersion.deleteMany({ where: { code: own } });
    await db.crime.deleteMany({ where: { code: own } });
    await db.userTeam.deleteMany({ where: { user: { username: own } } });
    // The audit lines of the users stay: the log is append-only, so the users are removed only if it names them not.
    const users = await db.user.findMany({
      where: { username: own, auditLogs: { none: {} } },
      select: { id: true },
    });
    await db.user.deleteMany({
      where: { id: { in: users.map((user) => user.id) } },
    });
    await db.rolePermission.deleteMany({ where: { role: { name: own } } });
    await db.role.deleteMany({ where: { name: own, users: { none: {} } } });
    await db.team.deleteMany({ where: { code: own } });
    await db.$disconnect();
  });

  describe('an edit of the receipt day', () => {
    it.each(['2019-06-01', '2019-03-01'])(
      'is answered alike whatever the hidden decision day and offence day are (%s)',
      async (receivedOn) => {
        const answers: ReturnType<typeof answer>[] = [];
        for (const hidden of [EARLY, LATE]) {
          const row = await caseEntry(hidden);
          answers.push(answer(await patch('officer', row, { receivedOn })));
          expect((await stored(row.id)).decisionDate).toEqual(row.decisionDate);
        }
        expect(answers).toEqual([
          { status: 200, code: null },
          { status: 200, code: null },
        ]);
      },
    );

    it('is still checked for who reads those days', async () => {
      const row = await caseEntry(EARLY);
      expect(
        answer(await patch('sensitive', row, { receivedOn: '2019-06-01' })),
      ).toEqual({ status: 400, code: 'STAY_DECISION_DATE_BEFORE_RECEIPT' });
    });
  });

  it('an edit does not say whether a hidden required cell is empty', async () => {
    const answers: ReturnType<typeof answer>[] = [];
    for (const content of [null, `${tag} noidung`]) {
      const row = await caseEntry({ source: 'MANUAL', content });
      answers.push(answer(await patch('officer', row, { note: 'x' })));
    }
    expect(answers).toEqual([
      { status: 200, code: null },
      { status: 200, code: null },
    ]);
    const empty = await caseEntry({ source: 'MANUAL', content: null });
    expect(answer(await patch('sensitive', empty, { note: 'x' }))).toEqual({
      status: 400,
      code: 'STAY_REQUIRED_FIELD_MISSING',
    });
  });

  // "Cập nhật" of an Excel import writes an officer name that matches no account: the officer cell, under its policy.
  it('takes an officer name from who reads the officer, and from nobody else', async () => {
    const commands = app.get(StayEntryCommandService);
    const answers: { status: number; name: string | null }[] = [];
    for (const who of ['officer', 'sensitive']) {
      const row = await caseEntry({ custodyOfficerId: null });
      const status = await commands
        .update(
          { id: id[who] },
          null,
          row.id,
          { expectedUpdatedAt: row.updatedAt },
          new Date(),
          undefined,
          { custodyOfficerName: 'Không Tài Khoản' },
        )
        .then(() => 200)
        .catch((error: { getStatus(): number }) => error.getStatus());
      answers.push({
        status,
        name: (await stored(row.id)).custodyOfficerName,
      });
    }
    expect(answers).toEqual([
      { status: 403, name: null },
      { status: 200, name: 'Không Tài Khoản' },
    ]);
  });

  describe('a review', () => {
    it('dated between the two hidden decision days is answered alike', async () => {
      const review = async (who: string, hidden: Over) => {
        const row = await caseEntry(hidden);
        return answer(
          await send(who, 'post', `${BASE}/${row.id}/reviews`, {
            expectedUpdatedAt: row.updatedAt.toISOString(),
            reviewedOn: '2019-06-01',
            conclusionId: 'x',
          }),
        );
      };
      const unknown = { status: 400, code: 'STAY_DIRECTORY_ENTRY_UNKNOWN' };
      expect(await review('officer', EARLY)).toEqual(unknown);
      expect(await review('officer', LATE)).toEqual(unknown);
      expect(await review('sensitive', LATE)).toEqual({
        status: 400,
        code: 'STAY_REVIEW_DATE_BEFORE_DECISION',
      });
    });

    it('overdue says nothing of a hidden decision day', async () => {
      const today = new Date().toISOString().slice(0, 10);
      const overdue = async (who: string, decisionDate: Date) => {
        const row = await caseEntry({ decisionDate });
        const res = await send(who, 'get', `${BASE}/${row.id}/reviews`);
        expect(res.status).toBe(200);
        return (res.body as { overdue: boolean }).overdue;
      };
      for (const [who, expected] of [
        ['officer', [false, false]],
        ['sensitive', [true, false]],
      ] as const) {
        expect([
          await overdue(who, day('2019-05-09')),
          await overdue(who, day(today)),
        ]).toEqual(expected);
      }
    });
  });

  describe.each([
    ['manual', { endsOn: '2085-01-01', reason: 'x' }],
    ['not-applicable', { reason: 'x' }],
    ['recompute', {}],
  ])('the limitation command %s', (command, body) => {
    const post = (who: string, row: StayEntry) =>
      send(who, 'post', `${BASE}/${row.id}/limitation/${command}`, {
        expectedUpdatedAt: row.updatedAt.toISOString(),
        ...body,
      });

    it.each(['all', 'dayOnly'])(
      'is refused to who may not read the limitation or what it is computed from (%s), writing nothing',
      async (definition) => {
        for (const limitationEndsOn of [day('2034-01-02'), null]) {
          const row = await caseEntry(
            { limitationEndsOn, limitationMode: 'MANUAL' },
            definition,
          );
          const before = await db.case.findUniqueOrThrow({
            where: { id: row.caseId! },
          });
          expect((await post('officer', row)).status).toBe(403);
          expect(await stored(row.id)).toEqual(row);
          expect(
            await db.case.findUniqueOrThrow({ where: { id: row.caseId! } }),
          ).toEqual(before);
        }
      },
    );

    it('is served to who reads it', async () => {
      const row = await caseEntry({ limitationMode: 'MANUAL' });
      expect((await post('sensitive', row)).status).toBe(200);
    });
  });

  it('the reply of a limitation command is masked where the command is allowed', async () => {
    const row = await caseEntry({}, 'textOnly');
    const res = await send(
      'officer',
      'post',
      `${BASE}/${row.id}/limitation/manual`,
      {
        expectedUpdatedAt: row.updatedAt.toISOString(),
        endsOn: '2085-01-01',
        reason: 'x',
      },
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      limitationEndsOn: '2085-01-01T00:00:00.000Z',
      content: null,
    });
  });

  it('delete and restore are refused alike whatever is hidden', async () => {
    const told: ReturnType<typeof answer>[][] = [];
    for (const hidden of [EARLY, { ...LATE, severity: null }]) {
      const row = await caseEntry(hidden);
      told.push([
        answer(
          await send('officer', 'get', `${BASE}/${row.id}/deletion-impact`),
        ),
        answer(
          await send(
            'officer',
            'delete',
            `${BASE}/${row.id}?expectedUpdatedAt=${row.updatedAt.toISOString()}`,
          ),
        ),
        answer(
          await send('officer', 'post', `${BASE}/${row.id}/restore`, {
            expectedUpdatedAt: row.updatedAt.toISOString(),
            restoreDecisionNumber: '1',
            restoreDecisionDate: '2019-06-01',
            restoreBasis: 'b',
          }),
        ),
      ]);
    }
    expect(told[1]).toEqual(told[0]);
    expect(told[0].map((a) => a.code)).toEqual([
      'STAY_DELETE_EVER_LINKED',
      'STAY_DELETE_EVER_LINKED',
      // SPEC section 2, row 7: restoring an entry of a case needs the right to change that case ("restore + sửa được hồ sơ
      // gốc"); this officer may only read cases, so the door is "forbidden", whatever the hidden cells are. (The code
      // STAY_RESTORE_RECORD_UNSUPPORTED went when a case became restorable, Task 86.)
      'FORBIDDEN',
    ]);
  });

  describe('a duplicate of an entry whose matching cells are hidden', () => {
    const typed = (who: string, decisionNumber: string, more: object = {}) =>
      send(who, 'post', BASE, {
        register: 'SUSPENSION',
        recordKind: 'CASE',
        crimeId: id.crime,
        content: 'x',
        decisionNumber,
        decisionDate: '2019-05-09',
        assignedTeamId: id.A,
        ...more,
      });
    /** What the saved entry records of the duplicates its person was not told of: history row, then audit line. */
    const recorded = async (entryId: string) => {
      const history = await db.stayEntryChange.findFirstOrThrow({
        where: { entryId, kind: 'CREATE' },
      });
      const line = await db.auditLog.findFirstOrThrow({
        where: { subjectId: entryId, action: 'STAY_ENTRY_CREATED' },
      });
      return [
        (history.newValue as { duplicateOf?: string[] }).duplicateOf,
        (line.metadata as { duplicateOf?: string[] }).duplicateOf,
      ];
    };
    const created = (res: { body: unknown }) =>
      (res.body as { entry: { id: string } }).entry.id;

    it.each([
      ['saved plainly', {}],
      ['saved with "Vẫn lưu"', { confirmDuplicate: true }],
    ])(
      'is not told to who may not read them, and is recorded (%s)',
      async (_name, more) => {
        const hidden = await caseEntry();
        const right = await typed('officer', hidden.decisionNumber!, more);
        const wrong = await typed('officer', `${tag}-none-${n}`, more);
        expect([answer(right), answer(wrong)]).toEqual([
          { status: 201, code: null },
          { status: 201, code: null },
        ]);
        // The audit log is read with `read:AuditLog`, which gives no sensitive access: nothing of it there.
        expect(await recorded(created(right))).toEqual([
          [hidden.id],
          undefined,
        ]);
        expect(await recorded(created(wrong))).toEqual([undefined, undefined]);
      },
    );

    it('is refused naming the entry to who reads them', async () => {
      const hidden = await caseEntry();
      const res = await typed('sensitive', hidden.decisionNumber!);
      expect(answer(res)).toEqual({
        status: 409,
        code: 'STAY_DUPLICATE_DECISION',
      });
      expect(JSON.stringify(res.body)).toContain(hidden.code);
    });

    it('does not hide an entry of the same decision the person does read', async () => {
      const hidden = await caseEntry();
      const own = await typed('officer', hidden.decisionNumber!);
      const again = await typed('officer', hidden.decisionNumber!);
      expect(again.status).toBe(409);
      const text = JSON.stringify(again.body);
      expect(text).toContain((own.body as { entry: StayEntry }).entry.code);
      expect(text).not.toContain(hidden.code);
    });

    /** What the detail of `entryId` shows `who` as the other entries of the same decision. */
    const duplicatesOf = async (who: string, entryId: string) =>
      (
        (await send(who, 'get', `${BASE}/${entryId}`).expect(200)).body as {
          duplicates: { id: string; code: string }[];
        }
      ).duplicates;
    const named = ({ id: entryId, code }: { id: string; code: string }) => ({
      id: entryId,
      code,
    });

    it('is warned of on the detail of either entry to who reads the matching cells of both, to nobody else', async () => {
      const hidden = await caseEntry();
      const saved = await stored(
        created(await typed('officer', hidden.decisionNumber!)),
      );
      expect(await duplicatesOf('sensitive', saved.id)).toEqual([
        named(hidden),
      ]);
      expect(await duplicatesOf('sensitive', hidden.id)).toEqual([
        named(saved),
      ]);
      // The other entry hides the match from them, or this one does.
      expect(await duplicatesOf('officer', saved.id)).toEqual([]);
      expect(await duplicatesOf('officer', hidden.id)).toEqual([]);
    });

    it('is warned of to who only has other cells of the case restricted', async () => {
      const other = await caseEntry({}, 'textOnly');
      const saved = created(
        await typed('officer', other.decisionNumber!, {
          confirmDuplicate: true,
        }),
      );
      expect(await duplicatesOf('officer', saved)).toEqual([named(other)]);
    });

    it('is not warned of with an entry the person does not reach', async () => {
      const elsewhere = await caseEntry({}, 'textOnly');
      await db.case.update({
        where: { id: elsewhere.caseId! },
        data: { assignedTeamId: id.B },
      });
      const saved = created(
        await typed('officer', elsewhere.decisionNumber!, {
          confirmDuplicate: true,
        }),
      );
      expect(await duplicatesOf('officer', saved)).toEqual([]);
    });

    it('is not marked on a row of an import preview', async () => {
      const hidden = await caseEntry();
      const previewed = async (who: string, decisionNumber: string) => {
        const row = {
          rowNumber: 2,
          entry: {
            decisionNumber,
            decisionDate: '2019-05-09',
            assignedTeamId: id.A,
          },
          accused: null,
          errors: [],
          warnings: [],
          duplicate: null,
          mergedInto: null,
          mergedRows: [],
        } as unknown as PreviewRow;
        await markDuplicates(db as unknown as PrismaService, [row], {
          layout: {
            register: 'SUSPENSION',
            recordKind: 'CASE',
          } as SheetLayout,
          columns: [],
          actorId: id[who],
        });
        return row.duplicate;
      };
      expect(await previewed('officer', hidden.decisionNumber!)).toBeNull();
      expect(await previewed('officer', `${tag}-none`)).toBeNull();
      expect(
        await previewed('sensitive', hidden.decisionNumber!),
      ).toMatchObject({ entry: { code: hidden.code } });
    });
  });

  describe('what "Cập nhật" would change on an entry whose case hides some cells', () => {
    const updateFor = async (who: string, entry: StayEntry) => {
      const row = {
        rowNumber: 2,
        entry: {
          decisionNumber: entry.decisionNumber,
          decisionDate: '2019-05-09',
          assignedTeamId: id.A,
          content: `${tag} nội dung mới`,
          occurredOn: '2015-01-01',
        },
        accused: null,
        errors: [],
        warnings: [],
        duplicate: null,
        mergedInto: null,
        mergedRows: [],
      } as unknown as PreviewRow;
      await markDuplicates(db as unknown as PrismaService, [row], {
        layout: { register: 'SUSPENSION', recordKind: 'CASE' } as SheetLayout,
        columns: [],
        actorId: id[who],
        refs: {
          labels: new Map(),
          limitationYears: {
            IT_NGHIEM_TRONG: 5,
            NGHIEM_TRONG: 10,
            RAT_NGHIEM_TRONG: 15,
            DAC_BIET_NGHIEM_TRONG: 20,
          },
        },
        today: new Date('2026-12-15T03:00:00.000Z'),
      });
      return row.duplicate && 'update' in row.duplicate
        ? row.duplicate.update
        : undefined;
    };

    it('names a cell the person may not read and tells nothing of it, not even whether it differs', async () => {
      const entry = await caseEntry({}, 'dayOnly');
      const seen = await updateFor('officer', entry);

      expect(seen?.cells).toEqual([
        { field: 'content', from: `${tag} noidung`, to: `${tag} nội dung mới` },
        { field: 'occurredOn', from: null, to: null, hidden: true },
      ]);
      // The limitation is computed from the day of the offence: it is hidden with it.
      expect(JSON.stringify(seen)).not.toContain('2019-01-02');
      expect(JSON.stringify(seen)).not.toContain('2034-01-02');
    });

    it('tells every value to who may read the cells', async () => {
      const entry = await caseEntry({}, 'dayOnly');
      const seen = await updateFor('sensitive', entry);

      expect(seen?.cells.map((c) => [c.field, c.from, c.to])).toEqual([
        ['content', `${tag} noidung`, `${tag} nội dung mới`],
        ['occurredOn', '2019-01-02', '2015-01-01'],
        ['limitationEndsOn', '2034-01-02', '2030-01-01'],
      ]);
    });
  });

  describe('an edit of the case that its entry follows', () => {
    const follow = async (who: string, hidden: Over) => {
      const row = await caseEntry(hidden);
      await db.case.update({
        where: { id: row.caseId! },
        data: {
          capDoToiPham: row.severity,
          ngayXayRa: row.occurredOn,
          receiveDate: day('2019-06-01'),
        },
      });
      await db.$transaction((tx) =>
        new StayLimitationService(
          new AuditService(db as unknown as PrismaService),
        ).syncFromParent(
          tx,
          { kind: 'CASE', id: row.caseId! },
          { id: id[who] },
        ),
      );
      return (await stored(row.id)).receivedOn;
    };

    it('is not refused for a hidden day of the entry', async () => {
      for (const hidden of [EARLY, LATE]) {
        expect(await follow('officer', hidden)).toEqual(day('2019-06-01'));
      }
    });

    it('is still checked for who reads those days', async () => {
      await expect(follow('sensitive', EARLY)).rejects.toMatchObject({
        code: 'STAY_DECISION_DATE_BEFORE_RECEIPT',
      });
    });
  });
});
