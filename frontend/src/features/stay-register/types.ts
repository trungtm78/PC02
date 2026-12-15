/**
 * The wire shapes of `/api/v1/stay-register/entries` (`backend/src/stay-register`). Dates of `@db.Date` columns arrive
 * as ISO instants at UTC midnight and are sent back as calendar days `YYYY-MM-DD`; instants (`updatedAt`) arrive with
 * their offset.
 */
import type {
  CapDoToiPham,
  IncidentStatus,
  KetQuaPhucHoiVuAn,
  KetQuaPhucHoiVuViec,
  StayAlertLevel,
  StayEntryStatus,
  StayLimitationMode,
  StayRecordKind,
  StayRegisterKind,
  StayReviewPeriod,
  StaySource,
} from '@/shared/enums/generated';
import type { OfficerAccount } from '@/hooks/useOfficerOptions';

/** One row of a register, as the list and the detail answer it. */
export interface StayEntry {
  id: string;
  /** "TDC-<year>-<number>" or "DC-<year>-<number>". */
  code: string;
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  incidentId: string | null;
  caseId: string | null;
  source: StaySource;
  importBatchId: string | null;
  /** "Lần thứ". */
  sequenceNo: number;
  status: StayEntryStatus;
  /** An incident or case status, as the record had it before it entered the register. */
  previousStatus: string | null;
  previousInvestigationPhase: string | null;

  crimeId: string | null;
  crimeAbbreviation: string | null;
  content: string | null;
  receivedOn: string | null;
  occurredOn: string | null;
  severity: CapDoToiPham | null;
  assignmentDecisionNumber: string | null;
  assignmentDecisionDate: string | null;
  prosecutionDecisionNumber: string | null;
  prosecutionDecisionDate: string | null;
  decisionNumber: string | null;
  decisionDate: string | null;
  reasonCodes: string[];
  legalBasisClause: string | null;
  legalBasisContent: string | null;

  limitationEndsOn: string | null;
  limitationMode: StayLimitationMode;
  limitationAdjustReason: string | null;

  fileStatusId: string | null;
  resolutionResultId: string | null;
  assignedTeamId: string | null;
  custodyOfficerId: string | null;
  custodyOfficerName: string | null;

  missingInfo: boolean;
  missingDecision: boolean;
  officerUnassigned: boolean;
  divergesFromRecord: boolean;
  everLinked: boolean;
  expiryConfirmed: boolean;
  note: string | null;

  restoreDecisionNumber: string | null;
  restoreDecisionDate: string | null;
  restoreBasis: string | null;
  restoreResult: string | null;
  expiryDecisionNumber: string | null;
  expiryDecisionDate: string | null;
  expiryResult: string | null;
  expiryReason: string | null;

