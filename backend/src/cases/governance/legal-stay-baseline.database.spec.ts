import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Case, CaseInvestigationPhase, CaseStatus } from '@prisma/client';
import {
  ensurePermissions,
  openScratchDatabase,
  type EnsuredPermissions,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import { CaseEvidenceGovernanceService } from '../evidence-governance/evidence-governance.service';
import { CaseConfigurationService } from './case-configuration.service';
import { CaseFieldSchemaService } from './case-field-schema.service';
import { CaseGovernanceService } from './case-governance.service';
import { CASE_ACTION_CATALOG } from './legal-action.catalog';
import {
  LegalWorkflowService,
  type ActionVersion,
} from './legal-workflow.service';

/**
 * REGRESSION CONTRACT: what the governed legal workflow of a case (Vụ án) does TODAY when a request is drafted,
 * submitted, reviewed and executed for the actions that suspend (Tạm đình chỉ), discontinue (Đình chỉ) or restore a
 * case, and for an action that has nothing to do with them. Pinned on a real PostgreSQL BEFORE the suspension
 * register changes the workflow, so that the change can show what it kept and what it altered (SPEC AC-R04; as-is H3).
 *
 * These tests state what the code does, including what looks odd (the workflow never writes the legacy suspension
 * columns of the case, and `REVIEW_EXPIRY` leaves the case where it is); they do not say it is right. Where the
 * as-is document and the observed behaviour differ, the observed behaviour is pinned.
 *
 * The services are the real ones, with the real transaction, history, decision and outbox rows. Only collaborators
 * the six actions never touch are left out (the document-number allocator, the processing-flow outbox and the
 * deadline writer: none of them is reached by suspension, discontinuance, restoration or conclusion). Every record is
 * made by this suite (the names carry a tag) and is removed afterwards.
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
const SOURCES = [
  {
    id: 'synthetic-deadline-law',
    instrument: 'SYNTHETIC TEST ONLY - no statutory certification',
    provision: 'TEST-1',
    url: 'https://example.test/synthetic-provision',
    authority: 'Synthetic competent test authority',
    effectiveFrom: '2026-01-01',
    effectiveTo: '2030-01-01',
  },
];
/** The five actions of this contract: the four that suspend or discontinue, the restoration, and one unrelated. */
const USED = [
  'SUSPEND_INITIAL',
  'DISCONTINUE_INITIAL',
  'REVIEW_EXPIRY',
  'DISCONTINUE_EXPIRED',
  'RESTORE_SUSPENDED',
  'CONCLUDE_INITIAL',
] as const;
type UsedCode = (typeof USED)[number];

/** Only the restoration moves the deadline; every other action of this contract keeps it (`PRESERVE`). */
function deadlineEffectOf(code: string) {
  if (code !== 'RESTORE_SUSPENDED') return { mode: 'PRESERVE' };
  return {
    mode: 'CALCULATE',
    algorithm: 'CIVIL_PERIOD',
    version: 1,
    phase: 'RESTORED',
    anchors: { restoration: 'payload.deadlineFacts.restoration' },
    gravityPath: 'payload.deadlineFacts.gravity',
    durations: [{ gravity: 'IT_NGHIEM_TRONG', value: 1, unit: 'MONTHS' }],
    calendar: {
      id: 'synthetic-calendar',
      version: '1',
      effectiveFrom: '2026-01-01',
      effectiveTo: '2030-01-01',
      weekendDays: [0, 6],
      nonworkingDates: [],
      workingOverrides: [],
      sourceReferenceIds: ['synthetic-deadline-law'],
    },
    sourceReferenceIds: ['synthetic-deadline-law'],
  };
}

const DAY = '2026-10-01';
const EFFECTIVE_DAY = '2026-10-02';
const START_DEADLINE = '2026-05-01T00:00:00.000Z';

run(
  'the governed legal actions of a case around suspension, on PostgreSQL',
  () => {
    jest.setTimeout(120_000);
    let scratch: ScratchDatabase;
    let core: CaseGovernanceService;
    let legal: LegalWorkflowService;
    let permissions: EnsuredPermissions;
    let ruleId: string;
    let flagCreated = false;
    let previousFlag: boolean | undefined;
    const tag = `lsb-${randomUUID().slice(0, 8)}`;
    const id: Record<string, string> = {};
    const uploadRoot = join(process.cwd(), 'uploads', 'documents');
    const files: string[] = [];
    let n = 0;

    const asAuthor = () => ({ actorId: id.author });
    const asReviewer = () => ({ actorId: id.reviewer });

    /** A case of this suite in the given state, a document of its own to cite, and a second case as merge target. */
    const fixture = async (
      status: CaseStatus,
      investigationPhase: CaseInvestigationPhase | null,
    ) => {
      n += 1;
      const { db } = scratch;
      const record = await db.case.create({
        data: {
          name: `${tag} case ${n}`,
          assignedTeamId: id.team,
          createdById: id.author,
          investigatorId: id.investigator,
          caseProvenance: 'DIRECT_DISCOVERY',
          status,
          investigationPhase,
          ngayKhoiTo: new Date('2026-01-01'),
          deadline: new Date(START_DEADLINE),
        },
      });
      const fileName = `${tag}-${randomUUID()}.txt`;
      const bytes = Buffer.from(
        'SYNTHETIC TEST signed facts reference; no real dossier or statutory certification.',
      );
      await mkdir(uploadRoot, { recursive: true });
      await writeFile(join(uploadRoot, fileName), bytes, { flag: 'wx' });
      files.push(fileName);
      const doc = await db.document.create({
        data: {
          title: 'Synthetic signed-decision test reference',
          fileName,
          originalName: fileName,
          mimeType: 'text/plain',
          size: bytes.length,
          filePath: join(uploadRoot, fileName),
          caseId: record.id,
          uploadedById: id.author,
        },
      });
      return { caseId: record.id, documentId: doc.id };
    };

    const stored = (caseId: string) =>
      scratch.db.case.findUniqueOrThrow({ where: { id: caseId } });
    const iso = (value: Date | null) => value?.toISOString() ?? null;
    const day = (value: Date) => value.toISOString().slice(0, 10);
    const changedColumns = (before: Case, after: Case): string[] =>
      (Object.keys(before) as (keyof Case)[])
        .filter(
          (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
        )
        .sort();

    /** The versions a command must quote: the case as it is now, the request as it is now. */
    const version = async (
      caseId: string,
      requestId: string,
    ): Promise<ActionVersion> => {
      const record = await stored(caseId);
      const request = await scratch.db.caseActionRequest.findUniqueOrThrow({
        where: { id: requestId },
      });
      return {
        requestKey: randomUUID(),
        expectedUpdatedAt: record.updatedAt.toISOString(),
        expectedAggregateUpdatedAt: request.updatedAt.toISOString(),
        expectedRevision: request.revision,
      };
    };

    const draft = async (
      caseId: string,
      documentId: string,
      code: UsedCode,
      targetCaseId: string,
      actorId: string = id.author,
    ) => {
      const record = await stored(caseId);
      const request = (
        await legal.create(
          caseId,
          {
            requestKey: randomUUID(),
            expectedUpdatedAt: record.updatedAt.toISOString(),
            actionCode: code,
            ruleVersionId: ruleId,
            payload: {
              decision: {
                type: code,
                number: `SYNTHETIC-${tag}-${code}`,
                date: DAY,
                effectiveDate: EFFECTIVE_DAY,
                issuer: 'Synthetic authority',
                signatory: 'Synthetic signatory',
                legalBasis: 'Specific synthetic provision',
                sourceDocumentId: documentId,
              },
              destinationAgency: 'Synthetic external agency',
              targetCaseId,
              expirationEvaluation: 'EXPIRED_VERIFIED',
              deadlineFacts: {
                restoration: { date: DAY, quality: 'VERIFIED' },
                dossierReceipt: { date: DAY, quality: 'VERIFIED' },
                requestReceipt: { date: EFFECTIVE_DAY, quality: 'VERIFIED' },
                gravity: 'IT_NGHIEM_TRONG',
                authority: 'VKS',
              },
            },
          } as never,
          { actorId },
        )
      ).data as { id: string };
      return request.id;
    };

    const submit = async (
      caseId: string,
      requestId: string,
      actorId: string = id.author,
    ) =>
      legal.submit(
        caseId,
        requestId,
        { ...(await version(caseId, requestId)), reviewerId: id.reviewer },
        { actorId },
      );

    const review = async (
      caseId: string,
      requestId: string,
      approve: boolean,
    ) =>
      legal.review(
        caseId,
        requestId,
        {
          ...(await version(caseId, requestId)),
          approve,
          note: approve ? 'Synthetic source checked' : 'Synthetic refusal',
        },
        asReviewer(),
      );

    const execute = async (caseId: string, requestId: string) => {
      const dto = await version(caseId, requestId);
      return {
        dto,
        result: await legal.execute(caseId, requestId, dto, asAuthor()),
      };
    };

    /** Draft, submit, approve and execute one action; returns its request id and what the execution answered. */
    const through = async (
      caseId: string,
      documentId: string,
      code: UsedCode,
      targetCaseId: string,
    ) => {
      const requestId = await draft(caseId, documentId, code, targetCaseId);
      await submit(caseId, requestId);
      await review(caseId, requestId, true);
      return { requestId, ...(await execute(caseId, requestId)) };
    };

    const history = (caseId: string) =>
      scratch.db.caseStatusHistory.findMany({
        where: { caseId },
        orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
      });
    /**
     * The status changes of a case in the order they happened, as "from -> to" steps. The steps of one workflow share
     * the effective day of their decision, so the stored dates tie and say nothing about the order: the order is
     * recovered from the chain itself (each step starts where the one before it ended).
     */
    const statusChain = async (caseId: string, startedAs: string) => {
      const remaining = (await history(caseId)).map(
        (h) => [h.fromStatus, h.toStatus] as const,
      );
      const ordered: (readonly [string | null, string])[] = [];
      let at = startedAs;
      // A broken chain (a gap, a step that starts elsewhere) ends the walk early and so shows up as a shorter list.
      for (;;) {
        const index = remaining.findIndex(([from]) => from === at);
        if (index < 0) break;
        const [step] = remaining.splice(index, 1);
        ordered.push(step);
        at = step[1];
      }
      return ordered.concat(remaining);
    };
    const decisions = (caseId: string) =>
      scratch.db.caseDecision.findMany({ where: { caseId } });
    const requestOf = (requestId: string) =>
      scratch.db.caseActionRequest.findUniqueOrThrow({
        where: { id: requestId },
      });
    const eventTypes = async (caseId: string) =>
      (
        await scratch.db.caseGovernanceEvent.findMany({
          where: { caseId },
          orderBy: { createdAt: 'asc' },
        })
      ).map((row) => row.type);
    /** The case-outbox rows as "event type -> role of the recipient", sorted. */
    const outbox = async (caseId: string) => {
      const roleOf = new Map(
        Object.entries(id).map(([role, userId]) => [userId, role]),
      );
      return (
        await scratch.db.caseGovernanceOutbox.findMany({ where: { caseId } })
      )
        .map(
          (row) =>
            `${(row.event as { type: string }).type} -> ${roleOf.get(row.recipientId)} (${row.status})`,
        )
        .sort();
    };
    const tasks = async (caseId: string) =>
      (await scratch.db.caseGovernanceTask.findMany({ where: { caseId } }))
        .map((row) => ({
          type: row.type,
          status: row.status,
          dueAt: iso(row.dueAt),
          assignee:
            row.assigneeId === id.investigator
              ? 'investigator'
              : row.assigneeId === id.reviewer
                ? 'reviewer'
                : row.assigneeId,
        }))
        .sort((a, b) =>
          `${a.type}${a.status}`.localeCompare(`${b.type}${b.status}`),
        );
    /** Everything the executed actions left behind, to compare before and after a refusal. */
    const footprint = async (caseId: string) => ({
      record: await stored(caseId),
      history: await history(caseId),
      decisions: await decisions(caseId),
      outbox: await outbox(caseId),
      events: await eventTypes(caseId),
      tasks: await tasks(caseId),
    });

    beforeAll(async () => {
      scratch = await openScratchDatabase(url!);
      const { db } = scratch;
      permissions = await ensurePermissions(scratch, [
        'read:Case',
        'edit:Case',
        'operate:CaseGovernance',
        'review:CaseGovernance',
        'publish:CaseGovernance',
      ]);
      // The workflow refuses to run while the governance switch is off. A scratch database may not have the row: this
      // suite then adds it for its own run and takes it back; if the row is there, its value is put back as it was.
      const flag = await db.featureFlag.findUnique({ where: { key: FLAG } });
      if (!flag) {
        await db.featureFlag.create({
          data: { key: FLAG, label: `${tag} case governance`, enabled: true },
        });
        flagCreated = true;
      } else {
        previousFlag = flag.enabled;
        await db.featureFlag.update({
          where: { key: FLAG },
          data: { enabled: true },
        });
      }
      id.team = (await db.team.create({ data: { name: tag, code: tag } })).id;
      const actor = async (suffix: string, keys: string[]) => {
        const role = await db.role.create({
          data: {
            name: `${tag}-${suffix}`,
            permissions: {
              create: keys.map((key) => ({
                permissionId: permissions.ids[key],
              })),
            },
          },
        });
        const user = await db.user.create({
          data: {
            username: `${tag}-${suffix}`,
            passwordHash: 'synthetic-disabled-login',
            roleId: role.id,
            isActive: true,
            twoFaSetupRequired: true,
          },
        });
        await db.userTeam.create({
          data: { userId: user.id, teamId: id.team },
        });
        return user.id;
      };
      const caseKeys = ['read:Case', 'edit:Case'];
      id.author = await actor('author', [
        ...caseKeys,
        'operate:CaseGovernance',
      ]);
      id.reviewer = await actor('reviewer', [
        ...caseKeys,
        'review:CaseGovernance',
        'operate:CaseGovernance',
      ]);
      id.publisher = await actor('publisher', [
        ...caseKeys,
        'publish:CaseGovernance',
      ]);
      id.investigator = await actor('investigator', caseKeys);
      // Holds both capabilities: the only kind of user who could review their own request, were it not refused.
      id.dual = await actor('dual', [
        ...caseKeys,
        'operate:CaseGovernance',
        'review:CaseGovernance',
      ]);

      core = new CaseGovernanceService(db as never);
      const config = new CaseConfigurationService(db as never, core);
      legal = new LegalWorkflowService(
        db as never,
        core,
        undefined,
        new CaseEvidenceGovernanceService(
          db as never,
          core,
          new CaseFieldSchemaService(db as never, core),
        ),
      );

      // The rule version the requests are pinned to must contain every action the suite uses: an action that is
      // absent from the pinned version is refused (PUBLISHED_RULE_REQUIRED / "Action absent from published rule").
      const catalogued = CASE_ACTION_CATALOG.filter((a) =>
        (USED as readonly string[]).includes(a.code),
      );
      expect(catalogued.map((a) => a.code).sort()).toEqual([...USED].sort());
      let rule = (
        await config.create(
          'rules',
          {
            code: tag,
            requestKey: 'draft',
            effectiveFrom: '2026-01-01',
            effectiveTo: '2030-01-01',
            definition: {
              actions: catalogued.map((a) => ({
                code: a.code,
                legalSources: SOURCES,
                deadlineEffect: deadlineEffectOf(a.code),
              })),
            },
          } as never,
          { actorId: id.author },
        )
      ).data;
      const reload = () =>
        db.caseRuleVersion.findUniqueOrThrow({ where: { id: rule.id } });
      await config.transition(
        'rules',
        rule.id,
        'validate',
        {
          expectedUpdatedAt: rule.updatedAt.toISOString(),
          expectedRevision: rule.revision,
        },
        { actorId: id.author },
      );
      rule = await reload();
      await config.transition(
        'rules',
        rule.id,
        'review',
        {
          expectedUpdatedAt: rule.updatedAt.toISOString(),
          expectedRevision: rule.revision,
        },
        { actorId: id.reviewer },
      );
      rule = await reload();
      await config.transition(
        'rules',
        rule.id,
        'publish',
        {
          expectedUpdatedAt: rule.updatedAt.toISOString(),
          expectedRevision: rule.revision,
        },
        { actorId: id.publisher },
      );
      ruleId = rule.id;
    });

    afterAll(async () => {
      // A failed beforeAll may not have opened the database: say nothing, so the original error stays the one shown.
      if (!scratch) return;
      const { db } = scratch;
      const mine = (
        await db.case.findMany({
          where: { name: { startsWith: tag } },
          select: { id: true },
        })
      ).map((row) => row.id);
      const users = [
        id.author,
        id.reviewer,
        id.publisher,
        id.investigator,
        id.dual,
      ].filter((userId): userId is string => !!userId);
      // Every relation of a case is Restrict: children first, the case last.
      await db.caseGovernanceOutbox.deleteMany({
        where: { caseId: { in: mine } },
      });
      await db.caseGovernanceTask.deleteMany({
        where: { caseId: { in: mine } },
      });
      await db.caseGovernanceEvent.deleteMany({
        where: { caseId: { in: mine } },
      });
      await db.caseDecision.deleteMany({ where: { caseId: { in: mine } } });
      await db.caseActionRequest.deleteMany({
        where: { caseId: { in: mine } },
      });
      await db.caseGovernanceOperation.deleteMany({
        where: { caseId: { in: mine } },
      });
      await db.document.deleteMany({ where: { caseId: { in: mine } } });
      await db.auditLog.deleteMany({
        where: { OR: [{ userId: { in: users } }, { subjectId: { in: mine } }] },
      });
      await db.case.deleteMany({ where: { id: { in: mine } } });
      await db.caseRuleVersion.deleteMany({ where: { code: tag } });
      // An undefined team id would match every row: only delete when the team was made.
      if (id.team) await db.userTeam.deleteMany({ where: { teamId: id.team } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      await db.team.deleteMany({ where: { code: tag } });
      if (flagCreated)
        await db.featureFlag.deleteMany({ where: { key: FLAG } });
      else if (previousFlag !== undefined)
        await db.featureFlag.update({
          where: { key: FLAG },
          data: { enabled: previousFlag },
        });
      await permissions?.dropCreated();
      await Promise.all(
        files.map((f) => rm(join(uploadRoot, f), { force: true })),
      );
      await scratch.close();
    });

    // ---------------------------------------------------------------------------------------------------------------
    describe('each action, from its own source state, through draft, submit, review and execute', () => {
      it('SUSPEND_INITIAL: investigating (initial) becomes suspended; the legacy suspension columns stay untouched', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        const before = await stored(caseId);
        const { requestId } = await through(
          caseId,
          documentId,
          'SUSPEND_INITIAL',
          target.caseId,
        );
        const after = await stored(caseId);

        expect(after.status).toBe('TAM_DINH_CHI');
        expect(after.investigationPhase).toBeNull();
        // The whole write of the case: the new state, the rule it was governed by, and the bookkeeping. Nothing that
        // names the suspension (its decision number, date, reason, count) is written; as-is H3 says the same.
        expect(changedColumns(before, after)).toEqual([
          'governanceRevision',
          'governanceRuleVersionId',
          'investigationPhase',
          'status',
          'updatedAt',
        ]);
        expect(after.governanceRuleVersionId).toBe(ruleId);
        expect(iso(after.deadline)).toBe(START_DEADLINE);
        expect(after.ngayGiaiQuyet).toBeNull();

        expect(
          (await history(caseId)).map((h) => [
            h.fromStatus,
            h.toStatus,
            day(h.changedAt),
            h.changedById,
          ]),
        ).toEqual([
          ['DANG_DIEU_TRA', 'TAM_DINH_CHI', EFFECTIVE_DAY, id.author],
        ]);
        const rows = await decisions(caseId);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          requestId,
          ruleVersionId: ruleId,
          type: 'SUSPEND_INITIAL',
          number: `SYNTHETIC-${tag}-SUSPEND_INITIAL`,
          createdById: id.author,
        });
        expect([day(rows[0].date), day(rows[0].effectiveDate)]).toEqual([
          DAY,
          EFFECTIVE_DAY,
        ]);
        expect(await requestOf(requestId)).toMatchObject({
          status: 'EXECUTED',
          authorId: id.author,
          reviewedById: id.reviewer,
        });
        expect(await eventTypes(caseId)).toEqual([
          'ACTION_DRAFTED',
          'ACTION_SUBMITTED',
          'ACTION_REVIEWED',
          'ACTION_EXECUTED',
        ]);
        expect(await outbox(caseId)).toEqual([
          'ACTION_EXECUTED -> author (PENDING)',
          'ACTION_EXECUTED -> investigator (PENDING)',
          'ACTION_EXECUTED -> reviewer (PENDING)',
          'ACTION_REVIEWED -> author (PENDING)',
          'ACTION_REVIEW_REQUIRED -> reviewer (PENDING)',
        ]);
        // Preserving the deadline writes no deadline task; the review task is closed.
        expect(await tasks(caseId)).toEqual([
          {
            type: 'ACTION_REVIEW',
            status: 'COMPLETED',
            dueAt: START_DEADLINE,
            assignee: 'reviewer',
          },
        ]);
      });

      it('DISCONTINUE_INITIAL: investigating (initial) becomes discontinued and gets a resolution date', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        const before = await stored(caseId);
        await through(caseId, documentId, 'DISCONTINUE_INITIAL', target.caseId);
        const after = await stored(caseId);

        expect(after.status).toBe('DINH_CHI');
        expect(after.investigationPhase).toBeNull();
        expect(changedColumns(before, after)).toEqual([
          'governanceRevision',
          'governanceRuleVersionId',
          'investigationPhase',
          'ngayGiaiQuyet',
          'status',
          'updatedAt',
        ]);
        expect(iso(after.ngayGiaiQuyet)).toBe(`${EFFECTIVE_DAY}T00:00:00.000Z`);
        expect(iso(after.deadline)).toBe(START_DEADLINE);
        expect(
          (await history(caseId)).map((h) => [
            h.fromStatus,
            h.toStatus,
            day(h.changedAt),
          ]),
        ).toEqual([['DANG_DIEU_TRA', 'DINH_CHI', EFFECTIVE_DAY]]);
        expect((await decisions(caseId)).map((d) => d.type)).toEqual([
          'DISCONTINUE_INITIAL',
        ]);
        expect(await tasks(caseId)).toEqual([
          {
            type: 'ACTION_REVIEW',
            status: 'COMPLETED',
            dueAt: START_DEADLINE,
            assignee: 'reviewer',
          },
        ]);
      });

      it('REVIEW_EXPIRY: the case stays suspended; only an evaluation decision is written, with no status history', async () => {
        const { caseId, documentId } = await fixture('TAM_DINH_CHI', null);
        const target = await fixture('TAM_DINH_CHI', null);
        const before = await stored(caseId);
        const { requestId } = await through(
          caseId,
          documentId,
          'REVIEW_EXPIRY',
          target.caseId,
        );
        const after = await stored(caseId);

        expect(after.status).toBe('TAM_DINH_CHI');
        expect(after.investigationPhase).toBeNull();
        expect(changedColumns(before, after)).toEqual([
          'governanceRevision',
          'governanceRuleVersionId',
          'updatedAt',
        ]);
        expect(await history(caseId)).toEqual([]);
        const rows = await decisions(caseId);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ requestId, type: 'REVIEW_EXPIRY' });
        expect(rows[0].facts).toMatchObject({
          expirationEvaluation: 'EXPIRED_VERIFIED',
        });
        expect(await requestOf(requestId)).toMatchObject({
          status: 'EXECUTED',
        });
      });

      it('DISCONTINUE_EXPIRED: after REVIEW_EXPIRY, suspended becomes discontinued; both decisions stay', async () => {
        const { caseId, documentId } = await fixture('TAM_DINH_CHI', null);
        const target = await fixture('TAM_DINH_CHI', null);
        await through(caseId, documentId, 'REVIEW_EXPIRY', target.caseId);
        const before = await stored(caseId);
        await through(caseId, documentId, 'DISCONTINUE_EXPIRED', target.caseId);
        const after = await stored(caseId);

        expect(after.status).toBe('DINH_CHI');
        expect(after.investigationPhase).toBeNull();
        expect(changedColumns(before, after)).toEqual([
          'governanceRevision',
          'ngayGiaiQuyet',
          'status',
          'updatedAt',
        ]);
        expect(iso(after.ngayGiaiQuyet)).toBe(`${EFFECTIVE_DAY}T00:00:00.000Z`);
        expect(
          (await history(caseId)).map((h) => [
            h.fromStatus,
            h.toStatus,
            day(h.changedAt),
          ]),
        ).toEqual([['TAM_DINH_CHI', 'DINH_CHI', EFFECTIVE_DAY]]);
        expect((await decisions(caseId)).map((d) => d.type).sort()).toEqual([
          'DISCONTINUE_EXPIRED',
          'REVIEW_EXPIRY',
        ]);
      });

      it('RESTORE_SUSPENDED: suspended becomes investigating in the RESTORED phase, and the deadline is recalculated', async () => {
        const { caseId, documentId } = await fixture('TAM_DINH_CHI', null);
        const target = await fixture('TAM_DINH_CHI', null);
        const before = await stored(caseId);
        const { requestId } = await through(
          caseId,
          documentId,
          'RESTORE_SUSPENDED',
          target.caseId,
        );
        const after = await stored(caseId);

        expect(after.status).toBe('DANG_DIEU_TRA');
        expect(after.investigationPhase).toBe('RESTORED');
        expect(changedColumns(before, after)).toEqual([
          'deadline',
          'governanceRevision',
          'governanceRuleVersionId',
          'investigationPhase',
          'status',
          'updatedAt',
        ]);
        // One month (IT_NGHIEM_TRONG) from the restoration date 2026-10-01 is Sunday 2026-11-01; the period ends on the
        // next working day, Monday 2026-11-02, at the end of that civil day in Vietnam time (UTC+7).
        expect(iso(after.deadline)).toBe('2026-11-02T16:59:59.999Z');
        expect(
          (await history(caseId)).map((h) => [
            h.fromStatus,
            h.toStatus,
            day(h.changedAt),
          ]),
        ).toEqual([['TAM_DINH_CHI', 'DANG_DIEU_TRA', EFFECTIVE_DAY]]);
        const rows = await decisions(caseId);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ requestId, type: 'RESTORE_SUSPENDED' });
        // A calculated deadline writes a task of its own for the investigator, due at the calculated deadline.
        expect(await tasks(caseId)).toEqual([
          {
            type: 'ACTION_REVIEW',
            status: 'COMPLETED',
            dueAt: START_DEADLINE,
            assignee: 'reviewer',
          },
          {
            type: 'CASE_DEADLINE',
            status: 'OPEN',
            dueAt: '2026-11-02T16:59:59.999Z',
            assignee: 'investigator',
          },
        ]);
      });

      it('CONCLUDE_INITIAL (not a suspension action): investigating becomes concluded, nothing else of the case moves', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        const before = await stored(caseId);
        await through(caseId, documentId, 'CONCLUDE_INITIAL', target.caseId);
        const after = await stored(caseId);

        expect(after.status).toBe('DA_KET_LUAN');
        expect(after.investigationPhase).toBeNull();
        expect(changedColumns(before, after)).toEqual([
          'governanceRevision',
          'governanceRuleVersionId',
          'investigationPhase',
          'ngayGiaiQuyet',
          'status',
          'updatedAt',
        ]);
        expect(
          (await history(caseId)).map((h) => [h.fromStatus, h.toStatus]),
        ).toEqual([['DANG_DIEU_TRA', 'DA_KET_LUAN']]);
        expect((await decisions(caseId)).map((d) => d.type)).toEqual([
          'CONCLUDE_INITIAL',
        ]);
      });
    });

    // ---------------------------------------------------------------------------------------------------------------
    describe('the lifecycle around the actions', () => {
      it('suspend then restore: the case ends investigating in the RESTORED phase and both transitions are in its history', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        await through(caseId, documentId, 'SUSPEND_INITIAL', target.caseId);
        await through(caseId, documentId, 'RESTORE_SUSPENDED', target.caseId);
        const after = await stored(caseId);

        expect([after.status, after.investigationPhase]).toEqual([
          'DANG_DIEU_TRA',
          'RESTORED',
        ]);
        expect(await statusChain(caseId, 'DANG_DIEU_TRA')).toEqual([
          ['DANG_DIEU_TRA', 'TAM_DINH_CHI'],
          ['TAM_DINH_CHI', 'DANG_DIEU_TRA'],
        ]);
        expect((await decisions(caseId)).map((d) => d.type).sort()).toEqual([
          'RESTORE_SUSPENDED',
          'SUSPEND_INITIAL',
        ]);
      });

      it('suspend, evaluate the expiry, then discontinue: three decisions, two status changes, the case ends discontinued', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        await through(caseId, documentId, 'SUSPEND_INITIAL', target.caseId);
        await through(caseId, documentId, 'REVIEW_EXPIRY', target.caseId);
        await through(caseId, documentId, 'DISCONTINUE_EXPIRED', target.caseId);
        const after = await stored(caseId);

        expect([after.status, after.investigationPhase]).toEqual([
          'DINH_CHI',
          null,
        ]);
        expect(await statusChain(caseId, 'DANG_DIEU_TRA')).toEqual([
          ['DANG_DIEU_TRA', 'TAM_DINH_CHI'],
          ['TAM_DINH_CHI', 'DINH_CHI'],
        ]);
        expect((await decisions(caseId)).map((d) => d.type).sort()).toEqual([
          'DISCONTINUE_EXPIRED',
          'REVIEW_EXPIRY',
          'SUSPEND_INITIAL',
        ]);
      });

      it('executing again with the same key answers the same and writes nothing more', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        const { requestId, dto, result } = await through(
          caseId,
          documentId,
          'SUSPEND_INITIAL',
          target.caseId,
        );
        const written = await footprint(caseId);

        expect(await legal.execute(caseId, requestId, dto, asAuthor())).toEqual(
          result,
        );
        expect(await footprint(caseId)).toEqual(written);
        expect(
          await scratch.db.caseGovernanceOperation.count({
            where: {
              caseId,
              operation: 'LEGAL_ACTION_EXECUTE',
              requestKey: dto.requestKey,
            },
          }),
        ).toBe(1);
      });
    });

    // ---------------------------------------------------------------------------------------------------------------
    describe('what is refused, and what a refusal leaves behind', () => {
      it('a refused review changes nothing of the case: no decision, no history, no new state; the request is REJECTED and cannot be executed', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        const before = await stored(caseId);
        const requestId = await draft(
          caseId,
          documentId,
          'SUSPEND_INITIAL',
          target.caseId,
        );
        await submit(caseId, requestId);
        const reviewed = await review(caseId, requestId, false);
        const after = await stored(caseId);

        expect(reviewed.data).toMatchObject({
          status: 'REJECTED',
          reviewedById: id.reviewer,
          approvedHash: null,
        });
        // The three steps of the workflow each count one on the case (revision and update time); a refusal writes
        // nothing else: not the state, the phase, the deadline, the resolution date or the governing rule.
        expect(changedColumns(before, after)).toEqual([
          'governanceRevision',
          'updatedAt',
        ]);
        expect(after.governanceRevision - before.governanceRevision).toBe(3);
        expect(await history(caseId)).toEqual([]);
        expect(await decisions(caseId)).toEqual([]);
        expect(await eventTypes(caseId)).toEqual([
          'ACTION_DRAFTED',
          'ACTION_SUBMITTED',
          'ACTION_REVIEWED',
        ]);
        // Only the notices of the submission and of the refusal exist; no execution notice.
        expect(await outbox(caseId)).toEqual([
          'ACTION_REVIEWED -> author (PENDING)',
          'ACTION_REVIEW_REQUIRED -> reviewer (PENDING)',
        ]);
        expect(await tasks(caseId)).toEqual([
          {
            type: 'ACTION_REVIEW',
            status: 'COMPLETED',
            dueAt: START_DEADLINE,
            assignee: 'reviewer',
          },
        ]);

        const written = await footprint(caseId);
        await expect(
          legal.execute(
            caseId,
            requestId,
            await version(caseId, requestId),
            asAuthor(),
          ),
        ).rejects.toMatchObject({ message: 'Exact approved request required' });
        expect(await footprint(caseId)).toEqual(written);
        expect((await requestOf(requestId)).status).toBe('REJECTED');
      });

      it('a user who holds the review capability still cannot review their own request: it stays SUBMITTED and the case is untouched', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        const requestId = await draft(
          caseId,
          documentId,
          'SUSPEND_INITIAL',
          target.caseId,
          id.dual,
        );
        await submit(caseId, requestId, id.dual);
        const written = await footprint(caseId);

        await expect(
          legal.review(
            caseId,
            requestId,
            {
              ...(await version(caseId, requestId)),
              approve: true,
              note: 'self review',
            },
            { actorId: id.dual },
          ),
        ).rejects.toMatchObject({
          message: 'Independent explicit reviewer required',
        });
        expect(await footprint(caseId)).toEqual(written);
        expect((await requestOf(requestId)).status).toBe('SUBMITTED');
      });

      it('a user without the review capability cannot review at all', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        const requestId = await draft(
          caseId,
          documentId,
          'SUSPEND_INITIAL',
          target.caseId,
        );
        await submit(caseId, requestId);
        const written = await footprint(caseId);

        await expect(
          legal.review(
            caseId,
            requestId,
            {
              ...(await version(caseId, requestId)),
              approve: true,
              note: 'no capability',
            },
            asAuthor(),
          ),
        ).rejects.toMatchObject({
          message: 'Governance operation capability required',
        });
        expect(await footprint(caseId)).toEqual(written);
        expect((await requestOf(requestId)).status).toBe('SUBMITTED');
      });

      it('a request that was submitted but not approved cannot be executed', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        const requestId = await draft(
          caseId,
          documentId,
          'SUSPEND_INITIAL',
          target.caseId,
        );
        await submit(caseId, requestId);
        const written = await footprint(caseId);

        await expect(
          legal.execute(
            caseId,
            requestId,
            await version(caseId, requestId),
            asAuthor(),
          ),
        ).rejects.toMatchObject({ message: 'Exact approved request required' });
        expect(await footprint(caseId)).toEqual(written);
      });

      it('an action whose source state is not the case state can be drafted but not submitted, and the capabilities say why', async () => {
        const { caseId, documentId } = await fixture('TAM_DINH_CHI', null);
        const target = await fixture('TAM_DINH_CHI', null);
        const requestId = await draft(
          caseId,
          documentId,
          'SUSPEND_INITIAL',
          target.caseId,
        );
        const written = await footprint(caseId);

        await expect(submit(caseId, requestId)).rejects.toMatchObject({
          message: 'Action source state/phase mismatch',
        });
        expect(await footprint(caseId)).toEqual(written);
        expect((await requestOf(requestId)).status).toBe('DRAFT');

        const capabilities = (await legal.actionCapabilities(
          caseId,
          asAuthor(),
        )) as {
          data: {
            actions: { code: string; allowed: boolean; reasons: string[] }[];
          };
        };
        const entry = capabilities.data.actions.find(
          (a) => a.code === 'SUSPEND_INITIAL',
        );
        expect(entry?.allowed).toBe(false);
        expect(entry?.reasons).toContain('SOURCE_STATUS_MISMATCH');
      });

      it('DISCONTINUE_EXPIRED without an executed REVIEW_EXPIRY is refused at submission, and the capabilities say why', async () => {
        const { caseId, documentId } = await fixture('TAM_DINH_CHI', null);
        const target = await fixture('TAM_DINH_CHI', null);
        const requestId = await draft(
          caseId,
          documentId,
          'DISCONTINUE_EXPIRED',
          target.caseId,
        );
        const written = await footprint(caseId);

        await expect(submit(caseId, requestId)).rejects.toMatchObject({
          message: 'Persisted approved expiration evaluation required',
        });
        expect(await footprint(caseId)).toEqual(written);
        expect((await requestOf(requestId)).status).toBe('DRAFT');

        const capabilities = (await legal.actionCapabilities(
          caseId,
          asAuthor(),
        )) as {
          data: {
            actions: { code: string; allowed: boolean; reasons: string[] }[];
          };
        };
        const entry = capabilities.data.actions.find(
          (a) => a.code === 'DISCONTINUE_EXPIRED',
        );
        expect(entry?.allowed).toBe(false);
        expect(entry?.reasons).toContain(
          'APPROVED_EXPIRATION_EVALUATION_REQUIRED',
        );
      });
    });
  },
);
