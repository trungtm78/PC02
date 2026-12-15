import {
  INestApplication,
  ValidationPipe,
  type InjectionToken,
} from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { Prisma, StayEntry } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuditService } from '../audit/audit.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { DataScopeInterceptor } from '../auth/interceptors/data-scope.interceptor';
import { UnitScopeService } from '../auth/services/unit-scope.service';
import { dangKyBoLocLoi } from '../common/filters/dang-ky-bo-loc-loi';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { PrismaService } from '../prisma/prisma.service';
import { TeamsService } from '../teams/teams.service';
import { StayEntryCommandService } from './stay-entry-command.service';
import {
  FIRST_DATA_ROW as LAYOUT_FIRST_ROW,
  checkHeader,
  columnsOf,
  sheetLayoutNamed,
  type ColumnKey,
} from './stay-import/sheet-layout';
import { STAY_IMPORT_MAX_ROWS } from './stay-import/stay-import.codes';
import { StayEntryQueryService } from './stay-entry-query.service';
import { StayExportController } from './stay-export.controller';
import { StayExportService } from './stay-export.service';
import { StayLimitationService } from './stay-limitation.service';
import { StayRegisterController } from './stay-register.controller';
import { STAY_AUDIT } from './stay-register.codes';
import { StayReviewService } from './stay-review.service';

/**
 * The Excel exports of the stay registers (SPEC AC-08, AC-75, BR-18, BR-24) over HTTP on PostgreSQL, group "Excel".
 * Expected values come from the SPEC, not from running the code:
 *   "Danh sách" holds exactly the rows the list shows under the same filters, in the same order, every page; an entry of
 *   another team is not in the file, whatever is asked for; the columns are the ones asked for, in that order;
 *   a cell the case's field policy hides is the word the screen shows, in both files, never the value;
 *   "Đầy đủ" needs `exportFull` (403 without it) and has the entries, their accused and their reviews;
 *   each export leaves one audit line of metadata, with no value of the register in it;
 *   "Theo mẫu sổ" is the list laid out as the import sheet: one row per accused, the cells the case hides blank (never a
 *   word, a word would be imported), no entry of another team, no more than one import takes (5,000 rows).
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

/**
 * Stubs for the constructor dependencies of `controller` that this suite does not use and does not list (another
 * command of the register may add one): the list and export routes never call them.
 */
function unusedDependencies(
  controller: new (...args: never[]) => unknown,
  provided: unknown[],
) {
  const wanted = (Reflect.getMetadata('design:paramtypes', controller) ??
    []) as InjectionToken[];
  return wanted
    .filter((token) => !provided.includes(token))
    .map((token) => ({ provide: token, useValue: {} }));
}

const BASE = '/stay-register';
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

interface Sheet {
  header: string[];
  rows: string[][];
}

/** The first data row of every export sheet is 8 (the title block takes seven), the column of the row number is A. */
const FIRST_DATA_ROW = 8;

async function sheetsOf(buffer: Buffer): Promise<Record<string, Sheet>> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buffer as never);
  const sheets: Record<string, Sheet> = {};
  for (const sheet of book.worksheets) {
    const text = (rowNumber: number) =>
      (sheet.getRow(rowNumber).values as ExcelJS.CellValue[])
        .slice(2)
        .map((cell) =>
          typeof cell === 'string' || typeof cell === 'number'
            ? String(cell)
            : '',
        );
    const rows: string[][] = [];
    for (let r = FIRST_DATA_ROW; ; r += 1) {
      const number = sheet.getRow(r).getCell(1).value;
      if (typeof number !== 'number') break;
      rows.push(text(r));
    }
    sheets[sheet.name] = { header: text(FIRST_DATA_ROW - 1), rows };
  }
  return sheets;
}

