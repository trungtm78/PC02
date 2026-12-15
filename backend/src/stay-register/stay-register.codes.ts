/**
 * Error codes of the Sổ Tạm đình chỉ / Sổ Đình chỉ. WIRE FORMAT: the server sends the code and the screen translates it
 * (`frontend/src/locales/stayRegister.vi.ts`); never rename a code without changing the screen in the same change.
 *
 * One code, one place that raises it (`stay-errors.spec.ts` keeps it so): a later task adds its codes here together
 * with the one place that throws each, never a code on its own.
 */
export const STAY_ERROR = {
  // ── Lifecycle (SPEC 7.2) ──
  /** The step is not one the entry's status, register or kind of record allows. */
  TRANSITION_NOT_ALLOWED: 'STAY_TRANSITION_NOT_ALLOWED',
  /** The discontinuation register takes cases only (BR-01). */
  REGISTER_RECORD_KIND_INVALID: 'STAY_REGISTER_RECORD_KIND_INVALID',
  /** Only an ended entry can be archived: an ACTIVE one is still a legal deadline to follow (BR-19). */
  ARCHIVE_NOT_ENDED: 'STAY_ARCHIVE_NOT_ENDED',
  ALREADY_ARCHIVED: 'STAY_ALREADY_ARCHIVED',
  NOT_ARCHIVED: 'STAY_NOT_ARCHIVED',
  /** An entry that was ever linked to a record is never deleted: archive it instead (BR-19). */
  DELETE_EVER_LINKED: 'STAY_DELETE_EVER_LINKED',
  /** A plain delete is for an entry typed by hand or imported from Excel. */
  DELETE_SOURCE_NOT_HAND_ENTERED: 'STAY_DELETE_SOURCE_NOT_HAND_ENTERED',
  /** A plain delete is for an entry still ACTIVE. */
  DELETE_NOT_ACTIVE: 'STAY_DELETE_NOT_ACTIVE',
  /** The delete with data is the administrator's alone (BR-19, AC-72). */
  DELETE_WITH_DATA_ADMIN_ONLY: 'STAY_DELETE_WITH_DATA_ADMIN_ONLY',
  /** The code typed back to confirm the delete with data is not the code of the entry (AC-72). */
  DELETE_CODE_MISMATCH: 'STAY_DELETE_CODE_MISMATCH',

  // ── Undoing a restoration or a recorded expiry, un-merging, closing by reconciliation (BR-16, BR-35, BR-36) ──
  /**
   * There is nothing to undo here: the entry did not end the way this command undoes, or what it ended with was not
   * kept (an entry loaded from older data has no snapshot of the record; details: `{ status }`).
   */
  UNDO_NOTHING_TO_UNDO: 'STAY_UNDO_NOTHING_TO_UNDO',
  /** The days an ending can be taken back have passed, counted in Việt Nam (details: `{ endedOn, days }`; BR-35, AC-102). */
  UNDO_WINDOW_PASSED: 'STAY_UNDO_WINDOW_PASSED',
  /** The record has moved on since the ending, so putting it back would undo what a person did later (details: `{ status }`). */
  UNDO_RECORD_MOVED_ON: 'STAY_UNDO_RECORD_MOVED_ON',
  /** An entry of a case is undone by a new legal action, not here (BR-35; details: `{ recordKind }`). */
  UNDO_NEEDS_LEGAL_ACTION: 'STAY_UNDO_NEEDS_LEGAL_ACTION',
  /** The entry merged into was changed after the merge, so it is not put back (details: one `{ field }` per cell changed; BR-16, AC-121). */
  UNMERGE_TARGET_CHANGED: 'STAY_UNMERGE_TARGET_CHANGED',
  /** "Đóng do đối soát" is the administrator's alone (BR-36). */
  RECONCILE_ADMIN_ONLY: 'STAY_RECONCILE_ADMIN_ONLY',
  RECORD_HAS_ACTIVE_ENTRY: 'STAY_RECORD_HAS_ACTIVE_ENTRY',

  // ── Restoring an incident (BR-05, AC-38) ──
  /** The status before is unknown and the person has not chosen where the incident goes back to. */
  RESTORE_TARGET_REQUIRED: 'STAY_RESTORE_TARGET_REQUIRED',
  /** The chosen status is not one an incident goes back to, or "Đã phân công" with nobody assigned. */
  RESTORE_TARGET_NOT_ALLOWED: 'STAY_RESTORE_TARGET_NOT_ALLOWED',
  /** The restoration decision is dated before the decision that suspended the record (details: `{ field }`). */
  RESTORE_DATE_BEFORE_DECISION: 'STAY_RESTORE_DATE_BEFORE_DECISION',
  /**
   * The limitation of the entry has run out (BR-32, AC-91; details: `{ limitationEndsOn }`): not restored until a person
   * with `adjustLimitation` sets a later date by hand, with a reason.
   */
  RESTORE_LIMITATION_EXPIRED: 'STAY_RESTORE_LIMITATION_EXPIRED',
  /**
   * The case's field policy hides the limitation from the person (BR-18), so BR-32 cannot be checked for them: they
   * restore nothing of that case, whatever it holds. A person who may read it does.
   */
  RESTORE_LIMITATION_UNREADABLE: 'STAY_RESTORE_LIMITATION_UNREADABLE',
  /**
   * The register restores here only an entry linked to an incident (details: `{ recordKind, linked }`): an entry of a
   * case is restored through its case, an entry without a record needs one first (BR-17).
   */
  RESTORE_RECORD_UNSUPPORTED: 'STAY_RESTORE_RECORD_UNSUPPORTED',

  // ── Creating a case (BR-40, AC-114) ──
  /**
   * `POST /cases` was sent a status of the suspension or discontinuance phase (details: `{ status }`): a case enters
   * either through the register only, so none is created.
   */
  CASE_CREATE_STATUS_NOT_ALLOWED: 'STAY_CASE_CREATE_STATUS_NOT_ALLOWED',

  // ── What is filled in (BR-27, AC-79) ──
  /** A required cell is empty (details: one `{ field }` per cell). */
  REQUIRED_FIELD_MISSING: 'STAY_REQUIRED_FIELD_MISSING',
  /** A date that is not a date (details: `{ field }`). */
  DATE_INVALID: 'STAY_DATE_INVALID',
  DECISION_DATE_IN_FUTURE: 'STAY_DECISION_DATE_IN_FUTURE',
  DECISION_DATE_BEFORE_RECEIPT: 'STAY_DECISION_DATE_BEFORE_RECEIPT',
  OCCURRED_AFTER_RECEIPT: 'STAY_OCCURRED_AFTER_RECEIPT',
  /** The offence date is after today: it cannot have happened yet (details: `{ field }`). */
  OCCURRED_IN_FUTURE: 'STAY_OCCURRED_IN_FUTURE',
  /** The offence date is after the detection date ("Ngày phát hiện") of the same incident (details: `{ field }`). */
  OCCURRED_AFTER_DETECTED: 'STAY_OCCURRED_AFTER_DETECTED',
  /** A birth year outside 1900 to this year (details: `{ field, position }`, the position counted from 1). */
  BIRTH_YEAR_OUT_OF_RANGE: 'STAY_BIRTH_YEAR_OUT_OF_RANGE',
  DECISION_NUMBER_TOO_LONG: 'STAY_DECISION_NUMBER_TOO_LONG',
  /** A directory entry that does not exist (details: `{ field }`). */
  DIRECTORY_ENTRY_UNKNOWN: 'STAY_DIRECTORY_ENTRY_UNKNOWN',

  // ── The record an entry is opened from (L1, BR-02, BR-20) ──
  /** The incident or case does not exist, or is deleted (details: `{ recordKind }`). */
  RECORD_NOT_FOUND: 'STAY_RECORD_NOT_FOUND',
  /** The record changed since the person read it (details: `{ updatedAt }`, the stamp stored now). */
  RECORD_CHANGED: 'STAY_RECORD_CHANGED',
  /** The record already has an ACTIVE entry in that register (details: `{ entryId, code }`, to lead the person there). */
  RECORD_ALREADY_IN_REGISTER: 'STAY_RECORD_ALREADY_IN_REGISTER',
  /** A suspension of the case waits for its decision or execution: a second one would open a second entry (E-10). */
  SUSPENSION_ALREADY_PENDING: 'STAY_SUSPENSION_ALREADY_PENDING',
  /** The record's status does not allow the step (details: `{ status, target }`). */
  RECORD_STATUS_NOT_ALLOWED: 'STAY_RECORD_STATUS_NOT_ALLOWED',
  /** The request key was already used by a command on another record. */
  REQUEST_KEY_REUSED: 'STAY_REQUEST_KEY_REUSED',
  /** The record has no ACTIVE entry to end, or the entry named is not one of the record's (details: `{ recordKind }`). */
  RECORD_NOT_IN_REGISTER: 'STAY_RECORD_NOT_IN_REGISTER',
  /**
   * The incident was handed to another team and is not received yet (its intake stage is set and not "Đã nhận"): it
   * takes no business action, suspension and restoration included, until received (details: `{ intakeStage }`).
   */
  RECORD_NOT_RECEIVED: 'STAY_RECORD_NOT_RECEIVED',

  // ── Discontinuing a suspended case on another ground than the limitation (BR-33, K-06) ──
  /** `DISCONTINUE_SUSPENDED` is for a case in Tạm đình chỉ (AC-112; details: `{ status }`). */
  DISCONTINUE_CASE_NOT_SUSPENDED: 'STAY_DISCONTINUE_CASE_NOT_SUSPENDED',
  /**
   * The ground given is the limitation having run out, which has its own two actions (AC-112; details:
   * `{ field, actions }`, the action codes to use instead, in order).
   */
  DISCONTINUE_GROUND_IS_EXPIRY: 'STAY_DISCONTINUE_GROUND_IS_EXPIRY',
  /**
   * The decision that discontinues a suspended case is dated before the decision that suspended it, whichever of the
   * two is being written (details: `{ field }`). The same day is allowed.
   */
  DISCONTINUE_DATE_BEFORE_SUSPENSION: 'STAY_DISCONTINUE_DATE_BEFORE_SUSPENSION',

  // ── Discontinuing by the limitation (BR-12, AC-43) ──
  /**
   * The ACTIVE suspension entry does not carry the recorded expiry ("Đã xác nhận hết thời hiệu"): the case is not
   * discontinued by the limitation until the expiry of THIS suspension is recorded (details: `{ entryId, code }`).
   */
  EXPIRY_NOT_CONFIRMED: 'STAY_EXPIRY_NOT_CONFIRMED',
  /**
   * A discontinuation by expiry was sent with what the limitation is computed from, the class or the day of the offence
   * (BR-12): those are corrected on the case first. Judged on what was sent alone (details: `{ field }` each).
   */
  EXPIRY_FACTS_NOT_ACCEPTED: 'STAY_EXPIRY_FACTS_NOT_ACCEPTED',
  /**
   * "Ghi nhận hết thời hiệu" of an entry whose limitation has not run out (BR-12, AC-41; details: `{ limitationEndsOn }`,
   * the last day or `null` for "Không áp dụng"). An entry with no date computable is recorded with a reason instead.
   */
  EXPIRY_NOT_REACHED: 'STAY_EXPIRY_NOT_REACHED',
  /**
   * The case's field policy hides the limitation from the person (BR-18), so whether it ran out cannot be judged for
   * them: they record no expiry of that case, whatever it holds. A person who may read it does.
   */
  EXPIRY_LIMITATION_UNREADABLE: 'STAY_EXPIRY_LIMITATION_UNREADABLE',
  /**
   * The case has been taken over by legal actions meanwhile (details: `{ caseId }`): its expiry is recorded by the
   * action `REVIEW_EXPIRY`, not by this command.
   */
  CASE_UNDER_GOVERNANCE: 'STAY_CASE_UNDER_GOVERNANCE',

  // ── Commands on an entry: create by hand, edit, delete (L3, L11, BR-15, BR-20, BR-39) ──
  /** The entry does not exist, or is outside the person's reach for the command (AC-74: "không tìm thấy"). */
  ENTRY_NOT_FOUND: 'STAY_ENTRY_NOT_FOUND',
  /** The entry changed since the person read it (details: `{ updatedAt }`, the stamp stored now; AC-20). */
  ENTRY_CHANGED: 'STAY_ENTRY_CHANGED',
  /** The request key of a create by hand was already used by another command (another person, register or source). */
  ENTRY_REQUEST_KEY_REUSED: 'STAY_ENTRY_REQUEST_KEY_REUSED',
  /**
   * The decision is already in the register (BR-15; details: `{ entryId, code }` of the entry that has it, or
   * `{ visible: false }` when the person may not read it). Sent again with the confirmation, the entry is created.
   */
  DUPLICATE_DECISION: 'STAY_DUPLICATE_DECISION',
  /** The custody unit (or officer) chosen puts the entry outside the person's reach of changing (details: `{ field }`). */
  CUSTODY_OUT_OF_REACH: 'STAY_CUSTODY_OUT_OF_REACH',
  /**
   * The entry is kept by a team that was stopped, and the save leaves it there: the unit must be chosen among the working
   * teams before anything else is saved (E-05, AC-110; details: `{ field: 'assignedTeamId' }`).
   */
  UNIT_STOPPED: 'STAY_UNIT_STOPPED',
  /**
   * The entry is linked to other entries (details: one `{ link }` per link: `mergedFrom`, `previousEntry`,
   * `continuedBy`): not deleted; archive it, or the administrator deletes it with its data.
   */
  ENTRY_DELETE_HAS_LINKS: 'STAY_ENTRY_DELETE_HAS_LINKS',
  /** One row of a bulk command: the person does not hold the right to do it to the register the entry belongs to. */
  BULK_FORBIDDEN: 'STAY_BULK_FORBIDDEN',
  /** One row of a bulk command failed for a reason the register does not name; the other rows were not stopped by it. */
  BULK_ITEM_FAILED: 'STAY_BULK_ITEM_FAILED',
  /** The limitation of an entry that has ended is the one it ended with: not set by hand any more (details: `{ status }`). */
  LIMITATION_ENTRY_ENDED: 'STAY_LIMITATION_ENTRY_ENDED',
  /** A restored entry keeps every cell but the note (BR-05, AC-40; details: one `{ field }` per cell refused). */
  ENTRY_RESTORED_NOTE_ONLY: 'STAY_ENTRY_RESTORED_NOTE_ONLY',
  /** The case is under legal governance: only a legal action changes these cells (BR-20; one `{ field }` each). */
  DECISION_GOVERNED_BY_CASE: 'STAY_DECISION_GOVERNED_BY_CASE',
  /** Accused are listed on an entry of a case only (AC-19): an entry of an incident has none to write. */
  ACCUSED_ONLY_FOR_CASE: 'STAY_ACCUSED_ONLY_FOR_CASE',

  // ── Attaching an entry to its record, and merging it into the entry of the record (L8, BR-16, AC-18, AC-67, AC-68) ──
  /**
   * The record cannot take the entry: not in the status of the register (suspended for the suspension register,
   * discontinued for the discontinuation register), or of the other register (details: `{ reason, status }`).
   */
  LINK_RECORD_NOT_ATTACHABLE: 'STAY_LINK_RECORD_NOT_ATTACHABLE',
  /** A merge into a record that has no entry in force: the entry is attached to it instead (details: `{ recordKind }`). */
  LINK_RECORD_HAS_NO_ACTIVE_ENTRY: 'STAY_LINK_RECORD_HAS_NO_ACTIVE_ENTRY',

  // ── Review of an entry (L7, BR-13) ──
  /** Only an ACTIVE entry is reviewed (details: `{ status }`; AC-40, BR-29). */
  REVIEW_ENTRY_ENDED: 'STAY_REVIEW_ENTRY_ENDED',
  /** The review date is after today (details: `{ field }`). */
  REVIEW_DATE_IN_FUTURE: 'STAY_REVIEW_DATE_IN_FUTURE',
  /** The review date is before the decision that opened the entry (details: `{ field, decisionDate }`). */
  REVIEW_DATE_BEFORE_DECISION: 'STAY_REVIEW_DATE_BEFORE_DECISION',
  /** The row to correct is not a review of this entry. */
  REVIEW_NOT_FOUND: 'STAY_REVIEW_NOT_FOUND',
  /** The row is already corrected, or is itself a correction: record a new review instead. */
  REVIEW_NOT_CORRECTABLE: 'STAY_REVIEW_NOT_CORRECTABLE',

  // ── Settings of the registers (AC-55, BR-08, BR-10, BR-13) ──
  /** A setting that is not a positive whole number (details: `{ field }`, the setting key). */
  SETTING_NOT_POSITIVE: 'STAY_SETTING_NOT_POSITIVE',
  /** A setting above the ceiling that keeps every date computable (details: `{ field, max }`). */
  SETTING_TOO_LARGE: 'STAY_SETTING_TOO_LARGE',
  /** The three alert thresholds do not strictly fall from green to red (details: one `{ field }` per threshold). */
  SETTING_THRESHOLDS_NOT_DECREASING: 'STAY_SETTING_THRESHOLDS_NOT_DECREASING',
} as const;

