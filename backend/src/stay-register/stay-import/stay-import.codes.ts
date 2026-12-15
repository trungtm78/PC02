/**
 * Codes of the Excel import of the stay registers (SPEC L4, AC-57 to AC-59, AC-64). WIRE FORMAT: the server sends the
 * code and the import dialog translates it (`frontend/src/locales/stayRegister.vi.ts`, `importErrors`); never rename a
 * code without the screen. The codes of an unreadable cell are `CELL_PARSE_ERROR` of `cell-parsers.ts`, and a row that
 * breaks a rule of the register carries the `STAY_ERROR` code of that rule: neither is repeated here.
 */

/** Why a whole file is refused (thrown, before any row is read): the person picks another file. */
export const STAY_IMPORT_ERROR = {
  /** Not an .xlsx workbook: another extension (.xls, .csv, .xlsm), or bytes that are not one (a renamed .csv). */
  FILE_NOT_XLSX: 'STAY_IMPORT_FILE_NOT_XLSX',
  /** Larger than the import takes (details: `{ maxBytes }`). */
  FILE_TOO_LARGE: 'STAY_IMPORT_FILE_TOO_LARGE',
  /** The workbook holds macros (VBA or Excel 4 macro sheets). */
  FILE_HAS_MACRO: 'STAY_IMPORT_FILE_HAS_MACRO',
  /** The workbook links outside itself: a formula on another workbook, or an external data connection. */
  FILE_HAS_EXTERNAL_LINK: 'STAY_IMPORT_FILE_HAS_EXTERNAL_LINK',
  /** The bytes are a damaged workbook, or one the reader could not open in time. */
  FILE_UNREADABLE: 'STAY_IMPORT_FILE_UNREADABLE',
  /** No sheet of the template, or not the one chosen (details: `{ expected }`, the names of the template's sheets). */
  SHEET_NOT_FOUND: 'STAY_IMPORT_SHEET_NOT_FOUND',
  /** The sheet is of a register the person may not import into (details: `{ register }`). */
  SHEET_NOT_PERMITTED: 'STAY_IMPORT_SHEET_NOT_PERMITTED',
  /**
   * The import was opened for one register and the sheet is of the other (details: `{ register, expected }`, the
   * names of the sheets of that register): the discontinuation register takes cases only (AC-94).
   */
  SHEET_OF_OTHER_REGISTER: 'STAY_IMPORT_SHEET_OF_OTHER_REGISTER',
  /** Header cells that are not the template's (details: one `{ address, expected, found }` per cell). */
  HEADER_MISMATCH: 'STAY_IMPORT_HEADER_MISMATCH',
  /** More data rows than one import takes (details: `{ maxRows, rows }`). */
  TOO_MANY_ROWS: 'STAY_IMPORT_TOO_MANY_ROWS',
  /** The sheet has its headers and no data row. */
  NO_ROWS: 'STAY_IMPORT_NO_ROWS',
  /** The rows read hold more text than one preview keeps (details: `{ maxCharacters }`): split the file. */
  FILE_CONTENT_TOO_LARGE: 'STAY_IMPORT_FILE_CONTENT_TOO_LARGE',

  // ── The confirmation (SPEC L4 step 3; BR-14; AC-60, AC-62, AC-63) ──
  /** No preview of that token (it never existed, or was removed). */
  PREVIEW_NOT_FOUND: 'STAY_IMPORT_PREVIEW_NOT_FOUND',
  /** The preview was made by another person: only its creator confirms it. */
  PREVIEW_OTHER_USER: 'STAY_IMPORT_PREVIEW_OTHER_USER',
  /** The preview was confirmed already (a second confirmation, or the loser of two at once). */
  PREVIEW_USED: 'STAY_IMPORT_PREVIEW_USED',
  /** The preview is older than 30 minutes: the file must be sent again. */
  PREVIEW_EXPIRED: 'STAY_IMPORT_PREVIEW_EXPIRED',
  /** A row has a blocking finding (details: `{ rows }`, the numbers of the blocked rows). */
  CONFIRM_BLOCKED: 'STAY_IMPORT_CONFIRM_BLOCKED',
  /** A row the register has already was given no choice (details: `{ rows }`). */
  CHOICE_MISSING: 'STAY_IMPORT_CHOICE_MISSING',
  /** A choice the row does not offer, or for a row that has none (details: `{ rowNumber, choice }`). */
  CHOICE_NOT_OFFERED: 'STAY_IMPORT_CHOICE_NOT_OFFERED',
  /** "Cập nhật" chosen by a person who may not edit entries of the register. */
  UPDATE_NOT_PERMITTED: 'STAY_IMPORT_UPDATE_NOT_PERMITTED',
  /** The register refused one row when it was written; nothing was written (details: `{ rowNumber, code, details }`). */
  ROW_REFUSED: 'STAY_IMPORT_ROW_REFUSED',
  /** The file sent for the error file is not the one the preview was made from (its hash differs). */
  PREVIEW_FILE_DIFFERS: 'STAY_IMPORT_PREVIEW_FILE_DIFFERS',
  /** More previews in a minute than one person may ask for (AC-100). */
  PREVIEW_RATE_LIMITED: 'STAY_IMPORT_PREVIEW_RATE_LIMITED',
} as const;

