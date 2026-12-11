import { randomUUID } from 'node:crypto';
import { AuditService } from '../../audit/audit.service';
import { UnitScopeService } from '../../auth/services/unit-scope.service';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import { takeTurnOnSharedRow } from '../../common/testing/shared-row-turn';
import { TeamsService } from '../../teams/teams.service';
import { WorkingCalendarService } from '../calendar/working-calendar.service';
import { ProcessingFlowsService } from '../config/processing-flows.service';
import { CaseAdapter } from '../gateway/case.adapter';
import { IncidentAdapter } from '../gateway/incident.adapter';
import { PetitionAdapter } from '../gateway/petition.adapter';
import { RecordGateway } from '../gateway/record-gateway';
import type { RecordKind } from '../gateway/record-snapshot';
import { FlowApplicationService } from './flow-application.service';
import { RecordDeadlineWriter } from './record-deadline-writer.service';
import { ProcessingCommandService } from './processing-command.service';
import { ProcessingPauseService } from './processing-pause.service';

/**
 * REGRESSION CONTRACT (SPEC AC-R07, as-is H7): the clock of the processing flow of an incident (Vu viec) and of a case
 * (Vu an) that is in Tam dinh chi (TAM_DINH_CHI), on a REAL PostgreSQL, BEFORE the suspension register is added.
 *
 * Pinned as it is today: a record in TAM_DINH_CHI with a step being worked opens a pause of the clock; when the record
 * is worked again the pause closes and the deadlines of the steps being worked (the regulatory one and the unit's own)
 * move later by the time spent paused, the bands follow, and the record's stored `deadline` is not touched by that
 * (the flow here is not confirmed, so it does not own the column). The register must change none of this: the clock is
 * driven by the status the record carries, not by any register row.
 *
 * The worker that does this runs every 60 s but only while the switch RECORDS_SWITCH is on, so the suite drives
 * `ProcessingPauseService.reconcile()` directly with a clock of its own and uses `tick()` only to pin the gate.
 * The petition kind is pinned in `processing-deadline.database.spec.ts`; this suite does the two kinds the register
 * suspends.
 *
 * Runs only when DYN_REPORTS_DATABASE_URL points at a scratch database; works on rows of its own and removes them.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const PREFIX = 'pps-test-';
const RECORD_DEADLINE = new Date('2026-12-20T00:00:00.000Z');

interface KindCase {
  kind: Extract<RecordKind, 'INCIDENT' | 'CASE'>;
  working: string;
  suspended: string;
  finished: string;
}
const KINDS: KindCase[] = [
  {
    kind: 'INCIDENT',
    working: 'DANG_XAC_MINH',
    suspended: 'TAM_DINH_CHI',
    finished: 'DA_GIAI_QUYET',
  },
  {
    kind: 'CASE',
    working: 'DANG_DIEU_TRA',
    suspended: 'TAM_DINH_CHI',
    finished: 'DA_KET_LUAN',
  },
];

run('The clock of a suspended incident or case on PostgreSQL', () => {
  jest.setTimeout(180_000);
  let scratch: ScratchDatabase;
  let flows: ProcessingFlowsService;
  let commands: ProcessingCommandService;
  let pauses: ProcessingPauseService;
  let switchOn = true;
  const tag = `${PREFIX}${randomUUID().slice(0, 8)}`;
  let actor = '';
  let roleId = '';
  let unit = '';
  let counter = 0;
  const incidentIds: string[] = [];
  const caseIds: string[] = [];
  const fresh = (what: string) => `${tag} ${what} ${++counter}`;

  const step = (over: Record<string, unknown> = {}) => ({
    name: 'Step',
    durationValue: 10,
    durationUnit: 'DAY',
    rollToWorkingDay: false,
    anchor: 'RECEIVED',
    redDays: 1,
    yellowDays: 2,
    greenDays: 3,
    legalBasis: 'Article 1',
    maxExtensions: 2,
    extensionValue: 10,
    extensionUnit: 'DAY',
    parties: [{ partyKind: 'RECORD_TEAM', role: 'MAIN' }],
    ...over,
  });

  /** A record of the kind, received on 1 December 2026, worked on, with a stored deadline of its own. */
  const makeRecord = async (kind: KindCase['kind'], status: string) => {
    const { db } = scratch;
    if (kind === 'INCIDENT') {
      const row = await db.incident.create({
        data: {
          code: fresh('i'),
          name: fresh('incident'),
          status: status as never,
          ngayTiepNhanNguonTin: new Date('2026-12-01T00:00:00Z'),
          deadline: RECORD_DEADLINE,
          assignedTeamId: unit,
        },
      });
      incidentIds.push(row.id);
      return row.id;
    }
    const row = await db.case.create({
      data: {
        name: fresh('case'),
        caseProvenance: 'DIRECT_DISCOVERY',
        status: status as never,
        receiveDate: new Date('2026-12-01T00:00:00Z'),
        deadline: RECORD_DEADLINE,
        assignedTeamId: unit,
      },
    });
    caseIds.push(row.id);
    return row.id;
  };

  const setStatus = (
    kind: KindCase['kind'],
    recordId: string,
    status: string,
  ) =>
    kind === 'INCIDENT'
      ? scratch.db.incident.update({
          where: { id: recordId },
          data: { status: status as never },
        })
      : scratch.db.case.update({
          where: { id: recordId },
          data: { status: status as never },
        });
  const storedDeadline = async (kind: KindCase['kind'], recordId: string) =>
    (kind === 'INCIDENT'
      ? (
          await scratch.db.incident.findUniqueOrThrow({
            where: { id: recordId },
          })
        ).deadline
      : (await scratch.db.case.findUniqueOrThrow({ where: { id: recordId } }))
          .deadline
    )?.toISOString();

  /** A record of the kind with a flow of `steps` applied by hand; 10 days from 1 December: the end of 11 December, Vietnam time. */
  const withFlow = async (
    kind: KindCase['kind'],
    status: string,
    steps: unknown[],
  ) => {
    const created = await flows.create(actor, {
      name: fresh('flow'),
      recordKind: kind,
    });
    const saved = await flows.replaceSteps(
      created.id,
      created.draft!.id,
      actor,
      { steps, expectedRevision: created.draft!.revision },
    );
    const flow = await flows.publish(
      created.id,
      saved.flow.draft!.id,
      actor,
      saved.flow.draft!.revision,
    );
    const recordId = await makeRecord(kind, status);
    await commands.apply(actor, kind, recordId, { flowId: flow.id });
    return { recordId, get: () => commands.get(kind, recordId) };
  };

  const reconcileAt = async (at: string) => {
    pauses.now = () => new Date(at);
    return pauses.reconcile();
  };
  const pausesOf = (recordId: string) =>
    scratch.db.procRecordPause.findMany({
      where: { recordFlow: { recordId } },
      orderBy: { from: 'asc' },
    });
  const dropFlows = async () => {
    const { db } = scratch;
    const flow = { name: { startsWith: PREFIX } };
    await db.procFlowStepVariant.deleteMany({
      where: { step: { version: { flow } } },
    });
    await db.procFlowStepParty.deleteMany({
      where: { step: { version: { flow } } },
    });
    await db.procFlowStep.deleteMany({ where: { version: { flow } } });
    await db.procFlowVersion.deleteMany({ where: { flow } });
    await db.procFlowBinding.deleteMany({ where: { flow } });
    await db.procFlow.deleteMany({ where: flow });
  };

  beforeAll(async () => {
    scratch = await openScratchDatabase(url as string);
    const { db } = scratch;
    await takeTurnOnSharedRow(scratch.pg, 'processing-flows');
    await dropFlows();

    roleId = (await db.role.create({ data: { name: `${tag}-role` } })).id;
    actor = (
      await db.user.create({
        data: {
          username: `${tag}-actor`,
          passwordHash: 'x',
          roleId,
          isActive: true,
        },
      })
    ).id;
    unit = (
      await db.team.create({ data: { name: `${tag} unit`, code: `${tag}-U` } })
    ).id;

    const prisma = db as never;
    const audit = new AuditService(prisma);
    const calendars = new WorkingCalendarService(prisma, audit);
    flows = new ProcessingFlowsService(prisma, audit, calendars);
    const scopes = new UnitScopeService(
      prisma,
      new TeamsService(prisma, audit, {} as never),
    );
    const gateway = new RecordGateway(
      new PetitionAdapter(prisma, scopes),
      new IncidentAdapter(prisma, scopes),
      new CaseAdapter(prisma, scopes),
    );
    const applier = new FlowApplicationService(
      prisma,
      gateway,
      calendars,
      audit,
      new RecordDeadlineWriter(prisma, gateway),
    );
    commands = new ProcessingCommandService(
      prisma,
      gateway,
      calendars,
      applier,
      audit,
      new RecordDeadlineWriter(prisma, gateway),
    );
    pauses = new ProcessingPauseService(
      prisma,
      gateway,
      { isEnabled: () => Promise.resolve(switchOn) } as never,
      new RecordDeadlineWriter(prisma, gateway),
    );
  });

  afterAll(async () => {
    if (!scratch) return;
    const { db } = scratch;
    const recordIds = [...incidentIds, ...caseIds];
    const flowIds = (
      await db.procRecordFlow.findMany({
        where: { recordId: { in: recordIds } },
        select: { id: true },
      })
    ).map((row) => row.id);
    await db.auditLog.deleteMany({
      where: { subject: 'ProcRecordFlow', subjectId: { in: flowIds } },
    });
    await db.procRecordPause.deleteMany({
      where: { recordFlowId: { in: flowIds } },
    });
    await db.procOutbox.deleteMany({ where: { recordId: { in: recordIds } } });
    await db.procCommandKey.deleteMany({
      where: { recordId: { in: recordIds } },
    });
    await db.procStepChange.deleteMany({
      where: { recordId: { in: recordIds } },
    });
    await db.procRecordStepParty.deleteMany({
      where: { recordStep: { recordId: { in: recordIds } } },
    });
    await db.procRecordStep.deleteMany({
      where: { recordId: { in: recordIds } },
    });
    await db.procRecordFlow.deleteMany({
      where: { recordId: { in: recordIds } },
    });
    await db.incident.deleteMany({ where: { id: { in: incidentIds } } });
    await db.case.deleteMany({ where: { id: { in: caseIds } } });
    await dropFlows();
    await db.auditLog.deleteMany({ where: { userId: actor } });
    await db.team.deleteMany({ where: { code: { startsWith: tag } } });
    await db.user.deleteMany({ where: { id: actor } });
    await db.role.deleteMany({ where: { id: roleId } });
    await scratch.close();
  });

  beforeEach(() => {
    commands.now = () => new Date('2026-12-02T03:00:00.000Z');
    pauses.now = () => new Date('2026-12-02T03:00:00.000Z');
    switchOn = true;
  });

  describe.each(KINDS)('$kind', ({ kind, working, suspended, finished }) => {
    it('stops while the record is in TAM_DINH_CHI and, when it is worked again, moves the deadlines of the steps being worked by the time spent paused', async () => {
      const { recordId, get } = await withFlow(kind, working, [
        step(),
        step({ anchor: 'PREVIOUS_STEP_DONE' }),
      ]);
      const before = await get();
      expect(before.steps[0]).toMatchObject({
        regulatoryDueAt: '2026-12-11T16:59:59.999Z',
        internalDueAt: '2026-12-11T16:59:59.999Z',
        deadlineRevision: 1,
      });

      await setStatus(kind, recordId, suspended);
      await reconcileAt('2026-12-03T03:00:00.000Z');
      await reconcileAt('2026-12-03T04:00:00.000Z'); // twice: still one pause
      expect(await pausesOf(recordId)).toHaveLength(1);
      commands.now = () => new Date('2026-12-04T03:00:00.000Z');
      const paused = await get();
      expect(paused.pausedSince).toBe('2026-12-03T03:00:00.000Z');
      expect(paused.steps[0]).toMatchObject({
        band: 'NONE',
        remainingDays: null,
        regulatoryDueAt: before.steps[0].regulatoryDueAt,
      });

      await setStatus(kind, recordId, working);
      await reconcileAt('2026-12-06T03:00:00.000Z'); // three days later
      const resumed = await get();
      expect(resumed.pausedSince).toBeNull();
      // Three days of standing still: 11 December becomes 14 December (the end of the day, as it was), both deadlines.
      expect(resumed.steps[0]).toMatchObject({
        regulatoryDueAt: '2026-12-14T16:59:59.999Z',
        internalDueAt: '2026-12-14T16:59:59.999Z',
        deadlineRevision: 2,
      });
      // A step with no deadline yet is not touched.
      expect(resumed.steps[1]).toMatchObject({
        status: 'WAITING_ANCHOR',
        regulatoryDueAt: null,
      });
      expect(resumed.revision).toBeGreaterThan(before.revision);
      const [pause] = await pausesOf(recordId);
      expect([pause.from.toISOString(), pause.to?.toISOString()]).toEqual([
        '2026-12-03T03:00:00.000Z',
        '2026-12-06T03:00:00.000Z',
      ]);
      const history = await scratch.db.procStepChange.findMany({
        where: { recordId, action: { in: ['CLOCK_PAUSED', 'CLOCK_RESUMED'] } },
        orderBy: { at: 'asc' },
      });
      expect(history.map((row) => row.action)).toEqual([
        'CLOCK_PAUSED',
        'CLOCK_RESUMED',
      ]);
      expect(history[1].toValue).toMatchObject({
        to: '2026-12-06T03:00:00.000Z',
        stepsMoved: 1,
        recordAlive: true,
      });
      // The bands come from the moved deadline.
      const stored = await scratch.db.procRecordStep.findFirstOrThrow({
        where: { recordId, order: 0 },
      });
      expect(stored.redFrom?.toISOString()).toBe('2026-12-12T17:00:00.000Z');
      // The stored deadline of the record is not the flow's to write here: it is exactly what it was.
      expect(await storedDeadline(kind, recordId)).toBe(
        RECORD_DEADLINE.toISOString(),
      );
    });

    it("moves the unit's own earlier deadline by the same time, and keeps it earlier than the regulatory one", async () => {
      const { recordId, get } = await withFlow(kind, working, [step()]);
      const before = await get();
      const key = before.steps[0].stepKey;
      const { db } = scratch;
      await db.procRecordStep.updateMany({
        where: { recordId },
        data: { internalDueAt: new Date('2026-12-08T16:59:59.999Z') },
      });

      await setStatus(kind, recordId, suspended);
      await reconcileAt('2026-12-03T03:00:00.000Z');
      await setStatus(kind, recordId, working);
      await reconcileAt('2026-12-05T03:00:00.000Z'); // two days
      const resumed = await get();
      expect(
        resumed.steps.find((s: { stepKey: string }) => s.stepKey === key),
      ).toMatchObject({
        regulatoryDueAt: '2026-12-13T16:59:59.999Z',
        internalDueAt: '2026-12-10T16:59:59.999Z',
        dueAt: '2026-12-10T16:59:59.999Z',
      });
    });

    it('a record that is finished while it is in TAM_DINH_CHI has its pause closed and no deadline moved', async () => {
      const { recordId, get } = await withFlow(kind, working, [step()]);
      const before = await get();
      await setStatus(kind, recordId, suspended);
      await reconcileAt('2026-12-03T03:00:00.000Z');
      expect(await pausesOf(recordId)).toHaveLength(1);

      await setStatus(kind, recordId, finished);
      await reconcileAt('2026-12-08T03:00:00.000Z');

      expect(
        await scratch.db.procRecordPause.count({
          where: { recordFlow: { recordId }, to: null },
        }),
      ).toBe(0);
      expect((await get()).steps[0].regulatoryDueAt).toBe(
        before.steps[0].regulatoryDueAt,
      );
      const history = await scratch.db.procStepChange.findMany({
        where: { recordId, action: 'CLOCK_RESUMED' },
      });
      expect(history).toHaveLength(1);
      expect(history[0].toValue).toMatchObject({
        stepsMoved: 0,
        recordAlive: false,
      });
    });

    it('a record in TAM_DINH_CHI with no step being worked is not paused', async () => {
      const { recordId, get } = await withFlow(kind, working, [step()]);
      const flow = await get();
      await commands.completeStep(
        actor,
        kind,
        recordId,
        flow.steps[0].stepKey,
        { expectedRevision: flow.revision },
      );
      await setStatus(kind, recordId, suspended);
      await reconcileAt('2026-12-03T03:00:00.000Z');
      expect(await pausesOf(recordId)).toHaveLength(0);
    });

    it('shows no colour for a record in TAM_DINH_CHI before the worker has noticed', async () => {
      const { recordId, get } = await withFlow(kind, working, [step()]);
      commands.now = () => new Date('2026-12-10T03:00:00.000Z'); // one day before the deadline: red
      expect((await get()).steps[0].band).toBe('RED');
      await setStatus(kind, recordId, suspended);
      const flow = await get();
      expect(flow).toMatchObject({ suspended: true, pausedSince: null });
      expect(flow.steps[0]).toMatchObject({
        band: 'NONE',
        remainingDays: null,
      });
    });

    it('the worker does nothing while the switch is off and opens the pause once it is on', async () => {
      const { recordId } = await withFlow(kind, working, [step()]);
      await setStatus(kind, recordId, suspended);
      switchOn = false;
      await pauses.tick();
      expect(await pausesOf(recordId)).toHaveLength(0);
      // The same worker with the switch on does open it, so the line above is the switch and not a record the worker misses.
      switchOn = true;
      await pauses.tick();
      expect(await pausesOf(recordId)).toHaveLength(1);
    });
  });
});
