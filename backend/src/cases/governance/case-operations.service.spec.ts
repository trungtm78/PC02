import { CaseOperationsService } from './case-operations.service';
describe('CG16 same authorized dashboard and drilldown sets', () => {
  it('queues and formulas never consume or return private pinned native header fields', async () => {
    const row = {
      id: 'case',
      name: 'PRIVATE_NAME',
      status: 'DANG_DIEU_TRA',
      deadline: new Date('2026-10-01'),
    };
    const db = {
      case: { findMany: jest.fn(() => Promise.resolve([row])) },
      caseActionRequest: { findMany: jest.fn(() => Promise.resolve([])) },
    };
    const core = {
      readableCaseWhere: jest.fn(() => Promise.resolve({ id: 'case' })),
      serializeCaseResult: jest.fn(() =>
        Promise.resolve({
          id: 'case',
          status: 'DANG_DIEU_TRA',
        }),
      ),
    };
    const service = new CaseOperationsService(db as never, core as never);
    const result = await service.queue(
      'overdue',
      { actorId: 'actor' },
      new Date('2026-10-06'),
    );
    expect(result.data.items).toEqual([]);
    expect(core.serializeCaseResult).toHaveBeenCalledWith(db, 'case', row, {
      actorId: 'actor',
    });
  });
  it('civil overdue excludes every deadline on the current HCM day and includes the entire seven-day due window', async () => {
    const deadlines = {
      yesterday: '2026-10-05T00:00:00Z',
      today: '2026-10-06T00:00:00Z',
      late_today: '2026-10-06T16:59:59Z',
      seventh_day: '2026-10-13T16:59:59Z',
      eighth_day: '2026-10-13T17:00:00Z',
    };
    const rows = Object.entries(deadlines).map(([id, deadline]) => ({
      id,
      name: id,
      status: 'DANG_DIEU_TRA',
      deadline: new Date(deadline),
    }));
    const db = {
      case: { findMany: jest.fn(() => Promise.resolve(rows)) },
      caseActionRequest: { findMany: jest.fn(() => Promise.resolve([])) },
    };
    const core = {
      readableCaseWhere: jest.fn(() =>
        Promise.resolve({
          id: { in: rows.map((row) => row.id) },
        }),
      ),
      serializeCaseResult: jest.fn((_tx: unknown, _id: string, row: unknown) =>
        Promise.resolve(row),
      ),
    };
    const service = new CaseOperationsService(db as never, core as never);
    const clock = new Date('2026-10-06T05:00:00Z');
    expect(
      (
        await service.queue('overdue', { actorId: 'actor' }, clock)
      ).data.items.map((row) => row.id),
    ).toEqual(['yesterday']);
    expect(
      (await service.queue('due', { actorId: 'actor' }, clock)).data.items.map(
        (row) => row.id,
      ),
    ).toEqual(['today', 'late_today', 'seventh_day']);
  });
  it('uses identical authorized rows/formula and one explicit clock', async () => {
    const visible = [
      {
        id: 'a',
        name: 'Case A',
        intakeStage: 'CHO_NHAN',
        investigatorId: null,
        investigationPhase: null,
        status: 'TIEP_NHAN',
        deadline: new Date('2026-10-01'),
        ngayKhoiTo: null,
      },
      {
        id: 'b',
        name: 'Case B',
        intakeStage: 'DA_NHAN',
        investigatorId: 'actor',
        investigationPhase: 'INITIAL',
        status: 'DANG_DIEU_TRA',
        deadline: new Date('2026-10-10'),
        ngayKhoiTo: new Date('2026-01-01'),
      },
    ];
    const db = {
      case: { findMany: jest.fn().mockResolvedValue(visible) },
      caseActionRequest: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ caseId: 'b', status: 'SUBMITTED' }]),
      },
    };
    const core = {
      serializeCaseResult: jest.fn((_tx: unknown, _id: string, row: unknown) =>
        Promise.resolve(row),
      ),
      readableCaseWhere: jest
        .fn()
        .mockResolvedValue({ assignedTeamId: { in: ['visible'] } }),
    };
    const svc = new CaseOperationsService(db as never, core as never);
    const now = new Date('2026-10-06');
    const dashboard = await svc.dashboard({ actorId: 'actor' }, now);
    for (const bucket of dashboard.data.buckets) {
      const list = await svc.queue(bucket.key, { actorId: 'actor' }, now);
      expect(list.data.items).toHaveLength(bucket.count);
      expect(bucket.link).toContain(bucket.key);
    }
    expect(db.case.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { assignedTeamId: { in: ['visible'] } },
      }),
    );
  });
});

describe('the legal actions that wait for this person (QR-16, J-05 step 3)', () => {
  const filed = (
    id: string,
    caseId: string,
    actionCode = 'SUSPEND_INITIAL',
  ) => ({
    id,
    caseId,
    actionCode,
    submittedAt: new Date('2026-12-11T01:00:00Z'),
    case: { id: caseId, caseCode: `VA-${caseId}` },
  });
  const setup = (mayReview: boolean, takenByOthers: string[] = []) => {
    const db = {
      caseActionRequest: {
        findMany: jest.fn(() =>
          Promise.resolve([
            filed('r1', 'c1'),
            filed('r2', 'c2'),
            filed('r3', 'c3', 'VERIFY_PHASE'),
          ]),
        ),
      },
      caseGovernanceTask: {
        findMany: jest.fn(() =>
          Promise.resolve(takenByOthers.map((sourceId) => ({ sourceId }))),
        ),
      },
    };
    const core = {
      hasCapability: jest.fn(() => Promise.resolve(mayReview)),
      readableCaseWhere: jest.fn(() =>
        Promise.resolve({ assignedTeamId: 't1' }),
      ),
      serializeCaseResult: jest.fn((_tx: unknown, _id: string, row: unknown) =>
        Promise.resolve(row),
      ),
    };
    return {
      db,
      core,
      service: new CaseOperationsService(db as never, core as never),
    };
  };

  it('counts the filed actions of readable cases that are not their own and not another reviewer’s', async () => {
    const { db, core, service } = setup(true, ['r2']);
    const { data } = await service.pendingReviews({ actorId: 'tt1' });
    expect(data.total).toBe(2);
    expect(data.items).toEqual([
      {
        requestId: 'r1',
        caseId: 'c1',
        caseCode: 'VA-c1',
        actionCode: 'SUSPEND_INITIAL',
        actionLabel: 'Tạm đình chỉ điều tra vụ án',
      },
      {
        requestId: 'r3',
        caseId: 'c3',
        caseCode: 'VA-c3',
        actionCode: 'VERIFY_PHASE',
        actionLabel: null,
      },
    ]);
    expect(core.hasCapability).toHaveBeenCalledWith(db, 'tt1', 'review');
    expect(db.caseActionRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'SUBMITTED',
          authorId: { not: 'tt1' },
          case: { assignedTeamId: 't1' },
        },
      }),
    );
    expect(db.caseGovernanceTask.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          type: 'ACTION_REVIEW',
          status: 'OPEN',
          assigneeId: { not: 'tt1' },
        }) as unknown,
      }),
    );
  });

  it('is nothing for who may not review, without reading any case', async () => {
    const { db, service } = setup(false);
    await expect(service.pendingReviews({ actorId: 'cb1' })).resolves.toEqual({
      success: true,
      data: { total: 0, items: [] },
    });
    expect(db.caseActionRequest.findMany).not.toHaveBeenCalled();
  });
});
