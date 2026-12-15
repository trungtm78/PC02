import { randomUUID } from 'node:crypto';
import * as ExcelJS from 'exceljs';
import type { StayRegisterKind } from '@prisma/client';
import { AuditService } from '../../audit/audit.service';
import type { DataScope } from '../../auth/services/unit-scope.service';
import { takeTurnOnSharedRow } from '../../common/testing/shared-row-turn';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import { StayEntryCommandService } from '../stay-entry-command.service';
import { STAY_DIRECTORY_TYPE } from '../stay-directory-types';
import {
  buildRegisterLayoutFile,
  LAYOUT_ENTRY_SELECT,
  layoutRowCount,
} from './register-layout-export';
import {
  FIRST_DATA_ROW,
  columnsOf,
  sheetLayoutNamed,
  type ColumnKey,
  type FieldRef,
  type SheetLayout,
} from './sheet-layout';
import { STAY_IMPORT_DUPLICATE } from './stay-import.codes';
import { StayImportConfirmService } from './stay-import.confirm';
import {
  StayImportPreviewService,
  type StayImportPreviewResult,
} from './stay-import.preview';
import { buildImportTemplate } from './template';

/**
 * The export "Theo mẫu sổ" and the import read one layout (SPEC AC-08): a file the register writes can be imported
 * again, ON REAL POSTGRESQL. Expected values come from the SPEC and the layout, not from running the exporter:
 *   the entries a file is written from are, in the preview of the file just exported, each a duplicate of itself and
 *   nothing is blocked; imported into an emptied register the file gives records equal to the originals in every field
 *   the layout names (entry and accused); a case with three accused is three rows that join again; the cells have the
 *   shape the readers want (text dates, "number ↵ date", the abbreviation of the severity, names for lookups).
 * The proof the round trip can fail: an exporter that writes one column from the wrong field is caught by the same
 * comparison.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const NOW = new Date('2026-12-13T03:00:00.000Z');
const INCIDENT_SHEET = 'Vụ việc TĐC';
const CASE_SHEET = 'Vụ án TĐC';
const DISCONTINUATION_SHEET = 'Vụ án ĐC';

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

/** Every field a column of the sheet fills, by where it is. */
function targetsOf(sheet: SheetLayout, on: FieldRef['on']): string[] {
  const refs = columnsOf(sheet).flatMap((column): FieldRef[] => {
    const { value } = column;
    if (value.kind === 'ROW_NUMBER') return [];
    if (value.kind === 'RECEIVED_AND_OCCURRED')
      return [value.received, value.occurred];
    return value.kind === 'NUMBER_AND_DATE'
      ? [value.number, value.date]
      : [value.target];
  });
  return [...new Set(refs.filter((ref) => ref.on === on).map((r) => r.field))];
}

const plain = (value: unknown): unknown =>
  value instanceof Date ? value.toISOString().slice(0, 10) : (value ?? null);

