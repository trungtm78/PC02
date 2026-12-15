import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import * as ExcelJS from 'exceljs';
import JSZip from 'jszip';
import type { Prisma, StayRegisterKind } from '@prisma/client';
import type { DataScope } from '../../auth/services/unit-scope.service';
import { takeTurnOnSharedRow } from '../../common/testing/shared-row-turn';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import { STAY_DIRECTORY_TYPE } from '../stay-directory-types';
import { STAY_ERROR } from '../stay-register.codes';
import { CELL_PARSE_ERROR } from './cell-parsers';
import {
  FIRST_DATA_ROW,
  columnsOf,
  sheetLayoutNamed,
  type ColumnKey,
} from './sheet-layout';
import {
  STAY_IMPORT_CHOICE,
  STAY_IMPORT_DUPLICATE,
  STAY_IMPORT_ERROR,
  STAY_IMPORT_ISSUE,
  STAY_IMPORT_MAX_BYTES,
  STAY_IMPORT_MAX_PREVIEW_CHARACTERS,
  STAY_IMPORT_MAX_ROWS,
} from './stay-import.codes';
import {
  STAY_ACCUSED_TEXT_MAX,
  STAY_ENTRY_TEXT_MAX,
} from '../stay-entry.limits';
import {
  StayImportPreviewService,
  type PreviewRow,
  type StayImportPreviewResult,
  type StoredImportPreview,
  zipMemberNames,
} from './stay-import.preview';
import { buildImportTemplate } from './template';

/**
 * The preview of an Excel import (SPEC L4 steps 1–2; AC-57, AC-58, AC-59, AC-64; BR-14, BR-27, BR-37; F14), ON REAL
 * POSTGRESQL. Expected values come from the SPEC and the locked UAT SDC-06-02 to SDC-06-06 and SDC-06-15, and from the
 * owner's workbook as it is, not from running the code:
 *   the owner's two rows per sheet are understood cell by cell ("47 ↵ 11/01/2000" is number 47 and 11/01/2000, a cell
 *   with only "↵ 26/7/1999" is a date, a date cell and a dd/mm/yyyy text both read as their day);
 *   the limitation date of the file is not trusted: the register computes it (BR-08) and says both values when they
 *   differ; a formula Excel could not compute (#REF!) is no value;
 *   blocking: a required cell empty (all but the decision number and the officer), a date that cannot be read, an
 *   unknown severity, an article not in the catalogue, a unit that is no team or outside the importer's reach of
 *   writing, an officer name of several accounts (both named);
 *   warnings: no decision number ("Thiếu QĐ"), an officer of no account (name kept, "Chưa gán cán bộ"), a two-digit
 *   year;
 *   refused files: not .xlsx, over 5 MB, over 5,000 data rows, a sheet or header that is not the template's, macros,
 *   external links; a refused file leaves no preview behind;
 *   the preview is a row of `StayImportPreview` (creator, expiry 30 minutes, not used), its id is the token, and it is
 *   there for another server process.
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
const THIRTY_MINUTES = 30 * 60 * 1000;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** The owner's workbook (git-ignored: the folder holds account data). Only the local cross-check reads it. */
const OWNER_WORKBOOK = path.resolve(
  __dirname,
  '../../../../docs/Requirements/Mẫu Module quản lý Tạm đình chỉ.xlsx',
);

/** The articles of the owner's rows, as the crime catalogue codes them. */
const OWNER_ARTICLES = [142, 173, 174, 175];

interface Refusal {
  status: number;
  code: string;
  details: Record<string, unknown>[];
}

async function refusal(promise: Promise<unknown>): Promise<Refusal> {
  const error = await promise.then(
    () => {
      throw new Error('expected the file to be refused');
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

const load = async (buffer: Buffer): Promise<ExcelJS.Workbook> => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as never);
  return workbook;
};
const save = async (workbook: ExcelJS.Workbook): Promise<Buffer> =>
  Buffer.from(await workbook.xlsx.writeBuffer());

/** The template with `rows` written into `sheet` from row 5, each cell under the column of its key. */
async function fileWith(
  sheet: string,
  rows: Partial<Record<ColumnKey, ExcelJS.CellValue>>[],
  edit?: (workbook: ExcelJS.Workbook) => void,
): Promise<Buffer> {
  const workbook = await load(await buildImportTemplate());
  const worksheet = workbook.getWorksheet(sheet)!;
  const columns = columnsOf(sheetLayoutNamed(sheet)!);
  rows.forEach((row, i) => {
    for (const column of columns) {
      const value = row[column.key];
      if (value !== undefined)
        worksheet.getCell(FIRST_DATA_ROW + i, column.index).value = value;
    }
  });
  edit?.(workbook);
  return save(workbook);
}

/** A zip with one more member: a workbook carrying a part the import refuses. */
async function withMember(buffer: Buffer, member: string): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);
  zip.file(member, '<x/>');
  return zip.generateAsync({ type: 'nodebuffer' });
}

