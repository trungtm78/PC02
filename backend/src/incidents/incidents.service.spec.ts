import { CaseChildAccessService } from '../case-child-access/case-child-access.service';
import { StayRegisterService } from '../stay-register/stay-register.service';
import { ordinaryChildFixture } from '../case-child-access/test-child-access-fixture';
import { CaseSourceCreationService } from '../case-child-access/case-source-creation.service';
import {
  ordinarySourceFixture,
  setSourceFixtureScope,
} from '../case-child-access/test-source-creation-fixture';
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/require-await */
/**
 * IncidentsService Unit Tests
 *
 * Tests cover:
 *   - getList: pagination, search, filters (status, loaiDonVu, benVu, etc.), date range, overdue
 *   - getById: found / not found
 *   - create: success, date validation, invalid investigator, code generation
 *   - update: success, not found, date validation, invalid investigator
 *   - delete: success (soft delete), not found
 *   - updateStatus: valid transitions, invalid transitions, not found
 *   - mergeInto: success, self-merge, already merged, target not found, target soft-deleted
 *   - transferUnit: success, not found
 *   - getStats: returns counts grouped by status
 *   - assignInvestigator: success, terminal status rejection, investigator not found
 *   - prosecute: success with $transaction, invalid status rejection
 *   - generateIncidentCode: via create (findFirst DESC + retry)
 */

import { Test, TestingModule } from '@nestjs/testing';
import {
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { IncidentsService } from './incidents.service';
import { OcrBinder } from '../ocr-import/binding/ocr-binder';
import { ProcessingOutboxService } from '../processing-flow/records/processing-outbox.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { IncidentStatus, LoaiNguonTin, Prisma } from '@prisma/client';
import {
  TERMINAL_STATUSES,
  VALID_TRANSITIONS,
  PHASE_STATUSES,
} from './incidents.constants';
import { SettingsService } from '../settings/settings.service';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { DocumentNumbersService } from '../document-numbers/document-numbers.service';
import { createHash } from 'node:crypto';

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockIncident = {
  id: 'inc-001',
  code: 'VV-2026-00001',
  name: 'Vu viec test',
  incidentType: 'Hinh su',
  description: 'Mo ta vu viec',
  fromDate: new Date('2026-01-01'),
  toDate: new Date('2026-06-01'),
  deadline: new Date('2026-12-31'),
  unitId: 'unit-001',
  status: IncidentStatus.TIEP_NHAN,
  investigatorId: 'user-001',
  sourcePetitionId: null,
  doiTuongCaNhan: 'Nguyen Van A',
  doiTuongToChuc: null,
  loaiDonVu: LoaiNguonTin.TO_GIAC,
  soLanGiaHan: 0,
  ngayGiaHan: null,
  benVu: 'Ben bi to cao',
  donViGiaiQuyet: 'Cong an Quan 1',
  ngayDeXuat: new Date('2026-01-15'),
  canBoNhapId: 'user-002',
  assignedTeamId: null,
  createdById: 'actor-001',
  linkedCaseId: null,
  mergedIntoId: null,
  chuyenDenDonVi: null,
  chuyenTuDonVi: null,
  ketQuaXuLy: null,
  tinhTrangHoSo: null,
  tinhTrangThoiHieu: null,
  nguoiQuyetDinh: null,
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

/** The register's door (Task 15): Tạm đình chỉ and its restoration go through it; the database specs prove its writes. */
const mockDoor = {
  suspendIncident: jest.fn(),
  restoreIncident: jest.fn(),
};

const mockPrisma = {
  incident: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    findUniqueOrThrow: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    groupBy: jest.fn(),
  },
  stayEntry: {
    count: jest.fn(),
    findFirst: jest.fn(),
    // The edit runs with the register (BR-34): no ACTIVE entry follows it in these tests.
    findMany: jest.fn().mockResolvedValue([]),
  },
  petition: {
    updateMany: jest.fn(),
  },
  document: {
    updateMany: jest.fn(),
  },
  incidentStatusHistory: {
    create: jest.fn(),
  },
  user: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
  },
  team: {
    findFirst: jest.fn(),
  },
  userTeam: {
    findFirst: jest.fn(),
  },
  case: {
    create: jest.fn(),
    updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    update: jest.fn().mockResolvedValue({}),
  },
  documentNumberLog: {
    update: jest.fn().mockResolvedValue({}),
  },
  $queryRaw: jest.fn().mockResolvedValue([]),
  $transaction: jest
    .fn()
    .mockImplementation(async (fn: any) => fn(mockPrisma)) as any,
};

const mockAudit = {
  log: jest.fn().mockResolvedValue(undefined),
  // v0.30: INCIDENT_UPDATED now uses wrapUpdate.
  wrapUpdate: jest.fn(async (opts: any) => {
    await opts.fetchFn();
    const after = await opts.updateFn();
    await mockAudit.log({
      userId: opts.userId,
      action: opts.action,
      subject: opts.subject,
      subjectId: opts.subjectId,
      metadata: { before: {}, after: {} },
    });
    return after;
  }),
};

const mockSettings = {
  getNumericValue: jest.fn().mockResolvedValue(20),
  // Kỳ thống kê: mặc định TAT_CA trong ca kiểm để các ca sẵn có vẫn chốt đúng thứ chúng
  // chốt (không có điều kiện ngày nào chen vào). Việc kỳ ĐƯỢC áp có ca kiểm riêng bên dưới.
  getKyThongKe: jest.fn().mockResolvedValue({
    ky: 'TAT_CA',
    truong: 'NGAY_TIEP_NHAN',
    tuNgay: null,
    denNgay: null,
  }),
};

// DocumentNumbersService mock — replaces legacy generateIncidentCode util
const mockDocNums = {
  commit: jest.fn().mockResolvedValue({
    number: 'VV-2026-00001',
    logId: 'log-001',
    changed: false,
  }),
  commitWithTx: jest.fn().mockResolvedValue({
    number: 'VV-2026-00001',
    logId: 'log-001',
    changed: false,
  }),
  updateLogDocumentId: jest.fn().mockResolvedValue(undefined),
};

// DeadlineRulesService mock — replaces the old settings.getNumericValue path
// for the 12 versioned legal-deadline keys. Returns a stable v1-like object.
const mockDeadlineRules = {
  getActive: jest.fn().mockImplementation((key: string) =>
    Promise.resolve({
      id: `rule_init_${key}`,
      ruleKey: key,
      value:
        key === 'SO_LAN_GIA_HAN_TOI_DA'
          ? 2
          : key === 'THOI_HAN_PHAN_LOAI'
            ? 1
            : 20,
      status: 'active',
    }),
  ),
  getActiveValue: jest
    .fn()
    .mockImplementation((key: string, fallback?: number) =>
      Promise.resolve(
        key === 'SO_LAN_GIA_HAN_TOI_DA'
          ? 2
          : key === 'THOI_HAN_PHAN_LOAI'
            ? 1
            : (fallback ?? 20),
      ),
    ),
};

// ─── Test Suite ───────────────────────────────────────────────────────────────

// Scan-intake binder: a stand-in, its own behaviour is tested on PostgreSQL in ocr-import/binding.
const mockOcrBinder = {
  bindIfRequested: jest.fn().mockResolvedValue(undefined),
};

// Processing-flow outbox: a stand-in; the row it writes is tested on PostgreSQL in processing-flow/records.
const mockOutbox = { enqueue: jest.fn().mockResolvedValue(undefined) };

