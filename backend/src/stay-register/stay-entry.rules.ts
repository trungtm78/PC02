import {
  CaseStatus,
  IncidentStatus,
  LyDoKhongKhoiTo,
  StayEntryStatus,
  StayRecordKind,
  StayRegisterKind,
  StaySource,
} from '@prisma/client';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import { STAY_ERROR } from './stay-register.codes';
import { StayRuleError } from './stay-errors';

/**
 * The rules of an entry of the Sổ Tạm đình chỉ / Sổ Đình chỉ as pure functions: no database, no clock of their own
 * (every date question takes `today`). The services ask these and write; a rule broken is a `StayRuleError`, one code
 * per rule, raised in one place.
 *
 * Dates are compared as CALENDAR DAYS IN VIỆT NAM (`ngayVN`), never as instants: a `@db.Date` value is midnight UTC,
 * which is seven in the morning of the same day there, and "today" turns at midnight there, not in UTC.
 */

// ── Lifecycle (SPEC 7.2) ────────────────────────────────────────────────────────────────────────────────────────

/** An entry is ended in every status but ACTIVE (BR-29). */
export function isEnded(status: StayEntryStatus): boolean {
  return status !== StayEntryStatus.ACTIVE;
}

/** What is done to an entry that changes its status (the rows of table 7.2; opening an entry is not a transition). */
export type StayAction =
  | 'RESTORE' // Phục hồi
  | 'RECORD_EXPIRY' // Ghi nhận hết thời hiệu, Vụ việc
  | 'CONFIRM_EXPIRY' // REVIEW_EXPIRY on a case: stays ACTIVE with the label "Đã xác nhận hết thời hiệu"
  | 'MOVE_TO_DISCONTINUATION' // DISCONTINUE_EXPIRED / DISCONTINUE_SUSPENDED, or the expiry of a case not under legal actions
  | 'ATTACH' // Gắn hồ sơ gốc cho bản ghi chưa gắn (the entry stays ACTIVE)
  | 'MERGE' // Gộp vào bản ghi khác
  | 'UNMERGE' // Bỏ gộp
  | 'RECONCILE' // Đóng do đối soát (ADMIN)
  | 'UNDO_ENDING'; // Huỷ phục hồi / Huỷ ghi nhận hết thời hiệu

/** What the lifecycle needs to know of an entry. `linked` = it is attached to a record now. */
export interface StayEntryFacts {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  status: StayEntryStatus;
  linked: boolean;
}

interface TransitionRule {
  from: readonly StayEntryStatus[];
  to: StayEntryStatus;
  /** Besides the status: for which entries the step exists at all. */
  when?: (entry: StayEntryFacts) => boolean;
}

const {
  ACTIVE,
  RESTORED,
  EXPIRED,
  MOVED_TO_DISCONTINUATION,
  MERGED,
  RECONCILED,
} = StayEntryStatus;
const suspensionOf = (kind: StayRecordKind) => (e: StayEntryFacts) =>
  e.register === StayRegisterKind.SUSPENSION && e.recordKind === kind;

/** An incident entry is undone from RESTORED or EXPIRED; an unattached case entry from any of the three. */
const undoable = (e: StayEntryFacts): boolean =>
  e.recordKind === StayRecordKind.INCIDENT
    ? e.status !== MOVED_TO_DISCONTINUATION
    : !e.linked;

