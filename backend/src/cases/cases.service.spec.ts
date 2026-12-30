import {
  ordinaryCaseAuthorityFixture,
  ordinaryCaseActorFixture,
} from './governance/case-ordinary-test.fixture';
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/**
 * CasesService Unit Tests
 * Coverage target: >= 80%
 *
 * Tests cover:
 *   - getList: pagination, search, filters
 *   - getById: found (with petitions) / not found
 *   - create: success without petition, success with petitionType (auto-create),
 *             invalid investigatorId, STT generation
 *   - update: success, not found, status change history,
 *             petitionType sync (update existing / create new)
 *   - delete: success, not found (soft delete)
 *   - getStatusHistory: returns history
 */

import { Test, TestingModule } from '@nestjs/testing';
import {
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { CaseOperationsService } from './governance/case-operations.service';
import { CasesService } from './cases.service';
import { OcrBinder } from '../ocr-import/binding/ocr-binder';
import { ProcessingOutboxService } from '../processing-flow/records/processing-outbox.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import {
  CaseStatus,
  PetitionStatus,
  CapDoToiPham,
  CaseProvenance,
  CaseType,
  LyDoTamDinhChiVuAn,
  Prisma,
  SubjectType,
} from '@prisma/client';
import { ROLE_NAMES } from '../common/constants/role.constants';
import { DocumentNumbersService } from '../document-numbers/document-numbers.service';
import { LIST_SUSPECT_NAMES_LIMIT } from './cases.constants';
import type { DataScope } from '../auth/services/unit-scope.service';
import type { CreateCaseDto } from './dto/create-case.dto';
import { CaseSourceCreationService } from '../case-child-access/case-source-creation.service';

// ─── Mocks ────────────────────────────────────────────────────────────────────

// Ordinary Case unit fixtures carry real active actor/Case permissions; governance capabilities remain absent.
const currentActor = {
  id: 'actor-001',
  isActive: true,
  canDispatch: true,
  role: {
    name: 'ADMIN',
    permissions: [
      { permission: { subject: 'Case', action: 'write', conditions: null } },
      { permission: { subject: 'Case', action: 'restore', conditions: null } },
      { permission: { subject: 'Case', action: 'read', conditions: null } },
      { permission: { subject: 'Case', action: 'edit', conditions: null } },
    ],
  },
};
const mockCase = {
  id: 'case-001',
  sensitivity: 'NORMAL',
  intakeStage: null,
  governanceRevision: 0,
  name: 'Vụ án tham nhũng',
  crime: 'Tham nhũng',
  status: CaseStatus.TIEP_NHAN,
  investigatorId: 'user-001',
  deadline: new Date('2026-06-01'),
  unit: 'Công an Quận 1',
  subjectsCount: 0,
  metadata: null,
  deletedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  investigator: {
    id: 'user-001',
    firstName: 'Nguyen',
    lastName: 'Van A',
    username: 'nguyenvana',
  },
};

