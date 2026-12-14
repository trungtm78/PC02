import { CaseStatus } from '@prisma/client';
import { STAY_ERROR } from './stay-register.codes';
import { StayRuleError } from './stay-errors';
import { assertCaseCreatedOutsideStay } from './stay-case-creation.rules';

describe('POST /cases takes no status of the suspension or discontinuance phase (BR-40, AC-114)', () => {
  it.each([CaseStatus.TAM_DINH_CHI, CaseStatus.DINH_CHI])(
    'refuses %s with a code that names it',
    (status) => {
      let thrown: unknown;
      try {
        assertCaseCreatedOutsideStay(status);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(StayRuleError);
      expect((thrown as StayRuleError).code).toBe(
        STAY_ERROR.CASE_CREATE_STATUS_NOT_ALLOWED,
      );
      expect((thrown as StayRuleError).getResponse()).toEqual({
        code: STAY_ERROR.CASE_CREATE_STATUS_NOT_ALLOWED,
        details: [{ status }],
      });
    },
  );

  it.each(
    Object.values(CaseStatus).filter(
      (s) => s !== CaseStatus.TAM_DINH_CHI && s !== CaseStatus.DINH_CHI,
    ),
  )('leaves every other status alone (%s)', (status) => {
    expect(() => assertCaseCreatedOutsideStay(status)).not.toThrow();
  });

  it('takes an absent status: the case starts at its default', () => {
    expect(() => assertCaseCreatedOutsideStay(undefined)).not.toThrow();
    expect(() => assertCaseCreatedOutsideStay(null)).not.toThrow();
  });
});