export type StayErrorCode = (typeof STAY_ERROR)[keyof typeof STAY_ERROR];

/**
 * The HTTP status each code travels with: 400 for an input that is wrong, 403 for what the person may not do, 404 for a record that is not there, 409 for a
 * state the request cannot be done in. Kept here, not at the throw sites, so a code means one thing whoever raises it.
 */
export const STAY_ERROR_STATUS: Record<StayErrorCode, 400 | 403 | 404 | 409> = {
  [STAY_ERROR.TRANSITION_NOT_ALLOWED]: 409,
  [STAY_ERROR.REGISTER_RECORD_KIND_INVALID]: 400,
  [STAY_ERROR.ARCHIVE_NOT_ENDED]: 409,
  [STAY_ERROR.ALREADY_ARCHIVED]: 409,
  [STAY_ERROR.NOT_ARCHIVED]: 409,
  [STAY_ERROR.DELETE_EVER_LINKED]: 409,
  [STAY_ERROR.DELETE_SOURCE_NOT_HAND_ENTERED]: 409,
  [STAY_ERROR.DELETE_NOT_ACTIVE]: 409,
  [STAY_ERROR.DELETE_WITH_DATA_ADMIN_ONLY]: 403,
  [STAY_ERROR.DELETE_CODE_MISMATCH]: 400,
  [STAY_ERROR.UNDO_NOTHING_TO_UNDO]: 409,
  [STAY_ERROR.UNDO_WINDOW_PASSED]: 409,
  [STAY_ERROR.UNDO_RECORD_MOVED_ON]: 409,
  [STAY_ERROR.UNDO_NEEDS_LEGAL_ACTION]: 409,
  [STAY_ERROR.UNMERGE_TARGET_CHANGED]: 409,
  [STAY_ERROR.RECONCILE_ADMIN_ONLY]: 403,
  [STAY_ERROR.RECORD_HAS_ACTIVE_ENTRY]: 409,
  [STAY_ERROR.RESTORE_TARGET_REQUIRED]: 400,
  [STAY_ERROR.RESTORE_TARGET_NOT_ALLOWED]: 400,
  [STAY_ERROR.RESTORE_DATE_BEFORE_DECISION]: 400,
  [STAY_ERROR.RESTORE_LIMITATION_EXPIRED]: 409,
  [STAY_ERROR.RESTORE_LIMITATION_UNREADABLE]: 403,
  [STAY_ERROR.RESTORE_RECORD_UNSUPPORTED]: 409,
  [STAY_ERROR.CASE_CREATE_STATUS_NOT_ALLOWED]: 400,
  [STAY_ERROR.REQUIRED_FIELD_MISSING]: 400,
  [STAY_ERROR.DATE_INVALID]: 400,
  [STAY_ERROR.DECISION_DATE_IN_FUTURE]: 400,
  [STAY_ERROR.DECISION_DATE_BEFORE_RECEIPT]: 400,
  [STAY_ERROR.OCCURRED_AFTER_RECEIPT]: 400,
  [STAY_ERROR.OCCURRED_IN_FUTURE]: 400,
  [STAY_ERROR.OCCURRED_AFTER_DETECTED]: 400,
  [STAY_ERROR.BIRTH_YEAR_OUT_OF_RANGE]: 400,
  [STAY_ERROR.DECISION_NUMBER_TOO_LONG]: 400,
  [STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN]: 400,
  [STAY_ERROR.RECORD_NOT_FOUND]: 404,
  [STAY_ERROR.RECORD_CHANGED]: 409,
  [STAY_ERROR.RECORD_ALREADY_IN_REGISTER]: 409,
  [STAY_ERROR.SUSPENSION_ALREADY_PENDING]: 409,
  [STAY_ERROR.RECORD_STATUS_NOT_ALLOWED]: 409,
  [STAY_ERROR.REQUEST_KEY_REUSED]: 409,
  [STAY_ERROR.RECORD_NOT_IN_REGISTER]: 409,
  [STAY_ERROR.RECORD_NOT_RECEIVED]: 409,
  [STAY_ERROR.DISCONTINUE_CASE_NOT_SUSPENDED]: 409,
  [STAY_ERROR.DISCONTINUE_GROUND_IS_EXPIRY]: 400,
  [STAY_ERROR.DISCONTINUE_DATE_BEFORE_SUSPENSION]: 400,
  [STAY_ERROR.EXPIRY_NOT_CONFIRMED]: 409,
  [STAY_ERROR.EXPIRY_FACTS_NOT_ACCEPTED]: 400,
  [STAY_ERROR.EXPIRY_NOT_REACHED]: 409,
  [STAY_ERROR.EXPIRY_LIMITATION_UNREADABLE]: 403,
  [STAY_ERROR.CASE_UNDER_GOVERNANCE]: 409,
  [STAY_ERROR.ENTRY_NOT_FOUND]: 404,
  [STAY_ERROR.ENTRY_CHANGED]: 409,
  [STAY_ERROR.ENTRY_REQUEST_KEY_REUSED]: 409,
  [STAY_ERROR.DUPLICATE_DECISION]: 409,
  [STAY_ERROR.CUSTODY_OUT_OF_REACH]: 400,
  [STAY_ERROR.UNIT_STOPPED]: 400,
  [STAY_ERROR.ENTRY_DELETE_HAS_LINKS]: 409,
  [STAY_ERROR.BULK_FORBIDDEN]: 403,
  [STAY_ERROR.BULK_ITEM_FAILED]: 409,
  [STAY_ERROR.LIMITATION_ENTRY_ENDED]: 409,
  [STAY_ERROR.ENTRY_RESTORED_NOTE_ONLY]: 409,
  [STAY_ERROR.DECISION_GOVERNED_BY_CASE]: 409,
  [STAY_ERROR.ACCUSED_ONLY_FOR_CASE]: 400,
  [STAY_ERROR.LINK_RECORD_NOT_ATTACHABLE]: 409,
  [STAY_ERROR.LINK_RECORD_HAS_NO_ACTIVE_ENTRY]: 409,
  [STAY_ERROR.REVIEW_ENTRY_ENDED]: 409,
  [STAY_ERROR.REVIEW_DATE_IN_FUTURE]: 400,
  [STAY_ERROR.REVIEW_DATE_BEFORE_DECISION]: 400,
  [STAY_ERROR.REVIEW_NOT_FOUND]: 404,
  [STAY_ERROR.REVIEW_NOT_CORRECTABLE]: 409,
  [STAY_ERROR.SETTING_NOT_POSITIVE]: 400,
  [STAY_ERROR.SETTING_TOO_LARGE]: 400,
  [STAY_ERROR.SETTING_THRESHOLDS_NOT_DECREASING]: 400,
};

