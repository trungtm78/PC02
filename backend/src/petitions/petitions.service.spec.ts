import { CaseChildAccessService } from '../case-child-access/case-child-access.service';
import { ordinaryChildFixture } from '../case-child-access/test-child-access-fixture';
import { CaseEvidenceGovernanceService } from '../cases/evidence-governance/evidence-governance.service';
import { CaseSourceCreationService } from '../case-child-access/case-source-creation.service';
import { ordinarySourceFixture, setSourceFixtureScope } from '../case-child-access/test-source-creation-fixture';
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-argument */
/**
 * PetitionsService Unit Tests
 * TASK-ID: TASK-2026-260202
 * Coverage target: >= 80%
 *
 * Tests cover:
 *   - getList: pagination, search, filters
 *   - getById: found / not found
 *   - create: success, future date validation, duplicate stt
 *   - update: success, not found, future date
 *   - delete: success, not found (soft delete)
 *   - convertToIncident: success, missing fields (EC-01), already converted
 *   - convertToCase: success, missing fields (EC-01), already converted (AC-03)
 */

import * as ExcelJSDoc from 'exceljs';
import { Test, TestingModule } from '@nestjs/testing';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { PetitionsService } from './petitions.service';
import { OcrBinder } from '../ocr-import/binding/ocr-binder';
import { ProcessingOutboxService } from '../processing-flow/records/processing-outbox.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { DocumentNumbersService } from '../document-numbers/document-numbers.service';
import { PetitionStatus, LoaiDon, Prisma } from '@prisma/client';
// Ca kiểm cũ trong tệp dùng `require('exceljs')`; dòng mới dùng import (luật cấm require).
import * as ExcelJS from 'exceljs';
import type { DataScope } from '../auth/services/unit-scope.service';
import { plainToClass } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePetitionDto } from './dto/create-petition.dto';

