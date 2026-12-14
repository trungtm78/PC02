import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import {
  ANY_PERMISSIONS_KEY,
  PERMISSIONS_KEY,
} from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { DataScopeInterceptor } from '../auth/interceptors/data-scope.interceptor';
import { UnitScopeService } from '../auth/services/unit-scope.service';
import { dangKyBoLocLoi } from '../common/filters/dang-ky-bo-loc-loi';
import { FEATURE_FLAG_KEY } from '../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { FeatureFlagGuard } from '../feature-flags/guards/feature-flag.guard';
import { PrismaService } from '../prisma/prisma.service';
import { StayCaseMask } from './stay-case-mask';
import { StayEntryCommandService } from './stay-entry-command.service';
import {
  entryNotFound,
  StayEntryQueryService,
} from './stay-entry-query.service';
import { StayLifecycleService } from './stay-lifecycle.service';
import { StayRegisterController } from './stay-register.controller';
import { StayReviewService } from './stay-review.service';

/**
 * The routes of the two stay registers (AC-74, AC-81): behind the `stay-register` switch, a permission of the register
 * actually addressed on every route, and the services given the person and the scope of the request. The guards, the
 * scope interceptor, the validation pipe and the error filters are the real ones; the services are replaced.
 */
type Method = 'get' | 'post' | 'patch' | 'delete';
type Register = 'SUSPENSION' | 'DISCONTINUATION';
const SUBJECT: Record<Register, string> = {
  SUSPENSION: 'SuspensionEntry',
  DISCONTINUATION: 'DiscontinuationEntry',
};
const OTHER: Record<Register, Register> = {
  SUSPENSION: 'DISCONTINUATION',
  DISCONTINUATION: 'SUSPENSION',
};
const REGISTERS: Register[] = ['SUSPENSION', 'DISCONTINUATION'];
const STAMP = '2026-12-13T03:00:00.000Z';
const BASE = '/stay-register/entries';

interface Route {
  handler: string;
  method: Method;
  action:
    | 'read'
    | 'write'
    | 'edit'
    | 'delete'
    | 'restore'
    | 'recordReview'
    | 'adjustLimitation';
  path: (register: Register) => string;
  body?: (register: Register) => object;
  status: number;
  reaches:
    | 'list'
    | 'listStats'
    | 'detail'
    | 'entryHistory'
    | 'create'
    | 'update'
    | 'deletionImpact'
    | 'remove'
    | 'deletionWithDataImpact'
    | 'deleteWithData'
    | 'history'
    | 'record'
    | 'correct'
    | 'restore'
    | 'recogniseExpiry'
    | 'adjustLimitation'
    | 'archive'
    | 'unarchive';
}