const TRANSITIONS: Record<StayAction, TransitionRule> = {
  RESTORE: { from: [ACTIVE], to: RESTORED },
  RECORD_EXPIRY: {
    from: [ACTIVE],
    to: EXPIRED,
    when: suspensionOf(StayRecordKind.INCIDENT),
  },
  // Under legal actions, so attached to its case: an unattached case entry goes straight to the discontinuation
  // register (L6.5), it has no REVIEW_EXPIRY step.
  CONFIRM_EXPIRY: {
    from: [ACTIVE],
    to: ACTIVE,
    when: (e) => suspensionOf(StayRecordKind.CASE)(e) && e.linked,
  },
  MOVE_TO_DISCONTINUATION: {
    from: [ACTIVE],
    to: MOVED_TO_DISCONTINUATION,
    when: suspensionOf(StayRecordKind.CASE),
  },
  // Attaching is not a change of status: the entry stays ACTIVE, and only an ACTIVE one that has no record yet is attached.
  ATTACH: { from: [ACTIVE], to: ACTIVE, when: (e) => !e.linked },
  // The entry merged is the one not attached yet: a record has at most one ACTIVE entry per register (BR-02).
  MERGE: { from: [ACTIVE], to: MERGED, when: (e) => !e.linked },
  UNMERGE: { from: [MERGED], to: ACTIVE },
  // Only an entry linked to a record diverges from it or is linked wrongly (BR-36); one with no record is deleted instead.
  RECONCILE: { from: [ACTIVE], to: RECONCILED, when: (e) => e.linked },
  // BR-35, L6.7: an incident or an unattached entry; a case under legal actions is undone by a new action instead.
  // An unattached case entry is also undone from MOVED_TO_DISCONTINUATION (L6.5 closes it that way when its expiry is
  // recorded); the service that undoes it also removes the discontinuation entry that step created. This rule only
  // allows the transition of THIS entry.
  UNDO_ENDING: {
    from: [RESTORED, EXPIRED, MOVED_TO_DISCONTINUATION],
    to: ACTIVE,
    when: undoable,
  },
};

/**
 * The status an entry has after `action`, or `TRANSITION_NOT_ALLOWED` naming what was tried. It decides legality by the
 * entry alone; what depends on the world around it (the deadline of the undo, whether the record has changed since,
 * whether the limitation period has run out) is for the service that has the world.
 */
export function transitionTarget(
  entry: StayEntryFacts,
  action: StayAction,
): StayEntryStatus {
  const rule = TRANSITIONS[action];
  if (!rule.from.includes(entry.status) || (rule.when && !rule.when(entry))) {
    throw new StayRuleError(STAY_ERROR.TRANSITION_NOT_ALLOWED, {
      status: entry.status,
      action,
      register: entry.register,
      recordKind: entry.recordKind,
    });
  }
  return rule.to;
}

/** BR-01: the discontinuation register takes cases only, whatever the way in (form, API, Excel). */
export function assertRegisterAcceptsRecord(
  register: StayRegisterKind,
  recordKind: StayRecordKind,
): void {
  if (
    register === StayRegisterKind.DISCONTINUATION &&
    recordKind !== StayRecordKind.CASE
  ) {
    throw new StayRuleError(STAY_ERROR.REGISTER_RECORD_KIND_INVALID, {
      register,
      recordKind,
    });
  }
}

/** Archiving: an ended entry that is not archived (L11, BR-19). */
export function assertCanArchive(entry: {
  status: StayEntryStatus;
  archived: boolean;
}): void {
  if (!isEnded(entry.status))
    throw new StayRuleError(STAY_ERROR.ARCHIVE_NOT_ENDED, {
      status: entry.status,
    });
  if (entry.archived) throw new StayRuleError(STAY_ERROR.ALREADY_ARCHIVED);
}

export function assertCanUnarchive(entry: { archived: boolean }): void {
  if (!entry.archived) throw new StayRuleError(STAY_ERROR.NOT_ARCHIVED);
}

/** `PLAIN` is the delete of a person with the delete right; `WITH_DATA` is the administrator's (BR-19). */
export type DeleteMode = 'PLAIN' | 'WITH_DATA';

const HAND_ENTERED: readonly StaySource[] = [
  StaySource.MANUAL,
  StaySource.EXCEL,
];

/**
 * BR-19: nothing that was ever linked is deleted. A plain delete is further for an ACTIVE entry typed by hand or
 * imported from Excel; the administrator's delete with data reaches an unlinked entry in any status, of any source.
 * The administrator's right itself, and the typing back of the code, are the service's.
 * An ended entry deleted plainly is refused as ended first, linked or not: that refusal invites to archive it (AC-71).
 */
export function assertCanDelete(
  entry: { source: StaySource; status: StayEntryStatus; everLinked: boolean },
  mode: DeleteMode,
): void {
  const plain = mode === 'PLAIN';
  if (plain && entry.status !== ACTIVE)
    throw new StayRuleError(STAY_ERROR.DELETE_NOT_ACTIVE, {
      status: entry.status,
    });
  if (entry.everLinked) throw new StayRuleError(STAY_ERROR.DELETE_EVER_LINKED);
  if (plain && !HAND_ENTERED.includes(entry.source))
    throw new StayRuleError(STAY_ERROR.DELETE_SOURCE_NOT_HAND_ENTERED, {
      source: entry.source,
    });
}

