import { GRAPH_PRISMA } from './graph-access/case-graph-access.service';
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/**
 * ReportsService Unit Tests
 *
 * getStat48:
 *   - SUM for numeric fields (Thiệt hại VNĐ)
 *   - COUNT BY VALUE for categorical fields (Loại nguồn tin)
 *   - sets isDraft=true when nullRatePct > 50
 *   - logs warning when cases.length > 2000
 */

import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { PrismaService } from '../prisma/prisma.service';

// ─── Mock Prisma ──────────────────────────────────────────────────────────────

const mockPrisma = {
  petition: {
    count: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
  },
  incident: {
    count: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
    groupBy: jest.fn(),
  },
  case: {
    count: jest.fn(),
    findMany: jest.fn(),
    groupBy: jest.fn(),
  },
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeCaseWithStat48(stat48: Record<string, unknown>) {
  return { metadata: { stat48 } };
}

function makeOverdueCase(daysOverdue: number, overrides: Record<string, unknown> = {}) {
  const now = new Date();
  const deadline = new Date(now.getTime() - daysOverdue * 24 * 60 * 60 * 1000);
  return {
    id: `case-${daysOverdue}d`,
    name: `Vụ án trễ ${daysOverdue} ngày`,
    deadline,
    createdAt: new Date(deadline.getTime() - 30 * 24 * 60 * 60 * 1000),
    unit: 'Đội 1',
    status: 'DANG_DIEU_TRA',
    investigator: { id: 'inv-1', firstName: 'Nguyễn', lastName: 'Văn A' },
    ...overrides,
  };
}

function makeOverdueIncident(daysOverdue: number) {
  const now = new Date();
  const deadline = new Date(now.getTime() - daysOverdue * 24 * 60 * 60 * 1000);
  return {
    id: `incident-${daysOverdue}d`,
    name: `Vụ việc trễ ${daysOverdue} ngày`,
    deadline,
    createdAt: new Date(deadline.getTime() - 10 * 24 * 60 * 60 * 1000),
    unitId: 'unit-1',
    status: 'DANG_XAC_MINH',
    investigator: null,
  };
}

function makeOverduePetition(daysOverdue: number) {
  const now = new Date();
  const deadline = new Date(now.getTime() - daysOverdue * 24 * 60 * 60 * 1000);
  return {
    id: `petition-${daysOverdue}d`,
    stt: `DT-2026-00001`,
    summary: `Đơn thư trễ ${daysOverdue} ngày`,
    deadline,
    receivedDate: new Date(deadline.getTime() - 15 * 24 * 60 * 60 * 1000),
    unit: 'Đội 2',
    status: 'DANG_XU_LY',
    priority: null,
    assignedTo: null,
  };
}

// ─── Test Suite ───────────────────────────────────────────────────────────────

describe('ReportsService', () => {
  let service: ReportsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        { provide: GRAPH_PRISMA, useExisting: PrismaService },
        ReportsService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<ReportsService>(ReportsService);
    jest.clearAllMocks();
  });

  // ── getOverdue ─────────────────────────────────────────────────────────────
  // These tests protect the /reports/overdue endpoint used by OverdueRecordsPage.
  // The frontend relies on: result.success, result.data[].id, recordType, title,
  // assignedTo, unit, dueDate, receivedDate, daysOverdue, status, priority.

  describe('getOverdue', () => {
    beforeEach(() => {
      mockPrisma.case.findMany.mockResolvedValue([]);
      mockPrisma.incident.findMany.mockResolvedValue([]);
      mockPrisma.petition.findMany.mockResolvedValue([]);
    });

    it('returns { success: true, data, total } shape (frontend contract)', async () => {
      mockPrisma.case.findMany.mockResolvedValue([makeOverdueCase(5)]);
      const result = await service.getOverdue(null);
      expect(result).toHaveProperty('success', true);
      expect(result).toHaveProperty('data');
      expect(result).toHaveProperty('total');
      expect(Array.isArray(result.data)).toBe(true);
    });

    it('each record has required frontend fields', async () => {
      mockPrisma.case.findMany.mockResolvedValue([makeOverdueCase(10)]);
      const result = await service.getOverdue(null);
      const rec = result.data[0];
      expect(rec).toHaveProperty('id');
      expect(rec).toHaveProperty('recordType', 'case');
      expect(rec).toHaveProperty('recordNumber');
      expect(rec).toHaveProperty('title');
      expect(rec).toHaveProperty('assignedTo');
      expect(rec).toHaveProperty('unit');
      expect(rec).toHaveProperty('dueDate');
      expect(rec).toHaveProperty('receivedDate');
      expect(rec).toHaveProperty('daysOverdue');
      expect(rec).toHaveProperty('status');
      expect(rec).toHaveProperty('priority');
    });

    it('assigns priority: critical from 7 days late, the limit the card of the screen names', async () => {
      mockPrisma.case.findMany.mockResolvedValue([makeOverdueCase(7)]);
      const result = await service.getOverdue(null);
      expect(result.data[0].priority).toBe('critical');
    });

    it('assigns priority: high from 3 to 6 days late', async () => {
      mockPrisma.case.findMany.mockResolvedValue([makeOverdueCase(6)]);
      const result = await service.getOverdue(null);
      expect(result.data[0].priority).toBe('high');
    });

    it('assigns priority: medium under 3 days late', async () => {
      mockPrisma.case.findMany.mockResolvedValue([makeOverdueCase(2)]);
      const result = await service.getOverdue(null);
      expect(result.data[0].priority).toBe('medium');
    });

    describe('BH-18: a deadline is a day in Vietnam, late from the next midnight', () => {
      const day = (iso: string) => new Date(iso);
      const lateAt = async (deadline: string, now: string) => {
        mockPrisma.petition.findMany.mockResolvedValue([
          { ...makeOverduePetition(1), deadline: day(deadline), priority: 'Cao' },
        ]);
        const answer = await service.getOverdue(null, undefined, 'petition', undefined, undefined, undefined, day(now));
        const { where } = mockPrisma.petition.findMany.mock.calls.at(-1)[0];
        return { days: answer.data[0].daysOverdue, before: where.deadline.lt.toISOString(), priority: answer.data[0].priority };
      };

      it.each([
        // 23:59 Vietnam on 30/12, then 00:00 and 06:59 on 31/12: the deadline was 29/09.
        ['2026-09-29T00:00:00Z', '2026-12-30T16:59:59Z', 92, '2026-12-29T17:00:00.000Z'],
        ['2026-09-29T00:00:00Z', '2026-12-30T17:00:00Z', 93, '2026-12-30T17:00:00.000Z'],
        ['2026-09-29T00:00:00Z', '2026-12-30T23:59:00Z', 93, '2026-12-30T17:00:00.000Z'],
        // The same day stored as midnight in Vietnam.
        ['2026-09-28T17:00:00Z', '2026-12-30T17:00:00Z', 93, '2026-12-30T17:00:00.000Z'],
      ])('deadline %s seen at %s is %i days late', async (deadline, now, days, before) => {
        expect(await lateAt(deadline, now)).toMatchObject({ days, before });
      });

      it('the level comes from the lateness, not from the priority typed on the petition', async () => {
        expect((await lateAt('2026-12-29T00:00:00Z', '2026-12-30T17:00:00Z')).priority).toBe('medium');
      });
    });

    it('sorts result by daysOverdue descending (most overdue first)', async () => {
      mockPrisma.case.findMany.mockResolvedValue([
        makeOverdueCase(5),
        makeOverdueCase(40),
        makeOverdueCase(15),
      ]);
      const result = await service.getOverdue(null);
      expect(result.data[0].daysOverdue).toBeGreaterThan(result.data[1].daysOverdue);
      expect(result.data[1].daysOverdue).toBeGreaterThan(result.data[2].daysOverdue);
    });

    it('filters by minDaysOverdue', async () => {
      mockPrisma.case.findMany.mockResolvedValue([
        makeOverdueCase(3),
        makeOverdueCase(10),
        makeOverdueCase(25),
      ]);
      const result = await service.getOverdue(null, undefined, undefined, undefined, 7);
      expect(result.data.every(r => r.daysOverdue >= 7)).toBe(true);
      expect(result.data).toHaveLength(2);
    });

    /**
     * [sau codex M6] `recordType` so CHỮ THƯỜNG: client gửi mã kiểu enum (`CASE`) thì mọi nhánh bị bỏ
     * qua → danh sách rỗng mà trông như "không có hồ sơ trễ hạn". Màn hiện gửi chữ thường nên chưa lộ.
     */
    it('recordType không phân biệt hoa thường (CASE ≡ case)', async () => {
      mockPrisma.case.findMany.mockResolvedValue([makeOverdueCase(5)]);
      const ra = await service.getOverdue(null, undefined, 'CASE');
      expect(ra.data).toHaveLength(1);
      expect(mockPrisma.incident.findMany).not.toHaveBeenCalled();
    });

    /**
     * [sau codex M6] `priority` nhận ở DTO + controller nhưng KHÔNG lọc: `/reports/overdue?priority=critical`
     * trả cả medium/high. Màn đang lọc lại phía trình duyệt nên người dùng chưa thấy, nhưng ai gọi API
     * (hoặc xuất dữ liệu) thì nhận sai.
     */
    it('lọc theo priority ở MÁY CHỦ (critical bỏ medium/high)', async () => {
      mockPrisma.case.findMany.mockResolvedValue([
        makeOverdueCase(40), // critical (≥7 ngày)
        makeOverdueCase(3), // high
        makeOverdueCase(2), // medium
      ]);
      const ra = await service.getOverdue(null, undefined, undefined, 'critical');
      const muc = (ra.data as Array<{ priority: string }>).map(
        (r) => r.priority,
      );
      expect(muc).toEqual(['critical']);
      expect(ra.total).toBe(1);
    });

    it('filters by recordType=case (skips incidents and petitions)', async () => {
      mockPrisma.case.findMany.mockResolvedValue([makeOverdueCase(5)]);
      await service.getOverdue(null, undefined, 'case');
      expect(mockPrisma.incident.findMany).not.toHaveBeenCalled();
    });

    it('uses investigator name when present, falls back to Chưa phân công', async () => {
      mockPrisma.case.findMany.mockResolvedValue([makeOverdueCase(5)]);
      const withInvestigator = await service.getOverdue(null);
      expect(withInvestigator.data[0].assignedTo).toBe('Nguyễn Văn A');

      mockPrisma.case.findMany.mockResolvedValue([makeOverdueCase(5, { investigator: null })]);
      const withoutInvestigator = await service.getOverdue(null);
      expect(withoutInvestigator.data[0].assignedTo).toBe('Chưa phân công');
    });

    it('returns empty data when no overdue records', async () => {
      const result = await service.getOverdue(null);
      expect(result.data).toHaveLength(0);
      expect(result.total).toBe(0);
    });

    /**
     * M6: tìm hồ sơ trễ hạn đi qua `BoTimKiem` của TỪNG khai (Vụ án/Vụ việc/Đơn thư) — bỏ dấu, thẻ
     * "*" + khoá chung ba khai; khoá không chung → 400. Trước đây ba khối OR chép tay, `contains`
     * thường, vụ việc còn so `unitId` (một ID) như chữ.
     */
    describe('thẻ tìm kiếm (BoTimKiem ba khai)', () => {
      const whereCua = (bang: 'case' | 'incident' | 'petition') =>
        JSON.stringify(mockPrisma[bang].findMany.mock.calls[0][0].where);

      it('search có dấu → "*" bỏ dấu trong AND ở CẢ ba bảng, không còn OR tầng trên', async () => {
        await service.getOverdue(null, 'Nguyễn');
        for (const bang of ['case', 'incident', 'petition'] as const) {
          const where = mockPrisma[bang].findMany.mock.calls[0][0].where;
          expect(where.OR).toBeUndefined();
          expect(whereCua(bang)).toContain('"timKiemBd":{"contains":"nguyen"}');
        }
      });

      it('thẻ khoá chung → cột bóng RIÊNG của từng bảng', async () => {
        await service.getOverdue(null, undefined, undefined, undefined, undefined, [
          'nguoiGui~tran',
        ]);
        expect(whereCua('petition')).toContain('"senderNameBd"');
        expect(whereCua('incident')).toContain('"benVuBd"');
        expect(whereCua('case')).toContain('"tenCungCapBd"');
      });

      it('thẻ không nằm trong khoá chung ba khai → 400, không hỏi CSDL', async () => {
        await expect(
          service.getOverdue(null, undefined, undefined, undefined, undefined, [
            'trangThai~DANG_XU_LY',
          ]),
        ).rejects.toThrow(BadRequestException);
        expect(mockPrisma.case.findMany).not.toHaveBeenCalled();
      });

      it('khoá lạ hoàn toàn → 400', async () => {
        await expect(
          service.getOverdue(null, undefined, undefined, undefined, undefined, [
            'khongCo~x',
          ]),
        ).rejects.toThrow(BadRequestException);
      });

      it('thẻ không đè điều kiện trễ hạn (deadline, trạng thái)', async () => {
        await service.getOverdue(null, undefined, undefined, undefined, undefined, [
          '*~an',
        ]);
        const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
        expect(where.deletedAt).toBeNull();
        expect(where.deadline).toEqual({ lt: expect.any(Date) });
        expect(where.status).toBeDefined();
      });
    });

    /**
     * [lỗi có sẵn] Số hồ sơ vụ án/vụ việc hiện id cắt 8 ký tự: `select` không lấy `caseCode`/`code`
     * nên `item.stt ?? item.code` luôn rỗng. Thẻ STT tìm theo đúng mã ấy — cột phải hiện mã ấy.
     */
    it('số hồ sơ vụ án = caseCode, vụ việc = code (không phải id cắt ngắn)', async () => {
      mockPrisma.case.findMany.mockResolvedValue([
        makeOverdueCase(5, { caseCode: '2026-15' }),
      ]);
      mockPrisma.incident.findMany.mockResolvedValue([
        { ...makeOverdueIncident(6), code: '2026-7' },
      ]);
      const result = await service.getOverdue(null);
      const so = Object.fromEntries(
        result.data.map((r) => [r.recordType, r.recordNumber]),
      );
      expect(so.case).toBe('2026-15');
      expect(so.incident).toBe('2026-7');
      expect(mockPrisma.case.findMany.mock.calls[0][0].select.caseCode).toBe(
        true,
      );
      expect(mockPrisma.incident.findMany.mock.calls[0][0].select.code).toBe(
        true,
      );
    });
  });

  // ── getStat48 ──────────────────────────────────────────────────────────────

  describe('getStat48', () => {
    it('SUM for numeric fields (Thiệt hại VNĐ)', async () => {
      mockPrisma.case.findMany.mockResolvedValue([
        makeCaseWithStat48({ 'Thiệt hại (VNĐ)': '1000000' }),
        makeCaseWithStat48({ 'Thiệt hại (VNĐ)': '2000000' }),
        makeCaseWithStat48({}),
      ]);

      const result = await service.getStat48('2025-01-01', '2025-12-31');

      const group2 = result.groups.find((g) => g.name === 'Nhóm 2: Tội phạm');
      expect(group2).toBeDefined();
      const thietHaiField = group2!.fields.find((f) => f.field === 'Thiệt hại (VNĐ)');
      expect(thietHaiField).toBeDefined();
      expect(thietHaiField!.type).toBe('numeric');
      expect(thietHaiField!.total).toBe(3000000);
      expect(thietHaiField!.dataCount).toBe(2);
      expect(thietHaiField!.nullCount).toBe(1);
    });

    it('COUNT BY VALUE for categorical fields (Loại nguồn tin)', async () => {
      mockPrisma.case.findMany.mockResolvedValue([
        makeCaseWithStat48({ 'Loại nguồn tin': 'Tin báo dân' }),
        makeCaseWithStat48({ 'Loại nguồn tin': 'Tin báo dân' }),
        makeCaseWithStat48({ 'Loại nguồn tin': 'Tố giác' }),
        makeCaseWithStat48({}),
      ]);

      const result = await service.getStat48('2025-01-01', '2025-12-31');

      const group1 = result.groups.find((g) => g.name === 'Nhóm 1: Nguồn tin');
      expect(group1).toBeDefined();
      const loaiNguonTinField = group1!.fields.find((f) => f.field === 'Loại nguồn tin');
      expect(loaiNguonTinField).toBeDefined();
      expect(loaiNguonTinField!.type).toBe('categorical');
      expect(loaiNguonTinField!.distribution).toEqual({
        'Tin báo dân': 2,
        'Tố giác': 1,
      });
      expect(loaiNguonTinField!.dataCount).toBe(3);
      expect(loaiNguonTinField!.nullCount).toBe(1);
    });

    it('sets isDraft=true when nullRatePct > 50', async () => {
      // 3 out of 4 cases have no stat48 key (metadata.stat48 is falsy) → nullRatePct = 75%
      mockPrisma.case.findMany.mockResolvedValue([
        { metadata: null },
        { metadata: {} },
        { metadata: { other: 'x' } },
        makeCaseWithStat48({ 'Loại nguồn tin': 'Tin báo dân' }),
      ]);

      const result = await service.getStat48('2025-01-01', '2025-12-31');

      expect(result.isDraft).toBe(true);
      expect(result.nullRatePct).toBeGreaterThan(50);
    });

    it('sets isDraft=false when nullRatePct <= 50', async () => {
      // 1 out of 4 cases has no stat48 → nullRatePct = 25%
      mockPrisma.case.findMany.mockResolvedValue([
        makeCaseWithStat48({ 'Loại nguồn tin': 'A' }),
        makeCaseWithStat48({ 'Loại nguồn tin': 'B' }),
        makeCaseWithStat48({ 'Loại nguồn tin': 'C' }),
        makeCaseWithStat48({}),
      ]);

      const result = await service.getStat48('2025-01-01', '2025-12-31');

      expect(result.isDraft).toBe(false);
    });

    it('logs warning when cases.length > 2000', async () => {
      // Build 2001 cases
      const manyCases = Array.from({ length: 2001 }, () =>
        makeCaseWithStat48({}),
      );
      mockPrisma.case.findMany.mockResolvedValue(manyCases);

      const warnSpy = jest.spyOn((service as any).logger, 'warn');

      await service.getStat48('2020-01-01', '2025-12-31');

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('2001 cases'),
      );
    });

    it('returns totalCases and correct group structure', async () => {
      mockPrisma.case.findMany.mockResolvedValue([
        makeCaseWithStat48({ 'Loại nguồn tin': 'Tin báo' }),
        makeCaseWithStat48({ 'Loại nguồn tin': 'Tin báo' }),
      ]);

      const result = await service.getStat48('2025-01-01', '2025-12-31');

      expect(result.totalCases).toBe(2);
      expect(result.groups).toHaveLength(4);
      expect(result.groups[0].name).toBe('Nhóm 1: Nguồn tin');
      expect(result.groups[1].name).toBe('Nhóm 2: Tội phạm');
      expect(result.groups[2].name).toBe('Nhóm 3: Đối tượng');
      expect(result.groups[3].name).toBe('Nhóm 4: Kết quả');
    });

    it('filters by unit when provided', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);

      await service.getStat48('2025-01-01', '2025-12-31', 'Quận 1');

      const callArgs = mockPrisma.case.findMany.mock.calls[0][0];
      expect(callArgs.where.unit).toBe('Quận 1');
    });

    it('does NOT filter by unit when unit is undefined', async () => {
      mockPrisma.case.findMany.mockResolvedValue([]);

      await service.getStat48('2025-01-01', '2025-12-31');

      const callArgs = mockPrisma.case.findMany.mock.calls[0][0];
      expect(callArgs.where.unit).toBeUndefined();
    });

    // ── API CONTRACT TESTS (protect frontend transform) ──────────────────────
    // These tests document the exact response shape the frontend Stat48ReportPage
    // transform function depends on. If the backend changes shape, these fail,
    // reminding developers to also update the frontend transformer.

    it('[CONTRACT] response uses nullCount (not casesWithoutData)', async () => {
      mockPrisma.case.findMany.mockResolvedValue([
        { metadata: null },
        makeCaseWithStat48({ 'Loại nguồn tin': 'A' }),
      ]);

      const result = await service.getStat48('2025-01-01', '2025-12-31');

      // Frontend reads: raw.nullCount, raw.nullRatePct
      expect(result).toHaveProperty('nullCount', 1);
      expect(result).toHaveProperty('nullRatePct', 50);
      // NOT casesWithoutData or missingPercent
      expect(result).not.toHaveProperty('casesWithoutData');
      expect(result).not.toHaveProperty('missingPercent');
    });

    it('[CONTRACT] field shape uses .field (not .fieldName) and .dataCount (not .count)', async () => {
      mockPrisma.case.findMany.mockResolvedValue([
        makeCaseWithStat48({ 'Loại nguồn tin': 'Tin báo' }),
      ]);

      const result = await service.getStat48('2025-01-01', '2025-12-31');

      const anyField = result.groups[0].fields[0];
      expect(anyField).toHaveProperty('field');      // NOT fieldName
      expect(anyField).toHaveProperty('dataCount');  // NOT count
      expect(anyField).toHaveProperty('nullCount');  // NOT missing/missingCount
      expect(anyField).not.toHaveProperty('fieldName');
      expect(anyField).not.toHaveProperty('count');
    });

    it('[CONTRACT] categorical distribution is Record<string,number> (not array)', async () => {
      mockPrisma.case.findMany.mockResolvedValue([
        makeCaseWithStat48({ 'Loại nguồn tin': 'Tin báo' }),
        makeCaseWithStat48({ 'Loại nguồn tin': 'Tin báo' }),
        makeCaseWithStat48({ 'Loại nguồn tin': 'Tố giác' }),
      ]);

      const result = await service.getStat48('2025-01-01', '2025-12-31');

      const group1 = result.groups.find((g) => g.name === 'Nhóm 1: Nguồn tin')!;
      const field = group1.fields.find((f) => f.field === 'Loại nguồn tin')!;
      // Backend returns plain object; frontend transform converts to [{value,count}] array
      expect(field.distribution).toEqual(expect.any(Object));
      expect(Array.isArray(field.distribution)).toBe(false);
      expect(field.distribution).toHaveProperty('Tin báo', 2);
      expect(field.distribution).toHaveProperty('Tố giác', 1);
    });

    it('[CONTRACT] group shape uses .name (not .groupName), no .groupIndex', async () => {
      mockPrisma.case.findMany.mockResolvedValue([makeCaseWithStat48({})]);

      const result = await service.getStat48('2025-01-01', '2025-12-31');

      const group = result.groups[0];
      expect(group).toHaveProperty('name');        // NOT groupName
      expect(group).not.toHaveProperty('groupName');
      expect(group).not.toHaveProperty('groupIndex');
    });
  });

  // ── getDistrictStats — ward filter ────────────────────────────────────────

  describe('getDistrictStats', () => {
    beforeEach(() => {
      mockPrisma.case.count.mockResolvedValue(3);
      mockPrisma.petition.count.mockResolvedValue(1);
      mockPrisma.incident.count.mockResolvedValue(2);
      mockPrisma.case.groupBy.mockResolvedValue([]);
      mockPrisma.incident.groupBy.mockResolvedValue([]);
    });

    it('passes metadata.ward filter when district param is provided', async () => {
      await service.getDistrictStats('2026-01-01', '2026-01-03', 'Phường Bến Nghé');

      // Case count should be called with metadata ward filter
      const caseCalls = mockPrisma.case.count.mock.calls;
      expect(caseCalls.length).toBeGreaterThan(0);
      const firstCall = caseCalls[0][0];
      expect(firstCall.where).toMatchObject({
        metadata: { path: ['ward'], equals: 'Phường Bến Nghé' },
      });
    });

    it('does NOT apply metadata filter when district is undefined', async () => {
      await service.getDistrictStats('2026-01-01', '2026-01-03', undefined);

      const caseCalls = mockPrisma.case.count.mock.calls;
      const firstCall = caseCalls[0][0];
      // Should NOT have metadata key when no district
      expect(firstCall.where.metadata).toBeUndefined();
    });

    it('applies ward filter to caseStatusCounts groupBy', async () => {
      await service.getDistrictStats('2026-01-01', '2026-01-03', 'Phường 1');

      const groupByCalls = mockPrisma.case.groupBy.mock.calls;
      expect(groupByCalls.length).toBeGreaterThan(0);
      const groupByCall = groupByCalls[0][0];
      expect(groupByCall.where).toMatchObject({
        metadata: { path: ['ward'], equals: 'Phường 1' },
      });
    });

    it('returns correct structure in response', async () => {
      const result = await service.getDistrictStats('2026-01-01', '2026-01-02', 'Phường 2');

      expect(result.success).toBe(true);
      expect(result.data).toHaveProperty('daily');
      expect(result.data).toHaveProperty('incidentStatus');
      expect(result.data).toHaveProperty('caseStatus');
      expect(result.filters.district).toBe('Phường 2');
    });
  });
});