// CaseStatus values — only used in mock fixture objects (not DTO-typed)
const CaseStatus = { TIEP_NHAN: 'TIEP_NHAN' } as const;

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockPetition = {
  id: 'petition-001',
  stt: 'DT-2026-00001',
  receivedDate: new Date('2026-02-01'),
  senderName: 'Trần Thị Test',
  unit: 'Công an Quận 1',
  status: PetitionStatus.MOI_TIEP_NHAN,
  linkedCaseId: null,
  linkedIncidentId: null,
  deletedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockIncident = {
  id: 'incident-001',
  code: 'VV-2026-00001',
  name: 'Vụ việc test',
  incidentType: 'An ninh trật tự',
  status: 'TIEP_NHAN',
  sourcePetitionId: 'petition-001',
  deletedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockCase = {
  id: 'case-001',
  name: 'Vụ án test',
  crime: 'Tham nhũng',
  unit: 'Công an cấp Quận/Huyện',
  status: CaseStatus.TIEP_NHAN,
  deletedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockPrisma = {
  petition: {
    findMany: jest.fn(),
    count: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  incident: {
    count: jest.fn(),
    create: jest.fn(),
    findFirst: jest.fn(),
  },
  case: {
    create: jest.fn(),
  },
  user: {
    findUnique: jest.fn(),
  },
  team: {
    findFirst: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
  },
  // Danh mục Loại thông tin — nguồn nhóm hạn khi đơn không gửi petitionType.
  directory: {
    findMany: jest.fn().mockResolvedValue([]),
  },
  userTeam: {
    findFirst: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
  },
  petitionAssignment: {
    create: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    delete: jest.fn(),
  },
  documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
  document: {findMany: jest.fn().mockResolvedValue([]),
    updateMany: jest.fn().mockResolvedValue({ count: 0 }),
  },
  // export chứng từ: row lock + audit render log
  $queryRaw: jest.fn().mockResolvedValue([]),
  documentRenderLog: {
    create: jest.fn().mockResolvedValue({}),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
  },
  $transaction: jest.fn().mockImplementation(async (fn: any) => fn(mockPrisma)) as any,
};

const mockAudit = {
  log: jest.fn().mockResolvedValue(undefined),
  // v0.30: PETITION_UPDATED now uses wrapUpdate.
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
  getNumericValue: jest.fn(),
  // Kỳ thống kê: mặc định TAT_CA trong ca kiểm để các ca sẵn có vẫn chốt đúng thứ chúng
  // chốt (không có điều kiện ngày nào chen vào). Việc kỳ ĐƯỢC áp có ca kiểm riêng bên dưới.
  getKyThongKe: jest.fn().mockResolvedValue({
    ky: 'TAT_CA',
    truong: 'NGAY_TIEP_NHAN',
    tuNgay: null,
    denNgay: null,
  }),
};

// DocumentNumbersService mock — auto-generate stt for petitions
const mockDocNums = {
  commit: jest.fn().mockResolvedValue({ number: 'DT-2026-00001', logId: 'log-001', changed: false }),
  commitWithTx: jest.fn().mockResolvedValue({ number: 'DT-2026-00001', logId: 'log-001', changed: false }),
  updateLogDocumentId: jest.fn().mockResolvedValue(undefined),
};

// DeadlineRulesService mock — versioning-aware deadline source.
// Returns a stable rule object; tests assert getActive(key) was called with the
// correct key and assert the resulting deadline value.
const mockDeadlineRules = {
  getActive: jest.fn().mockImplementation((key: string) => {
    const valueByKey: Record<string, number> = {
      THOI_HAN_TO_CAO: 30,
      THOI_HAN_KHIEU_NAI: 30,
      THOI_HAN_KIEN_NGHI: 15,
      THOI_HAN_PHAN_ANH: 15,
    };
    const value = valueByKey[key] ?? 15;
    return Promise.resolve({ id: `rule_init_${key}`, ruleKey: key, value, status: 'active' });
  }),
  getActiveValue: jest.fn(),
};

// Scan-intake binder: a stand-in, because its own behaviour is tested on PostgreSQL in ocr-import/binding.
const mockOcrBinder = { bindIfRequested: jest.fn().mockResolvedValue(undefined) };

// Processing-flow outbox: a stand-in; the row it writes is tested on PostgreSQL in processing-flow/records.
const mockOutbox = { enqueue: jest.fn().mockResolvedValue(undefined) };

// ─── Test Suite ───────────────────────────────────────────────────────────────

describe('PetitionsService', () => {
  let service: PetitionsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [{ provide: CaseChildAccessService, useValue: ordinaryChildFixture(mockPrisma) },{ provide: CaseEvidenceGovernanceService, useValue: { assertDocumentCanChangeParent: jest.fn().mockResolvedValue(undefined) } },{ provide: CaseSourceCreationService, useValue: ordinarySourceFixture(mockPrisma) },
        PetitionsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
        { provide: SettingsService, useValue: mockSettings },
        { provide: DeadlineRulesService, useValue: mockDeadlineRules },
        { provide: DocumentNumbersService, useValue: mockDocNums },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
        { provide: OcrBinder, useValue: mockOcrBinder },
        { provide: ProcessingOutboxService, useValue: mockOutbox },
      ],
    }).compile();

    service = module.get<PetitionsService>(PetitionsService);
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(mockPrisma));
    // clearAllMocks KHÔNG xoá mockResolvedValue — danh mục một ca đặt sẽ rò sang ca sau.
    mockPrisma.directory.findMany.mockResolvedValue([]);
  });

  // BH-33: the rules are in sender-identity.rule.spec.ts; here, that both ways of saving ask them.
  describe('a sender that cannot exist', () => {
    it('is refused on create, and on an update that changes the value', async () => {
      jest.spyOn(service, 'findDuplicateCandidates').mockResolvedValue([]);
      const wrong = { senderBirthYear: '3000', receivedDate: '2026-01-05' } as CreatePetitionDto;
      await expect(service.create(wrong, 'actor')).rejects.toThrow(/Năm sinh/);
      mockPrisma.petition.findFirst.mockResolvedValue({ ...mockPetition, senderBirthYear: '1980' });
      await expect(
        service.update('petition-001', { senderBirthYear: '3000' }, 'actor'),
      ).rejects.toThrow(/Năm sinh/);
      expect(mockPrisma.petition.create).not.toHaveBeenCalled();
      expect(mockPrisma.petition.update).not.toHaveBeenCalled();
    });
  });

  describe('duplicate review before saving', () => {
    it('returns scoped candidates with STT and reasons, excluding the current petition', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([{
        id: 'old-1', stt: 'DT-001', senderName: 'Nguyễn Văn A',
        senderIdNumber: '012345678901', senderPhone: '0901234567',
        receivedDate: new Date('2026-09-01'), summary: 'Nội dung cũ',
      }]);
      const scope = {
        teamIds: ['team-1'], userIds: ['u1'],
        writableTeamIds: ['team-1'], writableUserIds: ['u1'],
        isWardOfficer: false,
      } as DataScope;
      const result = await service.findDuplicateCandidates(
        { name: 'Nguyễn Văn A', idNumber: '012345678901', phone: '0901234567' },
        'current', scope,
      );
      expect(result).toEqual([expect.objectContaining({
        id: 'old-1', stt: 'DT-001', confidence: 'HIGH',
        reasons: ['NAME_MATCH', 'ID_NUMBER_MATCH', 'PHONE_MATCH'],
      })]);
      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(where).toMatchObject({ deletedAt: null, id: { not: 'current' } });
      expect(where.AND).toContainEqual({ OR: expect.arrayContaining([
        { enteredById: { in: ['u1'] } },
      ]) });
    });

    it('rejects create and update when a strong match has not been acknowledged', async () => {
      jest.spyOn(service, 'findDuplicateCandidates').mockResolvedValue([
        { id: 'old-1', stt: 'DT-001', name: 'Nguyễn Văn A', confidence: 'HIGH', reasons: ['ID_NUMBER_MATCH'], receivedDate: '2026-09-01', summary: null },
      ]);
      await expect(service.create({ senderName: 'Nguyễn Văn A' } as CreatePetitionDto, 'actor'))
        .rejects.toMatchObject({ response: { code: 'DUPLICATE_REVIEW_REQUIRED' } });
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
      await expect(service.update('current', { senderName: 'Nguyễn Văn A' }, 'actor'))
        .rejects.toMatchObject({ response: { code: 'DUPLICATE_REVIEW_REQUIRED' } });
      expect(mockPrisma.petition.create).not.toHaveBeenCalled();
      expect(mockPrisma.petition.update).not.toHaveBeenCalled();
    });
  });

  // ── getList ────────────────────────────────────────────────────────────────

  describe('getList', () => {
    it('should return paginated list of petitions', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([mockPetition]);
      mockPrisma.petition.count.mockResolvedValue(1);

      const result = await service.getList({});

      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(1);
      expect(result.total).toBe(1);
    });

    // ── Bộ lọc theo kiểu hệ cũ (25/08/2026) ───────────────────────────────
    // Cán bộ đọc quen mã dạng `26-11171` nên sẽ gõ dạng đó, trong khi cơ sở dữ liệu lưu
    // `2026-11171`. Việc nhận cả hai do MÁY CHỦ làm — ứng dụng di động và lệnh gọi API
    // trực tiếp cũng phải tìm ra hồ sơ, không chỉ trình duyệt đã cập nhật.
    it('lọc theo STT nhận CẢ HAI dạng mã', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({ stt: '26-11171' });

      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(where.stt).toEqual({ in: ['26-11171', '2026-11171'] });
    });

    it('gõ dạng đầy đủ cũng ra cùng hồ sơ', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({ stt: '2026-11171' });

      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(where.stt).toEqual({ in: ['2026-11171', '26-11171'] });
    });

    it('lọc theo STT cũ — cột đã có chỉ mục', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({ sttCu: '1964' });

      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(where.sttCu).toEqual({ contains: '1964', mode: 'insensitive' });
    });

    it('lọc theo cán bộ nhập', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({ enteredById: 'user-1' });

      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(where.enteredById).toBe('user-1');
    });

    it('ô lọc để trống thì KHÔNG thêm điều kiện — tránh lọc rỗng ra 0 hồ sơ', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({ stt: '   ', sttCu: '', enteredById: '' });

      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(where.stt).toBeUndefined();
      expect(where.sttCu).toBeUndefined();
      expect(where.enteredById).toBeUndefined();
    });

    it('trả về các trường hệ cũ hiển thị trên danh sách', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({});

      const select = mockPrisma.petition.findMany.mock.calls[0][0].select;
      // Ba cột hệ cũ có mà hệ mới không hiện. `summary` phủ 99,99% đơn thư — không trả
      // về thì cán bộ phải mở từng hồ sơ mới biết nội dung.
      expect(select.summary).toBe(true);
      expect(select.nguonDon).toBe(true);
      expect(select.ketQuaXuLyKhac).toBe(true);
      expect(select.sttCu).toBe(true);
    });

    // ── Thứ tự sắp xếp ────────────────────────────────────────────────────
    // Ca kiểm ĐẶT ĐÚNG TẦNG: bộ ca kiểm của buildListOrderBy là hàm thuần, nó vẫn
    // xanh kể cả khi service quên nối vào. Ca dưới đây khẳng định service THẬT SỰ
    // truyền mệnh đề sắp xếp mới xuống Prisma.
    it('mặc định sắp theo STT giảm dần, không phải ngày tạo', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({});

      const callArgs = mockPrisma.petition.findMany.mock.calls[0][0];
      // Đo trên dữ liệu thật: cả 45.459 đơn thư có CÙNG một createdAt (ngày di trú),
      // nên sắp theo nó cho ra thứ tự ngẫu nhiên. receivedDate phủ 100% và có chỉ mục.
      //
      // Sắp theo `sortReceivedDate` (cột SINH) chứ không phải `receivedDate` trực tiếp:
      // 9 hồ sơ có ngày phi lý (năm 3023, 2925, 0225...) nhận NULL ở cột sinh nên chìm
      // xuống cuối thay vì chiếm trọn màn hình đầu. Cột hiển thị vẫn là receivedDate.
      // 19/09/2026: anh yêu cầu ba màn mặc định sắp theo NGÀY ĐỀ XUẤT giảm dần (thay mặc định STT
      // của 27/08). Cùng ngày thì STT giảm dần (cột SỐ `sttSort`), rồi `id` để phân trang ổn định.
      expect(callArgs.orderBy.slice(0, 2)).toEqual([
        { ngayDeXuat: { sort: 'desc', nulls: 'last' } },
        { sttSort: { sort: 'desc', nulls: 'last' } },
      ]);
      expect(JSON.stringify(callArgs.orderBy)).not.toContain('createdAt');
    });

    it('sắp theo ngày nhận thì hồ sơ ngày phi lý bị đẩy xuống CUỐI', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      // Người dùng bấm cột "Ngày nhận" → gửi sortBy='receivedDate'.
      await service.getList({ sortBy: 'receivedDate' });

      const { orderBy } = mockPrisma.petition.findMany.mock.calls[0][0];
      // Phải nắn sang cột sinh, nếu không 9 hồ sơ năm 3023 lại nổi lên đầu.
      expect(orderBy[0]).toEqual({
        sortReceivedDate: { sort: 'desc', nulls: 'last' },
      });
    });

    it('có khoá phụ ổn định để phân trang không lặp/mất hồ sơ', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({});

      const { orderBy } = mockPrisma.petition.findMany.mock.calls[0][0];
      expect(orderBy[orderBy.length - 1]).toEqual({ id: 'desc' });
    });

    it('tên cột tuỳ tiện KHÔNG đi vào truy vấn', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({ sortBy: 'passwordHash', sortOrder: 'desc' });

      const { orderBy } = mockPrisma.petition.findMany.mock.calls[0][0];
      expect(JSON.stringify(orderBy)).not.toContain('passwordHash');
      // Rơi về mặc định (Ngày đề xuất giảm dần).
      expect(orderBy[0]).toEqual({
        ngayDeXuat: { sort: 'desc', nulls: 'last' },
      });
    });

    /**
     * Ô tìm dạng thẻ (15/09/2026): điều kiện thẻ dựng bởi CÙNG helper với thống kê, nối vào
     * `where.AND` — không còn OR chép tay ở tầng ngoài (đã trôi khỏi thống kê và tìm nhầm cột).
     */
    describe('thẻ tìm kiếm tk', () => {
      const whereCuaLanGoi = (): Record<string, unknown> => {
        const lanGoi = mockPrisma.petition.findMany.mock.calls as Array<
          [{ where: Record<string, unknown> }]
        >;
        return lanGoi[0][0].where;
      };
      const dkNguoiGui = (v: string, b: string) => ({
        OR: [
          { senderNameBd: { contains: b } },
          {
            senderNameBd: null,
            senderName: { contains: v, mode: 'insensitive' },
          },
        ],
      });

      beforeEach(() => {
        mockPrisma.petition.findMany.mockResolvedValue([]);
        mockPrisma.petition.count.mockResolvedValue(0);
      });

      it('tk dựng điều kiện bỏ dấu trong where.AND, không có where.OR ở tầng ngoài', async () => {
        await service.getList({ tk: ['nguoiGui~Nguyễn Văn'] } as never);
        const where = whereCuaLanGoi();
        expect(where.AND).toContainEqual(
          dkNguoiGui('Nguyễn Văn', 'nguyen van'),
        );
        expect(where.OR).toBeUndefined();
      });

      it('một giá trị tk đơn (query ?tk=x) cũng nhận', async () => {
        await service.getList({ tk: 'stt~26-11171' } as never);
        expect(whereCuaLanGoi().AND).toContainEqual({
          stt: { contains: '26-11171', mode: 'insensitive' },
        });
      });

      it('search cũ quy về thẻ "tất cả các cột"', async () => {
        await service.getList({ search: 'Lừa đảo' });
        const where = whereCuaLanGoi();
        expect(where.OR).toBeUndefined();
        expect(where.AND).toContainEqual({
          OR: [
            { timKiemBd: { contains: 'lua dao' } },
            expect.objectContaining({ timKiemBd: null }),
            /*
              Nhánh THỨ BA từ 21/09/2026: tên người nhập. Máy giả ở ca kiểm này không trả được
              danh sách cán bộ nên tiền giải id thất bại và nhánh rơi về quan hệ — đúng thiết kế
              "chậm mà đúng, không bao giờ im lặng bỏ nhánh người".
            */
            expect.objectContaining({ enteredBy: expect.anything() }),
            // Fourth branch (03/11/2026): the initial crime name, via `tatCaGomQuanHe: ['toiDanhChinh']`.
            expect.objectContaining({ crimeChinh: expect.anything() }),
          ],
        });
      });

      it('senderName cũ quy về thẻ nguoiGui (bỏ dấu), không lọc thẳng cột', async () => {
        await service.getList({ senderName: 'Nguyen' });
        const where = whereCuaLanGoi();
        expect(where.senderName).toBeUndefined();
        expect(where.AND).toContainEqual(dkNguoiGui('Nguyen', 'nguyen'));
      });

      it('unit cũ quy về thẻ donViGiaiQuyet (cột "Đơn vị giải quyết")', async () => {
        await service.getList({ unit: 'Đội 4' });
        const where = whereCuaLanGoi();
        expect(where.donViGiaiQuyet).toBeUndefined();
        expect(where.AND).toContainEqual({
          OR: [
            { donViGiaiQuyetBd: { contains: 'doi 4' } },
            {
              donViGiaiQuyetBd: null,
              donViGiaiQuyet: { contains: 'Đội 4', mode: 'insensitive' },
            },
          ],
        });
      });

      it('khoá thẻ lạ → 400, không trả dữ liệu chưa lọc', async () => {
        await expect(
          service.getList({ tk: ['khongCo~x'] } as never),
        ).rejects.toThrow(BadRequestException);
        expect(mockPrisma.petition.findMany).not.toHaveBeenCalled();
      });

      /** Phạm vi dữ liệu và thẻ cùng nằm trong AND — thẻ không được đè phạm vi. */
      it('thẻ + phạm vi dữ liệu cùng có trong where.AND', async () => {
        await service.getList({ tk: ['nguoiGui~An'] } as never, {
          teamIds: ['team-1'],
          userIds: ['u1'],
          writableTeamIds: ['team-1'],
          writableUserIds: ['u1'],
        });
        const and = whereCuaLanGoi().AND as unknown[];
        expect(and).toContainEqual(dkNguoiGui('An', 'an'));
        // Chốt CHÍNH điều kiện phạm vi, không chỉ đếm phần tử: đếm thì một điều kiện khác chen
        // vào chỗ phạm vi bị mất vẫn xanh.
        expect(JSON.stringify(and)).toContain('team-1');
      });

      /** Ô tìm cũ (GlobalSearchBar, trang khôi phục…) gửi chữ dán dài: cắt, không 400 cả trang. */
      it('search cũ dài hơn 200 ký tự → cắt còn 200, không 400', async () => {
        await service.getList({ search: 'a'.repeat(250) } as never);
        const json = JSON.stringify(whereCuaLanGoi().AND);
        expect(json).toContain('a'.repeat(200));
        expect(json).not.toContain('a'.repeat(201));
      });

      /**
       * Kỳ thống kê mặc định (vd tháng hiện tại) gán thẳng lên cột ngày. Thẻ ngày `ngayDeXuat~2019`
       * nằm trong AND → giao với kỳ = 0 dòng mà không lời nào. Cán bộ đã chỉ rõ ngày → bỏ kỳ mặc định.
       */
      it('thẻ ngày → bỏ kỳ mặc định; thẻ chữ → vẫn trong kỳ', async () => {
        const kyThang = {
          ky: 'THANG_HIEN_TAI',
          truong: 'NGAY_TIEP_NHAN',
          tuNgay: '2026-09-01',
          denNgay: '2026-09-30',
        };
        mockSettings.getKyThongKe.mockResolvedValueOnce(kyThang);
        await service.getList({ tk: ['ngayDeXuat~2019'] } as never);
        expect(whereCuaLanGoi().ngayDeXuat).toBeUndefined();

        mockPrisma.petition.findMany.mockClear();
        mockSettings.getKyThongKe.mockResolvedValueOnce(kyThang);
        await service.getList({ tk: ['nguoiGui~An'] } as never);
        expect(whereCuaLanGoi().ngayDeXuat).toBeDefined();
      });

      /**
       * Nhánh lùi `cột bóng IS NULL AND cột gốc ILIKE` buộc quét cả bảng. CSDL báo không còn dòng
       * chưa nạp → bỏ nhánh ấy; hỏi lỗi → giữ nhánh lùi (đúng trước, nhanh sau).
       */
      describe('lùi về cột gốc chỉ khi còn dòng chưa nạp', () => {
        afterEach(() => {
          delete (mockPrisma as Record<string, unknown>).$queryRawUnsafe;
        });

        it('đã nạp xong → chỉ cột bóng', async () => {
          (mockPrisma as Record<string, unknown>).$queryRawUnsafe = jest
            .fn()
            .mockResolvedValue([{ co: false }]);
          await service.getList({ tk: ['nguoiGui~An'] } as never);
          expect(whereCuaLanGoi().AND).toContainEqual({
            senderNameBd: { contains: 'an' },
          });
        });

        it('còn dòng chưa nạp → giữ nhánh lùi', async () => {
          (mockPrisma as Record<string, unknown>).$queryRawUnsafe = jest
            .fn()
            .mockResolvedValue([{ co: true }]);
          await service.getList({ tk: ['nguoiGui~An'] } as never);
          expect(whereCuaLanGoi().AND).toContainEqual(dkNguoiGui('An', 'an'));
        });

        it('hỏi CSDL lỗi → giữ nhánh lùi', async () => {
          (mockPrisma as Record<string, unknown>).$queryRawUnsafe = jest
            .fn()
            .mockRejectedValue(new Error('mất kết nối'));
          await service.getList({ tk: ['nguoiGui~An'] } as never);
          expect(whereCuaLanGoi().AND).toContainEqual(dkNguoiGui('An', 'an'));
        });
      });
    });

    it('should filter by status', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({ status: PetitionStatus.DANG_XU_LY });

      const callArgs = mockPrisma.petition.findMany.mock.calls[0][0];
      expect(callArgs.where.status).toBe(PetitionStatus.DANG_XU_LY);
    });

    /**
     * Drill-down thẻ thống kê: thẻ gộp nhiều trạng thái ("Đang xử lý" = DANG_XU_LY +
     * CHO_PHE_DUYET) nên client gửi KEY nhóm, server giải nghĩa.
     */
    it('lọc theo statusGroup → where.status = { in: [...] }', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({ statusGroup: 'dang-xu-ly' });

      const callArgs = mockPrisma.petition.findMany.mock.calls[0][0];
      expect(callArgs.where.status).toEqual({
        in: [PetitionStatus.DANG_XU_LY, PetitionStatus.CHO_PHE_DUYET],
      });
    });

    it('có CẢ statusGroup lẫn status → NHÓM thắng (giống semantic phase đã ship)', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({
        statusGroup: 'da-giai-quyet',
        status: PetitionStatus.MOI_TIEP_NHAN,
      });

      const callArgs = mockPrisma.petition.findMany.mock.calls[0][0];
      expect(callArgs.where.status).toEqual({
        in: [
          PetitionStatus.DA_GIAI_QUYET,
          PetitionStatus.DA_CHUYEN_VU_VIEC,
          PetitionStatus.DA_CHUYEN_VU_AN,
        ],
      });
    });

    it('[P1] statusGroup leo prototype (constructor) → BỎ QUA, không lọt xuống Prisma', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({ statusGroup: 'constructor' });

      const callArgs = mockPrisma.petition.findMany.mock.calls[0][0];
      expect(callArgs.where.status).toBeUndefined();
    });

    it('should always exclude soft-deleted records', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({});

      const callArgs = mockPrisma.petition.findMany.mock.calls[0][0];
      expect(callArgs.where.deletedAt).toBeNull();
    });

    // B0 — ward column on WardPetitionsPage needs assignedTeam.ward.name
    it('should select assignedTeam.ward.name for ward column display', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.getList({});

      const callArgs = mockPrisma.petition.findMany.mock.calls[0][0];
      // 18/09/2026 thêm `id`/`name`: màn Chuyển đội / Trả hồ sơ hiện cột "Đội hiện tại" (trước đọc ô
      // chữ `unit`, rỗng ở mọi đơn).
      expect(callArgs.select.assignedTeam).toEqual({
        select: { id: true, name: true, ward: { select: { name: true } } },
      });
    });
  });

  // ── getById ────────────────────────────────────────────────────────────────

  describe('getById', () => {
    it('should return petition when found', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);

      const result = await service.getById('petition-001');

      expect(result.success).toBe(true);
      expect(result.data.id).toBe('petition-001');
    });

    it('should throw NotFoundException when not found', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(null);

      await expect(service.getById('nonexistent')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ── create ─────────────────────────────────────────────────────────────────

  describe('create', () => {
    const validDto = {
      stt: 'DT-2026-00099',
      receivedDate: '2026-02-01',
      senderName: 'Nguyễn Văn Test',
      petitionType: LoaiDon.TO_CAO,
    };

    it('should create petition successfully', async () => {
      mockPrisma.petition.findUnique.mockResolvedValue(null); // stt not taken
      mockPrisma.petition.create.mockResolvedValue({
        ...mockPetition,
        ...validDto,
      });
      mockAudit.log.mockResolvedValue(undefined);

      const result = await service.create(validDto, 'user-001');

      expect(result.success).toBe(true);
      expect(result.message).toContain('thành công');
    });

    it('binds the scan session the form was filled from, inside the same transaction as the record', async () => {
      mockPrisma.petition.findUnique.mockResolvedValue(null);
      mockPrisma.petition.create.mockResolvedValue({ ...mockPetition, ...validDto, id: 'pet-new' });

      await service.create(
        { ...validDto, ocrPhienId: 'sess-1', ocrPhienBan: 'ana-1' } as CreatePetitionDto,
        'user-001',
      );

      expect(mockOcrBinder.bindIfRequested).toHaveBeenCalledWith(
        mockPrisma,
        expect.objectContaining({ ocrPhienId: 'sess-1', ocrPhienBan: 'ana-1' }),
        { entity: 'PETITION', recordId: 'pet-new', userId: 'user-001' },
      );
    });

    it('asks for the processing flow inside the same transaction as the new petition', async () => {
      mockPrisma.petition.findUnique.mockResolvedValue(null);
      mockPrisma.petition.create.mockResolvedValue({ ...mockPetition, ...validDto, id: 'pet-new' });

      await service.create(validDto, 'user-001');

      expect(mockOutbox.enqueue).toHaveBeenCalledTimes(1);
      expect(mockOutbox.enqueue).toHaveBeenCalledWith(mockPrisma, 'PETITION', 'pet-new', 'CREATED');
    });

    it('does not save the petition when the outbox row cannot be written', async () => {
      mockPrisma.petition.findUnique.mockResolvedValue(null);
      mockPrisma.petition.create.mockResolvedValue({ ...mockPetition, ...validDto });
      mockOutbox.enqueue.mockRejectedValueOnce(new Error('OUTBOX_DOWN'));

      await expect(service.create(validDto, 'user-001')).rejects.toThrow('OUTBOX_DOWN');
      expect(mockAudit.log).not.toHaveBeenCalled();
    });

    it('does not save the petition when the session cannot be bound', async () => {
      mockPrisma.petition.findUnique.mockResolvedValue(null);
      mockPrisma.petition.create.mockResolvedValue({ ...mockPetition, ...validDto });
      mockOcrBinder.bindIfRequested.mockRejectedValueOnce(new Error('OCR_SESSION_CLOSED'));

      await expect(
        service.create({ ...validDto, ocrPhienId: 'sess-1', ocrPhienBan: 'a' } as CreatePetitionDto, 'user-001'),
      ).rejects.toThrow('OCR_SESSION_CLOSED');
      expect(mockAudit.log).not.toHaveBeenCalled();
    });

    it('should throw BadRequestException for future receivedDate', async () => {
      const futureDto = {
        stt: 'DT-2099-00001',
        receivedDate: '2099-12-31',
        senderName: 'Test User',
        petitionType: LoaiDon.TO_CAO,
      };

      await expect(service.create(futureDto, 'user-001')).rejects.toThrow(
        BadRequestException,
      );
    });

    describe('giờ tiếp nhận (gioTiepNhan) — không ở tương lai', () => {
      // 08/10/2026 14:00 giờ VN = 07:00Z. Chỉ giả Date; mọi bộ hẹn giờ/vi tác vụ khác giữ nguyên để Promise chạy bình thường.
      beforeEach(() => {
        jest.useFakeTimers({
          now: new Date('2026-10-08T07:00:00Z'),
          doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'clearImmediate', 'performance', 'hrtime'],
        });
        mockPrisma.petition.findUnique.mockResolvedValue(null);
        mockPrisma.petition.create.mockResolvedValue({ ...mockPetition });
        mockAudit.log.mockResolvedValue(undefined);
      });
      afterEach(() => jest.useRealTimers());

      const dto = (receivedDate: string, gioTiepNhan?: string | null) => ({
        stt: 'DT-2026-00098',
        receivedDate,
        senderName: 'Nguyễn Văn Test',
        petitionType: LoaiDon.TO_CAO,
        ...(gioTiepNhan !== undefined && { gioTiepNhan }),
      });

      it('hôm nay + giờ vượt giờ hiện tại 6 phút → 400', async () => {
        await expect(service.create(dto('2026-10-08', '14:06'), 'user-001')).rejects.toThrow(/Giờ tiếp nhận không được ở tương lai/);
        await expect(service.create(dto('2026-10-08', '23:59'), 'user-001')).rejects.toThrow(BadRequestException);
        expect(mockPrisma.petition.create).not.toHaveBeenCalled();
      });

      it('hôm nay + giờ đã qua hoặc trong dung sai 5 phút → nhận và GHI giờ vào cột', async () => {
        for (const gio of ['09:30', '14:00', '14:04', '14:05']) {
          mockPrisma.petition.create.mockClear();
          await service.create(dto('2026-10-08', gio), 'user-001');
          const goi = mockPrisma.petition.create.mock.calls[0][0];
          expect(goi.data.gioTiepNhan).toBe(gio);
        }
      });

      it('NGÀY QUÁ KHỨ: giờ nào cũng nhận, kể cả 23:59', async () => {
        await expect(service.create(dto('2026-10-07', '23:59'), 'user-001')).resolves.toBeDefined();
      });

      it('không gửi giờ → lưu NULL (máy chủ KHÔNG tự đóng dấu giờ)', async () => {
        await service.create(dto('2026-10-08'), 'user-001');
        expect(mockPrisma.petition.create.mock.calls[0][0].data.gioTiepNhan).toBeNull();
        mockPrisma.petition.create.mockClear();
        await service.create(dto('2026-10-08', null), 'user-001');
        expect(mockPrisma.petition.create.mock.calls[0][0].data.gioTiepNhan).toBeNull();
      });
    });

    it('should throw ConflictException for duplicate stt', async () => {
      mockPrisma.petition.findUnique.mockResolvedValue(mockPetition); // stt already taken

      await expect(service.create(validDto, 'user-001')).rejects.toThrow(
        ConflictException,
      );
    });

    it('should throw BadRequestException if assignedToId not found', async () => {
      mockPrisma.petition.findUnique.mockResolvedValue(null);
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.create(
          { ...validDto, assignedToId: 'nonexistent-user' },
          'user-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('TO_CAO petitionType → reads active rule THOI_HAN_TO_CAO, auto-deadline = receivedDate + value', async () => {
      mockPrisma.petition.findUnique.mockResolvedValue(null);
      mockPrisma.petition.create.mockResolvedValue({ ...mockPetition, receivedDate: new Date('2026-02-01') });

      await service.create({ ...validDto, petitionType: LoaiDon.TO_CAO }, 'user-001');

      expect(mockDeadlineRules.getActive).toHaveBeenCalledWith('THOI_HAN_TO_CAO');
      const callArgs = mockPrisma.petition.create.mock.calls[0][0];
      const expectedDeadline = new Date('2026-02-01');
      expectedDeadline.setDate(expectedDeadline.getDate() + 30);
      expect(callArgs.data.deadline).toEqual(expectedDeadline);
      expect(callArgs.data.deadlineRuleVersionId).toBe('rule_init_THOI_HAN_TO_CAO');
    });

    it('KHIEU_NAI petitionType → reads active rule THOI_HAN_KHIEU_NAI, snapshots versionId', async () => {
      mockPrisma.petition.findUnique.mockResolvedValue(null);
      mockPrisma.petition.create.mockResolvedValue(mockPetition);

      await service.create({ ...validDto, petitionType: LoaiDon.KHIEU_NAI }, 'user-001');

      expect(mockDeadlineRules.getActive).toHaveBeenCalledWith('THOI_HAN_KHIEU_NAI');
      const callArgs = mockPrisma.petition.create.mock.calls[0][0];
      expect(callArgs.data.deadlineRuleVersionId).toBe('rule_init_THOI_HAN_KHIEU_NAI');
    });

    it('KIEN_NGHI petitionType → reads active rule THOI_HAN_KIEN_NGHI (15 days)', async () => {
      mockPrisma.petition.findUnique.mockResolvedValue(null);
      mockPrisma.petition.create.mockResolvedValue(mockPetition);

      await service.create({ ...validDto, petitionType: LoaiDon.KIEN_NGHI }, 'user-001');

      expect(mockDeadlineRules.getActive).toHaveBeenCalledWith('THOI_HAN_KIEN_NGHI');
      const callArgs = mockPrisma.petition.create.mock.calls[0][0];
      const expectedDeadline = new Date('2026-02-01');
      expectedDeadline.setDate(expectedDeadline.getDate() + 15);
      expect(callArgs.data.deadline).toEqual(expectedDeadline);
    });

    it('PHAN_ANH petitionType → reads active rule THOI_HAN_PHAN_ANH (15 days)', async () => {
      mockPrisma.petition.findUnique.mockResolvedValue(null);
      mockPrisma.petition.create.mockResolvedValue(mockPetition);

      await service.create({ ...validDto, petitionType: LoaiDon.PHAN_ANH }, 'user-001');

      expect(mockDeadlineRules.getActive).toHaveBeenCalledWith('THOI_HAN_PHAN_ANH');
    });

    /**
     * 14/09/2026: form chỉ còn ô "Loại thông tin". Đơn không gửi petitionType → máy chủ suy nhóm
     * hạn từ mục danh mục; thiếu bước này mọi đơn mới rơi về nhánh mặc định 15 ngày, kể cả đơn
     * "Tố cáo" (luật: 30 ngày).
     */
    describe('suy nhóm hạn từ Loại thông tin khi không gửi petitionType', () => {
      it('mục danh mục mang nhomHan → dùng nhóm ấy để tính hạn và ghi petitionType', async () => {
        mockPrisma.petition.findUnique.mockResolvedValue(null);
        mockPrisma.petition.create.mockResolvedValue(mockPetition);
        mockPrisma.directory.findMany.mockResolvedValue([
          { name: 'Tố giác', metadata: { nhomHan: 'KHIEU_NAI' } },
        ]);

        const { petitionType: _bo, ...khongLoaiDon } = validDto as Record<string, unknown>;
        await service.create({ ...khongLoaiDon, loaiThongTin: 'tố giác' } as never, 'user-001');

        expect(mockPrisma.directory.findMany).toHaveBeenCalledWith({
          where: { type: 'LOAI_THONG_TIN', isActive: true },
          select: { name: true, metadata: true },
          orderBy: { code: 'asc' },
        });
        expect(mockDeadlineRules.getActive).toHaveBeenCalledWith('THOI_HAN_KHIEU_NAI');
        const data = mockPrisma.petition.create.mock.calls[0][0].data;
        expect(data.petitionType).toBe('KHIEU_NAI');
        // Chữ gõ lệch cách viết được đổi về tên của mục — không để biến thể quay lại danh sách.
        expect(data.loaiThongTin).toBe('Tố giác');
      });

      it('không có trong danh mục → luật theo tên ("Tố cáo cán bộ" → 30 ngày)', async () => {
        mockPrisma.petition.findUnique.mockResolvedValue(null);
        mockPrisma.petition.create.mockResolvedValue(mockPetition);
        mockPrisma.directory.findMany.mockResolvedValue([]);

        const { petitionType: _bo, ...khongLoaiDon } = validDto as Record<string, unknown>;
        await service.create({ ...khongLoaiDon, loaiThongTin: 'Tố cáo cán bộ' } as never, 'user-001');

        expect(mockDeadlineRules.getActive).toHaveBeenCalledWith('THOI_HAN_TO_CAO');
        expect(mockPrisma.petition.create.mock.calls[0][0].data.petitionType).toBe('TO_CAO');
      });

      /**
       * Soát 15/09/2026 (Codex): form đã bỏ ô Loại đơn thư, nhưng API vẫn nhận `petitionType`. Để
       * nó thắng thì một lời gọi API ghi "Tố cáo" (in ra văn bản) mà hạn tính theo Kiến nghị 15
       * ngày. Có Loại thông tin thì DANH MỤC quyết nhóm hạn.
       */
      it('có Loại thông tin → danh mục THẮNG petitionType client gửi', async () => {
        mockPrisma.petition.findUnique.mockResolvedValue(null);
        mockPrisma.petition.create.mockResolvedValue(mockPetition);

        await service.create(
          { ...validDto, petitionType: LoaiDon.KIEN_NGHI, loaiThongTin: 'Tố cáo' } as never,
          'user-001',
        );

        expect(mockDeadlineRules.getActive).toHaveBeenCalledWith('THOI_HAN_TO_CAO');
        expect(mockPrisma.petition.create.mock.calls[0][0].data.petitionType).toBe('TO_CAO');
      });

      it('không có Loại thông tin → dùng petitionType client gửi', async () => {
        mockPrisma.petition.findUnique.mockResolvedValue(null);
        mockPrisma.petition.create.mockResolvedValue(mockPetition);

        await service.create(
          { ...validDto, petitionType: LoaiDon.KIEN_NGHI, loaiThongTin: '  ' } as never,
          'user-001',
        );

        expect(mockPrisma.directory.findMany).not.toHaveBeenCalled();
        expect(mockDeadlineRules.getActive).toHaveBeenCalledWith('THOI_HAN_KIEN_NGHI');
      });

      it('không có cả hai → petitionType để trống, hạn theo nhánh mặc định', async () => {
        mockPrisma.petition.findUnique.mockResolvedValue(null);
        mockPrisma.petition.create.mockResolvedValue(mockPetition);

        const { petitionType: _bo, ...khongLoaiDon } = validDto as Record<string, unknown>;
        await service.create(khongLoaiDon as never, 'user-001');

        expect(mockPrisma.directory.findMany).not.toHaveBeenCalled();
        expect(mockDeadlineRules.getActive).toHaveBeenCalledWith('THOI_HAN_PHAN_ANH');
        expect(mockPrisma.petition.create.mock.calls[0][0].data.petitionType).toBeUndefined();
      });
    });

    it('explicit deadline overrides auto-deadline (no deadlineRules call)', async () => {
      mockPrisma.petition.findUnique.mockResolvedValue(null);
      mockPrisma.petition.create.mockResolvedValue(mockPetition);

      const explicitDeadline = '2026-06-30';
      await service.create(
        { ...validDto, petitionType: LoaiDon.TO_CAO, deadline: explicitDeadline },
        'user-001',
      );

      const callArgs = mockPrisma.petition.create.mock.calls[0][0];
      expect(callArgs.data.deadline).toEqual(new Date(explicitDeadline));
      expect(mockDeadlineRules.getActive).not.toHaveBeenCalled();
    });
  });

  // ── update ─────────────────────────────────────────────────────────────────

  describe('update', () => {
    /**
     * CỘT KHÔNG CHO RỖNG: `stt`, `receivedDate`, `senderName` là cột NOT NULL trong lược đồ.
     *
     * Từ 26/08/2026 lớp làm sạch dữ liệu giữ nguyên `null` (để thao tác xoá trắng đi được tới
     * nơi). Nhưng `UpdatePetitionDto` kế thừa `PartialType` nên mọi trường đều có
     * `@IsOptional()`, mà `@IsOptional()` bỏ qua MỌI kiểm tra khi giá trị là `null`. Hậu quả:
     * một lời gọi sai gửi `null` vào ba cột ấy sẽ đi thẳng tới Prisma và nổ 500.
     *
     * Lời gọi sai phải trả 400 kèm tên trường, không phải 500 kèm vết lỗi của Prisma.
     */
    it.each(['stt', 'receivedDate', 'senderName'])(
      'gui null vao cot khong cho rong "%s" thi tra 400, khong de Prisma no',
      async (khoa) => {
        mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);

        await expect(
          service.update('petition-001', { [khoa]: null } as never, 'user-001'),
        ).rejects.toThrow(BadRequestException);

        expect(mockPrisma.petition.update).not.toHaveBeenCalled();
      },
    );
    it('should update petition successfully', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
      mockPrisma.petition.update.mockResolvedValue({
        ...mockPetition,
        senderName: 'Updated Name',
      });

      const result = await service.update(
        'petition-001',
        { senderName: 'Updated Name' },
        'user-001',
      );

      expect(result.success).toBe(true);
    });

    // v0.30: PETITION_UPDATED must go through wrapUpdate for inline diff display.
    it('v0.30: uses audit.wrapUpdate (not audit.log direct) for PETITION_UPDATED', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
      mockPrisma.petition.update.mockResolvedValue({
        ...mockPetition,
        senderName: 'Updated Name',
      });

      await service.update('petition-001', { senderName: 'Updated Name' }, 'user-001');

      expect(mockAudit.wrapUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PETITION_UPDATED',
          subject: 'Petition',
          subjectId: 'petition-001',
          userId: 'user-001',
          fetchFn: expect.any(Function),
          updateFn: expect.any(Function),
        }),
      );
    });

    /**
     * Hướng xử lý đi qua ĐƯỜNG THẬT — ca kiểm luật ở `huong-xu-ly.rule.spec.ts` chỉ chốt phép
     * tính; ba ca dưới đây chốt phần dễ hỏng hơn: dữ liệu có tới `prisma.update` không.
     */
    /**
     * Đổi Loại thông tin khi sửa đơn → nhóm hạn đi theo, nhưng KHÔNG tính lại hạn (spec M1 §4:
     * hạn đã giao cho hồ sơ có sẵn giữ nguyên).
     */
    describe('nhóm hạn theo Loại thông tin', () => {
      const duLieuGhi = () => mockPrisma.petition.update.mock.calls.at(-1)![0].data;

      const hoSo = (loaiThongTin: string | null, petitionType: string | null) => ({
        ...mockPetition,
        loaiThongTin,
        petitionType,
      });
      const danhMucKhieuNai = [
        { name: 'Khiếu nại (Quyết định tố tụng)', metadata: { nhomHan: 'KHIEU_NAI' } },
        { name: 'Tố giác', metadata: { nhomHan: 'PHAN_ANH' } },
      ];

      it('đổi sang loại khác → tên chuẩn + nhóm hạn mới, không đụng deadline', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue(hoSo('Tố giác', 'PHAN_ANH'));
        mockPrisma.petition.update.mockResolvedValue(mockPetition);
        mockPrisma.directory.findMany.mockResolvedValue(danhMucKhieuNai);

        await service.update(
          'petition-001',
          { loaiThongTin: 'Khiếu nại (QĐ tố tụng)' } as never,
          'user-001',
        );

        expect(duLieuGhi()).toMatchObject({
          loaiThongTin: 'Khiếu nại (Quyết định tố tụng)',
          petitionType: 'KHIEU_NAI',
        });
        expect(duLieuGhi()).not.toHaveProperty('deadline');
        expect(mockDeadlineRules.getActive).not.toHaveBeenCalled();
      });

      /**
       * Soát 15/09/2026 — lỗi chặn merge (bốn nguồn soát cùng chỉ ra): form gửi `loaiThongTin` ở
       * MỌI lần Lưu. Suy lại nhóm hạn mỗi lần là sửa số điện thoại cũng đè nhóm hạn cán bộ đã chọn
       * trên form cũ, và hoàn tác nhóm hạn đồng bộ từ Vụ án (cases.service.ts ghi thẳng cột ấy).
       */
      it('Lưu lại cùng loại (khác cách viết) khi đã có nhóm hạn → KHÔNG đổi nhóm hạn', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue(hoSo('Tố giác', 'TO_CAO'));
        mockPrisma.petition.update.mockResolvedValue(mockPetition);
        mockPrisma.directory.findMany.mockResolvedValue(danhMucKhieuNai);

        await service.update(
          'petition-001',
          { loaiThongTin: 'tố giác', senderPhone: '0901234567' } as never,
          'user-001',
        );

        expect(duLieuGhi()).not.toHaveProperty('petitionType');
        expect(duLieuGhi()).toMatchObject({ loaiThongTin: 'Tố giác' });
      });

      it('cùng loại nhưng hồ sơ chưa có nhóm hạn → suy nhóm hạn', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue(hoSo('Tố giác', null));
        mockPrisma.petition.update.mockResolvedValue(mockPetition);
        mockPrisma.directory.findMany.mockResolvedValue(danhMucKhieuNai);

        await service.update('petition-001', { loaiThongTin: 'Tố giác' } as never, 'user-001');

        expect(duLieuGhi()).toMatchObject({ petitionType: 'PHAN_ANH' });
      });

      it('xoá trắng loaiThongTin → GIỮ nhóm hạn (không ghi null)', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue(hoSo('Tố cáo', 'TO_CAO'));
        mockPrisma.petition.update.mockResolvedValue(mockPetition);

        await service.update('petition-001', { loaiThongTin: null } as never, 'user-001');

        expect(duLieuGhi()).toMatchObject({ loaiThongTin: null });
        expect(duLieuGhi()).not.toHaveProperty('petitionType');
        expect(mockPrisma.directory.findMany).not.toHaveBeenCalled();
      });

      it('không gửi loaiThongTin lẫn petitionType → không đọc danh mục, không đổi gì', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue(hoSo('Tố cáo', null));
        mockPrisma.petition.update.mockResolvedValue(mockPetition);

        await service.update('petition-001', { senderName: 'Tên mới' } as never, 'user-001');

        expect(mockPrisma.directory.findMany).not.toHaveBeenCalled();
        expect(duLieuGhi()).not.toHaveProperty('petitionType');
        expect(duLieuGhi()).not.toHaveProperty('loaiThongTin');
      });

      it('hồ sơ có loại + client gửi petitionType → danh mục THẮNG', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue(hoSo('Tố cáo', null));
        mockPrisma.petition.update.mockResolvedValue(mockPetition);

        await service.update(
          'petition-001',
          { loaiThongTin: 'Tố cáo', petitionType: LoaiDon.PHAN_ANH } as never,
          'user-001',
        );

        expect(duLieuGhi()).toMatchObject({ petitionType: 'TO_CAO' });
      });

      it('hồ sơ không có loại + client gửi petitionType → dùng giá trị client', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue(hoSo(null, null));
        mockPrisma.petition.update.mockResolvedValue(mockPetition);

        await service.update(
          'petition-001',
          { petitionType: LoaiDon.KIEN_NGHI } as never,
          'user-001',
        );

        expect(duLieuGhi()).toMatchObject({ petitionType: 'KIEN_NGHI' });
        expect(mockPrisma.directory.findMany).not.toHaveBeenCalled();
      });
    });

    describe('hướng xử lý', () => {
      const duLieuGhi = () => mockPrisma.petition.update.mock.calls.at(-1)![0].data;

      it('chọn Chuyển đơn → ghi hướng, suy thuocThamQuyen=false, đổi trạng thái', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue({ ...mockPetition, huongXuLy: null });
        mockPrisma.petition.update.mockResolvedValue(mockPetition);

        await service.update('petition-001', { huongXuLy: 'CHUYEN_DON' } as never, 'user-001');

        expect(duLieuGhi()).toMatchObject({
          huongXuLy: 'CHUYEN_DON',
          thuocThamQuyen: false,
          status: PetitionStatus.DA_CHUYEN_DON_VI,
        });
      });

      /**
       * Ca chống hỏng-lặng-lẽ: sửa một ô KHÔNG liên quan rồi bấm Lưu không được kéo hồ sơ
       * ngược về trạng thái của hướng. Hồ sơ dưới đây đang GIAO_DON nhưng trạng thái đã được
       * người khác đưa sang DA_GIAI_QUYET bằng đường riêng.
       */
      it('lưu lại mà không đổi hướng → KHÔNG đụng trạng thái', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue({
          ...mockPetition,
          huongXuLy: 'GIAO_DON',
          status: PetitionStatus.DA_GIAI_QUYET,
        });
        mockPrisma.petition.update.mockResolvedValue(mockPetition);

        await service.update(
          'petition-001',
          { huongXuLy: 'GIAO_DON', senderName: 'Sửa tên' } as never,
          'user-001',
        );

        expect(duLieuGhi()).not.toHaveProperty('status');
      });

      it('gửi status tường minh thì status THẮNG hướng', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue({ ...mockPetition, huongXuLy: null });
        mockPrisma.petition.update.mockResolvedValue(mockPetition);

        await service.update(
          'petition-001',
          { huongXuLy: 'CHUYEN_DON', status: PetitionStatus.CHO_PHE_DUYET } as never,
          'user-001',
        );

        expect(duLieuGhi().status).toBe(PetitionStatus.CHO_PHE_DUYET);
      });
    });

    it('should throw NotFoundException when petition not found', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(null);

      await expect(
        service.update('nonexistent', {}, 'user-001'),
      ).rejects.toThrow(NotFoundException);
    });

    describe('giờ tiếp nhận khi sửa', () => {
      beforeEach(() => {
        jest.useFakeTimers({
          now: new Date('2026-10-08T07:00:00Z'), // 14:00 giờ VN
          doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'clearImmediate', 'performance', 'hrtime'],
        });
        mockPrisma.petition.update.mockResolvedValue(mockPetition);
      });
      afterEach(() => jest.useRealTimers());
      const cu = (extra: Record<string, unknown> = {}) => ({
        ...mockPetition,
        receivedDate: new Date('2026-10-08T00:00:00Z'),
        gioTiepNhan: '09:00',
        ...extra,
      });
      const duLieuGhi2 = () => mockPrisma.petition.update.mock.calls.at(-1)![0].data;

      it('sửa giờ sang tương lai (hôm nay +6 phút) → 400; không ghi gì', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue(cu());
        await expect(service.update('petition-001', { gioTiepNhan: '14:06' }, 'user-001')).rejects.toThrow(/tương lai/);
        expect(mockPrisma.petition.update).not.toHaveBeenCalled();
      });

      it('sửa giờ hợp lệ → ghi vào cột', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue(cu());
        await service.update('petition-001', { gioTiepNhan: '10:15' }, 'user-001');
        expect(duLieuGhi2().gioTiepNhan).toBe('10:15');
      });

      it('null XOÁ giờ (không biết giờ); vắng khoá thì GIỮ nguyên', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue(cu());
        await service.update('petition-001', { gioTiepNhan: null }, 'user-001');
        expect(duLieuGhi2().gioTiepNhan).toBeNull();
        mockPrisma.petition.update.mockClear();
        await service.update('petition-001', { senderName: 'Tên mới' }, 'user-001');
        expect('gioTiepNhan' in duLieuGhi2()).toBe(false);
      });

      it('đổi NGÀY sang hôm nay mà giờ cũ đang ở tương lai so với hôm nay → 400 (dùng giá trị hiệu lực)', async () => {
        // Hồ sơ ngày quá khứ giờ 20:00 (hợp lệ); dời ngày về hôm nay (14:00) thì 20:00 là tương lai.
        mockPrisma.petition.findFirst.mockResolvedValue(cu({ receivedDate: new Date('2026-10-01T00:00:00Z'), gioTiepNhan: '20:00' }));
        await expect(service.update('petition-001', { receivedDate: '2026-10-08' }, 'user-001')).rejects.toThrow(/tương lai/);
      });

      it('sửa trường KHÁC của hồ sơ cũ (giờ không đổi, không gửi) → không kiểm giờ, không chặn', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue(cu({ receivedDate: new Date('2026-10-08T00:00:00Z'), gioTiepNhan: '23:00' }));
        await expect(service.update('petition-001', { senderName: 'Tên mới' }, 'user-001')).resolves.toBeDefined();
      });
    });

    it('should throw BadRequestException for future receivedDate on update', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);

      await expect(
        service.update(
          'petition-001',
          { receivedDate: '2099-12-31' },
          'user-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    describe('optimistic locking', () => {
      const stalestamp = '2026-01-01T00:00:00.000Z';

      it('throws ConflictException when P2025 with expectedUpdatedAt (stale version)', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
        mockPrisma.petition.update.mockRejectedValue({ code: 'P2025' });

        await expect(
          service.update('petition-001', { senderName: 'Edited', expectedUpdatedAt: stalestamp }, 'user-001'),
        ).rejects.toThrow(ConflictException);
      });

      it('compares expectedUpdatedAt with the locked row: a stale one writes nothing, the current one saves', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
        mockPrisma.petition.update.mockResolvedValue({ ...mockPetition, senderName: 'Edited' });

        await expect(
          service.update(
            'petition-001',
            { senderName: 'Edited', expectedUpdatedAt: stalestamp },
            'user-001',
          ),
        ).rejects.toThrow(ConflictException);
        expect(mockPrisma.petition.update).not.toHaveBeenCalled();

        await service.update(
          'petition-001',
          {
            senderName: 'Edited',
            expectedUpdatedAt: mockPetition.updatedAt.toISOString(),
          },
          'user-001',
        );
        expect(mockPrisma.petition.update).toHaveBeenCalledTimes(1);
      });

      it('does NOT add updatedAt to where clause when expectedUpdatedAt absent (backward compat)', async () => {
        mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
        mockPrisma.petition.update.mockResolvedValue(mockPetition);

        await service.update('petition-001', { senderName: 'Edited' }, 'user-001');

        const callArgs = mockPrisma.petition.update.mock.calls[0][0];
        expect(callArgs.where).not.toHaveProperty('updatedAt');
      });
    });
  });

  // ── petition status change audit (Cycle 3 TDD) ──────────────────────────────

  describe('PETITION_STATUS_CHANGED audit log', () => {
    it('TC-J-P01: logs PETITION_STATUS_CHANGED when status transitions', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition); // status: MOI_TIEP_NHAN
      mockPrisma.petition.update.mockResolvedValue({
        ...mockPetition,
        status: PetitionStatus.DANG_XU_LY,
        enteredBy: null,
        assignedTo: null,
      });

      await service.update('petition-001', { status: PetitionStatus.DANG_XU_LY }, 'user-001');

      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PETITION_STATUS_CHANGED',
          subject: 'Petition',
          subjectId: 'petition-001',
          userId: 'user-001',
          metadata: expect.objectContaining({
            fromStatus: PetitionStatus.MOI_TIEP_NHAN,
            toStatus: PetitionStatus.DANG_XU_LY,
          }),
        }),
      );
    });

    it('TC-J-P02: does NOT log PETITION_STATUS_CHANGED when status unchanged', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition); // status: MOI_TIEP_NHAN
      mockPrisma.petition.update.mockResolvedValue({
        ...mockPetition,
        senderName: 'New Name',
        enteredBy: null,
        assignedTo: null,
      });

      await service.update('petition-001', { senderName: 'New Name' }, 'user-001');

      const statusChangedCalls = mockAudit.log.mock.calls.filter(
        (call: unknown[]) =>
          (call[0] as { action?: string })?.action === 'PETITION_STATUS_CHANGED',
      );
      expect(statusChangedCalls).toHaveLength(0);
    });
  });

  // ── delete ─────────────────────────────────────────────────────────────────

  describe('delete', () => {
    it('should soft delete petition successfully', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
      mockPrisma.petition.update.mockResolvedValue({
        ...mockPetition,
        deletedAt: new Date(),
      });

      const result = await service.delete('petition-001', 'user-001');

      expect(result.success).toBe(true);
      expect(result.message).toContain('thành công');

      // Verify soft delete (not hard delete)
      const updateCall = mockPrisma.petition.update.mock.calls[0][0];
      expect(updateCall.data.deletedAt).toBeDefined();
    });

    it('should throw NotFoundException when petition not found', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(null);

      await expect(service.delete('nonexistent', 'user-001')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ── convertToIncident ──────────────────────────────────────────────────────

  describe('convertToIncident', () => {
    const validConvertDto = {
      incidentName: 'Vụ việc từ đơn thư',
      incidentType: 'An ninh trật tự',
    };

    it('AC-03: should convert petition to incident successfully', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
      mockPrisma.incident.count.mockResolvedValue(0);
      mockPrisma.incident.create.mockResolvedValue(mockIncident);
      mockPrisma.petition.update.mockResolvedValue({
        ...mockPetition,
        linkedIncidentId: 'incident-001',
        status: PetitionStatus.DA_CHUYEN_VU_VIEC,
      });

      const result = await service.convertToIncident(
        'petition-001',
        validConvertDto,
        'user-001',
      );

      expect(result.success).toBe(true);
      expect(result.message).toContain('thành công');
      // Vụ việc sinh từ đơn phải có người tạo + Cán bộ nhập (18/09/2026) — thiếu là cột "Người nhập"
      // trắng và lọt khỏi bộ lọc Cán bộ nhập.
      const taoVuViec = (
        mockPrisma.incident.create.mock.calls[0] as [
          { data: Record<string, unknown> },
        ]
      )[0].data;
      expect(taoVuViec.createdById).toBe('user-001');
      expect(taoVuViec.canBoNhapId).toBe('user-001');
      // The incident and its outbox row are written in one interactive transaction.
      expect(mockOutbox.enqueue).toHaveBeenCalledWith(mockPrisma, 'INCIDENT', mockIncident.id, 'CONVERTED');
    });

    it('EC-01: should throw BadRequestException when incidentName missing', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);

      await expect(
        service.convertToIncident(
          'petition-001',
          { incidentName: '', incidentType: 'Test' },
          'user-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('EC-01: should throw BadRequestException when incidentType missing', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);

      await expect(
        service.convertToIncident(
          'petition-001',
          { incidentName: 'Test', incidentType: '' },
          'user-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if already converted to incident', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue({
        ...mockPetition,
        linkedIncidentId: 'existing-incident',
      });

      await expect(
        service.convertToIncident('petition-001', validConvertDto, 'user-001'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if already converted to case', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue({
        ...mockPetition,
        linkedCaseId: 'existing-case',
      });

      await expect(
        service.convertToIncident('petition-001', validConvertDto, 'user-001'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException when petition not found', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(null);

      await expect(
        service.convertToIncident('nonexistent', validConvertDto, 'user-001'),
      ).rejects.toThrow(NotFoundException);
    });

    // Cycle 4 — document handoff to new Incident
    it('hands off petition documents to new Incident via document.updateMany', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
      mockPrisma.incident.count.mockResolvedValue(0);
      mockPrisma.incident.create.mockResolvedValue(mockIncident);
      mockPrisma.petition.update.mockResolvedValue({
        ...mockPetition,
        linkedIncidentId: 'incident-001',
        status: PetitionStatus.DA_CHUYEN_VU_VIEC,
      });
      mockPrisma.document.updateMany.mockResolvedValue({ count: 3 });

      await service.convertToIncident('petition-001', validConvertDto, 'user-001');

      expect(mockPrisma.document.updateMany).toHaveBeenCalledWith({
        where: { petitionId: 'petition-001', deletedAt: null },
        data: { incidentId: 'incident-001' },
      });
    });
  });

  // ── convertToCase ──────────────────────────────────────────────────────────

  describe('convertToCase', () => {
    const validCaseDto = {
      caseName: 'Vụ án từ đơn thư',
      crime: 'Tham nhũng',
      jurisdiction: 'Công an cấp Quận/Huyện',
      // P1-002 fix: expectedUpdatedAt now required for optimistic lock
      expectedUpdatedAt: '2026-05-22T10:00:00.000Z',
    };

    it('AC-03: should convert petition to case successfully', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
      mockPrisma.$transaction.mockResolvedValue([mockCase]);
      mockPrisma.petition.update.mockResolvedValue({
        ...mockPetition,
        linkedCaseId: 'case-001',
        status: PetitionStatus.DA_CHUYEN_VU_AN,
      });

      setSourceFixtureScope(mockPrisma, null);
const result = await service.convertToCase(
        'petition-001',
        validCaseDto,
        'user-001',
      );

      expect(result.success).toBe(true);
      expect(result.message).toContain('thành công');
    });

    it('EC-01: should throw BadRequestException when caseName missing', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);

      setSourceFixtureScope(mockPrisma, null);
await expect(
        service.convertToCase(
          'petition-001',
          { caseName: '', crime: 'Test', jurisdiction: 'Test', expectedUpdatedAt: '2026-05-22T10:00:00.000Z' },
          'user-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('EC-01: should throw BadRequestException when crime missing', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);

      setSourceFixtureScope(mockPrisma, null);
await expect(
        service.convertToCase(
          'petition-001',
          { caseName: 'Test', crime: '', jurisdiction: 'Test', expectedUpdatedAt: '2026-05-22T10:00:00.000Z' },
          'user-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('EC-01: should throw BadRequestException when jurisdiction missing', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);

      setSourceFixtureScope(mockPrisma, null);
await expect(
        service.convertToCase(
          'petition-001',
          { caseName: 'Test', crime: 'Test', jurisdiction: '', expectedUpdatedAt: '2026-05-22T10:00:00.000Z' },
          'user-001',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if already converted to case', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue({
        ...mockPetition,
        linkedCaseId: 'existing-case',
      });

      setSourceFixtureScope(mockPrisma, null);
await expect(
        service.convertToCase('petition-001', validCaseDto, 'user-001'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if already converted to incident', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue({
        ...mockPetition,
        linkedIncidentId: 'existing-incident',
      });

      setSourceFixtureScope(mockPrisma, null);
await expect(
        service.convertToCase('petition-001', validCaseDto, 'user-001'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException when petition not found', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(null);

      setSourceFixtureScope(mockPrisma, null);
await expect(
        service.convertToCase('nonexistent', validCaseDto, 'user-001'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should create a Case with correct fields', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
      mockPrisma.$transaction.mockImplementation(async (fn: any) => {
        const tx = {
          case: {
            create: jest.fn().mockResolvedValue(mockCase),
          },
          petition: {
            update: jest.fn().mockResolvedValue({
              ...mockPetition,
              linkedCaseId: 'case-001',
              status: PetitionStatus.DA_CHUYEN_VU_AN,
            }),
          },
          document: {findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
          documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
        };
        return fn(tx);
      });

      setSourceFixtureScope(mockPrisma, null);
await service.convertToCase('petition-001', validCaseDto, 'user-001');

      // Audit log should be called
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PETITION_CONVERTED_TO_CASE',
        }),
        expect.anything(),
      );

      // The case made from the petition asks for its flow in that same transaction (the tx handed to the callback).
      expect(mockOutbox.enqueue).toHaveBeenCalledWith(
        expect.objectContaining({ case: expect.anything(), documentNumberLog: expect.anything() }),
        'CASE',
        mockCase.id,
        'CONVERTED',
      );
    });

    // P1-002 fix: race condition regression tests
    it('P1-002: applies optimistic lock with expectedUpdatedAt in tx.petition.update WHERE', async () => {
      const stamp = '2026-05-22T10:00:00.000Z';
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
      const updateMock = jest.fn().mockResolvedValue({
        ...mockPetition,
        linkedCaseId: 'case-001',
        status: PetitionStatus.DA_CHUYEN_VU_AN,
      });
      mockPrisma.$transaction.mockImplementation(async (fn: any) => {
        const tx = {
          case: { create: jest.fn().mockResolvedValue(mockCase) },
          petition: { update: updateMock },
          document: {findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
          documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
        };
        return fn(tx);
      });

      setSourceFixtureScope(mockPrisma, null);
await service.convertToCase(
        'petition-001',
        { ...validCaseDto, expectedUpdatedAt: stamp },
        'user-001',
      );

      expect(updateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 'petition-001',
            updatedAt: new Date(stamp),
          }),
        }),
      );
    });

    it('P1-002: throws ConflictException khi P2002 unique constraint violation (race detected at DB)', async () => {
      const stamp = '2026-05-22T10:00:00.000Z';
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
      // Simulate 2nd concurrent call: tx commits but Prisma throws P2002 from partial unique index
      mockPrisma.$transaction.mockRejectedValue({ code: 'P2002' });

      setSourceFixtureScope(mockPrisma, null);
await expect(
        service.convertToCase(
          'petition-001',
          { ...validCaseDto, expectedUpdatedAt: stamp },
          'user-001',
        ),
      ).rejects.toThrow('Đơn thư đã được chỉnh sửa bởi người dùng khác');
    });

    it('P1-002: throws ConflictException khi P2025 (updatedAt mismatch — optimistic lock fired)', async () => {
      const staleStamp = '2026-01-01T00:00:00.000Z';
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
      mockPrisma.$transaction.mockRejectedValue({ code: 'P2025' });

      setSourceFixtureScope(mockPrisma, null);
await expect(
        service.convertToCase(
          'petition-001',
          { ...validCaseDto, expectedUpdatedAt: staleStamp },
          'user-001',
        ),
      ).rejects.toThrow('Đơn thư đã được chỉnh sửa bởi người dùng khác');
    });

    // Cycle 4 — document handoff to new Case in same transaction
    it('hands off petition documents to new Case via tx.document.updateMany', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
      const sourceDocuments = [{ id: 'source-document-1', updatedAt: new Date(0) },{ id: 'source-document-2', updatedAt: new Date(0) }];
      const updateManyMock = jest.fn().mockResolvedValue({ count: 2 });
      mockPrisma.$transaction.mockImplementation(async (fn: any) => {
        const tx = {
          case: { create: jest.fn().mockResolvedValue(mockCase) },
          petition: { update: jest.fn().mockResolvedValue({
            ...mockPetition,
            linkedCaseId: 'case-001',
            status: PetitionStatus.DA_CHUYEN_VU_AN,
          }) },
          document: {findMany: jest.fn().mockResolvedValue(sourceDocuments), updateMany: updateManyMock },
          documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
        };
        return fn(tx);
      });

      setSourceFixtureScope(mockPrisma, null);
await service.convertToCase('petition-001', validCaseDto, 'user-001');

      expect(updateManyMock).toHaveBeenCalledWith({
        where: { petitionId: 'petition-001', deletedAt: null, id: { in: sourceDocuments.map(document => document.id) }, OR: sourceDocuments.map(document => ({ id: document.id, updatedAt: document.updatedAt })) },
        data: { caseId: 'case-001' },
      });
      const guarded = service as unknown as { caseEvidence: { assertDocumentCanChangeParent: jest.Mock } };
      expect(guarded.caseEvidence.assertDocumentCanChangeParent).toHaveBeenCalledTimes(2);
      for (const document of sourceDocuments) expect(guarded.caseEvidence.assertDocumentCanChangeParent).toHaveBeenCalledWith(expect.anything(),document.id,{ actorId: 'user-001' },'case-001',{ targetCreatedInTransaction: true });
    });
  });

  // ── Audit log ─────────────────────────────────────────────────────────────

  describe('Audit logging', () => {
    it('should log PETITION_CREATED on create', async () => {
      mockPrisma.petition.findUnique.mockResolvedValue(null);
      mockPrisma.petition.create.mockResolvedValue(mockPetition);

      await service.create(
        {
          stt: 'DT-2026-00002',
          receivedDate: '2026-02-01',
          senderName: 'Test',
          petitionType: LoaiDon.TO_CAO,
        },
        'user-001',
        { ipAddress: '127.0.0.1', userAgent: 'jest-test' },
      );

      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'PETITION_CREATED' }),
      );
    });

    it('should log PETITION_DELETED on soft delete', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
      mockPrisma.petition.update.mockResolvedValue({
        ...mockPetition,
        deletedAt: new Date(),
      });

      await service.delete('petition-001', 'user-001');

      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'PETITION_DELETED' }), expect.anything()
      );
    });
  });

  // ── exportToExcel ──────────────────────────────────────────────────────────

  describe('exportToExcel', () => {
    const buildMockRes = () => {
      const res: any = {
        setHeader: jest.fn(),
        end: jest.fn(),
        write: jest.fn(),
      };
      return res;
    };

    it('applies dataScope filter — non-admin users only see their team data', async () => {
      const dataScope = {
        userIds: ['user-002'],
        teamIds: ['team-001'],
        writableTeamIds: ['team-001'],
        writableUserIds: ['user-002'],
        canDispatch: false,
      };
      mockPrisma.petition.findMany.mockResolvedValue([]);

      // Mock ExcelJS write — we just need it not to throw
      const mockWrite = jest.fn().mockResolvedValue(undefined);
      jest.spyOn(require('exceljs'), 'Workbook').mockImplementation(() => ({
        addWorksheet: () => ({
          mergeCells: jest.fn(),
          getCell: () => ({ value: null, font: {}, fill: {}, alignment: {}, border: {} }),
          getRow: () => ({
            getCell: () => ({ value: null, font: {}, fill: {}, alignment: {}, border: {} }),
            height: 0,
          }),
          columns: [],
        }),
        xlsx: { write: mockWrite },
      }));

      const mockRes = buildMockRes();
      await service.exportToExcel({}, dataScope as any, mockRes as any);

      const callArgs = mockPrisma.petition.findMany.mock.calls[0][0];
      // scopeFilter should be applied via AND
      expect(callArgs.where.AND).toBeDefined();
    });

    /**
     * [lỗi có sẵn — codex M6] Màn Xuất báo cáo lọc bằng thẻ rồi bấm "Xuất Excel": tệp ra là MỌI đơn
     * khớp ngày/đơn vị, khác hẳn thứ đang hiện. Lượt xuất phải đi qua CÙNG helper thẻ với danh sách.
     */
    const oTrong = () => ({
      value: null,
      font: {},
      fill: {},
      alignment: {},
      border: {},
    });
    const spyWorkbook = () =>
      jest.spyOn(ExcelJS, 'Workbook').mockImplementation(
        () =>
          ({
            addWorksheet: () => ({
              mergeCells: jest.fn(),
              getCell: oTrong,
              getRow: () => ({ getCell: oTrong, height: 0 }),
              columns: [],
            }),
            xlsx: { write: jest.fn().mockResolvedValue(undefined) },
          }) as never,
      );

    it('áp thẻ `tk` như danh sách (xuất đúng thứ đang hiện)', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      spyWorkbook();

      await service.exportToExcel(
        { tk: ['nguoiGui~tran binh'] } as never,
        null,
        buildMockRes() as never,
      );

      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(JSON.stringify(where.AND)).toContain('"senderNameBd"');
    });

    it('`search` cũ (cờ thẻ tắt) cũng áp; khoá lạ → 400', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      spyWorkbook();

      await service.exportToExcel(
        { search: 'Nguyễn' } as never,
        null,
        buildMockRes() as never,
      );
      expect(
        JSON.stringify(mockPrisma.petition.findMany.mock.calls[0][0].where.AND),
      ).toContain('"timKiemBd"');

      await expect(
        service.exportToExcel(
          { tk: ['khongCo~x'] } as never,
          null,
          buildMockRes() as never,
        ),
      ).rejects.toThrow(/không tìm kiếm được/);
    });

    it('limits to 500 records max', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);

      jest.spyOn(require('exceljs'), 'Workbook').mockImplementation(() => ({
        addWorksheet: () => ({
          mergeCells: jest.fn(),
          getCell: () => ({ value: null, font: {}, fill: {}, alignment: {}, border: {} }),
          getRow: () => ({
            getCell: () => ({ value: null, font: {}, fill: {}, alignment: {}, border: {} }),
            height: 0,
          }),
          columns: [],
        }),
        xlsx: { write: jest.fn().mockResolvedValue(undefined) },
      }));

      const mockRes = buildMockRes();
      await service.exportToExcel({}, null, mockRes as any);

      const callArgs = mockPrisma.petition.findMany.mock.calls[0][0];
      expect(callArgs.take).toBe(500);
    });

    it('returns empty workbook when no data found', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);

      const mockWrite = jest.fn().mockResolvedValue(undefined);
      jest.spyOn(require('exceljs'), 'Workbook').mockImplementation(() => ({
        addWorksheet: () => ({
          mergeCells: jest.fn(),
          getCell: () => ({ value: null, font: {}, fill: {}, alignment: {}, border: {} }),
          getRow: () => ({
            getCell: () => ({ value: null, font: {}, fill: {}, alignment: {}, border: {} }),
            height: 0,
          }),
          columns: [],
        }),
        xlsx: { write: mockWrite },
      }));

      const mockRes = buildMockRes();
      await service.exportToExcel({}, null, mockRes as any);

      // Write should have been called even with empty data
      expect(mockWrite).toHaveBeenCalled();
    });
  });

  // ── assignPetition ─────────────────────────────────────────────────────────

  describe('assignPetition', () => {
    const mockTeam = { id: 'team-001', name: 'Tổ 1', isActive: true };
    const existingPetition = {
      ...mockPetition,
      assignedTeamId: null,
      assignedToId: null,
    };

    it('assigns petition and logs audit with from/to metadata', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(existingPetition);
      mockPrisma.team.findFirst.mockResolvedValue(mockTeam);
      mockPrisma.userTeam.findFirst.mockResolvedValue({ userId: 'user-001', teamId: 'team-001' });
      mockPrisma.petition.update.mockResolvedValue({ ...existingPetition, assignedTeamId: 'team-001', assignedToId: 'user-001' });

      const result = await service.assignPetition(
        'petition-001',
        { assignedTeamId: 'team-001', assignedToId: 'user-001' },
        'dispatcher-001',
      );

      expect(result.success).toBe(true);
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PETITION_ASSIGNED',
          metadata: expect.objectContaining({
            fromTeamId: null,
            toTeamId: 'team-001',
            fromAssignedToId: null,
            toAssignedToId: 'user-001',
            dispatchedBy: 'dispatcher-001',
          }),
        }),
      );
    });

    it('throws NotFoundException when petition not found', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(null);

      await expect(
        service.assignPetition('bad-id', { assignedTeamId: 'team-001' }, 'dispatcher-001'),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws ConflictException on P2025 with expectedUpdatedAt', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(existingPetition);
      mockPrisma.team.findFirst.mockResolvedValue(mockTeam);
      mockPrisma.userTeam.findMany.mockResolvedValue([]);
      mockPrisma.petition.update.mockRejectedValue({ code: 'P2025' });

      await expect(
        service.assignPetition('petition-001', { assignedTeamId: 'team-001', expectedUpdatedAt: new Date() }, 'dispatcher-001'),
      ).rejects.toThrow(ConflictException);
    });

    it('throws BadRequestException when team not found', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(existingPetition);
      mockPrisma.team.findFirst.mockResolvedValue(null);

      await expect(
        service.assignPetition('petition-001', { assignedTeamId: 'nonexistent-team' }, 'dispatcher-001'),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when assignedToId not member of team', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(existingPetition);
      mockPrisma.team.findFirst.mockResolvedValue(mockTeam);
      mockPrisma.userTeam.findFirst.mockResolvedValue(null);

      await expect(
        service.assignPetition('petition-001', { assignedTeamId: 'team-001', assignedToId: 'user-999' }, 'dispatcher-001'),
      ).rejects.toThrow(BadRequestException);
    });

    it('assigns petition without assignedToId (team-only assignment — auto-assign leader path)', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(existingPetition);
      mockPrisma.team.findFirst.mockResolvedValue(mockTeam);
      // No leaders in team — auto-assign logic finds no leader → null
      mockPrisma.userTeam.findMany.mockResolvedValue([]);
      mockPrisma.petition.update.mockResolvedValue({ ...existingPetition, assignedTeamId: 'team-001', assignedToId: null });

      const result = await service.assignPetition(
        'petition-001',
        { assignedTeamId: 'team-001' },
        'dispatcher-001',
      );

      expect(result.success).toBe(true);
      expect(mockPrisma.userTeam.findFirst).not.toHaveBeenCalled();
    });
  });

  // ── restore (v0.32.0.0) ────────────────────────────────────────────────
  describe('restore (v0.32.0.0)', () => {
    const REASON = 'Khôi phục đơn thư do test';
    const ACTOR_ID = 'admin-001';

    const setupDeletedPetition = () => {
      const deleted = {
        id: 'petition-001',
        stt: 'DT-2026-00001',
        senderName: 'Nguyễn Văn A',
        deletedAt: new Date(Date.now() - 24 * 3_600_000),
      } as any;
      mockPrisma.petition.findFirst.mockResolvedValue(deleted);
      mockPrisma.$transaction.mockImplementation(async (cb: any) => {
        const tx = { petition: { update: jest.fn().mockResolvedValue({ ...deleted, deletedAt: null }) } };
        await cb(tx);
      });
      return deleted;
    };

    it('BE-R8a: throws NotFound khi record không tồn tại', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(null);
      await expect(service.restore('nope', REASON, ACTOR_ID)).rejects.toThrow(NotFoundException);
    });

    it('BE-R8b: throws NotFound khi chưa bị xóa (filter deletedAt:{not:null})', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(null);
      await expect(service.restore('p-001', REASON, ACTOR_ID)).rejects.toThrow(/chưa bị xóa/);
      expect(mockPrisma.petition.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'p-001', deletedAt: { not: null } },
        }),
      );
    });

    it('BE-R8c: success — set deletedAt=null + audit PETITION_RESTORED', async () => {
      setupDeletedPetition();
      const result = await service.restore('petition-001', REASON, ACTOR_ID);
      expect(result.success).toBe(true);
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PETITION_RESTORED',
          metadata: expect.objectContaining({ reason: REASON, hoursAfterDeletion: expect.any(Number) }),
        }),
        expect.anything(),
      );
    });

    it('BE-R8d: concurrent restore (P2025) → BadRequest', async () => {
      setupDeletedPetition();
      const p2025 = new Prisma.PrismaClientKnownRequestError(
        'Record not found',
        { code: 'P2025', clientVersion: '7.8.0' },
      );
      mockPrisma.$transaction.mockRejectedValueOnce(p2025);
      await expect(service.restore('petition-001', REASON, ACTOR_ID)).rejects.toThrow(/đã được khôi phục/);
    });
  });

  // ── exportWardPetitions ────────────────────────────────────────────────────
  // Mirror pattern from IncidentsService.exportWardIncidents.
  // Endpoint: GET /api/v1/petitions/export/ward — returns BCA-styled XLSX.
  describe('exportWardPetitions', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PassThrough } = require('stream');
    let mockRes: any;

    beforeEach(() => {
      // Earlier exportToExcel tests spy on ExcelJS.Workbook without restoring,
      // leaking a stub workbook into later tests. Undo all spies before our cycles.
      jest.restoreAllMocks();
      mockRes = Object.assign(new PassThrough(), {
        setHeader: jest.fn(),
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
        headersSent: false,
      });
      // Consume stream so workbook.write doesn't backpressure
      mockRes.on('data', () => {});
    });

    it('B1: sets xlsx Content-Type and DonThuPhuongXa filename header', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);

      await service.exportWardPetitions({}, null, mockRes);

      expect(mockRes.setHeader).toHaveBeenCalledWith(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      expect(mockRes.setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        expect.stringContaining('DonThuPhuongXa_'),
      );
    });

    it('B2: CÙNG bộ lọc với màn (Codex P2 17/09/2026) — phường, tổ phường, trạng thái, loại đơn', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);

      // Trước 17/09/2026 tệp xuất tự dựng điều kiện: lọc `donViGiaiQuyet` bằng ID phường (không
      // bao giờ khớp), bỏ qua thẻ/trạng thái/loại đơn và cắt 500 dòng — tệp khác hẳn màn hình.
      await service.exportWardPetitions(
        {
          wardTeamId: 'w1',
          status: PetitionStatus.MOI_TIEP_NHAN,
          petitionType: LoaiDon.TO_CAO,
        } as never,
        null,
        mockRes,
      );
      let where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(where.assignedTeam).toEqual({ is: { wardId: 'w1' } });
      expect(where.status).toBe(PetitionStatus.MOI_TIEP_NHAN);
      expect(where.petitionType).toBe(LoaiDon.TO_CAO);
      expect(where.donViGiaiQuyet).toBeUndefined();

      mockPrisma.petition.findMany.mockClear();
      // Phản hồi là luồng ghi MỘT lần — lượt xuất thứ hai cần phản hồi mới.
      const res2 = Object.assign(new PassThrough(), { setHeader: jest.fn() });
      res2.on('data', () => {});
      await service.exportWardPetitions(
        { chiToPhuong: true } as never,
        null,
        res2 as never,
      );
      where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(where.assignedTeam).toEqual({ is: { wardId: { not: null } } });
    });

    it('B3: ngày lọc CỘT NGÀY CỦA DANH SÁCH (ngayDeXuat), không phải createdAt (ngày di trú)', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);

      await service.exportWardPetitions(
        { fromDate: '2026-01-01', toDate: '2026-03-31' },
        null,
        mockRes,
      );

      const callArgs = mockPrisma.petition.findMany.mock.calls[0][0];
      expect(callArgs.where.createdAt).toBeUndefined();
      expect(callArgs.where.ngayDeXuat.gte).toEqual(
        new Date('2026-01-01T00:00:00'),
      );
      expect(callArgs.where.ngayDeXuat.lte).toEqual(
        new Date('2026-03-31T23:59:59.999'),
      );
    });

    it('B4: applies buildPetitionScopeFilter for non-dispatcher dataScope', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      const scope: DataScope = {
        userIds: ['user-001'],
        teamIds: ['team-a'],
        writableTeamIds: ['team-a'],
        writableUserIds: ['user-001'],
        canDispatch: false,
        isWardOfficer: false,
        wardTeamId: null,
      } as unknown as DataScope;

      await service.exportWardPetitions({}, scope, mockRes);

      const callArgs = mockPrisma.petition.findMany.mock.calls[0][0];
      expect(callArgs.where.AND).toBeDefined();
      expect(Array.isArray(callArgs.where.AND)).toBe(true);
      expect(callArgs.where.AND.length).toBeGreaterThan(0);
    });

    it('B5: writes 8-column BCA-styled sheet header (STT, Số đơn, Người gửi, Loại đơn, Tóm tắt, Phường/Xã, Ngày tiếp nhận, Trạng thái)', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([
        {
          id: 'p1',
          stt: 'DT-2026-00001',
          receivedDate: new Date('2026-02-15'),
          senderName: 'Nguyễn A',
          summary: 'Tóm tắt nội dung đơn',
          petitionType: LoaiDon.TO_CAO,
          status: PetitionStatus.MOI_TIEP_NHAN,
          assignedTeam: { ward: { name: 'Phường 2' } },
        },
      ]);

      const chunks: Buffer[] = [];
      mockRes.on('data', (c: Buffer) => chunks.push(c));
      const done = new Promise<void>((resolve) => mockRes.on('end', resolve));

      await service.exportWardPetitions({}, null, mockRes);
      await done;

      const buf = Buffer.concat(chunks);
      expect(buf.length).toBeGreaterThan(0);
      // Filename hint = sheet present, content is binary xlsx — assert headers were set up.
      expect(mockRes.setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        expect.stringContaining('.xlsx'),
      );
    });

    it('B5b: maps petitionType enum to Vietnamese label in Excel row (consistency with status column)', async () => {
      const dongDon = {
        id: 'p1',
        stt: 'DT-2026-00001',
        receivedDate: new Date('2026-02-15'),
        senderName: 'Người A',
        summary: 'tóm tắt',
        petitionType: LoaiDon.TO_CAO,
        status: PetitionStatus.MOI_TIEP_NHAN,
        assignedTeam: null,
      };
      mockPrisma.petition.count.mockResolvedValue(1);
      mockPrisma.petition.findMany
        .mockResolvedValueOnce([{ id: 'p1' }])
        .mockResolvedValueOnce([dongDon]);
      const phan: Buffer[] = [];
      const res = Object.assign(new PassThrough(), { setHeader: jest.fn() });
      res.on('data', (c: Buffer) => phan.push(c));
      await service.exportWardPetitions({}, null, res as never);
      await new Promise((r) => setImmediate(r));
      const wb = new ExcelJSDoc.Workbook();
      await wb.xlsx.load(Buffer.concat(phan) as never);
      const hang = wb.worksheets[0].getRow(8).values as unknown[];
      // [_, STT, Số đơn, Người gửi, Loại đơn, ...]
      expect(hang[2]).toBe('DT-2026-00001');
      expect(hang[4]).toBe('Tố cáo');
    });

    it('B6: audit logs PETITION_EXPORTED with kind=ward when actor provided', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);

      await service.exportWardPetitions(
        { fromDate: '2026-01-01' },
        null,
        mockRes,
        { userId: 'user-001', ipAddress: '127.0.0.1', userAgent: 'jest' },
      );

      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PETITION_EXPORTED',
          subject: 'Petition',
          userId: 'user-001',
          metadata: expect.objectContaining({
            kind: 'ward',
            format: 'xlsx',
          }),
        }),
      );
    });

    it('B6b: does NOT audit log when actor missing (e.g. internal call)', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);

      await service.exportWardPetitions({}, null, mockRes);

      const exportLogs = (mockAudit.log as jest.Mock).mock.calls.filter(
        (c) => (c[0] as { action?: string })?.action === 'PETITION_EXPORTED',
      );
      expect(exportLogs).toHaveLength(0);
    });

    it('B7: lỗi đọc CSDL trước khi ghi byte nào → ném lỗi, KHÔNG gửi header tệp (Nest trả 500)', async () => {
      mockPrisma.petition.count.mockRejectedValue(new Error('mất kết nối'));
      await expect(
        service.exportWardPetitions({}, null, mockRes),
      ).rejects.toThrow('mất kết nối');
      expect(mockRes.setHeader).not.toHaveBeenCalledWith(
        'Content-Disposition',
        expect.anything(),
      );
    });
  });

  // ── BUG-001 + BUG-002: DTO validation (class-validator) ───────────────────
  describe('CreatePetitionDto validation', () => {
    // 14/09/2026: form gộp "Loại đơn thư" vào "Loại thông tin"; `petitionType` là nhóm hạn máy chủ
    // tự suy (xem loai-thong-tin.rule.ts), nên KHÔNG còn bắt buộc gửi.
    it('petitionType không gửi → vẫn hợp lệ (máy chủ tự suy nhóm hạn)', async () => {
      const dto = plainToClass(CreatePetitionDto, {
        stt: 'DT-2026-00001',
        receivedDate: '2026-05-24',
        senderName: 'Nguyễn Văn A',
        loaiThongTin: 'Tố giác',
      });
      const errors = await validate(dto);
      expect(errors.find((e) => e.property === 'petitionType')).toBeUndefined();
    });

    it('petitionType gửi giá trị lạ → vẫn báo lỗi', async () => {
      const dto = plainToClass(CreatePetitionDto, {
        stt: 'DT-2026-00003',
        receivedDate: '2026-05-24',
        senderName: 'Nguyễn Văn C',
        petitionType: 'KHONG_CO_THAT',
      });
      const errors = await validate(dto);
      expect(errors.find((e) => e.property === 'petitionType')).toBeDefined();
    });

    it('BUG-001: passes validation when petitionType is a valid enum value', async () => {
      const dto = plainToClass(CreatePetitionDto, {
        stt: 'DT-2026-00002',
        receivedDate: '2026-05-24',
        senderName: 'Nguyễn Văn B',
        petitionType: 'TO_CAO',
      });
      const errors = await validate(dto);
      const ptError = errors.find((e) => e.property === 'petitionType');
      expect(ptError).toBeUndefined();
    });

    it('BUG-002: senderName with <script> tag is stripped by @Transform', () => {
      const dto = plainToClass(CreatePetitionDto, {
        stt: 'XSS-001',
        receivedDate: '2026-05-24',
        senderName: '<script>alert(1)</script>Test Name',
        petitionType: 'TO_CAO',
      });
      // @Transform(stripHtmlTags) must have been applied by plainToClass
      expect(dto.senderName).toBe('Test Name');
    });
  });

  // ── Nhóm V — suspectSearch + duplicateSearch ──────────────────────────────

  describe('suspectSearch()', () => {
    it('V-S1: returns structured results matching senderName', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([
        {
          ...mockPetition,
          id: 'pet-suspect-1',
          stt: 'DT-2025-00003',
          senderName: 'Nguyễn Văn A',
          senderIdNumber: '079088001234',
          toiDanhBanDau: 'Trộm cắp tài sản',
          receivedDate: new Date('2025-06-01'),
        },
      ]);

      const result = await service.suspectSearch('Nguyễn Văn A', null);

      expect(result).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'Nguyễn Văn A',
            idNumber: '079088001234',
            crimes: expect.any(Array),
            sources: expect.arrayContaining([
              expect.objectContaining({ type: 'petition', stt: 'DT-2025-00003' }),
            ]),
          }),
        ]),
      );
    });

    /**
     * `?q=%` từng khớp MỌI đơn (Prisma `contains` không thoát ký tự LIKE) và endpoint bỏ qua phạm
     * vi: cán bộ tổ nào cũng liệt kê được họ tên, số giấy tờ, tội danh của tổ khác (Codex 15/09).
     */
    it('V-S4: thoát ký tự LIKE và áp phạm vi dữ liệu', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);

      await service.suspectSearch('50%_', {
        teamIds: ['team-1'],
        userIds: ['u1'],
        writableTeamIds: ['team-1'],
        writableUserIds: ['u1'],
      });

      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(where.OR[0].senderName.contains).toBe('50\\%\\_');
      expect(where.OR[1].senderIdNumber.contains).toBe('50\\%\\_');
      expect(JSON.stringify(where.AND)).toContain('team-1');
    });

    it('V-S2: returns empty array for blank query', async () => {
      const result = await service.suspectSearch('', null);
      expect(result).toEqual([]);
      expect(mockPrisma.petition.findMany).not.toHaveBeenCalled();
    });

    it('V-S3: groups multiple petitions from same person into one result', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([
        {
          ...mockPetition,
          id: 'pet-1',
          stt: 'DT-2025-00001',
          senderName: 'Trần Thị B',
          senderIdNumber: '079088005678',
          toiDanhBanDau: 'Lừa đảo',
        },
        {
          ...mockPetition,
          id: 'pet-2',
          stt: 'DT-2026-00001',
          senderName: 'Trần Thị B',
          senderIdNumber: '079088005678',
          toiDanhBanDau: 'Chiếm đoạt tài sản',
        },
      ]);

      const result = await service.suspectSearch('Trần Thị B', null);

      expect(result).toHaveLength(1);
      expect(result[0].sources).toHaveLength(2);
      expect(result[0].crimes).toContain('Lừa đảo');
      expect(result[0].crimes).toContain('Chiếm đoạt tài sản');
    });
  });

  describe('duplicateSearch()', () => {
    it('V-D1: returns petitions matching query text in senderName', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([
        {
          ...mockPetition,
          id: 'pet-dup-1',
          stt: 'DT-2025-00099',
          senderName: 'Lê Văn C',
          receivedDate: new Date('2025-01-15'),
          summary: 'Đơn tố giác về đất đai',
        },
      ]);

      const result = await service.duplicateSearch('Lê Văn C', undefined, null);

      expect(result).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: 'pet-dup-1',
            stt: 'DT-2025-00099',
            senderName: 'Lê Văn C',
          }),
        ]),
      );
    });

    it('V-D2: excludes the petition with excludeId', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);

      await service.duplicateSearch('Lê Văn C', 'pet-current', null);

      const call = mockPrisma.petition.findMany.mock.calls[0][0];
      expect(JSON.stringify(call.where)).toContain('pet-current');
    });

    /** Rà trùng chỉ trên hồ sơ trong phạm vi dữ liệu của cán bộ — như mọi đường đọc Đơn thư. */
    it('V-D5: áp phạm vi dữ liệu khi có scope', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);

      await service.duplicateSearch('Lê Văn C', undefined, {
        teamIds: ['team-1'],
        userIds: ['u1'],
        writableTeamIds: ['team-1'],
        writableUserIds: ['u1'],
      });

      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(JSON.stringify(where.AND)).toContain('team-1');
      expect(where.OR).toHaveLength(3);
    });

    it('V-D3: returns empty array for blank query', async () => {
      const result = await service.duplicateSearch('', undefined, null);
      expect(result).toEqual([]);
      expect(mockPrisma.petition.findMany).not.toHaveBeenCalled();
    });

    /**
     * Rà trùng GIỮ ĐÚNG ba cột cũ (người gửi, STT, tóm tắt). Endpoint này chưa lọc phạm vi dữ liệu;
     * đưa nó qua thẻ "tất cả các cột" từng mở rộng thứ dò được sang nội dung đơn và đối tượng bị
     * tố của tổ khác. Chỉ thêm thoát `%`/`_` (Prisma không tự thoát).
     */
    it('V-D4: chỉ ba cột cũ, thoát ký tự LIKE', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);

      await service.duplicateSearch('Lê 50%_', 'pet-current', null);

      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      const chua = { contains: 'Lê 50\\%\\_', mode: 'insensitive' };
      expect(where.OR).toEqual([
        { senderName: chua },
        { stt: chua },
        { summary: chua },
      ]);
      expect(where.AND).toBeUndefined();
      expect(where.id).toEqual({ not: 'pet-current' });
    });
  });

  /**
   * Hồ sơ đã xoá và bộ chọn đơn khi tạo Vụ án tìm bằng CÙNG helper với danh sách chính — OR chép
   * tay ở các đường này đã trôi khỏi danh sách (không bỏ dấu, tìm ít cột hơn).
   */
  describe('đường đọc phụ dùng thẻ tìm kiếm', () => {
    const dkTatCa = (b: string) => ({
      OR: [
        { timKiemBd: { contains: b } },
        expect.objectContaining({ timKiemBd: null }),
        /*
          Nhánh THỨ BA từ 21/09/2026: tên người nhập. Máy giả ở đây không trả được danh sách cán
          bộ nên tiền giải id thất bại và nhánh rơi về quan hệ — đúng thiết kế "chậm mà đúng,
          không bao giờ im lặng bỏ nhánh người".
        */
        expect.objectContaining({ enteredBy: expect.anything() }),
        // Fourth branch (03/11/2026): the initial crime name, via `tatCaGomQuanHe: ['toiDanhChinh']`.
        expect.objectContaining({ crimeChinh: expect.anything() }),
      ],
    });

    it('listDeleted: search → thẻ "*" trong AND, vẫn chỉ hồ sơ đã xoá', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.listDeleted({ search: 'Tố giác' });

      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(where.deletedAt).toEqual({ not: null });
      expect(where.OR).toBeUndefined();
      expect(where.AND).toContainEqual(dkTatCa('to giac'));
    });

    it('listDeleted: không search → không thêm điều kiện', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.listDeleted({});

      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(where).toEqual({ deletedAt: { not: null } });
    });

    // M6: màn Khôi phục gửi thẻ theo cột (khai Đơn thư), không chỉ ô chữ.
    it('listDeleted: thẻ `tk` → cột bóng riêng của Đơn thư, vẫn chỉ hồ sơ đã xoá', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);
      mockPrisma.petition.count.mockResolvedValue(0);

      await service.listDeleted({ tk: ['nguoiGui~tran binh'] });

      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(where.deletedAt).toEqual({ not: null });
      expect(JSON.stringify(where.AND)).toContain('"senderNameBd"');
    });

    it('listDeleted: thẻ khoá lạ → 400', async () => {
      await expect(service.listDeleted({ tk: ['khongCo~x'] })).rejects.toThrow(
        /không tìm kiếm được/,
      );
    });

    it('listLinkable: search → thẻ "*" trong AND, giữ điều kiện phạm vi', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);

      await service.listLinkable(
        { search: '26-11171' },
        {
          teamIds: ['team-1'],
          userIds: ['u1'],
          writableTeamIds: ['team-1'],
          writableUserIds: ['u1'],
        },
      );

      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(where.linkedCaseId).toBeNull();
      expect(where.OR).toBeUndefined();
      expect(where.AND).toContainEqual(dkTatCa('26-11171'));
      expect(JSON.stringify(where.AND)).toContain('team-1');
    });

    it('listLinkable: không search, có phạm vi → phạm vi vẫn áp', async () => {
      mockPrisma.petition.findMany.mockResolvedValue([]);

      await service.listLinkable(
        {},
        {
          teamIds: ['team-1'],
          userIds: ['u1'],
          writableTeamIds: ['team-1'],
          writableUserIds: ['u1'],
        },
      );

      const where = mockPrisma.petition.findMany.mock.calls[0][0].where;
      expect(JSON.stringify(where)).toContain('team-1');
    });
  });

  // ── Nhóm I — Auto-assign leader + PetitionAssignment multi-officer ──────────
  describe('assignPetition — Nhóm I auto-assign to leader', () => {
    const mockTeam = { id: 'team-001', name: 'Tổ 1', isActive: true };
    const existingPetition = { ...mockPetition, assignedTeamId: null, assignedToId: null };

    beforeEach(() => jest.clearAllMocks());

    it('I-A1: auto-assigns to team leader when assignedToId not provided', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(existingPetition);
      mockPrisma.team.findFirst.mockResolvedValue(mockTeam);
      mockPrisma.userTeam.findMany.mockResolvedValue([
        { userId: 'user-leader', teamId: 'team-001', isLeader: true },
      ]);
      mockPrisma.petition.update.mockResolvedValue({
        ...existingPetition,
        assignedTeamId: 'team-001',
        assignedToId: 'user-leader',
      });

      const result = await service.assignPetition(
        'petition-001',
        { assignedTeamId: 'team-001' },
        'dispatcher-001',
      );

      expect(result.success).toBe(true);
      expect(mockPrisma.petition.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ assignedToId: 'user-leader' }),
        }),
      );
    });

    it('I-A2: assigns with null assignedToId when no leader found (fail-open)', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(existingPetition);
      mockPrisma.team.findFirst.mockResolvedValue(mockTeam);
      mockPrisma.userTeam.findMany.mockResolvedValue([
        { userId: 'user-regular', teamId: 'team-001', isLeader: false },
      ]);
      mockPrisma.petition.update.mockResolvedValue({
        ...existingPetition,
        assignedTeamId: 'team-001',
        assignedToId: null,
      });

      const result = await service.assignPetition(
        'petition-001',
        { assignedTeamId: 'team-001' },
        'dispatcher-001',
      );

      expect(result.success).toBe(true);
      expect(mockPrisma.petition.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ assignedToId: null }),
        }),
      );
    });

    it('I-A3: explicit assignedToId overrides leader auto-detection', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(existingPetition);
      mockPrisma.team.findFirst.mockResolvedValue(mockTeam);
      mockPrisma.userTeam.findFirst.mockResolvedValue({ userId: 'user-explicit', teamId: 'team-001' });
      mockPrisma.petition.update.mockResolvedValue({
        ...existingPetition,
        assignedTeamId: 'team-001',
        assignedToId: 'user-explicit',
      });

      await service.assignPetition(
        'petition-001',
        { assignedTeamId: 'team-001', assignedToId: 'user-explicit' },
        'dispatcher-001',
      );

      expect(mockPrisma.userTeam.findMany).not.toHaveBeenCalled();
      expect(mockPrisma.petition.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ assignedToId: 'user-explicit' }),
        }),
      );
    });
  });

  describe('PetitionAssignment CRUD — Nhóm I', () => {
    const mockPetitionForAssign = { ...mockPetition, id: 'petition-001', deletedAt: null };

    beforeEach(() => jest.clearAllMocks());

    it('I-B1: addAssignment creates PetitionAssignment record', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetitionForAssign);
      mockPrisma.petitionAssignment.findUnique.mockResolvedValue(null);
      mockPrisma.userTeam.findFirst.mockResolvedValue({ userId: 'user-001', teamId: 'team-001' });
      mockPrisma.petitionAssignment.create.mockResolvedValue({
        id: 'pa-001',
        petitionId: 'petition-001',
        userId: 'user-001',
        role: 'SUPPORT',
        assignedById: 'dispatcher-001',
        assignedAt: new Date(),
      });

      const result = await service.addAssignment('petition-001', 'user-001', 'SUPPORT', 'dispatcher-001');
      expect(result).toHaveProperty('id', 'pa-001');
      expect(mockPrisma.petitionAssignment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ petitionId: 'petition-001', userId: 'user-001', role: 'SUPPORT' }),
        }),
      );
    });

    it('I-B2: addAssignment throws ConflictException if already assigned', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetitionForAssign);
      mockPrisma.petitionAssignment.findUnique.mockResolvedValue({ id: 'existing-pa' });

      await expect(
        service.addAssignment('petition-001', 'user-001', 'SUPPORT', 'dispatcher-001'),
      ).rejects.toThrow(ConflictException);
    });

    it('I-B3: removeAssignment deletes PetitionAssignment', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetitionForAssign);
      mockPrisma.petitionAssignment.findUnique.mockResolvedValue({ id: 'pa-001' });
      mockPrisma.petitionAssignment.delete.mockResolvedValue({ id: 'pa-001' });

      const result = await service.removeAssignment('petition-001', 'user-001', 'dispatcher-001');
      expect(result.success).toBe(true);
    });

    it('I-B4: removeAssignment throws NotFoundException if not assigned', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetitionForAssign);
      mockPrisma.petitionAssignment.findUnique.mockResolvedValue(null);

      await expect(
        service.removeAssignment('petition-001', 'user-999', 'dispatcher-001'),
      ).rejects.toThrow(NotFoundException);
    });

    it('I-B5: listAssignments returns all assignments for petition', async () => {
      mockPrisma.petition.findFirst.mockResolvedValue(mockPetitionForAssign);
      mockPrisma.petitionAssignment.findMany.mockResolvedValue([
        { id: 'pa-001', petitionId: 'petition-001', userId: 'user-001', role: 'LEAD', user: { firstName: 'A', lastName: 'B' } },
      ]);

      const result = await service.listAssignments('petition-001', null);
      expect(result).toHaveLength(1);
      expect(result[0]).toHaveProperty('role', 'LEAD');
    });
  });
});