// ── Cells of a case under legal governance (BR-20) ──────────────────────────────────────────────────────────────

/** Whether a case was taken under legal governance: the same three marks `PUT /cases/:id` reads (`cases.service.ts`). */
/**
 * Whether a change of the state of this case goes by a legal action: it was taken over, or the governance switch is on,
 * with which the case screen refuses a status change to every case (a new case has no legal revision yet, BR-17).
 */
export async function caseTakesLegalActions(
  db: {
    featureFlag: {
      findUnique(args: {
        where: { key: string };
      }): Promise<{ enabled: boolean } | null>;
    };
  },
  record: Parameters<typeof isCaseUnderGovernance>[0],
): Promise<boolean> {
  if (isCaseUnderGovernance(record)) return true;
  const flag = await db.featureFlag.findUnique({
    where: { key: 'CASE_GOVERNANCE_V1' },
  });
  return flag?.enabled === true;
}

export function isCaseUnderGovernance(record: {
  governanceRuleVersionId: string | null;
  fieldDefinitionVersionId: string | null;
  governanceRevision: number;
}): boolean {
  return (
    !!record.governanceRuleVersionId ||
    !!record.fieldDefinitionVersionId ||
    record.governanceRevision > 0
  );
}

/** Number, date and grounds (reasons and basis) of the decision: a legal action changes them, not the register. */
const GOVERNED_CELLS: ReadonlySet<string> = new Set([
  'decisionNumber',
  'decisionDate',
  'reasonCodes',
  'legalBasisClause',
  'legalBasisContent',
]);

/** Whether `field` is a cell of the decision that a legal action of the case owns, not the register. */
export function isGovernedCell(field: string): boolean {
  return GOVERNED_CELLS.has(field);
}

/**
 * BR-12: a discontinuation by expiry takes neither of the facts the limitation is computed from. Sent with it, they
 * would move the limitation that the recorded evaluation judged, on the entry and on the case it writes. Judged on what
 * was sent alone, so the refusal tells nothing of the file (BR-18). The correction is made on the case first, which
 * takes the confirmation off when the limitation moves.
 */
export function assertExpiryFactsNotSent(
  sent: { severity?: unknown; occurredOn?: unknown } | null | undefined,
): void {
  const refused = (['severity', 'occurredOn'] as const).filter(
    (field) => sent?.[field] !== null && sent?.[field] !== undefined,
  );
  if (refused.length > 0)
    throw new StayRuleError(
      STAY_ERROR.EXPIRY_FACTS_NOT_ACCEPTED,
      ...refused.map((field) => ({ field })),
    );
}

// ── Where a restored incident goes back to (BR-05) ──────────────────────────────────────────────────────────────

type RestoredIncidentStatus =
  | typeof IncidentStatus.DANG_XAC_MINH
  | typeof IncidentStatus.DA_PHAN_CONG;

/**
 * The status an incident returns to when restored.
 * - It was Đang xác minh or Đã phân công: back to it.
 * - It was Quá hạn or Phục hồi nguồn tin (old data): Đã phân công when it has an investigator, Đang xác minh when not.
 * - Anything else, or nothing recorded (a legacy load, AC-38): the person chooses, Đang xác minh, or Đã phân công only
 *   with an investigator. A status outside the two that BR-05 maps is treated as unknown rather than guessed at:
 *   restoring a source of information to "Đã giải quyết" would close what is being reopened.
 * A case's target is fixed (Đang điều tra) and does not come through here.
 */
