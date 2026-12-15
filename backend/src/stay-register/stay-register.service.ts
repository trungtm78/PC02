import { Injectable, InternalServerErrorException } from '@nestjs/common';
import {
  CaseStatus,
  IncidentIntakeStage,
  IncidentStatus,
  LyDoTamDinhChiVuAn,
  StayAlertLevel,
  StayEntryStatus,
  StayLimitationMode,
  StayRecordKind,
  StayRegisterKind,
  StaySource,
  type CapDoToiPham,
  type Case,
  type CaseInvestigationPhase,
  type Incident,
  type KetQuaPhucHoiVuAn,
  type KetQuaPhucHoiVuViec,
  type LyDoTamDinhChiVuViec,
  NotificationType,
  Prisma,
  type StayEntry,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { machMocGiaiQuyet } from '../common/trang-thai/trang-thai-ket-thuc';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import {
  REGISTER_RESTORE_TRANSITIONS,
  RESTORE_MARKER_STATUS,
  VALID_TRANSITIONS,
} from '../incidents/incidents.constants';
import { congNgay } from '../incidents/tinh-thoi-han';
import { PrismaService } from '../prisma/prisma.service';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import { alertLevelOf, todayInVietnam } from './alert-level';
import { STAY_ALERT_PATHS } from './stay-alerts/stay-alert.dispatch';
import { computeLimitation, type LimitationYears } from './limitation';
import { stayCellsHiddenFrom } from './stay-case-mask';
import { nextStayCode } from './stay-entry-code';
import { stayReadWhere } from './stay-entry-query.service';
import {
  assertDecisionDateNotFuture,
  assertDiscontinuationNotBeforeSuspension,
  assertExpiryFactsNotSent,
  assertFieldsFilled,
  assertKnownDirectoryEntry,
  assertOccurredNotFuture,
  assertRequiredOnSave,
  assertSanity,
  counterAfterOpening,
  entryFlags,
  incidentRestoreTarget,
  isBlank,
  caseTakesLegalActions,
  nextSequenceNo,
  assertCaseSuspended,
  transitionTarget,
  type StayRequiredField,
  type StaySanityField,
} from './stay-entry.rules';
import { STAY_DIRECTORY_TYPE } from './stay-directory-types';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';
import { StayRuleError } from './stay-errors';
import { openLegacySuspensionIfMissing } from './stay-legacy-entry';
import {
  caseDiscontinuationColumns,
  caseSuspensionColumns,
  incidentSuspensionColumns,
  legacyBasisText,
  type DecisionCells,
} from './stay-record-columns';
import { readStaySettings } from './stay-settings';
import { assertEntryUnchanged } from './stay-entry-stamp';
import { OUT_OF_ARCHIVE, recordLeftArchive } from './stay-leave-archive';
import {
  assertUndoable,
  assertUndoWindow,
  recordMovedOn,
  refuseMovedOn,
  type ExpirySnapshot,
  type RestoreSnapshot,
  type UndoKind,
} from './stay-undo.rules';

type Tx = Prisma.TransactionClient;

/** Who acts, and from where (the audit line carries both). */
export interface StayActor {
  id: string;
  ipAddress?: string;
  userAgent?: string;
}

/**
 * "Tạm đình chỉ" of an incident (L1). Every value but the incident is optional: an entry opened from a record is saved
 * however incomplete and flagged (BR-27); the dialog's own required cells are the dialog's to enforce.
 *
 * The decision number, date, reasons and basis left out (`null` or `undefined`) are the ones stored on the incident,
 * as the legacy status door does, so that the old API keeps meaning what it meant.
 */
export interface SuspendIncidentInput {
  incidentId: string;
  /** The `updatedAt` of the incident the person acted on; left out, the stamp is not compared (the caller has). */
  expectedUpdatedAt?: string | Date | null;
  /** Against a command sent twice: the same key gives back the same entry (unique on the entry). */
  requestKey?: string | null;
  decisionNumber?: string | null;
  /** The calendar day of the decision, as a date-only value (midnight UTC); read as a day in Việt Nam. */
  decisionDate?: Date | null;
  reasonCodes?: LyDoTamDinhChiVuViec[] | null;
  /** "Căn cứ": the clause (điểm, khoản, điều) and its content. */
  legalBasisClause?: string | null;
  legalBasisContent?: string | null;
  /** "Đơn vị lưu giữ"; the team holding the incident when left out. */
  assignedTeamId?: string | null;
  /** "Cán bộ quản lý hồ sơ"; the investigator of the incident when left out. */
  custodyOfficerId?: string | null;
  /** "Tình trạng hồ sơ" (directory `STAY_FILE_STATUS`, an entry serving incidents); none when left out. */
  fileStatusId?: string | null;
  /**
   * The class of the offence and its day, as the dialog sent them. They are the incident's own cells (one value,
   * BR-34): given (`null` empties), they are written on the incident with the status, and the entry and its
   * limitation are computed from them; left out, the incident's. The caller has checked them as an edit of the
   * incident is checked.
   */
  severity?: CapDoToiPham | null;
  occurredOn?: Date | null;
  /**
   * The caller's check of the custody chosen (its reach of the register), run on the incident as read UNDER the lock,
   * after the stamp: the defaults it compares with are the incident's at that moment.
   */
  assertCustody?: (incident: Incident) => void;
  /** The note of the status history row. */
  note?: string | null;
}

export interface SuspendIncidentResult {
  entry: StayEntry;
  /** False when the request key had already opened this entry: nothing was written this time. */
  created: boolean;
  /**
   * The limitation date the incident held before this opening wrote the entry's (read under the lock), for the dialog
   * to suggest (AC-30 makes the two places one value, so a date typed on the record before is replaced). Left out on a
   * replay.
   */
  recordLimitationBefore?: Date | null;
}

/**
 * "Phục hồi" of an incident (L5): the restoration decision ends the incident's ACTIVE suspension entry and sends the
 * incident back to the status it had before (BR-05).
 */
export interface RestoreIncidentInput {
  incidentId: string;
  /** The entry the person opened in the register; left out, the incident's ACTIVE suspension entry. */
  entryId?: string | null;
  /** The `updatedAt` of the incident the person acted on; left out, not compared. */
  expectedUpdatedAt?: string | Date | null;
  /** The `updatedAt` of the entry the person acted on (two people restoring one entry, E-08); left out, not compared. */
  expectedEntryUpdatedAt?: string | Date | null;
  /** Against a command sent twice: the same key on the same incident gives back the restoration already done. */
  requestKey?: string | null;
  restoreDecisionNumber?: string | null;
  /** The calendar day of the restoration decision, as a date-only value (midnight UTC); read as a day in Việt Nam. */
  restoreDecisionDate?: Date | null;
  /** "Căn cứ" of the restoration. */
  restoreBasis?: string | null;
  /** "Kết quả phục hồi" (catalogue of the incident's column). */
  restoreResult?: KetQuaPhucHoiVuViec | null;
  /** Where the incident goes back to when its status before is unknown (AC-38): Đang xác minh or Đã phân công. */
  chosenStatus?: string | null;
  /** The caller's right to restore, asked of the incident once it is locked and before anything is written. */
  assertReach?: (incident: Incident) => Promise<void>;
  /** The legacy status door (BR-31): a body without a basis is still taken, the basis left empty. */
  basisOptional?: boolean;
  /**
   * The legacy status door (BR-31, AC-101): an incident in Tạm đình chỉ without an ACTIVE entry first gets one of
   * source LEGACY, opened here after the versioned rule is read and the incident locked, then closed by this command.
   */
  openLegacyWhenMissing?: boolean;
  /**
   * The legacy status door, which has no dialog to ask (AC-38): the status before unknown and none chosen, the incident
   * goes to Đã phân công when it has an investigator (read under the lock), else to Đang xác minh.
   */
  defaultTargetByInvestigator?: boolean;
  /** The note of the marker row of the status history. */
  note?: string | null;
}

export interface RestoreIncidentResult {
  entry: StayEntry;
  /** The status the incident went back to. */
  status: IncidentStatus;
  /** False when the request key had already restored this entry: nothing was written this time. */
  applied: boolean;
}

/**
 * The decision that suspends or discontinues a case, as the legal action (or the edit of a case not under legal actions)
 * carries it. Every value is optional: an entry opened from a record is saved however incomplete and flagged (BR-27).
 */
export interface CaseStayDecision {
  number?: string | null;
  /** The calendar day of the decision, as a date-only value (midnight UTC); read as a day in Việt Nam. */
  date?: Date | null;
  /** "Lý do": codes of `LyDoTamDinhChiVuAn` for a suspension; the discontinuation register has no catalogue. */
  reasonCodes?: readonly string[] | null;
  /** "Căn cứ": the clause (điểm, khoản, điều) and its content. */
  legalBasisClause?: string | null;
  legalBasisContent?: string | null;
}

/** The register's own cells of the opening (the optional group `register` of the action, AC-27). */
export interface CaseRegisterFields {
  /** "Phân loại tội phạm": shared with the case (BR-34); the case's when left out. */
  severity?: CapDoToiPham | null;
  /** "Ngày xảy ra": shared with the case (BR-34); the case's when left out. */
  occurredOn?: Date | null;
  /** "Đơn vị lưu giữ"; the team holding the case when left out. */
  assignedTeamId?: string | null;
  /** "Cán bộ quản lý hồ sơ"; the investigator of the case when left out. */
  custodyOfficerId?: string | null;
  /** "Tình trạng hồ sơ" (directory entry). */
  fileStatusId?: string | null;
}

/** A person accused, as listed on the entry ("Danh sách bị can"). */
export interface CaseAccusedInput {
  fullName: string;
  birthYear?: number | null;
  prosecutionDecisionNumber?: string | null;
  prosecutionDecisionDate?: Date | null;
  stayDecisionNumber?: string | null;
  stayDecisionDate?: Date | null;
  /** The subject of THIS case the person is, when known. */
  subjectId?: string | null;
}

export interface OpenForCaseInput {
  register: StayRegisterKind;
  /**
   * The case as the caller read it, under its lock, BEFORE it changes the status: the status and the investigation
   * phase before are kept on the entry (BR-04). The door reads every other column itself.
   */
  caseRecord: Pick<Case, 'id' | 'status' | 'investigationPhase'>;
  decision: CaseStayDecision;
  registerFields?: CaseRegisterFields | null;
  accused?: readonly CaseAccusedInput[] | null;
  /** Against a command sent twice: the same key gives back the same entry (unique on the entry). */
  requestKey?: string | null;
}

export interface OpenForCaseResult {
  entry: StayEntry;
  /** False when the request key had already opened this entry: nothing was written this time. */
  created: boolean;
  /** The limitation date the case held before this opening wrote the entry's (AC-30); left out on a replay. */
  recordLimitationBefore?: Date | null;
}

/** The restoration decision of a case (BR-05). */
export interface CaseRestoreDecision {
  number?: string | null;
  /** The calendar day of the decision, as a date-only value (midnight UTC); read as a day in Việt Nam. */
  date?: Date | null;
  basis?: string | null;
  result?: KetQuaPhucHoiVuAn | null;
}

export interface CloseForCaseInput {
  register: StayRegisterKind;
  caseId: string;
  /** How the entry ends. Restoration only: the move to the discontinuation register is `moveToDiscontinuation`. */
  outcome: typeof StayEntryStatus.RESTORED;
  decision: CaseRestoreDecision;
}

export interface CloseForCaseResult {
  entry: StayEntry;
}

/** The decision recording that the limitation of a suspended case has run out (BR-12). */
export interface CaseExpiryDecision {
  number?: string | null;
  /** The calendar day of the decision, as a date-only value (midnight UTC); read as a day in Việt Nam. */
  date?: Date | null;
  result?: string | null;
  reason?: string | null;
}

export interface RecordExpiryForCaseInput {
  caseId: string;
  decision: CaseExpiryDecision;
}

export interface RecordExpiryForCaseResult {
  entry: StayEntry;
}

/**
 * "Ghi nhận hết thời hiệu" of an incident (L6.3): the decision that records the expiry sends the incident from Tạm đình
 * chỉ to one of the two expiry statuses and ends its ACTIVE suspension entry EXPIRED.
 */
export interface RecordExpiryForIncidentInput {
  incidentId: string;
  /** The entry the person opened in the register; left out, the incident's ACTIVE suspension entry. */
  entryId?: string | null;
  /** The `updatedAt` of the incident the person acted on; left out, not compared. */
  expectedUpdatedAt?: string | Date | null;
  /** The `updatedAt` of the entry the person acted on; left out, not compared. */
  expectedEntryUpdatedAt?: string | Date | null;
  /** Against a command sent twice: the same key on the same incident gives back the recording already done. */
  requestKey?: string | null;
  decisionNumber?: string | null;
  /** The calendar day of the decision, as a date-only value (midnight UTC); read as a day in Việt Nam. */
  decisionDate?: Date | null;
  /** The status the incident goes to: `TDC_HET_THOI_HIEU` or `TDC_HTH_KHONG_KT`. */
  result?: string | null;
  /** Required when the limitation cannot be computed (BR-12). */
  reason?: string | null;
  /** The caller's right to act on the incident, asked once it is locked and before anything is written. */
  assertReach?: (incident: Incident) => Promise<void>;
  /** The legacy status door: an incident in Tạm đình chỉ without an ACTIVE entry first gets one of source LEGACY. */
  openLegacyWhenMissing?: boolean;
  /** The note of the status history row. */
  note?: string | null;
}

export interface RecordExpiryForIncidentResult {
  entry: StayEntry;
  /** The status the incident went to. */
  status: IncidentStatus;
  /** False when the request key had already recorded this expiry: nothing was written this time. */
  applied: boolean;
}

/** The expiry of an entry linked to no record (L6.5, AC-90): the entry alone is changed, no record is touched. */
export interface RecordExpiryOfUnlinkedInput {
  entryId: string;
  /** The `updatedAt` of the entry the person acted on; left out, not compared. */
  expectedUpdatedAt?: string | Date | null;
  decisionNumber?: string | null;
  decisionDate?: Date | null;
  /** An incident entry: `TDC_HET_THOI_HIEU` or `TDC_HTH_KHONG_KT`. A case entry has no choice. */
  result?: string | null;
  reason?: string | null;
}

export interface RecordExpiryOfUnlinkedResult {
  /** The entry as it ended: EXPIRED, or MOVED_TO_DISCONTINUATION for a case entry. */
  entry: StayEntry;
  /** A case entry only: the entry of the discontinuation register that continues it. */
  continuation: StayEntry | null;
}

/** Takes back the restoration or the recorded expiry of an entry linked to an incident (BR-35). */
export interface UndoIncidentEndingInput {
  incidentId: string;
  entryId: string;
  /** Which ending is taken back: the entry must have ended that way. */
  kind: UndoKind;
  /** Why: required, kept on the entry's change row (never in the audit). */
  reason?: string | null;
  /** The `updatedAt` of the entry the person acted on (BR-20). */
  expectedEntryUpdatedAt?: string | Date | null;
  /** The caller's right to act on the incident, asked once it is locked and before anything is written. */
  assertReach?: (incident: Incident) => Promise<void>;
}

/** Takes back the recorded expiry of an entry linked to no record (BR-35). */
export interface UndoUnlinkedExpiryInput {
  entryId: string;
  /** Which ending the person asked to take back (an entry with no record can only have its expiry taken back). */
  kind: UndoKind;
  reason?: string | null;
  expectedEntryUpdatedAt?: string | Date | null;
}

export interface UndoEndingResult {
  /** The entry, ACTIVE again. */
  entry: StayEntry;
  /** The status the incident went back to; none for an entry with no record. */
  recordStatus: IncidentStatus | null;
  /** The code of the discontinuation entry removed with the undo of a case entry's expiry. */
  removedContinuationCode: string | null;
}

/** The expiry of a suspended case NOT under legal actions: recorded and discontinued in one transaction (L6.4). */
export interface DiscontinueCaseByExpiryInput {
  caseId: string;
  expectedUpdatedAt?: string | Date | null;
  expectedEntryUpdatedAt?: string | Date | null;
  decision: CaseExpiryDecision;
  /** The caller's right to act on the case, asked once it is locked and before anything is written. */
  assertReach?: (record: Case) => Promise<void>;
}

export interface DiscontinueCaseByExpiryResult {
  /** The suspension entry the move ended. */
  closed: StayEntry;
  /** The discontinuation entry that continues it. */
  entry: StayEntry;
}

/**
 * The discontinuation of a case in Tạm đình chỉ (BR-33): `DISCONTINUE_EXPIRED` (after `REVIEW_EXPIRY`), or
 * `DISCONTINUE_SUSPENDED`. The decision and the register group are the discontinuation's; the cells left out carry
 * over from the suspension entry it ends.
 */
export interface MoveToDiscontinuationInput {
  /** The case as the caller read it, under its lock, BEFORE it changes the status (Tạm đình chỉ: BR-04). */
  caseRecord: Pick<Case, 'id' | 'status' | 'investigationPhase'>;
  decision: CaseStayDecision;
  /** Custody and file status left out: the suspension entry's. */
  registerFields?: CaseRegisterFields | null;
  /** None sent (left out or empty): the accused of the suspension entry, without their suspension decision. */
  accused?: readonly CaseAccusedInput[] | null;
  /** Against a command sent twice: the same key gives back the same move (unique on the discontinuation entry). */
  requestKey?: string | null;
  /**
   * The ground is the limitation having run out (`DISCONTINUE_EXPIRED`): the suspension entry must carry the recorded
   * expiry (BR-12).
   */
  requiresConfirmedExpiry?: boolean;
}

export interface MoveToDiscontinuationResult extends OpenForCaseResult {
  /** The suspension entry the move ended (MOVED_TO_DISCONTINUATION); `entry` names it as `previousEntryId`. */
  closed: StayEntry;
}

/**
 * The values of an ACTIVE entry that follow its record (BR-34), and its custody, as they were when it ended
 * (`endSnapshot`): an ended entry no longer follows the record. Days as `YYYY-MM-DD`.
 */
interface EndSnapshot {
  status: StayEntryStatus;
  sequenceNo: number;
  severity: CapDoToiPham | null;
  occurredOn: string | null;
  receivedOn: string | null;
  limitationEndsOn: string | null;
  limitationMode: StayLimitationMode;
  assignedTeamId: string | null;
  custodyOfficerId: string | null;
}

/** What an opening of a case's entry writes, worked out from the input and the case. */
interface CaseOpeningValues {
  decisionNumber: string | null;
  decisionDate: Date | null;
  reasonCodes: string[];
  legalBasisClause: string | null;
  legalBasisContent: string | null;
  legacyBasis: string | null;
  crimeId: string | null;
  content: string | null;
  receivedOn: Date | null;
  occurredOn: Date | null;
  severity: CapDoToiPham | null;
  limitationEndsOn: Date | null;
  limitationMode: StayLimitationMode;
  /** Only with a limitation set by hand, carried over from the suspension entry a move ends (BR-09). */
  limitationAdjustReason: string | null;
  assignedTeamId: string | null;
  custodyOfficerId: string | null;
  fileStatusId: string | null;
  accused: Prisma.StayEntryAccusedCreateManyEntryInput[];
  /** The shared columns of the case the register cells change (BR-34). */
  caseShared: { capDoToiPham?: CapDoToiPham | null; ngayXayRa?: Date | null };
}

/** The only steps a recorded expiry takes an incident through (BR-12, L6.3). */
const EXPIRY_TRANSITIONS: Record<string, readonly IncidentStatus[]> = {
  [IncidentStatus.TAM_DINH_CHI]: [
    IncidentStatus.TDC_HET_THOI_HIEU,
    IncidentStatus.TDC_HTH_KHONG_KT,
  ],
};

/** The fields of a restoration the dialog requires (BR-05), named as the entry's columns. */
const RESTORE_REQUIRED = [
  'restoreDecisionNumber',
  'restoreDecisionDate',
  'restoreBasis',
] as const;

/** What a suspension writes, worked out from the input and the incident. */
interface SuspensionValues {
  /** The sanity fields the person sent (only those are checked). */
  given: StaySanityField[];
  decisionNumber: string | null;
  /** Date-only, for the entry and the code. */
  decisionDate: Date | null;
  /** For the legacy column: the given day, or the stored value verbatim. */
  legacyDecisionDate: Date | null;
  reasonCodes: LyDoTamDinhChiVuViec[];
  legalBasisClause: string | null;
  legalBasisContent: string | null;
  legacyBasis: string | null;
  assignedTeamId: string | null;
  custodyOfficerId: string | null;
  fileStatusId: string | null;
  content: string | null;
  receivedOn: Date | null;
  occurredOn: Date | null;
  severity: CapDoToiPham | null;
  /** The class and the offence day sent to replace the incident's (written on it with the status). */
  recordCells: { capDoToiPham?: CapDoToiPham | null; ngayXayRa?: Date | null };
  /** The limitation by the rule (BR-08): an opening is never set by hand, nor inherits the hand of the time before. */
  limitationEndsOn: Date | null;
  limitationMode: StayLimitationMode;
  required: Readonly<Partial<Record<StayRequiredField, unknown>>>;
}

/** The audit action the legacy status door writes; the door keeps writing the same line (AC-R02). */
const INCIDENT_STATUS_CHANGED = 'INCIDENT_STATUS_CHANGED';

/** The cells a restoration wrote on the entry, emptied when it is undone. */
const EMPTY_RESTORATION = {
  restoreDecisionNumber: null,
  restoreDecisionDate: null,
  restoreBasis: null,
  restoreResult: null,
} satisfies Prisma.StayEntryUpdateInput;

/** The cells a recorded expiry wrote on the entry, emptied when it is undone. */
const EMPTY_EXPIRY = {
  expiryConfirmed: false,
  expiryDecisionNumber: null,
  expiryDecisionDate: null,
  expiryResult: null,
  expiryReason: null,
} satisfies Prisma.StayEntryUpdateInput;

/** A date kept in a snapshot as an ISO string, back as a date (`null` stays `null`). */
const dateOf = (iso: string | null): Date | null =>
  iso === null ? null : new Date(iso);

/**
 * An entry taken away with everything that hangs on it, written out in that order (the schema would take most by CASCADE,
 * but the delete does not rest on how it is declared): its alert marks, reviews, accused, change rows and import rows;
 * the bells of its level notices, which would open a page that is not there; then the entry.
 */
async function deleteEntryWithRows(tx: Tx, entryId: string): Promise<void> {
  const own = { entryId };
  await tx.stayAlertSent.deleteMany({ where: own });
  await tx.stayEntryReview.deleteMany({ where: own });
  await tx.stayEntryAccused.deleteMany({ where: own });
  await tx.stayEntryChange.deleteMany({ where: own });
  await tx.stayImportBatchRow.deleteMany({ where: own });
  await tx.notification.deleteMany({
    where: {
      type: NotificationType.STAY_ALERT_LEVEL,
      link: STAY_ALERT_PATHS.entry(entryId),
    },
  });
  await tx.stayEntry.delete({ where: { id: entryId } });
}

const trimmed = (value: string | null | undefined): string | null => {
  const text = value?.trim();
  return text ? text : null;
};

/**
 * The date-only value (midnight UTC) of the calendar day in Việt Nam of `value`. A value that is not a date is handed
 * back as it is, for the sanity check to name it. Shared with the limitation service, which reads the record's days.
 */
export function calendarDay(value: Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const day = ngayVN(value);
  return day === '' ? value : new Date(`${day}T00:00:00.000Z`);
}

/** Codes the database reports a unique violation with: Prisma's, and PostgreSQL's through the driver adapter. */
const UNIQUE_VIOLATION_CODES = new Set(['P2002', '23505']);

/**
 * True for a unique violation, however the driver wraps it (the shape `isSerializationConflict` reads). Shared with the
 * commands of the register's own entries (`stay-entry-command.service.ts`).
 */
export function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, meta, cause } = error as {
    code?: unknown;
    meta?: {
      code?: unknown;
      driverAdapterError?: { cause?: { originalCode?: unknown } };
    };
    cause?: { originalCode?: unknown };
  };
  return [
    code,
    meta?.code,
    meta?.driverAdapterError?.cause?.originalCode,
    cause?.originalCode,
  ].some(
    (candidate) =>
      typeof candidate === 'string' && UNIQUE_VIOLATION_CODES.has(candidate),
  );
}

