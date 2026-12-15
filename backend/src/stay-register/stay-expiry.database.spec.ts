import { randomUUID } from 'node:crypto';
import { IncidentStatus, type Prisma, type StayEntry } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import type { StayCaseActionService } from './stay-case-action.service';
import { StayEntryCommandService } from './stay-entry-command.service';
import { STAY_ERROR } from './stay-register.codes';
import { StayRegisterService } from './stay-register.service';

/**
 * "Ghi nhận hết thời hiệu" (L6, S-11; BR-12, BR-18, BR-35; AC-41, AC-42, AC-43, AC-90), ON REAL POSTGRESQL: the command of
 * the route `POST /stay-register/entries/:id/recognise-expiry` over the one door of the register, branch by branch.
 *
 * Expected values come from the SPEC, not from running the code:
 *   only an entry whose limitation has run out (the level "Đã hết thời hiệu"), or whose limitation cannot be computed and
 *   a reason is given, is recorded; one still running is refused with its last day and nothing is written;
 *   an incident goes to the expiry status chosen and its entry is EXPIRED, with the decision (number, date, result,
 *   reason) and the record as it was before (for the undo, BR-35);
 *   a case under legal actions is only handed a draft `REVIEW_EXPIRY`: neither the entry nor the case changes;
 *   a case not under them is recorded and discontinued in one transaction: the suspension entry MOVED_TO_DISCONTINUATION,
 *   a discontinuation entry continues it, the case is Đình chỉ;
 *   an entry linked to no record changes alone: an incident entry EXPIRED, a case entry moved to the discontinuation
 *   register with an unlinked entry that continues it, the two joined both ways.
 *
 * The suite owns the counters of the year 2084 and the rows it makes (tagged).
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
const TAG_PREFIX = 'stay-expiry-';
const OWN_YEAR = 2084;
/** The clock of every command: 10:00 on 31 Dec 2084 in Việt Nam. */
const NOW = new Date('2084-12-31T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const isoDay = (value: Date | null) =>
  value?.toISOString().slice(0, 10) ?? null;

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

run('Recording the expiry of the limitation on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let door: StayRegisterService;
  let commands: StayEntryCommandService;
  const draft = jest.fn();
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

  const DECISION = {
    decisionNumber: '  40/QĐ-HTH  ',
    decisionDate: '2084-08-08',
    reason: '  Khoản 2 Điều 27  ',
  };

  const recognise = (
    entry: StayEntry,
    over: Record<string, unknown> = {},
    scope: DataScope | null = both(),
  ) =>
    commands.recogniseExpiry(
      actor(),
      scope,
      entry.id,
      { expectedUpdatedAt: entry.updatedAt, ...DECISION, ...over },
      NOW,
    );

  const entryOf = (entryId: string) =>
    scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });
  const incidentOf = (incidentId: string) =>
    scratch.db.incident.findUniqueOrThrow({ where: { id: incidentId } });
  const caseOf = (caseId: string) =>
    scratch.db.case.findUniqueOrThrow({ where: { id: caseId } });

  /** Sets the limitation of an entry by hand, so that the test says what the level is. */
  const limitedTo = async (entry: StayEntry, endsOn: string | null) =>
    scratch.db.stayEntry.update({
      where: { id: entry.id },
      data:
        endsOn === null
          ? {
              limitationMode: 'BY_OCCURRENCE',
              limitationEndsOn: null,
              severity: null,
              occurredOn: null,
            }
          : { limitationMode: 'MANUAL', limitationEndsOn: day(endsOn) },
    });
  const RUN_OUT = '2084-06-01';
  const RUNNING = '2090-01-01';

  /** An incident of this suite held by team A, received on 01/02/2084, suspended: its ACTIVE entry. */
  const suspendedIncident = async (limit: string | null = RUN_OUT) => {
    n += 1;
    const incident = await scratch.db.incident.create({
      data: {
        code: `${tag}-I${n}`,
        name: `${tag} incident ${n}`,
        description: `${tag} what happened ${n}`,
        status: S.DANG_XAC_MINH,
        assignedTeamId: id.A,
        crimeChinhId: id.crime,
        ngayTiepNhanNguonTin: day('2084-02-01'),
      },
    });
    const { entry } = await scratch.db.$transaction((tx) =>
      door.suspendIncident(
        tx,
        {
          incidentId: incident.id,
          decisionNumber: `${tag}/QĐ-TĐC-${n}`,
          decisionDate: day('2084-03-10'),
          reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'],
          legalBasisClause: 'Điểm a khoản 1 Điều 148',
        },
        actor(),
        NOW,
      ),
    );
    return { incident, entry: await limitedTo(entry, limit) };
  };

  /** A case of this suite held by team A, suspended: its ACTIVE suspension entry. */
  const suspendedCase = async (
    limit: string | null = RUN_OUT,
    over: Partial<Prisma.CaseUncheckedCreateInput> = {},
  ) => {
    n += 1;
    const made = await scratch.db.case.create({
      data: {
        name: `${tag} case ${n}`,
        moTaChiTiet: `${tag} what happened ${n}`,
        assignedTeamId: id.A,
        createdById: id.officer,
        investigatorId: id.investigator,
        caseProvenance: 'DIRECT_DISCOVERY',
        status: 'DANG_DIEU_TRA',
        investigationPhase: 'INITIAL',
        crimeChinhId: id.crime,
        soQuyetDinhKhoiTo: '5/QĐ-KTVA',
        ngayKhoiTo: day('2084-01-15'),
        receiveDate: day('2084-01-10'),
        ngayXayRa: day('2084-01-02'),
        capDoToiPham: 'NGHIEM_TRONG',
        ...over,
      },
    });
    const { entry } = await scratch.db.$transaction((tx) =>
      door.openForCase(
        tx,
        {
          register: 'SUSPENSION',
          caseRecord: made,
          decision: {
            number: `${tag}/QĐ-TĐC-${n}`,
            date: day('2084-03-10'),
            reasonCodes: ['CHUA_XAC_DINH_BI_CAN'],
            legalBasisClause: 'Điểm a khoản 1 Điều 229',
            legalBasisContent: 'Chưa xác định được bị can',
          },
        },
        actor(),
        NOW,
      ),
    );
    const held = await scratch.db.case.update({
      where: { id: made.id },
      data: { status: 'TAM_DINH_CHI', investigationPhase: null },
    });
    return { record: held, entry: await limitedTo(entry, limit) };
  };

  /** An entry linked to no record, in the suspension register. */
  const unlinked = async (
    recordKind: 'INCIDENT' | 'CASE',
    limit: string | null = RUN_OUT,
  ) => {
    n += 1;
    const entry = await scratch.db.stayEntry.create({
      data: {
        code: `${tag}-U${n}`,
        register: 'SUSPENSION',
        recordKind,
        source: 'MANUAL',
        decisionNumber: `${tag}/QĐ-${n}`,
        decisionDate: day('2084-03-10'),
        receivedOn: day('2084-02-01'),
        assignedTeamId: id.A,
        createdById: id.officer,
      },
    });
    await scratch.db.stayEntryAccused.create({
      data: { entryId: entry.id, fullName: `${tag} accused`, position: 0 },
    });
    return limitedTo(entry, limit);
  };

  const footprintOfIncident = async (incidentId: string, entryId: string) => ({
    incident: await incidentOf(incidentId),
    entry: await entryOf(entryId),
    history: await scratch.db.incidentStatusHistory.count({
      where: { incidentId },
    }),
    changes: await scratch.db.stayEntryChange.count({ where: { entryId } }),
    audits: await scratch.db.auditLog.count({ where: { userId: id.officer } }),
  });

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
          articleNo: 996,
          chapter: 'XIV',
        },
      })
    ).id;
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
      { draft } as unknown as StayCaseActionService,
    );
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
      // An entry that continues another goes first: the link is Restrict, checked row by row.
      await db.stayEntry.deleteMany({
        where: { id: { in: entries }, previousEntryId: { not: null } },
      });
      await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
      await db.caseStatusHistory.deleteMany({
        where: { caseId: { in: cases } },
      });
      await db.case.deleteMany({ where: { id: { in: cases } } });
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

  beforeEach(() => draft.mockReset());

  describe('an incident (L6.3, AC-42)', () => {
    it.each([[S.TDC_HET_THOI_HIEU], [S.TDC_HTH_KHONG_KT]])(
      'goes to %s and its entry is EXPIRED with the decision and the record as it was',
      async (status) => {
        const { incident, entry } = await suspendedIncident();
        const historyBefore = await scratch.db.incidentStatusHistory.count({
          where: { incidentId: incident.id },
        });

        const result = await recognise(entry, { result: status });

        expect(result).toMatchObject({
          outcome: 'RECORDED',
          recordStatus: status,
          applied: true,
          continuation: null,
        });
        expect((await incidentOf(incident.id)).status).toBe(status);
        expect(await entryOf(entry.id)).toMatchObject({
          status: 'EXPIRED',
          expiryConfirmed: true,
          expiryDecisionNumber: '40/QĐ-HTH',
          expiryResult: status,
          expiryReason: 'Khoản 2 Điều 27',
          recordSnapshot: expect.objectContaining({
            action: 'RECORD_EXPIRY',
            recordKind: 'INCIDENT',
            status: S.TAM_DINH_CHI,
            recordedAs: status,
          }) as unknown,
        });
        expect(isoDay((await entryOf(entry.id)).expiryDecisionDate)).toBe(
          '2084-08-08',
        );
        expect(
          (
            await scratch.db.incidentStatusHistory.findMany({
              where: { incidentId: incident.id },
              orderBy: { createdAt: 'asc' },
            })
          )
            .slice(historyBefore)
            .map((row) => [row.fromStatus, row.toStatus]),
        ).toEqual([[S.TAM_DINH_CHI, status]]);
        // One line of the history, and it says why (the history tab shows the reason of a line).
        expect(
          await scratch.db.stayEntryChange.findMany({
            where: { entryId: entry.id, kind: 'RECORD_EXPIRY' },
          }),
        ).toMatchObject([{ reason: 'Khoản 2 Điều 27' }]);
        // Metadata only (BR-24): which entry of which incident, never the numbers or the words of the register.
        expect(
          await scratch.db.auditLog.findMany({
            where: {
              subjectId: entry.id,
              action: 'STAY_ENTRY_EXPIRY_RECORDED',
            },
          }),
        ).toEqual([
          expect.objectContaining({
            userId: id.officer,
            metadata: expect.objectContaining({
              incidentId: incident.id,
            }) as unknown,
          }),
        ]);
      },
    );

    it('is refused with the last day of the limitation while it is still running, and nothing is written (AC-41)', async () => {
      const { incident, entry } = await suspendedIncident(RUNNING);
      const before = await footprintOfIncident(incident.id, entry.id);

      expect(
        await refusal(recognise(entry, { result: S.TDC_HET_THOI_HIEU })),
      ).toEqual({
        status: 409,
        code: STAY_ERROR.EXPIRY_NOT_REACHED,
        details: [{ limitationEndsOn: RUNNING }],
      });
      expect(await footprintOfIncident(incident.id, entry.id)).toEqual(before);
    });

    it('an entry whose limitation cannot be computed needs a reason (BR-12)', async () => {
      const { incident, entry } = await suspendedIncident(null);
      const before = await footprintOfIncident(incident.id, entry.id);

      expect(
        await refusal(
          recognise(entry, { result: S.TDC_HET_THOI_HIEU, reason: '   ' }),
        ),
      ).toMatchObject({
        code: STAY_ERROR.REQUIRED_FIELD_MISSING,
        details: [{ field: 'expiryReason' }],
      });
      expect(await footprintOfIncident(incident.id, entry.id)).toEqual(before);

      await recognise(entry, { result: S.TDC_HET_THOI_HIEU });
      expect((await incidentOf(incident.id)).status).toBe(S.TDC_HET_THOI_HIEU);
    });

    it.each([
      ['no number', { decisionNumber: '  ' }, 'expiryDecisionNumber'],
      ['no date', { decisionDate: null }, 'expiryDecisionDate'],
      ['no result', { result: null }, 'expiryResult'],
    ])(
      'refuses %s, naming the cell, and writes nothing',
      async (_, over, field) => {
        const { incident, entry } = await suspendedIncident();
        const before = await footprintOfIncident(incident.id, entry.id);

        expect(
          await refusal(
            recognise(entry, { result: S.TDC_HET_THOI_HIEU, ...over }),
          ),
        ).toMatchObject({
          code: STAY_ERROR.REQUIRED_FIELD_MISSING,
          details: [{ field }],
        });
        expect(await footprintOfIncident(incident.id, entry.id)).toEqual(
          before,
        );
      },
    );

    it('refuses a result that is not an expiry status, and a day after today or before the suspension (BR-12)', async () => {
      const { incident, entry } = await suspendedIncident();
      const before = await footprintOfIncident(incident.id, entry.id);

      expect(
        (await refusal(recognise(entry, { result: S.DANG_XAC_MINH }))).status,
      ).toBeGreaterThanOrEqual(400);
      expect(
        await refusal(
          recognise(entry, {
            result: S.TDC_HET_THOI_HIEU,
            decisionDate: '2085-01-01',
          }),
        ),
      ).toMatchObject({
        code: STAY_ERROR.DECISION_DATE_IN_FUTURE,
        details: [{ field: 'decisionDate' }],
      });
      expect(
        (
          await refusal(
            recognise(entry, {
              result: S.TDC_HET_THOI_HIEU,
              decisionDate: '2084-03-09',
            }),
          )
        ).details,
      ).toEqual([expect.objectContaining({ field: 'expiryDecisionDate' })]);
      expect(await footprintOfIncident(incident.id, entry.id)).toEqual(before);
    });

    it('the same request key twice records once; a stale stamp is refused as changed (E-08)', async () => {
      const { incident, entry } = await suspendedIncident();
      const stale = new Date(entry.updatedAt.getTime() - 1000);
      expect(
        await refusal(
          commands.recogniseExpiry(
            actor(),
            both(),
            entry.id,
            {
              expectedUpdatedAt: stale,
              ...DECISION,
              result: S.TDC_HET_THOI_HIEU,
            },
            NOW,
          ),
        ),
      ).toMatchObject({ status: 409, code: STAY_ERROR.ENTRY_CHANGED });

      const first = await recognise(entry, {
        result: S.TDC_HET_THOI_HIEU,
        requestKey: `${tag}-k1`,
      });
      const written = await footprintOfIncident(incident.id, entry.id);
      const again = await commands.recogniseExpiry(
        actor(),
        both(),
        entry.id,
        {
          expectedUpdatedAt: first.entry.updatedAt,
          ...DECISION,
          result: S.TDC_HET_THOI_HIEU,
          requestKey: `${tag}-k1`,
        },
        NOW,
      );
      expect(again.applied).toBe(false);
      expect(await footprintOfIncident(incident.id, entry.id)).toEqual(written);
    });

    it('needs the right to change the incident: a team the person only reads is refused, and nothing is written', async () => {
      const { incident, entry } = await suspendedIncident();
      await scratch.db.incident.update({
        where: { id: incident.id },
        data: { assignedTeamId: id.B },
      });
      await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: { assignedTeamId: id.A },
      });
      const fresh = await entryOf(entry.id);
      const before = await footprintOfIncident(incident.id, entry.id);

      await expect(
        recognise(fresh, { result: S.TDC_HET_THOI_HIEU }, changesA()),
      ).rejects.toMatchObject({ status: 403 });
      expect(await footprintOfIncident(incident.id, entry.id)).toEqual(before);
    });

    it('an incident suspended before the register (no entry) gets a legacy entry through the legacy door, then the expiry', async () => {
      n += 1;
      const incident = await scratch.db.incident.create({
        data: {
          code: `${tag}-L${n}`,
          name: `${tag} legacy incident ${n}`,
          description: `${tag} legacy ${n}`,
          status: S.TAM_DINH_CHI,
          assignedTeamId: id.A,
          crimeChinhId: id.crime,
          ngayTiepNhanNguonTin: day('2084-02-01'),
          ngayXayRa: day('2070-01-01'),
          capDoToiPham: 'IT_NGHIEM_TRONG',
        },
      });

      const recorded = await scratch.db.$transaction((tx) =>
        door.recordExpiryForIncident(
          tx,
          {
            incidentId: incident.id,
            decisionNumber: '77/QĐ-HTH',
            decisionDate: day('2084-08-08'),
            result: S.TDC_HTH_KHONG_KT,
            openLegacyWhenMissing: true,
          },
          actor(),
          NOW,
        ),
      );

      expect(recorded.entry).toMatchObject({
        source: 'LEGACY',
        status: 'EXPIRED',
        expiryResult: S.TDC_HTH_KHONG_KT,
      });
      expect((await incidentOf(incident.id)).status).toBe(S.TDC_HTH_KHONG_KT);
    });
  });

  describe('a case under legal actions: only the draft REVIEW_EXPIRY (AC-43)', () => {
    // With the governance switch on no case status is changed from a screen, taken over or not (BR-12, BR-17).
    it('a case with no legal revision yet is drafted the action while the governance switch is on', async () => {
      const where = { key: 'CASE_GOVERNANCE_V1' };
      await scratch.db.featureFlag.upsert({
        where,
        update: { enabled: true },
        create: { ...where, label: 'Quản trị vụ án', enabled: true },
      });
      try {
        const { record, entry } = await suspendedCase(RUN_OUT, {});
        draft.mockResolvedValue({
          id: 'request-sw',
          actionCode: 'REVIEW_EXPIRY',
        });

        const result = await recognise(entry);

        expect(result).toMatchObject({ outcome: 'ACTION_DRAFTED' });
        expect(await caseOf(record.id)).toEqual(record);
        expect(await entryOf(entry.id)).toEqual(entry);
      } finally {
        await scratch.db.featureFlag.update({
          where,
          data: { enabled: false },
        });
      }
    });

    it('hands the person the draft action with the decision typed, and changes neither the entry nor the case', async () => {
      const { record, entry } = await suspendedCase(RUN_OUT, {
        governanceRevision: 1,
      });
      draft.mockResolvedValue({ id: 'request-1', actionCode: 'REVIEW_EXPIRY' });

      const result = await recognise(entry);

      expect(result).toMatchObject({
        outcome: 'ACTION_DRAFTED',
        action: { id: 'request-1', actionCode: 'REVIEW_EXPIRY' },
        continuation: null,
      });
      expect(draft).toHaveBeenCalledWith(
        record.id,
        'REVIEW_EXPIRY',
        {
          decision: {
            type: 'REVIEW_EXPIRY',
            number: '40/QĐ-HTH',
            date: '2084-08-08',
            legalBasis: 'Khoản 2 Điều 27',
          },
          expirationEvaluation: 'EXPIRED_VERIFIED',
        },
        expect.objectContaining({ id: id.officer }),
        null,
      );
      expect(await entryOf(entry.id)).toEqual(entry);
      expect(await caseOf(record.id)).toEqual(record);
    });

    it('is refused while the limitation is running, and drafts nothing', async () => {
      const { entry } = await suspendedCase(RUNNING, { governanceRevision: 1 });

      expect((await refusal(recognise(entry))).code).toBe(
        STAY_ERROR.EXPIRY_NOT_REACHED,
      );
      expect(draft).not.toHaveBeenCalled();
    });

    it('needs the number and the date of the decision before drafting', async () => {
      const { entry } = await suspendedCase(RUN_OUT, { governanceRevision: 1 });

      expect(
        await refusal(recognise(entry, { decisionNumber: ' ' })),
      ).toMatchObject({
        code: STAY_ERROR.REQUIRED_FIELD_MISSING,
        details: [{ field: 'expiryDecisionNumber' }],
      });
      expect(draft).not.toHaveBeenCalled();
    });

    it('the door refuses to discontinue by expiry a case the governance has taken over', async () => {
      const { record, entry } = await suspendedCase(RUN_OUT, {
        governanceRevision: 1,
      });

      expect(
        await refusal(
          scratch.db.$transaction((tx) =>
            door.discontinueCaseByExpiry(
              tx,
              {
                caseId: record.id,
                decision: {
                  number: '40/QĐ-HTH',
                  date: day('2084-08-08'),
                  result: 'EXPIRED_VERIFIED',
                  reason: 'Khoản 2 Điều 27',
                },
              },
              actor(),
              NOW,
            ),
          ),
        ),
      ).toMatchObject({ status: 409, code: STAY_ERROR.CASE_UNDER_GOVERNANCE });
      expect(await entryOf(entry.id)).toEqual(entry);
    });
  });

  describe('a case not under legal actions: recorded and discontinued in one transaction (AC-43, L6.4)', () => {
    it('ends the suspension entry MOVED_TO_DISCONTINUATION with the decision, opens the discontinuation entry and writes Đình chỉ on the case', async () => {
      const { record, entry } = await suspendedCase();

      const result = await recognise(entry);

      expect(result).toMatchObject({
        outcome: 'RECORDED',
        continuation: { register: 'DISCONTINUATION', status: 'ACTIVE' },
      });
      expect(await entryOf(entry.id)).toMatchObject({
        status: 'MOVED_TO_DISCONTINUATION',
        expiryConfirmed: true,
        expiryDecisionNumber: '40/QĐ-HTH',
        expiryResult: 'EXPIRED_VERIFIED',
        expiryReason: 'Khoản 2 Điều 27',
      });
      // The line that confirms the expiry says why.
      expect(
        await scratch.db.stayEntryChange.findMany({
          where: { entryId: entry.id, reason: { not: null } },
        }),
      ).toMatchObject([{ kind: 'CONFIRM_EXPIRY', reason: 'Khoản 2 Điều 27' }]);
      const continuation = await entryOf(result.continuation!.id);
      expect(continuation).toMatchObject({
        previousEntryId: entry.id,
        caseId: record.id,
        decisionNumber: '40/QĐ-HTH',
      });
      expect(isoDay(continuation.decisionDate)).toBe('2084-08-08');
      expect(await caseOf(record.id)).toMatchObject({
        status: 'DINH_CHI',
        investigationPhase: null,
        soQDDinhChiVuAn: '40/QĐ-HTH',
      });
      expect(
        (
          await scratch.db.caseStatusHistory.findMany({
            where: { caseId: record.id },
          })
        ).map((row) => [row.fromStatus, row.toStatus]),
      ).toContainEqual(['TAM_DINH_CHI', 'DINH_CHI']);
      expect(draft).not.toHaveBeenCalled();
    });

    it('is refused with the last day while the limitation is running, and nothing is written', async () => {
      const { record, entry } = await suspendedCase(RUNNING);
      const before = {
        record: await caseOf(record.id),
        entries: await scratch.db.stayEntry.count({
          where: { caseId: record.id },
        }),
      };

      expect(await refusal(recognise(entry))).toEqual({
        status: 409,
        code: STAY_ERROR.EXPIRY_NOT_REACHED,
        details: [{ limitationEndsOn: RUNNING }],
      });
      expect(await entryOf(entry.id)).toEqual(entry);
      expect({
        record: await caseOf(record.id),
        entries: await scratch.db.stayEntry.count({
          where: { caseId: record.id },
        }),
      }).toEqual(before);
    });

    it('a failure after the move takes the whole recording back (one transaction)', async () => {
      const { record, entry } = await suspendedCase();

      await expect(
        scratch.db.$transaction(async (tx) => {
          await door.discontinueCaseByExpiry(
            tx,
            {
              caseId: record.id,
              decision: {
                number: '40/QĐ-HTH',
                date: day('2084-08-08'),
                result: 'EXPIRED_VERIFIED',
                reason: 'Khoản 2 Điều 27',
              },
            },
            actor(),
            NOW,
          );
          throw new Error('the caller failed after the door');
        }),
      ).rejects.toThrow('the caller failed after the door');
      expect(await entryOf(entry.id)).toEqual(entry);
      expect((await caseOf(record.id)).status).toBe('TAM_DINH_CHI');
    });
  });

  describe('an entry linked to no record: the entry alone changes (L6.5, AC-90)', () => {
    it('an incident entry is EXPIRED with the result chosen; no record is touched', async () => {
      const entry = await unlinked('INCIDENT');

      const result = await recognise(entry, { result: S.TDC_HTH_KHONG_KT });

      expect(result).toMatchObject({
        outcome: 'RECORDED',
        continuation: null,
      });
      expect(await entryOf(entry.id)).toMatchObject({
        status: 'EXPIRED',
        expiryConfirmed: true,
        expiryResult: S.TDC_HTH_KHONG_KT,
        incidentId: null,
        caseId: null,
      });
    });

    it('a case entry is MOVED_TO_DISCONTINUATION and an unlinked discontinuation entry continues it, joined both ways', async () => {
      const entry = await unlinked('CASE');

      const result = await recognise(entry);

      const ended = await scratch.db.stayEntry.findUniqueOrThrow({
        where: { id: entry.id },
        include: { continuedBy: true },
      });
      expect(ended).toMatchObject({
        status: 'MOVED_TO_DISCONTINUATION',
        expiryConfirmed: true,
        expiryDecisionNumber: '40/QĐ-HTH',
      });
      const continuation = await scratch.db.stayEntry.findUniqueOrThrow({
        where: { id: result.continuation!.id },
        include: { accused: true },
      });
      expect(continuation).toMatchObject({
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
        status: 'ACTIVE',
        previousEntryId: entry.id,
        incidentId: null,
        caseId: null,
        source: 'MANUAL',
      });
      expect(ended.continuedBy?.id).toBe(continuation.id);
      expect(continuation.accused.map((person) => person.fullName)).toEqual([
        `${tag} accused`,
      ]);
    });

    it('is refused while the limitation is running, and an incident entry needs its result', async () => {
      const running = await unlinked('CASE', RUNNING);
      expect(await refusal(recognise(running))).toMatchObject({
        code: STAY_ERROR.EXPIRY_NOT_REACHED,
      });
      expect(await entryOf(running.id)).toEqual(running);

      const incident = await unlinked('INCIDENT');
      expect(await refusal(recognise(incident))).toMatchObject({
        code: STAY_ERROR.REQUIRED_FIELD_MISSING,
        details: [{ field: 'expiryResult' }],
      });
      expect(await entryOf(incident.id)).toEqual(incident);
    });
  });
});
