import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  Case,
  CaseInvestigationPhase,
  CaseStatus,
  StayEntry,
} from '@prisma/client';
import { LyDoKhongKhoiTo, LyDoTamDinhChiVuAn } from '@prisma/client';
import { AuditService } from '../../audit/audit.service';
import {
  ensurePermissions,
  openScratchDatabase,
  type EnsuredPermissions,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import { RecordingStayAlerts } from '../../common/testing/recording-stay-alerts';
import { DeadlineRulesService } from '../../deadline-rules/deadline-rules.service';
import { RecordDeadlineWriter } from '../../processing-flow/records/record-deadline-writer.service';
import {
  STAY_AUDIT,
  STAY_ERROR,
} from '../../stay-register/stay-register.codes';
import { STAY_DIRECTORY_TYPE } from '../../stay-register/stay-directory-types';
import { StayLimitationService } from '../../stay-register/stay-limitation.service';
import { pendingActionsOf } from '../../stay-register/stay-pending-action';
import { StayCaseActionService } from '../../stay-register/stay-case-action.service';
import { StayRegisterService } from '../../stay-register/stay-register.service';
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
 *
 * WHAT THE SUSPENSION REGISTER ADDED (Task 36; SPEC AC-27, AC-30, AC-98, K-03, BR-04, BR-21), and nothing else changed:
 *   executing SUSPEND_* / DISCONTINUE_* opens an ACTIVE entry of the case (source FROM_CASE, the status AND the
 *   investigation phase before) in the suspension / discontinuation register, and the legacy columns of the case hold
 *   the entry's values; executing RESTORE_SUSPENDED closes the ACTIVE suspension entry RESTORED and writes the
 *   restoration columns; the executor is answered with the entry (id, code, register, and the limitation date the
 *   case held before, as a suggestion). A draft, a submission, a refusal write no entry. A fault in the register's door
 *   takes back the whole execution. The real register door runs (its audit service, rules and deadline writer).
 *   An action that does not suspend, discontinue or restore answers and writes exactly what it did before.
 *
 * WHAT TASK 37 CHANGED (SPEC AC-43, BR-33, L6.4, table 7.2): executing DISCONTINUE_EXPIRED ends the case's ACTIVE
 *   suspension entry MOVED_TO_DISCONTINUATION and opens a discontinuation entry naming it (`previousEntryId`), with the
 *   discontinuation columns of the case; the executor is answered with both. A case with no suspension entry (suspended
 *   before the register) gets a discontinuation entry of its own (BR-03).
 *
 * WHAT TASK 38 ADDED (SPEC AC-36, BR-05, BR-42, F3): the new action RESTORE_DISCONTINUED brings a discontinued case
 *   back to investigation in the RESTORED phase, its deadline calculated as RESTORE_SUSPENDED does, and closes the
 *   case's ACTIVE discontinuation entry RESTORED. It is usable only under a published rule version that names it: the
 *   version published before does not take it.
 *
 * WHAT TASK 110 ADDED (SPEC AC-92, AC-112, BR-33, K-06): the new action DISCONTINUE_SUSPENDED discontinues a suspended
 *   case on another ground than the limitation, moving its entry as DISCONTINUE_EXPIRED does, with no REVIEW_EXPIRY
 *   first. Its ground is a required choice among the reasons not to prosecute (`LyDoKhongKhoiTo`), kept on the entry;
 *   the expiry is refused. The written basis is not read to guess the ground.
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
  'SUSPEND_RESTORED',
  'RESTORE_DISCONTINUED',
  'DISCONTINUE_SUSPENDED',
] as const;
type UsedCode = (typeof USED)[number];

