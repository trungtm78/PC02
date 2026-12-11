import { randomUUID } from 'node:crypto';
import { IncidentStatus, type Incident, type Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import type { UpdateStatusDto } from './dto/update-status.dto';
import { canProsecuteIncidentStatus } from './incident-prosecution-contract';
import { IncidentsService } from './incidents.service';

/**
 * REGRESSION CONTRACT: what `IncidentsService.updateStatus` (PATCH /incidents/:id/status) does TODAY when an incident
 * (Vụ việc) goes into and out of the suspension (Tạm đình chỉ) states, and for the transitions that have nothing to
 * do with suspension. Pinned on a real PostgreSQL BEFORE the suspension register changes the service, so that the
 * change can show what it kept and what it altered (SPEC AC-R02, AC-R03; as-is H1, H9).
 *
 * These tests state what the code does, including what looks odd (the basis of a suspension is optional and falls
 * back to the stored value; the suspension counter is never written); they do not say it is right. Where the as-is
 * document and the observed behaviour differ, the observed behaviour is pinned.
 *
 * The service is the real one, with the real audit log; only the collaborators `updateStatus` never touches are
 * stand-ins. Every record is made by this suite (the code carries a tag) and is removed afterwards.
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
const DAY = '2026-03-10';
const DAY_ISO = '2026-03-10T00:00:00.000Z';
const SUSPENSION_BODY = {
  decisionNumber: '  12/QĐ-TĐC  ',
  decisionDate: DAY,
  lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH', 'BAT_KHA_KHANG'],
  canCu: 'Điều 148 khoản 1',
  note: 'suspend it',
} as const;

run('IncidentsService.updateStatus around suspension, on PostgreSQL', () => {
  jest.setTimeout(60_000);
  let scratch: ScratchDatabase;
  let incidents: IncidentsService;
  const tag = `isb-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;

  /** An incident of this suite, as the service finds it. `over` sets any column (status, decision columns, ...). */
  const make = async (
    over: Partial<Prisma.IncidentUncheckedCreateInput> = {},
  ) => {
    n += 1;
    const row = await scratch.db.incident.create({
      data: {
        code: `${tag}-${n}`,
        name: `${tag} incident ${n}`,
        status: S.DANG_XAC_MINH,
        deadline: new Date('2026-05-01T00:00:00.000Z'),
        investigatorId: id.investigator,
        assignedTeamId: id.team,
        ...over,
      },
    });
    return row.id;
  };
  const stored = (incidentId: string) =>
    scratch.db.incident.findUniqueOrThrow({ where: { id: incidentId } });
  const history = (incidentId: string) =>
    scratch.db.incidentStatusHistory.findMany({
      where: { incidentId },
      orderBy: { createdAt: 'asc' },
    });
  const audits = (incidentId: string) =>
    scratch.db.auditLog.findMany({
      where: { subjectId: incidentId },
      orderBy: { createdAt: 'asc' },
    });
  const change = (
    incidentId: string,
    dto: Partial<UpdateStatusDto> & { status: IncidentStatus },
  ) =>
    incidents.updateStatus(incidentId, dto as UpdateStatusDto, id.officer, {
      ipAddress: '10.0.0.7',
      userAgent: 'jest',
    });

  /** Names of the columns whose value differs between two reads of the same incident, sorted. */
  const changedColumns = (before: Incident, after: Incident): string[] =>
    (Object.keys(before) as (keyof Incident)[])
      .filter(
        (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
      )
      .sort();
  const iso = (value: Date | null) => value?.toISOString() ?? null;

  /** Runs a change that must succeed and returns the incident before and after, with its history and audit rows. */
  const apply = async (
    incidentId: string,
    dto: Parameters<typeof change>[1],
  ) => {
    const before = await stored(incidentId);
    await change(incidentId, dto);
    const after = await stored(incidentId);
    return {
      before,
      after,
      columns: changedColumns(before, after),
      history: await history(incidentId),
      audits: await audits(incidentId),
    };
  };

  /** Runs a change that must be refused and shows that nothing was written at all. */
  const refuse = async (
    incidentId: string,
    dto: Parameters<typeof change>[1],
  ) => {
    const before = await stored(incidentId);
    const error = await change(incidentId, dto).then(
      () => {
        throw new Error('expected the change to be refused');
      },
      (e: unknown) =>
        e as { getStatus(): number; getResponse(): unknown; message: string },
    );
    expect(await stored(incidentId)).toEqual(before);
    expect(await history(incidentId)).toHaveLength(0);
    expect(await audits(incidentId)).toHaveLength(0);
    return error;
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
    id.investigator = (
      await db.user.create({
        data: {
          username: `${tag}-investigator`,
          passwordHash: 'x',
          roleId: role.id,
        },
      })
    ).id;
    id.team = (
      await db.team.create({ data: { code: `${tag}-T`, name: `${tag} Tổ` } })
    ).id;
    await db.userTeam.create({
      data: { userId: id.investigator, teamId: id.team },
    });
    const audit = new AuditService(db as never);
    incidents = new IncidentsService(
      db as never,
      audit,
      {} as never,
      new DeadlineRulesService(db as never, audit, {} as never),
      {} as never,
      { emit: () => false } as never,
      {} as never,
      {} as never,
    );
  });

  afterAll(async () => {
    const { db } = scratch;
    const mine = await db.incident.findMany({
      where: { code: { startsWith: tag } },
      select: { id: true },
    });
    await db.auditLog.deleteMany({
      where: {
        OR: [
          { userId: { in: [id.officer, id.investigator] } },
          { subjectId: { in: mine.map((m) => m.id) } },
        ],
      },
    });
    await db.incidentStatusHistory.deleteMany({
      where: { incidentId: { in: mine.map((m) => m.id) } },
    });
    await db.incident.deleteMany({ where: { code: { startsWith: tag } } });
    await db.userTeam.deleteMany({
      where: { team: { code: { startsWith: tag } } },
    });
    await db.team.deleteMany({ where: { code: { startsWith: tag } } });
    await db.user.deleteMany({ where: { username: { startsWith: tag } } });
    await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    await scratch.close();
  });

  describe('into suspension (TAM_DINH_CHI)', () => {
    it.each([S.DANG_XAC_MINH, S.DA_PHAN_CONG, S.QUA_HAN, S.PHUC_HOI_NGUON_TIN])(
      'from %s it succeeds with the legacy request body',
      async (from) => {
        const incidentId = await make({ status: from });
        const result = await change(incidentId, {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: [...SUSPENSION_BODY.lyDoTamDinhChiVuViec],
        });
        expect(result).toMatchObject({
          success: true,
          message: 'Cập nhật trạng thái thành công',
        });
        expect(result.data).toMatchObject({
          id: incidentId,
          status: S.TAM_DINH_CHI,
        });
        expect((await stored(incidentId)).status).toBe(S.TAM_DINH_CHI);
      },
    );

    it('writes exactly the status, the decision number and date, the reasons and the basis (plus updatedAt)', async () => {
      const incidentId = await make();
      const done = await apply(incidentId, {
        status: S.TAM_DINH_CHI,
        ...SUSPENSION_BODY,
        lyDoTamDinhChiVuViec: [...SUSPENSION_BODY.lyDoTamDinhChiVuViec],
      });
      expect(done.columns).toEqual(
        [
          'canCuTamDinhChi',
          'lyDoTamDinhChiVuViec',
          'ngayTamDinhChiVV',
          'soQuyetDinhTamDinhChiVV',
          'status',
          'updatedAt',
        ].sort(),
      );
      expect(done.after).toMatchObject({
        status: S.TAM_DINH_CHI,
        soQuyetDinhTamDinhChiVV: '12/QĐ-TĐC', // trimmed
        lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH', 'BAT_KHA_KHANG'],
        canCuTamDinhChi: 'Điều 148 khoản 1',
      });
      expect(iso(done.after.ngayTamDinhChiVV)).toBe(DAY_ISO);
    });

    it('leaves the deadline, the counters, the review and the limitation columns alone', async () => {
      const incidentId = await make();
      const { before, after } = await apply(incidentId, {
        status: S.TAM_DINH_CHI,
        ...SUSPENSION_BODY,
        lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
      });
      expect(iso(after.deadline)).toBe('2026-05-01T00:00:00.000Z');
      // `soLanTamDinhChiVV` is never written by any path (as-is L4): a second suspension does not count either.
      expect(after).toMatchObject({
        soLanTamDinhChiVV: 0,
        daRaSoatVV: false,
        ngayRaSoatVV: null,
        ngayHetThoiHieuVV: null,
        ketQuaPhucHoiVuViec: null,
        ngayGiaiQuyet: null,
        soLanGiaHan: 0,
      });
      expect(after.investigatorId).toBe(before.investigatorId);
      expect(after.assignedTeamId).toBe(before.assignedTeamId);
    });

    it('writes one status history row and one audit row, with the decision in the audit metadata', async () => {
      const incidentId = await make({ status: S.DA_PHAN_CONG });
      const done = await apply(incidentId, {
        status: S.TAM_DINH_CHI,
        ...SUSPENSION_BODY,
        lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
      });
      expect(done.history).toHaveLength(1);
      expect(done.history[0]).toMatchObject({
        incidentId,
        fromStatus: S.DA_PHAN_CONG,
        toStatus: S.TAM_DINH_CHI,
        changedById: id.officer,
        note: 'suspend it',
      });
      expect(done.audits).toHaveLength(1);
      expect(done.audits[0]).toMatchObject({
        userId: id.officer,
        action: 'INCIDENT_STATUS_CHANGED',
        subject: 'Incident',
        subjectId: incidentId,
        ipAddress: '10.0.0.7',
        userAgent: 'jest',
      });
      expect(done.audits[0].metadata).toEqual({
        from: S.DA_PHAN_CONG,
        to: S.TAM_DINH_CHI,
        note: 'suspend it',
        decision: { number: '12/QĐ-TĐC', date: DAY_ISO },
        beforeDecision: { number: null },
      });
    });

    it('a request without a note stores a history row with a null note', async () => {
      const incidentId = await make();
      const done = await apply(incidentId, {
        status: S.TAM_DINH_CHI,
        decisionNumber: '1/QĐ',
        decisionDate: DAY,
        lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
      });
      expect(done.history[0].note).toBeNull();
    });

    it('a missing basis (canCu) still succeeds, and the stored basis is kept', async () => {
      const incidentId = await make({
        canCuTamDinhChi: 'basis already on the record',
      });
      const done = await apply(incidentId, {
        status: S.TAM_DINH_CHI,
        decisionNumber: '2/QĐ',
        decisionDate: DAY,
        lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
      });
      expect(done.after.status).toBe(S.TAM_DINH_CHI);
      expect(done.after.canCuTamDinhChi).toBe('basis already on the record');
      expect(done.columns).not.toContain('canCuTamDinhChi');
    });

    it('a missing basis on a record that has none keeps it empty (null), and the change still succeeds', async () => {
      const incidentId = await make();
      const done = await apply(incidentId, {
        status: S.TAM_DINH_CHI,
        decisionNumber: '3/QĐ',
        decisionDate: DAY,
        lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
      });
      expect(done.after.canCuTamDinhChi).toBeNull();
    });

    it('a given basis replaces the stored one', async () => {
      const incidentId = await make({ canCuTamDinhChi: 'old basis' });
      const done = await apply(incidentId, {
        status: S.TAM_DINH_CHI,
        decisionNumber: '4/QĐ',
        decisionDate: DAY,
        lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        canCu: 'new basis',
      });
      expect(done.after.canCuTamDinhChi).toBe('new basis');
    });

    it('a request without the decision number, date and reasons falls back to the ones stored on the record', async () => {
      const incidentId = await make({
        soQuyetDinhTamDinhChiVV: '77/QĐ-OLD',
        ngayTamDinhChiVV: new Date('2026-02-02T00:00:00.000Z'),
        lyDoTamDinhChiVuViec: ['BAT_KHA_KHANG'],
      });
      const done = await apply(incidentId, { status: S.TAM_DINH_CHI });
      expect(done.after).toMatchObject({
        status: S.TAM_DINH_CHI,
        soQuyetDinhTamDinhChiVV: '77/QĐ-OLD',
        lyDoTamDinhChiVuViec: ['BAT_KHA_KHANG'],
      });
      expect(iso(done.after.ngayTamDinhChiVV)).toBe('2026-02-02T00:00:00.000Z');
      expect(done.audits[0].metadata).toMatchObject({
        decision: { number: '77/QĐ-OLD', date: '2026-02-02T00:00:00.000Z' },
        beforeDecision: {
          number: '77/QĐ-OLD',
          date: '2026-02-02T00:00:00.000Z',
        },
      });
    });

    describe('refusals, with nothing written', () => {
      it('no decision number is refused (400)', async () => {
        const error = await refuse(await make(), {
          status: S.TAM_DINH_CHI,
          decisionDate: DAY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        expect(error.getStatus()).toBe(400);
        expect(error.message).toBe(
          'Bắt buộc số và ngày quyết định có thật cho nghiệp vụ này',
        );
      });

      it('a blank decision number is refused (400)', async () => {
        const error = await refuse(await make(), {
          status: S.TAM_DINH_CHI,
          decisionNumber: '   ',
          decisionDate: DAY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        expect(error.getStatus()).toBe(400);
      });

      it('no decision date is refused (400)', async () => {
        const error = await refuse(await make(), {
          status: S.TAM_DINH_CHI,
          decisionNumber: '5/QĐ',
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        expect(error.getStatus()).toBe(400);
        expect(error.message).toBe(
          'Bắt buộc số và ngày quyết định có thật cho nghiệp vụ này',
        );
      });

      it.each(['10/03/2026', '2026-02-30', '2026-3-1', 'not a date'])(
        'a decision date written as "%s" is refused (400)',
        async (decisionDate) => {
          const error = await refuse(await make(), {
            status: S.TAM_DINH_CHI,
            decisionNumber: '5/QĐ',
            decisionDate,
            lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
          });
          expect(error.getStatus()).toBe(400);
        },
      );

      it('no reason is refused (400), and so is an empty list of reasons', async () => {
        const first = await refuse(await make(), {
          status: S.TAM_DINH_CHI,
          decisionNumber: '5/QĐ',
          decisionDate: DAY,
        });
        expect(first.getStatus()).toBe(400);
        expect(first.message).toBe('Bắt buộc lý do tạm đình chỉ');
        const second = await refuse(await make(), {
          status: S.TAM_DINH_CHI,
          decisionNumber: '5/QĐ',
          decisionDate: DAY,
          lyDoTamDinhChiVuViec: [],
        });
        expect(second.message).toBe('Bắt buộc lý do tạm đình chỉ');
      });

      it.each([
        S.TIEP_NHAN,
        S.DA_GIAI_QUYET,
        S.KHONG_KHOI_TO,
        S.TDC_HET_THOI_HIEU,
        S.DINH_CHI,
      ])('from %s the transition is not in the map (400)', async (from) => {
        const error = await refuse(await make({ status: from }), {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        expect(error.getStatus()).toBe(400);
        expect(error.message).toBe(
          `Không thể chuyển từ trạng thái ${from} sang TAM_DINH_CHI`,
        );
      });

      it('suspending an incident that is already suspended is refused (400)', async () => {
        const error = await refuse(await make({ status: S.TAM_DINH_CHI }), {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        expect(error.message).toBe(
          'Không thể chuyển từ trạng thái TAM_DINH_CHI sang TAM_DINH_CHI',
        );
      });

      it('a record still being classified (intakeStage PHAN_LOAI) is refused (400)', async () => {
        const error = await refuse(await make({ intakeStage: 'PHAN_LOAI' }), {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        expect(error.getStatus()).toBe(400);
        expect(error.message).toBe(
          'Cần xác nhận nhận hồ sơ trước khi thực hiện nghiệp vụ giải quyết',
        );
      });

      it('a record waiting to be received (intakeStage CHO_NHAN) is refused (403) before the receipt check', async () => {
        const error = await refuse(await make({ intakeStage: 'CHO_NHAN' }), {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        expect(error.getStatus()).toBe(403);
        expect(error.message).toBe('Bạn không có quyền chỉnh sửa bản ghi này');
      });

      it('a record whose receipt is confirmed (intakeStage DA_NHAN) goes on as any other', async () => {
        const incidentId = await make({ intakeStage: 'DA_NHAN' });
        await change(incidentId, {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        expect((await stored(incidentId)).status).toBe(S.TAM_DINH_CHI);
      });

      it('an incident that does not exist is refused (404)', async () => {
        await expect(
          incidents.updateStatus(
            'no-such-incident',
            { status: S.TAM_DINH_CHI } as UpdateStatusDto,
            id.officer,
          ),
        ).rejects.toMatchObject({
          status: 404,
        });
      });

      it('a stale expectedUpdatedAt is refused (409) and nothing is written', async () => {
        const incidentId = await make();
        const error = await refuse(incidentId, {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
          expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
        });
        expect(error.getStatus()).toBe(409);
      });
    });
  });

  describe('out of suspension', () => {
    const suspended = (over: Parameters<typeof make>[0] = {}) =>
      make({
        status: S.TAM_DINH_CHI,
        soQuyetDinhTamDinhChiVV: '12/QĐ-TĐC',
        ngayTamDinhChiVV: new Date(DAY_ISO),
        lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
        canCuTamDinhChi: 'Điều 148',
        ...over,
      });

    it('restoring the source of the report (PHUC_HOI_NGUON_TIN) with the decision number and date succeeds', async () => {
      const incidentId = await suspended();
      const done = await apply(incidentId, {
        status: S.PHUC_HOI_NGUON_TIN,
        decisionNumber: ' 9/QĐ-PH ',
        decisionDate: '2026-06-01',
        note: 'resume',
      });
      expect(done.after).toMatchObject({
        status: S.PHUC_HOI_NGUON_TIN,
        soQuyetDinhPhucHoiVV: '9/QĐ-PH',
      });
      expect(iso(done.after.ngayPhucHoiVV)).toBe('2026-06-01T00:00:00.000Z');
    });

    it('restoring writes exactly the status and the restoration decision (plus updatedAt), and leaves the suspension columns', async () => {
      const incidentId = await suspended();
      const done = await apply(incidentId, {
        status: S.PHUC_HOI_NGUON_TIN,
        decisionNumber: '9/QĐ-PH',
        decisionDate: '2026-06-01',
      });
      expect(done.columns).toEqual(
        ['ngayPhucHoiVV', 'soQuyetDinhPhucHoiVV', 'status', 'updatedAt'].sort(),
      );
      expect(done.after).toMatchObject({
        soQuyetDinhTamDinhChiVV: '12/QĐ-TĐC',
        lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
        canCuTamDinhChi: 'Điều 148',
        ketQuaPhucHoiVuViec: null, // never written (as-is L4)
        ngayGiaiQuyet: null, // the incident is not finished
      });
      expect(iso(done.after.ngayTamDinhChiVV)).toBe(DAY_ISO);
      expect(iso(done.after.deadline)).toBe('2026-05-01T00:00:00.000Z');
    });

    it('restoring writes the history row and an audit row with the restoration decision and the one before it', async () => {
      const incidentId = await suspended({
        soQuyetDinhPhucHoiVV: '1/QĐ-OLD-PH',
        ngayPhucHoiVV: new Date('2026-01-01T00:00:00.000Z'),
      });
      const done = await apply(incidentId, {
        status: S.PHUC_HOI_NGUON_TIN,
        decisionNumber: '9/QĐ-PH',
        decisionDate: '2026-06-01',
        note: 'resume',
      });
      expect(done.history).toHaveLength(1);
      expect(done.history[0]).toMatchObject({
        fromStatus: S.TAM_DINH_CHI,
        toStatus: S.PHUC_HOI_NGUON_TIN,
        changedById: id.officer,
        note: 'resume',
      });
      expect(done.audits).toHaveLength(1);
      expect(done.audits[0]).toMatchObject({
        action: 'INCIDENT_STATUS_CHANGED',
        subjectId: incidentId,
      });
      expect(done.audits[0].metadata).toEqual({
        from: S.TAM_DINH_CHI,
        to: S.PHUC_HOI_NGUON_TIN,
        note: 'resume',
        decision: { number: '9/QĐ-PH', date: '2026-06-01T00:00:00.000Z' },
        beforeDecision: {
          number: '1/QĐ-OLD-PH',
          date: '2026-01-01T00:00:00.000Z',
        },
      });
    });

    it('restoring takes the decision from the record when the request carries none', async () => {
      const incidentId = await suspended({
        soQuyetDinhPhucHoiVV: '1/QĐ-OLD-PH',
        ngayPhucHoiVV: new Date('2026-01-01T00:00:00.000Z'),
      });
      const done = await apply(incidentId, { status: S.PHUC_HOI_NGUON_TIN });
      expect(done.after.soQuyetDinhPhucHoiVV).toBe('1/QĐ-OLD-PH');
      expect(iso(done.after.ngayPhucHoiVV)).toBe('2026-01-01T00:00:00.000Z');
    });

    it('restoring does NOT go back to the state before the suspension: the status is PHUC_HOI_NGUON_TIN whatever it was', async () => {
      const fromAssigned = await suspended();
      await scratch.db.incidentStatusHistory.create({
        data: {
          incidentId: fromAssigned,
          fromStatus: S.DA_PHAN_CONG,
          toStatus: S.TAM_DINH_CHI,
          changedById: id.officer,
        },
      });
      await change(fromAssigned, {
        status: S.PHUC_HOI_NGUON_TIN,
        decisionNumber: '9/QĐ-PH',
        decisionDate: '2026-06-01',
      });
      expect((await stored(fromAssigned)).status).toBe(S.PHUC_HOI_NGUON_TIN);
    });

    it.each([
      ['number', { decisionDate: '2026-06-01' }],
      ['date', { decisionNumber: '9/QĐ-PH' }],
      ['number and date', {}],
    ])(
      'restoring without the decision %s is refused (400), nothing written',
      async (_what, body) => {
        const error = await refuse(await suspended(), {
          status: S.PHUC_HOI_NGUON_TIN,
          ...body,
        });
        expect(error.getStatus()).toBe(400);
        expect(error.message).toBe(
          'Bắt buộc số và ngày quyết định có thật cho nghiệp vụ này',
        );
      },
    );

    it.each([S.TDC_HET_THOI_HIEU, S.TDC_HTH_KHONG_KT])(
      'going to %s needs no decision, writes the status and closes the resolution date',
      async (to) => {
        const incidentId = await suspended();
        const before = new Date();
        const done = await apply(incidentId, { status: to, note: 'expired' });
        expect(done.columns).toEqual(['ngayGiaiQuyet', 'status', 'updatedAt']);
        expect(done.after.status).toBe(to);
        expect(done.after.ngayGiaiQuyet!.getTime()).toBeGreaterThanOrEqual(
          before.getTime() - 1000,
        );
        expect(done.after.ngayGiaiQuyet!.getTime()).toBeLessThanOrEqual(
          Date.now() + 1000,
        );
        expect(done.history).toHaveLength(1);
        expect(done.history[0]).toMatchObject({
          fromStatus: S.TAM_DINH_CHI,
          toStatus: to,
          note: 'expired',
        });
        expect(done.audits[0].metadata).toEqual({
          from: S.TAM_DINH_CHI,
          to,
          note: 'expired',
        });
      },
    );

    it('going to TDC_HET_THOI_HIEU does not write the limitation date column (ngayHetThoiHieuVV): it is only ever typed in', async () => {
      const incidentId = await suspended();
      const done = await apply(incidentId, { status: S.TDC_HET_THOI_HIEU });
      expect(done.after.ngayHetThoiHieuVV).toBeNull();
    });

    it.each([
      S.DANG_XAC_MINH,
      S.DA_PHAN_CONG,
      S.KHONG_KHOI_TO,
      S.DA_GIAI_QUYET,
      S.TIEP_NHAN,
      S.QUA_HAN,
    ])('from suspension straight to %s is not in the map (400)', async (to) => {
      const error = await refuse(await suspended(), {
        status: to,
        decisionNumber: '1/QĐ',
        decisionDate: DAY,
        lyDoKhongKhoiTo: 'KHONG_CO_SU_VIEC',
      });
      expect(error.getStatus()).toBe(400);
      expect(error.message).toBe(
        `Không thể chuyển từ trạng thái TAM_DINH_CHI sang ${to}`,
      );
    });

    it('a restored incident can be suspended again; the earlier restoration columns stay on the record', async () => {
      const incidentId = await suspended();
      await change(incidentId, {
        status: S.PHUC_HOI_NGUON_TIN,
        decisionNumber: '9/QĐ-PH',
        decisionDate: '2026-06-01',
      });
      const done = await apply(incidentId, {
        status: S.TAM_DINH_CHI,
        decisionNumber: '20/QĐ-TĐC',
        decisionDate: '2026-07-01',
        lyDoTamDinhChiVuViec: ['BAT_KHA_KHANG'],
      });
      expect(done.after).toMatchObject({
        status: S.TAM_DINH_CHI,
        soQuyetDinhTamDinhChiVV: '20/QĐ-TĐC',
        soQuyetDinhPhucHoiVV: '9/QĐ-PH',
        soLanTamDinhChiVV: 0,
      });
      expect(done.columns).toEqual(
        [
          'lyDoTamDinhChiVuViec',
          'ngayTamDinhChiVV',
          'soQuyetDinhTamDinhChiVV',
          'status',
          'updatedAt',
        ].sort(),
      );
      expect(await history(incidentId)).toHaveLength(2);
    });
  });

  describe('the business-result destinations, which this route refuses (H1, H9)', () => {
    it.each([S.DA_CHUYEN_VU_AN, S.DA_NHAP_VU_KHAC, S.DA_CHUYEN_DON_VI])(
      '%s is refused with 400 BUSINESS_ACTION_REQUIRED and the status stays',
      async (to) => {
        const incidentId = await make({ status: S.DANG_XAC_MINH });
        const error = await refuse(incidentId, {
          status: to,
          decisionNumber: '1/QĐ',
          decisionDate: DAY,
        });
        expect(error.getStatus()).toBe(400);
        expect(error.getResponse()).toMatchObject({
          code: 'BUSINESS_ACTION_REQUIRED',
        });
        expect((await stored(incidentId)).status).toBe(S.DANG_XAC_MINH);
      },
    );

    it('the refusal comes before the transition map: from suspension it is the same 400 BUSINESS_ACTION_REQUIRED', async () => {
      const error = await refuse(await make({ status: S.TAM_DINH_CHI }), {
        status: S.DA_CHUYEN_VU_AN,
      });
      expect(error.getResponse()).toMatchObject({
        code: 'BUSINESS_ACTION_REQUIRED',
      });
    });

    it('the destination that leads to a case is reached by the prosecute route, whose status gate is the transition map', () => {
      // `prosecute` (POST /incidents/:id/prosecute) decides with `canProsecuteIncidentStatus`.
      expect(
        [S.DANG_XAC_MINH, S.DA_PHAN_CONG, S.PHUC_HOI_NGUON_TIN].map(
          canProsecuteIncidentStatus,
        ),
      ).toEqual([true, true, true]);
      expect(
        [
          S.TIEP_NHAN,
          S.TAM_DINH_CHI,
          S.QUA_HAN,
          S.DA_GIAI_QUYET,
          S.KHONG_KHOI_TO,
        ].map(canProsecuteIncidentStatus),
      ).toEqual([false, false, false, false, false]);
    });
  });

  describe('transitions that have nothing to do with suspension', () => {
    it('TIEP_NHAN to DANG_XAC_MINH: only the status changes', async () => {
      const incidentId = await make({ status: S.TIEP_NHAN });
      const done = await apply(incidentId, {
        status: S.DANG_XAC_MINH,
        note: 'verify',
      });
      expect(done.columns).toEqual(['status', 'updatedAt']);
      expect(done.history).toHaveLength(1);
      expect(done.history[0]).toMatchObject({
        fromStatus: S.TIEP_NHAN,
        toStatus: S.DANG_XAC_MINH,
        note: 'verify',
      });
      expect(done.audits[0].metadata).toEqual({
        from: S.TIEP_NHAN,
        to: S.DANG_XAC_MINH,
        note: 'verify',
      });
    });

    it('QUA_HAN back to DANG_XAC_MINH: only the status changes', async () => {
      const incidentId = await make({ status: S.QUA_HAN });
      const done = await apply(incidentId, { status: S.DANG_XAC_MINH });
      expect(done.columns).toEqual(['status', 'updatedAt']);
    });

    it('assigning (DA_PHAN_CONG) needs the assignment decision number and date, and writes them with the status', async () => {
      const incidentId = await make();
      const done = await apply(incidentId, {
        status: S.DA_PHAN_CONG,
        decisionNumber: ' 5/QĐ-PC ',
        decisionDate: '2026-04-01',
      });
      expect(done.columns).toEqual(
        [
          'ngayQDPhanCongNguonTin',
          'soQDPhanCongNguonTin',
          'status',
          'updatedAt',
        ].sort(),
      );
      expect(done.after.soQDPhanCongNguonTin).toBe('5/QĐ-PC');
      expect(iso(done.after.ngayQDPhanCongNguonTin)).toBe(
        '2026-04-01T00:00:00.000Z',
      );
      expect(done.audits[0].metadata).toMatchObject({
        decision: { number: '5/QĐ-PC', date: '2026-04-01T00:00:00.000Z' },
      });
    });

    it('assigning without the decision is refused (400)', async () => {
      const error = await refuse(await make(), { status: S.DA_PHAN_CONG });
      expect(error.getStatus()).toBe(400);
      expect(error.message).toBe(
        'Bắt buộc số và ngày quyết định có thật cho nghiệp vụ này',
      );
    });

    it('resolving (DA_GIAI_QUYET) writes the status and closes the resolution date', async () => {
      const incidentId = await make({ status: S.DA_PHAN_CONG });
      const before = new Date();
      const done = await apply(incidentId, {
        status: S.DA_GIAI_QUYET,
        note: 'resolved',
      });
      expect(done.columns).toEqual(['ngayGiaiQuyet', 'status', 'updatedAt']);
      expect(done.after.ngayGiaiQuyet!.getTime()).toBeGreaterThanOrEqual(
        before.getTime() - 1000,
      );
      expect(done.audits[0].metadata).toEqual({
        from: S.DA_PHAN_CONG,
        to: S.DA_GIAI_QUYET,
        note: 'resolved',
      });
    });

    it('a resolved incident has no way out: every transition is refused (400)', async () => {
      const error = await refuse(await make({ status: S.DA_GIAI_QUYET }), {
        status: S.DANG_XAC_MINH,
      });
      expect(error.message).toBe(
        'Không thể chuyển từ trạng thái DA_GIAI_QUYET sang DANG_XAC_MINH',
      );
    });

    it('not prosecuting (KHONG_KHOI_TO) needs a reason, and then the decision', async () => {
      const noReason = await refuse(await make(), {
        status: S.KHONG_KHOI_TO,
        decisionNumber: '6/QĐ-KKT',
        decisionDate: '2026-04-02',
      });
      expect(noReason.message).toBe(
        'Bắt buộc cung cấp lý do không khởi tố (lyDoKhongKhoiTo) theo Điều 157 BLTTHS 2015',
      );
      const noDecision = await refuse(await make(), {
        status: S.KHONG_KHOI_TO,
        lyDoKhongKhoiTo: 'KHONG_CO_SU_VIEC',
      });
      expect(noDecision.message).toBe(
        'Bắt buộc số và ngày quyết định có thật cho nghiệp vụ này',
      );
    });

    it('not prosecuting writes the status, the decision, the reason (as a list), the basis and closes the resolution date', async () => {
      const incidentId = await make({ canCuKhongKhoiTo: 'old basis' });
      const done = await apply(incidentId, {
        status: S.KHONG_KHOI_TO,
        decisionNumber: '6/QĐ-KKT',
        decisionDate: '2026-04-02',
        lyDoKhongKhoiTo: 'KHONG_CO_SU_VIEC',
        canCu: 'Điều 157',
      });
      expect(done.columns).toEqual(
        [
          'canCuKhongKhoiTo',
          'lyDoKhongKhoiTo',
          'ngayGiaiQuyet',
          'ngayQDKhongKhoiTo',
          'soQDKhongKhoiTo',
          'status',
          'updatedAt',
        ].sort(),
      );
      expect(done.after).toMatchObject({
        lyDoKhongKhoiTo: ['KHONG_CO_SU_VIEC'],
        canCuKhongKhoiTo: 'Điều 157',
        soQDKhongKhoiTo: '6/QĐ-KKT',
      });
      expect(done.after.ngayGiaiQuyet).not.toBeNull();
    });

    it('the suspension columns are not touched by any of these', async () => {
      const incidentId = await make({
        soQuyetDinhTamDinhChiVV: '1/QĐ',
        canCuTamDinhChi: 'kept',
      });
      const done = await apply(incidentId, {
        status: S.DA_PHAN_CONG,
        decisionNumber: '5/QĐ-PC',
        decisionDate: '2026-04-01',
      });
      expect(done.after).toMatchObject({
        soQuyetDinhTamDinhChiVV: '1/QĐ',
        canCuTamDinhChi: 'kept',
      });
    });

    it('the deadline is never touched by a status change', async () => {
      const incidentId = await make({ status: S.TIEP_NHAN });
      await change(incidentId, { status: S.DANG_XAC_MINH });
      expect(iso((await stored(incidentId)).deadline)).toBe(
        '2026-05-01T00:00:00.000Z',
      );
    });
  });
});
