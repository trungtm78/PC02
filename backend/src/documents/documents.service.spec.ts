import { Test, TestingModule } from '@nestjs/testing';
import { DocumentsService } from './documents.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import * as fs from 'fs';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { CatalogService } from '../catalog/catalog.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { CaseEvidenceGovernanceService } from '../cases/evidence-governance/evidence-governance.service';

// This suite replaces fs for storage tests; keep the unrelated native bcrypt
// credential helper outside that mocked module graph.
jest.mock('../admin/case-authority.guard', () => ({
  businessCredentialInvalidation: jest.fn(),
}));

// Mock fs module
jest.mock('fs');

// Mock path module with specific implementations
jest.mock('path', () => {
  const actual = jest.requireActual<typeof import('path')>('path');
  return {
    ...actual,
    join: jest.fn((...args) => args.join('/')),
    extname: jest.fn((filename: string) => {
      const match = filename.match(/\.[^.]+$/);
      return match ? match[0] : '';
    }),
  };
});

describe('DocumentsService', () => {
  let service: DocumentsService;

  const mockPrismaService = {
    document: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(),
      update: jest.fn(),
    },
    case: {
      findFirst: jest.fn(),
    },
    incident: {
      findFirst: jest.fn(),
    },
    petition: {
      findFirst: jest.fn(),
    },
    caseAssetVersion: { findUnique: jest.fn().mockResolvedValue(null) },
    caseDecision: { findFirst: jest.fn().mockResolvedValue(null) },
    caseDispositionRequest: { findFirst: jest.fn().mockResolvedValue(null) },
    caseCustodyEvent: { findFirst: jest.fn().mockResolvedValue(null) },
    caseEvidenceHold: { findFirst: jest.fn().mockResolvedValue(null) },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  // Set after the declaration: a transaction hands the same client to its work, and referring to the object inside its
  // own initialiser would leave the whole mock untyped.
  mockPrismaService.$transaction.mockImplementation(
    (work: (tx: object) => unknown) => work(mockPrismaService),
  );

  const mockAuditService = {
    log: jest.fn().mockResolvedValue(undefined),
  };

  // Danh mục động: mọi documentType hợp lệ trong test (registry/Directory).
  const mockCatalogService = {
    isValid: jest.fn().mockResolvedValue(true),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DocumentsService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
        {
          provide: AuditService,
          useValue: mockAuditService,
        },
        {
          provide: CatalogService,
          useValue: mockCatalogService,
        },
        {
          provide: CaseGovernanceService,
          useValue: {
            assertCaseWritable: jest.fn(),
            assertCaseReadable: jest.fn(),
            // Holds the document permissions; does not report on petitions.
            hasEntityPermission: (_tx: unknown, _id: string, subject: string) =>
              Promise.resolve(subject !== 'Petition'),
          },
        },
        {
          provide: CaseEvidenceGovernanceService,
          useValue: {
            documentVisibilityWhere: jest
              .fn()
              .mockResolvedValue({ caseAssetVersion_document: { none: {} } }),
            authorizeAsset: jest.fn(),
            authorizeLegacyDocumentRead: jest.fn().mockResolvedValue({
              scope: null,
              caseVisible: true,
              fieldDefinitionVersionId: null,
            }),
            filterDocumentCase: jest.fn((record: unknown) =>
              Promise.resolve(record),
            ),
          },
        },
      ],
    }).compile();

    service = module.get<DocumentsService>(DocumentsService);

    // Clear mocks before each test
    jest.clearAllMocks();
  });

  describe('getList', () => {
    /** `where` của lượt gọi đầu — có kiểu, để ca kiểm không đọc `any` từ mock. */
    const whereCua = (fn: jest.Mock): Record<string, unknown> =>
      (fn.mock.calls[0] as [{ where: Record<string, unknown> }])[0].where;

    it('should return paginated list of documents', async () => {
      const mockDocuments = [
        {
          id: 'doc-1',
          title: 'Test Document',
          originalName: 'test.pdf',
          size: 1024,
          documentType: 'VAN_BAN',
          case: { id: 'case-1', name: 'Test Case' },
          uploadedBy: {
            id: 'user-1',
            fullName: 'Test User',
            username: 'testuser',
          },
        },
      ];

      mockPrismaService.document.findMany.mockResolvedValue(mockDocuments);
      mockPrismaService.document.count.mockResolvedValue(1);

      const result = await service.getList({
        limit: 20,
        offset: 0,
      });

      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockDocuments);
      expect(result.total).toBe(1);
      expect(result.page).toBe(1);
      expect(result.pageSize).toBe(20);
      expect(mockPrismaService.document.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            deletedAt: null,
            // The files of a ward assignment request are listed by the request's own route only.
            wardAssignmentId: null,
            AND: [{ caseAssetVersion_document: { none: {} } }],
          },
          take: 20,
          skip: 0,
        }),
      );
      expect(mockPrismaService.document.count).toHaveBeenCalledWith({
        where: expect.objectContaining({ wardAssignmentId: null }) as unknown,
      });
    });

    it('uses a stable ID tie-breaker when paging documents with the same timestamp', async () => {
      mockPrismaService.document.findMany.mockResolvedValue([]);
      mockPrismaService.document.count.mockResolvedValue(0);
      await service.getList({
        sortBy: 'createdAt',
        sortOrder: 'desc',
        limit: 100,
        offset: 100,
      });
      const call = mockPrismaService.document.findMany.mock.calls[0] as [
        { orderBy: unknown },
      ];
      expect(call[0].orderBy).toEqual([{ createdAt: 'desc' }, { id: 'desc' }]);
    });

    it('should filter documents by search query', async () => {
      const searchQuery = 'test';

      mockPrismaService.document.findMany.mockResolvedValue([]);
      mockPrismaService.document.count.mockResolvedValue(0);

      await service.getList({ search: searchQuery });

      // Điều kiện tìm nằm trong AND (một phần tử `{ OR }`) để không tranh `where.OR` với phạm vi.
      const where = whereCua(mockPrismaService.document.findMany);
      expect(where.deletedAt).toBeNull();
      expect(where.OR).toBeUndefined();
      const json = JSON.stringify(where.AND);
      // `search` cũ = thẻ "tất cả các cột": cột bóng ghép bỏ dấu, lùi về ba cột gốc khi chưa nạp.
      expect(json).toContain('"timKiemBd":{"contains":"test"}');
      expect(json).toContain('"title":{"contains":"test"');
      expect(json).toContain('"description":{"contains":"test"');
      expect(json).toContain('"originalName":{"contains":"test"');
    });

    it('should filter documents by caseId', async () => {
      const caseId = 'case-123';

      mockPrismaService.document.findMany.mockResolvedValue([]);
      mockPrismaService.document.count.mockResolvedValue(0);

      await service.getList({ caseId });

      expect(whereCua(mockPrismaService.document.findMany)).toMatchObject({
        deletedAt: null,
        caseId,
      });
    });

    it('should filter documents by documentType', async () => {
      mockPrismaService.document.findMany.mockResolvedValue([]);
      mockPrismaService.document.count.mockResolvedValue(0);

      await service.getList({ documentType: 'HINH_ANH' });

      expect(whereCua(mockPrismaService.document.findMany)).toMatchObject({
        deletedAt: null,
        documentType: 'HINH_ANH',
      });
    });

    // Cycle 2 — filter by petitionId
    it('should filter documents by petitionId', async () => {
      mockPrismaService.document.findMany.mockResolvedValue([]);
      mockPrismaService.document.count.mockResolvedValue(0);

      await service.getList({ petitionId: 'petition-1' });

      expect(whereCua(mockPrismaService.document.findMany)).toMatchObject({
        deletedAt: null,
        petitionId: 'petition-1',
      });
    });

    // Cycle 3 — petition soft-delete cascade
    it('scope OR clause filters out soft-deleted petitions (deletedAt = null)', async () => {
      mockPrismaService.document.findMany.mockResolvedValue([]);
      mockPrismaService.document.count.mockResolvedValue(0);

      const scope = {
        userIds: ['u1'],
        teamIds: ['t1'],
        writableTeamIds: ['t1'],
        writableUserIds: ['u1'],
      };

      await service.getList({}, scope);

      // Phạm vi nằm trong AND (một phần tử `{ OR: [...] }`), không gán thẳng `where.OR`.
      const and = whereCua(mockPrismaService.document.findMany).AND as Array<
        Record<string, unknown>
      >;
      const orClauses = and.flatMap(
        (c) => (c.OR ?? []) as Array<Record<string, unknown>>,
      );
      const petitionClause = orClauses.find((c) => 'petition' in c);
      expect(petitionClause).toBeDefined();
      // Petition predicate must include deletedAt:null guard — soft-deleted petitions
      // must not leak documents into scope query.
      expect(JSON.stringify(petitionClause)).toContain('deletedAt');
    });

    it('a subject reached without limit stays in the list next to a limited one (it is said as "has such a parent")', async () => {
      mockPrismaService.document.findMany.mockResolvedValue([]);
      mockPrismaService.document.count.mockResolvedValue(0);
      const nothing = { all: false, own: false, exactTeamIds: [], createdTeamIds: [], tree: null };
      const all = { ...nothing, all: true };
      const scope = {
        userIds: [],
        teamIds: [],
        writableTeamIds: [],
        writableUserIds: [],
        precise: {
          userId: 'u1',
          subjects: {
            Case: { read: all, write: nothing },
            Incident: { read: nothing, write: nothing },
            Petition: { read: nothing, write: nothing },
            WardAssignment: { read: nothing, write: nothing },
            SuspensionEntry: { read: nothing, write: nothing },
            DiscontinuationEntry: { read: nothing, write: nothing },
          },
        },
      };

      await service.getList({}, scope);

      const and = whereCua(mockPrismaService.document.findMany).AND as Array<
        Record<string, unknown>
      >;
      const or = and.flatMap(
        (c) => (c.OR ?? []) as Array<Record<string, unknown>>,
      );
      // Every document of a case is listed; the two subjects the person reaches nothing of stay impossible.
      expect(or).toContainEqual({ caseId: { not: null } });
      expect(or).toContainEqual({ incident: { id: '__no_access__' } });
      expect(JSON.stringify(or.find((c) => 'petition' in c))).toContain(
        '__no_access__',
      );
    });

    it('with no limit on anything there is no scope condition at all, as before', async () => {
      mockPrismaService.document.findMany.mockResolvedValue([]);
      mockPrismaService.document.count.mockResolvedValue(0);
      await service.getList({}, null);
      const where = whereCua(mockPrismaService.document.findMany);
      expect(JSON.stringify(where)).not.toContain('"OR"');
    });

    /**
     * [lỗi có sẵn] Phạm vi từng GÁN `where.OR = [...]` ngay sau khối tìm kiếm cũng ghi `where.OR` —
     * cán bộ có phạm vi gõ tìm là điều kiện tìm bị đè mất, danh sách trả mọi tài liệu trong phạm vi.
     * Hai điều kiện phải cùng áp (AND), không cái nào đè cái nào.
     */
    it('search + phạm vi: cả hai cùng áp, điều kiện tìm không bị phạm vi đè', async () => {
      mockPrismaService.document.findMany.mockResolvedValue([]);
      mockPrismaService.document.count.mockResolvedValue(0);

      const scope = {
        userIds: ['u1'],
        teamIds: ['t1'],
        writableTeamIds: ['t1'],
        writableUserIds: ['u1'],
      };
      await service.getList({ search: 'bien ban' }, scope as never);

      const where = whereCua(mockPrismaService.document.findMany);
      const json = JSON.stringify(where);
      expect(json).toContain('"timKiemBd":{"contains":"bien ban"}');
      expect(json).toContain('"title":{"contains":"bien ban"');
      expect(json).toContain('"petition":');
      expect(json).toContain('"case":');
      // Không còn một `OR` tầng trên duy nhất để hai khối tranh nhau.
      expect(where.OR).toBeUndefined();
      expect(whereCua(mockPrismaService.document.count)).toEqual(where);
    });

    /**
     * M6: tìm kiếm Tài liệu đi qua `BoTimKiem` như các màn danh sách khác — gõ không dấu ra tài liệu
     * có dấu (trước đây `contains` thường, "bien ban" không ra "Biên bản"), chọn được cột, khoá lạ 400.
     */
    describe('thẻ tìm kiếm (BoTimKiem)', () => {
      beforeEach(() => {
        mockPrismaService.document.findMany.mockResolvedValue([]);
        mockPrismaService.document.count.mockResolvedValue(0);
      });

      it('search có dấu → cột bóng ghép bỏ dấu', async () => {
        await service.getList({ search: 'Biên bản' });
        const json = JSON.stringify(
          whereCua(mockPrismaService.document.findMany).AND,
        );
        expect(json).toContain('"timKiemBd":{"contains":"bien ban"}');
      });

      it('thẻ Tiêu đề → cột bóng tiêu đề', async () => {
        await service.getList({ tk: ['tieuDe~bien ban'] } as never);
        const json = JSON.stringify(
          whereCua(mockPrismaService.document.findMany).AND,
        );
        expect(json).toContain('"titleBd":{"contains":"bien ban"}');
      });

      it('thẻ Vụ việc → quan hệ incident trên cột bóng TÊN vụ việc', async () => {
        await service.getList({ tk: ['vuViec~Trộm cắp'] } as never);
        const json = JSON.stringify(
          whereCua(mockPrismaService.document.findMany).AND,
        );
        expect(json).toContain('"incident":{"is":');
        expect(json).toContain('"nameBd":{"contains":"trom cap"}');
      });

      it('khoá không có trong khai → 400', async () => {
        await expect(
          service.getList({ tk: ['khongCo~x'] } as never),
        ).rejects.toThrow(BadRequestException);
      });
    });
  });

  describe('getById', () => {
    it('should return document by id', async () => {
      const mockDocument = {
        id: 'doc-1',
        title: 'Test Document',
        originalName: 'test.pdf',
        case: { id: 'case-1', name: 'Test Case' },
        incident: null,
        uploadedBy: {
          id: 'user-1',
          fullName: 'Test User',
          username: 'testuser',
        },
      };

      mockPrismaService.document.findFirst.mockResolvedValue(mockDocument);

      const result = await service.getById('doc-1');

      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockDocument);
    });

    it('should throw NotFoundException for non-existent document', async () => {
      mockPrismaService.document.findFirst.mockResolvedValue(null);

      await expect(service.getById('non-existent')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw ForbiddenException when case is out of scope', async () => {
      mockPrismaService.document.findFirst.mockResolvedValue({
        id: 'doc-1',
        case: { assignedTeamId: 'team-X', investigatorId: 'user-X' },
        incident: null,
      });
      const scope = {
        userIds: ['u1'],
        teamIds: ['t1'],
        writableTeamIds: ['t1'],
        writableUserIds: ['u1'],
      };
      await expect(service.getById('doc-1', scope)).rejects.toThrow(
        'Bạn không có quyền truy cập bản ghi này',
      );
    });

    it('P0-001: throws ForbiddenException khi orphan document (case=null AND incident=null) cho scoped user', async () => {
      // Crown-jewel security regression: pre-fix, orphan document silently bypassed scope check
      // → any authenticated user with Document.read permission download được file blob.
      // Sau fix scope-filter line 105: assertParentInScope(null) throws.
      mockPrismaService.document.findFirst.mockResolvedValue({
        id: 'orphan-doc-1',
        title: 'Crown-jewel kết luận điều tra',
        case: null,
        incident: null,
        uploadedBy: {
          id: 'user-X',
          fullName: 'Original Uploader',
          username: 'uploader',
        },
      });
      const scope = {
        userIds: ['u1'],
        teamIds: ['t1'],
        writableTeamIds: ['t1'],
        writableUserIds: ['u1'],
      };
      await expect(service.getById('orphan-doc-1', scope)).rejects.toThrow(
        'Bạn không có quyền truy cập bản ghi này',
      );
    });

    it('P0-001: admin (scope=null) vẫn read được orphan document cho data recovery', async () => {
      mockPrismaService.document.findFirst.mockResolvedValue({
        id: 'orphan-doc-1',
        title: 'Orphan',
        case: null,
        incident: null,
        uploadedBy: { id: 'user-1', fullName: 'X', username: 'x' },
      });
      const result = await service.getById('orphan-doc-1', null);
      expect(result.success).toBe(true);
    });

    it('should pass when incident is in scope (no case)', async () => {
      mockPrismaService.document.findFirst.mockResolvedValue({
        id: 'doc-1',
        case: null,
        incident: { assignedTeamId: 't1', investigatorId: null },
      });
      const scope = {
        userIds: [],
        teamIds: ['t1'],
        writableTeamIds: ['t1'],
        writableUserIds: [],
      };
      const result = await service.getById('doc-1', scope);
      expect(result.success).toBe(true);
    });
  });

  describe('create', () => {
    const validDto = {
      title: 'Test Document',
      description: 'Test Description',
      documentType: 'VAN_BAN',
      caseId: 'case-1',
      incidentId: undefined,
      fileName: '1234567890-abcdef.pdf',
      originalName: 'test.pdf',
      mimeType: 'application/pdf',
      size: 1024,
      filePath: '/uploads/documents/1234567890-abcdef.pdf',
    };

    it('should create document successfully', async () => {
      const mockCase = { id: 'case-1', name: 'Test Case' };
      const mockCreatedDoc = {
        id: 'doc-1',
        ...validDto,
        case: mockCase,
        incident: null,
        uploadedBy: {
          id: 'user-1',
          fullName: 'Test User',
          username: 'testuser',
        },
      };

      mockPrismaService.case.findFirst.mockResolvedValue(mockCase);
      mockPrismaService.document.create.mockResolvedValue(mockCreatedDoc);

      const result = await service.create(validDto, 'user-1');

      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockCreatedDoc);
      expect(result.message).toBe('Upload tài liệu thành công');
      expect(mockAuditService.log).toHaveBeenCalled();
    });

    it('persists the recording date for case media', async () => {
      mockPrismaService.case.findFirst.mockResolvedValue({ id: 'case-1' });
      mockPrismaService.document.create.mockResolvedValue({ id: 'media-1' });

      await service.create(
        {
          ...validDto,
          documentType: 'VIDEO',
          recordedAt: '2026-09-28',
        },
        'user-1',
      );

      const call = mockPrismaService.document.create.mock.calls[0] as [
        { data: { recordedAt?: string } },
      ];
      expect(call[0].data.recordedAt).toBe('2026-09-28');
      const auditCall = mockAuditService.log.mock.calls[0] as [
        { metadata: { recordedAt?: string } },
      ];
      expect(auditCall[0].metadata.recordedAt).toBe('2026-09-28');
    });

    it('rejects impossible recording dates before storing media', async () => {
      mockPrismaService.case.findFirst.mockResolvedValue({ id: 'case-1' });
      await expect(
        service.create({ ...validDto, recordedAt: '2026-02-30' }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrismaService.document.create).not.toHaveBeenCalled();
    });

    it('rejects a future recording date supplied directly to the API', async () => {
      mockPrismaService.case.findFirst.mockResolvedValue({ id: 'case-1' });
      await expect(
        service.create({ ...validDto, recordedAt: '2999-01-01' }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrismaService.document.create).not.toHaveBeenCalled();
    });

    it('should throw BadRequestException when caseId does not exist', async () => {
      mockPrismaService.case.findFirst.mockResolvedValue(null);

      await expect(service.create(validDto, 'user-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException when incidentId does not exist', async () => {
      const dtoWithIncident = { ...validDto, incidentId: 'non-existent' };
      mockPrismaService.case.findFirst.mockResolvedValue({ id: 'case-1' });
      mockPrismaService.incident.findFirst.mockResolvedValue(null);

      await expect(service.create(dtoWithIncident, 'user-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException when file info is missing', async () => {
      const invalidDto = { ...validDto, fileName: undefined };

      await expect(service.create(invalidDto, 'user-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should create document without caseId', async () => {
      const dtoWithoutCase = { ...validDto, caseId: undefined };
      const mockCreatedDoc = {
        id: 'doc-1',
        ...dtoWithoutCase,
        case: null,
        incident: null,
        uploadedBy: {
          id: 'user-1',
          fullName: 'Test User',
          username: 'testuser',
        },
      };

      mockPrismaService.document.create.mockResolvedValue(mockCreatedDoc);

      const result = await service.create(dtoWithoutCase, 'user-1');

      expect(result.success).toBe(true);
    });

    // Cycle 2 — Petition support
    describe('petitionId', () => {
      const petitionDto = {
        ...validDto,
        caseId: undefined,
        petitionId: 'petition-1',
      };

      it('should create document with petitionId when petition exists', async () => {
        mockPrismaService.petition.findFirst.mockResolvedValue({
          id: 'petition-1',
          stt: 'DT-2026-00001',
          enteredById: 'user-1',
          assignedTeamId: 't1',
          deletedAt: null,
        });
        mockPrismaService.document.create.mockResolvedValue({
          id: 'doc-1',
          ...petitionDto,
          case: null,
          incident: null,
          petition: { id: 'petition-1', stt: 'DT-2026-00001' },
          uploadedBy: {
            id: 'user-1',
            fullName: 'Test User',
            username: 'testuser',
          },
        });

        const result = await service.create(petitionDto, 'user-1');

        expect(result.success).toBe(true);
        expect(mockPrismaService.petition.findFirst).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { id: 'petition-1', deletedAt: null },
          }),
        );
      });

      it('should throw BadRequestException when petitionId does not exist', async () => {
        mockPrismaService.petition.findFirst.mockResolvedValue(null);

        await expect(service.create(petitionDto, 'user-1')).rejects.toThrow(
          BadRequestException,
        );
      });

      it('should throw ForbiddenException when petition is out of scope (cross-team)', async () => {
        mockPrismaService.petition.findFirst.mockResolvedValue({
          id: 'petition-1',
          stt: 'DT-2026-00001',
          enteredById: 'other-user',
          assignedTeamId: 'team-other',
          deletedAt: null,
        });
        const crossTeamScope = {
          userIds: ['user-1'],
          teamIds: ['team-A'],
          writableTeamIds: ['team-A'],
          writableUserIds: ['user-1'],
        };

        await expect(
          service.create(petitionDto, 'user-1', undefined, crossTeamScope),
        ).rejects.toThrow(/quyền/);
      });

      it('should reject upload when petition is soft-deleted (deletedAt set)', async () => {
        // Cycle 3 — petition soft-delete cascade. findFirst already filters
        // deletedAt:null, so a soft-deleted petition returns null and the
        // existence guard throws BadRequest before scope check runs.
        mockPrismaService.petition.findFirst.mockResolvedValue(null);

        await expect(service.create(petitionDto, 'user-1')).rejects.toThrow(
          BadRequestException,
        );
        expect(mockPrismaService.petition.findFirst).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { id: 'petition-1', deletedAt: null },
          }),
        );
      });

      // Cycle 5 — Storage quota guard
      it('should reject upload when entity reached MAX_DOCUMENTS_PER_ENTITY quota', async () => {
        const originalEnv = process.env.MAX_DOCUMENTS_PER_ENTITY;
        process.env.MAX_DOCUMENTS_PER_ENTITY = '50';
        mockPrismaService.petition.findFirst.mockResolvedValue({
          id: 'petition-1',
          stt: 'DT-2026-00001',
          enteredById: 'user-1',
          assignedTeamId: 't1',
          deletedAt: null,
        });
        // Simulate quota reached
        mockPrismaService.document.count.mockResolvedValue(50);

        await expect(service.create(petitionDto, 'user-1')).rejects.toThrow(
          /giới hạn|quota|50/,
        );

        process.env.MAX_DOCUMENTS_PER_ENTITY = originalEnv;
      });

      it('should allow creator (enteredById match) to upload petition document', async () => {
        // Restore count mock — quota test leaves mockResolvedValue(50) (jest.clearAllMocks
        // không reset implementations, chỉ reset call history).
        mockPrismaService.document.count.mockResolvedValue(0);
        mockPrismaService.petition.findFirst.mockResolvedValue({
          id: 'petition-1',
          stt: 'DT-2026-00001',
          enteredById: 'user-1',
          assignedTeamId: 'team-other',
          deletedAt: null,
        });
        mockPrismaService.document.create.mockResolvedValue({
          id: 'doc-1',
          ...petitionDto,
          case: null,
          incident: null,
          petition: { id: 'petition-1', stt: 'DT-2026-00001' },
          uploadedBy: {
            id: 'user-1',
            fullName: 'Test User',
            username: 'testuser',
          },
        });
        const scope = {
          userIds: ['user-1'],
          teamIds: ['team-A'],
          writableTeamIds: ['team-A'],
          writableUserIds: ['user-1'],
        };

        const result = await service.create(
          petitionDto,
          'user-1',
          undefined,
          scope,
        );

        expect(result.success).toBe(true);
      });
    });
  });

  describe('update', () => {
    const existingDoc = {
      id: 'doc-1',
      updatedAt: new Date('2026-10-06T00:00:00Z'),
      title: 'Old Title',
      caseId: 'case-1',
      incidentId: null,
      deletedAt: null,
    };

    it('should update document successfully', async () => {
      const updateDto = { title: 'New Title' };
      const mockUpdatedDoc = {
        ...existingDoc,
        ...updateDto,
        case: { id: 'case-1', name: 'Test Case' },
        incident: null,
        uploadedBy: {
          id: 'user-1',
          fullName: 'Test User',
          username: 'testuser',
        },
      };

      mockPrismaService.document.findFirst.mockResolvedValue(existingDoc);
      mockPrismaService.document.update.mockResolvedValue(mockUpdatedDoc);

      const result = await service.update('doc-1', updateDto, 'user-1');

      expect(result.success).toBe(true);
      expect(result.data.title).toBe('New Title');
      expect(mockAuditService.log).toHaveBeenCalled();
    });

    it('should throw NotFoundException for non-existent document', async () => {
      mockPrismaService.document.findFirst.mockResolvedValue(null);

      await expect(
        service.update('non-existent', { title: 'New' }, 'user-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should validate new caseId when provided', async () => {
      mockPrismaService.document.findFirst.mockResolvedValue(existingDoc);
      mockPrismaService.case.findFirst.mockResolvedValue(null);

      await expect(
        service.update('doc-1', { caseId: 'invalid-case' }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should validate new incidentId when provided', async () => {
      mockPrismaService.document.findFirst.mockResolvedValue(existingDoc);
      mockPrismaService.case.findFirst.mockResolvedValue({ id: 'case-1' });
      mockPrismaService.incident.findFirst.mockResolvedValue(null);

      await expect(
        service.update('doc-1', { incidentId: 'invalid-incident' }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should allow clearing caseId by setting to empty string', async () => {
      mockPrismaService.document.findFirst.mockResolvedValue(existingDoc);
      mockPrismaService.document.update.mockResolvedValue({
        ...existingDoc,
        caseId: null,
        case: null,
      });

      const result = await service.update('doc-1', { caseId: '' }, 'user-1');

      expect(result.success).toBe(true);
    });
  });

  describe('delete', () => {
    it('refuses a file attached to the report of a processing step: it is removed through its step (found by Codex)', async () => {
      mockPrismaService.document.findFirst.mockResolvedValue({
        id: 'doc-att',
        title: 'Attached',
        originalName: 'a.pdf',
        deletedAt: null,
        procStepReportId: 'report-1',
      });
      mockPrismaService.document.update.mockClear();

      await expect(service.delete('doc-att', 'user-1')).rejects.toThrow(
        'An attachment of a step report is removed through its step',
      );
      expect(mockPrismaService.document.update).not.toHaveBeenCalled();
    });

    it('should soft delete document successfully', async () => {
      const existingDoc = {
        id: 'doc-1',
        title: 'Test Document',
        originalName: 'test.pdf',
        deletedAt: null,
      };

      mockPrismaService.document.findFirst.mockResolvedValue(existingDoc);
      mockPrismaService.document.update.mockResolvedValue({
        ...existingDoc,
        deletedAt: new Date(),
      });

      const result = await service.delete('doc-1', 'user-1');

      expect(result.success).toBe(true);
      expect(result.message).toBe('Xóa tài liệu thành công');
      const call = mockPrismaService.document.update.mock.calls[0] as [
        { where: { id: string }; data: { deletedAt: Date } },
      ];
      expect(call[0].where.id).toBe('doc-1');
      expect(call[0].data.deletedAt).toBeInstanceOf(Date);
      expect(mockAuditService.log).toHaveBeenCalled();
    });

    it('should throw NotFoundException for non-existent document', async () => {
      mockPrismaService.document.findFirst.mockResolvedValue(null);

      await expect(service.delete('non-existent', 'user-1')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('getDownloadInfo', () => {
    it('should return download info for existing file', async () => {
      const mockDocument = {
        id: 'doc-1',
        fileName: '1234567890-abcdef.pdf',
        originalName: 'test.pdf',
        mimeType: 'application/pdf',
        deletedAt: null,
      };

      mockPrismaService.document.findFirst.mockResolvedValue(mockDocument);

      jest.mocked(fs.existsSync).mockReturnValue(true);

      const result = await service.getDownloadInfo('doc-1');

      expect(result.success).toBe(true);
      expect(result.data.originalName).toBe('test.pdf');
      expect(result.data.mimeType).toBe('application/pdf');
    });

    it('should throw NotFoundException for non-existent document', async () => {
      mockPrismaService.document.findFirst.mockResolvedValue(null);

      await expect(service.getDownloadInfo('non-existent')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw NotFoundException when file not found on disk', async () => {
      const mockDocument = {
        id: 'doc-1',
        fileName: 'missing.pdf',
        originalName: 'test.pdf',
        mimeType: 'application/pdf',
        deletedAt: null,
      };

      mockPrismaService.document.findFirst.mockResolvedValue(mockDocument);

      jest.mocked(fs.existsSync).mockReturnValue(false);

      await expect(service.getDownloadInfo('doc-1')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('generateFileName', () => {
    it('should generate unique filename with timestamp and random', () => {
      const originalName = 'document.pdf';
      const fileName = service.generateFileName(originalName);

      expect(fileName).toMatch(/^\d+-[a-z0-9]+\.pdf$/);
      expect(fileName).not.toBe(originalName);
    });

    it('should preserve file extension', () => {
      const testCases = [
        { input: 'file.pdf', ext: '.pdf' },
        { input: 'image.jpg', ext: '.jpg' },
        { input: 'document.docx', ext: '.docx' },
      ];

      testCases.forEach(({ input, ext }) => {
        const fileName = service.generateFileName(input);
        expect(fileName.endsWith(ext)).toBe(true);
      });
    });
  });
});
