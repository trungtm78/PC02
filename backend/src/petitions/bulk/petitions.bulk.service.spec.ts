import { CaseChildAccessService } from '../../case-child-access/case-child-access.service';
import { ordinaryChildFixture } from '../../case-child-access/test-child-access-fixture';
import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { PetitionsBulkService } from './petitions.bulk.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import type { DataScope } from '../../auth/services/unit-scope.service';

describe('PetitionsBulkService — v0.48 B5', () => {
  let service: PetitionsBulkService;
  let mockPrisma: any;
  let mockAudit: any;

  const adminScope: DataScope = {
    userIds: [],
    teamIds: [],
    writableTeamIds: ['t-1'],
    writableUserIds: [],
    canDispatch: true,
    isWardOfficer: false,
  } as DataScope;

  /** A petition of the team the scope below may change. */
  const row = (id: string) => ({
    id,
    stt: `stt-${id}`,
    assignedTeamId: 't-1',
    processingTeamId: null,
    createdTeamId: null,
    enteredById: null,
  });

  beforeEach(async () => {
    mockPrisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue({ id: 'u-1', isActive: true }),
      },
      petition: {
        findMany: jest.fn().mockResolvedValue([
          row('p-1'),
          row('p-2'),
        ]),
      },
      $executeRaw: jest.fn().mockResolvedValue(1),
      $transaction: jest.fn(async (cb: any) => {
        return cb({
          petition: {
            findMany: mockPrisma.petition.findMany,
            findFirst: jest.fn().mockResolvedValue(row('locked')),
            update: jest.fn().mockResolvedValue({ id: 'mocked' }),
          },
          $queryRaw: jest.fn().mockResolvedValue([]),
          $executeRaw: jest.fn().mockResolvedValue(1),
        });
      }),
    };
    mockAudit = {
      logBulkHeader: jest.fn().mockResolvedValue({ bulkOperationId: 'bulk-p-1' }),
      logBulkItem: jest.fn().mockResolvedValue(undefined),
      completeBulk: jest.fn().mockResolvedValue(undefined),
      log: jest.fn().mockResolvedValue(undefined),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [{ provide: CaseChildAccessService, useValue: ordinaryChildFixture(mockPrisma) },
        PetitionsBulkService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
      ],
    }).compile();
    service = module.get<PetitionsBulkService>(PetitionsBulkService);
  });

  describe('bulkAssign', () => {
    it('happy path: assigns 2 petitions, returns 2 succeeded', async () => {
      const result = await service.bulkAssign({
        ids: ['p-1', 'p-2'],
        assignedToId: 'u-1',
        actorId: 'actor',
        dataScope: adminScope,
        reason: 'phân công xử lý',
      });
      expect(result.succeeded).toHaveLength(2);
      expect(mockAudit.logBulkHeader).toHaveBeenCalledWith(
        expect.objectContaining({ resource: 'Petition', action: 'BULK_ASSIGN' }),
      );
    });

    it('rejects 400 khi assignedToId không active', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(null);
      await expect(
        service.bulkAssign({
          ids: ['p-1'],
          assignedToId: 'u-x',
          actorId: 'actor',
          dataScope: adminScope,
          reason: 'phân công',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockAudit.logBulkHeader).not.toHaveBeenCalled();
    });

    it('skips out-of-scope petitions PERMISSION', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([{ id: 'p-1' }]);
      const result = await service.bulkAssign({
        ids: ['p-1', 'p-2'],
        assignedToId: 'u-1',
        actorId: 'actor',
        dataScope: adminScope,
        reason: 'phân công',
      });
      expect(result.succeeded.map((s) => s.id)).toEqual(['p-1']);
      expect(result.skipped).toEqual([{ id: 'p-2', reason: 'PERMISSION' }]);
    });
  });

  describe('bulkExport', () => {
    let mockRes: any;
    beforeEach(() => {
      mockRes = {
        setHeader: jest.fn(),
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
        destroy: jest.fn(),
        headersSent: false,
        write: jest.fn((_c: any, cb?: any) => { if (cb) cb(); return true; }),
        end: jest.fn((cb?: any) => { if (cb) cb(); }),
        on: jest.fn(),
        once: jest.fn(),
        emit: jest.fn(),
      };
      mockPrisma.petition.findMany.mockResolvedValue([
        {
          id: 'p-1',
          stt: 'DT-2026-001',
          senderName: 'Nguyễn A',
          petitionType: 'TO_GIAC',
          status: 'MOI_TIEP_NHAN',
          receivedDate: new Date('2026-01-15'),
          unit: 'PC02',
          assignedTo: { firstName: 'B', lastName: 'Lê' },
        },
      ]);
    });

    it('queries with id IN + scope filter + writes xlsx + audit PETITION_BULK_EXPORTED', async () => {
      await service.bulkExport({
        ids: ['p-1'],
        dataScope: adminScope,
        res: mockRes as any,
        actorId: 'actor',
      });
      expect(mockPrisma.petition.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: { in: ['p-1'] } }),
        }),
      );
      expect(mockRes.setHeader).toHaveBeenCalledWith(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'PETITION_BULK_EXPORTED' }),
      );
    });

    it('uses petition-specific scope filter (enteredById/assignedTeamId), NOT case investigatorId — Codex post-deploy P2 fix', async () => {
      // Non-admin scoped user: tổ T1 only, no dispatch.
      const wardScope: DataScope = {
        userIds: ['u-1'],
        teamIds: ['t-1'],
        writableTeamIds: ['t-1'],
        writableUserIds: ['u-1'],
        canDispatch: false,
        isWardOfficer: false,
      } as DataScope;

      await service.bulkExport({
        ids: ['p-1', 'p-2'],
        dataScope: wardScope,
        res: mockRes as any,
        actorId: 'u-1',
      });

      // WHERE clause phải dùng petition fields (enteredById/assignedTeamId/assignedToId),
      // KHÔNG dùng case fields (investigatorId). Verify qua JSON shape.
      const callArg = JSON.stringify(mockPrisma.petition.findMany.mock.calls[0][0]);
      expect(callArg).not.toContain('investigatorId');
      // Phải có ít nhất 1 trong các predicate petition-specific.
      const hasPetitionPredicate =
        callArg.includes('enteredById') ||
        callArg.includes('assignedTeamId') ||
        callArg.includes('assignedToId');
      expect(hasPetitionPredicate).toBe(true);
    });

    it('rejects empty + > 1000 ids', async () => {
      await expect(
        service.bulkExport({
          ids: [],
          dataScope: adminScope,
          res: mockRes as any,
          actorId: 'actor',
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.bulkExport({
          ids: Array.from({ length: 1001 }, (_, i) => `p-${i}`),
          dataScope: adminScope,
          res: mockRes as any,
          actorId: 'actor',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('bulkDelete — v0.50 PR3', () => {
    it('deletes 2 petitions với BULK_DELETE header', async () => {
      const result = await service.bulkDelete({
        ids: ['p-1', 'p-2'],
        reason: 'gỡ trùng lặp',
        actorId: 'actor',
        dataScope: adminScope,
      });
      expect(result.succeeded).toHaveLength(2);
      expect(mockAudit.logBulkHeader).toHaveBeenCalledWith(
        expect.objectContaining({ resource: 'Petition', action: 'BULK_DELETE' }),
      );
    });

    it('skips a petition that is gone, NOT_FOUND', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([row('p-1')]);
      const result = await service.bulkDelete({
        ids: ['p-1', 'p-2'],
        reason: 'gỡ trùng lặp',
        actorId: 'actor',
        dataScope: adminScope,
      });
      expect(result.skipped).toContainEqual(
        expect.objectContaining({ id: 'p-2', reason: 'NOT_FOUND' }),
      );
    });

    it('refuses the whole batch when one petition is out of the write scope, before anything is written', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([
        row('p-1'),
        { ...row('p-2'), assignedTeamId: 't-9' },
      ]);
      await expect(
        service.bulkDelete({
          ids: ['p-1', 'p-2'],
          reason: 'gỡ trùng lặp',
          actorId: 'actor',
          dataScope: { ...adminScope, canDispatch: false },
        }),
      ).rejects.toMatchObject({
        response: {
          code: 'PETITION_BULK_DELETE_FORBIDDEN',
          details: [{ id: 'p-2', stt: null }],
        },
      });
      expect(mockAudit.logBulkHeader).not.toHaveBeenCalled();
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects empty + > 100', async () => {
      await expect(
        service.bulkDelete({ ids: [], reason: 'ok 10 chars', actorId: 'a', dataScope: adminScope }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.bulkDelete({
          ids: Array.from({ length: 101 }, (_, i) => `p-${i}`),
          reason: 'ok 10 chars',
          actorId: 'a',
          dataScope: adminScope,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('bulkRestore — v0.50 PR3', () => {
    beforeEach(() => {
      mockPrisma.petition.findMany.mockResolvedValue([
        { id: 'p-1', deletedAt: new Date(Date.now() - 60_000) },
        { id: 'p-2', deletedAt: new Date(Date.now() - 60_000) },
      ]);
    });

    it('restores với BULK_RESTORE header', async () => {
      const result = await service.bulkRestore({
        ids: ['p-1', 'p-2'],
        reason: 'khôi phục theo công văn',
        actorId: 'admin',
      });
      expect(result.succeeded).toHaveLength(2);
      expect(mockAudit.logBulkHeader).toHaveBeenCalledWith(
        expect.objectContaining({ resource: 'Petition', action: 'BULK_RESTORE' }),
      );
    });

    it('skips petitions chưa bị xóa với NOT_FOUND', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([
        { id: 'p-1', deletedAt: new Date() },
      ]);
      const result = await service.bulkRestore({
        ids: ['p-1', 'p-2'],
        reason: 'khôi phục',
        actorId: 'admin',
      });
      expect(result.skipped).toContainEqual(
        expect.objectContaining({ id: 'p-2', reason: 'NOT_FOUND' }),
      );
    });
  });
});
