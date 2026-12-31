/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/**
 * DashboardService Unit Tests
 *
 * getStats:
 *   - returns { success: true, data } with all required count fields
 *   - returns zeroes when DB is empty
 *
 * getCharts:
 *   - returns { success: true, data: { trends, structure } }
 *   - trends array has 12 entries (one per month)
 *
 * getBadgeCounts:
 *   - returns { success: true, data } with cases/suspects/petitions/incidents/overdueRecords
 */

import { Test, TestingModule } from '@nestjs/testing';
import { DashboardService } from './dashboard.service';
import { MANAGEMENT_VIEW } from '../incidents/incidents.constants';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { CaseGraphAccessService } from '../reports/graph-access/case-graph-access.service';
import { ReportsService } from '../reports/reports.service';
import { KY_THONG_KE, TRUONG_NGAY_THONG_KE } from '../common/utils/thong-ke-ky.util';

// Kỳ thống kê: badge trên thanh menu phải đếm theo cùng kỳ với thẻ số và danh sách.
const mockSettings = {
  getKyThongKe: jest.fn(),
};

const mockReports = { countOverdue: jest.fn().mockResolvedValue(0) };

// ─── Mock Prisma ──────────────────────────────────────────────────────────────

const mockPrisma = {
  case: {
    count: jest.fn().mockResolvedValue(0),
    groupBy: jest.fn().mockResolvedValue([]),
  },
  incident: {
    count: jest.fn().mockResolvedValue(0),
  },
  petition: {
    count: jest.fn().mockResolvedValue(0),
  },
  subject: {
    count: jest.fn().mockResolvedValue(0),
  },
};

// ─── Test Suite ───────────────────────────────────────────────────────────────

describe('DashboardService', () => {
  let service: DashboardService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DashboardService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: SettingsService, useValue: mockSettings },
        { provide: ReportsService, useValue: mockReports },
        { provide: CaseGraphAccessService, useValue: { run: (_actorId: string, call: () => unknown) => call() } },
      ],
    }).compile();

    service = module.get<DashboardService>(DashboardService);
    jest.clearAllMocks();
    mockPrisma.case.count.mockResolvedValue(0);
    mockPrisma.incident.count.mockResolvedValue(0);
    mockPrisma.petition.count.mockResolvedValue(0);
    mockPrisma.subject.count.mockResolvedValue(0);
    mockPrisma.case.groupBy.mockResolvedValue([]);
    mockSettings.getKyThongKe.mockResolvedValue({
      ky: KY_THONG_KE.THANG_HIEN_TAI,
      truong: TRUONG_NGAY_THONG_KE.NGAY_TIEP_NHAN,
      tuNgay: '2026-08-01',
      denNgay: '2026-08-31',
    });
  });

  // ── getStats ───────────────────────────────────────────────────────────────

  describe('getStats', () => {
    it('returns { success: true, data } with all required count fields', async () => {
      mockPrisma.case.count
        .mockResolvedValueOnce(10) // totalCases
        .mockResolvedValueOnce(3)  // newCasesThisMonth
        .mockResolvedValueOnce(2)  // overdueCases
        .mockResolvedValueOnce(5); // processedCases
      mockPrisma.incident.count.mockResolvedValue(7);
      mockPrisma.petition.count.mockResolvedValue(4);

      const result = await service.getStats(null, 'me');

      expect(result).toHaveProperty('success', true);
      expect(result.data).toHaveProperty('totalCases', 10);
      expect(result.data).toHaveProperty('newCases', 3);
      expect(result.data).toHaveProperty('overdueCases', 2);
      expect(result.data).toHaveProperty('processedCases', 5);
      expect(result.data).toHaveProperty('totalIncidents', 7);
      expect(result.data).toHaveProperty('totalPetitions', 4);
    });

    it('returns all-zero counts when DB is empty', async () => {
      const result = await service.getStats(null, 'me');

      expect(result.success).toBe(true);
      expect(result.data.totalCases).toBe(0);
      expect(result.data.newCases).toBe(0);
      expect(result.data.overdueCases).toBe(0);
      expect(result.data.processedCases).toBe(0);
      expect(result.data.totalIncidents).toBe(0);
      expect(result.data.totalPetitions).toBe(0);
    });

    it('calls prisma.case.count at least 3 times (total, new, overdue, processed)', async () => {
      await service.getStats(null, 'me');
      expect(mockPrisma.case.count.mock.calls.length).toBeGreaterThanOrEqual(3);
    });
  });

  // ── getCharts ──────────────────────────────────────────────────────────────

  describe('getCharts', () => {
    it('returns { success: true, data: { trends, structure } }', async () => {
      const result = await service.getCharts();

      expect(result).toHaveProperty('success', true);
      expect(result.data).toHaveProperty('trends');
      expect(result.data).toHaveProperty('structure');
      expect(Array.isArray(result.data.trends)).toBe(true);
      expect(Array.isArray(result.data.structure)).toBe(true);
    });

    it('trends array has exactly 12 entries with month labels T1–T12', async () => {
      const result = await service.getCharts();

      expect(result.data.trends).toHaveLength(12);
      expect(result.data.trends[0].month).toBe('T1');
      expect(result.data.trends[11].month).toBe('T12');
    });

    it('maps groupBy result into structure array with name and value', async () => {
      mockPrisma.case.groupBy.mockResolvedValue([
        { status: 'DANG_DIEU_TRA', _count: { id: 5 } },
        { status: 'TIEP_NHAN', _count: { id: 3 } },
      ]);

      const result = await service.getCharts();

      const structure = result.data.structure;
      expect(structure.length).toBeGreaterThanOrEqual(2);
      const investigating = structure.find((s: { name: string }) => s.name === 'Đang điều tra');
      expect(investigating).toBeDefined();
      expect(investigating!.value).toBe(5);
    });
  });

  // ── getBadgeCounts ─────────────────────────────────────────────────────────

  describe('getBadgeCounts', () => {
    it('returns { success: true, data } with all badge fields', async () => {
      mockPrisma.case.count
        .mockResolvedValueOnce(10); // totalCases
      mockPrisma.subject.count.mockResolvedValue(4);
      mockPrisma.petition.count.mockResolvedValue(6);
      mockPrisma.incident.count.mockResolvedValue(8);

      const result = await service.getBadgeCounts(null, 'me');

      expect(result).toHaveProperty('success', true);
      expect(result.data).toHaveProperty('cases');
      expect(result.data).toHaveProperty('suspects');
      expect(result.data).toHaveProperty('petitions');
      expect(result.data).toHaveProperty('incidents');
      expect(result.data).toHaveProperty('overdueRecords');
    });
  });
});