describe('IncidentsService', () => {
  let service: IncidentsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        {
          provide: CaseChildAccessService,
          useValue: ordinaryChildFixture(mockPrisma),
        },
        {
          provide: CaseSourceCreationService,
          useValue: ordinarySourceFixture(mockPrisma),
        },
        IncidentsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
        { provide: SettingsService, useValue: mockSettings },
        { provide: DeadlineRulesService, useValue: mockDeadlineRules },
        { provide: DocumentNumbersService, useValue: mockDocNums },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
        { provide: StayRegisterService, useValue: mockDoor },
        { provide: OcrBinder, useValue: mockOcrBinder },
        { provide: ProcessingOutboxService, useValue: mockOutbox },
      ],
    }).compile();

    service = module.get<IncidentsService>(IncidentsService);
    jest.clearAllMocks();
    mockPrisma.incident.findMany.mockResolvedValue([]);
  });

  // ── getList ───────────────────────────────────────────────────────────────

  describe('getList', () => {
    // ── Bộ lọc theo kiểu hệ cũ (25/08/2026) ───────────────────────────────
    it('lọc theo mã vụ việc nhận CẢ HAI dạng', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ stt: '26-9706' });

      const { where } = mockPrisma.incident.findMany.mock.calls[0][0];
      // Vụ việc lưu mã ở `code`, không phải `stt`. Từ 15/09/2026 tham số cũ đi qua thẻ `stt`
      // (cùng luật biến thể) — điều kiện nằm trong AND, không gán thẳng lên `where.code`.
      expect(where.code).toBeUndefined();
      // Dạng ngắn "26-9706" là chuỗi con của mã lưu "2026-9706" — so chứa ra được, không cần biến thể.
      expect(where.AND).toContainEqual({
        code: { contains: '26-9706', mode: 'insensitive' },
      });
    });

    it('TRẢ VỀ sttCu — thiếu trường này thì cột STT im lặng không hiện số cũ', async () => {
      // Đơn thư và Vụ án đã có sẵn trong `select`; Vụ việc thì không. Giao diện ghép số cũ vào
      // ô STT sẽ trông đúng hoàn toàn mà 3.323 hồ sơ có số cũ vẫn trống — không lỗi, không cảnh
      // báo, chỉ là dữ liệu không bao giờ tới nơi.
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({});

      const { select } = mockPrisma.incident.findMany.mock.calls[0][0];
      expect(select.sttCu).toBe(true);
    });

    it('lọc STT cũ nhận dạng năm-số như hệ cũ', async () => {
      // Hệ cũ tách theo dấu `-` rồi lấy vế sau (`act/list.php:140-151`). Cán bộ quen gõ
      // `2016-208`; khớp chuỗi thô thì không ra hồ sơ nào và không gì báo là do cách gõ.
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ sttCu: '2016-208' });

      const { where } = mockPrisma.incident.findMany.mock.calls[0][0];
      expect(where.AND).toContainEqual({
        sttCu: { contains: '208', mode: 'insensitive' },
      });
    });

    it('lọc theo STT cũ', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ sttCu: '679' });

      const { where } = mockPrisma.incident.findMany.mock.calls[0][0];
      expect(where.AND).toContainEqual({
        sttCu: { contains: '679', mode: 'insensitive' },
      });
    });

    it('filters by gravity class and returns the class and the offence date on each row (AC-26)', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ capDoToiPham: 'DAC_BIET_NGHIEM_TRONG' });

      const { where, select } = mockPrisma.incident.findMany.mock.calls[0][0];
      expect(where.capDoToiPham).toBe('DAC_BIET_NGHIEM_TRONG');
      expect(select.capDoToiPham).toBe(true);
      expect(select.ngayXayRa).toBe(true);
    });

    it('adds no gravity condition when the filter is empty', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({});

      const { where } = mockPrisma.incident.findMany.mock.calls[0][0];
      expect(where).not.toHaveProperty('capDoToiPham');
    });

    it('ô lọc để trống thì KHÔNG thêm điều kiện', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ stt: '   ', sttCu: '' });

      const { where } = mockPrisma.incident.findMany.mock.calls[0][0];
      expect(where.code).toBeUndefined();
      expect(where.sttCu).toBeUndefined();
      expect(where.AND).toBeUndefined();
    });

    // ── Thứ tự sắp xếp ────────────────────────────────────────────────────
    // Ca kiểm ĐẶT ĐÚNG TẦNG: bộ ca kiểm của buildListOrderBy là hàm thuần, nó vẫn
    // xanh kể cả khi service quên nối vào. Ca dưới đây khẳng định service THẬT SỰ
    // truyền mệnh đề sắp xếp mới xuống Prisma.
    it('mặc định sắp theo Ngày đề xuất giảm dần, cùng ngày theo STT giảm dần, rỗng xuống cuối', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({});

      const { orderBy } = mockPrisma.incident.findMany.mock.calls[0][0];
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
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ sortBy: 'passwordHash' });

      const { orderBy } = mockPrisma.incident.findMany.mock.calls[0][0];
      expect(JSON.stringify(orderBy)).not.toContain('passwordHash');
    });

    it('should return paginated results', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([mockIncident]);
      mockPrisma.incident.count.mockResolvedValue(1);

      const result = await service.getList({ limit: 20, offset: 0 });

      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.page).toBe(1);
      expect(result.pageSize).toBe(20);
    });

    /**
     * `search` cũ (GlobalSearchBar, đường dẫn cũ) tìm cả cột trên bảng lẫn TÊN ĐIỀU TRA VIÊN. Từ
     * 15/09/2026 đi qua thẻ: MỘT khối "hoặc" giữa "tất cả các cột" (cột ghép bỏ dấu) và thẻ Điều
     * tra viên — không phải hai thẻ "và" (thu hẹp sai), và không còn `where.OR` chép tay.
     */
    it('search cũ → một khối OR: tất cả các cột HOẶC tên điều tra viên', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ search: 'Nguyễn Văn' });

      const { where } = mockPrisma.incident.findMany.mock.calls[0][0];
      expect(where.OR).toBeUndefined();
      expect(where.AND).toHaveLength(1);
      const khoi = JSON.stringify(where.AND[0]);
      expect(Object.keys(where.AND[0] as object)).toEqual(['OR']);
      expect(khoi).toContain('"timKiemBd":{"contains":"nguyen van"}');
      expect(khoi).toContain('"investigator"');
      expect(khoi).toContain('"hoTenBd":{"contains":"nguyen van"}');
    });

    it('should filter by status', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ status: IncidentStatus.DANG_XAC_MINH });

      expect(mockPrisma.incident.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: IncidentStatus.DANG_XAC_MINH,
          }),
        }),
      );
    });

    it('should filter by loaiDonVu', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ loaiDonVu: 'To cao' } as any);

      expect(mockPrisma.incident.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ loaiDonVu: 'To cao' }),
        }),
      );
    });

    it('should filter by benVu', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ benVu: 'Ben bi to cao' } as any);

      expect(mockPrisma.incident.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ benVu: 'Ben bi to cao' }),
        }),
      );
    });

    it('should filter by tinhTrangHoSo', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ tinhTrangHoSo: 'DAY_DU' } as any);

      expect(mockPrisma.incident.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ tinhTrangHoSo: 'DAY_DU' }),
        }),
      );
    });

    it('should filter by tinhTrangThoiHieu', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ tinhTrangThoiHieu: 'CON_THOI_HIEU' } as any);

      expect(mockPrisma.incident.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tinhTrangThoiHieu: 'CON_THOI_HIEU',
          }),
        }),
      );
    });

    it('should filter by canBoNhapId', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ canBoNhapId: 'user-002' } as any);

      expect(mockPrisma.incident.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ canBoNhapId: 'user-002' }),
        }),
      );
    });

    it('should filter by date range (fromDateRange and toDateRange)', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({
        fromDateRange: '2026-01-01',
        toDateRange: '2026-06-30',
      } as any);

      expect(mockPrisma.incident.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            ngayDeXuat: {
              gte: expect.any(Date),
              lte: expect.any(Date),
            },
          }),
        }),
      );
    });

    it('should filter overdue incidents excluding terminal statuses', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ overdue: true } as any);

      expect(mockPrisma.incident.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            deadline: { lt: expect.any(Date) },
            status: { notIn: TERMINAL_STATUSES },
          }),
        }),
      );
    });

    it('should apply data scope filter when provided', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList(
        { limit: 20, offset: 0 },
        {
          userIds: ['user-001'],
          teamIds: [],
          writableTeamIds: [],
          writableUserIds: ['user-001'],
        },
      );

      expect(mockPrisma.incident.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: expect.any(Array),
          }),
        }),
      );
    });

    it('should filter by phase=tiep-nhan', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ phase: 'tiep-nhan' } as any);

      expect(mockPrisma.incident.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: { in: [IncidentStatus.TIEP_NHAN] },
          }),
        }),
      );
    });

    it('should filter by phase=xac-minh', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ phase: 'xac-minh' } as any);

      expect(mockPrisma.incident.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: {
              in: [
                IncidentStatus.DANG_XAC_MINH,
                IncidentStatus.DA_PHAN_CONG,
                IncidentStatus.QUA_HAN,
              ],
            },
          }),
        }),
      );
    });

    it('should ignore invalid phase', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);

      await service.getList({ phase: 'invalid-phase' } as any);

      const callArgs = mockPrisma.incident.findMany.mock.calls[0][0];
      // status should not be set to an { in: [...] } filter
      expect(callArgs.where.status).toBeUndefined();
    });

    /**
     * [P1] Lỗi 500 CÓ THẬT trước bản vá: `PHASE_STATUSES[phase]` không chặn prototype
     * chain, nên `?phase=constructor` trả về hàm Object — truthy nhưng không phải mảng —
     * lọt xuống Prisma thành `{ in: [Function] }` và ném. Test cũ dùng 'invalid-phase'
     * (không tồn tại trên prototype) nên lọt lưới.
     */
    it('[P1] phase leo prototype chain → bỏ qua, KHÔNG ném 500', async () => {
      for (const evil of ['constructor', '__proto__', 'toString']) {
        mockPrisma.incident.findMany.mockClear();
        mockPrisma.incident.findMany.mockResolvedValue([]);
        mockPrisma.incident.count.mockResolvedValue(0);

        await service.getList({ phase: evil } as any);

        const callArgs = mockPrisma.incident.findMany.mock.calls[0][0];
        expect(callArgs.where.status).toBeUndefined();
      }
    });
  });

  // ── getById ───────────────────────────────────────────────────────────────

  /**
   * Ô tìm dạng thẻ của Vụ việc (15/09/2026). Cột thật theo ĐÚNG cột màn hình đang hiện: "Tên cá
   * nhân, cơ quan, tổ chức cung cấp, bị hại" là `benVu` (trước đây không tìm được).
   */
  describe('thẻ tìm kiếm tk (Vụ việc)', () => {
    const whereCuaLanGoi = (): Record<string, unknown> =>
      mockPrisma.incident.findMany.mock.calls[0][0].where as Record<
        string,
        unknown
      >;

    beforeEach(() => {
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.incident.count.mockResolvedValue(0);
    });

    it('thẻ Tên cá nhân… lọc cột bóng benVuBd (lùi benVu khi chưa nạp)', async () => {
      await service.getList({ tk: ['nguoiGui~Trần An'] } as never);
      expect(whereCuaLanGoi().AND).toContainEqual({
        OR: [
          { benVuBd: { contains: 'tran an' } },
          {
            benVuBd: null,
            benVu: { contains: 'Trần An', mode: 'insensitive' },
          },
        ],
      });
    });

    it('tham số donViGiaiQuyet cũ đi qua thẻ, không gán thẳng where.donViGiaiQuyet', async () => {
      await service.getList({ donViGiaiQuyet: 'Đội 4' } as never);
      const where = whereCuaLanGoi();
      expect(where.donViGiaiQuyet).toBeUndefined();
      expect(JSON.stringify(where.AND)).toContain('"donViGiaiQuyetBd"');
    });

    it('khoá thẻ lạ → 400, không truy vấn', async () => {
      await expect(
        service.getList({ tk: ['khongCo~x'] } as never),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.incident.findMany).not.toHaveBeenCalled();
    });

    it('thẻ ngày → bỏ kỳ thống kê mặc định (không giao ra 0 dòng)', async () => {
      mockSettings.getKyThongKe.mockResolvedValueOnce({
        ky: 'THANG_HIEN_TAI',
        truong: 'NGAY_TIEP_NHAN',
        tuNgay: '2026-09-01',
        denNgay: '2026-09-30',
      });
      await service.getList({ tk: ['ngayDeXuat~2019'] } as never);
      expect(whereCuaLanGoi().ngayDeXuat).toBeUndefined();
    });

    it('thẻ + phạm vi dữ liệu cùng nằm trong AND — thẻ không đè phạm vi', async () => {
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
      expect(json).toContain('benVuBd');
      expect(json).toContain('team-a');
    });

    /**
     * Ô chọn vụ việc để liên kết: phạm vi là một khối OR. Nối điều kiện tìm cạnh `where.OR` (không
     * gom vào AND) là OR của tìm kiếm với phạm vi — gõ gì cũng mở rộng ra ngoài phạm vi.
     */
    it('listLinkable: tìm kiếm → thẻ "*" trong AND, phạm vi GIỮ NGUYÊN trong AND', async () => {
      await service.listLinkable({ search: 'Nguyễn' }, {
        userIds: ['u1'],
        teamIds: ['t1'],
        writableTeamIds: ['t1'],
        writableUserIds: ['u1'],
        canDispatch: false,
      } as never);
      const where = whereCuaLanGoi();
      expect(where.OR).toBeUndefined();
      const json = JSON.stringify(where.AND);
      expect(json).toContain('"timKiemBd":{"contains":"nguyen"}');
      expect(json).toContain('"investigatorId":{"in":["u1"]}');
      expect(json).toContain('"assignedTeamId":{"in":["t1"]}');
    });

    it('listLinkable: không tìm kiếm → phạm vi vẫn áp', async () => {
      await service.listLinkable({}, {
        userIds: ['u1'],
        teamIds: ['t1'],
        writableTeamIds: [],
        writableUserIds: ['u1'],
        canDispatch: false,
      } as never);
      expect(JSON.stringify(whereCuaLanGoi())).toContain(
        '"investigatorId":{"in":["u1"]}',
      );
      expect(whereCuaLanGoi()).toEqual(
        expect.objectContaining({
          mergedIntoId: null,
          status: { notIn: TERMINAL_STATUSES },
        }),
      );
    });

    it('listDeleted: tìm kiếm qua thẻ "*", chỉ hồ sơ đã xoá', async () => {
      await service.listDeleted({ search: 'Trần' });
      const where = whereCuaLanGoi();
      expect(where.deletedAt).toEqual({ not: null });
      expect(where.OR).toBeUndefined();
      expect(JSON.stringify(where.AND)).toContain(
        '"timKiemBd":{"contains":"tran"}',
      );
    });

    it('listDeleted: không tìm kiếm → không có AND', async () => {
      await service.listDeleted({});
      expect(whereCuaLanGoi().AND).toBeUndefined();
    });

    // M6: màn Khôi phục gửi thẻ theo cột (khai Vụ việc), không chỉ ô chữ.
    it('listDeleted: thẻ `tk` → cột bóng riêng của Vụ việc, vẫn chỉ hồ sơ đã xoá', async () => {
      await service.listDeleted({ tk: ['nguoiGui~tran binh'] });
      const where = whereCuaLanGoi();
      expect(where.deletedAt).toEqual({ not: null });
      expect(JSON.stringify(where.AND)).toContain('"benVuBd"');
    });

    it('listDeleted: thẻ khoá lạ → 400', async () => {
      await expect(service.listDeleted({ tk: ['khongCo~x'] })).rejects.toThrow(
        /không tìm kiếm được/,
      );
    });
  });

  describe('getById', () => {
    it('should return incident with includes', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        petitions: [],
        statusHistory: [],
      });

      const result = await service.getById('inc-001');

      expect(result.success).toBe(true);
      expect(result.data.id).toBe('inc-001');
    });

    it('should throw NotFoundException when incident not found', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(null);

      await expect(service.getById('nonexistent')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('rejects transfer from a terminal status before writing history', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.KHONG_KHOI_TO,
      });

      await expect(
        service.transferUnit('inc-001', { donViMoi: 'unit-new' }, 'actor-001'),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.incident.update).not.toHaveBeenCalled();
      expect(mockPrisma.incidentStatusHistory.create).not.toHaveBeenCalled();
    });
  });

  describe('duplicate review', () => {
    it('returns no reporter suggestions for a query shorter than two normalized characters', async () => {
      await expect(service.findReporterSuggestions('  A ')).resolves.toEqual(
        [],
      );
      expect(mockPrisma.incident.groupBy).not.toHaveBeenCalled();
    });

    it('returns scoped reporter suggestions and removes blank catalog values', async () => {
      mockPrisma.incident.groupBy.mockResolvedValue([
        { benVu: 'Nguyễn Văn A', _count: { _all: 3 } },
        { benVu: '   ', _count: { _all: 2 } },
        { benVu: null, _count: { _all: 1 } },
      ]);

      await expect(
        service.findReporterSuggestions(' Nguyễn ', {
          userIds: ['u1'],
          teamIds: ['t1'],
          writableTeamIds: ['t1'],
          writableUserIds: ['u1'],
          canDispatch: false,
        } as never),
      ).resolves.toEqual([{ name: 'Nguyễn Văn A', count: 3 }]);

      expect(mockPrisma.incident.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          by: ['benVu'],
          where: expect.objectContaining({
            deletedAt: null,
            benVuBd: { contains: 'nguyen' },
            AND: expect.any(Array),
          }),
          take: 10,
        }),
      );
    });

    it('scores CCCD, normalized phone, person, date and location as high confidence', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([
        {
          id: 'existing-1',
          code: 'VV-2026-1',
          name: 'Vụ việc cũ',
          benVu: 'Nguyễn Văn A',
          cmndNguoiToGiac: '079123456789',
          sdtNguoiToGiac: '090 123 4567',
          description: 'Nội dung tố giác chiếm đoạt tài sản',
          ngayDeXuat: new Date('2026-09-01'),
          fromDate: null,
          toDate: null,
          diaChiXayRa: 'Phường Bến Thành',
        },
      ]);

      const result = await service.findDuplicateCandidates(
        {
          reporter: 'Nguyen Van A',
          idNumber: '079123456789',
          phone: '0901234567',
          content: 'Nội dung tố giác chiếm đoạt tài sản',
          date: '2026-09-01',
          location: 'Phường Bến Thành',
        },
        'current-id',
      );

      expect(result[0]).toMatchObject({
        id: 'existing-1',
        confidence: 'HIGH',
        reasons: expect.arrayContaining([
          'ID_NUMBER_MATCH',
          'PHONE_MATCH',
          'NAME_MATCH',
          'DATE_MATCH',
          'LOCATION_MATCH',
        ]),
      });
      expect(mockPrisma.incident.findMany.mock.calls[0][0].where.id).toEqual({
        not: 'current-id',
      });
      expect(mockPrisma.incident.findMany.mock.calls[0][0].take).toBe(200);
      expect(mockPrisma.incident.findMany.mock.calls[1][0].take).toBe(50);
      expect(mockPrisma.incident.findMany.mock.calls[0][0].where.OR).toEqual(
        expect.arrayContaining([
          { cmndNguoiToGiacNorm: { contains: '6789' } },
          { sdtNguoiToGiacNorm: { endsWith: '01234567' } },
        ]),
      );
    });

    it('matches on the offence date too: a new incident has no fromDate, only ngayXayRa (fromDate still counts for old rows)', async () => {
      const candidate = (over: Record<string, unknown>) => ({
        id: 'existing-1',
        code: 'VV-2026-1',
        name: 'Khác',
        benVu: null,
        cmndNguoiToGiac: null,
        sdtNguoiToGiac: null,
        description: null,
        ngayDeXuat: new Date('2026-01-01'),
        ngayXayRa: null,
        fromDate: null,
        toDate: null,
        diaChiXayRa: null,
        ...over,
      });
      mockPrisma.incident.findMany.mockResolvedValue([
        candidate({ ngayXayRa: new Date('2018-03-08') }),
      ]);
      const byOffenceDate = await service.findDuplicateCandidates({
        date: '2018-03-08',
      });
      expect(byOffenceDate[0]).toMatchObject({ reasons: ['DATE_MATCH'] });
      const asked = mockPrisma.incident.findMany.mock.calls.at(-1)![0].where.OR;
      expect(JSON.stringify(asked)).toContain('"ngayXayRa"');

      mockPrisma.incident.findMany.mockResolvedValue([
        candidate({ fromDate: new Date('2018-03-08') }),
      ]);
      const byOldColumn = await service.findDuplicateCandidates({
        date: '2018-03-08',
      });
      expect(byOldColumn[0]).toMatchObject({ reasons: ['DATE_MATCH'] });
    });

    it('does not award content or location matches when the candidate fields are empty', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([
        {
          id: 'existing-1',
          code: 'VV-2026-1',
          name: 'Khác',
          benVu: null,
          cmndNguoiToGiac: null,
          sdtNguoiToGiac: null,
          description: null,
          ngayDeXuat: new Date('2026-09-01'),
          fromDate: null,
          toDate: null,
          diaChiXayRa: null,
        },
      ]);
      const result = await service.findDuplicateCandidates({
        content: 'Nội dung có ý nghĩa',
        location: 'Quận 1',
        date: '2026-09-01',
      });
      expect(result[0]).toMatchObject({
        confidence: 'MEDIUM',
        reasons: ['DATE_MATCH'],
      });
    });

    it('blocks create until every high-confidence candidate is acknowledged', async () => {
      mockPrisma.incident.findMany.mockResolvedValue([
        {
          id: 'existing-1',
          code: 'VV-2026-1',
          name: 'Vụ việc cũ',
          benVu: null,
          cmndNguoiToGiac: '079123456789',
          sdtNguoiToGiac: null,
          description: null,
          ngayDeXuat: null,
          fromDate: null,
          toDate: null,
          diaChiXayRa: null,
        },
      ]);

      await expect(
        service.create(
          {
            name: 'Vụ việc mới',
            cmndNguoiToGiac: '079123456789',
          } as any,
          'actor-001',
        ),
      ).rejects.toThrow(ConflictException);

      mockPrisma.incident.create.mockResolvedValue(mockIncident);
      await expect(
        service.create(
          {
            name: 'Vụ việc mới',
            cmndNguoiToGiac: '079123456789',
            acknowledgedDuplicateIds: ['existing-1'],
          } as any,
          'actor-001',
        ),
      ).resolves.toMatchObject({ success: true });
    });
  });

  // ── create ────────────────────────────────────────────────────────────────

  describe('create', () => {
    beforeEach(() => {
      // Default: code generation returns no existing code, no conflict
      mockPrisma.incident.findFirst.mockResolvedValue(null);
      mockPrisma.incident.findUnique.mockResolvedValue(null);
    });

    it('should create incident with generated code and TIEP_NHAN status', async () => {
      mockPrisma.incident.create.mockResolvedValue(mockIncident);

      const result = await service.create(
        { name: 'Vu viec test', incidentType: 'Hinh su' } as any,
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(result.message).toContain('thành công');
      expect(mockPrisma.incident.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: IncidentStatus.TIEP_NHAN,
            createdById: 'actor-001',
          }),
        }),
      );
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'INCIDENT_CREATED' }),
        expect.anything(),
      );
    });

    it('binds the scan session the form was filled from, inside the same transaction as the record', async () => {
      mockPrisma.incident.create.mockResolvedValue({
        ...mockIncident,
        id: 'inc-new',
      });

      await service.create(
        {
          name: 'Vu viec test',
          incidentType: 'Hinh su',
          ocrPhienId: 'sess-1',
          ocrPhienBan: 'ana-1',
        } as any,
        'actor-001',
      );

      expect(mockOcrBinder.bindIfRequested).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ ocrPhienId: 'sess-1', ocrPhienBan: 'ana-1' }),
        { entity: 'INCIDENT', recordId: 'inc-new', userId: 'actor-001' },
      );
    });

    it('asks for the processing flow inside the same transaction as the new incident', async () => {
      mockPrisma.incident.create.mockResolvedValue({
        ...mockIncident,
        id: 'inc-new',
      });

      await service.create(
        { name: 'Vu viec test', incidentType: 'Hinh su' } as any,
        'actor-001',
      );

      expect(mockOutbox.enqueue).toHaveBeenCalledTimes(1);
      expect(mockOutbox.enqueue).toHaveBeenCalledWith(
        expect.anything(),
        'INCIDENT',
        'inc-new',
        'CREATED',
      );
    });

    it('does not report success when the outbox row cannot be written', async () => {
      mockPrisma.incident.create.mockResolvedValue(mockIncident);
      mockOutbox.enqueue.mockRejectedValueOnce(new Error('OUTBOX_DOWN'));

      await expect(
        service.create(
          { name: 'Vu viec test', incidentType: 'Hinh su' } as any,
          'actor-001',
        ),
      ).rejects.toThrow('OUTBOX_DOWN');
      expect(mockAudit.log).not.toHaveBeenCalled();
    });

    it('does not report success when the session cannot be bound', async () => {
      mockPrisma.incident.create.mockResolvedValue(mockIncident);
      mockOcrBinder.bindIfRequested.mockRejectedValueOnce(
        new Error('OCR_SESSION_CLOSED'),
      );

      await expect(
        service.create(
          {
            name: 'Vu viec test',
            incidentType: 'Hinh su',
            ocrPhienId: 's',
          } as any,
          'actor-001',
        ),
      ).rejects.toThrow('OCR_SESSION_CLOSED');
      expect(mockAudit.log).not.toHaveBeenCalled();
    });

    it('persists capDoToiPham + ngayXayRa on create (AC-26)', async () => {
      mockPrisma.incident.create.mockResolvedValue(mockIncident);

      await service.create(
        {
          name: 'Vu viec test',
          capDoToiPham: 'NGHIEM_TRONG',
          ngayXayRa: '2018-03-08',
        } as any,
        'actor-001',
      );

      const data = mockPrisma.incident.create.mock.calls[0][0].data;
      expect(data.capDoToiPham).toBe('NGHIEM_TRONG');
      expect(data.ngayXayRa).toEqual(new Date('2018-03-08'));
    });

    it('leaves both columns unset on create when the form sends neither', async () => {
      mockPrisma.incident.create.mockResolvedValue(mockIncident);

      await service.create({ name: 'Vu viec test' } as any, 'actor-001');

      const data = mockPrisma.incident.create.mock.calls[0][0].data;
      expect(data.capDoToiPham).toBeUndefined();
      expect(data.ngayXayRa).toBeUndefined();
    });

    it('refuses on create an offence date after the receipt date sent with it', async () => {
      await expect(
        service.create(
          {
            name: 'Vu viec test',
            ngayXayRa: '2026-03-01',
            ngayTiepNhanNguonTin: '2026-02-02',
          } as any,
          'actor-001',
        ),
      ).rejects.toMatchObject({
        response: { code: 'STAY_OCCURRED_AFTER_RECEIPT' },
      });
      expect(mockPrisma.incident.create).not.toHaveBeenCalled();
    });

    it('should throw BadRequestException when fromDate > toDate', async () => {
      await expect(
        service.create(
          { name: 'Test', fromDate: '2026-12-01', toDate: '2026-01-01' } as any,
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException for invalid investigatorId', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.create(
          { name: 'Test', investigatorId: 'invalid-user' } as any,
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should call docNums.commitWithTx to generate incident code', async () => {
      const year = new Date().getFullYear();
      mockDocNums.commitWithTx.mockResolvedValue({
        number: `VV-${year}-00001`,
        logId: 'log-001',
        changed: false,
      });
      mockPrisma.incident.create.mockImplementation((args: any) => ({
        ...mockIncident,
        code: args.data.code,
      }));
      mockPrisma.documentNumberLog.update.mockResolvedValue({});

      await service.create({ name: 'Test' } as any, 'actor-001');

      expect(mockDocNums.commitWithTx).toHaveBeenCalledWith(
        'INCIDENT',
        { userId: 'actor-001' },
        expect.anything(),
      );
      expect(mockPrisma.incident.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ code: `VV-${year}-00001` }),
        }),
      );
    });

    it('should update documentNumberLog inline after incident creation', async () => {
      mockDocNums.commitWithTx.mockResolvedValue({
        number: 'VV-2026-00099',
        logId: 'log-099',
        changed: false,
      });
      mockPrisma.incident.create.mockResolvedValue({
        ...mockIncident,
        id: 'inc-new',
      });
      mockPrisma.documentNumberLog.update.mockResolvedValue({});

      await service.create({ name: 'Test' } as any, 'actor-001');

      expect(mockPrisma.documentNumberLog.update).toHaveBeenCalledWith({
        where: { id: 'log-099' },
        data: { documentId: 'inc-new' },
      });
    });

    it('should auto-calculate deadline from ngayDeXuat + active rule version', async () => {
      mockPrisma.incident.create.mockResolvedValue(mockIncident);

      await service.create(
        { name: 'Test', ngayDeXuat: '2026-01-01' } as any,
        'actor-001',
      );

      expect(mockDeadlineRules.getActive).toHaveBeenCalledWith(
        'THOI_HAN_XAC_MINH',
      );
      expect(mockDeadlineRules.getActive).toHaveBeenCalledWith(
        'SO_LAN_GIA_HAN_TOI_DA',
      );
      const createCall = mockPrisma.incident.create.mock.calls[0][0];
      const deadline = createCall.data.deadline as Date;
      expect(deadline.toISOString().slice(0, 10)).toBe('2026-01-21');
      // snapshots the rule version id + max extensions count
      expect(createCall.data.deadlineRuleVersionId).toBe(
        'rule_init_THOI_HAN_XAC_MINH',
      );
      expect(createCall.data.maxExtensionsSnapshot).toBe(2);
    });

    // Cột/bộ lọc/thẻ tìm "Người nhập" đọc `canBoNhapId` (18/09/2026): tạo mà không chọn cán bộ nhập thì
    // người nhập là người tạo — như Vụ án đọc `createdBy` — thay vì để trống và lọt khỏi mọi bộ lọc.
    it('không chọn Cán bộ nhập → người tạo là người nhập; có chọn → giữ người được chọn', async () => {
      mockPrisma.incident.create.mockResolvedValue(mockIncident);
      await service.create({ name: 'Test' } as never, 'actor-001');
      expect(mockPrisma.incident.create.mock.calls[0][0].data.canBoNhapId).toBe(
        'actor-001',
      );

      mockPrisma.incident.create.mockClear();
      await service.create(
        { name: 'Test', canBoNhapId: 'u-khac' } as never,
        'actor-001',
      );
      expect(mockPrisma.incident.create.mock.calls[0][0].data.canBoNhapId).toBe(
        'u-khac',
      );
    });

    it('should not crash when ngayDeXuat is null', async () => {
      mockPrisma.incident.create.mockResolvedValue(mockIncident);

      await service.create({ name: 'Test' } as any, 'actor-001');

      const createCall = mockPrisma.incident.create.mock.calls[0][0];
      expect(createCall.data.deadline).toBeUndefined();
    });

    it('should pass new fields (soQuyetDinh, diaChiXayRa, etc.) to prisma.incident.create', async () => {
      mockPrisma.incident.create.mockResolvedValue(mockIncident);

      await service.create(
        {
          name: 'Test',
          soQuyetDinh: 'QD-001',
          ngayQuyetDinh: '2026-03-15',
          lyDoKhongKhoiTo: 'Khong du chung cu',
          lyDoTamDinhChiText: 'Cho ket qua giam dinh',
          diaChiXayRa: '123 Nguyen Hue, Q1',
          sdtNguoiToGiac: '0901234567',
          diaChiNguoiToGiac: '456 Le Loi, Q3',
          cmndNguoiToGiac: '079123456789',
        } as any,
        'actor-001',
      );

      const createCall = mockPrisma.incident.create.mock.calls[0][0];
      expect(createCall.data.soQuyetDinh).toBe('QD-001');
      expect(createCall.data.diaChiXayRa).toBe('123 Nguyen Hue, Q1');
      expect(createCall.data.sdtNguoiToGiac).toBe('0901234567');
      expect(createCall.data.diaChiNguoiToGiac).toBe('456 Le Loi, Q3');
      expect(createCall.data.cmndNguoiToGiac).toBe('079123456789');
      expect(createCall.data.lyDoKhongKhoiTo).toBe('Khong du chung cu');
      expect(createCall.data.lyDoTamDinhChiText).toBe('Cho ket qua giam dinh');
      expect(createCall.data.ngayQuyetDinh).toEqual(new Date('2026-03-15'));
    });

    // v0.31.0.0 — Đ.144 BLTTHS + TT 28/2020/TT-BCA Đ.6 sub-types.
    it('persists nguonPhatTin and phuongThucTiepNhan enum values', async () => {
      mockPrisma.incident.create.mockResolvedValue(mockIncident);

      await service.create(
        {
          name: 'Vu test cascading enum',
          loaiDonVu: LoaiNguonTin.TIN_BAO,
          nguonPhatTin: 'TO_CHUC',
          phuongThucTiepNhan: 'DIEN_THOAI',
        } as any,
        'actor-001',
      );

      const createCall = mockPrisma.incident.create.mock.calls[0][0];
      expect(createCall.data.nguonPhatTin).toBe('TO_CHUC');
      expect(createCall.data.phuongThucTiepNhan).toBe('DIEN_THOAI');
    });

    // Hotfix #111 regression test — TDD red-green-restore verified.
    // Bug: DTO extended với loaiKetQua + canCuKhoiToCode (PR #110) nhưng
    // service create.data omit, fields silently dropped khi POST. Codex caught,
    // em fixed in #111. Test này prevent re-regression.
    it('persists loaiKetQua + canCuKhoiToCode (hotfix #111 regression)', async () => {
      mockPrisma.incident.create.mockResolvedValue(mockIncident);

      await service.create(
        {
          name: 'Test PR 5 fields',
          loaiKetQua: 'KHOI_TO',
          canCuKhoiToCode: 'FROM_INCIDENT',
        } as any,
        'actor-001',
      );

      const createCall = mockPrisma.incident.create.mock.calls[0][0];
      expect(createCall.data.loaiKetQua).toBe('KHOI_TO');
      expect(createCall.data.canCuKhoiToCode).toBe('FROM_INCIDENT');
    });

    it('returns the original incident when the same create request is retried', async () => {
      const dto = {
        name: 'Retry-safe incident',
        description: 'same payload',
      } as any;
      mockPrisma.incident.findFirst.mockResolvedValueOnce(null);
      mockPrisma.incident.create.mockResolvedValue(mockIncident);
      await service.create(
        dto,
        'actor-001',
        undefined,
        undefined,
        'request-001',
      );
      const hash =
        mockPrisma.incident.create.mock.calls[0][0].data.createRequestHash;

      mockDocNums.commitWithTx.mockClear();
      mockPrisma.incident.findFirst.mockResolvedValueOnce({
        ...mockIncident,
        createRequestKey: 'request-001',
        createRequestHash: hash,
      });
      const retried = await service.create(
        dto,
        'actor-001',
        undefined,
        undefined,
        'request-001',
      );

      expect(retried.data.id).toBe(mockIncident.id);
      expect(mockDocNums.commitWithTx).not.toHaveBeenCalled();
    });

    it('replays an idempotent create that commits while duplicate review is running', async () => {
      const dto = {
        name: 'Concurrent retry',
        description: 'same payload',
      } as any;
      mockPrisma.incident.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          ...mockIncident,
          createRequestKey: 'request-race',
          createRequestHash: expect.any(String),
        });
      jest.spyOn(service, 'findDuplicateCandidates').mockResolvedValueOnce([
        {
          id: mockIncident.id,
          code: mockIncident.code,
          name: mockIncident.name,
          confidence: 'HIGH',
          reasons: ['CONTENT_MATCH'],
        },
      ]);

      const expectedHash = createHash('sha256')
        .update('{"description":"same payload","name":"Concurrent retry"}')
        .digest('hex');
      mockPrisma.incident.findFirst.mockReset();
      mockPrisma.incident.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          ...mockIncident,
          createRequestKey: 'request-race',
          createRequestHash: expectedHash,
        });

      await expect(
        service.create(dto, 'actor-001', undefined, undefined, 'request-race'),
      ).resolves.toMatchObject({ data: { id: mockIncident.id } });
      expect(mockPrisma.incident.create).not.toHaveBeenCalled();
    });

    it('returns the committed incident when a concurrent insert wins the idempotency key race', async () => {
      const dto = {
        name: 'Concurrent database insert',
        description: 'same payload',
      } as any;
      const expectedHash = createHash('sha256')
        .update(
          '{"description":"same payload","name":"Concurrent database insert"}',
        )
        .digest('hex');
      mockPrisma.incident.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          ...mockIncident,
          createRequestKey: 'request-database-race',
          createRequestHash: expectedHash,
        });
      jest.spyOn(service, 'findDuplicateCandidates').mockResolvedValueOnce([]);
      mockPrisma.incident.create.mockRejectedValueOnce({ code: 'P2002' });

      await expect(
        service.create(
          dto,
          'actor-001',
          undefined,
          undefined,
          'request-database-race',
        ),
      ).resolves.toMatchObject({
        success: true,
        data: { id: mockIncident.id },
      });
    });

    it('rejects reuse of a create request key with different payload', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        createRequestKey: 'request-001',
        createRequestHash: 'different-hash',
      });

      await expect(
        service.create(
          { name: 'Changed payload' } as any,
          'actor-001',
          undefined,
          undefined,
          'request-001',
        ),
      ).rejects.toThrow(ConflictException);
      expect(mockDocNums.commitWithTx).not.toHaveBeenCalled();
    });

    it('does not replay an idempotent result outside the current data scope', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        assignedTeamId: 'other-team',
        investigatorId: 'other-user',
        createRequestKey: 'request-001',
        createRequestHash: 'irrelevant',
      });
      await expect(
        service.create(
          { name: 'Retry-safe incident' } as any,
          'actor-001',
          undefined,
          {
            userIds: ['actor-001'],
            teamIds: ['own-team'],
            writableUserIds: ['actor-001'],
            writableTeamIds: ['own-team'],
            isWardOfficer: true,
            canDispatch: false,
          } as any,
          'request-001',
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  // ── update ────────────────────────────────────────────────────────────────

  describe('update', () => {
    it('should update incident successfully', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(mockIncident);
      mockPrisma.incident.update.mockResolvedValue({
        ...mockIncident,
        name: 'Updated',
      });

      const result = await service.update(
        'inc-001',
        { name: 'Updated' } as any,
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(result.data.name).toBe('Updated');
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'INCIDENT_UPDATED' }),
      );
    });

    // Hotfix #111 regression — TDD red-green-restore verified.
    // Bug: update whitelist field array (incidents.service.ts:475) omit
    // loaiKetQua + canCuKhoiToCode → PUT silently drop edits.
    it('update whitelist persists loaiKetQua + canCuKhoiToCode (hotfix #111)', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(mockIncident);
      mockPrisma.incident.update.mockResolvedValue(mockIncident);

      await service.update(
        'inc-001',
        {
          loaiKetQua: 'KHONG_KHOI_TO',
          canCuKhoiToCode: 'OTHER_LEGAL_SOURCE',
        } as any,
        'actor-001',
      );

      const updateCall = mockPrisma.incident.update.mock.calls[0][0];
      expect(updateCall.data.loaiKetQua).toBe('KHONG_KHOI_TO');
      expect(updateCall.data.canCuKhoiToCode).toBe('OTHER_LEGAL_SOURCE');
    });

    // AC-26 / BR-22: the gravity class and the offence date reach the column, and an empty cell clears it.
    describe('offence class and offence date (AC-26)', () => {
      const updateData = () => mockPrisma.incident.update.mock.calls[0][0].data;

      beforeEach(() => {
        mockPrisma.incident.findFirst.mockResolvedValue(mockIncident);
        mockPrisma.incident.update.mockResolvedValue(mockIncident);
      });

      it('update whitelist persists capDoToiPham + ngayXayRa', async () => {
        await service.update(
          'inc-001',
          {
            capDoToiPham: 'DAC_BIET_NGHIEM_TRONG',
            ngayXayRa: '2018-03-08',
          } as any,
          'actor-001',
        );

        expect(updateData().capDoToiPham).toBe('DAC_BIET_NGHIEM_TRONG');
        expect(updateData().ngayXayRa).toEqual(new Date('2018-03-08'));
      });

      it('an empty cell is sent as null and clears both columns', async () => {
        await service.update(
          'inc-001',
          { capDoToiPham: null, ngayXayRa: null } as any,
          'actor-001',
        );

        expect(updateData()).toHaveProperty('capDoToiPham', null);
        expect(updateData()).toHaveProperty('ngayXayRa', null);
      });

      it('a key that is absent leaves both columns out of the write', async () => {
        await service.update(
          'inc-001',
          { name: 'Updated' } as any,
          'actor-001',
        );

        expect(updateData()).not.toHaveProperty('capDoToiPham');
        expect(updateData()).not.toHaveProperty('ngayXayRa');
      });

      it('refuses an offence date after the stored receipt date, and writes nothing', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue({
          ...mockIncident,
          ngayTiepNhanNguonTin: new Date('2026-02-02'),
        });

        await expect(
          service.update(
            'inc-001',
            { ngayXayRa: '2026-02-03' } as any,
            'actor-001',
          ),
        ).rejects.toMatchObject({
          response: { code: 'STAY_OCCURRED_AFTER_RECEIPT' },
        });
        expect(mockPrisma.incident.update).not.toHaveBeenCalled();
      });

      it('allows an offence date on the receipt day itself', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue({
          ...mockIncident,
          ngayTiepNhanNguonTin: new Date('2026-02-02'),
        });

        await service.update(
          'inc-001',
          { ngayXayRa: '2026-02-02' } as any,
          'actor-001',
        );

        expect(mockPrisma.incident.update).toHaveBeenCalledTimes(1);
      });

      it('refuses a new receipt date that falls before the stored offence date', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue({
          ...mockIncident,
          ngayXayRa: new Date('2026-01-20'),
        });

        await expect(
          service.update(
            'inc-001',
            { ngayTiepNhanNguonTin: '2026-01-10' } as any,
            'actor-001',
          ),
        ).rejects.toMatchObject({
          response: { code: 'STAY_OCCURRED_AFTER_RECEIPT' },
        });
      });

      it('a save that touches neither date does not judge a stored pair that is already out of order (legacy data)', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue({
          ...mockIncident,
          ngayXayRa: new Date('2026-03-01'),
          ngayTiepNhanNguonTin: new Date('2026-02-02'),
        });

        await service.update(
          'inc-001',
          { name: 'Updated' } as any,
          'actor-001',
        );

        expect(mockPrisma.incident.update).toHaveBeenCalledTimes(1);
      });

      it('clearing the offence date is always allowed', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue({
          ...mockIncident,
          ngayXayRa: new Date('2026-03-01'),
          ngayTiepNhanNguonTin: new Date('2026-02-02'),
        });

        await service.update(
          'inc-001',
          { ngayXayRa: null } as any,
          'actor-001',
        );

        expect(updateData().ngayXayRa).toBeNull();
      });

      it('an offence date in the future is refused with its own code, with or without a receipt date', async () => {
        await expect(
          service.update(
            'inc-001',
            { ngayXayRa: '2999-01-01' } as any,
            'actor-001',
          ),
        ).rejects.toMatchObject({
          response: { code: 'STAY_OCCURRED_IN_FUTURE' },
        });
        mockPrisma.incident.findFirst.mockResolvedValue({
          ...mockIncident,
          ngayTiepNhanNguonTin: new Date('2998-01-01'),
        });
        await expect(
          service.update(
            'inc-001',
            { ngayXayRa: '2998-01-01' } as any,
            'actor-001',
          ),
        ).rejects.toMatchObject({
          response: { code: 'STAY_OCCURRED_IN_FUTURE' },
        });
      });

      it('the form sends every date on every save: an unchanged, already inconsistent pair does not stop an unrelated save', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue({
          ...mockIncident,
          ngayXayRa: new Date('2026-03-01T00:00:00Z'),
          ngayTiepNhanNguonTin: new Date('2026-02-02T00:00:00Z'),
        });

        await service.update(
          'inc-001',
          {
            name: 'Updated',
            ngayXayRa: '2026-03-01',
            ngayTiepNhanNguonTin: '2026-02-02',
            toDate: '2026-06-01',
          } as any,
          'actor-001',
        );

        expect(mockPrisma.incident.update).toHaveBeenCalledTimes(1);
      });

      it('a stored time of day does not make the same day a change', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue({
          ...mockIncident,
          // 00:00 on 2 March in Việt Nam, as a legacy import stores it.
          ngayXayRa: new Date('2026-03-01T17:00:00Z'),
          ngayTiepNhanNguonTin: new Date('2026-02-02T00:00:00Z'),
        });

        await service.update(
          'inc-001',
          {
            ngayXayRa: '2026-03-02',
            ngayTiepNhanNguonTin: '2026-02-02',
          } as any,
          'actor-001',
        );

        expect(mockPrisma.incident.update).toHaveBeenCalledTimes(1);
      });

      it('a date that really changes into a bad pair is refused even though every date is sent', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue({
          ...mockIncident,
          ngayXayRa: new Date('2026-01-20T00:00:00Z'),
          ngayTiepNhanNguonTin: new Date('2026-02-02T00:00:00Z'),
        });

        await expect(
          service.update(
            'inc-001',
            {
              ngayXayRa: '2026-03-01',
              ngayTiepNhanNguonTin: '2026-02-02',
            } as any,
            'actor-001',
          ),
        ).rejects.toMatchObject({
          response: { code: 'STAY_OCCURRED_AFTER_RECEIPT' },
        });
      });

      it('a date older than year 1000 (legacy typo) is not compared as text and does not stop the save', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue({
          ...mockIncident,
          ngayXayRa: new Date('0225-05-12T00:00:00Z'),
          ngayTiepNhanNguonTin: new Date('2026-02-02T00:00:00Z'),
        });

        await service.update(
          'inc-001',
          { ngayTiepNhanNguonTin: '2026-02-03' } as any,
          'actor-001',
        );

        expect(mockPrisma.incident.update).toHaveBeenCalledTimes(1);
      });

      it('the offence date is not after the detection date ("Ngày phát hiện"), judged when either changes', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue({
          ...mockIncident,
          toDate: new Date('2026-06-01T00:00:00Z'),
        });

        await expect(
          service.update(
            'inc-001',
            { ngayXayRa: '2026-06-02' } as any,
            'actor-001',
          ),
        ).rejects.toMatchObject({
          response: { code: 'STAY_OCCURRED_AFTER_DETECTED' },
        });
        await service.update(
          'inc-001',
          { ngayXayRa: '2026-06-01' } as any,
          'actor-001',
        );
        expect(mockPrisma.incident.update).toHaveBeenCalledTimes(1);
      });

      it('a detection date stored at 17:00 UTC (midnight in Việt Nam, as a legacy import stores it) is the same day as the typed one', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue({
          ...mockIncident,
          // 00:00 on 2 June in Việt Nam.
          toDate: new Date('2026-06-01T17:00:00Z'),
        });

        await service.update(
          'inc-001',
          { ngayXayRa: '2026-06-02' } as any,
          'actor-001',
        );
        expect(mockPrisma.incident.update).toHaveBeenCalledTimes(1);

        await expect(
          service.update(
            'inc-001',
            { ngayXayRa: '2026-06-03' } as any,
            'actor-001',
          ),
        ).rejects.toMatchObject({
          response: { code: 'STAY_OCCURRED_AFTER_DETECTED' },
        });
      });

      it('an old pair of `fromDate` after `toDate` no longer locks the row when the save does not send fromDate', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue({
          ...mockIncident,
          fromDate: new Date('2026-09-01'),
          toDate: new Date('2026-06-01'),
        });

        await service.update(
          'inc-001',
          { name: 'Updated' } as any,
          'actor-001',
        );

        expect(mockPrisma.incident.update).toHaveBeenCalledTimes(1);
      });

      it('with no receipt date, a past offence date is accepted', async () => {
        await service.update(
          'inc-001',
          { ngayXayRa: '2000-01-01' } as any,
          'actor-001',
        );

        expect(mockPrisma.incident.update).toHaveBeenCalledTimes(1);
      });
    });

    // v0.30: INCIDENT_UPDATED must go through wrapUpdate for inline diff display.
    it('v0.30: uses audit.wrapUpdate (not audit.log direct) for INCIDENT_UPDATED', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(mockIncident);
      mockPrisma.incident.update.mockResolvedValue({
        ...mockIncident,
        name: 'Updated',
      });

      await service.update('inc-001', { name: 'Updated' } as any, 'actor-001');

      expect(mockAudit.wrapUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'INCIDENT_UPDATED',
          subject: 'Incident',
          subjectId: 'inc-001',
          userId: 'actor-001',
          fetchFn: expect.any(Function),
          updateFn: expect.any(Function),
        }),
      );
    });

    it('should throw NotFoundException when incident not found', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(null);

      await expect(
        service.update('nonexistent', { name: 'Test' } as any, 'actor-001'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException when fromDate > toDate on update', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        fromDate: new Date('2026-01-01'),
        toDate: new Date('2026-06-01'),
      });

      await expect(
        service.update(
          'inc-001',
          { fromDate: '2027-01-01' } as any,
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects assignment fields on generic update', async () => {
      await expect(
        service.update(
          'inc-001',
          { investigatorId: 'invalid-user' } as any,
          'actor-001',
        ),
      ).rejects.toThrow(
        'Phân công vụ việc phải thực hiện qua chức năng phân công chuyên biệt',
      );
      await expect(
        service.update(
          'inc-001',
          { assignedTeamId: 'team-2' } as any,
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.incident.findFirst).not.toHaveBeenCalled();
    });

    it('uses explicitly cleared duplicate fields instead of old stored values', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        cmndNguoiToGiac: '079123456789',
        sdtNguoiToGiac: '0901234567',
      });
      mockPrisma.incident.update.mockResolvedValue(mockIncident);
      const duplicateSpy = jest
        .spyOn(service, 'findDuplicateCandidates')
        .mockResolvedValue([]);

      await service.update(
        'inc-001',
        {
          cmndNguoiToGiac: null,
          sdtNguoiToGiac: null,
        } as any,
        'actor-001',
      );

      expect(duplicateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ idNumber: null, phone: null }),
        'inc-001',
        undefined,
      );
      duplicateSpy.mockRestore();
    });

    describe('optimistic locking', () => {
      const stalestamp = '2026-01-01T00:00:00.000Z';

      it('throws ConflictException when P2025 with expectedUpdatedAt (stale version)', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue(mockIncident);
        mockPrisma.incident.update.mockRejectedValue({ code: 'P2025' });

        await expect(
          service.update(
            'inc-001',
            { name: 'Edited', expectedUpdatedAt: stalestamp } as any,
            'actor-001',
          ),
        ).rejects.toThrow(ConflictException);
      });

      it('passes updatedAt in where clause when expectedUpdatedAt provided', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue(mockIncident);
        mockPrisma.incident.update.mockResolvedValue({
          ...mockIncident,
          name: 'Edited',
        });

        await service.update(
          'inc-001',
          { name: 'Edited', expectedUpdatedAt: stalestamp } as any,
          'actor-001',
        );

        expect(mockPrisma.incident.update).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({
              id: 'inc-001',
              updatedAt: new Date(stalestamp),
            }),
          }),
        );
      });

      it('uses checked server version when optional client version is absent', async () => {
        mockPrisma.incident.findFirst.mockResolvedValue(mockIncident);
        mockPrisma.incident.update.mockResolvedValue(mockIncident);

        await service.update('inc-001', { name: 'Edited' } as any, 'actor-001');

        const callArgs = mockPrisma.incident.update.mock.calls[0][0];
        expect(callArgs.where.updatedAt).toEqual(mockIncident.updatedAt);
      });
    });
  });

  // ── delete ────────────────────────────────────────────────────────────────

  describe('delete (6 business rules)', () => {
    const reason = 'Nhập sai thông tin, trùng lặp với VV-2026-00001';
    const deletableIncident = {
      ...mockIncident,
      status: IncidentStatus.TIEP_NHAN,
      createdById: 'actor-001',
      createdAt: new Date(), // just created
      petitions: [],
      documents: [],
      linkedCase: null,
      linkedCaseId: null,
    };

    it('1. should soft delete TIEP_NHAN incident by its creator', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(deletableIncident);
      mockPrisma.incident.update.mockResolvedValue({
        ...deletableIncident,
        deletedAt: new Date(),
      });

      const result = await service.delete(
        'inc-001',
        reason,
        'actor-001',
        'OFFICER',
      );

      expect(result.success).toBe(true);
      expect(result.message).toMatch(/xóa/i);
      expect(mockPrisma.incident.update).toHaveBeenCalledWith({
        where: {
          id: 'inc-001',
          deletedAt: null,
          updatedAt: mockIncident.updatedAt,
          status: mockIncident.status,
          intakeStage: undefined,
          assignedTeamId: mockIncident.assignedTeamId,
          investigatorId: mockIncident.investigatorId,
        },
        data: { deletedAt: expect.any(Date), linkedCaseId: null },
      });
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'INCIDENT_DELETED',
          metadata: expect.objectContaining({ reason }),
        }),
        expect.anything(),
      );
    });

    it('2. should reject deletion of non-TIEP_NHAN incident', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...deletableIncident,
        status: IncidentStatus.DANG_XAC_MINH,
      });

      await expect(
        service.delete('inc-001', reason, 'actor-001', 'OFFICER'),
      ).rejects.toThrow(BadRequestException);
    });

    it('3. should reject deletion when petitions are linked', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...deletableIncident,
        petitions: [{ id: 'pet-001' }],
      });

      await expect(
        service.delete('inc-001', reason, 'actor-001', 'OFFICER'),
      ).rejects.toThrow(/đơn thư/);
    });

    it('4. should reject deletion when documents are attached', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...deletableIncident,
        documents: [{ id: 'doc-001' }],
      });

      await expect(
        service.delete('inc-001', reason, 'actor-001', 'OFFICER'),
      ).rejects.toThrow(/tài liệu/);
    });

    it('5. linkedCaseId không còn là blocker — xóa Incident thành công + SetNull INSIDE $transaction', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...deletableIncident,
        linkedCaseId: 'case-001',
        linkedCase: { id: 'case-001' },
      });
      // Use distinct innerTx proxy to verify writes happen INSIDE transaction, not outside
      const innerTx = {
        case: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
        incident: {
          update: jest
            .fn()
            .mockResolvedValue({ ...deletableIncident, deletedAt: new Date() }),
        },
      };
      mockPrisma.$transaction.mockImplementationOnce(async (fn: any) =>
        fn(innerTx),
      );

      const result = await service.delete(
        'inc-001',
        reason,
        'actor-001',
        'OFFICER',
      );

      expect(result.success).toBe(true);
      // Both writes must be inside the transaction (innerTx, not mockPrisma directly)
      expect(innerTx.case.updateMany).toHaveBeenCalledWith({
        where: { linkedIncidentId: 'inc-001' },
        data: { linkedIncidentId: null },
      });
      expect(innerTx.incident.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            deletedAt: expect.any(Date),
            linkedCaseId: null,
          }),
        }),
      );
    });

    it('5b. case.updateMany luôn chạy INSIDE $transaction kể cả khi linkedCaseId = null (hai direction độc lập)', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...deletableIncident,
        linkedCaseId: null,
        linkedCase: null,
      });
      const innerTx = {
        case: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        incident: {
          update: jest
            .fn()
            .mockResolvedValue({ ...deletableIncident, deletedAt: new Date() }),
        },
      };
      mockPrisma.$transaction.mockImplementationOnce(async (fn: any) =>
        fn(innerTx),
      );

      const result = await service.delete(
        'inc-001',
        reason,
        'actor-001',
        'OFFICER',
      );

      expect(result.success).toBe(true);
      // case.updateMany vẫn phải chạy INSIDE transaction (no-op nếu không có Case match)
      expect(innerTx.case.updateMany).toHaveBeenCalledWith({
        where: { linkedIncidentId: 'inc-001' },
        data: { linkedIncidentId: null },
      });
      expect(innerTx.incident.update).toHaveBeenCalled();
    });

    it('6. should reject deletion by non-creator non-admin officer', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(deletableIncident);

      await expect(
        service.delete('inc-001', reason, 'other-officer', 'OFFICER'),
      ).rejects.toThrow(ForbiddenException);
    });

    it("7. should allow admin to delete any officer's incident", async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(deletableIncident);
      mockPrisma.incident.update.mockResolvedValue({
        ...deletableIncident,
        deletedAt: new Date(),
      });

      const result = await service.delete(
        'inc-001',
        reason,
        'admin-001',
        'ADMIN',
      );

      expect(result.success).toBe(true);
    });

    it('8. should reject officer deletion after 72h window', async () => {
      mockSettings.getNumericValue.mockResolvedValue(72); // THOI_HAN_XOA_VU_VIEC
      const oldIncident = {
        ...deletableIncident,
        createdAt: new Date(Date.now() - 73 * 3_600_000), // 73 hours ago
      };
      mockPrisma.incident.findFirst.mockResolvedValue(oldIncident);

      await expect(
        service.delete('inc-001', reason, 'actor-001', 'OFFICER'),
      ).rejects.toThrow(/72 giờ/);
    });

    it('9. should allow admin deletion after 72h window (admin bypass)', async () => {
      const oldIncident = {
        ...deletableIncident,
        createdAt: new Date(Date.now() - 100 * 3_600_000), // 100 hours ago
      };
      mockPrisma.incident.findFirst.mockResolvedValue(oldIncident);
      mockPrisma.incident.update.mockResolvedValue({
        ...oldIncident,
        deletedAt: new Date(),
      });

      const result = await service.delete(
        'inc-001',
        reason,
        'admin-001',
        'ADMIN',
      );

      expect(result.success).toBe(true);
    });

    it('should throw NotFoundException for non-existent incident', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(null);

      await expect(
        service.delete('nonexistent', reason, 'actor-001', 'OFFICER'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ── previewDelete (v0.43 — delete-preflight endpoint) ─────────────────────

  describe('previewDelete (v0.43)', () => {
    it('canDelete=true khi không có blockers; willUnlink.case = null khi không có linkedCase', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.TIEP_NHAN,
        petitions: [],
        documents: [],
        linkedCase: null,
      });
      const result = await service.previewDelete('inc-001');
      expect(result.canDelete).toBe(true);
      expect(result.reasonsIfBlocked).toEqual([]);
      expect(result.willUnlink.case).toBeNull();
    });

    it('willUnlink.case chứa thông tin Case khi có linkedCaseId', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.TIEP_NHAN,
        petitions: [],
        documents: [],
        linkedCase: {
          id: 'case-001',
          name: 'Vu an A',
          caseCode: 'VA-2026-00001',
        },
      });
      const result = await service.previewDelete('inc-001');
      expect(result.canDelete).toBe(true);
      expect(result.willUnlink.case).toEqual({
        id: 'case-001',
        name: 'Vu an A',
        caseCode: 'VA-2026-00001',
      });
    });

    it('canDelete=false khi có petitions liên kết', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.TIEP_NHAN,
        petitions: [{ id: 'pet-001' }],
        documents: [],
        linkedCase: null,
      });
      const result = await service.previewDelete('inc-001');
      expect(result.canDelete).toBe(false);
      expect(result.blockers.petitions).toBe(1);
    });

    it('throws NotFoundException khi incident không tồn tại', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(null);
      await expect(service.previewDelete('nonexistent')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ── updateStatus ──────────────────────────────────────────────────────────

  describe('updateStatus', () => {
    it('should transition TIEP_NHAN -> DANG_XAC_MINH (valid)', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.TIEP_NHAN,
      });
      const updatedIncident = {
        ...mockIncident,
        status: IncidentStatus.DANG_XAC_MINH,
      };
      mockPrisma.incident.update.mockResolvedValue(updatedIncident);
      mockPrisma.$transaction.mockImplementation(async (fn: any) =>
        fn(mockPrisma),
      );

      const result = await service.updateStatus(
        'inc-001',
        { status: IncidentStatus.DANG_XAC_MINH },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(result.data.status).toBe(IncidentStatus.DANG_XAC_MINH);
      expect(mockPrisma.$transaction).toHaveBeenCalledWith(
        expect.any(Function),
      );
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'INCIDENT_STATUS_CHANGED' }),
        mockPrisma,
      );
    });

    it('should transition DANG_XAC_MINH -> TAM_DINH_CHI (valid)', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.DANG_XAC_MINH,
      });
      const updated = { ...mockIncident, status: IncidentStatus.TAM_DINH_CHI };
      mockPrisma.stayEntry.count.mockResolvedValue(0);
      mockPrisma.incident.findUniqueOrThrow.mockResolvedValue(updated);
      mockDoor.suspendIncident.mockResolvedValue({
        entry: { id: 'entry-1', code: 'TDC-2026-00001' },
      });
      mockPrisma.$transaction.mockImplementation(async (fn: any) =>
        fn(mockPrisma),
      );

      const result = await service.updateStatus(
        'inc-001',
        {
          status: IncidentStatus.TAM_DINH_CHI,
          decisionNumber: 'QD-TDC',
          decisionDate: '2026-10-06',
          lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
        },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(result.data.status).toBe(IncidentStatus.TAM_DINH_CHI);
      // Task 15: through the register's door, which answers with the entry it opened.
      expect(mockDoor.suspendIncident).toHaveBeenCalledTimes(1);
      expect(mockDoor.suspendIncident).toHaveBeenCalledWith(
        mockPrisma,
        {
          incidentId: 'inc-001',
          expectedUpdatedAt: undefined,
          decisionNumber: 'QD-TDC',
          decisionDate: new Date('2026-10-06'),
          reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'],
          legalBasisClause: undefined,
          legalBasisContent: undefined,
          // The custody chosen in S-10 is judged by the door on the incident it locks.
          assertCustody: expect.any(Function),
          note: undefined,
        },
        { id: 'actor-001', ipAddress: undefined, userAgent: undefined },
      );
      expect(result).toMatchObject({
        stayEntry: { id: 'entry-1', code: 'TDC-2026-00001' },
      });
      expect(mockPrisma.incident.update).not.toHaveBeenCalled();
    });

    it('should transition TAM_DINH_CHI -> PHUC_HOI_NGUON_TIN (valid)', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.TAM_DINH_CHI,
      });
      // Task 15: a restoration goes back to the status before (here Đang xác minh), not to Phục hồi nguồn tin.
      const updated = { ...mockIncident, status: IncidentStatus.DANG_XAC_MINH };
      mockPrisma.stayEntry.count.mockResolvedValue(0);
      mockPrisma.incident.findUniqueOrThrow.mockResolvedValue(updated);
      mockDoor.restoreIncident.mockResolvedValue({
        entry: { id: 'entry-1', code: 'TDC-2026-00001' },
      });
      mockPrisma.$transaction.mockImplementation(async (fn: any) =>
        fn(mockPrisma),
      );

      const result = await service.updateStatus(
        'inc-001',
        {
          status: IncidentStatus.PHUC_HOI_NGUON_TIN,
          decisionNumber: 'QD-PH',
          decisionDate: '2026-10-06',
        },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(mockDoor.restoreIncident).toHaveBeenCalledWith(
        mockPrisma,
        {
          incidentId: 'inc-001',
          expectedUpdatedAt: undefined,
          restoreDecisionNumber: 'QD-PH',
          restoreDecisionDate: new Date('2026-10-06'),
          restoreBasis: undefined,
          restoreResult: undefined,
          chosenStatus: undefined,
          basisOptional: true,
          // The door opens the legacy entry and picks the default target under its own lock (BR-31, AC-38).
          openLegacyWhenMissing: true,
          defaultTargetByInvestigator: true,
          note: undefined,
        },
        { id: 'actor-001', ipAddress: undefined, userAgent: undefined },
      );
      expect(mockPrisma.incident.update).not.toHaveBeenCalled();
    });

    it('should reject invalid transition TIEP_NHAN -> DA_GIAI_QUYET', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.TIEP_NHAN,
      });

      await expect(
        service.updateStatus(
          'inc-001',
          { status: IncidentStatus.DA_GIAI_QUYET },
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject transitions from terminal status DA_GIAI_QUYET', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.DA_GIAI_QUYET,
      });

      await expect(
        service.updateStatus(
          'inc-001',
          { status: IncidentStatus.TIEP_NHAN },
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject transitions from terminal status DA_CHUYEN_VU_AN', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.DA_CHUYEN_VU_AN,
      });

      await expect(
        service.updateStatus(
          'inc-001',
          { status: IncidentStatus.DANG_XAC_MINH },
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it.each([
      IncidentStatus.DA_CHUYEN_VU_AN,
      IncidentStatus.DA_NHAP_VU_KHAC,
      IncidentStatus.DA_CHUYEN_DON_VI,
    ])(
      'rejects command-only status %s through the generic status endpoint',
      async (status) => {
        mockPrisma.incident.findFirst.mockResolvedValue({
          ...mockIncident,
          status: IncidentStatus.DANG_XAC_MINH,
        });
        await expect(
          service.updateStatus('inc-001', { status }, 'actor-001'),
        ).rejects.toThrow('chức năng nghiệp vụ chuyên biệt');
        expect(mockPrisma.incident.update).not.toHaveBeenCalled();
      },
    );

    it('should throw NotFoundException for non-existent incident', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(null);

      await expect(
        service.updateStatus(
          'nonexistent',
          { status: IncidentStatus.DANG_XAC_MINH },
          'actor-001',
        ),
      ).rejects.toThrow(NotFoundException);
    });

    // GAP-6: lyDoKhongKhoiTo validation (Điều 157 BLTTHS 2015)
    it('KHONG_KHOI_TO without lyDoKhongKhoiTo → throws BadRequestException', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.DANG_XAC_MINH,
      });

      await expect(
        service.updateStatus(
          'inc-001',
          { status: IncidentStatus.KHONG_KHOI_TO },
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('KHONG_KHOI_TO with lyDoKhongKhoiTo → success, field saved', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.DANG_XAC_MINH,
      });
      const updated = {
        ...mockIncident,
        status: IncidentStatus.KHONG_KHOI_TO,
        lyDoKhongKhoiTo: 'KHONG_CO_SU_VIEC',
      };
      mockPrisma.incident.update.mockResolvedValue(updated);
      mockPrisma.$transaction.mockImplementation(async (fn: any) =>
        fn(mockPrisma),
      );

      const result = await service.updateStatus(
        'inc-001',
        {
          status: IncidentStatus.KHONG_KHOI_TO,
          lyDoKhongKhoiTo: 'KHONG_CO_SU_VIEC' as any,
          decisionNumber: 'QD-NOKT',
          decisionDate: '2026-10-06',
        },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(result.data.status).toBe(IncidentStatus.KHONG_KHOI_TO);
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'INCIDENT_STATUS_CHANGED' }),
        mockPrisma,
      );
    });
  });

  // ── mergeInto ─────────────────────────────────────────────────────────────

  describe('mergeInto', () => {
    const targetIncident = {
      ...mockIncident,
      id: 'inc-002',
      code: 'VV-2026-00002',
      name: 'Vu viec target',
    };

    beforeEach(() => {
      mockPrisma.$queryRaw.mockResolvedValue([]);
      mockPrisma.$transaction.mockImplementation(async (fn: any) =>
        fn(mockPrisma),
      );
    });

    it('should merge incident into target successfully', async () => {
      mockPrisma.incident.findFirst
        .mockResolvedValueOnce({
          ...mockIncident,
          status: IncidentStatus.DANG_XAC_MINH,
        })
        .mockResolvedValueOnce(targetIncident);
      const result = await service.mergeInto(
        'inc-001',
        { targetId: 'inc-002' },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(result.message).toContain('VV-2026-00002');
      expect(mockPrisma.$transaction).toHaveBeenCalledWith(
        expect.any(Function),
      );
      expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'INCIDENT_MERGED' }),
        mockPrisma,
      );
    });

    it('should throw BadRequestException when merging into self', async () => {
      await expect(
        service.mergeInto('inc-001', { targetId: 'inc-001' }, 'actor-001'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException when source already merged', async () => {
      mockPrisma.incident.findFirst
        .mockResolvedValueOnce({
          ...mockIncident,
          status: IncidentStatus.DA_NHAP_VU_KHAC,
        })
        .mockResolvedValueOnce(targetIncident);

      await expect(
        service.mergeInto('inc-001', { targetId: 'inc-002' }, 'actor-001'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException when source not found', async () => {
      mockPrisma.incident.findFirst
        .mockResolvedValueOnce(null) // source not found
        .mockResolvedValueOnce(targetIncident);

      await expect(
        service.mergeInto('inc-001', { targetId: 'inc-002' }, 'actor-001'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw NotFoundException when target not found', async () => {
      mockPrisma.incident.findFirst
        .mockResolvedValueOnce(mockIncident) // source found
        .mockResolvedValueOnce(null); // target not found (deleted or nonexistent)

      await expect(
        service.mergeInto('inc-001', { targetId: 'nonexistent' }, 'actor-001'),
      ).rejects.toThrow(NotFoundException);
    });

    it.each([
      { mergedIntoId: 'inc-003', status: IncidentStatus.TIEP_NHAN },
      { mergedIntoId: null, status: TERMINAL_STATUSES[0] },
    ])(
      'rejects an already merged or terminal target: %o',
      async (targetState) => {
        mockPrisma.incident.findFirst
          .mockResolvedValueOnce({
            ...mockIncident,
            status: IncidentStatus.DANG_XAC_MINH,
          })
          .mockResolvedValueOnce({ ...targetIncident, ...targetState });

        await expect(
          service.mergeInto('inc-001', { targetId: 'inc-002' }, 'actor-001'),
        ).rejects.toThrow(BadRequestException);
        expect(mockPrisma.incident.update).not.toHaveBeenCalled();
      },
    );
  });

  // ── transferUnit ──────────────────────────────────────────────────────────

  describe('transferUnit', () => {
    it('should transfer incident to new unit successfully', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(mockIncident);
      mockPrisma.$transaction.mockImplementation(async (fn: any) =>
        fn(mockPrisma),
      );

      const result = await service.transferUnit(
        'inc-001',
        { donViMoi: 'unit-new' },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(result.message).toContain('unit-new');
      expect(mockPrisma.$transaction).toHaveBeenCalledWith(
        expect.any(Function),
      );
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'INCIDENT_TRANSFERRED' }),
        mockPrisma,
      );
    });

    it('preserves intake source and records only the transfer destination', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        unitId: null,
        donViGiaiQuyet: 'DV-fallback',
      });
      mockPrisma.$transaction.mockImplementation(async (fn: any) =>
        fn(mockPrisma),
      );

      await service.transferUnit(
        'inc-001',
        { donViMoi: 'unit-new' },
        'actor-001',
      );

      const updateCall = mockPrisma.incident.update.mock.calls.at(-1)?.[0];
      expect(updateCall.data.chuyenTuDonVi).toBeUndefined();
      expect(updateCall.data.chuyenDenDonVi).toBe('unit-new');
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({ donViCu: 'DV-fallback' }),
        }),
        mockPrisma,
      );
    });

    it('should throw NotFoundException when incident not found', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(null);

      await expect(
        service.transferUnit(
          'nonexistent',
          { donViMoi: 'unit-new' },
          'actor-001',
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ── getStats ──────────────────────────────────────────────────────────────

  // PR2/T1: getStats signature refactored to (query, dataScope) returning
  // { total, byStatus } exhaustive. Detailed coverage in incidents-stats.service.spec.ts.
  describe('getStats (legacy contract removed in PR2/T1)', () => {
    it('returns { total, byStatus } exhaustive — see incidents-stats.service.spec.ts', async () => {
      mockPrisma.incident.groupBy.mockResolvedValue([
        { status: IncidentStatus.TIEP_NHAN, _count: { _all: 5 } },
        { status: IncidentStatus.DANG_XAC_MINH, _count: { _all: 3 } },
        { status: IncidentStatus.DA_GIAI_QUYET, _count: { _all: 10 } },
      ]);

      const result = await service.getStats({}, null);

      expect(result.total).toBe(18);
      expect(result.byStatus[IncidentStatus.TIEP_NHAN]).toBe(5);
      expect(result.byStatus[IncidentStatus.DANG_XAC_MINH]).toBe(3);
      expect(result.byStatus[IncidentStatus.DA_GIAI_QUYET]).toBe(10);
    });

    it('applies data scope filter when provided', async () => {
      mockPrisma.incident.groupBy.mockResolvedValue([]);

      await service.getStats(
        {},
        {
          userIds: ['user-001'],
          teamIds: [],
          writableTeamIds: [],
          writableUserIds: ['user-001'],
        },
      );

      expect(mockPrisma.incident.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: expect.any(Array),
          }),
        }),
      );
    });
  });

  // ── assignInvestigator ────────────────────────────────────────────────────

  describe('assignInvestigator', () => {
    it('should assign investigator and set DANG_XAC_MINH status', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(mockIncident);
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-inv',
        firstName: 'Tran',
        lastName: 'Van B',
      });
      mockPrisma.incident.update.mockResolvedValue({
        ...mockIncident,
        investigatorId: 'user-inv',
        status: IncidentStatus.DANG_XAC_MINH,
      });

      const result = await service.assignInvestigator(
        'inc-001',
        { investigatorId: 'user-inv' },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(mockPrisma.incident.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            investigatorId: 'user-inv',
            status: IncidentStatus.DANG_XAC_MINH,
          }),
        }),
      );
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'INCIDENT_ASSIGNED' }),
      );
    });

    it('should reject assignment for terminal status incident', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.DA_GIAI_QUYET,
      });

      await expect(
        service.assignInvestigator(
          'inc-001',
          { investigatorId: 'user-inv' },
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException when investigator not found', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(mockIncident);
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.assignInvestigator(
          'inc-001',
          { investigatorId: 'invalid' },
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException when incident not found', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(null);

      await expect(
        service.assignInvestigator(
          'nonexistent',
          { investigatorId: 'user-inv' },
          'actor-001',
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('allows dispatcher (canDispatch=true) to assign incident outside own scope', async () => {
      const outsideScope = {
        assignedTeamId: 'other-team',
        investigatorId: 'other-user',
      };
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        ...outsideScope,
      });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-inv',
        firstName: 'X',
        lastName: 'Y',
      });
      mockPrisma.incident.update.mockResolvedValue({
        ...mockIncident,
        investigatorId: 'user-inv',
      });

      const dispatcherScope = {
        teamIds: ['own-team'],
        userIds: ['actor-001'],
        writableTeamIds: ['own-team'],
        writableUserIds: ['actor-001'],
        canDispatch: true,
      };

      await expect(
        service.assignInvestigator(
          'inc-001',
          { investigatorId: 'user-inv' },
          'actor-001',
          {},
          dispatcherScope,
        ),
      ).resolves.toMatchObject({ success: true });
    });

    it('throws BadRequestException when assignedTeamId provided but investigator not in team', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        assignedTeamId: null,
      });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-inv',
        firstName: 'X',
        lastName: 'Y',
      });
      mockPrisma.team.findFirst.mockResolvedValue({
        id: 'team-b',
        isActive: true,
      });
      mockPrisma.userTeam.findFirst.mockResolvedValue(null);

      const dispatcherScope = {
        teamIds: ['own-team'],
        userIds: ['actor-001'],
        writableTeamIds: ['own-team'],
        writableUserIds: ['actor-001'],
        canDispatch: true,
      };

      await expect(
        service.assignInvestigator(
          'inc-001',
          { investigatorId: 'user-inv', assignedTeamId: 'team-b' },
          'actor-001',
          {},
          dispatcherScope,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ── prosecute ─────────────────────────────────────────────────────────────

  describe('prosecute', () => {
    it('should prosecute DANG_XAC_MINH incident using $transaction', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.DANG_XAC_MINH,
      });

      const mockCaseRecord = { id: 'case-new', name: 'Vu an moi' };
      mockPrisma.$transaction.mockImplementation(async (fn: any) => {
        const tx = {
          case: { create: jest.fn().mockResolvedValue(mockCaseRecord) },
          incident: { update: jest.fn().mockResolvedValue({}) },
          incidentStatusHistory: { create: jest.fn().mockResolvedValue({}) },
          documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
        };
        return fn(tx);
      });

      setSourceFixtureScope(mockPrisma, null);
      const result = await service.prosecute(
        'inc-001',
        {
          caseName: 'Vu an moi',
          prosecutionDecision: 'QD-001',
          prosecutionDate: '2026-10-06',
          crime: 'Hinh su',
        },
        'actor-001',
      );

      expect(result.success).toBe(true);
      expect(result.data.case).toEqual(mockCaseRecord);
      expect(result.data.incident.status).toBe(IncidentStatus.DA_CHUYEN_VU_AN);
      expect(mockPrisma.$transaction).toHaveBeenCalled();
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'INCIDENT_PROSECUTED' }),
        expect.objectContaining({
          incidentStatusHistory: expect.objectContaining({
            create: expect.any(Function),
          }),
        }),
      );
    });

    it('should also allow prosecute from DA_PHAN_CONG status', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.DA_PHAN_CONG,
      });

      const mockCaseRecord = { id: 'case-new', name: 'Vu an' };
      mockPrisma.$transaction.mockImplementation(async (fn: any) => {
        const tx = {
          case: { create: jest.fn().mockResolvedValue(mockCaseRecord) },
          incident: { update: jest.fn().mockResolvedValue({}) },
          incidentStatusHistory: { create: jest.fn().mockResolvedValue({}) },
          documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
        };
        return fn(tx);
      });

      setSourceFixtureScope(mockPrisma, null);
      const result = await service.prosecute(
        'inc-001',
        {
          caseName: 'Vu an',
          prosecutionDecision: 'QD-001',
          prosecutionDate: '2026-10-06',
          crime: 'Hinh su',
        },
        'actor-001',
      );

      expect(result.success).toBe(true);
    });

    it('should reject prosecute from TIEP_NHAN status', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.TIEP_NHAN,
      });

      setSourceFixtureScope(mockPrisma, null);
      await expect(
        service.prosecute(
          'inc-001',
          {
            caseName: 'Test',
            prosecutionDecision: 'QD-001',
            prosecutionDate: '2026-10-06',
            crime: 'Test',
          },
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject prosecute from terminal status', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue({
        ...mockIncident,
        status: IncidentStatus.DA_GIAI_QUYET,
      });

      setSourceFixtureScope(mockPrisma, null);
      await expect(
        service.prosecute(
          'inc-001',
          {
            caseName: 'Test',
            prosecutionDecision: 'QD-001',
            prosecutionDate: '2026-10-06',
            crime: 'Test',
          },
          'actor-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException when incident not found', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(null);

      setSourceFixtureScope(mockPrisma, null);
      await expect(
        service.prosecute(
          'nonexistent',
          {
            caseName: 'Test',
            prosecutionDecision: 'QD-001',
            prosecutionDate: '2026-10-06',
            crime: 'Test',
          },
          'actor-001',
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ── getInvestigators ──────────────────────────────────────────────────────

  describe('getInvestigators', () => {
    it('should return list of active investigators', async () => {
      const mockUsers = [
        {
          id: 'user-001',
          firstName: 'A',
          lastName: 'B',
          username: 'ab',
          email: 'a@b.c',
          workId: 'W1',
        },
      ];
      mockPrisma.user.findMany = jest.fn().mockResolvedValue(mockUsers);

      const result = await service.getInvestigators();

      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(1);
    });

    it('should filter investigators by search term', async () => {
      mockPrisma.user.findMany = jest.fn().mockResolvedValue([]);

      await service.getInvestigators('Nguyen');

      expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            isActive: true,
            OR: expect.arrayContaining([
              expect.objectContaining({
                firstName: { contains: 'Nguyen', mode: 'insensitive' },
              }),
            ]),
          }),
        }),
      );
    });
  });

  // ── VALID_TRANSITIONS exhaustive check ────────────────────────────────────

  describe('VALID_TRANSITIONS (constants)', () => {
    it('should have TIEP_NHAN as a source with 4 valid targets', () => {
      const targets = VALID_TRANSITIONS[IncidentStatus.TIEP_NHAN];
      expect(targets).toBeDefined();
      expect(targets).toHaveLength(4);
      expect(targets).toContain(IncidentStatus.DANG_XAC_MINH);
      expect(targets).toContain(IncidentStatus.DA_PHAN_CONG);
      expect(targets).toContain(IncidentStatus.DA_CHUYEN_DON_VI);
      expect(targets).toContain(IncidentStatus.PHAN_LOAI_DAN_SU);
    });

    it('should not define outgoing transitions for DA_GIAI_QUYET', () => {
      const targets = VALID_TRANSITIONS[IncidentStatus.DA_GIAI_QUYET];
      expect(targets).toBeUndefined();
    });

    it('should not define outgoing transitions for DA_CHUYEN_VU_AN', () => {
      const targets = VALID_TRANSITIONS[IncidentStatus.DA_CHUYEN_VU_AN];
      expect(targets).toBeUndefined();
    });

    it('should have QUA_HAN with valid recovery transitions', () => {
      const targets = VALID_TRANSITIONS[IncidentStatus.QUA_HAN];
      expect(targets).toBeDefined();
      expect(targets).toContain(IncidentStatus.DANG_XAC_MINH);
      expect(targets).toContain(IncidentStatus.DA_PHAN_CONG);
      expect(targets).toContain(IncidentStatus.TAM_DINH_CHI);
    });

    it('should have TAM_DINH_CHI -> PHUC_HOI_NGUON_TIN, TDC_HET_THOI_HIEU, TDC_HTH_KHONG_KT', () => {
      const targets = VALID_TRANSITIONS[IncidentStatus.TAM_DINH_CHI];
      expect(targets).toHaveLength(3);
      expect(targets).toContain(IncidentStatus.PHUC_HOI_NGUON_TIN);
      expect(targets).toContain(IncidentStatus.TDC_HET_THOI_HIEU);
      expect(targets).toContain(IncidentStatus.TDC_HTH_KHONG_KT);
    });
  });

  // ── extendDeadline ────────────────────────────────────────────────────────

  describe('extendDeadline', () => {
    const baseDeadline = new Date('2026-03-01');

    it('first extension: soLanGiaHan=0 → success, becomes 1, deadline+=60d, snapshots rule version', async () => {
      const incident = {
        ...mockIncident,
        soLanGiaHan: 0,
        deadline: baseDeadline,
        maxExtensionsSnapshot: 2,
      };
      const updated = { ...incident, soLanGiaHan: 1, ngayGiaHan: new Date() };
      mockPrisma.incident.findFirst
        .mockResolvedValueOnce(incident)
        .mockResolvedValueOnce(updated);
      mockDeadlineRules.getActive.mockImplementationOnce((key: string) =>
        Promise.resolve({
          id: `rule_init_${key}`,
          ruleKey: key,
          value: 60,
          status: 'active',
        }),
      );
      mockPrisma.incident.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.extendDeadline('inc-001', 'actor-001', {});

      expect(result.success).toBe(true);
      const expectedDeadline = new Date(baseDeadline);
      expectedDeadline.setDate(expectedDeadline.getDate() + 60);
      expect(mockPrisma.incident.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            deadline: expectedDeadline,
            soLanGiaHan: { increment: 1 },
            giaHan1RuleVersionId: 'rule_init_THOI_HAN_GIA_HAN_1',
          }),
        }),
      );
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'INCIDENT_DEADLINE_EXTENDED' }),
      );
    });

    it('second extension: soLanGiaHan=1 → success, becomes 2, snapshots giaHan2RuleVersionId', async () => {
      const incident = {
        ...mockIncident,
        soLanGiaHan: 1,
        deadline: baseDeadline,
        maxExtensionsSnapshot: 2,
      };
      const updated = { ...incident, soLanGiaHan: 2, ngayGiaHan: new Date() };
      mockPrisma.incident.findFirst
        .mockResolvedValueOnce(incident)
        .mockResolvedValueOnce(updated);
      mockPrisma.incident.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.extendDeadline('inc-001', 'actor-001', {});

      expect(result.success).toBe(true);
      expect(mockPrisma.incident.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            soLanGiaHan: { increment: 1 },
            giaHan2RuleVersionId: 'rule_init_THOI_HAN_GIA_HAN_2',
          }),
        }),
      );
    });

    it('third attempt: soLanGiaHan=2 → throws BadRequestException using maxExtensionsSnapshot', async () => {
      const incident = {
        ...mockIncident,
        soLanGiaHan: 2,
        deadline: baseDeadline,
        maxExtensionsSnapshot: 2,
      };
      mockPrisma.incident.findFirst.mockResolvedValue(incident);

      await expect(
        service.extendDeadline('inc-001', 'actor-001', {}),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.incident.updateMany).not.toHaveBeenCalled();
    });

    it('incident not found → throws NotFoundException', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(null);
      await expect(
        service.extendDeadline('no-such-id', 'actor-001', {}),
      ).rejects.toThrow(NotFoundException);
    });

    it('incident with no deadline → throws BadRequestException', async () => {
      const incident = {
        ...mockIncident,
        soLanGiaHan: 0,
        deadline: null,
        maxExtensionsSnapshot: 2,
      };
      mockPrisma.incident.findFirst.mockResolvedValue(incident);
      await expect(
        service.extendDeadline('inc-001', 'actor-001', {}),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.incident.updateMany).not.toHaveBeenCalled();
    });

    it('out-of-scope incident → throws ForbiddenException when dataScope provided', async () => {
      const incident = {
        ...mockIncident,
        soLanGiaHan: 0,
        deadline: baseDeadline,
        investigatorId: 'other-user',
        assignedTeamId: 'other-team',
        maxExtensionsSnapshot: 2,
      };
      mockPrisma.incident.findFirst.mockResolvedValue(incident);

      const dataScope = {
        teamIds: ['my-team'],
        userIds: ['actor-001'],
        writableTeamIds: ['my-team'],
        writableUserIds: ['actor-001'],
      };
      await expect(
        service.extendDeadline('inc-001', 'actor-001', {}, dataScope),
      ).rejects.toThrow();
      expect(mockPrisma.incident.updateMany).not.toHaveBeenCalled();
    });

    it('extensionDays=0 in active rule → throws BadRequestException', async () => {
      const incident = {
        ...mockIncident,
        soLanGiaHan: 0,
        deadline: baseDeadline,
        maxExtensionsSnapshot: 2,
      };
      mockPrisma.incident.findFirst.mockResolvedValue(incident);
      mockDeadlineRules.getActive.mockImplementationOnce((key: string) =>
        Promise.resolve({
          id: `rule_init_${key}`,
          ruleKey: key,
          value: 0,
          status: 'active',
        }),
      );

      await expect(
        service.extendDeadline('inc-001', 'actor-001', {}),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.incident.updateMany).not.toHaveBeenCalled();
    });

    it('READ-grant scope cannot extend deadline (writableTeamIds enforcement)', async () => {
      // Incident belongs to 'read-only-team' — actor has READ grant (team in teamIds, not writableTeamIds)
      const incident = {
        ...mockIncident,
        soLanGiaHan: 0,
        deadline: baseDeadline,
        assignedTeamId: 'read-only-team',
        investigatorId: 'other-user',
      };
      mockPrisma.incident.findFirst.mockResolvedValue(incident);
      // checkWriteScope throws before getNumericValue is called — no mock needed

      const readOnlyScope = {
        teamIds: ['read-only-team'],
        userIds: ['actor-001'],
        writableTeamIds: [],
        writableUserIds: ['actor-001'],
      };
      await expect(
        service.extendDeadline('inc-001', 'actor-001', {}, readOnlyScope),
      ).rejects.toThrow(ForbiddenException);
      expect(mockPrisma.incident.updateMany).not.toHaveBeenCalled();
    });
  });

  // ── PHASE_STATUSES constant ───────────────────────────────────────────────

  describe('PHASE_STATUSES (constants)', () => {
    it('should map all 15 statuses to exactly one phase', () => {
      const allStatuses = Object.values(PHASE_STATUSES).flat();
      // Every status appears exactly once (no duplicates)
      const uniqueStatuses = new Set(allStatuses);
      expect(uniqueStatuses.size).toBe(allStatuses.length);
      // Total count is 15
      expect(allStatuses).toHaveLength(15);
    });

    it('should have 4 phases', () => {
      const phases = Object.keys(PHASE_STATUSES);
      expect(phases).toHaveLength(4);
      expect(phases).toContain('tiep-nhan');
      expect(phases).toContain('xac-minh');
      expect(phases).toContain('ket-qua');
      expect(phases).toContain('tam-dinh-chi');
    });
  });

  // ── restore (v0.32.0.0) ────────────────────────────────────────────────
  describe('restore (v0.32.0.0)', () => {
    const REASON = 'Khôi phục vụ việc do nhập sai';
    const ACTOR_ID = 'admin-001';

    const setupDeletedIncident = () => {
      const deleted = {
        ...mockIncident,
        deletedAt: new Date(Date.now() - 24 * 3_600_000),
      };
      mockPrisma.incident.findFirst.mockResolvedValue(deleted);
      mockPrisma.$transaction.mockImplementation(async (cb: any) => {
        const tx = {
          incident: {
            update: jest
              .fn()
              .mockResolvedValue({ ...deleted, deletedAt: null }),
          },
        };
        await cb(tx);
      });
      return deleted;
    };

    it('BE-R7a: throws NotFound khi record không tồn tại', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(null);
      await expect(service.restore('nope', REASON, ACTOR_ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('BE-R7b: throws NotFound khi chưa bị xóa (filter deletedAt:{not:null})', async () => {
      mockPrisma.incident.findFirst.mockResolvedValue(null);
      await expect(
        service.restore('inc-001', REASON, ACTOR_ID),
      ).rejects.toThrow(/chưa bị xóa/);
      expect(mockPrisma.incident.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'inc-001', deletedAt: { not: null } },
        }),
      );
    });

    it('BE-R7c: success — set deletedAt=null + audit INCIDENT_RESTORED', async () => {
      setupDeletedIncident();
      const result = await service.restore('inc-001', REASON, ACTOR_ID);
      expect(result.success).toBe(true);
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'INCIDENT_RESTORED',
          metadata: expect.objectContaining({
            reason: REASON,
            hoursAfterDeletion: expect.any(Number),
          }),
        }),
        expect.anything(),
      );
    });

    it('BE-R7d: concurrent restore (P2025) → BadRequest', async () => {
      setupDeletedIncident();
      const p2025 = new Prisma.PrismaClientKnownRequestError(
        'Record not found',
        { code: 'P2025', clientVersion: '7.8.0' },
      );
      mockPrisma.$transaction.mockRejectedValueOnce(p2025);
      await expect(
        service.restore('inc-001', REASON, ACTOR_ID),
      ).rejects.toThrow(/đã được khôi phục/);
    });
  });
});