export function incidentRestoreTarget(input: {
  previousStatus: string | null;
  hasInvestigator: boolean;
  chosen?: string | null;
}): RestoredIncidentStatus {
  const { previousStatus, hasInvestigator, chosen } = input;
  if (
    previousStatus === IncidentStatus.DANG_XAC_MINH ||
    previousStatus === IncidentStatus.DA_PHAN_CONG
  )
    return previousStatus;
  if (
    previousStatus === IncidentStatus.QUA_HAN ||
    previousStatus === IncidentStatus.PHUC_HOI_NGUON_TIN
  ) {
    return hasInvestigator
      ? IncidentStatus.DA_PHAN_CONG
      : IncidentStatus.DANG_XAC_MINH;
  }
  if (chosen === undefined || chosen === null)
    throw new StayRuleError(STAY_ERROR.RESTORE_TARGET_REQUIRED);
  if (chosen === IncidentStatus.DANG_XAC_MINH)
    return IncidentStatus.DANG_XAC_MINH;
  if (chosen === IncidentStatus.DA_PHAN_CONG && hasInvestigator)
    return IncidentStatus.DA_PHAN_CONG;
  throw new StayRuleError(STAY_ERROR.RESTORE_TARGET_NOT_ALLOWED, { chosen });
}

// ── What is filled in (BR-27) ───────────────────────────────────────────────────────────────────────────────────

/** The cells marked * on the form (AC-13). */
export const STAY_REQUIRED_FIELDS = [
  'recordKind',
  'crimeId',
  'content',
  'decisionNumber',
  'decisionDate',
  'assignedTeamId',
] as const;
export type StayRequiredField = (typeof STAY_REQUIRED_FIELDS)[number];

/** Nothing, an empty string, or a string of white space. A date, a zero and `false` are values. */
export function isBlank(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.trim() === '')
  );
}

/** A source whose entries are saved however incomplete (BR-27): opened from a record, the old API, or legacy data. */
function isLenient(source: StaySource): boolean {
  return (
    source === StaySource.FROM_INCIDENT ||
    source === StaySource.FROM_CASE ||
    source === StaySource.LEGACY
  );
}

/** Creating an entry, or editing one that exists. */
export type SaveOperation = 'CREATE' | 'EDIT';

/**
 * The cells a save is held to (BR-27):
 * - CREATE: all six for an entry typed by hand; an Excel row may miss the decision number (it gets the "Thiếu QĐ" flag,
 *   and the officer is not among the six); an entry opened from a record, from the old API or loaded from legacy data
 *   is saved however incomplete and carries "Thiếu thông tin", so nothing is required.
 * - EDIT: the same, except that a lenient entry has all six cells again, because what the person changes must be
 *   filled (see `assertRequiredOnSave` for which of them are asked).
 */
export function requiredFieldsFor(
  source: StaySource,
  operation: SaveOperation,
): readonly StayRequiredField[] {
  if (source === StaySource.MANUAL) return STAY_REQUIRED_FIELDS;
  if (source === StaySource.EXCEL)
    return STAY_REQUIRED_FIELDS.filter((field) => field !== 'decisionNumber');
  return operation === 'EDIT' ? STAY_REQUIRED_FIELDS : [];
}

/** `REQUIRED_FIELD_MISSING` naming every blank among `fields` (the one place this code is raised). */
export function assertFieldsFilled(
  values: Readonly<Record<string, unknown>>,
  fields: readonly string[],
): void {
  const missing = fields.filter((field) => isBlank(values[field]));
  if (missing.length > 0)
    throw new StayRuleError(
      STAY_ERROR.REQUIRED_FIELD_MISSING,
      ...missing.map((field) => ({ field })),
    );
}

/**
 * The required-cell check of a save.
 * - CREATE: every cell `requiredFieldsFor` lists.
 * - EDIT: an entry flagged "Thiếu thông tin" (`missingInfo`), and any entry of a lenient source, is held only to the
 *   cells just changed (`changed`, none when omitted): it can be corrected cell by cell, and changing a cell to blank
 *   is still refused (AC-13). Every other entry is held to every cell its source requires. The flag "Thiếu QĐ" alone
 *   (an Excel row without a decision number) is no reason for leniency.
 * - `unseen` cells are left out of either: the person can neither have changed nor be told of them.
 */
export function assertRequiredOnSave(input: {
  source: StaySource;
  operation: SaveOperation;
  values: Readonly<Partial<Record<StayRequiredField, unknown>>>;
  missingInfo?: boolean;
  changed?: readonly StayRequiredField[];
  /** Cells the person may not read: never asked for, a refusal would say that one is empty. */
  unseen?: (field: StayRequiredField) => boolean;
}): void {
  const required = requiredFieldsFor(input.source, input.operation).filter(
    (field) => !input.unseen?.(field),
  );
  const onlyChanged =
    input.operation === 'EDIT' &&
    (input.missingInfo === true || isLenient(input.source));
  const enforced = onlyChanged
    ? required.filter((field) => input.changed?.includes(field))
    : required;
  assertFieldsFilled(input.values, enforced);
}

