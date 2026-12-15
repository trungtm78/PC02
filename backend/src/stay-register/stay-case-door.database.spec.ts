import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'node:crypto';
import {
  CapDoToiPham,
  type Case,
  type Prisma,
  type StayEntry,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import { STAY_DIRECTORY_TYPE } from './stay-directory-types';
import { STAY_ERROR } from './stay-register.codes';
import {
  StayRegisterService,
  type CloseForCaseInput,
  type MoveToDiscontinuationInput,
  type OpenForCaseInput,
  type RecordExpiryForCaseInput,
} from './stay-register.service';
import { readStaySettings } from './stay-settings';

/**
 * The register's door for a case (Vụ án): opening and closing its entry (SPEC BR-02, BR-03, BR-04, BR-07, BR-21, BR-34,
 * K-02, K-03; AC-27, AC-30, AC-31), ON REAL POSTGRESQL.
 *
 * Expected values come from the SPEC, not from running the code:
 *   the entry opened from a case is ACTIVE, of source FROM_CASE, with the status AND the investigation phase the case
 *   had before (BR-04), "Lần thứ" = max(the case's counter, its entries in the register) + 1 and the counter never goes
 *   down (BR-07), the accused listed in order;
 *   every legacy column of the case that the legal actions never wrote (as-is H3: number, date, reasons, basis, counter
 *   of the suspension; number and date of the discontinuation; the restoration columns; the limitation date) holds the
 *   value of the entry after each opening and closing (AC-30, BR-21);
 *   the door never writes the case's status: the caller does, in the same transaction (K-03);
 *   a case that already has an ACTIVE entry is refused with the code of that entry (BR-02), and nothing is written;
 *   closing by restoration ends the entry RESTORED, with when it ended and a snapshot of the values it ended with;
 *   discontinuing a suspended case (BR-33, AC-43, L6.4, table 7.2) ends its ACTIVE suspension entry "Chuyển đình chỉ"
 *   (MOVED_TO_DISCONTINUATION) and opens a discontinuation entry that names it (`previousEntryId`, read back from the
 *   suspension entry as `continuedBy`), writes the discontinuation columns of the case, all in one transaction; the
 *   case then has exactly one ACTIVE entry, in the discontinuation register (BR-02, BR-03).
 *
 * The suite owns the counters of the year 2087 of both registers (every decision date here is in 2087, the clock is the
 * last day of that year) and the rows it makes (tagged); it removes just those.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const MIGRATION = path.join(
  __dirname,
  '../../prisma/migrations/20261211100000_stay_register/migration.sql',
);
const CONSTRAINT_MARKER = '-- Rules Prisma cannot express';

const TAG_PREFIX = 'stay-case-door-';
const OWN_YEAR = 2087;
/** The clock of every command: 10:00 on 31 Dec 2087 in Việt Nam. */
// The clock sits on 14/12, the last day of the numbering year the suite owns: from 15/12 a code takes the next
// year (the numbering year of the unit begins on 15 December, owner's order 16/12/2026).
const NOW = new Date('2087-12-14T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const isoDay = (value: Date | null) =>
  value?.toISOString().slice(0, 10) ?? null;

interface Refusal {
  status: number;
  code: string;
  details: Record<string, unknown>[];
}

/** What a refused command was refused with: the HTTP status, the code and the details. */
async function refusal(promise: Promise<unknown>): Promise<Refusal> {
  const error = await promise.then(
    () => {
      throw new Error('expected the command to be refused');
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

run('StayRegisterService.openForCase / closeForCase on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let service: StayRegisterService;
  const tag = `${TAG_PREFIX}${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;

  const actor = () => ({
    id: id.officer,
    ipAddress: '10.0.0.8',
    userAgent: 'jest',
  });

  /** A case of this suite under investigation (initial phase), held by the suite's team, with an investigator. */
  const make = async (over: Partial<Prisma.CaseUncheckedCreateInput> = {}) => {
    n += 1;
    const row = await scratch.db.case.create({
      data: {
        name: `${tag} case ${n}`,
        moTaChiTiet: `${tag} what happened ${n}`,
        assignedTeamId: id.team,
        createdById: id.officer,
        investigatorId: id.investigator,
        caseProvenance: 'DIRECT_DISCOVERY',
        status: 'DANG_DIEU_TRA',
        investigationPhase: 'INITIAL',
        crimeChinhId: id.crime,
        soQuyetDinhKhoiTo: '5/QĐ-KTVA',
        ngayKhoiTo: day('2087-01-15'),
        receiveDate: day('2087-01-10'),
        ngayXayRa: day('2087-01-02'),
        capDoToiPham: 'NGHIEM_TRONG',
        ...over,
      },
    });
    return row;
  };

  const SUSPENSION_DECISION = {
    number: '  21/QĐ-TĐCĐT  ',
    date: day('2087-03-10'),
    reasonCodes: ['CHUA_XAC_DINH_BI_CAN', 'BAT_KHA_KHANG'],
    legalBasisClause: 'Điểm a khoản 1 Điều 229',
    legalBasisContent: 'Chưa xác định được bị can',
  };

  const open = (input: OpenForCaseInput) =>
    scratch.db.$transaction((tx: Prisma.TransactionClient) =>
      service.openForCase(tx, input, actor(), NOW),
    );
  const close = (input: CloseForCaseInput) =>
    scratch.db.$transaction((tx: Prisma.TransactionClient) =>
      service.closeForCase(tx, input, actor(), NOW),
    );
  const move = (input: MoveToDiscontinuationInput) =>
    scratch.db.$transaction((tx: Prisma.TransactionClient) =>
      service.moveToDiscontinuation(tx, input, actor(), NOW),
    );

  const stored = (caseId: string) =>
    scratch.db.case.findUniqueOrThrow({ where: { id: caseId } });
  const entriesOf = (caseId: string) =>
    scratch.db.stayEntry.findMany({
      where: { caseId },
      orderBy: { createdAt: 'asc' },
    });
  const accusedOf = (entryId: string) =>
    scratch.db.stayEntryAccused.findMany({
      where: { entryId },
      orderBy: { position: 'asc' },
    });

  /** Everything an opening or closing of `caseId` could write, to show that a refused one wrote nothing. */
  const footprint = async (caseId: string) => {
    const entries = await entriesOf(caseId);
    return {
      record: await stored(caseId),
      entries,
      accused: await scratch.db.stayEntryAccused.count({
        where: { entryId: { in: entries.map((e) => e.id) } },
      }),
      changes: await scratch.db.stayEntryChange.count({
        where: { entryId: { in: entries.map((e) => e.id) } },
      }),
      audits: await scratch.db.auditLog.count({
        where: { userId: id.officer },
      }),
    };
  };

  /** The legacy suspension columns of a case against its entry (AC-30). */
  const expectSuspensionColumnsOf = (record: Case, entry: StayEntry) => {
    expect({
      soQuyetDinhTamDinhChi: record.soQuyetDinhTamDinhChi,
      ngayTamDinhChi: isoDay(record.ngayTamDinhChi),
      lyDoTamDinhChiVuAn: record.lyDoTamDinhChiVuAn,
      canCuTamDinhChiVuAn: record.canCuTamDinhChiVuAn,
      soLanTamDinhChi: record.soLanTamDinhChi,
      ngayHetThoiHieu: isoDay(record.ngayHetThoiHieu),
    }).toEqual({
      soQuyetDinhTamDinhChi: entry.decisionNumber,
      ngayTamDinhChi: isoDay(entry.decisionDate),
      lyDoTamDinhChiVuAn: entry.reasonCodes,
      canCuTamDinhChiVuAn: `${entry.legalBasisClause}: ${entry.legalBasisContent}`,
      soLanTamDinhChi: entry.sequenceNo,
      ngayHetThoiHieu: isoDay(entry.limitationEndsOn),
    });
  };

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db, pg } = scratch;
    // `prisma db push` cannot create the partial unique indexes and CHECKs: the real migration's section adds them.
    const migrationSql = fs.readFileSync(MIGRATION, 'utf-8');
    expect(migrationSql).toContain(CONSTRAINT_MARKER);
    await pg.query(migrationSql.slice(migrationSql.indexOf(CONSTRAINT_MARKER)));

    const role = await db.role.create({ data: { name: `${tag}-officer` } });
    for (const who of ['officer', 'investigator', 'otherOfficer']) {
      id[who] = (
        await db.user.create({
          data: {
            username: `${tag}-${who}`,
            passwordHash: 'x',
            roleId: role.id,
          },
        })
      ).id;
    }
    id.team = (
      await db.team.create({ data: { code: `${tag}-T`, name: `${tag} Tổ` } })
    ).id;
    id.otherTeam = (
      await db.team.create({ data: { code: `${tag}-U`, name: `${tag} Tổ 2` } })
    ).id;
    // A refusal names the entry that holds a record's place only to a person who may READ it (BR-18): the officer of
    // this suite reads the registers and the records, within the team that holds them.
    await db.userTeam.create({
      data: { userId: id.officer, teamId: id.team },
    });
    for (const [action, subject] of [
      ['read', 'SuspensionEntry'],
      ['read', 'DiscontinuationEntry'],
      ['read', 'Case'],
      ['read', 'Incident'],
    ])
      await db.rolePermission.create({
        data: {
          roleId: role.id,
          permissionId: (
            await db.permission.upsert({
              where: { action_subject: { action, subject } },
              update: {},
              create: { action, subject },
            })
          ).id,
        },
      });
    id.crime = (
      await db.crime.create({
        data: {
          code: `${tag}-C`,
          name: `${tag} crime`,
          articleNo: 998,
          chapter: 'XIV',
        },
      })
    ).id;
    id.prosecutedCrime = (
      await db.crime.create({
        data: {
          code: `${tag}-K`,
          name: `${tag} crime at prosecution`,
          articleNo: 997,
          chapter: 'XIV',
        },
      })
    ).id;
    id.fileStatus = (
      await db.directory.create({
        data: {
          type: STAY_DIRECTORY_TYPE.FILE_STATUS,
          code: `${tag}-KD`,
          name: `${tag} Kiểm diện`,
        },
      })
    ).id;
    id.retiredFileStatus = (
      await db.directory.create({
        data: {
          type: STAY_DIRECTORY_TYPE.FILE_STATUS,
          code: `${tag}-OLD`,
          name: `${tag} retired`,
          isActive: false,
        },
      })
    ).id;
    const audit = new AuditService(db as never);
    service = new StayRegisterService(
      audit,
      new DeadlineRulesService(db as never, audit, {} as never),
      new RecordDeadlineWriter(db as never, {} as never),
      db as never,
    );
  });

  afterAll(async () => {
    const { db, pg } = scratch;
    try {
      const mine = (
        await db.case.findMany({
          where: { name: { startsWith: tag } },
          select: { id: true },
        })
      ).map((m) => m.id);
      const entries = (
        await db.stayEntry.findMany({
          where: { caseId: { in: mine } },
          select: { id: true },
        })
      ).map((e) => e.id);
      await db.auditLog.deleteMany({
        where: {
          OR: [
            { userId: { in: [id.officer, id.investigator, id.otherOfficer] } },
            { subjectId: { in: [...mine, ...entries] } },
          ],
        },
      });
      // Accused and changes go with their entry (cascade). An entry that continues another goes first: the link is
      // Restrict, checked row by row.
      await db.stayEntry.deleteMany({
        where: { id: { in: entries }, previousEntryId: { not: null } },
      });
      await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
      await db.subject.deleteMany({ where: { caseId: { in: mine } } });
      await db.case.deleteMany({ where: { id: { in: mine } } });
      await db.caseFieldDefinitionVersion.deleteMany({
        where: { code: { startsWith: tag } },
      });
      await db.directory.deleteMany({ where: { code: { startsWith: tag } } });
      await db.crime.deleteMany({ where: { code: { startsWith: tag } } });
      await db.userTeam.deleteMany({
        where: { team: { code: { startsWith: tag } } },
      });
      await db.rolePermission.deleteMany({
        where: { role: { name: { startsWith: tag } } },
      });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      await pg.query(`DELETE FROM stay_code_counters WHERE year = $1`, [
        OWN_YEAR,
      ]);
    } finally {
      await scratch.close();
    }
  });

  describe('opening a suspension entry (AC-27, BR-04, BR-07)', () => {
    it('opens one ACTIVE entry of source FROM_CASE with the status and phase before, "Lần thứ" 1, the accused in order, and leaves the status to the caller', async () => {
      const record = await make({ toiDanhChinhKhoiToId: id.prosecutedCrime });
      const subject = await scratch.db.subject.create({
        data: { fullName: `${tag} Nguyễn Văn A`, caseId: record.id },
      });
      const result = await open({
        register: 'SUSPENSION',
        caseRecord: record,
        decision: SUSPENSION_DECISION,
        accused: [
          {
            fullName: '  Nguyễn Văn A  ',
            birthYear: 1990,
            prosecutionDecisionNumber: '7/QĐ-KTBC',
            prosecutionDecisionDate: day('2087-02-01'),
            stayDecisionNumber: '22/QĐ-TĐCBC',
            stayDecisionDate: day('2087-03-10'),
            subjectId: subject.id,
          },
          { fullName: 'Trần Thị B' },
        ],
      });

      expect(result.created).toBe(true);
      const entries = await entriesOf(record.id);
      expect(entries).toHaveLength(1);
      const [entry] = entries;
      expect(entry.id).toBe(result.entry.id);
      expect(entry.code).toMatch(new RegExp(`^TDC-${OWN_YEAR}-\\d{5}$`));
      expect(entry).toMatchObject({
        register: 'SUSPENSION',
        recordKind: 'CASE',
        source: 'FROM_CASE',
        status: 'ACTIVE',
        previousStatus: 'DANG_DIEU_TRA',
        previousInvestigationPhase: 'INITIAL',
        sequenceNo: 1,
        decisionNumber: '21/QĐ-TĐCĐT',
        reasonCodes: ['CHUA_XAC_DINH_BI_CAN', 'BAT_KHA_KHANG'],
        legalBasisClause: 'Điểm a khoản 1 Điều 229',
        legalBasisContent: 'Chưa xác định được bị can',
        // The crime at prosecution is the case's crime once it was prosecuted.
        crimeId: id.prosecutedCrime,
        content: `${tag} what happened ${n}`,
        prosecutionDecisionNumber: '5/QĐ-KTVA',
        severity: 'NGHIEM_TRONG',
        // Custody: the team holding the case, the investigator, when not chosen.
        assignedTeamId: id.team,
        custodyOfficerId: id.investigator,
        everLinked: true,
        missingInfo: false,
        missingDecision: false,
        officerUnassigned: false,
        endedAt: null,
      });
      expect(isoDay(entry.decisionDate)).toBe('2087-03-10');
      expect(isoDay(entry.prosecutionDecisionDate)).toBe('2087-01-15');
      expect(isoDay(entry.receivedOn)).toBe('2087-01-10');
      expect(isoDay(entry.occurredOn)).toBe('2087-01-02');

      const accused = await accusedOf(entry.id);
      expect(
        accused.map((a) => ({
          position: a.position,
          fullName: a.fullName,
          birthYear: a.birthYear,
          prosecutionDecisionNumber: a.prosecutionDecisionNumber,
          prosecutionDecisionDate: isoDay(a.prosecutionDecisionDate),
          stayDecisionNumber: a.stayDecisionNumber,
          stayDecisionDate: isoDay(a.stayDecisionDate),
          subjectId: a.subjectId,
        })),
      ).toEqual([
        {
          position: 1,
          fullName: 'Nguyễn Văn A',
          birthYear: 1990,
          prosecutionDecisionNumber: '7/QĐ-KTBC',
          prosecutionDecisionDate: '2087-02-01',
          stayDecisionNumber: '22/QĐ-TĐCBC',
          stayDecisionDate: '2087-03-10',
          subjectId: subject.id,
        },
        {
          position: 2,
          fullName: 'Trần Thị B',
          birthYear: null,
          prosecutionDecisionNumber: null,
          prosecutionDecisionDate: null,
          stayDecisionNumber: null,
          stayDecisionDate: null,
          subjectId: null,
        },
      ]);

      const after = await stored(record.id);
      // K-03: the door does not move the case; the caller does, in the same transaction.
      expect(after.status).toBe('DANG_DIEU_TRA');
      expect(after.investigationPhase).toBe('INITIAL');
      expectSuspensionColumnsOf(after, entry);

      const changes = await scratch.db.stayEntryChange.findMany({
        where: { entryId: entry.id },
      });
      expect(changes).toEqual([
        expect.objectContaining({
          kind: 'CREATE',
          changedById: id.officer,
          newValue: {
            source: 'FROM_CASE',
            sequenceNo: 1,
            previousStatus: 'DANG_DIEU_TRA',
            previousInvestigationPhase: 'INITIAL',
          },
        }),
      ]);
      const audits = await scratch.db.auditLog.findMany({
        where: { subjectId: entry.id },
      });
      expect(audits).toEqual([
        expect.objectContaining({
          action: 'STAY_ENTRY_CREATED',
          subject: 'SuspensionEntry',
          userId: id.officer,
          ipAddress: '10.0.0.8',
        }),
      ]);
      // BR-24: metadata only, never the content of the case.
      expect(JSON.stringify(audits[0].metadata)).not.toContain('what happened');
      expect(audits[0].metadata).toMatchObject({
        code: entry.code,
        caseId: record.id,
        sequenceNo: 1,
        accusedCount: 2,
      });
    });

    it('the limitation is computed by the rule from the classification and the day of the offence, and the case holds the same date (BR-08, AC-30)', async () => {
      const record = await make({ ngayHetThoiHieu: day('2099-09-09') });
      const { limitationYears } = await readStaySettings(scratch.db as never);
      const result = await open({
        register: 'SUSPENSION',
        caseRecord: record,
        decision: SUSPENSION_DECISION,
      });
      const years = limitationYears.NGHIEM_TRONG;
      expect(isoDay(result.entry.limitationEndsOn)).toBe(
        `${2087 + years}-01-02`,
      );
      expect(result.entry.limitationMode).toBe('BY_OCCURRENCE');
      expect(isoDay((await stored(record.id)).ngayHetThoiHieu)).toBe(
        `${2087 + years}-01-02`,
      );
      // The date typed on the case before is handed back for the dialog to suggest.
      expect(isoDay(result.recordLimitationBefore ?? null)).toBe('2099-09-09');
      // ...and kept with the entry's creation, so that it is not lost once the dialog is gone.
      const changes = await scratch.db.stayEntryChange.findMany({
        where: { entryId: result.entry.id },
      });
      expect(changes.map((c) => [c.kind, c.oldValue])).toEqual([
        ['CREATE', { recordLimitationEndsOn: '2099-09-09' }],
      ]);
    });

    it('the register cells chosen win over the case, and the shared ones (classification, day of the offence) are written on the case too (BR-34)', async () => {
      const record = await make();
      const { limitationYears } = await readStaySettings(scratch.db as never);
      const { entry } = await open({
        register: 'SUSPENSION',
        caseRecord: record,
        decision: SUSPENSION_DECISION,
        registerFields: {
          severity: 'RAT_NGHIEM_TRONG',
          occurredOn: day('2086-02-28'),
          assignedTeamId: id.otherTeam,
          custodyOfficerId: id.otherOfficer,
          fileStatusId: id.fileStatus,
        },
      });
      expect(entry).toMatchObject({
        severity: 'RAT_NGHIEM_TRONG',
        assignedTeamId: id.otherTeam,
        custodyOfficerId: id.otherOfficer,
        fileStatusId: id.fileStatus,
      });
      expect(isoDay(entry.occurredOn)).toBe('2086-02-28');
      const after = await stored(record.id);
      expect(after.capDoToiPham).toBe('RAT_NGHIEM_TRONG');
      expect(isoDay(after.ngayXayRa)).toBe('2086-02-28');
      // The team and the investigator of the case are the case's: the register's custody does not move them.
      expect(after.assignedTeamId).toBe(id.team);
      expect(after.investigatorId).toBe(id.investigator);
      expect(isoDay(entry.limitationEndsOn)).toBe(
        `${2086 + limitationYears.RAT_NGHIEM_TRONG}-02-28`,
      );
      expectSuspensionColumnsOf(after, entry);
    });

    it('"Lần thứ" is one more than the greater of the case\'s counter and its entries, and the counter never goes down (BR-07)', async () => {
      const counted = await make({ soLanTamDinhChi: 2 });
      const { entry } = await open({
        register: 'SUSPENSION',
        caseRecord: counted,
        decision: SUSPENSION_DECISION,
      });
      expect(entry.sequenceNo).toBe(3);
      expect((await stored(counted.id)).soLanTamDinhChi).toBe(3);
    });

    it('suspended again after a restoration: a new entry "Lần thứ 2", the old one unchanged, the counter 2 (AC-31)', async () => {
      const record = await make();
      const first = await open({
        register: 'SUSPENSION',
        caseRecord: record,
        decision: SUSPENSION_DECISION,
      });
      await close({
        register: 'SUSPENSION',
        caseId: record.id,
        outcome: 'RESTORED',
        decision: {
          number: '30/QĐ-PHĐT',
          date: day('2087-05-01'),
          basis: 'Điều 235',
        },
      });
      const ended = await scratch.db.stayEntry.findUniqueOrThrow({
        where: { id: first.entry.id },
      });
      const again = await open({
        register: 'SUSPENSION',
        caseRecord: {
          ...(await stored(record.id)),
          status: 'DANG_DIEU_TRA',
          investigationPhase: 'RESTORED',
        },
        decision: {
          ...SUSPENSION_DECISION,
          number: '40/QĐ-TĐCĐT',
          date: day('2087-06-01'),
        },
      });
      expect(again.entry.sequenceNo).toBe(2);
      expect(again.entry.previousInvestigationPhase).toBe('RESTORED');
      expect(
        await scratch.db.stayEntry.findUniqueOrThrow({
          where: { id: first.entry.id },
        }),
      ).toEqual(ended);
      const after = await stored(record.id);
      expect(after.soLanTamDinhChi).toBe(2);
      expectSuspensionColumnsOf(after, again.entry);
    });

    it('an opening without a decision is saved however incomplete and flagged (BR-27)', async () => {
      const record = await make({ investigatorId: null });
      const { entry } = await open({
        register: 'SUSPENSION',
        caseRecord: record,
        decision: {},
      });
      expect(entry).toMatchObject({
        decisionNumber: null,
        decisionDate: null,
        missingInfo: true,
        missingDecision: true,
        officerUnassigned: true,
        custodyOfficerId: null,
      });
      expect(entry.code).toMatch(new RegExp(`^TDC-${OWN_YEAR}-\\d{5}$`));
      const after = await stored(record.id);
      expect(after.soQuyetDinhTamDinhChi).toBeNull();
      expect(after.ngayTamDinhChi).toBeNull();
      expect(after.canCuTamDinhChiVuAn).toBeNull();
      expect(after.soLanTamDinhChi).toBe(1);
    });
  });

  // BR-18: a field the case restricts is masked when the register is READ (`stay-case-mask.database.spec.ts`), not
  // left out when it is written: who may read it on the case screen reads it in the register too.
  it('stores the words of a case whole, also those its field definition restricts', async () => {
    n += 1;
    const definition = await scratch.db.caseFieldDefinitionVersion.create({
      data: {
        code: `${tag}-def${n}`,
        status: 'PUBLISHED',
        publishedAt: new Date(),
        authorId: id.officer,
        contentHash: `${tag}-def${n}`,
        definition: {
          fields: [],
          fieldPolicies: ['description', 'name'].map((key) => ({
            key,
            sensitivity: 'RESTRICTED',
          })),
        },
      },
    });
    const record = await make({ fieldDefinitionVersionId: definition.id });
    const { entry } = await open({
      register: 'SUSPENSION',
      caseRecord: record,
      decision: SUSPENSION_DECISION,
    });
    expect([entry.content, entry.missingInfo]).toEqual([
      record.moTaChiTiet ?? record.name,
      false,
    ]);
  });

  describe('opening a discontinuation entry (AC-27, AC-30)', () => {
    it('opens a DC entry with the status and phase before and writes the discontinuation columns, leaving the suspension ones alone', async () => {
      const record = await make({
        investigationPhase: 'REINVESTIGATION',
        soQuyetDinhTamDinhChi: 'old/QĐ',
        soLanTamDinhChi: 1,
      });
      const { entry } = await open({
        register: 'DISCONTINUATION',
        caseRecord: record,
        decision: {
          number: '50/QĐ-ĐCĐT',
          date: day('2087-04-04'),
          legalBasisClause: 'Khoản 1 Điều 230',
        },
      });
      expect(entry.code).toMatch(new RegExp(`^DC-${OWN_YEAR}-\\d{5}$`));
      expect(entry).toMatchObject({
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
        source: 'FROM_CASE',
        status: 'ACTIVE',
        previousStatus: 'DANG_DIEU_TRA',
        previousInvestigationPhase: 'REINVESTIGATION',
        sequenceNo: 1,
        decisionNumber: '50/QĐ-ĐCĐT',
      });
      const after = await stored(record.id);
      expect({
        soQDDinhChiVuAn: after.soQDDinhChiVuAn,
        ngayDinhChiVuAn: isoDay(after.ngayDinhChiVuAn),
        ngayHetThoiHieu: isoDay(after.ngayHetThoiHieu),
      }).toEqual({
        soQDDinhChiVuAn: entry.decisionNumber,
        ngayDinhChiVuAn: isoDay(entry.decisionDate),
        ngayHetThoiHieu: isoDay(entry.limitationEndsOn),
      });
      expect(after.status).toBe('DANG_DIEU_TRA');
      expect(after.soQuyetDinhTamDinhChi).toBe('old/QĐ');
      expect(after.soLanTamDinhChi).toBe(1);
    });
  });

  describe('refusals write nothing', () => {
    it('a second ACTIVE entry in the same register is refused with the code of the entry that holds the place (BR-02)', async () => {
      const record = await make();
      const { entry } = await open({
        register: 'SUSPENSION',
        caseRecord: record,
        decision: SUSPENSION_DECISION,
      });
      const before = await footprint(record.id);
      const refused = await refusal(
        open({
          register: 'SUSPENSION',
          caseRecord: record,
          decision: { ...SUSPENSION_DECISION, number: '99/QĐ' },
        }),
      );
      expect(refused).toEqual({
        status: 409,
        code: STAY_ERROR.RECORD_ALREADY_IN_REGISTER,
        details: [{ entryId: entry.id, code: entry.code }],
      });
      expect(await footprint(record.id)).toEqual(before);
    });

    it('a case with an ACTIVE suspension entry cannot get a discontinuation entry beside it (BR-03: one of the two)', async () => {
      const record = await make();
      const { entry } = await open({
        register: 'SUSPENSION',
        caseRecord: record,
        decision: SUSPENSION_DECISION,
      });
      const before = await footprint(record.id);
      const refused = await refusal(
        open({
          register: 'DISCONTINUATION',
          caseRecord: record,
          decision: { number: '51/QĐ-ĐCĐT', date: day('2087-04-04') },
        }),
      );
      expect(refused.code).toBe(STAY_ERROR.RECORD_ALREADY_IN_REGISTER);
      expect(refused.details).toEqual([
        { entryId: entry.id, code: entry.code },
      ]);
      expect(await footprint(record.id)).toEqual(before);
    });

    it('a deleted or missing case is refused as not found', async () => {
      const record = await make({
        deletedAt: new Date('2087-01-20T00:00:00Z'),
      });
      const refused = await refusal(
        open({
          register: 'SUSPENSION',
          caseRecord: record,
          decision: SUSPENSION_DECISION,
        }),
      );
      expect(refused).toMatchObject({
        status: 404,
        code: STAY_ERROR.RECORD_NOT_FOUND,
        details: [{ recordKind: 'CASE' }],
      });
      expect(await entriesOf(record.id)).toEqual([]);
    });

    it.each([
      [
        'an unknown team',
        { registerFields: { assignedTeamId: 'no-such-team' } },
        'assignedTeamId',
      ],
      [
        'an unknown officer',
        { registerFields: { custodyOfficerId: 'no-such-user' } },
        'custodyOfficerId',
      ],
      [
        'a retired file status',
        { registerFields: { fileStatusId: 'RETIRED' } },
        'fileStatusId',
      ],
      [
        'a reason outside the catalogue of a case',
        {
          decision: {
            ...SUSPENSION_DECISION,
            reasonCodes: ['CHUA_CO_KET_QUA_TUONG_TRO', 'NO_SUCH_REASON'],
          },
        },
        'reasonCodes',
      ],
      [
        'an accused naming a subject of another case',
        { accused: [{ fullName: 'X', subjectId: 'FOREIGN' }] },
        'subjectId',
      ],
    ])(
      '%s is refused naming the cell, and nothing is written',
      async (_label, over, field) => {
        const record = await make();
        const other = await make();
        const foreign = await scratch.db.subject.create({
          data: { fullName: `${tag} foreign`, caseId: other.id },
        });
        const resolved = JSON.parse(
          JSON.stringify(over)
            .replace('RETIRED', id.retiredFileStatus)
            .replace('FOREIGN', foreign.id),
        ) as Partial<OpenForCaseInput>;
        const before = await footprint(record.id);
        const refused = await refusal(
          open({
            register: 'SUSPENSION',
            caseRecord: record,
            decision: SUSPENSION_DECISION,
            ...resolved,
          }),
        );
        expect(refused).toMatchObject({
          status: 400,
          code: STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN,
          details: [{ field }],
        });
        expect(await footprint(record.id)).toEqual(before);
      },
    );

    it('an accused without a name, or born outside 1900 to this year, is refused', async () => {
      const record = await make();
      const before = await footprint(record.id);
      expect(
        await refusal(
          open({
            register: 'SUSPENSION',
            caseRecord: record,
            decision: SUSPENSION_DECISION,
            accused: [{ fullName: 'A' }, { fullName: '   ' }],
          }),
        ),
      ).toMatchObject({
        code: STAY_ERROR.REQUIRED_FIELD_MISSING,
        details: [{ field: 'fullName' }],
      });
      expect(
        await refusal(
          open({
            register: 'SUSPENSION',
            caseRecord: record,
            decision: SUSPENSION_DECISION,
            accused: [{ fullName: 'A', birthYear: 2088 }],
          }),
        ),
      ).toMatchObject({
        code: STAY_ERROR.BIRTH_YEAR_OUT_OF_RANGE,
        details: [{ field: 'birthYear', position: 1 }],
      });
      expect(await footprint(record.id)).toEqual(before);
    });

    it('a decision dated after today, or a day of the offence after the receipt, is refused', async () => {
      const record = await make();
      const before = await footprint(record.id);
      expect(
        (
          await refusal(
            open({
              register: 'SUSPENSION',
              caseRecord: record,
              decision: { ...SUSPENSION_DECISION, date: day('2088-01-01') },
            }),
          )
        ).code,
      ).toBe(STAY_ERROR.DECISION_DATE_IN_FUTURE);
      expect(
        (
          await refusal(
            open({
              register: 'SUSPENSION',
              caseRecord: record,
              decision: SUSPENSION_DECISION,
              registerFields: { occurredOn: day('2087-01-11') },
            }),
          )
        ).code,
      ).toBe(STAY_ERROR.OCCURRED_AFTER_RECEIPT);
      expect(await footprint(record.id)).toEqual(before);
    });
  });

  describe('the request key', () => {
    it('the same key twice gives back the same entry and writes nothing more; a key of another case is refused', async () => {
      const record = await make();
      const key = `${tag}-key-1`;
      const first = await open({
        register: 'SUSPENSION',
        caseRecord: record,
        decision: SUSPENSION_DECISION,
        requestKey: key,
      });
      const before = await footprint(record.id);
      const again = await open({
        register: 'SUSPENSION',
        caseRecord: record,
        decision: SUSPENSION_DECISION,
        requestKey: key,
      });
      expect(again).toEqual({ entry: first.entry, created: false });
      expect(await footprint(record.id)).toEqual(before);

      const other = await make();
      expect(
        (
          await refusal(
            open({
              register: 'SUSPENSION',
              caseRecord: other,
              decision: SUSPENSION_DECISION,
              requestKey: key,
            }),
          )
        ).code,
      ).toBe(STAY_ERROR.REQUEST_KEY_REUSED);
      expect(await entriesOf(other.id)).toEqual([]);
    });
  });

  describe('closing by restoration (AC-30, BR-05)', () => {
    const RESTORE = {
      number: '  30/QĐ-PHĐT ',
      date: day('2087-05-01'),
      basis: 'Điều 235 BLTTHS',
      result: 'DANG_DIEU_TRA_XAC_MINH' as const,
    };

    it('ends the entry RESTORED with the decision, when it ended and the values it ended with, and writes the restoration columns of the case', async () => {
      const record = await make();
      const { entry: opened } = await open({
        register: 'SUSPENSION',
        caseRecord: record,
        decision: SUSPENSION_DECISION,
      });
      const before = await stored(record.id);
      const { entry } = await close({
        register: 'SUSPENSION',
        caseId: record.id,
        outcome: 'RESTORED',
        decision: RESTORE,
      });
      expect(entry).toMatchObject({
        id: opened.id,
        status: 'RESTORED',
        restoreDecisionNumber: '30/QĐ-PHĐT',
        restoreBasis: 'Điều 235 BLTTHS',
        restoreResult: 'DANG_DIEU_TRA_XAC_MINH',
        endedAt: NOW,
      });
      expect(isoDay(entry.restoreDecisionDate)).toBe('2087-05-01');
      expect(entry.endSnapshot).toEqual({
        status: 'ACTIVE',
        sequenceNo: opened.sequenceNo,
        severity: opened.severity,
        occurredOn: isoDay(opened.occurredOn),
        receivedOn: isoDay(opened.receivedOn),
        limitationEndsOn: isoDay(opened.limitationEndsOn),
        limitationMode: opened.limitationMode,
        assignedTeamId: opened.assignedTeamId,
        custodyOfficerId: opened.custodyOfficerId,
      });

      const after = await stored(record.id);
      expect({
        soQuyetDinhPhucHoi: after.soQuyetDinhPhucHoi,
        ngayPhucHoi: isoDay(after.ngayPhucHoi),
        canCuPhucHoiVuAn: after.canCuPhucHoiVuAn,
        ketQuaPhucHoiVuAn: after.ketQuaPhucHoiVuAn,
      }).toEqual({
        soQuyetDinhPhucHoi: entry.restoreDecisionNumber,
        ngayPhucHoi: isoDay(entry.restoreDecisionDate),
        canCuPhucHoiVuAn: entry.restoreBasis,
        ketQuaPhucHoiVuAn: entry.restoreResult,
      });
      // The caller moves the case back to Đang điều tra; the suspension columns stay as the history of the decision.
      expect(after.status).toBe(before.status);
      expect(after.soQuyetDinhTamDinhChi).toBe(before.soQuyetDinhTamDinhChi);
      expect(after.soLanTamDinhChi).toBe(before.soLanTamDinhChi);

      expect(
        await scratch.db.stayEntryChange.findMany({
          where: { entryId: entry.id, kind: 'RESTORE' },
        }),
      ).toEqual([
        expect.objectContaining({
          oldValue: { status: 'ACTIVE' },
          newValue: { status: 'RESTORED' },
          changedById: id.officer,
        }),
      ]);
      expect(
        await scratch.db.auditLog.findMany({
          where: { subjectId: entry.id, action: 'STAY_ENTRY_RESTORED' },
        }),
      ).toEqual([
        expect.objectContaining({
          subject: 'SuspensionEntry',
          metadata: {
            code: entry.code,
            caseId: record.id,
            register: 'SUSPENSION',
          },
        }),
      ]);
    });

    it('closes the ACTIVE discontinuation entry of a case restored from Đình chỉ', async () => {
      const record = await make();
      await open({
        register: 'DISCONTINUATION',
        caseRecord: record,
        decision: { number: '52/QĐ-ĐCĐT', date: day('2087-04-04') },
      });
      const { entry } = await close({
        register: 'DISCONTINUATION',
        caseId: record.id,
        outcome: 'RESTORED',
        decision: RESTORE,
      });
      expect(entry).toMatchObject({
        register: 'DISCONTINUATION',
        status: 'RESTORED',
      });
      expect((await stored(record.id)).soQuyetDinhPhucHoi).toBe('30/QĐ-PHĐT');
    });

    it('refuses, writing nothing: no ACTIVE entry in that register, a missing number/date/basis, a date before the suspension or after today', async () => {
      const record = await make();
      expect(
        await refusal(
          close({
            register: 'SUSPENSION',
            caseId: record.id,
            outcome: 'RESTORED',
            decision: RESTORE,
          }),
        ),
      ).toMatchObject({
        status: 409,
        code: STAY_ERROR.RECORD_NOT_IN_REGISTER,
        details: [{ recordKind: 'CASE' }],
      });
      await open({
        register: 'SUSPENSION',
        caseRecord: record,
        decision: SUSPENSION_DECISION,
      });
      const before = await footprint(record.id);
      expect(
        await refusal(
          close({
            register: 'DISCONTINUATION',
            caseId: record.id,
            outcome: 'RESTORED',
            decision: RESTORE,
          }),
        ),
      ).toMatchObject({ code: STAY_ERROR.RECORD_NOT_IN_REGISTER });
      expect(
        await refusal(
          close({
            register: 'SUSPENSION',
            caseId: record.id,
            outcome: 'RESTORED',
            decision: { result: null },
          }),
        ),
      ).toMatchObject({
        code: STAY_ERROR.REQUIRED_FIELD_MISSING,
        details: [
          { field: 'restoreDecisionNumber' },
          { field: 'restoreDecisionDate' },
          { field: 'restoreBasis' },
        ],
      });
      expect(
        (
          await refusal(
            close({
              register: 'SUSPENSION',
              caseId: record.id,
              outcome: 'RESTORED',
              decision: { ...RESTORE, date: day('2087-03-09') },
            }),
          )
        ).code,
      ).toBe(STAY_ERROR.RESTORE_DATE_BEFORE_DECISION);
      expect(
        (
          await refusal(
            close({
              register: 'SUSPENSION',
              caseId: record.id,
              outcome: 'RESTORED',
              decision: { ...RESTORE, date: day('2088-01-01') },
            }),
          )
        ).code,
      ).toBe(STAY_ERROR.DECISION_DATE_IN_FUTURE);
      expect(await footprint(record.id)).toEqual(before);
    });
  });

  describe('discontinuing a suspended case moves its entry to the discontinuation register (AC-43, BR-33, L6.4)', () => {
    const DISCONTINUATION_DECISION = {
      number: ' 60/QĐ-ĐCĐT ',
      date: day('2087-09-09'),
      legalBasisClause: 'Điểm a khoản 1 Điều 230',
      legalBasisContent: 'Hết thời hiệu truy cứu trách nhiệm hình sự',
    };

    /** A case suspended through the door, then moved to Tạm đình chỉ by the caller, as the legal action does. */
    const suspended = async (
      opening: Partial<OpenForCaseInput> = {},
      given?: Case,
    ) => {
      const made = given ?? (await make());
      const { entry } = await open({
        register: 'SUSPENSION',
        caseRecord: made,
        decision: SUSPENSION_DECISION,
        ...opening,
      });
      const record = await scratch.db.case.update({
        where: { id: made.id },
        data: { status: 'TAM_DINH_CHI', investigationPhase: null },
      });
      return { record, suspension: entry };
    };
    const entryOf = (entryId: string) =>
      scratch.db.stayEntry.findUniqueOrThrow({
        where: { id: entryId },
        include: {
          previousEntry: { select: { id: true } },
          continuedBy: { select: { id: true } },
        },
      });
    const activeOf = async (caseId: string) =>
      (await entriesOf(caseId))
        .filter((e) => e.status === 'ACTIVE')
        .map((e) => e.id);

    it('a suspension entry that keeps no unit nor officer (a legacy load) leaves the case defaults on the discontinuation entry', async () => {
      const { record, suspension } = await suspended();
      await scratch.db.stayEntry.update({
        where: { id: suspension.id },
        data: { assignedTeamId: null, custodyOfficerId: null },
      });
      const result = await move({
        caseRecord: record,
        decision: DISCONTINUATION_DECISION,
      });
      expect(await entryOf(result.entry.id)).toMatchObject({
        assignedTeamId: id.team,
        custodyOfficerId: id.investigator,
      });
    });

    // A decision cannot discontinue what had not been suspended yet: the door refuses it for every caller (the dialog,
    // the legal actions, at submission and at execution). The same day is allowed, as for a restoration.
    it('refuses a discontinuation dated before the suspension decision and writes nothing; the same day is taken', async () => {
      const { record, suspension } = await suspended();
      const before = await footprint(record.id);
      const refused = await refusal(
        move({
          caseRecord: record,
          decision: { ...DISCONTINUATION_DECISION, date: day('2087-03-09') },
        }),
      );
      expect(refused).toEqual({
        status: 400,
        code: STAY_ERROR.DISCONTINUE_DATE_BEFORE_SUSPENSION,
        details: [{ field: 'decisionDate' }],
      });
      expect(await footprint(record.id)).toEqual(before);

      await move({
        caseRecord: record,
        decision: { ...DISCONTINUATION_DECISION, date: day('2087-03-10') },
      });
      expect((await entryOf(suspension.id)).status).toBe(
        'MOVED_TO_DISCONTINUATION',
      );
    });

    // Suspended before the register existed: no entry, the day of the suspension is the case's own column.
    it('refuses it too for a case suspended before the register existed, by the day the case holds', async () => {
      const record = await make({
        status: 'TAM_DINH_CHI',
        investigationPhase: null,
        ngayTamDinhChi: day('2087-03-10'),
      });
      const refused = await refusal(
        open({
          register: 'DISCONTINUATION',
          caseRecord: record,
          decision: { ...DISCONTINUATION_DECISION, date: day('2087-03-09') },
        }),
      );
      expect(refused.code).toBe(STAY_ERROR.DISCONTINUE_DATE_BEFORE_SUSPENSION);
      expect(await entriesOf(record.id)).toEqual([]);
    });

    it('ends the suspension entry MOVED_TO_DISCONTINUATION and opens a discontinuation entry naming it, both ways, and writes the discontinuation columns of the case', async () => {
      const made = await make();
      const subject = await scratch.db.subject.create({
        data: { fullName: `${tag} Lê Văn C`, caseId: made.id },
      });
      const { record, suspension } = await suspended(
        {
          registerFields: {
            assignedTeamId: id.otherTeam,
            custodyOfficerId: id.otherOfficer,
            fileStatusId: id.fileStatus,
          },
          accused: [
            {
              fullName: 'Lê Văn C',
              birthYear: 1985,
              prosecutionDecisionNumber: '7/QĐ-KTBC',
              prosecutionDecisionDate: day('2087-02-01'),
              stayDecisionNumber: '22/QĐ-TĐCBC',
              stayDecisionDate: day('2087-03-10'),
              subjectId: subject.id,
            },
            { fullName: 'Phạm Thị D' },
          ],
        },
        made,
      );

      const result = await move({
        caseRecord: record,
        decision: DISCONTINUATION_DECISION,
      });

      expect(result.created).toBe(true);
      const closed = await entryOf(suspension.id);
      const opened = await entryOf(result.entry.id);
      expect(result.closed.id).toBe(suspension.id);

      // The suspension entry ends "Chuyển đình chỉ", with when it ended and the values it ended with.
      expect(closed).toMatchObject({
        status: 'MOVED_TO_DISCONTINUATION',
        endedAt: NOW,
        continuedBy: { id: opened.id },
      });
      expect(closed.endSnapshot).toEqual({
        status: 'ACTIVE',
        sequenceNo: suspension.sequenceNo,
        severity: suspension.severity,
        occurredOn: isoDay(suspension.occurredOn),
        receivedOn: isoDay(suspension.receivedOn),
        limitationEndsOn: isoDay(suspension.limitationEndsOn),
        limitationMode: suspension.limitationMode,
        assignedTeamId: id.otherTeam,
        custodyOfficerId: id.otherOfficer,
      });

      // The discontinuation entry: opened from the case, the status before is the suspension, linked to the entry it
      // continues; the custody of the file and the accused carry over from it.
      expect(opened.code).toMatch(new RegExp(`^DC-${OWN_YEAR}-\\d{5}$`));
      expect(opened).toMatchObject({
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
        caseId: record.id,
        source: 'FROM_CASE',
        status: 'ACTIVE',
        previousStatus: 'TAM_DINH_CHI',
        previousInvestigationPhase: null,
        sequenceNo: 1,
        decisionNumber: '60/QĐ-ĐCĐT',
        legalBasisClause: 'Điểm a khoản 1 Điều 230',
        legalBasisContent: 'Hết thời hiệu truy cứu trách nhiệm hình sự',
        previousEntryId: suspension.id,
        previousEntry: { id: suspension.id },
        assignedTeamId: id.otherTeam,
        custodyOfficerId: id.otherOfficer,
        fileStatusId: id.fileStatus,
        severity: suspension.severity,
        limitationMode: suspension.limitationMode,
        everLinked: true,
        endedAt: null,
      });
      expect(isoDay(opened.decisionDate)).toBe('2087-09-09');
      expect(isoDay(opened.limitationEndsOn)).toBe(
        isoDay(suspension.limitationEndsOn),
      );
      expect(
        (await accusedOf(opened.id)).map((a) => ({
          position: a.position,
          fullName: a.fullName,
          birthYear: a.birthYear,
          prosecutionDecisionNumber: a.prosecutionDecisionNumber,
          prosecutionDecisionDate: isoDay(a.prosecutionDecisionDate),
          stayDecisionNumber: a.stayDecisionNumber,
          subjectId: a.subjectId,
        })),
      ).toEqual([
        {
          position: 1,
          fullName: 'Lê Văn C',
          birthYear: 1985,
          prosecutionDecisionNumber: '7/QĐ-KTBC',
          prosecutionDecisionDate: '2087-02-01',
          // The decision that suspended the accused is not the one that discontinues them.
          stayDecisionNumber: null,
          subjectId: subject.id,
        },
        {
          position: 2,
          fullName: 'Phạm Thị D',
          birthYear: null,
          prosecutionDecisionNumber: null,
          prosecutionDecisionDate: null,
          stayDecisionNumber: null,
          subjectId: null,
        },
      ]);
      // The suspension entry keeps its own accused.
      expect(await accusedOf(suspension.id)).toHaveLength(2);

      // BR-02, BR-03: one ACTIVE entry, in the discontinuation register.
      expect(await activeOf(record.id)).toEqual([opened.id]);

      const after = await stored(record.id);
      // K-03: the caller moves the case to Đình chỉ; the door writes the discontinuation columns (AC-30, BR-21).
      expect(after.status).toBe('TAM_DINH_CHI');
      expect({
        soQDDinhChiVuAn: after.soQDDinhChiVuAn,
        ngayDinhChiVuAn: isoDay(after.ngayDinhChiVuAn),
        ngayHetThoiHieu: isoDay(after.ngayHetThoiHieu),
      }).toEqual({
        soQDDinhChiVuAn: '60/QĐ-ĐCĐT',
        ngayDinhChiVuAn: '2087-09-09',
        ngayHetThoiHieu: isoDay(opened.limitationEndsOn),
      });
      // The suspension columns stay as the history of the decision that suspended.
      expectSuspensionColumnsOf(after, suspension);

      expect(
        (
          await scratch.db.stayEntryChange.findMany({
            where: { entryId: suspension.id },
            orderBy: { changedAt: 'asc' },
          })
        ).map((c) => [c.kind, c.oldValue, c.newValue, c.changedById]),
      ).toEqual([
        ['CREATE', expect.anything(), expect.anything(), id.officer],
        [
          'MOVE_TO_DISCONTINUATION',
          { status: 'ACTIVE' },
          {
            status: 'MOVED_TO_DISCONTINUATION',
            continuedById: opened.id,
            continuedByCode: opened.code,
          },
          id.officer,
        ],
      ]);
      expect(
        await scratch.db.stayEntryChange.findMany({
          where: { entryId: opened.id },
        }),
      ).toEqual([
        expect.objectContaining({
          kind: 'CREATE',
          newValue: {
            source: 'FROM_CASE',
            sequenceNo: 1,
            previousStatus: 'TAM_DINH_CHI',
            previousInvestigationPhase: null,
            previousEntryId: suspension.id,
          },
        }),
      ]);
      expect(
        await scratch.db.auditLog.findMany({
          where: {
            subjectId: suspension.id,
            action: 'STAY_ENTRY_MOVED_TO_DISCONTINUATION',
          },
        }),
      ).toEqual([
        expect.objectContaining({
          subject: 'SuspensionEntry',
          userId: id.officer,
          metadata: {
            code: suspension.code,
            caseId: record.id,
            continuedById: opened.id,
            continuedByCode: opened.code,
          },
        }),
      ]);
      const created = await scratch.db.auditLog.findMany({
        where: { subjectId: opened.id, action: 'STAY_ENTRY_CREATED' },
      });
      expect(created.map((line) => line.subject)).toEqual([
        'DiscontinuationEntry',
      ]);
      expect(created[0].metadata).toMatchObject({
        code: opened.code,
        register: 'DISCONTINUATION',
        previousEntryId: suspension.id,
      });
    });

    it('a limitation set by hand on the suspension entry is carried over, not computed again (BR-09)', async () => {
      const { record, suspension } = await suspended();
      await scratch.db.stayEntry.update({
        where: { id: suspension.id },
        data: {
          limitationMode: 'MANUAL',
          limitationEndsOn: day('2087-06-30'),
          limitationAdjustReason: 'Theo QĐ của Viện kiểm sát',
        },
      });
      const { entry } = await move({
        caseRecord: record,
        decision: DISCONTINUATION_DECISION,
      });
      expect(entry).toMatchObject({
        limitationMode: 'MANUAL',
        limitationAdjustReason: 'Theo QĐ của Viện kiểm sát',
      });
      expect(isoDay(entry.limitationEndsOn)).toBe('2087-06-30');
      expect(isoDay((await stored(record.id)).ngayHetThoiHieu)).toBe(
        '2087-06-30',
      );
    });

    it('the register cells and the accused sent win over what the suspension entry had', async () => {
      const { record } = await suspended({
        registerFields: { assignedTeamId: id.otherTeam },
        accused: [{ fullName: 'Lê Văn C' }],
      });
      const { entry } = await move({
        caseRecord: record,
        decision: DISCONTINUATION_DECISION,
        registerFields: { assignedTeamId: id.team },
        accused: [{ fullName: '  Hoàng Văn E ', birthYear: 1970 }],
      });
      expect(entry.assignedTeamId).toBe(id.team);
      expect(
        (await accusedOf(entry.id)).map((a) => [a.fullName, a.birthYear]),
      ).toEqual([['Hoàng Văn E', 1970]]);
    });

    it('BR-02 holds in both registers afterwards: moving again, or opening beside it, is refused and writes nothing', async () => {
      const { record } = await suspended();
      const { entry } = await move({
        caseRecord: record,
        decision: DISCONTINUATION_DECISION,
      });
      const before = await footprint(record.id);
      expect(
        await refusal(
          move({ caseRecord: record, decision: DISCONTINUATION_DECISION }),
        ),
      ).toEqual({
        status: 409,
        code: STAY_ERROR.RECORD_NOT_IN_REGISTER,
        details: [{ recordKind: 'CASE' }],
      });
      for (const register of ['SUSPENSION', 'DISCONTINUATION'] as const)
        expect(
          await refusal(
            open({
              register,
              caseRecord: record,
              decision: { number: '61/QĐ', date: day('2087-09-10') },
            }),
          ),
        ).toEqual({
          status: 409,
          code: STAY_ERROR.RECORD_ALREADY_IN_REGISTER,
          details: [{ entryId: entry.id, code: entry.code }],
        });
      expect(await footprint(record.id)).toEqual(before);
    });

    it('refuses, writing nothing: a case with no ACTIVE suspension entry, a decision the register would refuse', async () => {
      const bare = await make({
        status: 'TAM_DINH_CHI',
        investigationPhase: null,
      });
      expect(
        await refusal(
          move({ caseRecord: bare, decision: DISCONTINUATION_DECISION }),
        ),
      ).toMatchObject({ code: STAY_ERROR.RECORD_NOT_IN_REGISTER });
      expect(await entriesOf(bare.id)).toEqual([]);

      const { record, suspension } = await suspended();
      const before = await footprint(record.id);
      expect(
        await refusal(
          move({
            caseRecord: record,
            decision: { ...DISCONTINUATION_DECISION, date: day('2088-01-01') },
          }),
        ),
      ).toMatchObject({
        status: 400,
        code: STAY_ERROR.DECISION_DATE_IN_FUTURE,
      });
      expect(await footprint(record.id)).toEqual(before);
      expect((await entryOf(suspension.id)).status).toBe('ACTIVE');
    });

    it('the same request key twice gives back the same move and writes nothing more; a key of another case is refused', async () => {
      const { record, suspension } = await suspended();
      const key = `${tag}-move-key`;
      const first = await move({
        caseRecord: record,
        decision: DISCONTINUATION_DECISION,
        requestKey: key,
      });
      const before = await footprint(record.id);
      const again = await move({
        caseRecord: record,
        decision: DISCONTINUATION_DECISION,
        requestKey: key,
      });
      expect(again).toEqual({
        entry: first.entry,
        closed: await scratch.db.stayEntry.findUniqueOrThrow({
          where: { id: suspension.id },
        }),
        created: false,
      });
      expect(await footprint(record.id)).toEqual(before);

      const other = await suspended();
      const otherBefore = await footprint(other.record.id);
      expect(
        (
          await refusal(
            move({
              caseRecord: other.record,
              decision: DISCONTINUATION_DECISION,
              requestKey: key,
            }),
          )
        ).code,
      ).toBe(STAY_ERROR.REQUEST_KEY_REUSED);
      expect(await footprint(other.record.id)).toEqual(otherBefore);
    });

    it("a failure of the caller after the move takes back both entries and the case's columns (BR-33: one transaction)", async () => {
      const { record } = await suspended();
      const before = await footprint(record.id);
      await expect(
        scratch.db.$transaction(async (tx: Prisma.TransactionClient) => {
          await service.moveToDiscontinuation(
            tx,
            { caseRecord: record, decision: DISCONTINUATION_DECISION },
            actor(),
            NOW,
          );
          throw new Error('the legal action failed after the door');
        }),
      ).rejects.toThrow('the legal action failed after the door');
      expect(await footprint(record.id)).toEqual(before);
    });

    describe('recording that the limitation has run out, before the discontinuation (AC-43, BR-12)', () => {
      const EXPIRY_DECISION = {
        number: '  40/QĐ-HTH  ',
        date: day('2087-08-08'),
        result: 'EXPIRED_VERIFIED',
        reason: '  Khoản 2 Điều 27  ',
      };
      const record = (input: RecordExpiryForCaseInput) =>
        scratch.db.$transaction((tx: Prisma.TransactionClient) =>
          service.recordExpiryForCase(tx, input, actor(), NOW),
        );
      const expiryOf = (entry: StayEntry) => ({
        status: entry.status,
        expiryConfirmed: entry.expiryConfirmed,
        expiryDecisionNumber: entry.expiryDecisionNumber,
        expiryDecisionDate: isoDay(entry.expiryDecisionDate),
        expiryResult: entry.expiryResult,
        expiryReason: entry.expiryReason,
      });
      /**
       * A suspended case whose limitation has run out on 01/06/2087, before the clock (BR-12: the expiry is recorded only
       * then, or when the limitation cannot be computed).
       */
      const expired = async () => {
        const held = await suspended();
        await scratch.db.stayEntry.update({
          where: { id: held.suspension.id },
          data: {
            limitationMode: 'MANUAL',
            limitationEndsOn: day('2087-06-01'),
          },
        });
        return held;
      };
      const RECORDED = {
        status: 'ACTIVE',
        expiryConfirmed: true,
        expiryDecisionNumber: '40/QĐ-HTH',
        expiryDecisionDate: '2087-08-08',
        expiryResult: 'EXPIRED_VERIFIED',
        expiryReason: 'Khoản 2 Điều 27',
      };

      it('a second record on the same entry replaces the decision and keeps the first in its history', async () => {
        const { record: held, suspension } = await expired();
        await record({ caseId: held.id, decision: EXPIRY_DECISION });
        await record({
          caseId: held.id,
          decision: {
            number: '41/QĐ-HTH',
            date: day('2087-09-09'),
            result: 'EXPIRED_VERIFIED',
            reason: 'Khoản 3 Điều 27',
          },
        });

        const second = {
          ...RECORDED,
          expiryDecisionNumber: '41/QĐ-HTH',
          expiryDecisionDate: '2087-09-09',
          expiryReason: 'Khoản 3 Điều 27',
        };
        expect(expiryOf(await entryOf(suspension.id))).toEqual(second);
        const rows = await scratch.db.stayEntryChange.findMany({
          where: { entryId: suspension.id, kind: 'CONFIRM_EXPIRY' },
          orderBy: { changedAt: 'asc' },
        });
        expect(rows).toHaveLength(2);
        expect(rows[1].oldValue).toEqual(rows[0].newValue);
        expect(rows[1].newValue).toMatchObject({
          expiryDecisionNumber: '41/QĐ-HTH',
        });
      });

      it('keeps the entry ACTIVE, marks it confirmed with the four cells of the decision, and leaves the case alone', async () => {
        const { record: held, suspension } = await expired();
        const result = await record({
          caseId: held.id,
          decision: EXPIRY_DECISION,
        });

        expect(result.entry.id).toBe(suspension.id);
        const entry = await entryOf(suspension.id);
        expect(expiryOf(entry)).toEqual(RECORDED);
        expect(entry.endedAt).toBeNull();
        expect(await activeOf(held.id)).toEqual([suspension.id]);
        expect(await entriesOf(held.id)).toHaveLength(1);
        expect(await stored(held.id)).toEqual(held);

        const [, change] = await scratch.db.stayEntryChange.findMany({
          where: { entryId: suspension.id },
          orderBy: { changedAt: 'asc' },
        });
        expect(change).toMatchObject({
          kind: 'CONFIRM_EXPIRY',
          changedById: id.officer,
          oldValue: {
            expiryConfirmed: false,
            expiryDecisionNumber: null,
            expiryDecisionDate: null,
          },
          newValue: {
            expiryConfirmed: true,
            expiryDecisionNumber: '40/QĐ-HTH',
            expiryDecisionDate: '2087-08-08',
            expiryResult: 'EXPIRED_VERIFIED',
            expiryReason: 'Khoản 2 Điều 27',
          },
        });
        // Metadata only (BR-24): which entry of which case, never the numbers or the words of the register.
        expect(
          await scratch.db.auditLog.findMany({
            where: {
              subjectId: suspension.id,
              action: 'STAY_ENTRY_EXPIRY_RECORDED',
            },
          }),
        ).toEqual([
          expect.objectContaining({
            subject: 'SuspensionEntry',
            userId: id.officer,
            metadata: {
              code: suspension.code,
              caseId: held.id,
              register: 'SUSPENSION',
            },
          }),
        ]);
      });

      it.each([
        [
          'no decision number',
          { number: '   ' },
          STAY_ERROR.REQUIRED_FIELD_MISSING,
          'expiryDecisionNumber',
        ],
        [
          'no decision date',
          { date: null },
          STAY_ERROR.REQUIRED_FIELD_MISSING,
          'expiryDecisionDate',
        ],
        [
          'a decision dated after today',
          { date: day('2088-01-01') },
          STAY_ERROR.DECISION_DATE_IN_FUTURE,
          'decisionDate',
        ],
        [
          'a number longer than the register keeps',
          { number: 'X'.repeat(51) },
          STAY_ERROR.DECISION_NUMBER_TOO_LONG,
          'decisionNumber',
        ],
      ])('refuses %s, writing nothing', async (_, over, code, field) => {
        const { record: held } = await expired();
        const before = await footprint(held.id);
        expect(
          await refusal(
            record({
              caseId: held.id,
              decision: { ...EXPIRY_DECISION, ...over },
            }),
          ),
        ).toMatchObject({ code, details: [{ field }] });
        expect(await footprint(held.id)).toEqual(before);
      });

      it('refuses an entry whose limitation is still running with its last day, writing nothing (BR-12, AC-41)', async () => {
        const { record: held, suspension } = await suspended();
        const before = await footprint(held.id);
        expect(
          await refusal(record({ caseId: held.id, decision: EXPIRY_DECISION })),
        ).toEqual({
          status: 409,
          code: STAY_ERROR.EXPIRY_NOT_REACHED,
          details: [{ limitationEndsOn: isoDay(suspension.limitationEndsOn) }],
        });
        expect(await footprint(held.id)).toEqual(before);
      });

      it('an entry whose limitation cannot be computed is recorded with a reason, and refused without one (BR-12)', async () => {
        const { record: held, suspension } = await suspended();
        await scratch.db.stayEntry.update({
          where: { id: suspension.id },
          data: { limitationEndsOn: null, severity: null, occurredOn: null },
        });
        const before = await footprint(held.id);
        expect(
          await refusal(
            record({
              caseId: held.id,
              decision: { ...EXPIRY_DECISION, reason: '  ' },
            }),
          ),
        ).toMatchObject({
          code: STAY_ERROR.REQUIRED_FIELD_MISSING,
          details: [{ field: 'expiryReason' }],
        });
        expect(await footprint(held.id)).toEqual(before);

        await record({ caseId: held.id, decision: EXPIRY_DECISION });
        expect(expiryOf(await entryOf(suspension.id))).toEqual(RECORDED);
      });

      it('an entry to which no limitation applies has no expiry to record (BR-09, BR-12)', async () => {
        const { record: held, suspension } = await suspended();
        await scratch.db.stayEntry.update({
          where: { id: suspension.id },
          data: { limitationMode: 'NOT_APPLICABLE', limitationEndsOn: null },
        });
        expect(
          (
            await refusal(
              record({ caseId: held.id, decision: EXPIRY_DECISION }),
            )
          ).code,
        ).toBe(STAY_ERROR.EXPIRY_NOT_REACHED);
      });

      it('refuses a case with no ACTIVE suspension entry, writing nothing', async () => {
        const held = await make();
        const before = await footprint(held.id);
        expect(
          (
            await refusal(
              record({ caseId: held.id, decision: EXPIRY_DECISION }),
            )
          ).code,
        ).toBe(STAY_ERROR.RECORD_NOT_IN_REGISTER);
        expect(await footprint(held.id)).toEqual(before);
      });

      it('a move that asks for the confirmed expiry is refused until it is recorded, writing nothing', async () => {
        const { record: held, suspension } = await expired();
        const input: MoveToDiscontinuationInput = {
          caseRecord: held,
          decision: DISCONTINUATION_DECISION,
          requiresConfirmedExpiry: true,
        };
        const before = await footprint(held.id);
        expect(await refusal(move(input))).toEqual({
          status: 409,
          code: STAY_ERROR.EXPIRY_NOT_CONFIRMED,
          details: [{ entryId: suspension.id, code: suspension.code }],
        });
        expect(await footprint(held.id)).toEqual(before);

        await record({ caseId: held.id, decision: EXPIRY_DECISION });
        const moved = await move(input);

        // The suspension entry ends with what was recorded on it; the entry that continues it records nothing.
        expect(expiryOf(await entryOf(suspension.id))).toEqual({
          ...RECORDED,
          status: 'MOVED_TO_DISCONTINUATION',
        });
        expect(await entryOf(moved.entry.id)).toMatchObject({
          status: 'ACTIVE',
          expiryConfirmed: false,
          expiryDecisionNumber: null,
        });
      });

      it.each([
        ['severity', { severity: CapDoToiPham.DAC_BIET_NGHIEM_TRONG }],
        ['occurredOn', { occurredOn: day('2087-01-02') }],
      ])(
        'a move by expiry refuses a %s sent with it, confirmed or not, writing nothing',
        async (field, registerFields) => {
          const { record: held } = await expired();
          const input: MoveToDiscontinuationInput = {
            caseRecord: held,
            decision: DISCONTINUATION_DECISION,
            requiresConfirmedExpiry: true,
            registerFields,
          };
          // The same answer whatever the entry holds: it says nothing of the file (BR-18).
          const refused = {
            status: 400,
            code: STAY_ERROR.EXPIRY_FACTS_NOT_ACCEPTED,
            details: [{ field }],
          };
          const unconfirmed = await footprint(held.id);
          expect(await refusal(move(input))).toEqual(refused);
          expect(await footprint(held.id)).toEqual(unconfirmed);

          await record({ caseId: held.id, decision: EXPIRY_DECISION });
          const confirmed = await footprint(held.id);
          expect(await refusal(move(input))).toEqual(refused);
          expect(await footprint(held.id)).toEqual(confirmed);
        },
      );

      it('a failure of the caller after the door takes the recording back', async () => {
        const { record: held } = await expired();
        const before = await footprint(held.id);
        await expect(
          scratch.db.$transaction(async (tx: Prisma.TransactionClient) => {
            await service.recordExpiryForCase(
              tx,
              { caseId: held.id, decision: EXPIRY_DECISION },
              actor(),
              NOW,
            );
            throw new Error('the legal action failed after the door');
          }),
        ).rejects.toThrow('the legal action failed after the door');
        expect(await footprint(held.id)).toEqual(before);
      });
    });
  });

  describe("in the caller's transaction", () => {
    it('a failure of the caller after the door rolls the entry, the accused and the columns back with it', async () => {
      const record = await make();
      const before = await footprint(record.id);
      await expect(
        scratch.db.$transaction(async (tx: Prisma.TransactionClient) => {
          await service.openForCase(
            tx,
            {
              register: 'SUSPENSION',
              caseRecord: record,
              decision: SUSPENSION_DECISION,
              accused: [{ fullName: 'A' }],
            },
            actor(),
            NOW,
          );
          throw new Error('the legal action failed after the door');
        }),
      ).rejects.toThrow('the legal action failed after the door');
      expect(await footprint(record.id)).toEqual(before);
    });
  });
});
