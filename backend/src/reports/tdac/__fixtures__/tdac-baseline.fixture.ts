import { randomUUID } from 'node:crypto';
import type {
  CaseStatus,
  IncidentStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import {
  ensurePermissions,
  type EnsuredPermissions,
  type ScratchDatabase,
} from '../../../common/testing/scratch-database';

/**
 * A FIXED set of records for the regression baseline of the suspension (TĐC) reports: the TĐC report
 * (`TdacService`), Phụ lục 1-6 (`PhuLuc16Service` and its exporter) and the monthly report package
 * (`MonthlyReportBuilderService`). Written for Task 4 and meant to be reused unchanged by the tasks that must prove
 * those reports still give the same numbers after the suspension register arrives (Tasks 90, 97, 98, 102): every
 * expected number in the specs is derived by hand from the table below, never copied from a run.
 *
 * Dates are fixed (never "now"), so the numbers do not move with the day the suite runs. The two "expiry" dates are
 * far from any real clock: `EXPIRED` is before the report period AND before today, `VALID` is after both.
 *
 * Report period: `PERIOD` (March 2026). Report teams: A and B. Team C is a team the reports are NOT asked about.
 *
 * Cases (Vụ án). `hist` is the status history, `last` the status of the row.
 *
 * | key | team | story                                                   | hist (date: to)                          | reasons                         |
 * | --- | ---- | ------------------------------------------------------- | ---------------------------------------- | ------------------------------- |
 * | C1  | A    | suspended before the period, still suspended, expired   | 01-02 DANG_DIEU_TRA, 01-15 TAM_DINH_CHI  | [CHUA_XAC_DINH_BI_CAN]          |
 * | C2  | A    | suspended in the period, expiry still valid             | 01-02 DANG_DIEU_TRA, 03-05 TAM_DINH_CHI  | [CHUA_CO_KET_QUA_GIAM_DINH, BAT_KHA_KHANG] |
 * | C3  | A    | suspended AND restored in the period                    | 03-03 TAM_DINH_CHI, 03-20 DANG_DIEU_TRA  | [BI_CAN_BENH_TAM_THAN]          |
 * | C4  | B    | suspended before the period, restored in the period     | 02-10 TAM_DINH_CHI, 03-12 DANG_DIEU_TRA  | [YEU_CAU_TAI_LIEU_CHUA_CO]      |
 * | C5  | B    | suspended before, discontinued in the period, 2 extends | 01-10 TAM_DINH_CHI, 03-25 DINH_CHI       | [KHONG_BIET_BI_CAN_O_DAU]       |
 * | C6  | B    | suspended in the period, NO expiry date, deadline past  | 01-02 DANG_DIEU_TRA, 03-18 TAM_DINH_CHI  | [BAT_KHA_KHANG]                 |
 * | C7  | A    | suspended before the period, but soft-deleted           | 01-20 TAM_DINH_CHI                       | [CHUA_XAC_DINH_BI_CAN]          |
 * | C8  | A    | ordinary open case, created in February                 | 02-15 DANG_DIEU_TRA                      | []                              |
 * | C9  | C    | suspended in the period, in a team nobody asked about   | 03-06 TAM_DINH_CHI                       | [CHUA_XAC_DINH_BI_CAN]          |
 * | C10 | A    | suspended case with NO history (loaded from old system) | none                                     | []                              |
 * | C11 | A    | suspended in the period, the reason the monthly PL08 list lacks | 01-02 DANG_DIEU_TRA, 03-22 TAM_DINH_CHI | [YEU_CAU_TAI_LIEU_CHUA_CO]      |
 *
 * Incidents (Vụ việc) mirror it; their history is `incident_status_history.createdAt`.
 *
 * | key | team | story                                                   | hist (date: to)                                      | reasons                          |
 * | --- | ---- | ------------------------------------------------------- | ---------------------------------------------------- | -------------------------------- |
 * | I1  | A    | suspended before, still suspended, expired              | 01-02 DANG_XAC_MINH, 01-20 TAM_DINH_CHI              | [CHUA_CO_KET_QUA_GIAM_DINH]      |
 * | I2  | A    | suspended in the period; edited AFTER the period        | 01-02 DANG_XAC_MINH, 03-05 TAM_DINH_CHI              | [YEU_CAU_TAI_LIEU_CHUA_CO, CAN_CU_KHAC] |
 * | I3  | A    | suspended AND restored in the period                    | 03-03 TAM_DINH_CHI, 03-20 PHUC_HOI_NGUON_TIN         | [BAT_KHA_KHANG]                  |
 * | I4  | B    | suspended before, restored in the period                | 02-10 TAM_DINH_CHI, 03-12 PHUC_HOI_NGUON_TIN         | [CHUA_CO_KET_QUA_DINH_GIA]       |
 * | I5  | B    | suspended before, discontinued in the period, 2 extends | 01-10 TAM_DINH_CHI, 03-25 DINH_CHI                   | [CHUA_CO_KET_QUA_TUONG_TRO]      |
 * | I6  | A    | suspended before, became TDC_HET_THOI_HIEU in period    | 01-05 TAM_DINH_CHI, 03-08 TDC_HET_THOI_HIEU          | [BAT_KHA_KHANG]                  |
 * | I7  | B    | suspended in the period, NO expiry date, deadline past  | 01-02 DANG_XAC_MINH, 03-18 TAM_DINH_CHI              | [CAN_CU_KHAC]                    |
 * | I8  | A    | suspended before, soft-deleted                          | 01-20 TAM_DINH_CHI                                   | [CHUA_CO_KET_QUA_GIAM_DINH]      |
 * | I9  | A    | ordinary open incident, created in February             | 02-15 DANG_XAC_MINH                                  | []                               |
 * | I10 | C    | suspended in the period, in a team nobody asked about   | 03-06 TAM_DINH_CHI                                   | [CHUA_CO_KET_QUA_GIAM_DINH]      |
 * | I11 | A    | suspended incident with NO history (old system)         | none                                                 | []                               |
 *
 * Every row of the fixture carries `unit` / `unitId` = the suite's unit tag, which is how Phụ lục 1-6 (that have no
 * team filter, only a unit filter) are kept to this fixture on a shared scratch database.
 */
export const TDAC_PERIOD = {
  from: new Date('2026-03-01T00:00:00.000Z'),
  to: new Date('2026-03-31T23:59:59.999Z'),
} as const;

/** Before the period AND before any real clock the suite may run on. */
export const EXPIRED = new Date('2025-12-31T12:00:00.000Z');
/** After the period AND after any real clock the suite may run on. */
export const VALID = new Date('2099-12-31T12:00:00.000Z');

export const CASE_KEYS = [
  'C1',
  'C2',
  'C3',
  'C4',
  'C5',
  'C6',
  'C7',
  'C8',
  'C9',
  'C10',
  'C11',
] as const;
export const INCIDENT_KEYS = [
  'I1',
  'I2',
  'I3',
  'I4',
  'I5',
  'I6',
  'I7',
  'I8',
  'I9',
  'I10',
  'I11',
] as const;
export type CaseKey = (typeof CASE_KEYS)[number];
export type IncidentKey = (typeof INCIDENT_KEYS)[number];

export interface TdacBaseline {
  tag: string;
  /** Value of `Case.unit` and `Incident.unitId` on every record of the fixture. */
  unit: string;
  teams: { a: string; b: string; c: string };
  /** A user that may read every case of the fixture (role with `read:Case`, member of the three teams). */
  actorId: string;
  /** The user the fixture credits for its history rows. */
  officerId: string;
  cases: Record<CaseKey, string>;
  incidents: Record<IncidentKey, string>;
  /** Names the record a row of a report belongs to (`C1`..`I11`), by the id. */
  keyOf(id: string): string | undefined;
  /** Removes everything the fixture made, and only that. */
  drop(): Promise<void>;
}

const d = (monthDay: string) => new Date(`2026-${monthDay}T12:00:00.000Z`);
/** The default "last touched" of a record: inside the period, so the monthly package finds nothing unknowable. */
const TOUCHED = d('03-20');
const CREATED = d('01-01');

type Hist = [date: string, to: string];

/** What a seeding run has made so far: enough for `removeMade` to take back a run that stopped halfway. */
interface Made {
  permissions?: EnsuredPermissions;
  roleId?: string;
  userIds: string[];
  teamIds: string[];
  caseIds: Partial<Record<CaseKey, string>>;
  incidentIds: Partial<Record<IncidentKey, string>>;
}

/** Removes everything a (possibly partial) seeding run made, and only that. */
async function removeMade(
  scratch: ScratchDatabase,
  unit: string,
  made: Made,
): Promise<void> {
  const db: PrismaClient = scratch.db;
  const caseWhere = { caseId: { in: Object.values(made.caseIds) } };
  const incidentWhere = {
    incidentId: { in: Object.values(made.incidentIds) },
  };
  await db.vksMeetingRecord.deleteMany({
    where: { OR: [caseWhere, incidentWhere] },
  });
  await db.suspensionActionPlan.deleteMany({
    where: { OR: [caseWhere, incidentWhere] },
  });
  await db.subject.deleteMany({ where: caseWhere });
  await db.caseStatusHistory.deleteMany({ where: caseWhere });
  await db.incidentStatusHistory.deleteMany({ where: incidentWhere });
  await db.case.deleteMany({ where: { unit } });
  await db.incident.deleteMany({ where: { unitId: unit } });
  await db.userTeam.deleteMany({ where: { teamId: { in: made.teamIds } } });
  await db.team.deleteMany({ where: { id: { in: made.teamIds } } });
  await db.user.deleteMany({ where: { id: { in: made.userIds } } });
  if (made.roleId) {
    await db.rolePermission.deleteMany({ where: { roleId: made.roleId } });
    await db.role.delete({ where: { id: made.roleId } });
  }
  await made.permissions?.dropCreated();
}

/**
 * Seeds the fixture in `scratch.db` and returns what the specs need. Call `drop` in `afterAll`. A run that fails
 * halfway removes what it had made before it rethrows, so a failed seeding leaves no tagged row behind.
 */
export async function seedTdacBaseline(
  scratch: ScratchDatabase,
  tag = `tdb-${randomUUID().slice(0, 8)}`,
): Promise<TdacBaseline> {
  const made: Made = {
    userIds: [],
    teamIds: [],
    caseIds: {},
    incidentIds: {},
  };
  try {
    return await seed(scratch, tag, made);
  } catch (error) {
    await removeMade(scratch, `${tag}-unit`, made);
    throw error;
  }
}

async function seed(
  scratch: ScratchDatabase,
  tag: string,
  made: Made,
): Promise<TdacBaseline> {
  const db: PrismaClient = scratch.db;
  const unit = `${tag}-unit`;

  const permissions = await ensurePermissions(scratch, ['read:Case']);
  made.permissions = permissions;
  const role = await db.role.create({ data: { name: `${tag}-reader` } });
  made.roleId = role.id;
  await db.rolePermission.create({
    data: { roleId: role.id, permissionId: permissions.ids['read:Case'] },
  });
  const officer = await db.user.create({
    data: { username: `${tag}-officer`, passwordHash: 'x', roleId: role.id },
  });
  made.userIds.push(officer.id);
  const actor = await db.user.create({
    data: { username: `${tag}-actor`, passwordHash: 'x', roleId: role.id },
  });
  made.userIds.push(actor.id);
  const team = async (suffix: 'A' | 'B' | 'C') => {
    const { id } = await db.team.create({
      data: { code: `${tag}-${suffix}`, name: `${tag} Tổ ${suffix}` },
    });
    made.teamIds.push(id);
    return id;
  };
  const teams = { a: await team('A'), b: await team('B'), c: await team('C') };
  await db.userTeam.createMany({
    data: Object.values(teams).map((teamId) => ({ userId: actor.id, teamId })),
  });

  // Filled as the records are made; complete when `seed` returns.
  const caseIds = made.caseIds as Record<CaseKey, string>;
  const incidentIds = made.incidentIds as Record<IncidentKey, string>;

  const makeCase = async (
    key: CaseKey,
    status: CaseStatus,
    teamId: string,
    history: Hist[],
    over: Partial<Prisma.CaseUncheckedCreateInput> = {},
  ) => {
    const row = await db.case.create({
      data: {
        name: `${tag} ${key}`,
        caseCode: `${tag}-${key}`,
        unit,
        status,
        assignedTeamId: teamId,
        createdById: officer.id,
        investigatorId: officer.id,
        caseProvenance: 'DIRECT_DISCOVERY',
        deadline: VALID,
        createdAt: CREATED,
        updatedAt: TOUCHED,
        ...over,
      },
    });
    caseIds[key] = row.id;
    let from: CaseStatus | null = null;
    for (const [date, to] of history) {
      await db.caseStatusHistory.create({
        data: {
          caseId: row.id,
          fromStatus: from,
          toStatus: to as CaseStatus,
          changedById: officer.id,
          changedAt: d(date),
        },
      });
      from = to as CaseStatus;
    }
    return row.id;
  };
  const makeIncident = async (
    key: IncidentKey,
    status: IncidentStatus,
    teamId: string,
    history: Hist[],
    over: Partial<Prisma.IncidentUncheckedCreateInput> = {},
  ) => {
    const row = await db.incident.create({
      data: {
        code: `${tag}-${key}`,
        name: `${tag} ${key}`,
        unitId: unit,
        status,
        assignedTeamId: teamId,
        investigatorId: officer.id,
        deadline: VALID,
        createdAt: CREATED,
        updatedAt: TOUCHED,
        ...over,
      },
    });
    incidentIds[key] = row.id;
    let from: IncidentStatus = 'TIEP_NHAN';
    for (const [date, to] of history) {
      await db.incidentStatusHistory.create({
        data: {
          incidentId: row.id,
          fromStatus: from,
          toStatus: to as IncidentStatus,
          changedById: officer.id,
          createdAt: d(date),
        },
      });
      from = to as IncidentStatus;
    }
    return row.id;
  };
  const suspect = (
    caseId: string,
    fullName: string,
    over: Partial<Prisma.SubjectUncheckedCreateInput> = {},
  ) =>
    db.subject.create({
      data: {
        caseId,
        fullName: `${tag} ${fullName}`,
        type: 'SUSPECT',
        createdAt: d('01-02'),
        updatedAt: d('01-02'),
        ...over,
      },
    });
  const meeting = (
    target: { caseId: string } | { incidentId: string },
    date: string,
  ) =>
    db.vksMeetingRecord.create({
      data: {
        ...target,
        ngayTrao: d(date),
        noiDung: `${tag} meeting`,
        createdById: officer.id,
        createdAt: d(date),
        updatedAt: d(date),
      },
    });
  const plan = (
    target: { caseId: string } | { incidentId: string },
    tienDo: 'DAM_BAO' | 'DANG_THUC_HIEN',
  ) =>
    db.suspensionActionPlan.create({
      data: {
        ...target,
        ngayLap: d('03-05'),
        bienPhap: `${tag} remedy`,
        tienDo,
        createdById: officer.id,
        createdAt: d('03-05'),
        updatedAt: d('03-05'),
      },
    });

  // ── Cases ────────────────────────────────────────────────────────────────
  await makeCase(
    'C1',
    'TAM_DINH_CHI',
    teams.a,
    [
      ['01-02', 'DANG_DIEU_TRA'],
      ['01-15', 'TAM_DINH_CHI'],
    ],
    {
      lyDoTamDinhChiVuAn: ['CHUA_XAC_DINH_BI_CAN'],
      laCongNgheCao: true,
      soLanGiaHan: 2,
      daRaSoat: true,
      ngayTamDinhChi: d('01-15'),
      soQuyetDinhTamDinhChi: '15/QĐ-TĐC',
      ngayHetThoiHieu: EXPIRED,
    },
  );
  await makeCase(
    'C2',
    'TAM_DINH_CHI',
    teams.a,
    [
      ['01-02', 'DANG_DIEU_TRA'],
      ['03-05', 'TAM_DINH_CHI'],
    ],
    {
      lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH', 'BAT_KHA_KHANG'],
      ngayTamDinhChi: d('03-05'),
      ngayHetThoiHieu: VALID,
    },
  );
  await makeCase(
    'C3',
    'DANG_DIEU_TRA',
    teams.a,
    [
      ['01-02', 'DANG_DIEU_TRA'],
      ['03-03', 'TAM_DINH_CHI'],
      ['03-20', 'DANG_DIEU_TRA'],
    ],
    {
      lyDoTamDinhChiVuAn: ['BI_CAN_BENH_TAM_THAN'],
      ngayTamDinhChi: d('03-03'),
      ngayPhucHoi: d('03-20'),
      ketQuaPhucHoiVuAn: 'KET_LUAN_DE_NGHI_TRUY_TO',
      ngayHetThoiHieu: VALID,
    },
  );
  await makeCase(
    'C4',
    'DANG_DIEU_TRA',
    teams.b,
    [
      ['01-02', 'DANG_DIEU_TRA'],
      ['02-10', 'TAM_DINH_CHI'],
      ['03-12', 'DANG_DIEU_TRA'],
    ],
    {
      lyDoTamDinhChiVuAn: ['YEU_CAU_TAI_LIEU_CHUA_CO'],
      ngayTamDinhChi: d('02-10'),
      ngayPhucHoi: d('03-12'),
      ketQuaPhucHoiVuAn: 'DINH_CHI_DIEU_TRA',
      ngayHetThoiHieu: EXPIRED,
    },
  );
  await makeCase(
    'C5',
    'DINH_CHI',
    teams.b,
    [
      ['01-02', 'DANG_DIEU_TRA'],
      ['01-10', 'TAM_DINH_CHI'],
      ['03-25', 'DINH_CHI'],
    ],
    {
      lyDoTamDinhChiVuAn: ['KHONG_BIET_BI_CAN_O_DAU'],
      soLanGiaHan: 2,
      ngayTamDinhChi: d('01-10'),
      ngayDinhChiVuAn: d('03-25'),
      ngayHetThoiHieu: d('03-20'),
    },
  );
  await makeCase(
    'C6',
    'TAM_DINH_CHI',
    teams.b,
    [
      ['01-02', 'DANG_DIEU_TRA'],
      ['03-18', 'TAM_DINH_CHI'],
    ],
    {
      lyDoTamDinhChiVuAn: ['BAT_KHA_KHANG'],
      ngayTamDinhChi: d('03-18'),
      ngayHetThoiHieu: null,
      deadline: EXPIRED,
    },
  );
  await makeCase('C7', 'TAM_DINH_CHI', teams.a, [['01-20', 'TAM_DINH_CHI']], {
    lyDoTamDinhChiVuAn: ['CHUA_XAC_DINH_BI_CAN'],
    ngayHetThoiHieu: EXPIRED,
    deletedAt: d('02-10'),
  });
  await makeCase('C8', 'DANG_DIEU_TRA', teams.a, [['02-15', 'DANG_DIEU_TRA']], {
    createdAt: d('02-15'),
  });
  await makeCase('C9', 'TAM_DINH_CHI', teams.c, [['03-06', 'TAM_DINH_CHI']], {
    lyDoTamDinhChiVuAn: ['CHUA_XAC_DINH_BI_CAN'],
    ngayTamDinhChi: d('03-06'),
    ngayHetThoiHieu: VALID,
  });
  await makeCase('C10', 'TAM_DINH_CHI', teams.a, [], {
    ngayTamDinhChi: d('01-20'),
    ngayHetThoiHieu: VALID,
    updatedAt: d('01-25'),
  });

  // C11: the one reason the monthly PL08 list has no bucket for (see the monthly spec).
  await makeCase(
    'C11',
    'TAM_DINH_CHI',
    teams.a,
    [
      ['01-02', 'DANG_DIEU_TRA'],
      ['03-22', 'TAM_DINH_CHI'],
    ],
    {
      lyDoTamDinhChiVuAn: ['YEU_CAU_TAI_LIEU_CHUA_CO'],
      ngayTamDinhChi: d('03-22'),
      ngayHetThoiHieu: VALID,
    },
  );

  // ── Incidents ────────────────────────────────────────────────────────────
  await makeIncident(
    'I1',
    'TAM_DINH_CHI',
    teams.a,
    [
      ['01-02', 'DANG_XAC_MINH'],
      ['01-20', 'TAM_DINH_CHI'],
    ],
    {
      lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
      laCongNgheCaoVV: true,
      soLanGiaHan: 2,
      daRaSoatVV: true,
      xacDinhVuViecTamDung: true,
      ngayTamDinhChiVV: d('01-20'),
      soQuyetDinhTamDinhChiVV: '20/QĐ-TĐC',
      ngayHetThoiHieuVV: EXPIRED,
    },
  );
  await makeIncident(
    'I2',
    'TAM_DINH_CHI',
    teams.a,
    [
      ['01-02', 'DANG_XAC_MINH'],
      ['03-05', 'TAM_DINH_CHI'],
    ],
    {
      lyDoTamDinhChiVuViec: ['YEU_CAU_TAI_LIEU_CHUA_CO', 'CAN_CU_KHAC'],
      ngayTamDinhChiVV: d('03-05'),
      ngayHetThoiHieuVV: VALID,
      updatedAt: d('06-01'),
    },
  );
  await makeIncident(
    'I3',
    'PHUC_HOI_NGUON_TIN',
    teams.a,
    [
      ['01-02', 'DANG_XAC_MINH'],
      ['03-03', 'TAM_DINH_CHI'],
      ['03-20', 'PHUC_HOI_NGUON_TIN'],
    ],
    {
      lyDoTamDinhChiVuViec: ['BAT_KHA_KHANG'],
      ngayTamDinhChiVV: d('03-03'),
      ngayPhucHoiVV: d('03-20'),
      ketQuaPhucHoiVuViec: 'QUYET_DINH_KHOI_TO',
      ngayHetThoiHieuVV: VALID,
    },
  );
  await makeIncident(
    'I4',
    'PHUC_HOI_NGUON_TIN',
    teams.b,
    [
      ['01-02', 'DANG_XAC_MINH'],
      ['02-10', 'TAM_DINH_CHI'],
      ['03-12', 'PHUC_HOI_NGUON_TIN'],
    ],
    {
      lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_DINH_GIA'],
      ngayTamDinhChiVV: d('02-10'),
      ngayPhucHoiVV: d('03-12'),
      ketQuaPhucHoiVuViec: 'DANG_XAC_MINH',
      ngayHetThoiHieuVV: EXPIRED,
    },
  );
  await makeIncident(
    'I5',
    'DINH_CHI',
    teams.b,
    [
      ['01-02', 'DANG_XAC_MINH'],
      ['01-10', 'TAM_DINH_CHI'],
      ['03-25', 'DINH_CHI'],
    ],
    {
      lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_TUONG_TRO'],
      soLanGiaHan: 2,
      ngayTamDinhChiVV: d('01-10'),
      ngayQDKhongKhoiTo: d('03-25'),
      lyDoKhongKhoiTo: ['HET_THOI_HIEU'],
      ngayHetThoiHieuVV: d('03-20'),
    },
  );
  await makeIncident(
    'I6',
    'TDC_HET_THOI_HIEU',
    teams.a,
    [
      ['01-05', 'TAM_DINH_CHI'],
      ['03-08', 'TDC_HET_THOI_HIEU'],
    ],
    {
      lyDoTamDinhChiVuViec: ['BAT_KHA_KHANG'],
      ngayTamDinhChiVV: d('01-05'),
      ngayHetThoiHieuVV: d('03-07'),
    },
  );
  await makeIncident(
    'I7',
    'TAM_DINH_CHI',
    teams.b,
    [
      ['01-02', 'DANG_XAC_MINH'],
      ['03-18', 'TAM_DINH_CHI'],
    ],
    {
      lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
      ngayTamDinhChiVV: d('03-18'),
      ngayHetThoiHieuVV: null,
      deadline: EXPIRED,
    },
  );
  await makeIncident(
    'I8',
    'TAM_DINH_CHI',
    teams.a,
    [['01-20', 'TAM_DINH_CHI']],
    {
      lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
      ngayHetThoiHieuVV: EXPIRED,
      deletedAt: d('02-10'),
    },
  );
  await makeIncident(
    'I9',
    'DANG_XAC_MINH',
    teams.a,
    [['02-15', 'DANG_XAC_MINH']],
    { createdAt: d('02-15') },
  );
  await makeIncident(
    'I10',
    'TAM_DINH_CHI',
    teams.c,
    [['03-06', 'TAM_DINH_CHI']],
    {
      lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
      ngayTamDinhChiVV: d('03-06'),
      ngayHetThoiHieuVV: VALID,
    },
  );
  await makeIncident('I11', 'TAM_DINH_CHI', teams.a, [], {
    ngayTamDinhChiVV: d('01-20'),
    ngayHetThoiHieuVV: VALID,
    updatedAt: d('01-25'),
  });

  // ── Children: suspects, meetings, remedy plans ───────────────────────────
  // C1: two suspects and a deleted one (the exporter and the monthly package must not list the deleted one).
  await suspect(caseIds.C1, 'C1 suspect one');
  await suspect(caseIds.C1, 'C1 suspect two');
  await suspect(caseIds.C1, 'C1 suspect gone', { deletedAt: d('02-01') });
  // C2: one suspect and a witness (not a suspect).
  await suspect(caseIds.C2, 'C2 suspect one');
  await suspect(caseIds.C2, 'C2 witness', { type: 'WITNESS' });
  // Meetings: C1 and I1 inside the period (counted); C6 and I7 before it (not counted).
  await meeting({ caseId: caseIds.C1 }, '03-10');
  await meeting({ caseId: caseIds.C6 }, '02-10');
  await meeting({ incidentId: incidentIds.I1 }, '03-10');
  await meeting({ incidentId: incidentIds.I7 }, '02-10');
  // Plans: DAM_BAO on C1 and I1 (suspended at the end: counted); DANG_THUC_HIEN on C2 (not DAM_BAO); DAM_BAO on C3
  // and I3 (restored: not suspended at the end, so not counted).
  await plan({ caseId: caseIds.C1 }, 'DAM_BAO');
  await plan({ caseId: caseIds.C2 }, 'DANG_THUC_HIEN');
  await plan({ caseId: caseIds.C3 }, 'DAM_BAO');
  await plan({ incidentId: incidentIds.I1 }, 'DAM_BAO');
  await plan({ incidentId: incidentIds.I3 }, 'DAM_BAO');

  const byId = new Map<string, string>([
    ...Object.entries(caseIds).map(([k, v]) => [v, k] as [string, string]),
    ...Object.entries(incidentIds).map(([k, v]) => [v, k] as [string, string]),
  ]);

  return {
    tag,
    unit,
    teams,
    actorId: actor.id,
    officerId: officer.id,
    cases: caseIds,
    incidents: incidentIds,
    keyOf: (id) => byId.get(id),
    drop: () => removeMade(scratch, unit, made),
  };
}
