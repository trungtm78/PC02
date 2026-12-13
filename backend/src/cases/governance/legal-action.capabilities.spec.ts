import { LegalWorkflowService } from './legal-workflow.service';
describe('CG04 server-returned legal readiness', () => {
  const record = {
    id: 'case',
    status: 'DANG_DIEU_TRA',
    investigationPhase: null,
    intakeStage: null,
    fieldDefinitionVersionId: null,
  };
  function fixture() {
    const db = {
      featureFlag: {
        findUnique: jest.fn().mockResolvedValue({ enabled: true }),
      },
      caseHandoff: { findFirst: jest.fn().mockResolvedValue(null) },
      caseRuleVersion: { findMany: jest.fn().mockResolvedValue([]) },
      caseDecision: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const core = {
      assertCaseReadable: jest.fn().mockResolvedValue(record),
      assertCaseWritable: jest.fn().mockResolvedValue(record),
      hasCapability: jest.fn().mockResolvedValue(true),
    };
    return {
      service: new LegalWorkflowService(db as never, core as never),
      db,
      core,
    };
  }
  it('reports missing published rule and explicit phase verification rather than guessed readiness', async () => {
    const { service } = fixture();
    const result = await service.actionCapabilities('case', {
      actorId: 'operator',
    });
    const initial = result.data.actions.find(
      (a) => a.code === 'CONCLUDE_INITIAL',
    );
    expect(initial).toMatchObject({ allowed: false, ready: false });
    expect(initial?.reasons).toContain('PHASE_VERIFICATION_REQUIRED');
    expect(initial?.reasons).toContain('PUBLISHED_RULE_REQUIRED');
    expect(initial?.requiredFields).toContain('decision.effectiveDate');
  });
  it('flag OFF and pending intake independently block initiating commands', async () => {
    const { service, db } = fixture();
    db.featureFlag.findUnique.mockResolvedValue({ enabled: false });
    db.caseHandoff.findFirst.mockResolvedValue({ id: 'pending' } as never);
    const result = await service.actionCapabilities('case', {
      actorId: 'operator',
    });
    expect(
      result.data.actions.every(
        (a) =>
          a.reasons.includes('GOVERNANCE_DISABLED') &&
          a.reasons.includes('PENDING_HANDOFF'),
      ),
    ).toBe(true);
  });
  it('technical scope never supplies missing explicit operate authority', async () => {
    const { service, core } = fixture();
    core.hasCapability.mockResolvedValue(false);
    const result = await service.actionCapabilities('case', {
      actorId: 'admin',
    });
    expect(
      result.data.actions.every((a) =>
        a.reasons.includes('OPERATE_AUTHORITY_REQUIRED'),
      ),
    ).toBe(true);
  });
});

/**
 * AC-113, BR-42: `RESTORE_DISCONTINUED` and `DISCONTINUE_SUSPENDED` run only under a published rule version that names
 * them. Until one is published, each says so in its own words: a reason in `capabilities`, a code at the API.
 */
describe('the two actions that wait for a published rule version', () => {
  const CODE = 'ACTION_NOT_IN_PUBLISHED_RULE';
  const GATED = ['RESTORE_DISCONTINUED', 'DISCONTINUE_SUSPENDED'];
  const rule = (codes: string[], status = 'PUBLISHED') => ({
    id: 'rule',
    status,
    sourceVerified: status === 'PUBLISHED',
    revision: 1,
    approvedRevision: 1,
    contentHash: 'hash',
    approvedHash: 'hash',
    authorId: 'author',
    reviewedById: 'reviewer',
    definition: { actions: codes.map((code) => ({ code })) },
  });

  function fixture(published: unknown[], named: unknown = null) {
    const record = {
      id: 'case',
      status: 'TAM_DINH_CHI',
      investigationPhase: null,
      intakeStage: null,
      fieldDefinitionVersionId: null,
    };
    const tx = {
      caseRuleVersion: { findUnique: jest.fn().mockResolvedValue(named) },
      caseActionRequest: {
        create: jest.fn(({ data }: { data: object }) => ({
          id: 'request',
          ...data,
        })),
      },
    };
    const db = {
      featureFlag: {
        findUnique: jest.fn().mockResolvedValue({ enabled: true }),
      },
      caseHandoff: { findFirst: jest.fn().mockResolvedValue(null) },
      caseRuleVersion: { findMany: jest.fn().mockResolvedValue(published) },
      caseDecision: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const core = {
      assertCaseReadable: jest.fn().mockResolvedValue(record),
      assertCaseWritable: jest.fn().mockResolvedValue(record),
      hasCapability: jest.fn().mockResolvedValue(true),
      recordEvent: jest.fn(),
      mutateCase: jest.fn(
        (
          _input: unknown,
          _actor: unknown,
          work: (t: unknown, c: unknown) => unknown,
        ) => work(tx, { operationId: 'operation', caseRecord: record }),
      ),
    };
    return {
      service: new LegalWorkflowService(db as never, core as never),
      tx,
    };
  }

  async function reasonsOf(published: unknown[]) {
    const { service } = fixture(published);
    const result = await service.actionCapabilities('case', {
      actorId: 'operator',
    });
    return (code: string): string[] =>
      result.data.actions.find((a) => a.code === code)!.reasons;
  }

  const create = (actionCode: string, service: LegalWorkflowService) =>
    service.create(
      'case',
      {
        requestKey: 'key',
        expectedUpdatedAt: '2026-12-01T00:00:00.000Z',
        actionCode,
        ruleVersionId: 'rule',
        payload: { decision: {} },
      },
      { actorId: 'operator' },
    );

  it.each(GATED)(
    'capabilities: %s gives its own reason while no published version names it, and only that action loses it once one does',
    async (code) => {
      const before = await reasonsOf([rule(['RESTORE_SUSPENDED'])]);
      expect(before(code)).toContain(CODE);
      expect(before(code)).not.toContain('PUBLISHED_RULE_REQUIRED');
      // The other actions keep the reason they always had.
      expect(before('CONCLUDE_INITIAL')).toContain('PUBLISHED_RULE_REQUIRED');
      expect(before('CONCLUDE_INITIAL')).not.toContain(CODE);

      const after = await reasonsOf([rule([code])]);
      expect(after(code)).not.toContain(CODE);
      expect(after(code)).not.toContain('PUBLISHED_RULE_REQUIRED');
      expect(after(GATED.find((other) => other !== code)!)).toContain(CODE);
    },
  );

  it.each(
    GATED.flatMap((code) => [
      {
        code,
        under: 'a published version that does not name it',
        named: rule(['LINK_SOURCE']),
      },
      {
        code,
        under: 'a version naming it that is not published yet',
        named: rule([code], 'REVIEWED'),
      },
      { code, under: 'a version that does not exist', named: null },
    ]),
  )(
    'create refuses $code under $under with its own code, a 400, and drafts nothing',
    async ({ code, named }) => {
      const { service, tx } = fixture([], named);
      await expect(create(code, service)).rejects.toMatchObject({
        status: 400,
        response: { code: CODE, details: [{ actionCode: code }] },
      });
      expect(tx.caseActionRequest.create).not.toHaveBeenCalled();
    },
  );

  it.each(GATED)(
    'create drafts %s under a published version that names it',
    async (code) => {
      const { service, tx } = fixture([], rule([code]));
      await expect(create(code, service)).resolves.toMatchObject({
        success: true,
        data: { actionCode: code, ruleVersionId: 'rule' },
      });
      expect(tx.caseActionRequest.create).toHaveBeenCalled();
    },
  );

  it('an action outside the two keeps its earlier answers: drafted under any published version, the same refusal without one', async () => {
    const drafted = fixture([], rule(['LINK_SOURCE']));
    await expect(
      create('RESTORE_SUSPENDED', drafted.service),
    ).resolves.toMatchObject({ success: true });
    const unpublished = fixture([], null);
    await expect(
      create('RESTORE_SUSPENDED', unpublished.service),
    ).rejects.toMatchObject({
      message: 'Published legally verified rule required',
    });
  });
});