/** Rà độc lập 19/09/2026: gộp vụ việc chỉ kiểm vụ việc NGUỒN — đích ngoài phạm vi vẫn nhận đơn thư/tài liệu nối sang. */
describe('IncidentsService.mergeInto — kiểm phạm vi cả vụ việc đích', () => {
  it('đích ngoài phạm vi ghi → 403, không ghi', async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        {
          provide: CaseChildAccessService,
          useValue: ordinaryChildFixture(mockPrisma),
        },
        {
          provide: CaseSourceCreationService,
          useValue: ordinarySourceFixture(mockPrisma),
        },
        IncidentsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
        { provide: SettingsService, useValue: mockSettings },
        { provide: DeadlineRulesService, useValue: mockDeadlineRules },
        { provide: DocumentNumbersService, useValue: mockDocNums },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
        { provide: StayRegisterService, useValue: {} },
      ],
    }).compile();
    const service = module.get<IncidentsService>(IncidentsService);
    jest.clearAllMocks();
    mockPrisma.$queryRaw.mockResolvedValue([]);
    mockPrisma.$transaction.mockImplementation(async (fn: any) =>
      fn(mockPrisma),
    );
    mockPrisma.incident.findFirst.mockImplementation(
      (args: { where: { id: string } }) =>
        Promise.resolve(
          args.where.id === 'nguon'
            ? {
                id: 'nguon',
                investigatorId: 'u1',
                assignedTeamId: 't1',
                status: 'TIEP_NHAN',
              }
            : {
                id: 'dich',
                investigatorId: 'u-khac',
                assignedTeamId: 't-khac',
                status: 'TIEP_NHAN',
              },
        ),
    );
    const trans = jest.spyOn(mockPrisma, '$transaction');
    await expect(
      service.mergeInto(
        'nguon',
        { targetId: 'dich' } as never,
        'u1',
        undefined,
        {
          userIds: ['u1'],
          teamIds: ['t1'],
          writableTeamIds: ['t1'],
          writableUserIds: ['u1'],
        },
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(trans).toHaveBeenCalledWith(expect.any(Function));
    expect(mockPrisma.incident.update).not.toHaveBeenCalled();
    trans.mockRestore();
  });
});