const ROUTES: Route[] = [
  {
    handler: 'list',
    method: 'get',
    action: 'read',
    path: (r) => `${BASE}?register=${r}&recordKind=CASE`,
    status: 200,
    reaches: 'list',
  },
  {
    handler: 'listStats',
    method: 'get',
    action: 'read',
    path: (r) => `${BASE}/list-stats?register=${r}&recordKind=CASE`,
    status: 200,
    reaches: 'listStats',
  },
  {
    handler: 'detail',
    method: 'get',
    action: 'read',
    path: () => `${BASE}/e1`,
    status: 200,
    reaches: 'detail',
  },
  {
    handler: 'entryHistory',
    method: 'get',
    action: 'read',
    path: () => `${BASE}/e1/history`,
    status: 200,
    reaches: 'entryHistory',
  },
  {
    handler: 'create',
    method: 'post',
    action: 'write',
    path: () => BASE,
    body: (r) => ({ register: r, recordKind: 'CASE' }),
    status: 201,
    reaches: 'create',
  },
  {
    handler: 'update',
    method: 'patch',
    action: 'edit',
    path: () => `${BASE}/e1`,
    body: () => ({ expectedUpdatedAt: STAMP, note: 'x' }),
    status: 200,
    reaches: 'update',
  },
  {
    handler: 'deletionImpact',
    method: 'get',
    action: 'delete',
    path: () => `${BASE}/e1/deletion-impact`,
    status: 200,
    reaches: 'deletionImpact',
  },
  {
    handler: 'remove',
    method: 'delete',
    action: 'delete',
    path: () => `${BASE}/e1?expectedUpdatedAt=${STAMP}`,
    status: 200,
    reaches: 'remove',
  },
  {
    handler: 'deletionWithDataImpact',
    method: 'get',
    action: 'delete',
    path: () => `${BASE}/e1/deletion-with-data-impact`,
    status: 200,
    reaches: 'deletionWithDataImpact',
  },
  {
    handler: 'removeWithData',
    method: 'delete',
    action: 'delete',
    path: () => `${BASE}/e1/with-data`,
    body: () => ({ confirmCode: 'TDC-2026-00001', expectedUpdatedAt: STAMP }),
    status: 200,
    reaches: 'deleteWithData',
  },
  {
    handler: 'reviewHistory',
    method: 'get',
    action: 'read',
    path: () => `${BASE}/e1/reviews`,
    status: 200,
    reaches: 'history',
  },
  {
    handler: 'recordReview',
    method: 'post',
    action: 'recordReview',
    path: () => `${BASE}/e1/reviews`,
    body: () => ({ expectedUpdatedAt: STAMP, conclusionId: 'd1' }),
    status: 201,
    reaches: 'record',
  },
  {
    handler: 'correctReview',
    method: 'post',
    action: 'recordReview',
    path: () => `${BASE}/e1/reviews/r1/correction`,
    body: () => ({ expectedUpdatedAt: STAMP, content: 'x' }),
    status: 201,
    reaches: 'correct',
  },
  {
    handler: 'restore',
    method: 'post',
    action: 'restore',
    path: () => `${BASE}/e1/restore`,
    body: () => ({
      expectedUpdatedAt: STAMP,
      restoreDecisionNumber: '12/QĐ-PH',
      restoreDecisionDate: '2026-12-10',
      restoreBasis: 'b',
    }),
    status: 200,
    reaches: 'restore',
  },
  {
    handler: 'recogniseExpiry',
    method: 'post',
    action: 'restore',
    path: () => `${BASE}/e1/recognise-expiry`,
    body: () => ({
      expectedUpdatedAt: STAMP,
      decisionNumber: '40/QĐ-HTH',
      decisionDate: '2026-12-10',
      reason: 'b',
    }),
    status: 200,
    reaches: 'recogniseExpiry',
  },
  {
    handler: 'setLimitationByHand',
    method: 'post',
    action: 'adjustLimitation',
    path: () => `${BASE}/e1/limitation/manual`,
    body: () => ({
      expectedUpdatedAt: STAMP,
      endsOn: '2030-03-08',
      reason: 'r',
    }),
    status: 200,
    reaches: 'adjustLimitation',
  },
  {
    handler: 'markLimitationNotApplicable',
    method: 'post',
    action: 'adjustLimitation',
    path: () => `${BASE}/e1/limitation/not-applicable`,
    body: () => ({ expectedUpdatedAt: STAMP, reason: 'r' }),
    status: 200,
    reaches: 'adjustLimitation',
  },
  {
    handler: 'recomputeLimitation',
    method: 'post',
    action: 'adjustLimitation',
    path: () => `${BASE}/e1/limitation/recompute`,
    body: () => ({ expectedUpdatedAt: STAMP }),
    status: 200,
    reaches: 'adjustLimitation',
  },
  {
    handler: 'archive',
    method: 'post',
    action: 'edit',
    path: () => `${BASE}/e1/archive`,
    body: () => ({ expectedUpdatedAt: STAMP }),
    status: 200,
    reaches: 'archive',
  },
  {
    handler: 'unarchive',
    method: 'post',
    action: 'edit',
    path: () => `${BASE}/e1/unarchive`,
    body: () => ({ expectedUpdatedAt: STAMP }),
    status: 200,
    reaches: 'unarchive',
  },
];

/** The three commands on the limitation of an entry. */
const LIMITATION_COMMANDS = [
  'setLimitationByHand',
  'markLimitationNotApplicable',
  'recomputeLimitation',
];

/** The reads of one entry: the read policy inside the services decides them, not the controller. */
const DECIDED_BY_THE_READ_POLICY = ['detail', 'entryHistory', 'reviewHistory'];

describe('StayRegisterController: what each route declares', () => {
  const handlerOf = (name: string) =>
    Object.getOwnPropertyDescriptor(StayRegisterController.prototype, name)!
      .value as object;

  it('sits at stay-register/entries, behind sign-in, the feature switch and the permission guard', () => {
    expect(Reflect.getMetadata(PATH_METADATA, StayRegisterController)).toBe(
      'stay-register/entries',
    );
    expect(
      Reflect.getMetadata(GUARDS_METADATA, StayRegisterController),
    ).toEqual([JwtAuthGuard, FeatureFlagGuard, PermissionsGuard]);
    expect(Reflect.getMetadata(FEATURE_FLAG_KEY, StayRegisterController)).toBe(
      'stay-register',
    );
  });

  it.each(ROUTES)(
    '$handler asks for $action of either register, then of the register addressed',
    ({ handler, action }) => {
      const any = (
        Reflect.getMetadata(ANY_PERMISSIONS_KEY, handlerOf(handler)) as {
          action: string;
          subject: string;
        }[]
      )
        .map((rule) => `${rule.action}:${rule.subject}`)
        .sort();
      expect(any).toEqual([
        `${action}:DiscontinuationEntry`,
        `${action}:SuspensionEntry`,
      ]);
      expect(
        Reflect.getMetadata(PERMISSIONS_KEY, handlerOf(handler)),
      ).toBeUndefined();
    },
  );

  it('has no route beyond these', () => {
    const routes = Object.getOwnPropertyNames(StayRegisterController.prototype)
      .filter((name) => name !== 'constructor')
      .filter(
        (name) =>
          Reflect.getMetadata(METHOD_METADATA, handlerOf(name)) !== undefined,
      );
    expect(routes.sort()).toEqual(ROUTES.map((r) => r.handler).sort());
  });
});