run('Excel exports of the stay registers on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let app: INestApplication;
  const tag = `xls-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const entries: Record<string, StayEntry> = {};
  let definitionId: string;
  let definitionAllId: string;
  let n = 0;

  const server = () => app.getHttpServer() as App;
  const file = async (who: string, path: string, query: object = {}) => {
    const res = await request(server())
      .get(`${BASE}/export/${path}`)
      .set('x-user', id[who])
      .query({ register: 'SUSPENSION', recordKind: 'CASE', ...query })
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => done(null, Buffer.concat(chunks)));
      });
    return res;
  };
  const book = async (who: string, path: string, query: object = {}) => {
    const res = await file(who, path, query);
    expect(res.status).toBe(200);
    return sheetsOf(res.body as Buffer);
  };
  const listed = async (who: string, query: object = {}) => {
    const res = await request(server())
      .get(`${BASE}/entries`)
      .set('x-user', id[who])
      .query({ register: 'SUSPENSION', recordKind: 'CASE', ...query });
    expect(res.status).toBe(200);
    return (res.body as { items: { code: string }[] }).items.map((i) => i.code);
  };

  const make = async (
    name: string,
    over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
    caseUnder:
      | 'none'
      | 'restricting'
      | 'restricting-all'
      | 'no-case' = 'no-case',
  ) => {
    n += 1;
    const record =
      caseUnder === 'no-case'
        ? null
        : await scratch.db.case.create({
            data: {
              name: `${tag} case ${n}`,
              assignedTeamId: id.A,
              caseProvenance: 'DIRECT_DISCOVERY',
              fieldDefinitionVersionId:
                caseUnder === 'restricting'
                  ? definitionId
                  : caseUnder === 'restricting-all'
                    ? definitionAllId
                    : null,
            },
          });
    entries[name] = await scratch.db.stayEntry.create({
      data: {
        code: `${tag}-${name}`,
        register: 'SUSPENSION',
        recordKind: 'CASE',
        source: record ? 'FROM_CASE' : 'MANUAL',
        caseId: record?.id ?? null,
        crimeId: id.crime,
        content: `${tag} content ${name}`,
        decisionNumber: `${tag}-QD-${name}`,
        decisionDate: day('2084-03-10'),
        receivedOn: day('2084-02-01'),
        occurredOn: day('2084-01-15'),
        severity: 'NGHIEM_TRONG',
        assignedTeamId: id.A,
        custodyOfficerId: id.officer,
        limitationEndsOn: day('2090-01-01'),
        ...over,
      },
    });
    return entries[name];
  };

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    const keys = [
      'read:SuspensionEntry',
      'read:DiscontinuationEntry',
      'read:Case',
      'exportFull:SuspensionEntry',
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
    for (const team of ['A', 'B']) {
      id[team] = (
        await db.team.create({
          data: { code: `${tag}-${team}`, name: `${tag} ${team}` },
        })
      ).id;
    }
    const reads = keys.slice(0, 3);
    for (const [who, held, team] of [
      ['officer', reads, 'A'],
      ['full', [...reads, keys[3]], 'A'],
      ['sensitive', [...reads, keys[4]], 'A'],
      ['stranger', reads, 'B'],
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
            firstName: who,
            lastName: tag,
            passwordHash: 'x',
            roleId: role.id,
          },
        })
      ).id;
      await db.userTeam.create({
        data: { userId: id[who], teamId: id[team] },
      });
    }
    id.crime = (
      await db.crime.create({
        data: {
          code: `${tag}-crime`,
          name: `${tag} crime`,
          articleNo: 997,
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
            fieldPolicies: ['description', 'soQuyetDinhTamDinhChi'].map(
              (key) => ({ key, sensitivity: 'RESTRICTED' }),
            ),
          },
        },
      })
    ).id;

    // A definition that hides every cell the export copies from the case: the limitation, the officer, the crime, the
    // decisions of the entry and of its accused.
    definitionAllId = (
      await db.caseFieldDefinitionVersion.create({
        data: {
          code: `${tag}-defall`,
          status: 'PUBLISHED',
          publishedAt: new Date(),
          authorId: id.officer,
          contentHash: `${tag}-defall`,
          definition: {
            fields: [],
            fieldPolicies: [
              'description',
              'soQuyetDinhTamDinhChi',
              'ngayTamDinhChi',
              'ngayHetThoiHieu',
              'investigatorId',
              'crime',
              'soQuyetDinhKhoiTo',
              'ngayKhoiTo',
            ].map((key) => ({ key, sensitivity: 'RESTRICTED' })),
          },
        },
      })
    ).id;

    await make('a1', {
      limitationEndsOn: day('2085-05-05'),
      accused: {
        create: [
          {
            fullName: `${tag} bican 1`,
            birthYear: 1990,
            position: 1,
            stayDecisionNumber: `${tag}-TDC-a1`,
            prosecutionDecisionNumber: `${tag}-KT-a1`,
          },
          { fullName: `${tag} bican 2`, birthYear: 1991, position: 2 },
        ],
      },
      reviews: {
        create: {
          reviewedOn: day('2084-06-01'),
          period: 'MONTH',
          content: `${tag} review text`,
          createdById: id.officer,
        },
      },
    });
    await make('a2', { limitationEndsOn: day('2084-09-09') });
    await make('a3', { limitationEndsOn: null });
    await make('b1', { assignedTeamId: id.B, custodyOfficerId: id.stranger });
    await make(
      'masked',
      { limitationEndsOn: day('2088-08-08') },
      'restricting',
    );
    await make('open', { limitationEndsOn: day('2089-09-09') }, 'none');
    // Its code does not hold "${tag}-", so the other tests (which ask for it) do not count it.
    await make(
      'maskedAll',
      {
        limitationEndsOn: day('2091-01-01'),
        prosecutionDecisionNumber: `${tag}-KT-entry`,
        accused: {
          create: {
            fullName: `${tag} bican kin`,
            birthYear: 1992,
            position: 1,
            stayDecisionNumber: `${tag}-TDC-secret`,
            prosecutionDecisionNumber: `${tag}-KT-secret`,
          },
        },
      },
      'restricting-all',
    );
    await db.stayEntry.update({
      where: { id: entries.maskedAll.id },
      data: { code: `${tag}M-all` },
    });
    await make('formula', { note: '=HYPERLINK("http://x","go")' });

    const prisma = scratch.db as unknown as PrismaService;
    const module = await Test.createTestingModule({
      controllers: [StayExportController, StayRegisterController],
      providers: [
        StayExportService,
        StayEntryQueryService,
        StayEntryCommandService,
        StayLimitationService,
        StayReviewService,
        ...unusedDependencies(StayRegisterController, [
          StayEntryCommandService,
          StayEntryQueryService,
          PrismaService,
          StayReviewService,
        ]),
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
    const { db } = scratch;
    const own = { startsWith: tag };
    const users = (
      await db.user.findMany({
        where: { username: own },
        select: { id: true },
      })
    ).map((u) => u.id);
    await db.auditLog.deleteMany({ where: { userId: { in: users } } });
    await db.stayEntry.deleteMany({ where: { code: own } });
    await db.case.deleteMany({ where: { name: own } });
    await db.caseFieldDefinitionVersion.deleteMany({ where: { code: own } });
    await db.crime.deleteMany({ where: { code: own } });
    await db.userTeam.deleteMany({ where: { user: { username: own } } });
    await db.user.deleteMany({ where: { username: own } });
    await db.rolePermission.deleteMany({ where: { role: { name: own } } });
    await db.role.deleteMany({ where: { name: own } });
    await db.team.deleteMany({ where: { code: own } });
    await scratch.close();
  });

  const own = () => ({ tk: [`ma~${tag}-`] });
  const codesIn = (sheet: Sheet) => sheet.rows.map((row) => row[0]);

  describe('"Danh sách"', () => {
    it('holds exactly the rows the list shows, in the order the list shows them (every page)', async () => {
      const sheets = await book('officer', 'list', own());
      const sheet = sheets['Vụ án'];
      expect(sheet.header[0]).toBe('Mã');
      const expected = await listed('officer', own());
      expect(expected.length).toBeGreaterThanOrEqual(6);
      expect(codesIn(sheet)).toEqual(expected);
      // The default order: the nearest limitation date first, the entry without a date last.
      expect(codesIn(sheet).indexOf(`${tag}-a2`)).toBeLessThan(
        codesIn(sheet).indexOf(`${tag}-a1`),
      );
      expect(codesIn(sheet).at(-1)).toBe(`${tag}-a3`);
    });

    it('follows the sort and the filters of the list', async () => {
      const query = { ...own(), sortBy: 'code', sortOrder: 'desc' };
      const sheet = (await book('officer', 'list', query))['Vụ án'];
      expect(codesIn(sheet)).toEqual(await listed('officer', query));
      expect(codesIn(sheet)).toEqual([...codesIn(sheet)].sort().reverse());
      const none = { ...own(), limitationUncomputed: 'true' };
      expect(codesIn((await book('officer', 'list', none))['Vụ án'])).toEqual([
        `${tag}-a3`,
      ]);
    });

    it('has the columns the person asked for, in their order, and refuses an unknown one', async () => {
      const sheet = (
        await book('officer', 'list', { ...own(), cot: 'status,code' })
      )['Vụ án'];
      expect(sheet.header.slice(0, 2)).toEqual(['Trạng thái', 'Mã']);
      expect(sheet.header).toHaveLength(2);
      expect(sheet.rows[0][0]).toBe('Đang hiệu lực');
      const refused = await file('officer', 'list', {
        ...own(),
        cot: 'code,assignmentDecision',
      });
      expect(refused.status).toBe(400);
    });

    it('has no entry of another team, whatever is asked for (AC-75)', async () => {
      const all = codesIn((await book('officer', 'list', own()))['Vụ án']);
      expect(all).not.toContain(`${tag}-b1`);
      const asked = await file('officer', 'list', {
        ...own(),
        assignedTeamId: id.B,
      });
      // Nothing of the other team is readable: no row, so nothing to export.
      expect(asked.status).toBe(400);
      const named = codesIn(
        (
          await book('officer', 'list', {
            ...own(),
            ids: [entries.b1.id, entries.a1.id],
          })
        )['Vụ án'],
      );
      expect(named).toEqual([`${tag}-a1`]);
      expect(codesIn((await book('stranger', 'list', own()))['Vụ án'])).toEqual(
        [`${tag}-b1`],
      );
    });

    it('holds the rows ticked on the list and no others', async () => {
      const sheet = (
        await book('officer', 'list', {
          ...own(),
          ids: [entries.a1.id, entries.a2.id],
        })
      )['Vụ án'];
      expect(codesIn(sheet).sort()).toEqual([`${tag}-a1`, `${tag}-a2`]);
    });

    it('holds ticked rows of any status and of the archive, whatever the default view of the list is', async () => {
      // Their codes do not hold "${tag}-": no search tag of the other tests picks them up.
      const apart = async (
        name: string,
        over: Partial<Prisma.StayEntryUncheckedCreateInput>,
      ) => {
        const made = await make(name, over);
        return scratch.db.stayEntry.update({
          where: { id: made.id },
          data: { code: `${tag}R-${name}` },
        });
      };
      const restored = await apart('restored', {
        status: 'RESTORED',
        endedAt: new Date(),
      });
      const archived = await apart('archived', {
        status: 'EXPIRED',
        endedAt: new Date(),
        archivedAt: new Date(),
      });
      // No status, no archive tab, no search tag: the view of the list would be "active, not archived".
      const sheet = (
        await book('officer', 'list', {
          ids: [restored.id, archived.id, entries.a1.id],
        })
      )['Vụ án'];
      expect(codesIn(sheet).sort()).toEqual(
        [`${tag}-a1`, `${tag}R-archived`, `${tag}R-restored`].sort(),
      );
      // Ticked rows only widen the default view of the status: the read policy still applies.
      // Nothing readable is nothing to export (400), and no audit line says a file left.
      const before = await scratch.db.auditLog.count({
        where: { userId: id.stranger, action: STAY_AUDIT.ENTRIES_EXPORTED },
      });
      const stranger = await file('stranger', 'list', {
        ids: [restored.id, archived.id],
      });
      expect(stranger.status).toBe(400);
      expect(
        await scratch.db.auditLog.count({
          where: { userId: id.stranger, action: STAY_AUDIT.ENTRIES_EXPORTED },
        }),
      ).toBe(before);
    });

    it('writes a cell the case hides as the word of the screen, and never the value; who may read it gets the value', async () => {
      const row = async (who: string) => {
        const sheet = (await book(who, 'list', own()))['Vụ án'];
        return {
          sheet,
          line: sheet.rows.find((r) => r[0] === `${tag}-masked`)!,
        };
      };
      const { sheet, line } = await row('officer');
      const content = sheet.header.indexOf('Nội dung');
      expect(line[content]).toBe('Hạn chế');
      expect(JSON.stringify(line)).not.toContain(`${tag} content masked`);
      const decision = sheet.header.indexOf('QĐ TĐC');
      expect(line[decision]).toContain('Hạn chế');
      // An entry whose case has no definition, and the same cells of it, are shown.
      const open = sheet.rows.find((r) => r[0] === `${tag}-open`)!;
      expect(open[content]).toBe(`${tag} content open`);
      const seen = await row('sensitive');
      expect(seen.line[content]).toBe(`${tag} content masked`);
    });

    it('escapes what a spreadsheet would run', async () => {
      const sheet = (await book('officer', 'list', own()))['Vụ án'];
      const line = sheet.rows.find((r) => r[0] === `${tag}-formula`)!;
      expect(line[sheet.header.indexOf('Ghi chú')]).toBe(
        `'=HYPERLINK("http://x","go")`,
      );
    });

    it('hides the limitation, the officer, the crime and the decisions of an entry whose case hides them (BR-18)', async () => {
      const mine = { tk: [`ma~${tag}M-`] };
      const lineOf = (sheet: Sheet) =>
        sheet.rows.find((r) => r[0] === `${tag}M-all`)!;
      const hidden = lineOf((await book('officer', 'list', mine))['Vụ án']);
      const joined = JSON.stringify(hidden);
      for (const secret of [
        '01/01/2091',
        `${tag} crime`,
        'Điều 997',
        `${tag}-KT-entry`,
        `${tag}-QD-maskedAll`,
        'officer',
      ])
        expect(joined).not.toContain(secret);
      // The same row for a person who may read what the case hides shows them: the test can see the values.
      const sheet = (await book('sensitive', 'list', mine))['Vụ án'];
      const seen = JSON.stringify(lineOf(sheet));
      for (const shown of ['01/01/2091', `${tag}-QD-maskedAll`, 'officer'])
        expect(seen).toContain(shown);
    });

    it('delivers no file when its audit line cannot be written (BR-24)', async () => {
      const failing = jest
        .spyOn(AuditService.prototype, 'log')
        .mockRejectedValueOnce(new Error('audit down'));
      try {
        const res = await file('officer', 'list', own());
        expect(res.status).toBe(500);
        expect(String(res.headers['content-type'])).not.toContain(
          'spreadsheetml',
        );
        expect(res.headers['content-disposition']).toBeUndefined();
      } finally {
        failing.mockRestore();
      }
    });

    it('leaves one audit line of metadata, with no value of the register in it', async () => {
      await book('officer', 'list', own());
      const lines = await scratch.db.auditLog.findMany({
        where: {
          userId: id.officer,
          action: STAY_AUDIT.ENTRIES_EXPORTED,
        },
        orderBy: { createdAt: 'desc' },
        take: 1,
      });
      expect(lines).toHaveLength(1);
      expect(lines[0].subject).toBe('SuspensionEntry');
      expect(lines[0].metadata).toMatchObject({
        register: 'SUSPENSION',
        recordKind: 'CASE',
        kind: 'list',
      });
      expect(JSON.stringify(lines[0].metadata)).not.toContain(tag);
    });
  });

  describe('"Theo mẫu sổ"', () => {
    const SHEET = 'Vụ án TĐC';
    type LayoutLine = Partial<Record<ColumnKey, string>>;
    const layoutLines = async (
      who: string,
      query: object = {},
    ): Promise<{ lines: LayoutLine[]; text: string }> => {
      const res = await file(who, 'layout', query);
      expect(res.status).toBe(200);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(res.body as never);
      expect(workbook.worksheets.map((w) => w.name)).toEqual([SHEET]);
      const worksheet = workbook.getWorksheet(SHEET)!;
      const columns = columnsOf(sheetLayoutNamed(SHEET)!);
      const lines: LayoutLine[] = [];
      for (let r = LAYOUT_FIRST_ROW; r <= worksheet.rowCount; r += 1) {
        const line: LayoutLine = {};
        for (const column of columns) {
          const value = worksheet.getRow(r).getCell(column.index).value;
          line[column.key] =
            typeof value === 'string' || typeof value === 'number'
              ? String(value)
              : '';
        }
        if (Object.values(line).some((cell) => cell !== '')) lines.push(line);
      }
      return { lines, text: JSON.stringify(lines) };
    };

    it('holds the rows of the list in its order, one row per accused with the number of its entry on each', async () => {
      const { lines } = await layoutLines('officer', own());
      const expected = await listed('officer', own());
      const accusedOf: Record<string, number> = { [`${tag}-a1`]: 2 };
      const rows = expected.reduce((n, code) => n + (accusedOf[code] ?? 1), 0);
      expect(lines).toHaveLength(rows);
      expect(lines.map((l) => l.rowNumber)).toEqual(
        expected.flatMap((code, i) =>
          Array.from({ length: accusedOf[code] ?? 1 }, () => String(i + 1)),
        ),
      );
      const first = expected.indexOf(`${tag}-a1`);
      const at = lines.findIndex((l) => l.rowNumber === String(first + 1));
      expect(lines[at]).toMatchObject({
        decisionNumber: `${tag}-QD-a1`,
        decisionDate: '10/03/2084',
        limitationEndsOn: '05/05/2085',
        crimeArticle: '997',
        severity: 'NT',
        accusedName: `${tag} bican 1`,
        accusedBirthYear: '1990',
        accusedStayDecision: `${tag}-TDC-a1`,
      });
      expect(lines[at + 1]).toMatchObject({
        decisionNumber: `${tag}-QD-a1`,
        accusedName: `${tag} bican 2`,
        accusedBirthYear: '1991',
      });
    });

    it('holds the ticked rows only, and no entry of another team (AC-75)', async () => {
      const { lines } = await layoutLines('officer', {
        ids: [entries.a2.id, entries.b1.id],
      });
      expect(lines.map((l) => l.decisionNumber)).toEqual([`${tag}-QD-a2`]);
      const refused = await file('stranger', 'layout', {
        ids: [entries.a1.id],
      });
      expect(refused.status).toBe(400);
    });

    it('writes a cell the case hides blank, never as a word, and the same row in full for who may read it', async () => {
      const mine = { ids: [entries.maskedAll.id] };
      const { lines, text } = await layoutLines('officer', mine);
      expect(lines).toHaveLength(1);
      for (const secret of [
        '01/01/2091',
        'Hạn chế',
        '997',
        `${tag}-KT-entry`,
        `${tag}-KT-secret`,
        `${tag}-TDC-secret`,
        `${tag}-QD-maskedAll`,
        `${tag} content maskedAll`,
        'officer',
      ])
        expect(text).not.toContain(secret);
      expect(lines[0]).toMatchObject({
        content: '',
        decisionNumber: '',
        crimeArticle: '',
        limitationEndsOn: '',
        custodyOfficer: '',
        accusedStayDecision: '',
        accusedProsecutionDecision: '',
        // The accused is the register's own: its name stays.
        accusedName: `${tag} bican kin`,
      });
      const seen = (await layoutLines('sensitive', mine)).lines[0];
      expect(seen).toMatchObject({
        decisionNumber: `${tag}-QD-maskedAll`,
        limitationEndsOn: '01/01/2091',
        accusedStayDecision: `${tag}-TDC-secret`,
      });
    });

    it('titles the sheet "còn thời hiệu" only when every row in it is within its limitation', async () => {
      const gone = await make('gone', { limitationEndsOn: day('2020-06-01') });
      const ended = await make('ended', {
        status: 'EXPIRED',
        limitationEndsOn: null,
      });
      // Neither code is one the other tests ask for.
      for (const [entry, code] of [
        [gone, `${tag}X-gone`],
        [ended, `${tag}X-ended`],
      ] as const)
        await scratch.db.stayEntry.update({
          where: { id: entry.id },
          data: { code },
        });
      const titleOf = async (who: string, ids: string[]) => {
        const res = await file(who, 'layout', { ids });
        expect(res.status).toBe(200);
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(res.body as never);
        const worksheet = workbook.getWorksheet(SHEET)!;
        // The importer reads the header rows, whatever the title says.
        expect(checkHeader(worksheet, sheetLayoutNamed(SHEET)!)).toEqual([]);
        return String(worksheet.getCell('G1').value as string);
      };
      const full =
        'DANH SÁCH CÁC VỤ ÁN TẠM ĐÌNH CHỈ \nCÒN THỜI HIỆU TRUY CỨU TRÁCH NHIỆM HÌNH SỰ';
      const bare = 'DANH SÁCH CÁC VỤ ÁN TẠM ĐÌNH CHỈ';
      try {
        // Within its limitation, and one with no date yet: neither is known to have run out.
        expect(await titleOf('officer', [entries.a1.id, entries.a3.id])).toBe(
          full,
        );
        expect(await titleOf('officer', [entries.a1.id, gone.id])).toBe(bare);
        expect(await titleOf('officer', [ended.id])).toBe(bare);
        // Hidden from this reader: the file cannot vouch for it. Who may read it sees that it still runs.
        expect(await titleOf('officer', [entries.maskedAll.id])).toBe(bare);
        expect(await titleOf('sensitive', [entries.maskedAll.id])).toBe(full);
      } finally {
        await scratch.db.stayEntry.deleteMany({
          where: { id: { in: [gone.id, ended.id] } },
        });
      }
    });

    it('leaves one audit line naming the kind and the entries, with no value in it, before the file', async () => {
      const failing = jest
        .spyOn(AuditService.prototype, 'log')
        .mockRejectedValueOnce(new Error('audit down'));
      try {
        const res = await file('officer', 'layout', own());
        expect(res.status).toBe(500);
        expect(res.headers['content-disposition']).toBeUndefined();
      } finally {
        failing.mockRestore();
      }
      await layoutLines('officer', own());
      const [line] = await scratch.db.auditLog.findMany({
        where: { userId: id.officer, action: STAY_AUDIT.ENTRIES_EXPORTED },
        orderBy: { createdAt: 'desc' },
        take: 1,
      });
      expect(line.subject).toBe('SuspensionEntry');
      expect(line.metadata).toMatchObject({
        register: 'SUSPENSION',
        recordKind: 'CASE',
        kind: 'layout',
        rows: 6,
      });
      expect(JSON.stringify(line.metadata)).not.toContain(tag);
    });

    it('is refused (400) when no sheet is declared for the register and the kind of record, with no line left', async () => {
      const before = await scratch.db.auditLog.count({
        where: { userId: id.officer, action: STAY_AUDIT.ENTRIES_EXPORTED },
      });
      const res = await file('officer', 'layout', {
        register: 'DISCONTINUATION',
        recordKind: 'INCIDENT',
      });
      expect(res.status).toBe(400);
      expect(
        await scratch.db.auditLog.count({
          where: { userId: id.officer, action: STAY_AUDIT.ENTRIES_EXPORTED },
        }),
      ).toBe(before);
    });

    it('is refused (400) when the rows are more than one import takes, with no line left', async () => {
      const data = Array.from({ length: STAY_IMPORT_MAX_ROWS + 1 }, (_, i) => ({
        code: `${tag}B-bulk-${i}`,
        register: 'SUSPENSION' as const,
        recordKind: 'CASE' as const,
        source: 'MANUAL' as const,
        crimeId: id.crime,
        content: `${tag} bulk ${i}`,
        decisionNumber: `${tag}-BQD-${i}`,
        decisionDate: day('2084-03-10'),
        receivedOn: day('2084-02-01'),
        severity: 'NGHIEM_TRONG' as const,
        assignedTeamId: id.A,
        limitationEndsOn: day('2090-01-01'),
      }));
      await scratch.db.stayEntry.createMany({ data });
      try {
        const before = await scratch.db.auditLog.count({
          where: { userId: id.officer, action: STAY_AUDIT.ENTRIES_EXPORTED },
        });
        const res = await file('officer', 'layout', {
          tk: [`ma~${tag}B-`],
        });
        expect(res.status).toBe(400);
        expect(
          await scratch.db.auditLog.count({
            where: { userId: id.officer, action: STAY_AUDIT.ENTRIES_EXPORTED },
          }),
        ).toBe(before);
        // One fewer is the most that can be imported again: the same filter, narrowed by a ticked row, goes through.
        const one = await scratch.db.stayEntry.findFirstOrThrow({
          where: { code: `${tag}B-bulk-0` },
        });
        expect(
          (await layoutLines('officer', { ids: [one.id] })).lines,
        ).toHaveLength(1);
      } finally {
        await scratch.db.stayEntry.deleteMany({
          where: { code: { startsWith: `${tag}B-bulk-` } },
        });
      }
    });
  });

  describe('"Đầy đủ"', () => {
    it('is refused without exportFull (403) and writes nothing', async () => {
      const res = await file('officer', 'full', own());
      expect(res.status).toBe(403);
    });

    it('has the entries, their accused and their reviews, for who holds exportFull', async () => {
      const sheets = await book('full', 'full', own());
      expect(Object.keys(sheets)).toEqual(['Vụ án', 'Bị can', 'Rà soát']);
      const entriesSheet = sheets['Vụ án'];
      const code = entriesSheet.header.indexOf('Mã');
      expect(entriesSheet.rows.map((r) => r[code]).sort()).toEqual(
        ['a1', 'a2', 'a3', 'masked', 'open', 'formula']
          .map((name) => `${tag}-${name}`)
          .sort(),
      );
      const a1 = entriesSheet.rows.find((r) => r[code] === `${tag}-a1`)!;
      expect(a1[entriesSheet.header.indexOf('Số QĐ')]).toBe(`${tag}-QD-a1`);
      expect(a1[entriesSheet.header.indexOf('Ngày hết thời hiệu')]).toBe(
        '05/05/2085',
      );
      expect(a1[entriesSheet.header.indexOf('Điều luật')]).toBe(
        `Điều 997 · ${tag} crime`,
      );
      const accused = sheets['Bị can'];
      expect(accused.rows.map((r) => r[1]).sort()).toEqual([
        `${tag} bican 1`,
        `${tag} bican 2`,
      ]);
      expect(accused.rows.every((r) => r[0] === `${tag}-a1`)).toBe(true);
      expect(sheets['Rà soát'].rows).toHaveLength(1);
      expect(sheets['Rà soát'].rows[0][4]).toBe(`${tag} review text`);
    });

    it('says "Lệch với hồ sơ gốc" of an entry whose record has left the status, as the list does (AC-103, AC-117)', async () => {
      const made: { entry: string; record: string }[] = [];
      for (const [name, status] of [
        ['kept', 'TAM_DINH_CHI'],
        ['left', 'DANG_DIEU_TRA'],
      ] as const) {
        const record = await scratch.db.case.create({
          data: {
            name: `${tag} case ${name}`,
            status,
            assignedTeamId: id.A,
            caseProvenance: 'DIRECT_DISCOVERY',
          },
        });
        const entry = await make(`Z-${name}`, {
          code: `${tag}Z-${name}`,
          source: 'FROM_CASE',
          caseId: record.id,
        });
        made.push({ entry: entry.id, record: record.id });
      }
      try {
        const sheet = (await book('full', 'full', { tk: [`ma~${tag}Z-`] }))[
          'Vụ án'
        ];
        const cell = (name: string) =>
          sheet.rows.find(
            (r) => r[sheet.header.indexOf('Mã')] === `${tag}Z-${name}`,
          )![sheet.header.indexOf('Lệch với hồ sơ gốc')];
        expect([cell('kept'), cell('left')]).toEqual(['Không', 'Có']);
      } finally {
        await scratch.db.stayEntry.deleteMany({
          where: { id: { in: made.map((m) => m.entry) } },
        });
        await scratch.db.case.deleteMany({
          where: { id: { in: made.map((m) => m.record) } },
        });
      }
    });

    it('hides what the case hides, in the file in full too', async () => {
      const sheets = await book('full', 'full', own());
      const sheet = sheets['Vụ án'];
      const line = sheet.rows.find(
        (r) => r[sheet.header.indexOf('Mã')] === `${tag}-masked`,
      )!;
      expect(line[sheet.header.indexOf('Nội dung')]).toBe('Hạn chế');
      expect(JSON.stringify(sheets)).not.toContain(`${tag} content masked`);
      expect(JSON.stringify(sheets)).not.toContain(`${tag}-QD-masked`);
    });

    it('hides the same cells, and the decisions of the accused, in the file in full', async () => {
      const sheets = await book('full', 'full', { tk: [`ma~${tag}M-`] });
      const joined = JSON.stringify(sheets);
      for (const secret of [
        '01/01/2091',
        `${tag} crime`,
        `${tag}-KT-entry`,
        `${tag}-KT-secret`,
        `${tag}-TDC-secret`,
        `${tag}-QD-maskedAll`,
        'officer',
      ])
        expect(joined).not.toContain(secret);
      // The accused is on the sheet (the name is the register's own), only the decisions are blank.
      expect(sheets['Bị can'].rows.map((r) => r[1])).toEqual([
        `${tag} bican kin`,
      ]);
      // A person with no policy on the case does get the decisions of an accused: the cells are exported.
      const open = JSON.stringify(
        (await book('full', 'full', own()))['Bị can'],
      );
      expect(open).toContain(`${tag}-TDC-a1`);
      expect(open).toContain(`${tag}-KT-a1`);
    });

    it('leaves one audit line naming the kind, with no value in it', async () => {
      await book('full', 'full', own());
      const [line] = await scratch.db.auditLog.findMany({
        where: { userId: id.full, action: STAY_AUDIT.ENTRIES_EXPORTED },
        orderBy: { createdAt: 'desc' },
        take: 1,
      });
      expect(line.metadata).toMatchObject({ kind: 'full', rows: 6 });
      expect(JSON.stringify(line.metadata)).not.toContain(tag);
    });
  });
});
