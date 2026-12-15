import { randomUUID } from 'node:crypto';
import {
  CaseStatus,
  IncidentStatus,
  type Case,
  type Prisma,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  ensurePermissions,
  openScratchDatabase,
  type EnsuredPermissions,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { IncidentsService } from '../incidents/incidents.service';
import {
  calendarDay,
  StayRegisterService,
} from '../stay-register/stay-register.service';
import { CasesService } from './cases.service';

/**
 * REGRESSION CONTRACT: what the direct edit of a case (Vụ án), `CasesService.update` (PUT /cases/:id), does when a
 * case goes into and out of suspension (Tạm đình chỉ) or discontinuance (Đình chỉ), for a case that has not adopted
 * the governed workflow and for one that has, with the governance switch `CASE_GOVERNANCE_V1` off and on; and the
 * counts on the "Tạm đình chỉ" and "Đình chỉ" cards of the case list and the "tam-dinh-chi" card of the incident
 * list. Pinned on a real PostgreSQL before the suspension register changed the service, so that the change shows
 * what it kept and what it altered (SPEC AC-R04, AC-R05; as-is H2, H5). The altered part (AC-28, AC-109): an edit
 * of an unadopted case into or out of the two states opens or closes its register entry through the register's one
 * door, in the same transaction.
 *
 * These tests state what the code does, including what looks odd (an unadopted case may be edited into suspension
 * with no decision number and no legal basis; the counter only ever goes up; with the switch on even an unadopted
 * case is refused a status change); they do not say it is right. Where the as-is document and the observed
 * behaviour differ, the observed behaviour is pinned.
 *
 * The services are the real ones, with the real audit log and the real governance checks; only collaborators the
 * edit never touches are stand-ins. Every record is made by this suite (the names carry a tag) and is removed
 * afterwards; the governance switch is put back as it was found.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const FLAG = 'CASE_GOVERNANCE_V1';
const C = CaseStatus;
const I = IncidentStatus;
const DAY = '2026-03-10';
const DAY_ISO = '2026-03-10T00:00:00.000Z';
const LATER_DAY = '2026-04-20';
const LATER_DAY_ISO = '2026-04-20T00:00:00.000Z';
const AFTER_RESTORATION = '2026-05-05';
const AFTER_RESTORATION_ISO = '2026-05-05T00:00:00.000Z';
const START_DEADLINE = '2026-05-01T00:00:00.000Z';
const SUSPENSION = {
  ngayTamDinhChi: DAY,
  lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH'],
};
const REFUSED_STATUS =
  'Use a governed legal action; recovery mode preserves adopted Case state';
const REFUSED_COLUMN =
  'Use a governed legal action to change adopted legal dates, reasons or deadlines';
const REFUSED_BY_SWITCH =
  'Governed Case changes require versioned legal commands';
const RESTORATION = {
  soQuyetDinhPhucHoi: '5/QĐ-PH',
  ngayPhucHoi: LATER_DAY,
  canCuPhucHoiVuAn: 'Điều 235',
};
const REGISTER_FLAG = 'stay-register';
/** What the edit answers about the entry it opened or closed. */
type Answer = {
  stayEntry?: {
    id: string;
    code: string;
    register: string;
    previousEntry?: { id: string; code: string };
    previousRecordLimitation?: { date: string } | null;
    previousManualLimitation?: unknown;
  };
};

/** How a case came to be adopted by the governed workflow: any one of the three marks is enough. */
type Adoption = 'revision' | 'rule' | 'fields';

run('the direct edit of a case around suspension, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let cases: CasesService;
  let casesWithoutDoor: CasesService;
  let incidents: IncidentsService;
  let permissions: EnsuredPermissions;
  let flagCreated = false;
  let flagWas: boolean | null = null;
  const tag = `csb-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;

  const setSwitch = (enabled: boolean) =>
    scratch.db.featureFlag.update({ where: { key: FLAG }, data: { enabled } });

  /** A case of this suite in the given state; `over` sets any column. Not adopted unless `over` says so. */
  const make = async (
    status: CaseStatus,
    over: Partial<Prisma.CaseUncheckedCreateInput> = {},
  ) => {
    n += 1;
    const row = await scratch.db.case.create({
      data: {
        name: `${tag} case ${n}`,
        assignedTeamId: id.team,
        createdById: id.officer,
        investigatorId: id.investigator,
        caseProvenance: 'DIRECT_DISCOVERY',
        status,
        ngayKhoiTo: new Date('2026-01-01'),
        deadline: new Date(START_DEADLINE),
        ...over,
      },
    });
    return row.id;
  };
  /** A case the governed workflow has taken over, in the way named. */
  const makeAdopted = (
    status: CaseStatus,
    by: Adoption,
    over: Partial<Prisma.CaseUncheckedCreateInput> = {},
  ) =>
    make(status, {
      ...(by === 'revision' && { governanceRevision: 1 }),
      ...(by === 'rule' && { governanceRuleVersionId: id.rule }),
      ...(by === 'fields' && { fieldDefinitionVersionId: id.fields }),
      ...over,
    });
  const stored = (caseId: string) =>
    scratch.db.case.findUniqueOrThrow({ where: { id: caseId } });
  const history = (caseId: string) =>
    scratch.db.caseStatusHistory.findMany({
      where: { caseId },
      orderBy: { changedAt: 'asc' },
    });
  const audits = (caseId: string) =>
    scratch.db.auditLog.findMany({
      where: { subjectId: caseId },
      orderBy: { createdAt: 'asc' },
    });
  const edit = (caseId: string, dto: Record<string, unknown>) =>
    cases.update(caseId, dto as never, id.officer, {
      ipAddress: '10.0.0.7',
      userAgent: 'jest',
    });
  /** The version stamp of a case, as the form sends it back (the switch demands it). */
  const stamp = async (caseId: string) => ({
    expectedUpdatedAt: (await stored(caseId)).updatedAt.toISOString(),
  });

  /** Names of the columns whose value differs between two reads of the same case, sorted. */
  const changedColumns = (before: Case, after: Case): string[] =>
    (Object.keys(before) as (keyof Case)[])
      .filter(
        (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
      )
      .sort();
  const iso = (value: Date | null) => value?.toISOString() ?? null;
  /** The audit row of `action`: rows of one transaction share their instant, so their order says nothing. */
  const ofAction = <T extends { action: string }>(rows: T[], action: string) =>
    rows.find((row) => row.action === action)!;
  /** The register entries of a case, oldest first. */
  const entries = (caseId: string) =>
    scratch.db.stayEntry.findMany({
      where: { caseId },
      orderBy: { createdAt: 'asc' },
    });
  /** "register status" of every entry of a case, oldest first. */
  const register = async (caseId: string) =>
    (await entries(caseId)).map((e) => `${e.register} ${e.status}`);

  /** Runs an edit that must succeed and returns the case before and after, with its history and audit rows. */
  const apply = async (caseId: string, dto: Record<string, unknown>) => {
    const before = await stored(caseId);
    const result = await edit(caseId, dto);
    const after = await stored(caseId);
    return {
      result,
      before,
      after,
      columns: changedColumns(before, after),
      history: await history(caseId),
      audits: await audits(caseId),
    };
  };

  /** Runs an edit that must be refused and shows that nothing was written at all. */
  const refuse = async (caseId: string, dto: Record<string, unknown>) => {
    const before = await stored(caseId);
    const registered = await entries(caseId);
    const historyRows = await history(caseId);
    const auditRows = await audits(caseId);
    const error = await edit(caseId, dto).then(
      () => {
        throw new Error('expected the edit to be refused');
      },
      (e: unknown) =>
        e as { getStatus(): number; getResponse(): unknown; message: string },
    );
    expect(await stored(caseId)).toEqual(before);
    expect(await entries(caseId)).toEqual(registered);
    expect(await history(caseId)).toEqual(historyRows);
    expect(await audits(caseId)).toEqual(auditRows);
    return error;
  };

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    // The case services ask the database what the actor may do: the role holds the case permissions.
    // Permission rows are the whole database's: the ones this suite has to create are taken back at the end.
    permissions = await ensurePermissions(scratch, [
      'read:Case',
      'create:Case',
      'edit:Case',
      'write:Case',
    ]);
    const role = await db.role.create({
      data: {
        name: `${tag}-officer`,
        permissions: {
          create: Object.values(permissions.ids).map((permissionId) => ({
            permissionId,
          })),
        },
      },
    });
    id.officer = (
      await db.user.create({
        data: {
          username: `${tag}-officer`,
          passwordHash: 'x',
          roleId: role.id,
        },
      })
    ).id;
    id.investigator = (
      await db.user.create({
        data: {
          username: `${tag}-investigator`,
          passwordHash: 'x',
          roleId: role.id,
        },
      })
    ).id;
    // Only used to scope the card counts to the records of this suite.
    id.statsInvestigator = (
      await db.user.create({
        data: {
          username: `${tag}-stats`,
          passwordHash: 'x',
          roleId: role.id,
        },
      })
    ).id;
    id.team = (
      await db.team.create({ data: { code: `${tag}-T`, name: `${tag} Tổ` } })
    ).id;
    await db.userTeam.createMany({
      data: [id.officer, id.investigator, id.statsInvestigator].map(
        (userId) => ({ userId, teamId: id.team }),
      ),
    });
    // The two marks of adoption that are rows of their own: any row will do, the edit reads only the reference.
    id.rule = (
      await db.caseRuleVersion.create({
        data: {
          code: tag,
          definition: {},
          contentHash: tag,
          authorId: id.officer,
          legalSources: [],
        },
      })
    ).id;
    id.fields = (
      await db.caseFieldDefinitionVersion.create({
        data: {
          code: tag,
          definition: {},
          contentHash: tag,
          authorId: id.officer,
        },
      })
    ).id;
    // The governance switch is the database's, not the suite's: its state is kept and put back at the end.
    const flag = await db.featureFlag.findUnique({ where: { key: FLAG } });
    if (flag) flagWas = flag.enabled;
    else {
      await db.featureFlag.create({
        data: { key: FLAG, label: `${tag} case governance`, enabled: false },
      });
      flagCreated = true;
    }
    const audit = new AuditService(db as never);
    const settings = {
      // The whole of time: the cards then count every record of the suite, with no date in the way.
      getKyThongKe: () =>
        Promise.resolve({
          ky: 'TAT_CA',
          truong: 'NGAY_TIEP_NHAN',
          tuNgay: null,
          denNgay: null,
        }),
    };
    const deadlineRules = new DeadlineRulesService(
      db as never,
      audit,
      {} as never,
    );
    cases = new CasesService(
      db as never,
      audit,
      settings as never,
      {} as never,
      { emit: () => false } as never,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      new StayRegisterService(audit, deadlineRules, {} as never),
    );
    // As a service built without the register's door: it must not move a case past the register.
    casesWithoutDoor = new CasesService(
      db as never,
      audit,
      settings as never,
      {} as never,
      { emit: () => false } as never,
    );
    incidents = new IncidentsService(
      db as never,
      audit,
      settings as never,
      deadlineRules,
      {} as never,
      { emit: () => false } as never,
      {} as never,
      {} as never,
    );
  });

  afterAll(async () => {
    // A failed beforeAll may have left nothing to clean; the original error is the one to show.
    if (!scratch) return;
    const { db } = scratch;
    try {
      // Every delete is scoped by the tag of this suite, never by an id that may not exist.
      const mine = (
        await db.case.findMany({
          where: { name: { startsWith: tag } },
          select: { id: true },
        })
      ).map((row) => row.id);
      const users = [id.officer, id.investigator, id.statsInvestigator].filter(
        Boolean,
      );
      await db.auditLog.deleteMany({
        where: {
          OR: [{ userId: { in: users } }, { subjectId: { in: mine } }],
        },
      });
      const registered = { entry: { caseId: { in: mine } } };
      await db.stayEntryChange.deleteMany({ where: registered });
      await db.stayEntryAccused.deleteMany({ where: registered });
      // A discontinuation entry points at the suspension entry it continues: it goes first.
      await db.stayEntry.deleteMany({
        where: { caseId: { in: mine }, previousEntryId: { not: null } },
      });
      await db.stayEntry.deleteMany({ where: { caseId: { in: mine } } });
      await db.caseStatusHistory.deleteMany({
        where: { caseId: { in: mine } },
      });
      await db.case.deleteMany({ where: { id: { in: mine } } });
      await db.incident.deleteMany({ where: { code: { startsWith: tag } } });
      await db.caseRuleVersion.deleteMany({ where: { code: tag } });
      await db.caseFieldDefinitionVersion.deleteMany({ where: { code: tag } });
      await db.userTeam.deleteMany({
        where: { team: { code: { startsWith: tag } } },
      });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
    } finally {
      // The governance switch is the database's: it is put back whatever happened above.
      try {
        if (flagCreated)
          await db.featureFlag.deleteMany({ where: { key: FLAG } });
        else if (flagWas !== null) await setSwitch(flagWas);
      } finally {
        try {
          await permissions?.dropCreated();
        } finally {
          await scratch.close();
        }
      }
    }
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('a case the governed workflow has not taken over, switch off', () => {
    beforeAll(() => setSwitch(false));

    it('goes into suspension with a real decision date and a reason: the counter rises and the columns are stored', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      const {
        before,
        after,
        columns,
        history: rows,
        audits: logs,
        result,
      } = await apply(caseId, { status: C.TAM_DINH_CHI, ...SUSPENSION });

      expect(result).toMatchObject({
        success: true,
        message: 'Cập nhật vụ án thành công',
      });
      expect(after.status).toBe(C.TAM_DINH_CHI);
      expect(after.ngayGiaiQuyet).toBeNull();
      expect(before.soLanTamDinhChi).toBe(0);
      expect(after.soLanTamDinhChi).toBe(1);
      expect(iso(after.ngayTamDinhChi)).toBe(DAY_ISO);
      expect(after.lyDoTamDinhChiVuAn).toEqual(['CHUA_CO_KET_QUA_GIAM_DINH']);
      // The whole write: nothing but the state, the three columns of the suspension, the counter and the stamp.
      expect(columns).toEqual([
        'lyDoTamDinhChiVuAn',
        'metadata',
        'ngayTamDinhChi',
        'soLanTamDinhChi',
        'status',
        'updatedAt',
      ]);
      // The edit writes no decision number, no legal basis and no restoration column of its own accord.
      expect(after.soQuyetDinhTamDinhChi).toBeNull();
      expect(after.canCuTamDinhChiVuAn).toBeNull();
      expect(after.ngayPhucHoi).toBeNull();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        caseId,
        fromStatus: C.DANG_DIEU_TRA,
        toStatus: C.TAM_DINH_CHI,
        changedById: id.officer,
      });
      expect(logs.map((l) => l.action).sort()).toEqual([
        'CASE_STATUS_CHANGED',
        'CASE_UPDATED',
      ]);
      expect(ofAction(logs, 'CASE_STATUS_CHANGED').metadata).toMatchObject({
        fromStatus: C.DANG_DIEU_TRA,
        toStatus: C.TAM_DINH_CHI,
      });
      // AC-28: saved, the register holds the entry at once.
      expect(await register(caseId)).toEqual(['SUSPENSION ACTIVE']);
    });

    it('takes the decision number, the legal basis and the free-text reason when they are sent, and nothing else of its own', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      const { after, columns } = await apply(caseId, {
        status: C.TAM_DINH_CHI,
        ...SUSPENSION,
        soQuyetDinhTamDinhChi: '12/QĐ-TĐC',
        canCuTamDinhChiVuAn: 'Điều 229 khoản 1',
        lyDoTamDinhChiText: 'waiting for the expert opinion',
      });
      expect(after.soQuyetDinhTamDinhChi).toBe('12/QĐ-TĐC');
      expect(after.canCuTamDinhChiVuAn).toBe('Điều 229 khoản 1');
      expect(after.lyDoTamDinhChiText).toBe('waiting for the expert opinion');
      expect(columns).toEqual([
        'canCuTamDinhChiVuAn',
        'lyDoTamDinhChiText',
        'lyDoTamDinhChiVuAn',
        'metadata',
        'ngayTamDinhChi',
        'soLanTamDinhChi',
        'soQuyetDinhTamDinhChi',
        'status',
        'updatedAt',
      ]);
    });

    it.each([
      C.TIEP_NHAN,
      C.DANG_XAC_MINH,
      C.DA_XAC_MINH,
      C.DANG_DIEU_TRA,
      C.DA_KET_LUAN,
    ])(
      'goes into suspension from %s: there is no transition table',
      async (from) => {
        const caseId = await make(from);
        const { after } = await apply(caseId, {
          status: C.TAM_DINH_CHI,
          ...SUSPENSION,
        });
        expect(after.status).toBe(C.TAM_DINH_CHI);
        expect(after.soLanTamDinhChi).toBe(1);
        expect((await entries(caseId))[0]).toMatchObject({
          register: 'SUSPENSION',
          status: 'ACTIVE',
          previousStatus: from,
        });
      },
    );

    it('is refused a suspension with no reason, or with an empty list of reasons: nothing is written', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      for (const dto of [
        { status: C.TAM_DINH_CHI, ngayTamDinhChi: DAY },
        {
          status: C.TAM_DINH_CHI,
          ngayTamDinhChi: DAY,
          lyDoTamDinhChiVuAn: [],
        },
      ]) {
        const error = await refuse(caseId, dto);
        expect(error.getStatus()).toBe(400);
        expect(error.message).toBe('Suspension reason required');
      }
    });

    it.each([
      ['no decision date', {}, 'Complete YYYY-MM-DD date required'],
      [
        'an empty decision date',
        { ngayTamDinhChi: '' },
        'Complete YYYY-MM-DD date required',
      ],
      [
        'a date with a time on it',
        { ngayTamDinhChi: `${DAY}T00:00:00.000Z` },
        'Complete YYYY-MM-DD date required',
      ],
      [
        'a day that does not exist',
        { ngayTamDinhChi: '2026-02-30' },
        'Invalid civil date',
      ],
    ])(
      'is refused a suspension with %s: nothing is written',
      async (_label, extra, message) => {
        const caseId = await make(C.DANG_DIEU_TRA);
        const error = await refuse(caseId, {
          status: C.TAM_DINH_CHI,
          lyDoTamDinhChiVuAn: SUSPENSION.lyDoTamDinhChiVuAn,
          ...extra,
        });
        expect(error.getStatus()).toBe(400);
        expect(error.message).toBe(message);
      },
    );

    it('counts one more suspension each time it goes in: the counter is never lowered', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      await edit(caseId, { status: C.TAM_DINH_CHI, ...SUSPENSION });
      await edit(caseId, { status: C.DANG_DIEU_TRA, ...RESTORATION });
      expect((await stored(caseId)).soLanTamDinhChi).toBe(1);
      await edit(caseId, {
        status: C.TAM_DINH_CHI,
        ngayTamDinhChi: AFTER_RESTORATION,
        lyDoTamDinhChiVuAn: SUSPENSION.lyDoTamDinhChiVuAn,
      });
      const after = await stored(caseId);
      expect(after.soLanTamDinhChi).toBe(2);
      expect(iso(after.ngayTamDinhChi)).toBe(AFTER_RESTORATION_ISO);
      expect(
        (await history(caseId)).map((h) => `${h.fromStatus}>${h.toStatus}`),
      ).toEqual([
        'DANG_DIEU_TRA>TAM_DINH_CHI',
        'TAM_DINH_CHI>DANG_DIEU_TRA',
        'DANG_DIEU_TRA>TAM_DINH_CHI',
      ]);
      expect((await entries(caseId)).map((e) => e.sequenceNo)).toEqual([1, 2]);
      expect(await register(caseId)).toEqual([
        'SUSPENSION RESTORED',
        'SUSPENSION ACTIVE',
      ]);
    });

    it('sent the status it already has, it writes no history, no counter and asks for no reason', async () => {
      const caseId = await make(C.TAM_DINH_CHI, {
        soLanTamDinhChi: 1,
        ngayTamDinhChi: new Date(DAY_ISO),
      });
      const {
        before,
        after,
        columns,
        history: rows,
        audits: logs,
      } = await apply(caseId, { status: C.TAM_DINH_CHI, ghiChuKhac: 'note' });
      expect(after.soLanTamDinhChi).toBe(before.soLanTamDinhChi);
      expect(columns).toEqual(['ghiChuKhac', 'metadata', 'updatedAt']);
      expect(rows).toHaveLength(0);
      expect(logs.map((l) => l.action)).toEqual(['CASE_UPDATED']);
      expect(await entries(caseId)).toHaveLength(0);
    });

    // observed behaviour; as-is.md differs (see PROGRESS)
    it('goes into discontinuance with the status alone: no date, no reason, no number is asked for', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      const {
        after,
        columns,
        history: rows,
        audits: logs,
      } = await apply(caseId, { status: C.DINH_CHI });
      expect(after.status).toBe(C.DINH_CHI);
      expect(after.soLanTamDinhChi).toBe(0);
      expect(after.soQDDinhChiVuAn).toBeNull();
      expect(after.ngayDinhChiVuAn).toBeNull();
      // Discontinuance is an end state: the milestone of resolution is stamped with the status. Suspension is not.
      expect(after.ngayGiaiQuyet).not.toBeNull();
      expect(columns).toEqual([
        'metadata',
        'ngayGiaiQuyet',
        'status',
        'updatedAt',
      ]);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        fromStatus: C.DANG_DIEU_TRA,
        toStatus: C.DINH_CHI,
      });
      expect(logs.map((l) => l.action).sort()).toEqual([
        'CASE_STATUS_CHANGED',
        'CASE_UPDATED',
      ]);
      // The entry is saved however incomplete, and flagged (BR-27).
      expect(await register(caseId)).toEqual(['DISCONTINUATION ACTIVE']);
      expect((await entries(caseId))[0]).toMatchObject({
        missingDecision: true,
        decisionNumber: null,
        decisionDate: null,
      });
    });

    // observed behaviour; as-is.md differs (see PROGRESS)
    it('takes the discontinuance decision number and date when they are sent', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      const { after, columns } = await apply(caseId, {
        status: C.DINH_CHI,
        soQDDinhChiVuAn: '33/QĐ-ĐC',
        ngayDinhChiVuAn: DAY,
      });
      expect(after.soQDDinhChiVuAn).toBe('33/QĐ-ĐC');
      expect(iso(after.ngayDinhChiVuAn)).toBe(DAY_ISO);
      expect(columns).toEqual([
        'metadata',
        'ngayDinhChiVuAn',
        'ngayGiaiQuyet',
        'soQDDinhChiVuAn',
        'status',
        'updatedAt',
      ]);
      expect((await entries(caseId))[0]).toMatchObject({
        register: 'DISCONTINUATION',
        decisionNumber: '33/QĐ-ĐC',
        decisionDate: new Date(DAY_ISO),
        missingDecision: false,
      });
    });

    // observed behaviour; as-is.md differs (see PROGRESS)
    it('goes from suspension to discontinuance with the status alone, and the counter stays', async () => {
      const caseId = await make(C.TAM_DINH_CHI, {
        soLanTamDinhChi: 1,
        ngayTamDinhChi: new Date(DAY_ISO),
        lyDoTamDinhChiVuAn: ['BAT_KHA_KHANG'],
      });
      const { before, after, columns } = await apply(caseId, {
        status: C.DINH_CHI,
      });
      expect(after.status).toBe(C.DINH_CHI);
      expect(after.soLanTamDinhChi).toBe(1);
      expect(iso(after.ngayTamDinhChi)).toBe(iso(before.ngayTamDinhChi));
      expect(before.ngayGiaiQuyet).toBeNull();
      expect(after.ngayGiaiQuyet).not.toBeNull();
      expect(columns).toEqual([
        'metadata',
        'ngayGiaiQuyet',
        'status',
        'updatedAt',
      ]);
      // Suspended before the register existed: no entry to move, one opens in the discontinuation register (BR-03).
      expect(await register(caseId)).toEqual(['DISCONTINUATION ACTIVE']);
    });

    it('comes back from suspension to investigating with the status alone: the suspension columns stay as they were', async () => {
      const caseId = await make(C.TAM_DINH_CHI, {
        soLanTamDinhChi: 1,
        ngayTamDinhChi: new Date(DAY_ISO),
        lyDoTamDinhChiVuAn: ['BAT_KHA_KHANG'],
        soQuyetDinhTamDinhChi: '12/QĐ-TĐC',
      });
      const {
        before,
        after,
        columns,
        history: rows,
      } = await apply(caseId, {
        status: C.DANG_DIEU_TRA,
      });
      expect(after.status).toBe(C.DANG_DIEU_TRA);
      expect(after.soLanTamDinhChi).toBe(1);
      expect(iso(after.ngayTamDinhChi)).toBe(DAY_ISO);
      expect(after.lyDoTamDinhChiVuAn).toEqual(['BAT_KHA_KHANG']);
      expect(after.soQuyetDinhTamDinhChi).toBe('12/QĐ-TĐC');
      // No restoration date, number or outcome is invented: the edit records only the new state.
      expect(after.ngayPhucHoi).toBeNull();
      expect(after.soQuyetDinhPhucHoi).toBeNull();
      expect(after.ketQuaPhucHoiVuAn).toBeNull();
      expect(columns).toEqual(['metadata', 'status', 'updatedAt']);
      expect(before.deadline).toEqual(after.deadline);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        fromStatus: C.TAM_DINH_CHI,
        toStatus: C.DANG_DIEU_TRA,
      });
      // Suspended before the register existed: there is no entry to close, and none is made up.
      expect(await entries(caseId)).toHaveLength(0);
    });

    // observed behaviour; as-is.md differs (see PROGRESS)
    it('comes back from discontinuance to investigating with the status alone: the resolution milestone is cleared', async () => {
      const caseId = await make(C.DINH_CHI, {
        ngayGiaiQuyet: new Date(DAY_ISO),
        soQDDinhChiVuAn: '33/QĐ-ĐC',
        ngayDinhChiVuAn: new Date(DAY_ISO),
      });
      const {
        after,
        columns,
        history: rows,
      } = await apply(caseId, {
        status: C.DANG_DIEU_TRA,
      });
      expect(after.status).toBe(C.DANG_DIEU_TRA);
      expect(after.ngayGiaiQuyet).toBeNull();
      // The discontinuance decision stays on the record.
      expect(after.soQDDinhChiVuAn).toBe('33/QĐ-ĐC');
      expect(iso(after.ngayDinhChiVuAn)).toBe(DAY_ISO);
      expect(columns).toEqual([
        'metadata',
        'ngayGiaiQuyet',
        'status',
        'updatedAt',
      ]);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        fromStatus: C.DINH_CHI,
        toStatus: C.DANG_DIEU_TRA,
      });
    });

    // observed behaviour; as-is.md differs (see PROGRESS)
    it('ignores a suspension counter sent by the caller: the counter is moved only by going into suspension', async () => {
      const caseId = await make(C.DANG_DIEU_TRA, { soLanTamDinhChi: 2 });
      const { after, columns } = await apply(caseId, {
        soLanTamDinhChi: 9,
        ghiChuKhac: 'note',
      });
      expect(after.soLanTamDinhChi).toBe(2);
      expect(columns).toEqual(['ghiChuKhac', 'metadata', 'updatedAt']);
    });

    it('takes the restoration columns when they are sent', async () => {
      const caseId = await make(C.TAM_DINH_CHI, { soLanTamDinhChi: 1 });
      const { after } = await apply(caseId, {
        status: C.DANG_DIEU_TRA,
        ngayPhucHoi: LATER_DAY,
        soQuyetDinhPhucHoi: '5/QĐ-PH',
        canCuPhucHoiVuAn: 'Điều 229',
        ketQuaPhucHoiVuAn: 'DANG_DIEU_TRA_XAC_MINH',
      });
      expect(iso(after.ngayPhucHoi)).toBe(LATER_DAY_ISO);
      expect(after.soQuyetDinhPhucHoi).toBe('5/QĐ-PH');
      expect(after.canCuPhucHoiVuAn).toBe('Điều 229');
      expect(after.ketQuaPhucHoiVuAn).toBe('DANG_DIEU_TRA_XAC_MINH');
      expect(after.status).toBe(C.DANG_DIEU_TRA);
      expect(after.soLanTamDinhChi).toBe(1);
    });

    it('may change the deadline of a case that is not suspended, without a status; the suspension columns sent with it are left out (BR-21)', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      const { after, history: rows } = await apply(caseId, {
        ...SUSPENSION,
        deadline: LATER_DAY,
      });
      expect(after.status).toBe(C.DANG_DIEU_TRA);
      expect(after.ngayTamDinhChi).toBeNull();
      expect(after.lyDoTamDinhChiVuAn).toEqual([]);
      expect(iso(after.deadline)).toBe(LATER_DAY_ISO);
      expect(after.soLanTamDinhChi).toBe(0);
      expect(rows).toHaveLength(0);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('a case the governed workflow has not taken over, switch on', () => {
    beforeAll(() => setSwitch(true));
    afterAll(() => setSwitch(false));

    // as-is H2 says such a case "can still be edited directly even when the switch is on". That holds for every
    // column but the status: the switch refuses a status change whatever the case, and refuses any edit that does
    // not carry the version stamp of the form.
    it('is refused a status change into suspension even with the stamp: nothing is written', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      const error = await refuse(caseId, {
        status: C.TAM_DINH_CHI,
        ...SUSPENSION,
        ...(await stamp(caseId)),
      });
      expect(error.getStatus()).toBe(400);
      expect(error.message).toBe(REFUSED_BY_SWITCH);
      expect(await entries(caseId)).toHaveLength(0);
    });

    it('is refused a status change into discontinuance, and one back to investigating, even with the stamp', async () => {
      const toDiscontinued = await make(C.DANG_DIEU_TRA);
      const error1 = await refuse(toDiscontinued, {
        status: C.DINH_CHI,
        ...(await stamp(toDiscontinued)),
      });
      expect(error1.message).toBe(REFUSED_BY_SWITCH);
      const fromSuspended = await make(C.TAM_DINH_CHI, { soLanTamDinhChi: 1 });
      const error2 = await refuse(fromSuspended, {
        status: C.DANG_DIEU_TRA,
        ...(await stamp(fromSuspended)),
      });
      expect(error2.getStatus()).toBe(400);
      expect(error2.message).toBe(REFUSED_BY_SWITCH);
    });

    it('is refused any edit that does not carry the stamp, even one that does not touch the status', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      const error = await refuse(caseId, { ghiChuKhac: 'note' });
      expect(error.message).toBe(REFUSED_BY_SWITCH);
    });

    it("lets the columns of suspension go by, as long as the status stays: they are the register's (BR-21)", async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      const {
        after,
        columns,
        history: rows,
      } = await apply(caseId, {
        ...SUSPENSION,
        ghiChuKhac: 'note',
        ...(await stamp(caseId)),
      });
      expect(after.status).toBe(C.DANG_DIEU_TRA);
      expect(after.ngayTamDinhChi).toBeNull();
      expect(after.lyDoTamDinhChiVuAn).toEqual([]);
      expect(after.soLanTamDinhChi).toBe(0);
      expect(after.ghiChuKhac).toBe('note');
      expect(columns).toEqual(['ghiChuKhac', 'metadata', 'updatedAt']);
      expect(rows).toHaveLength(0);
    });

    it('is refused the status change by the reason check first when the reason is missing', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      const error = await refuse(caseId, {
        status: C.TAM_DINH_CHI,
        ngayTamDinhChi: DAY,
        ...(await stamp(caseId)),
      });
      expect(error.message).toBe('Suspension reason required');
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  // The lock is the case's own (as-is H2): the same answers with the switch off and on.
  describe.each([
    ['off', false],
    ['on', true],
  ])(
    'a case the governed workflow has taken over, switch %s',
    (_name, enabled) => {
      beforeAll(() => setSwitch(enabled));
      afterAll(() => setSwitch(false));

      describe.each<[string, Adoption]>([
        ['by its revision', 'revision'],
        ['by its rule version', 'rule'],
        ['by its field definition version', 'fields'],
      ])('adopted %s', (_how, by) => {
        it.each([
          [C.DANG_DIEU_TRA, C.TAM_DINH_CHI],
          [C.DANG_DIEU_TRA, C.DINH_CHI],
          [C.TAM_DINH_CHI, C.DANG_DIEU_TRA],
          [C.TAM_DINH_CHI, C.DINH_CHI],
          [C.DANG_DIEU_TRA, C.DA_KET_LUAN],
        ])(
          'is refused a status change from %s to %s: nothing is written',
          async (from, to) => {
            const caseId = await makeAdopted(from, by);
            const error = await refuse(caseId, {
              status: to,
              ...(to === C.TAM_DINH_CHI ? SUSPENSION : {}),
              ...(await stamp(caseId)),
            });
            expect(error.getStatus()).toBe(400);
            expect(error.message).toBe(REFUSED_STATUS);
          },
        );

        it('lets the status it already has go by and edits the other columns', async () => {
          const caseId = await makeAdopted(C.TAM_DINH_CHI, by, {
            soLanTamDinhChi: 1,
          });
          const { after, rows } = await (async () => {
            const result = await apply(caseId, {
              status: C.TAM_DINH_CHI,
              ghiChuKhac: 'note',
              ...(await stamp(caseId)),
            });
            return { after: result.after, rows: result.history };
          })();
          expect(after.status).toBe(C.TAM_DINH_CHI);
          expect(after.ghiChuKhac).toBe('note');
          expect(after.soLanTamDinhChi).toBe(1);
          expect(rows).toHaveLength(0);
        });

        it.each([
          ['deadline', { deadline: LATER_DAY }],
          ['ngayKhoiTo', { ngayKhoiTo: LATER_DAY }],
          ['ngayTamDinhChi', { ngayTamDinhChi: LATER_DAY }],
          ['ngayPhucHoi', { ngayPhucHoi: LATER_DAY }],
          ['ngayDinhChiVuAn', { ngayDinhChiVuAn: LATER_DAY }],
          ['lyDoTamDinhChiVuAn', { lyDoTamDinhChiVuAn: ['BAT_KHA_KHANG'] }],
          ['lyDoTamDinhChiText', { lyDoTamDinhChiText: 'a reason' }],
          ['canCuTamDinhChiVuAn', { canCuTamDinhChiVuAn: 'a basis' }],
          ['canCuPhucHoiVuAn', { canCuPhucHoiVuAn: 'a basis' }],
          [
            'ketQuaPhucHoiVuAn',
            { ketQuaPhucHoiVuAn: 'DANG_DIEU_TRA_XAC_MINH' },
          ],
          ['soQuyetDinhTamDinhChi', { soQuyetDinhTamDinhChi: '12/QĐ-TĐC' }],
          ['soQuyetDinhPhucHoi', { soQuyetDinhPhucHoi: '5/QĐ-PH' }],
          ['soQDDinhChiVuAn', { soQDDinhChiVuAn: '33/QĐ-ĐC' }],
        ])(
          'is refused a change of the legal column %s: nothing is written',
          async (_column, dto) => {
            const caseId = await makeAdopted(C.DANG_DIEU_TRA, by);
            const error = await refuse(caseId, {
              ...dto,
              ...(await stamp(caseId)),
            });
            expect(error.getStatus()).toBe(400);
            expect(error.message).toBe(REFUSED_COLUMN);
          },
        );

        // observed behaviour; as-is.md differs (see PROGRESS)
        it('lets a suspension counter sent by the caller go by: it is never written, so there is nothing to refuse', async () => {
          const caseId = await makeAdopted(C.DANG_DIEU_TRA, by, {
            soLanTamDinhChi: 2,
          });
          const { after } = await apply(caseId, {
            soLanTamDinhChi: 9,
            ghiChuKhac: 'note',
            ...(await stamp(caseId)),
          });
          expect(after.soLanTamDinhChi).toBe(2);
          expect(after.ghiChuKhac).toBe('note');
        });

        it('lets a legal column go by when the value sent is the one stored, and edits the others', async () => {
          const caseId = await makeAdopted(C.TAM_DINH_CHI, by, {
            soLanTamDinhChi: 1,
            ngayTamDinhChi: new Date(DAY_ISO),
            lyDoTamDinhChiVuAn: ['BAT_KHA_KHANG'],
            soQuyetDinhTamDinhChi: '12/QĐ-TĐC',
          });
          const { after, columns } = await apply(caseId, {
            ngayTamDinhChi: DAY,
            lyDoTamDinhChiVuAn: ['BAT_KHA_KHANG'],
            soQuyetDinhTamDinhChi: '12/QĐ-TĐC',
            soLanTamDinhChi: 1,
            deadline: START_DEADLINE,
            ghiChuKhac: 'note',
            ...(await stamp(caseId)),
          });
          expect(after.ghiChuKhac).toBe('note');
          expect(after.status).toBe(C.TAM_DINH_CHI);
          // The legal columns sent with their stored values are not writes: only the note and the stamp change.
          expect(columns).toEqual(['ghiChuKhac', 'metadata', 'updatedAt']);
        });
      });

      it('is refused the status change by the case first, before the switch has its say', async () => {
        const caseId = await makeAdopted(C.DANG_DIEU_TRA, 'revision');
        // No stamp: with the switch on, the stamp check would refuse too; the case's own refusal comes first.
        const error = await refuse(caseId, { status: C.DINH_CHI });
        expect(error.message).toBe(REFUSED_STATUS);
      });

      it('is refused a change of the legal column by the case first, before the switch has its say', async () => {
        const caseId = await makeAdopted(C.DANG_DIEU_TRA, 'revision');
        const error = await refuse(caseId, { ngayTamDinhChi: LATER_DAY });
        expect(error.message).toBe(REFUSED_COLUMN);
      });
    },
  );

  // ---------------------------------------------------------------------------------------------------------------
  describe('the suspension register follows the direct edit of an unadopted case (AC-28, AC-109)', () => {
    beforeAll(() => setSwitch(false));

    const suspended = async (
      over: Partial<Prisma.CaseUncheckedCreateInput> = {},
    ) => {
      const caseId = await make(C.DANG_DIEU_TRA, over);
      await edit(caseId, { status: C.TAM_DINH_CHI, ...SUSPENSION });
      return caseId;
    };
    const stayCode = (error: { getResponse(): unknown }) =>
      (error.getResponse() as { code?: string }).code;

    it('opens the suspension entry with the decision of the edit, the status and phase before, and answers with it', async () => {
      const caseId = await make(C.DANG_DIEU_TRA, {
        investigationPhase: 'INITIAL',
      });
      const {
        after,
        result,
        audits: logs,
      } = await apply(caseId, {
        status: C.TAM_DINH_CHI,
        ...SUSPENSION,
        soQuyetDinhTamDinhChi: '12/QĐ-TĐC',
        canCuTamDinhChiVuAn: 'Điều 229 khoản 1',
      });
      const [entry, ...others] = await entries(caseId);
      expect(others).toHaveLength(0);
      expect(entry).toMatchObject({
        register: 'SUSPENSION',
        status: 'ACTIVE',
        source: 'FROM_CASE',
        recordKind: 'CASE',
        sequenceNo: 1,
        previousStatus: C.DANG_DIEU_TRA,
        previousInvestigationPhase: 'INITIAL',
        decisionNumber: '12/QĐ-TĐC',
        decisionDate: new Date(DAY_ISO),
        reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'],
        legalBasisClause: 'Điều 229 khoản 1',
        assignedTeamId: id.team,
        custodyOfficerId: id.investigator,
        createdById: id.officer,
        missingDecision: false,
      });
      // AC-30: the old columns of the case say what the entry says.
      expect(after.soQuyetDinhTamDinhChi).toBe('12/QĐ-TĐC');
      expect(after.canCuTamDinhChiVuAn).toBe('Điều 229 khoản 1');
      expect((result.data as Answer).stayEntry).toMatchObject({
        id: entry.id,
        code: entry.code,
        register: 'SUSPENSION',
      });
      // The audit of the edit shows what the edit changed, the columns the register wrote included.
      expect(JSON.stringify(ofAction(logs, 'CASE_UPDATED').metadata)).toContain(
        '12/QĐ-TĐC',
      );
      const created = await audits(entry.id);
      expect(created.map((l) => l.action)).toEqual(['STAY_ENTRY_CREATED']);
      expect(created[0]).toMatchObject({
        userId: id.officer,
        ipAddress: '10.0.0.7',
      });
    });

    it('keeps one limitation date on the case and the entry, from the class and the day sent in the same edit', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      const { after, result } = await apply(caseId, {
        status: C.TAM_DINH_CHI,
        ...SUSPENSION,
        capDoToiPham: 'NGHIEM_TRONG',
        ngayXayRa: '2025-06-15',
        ngayHetThoiHieu: '2027-01-01',
      });
      const [entry] = await entries(caseId);
      expect(entry.severity).toBe('NGHIEM_TRONG');
      expect(iso(entry.limitationEndsOn)).toBe('2035-06-15T00:00:00.000Z');
      expect(iso(after.ngayHetThoiHieu)).toBe(iso(entry.limitationEndsOn));
      // The date typed by hand is not lost: it is answered as a suggestion (AC-30).
      expect(
        (result.data as Answer).stayEntry?.previousRecordLimitation,
      ).toEqual({ date: '2027-01-01' });
    });

    it('moves the suspension entry to the discontinuation register when the case is discontinued', async () => {
      const caseId = await suspended();
      const { after, result } = await apply(caseId, {
        status: C.DINH_CHI,
        soQDDinhChiVuAn: '33/QĐ-ĐC',
        ngayDinhChiVuAn: LATER_DAY,
      });
      const [first, second] = await entries(caseId);
      expect(await register(caseId)).toEqual([
        'SUSPENSION MOVED_TO_DISCONTINUATION',
        'DISCONTINUATION ACTIVE',
      ]);
      expect(second.previousEntryId).toBe(first.id);
      expect(second).toMatchObject({
        previousStatus: C.TAM_DINH_CHI,
        decisionNumber: '33/QĐ-ĐC',
        decisionDate: new Date(LATER_DAY_ISO),
      });
      expect(after.soQDDinhChiVuAn).toBe('33/QĐ-ĐC');
      expect(after.soLanTamDinhChi).toBe(1);
      expect(iso(after.ngayTamDinhChi)).toBe(DAY_ISO);
      expect((result.data as Answer).stayEntry).toMatchObject({
        id: second.id,
        register: 'DISCONTINUATION',
        previousEntry: { id: first.id, code: first.code },
      });
    });

    it('gives the entry it ends the class and the day changed in the same edit, before ending it (BR-34)', async () => {
      const caseId = await suspended();
      await edit(caseId, {
        status: C.DINH_CHI,
        capDoToiPham: 'NGHIEM_TRONG',
        ngayXayRa: '2025-06-15',
      });
      for (const entry of await entries(caseId)) {
        expect(entry.severity).toBe('NGHIEM_TRONG');
        expect(iso(entry.limitationEndsOn)).toBe('2035-06-15T00:00:00.000Z');
      }
      expect(iso((await stored(caseId)).ngayHetThoiHieu)).toBe(
        '2035-06-15T00:00:00.000Z',
      );
    });

    it.each([
      ['suspension', C.TAM_DINH_CHI, 'SUSPENSION'],
      ['discontinuance', C.DINH_CHI, 'DISCONTINUATION'],
    ])(
      'closes the entry as restored when the case leaves %s with the decision of the restoration',
      async (_name, state, kind) => {
        const caseId = await make(C.DANG_DIEU_TRA);
        await edit(caseId, { status: state, ...SUSPENSION });
        const { after, result } = await apply(caseId, {
          status: C.DANG_DIEU_TRA,
          ...RESTORATION,
          ketQuaPhucHoiVuAn: 'DANG_DIEU_TRA_XAC_MINH',
        });
        const [entry, ...others] = await entries(caseId);
        expect(others).toHaveLength(0);
        expect(entry).toMatchObject({
          register: kind,
          status: 'RESTORED',
          restoreDecisionNumber: '5/QĐ-PH',
          restoreDecisionDate: new Date(LATER_DAY_ISO),
          restoreBasis: 'Điều 235',
          restoreResult: 'DANG_DIEU_TRA_XAC_MINH',
        });
        expect(entry.endedAt).not.toBeNull();
        expect(after.status).toBe(C.DANG_DIEU_TRA);
        expect(after.soQuyetDinhPhucHoi).toBe('5/QĐ-PH');
        expect(iso(after.ngayPhucHoi)).toBe(LATER_DAY_ISO);
        expect(after.canCuPhucHoiVuAn).toBe('Điều 235');
        expect((result.data as Answer).stayEntry).toEqual({
          id: entry.id,
          code: entry.code,
          register: kind,
        });
      },
    );

    it.each([
      ['suspension', C.TAM_DINH_CHI],
      ['discontinuance', C.DINH_CHI],
    ])(
      'is refused leaving %s without the decision of the restoration: nothing is written (BR-05)',
      async (_name, state) => {
        const caseId = await make(C.DANG_DIEU_TRA);
        await edit(caseId, { status: state, ...SUSPENSION });
        const error = await refuse(caseId, {
          status: C.DANG_DIEU_TRA,
          ghiChuKhac: 'note',
        });
        expect(error.getStatus()).toBe(400);
        expect(stayCode(error)).toBe('STAY_REQUIRED_FIELD_MISSING');
      },
    );

    it('is refused restoring an entry whose limitation has run out: nothing is written (BR-32)', async () => {
      const caseId = await suspended({
        capDoToiPham: 'IT_NGHIEM_TRONG',
        ngayXayRa: new Date('2015-01-01'),
      });
      const error = await refuse(caseId, {
        status: C.DANG_DIEU_TRA,
        ...RESTORATION,
      });
      expect(stayCode(error)).toBe('STAY_RESTORE_LIMITATION_EXPIRED');
    });

    it('closes the discontinuation entry and opens a suspension one when a discontinued case is suspended', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      await edit(caseId, { status: C.DINH_CHI });
      const { after } = await apply(caseId, {
        status: C.TAM_DINH_CHI,
        ...RESTORATION,
        ngayTamDinhChi: LATER_DAY,
        lyDoTamDinhChiVuAn: SUSPENSION.lyDoTamDinhChiVuAn,
      });
      expect(await register(caseId)).toEqual([
        'DISCONTINUATION RESTORED',
        'SUSPENSION ACTIVE',
      ]);
      expect(after.soLanTamDinhChi).toBe(1);
    });

    it.each([
      [
        'a suspension decision dated after today',
        { status: C.TAM_DINH_CHI, ...SUSPENSION, ngayTamDinhChi: '2999-01-01' },
      ],
      [
        'a discontinuance decision dated after today',
        { status: C.DINH_CHI, ngayDinhChiVuAn: '2999-01-01' },
      ],
    ])(
      'is taken back whole when the register refuses %s (BR-27)',
      async (_label, dto) => {
        const caseId = await make(C.DANG_DIEU_TRA);
        const error = await refuse(caseId, dto);
        expect(error.getStatus()).toBe(400);
        expect(await entries(caseId)).toHaveLength(0);
      },
    );

    it('keeps the number typed on a case before its first entry, and never takes that of an earlier suspension', async () => {
      const caseId = await make(C.DANG_DIEU_TRA, {
        soQuyetDinhTamDinhChi: '1/QĐ-TĐC',
        canCuTamDinhChiVuAn: 'Điều 229',
      });
      await edit(caseId, { status: C.TAM_DINH_CHI, ...SUSPENSION });
      expect((await entries(caseId))[0]).toMatchObject({
        decisionNumber: '1/QĐ-TĐC',
        legalBasisClause: 'Điều 229',
      });
      expect((await stored(caseId)).soQuyetDinhTamDinhChi).toBe('1/QĐ-TĐC');

      await edit(caseId, { status: C.DANG_DIEU_TRA, ...RESTORATION });
      await edit(caseId, {
        status: C.TAM_DINH_CHI,
        ngayTamDinhChi: AFTER_RESTORATION,
        lyDoTamDinhChiVuAn: SUSPENSION.lyDoTamDinhChiVuAn,
      });
      expect((await entries(caseId))[1]).toMatchObject({
        decisionNumber: null,
        legalBasisClause: null,
        missingDecision: true,
      });
      // The first entry holds it: left beside the new date it would read as the number of the new decision.
      expect((await stored(caseId)).soQuyetDinhTamDinhChi).toBeNull();
    });

    it('keeps the discontinuance decision typed on a case before it is discontinued with the status alone', async () => {
      const caseId = await make(C.DANG_DIEU_TRA, {
        soQDDinhChiVuAn: '9/QĐ-ĐC',
        ngayDinhChiVuAn: new Date(DAY_ISO),
      });
      await edit(caseId, { status: C.DINH_CHI });
      const after = await stored(caseId);
      expect(after.soQDDinhChiVuAn).toBe('9/QĐ-ĐC');
      expect(iso(after.ngayDinhChiVuAn)).toBe(DAY_ISO);
      expect((await entries(caseId))[0].decisionNumber).toBe('9/QĐ-ĐC');
    });

    it('opens the entry with the register screens switched off (BR-26)', async () => {
      const found = await scratch.db.featureFlag.findUnique({
        where: { key: REGISTER_FLAG },
      });
      await scratch.db.featureFlag.upsert({
        where: { key: REGISTER_FLAG },
        update: { enabled: false },
        create: { key: REGISTER_FLAG, label: tag, enabled: false },
      });
      try {
        const caseId = await suspended();
        expect(await register(caseId)).toEqual(['SUSPENSION ACTIVE']);
      } finally {
        if (found)
          await scratch.db.featureFlag.update({
            where: { key: REGISTER_FLAG },
            data: { enabled: found.enabled },
          });
        else
          await scratch.db.featureFlag.delete({
            where: { key: REGISTER_FLAG },
          });
      }
    });

    it('refuses to move a case at all when the register door is not there: nothing is written', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      await expect(
        casesWithoutDoor.update(
          caseId,
          { status: C.TAM_DINH_CHI, ...SUSPENSION } as never,
          id.officer,
        ),
      ).rejects.toThrow('Stay register door unavailable');
      expect((await stored(caseId)).status).toBe(C.DANG_DIEU_TRA);
      expect(await entries(caseId)).toHaveLength(0);
    });

    it.each([
      ['off', false],
      ['on', true],
    ])(
      'leaves the entry as it is once the case is adopted, and refuses the status by this door, switch %s (E-15)',
      async (_name, enabled) => {
        const caseId = await suspended();
        await scratch.db.case.update({
          where: { id: caseId },
          data: { governanceRevision: 1 },
        });
        await setSwitch(enabled);
        try {
          const registered = await entries(caseId);
          const error = await refuse(caseId, {
            status: C.DANG_DIEU_TRA,
            ...RESTORATION,
            ...(await stamp(caseId)),
          });
          expect(error.message).toBe(REFUSED_STATUS);
          await edit(caseId, {
            ghiChuKhac: 'note',
            ...(await stamp(caseId)),
          });
          expect(await entries(caseId)).toEqual(registered);
        } finally {
          await setSwitch(false);
        }
      },
    );
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('the case form sends every old column back with each save', () => {
    beforeAll(() => setSwitch(false));

    const stayCode = (error: { getResponse(): unknown }) =>
      (error.getResponse() as { code?: string }).code;
    const DATE_REQUIRED = 'A real suspension decision date is required';
    const dayIso = (day: string) => `${day}T00:00:00.000Z`;

    /**
     * The body the edit form sends: the old columns as it loaded them (text trimmed, a date as its day in Việt Nam, an
     * empty cell as null), changed by what the person typed.
     */
    const resent = async (caseId: string, typed: Record<string, unknown>) => {
      const row = await stored(caseId);
      const text = (value: string | null) => value?.trim() || null;
      const day = (value: Date | null) =>
        calendarDay(value)?.toISOString().slice(0, 10) ?? null;
      return {
        soQDDinhChiVuAn: text(row.soQDDinhChiVuAn),
        ngayDinhChiVuAn: day(row.ngayDinhChiVuAn),
        canCuTamDinhChiVuAn: text(row.canCuTamDinhChiVuAn),
        canCuPhucHoiVuAn: text(row.canCuPhucHoiVuAn),
        soQuyetDinhTamDinhChi: text(row.soQuyetDinhTamDinhChi),
        ngayTamDinhChi: day(row.ngayTamDinhChi),
        lyDoTamDinhChiVuAn: row.lyDoTamDinhChiVuAn,
        ngayHetThoiHieu: day(row.ngayHetThoiHieu),
        soQuyetDinhPhucHoi: text(row.soQuyetDinhPhucHoi),
        ngayPhucHoi: day(row.ngayPhucHoi),
        ...typed,
      };
    };
    const save = async (caseId: string, typed: Record<string, unknown>) =>
      edit(caseId, await resent(caseId, typed));
    const refuseSave = async (caseId: string, typed: Record<string, unknown>) =>
      refuse(caseId, await resent(caseId, typed));
    /** A case suspended once in `year`, with a number and a basis, and restored again. */
    const restoredOnce = async (year = 2026) => {
      const caseId = await make(C.DANG_DIEU_TRA);
      await save(caseId, {
        status: C.TAM_DINH_CHI,
        ...SUSPENSION,
        ngayTamDinhChi: `${year}-03-10`,
        soQuyetDinhTamDinhChi: '1/QĐ-TĐC',
        canCuTamDinhChiVuAn: 'Điều 229',
      });
      await save(caseId, {
        status: C.DANG_DIEU_TRA,
        ...RESTORATION,
        ngayPhucHoi: `${year}-04-20`,
      });
      return caseId;
    };
    /** A case discontinued once in `year`, with a number and a date, and restored again. */
    const discontinuedOnce = async (year = 2026) => {
      const caseId = await make(C.DANG_DIEU_TRA);
      await save(caseId, {
        status: C.DINH_CHI,
        soQDDinhChiVuAn: '7/QĐ-ĐC',
        ngayDinhChiVuAn: `${year}-03-10`,
      });
      await save(caseId, {
        status: C.DANG_DIEU_TRA,
        ...RESTORATION,
        ngayPhucHoi: `${year}-04-20`,
      });
      return caseId;
    };
    /** Status history of a stay before the registers existed: into `state` in January, out of it on 1 April. */
    const stayedBeforeTheRegisters = async (
      caseId: string,
      state: CaseStatus,
    ) => {
      await scratch.db.caseStatusHistory.createMany({
        data: [
          {
            caseId,
            fromStatus: C.DANG_DIEU_TRA,
            toStatus: state,
            changedAt: new Date('2026-01-05'),
          },
          {
            caseId,
            fromStatus: state,
            toStatus: C.DANG_DIEU_TRA,
            changedAt: new Date('2026-04-01'),
          },
        ],
      });
    };
    /** The new decision typed with the status change: a decision saved by an edit that moves no status is not kept. */
    const change = (
      caseId: string,
      status: CaseStatus,
      decision: Record<string, unknown>,
    ) => save(caseId, { status, ...decision });

    describe('a decision of a later time, typed with the status change', () => {
      it.each([['a new number', '2/QĐ-TĐC', 2026]])(
        'opens a second suspension with %s and a new date',
        async (_label, number, year) => {
          const caseId = await restoredOnce(year);
          await change(caseId, C.TAM_DINH_CHI, {
            soQuyetDinhTamDinhChi: number,
            ngayTamDinhChi: AFTER_RESTORATION,
          });
          expect((await entries(caseId))[1]).toMatchObject({
            status: 'ACTIVE',
            decisionNumber: number,
            decisionDate: new Date(AFTER_RESTORATION_ISO),
            // The same article cited again, under a whole new decision.
            legalBasisClause: 'Điều 229',
            missingDecision: false,
          });
          const after = await stored(caseId);
          expect(after.soQuyetDinhTamDinhChi).toBe(number);
          expect(iso(after.ngayTamDinhChi)).toBe(AFTER_RESTORATION_ISO);
          expect(after.canCuTamDinhChiVuAn).toBe('Điều 229');
        },
      );

      it.each([['a new number', '8/QĐ-ĐC', 2026]])(
        'opens a second discontinuance with %s and a new date',
        async (_label, number, year) => {
          const caseId = await discontinuedOnce(year);
          await change(caseId, C.DINH_CHI, {
            soQDDinhChiVuAn: number,
            ngayDinhChiVuAn: AFTER_RESTORATION,
          });
          expect((await entries(caseId))[1]).toMatchObject({
            status: 'ACTIVE',
            decisionNumber: number,
            decisionDate: new Date(AFTER_RESTORATION_ISO),
          });
          const after = await stored(caseId);
          expect(after.soQDDinhChiVuAn).toBe(number);
          expect(iso(after.ngayDinhChiVuAn)).toBe(AFTER_RESTORATION_ISO);
        },
      );

      it.each([['a new number', '8/QĐ-PH', 2026]])(
        'restores a second time with %s and a new date',
        async (_label, number, year) => {
          const caseId = await restoredOnce(year);
          await save(caseId, {
            status: C.TAM_DINH_CHI,
            soQuyetDinhTamDinhChi: '2/QĐ-TĐC',
            ngayTamDinhChi: AFTER_RESTORATION,
          });
          await change(caseId, C.DANG_DIEU_TRA, {
            soQuyetDinhPhucHoi: number,
            ngayPhucHoi: '2026-06-06',
          });
          expect((await entries(caseId))[1]).toMatchObject({
            status: 'RESTORED',
            restoreDecisionNumber: number,
            restoreDecisionDate: new Date(dayIso('2026-06-06')),
            restoreBasis: 'Điều 235',
          });
          expect((await stored(caseId)).soQuyetDinhPhucHoi).toBe(number);
        },
      );

      // Only the date changed, the number of the decision before still on screen: the number is not taken, whatever
      // the year. A real decision of the same number waits for its own dialog (plan Task 44).
      it('opens a second suspension with the number of the first and a date of another year, the number left off', async () => {
        const caseId = await restoredOnce(2025);
        await change(caseId, C.TAM_DINH_CHI, {
          soQuyetDinhTamDinhChi: '1/QĐ-TĐC',
          ngayTamDinhChi: AFTER_RESTORATION,
        });
        expect((await entries(caseId))[1]).toMatchObject({
          status: 'ACTIVE',
          decisionNumber: null,
          decisionDate: new Date(AFTER_RESTORATION_ISO),
          missingDecision: true,
        });
        // The first entry holds the number: the case does not show it beside the new date.
        expect((await stored(caseId)).soQuyetDinhTamDinhChi).toBeNull();
      });

      it('opens a second discontinuance with the number of the first and a date of another year, the number left off', async () => {
        const caseId = await discontinuedOnce(2025);
        await change(caseId, C.DINH_CHI, {
          soQDDinhChiVuAn: '7/QĐ-ĐC',
          ngayDinhChiVuAn: AFTER_RESTORATION,
        });
        expect((await entries(caseId))[1]).toMatchObject({
          status: 'ACTIVE',
          decisionNumber: null,
          decisionDate: new Date(AFTER_RESTORATION_ISO),
          missingDecision: true,
        });
      });

      it('is refused a second restoration with the number of the first and a date of another year', async () => {
        const caseId = await restoredOnce(2025);
        await save(caseId, {
          status: C.TAM_DINH_CHI,
          soQuyetDinhTamDinhChi: '2/QĐ-TĐC',
          ngayTamDinhChi: AFTER_RESTORATION,
        });
        const decision = {
          soQuyetDinhPhucHoi: '5/QĐ-PH',
          ngayPhucHoi: '2026-06-06',
        };
        const error = await refuseSave(caseId, {
          status: C.DANG_DIEU_TRA,
          ...decision,
        });
        expect(stayCode(error)).toBe('STAY_REQUIRED_FIELD_MISSING');
        expect((await entries(caseId))[1].status).toBe('ACTIVE');
      });

      // No entry holds the earlier decision: the number on screen may be it, unless it is typed with the change.
      it('takes a new date after a stay that left no register entry, and never the number already there', async () => {
        const caseId = await make(C.DANG_DIEU_TRA, {
          soQDDinhChiVuAn: '9/QĐ-ĐC',
          ngayDinhChiVuAn: new Date(DAY_ISO),
        });
        await stayedBeforeTheRegisters(caseId, C.DINH_CHI);
        await change(caseId, C.DINH_CHI, {
          ngayDinhChiVuAn: AFTER_RESTORATION,
        });
        expect((await entries(caseId))[0]).toMatchObject({
          decisionNumber: null,
          decisionDate: new Date(AFTER_RESTORATION_ISO),
          missingDecision: true,
        });
        // No entry holds the old number: it stays on the case.
        const after = await stored(caseId);
        expect(after.soQDDinhChiVuAn).toBe('9/QĐ-ĐC');
        expect(iso(after.ngayDinhChiVuAn)).toBe(AFTER_RESTORATION_ISO);
      });

      it('takes a new number after a stay without an entry only when it is typed with the change', async () => {
        const caseId = await make(C.DANG_DIEU_TRA, {
          soQDDinhChiVuAn: '9/QĐ-ĐC',
          ngayDinhChiVuAn: new Date(DAY_ISO),
        });
        await stayedBeforeTheRegisters(caseId, C.DINH_CHI);
        await change(caseId, C.DINH_CHI, {
          soQDDinhChiVuAn: '10/QĐ-ĐC',
          ngayDinhChiVuAn: AFTER_RESTORATION,
        });
        expect((await entries(caseId))[0]).toMatchObject({
          decisionNumber: '10/QĐ-ĐC',
          decisionDate: new Date(AFTER_RESTORATION_ISO),
          missingDecision: false,
        });
        expect((await stored(caseId)).soQDDinhChiVuAn).toBe('10/QĐ-ĐC');
      });

      it('restores after a stay without an entry with a decision typed with the change, else asks for it', async () => {
        const caseId = await make(C.DANG_DIEU_TRA, {
          soQuyetDinhPhucHoi: '3/QĐ-PH',
          ngayPhucHoi: new Date('2025-02-01'),
          canCuPhucHoiVuAn: 'Điều 235',
        });
        await stayedBeforeTheRegisters(caseId, C.TAM_DINH_CHI);
        await save(caseId, { status: C.DINH_CHI });
        const today = calendarDay(new Date())!.toISOString().slice(0, 10);
        const decision = {
          soQuyetDinhPhucHoi: '4/QĐ-PH',
          ngayPhucHoi: today,
        };
        const error = await refuseSave(caseId, { status: C.DANG_DIEU_TRA });
        expect(stayCode(error)).toBe('STAY_REQUIRED_FIELD_MISSING');
        await save(caseId, { status: C.DANG_DIEU_TRA, ...decision });
        expect((await entries(caseId))[0]).toMatchObject({
          status: 'RESTORED',
          restoreDecisionNumber: '4/QĐ-PH',
          restoreBasis: 'Điều 235',
        });
      });

      // The first entry was opened without the old values the register refused: the case still holds them.
      it.each([
        [
          'dated before the case was received',
          { receiveDate: new Date('2026-04-01') },
          '9/QĐ-ĐC',
          DAY_ISO,
        ],
        ['dated after today', {}, '9/QĐ-ĐC', '2999-01-01T00:00:00.000Z'],
        ['with a number too long', {}, '9'.repeat(60), DAY_ISO],
      ])(
        'does not carry into the next discontinuance a decision %s that the first entry refused',
        async (_label, over, number, date) => {
          const caseId = await make(C.DANG_DIEU_TRA, {
            ...over,
            soQDDinhChiVuAn: number,
            ngayDinhChiVuAn: new Date(date),
          });
          await save(caseId, { status: C.DINH_CHI });
          await save(caseId, { status: C.DANG_DIEU_TRA, ...RESTORATION });
          await save(caseId, { status: C.DINH_CHI });
          expect((await entries(caseId))[1]).toMatchObject({
            decisionNumber: null,
            decisionDate: null,
            missingDecision: true,
          });
          let after = await stored(caseId);
          expect(after.soQDDinhChiVuAn).toBe(number);
          expect(iso(after.ngayDinhChiVuAn)).toBe(date);

          await save(caseId, {
            status: C.DANG_DIEU_TRA,
            ...RESTORATION,
            soQuyetDinhPhucHoi: '6/QĐ-PH',
            ngayPhucHoi: '2026-04-21',
          });
          await change(caseId, C.DINH_CHI, {
            soQDDinhChiVuAn: '11/QĐ-ĐC',
            ngayDinhChiVuAn: AFTER_RESTORATION,
          });
          expect((await entries(caseId))[2]).toMatchObject({
            decisionNumber: '11/QĐ-ĐC',
            decisionDate: new Date(AFTER_RESTORATION_ISO),
          });
          after = await stored(caseId);
          expect(after.soQDDinhChiVuAn).toBe('11/QĐ-ĐC');
        },
      );
    });

    // Only one cell of the next decision typed: the others on screen are those of the decision before.
    it('gives a second suspension none of the number and basis of the first', async () => {
      const caseId = await restoredOnce();
      await save(caseId, {
        status: C.TAM_DINH_CHI,
        ngayTamDinhChi: AFTER_RESTORATION,
      });
      expect((await entries(caseId))[1]).toMatchObject({
        decisionNumber: null,
        legalBasisClause: null,
        missingDecision: true,
        decisionDate: new Date(AFTER_RESTORATION_ISO),
      });
      // The first entry holds them: the case does not show them beside the new date.
      const after = await stored(caseId);
      expect(after.soQuyetDinhTamDinhChi).toBeNull();
      expect(after.canCuTamDinhChiVuAn).toBeNull();
      expect(iso(after.ngayTamDinhChi)).toBe(AFTER_RESTORATION_ISO);
    });

    it('gives a second discontinuance with only a new date none of the number of the first', async () => {
      const caseId = await discontinuedOnce();
      await save(caseId, {
        status: C.DINH_CHI,
        ngayDinhChiVuAn: AFTER_RESTORATION,
      });
      expect((await entries(caseId))[1]).toMatchObject({
        decisionNumber: null,
        decisionDate: new Date(AFTER_RESTORATION_ISO),
        missingDecision: true,
      });
      expect((await stored(caseId)).soQDDinhChiVuAn).toBeNull();
    });

    it('gives a second discontinuance with only a new number none of the date of the first', async () => {
      const caseId = await discontinuedOnce();
      await save(caseId, {
        status: C.DINH_CHI,
        soQDDinhChiVuAn: '8/QĐ-ĐC',
      });
      expect((await entries(caseId))[1]).toMatchObject({
        decisionNumber: '8/QĐ-ĐC',
        decisionDate: null,
      });
      const after = await stored(caseId);
      expect(after.soQDDinhChiVuAn).toBe('8/QĐ-ĐC');
      expect(after.ngayDinhChiVuAn).toBeNull();
    });

    it('is refused a second restoration that types only a new date: the number is not taken again', async () => {
      const caseId = await restoredOnce();
      await save(caseId, {
        status: C.TAM_DINH_CHI,
        ngayTamDinhChi: AFTER_RESTORATION,
      });
      const error = await refuseSave(caseId, {
        status: C.DANG_DIEU_TRA,
        ngayPhucHoi: '2026-06-06',
      });
      expect(stayCode(error)).toBe('STAY_REQUIRED_FIELD_MISSING');
    });

    it('leaves the earlier discontinuance on the case when a new one states no decision: nothing is erased', async () => {
      const caseId = await discontinuedOnce();
      await save(caseId, { status: C.DINH_CHI });
      expect((await entries(caseId))[1]).toMatchObject({
        decisionNumber: null,
        decisionDate: null,
        missingDecision: true,
      });
      const after = await stored(caseId);
      expect(after.soQDDinhChiVuAn).toBe('7/QĐ-ĐC');
      expect(iso(after.ngayDinhChiVuAn)).toBe(DAY_ISO);
    });

    it('takes the restoration result off the case when a new restoration has none and an entry holds the old one', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      await save(caseId, { status: C.TAM_DINH_CHI, ...SUSPENSION });
      await save(caseId, {
        status: C.DANG_DIEU_TRA,
        ...RESTORATION,
        ketQuaPhucHoiVuAn: 'DANG_DIEU_TRA_XAC_MINH',
      });
      await save(caseId, {
        status: C.TAM_DINH_CHI,
        ngayTamDinhChi: AFTER_RESTORATION,
      });
      await save(caseId, {
        status: C.DANG_DIEU_TRA,
        soQuyetDinhPhucHoi: '8/QĐ-PH',
        ngayPhucHoi: '2026-06-06',
      });
      expect((await entries(caseId))[1].restoreResult).toBeNull();
      expect((await stored(caseId)).ketQuaPhucHoiVuAn).toBeNull();
      expect((await entries(caseId))[0].restoreResult).toBe(
        'DANG_DIEU_TRA_XAC_MINH',
      );
    });

    it('keeps a restoration result on the case that no entry holds', async () => {
      const caseId = await make(C.DANG_DIEU_TRA, {
        ketQuaPhucHoiVuAn: 'DANG_DIEU_TRA_XAC_MINH',
      });
      await save(caseId, { status: C.TAM_DINH_CHI, ...SUSPENSION });
      await save(caseId, { status: C.DANG_DIEU_TRA, ...RESTORATION });
      expect((await entries(caseId))[0].restoreResult).toBeNull();
      expect((await stored(caseId)).ketQuaPhucHoiVuAn).toBe(
        'DANG_DIEU_TRA_XAC_MINH',
      );
    });

    it('takes a basis typed the same as before when the number and the date of the decision are new', async () => {
      const caseId = await restoredOnce();
      await save(caseId, {
        status: C.TAM_DINH_CHI,
        ngayTamDinhChi: AFTER_RESTORATION,
        soQuyetDinhTamDinhChi: '2/QĐ-TĐC',
      });
      expect((await entries(caseId))[1]).toMatchObject({
        decisionNumber: '2/QĐ-TĐC',
        legalBasisClause: 'Điều 229',
        missingDecision: false,
      });
    });

    it('is refused a second suspension that still carries the date of the first: nothing is written', async () => {
      const caseId = await restoredOnce();
      const error = await refuseSave(caseId, { status: C.TAM_DINH_CHI });
      expect(error.getStatus()).toBe(400);
      expect(error.message).toBe(DATE_REQUIRED);
    });

    it.each([
      ['a discontinuance by the status alone', C.DINH_CHI, {}],
      [
        'a second suspension',
        C.TAM_DINH_CHI,
        { ngayTamDinhChi: AFTER_RESTORATION },
      ],
    ])(
      'is refused restoring after %s with only the restoration of the earlier time on screen (BR-05)',
      async (_name, state, typed) => {
        const caseId = await restoredOnce();
        await save(caseId, { status: state, ...typed });
        const error = await refuseSave(caseId, { status: C.DANG_DIEU_TRA });
        expect(error.getStatus()).toBe(400);
        expect(stayCode(error)).toBe('STAY_REQUIRED_FIELD_MISSING');
      },
    );

    it('restores a second time with a new number and date, the basis typed the same as before', async () => {
      const caseId = await restoredOnce();
      await save(caseId, { status: C.DINH_CHI });
      await save(caseId, {
        status: C.DANG_DIEU_TRA,
        soQuyetDinhPhucHoi: '8/QĐ-PH',
        ngayPhucHoi: AFTER_RESTORATION,
      });
      expect((await entries(caseId))[1]).toMatchObject({
        status: 'RESTORED',
        restoreDecisionNumber: '8/QĐ-PH',
        restoreDecisionDate: new Date(AFTER_RESTORATION_ISO),
        restoreBasis: 'Điều 235',
      });
    });

    it('is refused a restoration that carries the one recorded before the registers existed', async () => {
      const caseId = await make(C.DANG_DIEU_TRA, {
        soQuyetDinhPhucHoi: '3/QĐ-PH',
        ngayPhucHoi: new Date('2025-02-01'),
        canCuPhucHoiVuAn: 'Điều 235',
      });
      await stayedBeforeTheRegisters(caseId, C.TAM_DINH_CHI);
      await save(caseId, { status: C.DINH_CHI });
      const error = await refuseSave(caseId, { status: C.DANG_DIEU_TRA });
      expect(stayCode(error)).toBe('STAY_REQUIRED_FIELD_MISSING');
    });

    it('takes no restoration from an edit that moves no status: the restoration comes with the status change', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      await save(caseId, { status: C.TAM_DINH_CHI, ...SUSPENSION });
      await save(caseId, { ...RESTORATION });
      expect((await stored(caseId)).soQuyetDinhPhucHoi).toBeNull();
      const error = await refuseSave(caseId, { status: C.DANG_DIEU_TRA });
      expect(stayCode(error)).toBe('STAY_REQUIRED_FIELD_MISSING');
      await save(caseId, { status: C.DANG_DIEU_TRA, ...RESTORATION });
      expect((await entries(caseId))[0]).toMatchObject({
        status: 'RESTORED',
        restoreDecisionNumber: '5/QĐ-PH',
        restoreBasis: 'Điều 235',
      });
    });

    it('does not give a new discontinuance the decision of one recorded before the registers existed', async () => {
      const caseId = await make(C.DANG_DIEU_TRA, {
        soQDDinhChiVuAn: '9/QĐ-ĐC',
        ngayDinhChiVuAn: new Date(DAY_ISO),
      });
      await stayedBeforeTheRegisters(caseId, C.DINH_CHI);
      await save(caseId, { status: C.DINH_CHI });
      expect((await entries(caseId))[0]).toMatchObject({
        decisionNumber: null,
        decisionDate: null,
        missingDecision: true,
      });
      const after = await stored(caseId);
      expect(after.soQDDinhChiVuAn).toBe('9/QĐ-ĐC');
      expect(iso(after.ngayDinhChiVuAn)).toBe(DAY_ISO);
    });

    /** A case that was suspended once before the registers, and whose end nothing but `over` records. */
    const suspendedBefore = (
      over: Partial<Prisma.CaseUncheckedCreateInput> = {},
    ) =>
      make(C.DANG_DIEU_TRA, {
        soLanTamDinhChi: 1,
        soQuyetDinhTamDinhChi: '9/QĐ-TĐC',
        ngayTamDinhChi: new Date(DAY_ISO),
        canCuTamDinhChiVuAn: 'Điều 229',
        lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH'],
        ...over,
      });

    it('takes nothing on screen as new when nothing says when the earlier stay ended', async () => {
      const caseId = await suspendedBefore();
      const error = await refuseSave(caseId, { status: C.TAM_DINH_CHI });
      expect(error.message).toBe(DATE_REQUIRED);

      await save(caseId, {
        status: C.TAM_DINH_CHI,
        ngayTamDinhChi: AFTER_RESTORATION,
      });
      expect((await entries(caseId))[0]).toMatchObject({
        decisionNumber: null,
        legalBasisClause: null,
        missingDecision: true,
        decisionDate: new Date(AFTER_RESTORATION_ISO),
      });
      // No entry holds them: they stay on the case.
      const after = await stored(caseId);
      expect(after.soQuyetDinhTamDinhChi).toBe('9/QĐ-TĐC');
      expect(after.canCuTamDinhChiVuAn).toBe('Điều 229');
    });

    it.each([
      [
        'the restoration on the case is of a time before the last exit',
        async () => {
          const caseId = await suspendedBefore({
            ngayPhucHoi: new Date('2025-02-01'),
          });
          await stayedBeforeTheRegisters(caseId, C.TAM_DINH_CHI);
          return caseId;
        },
      ],
      [
        'there were two stays and no history dates the last',
        () =>
          suspendedBefore({
            soLanTamDinhChi: 2,
            ngayPhucHoi: new Date('2025-02-01'),
          }),
      ],
    ])(
      'does not take the old decision for a new one because %s',
      async (_name, build) => {
        const caseId = await build();
        const error = await refuseSave(caseId, { status: C.TAM_DINH_CHI });
        expect(error.message).toBe(DATE_REQUIRED);
      },
    );

    // The status history says when the system was told, not when the stay legally ended: a late entry may date a
    // new decision before it. Only the stored date is then taken for the old one.
    it.each([
      ['with only a new date', {}, null],
      [
        'with a new number',
        { soQuyetDinhTamDinhChi: '10/QĐ-TĐC' },
        '10/QĐ-TĐC',
      ],
    ])(
      'takes a new suspension %s dated before the system left the earlier stay',
      async (_name, typed, number) => {
        const caseId = await suspendedBefore();
        await stayedBeforeTheRegisters(caseId, C.TAM_DINH_CHI);
        await save(caseId, {
          status: C.TAM_DINH_CHI,
          ngayTamDinhChi: '2026-03-25',
          ...typed,
        });
        expect((await entries(caseId))[0]).toMatchObject({
          status: 'ACTIVE',
          decisionNumber: number,
          decisionDate: new Date(dayIso('2026-03-25')),
          missingDecision: number === null,
        });
      },
    );

    it('is refused a suspension dated before the restoration on the case that ended the earlier stay', async () => {
      const caseId = await suspendedBefore({
        ngayPhucHoi: new Date('2026-03-20'),
      });
      await stayedBeforeTheRegisters(caseId, C.TAM_DINH_CHI);
      const error = await refuseSave(caseId, {
        status: C.TAM_DINH_CHI,
        ngayTamDinhChi: '2026-03-15',
      });
      expect(error.message).toBe(DATE_REQUIRED);
    });

    // Carried over with no history at all: the counter and the restoration on the case are what is left of the stay.
    it('is refused the restoration of a suspension that only the counter remembers', async () => {
      const caseId = await suspendedBefore({
        soQuyetDinhPhucHoi: '3/QĐ-PH',
        ngayPhucHoi: new Date('2025-02-01'),
        canCuPhucHoiVuAn: 'Điều 235',
      });
      await save(caseId, { status: C.DINH_CHI });
      const error = await refuseSave(caseId, { status: C.DANG_DIEU_TRA });
      expect(stayCode(error)).toBe('STAY_REQUIRED_FIELD_MISSING');
    });

    it('takes no decision from a case that already carries a restoration while it is neither suspended nor discontinued', async () => {
      const caseId = await make(C.DANG_DIEU_TRA, {
        soQDDinhChiVuAn: '9/QĐ-ĐC',
        ngayDinhChiVuAn: new Date('2025-01-10'),
        soQuyetDinhPhucHoi: '3/QĐ-PH',
        ngayPhucHoi: new Date('2025-02-01'),
      });
      await save(caseId, { status: C.DINH_CHI });
      expect((await entries(caseId))[0]).toMatchObject({
        decisionNumber: null,
        decisionDate: null,
        missingDecision: true,
      });
      expect((await stored(caseId)).soQDDinhChiVuAn).toBe('9/QĐ-ĐC');
    });

    it('is refused a suspension dated on the day the stay before it ended', async () => {
      const caseId = await restoredOnce();
      const error = await refuseSave(caseId, {
        status: C.TAM_DINH_CHI,
        ngayTamDinhChi: LATER_DAY,
      });
      expect(error.message).toBe(DATE_REQUIRED);
    });

    // Data carried over from the old system that the register would refuse if it were typed now (BR-27).
    it.each([
      [
        'a discontinuance dated before the case was received',
        C.DINH_CHI,
        {
          receiveDate: new Date('2026-04-01'),
          soQDDinhChiVuAn: '9/QĐ-ĐC',
          ngayDinhChiVuAn: new Date(DAY_ISO),
        },
        {},
      ],
      [
        'a discontinuance dated after today',
        C.DINH_CHI,
        {
          soQDDinhChiVuAn: '9/QĐ-ĐC',
          ngayDinhChiVuAn: new Date('2999-01-01'),
        },
        {},
      ],
      [
        'a discontinuance number too long for the register',
        C.DINH_CHI,
        {
          soQDDinhChiVuAn: '9'.repeat(60),
          ngayDinhChiVuAn: new Date(DAY_ISO),
        },
        {},
      ],
      [
        'a suspension dated before the case was received',
        C.TAM_DINH_CHI,
        {
          receiveDate: new Date('2026-04-01'),
          soQuyetDinhTamDinhChi: '9/QĐ-TĐC',
          ngayTamDinhChi: new Date(DAY_ISO),
        },
        { lyDoTamDinhChiVuAn: SUSPENSION.lyDoTamDinhChiVuAn },
      ],
    ])(
      'still moves a case with %s: the entry says the decision is missing, the case keeps it',
      async (_name, state, old, typed) => {
        const caseId = await make(C.DANG_DIEU_TRA, old);
        const before = await stored(caseId);
        await save(caseId, { status: state, ...typed });
        const after = await stored(caseId);
        expect(after.status).toBe(state);
        expect((await entries(caseId))[0]).toMatchObject({
          status: 'ACTIVE',
          decisionNumber: null,
          decisionDate: null,
          missingDecision: true,
        });
        for (const column of [
          'soQDDinhChiVuAn',
          'ngayDinhChiVuAn',
          'soQuyetDinhTamDinhChi',
          'ngayTamDinhChi',
        ] as const)
          expect(after[column]).toEqual(before[column]);
      },
    );

    it('keeps the number just typed and leaves off only the old date the register would refuse', async () => {
      const caseId = await make(C.DANG_DIEU_TRA, {
        ngayDinhChiVuAn: new Date('2999-01-01'),
      });
      await save(caseId, {
        status: C.DINH_CHI,
        soQDDinhChiVuAn: '10/QĐ-ĐC',
      });
      expect((await entries(caseId))[0]).toMatchObject({
        decisionNumber: '10/QĐ-ĐC',
        decisionDate: null,
      });
      expect(iso((await stored(caseId)).ngayDinhChiVuAn)).toBe(
        '2999-01-01T00:00:00.000Z',
      );
    });

    it('still refuses a date the person just changed to one the register cannot take (BR-27)', async () => {
      const caseId = await make(C.DANG_DIEU_TRA, {
        ngayDinhChiVuAn: new Date('2999-01-01'),
      });
      const error = await refuseSave(caseId, {
        status: C.DINH_CHI,
        ngayDinhChiVuAn: '2998-01-01',
      });
      expect(error.getStatus()).toBe(400);
    });

    it.each([
      ['into suspension', false],
      ['out of suspension', true],
    ])(
      'is refused a status change %s with a stale stamp: nothing is written and no entry moves',
      async (_name, held) => {
        const caseId = await make(C.DANG_DIEU_TRA);
        if (held) await save(caseId, { status: C.TAM_DINH_CHI, ...SUSPENSION });
        const error = await refuseSave(caseId, {
          ...(held
            ? { status: C.DANG_DIEU_TRA, ...RESTORATION }
            : { status: C.TAM_DINH_CHI, ...SUSPENSION }),
          expectedUpdatedAt: '2000-01-01T00:00:00.000Z',
        });
        expect(error.getStatus()).toBe(409);
      },
    );
  });

  // ---------------------------------------------------------------------------------------------------------------
  // The case form sends only the decision cells the person changed while the status stays as loaded, and every cell
  // together with a status change (plan Task 44): the server takes only the cells it is sent, each judged by the
  // per-cell rule, so a decision saved in a step before is sent again with the status.
  describe('a decision the case already holds is sent again with the status change', () => {
    beforeAll(() => setSwitch(false));

    /**
     * Cells the case holds from before the register took over (no edit writes them now): put straight in the row, as
     * the migration of the old system left them.
     */
    const holds = (caseId: string, cells: Record<string, unknown>) =>
      scratch.db.case.update({
        where: { id: caseId },
        data: Object.fromEntries(
          Object.entries(cells).map(([column, value]) => [
            column,
            column.startsWith('ngay') ? new Date(value as string) : value,
          ]),
        ),
      });

    const DATE_REQUIRED = 'A real suspension decision date is required';
    const dayIso = (day: string) => `${day}T00:00:00.000Z`;
    const REASONS = ['CHUA_CO_KET_QUA_GIAM_DINH'];

    /** Suspended once with a number, a reason and a basis, then restored, every cell typed with its change. */
    const restoredOnce = async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      await edit(caseId, {
        status: C.TAM_DINH_CHI,
        soQuyetDinhTamDinhChi: '1/QĐ-TĐC',
        ngayTamDinhChi: DAY,
        lyDoTamDinhChiVuAn: REASONS,
        canCuTamDinhChiVuAn: 'Điều 229',
      });
      await edit(caseId, { status: C.DANG_DIEU_TRA, ...RESTORATION });
      return caseId;
    };

    it('opens a first suspension from a decision saved before, sent again with the status', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      const decision = {
        soQuyetDinhTamDinhChi: '1/QĐ-TĐC',
        ngayTamDinhChi: DAY,
        lyDoTamDinhChiVuAn: REASONS,
        canCuTamDinhChiVuAn: 'Điều 229',
      };
      await holds(caseId, decision);
      await edit(caseId, { status: C.TAM_DINH_CHI, ...decision });
      expect((await entries(caseId))[0]).toMatchObject({
        status: 'ACTIVE',
        decisionNumber: '1/QĐ-TĐC',
        decisionDate: new Date(DAY_ISO),
        reasonCodes: REASONS,
        legalBasisClause: 'Điều 229',
        missingDecision: false,
      });
      expect((await stored(caseId)).lyDoTamDinhChiVuAn).toEqual(REASONS);
    });

    it('opens a second suspension from a new decision saved before, sent again with the status', async () => {
      const caseId = await restoredOnce();
      const decision = {
        soQuyetDinhTamDinhChi: '2/QĐ-TĐC',
        ngayTamDinhChi: AFTER_RESTORATION,
        lyDoTamDinhChiVuAn: REASONS,
        canCuTamDinhChiVuAn: 'Điều 230',
      };
      await holds(caseId, decision);
      await edit(caseId, { status: C.TAM_DINH_CHI, ...decision });
      expect((await entries(caseId))[1]).toMatchObject({
        status: 'ACTIVE',
        decisionNumber: '2/QĐ-TĐC',
        decisionDate: new Date(AFTER_RESTORATION_ISO),
        legalBasisClause: 'Điều 230',
        missingDecision: false,
      });
    });

    it('keeps the reasons the case holds for a first suspension that leaves them out: the door does not write an empty list', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      await holds(caseId, { lyDoTamDinhChiVuAn: REASONS });
      await edit(caseId, {
        status: C.TAM_DINH_CHI,
        soQuyetDinhTamDinhChi: '1/QĐ-TĐC',
        ngayTamDinhChi: DAY,
      });
      expect((await entries(caseId))[0].reasonCodes).toEqual(REASONS);
      expect((await stored(caseId)).lyDoTamDinhChiVuAn).toEqual(REASONS);
    });

    it('takes the cells of a decision typed now in the dialog, a number equal to the first one included', async () => {
      const caseId = await restoredOnce();
      await edit(caseId, {
        status: C.TAM_DINH_CHI,
        decisionTypedNow: true,
        soQuyetDinhTamDinhChi: '1/QĐ-TĐC',
        ngayTamDinhChi: AFTER_RESTORATION,
        lyDoTamDinhChiVuAn: REASONS,
        canCuTamDinhChiVuAn: 'Điều 229',
      } as never);
      expect((await entries(caseId))[1]).toMatchObject({
        status: 'ACTIVE',
        decisionNumber: '1/QĐ-TĐC',
        decisionDate: new Date(AFTER_RESTORATION_ISO),
        reasonCodes: REASONS,
      });
    });

    it("requires the reasons of a second suspension of the edit itself: the ones on the case may be the earlier suspension's", async () => {
      const caseId = await restoredOnce();
      const error = await refuse(caseId, {
        status: C.TAM_DINH_CHI,
        soQuyetDinhTamDinhChi: '2/QĐ-TĐC',
        ngayTamDinhChi: AFTER_RESTORATION,
      });
      expect(error.getResponse()).toMatchObject({
        code: 'STAY_REQUIRED_FIELD_MISSING',
        details: [{ field: 'reasonCodes' }],
      });
    });

    it('is refused a suspension sent alone while the case still holds the date of the earlier one: nothing is written', async () => {
      const caseId = await restoredOnce();
      const error = await refuse(caseId, { status: C.TAM_DINH_CHI });
      expect(error.getStatus()).toBe(400);
      expect(error.message).toBe(DATE_REQUIRED);
    });

    it('names the date with the register code when only the date of an earlier suspension is on the case', async () => {
      const caseId = await restoredOnce();
      const error = await refuse(caseId, { status: C.TAM_DINH_CHI });
      expect(error.getResponse()).toMatchObject({
        code: 'STAY_REQUIRED_FIELD_MISSING',
        details: [{ field: 'decisionDate' }],
      });
    });

    it('names the reasons with the register code when a suspension has none', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      const error = await refuse(caseId, {
        status: C.TAM_DINH_CHI,
        ngayTamDinhChi: DAY,
      });
      expect(error.message).toBe('Suspension reason required');
      expect(error.getResponse()).toMatchObject({
        code: 'STAY_REQUIRED_FIELD_MISSING',
        details: [{ field: 'reasonCodes' }],
      });
    });

    it('still gives a second suspension none of the number of the first when only a new date is sent', async () => {
      const caseId = await restoredOnce();
      await edit(caseId, { ngayTamDinhChi: AFTER_RESTORATION });
      await edit(caseId, {
        status: C.TAM_DINH_CHI,
        ngayTamDinhChi: AFTER_RESTORATION,
        lyDoTamDinhChiVuAn: REASONS,
      });
      expect((await entries(caseId))[1]).toMatchObject({
        decisionNumber: null,
        decisionDate: new Date(AFTER_RESTORATION_ISO),
        missingDecision: true,
      });
    });

    it('opens a second discontinuance from a new decision saved before, sent again with the status', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      await edit(caseId, {
        status: C.DINH_CHI,
        soQDDinhChiVuAn: '7/QĐ-ĐC',
        ngayDinhChiVuAn: DAY,
      });
      await edit(caseId, { status: C.DANG_DIEU_TRA, ...RESTORATION });
      await edit(caseId, {
        soQDDinhChiVuAn: '8/QĐ-ĐC',
        ngayDinhChiVuAn: AFTER_RESTORATION,
      });
      await edit(caseId, {
        status: C.DINH_CHI,
        soQDDinhChiVuAn: '8/QĐ-ĐC',
        ngayDinhChiVuAn: AFTER_RESTORATION,
      });
      expect((await entries(caseId))[1]).toMatchObject({
        status: 'ACTIVE',
        decisionNumber: '8/QĐ-ĐC',
        decisionDate: new Date(AFTER_RESTORATION_ISO),
      });
    });

    // A result is taken only when sent: the column may hold one recorded before any stay.
    it('restores a first time from a restoration saved before, sent again with the status; a result left out stays on the case only', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      await edit(caseId, { status: C.TAM_DINH_CHI, ...SUSPENSION });
      await holds(caseId, {
        ...RESTORATION,
        ketQuaPhucHoiVuAn: 'DANG_DIEU_TRA_XAC_MINH',
      });
      await edit(caseId, { status: C.DANG_DIEU_TRA, ...RESTORATION });
      expect((await entries(caseId))[0]).toMatchObject({
        status: 'RESTORED',
        restoreDecisionNumber: '5/QĐ-PH',
        restoreDecisionDate: new Date(LATER_DAY_ISO),
        restoreBasis: 'Điều 235',
        restoreResult: null,
      });
      expect((await stored(caseId)).ketQuaPhucHoiVuAn).toBe(
        'DANG_DIEU_TRA_XAC_MINH',
      );
    });

    it('restores a second time from a new restoration saved before, sent again with the status', async () => {
      const caseId = await restoredOnce();
      await edit(caseId, {
        status: C.TAM_DINH_CHI,
        soQuyetDinhTamDinhChi: '2/QĐ-TĐC',
        ngayTamDinhChi: AFTER_RESTORATION,
        lyDoTamDinhChiVuAn: REASONS,
      });
      const restoration = {
        soQuyetDinhPhucHoi: '8/QĐ-PH',
        ngayPhucHoi: '2026-06-06',
        canCuPhucHoiVuAn: 'Điều 236',
      };
      await holds(caseId, restoration);
      await edit(caseId, { status: C.DANG_DIEU_TRA, ...restoration });
      expect((await entries(caseId))[1]).toMatchObject({
        status: 'RESTORED',
        restoreDecisionNumber: '8/QĐ-PH',
        restoreDecisionDate: new Date(dayIso('2026-06-06')),
        restoreBasis: 'Điều 236',
      });
    });

    it('is refused a second restoration sent alone while the case still holds the first one: nothing is written', async () => {
      const caseId = await restoredOnce();
      await edit(caseId, {
        status: C.TAM_DINH_CHI,
        soQuyetDinhTamDinhChi: '2/QĐ-TĐC',
        ngayTamDinhChi: AFTER_RESTORATION,
        lyDoTamDinhChiVuAn: REASONS,
      });
      const error = await refuse(caseId, { status: C.DANG_DIEU_TRA });
      expect((error.getResponse() as { code?: string }).code).toBe(
        'STAY_REQUIRED_FIELD_MISSING',
      );
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('the columns the register writes are written by the register only (BR-21, AC-R06)', () => {
    beforeAll(() => setSwitch(false));

    /** Every column of the case the register owns, with a value other than anything the case holds. */
    const FOREIGN = {
      soQuyetDinhTamDinhChi: '99/QĐ-LẠ',
      ngayTamDinhChi: '2026-06-06',
      lyDoTamDinhChiVuAn: ['BAT_KHA_KHANG'],
      lyDoTamDinhChiText: 'a reason typed on the old form',
      canCuTamDinhChiVuAn: 'a basis typed on the old form',
      soQDDinhChiVuAn: '98/QĐ-ĐC',
      ngayDinhChiVuAn: '2026-06-07',
      soQuyetDinhPhucHoi: '97/QĐ-PH',
      ngayPhucHoi: '2026-06-08',
      canCuPhucHoiVuAn: 'a restoration basis typed on the old form',
      ketQuaPhucHoiVuAn: 'DANG_DIEU_TRA_XAC_MINH',
      ngayHetThoiHieu: '2030-01-01',
      daRaSoat: true,
      ngayRaSoat: '2026-06-09',
    };

    it('leaves every register column as it was when an edit that moves no status carries them, and saves the other cells', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      await edit(caseId, {
        status: C.TAM_DINH_CHI,
        ...SUSPENSION,
        soQuyetDinhTamDinhChi: '12/QĐ-TĐC',
        canCuTamDinhChiVuAn: 'Điều 229 khoản 1',
      });
      const entryBefore = await entries(caseId);
      const {
        before,
        after,
        columns,
        history: rows,
      } = await apply(caseId, {
        ...FOREIGN,
        ghiChuKhac: 'a note',
      });
      expect(columns).toEqual(['ghiChuKhac', 'updatedAt']);
      expect(after.soQuyetDinhTamDinhChi).toBe(before.soQuyetDinhTamDinhChi);
      expect(after.lyDoTamDinhChiVuAn).toEqual(before.lyDoTamDinhChiVuAn);
      expect(after.ghiChuKhac).toBe('a note');
      expect(await entries(caseId)).toEqual(entryBefore);
      // The only history row is the suspension itself: the edit moved nothing.
      expect(rows).toHaveLength(1);
    });

    it('does the same when the status sent is the one the case has', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      await edit(caseId, { status: C.TAM_DINH_CHI, ...SUSPENSION });
      const { columns } = await apply(caseId, {
        ...FOREIGN,
        status: C.TAM_DINH_CHI,
        ghiChuKhac: 'a note',
      });
      expect(columns).toEqual(['ghiChuKhac', 'updatedAt']);
    });

    it("does the same for a case in no register: the columns are the register's even before it holds an entry", async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      const { columns, after } = await apply(caseId, {
        ...FOREIGN,
        deadline: LATER_DAY,
      });
      expect(columns).toEqual(['deadline', 'metadata', 'updatedAt']);
      expect(after.soQuyetDinhTamDinhChi).toBeNull();
      expect(after.ngayTamDinhChi).toBeNull();
      expect(iso(after.deadline)).toBe(LATER_DAY_ISO);
    });

    it('ignores them with the governance switch on, the stamp carried, and still saves the other cells', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      await setSwitch(true);
      try {
        const { columns } = await apply(caseId, {
          ...FOREIGN,
          ghiChuKhac: 'a note',
          ...(await stamp(caseId)),
        });
        expect(columns).toEqual(['ghiChuKhac', 'metadata', 'updatedAt']);
      } finally {
        await setSwitch(false);
      }
    });

    it('still takes the cells of the decision when the same edit moves the status', async () => {
      const caseId = await make(C.DANG_DIEU_TRA);
      const { after } = await apply(caseId, {
        status: C.TAM_DINH_CHI,
        ...SUSPENSION,
        soQuyetDinhTamDinhChi: '12/QĐ-TĐC',
      });
      expect(after.soQuyetDinhTamDinhChi).toBe('12/QĐ-TĐC');
      expect(iso(after.ngayTamDinhChi)).toBe(DAY_ISO);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('the counts on the cards of the lists', () => {
    beforeAll(() => setSwitch(false));
    const caseCards = async () => {
      const stats = await cases.getStats(
        { investigatorId: id.statsInvestigator } as never,
        null,
        id.officer,
      );
      return {
        total: stats.total,
        suspended: stats.byGroup['tam-dinh-chi'],
        discontinued: stats.byGroup['dinh-chi'],
        byGroup: stats.byGroup,
        byStatus: stats.byStatus,
      };
    };

    it('the case cards count the status alone: suspended and discontinued cases, not the columns of suspension', async () => {
      const own = { investigatorId: id.statsInvestigator };
      await make(C.TAM_DINH_CHI, own);
      await make(C.TAM_DINH_CHI, own);
      await make(C.TAM_DINH_CHI, own);
      await make(C.DINH_CHI, own);
      await make(C.DINH_CHI, own);
      await make(C.DANG_DIEU_TRA, own);
      await make(C.DA_KET_LUAN, own);
      // Columns of suspension and discontinuance on a case that is in neither state: the cards do not see them.
      await make(C.DANG_DIEU_TRA, {
        ...own,
        soLanTamDinhChi: 2,
        ngayTamDinhChi: new Date(DAY_ISO),
        lyDoTamDinhChiVuAn: ['BAT_KHA_KHANG'],
        soQDDinhChiVuAn: '33/QĐ-ĐC',
        ngayDinhChiVuAn: new Date(DAY_ISO),
      });

      const cards = await caseCards();
      expect(cards.total).toBe(8);
      expect(cards.suspended).toBe(3);
      expect(cards.discontinued).toBe(2);
      expect(cards.byGroup).toEqual({
        'dang-dieu-tra': 2,
        'da-ket-luan': 1,
        'dinh-chi': 2,
        'tam-dinh-chi': 3,
      });
      expect(cards.byStatus).toMatchObject({
        TAM_DINH_CHI: 3,
        DINH_CHI: 2,
        DANG_DIEU_TRA: 2,
        DA_KET_LUAN: 1,
      });
    });

    it('a case edited into suspension, into discontinuance and out of them moves between the cards by one', async () => {
      const own = { investigatorId: id.statsInvestigator };
      const before = await caseCards();
      const caseId = await make(C.DANG_DIEU_TRA, own);
      await edit(caseId, { status: C.TAM_DINH_CHI, ...SUSPENSION });
      let cards = await caseCards();
      expect(cards.suspended).toBe(before.suspended + 1);
      expect(cards.discontinued).toBe(before.discontinued);
      expect(cards.total).toBe(before.total + 1);

      await edit(caseId, { status: C.DINH_CHI });
      cards = await caseCards();
      expect(cards.suspended).toBe(before.suspended);
      expect(cards.discontinued).toBe(before.discontinued + 1);

      await edit(caseId, { status: C.DANG_DIEU_TRA, ...RESTORATION });
      cards = await caseCards();
      expect(cards.suspended).toBe(before.suspended);
      expect(cards.discontinued).toBe(before.discontinued);
      expect(cards.total).toBe(before.total + 1);
    });

    it('the incident card "tam-dinh-chi" counts the four states of the suspension phase, and the status alone', async () => {
      const own = {
        investigatorId: id.statsInvestigator,
        assignedTeamId: id.team,
        deadline: new Date('2026-05-01T00:00:00.000Z'),
      };
      const incident = async (
        status: IncidentStatus,
        over: Partial<Prisma.IncidentUncheckedCreateInput> = {},
      ) => {
        n += 1;
        await scratch.db.incident.create({
          data: {
            code: `${tag}-i${n}`,
            name: `${tag} incident ${n}`,
            status,
            ...own,
            ...over,
          },
        });
      };
      await incident(I.TAM_DINH_CHI);
      await incident(I.TAM_DINH_CHI);
      await incident(I.PHUC_HOI_NGUON_TIN);
      await incident(I.TDC_HET_THOI_HIEU);
      await incident(I.TDC_HTH_KHONG_KT);
      await incident(I.DANG_XAC_MINH);
      await incident(I.DA_GIAI_QUYET);
      // Columns of suspension on an incident that is in none of the four states: the card does not see them.
      await incident(I.DANG_XAC_MINH, {
        ngayTamDinhChiVV: new Date(DAY_ISO),
        lyDoTamDinhChiVuViec: ['BAT_KHA_KHANG'],
      });

      const stats = await incidents.getStats(
        { investigatorId: id.statsInvestigator } as never,
        null,
      );
      expect(stats.total).toBe(8);
      expect(stats.byGroup).toEqual({
        'tiep-nhan': 0,
        'xac-minh': 2,
        'ket-qua': 1,
        'tam-dinh-chi': 5,
      });
      expect(stats.byStatus).toMatchObject({
        TAM_DINH_CHI: 2,
        PHUC_HOI_NGUON_TIN: 1,
        TDC_HET_THOI_HIEU: 1,
        TDC_HTH_KHONG_KT: 1,
      });
    });
  });
});