/** The flags an entry is saved with: "Thiếu thông tin" (only where saving incomplete is allowed) and "Thiếu QĐ". */
export function entryFlags(
  source: StaySource,
  values: Readonly<Partial<Record<StayRequiredField, unknown>>>,
): { missingInfo: boolean; missingDecision: boolean } {
  return {
    missingInfo:
      isLenient(source) &&
      STAY_REQUIRED_FIELDS.some((field) => isBlank(values[field])),
    missingDecision: isBlank(values.decisionNumber),
  };
}

// ── Data that makes no sense (BR-27, AC-79) ─────────────────────────────────────────────────────────────────────

export const DECISION_NUMBER_MAX_LENGTH = 50;
/** The earliest birth year a person named in an entry can have. */
export const BIRTH_YEAR_MIN = 1900;

/** The calendar day in Việt Nam of a date, or `DATE_INVALID` naming the field when it is not a date (the one place). */
function civilDay(field: string, value: Date): string {
  const text = ngayVN(value);
  if (text === '') throw new StayRuleError(STAY_ERROR.DATE_INVALID, { field });
  return text;
}

/** A decision date is not after today (day in Việt Nam). `field` names the cell: the decision or the restoration one. */
export function assertDecisionDateNotFuture(
  field: string,
  value: Date | null | undefined,
  today: Date,
): void {
  if (value === null || value === undefined) return;
  if (civilDay(field, value) > civilDay('today', today))
    throw new StayRuleError(STAY_ERROR.DECISION_DATE_IN_FUTURE, { field });
}

/** A cell of the form that the sanity checks look at. */
export type StaySanityField =
  | 'decisionNumber'
  | 'decisionDate'
  | 'receivedOn'
  | 'occurredOn'
  | 'accused';

export interface StaySanityInput {
  decisionNumber?: string | null;
  decisionDate?: Date | null;
  receivedOn?: Date | null;
  occurredOn?: Date | null;
  accusedBirthYears?: readonly (number | null | undefined)[];
}

/** Characters as a person counts them: code points of the NFC form, not UTF-16 units. */
const lengthOf = (text: string): number =>
  Array.from(text.normalize('NFC')).length;

/**
 * Refuses what cannot be true; the first thing wrong, in the order of the form, is the one reported:
 * the decision number over 50 characters (spaces around it do not count), a date that is not a date, a decision date
 * after today, before the receipt date, an offence dated after the receipt date, a birth year outside 1900 to this year.
 * The same day is allowed in every comparison.
 *
 * `changed` limits the checks to those a changed cell is in, so an entry saved incomplete or old (legacy data) is not
 * refused for what the person did not touch; omitted, everything is checked. `decisionNumberField` names the cell of
 * the number in the details when a form calls it otherwise (the restoration's "Số QĐ phục hồi").
 */