/**
 * BUG-010 (tồn đọng PR #220, 19/09/2026): khởi tố từ vụ việc tạo vụ án KHÔNG có mã (`caseCode` null) — cột không có
 * mặc định, còn đường tạo vụ án thường thì cấp mã qua bộ đếm CASE. Vụ án không mã chìm cuối danh sách sắp theo STT, rơi
 * khỏi tìm theo mã và bản in trống ô số. Prod chưa có ca nào chỉ vì đường này chưa ai dùng.
 */
describe('IncidentsService.prosecute — cấp mã vụ án', () => {
  // Vụ án sinh từ chuyển/khởi tố cũng phải báo "vừa được tạo" như đường tạo thường (rà mã 19/09/2026).
  const phatSuKien = { emit: jest.fn() };

  it('cấp mã qua bộ đếm CASE trong CÙNG giao dịch và gắn nhật ký số với vụ án mới, phát case.created', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        {
          provide: CaseChildAccessService,
          useValue: ordinaryChildFixture(mockPrisma),
        },
        {
          provide: CaseSourceCreationService,
          useValue: ordinarySourceFixture(mockPrisma),
        },
        IncidentsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
        { provide: DocumentNumbersService, useValue: mockDocNums },
        { provide: SettingsService, useValue: mockSettings },
        { provide: DeadlineRulesService, useValue: mockDeadlineRules },
        { provide: EventEmitter2, useValue: phatSuKien },
        { provide: StayRegisterService, useValue: {} },
      ],
    }).compile();
    const service = moduleRef.get(IncidentsService);
    mockPrisma.incident.findFirst.mockResolvedValue({
      ...mockIncident,
      status: IncidentStatus.DANG_XAC_MINH,
    });
    mockDocNums.commitWithTx.mockResolvedValueOnce({
      number: '2026-11722',
      logId: 'log-case',
      changed: false,
    });
    const tx = {
      case: {
        create: jest
          .fn()
          .mockResolvedValue({ id: 'case-new', caseCode: '2026-11722' }),
      },
      incident: { update: jest.fn().mockResolvedValue({}) },
      incidentStatusHistory: { create: jest.fn().mockResolvedValue({}) },
      documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
    };
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(tx));

    setSourceFixtureScope(mockPrisma, null);
    await service.prosecute(
      'inc-001',
      {
        caseName: 'VA',
        prosecutionDecision: 'QD',
        prosecutionDate: '2026-10-06',
        crime: 'X',
      } as any,
      'actor-001',
    );

    expect(mockDocNums.commitWithTx).toHaveBeenCalledWith(
      'CASE',
      { userId: 'actor-001' },
      tx,
    );
    expect(tx.case.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ caseCode: '2026-11722' }),
      }),
    );
    expect(tx.documentNumberLog.update).toHaveBeenCalledWith({
      where: { id: 'log-case' },
      data: { documentId: 'case-new' },
    });
    expect(phatSuKien.emit).toHaveBeenCalledWith(
      'case.created',
      expect.objectContaining({ caseId: 'case-new', caseCode: '2026-11722' }),
    );
  });
});
