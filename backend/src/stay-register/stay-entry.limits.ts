/**
 * The longest text each written cell of a register entry holds. ONE declaration: the form's DTO
 * (`dto/create-stay-entry.dto.ts`) and the Excel import (`stay-import/stay-import.row.ts`) both read it, so a file the
 * preview passes is never refused by the length rules of a save.
 *
 * The 50-character limit of the decision number is a rule of the register (AC-79, `DECISION_NUMBER_MAX_LENGTH`),
 * answered with its own code; the 200 here is the wire limit above it.
 */
export const STAY_ENTRY_TEXT_MAX = {
  crimeAbbreviation: 200,
  content: 20000,
  assignmentDecisionNumber: 200,
  prosecutionDecisionNumber: 200,
  decisionNumber: 200,
  legalBasisClause: 500,
  legalBasisContent: 5000,
  note: 5000,
  /** The officer's name as written, when it matches no account (BR-37). */
  custodyOfficerName: 200,
} as const;

/** The most accused one entry lists (a file of dozens of accused is already unusual). */
export const STAY_ACCUSED_MAX = 50;

/** The same for the cells of an accused. */
export const STAY_ACCUSED_TEXT_MAX = {
  fullName: 200,
  prosecutionDecisionNumber: 200,
  stayDecisionNumber: 200,
} as const;