export function assertSanity(
  input: StaySanityInput,
  options: {
    today: Date;
    changed?: readonly StaySanityField[];
    decisionNumberField?: string;
  },
): void {
  const { today } = options;
  const { changed } = options;
  const asked = (...fields: StaySanityField[]) =>
    changed === undefined || fields.some((field) => changed.includes(field));

  if (
    asked('decisionNumber') &&
    !isBlank(input.decisionNumber) &&
    lengthOf((input.decisionNumber as string).trim()) >
      DECISION_NUMBER_MAX_LENGTH
  ) {
    throw new StayRuleError(STAY_ERROR.DECISION_NUMBER_TOO_LONG, {
      field: options.decisionNumberField ?? 'decisionNumber',
    });
  }

  // Every date asked about must be a date before any is compared.
  const days: Partial<
    Record<'decisionDate' | 'receivedOn' | 'occurredOn', string>
  > = {};
  for (const field of ['decisionDate', 'receivedOn', 'occurredOn'] as const) {
    const value = input[field];
    if (asked(field) && value !== null && value !== undefined)
      days[field] = civilDay(field, value);
  }
  /** A day known for a comparison: read now when the check needs a date that was not itself asked about. */
  const dayOf = (
    field: 'decisionDate' | 'receivedOn' | 'occurredOn',
  ): string | undefined => {
    const value = input[field];
    if (days[field] === undefined && value !== null && value !== undefined)
      days[field] = civilDay(field, value);
    return days[field];
  };

  if (asked('decisionDate'))
    assertDecisionDateNotFuture('decisionDate', input.decisionDate, today);
  if (asked('decisionDate', 'receivedOn')) {
    const decision = dayOf('decisionDate');
    const received = dayOf('receivedOn');
    if (
      decision !== undefined &&
      received !== undefined &&
      decision < received
    ) {
      throw new StayRuleError(STAY_ERROR.DECISION_DATE_BEFORE_RECEIPT, {
        field: 'decisionDate',
      });
    }
  }
  if (asked('occurredOn', 'receivedOn')) {
    const occurred = dayOf('occurredOn');
    const received = dayOf('receivedOn');
    if (
      occurred !== undefined &&
      received !== undefined &&
      occurred > received
    ) {
      throw new StayRuleError(STAY_ERROR.OCCURRED_AFTER_RECEIPT, {
        field: 'occurredOn',
      });
    }
  }
  if (asked('accused')) {
    const thisYear = Number(civilDay('today', today).slice(0, 4));
    (input.accusedBirthYears ?? []).forEach((year, index) => {
      if (year === null || year === undefined) return;
      if (!Number.isInteger(year) || year < BIRTH_YEAR_MIN || year > thisYear) {
        throw new StayRuleError(STAY_ERROR.BIRTH_YEAR_OUT_OF_RANGE, {
          field: 'birthYear',
          position: index + 1,
        });
      }
    });
  }
}

/**
 * The day an offence happened is not after today (day in Việt Nam). Apart from `assertSanity`, which compares it with the
 * receipt date, so that an incident that has no receipt date yet is still held to the one bound that is always true.
 */
export function assertOccurredNotFuture(
  value: Date | null | undefined,
  today: Date,
): void {
  if (value === null || value === undefined) return;
  if (civilDay('occurredOn', value) > civilDay('today', today))
    throw new StayRuleError(STAY_ERROR.OCCURRED_IN_FUTURE, {
      field: 'occurredOn',
    });
}

/**
 * The day an offence happened is not after the day it was detected (calendar days in Việt Nam, so a stored 17:00 UTC and
 * a typed 00:00 UTC of the same day are equal). Either empty: nothing to compare.
 */
export function assertOccurredNotAfterDetected(
  occurredOn: Date | null | undefined,
  detectedOn: Date | null | undefined,
): void {
  if (!occurredOn || !detectedOn) return;
  if (civilDay('occurredOn', occurredOn) > civilDay('detectedOn', detectedOn))
    throw new StayRuleError(STAY_ERROR.OCCURRED_AFTER_DETECTED, {
      field: 'occurredOn',
    });
}

/** A directory cell must name an entry that exists: `known` is the set of ids the service found. Empty is not asked. */
export function assertKnownDirectoryEntry(
  field: string,
  value: string | null | undefined,
  known: ReadonlySet<string> | readonly string[],
): void {
  if (value === null || value === undefined) return;
  const found = Array.isArray(known)
    ? known.includes(value)
    : (known as ReadonlySet<string>).has(value);
  if (!found)
    throw new StayRuleError(STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN, { field });
}

// ── Discontinuing a suspended case (BR-33, K-06) ────────────────────────────────────────────────────────────────

/** `DISCONTINUE_SUSPENDED` starts from a case in Tạm đình chỉ only (AC-112). */
export function assertCaseSuspended(status: string): void {
  if (status !== CaseStatus.TAM_DINH_CHI)
    throw new StayRuleError(STAY_ERROR.DISCONTINUE_CASE_NOT_SUSPENDED, {
      status,
    });
}

/**
 * The ground of a discontinuation "on another ground" is a choice among the reasons not to prosecute
 * (`LyDoKhongKhoiTo`, BLTTHS art. 157): one is required, an unknown one is refused, and the expiry of the limitation is
 * refused because it is recorded first (`REVIEW_EXPIRY`) and then decided (`DISCONTINUE_EXPIRED`) (AC-112). The written
 * basis is never read to guess the ground: the approver reads it.
 */
