/**
 * A case is never born suspended or discontinued: those two statuses come only from a decision recorded in the
 * register, and POST /cases refuses them (STAY_CASE_CREATE_STATUS_NOT_ALLOWED). The create form therefore does not
 * offer them; the edit form keeps the full list so a case already in one of those statuses still displays it.
 */
import { CaseStatus } from '@/shared/enums/generated';
import { STATUS_OPTIONS } from './constants';

export const STATUSES_NOT_ALLOWED_ON_CREATE: readonly string[] = [CaseStatus.TAM_DINH_CHI, CaseStatus.DINH_CHI];

export function isStatusAllowedOnCreate(status: string | undefined | null): boolean {
  return !status || !STATUSES_NOT_ALLOWED_ON_CREATE.includes(status);
}

/** The status choices of the form: all of them when editing, without the two stay statuses when creating. */
export function statusOptionsFor(isCreateMode: boolean): typeof STATUS_OPTIONS {
  return isCreateMode ? STATUS_OPTIONS.filter((option) => isStatusAllowedOnCreate(option.value)) : STATUS_OPTIONS;
}