  endedAt: string | null;
  previousEntryId: string | null;
  mergedIntoId: string | null;
  archivedAt: string | null;
  archivedById: string | null;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StayEntryAccused {
  id: string;
  entryId: string;
  fullName: string;
  birthYear: number | null;
  prosecutionDecisionNumber: string | null;
  prosecutionDecisionDate: string | null;
  stayDecisionNumber: string | null;
  stayDecisionDate: string | null;
  subjectId: string | null;
  position: number;
}

/** The team that keeps an entry: its name and whether it still works (`TeamStatus`; absent = working). */
export interface StayTeamName {
  name: string;
  status?: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
}

/** The names behind the ids of an entry, as the list and the detail answer them (null when the cell is empty). */
export interface StayEntryNames {
  crime: { articleNo: number; name: string } | null;
  fileStatus: { name: string } | null;
  resolutionResult: { name: string } | null;
  /** `status` is the team's: anything but `ACTIVE` is a stopped team (E-05). */
  assignedTeam: StayTeamName | null;
  custodyOfficer: { firstName: string | null; lastName: string | null; username: string | null } | null;
}

/** Why a restoration is not offered for an entry the person could otherwise restore (SPEC L5). */
export type StayRestoreBlock =
  | { reason: 'LIMITATION_EXPIRED' }
  | { reason: 'LIMITATION_UNREADABLE' }
  | { reason: 'DECISION_DATE_IN_FUTURE' }
  | { reason: 'RECORD_NOT_SUSPENDED'; recordStatus: IncidentStatus };

/** A legal action of the entry's case that waits (filed or approved, not yet executed): "Đang chờ duyệt: <action>". */
export interface StayPendingAction {
  actionCode: string;
  status: 'SUBMITTED' | 'APPROVED';
  /** The request, to open its form on the case. */
  requestId: string;
}

/** The incident or case an entry is about. `code` / `name` are null when the case hides them from this person. */
export interface StaySourceRecord {
  kind: StayRecordKind;
  id: string;
  code: string | null;
  name: string | null;
  /** Soft-deleted: there is no page to link to. */
  deleted: boolean;
}

/**
 * Why a cell is read-only (`backend/src/stay-register/stay-locked-fields.ts`): the entry was restored (BR-05), or a legal
 * action of its case owns the cell (BR-20, AC-73).
 */
export type StayLockReason = 'RESTORED' | 'GOVERNED_BY_CASE';

export interface StayLockedField {
  /** A cell of the form (its server name), or `accused` for the list of accused. */
  field: string;
  reason: StayLockReason;
}

/** What `GET /stay-register/entries/:id` adds to the entry. The answers of POST and PATCH do not carry it. */
export interface StayEntryVerdict {
  /** The cells no edit may write: the form shows them read-only, the save refuses them. Empty for an entry that is free. */
  lockedFields: StayLockedField[];
  /** The role may edit this register and this entry is within the person's write reach. */
  canEdit: boolean;
  canDelete: boolean;
  canRestore: boolean;
  /** The lifecycle operations of the entry, as its row says them (`StayRowCan`). */
  canArchive?: boolean;
  canUnarchive?: boolean;
  canUndoRestore?: boolean;
  canUndoExpiry?: boolean;
  canUnmerge?: boolean;
  canReconcile?: boolean;
  canPurge?: boolean;
  restoreBlock: StayRestoreBlock | null;
  /** The level and the time left of the limitation, and the words of the discontinuation register, as the row says them. */
  alert?: StayAlert | null;
  limitationState?: StayLimitationState | null;
  /** "Gắn hồ sơ gốc" (L8): the entry is in force with no record, and the person may change it and the kind of record. */
  canAttach: boolean;
  /** The restore box of an entry with no record is offered (BR-17): in force, unlinked, `restore` of the register within reach. */
  canRestoreUnattached: boolean;
  /** "Tạo hồ sơ mới từ bản ghi này" is offered too: the person may also create the kind of record the entry is about. */
  canCreateRecord: boolean;
  /** "Ghi nhận hết thời hiệu" is offered (BR-12): the limitation has run out, or it cannot be computed. */
  canRecogniseExpiry: boolean;
  /** The limitation cannot be computed: the person must say why the entry is recorded (BR-12). */
  expiryNeedsReason: boolean;
  /** The legal action of the case that waits for a decision or its execution (AC-35, AC-98). */
  pendingAction: StayPendingAction | null;
  sourceRecord: StaySourceRecord | null;
  maskedCells: StayMaskedCells;
}

/**
 * The names of the cells the case's field policy hides from this person (BR-18): they arrive blank, the screen says
 * "restricted" and never writes them. Sent by the reads (list rows and detail), not by the answers of a write.
 */
export type StayMaskedCells = string[];

/** One end of the link between a suspension entry and the discontinuation entry that continues it (BR-33). `null` ends: no link, or the other register is not this person's to read. */
export interface StayEntryLink {
  id: string;
  code: string;
  register: StayRegisterKind;
}

export interface StayEntryLinks {
  /** The entry this one continues (shown on a discontinuation entry: "Sinh từ bản ghi TDC-…"). */
  previous: StayEntryLink | null;
  /** The entry that continues this one (shown on a suspension entry: "Đã chuyển sang bản ghi DC-…"). */
  continuedBy: StayEntryLink | null;
}

/** One entry as the form reads it: its accused in order, and the names of its chosen values (shown even when no longer offered). */
export type StayEntryDetail = StayEntry & { accused: StayEntryAccused[] } & Partial<StayEntryNames> &
  StayEntryVerdict & {
    /** The other entries of the same decision (BR-15) the person may be warned of; none for who sees them hidden. */
    duplicates: { id: string; code: string }[];
    /** The two ends of the link to the entry of the other register, each given only to a reader of that register. */
    links?: StayEntryLinks;
  };

/** The units and officers of a register's pickers (`GET /stay-register/choices`), bounded by what the person reads. */
export interface StayChoicesResponse {
  canCreate: boolean;
  canEdit: boolean;
  /** `writable`: a save with this custody unit would be accepted. */
  units: { id: string; name: string; writable: boolean }[];
  officers: (OfficerAccount & { isActive: boolean })[];
  /** The Excel imports that wrote at least one entry this person reads, newest first (the box "Lượt nhập", AC-06). */
  importBatches?: { id: string; createdAt: string }[];
}

/** WIRE FORMAT: the words of the limitation of the discontinuation register (`STAY_LIMITATION_STATES` of the server). */
export const STAY_LIMITATION_STATES = ['RUNNING', 'EXPIRED'] as const;
export type StayLimitationState = (typeof STAY_LIMITATION_STATES)[number];

/** The filters of the list (AC-06), as `ListStayEntriesQueryDto` takes them: a list of values, days, yes or no. */
export interface StayListFilters {
  status?: StayEntryStatus[];
  alertLevel?: StayAlertLevel[];
  /** The discontinuation register only: the last day of the limitation is today or later (`RUNNING`) or before today. */
  limitationState?: StayLimitationState[];
  severity?: CapDoToiPham[];
  source?: StaySource[];
  crimeId?: string[];
  assignedTeamId?: string[];
  custodyOfficerId?: string[];
  fileStatusId?: string[];
  resolutionResultId?: string[];
  importBatchId?: string[];
  /** The alert runs a summary notice opens (AC-104). */
  alertRun?: string[];
  /** Calendar days `YYYY-MM-DD`, both bounds included. */
  decisionDateFrom?: string;
  decisionDateTo?: string;
  limitationEndsFrom?: string;
  limitationEndsTo?: string;
  linked?: boolean;
  limitationUncomputed?: boolean;
  missingDecision?: boolean;
  missingInfo?: boolean;
  officerMissing?: boolean;
  noTeam?: boolean;
  /** "Quá kỳ rà soát" (BR-13). */
  reviewOverdue?: boolean;
  /** The period of the latest review that counts (AC-108). */
  lastReviewPeriod?: StayReviewPeriod[];
}

export interface StayListQuery extends StayListFilters {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  page?: number;
  /** Rows a page holds: 20 unless asked, at most 100 (`STAY_LIST_MAX_PAGE_SIZE`). */
  pageSize?: number;
  /** The "Đã lưu trữ" tab. */
  archived?: boolean;
  /** Search tags `key~value`, `*` for every column; sent as repeated `tk=` keys. */
  tk?: string[];
  /** The entries of one incident only (the register link on the incident's form, BR-39). */
  incidentId?: string;
  /** The entries of one case only (the register link on the case screens, BR-39). */
  caseId?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

/** The limitation alert of a row (BR-10), judged by the server: the level and the time left or overdue. */
export interface StayAlert {
  level: StayAlertLevel;
  timeLeft: { kind: 'REMAINING'; months: number; days: number } | { kind: 'OVERDUE'; days: number };
}

/** What the person may do with one row, as the server answers it (the commands check it again). */
export interface StayRowCan {
  edit: boolean;
  delete: boolean;
  restore: boolean;
  /** "Lưu trữ" / "Khôi phục lưu trữ" (AC-69): an ended entry not archived yet / an archived one. */
  archive?: boolean;
  unarchive?: boolean;
  /** "Huỷ phục hồi", "Huỷ ghi nhận hết thời hiệu", "Bỏ gộp" (AC-68, AC-102): something to take back, in the window. */
  undoRestore?: boolean;
  undoExpiry?: boolean;
  unmerge?: boolean;
  /** "Đóng do đối soát" (AC-103): an administrator, an entry in force that no longer matches its record. */
  reconcile?: boolean;
  /** "Xoá kèm dữ liệu" (AC-72): an administrator, an entry never linked to a record. */
  purge?: boolean;
}

/**
 * A row of the list: the entry, the names behind its ids, its accused count, the last review that counts, its limitation
 * alert and what the person may do with it.
 */
export type StayListItem = StayEntry & {
  /** `null` for a row that has no level: ended, not computed, not applicable. */
  alert: StayAlert | null;
  /**
   * What the discontinuation register says of the limitation instead of an alert (AC-97, BR-29); `null` for the
   * suspension register and for an entry with no date, no limitation or no longer in force.
   */
  limitationState: StayLimitationState | null;
  can: StayRowCan;
  /** "Ghi nhận hết thời hiệu" is offered (BR-12): the limitation has run out, or it cannot be computed. */
  canRecogniseExpiry: boolean;
  /** The limitation cannot be computed: the person must say why the entry is recorded. */
  expiryNeedsReason: boolean;
  /** The legal action of the entry's case that waits, if any. */
  pendingAction: StayPendingAction | null;
  crime: { articleNo: number; name: string } | null;
  fileStatus: { name: string } | null;
  resolutionResult: { name: string } | null;
  assignedTeam: StayTeamName | null;
  custodyOfficer: { firstName: string | null; lastName: string | null; username: string | null } | null;
  /** At most one: the latest review neither corrected nor itself a correction. */
  reviews: { reviewedOn: string }[];
  /** "Quá kỳ rà soát" (AC-54), judged by the server. */
  reviewOverdue?: boolean;
  _count: { accused: number };
  maskedCells: StayMaskedCells;
};

/**
 * The seven cards above the list, in the order of AC-04. A card is the filter of the list it stands for: the server
 * counts each one and says which filter it is (`StayListStats`), so a click and a number cannot drift apart.
 */
export const STAY_CARD_KEYS = [
  'active',
  'expiringSoon',
  'expired',
  'reviewOverdue',
  'unlinked',
  'restored',
  'archived',
] as const;
export type StayCardKey = (typeof STAY_CARD_KEYS)[number];

/**
 * The six cards of the discontinuation register (S-03): the words of the limitation instead of the alert levels, no
 * review card (BR-29). Kept apart from `STAY_CARD_KEYS`, which is the suspension register's seven.
 */
export const STAY_DISCONTINUATION_CARD_KEYS = ['active', 'running', 'expired', 'unlinked', 'restored', 'archived'] as const;
export type StayDiscontinuationCardKey = (typeof STAY_DISCONTINUATION_CARD_KEYS)[number];

/**
 * The dimensions a card replaces in the list: choosing one drops the panel's own choice of them. The server leaves the
 * same ones out when it counts a card (`STAY_CARD_DIMENSIONS` of the query service), and a gate there compares the two.
 */
export const STAY_CARD_DIMENSIONS = ['archived', 'status', 'alertLevel', 'limitationState', 'linked', 'reviewOverdue'] as const;
export type StayCardFilter = Pick<StayListQuery, (typeof STAY_CARD_DIMENSIONS)[number]>;

/** `GET /stay-register/entries/list-stats`: the cards with their numbers and filters (`filter` is `null` for a card with none yet). */
export interface StayListStats {
  cards: { key: StayCardKey | StayDiscontinuationCardKey; count: number; filter: StayCardFilter | null }[];
  recordKinds: Record<StayRecordKind, number>;
}

/** What the cards are asked under: the filters and tags of the list, never its page or its order. */
export type StayListStatsQuery = Omit<StayListQuery, 'page' | 'sortBy' | 'sortOrder'>;

export interface StayListPage {
  items: StayListItem[];
  total: number;
  page: number;
  pageSize: number;
}

/** One row of the accused list as it is sent (AC-19): the id of a stored person, none for a new one. */
export interface StayAccusedInput {
  id?: string;
  fullName: string;
  birthYear: number | null;
  prosecutionDecisionNumber: string | null;
  prosecutionDecisionDate: string | null;
  stayDecisionNumber: string | null;
  stayDecisionDate: string | null;
  subjectId: string | null;
}

/** The cells a person types. Left out = untouched (edit); `null` = emptied. */
export interface StayEntryFields {
  crimeId?: string | null;
  crimeAbbreviation?: string | null;
  content?: string | null;
  receivedOn?: string | null;
  occurredOn?: string | null;
  severity?: CapDoToiPham | null;
  assignmentDecisionNumber?: string | null;
  assignmentDecisionDate?: string | null;
  prosecutionDecisionNumber?: string | null;
  prosecutionDecisionDate?: string | null;
  decisionNumber?: string | null;
  decisionDate?: string | null;
  reasonCodes?: string[] | null;
  legalBasisClause?: string | null;
  legalBasisContent?: string | null;
  fileStatusId?: string | null;
  resolutionResultId?: string | null;
  assignedTeamId?: string | null;
  custodyOfficerId?: string | null;
  note?: string | null;
  /** The WHOLE list of accused of an entry of a case; left out = untouched (edit), `[]` = nobody accused. */
  accused?: StayAccusedInput[];
}

export interface StayCreateInput extends StayEntryFields {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  /** The same for every save of one form, so a save sent twice creates one entry. */
  requestKey?: string;
  /** "Vẫn lưu": saved although the register has the same decision. */
  confirmDuplicate?: boolean;
}

export interface StayCreateResult {
  entry: StayEntry;
  /** False when the request key had already created this entry. */
  created: boolean;
}

/** What a delete takes away. */
export interface StayEntryDeletion {
  id: string;
  code: string;
  accusedCount: number;
  reviewCount: number;
}

/** What the confirmation of a delete names, with the stamp the delete must then carry. */
export interface StayEntryDeletionImpact extends StayEntryDeletion {
  updatedAt: string;
}

/** "Phục hồi" (S-06): the decision, as the dialog sends it. Days `YYYY-MM-DD`. */
export interface StayRestoreInput {
  /** The entry as the screen read it. */
  expectedUpdatedAt: string;
  /** The same for every confirmation of one dialog, so a confirmation sent twice restores once. */
  requestKey: string;
  restoreDecisionNumber: string;
  restoreDecisionDate: string;
  restoreBasis: string;
  /** The catalogue of the column of the record: an incident's (`KetQuaPhucHoiVuViec`) or a case's (`KetQuaPhucHoiVuAn`). */
  restoreResult?: KetQuaPhucHoiVuViec | KetQuaPhucHoiVuAn;
  /** Only when the status before is unknown (AC-38). */
  chosenStatus?: IncidentStatus;
}

/** The answer of the restore of an entry about a CASE: restored at once, or the legal action drafted (the entry untouched). */
export interface StayRestoreCaseResult {
  outcome: 'RESTORED' | 'ACTION_DRAFTED';
  entry: StayEntry;
  action: StayDraftedAction | null;
  case: { id: string };
}

export interface StayRestoreResult {
  entry: StayEntry;
  /** The status the incident went back to. */
  status: IncidentStatus;
  applied: boolean;
  incident: { id: string; code: string };
}

/** The two results of an incident whose limitation has run out (`IncidentStatus`). */
export type StayExpiryResult = Extract<IncidentStatus, 'TDC_HET_THOI_HIEU' | 'TDC_HTH_KHONG_KT'>;

/** "Ghi nhận hết thời hiệu" (S-11): the decision that confirms it. Days `YYYY-MM-DD`. */
export interface StayRecogniseExpiryInput {
  /** The entry as the screen read it. */
  expectedUpdatedAt: string;
  /** The same for every confirmation of one dialog, so a confirmation sent twice records once. */
  requestKey: string;
  decisionNumber: string;
  decisionDate: string;
  /** An entry about an incident: which of the two results. */
  result?: StayExpiryResult;
  /** Required when the limitation cannot be computed. */
  reason?: string;
}

/** A legal action the register drafted for a case under legal actions, for the screen to open. */
export interface StayDraftedAction {
  /** The request, opened on `/cases/:id/governance?tab=legal`. */
  id: string;
  actionCode: string;
}

export interface StayRecogniseExpiryResult {
  /** `ACTION_DRAFTED`: a case under legal actions is not changed here, the draft `REVIEW_EXPIRY` is opened instead. */
  outcome: 'RECORDED' | 'ACTION_DRAFTED';
  entry: StayEntry;
  /** The status an incident went to. */
  recordStatus: IncidentStatus | null;
  /** The entry of the discontinuation register that continues a discontinued case. */
  continuation: StayEntry | null;
  action: StayDraftedAction | null;
  applied: boolean;
}

/** A record the register may take now (`GET /stay-register/eligible-records`, AC-29). */
export interface StayEligibleRecord {
  kind: StayRecordKind;
  id: string;
  /** `null` when the case hides it from this person (BR-18). */
  code: string | null;
  name: string | null;
  /** The status of the record, as its own enum names it. */
  status: string;
  /** A case the governed workflow has taken over: it is suspended or discontinued by a legal action, not here. */
  governed: boolean;
  /** For a governed case: the legal action that takes it into this register; `null` when none fits its state. */
  actionCode: string | null;
  /** The stamp of the record as read, for the dialog that takes it. */
  updatedAt: string;
}

/** A record an entry with no record may be attached to, or merged into (`GET /stay-register/entries/:id/attachable-records`, AC-18). */
export interface StayAttachableRecord {
  kind: StayRecordKind;
  id: string;
  code: string;
  name: string | null;
  /** The status of the record, as its own enum names it. */
  status: string;
  /** The entry in force of the record: when there is one the entry is merged into it, otherwise attached (BR-16). */
  activeEntry: { id: string; code: string } | null;
}

/** What the server does to one cell of a merge (BR-16, AC-68). */
export type StayMergeOutcome = 'FILL' | 'SAME' | 'KEEP' | 'EMPTY' | 'HIDDEN' | 'GOVERNED';

export interface StayMergeCell {
  /** The cell, by its server name (`decisionNumber`, `crimeId`, ...). */
  field: string;
  outcome: StayMergeOutcome;
  source: unknown;
  /** `null` for a cell the person may not read. */
  target: unknown;
  /** Only on a cell that holds an id: what each side points at. `articleNo` only for the crime. */
  sourceRef?: { name: string; articleNo?: number } | null;
  targetRef?: { name: string; articleNo?: number } | null;
}

export interface StayMergeComparison {
  record: { kind: StayRecordKind; id: string; code: string };
  source: { id: string; code: string; updatedAt: string };
  target: { id: string; code: string; updatedAt: string };
  cells: StayMergeCell[];
  /** The accused of the entry merged in, and whether the entry of the record has the person already. */
  accused: { fullName: string; birthYear: number | null; duplicate: boolean }[];
}

export interface StayAttachInput {
  recordId: string;
  /** The entry as the screen read it. */
  expectedUpdatedAt: string;
}

export interface StayMergeInput extends StayAttachInput {
  /** The entry of the record as the comparison showed it. */
  targetExpectedUpdatedAt: string;
}

export interface StayAttachResult {
  entry: StayEntry;
  record: { kind: StayRecordKind; id: string; code: string };
}

export interface StayMergeResult {
  /** The entry merged in, now "Đã gộp". */
  merged: StayEntry;
  /** The entry of the record. */
  target: StayEntry;
}

/** "Tạo hồ sơ mới từ bản ghi này" (BR-17): the record made, and where the restoration stands. */
export interface StayRestoreNewRecordResult {
  outcome: 'RESTORED' | 'ACTION_DRAFTED';
  entry: StayEntry;
  record: { kind: StayRecordKind; id: string; code: string };
  /** The status the incident came back to; `null` for a case. */
  status: string | null;
  /** The drafted legal action of a new case under legal actions; absent or `null` otherwise. */
  action?: StayRestoreCaseResult['action'];
}

export interface StayEligibleRecordsQuery {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  /** What the person typed: a part of the code or of the name. */
  q: string;
}

/** What the form shows for the limitation before anything is saved (`POST /stay-register/limitation/preview`, AC-15). */
export type StayLimitationPreview =
  | {
      status: 'COMPUTED';
      /** Calendar day `YYYY-MM-DD`. */
      endsOn: string;
      mode: 'BY_OCCURRENCE' | 'PROVISIONAL';
      explanation: {
        anchor: 'OCCURRED_ON' | 'RECEIVED_ON';
        anchorOn: string;
        years: number;
        severity: CapDoToiPham;
      };
      missing: [];
    }
  | {
      status: 'INSUFFICIENT';
      endsOn: null;
      mode: null;
      explanation: null;
      missing: ('SEVERITY' | 'DATES')[];
    };

/**
 * The limitation set by hand the time before, which the dialog that suspends a record again suggests and never fills
 * (`GET /stay-register/limitation/previous-manual`, AC-123). `endsOn` is `null` for "Không áp dụng thời hiệu".
 */
export interface StayPreviousManualLimitation {
  entryId: string;
  code: string;
  endsOn: string | null;
  mode: 'MANUAL' | 'NOT_APPLICABLE';
  reason: string | null;
}

/** The record a suspension dialog is opened on: an incident or a case. */
export interface StayPreviousManualLimitationQuery {
  register: StayRegisterKind;
  incidentId?: string;
  caseId?: string;
}

/** The cells the preview is computed from; a cell left empty is `null`. Days `YYYY-MM-DD`. */
export interface StayLimitationPreviewInput {
  severity: CapDoToiPham | null;
  occurredOn: string | null;
  receivedOn: string | null;
}

/** The three commands on the limitation of an entry (BR-09); each carries the stamp the screen read. */
export type StayLimitationCommand =
  | { kind: 'MANUAL'; endsOn: string; reason: string; expectedUpdatedAt: string }
  | { kind: 'NOT_APPLICABLE'; reason: string; expectedUpdatedAt: string }
  | { kind: 'RECOMPUTE'; expectedUpdatedAt: string };