/** Only the two restorations move the deadline; every other action of this contract keeps it (`PRESERVE`). */
function deadlineEffectOf(code: string) {
  if (code !== 'RESTORE_SUSPENDED' && code !== 'RESTORE_DISCONTINUED')
    return { mode: 'PRESERVE' };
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
    let alerts: RecordingStayAlerts;
    let audit: AuditService;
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
      extra: Record<string, unknown> = {},
      ruleVersionId: string = ruleId,
    ) => {
      const record = await stored(caseId);
      // `extra.decision` changes cells of the decision; the rest of `extra` is added to the body.
      const { decision: decisionOver, ...rest } = extra;
      const request = (
        await legal.create(
          caseId,
          {
            requestKey: randomUUID(),
            expectedUpdatedAt: record.updatedAt.toISOString(),
            actionCode: code,
            ruleVersionId,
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
                ...(decisionOver as Record<string, unknown> | undefined),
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
              ...rest,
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
      extra: Record<string, unknown> = {},
    ) => {
      const requestId = await draft(
        caseId,
        documentId,
        code,
        targetCaseId,
        id.author,
        extra,
      );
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
    const entriesOf = (caseId: string) =>
      scratch.db.stayEntry.findMany({
        where: { caseId },
        orderBy: { createdAt: 'asc' },
      });
    /** The register's code counters of the year this suite's decisions are dated in (BR-25), both registers. */
    const counters = () =>
      scratch.db.stayCodeCounter.findMany({
        where: { year: Number(DAY.slice(0, 4)) },
        orderBy: { register: 'asc' },
        select: { register: true, lastNumber: true },
      });
    /** The entry the execution answered with, as the executor reads it (AC-98). */
    const answered = (result: unknown) =>
      (result as { data: { stayEntry?: Record<string, unknown> } }).data
        .stayEntry;
    /** The refusal of an action the rule version of the request does not take (AC-113): a 400 with its own code. */
    const notInPublishedRule = (actionCode: string) => ({
      status: 400,
      response: {
        code: 'ACTION_NOT_IN_PUBLISHED_RULE',
        details: [{ actionCode }],
      },
    });
    const requestsOf = (caseId: string) =>
      scratch.db.caseActionRequest.findMany({ where: { caseId } });
    /** Runs `during` with `field` of the case restricted: the pinned definition of the case. */
    const restricted = async (
      caseId: string,
      field: string,
      during: () => Promise<void>,
    ) => {
      const code = `${tag}-restricted-${randomUUID().slice(0, 8)}`;
      const definition = await scratch.db.caseFieldDefinitionVersion.create({
        data: {
          code,
          status: 'PUBLISHED',
          publishedAt: new Date(),
          authorId: id.author,
          contentHash: code,
          definition: {
            fields: [],
            fieldPolicies: [{ key: field, sensitivity: 'RESTRICTED' }],
          },
        },
      });
      await scratch.db.case.update({
        where: { id: caseId },
        data: { fieldDefinitionVersionId: definition.id },
      });
      try {
        await during();
      } finally {
        await scratch.db.case.update({
          where: { id: caseId },
          data: { fieldDefinitionVersionId: null },
        });
        await scratch.db.caseFieldDefinitionVersion.delete({
          where: { id: definition.id },
        });
      }
    };
    /** What a refused command was refused with: the code of the register and its details. */
    const refusal = async (promise: Promise<unknown>) => {
      const error = await promise.then(
        () => {
          throw new Error('expected the command to be refused');
        },
        (e: unknown) => e,
      );
      const http = error as { getResponse?: () => unknown };
      if (!http.getResponse) throw error;
      const body = http.getResponse() as {
        code: string;
        details: Record<string, unknown>[];
      };
      return { code: body.code, details: body.details };
    };
    /** The legacy suspension columns of a case against its entry (AC-30). */
    const expectSuspensionColumnsOf = (record: Case, entry: StayEntry) =>
      expect({
        soQuyetDinhTamDinhChi: record.soQuyetDinhTamDinhChi,
        ngayTamDinhChi: iso(record.ngayTamDinhChi),
        lyDoTamDinhChiVuAn: record.lyDoTamDinhChiVuAn,
        canCuTamDinhChiVuAn: record.canCuTamDinhChiVuAn,
        soLanTamDinhChi: record.soLanTamDinhChi,
        ngayHetThoiHieu: iso(record.ngayHetThoiHieu),
      }).toEqual({
        soQuyetDinhTamDinhChi: entry.decisionNumber,
        ngayTamDinhChi: iso(entry.decisionDate),
        lyDoTamDinhChiVuAn: entry.reasonCodes,
        canCuTamDinhChiVuAn: entry.legalBasisClause,
        soLanTamDinhChi: entry.sequenceNo,
        ngayHetThoiHieu: iso(entry.limitationEndsOn),
      });
    /** Everything the executed actions left behind, to compare before and after a refusal. */
    const footprint = async (caseId: string) => ({
      record: await stored(caseId),
      entries: await entriesOf(caseId),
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
        'read:SuspensionEntry',
        'read:DiscontinuationEntry',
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
      // A refusal names the entry that holds a case's place only to a person who may READ it (BR-18): everybody of this
      // suite reads the registers, within the team that holds the cases.
      const caseKeys = [
        'read:Case',
        'edit:Case',
        'read:SuspensionEntry',
        'read:DiscontinuationEntry',
      ];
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
      audit = new AuditService(db as never);
      alerts = new RecordingStayAlerts(db);
      legal = new LegalWorkflowService(
        db as never,
        core,
        undefined,
        new CaseEvidenceGovernanceService(
          db as never,
          core,
          new CaseFieldSchemaService(db as never, core),
        ),
        undefined,
        undefined,
        new StayRegisterService(
          audit,
          new DeadlineRulesService(db as never, audit, {} as never),
          new RecordDeadlineWriter(db as never, {} as never),
          db as never,
        ),
        new StayLimitationService(audit),
        alerts,
      );

      // The rule version the requests are pinned to must contain every action the suite uses: an action that is
      // absent from the pinned version is refused (PUBLISHED_RULE_REQUIRED / "Action absent from published rule").
      ruleId = await publishRule(tag, [...USED]);
    });

    /** A rule version naming `codes`, drafted and not yet checked; returns its id. */
    const draftRule = async (
      code: string,
      codes: readonly string[],
      authorId: string = id.author,
    ) => {
      const config = new CaseConfigurationService(scratch.db as never, core);
      const catalogued = CASE_ACTION_CATALOG.filter((a) =>
        codes.includes(a.code),
      );
      expect(catalogued.map((a) => a.code).sort()).toEqual([...codes].sort());
      const drafted = await config.create(
        'rules',
        {
          code,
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
        { actorId: authorId },
      );
      return drafted.data.id;
    };

    /** One step of the publication of a rule version, on the version as it is stored now. */
    const ruleStep = async (
      versionId: string,
      step: 'validate' | 'review' | 'publish',
      actorId: string,
    ) => {
      const { db } = scratch;
      const config = new CaseConfigurationService(db as never, core);
      const rule = await db.caseRuleVersion.findUniqueOrThrow({
        where: { id: versionId },
      });
      return config.transition(
        'rules',
        versionId,
        step,
        {
          expectedUpdatedAt: rule.updatedAt.toISOString(),
          expectedRevision: rule.revision,
        },
        { actorId },
      );
    };

    /** A rule version naming `codes`, drafted by the author, reviewed by a second person and published (BR-42). */
    const publishRule = async (code: string, codes: readonly string[]) => {
      const versionId = await draftRule(code, codes);
      await ruleStep(versionId, 'validate', id.author);
      await ruleStep(versionId, 'review', id.reviewer);
      await ruleStep(versionId, 'publish', id.publisher);
      return versionId;
    };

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
      // Every relation of a case is Restrict: children first, the case last. The entries of the register go first
      // (their accused and history rows go with them); an entry that continues another first, its link being Restrict.
      await db.stayEntry.deleteMany({
        where: { caseId: { in: mine }, previousEntryId: { not: null } },
      });
      await db.stayEntry.deleteMany({ where: { caseId: { in: mine } } });
      await db.subject.deleteMany({ where: { caseId: { in: mine } } });
      await db.directory.deleteMany({ where: { code: { startsWith: tag } } });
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
      await db.caseRuleVersion.deleteMany({
        where: { code: { startsWith: tag } },
      });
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
      it('SUSPEND_INITIAL: investigating (initial) becomes suspended, the suspension register gets its entry and the legacy suspension columns hold its values', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        const before = await stored(caseId);
        const { requestId, result } = await through(
          caseId,
          documentId,
          'SUSPEND_INITIAL',
          target.caseId,
        );
        const after = await stored(caseId);

        expect(after.status).toBe('TAM_DINH_CHI');
        expect(after.investigationPhase).toBeNull();
        // The whole write of the case: the new state, the rule it was governed by, the bookkeeping, and (added by the
        // register, AC-30) the legacy columns naming the suspension. As-is H3 had none of the last four.
        expect(changedColumns(before, after)).toEqual([
          'canCuTamDinhChiVuAn',
          'governanceRevision',
          'governanceRuleVersionId',
          'investigationPhase',
          'ngayTamDinhChi',
          'soLanTamDinhChi',
          'soQuyetDinhTamDinhChi',
          'status',
          'updatedAt',
        ]);

        // The entry appears at execution, with the status and phase the case had before (AC-27, BR-04).
        const entries = await entriesOf(caseId);
        expect(entries).toHaveLength(1);
        const [entry] = entries;
        // Its bell is asked for once the execution is committed (L9.1).
        expect(alerts.asked.map((run) => run.ids)).toContainEqual([entry.id]);
        expect(entry).toMatchObject({
          register: 'SUSPENSION',
          recordKind: 'CASE',
          source: 'FROM_CASE',
          status: 'ACTIVE',
          previousStatus: 'DANG_DIEU_TRA',
          previousInvestigationPhase: 'INITIAL',
          sequenceNo: 1,
          decisionNumber: `SYNTHETIC-${tag}-SUSPEND_INITIAL`,
          legalBasisClause: 'Specific synthetic provision',
          assignedTeamId: id.team,
          custodyOfficerId: id.investigator,
          createdById: id.author,
        });
        expect(iso(entry.decisionDate)).toBe(`${DAY}T00:00:00.000Z`);
        expect(entry.code).toMatch(/^TDC-2026-\d{5}$/);
        expectSuspensionColumnsOf(after, entry);
        expect(after.soLanTamDinhChi).toBe(1);
        // The executor sees the entry (AC-98); the case held no limitation date, so nothing is suggested.
        expect(answered(result)).toEqual({
          id: entry.id,
          code: entry.code,
          register: 'SUSPENSION',
          previousManualLimitation: null,
          previousRecordLimitation: null,
        });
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
        const { result } = await through(
          caseId,
          documentId,
          'DISCONTINUE_INITIAL',
          target.caseId,
        );
        const after = await stored(caseId);

        expect(after.status).toBe('DINH_CHI');
        expect(after.investigationPhase).toBeNull();
        // Added by the register (AC-30): the number and date of the discontinuation.
        expect(changedColumns(before, after)).toEqual([
          'governanceRevision',
          'governanceRuleVersionId',
          'investigationPhase',
          'ngayDinhChiVuAn',
          'ngayGiaiQuyet',
          'soQDDinhChiVuAn',
          'status',
          'updatedAt',
        ]);
        const entries = await entriesOf(caseId);
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
          register: 'DISCONTINUATION',
          source: 'FROM_CASE',
          status: 'ACTIVE',
          previousStatus: 'DANG_DIEU_TRA',
          previousInvestigationPhase: 'INITIAL',
          decisionNumber: `SYNTHETIC-${tag}-DISCONTINUE_INITIAL`,
        });
        expect(entries[0].code).toMatch(/^DC-2026-\d{5}$/);
        expect(after.soQDDinhChiVuAn).toBe(entries[0].decisionNumber);
        expect(iso(after.ngayDinhChiVuAn)).toBe(iso(entries[0].decisionDate));
        // The legacy counter counts suspensions only.
        expect(after.soLanTamDinhChi).toBe(before.soLanTamDinhChi);
        expect(answered(result)).toMatchObject({
          id: entries[0].id,
          code: entries[0].code,
          register: 'DISCONTINUATION',
        });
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
        const { result } = await through(
          caseId,
          documentId,
          'DISCONTINUE_EXPIRED',
          target.caseId,
        );
        const after = await stored(caseId);

        expect(after.status).toBe('DINH_CHI');
        expect(after.investigationPhase).toBeNull();
        // Changed by Task 37 (BR-03, BR-33): a case suspended before the register existed has no suspension entry to
        // move, and it still enters Đình chỉ through the door: a discontinuation entry is opened, linked to nothing, and
        // the discontinuation columns hold its values (AC-30). Before, the register was not touched.
        expect(changedColumns(before, after)).toEqual([
          'governanceRevision',
          'ngayDinhChiVuAn',
          'ngayGiaiQuyet',
          'soQDDinhChiVuAn',
          'status',
          'updatedAt',
        ]);
        const entries = await entriesOf(caseId);
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
          register: 'DISCONTINUATION',
          status: 'ACTIVE',
          previousStatus: 'TAM_DINH_CHI',
          previousEntryId: null,
          decisionNumber: `SYNTHETIC-${tag}-DISCONTINUE_EXPIRED`,
        });
        expect(after.soQDDinhChiVuAn).toBe(entries[0].decisionNumber);
        expect(answered(result)).toMatchObject({
          id: entries[0].id,
          code: entries[0].code,
          register: 'DISCONTINUATION',
        });
        expect(answered(result)).not.toHaveProperty('previousEntry');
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
        const { requestId, result } = await through(
          caseId,
          documentId,
          'RESTORE_SUSPENDED',
          target.caseId,
        );
        const after = await stored(caseId);

        // A case suspended before the register existed has no entry to close: it is restored as before, the register
        // untouched and the answer the same (the lifecycle below closes an entry the register holds).
        expect(await entriesOf(caseId)).toEqual([]);
        expect(answered(result)).toBeUndefined();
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
        const { result } = await through(
          caseId,
          documentId,
          'CONCLUDE_INITIAL',
          target.caseId,
        );
        const after = await stored(caseId);

        // Not a register action (AC-R04): no entry, and the answer carries no register key.
        expect(await entriesOf(caseId)).toEqual([]);
        expect(Object.keys((result as { data: object }).data).sort()).toEqual([
          'decision',
          'relation',
          'requestId',
        ]);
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
        const { result } = await through(
          caseId,
          documentId,
          'RESTORE_SUSPENDED',
          target.caseId,
        );
        const after = await stored(caseId);

        // The restoration closes the entry the suspension opened (K-03) and writes the restoration columns (AC-30).
        const entries = await entriesOf(caseId);
        expect(entries).toHaveLength(1);
        const [entry] = entries;
        expect(entry).toMatchObject({
          register: 'SUSPENSION',
          status: 'RESTORED',
          restoreDecisionNumber: `SYNTHETIC-${tag}-RESTORE_SUSPENDED`,
          restoreBasis: 'Specific synthetic provision',
        });
        expect(iso(entry.restoreDecisionDate)).toBe(`${DAY}T00:00:00.000Z`);
        expect(entry.endedAt).not.toBeNull();
        expect({
          soQuyetDinhPhucHoi: after.soQuyetDinhPhucHoi,
          ngayPhucHoi: iso(after.ngayPhucHoi),
          canCuPhucHoiVuAn: after.canCuPhucHoiVuAn,
        }).toEqual({
          soQuyetDinhPhucHoi: entry.restoreDecisionNumber,
          ngayPhucHoi: iso(entry.restoreDecisionDate),
          canCuPhucHoiVuAn: entry.restoreBasis,
        });
        expect(answered(result)).toEqual({
          id: entry.id,
          code: entry.code,
          register: 'SUSPENSION',
        });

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
        const review = await through(
          caseId,
          documentId,
          'REVIEW_EXPIRY',
          target.caseId,
        );
        // Task 112 (AC-43, BR-12, F1): the evaluation marks the entry, which stays ACTIVE, and the case stays suspended.
        expect((await stored(caseId)).status).toBe('TAM_DINH_CHI');
        const [marked] = await entriesOf(caseId);
        expect(await entriesOf(caseId)).toHaveLength(1);
        expect(marked).toMatchObject({
          register: 'SUSPENSION',
          status: 'ACTIVE',
          endedAt: null,
          expiryConfirmed: true,
          expiryDecisionNumber: `SYNTHETIC-${tag}-REVIEW_EXPIRY`,
          expiryResult: 'EXPIRED_VERIFIED',
          expiryReason: 'Specific synthetic provision',
        });
        expect(iso(marked.expiryDecisionDate)).toBe(`${DAY}T00:00:00.000Z`);
        expect(answered(review.result)).toEqual({
          id: marked.id,
          code: marked.code,
          register: 'SUSPENSION',
        });
        const { result } = await through(
          caseId,
          documentId,
          'DISCONTINUE_EXPIRED',
          target.caseId,
        );
        const after = await stored(caseId);

        expect([after.status, after.investigationPhase]).toEqual([
          'DINH_CHI',
          null,
        ]);
        // Changed by Task 37 (SPEC AC-43, BR-33, L6.4, table 7.2; it was pinned "suspension entry still ACTIVE" before):
        // executing DISCONTINUE_EXPIRED ends the suspension entry "Chuyển đình chỉ" and opens a discontinuation entry
        // that names it, in the execution's transaction. The case holds one ACTIVE entry, in the discontinuation
        // register (BR-02, BR-03).
        const [suspension, discontinuation] = await entriesOf(caseId);
        expect(
          (await entriesOf(caseId)).map((e) => [e.register, e.status]),
        ).toEqual([
          ['SUSPENSION', 'MOVED_TO_DISCONTINUATION'],
          ['DISCONTINUATION', 'ACTIVE'],
        ]);
        expect(suspension.endedAt).not.toBeNull();
        expect(discontinuation).toMatchObject({
          previousEntryId: suspension.id,
          previousStatus: 'TAM_DINH_CHI',
          decisionNumber: `SYNTHETIC-${tag}-DISCONTINUE_EXPIRED`,
          legalBasisClause: 'Specific synthetic provision',
        });
        expect(
          await scratch.db.stayEntry.findUniqueOrThrow({
            where: { id: suspension.id },
            select: { continuedBy: { select: { id: true } } },
          }),
        ).toEqual({ continuedBy: { id: discontinuation.id } });
        expect(after.soQDDinhChiVuAn).toBe(discontinuation.decisionNumber);
        expect(iso(after.ngayDinhChiVuAn)).toBe(
          iso(discontinuation.decisionDate),
        );
        // The executor is answered with the new entry and the one it continues, for the two links (AC-43, AC-98).
        expect(answered(result)).toEqual({
          id: discontinuation.id,
          code: discontinuation.code,
          register: 'DISCONTINUATION',
          previousEntry: { id: suspension.id, code: suspension.code },
          previousManualLimitation: null,
          previousRecordLimitation: null,
        });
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
    describe('the restoration of a discontinued case, RESTORE_DISCONTINUED (AC-36, BR-05, BR-42)', () => {
      it('discontinue then restore: the case is investigated again in the RESTORED phase, its discontinuation entry is RESTORED', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        await through(caseId, documentId, 'DISCONTINUE_INITIAL', target.caseId);
        const before = await stored(caseId);
        const { requestId, result } = await through(
          caseId,
          documentId,
          'RESTORE_DISCONTINUED',
          target.caseId,
        );
        const after = await stored(caseId);

        expect([after.status, after.investigationPhase]).toEqual([
          'DANG_DIEU_TRA',
          'RESTORED',
        ]);
        const entries = await entriesOf(caseId);
        expect(entries).toHaveLength(1);
        const [entry] = entries;
        expect(entry).toMatchObject({
          register: 'DISCONTINUATION',
          status: 'RESTORED',
          restoreDecisionNumber: `SYNTHETIC-${tag}-RESTORE_DISCONTINUED`,
          restoreBasis: 'Specific synthetic provision',
        });
        expect(iso(entry.restoreDecisionDate)).toBe(`${DAY}T00:00:00.000Z`);
        expect(entry.endedAt).not.toBeNull();
        // The restoration columns of the case hold the entry's values (AC-30).
        expect({
          soQuyetDinhPhucHoi: after.soQuyetDinhPhucHoi,
          ngayPhucHoi: iso(after.ngayPhucHoi),
          canCuPhucHoiVuAn: after.canCuPhucHoiVuAn,
        }).toEqual({
          soQuyetDinhPhucHoi: entry.restoreDecisionNumber,
          ngayPhucHoi: iso(entry.restoreDecisionDate),
          canCuPhucHoiVuAn: entry.restoreBasis,
        });
        expect(answered(result)).toEqual({
          id: entry.id,
          code: entry.code,
          register: 'DISCONTINUATION',
        });
        // The deadline moves as for a restoration from Tạm đình chỉ: one month from 2026-10-01, rolled to Monday.
        expect(iso(after.deadline)).toBe('2026-11-02T16:59:59.999Z');
        expect(changedColumns(before, after)).toEqual([
          'canCuPhucHoiVuAn',
          'deadline',
          'governanceRevision',
          'investigationPhase',
          'ngayGiaiQuyet',
          'ngayPhucHoi',
          'soQuyetDinhPhucHoi',
          'status',
          'updatedAt',
        ]);
        // Leaving Đình chỉ for an open status takes back the resolution date it set.
        expect(after.ngayGiaiQuyet).toBeNull();
        expect(await statusChain(caseId, 'DANG_DIEU_TRA')).toEqual([
          ['DANG_DIEU_TRA', 'DINH_CHI'],
          ['DINH_CHI', 'DANG_DIEU_TRA'],
        ]);
        const rows = await decisions(caseId);
        expect(rows.map((d) => d.type).sort()).toEqual([
          'DISCONTINUE_INITIAL',
          'RESTORE_DISCONTINUED',
        ]);
        expect(
          rows.find((d) => d.type === 'RESTORE_DISCONTINUED'),
        ).toMatchObject({ requestId });
        expect(
          await scratch.db.auditLog.count({
            where: {
              action: STAY_AUDIT.ENTRY_RESTORED,
              subjectId: entry.id,
            },
          }),
        ).toBe(1);
      });

      it('after DISCONTINUE_EXPIRED, the restoration closes the discontinuation entry; the suspension entry it continues stays moved', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        await through(caseId, documentId, 'SUSPEND_INITIAL', target.caseId);
        await through(caseId, documentId, 'REVIEW_EXPIRY', target.caseId);
        await through(caseId, documentId, 'DISCONTINUE_EXPIRED', target.caseId);
        await through(
          caseId,
          documentId,
          'RESTORE_DISCONTINUED',
          target.caseId,
        );

        expect(
          (await entriesOf(caseId)).map((e) => [e.register, e.status]),
        ).toEqual([
          ['SUSPENSION', 'MOVED_TO_DISCONTINUATION'],
          ['DISCONTINUATION', 'RESTORED'],
        ]);
        expect([
          (await stored(caseId)).status,
          (await stored(caseId)).investigationPhase,
        ]).toEqual(['DANG_DIEU_TRA', 'RESTORED']);
      });

      it('a case discontinued before the register existed is restored as before, the register untouched', async () => {
        const { caseId, documentId } = await fixture('DINH_CHI', null);
        const target = await fixture('DINH_CHI', null);
        const { result } = await through(
          caseId,
          documentId,
          'RESTORE_DISCONTINUED',
          target.caseId,
        );
        const after = await stored(caseId);

        expect(await entriesOf(caseId)).toEqual([]);
        expect(answered(result)).toBeUndefined();
        expect([after.status, after.investigationPhase]).toEqual([
          'DANG_DIEU_TRA',
          'RESTORED',
        ]);
      });

      it('a case that is not discontinued (a suspended one) can be drafted but not submitted, and the capabilities say why', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        await through(caseId, documentId, 'SUSPEND_INITIAL', target.caseId);
        const requestId = await draft(
          caseId,
          documentId,
          'RESTORE_DISCONTINUED',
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
          (a) => a.code === 'RESTORE_DISCONTINUED',
        );
        expect(entry?.allowed).toBe(false);
        expect(entry?.reasons).toContain('SOURCE_STATUS_MISMATCH');
      });

      it('a restoration dated before the discontinuation it ends is refused at submission, with the field (BR-05)', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        await through(caseId, documentId, 'DISCONTINUE_INITIAL', target.caseId);
        const requestId = await draft(
          caseId,
          documentId,
          'RESTORE_DISCONTINUED',
          target.caseId,
          id.author,
          { decision: { date: '2026-09-01' } },
        );
        const written = await footprint(caseId);

        expect(await refusal(submit(caseId, requestId))).toMatchObject({
          code: STAY_ERROR.RESTORE_DATE_BEFORE_DECISION,
        });
        expect(await footprint(caseId)).toEqual(written);
        expect((await requestOf(requestId)).status).toBe('DRAFT');
      });

      it('a discontinuation entry whose limitation has run out is refused at submission, as in the suspension register (BR-32, AC-91)', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        // Any number of years of the settings ends long before today, counted from 1990.
        await through(
          caseId,
          documentId,
          'DISCONTINUE_INITIAL',
          target.caseId,
          {
            register: { severity: 'IT_NGHIEM_TRONG', occurredOn: '1990-01-01' },
          },
        );
        const requestId = await draft(
          caseId,
          documentId,
          'RESTORE_DISCONTINUED',
          target.caseId,
        );
        const written = await footprint(caseId);

        await expect(submit(caseId, requestId)).rejects.toMatchObject({
          code: STAY_ERROR.RESTORE_LIMITATION_EXPIRED,
        });
        expect(await footprint(caseId)).toEqual(written);
        expect((await requestOf(requestId)).status).toBe('DRAFT');
      });

      it('the rule version published before, which does not name the action, does not take it: nothing is drafted (F3, BR-42)', async () => {
        const before = await publishRule(
          `${tag}-before`,
          USED.filter((code) => code !== 'RESTORE_DISCONTINUED'),
        );
        const { caseId, documentId } = await fixture('DINH_CHI', null);
        const target = await fixture('DINH_CHI', null);
        const written = await footprint(caseId);

        await expect(
          draft(
            caseId,
            documentId,
            'RESTORE_DISCONTINUED',
            target.caseId,
            id.author,
            {},
            before,
          ),
        ).rejects.toMatchObject(notInPublishedRule('RESTORE_DISCONTINUED'));
        expect(await footprint(caseId)).toEqual(written);
        expect(await requestsOf(caseId)).toEqual([]);
        // Only a version that names the action is offered for it; the one published before is not.
        const capabilities = (await legal.actionCapabilities(
          caseId,
          asAuthor(),
        )) as {
          data: { actions: { code: string; ruleVersionIds: string[] }[] };
        };
        const offered = capabilities.data.actions.find(
          (a) => a.code === 'RESTORE_DISCONTINUED',
        )!.ruleVersionIds;
        expect(offered).toContain(ruleId);
        expect(offered).not.toContain(before);
      });
    });

    // ---------------------------------------------------------------------------------------------------------------
    describe('the discontinuation of a suspended case on another ground, DISCONTINUE_SUSPENDED (AC-92, AC-112, BR-33)', () => {
      const GROUND = 'Hành vi không cấu thành tội phạm';
      const CHOSEN = LyDoKhongKhoiTo.HANH_VI_KHONG_CAU_THANH_TOI_PHAM;
      const onGround = {
        decision: { legalBasis: GROUND },
        register: { reasonCodes: [CHOSEN] },
      };
      const suspendedByAction = async () => {
        const made = await fixture('DANG_DIEU_TRA', 'INITIAL');
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        await through(
          made.caseId,
          made.documentId,
          'SUSPEND_INITIAL',
          target.caseId,
        );
        return { ...made, targetCaseId: target.caseId };
      };

      it('submit, approve, execute: the suspension entry ends moved, a discontinuation entry continues it, the columns of the case are written', async () => {
        const { caseId, documentId, targetCaseId } = await suspendedByAction();
        const requestId = await draft(
          caseId,
          documentId,
          'DISCONTINUE_SUSPENDED',
          targetCaseId,
          id.author,
          onGround,
        );
        await submit(caseId, requestId);
        const waiting = await footprint(caseId);
        // Waiting for the second person: nothing moved, and the action cannot be executed (two-person rule).
        expect(waiting.entries.map((e) => [e.register, e.status])).toEqual([
          ['SUSPENSION', 'ACTIVE'],
        ]);
        await expect(
          legal.execute(
            caseId,
            requestId,
            await version(caseId, requestId),
            asAuthor(),
          ),
        ).rejects.toMatchObject({ message: 'Exact approved request required' });
        expect(await footprint(caseId)).toEqual(waiting);
        await review(caseId, requestId, true);
        const { result } = await execute(caseId, requestId);

        const after = await stored(caseId);
        expect([after.status, after.investigationPhase]).toEqual([
          'DINH_CHI',
          null,
        ]);
        const [suspension, discontinuation] = await entriesOf(caseId);
        expect(
          (await entriesOf(caseId)).map((e) => [e.register, e.status]),
        ).toEqual([
          ['SUSPENSION', 'MOVED_TO_DISCONTINUATION'],
          ['DISCONTINUATION', 'ACTIVE'],
        ]);
        expect(suspension.endedAt).not.toBeNull();
        expect(discontinuation).toMatchObject({
          previousEntryId: suspension.id,
          previousStatus: 'TAM_DINH_CHI',
          decisionNumber: `SYNTHETIC-${tag}-DISCONTINUE_SUSPENDED`,
          legalBasisClause: GROUND,
          reasonCodes: [CHOSEN],
        });
        expect(
          await scratch.db.stayEntry.findUniqueOrThrow({
            where: { id: suspension.id },
            select: { continuedBy: { select: { id: true } } },
          }),
        ).toEqual({ continuedBy: { id: discontinuation.id } });
        expect(after.soQDDinhChiVuAn).toBe(discontinuation.decisionNumber);
        expect(iso(after.ngayDinhChiVuAn)).toBe(`${DAY}T00:00:00.000Z`);
        expect(answered(result)).toMatchObject({
          id: discontinuation.id,
          code: discontinuation.code,
          register: 'DISCONTINUATION',
          previousEntry: { id: suspension.id, code: suspension.code },
        });
        expect(await statusChain(caseId, 'DANG_DIEU_TRA')).toEqual([
          ['DANG_DIEU_TRA', 'TAM_DINH_CHI'],
          ['TAM_DINH_CHI', 'DINH_CHI'],
        ]);
        expect((await decisions(caseId)).map((d) => d.type).sort()).toEqual([
          'DISCONTINUE_SUSPENDED',
          'SUSPEND_INITIAL',
        ]);
      });

      it('a case suspended before the register existed gets a discontinuation entry of its own (BR-03)', async () => {
        const { caseId, documentId } = await fixture('TAM_DINH_CHI', null);
        const target = await fixture('TAM_DINH_CHI', null);
        const { result } = await through(
          caseId,
          documentId,
          'DISCONTINUE_SUSPENDED',
          target.caseId,
          onGround,
        );
        const entries = await entriesOf(caseId);

        expect(entries.map((e) => [e.register, e.status])).toEqual([
          ['DISCONTINUATION', 'ACTIVE'],
        ]);
        expect(entries[0].previousEntryId).toBeNull();
        expect(answered(result)).toMatchObject({ id: entries[0].id });
        expect((await stored(caseId)).status).toBe('DINH_CHI');
      });

      // BR-18: nothing over an empty column is what the server worked out, not a write anybody asked for.
      it('an action that leaves an empty restricted column empty is not refused', async () => {
        const { caseId, documentId } = await fixture('TAM_DINH_CHI', null);
        const target = await fixture('TAM_DINH_CHI', null);
        await restricted(caseId, 'investigationPhase', async () => {
          await through(
            caseId,
            documentId,
            'DISCONTINUE_SUSPENDED',
            target.caseId,
            onGround,
          );
        });
        expect((await stored(caseId)).status).toBe('DINH_CHI');
      });

      it.each([
        ['DANG_DIEU_TRA', 'INITIAL'],
        ['DINH_CHI', null],
      ] as const)(
        'a case in %s can be drafted but not submitted, with the code that says it is not suspended',
        async (status, phase) => {
          const { caseId, documentId } = await fixture(status, phase);
          const target = await fixture(status, phase);
          const requestId = await draft(
            caseId,
            documentId,
            'DISCONTINUE_SUSPENDED',
            target.caseId,
            id.author,
            onGround,
          );
          const written = await footprint(caseId);

          expect(await refusal(submit(caseId, requestId))).toMatchObject({
            code: STAY_ERROR.DISCONTINUE_CASE_NOT_SUSPENDED,
          });
          expect(await footprint(caseId)).toEqual(written);
          expect((await requestOf(requestId)).status).toBe('DRAFT');
          const capabilities = (await legal.actionCapabilities(
            caseId,
            asAuthor(),
          )) as {
            data: { actions: { code: string; reasons: string[] }[] };
          };
          expect(
            capabilities.data.actions.find(
              (a) => a.code === 'DISCONTINUE_SUSPENDED',
            )?.reasons,
          ).toContain('SOURCE_STATUS_MISMATCH');
        },
      );

      it.each([
        [
          'the expiry chosen as the ground is refused and leads to REVIEW_EXPIRY and DISCONTINUE_EXPIRED',
          { reasonCodes: [LyDoKhongKhoiTo.HET_THOI_HIEU] },
          {
            code: STAY_ERROR.DISCONTINUE_GROUND_IS_EXPIRY,
            details: [
              {
                field: 'reasonCodes',
                actions: ['REVIEW_EXPIRY', 'DISCONTINUE_EXPIRED'],
              },
            ],
          },
        ],
        [
          'no ground chosen is refused, whatever the written basis says',
          undefined,
          {
            code: STAY_ERROR.REQUIRED_FIELD_MISSING,
            details: [{ field: 'reasonCodes' }],
          },
        ],
        [
          'a ground of no catalogue is refused',
          { reasonCodes: ['CAN_CU_KHAC'] },
          {
            code: STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN,
            details: [{ field: 'reasonCodes' }],
          },
        ],
      ])('at submission, %s', async (_, register, refused) => {
        const { caseId, documentId, targetCaseId } = await suspendedByAction();
        const requestId = await draft(
          caseId,
          documentId,
          'DISCONTINUE_SUSPENDED',
          targetCaseId,
          id.author,
          { decision: { legalBasis: GROUND }, register },
        );
        const written = await footprint(caseId);

        expect(await refusal(submit(caseId, requestId))).toEqual(refused);
        expect(await footprint(caseId)).toEqual(written);
        expect((await requestOf(requestId)).status).toBe('DRAFT');
      });

      it.each(['number', 'date', 'legalBasis'])(
        'without the decision %s it is not submitted (AC-112)',
        async (cell) => {
          const { caseId, documentId, targetCaseId } =
            await suspendedByAction();
          const requestId = await draft(
            caseId,
            documentId,
            'DISCONTINUE_SUSPENDED',
            targetCaseId,
            id.author,
            { ...onGround, decision: { legalBasis: GROUND, [cell]: '' } },
          );
          const written = await footprint(caseId);

          await expect(submit(caseId, requestId)).rejects.toMatchObject({
            status: 400,
          });
          expect(await footprint(caseId)).toEqual(written);
        },
      );

      it('the rule version published before, which does not name the action, does not take it: nothing is drafted (F3, BR-42)', async () => {
        const before = await publishRule(
          `${tag}-before-dis`,
          USED.filter((code) => code !== 'DISCONTINUE_SUSPENDED'),
        );
        const { caseId, documentId } = await fixture('TAM_DINH_CHI', null);
        const target = await fixture('TAM_DINH_CHI', null);
        const written = await footprint(caseId);

        await expect(
          draft(
            caseId,
            documentId,
            'DISCONTINUE_SUSPENDED',
            target.caseId,
            id.author,
            onGround,
            before,
          ),
        ).rejects.toMatchObject(notInPublishedRule('DISCONTINUE_SUSPENDED'));
        expect(await footprint(caseId)).toEqual(written);
        expect(await requestsOf(caseId)).toEqual([]);
      });
    });

    // ---------------------------------------------------------------------------------------------------------------
    describe('publishing the rule version that names the two new actions (AC-113, BR-42, NF-05)', () => {
      const GROUND = {
        decision: { legalBasis: 'Hành vi không cấu thành tội phạm' },
        register: {
          reasonCodes: [LyDoKhongKhoiTo.HANH_VI_KHONG_CAU_THANH_TOI_PHAM],
        },
      };
      /** A day before every rule version of any suite: what the server answers when nothing names an action. */
      const BEFORE_ANY_RULE = '1990-01-01';
      const reasonsOf = async (caseId: string, code: string, asOf: string) => {
        const answer = (await legal.actionCapabilities(
          caseId,
          asAuthor(),
          undefined,
          asOf,
        )) as { data: { actions: { code: string; reasons: string[] }[] } };
        return answer.data.actions.find((a) => a.code === code)!.reasons;
      };
      /** A case brought to the state each new action starts from. */
      const startingCase = async (leadingAction: UsedCode) => {
        const made = await fixture('DANG_DIEU_TRA', 'INITIAL');
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        await through(
          made.caseId,
          made.documentId,
          leadingAction,
          target.caseId,
        );
        return { ...made, targetCaseId: target.caseId };
      };

      it('refused until a second person has reviewed it and it is published; then both can be filed', async () => {
        const filings = [
          {
            code: 'DISCONTINUE_SUSPENDED' as const,
            made: await startingCase('SUSPEND_INITIAL'),
            extra: GROUND,
          },
          {
            code: 'RESTORE_DISCONTINUED' as const,
            made: await startingCase('DISCONTINUE_INITIAL'),
            extra: {},
          },
        ];
        // Somebody who holds both capabilities drafts the version: only the second person rule stands in the way.
        const version = await draftRule(`${tag}-publish`, USED, id.dual);
        const refusedEverywhere = async () => {
          for (const { code, made, extra } of filings) {
            const written = await footprint(made.caseId);
            const drafted = await requestsOf(made.caseId);
            await expect(
              draft(
                made.caseId,
                made.documentId,
                code,
                made.targetCaseId,
                id.author,
                extra,
                version,
              ),
            ).rejects.toMatchObject(notInPublishedRule(code));
            expect(await footprint(made.caseId)).toEqual(written);
            expect(await requestsOf(made.caseId)).toEqual(drafted);
            expect(
              await reasonsOf(made.caseId, code, BEFORE_ANY_RULE),
            ).toContain('ACTION_NOT_IN_PUBLISHED_RULE');
          }
        };

        await refusedEverywhere();
        await ruleStep(version, 'validate', id.dual);
        await expect(ruleStep(version, 'review', id.dual)).rejects.toThrow(
          'Independent reviewer and validated revision required',
        );
        await refusedEverywhere();
        await ruleStep(version, 'review', id.reviewer);
        await refusedEverywhere();
        await ruleStep(version, 'publish', id.publisher);

        for (const { code, made, extra } of filings) {
          expect(
            await reasonsOf(made.caseId, code, EFFECTIVE_DAY),
          ).not.toContain('ACTION_NOT_IN_PUBLISHED_RULE');
          const requestId = await draft(
            made.caseId,
            made.documentId,
            code,
            made.targetCaseId,
            id.author,
            extra,
            version,
          );
          await submit(made.caseId, requestId);
          expect((await requestOf(requestId)).status).toBe('SUBMITTED');
        }
      });

      it('a request pinned to a version that lacks its action is refused at submission with the same code', async () => {
        const without = await publishRule(
          `${tag}-without-suspend`,
          USED.filter((code) => code !== 'SUSPEND_INITIAL'),
        );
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
          id.author,
          {},
          without,
        );
        const written = await footprint(caseId);

        await expect(submit(caseId, requestId)).rejects.toMatchObject({
          ...notInPublishedRule('SUSPEND_INITIAL'),
          message: 'Action absent from published rule',
        });
        expect(await footprint(caseId)).toEqual(written);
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
        // A refused action leaves no entry in the register (AC-27).
        expect(await entriesOf(caseId)).toEqual([]);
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
        // A submitted action has no entry yet (AC-27, V-15).
        expect(written.entries).toEqual([]);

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

    // ---------------------------------------------------------------------------------------------------------------
    describe('the register door inside the execution (AC-27, AC-30, AC-98, K-03)', () => {
      it('the register group of the action becomes the cells of the entry, and the shared cells of the case follow (BR-34)', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        const subject = await scratch.db.subject.create({
          data: { fullName: `${tag} accused`, caseId },
        });
        const { result } = await through(
          caseId,
          documentId,
          'SUSPEND_INITIAL',
          target.caseId,
          {
            register: {
              severity: 'NGHIEM_TRONG',
              occurredOn: '2025-12-20',
              custodyOfficerId: id.reviewer,
              reasonCodes: ['CHUA_XAC_DINH_BI_CAN'],
              accused: [
                {
                  fullName: `${tag} accused`,
                  birthYear: 1990,
                  subjectId: subject.id,
                },
                { fullName: 'Second accused' },
              ],
            },
          },
        );
        const after = await stored(caseId);
        const [entry] = await entriesOf(caseId);

        expect(entry).toMatchObject({
          severity: 'NGHIEM_TRONG',
          custodyOfficerId: id.reviewer,
          reasonCodes: ['CHUA_XAC_DINH_BI_CAN'],
        });
        expect(iso(entry.occurredOn)).toBe('2025-12-20T00:00:00.000Z');
        expect(
          (
            await scratch.db.stayEntryAccused.findMany({
              where: { entryId: entry.id },
              orderBy: { position: 'asc' },
            })
          ).map((a) => [a.fullName, a.birthYear, a.subjectId]),
        ).toEqual([
          [`${tag} accused`, 1990, subject.id],
          ['Second accused', null, null],
        ]);
        expect(after.capDoToiPham).toBe('NGHIEM_TRONG');
        expect(iso(after.ngayXayRa)).toBe('2025-12-20T00:00:00.000Z');
        // A severity and a day of the offence make the limitation computable: the case holds the entry's date.
        expect(entry.limitationEndsOn).not.toBeNull();
        expectSuspensionColumnsOf(after, entry);
        expect(answered(result)).toMatchObject({
          id: entry.id,
          code: entry.code,
        });
      });

      it('RESTORE_SUSPENDED of a case whose limitation has run out is refused at submission, and nothing is written (BR-32, AC-91)', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        // Any number of years of the settings ends long before today, counted from 1990.
        await through(caseId, documentId, 'SUSPEND_INITIAL', target.caseId, {
          register: { severity: 'IT_NGHIEM_TRONG', occurredOn: '1990-01-01' },
        });
        const requestId = await draft(
          caseId,
          documentId,
          'RESTORE_SUSPENDED',
          target.caseId,
        );
        const written = await footprint(caseId);

        // The register's own rule judges the request when it is submitted, not after two people approved it.
        await expect(submit(caseId, requestId)).rejects.toMatchObject({
          code: 'STAY_RESTORE_LIMITATION_EXPIRED',
        });
        expect(await footprint(caseId)).toEqual(written);
        expect((await requestOf(requestId)).status).toBe('DRAFT');
      });

      it('a limitation date typed on the case before is replaced by the entry and offered back to the executor as a suggestion', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        await scratch.db.case.update({
          where: { id: caseId },
          data: { ngayHetThoiHieu: new Date('2040-01-01T00:00:00.000Z') },
        });
        const { result } = await through(
          caseId,
          documentId,
          'SUSPEND_INITIAL',
          target.caseId,
        );
        const after = await stored(caseId);
        const [entry] = await entriesOf(caseId);

        // No severity and no day of the offence: the entry has no date, nor does the case (one value, AC-30).
        expect(entry.limitationEndsOn).toBeNull();
        expect(after.ngayHetThoiHieu).toBeNull();
        expect(answered(result)).toMatchObject({
          previousRecordLimitation: { date: '2040-01-01' },
          previousManualLimitation: null,
        });
        // The date replaced is kept with the entry's creation, not only offered once to the executor.
        const changes = await scratch.db.stayEntryChange.findMany({
          where: { entryId: entry.id },
        });
        expect(changes.map((c) => [c.kind, c.oldValue])).toEqual([
          ['CREATE', { recordLimitationEndsOn: '2040-01-01' }],
        ]);
      });

      it('suspended again after a restoration: "Lần thứ" 2, and a limitation set by hand on the entry before is only suggested', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        await through(caseId, documentId, 'SUSPEND_INITIAL', target.caseId);
        await through(caseId, documentId, 'RESTORE_SUSPENDED', target.caseId);
        const [first] = await entriesOf(caseId);
        // The limitation of the first entry was set by hand (as the register's edit would): the rule computes the next.
        await scratch.db.stayEntry.update({
          where: { id: first.id },
          data: {
            limitationMode: 'MANUAL',
            limitationEndsOn: new Date('2045-05-05T00:00:00.000Z'),
            limitationAdjustReason: 'Synthetic adjustment',
          },
        });
        const { result } = await through(
          caseId,
          documentId,
          'SUSPEND_RESTORED',
          target.caseId,
        );
        const after = await stored(caseId);
        const entries = await entriesOf(caseId);

        expect(entries.map((e) => [e.status, e.sequenceNo])).toEqual([
          ['RESTORED', 1],
          ['ACTIVE', 2],
        ]);
        expect(entries[1]).toMatchObject({
          previousStatus: 'DANG_DIEU_TRA',
          previousInvestigationPhase: 'RESTORED',
        });
        expect(after.soLanTamDinhChi).toBe(2);
        expectSuspensionColumnsOf(after, entries[1]);
        expect(answered(result)).toMatchObject({
          id: entries[1].id,
          previousManualLimitation: {
            entryId: first.id,
            code: first.code,
            endsOn: '2045-05-05',
            mode: 'MANUAL',
            reason: 'Synthetic adjustment',
          },
        });
      });

      it('no earlier limitation is suggested to an executor who may not read it (BR-18)', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        await through(caseId, documentId, 'SUSPEND_INITIAL', target.caseId);
        await through(caseId, documentId, 'RESTORE_SUSPENDED', target.caseId);
        const [first] = await entriesOf(caseId);
        await scratch.db.stayEntry.update({
          where: { id: first.id },
          data: {
            limitationMode: 'MANUAL',
            limitationEndsOn: new Date('2045-05-05T00:00:00.000Z'),
            limitationAdjustReason: 'Synthetic adjustment',
          },
        });
        const code = `${tag}-limitation-restricted`;
        const definition = await scratch.db.caseFieldDefinitionVersion.create({
          data: {
            code,
            status: 'PUBLISHED',
            publishedAt: new Date(),
            authorId: id.author,
            contentHash: code,
            definition: {
              fields: [],
              fieldPolicies: [
                { key: 'ngayHetThoiHieu', sensitivity: 'RESTRICTED' },
              ],
            },
          },
        });
        await scratch.db.case.update({
          where: { id: caseId },
          data: {
            fieldDefinitionVersionId: definition.id,
            ngayHetThoiHieu: new Date('2040-01-01T00:00:00.000Z'),
          },
        });
        try {
          const { result } = await through(
            caseId,
            documentId,
            'SUSPEND_RESTORED',
            target.caseId,
          );
          expect(answered(result)).toMatchObject({
            previousManualLimitation: null,
            previousRecordLimitation: null,
          });
        } finally {
          await scratch.db.case.update({
            where: { id: caseId },
            data: { fieldDefinitionVersionId: null },
          });
          await scratch.db.caseFieldDefinitionVersion.delete({
            where: { id: definition.id },
          });
        }
      });

      /** The author may read the restricted fields of the case while `during` runs. */
      const granted = async (caseId: string, during: () => Promise<void>) => {
        const grant = await scratch.db.caseGovernanceGrant.create({
          data: {
            caseId,
            granteeId: id.author,
            capabilities: ['read_sensitive'],
            startsAt: new Date('2020-01-01T00:00:00.000Z'),
            createdById: id.reviewer,
          },
        });
        try {
          await during();
        } finally {
          await scratch.db.caseGovernanceGrant.delete({
            where: { id: grant.id },
          });
        }
      };

      // BR-18: the door compares a restoration with cells of the entry; a refusal would tell the hidden one.
      it('a restoration is answered alike whatever the hidden decision date is', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        await through(caseId, documentId, 'SUSPEND_INITIAL', target.caseId);
        const [entry] = await entriesOf(caseId);
        await scratch.db.stayEntry.update({
          where: { id: entry.id },
          data: { decisionDate: new Date('2026-12-01T00:00:00.000Z') },
        });
        await restricted(caseId, 'ngayTamDinhChi', async () => {
          const requestId = await draft(
            caseId,
            documentId,
            'RESTORE_SUSPENDED',
            target.caseId,
          );
          await granted(caseId, async () => {
            await expect(submit(caseId, requestId)).rejects.toMatchObject({
              code: STAY_ERROR.RESTORE_DATE_BEFORE_DECISION,
            });
          });
          await submit(caseId, requestId);
          await review(caseId, requestId, true);
          await execute(caseId, requestId);
        });
        const [closed] = await entriesOf(caseId);
        expect(closed.status).toBe('RESTORED');
      });

      // BR-18, BR-32: the limitation cannot be checked for who may not read it, so they restore nothing, and the
      // refusal is the same for a limitation that has run out and for one that has not.
      it.each([
        ['RESTORE_SUSPENDED', 'SUSPEND_INITIAL'],
        ['RESTORE_DISCONTINUED', 'DISCONTINUE_INITIAL'],
      ] as const)(
        '%s: same answer for an expired and a live limitation, and only who may read it restores',
        async (action, opening) => {
          const unreadable = {
            code: 'STAY_RESTORE_LIMITATION_UNREADABLE',
            details: [],
          };
          for (const lapsed of [true, false]) {
            const { caseId, documentId } = await fixture(
              'DANG_DIEU_TRA',
              'INITIAL',
            );
            const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
            await through(caseId, documentId, opening, target.caseId);
            const [entry] = await entriesOf(caseId);
            await scratch.db.stayEntry.update({
              where: { id: entry.id },
              data: {
                limitationMode: 'MANUAL',
                limitationEndsOn: new Date(
                  `${lapsed ? '2000' : '2099'}-01-01T00:00:00.000Z`,
                ),
                limitationAdjustReason: 'Synthetic adjustment',
              },
            });
            await restricted(caseId, 'ngayHetThoiHieu', async () => {
              const requestId = await draft(
                caseId,
                documentId,
                action,
                target.caseId,
              );
              let written = await footprint(caseId);
              expect(await refusal(submit(caseId, requestId))).toEqual(
                unreadable,
              );
              expect(await footprint(caseId)).toEqual(written);

              if (lapsed) {
                await granted(caseId, async () => {
                  await expect(submit(caseId, requestId)).rejects.toMatchObject(
                    { code: STAY_ERROR.RESTORE_LIMITATION_EXPIRED },
                  );
                });
                expect(await footprint(caseId)).toEqual(written);
                return;
              }
              await granted(caseId, async () => {
                await submit(caseId, requestId);
                await review(caseId, requestId, true);
              });
              // Who executes is asked too, not only who submitted.
              written = await footprint(caseId);
              expect(await refusal(execute(caseId, requestId))).toEqual(
                unreadable,
              );
              expect(await footprint(caseId)).toEqual(written);
              await granted(caseId, async () => {
                await execute(caseId, requestId);
              });
              const [closed] = await entriesOf(caseId);
              expect(closed.status).toBe('RESTORED');
            });
          }
        },
      );

      // BR-18: the register group writes the case, so it is held to the field policy like any write of the case.
      it.each([
        ['capDoToiPham', () => ({ severity: 'IT_NGHIEM_TRONG' })],
        ['ngayXayRa', () => ({ occurredOn: '2019-01-02' })],
        ['assignedTeamId', () => ({ assignedTeamId: id.team })],
        ['investigatorId', () => ({ custodyOfficerId: id.investigator })],
        ['lyDoTamDinhChiVuAn', () => ({})],
      ] as [string, () => Record<string, string>][])(
        'the register group cannot write %s for who may not read it, right or wrong',
        async (field, group) => {
          const { caseId, documentId } = await fixture(
            'DANG_DIEU_TRA',
            'INITIAL',
          );
          const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
          const code = `${tag}-group-${field}`;
          const definition = await scratch.db.caseFieldDefinitionVersion.create(
            {
              data: {
                code,
                status: 'PUBLISHED',
                publishedAt: new Date(),
                authorId: id.author,
                contentHash: code,
                definition: {
                  fields: [],
                  fieldPolicies: [{ key: field, sensitivity: 'RESTRICTED' }],
                },
              },
            },
          );
          // The case already holds what the group sends: accepting it would confirm a guess.
          await scratch.db.case.update({
            where: { id: caseId },
            data: {
              fieldDefinitionVersionId: definition.id,
              capDoToiPham: 'IT_NGHIEM_TRONG',
              ngayXayRa: new Date('2019-01-02T00:00:00.000Z'),
            },
          });
          try {
            const requestId = await draft(
              caseId,
              documentId,
              'SUSPEND_INITIAL',
              target.caseId,
              id.author,
              {
                register: {
                  ...group(),
                  ...(field === 'lyDoTamDinhChiVuAn' && {
                    reasonCodes: [Object.values(LyDoTamDinhChiVuAn)[0]],
                  }),
                },
              },
            );
            const before = await stored(caseId);
            await expect(submit(caseId, requestId)).rejects.toMatchObject({
              status: 403,
              message: `Protected native field write: ${field}`,
            });
            expect(await stored(caseId)).toEqual(before);
            expect(await entriesOf(caseId)).toEqual([]);
            // With sensitive access to this case the same action goes through.
            const grant = await scratch.db.caseGovernanceGrant.create({
              data: {
                caseId,
                granteeId: id.author,
                capabilities: ['read_sensitive'],
                startsAt: new Date('2020-01-01T00:00:00.000Z'),
                createdById: id.reviewer,
              },
            });
            try {
              await submit(caseId, requestId);
            } finally {
              await scratch.db.caseGovernanceGrant.delete({
                where: { id: grant.id },
              });
            }
          } finally {
            await scratch.db.case.update({
              where: { id: caseId },
              data: { fieldDefinitionVersionId: null },
            });
            await scratch.db.caseFieldDefinitionVersion.delete({
              where: { id: definition.id },
            });
          }
        },
      );

      it('the door refusing what the group names refuses the submission, and later the execution takes back everything: case, decision, history, request, entry', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        const fileStatus = await scratch.db.directory.create({
          data: {
            type: STAY_DIRECTORY_TYPE.FILE_STATUS,
            code: `${tag}-FS`,
            name: `${tag} file status`,
          },
        });
        const draftWith = (fileStatusId: string) =>
          draft(
            caseId,
            documentId,
            'DISCONTINUE_INITIAL',
            target.caseId,
            id.author,
            {
              register: { fileStatusId },
            },
          );
        const unknown = await draftWith(randomUUID());
        expect(await refusal(submit(caseId, unknown))).toMatchObject({
          code: STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN,
          details: [{ field: 'fileStatusId' }],
        });
        expect((await requestOf(unknown)).status).toBe('DRAFT');

        // A file status that existed at approval and was retired before the execution: the door refuses then.
        const requestId = await draftWith(fileStatus.id);
        await submit(caseId, requestId);
        await review(caseId, requestId, true);
        await scratch.db.directory.update({
          where: { id: fileStatus.id },
          data: { isActive: false },
        });
        const written = await footprint(caseId);

        const error = await legal
          .execute(
            caseId,
            requestId,
            await version(caseId, requestId),
            asAuthor(),
          )
          .then(
            () => {
              throw new Error('expected the execution to be refused');
            },
            (e: { getResponse?: () => { code?: string } }) => e,
          );
        expect(error.getResponse?.()).toMatchObject({
          code: STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN,
        });
        expect(await footprint(caseId)).toEqual(written);
        expect((await requestOf(requestId)).status).toBe('APPROVED');
      });

      describe('what the register would refuse is refused at submission, with the field, before anyone approves', () => {
        /** Drafts `code` with the decision cells changed, submits it, and answers what the submission was refused with. */
        const refusedAtSubmit = async (
          caseId: string,
          documentId: string,
          code: UsedCode,
          targetCaseId: string,
          decisionOver: Record<string, unknown>,
        ) => {
          const requestId = await draft(
            caseId,
            documentId,
            code,
            targetCaseId,
            id.author,
            { decision: decisionOver },
          );
          const written = await footprint(caseId);
          const refused = await refusal(submit(caseId, requestId));
          expect(await footprint(caseId)).toEqual(written);
          expect((await requestOf(requestId)).status).toBe('DRAFT');
          return refused;
        };

        it('a decision number longer than the register keeps (BR-27)', async () => {
          const { caseId, documentId } = await fixture(
            'DANG_DIEU_TRA',
            'INITIAL',
          );
          const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
          expect(
            await refusedAtSubmit(
              caseId,
              documentId,
              'SUSPEND_INITIAL',
              target.caseId,
              { number: 'X'.repeat(51) },
            ),
          ).toEqual({
            code: STAY_ERROR.DECISION_NUMBER_TOO_LONG,
            details: [{ field: 'decisionNumber' }],
          });
        });

        it('a decision dated after today', async () => {
          const { caseId, documentId } = await fixture(
            'DANG_DIEU_TRA',
            'INITIAL',
          );
          const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
          expect(
            await refusedAtSubmit(
              caseId,
              documentId,
              'DISCONTINUE_INITIAL',
              target.caseId,
              { date: '2099-06-01' },
            ),
          ).toEqual({
            code: STAY_ERROR.DECISION_DATE_IN_FUTURE,
            details: [{ field: 'decisionDate' }],
          });
        });

        it('a decision dated before the case was received', async () => {
          const { caseId, documentId } = await fixture(
            'DANG_DIEU_TRA',
            'INITIAL',
          );
          const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
          await scratch.db.case.update({
            where: { id: caseId },
            data: { receiveDate: new Date('2026-11-01T00:00:00.000Z') },
          });
          expect(
            await refusedAtSubmit(
              caseId,
              documentId,
              'SUSPEND_INITIAL',
              target.caseId,
              {},
            ),
          ).toEqual({
            code: STAY_ERROR.DECISION_DATE_BEFORE_RECEIPT,
            details: [{ field: 'decisionDate' }],
          });
        });

        it('a restoration dated before the suspension it ends', async () => {
          const { caseId, documentId } = await fixture(
            'DANG_DIEU_TRA',
            'INITIAL',
          );
          const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
          await through(caseId, documentId, 'SUSPEND_INITIAL', target.caseId);
          expect(
            await refusedAtSubmit(
              caseId,
              documentId,
              'RESTORE_SUSPENDED',
              target.caseId,
              { date: '2026-09-01' },
            ),
          ).toMatchObject({ code: STAY_ERROR.RESTORE_DATE_BEFORE_DECISION });
        });

        it('what became wrong after the approval is still refused at execution, and nothing is written', async () => {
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
          await review(caseId, requestId, true);
          await scratch.db.case.update({
            where: { id: caseId },
            data: { receiveDate: new Date('2026-11-01T00:00:00.000Z') },
          });
          const written = await footprint(caseId);

          expect(
            await refusal(
              legal.execute(
                caseId,
                requestId,
                await version(caseId, requestId),
                asAuthor(),
              ),
            ),
          ).toEqual({
            code: STAY_ERROR.DECISION_DATE_BEFORE_RECEIPT,
            details: [{ field: 'decisionDate' }],
          });
          expect(await footprint(caseId)).toEqual(written);
          expect((await requestOf(requestId)).status).toBe('APPROVED');
        });

        it('a submission the register accepts leaves no entry, no code and no audit line behind', async () => {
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
          const audits = () =>
            scratch.db.auditLog.count({
              where: { userId: id.author, action: STAY_AUDIT.ENTRY_CREATED },
            });
          const auditsBefore = await audits();
          const countersBefore = await counters();
          await submit(caseId, requestId);
          expect(await entriesOf(caseId)).toEqual([]);
          expect(await audits()).toBe(auditsBefore);
          // The number the trial took for the code is given back with the savepoint: no hole in the register's codes.
          expect(await counters()).toEqual(countersBefore);
          expect((await requestOf(requestId)).status).toBe('SUBMITTED');
        });

        it('a discontinuation of a suspended case submitted leaves the suspension entry ACTIVE, and no entry, code or line behind', async () => {
          const { caseId, documentId } = await fixture(
            'DANG_DIEU_TRA',
            'INITIAL',
          );
          const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
          await through(caseId, documentId, 'SUSPEND_INITIAL', target.caseId);
          await through(caseId, documentId, 'REVIEW_EXPIRY', target.caseId);
          const requestId = await draft(
            caseId,
            documentId,
            'DISCONTINUE_EXPIRED',
            target.caseId,
          );
          const entriesBefore = await entriesOf(caseId);
          const countersBefore = await counters();
          // The register's own lines (creation, move): the submission writes its governance line as before.
          const registerLines = () =>
            scratch.db.auditLog.count({
              where: { userId: id.author, action: { startsWith: 'STAY_' } },
            });
          const linesBefore = await registerLines();
          await submit(caseId, requestId);
          expect(await entriesOf(caseId)).toEqual(entriesBefore);
          expect(entriesBefore.map((e) => [e.register, e.status])).toEqual([
            ['SUSPENSION', 'ACTIVE'],
          ]);
          expect(await counters()).toEqual(countersBefore);
          expect(await registerLines()).toBe(linesBefore);
          expect((await requestOf(requestId)).status).toBe('SUBMITTED');
        });

        it('a discontinuation of a suspended case dated after today is refused at submission', async () => {
          const { caseId, documentId } = await fixture(
            'DANG_DIEU_TRA',
            'INITIAL',
          );
          const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
          await through(caseId, documentId, 'SUSPEND_INITIAL', target.caseId);
          await through(caseId, documentId, 'REVIEW_EXPIRY', target.caseId);
          expect(
            await refusedAtSubmit(
              caseId,
              documentId,
              'DISCONTINUE_EXPIRED',
              target.caseId,
              { date: '2099-06-01' },
            ),
          ).toEqual({
            code: STAY_ERROR.DECISION_DATE_IN_FUTURE,
            details: [{ field: 'decisionDate' }],
          });
        });
      });

      it('a workflow wired without the register door refuses to execute a suspension rather than skip the register', async () => {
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
        await review(caseId, requestId, true);
        const written = await footprint(caseId);
        const db = scratch.db as never;
        const withoutDoor = new LegalWorkflowService(
          db,
          core,
          undefined,
          new CaseEvidenceGovernanceService(
            db,
            core,
            new CaseFieldSchemaService(db, core),
          ),
        );

        await expect(
          withoutDoor.execute(
            caseId,
            requestId,
            await version(caseId, requestId),
            asAuthor(),
          ),
        ).rejects.toThrow('Stay register door unavailable');
        expect(await footprint(caseId)).toEqual(written);
      });

      describe('what a case waits on, shown on its entry as "Đang chờ duyệt" (AC-35, AC-98, Task 39)', () => {
        const suspendedCase = async () => {
          const { caseId, documentId } = await fixture(
            'DANG_DIEU_TRA',
            'INITIAL',
          );
          const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
          const file = (code: UsedCode) =>
            draft(caseId, documentId, code, target.caseId);
          await through(caseId, documentId, 'SUSPEND_INITIAL', target.caseId);
          return { caseId, documentId, target, file };
        };
        /** The waiting action of the case's suspension entry, as the register's queries read it. */
        const waiting = async (caseId: string) => {
          const entry = await scratch.db.stayEntry.findFirstOrThrow({
            where: { caseId, register: 'SUSPENSION' },
          });
          return (await pendingActionsOf(scratch.db, [entry])).get(entry.id);
        };
        const suspensionEntry = (caseId: string) =>
          scratch.db.stayEntry.findFirstOrThrow({
            where: { caseId, register: 'SUSPENSION' },
          });

        it('a draft is not waiting; filed, then approved, the entry shows the action and stays ACTIVE', async () => {
          const { caseId, file } = await suspendedCase();
          const requestId = await file('RESTORE_SUSPENDED');
          expect(await waiting(caseId)).toBeUndefined();

          await submit(caseId, requestId);
          expect(await waiting(caseId)).toEqual({
            actionCode: 'RESTORE_SUSPENDED',
            status: 'SUBMITTED',
            requestId,
          });
          await review(caseId, requestId, true);
          expect(await waiting(caseId)).toMatchObject({
            actionCode: 'RESTORE_SUSPENDED',
            status: 'APPROVED',
          });
          expect((await suspensionEntry(caseId)).status).toBe('ACTIVE');
        });

        it('the label goes when the action is rejected: the entry is still ACTIVE', async () => {
          const { caseId, file } = await suspendedCase();
          const requestId = await file('RESTORE_SUSPENDED');
          await submit(caseId, requestId);
          expect(await waiting(caseId)).toBeDefined();

          await review(caseId, requestId, false);
          expect(await waiting(caseId)).toBeUndefined();
          expect((await suspensionEntry(caseId)).status).toBe('ACTIVE');
        });

        it('the label goes when the action is executed: a restoration closes the entry, REVIEW_EXPIRY keeps it ACTIVE without a label', async () => {
          const { caseId, file } = await suspendedCase();
          const expiry = await file('REVIEW_EXPIRY');
          await submit(caseId, expiry);
          expect(await waiting(caseId)).toMatchObject({
            actionCode: 'REVIEW_EXPIRY',
          });
          await review(caseId, expiry, true);
          await execute(caseId, expiry);
          expect(await waiting(caseId)).toBeUndefined();
          expect(await suspensionEntry(caseId)).toMatchObject({
            status: 'ACTIVE',
            expiryConfirmed: true,
          });

          const restore = await file('RESTORE_SUSPENDED');
          await submit(caseId, restore);
          expect(await waiting(caseId)).toMatchObject({
            actionCode: 'RESTORE_SUSPENDED',
          });
          await review(caseId, restore, true);
          await execute(caseId, restore);
          expect(await waiting(caseId)).toBeUndefined();
          expect((await suspensionEntry(caseId)).status).toBe('RESTORED');
        });

        it('the newest waiting action is the one shown', async () => {
          const { caseId, file } = await suspendedCase();
          const first = await file('REVIEW_EXPIRY');
          await submit(caseId, first);
          // Later in time: its `updatedAt` is the later one.
          const second = await file('RESTORE_SUSPENDED');
          await submit(caseId, second);

          expect(await waiting(caseId)).toMatchObject({
            actionCode: 'RESTORE_SUSPENDED',
            requestId: second,
          });
        });

        it('SUSPEND_* is refused at submission while the case holds an ACTIVE suspension entry, and the refusal names the entry (AC-35)', async () => {
          const { caseId, documentId, target } = await suspendedCase();
          const entry = await suspensionEntry(caseId);
          // The case is read as under investigation again while its entry is still ACTIVE.
          await scratch.db.case.update({
            where: { id: caseId },
            data: { status: 'DANG_DIEU_TRA', investigationPhase: 'INITIAL' },
          });
          const requestId = await draft(
            caseId,
            documentId,
            'SUSPEND_INITIAL',
            target.caseId,
          );
          const written = await footprint(caseId);

          expect(await refusal(submit(caseId, requestId))).toEqual({
            code: STAY_ERROR.RECORD_ALREADY_IN_REGISTER,
            details: [{ entryId: entry.id, code: entry.code }],
          });
          expect(await footprint(caseId)).toEqual(written);
          expect((await requestOf(requestId)).status).toBe('DRAFT');
        });

        it('a second SUSPEND_* is refused at submission while one waits for its decision or execution, and may be filed once that one is refused (AC-27, E-10)', async () => {
          const { caseId, documentId } = await fixture(
            'DANG_DIEU_TRA',
            'INITIAL',
          );
          const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
          const file = () =>
            draft(caseId, documentId, 'SUSPEND_INITIAL', target.caseId);
          const first = await file();
          const second = await file();
          await submit(caseId, first);
          const pending = {
            code: STAY_ERROR.SUSPENSION_ALREADY_PENDING,
            details: [{ requestId: first }],
          };

          expect(await refusal(submit(caseId, second))).toEqual(pending);
          await review(caseId, first, true);
          expect(await refusal(submit(caseId, second))).toEqual(pending);
          expect((await requestOf(second)).status).toBe('DRAFT');

          // Refused in its turn, the first waits for nobody any more.
          const third = await file();
          await scratch.db.caseActionRequest.update({
            where: { id: first },
            data: { status: 'REJECTED' },
          });
          await submit(caseId, third);
          expect((await requestOf(third)).status).toBe('SUBMITTED');
        });

        // The state of a case in the register is "Tạm đình chỉ": the refusal must still be the register's, with the entry.
        it('SUSPEND_* on a case that IS suspended is refused with the entry in force, not with the state of the case (AC-98)', async () => {
          const { caseId, documentId, target } = await suspendedCase();
          const entry = await suspensionEntry(caseId);
          const requestId = await draft(
            caseId,
            documentId,
            'SUSPEND_INITIAL',
            target.caseId,
          );
          const written = await footprint(caseId);

          expect(await refusal(submit(caseId, requestId))).toEqual({
            code: STAY_ERROR.RECORD_ALREADY_IN_REGISTER,
            details: [{ entryId: entry.id, code: entry.code }],
          });
          expect(await footprint(caseId)).toEqual(written);
          expect((await requestOf(requestId)).status).toBe('DRAFT');
        });
      });

      describe('the draft the register hands to a case under legal actions (Task 42, AC-41, AC-43)', () => {
        const waitingOf = async (caseId: string) => {
          const entry = await scratch.db.stayEntry.findFirstOrThrow({
            where: { caseId, register: 'SUSPENSION' },
          });
          return (await pendingActionsOf(scratch.db, [entry])).get(entry.id);
        };

        it('is a REVIEW_EXPIRY drafted by its author under the rule published last, with the decision typed; filed and executed it records the expiry on the entry', async () => {
          // Older published versions stay in force beside it: the draft takes the one published last, not any of them.
          const latest = await publishRule(`${tag}-latest`, [...USED]);
          const { caseId, documentId } = await fixture(
            'DANG_DIEU_TRA',
            'INITIAL',
          );
          const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
          await through(caseId, documentId, 'SUSPEND_INITIAL', target.caseId);
          const actions = new StayCaseActionService(
            scratch.db as never,
            { get: () => legal } as never,
          );

          const drafted = await actions.draft(
            caseId,
            'REVIEW_EXPIRY',
            {
              decision: {
                type: 'REVIEW_EXPIRY',
                number: `SYNTHETIC-${tag}-EXPIRY`,
                date: DAY,
                effectiveDate: EFFECTIVE_DAY,
                issuer: 'Synthetic authority',
                signatory: 'Synthetic signatory',
                legalBasis: 'Khoản 2 Điều 27',
                sourceDocumentId: documentId,
              },
              expirationEvaluation: 'EXPIRED_VERIFIED',
            },
            { id: id.author },
          );

          expect(drafted.actionCode).toBe('REVIEW_EXPIRY');
          expect(await requestOf(drafted.id)).toMatchObject({
            caseId,
            actionCode: 'REVIEW_EXPIRY',
            status: 'DRAFT',
            authorId: id.author,
            ruleVersionId: latest,
          });
          expect(await waitingOf(caseId)).toBeUndefined();
          await submit(caseId, drafted.id);
          expect(await waitingOf(caseId)).toMatchObject({
            actionCode: 'REVIEW_EXPIRY',
            requestId: drafted.id,
          });
          await review(caseId, drafted.id, true);
          await execute(caseId, drafted.id);
          expect(await waitingOf(caseId)).toBeUndefined();
          expect((await entriesOf(caseId))[0]).toMatchObject({
            status: 'ACTIVE',
            expiryConfirmed: true,
            expiryDecisionNumber: `SYNTHETIC-${tag}-EXPIRY`,
            expiryReason: 'Khoản 2 Điều 27',
          });
        });

        it('a case no published rule names the action for gets no draft: ACTION_NOT_IN_PUBLISHED_RULE', async () => {
          const { caseId } = await fixture('DANG_DIEU_TRA', 'INITIAL');
          const written = await footprint(caseId);
          const actions = new StayCaseActionService(
            scratch.db as never,
            { get: () => legal } as never,
          );

          await expect(
            actions.draft(caseId, 'NO_SUCH_ACTION', {}, { id: id.author }),
          ).rejects.toMatchObject(notInPublishedRule('NO_SUCH_ACTION'));
          expect(await footprint(caseId)).toEqual(written);
          expect(await requestsOf(caseId)).toEqual([]);
        });
      });

      describe('the expiry recorded on the suspension entry (AC-43, BR-12, F1)', () => {
        /** A case suspended by the action, so that it holds an ACTIVE suspension entry. */
        const suspendedCase = async () => {
          const { caseId, documentId } = await fixture(
            'DANG_DIEU_TRA',
            'INITIAL',
          );
          const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
          const act = (code: UsedCode) =>
            through(caseId, documentId, code, target.caseId);
          const file = (code: UsedCode, extra: Record<string, unknown> = {}) =>
            draft(caseId, documentId, code, target.caseId, id.author, extra);
          await act('SUSPEND_INITIAL');
          return { caseId, act, file };
        };
        const executeNow = async (caseId: string, requestId: string) =>
          legal.execute(
            caseId,
            requestId,
            await version(caseId, requestId),
            asAuthor(),
          );

        /** The history rows of the suspension entry that record or take off the expiry. */
        const expiryRows = (caseId: string) =>
          scratch.db.stayEntryChange.findMany({
            where: { entry: { caseId }, kind: { endsWith: '_EXPIRY' } },
            orderBy: { changedAt: 'asc' },
          });

        it('a replayed execution records once; a second evaluation of the same suspension keeps the first in its history', async () => {
          const { caseId, act, file } = await suspendedCase();
          const requestId = await file('REVIEW_EXPIRY');
          await submit(caseId, requestId);
          await review(caseId, requestId, true);
          const dto = await version(caseId, requestId);
          const result = await legal.execute(
            caseId,
            requestId,
            dto,
            asAuthor(),
          );
          expect(
            await legal.execute(caseId, requestId, dto, asAuthor()),
          ).toEqual(result);
          expect((await expiryRows(caseId)).map((row) => row.kind)).toEqual([
            'CONFIRM_EXPIRY',
          ]);

          await act('REVIEW_EXPIRY');
          const rows = await expiryRows(caseId);
          expect(rows.map((row) => row.kind)).toEqual([
            'CONFIRM_EXPIRY',
            'CONFIRM_EXPIRY',
          ]);
          expect(rows[1].oldValue).toEqual(rows[0].newValue);
        });

        it('a limitation moved to a day still running takes the confirmation off; the evaluation run again restores it', async () => {
          const { caseId, act, file } = await suspendedCase();
          await act('REVIEW_EXPIRY');
          await scratch.db.$transaction(async (tx) =>
            new StayLimitationService(audit).adjust(
              tx,
              await tx.stayEntry.findFirstOrThrow({ where: { caseId } }),
              {
                kind: 'MANUAL',
                endsOn: '2099-01-01',
                reason: 'Xác định lại tội danh',
                expectedUpdatedAt: new Date(),
              },
              { id: id.author },
            ),
          );
          expect((await entriesOf(caseId))[0].expiryConfirmed).toBe(false);
          const requestId = await file('DISCONTINUE_EXPIRED');
          expect((await refusal(submit(caseId, requestId))).code).toBe(
            STAY_ERROR.EXPIRY_NOT_CONFIRMED,
          );

          // BR-12: while the limitation is running the expiry cannot be recorded, whatever the reason given.
          const running = await file('REVIEW_EXPIRY');
          expect((await refusal(submit(caseId, running))).code).toBe(
            STAY_ERROR.EXPIRY_NOT_REACHED,
          );

          // Moved back to a day that has passed, the evaluation records it again.
          await scratch.db.$transaction(async (tx) =>
            new StayLimitationService(audit).adjust(
              tx,
              await tx.stayEntry.findFirstOrThrow({ where: { caseId } }),
              {
                kind: 'MANUAL',
                endsOn: '2001-01-01',
                reason: 'Xác định lại tội danh lần hai',
                expectedUpdatedAt: new Date(),
              },
              { id: id.author },
            ),
          );
          await act('REVIEW_EXPIRY');
          expect((await entriesOf(caseId))[0].expiryConfirmed).toBe(true);
          expect((await expiryRows(caseId)).map((row) => row.kind)).toEqual([
            'CONFIRM_EXPIRY',
            'CLEAR_EXPIRY',
            'CONFIRM_EXPIRY',
          ]);
        });

        /** What the limitation is computed from, sent with the discontinuation as its register group. */
        const LIMITATION_FACTS = [
          ['severity', { severity: 'DAC_BIET_NGHIEM_TRONG' }],
          ['occurredOn', { occurredOn: DAY }],
        ] as const;
        const factsRefused = (field: string) => ({
          code: STAY_ERROR.EXPIRY_FACTS_NOT_ACCEPTED,
          details: [{ field }],
        });

        it.each(LIMITATION_FACTS)(
          'DISCONTINUE_EXPIRED sent with %s is refused at submission',
          async (field, register) => {
            const { caseId, act, file } = await suspendedCase();
            await act('REVIEW_EXPIRY');
            const requestId = await file('DISCONTINUE_EXPIRED', { register });
            const written = await footprint(caseId);

            expect(await refusal(submit(caseId, requestId))).toEqual(
              factsRefused(field),
            );
            expect(await footprint(caseId)).toEqual(written);
            expect((await requestOf(requestId)).status).toBe('DRAFT');
          },
        );

        it.each(LIMITATION_FACTS)(
          'DISCONTINUE_EXPIRED already approved with %s is refused at execution, and nothing is written',
          async (field, register) => {
            const { caseId, act, file } = await suspendedCase();
            await act('REVIEW_EXPIRY');
            const requestId = await file('DISCONTINUE_EXPIRED', { register });
            // As a request approved before submission asked the door: the execution has to refuse it by itself.
            const unchecked = jest
              .spyOn(
                legal as unknown as { checkStayRegister: () => Promise<void> },
                'checkStayRegister',
              )
              .mockResolvedValue(undefined);
            try {
              await submit(caseId, requestId);
              await review(caseId, requestId, true);
            } finally {
              unchecked.mockRestore();
            }
            const written = await footprint(caseId);

            expect(await refusal(executeNow(caseId, requestId))).toEqual(
              factsRefused(field),
            );
            expect(await footprint(caseId)).toEqual(written);
            expect((await requestOf(requestId)).status).toBe('APPROVED');
          },
        );

        it('the facts are refused also for a case suspended before the register, which has no entry to move', async () => {
          const { caseId, act, file } = await suspendedCase();
          await act('REVIEW_EXPIRY');
          await scratch.db.stayEntry.deleteMany({ where: { caseId } });
          const requestId = await file('DISCONTINUE_EXPIRED', {
            register: { severity: 'DAC_BIET_NGHIEM_TRONG' },
          });
          const written = await footprint(caseId);

          expect(await refusal(submit(caseId, requestId))).toEqual(
            factsRefused('severity'),
          );
          expect(await footprint(caseId)).toEqual(written);
        });

        it('the rest of the register group still travels with DISCONTINUE_EXPIRED', async () => {
          const { caseId, act, file } = await suspendedCase();
          await act('REVIEW_EXPIRY');
          const requestId = await file('DISCONTINUE_EXPIRED', {
            register: { severity: null, custodyOfficerId: id.author },
          });
          await submit(caseId, requestId);
          await review(caseId, requestId, true);
          await executeNow(caseId, requestId);
          expect(
            (await entriesOf(caseId)).find(
              (e) => e.register === 'DISCONTINUATION',
            )!.custodyOfficerId,
          ).toBe(id.author);
        });

        it('a submitted or rejected evaluation leaves the entry as it was', async () => {
          const { caseId, file } = await suspendedCase();
          const before = await entriesOf(caseId);
          const requestId = await file('REVIEW_EXPIRY');
          await submit(caseId, requestId);
          expect(await entriesOf(caseId)).toEqual(before);
          await review(caseId, requestId, false);
          expect(await entriesOf(caseId)).toEqual(before);
          expect((await requestOf(requestId)).status).toBe('REJECTED');
          expect(before.map((e) => [e.status, e.expiryConfirmed])).toEqual([
            ['ACTIVE', false],
          ]);
        });

        it('an evaluation dated after today is refused at submission, with the field', async () => {
          const { caseId, file } = await suspendedCase();
          const requestId = await file('REVIEW_EXPIRY', {
            decision: { date: '2099-06-01' },
          });
          const written = await footprint(caseId);
          expect(await refusal(submit(caseId, requestId))).toEqual({
            code: STAY_ERROR.DECISION_DATE_IN_FUTURE,
            details: [{ field: 'decisionDate' }],
          });
          expect(await footprint(caseId)).toEqual(written);
        });

        it('an evaluation of an earlier suspension does not discontinue the next one: its own expiry has to be recorded', async () => {
          const { caseId, act, file } = await suspendedCase();
          await act('REVIEW_EXPIRY');
          await act('RESTORE_SUSPENDED');
          await act('SUSPEND_RESTORED');
          const current = (await entriesOf(caseId)).find(
            (e) => e.status === 'ACTIVE',
          )!;
          expect(current.expiryConfirmed).toBe(false);
          const requestId = await file('DISCONTINUE_EXPIRED');
          const written = await footprint(caseId);

          expect(await refusal(submit(caseId, requestId))).toEqual({
            code: STAY_ERROR.EXPIRY_NOT_CONFIRMED,
            details: [{ entryId: current.id, code: current.code }],
          });
          expect(await footprint(caseId)).toEqual(written);
          expect((await requestOf(requestId)).status).toBe('DRAFT');

          await act('REVIEW_EXPIRY');
          await act('DISCONTINUE_EXPIRED');
          expect((await stored(caseId)).status).toBe('DINH_CHI');
          expect(
            (await entriesOf(caseId)).map((e) => [e.register, e.status]),
          ).toEqual([
            ['SUSPENSION', 'RESTORED'],
            ['SUSPENSION', 'MOVED_TO_DISCONTINUATION'],
            ['DISCONTINUATION', 'ACTIVE'],
          ]);
        });

        it('a confirmation gone after the approval refuses the execution, and nothing is written', async () => {
          const { caseId, act, file } = await suspendedCase();
          await act('REVIEW_EXPIRY');
          const requestId = await file('DISCONTINUE_EXPIRED');
          await submit(caseId, requestId);
          await review(caseId, requestId, true);
          await scratch.db.stayEntry.updateMany({
            where: { caseId },
            data: { expiryConfirmed: false },
          });
          const written = await footprint(caseId);

          expect((await refusal(executeNow(caseId, requestId))).code).toBe(
            STAY_ERROR.EXPIRY_NOT_CONFIRMED,
          );
          expect(await footprint(caseId)).toEqual(written);
          expect((await requestOf(requestId)).status).toBe('APPROVED');
        });

        it('a fault in the door while it records takes back the whole execution', async () => {
          const { caseId, file } = await suspendedCase();
          const requestId = await file('REVIEW_EXPIRY');
          await submit(caseId, requestId);
          await review(caseId, requestId, true);
          const written = await footprint(caseId);
          let confirmedInTransaction: boolean | undefined;
          const original = audit.log.bind(audit) as AuditService['log'];
          const fault = jest
            .spyOn(audit, 'log')
            .mockImplementation(async (entry, tx): Promise<void> => {
              if (entry.action === STAY_AUDIT.ENTRY_EXPIRY_RECORDED) {
                confirmedInTransaction = (
                  await (tx as typeof scratch.db).stayEntry.findFirstOrThrow({
                    where: { caseId },
                  })
                ).expiryConfirmed;
                throw new Error('seeded fault recording the expiry');
              }
              return original(entry, tx);
            });
          try {
            await expect(executeNow(caseId, requestId)).rejects.toThrow(
              'seeded fault recording the expiry',
            );
          } finally {
            fault.mockRestore();
          }
          expect(confirmedInTransaction).toBe(true);
          expect(await footprint(caseId)).toEqual(written);
          expect((await requestOf(requestId)).status).toBe('APPROVED');
        });
      });

      it('a fault in the door after the entry is written takes back the whole execution, the entry included', async () => {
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
        await review(caseId, requestId, true);
        const written = await footprint(caseId);
        let entryWritten = false;
        const original = audit.log.bind(audit) as AuditService['log'];
        const fault = jest
          .spyOn(audit, 'log')
          .mockImplementation(async (entry, tx): Promise<void> => {
            if (entry.action === STAY_AUDIT.ENTRY_CREATED) {
              entryWritten =
                (await (tx as typeof scratch.db).stayEntry.count({
                  where: { caseId },
                })) === 1;
              throw new Error('seeded fault in the register door');
            }
            return original(entry, tx);
          });
        try {
          await expect(
            legal.execute(
              caseId,
              requestId,
              await version(caseId, requestId),
              asAuthor(),
            ),
          ).rejects.toThrow('seeded fault in the register door');
        } finally {
          fault.mockRestore();
        }
        // The fault came after the entry and the legacy columns were written in the transaction.
        expect(entryWritten).toBe(true);
        expect(await footprint(caseId)).toEqual(written);
        expect((await requestOf(requestId)).status).toBe('APPROVED');
      });

      it('a fault after the discontinuation entry is closed by RESTORE_DISCONTINUED takes back the whole execution, the entry staying ACTIVE', async () => {
        const { caseId, documentId } = await fixture(
          'DANG_DIEU_TRA',
          'INITIAL',
        );
        const target = await fixture('DANG_DIEU_TRA', 'INITIAL');
        await through(caseId, documentId, 'DISCONTINUE_INITIAL', target.caseId);
        const requestId = await draft(
          caseId,
          documentId,
          'RESTORE_DISCONTINUED',
          target.caseId,
        );
        await submit(caseId, requestId);
        await review(caseId, requestId, true);
        const written = await footprint(caseId);
        let statusInTransaction: string | undefined;
        const original = audit.log.bind(audit) as AuditService['log'];
        const fault = jest
          .spyOn(audit, 'log')
          .mockImplementation(async (entry, tx): Promise<void> => {
            if (entry.action === STAY_AUDIT.ENTRY_RESTORED) {
              statusInTransaction = (
                await (tx as typeof scratch.db).stayEntry.findFirstOrThrow({
                  where: { caseId },
                })
              ).status;
              throw new Error('seeded fault closing the entry');
            }
            return original(entry, tx);
          });
        try {
          await expect(
            legal.execute(
              caseId,
              requestId,
              await version(caseId, requestId),
              asAuthor(),
            ),
          ).rejects.toThrow('seeded fault closing the entry');
        } finally {
          fault.mockRestore();
        }
        // The fault came after the entry was closed inside the transaction.
        expect(statusInTransaction).toBe('RESTORED');
        expect(await footprint(caseId)).toEqual(written);
        expect(
          (await entriesOf(caseId)).map((e) => [e.register, e.status]),
        ).toEqual([['DISCONTINUATION', 'ACTIVE']]);
        expect((await requestOf(requestId)).status).toBe('APPROVED');
      });
    });
  },
);