export type StayImportErrorCode =
  (typeof STAY_IMPORT_ERROR)[keyof typeof STAY_IMPORT_ERROR];

/** The HTTP status each file refusal travels with. */
export const STAY_IMPORT_ERROR_STATUS: Record<
  StayImportErrorCode,
  400 | 403 | 404 | 409 | 429
> = {
  [STAY_IMPORT_ERROR.FILE_NOT_XLSX]: 400,
  [STAY_IMPORT_ERROR.FILE_TOO_LARGE]: 400,
  [STAY_IMPORT_ERROR.FILE_HAS_MACRO]: 400,
  [STAY_IMPORT_ERROR.FILE_HAS_EXTERNAL_LINK]: 400,
  [STAY_IMPORT_ERROR.FILE_UNREADABLE]: 400,
  [STAY_IMPORT_ERROR.SHEET_NOT_FOUND]: 400,
  [STAY_IMPORT_ERROR.SHEET_NOT_PERMITTED]: 403,
  [STAY_IMPORT_ERROR.SHEET_OF_OTHER_REGISTER]: 400,
  [STAY_IMPORT_ERROR.HEADER_MISMATCH]: 400,
  [STAY_IMPORT_ERROR.TOO_MANY_ROWS]: 400,
  [STAY_IMPORT_ERROR.NO_ROWS]: 400,
  [STAY_IMPORT_ERROR.FILE_CONTENT_TOO_LARGE]: 400,
  [STAY_IMPORT_ERROR.PREVIEW_NOT_FOUND]: 404,
  [STAY_IMPORT_ERROR.PREVIEW_OTHER_USER]: 403,
  [STAY_IMPORT_ERROR.PREVIEW_USED]: 409,
  [STAY_IMPORT_ERROR.PREVIEW_EXPIRED]: 409,
  [STAY_IMPORT_ERROR.CONFIRM_BLOCKED]: 400,
  [STAY_IMPORT_ERROR.CHOICE_MISSING]: 400,
  [STAY_IMPORT_ERROR.CHOICE_NOT_OFFERED]: 400,
  [STAY_IMPORT_ERROR.UPDATE_NOT_PERMITTED]: 403,
  [STAY_IMPORT_ERROR.ROW_REFUSED]: 409,
  [STAY_IMPORT_ERROR.PREVIEW_FILE_DIFFERS]: 400,
  [STAY_IMPORT_ERROR.PREVIEW_RATE_LIMITED]: 429,
};

/**
 * What the preview says about one row (returned, never thrown). Each finding names the column and the cell, so the
 * screen can say where and what to do. Blocking findings keep the whole file from being confirmed (AC-59, AC-60);
 * warnings do not.
 */
