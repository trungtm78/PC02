import { CaseStatus } from '@prisma/client';
import { StayRuleError } from './stay-errors';
import { STAY_ERROR } from './stay-register.codes';

/**
 * BR-40, AC-114: `POST /cases` creates a case in no status of the suspension or discontinuance phase. Such a case would
 * have no decision, no reason and no register entry, and nothing to bring them back. The register's own path for "create
 * a new record" (BR-17) is the one exception and never passes through the request body.
 */
export function assertCaseCreatedOutsideStay(
  status: CaseStatus | null | undefined,
): void {
  if (status === CaseStatus.TAM_DINH_CHI || status === CaseStatus.DINH_CHI)
    throw new StayRuleError(STAY_ERROR.CASE_CREATE_STATUS_NOT_ALLOWED, {
      status,
    });
}