const mockPetition = {
  id: 'petition-001',
  stt: 'DT-2026-00001',
  receivedDate: new Date(),
  senderName: 'Trần Thị Test',
  petitionType: 'Tố cáo',
  status: PetitionStatus.MOI_TIEP_NHAN,
  linkedCaseId: 'case-001',
  enteredById: 'actor-001',
  unit: 'Công an Quận 1',
  deletedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockPrisma = {
  ...ordinaryCaseAuthorityFixture(),
  $queryRaw: jest.fn().mockResolvedValue([]),
  featureFlag: { findUnique: jest.fn().mockResolvedValue({ enabled: false }) },
  caseHandoff: { findFirst: jest.fn().mockResolvedValue(null) },
  caseEvidenceHold: { count: jest.fn().mockResolvedValue(0) },
  case: {
    findMany: jest.fn(),
    groupBy: jest.fn(),
    count: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn().mockResolvedValue(mockCase),
    create: jest.fn(),
    update: jest.fn(),
  },
  petition: {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  user: {
    findUnique: jest.fn(),
    count: jest.fn().mockResolvedValue(1),
  },
  team: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  userTeam: {
    findFirst: jest.fn(),
  },
  caseStatusHistory: {
    findMany: jest.fn(),
    create: jest.fn(),
  },
  incident: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  // The edit runs with the register (BR-34): no ACTIVE entry follows it in these tests.
  stayEntry: { findMany: jest.fn().mockResolvedValue([]) },
  $transaction: jest.fn() as any,
};

// v0.31.0.2: SettingsService mock for THOI_HAN_XOA_VU_AN
const mockSettings = {
  getNumericValue: jest.fn().mockResolvedValue(72),
  // Kỳ thống kê: mặc định TAT_CA trong ca kiểm để các ca sẵn có vẫn chốt đúng thứ chúng
  // chốt (không có điều kiện ngày nào chen vào). Việc kỳ ĐƯỢC áp có ca kiểm riêng bên dưới.
  getKyThongKe: jest.fn().mockResolvedValue({
    ky: 'TAT_CA',
    truong: 'NGAY_TIEP_NHAN',
    tuNgay: null,
    denNgay: null,
  }),
};

// DocumentNumbersService mock — auto-generate codes for cases + auto-incidents
const mockDocNums = {
  commit: jest.fn().mockResolvedValue({
    number: 'HS-2026-001',
    logId: 'log-case-001',
    changed: false,
  }),
  commitWithTx: jest.fn().mockResolvedValue({
    number: 'HS-2026-001',
    logId: 'log-case-001',
    changed: false,
  }),
  updateLogDocumentId: jest.fn().mockResolvedValue(undefined),
};

const mockAudit = {
  log: jest.fn().mockResolvedValue(undefined),
  // v0.30: CASE_UPDATED now uses wrapUpdate to capture full before/after.
  wrapUpdate: jest.fn(
    async (opts: {
      fetchFn: () => Promise<unknown>;
      updateFn: () => Promise<unknown>;
      userId: string;
      action: string;
      subject: string;
      subjectId: string;
      meta?: { ipAddress?: string; userAgent?: string };
    }) => {
      await opts.fetchFn();
      const after = await opts.updateFn();
      await mockAudit.log({
        userId: opts.userId,
        action: opts.action,
        subject: opts.subject,
        subjectId: opts.subjectId,
        metadata: { before: {}, after: {} },
        ipAddress: opts.meta?.ipAddress,
        userAgent: opts.meta?.userAgent,
      });
      return after;
    },
  ),
};

const mockCaseSourceCreation = {
  execute: jest.fn(
    (
      input: { kind: 'Incident' | 'Petition'; sourceId: string },
      _actorId: string,
      handler: (
        tx: typeof mockPrisma,
        source: Record<string, unknown>,
        context: {
          enabled: boolean;
          scope: DataScope | null;
          prepare(
            data: Prisma.CaseUncheckedCreateInput,
          ): Promise<Prisma.CaseUncheckedCreateInput>;
        },
      ) => Promise<Record<string, unknown>>,
    ) =>
      mockPrisma.$transaction(async (tx: typeof mockPrisma) => {
        const source = await tx[
          input.kind === 'Incident' ? 'incident' : 'petition'
        ].findFirst({ where: { id: input.sourceId, deletedAt: null } });
        if (!source) throw new NotFoundException('Source not found');
        const caseRecord = await handler(
          tx,
          source as Record<string, unknown>,
          {
            enabled: false,
            scope: null,
            prepare: (data) => Promise.resolve(data),
          },
        );
        return { caseRecord, replayed: false };
      }) as unknown,
  ),
};

function findAuditAction(
  action: string,
): { action: string; metadata: unknown } | undefined {
  const calls = mockAudit.log.mock.calls as unknown[][];
  return calls
    .map((call) => call[0])
    .find(
      (entry): entry is { action: string; metadata: unknown } =>
        typeof entry === 'object' &&
        entry !== null &&
        'action' in entry &&
        entry.action === action &&
        'metadata' in entry,
    );
}

// ─── Test Suite ───────────────────────────────────────────────────────────────

// Scan-intake binder: a stand-in, its own behaviour is tested on PostgreSQL in ocr-import/binding.
const mockOcrBinder = {
  bindIfRequested: jest.fn().mockResolvedValue(undefined),
};

// Processing-flow outbox: a stand-in; the row it writes is tested on PostgreSQL in processing-flow/records.
const mockOutbox = { enqueue: jest.fn().mockResolvedValue(undefined) };

describe('CasesService', () => {
  let service: CasesService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CasesService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
        { provide: SettingsService, useValue: mockSettings }, // v0.31.0.2
        { provide: DocumentNumbersService, useValue: mockDocNums },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
        {
          provide: CaseSourceCreationService,
          useValue: mockCaseSourceCreation,
        },
        { provide: OcrBinder, useValue: mockOcrBinder },
        { provide: ProcessingOutboxService, useValue: mockOutbox },
      ],
    }).compile();

    service = module.get<CasesService>(CasesService);
    jest.clearAllMocks();
    mockPrisma.user.findUnique.mockResolvedValue(currentActor);
    mockPrisma.team.findFirst.mockResolvedValue({
      id: 'team-001',
      isActive: true,
    });
    mockPrisma.userTeam.findFirst.mockResolvedValue({
      teamId: 'team-001',
      userId: 'user-001',
    });
    mockPrisma.$queryRaw.mockResolvedValue([]);
    // Mặc định giao dịch chạy thẳng trên chính mock (update vụ án đi qua $transaction từ 19/09/2026). Ca nào
    // cần hành vi khác thì tự đặt lại.
    mockPrisma.$transaction.mockImplementation((fn: unknown) =>
      typeof fn === 'function'
        ? (fn as (tx: unknown) => unknown)(mockPrisma)
        : Promise.all(fn as unknown[]),
    );
  });

  describe('record review', () => {
    it('shows every high-confidence match when more than twenty share the same delegation identity', async () => {
      mockPrisma.case.findMany.mockResolvedValue(
        Array.from({ length: 21 }, (_, index) => ({
          id: `delegation-${index}`,
          name: 'Ủy thác Trần Văn An',
          caseCode: `UTDT-${index}`,
          status: CaseStatus.TIEP_NHAN,
        })),
      );
      const candidates = await service.findDuplicateCandidates(
        'Ủy thác Trần Văn An',
        CaseType.UY_THAC_DIEU_TRA,
      );
      expect(candidates).toHaveLength(21);
      expect(
        candidates.every((candidate) => candidate.confidence === 'HIGH'),
      ).toBe(true);
    });

    it('rechecks delegation duplicates before creating a new record', async () => {
      mockPrisma.case.findFirst.mockResolvedValue({
        ...mockCase,
        id: 'existing-1',
        sensitivity: 'NORMAL',
      });
      mockPrisma.case.findMany.mockResolvedValue([
        {
          id: 'existing-1',
          name: 'Ủy thác Trần Văn An',
          caseCode: 'UTDT-1',
          status: CaseStatus.TIEP_NHAN,
        },
      ]);
      await expect(
        service.create(
          {
            name: 'Ủy thác Trần Văn An',
            caseType: CaseType.UY_THAC_DIEU_TRA,
            caseProvenance: CaseProvenance.UY_THAC_DIEU_TRA,
          } as CreateCaseDto,
          'actor-001',
        ),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          code: 'DUPLICATE_REVIEW_REQUIRED',
        }),
      });
      expect(mockPrisma.case.create).not.toHaveBeenCalled();
    });

    it('applies the actor read scope to delegation duplicate candidates', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      const scope = {
        teamIds: ['delegation-team'],
        userIds: [],
        writableTeamIds: [],
        writableUserIds: [],
        isWardOfficer: true,
        canDispatch: false,
      } as DataScope;
      await service.findDuplicateCandidates(
        'Ủy thác A',
        CaseType.UY_THAC_DIEU_TRA,
        undefined,
        scope,
      );
      expect(mockPrisma.case.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: [
              { OR: [{ assignedTeamId: { in: ['delegation-team'] } }] },
              { sensitivity: 'NORMAL', id: { notIn: [] } },
            ],
          }),
        }),
      );
    });

    it.each([CaseType.REGULAR, CaseType.UY_THAC_DIEU_TRA])(
      'keeps %s suggestions within the requested case type',
      async (caseType) => {
        mockPrisma.case.groupBy.mockResolvedValue([
          { name: 'Trần Văn An', _count: { _all: 2 } },
        ]);
        const result = await service.findNameSuggestions('tran', caseType);
        expect(result).toEqual([{ name: 'Trần Văn An', count: 2 }]);
        expect(mockPrisma.case.groupBy).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({
              deletedAt: null,
              caseType,
              nameBd: { contains: 'tran' },
            }),
          }),
        );
      },
    );

    it('excludes the edited delegation and never mixes regular cases', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      await service.findDuplicateCandidates(
        'Ủy thác A',
        CaseType.UY_THAC_DIEU_TRA,
        'case-current',
      );
      expect(mockPrisma.case.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            deletedAt: null,
            caseType: CaseType.UY_THAC_DIEU_TRA,
            id: { not: 'case-current' },
          }),
          take: 20,
        }),
      );
    });

    it('flags an exact delegation decision number even when the names differ', async () => {
      mockPrisma.case.findMany.mockResolvedValue([
        {
          id: 'existing-delegation',
          name: 'Different subject',
          caseCode: 'UTDT-002',
          soQuyetDinhUyThac: '58/QD-2026',
          status: CaseStatus.TIEP_NHAN,
        },
      ]);
      const result = await service.findDuplicateCandidates(
        'Another subject',
        CaseType.UY_THAC_DIEU_TRA,
        undefined,
        undefined,
        '58/QD-2026',
      );
      expect(mockPrisma.case.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            caseType: CaseType.UY_THAC_DIEU_TRA,
            OR: [
              { nameBd: { contains: 'another subject' } },
              { soQuyetDinhUyThac: '58/QD-2026' },
            ],
          }),
        }),
      );
      expect(result).toEqual([
        expect.objectContaining({
          id: 'existing-delegation',
          confidence: 'HIGH',
          reasons: ['DECISION_NUMBER_MATCH'],
        }),
      ]);
    });

    it('returns an older exact case before newer partial-name candidates', async () => {
      mockPrisma.case.findMany.mockImplementation(
        ({ where }: { where: { nameBd?: { equals?: string } } }) =>
          Promise.resolve(
            where.nameBd?.equals
              ? [{ id: 'exact-older', name: 'Trần Văn An', caseCode: 'VA-OLD' }]
              : Array.from({ length: 20 }, (_, index) => ({
                  id: `partial-${index}`,
                  name: `Vụ Trần Văn An ${index}`,
                  caseCode: `VA-${index}`,
                })),
          ),
      );
      const candidates = await service.findDuplicateCandidates(
        'Trần Văn An',
        CaseType.REGULAR,
      );
      expect(candidates[0]).toMatchObject({
        id: 'exact-older',
        confidence: 'HIGH',
      });
      expect(candidates).toHaveLength(20);
    });
  });

  // ── getList ────────────────────────────────────────────────────────────────

  describe('getList', () => {
    // ── Bộ lọc theo kiểu hệ cũ (25/08/2026) ───────────────────────────────
    it('lọc theo mã vụ án nhận CẢ HAI dạng', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({ stt: '26-9893' });

      const { where } = mockPrisma.case.findMany.mock.calls[0][0];
      // Vụ án lưu mã ở `caseCode`, không phải `stt`. Từ 15/09/2026 tham số cũ đi qua thẻ `stt`
      // (cùng luật biến thể) — điều kiện nằm trong AND, không gán thẳng `where.caseCode`.
      expect(where.caseCode).toBeUndefined();
      // Dạng ngắn "26-9893" là chuỗi con của mã lưu "2026-9893" — so chứa ra được, không cần biến thể.
      expect(where.AND).toContainEqual({
        caseCode: { contains: '26-9893', mode: 'insensitive' },
      });
    });

    it('lọc theo STT cũ và cán bộ nhập', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({ sttCu: '1253', createdById: 'user-9' });

      const { where } = mockPrisma.case.findMany.mock.calls[0][0];
      expect(where.AND).toContainEqual({
        sttCu: { contains: '1253', mode: 'insensitive' },
      });
      // "Cán bộ nhập" ở Vụ án là người tạo — cột `createdById`, đã có chỉ mục.
      expect(where.createdById).toBe('user-9');
    });

    it('ô lọc để trống thì KHÔNG thêm điều kiện', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({ stt: '  ', sttCu: '', createdById: '' });

      const { where } = mockPrisma.case.findMany.mock.calls[0][0];
      expect(where.caseCode).toBeUndefined();
      expect(where.sttCu).toBeUndefined();
      expect(where.createdById).toBeUndefined();
      expect(where.AND).toEqual([{ sensitivity: 'NORMAL', id: { notIn: [] } }]);
    });

    it('trả về tóm tắt nội dung — cột hệ cũ mà danh sách Vụ án đang thiếu', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({});

      const { select } = mockPrisma.case.findMany.mock.calls[0][0];
      // `moTaChiTiet` phủ 98% vụ án di trú nhưng API danh sách chưa hề trả về.
      expect(select.moTaChiTiet).toBe(true);
      expect(select.sttCu).toBe(true);
    });

    it('trả về Nguồn đơn và Kết quả xử lý — hai cột hệ cũ còn thiếu ở Vụ án', async () => {
      // Đối chiếu ba ảnh hệ cũ anh gửi 25/08/2026: bảng Vụ án có hai cột này. Độ phủ dữ liệu
      // thật: `nguonDon` 89,9% (3.038/3.380) — đáng hiện; `ketQuaXuLyKhac` chỉ 6,6%
      // (222/3.380) — hiện vì hệ cũ có, và ảnh anh gửi cũng đang trống ở cột ấy.
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({});

      const { select } = mockPrisma.case.findMany.mock.calls[0][0];
      expect(select.nguonDon).toBe(true);
      expect(select.ketQuaXuLyKhac).toBe(true);
    });

    // ── Ô hệ cũ trên form phải THẬT SỰ đi xuống cơ sở dữ liệu ─────────────────
    //
    // Bộ ca kiểm của `legacyFormParityData` là hàm thuần: nó vẫn xanh kể cả khi service
    // quên nối vào. Hai ca dưới đây đặt đúng tầng — khẳng định service truyền dữ liệu ấy
    // xuống Prisma ở CẢ nhánh tạo mới lẫn nhánh chỉnh sửa.
    it('trả về danh sách bị can — cột "Đối tượng bị can" của bảng Vụ án hệ cũ', async () => {
      // Hệ cũ (/VuAn) có cột "Đối tượng bị can" ở vị trí thứ 3. Hệ mới chưa trả dữ liệu
      // này ở API danh sách nên cột không dựng được. Lấy từ bảng Subject (type SUSPECT),
      // giới hạn 5 tên để không phình payload; số dư hiển thị bằng `subjectsCount`.
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({});

      const { select } = mockPrisma.case.findMany.mock.calls[0][0];
      expect(select.subjects).toEqual({
        select: { id: true, fullName: true },
        where: { type: SubjectType.SUSPECT, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        take: LIST_SUSPECT_NAMES_LIMIT,
      });
      // Tổng số bị can phải ĐẾM ĐÚNG cùng điều kiện, không mượn cột `subjectsCount` — cột ấy
      // do cán bộ tự nhập và đếm cả bị hại lẫn nhân chứng.
      expect(select._count).toEqual({
        select: {
          subjects: { where: { type: SubjectType.SUSPECT, deletedAt: null } },
        },
      });
    });

    // ── Thứ tự sắp xếp ────────────────────────────────────────────────────
    // Ca kiểm ĐẶT ĐÚNG TẦNG: bộ ca kiểm của buildListOrderBy là hàm thuần, nó vẫn
    // xanh kể cả khi service quên nối vào. Ca dưới đây khẳng định service THẬT SỰ
    // truyền mệnh đề sắp xếp mới xuống Prisma.
    it('mặc định sắp theo Ngày đề xuất giảm dần, cùng ngày theo STT giảm dần, rỗng xuống cuối', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({});

      const { orderBy } = mockPrisma.case.findMany.mock.calls[0][0];
      // NULLS LAST: Postgres mặc định NULLS FIRST ở chiều DESC, nên thiếu bước này
      // thì hồ sơ KHÔNG có ngày sẽ nổi lên đầu — đúng thứ cần tránh.
      // 19/09/2026: anh yêu cầu ba màn mặc định sắp theo NGÀY ĐỀ XUẤT giảm dần (thay mặc định STT
      // của 27/08). Cùng ngày thì STT giảm dần (cột SỐ `sttSort`), rồi `id` để phân trang ổn định.
      expect(orderBy.slice(0, 2)).toEqual([
        { ngayDeXuat: { sort: 'desc', nulls: 'last' } },
        { sttSort: { sort: 'desc', nulls: 'last' } },
      ]);
      expect(orderBy[orderBy.length - 1]).toEqual({ id: 'desc' });
    });

    it('tên cột tuỳ tiện KHÔNG đi vào truy vấn', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({ sortBy: 'passwordHash' });

      const { orderBy } = mockPrisma.case.findMany.mock.calls[0][0];
      expect(JSON.stringify(orderBy)).not.toContain('passwordHash');
    });

    it('should return paginated results', async () => {
      mockPrisma.case.findMany.mockResolvedValue([mockCase]);
      mockPrisma.case.count.mockResolvedValue(1);

      const result = await service.getList({ limit: 20, offset: 0 });

      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.page).toBe(1);
      expect(result.pageSize).toBe(20);
    });

    it('returns quyenGhi for every list row from the same write-scope rule as detail', async () => {
      mockPrisma.case.findMany.mockResolvedValue([
        mockCase,
        {
          ...mockCase,
          id: 'case-read-only',
          investigator: { ...mockCase.investigator, id: 'other-user' },
        },
      ]);
      mockPrisma.case.count.mockResolvedValue(2);
      const scope: DataScope = {
        userIds: ['user-001', 'other-user'],
        teamIds: [],
        writableUserIds: ['user-001'],
        writableTeamIds: [],
      };

      const result = await service.getList({}, scope);

      expect(
        result.data.map((row) => ({ id: row.id, quyenGhi: row.quyenGhi })),
      ).toEqual([
        { id: 'case-001', quyenGhi: true },
        { id: 'case-read-only', quyenGhi: false },
      ]);
    });

    /** `search` cũ đi qua thẻ "tất cả các cột" (cột ghép bỏ dấu) — không còn `where.OR` chép tay. */
    it('search cũ → thẻ tất cả các cột, không OR chép tay', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({ search: 'tham nhũng' });

      const { where } = mockPrisma.case.findMany.mock.calls[0][0];
      expect(where.OR).toBeUndefined();
      expect(JSON.stringify(where.AND)).toContain(
        '"timKiemBd":{"contains":"tham nhung"}',
      );
    });

    it('should filter by status', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({ status: CaseStatus.DANG_DIEU_TRA });

      expect(mockPrisma.case.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: CaseStatus.DANG_DIEU_TRA }),
        }),
      );
    });

    /** Drill-down thẻ thống kê: thẻ "Đang điều tra" gộp 6 trạng thái. */
    it('lọc theo statusGroup → where.status = { in: [...] }', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({ statusGroup: 'da-ket-luan' });

      expect(mockPrisma.case.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: { in: [CaseStatus.DA_KET_LUAN, CaseStatus.DA_LUU_TRU] },
          }),
        }),
      );
    });

    it('có CẢ statusGroup lẫn status → NHÓM thắng', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({
        statusGroup: 'dinh-chi',
        status: CaseStatus.DANG_DIEU_TRA,
      });

      expect(mockPrisma.case.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: { in: [CaseStatus.DINH_CHI] },
          }),
        }),
      );
    });

    it('[P1] statusGroup leo prototype (constructor) → BỎ QUA, không lọt xuống Prisma', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({ statusGroup: '__proto__' });

      const callArgs = mockPrisma.case.findMany.mock.calls[0][0];
      expect(callArgs.where.status).toBeUndefined();
    });

    it('lọc "Tội danh" (charges) — trước đây gửi lên là 400 vì DTO thiếu field', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({ charges: 'trộm cắp' });

      // Từ 15/09/2026 đi qua thẻ Tội danh (cột bóng `crime_bd`, gõ không dấu vẫn ra).
      const { where } = mockPrisma.case.findMany.mock.calls[0][0];
      expect(where.crime).toBeUndefined();
      expect(JSON.stringify(where.AND)).toContain(
        '"crimeBd":{"contains":"trom cap"}',
      );
    });

    /**
     * [P1] `overdue` trước đây GÁN ĐÈ `where.status`, xoá sổ điều kiện nhóm đặt trước đó.
     * Hệ quả: thẻ "Tạm đình chỉ" hiện 3, bấm vào ra MỌI hồ sơ quá hạn chưa kết thúc —
     * đúng cái bất biến "số thẻ = số dòng" mà tính năng này sinh ra để bảo đảm.
     */
    it('[P1] overdue + statusGroup → GIỮ cả hai điều kiện, không xoá nhóm', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({ overdue: true, statusGroup: 'tam-dinh-chi' });

      const where = mockPrisma.case.findMany.mock.calls[0][0].where;
      expect(where.status.in).toEqual([CaseStatus.TAM_DINH_CHI]);
      expect(where.status.notIn).toEqual(
        expect.arrayContaining([CaseStatus.DA_KET_LUAN, CaseStatus.DA_LUU_TRU]),
      );
      expect(where.deadline).toEqual({ lt: expect.any(Date) });
    });

    it('[P1] overdue + status đơn lẻ → giữ cả hai (equals + notIn)', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({
        overdue: true,
        status: CaseStatus.DANG_DIEU_TRA,
      });

      const where = mockPrisma.case.findMany.mock.calls[0][0].where;
      expect(where.status.equals).toBe(CaseStatus.DANG_DIEU_TRA);
      expect(where.status.notIn).toBeDefined();
    });

    it('should filter overdue cases', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({ overdue: true });

      expect(mockPrisma.case.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            deadline: { lt: expect.any(Date) },
            status: {
              notIn: [
                CaseStatus.DA_KET_LUAN,
                CaseStatus.DA_LUU_TRU,
                CaseStatus.DINH_CHI,
                // Thêm 30/08/2026: vụ án đã chuyển đơn vị khác thì đơn vị này hết việc. Đếm nó
                // là còn tồn quá hạn là quy trách nhiệm cho người không còn giữ hồ sơ.
                CaseStatus.DA_CHUYEN_DON_VI,
                // Đợt hai 30/08/2026: vụ án đã nhập vào vụ khác hoặc chuyển xử phạt hành chính
                // thì cũng hết việc ở đây — đếm là còn tồn quá hạn là quy trách nhiệm cho người
                // không còn giữ hồ sơ.
                CaseStatus.DA_NHAP_VU_KHAC,
                CaseStatus.CHUYEN_XPHC,
              ],
            },
          }),
        }),
      );
    });

    it('filters by ngayTiepNhan range when ngayTiepNhanFrom and ngayTiepNhanTo provided', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({
        ngayTiepNhanFrom: '2026-01-01',
        ngayTiepNhanTo: '2026-03-31',
        caseType: 'UY_THAC_DIEU_TRA' as any,
      });

      const whereArg = mockPrisma.case.findMany.mock.calls[0][0].where;
      expect(whereArg.ngayTiepNhan).toMatchObject({
        gte: new Date('2026-01-01'),
        lte: new Date('2026-03-31T23:59:59Z'),
      });
    });

    /**
     * `investigatorName` cũ đi qua thẻ Điều tra viên: cột bóng họ tên bỏ dấu (gồm cả tài khoản —
     * ô lọc hứa "Tên hoặc username" mà bản cũ chỉ so họ/tên), nằm trong AND.
     */
    it('investigatorName cũ → thẻ Điều tra viên qua quan hệ, không gán where.investigator', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);

      await service.getList({
        investigatorName: 'Nguyễn',
        caseType: 'UY_THAC_DIEU_TRA' as any,
      });

      const whereArg = mockPrisma.case.findMany.mock.calls[0][0].where;
      expect(whereArg.investigator).toBeUndefined();
      const json = JSON.stringify(whereArg.AND);
      expect(json).toContain('"investigator"');
      expect(json).toContain('"hoTenBd":{"contains":"nguyen"}');
    });

    describe('thẻ tìm kiếm tk (Vụ án)', () => {
      const whereCuaLanGoi = (): Record<string, unknown> =>
        mockPrisma.case.findMany.mock.calls[0][0].where as Record<
          string,
          unknown
        >;

      beforeEach(() => {
        mockPrisma.case.findMany.mockResolvedValue([]);
        mockPrisma.case.count.mockResolvedValue(0);
      });

      it('thẻ Tên cá nhân… lọc cột bóng tenCungCapBd (cột màn hình hiện, không phải name)', async () => {
        await service.getList({ tk: ['nguoiGui~Lê Bình'] } as never);
        expect(whereCuaLanGoi().AND).toContainEqual({
          OR: [
            { tenCungCapBd: { contains: 'le binh' } },
            {
              tenCungCapBd: null,
              tenCungCap: { contains: 'Lê Bình', mode: 'insensitive' },
            },
          ],
        });
      });

      it('thẻ Đối tượng bị can lọc subjects.some loại SUSPECT, bỏ đã xoá', async () => {
        await service.getList({ tk: ['doiTuongBiCan~Hùng'] } as never);
        const json = JSON.stringify(whereCuaLanGoi().AND);
        expect(json).toContain('"subjects":{"some":{');
        expect(json).toContain('"type":"SUSPECT"');
        expect(json).toContain('"fullNameBd":{"contains":"hung"}');
      });

      it('thẻ Đơn vị giao (trường có @map) lọc qua field Prisma donViGiaoBd', async () => {
        await service.getList({
          tk: ['donViGiao~Công an Quận 1'],
          caseType: 'UY_THAC_DIEU_TRA',
        } as never);
        expect(JSON.stringify(whereCuaLanGoi().AND)).toContain(
          '"donViGiaoBd":{"contains":"cong an quan 1"}',
        );
      });

      it('khoá thẻ lạ → 400, không truy vấn', async () => {
        await expect(
          service.getList({ tk: ['khongCo~x'] } as never),
        ).rejects.toThrow(BadRequestException);
        expect(mockPrisma.case.findMany).not.toHaveBeenCalled();
      });

      it('thẻ ngày → bỏ kỳ thống kê mặc định', async () => {
        mockSettings.getKyThongKe.mockResolvedValueOnce({
          ky: 'THANG_HIEN_TAI',
          truong: 'NGAY_TIEP_NHAN',
          tuNgay: '2026-09-01',
          denNgay: '2026-09-30',
        });
        await service.getList({ tk: ['ngayDeXuat~2019'] } as never);
        expect(whereCuaLanGoi().ngayDeXuat).toBeUndefined();
      });

      // The dashboard counts a queue over every case of it, whatever its date: the list the count leads to must too.
      it('a governance queue is listed over every period, not the default one', async () => {
        mockSettings.getKyThongKe.mockResolvedValueOnce({
          ky: 'THANG_HIEN_TAI',
          truong: 'NGAY_TIEP_NHAN',
          tuNgay: '2026-09-01',
          denNgay: '2026-09-30',
        });
        const queue = jest
          .spyOn(CaseOperationsService.prototype, 'caseFilters')
          .mockResolvedValueOnce({ id: { in: ['case-1'] } });
        await service.getList({ governanceQueue: 'review' } as never);
        const where = JSON.stringify(whereCuaLanGoi());
        expect(where).toContain('case-1');
        expect(where).not.toContain('ngayDeXuat');
        queue.mockRestore();
      });

      it('thẻ + phạm vi dữ liệu cùng nằm trong AND', async () => {
        await service.getList(
          { tk: ['nguoiGui~An'] } as never,
          {
            userIds: ['user-001'],
            teamIds: ['team-a'],
            writableTeamIds: ['team-a'],
            writableUserIds: ['user-001'],
          } as never,
        );
        const json = JSON.stringify(whereCuaLanGoi().AND);
        expect(json).toContain('tenCungCapBd');
        expect(json).toContain('team-a');
      });
    });
  });

  // ── getById ────────────────────────────────────────────────────────────────

  describe('getById', () => {
    it('should return case with petitions', async () => {
      mockPrisma.case.findFirst.mockResolvedValue({
        ...mockCase,
        petitions: [mockPetition],
      });

      const result = await service.getById('case-001');

      expect(result.success).toBe(true);
      expect(result.data.id).toBe('case-001');
      expect(result.data.petitions).toHaveLength(1);
      expect(mockPrisma.case.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          include: expect.objectContaining({
            petitions: expect.any(Object),
          }),
        }),
      );
    });

    /**
     * Ô hệ cũ trên form phải đi xuống cơ sở dữ liệu khi SỬA hồ sơ.
     *
     * Đây là nửa dễ quên: hồ sơ di trú từ hệ cũ hầu như chỉ được SỬA, không tạo mới. Nối
     * thiếu ở nhánh này thì cán bộ gõ vào ô rồi bấm Lưu, màn hình báo thành công, mà dữ
     * liệu không đi đâu cả.
     */
    it('ô hệ cũ trên form đi xuống Prisma khi sửa hồ sơ', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(mockCase);
      mockPrisma.case.update.mockResolvedValue(mockCase);

      await service.update(
        'case-001',
        {
          soQDKhongKhoiTo: '05/QĐ-KKT',
          ngayQDKhongKhoiTo: '2026-08-03T00:00:00.000Z',
          lyDoKhongKhoiTo: ['khong_co_su_viec'],
          vuViecTamDungTruoc2015: true,
          vatChungMoTa: '01 điện thoại iPhone 13',
        } as never,
        'actor-001',
      );

      const updateFn = mockAudit.wrapUpdate.mock.calls.at(-1)![0].updateFn;
      await updateFn();
      const { data } = mockPrisma.case.update.mock.calls.at(-1)![0];

      expect(data.soQDKhongKhoiTo).toBe('05/QĐ-KKT');
      expect(data.ngayQDKhongKhoiTo).toEqual(
        new Date('2026-08-03T00:00:00.000Z'),
      );
      expect(data.lyDoKhongKhoiTo).toEqual(['khong_co_su_viec']);
      expect(data.vuViecTamDungTruoc2015).toBe(true);
      expect(data.vatChungMoTa).toBe('01 điện thoại iPhone 13');
    });

    it('should throw NotFoundException when case not found', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(null);

      await expect(service.getById('nonexistent')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ── create ─────────────────────────────────────────────────────────────────

  describe('create', () => {
    it('should create case without petition when no petitionType', async () => {
      const tx = {
        user: mockPrisma.user,
        caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
        caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
        $queryRaw: mockPrisma.$queryRaw,
        featureFlag: mockPrisma.featureFlag,
        caseHandoff: mockPrisma.caseHandoff,
        caseEvidenceHold: mockPrisma.caseEvidenceHold,
        case: { create: jest.fn().mockResolvedValue(mockCase) },
        incident: {
          findFirst: jest.fn().mockResolvedValue(null),
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
        },
        documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
      };
      mockPrisma.$transaction.mockImplementation(
        (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
      );

      const result = await service.create(
        {
          name: 'Vụ án test',
          crime: 'Tham nhũng',
          unit: 'Công an Quận 1',
          caseProvenance: CaseProvenance.DIRECT_DISCOVERY, // v0.37.2 required
        },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(result.data.name).toBe('Vụ án tham nhũng');
      expect(tx.case.create).toHaveBeenCalled();
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CASE_CREATED' }),
      );
      expect(mockPrisma.$transaction).toHaveBeenCalled();
    });

    // v0.37.1 — REMOVED tests:
    // - 'should auto-create petition when petitionType is in metadata'
    // - 'should generate STT with correct format DT-YYYY-NNNNN'
    // - 'should increment STT from last existing petition'
    // - 'should use "Chưa xác định" when reporter is empty'
    // Reason: Auto-create phantom Petition removed (provenance violation per BLTTHS Đ.143).
    // Replaced by compat shim + caseProvenance model in 'v0.37.1 create with caseProvenance' describe block below.
    // STT generation moved out of cases.service.create flow; generateStt() still exists for direct Petition creation.

    it('should throw BadRequestException for invalid investigatorId', async () => {
      mockPrisma.user.findUnique.mockImplementation(
        ({ where }: { where: { id: string } }) =>
          Promise.resolve(
            where.id === 'invalid-user'
              ? null
              : ordinaryCaseActorFixture('actor-001'),
          ),
      );

      await expect(
        service.create(
          {
            name: 'Test',
            investigatorId: 'invalid-user',
            caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
          },
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('binds the scan session the form was filled from, inside the same transaction as the case', async () => {
      const tx = {
        user: mockPrisma.user,
        caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
        caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
        $queryRaw: mockPrisma.$queryRaw,
        featureFlag: mockPrisma.featureFlag,
        caseHandoff: mockPrisma.caseHandoff,
        caseEvidenceHold: mockPrisma.caseEvidenceHold,
        case: {
          create: jest.fn().mockResolvedValue({ ...mockCase, id: 'case-new' }),
        },
        incident: {
          findFirst: jest.fn().mockResolvedValue(null),
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
        },
        documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
      };
      mockPrisma.$transaction.mockImplementation(
        (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      );

      await service.create(
        {
          name: 'Test',
          caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
          ocrPhienId: 'sess-1',
          ocrPhienBan: 'ana-1',
        },
        'actor-001',
      );

      expect(mockOcrBinder.bindIfRequested).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ ocrPhienId: 'sess-1', ocrPhienBan: 'ana-1' }),
        { entity: 'CASE', recordId: 'case-new', userId: 'actor-001' },
      );
    });

    it('asks for the processing flow inside the same transaction as a case saved from scratch', async () => {
      const tx = {
        user: mockPrisma.user,
        caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
        caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
        $queryRaw: mockPrisma.$queryRaw,
        featureFlag: mockPrisma.featureFlag,
        caseHandoff: mockPrisma.caseHandoff,
        caseEvidenceHold: mockPrisma.caseEvidenceHold,
        case: {
          create: jest.fn().mockResolvedValue({ ...mockCase, id: 'case-new' }),
        },
        incident: {
          findFirst: jest.fn().mockResolvedValue(null),
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
        },
        documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
      };
      mockPrisma.$transaction.mockImplementation(
        (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      );

      await service.create(
        { name: 'Test', caseProvenance: CaseProvenance.DIRECT_DISCOVERY },
        'actor-001',
      );

      expect(mockOutbox.enqueue).toHaveBeenCalledTimes(1);
      expect(mockOutbox.enqueue).toHaveBeenCalledWith(
        tx,
        'CASE',
        'case-new',
        'CREATED',
      );
    });

    it('does not create the case when the outbox row cannot be written', async () => {
      const tx = {
        user: mockPrisma.user,
        caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
        caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
        $queryRaw: mockPrisma.$queryRaw,
        featureFlag: mockPrisma.featureFlag,
        caseHandoff: mockPrisma.caseHandoff,
        caseEvidenceHold: mockPrisma.caseEvidenceHold,
        case: { create: jest.fn().mockResolvedValue(mockCase) },
        incident: {
          findFirst: jest.fn().mockResolvedValue(null),
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
        },
        documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
      };
      mockPrisma.$transaction.mockImplementation(
        (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      );
      mockOutbox.enqueue.mockRejectedValueOnce(new Error('OUTBOX_DOWN'));

      await expect(
        service.create(
          { name: 'Test', caseProvenance: CaseProvenance.DIRECT_DISCOVERY },
          'actor-001',
        ),
      ).rejects.toThrow('OUTBOX_DOWN');
    });

    it('does not create the case when the session cannot be bound', async () => {
      const tx = {
        user: mockPrisma.user,
        caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
        caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
        $queryRaw: mockPrisma.$queryRaw,
        featureFlag: mockPrisma.featureFlag,
        caseHandoff: mockPrisma.caseHandoff,
        caseEvidenceHold: mockPrisma.caseEvidenceHold,
        case: { create: jest.fn().mockResolvedValue(mockCase) },
        incident: {
          findFirst: jest.fn().mockResolvedValue(null),
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
        },
        documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
      };
      mockPrisma.$transaction.mockImplementation(
        (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      );
      mockOcrBinder.bindIfRequested.mockRejectedValueOnce(
        new Error('OCR_SESSION_CLOSED'),
      );

      await expect(
        service.create(
          {
            name: 'Test',
            caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
            ocrPhienId: 's',
          },
          'actor-001',
        ),
      ).rejects.toThrow('OCR_SESSION_CLOSED');
    });

    it('should set default status to TIEP_NHAN', async () => {
      const tx = {
        user: mockPrisma.user,
        caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
        caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
        $queryRaw: mockPrisma.$queryRaw,
        featureFlag: mockPrisma.featureFlag,
        caseHandoff: mockPrisma.caseHandoff,
        caseEvidenceHold: mockPrisma.caseEvidenceHold,
        case: { create: jest.fn().mockResolvedValue(mockCase) },
        incident: {
          findFirst: jest.fn().mockResolvedValue(null),
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
        },
        documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
      };
      mockPrisma.$transaction.mockImplementation(
        (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
      );

      await service.create(
        { name: 'Test', caseProvenance: CaseProvenance.DIRECT_DISCOVERY },
        'actor-001',
      );

      expect(tx.case.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: CaseStatus.TIEP_NHAN,
          }),
        }),
      );
    });

    /**
     * ĐẢO quyết định v0.68 (UY_THAC_DIEU_TRA dùng docType 'UTDT' riêng).
     *
     * Lý do: `cases.caseCode` là @unique trên TOÀN bảng — vụ án và ủy thác dùng chung MỘT
     * không gian mã. Cấp số từ hai bộ đếm độc lập vào một không gian duy nhất là sai về cấu
     * trúc; nó chỉ chưa vỡ vì tiền tố `VA-` và `UTDT-` làm hai chuỗi khác nhau. Bỏ tiền tố
     * để thống nhất `năm-stt` là gỡ đúng thứ đang che lỗi ấy.
     *
     * Dữ liệu thật ủng hộ: 1.611/1.632 hồ sơ ủy thác đã mang mã `năm-stt`, chỉ 21 hồ sơ còn
     * tiền tố. Bộ đếm UTDT kỳ 2026 đang là 0 — nếu đổi định dạng mà vẫn để nó cấp số riêng
     * thì hồ sơ ủy thác đầu tiên sẽ đòi `2026-1`, đâm thẳng vào mã đã có.
     */
    it('dùng docType CASE cho ủy thác — một không gian mã thì một bộ đếm', async () => {
      const tx = {
        user: mockPrisma.user,
        caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
        caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
        $queryRaw: mockPrisma.$queryRaw,
        featureFlag: mockPrisma.featureFlag,
        caseHandoff: mockPrisma.caseHandoff,
        caseEvidenceHold: mockPrisma.caseEvidenceHold,
        case: {
          create: jest.fn().mockResolvedValue({
            ...mockCase,
            caseProvenance: 'UY_THAC_DIEU_TRA',
          }),
        },
        incident: {
          findFirst: jest.fn().mockResolvedValue(null),
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
        },
        documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
      };
      mockPrisma.$transaction.mockImplementation(
        (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
      );

      await service.create(
        {
          name: 'Ủy thác điều tra test',
          caseProvenance: CaseProvenance.UY_THAC_DIEU_TRA,
        },
        'actor-001',
      );

      expect(mockDocNums.commitWithTx).toHaveBeenCalledWith(
        'CASE',
        expect.anything(),
        expect.anything(),
      );
      expect(mockDocNums.commitWithTx).not.toHaveBeenCalledWith(
        'UTDT',
        expect.anything(),
        expect.anything(),
      );
    });

    it('uses CASE docType for non-UTDT provenance', async () => {
      const tx = {
        user: mockPrisma.user,
        caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
        caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
        $queryRaw: mockPrisma.$queryRaw,
        featureFlag: mockPrisma.featureFlag,
        caseHandoff: mockPrisma.caseHandoff,
        caseEvidenceHold: mockPrisma.caseEvidenceHold,
        case: { create: jest.fn().mockResolvedValue(mockCase) },
        incident: {
          findFirst: jest.fn().mockResolvedValue(null),
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
        },
        documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
      };
      mockPrisma.$transaction.mockImplementation(
        (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
      );

      await service.create(
        {
          name: 'Vụ án bình thường',
          caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
        },
        'actor-001',
      );

      expect(mockDocNums.commitWithTx).toHaveBeenCalledWith(
        'CASE',
        expect.anything(),
        expect.anything(),
      );
    });
  });

  // ── v0.37.1 — Provenance model ────────────────────────────────────────────
  describe('v0.37.1 create with caseProvenance', () => {
    const baseProvenanceDto = {
      name: 'Vụ án provenance test',
      unit: 'Công an Quận 1',
    };

    it('FROM_PETITION: creates Case and updates Petition.linkedCaseId atomically', async () => {
      const petitionUpdatedAt = new Date('2026-05-22T10:00:00.000Z');
      const existingPetition = {
        ...mockPetition,
        id: 'pet-source',
        linkedCaseId: null,
        updatedAt: petitionUpdatedAt,
      };
      const newCase = {
        ...mockCase,
        id: 'case-new',
        linkedPetitionId: 'pet-source',
      };

      mockPrisma.$transaction.mockImplementation(
        (fn: (tx: unknown) => Promise<unknown>) => {
          const tx = {
            user: mockPrisma.user,
            caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
            caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
            $queryRaw: mockPrisma.$queryRaw,
            featureFlag: mockPrisma.featureFlag,
            caseHandoff: mockPrisma.caseHandoff,
            caseEvidenceHold: mockPrisma.caseEvidenceHold,
            case: { create: jest.fn().mockResolvedValue(newCase) },
            petition: {
              findFirst: jest.fn().mockResolvedValue(existingPetition),
              update: jest.fn().mockResolvedValue({
                ...existingPetition,
                linkedCaseId: 'case-new',
              }),
            },
            documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
          };
          return fn(tx);
        },
      );

      const result = await service.create(
        {
          ...baseProvenanceDto,
          caseProvenance: CaseProvenance.FROM_PETITION,
          linkedPetitionId: 'pet-source',
          expectedPetitionUpdatedAt: petitionUpdatedAt.toISOString(),
        },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(mockCaseSourceCreation.execute).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'Petition', sourceId: 'pet-source' }),
        'actor-001',
        expect.any(Function),
      );
      expect(mockPrisma.$transaction).toHaveBeenCalled();
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CASE_CREATED' }),
        expect.anything(),
      );
      // Critically: should NOT log PETITION_AUTO_CREATED — no phantom Petition
      expect(mockAudit.log).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: 'PETITION_AUTO_CREATED' }),
      );
    });

    it('FROM_PETITION: throws NotFoundException when Petition not found or out of scope', async () => {
      mockPrisma.$transaction.mockImplementation(
        (fn: (tx: unknown) => Promise<unknown>) => {
          const tx = {
            user: mockPrisma.user,
            caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
            caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
            $queryRaw: mockPrisma.$queryRaw,
            featureFlag: mockPrisma.featureFlag,
            caseHandoff: mockPrisma.caseHandoff,
            caseEvidenceHold: mockPrisma.caseEvidenceHold,
            case: { create: jest.fn() },
            petition: {
              findFirst: jest.fn().mockResolvedValue(null), // not found OR out of scope
              update: jest.fn(),
            },
            documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
          };
          return fn(tx);
        },
      );

      await expect(
        service.create(
          {
            ...baseProvenanceDto,
            caseProvenance: CaseProvenance.FROM_PETITION,
            linkedPetitionId: 'pet-out-of-scope',
            expectedPetitionUpdatedAt: new Date().toISOString(),
          },
          'actor-001',
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('FROM_PETITION: throws ConflictException on stale expectedPetitionUpdatedAt (P2025)', async () => {
      const existingPetition = {
        ...mockPetition,
        id: 'pet-source',
        linkedCaseId: null,
        updatedAt: new Date(),
      };

      mockPrisma.$transaction.mockImplementation(
        (fn: (tx: unknown) => Promise<unknown>) => {
          const tx = {
            user: mockPrisma.user,
            caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
            caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
            $queryRaw: mockPrisma.$queryRaw,
            featureFlag: mockPrisma.featureFlag,
            caseHandoff: mockPrisma.caseHandoff,
            caseEvidenceHold: mockPrisma.caseEvidenceHold,
            case: {
              create: jest
                .fn()
                .mockResolvedValue({ ...mockCase, id: 'case-new' }),
            },
            petition: {
              findFirst: jest.fn().mockResolvedValue(existingPetition),
              update: jest.fn().mockRejectedValue(
                Object.assign(new Error('Record to update not found'), {
                  code: 'P2025',
                }),
              ),
            },
            documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
          };
          return fn(tx);
        },
      );

      await expect(
        service.create(
          {
            ...baseProvenanceDto,
            caseProvenance: CaseProvenance.FROM_PETITION,
            linkedPetitionId: 'pet-source',
            expectedPetitionUpdatedAt: '2020-01-01T00:00:00.000Z', // stale
          },
          'actor-001',
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('DIRECT_DISCOVERY: terminal historical registration preserves an unknown resolution date', async () => {
      const tx = {
        user: mockPrisma.user,
        caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
        caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
        $queryRaw: mockPrisma.$queryRaw,
        featureFlag: mockPrisma.featureFlag,
        caseHandoff: mockPrisma.caseHandoff,
        caseEvidenceHold: mockPrisma.caseEvidenceHold,
        case: {
          create: jest.fn().mockResolvedValue({
            ...mockCase,
            caseProvenance: 'DIRECT_DISCOVERY',
          }),
        },
        incident: {
          findFirst: jest.fn().mockResolvedValue(null),
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
        },
        documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
      };
      mockPrisma.$transaction.mockImplementation(
        (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
      );

      const result = await service.create(
        {
          ...baseProvenanceDto,
          caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
          status: CaseStatus.DA_LUU_TRU,
        },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(mockPrisma.$transaction).toHaveBeenCalled();
      // No incident fields → no auto-create
      expect(tx.incident.create).not.toHaveBeenCalled();
      expect(tx.case.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ caseProvenance: 'DIRECT_DISCOVERY' }),
        }),
      );
      expect(tx.case.create.mock.calls[0][0].data).not.toHaveProperty(
        'ngayGiaiQuyet',
      );
    });

    // PR-M2: field-parity Case mới (ghiChuKhac/toiDanhKhacIds) + fix rớt-data soKLDT/soQDDieuTraLai ở create.
    it('persists ghiChuKhac/toiDanhKhacIds + KLĐT/điều-tra-lại fields khi create (chống rớt-data)', async () => {
      const tx = {
        user: mockPrisma.user,
        caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
        caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
        $queryRaw: mockPrisma.$queryRaw,
        featureFlag: mockPrisma.featureFlag,
        caseHandoff: mockPrisma.caseHandoff,
        caseEvidenceHold: mockPrisma.caseEvidenceHold,
        case: {
          create: jest.fn().mockResolvedValue({
            ...mockCase,
            caseProvenance: 'DIRECT_DISCOVERY',
          }),
        },
        incident: {
          findFirst: jest.fn().mockResolvedValue(null),
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
        },
        documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
      };
      mockPrisma.$transaction.mockImplementation(
        (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
      );

      await service.create(
        {
          ...baseProvenanceDto,
          caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
          ghiChuKhac: 'Ghi chú tự do từ hệ cũ',
          toiDanhKhacIds: ['crime-1', 'crime-2'],
          soKLDT: 'KLĐT-2026-01',
          ngayKLDT: '2026-06-01',
          soQDDieuTraLai: 'QĐ-ĐTL-2026-01',
          ngayQDDieuTraLai: '2026-06-02',
        },
        'actor-001',
      );

      expect(tx.case.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            ghiChuKhac: 'Ghi chú tự do từ hệ cũ',
            toiDanhKhacIds: ['crime-1', 'crime-2'],
            soKLDT: 'KLĐT-2026-01',
            ngayKLDT: expect.any(Date),
            soQDDieuTraLai: 'QĐ-ĐTL-2026-01',
            ngayQDDieuTraLai: expect.any(Date),
          }),
        }),
      );
    });

    // Consolidate epic: CREATE phải map field-parity intake + cột native N (trước đây RỚT ở create).
    it('persists field-parity intake + cột native N khi create (P1 chống rớt-data)', async () => {
      const tx = {
        user: mockPrisma.user,
        caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
        caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
        $queryRaw: mockPrisma.$queryRaw,
        featureFlag: mockPrisma.featureFlag,
        caseHandoff: mockPrisma.caseHandoff,
        caseEvidenceHold: mockPrisma.caseEvidenceHold,
        case: {
          create: jest.fn().mockResolvedValue({
            ...mockCase,
            caseProvenance: 'DIRECT_DISCOVERY',
          }),
        },
        incident: {
          findFirst: jest.fn().mockResolvedValue(null),
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
        },
        documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
      };
      mockPrisma.$transaction.mockImplementation(
        (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
      );

      await service.create(
        {
          ...baseProvenanceDto,
          caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
          tenCungCap: 'Nguyễn Văn A',
          cccdCungCap: '079123456789',
          noiXayRa: 'Phường 1, Quận 3',
          moTaChiTiet: 'Nội dung vụ việc',
          nguonDon: 'Tố giác trực tiếp',
          reporterDateOfBirth: '1985-01-01',
          reporterDateOfBirthPrecision: 'year',
          receiveDate: '2026-06-01',
          caseClassification: 'Hình sự',
          tinhTrang: 'Đang xử lý',
          toiDanhBanDau: 'Trộm cắp tài sản',
        },
        'actor-001',
      );

      expect(tx.case.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            tenCungCap: 'Nguyễn Văn A',
            cccdCungCap: '079123456789',
            noiXayRa: 'Phường 1, Quận 3',
            moTaChiTiet: 'Nội dung vụ việc',
            nguonDon: 'Tố giác trực tiếp',
            reporterDateOfBirth: expect.any(Date),
            reporterDateOfBirthPrecision: 'year',
            receiveDate: expect.any(Date),
            caseClassification: 'Hình sự',
            tinhTrang: 'Đang xử lý',
            toiDanhBanDau: 'Trộm cắp tài sản',
          }),
        }),
      );
    });

    // ── auto-create Incident from Case Tab Vụ việc (v0.40) ──────────────────
    describe('CG09 ordinary tab saves preserve source input without implicit Incident', () => {
      const year = new Date().getFullYear();

      function buildBranch3Tx(caseOverrides: Record<string, any> = {}) {
        return {
          team: mockPrisma.team,
          userTeam: mockPrisma.userTeam,
          user: mockPrisma.user,
          caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
          caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
          case: {
            create: jest.fn().mockResolvedValue({
              ...mockCase,
              id: 'new-case-id',
              ...caseOverrides,
            }),
          },
          incident: {
            findFirst: jest.fn().mockResolvedValue(null),
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockResolvedValue({
              id: 'auto-inc-id',
              code: `VV-${year}-00001`,
              name: mockCase.name,
            }),
            update: jest.fn().mockResolvedValue({}),
          },
          documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
        };
      }

      it('creates no Incident when DIRECT_DISCOVERY + incidentDate present', async () => {
        const tx = buildBranch3Tx();
        mockPrisma.$transaction.mockImplementation(
          (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
        );

        const result = await service.create(
          {
            ...baseProvenanceDto,
            caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
            metadata: { incidentDate: '2026-01-15' } as any,
          },
          'actor-001',
        );

        expect(result.success).toBe(true);
        expect(tx.incident.create).not.toHaveBeenCalled();
        expect(mockDocNums.commitWithTx).not.toHaveBeenCalledWith(
          'INCIDENT',
          expect.anything(),
          expect.anything(),
        );
      });

      it('creates no Incident when TRANSFERRED + incidentType present', async () => {
        const tx = buildBranch3Tx();
        mockPrisma.$transaction.mockImplementation(
          (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
        );

        const result = await service.create(
          {
            ...baseProvenanceDto,
            caseProvenance: CaseProvenance.TRANSFERRED,
            metadata: { incidentType: 'Trộm cắp' } as any,
          },
          'actor-001',
        );

        expect(result.success).toBe(true);
        expect(tx.incident.create).not.toHaveBeenCalled();
        expect(mockDocNums.commitWithTx).not.toHaveBeenCalledWith(
          'INCIDENT',
          expect.anything(),
          expect.anything(),
        );
      });

      it('should NOT auto-create when Tab Vụ việc is empty (no incident fields)', async () => {
        const tx = buildBranch3Tx();
        mockPrisma.$transaction.mockImplementation(
          (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
        );

        await service.create(
          {
            ...baseProvenanceDto,
            caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
          },
          'actor-001',
        );

        expect(tx.incident.create).not.toHaveBeenCalled();
      });

      it('should NOT auto-create for FROM_PETITION provenance even with incident fields', async () => {
        const petitionUpdatedAt = new Date('2026-05-22T10:00:00.000Z');
        const existingPetition = {
          ...mockPetition,
          id: 'pet-source',
          linkedCaseId: null,
          updatedAt: petitionUpdatedAt,
        };
        const incidentCreate = jest.fn();

        mockPrisma.$transaction.mockImplementation(
          (fn: (tx: unknown) => Promise<unknown>) => {
            const tx = {
              user: mockPrisma.user,
              caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
              caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
              $queryRaw: mockPrisma.$queryRaw,
              featureFlag: mockPrisma.featureFlag,
              caseHandoff: mockPrisma.caseHandoff,
              caseEvidenceHold: mockPrisma.caseEvidenceHold,
              case: {
                create: jest
                  .fn()
                  .mockResolvedValue({ ...mockCase, id: 'new-case-id' }),
              },
              petition: {
                findFirst: jest.fn().mockResolvedValue(existingPetition),
                update: jest.fn().mockResolvedValue({
                  ...existingPetition,
                  linkedCaseId: 'new-case-id',
                }),
              },
              incident: { create: incidentCreate, update: jest.fn() },
              documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
            };
            return fn(tx);
          },
        );

        await service.create(
          {
            ...baseProvenanceDto,
            caseProvenance: CaseProvenance.FROM_PETITION,
            linkedPetitionId: 'pet-source',
            expectedPetitionUpdatedAt: petitionUpdatedAt.toISOString(),
            metadata: { incidentDate: '2026-01-15' } as any,
          },
          'actor-001',
        );

        expect(incidentCreate).not.toHaveBeenCalled();
      });

      it('keeps short Case name without synthesizing a prefixed Incident', async () => {
        const tx = {
          user: mockPrisma.user,
          caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
          caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
          $queryRaw: mockPrisma.$queryRaw,
          featureFlag: mockPrisma.featureFlag,
          caseHandoff: mockPrisma.caseHandoff,
          caseEvidenceHold: mockPrisma.caseEvidenceHold,
          case: {
            create: jest.fn().mockResolvedValue({
              ...mockCase,
              id: 'new-case-id',
              name: 'AB',
            }),
          },
          incident: {
            findFirst: jest.fn().mockResolvedValue(null),
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockResolvedValue({
              id: 'auto-inc-id',
              code: `VV-${year}-00001`,
              name: 'Vụ việc - AB',
            }),
            update: jest.fn().mockResolvedValue({}),
          },
          documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
        };
        mockPrisma.$transaction.mockImplementation(
          (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
        );

        await service.create(
          {
            name: 'AB',
            unit: 'Công an Quận 1',
            caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
            metadata: { incidentDate: '2026-01-15' } as any,
          },
          'actor-001',
        );

        expect(tx.incident.create).not.toHaveBeenCalled();
        expect(mockDocNums.commitWithTx).not.toHaveBeenCalledWith(
          'INCIDENT',
          expect.anything(),
          expect.anything(),
        );
      });

      it('should rollback when $transaction callback throws', async () => {
        mockPrisma.$transaction.mockImplementation(
          (fn: (tx: unknown) => Promise<unknown>) => {
            const tx = {
              user: mockPrisma.user,
              caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
              caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
              $queryRaw: mockPrisma.$queryRaw,
              featureFlag: mockPrisma.featureFlag,
              caseHandoff: mockPrisma.caseHandoff,
              caseEvidenceHold: mockPrisma.caseEvidenceHold,
              case: {
                create: jest.fn().mockRejectedValue(new Error('DB error')),
              },
              incident: {
                findFirst: jest.fn().mockResolvedValue(null),
                findUnique: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue({
                  id: 'auto-inc-id',
                  code: `VV-${year}-00001`,
                  name: mockCase.name,
                }),
                update: jest.fn(),
              },
              documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
            };
            return fn(tx);
          },
        );

        await expect(
          service.create(
            {
              ...baseProvenanceDto,
              caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
              metadata: { incidentDate: '2026-01-15' } as any,
            },
            'actor-001',
          ),
        ).rejects.toThrow('DB error');
      });

      it('does not assign an implicit Incident owner', async () => {
        const tx = buildBranch3Tx();
        mockPrisma.$transaction.mockImplementation(
          (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
        );

        await service.create(
          {
            ...baseProvenanceDto,
            caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
            metadata: { incidentDate: '2026-01-15' } as any,
          },
          'actor-001',
        );

        expect(tx.incident.create).not.toHaveBeenCalled();
        expect(mockDocNums.commitWithTx).not.toHaveBeenCalledWith(
          'INCIDENT',
          expect.anything(),
          expect.anything(),
        );
      });

      it('does not assign an implicit Incident team', async () => {
        const tx = buildBranch3Tx();
        mockPrisma.$transaction.mockImplementation(
          (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
        );

        await service.create(
          {
            ...baseProvenanceDto,
            caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
            assignedTeamId: 'team-42',
            metadata: { incidentDate: '2026-01-15' } as any,
          },
          'actor-001',
        );

        expect(tx.incident.create).not.toHaveBeenCalled();
        expect(mockDocNums.commitWithTx).not.toHaveBeenCalledWith(
          'INCIDENT',
          expect.anything(),
          expect.anything(),
        );
      });

      it('does not manufacture Incident authorship', async () => {
        const tx = buildBranch3Tx();
        mockPrisma.$transaction.mockImplementation(
          (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
        );

        await service.create(
          {
            ...baseProvenanceDto,
            caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
            metadata: { incidentDate: '2026-01-15' } as any,
          },
          'actor-001',
        );

        expect(tx.incident.create).not.toHaveBeenCalled();
        expect(mockDocNums.commitWithTx).not.toHaveBeenCalledWith(
          'INCIDENT',
          expect.anything(),
          expect.anything(),
        );
      });

      it('does not infer an Incident link from ordinary Case creation', async () => {
        const tx = buildBranch3Tx();
        mockPrisma.$transaction.mockImplementation(
          (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
        );

        await service.create(
          {
            ...baseProvenanceDto,
            caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
            metadata: { incidentDate: '2026-01-15' } as any,
          },
          'actor-001',
        );

        expect(tx.incident.update).not.toHaveBeenCalled();
        expect(mockDocNums.commitWithTx).not.toHaveBeenCalledWith(
          'INCIDENT',
          expect.anything(),
          expect.anything(),
        );
      });

      it('does not emit phantom Incident creation audit', async () => {
        const tx = buildBranch3Tx();
        mockPrisma.$transaction.mockImplementation(
          (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
        );

        await service.create(
          {
            ...baseProvenanceDto,
            caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
            metadata: { incidentDate: '2026-01-15' } as any,
          },
          'actor-001',
        );

        expect(mockAudit.log).not.toHaveBeenCalledWith(
          expect.objectContaining({ action: 'INCIDENT_AUTO_CREATED' }),
        );
      });

      it('should NOT emit audit INCIDENT_AUTO_CREATED when no incident fields', async () => {
        const tx = buildBranch3Tx();
        mockPrisma.$transaction.mockImplementation(
          (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
        );

        await service.create(
          {
            ...baseProvenanceDto,
            caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
          },
          'actor-001',
        );

        expect(mockAudit.log).not.toHaveBeenCalledWith(
          expect.objectContaining({ action: 'INCIDENT_AUTO_CREATED' }),
        );
      });
    });

    // v0.37.2 Contract phase — compat shim removed. Legacy payload now throws 400.
    it('rejects legacy metadata.petitionType payload without caseProvenance (Contract phase)', async () => {
      await expect(
        service.create(
          // Intentionally omit caseProvenance to simulate legacy payload bypassing DTO validation
          {
            ...baseProvenanceDto,
            metadata: { petitionType: 'Tố cáo', reporter: 'Test' },
          } as unknown as CreateCaseDto,
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);

      // No audit log of legacy receipt — DTO validation rejects upstream of service.
      // (Service-level fallback safety check still throws as defense in depth.)
      expect(mockAudit.log).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: 'PETITION_AUTO_CREATED' }),
      );
    });
  });

  // ── update ─────────────────────────────────────────────────────────────────

  describe('update', () => {
    it('should update case successfully', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(mockCase);
      mockPrisma.case.update.mockResolvedValue({
        ...mockCase,
        name: 'Updated name',
      });

      const result = await service.update(
        'case-001',
        { name: 'Updated name' },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(result.data.name).toBe('Updated name');
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CASE_UPDATED' }),
      );
    });

    // v0.30: CASE_UPDATED must go through wrapUpdate so the audit row carries
    // full before/after snapshot for inline diff display.
    it('v0.30: uses audit.wrapUpdate (not audit.log direct) for CASE_UPDATED', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(mockCase);
      mockPrisma.case.update.mockResolvedValue({
        ...mockCase,
        name: 'Updated name',
      });

      await service.update('case-001', { name: 'Updated name' }, 'actor-001');

      expect(mockAudit.wrapUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'CASE_UPDATED',
          subject: 'Case',
          subjectId: 'case-001',
          userId: 'actor-001',
          fetchFn: expect.any(Function),
          updateFn: expect.any(Function),
        }),
      );
    });

    it('should throw NotFoundException when case not found', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(null);

      await expect(
        service.update('nonexistent', { name: 'Test' }, 'actor-001'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should create status history when status changes', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(mockCase);
      mockPrisma.case.update.mockResolvedValue({
        ...mockCase,
        status: CaseStatus.DANG_DIEU_TRA,
      });
      mockPrisma.caseStatusHistory.create.mockResolvedValue({});

      await service.update(
        'case-001',
        { status: CaseStatus.DANG_DIEU_TRA },
        'actor-001',
      );

      expect(mockPrisma.caseStatusHistory.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          caseId: 'case-001',
          fromStatus: CaseStatus.TIEP_NHAN,
          toStatus: CaseStatus.DANG_DIEU_TRA,
        }),
      });
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CASE_STATUS_CHANGED' }),
        mockPrisma,
      );
    });

    // ── [CONTRACT] InitialCasesPage "nhận xử lý" ──────────────────────────────
    // These tests protect the exact flow: user clicks "Xác nhận nhận xử lý"
    // → frontend calls PUT /cases/:id { status: DANG_DIEU_TRA }
    // → case disappears from the TIEP_NHAN list

    it('[CONTRACT] TIEP_NHAN → DANG_DIEU_TRA transition returns success', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(mockCase); // TIEP_NHAN
      mockPrisma.case.update.mockResolvedValue({
        ...mockCase,
        status: CaseStatus.DANG_DIEU_TRA,
      });
      mockPrisma.caseStatusHistory.create.mockResolvedValue({});

      const result = await service.update(
        'case-001',
        { status: CaseStatus.DANG_DIEU_TRA },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(result.data.status).toBe(CaseStatus.DANG_DIEU_TRA);
    });

    it('[CONTRACT] getList with status=TIEP_NHAN only returns pending cases', async () => {
      mockPrisma.case.findMany.mockResolvedValue([mockCase]);
      mockPrisma.case.count.mockResolvedValue(1);

      await service.getList({ status: CaseStatus.TIEP_NHAN });

      const callArgs = mockPrisma.case.findMany.mock.calls[0][0];
      expect(callArgs.where).toMatchObject({ status: CaseStatus.TIEP_NHAN });
    });

    it('[CONTRACT] after TIEP_NHAN→DANG_DIEU_TRA, status history records the fromStatus', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(mockCase); // status = TIEP_NHAN
      mockPrisma.case.update.mockResolvedValue({
        ...mockCase,
        status: CaseStatus.DANG_DIEU_TRA,
      });
      mockPrisma.caseStatusHistory.create.mockResolvedValue({});

      await service.update(
        'case-001',
        { status: CaseStatus.DANG_DIEU_TRA },
        'actor-001',
      );

      expect(mockPrisma.caseStatusHistory.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          caseId: 'case-001',
          fromStatus: CaseStatus.TIEP_NHAN,
          toStatus: CaseStatus.DANG_DIEU_TRA,
          changedById: 'actor-001',
        }),
      });
    });

    it('should update linked petition when petitionType changes', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(mockCase);
      mockPrisma.case.update.mockResolvedValue(mockCase);
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);

      await service.update(
        'case-001',
        { metadata: { petitionType: 'KHIEU_NAI' } },
        'actor-001',
      );

      expect(mockPrisma.petition.update).toHaveBeenCalledWith({
        where: { id: 'petition-001' },
        data: { petitionType: 'KHIEU_NAI' },
      });
      // One transaction: the petition is written together with the case, or not at all.
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('saves the case and leaves the petition alone when the person may not edit petitions', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(mockCase);
      mockPrisma.case.update.mockResolvedValue(mockCase);
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
      mockPrisma.user.count.mockResolvedValueOnce(0);

      const saved = await service.update(
        'case-001',
        { metadata: { petitionType: 'KHIEU_NAI' } },
        'actor-001',
      );

      expect(saved.success).toBe(true);
      expect(mockPrisma.petition.update).not.toHaveBeenCalled();
    });

    // v0.37.2.5: phantom Petition auto-create REMOVED (Đ.143 BLTTHS compliance).
    // BE no longer creates a Petition record from Case.metadata.petitionType when
    // there's no linked Petition. The metadata.petitionType is silently ignored.
    // FE removed petitionType from payload in v0.37.1 — this guards API attack surface.
    it('should NOT create phantom petition when petitionType added and no linked petition exists', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(mockCase);
      mockPrisma.case.update.mockResolvedValue(mockCase);
      mockPrisma.petition.findFirst.mockResolvedValue(null); // No linked petition

      await service.update(
        'case-001',
        { metadata: { petitionType: 'Tố cáo', reporter: 'Test Reporter' } },
        'actor-001',
      );

      // No phantom Petition. Từ 19/09/2026 bản thân lượt sửa vụ án chạy trong ĐÚNG MỘT giao dịch — không có
      // giao dịch thứ hai nào để tạo đơn thư ma, và không lệnh tạo đơn thư nào.
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockPrisma.petition.create).not.toHaveBeenCalled();
      // No PETITION_AUTO_CREATED audit
      expect(mockAudit.log).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: 'PETITION_AUTO_CREATED' }),
      );
    });

    it('should throw BadRequestException for invalid investigatorId on update', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(mockCase);
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.update(
          'case-001',
          { investigatorId: 'invalid-user' },
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ── delete (v0.31.0.2 — 8-step chain, transactional, mirror Incident) ─────

  describe('delete (v0.31.0.2)', () => {
    const REASON = 'Xóa dữ liệu test nhập sai';
    const ACTOR_ID = 'creator-001';

    // Common mock setup: case with createdById = ACTOR_ID, all linked counts = 0
    const setupBasicCase = (overrides: Record<string, unknown> = {}) => {
      const baseCase = {
        ...mockCase,
        createdById: ACTOR_ID,
        createdAt: new Date(),
        subjects: [],
        lawyers: [],
        conclusions: [],
        documents: [],
        linkedIncidents: [],
        ...overrides,
      };
      mockPrisma.case.findFirst.mockResolvedValue(baseCase);
      mockPrisma.$transaction.mockImplementation(async (cb: any) => {
        // v0.31.0.2 codex P1 fix: tx.case.findFirst returns _count for in-tx re-check
        // v0.43: linkedIncidents removed from in-tx count (SetNull, not blocker)
        const tx = {
          user: mockPrisma.user,
          caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
          caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
          $queryRaw: mockPrisma.$queryRaw,
          featureFlag: mockPrisma.featureFlag,
          caseHandoff: mockPrisma.caseHandoff,
          caseEvidenceHold: mockPrisma.caseEvidenceHold,
          case: {
            findFirst: jest.fn().mockResolvedValue({
              ...baseCase,
              _count: {
                subjects: baseCase.subjects.length,
                lawyers: baseCase.lawyers.length,
                conclusions: baseCase.conclusions.length,
                documents: baseCase.documents.length,
              },
            }),
            update: jest
              .fn()
              .mockResolvedValue({ ...baseCase, deletedAt: new Date() }),
          },
          incident: {
            updateMany: jest.fn().mockResolvedValue({
              count: (baseCase.linkedIncidents as any[]).length,
            }),
          },
        };
        await cb(tx);
        return undefined;
      });
      return baseCase;
    };

    it('BE-10: soft deletes case + audit logged in transaction with reason', async () => {
      setupBasicCase();
      const result = await service.delete(
        'case-001',
        REASON,
        ACTOR_ID,
        ROLE_NAMES.INVESTIGATOR,
      );
      expect(result.success).toBe(true);
      expect(mockPrisma.$transaction).toHaveBeenCalled();
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'CASE_DELETED',
          metadata: expect.objectContaining({
            reason: REASON,
            softDelete: true,
          }),
        }),
        expect.anything(),
      );
    });

    it('throws NotFoundException khi case không tồn tại', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(null);
      await expect(
        service.delete(
          'nonexistent',
          REASON,
          ACTOR_ID,
          ROLE_NAMES.INVESTIGATOR,
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('BE-1: throws BadRequest khi status !== TIEP_NHAN', async () => {
      setupBasicCase({ status: CaseStatus.DANG_DIEU_TRA });
      await expect(
        service.delete('case-001', REASON, ACTOR_ID, ROLE_NAMES.INVESTIGATOR),
      ).rejects.toThrow(/Tiếp nhận/);
    });

    it('BE-2: throws khi subjects.length > 0', async () => {
      setupBasicCase({ subjects: [{ id: 's1' }, { id: 's2' }] });
      await expect(
        service.delete('case-001', REASON, ACTOR_ID, ROLE_NAMES.INVESTIGATOR),
      ).rejects.toThrow(/2 đối tượng/);
    });

    it('BE-3: throws khi lawyers.length > 0', async () => {
      setupBasicCase({ lawyers: [{ id: 'l1' }] });
      await expect(
        service.delete('case-001', REASON, ACTOR_ID, ROLE_NAMES.INVESTIGATOR),
      ).rejects.toThrow(/1 luật sư/);
    });

    it('BE-4: throws khi conclusions.length > 0', async () => {
      setupBasicCase({ conclusions: [{ id: 'c1' }] });
      await expect(
        service.delete('case-001', REASON, ACTOR_ID, ROLE_NAMES.INVESTIGATOR),
      ).rejects.toThrow(/kết luận/);
    });

    it('BE-5: throws khi documents.length > 0', async () => {
      setupBasicCase({ documents: [{ id: 'd1' }, { id: 'd2' }, { id: 'd3' }] });
      await expect(
        service.delete('case-001', REASON, ACTOR_ID, ROLE_NAMES.INVESTIGATOR),
      ).rejects.toThrow(/3 tài liệu/);
    });

    it('BE-6: linkedIncidents không còn là blocker — xóa Case thành công + SetNull INSIDE $transaction', async () => {
      setupBasicCase({ linkedIncidents: [{ id: 'i1' }] });
      // Override $transaction with distinct innerTx to verify writes happen INSIDE transaction
      const innerTx = {
        ...mockPrisma,
        case: {
          findFirst: jest.fn().mockResolvedValue({
            ...mockCase,
            _count: { subjects: 0, lawyers: 0, conclusions: 0, documents: 0 },
          }),
          update: jest.fn().mockResolvedValue({}),
        },
        incident: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      };
      mockPrisma.$transaction.mockImplementationOnce(async (cb: any) => {
        await cb(innerTx);
      });
      const result = await service.delete(
        'case-001',
        REASON,
        ACTOR_ID,
        ROLE_NAMES.INVESTIGATOR,
      );
      expect(result.success).toBe(true);
      // Both writes must be INSIDE the transaction (innerTx, not mockPrisma directly)
      expect(innerTx.incident.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ linkedCaseId: 'case-001' }),
          data: { linkedCaseId: null },
        }),
      );
      expect(innerTx.case.update).toHaveBeenCalled();
    });

    it('BE-6b: Case có linkedIncidentId (Branch-2) — clear Case.linkedIncidentId INSIDE transaction', async () => {
      setupBasicCase({ linkedIncidentId: 'inc-src-001', linkedIncidents: [] });
      const innerTx = {
        ...mockPrisma,
        case: {
          findFirst: jest.fn().mockResolvedValue({
            ...mockCase,
            _count: { subjects: 0, lawyers: 0, conclusions: 0, documents: 0 },
          }),
          update: jest.fn().mockResolvedValue({}),
        },
        incident: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      };
      mockPrisma.$transaction.mockImplementationOnce(async (cb: any) => {
        await cb(innerTx);
      });
      const result = await service.delete(
        'case-001',
        REASON,
        ACTOR_ID,
        ROLE_NAMES.INVESTIGATOR,
      );
      expect(result.success).toBe(true);
      // Clear Case.linkedIncidentId must happen INSIDE the transaction
      expect(innerTx.case.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ linkedIncidentId: null }),
        }),
      );
      // SetNull incidents also runs (even when empty — unconditional)
      expect(innerTx.incident.updateMany).toHaveBeenCalled();
    });

    it('BE-7a: throws Forbidden khi không phải creator/admin', async () => {
      setupBasicCase({ createdById: 'other-user' });
      await expect(
        service.delete('case-001', REASON, ACTOR_ID, ROLE_NAMES.INVESTIGATOR),
      ).rejects.toThrow(ForbiddenException);
    });

    it('BE-7b: throws specific NULL message khi createdById is null (legacy data)', async () => {
      setupBasicCase({ createdById: null });
      await expect(
        service.delete('case-001', REASON, ACTOR_ID, ROLE_NAMES.INVESTIGATOR),
      ).rejects.toThrow(/dữ liệu cũ/);
    });

    it('BE-8: throws BadRequest khi quá window và không phải admin', async () => {
      setupBasicCase({
        createdAt: new Date(Date.now() - 100 * 3_600_000), // 100h ago
      });
      mockSettings.getNumericValue.mockResolvedValueOnce(72);
      await expect(
        service.delete('case-001', REASON, ACTOR_ID, ROLE_NAMES.INVESTIGATOR),
      ).rejects.toThrow(/72 giờ/);
    });

    it('BE-9: ADMIN bypasses window even when overdue', async () => {
      setupBasicCase({
        createdById: 'someone-else',
        createdAt: new Date(Date.now() - 500 * 3_600_000),
      });
      mockSettings.getNumericValue.mockResolvedValueOnce(72);
      const result = await service.delete(
        'case-001',
        REASON,
        'admin-id',
        ROLE_NAMES.ADMIN,
      );
      expect(result.success).toBe(true);
    });

    it('BE-11b: TOCTOU — concurrent subject insert detected in-transaction (codex P1 fix)', async () => {
      // Setup: initial findFirst returns 0 subjects, but in-tx count returns 2
      setupBasicCase();
      mockPrisma.$transaction.mockImplementationOnce(async (cb: any) => {
        const tx = {
          user: mockPrisma.user,
          caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
          caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
          $queryRaw: mockPrisma.$queryRaw,
          featureFlag: mockPrisma.featureFlag,
          caseHandoff: mockPrisma.caseHandoff,
          caseEvidenceHold: mockPrisma.caseEvidenceHold,
          case: {
            findFirst: jest.fn().mockResolvedValue({
              ...mockCase,
              _count: { subjects: 2, lawyers: 0, conclusions: 0, documents: 0 },
            }),
            update: jest.fn(),
          },
          incident: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        };
        await cb(tx);
      });
      await expect(
        service.delete('case-001', REASON, ACTOR_ID, ROLE_NAMES.INVESTIGATOR),
      ).rejects.toThrow(/2 đối tượng.*vừa được thêm/);
    });

    it('BE-11: TOCTOU — concurrent status change → P2025 → BadRequest', async () => {
      setupBasicCase();
      const p2025 = new Prisma.PrismaClientKnownRequestError(
        'Record to update not found',
        { code: 'P2025', clientVersion: '7.8.0' },
      );
      mockPrisma.$transaction.mockRejectedValueOnce(p2025);
      await expect(
        service.delete('case-001', REASON, ACTOR_ID, ROLE_NAMES.INVESTIGATOR),
      ).rejects.toThrow(/đã đổi trạng thái/);
    });

    it('BE-12: DataScope deny → ForbiddenException via checkWriteScope', async () => {
      setupBasicCase({
        assignedTeamId: 'team-A',
        investigatorId: 'someone-else',
      });
      // Scope excludes team-A and doesn't match investigator
      const restrictiveScope: DataScope = {
        userIds: ['other-user'],
        teamIds: ['team-B'],
        writableTeamIds: ['team-B'],
        writableUserIds: ['other-user'], // doesn't include team-A
      };
      await expect(
        service.delete(
          'case-001',
          REASON,
          ACTOR_ID,
          ROLE_NAMES.INVESTIGATOR,
          undefined,
          restrictiveScope,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('BE: only counts ACTIVE linked subjects (deletedAt:null filter) + linkedIncidents fetched cho SetNull', async () => {
      setupBasicCase();
      await service.delete(
        'case-001',
        REASON,
        ACTOR_ID,
        ROLE_NAMES.INVESTIGATOR,
      );
      expect(mockPrisma.case.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          include: expect.objectContaining({
            subjects: { where: { deletedAt: null }, select: { id: true } },
            lawyers: { where: { deletedAt: null }, select: { id: true } },
            conclusions: { where: { deletedAt: null }, select: { id: true } },
            documents: { where: { deletedAt: null }, select: { id: true } },
            linkedIncidents: {
              where: { deletedAt: null },
              select: { id: true },
            },
          }),
        }),
      );
    });
  });

  // ── previewDelete (v0.31.0.2) ──────────────────────────────────────────────

  describe('previewDelete (v0.31.0.2)', () => {
    it('BE-13a: returns canDelete=true với no blockers; linkedIncidents trong willUnlink (không phải blockers)', async () => {
      mockPrisma.case.findFirst.mockResolvedValue({
        ...mockCase,
        subjects: [],
        lawyers: [],
        conclusions: [],
        documents: [],
        linkedIncidents: [
          { id: 'i1', code: 'VV-2026-00001', name: 'Vu viec A' },
        ],
      });
      const result = await service.previewDelete('case-001');
      expect(result.canDelete).toBe(true);
      expect(result.reasonsIfBlocked).toEqual([]);
      // linkedIncidents KHÔNG phải blocker
      expect(result.blockers).toEqual({
        subjects: 0,
        lawyers: 0,
        conclusions: 0,
        documents: 0,
      });
      // linkedIncidents nằm trong willUnlink
      expect(result.willUnlink.incidents).toHaveLength(1);
      expect(result.willUnlink.incidents[0].id).toBe('i1');
    });

    it('BE-13b: returns canDelete=false với linked entities + status reason; linkedIncidents vẫn trong willUnlink', async () => {
      mockPrisma.case.findFirst.mockResolvedValue({
        ...mockCase,
        status: CaseStatus.DANG_DIEU_TRA,
        subjects: [{ id: 's1' }, { id: 's2' }],
        lawyers: [],
        conclusions: [{ id: 'c1' }],
        documents: [],
        linkedIncidents: [
          { id: 'i1', code: 'VV-2026-00001', name: 'Vu viec A' },
        ],
      });
      const result = await service.previewDelete('case-001');
      expect(result.canDelete).toBe(false);
      expect(result.blockers.subjects).toBe(2);
      expect(result.blockers.conclusions).toBe(1);
      expect(result.reasonsIfBlocked.length).toBeGreaterThanOrEqual(3); // status + subjects + conclusions
      expect(result.reasonsIfBlocked.some((r) => /Tiếp nhận/.test(r))).toBe(
        true,
      );
      expect(result.reasonsIfBlocked.some((r) => /2 đối tượng/.test(r))).toBe(
        true,
      );
      // linkedIncidents không phải reason blocker
      expect(result.reasonsIfBlocked.some((r) => /vụ việc/.test(r))).toBe(
        false,
      );
      expect(result.willUnlink.incidents).toHaveLength(1);
    });

    it('throws NotFoundException khi case không tồn tại', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(null);
      await expect(service.previewDelete('nonexistent')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ── getStatusHistory ───────────────────────────────────────────────────────

  describe('getStatusHistory', () => {
    it('should return status history for a case', async () => {
      const mockHistory = [
        {
          id: 'history-001',
          caseId: 'case-001',
          fromStatus: CaseStatus.TIEP_NHAN,
          toStatus: CaseStatus.DANG_DIEU_TRA,
          changedAt: new Date(),
          changedBy: {
            id: 'user-001',
            firstName: 'Test',
            lastName: 'User',
            username: 'testuser',
          },
        },
      ];
      mockPrisma.caseStatusHistory.findMany.mockResolvedValue(mockHistory);
      mockPrisma.case.findFirst.mockResolvedValue(mockCase); // vụ án phải tồn tại (kiểm phạm vi trước)

      const result = await service.getStatusHistory('case-001');

      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(1);
      expect(result.data[0].fromStatus).toBe(CaseStatus.TIEP_NHAN);
    });
  });

  // ── GAP-5: capDoToiPham (BLHS 2015 Điều 9) ───────────────────────────────

  describe('create — capDoToiPham (GAP-5)', () => {
    it('creates case with capDoToiPham field stored', async () => {
      const withSeverity = {
        ...mockCase,
        capDoToiPham: CapDoToiPham.RAT_NGHIEM_TRONG,
      };
      const tx = {
        user: mockPrisma.user,
        caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
        caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
        $queryRaw: mockPrisma.$queryRaw,
        featureFlag: mockPrisma.featureFlag,
        caseHandoff: mockPrisma.caseHandoff,
        caseEvidenceHold: mockPrisma.caseEvidenceHold,
        case: { create: jest.fn().mockResolvedValue(withSeverity) },
        incident: {
          findFirst: jest.fn().mockResolvedValue(null),
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
        },
        documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
      };
      mockPrisma.user.findUnique.mockResolvedValue({
        ...currentActor,
        id: 'user-001',
      });
      mockPrisma.$transaction.mockImplementation(
        (fn: (tx: unknown) => Promise<unknown>) => fn(tx),
      );

      const result = await service.create(
        {
          name: 'Vụ án rất nghiêm trọng',
          capDoToiPham: CapDoToiPham.RAT_NGHIEM_TRONG,
          caseProvenance: CaseProvenance.DIRECT_DISCOVERY,
        },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(result.data.capDoToiPham).toBe(CapDoToiPham.RAT_NGHIEM_TRONG);
      expect(tx.case.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            capDoToiPham: CapDoToiPham.RAT_NGHIEM_TRONG,
          }),
        }),
      );
    });

    it('update sets capDoToiPham on existing case', async () => {
      const existing = { ...mockCase, capDoToiPham: null };
      const updated = {
        ...mockCase,
        capDoToiPham: CapDoToiPham.DAC_BIET_NGHIEM_TRONG,
      };
      mockPrisma.case.findFirst.mockResolvedValue(existing);
      mockPrisma.user.findUnique.mockResolvedValue({
        ...currentActor,
        id: 'user-001',
      });
      mockPrisma.case.update.mockResolvedValue(updated);

      const result = await service.update(
        'case-001',
        { capDoToiPham: CapDoToiPham.DAC_BIET_NGHIEM_TRONG },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(mockPrisma.case.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            capDoToiPham: CapDoToiPham.DAC_BIET_NGHIEM_TRONG,
          }),
        }),
      );
    });

    describe('optimistic locking', () => {
      const stalestamp = '2026-01-01T00:00:00.000Z';

      it('throws ConflictException when P2025 with expectedUpdatedAt (stale version)', async () => {
        mockPrisma.case.findFirst.mockResolvedValue(mockCase);
        mockPrisma.case.update.mockRejectedValue({ code: 'P2025' });

        await expect(
          service.update(
            'case-001',
            { name: 'Edited', expectedUpdatedAt: stalestamp },
            'actor-001',
          ),
        ).rejects.toThrow(ConflictException);
      });

      it('passes updatedAt in where clause when expectedUpdatedAt provided', async () => {
        mockPrisma.case.findFirst.mockResolvedValue(mockCase);
        mockPrisma.case.update.mockResolvedValue({
          ...mockCase,
          name: 'Edited',
        });

        await service.update(
          'case-001',
          { name: 'Edited', expectedUpdatedAt: stalestamp },
          'actor-001',
        );

        expect(mockPrisma.case.update).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({
              id: 'case-001',
              updatedAt: new Date(stalestamp),
            }),
          }),
        );
      });

      it('CG10 pins server snapshot even without legacy transport updatedAt', async () => {
        mockPrisma.case.findFirst.mockResolvedValue(mockCase);
        mockPrisma.case.update.mockResolvedValue(mockCase);

        await service.update('case-001', { name: 'Edited' }, 'actor-001');

        const callArgs = mockPrisma.case.update.mock.calls[0][0];
        expect(callArgs.where).toMatchObject({
          updatedAt: mockCase.updatedAt,
          status: mockCase.status,
          deletedAt: null,
        });
      });

      it('CG10 translates stale server snapshot P2025 to 409 without transport version', async () => {
        mockPrisma.case.findFirst.mockResolvedValue(mockCase);
        mockPrisma.case.update.mockRejectedValue({ code: 'P2025' });

        await expect(
          service.update('case-001', { name: 'Edited' }, 'actor-001'),
        ).rejects.toMatchObject({ status: 409 });
      });
    });
  });

  // ── assignCase ─────────────────────────────────────────────────────────────

  describe('assignCase', () => {
    const mockTeam = { id: 'team-001', name: 'Tổ 1', isActive: true };
    const existingCase = {
      ...mockCase,
      assignedTeamId: null,
      investigatorId: null,
    };

    it('assigns case and logs audit with from/to metadata', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(existingCase);
      mockPrisma.team.findFirst.mockResolvedValue(mockTeam);
      mockPrisma.userTeam.findFirst.mockResolvedValue({
        userId: 'user-001',
        teamId: 'team-001',
      });
      mockPrisma.case.update.mockResolvedValue({
        ...existingCase,
        assignedTeamId: 'team-001',
        investigatorId: 'user-001',
      });

      const result = await service.assignCase(
        'case-001',
        { assignedTeamId: 'team-001', investigatorId: 'user-001' },
        'dispatcher-001',
      );

      expect(result.success).toBe(true);
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'CASE_ASSIGNED',
          metadata: expect.objectContaining({
            fromTeamId: null,
            toTeamId: 'team-001',
            fromInvestigatorId: null,
            toInvestigatorId: 'user-001',
            dispatchedBy: 'dispatcher-001',
          }),
        }),
        mockPrisma,
      );
    });

    it('throws NotFoundException when case not found', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(null);

      await expect(
        service.assignCase(
          'bad-id',
          { assignedTeamId: 'team-001' },
          'dispatcher-001',
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws BadRequestException when team not found or inactive', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(existingCase);
      mockPrisma.team.findFirst.mockResolvedValue(null);

      await expect(
        service.assignCase(
          'case-001',
          { assignedTeamId: 'bad-team' },
          'dispatcher-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when investigatorId does not belong to the assigned team', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(existingCase);
      mockPrisma.team.findFirst.mockResolvedValue(mockTeam);
      mockPrisma.userTeam.findFirst.mockResolvedValue(null); // not a member

      await expect(
        service.assignCase(
          'case-001',
          { assignedTeamId: 'team-001', investigatorId: 'other-user' },
          'dispatcher-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws ConflictException on P2025 with expectedUpdatedAt (stale version)', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(existingCase);
      mockPrisma.team.findFirst.mockResolvedValue(mockTeam);
      mockPrisma.userTeam.findFirst.mockResolvedValue(null);
      // No investigatorId so userTeam check skipped
      mockPrisma.case.update.mockRejectedValue({ code: 'P2025' });

      await expect(
        service.assignCase(
          'case-001',
          { assignedTeamId: 'team-001', expectedUpdatedAt: new Date() },
          'dispatcher-001',
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('assigns without investigatorId (team-only assignment)', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(existingCase);
      mockPrisma.team.findFirst.mockResolvedValue(mockTeam);
      mockPrisma.case.update.mockResolvedValue({
        ...existingCase,
        assignedTeamId: 'team-001',
      });

      await service.assignCase(
        'case-001',
        { assignedTeamId: 'team-001' },
        'dispatcher-001',
      );

      expect(mockPrisma.userTeam.findFirst).not.toHaveBeenCalled();
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({ toInvestigatorId: null }),
        }),
        mockPrisma,
      );
    });

    // ── v0.35a: CASE_ESCALATED_FROM_WARD audit (BE-ESC1..3) ─────────────────
    describe('escalation from ward audit (v0.35a)', () => {
      const wardCase = {
        ...existingCase,
        assignedTeamId: 'team-ward-bn',
        assignedTeam: {
          wardId: 'ward-bn',
          ward: { name: 'Phường Bến Nghé' },
        },
      };
      const pc02Team = { id: 'team-pc02-doi1', isActive: true, wardId: null };
      const otherWardTeam = {
        id: 'team-ward-td',
        isActive: true,
        wardId: 'ward-td',
      };

      it('BE-ESC1: emits CASE_ESCALATED_FROM_WARD when ward team → non-ward (PC02) team', async () => {
        mockPrisma.case.findFirst.mockResolvedValue(wardCase);
        mockPrisma.team.findFirst.mockResolvedValue(pc02Team); // assignment target
        mockPrisma.team.findUnique.mockResolvedValue({ wardId: null }); // escalation check
        mockPrisma.case.update.mockResolvedValue({
          ...wardCase,
          assignedTeamId: 'team-pc02-doi1',
        });

        await service.assignCase(
          'case-001',
          { assignedTeamId: 'team-pc02-doi1' },
          'dispatcher-001',
        );

        const escalation = findAuditAction('CASE_ESCALATED_FROM_WARD');
        expect(escalation).toBeDefined();
        if (!escalation) throw new Error('Escalation audit record missing');
        expect(escalation.metadata).toEqual(
          expect.objectContaining({
            oldTeamId: 'team-ward-bn',
            newTeamId: 'team-pc02-doi1',
            oldWardId: 'ward-bn',
            oldWardName: 'Phường Bến Nghé',
          }),
        );
      });

      it('BE-ESC2: does NOT emit FROM_WARD when ward team → another ward team (still ward)', async () => {
        mockPrisma.case.findFirst.mockResolvedValue(wardCase);
        mockPrisma.team.findFirst.mockResolvedValue(otherWardTeam);
        mockPrisma.team.findUnique.mockResolvedValue({ wardId: 'ward-td' });
        mockPrisma.case.update.mockResolvedValue({
          ...wardCase,
          assignedTeamId: 'team-ward-td',
        });

        await service.assignCase(
          'case-001',
          { assignedTeamId: 'team-ward-td' },
          'dispatcher-001',
        );

        const escalation = findAuditAction('CASE_ESCALATED_FROM_WARD');
        expect(escalation).toBeUndefined();
      });

      it('BE-ESC3: does NOT emit FROM_WARD when non-ward team → non-ward team (PC02 internal reassign)', async () => {
        const pc02Case = {
          ...existingCase,
          assignedTeamId: 'team-pc02-old',
          assignedTeam: { wardId: null, ward: null },
        };
        mockPrisma.case.findFirst.mockResolvedValue(pc02Case);
        mockPrisma.team.findFirst.mockResolvedValue(pc02Team);
        mockPrisma.team.findUnique.mockResolvedValue({ wardId: null });
        mockPrisma.case.update.mockResolvedValue({
          ...pc02Case,
          assignedTeamId: 'team-pc02-doi1',
        });

        await service.assignCase(
          'case-001',
          { assignedTeamId: 'team-pc02-doi1' },
          'dispatcher-001',
        );

        const escalation = findAuditAction('CASE_ESCALATED_FROM_WARD');
        expect(escalation).toBeUndefined();
      });
    });
  });

  // ── restore (v0.32.0.0) ─────────────────────────────────────────────────
  describe('restore (v0.32.0.0)', () => {
    const REASON = 'Khôi phục theo yêu cầu của thủ trưởng';
    const ACTOR_ID = 'admin-001';

    const setupDeletedCase = () => {
      const deleted = {
        ...mockCase,
        deletedAt: new Date(Date.now() - 24 * 3_600_000),
      };
      mockPrisma.case.findFirst.mockResolvedValue(deleted);
      mockPrisma.$transaction.mockImplementation(async (cb: any) => {
        const tx = {
          user: mockPrisma.user,
          caseFieldDefinitionVersion: mockPrisma.caseFieldDefinitionVersion,
          caseGovernanceGrant: mockPrisma.caseGovernanceGrant,
          $queryRaw: mockPrisma.$queryRaw,
          featureFlag: mockPrisma.featureFlag,
          caseHandoff: mockPrisma.caseHandoff,
          caseEvidenceHold: mockPrisma.caseEvidenceHold,
          case: {
            findFirst: jest.fn().mockResolvedValue(deleted),
            update: jest
              .fn()
              .mockResolvedValue({ ...deleted, deletedAt: null }),
          },
        };
        await cb(tx);
      });
      return deleted;
    };

    it('BE-R1: throws NotFound khi record không tồn tại', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(null);
      await expect(service.restore('nope', REASON, ACTOR_ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('BE-R2: findFirst filter deletedAt:{not:null} — chưa bị xóa thì coi như không tìm thấy', async () => {
      mockPrisma.case.findFirst.mockResolvedValue(null);
      await expect(
        service.restore('case-001', REASON, ACTOR_ID),
      ).rejects.toThrow(/chưa bị xóa/);
      expect(mockPrisma.case.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'case-001', deletedAt: { not: null } },
        }),
      );
    });

    it('BE-R3: success — set deletedAt=null + audit CASE_RESTORED với reason', async () => {
      setupDeletedCase();
      const result = await service.restore('case-001', REASON, ACTOR_ID);
      expect(result.success).toBe(true);
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'CASE_RESTORED',
          metadata: expect.objectContaining({
            reason: REASON,
            hoursAfterDeletion: expect.any(Number),
          }),
        }),
        expect.anything(),
      );
    });

    it('BE-R4: concurrent restore (P2025) → BadRequest "đã được khôi phục"', async () => {
      setupDeletedCase();
      const p2025 = new Prisma.PrismaClientKnownRequestError(
        'Record to update not found',
        { code: 'P2025', clientVersion: '7.8.0' },
      );
      mockPrisma.$transaction.mockRejectedValueOnce(p2025);
      await expect(
        service.restore('case-001', REASON, ACTOR_ID),
      ).rejects.toThrow(/đã được khôi phục/);
    });
  });

  // ── listDeleted (v0.32.0.0) ─────────────────────────────────────────────
  describe('listDeleted (v0.32.0.0)', () => {
    it('BE-R5: returns paginated với deleteAudit enriched', async () => {
      const deleted = { ...mockCase, deletedAt: new Date() };
      mockPrisma.case.findMany.mockResolvedValue([deleted]);
      mockPrisma.case.count.mockResolvedValue(1);
      (mockPrisma as any).$queryRaw = jest.fn().mockResolvedValue([
        {
          subjectId: 'case-001',
          userId: 'u1',
          metadata: { reason: 'Test xóa' },
          createdAt: new Date(),
        },
      ]);
      const result = await service.listDeleted({ limit: 20, offset: 0 });
      expect(result.success).toBe(true);
      expect(result.total).toBe(1);
      expect(result.data[0].deleteAudit).toBeTruthy();
      expect(result.data[0].deleteAudit?.metadata).toMatchObject({
        reason: 'Test xóa',
      });
    });

    it('BE-R6: search filter applied', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);
      (mockPrisma as any).$queryRaw = jest.fn().mockResolvedValue([]);
      await service.listDeleted({ search: 'tham nhũng' });
      // Tìm qua thẻ "tất cả các cột" (gồm mã hồ sơ — bản cũ tìm `id` thay cho mã).
      const where = mockPrisma.case.findMany.mock.calls[0][0].where;
      expect(where.deletedAt).toEqual({ not: null });
      expect(where.OR).toBeUndefined();
      expect(JSON.stringify(where.AND)).toContain(
        '"timKiemBd":{"contains":"tham nhung"}',
      );
    });

    // M6: màn Khôi phục gửi thẻ theo cột (khai Vụ án), không chỉ ô chữ.
    it('BE-R7: thẻ `tk` → cột bóng riêng của Vụ án, vẫn chỉ hồ sơ đã xoá', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.case.count.mockResolvedValue(0);
      (mockPrisma as any).$queryRaw = jest.fn().mockResolvedValue([]);
      await service.listDeleted({ tk: ['nguoiGui~tran binh'] });
      const where = mockPrisma.case.findMany.mock.calls[0][0].where;
      expect(where.deletedAt).toEqual({ not: null });
      expect(JSON.stringify(where.AND)).toContain('"tenCungCapBd"');
    });

    it('BE-R8: thẻ khoá lạ → 400, không hỏi CSDL', async () => {
      await expect(service.listDeleted({ tk: ['khongCo~x'] })).rejects.toThrow(
        /không tìm kiếm được/,
      );
      expect(mockPrisma.case.findMany).not.toHaveBeenCalled();
    });
  });
});

