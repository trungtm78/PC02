import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'node:crypto';
import {
  IncidentStatus,
  type Incident,
  type Prisma,
  type StayEntry,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  dropOwnDeadlineRules,
  openScratchDatabase,
  ownActiveDeadlineRules,
  replaceOwnDeadlineRule,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import { STAY_ERROR } from './stay-register.codes';
import {
  StayRegisterService,
  type RestoreIncidentInput,
  type SuspendIncidentInput,
} from './stay-register.service';

/**
 * Suspending an incident (Vụ việc) through the one door of the register (SPEC L1, BR-02, BR-03, BR-04, BR-07, BR-20,
 * BR-21, BR-24, BR-27; AC-22, AC-25, AC-30, AC-31), ON REAL POSTGRESQL.
 *
 * Expected values come from the SPEC and from the pinned legacy path (`incident-suspension-baseline.database.spec.ts`),
 * not from running the code:
 *   one ACTIVE entry of source FROM_INCIDENT in the suspension register, with the status before, in the transaction of
 *   the status change; a failure while the entry is written leaves the incident as it was;
 *   "Lần thứ" = max(the record's counter, the record's entries in the register) + 1, and the counter column never goes
 *   down; the legacy suspension columns hold the values of the entry;
 *   a record that already has an ACTIVE entry is refused with the code of that entry; a record changed since it was
 *   read is refused (409); two commands at once: one wins;
 *   the same request key twice gives the same entry, never a second one;
 *   custody unit = the team holding the incident, managing officer = its investigator, unless chosen.
 *
 * The suite owns the counter of the year 2096 of the suspension register (every decision date here is in 2096, and the
 * clock is the last day of that year) and the records it makes (tagged); it removes just those.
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

const S = IncidentStatus;
/** Every row of this suite carries a tag with this prefix; no other suite uses it, so a leftover is this suite's. */
const TAG_PREFIX = 'stay-door-';
const OWN_YEAR = 2096;
/** The year of the decision of an earlier suspension set up by hand: no code of that year may ever be issued. */
const EARLIER_YEAR = 2091;
/** The clock of every command: 10:00 on 31 Dec 2096 in Việt Nam. */
// The clock sits on 14/12, the last day of the numbering year the suite owns: from 15/12 a code takes the next
// year (the numbering year of the unit begins on 15 December, owner's order 16/12/2026).
const NOW = new Date('2096-12-14T03:00:00.000Z');
const DAY_ISO = '2096-03-10T00:00:00.000Z';
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const CODE_PATTERN = new RegExp(`^TDC-${OWN_YEAR}-\\d{5}$`);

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

run('StayRegisterService.suspendIncident on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let service: StayRegisterService;
  const tag = `${TAG_PREFIX}${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;

  const actor = () => ({
    id: id.officer,
    ipAddress: '10.0.0.7',
    userAgent: 'jest',
  });

  /** An incident of this suite in Đã phân công, held by the suite's team, with an investigator, a crime and a content. */
  const make = async (
    over: Partial<Prisma.IncidentUncheckedCreateInput> = {},
  ) => {
    n += 1;
    const row = await scratch.db.incident.create({
      data: {
        code: `${tag}-${n}`,
        name: `${tag} incident ${n}`,
        description: `${tag} what happened ${n}`,
        status: S.DA_PHAN_CONG,
        deadline: new Date('2096-05-01T00:00:00.000Z'),
        investigatorId: id.investigator,
        assignedTeamId: id.team,
        crimeChinhId: id.crime,
        ngayTiepNhanNguonTin: new Date('2096-02-01T00:00:00.000Z'),
        ...over,
      },
    });
    return row.id;
  };

  const FULL = {
    decisionNumber: '  12/QĐ-TĐC  ',
    decisionDate: day('2096-03-10'),
    reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH', 'BAT_KHA_KHANG'],
    legalBasisClause: 'Điểm a khoản 1 Điều 148',
    legalBasisContent: 'Chưa có kết quả giám định',
    note: 'suspend it',
  } satisfies Partial<SuspendIncidentInput>;

  const suspend = (
    input: SuspendIncidentInput,
    client: {
      $transaction: ScratchDatabase['db']['$transaction'];
    } = scratch.db,
  ) =>
    client.$transaction((tx: Prisma.TransactionClient) =>
      service.suspendIncident(tx, input, actor(), NOW),
    );

  const stored = (incidentId: string) =>
    scratch.db.incident.findUniqueOrThrow({ where: { id: incidentId } });
  const entriesOf = (incidentId: string) =>
    scratch.db.stayEntry.findMany({
      where: { incidentId },
      orderBy: { createdAt: 'asc' },
    });
  const historyOf = (incidentId: string) =>
    scratch.db.incidentStatusHistory.findMany({
      where: { incidentId },
      orderBy: { createdAt: 'asc' },
    });
  const auditsOf = (subjectIds: string[]) =>
    scratch.db.auditLog.findMany({
      where: { subjectId: { in: subjectIds } },
      orderBy: { createdAt: 'asc' },
    });
  const changesOf = (entryId: string) =>
    scratch.db.stayEntryChange.findMany({ where: { entryId } });
  const counterOfOwnYear = async () => {
    const { rows } = await scratch.pg.query<{ lastNumber: number }>(
      `SELECT "lastNumber" FROM stay_code_counters WHERE register = 'SUSPENSION' AND year = $1`,
      [OWN_YEAR],
    );
    return rows.length ? Number(rows[0].lastNumber) : 0;
  };

  /** Everything a suspension of `incidentId` could write, to show that a refused or failed one wrote nothing. */
  const footprint = async (incidentId: string) => ({
    incident: await stored(incidentId),
    entries: await entriesOf(incidentId),
    history: await historyOf(incidentId),
    audits: await auditsOf([incidentId]),
    entryAudits: await scratch.db.auditLog.count({
      where: { userId: id.officer, subject: 'SuspensionEntry' },
    }),
    counter: await counterOfOwnYear(),
  });

  /** Names of the columns whose value differs between two reads of the same incident, sorted. */
  const changedColumns = (before: Incident, after: Incident): string[] =>
    (Object.keys(before) as (keyof Incident)[])
      .filter(
        (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
      )
      .sort();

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
          articleNo: 999,
          chapter: 'XIV',
        },
      })
    ).id;
    // The versioned rule of the deadline after restoration (BR-30), as the seed makes it: 30 days. The active version is
    // one answer for the whole database, so the suite takes the shared turn on it (a session advisory lock on its own
    // connection: released when the suite ends, also when it crashes), sweeps what an earlier run of THIS suite left
    // behind (only rows carrying its tag prefix; nobody else's), then ADDS its own version effective later than any
    // other. Nothing of another suite is changed or deleted.
    id.restoreRule = (
      await ownActiveDeadlineRules(scratch, tag, { THOI_HAN_PHUC_HOI: 30 })
    ).THOI_HAN_PHUC_HOI.id;
    await db.deadlineRuleVersion.deleteMany({
      where: {
        ruleKey: 'THOI_HAN_PHUC_HOI',
        reason: { startsWith: TAG_PREFIX, not: tag },
      },
    });
    const audit = new AuditService(db as never);
    const deadlineRules = new DeadlineRulesService(
      db as never,
      audit,
      {} as never,
    );
    // The real writer: whether a flow keeps the deadline is read from the flow rows (the gateway is for `sync` only).
    service = new StayRegisterService(
      audit,
      deadlineRules,
      new RecordDeadlineWriter(db as never, {} as never),
      db as never,
    );
  });

  afterAll(async () => {
    const { db, pg } = scratch;
    try {
      const mine = (
        await db.incident.findMany({
          where: { code: { startsWith: tag } },
          select: { id: true },
        })
      ).map((m) => m.id);
      const entries = (
        await db.stayEntry.findMany({
          where: {
            OR: [{ incidentId: { in: mine } }, { code: { startsWith: tag } }],
          },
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
      // Changes go with their entry (cascade).
      await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
      const flow = { name: { startsWith: tag } };
      await db.procRecordStep.deleteMany({ where: { recordId: { in: mine } } });
      await db.procRecordFlow.deleteMany({ where: { recordId: { in: mine } } });
      await db.procFlowStep.deleteMany({ where: { version: { flow } } });
      await db.procFlowVersion.deleteMany({ where: { flow } });
      await db.procFlow.deleteMany({ where: flow });
      await dropOwnDeadlineRules(scratch, tag);
      await db.incidentStatusHistory.deleteMany({
        where: { incidentId: { in: mine } },
      });
      await db.incident.deleteMany({ where: { id: { in: mine } } });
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
      await pg.query(
        `DELETE FROM stay_code_counters WHERE register = 'SUSPENSION' AND year = ANY($1::int[])`,
        [[OWN_YEAR, EARLIER_YEAR]],
      );
    } finally {
      await scratch.close();
    }
  });

  describe('opening the entry (L1, AC-22)', () => {
    it('opens exactly one ACTIVE entry of source FROM_INCIDENT with the status before, "Lần thứ" 1 and a TDC code of the decision year', async () => {
      const incidentId = await make();
      const result = await suspend({
        incidentId,
        ...FULL,
        requestKey: `${tag}-k1`,
      });
      expect(result.created).toBe(true);
      const entries = await entriesOf(incidentId);
      expect(entries).toHaveLength(1);
      const [entry] = entries;
      expect(entry.id).toBe(result.entry.id);
      expect(entry.code).toMatch(CODE_PATTERN);
      expect(entry).toMatchObject({
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        incidentId,
        caseId: null,
        source: 'FROM_INCIDENT',
        status: 'ACTIVE',
        previousStatus: S.DA_PHAN_CONG,
        sequenceNo: 1,
        decisionNumber: '12/QĐ-TĐC', // trimmed
        reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH', 'BAT_KHA_KHANG'],
        legalBasisClause: 'Điểm a khoản 1 Điều 148',
        legalBasisContent: 'Chưa có kết quả giám định',
        crimeId: id.crime,
        content: `${tag} what happened ${n}`,
        everLinked: true,
        missingInfo: false,
        missingDecision: false,
        officerUnassigned: false,
        requestKey: `${tag}-k1`,
        createdById: id.officer,
      });
      expect(entry.decisionDate?.toISOString()).toBe(DAY_ISO);
      expect(entry.receivedOn?.toISOString()).toBe('2096-02-01T00:00:00.000Z');
      expect((await stored(incidentId)).status).toBe(S.TAM_DINH_CHI);
    });

    it('the creation row of the entry keeps the limitation date the incident held before the opening replaced it (AC-30)', async () => {
      const typed = await make({
        ngayHetThoiHieuVV: new Date('2099-09-09T00:00:00.000Z'),
      });
      const blank = await make();
      const oldValueOf = async (incidentId: string) => {
        const { entry } = await suspend({ incidentId, ...FULL });
        return (await changesOf(entry.id)).map((c) => [c.kind, c.oldValue]);
      };
      expect(await oldValueOf(typed)).toEqual([
        ['CREATE', { recordLimitationEndsOn: '2099-09-09' }],
      ]);
      expect(await oldValueOf(blank)).toEqual([
        ['CREATE', { recordLimitationEndsOn: null }],
      ]);
    });

    it('keeps the custody unit and the managing officer of the incident by default: its team and its investigator', async () => {
      const incidentId = await make();
      const { entry } = await suspend({ incidentId, ...FULL });
      expect(entry.assignedTeamId).toBe(id.team);
      expect(entry.custodyOfficerId).toBe(id.investigator);
    });

    it('takes the custody unit and the managing officer chosen in the dialog', async () => {
      const incidentId = await make();
      const { entry } = await suspend({
        incidentId,
        ...FULL,
        assignedTeamId: id.otherTeam,
        custodyOfficerId: id.otherOfficer,
      });
      expect(entry.assignedTeamId).toBe(id.otherTeam);
      expect(entry.custodyOfficerId).toBe(id.otherOfficer);
      // The incident itself keeps its team and investigator.
      expect(await stored(incidentId)).toMatchObject({
        assignedTeamId: id.team,
        investigatorId: id.investigator,
      });
    });

    it('refuses a chosen custody unit or officer that does not exist, and writes nothing', async () => {
      for (const chosen of [
        { assignedTeamId: `${tag}-no-team` },
        { custodyOfficerId: `${tag}-no-user` },
      ]) {
        const incidentId = await make();
        const before = await footprint(incidentId);
        const refused = await refusal(
          suspend({ incidentId, ...FULL, ...chosen }),
        );
        expect(refused).toMatchObject({
          status: 400,
          code: STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN,
          details: [{ field: Object.keys(chosen)[0] }],
        });
        expect(await footprint(incidentId)).toEqual(before);
      }
    });

    it('an incident without team or investigator gives an entry without them, flagged "Thiếu thông tin" and "Chưa gán cán bộ"', async () => {
      const incidentId = await make({
        assignedTeamId: null,
        investigatorId: null,
      });
      const { entry } = await suspend({ incidentId, ...FULL });
      expect(entry).toMatchObject({
        assignedTeamId: null,
        custodyOfficerId: null,
        missingInfo: true,
        officerUnassigned: true,
      });
    });

    it("runs inside the caller's transaction: when the caller rolls back, nothing of the suspension stays", async () => {
      const incidentId = await make();
      const before = await footprint(incidentId);
      await expect(
        scratch.db.$transaction(async (tx) => {
          await service.suspendIncident(
            tx,
            { incidentId, ...FULL },
            actor(),
            NOW,
          );
          throw new Error('the caller fails after the door');
        }),
      ).rejects.toThrow('the caller fails after the door');
      expect(await footprint(incidentId)).toEqual(before);
    });
  });

  describe('the legacy columns, the history and the audit (BR-21, AC-30, BR-24)', () => {
    it('writes the legacy suspension columns with the values of the entry, and the status', async () => {
      const incidentId = await make();
      const before = await stored(incidentId);
      const { entry } = await suspend({ incidentId, ...FULL });
      const after = await stored(incidentId);
      expect(after).toMatchObject({
        status: S.TAM_DINH_CHI,
        soQuyetDinhTamDinhChiVV: entry.decisionNumber,
        lyDoTamDinhChiVuViec: entry.reasonCodes,
        canCuTamDinhChi: 'Điểm a khoản 1 Điều 148: Chưa có kết quả giám định',
        soLanTamDinhChiVV: entry.sequenceNo,
      });
      expect(after.ngayTamDinhChiVV?.toISOString()).toBe(
        entry.decisionDate?.toISOString(),
      );
      // Exactly the columns the legacy path writes, plus the counter it never wrote (as-is L4).
      expect(changedColumns(before, after)).toEqual(
        [
          'canCuTamDinhChi',
          'lyDoTamDinhChiVuViec',
          'ngayTamDinhChiVV',
          'soLanTamDinhChiVV',
          'soQuyetDinhTamDinhChiVV',
          'status',
          'updatedAt',
        ].sort(),
      );
    });

    it('a basis of the clause alone is written alone to the legacy column', async () => {
      const incidentId = await make();
      await suspend({
        incidentId,
        ...FULL,
        legalBasisClause: 'Điều 148 khoản 1',
        legalBasisContent: undefined,
      });
      expect((await stored(incidentId)).canCuTamDinhChi).toBe(
        'Điều 148 khoản 1',
      );
    });

    it('writes one status history row, one audit row of the incident shaped like the legacy one, one of the entry, and one change row', async () => {
      const incidentId = await make({
        soQuyetDinhTamDinhChiVV: '1/QĐ-OLD',
        ngayTamDinhChiVV: new Date('2096-01-05T00:00:00.000Z'),
      });
      const { entry } = await suspend({ incidentId, ...FULL });

      const history = await historyOf(incidentId);
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({
        fromStatus: S.DA_PHAN_CONG,
        toStatus: S.TAM_DINH_CHI,
        changedById: id.officer,
        note: 'suspend it',
      });

      const incidentAudits = await auditsOf([incidentId]);
      expect(incidentAudits).toHaveLength(1);
      expect(incidentAudits[0]).toMatchObject({
        userId: id.officer,
        action: 'INCIDENT_STATUS_CHANGED',
        subject: 'Incident',
        ipAddress: '10.0.0.7',
        userAgent: 'jest',
      });
      expect(incidentAudits[0].metadata).toEqual({
        from: S.DA_PHAN_CONG,
        to: S.TAM_DINH_CHI,
        note: 'suspend it',
        decision: { number: '12/QĐ-TĐC', date: DAY_ISO },
        beforeDecision: {
          number: '1/QĐ-OLD',
          date: '2096-01-05T00:00:00.000Z',
        },
      });

      const entryAudits = await auditsOf([entry.id]);
      expect(entryAudits).toHaveLength(1);
      expect(entryAudits[0]).toMatchObject({
        userId: id.officer,
        action: 'STAY_ENTRY_CREATED',
        subject: 'SuspensionEntry',
        ipAddress: '10.0.0.7',
        userAgent: 'jest',
      });
      // Metadata only (BR-24): no content, no decision text of the case.
      expect(entryAudits[0].metadata).toEqual({
        code: entry.code,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        source: 'FROM_INCIDENT',
        incidentId,
        sequenceNo: 1,
        previousStatus: S.DA_PHAN_CONG,
      });

      const changes = await changesOf(entry.id);
      expect(changes).toHaveLength(1);
      expect(changes[0]).toMatchObject({
        kind: 'CREATE',
        changedById: id.officer,
        field: null,
      });
    });

    // The PARITY test against the legacy status door was retired by Task 15: that door now IS this one
    // (`IncidentsService.updateStatus` calls `suspendIncident`), and the legacy expectations it compared with (the
    // columns, history and audit of the old route, plus the counter) are pinned by
    // `incidents/incident-suspension-baseline.database.spec.ts` against the route itself.

    it('a request without decision number, date, reasons or basis takes the ones stored on the incident, as the legacy path does', async () => {
      const incidentId = await make({
        soQuyetDinhTamDinhChiVV: '77/QĐ-OLD',
        ngayTamDinhChiVV: new Date('2096-02-02T00:00:00.000Z'),
        lyDoTamDinhChiVuViec: ['BAT_KHA_KHANG'],
        canCuTamDinhChi: 'basis already on the record',
      });
      const { entry } = await suspend({ incidentId });
      expect(entry).toMatchObject({
        decisionNumber: '77/QĐ-OLD',
        reasonCodes: ['BAT_KHA_KHANG'],
        legalBasisClause: 'basis already on the record',
        legalBasisContent: null,
        missingInfo: false,
      });
      expect(entry.decisionDate?.toISOString()).toBe(
        '2096-02-02T00:00:00.000Z',
      );
      expect(await stored(incidentId)).toMatchObject({
        soQuyetDinhTamDinhChiVV: '77/QĐ-OLD',
        lyDoTamDinhChiVuViec: ['BAT_KHA_KHANG'],
        canCuTamDinhChi: 'basis already on the record',
      });
    });
  });

  describe('saved however incomplete, with the flags (BR-27)', () => {
    it('no decision number and no basis: saved, flagged "Thiếu thông tin" and "Thiếu QĐ"; the code takes the year of the clock', async () => {
      const incidentId = await make();
      const { entry } = await suspend({
        incidentId,
        reasonCodes: ['CAN_CU_KHAC'],
      });
      expect(entry).toMatchObject({
        decisionNumber: null,
        decisionDate: null,
        legalBasisClause: null,
        missingInfo: true,
        missingDecision: true,
      });
      expect(entry.code).toMatch(CODE_PATTERN);
      expect(await stored(incidentId)).toMatchObject({
        status: S.TAM_DINH_CHI,
        soQuyetDinhTamDinhChiVV: null,
        ngayTamDinhChiVV: null,
      });
    });

    it('a decision number but no basis: still "Thiếu thông tin" (the dialog requires the basis), not "Thiếu QĐ"', async () => {
      const incidentId = await make();
      const { entry } = await suspend({
        incidentId,
        ...FULL,
        legalBasisClause: null,
        legalBasisContent: null,
      });
      expect(entry).toMatchObject({
        missingInfo: true,
        missingDecision: false,
      });
    });

    it('a blank decision number counts as none', async () => {
      const incidentId = await make();
      const { entry } = await suspend({
        incidentId,
        ...FULL,
        decisionNumber: '   ',
      });
      expect(entry).toMatchObject({
        decisionNumber: null,
        missingDecision: true,
      });
    });
  });

  describe('data that makes no sense is refused, nothing written (BR-27)', () => {
    it.each([
      [
        'a decision date after today',
        { decisionDate: day('2097-01-01') },
        STAY_ERROR.DECISION_DATE_IN_FUTURE,
      ],
      [
        'a decision date before the receipt date',
        { decisionDate: day('2096-01-31') },
        STAY_ERROR.DECISION_DATE_BEFORE_RECEIPT,
      ],
      [
        'a decision number over 50 characters',
        { decisionNumber: 'x'.repeat(51) },
        STAY_ERROR.DECISION_NUMBER_TOO_LONG,
      ],
      [
        'a decision date that is not a date',
        { decisionDate: new Date('not a date') },
        STAY_ERROR.DATE_INVALID,
      ],
    ])('%s', async (_what, wrong, code) => {
      const incidentId = await make();
      const before = await footprint(incidentId);
      const refused = await refusal(suspend({ incidentId, ...FULL, ...wrong }));
      expect(refused).toMatchObject({ status: 400, code });
      expect(await footprint(incidentId)).toEqual(before);
    });
  });

  describe('refusals of the record (L1, AC-25, BR-02, BR-20)', () => {
    it('an incident that already has an ACTIVE entry is refused with the code of that entry, nothing written', async () => {
      // Data out of step (the entry is ACTIVE while the incident is not suspended): the entry still blocks a second.
      const incidentId = await make({ status: S.DANG_XAC_MINH });
      const existing = await scratch.db.stayEntry.create({
        data: {
          code: `${tag}-active`,
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          incidentId,
          source: 'LEGACY',
          assignedTeamId: id.team,
          everLinked: true,
        },
      });
      const before = await footprint(incidentId);
      const refused = await refusal(suspend({ incidentId, ...FULL }));
      expect(refused).toEqual({
        status: 409,
        code: STAY_ERROR.RECORD_ALREADY_IN_REGISTER,
        details: [{ entryId: existing.id, code: `${tag}-active` }],
      });
      expect(await footprint(incidentId)).toEqual(before);
    });

    it('an ended entry of the incident does not block a new suspension (BR-02 counts ACTIVE entries only)', async () => {
      const incidentId = await make();
      await scratch.db.stayEntry.create({
        data: {
          code: `${tag}-ended`,
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          incidentId,
          source: 'LEGACY',
          status: 'RESTORED',
          everLinked: true,
        },
      });
      const { created } = await suspend({ incidentId, ...FULL });
      expect(created).toBe(true);
    });

    it.each([
      S.TIEP_NHAN,
      S.DA_GIAI_QUYET,
      S.KHONG_KHOI_TO,
      S.TAM_DINH_CHI,
      S.TDC_HET_THOI_HIEU,
      S.DINH_CHI,
    ])(
      'from %s the transition map does not allow it: refused with the status, nothing written',
      async (from) => {
        const incidentId = await make({ status: from });
        const before = await footprint(incidentId);
        const refused = await refusal(suspend({ incidentId, ...FULL }));
        expect(refused).toEqual({
          status: 409,
          code: STAY_ERROR.RECORD_STATUS_NOT_ALLOWED,
          details: [{ status: from, target: S.TAM_DINH_CHI }],
        });
        expect(await footprint(incidentId)).toEqual(before);
      },
    );

    it.each([S.DANG_XAC_MINH, S.DA_PHAN_CONG, S.QUA_HAN, S.PHUC_HOI_NGUON_TIN])(
      'from %s it is allowed and the status before is recorded',
      async (from) => {
        const incidentId = await make({ status: from });
        const { entry } = await suspend({ incidentId, ...FULL });
        expect(entry.previousStatus).toBe(from);
      },
    );

    it('a stale expectedUpdatedAt is refused (409) with the stored stamp, nothing written; the current one goes through', async () => {
      const incidentId = await make();
      const before = await footprint(incidentId);
      const refused = await refusal(
        suspend({
          incidentId,
          ...FULL,
          expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
        }),
      );
      expect(refused).toEqual({
        status: 409,
        code: STAY_ERROR.RECORD_CHANGED,
        details: [{ updatedAt: before.incident.updatedAt.toISOString() }],
      });
      expect(await footprint(incidentId)).toEqual(before);

      const { created } = await suspend({
        incidentId,
        ...FULL,
        expectedUpdatedAt: before.incident.updatedAt,
      });
      expect(created).toBe(true);
    });

    // An incident handed to another team and not yet received takes no business action (checkReceivedForBusiness of
    // the incidents): the door judges it on the row it locked, so every caller is covered.
    it.each(['CHO_NHAN', 'PHAN_LOAI'] as const)(
      'an incident whose intake stage is %s (not received) is refused as waiting to be received (409), nothing written',
      async (intakeStage) => {
        const incidentId = await make({ intakeStage });
        const before = await footprint(incidentId);
        expect(await refusal(suspend({ incidentId, ...FULL }))).toEqual({
          status: 409,
          code: STAY_ERROR.RECORD_NOT_RECEIVED,
          details: [{ intakeStage }],
        });
        expect(await footprint(incidentId)).toEqual(before);
      },
    );

    it('a handoff sent between the read of the caller and the lock is refused as waiting to be received, not written over, with or without the stamp read', async () => {
      const incidentId = await make({ intakeStage: 'DA_NHAN' });
      const read = await stored(incidentId);
      // The handoff, as IncidentsHandoffService.send writes it, after the caller read the incident.
      await scratch.db.incident.update({
        where: { id: incidentId },
        data: { intakeStage: 'CHO_NHAN' },
      });
      const before = await footprint(incidentId);
      for (const expectedUpdatedAt of [undefined, read.updatedAt]) {
        expect(
          await refusal(suspend({ incidentId, ...FULL, expectedUpdatedAt })),
        ).toEqual({
          status: 409,
          code: STAY_ERROR.RECORD_NOT_RECEIVED,
          details: [{ intakeStage: 'CHO_NHAN' }],
        });
      }
      expect(await footprint(incidentId)).toEqual(before);
    });

    it('an incident received by its team (DA_NHAN) is suspended', async () => {
      const incidentId = await make({ intakeStage: 'DA_NHAN' });
      const { created } = await suspend({ incidentId, ...FULL });
      expect(created).toBe(true);
    });

    it('an incident that does not exist, or is deleted, is not found (404)', async () => {
      const deleted = await make({ deletedAt: new Date() });
      for (const incidentId of [`${tag}-nothing`, deleted]) {
        expect(await refusal(suspend({ incidentId, ...FULL }))).toEqual({
          status: 404,
          code: STAY_ERROR.RECORD_NOT_FOUND,
          details: [{ recordKind: 'INCIDENT' }],
        });
      }
      expect(await entriesOf(deleted)).toHaveLength(0);
    });
  });

  describe('one transaction (AC-22)', () => {
    /** The caller's transaction client, except that one model method fails. */
    const failingAt =
      (
        model: 'stayEntry' | 'stayEntryChange' | 'incidentStatusHistory',
        method: string,
      ) =>
      (tx: Prisma.TransactionClient): Prisma.TransactionClient =>
        new Proxy(tx, {
          get(target, property, receiver) {
            const value = Reflect.get(target, property, receiver) as unknown;
            if (property !== model) return value;
            return new Proxy(value as object, {
              get(delegate, name, delegateReceiver) {
                if (name === method)
                  return () =>
                    Promise.reject(
                      new Error(`forced failure at ${model}.${method}`),
                    );
                return Reflect.get(delegate, name, delegateReceiver) as unknown;
              },
            });
          },
        });

    it.each([
      ['stayEntry', 'create'],
      ['stayEntryChange', 'create'],
      ['incidentStatusHistory', 'create'],
    ] as const)(
      'a failure at %s.%s leaves the incident, its history, the audit and the code counter as they were',
      async (model, method) => {
        const incidentId = await make();
        const before = await footprint(incidentId);
        await expect(
          scratch.db.$transaction((tx) =>
            service.suspendIncident(
              failingAt(model, method)(tx),
              { incidentId, ...FULL },
              actor(),
              NOW,
            ),
          ),
        ).rejects.toThrow(`forced failure at ${model}.${method}`);
        const after = await footprint(incidentId);
        expect(after).toEqual(before);
        expect(after.incident.status).toBe(S.DA_PHAN_CONG);
      },
    );
  });

  describe('two commands at once (AC-25, E-08)', () => {
    it("two suspensions of one incident at the same time: one wins, the other is refused with the winner's code", async () => {
      const incidentId = await make();
      const outcomes = await Promise.allSettled([
        suspend({ incidentId, ...FULL }),
        suspend({ incidentId, ...FULL }),
      ]);
      const won = outcomes.filter((o) => o.status === 'fulfilled');
      const lost = outcomes.filter((o) => o.status === 'rejected');
      expect(won).toHaveLength(1);
      expect(lost).toHaveLength(1);
      const entries = await entriesOf(incidentId);
      expect(entries).toHaveLength(1);
      const reason = lost[0].reason as {
        getResponse(): { code: string; details: unknown[] };
      };
      expect(reason.getResponse()).toEqual({
        code: STAY_ERROR.RECORD_ALREADY_IN_REGISTER,
        details: [{ entryId: entries[0].id, code: entries[0].code }],
      });
      expect(await historyOf(incidentId)).toHaveLength(1);
    });

    it("the second command waits on the row lock: it reads the first one's entry, even when it started before that entry was written", async () => {
      const incidentId = await make();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      let firstReachedTheEntry!: () => void;
      const reached = new Promise<void>(
        (resolve) => (firstReachedTheEntry = resolve),
      );
      /** The first command stops just before it writes its entry, holding whatever it holds. */
      const paused = (tx: Prisma.TransactionClient): Prisma.TransactionClient =>
        new Proxy(tx, {
          get(target, property, receiver) {
            const value = Reflect.get(target, property, receiver) as unknown;
            if (property !== 'stayEntry') return value;
            return new Proxy(value as object, {
              get(delegate, name, delegateReceiver) {
                const method = Reflect.get(
                  delegate,
                  name,
                  delegateReceiver,
                ) as unknown;
                if (name !== 'create') return method;
                return async (args: unknown) => {
                  firstReachedTheEntry();
                  await gate;
                  return (
                    delegate as { create(a: unknown): Promise<unknown> }
                  ).create(args);
                };
              },
            });
          },
        });

      const first = scratch.db.$transaction(
        (tx) =>
          service.suspendIncident(
            paused(tx),
            { incidentId, ...FULL },
            actor(),
            NOW,
          ),
        { timeout: 60_000 },
      );
      await reached;
      const second = suspend({ incidentId, ...FULL }).then(
        () => 'second won' as const,
        (e: Error & { getResponse?: () => { code: string } }) =>
          e.getResponse?.().code ?? e.message,
      );
      // The second command is now either waiting on the lock, or (without one) running on.
      await new Promise((resolve) => setTimeout(resolve, 500));
      release();
      await expect(first).resolves.toMatchObject({ created: true });
      expect(await second).toBe(STAY_ERROR.RECORD_ALREADY_IN_REGISTER);
      expect(await entriesOf(incidentId)).toHaveLength(1);
    });

    it('two commands that both read the same stamp: the loser is refused as changed (409), not given a second entry', async () => {
      const incidentId = await make();
      const seen = (await stored(incidentId)).updatedAt.toISOString();
      const outcomes = await Promise.allSettled([
        suspend({ incidentId, ...FULL, expectedUpdatedAt: seen }),
        suspend({ incidentId, ...FULL, expectedUpdatedAt: seen }),
      ]);
      const lost = outcomes.filter(
        (o): o is PromiseRejectedResult => o.status === 'rejected',
      );
      expect(lost).toHaveLength(1);
      expect(
        (lost[0].reason as { getResponse(): { code: string } }).getResponse()
          .code,
      ).toBe(STAY_ERROR.RECORD_CHANGED);
      expect(await entriesOf(incidentId)).toHaveLength(1);
    });
  });

  describe('"Lần thứ" and the counter column (BR-07, AC-31)', () => {
    /** What the restoration of Task 14 will do, done by hand: the entry ends, the incident leaves the suspension. */
    const restoreByHand = async (incidentId: string, entry: StayEntry) => {
      await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: { status: 'RESTORED', endedAt: new Date() },
      });
      await scratch.db.incident.update({
        where: { id: incidentId },
        data: { status: S.DANG_XAC_MINH },
      });
    };

    it('a second suspension after a restoration is "Lần thứ 2", the counter column is 2, the first entry is unchanged', async () => {
      const incidentId = await make();
      const first = await suspend({ incidentId, ...FULL });
      expect(first.entry.sequenceNo).toBe(1);
      expect((await stored(incidentId)).soLanTamDinhChiVV).toBe(1);
      await restoreByHand(incidentId, first.entry);
      const firstEnded = await scratch.db.stayEntry.findUniqueOrThrow({
        where: { id: first.entry.id },
      });

      const second = await suspend({
        incidentId,
        decisionNumber: '20/QĐ-TĐC',
        decisionDate: day('2096-07-01'),
        reasonCodes: ['CAN_CU_KHAC'],
        legalBasisClause: 'Điều 148',
      });
      expect(second.entry.id).not.toBe(first.entry.id);
      expect(second.entry).toMatchObject({
        sequenceNo: 2,
        status: 'ACTIVE',
        previousStatus: S.DANG_XAC_MINH,
        decisionNumber: '20/QĐ-TĐC',
      });
      expect(second.entry.code).not.toBe(first.entry.code);
      expect(await stored(incidentId)).toMatchObject({
        status: S.TAM_DINH_CHI,
        soLanTamDinhChiVV: 2,
        soQuyetDinhTamDinhChiVV: '20/QĐ-TĐC',
      });
      expect(
        await scratch.db.stayEntry.findUniqueOrThrow({
          where: { id: first.entry.id },
        }),
      ).toEqual(firstEnded);
    });

    it('the counter column of the record wins when it is ahead of the entries: 5 on the record gives "Lần thứ 6"', async () => {
      const incidentId = await make({ soLanTamDinhChiVV: 5 });
      const { entry } = await suspend({ incidentId, ...FULL });
      expect(entry.sequenceNo).toBe(6);
      expect((await stored(incidentId)).soLanTamDinhChiVV).toBe(6);
    });

    it('the entries win when they are ahead of the column, ended and merged ones included; the column never goes down', async () => {
      const incidentId = await make({
        status: S.DANG_XAC_MINH,
        soLanTamDinhChiVV: 0,
      });
      for (const status of ['RESTORED', 'MERGED', 'RECONCILED'] as const) {
        await scratch.db.stayEntry.create({
          data: {
            code: `${tag}-${status}-${incidentId}`,
            register: 'SUSPENSION',
            recordKind: 'INCIDENT',
            incidentId,
            source: 'LEGACY',
            status,
            everLinked: true,
          },
        });
      }
      const { entry } = await suspend({ incidentId, ...FULL });
      expect(entry.sequenceNo).toBe(4);
      expect((await stored(incidentId)).soLanTamDinhChiVV).toBe(4);
    });
  });

  describe('the request key (AC-16, E-16)', () => {
    it('the same request key sent twice gives the same entry and writes nothing the second time', async () => {
      const incidentId = await make();
      const key = `${tag}-again`;
      const first = await suspend({ incidentId, ...FULL, requestKey: key });
      const afterFirst = await footprint(incidentId);
      const second = await suspend({
        incidentId,
        ...FULL,
        requestKey: key,
        // The form the person resent still carries the stamp read before the first send.
        expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
      });
      expect(second).toEqual({ entry: first.entry, created: false });
      expect(await footprint(incidentId)).toEqual(afterFirst);
      expect(await changesOf(first.entry.id)).toHaveLength(1);
    });

    it('the same request key sent twice at the same time gives one entry to both', async () => {
      const incidentId = await make();
      const key = `${tag}-twin`;
      const [a, b] = await Promise.all([
        suspend({ incidentId, ...FULL, requestKey: key }),
        suspend({ incidentId, ...FULL, requestKey: key }),
      ]);
      expect(a.entry.id).toBe(b.entry.id);
      expect([a.created, b.created].sort()).toEqual([false, true]);
      expect(await entriesOf(incidentId)).toHaveLength(1);
    });

    it('a request key already used for another incident is refused, nothing written', async () => {
      const key = `${tag}-other`;
      await suspend({ incidentId: await make(), ...FULL, requestKey: key });
      const incidentId = await make();
      const before = await footprint(incidentId);
      expect(
        await refusal(suspend({ incidentId, ...FULL, requestKey: key })),
      ).toEqual({
        status: 409,
        code: STAY_ERROR.REQUEST_KEY_REUSED,
        details: [],
      });
      expect(await footprint(incidentId)).toEqual(before);
    });
  });
  describe('a later suspension does not inherit the decision of an earlier one (review fix)', () => {
    /** An incident that was suspended once and restored: the legacy columns still hold that first decision. */
    const restoredOnce = async () => {
      const incidentId = await make({
        status: S.DANG_XAC_MINH,
        soLanTamDinhChiVV: 1,
        soQuyetDinhTamDinhChiVV: '1/QĐ-FIRST',
        ngayTamDinhChiVV: new Date(`${EARLIER_YEAR}-06-01T00:00:00.000Z`),
        lyDoTamDinhChiVuViec: ['BAT_KHA_KHANG'],
        canCuTamDinhChi: 'first basis',
      });
      await scratch.db.stayEntry.create({
        data: {
          code: `${tag}-first-${incidentId}`,
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          incidentId,
          source: 'FROM_INCIDENT',
          status: 'RESTORED',
          decisionNumber: '1/QĐ-FIRST',
          everLinked: true,
        },
      });
      return incidentId;
    };

    it('without a decision number: the entry has none, is flagged, takes the year of the clock, and the legacy columns follow the entry', async () => {
      const incidentId = await restoredOnce();
      const { entry } = await suspend({ incidentId });
      expect(entry).toMatchObject({
        sequenceNo: 2,
        decisionNumber: null,
        decisionDate: null,
        reasonCodes: [],
        legalBasisClause: null,
        missingInfo: true,
        missingDecision: true,
      });
      expect(entry.code).toMatch(CODE_PATTERN);
      expect(await stored(incidentId)).toMatchObject({
        status: S.TAM_DINH_CHI,
        soLanTamDinhChiVV: 2,
        soQuyetDinhTamDinhChiVV: null,
        ngayTamDinhChiVV: null,
        lyDoTamDinhChiVuViec: [],
        canCuTamDinhChi: null,
      });
    });

    it('with a decision number: the entry takes the one given', async () => {
      const incidentId = await restoredOnce();
      const { entry } = await suspend({ incidentId, ...FULL });
      expect(entry).toMatchObject({
        sequenceNo: 2,
        decisionNumber: '12/QĐ-TĐC',
        missingInfo: false,
      });
      expect(entry.decisionDate?.toISOString()).toBe(DAY_ISO);
    });

    it('a counter above zero alone (no entry yet) is enough not to inherit', async () => {
      const incidentId = await make({
        status: S.DANG_XAC_MINH,
        soLanTamDinhChiVV: 1,
        soQuyetDinhTamDinhChiVV: '1/QĐ-FIRST',
      });
      const { entry } = await suspend({ incidentId });
      expect(entry.decisionNumber).toBeNull();
    });

    it('the first suspension falls back to a stored decision date verbatim in the legacy column, date-only in the entry', async () => {
      const storedAt = new Date('2096-02-02T09:30:00.000Z');
      const incidentId = await make({
        soQuyetDinhTamDinhChiVV: '77/QĐ-OLD',
        ngayTamDinhChiVV: storedAt,
      });
      const { entry } = await suspend({ incidentId });
      expect(entry.decisionDate?.toISOString()).toBe(
        '2096-02-02T00:00:00.000Z',
      );
      expect((await stored(incidentId)).ngayTamDinhChiVV?.toISOString()).toBe(
        storedAt.toISOString(),
      );
    });
  });

  describe('empty strings are nothing (review fix)', () => {
    it('an empty custody unit or officer takes the default; an empty basis is written "" to the legacy column as the old path did, null on the entry', async () => {
      const incidentId = await make({ canCuTamDinhChi: 'old basis' });
      const { entry } = await suspend({
        incidentId,
        ...FULL,
        assignedTeamId: '',
        custodyOfficerId: '  ',
        legalBasisClause: '',
        legalBasisContent: undefined,
      });
      expect(entry).toMatchObject({
        assignedTeamId: id.team,
        custodyOfficerId: id.investigator,
        legalBasisClause: null,
        legalBasisContent: null,
        missingInfo: true,
      });
      expect((await stored(incidentId)).canCuTamDinhChi).toBe('');
    });
  });

  describe("unique violations are the register's codes, and the caller's transaction lives on (review fix)", () => {
    /** The caller's client, with a hook run just before `stayEntry.create`. */
    const beforeCreate =
      (hook: () => Promise<void>) =>
      (tx: Prisma.TransactionClient): Prisma.TransactionClient =>
        new Proxy(tx, {
          get(target, property, receiver) {
            const value = Reflect.get(target, property, receiver) as unknown;
            if (property !== 'stayEntry') return value;
            return new Proxy(value as object, {
              get(delegate, name, delegateReceiver) {
                const method = Reflect.get(
                  delegate,
                  name,
                  delegateReceiver,
                ) as unknown;
                if (name !== 'create') return method;
                return async (args: unknown) => {
                  await hook();
                  return (
                    delegate as { create(a: unknown): Promise<unknown> }
                  ).create(args);
                };
              },
            });
          },
        });

    it("another writer opens an ACTIVE entry after the check: refused with that entry's code, not a server error; the transaction goes on", async () => {
      const incidentId = await make();
      const otherCode = `${tag}-other-writer`;
      // The other writer does not take the incident's row lock; its insert commits on its own connection.
      const otherWriter = () =>
        scratch.pg
          .query(
            `INSERT INTO stay_entries (id, code, register, "recordKind", "incidentId", source, status, "assignedTeamId", "updatedAt")
             VALUES ($1, $1, 'SUSPENSION', 'INCIDENT', $2, 'LEGACY', 'ACTIVE', $3, now())`,
            [otherCode, incidentId, id.team],
          )
          .then(() => undefined);
      const counterBefore = await counterOfOwnYear();
      const outcome = await scratch.db.$transaction(async (tx) => {
        const refused = await refusal(
          service.suspendIncident(
            beforeCreate(otherWriter)(tx),
            { incidentId, ...FULL },
            actor(),
            NOW,
          ),
        );
        // The caller's transaction is still usable after the mapped error.
        const status = (
          await tx.incident.findUniqueOrThrow({ where: { id: incidentId } })
        ).status;
        return { refused, status };
      });
      expect(outcome.refused).toEqual({
        status: 409,
        code: STAY_ERROR.RECORD_ALREADY_IN_REGISTER,
        details: [{ entryId: otherCode, code: otherCode }],
      });
      expect(outcome.status).toBe(S.DA_PHAN_CONG);
      // The number taken for the failed entry went back with it.
      expect(await counterOfOwnYear()).toBe(counterBefore);
      expect((await stored(incidentId)).status).toBe(S.DA_PHAN_CONG);
      expect(await historyOf(incidentId)).toHaveLength(0);
    });

    it('the same request key for two incidents at the same time: one entry, the other is refused as a reused key', async () => {
      const key = `${tag}-two-incidents`;
      const first = await make();
      const second = await make();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      let reached!: () => void;
      const atCreate = new Promise<void>((resolve) => (reached = resolve));
      // The first command stops just before its entry, after checking the key; the second checks the key meanwhile.
      const firstRun = scratch.db.$transaction(
        (tx) =>
          service.suspendIncident(
            beforeCreate(async () => {
              reached();
              await gate;
            })(tx),
            { incidentId: first, ...FULL, requestKey: key },
            actor(),
            NOW,
          ),
        { timeout: 60_000 },
      );
      await atCreate;
      const secondRun = suspend({
        incidentId: second,
        ...FULL,
        requestKey: key,
      }).then(
        () => 'second won',
        (e: Error & { getResponse?: () => { code: string } }) =>
          e.getResponse?.().code ?? e.message,
      );
      await new Promise((resolve) => setTimeout(resolve, 500));
      release();
      await expect(firstRun).resolves.toMatchObject({ created: true });
      expect(await secondRun).toBe(STAY_ERROR.REQUEST_KEY_REUSED);
      expect(
        await scratch.db.stayEntry.count({ where: { requestKey: key } }),
      ).toBe(1);
      expect((await stored(second)).status).toBe(S.DA_PHAN_CONG);
    });

    it('a request key held by another kind of entry of the same incident is not a replay: refused', async () => {
      const incidentId = await make();
      const key = `${tag}-manual-key`;
      await scratch.db.stayEntry.create({
        data: {
          code: `${tag}-manual-${incidentId}`,
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          incidentId,
          source: 'MANUAL',
          status: 'RESTORED',
          requestKey: key,
          everLinked: true,
        },
      });
      const before = await footprint(incidentId);
      expect(
        await refusal(suspend({ incidentId, ...FULL, requestKey: key })),
      ).toEqual({
        status: 409,
        code: STAY_ERROR.REQUEST_KEY_REUSED,
        details: [],
      });
      expect(await footprint(incidentId)).toEqual(before);
    });
  });

  // ── Restoration of an incident (Task 14) ──────────────────────────────────────────────────────────────────────────
  //
  // Expected values come from the SPEC (L5, BR-05, BR-30, K-04, AC-32/33/34/37, E-08) and the approved scenario V-19
  // (QĐ 05/12/2026 → hạn 04/01/2027), not from running the code.

  /** A restoration as the dialog sends it, decided after the suspension decision of 10/03/2096 and before the clock. */
  const RESTORE = {
    restoreDecisionNumber: '  5/QĐ-PH  ',
    restoreDecisionDate: day('2096-04-01'),
    restoreBasis: '  Điều 149 BLTTHS 2015  ',
    restoreResult: 'DANG_XAC_MINH',
    note: 'restore it',
  } satisfies Partial<RestoreIncidentInput>;

  const restore = (
    input: RestoreIncidentInput,
    client: {
      $transaction: ScratchDatabase['db']['$transaction'];
    } = scratch.db,
  ) =>
    client.$transaction((tx: Prisma.TransactionClient) =>
      service.restoreIncident(tx, input, actor(), NOW),
    );

  const entryOf = (entryId: string) =>
    scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });

  /**
   * An incident in Tạm đình chỉ with its ACTIVE entry, written by hand: the status before, the decision date and the
   * incident's own columns are the test's to choose (data loaded from legacy, a status before that BR-05 maps).
   */
  const suspendedByHand = async (
    over: {
      incident?: Partial<Prisma.IncidentUncheckedCreateInput>;
      entry?: Partial<Prisma.StayEntryUncheckedCreateInput>;
    } = {},
  ) => {
    const incidentId = await make({ status: S.TAM_DINH_CHI, ...over.incident });
    const entry = await scratch.db.stayEntry.create({
      data: {
        code: `${tag}-hand-${incidentId}`,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        incidentId,
        source: 'LEGACY',
        everLinked: true,
        previousStatus: S.DANG_XAC_MINH,
        decisionNumber: '9/QĐ-TĐC',
        decisionDate: day('2096-03-10'),
        ...over.entry,
      },
    });
    return { incidentId, entry };
  };

  /** A confirmed flow whose verified step keeps the incident's deadline (`RecordDeadlineWriter.isManaged`). */
  const manageDeadlineByFlow = async (incidentId: string, dueAt: Date) => {
    const { db } = scratch;
    const flow = await db.procFlow.create({
      data: {
        recordKind: 'INCIDENT',
        name: `${tag} flow ${incidentId}`,
        createdById: id.officer,
        updatedById: id.officer,
      },
    });
    const version = await db.procFlowVersion.create({
      data: {
        flowId: flow.id,
        versionNo: 1,
        status: 'PUBLISHED',
        createdById: id.officer,
      },
    });
    const step = await db.procFlowStep.create({
      data: {
        versionId: version.id,
        stepKey: 's1',
        order: 1,
        name: 'Verify',
        durationValue: 10,
        durationUnit: 'DAY',
        anchor: 'RECEIVED',
        redDays: 1,
        yellowDays: 2,
        greenDays: 3,
        setsRecordDeadline: true,
        legalVerifiedAt: new Date(),
      },
    });
    const recordFlow = await db.procRecordFlow.create({
      data: {
        recordKind: 'INCIDENT',
        recordId: incidentId,
        incidentId,
        flowId: flow.id,
        versionId: version.id,
        match: 'MANUAL',
        confirmed: true,
      },
    });
    await db.procRecordStep.create({
      data: {
        recordFlowId: recordFlow.id,
        recordKind: 'INCIDENT',
        recordId: incidentId,
        stepId: step.id,
        stepKey: 's1',
        order: 1,
        regulatoryDueAt: dueAt,
      },
    });
  };

  describe('restoring an incident goes back to the status before (L5, AC-32, AC-33, K-04)', () => {
    it.each([S.DANG_XAC_MINH, S.DA_PHAN_CONG])(
      'suspended from %s and restored: back to it, the marker row then the status row 1 ms later, the entry RESTORED',
      async (from) => {
        const incidentId = await make({ status: from });
        const suspended = await suspend({ incidentId, ...FULL });
        const result = await restore({ incidentId, ...RESTORE });

        expect(result.applied).toBe(true);
        expect(result.status).toBe(from);
        expect((await stored(incidentId)).status).toBe(from);

        const history = await historyOf(incidentId);
        expect(history).toHaveLength(3);
        const [, marker, back] = history;
        expect(marker).toMatchObject({
          fromStatus: S.TAM_DINH_CHI,
          toStatus: S.PHUC_HOI_NGUON_TIN,
          changedById: id.officer,
          note: 'restore it',
        });
        expect(back).toMatchObject({
          fromStatus: S.PHUC_HOI_NGUON_TIN,
          toStatus: from,
          changedById: id.officer,
        });
        expect(back.createdAt.getTime() - marker.createdAt.getTime()).toBe(1);
        // The marker comes after the suspension row, whatever the clocks of the server and the database say.
        expect(marker.createdAt.getTime()).toBeGreaterThan(
          history[0].createdAt.getTime(),
        );

        const entry = await entryOf(suspended.entry.id);
        expect(entry).toMatchObject({
          status: 'RESTORED',
          restoreDecisionNumber: '5/QĐ-PH',
          restoreBasis: 'Điều 149 BLTTHS 2015',
          restoreResult: 'DANG_XAC_MINH',
        });
        expect(entry.restoreDecisionDate?.toISOString()).toBe(
          '2096-04-01T00:00:00.000Z',
        );
        expect(entry.endedAt?.toISOString()).toBe(NOW.toISOString());
        expect(result.entry).toEqual(entry);
      },
    );

    it.each([
      [S.QUA_HAN, true, S.DA_PHAN_CONG],
      [S.QUA_HAN, false, S.DANG_XAC_MINH],
      [S.PHUC_HOI_NGUON_TIN, true, S.DA_PHAN_CONG],
      [S.PHUC_HOI_NGUON_TIN, false, S.DANG_XAC_MINH],
    ] as const)(
      'status before %s, investigator %s: restored to %s (AC-33, E-18)',
      async (previousStatus, withInvestigator, expected) => {
        const { incidentId } = await suspendedByHand({
          incident: withInvestigator ? {} : { investigatorId: null },
          entry: { previousStatus },
        });
        const result = await restore({ incidentId, ...RESTORE });
        expect(result.status).toBe(expected);
        expect((await stored(incidentId)).status).toBe(expected);
        expect((await historyOf(incidentId)).map((h) => h.toStatus)).toEqual([
          S.PHUC_HOI_NGUON_TIN,
          expected,
        ]);
      },
    );

    it('the status before unknown (legacy load): refused until the person chooses, nothing written; then the choice is taken', async () => {
      const { incidentId, entry } = await suspendedByHand({
        entry: { previousStatus: null },
      });
      const before = await footprint(incidentId);
      expect(await refusal(restore({ incidentId, ...RESTORE }))).toEqual({
        status: 400,
        code: STAY_ERROR.RESTORE_TARGET_REQUIRED,
        details: [],
      });
      expect(await footprint(incidentId)).toEqual(before);

      const result = await restore({
        incidentId,
        ...RESTORE,
        chosenStatus: S.DA_PHAN_CONG,
      });
      expect(result.status).toBe(S.DA_PHAN_CONG);
      expect((await entryOf(entry.id)).status).toBe('RESTORED');
    });
  });

  describe('the deadline and the columns of the incident after restoration (BR-30, AC-34, BR-21)', () => {
    it('V-19: QĐ phục hồi 05/12/2026 gives the deadline 04/01/2027; the restoration columns and the result are written, nothing else', async () => {
      const { incidentId } = await suspendedByHand({
        entry: { decisionDate: day('2026-11-01') },
      });
      const before = await stored(incidentId);
      await restore({
        incidentId,
        ...RESTORE,
        restoreDecisionDate: day('2026-12-05'),
        restoreResult: 'TAM_DINH_CHI_LAI',
      });
      const after = await stored(incidentId);
      expect(after.deadline?.toISOString()).toBe('2027-01-04T00:00:00.000Z');
      expect(after).toMatchObject({
        status: S.DANG_XAC_MINH,
        soQuyetDinhPhucHoiVV: '5/QĐ-PH',
        ketQuaPhucHoiVuViec: 'TAM_DINH_CHI_LAI',
      });
      expect(after.ngayPhucHoiVV?.toISOString()).toBe(
        '2026-12-05T00:00:00.000Z',
      );
      expect(changedColumns(before, after)).toEqual(
        [
          'deadline',
          'ketQuaPhucHoiVuViec',
          'ngayPhucHoiVV',
          'soQuyetDinhPhucHoiVV',
          'status',
          'updatedAt',
        ].sort(),
      );
    });

    it('the number of days is the active version of THOI_HAN_PHUC_HOI, not a constant: 45 days gives 45 days', async () => {
      const { incidentId } = await suspendedByHand();
      // A later version of the suite's own (under the shared turn), deleted right after; a crash leaves it to the
      // suite's own afterAll and to the sweep of the next run, never to anybody else.
      const replaced = await replaceOwnDeadlineRule(
        scratch,
        tag,
        'THOI_HAN_PHUC_HOI',
        45,
      );
      try {
        await restore({ incidentId, ...RESTORE });
      } finally {
        await replaced.undo();
      }
      expect((await stored(incidentId)).deadline?.toISOString()).toBe(
        '2096-05-16T00:00:00.000Z',
      );
    });

    it('no active version of THOI_HAN_PHUC_HOI: the restoration fails loud and writes nothing, never a guessed deadline', async () => {
      const { incidentId } = await suspendedByHand();
      const before = await footprint(incidentId);
      // A database without any active version cannot be made on the shared scratch database without touching other
      // suites' rows: the rules source answers as `DeadlineRulesService.getActive` does then (null). Everything else is
      // real.
      const withoutRule = new StayRegisterService(
        new AuditService(scratch.db as never),
        { getActive: () => Promise.resolve(null) } as never,
        new RecordDeadlineWriter(scratch.db as never, {} as never),
      );
      const failure = await scratch.db
        .$transaction((tx) =>
          withoutRule.restoreIncident(
            tx,
            { incidentId, ...RESTORE },
            actor(),
            NOW,
          ),
        )
        .catch((e: unknown) => e);
      expect((failure as { getStatus(): number }).getStatus()).toBe(500);
      expect(await footprint(incidentId)).toEqual(before);
    });

    it('an incident whose processing flow keeps the deadline: the register does not write the deadline, the rest is written', async () => {
      const { incidentId, entry } = await suspendedByHand();
      await manageDeadlineByFlow(
        incidentId,
        new Date('2096-06-30T16:59:59.999Z'),
      );
      const before = await stored(incidentId);
      await restore({ incidentId, ...RESTORE });
      const after = await stored(incidentId);
      expect(after.deadline?.toISOString()).toBe(
        before.deadline?.toISOString(),
      );
      expect(after).toMatchObject({
        status: S.DANG_XAC_MINH,
        soQuyetDinhPhucHoiVV: '5/QĐ-PH',
      });
      expect(
        (
          (await entryOf(entry.id)).recordSnapshot as {
            deadlineWritten: boolean;
          }
        ).deadlineWritten,
      ).toBe(false);
    });
  });

  describe('what the restoration keeps for its undo, its history and its audit (F9, BR-35, BR-24)', () => {
    it('the entry keeps the record as it was (status, deadline, old columns) and the ids of the two history rows', async () => {
      const { incidentId, entry } = await suspendedByHand({
        incident: {
          deadline: new Date('2096-05-01T00:00:00.000Z'),
          soQuyetDinhPhucHoiVV: '1/QĐ-PH-OLD',
          ngayPhucHoiVV: new Date('2095-01-02T00:00:00.000Z'),
          ketQuaPhucHoiVuViec: 'CHUYEN_CO_QUAN_KHAC',
        },
      });
      await restore({ incidentId, ...RESTORE, requestKey: `${tag}-snap` });
      const history = await historyOf(incidentId);
      const ended = await entryOf(entry.id);
      expect(ended.recordSnapshot).toEqual({
        action: 'RESTORE',
        status: S.TAM_DINH_CHI,
        deadline: '2096-05-01T00:00:00.000Z',
        deadlineWritten: true,
        deadlineRuleVersionId: id.restoreRule,
        columns: {
          soQuyetDinhPhucHoiVV: '1/QĐ-PH-OLD',
          ngayPhucHoiVV: '2095-01-02T00:00:00.000Z',
          ketQuaPhucHoiVuViec: 'CHUYEN_CO_QUAN_KHAC',
          ngayGiaiQuyet: null,
        },
        restoredTo: S.DANG_XAC_MINH,
        historyIds: history.map((h) => h.id),
        requestKey: `${tag}-snap`,
      });
    });

    it('one change row of the entry, one audit line of the incident like the legacy one, one of the entry, metadata only', async () => {
      const { incidentId, entry } = await suspendedByHand();
      await restore({ incidentId, ...RESTORE });

      const changes = await changesOf(entry.id);
      expect(changes).toHaveLength(1);
      expect(changes[0]).toMatchObject({
        kind: 'RESTORE',
        changedById: id.officer,
        oldValue: { status: 'ACTIVE' },
        newValue: { status: 'RESTORED', recordStatus: S.DANG_XAC_MINH },
      });

      const incidentAudits = await auditsOf([incidentId]);
      expect(incidentAudits).toHaveLength(1);
      expect(incidentAudits[0]).toMatchObject({
        userId: id.officer,
        action: 'INCIDENT_STATUS_CHANGED',
        subject: 'Incident',
        ipAddress: '10.0.0.7',
        userAgent: 'jest',
      });
      expect(incidentAudits[0].metadata).toEqual({
        from: S.TAM_DINH_CHI,
        through: S.PHUC_HOI_NGUON_TIN,
        to: S.DANG_XAC_MINH,
        note: 'restore it',
        decision: { number: '5/QĐ-PH', date: '2096-04-01T00:00:00.000Z' },
        beforeDecision: { number: null },
      });

      const entryAudits = await auditsOf([entry.id]);
      expect(entryAudits).toHaveLength(1);
      expect(entryAudits[0]).toMatchObject({
        action: 'STAY_ENTRY_RESTORED',
        subject: 'SuspensionEntry',
      });
      expect(entryAudits[0].metadata).toEqual({
        code: entry.code,
        incidentId,
        recordStatus: S.DANG_XAC_MINH,
        deadlineWritten: true,
      });
    });
  });

  describe('a restoration refused writes nothing (L5 errors, AC-37, BR-05)', () => {
    it.each([
      [
        'the number',
        { restoreDecisionNumber: '   ' },
        ['restoreDecisionNumber'],
      ],
      ['the date', { restoreDecisionDate: null }, ['restoreDecisionDate']],
      ['the basis', { restoreBasis: '' }, ['restoreBasis']],
      [
        'all three',
        {
          restoreDecisionNumber: null,
          restoreDecisionDate: undefined,
          restoreBasis: undefined,
        },
        ['restoreDecisionNumber', 'restoreDecisionDate', 'restoreBasis'],
      ],
    ])('without %s: refused cell by cell', async (_what, blank, fields) => {
      const { incidentId } = await suspendedByHand();
      const before = await footprint(incidentId);
      expect(
        await refusal(restore({ incidentId, ...RESTORE, ...blank })),
      ).toEqual({
        status: 400,
        code: STAY_ERROR.REQUIRED_FIELD_MISSING,
        details: fields.map((field) => ({ field })),
      });
      expect(await footprint(incidentId)).toEqual(before);
    });

    it.each([
      ['after today', day('2097-01-01'), STAY_ERROR.DECISION_DATE_IN_FUTURE],
      [
        'before the suspension decision',
        day('2096-03-09'),
        STAY_ERROR.RESTORE_DATE_BEFORE_DECISION,
      ],
      ['not a date', new Date('not a date'), STAY_ERROR.DATE_INVALID],
    ])(
      'a restoration decision date %s is refused beside its cell',
      async (_what, restoreDecisionDate, code) => {
        const { incidentId } = await suspendedByHand();
        const before = await footprint(incidentId);
        expect(
          await refusal(
            restore({ incidentId, ...RESTORE, restoreDecisionDate }),
          ),
        ).toEqual({
          status: 400,
          code,
          details: [{ field: 'restoreDecisionDate' }],
        });
        expect(await footprint(incidentId)).toEqual(before);
      },
    );

    it('the same day as the suspension decision, and today, are allowed', async () => {
      for (const restoreDecisionDate of [
        day('2096-03-10'),
        day('2096-12-14'),
      ]) {
        const { incidentId } = await suspendedByHand();
        const result = await restore({
          incidentId,
          ...RESTORE,
          restoreDecisionDate,
        });
        expect(result.applied).toBe(true);
      }
    });

    it('the incident no longer in Tạm đình chỉ (data out of step): refused naming its status now', async () => {
      const { incidentId } = await suspendedByHand({
        incident: { status: S.DANG_XAC_MINH },
      });
      const before = await footprint(incidentId);
      expect(await refusal(restore({ incidentId, ...RESTORE }))).toEqual({
        status: 409,
        code: STAY_ERROR.RECORD_STATUS_NOT_ALLOWED,
        details: [{ status: S.DANG_XAC_MINH, target: S.PHUC_HOI_NGUON_TIN }],
      });
      expect(await footprint(incidentId)).toEqual(before);
    });

    it('an incident in Tạm đình chỉ without an ACTIVE entry is refused (the legacy door opens one first, BR-31)', async () => {
      const incidentId = await make({ status: S.TAM_DINH_CHI });
      const before = await footprint(incidentId);
      expect(await refusal(restore({ incidentId, ...RESTORE }))).toEqual({
        status: 409,
        code: STAY_ERROR.RECORD_NOT_IN_REGISTER,
        details: [{ recordKind: 'INCIDENT' }],
      });
      expect(await footprint(incidentId)).toEqual(before);
    });

    it('the entry named by the dialog must be an entry of this incident, and ACTIVE', async () => {
      const { incidentId } = await suspendedByHand();
      const other = await suspendedByHand();
      const ended = await scratch.db.stayEntry.create({
        data: {
          code: `${tag}-ended-${incidentId}`,
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          incidentId,
          source: 'LEGACY',
          status: 'RESTORED',
          everLinked: true,
        },
      });
      const before = await footprint(incidentId);
      expect(
        await refusal(
          restore({ incidentId, ...RESTORE, entryId: other.entry.id }),
        ),
      ).toEqual({
        status: 409,
        code: STAY_ERROR.RECORD_NOT_IN_REGISTER,
        details: [{ recordKind: 'INCIDENT' }],
      });
      expect(
        await refusal(restore({ incidentId, ...RESTORE, entryId: ended.id })),
      ).toMatchObject({
        status: 409,
        code: STAY_ERROR.TRANSITION_NOT_ALLOWED,
        details: [{ status: 'RESTORED', action: 'RESTORE' }],
      });
      expect(await footprint(incidentId)).toEqual(before);
    });

    it('a stale stamp of the incident or of the entry is refused (409) with the stored one, nothing written', async () => {
      const { incidentId, entry } = await suspendedByHand();
      const before = await footprint(incidentId);
      expect(
        await refusal(
          restore({
            incidentId,
            ...RESTORE,
            expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
          }),
        ),
      ).toEqual({
        status: 409,
        code: STAY_ERROR.RECORD_CHANGED,
        details: [{ updatedAt: before.incident.updatedAt.toISOString() }],
      });
      expect(
        await refusal(
          restore({
            incidentId,
            ...RESTORE,
            entryId: entry.id,
            expectedEntryUpdatedAt: '2020-01-01T00:00:00.000Z',
          }),
        ),
      ).toEqual({
        status: 409,
        code: STAY_ERROR.ENTRY_CHANGED,
        details: [{ updatedAt: entry.updatedAt.toISOString() }],
      });
      expect(await footprint(incidentId)).toEqual(before);

      const result = await restore({
        incidentId,
        ...RESTORE,
        expectedUpdatedAt: before.incident.updatedAt,
        entryId: entry.id,
        expectedEntryUpdatedAt: entry.updatedAt,
      });
      expect(result.applied).toBe(true);
    });

    it('an incident that does not exist, or is deleted, is not found (404)', async () => {
      const deleted = await make({ deletedAt: new Date() });
      for (const incidentId of [`${tag}-nothing`, deleted]) {
        expect(await refusal(restore({ incidentId, ...RESTORE }))).toEqual({
          status: 404,
          code: STAY_ERROR.RECORD_NOT_FOUND,
          details: [{ recordKind: 'INCIDENT' }],
        });
      }
    });

    it.each(['CHO_NHAN', 'PHAN_LOAI'] as const)(
      'a suspended incident whose intake stage is %s (not received) is refused as waiting to be received (409), nothing written',
      async (intakeStage) => {
        const { incidentId, entry } = await suspendedByHand({
          incident: { intakeStage },
        });
        const before = await footprint(incidentId);
        for (const named of [{}, { entryId: entry.id }]) {
          expect(
            await refusal(restore({ incidentId, ...RESTORE, ...named })),
          ).toEqual({
            status: 409,
            code: STAY_ERROR.RECORD_NOT_RECEIVED,
            details: [{ intakeStage }],
          });
        }
        expect(await footprint(incidentId)).toEqual(before);
      },
    );

    it('a handoff sent after the caller read the incident refuses the restoration, and the legacy route opens no entry first', async () => {
      const incidentId = await make({
        status: S.TAM_DINH_CHI,
        intakeStage: 'DA_NHAN',
      });
      const read = await stored(incidentId);
      await scratch.db.incident.update({
        where: { id: incidentId },
        data: { intakeStage: 'CHO_NHAN' },
      });
      const before = await footprint(incidentId);
      for (const expectedUpdatedAt of [undefined, read.updatedAt]) {
        expect(
          await refusal(
            restore({
              incidentId,
              ...RESTORE,
              expectedUpdatedAt,
              basisOptional: true,
              openLegacyWhenMissing: true,
              defaultTargetByInvestigator: true,
            }),
          ),
        ).toEqual({
          status: 409,
          code: STAY_ERROR.RECORD_NOT_RECEIVED,
          details: [{ intakeStage: 'CHO_NHAN' }],
        });
      }
      expect(await footprint(incidentId)).toEqual(before);
    });

    it('the legacy door may leave the basis out (BR-31): accepted, the basis stays empty', async () => {
      const { incidentId, entry } = await suspendedByHand();
      await restore({
        incidentId,
        ...RESTORE,
        restoreBasis: null,
        basisOptional: true,
      });
      expect(await entryOf(entry.id)).toMatchObject({
        status: 'RESTORED',
        restoreBasis: null,
      });
    });
  });

  describe('two restorations at once, a request sent twice, one transaction (E-08, AC-37)', () => {
    it('two people restore with the same stamp: one wins, the other is told the ENTRY changed (409, SDC-04-07)', async () => {
      const { incidentId, entry } = await suspendedByHand();
      // What the register's dialog sends: the entry the person opened and the stamp it was read with.
      const fromDialog = {
        incidentId,
        ...RESTORE,
        entryId: entry.id,
        expectedEntryUpdatedAt: entry.updatedAt,
      };
      const outcomes = await Promise.allSettled([
        restore(fromDialog),
        restore(fromDialog),
      ]);
      const lost = outcomes.filter(
        (o): o is PromiseRejectedResult => o.status === 'rejected',
      );
      expect(lost).toHaveLength(1);
      const response = lost[0].reason as {
        getStatus(): number;
        getResponse(): { code: string };
      };
      expect(response.getStatus()).toBe(409);
      expect(response.getResponse().code).toBe(STAY_ERROR.ENTRY_CHANGED);
      expect(await historyOf(incidentId)).toHaveLength(2);
    });

    it('two restorations without a stamp: one wins, the other is refused with the status now (409)', async () => {
      const { incidentId } = await suspendedByHand();
      const outcomes = await Promise.allSettled([
        restore({ incidentId, ...RESTORE }),
        restore({ incidentId, ...RESTORE }),
      ]);
      const lost = outcomes.filter(
        (o): o is PromiseRejectedResult => o.status === 'rejected',
      );
      expect(lost).toHaveLength(1);
      expect(
        (lost[0].reason as { getResponse(): unknown }).getResponse(),
      ).toEqual({
        code: STAY_ERROR.RECORD_STATUS_NOT_ALLOWED,
        details: [{ status: S.DANG_XAC_MINH, target: S.PHUC_HOI_NGUON_TIN }],
      });
      expect(await historyOf(incidentId)).toHaveLength(2);
    });

    it('the same request key sent twice gives the same entry back and writes nothing the second time', async () => {
      const { incidentId } = await suspendedByHand();
      const key = `${tag}-restore-again`;
      const first = await restore({ incidentId, ...RESTORE, requestKey: key });
      const afterFirst = await footprint(incidentId);
      const second = await restore({
        incidentId,
        ...RESTORE,
        requestKey: key,
        expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
      });
      expect(second).toEqual({
        entry: first.entry,
        status: first.status,
        applied: false,
      });
      expect(await footprint(incidentId)).toEqual(afterFirst);
    });

    it('the same request key sent twice at the same time: one restoration, one change row, both given the same entry and status', async () => {
      const { incidentId, entry } = await suspendedByHand();
      const key = `${tag}-restore-twin`;
      const [a, b] = await Promise.allSettled([
        restore({ incidentId, ...RESTORE, requestKey: key }),
        restore({ incidentId, ...RESTORE, requestKey: key }),
      ]);
      expect([a.status, b.status]).toEqual(['fulfilled', 'fulfilled']);
      const [ra, rb] = [a, b].map(
        (o) =>
          (
            o as PromiseFulfilledResult<{
              entry: StayEntry;
              status: string;
              applied: boolean;
            }>
          ).value,
      );
      expect(ra.entry.id).toBe(entry.id);
      expect(rb.entry.id).toBe(entry.id);
      expect(ra.status).toBe(rb.status);
      expect([ra.applied, rb.applied].sort()).toEqual([false, true]);
      expect(
        (await changesOf(entry.id)).filter((c) => c.kind === 'RESTORE'),
      ).toHaveLength(1);
      expect(await historyOf(incidentId)).toHaveLength(2);
    });

    it('a request key that restored another incident is refused as reused, nothing written', async () => {
      const key = `${tag}-restore-other`;
      await restore({
        incidentId: (await suspendedByHand()).incidentId,
        ...RESTORE,
        requestKey: key,
      });
      const { incidentId } = await suspendedByHand();
      const before = await footprint(incidentId);
      expect(
        await refusal(restore({ incidentId, ...RESTORE, requestKey: key })),
      ).toEqual({
        status: 409,
        code: STAY_ERROR.REQUEST_KEY_REUSED,
        details: [],
      });
      expect(await footprint(incidentId)).toEqual(before);
    });

    it('a request key that opened an entry is refused as reused for a restoration', async () => {
      const key = `${tag}-opened-then-restore`;
      const { incidentId } = await suspendedByHand({
        entry: { requestKey: key },
      });
      const before = await footprint(incidentId);
      expect(
        (await refusal(restore({ incidentId, ...RESTORE, requestKey: key })))
          .code,
      ).toBe(STAY_ERROR.REQUEST_KEY_REUSED);
      expect(await footprint(incidentId)).toEqual(before);
    });

    it('one request key for two incidents at the same time: one is restored, the other refused as reused', async () => {
      const key = `${tag}-restore-race`;
      const first = await suspendedByHand();
      const second = await suspendedByHand();
      const outcomes = await Promise.allSettled([
        restore({ incidentId: first.incidentId, ...RESTORE, requestKey: key }),
        restore({ incidentId: second.incidentId, ...RESTORE, requestKey: key }),
      ]);
      const lost = outcomes.filter(
        (o): o is PromiseRejectedResult => o.status === 'rejected',
      );
      expect(lost).toHaveLength(1);
      expect(
        (lost[0].reason as { getResponse(): { code: string } }).getResponse()
          .code,
      ).toBe(STAY_ERROR.REQUEST_KEY_REUSED);
      const statuses = [
        (await stored(first.incidentId)).status,
        (await stored(second.incidentId)).status,
      ].sort();
      expect(statuses).toEqual([S.DANG_XAC_MINH, S.TAM_DINH_CHI].sort());
    });

    it.each([
      ['stayEntryChange', 'create'],
      ['incidentStatusHistory', 'create'],
      ['stayEntry', 'update'],
    ] as const)(
      'a failure at %s.%s leaves the incident, the entry, the history and the audit as they were',
      async (model, method) => {
        const { incidentId, entry } = await suspendedByHand();
        const before = await footprint(incidentId);
        const failing = (
          tx: Prisma.TransactionClient,
        ): Prisma.TransactionClient =>
          new Proxy(tx, {
            get(target, property, receiver) {
              const value = Reflect.get(target, property, receiver) as unknown;
              if (property !== model) return value;
              return new Proxy(value as object, {
                get(delegate, name, delegateReceiver) {
                  if (name === method)
                    return () =>
                      Promise.reject(
                        new Error(`forced failure at ${model}.${method}`),
                      );
                  return Reflect.get(
                    delegate,
                    name,
                    delegateReceiver,
                  ) as unknown;
                },
              });
            },
          });
        await expect(
          scratch.db.$transaction((tx) =>
            service.restoreIncident(
              failing(tx),
              { incidentId, ...RESTORE },
              actor(),
              NOW,
            ),
          ),
        ).rejects.toThrow(`forced failure at ${model}.${method}`);
        expect(await footprint(incidentId)).toEqual(before);
        expect(await entryOf(entry.id)).toEqual(entry);
      },
    );
  });
});
