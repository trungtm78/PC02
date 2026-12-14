import { randomUUID } from 'node:crypto';
import {
  CapDoToiPham,
  CaseStatus,
  IncidentStatus,
  StayEntryStatus,
  StayImportKind,
  StayRegisterKind,
  StaySource,
  type Prisma,
} from '@prisma/client';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { ROLE_NAMES } from '../common/constants/role.constants';
import { CaseGraphAccessService } from '../reports/graph-access/case-graph-access.service';
import { PhuLuc16Service } from '../reports/phu-luc-1-6/phu-luc-1-6.service';
import {
  seedTdacBaseline,
  TDAC_PERIOD,
  type TdacBaseline,
} from '../reports/tdac/__fixtures__/tdac-baseline.fixture';
import { TdacService } from '../reports/tdac/tdac.service';
import {
  BACKFILL_KIND,
  BackfillRefusal,
  planBackfill,
  planUndoBackfill,
  runBackfill,
  undoBackfill,
  type BackfillScope,
} from './stay-backfill';
import { parseArgs, runNapSo } from './cli/nap-so-tu-ho-so';
import { STAY_CHANGE_KIND } from './stay-register.codes';

/**
 * The load of the register from the records already in Tạm đình chỉ / Đình chỉ (Tasks 96, 97; SPEC BR-28; AC-82, AC-83,
 * AC-84, AC-R01), ON REAL POSTGRESQL.
 *
 * Expected values come from the SPEC and the seed below, worked out by hand:
 *   - the dry run says how many entries it would make, by kind (3 incidents, 2 suspended cases, 2 discontinued cases),
 *     what the records lack, and "4/7 entries have no limitation until the classification is added"; it writes nothing;
 *   - the load gives each of the seven records exactly one ACTIVE entry of source LEGACY in the register of its status,
 *     the status before from the LATEST history row into it (empty when there is none), the team and investigator of the
 *     record, "Lần thứ" = the counter as it is (1 at least), a code of the year of the decision date (the year of the
 *     clock when there is none); a second run makes none; the columns of every record are as they were;
 *   - the undo takes back exactly the entries of the batch that nobody has worked on, and touches nothing else.
 *
 * The suite scopes the load to its own records (the cluster's other rows are not its business) and owns the code counter
 * of the year 2089 of both registers.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const OWN_YEAR = 2089;
/** The clock of the load: 10:00 on 31 Dec 2089 in Việt Nam. */
const NOW = new Date('2089-12-31T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** The tables a dry run must leave exactly as they are. */
const TABLES = [
  'stay_entries',
  'stay_entry_changes',
  'stay_import_batches',
  'stay_import_batch_rows',
  'stay_code_counters',
  'audit_logs',
  'incidents',
  'cases',
  'incident_status_history',
  'case_status_history',
];

run('Loading the registers from the records on PostgreSQL', () => {
  jest.setTimeout(180_000);
  let scratch: ScratchDatabase;
  const tag = `bf-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const rec: Record<string, string> = {};
  let roleCreated = false;

  const scope = (): BackfillScope => ({
    incidentIds: ['I1', 'I2', 'I3', 'I4', 'I5'].map((key) => rec[key]),
    caseIds: ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'].map((key) => rec[key]),
  });
  const rowCounts = async (): Promise<Record<string, number>> => {
    const out: Record<string, number> = {};
    for (const table of TABLES) {
      const [row] = await scratch.db.$queryRawUnsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM "${table}"`,
      );
      out[table] = row.n;
    }
    return out;
  };
  /** Every column of the seven records, as a JSON string: what "the records are as they were" compares. */
  const recordsSnapshot = async () =>
    JSON.stringify({
      incidents: await scratch.db.incident.findMany({
        where: { id: { in: scope().incidentIds as string[] } },
        orderBy: { code: 'asc' },
      }),
      cases: await scratch.db.case.findMany({
        where: { id: { in: scope().caseIds as string[] } },
        orderBy: { name: 'asc' },
      }),
    });
  const entriesOf = (recordId: string, register: StayRegisterKind) =>
    scratch.db.stayEntry.findMany({
      where: { OR: [{ incidentId: recordId }, { caseId: recordId }], register },
    });
  const only = async (recordId: string, register: StayRegisterKind) => {
    const entries = await entriesOf(recordId, register);
    expect(entries).toHaveLength(1);
    return entries[0];
  };
  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    const role = await db.role.create({ data: { name: `${tag}-officer` } });
    id.officer = (
      await db.user.create({
        data: {
          username: `${tag}-officer`,
          passwordHash: 'x',
          roleId: role.id,
        },
      })
    ).id;
    let admin = await db.role.findUnique({ where: { name: ROLE_NAMES.ADMIN } });
    if (!admin) {
      admin = await db.role.create({ data: { name: ROLE_NAMES.ADMIN } });
      roleCreated = true;
    }
    id.admin = (
      await db.user.create({
        data: { username: `${tag}-admin`, passwordHash: 'x', roleId: admin.id },
      })
    ).id;
    for (const team of ['A', 'B']) {
      id[team] = (
        await db.team.create({
          data: { code: `${tag}-${team}`, name: `${tag} Tổ ${team}` },
        })
      ).id;
    }
    id.crime = (
      await db.crime.create({
        data: {
          code: `${tag}-C`,
          name: `${tag} crime`,
          articleNo: 996,
          chapter: 'XIV',
        },
      })
    ).id;

    const incident = async (
      key: string,
      over: Partial<Prisma.IncidentUncheckedCreateInput>,
    ) => {
      rec[key] = (
        await db.incident.create({
          data: {
            code: `${tag}-${key}`,
            name: `${tag} incident ${key}`,
            description: `${tag} what happened ${key}`,
            status: IncidentStatus.TAM_DINH_CHI,
            crimeChinhId: id.crime,
            ...over,
          },
        })
      ).id;
    };
    const caseRow = async (
      key: string,
      over: Partial<Prisma.CaseUncheckedCreateInput>,
    ) => {
      rec[key] = (
        await db.case.create({
          data: {
            name: `${tag} case ${key}`,
            caseProvenance: 'DIRECT_DISCOVERY',
            createdById: id.officer,
            crimeChinhId: id.crime,
            status: CaseStatus.TAM_DINH_CHI,
            ...over,
          },
        })
      ).id;
    };
    const incidentHistory = (key: string, from: IncidentStatus, at: string) =>
      db.incidentStatusHistory.create({
        data: {
          incidentId: rec[key],
          fromStatus: from,
          toStatus: IncidentStatus.TAM_DINH_CHI,
          changedById: id.officer,
          createdAt: new Date(at),
        },
      });
    const caseHistory = (
      key: string,
      from: CaseStatus,
      to: CaseStatus,
      at: string,
    ) =>
      db.caseStatusHistory.create({
        data: {
          caseId: rec[key],
          fromStatus: from,
          toStatus: to,
          changedById: id.officer,
          changedAt: new Date(at),
        },
      });

    // ── Incidents in Tạm đình chỉ ──
    await incident('I1', {
      assignedTeamId: id.A,
      investigatorId: id.officer,
      capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
      soQuyetDinhTamDinhChiVV: 'QD-I1',
      ngayTamDinhChiVV: day('2089-03-10'),
      canCuTamDinhChi: 'Điểm a khoản 1 Điều 148',
      lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
      soLanTamDinhChiVV: 2,
      ngayHetThoiHieuVV: day('2095-01-01'),
      daRaSoatVV: true,
      ngayRaSoatVV: day('2089-06-01'),
    });
    await incident('I2', {});
    await incident('I3', {
      assignedTeamId: id.B,
      soQuyetDinhTamDinhChiVV: 'QD-I3',
    });
    await incident('I4', { status: IncidentStatus.DANG_XAC_MINH });
    await incident('I5', { assignedTeamId: id.A });
    await incidentHistory(
      'I1',
      IncidentStatus.DANG_XAC_MINH,
      '2089-03-10T05:00:00Z',
    );
    await incidentHistory(
      'I3',
      IncidentStatus.DA_PHAN_CONG,
      '2089-01-10T05:00:00Z',
    );
    await incidentHistory(
      'I3',
      IncidentStatus.DANG_XAC_MINH,
      '2089-02-10T05:00:00Z',
    );
    // I5 already has its entry (made by hand): the load leaves it and makes no second one.
    await db.stayEntry.create({
      data: {
        code: `${tag}-I5-MANUAL`,
        register: StayRegisterKind.SUSPENSION,
        recordKind: 'INCIDENT',
        incidentId: rec.I5,
        source: StaySource.MANUAL,
        createdById: id.officer,
      },
    });

    // ── Cases in Tạm đình chỉ, in Đình chỉ, and two the load must not take ──
    await caseRow('C1', {
      assignedTeamId: id.A,
      investigatorId: id.officer,
      capDoToiPham: CapDoToiPham.RAT_NGHIEM_TRONG,
      soQuyetDinhTamDinhChi: 'QD-C1',
      ngayTamDinhChi: day('2089-04-01'),
      lyDoTamDinhChiVuAn: ['BI_CAN_BENH_TAM_THAN', 'BAT_KHA_KHANG'],
      canCuTamDinhChiVuAn: 'Điều 229',
      soLanTamDinhChi: 3,
      ngayHetThoiHieu: day('2099-01-01'),
      daRaSoat: true,
      ngayRaSoat: day('2089-07-01'),
    });
    await caseRow('C2', {});
    await caseRow('C3', {
      status: CaseStatus.DINH_CHI,
      assignedTeamId: id.B,
      capDoToiPham: CapDoToiPham.IT_NGHIEM_TRONG,
      soQDDinhChiVuAn: 'QD-C3',
      ngayDinhChiVuAn: day('2089-05-05'),
    });
    await caseRow('C4', { status: CaseStatus.DINH_CHI });
    await caseRow('C5', { status: CaseStatus.DANG_DIEU_TRA });
    await caseRow('C6', { deletedAt: new Date('2089-02-01T00:00:00Z') });
    await caseHistory(
      'C1',
      CaseStatus.DANG_DIEU_TRA,
      CaseStatus.TAM_DINH_CHI,
      '2089-04-01T05:00:00Z',
    );
    await caseHistory(
      'C3',
      CaseStatus.TAM_DINH_CHI,
      CaseStatus.DINH_CHI,
      '2089-05-05T05:00:00Z',
    );
  });

  afterAll(async () => {
    if (!scratch) return;
    const { db, pg } = scratch;
    try {
      const incidents = ['I1', 'I2', 'I3', 'I4', 'I5']
        .map((k) => rec[k])
        .filter(Boolean);
      const cases = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6']
        .map((k) => rec[k])
        .filter(Boolean);
      const entries = (
        await db.stayEntry.findMany({
          where: {
            OR: [{ incidentId: { in: incidents } }, { caseId: { in: cases } }],
          },
          select: { id: true },
        })
      ).map((row) => row.id);
      await db.auditLog.deleteMany({
        where: {
          OR: [
            { userId: { in: [id.admin, id.officer].filter(Boolean) } },
            { subjectId: { in: [...entries, ...incidents, ...cases] } },
          ],
        },
      });
      await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
      await db.stayImportBatch.deleteMany({ where: { createdById: id.admin } });
      await db.incidentStatusHistory.deleteMany({
        where: { incidentId: { in: incidents } },
      });
      await db.caseStatusHistory.deleteMany({
        where: { caseId: { in: cases } },
      });
      await db.incident.deleteMany({ where: { id: { in: incidents } } });
      await db.case.deleteMany({ where: { id: { in: cases } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      if (roleCreated)
        await db.role.deleteMany({ where: { name: ROLE_NAMES.ADMIN } });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.crime.deleteMany({ where: { code: { startsWith: tag } } });
      await pg.query(`DELETE FROM stay_code_counters WHERE year = $1`, [
        OWN_YEAR,
      ]);
    } finally {
      await scratch.close();
    }
  });

  describe('the dry run (Task 96, AC-82)', () => {
    it('counts the entries it would make by kind: the suspended incidents without an entry, the suspended cases, the discontinued cases', async () => {
      const plan = await planBackfill(scratch.db, scope());
      expect(plan.total).toBe(7);
      expect(
        Object.fromEntries(
          plan.kinds.map((kind) => [kind.kind, kind.toCreate]),
        ),
      ).toEqual({
        [BACKFILL_KIND.INCIDENT_SUSPENSION]: 3, // I1, I2, I3; I4 is not suspended, I5 has its entry
        [BACKFILL_KIND.CASE_SUSPENSION]: 2, // C1, C2; C5 is in another status, C6 is deleted
        [BACKFILL_KIND.CASE_DISCONTINUATION]: 2, // C3, C4
      });
    });

    it('says how many records lack a decision number, a decision date, a classification, a team and a status before', async () => {
      const plan = await planBackfill(scratch.db, scope());
      const lacks = Object.fromEntries(
        plan.kinds.map(({ kind, ...cells }) => [kind, cells]),
      );
      expect(lacks).toEqual({
        INCIDENT_SUSPENSION: {
          toCreate: 3,
          missingDecisionNumber: 1, // I2
          missingDecisionDate: 2, // I2, I3
          missingClassification: 2, // I2, I3
          withoutPreviousStatus: 1, // I2
          withoutTeam: 1, // I2
        },
        CASE_SUSPENSION: {
          toCreate: 2,
          missingDecisionNumber: 1, // C2
          missingDecisionDate: 1,
          missingClassification: 1,
          withoutPreviousStatus: 1,
          withoutTeam: 1,
        },
        CASE_DISCONTINUATION: {
          toCreate: 2,
          missingDecisionNumber: 1, // C4
          missingDecisionDate: 1,
          missingClassification: 1, // C3 has one
          withoutPreviousStatus: 1,
          withoutTeam: 1,
        },
      });
    });

    it('says that 4 of the 7 entries have no limitation until the classification is added (F19)', async () => {
      const plan = await planBackfill(scratch.db, scope());
      expect(plan.withoutLimitation).toEqual({ n: 4, m: 7 });
    });

    it('takes the status before from the LATEST history row into the status, and leaves it empty without history', async () => {
      const plan = await planBackfill(scratch.db, scope());
      const before = Object.fromEntries(
        plan.candidates.map((c) => [
          c.recordCode.replace(`${tag}-`, ''),
          c.previousStatus,
        ]),
      );
      expect(before).toMatchObject({
        I1: 'DANG_XAC_MINH',
        I3: 'DANG_XAC_MINH', // two rows into the status: the later one
        I2: null,
      });
      expect(
        plan.candidates.find((c) => c.recordId === rec.C1)?.previousStatus,
      ).toBe('DANG_DIEU_TRA');
      expect(
        plan.candidates.find((c) => c.recordId === rec.C3)?.previousStatus,
      ).toBe('TAM_DINH_CHI');
      expect(
        plan.candidates.find((c) => c.recordId === rec.C2)?.previousStatus,
      ).toBeNull();
    });

    it('shows up to 20 example rows, the first of every kind among them', async () => {
      const plan = await planBackfill(scratch.db, scope());
      expect(plan.sample).toHaveLength(7);
      expect(new Set(plan.sample.map((row) => row.kind))).toEqual(
        new Set(Object.values(BACKFILL_KIND)),
      );
    });

    it('opens the entries in the order of the decision date, those without a date last', async () => {
      const plan = await planBackfill(scratch.db, scope());
      const incidents = plan.candidates.filter(
        (c) => c.kind === BACKFILL_KIND.INCIDENT_SUSPENSION,
      );
      expect(incidents[0].recordId).toBe(rec.I1);
      expect(incidents.slice(1).map((c) => c.decisionDate)).toEqual([
        null,
        null,
      ]);
    });

    it('writes nothing: the row count of every table is the same, through the CLI too', async () => {
      const before = await rowCounts();
      const snapshot = await recordsSnapshot();
      await planBackfill(scratch.db, scope());
      const lines: string[] = [];
      const result = await runNapSo(parseArgs([]), {
        db: scratch.db,
        print: (line) => lines.push(line),
        scope: scope(),
      });
      expect(result.exitCode).toBe(0);
      expect(await rowCounts()).toEqual(before);
      expect(await recordsSnapshot()).toBe(snapshot);
      // The sentence of AC-82 and the totals are in what the person reads.
      expect(lines).toEqual(
        expect.arrayContaining([
          'Bản ghi sẽ tạo: 7',
          '4/7 bản ghi nạp chưa có thời hiệu cho tới khi bổ sung phân loại.',
          '7 dòng mẫu:',
        ]),
      );
      expect(lines.join('\n')).toContain(
        'Vụ việc Tạm đình chỉ (Sổ Tạm đình chỉ): 3',
      );
      expect(lines.join('\n')).toContain('Vụ án Đình chỉ (Sổ Đình chỉ): 2');
    });
  });

  describe('the write of the CLI stops, then refuses what is not confirmed', () => {
    const write = (
      args: string[],
      over: Partial<Parameters<typeof runNapSo>[1]> = {},
    ) =>
      runNapSo(parseArgs(args), {
        db: scratch.db,
        print: () => undefined,
        scope: scope(),
        now: NOW,
        ...over,
      });

    it('--that without --xac-nhan shows the dry run and stops (exit 2): nothing is written', async () => {
      const before = await rowCounts();
      const result = await write([
        '--that',
        '--nguoi-thuc-hien',
        `${tag}-admin`,
      ]);
      expect(result.exitCode).toBe(2);
      expect(result.run).toBeNull();
      expect(await rowCounts()).toEqual(before);
    });

    it('--xac-nhan that differs from the entries it would make is refused: the data moved since the dry run', async () => {
      const before = await rowCounts();
      const result = await write([
        '--that',
        '--nguoi-thuc-hien',
        `${tag}-admin`,
        '--xac-nhan',
        '6',
      ]);
      expect(result).toMatchObject({ exitCode: 1 });
      expect(result.refused).toContain('không khớp');
      expect(await rowCounts()).toEqual(before);
    });

    it('a write needs an administrator: nobody, an unknown name, an account that is not an administrator', async () => {
      const before = await rowCounts();
      for (const args of [
        ['--that', '--xac-nhan', '7'],
        [
          '--that',
          '--nguoi-thuc-hien',
          'nobody-by-this-name',
          '--xac-nhan',
          '7',
        ],
        ['--that', '--nguoi-thuc-hien', `${tag}-officer`, '--xac-nhan', '7'],
      ]) {
        expect((await write(args)).exitCode).toBe(1);
      }
      expect(await rowCounts()).toEqual(before);
    });

    it('a write to a database on another machine is refused unless allowed', async () => {
      const before = await rowCounts();
      const result = await write(
        ['--that', '--nguoi-thuc-hien', `${tag}-admin`, '--xac-nhan', '7'],
        { databaseUrl: 'postgresql://u:p@db.example.org:5432/pc02' },
      );
      expect(result.exitCode).toBe(1);
      expect(result.refused).toContain('db.example.org');
      expect(await rowCounts()).toEqual(before);
    });
  });

  describe('the load (Task 97, AC-83, AC-84, AC-R01)', () => {
    let batchId: string;
    let recordsBefore: string;
    let countsBefore: Record<string, number>;

    it('gives each record in the status exactly one ACTIVE entry of source LEGACY, in the register of its status', async () => {
      recordsBefore = await recordsSnapshot();
      countsBefore = await rowCounts();
      const result = await runBackfill(scratch.db, {
        actorId: id.admin,
        scope: scope(),
        now: NOW,
      });
      expect(result).toMatchObject({
        created: 7,
        skipped: 0,
        failures: [],
        createdByKind: {
          INCIDENT_SUSPENSION: 3,
          CASE_SUSPENSION: 2,
          CASE_DISCONTINUATION: 2,
        },
      });
      batchId = result.batchId!;

      for (const [key, register] of [
        ['I1', StayRegisterKind.SUSPENSION],
        ['I2', StayRegisterKind.SUSPENSION],
        ['I3', StayRegisterKind.SUSPENSION],
        ['C1', StayRegisterKind.SUSPENSION],
        ['C2', StayRegisterKind.SUSPENSION],
        ['C3', StayRegisterKind.DISCONTINUATION],
        ['C4', StayRegisterKind.DISCONTINUATION],
      ] as const) {
        const entry = await only(rec[key], register);
        expect(entry).toMatchObject({
          status: StayEntryStatus.ACTIVE,
          source: StaySource.LEGACY,
          importBatchId: batchId,
          everLinked: true,
          limitationEndsOn: null,
        });
      }
      // I5 kept its one entry, the manual one.
      expect(await entriesOf(rec.I5, StayRegisterKind.SUSPENSION)).toHaveLength(
        1,
      );
      expect((await only(rec.I5, StayRegisterKind.SUSPENSION)).source).toBe(
        StaySource.MANUAL,
      );
      // The records the load must not take got nothing.
      for (const key of ['I4', 'C5', 'C6']) {
        const stray = await scratch.db.stayEntry.count({
          where: { OR: [{ incidentId: rec[key] }, { caseId: rec[key] }] },
        });
        expect(stray).toBe(0);
      }
    });

    it('takes the cells of a suspended incident from the record: decision, reasons, basis, "Lần thứ", team, investigator, status before', async () => {
      expect(await only(rec.I1, StayRegisterKind.SUSPENSION)).toMatchObject({
        code: expect.stringMatching(/^TDC-2089-\d{5}$/) as string,
        recordKind: 'INCIDENT',
        sequenceNo: 2, // soLanTamDinhChiVV
        previousStatus: 'DANG_XAC_MINH',
        decisionNumber: 'QD-I1',
        decisionDate: day('2089-03-10'),
        reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'],
        legalBasisClause: 'Điểm a khoản 1 Điều 148',
        assignedTeamId: id.A,
        custodyOfficerId: id.officer,
        severity: CapDoToiPham.NGHIEM_TRONG,
        missingInfo: false,
        missingDecision: false,
        officerUnassigned: false,
      });
    });

    it('flags what the record lacks: no decision number, date, team or investigator gives "Thiếu QĐ", "Thiếu thông tin", "Chưa gán cán bộ", "Lần thứ" 1, an empty status before and the year of the clock', async () => {
      expect(await only(rec.I2, StayRegisterKind.SUSPENSION)).toMatchObject({
        code: expect.stringMatching(/^TDC-2089-\d{5}$/) as string,
        sequenceNo: 1, // the column is 0: 1 at least
        previousStatus: null,
        decisionNumber: null,
        decisionDate: null,
        assignedTeamId: null,
        custodyOfficerId: null,
        missingInfo: true,
        missingDecision: true,
        officerUnassigned: true,
      });
      // A number but no date: only the date is missing, so only "Thiếu thông tin" is on.
      expect(await only(rec.I3, StayRegisterKind.SUSPENSION)).toMatchObject({
        previousStatus: 'DANG_XAC_MINH', // the later of its two rows into the status
        decisionNumber: 'QD-I3',
        decisionDate: null,
        assignedTeamId: id.B,
        missingInfo: true,
        missingDecision: false,
      });
    });

    it('takes a suspended case from its suspension columns and a discontinued case from its discontinuance columns', async () => {
      expect(await only(rec.C1, StayRegisterKind.SUSPENSION)).toMatchObject({
        code: expect.stringMatching(/^TDC-2089-\d{5}$/) as string,
        recordKind: 'CASE',
        sequenceNo: 3,
        previousStatus: 'DANG_DIEU_TRA',
        decisionNumber: 'QD-C1',
        decisionDate: day('2089-04-01'),
        reasonCodes: ['BI_CAN_BENH_TAM_THAN', 'BAT_KHA_KHANG'],
        legalBasisClause: 'Điều 229',
        severity: CapDoToiPham.RAT_NGHIEM_TRONG,
        assignedTeamId: id.A,
        custodyOfficerId: id.officer,
      });
      expect(
        await only(rec.C3, StayRegisterKind.DISCONTINUATION),
      ).toMatchObject({
        code: expect.stringMatching(/^DC-2089-\d{5}$/) as string,
        recordKind: 'CASE',
        sequenceNo: 1, // the first of its register
        previousStatus: 'TAM_DINH_CHI',
        decisionNumber: 'QD-C3',
        decisionDate: day('2089-05-05'),
        reasonCodes: [],
        legalBasisClause: null,
        assignedTeamId: id.B,
      });
      expect(
        await only(rec.C4, StayRegisterKind.DISCONTINUATION),
      ).toMatchObject({
        previousStatus: null,
        decisionNumber: null,
        missingDecision: true,
        assignedTeamId: null,
      });
    });

    it('writes ONE batch of kind LEGACY with one row per entry, counted', async () => {
      const batch = await scratch.db.stayImportBatch.findUniqueOrThrow({
        where: { id: batchId },
        include: { rows: true },
      });
      expect(batch).toMatchObject({
        kind: StayImportKind.LEGACY,
        createdById: id.admin,
        addedCount: 7,
        skippedCount: 0,
        undoneAt: null,
      });
      expect(batch.rows).toHaveLength(7);
      expect(new Set(batch.rows.map((row) => row.action))).toEqual(
        new Set(['ADDED']),
      );
      expect(
        await scratch.db.stayImportBatch.count({
          where: { createdById: id.admin },
        }),
      ).toBe(1);
    });

    it('writes no column of any record, and moves nothing else: the records are as they were', async () => {
      expect(await recordsSnapshot()).toBe(recordsBefore);
      const after = await rowCounts();
      expect(after.incidents).toBe(countsBefore.incidents);
      expect(after.cases).toBe(countsBefore.cases);
      expect(after.incident_status_history).toBe(
        countsBefore.incident_status_history,
      );
      expect(after.case_status_history).toBe(countsBefore.case_status_history);
      expect(after.stay_entries).toBe(countsBefore.stay_entries + 7);
      expect(after.stay_import_batch_rows).toBe(
        countsBefore.stay_import_batch_rows + 7,
      );
    });

    it('records the creation of each entry in its history and the load in the audit log, without a value', async () => {
      const entries = await scratch.db.stayEntry.findMany({
        where: { importBatchId: batchId },
      });
      for (const entry of entries) {
        const changes = await scratch.db.stayEntryChange.findMany({
          where: { entryId: entry.id },
        });
        expect(changes.map((change) => change.kind)).toEqual([
          STAY_CHANGE_KIND.CREATE,
        ]);
      }
      const trail = await scratch.db.auditLog.findMany({
        where: { subjectId: batchId, action: 'STAY_BACKFILL_RUN' },
      });
      expect(trail).toHaveLength(1);
      expect(trail[0].metadata).toMatchObject({
        created: 7,
        skipped: 0,
        failed: 0,
      });
    });

    it('a second run makes none: no entry, no batch', async () => {
      const before = await rowCounts();
      const second = await runBackfill(scratch.db, {
        actorId: id.admin,
        scope: scope(),
        now: NOW,
      });
      expect(second).toMatchObject({
        batchId: null,
        created: 0,
        skipped: 0,
        failures: [],
      });
      expect(await rowCounts()).toEqual(before);
      expect((await planBackfill(scratch.db, scope())).total).toBe(0);
      // The CLI says so rather than asking to confirm nothing.
      const result = await runNapSo(
        parseArgs(['--that', '--nguoi-thuc-hien', `${tag}-admin`]),
        { db: scratch.db, print: () => undefined, scope: scope() },
      );
      expect(result).toMatchObject({ exitCode: 0, run: null });
    });

    it('the entries are the same after a rerun: nothing was replaced', async () => {
      const ids = (
        await scratch.db.stayEntry.findMany({
          where: { importBatchId: batchId },
          select: { id: true },
        })
      ).length;
      expect(ids).toBe(7);
    });

    describe('the undo by batch', () => {
      it('previews without deleting: it lists what it would remove and what it would leave', async () => {
        const before = await rowCounts();
        const preview = await undoBackfill(scratch.db, {
          batchId,
          actorId: id.admin,
          apply: false,
        });
        expect(preview).toMatchObject({ done: false, batchUndone: false });
        expect(preview.removable).toHaveLength(7);
        expect(preview.kept).toEqual([]);
        expect(await rowCounts()).toEqual(before);
      });

      it('refuses a batch that is not there, one that is not a load of legacy data', async () => {
        await expect(
          planUndoBackfill(scratch.db, 'no-such-batch'),
        ).rejects.toMatchObject({
          code: 'BATCH_NOT_FOUND',
        });
        const excel = await scratch.db.stayImportBatch.create({
          data: { kind: StayImportKind.EXCEL, createdById: id.admin },
        });
        await expect(
          planUndoBackfill(scratch.db, excel.id),
        ).rejects.toBeInstanceOf(BackfillRefusal);
        await expect(
          planUndoBackfill(scratch.db, excel.id),
        ).rejects.toMatchObject({
          code: 'BATCH_NOT_LEGACY',
        });
        await scratch.db.stayImportBatch.delete({ where: { id: excel.id } });
      });

      it('leaves an entry somebody worked on and takes back the rest: only the batch is touched', async () => {
        const worked = await only(rec.I1, StayRegisterKind.SUSPENSION);
        const restored = await only(rec.C1, StayRegisterKind.SUSPENSION);
        await scratch.db.stayEntryChange.create({
          data: {
            entryId: worked.id,
            kind: STAY_CHANGE_KIND.UPDATE,
            changedById: id.officer,
          },
        });
        await scratch.db.stayEntry.update({
          where: { id: restored.id },
          data: { status: StayEntryStatus.RESTORED },
        });
        const manual = await only(rec.I5, StayRegisterKind.SUSPENSION);
        const snapshot = await recordsSnapshot();

        const result = await undoBackfill(scratch.db, {
          batchId,
          actorId: id.admin,
          apply: true,
        });
        expect(result).toMatchObject({ done: true, batchUndone: false });
        expect(result.removable).toHaveLength(5);
        expect(result.kept.map((kept) => kept.entryId).sort()).toEqual(
          [worked.id, restored.id].sort(),
        );
        expect(
          result.kept.find((kept) => kept.entryId === worked.id)?.why,
        ).toEqual(['1 change(s)']);
        expect(
          result.kept.find((kept) => kept.entryId === restored.id)?.why,
        ).toEqual([`status ${StayEntryStatus.RESTORED}`]);

        // Exactly the two worked-on entries and the manual one remain; no record column moved.
        expect(
          await scratch.db.stayEntry.count({
            where: { importBatchId: batchId },
          }),
        ).toBe(2);
        expect((await only(rec.I5, StayRegisterKind.SUSPENSION)).id).toBe(
          manual.id,
        );
        expect(await recordsSnapshot()).toBe(snapshot);
        // Not marked undone while something of it is left.
        expect(
          (
            await scratch.db.stayImportBatch.findUniqueOrThrow({
              where: { id: batchId },
            })
          ).undoneAt,
        ).toBeNull();
      });

      it('a load after the undo opens the six records without an ACTIVE entry again (the case whose entry was restored is still suspended); undoing it takes them all back and marks the batch', async () => {
        // The entry of I1 still stands. C1 is still suspended but its entry is RESTORED: it has no ACTIVE one, so it is a
        // candidate again together with the five taken back.
        const reload = await runBackfill(scratch.db, {
          actorId: id.admin,
          scope: scope(),
          now: NOW,
        });
        expect(reload.created).toBe(6);
        const second = reload.batchId!;
        const undone = await undoBackfill(scratch.db, {
          batchId: second,
          actorId: id.admin,
          apply: true,
        });
        expect(undone).toMatchObject({ done: true, batchUndone: true });
        expect(undone.removable).toHaveLength(6);
        expect(
          (
            await scratch.db.stayImportBatch.findUniqueOrThrow({
              where: { id: second },
            })
          ).undoneAt,
        ).not.toBeNull();
        await expect(
          planUndoBackfill(scratch.db, second),
        ).rejects.toMatchObject({
          code: 'BATCH_ALREADY_UNDONE',
        });
        // A code taken is not given again (BR-25): the counter did not go back.
        const counter = await scratch.db.stayCodeCounter.findUniqueOrThrow({
          where: {
            register_year: {
              register: StayRegisterKind.SUSPENSION,
              year: OWN_YEAR,
            },
          },
        });
        expect(counter.lastNumber).toBeGreaterThanOrEqual(8);
      });

      it('the CLI undoes through the same confirmation: stops, refuses a wrong number, then deletes', async () => {
        // Load again, to have a batch with only untouched entries.
        const load = await runBackfill(scratch.db, {
          actorId: id.admin,
          scope: scope(),
          now: NOW,
        });
        const third = load.batchId!;
        const say = (args: string[]) =>
          runNapSo(parseArgs(args), {
            db: scratch.db,
            print: () => undefined,
            scope: scope(),
          });
        const base = ['--hoan-tac', third];
        expect((await say(base)).exitCode).toBe(0); // preview
        expect(
          (await say([...base, '--that', '--nguoi-thuc-hien', `${tag}-admin`]))
            .exitCode,
        ).toBe(2);
        expect(
          (
            await say([
              ...base,
              '--that',
              '--nguoi-thuc-hien',
              `${tag}-admin`,
              '--xac-nhan',
              '9',
            ])
          ).exitCode,
        ).toBe(1);
        expect(
          await scratch.db.stayEntry.count({ where: { importBatchId: third } }),
        ).toBe(load.created);
        const done = await say([
          ...base,
          '--that',
          '--nguoi-thuc-hien',
          `${tag}-admin`,
          '--xac-nhan',
          String(load.created),
        ]);
        expect(done.exitCode).toBe(0);
        expect(
          await scratch.db.stayEntry.count({ where: { importBatchId: third } }),
        ).toBe(0);
        expect((await say(['--hoan-tac', 'no-such-batch'])).exitCode).toBe(1);
      });
    });
  });
});

/**
 * AC-R01: the numbers of the TĐC report (cases and incidents) and of Phụ lục 1-6 are the same before and after the load
 * of the register, on the fixture of Task 4. The load writes no column the reports read.
 */
run('The reports do not move when the register is loaded (AC-R01)', () => {
  jest.setTimeout(180_000);
  let scratch: ScratchDatabase;
  let fx: TdacBaseline;
  let access: CaseGraphAccessService;
  let batchId: string | null = null;
  let admin: string;

  const reportsAsRead = async () => {
    const teams = [fx.teams.a, fx.teams.b];
    return access.run(fx.actorId, async () => {
      const tdac = new TdacService(access.wrap());
      const phuLuc = new PhuLuc16Service(access.wrap());
      const appendices: Record<number, unknown> = {};
      for (const loai of [1, 2, 3, 4, 5, 6]) {
        const list = await phuLuc.getForLoai(loai, { loai, unit: fx.unit });
        appendices[loai] = {
          total: list.total,
          keys: (list.data as { id: string }[])
            .map((row) => fx.keyOf(row.id))
            .sort(),
        };
      }
      // The moment a report was made is the one thing that differs between two reads of the same data.
      const dropMoment = <T extends { generatedAt?: unknown }>(report: T) => ({
        ...report,
        generatedAt: undefined,
      });
      return {
        vuAn: dropMoment(
          await tdac.computeTdcVuAn(TDAC_PERIOD.from, TDAC_PERIOD.to, teams),
        ),
        vuViec: dropMoment(
          await tdac.computeTdcVuViec(TDAC_PERIOD.from, TDAC_PERIOD.to, teams),
        ),
        appendices,
      };
    });
  };

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    fx = await seedTdacBaseline(scratch);
    access = new CaseGraphAccessService(scratch.db as never);
    admin = fx.officerId;
  });

  afterAll(async () => {
    if (!scratch) return;
    try {
      if (batchId) {
        await scratch.db.stayEntry.deleteMany({
          where: { importBatchId: batchId },
        });
        await scratch.db.auditLog.deleteMany({ where: { subjectId: batchId } });
        await scratch.db.stayImportBatch.delete({ where: { id: batchId } });
      }
      await fx?.drop();
    } finally {
      await scratch.close();
    }
  });

  it('gives the same report and the same appendix lists after the load, which made entries for the suspended records', async () => {
    const before = await reportsAsRead();
    const ids = {
      incidentIds: Object.values(fx.incidents),
      caseIds: Object.values(fx.cases),
    };
    const result = await runBackfill(scratch.db, {
      actorId: admin,
      scope: ids,
    });
    batchId = result.batchId;
    // The fixture holds suspended and discontinued records without an entry: the load had something to do.
    expect(result.created).toBeGreaterThan(0);
    expect(result.failures).toEqual([]);
    expect(await reportsAsRead()).toEqual(before);
  });
});