/** A request key that another command already used: `REQUEST_KEY_REUSED` (the one place that code is raised). */
function refuseReusedKey(): never {
  throw new StayRuleError(STAY_ERROR.REQUEST_KEY_REUSED);
}

/**
 * An opening of an entry from a record: the register, the source, the record, and where an ACTIVE entry holding the
 * record's place is looked for (BR-02: the register of an incident; both registers of a case, which is in Tạm đình chỉ
 * or in Đình chỉ, never both: BR-03).
 */
interface EntryOpening {
  register: StayRegisterKind;
  source: StaySource;
  incidentId: string | null;
  caseId: string | null;
  holds: Prisma.StayEntryWhereInput;
}

function incidentOpening(incidentId: string): EntryOpening {
  return {
    register: StayRegisterKind.SUSPENSION,
    source: StaySource.FROM_INCIDENT,
    incidentId,
    caseId: null,
    holds: { incidentId, register: StayRegisterKind.SUSPENSION },
  };
}

function caseOpening(register: StayRegisterKind, caseId: string): EntryOpening {
  return {
    register,
    source: StaySource.FROM_CASE,
    incidentId: null,
    caseId,
    holds: { caseId },
  };
}

/**
 * The entry a request key already opened: given back when it is this command's own (the same record, the same
 * register, opened from it), refused as a reused key otherwise.
 */
function replayOf(
  sent: StayEntry,
  opening: EntryOpening,
): { entry: StayEntry; created: false } {
  if (
    sent.incidentId !== opening.incidentId ||
    sent.caseId !== opening.caseId ||
    sent.register !== opening.register ||
    sent.source !== opening.source
  ) {
    refuseReusedKey();
  }
  return { entry: sent, created: false };
}

/**
 * The restoration a request key already did (L5, AC-16): given back when it is this command's own (the same incident,
 * still restored by it); refused as a reused key when the key restored another incident or opened an entry. `null` when
 * the key is new. The caller holds the key's advisory lock, so two commands with one key never both find it new.
 */
async function restoreReplayOf(
  tx: Tx,
  requestKey: string,
  incidentId: string,
): Promise<RestoreIncidentResult | null> {
  const done = await tx.stayEntry.findFirst({
    where: { recordSnapshot: { path: ['requestKey'], equals: requestKey } },
  });
  if (done) {
    if (
      done.incidentId !== incidentId ||
      done.status !== StayEntryStatus.RESTORED
    ) {
      refuseReusedKey();
    }
    const { restoredTo } = done.recordSnapshot as unknown as RestoreSnapshot;
    return { entry: done, status: restoredTo, applied: false };
  }
  const opened = await tx.stayEntry.findUnique({
    where: { requestKey },
    select: { id: true },
  });
  if (opened) refuseReusedKey();
  return null;
}

/**
 * The recording of an expiry a request key already did (L6, AC-16): given back when it is this command's own (the same
 * incident, still ended by it); refused as a reused key when the key did something else. `null` when the key is new.
 * The caller holds the key's advisory lock.
 */
async function expiryReplayOf(
  tx: Tx,
  requestKey: string,
  incidentId: string,
): Promise<RecordExpiryForIncidentResult | null> {
  const done = await tx.stayEntry.findFirst({
    where: { recordSnapshot: { path: ['requestKey'], equals: requestKey } },
  });
  if (done) {
    const snapshot = done.recordSnapshot as unknown as ExpirySnapshot;
    if (
      done.incidentId !== incidentId ||
      done.status !== StayEntryStatus.EXPIRED ||
      snapshot.action !== 'RECORD_EXPIRY' ||
      snapshot.recordedAs === null
    )
      refuseReusedKey();
    return { entry: done, status: snapshot.recordedAs, applied: false };
  }
  const opened = await tx.stayEntry.findUnique({
    where: { requestKey },
    select: { id: true },
  });
  if (opened) refuseReusedKey();
  return null;
}

/** The ACTIVE entry that holds the record's place for `opening`, if any. */
function activeHolderOf(tx: Tx, opening: EntryOpening) {
  return tx.stayEntry.findFirst({
    where: { ...opening.holds, status: StayEntryStatus.ACTIVE },
    select: { id: true, code: true, register: true },
  });
}

/**
 * Who is refused: the person, and the service that builds the read policy of the registers. Without the service the
 * policy cannot be asked, and the refusal then names nothing (the safe answer).
 */
export interface HolderReader {
  prisma: PrismaService | undefined;
  actor: StayActor;
}

/**
 * BR-02 refused, leading to the entry that holds the place: THE one way to say "this record already has an entry in
 * force" (the one place that code is raised). The entry (code, id) is named only to a person who may READ it by the read
 * policy of its register (`stayReadWhere`; BR-18, AC-111): whoever may not is told the fact, with no detail of the entry.
 */
export async function refuseSecondActive(
  tx: Tx,
  who: HolderReader,
  holder: { id: string; code: string; register: StayRegisterKind },
): Promise<never> {
  const mayName =
    who.prisma !== undefined &&
    (await tx.stayEntry.count({
      where: {
        AND: [
          { id: holder.id },
          await stayReadWhere(who.prisma, who.actor, holder.register, tx),
        ],
      },
    })) > 0;
  throw new StayRuleError(
    STAY_ERROR.RECORD_ALREADY_IN_REGISTER,
    mayName ? { entryId: holder.id, code: holder.code } : {},
  );
}

/**
 * What a unique violation while opening the entry means, read from the committed state (the index names are not
 * reported reliably by the driver adapter, the state is exact and also gives the entry to name): the request key is
 * held (a replay, or a reused key), or another writer opened an ACTIVE entry first. `null` when neither explains it.
 */
async function explainUniqueViolation(
  tx: Tx,
  who: HolderReader,
  opening: EntryOpening,
  requestKey: string | null,
): Promise<{ entry: StayEntry; created: false } | null> {
  if (requestKey !== null) {
    const sent = await tx.stayEntry.findUnique({ where: { requestKey } });
    if (sent) return replayOf(sent, opening);
  }
  const active = await activeHolderOf(tx, opening);
  if (active) await refuseSecondActive(tx, who, active);
  return null;
}

/**
 * Opens an entry under a savepoint: a unique violation (the request key, or BR-02 raced by another writer) is turned
 * into the register's answer AND leaves the caller's transaction usable, with the number of the code given back.
 */
async function openUnderSavepoint(
  tx: Tx,
  who: HolderReader,
  opening: EntryOpening,
  requestKey: string | null,
  create: () => Promise<StayEntry>,
): Promise<StayEntry | { entry: StayEntry; created: false }> {
  await tx.$executeRawUnsafe('SAVEPOINT stay_entry_open');
  try {
    const entry = await create();
    await tx.$executeRawUnsafe('RELEASE SAVEPOINT stay_entry_open');
    return entry;
  } catch (error) {
    await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT stay_entry_open');
    if (isUniqueViolation(error)) {
      const explained = await explainUniqueViolation(
        tx,
        who,
        opening,
        requestKey,
      );
      if (explained) return explained;
    }
    throw error;
  }
}

/**
 * A transition map of incidents as the register asks it (`VALID_TRANSITIONS`, or the restoration's own path): a step
 * the map does not have is refused with the status the incident is in.
 */
export function assertIncidentTransition(
  from: IncidentStatus,
  to: IncidentStatus,
  map: Record<string, readonly IncidentStatus[]> = VALID_TRANSITIONS,
): void {
  if (!(map[from] ?? []).includes(to)) {
    throw new StayRuleError(STAY_ERROR.RECORD_STATUS_NOT_ALLOWED, {
      status: from,
      target: to,
    });
  }
}

/**
 * The stamp the person read against the one stored now: `RECORD_CHANGED` with the stored one when they differ (the one
 * place that code is raised). Left out, nothing is compared.
 */
