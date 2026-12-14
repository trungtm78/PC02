import { randomUUID } from 'node:crypto';
import * as ExcelJS from 'exceljs';
import type { Prisma, StayRegisterKind } from '@prisma/client';
import { AuditService } from '../../audit/audit.service';
import type { DataScope } from '../../auth/services/unit-scope.service';
import { takeTurnOnSharedRow } from '../../common/testing/shared-row-turn';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import { StayEntryCommandService } from '../stay-entry-command.service';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from '../stay-register.codes';
import {
  FIRST_DATA_ROW,
  columnsOf,
  sheetLayoutNamed,
  type ColumnKey,
} from './sheet-layout';
import {
  STAY_IMPORT_CHOICE,
  STAY_IMPORT_ERROR,
  STAY_IMPORT_PREVIEW_TTL_MS,
  type StayImportChoice,
} from './stay-import.codes';
import {
  StayImportConfirmService,
  type ConfirmStayImportResult,
} from './stay-import.confirm';
import {
  StayImportPreviewService,
  type StayImportPreviewResult,
  type StoredImportPreview,
} from './stay-import.preview';
import { buildImportTemplate } from './template';
import { StayImportReportService } from './stay-import.report';

/**
 * The confirmation of an Excel import (SPEC L4 step 3; BR-14, BR-15, BR-27; AC-60, AC-61, AC-62, AC-63, AC-94; E-09,
 * E-20), ON REAL POSTGRESQL. Expected values come from the SPEC, not from running the code:
 *   every row is written in ONE transaction: a row refused at the end leaves none written, a blocked file writes none,
 *   a missing or impossible choice writes none; the preview is claimed once, by its creator, within 30 minutes, and a
 *   refusal gives it back; of two confirmations at the same moment one wins and the rows are written once; the preview
 *   outlives the service that made it; the result says the three numbers; "Cập nhật" changes only the cells the file has
 *   a value for, never the key cells, adds the accused the entry lacks and removes nobody; "Tạo bản ghi mới" is for an
 *   ended entry only; the register of the discontinuations takes no incident (AC-94).
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

/** The clock: 10:00 on 13 Dec 2026 in Việt Nam. */
const NOW = new Date('2026-12-13T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

interface Refusal {
  status: number;
  code: string;
  details: Record<string, unknown>[];
}

async function refusal(promise: Promise<unknown>): Promise<Refusal> {
  const error = await promise.then(
    () => {
      throw new Error('expected the confirmation to be refused');
    },
    (e: unknown) => e,
  );
  const http = error as {
    getStatus?: () => number;
    getResponse?: () => unknown;
  };
  if (!http.getStatus || !http.getResponse) throw error;
  const body = http.getResponse() as {
    code: string;
    details: Record<string, unknown>[];
  };
  return { status: http.getStatus(), code: body.code, details: body.details };
}

type Cells = Partial<Record<ColumnKey, ExcelJS.CellValue>>;

/** The template with `rows` written into `sheet` from row 5, each cell under the column of its key. */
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

run('the confirmation of an Excel import on PostgreSQL', () => {
  jest.setTimeout(300_000);
  let scratch: ScratchDatabase;
  let previews: StayImportPreviewService;
  let confirmation: StayImportConfirmService;
  let reports: StayImportReportService;
  const tag = `sic-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const createdCrimes: string[] = [];
  const teamName = (t: string) => `${tag} Tổ công tác Số ${t}`;
  const BOTH: StayRegisterKind[] = ['SUSPENSION', 'DISCONTINUATION'];

  /** The importer reads T1 and T2 and writes T1 only. */
  const scope = (): DataScope => ({
    teamIds: [id.T1, id.T2],
    userIds: [],
    writableTeamIds: [id.T1],
    writableUserIds: [],
  });

  let decisions = 0;
  const incident = (over: Cells = {}): Cells => ({
    crimeArticle: 173,
    content: `${tag} nội dung`,
    severity: 'NT',
    decisionNumber: `${tag}-${(decisions += 1)}/QĐ`,
    decisionDate: '03/03/2026',
    custodyTeam: teamName('1'),
    ...over,
  });
  const caseRow = (over: Cells = {}): Cells => ({
    crimeArticle: 173,
    content: `${tag} nội dung vụ án`,
    prosecutionDecisionNumber: '47',
    prosecutionDecisionDate: '11/01/2000',
    decisionNumber: `${tag}-${(decisions += 1)}/QĐ`,
    decisionDate: '05/05/2026',
    custodyTeam: teamName('1'),
    accusedName: `${tag} Nguyễn Văn Bình`,
    accusedBirthYear: 1980,
    ...over,
  });

  const preview = async (
    sheet: string,
    rows: Cells[],
    who = 'importer',
  ): Promise<StayImportPreviewResult> =>
    previews.preview(
      {
        buffer: await fileWith(sheet, rows),
        fileName: 'so-tam-dinh-chi.xlsx',
        sheet,
      },
      { actorId: id[who], scope: scope(), importable: BOTH, now: NOW },
    );

  const confirm = (
    previewId: string,
    choices: { rowNumber: number; choice: StayImportChoice }[] = [],
    who = 'importer',
    now = NOW,
    service = confirmation,
  ): Promise<ConfirmStayImportResult> =>
    service.confirm(
      { previewId, choices },
      { actor: { id: id[who] }, scope: scope(), now },
    );

  const entriesWith = (needle: string) =>
    scratch.db.stayEntry.findMany({
      where: { content: { contains: needle } },
      orderBy: { code: 'asc' },
    });
  /** The tag of one test, in the content of its rows, so a test counts only its own entries. */
  let own = '';
  const named = (over: Cells = {}): Cells =>
    incident({ content: `${own} nội dung`, ...over });
  const mine = () => entriesWith(own);
  const batchesOfImporter = () =>
    scratch.db.stayImportBatch.count({ where: { createdById: id.importer } });
  const stored = async (previewId: string) =>
    scratch.db.stayImportPreview.findUniqueOrThrow({
      where: { id: previewId },
    });
  const seedEntry = (
    name: string,
    data: Partial<Prisma.StayEntryUncheckedCreateInput>,
  ) =>
    scratch.db.stayEntry.create({
      data: {
        code: `${tag}-${name}`,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        source: 'MANUAL',
        assignedTeamId: id.T1,
        crimeId: crimeOf[173],
        severity: 'NGHIEM_TRONG',
        receivedOn: day('2026-01-01'),
        occurredOn: day('2026-01-01'),
        limitationEndsOn: day('2090-01-01'),
        ...data,
      },
    });
  const crimeOf: Record<number, string> = {};

  beforeEach(() => {
    own = `${tag}-t${(decisions += 1)}`;
  });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    await takeTurnOnSharedRow(scratch.pg, 'stay-settings');
    const permission = async (action: string, subject: string) =>
      (
        await db.permission.upsert({
          where: { action_subject: { action, subject } },
          update: {},
          create: { action, subject },
        })
      ).id;
    const person = async (key: string, held: [string, string][]) => {
      const role = await db.role.create({ data: { name: `${tag}-${key}` } });
      for (const [action, subject] of held)
        await db.rolePermission.create({
          data: {
            roleId: role.id,
            permissionId: await permission(action, subject),
          },
        });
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
    const registers = ['SuspensionEntry', 'DiscontinuationEntry'];
    const all = (actions: string[]) =>
      registers.flatMap((subject) =>
        actions.map((action) => [action, subject] as [string, string]),
      );
    const reading: [string, string][] = [
      ['read', 'Case'],
      ['read', 'Incident'],
    ];
    await person('importer', [
      ...all(['read', 'write', 'edit', 'import', 'delete']),
      ...reading,
    ]);
    await person('noEdit', [...all(['read', 'write', 'import']), ...reading]);
    await person('noImport', [...all(['read', 'write', 'edit']), ...reading]);
    await person('other', [
      ...all(['read', 'write', 'edit', 'import']),
      ...reading,
    ]);
    for (const t of ['1', '2']) {
      id[`T${t}`] = (
        await db.team.create({
          data: { code: `${tag}-T${t}`, name: teamName(t) },
        })
      ).id;
    }
    for (const who of ['importer', 'noEdit', 'noImport', 'other'])
      for (const team of ['T1', 'T2'])
        await db.userTeam.create({
          data: { userId: id[who], teamId: id[team] },
        });
    for (const article of [142, 173]) {
      const code = `D${article}`;
      const found = await db.crime.findUnique({ where: { code } });
      const crime =
        found ??
        (await db.crime.create({
          data: {
            code,
            name: `${tag} Điều ${article}`,
            articleNo: article,
            chapter: 'XVI',
          },
        }));
      if (!found) createdCrimes.push(crime.id);
      crimeOf[article] = crime.id;
    }
    previews = new StayImportPreviewService(db as never);
    reports = new StayImportReportService(db as never);
    id.T3 = (
      await db.team.create({
        data: { code: `${tag}-T3`, name: teamName('3') },
      })
    ).id;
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

  describe('writing the rows (AC-62)', () => {
    it('writes every row, says the three numbers and names the batch of each entry', async () => {
      const shown = await preview('Vụ việc TĐC', [named(), named(), named()]);
      expect(shown.canConfirm).toBe(true);

      const result = await confirm(shown.previewId);

      expect(result).toMatchObject({
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        added: 3,
        updated: 0,
        skipped: 0,
      });
      const entries = await mine();
      expect(entries).toHaveLength(3);
      for (const entry of entries) {
        expect(entry.source).toBe('EXCEL');
        expect(entry.importBatchId).toBe(result.batchId);
        expect(entry.createdById).toBe(id.importer);
      }
      const batch = await scratch.db.stayImportBatch.findUniqueOrThrow({
        where: { id: result.batchId },
        include: { rows: true },
      });
      expect(batch).toMatchObject({
        kind: 'EXCEL',
        register: 'SUSPENSION',
        fileName: 'so-tam-dinh-chi.xlsx',
        sheetName: 'Vụ việc TĐC',
        addedCount: 3,
        updatedCount: 0,
        skippedCount: 0,
        createdById: id.importer,
      });
      expect(batch.rows.map((r) => r.action)).toEqual([
        'ADDED',
        'ADDED',
        'ADDED',
      ]);
      expect((await stored(shown.previewId)).usedAt).not.toBeNull();
    });

    it('writes an audit line of metadata only: the counts and the file, never a cell', async () => {
      const shown = await preview('Vụ việc TĐC', [named()]);
      const result = await confirm(shown.previewId);

      const line = await scratch.db.auditLog.findFirstOrThrow({
        where: {
          action: STAY_AUDIT.IMPORT_CONFIRMED,
          subjectId: result.batchId,
        },
      });
      expect(line.userId).toBe(id.importer);
      expect(line.metadata).toEqual({
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        sheet: 'Vụ việc TĐC',
        fileName: 'so-tam-dinh-chi.xlsx',
        added: 1,
        updated: 0,
        skipped: 0,
      });
    });

    it('writes none of the rows when the last one is refused when written', async () => {
      const last = `${tag}-late/QĐ`;
      const shown = await preview('Vụ việc TĐC', [
        named(),
        named(),
        named({ decisionNumber: last }),
      ]);
      expect(shown.canConfirm).toBe(true);
      // After the preview, somebody records the decision of the last row: the register refuses it as a duplicate.
      await seedEntry('late', {
        decisionNumber: last,
        decisionDate: day('2026-03-03'),
        content: `${own} already`,
      });
      const batches = await batchesOfImporter();

      const refused = await refusal(confirm(shown.previewId));

      expect(refused).toMatchObject({
        status: 409,
        code: STAY_IMPORT_ERROR.ROW_REFUSED,
      });
      expect(refused.details[0]).toMatchObject({
        rowNumber: FIRST_DATA_ROW + 2,
        code: STAY_ERROR.DUPLICATE_DECISION,
      });
      // Only the entry made by hand is there: not the two rows before the last, no batch, no history.
      expect(await mine()).toHaveLength(1);
      expect(await batchesOfImporter()).toBe(batches);
      // The refusal gave the preview back: once the cause is gone it confirms.
      expect((await stored(shown.previewId)).usedAt).toBeNull();
      await scratch.db.stayEntry.deleteMany({ where: { code: `${tag}-late` } });
      expect(await confirm(shown.previewId)).toMatchObject({ added: 3 });
    });

    it('writes none of the rows of a file with a blocking finding, even asked by hand', async () => {
      const shown = await preview('Vụ việc TĐC', [
        named(),
        named({ content: null as never }),
      ]);
      expect(shown.canConfirm).toBe(false);
      const batches = await batchesOfImporter();

      const refused = await refusal(confirm(shown.previewId));

      expect(refused).toMatchObject({
        status: 400,
        code: STAY_IMPORT_ERROR.CONFIRM_BLOCKED,
        details: [{ rows: [FIRST_DATA_ROW + 1] }],
      });
      expect(await mine()).toHaveLength(0);
      expect(await batchesOfImporter()).toBe(batches);
    });

    it('refuses an incident for the register of the discontinuations, whatever the preview says (AC-94)', async () => {
      const shown = await preview('Vụ việc TĐC', [named()]);
      const kept = await stored(shown.previewId);
      const payload = kept.payload as unknown as StoredImportPreview;
      await scratch.db.stayImportPreview.update({
        where: { id: shown.previewId },
        data: {
          payload: { ...payload, register: 'DISCONTINUATION' } as never,
        },
      });

      const refused = await refusal(confirm(shown.previewId));

      expect(refused).toMatchObject({
        code: STAY_ERROR.REGISTER_RECORD_KIND_INVALID,
      });
      expect(await mine()).toHaveLength(0);
    });

    it('refuses a person who no longer holds the right to import into the register', async () => {
      const shown = await preview('Vụ việc TĐC', [named()], 'noImport');

      const refused = await refusal(confirm(shown.previewId, [], 'noImport'));

      expect(refused).toMatchObject({
        status: 403,
        code: STAY_IMPORT_ERROR.SHEET_NOT_PERMITTED,
      });
      expect(await mine()).toHaveLength(0);
    });

    /**
     * NF-02 asks 5,000 rows within 30 seconds. Each row is written by the command of the form (every rule of the
     * register applies to it), about 16 statements a row: measured on the development machine at ~37 ms a row, so 5,000
     * rows take ~3 minutes and NF-02 is NOT met (see the report of Task 65). The test below holds the rate to a
     * generous ceiling so it cannot get worse unseen; `STAY_IMPORT_LOAD_ROWS=5000 STAY_IMPORT_NF02=1` runs NF-02 itself.
     */
    it('writes 200 rows in one confirmation at no more than 100 ms a row (rate guard; NF-02 is measured apart)', async () => {
      const count = Number(process.env.STAY_IMPORT_LOAD_ROWS ?? 200);
      const rows = Array.from({ length: count }, () => named());
      const previewStarted = Date.now();
      const shown = await preview('Vụ việc TĐC', rows);
      const previewSeconds = (Date.now() - previewStarted) / 1000;
      expect(shown.canConfirm).toBe(true);

      const started = Date.now();
      const result = await confirm(shown.previewId);
      const seconds = (Date.now() - started) / 1000;

      console.log(
        `rows=${count} preview=${previewSeconds}s confirm=${seconds}s`,
      );
      expect(result.added).toBe(count);
      expect(await mine()).toHaveLength(count);
      const ceiling =
        process.env.STAY_IMPORT_NF02 === '1' ? (30 * count) / 5000 : count / 10;
      expect(seconds).toBeLessThan(ceiling);
    });
  });

  describe('the preview is claimed once, by its creator, in time (AC-63, E-09, E-20)', () => {
    it('refuses a second confirmation and writes nothing more', async () => {
      const shown = await preview('Vụ việc TĐC', [named()]);
      await confirm(shown.previewId);

      const second = await refusal(confirm(shown.previewId));

      expect(second).toMatchObject({
        status: 409,
        code: STAY_IMPORT_ERROR.PREVIEW_USED,
      });
      expect(await mine()).toHaveLength(1);
    });

    it('lets one of two confirmations at the same moment win, and writes the rows once', async () => {
      const shown = await preview('Vụ việc TĐC', [named(), named()]);

      const settled = await Promise.allSettled([
        confirm(shown.previewId),
        confirm(shown.previewId),
      ]);

      expect(settled.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
      const lost = settled.find(
        (s): s is PromiseRejectedResult => s.status === 'rejected',
      )!;
      expect(lost.reason).toMatchObject({
        code: STAY_IMPORT_ERROR.PREVIEW_USED,
      });
      expect(await mine()).toHaveLength(2);
    });

    it('refuses another person and leaves the preview to its creator', async () => {
      const shown = await preview('Vụ việc TĐC', [named()]);

      const refused = await refusal(confirm(shown.previewId, [], 'other'));

      expect(refused).toMatchObject({
        status: 403,
        code: STAY_IMPORT_ERROR.PREVIEW_OTHER_USER,
      });
      expect(await mine()).toHaveLength(0);
      expect((await stored(shown.previewId)).usedAt).toBeNull();
      expect(await confirm(shown.previewId)).toMatchObject({ added: 1 });
    });

    it('refuses a preview older than 30 minutes, and one that never was', async () => {
      const shown = await preview('Vụ việc TĐC', [named()]);

      const late = await refusal(
        confirm(
          shown.previewId,
          [],
          'importer',
          new Date(NOW.getTime() + STAY_IMPORT_PREVIEW_TTL_MS + 1000),
        ),
      );
      const unknown = await refusal(confirm(`${tag}-nothing`));

      expect(late).toMatchObject({
        status: 409,
        code: STAY_IMPORT_ERROR.PREVIEW_EXPIRED,
      });
      expect(unknown).toMatchObject({
        status: 404,
        code: STAY_IMPORT_ERROR.PREVIEW_NOT_FOUND,
      });
      expect(await mine()).toHaveLength(0);
    });

    it('still confirms after the service that made it is gone (a restart)', async () => {
      const shown = await preview('Vụ việc TĐC', [named()]);
      const afterRestart = new StayImportConfirmService(
        scratch.db as never,
        new StayEntryCommandService(
          scratch.db as never,
          new AuditService(scratch.db as never),
        ),
        new AuditService(scratch.db as never),
      );

      const result = await confirm(
        shown.previewId,
        [],
        'importer',
        NOW,
        afterRestart,
      );

      expect(result.added).toBe(1);
    });
  });

  describe('a row the register has already (AC-61, BR-15)', () => {
    const decisionOf = (name: string) => `${tag}-${name}/QĐ`;

    it('is written only when a choice offered by the row is given for it', async () => {
      await seedEntry('dup-a', {
        decisionNumber: decisionOf('dup-a'),
        decisionDate: day('2026-03-03'),
        content: `${own} old`,
      });
      const shown = await preview('Vụ việc TĐC', [
        named({ decisionNumber: decisionOf('dup-a') }),
        named(),
      ]);
      expect(shown.rows[0].duplicate?.kind).toBe('ACTIVE');

      const missing = await refusal(confirm(shown.previewId));
      const wrong = await refusal(
        confirm(shown.previewId, [
          { rowNumber: FIRST_DATA_ROW, choice: STAY_IMPORT_CHOICE.CREATE },
        ]),
      );
      const forNoDuplicate = await refusal(
        confirm(shown.previewId, [
          { rowNumber: FIRST_DATA_ROW, choice: STAY_IMPORT_CHOICE.SKIP },
          { rowNumber: FIRST_DATA_ROW + 1, choice: STAY_IMPORT_CHOICE.SKIP },
        ]),
      );

      expect(missing).toMatchObject({
        status: 400,
        code: STAY_IMPORT_ERROR.CHOICE_MISSING,
        details: [{ rows: [FIRST_DATA_ROW] }],
      });
      expect(wrong.code).toBe(STAY_IMPORT_ERROR.CHOICE_NOT_OFFERED);
      expect(forNoDuplicate.code).toBe(STAY_IMPORT_ERROR.CHOICE_NOT_OFFERED);
      expect(await mine()).toHaveLength(1);
    });

    it('is skipped, counted and left as it is', async () => {
      const old = await seedEntry('skip-a', {
        decisionNumber: decisionOf('skip-a'),
        decisionDate: day('2026-03-03'),
        content: `${own} old`,
      });
      const shown = await preview('Vụ việc TĐC', [
        named({ decisionNumber: decisionOf('skip-a'), content: `${own} new` }),
        named(),
      ]);

      const result = await confirm(shown.previewId, [
        { rowNumber: FIRST_DATA_ROW, choice: STAY_IMPORT_CHOICE.SKIP },
      ]);

      expect(result).toMatchObject({ added: 1, updated: 0, skipped: 1 });
      const after = await scratch.db.stayEntry.findUniqueOrThrow({
        where: { id: old.id },
      });
      expect(after.content).toBe(`${own} old`);
      expect(after.updatedAt).toEqual(old.updatedAt);
      const batchRows = await scratch.db.stayImportBatchRow.findMany({
        where: { batchId: result.batchId },
        orderBy: { action: 'asc' },
      });
      expect(batchRows.map((r) => r.action).sort()).toEqual([
        'ADDED',
        'SKIPPED',
      ]);
    });

    it('is updated only in the cells the file has a value for, never a key cell, and nothing is emptied', async () => {
      const old = await seedEntry('upd-a', {
        decisionNumber: '22/QĐ-' + tag,
        decisionDate: day('2026-03-03'),
        content: `${own} old content`,
        note: `${own} kept note`,
        severity: 'NGHIEM_TRONG',
      });
      // The number is written in another way (the same decision, BR-15); the note cell is empty.
      const shown = await preview('Vụ việc TĐC', [
        named({
          decisionNumber: ' 22/qđ-' + tag + ' ',
          content: `${own} new content`,
        }),
      ]);
      expect(shown.rows[0].duplicate?.kind).toBe('ACTIVE');

      const result = await confirm(shown.previewId, [
        { rowNumber: FIRST_DATA_ROW, choice: STAY_IMPORT_CHOICE.UPDATE },
      ]);

      expect(result).toMatchObject({ added: 0, updated: 1, skipped: 0 });
      const after = await scratch.db.stayEntry.findUniqueOrThrow({
        where: { id: old.id },
      });
      expect(after.content).toBe(`${own} new content`);
      expect(after.note).toBe(`${own} kept note`);
      expect(after.severity).toBe('NGHIEM_TRONG');
      expect(after.decisionNumber).toBe('22/QĐ-' + tag);
      expect(after.decisionDate).toEqual(day('2026-03-03'));
      expect(after.assignedTeamId).toBe(id.T1);
      expect(after.updatedAt.getTime()).toBeGreaterThan(
        old.updatedAt.getTime(),
      );
      const changes = await scratch.db.stayEntryChange.findMany({
        where: { entryId: old.id, kind: STAY_CHANGE_KIND.UPDATE },
      });
      // The cell the file changed is written; the register computes the limitation again from it (BR-08); no key cell,
      // and no cell the file left empty, is in the history.
      const fields = changes.map((c) => c.field);
      expect(fields).toContain('content');
      for (const untouched of [
        'decisionNumber',
        'decisionDate',
        'assignedTeamId',
        'note',
        'severity',
      ])
        expect(fields).not.toContain(untouched);
      const batchRows = await scratch.db.stayImportBatchRow.findMany({
        where: { batchId: result.batchId },
      });
      expect(batchRows).toMatchObject([{ entryId: old.id, action: 'UPDATED' }]);
    });

    it('counts an update that changes nothing as skipped', async () => {
      const old = await seedEntry('upd-same', {
        decisionNumber: decisionOf('upd-same'),
        decisionDate: day('2026-03-03'),
        content: `${own} same`,
      });
      const shown = await preview('Vụ việc TĐC', [
        named({
          decisionNumber: decisionOf('upd-same'),
          content: `${own} same`,
        }),
      ]);

      const result = await confirm(shown.previewId, [
        { rowNumber: FIRST_DATA_ROW, choice: STAY_IMPORT_CHOICE.UPDATE },
      ]);

      expect(result).toMatchObject({ added: 0, updated: 0, skipped: 1 });
      const after = await scratch.db.stayEntry.findUniqueOrThrow({
        where: { id: old.id },
      });
      expect(after.updatedAt).toEqual(old.updatedAt);
    });

    it('is refused for a person without the right to edit, and nothing is written', async () => {
      await seedEntry('upd-noedit', {
        decisionNumber: decisionOf('upd-noedit'),
        decisionDate: day('2026-03-03'),
        content: `${own} old`,
      });
      const shown = await preview(
        'Vụ việc TĐC',
        [named({ decisionNumber: decisionOf('upd-noedit') }), named()],
        'noEdit',
      );

      const refused = await refusal(
        confirm(
          shown.previewId,
          [{ rowNumber: FIRST_DATA_ROW, choice: STAY_IMPORT_CHOICE.UPDATE }],
          'noEdit',
        ),
      );

      expect(refused).toMatchObject({
        status: 403,
        code: STAY_IMPORT_ERROR.UPDATE_NOT_PERMITTED,
      });
      expect(await mine()).toHaveLength(1);
    });

    it('refuses the whole file when the entry changed after the preview (BR-20)', async () => {
      const old = await seedEntry('upd-stale', {
        decisionNumber: decisionOf('upd-stale'),
        decisionDate: day('2026-03-03'),
        content: `${own} old`,
      });
      const shown = await preview('Vụ việc TĐC', [
        named({ decisionNumber: decisionOf('upd-stale') }),
        named(),
      ]);
      await scratch.db.stayEntry.update({
        where: { id: old.id },
        data: { note: `${own} somebody else` },
      });

      const refused = await refusal(
        confirm(shown.previewId, [
          { rowNumber: FIRST_DATA_ROW, choice: STAY_IMPORT_CHOICE.UPDATE },
        ]),
      );

      expect(refused).toMatchObject({
        status: 409,
        code: STAY_IMPORT_ERROR.ROW_REFUSED,
      });
      expect(refused.details[0]).toMatchObject({
        rowNumber: FIRST_DATA_ROW,
        code: STAY_ERROR.ENTRY_CHANGED,
      });
      expect(await mine()).toHaveLength(1);
    });

    it('creates a new entry over an ENDED one and leaves the old one as it is', async () => {
      const ended = await seedEntry('new-over-ended', {
        decisionNumber: decisionOf('new-over-ended'),
        decisionDate: day('2026-03-03'),
        content: `${own} ended`,
        status: 'RESTORED',
        endedAt: NOW,
      });
      const shown = await preview('Vụ việc TĐC', [
        named({ decisionNumber: decisionOf('new-over-ended') }),
      ]);
      expect(shown.rows[0].duplicate).toMatchObject({
        kind: 'ENDED',
        choices: [STAY_IMPORT_CHOICE.SKIP, STAY_IMPORT_CHOICE.CREATE],
      });

      const result = await confirm(shown.previewId, [
        { rowNumber: FIRST_DATA_ROW, choice: STAY_IMPORT_CHOICE.CREATE },
      ]);

      expect(result).toMatchObject({ added: 1, updated: 0, skipped: 0 });
      const after = await scratch.db.stayEntry.findUniqueOrThrow({
        where: { id: ended.id },
      });
      expect(after.status).toBe('RESTORED');
      expect(after.updatedAt).toEqual(ended.updatedAt);
      expect(await mine()).toHaveLength(2);
    });

    it('still refuses "Tạo bản ghi mới" when an ACTIVE entry of the decision appeared since the preview', async () => {
      await seedEntry('new-late-ended', {
        decisionNumber: decisionOf('new-late'),
        decisionDate: day('2026-03-03'),
        content: `${own} ended`,
        status: 'RESTORED',
        endedAt: NOW,
      });
      const shown = await preview('Vụ việc TĐC', [
        named({ decisionNumber: decisionOf('new-late') }),
      ]);
      await seedEntry('new-late-active', {
        decisionNumber: decisionOf('new-late'),
        decisionDate: day('2026-03-03'),
        content: `${own} active`,
      });

      const refused = await refusal(
        confirm(shown.previewId, [
          { rowNumber: FIRST_DATA_ROW, choice: STAY_IMPORT_CHOICE.CREATE },
        ]),
      );

      expect(refused.code).toBe(STAY_IMPORT_ERROR.ROW_REFUSED);
      expect(refused.details[0]).toMatchObject({
        code: STAY_ERROR.DUPLICATE_DECISION,
      });
      expect(await mine()).toHaveLength(2);
    });
  });

  describe('the accused of a case sheet (AC-61, AC-66)', () => {
    const caseOf = (name: string, over: Cells = {}) =>
      caseRow({
        content: `${own} ${name}`,
        decisionNumber: `${tag}-${name}/QĐ`,
        ...over,
      });

    it('writes the accused of each row of one record in the order of the file', async () => {
      const shown = await preview('Vụ án TĐC', [
        caseOf('multi'),
        caseOf('multi', {
          accusedName: `${tag} Trần Thị Mai`,
          accusedBirthYear: 1990,
        }),
      ]);
      expect(shown.rows[1].mergedInto).toBe(FIRST_DATA_ROW);

      const result = await confirm(shown.previewId);

      expect(result).toMatchObject({ added: 1, skipped: 0 });
      const [entry] = await mine();
      const accused = await scratch.db.stayEntryAccused.findMany({
        where: { entryId: entry.id },
        orderBy: { position: 'asc' },
      });
      expect(accused.map((a) => [a.fullName, a.birthYear, a.position])).toEqual(
        [
          [`${tag} Nguyễn Văn Bình`, 1980, 0],
          [`${tag} Trần Thị Mai`, 1990, 1],
        ],
      );
      expect(entry.prosecutionDecisionNumber).toBe('47');
      expect(entry.prosecutionDecisionDate).toEqual(day('2000-01-11'));
    });

    it('adds the accused an updated entry lacks, matched without accents, and removes nobody', async () => {
      const old = await seedEntry('acc-a', {
        recordKind: 'CASE',
        decisionNumber: `${tag}-acc-a/QĐ`,
        decisionDate: day('2026-05-05'),
        content: `${own} old`,
        prosecutionDecisionNumber: '47',
        prosecutionDecisionDate: day('2000-01-11'),
      });
      await scratch.db.stayEntryAccused.createMany({
        data: [
          {
            entryId: old.id,
            fullName: `${tag} Nguyen Van Binh`,
            birthYear: 1980,
            position: 0,
          },
          {
            entryId: old.id,
            fullName: `${tag} Người đã có`,
            birthYear: 1970,
            position: 4,
          },
        ],
      });
      const shown = await preview('Vụ án TĐC', [
        // Written with accents: the same person as the first one held.
        caseOf('acc-a', {
          accusedName: `${tag} Nguyễn Văn Bình`,
          accusedBirthYear: 1980,
        }),
        caseOf('acc-a', {
          accusedName: `${tag} Lê Văn Mới`,
          accusedBirthYear: 2001,
        }),
      ]);
      expect(shown.rows[0].duplicate?.kind).toBe('ACTIVE');

      const result = await confirm(shown.previewId, [
        { rowNumber: FIRST_DATA_ROW, choice: STAY_IMPORT_CHOICE.UPDATE },
      ]);

      expect(result).toMatchObject({ added: 0, updated: 1, skipped: 0 });
      const accused = await scratch.db.stayEntryAccused.findMany({
        where: { entryId: old.id },
        orderBy: { position: 'asc' },
      });
      expect(accused.map((a) => [a.fullName, a.position])).toEqual([
        [`${tag} Nguyen Van Binh`, 0],
        [`${tag} Người đã có`, 4],
        [`${tag} Lê Văn Mới`, 5],
      ]);
      const history = await scratch.db.stayEntryChange.findMany({
        where: {
          entryId: old.id,
          kind: STAY_CHANGE_KIND.ACCUSED_ADDED_BY_IMPORT,
        },
      });
      expect(history).toHaveLength(1);
      expect(history[0].newValue).toMatchObject({
        fullName: `${tag} Lê Văn Mới`,
        birthYear: 2001,
        importBatchId: result.batchId,
      });
    });
  });

  describe('the history of the imports (AC-65, AC-99)', () => {
    it('lists the imports with who, when, which file and the three numbers, newest first', async () => {
      const first = await confirm(
        (await preview('Vụ việc TĐC', [named()])).previewId,
      );
      const second = await confirm(
        (await preview('Vụ việc TĐC', [named(), named()])).previewId,
      );

      const items = await reports.history(id.importer, BOTH);

      const ours = items.filter((item) =>
        [first.batchId, second.batchId].includes(item.id),
      );
      expect(ours.map((item) => item.id)).toEqual([
        second.batchId,
        first.batchId,
      ]);
      expect(ours[0]).toMatchObject({
        kind: 'EXCEL',
        register: 'SUSPENSION',
        fileName: 'so-tam-dinh-chi.xlsx',
        sheetName: 'Vụ việc TĐC',
        added: 2,
        updated: 0,
        skipped: 0,
        undone: false,
        createdBy: { id: id.importer },
      });
    });

    it('lists only the imports in the scope of the viewer, and the old data with a kind of its own', async () => {
      const { db } = scratch;
      const inside = await seedEntry('hist-in', {
        decisionNumber: `${tag}-hist-in/QĐ`,
        decisionDate: day('2026-03-03'),
        content: `${own} inside`,
      });
      const outside = await seedEntry('hist-out', {
        decisionNumber: `${tag}-hist-out/QĐ`,
        decisionDate: day('2026-03-03'),
        content: `${own} outside`,
        assignedTeamId: id.T3,
      });
      const batchOf = (
        kind: 'EXCEL' | 'LEGACY',
        entryId: string,
        fileName: string | null,
      ) =>
        db.stayImportBatch.create({
          data: {
            kind,
            register: kind === 'LEGACY' ? null : 'SUSPENSION',
            fileName,
            createdById: id.other,
            rows: { create: { entryId, action: 'ADDED' } },
          },
        });
      const seen = await batchOf('EXCEL', inside.id, 'trong-pham-vi.xlsx');
      const hidden = await batchOf('EXCEL', outside.id, 'ngoai-pham-vi.xlsx');
      const legacy = await batchOf('LEGACY', inside.id, null);

      const items = await reports.history(id.importer, BOTH);

      const ids = items.map((item) => item.id);
      expect(ids).toContain(seen.id);
      expect(ids).toContain(legacy.id);
      expect(ids).not.toContain(hidden.id);
      expect(items.find((item) => item.id === legacy.id)).toMatchObject({
        kind: 'LEGACY',
        register: null,
      });
      // Nobody is shown the history without a register to import into.
      expect(await reports.history(id.importer, [])).toEqual([]);
    });
  });

  describe('the error file (AC-65)', () => {
    it('is the file sent with the column "Lỗi" on the row of each finding', async () => {
      const buffer = await fileWith('Vụ việc TĐC', [
        named(),
        named({ content: null as never }),
      ]);
      const shown = await previews.preview(
        { buffer, fileName: 'tep-loi.xlsx', sheet: 'Vụ việc TĐC' },
        { actorId: id.importer, scope: scope(), importable: BOTH, now: NOW },
      );
      expect(shown.canConfirm).toBe(false);

      const built = await reports.errorFile(shown.previewId, id.importer, {
        buffer,
        fileName: 'tep-loi.xlsx',
      });

      expect(built.fileName).toBe('loi-tep-loi.xlsx');
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(built.buffer as never);
      const sheet = workbook.getWorksheet('Vụ việc TĐC')!;
      const column =
        Math.max(
          ...columnsOf(sheetLayoutNamed('Vụ việc TĐC')!).map((c) => c.index),
        ) + 1;
      expect(sheet.getCell(FIRST_DATA_ROW, column).value).toBeNull();
      expect(sheet.getCell(FIRST_DATA_ROW + 1, column).value as string).toMatch(
        /^Lỗi: Ô bắt buộc đang trống/,
      );
    });

    it('is refused for another person, for another file, and for a preview that is not there', async () => {
      const buffer = await fileWith('Vụ việc TĐC', [named()]);
      const shown = await previews.preview(
        { buffer, fileName: 'tep.xlsx', sheet: 'Vụ việc TĐC' },
        { actorId: id.importer, scope: scope(), importable: BOTH, now: NOW },
      );
      const file = { buffer, fileName: 'tep.xlsx' };

      expect(
        await refusal(reports.errorFile(shown.previewId, id.other, file)),
      ).toMatchObject({
        status: 403,
        code: STAY_IMPORT_ERROR.PREVIEW_OTHER_USER,
      });
      expect(
        await refusal(
          reports.errorFile(shown.previewId, id.importer, {
            buffer: await fileWith('Vụ việc TĐC', [named(), named()]),
            fileName: 'tep.xlsx',
          }),
        ),
      ).toMatchObject({
        status: 400,
        code: STAY_IMPORT_ERROR.PREVIEW_FILE_DIFFERS,
      });
      expect(
        await refusal(reports.errorFile(`${tag}-none`, id.importer, file)),
      ).toMatchObject({
        status: 404,
        code: STAY_IMPORT_ERROR.PREVIEW_NOT_FOUND,
      });
    });
  });
});
