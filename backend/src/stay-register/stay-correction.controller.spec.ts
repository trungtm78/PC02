import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import type { ScopedRequest } from '../auth/interfaces/scoped-request.interface';
import type { PrismaService } from '../prisma/prisma.service';
import { StayCorrectionController } from './stay-correction.controller';
import type { StayEntryQueryService } from './stay-entry-query.service';
import type { StayLinkService } from './stay-link.service';
import type { StayReconcileService } from './stay-reconcile.service';
import type { StayUndoService } from './stay-undo.service';

jest.mock('./stay-case-mask', () => ({
  publicStayEntry: (entry: unknown) => entry,
  stayCaseMask: () => Promise.resolve({ apply: (entry: unknown) => entry }),
}));

describe('StayCorrectionController: "Huỷ ghi nhận hết thời hiệu"', () => {
  afterEach(() => jest.restoreAllMocks());

  // BR-18: the entry the discontinuation register loses is named only to who reads that register.
  it.each([
    [true, 'DC-1'],
    [false, null],
  ])(
    'names the removed continuation entry only to who may read the discontinuation register (may read: %s)',
    async (reads, code) => {
      jest
        .spyOn(CaseGovernanceService.prototype, 'hasEntityPermission')
        .mockResolvedValue(true);
      const mayBeToldRemovedContinuation = jest.fn().mockResolvedValue(reads);
      const undo = {
        undoExpiry: jest.fn().mockResolvedValue({
          entry: { register: 'SUSPENSION', caseId: 'c-1' },
          removedContinuationCode: 'DC-1',
        }),
      };
      const queries = {
        detail: jest
          .fn()
          .mockResolvedValue({ register: 'SUSPENSION', incidentId: null }),
        mayBeToldRemovedContinuation,
      };
      const controller = new StayCorrectionController(
        undo as unknown as StayUndoService,
        {} as StayLinkService,
        {} as StayReconcileService,
        queries as unknown as StayEntryQueryService,
        {} as PrismaService,
      );

      const answered = await controller.undoExpiry(
        'e-1',
        {
          expectedUpdatedAt: new Date().toISOString(),
          reason: 'recorded by mistake',
        },
        { id: 'u-1' },
        { dataScope: null, headers: {} } as unknown as ScopedRequest,
      );

      expect(answered.removedContinuationCode).toBe(code);
      // As the history tab judges it: the reader's reach in that register over the entry the continuation was made from.
      expect(mayBeToldRemovedContinuation).toHaveBeenCalledWith(
        { id: 'u-1' },
        'e-1',
      );
    },
  );
});
