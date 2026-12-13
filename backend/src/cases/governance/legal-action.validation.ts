import { BadRequestException, ConflictException } from '@nestjs/common';
import { CaseInvestigationPhase, CaseStatus } from '@prisma/client';
import {
  ACTION_NOT_IN_PUBLISHED_RULE,
  CASE_ACTION_CATALOG,
  STAY_REGISTER_EFFECTS,
  type StayRegisterEffect,
} from './legal-action.catalog';
import {
  assertCaseSuspended,
  assertGroundOtherThanExpiry,
} from '../../stay-register/stay-entry.rules';
import {
  nonblank,
  object,
  registerGroup,
  validateDecision,
  type RegisterGroup,
} from './legal-workflow.validation';
/** The rule version of a request does not take its action (AC-113): refused with a code the screens have words for. */
export function actionNotInPublishedRule(
  actionCode: string,
): BadRequestException {
  return new BadRequestException({
    code: ACTION_NOT_IN_PUBLISHED_RULE,
    message: 'Action absent from published rule',
    details: [{ actionCode }],
  });
}
/** What an action, once executed, does to the case and to the stay registers. */
export interface LegalActionPlan {
  status: CaseStatus;
  investigationPhase: CaseInvestigationPhase | null;
  decision: ReturnType<typeof validateDecision>;
  resultType: string;
  expirationEvaluation?: string;
  /** The register command of the execution; `null` when the action does not touch the registers. */
  stayRegister: StayRegisterEffect | null;
  /** The register group of an action that opens an entry; `null` when not sent or not read. */
  register: RegisterGroup | null;
}
export function planLegalAction(
  code: string,
  record: { status: string; investigationPhase: string | null },
  raw: unknown,
): LegalActionPlan {
  const payload = object(raw),
    decision = validateDecision(payload.decision),
    action = CASE_ACTION_CATALOG.find((a) => a.code === code);
  if (action) {
    // Before the general mismatch: this one is refused with words of its own (AC-112).
    if (code === 'DISCONTINUE_SUSPENDED') assertCaseSuspended(record.status);
    if (
      record.status !== action.source.status ||
      record.investigationPhase !== action.source.phase
    )
      throw new ConflictException('Action source state/phase mismatch');
    if (
      action.source.expirationEvaluation &&
      payload.expirationEvaluation !== action.source.expirationEvaluation
    )
      throw new BadRequestException('Verified expiration evaluation required');
    if (action.resultType === 'TRANSFER')
      nonblank(payload.destinationAgency, 'External destination agency');
    if (action.resultType === 'MERGE')
      nonblank(payload.targetCaseId, 'Merge target');
    if (
      action.resultType === 'EVALUATION' &&
      payload.expirationEvaluation !== 'EXPIRED_VERIFIED'
    )
      throw new BadRequestException('Verified evaluation facts required');
    const stayRegister = STAY_REGISTER_EFFECTS[code] ?? null;
    // Only an action that opens an entry (a move opens one too) reads the register group (AC-27); any other plans as
    // it always did.
    const register =
      stayRegister?.command === 'OPEN' ||
      stayRegister?.command === 'MOVE_TO_DISCONTINUATION'
        ? registerGroup(payload.register)
        : null;
    if (code === 'DISCONTINUE_SUSPENDED')
      assertGroundOtherThanExpiry({
        legalBasis: decision.legalBasis,
        reasonCodes: register?.reasonCodes ?? null,
      });
    return {
      status: action.target.status as CaseStatus,
      investigationPhase: action.target.phase as CaseInvestigationPhase | null,
      decision,
      resultType: action.resultType,
      expirationEvaluation: action.target.expirationEvaluation,
      stayRegister,
      register,
    };
  }
  if (code === 'VERIFY_PHASE') {
    if (
      record.status !== 'DANG_DIEU_TRA' ||
      record.investigationPhase !== null ||
      !Object.values(CaseInvestigationPhase).includes(
        payload.verifiedPhase as CaseInvestigationPhase,
      )
    )
      throw new ConflictException(
        'Explicit unknown-phase verification required',
      );
    return {
      status: record.status as CaseStatus,
      investigationPhase: payload.verifiedPhase as CaseInvestigationPhase,
      decision,
      resultType: 'VERIFICATION',
      stayRegister: null,
      register: null,
    };
  }
  if (
    ![
      'SPLIT_CASE',
      'CORRECT_DECISION',
      'LINK_RELATED',
      'LINK_SOURCE',
      'CLASSIFY_SENSITIVITY',
    ].includes(code)
  )
    throw new BadRequestException('Unknown action code');
  if (code === 'SPLIT_CASE') object(payload.newCase);
  if (code === 'CORRECT_DECISION')
    nonblank(payload.correctedDecisionId, 'Original decision');
  if (code === 'LINK_RELATED') nonblank(payload.targetCaseId, 'Related target');
  if (code === 'LINK_SOURCE') {
    if (!['INCIDENT', 'PETITION'].includes(String(payload.sourceType)))
      throw new BadRequestException('Explicit source type required');
    nonblank(payload.sourceId, 'Source identity');
  }
  if (code === 'CLASSIFY_SENSITIVITY') {
    if (
      payload.sensitivity !== 'NORMAL' &&
      payload.sensitivity !== 'RESTRICTED'
    )
      throw new BadRequestException('Known sensitivity required');
    nonblank(payload.reason, 'Classification reason');
    nonblank(payload.inspectionPurpose, 'Classification purpose');
  }
  return {
    status: record.status as CaseStatus,
    investigationPhase:
      record.investigationPhase as CaseInvestigationPhase | null,
    decision,
    resultType: code,
    stayRegister: null,
    register: null,
  };
}
