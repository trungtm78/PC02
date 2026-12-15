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
import { INCIDENT_REGISTER_COLUMNS } from '../stay-register/stay-status-writers.allowlist';
import { IncidentsBulkService } from './bulk/incidents.bulk.service';
import { UpdateIncidentDto } from './dto/update-incident.dto';
import { IncidentsService } from './incidents.service';

/**
 * REGRESSION CONTRACT: the side doors through which the status of an incident (Vụ việc) changes, or the columns the
 * suspension register will own are written, TODAY, outside the status door `PATCH /incidents/:id/status`. Pinned on a
 * real PostgreSQL BEFORE the register closes them, so that the change can show what it altered (SPEC BR-40, AC-R12,
 * AC-115; as-is H11, H13, H14, H16; review fix F4). Task 109 closed (a) and (c) for Tạm đình chỉ; the groups it
 * changed say so.
 *
 * (a) Assigning an investigator, one by one (`assignInvestigator`) and in bulk (`bulkAssign`), moves every incident
 *     that is not finished to DANG_XAC_MINH, except a suspended one (TAM_DINH_CHI): since Task 109 only its
 *     investigator (and team) changes, it stays suspended and its register entry stays ACTIVE (AC-R12).
 * (c) The direct edit `PUT /incidents/:id` ignores the columns the register writes (suspension, restoration,
 *     limitation, review) it is sent, with no error, and saves the other cells (AC-115, since Task 109); it never
 *     writes the status.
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
  /** The ACTIVE suspension entry of the register linked to an incident, as the door leaves it. */
  const openEntry = async (
    incidentId: string,
    over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
  ) => {
    n += 1;
    return scratch.db.stayEntry.create({
      data: {
        code: `${tag}-E${n}`,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        incidentId,
        source: 'FROM_INCIDENT',
        previousStatus: S.DANG_XAC_MINH,
        decisionNumber: SUSPENDED_COLUMNS.soQuyetDinhTamDinhChiVV,
        decisionDate: new Date(DAY_ISO),
        reasonCodes: [...SUSPENDED_COLUMNS.lyDoTamDinhChiVuViec],
        assignedTeamId: id.team,
        everLinked: true,
        ...over,
      },
    });
  };
  const entryOf = (entryId: string) =>
    scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });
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
      const entries = (
        await db.stayEntry.findMany({
          where: {
            OR: [{ incidentId: { in: mine } }, { code: { startsWith: tag } }],
          },
          select: { id: true },
        })
      ).map((row) => row.id);
      await db.auditLog.deleteMany({
        where: {
          OR: [
            { userId: { in: users } },
            { subjectId: { in: [...mine, ...entries] } },
          ],
        },
      });
      // The history rows of an entry go with it (cascade).
      await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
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

    // Task 109 changed this group (AC-R12, BR-40): until then the assignment moved a suspended incident to
    // DANG_XAC_MINH, with no decision and no history row.
    it('a suspended incident (TAM_DINH_CHI) stays suspended: only the investigator changes, no history row, its register entry stays ACTIVE and untouched (AC-R12)', async () => {
      const incidentId = await make(S.TAM_DINH_CHI);
      const entry = await openEntry(incidentId);
      const before = await stored(incidentId);
      const result = await assignOne(incidentId, {
        investigatorId: id.investigator,
      });
      expect(result).toMatchObject({ success: true });
      const after = await stored(incidentId);
      expect(after.status).toBe(S.TAM_DINH_CHI);
      expect(after.investigatorId).toBe(id.investigator);
      expect(changedColumns(before, after)).toEqual(
        ['investigatorId', 'updatedAt'].sort(),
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
      expect(await entryOf(entry.id)).toEqual(entry);
      expect((await audits(incidentId)).map((a) => a.action)).toEqual([
        'INCIDENT_ASSIGNED',
      ]);
    });

    it('a suspended incident assigned an investigator and a team together changes both, and stays suspended (AC-R12)', async () => {
      const incidentId = await make(S.TAM_DINH_CHI);
      const entry = await openEntry(incidentId);
      const before = await stored(incidentId);
      await assignOne(incidentId, {
        investigatorId: id.other,
        assignedTeamId: id.otherTeam,
      });
      const after = await stored(incidentId);
      expect(after.status).toBe(S.TAM_DINH_CHI);
      expect(changedColumns(before, after)).toEqual(
        ['assignedTeamId', 'investigatorId', 'updatedAt'].sort(),
      );
      expect(await history(incidentId)).toHaveLength(0);
      expect((await entryOf(entry.id)).status).toBe('ACTIVE');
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

    // Task 109 changed this group (AC-R12, BR-40): until then a bulk assignment moved a suspended incident to
    // DANG_XAC_MINH, with no decision and no history row.
    it('a suspended incident (TAM_DINH_CHI) in a bulk assignment stays suspended: only the investigator changes, no history row, its register entry stays ACTIVE and untouched (AC-R12)', async () => {
      const incidentId = await make(S.TAM_DINH_CHI);
      const entry = await openEntry(incidentId);
      const before = await stored(incidentId);
      const result = await assignMany([incidentId], {
        investigatorId: id.investigator,
      });
      expect(result.succeeded).toEqual([
        { id: incidentId, data: { incidentId } },
      ]);
      const after = await stored(incidentId);
      expect(after.status).toBe(S.TAM_DINH_CHI);
      expect(after.investigatorId).toBe(id.investigator);
      expect(changedColumns(before, after)).toEqual(
        ['investigatorId', 'updatedAt'].sort(),
      );
      expect(after.soQuyetDinhTamDinhChiVV).toBe('12/QĐ-TĐC');
      expect(await history(incidentId)).toHaveLength(0);
      expect(await entryOf(entry.id)).toEqual(entry);
      expect((await audits(incidentId)).map((a) => a.action)).toEqual([
        'INCIDENT_ASSIGNED',
      ]);
    });

    it('a bulk assignment mixing suspended and open incidents moves only the open ones to DANG_XAC_MINH (AC-R12)', async () => {
      const suspended = await make(S.TAM_DINH_CHI);
      const open = await make(S.TIEP_NHAN);
      const result = await assignMany([suspended, open], {
        investigatorId: id.investigator,
      });
      expect(result.succeeded.map((r) => r.id).sort()).toEqual(
        [suspended, open].sort(),
      );
      expect((await stored(suspended)).status).toBe(S.TAM_DINH_CHI);
      expect((await stored(open)).status).toBe(S.DANG_XAC_MINH);
      expect((await stored(suspended)).investigatorId).toBe(id.investigator);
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

  // Task 109 changed this group (AC-115, BR-40): until then the edit wrote every one of these columns it was sent, and
  // `daRaSoatVV` / `ketQuaPhucHoiVuViec` were refused at the pipe (400).
  describe('(c) the direct edit PUT /incidents/:id ignores the columns the register writes (update, as-is H13, AC-115)', () => {
    /** Every column the register writes that a request may carry, with a value unlike the stored one. */
    const REGISTER_COLUMNS_IN_THE_REQUEST = {
      soQuyetDinhTamDinhChiVV: '99/QĐ-EDIT',
      ngayTamDinhChiVV: '2026-04-01',
      lyDoTamDinhChiVuViec: ['BAT_KHA_KHANG'],
      lyDoTamDinhChiText: 'edited reason text',
      canCuTamDinhChi: 'edited basis',
      soQuyetDinhPhucHoiVV: '5/QĐ-PH',
      ngayPhucHoiVV: '2026-05-02',
      ketQuaPhucHoiVuViec: 'DANG_XAC_MINH',
      ngayHetThoiHieuVV: '2031-06-03',
      daRaSoatVV: true,
    };
    /** The alias the form used to send the reason text under (`lyDoTamDinhChi` → `lyDoTamDinhChiText`). */
    const REASON_ALIAS = { lyDoTamDinhChi: 'edited reason through the alias' };
    /** Cells of the record that are not the register's: saved as before. */
    const OTHER_CELLS = {
      ghiChuKhac: 'a note typed on the form',
      tienDoKhacPhucTDC: 'progress typed on the form',
    };
    /** The limitation date the register computed and wrote on both places. */
    const REGISTER_LIMITATION = '2031-01-01T00:00:00.000Z';

    it('on a suspended incident with an ACTIVE entry: succeeds, saves the other cells, and every register column keeps the value of the register', async () => {
      const incidentId = await make(S.TAM_DINH_CHI, {
        ngayHetThoiHieuVV: new Date(REGISTER_LIMITATION),
      });
      const entry = await openEntry(incidentId, {
        limitationEndsOn: new Date(REGISTER_LIMITATION),
      });
      const before = await stored(incidentId);
      const result = await edit(incidentId, {
        ...REGISTER_COLUMNS_IN_THE_REQUEST,
        ...REASON_ALIAS,
        ...OTHER_CELLS,
      });
      expect(result).toMatchObject({ success: true });
      const after = await stored(incidentId);
      expect(changedColumns(before, after)).toEqual(
        [...Object.keys(OTHER_CELLS), 'updatedAt'].sort(),
      );
      expect(after).toMatchObject({ status: S.TAM_DINH_CHI, ...OTHER_CELLS });
      expect(iso(after.ngayHetThoiHieuVV)).toBe(REGISTER_LIMITATION);
      expect(await entryOf(entry.id)).toEqual(entry);
      expect(await history(incidentId)).toHaveLength(0);
      expect((await audits(incidentId)).map((a) => a.action)).toEqual([
        'INCIDENT_UPDATED',
      ]);
    });

    it('on an incident with no register entry: the register columns stay as stored (a legacy limitation date included), the other cells are saved', async () => {
      const legacyLimitation = '2030-02-02T00:00:00.000Z';
      const incidentId = await make(S.DANG_XAC_MINH, {
        ngayHetThoiHieuVV: new Date(legacyLimitation),
      });
      const before = await stored(incidentId);
      await edit(incidentId, {
        ...REGISTER_COLUMNS_IN_THE_REQUEST,
        ...REASON_ALIAS,
        ...OTHER_CELLS,
      });
      const after = await stored(incidentId);
      expect(changedColumns(before, after)).toEqual(
        [...Object.keys(OTHER_CELLS), 'updatedAt'].sort(),
      );
      expect(after.status).toBe(S.DANG_XAC_MINH);
      expect(iso(after.ngayHetThoiHieuVV)).toBe(legacyLimitation);
    });

    it('an empty limitation cell (null) does not clear the date either', async () => {
      const incidentId = await make(S.TAM_DINH_CHI, {
        ngayHetThoiHieuVV: new Date(REGISTER_LIMITATION),
      });
      await openEntry(incidentId, {
        limitationEndsOn: new Date(REGISTER_LIMITATION),
      });
      await edit(incidentId, { ngayHetThoiHieuVV: null, ...OTHER_CELLS });
      expect(iso((await stored(incidentId)).ngayHetThoiHieuVV)).toBe(
        REGISTER_LIMITATION,
      );
    });

    it("a shared value edited in the same request still moves the ACTIVE entry, and the record's limitation date is the entry's, never the one sent (BR-34)", async () => {
      const incidentId = await make(S.TAM_DINH_CHI, {
        ngayXayRa: new Date('1970-03-08T00:00:00.000Z'),
      });
      const entry = await openEntry(incidentId, {
        occurredOn: new Date('1970-03-08T00:00:00.000Z'),
      });
      await edit(incidentId, {
        capDoToiPham: 'NGHIEM_TRONG',
        ngayHetThoiHieuVV: '2031-06-03',
      });
      const moved = await entryOf(entry.id);
      expect(moved.severity).toBe('NGHIEM_TRONG');
      expect(moved.limitationEndsOn).not.toBeNull();
      const after = await stored(incidentId);
      expect(after.capDoToiPham).toBe('NGHIEM_TRONG');
      expect(iso(after.ngayHetThoiHieuVV)).toBe(iso(moved.limitationEndsOn));
      expect(iso(after.ngayHetThoiHieuVV)).not.toBe('2031-06-03T00:00:00.000Z');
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
      it('lets every register column of the request through, review and restoration result included (an older body is not refused)', async () => {
        const dto = (await throughPipe({
          ...REGISTER_COLUMNS_IN_THE_REQUEST,
          ...REASON_ALIAS,
        })) as Record<string, unknown>;
        // The request type declares every field: the ones the body did not carry are there as undefined.
        const carried = Object.keys(dto).filter((k) => dto[k] !== undefined);
        expect(carried.sort()).toEqual(
          Object.keys({
            ...REGISTER_COLUMNS_IN_THE_REQUEST,
            ...REASON_ALIAS,
          }).sort(),
        );
      });

      it.each(
        INCIDENT_REGISTER_COLUMNS.filter(
          (column) => !(column in REGISTER_COLUMNS_IN_THE_REQUEST),
        ),
      )(
        'the register column %s, which the request above does not carry, is not declared by the request type (400)',
        async (column) => {
          await expect(
            throughPipe({ [column]: column === 'soLanTamDinhChiVV' ? 2 : 'x' }),
          ).rejects.toMatchObject({ status: 400 });
        },
      );

      it('refuses a body carrying status (400): the request type does not declare it', async () => {
        await expect(
          throughPipe({ status: S.DANG_XAC_MINH }),
        ).rejects.toMatchObject({ status: 400 });
      });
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