function assertUnchanged(
  expected: string | Date | null | undefined,
  stored: Date,
): void {
  if (expected === null || expected === undefined) return;
  if (new Date(expected).getTime() !== stored.getTime()) {
    throw new StayRuleError(STAY_ERROR.RECORD_CHANGED, {
      updatedAt: stored.toISOString(),
    });
  }
}

/**
 * An incident handed to another team and not received there yet (its intake stage set and not "Đã nhận") takes no
 * business action (`IncidentsService.checkReceivedForBusiness`), suspension and restoration included. Judged on the row
 * the door locked, so a handoff sent between a caller's read and the lock refuses too, whoever the caller is. The one
 * place that code is raised.
 */
export function assertIncidentReceived(
  incident: Pick<Incident, 'intakeStage'>,
): void {
  const { intakeStage } = incident;
  if (intakeStage !== null && intakeStage !== IncidentIntakeStage.DA_NHAN)
    throw new StayRuleError(STAY_ERROR.RECORD_NOT_RECEIVED, {
      intakeStage,
    });
}

/**
 * The entry of the record in `register` a closing ends, its row locked after the record's (the order every command of
 * the door takes): the one `where` picks, or `RECORD_NOT_IN_REGISTER` (the one place that code is raised).
 */
async function lockedEntry(
  tx: Tx,
  record: StayRecordRef,
  register: StayRegisterKind,
  where: { id: string } | { status: StayEntryStatus },
): Promise<StayEntry> {
  const found = await tx.stayEntry.findFirst({
    where: {
      ...(record.kind === StayRecordKind.INCIDENT
        ? { incidentId: record.id }
        : { caseId: record.id }),
      register,
      ...where,
    },
    select: { id: true },
  });
  if (!found) {
    throw new StayRuleError(STAY_ERROR.RECORD_NOT_IN_REGISTER, {
      recordKind: record.kind,
    });
  }
  await tx.$queryRaw`SELECT id FROM "stay_entries" WHERE id = ${found.id} FOR NO KEY UPDATE`;
  return tx.stayEntry.findUniqueOrThrow({ where: { id: found.id } });
}

/**
 * An entry whose limitation has run out (the level "Đã hết thời hiệu": today in Việt Nam after its last day) is not
 * restored, whichever register and door (BR-32, AC-91): a person with `adjustLimitation` sets a later date by hand
 * first. "Không áp dụng thời hiệu" has no end. An entry that holds no date (one loaded from legacy data is not computed,
 * BR-28, nor is the one the legacy route opens just before restoring) is judged by the rule's date of its own values
 * (`years`: the settings), for this check ONLY: nothing is written on the entry or the record. Neither date computable
 * (no classification, no day): no end. The date typed on the record itself does not count (docs/decisions.md). The
 * one place that code is raised.
 */
function assertLimitationNotExpired(
  entry: StayEntry,
  now: Date,
  years: LimitationYears,
): void {
  const { endsOn } = limitationOf(entry, years);
  if (endsOn === null) return;
  if (
    alertLevelOf(endsOn, todayInVietnam(now)).level === StayAlertLevel.EXPIRED
  )
    throw new StayRuleError(STAY_ERROR.RESTORE_LIMITATION_EXPIRED, {
      limitationEndsOn: endsOn.toISOString().slice(0, 10),
    });
}

/**
 * The last day of the limitation of `entry` as the rules read it: the date it holds, else the rule's date of its own
 * values (an entry loaded from legacy data holds none, BR-28); `applies` is false for "Không áp dụng thời hiệu", which
 * has no end. `endsOn` is `null` when there is no end to judge by (it does not apply, or no class or day to compute it
 * from). Nothing is written.
 */
function limitationOf(
  entry: StayEntry,
  years: LimitationYears,
): { applies: boolean; endsOn: Date | null } {
  if (entry.limitationMode === StayLimitationMode.NOT_APPLICABLE)
    return { applies: false, endsOn: null };
  return {
    applies: true,
    endsOn:
      entry.limitationEndsOn ??
      computeLimitation({
        severity: entry.severity,
        occurredOn: entry.occurredOn,
        receivedOn: entry.receivedOn,
        years,
      }).endsOn,
  };
}

/**
 * "Ghi nhận hết thời hiệu" is for an entry whose limitation has run out (BR-12, AC-41): the level "Đã hết thời hiệu"
 * (today in Việt Nam after the last day). An entry with no date computable is recorded too, with a reason. One that is
 * still running, or to which the limitation does not apply, is refused with its last day. BR-18: who may not read the
 * limitation of the case records no expiry of it, whatever it holds, as for a restoration (the answer would tell it).
 * The one place that code is raised, together with its unreadable twin.
 */
async function assertExpiryRecordable(
  tx: Tx,
  actor: StayActor,
  entry: StayEntry,
  now: Date,
  reason: string | null,
): Promise<void> {
  const unseen = await stayCellsHiddenFrom(tx, actor.id, entry);
  if (unseen('limitationEndsOn'))
    throw new StayRuleError(STAY_ERROR.EXPIRY_LIMITATION_UNREADABLE);
  const { applies, endsOn } = limitationOf(
    entry,
    (await readStaySettings(tx)).limitationYears,
  );
  if (applies && endsOn === null) {
    // No date to judge by: the person's reason stands in for it.
    assertFieldsFilled({ expiryReason: reason }, ['expiryReason']);
    return;
  }
  if (
    endsOn === null ||
    alertLevelOf(endsOn, todayInVietnam(now)).level !== StayAlertLevel.EXPIRED
  )
    throw new StayRuleError(STAY_ERROR.EXPIRY_NOT_REACHED, {
      limitationEndsOn: endsOn === null ? null : dateOnlyText(endsOn),
    });
}

/**
 * The decision that records an expiry (BR-12): its number and its day given, the number short enough, the day neither
 * after today, nor before the receipt of the entry, nor before the decision that suspended. Returns them cleaned.
 */
function assertExpiryDecision(
  entry: StayEntry,
  input: { decisionNumber?: string | null; decisionDate?: Date | null },
  now: Date,
): { number: string; day: Date } {
  const number = trimmed(input.decisionNumber);
  const day = calendarDay(input.decisionDate);
  assertFieldsFilled(
    { expiryDecisionNumber: number, expiryDecisionDate: day },
    ['expiryDecisionNumber', 'expiryDecisionDate'],
  );
  assertSanity(
    { decisionNumber: number, decisionDate: day, receivedOn: entry.receivedOn },
    {
      today: now,
      changed: ['decisionNumber', 'decisionDate'],
      decisionNumberField: 'expiryDecisionNumber',
    },
  );
  assertRestoreNotBeforeSuspension(
    day as Date,
    entry.decisionDate,
    'expiryDecisionDate',
  );
  return { number: number as string, day: day as Date };
}

/** The limitation date a record held before an opening, as its creation row keeps it: the day in Việt Nam, or none. */
function recordLimitationOf(before: Date | null): {
  recordLimitationEndsOn: string | null;
} {
  return { recordLimitationEndsOn: before === null ? null : ngayVN(before) };
}

/**
 * The restoration decision, or the decision recording the expiry (`field`), is not dated before the decision that
 * suspended (the one place that code is raised).
 */
function assertRestoreNotBeforeSuspension(
  restoreDecisionDate: Date,
  suspensionDecisionDate: Date | null,
  field = 'restoreDecisionDate',
): void {
  if (suspensionDecisionDate === null) return;
  if (ngayVN(restoreDecisionDate) < ngayVN(suspensionDecisionDate)) {
    throw new StayRuleError(STAY_ERROR.RESTORE_DATE_BEFORE_DECISION, {
      field,
    });
  }
}

/**
 * What a restoration of the ACTIVE entry of a case is refused for (BR-05, BR-32): the limitation it holds, the
 * decision typed, the day of it. The ONE place that judges it: `closeForCase` calls it before it writes, and "Tạo hồ sơ
 * mới" calls it inside the transaction that makes the case, so that a restoration the case's edit would refuse leaves no
 * case, no code of the counter and no attachment behind (BR-17). Returns the decision cleaned.
 *
 * BR-18: a refusal must not tell what the person may not read. The limitation is not a check to leave out: who may not
 * read it restores nothing, whatever it holds (BR-32). The decision date is left unchecked for them.
 */
export async function assertCaseEntryRestorable(
  tx: Tx,
  actor: StayActor,
  entry: StayEntry,
  decision: CaseRestoreDecision,
  now: Date,
): Promise<{
  restoreDecisionNumber: string;
  decisionDay: Date;
  restoreBasis: string;
}> {
  const unseen = await stayCellsHiddenFrom(tx, actor.id, entry);
  if (unseen('limitationEndsOn'))
    throw new StayRuleError(STAY_ERROR.RESTORE_LIMITATION_UNREADABLE);
  assertLimitationNotExpired(
    entry,
    now,
    (await readStaySettings(tx)).limitationYears,
  );

  const restoreDecisionNumber = trimmed(decision.number);
  const restoreDecisionDate = calendarDay(decision.date);
  const restoreBasis = trimmed(decision.basis);
  assertFieldsFilled(
    { restoreDecisionNumber, restoreDecisionDate, restoreBasis },
    RESTORE_REQUIRED,
  );
  // Filled, as just asserted.
  const decisionDay = restoreDecisionDate as Date;
  assertDecisionDateNotFuture('restoreDecisionDate', decisionDay, now);
  assertRestoreNotBeforeSuspension(
    decisionDay,
    unseen('decisionDate') ? null : entry.decisionDate,
  );
  return {
    restoreDecisionNumber: restoreDecisionNumber as string,
    decisionDay,
    restoreBasis: restoreBasis as string,
  };
}

/**
 * `assertDiscontinuationNotBeforeSuspension` for this person: as for a restoration (BR-18), a suspension day the person
 * may not read is not compared, the refusal would tell it.
 */
async function assertDiscontinuationDay(
  tx: Tx,
  actor: StayActor,
  suspension: { register: StayRegisterKind; caseId: string | null },
  suspendedOn: Date | null,
  discontinuedOn: Date | null,
): Promise<void> {
  const unseen = await stayCellsHiddenFrom(tx, actor.id, suspension);
  assertDiscontinuationNotBeforeSuspension(
    discontinuedOn,
    unseen('decisionDate') ? null : suspendedOn,
  );
}

/**
 * The ONE door through which a record goes into or out of suspension or discontinuation (BR-03, BR-40): it opens or
 * closes the register entry and writes the record's status and legacy columns (BR-21) in the caller's transaction.
 *
 * Every command takes the transaction it runs in, so that the status door of the incidents, the legal actions of the
 * cases and the register's own routes compose it into theirs. Permission and reach are the caller's; this door owns
 * the rules of the register.
 */
@Injectable()
export class StayRegisterService {
  constructor(
    private readonly audit: AuditService,
    private readonly deadlineRules: DeadlineRulesService,
    private readonly deadlineWriter: RecordDeadlineWriter,
    // The read policy of the registers needs it (a refusal names the holder entry only to a person who may read it).
    // The application always injects it; a door built without it names no holder, the safe answer.
    private readonly prisma?: PrismaService,
  ) {}

  /** Who a refusal of BR-02 is told to: the person and the service of the read policy. */
  private holderReader(actor: StayActor): HolderReader {
    return { prisma: this.prisma, actor };
  }

  /**
   * Suspends an incident: the row locked, the request key and the stamp compared, one ACTIVE entry per register
   * (BR-02), the transition map, the rules of an entry (BR-27), then the entry (source FROM_INCIDENT, the status
   * before, "Lần thứ" by BR-07, a code by BR-25), the legacy columns (the counter never goes down), the status, the
   * status history row and the audit lines of the legacy door, the entry's history row and audit line.
   *
   * @param now the clock: "today" of the date checks, and the year of the code of an entry without a decision date.
   */
  async suspendIncident(
    tx: Tx,
    input: SuspendIncidentInput,
    actor: StayActor,
    now: Date = new Date(),
  ): Promise<SuspendIncidentResult> {
    const incident = await lockIncident(tx, input.incidentId);
    const opening = incidentOpening(incident.id);

    // After the lock: a command resent while the first was running reads what the first wrote.
    const requestKey = trimmed(input.requestKey);
    if (requestKey !== null) {
      const sent = await tx.stayEntry.findUnique({ where: { requestKey } });
      if (sent) return replayOf(sent, opening);
    }

    // Before the stamp: a handoff sent since the caller's read is named for what it is, not as a mere change.
    assertIncidentReceived(incident);
    assertUnchanged(input.expectedUpdatedAt, incident.updatedAt);
    input.assertCustody?.(incident);

    const active = await activeHolderOf(tx, opening);
    if (active) await refuseSecondActive(tx, this.holderReader(actor), active);
    assertIncidentTransition(incident.status, IncidentStatus.TAM_DINH_CHI);

    const existingEntries = await tx.stayEntry.count({
      where: { incidentId: incident.id, register: StayRegisterKind.SUSPENSION },
    });
    // The decision stored on an incident that was never suspended before is the one of this suspension (the legacy
    // body may leave it out). After a suspension, those columns hold the EARLIER decision: never inherited.
    const inherits = incident.soLanTamDinhChiVV === 0 && existingEntries === 0;
    const values = await this.suspensionValues(tx, incident, input, inherits);
    assertRequiredOnSave({
      source: StaySource.FROM_INCIDENT,
      operation: 'CREATE',
      values: values.required,
    });
    assertSanity(
      {
        decisionNumber: values.decisionNumber,
        decisionDate: values.decisionDate,
        receivedOn: values.receivedOn,
      },
      { today: now, changed: values.given },
    );

    const sequenceNo = nextSequenceNo({
      recordCounter: incident.soLanTamDinhChiVV,
      existingEntries,
    });

    const opened = await openUnderSavepoint(
      tx,
      this.holderReader(actor),
      opening,
      requestKey,
      () =>
        this.createSuspensionEntry(tx, {
          incident,
          values,
          sequenceNo,
          requestKey,
          actor,
          now,
        }),
    );
    if ('created' in opened) return opened;
    const entry = opened;
    const { code } = entry;

    await tx.incident.update({
      where: { id: incident.id },
      data: {
        status: IncidentStatus.TAM_DINH_CHI,
        ...incidentSuspensionColumns({
          decisionNumber: values.decisionNumber,
          decisionDate: values.legacyDecisionDate,
          reasonCodes: values.reasonCodes,
          basisText: values.legacyBasis,
        }),
        soLanTamDinhChiVV: counterAfterOpening(
          incident.soLanTamDinhChiVV,
          sequenceNo,
        ),
        // One value with the entry (BR-34, AC-30): no date on the entry is no date on the record either.
        ngayHetThoiHieuVV: values.limitationEndsOn,
        // The class and the offence day the dialog sent (left out: undefined, not written).
        capDoToiPham: values.recordCells.capDoToiPham,
        ngayXayRa: values.recordCells.ngayXayRa,
        ...machMocGiaiQuyet(
          'incident',
          incident.status,
          IncidentStatus.TAM_DINH_CHI,
          incident.ngayGiaiQuyet,
          now,
        ),
      },
    });
    await tx.incidentStatusHistory.create({
      data: {
        incidentId: incident.id,
        fromStatus: incident.status,
        toStatus: IncidentStatus.TAM_DINH_CHI,
        changedById: actor.id,
        note: input.note ?? null,
      },
    });
    await tx.stayEntryChange.create({
      data: {
        entryId: entry.id,
        kind: STAY_CHANGE_KIND.CREATE,
        // The limitation date the incident held before this opening replaced it (AC-30): kept, not only suggested.
        oldValue: recordLimitationOf(incident.ngayHetThoiHieuVV),
        newValue: {
          source: entry.source,
          sequenceNo,
          previousStatus: incident.status,
        },
        changedById: actor.id,
      },
    });
    const origin = { ipAddress: actor.ipAddress, userAgent: actor.userAgent };
    await this.audit.log(
      {
        userId: actor.id,
        action: INCIDENT_STATUS_CHANGED,
        subject: 'Incident',
        subjectId: incident.id,
        metadata: {
          from: incident.status,
          to: IncidentStatus.TAM_DINH_CHI,
          note: input.note ?? undefined,
          decision: {
            number: values.decisionNumber,
            date: values.legacyDecisionDate?.toISOString(),
          },
          beforeDecision: {
            number: incident.soQuyetDinhTamDinhChiVV,
            date: incident.ngayTamDinhChiVV?.toISOString(),
          },
          // The incident's own cells the dialog changed with the status, before and after (as an edit of it audits).
          ...recordCellChanges(incident, values.recordCells),
        },
        ...origin,
      },
      tx,
    );
    await this.audit.log(
      {
        userId: actor.id,
        action: STAY_AUDIT.ENTRY_CREATED,
        subject: 'SuspensionEntry',
        subjectId: entry.id,
        metadata: {
          code,
          register: entry.register,
          recordKind: entry.recordKind,
          source: entry.source,
          incidentId: incident.id,
          sequenceNo,
          previousStatus: incident.status,
        },
        ...origin,
      },
      tx,
    );
    return {
      entry,
      created: true,
      recordLimitationBefore: incident.ngayHetThoiHieuVV,
    };
  }