run('the export "Theo mẫu sổ" read back by the import on PostgreSQL', () => {
  jest.setTimeout(300_000);
  let scratch: ScratchDatabase;
  let previews: StayImportPreviewService;
  let confirmation: StayImportConfirmService;
  const tag = `rrt-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const createdCrimes: string[] = [];
  const BOTH: StayRegisterKind[] = ['SUSPENSION', 'DISCONTINUATION'];
  const teamName = `${tag} Tổ công tác Số 1`;
  const fileStatusName = `${tag} Đã chuyển kho`;
  const resultName = `${tag} Đã xử lý`;
  const officerName = `Đỗ Quân${tag.replace(/[^a-z0-9]/gi, '')}`;
  let own = '';
  let decisions = 0;

  const scope = (): DataScope => ({
    teamIds: [id.T1],
    userIds: [],
    writableTeamIds: [id.T1],
    writableUserIds: [],
  });

  const base = (over: Cells = {}): Cells => ({
    crimeArticle: 173,
    content: `${own} nội dung`,
    severity: 'NT',
    decisionNumber: `${tag}-${(decisions += 1)}/QĐ`,
    decisionDate: '03/03/2026',
    custodyTeam: teamName,
    ...over,
  });
  /** An incident with every cell the sheet has. */
  const fullIncident = (): Cells =>
    base({
      crimeAbbreviation: 'Lừa đảo',
      content: `${own} dòng một\ndòng hai`,
      occurredOn: '02/02/2026',
      severity: 'RNT',
      assignmentDecisionNumber: '15/PC-Đ2',
      assignmentDecisionDate: '10/02/2026',
      legalBasisClause: 'điểm a khoản 1 Điều 229',
      legalBasisContent: 'chờ giám định tài sản',
      fileStatus: fileStatusName,
      resolutionResult: resultName,
      custodyOfficer: officerName,
      note: 'ghi chú của cán bộ',
    });
  /** One row per accused of a case, the cells of the entry repeated as the importer wants. */
  const caseRows = (
    entry: Cells,
    people: { name: string; year?: number; open?: string; stay?: string }[],
  ): Cells[] =>
    people.map((person) => ({
      ...entry,
      accusedName: person.name,
      accusedBirthYear: person.year,
      accusedProsecutionDecision: person.open,
      accusedStayDecision: person.stay,
    }));
  const caseEntry = (over: Cells = {}): Cells =>
    base({
      content: `${own} nội dung vụ án`,
      severity: 'ĐBNT',
      prosecutionDecisionNumber: '47',
      prosecutionDecisionDate: '11/01/2000',
      decisionDate: '05/05/2026',
      legalBasisClause: 'khoản 1 Điều 229',
      note: 'ghi chú vụ án',
      ...over,
    });

  const preview = async (
    sheet: string,
    buffer: Buffer,
  ): Promise<StayImportPreviewResult> =>
    previews.preview(
      { buffer, fileName: 'so.xlsx', sheet },
      { actorId: id.importer, scope: scope(), importable: BOTH, now: NOW },
    );
  const importFile = async (sheet: string, buffer: Buffer) => {
    const shown = await preview(sheet, buffer);
    expect(shown.totals.errors).toBe(0);
    return confirmation.confirm(
      { previewId: shown.previewId, choices: [] },
      { actor: { id: id.importer }, scope: scope(), now: NOW },
    );
  };

  const entriesOf = () =>
    scratch.db.stayEntry.findMany({
      where: { content: { contains: own } },
      select: { ...LAYOUT_ENTRY_SELECT, code: true },
      orderBy: { content: 'asc' },
    });

  /** The records as the layout names their fields, read from the database (the entry's own columns, not the file). */
  const snapshotOf = async (sheet: SheetLayout) => {
    const entryFields = [
      ...targetsOf(sheet, 'ENTRY'),
      'custodyOfficerName',
      'register',
      'recordKind',
    ];
    const accusedFields = targetsOf(sheet, 'ACCUSED');
    const found = await scratch.db.stayEntry.findMany({
      where: { content: { contains: own } },
      include: { accused: { orderBy: { position: 'asc' } } },
      orderBy: { content: 'asc' },
    });
    return found.map((entry) => ({
      entry: Object.fromEntries(
        entryFields.map((f) => [
          f,
          plain((entry as Record<string, unknown>)[f]),
        ]),
      ),
      accused: entry.accused.map((person) =>
        Object.fromEntries(
          accusedFields.map((f) => [
            f,
            plain((person as Record<string, unknown>)[f]),
          ]),
        ),
      ),
    }));
  };

  const emptyTheRegister = async () => {
    const ids = (
      await scratch.db.stayEntry.findMany({
        where: { content: { contains: own } },
        select: { id: true },
      })
    ).map((e) => e.id);
    await scratch.db.stayImportBatchRow.deleteMany({
      where: { entryId: { in: ids } },
    });
    await scratch.db.stayEntry.deleteMany({ where: { id: { in: ids } } });
  };

  /**
   * The whole round trip of one sheet: import `rows`, write the entries to a file with `writerSheet`, preview that
   * file (each entry is a duplicate of itself), empty the register, import the file, and say where the records of
   * the second import differ from the first.
   */
  const roundTrip = async (
    sheetName: string,
    rows: Cells[],
    writerSheet: SheetLayout = sheetLayoutNamed(sheetName)!,
  ) => {
    const sheet = sheetLayoutNamed(sheetName)!;
    await importFile(sheetName, await fileWith(sheetName, rows));
    const before = await snapshotOf(sheet);
    const written = await entriesOf();
    const file = await buildRegisterLayoutFile(writerSheet, written);
    const against = await preview(sheetName, file);
    await emptyTheRegister();
    await importFile(sheetName, file);
    const after = await snapshotOf(sheet);
    const differences = before.flatMap((record, i) => {
      const other = after[i];
      return JSON.stringify(record) === JSON.stringify(other)
        ? []
        : [
            `record ${i}: ${JSON.stringify(record)} <> ${JSON.stringify(other)}`,
          ];
    });
    if (before.length !== after.length)
      differences.push(
        `${before.length} records before, ${after.length} after`,
      );
    return { before, after, differences, against, written, file };
  };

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
    const role = await db.role.create({ data: { name: `${tag}-importer` } });
    const held: [string, string][] = [
      ...['SuspensionEntry', 'DiscontinuationEntry'].flatMap((subject) =>
        ['read', 'write', 'edit', 'import', 'delete'].map(
          (action) => [action, subject] as [string, string],
        ),
      ),
      ['read', 'Case'],
      ['read', 'Incident'],
    ];
    for (const [action, subject] of held)
      await db.rolePermission.create({
        data: {
          roleId: role.id,
          permissionId: await permission(action, subject),
        },
      });
    id.importer = (
      await db.user.create({
        data: {
          username: `${tag}-importer`,
          passwordHash: 'x',
          roleId: role.id,
        },
      })
    ).id;
    id.T1 = (
      await db.team.create({ data: { code: `${tag}-T1`, name: teamName } })
    ).id;
    await db.userTeam.create({
      data: { userId: id.importer, teamId: id.T1 },
    });
    // The officer the custody column names: matched by "last name first name", an account that is active.
    id.officer = (
      await db.user.create({
        data: {
          username: `${tag}-officer`,
          passwordHash: 'x',
          roleId: role.id,
          lastName: 'Đỗ',
          firstName: officerName.slice('Đỗ '.length),
        },
      })
    ).id;
    for (const [key, type, name] of [
      ['fileStatus', STAY_DIRECTORY_TYPE.FILE_STATUS, fileStatusName],
      ['result', STAY_DIRECTORY_TYPE.RESOLUTION_RESULT, resultName],
    ] as const)
      id[key] = (
        await db.directory.create({
          data: { type, code: `${tag}-${key}`, name },
        })
      ).id;
    const code = 'D173';
    const found = await db.crime.findUnique({ where: { code } });
    if (!found)
      createdCrimes.push(
        (
          await db.crime.create({
            data: {
              code,
              name: `${tag} Điều 173`,
              articleNo: 173,
              chapter: 'XVI',
            },
          })
        ).id,
      );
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
          where: { content: { contains: tag } },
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
      await db.directory.deleteMany({ where: { code: { startsWith: tag } } });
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

  describe('the sheet of the incidents', () => {
    it('writes the cells the way the readers read them', async () => {
      await importFile(
        INCIDENT_SHEET,
        await fileWith(INCIDENT_SHEET, [fullIncident()]),
      );
      const sheet = sheetLayoutNamed(INCIDENT_SHEET)!;

      const file = await buildRegisterLayoutFile(sheet, await entriesOf());

      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(file as never);
      expect(workbook.worksheets.map((w) => w.name)).toEqual([INCIDENT_SHEET]);
      const row = workbook.getWorksheet(INCIDENT_SHEET)!.getRow(FIRST_DATA_ROW);
      const at = (key: ColumnKey) =>
        row.getCell(columnsOf(sheet).find((c) => c.key === key)!.index).value;
      expect(at('rowNumber')).toBe(1);
      expect(at('crimeArticle')).toBe('173');
      expect(at('crimeAbbreviation')).toBe('Lừa đảo');
      expect(at('content')).toBe(`${own} dòng một\ndòng hai`);
      expect(at('occurredOn')).toBe('02/02/2026');
      expect(at('severity')).toBe('RNT');
      expect(at('assignmentDecisionNumber')).toBe('15/PC-Đ2');
      expect(at('assignmentDecisionDate')).toBe('10/02/2026');
      expect(at('decisionDate')).toBe('03/03/2026');
      expect(at('legalBasisClause')).toBe('điểm a khoản 1 Điều 229');
      expect(at('fileStatus')).toBe(fileStatusName);
      expect(at('resolutionResult')).toBe(resultName);
      expect(at('custodyTeam')).toBe(teamName);
      expect(at('custodyOfficer')).toBe(officerName);
      expect(at('note')).toBe('ghi chú của cán bộ');
      // The register computed the limitation (BR-08); the file shows it, as a date the reader ignores.
      expect(at('limitationEndsOn')).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    });

    it('is, in the preview, every entry a duplicate of itself with nothing blocked, and imports back equal', async () => {
      const result = await roundTrip(INCIDENT_SHEET, [
        fullIncident(),
        base({
          content: `${own} cán bộ ngoài hệ thống`,
          custodyOfficer: 'Cán bộ không có tài khoản',
          severity: 'ĐBNT',
        }),
        base({ content: `${own} chỉ các ô bắt buộc`, severity: undefined }),
      ]);

      expect(result.against.totals).toMatchObject({
        rows: 3,
        errors: 0,
        blockedRows: 0,
        duplicates: 3,
      });
      expect(
        result.against.rows.every(
          (row) => row.duplicate?.kind === STAY_IMPORT_DUPLICATE.ACTIVE,
        ),
      ).toBe(true);
      expect(
        result.against.rows
          .map((r) =>
            r.duplicate && 'entry' in r.duplicate
              ? r.duplicate.entry.code
              : null,
          )
          .sort(),
      ).toEqual(result.written.map((e) => e.code).sort());
      expect(result.before).toHaveLength(3);
      expect(result.differences).toEqual([]);
    });

    it('keeps the name of an officer who has no account', async () => {
      const result = await roundTrip(INCIDENT_SHEET, [
        base({
          content: `${own} a`,
          custodyOfficer: 'Cán bộ không có tài khoản',
        }),
        base({ content: `${own} b` }),
      ]);

      expect(result.differences).toEqual([]);
      expect(result.after[0].entry).toMatchObject({
        custodyOfficerName: 'Cán bộ không có tài khoản',
        custodyOfficerId: null,
      });
      expect(result.after[1].entry).toMatchObject({ severity: 'NGHIEM_TRONG' });
    });
  });

  describe('the sheets of the cases', () => {
    it('writes one row per accused with the cells of the entry repeated, and joins them back', async () => {
      const first = caseEntry({ content: `${own} a` });
      const result = await roundTrip(CASE_SHEET, [
        ...caseRows(first, [
          {
            name: `${tag} Nguyễn Văn Bình`,
            year: 1980,
            open: '48\n12/01/2000',
            stay: '50\n02/02/2026',
          },
          {
            name: `${tag} Trần Thị Cúc`,
            year: 1985,
            open: '49\n12/01/2000',
            stay: '51',
          },
          {
            name: `${tag} Lê Văn Dũng`,
            open: '12/01/2000',
            stay: '04/04/2026',
          },
        ]),
        ...caseRows(caseEntry({ content: `${own} b` }), [
          { name: `${tag} Phạm Văn Em`, year: 1990 },
        ]),
        // A case with no accused named: one row, the accused cells blank.
        caseEntry({ content: `${own} c` }),
      ]);

      expect(result.before.map((r) => r.accused.length)).toEqual([3, 1, 0]);
      expect(result.differences).toEqual([]);
      // Three entries, five rows in the file: the number of the entry is on every one of its rows.
      expect(
        layoutRowCount(sheetLayoutNamed(CASE_SHEET)!, result.written),
      ).toBe(5);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(result.file as never);
      const worksheet = workbook.getWorksheet(CASE_SHEET)!;
      const stt = columnsOf(sheetLayoutNamed(CASE_SHEET)!).find(
        (c) => c.key === 'rowNumber',
      )!.index;
      expect(
        [0, 1, 2, 3, 4].map(
          (i) => worksheet.getRow(FIRST_DATA_ROW + i).getCell(stt).value,
        ),
      ).toEqual([1, 1, 1, 2, 3]);
      expect(
        worksheet.getRow(FIRST_DATA_ROW + 5).getCell(stt).value,
      ).toBeNull();
      expect(result.against.totals).toMatchObject({
        errors: 0,
        blockedRows: 0,
      });
      expect(
        result.against.rows.filter((r) => r.mergedInto !== null),
      ).toHaveLength(2);
      expect(
        result.against.rows
          .filter((r) => r.mergedInto === null)
          .every((r) => r.duplicate?.kind === STAY_IMPORT_DUPLICATE.ACTIVE),
      ).toBe(true);
    });

    it('writes the number and the date of an accused decision in one cell, in the order of the accused', async () => {
      await importFile(
        CASE_SHEET,
        await fileWith(
          CASE_SHEET,
          caseRows(caseEntry({ content: `${own} a` }), [
            {
              name: `${tag} B`,
              open: '48\n12/01/2000',
              stay: '50\n02/02/2026',
            },
            { name: `${tag} C`, stay: '51' },
          ]),
        ),
      );
      const sheet = sheetLayoutNamed(CASE_SHEET)!;

      const file = await buildRegisterLayoutFile(sheet, await entriesOf());

      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(file as never);
      const worksheet = workbook.getWorksheet(CASE_SHEET)!;
      const col = (key: ColumnKey) =>
        columnsOf(sheet).find((c) => c.key === key)!.index;
      const cell = (i: number, key: ColumnKey) =>
        worksheet.getRow(FIRST_DATA_ROW + i).getCell(col(key)).value;
      expect(cell(0, 'accusedProsecutionDecision')).toBe('48\n12/01/2000');
      expect(cell(0, 'accusedStayDecision')).toBe('50\n02/02/2026');
      expect(cell(1, 'accusedProsecutionDecision')).toBeNull();
      expect(cell(1, 'accusedStayDecision')).toBe('51');
      expect(cell(0, 'prosecutionDecisionNumber')).toBe('47');
      expect(cell(1, 'prosecutionDecisionNumber')).toBe('47');
      expect(cell(0, 'accusedName')).toBe(`${tag} B`);
      expect(cell(1, 'accusedName')).toBe(`${tag} C`);
    });

    it('is the same on the sheet of the discontinuations, which has no column of the accused suspension decision', async () => {
      const sheet = sheetLayoutNamed(DISCONTINUATION_SHEET)!;
      expect(
        columnsOf(sheet).some((c) => c.key === 'accusedStayDecision'),
      ).toBe(false);

      const result = await roundTrip(DISCONTINUATION_SHEET, [
        ...caseRows(caseEntry({ content: `${own} a` }), [
          {
            name: `${tag} Nguyễn Văn Bình`,
            year: 1980,
            open: '48\n12/01/2000',
          },
          { name: `${tag} Trần Thị Cúc`, year: 1985 },
        ]),
      ]);

      expect(result.before[0].entry).toMatchObject({
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
      });
      expect(result.before[0].accused).toHaveLength(2);
      expect(result.differences).toEqual([]);
      expect(result.against.totals).toMatchObject({
        errors: 0,
        blockedRows: 0,
      });
    });
  });

  describe('the cell "Ngày tiếp nhận nguồn tin/ Ngày xảy ra"', () => {
    const datesOf = async () =>
      (
        await scratch.db.stayEntry.findMany({
          where: { content: { contains: own } },
          select: { receivedOn: true, occurredOn: true },
          orderBy: { content: 'asc' },
        })
      ).map((e) => [plain(e.receivedOn), plain(e.occurredOn)]);
    const incident = (name: string, dates: string) =>
      base({ content: `${own} ${name}`, occurredOn: dates });

    it('stores the date of receipt and the day of the offence, however the two are separated', async () => {
      await importFile(
        INCIDENT_SHEET,
        await fileWith(
          INCIDENT_SHEET,
          ['\n', ' - ', '/ ', '; ', ', '].map((separator, i) =>
            incident(`row ${i}`, `01/03/2026${separator}15/02/2026`),
          ),
        ),
      );

      expect(await datesOf()).toEqual(
        Array(5).fill(['2026-03-01', '2026-02-15']),
      );
    });

    it('is written back by the export so that the file imports equal: both, receipt only, occurrence only', async () => {
      const result = await roundTrip(INCIDENT_SHEET, [
        incident('a both', '01/03/2026\n15/02/2026'),
        incident('b received', '01/03/2026\n-'),
        incident('c occurred', '15/02/2026'),
      ]);

      expect(result.against.totals).toMatchObject({
        errors: 0,
        blockedRows: 0,
      });
      expect(result.differences).toEqual([]);
      expect(await datesOf()).toEqual([
        ['2026-03-01', '2026-02-15'],
        ['2026-03-01', null],
        [null, '2026-02-15'],
      ]);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(result.file as never);
      const worksheet = workbook.getWorksheet(INCIDENT_SHEET)!;
      const column = columnsOf(sheetLayoutNamed(INCIDENT_SHEET)!).find(
        (c) => c.key === 'occurredOn',
      )!.index;
      expect(
        [0, 1, 2]
          .map(
            (i) =>
              worksheet.getRow(FIRST_DATA_ROW + i).getCell(column)
                .value as string,
          )
          .sort(),
      ).toEqual(['01/03/2026\n-', '01/03/2026\n15/02/2026', '15/02/2026']);
    });

    it('holds the two dates to the order of the register, on the cell (BR-27)', async () => {
      const shown = await preview(
        INCIDENT_SHEET,
        await fileWith(INCIDENT_SHEET, [
          // Written the other way round: the offence would be after its receipt.
          incident('reversed', '15/02/2026\n01/03/2026'),
          // Received after the day of the decision (03/03/2026).
          incident('late', '04/03/2026\n15/02/2026'),
        ]),
      );

      expect(shown.rows.map((row) => row.errors.map((e) => e.code))).toEqual([
        ['STAY_OCCURRED_AFTER_RECEIPT'],
        ['STAY_DECISION_DATE_BEFORE_RECEIPT'],
      ]);
    });
  });

  describe('the proof that the round trip can fail', () => {
    it('catches an exporter that writes a column from the wrong field', async () => {
      const real = sheetLayoutNamed(INCIDENT_SHEET)!;
      // Seeded fault: the "Ghi chú" column is written from the legal basis content, not from the note.
      const faulty: SheetLayout = {
        ...real,
        blocks: real.blocks.map((block) =>
          block.kind === 'SINGLE' && block.column.key === 'note'
            ? {
                ...block,
                column: {
                  ...block.column,
                  value: {
                    kind: 'TEXT',
                    target: { on: 'ENTRY', field: 'legalBasisContent' },
                  },
                },
              }
            : block,
        ),
      };

      const result = await roundTrip(INCIDENT_SHEET, [fullIncident()], faulty);

      expect(result.differences).toHaveLength(1);
      expect(result.differences[0]).toContain('"note":"chờ giám định tài sản"');
    });

    it('refuses a layout that names a field the export does not read, instead of writing it blank', async () => {
      const real = sheetLayoutNamed(INCIDENT_SHEET)!;
      const unread: SheetLayout = {
        ...real,
        blocks: real.blocks.map((block) =>
          block.kind === 'SINGLE' && block.column.key === 'note'
            ? {
                ...block,
                column: {
                  ...block.column,
                  value: {
                    kind: 'TEXT',
                    target: { on: 'ENTRY', field: 'restoreBasis' },
                  },
                },
              }
            : block,
        ),
      };
      await importFile(
        INCIDENT_SHEET,
        await fileWith(INCIDENT_SHEET, [base()]),
      );

      await expect(
        buildRegisterLayoutFile(unread, await entriesOf()),
      ).rejects.toThrow(/restoreBasis/);
    });
  });
});