/**
 * Quyết định 19/09/2026 — điều phối viên ngoài phạm vi chỉ XEM + PHÂN CÔNG. Tạo vụ án TỪ đơn thư / vụ việc là
 * GHI lên hồ sơ nguồn (liên kết, đổi trạng thái) → điều phối viên cũng chỉ trong phạm vi ghi. Bù TĐC trước đây
 * không kiểm phạm vi: có quyền `write Case` là sửa mọi vụ án.
 */
describe('CasesService — điều phối viên chỉ xem + phân công', () => {
  let service: CasesService;
  const DIEU_PHOI = {
    userIds: ['u1'],
    teamIds: ['t1', 't-chi-xem'],
    writableTeamIds: ['t1'],
    writableUserIds: ['u1'],
    canDispatch: true,
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CasesService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
        { provide: SettingsService, useValue: mockSettings },
        { provide: DocumentNumbersService, useValue: mockDocNums },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
        {
          provide: CaseSourceCreationService,
          useValue: mockCaseSourceCreation,
        },
      ],
    }).compile();
    service = module.get<CasesService>(CasesService);
    jest.clearAllMocks();
    mockPrisma.user.findUnique.mockResolvedValue(currentActor);
    mockPrisma.team.findFirst.mockResolvedValue({
      id: 'team-001',
      isActive: true,
    });
    mockPrisma.userTeam.findFirst.mockResolvedValue({
      teamId: 'team-001',
      userId: 'user-001',
    });
    mockPrisma.$queryRaw.mockResolvedValue([]);
  });

  const taoTuDon = async (dataScope: unknown) => {
    const timDon = jest.fn().mockResolvedValue(null);
    mockPrisma.$transaction.mockImplementation(
      (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          case: { create: jest.fn() },
          petition: { findFirst: timDon, update: jest.fn() },
          documentNumberLog: { update: jest.fn() },
        }),
    );
    await expect(
      service.create(
        {
          name: 'Vụ án',
          unit: 'CA',
          caseProvenance: CaseProvenance.FROM_PETITION,
          linkedPetitionId: 'pet-ngoai',
          expectedPetitionUpdatedAt: new Date().toISOString(),
        },
        'u1',
        undefined,
        dataScope as never,
      ),
    ).rejects.toThrow(NotFoundException);
    return mockCaseSourceCreation.execute.mock.calls.at(-1)?.[0];
  };

  it('tạo vụ án từ đơn: ủy quyền cho ranh giới nguồn dùng quyền hiện tại', async () => {
    const command = await taoTuDon(DIEU_PHOI);
    expect(command).toEqual(
      expect.objectContaining({ kind: 'Petition', sourceId: 'pet-ngoai' }),
    );
  });

  it('phạm vi truyền từ controller không thể đi vòng ranh giới quyền nguồn', async () => {
    const command = await taoTuDon({
      userIds: [],
      teamIds: ['t-chi-xem'],
      writableTeamIds: [],
      writableUserIds: [],
    });
    expect(command).not.toHaveProperty('dataScope');
  });

  it('bù TĐC vụ án NGOÀI phạm vi ghi → 403, không ghi', async () => {
    mockPrisma.case.findFirst.mockResolvedValue({
      id: 'c-ngoai',
      investigatorId: 'u-khac',
      assignedTeamId: 't-khac',
    });
    await expect(
      service.tdcBackfill(
        'c-ngoai',
        LyDoTamDinhChiVuAn.BAT_KHA_KHANG,
        'u1',
        DIEU_PHOI as never,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(mockPrisma.case.update).not.toHaveBeenCalled();
  });

  it('bù TĐC trong phạm vi → ghi và ghi nhật ký', async () => {
    mockPrisma.case.findFirst.mockResolvedValue({
      id: 'c1',
      sensitivity: 'NORMAL',
      investigatorId: 'u1',
      assignedTeamId: 't1',
      lyDoTamDinhChiVuAn: [],
    });
    mockPrisma.case.update.mockResolvedValue({ id: 'c1' });
    await service.tdcBackfill(
      'c1',
      LyDoTamDinhChiVuAn.BAT_KHA_KHANG,
      'u1',
      DIEU_PHOI as never,
    );
    expect(mockPrisma.case.update).toHaveBeenCalled();
    // Vụ án đã xoá mềm không được bù.
    expect(mockPrisma.case.findFirst).toHaveBeenCalledWith({
      where: { id: 'c1', deletedAt: null },
    });
    expect(mockAudit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CASE_TDC_BACKFILLED',
        subjectId: 'c1',
        userId: 'u1',
      }),
    );
  });
});