export const STAY_IMPORT_ISSUE = {
  // ── Blocking ──
  /** A required cell is empty. */
  REQUIRED_CELL_EMPTY: 'STAY_IMPORT_REQUIRED_CELL_EMPTY',
  /** "Phân loại" is none of the four levels, abbreviated or written out (details: `received`). */
  SEVERITY_UNKNOWN: 'STAY_IMPORT_SEVERITY_UNKNOWN',
  /** The article is not one of the crime catalogue (details: `received`). */
  CRIME_UNKNOWN: 'STAY_IMPORT_CRIME_UNKNOWN',
  /** The custody unit names no active team (details: `received`). */
  TEAM_UNKNOWN: 'STAY_IMPORT_TEAM_UNKNOWN',
  /** The custody unit is a team outside the person's reach of writing (BR-37; details: `received`, `teamName`). */
  TEAM_OUT_OF_REACH: 'STAY_IMPORT_TEAM_OUT_OF_REACH',
  /** The officer's name is the name of several accounts (E-03; details: `accounts`). */
  OFFICER_AMBIGUOUS: 'STAY_IMPORT_OFFICER_AMBIGUOUS',
  /** The year of birth is not a whole number (details: `received`). */
  YEAR_UNREADABLE: 'STAY_IMPORT_YEAR_UNREADABLE',
  /** The cell holds more characters than the field takes (details: `maxLength`, the start of the cell in `received`). */
  CELL_TOO_LONG: 'STAY_IMPORT_CELL_TOO_LONG',
  /** Another row of the file is the same decision (BR-15; details: `otherRow`). */
  DUPLICATE_IN_FILE: 'STAY_IMPORT_DUPLICATE_IN_FILE',

  // ── Warnings ──
  /** No decision number: the entry is flagged "Thiếu QĐ" (BR-15, BR-27). */
  DECISION_NUMBER_MISSING: 'STAY_IMPORT_DECISION_NUMBER_MISSING',
  /** The officer's name matches no account: kept as text, the entry is flagged "Chưa gán cán bộ" (BR-37, G-06). */
  OFFICER_UNMATCHED: 'STAY_IMPORT_OFFICER_UNMATCHED',
  /** The limitation date of the file is not the one the register computes (AC-58; details: `inFile`, `computed`). */
  LIMITATION_DIFFERS: 'STAY_IMPORT_LIMITATION_DIFFERS',
  /** The limitation cell of the file could not be read: it is not used (details: `received`). */
  LIMITATION_UNREADABLE: 'STAY_IMPORT_LIMITATION_UNREADABLE',
  /** A date written with a two-digit year: the century was chosen (details: `received`, `readAs`). */
  TWO_DIGIT_YEAR: 'STAY_IMPORT_TWO_DIGIT_YEAR',
  /** A "Tình trạng hồ sơ" or "Kết quả giải quyết" that is not in its catalogue: the cell is left empty. */
  DIRECTORY_VALUE_UNMATCHED: 'STAY_IMPORT_DIRECTORY_VALUE_UNMATCHED',
  /** A row joining a record writes something else than its first row, which is kept (AC-66; details: `otherRow`). */
  MERGED_CELL_DIFFERS: 'STAY_IMPORT_MERGED_CELL_DIFFERS',
  /** The limitation computed for the row has already run out. */
  LIMITATION_RAN_OUT: 'STAY_IMPORT_LIMITATION_RAN_OUT',
} as const;

export type StayImportIssueCode =
  (typeof STAY_IMPORT_ISSUE)[keyof typeof STAY_IMPORT_ISSUE];

/**
 * What the register already has of a row's decision (BR-15, AC-61). WIRE FORMAT. `OUT_OF_REACH`: an entry the person
 * may not read, of which nothing else is said.
 */
export const STAY_IMPORT_DUPLICATE = {
  ACTIVE: 'ACTIVE',
  ENDED: 'ENDED',
  OUT_OF_REACH: 'OUT_OF_REACH',
} as const;

/** What the person chooses for a row the register has already: the confirmation sends it. WIRE FORMAT. */
export const STAY_IMPORT_CHOICE = {
  SKIP: 'SKIP',
  UPDATE: 'UPDATE',
  CREATE: 'CREATE',
} as const;

export type StayImportChoice =
  (typeof STAY_IMPORT_CHOICE)[keyof typeof STAY_IMPORT_CHOICE];

/** The most characters of an entry's content a duplicate is shown with. */
export const STAY_IMPORT_DUPLICATE_CONTENT_MAX = 200;

/** SPEC NF-02, AC-64: the largest file and the most data rows one import takes. */
export const STAY_IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const STAY_IMPORT_MAX_ROWS = 5000;
/**
 * The most characters the rows of one preview may hold, as stored (JSON). Far above a real register (5,000 rows of a
 * few hundred characters), far below what the database and the server's strings can carry.
 */
export const STAY_IMPORT_MAX_PREVIEW_CHARACTERS = 32 * 1024 * 1024;
/** The longest cell a matched value (a team, an officer, a severity, a date) may be read from. */
export const STAY_IMPORT_LOOKUP_CELL_MAX = 500;
/** BR-14: how long a preview waits for its confirmation. */
export const STAY_IMPORT_PREVIEW_TTL_MS = 30 * 60 * 1000;
