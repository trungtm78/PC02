import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Error codes of the processing results of a petition. WIRE FORMAT: the screen translates them
 * (`frontend/src/locales/petitionResults.vi.ts`); never rename one without changing the screen in the same change.
 */
export const PETITION_RESULT_ERROR = {
  EMPTY: 'PETITION_RESULT_EMPTY',
  TOO_LONG: 'PETITION_RESULT_TOO_LONG',
  /** The person neither edits the petition nor holds the right to report on it (SPEC BR-07). */
  FORBIDDEN: 'PETITION_RESULT_FORBIDDEN',
  PETITION_NOT_FOUND: 'PETITION_NOT_FOUND',
  /** The form was saved with the result blanked: a mistake is followed by a new entry, never emptied (BR-11). */
  CANNOT_BE_CLEARED: 'PETITION_RESULT_CANNOT_BE_CLEARED',
} as const;
export type PetitionResultErrorCode =
  (typeof PETITION_RESULT_ERROR)[keyof typeof PETITION_RESULT_ERROR];

const STATUS: Record<PetitionResultErrorCode, HttpStatus> = {
  PETITION_RESULT_EMPTY: HttpStatus.BAD_REQUEST,
  PETITION_RESULT_TOO_LONG: HttpStatus.BAD_REQUEST,
  PETITION_RESULT_FORBIDDEN: HttpStatus.FORBIDDEN,
  PETITION_NOT_FOUND: HttpStatus.NOT_FOUND,
  PETITION_RESULT_CANNOT_BE_CLEARED: HttpStatus.BAD_REQUEST,
};

export class PetitionResultError extends HttpException {
  constructor(readonly code: PetitionResultErrorCode) {
    super({ code, message: code }, STATUS[code]);
  }
}

/** Audit actions. The text of a result is never in the audit log (BR-23). WIRE FORMAT. */
export const PETITION_RESULT_AUDIT = {
  ADDED: 'PETITION_RESULT_ADDED',
} as const;

/** Longest result somebody may enter (BR-09). Results from before the history, or from the old system, may be longer. */
export const PETITION_RESULT_MAX_LENGTH = 5000;
export const PETITION_RESULT_PAGE = 20;
export const PETITION_RESULT_PAGE_MAX = 100;
