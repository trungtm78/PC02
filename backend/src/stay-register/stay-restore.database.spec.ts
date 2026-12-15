import { randomUUID } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import { IncidentStatus, type Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  dropOwnDeadlineRules,
  openScratchDatabase,
  ownActiveDeadlineRules,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import { StayEntryCommandService } from './stay-entry-command.service';
import type { StayListItem } from './stay-entry-query.service';
import { describeStayRows, stayRowReader } from './stay-list-rows';
import { STAY_ERROR } from './stay-register.codes';
import {
  StayRegisterService,
  type SuspendIncidentInput,
} from './stay-register.service';

/**
 * "Phục hồi" from the register (L5, S-06; BR-05, BR-30; AC-32, AC-37, AC-40; V-01 → V-02 → V-03), ON REAL POSTGRESQL:
 * the command of the route `POST /stay-register/entries/:id/restore` over the one door of the register.
 *
 * Expected values come from the SPEC, not from running the code:
 *   the incident goes back to the status it had before (Đang xác minh, Đã phân công), through the marker Phục hồi nguồn
 *   tin one millisecond earlier; its deadline is the decision day plus 30 days (05/12 → 04/01); the entry is "Đã phục
 *   hồi"; a second suspension opens "Lần thứ 2" and leaves the first entry as it was;
 *   the entry the person acted on is compared: a stale one is refused "Bản ghi đã thay đổi" and nothing moves;
 *   a restored entry keeps every cell but the note (AC-40);
 *   only an entry linked to an incident is restored here; the person must reach the entry for `restore` AND be able to
 *   change the incident ("restore + sửa được hồ sơ gốc", section 2).
 *
 * The suite owns the counter of the year 2093 of the suspension register (every decision date is in 2093, the clock is
 * the last day of that year) and the rows it makes (tagged).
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
const TAG_PREFIX = 'stay-restore-';
const OWN_YEAR = 2093;
/** The clock of every command: 10:00 on 31 Dec 2093 in Việt Nam. */
const NOW = new Date('2093-12-31T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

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

run('Restoring an incident entry from the register on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let door: StayRegisterService;
  let commands: StayEntryCommandService;
  const tag = `${TAG_PREFIX}${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;

  const actor = () => ({
    id: id.officer,
    ipAddress: '10.0.0.8',
    userAgent: 'jest',
  });
  /** Reads and changes teams A and B (the lists of a scope not enforced). */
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

  /** An incident of this suite held by team A, received on 01/02/2093. */
  const make = async (
    over: Partial<Prisma.IncidentUncheckedCreateInput> = {},
  ) => {
    n += 1;
    return (
      await scratch.db.incident.create({
        data: {
          code: `${tag}-${n}`,
          name: `${tag} incident ${n}`,
          description: `${tag} what happened ${n}`,
          status: S.DANG_XAC_MINH,
          assignedTeamId: id.A,
          crimeChinhId: id.crime,
          ngayTiepNhanNguonTin: day('2093-02-01'),
          ...over,
        },
      })
    ).id;
  };

  const suspend = (
    incidentId: string,
    over: Partial<SuspendIncidentInput> = {},
  ) =>
    scratch.db.$transaction((tx) =>
      door.suspendIncident(
        tx,
        {
          incidentId,
          decisionNumber: `${tag}/QĐ-TĐC-${n}`,
          decisionDate: day('2093-03-10'),
          reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'],
          legalBasisClause: 'Điểm a khoản 1 Điều 148',
          ...over,
        },
        actor(),
        NOW,
      ),
    );

  const DECISION = {
    restoreDecisionNumber: '12/QĐ-PH',
    restoreDecisionDate: '2093-12-05',
    restoreBasis: 'Đã bắt được đối tượng',
    restoreResult: 'DANG_XAC_MINH' as const,
  };

  const restore = (
    entryId: string,
    expectedUpdatedAt: Date | string,
    over: Record<string, unknown> = {},
    scope: DataScope | null = both(),
  ) =>
    commands.restore(
      actor(),
      scope,
      entryId,
      {
        expectedUpdatedAt: new Date(expectedUpdatedAt).toISOString(),
        ...DECISION,
        ...over,
      },
      NOW,
    );

  const incidentOf = (incidentId: string) =>
    scratch.db.incident.findUniqueOrThrow({ where: { id: incidentId } });
  const entryOf = (entryId: string) =>
    scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });
  const historyOf = (incidentId: string) =>
    scratch.db.incidentStatusHistory.findMany({
      where: { incidentId },
      orderBy: { createdAt: 'asc' },
    });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    const role = await db.role.create({ data: { name: `${tag}-officer` } });
    // The read policy of the registers asks the right to read the register and the record linked to the entry.
    for (const [action, subject] of [
      ['read', 'SuspensionEntry'],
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
    for (const who of ['officer', 'investigator']) {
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
          articleNo: 997,
          chapter: 'XIV',
        },
      })
    ).id;
    // The deadline after a restoration is the versioned rule's (BR-30): 30 days, the suite's own active version.
    await ownActiveDeadlineRules(scratch, tag, { THOI_HAN_PHUC_HOI: 30 });
    const audit = new AuditService(db as never);
    door = new StayRegisterService(
      audit,
      new DeadlineRulesService(db as never, audit, {} as never),
      new RecordDeadlineWriter(db as never, {} as never),
    );
    commands = new StayEntryCommandService(db as never, audit, undefined, door);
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
            { userId: id.officer },
            { subjectId: { in: [...mine, ...entries] } },
          ],
        },
      });
      await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
      await db.case.deleteMany({ where: { name: { startsWith: tag } } });
      await dropOwnDeadlineRules(scratch, tag);
      await db.incidentStatusHistory.deleteMany({
        where: { incidentId: { in: mine } },
      });
      await db.incident.deleteMany({ where: { id: { in: mine } } });
      await db.userTeam.deleteMany({
        where: { user: { username: { startsWith: tag } } },
      });
      await db.crime.deleteMany({ where: { code: { startsWith: tag } } });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      await pg.query(
        `DELETE FROM stay_code_counters WHERE register = 'SUSPENSION' AND year = $1`,
        [OWN_YEAR],
      );
    } finally {
      await scratch.close();
    }
  });

  it('V-01 → V-02 → V-03: back to Đang xác minh through the marker, deadline +30 days, entry restored; a second suspension is "Lần thứ 2"', async () => {
    const incidentId = await make();
    const { entry: opened } = await suspend(incidentId); // V-01
    expect(opened).toMatchObject({
      status: 'ACTIVE',
      previousStatus: S.DANG_XAC_MINH,
    });
    const historyBefore = (await historyOf(incidentId)).length;

    const result = await restore(opened.id, opened.updatedAt, {
      requestKey: `${tag}-k1`,
    }); // V-02
    expect(result).toMatchObject({
      status: S.DANG_XAC_MINH,
      applied: true,
      incident: {
        id: incidentId,
        code: expect.stringMatching(new RegExp(`^${tag}-`)) as string,
      },
    });
    const incident = await incidentOf(incidentId);
    expect(incident.status).toBe(S.DANG_XAC_MINH);
    expect(ngayVN(incident.deadline!)).toBe('2094-01-04');
    expect(incident).toMatchObject({
      soQuyetDinhPhucHoiVV: '12/QĐ-PH',
      ketQuaPhucHoiVuViec: 'DANG_XAC_MINH',
    });
    const restored = await entryOf(opened.id);
    expect(restored).toMatchObject({
      status: 'RESTORED',
      restoreDecisionNumber: '12/QĐ-PH',
      restoreDecisionDate: day('2093-12-05'),
      restoreBasis: 'Đã bắt được đối tượng',
    });
    const added = (await historyOf(incidentId)).slice(historyBefore);
    expect(added.map((row) => [row.fromStatus, row.toStatus])).toEqual([
      [S.TAM_DINH_CHI, S.PHUC_HOI_NGUON_TIN],
      [S.PHUC_HOI_NGUON_TIN, S.DANG_XAC_MINH],
    ]);
    expect(added[1].createdAt.getTime() - added[0].createdAt.getTime()).toBe(1);

    const { entry: second } = await suspend(incidentId); // V-03
    expect(second.id).not.toBe(opened.id);
    expect(second.sequenceNo).toBe(2);
    expect(await entryOf(opened.id)).toEqual(restored);
  });

  it('sends back to Đã phân công an incident suspended from Đã phân công (AC-32)', async () => {
    const incidentId = await make({
      status: S.DA_PHAN_CONG,
      investigatorId: id.investigator,
    });
    const { entry } = await suspend(incidentId);
    const result = await restore(entry.id, entry.updatedAt);
    expect(result.status).toBe(S.DA_PHAN_CONG);
    expect(await incidentOf(incidentId)).toMatchObject({
      status: S.DA_PHAN_CONG,
      investigatorId: id.investigator,
    });
  });

  it('refuses an entry changed since the person read it with "Bản ghi đã thay đổi", and moves nothing (E-08)', async () => {
    const incidentId = await make();
    const { entry } = await suspend(incidentId);
    const stale = new Date(entry.updatedAt.getTime() - 1000);
    const refused = await refusal(restore(entry.id, stale));
    expect(refused).toMatchObject({
      status: 409,
      code: STAY_ERROR.ENTRY_CHANGED,
    });
    expect((await incidentOf(incidentId)).status).toBe(S.TAM_DINH_CHI);
    expect((await entryOf(entry.id)).status).toBe('ACTIVE');
  });

  it('a second restoration of the same entry is refused and writes nothing (two people, AC-37)', async () => {
    const incidentId = await make();
    const { entry } = await suspend(incidentId);
    await restore(entry.id, entry.updatedAt, {
      restoreDecisionNumber: '21/QĐ-PH',
    });
    const historyAfter = (await historyOf(incidentId)).length;
    const refused = await refusal(
      restore(entry.id, entry.updatedAt, { restoreDecisionNumber: '22/QĐ-PH' }),
    );
    expect(refused).toMatchObject({
      status: 409,
      code: STAY_ERROR.ENTRY_CHANGED,
    });
    expect((await entryOf(entry.id)).restoreDecisionNumber).toBe('21/QĐ-PH');
    expect(await historyOf(incidentId)).toHaveLength(historyAfter);
  });

  it('names the missing cells and a restoration dated before the suspension next to their cell (AC-37)', async () => {
    const incidentId = await make();
    const { entry } = await suspend(incidentId);
    const missing = await refusal(
      restore(entry.id, entry.updatedAt, {
        restoreDecisionNumber: ' ',
        restoreDecisionDate: undefined,
        restoreBasis: '',
      }),
    );
    expect(missing).toMatchObject({
      status: 400,
      code: STAY_ERROR.REQUIRED_FIELD_MISSING,
    });
    expect(missing.details?.map((d) => d.field)).toEqual([
      'restoreDecisionNumber',
      'restoreDecisionDate',
      'restoreBasis',
    ]);
    const early = await refusal(
      restore(entry.id, entry.updatedAt, { restoreDecisionDate: '2093-03-09' }),
    );
    expect(early).toMatchObject({
      code: STAY_ERROR.RESTORE_DATE_BEFORE_DECISION,
      details: [{ field: 'restoreDecisionDate' }],
    });
    // The day of the suspension decision itself is accepted.
    await expect(
      restore(entry.id, entry.updatedAt, { restoreDecisionDate: '2093-03-10' }),
    ).resolves.toMatchObject({ applied: true });
  });

  // SPEC L5, E-07: the screen names the status the record is in, so the refusal carries it.
  it('refuses a record that is no longer suspended with the status it is in, and writes nothing', async () => {
    const incidentId = await make();
    const { entry } = await suspend(incidentId);
    await scratch.db.incident.update({
      where: { id: incidentId },
      data: { status: S.DA_GIAI_QUYET },
    });

    expect(await refusal(restore(entry.id, entry.updatedAt))).toEqual({
      status: 409,
      code: STAY_ERROR.RECORD_STATUS_NOT_ALLOWED,
      details: [{ status: S.DA_GIAI_QUYET, target: S.PHUC_HOI_NGUON_TIN }],
    });
    expect((await incidentOf(incidentId)).status).toBe(S.DA_GIAI_QUYET);
    expect((await entryOf(entry.id)).status).toBe('ACTIVE');
  });

  describe('a restored entry keeps every cell but the note (AC-40, BR-05)', () => {
    let entryId: string;
    beforeAll(async () => {
      const incidentId = await make();
      const { entry } = await suspend(incidentId);
      await restore(entry.id, entry.updatedAt);
      entryId = entry.id;
    });

    it('refuses an edit of any other cell, naming it, and changes nothing', async () => {
      const before = await entryOf(entryId);
      const refused = await refusal(
        commands.update(
          actor(),
          both(),
          entryId,
          {
            expectedUpdatedAt: before.updatedAt,
            decisionNumber: '99/QĐ-TĐC',
            content: 'another content',
            note: 'with a note',
          },
          NOW,
        ),
      );
      expect(refused).toMatchObject({
        status: 409,
        code: STAY_ERROR.ENTRY_RESTORED_NOTE_ONLY,
        details: [{ field: 'content' }, { field: 'decisionNumber' }],
      });
      expect(await entryOf(entryId)).toEqual(before);
    });

    it('saves the note, and a cell sent unchanged is no change', async () => {
      const before = await entryOf(entryId);
      const saved = await commands.update(
        actor(),
        both(),
        entryId,
        {
          expectedUpdatedAt: before.updatedAt,
          decisionNumber: before.decisionNumber,
          note: 'đã lưu hồ sơ giấy tại kho',
        },
        NOW,
      );
      expect(saved).toMatchObject({
        status: 'RESTORED',
        note: 'đã lưu hồ sơ giấy tại kho',
        decisionNumber: before.decisionNumber,
      });
      const changes = await scratch.db.stayEntryChange.findMany({
        where: { entryId, kind: 'UPDATE' },
      });
      expect(changes.map((c) => c.field)).toEqual(['note']);
    });
  });

  it('judges the right to change the incident on the locked row: an assignment committed just before the lock refuses it', async () => {
    const incidentId = await make();
    const { entry } = await suspend(incidentId);
    // Another person moves the incident out of reach after the command read it and before the door locks it.
    const spy = jest
      .spyOn(door, 'restoreIncident')
      .mockImplementationOnce(async (...args) => {
        await scratch.db.incident.update({
          where: { id: incidentId },
          data: { assignedTeamId: id.B },
        });
        // The once-only replacement is spent: this is the door itself.
        return door.restoreIncident(...args);
      });

    await expect(
      restore(entry.id, entry.updatedAt, {}, changesA()),
    ).rejects.toThrow(ForbiddenException);

    spy.mockRestore();
    expect((await incidentOf(incidentId)).status).toBe(S.TAM_DINH_CHI);
    expect((await entryOf(entry.id)).status).toBe('ACTIVE');
    expect(
      (await historyOf(incidentId)).filter(
        (row) => row.toStatus === S.PHUC_HOI_NGUON_TIN,
      ),
    ).toHaveLength(0);
  });

  it('restores here only an entry linked to an incident', async () => {
    n += 1;
    const unattached = await scratch.db.stayEntry.create({
      data: {
        code: `${tag}-manual-${n}`,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        source: 'MANUAL',
        crimeId: id.crime,
        content: `${tag} typed by hand`,
        decisionNumber: `${n}/${tag}`,
        decisionDate: day('2093-03-10'),
        assignedTeamId: id.A,
      },
    });
    const refused = await refusal(restore(unattached.id, unattached.updatedAt));
    expect(refused).toMatchObject({
      status: 409,
      code: STAY_ERROR.RESTORE_RECORD_UNSUPPORTED,
      details: [{ recordKind: 'INCIDENT', linked: false }],
    });
    expect((await entryOf(unattached.id)).status).toBe('ACTIVE');
  });

  it('an entry outside the reach of restore is "not found"; an incident the person may not change is refused (403)', async () => {
    const incidentId = await make({ assignedTeamId: id.B });
    const { entry } = await suspend(incidentId, { assignedTeamId: id.A });
    expect(entry.assignedTeamId).toBe(id.A);

    const nowhere: DataScope = {
      teamIds: [id.A, id.B],
      userIds: [],
      writableTeamIds: [],
      writableUserIds: [],
    };
    expect(
      await refusal(restore(entry.id, entry.updatedAt, {}, nowhere)),
    ).toMatchObject({
      status: 404,
      code: STAY_ERROR.ENTRY_NOT_FOUND,
    });
    expect(
      (await refusal(restore(entry.id, entry.updatedAt, {}, changesA())))
        .status,
    ).toBe(403);
    expect((await incidentOf(incidentId)).status).toBe(S.TAM_DINH_CHI);
    expect((await entryOf(entry.id)).status).toBe('ACTIVE');
  });

  describe('fix round 1', () => {
    it('a confirmation sent again with the same key and the old stamp gives the restoration back, writing nothing (I-1)', async () => {
      const incidentId = await make();
      const { entry } = await suspend(incidentId);
      const key = `${tag}-again`;
      const first = await restore(entry.id, entry.updatedAt, {
        requestKey: key,
      });
      expect(first.applied).toBe(true);
      const history = (await historyOf(incidentId)).length;
      const after = await entryOf(entry.id);
      const again = await restore(entry.id, entry.updatedAt, {
        requestKey: key,
      });
      expect(again).toMatchObject({
        applied: false,
        status: S.DANG_XAC_MINH,
        entry: { id: entry.id, status: 'RESTORED' },
        incident: { id: incidentId },
      });
      expect(await historyOf(incidentId)).toHaveLength(history);
      expect(await entryOf(entry.id)).toEqual(after);
      // Another key with the old stamp is still told the entry changed.
      expect(
        await refusal(
          restore(entry.id, entry.updatedAt, { requestKey: `${tag}-other` }),
        ),
      ).toMatchObject({ status: 409, code: STAY_ERROR.ENTRY_CHANGED });
    });

    it('saving the note of a restored entry keeps its limitation and flags as they ended (I-2, BR-34)', async () => {
      const incidentId = await make({
        capDoToiPham: 'NGHIEM_TRONG',
        ngayXayRa: day('2093-01-15'),
      });
      const { entry } = await suspend(incidentId);
      expect(entry.limitationEndsOn).not.toBeNull();
      await restore(entry.id, entry.updatedAt);
      // As a legacy entry ends: no limitation, flags that a recompute would change.
      const ended = await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: {
          limitationEndsOn: null,
          missingInfo: true,
          missingDecision: true,
          officerUnassigned: false,
        },
      });
      const saved = await commands.update(
        actor(),
        both(),
        entry.id,
        { expectedUpdatedAt: ended.updatedAt, note: 'ghi chú sau phục hồi' },
        NOW,
      );
      expect(saved).toMatchObject({
        note: 'ghi chú sau phục hồi',
        limitationEndsOn: null,
        limitationMode: ended.limitationMode,
        missingInfo: true,
        missingDecision: true,
        officerUnassigned: false,
      });
      const changes = await scratch.db.stayEntryChange.findMany({
        where: { entryId: entry.id, kind: 'UPDATE' },
      });
      expect(changes.map((c) => c.field)).toEqual(['note']);
    });

    it('filling a missing cell of an ended entry that may still be edited clears its flag, its limitation staying as it was', async () => {
      const incidentId = await make({
        capDoToiPham: 'NGHIEM_TRONG',
        ngayXayRa: day('2093-01-15'),
      });
      const { entry } = await suspend(incidentId);
      // As a legacy entry ends by expiry: no limitation, no custody officer, flagged so.
      const ended = await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: {
          status: 'EXPIRED',
          limitationEndsOn: null,
          officerUnassigned: true,
          custodyOfficerId: null,
        },
      });
      const saved = await commands.update(
        actor(),
        both(),
        entry.id,
        { expectedUpdatedAt: ended.updatedAt, custodyOfficerId: id.officer },
        NOW,
      );
      expect(saved).toMatchObject({
        officerUnassigned: false,
        limitationEndsOn: null,
        limitationMode: ended.limitationMode,
      });
    });

    it('an entry linked to a case is not restored here (M-1)', async () => {
      n += 1;
      const record = await scratch.db.case.create({
        data: {
          name: `${tag} case ${n}`,
          createdById: id.officer,
          assignedTeamId: id.A,
          caseProvenance: 'DIRECT_DISCOVERY',
          status: 'TAM_DINH_CHI',
        },
      });
      const linked = await scratch.db.stayEntry.create({
        data: {
          code: `${tag}-case-${n}`,
          register: 'SUSPENSION',
          recordKind: 'CASE',
          source: 'FROM_CASE',
          caseId: record.id,
          everLinked: true,
          decisionNumber: `${n}/${tag}`,
          decisionDate: day('2093-03-10'),
          assignedTeamId: id.A,
        },
      });
      expect(await refusal(restore(linked.id, linked.updatedAt))).toMatchObject(
        {
          status: 409,
          code: STAY_ERROR.RESTORE_RECORD_UNSUPPORTED,
          details: [{ recordKind: 'CASE', linked: true }],
        },
      );
      expect((await entryOf(linked.id)).status).toBe('ACTIVE');
    });

    it('a restoration decision number over 50 characters is refused next to its cell (M-2)', async () => {
      const incidentId = await make();
      const { entry } = await suspend(incidentId);
      expect(
        await refusal(
          restore(entry.id, entry.updatedAt, {
            restoreDecisionNumber: 'x'.repeat(51),
          }),
        ),
      ).toMatchObject({
        status: 400,
        code: STAY_ERROR.DECISION_NUMBER_TOO_LONG,
        details: [{ field: 'restoreDecisionNumber' }],
      });
      // Fifty characters (spaces around them do not count) are accepted.
      await expect(
        restore(entry.id, entry.updatedAt, {
          restoreDecisionNumber: ` ${'x'.repeat(50)} `,
        }),
      ).resolves.toMatchObject({ applied: true });
    });

    it('two confirmations at the same moment: one wins, the other is told the ENTRY changed (M-5, SDC-04-07)', async () => {
      const incidentId = await make();
      const { entry } = await suspend(incidentId);
      const outcomes = await Promise.allSettled([
        restore(entry.id, entry.updatedAt, {
          restoreDecisionNumber: '21/QĐ-PH',
        }),
        restore(entry.id, entry.updatedAt, {
          restoreDecisionNumber: '22/QĐ-PH',
        }),
      ]);
      const lost = outcomes.filter(
        (o): o is PromiseRejectedResult => o.status === 'rejected',
      );
      expect(lost).toHaveLength(1);
      const reason = lost[0].reason as { getResponse(): { code: string } };
      expect(reason.getResponse().code).toBe(STAY_ERROR.ENTRY_CHANGED);
      const added = (await historyOf(incidentId)).filter(
        (row) => row.toStatus === S.PHUC_HOI_NGUON_TIN,
      );
      expect(added).toHaveLength(1);
    });
  });

  describe('the list offers a restore exactly when the command accepts it', () => {
    /** What the row of the entry says to a person who holds every permission of the register and of incidents. */
    const offered = async (entryId: string, scope: DataScope) => {
      const rows = await scratch.db.stayEntry.findMany({
        where: { id: entryId },
      });
      const [row] = await describeStayRows(
        rows as unknown as StayListItem[],
        'SUSPENSION',
        scope,
        stayRowReader(scratch.db as never, () => Promise.resolve(true)),
        NOW,
      );
      return row.can.restore;
    };

    it('custody team A, incident moved to team B: neither offered nor accepted for who changes team A only', async () => {
      const incidentId = await make();
      const { entry } = await suspend(incidentId);
      await scratch.db.incident.update({
        where: { id: incidentId },
        data: { assignedTeamId: id.B },
      });

      expect(await offered(entry.id, changesA())).toBe(false);
      await expect(
        restore(entry.id, entry.updatedAt, {}, changesA()),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(await offered(entry.id, both())).toBe(true);
      await expect(restore(entry.id, entry.updatedAt)).resolves.toMatchObject({
        applied: true,
      });
      // Restored: offered no more.
      expect(await offered(entry.id, both())).toBe(false);
    });

    it.each([
      ['a date that is past', { limitationEndsOn: day('2093-06-01') }],
      [
        'no date, and the rule of its own values ran out',
        {
          limitationEndsOn: null,
          severity: 'IT_NGHIEM_TRONG' as const,
          occurredOn: day('2000-01-01'),
        },
      ],
    ])(
      'the limitation ran out (%s): neither offered nor accepted',
      async (_name, data) => {
        const incidentId = await make();
        const { entry } = await suspend(incidentId);
        const stored = await scratch.db.stayEntry.update({
          where: { id: entry.id },
          data,
        });

        expect(await offered(entry.id, both())).toBe(false);
        expect(
          await refusal(restore(entry.id, stored.updatedAt)),
        ).toMatchObject({
          status: 409,
          code: STAY_ERROR.RESTORE_LIMITATION_EXPIRED,
        });
      },
    );
  });
});
