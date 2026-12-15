import { randomUUID } from 'node:crypto';
import {
  IncidentIntakeStage,
  IncidentStatus,
  type StayEntry,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  dropOwnDeadlineRules,
  openScratchDatabase,
  ownActiveDeadlineRules,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import { RecordingStayAlerts } from '../common/testing/recording-stay-alerts';
import type { StayCaseActionService } from './stay-case-action.service';
import { StayEntryCommandService } from './stay-entry-command.service';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';
import { StayRegisterService } from './stay-register.service';
import { readStaySettings } from './stay-settings';
import { StayLimitationService } from './stay-limitation.service';
import { StayUndoService } from './stay-undo.service';
import { describeStayRows, stayRowReader } from './stay-list-rows';

/**
 * "Huỷ phục hồi" and "Huỷ ghi nhận hết thời hiệu" (L5 step 6, L6 step 7; BR-35; AC-102, AC-119), ON REAL POSTGRESQL: the
 * commands of `POST /stay-register/entries/:id/undo-restore` and `/undo-expiry` over the one door of the register.
 *
 * Expected values come from the SPEC, not from running the code:
 *   an incident entry that was restored (or whose expiry was recorded) within the window goes back to ACTIVE and the
 *   incident goes back to exactly what it was before: its status, its deadline, the restoration columns and the day it
 *   was resolved; the rows of the status history the ending wrote are GONE (found by the ids kept) and no reversing row
 *   is written, so the reports count the incident as they did before the ending;
 *   the seventh day since the ending can still be undone, the eighth cannot, counted in Việt Nam;
 *   a record that moved on since (another status, or a later row of its history) is not pulled back;
 *   an entry of a case is undone by a new legal action; an entry linked to no record is undone alone, and the
 *   discontinuation entry its expiry created goes with it unless somebody has used that entry;
 *   a reason is required; the trace is the history row of the entry and the audit line, never a value.
 *
 * The suite owns the counters of the year 2085 of the suspension register and the rows it makes (tagged).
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
const TAG_PREFIX = 'stay-undo-';
const OWN_YEAR = 2085;
/** The clock of the ending: 10:00 on 31 Dec 2085 in Việt Nam. */
const NOW = new Date('2085-12-31T03:00:00.000Z');
const DAY_MS = 86_400_000;
const later = (days: number, from: Date = NOW) =>
  new Date(from.getTime() + days * DAY_MS);
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const REASON = 'nhập nhầm quyết định của vụ khác';

interface Refusal {
  status: number;
  code: string | undefined;
  details: Record<string, unknown>[] | undefined;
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
    code?: string;
    details?: Record<string, unknown>[];
  };
  return { status: http.getStatus(), code: body.code, details: body.details };
}