  /**
   * Restores a suspended incident (L5, BR-05, BR-30, K-04): the row locked, the request key and the stamps compared,
   * the incident still in Tạm đình chỉ, the entry still ACTIVE, the decision number, date and basis given, the date
   * neither after today nor before the suspension decision. Then, in the caller's transaction: the incident back to the
   * status before (BR-05), the restoration columns and result written, the deadline set to the decision date plus the
   * active version of `THOI_HAN_PHUC_HOI` unless the processing flow keeps it; two status history rows, the marker
   * Phục hồi nguồn tin and 1 ms later the status before; the entry RESTORED with the record as it was and the ids of
   * those rows (`recordSnapshot`, for the undo); its change row and the audit lines.
   *
   * @param now the clock: "today" of the date checks, and the end of the entry.
   */
  async restoreIncident(
    tx: Tx,
    input: RestoreIncidentInput,
    actor: StayActor,
    now: Date = new Date(),
  ): Promise<RestoreIncidentResult> {
    // The versioned rule is read BEFORE any row is locked: it is a read of its own connection, and taking a second
    // connection of the pool while holding the incident's lock is how a busy pool starves.
    const rule = await this.deadlineRules.getActive(
      SETTINGS_KEY.THOI_HAN_PHUC_HOI,
    );
    const incident = await lockIncident(tx, input.incidentId);
    await input.assertReach?.(incident);
    // The years of the limitation, read before anything is written: they judge an entry that holds no date (BR-32).
    const { limitationYears } = await readStaySettings(tx);

    const requestKey = trimmed(input.requestKey);
    if (requestKey !== null) {
      // Commands sent with the same key wait for each other, whatever incident they name.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`stay-restore:${requestKey}`}))`;
      const replay = await restoreReplayOf(tx, requestKey, incident.id);
      if (replay) return replay;
    }
    // Before anything is opened or compared: a handoff sent since the caller's read refuses the restoration as it
    // refuses a suspension, whichever route called.
    assertIncidentReceived(incident);
    // Only now, with the rule read and the incident locked: the code counter's row lock the opening takes is held by a
    // transaction that never waits for another connection of the pool.
    if (input.openLegacyWhenMissing) {
      await openLegacySuspensionIfMissing(tx, incident, actor, this.audit, now);
    }

    // The entry the person opened is compared before the incident's status: of two people restoring it, the second is
    // told that it changed, not that the incident is no longer suspended.
    const named = trimmed(input.entryId);
    const record = { kind: StayRecordKind.INCIDENT, id: incident.id };
    const suspension = StayRegisterKind.SUSPENSION;
    const opened =
      named === null
        ? null
        : await lockedEntry(tx, record, suspension, { id: named });
    assertUnchanged(input.expectedUpdatedAt, incident.updatedAt);
    // The entry's stamp is the ENTRY's (E-08, SDC-04-07: "Bản ghi đã thay đổi").
    if (opened) assertEntryUnchanged(opened, input.expectedEntryUpdatedAt);
    assertIncidentTransition(
      incident.status,
      RESTORE_MARKER_STATUS,
      REGISTER_RESTORE_TRANSITIONS,
    );
    const entry =
      opened ??
      (await lockedEntry(tx, record, suspension, {
        status: StayEntryStatus.ACTIVE,
      }));
    if (!opened) assertEntryUnchanged(entry, input.expectedEntryUpdatedAt);
    const endedStatus = transitionTarget(
      {
        register: entry.register,
        recordKind: entry.recordKind,
        status: entry.status,
        linked: true,
      },
      'RESTORE',
    );
    assertLimitationNotExpired(entry, now, limitationYears);

    const restoreDecisionNumber = trimmed(input.restoreDecisionNumber);
    const restoreDecisionDate = calendarDay(input.restoreDecisionDate);
    const restoreBasis = trimmed(input.restoreBasis);
    assertFieldsFilled(
      { restoreDecisionNumber, restoreDecisionDate, restoreBasis },
      input.basisOptional
        ? RESTORE_REQUIRED.filter((field) => field !== 'restoreBasis')
        : RESTORE_REQUIRED,
    );
    // Filled, as just asserted.
    const decisionDay = restoreDecisionDate as Date;
    assertDecisionDateNotFuture('restoreDecisionDate', decisionDay, now);
    assertRestoreNotBeforeSuspension(decisionDay, entry.decisionDate);

    const target = incidentRestoreTarget({
      previousStatus: entry.previousStatus,
      hasInvestigator: incident.investigatorId !== null,
      chosen:
        input.chosenStatus ??
        (input.defaultTargetByInvestigator
          ? incident.investigatorId !== null
            ? IncidentStatus.DA_PHAN_CONG
            : IncidentStatus.DANG_XAC_MINH
          : null),
    });
    assertIncidentTransition(
      RESTORE_MARKER_STATUS,
      target,
      REGISTER_RESTORE_TRANSITIONS,
    );

    const deadline = await this.restoredDeadline(
      tx,
      incident.id,
      decisionDay,
      rule,
    );
    const restoreResult = input.restoreResult ?? null;
    await tx.incident.update({
      where: { id: incident.id },
      data: {
        status: target,
        soQuyetDinhPhucHoiVV: restoreDecisionNumber,
        ngayPhucHoiVV: decisionDay,
        ketQuaPhucHoiVuViec: restoreResult,
        ...(deadline.written ? { deadline: deadline.value } : {}),
        ...machMocGiaiQuyet(
          'incident',
          incident.status,
          target,
          incident.ngayGiaiQuyet,
          now,
        ),
      },
    });
    const historyIds = await writeRestoreHistory(
      tx,
      incident,
      target,
      actor.id,
      input.note ?? null,
    );

    const snapshot: RestoreSnapshot = {
      action: 'RESTORE',
      status: incident.status,
      deadline: incident.deadline?.toISOString() ?? null,
      deadlineWritten: deadline.written,
      deadlineRuleVersionId: deadline.ruleVersionId,
      columns: {
        soQuyetDinhPhucHoiVV: incident.soQuyetDinhPhucHoiVV,
        ngayPhucHoiVV: incident.ngayPhucHoiVV?.toISOString() ?? null,
        ketQuaPhucHoiVuViec: incident.ketQuaPhucHoiVuViec,
        ngayGiaiQuyet: incident.ngayGiaiQuyet?.toISOString() ?? null,
      },
      restoredTo: target,
      historyIds,
      requestKey,
    };
    const ended = await tx.stayEntry.update({
      where: { id: entry.id },
      data: {
        status: endedStatus,
        restoreDecisionNumber,
        restoreDecisionDate: decisionDay,
        restoreBasis,
        restoreResult,
        endedAt: now,
        recordSnapshot: snapshot as unknown as Prisma.InputJsonObject,
      },
    });
    await tx.stayEntryChange.create({
      data: {
        entryId: entry.id,
        kind: STAY_CHANGE_KIND.RESTORE,
        oldValue: { status: entry.status },
        newValue: { status: endedStatus, recordStatus: target },
        changedById: actor.id,
      },
    });

    const origin = { ipAddress: actor.ipAddress, userAgent: actor.userAgent };
    await this.audit.log(
      {
        userId: actor.id,
        action: INCIDENT_STATUS_CHANGED,
        subject: 'Incident',
        subjectId: incident.id,
        metadata: {
          from: incident.status,
          through: RESTORE_MARKER_STATUS,
          to: target,
          note: input.note ?? undefined,
          decision: {
            number: restoreDecisionNumber,
            date: decisionDay.toISOString(),
          },
          beforeDecision: {
            number: incident.soQuyetDinhPhucHoiVV,
            date: incident.ngayPhucHoiVV?.toISOString(),
          },
        },
        ...origin,
      },
      tx,
    );
    await this.audit.log(
      {
        userId: actor.id,
        action: STAY_AUDIT.ENTRY_RESTORED,
        subject: 'SuspensionEntry',
        subjectId: entry.id,
        metadata: {
          code: entry.code,
          incidentId: incident.id,
          recordStatus: target,
          deadlineWritten: deadline.written,
        },
        ...origin,
      },
      tx,
    );
    return { entry: ended, status: target, applied: true };
  }

  /**
   * Opens the entry of a case in `register` (AC-27, K-03), in the caller's transaction: the execution of a legal action,
   * or the edit of a case not under legal actions. The case locked, the request key, no ACTIVE entry of the case in
   * either register (BR-02, BR-03), what was sent checked (BR-27: incomplete is saved and flagged, nonsense is refused),
   * then the entry (source FROM_CASE, the status AND the investigation phase before (BR-04), "Lần thứ" by BR-07, a code
   * by BR-25, the accused in order) and the legacy columns of the case the legal actions never wrote (BR-21, AC-30),
   * with the shared cells the register group changed (BR-34). The status and phase of the case are NOT written here:
   * the caller moves the case, in the same transaction.
   *
   * @param now the clock: "today" of the date checks, and the year of the code of an entry without a decision date.
   */
  async openForCase(
    tx: Tx,
    input: OpenForCaseInput,
    actor: StayActor,
    now: Date = new Date(),
  ): Promise<OpenForCaseResult> {
    const record = await lockCase(tx, input.caseRecord.id);
    const opening = caseOpening(input.register, record.id);

    // After the lock: a command resent while the first was running reads what the first wrote.
    const requestKey = trimmed(input.requestKey);
    if (requestKey !== null) {
      const sent = await tx.stayEntry.findUnique({ where: { requestKey } });
      if (sent) return replayOf(sent, opening);
    }
    const active = await activeHolderOf(tx, opening);
    if (active) await refuseSecondActive(tx, this.holderReader(actor), active);

    const values = await caseOpeningValues(tx, record, input, now);
    // Suspended before the register existed: there is no suspension entry, the case alone holds the day.
    if (
      input.register === StayRegisterKind.DISCONTINUATION &&
      input.caseRecord.status === CaseStatus.TAM_DINH_CHI
    )
      await assertDiscontinuationDay(
        tx,
        actor,
        { register: StayRegisterKind.SUSPENSION, caseId: record.id },
        record.ngayTamDinhChi,
        values.decisionDate,
      );
    return this.writeCaseOpening(tx, {
      opening,
      record,
      caseRecord: input.caseRecord,
      values,
      requestKey,
      previousEntryId: null,
      actor,
      now,
    });
  }