/** Cán bộ phường không GHI hồ sơ chưa giao tổ — khớp bộ lọc ghi dùng chung (rà độc lập 19/09/2026). */
describe('CasesService — cán bộ phường và hồ sơ chưa giao tổ', () => {
  it('bù TĐC vụ án chưa giao tổ bởi cán bộ phường → 403', async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CasesService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
        { provide: SettingsService, useValue: mockSettings },
        { provide: DocumentNumbersService, useValue: mockDocNums },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
      ],
    }).compile();
    const service = module.get<CasesService>(CasesService);
    jest.clearAllMocks();
    mockPrisma.user.findUnique.mockResolvedValue(currentActor);
    mockPrisma.team.findFirst.mockResolvedValue({
      id: 'team-001',
      isActive: true,
    });
    mockPrisma.userTeam.findFirst.mockResolvedValue({
      teamId: 'team-001',
      userId: 'user-001',
    });
    mockPrisma.$queryRaw.mockResolvedValue([]);
    mockPrisma.case.findFirst.mockResolvedValue({
      id: 'c0',
      investigatorId: null,
      assignedTeamId: null,
    });
    await expect(
      service.tdcBackfill('c0', LyDoTamDinhChiVuAn.BAT_KHA_KHANG, 'u1', {
        userIds: ['u1'],
        teamIds: ['t-phuong'],
        writableTeamIds: ['t-phuong'],
        writableUserIds: ['u1'],
        isWardOfficer: true,
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(mockPrisma.case.update).not.toHaveBeenCalled();
  });
});