export function assertGroundOtherThanExpiry(
  reasonCodes: readonly string[] | null,
): void {
  assertFieldsFilled({ reasonCodes: reasonCodes?.[0] }, ['reasonCodes']);
  const chosen = reasonCodes as readonly string[];
  for (const code of chosen)
    assertKnownDirectoryEntry(
      'reasonCodes',
      code,
      Object.values(LyDoKhongKhoiTo),
    );
  if (chosen.includes(LyDoKhongKhoiTo.HET_THOI_HIEU))
    throw new StayRuleError(STAY_ERROR.DISCONTINUE_GROUND_IS_EXPIRY, {
      field: 'reasonCodes',
      actions: ['REVIEW_EXPIRY', 'DISCONTINUE_EXPIRED'],
    });
}

/**
 * A suspended case is not discontinued by a decision dated before the one that suspended it (calendar days in Việt
 * Nam; the same day is allowed). Either day unknown: nothing to compare. The one place that code is raised.
 */
export function assertDiscontinuationNotBeforeSuspension(
  discontinuedOn: Date | null,
  suspendedOn: Date | null,
): void {
  if (!discontinuedOn || !suspendedOn) return;
  if (
    civilDay('decisionDate', discontinuedOn) <
    civilDay('decisionDate', suspendedOn)
  )
    throw new StayRuleError(STAY_ERROR.DISCONTINUE_DATE_BEFORE_SUSPENSION, {
      field: 'decisionDate',
    });
}

// ── Duplicates (BR-15) ──────────────────────────────────────────────────────────────────────────────────────────

/**
 * A decision number as duplicates are compared: all white space removed, case ignored. Letters are NOT folded to
 * their unmarked form (`QĐ` and `QD` are two numbers), but the same letter written composed or decomposed is one.
 */
export function decisionNumberKey(number: string): string {
  return number.normalize('NFC').replace(/\s+/g, '').toLowerCase();
}

/**
 * The key two entries are duplicates by: same register, same kind of record, same decision number, same decision date
 * and same custody unit. A row without a decision number has no key (`null`) and is never a duplicate; a missing date
 * or unit is part of the key as nothing. The key is a JSON array so no value can pass for two.
 */
export function duplicateKey(parts: {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  decisionNumber: string | null | undefined;
  decisionDate: Date | null | undefined;
  assignedTeamId: string | null | undefined;
}): string | null {
  if (isBlank(parts.decisionNumber)) return null;
  return JSON.stringify([
    parts.register,
    parts.recordKind,
    decisionNumberKey(parts.decisionNumber as string),
    parts.decisionDate ? civilDay('decisionDate', parts.decisionDate) : null,
    parts.assignedTeamId ?? null,
  ]);
}

/** The cells that make `duplicateKey` within one register and kind of record: who does not see them is told nothing. */
export const DUPLICATE_CELLS = [
  'decisionNumber',
  'decisionDate',
  'assignedTeamId',
] as const;

// ── "Lần thứ" (BR-07) ───────────────────────────────────────────────────────────────────────────────────────────

/** A count read from the database or the record: a whole number from zero up, or nothing (= 0). */
function count(value: number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  if (!Number.isInteger(value) || value < 0)
    throw new RangeError(
      `a count must be a whole number from zero up, got ${value}`,
    );
  return value;
}

/**
 * The "Lần thứ" of a new suspension: one more than the greater of the record's column and the entries it has.
 * `existingEntries` counts EVERY entry of that record in that register, whatever its status: ended ones, archived
 * ones and merged ones included (a merged entry is still a suspension that happened).
 */
export function nextSequenceNo(input: {
  recordCounter: number | null | undefined;
  existingEntries: number;
}): number {
  return Math.max(count(input.recordCounter), count(input.existingEntries)) + 1;
}

/** An entry loaded from legacy data takes the column as it is on the record, 1 at least. */
export function legacySequenceNo(
  recordCounter: number | null | undefined,
): number {
  return Math.max(1, count(recordCounter));
}

/** The column on the record after an entry with `sequenceNo` is opened: it never goes down. */
export function counterAfterOpening(
  recordCounter: number | null | undefined,
  sequenceNo: number,
): number {
  return Math.max(count(recordCounter), count(sequenceNo));
}
