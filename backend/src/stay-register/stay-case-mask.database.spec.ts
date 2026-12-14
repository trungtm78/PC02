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
import {
  StayChoicesController,
  StayRegisterController,
} from './stay-register.controller';
import type { SheetLayout } from './stay-import/sheet-layout';
import { STAY_IMPORT_DUPLICATE } from './stay-import/stay-import.codes';
import { markDuplicates } from './stay-import/stay-import.duplicates';
import type { PreviewRow } from './stay-import/stay-import.row';
import { StayReviewService } from './stay-review.service';

/**
 * The cells of a register entry that were copied from a case follow the case's field policy on EVERY read of the
 * register (BR-18), over HTTP on PostgreSQL: the value is stored, and masked for who may not read it on the case screen
 * (no `read_sensitive`, neither as a permission nor granted on that case).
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
      u.pathname !== '/pc02_dynamic_reports_test'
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

    const prisma = db as unknown as PrismaService;
    const module = await Test.createTestingModule({
      controllers: [StayRegisterController, StayChoicesController],
      providers: [
        StayEntryCommandService,
        StayEntryQueryService,
        StayLimitationService,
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
      expect(names((await listed('sensitive', {}, tags)).items)).toEqual([
        'masked',
        'open',
      ]);
    });

    it('a date of the limitation, searched by its tag or in every column', async () => {
      for (const tags of [['thoiHieu~04/03/2080'], ['*~04/03/2080']]) {
        expect(names((await listed('officer', {}, tags)).items)).toEqual([]);
        expect(names((await listed('sensitive', {}, tags)).items)).toEqual([
          'masked',
        ]);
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
      expect(names((await listed('sensitive', query)).items)).toEqual([
        'masked',
        'open',
      ]);
    });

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

    it('masks the reply of a limitation set by hand', async () => {
      const row = await caseEntry(true);
      const res = await request(server())
        .post(`${BASE}/${row.id}/limitation/manual`)
        .set('x-user', id.officer)
        .send({
          expectedUpdatedAt: row.updatedAt.toISOString(),
          endsOn: '2085-01-01',
          reason: 'x',
        });
      expect([res.status, res.body]).toEqual([200, res.body]);
      expect(res.body).toMatchObject({
        limitationEndsOn: null,
        content: null,
        decisionNumber: null,
      });
    });

    it('a review dated too early is refused without naming the masked decision date', async () => {
      const early = (who: string) =>
        request(server())
          .post(`${BASE}/${masked.id}/reviews`)
          .set('x-user', id[who])
          .send({
            expectedUpdatedAt: masked.updatedAt.toISOString(),
            reviewedOn: '2019-04-01',
            conclusionId: 'x',
          });
      const hidden = await early('officer');
      expect(hidden.status).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(hidden.body)).toContain('REVIEW_DATE');
      expect(JSON.stringify(hidden.body)).not.toContain('2019-05-09');
      expect(JSON.stringify((await early('sensitive')).body)).toContain(
        '2019-05-09',
      );
    });
  });

  it('a duplicate warning does not name an entry whose matching cells are masked', async () => {
    const typed = (who: string) =>
      request(server()).post(BASE).set('x-user', id[who]).send({
        register: 'SUSPENSION',
        recordKind: 'CASE',
        crimeId: id.crime,
        content: 'x',
        decisionNumber: masked.decisionNumber,
        decisionDate: '2019-05-09',
        assignedTeamId: id.A,
      });
    // The open entry has the same decision: take it out of the way for this question.
    await db.stayEntry.updateMany({
      where: { code: { startsWith: tag }, id: { not: masked.id } },
      data: { decisionNumber: `${tag}-other` },
    });
    try {
      const hidden = await typed('officer');
      expect(hidden.status).toBe(409);
      expect(JSON.stringify(hidden.body)).not.toContain(masked.code);
      expect(JSON.stringify((await typed('sensitive')).body)).toContain(
        masked.code,
      );

      // The preview of an import asks the same question.
      const previewed = async (who: string) => {
        const row = {
          rowNumber: 2,
          entry: {
            decisionNumber: masked.decisionNumber,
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
      const unnamed = await previewed('officer');
      expect(unnamed?.kind).toBe(STAY_IMPORT_DUPLICATE.OUT_OF_REACH);
      expectNoSecret(unnamed);
      expect(await previewed('sensitive')).toMatchObject({
        entry: { code: masked.code },
      });
    } finally {
      await db.stayEntry.update({
        where: { id: open.id },
        data: { decisionNumber: masked.decisionNumber },
      });
    }
  });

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
});
