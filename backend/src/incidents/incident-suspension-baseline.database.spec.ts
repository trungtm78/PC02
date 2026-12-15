import { randomUUID } from 'node:crypto';
import {
  IncidentStatus,
  StayEntryStatus,
  StaySource,
  type Incident,
  type Prisma,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  dropOwnDeadlineRules,
  openScratchDatabase,
  ownActiveDeadlineRules,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import { STAY_ERROR } from '../stay-register/stay-register.codes';
import * as stayEntryCode from '../stay-register/stay-entry-code';
import { StayRegisterService } from '../stay-register/stay-register.service';
import type { UpdateStatusDto } from './dto/update-status.dto';
import { canProsecuteIncidentStatus } from './incident-prosecution-contract';
import { IncidentsService } from './incidents.service';

/**
 * REGRESSION CONTRACT: what `IncidentsService.updateStatus` (PATCH /incidents/:id/status) does when an incident
 * (Vụ việc) goes into and out of the suspension (Tạm đình chỉ) states, and for the transitions that have nothing to
 * do with suspension (SPEC AC-R02, AC-R03; as-is H1, H9).
 *
 * Pinned on a real PostgreSQL BEFORE the suspension register changed the service (Task 1); since Task 15 the route
 * goes into and out of Tạm đình chỉ through the register's one door (BR-03, BR-31, K-02). Every expectation changed by
 * Task 15 says so in a comment naming the rule of the SPEC that changed it; every other one is still the pinned
 * behaviour, including what looks odd (the legacy body may leave the basis out, F5; the decision falls back to the
 * value stored on a record never suspended before).
 *
 * The service is the real one, with the real audit log and the real register door; only the collaborators
 * `updateStatus` never touches are stand-ins. Every record is made by this suite (the code carries a tag) and is
 * removed afterwards.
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
  let flagBefore: { enabled: boolean } | null;
  let deadlineRules: DeadlineRulesService;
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
  /** The register entries of the incident, oldest first. */
  const entries = (incidentId: string) =>
    scratch.db.stayEntry.findMany({
      where: { incidentId },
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
    expect(await entries(incidentId)).toHaveLength(0);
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
    // The deadline after a restoration is the versioned rule's (BR-30): the suite holds the shared turn on the active
    // version and adds its own, 30 days as the seed makes it, so that no other suite's version decides the answer.
    await ownActiveDeadlineRules(scratch, tag, { THOI_HAN_PHUC_HOI: 30 });
    // AC-81: the switch of the register is OFF for the whole suite; the door runs all the same (BR-26). The row is
    // shared, so its state before is put back afterwards.
    flagBefore = await db.featureFlag.findUnique({
      where: { key: 'stay-register' },
    });
    await db.featureFlag.upsert({
      where: { key: 'stay-register' },
      create: { key: 'stay-register', label: 'stay-register', enabled: false },
      update: { enabled: false },
    });
    const audit = new AuditService(db as never);
    deadlineRules = new DeadlineRulesService(db as never, audit, {} as never);
    incidents = new IncidentsService(
      db as never,
      audit,
      {} as never,
      deadlineRules,
      {} as never,
      { emit: () => false } as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      new StayRegisterService(
        audit,
        deadlineRules,
        new RecordDeadlineWriter(db as never, {} as never),
        db as never,
      ),
    );
  });

  afterAll(async () => {
    const { db } = scratch;
    try {
      const mine = (
        await db.incident.findMany({
          where: { code: { startsWith: tag } },
          select: { id: true },
        })
      ).map((m) => m.id);
      const ownEntries = (
        await db.stayEntry.findMany({
          where: { incidentId: { in: mine } },
          select: { id: true },
        })
      ).map((e) => e.id);
      await db.auditLog.deleteMany({
        where: {
          OR: [
            { userId: { in: [id.officer, id.investigator] } },
            { subjectId: { in: [...mine, ...ownEntries] } },
          ],
        },
      });
      // The change rows go with their entry (cascade).
      await db.stayEntry.deleteMany({ where: { id: { in: ownEntries } } });
      await db.incidentStatusHistory.deleteMany({
        where: { incidentId: { in: mine } },
      });
      await db.incident.deleteMany({ where: { id: { in: mine } } });
      await dropOwnDeadlineRules(scratch, tag);
      if (flagBefore) {
        await db.featureFlag.update({
          where: { key: 'stay-register' },
          data: { enabled: flagBefore.enabled },
        });
      } else {
        await db.featureFlag.deleteMany({ where: { key: 'stay-register' } });
      }
      await db.userTeam.deleteMany({
        where: { team: { code: { startsWith: tag } } },
      });
      await db.rolePermission.deleteMany({
        where: { role: { name: { startsWith: tag } } },
      });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    } finally {
      await scratch.close();
    }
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

    it('writes exactly the status, the decision number and date, the reasons, the basis and the counter (plus updatedAt)', async () => {
      const incidentId = await make();
      const done = await apply(incidentId, {
        status: S.TAM_DINH_CHI,
        ...SUSPENSION_BODY,
        lyDoTamDinhChiVuViec: [...SUSPENSION_BODY.lyDoTamDinhChiVuViec],
      });
      // Task 15 (AC-30, AC-31, BR-07): the register writes the counter column too; before, nothing ever did.
      expect(done.columns).toEqual(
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
      expect(done.after).toMatchObject({
        status: S.TAM_DINH_CHI,
        soQuyetDinhTamDinhChiVV: '12/QĐ-TĐC', // trimmed
        lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH', 'BAT_KHA_KHANG'],
        canCuTamDinhChi: 'Điều 148 khoản 1',
      });
      expect(iso(done.after.ngayTamDinhChiVV)).toBe(DAY_ISO);
    });

    it('counts the suspension (1) and leaves the deadline, the other counters, the review and the limitation columns alone', async () => {
      const incidentId = await make();
      const { before, after } = await apply(incidentId, {
        status: S.TAM_DINH_CHI,
        ...SUSPENSION_BODY,
        lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
      });
      expect(iso(after.deadline)).toBe('2026-05-01T00:00:00.000Z');
      expect(after).toMatchObject({
        // Task 15 (AC-30, AC-31): the counter column is "Lần thứ" of the entry; it was pinned at 0 (as-is L4).
        soLanTamDinhChiVV: 1,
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

    describe('the register entry the route now opens (Task 15: AC-R03, BR-03, BR-26, BR-27, F5)', () => {
      it('opens exactly one ACTIVE entry of the suspension register: source FROM_INCIDENT, the status before, "Lần thứ" 1, the decision of the request', async () => {
        const incidentId = await make({ status: S.DA_PHAN_CONG });
        await change(incidentId, {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: [...SUSPENSION_BODY.lyDoTamDinhChiVuViec],
        });
        const [entry, ...more] = await entries(incidentId);
        expect(more).toHaveLength(0);
        expect(entry).toMatchObject({
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          source: StaySource.FROM_INCIDENT,
          status: StayEntryStatus.ACTIVE,
          previousStatus: S.DA_PHAN_CONG,
          sequenceNo: 1,
          decisionNumber: '12/QĐ-TĐC',
          reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH', 'BAT_KHA_KHANG'],
          legalBasisClause: 'Điều 148 khoản 1',
          createdById: id.officer,
        });
        expect(iso(entry.decisionDate)).toBe(DAY_ISO);
        expect(entry.code).toMatch(/^TDC-2026-\d{5}$/);
      });

      it('the custody unit and the managing officer of the entry are the team and the investigator of the incident', async () => {
        const incidentId = await make();
        await change(incidentId, {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        expect((await entries(incidentId))[0]).toMatchObject({
          assignedTeamId: id.team,
          custodyOfficerId: id.investigator,
        });
      });

      it('the legacy body without a basis is still taken (F5): the entry is saved, flagged "Thiếu thông tin"', async () => {
        const incidentId = await make();
        await change(incidentId, {
          status: S.TAM_DINH_CHI,
          decisionNumber: '6/QĐ',
          decisionDate: DAY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        expect((await entries(incidentId))[0]).toMatchObject({
          status: StayEntryStatus.ACTIVE,
          legalBasisClause: null,
          legalBasisContent: null,
          missingInfo: true,
        });
      });

      it('the optional cells of the register (clause and content of the basis) are taken and written to the legacy column', async () => {
        const incidentId = await make();
        await change(incidentId, {
          status: S.TAM_DINH_CHI,
          decisionNumber: '7/QĐ',
          decisionDate: DAY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
          legalBasisClause: 'Điểm a khoản 1 Điều 148',
          legalBasisContent: 'Chưa có kết quả giám định',
        });
        expect((await entries(incidentId))[0]).toMatchObject({
          legalBasisClause: 'Điểm a khoản 1 Điều 148',
          legalBasisContent: 'Chưa có kết quả giám định',
        });
        expect((await stored(incidentId)).canCuTamDinhChi).toBe(
          'Điểm a khoản 1 Điều 148: Chưa có kết quả giám định',
        );
      });

      it('the answer names the entry, so the screen can say "mã sổ TDC-…"', async () => {
        const incidentId = await make();
        const result = await change(incidentId, {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        const [entry] = await entries(incidentId);
        expect(result).toMatchObject({
          stayEntry: { id: entry.id, code: entry.code },
        });
      });

      it('runs while the switch of the register is OFF (AC-81, BR-26)', async () => {
        expect(
          (
            await scratch.db.featureFlag.findUniqueOrThrow({
              where: { key: 'stay-register' },
            })
          ).enabled,
        ).toBe(false);
        const incidentId = await make();
        await change(incidentId, {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        expect(await entries(incidentId)).toHaveLength(1);
      });

      it('an incident that already has an ACTIVE entry is refused with the code of that entry (BR-02), nothing written', async () => {
        // Data out of step: the entry is ACTIVE while the incident is not suspended.
        const incidentId = await make();
        const held = await scratch.db.stayEntry.create({
          data: {
            code: `${tag}-held`,
            register: 'SUSPENSION',
            recordKind: 'INCIDENT',
            incidentId,
            source: StaySource.MANUAL,
            assignedTeamId: id.team,
            everLinked: true,
          },
        });
        const before = await stored(incidentId);
        await expect(
          change(incidentId, {
            status: S.TAM_DINH_CHI,
            ...SUSPENSION_BODY,
            lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
          }),
        ).rejects.toMatchObject({
          status: 409,
          response: {
            code: STAY_ERROR.RECORD_ALREADY_IN_REGISTER,
            details: [{ entryId: held.id, code: held.code }],
          },
        });
        expect(await stored(incidentId)).toEqual(before);
        expect(await history(incidentId)).toHaveLength(0);
        expect(await entries(incidentId)).toHaveLength(1);
      });

      it('a later suspension does not fall back to the decision of an earlier one: without a decision number it is refused (400)', async () => {
        // The legacy fallback to the stored decision is kept for a record never suspended (pinned above); after a
        // suspension the stored columns hold the EARLIER decision, which the register never inherits (Task 13).
        const incidentId = await make({
          soLanTamDinhChiVV: 1,
          soQuyetDinhTamDinhChiVV: '1/QĐ-FIRST',
          ngayTamDinhChiVV: new Date('2026-01-05T00:00:00.000Z'),
          lyDoTamDinhChiVuViec: ['BAT_KHA_KHANG'],
        });
        const error = await refuse(incidentId, {
          status: S.TAM_DINH_CHI,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        expect(error.getStatus()).toBe(400);
        expect(error.message).toBe(
          'Bắt buộc số và ngày quyết định có thật cho nghiệp vụ này',
        );
        const noReason = await refuse(incidentId, {
          status: S.TAM_DINH_CHI,
          decisionNumber: '2/QĐ',
          decisionDate: DAY,
        });
        expect(noReason.message).toBe('Bắt buộc lý do tạm đình chỉ');
      });

      it('a decision number longer than 50 characters is refused with the code of the register (BR-27), nothing written', async () => {
        // Before Task 15 the route took up to 100 characters (the DTO's limit).
        const error = await refuse(await make(), {
          status: S.TAM_DINH_CHI,
          decisionNumber: 'Q'.repeat(51),
          decisionDate: DAY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        expect(error.getStatus()).toBe(400);
        expect(error.getResponse()).toMatchObject({
          code: STAY_ERROR.DECISION_NUMBER_TOO_LONG,
        });
      });

      it('a decision dated after today is refused with the code of the register, nothing written', async () => {
        const error = await refuse(await make(), {
          status: S.TAM_DINH_CHI,
          decisionNumber: '8/QĐ',
          decisionDate: '2999-01-01',
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        expect(error.getStatus()).toBe(400);
        expect(error.getResponse()).toMatchObject({
          code: STAY_ERROR.DECISION_DATE_IN_FUTURE,
        });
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

    /** The history row that put an incident made in Tạm đình chỉ there, from `from`: the status before, as the past left it. */
    const suspendedFrom = (incidentId: string, from: IncidentStatus) =>
      scratch.db.incidentStatusHistory.create({
        data: {
          incidentId,
          fromStatus: from,
          toStatus: S.TAM_DINH_CHI,
          changedById: id.officer,
          createdAt: new Date('2026-03-10T02:00:00.000Z'),
        },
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
        // Task 15 (BR-05, BR-31, AC-R03): the incident goes on to the status before; it stopped at PHUC_HOI_NGUON_TIN.
        // The status before is unknown here (no history, no entry) and the incident has an investigator: Đã phân công.
        status: S.DA_PHAN_CONG,
        soQuyetDinhPhucHoiVV: '9/QĐ-PH',
      });
      expect(iso(done.after.ngayPhucHoiVV)).toBe('2026-06-01T00:00:00.000Z');
    });

    it('restoring writes exactly the status, the restoration decision and the deadline (plus updatedAt), and leaves the suspension columns', async () => {
      const incidentId = await suspended();
      const done = await apply(incidentId, {
        status: S.PHUC_HOI_NGUON_TIN,
        decisionNumber: '9/QĐ-PH',
        decisionDate: '2026-06-01',
      });
      // Task 15 (BR-30, AC-34): the deadline is written too, the decision date + 30 days of THOI_HAN_PHUC_HOI.
      expect(done.columns).toEqual(
        [
          'deadline',
          'ngayPhucHoiVV',
          'soQuyetDinhPhucHoiVV',
          'status',
          'updatedAt',
        ].sort(),
      );
      expect(done.after).toMatchObject({
        soQuyetDinhTamDinhChiVV: '12/QĐ-TĐC',
        lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
        canCuTamDinhChi: 'Điều 148',
        ketQuaPhucHoiVuViec: null, // the legacy body carries no result
        ngayGiaiQuyet: null, // the incident is not finished
        soLanTamDinhChiVV: 0, // a legacy entry never writes the counter (BR-28)
      });
      expect(iso(done.after.ngayTamDinhChiVV)).toBe(DAY_ISO);
      expect(ngayVN(done.after.deadline!)).toBe('2026-07-01');
    });

    it('restoring writes the marker row then the row of the status before, and one audit row with the restoration decision and the one before it', async () => {
      const incidentId = await suspended({
        soQuyetDinhPhucHoiVV: '1/QĐ-OLD-PH',
        ngayPhucHoiVV: new Date('2026-01-01T00:00:00.000Z'),
      });
      await suspendedFrom(incidentId, S.DANG_XAC_MINH);
      const done = await apply(incidentId, {
        status: S.PHUC_HOI_NGUON_TIN,
        decisionNumber: '9/QĐ-PH',
        decisionDate: '2026-06-01',
        note: 'resume',
      });
      // Task 15 (K-04, F8, BR-05): two rows 1 ms apart, the marker first; it was one row to PHUC_HOI_NGUON_TIN.
      const rows = done.history.slice(1);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        fromStatus: S.TAM_DINH_CHI,
        toStatus: S.PHUC_HOI_NGUON_TIN,
        changedById: id.officer,
        note: 'resume',
      });
      expect(rows[1]).toMatchObject({
        fromStatus: S.PHUC_HOI_NGUON_TIN,
        toStatus: S.DANG_XAC_MINH,
        changedById: id.officer,
      });
      expect(rows[1].createdAt.getTime() - rows[0].createdAt.getTime()).toBe(1);
      expect(done.audits).toHaveLength(1);
      expect(done.audits[0]).toMatchObject({
        action: 'INCIDENT_STATUS_CHANGED',
        subjectId: incidentId,
      });
      // Task 15: the metadata names the marker it went through (`through`) and the status it ended in (`to`).
      expect(done.audits[0].metadata).toEqual({
        from: S.TAM_DINH_CHI,
        through: S.PHUC_HOI_NGUON_TIN,
        to: S.DANG_XAC_MINH,
        note: 'resume',
        decision: { number: '9/QĐ-PH', date: '2026-06-01T00:00:00.000Z' },
        beforeDecision: {
          number: '1/QĐ-OLD-PH',
          date: '2026-01-01T00:00:00.000Z',
        },
      });
    });

    it('restoring takes the decision from the record when the request carries none', async () => {
      // Task 15 (BR-05): the stored restoration is dated after the suspension decision; the pinned 2026-01-01 came
      // before it, which the register now refuses (see the refusal below).
      const incidentId = await suspended({
        soQuyetDinhPhucHoiVV: '1/QĐ-OLD-PH',
        ngayPhucHoiVV: new Date('2026-04-01T00:00:00.000Z'),
      });
      const done = await apply(incidentId, { status: S.PHUC_HOI_NGUON_TIN });
      expect(done.after.soQuyetDinhPhucHoiVV).toBe('1/QĐ-OLD-PH');
      expect(iso(done.after.ngayPhucHoiVV)).toBe('2026-04-01T00:00:00.000Z');
    });

    it('restoring goes back to the status before the suspension, read from the history (Task 15: BR-05, AC-R03, AC-101)', async () => {
      // Pinned before Task 15 as "does NOT go back: the status is PHUC_HOI_NGUON_TIN whatever it was".
      const fromAssigned = await suspended();
      await suspendedFrom(fromAssigned, S.DA_PHAN_CONG);
      await change(fromAssigned, {
        status: S.PHUC_HOI_NGUON_TIN,
        decisionNumber: '9/QĐ-PH',
        decisionDate: '2026-06-01',
      });
      expect((await stored(fromAssigned)).status).toBe(S.DA_PHAN_CONG);
    });

    describe('the register entry the route now closes (Task 15: BR-31, AC-R03, AC-101)', () => {
      it('an entry opened by the route is closed RESTORED and the incident goes back to its status before', async () => {
        const incidentId = await make({ status: S.DANG_XAC_MINH });
        await change(incidentId, {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        await change(incidentId, {
          status: S.PHUC_HOI_NGUON_TIN,
          decisionNumber: '9/QĐ-PH',
          decisionDate: '2026-06-01',
          canCu: 'đã có kết quả giám định',
        });
        expect((await stored(incidentId)).status).toBe(S.DANG_XAC_MINH);
        const [entry, ...more] = await entries(incidentId);
        expect(more).toHaveLength(0);
        expect(entry).toMatchObject({
          source: StaySource.FROM_INCIDENT,
          status: StayEntryStatus.RESTORED,
          restoreDecisionNumber: '9/QĐ-PH',
          restoreBasis: 'đã có kết quả giám định',
        });
        expect(iso(entry.restoreDecisionDate)).toBe('2026-06-01T00:00:00.000Z');
      });

      it('the legacy body without a basis is accepted, the basis left empty (BR-31)', async () => {
        const incidentId = await make();
        await change(incidentId, {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        await change(incidentId, {
          status: S.PHUC_HOI_NGUON_TIN,
          decisionNumber: '9/QĐ-PH',
          decisionDate: '2026-06-01',
        });
        expect((await entries(incidentId))[0]).toMatchObject({
          status: StayEntryStatus.RESTORED,
          restoreBasis: null,
        });
      });

      it('the optional cells of the restoration (basis, result) are taken', async () => {
        const incidentId = await make();
        await change(incidentId, {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        await change(incidentId, {
          status: S.PHUC_HOI_NGUON_TIN,
          decisionNumber: '9/QĐ-PH',
          decisionDate: '2026-06-01',
          restoreBasis: 'đã bắt được đối tượng',
          restoreResult: 'DANG_XAC_MINH',
        });
        expect((await entries(incidentId))[0]).toMatchObject({
          restoreBasis: 'đã bắt được đối tượng',
          restoreResult: 'DANG_XAC_MINH',
        });
        expect((await stored(incidentId)).ketQuaPhucHoiVuViec).toBe(
          'DANG_XAC_MINH',
        );
      });

      it('AC-101: an incident in Tạm đình chỉ without an entry gets one of source LEGACY, closed RESTORED; it goes back to the status before from the history', async () => {
        const incidentId = await suspended({ soLanTamDinhChiVV: 3 });
        await suspendedFrom(incidentId, S.DANG_XAC_MINH);
        await change(incidentId, {
          status: S.PHUC_HOI_NGUON_TIN,
          decisionNumber: '05/QĐ-PH',
          decisionDate: '2026-06-01',
        });
        const after = await stored(incidentId);
        expect(after.status).toBe(S.DANG_XAC_MINH);
        // BR-28: the legacy entry takes the counter as it is, and does not write it.
        expect(after.soLanTamDinhChiVV).toBe(3);
        const all = await entries(incidentId);
        expect(all).toHaveLength(1);
        expect(all[0]).toMatchObject({
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          source: StaySource.LEGACY,
          status: StayEntryStatus.RESTORED,
          previousStatus: S.DANG_XAC_MINH,
          sequenceNo: 3,
          decisionNumber: '12/QĐ-TĐC',
          reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'],
          legalBasisClause: 'Điều 148',
          assignedTeamId: id.team,
          custodyOfficerId: id.investigator,
          restoreDecisionNumber: '05/QĐ-PH',
          restoreBasis: null,
          everLinked: true,
          missingInfo: true,
        });
        expect(iso(all[0].decisionDate)).toBe(DAY_ISO);
        expect(all[0].code).toMatch(/^TDC-2026-\d{5}$/);
        const rows = (await history(incidentId)).slice(1);
        expect(rows.map((row) => [row.fromStatus, row.toStatus])).toEqual([
          [S.TAM_DINH_CHI, S.PHUC_HOI_NGUON_TIN],
          [S.PHUC_HOI_NGUON_TIN, S.DANG_XAC_MINH],
        ]);
        expect(rows[1].createdAt.getTime() - rows[0].createdAt.getTime()).toBe(
          1,
        );
        // The entry's own history: created and restored; and its audit lines. One transaction gives the rows one
        // timestamp, so they are compared as sets.
        const changes = await scratch.db.stayEntryChange.findMany({
          where: { entryId: all[0].id },
        });
        expect(changes.map((row) => row.kind).sort()).toEqual([
          'CREATE',
          'RESTORE',
        ]);
        const entryAudits = await scratch.db.auditLog.findMany({
          where: { subjectId: all[0].id },
        });
        expect(
          entryAudits.map((row) => `${row.action} ${row.subject}`).sort(),
        ).toEqual([
          'STAY_ENTRY_CREATED SuspensionEntry',
          'STAY_ENTRY_RESTORED SuspensionEntry',
        ]);
        const created = entryAudits.find(
          (row) => row.action === 'STAY_ENTRY_CREATED',
        );
        expect(created?.metadata).toMatchObject({
          source: StaySource.LEGACY,
          incidentId,
          sequenceNo: 3,
          previousStatus: S.DANG_XAC_MINH,
        });
      });

      it('a legacy entry of an incident never counted is "Lần thứ" 1; no decision on the record: flagged "Thiếu QĐ"', async () => {
        const incidentId = await make({ status: S.TAM_DINH_CHI });
        await change(incidentId, {
          status: S.PHUC_HOI_NGUON_TIN,
          decisionNumber: '05/QĐ-PH',
          decisionDate: '2026-06-01',
        });
        expect((await entries(incidentId))[0]).toMatchObject({
          source: StaySource.LEGACY,
          sequenceNo: 1,
          decisionNumber: null,
          missingDecision: true,
          missingInfo: true,
        });
        expect((await stored(incidentId)).soLanTamDinhChiVV).toBe(0);
      });

      it.each([
        ['with an investigator', S.DA_PHAN_CONG, true],
        ['without an investigator', S.DANG_XAC_MINH, false],
      ])(
        'the status before unknown and none chosen, %s: the legacy body goes back to %s',
        async (_who, back, withInvestigator) => {
          const incidentId = await suspended(
            withInvestigator ? {} : { investigatorId: null },
          );
          await change(incidentId, {
            status: S.PHUC_HOI_NGUON_TIN,
            decisionNumber: '9/QĐ-PH',
            decisionDate: '2026-06-01',
          });
          expect((await stored(incidentId)).status).toBe(back);
          expect((await entries(incidentId))[0].previousStatus).toBeNull();
        },
      );

      it('the status before unknown: a status chosen in the request is taken (AC-38)', async () => {
        const incidentId = await suspended();
        await change(incidentId, {
          status: S.PHUC_HOI_NGUON_TIN,
          decisionNumber: '9/QĐ-PH',
          decisionDate: '2026-06-01',
          restoreTargetStatus: S.DANG_XAC_MINH,
        });
        expect((await stored(incidentId)).status).toBe(S.DANG_XAC_MINH);
      });

      it('a restoration dated before the suspension decision is refused with the code of the register (BR-05); the legacy entry is not left behind', async () => {
        const incidentId = await suspended();
        const error = await refuse(incidentId, {
          status: S.PHUC_HOI_NGUON_TIN,
          decisionNumber: '9/QĐ-PH',
          decisionDate: '2026-03-09',
        });
        expect(error.getStatus()).toBe(400);
        expect(error.getResponse()).toMatchObject({
          code: STAY_ERROR.RESTORE_DATE_BEFORE_DECISION,
        });
      });

      it('the versioned deadline rule is read before the legacy entry takes the code counter (no pool connection awaited while holding it)', async () => {
        // Review fix: the counter row (one per register and year) is locked from the code's issue to the commit; a
        // read of the rule after that would wait for a second connection while holding it, and concurrent legacy
        // restorations would starve the pool.
        const incidentId = await suspended();
        const rule = jest.spyOn(deadlineRules, 'getActive');
        const code = jest.spyOn(stayEntryCode, 'nextStayCode');
        try {
          await change(incidentId, {
            status: S.PHUC_HOI_NGUON_TIN,
            decisionNumber: '9/QĐ-PH',
            decisionDate: '2026-06-01',
          });
          expect(rule).toHaveBeenCalledTimes(1);
          expect(code).toHaveBeenCalledTimes(1);
          expect(rule.mock.invocationCallOrder[0]).toBeLessThan(
            code.mock.invocationCallOrder[0],
          );
        } finally {
          rule.mockRestore();
          code.mockRestore();
        }
      });

      it('a later restoration does not fall back to the decision of an earlier one: without a decision number it is refused (400)', async () => {
        // Review fix: the stored restoration columns of an incident restored before hold the EARLIER decision.
        const incidentId = await make({ status: S.DANG_XAC_MINH });
        await change(incidentId, {
          status: S.TAM_DINH_CHI,
          ...SUSPENSION_BODY,
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        await change(incidentId, {
          status: S.PHUC_HOI_NGUON_TIN,
          decisionNumber: '9/QĐ-PH',
          decisionDate: '2026-06-01',
        });
        await change(incidentId, {
          status: S.TAM_DINH_CHI,
          decisionNumber: '20/QĐ-TĐC',
          decisionDate: '2026-07-01',
          lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'],
        });
        await expect(
          change(incidentId, { status: S.PHUC_HOI_NGUON_TIN }),
        ).rejects.toMatchObject({
          status: 400,
          message: 'Bắt buộc số và ngày quyết định có thật cho nghiệp vụ này',
        });
        expect((await stored(incidentId)).status).toBe(S.TAM_DINH_CHI);
        // A legacy incident suspended more than once (counter 2) holds an earlier restoration too.
        const twice = await suspended({
          soLanTamDinhChiVV: 2,
          soQuyetDinhPhucHoiVV: '1/QĐ-OLD-PH',
          ngayPhucHoiVV: new Date('2026-04-01T00:00:00.000Z'),
        });
        await expect(
          change(twice, { status: S.PHUC_HOI_NGUON_TIN }),
        ).rejects.toMatchObject({ status: 400 });
        expect(await entries(twice)).toHaveLength(0);
      });

      it('a stale expectedUpdatedAt is refused (409) and nothing is written, not even the legacy entry', async () => {
        const error = await refuse(await suspended(), {
          status: S.PHUC_HOI_NGUON_TIN,
          decisionNumber: '9/QĐ-PH',
          decisionDate: '2026-06-01',
          expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
        });
        expect(error.getStatus()).toBe(409);
      });

      it('two restorations of one incident without an entry at the same time: one legacy entry, one restoration; the other is refused', async () => {
        const incidentId = await suspended();
        const body = {
          status: S.PHUC_HOI_NGUON_TIN,
          decisionNumber: '9/QĐ-PH',
          decisionDate: '2026-06-01',
        };
        const outcomes = await Promise.allSettled([
          change(incidentId, body),
          change(incidentId, body),
        ]);
        expect(outcomes.map((o) => o.status).sort()).toEqual([
          'fulfilled',
          'rejected',
        ]);
        const lost = outcomes.find(
          (o): o is PromiseRejectedResult => o.status === 'rejected',
        );
        expect(lost?.reason).toMatchObject({ status: 409 });
        const all = await entries(incidentId);
        expect(all).toHaveLength(1);
        expect(all[0].status).toBe(StayEntryStatus.RESTORED);
      });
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

    // Task 42 (BR-12, AC-41): the two expiry statuses are the recording of the expiry, taken through the register's door.
    const EXPIRY_DECISION = {
      decisionNumber: '7/QĐ-HTH',
      decisionDate: '2026-06-01',
    };

    it.each([S.TDC_HET_THOI_HIEU, S.TDC_HTH_KHONG_KT])(
      'going to %s without the number and date of the decision is refused (400), nothing written',
      async (to) => {
        const incidentId = await suspended();
        const before = await stored(incidentId);
        const error = await refuse(incidentId, { status: to, note: 'expired' });
        expect(error.getStatus()).toBe(400);
        expect(error.message).toBe(
          'Bắt buộc số và ngày quyết định có thật cho nghiệp vụ này',
        );
        expect(await stored(incidentId)).toEqual(before);
        expect(await entries(incidentId)).toHaveLength(0);
      },
    );

    it.each([S.TDC_HET_THOI_HIEU, S.TDC_HTH_KHONG_KT])(
      'going to %s with the decision writes the status, closes the resolution date and ends a register entry EXPIRED',
      async (to) => {
        const incidentId = await suspended();
        const before = new Date();
        const done = await apply(incidentId, {
          status: to,
          note: 'expired',
          ...EXPIRY_DECISION,
        });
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
        });
        // The incident held no entry: the door opened one for the old suspension and ended it with the decision typed.
        const [entry] = await entries(incidentId);
        expect(entry).toMatchObject({
          status: 'EXPIRED',
          expiryConfirmed: true,
          expiryDecisionNumber: EXPIRY_DECISION.decisionNumber,
          expiryResult: to,
          expiryReason: 'expired',
        });
        expect(await entries(incidentId)).toHaveLength(1);
      },
    );

    it('going to an expiry status for a limitation that cannot be computed needs a reason (BR-12)', async () => {
      const incidentId = await suspended();
      const before = await stored(incidentId);
      const error = await refuse(incidentId, {
        status: S.TDC_HET_THOI_HIEU,
        ...EXPIRY_DECISION,
      });
      expect(error.getStatus()).toBe(400);
      expect(await stored(incidentId)).toEqual(before);
      expect(await entries(incidentId)).toHaveLength(0);
    });

    it('going to TDC_HET_THOI_HIEU does not write the limitation date column (ngayHetThoiHieuVV): it is only ever typed in', async () => {
      const incidentId = await suspended();
      const done = await apply(incidentId, {
        status: S.TDC_HET_THOI_HIEU,
        note: 'expired',
        ...EXPIRY_DECISION,
      });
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
        // Task 15 (AC-31, BR-07): "Lần thứ 2" after the legacy entry of the first suspension; it stayed 0.
        soLanTamDinhChiVV: 2,
        // Task 15 (AC-30; Task 13 review fix): the second suspension does not inherit the earlier basis, the legacy
        // column follows the entry (empty); before, the stored basis stayed.
        canCuTamDinhChi: null,
      });
      expect(done.columns).toEqual(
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
      // Task 15 (K-04): the restoration writes two rows (marker, status before); there were two rows in all.
      expect(await history(incidentId)).toHaveLength(3);
      const all = await entries(incidentId);
      expect(all.map((entry) => [entry.sequenceNo, entry.status])).toEqual([
        [1, StayEntryStatus.RESTORED],
        [2, StayEntryStatus.ACTIVE],
      ]);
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

    it('none of these opens or touches a register entry (Task 15: only Tạm đình chỉ and its restoration go through the register)', async () => {
      const assigned = await make();
      await change(assigned, {
        status: S.DA_PHAN_CONG,
        decisionNumber: '5/QĐ-PC',
        decisionDate: '2026-04-01',
      });
      const notProsecuted = await make();
      await change(notProsecuted, {
        status: S.KHONG_KHOI_TO,
        decisionNumber: '6/QĐ-KKT',
        decisionDate: '2026-04-02',
        lyDoKhongKhoiTo: 'KHONG_CO_SU_VIEC',
      });
      expect(await entries(assigned)).toHaveLength(0);
      expect(await entries(notProsecuted)).toHaveLength(0);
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
