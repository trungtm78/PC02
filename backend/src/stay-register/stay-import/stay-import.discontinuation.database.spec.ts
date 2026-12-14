import { randomUUID } from 'node:crypto';
import * as ExcelJS from 'exceljs';
import { type StayRegisterKind } from '@prisma/client';
import { AuditService } from '../../audit/audit.service';
import type { DataScope } from '../../auth/services/unit-scope.service';
import { takeTurnOnSharedRow } from '../../common/testing/shared-row-turn';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import { StayEntryCommandService } from '../stay-entry-command.service';
import { STAY_AUDIT } from '../stay-register.codes';
import {
  FIRST_DATA_ROW,
  columnsOf,
  sheetLayoutNamed,
  type ColumnKey,
} from './sheet-layout';
import { STAY_IMPORT_ERROR } from './stay-import.codes';
import { StayImportConfirmService } from './stay-import.confirm';
import {
  StayImportPreviewService,
  type StayImportPreviewResult,
} from './stay-import.preview';
import { buildImportTemplate } from './template';

/**
 * The third sheet of the import, "Vụ án ĐC" (SPEC AC-56, AC-94, BR-01, BR-15; PLAN Task 87), ON REAL POSTGRESQL:
 * a file of that sheet fills the register of the discontinuations and nothing else — its own codes `DC-…`, its own batch,
 * its own right (`import` of `DiscontinuationEntry`) — and a decision the suspension register holds is no duplicate there.
 * The expectations come from the SPEC, not from running the code.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const NOW = new Date('2026-12-13T03:00:00.000Z');
const SHEET = 'Vụ án ĐC';

type Cells = Partial<Record<ColumnKey, ExcelJS.CellValue>>;

async function fileWith(sheet: string, rows: Cells[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load((await buildImportTemplate()) as never);
  const worksheet = workbook.getWorksheet(sheet)!;
  const columns = columnsOf(sheetLayoutNamed(sheet)!);
  rows.forEach((row, i) => {
    for (const column of columns) {
      const value = row[column.key];
      if (value !== undefined)
        worksheet.getCell(FIRST_DATA_ROW + i, column.index).value = value;
    }
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

async function refusal(promise: Promise<unknown>) {
  const error = await promise.then(
    () => {
      throw new Error('expected a refusal');
    },
    (e: unknown) => e,
  );
  const http = error as {
    getStatus?: () => number;
    getResponse?: () => unknown;
  };
  if (!http.getStatus || !http.getResponse) throw error;
  const body = http.getResponse() as { code: string };
  return { status: http.getStatus(), code: body.code };
}

run('the import of the sheet "Vụ án ĐC" on PostgreSQL', () => {
  jest.setTimeout(300_000);
  let scratch: ScratchDatabase;
  let previews: StayImportPreviewService;
  let confirmation: StayImportConfirmService;
  const tag = `sid-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const createdCrimes: string[] = [];
  const teamName = (t: string) => `${tag} Tổ công tác Số ${t}`;
  let crime173 = '';
  let counter = 0;

  const scope = (): DataScope => ({
    teamIds: [id.T1],
    userIds: [],
    writableTeamIds: [id.T1],
    writableUserIds: [],
  });

  /** One case row of the sheet; `own` tags the content so a test counts only its own entries. */
  let own = '';
  const caseRow = (over: Cells = {}): Cells => ({
    crimeArticle: 173,
    content: `${own} nội dung`,
    severity: 'NT',
    occurredOn: '01/01/2020',
    prosecutionDecisionNumber: '47',
    prosecutionDecisionDate: '11/01/2000',
    decisionNumber: `${tag}-${(counter += 1)}/QĐ`,
    decisionDate: '05/05/2026',
    custodyTeam: teamName('1'),
    accusedName: `${tag} Nguyễn Văn Bình`,
    accusedBirthYear: 1980,
    ...over,
  });

  const preview = async (
    rows: Cells[],
    who: string,
    importable: StayRegisterKind[],
    sheet = SHEET,
  ): Promise<StayImportPreviewResult> =>
    previews.preview(
      {
        buffer: await fileWith(sheet, rows),
        fileName: 'so-dinh-chi.xlsx',
        sheet,
      },
      { actorId: id[who], scope: scope(), importable, now: NOW },
    );
  const confirm = (previewId: string, who: string) =>
    confirmation.confirm(
      { previewId, choices: [] },
      { actor: { id: id[who] }, scope: scope(), now: NOW },
    );
  const mine = () =>
    scratch.db.stayEntry.findMany({
      where: { content: { contains: own } },
      include: { accused: { orderBy: { position: 'asc' } } },
      orderBy: { code: 'asc' },
    });

  beforeEach(() => {
    own = `${tag}-t${(counter += 1)}`;
  });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    await takeTurnOnSharedRow(scratch.pg, 'stay-settings');
    const person = async (key: string, held: [string, string][]) => {
      const role = await db.role.create({ data: { name: `${tag}-${key}` } });
      for (const [action, subject] of held) {
        const permission = await db.permission.upsert({
          where: { action_subject: { action, subject } },
          update: {},
          create: { action, subject },
        });
        await db.rolePermission.create({
          data: { roleId: role.id, permissionId: permission.id },
        });
      }
      id[key] = (
        await db.user.create({
          data: {
            username: `${tag}-${key}`,
            passwordHash: 'x',
            roleId: role.id,
          },
        })
      ).id;
    };
    const reading: [string, string][] = [
      ['read', 'Case'],
      ['read', 'Incident'],
    ];
    const of = (subject: string): [string, string][] =>
      ['read', 'write', 'edit', 'import'].map((a) => [a, subject]);
    await person('dcOnly', [...of('DiscontinuationEntry'), ...reading]);
    await person('tdcOnly', [...of('SuspensionEntry'), ...reading]);
    await person('both', [
      ...of('DiscontinuationEntry'),
      ...of('SuspensionEntry'),
      ...reading,
    ]);
    id.T1 = (
      await db.team.create({
        data: { code: `${tag}-T1`, name: teamName('1') },
      })
    ).id;
    for (const who of ['dcOnly', 'tdcOnly', 'both'])
      await db.userTeam.create({ data: { userId: id[who], teamId: id.T1 } });
    const found = await db.crime.findUnique({ where: { code: 'D173' } });
    const crime =
      found ??
      (await db.crime.create({
        data: {
          code: 'D173',
          name: `${tag} Điều 173`,
          articleNo: 173,
          chapter: 'XVI',
        },
      }));
    if (!found) createdCrimes.push(crime.id);
    crime173 = crime.id;
    previews = new StayImportPreviewService(db as never);
    confirmation = new StayImportConfirmService(
      db as never,
      new StayEntryCommandService(db as never, new AuditService(db as never)),
      new AuditService(db as never),
    );
  });

  afterAll(async () => {
    const { db } = scratch;
    try {
      const userIds = (
        await db.user.findMany({
          where: { username: { startsWith: tag } },
          select: { id: true },
        })
      ).map((u) => u.id);
      const entryIds = (
        await db.stayEntry.findMany({
          where: {
            OR: [{ code: { startsWith: tag } }, { content: { contains: tag } }],
          },
          select: { id: true },
        })
      ).map((e) => e.id);
      await db.stayImportBatchRow.deleteMany({
        where: {
          OR: [
            { entryId: { in: entryIds } },
            { batch: { createdById: { in: userIds } } },
          ],
        },
      });
      await db.auditLog.deleteMany({ where: { userId: { in: userIds } } });
      await db.stayEntry.deleteMany({ where: { id: { in: entryIds } } });
      await db.stayImportBatch.deleteMany({
        where: { createdById: { in: userIds } },
      });
      await db.stayImportPreview.deleteMany({
        where: { createdById: { in: userIds } },
      });
      await db.crime.deleteMany({ where: { id: { in: createdCrimes } } });
      await db.userTeam.deleteMany({ where: { userId: { in: userIds } } });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
      await db.rolePermission.deleteMany({
        where: { role: { name: { startsWith: tag } } },
      });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    } finally {
      await scratch.close();
    }
  });

  it('fills the register of the discontinuations: its own codes, kind case, source Excel, in force, one batch', async () => {
    const shown = await preview(
      [
        caseRow(),
        caseRow({
          decisionNumber: `${tag}-other/QĐ`,
          accusedName: 'Lê Văn Cường',
        }),
      ],
      'dcOnly',
      ['DISCONTINUATION'],
    );
    expect(shown.canConfirm).toBe(true);

    const result = await confirm(shown.previewId, 'dcOnly');

    expect(result).toMatchObject({
      register: 'DISCONTINUATION',
      recordKind: 'CASE',
      added: 2,
      updated: 0,
      skipped: 0,
    });
    const entries = await mine();
    expect(entries).toHaveLength(2);
    for (const entry of entries) {
      expect(entry.code).toMatch(/^DC-\d{4}-\d{5}$/);
      expect(entry).toMatchObject({
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
        source: 'EXCEL',
        status: 'ACTIVE',
        importBatchId: result.batchId,
        createdById: id.dcOnly,
        crimeId: crime173,
        assignedTeamId: id.T1,
      });
      // The limitation is computed by the register's one rule, as for any entry (the words of it are the list's).
      expect(entry.limitationEndsOn).not.toBeNull();
    }
    const batch = await scratch.db.stayImportBatch.findUniqueOrThrow({
      where: { id: result.batchId },
    });
    expect(batch).toMatchObject({
      kind: 'EXCEL',
      register: 'DISCONTINUATION',
      sheetName: SHEET,
      addedCount: 2,
    });
    const line = await scratch.db.auditLog.findFirstOrThrow({
      where: { action: STAY_AUDIT.IMPORT_CONFIRMED, subjectId: result.batchId },
    });
    expect(line.metadata).toMatchObject({
      register: 'DISCONTINUATION',
      sheet: SHEET,
      added: 2,
    });
  });

  it('puts the rows of one case on one entry with its accused, as the suspension sheet does', async () => {
    const shown = await preview(
      [
        caseRow({ decisionNumber: `${tag}-case/QĐ` }),
        caseRow({
          decisionNumber: `${tag}-case/QĐ`,
          accusedName: 'Lê Văn Cường',
          accusedBirthYear: 1990,
        }),
      ],
      'dcOnly',
      ['DISCONTINUATION'],
    );
    expect(shown.rows.map((r) => r.mergedInto)).toEqual([null, FIRST_DATA_ROW]);

    await confirm(shown.previewId, 'dcOnly');

    const entries = await mine();
    expect(entries).toHaveLength(1);
    expect(entries[0].accused.map((a) => [a.fullName, a.birthYear])).toEqual([
      [`${tag} Nguyễn Văn Bình`, 1980],
      ['Lê Văn Cường', 1990],
    ]);
  });

  it('does not take a decision the suspension register holds for a duplicate: the rule is per register (BR-15)', async () => {
    const decisionNumber = `${tag}-shared/QĐ`;
    await scratch.db.stayEntry.create({
      data: {
        code: `${tag}-held`,
        register: 'SUSPENSION',
        recordKind: 'CASE',
        source: 'MANUAL',
        assignedTeamId: id.T1,
        decisionNumber,
        decisionDate: new Date('2026-05-05T00:00:00.000Z'),
        content: `${own} held by the suspension register`,
      },
    });

    const shown = await preview([caseRow({ decisionNumber })], 'dcOnly', [
      'DISCONTINUATION',
    ]);

    expect(shown.rows[0].duplicate).toBeNull();
    expect(shown.canConfirm).toBe(true);
    await confirm(shown.previewId, 'dcOnly');
    const entries = await mine();
    expect(entries.map((e) => e.register).sort()).toEqual([
      'DISCONTINUATION',
      'SUSPENSION',
    ]);
  });

  it('marks a decision the register of the discontinuations holds as a duplicate, with the entry of that register', async () => {
    const decisionNumber = `${tag}-twice/QĐ`;
    const first = await preview([caseRow({ decisionNumber })], 'dcOnly', [
      'DISCONTINUATION',
    ]);
    await confirm(first.previewId, 'dcOnly');

    const again = await preview([caseRow({ decisionNumber })], 'dcOnly', [
      'DISCONTINUATION',
    ]);

    expect(again.rows[0].duplicate).toMatchObject({
      kind: 'ACTIVE',
      entry: { code: expect.stringMatching(/^DC-/) as string },
    });
  });

  it('is for who holds the right to import into that register: a holder of the suspension register only is refused', async () => {
    const refused = await refusal(
      preview([caseRow()], 'tdcOnly', ['SUSPENSION']),
    );

    expect(refused).toMatchObject({
      status: 403,
      code: STAY_IMPORT_ERROR.SHEET_NOT_PERMITTED,
    });
    expect(await mine()).toHaveLength(0);
  });

  it('asks the right again when it confirms: a right taken away after the preview writes nothing', async () => {
    const shown = await preview([caseRow()], 'both', ['DISCONTINUATION']);
    const role = await scratch.db.role.findFirstOrThrow({
      where: { name: `${tag}-both` },
    });
    const permission = await scratch.db.permission.findUniqueOrThrow({
      where: {
        action_subject: { action: 'import', subject: 'DiscontinuationEntry' },
      },
    });
    await scratch.db.rolePermission.deleteMany({
      where: { roleId: role.id, permissionId: permission.id },
    });
    try {
      const refused = await refusal(confirm(shown.previewId, 'both'));

      expect(refused).toMatchObject({
        status: 403,
        code: STAY_IMPORT_ERROR.SHEET_NOT_PERMITTED,
      });
      expect(await mine()).toHaveLength(0);
    } finally {
      await scratch.db.rolePermission.create({
        data: { roleId: role.id, permissionId: permission.id },
      });
    }
  });
});
