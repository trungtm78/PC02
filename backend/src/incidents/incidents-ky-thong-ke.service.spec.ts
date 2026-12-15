import { CaseChildAccessService } from '../case-child-access/case-child-access.service';
import { StayRegisterService } from '../stay-register/stay-register.service';
import { ordinaryChildFixture } from '../case-child-access/test-child-access-fixture';
import { CaseSourceCreationService } from '../case-child-access/case-source-creation.service';
import { ordinarySourceFixture } from '../case-child-access/test-source-creation-fixture';
import { Test, TestingModule } from '@nestjs/testing';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { IncidentsService } from './incidents.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { DocumentNumbersService } from '../document-numbers/document-numbers.service';

const mockPrisma = {
  incident: {
    groupBy: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
  },
  $transaction: jest.fn((args: unknown[]) => Promise.all(args)),
};

/**
 * KỲ THỐNG KÊ ÁP CHO CẢ THỐNG KÊ LẪN DANH SÁCH — anh chốt 25/08/2026.
 *
 * Điều kiện ngày mà hai đường đi dựng ra phải GIỐNG HỆT nhau. Lệch một chút là thẻ nói một
 * con số còn danh sách ngay dưới nói con số khác, và không ai biết bên nào đúng. Ca kiểm so
 * chính điều kiện `where` của hai lời gọi, không so hai con số — hai con số có thể tình cờ
 * bằng nhau trên dữ liệu mẫu.
 */
/** The condition of the first query a mocked delegate was asked. */
const firstWhere = (query: jest.Mock): Record<string, unknown> =>
  (query.mock.calls[0] as [{ where: Record<string, unknown> }])[0].where;

describe('IncidentsService — kỳ thống kê áp giống nhau cho thống kê và danh sách', () => {
  it('cùng một kỳ thì điều kiện ngày của getStats và getList trùng khít', async () => {
    const ky = {
      ky: 'THANG_HIEN_TAI',
      truong: 'NGAY_TIEP_NHAN',
      tuNgay: '2026-08-01',
      denNgay: '2026-08-31',
    };
    const settings = {
      getValue: jest.fn(),
      getKyThongKe: jest.fn().mockResolvedValue(ky),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        {
          provide: CaseChildAccessService,
          useValue: ordinaryChildFixture(mockPrisma) as unknown,
        },
        {
          provide: CaseSourceCreationService,
          useValue: ordinarySourceFixture(mockPrisma),
        },
        IncidentsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: { log: jest.fn() } },
        { provide: SettingsService, useValue: settings },
        {
          provide: DeadlineRulesService,
          useValue: { getActiveByKey: jest.fn().mockResolvedValue(null) },
        },
        {
          provide: DocumentNumbersService,
          useValue: { commitWithTx: jest.fn(), draft: jest.fn() },
        },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
        { provide: StayRegisterService, useValue: {} },
      ],
    }).compile();
    const svc = module.get<IncidentsService>(IncidentsService);

    jest.clearAllMocks();
    mockPrisma.incident.groupBy.mockResolvedValue([]);
    mockPrisma.incident.findMany.mockResolvedValue([]);
    mockPrisma.incident.count.mockResolvedValue(0);

    await svc.getStats({});
    const whereStats = firstWhere(mockPrisma.incident.groupBy);

    await svc.getList({});
    const whereList = firstWhere(mockPrisma.incident.findMany);

    expect(whereStats.ngayDeXuat).toBeDefined();
    expect(whereList.ngayDeXuat).toEqual(whereStats.ngayDeXuat);
  });

  /**
   * KẾT QUẢ THỐNG KÊ PHẢI TRẢ KÈM KỲ ĐÃ ÁP.
   *
   * Nhãn "Thống kê: Tháng 8/2026" trên thanh thẻ lấy từ đây — không phải giao diện tự đoán
   * từ cấu hình, vì hai thứ lệch nhau là nhãn nói dối về chính con số ngay bên cạnh.
   *
   * Ca kiểm này có vì em đã ĐỂ SÓT đúng ba dòng này khỏi lần gộp trước: giao diện đọc
   * `stats.ky`, máy chủ không trả, nhãn im lặng không hiện. Không có ca kiểm nào đỏ.
   */
  it('trả kèm kỳ đã áp để giao diện hiện nhãn đúng thứ máy chủ dùng', async () => {
    const ky = {
      ky: 'QUY_HIEN_TAI',
      truong: 'NGAY_TIEP_NHAN',
      tuNgay: '2026-07-01',
      denNgay: '2026-09-30',
    };
    const settings = {
      getValue: jest.fn(),
      getKyThongKe: jest.fn().mockResolvedValue(ky),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        {
          provide: CaseChildAccessService,
          useValue: ordinaryChildFixture(mockPrisma) as unknown,
        },
        {
          provide: CaseSourceCreationService,
          useValue: ordinarySourceFixture(mockPrisma),
        },
        IncidentsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: { log: jest.fn() } },
        { provide: SettingsService, useValue: settings },
        {
          provide: DeadlineRulesService,
          useValue: { getActiveByKey: jest.fn().mockResolvedValue(null) },
        },
        {
          provide: DocumentNumbersService,
          useValue: { commitWithTx: jest.fn(), draft: jest.fn() },
        },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
        { provide: StayRegisterService, useValue: {} },
      ],
    }).compile();
    const svc = module.get<IncidentsService>(IncidentsService);

    mockPrisma.incident.groupBy.mockResolvedValue([]);

    const ketQua = await svc.getStats({});

    expect(ketQua.ky).toEqual(ky);
  });
});
