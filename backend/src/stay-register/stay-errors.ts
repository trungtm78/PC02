import { HttpException } from '@nestjs/common';
import { STAY_ERROR_STATUS, type StayErrorCode } from './stay-register.codes';

/**
 * A rule of the stay registers broken: a stable code the screen translates, and in `details` (the slot the global error
 * filter forwards; an array, anything else is dropped at the HTTP boundary) what it concerns, field by field. It is the
 * HTTP exception itself, so a rule thrown deep in a transaction reaches the client unchanged.
 *
 * `new StayRuleError(STAY_ERROR.X, …)` is the one throw site of a code: `stay-errors.spec.ts` fails when a code has
 * two, or none.
 */
export class StayRuleError extends HttpException {
  constructor(
    readonly code: StayErrorCode,
    ...details: Record<string, unknown>[]
  ) {
    super({ code, details }, STAY_ERROR_STATUS[code]);
    // Without this the message is the generic "Http Exception"; the code is what a log or a failed test should show.
    this.message = code;
  }
}