  /**
   * Records that the limitation of a suspended case has run out (BR-12, AC-43, F1), in the caller's transaction: the
   * execution of `REVIEW_EXPIRY`. The case locked, then its ACTIVE suspension entry (`RECORD_NOT_IN_REGISTER` when it
   * has none); the decision number and date given, checked as those of an opening (BR-27). The entry stays ACTIVE, marked
   * "Đã xác nhận hết thời hiệu" with the four cells of the decision, a later record replacing an earlier one (kept in its
   * history). No column of the case is written and the case stays as it is. A limitation that later moves to a day still
   * running takes the mark off (`clearUnsettledExpiry`).
   *
   * @param now the clock: "today" of the date checks.
   */
  async recordExpiryForCase(
    tx: Tx,
    input: RecordExpiryForCaseInput,
    actor: StayActor,
    now: Date = new Date(),
  ): Promise<RecordExpiryForCaseResult> {
    const record = await lockCase(tx, input.caseId);
    const entry = await lockedEntry(
      tx,
      { kind: StayRecordKind.CASE, id: record.id },
      StayRegisterKind.SUSPENSION,
      { status: StayEntryStatus.ACTIVE },
    );
    transitionTarget(
      {
        register: entry.register,
        recordKind: entry.recordKind,
        status: entry.status,
        linked: true,
      },
      'CONFIRM_EXPIRY',
    );
    // BR-12: only a limitation that ran out (or one that cannot be computed, with a reason) is recorded as expired.
    await assertExpiryRecordable(
      tx,
      actor,
      entry,
      now,
      trimmed(input.decision.reason),
    );
    const expiryDecisionNumber = trimmed(input.decision.number);
    const expiryDecisionDate = calendarDay(input.decision.date);
    assertFieldsFilled({ expiryDecisionNumber, expiryDecisionDate }, [
      'expiryDecisionNumber',
      'expiryDecisionDate',
    ]);
    assertSanity(
      {
        decisionNumber: expiryDecisionNumber,
        decisionDate: expiryDecisionDate,
        receivedOn: entry.receivedOn,
      },
      { today: now, changed: ['decisionNumber', 'decisionDate'] },
    );

    const recorded = await tx.stayEntry.update({
      where: { id: entry.id },
      data: {
        expiryConfirmed: true,
        expiryDecisionNumber,
        expiryDecisionDate,
        expiryResult: trimmed(input.decision.result),
        expiryReason: trimmed(input.decision.reason),
      },
    });
    await tx.stayEntryChange.create({
      data: {
        entryId: entry.id,
        kind: STAY_CHANGE_KIND.CONFIRM_EXPIRY,
        oldValue: expiryCellsOf(entry),
        newValue: expiryCellsOf(recorded),
        reason: trimmed(input.decision.reason),
        changedById: actor.id,
      },
    });
    await this.audit.log(
      {
        userId: actor.id,
        action: STAY_AUDIT.ENTRY_EXPIRY_RECORDED,
        subject: entrySubjectOf(entry.register),
        subjectId: entry.id,
        metadata: {
          code: entry.code,
          caseId: record.id,
          register: entry.register,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
    return { entry: recorded };
  }

  /**
   * Whether the expiry of `entry` may be recorded today (BR-12, BR-18), without recording it: the check of a command that
   * only drafts the action (a case under legal actions). Raises the codes `recordExpiryForCase` would. Nothing is written.
   *
   * @param now the clock: "today" of the level.
   */
  async checkExpiryRecordable(
    tx: Tx,
    entry: StayEntry,
    actor: StayActor,
    reason: string | null | undefined,
    now: Date = new Date(),
  ): Promise<void> {
    await assertExpiryRecordable(tx, actor, entry, now, trimmed(reason));
  }

  /**
   * Records the expiry of an incident's suspension (L6.3, BR-12, AC-42), in the caller's transaction: the incident locked,
   * the request key, the handoff guard, the stamps compared, the incident still in Tạm đình chỉ and the entry ACTIVE; the
   * limitation having run out, or being impossible to compute with a reason given (`assertExpiryRecordable`); the
   * decision number and date given, the date neither after today nor before the suspension decision. Then: the incident
   * to the expiry status chosen, with the row of its status history; the entry EXPIRED with the four cells of the decision
   * and the record as it was (`recordSnapshot`, for the undo, BR-35); its change row and the audit lines.
   *
   * @param now the clock: "today" of the date checks, and the end of the entry.
   */
  async recordExpiryForIncident(
    tx: Tx,
    input: RecordExpiryForIncidentInput,
    actor: StayActor,
    now: Date = new Date(),
  ): Promise<RecordExpiryForIncidentResult> {
    const incident = await lockIncident(tx, input.incidentId);
    await input.assertReach?.(incident);

    const requestKey = trimmed(input.requestKey);
    if (requestKey !== null) {
      // Commands sent with the same key wait for each other, whatever incident they name.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`stay-expiry:${requestKey}`}))`;
      const replay = await expiryReplayOf(tx, requestKey, incident.id);
      if (replay) return replay;
    }
    assertIncidentReceived(incident);
    if (input.openLegacyWhenMissing)
      await openLegacySuspensionIfMissing(tx, incident, actor, this.audit, now);

    // The entry the person opened is compared before the incident's status, as a restoration does.
    const named = trimmed(input.entryId);
    const record = { kind: StayRecordKind.INCIDENT, id: incident.id };
    const suspension = StayRegisterKind.SUSPENSION;
    const opened =
      named === null
        ? null
        : await lockedEntry(tx, record, suspension, { id: named });
    assertUnchanged(input.expectedUpdatedAt, incident.updatedAt);
    if (opened) assertEntryUnchanged(opened, input.expectedEntryUpdatedAt);
    const entry =
      opened ??
      (await lockedEntry(tx, record, suspension, {
        status: StayEntryStatus.ACTIVE,
      }));
    if (!opened) assertEntryUnchanged(entry, input.expectedEntryUpdatedAt);
    const endedStatus = transitionTarget(
      {
        register: entry.register,
        recordKind: entry.recordKind,
        status: entry.status,
        linked: true,
      },
      'RECORD_EXPIRY',
    );

    const target = trimmed(input.result) as IncidentStatus | null;
    assertFieldsFilled({ expiryResult: target }, ['expiryResult']);
    assertIncidentTransition(
      incident.status,
      target as IncidentStatus,
      EXPIRY_TRANSITIONS,
    );
    const recordedAs = target as IncidentStatus;
    const reason = trimmed(input.reason);
    await assertExpiryRecordable(tx, actor, entry, now, reason);
    const decision = assertExpiryDecision(entry, input, now);

    const written = await tx.incident.update({
      where: { id: incident.id },
      data: {
        status: recordedAs,
        ...machMocGiaiQuyet(
          'incident',
          incident.status,
          recordedAs,
          incident.ngayGiaiQuyet,
          now,
        ),
      },
      select: { id: true },
    });
    const row = await tx.incidentStatusHistory.create({
      data: {
        incidentId: written.id,
        fromStatus: incident.status,
        toStatus: recordedAs,
        changedById: actor.id,
        note: input.note ?? null,
      },
      select: { id: true },
    });
    const snapshot: ExpirySnapshot = {
      action: 'RECORD_EXPIRY',
      recordKind: StayRecordKind.INCIDENT,
      status: incident.status,
      deadline: incident.deadline?.toISOString() ?? null,
      columns: { ngayGiaiQuyet: incident.ngayGiaiQuyet?.toISOString() ?? null },
      recordedAs,
      historyIds: [row.id],
      continuedById: null,
      requestKey,
    };
    const ended = await tx.stayEntry.update({
      where: { id: entry.id },
      data: {
        status: endedStatus,
        expiryConfirmed: true,
        expiryDecisionNumber: decision.number,
        expiryDecisionDate: decision.day,
        expiryResult: recordedAs,
        expiryReason: reason,
        endedAt: now,
        recordSnapshot: snapshot as unknown as Prisma.InputJsonObject,
      },
    });
    await tx.stayEntryChange.create({
      data: {
        entryId: entry.id,
        kind: STAY_CHANGE_KIND.RECORD_EXPIRY,
        oldValue: { status: entry.status, ...expiryCellsOf(entry) },
        newValue: {
          status: endedStatus,
          recordStatus: recordedAs,
          ...expiryCellsOf(ended),
        },
        reason,
        changedById: actor.id,
      },
    });
    const origin = { ipAddress: actor.ipAddress, userAgent: actor.userAgent };
    await this.audit.log(
      {
        userId: actor.id,
        action: INCIDENT_STATUS_CHANGED,
        subject: 'Incident',
        subjectId: incident.id,
        metadata: {
          from: incident.status,
          to: recordedAs,
          note: input.note ?? undefined,
          decision: {
            number: decision.number,
            date: decision.day.toISOString(),
          },
        },
        ...origin,
      },
      tx,
    );
    await this.audit.log(
      {
        userId: actor.id,
        action: STAY_AUDIT.ENTRY_EXPIRY_RECORDED,
        subject: 'SuspensionEntry',
        subjectId: entry.id,
        metadata: {
          code: entry.code,
          incidentId: incident.id,
          register: entry.register,
          recordStatus: recordedAs,
        },
        ...origin,
      },
      tx,
    );
    return { entry: ended, status: recordedAs, applied: true };
  }

  /**
   * Records the expiry of an entry linked to no record (L6.5, BR-12, AC-90), in the caller's transaction, which has
   * locked the entry; no record is read or changed. An incident entry ends EXPIRED. A case entry ends
   * MOVED_TO_DISCONTINUATION and an entry of the discontinuation register, linked to no record either and carrying its
   * cells and its accused, continues it, the two joined both ways. Both keep the four cells of the decision and what the
   * undo needs (`recordSnapshot`, BR-35).
   *
   * @param now the clock: "today" of the date checks, and the end of the entry.
   */
  async recordExpiryOfUnlinked(
    tx: Tx,
    input: RecordExpiryOfUnlinkedInput,
    actor: StayActor,
    now: Date = new Date(),
  ): Promise<RecordExpiryOfUnlinkedResult> {
    await tx.$queryRaw`SELECT id FROM "stay_entries" WHERE id = ${input.entryId} FOR NO KEY UPDATE`;
    const entry = await tx.stayEntry.findUniqueOrThrow({
      where: { id: input.entryId },
    });
    if (entry.incidentId !== null || entry.caseId !== null)
      throw new Error(
        'recordExpiryOfUnlinked is for an entry linked to no record',
      );
    assertEntryUnchanged(entry, input.expectedUpdatedAt);
    const ofCase = entry.recordKind === StayRecordKind.CASE;
    const endedStatus = transitionTarget(
      {
        register: entry.register,
        recordKind: entry.recordKind,
        status: entry.status,
        linked: false,
      },
      ofCase ? 'MOVE_TO_DISCONTINUATION' : 'RECORD_EXPIRY',
    );
    let recordedAs: IncidentStatus | null = null;
    if (!ofCase) {
      const target = trimmed(input.result) as IncidentStatus | null;
      assertFieldsFilled({ expiryResult: target }, ['expiryResult']);
      assertIncidentTransition(
        IncidentStatus.TAM_DINH_CHI,
        target as IncidentStatus,
        EXPIRY_TRANSITIONS,
      );
      recordedAs = target;
    }
    const reason = trimmed(input.reason);
    await assertExpiryRecordable(tx, actor, entry, now, reason);
    const decision = assertExpiryDecision(entry, input, now);

    let continuation: StayEntry | null = null;
    if (ofCase) {
      const flags = entryFlags(entry.source, {
        recordKind: StayRecordKind.CASE,
        crimeId: entry.crimeId,
        content: entry.content,
        decisionNumber: decision.number,
        decisionDate: decision.day,
        assignedTeamId: entry.assignedTeamId,
      });
      continuation = await tx.stayEntry.create({
        data: {
          code: await nextStayCode(
            tx,
            StayRegisterKind.DISCONTINUATION,
            decision.day,
            now,
          ),
          register: StayRegisterKind.DISCONTINUATION,
          recordKind: StayRecordKind.CASE,
          source: entry.source,
          sequenceNo: nextSequenceNo({ recordCounter: 0, existingEntries: 0 }),
          previousStatus: entry.previousStatus,
          previousInvestigationPhase: entry.previousInvestigationPhase,
          crimeId: entry.crimeId,
          crimeAbbreviation: entry.crimeAbbreviation,
          content: entry.content,
          receivedOn: entry.receivedOn,
          occurredOn: entry.occurredOn,
          severity: entry.severity,
          prosecutionDecisionNumber: entry.prosecutionDecisionNumber,
          prosecutionDecisionDate: entry.prosecutionDecisionDate,
          decisionNumber: decision.number,
          decisionDate: decision.day,
          limitationEndsOn: entry.limitationEndsOn,
          limitationMode: entry.limitationMode,
          limitationAdjustReason: entry.limitationAdjustReason,
          fileStatusId: entry.fileStatusId,
          assignedTeamId: entry.assignedTeamId,
          custodyOfficerId: entry.custodyOfficerId,
          custodyOfficerName: entry.custodyOfficerName,
          missingInfo: flags.missingInfo,
          missingDecision: flags.missingDecision,
          officerUnassigned: entry.officerUnassigned,
          everLinked: entry.everLinked,
          previousEntryId: entry.id,
          createdById: actor.id,
          accused: {
            createMany: { data: await carriedAccused(tx, entry.id) },
          },
        },
      });
    }
    const snapshot: ExpirySnapshot = {
      action: 'RECORD_EXPIRY',
      recordKind: entry.recordKind,
      status: null,
      deadline: null,
      columns: { ngayGiaiQuyet: null },
      recordedAs,
      historyIds: [],
      continuedById: continuation?.id ?? null,
      requestKey: null,
    };
    const ended = await tx.stayEntry.update({
      where: { id: entry.id },
      data: {
        status: endedStatus,
        expiryConfirmed: true,
        expiryDecisionNumber: decision.number,
        expiryDecisionDate: decision.day,
        expiryResult: recordedAs,
        expiryReason: reason,
        endedAt: now,
        recordSnapshot: snapshot as unknown as Prisma.InputJsonObject,
      },
    });
    await tx.stayEntryChange.create({
      data: {
        entryId: entry.id,
        kind: STAY_CHANGE_KIND.RECORD_EXPIRY,
        oldValue: { status: entry.status, ...expiryCellsOf(entry) },
        newValue: {
          status: endedStatus,
          ...expiryCellsOf(ended),
          ...(continuation && {
            continuedById: continuation.id,
            continuedByCode: continuation.code,
          }),
        },
        reason,
        changedById: actor.id,
      },
    });
    const origin = { ipAddress: actor.ipAddress, userAgent: actor.userAgent };
    await this.audit.log(
      {
        userId: actor.id,
        action: STAY_AUDIT.ENTRY_EXPIRY_RECORDED,
        subject: entrySubjectOf(entry.register),
        subjectId: entry.id,
        metadata: {
          code: entry.code,
          register: entry.register,
          recordKind: entry.recordKind,
          ...(continuation && { continuedByCode: continuation.code }),
        },
        ...origin,
      },
      tx,
    );
    if (continuation) {
      await tx.stayEntryChange.create({
        data: {
          entryId: continuation.id,
          kind: STAY_CHANGE_KIND.CREATE,
          newValue: {
            source: continuation.source,
            sequenceNo: continuation.sequenceNo,
            previousEntryId: entry.id,
          },
          changedById: actor.id,
        },
      });
      await this.audit.log(
        {
          userId: actor.id,
          action: STAY_AUDIT.ENTRY_CREATED,
          subject: entrySubjectOf(continuation.register),
          subjectId: continuation.id,
          metadata: {
            code: continuation.code,
            register: continuation.register,
            recordKind: continuation.recordKind,
            source: continuation.source,
            previousEntryId: entry.id,
          },
          ...origin,
        },
        tx,
      );
    }
    return { entry: ended, continuation };
  }

  /**
   * Takes back a restoration or a recorded expiry of an entry linked to an INCIDENT (BR-35, AC-102, AC-119), in the
   * caller's transaction. The incident locked, the handoff guard (an incident handed to another team and not received
   * takes no business action, undoing included), the entry locked and compared with the stamp the person read; the entry
   * must have ended by `kind` and kept the record as it was; a reason is given; the ending is inside the window of days
   * counted in Việt Nam; no other entry holds the place (BR-02); the incident is still in the status the ending left it
   * in and no later row of its status history says somebody moved it since. Then: the incident goes back to the status,
   * the deadline (when the register wrote it) and the columns it had; the rows of the status history the ending wrote
   * are DELETED by the ids kept, and no reversing row is written, so every report counts the incident as it did before
   * (K-08); the entry is ACTIVE again with the cells of the ending emptied; its change row (with the reason) and the
   * audit lines, which name no value.
   *
   * @param now the clock: "today" of the window.
   */
  async undoIncidentEnding(
    tx: Tx,
    input: UndoIncidentEndingInput,
    actor: StayActor,
    now: Date = new Date(),
  ): Promise<UndoEndingResult> {
    const { undoRestoreDays } = await readStaySettings(tx);
    const incident = await lockIncident(tx, input.incidentId);
    await input.assertReach?.(incident);
    assertIncidentReceived(incident);
    const entry = await lockedEntry(
      tx,
      { kind: StayRecordKind.INCIDENT, id: incident.id },
      StayRegisterKind.SUSPENSION,
      { id: input.entryId },
    );
    assertEntryUnchanged(entry, input.expectedEntryUpdatedAt);
    const snapshot = assertUndoable(entry, input.kind);
    transitionTarget(
      {
        register: entry.register,
        recordKind: entry.recordKind,
        status: entry.status,
        linked: true,
      },
      'UNDO_ENDING',
    );
    const reason = trimmed(input.reason);
    assertFieldsFilled({ reason }, ['reason']);
    assertUndoWindow(entry, now, undoRestoreDays);
    const holder = await activeHolderOf(tx, incidentOpening(incident.id));
    if (holder) await refuseSecondActive(tx, this.holderReader(actor), holder);

    const endedWith =
      snapshot.action === 'RESTORE' ? snapshot.restoredTo : snapshot.recordedAs;
    const before = snapshot.status;
    const newest = await tx.incidentStatusHistory.findFirst({
      where: { incidentId: incident.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (
      endedWith === null ||
      before === null ||
      recordMovedOn({
        recordStatus: incident.status,
        endedWith,
        newestHistoryId: newest?.id ?? null,
        historyIds: snapshot.historyIds,
      })
    )
      refuseMovedOn(incident.status);

    await tx.incident.update({
      where: { id: incident.id },
      data:
        snapshot.action === 'RESTORE'
          ? {
              status: before,
              soQuyetDinhPhucHoiVV: snapshot.columns.soQuyetDinhPhucHoiVV,
              ngayPhucHoiVV: dateOf(snapshot.columns.ngayPhucHoiVV),
              ketQuaPhucHoiVuViec: snapshot.columns.ketQuaPhucHoiVuViec,
              ngayGiaiQuyet: dateOf(snapshot.columns.ngayGiaiQuyet),
              ...(snapshot.deadlineWritten
                ? { deadline: dateOf(snapshot.deadline) }
                : {}),
            }
          : {
              status: before,
              ngayGiaiQuyet: dateOf(snapshot.columns.ngayGiaiQuyet),
            },
    });
    await tx.incidentStatusHistory.deleteMany({
      where: { id: { in: snapshot.historyIds }, incidentId: incident.id },
    });

    const back = await tx.stayEntry.update({
      where: { id: entry.id },
      data: {
        status: StayEntryStatus.ACTIVE,
        endedAt: null,
        recordSnapshot: Prisma.DbNull,
        ...OUT_OF_ARCHIVE,
        ...(snapshot.action === 'RESTORE' ? EMPTY_RESTORATION : EMPTY_EXPIRY),
      },
    });
    await tx.stayEntryChange.create({
      data: {
        entryId: entry.id,
        kind:
          snapshot.action === 'RESTORE'
            ? STAY_CHANGE_KIND.UNDO_RESTORE
            : STAY_CHANGE_KIND.UNDO_EXPIRY,
        reason,
        oldValue: { status: entry.status },
        newValue: { status: back.status, recordStatus: before },
        changedById: actor.id,
      },
    });
    await recordLeftArchive(tx, this.audit, actor, entry, back);
    const origin = { ipAddress: actor.ipAddress, userAgent: actor.userAgent };
    await this.audit.log(
      {
        userId: actor.id,
        action: INCIDENT_STATUS_CHANGED,
        subject: 'Incident',
        subjectId: incident.id,
        metadata: {
          from: incident.status,
          to: before,
          undone: snapshot.action,
        },
        ...origin,
      },
      tx,
    );
    await this.audit.log(
      {
        userId: actor.id,
        action:
          snapshot.action === 'RESTORE'
            ? STAY_AUDIT.ENTRY_RESTORE_UNDONE
            : STAY_AUDIT.ENTRY_EXPIRY_UNDONE,
        subject: 'SuspensionEntry',
        subjectId: entry.id,
        metadata: {
          code: entry.code,
          incidentId: incident.id,
          recordStatus: before,
        },
        ...origin,
      },
      tx,
    );
    return { entry: back, recordStatus: before, removedContinuationCode: null };
  }

  /**
   * Takes back the recorded expiry of an entry linked to NO record (BR-35, L6.7, AC-102), in the caller's transaction,
   * which has locked the entry: no record is read or changed. The entry must have ended by the expiry and kept its
   * snapshot, a reason is given and the ending is inside the window. A case entry that was moved to the discontinuation
   * register takes back the entry that continues it, deleted with its accused and rows, unless somebody has used it since
   * (it is no longer in force, was linked to a record, reviewed, edited, archived, or something continues or merges into it).
   *
   * @param now the clock: "today" of the window.
   */
  async undoUnlinkedExpiry(
    tx: Tx,
    input: UndoUnlinkedExpiryInput,
    actor: StayActor,
    now: Date = new Date(),
  ): Promise<UndoEndingResult> {
    const { undoRestoreDays } = await readStaySettings(tx);
    await tx.$queryRaw`SELECT id FROM "stay_entries" WHERE id = ${input.entryId} FOR NO KEY UPDATE`;
    const entry = await tx.stayEntry.findUniqueOrThrow({
      where: { id: input.entryId },
    });
    assertEntryUnchanged(entry, input.expectedEntryUpdatedAt);
    // What the person asked for first (a restoration of an entry with no record is nothing to undo), then the expiry.
    assertUndoable(entry, input.kind);
    const snapshot = assertUndoable(entry, 'RECORD_EXPIRY');
    if (entry.incidentId !== null || entry.caseId !== null)
      throw new Error('undoUnlinkedExpiry is for an entry linked to no record');
    transitionTarget(
      {
        register: entry.register,
        recordKind: entry.recordKind,
        status: entry.status,
        linked: false,
      },
      'UNDO_ENDING',
    );
    const reason = trimmed(input.reason);
    assertFieldsFilled({ reason }, ['reason']);
    assertUndoWindow(entry, now, undoRestoreDays);

    const continuation =
      snapshot.action === 'RECORD_EXPIRY' && snapshot.continuedById
        ? await this.continuationToTakeBack(tx, entry, snapshot.continuedById)
        : null;
    const back = await tx.stayEntry.update({
      where: { id: entry.id },
      data: {
        status: StayEntryStatus.ACTIVE,
        endedAt: null,
        recordSnapshot: Prisma.DbNull,
        ...OUT_OF_ARCHIVE,
        ...EMPTY_EXPIRY,
      },
    });
    if (continuation) await deleteEntryWithRows(tx, continuation.id);
    await tx.stayEntryChange.create({
      data: {
        entryId: entry.id,
        kind: STAY_CHANGE_KIND.UNDO_EXPIRY,
        reason,
        oldValue: { status: entry.status },
        newValue: {
          status: back.status,
          ...(continuation && { removedContinuationCode: continuation.code }),
        },
        changedById: actor.id,
      },
    });
    await recordLeftArchive(tx, this.audit, actor, entry, back);
    await this.audit.log(
      {
        userId: actor.id,
        action: STAY_AUDIT.ENTRY_EXPIRY_UNDONE,
        subject: entrySubjectOf(entry.register),
        subjectId: entry.id,
        metadata: {
          code: entry.code,
          register: entry.register,
          recordKind: entry.recordKind,
          ...(continuation && { removedContinuationCode: continuation.code }),
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
    return {
      entry: back,
      recordStatus: null,
      removedContinuationCode: continuation?.code ?? null,
    };
  }

  /**
   * The entry of the discontinuation register that the expiry of `entry` created, locked, when nobody has used it since
   * (`UNDO_RECORD_MOVED_ON` naming its status when somebody has). Gone already is no obstacle: nothing is left to remove.
   */
  private async continuationToTakeBack(
    tx: Tx,
    entry: StayEntry,
    continuationId: string,
  ): Promise<StayEntry | null> {
    await tx.$queryRaw`SELECT id FROM "stay_entries" WHERE id = ${continuationId} FOR UPDATE`;
    const continuation = await tx.stayEntry.findUnique({
      where: { id: continuationId },
      include: {
        continuedBy: { select: { id: true } },
        _count: { select: { reviews: true, changes: true, mergedFrom: true } },
      },
    });
    if (!continuation) return null;
    const untouched =
      continuation.previousEntryId === entry.id &&
      continuation.status === StayEntryStatus.ACTIVE &&
      continuation.archivedAt === null &&
      continuation.incidentId === null &&
      continuation.caseId === null &&
      continuation._count.reviews === 0 &&
      // Its own CREATE row and nothing after it: an edit, a limitation set by hand, a list of accused saved.
      continuation._count.changes <= 1 &&
      continuation._count.mergedFrom === 0 &&
      continuation.continuedBy === null;
    if (!untouched) refuseMovedOn(continuation.status);
    return continuation;
  }

  /**
   * Records the expiry of a suspended case that legal actions have NOT taken over and discontinues it, in the caller's
   * transaction (L6.4, BR-12, AC-43): the case locked, then its ACTIVE suspension entry; the expiry recorded on it as
   * `REVIEW_EXPIRY` does (`recordExpiryForCase`), the entry moved to the discontinuation register
   * (`moveToDiscontinuation`, with the same decision) and the case written Đình chỉ, with its status history and audit
   * lines. A case taken over meanwhile is refused (`CASE_UNDER_GOVERNANCE`): its expiry is recorded by the action.
   *
   * @param now the clock: "today" of the date checks, the end of the suspension entry and the day it was resolved.
   */
  async discontinueCaseByExpiry(
    tx: Tx,
    input: DiscontinueCaseByExpiryInput,
    actor: StayActor,
    now: Date = new Date(),
  ): Promise<DiscontinueCaseByExpiryResult> {
    const record = await lockCase(tx, input.caseId);
    await input.assertReach?.(record);
    // Judged again under the lock: taken over, or the switch turned on, since the command looked.
    if (await caseTakesLegalActions(tx, record))
      throw new StayRuleError(STAY_ERROR.CASE_UNDER_GOVERNANCE, {
        caseId: record.id,
      });
    assertUnchanged(input.expectedUpdatedAt, record.updatedAt);
    assertCaseSuspended(record.status);
    const suspension = await lockedEntry(
      tx,
      { kind: StayRecordKind.CASE, id: record.id },
      StayRegisterKind.SUSPENSION,
      { status: StayEntryStatus.ACTIVE },
    );
    assertEntryUnchanged(suspension, input.expectedEntryUpdatedAt);

    await this.recordExpiryForCase(
      tx,
      { caseId: record.id, decision: input.decision },
      actor,
      now,
    );
    const moved = await this.moveToDiscontinuation(
      tx,
      {
        caseRecord: {
          id: record.id,
          status: record.status,
          investigationPhase: record.investigationPhase,
        },
        decision: {
          number: input.decision.number,
          date: input.decision.date,
        },
        requiresConfirmedExpiry: true,
      },
      actor,
      now,
    );
    const decisionDay = calendarDay(input.decision.date) as Date;
    await tx.case.update({
      where: { id: record.id },
      data: {
        status: CaseStatus.DINH_CHI,
        investigationPhase: null,
        ...machMocGiaiQuyet(
          'case',
          record.status,
          CaseStatus.DINH_CHI,
          record.ngayGiaiQuyet,
          decisionDay,
        ),
      },
    });
    await tx.caseStatusHistory.create({
      data: {
        caseId: record.id,
        fromStatus: record.status,
        toStatus: CaseStatus.DINH_CHI,
        changedById: actor.id,
      },
    });
    await this.audit.log(
      {
        userId: actor.id,
        action: 'CASE_STATUS_CHANGED',
        subject: 'Case',
        subjectId: record.id,
        metadata: {
          fromStatus: record.status,
          toStatus: CaseStatus.DINH_CHI,
          changedAt: now.toISOString(),
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
    return { closed: moved.closed, entry: moved.entry };
  }

  /**
   * Discontinues a case in Tạm đình chỉ (BR-33, AC-43, L6.4, table 7.2), in the caller's transaction: the execution of
   * `DISCONTINUE_EXPIRED` (after `REVIEW_EXPIRY`) or `DISCONTINUE_SUSPENDED`. The case locked, the request key (the same
   * key gives back the same move), then its ACTIVE suspension entry locked (`RECORD_NOT_IN_REGISTER` when it has none)
   * and the lifecycle step asked, with its recorded expiry when the ground is the limitation (`requiresConfirmedExpiry`,
   * BR-12) and then without the class or the day of the offence among what is sent (`assertExpiryFactsNotSent`); what
   * was sent is checked before anything is written. The suspension entry ends
   * MOVED_TO_DISCONTINUATION with when it ended and its values (`endSnapshot`) BEFORE the discontinuation entry opens:
   * a case holds one ACTIVE entry across both registers (BR-02, BR-03), which the opening checks again. The
   * discontinuation entry is opened as `openForCase` opens one, naming the suspension entry (`previousEntryId`; the
   * suspension entry reads it back as `continuedBy`), with the custody, the file status and the accused of the
   * suspension entry where none was sent, and its limitation when that was set by hand (BR-09: the rule never computes
   * over it); the discontinuation columns of the case are written (BR-21). The status of the case is the caller's.
   *
   * @param now the clock: "today" of the date checks, the end of the suspension entry and the year of a code without
   * a decision date.
   */
  async moveToDiscontinuation(
    tx: Tx,
    input: MoveToDiscontinuationInput,
    actor: StayActor,
    now: Date = new Date(),
  ): Promise<MoveToDiscontinuationResult> {
    if (input.requiresConfirmedExpiry)
      assertExpiryFactsNotSent(input.registerFields);
    const record = await lockCase(tx, input.caseRecord.id);
    const opening = caseOpening(StayRegisterKind.DISCONTINUATION, record.id);

    const requestKey = trimmed(input.requestKey);
    if (requestKey !== null) {
      const sent = await tx.stayEntry.findUnique({ where: { requestKey } });
      if (sent) {
        const replay = replayOf(sent, opening);
        if (sent.previousEntryId === null) refuseReusedKey();
        const closed = await tx.stayEntry.findUniqueOrThrow({
          where: { id: sent.previousEntryId },
        });
        return { ...replay, closed };
      }
    }
    const suspension = await lockedEntry(
      tx,
      { kind: StayRecordKind.CASE, id: record.id },
      StayRegisterKind.SUSPENSION,
      { status: StayEntryStatus.ACTIVE },
    );
    const endedStatus = transitionTarget(
      {
        register: suspension.register,
        recordKind: suspension.recordKind,
        status: suspension.status,
        linked: true,
      },
      'MOVE_TO_DISCONTINUATION',
    );
    // An evaluation of an earlier suspension says nothing of this one (BR-12).
    if (input.requiresConfirmedExpiry && !suspension.expiryConfirmed)
      throw new StayRuleError(STAY_ERROR.EXPIRY_NOT_CONFIRMED, {
        entryId: suspension.id,
        code: suspension.code,
      });

    const sent = input.registerFields ?? {};
    const values = await caseOpeningValues(
      tx,
      record,
      {
        register: StayRegisterKind.DISCONTINUATION,
        caseRecord: input.caseRecord,
        decision: input.decision,
        registerFields: sent,
        accused: input.accused,
      },
      now,
    );
    await assertDiscontinuationDay(
      tx,
      actor,
      suspension,
      suspension.decisionDate,
      values.decisionDate,
    );
    // What was not sent is the suspension entry's: the file stays where it is kept, with the same people accused. An
    // entry that keeps no unit or officer (a legacy load) leaves the case's defaults, never empties them.
    if (trimmed(sent.assignedTeamId) === null)
      values.assignedTeamId =
        suspension.assignedTeamId ?? values.assignedTeamId;
    if (trimmed(sent.custodyOfficerId) === null)
      values.custodyOfficerId =
        suspension.custodyOfficerId ?? values.custodyOfficerId;
    if (trimmed(sent.fileStatusId) === null)
      values.fileStatusId = suspension.fileStatusId;
    if ((input.accused ?? []).length === 0)
      values.accused = await carriedAccused(tx, suspension.id);
    if (HAND_SET_LIMITATION.has(suspension.limitationMode)) {
      values.limitationEndsOn = suspension.limitationEndsOn;
      values.limitationMode = suspension.limitationMode;
      values.limitationAdjustReason = suspension.limitationAdjustReason;
    }

    // Ended first: the case may then hold its one ACTIVE entry in the other register.
    const closed = await tx.stayEntry.update({
      where: { id: suspension.id },
      data: {
        status: endedStatus,
        endedAt: now,
        endSnapshot: endSnapshotOf(
          suspension,
        ) as unknown as Prisma.InputJsonObject,
      },
    });
    const active = await activeHolderOf(tx, opening);
    if (active) await refuseSecondActive(tx, this.holderReader(actor), active);

    const opened = await this.writeCaseOpening(tx, {
      opening,
      record,
      caseRecord: input.caseRecord,
      values,
      requestKey,
      previousEntryId: suspension.id,
      actor,
      now,
    });
    await tx.stayEntryChange.create({
      data: {
        entryId: suspension.id,
        kind: STAY_CHANGE_KIND.MOVE_TO_DISCONTINUATION,
        oldValue: { status: suspension.status },
        newValue: {
          status: endedStatus,
          continuedById: opened.entry.id,
          continuedByCode: opened.entry.code,
        },
        changedById: actor.id,
      },
    });
    await this.audit.log(
      {
        userId: actor.id,
        action: STAY_AUDIT.ENTRY_MOVED_TO_DISCONTINUATION,
        subject: entrySubjectOf(suspension.register),
        subjectId: suspension.id,
        metadata: {
          code: suspension.code,
          caseId: record.id,
          continuedById: opened.entry.id,
          continuedByCode: opened.entry.code,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
    return { ...opened, closed };
  }

  /**
   * Writes the opening of a case's entry, the record locked and the opening checked by the caller: "Lần thứ" (BR-07),
   * the entry under a savepoint (a replay of the request key is given back), the legacy columns of the case (BR-21,
   * AC-30) with the shared cells changed (BR-34), the creation row and the audit line.
   */
  private async writeCaseOpening(
    tx: Tx,
    input: {
      opening: EntryOpening;
      record: Case;
      caseRecord: OpenForCaseInput['caseRecord'];
      values: CaseOpeningValues;
      requestKey: string | null;
      previousEntryId: string | null;
      actor: StayActor;
      now: Date;
    },
  ): Promise<OpenForCaseResult> {
    const { opening, record, values, requestKey, previousEntryId, actor } =
      input;
    const register = opening.register;
    const suspension = register === StayRegisterKind.SUSPENSION;
    const sequenceNo = nextSequenceNo({
      // The case counts its suspensions only; its discontinuations are counted by their entries.
      recordCounter: suspension ? record.soLanTamDinhChi : 0,
      existingEntries: await tx.stayEntry.count({
        where: { caseId: record.id, register },
      }),
    });
    const previousStatus = input.caseRecord.status;
    const previousInvestigationPhase = input.caseRecord.investigationPhase;

    const opened = await openUnderSavepoint(
      tx,
      this.holderReader(actor),
      opening,
      requestKey,
      () =>
        this.createCaseEntry(tx, {
          register,
          caseId: record.id,
          record,
          values,
          sequenceNo,
          previousStatus,
          previousInvestigationPhase,
          requestKey,
          previousEntryId,
          actor,
          now: input.now,
        }),
    );
    if ('created' in opened) return opened;
    const entry = opened;
    const linked = previousEntryId === null ? {} : { previousEntryId };

    const cells = {
      decisionNumber: values.decisionNumber,
      decisionDate: values.decisionDate,
      reasonCodes: values.reasonCodes as LyDoTamDinhChiVuAn[],
      basisText: values.legacyBasis,
    };
    const columns = suspension
      ? {
          ...caseSuspensionColumns(cells),
          soLanTamDinhChi: counterAfterOpening(
            record.soLanTamDinhChi,
            sequenceNo,
          ),
        }
      : caseDiscontinuationColumns(cells);
    await tx.case.update({
      where: { id: record.id },
      data: {
        ...values.caseShared,
        ...columns,
        // One value with the entry (BR-34, AC-30): no date on the entry is no date on the case either.
        ngayHetThoiHieu: values.limitationEndsOn,
      },
    });
    await tx.stayEntryChange.create({
      data: {
        entryId: entry.id,
        kind: STAY_CHANGE_KIND.CREATE,
        // The limitation date the case held before this opening replaced it (AC-30): kept, not only suggested.
        oldValue: recordLimitationOf(record.ngayHetThoiHieu),
        newValue: {
          source: entry.source,
          sequenceNo,
          previousStatus,
          previousInvestigationPhase,
          ...linked,
        },
        changedById: actor.id,
      },
    });
    await this.audit.log(
      {
        userId: actor.id,
        action: STAY_AUDIT.ENTRY_CREATED,
        subject: entrySubjectOf(register),
        subjectId: entry.id,
        metadata: {
          code: entry.code,
          register: entry.register,
          recordKind: entry.recordKind,
          source: entry.source,
          caseId: record.id,
          sequenceNo,
          previousStatus,
          previousInvestigationPhase,
          ...linked,
          accusedCount: values.accused.length,
          recordColumns: [
            ...Object.keys(values.caseShared),
            ...Object.keys(columns),
            'ngayHetThoiHieu',
          ],
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
    return {
      entry,
      created: true,
      recordLimitationBefore: record.ngayHetThoiHieu,
    };
  }

  /**
   * Closes the ACTIVE entry of a case in `register` by restoration (BR-05, K-03), in the caller's transaction: the case
   * locked, then the entry; the decision number, date and basis given, the date neither after today nor before the
   * decision of the entry. The entry ends RESTORED with the decision, when it ended and the values it ended with
   * (`endSnapshot`: it no longer follows the case, BR-34); the restoration columns of the case are written (BR-21,
   * AC-30). The status and phase of the case (back to Đang điều tra, phase Phục hồi) are the caller's to write.
   *
   * @param now the clock: "today" of the date checks, and the end of the entry.
   */
  async closeForCase(
    tx: Tx,
    input: CloseForCaseInput,
    actor: StayActor,
    now: Date = new Date(),
  ): Promise<CloseForCaseResult> {
    const record = await lockCase(tx, input.caseId);
    const entry = await lockedEntry(
      tx,
      { kind: StayRecordKind.CASE, id: record.id },
      input.register,
      { status: StayEntryStatus.ACTIVE },
    );
    const endedStatus = transitionTarget(
      {
        register: entry.register,
        recordKind: entry.recordKind,
        status: entry.status,
        linked: true,
      },
      'RESTORE',
    );
    const { restoreDecisionNumber, decisionDay, restoreBasis } =
      await assertCaseEntryRestorable(tx, actor, entry, input.decision, now);
    const restoreResult = input.decision.result ?? null;

    const ended = await tx.stayEntry.update({
      where: { id: entry.id },
      data: {
        status: endedStatus,
        restoreDecisionNumber,
        restoreDecisionDate: decisionDay,
        restoreBasis,
        restoreResult,
        endedAt: now,
        endSnapshot: endSnapshotOf(entry) as unknown as Prisma.InputJsonObject,
      },
    });
    await tx.case.update({
      where: { id: record.id },
      data: {
        soQuyetDinhPhucHoi: restoreDecisionNumber,
        ngayPhucHoi: decisionDay,
        canCuPhucHoiVuAn: restoreBasis,
        ketQuaPhucHoiVuAn: restoreResult,
      },
    });
    await tx.stayEntryChange.create({
      data: {
        entryId: entry.id,
        kind: STAY_CHANGE_KIND.RESTORE,
        oldValue: { status: entry.status },
        newValue: { status: endedStatus },
        changedById: actor.id,
      },
    });
    await this.audit.log(
      {
        userId: actor.id,
        action: STAY_AUDIT.ENTRY_RESTORED,
        subject: entrySubjectOf(entry.register),
        subjectId: entry.id,
        metadata: {
          code: entry.code,
          caseId: record.id,
          register: entry.register,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
    return { entry: ended };
  }

  /**
   * The deadline of an incident restored on `decisionDay` (BR-30): the day plus the days of the active version of the
   * versioned rule `THOI_HAN_PHUC_HOI` (`rule`, read before the locks); nothing when the incident's processing flow keeps
   * its deadline (the flow moves it, AC-R07). No active version is an error only when a deadline is to be written.
   */
  private async restoredDeadline(
    tx: Tx,
    incidentId: string,
    decisionDay: Date,
    rule: { id: string; value: number } | null,
  ): Promise<{
    written: boolean;
    value: Date | null;
    ruleVersionId: string | null;
  }> {
    if (await this.deadlineWriter.isManaged(tx, 'INCIDENT', incidentId)) {
      return { written: false, value: null, ruleVersionId: null };
    }
    if (!rule) {
      throw new InternalServerErrorException(
        `No active version of the deadline rule ${SETTINGS_KEY.THOI_HAN_PHUC_HOI}: check the migration and the seed`,
      );
    }
    return {
      written: true,
      value: congNgay(decisionDay, rule.value),
      ruleVersionId: rule.id,
    };
  }

  /** The entry of a suspension, with its code; the code's number is taken in the same savepoint as the entry. */
  private async createSuspensionEntry(
    tx: Tx,
    opening: {
      incident: Incident;
      values: SuspensionValues;
      sequenceNo: number;
      requestKey: string | null;
      actor: StayActor;
      now: Date;
    },
  ): Promise<StayEntry> {
    const { incident, values, sequenceNo, requestKey, actor, now } = opening;
    const flags = entryFlags(StaySource.FROM_INCIDENT, values.required);
    const code = await nextStayCode(
      tx,
      StayRegisterKind.SUSPENSION,
      values.decisionDate,
      now,
    );
    return tx.stayEntry.create({
      data: {
        code,
        register: StayRegisterKind.SUSPENSION,
        recordKind: StayRecordKind.INCIDENT,
        incidentId: incident.id,
        source: StaySource.FROM_INCIDENT,
        sequenceNo,
        previousStatus: incident.status,
        crimeId: incident.crimeChinhId,
        content: values.content,
        receivedOn: values.receivedOn,
        occurredOn: values.occurredOn,
        severity: values.severity,
        limitationEndsOn: values.limitationEndsOn,
        limitationMode: values.limitationMode,
        assignmentDecisionNumber: trimmed(incident.soQDPhanCongNguonTin),
        assignmentDecisionDate: calendarDay(incident.ngayQDPhanCongNguonTin),
        decisionNumber: values.decisionNumber,
        decisionDate: values.decisionDate,
        reasonCodes: values.reasonCodes,
        legalBasisClause: values.legalBasisClause,
        legalBasisContent: values.legalBasisContent,
        assignedTeamId: values.assignedTeamId,
        custodyOfficerId: values.custodyOfficerId,
        fileStatusId: values.fileStatusId,
        // The dialog requires the basis (AC-23): an entry without one is incomplete too.
        missingInfo:
          flags.missingInfo ||
          (values.legalBasisClause === null &&
            values.legalBasisContent === null),
        missingDecision: flags.missingDecision,
        officerUnassigned: values.custodyOfficerId === null,
        everLinked: true,
        requestKey,
        createdById: actor.id,
      },
    });
  }

  /**
   * The values of a new suspension entry of `incident`: the input; what is left out comes from the incident's stored
   * decision only when `inherits` (an incident never suspended before), else it stays empty. Empty strings are
   * nothing. The legacy columns get the same values, except two that keep the old door's writing: a stored decision
   * date taken over is written back verbatim, and a basis sent all blank is written as "".
   */
  private async suspensionValues(
    tx: Tx,
    incident: Incident,
    input: SuspendIncidentInput,
    inherits: boolean,
  ): Promise<SuspensionValues> {
    const stored = inherits ? incident : null;
    const given: StaySanityField[] = [];
    if (!isBlank(input.decisionNumber)) given.push('decisionNumber');
    const dateGiven = input.decisionDate ?? null;
    if (dateGiven !== null) given.push('decisionDate');

    // A number sent blank is no number: it does not fall back to the stored one.
    const decisionNumber = trimmed(
      input.decisionNumber ?? stored?.soQuyetDinhTamDinhChiVV,
    );
    const decisionDate = calendarDay(dateGiven ?? stored?.ngayTamDinhChiVV);
    const legacyDecisionDate =
      dateGiven !== null ? decisionDate : (stored?.ngayTamDinhChiVV ?? null);

    const basisGiven =
      (input.legalBasisClause !== null &&
        input.legalBasisClause !== undefined) ||
      (input.legalBasisContent !== null &&
        input.legalBasisContent !== undefined);
    let legalBasisClause: string | null = null;
    let legalBasisContent: string | null = null;
    let legacyBasis: string | null = null;
    if (basisGiven) {
      legalBasisClause = trimmed(input.legalBasisClause);
      legalBasisContent = trimmed(input.legalBasisContent);
      legacyBasis = legacyBasisText(legalBasisClause, legalBasisContent) ?? '';
    } else if (stored) {
      legalBasisClause = trimmed(stored.canCuTamDinhChi);
      legacyBasis = stored.canCuTamDinhChi;
    }

    const chosenTeamId = trimmed(input.assignedTeamId);
    const chosenOfficerId = trimmed(input.custodyOfficerId);
    if (chosenTeamId !== null) {
      const team = await tx.team.findUnique({
        where: { id: chosenTeamId },
        select: { id: true },
      });
      assertKnownDirectoryEntry(
        'assignedTeamId',
        chosenTeamId,
        team ? [team.id] : [],
      );
    }
    if (chosenOfficerId !== null) {
      const officer = await tx.user.findUnique({
        where: { id: chosenOfficerId },
        select: { id: true },
      });
      assertKnownDirectoryEntry(
        'custodyOfficerId',
        chosenOfficerId,
        officer ? [officer.id] : [],
      );
    }
    const assignedTeamId = chosenTeamId ?? incident.assignedTeamId;
    const custodyOfficerId = chosenOfficerId ?? incident.investigatorId;
    const fileStatusId = trimmed(input.fileStatusId);
    await assertFound('fileStatusId', fileStatusId, async (id) => {
      const item = await tx.directory.findFirst({
        where: { id, type: STAY_DIRECTORY_TYPE.FILE_STATUS, isActive: true },
        select: { metadata: true },
      });
      return (
        item !== null && directoryServes(item.metadata, StayRecordKind.INCIDENT)
      );
    });

    const recordCells: SuspensionValues['recordCells'] = {
      ...(input.severity !== undefined && { capDoToiPham: input.severity }),
      ...(input.occurredOn !== undefined && {
        ngayXayRa: calendarDay(input.occurredOn),
      }),
    };
    const content = trimmed(incident.description) ?? trimmed(incident.name);
    const receivedOn = calendarDay(incident.ngayTiepNhanNguonTin);
    const occurredOn =
      recordCells.ngayXayRa !== undefined
        ? recordCells.ngayXayRa
        : calendarDay(incident.ngayXayRa);
    const severity =
      recordCells.capDoToiPham !== undefined
        ? recordCells.capDoToiPham
        : incident.capDoToiPham;
    const limitation = computeLimitation({
      severity,
      occurredOn,
      receivedOn,
      years: (await readStaySettings(tx)).limitationYears,
    });
    return {
      given,
      decisionNumber,
      decisionDate,
      legacyDecisionDate,
      reasonCodes: input.reasonCodes ?? stored?.lyDoTamDinhChiVuViec ?? [],
      legalBasisClause,
      legalBasisContent,
      legacyBasis,
      assignedTeamId,
      custodyOfficerId,
      fileStatusId,
      content,
      receivedOn,
      occurredOn,
      severity,
      recordCells,
      limitationEndsOn: limitation.endsOn,
      // Not computable: no date, and the mode the rule will take once it is (the schema's default).
      limitationMode: limitation.mode ?? StayLimitationMode.BY_OCCURRENCE,
      required: {
        recordKind: StayRecordKind.INCIDENT,
        crimeId: incident.crimeChinhId,
        content,
        decisionNumber,
        decisionDate,
        assignedTeamId,
      },
    };
  }

  /** The entry of a case, with its code and its accused; the code's number is taken in the same savepoint as the entry. */
  private async createCaseEntry(
    tx: Tx,
    opening: {
      register: StayRegisterKind;
      caseId: string;
      record: Case;
      values: CaseOpeningValues;
      sequenceNo: number;
      previousStatus: CaseStatus;
      previousInvestigationPhase: CaseInvestigationPhase | null;
      requestKey: string | null;
      /** The suspension entry a discontinuation entry continues (BR-33); `null` for any other opening. */
      previousEntryId: string | null;
      actor: StayActor;
      now: Date;
    },
  ): Promise<StayEntry> {
    const { register, record, values, actor, now } = opening;
    const flags = entryFlags(StaySource.FROM_CASE, {
      recordKind: StayRecordKind.CASE,
      crimeId: values.crimeId,
      content: values.content,
      decisionNumber: values.decisionNumber,
      decisionDate: values.decisionDate,
      assignedTeamId: values.assignedTeamId,
    });
    const code = await nextStayCode(tx, register, values.decisionDate, now);
    return tx.stayEntry.create({
      data: {
        code,
        register,
        recordKind: StayRecordKind.CASE,
        caseId: opening.caseId,
        source: StaySource.FROM_CASE,
        sequenceNo: opening.sequenceNo,
        previousStatus: opening.previousStatus,
        previousInvestigationPhase: opening.previousInvestigationPhase,
        crimeId: values.crimeId,
        content: values.content,
        receivedOn: values.receivedOn,
        occurredOn: values.occurredOn,
        severity: values.severity,
        limitationEndsOn: values.limitationEndsOn,
        limitationMode: values.limitationMode,
        limitationAdjustReason: values.limitationAdjustReason,
        prosecutionDecisionNumber: trimmed(record.soQuyetDinhKhoiTo),
        prosecutionDecisionDate: calendarDay(record.ngayKhoiTo),
        decisionNumber: values.decisionNumber,
        decisionDate: values.decisionDate,
        reasonCodes: values.reasonCodes,
        legalBasisClause: values.legalBasisClause,
        legalBasisContent: values.legalBasisContent,
        assignedTeamId: values.assignedTeamId,
        custodyOfficerId: values.custodyOfficerId,
        fileStatusId: values.fileStatusId,
        // The action requires the basis: an entry without one is incomplete too.
        missingInfo:
          flags.missingInfo ||
          (values.legalBasisClause === null &&
            values.legalBasisContent === null),
        missingDecision: flags.missingDecision,
        officerUnassigned: values.custodyOfficerId === null,
        everLinked: true,
        previousEntryId: opening.previousEntryId,
        requestKey: opening.requestKey,
        createdById: actor.id,
        accused: { createMany: { data: values.accused } },
      },
    });
  }
}

/**
 * The class of the offence and its day the suspension changed on the incident, `{ before, after }` each: only a cell
 * sent AND different from what the incident held. Nothing when nothing changed.
 */
function recordCellChanges(
  incident: Incident,
  cells: SuspensionValues['recordCells'],
): { recordChanges?: Record<string, { before: unknown; after: unknown }> } {
  const changes: Record<string, { before: unknown; after: unknown }> = {};
  if (
    cells.capDoToiPham !== undefined &&
    cells.capDoToiPham !== incident.capDoToiPham
  )
    changes.capDoToiPham = {
      before: incident.capDoToiPham,
      after: cells.capDoToiPham,
    };
  const dayBefore = dateOnlyText(calendarDay(incident.ngayXayRa));
  const dayAfter =
    cells.ngayXayRa === undefined ? dayBefore : dateOnlyText(cells.ngayXayRa);
  if (dayAfter !== dayBefore)
    changes.ngayXayRa = { before: dayBefore, after: dayAfter };
  return Object.keys(changes).length > 0 ? { recordChanges: changes } : {};
}

/** The audit subject of an entry of `register`. */
function entrySubjectOf(
  register: StayRegisterKind,
): 'SuspensionEntry' | 'DiscontinuationEntry' {
  return register === StayRegisterKind.SUSPENSION
    ? 'SuspensionEntry'
    : 'DiscontinuationEntry';
}

/** The values an entry ends with (`endSnapshot`). */
function endSnapshotOf(entry: StayEntry): EndSnapshot {
  return {
    status: entry.status,
    sequenceNo: entry.sequenceNo,
    severity: entry.severity,
    occurredOn: dateOnlyText(entry.occurredOn),
    receivedOn: dateOnlyText(entry.receivedOn),
    limitationEndsOn: dateOnlyText(entry.limitationEndsOn),
    limitationMode: entry.limitationMode,
    assignedTeamId: entry.assignedTeamId,
    custodyOfficerId: entry.custodyOfficerId,
  };
}

/** The recorded-expiry cells of an entry, as a row of its history keeps them. */
export function expiryCellsOf(entry: StayEntry) {
  return {
    expiryConfirmed: entry.expiryConfirmed,
    expiryDecisionNumber: entry.expiryDecisionNumber,
    expiryDecisionDate: dateOnlyText(entry.expiryDecisionDate),
    expiryResult: entry.expiryResult,
    expiryReason: entry.expiryReason,
  };
}

/** The limitation modes a person set (BR-09): carried over by a move, never computed over. */
const HAND_SET_LIMITATION: ReadonlySet<StayLimitationMode> = new Set([
  StayLimitationMode.MANUAL,
  StayLimitationMode.NOT_APPLICABLE,
]);

/**
 * The accused of the suspension entry `entryId`, in order, for the discontinuation entry that continues it: who they
 * are and their prosecution; the decision that suspended them is not the one that discontinues them.
 */
async function carriedAccused(
  tx: Tx,
  entryId: string,
): Promise<Prisma.StayEntryAccusedCreateManyEntryInput[]> {
  const listed = await tx.stayEntryAccused.findMany({
    where: { entryId },
    orderBy: { position: 'asc' },
  });
  return listed.map((person) => ({
    fullName: person.fullName,
    birthYear: person.birthYear,
    prosecutionDecisionNumber: person.prosecutionDecisionNumber,
    prosecutionDecisionDate: person.prosecutionDecisionDate,
    stayDecisionNumber: null,
    stayDecisionDate: null,
    subjectId: person.subjectId,
    position: person.position,
  }));
}

/** A date-only column as `YYYY-MM-DD`; `null` for none. */
function dateOnlyText(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

/** Whether a directory item serves records of `kind` (no `metadata.recordKinds` = every kind). */
function directoryServes(
  metadata: Prisma.JsonValue,
  kind: StayRecordKind,
): boolean {
  const kinds =
    metadata !== null &&
    typeof metadata === 'object' &&
    !Array.isArray(metadata)
      ? metadata.recordKinds
      : undefined;
  return !Array.isArray(kinds) || kinds.includes(kind);
}

/** `known` holds `id` when `find` found it: what `assertKnownDirectoryEntry` reads. Empty is not asked. */
async function assertFound(
  field: string,
  id: string | null,
  find: (id: string) => Promise<boolean>,
): Promise<void> {
  if (id === null) return;
  assertKnownDirectoryEntry(field, id, (await find(id)) ? [id] : []);
}

/**
 * What an opening of `record`'s entry writes (the case read under its lock): the decision sent (nothing inherited from
 * the case: the columns of an earlier suspension are not this one's), the register group over the case's own values,
 * the accused. Refused: a team, an officer, a file status, a reason or a subject that does not exist (or not for a
 * case, or not of this case), an accused without a name, and the nonsense of BR-27 among what was sent.
 */
async function caseOpeningValues(
  tx: Tx,
  record: Case,
  input: OpenForCaseInput,
  now: Date,
): Promise<CaseOpeningValues> {
  const { decision } = input;
  const fields = input.registerFields ?? {};
  const given: StaySanityField[] = [];

  const decisionNumber = trimmed(decision.number);
  if (decisionNumber !== null) given.push('decisionNumber');
  const decisionDate = calendarDay(decision.date);
  if (decisionDate !== null) given.push('decisionDate');
  const reasonCodes = [...(decision.reasonCodes ?? [])];
  if (input.register === StayRegisterKind.SUSPENSION) {
    const catalogue = Object.values(LyDoTamDinhChiVuAn);
    for (const code of reasonCodes)
      assertKnownDirectoryEntry('reasonCodes', code, catalogue);
  }
  const legalBasisClause = trimmed(decision.legalBasisClause);
  const legalBasisContent = trimmed(decision.legalBasisContent);

  const severity = fields.severity ?? record.capDoToiPham;
  const chosenOccurredOn = calendarDay(fields.occurredOn);
  if (chosenOccurredOn !== null) {
    given.push('occurredOn');
    assertOccurredNotFuture(chosenOccurredOn, now);
  }
  const occurredOn = chosenOccurredOn ?? calendarDay(record.ngayXayRa);
  const receivedOn = calendarDay(record.receiveDate);
  const caseShared: CaseOpeningValues['caseShared'] = {};
  if (severity !== record.capDoToiPham) caseShared.capDoToiPham = severity;
  if (
    chosenOccurredOn !== null &&
    dateOnlyText(chosenOccurredOn) !==
      dateOnlyText(calendarDay(record.ngayXayRa))
  )
    caseShared.ngayXayRa = chosenOccurredOn;

  const chosenTeamId = trimmed(fields.assignedTeamId);
  await assertFound('assignedTeamId', chosenTeamId, async (id) =>
    Boolean(await tx.team.findUnique({ where: { id }, select: { id: true } })),
  );
  const chosenOfficerId = trimmed(fields.custodyOfficerId);
  await assertFound('custodyOfficerId', chosenOfficerId, async (id) =>
    Boolean(await tx.user.findUnique({ where: { id }, select: { id: true } })),
  );
  const fileStatusId = trimmed(fields.fileStatusId);
  await assertFound('fileStatusId', fileStatusId, async (id) => {
    const item = await tx.directory.findFirst({
      where: { id, type: STAY_DIRECTORY_TYPE.FILE_STATUS, isActive: true },
      select: { metadata: true },
    });
    return item !== null && directoryServes(item.metadata, StayRecordKind.CASE);
  });

  const accused: Prisma.StayEntryAccusedCreateManyEntryInput[] = [];
  for (const [index, person] of (input.accused ?? []).entries()) {
    const fullName = trimmed(person.fullName);
    assertFieldsFilled({ fullName }, ['fullName']);
    const subjectId = trimmed(person.subjectId);
    await assertFound('subjectId', subjectId, async (id) =>
      Boolean(
        await tx.subject.findFirst({
          where: { id, caseId: record.id, deletedAt: null },
          select: { id: true },
        }),
      ),
    );
    accused.push({
      fullName: fullName as string,
      birthYear: person.birthYear ?? null,
      prosecutionDecisionNumber: trimmed(person.prosecutionDecisionNumber),
      prosecutionDecisionDate: calendarDay(person.prosecutionDecisionDate),
      stayDecisionNumber: trimmed(person.stayDecisionNumber),
      stayDecisionDate: calendarDay(person.stayDecisionDate),
      subjectId,
      position: index + 1,
    });
  }
  if (accused.length > 0) given.push('accused');

  assertSanity(
    {
      decisionNumber,
      decisionDate,
      receivedOn,
      occurredOn,
      accusedBirthYears: accused.map((person) => person.birthYear ?? null),
    },
    { today: now, changed: given },
  );

  const limitation = computeLimitation({
    severity,
    occurredOn,
    receivedOn,
    years: (await readStaySettings(tx)).limitationYears,
  });
  return {
    decisionNumber,
    decisionDate,
    reasonCodes,
    legalBasisClause,
    legalBasisContent,
    legacyBasis: legacyBasisText(legalBasisClause, legalBasisContent),
    // The crime the case was prosecuted for, once it was; the crime first identified before.
    crimeId: record.toiDanhChinhKhoiToId ?? record.crimeChinhId,
    content: trimmed(record.moTaChiTiet) ?? trimmed(record.name),
    receivedOn,
    occurredOn,
    severity,
    limitationEndsOn: limitation.endsOn,
    // Not computable: no date, and the mode the rule will take once it is (the schema's default).
    limitationMode: limitation.mode ?? StayLimitationMode.BY_OCCURRENCE,
    limitationAdjustReason: null,
    assignedTeamId: chosenTeamId ?? record.assignedTeamId,
    custodyOfficerId: chosenOfficerId ?? record.investigatorId,
    fileStatusId,
    accused,
    caseShared,
  };
}

/**
 * The status history of a restoration (K-04): the marker row Tạm đình chỉ → Phục hồi nguồn tin, then, exactly 1 ms
 * later, Phục hồi nguồn tin → the status before. The instants are given, so the two rows can never share one. They are
 * taken from the DATABASE clock (`clock_timestamp()`), the clock every other row of the history is stamped with by
 * default, so a row written later cannot sort before them; and the marker is never earlier than the incident's latest
 * row + 1 ms. Returns the ids, marker first. The transition path only the register's door writes.
 */
async function writeRestoreHistory(
  tx: Tx,
  incident: Incident,
  target: IncidentStatus,
  actorId: string,
  note: string | null,
): Promise<[string, string]> {
  const latest = await tx.incidentStatusHistory.findFirst({
    where: { incidentId: incident.id },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  const [{ databaseNow }] = await tx.$queryRaw<{ databaseNow: Date }[]>`
    SELECT clock_timestamp() AS "databaseNow"`;
  const markerAt = new Date(
    Math.max(databaseNow.getTime(), (latest?.createdAt.getTime() ?? 0) + 1),
  );
  const marker = await tx.incidentStatusHistory.create({
    data: {
      incidentId: incident.id,
      fromStatus: incident.status,
      toStatus: RESTORE_MARKER_STATUS,
      changedById: actorId,
      note,
      createdAt: markerAt,
    },
    select: { id: true },
  });
  const back = await tx.incidentStatusHistory.create({
    data: {
      incidentId: incident.id,
      fromStatus: RESTORE_MARKER_STATUS,
      toStatus: target,
      changedById: actorId,
      createdAt: new Date(markerAt.getTime() + 1),
    },
    select: { id: true },
  });
  return [marker.id, back.id];
}

/** The record an entry is linked to: an incident, or a case. */
export interface StayRecordRef {
  kind: StayRecordKind;
  id: string;
}

/**
 * The legacy limitation column of a record (`ngayHetThoiHieuVV` of an incident, `ngayHetThoiHieu` of a case) set to the
 * end date of its ACTIVE entry: the two are one value (BR-21, BR-34). It sits in the door's file because only the
 * register writes that column (BR-40, the one-door gate); the limitation service calls it when either side is edited.
 */
export async function writeRecordLimitation(
  tx: Tx,
  record: StayRecordRef,
  endsOn: Date | null,
): Promise<void> {
  if (record.kind === StayRecordKind.INCIDENT) {
    await tx.incident.update({
      where: { id: record.id },
      data: { ngayHetThoiHieuVV: endsOn },
    });
    return;
  }
  await tx.case.update({
    where: { id: record.id },
    data: { ngayHetThoiHieu: endsOn },
  });
}

/**
 * The legacy review columns of a record ("đã rà soát" and its date: `daRaSoatVV` / `ngayRaSoatVV` of an incident,
 * `daRaSoat` / `ngayRaSoat` of a case) set from the latest review that counts of its ACTIVE suspension entry; `null`
 * when none counts any more (BR-21). Here for the same reason as `writeRecordLimitation`.
 */
export async function writeRecordReview(
  tx: Tx,
  record: StayRecordRef,
  reviewedOn: Date | null,
): Promise<void> {
  const reviewed = reviewedOn !== null;
  if (record.kind === StayRecordKind.INCIDENT) {
    await tx.incident.update({
      where: { id: record.id },
      data: { daRaSoatVV: reviewed, ngayRaSoatVV: reviewedOn },
    });
    return;
  }
  await tx.case.update({
    where: { id: record.id },
    data: { daRaSoat: reviewed, ngayRaSoat: reviewedOn },
  });
}

/**
 * The decision of `entry`, as just edited at the register (`changed`: the cells that edit changed), written on its
 * record (BR-21, AC-30): `PUT /incidents/:id` ignores these columns (BR-40), so nothing else can correct them. Only the
 * record's CURRENT entry of the register writes: the one opened last among those that still stand (not merged away, not
 * closed by reconciliation); an older one is history (BR-34, AC-123). Here for the same reason as
 * `writeRecordLimitation`.
 *
 * @returns the record and the columns written; `null` when the edit writes none.
 */
export async function writeRecordDecision(
  tx: Tx,
  entry: StayEntry,
  changed: readonly string[],
): Promise<{ record: StayRecordRef; columns: string[] } | null> {
  const record: StayRecordRef | null = entry.incidentId
    ? { kind: StayRecordKind.INCIDENT, id: entry.incidentId }
    : entry.caseId
      ? { kind: StayRecordKind.CASE, id: entry.caseId }
      : null;
  if (record === null) return null;
  const incident = record.kind === StayRecordKind.INCIDENT;

  const cells: DecisionCells = {
    ...(changed.includes('decisionNumber') && {
      decisionNumber: entry.decisionNumber,
    }),
    ...(changed.includes('decisionDate') && {
      decisionDate: entry.decisionDate,
    }),
    ...(changed.includes('reasonCodes') && { reasonCodes: entry.reasonCodes }),
    ...((changed.includes('legalBasisClause') ||
      changed.includes('legalBasisContent')) && {
      basisText: legacyBasisText(
        entry.legalBasisClause,
        entry.legalBasisContent,
      ),
    }),
  };
  // The reasons are codes of the catalogue of the record's kind, as the edit checked them.
  const incidentData = incidentSuspensionColumns(
    cells as DecisionCells<LyDoTamDinhChiVuViec>,
  );
  const caseData =
    entry.register === StayRegisterKind.SUSPENSION
      ? caseSuspensionColumns(cells as DecisionCells<LyDoTamDinhChiVuAn>)
      : caseDiscontinuationColumns(cells);
  const columns = Object.keys(incident ? incidentData : caseData);
  if (columns.length === 0) return null;

  const current = await tx.stayEntry.findFirst({
    where: {
      ...(incident ? { incidentId: record.id } : { caseId: record.id }),
      register: entry.register,
      status: {
        notIn: [StayEntryStatus.MERGED, StayEntryStatus.RECONCILED],
      },
    },
    orderBy: [{ sequenceNo: 'desc' }, { createdAt: 'desc' }],
    select: { id: true },
  });
  if (current?.id !== entry.id) return null;

  if (incident) {
    await tx.incident.update({ where: { id: record.id }, data: incidentData });
  } else {
    await tx.case.update({ where: { id: record.id }, data: caseData });
  }
  return { record, columns };
}

/**
 * The incident's row, locked for the rest of the transaction; `RECORD_NOT_FOUND` when absent or deleted. `FOR NO KEY
 * UPDATE`: two commands on the incident still wait for each other, while rows of other tables that merely point at it
 * (a foreign-key check takes KEY SHARE) are not held up.
 */
export async function lockIncident(
  tx: Tx,
  incidentId: string,
): Promise<Incident> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "incidents" WHERE id = ${incidentId} AND "deletedAt" IS NULL FOR NO KEY UPDATE`;
  if (locked.length === 0) refuseMissingRecord(StayRecordKind.INCIDENT);
  return tx.incident.findUniqueOrThrow({ where: { id: incidentId } });
}

/** The case's row, locked as `lockIncident` locks an incident; `RECORD_NOT_FOUND` when absent or deleted. */
export async function lockCase(tx: Tx, caseId: string): Promise<Case> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "cases" WHERE id = ${caseId} AND "deletedAt" IS NULL FOR NO KEY UPDATE`;
  if (locked.length === 0) refuseMissingRecord(StayRecordKind.CASE);
  return tx.case.findUniqueOrThrow({ where: { id: caseId } });
}

/** The record is absent or deleted (the one place that code is raised). */
export function refuseMissingRecord(recordKind: StayRecordKind): never {
  throw new StayRuleError(STAY_ERROR.RECORD_NOT_FOUND, { recordKind });
}