describe('StayRegisterController (HTTP, real guards)', () => {
  let app: INestApplication;
  const commands = {
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    deletionImpact: jest.fn(),
    adjustLimitation: jest.fn(),
    restore: jest.fn(),
    restoreCase: jest.fn(),
    recogniseExpiry: jest.fn(),
  };
  const queries = {
    list: jest.fn(),
    listStats: jest.fn(),
    detail: jest.fn(),
    entryHistory: jest.fn(),
    duplicatesOf: jest.fn().mockResolvedValue([]),
    linksOf: jest.fn().mockResolvedValue({ previous: null, continuedBy: null }),
    mayRead: jest.fn(),
  };
  const reviews = {
    history: jest.fn(),
    record: jest.fn(),
    correct: jest.fn(),
  };
  const lifecycle = {
    archive: jest.fn(),
    unarchive: jest.fn(),
    deletionWithDataImpact: jest.fn(),
    deleteWithData: jest.fn(),
  };
  const services = { ...commands, ...queries, ...reviews, ...lifecycle };
  const scope = {
    teamIds: ['t-1'],
    userIds: ['u-1'],
    writableTeamIds: ['t-1'],
    writableUserIds: ['u-1'],
  };
  const resolveScope = jest.fn();
  let switchedOn = true;
  let held: string[] = [];
  let signedIn: { id: string; role?: string; roleId: string } = {
    id: 'u-1',
    role: 'OFFICER',
    roleId: 'role-1',
  };

  const rolePermissions = () =>
    held.map((key) => {
      const [action, subject] = key.split(':');
      return { permission: { action, subject, conditions: null } };
    });

  const http = () => app.getHttpServer() as App;

  const holding = (action: string, ...registers: Register[]) => {
    held = registers.map((r) => `${action}:${SUBJECT[r]}`);
  };

  const send = (route: Route, register: Register) => {
    const sent = request(http())[route.method](route.path(register));
    return route.body ? sent.send(route.body(register)) : sent;
  };

  const reached = () =>
    Object.values({ ...commands, ...reviews, ...lifecycle }).reduce(
      (n, f) => n + f.mock.calls.length,
      0,
    ) +
    queries.list.mock.calls.length +
    queries.listStats.mock.calls.length;

  const listPage = (items: object[]) => ({
    items,
    total: items.length,
    page: 1,
    pageSize: 20,
  });
  /** What the query service finds: the page, and the mask of its rows (here hiding nothing). */
  const found = (items: object[]) => ({
    ...listPage(items),
    mask: new StayCaseMask(new Map()),
  });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [StayRegisterController],
      providers: [
        { provide: StayEntryCommandService, useValue: commands },
        { provide: StayEntryQueryService, useValue: queries },
        { provide: StayReviewService, useValue: reviews },
        { provide: StayLifecycleService, useValue: lifecycle },
        {
          provide: FeatureFlagsService,
          useValue: {
            isEnabled: (key: string) =>
              Promise.resolve(key === 'stay-register' && switchedOn),
          },
        },
        {
          provide: PrismaService,
          useValue: {
            rolePermission: {
              findMany: () => Promise.resolve(rolePermissions()),
            },
            systemSetting: { findMany: () => Promise.resolve([]) },
            user: {
              findUnique: () =>
                Promise.resolve({
                  id: signedIn.id,
                  isActive: true,
                  role: { permissions: rolePermissions() },
                }),
            },
          },
        },
        { provide: UnitScopeService, useValue: { resolveScope } },
        { provide: APP_INTERCEPTOR, useClass: DataScopeInterceptor },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: {
          switchToHttp(): { getRequest(): { user?: unknown } };
        }) => {
          context.switchToHttp().getRequest().user = signedIn;
          return true;
        },
      })
      .compile();
    app = module.createNestApplication();
    // As main.ts sets them.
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
    await app.close();
  });

  /** An entry as a service gives it: `caseId` is a column of every entry, and the reply is masked by it. */
  const entryOf = (register: Register, more: object = {}) => ({
    id: 'e1',
    register,
    caseId: null,
    ...more,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    switchedOn = true;
    held = [];
    signedIn = { id: 'u-1', role: 'OFFICER', roleId: 'role-1' };
    resolveScope.mockResolvedValue(scope);
    for (const f of Object.values(services)) f.mockResolvedValue({ ok: true });
    commands.create.mockResolvedValue({ entry: entryOf('SUSPENSION') });
    commands.update.mockResolvedValue(entryOf('SUSPENSION'));
    commands.adjustLimitation.mockResolvedValue(entryOf('SUSPENSION'));
    commands.restore.mockResolvedValue({ entry: entryOf('SUSPENSION') });
    lifecycle.archive.mockResolvedValue(entryOf('SUSPENSION'));
    lifecycle.unarchive.mockResolvedValue(entryOf('SUSPENSION'));
    commands.recogniseExpiry.mockResolvedValue({
      outcome: 'RECORDED',
      entry: entryOf('SUSPENSION'),
      continuation: null,
    });
    queries.list.mockResolvedValue(found([]));
    queries.detail.mockResolvedValue(entryOf('SUSPENSION'));
    queries.mayRead.mockResolvedValue(true);
  });

  const entryIn = (register: Register) =>
    queries.detail.mockResolvedValue(entryOf(register));

  it.each(ROUTES)(
    '$handler is not there while the switch is off (404), whatever the person holds',
    async (route) => {
      switchedOn = false;
      holding(route.action, ...REGISTERS);
      await send(route, 'SUSPENSION').expect(404);
      expect(reached()).toBe(0);
      expect(queries.detail).not.toHaveBeenCalled();
    },
  );

  it.each(ROUTES)(
    '$handler refuses a person who holds $action of neither register (403)',
    async (route) => {
      held = ['read', 'write', 'edit', 'delete']
        .filter((action) => action !== route.action)
        .flatMap((action) => REGISTERS.map((r) => `${action}:${SUBJECT[r]}`));
      await send(route, 'SUSPENSION').expect(403);
      expect(reached()).toBe(0);
      expect(queries.detail).not.toHaveBeenCalled();
    },
  );

  // BR-18: the entry the discontinuation register gains is told only to who reads that register.
  it.each([true, false])(
    'recognising an expiry names the continuation entry only to who may read it (may read: %s)',
    async (reads) => {
      const route = ROUTES.find((r) => r.handler === 'recogniseExpiry')!;
      holding(route.action, 'SUSPENSION');
      queries.mayRead.mockResolvedValue(reads);
      commands.recogniseExpiry.mockResolvedValue({
        outcome: 'RECORDED',
        entry: entryOf('SUSPENSION'),
        continuation: { ...entryOf('DISCONTINUATION'), id: 'dc-9' },
      });
      const res = await send(route, 'SUSPENSION').expect(200);
      expect(queries.mayRead).toHaveBeenCalledWith(
        { id: 'u-1' },
        expect.objectContaining({ id: 'dc-9' }),
      );
      const body = res.body as {
        entry: unknown;
        continuation: { id: string } | null;
      };
      expect(body.continuation?.id ?? null).toBe(reads ? 'dc-9' : null);
      expect(body.entry).not.toBeNull();
    },
  );

  describe.each(REGISTERS)('the %s register', (register) => {
    it.each(ROUTES)(
      '$handler is served to a holder of $action of that register',
      async (route) => {
        holding(route.action, register);
        entryIn(register);
        await send(route, register).expect(route.status);
        expect(services[route.reaches]).toHaveBeenCalledTimes(1);
      },
    );

    // The reads of one entry are decided by the read policy inside their service (database specs).
    it.each(
      ROUTES.filter((r) => !DECIDED_BY_THE_READ_POLICY.includes(r.handler)),
    )(
      '$handler refuses a holder of $action of the OTHER register only (403)',
      async (route) => {
        holding(route.action, OTHER[register]);
        entryIn(register);
        await send(route, register).expect(403);
        expect(reached()).toBe(0);
      },
    );
  });

  it.each(
    ROUTES.filter((r) =>
      [
        'update',
        'deletionImpact',
        'remove',
        'deletionWithDataImpact',
        'removeWithData',
        'recordReview',
        'correctReview',
        'restore',
        'recogniseExpiry',
        'archive',
        'unarchive',
        ...LIMITATION_COMMANDS,
      ].includes(r.handler),
    ),
  )(
    '$handler answers "not found" with the code of the register when the entry is not readable',
    async (route) => {
      holding(route.action, ...REGISTERS);
      queries.detail.mockImplementation(() =>
        Promise.resolve().then(entryNotFound),
      );
      const res = await send(route, 'SUSPENSION').expect(404);
      expect((res.body as { error: { code: string } }).error.code).toBe(
        'STAY_ENTRY_NOT_FOUND',
      );
      expect(reached()).toBe(0);
    },
  );

  it('list hands the query service the reader by id only, and the filters as typed values', async () => {
    holding('read', 'SUSPENSION');
    const res = await request(http())
      .get(
        `${BASE}?register=SUSPENSION&recordKind=INCIDENT&page=3&archived=true`,
      )
      .expect(200);
    expect(queries.list).toHaveBeenCalledWith(
      { id: 'u-1' },
      {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        page: 3,
        archived: true,
      },
    );
    expect(res.body).toEqual(listPage([]));
  });

  it('list says of each row its limitation alert and what this person may do with it (AC-05)', async () => {
    held = ['read:SuspensionEntry', 'edit:SuspensionEntry'];
    resolveScope.mockResolvedValue(null);
    queries.list.mockResolvedValue(
      found([
        entryOf('SUSPENSION', {
          recordKind: 'CASE',
          status: 'ACTIVE',
          limitationMode: 'BY_OCCURRENCE',
          limitationEndsOn: new Date('2000-03-01T00:00:00.000Z'),
        }),
      ]),
    );
    const res = await request(http())
      .get(`${BASE}?register=SUSPENSION&recordKind=CASE`)
      .expect(200);
    const [row] = (res.body as { items: object[] }).items;
    expect(row).toMatchObject({
      id: 'e1',
      alert: { level: 'EXPIRED', timeLeft: { kind: 'OVERDUE' } },
      can: { edit: true, delete: false, restore: false },
    });
  });

  it('list reads archived=false as false', async () => {
    holding('read', 'SUSPENSION');
    await request(http())
      .get(`${BASE}?register=SUSPENSION&recordKind=CASE&archived=false`)
      .expect(200);
    expect(queries.list).toHaveBeenCalledWith(
      { id: 'u-1' },
      { register: 'SUSPENSION', recordKind: 'CASE', archived: false },
    );
  });

  it('list passes the search tags on as a list, one tag or several (AC-03)', async () => {
    holding('read', 'SUSPENSION');
    const listed = `${BASE}?register=SUSPENSION&recordKind=CASE`;
    await request(http()).get(`${listed}&tk=*~khoi`).expect(200);
    await request(http()).get(`${listed}&tk=*~khoi&tk=ma~TDC`).expect(200);
    expect(queries.list.mock.calls.map((call: unknown[]) => call[1])).toEqual([
      { register: 'SUSPENSION', recordKind: 'CASE', tk: ['*~khoi'] },
      { register: 'SUSPENSION', recordKind: 'CASE', tk: ['*~khoi', 'ma~TDC'] },
    ]);
  });

  it.each([
    'recordKind=CASE',
    'register=SUSPENSION',
    'register=OTHER&recordKind=CASE',
    'register=SUSPENSION&recordKind=PETITION',
    'register=SUSPENSION&recordKind=CASE&page=0',
    'register=SUSPENSION&recordKind=CASE&page=1.5',
    'register=SUSPENSION&recordKind=CASE&page=abc',
    'register=SUSPENSION&recordKind=CASE&archived=yes',
    'register=SUSPENSION&recordKind=CASE&teamId=t-2',
    'register=SUSPENSION&register=DISCONTINUATION&recordKind=CASE',
    `register=SUSPENSION&recordKind=CASE&tk=ma~${'a'.repeat(250)}`,
    `register=SUSPENSION&recordKind=CASE${'&tk=ma~a'.repeat(21)}`,
    'register=SUSPENSION&recordKind=CASE&search=khoi',
  ])('list refuses the query %s (400)', async (query) => {
    holding('read', ...REGISTERS);
    await request(http()).get(`${BASE}?${query}`).expect(400);
    expect(queries.list).not.toHaveBeenCalled();
  });

  it('list-stats hands the query service the reader by id only, and the filters and tags of the list as typed values (AC-04)', async () => {
    holding('read', 'SUSPENSION');
    const res = await request(http())
      .get(
        `${BASE}/list-stats?register=SUSPENSION&recordKind=INCIDENT&archived=true&status=RESTORED&linked=false&tk=*~khoi`,
      )
      .expect(200);
    expect(queries.listStats).toHaveBeenCalledWith(
      { id: 'u-1' },
      {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        archived: true,
        status: ['RESTORED'],
        linked: false,
        tk: ['*~khoi'],
      },
    );
    expect(queries.detail).not.toHaveBeenCalled();
    expect(res.body).toEqual({ ok: true });
  });

  it.each([
    'recordKind=CASE',
    'register=SUSPENSION&recordKind=CASE&page=2',
    'register=SUSPENSION&recordKind=CASE&sortBy=code',
    'register=SUSPENSION&recordKind=CASE&alertLevel=PURPLE',
    'register=DISCONTINUATION&recordKind=CASE&limitationState=SOON',
    'register=SUSPENSION&recordKind=CASE&decisionDateFrom=2026-03-02&decisionDateTo=2026-03-01',
  ])('list-stats refuses the query %s (400)', async (query) => {
    holding('read', ...REGISTERS);
    await request(http()).get(`${BASE}/list-stats?${query}`).expect(400);
    expect(queries.listStats).not.toHaveBeenCalled();
  });

  it('list-stats of the discontinuation register takes the limitation filter its cards stand for (S-03)', async () => {
    holding('read', 'DISCONTINUATION');
    await request(http())
      .get(
        `${BASE}/list-stats?register=DISCONTINUATION&recordKind=CASE&limitationState=RUNNING&limitationState=EXPIRED`,
      )
      .expect(200);
    expect(queries.listStats).toHaveBeenCalledWith(
      { id: 'u-1' },
      {
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
        limitationState: ['RUNNING', 'EXPIRED'],
      },
    );
  });

  it('detail asks the query service as the person signed in', async () => {
    holding('read', 'SUSPENSION');
    await request(http()).get(`${BASE}/e1`).expect(200);
    expect(queries.detail).toHaveBeenCalledWith({ id: 'u-1' }, 'e1');
  });

  it('detail carries the links of the entry to the one it continues and the one that continues it (BR-33)', async () => {
    holding('read', 'SUSPENSION');
    queries.linksOf.mockResolvedValueOnce({
      previous: null,
      continuedBy: { id: 'e9', code: 'DC-9' },
    });
    const res = await request(http()).get(`${BASE}/e1`).expect(200);
    expect((res.body as { links: unknown }).links).toEqual({
      previous: null,
      continuedBy: { id: 'e9', code: 'DC-9' },
    });
  });

  const actor = expect.objectContaining({
    id: 'u-1',
    ipAddress: expect.any(String) as string,
    userAgent: 'spec-agent',
  }) as object;

  it('create hands the command service the actor, the scope of the request and the body', async () => {
    holding('write', 'DISCONTINUATION');
    const body = {
      register: 'DISCONTINUATION',
      recordKind: 'CASE',
      content: 'c',
      requestKey: 'k-1',
      confirmDuplicate: true,
    };
    await request(http())
      .post(BASE)
      .set('User-Agent', 'spec-agent')
      .send(body)
      .expect(201);
    expect(commands.create).toHaveBeenCalledWith(actor, scope, body);
    expect(resolveScope).toHaveBeenCalledWith('u-1', 'OFFICER', false);
  });

  it('archive and unarchive hand the lifecycle service the actor, the scope, the id and the stamp', async () => {
    held = ['edit:SuspensionEntry'];
    const server = http();
    for (const [route, service] of [
      ['archive', lifecycle.archive],
      ['unarchive', lifecycle.unarchive],
    ] as const) {
      await request(server)
        .post(`${BASE}/e1/${route}`)
        .set('User-Agent', 'spec-agent')
        .send({ expectedUpdatedAt: STAMP })
        .expect(200);
      expect(service).toHaveBeenCalledWith(actor, scope, 'e1', STAMP);
    }
  });

  it.each(['archive', 'unarchive'])(
    '%s refuses a body without the stamp the screen read (400)',
    async (route) => {
      held = ['edit:SuspensionEntry'];
      await request(http()).post(`${BASE}/e1/${route}`).send({}).expect(400);
      expect(lifecycle.archive).not.toHaveBeenCalled();
      expect(lifecycle.unarchive).not.toHaveBeenCalled();
    },
  );

  it('the delete with data hands the lifecycle service the actor, the scope, the id, the code typed back and the stamp', async () => {
    held = ['delete:SuspensionEntry'];
    const server = http();
    await request(server)
      .get(`${BASE}/e1/deletion-with-data-impact`)
      .set('User-Agent', 'spec-agent')
      .expect(200);
    expect(lifecycle.deletionWithDataImpact).toHaveBeenCalledWith(
      actor,
      scope,
      'e1',
    );
    await request(server)
      .delete(`${BASE}/e1/with-data`)
      .set('User-Agent', 'spec-agent')
      .send({ confirmCode: 'TDC-2026-00001', expectedUpdatedAt: STAMP })
      .expect(200);
    expect(lifecycle.deleteWithData).toHaveBeenCalledWith(actor, scope, 'e1', {
      confirmCode: 'TDC-2026-00001',
      expectedUpdatedAt: STAMP,
    });
  });

  it.each([
    ['no code', { expectedUpdatedAt: STAMP }],
    ['no stamp', { confirmCode: 'TDC-2026-00001' }],
    ['a code that is not text', { confirmCode: 7, expectedUpdatedAt: STAMP }],
  ])(
    'the delete with data refuses a body with %s (400)',
    async (_name, body) => {
      held = ['delete:SuspensionEntry'];
      await request(http())
        .delete(`${BASE}/e1/with-data`)
        .send(body)
        .expect(400);
      expect(lifecycle.deleteWithData).not.toHaveBeenCalled();
    },
  );

  it('update, deletion impact and delete hand the command service the actor, the scope, the id and the stamp', async () => {
    held = ['edit:SuspensionEntry', 'delete:SuspensionEntry'];
    const server = http();
    await request(server)
      .patch(`${BASE}/e1`)
      .set('User-Agent', 'spec-agent')
      .send({ expectedUpdatedAt: STAMP, note: null })
      .expect(200);
    await request(server)
      .get(`${BASE}/e1/deletion-impact`)
      .set('User-Agent', 'spec-agent')
      .expect(200);
    await request(server)
      .delete(`${BASE}/e1?expectedUpdatedAt=${STAMP}`)
      .set('User-Agent', 'spec-agent')
      .expect(200);
    expect(commands.update).toHaveBeenCalledWith(actor, scope, 'e1', {
      expectedUpdatedAt: STAMP,
      note: null,
    });
    expect(commands.deletionImpact).toHaveBeenCalledWith(actor, scope, 'e1');
    expect(commands.remove).toHaveBeenCalledWith(actor, scope, 'e1', STAMP);
  });

  it('the review routes hand the review service the person, the scope, the ids and the body', async () => {
    held = ['read:SuspensionEntry', 'recordReview:SuspensionEntry'];
    const server = http();
    const body = {
      expectedUpdatedAt: STAMP,
      reviewedOn: '2026-12-11',
      period: 'YEAR',
      conclusionId: 'd1',
      content: 'c',
    };
    await request(server).get(`${BASE}/e1/reviews`).expect(200);
    await request(server)
      .post(`${BASE}/e1/reviews`)
      .set('User-Agent', 'spec-agent')
      .send(body)
      .expect(201);
    await request(server)
      .post(`${BASE}/e1/reviews/r1/correction`)
      .set('User-Agent', 'spec-agent')
      .send({ expectedUpdatedAt: STAMP, content: 'c' })
      .expect(201);
    expect(reviews.history).toHaveBeenCalledWith({ id: 'u-1' }, 'e1');
    expect(reviews.record).toHaveBeenCalledWith(actor, scope, 'e1', body);
    expect(reviews.correct).toHaveBeenCalledWith(actor, scope, 'e1', 'r1', {
      expectedUpdatedAt: STAMP,
      content: 'c',
    });
  });

  it('the limitation routes hand the command service the actor, the scope, the id and the command of the route', async () => {
    holding('adjustLimitation', 'SUSPENSION');
    const server = http();
    const post = (command: string, body: object) =>
      request(server)
        .post(`${BASE}/e1/limitation/${command}`)
        .set('User-Agent', 'spec-agent')
        .send(body)
        .expect(200);
    await post('manual', {
      expectedUpdatedAt: STAMP,
      endsOn: '2030-03-08',
      reason: 'r',
    });
    await post('not-applicable', { expectedUpdatedAt: STAMP, reason: 'r' });
    await post('recompute', { expectedUpdatedAt: STAMP });
    expect(commands.adjustLimitation.mock.calls).toEqual([
      [
        actor,
        scope,
        'e1',
        {
          kind: 'MANUAL',
          expectedUpdatedAt: STAMP,
          endsOn: '2030-03-08',
          reason: 'r',
        },
      ],
      [
        actor,
        scope,
        'e1',
        { kind: 'NOT_APPLICABLE', expectedUpdatedAt: STAMP, reason: 'r' },
      ],
      [actor, scope, 'e1', { kind: 'RECOMPUTE', expectedUpdatedAt: STAMP }],
    ]);
  });

  it.each<[string, object]>([
    ['manual', { expectedUpdatedAt: STAMP, endsOn: '2030-02-30', reason: 'r' }],
    ['manual', { expectedUpdatedAt: STAMP, endsOn: '2030-03-08T00:00:00Z' }],
    ['manual', { endsOn: '2030-03-08', reason: 'r' }],
    ['not-applicable', { expectedUpdatedAt: STAMP, endsOn: '2030-03-08' }],
    ['recompute', { expectedUpdatedAt: STAMP, reason: 'r' }],
  ])(
    'refuses the limitation command %s with the body %j (400)',
    async (command, body) => {
      holding('adjustLimitation', ...REGISTERS);
      await request(http())
        .post(`${BASE}/e1/limitation/${command}`)
        .send(body)
        .expect(400);
      expect(reached()).toBe(0);
    },
  );

  it.each(['patch', 'delete'] as const)(
    'has no route to %s a review row (BR-13: add-only)',
    async (method) => {
      held = ['read', 'edit', 'delete', 'recordReview'].flatMap((action) =>
        REGISTERS.map((r) => `${action}:${SUBJECT[r]}`),
      );
      await request(http())[method](`${BASE}/e1/reviews/r1`).expect(404);
      expect(reached()).toBe(0);
    },
  );

  it.each<[string, Method, string, object | undefined]>([
    ['a create with no register', 'post', BASE, { recordKind: 'CASE' }],
    [
      'a create with an unknown cell',
      'post',
      BASE,
      { register: 'SUSPENSION', recordKind: 'CASE', code: 'TDC-1' },
    ],
    [
      'a create naming a record',
      'post',
      BASE,
      { register: 'SUSPENSION', recordKind: 'CASE', caseId: 'c-1' },
    ],
    ['an edit without the stamp', 'patch', `${BASE}/e1`, { note: 'x' }],
    [
      'an edit moving the entry to the other register',
      'patch',
      `${BASE}/e1`,
      { expectedUpdatedAt: STAMP, register: 'DISCONTINUATION' },
    ],
    ['a delete without the stamp', 'delete', `${BASE}/e1`, undefined],
    [
      'a delete with a stamp that is no date',
      'delete',
      `${BASE}/e1?expectedUpdatedAt=now`,
      undefined,
    ],
  ])('refuses %s (400)', async (_name, method, path, body) => {
    held = ['write', 'edit', 'delete'].flatMap((action) =>
      REGISTERS.map((r) => `${action}:${SUBJECT[r]}`),
    );
    const sent = request(http())[method](path);
    await (body ? sent.send(body) : sent).expect(400);
    expect(reached()).toBe(0);
  });

  it.each(
    ROUTES.filter((r) =>
      [
        'create',
        'update',
        'deletionImpact',
        'remove',
        'deletionWithDataImpact',
        'removeWithData',
        'recordReview',
        'correctReview',
        'restore',
        'recogniseExpiry',
        'archive',
        'unarchive',
        ...LIMITATION_COMMANDS,
      ].includes(r.handler),
    ),
  )(
    '$handler is refused when the request carries no resolved scope: "no scope" is never "no restriction"',
    async (route) => {
      holding(route.action, ...REGISTERS);
      resolveScope.mockResolvedValue(undefined);
      await send(route, 'SUSPENSION').expect(403);
      expect(reached()).toBe(0);
    },
  );

  describe('restore (L5, S-06)', () => {
    const body = {
      expectedUpdatedAt: STAMP,
      requestKey: 'k-1',
      restoreDecisionNumber: '12/QĐ-PH',
      restoreDecisionDate: '2026-12-10',
      restoreBasis: 'Đã bắt được đối tượng',
      restoreResult: 'DANG_XAC_MINH',
      chosenStatus: 'DA_PHAN_CONG',
    };
    const restoring = (sent: object = body) =>
      request(http())
        .post(`${BASE}/e1/restore`)
        .set('User-Agent', 'spec-agent')
        .send(sent);
    const linkedToAnIncident = () =>
      queries.detail.mockResolvedValue(
        entryOf('SUSPENSION', { incidentId: 'i-1' }),
      );

    it('hands the command service the actor, the scope, the id and the decision', async () => {
      held = ['restore:SuspensionEntry', 'edit:Incident'];
      linkedToAnIncident();
      await restoring().expect(200);
      expect(commands.restore).toHaveBeenCalledWith(actor, scope, 'e1', body);
    });

    it('an entry linked to an incident needs the right to change incidents too (403 without it)', async () => {
      holding('restore', 'SUSPENSION');
      linkedToAnIncident();
      await restoring().expect(403);
      expect(reached()).toBe(0);
    });

    const linkedToACase = () =>
      queries.detail.mockResolvedValue(
        entryOf('SUSPENSION', { caseId: 'c-1', incidentId: null }),
      );

    it('an entry linked to a case needs the right to change cases (403 without it), and goes to the case restoration (AC-28)', async () => {
      holding('restore', 'SUSPENSION');
      linkedToACase();
      await restoring().expect(403);
      expect(reached()).toBe(0);

      held = ['restore:SuspensionEntry', 'edit:Case'];
      commands.restoreCase.mockResolvedValue({
        outcome: 'ACTION_DRAFTED',
        entry: entryOf('SUSPENSION'),
        action: { id: 'r-1', actionCode: 'RESTORE_SUSPENDED' },
        case: { id: 'c-1' },
      });
      const res = await restoring().expect(200);
      expect(commands.restoreCase).toHaveBeenCalledWith(
        actor,
        scope,
        'e1',
        body,
      );
      expect(commands.restore).not.toHaveBeenCalled();
      expect(res.body).toMatchObject({
        outcome: 'ACTION_DRAFTED',
        action: { id: 'r-1' },
      });
    });

    it.each<[string, object]>([
      ['no stamp', { restoreDecisionNumber: '1' }],
      [
        'a decision date that is no day',
        { ...body, restoreDecisionDate: '2026-02-30' },
      ],
      [
        'a decision date with a time',
        { ...body, restoreDecisionDate: '2026-12-10T00:00:00Z' },
      ],
      ['a result outside the catalogue', { ...body, restoreResult: 'XYZ' }],
      [
        'a status to go back to that is not one',
        { ...body, chosenStatus: 'DA_GIAI_QUYET' },
      ],
      ['an unknown cell', { ...body, decisionNumber: '1' }],
    ])('refuses %s (400)', async (_name, sent) => {
      held = ['restore:SuspensionEntry', 'edit:Incident'];
      linkedToAnIncident();
      await restoring(sent).expect(400);
      expect(reached()).toBe(0);
    });
  });

  describe('recognise-expiry (L6, S-11)', () => {
    const body = {
      expectedUpdatedAt: STAMP,
      decisionNumber: '40/QĐ-HTH',
      decisionDate: '2026-12-10',
      result: 'TDC_HET_THOI_HIEU',
      reason: 'Khoản 2 Điều 27',
    };
    const recognising = (sent: object = body) =>
      request(http())
        .post(`${BASE}/e1/recognise-expiry`)
        .set('User-Agent', 'spec-agent')
        .send(sent);

    it.each([
      ['an incident', { incidentId: 'i-1' }, 'Incident'],
      ['a case', { caseId: 'c-1' }, 'Case'],
    ])(
      'an entry linked to %s needs the right to change that record (403 without it)',
      async (_name, link, subject) => {
        holding('restore', 'SUSPENSION');
        queries.detail.mockResolvedValue(entryOf('SUSPENSION', link));
        await recognising().expect(403);
        expect(reached()).toBe(0);

        held = ['restore:SuspensionEntry', `edit:${subject}`];
        await recognising().expect(200);
        expect(commands.recogniseExpiry).toHaveBeenCalledWith(
          actor,
          scope,
          'e1',
          body,
        );
      },
    );

    it('an entry linked to no record needs the right to restore only', async () => {
      holding('restore', 'SUSPENSION');
      await recognising().expect(200);
      expect(commands.recogniseExpiry).toHaveBeenCalledTimes(1);
    });

    it.each<[string, object]>([
      ['no stamp', { decisionNumber: '1' }],
      [
        'a decision date that is no day',
        { ...body, decisionDate: '2026-02-30' },
      ],
      [
        'a result that is no expiry status',
        { ...body, result: 'DANG_XAC_MINH' },
      ],
      ['an unknown cell', { ...body, restoreBasis: 'x' }],
    ])('refuses %s (400)', async (_name, sent) => {
      holding('restore', 'SUSPENSION');
      await recognising(sent).expect(400);
      expect(reached()).toBe(0);
    });
  });

  it("passes an administrator's scope (null) on as it is", async () => {
    holding('delete', 'SUSPENSION');
    resolveScope.mockResolvedValue(null);
    await request(http()).get(`${BASE}/e1/deletion-impact`).expect(200);
    expect(commands.deletionImpact).toHaveBeenCalledWith(
      expect.anything(),
      null,
      'e1',
    );
  });
});
