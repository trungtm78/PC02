import { randomUUID } from 'node:crypto';
import { Prisma, type StayEntry } from '@prisma/client';
import { CasesService } from '../cases/cases.service';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { DocumentNumbersService } from '../document-numbers/document-numbers.service';
import { IncidentsService } from '../incidents/incidents.service';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import type { ScopedRequest } from '../auth/interfaces/scoped-request.interface';
import { StayCaseActionService } from './stay-case-action.service';
import { StayEntryCommandService } from './stay-entry-command.service';
import { StayEntryQueryService } from './stay-entry-query.service';
import { StayLinkController } from './stay-link.controller';
import { StayRegisterController } from './stay-register.controller';
import { StayRegisterService } from './stay-register.service';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  dropOwnDeadlineRules,
  openScratchDatabase,
  ownActiveDeadlineRules,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { StayLinkService } from './stay-link.service';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';

/**
 * "Gắn hồ sơ gốc" and "Gộp" (L8, BR-16, BR-34, AC-18, AC-67, AC-68, AC-93), ON REAL POSTGRESQL.
 *
 * Expected values come from the SPEC, not from running the code:
 *   an entry not attached (ACTIVE) is attached to a record of its own kind in the status of its register (a suspended
 *   incident or case for the suspension register, a discontinued case for the discontinuation register) that has no
 *   entry in force (BR-02); the record must be received, not deleted and within what the person may CHANGE;
 *   the status before comes from the latest row of the history of the record into its present status (BR-04);
 *   the cells shared with the record (class, day of the offence, day of receipt) follow BR-34: the record's value wins
 *   where it has one, and the record takes the entry's where it has none; the last day of the limitation is computed
 *   again (BR-08: 5, 10, 15, 20 years by class, keeping day and month) and the legacy column of the record follows;
 *   "đã từng gắn hồ sơ" is set for good (BR-19); a confirmed expiry that the new limitation unsettles is taken off (BR-12);
 *   a case that hides its code, name or limitation from the person is not attached to by them (BR-18);
 *   a record that has an entry in force takes the entry by a merge instead: empty cells are filled, filled cells are never
 *   overwritten, nobody is doubled in the accused (same name without accents and birth year), the entry merged in ends as
 *   "Đã gộp" naming the target, and a cell of the target the person may not read is neither compared nor filled;
 *   every command is one transaction, one row of history (and one audit line of metadata only, BR-24) per effect, and a
 *   refused command writes nothing.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

interface Refusal {
  status: number;
  code: string | null;
  details: Record<string, unknown>[];
}

/** What a refused command was refused with: the HTTP status, the code of the register (when it has one) and details. */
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
  return {
    status: http.getStatus(),
    code: body.code ?? null,
    details: body.details ?? [],
  };
}

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const NOW = new Date('2026-12-14T03:00:00.000Z');

