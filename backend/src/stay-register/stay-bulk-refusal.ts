import { ForbiddenException, HttpException, type Logger } from '@nestjs/common';
import { StayRuleError } from './stay-errors';
import { STAY_ERROR } from './stay-register.codes';

/**
 * One row a bulk command did not do, told by the CODE of the reason (never the text of an exception) and what it concerns;
 * the screen turns the code into a sentence. The one place for every bulk command, so that a row is refused in the same
 * words whichever command it was sent with.
 */
export interface BulkRefusal {
  id: string;
  code: string;
  details: Record<string, unknown>[];
}

/** The one place the lack of a right is raised, for a row. */
export function bulkForbidden(): HttpException {
  return new StayRuleError(STAY_ERROR.BULK_FORBIDDEN);
}

/** The body of a refusal that carries the code of a rule of the register (`StayRuleError`), and what it concerns. */
function ruleOf(
  error: unknown,
): { code: string; details: Record<string, unknown>[] } | null {
  if (!(error instanceof HttpException)) return null;
  const body = error.getResponse();
  if (typeof body !== 'object' || body === null) return null;
  const { code, details } = body as { code?: unknown; details?: unknown };
  return typeof code === 'string' && code.startsWith('STAY_')
    ? {
        code,
        details: Array.isArray(details)
          ? (details as Record<string, unknown>[])
          : [],
      }
    : null;
}

/** The reason a row was not done: a rule's own code, the lack of a right, or (logged, never sent) an unexpected failure. */
export function bulkRefusalOf(
  id: string,
  error: unknown,
  logger: Logger,
): BulkRefusal {
  const rule = ruleOf(error);
  if (rule) return { id, ...rule };
  // A command refusing the person by itself (a cell the case policy hides, a scope): the same word as the door's.
  if (error instanceof ForbiddenException)
    return {
      id,
      code: (bulkForbidden().getResponse() as { code: string }).code,
      details: [],
    };
  logger.error(
    `Bulk row failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  return {
    id,
    code: new StayRuleError(STAY_ERROR.BULK_ITEM_FAILED).code,
    details: [],
  };
}