run('the preview of an Excel import on PostgreSQL', () => {
  jest.setTimeout(180_000);
  let scratch: ScratchDatabase;
  let service: StayImportPreviewService;
  const tag = `sip-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const crimeOf: Record<number, string> = {};
  const createdCrimes: string[] = [];
  const teamName = (t: string) => `${tag} Tổ công tác Số ${t}`;
  const officerFirst = (who: string) => `${tag} ${who}`;

  /** The importer reads T1 and T2 and writes T1 only. */
  const scope = (): DataScope => ({
    teamIds: [id.T1, id.T2],
    userIds: [],
    writableTeamIds: [id.T1],
    writableUserIds: [],
  });
  const BOTH: StayRegisterKind[] = ['SUSPENSION', 'DISCONTINUATION'];

  const preview = (
    buffer: Buffer,
    options: {
      fileName?: string;
      sheet?: string | null;
      importable?: StayRegisterKind[];
      actorId?: string;
    } = {},
  ) =>
    service.preview(
      {
        buffer,
        fileName: options.fileName ?? 'so-tam-dinh-chi.xlsx',
        sheet: options.sheet ?? null,
      },
      {
        actorId: options.actorId ?? id.importer,
        scope: scope(),
        importable: options.importable ?? BOTH,
        now: NOW,
      },
    );

  const previewsOfImporter = () =>
    scratch.db.stayImportPreview.count({ where: { createdById: id.importer } });

  /**
   * A row of "Vụ việc TĐC" with every required cell filled, in team T1. Each is a decision of its own unless a test
   * says otherwise: two rows of one decision block each other.
   */
  let decisions = 0;
  const incident = (
    over: Partial<Record<ColumnKey, ExcelJS.CellValue>> = {},
  ): Partial<Record<ColumnKey, ExcelJS.CellValue>> => ({
    crimeArticle: 173,
    content: `${tag} nội dung`,
    severity: 'NT',
    decisionNumber: `${(decisions += 1)}/QĐ-NK`,
    decisionDate: '03/03/2026',
    custodyTeam: teamName('1'),
    ...over,
  });

  const issueCodes = (row: PreviewRow, kind: 'errors' | 'warnings') =>
    row[kind].map((issue) => issue.code);

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    // The years of the limitation are one set of rows for the whole database: read them while nobody changes them.
    await takeTurnOnSharedRow(scratch.pg, 'stay-settings');
    const role = await db.role.create({ data: { name: `${tag}-role` } });
    const user = async (
      key: string,
      names: { firstName?: string; lastName?: string } = {},
      over: { isActive?: boolean } = {},
    ) => {
      id[key] = (
        await db.user.create({
          data: {
            username: `${tag}-${key}`,
            passwordHash: 'x',
            roleId: role.id,
            ...names,
            ...over,
          },
        })
      ).id;
    };
    await user('importer');
    // Two accounts of one name (E-03), one of a name of its own, a locked one of a third name.
    await user('anOne', {
      lastName: 'Nguyễn Văn',
      firstName: officerFirst('An'),
    });
    await user('anTwo', {
      lastName: 'Nguyễn Văn',
      firstName: officerFirst('An'),
    });
    await user('binh', {
      lastName: 'Trần Thị',
      firstName: officerFirst('Bình'),
    });
    await user(
      'locked',
      { lastName: 'Lê Văn', firstName: officerFirst('Khoá') },
      { isActive: false },
    );
    for (const t of ['1', '2']) {
      id[`T${t}`] = (
        await db.team.create({
          data: { code: `${tag}-T${t}`, name: teamName(t) },
        })
      ).id;
    }
    id.stopped = (
      await db.team.create({
        data: {
          code: `${tag}-T3`,
          name: teamName('3'),
          status: 'INACTIVE',
        },
      })
    ).id;
    // The owner's articles, as the catalogue codes them; created only when the database has none (and then removed).
    for (const article of OWNER_ARTICLES) {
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
    const item = async (
      key: string,
      type: string,
      name: string,
      metadata?: object,
    ) => {
      id[key] = (
        await db.directory.create({
          data: { type, code: `${tag}-${key}`, name, metadata },
        })
      ).id;
    };
    await item('lost', STAY_DIRECTORY_TYPE.FILE_STATUS, `${tag} Mất hồ sơ`);
    await item(
      'verifying',
      STAY_DIRECTORY_TYPE.RESOLUTION_RESULT,
      `${tag} Đang xác minh`,
      { recordKinds: ['INCIDENT', 'CASE'] },
    );
    await item(
      'concluded',
      STAY_DIRECTORY_TYPE.RESOLUTION_RESULT,
      `${tag} Kết luận điều tra`,
      { recordKinds: ['CASE'] },
    );
    service = new StayImportPreviewService(db as never);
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
      await db.stayImportPreview.deleteMany({
        where: { createdById: { in: userIds } },
      });
      await db.directory.deleteMany({ where: { code: { startsWith: tag } } });
      await db.crime.deleteMany({ where: { id: { in: createdCrimes } } });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    } finally {
      await scratch.close();
    }
  });

  // ── AC-57, SDC-06-02: the owner's workbook ───────────────────────────────────────────────────────────────────────

  /**
   * The owner's two rows per sheet, cell by cell as Excel holds them (numbers, date cells, texts with their line breaks,
   * the limitation formula with its result or, on "Vụ án TĐC", its #REF! without one). The names of people and the
   * texts of the cases are replaced by neutral ones (the repository is public), and the teams by the suite's T1, as
   * SDC-06-02 allows; the local cross-check below compares this transcript with the file itself.
   */
  const OWNER_INCIDENT_CELLS: Record<string, ExcelJS.CellValue> = {
    A5: 1,
    B5: 173,
    C5: 'TCTS',
    D5: 'Nội dung vụ việc thứ nhất',
    F5: 'NT',
    G5: 149,
    H5: day('2018-03-08'),
    I5: 22,
    J5: day('2018-07-08'),
    L5: 'Căn cứ thứ nhất',
    M5: {
      formula:
        'DATE(YEAR(H5)+IF(F5="INT",5,IF(F5="NT",10,IF(F5="RNT",15,IF(F5="ĐBNT",20,0)))),MONTH(H5),DAY(H5))',
      result: day('2028-03-08'),
    },
    N5: 'Kiểm diện/chưa kiểm diện/mất',
    O5: 'Khởi tố vụ án/Không khởi tố/Đang xác minh/Chuyển nội bộ PC02/Chuyển ngoài PC02',
    A6: 2,
    B6: 174,
    C6: 'Lừa đảo CĐTS',
    D6: 'Nội dung vụ việc thứ hai',
    F6: 'NT',
    G6: 21,
    H6: day('2018-11-16'),
    I6: 27,
    J6: day('2019-03-08'),
    L6: 'Căn cứ thứ hai',
    M6: {
      formula:
        'DATE(YEAR(H6)+IF(F6="INT",5,IF(F6="NT",10,IF(F6="RNT",15,IF(F6="ĐBNT",20,0)))),MONTH(H6),DAY(H6))',
      result: day('2028-11-16'),
    },
  };
  const OWNER_CASE_CELLS: Record<string, ExcelJS.CellValue> = {
    A6: 1,
    B6: 142,
    C6: 'Nội dung vụ án thứ nhất',
    E6: 'INT',
    F6: 47,
    G6: '\n11/01/2000',
    J6: '47\n11/01/2000',
    L6: 'Bị can thứ nhất',
    M6: 1968,
    P6: { formula: 'DATE(YEAR(G6)+IF(#REF!="INT",5,0),MONTH(G6),DAY(G6))' },
    Q6: 'Kiểm diện/chưa kiểm diện/mất',
    R6: 'Kết luận điều tra/đình chỉ/đang xác minh/chuyển nội bộ PC02/chuyển ngoài PC02',
    A7: 2,
    B7: 175,
    C7: 'Nội dung vụ án thứ hai',
    E7: 'INT',
    F7: 49,
    G7: '\n26/7/1999',
    J7: '270\n20/04/1999',
    L7: 'Bị can thứ hai',
    M7: 1977,
    P7: { formula: 'DATE(YEAR(G7)+IF(#REF!="INT",5,0),MONTH(G7),DAY(G7))' },
  };
  /** The cells of the people and units, by sheet: the officers have no account here. */
  const OWNER_PEOPLE = {
    'Vụ việc TĐC': { team: ['P5', 'P6'], officer: ['Q5', 'Q6'] },
    'Vụ án TĐC': { team: ['S6', 'S7'], officer: ['T6', 'T7'] },
  } as const;

  async function ownerReplica(): Promise<Buffer> {
    const workbook = await load(await buildImportTemplate());
    const write = (sheet: string, cells: Record<string, ExcelJS.CellValue>) => {
      const worksheet = workbook.getWorksheet(sheet)!;
      for (const [address, value] of Object.entries(cells))
        worksheet.getCell(address).value = value;
      const people: { team: readonly string[]; officer: readonly string[] } =
        OWNER_PEOPLE[sheet as keyof typeof OWNER_PEOPLE];
      for (const address of people.team)
        worksheet.getCell(address).value = teamName('1');
      people.officer.forEach((address, i) => {
        worksheet.getCell(address).value = `Cán bộ đã nghỉ ${tag} ${i + 1}`;
      });
    };
    write('Vụ việc TĐC', OWNER_INCIDENT_CELLS);
    write('Vụ án TĐC', OWNER_CASE_CELLS);
    // The owner's workbook has a fourth sheet of notes; the import ignores it.
    workbook.addWorksheet('Ghi chú').getCell('A7').value = 'INT';
    return save(workbook);
  }

  /** What every owner row of "Vụ việc TĐC" must be understood as, independent of the people's names. */
  function expectOwnerIncidentRows(result: StayImportPreviewResult): void {
    expect(result).toMatchObject({
      sheet: 'Vụ việc TĐC',
      register: 'SUSPENSION',
      recordKind: 'INCIDENT',
    });
    expect(result.rows.map((row) => row.rowNumber)).toEqual([5, 6]);
    const [first, second] = result.rows;
    expect(first.entry).toMatchObject({
      crimeId: crimeOf[173],
      crimeAbbreviation: 'TCTS',
      occurredOn: null,
      severity: 'NGHIEM_TRONG',
      assignmentDecisionNumber: '149',
      assignmentDecisionDate: '2018-03-08',
      decisionNumber: '22',
      decisionDate: '2018-07-08',
      legalBasisClause: null,
      // "Tình trạng hồ sơ" and "Kết quả giải quyết" hold the owner's list of choices, not a choice.
      fileStatusId: null,
      resolutionResultId: null,
      assignedTeamId: id.T1,
      custodyOfficerId: null,
      note: null,
    });
    // G-01: the column "Ngày tiếp nhận nguồn tin/ Ngày xảy ra" is the day of the offence; nothing is a receipt date.
    expect(first.entry).not.toHaveProperty('receivedOn');
    expect(second.entry).toMatchObject({
      crimeId: crimeOf[174],
      crimeAbbreviation: 'Lừa đảo CĐTS',
      severity: 'NGHIEM_TRONG',
      assignmentDecisionNumber: '21',
      assignmentDecisionDate: '2018-11-16',
      decisionNumber: '27',
      decisionDate: '2019-03-08',
      assignedTeamId: id.T1,
    });
    // AC-58: no day of the offence, so the register computes nothing; the file's date (from the assignment date) is
    // not taken, and the row says both values.
    expect(first.limitation).toEqual({
      endsOn: null,
      mode: null,
      inFile: '2028-03-08',
    });
    expect(first.warnings).toContainEqual(
      expect.objectContaining({
        code: STAY_IMPORT_ISSUE.LIMITATION_DIFFERS,
        column: 'limitationEndsOn',
        cell: 'M5',
        inFile: '2028-03-08',
        computed: null,
      }),
    );
    for (const row of result.rows) {
      expect(row.errors).toEqual([]);
      expect(row.flags).toEqual({
        missingDecision: false,
        officerUnassigned: true,
      });
    }
    expect(result.canConfirm).toBe(true);
  }

  function expectOwnerCaseRows(result: StayImportPreviewResult): void {
    expect(result).toMatchObject({
      sheet: 'Vụ án TĐC',
      register: 'SUSPENSION',
      recordKind: 'CASE',
    });
    expect(result.rows.map((row) => row.rowNumber)).toEqual([6, 7]);
    const [first, second] = result.rows;
    expect(first.entry).toMatchObject({
      crimeId: crimeOf[142],
      occurredOn: null,
      severity: 'IT_NGHIEM_TRONG',
      prosecutionDecisionNumber: '47',
      // "↵ 11/01/2000": only a date after the line break.
      prosecutionDecisionDate: '2000-01-11',
      decisionNumber: null,
      decisionDate: null,
      assignedTeamId: id.T1,
    });
    // "47 ↵ 11/01/2000" is the number 47 and the date 11/01/2000 of the accused's prosecution decision.
    expect(first.accused).toMatchObject({
      prosecutionDecisionNumber: '47',
      prosecutionDecisionDate: '2000-01-11',
      stayDecisionNumber: null,
      stayDecisionDate: null,
      birthYear: 1968,
    });
    expect(second.entry).toMatchObject({
      crimeId: crimeOf[175],
      prosecutionDecisionNumber: '49',
      prosecutionDecisionDate: '1999-07-26',
    });
    expect(second.accused).toMatchObject({
      prosecutionDecisionNumber: '270',
      prosecutionDecisionDate: '1999-04-20',
      birthYear: 1977,
    });
    for (const row of result.rows) {
      // The owner's case rows have no suspension decision: its date is required, its number is a warning.
      expect(row.errors).toEqual([
        expect.objectContaining({
          code: STAY_IMPORT_ISSUE.REQUIRED_CELL_EMPTY,
          column: 'decisionDate',
          cell: `I${row.rowNumber}`,
        }),
      ]);
      expect(issueCodes(row, 'warnings')).toContain(
        STAY_IMPORT_ISSUE.DECISION_NUMBER_MISSING,
      );
      // The #REF! formula of the limitation column is no value: nothing to compare, nothing to warn about.
      expect(row.limitation.inFile).toBeNull();
      expect(issueCodes(row, 'warnings')).not.toContain(
        STAY_IMPORT_ISSUE.LIMITATION_UNREADABLE,
      );
      expect(issueCodes(row, 'warnings')).not.toContain(
        STAY_IMPORT_ISSUE.LIMITATION_DIFFERS,
      );
    }
    expect(result.canConfirm).toBe(false);
  }

  describe("the owner's workbook (AC-57, SDC-06-02)", () => {
    it('understands every cell of the two rows of "Vụ việc TĐC", and stores the preview', async () => {
      const before = await previewsOfImporter();
      const result = await preview(await ownerReplica(), {
        sheet: 'Vụ việc TĐC',
      });
      expectOwnerIncidentRows(result);
      expect(result.rows[0].entry).toMatchObject({
        content: 'Nội dung vụ việc thứ nhất',
        legalBasisContent: 'Căn cứ thứ nhất',
        custodyOfficerName: `Cán bộ đã nghỉ ${tag} 1`,
      });
      // The file has the template's three sheets and a sheet of notes; the choice offers the three.
      expect(result.sheets.map((sheet) => sheet.name)).toEqual([
        'Vụ việc TĐC',
        'Vụ án TĐC',
        'Vụ án ĐC',
      ]);
      expect(await previewsOfImporter()).toBe(before + 1);
    });

    it('understands every cell of the two rows of "Vụ án TĐC": "47 ↵ 11/01/2000" is the number 47 and 11/01/2000', async () => {
      const result = await preview(await ownerReplica(), {
        sheet: 'Vụ án TĐC',
      });
      expectOwnerCaseRows(result);
      expect(result.rows[0].accused).toMatchObject({
        fullName: 'Bị can thứ nhất',
      });
    });
  });

  // ── Local cross-check: the owner's file itself ───────────────────────────────────────────────────────────────────

  const withOwnerWorkbook = fs.existsSync(OWNER_WORKBOOK)
    ? describe
    : describe.skip;

  withOwnerWorkbook(
    "local cross-check against the owner's workbook (skipped where the git-ignored file is absent)",
    () => {
      let owner: ExcelJS.Workbook;
      beforeAll(async () => {
        owner = new ExcelJS.Workbook();
        await owner.xlsx.readFile(OWNER_WORKBOOK);
      });

      const NEUTRAL = new Set(['D5', 'D6', 'L5', 'L6', 'C6', 'C7', 'L6', 'L7']);

      it.each([
        ['Vụ việc TĐC', OWNER_INCIDENT_CELLS],
        ['Vụ án TĐC', OWNER_CASE_CELLS],
      ] as const)(
        '%s: the transcript above is the file, but for the neutral texts, people and units',
        (sheet, cells) => {
          const worksheet = owner.getWorksheet(sheet)!;
          for (const [address, value] of Object.entries(cells)) {
            if (
              sheet === 'Vụ án TĐC' &&
              ['C6', 'C7', 'L6', 'L7'].includes(address)
            )
              continue;
            if (sheet === 'Vụ việc TĐC' && NEUTRAL.has(address)) continue;
            const theirs = worksheet.getCell(address).value;
            if (
              value !== null &&
              typeof value === 'object' &&
              'formula' in value
            )
              expect(typeof (theirs as { formula?: unknown }).formula).toBe(
                'string',
              );
            else expect(theirs).toEqual(value);
          }
        },
      );

      it.each([
        ['Vụ việc TĐC', expectOwnerIncidentRows],
        ['Vụ án TĐC', expectOwnerCaseRows],
      ] as const)(
        '%s: the file itself, its units renamed to T1, is understood as its transcript',
        async (sheet, expectRows) => {
          const copy = await load(await save(owner));
          const worksheet = copy.getWorksheet(sheet)!;
          for (const address of OWNER_PEOPLE[sheet].team)
            worksheet.getCell(address).value = teamName('1');
          const result = await preview(await save(copy), {
            fileName: 'Mẫu Module quản lý Tạm đình chỉ.xlsx',
            sheet,
          });
          expectRows(result);
          // The texts of people and cases come through as written.
          const columns = columnsOf(sheetLayoutNamed(sheet)!);
          const content = columns.find((c) => c.key === 'content')!;
          for (const row of result.rows)
            expect(row.entry.content).toBe(
              worksheet
                .getCell(`${content.letter}${row.rowNumber}`)
                .text.trim(),
            );
        },
      );
    },
  );

  // ── AC-59, SDC-06-05: blocking findings, one case each ──────────────────────────────────────────────────────────

  describe('blocking findings name the column and the cell (AC-59)', () => {
    let rows: PreviewRow[];
    let result: StayImportPreviewResult;

    beforeAll(async () => {
      result = await preview(
        await fileWith('Vụ việc TĐC', [
          /* 5 */ incident(),
          /* 6 */ incident({ content: null }),
          /* 7 */ incident({ custodyTeam: '  ' }),
          /* 8 */ incident({ decisionDate: '32/13/2020' }),
          /* 9 */ incident({ severity: 'Hơi nghiêm trọng' }),
          /* 10 */ incident({ crimeArticle: 'Điều 8765' }),
          /* 11 */ incident({ custodyTeam: `${tag} Tổ công tác Số 1A` }),
          /* 12 */ incident({ custodyTeam: teamName('2') }),
          /* 13 */ incident({
            custodyOfficer: `Nguyễn Văn ${officerFirst('An')}`,
          }),
          /* 14 */ incident({ crimeArticle: null }),
          /* 15 */ incident({ decisionDate: 'ngày mười tháng ba' }),
          /* 16 */ incident({ decisionDate: '14/12/2026' }),
          /* 17 */ incident({ custodyTeam: teamName('3') }),
          /* 18 */ incident({ decisionNumber: 'x'.repeat(51) }),
          /* 19 */ incident({ occurredOn: '01/01/2027' }),
          /* 20 */ incident({ assignmentDecisionDate: '20/12/2026' }),
        ]),
      );
      rows = result.rows;
    });

    const only = (rowNumber: number) => {
      const row = rows.find((r) => r.rowNumber === rowNumber)!;
      expect(row.errors).toHaveLength(1);
      return row.errors[0];
    };

    it('a row with every required cell filled has no blocking finding', () => {
      expect(rows[0].rowNumber).toBe(5);
      expect(rows[0].errors).toEqual([]);
    });

    it('a required cell empty: content, custody unit, article', () => {
      expect(only(6)).toMatchObject({
        code: STAY_IMPORT_ISSUE.REQUIRED_CELL_EMPTY,
        column: 'content',
        cell: 'D6',
      });
      expect(only(7)).toMatchObject({
        code: STAY_IMPORT_ISSUE.REQUIRED_CELL_EMPTY,
        column: 'custodyTeam',
        cell: 'P7',
      });
      expect(only(14)).toMatchObject({
        code: STAY_IMPORT_ISSUE.REQUIRED_CELL_EMPTY,
        column: 'crimeArticle',
        cell: 'B14',
      });
    });

    it('a date that cannot be read: not a day of the calendar, or no date at all (dd/mm/yyyy is the way)', () => {
      expect(only(8)).toMatchObject({
        code: CELL_PARSE_ERROR.DATE_NOT_A_DAY,
        column: 'decisionDate',
        cell: 'J8',
        received: '32/13/2020',
      });
      expect(only(15)).toMatchObject({
        code: CELL_PARSE_ERROR.DATE_UNREADABLE,
        column: 'decisionDate',
        cell: 'J15',
        received: 'ngày mười tháng ba',
      });
    });

    it('an unknown severity, an article not in the catalogue', () => {
      expect(only(9)).toMatchObject({
        code: STAY_IMPORT_ISSUE.SEVERITY_UNKNOWN,
        column: 'severity',
        cell: 'F9',
        received: 'Hơi nghiêm trọng',
      });
      expect(only(10)).toMatchObject({
        code: STAY_IMPORT_ISSUE.CRIME_UNKNOWN,
        column: 'crimeArticle',
        cell: 'B10',
        received: 'Điều 8765',
      });
    });

    it('a unit that is no active team, and one outside the reach of writing (BR-37)', () => {
      expect(only(11)).toMatchObject({
        code: STAY_IMPORT_ISSUE.TEAM_UNKNOWN,
        column: 'custodyTeam',
        cell: 'P11',
        received: `${tag} Tổ công tác Số 1A`,
      });
      expect(only(17)).toMatchObject({
        code: STAY_IMPORT_ISSUE.TEAM_UNKNOWN,
        cell: 'P17',
      });
      expect(only(12)).toMatchObject({
        code: STAY_IMPORT_ISSUE.TEAM_OUT_OF_REACH,
        column: 'custodyTeam',
        cell: 'P12',
        teamName: teamName('2'),
      });
    });

    it('an officer name of two accounts names both (E-03)', () => {
      const issue = only(13);
      expect(issue).toMatchObject({
        code: STAY_IMPORT_ISSUE.OFFICER_AMBIGUOUS,
        column: 'custodyOfficer',
        cell: 'Q13',
      });
      expect(issue.accounts?.map((a) => a.username).sort()).toEqual([
        `${tag}-anOne`,
        `${tag}-anTwo`,
      ]);
    });

    it('what the register refuses at confirmation is refused here first, under the rule code (BR-27)', () => {
      expect(only(16)).toMatchObject({
        code: STAY_ERROR.DECISION_DATE_IN_FUTURE,
        column: 'decisionDate',
        cell: 'J16',
      });
      expect(only(18)).toMatchObject({
        code: STAY_ERROR.DECISION_NUMBER_TOO_LONG,
        column: 'decisionNumber',
        cell: 'I18',
      });
      expect(only(19)).toMatchObject({
        code: STAY_ERROR.OCCURRED_IN_FUTURE,
        column: 'occurredOn',
        cell: 'E19',
      });
      expect(only(20)).toMatchObject({
        code: STAY_ERROR.DECISION_DATE_IN_FUTURE,
        column: 'assignmentDecisionDate',
        cell: 'H20',
      });
    });

    it('counts the blocked rows, and a file with any is not confirmable (AC-60)', () => {
      expect(result.totals).toMatchObject({ rows: 16, blockedRows: 15 });
      expect(result.canConfirm).toBe(false);
    });
  });

  describe('blocking findings of a case sheet', () => {
    const accusedRow = (
      over: Partial<Record<ColumnKey, ExcelJS.CellValue>>,
    ) => ({
      crimeArticle: 142,
      content: `${tag} vụ án`,
      severity: 'INT',
      decisionNumber: '08/QĐ-TĐC',
      decisionDate: '04/04/2026',
      custodyTeam: teamName('1'),
      accusedName: 'Bị can',
      ...over,
    });

    it('a year of birth that is not a number, one out of range, accused cells without a name', async () => {
      const { rows } = await preview(
        await fileWith('Vụ án ĐC', [
          accusedRow({ accusedBirthYear: 'năm 80' }),
          accusedRow({ accusedBirthYear: 1850 }),
          accusedRow({ accusedName: null, accusedBirthYear: 1980 }),
          accusedRow({ accusedBirthYear: '1980' }),
        ]),
      );
      expect(rows[0].errors).toEqual([
        expect.objectContaining({
          code: STAY_IMPORT_ISSUE.YEAR_UNREADABLE,
          column: 'accusedBirthYear',
          received: 'năm 80',
        }),
      ]);
      expect(rows[1].errors).toEqual([
        expect.objectContaining({
          code: STAY_ERROR.BIRTH_YEAR_OUT_OF_RANGE,
          column: 'accusedBirthYear',
        }),
      ]);
      expect(rows[2].errors).toEqual([
        expect.objectContaining({
          code: STAY_IMPORT_ISSUE.REQUIRED_CELL_EMPTY,
          column: 'accusedName',
        }),
      ]);
      expect(rows[3].errors).toEqual([]);
      expect(rows[3].accused).toMatchObject({
        fullName: 'Bị can',
        birthYear: 1980,
      });
      expect(rows[3].entry).toMatchObject({
        severity: 'IT_NGHIEM_TRONG',
        decisionNumber: '08/QĐ-TĐC',
      });
    });

    it('a row without an accused has none', async () => {
      const { rows } = await preview(
        await fileWith('Vụ án TĐC', [accusedRow({ accusedName: null })]),
      );
      expect(rows[0].accused).toBeNull();
      expect(rows[0].errors).toEqual([]);
    });
  });

  // ── AC-58, AC-59: warnings ───────────────────────────────────────────────────────────────────────────────────────

  describe('warnings do not block (AC-58, AC-59, SDC-06-04, SDC-06-06)', () => {
    let result: StayImportPreviewResult;
    let row: (rowNumber: number) => PreviewRow;

    beforeAll(async () => {
      result = await preview(
        await fileWith('Vụ việc TĐC', [
          /* 5 */ incident({
            decisionNumber: null,
            decisionDate: '\n26/7/1999',
          }),
          /* 6 */ incident({ custodyOfficer: 'Lê Thị Đã Nghỉ' }),
          /* 7 */ incident({ custodyOfficer: null }),
          /* 8 */ incident({
            occurredOn: '08/03/2018',
            limitationEndsOn: '08/03/2030',
          }),
          /* 9 */ incident({
            severity: 'INT',
            occurredOn: '10/10/2022',
            limitationEndsOn: '10/10/2027',
          }),
          /* 10 */ incident({ decisionDate: '26/7/99' }),
          /* 11 */ incident({
            fileStatus: `${tag} mất hồ sơ`,
            resolutionResult: `${tag} Dang xac minh`,
          }),
          /* 12 */ incident({ fileStatus: 'Kiểm diện/chưa kiểm diện/mất' }),
          /* 13 */ incident({ resolutionResult: `${tag} Kết luận điều tra` }),
          /* 14 */ incident({
            custodyOfficer: `tran  thi ${officerFirst('Binh')}`,
          }),
          /* 15 */ incident({ limitationEndsOn: 'không rõ' }),
          /* 16 */ incident({
            custodyOfficer: `Lê Văn ${officerFirst('Khoá')}`,
          }),
        ]),
      );
      row = (rowNumber) => result.rows.find((r) => r.rowNumber === rowNumber)!;
    });

    it('no row has a blocking finding, so the file is confirmable', () => {
      for (const r of result.rows) expect(r.errors).toEqual([]);
      expect(result.canConfirm).toBe(true);
      expect(result.totals.blockedRows).toBe(0);
    });

    it('no decision number: "Thiếu QĐ"; a date after a line break is read', () => {
      expect(row(5).warnings).toEqual([
        expect.objectContaining({
          code: STAY_IMPORT_ISSUE.DECISION_NUMBER_MISSING,
          column: 'decisionNumber',
          cell: 'I5',
        }),
      ]);
      expect(row(5).flags.missingDecision).toBe(true);
      expect(row(5).entry.decisionDate).toBe('1999-07-26');
    });

    it('an officer of no account: the name is kept and the row is flagged "Chưa gán cán bộ" (G-06)', () => {
      expect(row(6).warnings).toEqual([
        expect.objectContaining({
          code: STAY_IMPORT_ISSUE.OFFICER_UNMATCHED,
          column: 'custodyOfficer',
          cell: 'Q6',
          received: 'Lê Thị Đã Nghỉ',
        }),
      ]);
      expect(row(6).entry).toMatchObject({
        custodyOfficerId: null,
        custodyOfficerName: 'Lê Thị Đã Nghỉ',
      });
      expect(row(6).flags.officerUnassigned).toBe(true);
      // A locked account is no officer to give an entry to.
      expect(row(16).entry.custodyOfficerId).toBeNull();
      expect(issueCodes(row(16), 'warnings')).toEqual([
        STAY_IMPORT_ISSUE.OFFICER_UNMATCHED,
      ]);
    });

    it('no officer at all: flagged, without a warning', () => {
      expect(row(7).warnings).toEqual([]);
      expect(row(7).flags.officerUnassigned).toBe(true);
    });

    it('an officer matches one account whatever the accents and case', () => {
      expect(row(14).entry).toMatchObject({
        custodyOfficerId: id.binh,
        custodyOfficerName: null,
      });
      expect(row(14).flags.officerUnassigned).toBe(false);
      expect(row(14).warnings).toEqual([]);
    });

    it('the limitation of the file is not trusted: computed by the rule, both values said when they differ (SDC-06-04)', () => {
      expect(row(8).limitation).toEqual({
        endsOn: '2028-03-08',
        mode: 'BY_OCCURRENCE',
        inFile: '2030-03-08',
      });
      expect(row(8).warnings).toEqual([
        expect.objectContaining({
          code: STAY_IMPORT_ISSUE.LIMITATION_DIFFERS,
          column: 'limitationEndsOn',
          cell: 'M8',
          inFile: '2030-03-08',
          computed: '2028-03-08',
        }),
      ]);
      expect(row(9).limitation.endsOn).toBe('2027-10-10');
      expect(row(9).warnings).toEqual([]);
    });

    it('a limitation cell that cannot be read is not used, and says so', () => {
      expect(row(15).limitation.inFile).toBeNull();
      expect(row(15).warnings).toEqual([
        expect.objectContaining({
          code: STAY_IMPORT_ISSUE.LIMITATION_UNREADABLE,
          cell: 'M15',
          received: 'không rõ',
        }),
      ]);
    });

    it('a two-digit year is read as the year that has passed, and said', () => {
      expect(row(10).entry.decisionDate).toBe('1999-07-26');
      expect(row(10).warnings).toEqual([
        expect.objectContaining({
          code: STAY_IMPORT_ISSUE.TWO_DIGIT_YEAR,
          column: 'decisionDate',
          cell: 'J10',
          received: '26/7/99',
          readAs: '1999-07-26',
        }),
      ]);
    });

    it('a catalogue value is matched whatever the accents and case; one not in the catalogue is left empty, and said', () => {
      expect(row(11).entry).toMatchObject({
        fileStatusId: id.lost,
        resolutionResultId: id.verifying,
      });
      expect(row(11).warnings).toEqual([]);
      expect(row(12).entry.fileStatusId).toBeNull();
      expect(row(12).warnings).toEqual([
        expect.objectContaining({
          code: STAY_IMPORT_ISSUE.DIRECTORY_VALUE_UNMATCHED,
          column: 'fileStatus',
          cell: 'N12',
          received: 'Kiểm diện/chưa kiểm diện/mất',
        }),
      ]);
      // A result offered for cases only is not one of an incident.
      expect(row(13).entry.resolutionResultId).toBeNull();
      expect(issueCodes(row(13), 'warnings')).toEqual([
        STAY_IMPORT_ISSUE.DIRECTORY_VALUE_UNMATCHED,
      ]);
    });

    it('severities are read abbreviated or written out, in any case', async () => {
      const { rows } = await preview(
        await fileWith('Vụ việc TĐC', [
          incident({ severity: 'ĐBNT' }),
          incident({ severity: 'rnt' }),
          incident({ severity: 'Đặc biệt nghiêm trọng' }),
          incident({ severity: 'it nghiem trong' }),
          incident({ severity: null }),
        ]),
      );
      expect(rows.map((r) => r.entry.severity)).toEqual([
        'DAC_BIET_NGHIEM_TRONG',
        'RAT_NGHIEM_TRONG',
        'DAC_BIET_NGHIEM_TRONG',
        'IT_NGHIEM_TRONG',
        null,
      ]);
      for (const r of rows) expect(r.errors).toEqual([]);
    });
  });

  // ── AC-64, SDC-06-15: refused files ──────────────────────────────────────────────────────────────────────────────

  describe('a file that is refused leaves no preview (AC-64, SDC-06-15)', () => {
    let valid: Buffer;
    beforeAll(async () => {
      valid = await fileWith('Vụ việc TĐC', [incident()]);
    });

    const refused = async (promise: Promise<unknown>): Promise<Refusal> => {
      const before = await previewsOfImporter();
      const result = await refusal(promise);
      expect(await previewsOfImporter()).toBe(before);
      return result;
    };

    it('(1) a name that is not .xlsx, (2) a text file renamed .xlsx, a zip that is no workbook', async () => {
      for (const fileName of ['so.xls', 'so.xlsm', 'so.csv', '']) {
        expect(await refused(preview(valid, { fileName }))).toMatchObject({
          status: 400,
          code: STAY_IMPORT_ERROR.FILE_NOT_XLSX,
        });
      }
      expect(
        await refused(preview(Buffer.from('STT;Tội danh\n1;173\n'))),
      ).toMatchObject({ code: STAY_IMPORT_ERROR.FILE_NOT_XLSX });
      const notAWorkbook = new JSZip();
      notAWorkbook.file('word/document.xml', '<x/>');
      expect(
        await refused(
          preview(await notAWorkbook.generateAsync({ type: 'nodebuffer' })),
        ),
      ).toMatchObject({ code: STAY_IMPORT_ERROR.FILE_NOT_XLSX });
    });

    it('a damaged workbook', async () => {
      expect(
        await refused(preview(valid.subarray(0, valid.length - 40))),
      ).toMatchObject({ code: STAY_IMPORT_ERROR.FILE_UNREADABLE });
    });

    it('(3) a file over 5 MB', async () => {
      const big = Buffer.concat([
        valid,
        Buffer.alloc(STAY_IMPORT_MAX_BYTES + 1 - valid.length),
      ]);
      expect(await refused(preview(big))).toMatchObject({
        code: STAY_IMPORT_ERROR.FILE_TOO_LARGE,
        details: [{ maxBytes: STAY_IMPORT_MAX_BYTES }],
      });
    });

    it('(4) 5,001 data rows are refused, (5) 5,000 are taken', async () => {
      const rows = (count: number) =>
        Array.from({ length: count }, (_, i) =>
          incident({ decisionNumber: `${i + 1}/QĐ` }),
        );
      expect(
        await refused(preview(await fileWith('Vụ việc TĐC', rows(5001)))),
      ).toMatchObject({
        code: STAY_IMPORT_ERROR.TOO_MANY_ROWS,
        details: [{ maxRows: STAY_IMPORT_MAX_ROWS, rows: 5001 }],
      });
      const taken = await preview(await fileWith('Vụ việc TĐC', rows(5000)));
      expect(taken.rows).toHaveLength(5000);
      expect(taken.totals.blockedRows).toBe(0);
    });

    it('(6) no sheet of the template names the sheets it needs; a sheet chosen that the file lacks too', async () => {
      const workbook = await load(valid);
      for (const name of ['Vụ việc TĐC', 'Vụ án TĐC', 'Vụ án ĐC'])
        workbook.getWorksheet(name)!.name = `Sheet${name.length}`;
      const expected = ['Vụ việc TĐC', 'Vụ án TĐC', 'Vụ án ĐC'];
      expect(await refused(preview(await save(workbook)))).toMatchObject({
        code: STAY_IMPORT_ERROR.SHEET_NOT_FOUND,
        details: [{ expected }],
      });
      expect(await refused(preview(valid, { sheet: 'Sheet1' }))).toMatchObject({
        code: STAY_IMPORT_ERROR.SHEET_NOT_FOUND,
        details: [{ expected }],
      });
    });

    it("(7) a header that is not the template's names the cell, the header expected and the one found", async () => {
      const buffer = await fileWith('Vụ việc TĐC', [incident()], (workbook) => {
        workbook.getWorksheet('Vụ việc TĐC')!.getCell('R3').value =
          'Ghi chú khác';
      });
      expect(await refused(preview(buffer))).toMatchObject({
        code: STAY_IMPORT_ERROR.HEADER_MISMATCH,
        details: [
          { address: 'R3', expected: 'Ghi chú', found: 'Ghi chú khác' },
        ],
      });
    });

    it('(8) a workbook with macros', async () => {
      for (const member of ['xl/vbaProject.bin', 'xl/macrosheets/sheet1.xml']) {
        expect(
          await refused(preview(await withMember(valid, member))),
        ).toMatchObject({ code: STAY_IMPORT_ERROR.FILE_HAS_MACRO });
      }
    });

    it('(9) a workbook linked to another one, by its parts or by a formula', async () => {
      expect(
        await refused(
          preview(
            await withMember(valid, 'xl/externalLinks/externalLink1.xml'),
          ),
        ),
      ).toMatchObject({ code: STAY_IMPORT_ERROR.FILE_HAS_EXTERNAL_LINK });
      const formula = await fileWith('Vụ việc TĐC', [
        incident({
          note: { formula: "'C:\\so\\[Book1.xlsx]Sheet1'!A1", result: 'x' },
        }),
      ]);
      expect(await refused(preview(formula))).toMatchObject({
        code: STAY_IMPORT_ERROR.FILE_HAS_EXTERNAL_LINK,
      });
    });

    it('a sheet with its headers and no row', async () => {
      expect(
        await refused(
          preview(await fileWith('Vụ án TĐC', []), { sheet: 'Vụ án TĐC' }),
        ),
      ).toMatchObject({ code: STAY_IMPORT_ERROR.NO_ROWS });
    });

    it('a sheet of a register the person may not import into', async () => {
      expect(
        await refused(
          preview(await fileWith('Vụ án ĐC', [incident()]), {
            sheet: 'Vụ án ĐC',
            importable: ['SUSPENSION'],
          }),
        ),
      ).toMatchObject({
        status: 403,
        code: STAY_IMPORT_ERROR.SHEET_NOT_PERMITTED,
        details: [{ register: 'DISCONTINUATION' }],
      });
    });
  });

  // ── The choice of the sheet ─────────────────────────────────────────────────────────────────────────────────────

  describe('the sheet', () => {
    it('is the one chosen, named however its blanks or case are written', async () => {
      const buffer = await fileWith('Vụ án TĐC', [
        {
          crimeArticle: 142,
          content: 'x',
          decisionDate: '01/02/2026',
          custodyTeam: teamName('1'),
        },
      ]);
      const result = await preview(buffer, { sheet: ' vụ án  tđc ' });
      expect(result).toMatchObject({ sheet: 'Vụ án TĐC', recordKind: 'CASE' });
    });

    it('is, when none is chosen, the first sheet with rows the person may import, and says which are allowed', async () => {
      // "Vụ việc TĐC" comes first in the template, but it is empty.
      const caseRows = await preview(
        await fileWith('Vụ án TĐC', [
          {
            crimeArticle: 142,
            content: 'x',
            decisionDate: '01/02/2026',
            custodyTeam: teamName('1'),
          },
        ]),
      );
      expect(caseRows.sheet).toBe('Vụ án TĐC');
      const buffer = await fileWith('Vụ án ĐC', [
        {
          crimeArticle: 142,
          content: 'x',
          decisionDate: '01/02/2026',
          custodyTeam: teamName('1'),
        },
      ]);
      const result = await preview(buffer, { importable: ['DISCONTINUATION'] });
      expect(result.sheet).toBe('Vụ án ĐC');
      expect(result.sheets).toEqual([
        {
          name: 'Vụ việc TĐC',
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          permitted: false,
        },
        {
          name: 'Vụ án TĐC',
          register: 'SUSPENSION',
          recordKind: 'CASE',
          permitted: false,
        },
        {
          name: 'Vụ án ĐC',
          register: 'DISCONTINUATION',
          recordKind: 'CASE',
          permitted: true,
        },
      ]);
      // The columns of the sheet, as the dialog names a cell.
      expect(result.columns.find((c) => c.key === 'decisionDate')).toEqual({
        key: 'decisionDate',
        letter: 'I',
        header: 'ngày/tháng/năm',
        required: true,
        group: 'Quyết định đình chỉ vụ án',
        kind: 'DATE',
        fields: [{ on: 'ENTRY', field: 'decisionDate' }],
      });
    });
  });

  // ── Every value read can be shown (AC-57: "xem trước hiểu đúng từng ô") ──────────────────────────────────────────

  describe('what the screen needs to show every cell read (AC-57, SDC-06-02)', () => {
    it('says which fields each column fills, and names the records the ids of the rows stand for', async () => {
      const result = await preview(
        await fileWith('Vụ án TĐC', [
          {
            crimeArticle: 142,
            content: 'x',
            decisionDate: '01/02/2026',
            accusedProsecutionDecision: '47\n11/01/2000',
            accusedName: 'Bị can A',
            custodyTeam: teamName('1'),
            custodyOfficer: `Trần Thị ${officerFirst('Bình')}`,
          },
        ]),
      );
      const column = (key: string) => result.columns.find((c) => c.key === key);
      expect(column('accusedProsecutionDecision')).toMatchObject({
        kind: 'NUMBER_AND_DATE',
        fields: [
          { on: 'ACCUSED', field: 'prosecutionDecisionNumber' },
          { on: 'ACCUSED', field: 'prosecutionDecisionDate' },
        ],
      });
      expect(column('custodyTeam')).toMatchObject({
        lookup: true,
        fields: [{ on: 'ENTRY', field: 'assignedTeamId' }],
      });
      // An officer of no account is kept as text: the column names both places the value may be.
      expect(column('custodyOfficer')).toMatchObject({
        lookup: true,
        fields: [
          { on: 'ENTRY', field: 'custodyOfficerId' },
          { on: 'ENTRY', field: 'custodyOfficerName' },
        ],
      });
      // Only the records the rows name, each as a person knows it.
      expect(Object.keys(result.labels).sort()).toEqual(
        [crimeOf[142], id.T1, id.binh].sort(),
      );
      expect(result.labels[crimeOf[142]]).toMatch(/^142 – /);
      expect(result.labels[id.T1]).toBe(teamName('1'));
      expect(result.labels[id.binh]).toBe(`Trần Thị ${officerFirst('Bình')}`);
    });
  });

  // ── The import of a register takes its own sheets (AC-94, SDC-08-15) ─────────────────────────────────────────────

  describe('an import opened for one register', () => {
    const row = () => ({
      crimeArticle: 173,
      content: 'x',
      decisionDate: '01/02/2026',
      custodyTeam: teamName('1'),
    });
    const forDiscontinuation = (buffer: Buffer, sheet: string | null) =>
      service.preview(
        {
          buffer,
          fileName: 'so.xlsx',
          sheet,
          register: 'DISCONTINUATION',
        },
        { actorId: id.importer, scope: scope(), importable: BOTH, now: NOW },
      );

    it('refuses a sheet of the other register in words, and keeps no preview', async () => {
      const before = await previewsOfImporter();
      const refused = await refusal(
        forDiscontinuation(
          await fileWith('Vụ việc TĐC', [row()]),
          'Vụ việc TĐC',
        ),
      );
      expect(refused).toMatchObject({
        status: 400,
        code: STAY_IMPORT_ERROR.SHEET_OF_OTHER_REGISTER,
        details: [{ register: 'DISCONTINUATION', expected: ['Vụ án ĐC'] }],
      });
      expect(await previewsOfImporter()).toBe(before);
    });

    it('reads its own sheet when none is chosen, and offers no other', async () => {
      // The file has rows on a suspension sheet too: they are not this register's.
      const buffer = await fileWith('Vụ án ĐC', [row()], (workbook) => {
        const other = workbook.getWorksheet('Vụ việc TĐC')!;
        other.getCell(`D${FIRST_DATA_ROW}`).value = 'của sổ kia';
      });
      const result = await forDiscontinuation(buffer, null);
      expect(result.sheet).toBe('Vụ án ĐC');
      expect(result.sheets.map((sheet) => sheet.name)).toEqual(['Vụ án ĐC']);
    });
  });

  // ── An untrusted file cannot crash the preview ───────────────────────────────────────────────────────────────────

  describe('an untrusted file is answered, never a crash', () => {
    it('a 32,400-character cell over 5 columns and 5,000 rows: each cell refused on its own, nothing copied', async () => {
      const huge = 'Á'.repeat(32_400);
      const rows = Array.from({ length: 5000 }, (_, i) =>
        incident({
          decisionNumber: `${i + 1}/QĐ`,
          content: huge,
          crimeAbbreviation: huge,
          legalBasisClause: huge,
          legalBasisContent: huge,
          note: huge,
        }),
      );
      const result = await preview(await fileWith('Vụ việc TĐC', rows));
      expect(result.rows).toHaveLength(5000);
      expect(result.canConfirm).toBe(false);
      const [first] = result.rows;
      expect(first.errors.map((e) => [e.code, e.column, e.maxLength])).toEqual([
        [STAY_IMPORT_ISSUE.CELL_TOO_LONG, 'crimeAbbreviation', 200],
        [STAY_IMPORT_ISSUE.CELL_TOO_LONG, 'content', 20000],
        [STAY_IMPORT_ISSUE.CELL_TOO_LONG, 'legalBasisClause', 500],
        [STAY_IMPORT_ISSUE.CELL_TOO_LONG, 'legalBasisContent', 5000],
        [STAY_IMPORT_ISSUE.CELL_TOO_LONG, 'note', 5000],
      ]);
      for (const issue of first.errors)
        expect(issue.received!.length).toBeLessThanOrEqual(100);
      expect(first.entry.content ?? null).toBeNull();
      expect(JSON.stringify(result.rows).length).toBeLessThan(
        STAY_IMPORT_MAX_PREVIEW_CHARACTERS,
      );
    });

    it('rows within every cell limit that still hold too much text refuse the file, and store nothing', async () => {
      const long = 'b'.repeat(19_000);
      const before = await previewsOfImporter();
      const rows = Array.from({ length: 2000 }, (_, i) =>
        incident({ decisionNumber: `${i + 1}/QĐ`, content: long }),
      );
      expect(
        await refusal(preview(await fileWith('Vụ việc TĐC', rows))),
      ).toMatchObject({
        code: STAY_IMPORT_ERROR.FILE_CONTENT_TOO_LARGE,
        details: [{ maxCharacters: STAY_IMPORT_MAX_PREVIEW_CHARACTERS }],
      });
      expect(await previewsOfImporter()).toBe(before);
    });

    it('a cell is held to the limit the form holds it to (one declaration with the DTO)', async () => {
      const at = (field: keyof typeof STAY_ENTRY_TEXT_MAX) =>
        'x'.repeat(STAY_ENTRY_TEXT_MAX[field]);
      const over = (field: keyof typeof STAY_ENTRY_TEXT_MAX) =>
        'x'.repeat(STAY_ENTRY_TEXT_MAX[field] + 1);
      const { rows } = await preview(
        await fileWith('Vụ việc TĐC', [
          incident({
            content: at('content'),
            note: at('note'),
            legalBasisClause: at('legalBasisClause'),
            crimeAbbreviation: at('crimeAbbreviation'),
            assignmentDecisionNumber: at('assignmentDecisionNumber'),
          }),
          incident({ content: over('content') }),
          incident({ note: over('note') }),
          incident({ legalBasisClause: over('legalBasisClause') }),
          incident({ crimeAbbreviation: over('crimeAbbreviation') }),
          incident({
            assignmentDecisionNumber: over('assignmentDecisionNumber'),
          }),
          incident({ custodyOfficer: over('custodyOfficerName') }),
        ]),
      );
      expect(rows[0].errors).toEqual([]);
      expect(
        rows
          .slice(1)
          .map((r) => [
            r.errors.length,
            r.errors[0]?.code,
            r.errors[0]?.column,
          ]),
      ).toEqual([
        [1, STAY_IMPORT_ISSUE.CELL_TOO_LONG, 'content'],
        [1, STAY_IMPORT_ISSUE.CELL_TOO_LONG, 'note'],
        [1, STAY_IMPORT_ISSUE.CELL_TOO_LONG, 'legalBasisClause'],
        [1, STAY_IMPORT_ISSUE.CELL_TOO_LONG, 'crimeAbbreviation'],
        [1, STAY_IMPORT_ISSUE.CELL_TOO_LONG, 'assignmentDecisionNumber'],
        [1, STAY_IMPORT_ISSUE.CELL_TOO_LONG, 'custodyOfficer'],
      ]);
      const accused = await preview(
        await fileWith('Vụ án TĐC', [
          {
            crimeArticle: 142,
            content: 'x',
            decisionDate: '01/02/2026',
            custodyTeam: teamName('1'),
            accusedName: 'y'.repeat(STAY_ACCUSED_TEXT_MAX.fullName + 1),
          },
        ]),
      );
      expect(accused.rows[0].errors).toEqual([
        expect.objectContaining({
          code: STAY_IMPORT_ISSUE.CELL_TOO_LONG,
          column: 'accusedName',
          maxLength: STAY_ACCUSED_TEXT_MAX.fullName,
        }),
      ]);
    });

    it('a NUL or a lone surrogate (Excel escapes _x0000_, _xD800_) is dropped from every text, the file name too', async () => {
      const result = await preview(
        await fileWith('Vụ việc TĐC', [
          incident({
            content: 'a_x0000_b',
            note: 'c_xD800_d',
            decisionNumber: '7_x0000_/QĐ',
          }),
        ]),
        { fileName: 'so\u0000\uDC00.xlsx' },
      );
      expect(result.rows[0].entry).toMatchObject({
        content: 'ab',
        note: 'cd',
        decisionNumber: '7/QĐ',
      });
      expect(result.fileName).toBe('so.xlsx');
      const stored = await scratch.db.stayImportPreview.findUniqueOrThrow({
        where: { id: result.previewId },
      });
      expect(
        (stored.payload as unknown as StoredImportPreview).rows[0].entry
          .content,
      ).toBe('ab');
    });

    it('a cell cut on an emoji is stored whole: no half of a pair reaches the database', async () => {
      const onTheCut = `${'a'.repeat(98)}😀bbbb`;
      const result = await preview(
        await fileWith('Vụ việc TĐC', [
          incident({ custodyTeam: onTheCut, decisionDate: onTheCut }),
        ]),
      );
      const received = result.rows[0].errors.map((e) => e.received);
      expect(received).toEqual([`${'a'.repeat(98)}…`, `${'a'.repeat(98)}…`]);
      const stored = await scratch.db.stayImportPreview.findUniqueOrThrow({
        where: { id: result.previewId },
      });
      expect(
        (stored.payload as unknown as StoredImportPreview).rows[0].errors,
      ).toHaveLength(2);
    });

    it('a limitation cell over the length is never used, so it is a warning, not a blocking finding (AC-58)', async () => {
      const { rows } = await preview(
        await fileWith('Vụ việc TĐC', [
          incident({ limitationEndsOn: 'z'.repeat(600) }),
        ]),
      );
      expect(rows[0].errors).toEqual([]);
      expect(rows[0].warnings).toEqual([
        expect.objectContaining({
          code: STAY_IMPORT_ISSUE.LIMITATION_UNREADABLE,
          column: 'limitationEndsOn',
          received: `${'z'.repeat(99)}…`,
        }),
      ]);
      expect(rows[0].limitation.inFile).toBeNull();
    });

    it('a long file name is checked whole: its .xlsx is kept for the check, the name is cut only when stored', async () => {
      const fileName = `${'Sổ '.repeat(100)}.xlsx`;
      const result = await preview(
        await fileWith('Vụ việc TĐC', [incident()]),
        { fileName },
      );
      expect(result.fileName.length).toBeLessThanOrEqual(255);
      expect(fileName.startsWith(result.fileName.slice(0, -1))).toBe(true);
    });

    it('a zip comment holding the end-of-directory signature is read, not a crash', async () => {
      const valid = await fileWith('Vụ việc TĐC', [incident()]);
      const commented = Buffer.concat([
        valid,
        Buffer.from([0x50, 0x4b, 0x05, 0x06]),
      ]);
      // The real end-of-directory record now carries a 4-byte comment.
      commented.writeUInt16LE(4, valid.length - 2);
      // The directory is read from the real record (no read past the end)…
      expect(zipMemberNames(commented)).toContain('xl/workbook.xml');
      // …and what the Excel library then cannot open is a refused file with its code, never a server error.
      expect(await refusal(preview(commented))).toMatchObject({
        status: 400,
        code: STAY_IMPORT_ERROR.FILE_UNREADABLE,
      });
    });

    it('a sheet beyond the reader\'s row cap is "too many rows", not a broken file', async () => {
      const buffer = await fileWith('Vụ việc TĐC', [incident()], (workbook) => {
        workbook.getWorksheet('Vụ việc TĐC')!.getCell('R100005').value = 'x';
      });
      expect(await refusal(preview(buffer))).toMatchObject({
        code: STAY_IMPORT_ERROR.TOO_MANY_ROWS,
        details: [{ maxRows: STAY_IMPORT_MAX_ROWS }],
      });
    });

    it('rows holding only the pre-filled limitation formula are not data rows', async () => {
      const buffer = await fileWith('Vụ việc TĐC', [incident()], (workbook) => {
        const sheet = workbook.getWorksheet('Vụ việc TĐC')!;
        for (const row of [6, 7])
          sheet.getCell(`M${row}`).value = {
            formula: `DATE(YEAR(E${row})+10,MONTH(E${row}),DAY(E${row}))`,
            result: day('1910-01-01'),
          };
      });
      const result = await preview(buffer);
      expect(result.rows.map((r) => r.rowNumber)).toEqual([5]);
      expect(result.canConfirm).toBe(true);
    });
  });

  // ── BR-14, F14: the stored preview ───────────────────────────────────────────────────────────────────────────────

  describe('the stored preview (BR-14, F14)', () => {
    it('is a row of its creator that expires 30 minutes after the preview and is not used; its id is the token', async () => {
      const result = await preview(
        await fileWith('Vụ việc TĐC', [incident()]),
        {
          fileName: 'Sổ TĐC tháng 12.xlsx',
        },
      );
      const stored = await scratch.db.stayImportPreview.findUniqueOrThrow({
        where: { id: result.previewId },
      });
      expect(stored).toMatchObject({
        createdById: id.importer,
        expiresAt: new Date(NOW.getTime() + THIRTY_MINUTES),
        usedAt: null,
      });
      expect(result.expiresAt).toBe(
        new Date(NOW.getTime() + THIRTY_MINUTES).toISOString(),
      );
      expect(stored.payload).toMatchObject({
        fileName: 'Sổ TĐC tháng 12.xlsx',
        sheet: 'Vụ việc TĐC',
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
      });
      const payload = stored.payload as unknown as StoredImportPreview;
      expect(payload.fileHash).toMatch(/^[0-9a-f]{64}$/);
      expect(payload.rows.map((row) => row.rowNumber)).toEqual([5]);
    });

    it('is there for another server process (a restart between preview and confirmation)', async () => {
      const result = await preview(await fileWith('Vụ việc TĐC', [incident()]));
      const restarted = await openScratchDatabase(url!);
      try {
        const stored = await restarted.db.stayImportPreview.findUnique({
          where: { id: result.previewId },
        });
        expect(stored?.createdById).toBe(id.importer);
        expect(
          (stored?.payload as unknown as StoredImportPreview).rows[0].entry,
        ).toEqual(result.rows[0].entry);
      } finally {
        await restarted.close();
      }
    });
  });

  // ── AC-61, AC-66, BR-15: duplicates ──────────────────────────────────────────────────────────────────────────────

  describe('duplicates of entries of the register and of rows (AC-61, AC-66, BR-15)', () => {
    interface Seeded {
      id: string;
      code: string;
      updatedAt: Date;
    }
    const seeded: Record<string, Seeded> = {};

    /** Previewed by a person who reads the registers, incidents and cases of team T1, but no restricted case. */
    const read = (buffer: Buffer) => preview(buffer, { actorId: id.dupReader });

    const incidentRows = (
      ...rows: Partial<Record<ColumnKey, ExcelJS.CellValue>>[]
    ) => fileWith('Vụ việc TĐC', rows.map(incident)).then(read);

    /** A row of a case sheet with every cell that decides about duplicates filled. */
    const accusedRow = (
      over: Partial<Record<ColumnKey, ExcelJS.CellValue>> = {},
    ): Partial<Record<ColumnKey, ExcelJS.CellValue>> => ({
      crimeArticle: 173,
      content: `${tag} nội dung vụ án`,
      prosecutionDecisionNumber: '47',
      prosecutionDecisionDate: '11/01/2000',
      decisionNumber: '12/QĐ',
      decisionDate: '05/05/2026',
      custodyTeam: teamName('1'),
      accusedName: 'Nguyễn Văn Bình',
      accusedBirthYear: 1980,
      ...over,
    });

    const caseRows = (
      ...rows: Partial<Record<ColumnKey, ExcelJS.CellValue>>[]
    ) => fileWith('Vụ án TĐC', rows.map(accusedRow)).then(read);

    beforeAll(async () => {
      const { db } = scratch;
      const role = await db.role.create({ data: { name: `${tag}-dup-role` } });
      for (const subject of [
        'SuspensionEntry',
        'DiscontinuationEntry',
        'Case',
        'Incident',
      ]) {
        const permission = await db.permission.upsert({
          where: { action_subject: { action: 'read', subject } },
          update: {},
          create: { action: 'read', subject },
        });
        await db.rolePermission.create({
          data: { roleId: role.id, permissionId: permission.id },
        });
      }
      id.dupReader = (
        await db.user.create({
          data: {
            username: `${tag}-dupReader`,
            passwordHash: 'x',
            roleId: role.id,
          },
        })
      ).id;
      await db.userTeam.create({
        data: { userId: id.dupReader, teamId: id.T1 },
      });

      const caseOf = async (
        name: string,
        sensitivity: 'NORMAL' | 'RESTRICTED',
      ) =>
        (
          await db.case.create({
            data: {
              name: `${tag} ${name}`,
              assignedTeamId: id.T1,
              createdById: id.binh,
              investigatorId: id.binh,
              caseProvenance: 'DIRECT_DISCOVERY',
              sensitivity,
            },
          })
        ).id;
      const seed = async (
        key: string,
        decisionNumber: string,
        decidedOn: string,
        data: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
      ) => {
        seeded[key] = await db.stayEntry.create({
          data: {
            code: `${tag}-${key}`,
            register: 'SUSPENSION',
            recordKind: 'INCIDENT',
            source: 'MANUAL',
            assignedTeamId: id.T1,
            content: `${tag} bản ghi ${key}`,
            decisionNumber,
            decisionDate: day(decidedOn),
            ...data,
          },
          select: { id: true, code: true, updatedAt: true },
        });
      };
      const ended = { status: 'RESTORED' as const, endedAt: NOW };
      const linkedTo = (caseId: string) => ({
        recordKind: 'CASE' as const,
        caseId,
        everLinked: true,
      });

      await seed('active', '22/QĐ', '2026-03-03');
      await seed('ended', '61/QĐ', '2026-02-02', ended);
      await seed('restricted', '70/QĐ-TĐC', '2026-04-04', {
        ...linkedTo(await caseOf('restricted', 'RESTRICTED')),
      });
      await db.stayEntryAccused.create({
        data: {
          entryId: seeded.restricted.id,
          fullName: `${tag} bị can kín`,
          position: 1,
        },
      });
      await seed(
        'normal',
        '71/QĐ-TĐC',
        '2026-04-04',
        linkedTo(await caseOf('normal', 'NORMAL')),
      );
      // One decision recorded twice: an ended entry, then an active one.
      await seed('again-ended', '80/QĐ', '2026-01-08', ended);
      await seed('again-active', '80/QĐ', '2026-01-08');
      // An ended entry the person reads, and an active one they do not.
      await seed('seen-ended', '81/QĐ', '2026-01-09', {
        ...ended,
        recordKind: 'CASE',
      });
      await seed(
        'unseen-active',
        '81/QĐ',
        '2026-01-09',
        linkedTo(await caseOf('restricted two', 'RESTRICTED')),
      );
    });

    afterAll(async () => {
      const { db } = scratch;
      await db.stayEntryAccused.deleteMany({
        where: { entry: { code: { startsWith: tag } } },
      });
      await db.stayEntry.deleteMany({ where: { code: { startsWith: tag } } });
      await db.case.deleteMany({ where: { name: { startsWith: tag } } });
      await db.userTeam.deleteMany({ where: { userId: id.dupReader } });
      await db.rolePermission.deleteMany({
        where: { role: { name: `${tag}-dup-role` } },
      });
    });

    const shown = (key: string, over: Record<string, unknown>) => ({
      id: seeded[key].id,
      code: seeded[key].code,
      content: `${tag} bản ghi ${key}`,
      updatedAt: seeded[key].updatedAt.toISOString(),
      ...over,
    });

    it('an active entry of the same decision is shown, to be skipped or updated: " 22/qđ " is "22/QĐ"', async () => {
      const result = await incidentRows({ decisionNumber: ' 22/qđ ' });
      expect(result.rows[0].duplicate).toEqual({
        kind: STAY_IMPORT_DUPLICATE.ACTIVE,
        choices: [STAY_IMPORT_CHOICE.SKIP, STAY_IMPORT_CHOICE.UPDATE],
        entry: shown('active', {
          status: 'ACTIVE',
          decisionNumber: '22/QĐ',
          decisionDate: '2026-03-03',
        }),
        // What "Cập nhật" would write (BR-15): the cells the file fills that the entry has otherwise or blank.
        update: {
          accused: [],
          cells: [
            {
              field: 'crimeId',
              from: null,
              to: expect.stringContaining('173 – ') as string,
            },
            {
              field: 'content',
              from: expect.stringContaining('bản ghi active') as string,
              to: expect.stringContaining('nội dung') as string,
            },
            { field: 'severity', from: null, to: 'NGHIEM_TRONG' },
          ],
        },
      });
      // A duplicate of the register waits for a choice; it is not a finding that blocks the file.
      expect(result.rows[0].errors).toEqual([]);
      expect(result.canConfirm).toBe(true);
      expect(result.totals.duplicates).toBe(1);
      const stored = await scratch.db.stayImportPreview.findUniqueOrThrow({
        where: { id: result.previewId },
      });
      expect(
        (stored.payload as unknown as StoredImportPreview).rows[0].duplicate,
      ).toEqual(result.rows[0].duplicate);
    });

    it('an ended entry is shown, to be skipped or a new entry made: no update (E-14)', async () => {
      const { rows } = await incidentRows({
        decisionNumber: '61/QĐ',
        decisionDate: '02/02/2026',
      });
      expect(rows[0].duplicate).toEqual({
        kind: STAY_IMPORT_DUPLICATE.ENDED,
        choices: [STAY_IMPORT_CHOICE.SKIP, STAY_IMPORT_CHOICE.CREATE],
        entry: shown('ended', {
          status: 'RESTORED',
          decisionNumber: '61/QĐ',
          decisionDate: '2026-02-02',
        }),
      });
    });

    it('an entry out of the reach of reading: only that it is one, and "skip"; nothing of it is sent or stored', async () => {
      const result = await caseRows({
        decisionNumber: '70/QĐ-TĐC',
        decisionDate: '04/04/2026',
      });
      expect(result.rows[0].duplicate).toEqual({
        kind: STAY_IMPORT_DUPLICATE.OUT_OF_REACH,
        choices: [STAY_IMPORT_CHOICE.SKIP],
      });
      const stored = await scratch.db.stayImportPreview.findUniqueOrThrow({
        where: { id: result.previewId },
      });
      for (const sent of [
        JSON.stringify(result),
        JSON.stringify(stored.payload),
      ])
        for (const secret of [
          seeded.restricted.id,
          seeded.restricted.code,
          'bản ghi restricted',
          'bị can kín',
        ])
          expect(sent).not.toContain(secret);

      // The same kind of link to a case the person does read is shown.
      const { rows } = await caseRows({
        decisionNumber: '71/QĐ-TĐC',
        decisionDate: '04/04/2026',
      });
      expect(rows[0].duplicate).toMatchObject({
        kind: STAY_IMPORT_DUPLICATE.ACTIVE,
        entry: { id: seeded.normal.id, code: seeded.normal.code },
      });
    });

    it('the read policy is the one of the person: with no right to read the register, every duplicate is out of reach', async () => {
      const { rows } = await preview(
        await fileWith('Vụ việc TĐC', [incident({ decisionNumber: '22/QĐ' })]),
      );
      expect(rows[0].duplicate).toEqual({
        kind: STAY_IMPORT_DUPLICATE.OUT_OF_REACH,
        choices: [STAY_IMPORT_CHOICE.SKIP],
      });
    });

    it('an active entry wins over an ended one, and one out of reach is never passed over for an ended one', async () => {
      const { rows } = await incidentRows({
        decisionNumber: '80/QĐ',
        decisionDate: '08/01/2026',
      });
      expect(rows[0].duplicate).toMatchObject({
        kind: STAY_IMPORT_DUPLICATE.ACTIVE,
        entry: { id: seeded['again-active'].id },
      });
      const hidden = await caseRows({
        decisionNumber: '81/QĐ',
        decisionDate: '09/01/2026',
      });
      expect(hidden.rows[0].duplicate).toEqual({
        kind: STAY_IMPORT_DUPLICATE.OUT_OF_REACH,
        choices: [STAY_IMPORT_CHOICE.SKIP],
      });
    });

    it('another date, kind of record or register is not the same decision', async () => {
      const incidents = await incidentRows(
        { decisionNumber: '22/QĐ', decisionDate: '04/03/2026' },
        // The number of an entry of a case.
        { decisionNumber: '71/QĐ-TĐC', decisionDate: '04/04/2026' },
      );
      expect(incidents.rows.map((r) => r.duplicate)).toEqual([null, null]);
      const discontinued = await read(
        await fileWith('Vụ án ĐC', [
          accusedRow({
            decisionNumber: '71/QĐ-TĐC',
            decisionDate: '04/04/2026',
          }),
        ]),
      );
      expect(discontinued.rows[0].duplicate).toBeNull();
      expect(discontinued.totals.duplicates).toBe(0);
    });

    it('a row without a decision number is never a duplicate, of an entry or of a row', async () => {
      await scratch.db.stayEntry.create({
        data: {
          code: `${tag}-no-number`,
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          source: 'MANUAL',
          assignedTeamId: id.T1,
          decisionDate: day('2026-03-03'),
        },
      });
      const { rows } = await incidentRows(
        { decisionNumber: null },
        { decisionNumber: null },
      );
      expect(rows.map((r) => [r.duplicate, r.errors])).toEqual([
        [null, []],
        [null, []],
      ]);
    });

    it('two rows of the same decision in the file: the later one is blocked and names the first', async () => {
      const result = await incidentRows(
        { decisionNumber: '90/QĐ' },
        { decisionNumber: ' 90/qđ ' },
        { decisionNumber: '90/QĐ', decisionDate: '04/03/2026' },
      );
      expect(result.rows.map((r) => r.errors)).toEqual([
        [],
        [
          {
            code: STAY_IMPORT_ISSUE.DUPLICATE_IN_FILE,
            column: 'decisionNumber',
            cell: 'I6',
            otherRow: 5,
          },
        ],
        [],
      ]);
      expect(result.canConfirm).toBe(false);
      expect(result.totals).toMatchObject({ blockedRows: 1, errors: 1 });
    });

    it('V-16: three rows of one case with different accused become one record of three accused', async () => {
      const result = await caseRows(
        { accusedProsecutionDecision: '47\n11/01/2000' },
        { accusedName: 'Trần Văn Cường', accusedBirthYear: 1985 },
        // The decision numbers written with other blanks and case are still the same case.
        {
          accusedName: 'Lê Thị Dung',
          accusedBirthYear: null,
          decisionNumber: ' 12/qđ ',
          prosecutionDecisionNumber: ' 47 ',
        },
        // Another case.
        { prosecutionDecisionNumber: '48', decisionNumber: '13/QĐ' },
      );
      expect(result.rows.map((r) => r.errors)).toEqual([[], [], [], []]);
      expect(result.rows.map((r) => r.warnings.map((w) => w.code))).toEqual([
        [],
        [],
        [],
        [],
      ]);
      expect(result.rows.map((r) => [r.mergedInto, r.mergedRows])).toEqual([
        [null, [6, 7]],
        [5, []],
        [5, []],
        [null, []],
      ]);
      expect(result.rows.map((r) => r.accused?.fullName)).toEqual([
        'Nguyễn Văn Bình',
        'Trần Văn Cường',
        'Lê Thị Dung',
        'Nguyễn Văn Bình',
      ]);
      expect(result.canConfirm).toBe(true);
      expect(result.totals).toMatchObject({ rows: 4, duplicates: 0 });
    });

    it('the case sheet of the discontinuation register merges the same way', async () => {
      const { rows } = await read(
        await fileWith('Vụ án ĐC', [
          accusedRow(),
          accusedRow({ accusedName: 'Trần Văn Cường' }),
        ]),
      );
      expect(rows.map((r) => [r.mergedInto, r.errors])).toEqual([
        [null, []],
        [5, []],
      ]);
    });

    it.each([
      [
        'another prosecution decision number',
        { prosecutionDecisionNumber: '48' },
      ],
      [
        'another prosecution decision date',
        { prosecutionDecisionDate: '12/01/2000' },
      ],
      [
        'the same accused written without accents',
        { accusedName: 'nguyen van  binh' },
      ],
      ['no accused', { accusedName: null, accusedBirthYear: null }],
    ])(
      'rows of one decision that are not one case with different accused are duplicates: %s',
      async (_what, over) => {
        const { rows, canConfirm } = await caseRows(
          {},
          { accusedName: 'Trần Văn Cường', ...over },
        );
        // The second row, unless the case says otherwise, names another accused.
        expect(rows[1].errors).toEqual([
          expect.objectContaining({
            code: STAY_IMPORT_ISSUE.DUPLICATE_IN_FILE,
            otherRow: 5,
          }),
        ]);
        expect(rows[1].mergedInto).toBeNull();
        expect(rows[0].mergedRows).toEqual([]);
        expect(canConfirm).toBe(false);
      },
    );

    it('rows without a prosecution decision are not known to be of one case', async () => {
      const blank = {
        prosecutionDecisionNumber: null,
        prosecutionDecisionDate: null,
      };
      const { rows } = await caseRows(blank, {
        ...blank,
        accusedName: 'Trần Văn Cường',
      });
      expect(rows[1].errors.map((e) => e.code)).toEqual([
        STAY_IMPORT_ISSUE.DUPLICATE_IN_FILE,
      ]);
    });

    it('an accused listed again after others of the case is a duplicate; the same name born another year is not', async () => {
      const { rows } = await caseRows(
        {},
        { accusedBirthYear: 2001 },
        { accusedName: 'Trần Văn Cường' },
        { accusedName: 'TRẦN VĂN CƯỜNG' },
      );
      expect(rows.map((r) => r.mergedInto)).toEqual([null, 5, 5, null]);
      expect(rows[0].mergedRows).toEqual([6, 7]);
      expect(rows.map((r) => r.errors.map((e) => e.code))).toEqual([
        [],
        [],
        [],
        [STAY_IMPORT_ISSUE.DUPLICATE_IN_FILE],
      ]);
    });

    it('a row whose deciding cell cannot be read is only told about that cell', async () => {
      const { rows } = await caseRows(
        {},
        { prosecutionDecisionDate: '31/02/2000' },
        { accusedName: null },
      );
      expect(rows[1].errors.map((e) => e.code)).toEqual([
        CELL_PARSE_ERROR.DATE_NOT_A_DAY,
      ]);
      expect(rows[2].errors.map((e) => e.code)).toEqual([
        STAY_IMPORT_ISSUE.REQUIRED_CELL_EMPTY,
      ]);
      expect(rows.map((r) => r.mergedInto)).toEqual([null, null, null]);
    });

    it('a later row of a case that says something else than the first is warned: the first row is kept', async () => {
      const { rows, canConfirm } = await caseRows(
        { note: null },
        {
          accusedName: 'Trần Văn Cường',
          content: `${tag} nội dung khác`,
          note: 'ghi thêm',
          custodyOfficer: 'Cán bộ đã nghỉ',
        },
        // A cell left empty after the first row says nothing.
        { accusedName: 'Lê Thị Dung', severity: null },
      );
      const differs = (column: ColumnKey): unknown =>
        expect.objectContaining({
          code: STAY_IMPORT_ISSUE.MERGED_CELL_DIFFERS,
          column,
          otherRow: 5,
        });
      const merged = rows[1].warnings.filter(
        (w) => w.code === STAY_IMPORT_ISSUE.MERGED_CELL_DIFFERS,
      );
      expect(merged).toEqual([
        differs('content'),
        differs('custodyOfficer'),
        differs('note'),
      ]);
      expect(rows[2].warnings).toEqual([]);
      expect(rows[0].entry).toMatchObject({
        content: `${tag} nội dung vụ án`,
        note: null,
      });
      expect(canConfirm).toBe(true);
    });

    it('a record of several rows that the register has already is asked about once, on its first row', async () => {
      const result = await caseRows(
        { decisionNumber: '71/QĐ-TĐC', decisionDate: '04/04/2026' },
        {
          decisionNumber: '71/QĐ-TĐC',
          decisionDate: '04/04/2026',
          accusedName: 'Trần Văn Cường',
        },
      );
      expect(result.rows.map((r) => r.duplicate?.kind ?? null)).toEqual([
        STAY_IMPORT_DUPLICATE.ACTIVE,
        null,
      ]);
      expect(result.totals).toMatchObject({ rows: 2, duplicates: 1 });
    });
  });
});
