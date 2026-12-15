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
import {
  StayChoicesController,
  StayRegisterController,
} from './stay-register.controller';
import { StayReviewService } from './stay-review.service';

/**
 * The cells of a register entry that were copied from a case follow the case's field policy on EVERY read of the
 * register (BR-18), over HTTP on PostgreSQL: the value is stored, and masked for who may not read it on the case screen
 * (no `read_sensitive`, neither as a permission nor granted on that case). What the writes may tell or change of a hidden
 * value is in `stay-case-mask-writes.database.spec.ts`.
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

/** Every policy key a cell of the register is copied from, all restricted on the masked case. */
const RESTRICTED = [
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

interface Row {
  id: string;
  [cell: string]: unknown;
}

run('Case field policy on the reads of the stay registers', () => {
  jest.setTimeout(120_000);
  const tag = `msk-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let db: PrismaClient;
  let app: INestApplication;
  let definitionId: string;
  let n = 0;
  /** How often a pinned definition has been read, which the field policy does once for each answer it gives. */
  let definitionReads = 0;

  const server = () => app.getHttpServer() as App;
  const get = (who: string, path: string) =>
    request(server()).get(path).set('x-user', id[who]);

  /** The cells both case entries hold: a search or a filter on one of them matches both, unless it is masked. */
  const shared = (): Partial<Prisma.StayEntryUncheckedCreateInput> => ({
    crimeId: id.crime,
    crimeAbbreviation: `${tag} viettat`,
    content: `${tag} noidungmat`,
    receivedOn: day('2019-02-03'),
    occurredOn: day('2019-01-02'),
    severity: 'RAT_NGHIEM_TRONG',
    prosecutionDecisionNumber: `${tag}-KT-77`,
    prosecutionDecisionDate: day('2019-03-07'),
    decisionNumber: `${tag}-TDC-88`,
    decisionDate: day('2019-05-09'),
    reasonCodes: ['LY-DO'],
    legalBasisClause: `${tag} dieu229`,
    legalBasisContent: `${tag} canculoi`,
    assignedTeamId: id.A,
    custodyOfficerId: id.keeper,
    // The evaluation that the limitation has run out says what the limitation date says.
    expiryConfirmed: true,
    expiryDecisionNumber: `${tag}-HTH-99`,
    expiryDecisionDate: day('2019-06-11'),
    expiryResult: `${tag} ketquahethan`,
    expiryReason: `${tag} lydohethan`,
  });

  /** A case entry, its case under the restricting definition (`masked`) or under none. */
  const caseEntry = async (
    masked: boolean,
    over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
  ): Promise<StayEntry> => {
    n += 1;
    const record = await db.case.create({
      data: {
        name: `${tag} case ${n}`,
        assignedTeamId: id.A,
        caseProvenance: 'DIRECT_DISCOVERY',
        fieldDefinitionVersionId: masked ? definitionId : null,
      },
    });
    return db.stayEntry.create({
      data: {
        ...(shared() as Prisma.StayEntryUncheckedCreateInput),
        code: `${tag}-E${n}`,
        register: 'SUSPENSION',
        recordKind: 'CASE',
        source: 'FROM_CASE',
        caseId: record.id,
        everLinked: true,
        ...over,
      },
    });
  };

  let masked: StayEntry;
  let open: StayEntry;

  /** The case entries of this suite that `who` gets with these query parameters, in the order given. */
  const listed = async (
    who: string,
    query: Record<string, string | string[]> = {},
    tags: string[] = [],
  ) => {
    const res = await get(who, BASE).query({
      register: 'SUSPENSION',
      recordKind: 'CASE',
      ...query,
      tk: [`ma~${tag}-E`, ...tags],
    });
    expect([res.status, res.body]).toEqual([200, res.body]);
    return res.body as { items: Row[]; total: number };
  };
  const names = (items: Row[]) =>
    items
      .map((item) =>
        item.id === masked.id ? 'masked' : item.id === open.id ? 'open' : null,
      )
      .filter(Boolean);

  const view = async (who: string, entryId: string) =>
    (await get(who, `${BASE}/${entryId}`).expect(200)).body as Row;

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
        'recordReview',
        'adjustLimitation',
        'restore',
      ].map((action) => `${action}:SuspensionEntry`),
      'read:DiscontinuationEntry',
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
      // As the officer, with read_sensitive granted on the masked case alone.
      ['granted', plain, 'A'],
      // Keeps the two entries; of another team.
      ['keeper', [], 'B'],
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
          name: `${tag} toimat`,
          articleNo: 999,
          chapter: 'XIV',
        },
      })
    ).id;
    definitionId = (
      await db.caseFieldDefinitionVersion.create({
        data: {
          code: `${tag}-def`,
          status: 'PUBLISHED',
          publishedAt: new Date(),
          authorId: id.officer,
          contentHash: `${tag}-def`,
          definition: {
            fields: [],
            fieldPolicies: RESTRICTED.map((key) => ({
              key,
              sensitivity: 'RESTRICTED',
            })),
          },
        },
      })
    ).id;

    masked = await caseEntry(true, {
      limitationEndsOn: day('2080-03-04'),
      endSnapshot: { note: `${tag} noidungmat` },
      recordSnapshot: { decisionNumber: `${tag}-TDC-88` },
      mergeSnapshot: { content: `${tag} noidungmat` },
      accused: {
        create: {
          fullName: `${tag} bican`,
          prosecutionDecisionNumber: `${tag}-KT-77`,
          prosecutionDecisionDate: day('2019-03-07'),
          stayDecisionNumber: `${tag}-TDC-88`,
          stayDecisionDate: day('2019-05-09'),
          position: 1,
        },
      },
    });
    open = await caseEntry(false, { limitationEndsOn: day('2090-03-04') });
    await db.caseGovernanceGrant.create({
      data: {
        caseId: masked.caseId!,
        granteeId: id.granted,
        capabilities: ['read_sensitive'],
        startsAt: day('2020-01-01'),
        createdById: id.sensitive,
      },
    });

    const prisma = db.$extends({
      query: {
        caseFieldDefinitionVersion: {
          findUnique({ args, query }) {
            definitionReads += 1;
            return query(args);
          },
        },
      },
    }) as unknown as PrismaService;
    const module = await Test.createTestingModule({
      controllers: [StayRegisterController, StayChoicesController],
      providers: [
        StayEntryCommandService,
        StayEntryQueryService,
        StayLimitationService,
        StayLifecycleService,
        StayReviewService,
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
    await db.caseGovernanceGrant.deleteMany({
      where: { case: { name: own } },
    });
    await db.case.deleteMany({ where: { name: own } });
    await db.caseFieldDefinitionVersion.deleteMany({ where: { code: own } });
    await db.crime.deleteMany({ where: { code: own } });
    await db.userTeam.deleteMany({ where: { user: { username: own } } });
    await db.user.deleteMany({ where: { username: own } });
    await db.rolePermission.deleteMany({ where: { role: { name: own } } });
    await db.role.deleteMany({ where: { name: own } });
    await db.team.deleteMany({ where: { code: own } });
    await db.$disconnect();
  });

  const HIDDEN = {
    crimeId: null,
    crimeAbbreviation: null,
    crime: null,
    content: null,
    occurredOn: null,
    severity: null,
    prosecutionDecisionNumber: null,
    prosecutionDecisionDate: null,
    decisionNumber: null,
    decisionDate: null,
    reasonCodes: [],
    legalBasisClause: null,
    legalBasisContent: null,
    limitationEndsOn: null,
    expiryConfirmed: false,
    expiryDecisionNumber: null,
    expiryDecisionDate: null,
    expiryResult: null,
    expiryReason: null,
    assignedTeamId: null,
    assignedTeam: null,
    custodyOfficerId: null,
    custodyOfficer: null,
  };
  /** Text that must be nowhere in an answer of the masked entry. */
  const secrets = () => [
    `${tag} viettat`,
    `${tag} noidungmat`,
    `${tag}-KT-77`,
    `${tag}-TDC-88`,
    `${tag} dieu229`,
    `${tag} canculoi`,
    `${tag} toimat`,
    '2019-01-02',
    '2019-03-07',
    '2019-05-09',
    '2080-03-04',
    `${tag}-HTH-99`,
    '2019-06-11',
    `${tag} ketquahethan`,
    `${tag} lydohethan`,
    id.A,
    id.keeper,
  ];
  const expectNoSecret = (body: unknown) => {
    const text = JSON.stringify(body);
    expect(secrets().filter((secret) => text.includes(secret))).toEqual([]);
  };
  /** What a person who may read the case's restricted fields gets of the masked entry. */
  const SEEN = () => ({
    content: `${tag} noidungmat`,
    severity: 'RAT_NGHIEM_TRONG',
    decisionNumber: `${tag}-TDC-88`,
    prosecutionDecisionNumber: `${tag}-KT-77`,
    expiryConfirmed: true,
    expiryDecisionNumber: `${tag}-HTH-99`,
    expiryResult: `${tag} ketquahethan`,
    expiryReason: `${tag} lydohethan`,
  });

  /** The names the screen words as restricted, for what `RESTRICTED` covers: names only, never a value. */
  const maskedNames = () =>
    [
      ...Object.keys(HIDDEN),
      'limitationAdjustReason',
      'custodyOfficerName',
    ].sort();
  const namedIn = (row: Row) => [...(row.maskedCells as string[])].sort();

  describe('list', () => {
    it('names the hidden cells on the row that hides them and on no other', async () => {
      const rowsOfBoth = async (who: string) => {
        const { items } = await listed(who, { sortBy: 'code' });
        return [masked.id, open.id].map(
          (wanted) => items.find((item) => item.id === wanted)!,
        );
      };
      const [hidden, shown] = await rowsOfBoth('officer');
      expect(namedIn(hidden)).toEqual(maskedNames());
      expect(namedIn(shown)).toEqual([]);
      expect((await rowsOfBoth('sensitive')).map(namedIn)).toEqual([[], []]);
    });

    it('masks the copied cells of the restricted case and no other row, keeping what the person may do', async () => {
      const { items } = await listed('officer', { sortBy: 'code' });
      const [hidden, shown] = [masked.id, open.id].map(
        (wanted) => items.find((item) => item.id === wanted)!,
      );
      expect(hidden).toMatchObject({
        ...HIDDEN,
        alert: null,
        officerUnassigned: false,
        receivedOn: '2019-02-03T00:00:00.000Z',
        can: { edit: true },
      });
      expectNoSecret(hidden);
      expect(shown).toMatchObject(SEEN());
    });

    it.each(['sensitive', 'granted'])(
      'gives everything to who may read the restricted fields (%s)',
      async (who) => {
        const { items } = await listed(who, { sortBy: 'code' });
        expect(items.find((item) => item.id === masked.id)).toMatchObject({
          ...SEEN(),
          assignedTeamId: id.A,
          custodyOfficerId: id.keeper,
        });
      },
    );
  });

  describe('detail', () => {
    it('names the same hidden cells as the row, and none for who may read them', async () => {
      expect(namedIn(await view('officer', masked.id))).toEqual(maskedNames());
      expect(namedIn(await view('officer', open.id))).toEqual([]);
      expect(namedIn(await view('granted', masked.id))).toEqual([]);
    });

    it('masks the same cells, the accused decisions and every stored copy', async () => {
      const body = await view('officer', masked.id);
      expect(body).toMatchObject(HIDDEN);
      expect(body.accused).toEqual([
        expect.objectContaining({
          fullName: `${tag} bican`,
          prosecutionDecisionNumber: null,
          prosecutionDecisionDate: null,
          stayDecisionNumber: null,
          stayDecisionDate: null,
        }),
      ]);
      expect(
        Object.keys(body).filter((key) => /Snapshot$|Bd$/.test(key)),
      ).toEqual([]);
      expectNoSecret(body);
    });

    // BR-18, BR-32: who may not read the limitation restores nothing, and is told so whatever the date is.
    it('says that who may not read the limitation cannot restore the case entry, expired or not', async () => {
      const stored = await db.stayEntry.findUniqueOrThrow({
        where: { id: masked.id },
      });
      const verdict = async (who: string, entryId: string) => {
        const { canRestore, restoreBlock } = await view(who, entryId);
        return { canRestore, restoreBlock };
      };
      const unreadable = {
        canRestore: false,
        restoreBlock: { reason: 'LIMITATION_UNREADABLE' },
      };
      const silent = { canRestore: false, restoreBlock: null };
      try {
        for (const endsOn of ['2000-01-01', '2080-03-04']) {
          await db.stayEntry.update({
            where: { id: masked.id },
            data: { limitationEndsOn: day(endsOn) },
          });
          expect(await verdict('officer', masked.id)).toEqual(unreadable);
          const { items } = await listed('officer');
          expect(items.find((item) => item.id === masked.id)).toMatchObject({
            can: { restore: false },
            restoreBlock: unreadable.restoreBlock,
          });
          // A case entry is restored through its case: who may read the limitation is told nothing here.
          expect(await verdict('sensitive', masked.id)).toEqual(silent);
        }
        expect(await verdict('officer', open.id)).toEqual(silent);
        // An entry that has ended has nothing left to restore.
        await db.stayEntry.update({
          where: { id: masked.id },
          data: { status: 'RESTORED', endedAt: new Date() },
        });
        expect(await verdict('officer', masked.id)).toEqual(silent);
      } finally {
        await db.stayEntry.update({
          where: { id: masked.id },
          data: {
            status: stored.status,
            endedAt: stored.endedAt,
            limitationEndsOn: stored.limitationEndsOn,
          },
        });
      }
    });

    it.each(['sensitive', 'granted'])(
      'gives everything to who may read them (%s)',
      async (who) => {
        expect(await view(who, masked.id)).toMatchObject(SEEN());
      },
    );
  });

  describe('search and filters do not match through a masked cell', () => {
    it.each([
      ['soQDKhoiTo', () => `${tag}-KT-77`],
      ['ngayQDKhoiTo', () => '07/03/2019'],
      ['phanLoai', () => 'RAT_NGHIEM_TRONG'],
      ['ngayXayRa', () => '02/01/2019'],
      ['noiDung', () => `${tag} noidungmat`],
      ['dieuLuat', () => `${tag} toimat`],
      ['toiDanh', () => `${tag} viettat`],
      ['soQuyetDinh', () => `${tag}-TDC-88`],
      ['ngayQuyetDinh', () => '09/05/2019'],
      ['canCuDieuLuat', () => `${tag} dieu229`],
      ['canCuNoiDung', () => `${tag} canculoi`],
      ['donViLuuGiu', () => `${tag} A`],
      ['canBoQuanLy', () => 'keepername'],
      ['*', () => `${tag}-KT-77`],
      ['*', () => `${tag} noidungmat`],
      ['*', () => `${tag} toimat`],
      ['*', () => 'keepername'],
      ['*', () => '09/05/2019'],
    ] as const)('tag %s', async (key, value) => {
      const tags = [`${key}~${value()}`];
      expect(names((await listed('officer', {}, tags)).items)).toEqual([
        'open',
      ]);
      for (const who of ['sensitive', 'granted']) {
        expect(names((await listed(who, {}, tags)).items)).toEqual([
          'masked',
          'open',
        ]);
      }
    });

    it('a date of the limitation, searched by its tag or in every column', async () => {
      for (const tags of [['thoiHieu~04/03/2080'], ['*~04/03/2080']]) {
        expect(names((await listed('officer', {}, tags)).items)).toEqual([]);
        for (const who of ['sensitive', 'granted']) {
          expect(names((await listed(who, {}, tags)).items)).toEqual([
            'masked',
          ]);
        }
      }
    });

    it('"all columns" still finds the masked entry by what is not masked', async () => {
      for (const value of [masked.code, `${tag} bican`]) {
        expect(
          names((await listed('officer', {}, [`*~${value}`])).items),
        ).toContain('masked');
      }
    });

    it.each([
      ['severity', () => 'RAT_NGHIEM_TRONG'],
      ['crimeId', () => id.crime],
      ['assignedTeamId', () => id.A],
      ['custodyOfficerId', () => id.keeper],
      ['decisionDateFrom', () => '2019-05-01'],
      ['limitationEndsFrom', () => '2070-01-01'],
      ['alertLevel', () => 'NONE'],
      ['noTeam', () => 'false'],
      ['officerMissing', () => 'false'],
      ['limitationUncomputed', () => 'false'],
    ] as [string, () => string][])('filter %s', async (param, value) => {
      const query = { [param]: value() };
      expect(names((await listed('officer', query)).items)).toEqual(['open']);
      for (const who of ['sensitive', 'granted']) {
        expect(names((await listed(who, query)).items)).toEqual([
          'masked',
          'open',
        ]);
      }
    });

    it('a definition that cannot be applied hides every cell from a search, whatever the person holds', async () => {
      const draft = await db.caseFieldDefinitionVersion.create({
        data: {
          code: `${tag}-draft`,
          status: 'DRAFT',
          authorId: id.officer,
          contentHash: `${tag}-draft`,
          definition: { fields: [], fieldPolicies: [] },
        },
      });
      const entry = await caseEntry(false, {
        decisionNumber: `${tag}-TDC-DRAFT`,
      });
      try {
        await db.case.update({
          where: { id: entry.caseId! },
          data: { fieldDefinitionVersionId: draft.id },
        });
        for (const who of ['officer', 'sensitive', 'granted']) {
          const tags = [`soQuyetDinh~${tag}-TDC-DRAFT`];
          expect((await listed(who, {}, tags)).total).toBe(0);
          expect(await view(who, entry.id)).toMatchObject({
            decisionNumber: null,
          });
        }
      } finally {
        await db.stayEntry.delete({ where: { id: entry.id } });
        await db.case.delete({ where: { id: entry.caseId! } });
        await db.caseFieldDefinitionVersion.delete({ where: { id: draft.id } });
      }
    });

    it('the condition of a masked search names no case, so it does not grow with the register', async () => {
      const where = await new StayEntryQueryService(
        db as unknown as PrismaService,
      ).listWhere(
        { id: id.officer },
        {
          register: 'SUSPENSION',
          recordKind: 'CASE',
          severity: ['RAT_NGHIEM_TRONG'],
          tk: [`*~${tag}`, 'ngayXayRa~02/01/2019'],
        },
      );
      expect(JSON.stringify(where)).not.toContain(masked.caseId);
    });

    it.each(['officer', 'granted'])(
      'the list asks the field policy once, not again for the rows it shows (%s)',
      async (who) => {
        const reads = async (path: string) => {
          definitionReads = 0;
          await get(who, path)
            .query({ register: 'SUSPENSION', recordKind: 'CASE' })
            .expect(200);
          return definitionReads;
        };
        const cards = await reads(`${BASE}/list-stats`);
        expect(cards).toBeGreaterThan(0);
        expect(await reads(BASE)).toBe(cards);
      },
    );

    it('the cards count what the list shows', async () => {
      const count = async (who: string) =>
        (
          await get(who, `${BASE}/list-stats`)
            .query({
              register: 'SUSPENSION',
              recordKind: 'CASE',
              tk: [`ma~${tag}-E`, `soQDKhoiTo~${tag}-KT-77`],
            })
            .expect(200)
        ).body as { recordKinds: { CASE: number } };
      expect((await count('officer')).recordKinds.CASE).toBe(1);
      expect((await count('sensitive')).recordKinds.CASE).toBe(2);
    });
  });

  describe('sort', () => {
    it.each([
      [undefined, 'asc'],
      ['limitationEndsOn', 'desc'],
      ['severity', 'asc'],
      ['decisionNumber', 'desc'],
    ] as const)(
      'by %s %s: a masked value takes no place in the order, its row goes last',
      async (sortBy, sortOrder) => {
        const query = { ...(sortBy && { sortBy }), sortOrder };
        const { items, total } = await listed('officer', query);
        expect(names(items)).toEqual(['open', 'masked']);
        expect(total).toBe(2);
      },
    );

    it('keeps the stored order for who sees the values', async () => {
      expect(names((await listed('sensitive')).items)).toEqual([
        'masked',
        'open',
      ]);
    });
  });

  describe('writes', () => {
    const BLANKS = {
      crimeId: null,
      crimeAbbreviation: '',
      content: null,
      occurredOn: null,
      severity: null,
      prosecutionDecisionNumber: '',
      prosecutionDecisionDate: null,
      decisionNumber: null,
      decisionDate: null,
      reasonCodes: [],
      legalBasisClause: null,
      legalBasisContent: null,
      assignedTeamId: null,
      custodyOfficerId: null,
    };
    const patch = (who: string, row: StayEntry, body: object) =>
      request(server())
        .patch(`${BASE}/${row.id}`)
        .set('x-user', id[who])
        .send({ expectedUpdatedAt: row.updatedAt.toISOString(), ...body });
    const cells = (row: StayEntry) =>
      Object.fromEntries(
        Object.keys(BLANKS).map((key) => [key, row[key as keyof StayEntry]]),
      );

    it('a form sending the masked blanks back keeps the stored values, and the reply is masked', async () => {
      const row = await caseEntry(true);
      const res = await patch('officer', row, {
        ...BLANKS,
        note: `${tag} ghichu`,
      });
      expect([res.status, res.body]).toEqual([200, res.body]);
      expect(res.body).toMatchObject({
        note: `${tag} ghichu`,
        content: null,
        severity: null,
        decisionNumber: null,
      });
      const stored = await db.stayEntry.findUniqueOrThrow({
        where: { id: row.id },
      });
      expect(cells(stored)).toEqual(cells(row));
      expect(stored.note).toBe(`${tag} ghichu`);
    });

    it.each([
      ['severity', 'IT_NGHIEM_TRONG'],
      // The stored value itself: an answer that told a right guess from a wrong one would reveal it.
      ['severity', 'RAT_NGHIEM_TRONG'],
      ['content', 'viet de'],
    ])(
      'refuses a value typed into a masked cell (%s = %s)',
      async (field, value) => {
        const row = await caseEntry(true);
        await patch('officer', row, { [field]: value }).expect(403);
        expect(
          cells(
            await db.stayEntry.findUniqueOrThrow({ where: { id: row.id } }),
          ),
        ).toEqual(cells(row));
      },
    );

    it('a grant on the case lets its holder edit the cells, and no other case', async () => {
      const row = await caseEntry(true);
      const other = { severity: 'IT_NGHIEM_TRONG' };
      await patch('granted', row, other).expect(403);
      await db.caseGovernanceGrant.create({
        data: {
          caseId: row.caseId!,
          granteeId: id.granted,
          capabilities: ['read_sensitive'],
          startsAt: day('2020-01-01'),
          createdById: id.sensitive,
        },
      });
      const res = await patch('granted', row, {
        severity: 'IT_NGHIEM_TRONG',
      }).expect(200);
      expect(res.body).toMatchObject({ severity: 'IT_NGHIEM_TRONG' });
    });
  });

  // BR-18: nothing the row says may be computed from a cell the reader cannot read: neither a verdict on the date of
  // the limitation nor a flag that says a hidden cell is blank. Decision recorded in docs/decisions.md (14/12/2026).
  it('a masked custody officer is not offered for keeping the entry', async () => {
    const offered = async (who: string) =>
      (
        (
          await get(who, '/stay-register/choices?register=SUSPENSION').expect(
            200,
          )
        ).body as { officers: { id: string }[] }
      ).officers.map((officer) => officer.id);
    // Only masked entries: the keeper of the open one would be offered for it.
    await db.stayEntry.update({
      where: { id: open.id },
      data: { custodyOfficerId: null },
    });
    try {
      expect(await offered('officer')).not.toContain(id.keeper);
      expect(await offered('sensitive')).toContain(id.keeper);
    } finally {
      await db.stayEntry.update({
        where: { id: open.id },
        data: { custodyOfficerId: id.keeper },
      });
    }
  });

  describe('what the row says is not derived from a hidden cell', () => {
    const rowOf = async (
      who: string,
      entry: StayEntry,
      query: Record<string, string> = {},
    ) =>
      (
        await listed(who, {
          register: entry.register,
          sortBy: 'code',
          ...query,
        })
      ).items.find((item) => item.id === entry.id);

    it.each([
      ['2000-01-01', 'EXPIRED'],
      ['2090-03-04', 'RUNNING'],
    ])(
      'gives no verdict on a limitation ending %s that the case hides (discontinuation register)',
      async (endsOn, state) => {
        const hidden = await caseEntry(true, {
          register: 'DISCONTINUATION',
          limitationEndsOn: day(endsOn),
        });
        const shown = await caseEntry(false, {
          register: 'DISCONTINUATION',
          limitationEndsOn: day(endsOn),
        });
        const [forOfficer, forSensitive, plain] = await Promise.all([
          rowOf('officer', hidden),
          rowOf('sensitive', hidden),
          rowOf('officer', shown),
        ]);
        expect(forOfficer).toMatchObject({
          limitationEndsOn: null,
          limitationState: null,
          alert: null,
        });
        expect(forSensitive).toMatchObject({ limitationState: state });
        // An entry that hides nothing keeps its words.
        expect(plain).toMatchObject({ limitationState: state });
      },
    );

    it('says nothing of a blank decision number or of a missing cell the case hides, and filters and counts agree', async () => {
      const blind = await caseEntry(true, {
        decisionNumber: null,
        missingDecision: true,
        missingInfo: true,
      });
      const plain = await caseEntry(false, {
        decisionNumber: null,
        missingDecision: true,
        missingInfo: true,
      });
      expect(await rowOf('officer', blind)).toMatchObject({
        decisionNumber: null,
        missingDecision: false,
        missingInfo: false,
      });
      expect(await rowOf('sensitive', blind)).toMatchObject({
        missingDecision: true,
        missingInfo: true,
      });
      expect(await rowOf('officer', plain)).toMatchObject({
        missingDecision: true,
        missingInfo: true,
      });
      // A filter on the flag is a reading of the hidden cell: the entry is matched by neither side of it.
      for (const flag of ['missingDecision', 'missingInfo']) {
        const ids = async (who: string, value: 'true' | 'false') =>
          (await listed(who, { [flag]: value })).items.map((item) => item.id);
        for (const value of ['true', 'false'] as const) {
          expect(await ids('officer', value)).not.toContain(blind.id);
        }
        // Who may read the cell is told, and the same filter for an entry that hides nothing is unchanged.
        expect(await ids('sensitive', 'true')).toContain(blind.id);
        expect(await ids('sensitive', 'false')).not.toContain(blind.id);
        expect(await ids('officer', 'true')).toContain(plain.id);
        expect(await ids('officer', 'false')).not.toContain(plain.id);
      }
    });
  });
});
