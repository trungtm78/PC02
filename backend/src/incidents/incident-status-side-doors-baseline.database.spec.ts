import { randomUUID } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import { IncidentStatus, type Incident, type Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { CaseChildAccessService } from '../case-child-access/case-child-access.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { TRANG_THAI_KET_THUC } from '../common/trang-thai/trang-thai-ket-thuc';
import {
  ensurePermissions,
  openScratchDatabase,
  type EnsuredPermissions,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { IncidentsBulkService } from './bulk/incidents.bulk.service';
import { UpdateIncidentDto } from './dto/update-incident.dto';
import { IncidentsService } from './incidents.service';

/**
 * REGRESSION CONTRACT: the side doors through which the status of an incident (Vụ việc) changes, or the columns the
 * suspension register will own are written, TODAY, outside the status door `PATCH /incidents/:id/status`. Pinned on a
 * real PostgreSQL BEFORE the register closes them, so that the change can show what it altered (SPEC BR-40, AC-R12,
 * AC-115; as-is H11, H13, H14, H16; review fix F4).
 *
 * (a) Assigning an investigator, one by one (`assignInvestigator`) and in bulk (`bulkAssign`), moves every incident
 *     that is not finished to DANG_XAC_MINH, a suspended one (TAM_DINH_CHI) included. The tests that pin the
 *     suspended case say in their title that Task 109 changes them (AC-R12: only the investigator changes).
 * (c) The direct edit `PUT /incidents/:id` writes the suspension, restoration and limitation columns it is sent
 *     (AC-115 turns them read-only on this path); it never writes the status.
 * (d) A soft delete is possible only at TIEP_NHAN.
 * (e) The legacy-migration CLI writes the status straight into the table. It is only LISTED, in
 *     `src/stay-register/stay-status-writers.inventory.md`; it is never run from a test.
 *
 * These tests state what the code does, including what looks odd; they do not say it is right. The services are the
 * real ones with the real audit log; only collaborators these paths never touch are stand-ins. Every record is made by
 * this suite (the code carries a tag) and is removed afterwards.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const S = IncidentStatus;
const FINISHED: IncidentStatus[] = TRANG_THAI_KET_THUC.incident;
/** Every status that is not finished: the ones an assignment accepts today. */
const OPEN = Object.values(S).filter((s) => !FINISHED.includes(s));
const OPEN_NOT_SUSPENDED = OPEN.filter((s) => s !== S.TAM_DINH_CHI);
const DAY_ISO = '2026-03-10T00:00:00.000Z';

/** The suspension columns a suspended incident of this suite carries; an assignment must leave them as they are. */
const SUSPENDED_COLUMNS = {
  soQuyetDinhTamDinhChiVV: '12/QĐ-TĐC',
  ngayTamDinhChiVV: new Date(DAY_ISO),
  lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH' as const],
  canCuTamDinhChi: 'Điều 148 khoản 1',
  soLanTamDinhChiVV: 1,
};

/** The global pipe of `main.ts`, exactly as configured there: what a request body has to pass before the service. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
const throughPipe = (body: Record<string, unknown>) =>
  pipe.transform(body, { type: 'body', metatype: UpdateIncidentDto });

run('the status side doors of an incident, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let incidents: IncidentsService;
  let bulk: IncidentsBulkService;
  let permissions: EnsuredPermissions;
  const tag = `isd-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;

  /** An incident of this suite, as the services find it. `over` sets any column. */
  const make = async (
    status: IncidentStatus,
    over: Partial<Prisma.IncidentUncheckedCreateInput> = {},
  ) => {
    n += 1;
    const row = await scratch.db.incident.create({
      data: {
        code: `${tag}-${n}`,
        name: `${tag} incident ${n}`,
        status,
        assignedTeamId: id.team,
        createdById: id.officer,
        ...(status === S.TAM_DINH_CHI && SUSPENDED_COLUMNS),
        ...over,
      },
    });
    return row.id;
  };
  const stored = (incidentId: string) =>
    scratch.db.incident.findUniqueOrThrow({ where: { id: incidentId } });
  const history = (incidentId: string) =>
    scratch.db.incidentStatusHistory.findMany({ where: { incidentId } });
  const audits = (incidentId: string) =>
    scratch.db.auditLog.findMany({
      where: { subjectId: incidentId },
      orderBy: { createdAt: 'asc' },
    });

  /** Names of the columns whose value differs between two reads of the same incident, sorted. */
  const changedColumns = (before: Incident, after: Incident): string[] =>
    (Object.keys(before) as (keyof Incident)[])
      .filter(
        (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
      )
      .sort();
  const iso = (value: Date | null) => value?.toISOString() ?? null;

  const assignOne = (incidentId: string, dto: Record<string, unknown>) =>
    incidents.assignInvestigator(incidentId, dto as never, id.officer, {
      ipAddress: '10.0.0.7',
      userAgent: 'jest',
    });
  const assignMany = (ids: string[], over: Record<string, unknown>) =>
    bulk.bulkAssign({
      ids,
      actorId: id.officer,
      dataScope: null,
      ...over,
    });
  const edit = (incidentId: string, dto: Record<string, unknown>) =>
    incidents.update(incidentId, dto as UpdateIncidentDto, id.officer, {
      ipAddress: '10.0.0.7',
      userAgent: 'jest',
    });
  const remove = (incidentId: string) =>
    incidents.delete(incidentId, `${tag} reason`, id.officer, 'OFFICER', {
      ipAddress: '10.0.0.7',
      userAgent: 'jest',
    });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    // The soft delete asks the database whether the actor may delete an incident: the role holds that permission.
    // Permission rows are the whole database's: the ones this suite has to create are taken back at the end.
    permissions = await ensurePermissions(scratch, ['delete:Incident']);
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
    for (const who of ['officer', 'investigator', 'other']) {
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
    await db.userTeam.createMany({
      data: [
        { userId: id.officer, teamId: id.team },
        { userId: id.investigator, teamId: id.team },
        { userId: id.other, teamId: id.otherTeam },
      ],
    });
    const audit = new AuditService(db as never);
    const settings = {
      // The delete window, as the setting's default: an incident made a moment ago is inside it.
      getNumericValue: (_key: string, fallback: number) =>
        Promise.resolve(fallback),
    };
    incidents = new IncidentsService(
      db as never,
      audit,
      settings as never,
      new DeadlineRulesService(db as never, audit, {} as never),
      {} as never,
      { emit: () => false } as never,
      {} as never,
      new CaseChildAccessService(
        db as never,
        new CaseGovernanceService(db as never),
      ),
    );
    bulk = new IncidentsBulkService(db as never, audit, {} as never);
  });

  afterAll(async () => {
    // A failed beforeAll may have left nothing to clean; the original error is the one to show.
    if (!scratch) return;
    const { db } = scratch;
    try {
      // Every delete is scoped by the tag of this suite, never by an id that may not exist.
      const mine = (
        await db.incident.findMany({
          where: { code: { startsWith: tag } },
          select: { id: true },
        })
      ).map((row) => row.id);
      const users = (
        await db.user.findMany({
          where: { username: { startsWith: tag } },
          select: { id: true },
        })
      ).map((row) => row.id);
      await db.auditLog.deleteMany({
        where: {
          OR: [{ userId: { in: users } }, { subjectId: { in: mine } }],
        },
      });
      await db.bulkOperation.deleteMany({ where: { actorId: { in: users } } });
      await db.incidentStatusHistory.deleteMany({
        where: { incidentId: { in: mine } },
      });
      await db.incident.deleteMany({ where: { id: { in: mine } } });
      await db.userTeam.deleteMany({
        where: { team: { code: { startsWith: tag } } },
      });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      await permissions?.dropCreated();
    } finally {
      await scratch.close();
    }
  });

  it('the statuses an assignment accepts are the six that are not finished, suspension among them', () => {
    expect([...OPEN].sort()).toEqual(
      [
        S.TIEP_NHAN,
        S.DANG_XAC_MINH,
        S.DA_PHAN_CONG,
        S.TAM_DINH_CHI,
        S.QUA_HAN,
        S.PHUC_HOI_NGUON_TIN,
      ].sort(),
    );
  });

  describe('(a) assigning an investigator to one incident (assignInvestigator, as-is H11)', () => {
    it.each(OPEN_NOT_SUSPENDED)(
      'from %s an assignment with an investigator moves the incident to DANG_XAC_MINH',
      async (from) => {
        const incidentId = await make(from);
        const result = await assignOne(incidentId, {
          investigatorId: id.investigator,
        });
        expect(result).toMatchObject({ success: true });
        const after = await stored(incidentId);
        expect(after.status).toBe(S.DANG_XAC_MINH);
        expect(after.investigatorId).toBe(id.investigator);
      },
    );

    it('BEHAVIOUR THAT CHANGES IN TASK 109: a suspended incident (TAM_DINH_CHI) is taken out of suspension to DANG_XAC_MINH by the assignment, with no decision and no history row', async () => {
      const incidentId = await make(S.TAM_DINH_CHI);
      const before = await stored(incidentId);
      await assignOne(incidentId, { investigatorId: id.investigator });
      const after = await stored(incidentId);
      expect(after.status).toBe(S.DANG_XAC_MINH);
      // Only the investigator, the status and the stamp change: the suspension columns stay as if still suspended.
      expect(changedColumns(before, after)).toEqual(
        ['investigatorId', 'status', 'updatedAt'].sort(),
      );
      expect(after).toMatchObject({
        soQuyetDinhTamDinhChiVV: '12/QĐ-TĐC',
        lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
        canCuTamDinhChi: 'Điều 148 khoản 1',
        soLanTamDinhChiVV: 1,
        soQuyetDinhPhucHoiVV: null,
        ngayPhucHoiVV: null,
      });
      expect(iso(after.ngayTamDinhChiVV)).toBe(DAY_ISO);
      expect(await history(incidentId)).toHaveLength(0);
      expect((await audits(incidentId)).map((a) => a.action)).toEqual([
        'INCIDENT_ASSIGNED',
      ]);
    });

    it.each(OPEN)(
      'from %s an assignment of a team alone (no investigator) leaves the status as it is',
      async (from) => {
        const incidentId = await make(from);
        await assignOne(incidentId, { assignedTeamId: id.otherTeam });
        const after = await stored(incidentId);
        expect(after.status).toBe(from);
        expect(after.assignedTeamId).toBe(id.otherTeam);
      },
    );

    it.each(FINISHED)(
      'a finished incident (%s) is refused (400) and nothing is written',
      async (from) => {
        const incidentId = await make(from);
        const before = await stored(incidentId);
        await expect(
          assignOne(incidentId, { investigatorId: id.investigator }),
        ).rejects.toMatchObject({
          status: 400,
          message: 'Không thể phân công điều tra viên cho vụ việc đã kết thúc',
        });
        expect(await stored(incidentId)).toEqual(before);
        expect(await audits(incidentId)).toHaveLength(0);
      },
    );
  });

  describe('(a) assigning an investigator in bulk (bulkAssign, as-is H11)', () => {
    it('every incident that is not suspended and not finished moves to DANG_XAC_MINH', async () => {
      const ids = await Promise.all(OPEN_NOT_SUSPENDED.map((s) => make(s)));
      const result = await assignMany(ids, { investigatorId: id.investigator });
      expect(result.succeeded.map((r) => r.id).sort()).toEqual([...ids].sort());
      expect(result.skipped).toEqual([]);
      expect(result.failed).toEqual([]);
      for (const incidentId of ids)
        expect((await stored(incidentId)).status).toBe(S.DANG_XAC_MINH);
    });

    it('BEHAVIOUR THAT CHANGES IN TASK 109: a suspended incident (TAM_DINH_CHI) in a bulk assignment is taken out of suspension to DANG_XAC_MINH, with no decision and no history row', async () => {
      const incidentId = await make(S.TAM_DINH_CHI);
      const before = await stored(incidentId);
      const result = await assignMany([incidentId], {
        investigatorId: id.investigator,
      });
      expect(result.succeeded).toEqual([
        { id: incidentId, data: { incidentId } },
      ]);
      const after = await stored(incidentId);
      expect(after.status).toBe(S.DANG_XAC_MINH);
      expect(changedColumns(before, after)).toEqual(
        ['investigatorId', 'status', 'updatedAt'].sort(),
      );
      expect(after.soQuyetDinhTamDinhChiVV).toBe('12/QĐ-TĐC');
      expect(await history(incidentId)).toHaveLength(0);
      expect((await audits(incidentId)).map((a) => a.action)).toEqual([
        'INCIDENT_ASSIGNED',
      ]);
    });

    it('a bulk assignment of a team alone leaves every status as it is, suspension included', async () => {
      const ids = await Promise.all(OPEN.map((s) => make(s)));
      await assignMany(ids, { assignedTeamId: id.otherTeam });
      expect(
        await Promise.all(ids.map(async (i) => (await stored(i)).status)),
      ).toEqual(OPEN);
    });

    it('finished incidents are skipped as INELIGIBLE and keep their status', async () => {
      const ids = await Promise.all(FINISHED.map((s) => make(s)));
      const result = await assignMany(ids, { investigatorId: id.investigator });
      expect(result.succeeded).toEqual([]);
      expect(result.skipped.map((s) => [s.id, s.reason])).toEqual(
        ids.map((i) => [i, 'INELIGIBLE']),
      );
      expect(
        await Promise.all(ids.map(async (i) => (await stored(i)).status)),
      ).toEqual(FINISHED);
    });
  });

  describe('(c) the direct edit PUT /incidents/:id (update, as-is H13)', () => {
    /** Every column the register will own that this path writes today, with a value unlike the stored one. */
    const REGISTER_COLUMNS_IN_THE_REQUEST = {
      soQuyetDinhTamDinhChiVV: '99/QĐ-EDIT',
      ngayTamDinhChiVV: '2026-04-01',
      lyDoTamDinhChiVuViec: ['BAT_KHA_KHANG'],
      lyDoTamDinhChiText: 'edited reason text',
      canCuTamDinhChi: 'edited basis',
      soQuyetDinhPhucHoiVV: '5/QĐ-PH',
      ngayPhucHoiVV: '2026-05-02',
      ngayHetThoiHieuVV: '2031-06-03',
    };

    it('writes the suspension, restoration and limitation columns it is sent on a suspended incident, and leaves the status alone', async () => {
      const incidentId = await make(S.TAM_DINH_CHI);
      const before = await stored(incidentId);
      const result = await edit(incidentId, {
        ...REGISTER_COLUMNS_IN_THE_REQUEST,
        daRaSoatVV: true,
        ketQuaPhucHoiVuViec: 'DANG_XAC_MINH',
      });
      expect(result).toMatchObject({ success: true });
      const after = await stored(incidentId);
      expect(changedColumns(before, after)).toEqual(
        [
          'canCuTamDinhChi',
          'daRaSoatVV',
          'ketQuaPhucHoiVuViec',
          'lyDoTamDinhChiText',
          'lyDoTamDinhChiVuViec',
          'ngayHetThoiHieuVV',
          'ngayPhucHoiVV',
          'ngayTamDinhChiVV',
          'soQuyetDinhPhucHoiVV',
          'soQuyetDinhTamDinhChiVV',
          'updatedAt',
        ].sort(),
      );
      expect(after).toMatchObject({
        status: S.TAM_DINH_CHI,
        soQuyetDinhTamDinhChiVV: '99/QĐ-EDIT',
        lyDoTamDinhChiVuViec: ['BAT_KHA_KHANG'],
        lyDoTamDinhChiText: 'edited reason text',
        canCuTamDinhChi: 'edited basis',
        soQuyetDinhPhucHoiVV: '5/QĐ-PH',
        daRaSoatVV: true,
        ketQuaPhucHoiVuViec: 'DANG_XAC_MINH',
        soLanTamDinhChiVV: 1,
      });
      expect(iso(after.ngayTamDinhChiVV)).toBe('2026-04-01T00:00:00.000Z');
      expect(iso(after.ngayPhucHoiVV)).toBe('2026-05-02T00:00:00.000Z');
      expect(iso(after.ngayHetThoiHieuVV)).toBe('2031-06-03T00:00:00.000Z');
      expect(await history(incidentId)).toHaveLength(0);
      expect((await audits(incidentId)).map((a) => a.action)).toEqual([
        'INCIDENT_UPDATED',
      ]);
    });

    it('writes the same columns on an incident that is not suspended, which stays in its status', async () => {
      const incidentId = await make(S.DANG_XAC_MINH);
      await edit(incidentId, REGISTER_COLUMNS_IN_THE_REQUEST);
      const after = await stored(incidentId);
      expect(after.status).toBe(S.DANG_XAC_MINH);
      expect(after.soQuyetDinhTamDinhChiVV).toBe('99/QĐ-EDIT');
      expect(iso(after.ngayTamDinhChiVV)).toBe('2026-04-01T00:00:00.000Z');
    });

    it('a status handed to the service is not written', async () => {
      const incidentId = await make(S.TAM_DINH_CHI);
      await edit(incidentId, {
        status: S.DANG_XAC_MINH,
        name: `${tag} renamed`,
      });
      const after = await stored(incidentId);
      expect(after.status).toBe(S.TAM_DINH_CHI);
      expect(after.name).toBe(`${tag} renamed`);
    });

    describe('the request body at the global validation pipe', () => {
      it('lets the eight suspension, restoration and limitation columns of the request through', async () => {
        const dto = (await throughPipe({
          ...REGISTER_COLUMNS_IN_THE_REQUEST,
        })) as Record<string, unknown>;
        // The request type declares every field: the ones the body did not carry are there as undefined.
        const carried = Object.keys(dto).filter((k) => dto[k] !== undefined);
        expect(carried.sort()).toEqual(
          Object.keys(REGISTER_COLUMNS_IN_THE_REQUEST).sort(),
        );
      });

      it.each([
        ['daRaSoatVV', true],
        ['ketQuaPhucHoiVuViec', 'DANG_XAC_MINH'],
        ['status', S.DANG_XAC_MINH],
      ])(
        'refuses a body carrying %s (400): the request type does not declare it',
        async (key, value) => {
          await expect(throughPipe({ [key]: value })).rejects.toMatchObject({
            status: 400,
          });
        },
      );
    });
  });

  describe('(d) soft delete (as-is H16)', () => {
    it('an incident at TIEP_NHAN is soft deleted', async () => {
      const incidentId = await make(S.TIEP_NHAN);
      await remove(incidentId);
      const after = await stored(incidentId);
      expect(after.deletedAt).not.toBeNull();
      expect(after.status).toBe(S.TIEP_NHAN);
    });

    it.each(Object.values(S).filter((s) => s !== S.TIEP_NHAN))(
      'an incident at %s is refused (400) and stays',
      async (from) => {
        const incidentId = await make(from);
        const before = await stored(incidentId);
        await expect(remove(incidentId)).rejects.toMatchObject({
          status: 400,
          message:
            'Chỉ xóa được vụ việc ở trạng thái Tiếp nhận. Vụ việc đã chuyển trạng thái không thể xóa.',
        });
        expect(await stored(incidentId)).toEqual(before);
      },
    );
  });
});