run('StayLinkService (attach, compare, merge) on PostgreSQL', () => {
  jest.setTimeout(180_000);
  let scratch: ScratchDatabase;
  let service: StayLinkService;
  let audit: AuditService;
  let door: StayRegisterService;
  let commands: StayEntryCommandService;
  let controller: StayLinkController;
  let history: StayEntryQueryService;
  /** The writes the edit of a case would make, as a double: the case's own edit has its own specs. */
  const editCase = jest.fn<
    Promise<unknown>,
    [
      string,
      Record<string, unknown>,
      { id: string; ipAddress?: string; userAgent?: string }?,
    ]
  >();
  const draft = jest.fn();
  const tag = `slk-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;

  const actor = (
    who:
      | 'officer'
      | 'sensitive'
      | 'maker'
      | 'restorer'
      | 'bOnly'
      | 'editor' = 'officer',
  ) => ({
    id: id[who],
    ipAddress: '10.0.0.9',
    userAgent: 'jest',
  });
  /** Reads teams A and B, changes team A only. */
  const teamA = (): DataScope => ({
    teamIds: [id.A, id.B],
    userIds: [],
    writableTeamIds: [id.A],
    writableUserIds: [],
  });
  const teamBOnly = (): DataScope => ({
    teamIds: [id.B],
    userIds: [],
    writableTeamIds: [id.B],
    writableUserIds: [],
  });

  const reload = (entryId: string) =>
    scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });
  const changesOf = (entryId: string) =>
    scratch.db.stayEntryChange.findMany({
      where: { entryId },
      orderBy: { changedAt: 'asc' },
    });
  const auditsOf = (entryId: string) =>
    scratch.db.auditLog.findMany({
      where: { subjectId: entryId },
      orderBy: { createdAt: 'asc' },
    });

  const incident = (
    over: Partial<Prisma.IncidentUncheckedCreateInput> = {},
  ) => {
    n += 1;
    return scratch.db.incident.create({
      data: {
        code: `${tag}-I${n}`,
        name: `${tag} incident ${n}`,
        description: `${tag} what happened ${n}`,
        status: 'TAM_DINH_CHI',
        deadline: new Date('2096-05-01T00:00:00.000Z'),
        assignedTeamId: id.A,
        ...over,
      },
    });
  };
  const caseRecord = (over: Partial<Prisma.CaseUncheckedCreateInput> = {}) => {
    n += 1;
    return scratch.db.case.create({
      data: {
        name: `${tag} case ${n}`,
        caseCode: `${tag}-C${n}`,
        moTaChiTiet: `${tag} what happened ${n}`,
        assignedTeamId: id.A,
        createdById: id.officer,
        caseProvenance: 'DIRECT_DISCOVERY',
        status: 'TAM_DINH_CHI',
        investigationPhase: 'INITIAL',
        ...over,
      },
    });
  };
  /** An entry not attached, ACTIVE; or attached to a record when `link` names it. */
  const entry = (over: Partial<Prisma.StayEntryUncheckedCreateInput> = {}) => {
    n += 1;
    return scratch.db.stayEntry.create({
      data: {
        code: `${tag}-E${n}`,
        register: 'SUSPENSION',
        recordKind: 'CASE',
        source: 'MANUAL',
        content: `${tag} content ${n}`,
        decisionNumber: `${n}/${tag}/QĐ`,
        decisionDate: day('2026-03-10'),
        assignedTeamId: id.A,
        ...over,
      },
    });
  };
  const holder = (
    caseId: string,
    over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
  ) => entry({ caseId, source: 'FROM_CASE', everLinked: true, ...over });

  const attachInput = (e: StayEntry, recordId: string) => ({
    recordId,
    expectedUpdatedAt: e.updatedAt,
  });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    const keys = [
      'read:SuspensionEntry',
      'read:DiscontinuationEntry',
      'read:Incident',
      'read:Case',
      'read_sensitive:CaseGovernance',
      'restore:SuspensionEntry',
      'restore:DiscontinuationEntry',
      'write:Incident',
      'write:Case',
      'edit:SuspensionEntry',
      'edit:DiscontinuationEntry',
      'edit:Incident',
      'edit:Case',
    ];
    const READS = keys.filter((k) => k.startsWith('read:'));
    const permission: Record<string, string> = {};
    for (const key of keys) {
      const [action, subject] = key.split(':');
      permission[key] = (
        await db.permission.upsert({
          where: { action_subject: { action, subject } },
          update: {},
          create: { action, subject },
        })
      ).id;
    }
    for (const team of ['A', 'B'])
      id[team] = (
        await db.team.create({
          data: { code: `${tag}-${team}`, name: `${tag} Tổ ${team}` },
        })
      ).id;
    for (const [who, held] of [
      ['officer', READS],
      ['sensitive', [...READS, 'read_sensitive:CaseGovernance']],
      // May restore and may create records ("Tạo hồ sơ mới"), and the one who may restore but not create.
      [
        'maker',
        [
          ...READS,
          'restore:SuspensionEntry',
          'restore:DiscontinuationEntry',
          'write:Incident',
          'write:Case',
        ],
      ],
      [
        'restorer',
        [...READS, 'restore:SuspensionEntry', 'restore:DiscontinuationEntry'],
      ],
      // May change an entry and the record it is about: what the routes of attaching and merging ask.
      [
        'editor',
        [
          ...READS,
          'edit:SuspensionEntry',
          'edit:DiscontinuationEntry',
          'edit:Incident',
          'edit:Case',
        ],
      ],
      // Reads team B only: the entries of team A are not theirs to read.
      ['bOnly', READS],
    ] as [string, string[]][]) {
      const role = await db.role.create({ data: { name: `${tag}-${who}` } });
      await db.rolePermission.createMany({
        data: held.map((key) => ({
          roleId: role.id,
          permissionId: permission[key],
        })),
      });
      id[who] = (
        await db.user.create({
          data: {
            username: `${tag}-${who}`,
            passwordHash: 'x',
            roleId: role.id,
          },
        })
      ).id;
      await db.userTeam.createMany({
        data: (who === 'bOnly' ? ['B'] : ['A', 'B']).map((team) => ({
          userId: id[who],
          teamId: id[team],
        })),
      });
    }
    for (const [key, restricted] of [
      ['hidesLimitation', ['capDoToiPham']],
      ['hidesProsecution', ['soQuyetDinhKhoiTo']],
      ['hidesDecision', ['soQuyetDinhTamDinhChi', 'investigatorId']],
    ] as [string, string[]][])
      id[key] = (
        await db.caseFieldDefinitionVersion.create({
          data: {
            code: `${tag}-${key}`,
            status: 'PUBLISHED',
            publishedAt: new Date(),
            authorId: id.officer,
            contentHash: `${tag}-${key}`,
            definition: {
              fields: [],
              fieldPolicies: restricted.map((field) => ({
                key: field,
                sensitivity: 'RESTRICTED',
              })),
            },
          },
        })
      ).id;
    audit = new AuditService(db as never);
    // The deadline after a restoration is the versioned rule's (BR-30): 30 days, the suite's own active version.
    await ownActiveDeadlineRules(scratch, tag, { THOI_HAN_PHUC_HOI: 30 });
    // The suite numbers its records from templates of its own, so the real counters are never moved.
    const numbers = new DocumentNumbersService(db as never);
    const own: Record<string, string> = {};
    for (const type of ['INCIDENT', 'CASE']) {
      own[type] = `${type}_SPEC_${tag}`;
      await db.documentNumberTemplate.create({
        data: {
          name: `${tag} codes ${type}`,
          documentType: own[type],
          createdById: id.officer,
          segments: [{ type: 'LITERAL', value: tag }, { type: 'COUNTER' }],
          counterConfig: {
            resetPeriod: 'NEVER',
            minValue: 1,
            maxValue: 999999,
            padding: 6,
          },
        },
      });
    }
    const ownNumbers = {
      commitWithTx: (
        type: string,
        context: { userId: string },
        tx: Prisma.TransactionClient,
      ) => numbers.commitWithTx(own[type], context, tx),
    };
    const incidents = new IncidentsService(
      db as never,
      audit,
      {} as never,
      {} as never,
      ownNumbers as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const cases = new CasesService(
      db as never,
      audit,
      {} as never,
      ownNumbers as never,
      {} as never,
    );
    const records = {
      createIncident: (
        tx: Prisma.TransactionClient,
        seed: never,
        actorId: string,
      ) => incidents.createForStayEntry(tx, seed, actorId),
      createCase: (
        tx: Prisma.TransactionClient,
        seed: never,
        actorId: string,
      ) => cases.createForStayEntry(tx, seed, actorId),
      editCase,
      draft,
    };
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
      records as unknown as StayCaseActionService,
    );
    service = new StayLinkService(
      db as never,
      audit,
      undefined,
      undefined,
      door,
      commands,
      records as unknown as StayCaseActionService,
    );
    history = new StayEntryQueryService(db as never);
    controller = new StayLinkController(service, history, db as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    const { db } = scratch;
    try {
      const userIds = (
        await db.user.findMany({
          where: { username: { startsWith: tag } },
          select: { id: true },
        })
      ).map((u) => u.id);
      const entries = (
        await db.stayEntry.findMany({
          where: { code: { startsWith: tag } },
          select: { id: true },
        })
      ).map((e) => e.id);
      await db.auditLog.deleteMany({
        where: {
          OR: [{ userId: { in: userIds } }, { subjectId: { in: entries } }],
        },
      });
      await db.stayEntry.deleteMany({
        where: { id: { in: entries }, mergedIntoId: { not: null } },
      });
      await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
      await db.incident.deleteMany({ where: { code: { startsWith: tag } } });
      await db.case.deleteMany({ where: { name: { startsWith: tag } } });
      await dropOwnDeadlineRules(scratch, tag);
      await db.caseFieldDefinitionVersion.deleteMany({
        where: { code: { startsWith: tag } },
      });
      await db.userTeam.deleteMany({
        where: { user: { username: { startsWith: tag } } },
      });
      await db.documentNumberLog.deleteMany({
        where: { template: { name: { startsWith: tag } } },
      });
      await db.documentNumberTemplate.deleteMany({
        where: { name: { startsWith: tag } },
      });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.rolePermission.deleteMany({
        where: { role: { name: { startsWith: tag } } },
      });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    } finally {
      await scratch.close();
    }
  });

  describe('attach: an incident', () => {
    it('takes the status before from the LATEST history row, computes the limitation, gives the record what it lacked, and writes one history row per effect and one audit line of metadata (AC-18, BR-04, BR-34)', async () => {
      const record = await incident();
      const changedBy = id.officer;
      await scratch.db.incidentStatusHistory.createMany({
        data: [
          {
            incidentId: record.id,
            fromStatus: 'DANG_XAC_MINH',
            toStatus: 'TAM_DINH_CHI',
            changedById: changedBy,
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
          },
          {
            incidentId: record.id,
            fromStatus: 'QUA_HAN',
            toStatus: 'TAM_DINH_CHI',
            changedById: changedBy,
            createdAt: new Date('2026-02-01T00:00:00.000Z'),
          },
        ],
      });
      const e = await entry({
        recordKind: 'INCIDENT',
        severity: 'RAT_NGHIEM_TRONG',
        occurredOn: day('2019-01-02'),
        receivedOn: day('2019-02-03'),
      });

      const done = await service.attach(
        actor(),
        teamA(),
        e.id,
        attachInput(e, record.id),
        NOW,
      );

      expect(done.record).toEqual({
        kind: 'INCIDENT',
        id: record.id,
        code: record.code,
      });
      const stored = await reload(e.id);
      expect(stored.incidentId).toBe(record.id);
      expect(stored.caseId).toBeNull();
      expect(stored.everLinked).toBe(true);
      expect(stored.status).toBe('ACTIVE');
      expect(stored.previousStatus).toBe('QUA_HAN');
      // BR-08: 15 years from the day of the offence, keeping day and month.
      expect(stored.limitationEndsOn).toEqual(day('2034-01-02'));
      expect(stored.limitationMode).toBe('BY_OCCURRENCE');
      expect(stored.updatedAt.getTime()).toBeGreaterThan(e.updatedAt.getTime());
      // BR-34: the record had none of the three cells, so it takes the entry's, and its legacy column follows.
      const incidentAfter = await scratch.db.incident.findUniqueOrThrow({
        where: { id: record.id },
      });
      expect(incidentAfter.capDoToiPham).toBe('RAT_NGHIEM_TRONG');
      expect(incidentAfter.ngayXayRa).toEqual(day('2019-01-02'));
      expect(incidentAfter.ngayTiepNhanNguonTin).toEqual(day('2019-02-03'));
      expect(incidentAfter.ngayHetThoiHieuVV).toEqual(day('2034-01-02'));

      const changes = await changesOf(e.id);
      const attachRows = changes.filter(
        (c) => c.kind === STAY_CHANGE_KIND.ATTACH,
      );
      expect(attachRows).toHaveLength(1);
      expect(attachRows[0]).toMatchObject({
        changedById: id.officer,
        newValue: {
          recordKind: 'INCIDENT',
          recordId: record.id,
          recordCode: record.code,
          previousStatus: 'QUA_HAN',
          recordLimitationEndsOn: null,
        },
      });
      // The limitation moved from "none" to a day: that is one row of history too.
      expect(
        changes.filter(
          (c) =>
            c.kind === STAY_CHANGE_KIND.UPDATE &&
            c.field === 'limitationEndsOn',
        ),
      ).toHaveLength(1);

      const audits = await auditsOf(e.id);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: STAY_AUDIT.ENTRY_ATTACHED,
        subject: 'SuspensionEntry',
        userId: id.officer,
      });
      // BR-24: metadata only, never a value of the entry.
      expect(audits[0].metadata).toEqual({
        code: e.code,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        recordId: record.id,
        previousStatus: 'QUA_HAN',
      });
      expect(JSON.stringify(audits[0].metadata)).not.toContain(e.content!);
    });

    it('keeps the status before the entry had when the record has no history into its status (BR-04)', async () => {
      const record = await incident();
      const e = await entry({
        recordKind: 'INCIDENT',
        previousStatus: 'DANG_XAC_MINH',
      });
      await service.attach(
        actor(),
        teamA(),
        e.id,
        attachInput(e, record.id),
        NOW,
      );
      expect((await reload(e.id)).previousStatus).toBe('DANG_XAC_MINH');
    });
  });

  describe('attach: a case', () => {
    it('the record wins where it has a value, takes the entry’s where it has none, and the limitation follows the winners (BR-34)', async () => {
      const record = await caseRecord({
        capDoToiPham: 'NGHIEM_TRONG',
        ngayXayRa: day('2020-03-04'),
        ngayHetThoiHieu: day('2031-01-01'),
      });
      await scratch.db.caseStatusHistory.create({
        data: {
          caseId: record.id,
          fromStatus: 'DANG_DIEU_TRA',
          toStatus: 'TAM_DINH_CHI',
          changedById: id.officer,
        },
      });
      const e = await entry({
        severity: 'RAT_NGHIEM_TRONG',
        occurredOn: day('2019-01-02'),
        receivedOn: day('2019-02-03'),
      });

      await service.attach(
        actor(),
        teamA(),
        e.id,
        attachInput(e, record.id),
        NOW,
      );

      const stored = await reload(e.id);
      expect(stored.caseId).toBe(record.id);
      expect(stored.previousStatus).toBe('DANG_DIEU_TRA');
      expect(stored.severity).toBe('NGHIEM_TRONG');
      expect(stored.occurredOn).toEqual(day('2020-03-04'));
      expect(stored.receivedOn).toEqual(day('2019-02-03'));
      // 10 years for "nghiêm trọng", from the record's day of the offence.
      expect(stored.limitationEndsOn).toEqual(day('2030-03-04'));
      const caseAfter = await scratch.db.case.findUniqueOrThrow({
        where: { id: record.id },
      });
      expect(caseAfter.capDoToiPham).toBe('NGHIEM_TRONG');
      expect(caseAfter.ngayXayRa).toEqual(day('2020-03-04'));
      expect(caseAfter.receiveDate).toEqual(day('2019-02-03'));
      expect(caseAfter.ngayHetThoiHieu).toEqual(day('2030-03-04'));
      // What the record held is not lost: the attachment row of the history keeps it.
      const attachRow = (await changesOf(e.id)).find(
        (c) => c.kind === STAY_CHANGE_KIND.ATTACH,
      );
      expect(attachRow?.newValue).toMatchObject({
        recordLimitationEndsOn: '2031-01-01',
      });
    });

    it('a discontinuation entry goes to a discontinued case, and the suspended case is refused naming the status it needs (BR-16)', async () => {
      const discontinued = await caseRecord({ status: 'DINH_CHI' });
      const suspended = await caseRecord({ status: 'TAM_DINH_CHI' });
      const e = await entry({ register: 'DISCONTINUATION' });

      const wrong = await refusal(
        service.attach(
          actor(),
          teamA(),
          e.id,
          attachInput(e, suspended.id),
          NOW,
        ),
      );
      expect(wrong.code).toBe(STAY_ERROR.LINK_RECORD_NOT_ATTACHABLE);
      expect(wrong.details[0]).toEqual({ reason: 'STATUS' });
      expect((await reload(e.id)).caseId).toBeNull();

      await service.attach(
        actor(),
        teamA(),
        e.id,
        attachInput(e, discontinued.id),
        NOW,
      );
      expect((await reload(e.id)).caseId).toBe(discontinued.id);
    });

    it('a confirmed expiry that the new limitation unsettles is taken off, and one that stays past is kept (BR-12, Task 112)', async () => {
      const farOff = await caseRecord({
        capDoToiPham: 'DAC_BIET_NGHIEM_TRONG',
        ngayXayRa: day('2015-01-01'),
      });
      const stillPast = await caseRecord({
        capDoToiPham: 'NGHIEM_TRONG',
        ngayXayRa: day('2015-01-01'),
      });
      const confirmed = {
        severity: 'IT_NGHIEM_TRONG' as const,
        occurredOn: day('2015-01-01'),
        limitationEndsOn: day('2020-01-01'),
        limitationMode: 'BY_OCCURRENCE' as const,
        expiryConfirmed: true,
        expiryDecisionNumber: '5/QĐ',
        expiryDecisionDate: day('2026-06-01'),
        expiryResult: 'DISCONTINUE' as const,
      };
      const a = await entry(confirmed as never);
      const b = await entry(confirmed as never);

      await service.attach(
        actor(),
        teamA(),
        a.id,
        attachInput(a, farOff.id),
        NOW,
      );
      await service.attach(
        actor(),
        teamA(),
        b.id,
        attachInput(b, stillPast.id),
        NOW,
      );

      const cleared = await reload(a.id);
      // 20 years from 2015 is 2035: a day still running, so the evaluation no longer holds.
      expect(cleared.limitationEndsOn).toEqual(day('2035-01-01'));
      expect(cleared.expiryConfirmed).toBe(false);
      expect(cleared.expiryDecisionNumber).toBeNull();
      expect(
        (await changesOf(a.id)).filter(
          (c) => c.kind === STAY_CHANGE_KIND.CLEAR_EXPIRY,
        ),
      ).toHaveLength(1);
      // 10 years from 2015 is 2025: past, the confirmation stands.
      const kept = await reload(b.id);
      expect(kept.limitationEndsOn).toEqual(day('2025-01-01'));
      expect(kept.expiryConfirmed).toBe(true);
    });
  });

  describe('attach: refusals write nothing', () => {
    /** Runs the attach, expects the refusal, and checks that the entry and the record are as they were. */
    const refused = async (
      e: StayEntry,
      recordId: string,
      scope: DataScope = teamA(),
      who: 'officer' | 'sensitive' = 'officer',
      input: Partial<ReturnType<typeof attachInput>> = {},
    ) => {
      const before = await reload(e.id);
      const result = await refusal(
        service.attach(
          actor(who),
          scope,
          e.id,
          { ...attachInput(e, recordId), ...input },
          NOW,
        ),
      );
      expect(await reload(e.id)).toEqual(before);
      expect(await changesOf(e.id)).toHaveLength(0);
      expect(await auditsOf(e.id)).toHaveLength(0);
      return result;
    };

    it('a record in the wrong status (BR-16)', async () => {
      const record = await incident({ status: 'DANG_XAC_MINH' });
      const e = await entry({ recordKind: 'INCIDENT' });
      const r = await refused(e, record.id);
      expect(r.status).toBe(409);
      expect(r.code).toBe(STAY_ERROR.LINK_RECORD_NOT_ATTACHABLE);
      expect(r.details[0]).toEqual({ reason: 'STATUS' });
    });

    it('a record that has an entry in force leads to that entry (BR-02)', async () => {
      const record = await caseRecord();
      const held = await holder(record.id);
      const e = await entry();
      const r = await refused(e, record.id);
      expect(r.status).toBe(409);
      expect(r.code).toBe(STAY_ERROR.RECORD_ALREADY_IN_REGISTER);
      expect(r.details[0]).toEqual({ entryId: held.id, code: held.code });
    });

    it('an entry already attached, and one that has ended', async () => {
      const record = await caseRecord();
      const other = await caseRecord();
      const attached = await holder(other.id);
      const ended = await entry({ status: 'RESTORED', endedAt: NOW });
      for (const e of [attached, ended]) {
        const r = await refused(e, record.id);
        expect(r.code).toBe(STAY_ERROR.TRANSITION_NOT_ALLOWED);
      }
    });

    it('a stale stamp (BR-20)', async () => {
      const record = await caseRecord();
      const e = await entry();
      const r = await refused(e, record.id, teamA(), 'officer', {
        expectedUpdatedAt: new Date(e.updatedAt.getTime() - 60_000),
      });
      expect(r.status).toBe(409);
      expect(r.code).toBe(STAY_ERROR.ENTRY_CHANGED);
    });

    it('an entry out of the person’s reach is not found (BR-18)', async () => {
      const record = await caseRecord({ assignedTeamId: id.B });
      const e = await entry();
      const r = await refused(e, record.id, teamBOnly());
      expect(r.status).toBe(404);
      expect(r.code).toBe(STAY_ERROR.ENTRY_NOT_FOUND);
    });

    it('a record the person may read but not change', async () => {
      const record = await caseRecord({ assignedTeamId: id.B });
      const e = await entry();
      const r = await refused(e, record.id);
      expect(r.status).toBe(403);
    });

    it('a record that is deleted, one of another kind, one that is not received', async () => {
      const deleted = await caseRecord({ deletedAt: new Date() });
      const incidentRecord = await incident();
      const unreceived = await incident({ intakeStage: 'CHO_NHAN' });
      const caseEntry = await entry();
      const incidentEntry = await entry({ recordKind: 'INCIDENT' });

      expect((await refused(caseEntry, deleted.id)).code).toBe(
        STAY_ERROR.RECORD_NOT_FOUND,
      );
      expect((await refused(caseEntry, incidentRecord.id)).code).toBe(
        STAY_ERROR.RECORD_NOT_FOUND,
      );
      const late = await refused(incidentEntry, unreceived.id);
      expect(late.status).toBe(409);
      expect(late.code).toBe(STAY_ERROR.RECORD_NOT_RECEIVED);
    });

    it('a case that hides its limitation from the person is refused to them and open to a person who may read it (BR-18)', async () => {
      const record = await caseRecord({
        fieldDefinitionVersionId: id.hidesLimitation,
      });
      const e = await entry();
      const r = await refused(e, record.id);
      expect(r.status).toBe(403);

      await service.attach(
        actor('sensitive'),
        teamA(),
        e.id,
        attachInput(e, record.id),
        NOW,
      );
      expect((await reload(e.id)).caseId).toBe(record.id);
    });

    it('is one transaction: a failing audit line leaves the entry and the record as they were', async () => {
      const record = await caseRecord({
        capDoToiPham: 'NGHIEM_TRONG',
        ngayXayRa: day('2020-03-04'),
      });
      const e = await entry();
      const recordBefore = await scratch.db.case.findUniqueOrThrow({
        where: { id: record.id },
      });
      jest.spyOn(audit, 'log').mockRejectedValueOnce(new Error('audit down'));

      await expect(
        service.attach(actor(), teamA(), e.id, attachInput(e, record.id), NOW),
      ).rejects.toThrow('audit down');

      expect(await reload(e.id)).toEqual(e);
      expect(await changesOf(e.id)).toHaveLength(0);
      expect(
        await scratch.db.case.findUniqueOrThrow({ where: { id: record.id } }),
      ).toEqual(recordBefore);
    });
  });

  describe('nothing about a record is told before the person may change it (M-1, BR-18)', () => {
    const asBOnly = async (promise: Promise<unknown>) => refusal(promise);

    it('an unreceived incident outside the write scope is a 403, with nothing about its intake', async () => {
      const record = await incident({
        assignedTeamId: id.A,
        intakeStage: 'CHO_NHAN',
      });
      const e = await entry({ recordKind: 'INCIDENT', assignedTeamId: id.B });
      const input = attachInput(e, record.id);

      for (const attempt of [
        () => service.attach(actor(), teamBOnly(), e.id, input, NOW),
        () => service.compare(actor(), teamBOnly(), e.id, record.id),
        () =>
          service.merge(
            actor(),
            teamBOnly(),
            e.id,
            { ...input, targetExpectedUpdatedAt: e.updatedAt },
            NOW,
          ),
      ]) {
        const r = await asBOnly(attempt());
        expect(r.status).toBe(403);
        expect(JSON.stringify(r)).not.toContain('CHO_NHAN');
      }
    });

    it('attach: a record outside the write scope is a 403 whatever its status', async () => {
      const record = await caseRecord({
        assignedTeamId: id.A,
        status: 'DANG_DIEU_TRA',
      });
      const e = await entry({ assignedTeamId: id.B });

      const r = await asBOnly(
        service.attach(
          actor(),
          teamBOnly(),
          e.id,
          attachInput(e, record.id),
          NOW,
        ),
      );

      expect(r.status).toBe(403);
      expect(r.code).not.toBe(STAY_ERROR.LINK_RECORD_NOT_ATTACHABLE);
      expect(JSON.stringify(r)).not.toContain('DANG_DIEU_TRA');
    });

    it('attach: a case that hides its limitation is a 403 whatever its status', async () => {
      const record = await caseRecord({
        fieldDefinitionVersionId: id.hidesLimitation,
        status: 'DANG_DIEU_TRA',
      });
      const e = await entry();

      const r = await asBOnly(
        service.attach(actor(), teamA(), e.id, attachInput(e, record.id), NOW),
      );

      expect(r.status).toBe(403);
      expect(JSON.stringify(r)).not.toContain('DANG_DIEU_TRA');
    });

    it('attach: a person who may change the record is told the reason of the refusal and no more', async () => {
      const record = await caseRecord({ status: 'DANG_DIEU_TRA' });
      const e = await entry();

      const r = await asBOnly(
        service.attach(actor(), teamA(), e.id, attachInput(e, record.id), NOW),
      );

      expect(r.code).toBe(STAY_ERROR.LINK_RECORD_NOT_ATTACHABLE);
      expect(r.details).toEqual([{ reason: 'STATUS' }]);
    });

    it('merge: a record outside the write scope is a 403 before anyone is told whether it has an entry in force', async () => {
      const noEntry = await caseRecord({ assignedTeamId: id.A });
      const held = await caseRecord({ assignedTeamId: id.A });
      const target = await holder(held.id, { assignedTeamId: id.A });
      const source = await entry({ assignedTeamId: id.B });
      const input = (recordId: string, t: StayEntry) => ({
        recordId,
        expectedUpdatedAt: source.updatedAt,
        targetExpectedUpdatedAt: t.updatedAt,
      });

      for (const [recordId, t] of [
        [noEntry.id, source],
        [held.id, target],
      ] as const) {
        const r = await asBOnly(
          service.merge(
            actor(),
            teamBOnly(),
            source.id,
            input(recordId, t),
            NOW,
          ),
        );
        expect(r.status).toBe(403);
      }
    });
  });

  describe('what a write answers with carries no internal column (M-2)', () => {
    const req = () =>
      ({
        dataScope: teamA(),
        ip: '10.0.0.9',
        headers: { 'user-agent': 'jest' },
      }) as unknown as ScopedRequest;
    const INTERNAL = [
      'endSnapshot',
      'recordSnapshot',
      'mergeSnapshot',
      'requestKey',
      'alertGeneration',
      'alertedLevel',
    ];
    const expectPublic = (entry: object) => {
      const keys = Object.keys(entry);
      for (const internal of INTERNAL) expect(keys).not.toContain(internal);
      expect(keys.filter((key) => key.endsWith('Bd'))).toEqual([]);
      // The columns a screen reads stay.
      expect(keys).toEqual(
        expect.arrayContaining(['id', 'code', 'status', 'updatedAt']),
      );
    };

    it('attach: the entry is as the list gives it', async () => {
      const record = await caseRecord();
      const e = await entry();
      const done = await controller.attach(
        e.id,
        {
          recordId: record.id,
          expectedUpdatedAt: e.updatedAt.toISOString(),
        },
        { id: id.editor },
        req(),
      );
      expectPublic(done.entry);
    });

    it('merge: both entries are as the list gives them, and the merged one has no snapshot to read', async () => {
      const record = await caseRecord();
      const t = await holder(record.id);
      const s = await entry();
      const done = await controller.merge(
        s.id,
        {
          recordId: record.id,
          expectedUpdatedAt: s.updatedAt.toISOString(),
          targetExpectedUpdatedAt: t.updatedAt.toISOString(),
        },
        { id: id.editor },
        req(),
      );
      expectPublic(done.merged);
      expectPublic(done.target);
      expect(done.merged.status).toBe('MERGED');
      // The snapshot is what "Bỏ gộp" reads on the server: it is still stored.
      expect((await reload(s.id)).mergeSnapshot).not.toBeNull();
    });

    it('restore-new-record: the entry is as the list gives it', async () => {
      const e = await entry({
        recordKind: 'INCIDENT',
        severity: 'RAT_NGHIEM_TRONG',
        occurredOn: day('2019-01-02'),
        content: `${tag} m2 text`,
      });
      const done = await controller.restoreNew(
        e.id,
        {
          expectedUpdatedAt: e.updatedAt.toISOString(),
          restoreDecisionNumber: 'PH-M2',
          restoreDecisionDate: '2026-06-01',
          restoreBasis: 'basis',
        },
        { id: id.maker },
        req(),
      );
      expectPublic(done.entry);
      expect(done.entry.status).toBe('RESTORED');
    });
  });

  describe('the detail of an entry merged away names nothing of the other side (C1, BR-18, AC-111)', () => {
    it('gives no snapshot, no server column and no search shadow, so neither the code of the case nor of the entry merged into travels', async () => {
      const record = await caseRecord({ capDoToiPham: 'RAT_NGHIEM_TRONG' });
      const t = await holder(record.id);
      const s = await entry({ occurredOn: day('2019-01-02') });
      await service.merge(
        actor(),
        teamA(),
        s.id,
        {
          recordId: record.id,
          expectedUpdatedAt: s.updatedAt,
          targetExpectedUpdatedAt: t.updatedAt,
        },
        NOW,
      );
      const screen = new StayRegisterController(
        commands,
        history,
        scratch.db as never,
        undefined as never,
        undefined as never,
      );

      const detail = await screen.detail(s.id, { id: id.officer }, {
        dataScope: teamA(),
      } as unknown as ScopedRequest);

      expect(detail).toMatchObject({ id: s.id, status: 'MERGED' });
      expect(
        Object.keys(detail).filter((key) =>
          /Snapshot$|Bd$|^requestKey$|^alert(Generation|edLevel)$/.test(key),
        ),
      ).toEqual([]);
      const sent = JSON.stringify(detail);
      expect(sent).not.toContain(record.caseCode);
      expect(sent).not.toContain(t.code);
      // What "Bỏ gộp" reads stays stored.
      expect((await reload(s.id)).mergeSnapshot).not.toBeNull();
    });
  });

  describe('the picker of records to attach to', () => {
    const find = (e: StayEntry, q: string, scope: DataScope = teamA()) =>
      service.attachableRecords(actor(), scope, e.id, q);

    it('lists the records of the kind in the status of the register that the person may change, with the entry in force of each', async () => {
      const search = `${tag}-pick${(n += 1)}`;
      const free = await caseRecord({ name: `${search} free` });
      const taken = await caseRecord({ name: `${search} taken` });
      const takenEntry = await holder(taken.id);
      const wrongStatus = await caseRecord({
        name: `${search} wrong`,
        status: 'DANG_DIEU_TRA',
      });
      const foreign = await caseRecord({
        name: `${search} foreign`,
        assignedTeamId: id.B,
      });
      const gone = await caseRecord({
        name: `${search} gone`,
        deletedAt: new Date(),
      });
      const anIncident = await incident({ name: `${search} incident` });
      const e = await entry();

      const { items } = await find(e, search);

      const ids = items.map((i) => i.id);
      expect(ids).toEqual(expect.arrayContaining([free.id, taken.id]));
      for (const out of [wrongStatus, foreign, gone, anIncident])
        expect(ids).not.toContain(out.id);
      expect(items.find((i) => i.id === free.id)).toMatchObject({
        kind: 'CASE',
        code: free.caseCode,
        activeEntry: null,
      });
      expect(items.find((i) => i.id === taken.id)?.activeEntry).toEqual({
        id: takenEntry.id,
        code: takenEntry.code,
      });
    });

    it('does not list a case that hides its code, name or limitation from the person, nor one whose entry they cannot change', async () => {
      const search = `${tag}-hide${(n += 1)}`;
      const hiding = await caseRecord({
        name: `${search} hiding`,
        fieldDefinitionVersionId: id.hidesLimitation,
      });
      const foreignHolder = await caseRecord({ name: `${search} foreign` });
      await holder(foreignHolder.id, { assignedTeamId: id.B });
      const e = await entry();

      const { items } = await find(e, search);
      expect(items.map((i) => i.id)).not.toContain(hiding.id);
      expect(items.map((i) => i.id)).not.toContain(foreignHolder.id);

      const sensitive = await service.attachableRecords(
        actor('sensitive'),
        teamA(),
        e.id,
        search,
      );
      expect(sensitive.items.map((i) => i.id)).toContain(hiding.id);
    });

    it('lists incidents for an incident entry, none for an entry attached or ended, none for the discontinuation of an incident', async () => {
      const search = `${tag}-inc${(n += 1)}`;
      const record = await incident({ name: `${search} a` });
      const pending = await incident({
        name: `${search} b`,
        intakeStage: 'CHO_NHAN',
      });
      const e = await entry({ recordKind: 'INCIDENT' });
      const ids = (await find(e, search)).items.map((i) => i.id);
      expect(ids).toContain(record.id);
      expect(ids).not.toContain(pending.id);

      const other = await caseRecord();
      const attached = await holder(other.id);
      const ended = await entry({ status: 'EXPIRED', endedAt: NOW });
      expect((await find(attached, search)).items).toEqual([]);
      expect((await find(ended, search)).items).toEqual([]);
    });
  });

  describe('merge (AC-68, BR-16)', () => {
    /** A case with an entry in force and an entry not attached, to merge into it. */
    const pair = async (
      target: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
      source: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
      recordOver: Partial<Prisma.CaseUncheckedCreateInput> = {},
    ) => {
      const record = await caseRecord(recordOver);
      const t = await holder(record.id, target);
      const s = await entry(source);
      return { record, t, s };
    };
    const mergeInput = (s: StayEntry, t: StayEntry, recordId: string) => ({
      recordId,
      expectedUpdatedAt: s.updatedAt,
      targetExpectedUpdatedAt: t.updatedAt,
    });

    it('fills the empty cells, never overwrites a filled one, adds each person once, ends the entry as merged naming the target, and keeps what "Bỏ gộp" needs', async () => {
      const { record, t, s } = await pair(
        {
          content: 'target text',
          decisionNumber: '12/QĐ',
          decisionDate: null,
          note: null,
          receivedOn: null,
          severity: 'RAT_NGHIEM_TRONG',
          occurredOn: day('2019-01-02'),
        },
        {
          content: 'source text',
          decisionNumber: '99/QĐ',
          decisionDate: day('2026-03-10'),
          note: 'source note',
          receivedOn: day('2019-02-03'),
        },
      );
      await scratch.db.stayEntryAccused.create({
        data: {
          entryId: t.id,
          fullName: 'Nguyen Van An',
          birthYear: 1980,
          position: 1,
        },
      });
      await scratch.db.stayEntryAccused.createMany({
        data: [
          {
            entryId: s.id,
            fullName: 'Nguyễn Văn An',
            birthYear: 1980,
            position: 1,
          },
          {
            entryId: s.id,
            fullName: 'Trần Thị Bình',
            birthYear: 1990,
            position: 2,
          },
          {
            entryId: s.id,
            fullName: 'TRAN THI BINH',
            birthYear: 1990,
            position: 3,
          },
          {
            entryId: s.id,
            fullName: 'Trần Thị Bình',
            birthYear: 1991,
            position: 4,
          },
        ],
      });

      const done = await service.merge(
        actor(),
        teamA(),
        s.id,
        mergeInput(s, t, record.id),
        NOW,
      );

      const target = await reload(t.id);
      expect(done.target.id).toBe(t.id);
      // Filled where the target was empty, kept where both had a value.
      expect(target.decisionDate).toEqual(day('2026-03-10'));
      expect(target.note).toBe('source note');
      expect(target.receivedOn).toEqual(day('2019-02-03'));
      expect(target.content).toBe('target text');
      expect(target.decisionNumber).toBe('12/QĐ');
      expect(target.limitationEndsOn).toEqual(day('2034-01-02'));
      // The record follows the entry in force (BR-34).
      expect(
        (await scratch.db.case.findUniqueOrThrow({ where: { id: record.id } }))
          .receiveDate,
      ).toEqual(day('2019-02-03'));

      const people = await scratch.db.stayEntryAccused.findMany({
        where: { entryId: t.id },
        orderBy: { position: 'asc' },
      });
      expect(people.map((p) => [p.fullName, p.birthYear, p.position])).toEqual([
        ['Nguyen Van An', 1980, 1],
        ['Trần Thị Bình', 1990, 2],
        ['Trần Thị Bình', 1991, 3],
      ]);

      const merged = await reload(s.id);
      expect(merged.status).toBe('MERGED');
      expect(merged.mergedIntoId).toBe(t.id);
      expect(merged.endedAt).toEqual(NOW);
      expect(merged.caseId).toBeNull();
      expect(done.merged.id).toBe(s.id);

      const snapshot = merged.mergeSnapshot as {
        version: number;
        targetId: string;
        targetCode: string;
        record: { id: string };
        target: {
          before: Record<string, unknown>;
          after: Record<string, unknown>;
          updatedAt: string;
        };
        accusedCopied: { fullName: string }[];
      };
      expect(snapshot).toMatchObject({
        version: 1,
        targetId: t.id,
        targetCode: t.code,
        record: { id: record.id },
      });
      // Enough to rebuild the target as it was, and its stamp right after the merge for the comparison of "Bỏ gộp".
      expect(snapshot.target.before).toMatchObject({
        note: null,
        receivedOn: null,
      });
      expect(snapshot.target.after).toMatchObject({ note: 'source note' });
      expect(snapshot.target.updatedAt).toBe(target.updatedAt.toISOString());
      expect(snapshot.accusedCopied.map((p) => p.fullName)).toEqual([
        'Trần Thị Bình',
        'Trần Thị Bình',
      ]);

      const targetChanges = await changesOf(t.id);
      const mergeRow = targetChanges.find(
        (c) => c.kind === STAY_CHANGE_KIND.MERGE,
      );
      expect(mergeRow?.newValue).toMatchObject({
        role: 'TARGET',
        entryId: s.id,
        accusedAdded: 2,
      });
      const updates = targetChanges.filter(
        (c) => c.kind === STAY_CHANGE_KIND.UPDATE,
      );
      expect(updates.map((c) => c.field)).toEqual(
        expect.arrayContaining(['note', 'receivedOn', 'decisionDate']),
      );
      expect(
        (await changesOf(s.id)).filter(
          (c) => c.kind === STAY_CHANGE_KIND.MERGE,
        ),
      ).toHaveLength(1);

      const audits = await auditsOf(s.id);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: STAY_AUDIT.ENTRY_MERGED,
        subject: 'SuspensionEntry',
      });
      expect(audits[0].metadata).toEqual({
        code: s.code,
        into: t.code,
        register: 'SUSPENSION',
        recordKind: 'CASE',
        recordId: record.id,
        cells: updates.length,
        accusedAdded: 2,
      });
      expect(JSON.stringify(audits[0].metadata)).not.toContain('source note');
    });

    it('the comparison says what the merge would do and writes nothing', async () => {
      const { record, t, s } = await pair(
        { note: null, content: 'target text' },
        { note: 'source note', content: 'source text' },
      );
      await scratch.db.stayEntryAccused.createMany({
        data: [
          {
            entryId: t.id,
            fullName: 'Lê Văn Cường',
            birthYear: 1975,
            position: 1,
          },
          {
            entryId: s.id,
            fullName: 'le van cuong',
            birthYear: 1975,
            position: 1,
          },
          {
            entryId: s.id,
            fullName: 'Phạm Thị Dung',
            birthYear: null,
            position: 2,
          },
        ],
      });
      const sBefore = await reload(s.id);
      const tBefore = await reload(t.id);

      const result = await service.compare(actor(), teamA(), s.id, record.id);

      const cell = (field: string) =>
        result.cells.find((c) => c.field === field);
      expect(cell('note')).toMatchObject({
        outcome: 'FILL',
        source: 'source note',
        target: null,
      });
      expect(cell('content')).toMatchObject({
        outcome: 'KEEP',
        source: 'source text',
        target: 'target text',
      });
      expect(result.target).toMatchObject({ id: t.id, code: t.code });
      expect(result.accused).toEqual([
        { fullName: 'le van cuong', birthYear: 1975, duplicate: true },
        { fullName: 'Phạm Thị Dung', birthYear: null, duplicate: false },
      ]);
      expect(await reload(s.id)).toEqual(sBefore);
      expect(await reload(t.id)).toEqual(tBefore);
      expect(await changesOf(t.id)).toHaveLength(0);
    });

    it('the comparison names what a cell points at, on both sides, so that the two can be compared (AC-68)', async () => {
      const crime = await scratch.db.crime.create({
        data: {
          code: `${tag}-D173`,
          name: `${tag} theft`,
          articleNo: 173,
          chapter: 'XVI',
        },
      });
      const fileStatus = await scratch.db.directory.create({
        data: {
          type: `${tag}-FILE`,
          code: `${tag}-KD`,
          name: `${tag} present`,
        },
      });
      await scratch.db.user.update({
        where: { id: id.restorer },
        data: { firstName: 'An', lastName: 'Nguyễn Văn' },
      });
      const { record, s } = await pair(
        {},
        {
          crimeId: crime.id,
          fileStatusId: fileStatus.id,
          custodyOfficerId: id.restorer,
        },
      );

      const result = await service.compare(actor(), teamA(), s.id, record.id);

      const cell = (field: string) =>
        result.cells.find((c) => c.field === field);
      expect(cell('crimeId')).toMatchObject({
        sourceRef: { name: `${tag} theft`, articleNo: 173 },
        targetRef: null,
      });
      expect(cell('fileStatusId')).toMatchObject({
        sourceRef: { name: `${tag} present` },
      });
      expect(cell('custodyOfficerId')).toMatchObject({
        sourceRef: { name: 'Nguyễn Văn An' },
      });
      expect(cell('assignedTeamId')).toMatchObject({
        targetRef: { name: `${tag} Tổ A` },
      });
      expect(cell('note')).not.toHaveProperty('sourceRef');
    });

    it('a cell of the target the person may not read is not compared, not filled and not told (BR-18)', async () => {
      const secret = 'SECRET-KT-9';
      const { record, t, s } = await pair(
        { prosecutionDecisionNumber: secret, note: null },
        { prosecutionDecisionNumber: 'KT-1', note: 'source note' },
        { fieldDefinitionVersionId: id.hidesProsecution },
      );

      const result = await service.compare(actor(), teamA(), s.id, record.id);
      expect(
        result.cells.find((c) => c.field === 'prosecutionDecisionNumber'),
      ).toMatchObject({ outcome: 'HIDDEN', target: null });
      expect(JSON.stringify(result)).not.toContain(secret);

      await service.merge(
        actor(),
        teamA(),
        s.id,
        mergeInput(s, t, record.id),
        NOW,
      );
      const target = await reload(t.id);
      expect(target.prosecutionDecisionNumber).toBe(secret);
      expect(target.note).toBe('source note');
      // Neither the history nor the snapshot name the hidden cell.
      const changes = await changesOf(t.id);
      expect(changes.map((c) => c.field)).not.toContain(
        'prosecutionDecisionNumber',
      );
      expect(JSON.stringify((await reload(s.id)).mergeSnapshot)).not.toContain(
        secret,
      );
    });

    it('is refused for a person who may not read the limitation of the case (BR-18)', async () => {
      const { record, t, s } = await pair(
        {},
        {},
        { fieldDefinitionVersionId: id.hidesLimitation },
      );
      const sBefore = await reload(s.id);
      const r = await refusal(
        service.merge(actor(), teamA(), s.id, mergeInput(s, t, record.id), NOW),
      );
      expect(r.status).toBe(403);
      expect(await reload(s.id)).toEqual(sBefore);
      expect(
        await service.compare(actor('sensitive'), teamA(), s.id, record.id),
      ).toMatchObject({ target: { id: t.id } });
    });

    it('is refused without an entry in force, with a stale stamp of either entry, and across registers; nothing is written', async () => {
      const bare = await caseRecord();
      const lone = await entry();
      const none = await refusal(
        service.merge(
          actor(),
          teamA(),
          lone.id,
          mergeInput(lone, lone, bare.id),
          NOW,
        ),
      );
      expect(none.status).toBe(409);
      expect(none.code).toBe(STAY_ERROR.LINK_RECORD_HAS_NO_ACTIVE_ENTRY);

      const { record, t, s } = await pair();
      const stale = new Date(t.updatedAt.getTime() - 60_000);
      const staleTarget = await refusal(
        service.merge(
          actor(),
          teamA(),
          s.id,
          { ...mergeInput(s, t, record.id), targetExpectedUpdatedAt: stale },
          NOW,
        ),
      );
      expect(staleTarget.code).toBe(STAY_ERROR.ENTRY_CHANGED);
      const staleSource = await refusal(
        service.merge(
          actor(),
          teamA(),
          s.id,
          { ...mergeInput(s, t, record.id), expectedUpdatedAt: stale },
          NOW,
        ),
      );
      expect(staleSource.code).toBe(STAY_ERROR.ENTRY_CHANGED);

      const other = await caseRecord({ status: 'DINH_CHI' });
      await holder(other.id);
      const discontinuation = await entry({ register: 'DISCONTINUATION' });
      const across = await refusal(
        service.merge(
          actor(),
          teamA(),
          discontinuation.id,
          mergeInput(discontinuation, discontinuation, other.id),
          NOW,
        ),
      );
      expect(across.code).toBe(STAY_ERROR.LINK_RECORD_NOT_ATTACHABLE);
      expect(across.details[0]).toMatchObject({ reason: 'REGISTER' });

      expect(await reload(s.id)).toEqual(s);
      expect(await reload(t.id)).toEqual(t);
      expect(await changesOf(t.id)).toHaveLength(0);
    });

    it('is one transaction: a failing audit line leaves both entries and the accused as they were', async () => {
      const { record, t, s } = await pair({ note: null }, { note: 'kept out' });
      await scratch.db.stayEntryAccused.create({
        data: {
          entryId: s.id,
          fullName: 'Hoàng Văn Em',
          birthYear: 1985,
          position: 1,
        },
      });
      jest.spyOn(audit, 'log').mockRejectedValueOnce(new Error('audit down'));

      await expect(
        service.merge(actor(), teamA(), s.id, mergeInput(s, t, record.id), NOW),
      ).rejects.toThrow('audit down');

      expect(await reload(s.id)).toEqual(s);
      expect(await reload(t.id)).toEqual(t);
      expect(
        await scratch.db.stayEntryAccused.count({ where: { entryId: t.id } }),
      ).toBe(0);
    });
  });

  describe('the history of the entries a link command wrote (I-3)', () => {
    const readHistory = async (reader: string, entryId: string) =>
      (await history.entryHistory({ id: reader }, entryId)).items;
    const rowOf = (
      items: Awaited<ReturnType<typeof readHistory>>,
      field: string,
    ) => items.find((item) => item.field === field);
    const mergeInput = (s: StayEntry, t: StayEntry, recordId: string) => ({
      recordId,
      expectedUpdatedAt: s.updatedAt,
      targetExpectedUpdatedAt: t.updatedAt,
    });

    it('a reader who may not read the custody officer is not told by the flag computed from it that the merge gave the entry one', async () => {
      const record = await caseRecord({
        fieldDefinitionVersionId: id.hidesDecision,
      });
      const t = await holder(record.id, {
        custodyOfficerId: null,
        officerUnassigned: true,
      });
      const s = await entry({ custodyOfficerId: id.officer });

      // The person who merges reads everything (sensitive access), so the merge is theirs to make.
      await service.merge(
        actor('sensitive'),
        teamA(),
        s.id,
        mergeInput(s, t, record.id),
        NOW,
      );

      const items = await readHistory(id.officer, t.id);
      // The merge filled the officer and flipped the flag: two rows exist, and each says only that it is restricted.
      const rows = ['custodyOfficerId', 'officerUnassigned'].map((field) =>
        rowOf(items, field),
      );
      expect(rows.map((row) => row?.field)).toEqual([
        'custodyOfficerId',
        'officerUnassigned',
      ]);
      for (const row of rows)
        expect(row).toMatchObject({
          oldValue: null,
          newValue: null,
          reason: null,
          restricted: true,
        });
      expect(JSON.stringify(items)).not.toContain(id.officer);
      // The person who may read the cell reads the flag as it was.
      expect(
        rowOf(await readHistory(id.sensitive, t.id), 'officerUnassigned'),
      ).toMatchObject({ oldValue: true, newValue: false, restricted: false });
    });

    it('a reader who may not read the limitation is not told the mode it was computed in', async () => {
      const record = await caseRecord({
        fieldDefinitionVersionId: id.hidesLimitation,
      });
      const t = await holder(record.id, {
        severity: null,
        occurredOn: null,
        receivedOn: day('2019-02-03'),
        limitationEndsOn: null,
        limitationMode: 'PROVISIONAL',
      });
      const s = await entry({
        severity: 'RAT_NGHIEM_TRONG',
        occurredOn: day('2019-01-02'),
      });
      await service.merge(
        actor('sensitive'),
        teamA(),
        s.id,
        mergeInput(s, t, record.id),
        NOW,
      );
      const mode = rowOf(await readHistory(id.officer, t.id), 'limitationMode');
      expect(mode).toMatchObject({
        oldValue: null,
        newValue: null,
        restricted: true,
      });
      expect(
        rowOf(await readHistory(id.sensitive, t.id), 'limitationMode'),
      ).toMatchObject({ restricted: false });
    });

    it('the rows a REAL merge writes keep their identification: each entry names the other to a reader who reads it, and neither names it to one who does not', async () => {
      const record = await caseRecord({ assignedTeamId: id.B });
      const t = await holder(record.id, { assignedTeamId: id.B });
      const s = await entry({ assignedTeamId: id.A });
      const both: DataScope = {
        teamIds: [id.A, id.B],
        userIds: [],
        writableTeamIds: [id.A, id.B],
        writableUserIds: [],
      };
      await service.merge(
        actor(),
        both,
        s.id,
        mergeInput(s, t, record.id),
        NOW,
      );

      const target = (await readHistory(id.officer, t.id)).find(
        (item) => item.kind === STAY_CHANGE_KIND.MERGE,
      );
      expect(target?.newValue).toEqual({
        role: 'TARGET',
        entryId: s.id,
        code: s.code,
        accusedAdded: 0,
      });
      const source = (await readHistory(id.officer, s.id)).find(
        (item) => item.kind === STAY_CHANGE_KIND.MERGE,
      );
      expect(source?.newValue).toEqual({
        role: 'SOURCE',
        status: 'MERGED',
        entryId: t.id,
        code: t.code,
      });
      // A person of team B reads the target and not the entry of team A: the row says that a merge happened, not with what.
      const outsider = (await readHistory(id.bOnly, t.id)).find(
        (item) => item.kind === STAY_CHANGE_KIND.MERGE,
      );
      expect(outsider?.newValue).toEqual({ role: 'TARGET', accusedAdded: 0 });
      expect(JSON.stringify(outsider)).not.toContain(s.code);
      // The cells the merge filled are never listed in the row.
      expect(JSON.stringify(target)).not.toContain('"fields"');
    });

    it('the row of an attachment names the record by its code, never its limitation date nor the request key', async () => {
      const record = await caseRecord();
      const e = await entry({
        recordKind: 'CASE',
        severity: 'RAT_NGHIEM_TRONG',
        occurredOn: day('2019-01-02'),
      });
      await service.attach(
        actor(),
        teamA(),
        e.id,
        attachInput(e, record.id),
        NOW,
      );
      const row = (await readHistory(id.officer, e.id)).find(
        (item) => item.kind === STAY_CHANGE_KIND.ATTACH,
      );
      expect(row?.newValue).toMatchObject({
        recordKind: 'CASE',
        recordId: record.id,
        recordCode: record.caseCode,
      });
      expect(JSON.stringify(row)).not.toContain('recordLimitationEndsOn');
      expect(JSON.stringify(row)).not.toContain('requestKey');
    });
  });

  describe('"Tạo hồ sơ mới" restores an entry that has no record (BR-17, AC-39)', () => {
    const body = (e: StayEntry, over: Record<string, unknown> = {}) => ({
      expectedUpdatedAt: e.updatedAt.toISOString(),
      restoreDecisionNumber: 'PH-1',
      restoreDecisionDate: '2026-06-01',
      restoreBasis: 'Căn cứ phục hồi',
      ...over,
    });
    /** An incident entry with a name of its own (the first line of its content), which also finds what was created. */
    const fresh = (
      marker: string,
      over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
    ) =>
      entry({
        recordKind: 'INCIDENT',
        content: `${tag} ${marker}\nsecond line`,
        severity: 'RAT_NGHIEM_TRONG',
        occurredOn: day('2019-01-02'),
        receivedOn: day('2019-02-03'),
        decisionNumber: 'TDC-7',
        decisionDate: day('2026-03-10'),
        ...over,
      });
    const incidentsOf = (marker: string) =>
      scratch.db.incident.findMany({
        where: { name: { contains: marker } },
      });
    const casesOf = (marker: string) =>
      scratch.db.case.findMany({ where: { name: { contains: marker } } });

    it('the new record takes the article of the entry, and its day of receipt as the day its list reads (AC-39)', async () => {
      const crime = await scratch.db.crime.create({
        data: {
          code: `${tag}-NR`,
          name: `${tag} crime`,
          articleNo: 995,
          chapter: 'XIV',
        },
      });
      const e = await fresh('inc-crime', { crimeId: crime.id });

      await service.restoreWithNewRecord(
        actor('maker'),
        teamA(),
        e.id,
        body(e),
        NOW,
      );

      const [made] = await incidentsOf('inc-crime');
      expect(made.crimeChinhId).toBe(crime.id);
      expect(made.ngayDeXuat).toEqual(day('2019-02-03'));
    });

    it('an incident: created in Tạm đình chỉ with the data of the entry and the next code, the entry attached and restored, the incident ends in Đang xác minh, all in one transaction (BR-17)', async () => {
      const e = await fresh('inc-ok');

      const done = await service.restoreWithNewRecord(
        actor('maker'),
        teamA(),
        e.id,
        body(e),
        NOW,
      );

      const [made] = await incidentsOf('inc-ok');
      expect(made.code.startsWith(tag)).toBe(true);
      expect(made).toMatchObject({
        status: 'DANG_XAC_MINH',
        name: `${tag} inc-ok`,
        description: e.content,
        capDoToiPham: 'RAT_NGHIEM_TRONG',
        assignedTeamId: id.A,
        soQuyetDinhTamDinhChiVV: 'TDC-7',
        soQuyetDinhPhucHoiVV: 'PH-1',
        createdById: id.maker,
      });
      expect(made.ngayXayRa).toEqual(day('2019-01-02'));
      expect(made.ngayTiepNhanNguonTin).toEqual(day('2019-02-03'));
      expect(made.ngayTamDinhChiVV).toEqual(day('2026-03-10'));
      expect(made.ngayPhucHoiVV).toEqual(day('2026-06-01'));
      expect(made.ngayHetThoiHieuVV).toEqual(day('2034-01-02'));
      expect(done).toMatchObject({
        outcome: 'RESTORED',
        status: 'DANG_XAC_MINH',
        record: { kind: 'INCIDENT', id: made.id, code: made.code },
        action: null,
      });
      const stored = await reload(e.id);
      expect(stored).toMatchObject({
        incidentId: made.id,
        everLinked: true,
        status: 'RESTORED',
        restoreDecisionNumber: 'PH-1',
      });
      expect(stored.endedAt).toEqual(NOW);
      // The code came from the counter of the incidents, and is booked to the record.
      const log = await scratch.db.documentNumberLog.findFirst({
        where: { generatedNumber: made.code },
      });
      expect(log?.documentId).toBe(made.id);
      const kinds = (await changesOf(e.id)).map((c) => c.kind);
      expect(kinds).toEqual(
        expect.arrayContaining([
          STAY_CHANGE_KIND.ATTACH,
          STAY_CHANGE_KIND.RESTORE,
        ]),
      );
      const audits = await auditsOf(e.id);
      const created = audits.find(
        (a) => a.action === STAY_AUDIT.RECORD_CREATED_FROM_ENTRY,
      );
      // BR-24: which record, never what it holds.
      expect(created?.metadata).toEqual({
        code: e.code,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        recordId: made.id,
        recordCode: made.code,
      });
      expect(JSON.stringify(created?.metadata)).not.toContain('second line');
      expect(audits.map((a) => a.action)).toEqual(
        expect.arrayContaining([
          STAY_AUDIT.ENTRY_ATTACHED,
          STAY_AUDIT.ENTRY_RESTORED,
        ]),
      );
    });

    it('a request key sent again answers the first restoration with applied false, whatever the stamp has become, and makes nothing more (I-2)', async () => {
      const e = await fresh('inc-replay');
      const requestKey = `${tag}-replay-inc`;
      const first = await service.restoreWithNewRecord(
        actor('maker'),
        teamA(),
        e.id,
        body(e, { requestKey }),
        NOW,
      );
      expect(first.applied).toBe(true);
      const counted = await scratch.db.documentNumberLog.count({
        where: { template: { name: { startsWith: tag } } },
      });

      const again = await service.restoreWithNewRecord(
        actor('maker'),
        teamA(),
        e.id,
        body(e, { requestKey }),
        NOW,
      );

      expect(again.applied).toBe(false);
      expect(again).toMatchObject({
        outcome: 'RESTORED',
        record: first.record,
        status: first.status,
        action: null,
      });
      expect(again.entry.id).toBe(e.id);
      expect(await incidentsOf('inc-replay')).toHaveLength(1);
      expect(
        await scratch.db.documentNumberLog.count({
          where: { template: { name: { startsWith: tag } } },
        }),
      ).toBe(counted);
    });

    it('a failure half way leaves no orphan: the incident, its code and the attachment all go with the transaction', async () => {
      const e = await fresh('inc-fails');
      const spy = jest
        .spyOn(door, 'restoreIncident')
        .mockRejectedValueOnce(new Error('door down'));
      const before = await scratch.db.documentNumberLog.count({
        where: { template: { name: { startsWith: tag } } },
      });

      await expect(
        service.restoreWithNewRecord(
          actor('maker'),
          teamA(),
          e.id,
          body(e),
          NOW,
        ),
      ).rejects.toThrow('door down');

      expect(spy).toHaveBeenCalledTimes(1);
      expect(await incidentsOf('inc-fails')).toEqual([]);
      expect(await reload(e.id)).toEqual(e);
      expect(await changesOf(e.id)).toHaveLength(0);
      expect(await auditsOf(e.id)).toHaveLength(0);
      expect(
        await scratch.db.documentNumberLog.count({
          where: { template: { name: { startsWith: tag } } },
        }),
      ).toBe(before);
    });

    it('a restoration the register refuses (day before the suspension decision) creates nothing', async () => {
      const e = await fresh('inc-early');
      const r = await refusal(
        service.restoreWithNewRecord(
          actor('maker'),
          teamA(),
          e.id,
          body(e, { restoreDecisionDate: '2026-02-01' }),
          NOW,
        ),
      );
      expect(r.code).toBe(STAY_ERROR.RESTORE_DATE_BEFORE_DECISION);
      expect(await incidentsOf('inc-early')).toEqual([]);
      expect(await reload(e.id)).toEqual(e);
    });

    it('the number, the day and the basis are needed before anything is made, a stale stamp is refused, an attached entry is not restored this way', async () => {
      const e = await fresh('inc-input');
      const missing = await refusal(
        service.restoreWithNewRecord(
          actor('maker'),
          teamA(),
          e.id,
          body(e, { restoreDecisionNumber: '  ', restoreBasis: null }),
          NOW,
        ),
      );
      expect(missing.code).toBe(STAY_ERROR.REQUIRED_FIELD_MISSING);
      expect(missing.details).toEqual([
        { field: 'restoreDecisionNumber' },
        { field: 'restoreBasis' },
      ]);
      const stale = await refusal(
        service.restoreWithNewRecord(
          actor('maker'),
          teamA(),
          e.id,
          body(e, {
            expectedUpdatedAt: new Date(e.updatedAt.getTime() - 60_000),
          }),
          NOW,
        ),
      );
      expect(stale.code).toBe(STAY_ERROR.ENTRY_CHANGED);
      const record = await caseRecord();
      const attached = await holder(record.id, {
        content: `${tag} inc-input attached`,
      });
      const twice = await refusal(
        service.restoreWithNewRecord(
          actor('maker'),
          teamA(),
          attached.id,
          body(attached),
          NOW,
        ),
      );
      expect(twice.code).toBe(STAY_ERROR.TRANSITION_NOT_ALLOWED);
      expect(await incidentsOf('inc-input')).toEqual([]);
      expect(await reload(e.id)).toEqual(e);
    });

    it('an entry of a team the person may not change is not found, and no record is made (404)', async () => {
      const e = await fresh('inc-foreign', { assignedTeamId: id.B });
      const r = await refusal(
        service.restoreWithNewRecord(
          actor('maker'),
          teamA(),
          e.id,
          body(e),
          NOW,
        ),
      );
      expect(r.status).toBe(404);
      expect(r.code).toBe(STAY_ERROR.ENTRY_NOT_FOUND);
      expect(await incidentsOf('inc-foreign')).toEqual([]);
    });

    it('a person who may restore but not create records is refused by the route, and nothing is made', async () => {
      const e = await fresh('inc-nocreate');
      const req = {
        dataScope: teamA(),
        ip: '10.0.0.9',
        headers: { 'user-agent': 'jest' },
      } as unknown as ScopedRequest;

      const refused = await refusal(
        controller.restoreNew(e.id, body(e), { id: id.restorer }, req),
      );
      expect(refused.status).toBe(403);
      expect(await incidentsOf('inc-nocreate')).toEqual([]);
      expect(await reload(e.id)).toEqual(e);

      const allowed = await controller.restoreNew(
        e.id,
        body(e),
        { id: id.maker },
        req,
      );
      expect(allowed.entry.status).toBe('RESTORED');
      expect(await incidentsOf('inc-nocreate')).toHaveLength(1);
    });

    it.each([
      ['SUSPENSION', 'TAM_DINH_CHI'],
      ['DISCONTINUATION', 'DINH_CHI'],
    ] as const)(
      'a case in the %s register: created in %s with the entry attached and still ACTIVE, then the restoration goes on through the case (AC-39)',
      async (register, status) => {
        const marker = `case-${register}`;
        const e = await fresh(marker, { recordKind: 'CASE', register });
        let seen: { entry: StayEntry; caseStatus: string } | null = null;
        editCase.mockReset();
        editCase.mockImplementationOnce(async (caseId: string) => {
          seen = {
            entry: await reload(e.id),
            caseStatus: (
              await scratch.db.case.findUniqueOrThrow({ where: { id: caseId } })
            ).status,
          };
        });

        const done = await service.restoreWithNewRecord(
          actor('maker'),
          teamA(),
          e.id,
          body(e),
          NOW,
        );

        const [made] = await casesOf(marker);
        expect(made.caseCode?.startsWith(tag)).toBe(true);
        expect(made).toMatchObject({
          status,
          caseProvenance: 'OTHER_LEGAL_SOURCE',
          moTaChiTiet: e.content,
          capDoToiPham: 'RAT_NGHIEM_TRONG',
          assignedTeamId: id.A,
        });
        expect(
          register === 'SUSPENSION'
            ? made.soQuyetDinhTamDinhChi
            : made.soQDDinhChiVuAn,
        ).toBe('TDC-7');
        // At the moment the case is edited back to investigation, the entry is attached to it and in force.
        expect(editCase).toHaveBeenCalledTimes(1);
        expect(editCase.mock.calls[0][0]).toBe(made.id);
        expect(editCase.mock.calls[0][1]).toMatchObject({
          status: 'DANG_DIEU_TRA',
          soQuyetDinhPhucHoi: 'PH-1',
          canCuPhucHoiVuAn: 'Căn cứ phục hồi',
        });
        expect(seen).not.toBeNull();
        expect(seen!.entry).toMatchObject({
          caseId: made.id,
          status: 'ACTIVE',
          everLinked: true,
        });
        expect(seen!.caseStatus).toBe(status);
        expect(done).toMatchObject({
          outcome: 'RESTORED',
          record: { kind: 'CASE', id: made.id },
          status: null,
        });
      },
    );
  });

  describe('"Tạo hồ sơ mới" of a case: every refusal of the restoration comes BEFORE the case is made (I-1)', () => {
    const body = (e: StayEntry, over: Record<string, unknown> = {}) => ({
      expectedUpdatedAt: e.updatedAt.toISOString(),
      restoreDecisionNumber: 'PH-1',
      restoreDecisionDate: '2026-06-01',
      restoreBasis: 'Căn cứ phục hồi',
      ...over,
    });
    const fresh = (
      marker: string,
      over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
    ) =>
      entry({
        recordKind: 'CASE',
        content: `${tag} ${marker}\nsecond line`,
        severity: 'RAT_NGHIEM_TRONG',
        occurredOn: day('2019-01-02'),
        receivedOn: day('2019-02-03'),
        decisionNumber: 'TDC-9',
        decisionDate: day('2026-03-10'),
        ...over,
      });
    const casesOf = (marker: string) =>
      scratch.db.case.findMany({ where: { name: { contains: marker } } });
    const counterRows = () =>
      scratch.db.documentNumberLog.count({
        where: { template: { name: { startsWith: tag } } },
      });
    /**
     * The case's own edit as the door sees it: NOT a double that accepts anything. It runs the REAL `closeForCase` in a
     * transaction, so a refusal of the register comes out of the register's own rules, as `CasesService.update` runs it.
     */
    const editThroughTheDoor = async (
      caseId: string,
      changes: Record<string, unknown>,
      by?: { id: string },
    ) => {
      await scratch.db.$transaction(async (tx) => {
        const record = await tx.case.findUniqueOrThrow({
          where: { id: caseId },
        });
        await door.closeForCase(
          tx,
          {
            register:
              record.status === 'TAM_DINH_CHI'
                ? 'SUSPENSION'
                : 'DISCONTINUATION',
            caseId,
            outcome: 'RESTORED',
            decision: {
              number: changes.soQuyetDinhPhucHoi as string,
              date: new Date(changes.ngayPhucHoi as string),
              basis: changes.canCuPhucHoiVuAn as string,
            },
          },
          { id: by?.id ?? id.maker },
          NOW,
        );
        await tx.case.update({
          where: { id: caseId },
          data: { status: 'DANG_DIEU_TRA' },
        });
      });
    };

    beforeEach(() => {
      editCase.mockReset();
      editCase.mockImplementation(editThroughTheDoor);
    });

    const expectNothingLeft = async (
      marker: string,
      e: StayEntry,
      before: number,
    ) => {
      expect(await casesOf(marker)).toEqual([]);
      expect(await counterRows()).toBe(before);
      expect(await reload(e.id)).toEqual(e);
      expect(await changesOf(e.id)).toHaveLength(0);
      expect(await auditsOf(e.id)).toHaveLength(0);
      expect(editCase).not.toHaveBeenCalled();
    };

    it('a limitation that has run out refuses, and no case, no code of the counter, no attachment is left behind', async () => {
      const e = await fresh('case-expired', {
        occurredOn: day('2005-01-02'),
        receivedOn: day('2005-02-03'),
      });
      const before = await counterRows();

      const r = await refusal(
        service.restoreWithNewRecord(
          actor('maker'),
          teamA(),
          e.id,
          body(e),
          NOW,
        ),
      );

      expect(r.code).toBe(STAY_ERROR.RESTORE_LIMITATION_EXPIRED);
      await expectNothingLeft('case-expired', e, before);
    });

    it('a restoration dated before the decision that suspended refuses with the same code the case edit gives, and leaves nothing', async () => {
      const e = await fresh('case-early');
      const before = await counterRows();

      const r = await refusal(
        service.restoreWithNewRecord(
          actor('maker'),
          teamA(),
          e.id,
          body(e, { restoreDecisionDate: '2026-02-01' }),
          NOW,
        ),
      );

      expect(r.code).toBe(STAY_ERROR.RESTORE_DATE_BEFORE_DECISION);
      await expectNothingLeft('case-early', e, before);
    });

    it('a stale stamp refuses and leaves nothing', async () => {
      const e = await fresh('case-stale');
      const before = await counterRows();

      const r = await refusal(
        service.restoreWithNewRecord(
          actor('maker'),
          teamA(),
          e.id,
          body(e, {
            expectedUpdatedAt: new Date(e.updatedAt.getTime() - 60_000),
          }),
          NOW,
        ),
      );

      expect(r.code).toBe(STAY_ERROR.ENTRY_CHANGED);
      await expectNothingLeft('case-stale', e, before);
    });

    it('a request key sent again answers the first restoration with applied false, whatever the stamp has become, and makes nothing more (I-2)', async () => {
      const e = await fresh('case-replay');
      const requestKey = `${tag}-replay-case`;
      const first = await service.restoreWithNewRecord(
        actor('maker'),
        teamA(),
        e.id,
        body(e, { requestKey }),
        NOW,
      );
      expect(first.applied).toBe(true);
      const counted = await counterRows();
      editCase.mockClear();

      // The same request, with the stamp the person saw first: the entry has moved on since.
      const again = await service.restoreWithNewRecord(
        actor('maker'),
        teamA(),
        e.id,
        body(e, { requestKey }),
        NOW,
      );

      expect(again.applied).toBe(false);
      expect(again).toMatchObject({
        outcome: 'RESTORED',
        record: first.record,
        status: null,
      });
      expect(again.entry.id).toBe(e.id);
      expect(again.entry.status).toBe('RESTORED');
      expect(await casesOf('case-replay')).toHaveLength(1);
      expect(await counterRows()).toBe(counted);
      expect(editCase).not.toHaveBeenCalled();
    });

    it('a request key of ANOTHER entry is not a replay: the key is read on this entry only', async () => {
      const requestKey = `${tag}-replay-other`;
      const one = await fresh('case-key-one');
      await service.restoreWithNewRecord(
        actor('maker'),
        teamA(),
        one.id,
        body(one, { requestKey }),
        NOW,
      );
      const two = await fresh('case-key-two');

      const done = await service.restoreWithNewRecord(
        actor('maker'),
        teamA(),
        two.id,
        body(two, { requestKey }),
        NOW,
      );

      expect(done.applied).toBe(true);
      expect(await casesOf('case-key-two')).toHaveLength(1);
    });

    it("with a valid restoration the real door closes the entry of the case it just made (the refusals above are the door's own)", async () => {
      const e = await fresh('case-real-door');

      const done = await service.restoreWithNewRecord(
        actor('maker'),
        teamA(),
        e.id,
        body(e),
        NOW,
      );

      const [made] = await casesOf('case-real-door');
      expect(made.status).toBe('DANG_DIEU_TRA');
      expect(done.outcome).toBe('RESTORED');
      expect(await reload(e.id)).toMatchObject({
        caseId: made.id,
        status: 'RESTORED',
        restoreDecisionNumber: 'PH-1',
      });
    });
  });

  describe('a record with no status before (AC-38)', () => {
    it('an incident entry attached to an incident whose history says nothing needs the status to go back to: refused without it, with it the incident goes there', async () => {
      const record = await incident();
      const e = await entry({
        recordKind: 'INCIDENT',
        severity: 'RAT_NGHIEM_TRONG',
        occurredOn: day('2019-01-02'),
        decisionDate: day('2026-03-10'),
      });
      await service.attach(
        actor(),
        teamA(),
        e.id,
        attachInput(e, record.id),
        NOW,
      );
      expect((await reload(e.id)).previousStatus).toBeNull();
      const attached = await reload(e.id);
      const restore = (extra: Record<string, unknown> = {}) =>
        commands.restore(
          actor(),
          teamA(),
          e.id,
          {
            expectedUpdatedAt: attached.updatedAt,
            restoreDecisionNumber: 'PH-2',
            restoreDecisionDate: '2026-06-01',
            restoreBasis: 'Căn cứ',
            ...extra,
          },
          NOW,
        );

      const unasked = await refusal(restore());
      expect(unasked.code).toBe(STAY_ERROR.RESTORE_TARGET_REQUIRED);
      // Đã phân công only with an investigator: this incident has none.
      const noOne = await refusal(restore({ chosenStatus: 'DA_PHAN_CONG' }));
      expect(noOne.code).toBe(STAY_ERROR.RESTORE_TARGET_NOT_ALLOWED);
      expect((await reload(e.id)).status).toBe('ACTIVE');

      const done = await restore({ chosenStatus: 'DANG_XAC_MINH' });
      expect(done.status).toBe('DANG_XAC_MINH');
      expect(
        (
          await scratch.db.incident.findUniqueOrThrow({
            where: { id: record.id },
          })
        ).status,
      ).toBe('DANG_XAC_MINH');
    });
  });
});
