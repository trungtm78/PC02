import {
  CapDoToiPham,
  CaseStatus,
  IncidentStatus,
  StayEntryStatus,
  type StayEntry,
  StayImportKind,
  StayImportRowAction,
  StayRecordKind,
  StayRegisterKind,
  type Prisma,
  type PrismaClient,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import {
  openLegacyCaseEntryIfMissing,
  openLegacySuspensionIfMissing,
} from './stay-legacy-entry';
import { attachableStatus } from './stay-link.rules';
import { STAY_AUDIT, STAY_CHANGE_KIND } from './stay-register.codes';

/**
 * The load of the register from the records that already stand in Tạm đình chỉ or Đình chỉ (SPEC BR-28, L10; AC-82 to
 * AC-84, AC-R01). Three kinds of record: an incident in Tạm đình chỉ (suspension register), a case in Tạm đình chỉ
 * (suspension register) and a case in Đình chỉ (discontinuation register), each without an ACTIVE entry in its register.
 *
 * - `planBackfill` reads and counts. It writes nothing (the dry run, AC-82).
 * - `runBackfill` opens one entry of source LEGACY per record, all of them in ONE `StayImportBatch` of kind LEGACY with
 *   one `StayImportBatchRow` per entry (no table of its own, F16). A second run finds nothing to open and opens nothing.
 *   It writes no column of the records: the limitation, the review and the counter they hold are the records' own.
 * - `undoBackfill` takes the entries of a batch back, those still as the load made them; an entry somebody has worked
 *   on since is left and reported.
 *
 * The run is also the reconciliation of the registers after the CLI that migrates legacy data (Task 114; AC-117,
 * AC-122): that CLI writes `status` straight onto the records, so a record can stand in Tạm đình chỉ / Đình chỉ with no
 * entry (the load opens one), and an entry in force can outlive the status of its record. The second kind is only
 * REPORTED (`findDivergingEntries`): closing it is the administrator's "Đóng do đối soát", with a reason (BR-36). An entry
 * closed that way frees its record, and the next run gives the record a new entry. The run is idempotent: it opens an
 * entry only for a record with no entry in force, and the database holds one entry in force per record and register.
 *
 * What an entry takes from its record: `stay-legacy-entry.ts` (the one place that maps a record to a LEGACY entry).
 */

type Db = PrismaClient;
/** What a read needs: the client, or the transaction a read is made inside. */
type Reader = PrismaClient | Prisma.TransactionClient;

export const BACKFILL_KIND = {
  INCIDENT_SUSPENSION: 'INCIDENT_SUSPENSION',
  CASE_SUSPENSION: 'CASE_SUSPENSION',
  CASE_DISCONTINUATION: 'CASE_DISCONTINUATION',
} as const;
export type BackfillKind = (typeof BACKFILL_KIND)[keyof typeof BACKFILL_KIND];

export const BACKFILL_KINDS: readonly BackfillKind[] = [
  BACKFILL_KIND.INCIDENT_SUSPENSION,
  BACKFILL_KIND.CASE_SUSPENSION,
  BACKFILL_KIND.CASE_DISCONTINUATION,
];

/** How many example rows the dry run prints (AC-82). */
export const BACKFILL_SAMPLE_SIZE = 20;

/** Limits a run to these records only (a rerun for records that were corrected; the specs). `undefined` = every record. */
export interface BackfillScope {
  incidentIds?: readonly string[];
  caseIds?: readonly string[];
}

/** A record without an ACTIVE entry that the load would open one for. */
export interface BackfillCandidate {
  kind: BackfillKind;
  recordId: string;
  /** What the person finds the record by: the code of an incident, the code of a case (its id when it has none). */
  recordCode: string;
  recordName: string;
  decisionNumber: string | null;
  decisionDate: string | null;
  severity: CapDoToiPham | null;
  /** The status the record had before it entered Tạm đình chỉ / Đình chỉ, from its history; `null` when it has none. */
  previousStatus: string | null;
  assignedTeamId: string | null;
}

export interface BackfillKindSummary {
  kind: BackfillKind;
  /** Entries the load would create: one per candidate. */
  toCreate: number;
  missingDecisionNumber: number;
  missingDecisionDate: number;
  /** "Phân loại tội phạm" empty: the limitation of the entry cannot be computed from it. */
  missingClassification: number;
  withoutPreviousStatus: number;
  /** No team holds the record: the entry has no custody unit (BR-28). */
  withoutTeam: number;
}

export interface BackfillPlan {
  kinds: BackfillKindSummary[];
  /** Every candidate, in the order the entries are opened. */
  candidates: BackfillCandidate[];
  total: number;
  /** F19: entries loaded with no limitation until the classification is added (n of m). */
  withoutLimitation: { n: number; m: number };
  sample: BackfillCandidate[];
  /** Entries in force whose record has left the status of their register: reported, never closed by the run (BR-36). */
  diverging: DivergingEntry[];
}

/** An entry in force whose record is deleted or no longer in the status its register expects ("Lệch với hồ sơ gốc"). */
export interface DivergingEntry {
  entryId: string;
  /** The code of the entry, which is what the register lists it by. */
  code: string;
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  recordId: string;
  recordCode: string;
  recordName: string;
  /** The status the record has now, or `DELETED` when it is soft-deleted. */
  recordStatus: string;
  /** The status the record must have for the register to hold the entry. */
  expectedStatus: string;
}

/** Shown in place of the status of a record that is deleted. */
export const DELETED_RECORD_STATUS = 'DELETED';

const calendarText = (value: Date | null): string | null =>
  value === null ? null : ngayVN(value) || null;

const blank = (value: string | null | undefined): boolean =>
  value === null || value === undefined || value.trim() === '';

/** The status before, per record, from the latest row of its history into `toStatus`. */
async function previousStatuses(
  db: Db,
  kind: BackfillKind,
  recordIds: readonly string[],
): Promise<Map<string, string | null>> {
  const found = new Map<string, string | null>();
  if (recordIds.length === 0) return found;
  if (kind === BACKFILL_KIND.INCIDENT_SUSPENSION) {
    const rows = await db.incidentStatusHistory.findMany({
      where: {
        incidentId: { in: [...recordIds] },
        toStatus: IncidentStatus.TAM_DINH_CHI,
      },
      orderBy: { createdAt: 'desc' },
      distinct: ['incidentId'],
      select: { incidentId: true, fromStatus: true },
    });
    for (const row of rows) found.set(row.incidentId, row.fromStatus);
    return found;
  }
  const toStatus =
    kind === BACKFILL_KIND.CASE_SUSPENSION
      ? CaseStatus.TAM_DINH_CHI
      : CaseStatus.DINH_CHI;
  const rows = await db.caseStatusHistory.findMany({
    where: { caseId: { in: [...recordIds] }, toStatus },
    orderBy: { changedAt: 'desc' },
    distinct: ['caseId'],
    select: { caseId: true, fromStatus: true },
  });
  for (const row of rows) found.set(row.caseId, row.fromStatus);
  return found;
}

const noActiveEntry = (register: StayRegisterKind) => ({
  none: { register, status: StayEntryStatus.ACTIVE },
});

/** Orders by the decision date (those without one last), then by id, so a rerun opens the same entries in the same order. */
const byDecision = (a: BackfillCandidate, b: BackfillCandidate): number =>
  (a.decisionDate ?? '9999-12-31').localeCompare(
    b.decisionDate ?? '9999-12-31',
  ) || a.recordId.localeCompare(b.recordId);

async function incidentCandidates(
  db: Db,
  scope: BackfillScope,
): Promise<BackfillCandidate[]> {
  const rows = await db.incident.findMany({
    where: {
      status: IncidentStatus.TAM_DINH_CHI,
      deletedAt: null,
      ...(scope.incidentIds && { id: { in: [...scope.incidentIds] } }),
      stayEntries: noActiveEntry(StayRegisterKind.SUSPENSION),
    },
    select: {
      id: true,
      code: true,
      name: true,
      soQuyetDinhTamDinhChiVV: true,
      ngayTamDinhChiVV: true,
      capDoToiPham: true,
      assignedTeamId: true,
    },
  });
  const before = await previousStatuses(
    db,
    BACKFILL_KIND.INCIDENT_SUSPENSION,
    rows.map((row) => row.id),
  );
  return rows
    .map(
      (row): BackfillCandidate => ({
        kind: BACKFILL_KIND.INCIDENT_SUSPENSION,
        recordId: row.id,
        recordCode: row.code,
        recordName: row.name,
        decisionNumber: row.soQuyetDinhTamDinhChiVV,
        decisionDate: calendarText(row.ngayTamDinhChiVV),
        severity: row.capDoToiPham,
        previousStatus: before.get(row.id) ?? null,
        assignedTeamId: row.assignedTeamId,
      }),
    )
    .sort(byDecision);
}

async function caseCandidates(
  db: Db,
  scope: BackfillScope,
  kind:
    | typeof BACKFILL_KIND.CASE_SUSPENSION
    | typeof BACKFILL_KIND.CASE_DISCONTINUATION,
): Promise<BackfillCandidate[]> {
  const suspension = kind === BACKFILL_KIND.CASE_SUSPENSION;
  const rows = await db.case.findMany({
    where: {
      status: suspension ? CaseStatus.TAM_DINH_CHI : CaseStatus.DINH_CHI,
      deletedAt: null,
      ...(scope.caseIds && { id: { in: [...scope.caseIds] } }),
      stayEntries: noActiveEntry(
        suspension
          ? StayRegisterKind.SUSPENSION
          : StayRegisterKind.DISCONTINUATION,
      ),
    },
    select: {
      id: true,
      caseCode: true,
      name: true,
      soQuyetDinhTamDinhChi: true,
      ngayTamDinhChi: true,
      soQDDinhChiVuAn: true,
      ngayDinhChiVuAn: true,
      capDoToiPham: true,
      assignedTeamId: true,
    },
  });
  const before = await previousStatuses(
    db,
    kind,
    rows.map((row) => row.id),
  );
  return rows
    .map(
      (row): BackfillCandidate => ({
        kind,
        recordId: row.id,
        recordCode: row.caseCode ?? row.id,
        recordName: row.name,
        decisionNumber: suspension
          ? row.soQuyetDinhTamDinhChi
          : row.soQDDinhChiVuAn,
        decisionDate: calendarText(
          suspension ? row.ngayTamDinhChi : row.ngayDinhChiVuAn,
        ),
        severity: row.capDoToiPham,
        previousStatus: before.get(row.id) ?? null,
        assignedTeamId: row.assignedTeamId,
      }),
    )
    .sort(byDecision);
}

/** The incident is deleted, or in another status than the one the register expects. */
const incidentLeftTheStatus = (
  wanted: IncidentStatus,
): Prisma.IncidentWhereInput => ({
  OR: [{ deletedAt: { not: null } }, { status: { not: wanted } }],
});

/** The case is deleted, or in another status than the one the register expects. */
const caseLeftTheStatus = (wanted: CaseStatus): Prisma.CaseWhereInput => ({
  OR: [{ deletedAt: { not: null } }, { status: { not: wanted } }],
});

/**
 * The entries in force whose record is deleted or has left the status of the register (AC-117, AC-67): the entry and
 * its record have diverged. Same judgment as the flag "Lệch với hồ sơ gốc" of the list. An entry that is archived or no
 * longer in force is history, not a divergence. Reads only; a scope limits the records looked at, as it does the load.
 */
export async function findDivergingEntries(
  db: Reader,
  scope: BackfillScope = {},
): Promise<DivergingEntry[]> {
  const linkedTo = (ids: readonly string[] | undefined) =>
    ids ? { in: [...ids] } : { not: null };
  const rows = await db.stayEntry.findMany({
    where: {
      status: StayEntryStatus.ACTIVE,
      archivedAt: null,
      OR: [
        {
          register: StayRegisterKind.SUSPENSION,
          incidentId: linkedTo(scope.incidentIds),
          incident: incidentLeftTheStatus(IncidentStatus.TAM_DINH_CHI),
        },
        {
          register: StayRegisterKind.SUSPENSION,
          caseId: linkedTo(scope.caseIds),
          case: caseLeftTheStatus(CaseStatus.TAM_DINH_CHI),
        },
        {
          register: StayRegisterKind.DISCONTINUATION,
          caseId: linkedTo(scope.caseIds),
          case: caseLeftTheStatus(CaseStatus.DINH_CHI),
        },
      ],
    },
    select: {
      id: true,
      code: true,
      register: true,
      recordKind: true,
      incident: {
        select: {
          id: true,
          code: true,
          name: true,
          status: true,
          deletedAt: true,
        },
      },
      case: {
        select: {
          id: true,
          caseCode: true,
          name: true,
          status: true,
          deletedAt: true,
        },
      },
    },
    orderBy: [{ code: 'asc' }, { id: 'asc' }],
  });
  const found: DivergingEntry[] = [];
  for (const row of rows) {
    const wanted = attachableStatus(row.register, row.recordKind);
    if (wanted === null) continue;
    const record = row.incident
      ? {
          id: row.incident.id,
          code: row.incident.code,
          name: row.incident.name,
          status: row.incident.status,
          deleted: row.incident.deletedAt !== null,
        }
      : row.case
        ? {
            id: row.case.id,
            code: row.case.caseCode ?? row.case.id,
            name: row.case.name,
            status: row.case.status,
            deleted: row.case.deletedAt !== null,
          }
        : null;
    if (record === null) continue;
    found.push({
      entryId: row.id,
      code: row.code,
      register: row.register,
      recordKind: row.recordKind,
      recordId: record.id,
      recordCode: record.code,
      recordName: record.name,
      recordStatus: record.deleted ? DELETED_RECORD_STATUS : record.status,
      expectedStatus: wanted,
    });
  }
  return found;
}

function summarise(
  kind: BackfillKind,
  candidates: readonly BackfillCandidate[],
): BackfillKindSummary {
  const mine = candidates.filter((candidate) => candidate.kind === kind);
  return {
    kind,
    toCreate: mine.length,
    missingDecisionNumber: mine.filter((c) => blank(c.decisionNumber)).length,
    missingDecisionDate: mine.filter((c) => c.decisionDate === null).length,
    missingClassification: mine.filter((c) => c.severity === null).length,
    withoutPreviousStatus: mine.filter((c) => c.previousStatus === null).length,
    withoutTeam: mine.filter((c) => c.assignedTeamId === null).length,
  };
}

/**
 * The dry run (AC-82): what the load would create, by kind, what the records lack, and a sample. Reads only.
 * The sample takes the records in the order they are opened, so the first of each kind show up before the rest.
 */
export async function planBackfill(
  db: Db,
  scope: BackfillScope = {},
): Promise<BackfillPlan> {
  const candidates = [
    ...(await incidentCandidates(db, scope)),
    ...(await caseCandidates(db, scope, BACKFILL_KIND.CASE_SUSPENSION)),
    ...(await caseCandidates(db, scope, BACKFILL_KIND.CASE_DISCONTINUATION)),
  ];
  const kinds = BACKFILL_KINDS.map((kind) => summarise(kind, candidates));
  return {
    kinds,
    candidates,
    total: candidates.length,
    withoutLimitation: {
      n: kinds.reduce((sum, kind) => sum + kind.missingClassification, 0),
      m: candidates.length,
    },
    sample: sampleOf(candidates),
    diverging: await findDivergingEntries(db, scope),
  };
}

/** Up to `BACKFILL_SAMPLE_SIZE` rows, taken round-robin over the kinds so each kind that has records is shown. */
function sampleOf(
  candidates: readonly BackfillCandidate[],
): BackfillCandidate[] {
  const lanes = BACKFILL_KINDS.map((kind) =>
    candidates.filter((candidate) => candidate.kind === kind),
  );
  const sample: BackfillCandidate[] = [];
  for (let index = 0; sample.length < BACKFILL_SAMPLE_SIZE; index += 1) {
    const row = lanes.map((lane) => lane[index]).filter(Boolean);
    if (row.length === 0) break;
    sample.push(...row.slice(0, BACKFILL_SAMPLE_SIZE - sample.length));
  }
  return sample;
}

// ── The load ────────────────────────────────────────────────────────────────────────────────────────────────────

export interface BackfillRunOptions {
  /** The administrator the load is recorded as the work of. */
  actorId: string;
  scope?: BackfillScope;
  /** The clock: the year of the code of an entry without a decision date. */
  now?: Date;
  /** Called after each record, for a progress line. */
  onProgress?: (done: number, total: number) => void;
}

export interface BackfillFailure {
  kind: BackfillKind;
  recordId: string;
  message: string;
}

export interface BackfillRunResult {
  /** `null` when there was nothing to load: no batch is made for nothing. */
  batchId: string | null;
  created: number;
  createdByKind: Record<BackfillKind, number>;
  /** Records that got an entry from somebody else, or left the status, between the plan and their turn. */
  skipped: number;
  failures: BackfillFailure[];
  /** The entries in force that diverge from their record, as the plan found them: reported, none closed (BR-36). */
  diverging: DivergingEntry[];
}

const zeroByKind = (): Record<BackfillKind, number> => ({
  INCIDENT_SUSPENSION: 0,
  CASE_SUSPENSION: 0,
  CASE_DISCONTINUATION: 0,
});

/** One record, one transaction: the record locked and read again, then its entry opened, then the row of the batch. */
async function loadOne(
  db: Db,
  audit: AuditService,
  candidate: BackfillCandidate,
  batchId: string,
  actorId: string,
  now: Date,
): Promise<boolean> {
  return db.$transaction(
    async (tx) => {
      const actor = { id: actorId };
      let entry: StayEntry | null;
      if (candidate.kind === BACKFILL_KIND.INCIDENT_SUSPENSION) {
        await tx.$queryRaw`SELECT id FROM incidents WHERE id = ${candidate.recordId} FOR UPDATE`;
        const incident = await tx.incident.findFirst({
          where: { id: candidate.recordId, deletedAt: null },
        });
        if (!incident) return false;
        entry = await openLegacySuspensionIfMissing(
          tx,
          incident,
          actor,
          audit,
          now,
          batchId,
        );
      } else {
        await tx.$queryRaw`SELECT id FROM cases WHERE id = ${candidate.recordId} FOR UPDATE`;
        const record = await tx.case.findFirst({
          where: { id: candidate.recordId, deletedAt: null },
        });
        if (!record) return false;
        entry = await openLegacyCaseEntryIfMissing(
          tx,
          record,
          actor,
          audit,
          now,
          batchId,
        );
      }
      if (!entry) return false;
      await tx.stayImportBatchRow.create({
        data: {
          batchId,
          entryId: entry.id,
          action: StayImportRowAction.ADDED,
        },
      });
      return true;
    },
    { timeout: 30_000 },
  );
}

/**
 * The load (AC-83, AC-84): every candidate gets one ACTIVE entry of source LEGACY, in one batch. A record that fails
 * does not stop the others; it is reported in `failures` and found again by the next run.
 */
export async function runBackfill(
  db: Db,
  options: BackfillRunOptions,
): Promise<BackfillRunResult> {
  const now = options.now ?? new Date();
  const plan = await planBackfill(db, options.scope);
  const result: BackfillRunResult = {
    batchId: null,
    created: 0,
    createdByKind: zeroByKind(),
    skipped: 0,
    failures: [],
    diverging: plan.diverging,
  };
  if (plan.total === 0) return result;

  const audit = new AuditService(db as never);
  const batch = await db.stayImportBatch.create({
    data: { kind: StayImportKind.LEGACY, createdById: options.actorId },
    select: { id: true },
  });
  result.batchId = batch.id;
  for (const [index, candidate] of plan.candidates.entries()) {
    try {
      const loaded = await loadOne(
        db,
        audit,
        candidate,
        batch.id,
        options.actorId,
        now,
      );
      if (loaded) {
        result.created += 1;
        result.createdByKind[candidate.kind] += 1;
      } else {
        result.skipped += 1;
      }
    } catch (error) {
      result.failures.push({
        kind: candidate.kind,
        recordId: candidate.recordId,
        message: error instanceof Error ? error.message : String(error),
      });
    }
    options.onProgress?.(index + 1, plan.total);
  }
  await db.stayImportBatch.update({
    where: { id: batch.id },
    data: { addedCount: result.created, skippedCount: result.skipped },
  });
  await audit.log({
    userId: options.actorId,
    action: STAY_AUDIT.BACKFILL_RUN,
    subject: 'StayImportBatch',
    subjectId: batch.id,
    metadata: {
      created: result.created,
      createdByKind: result.createdByKind,
      skipped: result.skipped,
      failed: result.failures.length,
      diverging: result.diverging.length,
    },
  });
  return result;
}

// ── The undo ────────────────────────────────────────────────────────────────────────────────────────────────────

export type BackfillRefusalCode =
  | 'BATCH_NOT_FOUND'
  | 'BATCH_NOT_LEGACY'
  | 'BATCH_ALREADY_UNDONE';

/** The load or its undo refused: the CLI says why (these are not screen messages). */
export class BackfillRefusal extends Error {
  constructor(
    readonly code: BackfillRefusalCode,
    message: string,
  ) {
    super(message);
    this.name = 'BackfillRefusal';
  }
}

export interface BackfillKept {
  entryId: string;
  code: string;
  /** What was done to the entry since the load. */
  why: string[];
}

export interface BackfillUndoPlan {
  batchId: string;
  removable: { entryId: string; code: string }[];
  kept: BackfillKept[];
}

export interface BackfillUndoResult extends BackfillUndoPlan {
  /** True when the plan was carried out (not a preview). */
  done: boolean;
  /** The batch is marked undone only when no entry of it is left. */
  batchUndone: boolean;
}

/** Why an entry of a batch is no longer as the load made it; empty when it is. */
function touchedSince(entry: {
  status: StayEntryStatus;
  archivedAt: Date | null;
  sourceIsLegacy: boolean;
  otherChanges: number;
  reviews: number;
  continuedBy: boolean;
  mergedFrom: number;
}): string[] {
  const why: string[] = [];
  if (entry.status !== StayEntryStatus.ACTIVE)
    why.push(`status ${entry.status}`);
  if (entry.archivedAt !== null) why.push('archived');
  if (!entry.sourceIsLegacy) why.push('source changed');
  if (entry.otherChanges > 0) why.push(`${entry.otherChanges} change(s)`);
  if (entry.reviews > 0) why.push(`${entry.reviews} review(s)`);
  if (entry.continuedBy) why.push('continued by a discontinuation entry');
  if (entry.mergedFrom > 0) why.push('entries merged into it');
  return why;
}

/** What the undo of a batch would remove and what it would leave. Reads only. */
export async function planUndoBackfill(
  db: Reader,
  batchId: string,
): Promise<BackfillUndoPlan> {
  const batch = await db.stayImportBatch.findUnique({
    where: { id: batchId },
    select: { kind: true, undoneAt: true },
  });
  if (!batch)
    throw new BackfillRefusal('BATCH_NOT_FOUND', `no batch ${batchId}`);
  if (batch.kind !== StayImportKind.LEGACY)
    throw new BackfillRefusal(
      'BATCH_NOT_LEGACY',
      `batch ${batchId} is not a load of legacy data`,
    );
  if (batch.undoneAt)
    throw new BackfillRefusal(
      'BATCH_ALREADY_UNDONE',
      `batch ${batchId} was undone`,
    );
  const rows = await db.stayImportBatchRow.findMany({
    where: { batchId, action: StayImportRowAction.ADDED },
    select: {
      entry: {
        select: {
          id: true,
          code: true,
          status: true,
          archivedAt: true,
          source: true,
          importBatchId: true,
          continuedBy: { select: { id: true } },
          _count: { select: { reviews: true, mergedFrom: true } },
          changes: {
            where: { kind: { not: STAY_CHANGE_KIND.CREATE } },
            select: { id: true },
          },
        },
      },
    },
    orderBy: { entryId: 'asc' },
  });
  const plan: BackfillUndoPlan = { batchId, removable: [], kept: [] };
  for (const { entry } of rows) {
    const why = touchedSince({
      status: entry.status,
      archivedAt: entry.archivedAt,
      sourceIsLegacy:
        entry.source === 'LEGACY' && entry.importBatchId === batchId,
      otherChanges: entry.changes.length,
      reviews: entry._count.reviews,
      continuedBy: entry.continuedBy !== null,
      mergedFrom: entry._count.mergedFrom,
    });
    if (why.length === 0)
      plan.removable.push({ entryId: entry.id, code: entry.code });
    else plan.kept.push({ entryId: entry.id, code: entry.code, why });
  }
  return plan;
}

/**
 * The undo of a batch (AC-83): the entries the batch made and nobody has worked on since are deleted, by id, together
 * with their rows; no other entry is touched, and no column of any record is written. An entry that was worked on is
 * kept and listed. The code counter is not wound back: a number given is not given again (BR-25).
 */
export async function undoBackfill(
  db: Db,
  options: { batchId: string; actorId: string; apply: boolean },
): Promise<BackfillUndoResult> {
  if (!options.apply) {
    const preview = await planUndoBackfill(db, options.batchId);
    return { ...preview, done: false, batchUndone: false };
  }
  // The plan is read again inside the transaction that deletes, so what is deleted is what was judged untouched.
  return db.$transaction(
    async (tx) => {
      const plan = await planUndoBackfill(tx, options.batchId);
      const ids = plan.removable.map((entry) => entry.entryId);
      const batchUndone = plan.kept.length === 0;
      await tx.stayEntry.deleteMany({
        where: {
          id: { in: ids },
          importBatchId: options.batchId,
          status: StayEntryStatus.ACTIVE,
        },
      });
      if (batchUndone)
        await tx.stayImportBatch.update({
          where: { id: options.batchId },
          data: { undoneAt: new Date(), undoneById: options.actorId },
        });
      await new AuditService(db as never).log(
        {
          userId: options.actorId,
          action: STAY_AUDIT.BACKFILL_UNDONE,
          subject: 'StayImportBatch',
          subjectId: options.batchId,
          metadata: { removed: ids.length, kept: plan.kept.length },
        },
        tx,
      );
      return { ...plan, done: true, batchUndone };
    },
    { timeout: 60_000 },
  );
}