run('Taking back a restoration or a recorded expiry on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let door: StayRegisterService;
  let commands: StayEntryCommandService;
  let undo: StayUndoService;
  let windowDays: number;
  const tag = `${TAG_PREFIX}${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;

  const actor = () => ({
    id: id.officer,
    ipAddress: '10.0.0.8',
    userAgent: 'jest',
  });
  /** Reads and changes teams A and B. */
  const both = (): DataScope => ({
    teamIds: [id.A, id.B],
    userIds: [],
    writableTeamIds: [id.A, id.B],
    writableUserIds: [],
  });
  /** Reads teams A and B, changes team A only. */
  const changesA = (): DataScope => ({
    teamIds: [id.A, id.B],
    userIds: [],
    writableTeamIds: [id.A],
    writableUserIds: [],
  });

  const entryOf = (entryId: string) =>
    scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });
  const incidentOf = (incidentId: string) =>
    scratch.db.incident.findUniqueOrThrow({ where: { id: incidentId } });
  const historyOf = (incidentId: string) =>
    scratch.db.incidentStatusHistory.findMany({
      where: { incidentId },
      orderBy: { createdAt: 'asc' },
    });

  /** An incident of this suite held by team A, suspended: its ACTIVE entry. */
  const suspended = async (limitationEndsOn = '2085-06-01') => {
    n += 1;
    const incident = await scratch.db.incident.create({
      data: {
        code: `${tag}-I${n}`,
        name: `${tag} incident ${n}`,
        description: `${tag} what happened ${n}`,
        status: S.DANG_XAC_MINH,
        assignedTeamId: id.A,
        crimeChinhId: id.crime,
        ngayTiepNhanNguonTin: day('2085-02-01'),
        deadline: day('2085-09-15'),
      },
    });
    const { entry } = await scratch.db.$transaction((tx) =>
      door.suspendIncident(
        tx,
        {
          incidentId: incident.id,
          decisionNumber: `${tag}/QĐ-TĐC-${n}`,
          decisionDate: day('2085-03-10'),
          reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'],
          legalBasisClause: 'Điểm a khoản 1 Điều 148',
        },
        actor(),
        NOW,
      ),
    );
    return {
      incidentId: incident.id,
      entry: await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: {
          limitationMode: 'MANUAL',
          limitationEndsOn: day(limitationEndsOn),
        },
      }),
    };
  };

  const restore = (entry: StayEntry, scope: DataScope | null = both()) =>
    commands.restore(
      actor(),
      scope,
      entry.id,
      {
        expectedUpdatedAt: entry.updatedAt.toISOString(),
        restoreDecisionNumber: '28/QĐ-PH',
        restoreDecisionDate: '2085-12-10',
        restoreBasis: 'Đã bắt được đối tượng',
        restoreResult: 'DANG_XAC_MINH',
      },
      NOW,
    );

  const recognise = (
    entry: StayEntry,
    result: string | undefined = S.TDC_HET_THOI_HIEU,
  ) =>
    commands.recogniseExpiry(
      actor(),
      both(),
      entry.id,
      {
        expectedUpdatedAt: entry.updatedAt,
        decisionNumber: '40/QĐ-HTH',
        decisionDate: '2085-12-08',
        reason: 'Khoản 2 Điều 27',
        result,
      },
      NOW,
    );

  const undoRestore = (
    entryId: string,
    over: {
      stamp: Date | string;
      reason?: string;
      now?: Date;
      scope?: DataScope | null;
    },
  ) =>
    undo.undoRestore(
      actor(),
      over.scope === undefined ? both() : over.scope,
      entryId,
      {
        expectedUpdatedAt: over.stamp,
        reason: over.reason ?? REASON,
      },
      over.now ?? later(3),
    );
  const undoExpiry = (
    entryId: string,
    over: {
      stamp: Date | string;
      reason?: string;
      now?: Date;
      scope?: DataScope | null;
    },
  ) =>
    undo.undoExpiry(
      actor(),
      over.scope === undefined ? both() : over.scope,
      entryId,
      {
        expectedUpdatedAt: over.stamp,
        reason: over.reason ?? REASON,
      },
      over.now ?? later(3),
    );

  /** A restored entry, with the stamp the screen would send. */
  const restoredEntry = async () => {
    const made = await suspended('2090-06-01');
    await restore(made.entry);
    return { ...made, entry: await entryOf(made.entry.id) };
  };

  /** An entry linked to no record, in the suspension register, ACTIVE. */
  const unlinked = async (recordKind: 'INCIDENT' | 'CASE') => {
    n += 1;
    const entry = await scratch.db.stayEntry.create({
      data: {
        code: `${tag}-U${n}`,
        register: 'SUSPENSION',
        recordKind,
        source: 'MANUAL',
        decisionNumber: `${tag}/QĐ-${n}`,
        decisionDate: day('2085-03-10'),
        receivedOn: day('2085-02-01'),
        assignedTeamId: id.A,
        createdById: id.officer,
        limitationMode: 'MANUAL',
        limitationEndsOn: day('2085-06-01'),
      },
    });
    await scratch.db.stayEntryAccused.create({
      data: { entryId: entry.id, fullName: `${tag} accused`, position: 0 },
    });
    return entry;
  };

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    const role = await db.role.create({ data: { name: `${tag}-officer` } });
    for (const [action, subject] of [
      ['read', 'SuspensionEntry'],
      ['read', 'DiscontinuationEntry'],
      ['read', 'Incident'],
      ['read', 'Case'],
    ] as const) {
      const permission = await db.permission.upsert({
        where: { action_subject: { action, subject } },
        update: {},
        create: { action, subject },
      });
      await db.rolePermission.create({
        data: { roleId: role.id, permissionId: permission.id },
      });
    }
    id.officer = (
      await db.user.create({
        data: {
          username: `${tag}-officer`,
          passwordHash: 'x',
          roleId: role.id,
        },
      })
    ).id;
    for (const team of ['A', 'B']) {
      id[team] = (
        await db.team.create({
          data: { code: `${tag}-${team}`, name: `${tag} Tổ ${team}` },
        })
      ).id;
      await db.userTeam.create({
        data: { userId: id.officer, teamId: id[team] },
      });
    }
    id.crime = (
      await db.crime.create({
        data: {
          code: `${tag}-C`,
          name: `${tag} crime`,
          articleNo: 995,
          chapter: 'XIV',
        },
      })
    ).id;
    await ownActiveDeadlineRules(scratch, tag, { THOI_HAN_PHUC_HOI: 30 });
    const audit = new AuditService(db as never);
    door = new StayRegisterService(
      audit,
      new DeadlineRulesService(db as never, audit, {} as never),
      new RecordDeadlineWriter(db as never, {} as never),
    );
    commands = new StayEntryCommandService(
      db as never,
      audit,
      undefined,
      door,
      undefined,
      { draft: jest.fn() } as unknown as StayCaseActionService,
    );
    undo = new StayUndoService(
      db as never,
      audit,
      door,
      new StayLimitationService(audit),
    );
    windowDays = (await readStaySettings(db as never)).undoRestoreDays;
  });

  afterAll(async () => {
    const { db, pg } = scratch;
    try {
      const incidents = (
        await db.incident.findMany({
          where: { code: { startsWith: tag } },
          select: { id: true },
        })
      ).map((m) => m.id);
      const cases = (
        await db.case.findMany({
          where: { name: { startsWith: tag } },
          select: { id: true },
        })
      ).map((m) => m.id);
      const entries = (
        await db.stayEntry.findMany({
          where: {
            OR: [
              { incidentId: { in: incidents } },
              { caseId: { in: cases } },
              { code: { startsWith: tag } },
              { createdById: id.officer },
            ],
          },
          select: { id: true },
        })
      ).map((e) => e.id);
      await db.auditLog.deleteMany({
        where: {
          OR: [
            { userId: id.officer },
            { subjectId: { in: [...incidents, ...cases, ...entries] } },
          ],
        },
      });
      await db.stayEntry.deleteMany({
        where: { id: { in: entries }, previousEntryId: { not: null } },
      });
      await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
      await db.caseStatusHistory.deleteMany({
        where: { caseId: { in: cases } },
      });
      await db.case.deleteMany({ where: { id: { in: cases } } });
      await dropOwnDeadlineRules(scratch, tag);
      await db.incidentStatusHistory.deleteMany({
        where: { incidentId: { in: incidents } },
      });
      await db.incident.deleteMany({ where: { id: { in: incidents } } });
      await db.userTeam.deleteMany({
        where: { user: { username: { startsWith: tag } } },
      });
      await db.crime.deleteMany({ where: { code: { startsWith: tag } } });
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

  describe('the bell of an entry back in force (L9.1)', () => {
    it('is asked for once the undo is committed', async () => {
      const { entry } = await restoredEntry();
      const alerts = new RecordingStayAlerts(scratch.db);
      const audit = new AuditService(scratch.db as never);
      const ringing = new StayUndoService(
        scratch.db as never,
        audit,
        door,
        new StayLimitationService(audit),
        alerts,
      );
      await ringing.undoRestore(
        actor(),
        both(),
        entry.id,
        {
          expectedUpdatedAt: (await entryOf(entry.id)).updatedAt,
          reason: REASON,
        },
        later(3),
      );
      expect(alerts.asked.map((run) => run.ids)).toEqual([[entry.id]]);
    });
  });

  describe('a restoration (AC-102, AC-119)', () => {
    it('puts the incident and the entry back exactly as they were, removes the two history rows and adds none', async () => {
      const { incidentId, entry: opened } = await suspended('2090-06-01');
      const incidentBefore = await incidentOf(incidentId);
      const historyBefore = await historyOf(incidentId);
      expect(incidentBefore.status).toBe(S.TAM_DINH_CHI);

      await restore(opened);
      const restored = await entryOf(opened.id);
      expect(restored.status).toBe('RESTORED');
      expect(await historyOf(incidentId)).toHaveLength(
        historyBefore.length + 2,
      );

      const result = await undoRestore(opened.id, {
        stamp: restored.updatedAt,
      });

      expect(result.entry).toMatchObject({
        id: opened.id,
        status: 'ACTIVE',
        restoreDecisionNumber: null,
        restoreDecisionDate: null,
        restoreBasis: null,
        restoreResult: null,
        endedAt: null,
        recordSnapshot: null,
      });
      const incident = await incidentOf(incidentId);
      expect(incident).toMatchObject({
        status: S.TAM_DINH_CHI,
        soQuyetDinhPhucHoiVV: incidentBefore.soQuyetDinhPhucHoiVV,
        ngayPhucHoiVV: incidentBefore.ngayPhucHoiVV,
        ketQuaPhucHoiVuViec: incidentBefore.ketQuaPhucHoiVuViec,
        ngayGiaiQuyet: incidentBefore.ngayGiaiQuyet,
      });
      expect(incident.deadline).toEqual(incidentBefore.deadline);
      // The same rows, and no reversing row.
      expect((await historyOf(incidentId)).map((row) => row.id)).toEqual(
        historyBefore.map((row) => row.id),
      );
    });

    it('writes the history row of the entry with the reason and one audit line that names no value', async () => {
      const { entry } = await restoredEntry();
      const stamp = (await entryOf(entry.id)).updatedAt;
      await undoRestore(entry.id, { stamp });

      const rows = await scratch.db.stayEntryChange.findMany({
        where: { entryId: entry.id, kind: STAY_CHANGE_KIND.UNDO_RESTORE },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        reason: REASON,
        changedById: id.officer,
        newValue: { status: 'ACTIVE' },
      });
      const lines = await scratch.db.auditLog.findMany({
        where: { subjectId: entry.id, action: STAY_AUDIT.ENTRY_RESTORE_UNDONE },
      });
      expect(lines).toHaveLength(1);
      const text = JSON.stringify(lines[0].metadata);
      expect(text).toContain(entry.code);
      expect(text).not.toContain(REASON);
      expect(text).not.toContain('28/QĐ-PH');
    });

    it('lets the entry be restored again afterwards', async () => {
      const { entry } = await restoredEntry();
      const back = await undoRestore(entry.id, {
        stamp: (await entryOf(entry.id)).updatedAt,
      });
      const again = await restore(back.entry);
      expect(again).toMatchObject({ applied: true });
      expect((await entryOf(entry.id)).status).toBe('RESTORED');
    });

    it('refuses an empty reason next to its cell and writes nothing', async () => {
      const { incidentId, entry } = await restoredEntry();
      const before = await historyOf(incidentId);
      const refused = await refusal(
        undoRestore(entry.id, { stamp: entry.updatedAt, reason: '   ' }),
      );
      expect(refused).toMatchObject({
        status: 400,
        code: STAY_ERROR.REQUIRED_FIELD_MISSING,
        details: [{ field: 'reason' }],
      });
      expect((await entryOf(entry.id)).status).toBe('RESTORED');
      expect(await historyOf(incidentId)).toHaveLength(before.length);
    });

    it('allows the seventh day since the restoration and refuses the eighth, counted in Việt Nam', async () => {
      const { entry } = await restoredEntry();
      const stamp = entry.updatedAt;
      // Restored at 10:00 of 31/12 in Việt Nam: 23:59 of the 7th day after is still day 7.
      const day7 = new Date('2086-01-07T16:59:00.000Z');
      const day8 = new Date('2086-01-07T17:01:00.000Z');
      expect(windowDays).toBe(7);
      const refused = await refusal(
        undoRestore(entry.id, { stamp, now: day8 }),
      );
      expect(refused).toMatchObject({
        status: 409,
        code: STAY_ERROR.UNDO_WINDOW_PASSED,
        details: [{ endedOn: '2085-12-31', days: 7 }],
      });
      expect((await entryOf(entry.id)).status).toBe('RESTORED');
      await undoRestore(entry.id, { stamp, now: day7 });
      expect((await entryOf(entry.id)).status).toBe('ACTIVE');
    });

    it('refuses once the incident has moved on: another status, or a later row of its status history', async () => {
      const first = await restoredEntry();
      await scratch.db.incident.update({
        where: { id: first.incidentId },
        data: { status: S.DA_PHAN_CONG },
      });
      expect(
        await refusal(
          undoRestore(first.entry.id, { stamp: first.entry.updatedAt }),
        ),
      ).toMatchObject({
        status: 409,
        code: STAY_ERROR.UNDO_RECORD_MOVED_ON,
        details: [{ status: S.DA_PHAN_CONG }],
      });

      // The same status again, after somebody changed it and changed it back: the history says so.
      const second = await restoredEntry();
      const restoredTo = (await incidentOf(second.incidentId)).status;
      await scratch.db.incidentStatusHistory.create({
        data: {
          incidentId: second.incidentId,
          fromStatus: restoredTo,
          toStatus: restoredTo,
          changedById: id.officer,
          note: `${tag} later`,
          // Well after the rows the restoration wrote: the door stamps those with the database clock, which a session in
          // another time zone reads hours ahead of the application's (found, not fixed here).
          createdAt: new Date(Date.now() + 24 * 3_600_000),
        },
      });
      expect(
        await refusal(
          undoRestore(second.entry.id, { stamp: second.entry.updatedAt }),
        ),
      ).toMatchObject({ code: STAY_ERROR.UNDO_RECORD_MOVED_ON });
      expect((await entryOf(second.entry.id)).status).toBe('RESTORED');
    });

    it('refuses an entry changed since the person read it, and moves nothing', async () => {
      const { incidentId, entry } = await restoredEntry();
      const stale = new Date(entry.updatedAt.getTime() - 5_000);
      const refused = await refusal(undoRestore(entry.id, { stamp: stale }));
      expect(refused).toMatchObject({
        status: 409,
        code: STAY_ERROR.ENTRY_CHANGED,
      });
      expect((await entryOf(entry.id)).status).toBe('RESTORED');
      expect((await incidentOf(incidentId)).status).not.toBe(S.TAM_DINH_CHI);
    });

    it('refuses an incident handed to another team and not received yet', async () => {
      const { incidentId, entry } = await restoredEntry();
      await scratch.db.incident.update({
        where: { id: incidentId },
        data: { intakeStage: IncidentIntakeStage.CHO_NHAN },
      });
      expect(
        await refusal(undoRestore(entry.id, { stamp: entry.updatedAt })),
      ).toMatchObject({ code: STAY_ERROR.RECORD_NOT_RECEIVED });
      expect((await entryOf(entry.id)).status).toBe('RESTORED');
    });

    it('refuses while another entry holds the incident place in the register (BR-02)', async () => {
      const { incidentId, entry } = await restoredEntry();
      n += 1;
      await scratch.db.stayEntry.create({
        data: {
          code: `${tag}-X${n}`,
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          incidentId,
          source: 'FROM_INCIDENT',
          assignedTeamId: id.A,
          createdById: id.officer,
        },
      });
      expect(
        await refusal(undoRestore(entry.id, { stamp: entry.updatedAt })),
      ).toMatchObject({ code: STAY_ERROR.RECORD_ALREADY_IN_REGISTER });
      expect((await entryOf(entry.id)).status).toBe('RESTORED');
    });

    it('refuses an entry that was not restored, and one of the other ending', async () => {
      const active = await suspended();
      expect(
        await refusal(
          undoRestore(active.entry.id, { stamp: active.entry.updatedAt }),
        ),
      ).toMatchObject({ code: STAY_ERROR.UNDO_NOTHING_TO_UNDO });
      const expired = await suspended();
      await recognise(expired.entry);
      const ended = await entryOf(expired.entry.id);
      expect(
        await refusal(undoRestore(ended.id, { stamp: ended.updatedAt })),
      ).toMatchObject({ code: STAY_ERROR.UNDO_NOTHING_TO_UNDO });
    });

    it('refuses an entry restored by an older load that kept no snapshot', async () => {
      const { entry } = await restoredEntry();
      await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: { recordSnapshot: undefined, endedAt: null },
      });
      await scratch.db
        .$executeRaw`UPDATE "stay_entries" SET "recordSnapshot" = NULL WHERE id = ${entry.id}`;
      const now = await entryOf(entry.id);
      expect(
        await refusal(undoRestore(entry.id, { stamp: now.updatedAt })),
      ).toMatchObject({ code: STAY_ERROR.UNDO_NOTHING_TO_UNDO });
    });

    it('tells an entry of a case to use a new legal action', async () => {
      n += 1;
      const made = await scratch.db.case.create({
        data: {
          name: `${tag} case ${n}`,
          moTaChiTiet: `${tag} what happened`,
          assignedTeamId: id.A,
          createdById: id.officer,
          caseProvenance: 'DIRECT_DISCOVERY',
          status: 'DANG_DIEU_TRA',
          investigationPhase: 'INITIAL',
        },
      });
      const entry = await scratch.db.stayEntry.create({
        data: {
          code: `${tag}-K${n}`,
          register: 'SUSPENSION',
          recordKind: 'CASE',
          caseId: made.id,
          everLinked: true,
          source: 'FROM_CASE',
          status: 'RESTORED',
          endedAt: NOW,
          assignedTeamId: id.A,
          createdById: id.officer,
          recordSnapshot: { action: 'RESTORE' },
        },
      });
      expect(
        await refusal(undoRestore(entry.id, { stamp: entry.updatedAt })),
      ).toMatchObject({
        status: 409,
        code: STAY_ERROR.UNDO_NEEDS_LEGAL_ACTION,
      });
      expect((await entryOf(entry.id)).status).toBe('RESTORED');
    });

    it('is "not found" for an entry outside the reach of restore, and forbidden for an incident the person may not change', async () => {
      const { incidentId, entry } = await restoredEntry();
      await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: { assignedTeamId: id.B },
      });
      const stamp = (await entryOf(entry.id)).updatedAt;
      const outOfReach: DataScope = {
        teamIds: [id.A],
        userIds: [],
        writableTeamIds: [id.A],
        writableUserIds: [],
      };
      expect(
        await refusal(undoRestore(entry.id, { stamp, scope: outOfReach })),
      ).toMatchObject({ status: 404, code: STAY_ERROR.ENTRY_NOT_FOUND });

      // The entry in team A, the incident moved to team B: the entry is reached, the incident may not be changed.
      await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: { assignedTeamId: id.A },
      });
      await scratch.db.incident.update({
        where: { id: incidentId },
        data: { assignedTeamId: id.B },
      });
      const stamp2 = (await entryOf(entry.id)).updatedAt;
      const refused = await refusal(
        undoRestore(entry.id, { stamp: stamp2, scope: changesA() }),
      );
      expect(refused.status).toBe(403);
      expect((await entryOf(entry.id)).status).toBe('RESTORED');
    });
  });

  describe('a recorded expiry (AC-102)', () => {
    it('puts an incident and its entry back as they were, removes the history row of the expiry and adds none', async () => {
      const { incidentId, entry: opened } = await suspended();
      const incidentBefore = await incidentOf(incidentId);
      const historyBefore = await historyOf(incidentId);

      await recognise(opened, S.TDC_HTH_KHONG_KT);
      const ended = await entryOf(opened.id);
      expect(ended).toMatchObject({
        status: 'EXPIRED',
        expiryConfirmed: true,
      });
      expect((await incidentOf(incidentId)).status).toBe(S.TDC_HTH_KHONG_KT);

      const result = await undoExpiry(opened.id, { stamp: ended.updatedAt });

      expect(result.entry).toMatchObject({
        status: 'ACTIVE',
        expiryConfirmed: false,
        expiryDecisionNumber: null,
        expiryDecisionDate: null,
        expiryResult: null,
        expiryReason: null,
        endedAt: null,
        recordSnapshot: null,
        limitationEndsOn: opened.limitationEndsOn,
      });
      const incident = await incidentOf(incidentId);
      expect(incident.status).toBe(S.TAM_DINH_CHI);
      expect(incident.ngayGiaiQuyet).toEqual(incidentBefore.ngayGiaiQuyet);
      expect(incident.deadline).toEqual(incidentBefore.deadline);
      expect((await historyOf(incidentId)).map((row) => row.id)).toEqual(
        historyBefore.map((row) => row.id),
      );
      const rows = await scratch.db.stayEntryChange.findMany({
        where: { entryId: opened.id, kind: STAY_CHANGE_KIND.UNDO_EXPIRY },
      });
      expect(rows).toMatchObject([{ reason: REASON }]);
      expect(
        await scratch.db.auditLog.count({
          where: {
            subjectId: opened.id,
            action: STAY_AUDIT.ENTRY_EXPIRY_UNDONE,
          },
        }),
      ).toBe(1);
    });

    it('refuses after the window and once the incident has moved on', async () => {
      const first = await suspended();
      await recognise(first.entry);
      const ended = await entryOf(first.entry.id);
      expect(
        await refusal(
          undoExpiry(ended.id, {
            stamp: ended.updatedAt,
            now: later(windowDays + 1),
          }),
        ),
      ).toMatchObject({ code: STAY_ERROR.UNDO_WINDOW_PASSED });

      await scratch.db.incident.update({
        where: { id: first.incidentId },
        data: { status: S.DA_GIAI_QUYET },
      });
      expect(
        await refusal(undoExpiry(ended.id, { stamp: ended.updatedAt })),
      ).toMatchObject({
        code: STAY_ERROR.UNDO_RECORD_MOVED_ON,
        details: [{ status: S.DA_GIAI_QUYET }],
      });
      expect((await entryOf(ended.id)).status).toBe('EXPIRED');
    });

    it('undoes an entry linked to no record alone', async () => {
      const entry = await unlinked('INCIDENT');
      await commands.recogniseExpiry(
        actor(),
        both(),
        entry.id,
        {
          expectedUpdatedAt: entry.updatedAt,
          decisionNumber: '41/QĐ-HTH',
          decisionDate: '2085-12-08',
          reason: 'Khoản 2 Điều 27',
          result: S.TDC_HET_THOI_HIEU,
        },
        NOW,
      );
      const ended = await entryOf(entry.id);
      expect(ended.status).toBe('EXPIRED');

      const result = await undoExpiry(entry.id, { stamp: ended.updatedAt });

      expect(result.entry).toMatchObject({
        status: 'ACTIVE',
        expiryConfirmed: false,
        expiryDecisionNumber: null,
        endedAt: null,
      });
    });

    it('undoes an unlinked case entry and removes the discontinuation entry its expiry created', async () => {
      const entry = await unlinked('CASE');
      const recorded = await commands.recogniseExpiry(
        actor(),
        both(),
        entry.id,
        {
          expectedUpdatedAt: entry.updatedAt,
          decisionNumber: '42/QĐ-HTH',
          decisionDate: '2085-12-08',
          reason: 'Khoản 2 Điều 27',
        },
        NOW,
      );
      const continuation = recorded.continuation!;
      expect(continuation.register).toBe('DISCONTINUATION');
      const ended = await entryOf(entry.id);
      expect(ended.status).toBe('MOVED_TO_DISCONTINUATION');

      const result = await undoExpiry(entry.id, { stamp: ended.updatedAt });

      expect(result.entry).toMatchObject({ status: 'ACTIVE', endedAt: null });
      expect(
        await scratch.db.stayEntry.findUnique({
          where: { id: continuation.id },
        }),
      ).toBeNull();
      expect(
        await scratch.db.stayEntryAccused.count({
          where: { entryId: continuation.id },
        }),
      ).toBe(0);
      expect(
        await scratch.db.stayEntryAccused.count({
          where: { entryId: entry.id },
        }),
      ).toBe(1);
    });

    it('keeps everything when somebody has used the discontinuation entry since', async () => {
      const entry = await unlinked('CASE');
      const recorded = await commands.recogniseExpiry(
        actor(),
        both(),
        entry.id,
        {
          expectedUpdatedAt: entry.updatedAt,
          decisionNumber: '43/QĐ-HTH',
          decisionDate: '2085-12-08',
          reason: 'Khoản 2 Điều 27',
        },
        NOW,
      );
      const continuation = recorded.continuation!;
      await scratch.db.stayEntryReview.create({
        data: {
          entryId: continuation.id,
          reviewedOn: day('2085-12-20'),
          content: 'ok',
          period: 'MONTH',
          createdById: id.officer,
        },
      });
      const ended = await entryOf(entry.id);

      expect(
        await refusal(undoExpiry(entry.id, { stamp: ended.updatedAt })),
      ).toMatchObject({
        status: 409,
        code: STAY_ERROR.UNDO_RECORD_MOVED_ON,
      });
      expect((await entryOf(entry.id)).status).toBe('MOVED_TO_DISCONTINUATION');
      expect(
        await scratch.db.stayEntry.findUnique({
          where: { id: continuation.id },
        }),
      ).not.toBeNull();
    });
  });

  describe('an archived entry that comes back in force leaves the archive (BR-19, AC-69, L11)', () => {
    /** Archived as "Lưu trữ" leaves it, and the stamp the screen would then send. */
    const archived = (entryId: string) =>
      scratch.db.stayEntry.update({
        where: { id: entryId },
        data: { archivedAt: NOW, archivedById: id.officer },
      });
    const expectOutOfTheArchive = async (entryId: string) => {
      expect(await entryOf(entryId)).toMatchObject({
        status: 'ACTIVE',
        archivedAt: null,
        archivedById: null,
      });
      expect(
        await scratch.db.stayEntryChange.count({
          where: { entryId, kind: STAY_CHANGE_KIND.UNARCHIVE },
        }),
      ).toBe(1);
      expect(
        await scratch.db.auditLog.count({
          where: { subjectId: entryId, action: STAY_AUDIT.ENTRY_UNARCHIVED },
        }),
      ).toBe(1);
    };

    it('"Huỷ phục hồi" of an incident entry', async () => {
      const { entry } = await restoredEntry();
      const kept = await archived(entry.id);

      const result = await undoRestore(entry.id, { stamp: kept.updatedAt });

      expect(result.entry.archivedAt).toBeNull();
      await expectOutOfTheArchive(entry.id);
    });

    it('"Huỷ ghi nhận hết thời hiệu" of an entry linked to no record', async () => {
      const entry = await unlinked('INCIDENT');
      await recognise(entry);
      const kept = await archived(entry.id);

      const result = await undoExpiry(entry.id, { stamp: kept.updatedAt });

      expect(result.entry.archivedAt).toBeNull();
      await expectOutOfTheArchive(entry.id);
    });

    it('says nothing about the archive of an entry that was not in it', async () => {
      const { entry } = await restoredEntry();
      await undoRestore(entry.id, { stamp: entry.updatedAt });

      expect(
        await scratch.db.stayEntryChange.count({
          where: { entryId: entry.id, kind: STAY_CHANGE_KIND.UNARCHIVE },
        }),
      ).toBe(0);
    });
  });

  describe('an entry brought back into force takes the record as it is now (BR-34)', () => {
    it('reads the gravity and the offence day edited since, and computes the limitation again', async () => {
      const { incidentId, entry } = await restoredEntry();
      const computed = await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: { limitationMode: 'BY_OCCURRENCE', limitationEndsOn: null },
      });
      // Edited on the incident while no entry of it was in force, so nothing followed.
      await scratch.db.incident.update({
        where: { id: incidentId },
        data: { capDoToiPham: 'NGHIEM_TRONG', ngayXayRa: day('2080-01-15') },
      });

      const result = await undoRestore(entry.id, { stamp: computed.updatedAt });

      const stored = await entryOf(entry.id);
      expect(stored).toMatchObject({
        status: 'ACTIVE',
        severity: 'NGHIEM_TRONG',
        occurredOn: day('2080-01-15'),
      });
      expect(stored.limitationEndsOn?.getUTCFullYear()).toBe(2090);
      // The answer carries the entry as it was left, and the record holds the same date.
      expect(result.entry.updatedAt).toEqual(stored.updatedAt);
      expect((await incidentOf(incidentId)).ngayHetThoiHieuVV).toEqual(
        stored.limitationEndsOn,
      );
    });
  });

  describe('what the list offers (AC-102, AC-103)', () => {
    /** The row of an entry as the list judges it, for a person who holds every right and is not the administrator. */
    const judged = async (entryId: string, now: Date) => {
      const [row] = await describeStayRows(
        [await entryOf(entryId)],
        'SUSPENSION',
        both(),
        stayRowReader(
          scratch.db as never,
          () => Promise.resolve(true),
          id.officer,
        ),
        now,
      );
      return row;
    };

    it('offers "Huỷ phục hồi" inside the window, and stops offering it on the eighth day', async () => {
      const { entry } = await restoredEntry();
      expect((await judged(entry.id, later(3))).can.undoRestore).toBe(true);
      expect((await judged(entry.id, later(3))).can.undoExpiry).toBe(false);
      // Restored on 31/12: the eighth day after is 08/01 in Việt Nam.
      expect(
        (await judged(entry.id, new Date('2086-01-07T17:01:00.000Z'))).can
          .undoRestore,
      ).toBe(false);
    });

    it('stops offering it once the incident has moved on, as the command refuses it', async () => {
      const { incidentId, entry } = await restoredEntry();
      await scratch.db.incident.update({
        where: { id: incidentId },
        data: { status: S.DA_PHAN_CONG },
      });
      expect((await judged(entry.id, later(3))).can.undoRestore).toBe(false);
      expect(
        await refusal(undoRestore(entry.id, { stamp: entry.updatedAt })),
      ).toMatchObject({ code: STAY_ERROR.UNDO_RECORD_MOVED_ON });
    });

    it('offers "Huỷ ghi nhận hết thời hiệu" for a recorded expiry and not "Huỷ phục hồi"', async () => {
      const { entry } = await suspended();
      await recognise(entry, S.TDC_HTH_KHONG_KT);
      const row = await judged(entry.id, later(3));
      expect(row.can.undoExpiry).toBe(true);
      expect(row.can.undoRestore).toBe(false);
    });

    it('says nothing is to be taken back of an entry in force, and offers the administrator\x27s two operations to nobody here', async () => {
      const { entry } = await suspended();
      const row = await judged(entry.id, later(3));
      expect(row.can).toMatchObject({
        undoRestore: false,
        undoExpiry: false,
        unmerge: false,
        reconcile: false,
        purge: false,
      });
    });

    it('says the entry diverges once its incident is no longer suspended or is deleted, and not before', async () => {
      const { incidentId, entry } = await suspended();
      expect((await judged(entry.id, later(1))).divergesFromRecord).toBe(false);
      await scratch.db.incident.update({
        where: { id: incidentId },
        data: { status: S.DA_PHAN_CONG },
      });
      expect((await judged(entry.id, later(1))).divergesFromRecord).toBe(true);
      await scratch.db.incident.update({
        where: { id: incidentId },
        data: { status: S.TAM_DINH_CHI, deletedAt: new Date() },
      });
      expect((await judged(entry.id, later(1))).divergesFromRecord).toBe(true);
    });
  });

  it('writes nothing at all when the audit line cannot be written (one transaction)', async () => {
    const { incidentId, entry } = await restoredEntry();
    const incidentBefore = await incidentOf(incidentId);
    const historyBefore = await historyOf(incidentId);
    const down = {
      log: () => Promise.reject(new Error('audit down')),
    } as unknown as AuditService;
    // The door writes the audit lines: the one that fails is the door's own, as the command wires it.
    const brokenDoor = new StayRegisterService(
      down,
      new DeadlineRulesService(scratch.db as never, down, {} as never),
      new RecordDeadlineWriter(scratch.db as never, {} as never),
    );
    const broken = new StayUndoService(
      scratch.db as never,
      down,
      brokenDoor,
      new StayLimitationService(down),
    );
    await expect(
      broken.undoRestore(
        actor(),
        both(),
        entry.id,
        { expectedUpdatedAt: entry.updatedAt, reason: REASON },
        later(1),
      ),
    ).rejects.toThrow('audit down');
    expect((await entryOf(entry.id)).status).toBe('RESTORED');
    expect(await incidentOf(incidentId)).toEqual(incidentBefore);
    expect(await historyOf(incidentId)).toHaveLength(historyBefore.length);
  });
});