/**
 * Phân công cán bộ cho đơn thư (thêm/bớt/xem) — trước 19/09/2026 KHÔNG kiểm phạm vi: ai có quyền `edit Petition`
 * cũng thêm/bớt người được giao trên MỌI đơn thư (biết id là đủ). Quyết định anh 19/09/2026: phân công ngoài phạm
 * vi chỉ dành cho điều phối viên; người khác chỉ trong phạm vi GHI; xem danh sách theo phạm vi ĐỌC.
 */
describe('PetitionsService — phạm vi phân công đơn thư', () => {
  let service: PetitionsService;
  const DON_NGOAI = {
    ...mockPetition,
    enteredById: 'u-khac',
    assignedTeamId: 't-khac',
  };
  const THUONG: DataScope = {
    userIds: ['u1'],
    teamIds: ['t1'],
    writableTeamIds: ['t1'],
    writableUserIds: ['u1'],
  };
  const DIEU_PHOI: DataScope = { ...THUONG, canDispatch: true };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [{ provide: CaseChildAccessService, useValue: ordinaryChildFixture(mockPrisma) },{ provide: CaseEvidenceGovernanceService, useValue: { assertDocumentCanChangeParent: jest.fn().mockResolvedValue(undefined) } },{ provide: CaseSourceCreationService, useValue: ordinarySourceFixture(mockPrisma) },
        PetitionsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
        { provide: SettingsService, useValue: mockSettings },
        { provide: DeadlineRulesService, useValue: mockDeadlineRules },
        { provide: DocumentNumbersService, useValue: mockDocNums },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
      ],
    }).compile();
    service = module.get<PetitionsService>(PetitionsService);
    jest.clearAllMocks();
    mockPrisma.petition.findFirst.mockResolvedValue(DON_NGOAI);
    mockPrisma.petitionAssignment.findUnique.mockResolvedValue(null);
    mockPrisma.petitionAssignment.create.mockResolvedValue({ id: 'pa1' });
  });

  it('người thường thêm cán bộ vào đơn NGOÀI phạm vi → 403, không ghi', async () => {
    await expect(
      service.addAssignment('petition-001', 'u9', 'SUPPORT', 'u1', THUONG),
    ).rejects.toThrow(ForbiddenException);
    expect(mockPrisma.petitionAssignment.create).not.toHaveBeenCalled();
  });

  it('điều phối viên thêm cán bộ vào đơn ngoài phạm vi → được (phân công)', async () => {
    await service.addAssignment(
      'petition-001',
      'u9',
      'SUPPORT',
      'u1',
      DIEU_PHOI,
    );
    expect(mockPrisma.petitionAssignment.create).toHaveBeenCalled();
  });

  it('người thường bỏ cán bộ khỏi đơn ngoài phạm vi → 403, không xoá', async () => {
    mockPrisma.petitionAssignment.findUnique.mockResolvedValue({ id: 'pa1' });
    await expect(
      service.removeAssignment('petition-001', 'u9', 'u1', THUONG),
    ).rejects.toThrow(ForbiddenException);
    expect(mockPrisma.petitionAssignment.delete).not.toHaveBeenCalled();
  });

  it('xem danh sách phân công của đơn ngoài phạm vi ĐỌC → 403', async () => {
    await expect(
      service.listAssignments('petition-001', THUONG),
    ).rejects.toThrow(ForbiddenException);
  });
});