/** Audit actions of the registers. WIRE FORMAT: the audit log is filtered by these. */
export const STAY_AUDIT = {
  ENTRY_CREATED: 'STAY_ENTRY_CREATED',
  ENTRY_RESTORED: 'STAY_ENTRY_RESTORED',
  /** The decision recording that the limitation has run out was written on a suspension entry (BR-12). */
  ENTRY_EXPIRY_RECORDED: 'STAY_ENTRY_EXPIRY_RECORDED',
  /** That record was taken off: the limitation moved to a day still running, or does not apply (BR-12). */
  ENTRY_EXPIRY_CLEARED: 'STAY_ENTRY_EXPIRY_CLEARED',
  /** A suspension entry ended "Chuyển đình chỉ" by the discontinuation of its case (BR-33). */
  ENTRY_MOVED_TO_DISCONTINUATION: 'STAY_ENTRY_MOVED_TO_DISCONTINUATION',
  ENTRY_UPDATED: 'STAY_ENTRY_UPDATED',
  ENTRY_DELETED: 'STAY_ENTRY_DELETED',
  /** An entry deleted with its data by the administrator (BR-19): who, the code, the counts that went; never a value. */
  ENTRY_DELETED_WITH_DATA: 'STAY_ENTRY_DELETED_WITH_DATA',
  /** An ended entry hidden in the archive, and taken out of it (BR-19): who, which entry; never a value. */
  ENTRY_ARCHIVED: 'STAY_ENTRY_ARCHIVED',
  ENTRY_UNARCHIVED: 'STAY_ENTRY_UNARCHIVED',
  /** A restoration or a recorded expiry taken back, and a merge undone (BR-16, BR-35): who, which entry; never a value. */
  ENTRY_RESTORE_UNDONE: 'STAY_ENTRY_RESTORE_UNDONE',
  ENTRY_EXPIRY_UNDONE: 'STAY_ENTRY_EXPIRY_UNDONE',
  ENTRY_UNMERGED: 'STAY_ENTRY_UNMERGED',
  /** An entry closed by an administrator because it no longer matches its record (BR-36): who, which entry; never a value. */
  ENTRY_RECONCILED: 'STAY_ENTRY_RECONCILED',
  /** An entry attached to its record, and one merged into the entry of the record (BR-16, BR-24): who, which; never a value. */
  ENTRY_ATTACHED: 'STAY_ENTRY_ATTACHED',
  ENTRY_MERGED: 'STAY_ENTRY_MERGED',
  /** "Tạo hồ sơ mới" (BR-17): the record made for an entry that had none (the incident or the case, never its content). */
  RECORD_CREATED_FROM_ENTRY: 'STAY_RECORD_CREATED_FROM_ENTRY',
  /** A date set by hand, "Không áp dụng thời hiệu" or "Tính lại theo quy tắc" (BR-09). */
  ENTRY_LIMITATION_ADJUSTED: 'STAY_ENTRY_LIMITATION_ADJUSTED',
  ENTRY_REVIEWED: 'STAY_ENTRY_REVIEWED',
  ENTRY_REVIEW_CORRECTED: 'STAY_ENTRY_REVIEW_CORRECTED',
  /** An Excel export of the list ("Danh sách", "Đầy đủ" or "Theo mẫu sổ"): who, when, register, number of rows; never a value (BR-24). */
  ENTRIES_EXPORTED: 'STAY_ENTRIES_EXPORTED',
  /** The entries of an Excel import written in one transaction (BR-14, BR-24): who, when, file, the three numbers. */
  IMPORT_CONFIRMED: 'STAY_IMPORT_CONFIRMED',
  /** The load of the register from the records already in Tạm đình chỉ / Đình chỉ (BR-28): who, the counts; never a value. */
  BACKFILL_RUN: 'STAY_BACKFILL_RUN',
  /** A load undone by batch (BR-28): who, how many entries removed and how many kept. */
  BACKFILL_UNDONE: 'STAY_BACKFILL_UNDONE',
} as const;