// ── Kỳ thống kê ─────────────────────────────────────────────────────────────
// Anh yêu cầu 25/08/2026: con số trên thanh menu cũng phải theo kỳ thống kê như thẻ số và
// danh sách. Trước đây badge đếm toàn bộ, nên menu nói 46.660 trong khi trang danh sách
// (đã theo kỳ) nói vài trăm — hai con số cho cùng một thứ.
describe('DashboardService — badge theo kỳ thống kê', () => {
  let service: DashboardService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DashboardService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: SettingsService, useValue: mockSettings },
        { provide: ReportsService, useValue: mockReports },
        { provide: CaseGraphAccessService, useValue: { run: (_actorId: string, call: () => unknown) => call() } },
      ],
    }).compile();
    service = module.get<DashboardService>(DashboardService);
    jest.clearAllMocks();
    mockPrisma.case.count.mockResolvedValue(0);
    mockPrisma.incident.count.mockResolvedValue(0);
    mockPrisma.petition.count.mockResolvedValue(0);
    mockPrisma.subject.count.mockResolvedValue(0);
  });

  it('đếm trong khoảng của kỳ, theo NGÀY TIẾP NHẬN', async () => {
    mockSettings.getKyThongKe.mockResolvedValue({
      ky: KY_THONG_KE.THANG_HIEN_TAI,
      truong: TRUONG_NGAY_THONG_KE.NGAY_TIEP_NHAN,
      tuNgay: '2026-08-01',
      denNgay: '2026-08-31',
    });

    await service.getBadgeCounts(null, 'me');

    const wherePetition = mockPrisma.petition.count.mock.calls[0][0].where;
    // The column and the bounds of the list: `ngayDeXuat`, the last day of the period included.
    expect(wherePetition.receivedDate).toBeUndefined();
    expect(wherePetition.ngayDeXuat).toEqual({
      gte: new Date('2026-08-01T00:00:00'),
      lte: new Date('2026-08-31T23:59:59.999'),
    });

    const whereIncident = mockPrisma.incident.count.mock.calls[0][0].where;
    expect(whereIncident.ngayDeXuat).toBeDefined();
  });

  it('chọn NGÀY TẠO thì lọc theo createdAt, KHÔNG theo cột tiếp nhận', async () => {
    mockSettings.getKyThongKe.mockResolvedValue({
      ky: KY_THONG_KE.NAM_HIEN_TAI,
      truong: TRUONG_NGAY_THONG_KE.NGAY_TAO,
      tuNgay: '2026-01-01',
      denNgay: '2026-12-31',
    });

    await service.getBadgeCounts(null, 'me');

    const wherePetition = mockPrisma.petition.count.mock.calls[0][0].where;
    expect(wherePetition.createdAt).toBeDefined();
    expect(wherePetition.ngayDeXuat).toBeUndefined();
  });

  /**
   * TAT_CA phải đếm TOÀN BỘ, không được lặng lẽ thành một khoảng.
   *
   * `tuNgay`/`denNgay` là `null`; nếu tầng này dựng `{ gte: new Date(null) }` thì ra
   * `Invalid Date` và mọi badge về 0 mà không lỗi nào được ném.
   */
  it('kỳ TAT_CA → không thêm điều kiện ngày nào', async () => {
    mockSettings.getKyThongKe.mockResolvedValue({
      ky: KY_THONG_KE.TAT_CA,
      truong: TRUONG_NGAY_THONG_KE.NGAY_TIEP_NHAN,
      tuNgay: null,
      denNgay: null,
    });

    await service.getBadgeCounts(null, 'me');

    const wherePetition = mockPrisma.petition.count.mock.calls[0][0].where;
    expect(wherePetition.ngayDeXuat).toBeUndefined();
    expect(wherePetition.createdAt).toBeUndefined();
  });

  /**
   * BH-20: the badge is the total of the list it opens. It left out the petitions that are resolved or archived, so it
   * read 962 beside a list of 965, and those two statuses are not even all the finished ones.
   */
  it('counts every status, as the lists do; cases stay REGULAR and incidents keep the default view', async () => {
    await service.getBadgeCounts(null, 'me');

    expect(mockPrisma.case.count.mock.calls[0][0].where.caseType).toBe('REGULAR');
    expect(mockPrisma.petition.count.mock.calls[0][0].where).not.toHaveProperty('status');
    const incident = mockPrisma.incident.count.mock.calls[0][0].where;
    expect(incident).not.toHaveProperty('status');
    expect(incident).toMatchObject(MANAGEMENT_VIEW);
  });

  /**
   * Huy hiệu phải ĐẾM ĐÚNG THỨ NGƯỜI DÙNG MỞ ĐƯỢC.
   *
   * Đo prod 28/09/2026: OFFICER của "Tổ công tác Số 2" với tới 719/4.859 vụ việc và
   * 12.599/48.180 đơn thư, nhưng thanh menu hiện 4.727 và 46.830 — con số của cả kho.
   * Ba cán bộ báo "không tìm được dữ liệu" chính vì huy hiệu hứa một kho mà danh sách
   * chỉ mở được một phần. ADMIN (`dataScope === null`) vẫn phải đếm toàn kho.
   */
  describe('phạm vi dữ liệu', () => {
    const scopeTo2 = {
      teamIds: ['team_ct02'],
      userIds: ['u1', 'u2'],
      writableTeamIds: ['team_ct02'],
      writableUserIds: ['u1', 'u2'],
    };

    it('OFFICER có phạm vi → mỗi phép đếm mang điều kiện phạm vi', async () => {
      await service.getBadgeCounts(scopeTo2, 'me');

      expect(mockPrisma.case.count.mock.calls[0][0].where.AND).toBeDefined();
      expect(mockPrisma.incident.count.mock.calls[0][0].where.AND).toBeDefined();
      expect(mockPrisma.petition.count.mock.calls[0][0].where.AND).toBeDefined();
      // Vụ án/vụ việc lọc theo điều tra viên; đơn thư theo người nhập.
      expect(
        JSON.stringify(mockPrisma.case.count.mock.calls[0][0].where),
      ).toContain('investigatorId');
      expect(
        JSON.stringify(mockPrisma.petition.count.mock.calls[0][0].where),
      ).toContain('enteredById');
    });

    /** Bị can thuộc phạm vi qua VỤ ÁN cha, y như `SubjectsService.getList`. */
    it('bị can/bị cáo lọc qua vụ án cha, không đếm cả kho', async () => {
      await service.getBadgeCounts(scopeTo2, 'me');

      const where = mockPrisma.subject.count.mock.calls[0][0].where;
      expect(JSON.stringify(where)).toContain('"case"');
      expect(JSON.stringify(where)).toContain('investigatorId');
    });

    it('hồ sơ trễ hạn cũng theo phạm vi — không lọt phép đếm nào', async () => {
      await service.getBadgeCounts(scopeTo2, 'me');

      expect(mockReports.countOverdue).toHaveBeenCalledWith(scopeTo2);
    });

    /** Gán đè `AND` là điều kiện của người sau biến mất mà không ai báo. */
    it('nối vào AND sẵn có, không gán đè', () => {
      const gop = (
        service as unknown as {
          gopPhamVi: (
            w: Record<string, unknown>,
            l: Record<string, unknown> | null,
          ) => Record<string, unknown>;
        }
      ).gopPhamVi.bind(service);

      const ra = gop({ AND: [{ a: 1 }] }, { b: 2 });

      expect(ra.AND).toEqual([{ a: 1 }, { b: 2 }]);
    });

    it('ADMIN (dataScope null) → đếm toàn kho, không thêm điều kiện phạm vi', async () => {
      await service.getBadgeCounts(null, 'me');

      expect(mockPrisma.case.count.mock.calls[0][0].where.AND).toBeUndefined();
      expect(
        mockPrisma.petition.count.mock.calls[0][0].where.AND,
      ).toBeUndefined();
    });

    it('phạm vi RỖNG → đếm ra 0, không lùi về toàn kho', async () => {
      await service.getBadgeCounts({
        teamIds: [],
        userIds: [],
        writableTeamIds: [],
        writableUserIds: [],
      }, 'me');

      expect(
        JSON.stringify(mockPrisma.case.count.mock.calls[0][0].where),
      ).toContain('__no_access__');
    });
  });
});