describe('PetitionsService.listAssignments — điều phối viên', () => {
  it('đơn ngoài phạm vi: điều phối viên XEM được danh sách phân công', async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [{ provide: CaseChildAccessService, useValue: ordinaryChildFixture(mockPrisma) },{ provide: CaseEvidenceGovernanceService, useValue: { assertDocumentCanChangeParent: jest.fn().mockResolvedValue(undefined) } },{ provide: CaseSourceCreationService, useValue: ordinarySourceFixture(mockPrisma) },
        PetitionsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
        { provide: SettingsService, useValue: mockSettings },
        { provide: DeadlineRulesService, useValue: mockDeadlineRules },
        { provide: DocumentNumbersService, useValue: mockDocNums },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
      ],
    }).compile();
    const service = module.get<PetitionsService>(PetitionsService);
    jest.clearAllMocks();
    mockPrisma.petition.findFirst.mockResolvedValue({
      ...mockPetition,
      enteredById: 'u-khac',
      assignedTeamId: 't-khac',
    });
    mockPrisma.petitionAssignment.findMany.mockResolvedValue([]);
    await expect(
      service.listAssignments('petition-001', {
        userIds: ['u1'],
        teamIds: ['t1'],
        writableTeamIds: ['t1'],
        writableUserIds: ['u1'],
        canDispatch: true,
      }),
    ).resolves.toBeDefined();
  });
});