/** Kinds of a row of an entry's history (`StayEntryChange.kind`). WIRE FORMAT: the History tab translates them. */
export const STAY_CHANGE_KIND = {
  CREATE: 'CREATE',
  RESTORE: 'RESTORE',
  /** The expiry of the limitation recorded; the entry stays as it is (`oldValue` / `newValue`: the recorded cells). */
  CONFIRM_EXPIRY: 'CONFIRM_EXPIRY',
  /** That record taken off because the limitation moved (`oldValue` keeps the decision that no longer holds). */
  CLEAR_EXPIRY: 'CLEAR_EXPIRY',
  /**
   * The expiry recognised by the register, which ended the entry (`EXPIRED`, or `MOVED_TO_DISCONTINUATION` for a case
   * entry with no record): `newValue` holds the status, the recorded cells and the status of the record.
   */
  RECORD_EXPIRY: 'RECORD_EXPIRY',
  /** The entry ended "Chuyển đình chỉ" (`newValue`: the status, and the id and code of the entry that continues it). */
  MOVE_TO_DISCONTINUATION: 'MOVE_TO_DISCONTINUATION',
  /** The entry hidden in the archive, and taken out of it (`newValue`: the status it has). */
  ARCHIVE: 'ARCHIVE',
  UNARCHIVE: 'UNARCHIVE',
  /** A restoration or a recorded expiry taken back (`reason` holds the reason; `newValue`: the status the entry has again). */
  UNDO_RESTORE: 'UNDO_RESTORE',
  UNDO_EXPIRY: 'UNDO_EXPIRY',
  /** The merge undone, on both entries (`newValue`: the role, the other entry, the cells put back, the accused removed). */
  UNMERGE: 'UNMERGE',
  /** The entry closed by reconciliation (`reason` holds the reason). */
  RECONCILE: 'RECONCILE',
  /** The entry attached to a record (`newValue`: the record, the status before, the limitation the record held). */
  ATTACH: 'ATTACH',
  /** The merge, on both entries (`newValue`: the role, the other entry, the cells filled, the accused copied). */
  MERGE: 'MERGE',
  /** One cell changed by an edit (`field`, `oldValue`, `newValue`). */
  UPDATE: 'UPDATE',
  /** An accused the Excel import added to an entry it updated (`newValue`: the name, the year and the batch). */
  ACCUSED_ADDED_BY_IMPORT: 'ACCUSED_ADDED_BY_IMPORT',
  /** The list of accused saved from the form (`oldValue` / `newValue`: counts only, never a name; AC-19). */
  ACCUSED_UPDATED: 'ACCUSED_UPDATED',
  /** A review row added (`newValue`: its id, day and period). */
  REVIEW: 'REVIEW',
  /** A row that strikes a review through (`newValue`: its id and the id of the row corrected). */
  REVIEW_CORRECTION: 'REVIEW_CORRECTION',
} as const;