/**
 * BUG-010 (tồn đọng PR #220, 19/09/2026): chuyển đơn thư thành vụ án tạo vụ án KHÔNG có mã — cột `caseCode` không có
 * mặc định, còn đường tạo vụ án thường cấp mã qua bộ đếm CASE. Vụ án không mã chìm cuối danh sách, rơi khỏi tìm theo mã.
 */
describe('PetitionsService.convertToCase — cấp mã vụ án', () => {
  // Vụ án sinh từ chuyển/khởi tố cũng phải báo "vừa được tạo" như đường tạo thường (rà mã 19/09/2026).
  const phatSuKien = { emit: jest.fn() };

  it('cấp mã qua bộ đếm CASE trong CÙNG giao dịch và gắn nhật ký số với vụ án mới, phát case.created', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [{ provide: CaseChildAccessService, useValue: ordinaryChildFixture(mockPrisma) },{ provide: CaseEvidenceGovernanceService, useValue: { assertDocumentCanChangeParent: jest.fn().mockResolvedValue(undefined) } },{ provide: CaseSourceCreationService, useValue: ordinarySourceFixture(mockPrisma) },
        PetitionsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
        { provide: SettingsService, useValue: mockSettings },
        { provide: DeadlineRulesService, useValue: mockDeadlineRules },
        { provide: DocumentNumbersService, useValue: mockDocNums },
        { provide: EventEmitter2, useValue: phatSuKien },
      ],
    }).compile();
    const service = moduleRef.get(PetitionsService);
    jest.clearAllMocks();
    mockPrisma.petition.findFirst.mockResolvedValue(mockPetition);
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
      petition: { update: jest.fn().mockResolvedValue({}) },
      document: {findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      documentNumberLog: { update: jest.fn().mockResolvedValue({}) },
    };
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(tx));

    setSourceFixtureScope(mockPrisma, null);
await service.convertToCase(
      'petition-001',
      {
        caseName: 'VA',
        crime: 'X',
        jurisdiction: 'Y',
        expectedUpdatedAt: '2026-05-22T10:00:00.000Z',
      },
      'user-001',
    );

    expect(mockDocNums.commitWithTx).toHaveBeenCalledWith(
      'CASE',
      { userId: 'user-001' },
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
