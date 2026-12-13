import { CaseChildAccessService } from '../case-child-access/case-child-access.service';
import { StayRegisterService } from '../stay-register/stay-register.service';
import { ordinaryChildFixture } from '../case-child-access/test-child-access-fixture';
import { CaseSourceCreationService } from '../case-child-access/case-source-creation.service';
import {
  ordinarySourceFixture,
  setSourceFixtureScope,
} from '../case-child-access/test-source-creation-fixture';
import { PassThrough } from 'stream';
import * as ExcelJS from 'exceljs';
import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { IncidentsService } from './incidents.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { DocumentNumbersService } from '../document-numbers/document-numbers.service';
import { KHAI_COT_XUAT_VU_VIEC } from './xuat-danh-sach-vu-viec';

/**
 * Nút "Xuất Excel" trong khung Bộ lọc của màn Vụ việc: tệp chứa ĐÚNG các dòng đang lọc, theo thứ tự và
 * các cột đang hiện trên màn.
 */
const dong = (
  id: string,
  code: string,
  benVu: string,
  sttCu: string | null,
) => ({
  id,
  code,
  sttCu,
  ngayDeXuat: new Date('2026-09-10T00:00:00Z'),
  chuyenTuDonVi: 'Công an phường',
  benVu,
  description: 'Nội dung',
  donViGiaiQuyet: null,
  ketQuaXuLy: null,
  canBoNhap: {
    id: 'u1',
    firstName: 'Tuấn',
    lastName: 'Dương Trọng',
    username: 'tuan',
  },
  investigator: null,
  status: 'DANG_XAC_MINH',
  deadline: null,
  createdAt: new Date('2026-09-10T00:00:00Z'),
});

const mockPrisma = {
  incident: {
    count: jest.fn(),
    findMany: jest.fn(),
  },
  document: { count: jest.fn().mockResolvedValue(0) },
};
const audit = { log: jest.fn() };

function resGia() {
  const luong = new PassThrough();
  const phan: Buffer[] = [];
  luong.on('data', (c: Buffer) => phan.push(c));
  const res = Object.assign(luong, { setHeader: jest.fn() });
  const docSheet = async (index = 0) => {
    await new Promise((r) => setImmediate(r));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.concat(phan) as never);
    return wb.worksheets[index];
  };
  return { res, docSheet };
}

describe('IncidentsService.xuatDanhSach', () => {
  let service: IncidentsService;

  beforeEach(async () => {
    jest.clearAllMocks();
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
        { provide: AuditService, useValue: audit },
        {
          provide: SettingsService,
          useValue: {
            getValue: jest.fn().mockResolvedValue(null),
            getKyThongKe: jest.fn().mockResolvedValue({
              ky: 'TAT_CA',
              truong: 'NGAY_TIEP_NHAN',
              tuNgay: null,
              denNgay: null,
            }),
          },
        },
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
    service = module.get(IncidentsService);
  });

  it('khoá cột trùng khoá cột màn Vụ việc (trừ Thao tác), đúng thứ tự', () => {
    expect(KHAI_COT_XUAT_VU_VIEC.map((c) => c.key)).toEqual([
      'code',
      'ngayDeXuat',
      'chuyenTuDonVi',
      'name',
      'description',
      'donViGiaiQuyet',
      'ketQuaXuLy',
      'canBoNhap',
      'status',
      'investigator',
      'deadline',
      'createdAt',
      // Sáu cột ngày mở cho tìm kiếm 21/09/2026 — cột hiện được trên bảng phải xuất được.
      'ngayTiepNhanNguonTin',
      'ngayQDPhanCongNguonTin',
      'ngayGiaoDonViGiaiQuyet',
      'ngayVietDon',
      'ngayPhieuChuyen',
      'ngayCapCccd',
      // AC-26: offence date and gravity class.
      'ngayXayRa',
      'capDoToiPham',
    ]);
  });

  it('writes the gravity class as the label the list shows, and the offence date as a Vietnamese day (AC-26)', () => {
    const doc = (key: string, row: Record<string, unknown>) =>
      KHAI_COT_XUAT_VU_VIEC.find((c) => c.key === key)!.doc(row as never);
    expect(doc('capDoToiPham', { capDoToiPham: 'DAC_BIET_NGHIEM_TRONG' })).toBe(
      'Đặc biệt nghiêm trọng',
    );
    expect(doc('capDoToiPham', { capDoToiPham: null })).toBe('');
    expect(doc('ngayXayRa', { ngayXayRa: new Date('2018-03-08') })).toBe(
      '8/3/2018',
    );
    expect(doc('ngayXayRa', { ngayXayRa: null })).toBe('');
  });

  it('xuất đúng cột đang hiện, đúng thứ tự dòng, cùng điều kiện lọc với danh sách, ghi nhật ký', async () => {
    mockPrisma.incident.count.mockResolvedValue(2);
    mockPrisma.incident.findMany
      .mockResolvedValueOnce([{ id: 'b' }, { id: 'a' }])
      .mockResolvedValueOnce([
        dong('a', '2026-9706', 'Lê Nguyễn Yến Thanh', null),
        dong('b', '2026-11171', 'Kha Tử Thạnh', '208'),
      ]);
    const { res, docSheet } = resGia();
    await service.xuatDanhSach(
      { canBoNhapId: 'u1', cot: 'code,name,canBoNhap,status' } as never,
      null,
      res as never,
      { userId: 'actor' },
    );
    const sheet = await docSheet();
    expect(sheet.getRow(7).values).toEqual([
      undefined,
      'STT',
      'STT',
      'Tên cá nhân, cơ quan, tổ chức cung cấp, bị hại',
      'Người nhập',
      'Trạng thái',
    ]);
    expect((sheet.getRow(8).values as unknown[]).slice(1)).toEqual([
      1,
      '26-11171 (208)',
      'Kha Tử Thạnh',
      'Dương Trọng Tuấn',
      'Đang xác minh',
    ]);
    expect((sheet.getRow(9).values as unknown[]).slice(1)).toEqual([
      2,
      '26-9706',
      'Lê Nguyễn Yến Thanh',
      'Dương Trọng Tuấn',
      'Đang xác minh',
    ]);
    // Cùng điều kiện với danh sách (Cán bộ nhập có mặt ở cả đếm lẫn lấy id).
    const whereDem = (
      mockPrisma.incident.count.mock.calls[0] as [
        { where: Record<string, unknown> },
      ]
    )[0].where;
    expect(whereDem.canBoNhapId).toBe('u1');
    // Hồ sơ bị xoá mềm GIỮA lúc lấy id và lúc đọc dòng thì không được lọt vào tệp.
    const whereDong = (
      mockPrisma.incident.findMany.mock.calls[1] as [
        { where: Record<string, unknown> },
      ]
    )[0].where;
    expect(whereDong).toEqual({
      AND: [whereDem, { id: { in: ['b', 'a'] }, deletedAt: null }],
    });
    const whereId = (
      mockPrisma.incident.findMany.mock.calls[0] as [
        { where: Record<string, unknown> },
      ]
    )[0].where;
    expect(whereId).toEqual(whereDem);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'INCIDENT_EXPORTED',
        subject: 'Incident',
        metadata: expect.objectContaining({
          kind: 'danh-sach',
          soDong: 2,
        }) as unknown,
      }),
    );
  });

  it('cột lạ → 400, không đọc CSDL', async () => {
    const { res } = resGia();
    await expect(
      service.xuatDanhSach(
        { cot: 'code,matKhau' } as never,
        null,
        res as never,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(mockPrisma.incident.count).not.toHaveBeenCalled();
  });

  it('exports full fields and rechecks list scope during hydration', async () => {
    mockPrisma.incident.count.mockResolvedValue(1);
    mockPrisma.incident.findMany
      .mockResolvedValueOnce([{ id: 'incident-1' }])
      .mockResolvedValueOnce([
        {
          id: 'incident-1',
          name: 'Vụ việc mẫu',
          metadata: { ghiChu: 'Giữ nguyên' },
          legacyRaw: { maCu: 'OLD-1' },
          documents: [{ incidentId: 'incident-1', title: 'Biên bản' }],
        },
      ]);
    const { res, docSheet } = resGia();
    await service.xuatDayDu(
      { canBoNhapId: 'owner-1' } as never,
      null,
      res as never,
      { userId: 'actor' },
    );
    const sheet = await docSheet();
    const headers = sheet.getRow(7).values as unknown[];
    const row = sheet.getRow(8).values as unknown[];
    expect(row[headers.indexOf('Mã định danh')]).toBe('incident-1');
    expect(headers).not.toEqual(
      expect.arrayContaining(['metadata', 'legacyRaw', 'documents']),
    );
    expect((await docSheet(1)).name).toBe('Tài liệu');
    expect((await docSheet(1)).getRow(8).getCell(2).value).toBe('incident-1');
    const countWhere = (
      mockPrisma.incident.count.mock.calls[0] as unknown as [
        { where: Record<string, unknown> },
      ]
    )[0].where;
    expect(countWhere).toMatchObject({ canBoNhapId: 'owner-1' });
    const hydrate = (
      mockPrisma.incident.findMany.mock.calls[1] as unknown as [
        { where: { AND: unknown[] }; select: Record<string, boolean> },
      ]
    )[0];
    expect(hydrate.where.AND).toEqual([
      countWhere,
      { id: { in: ['incident-1'] }, deletedAt: null },
    ]);
    expect(hydrate.select).toMatchObject({
      metadata: true,
      documents: { where: { deletedAt: null } },
    });
    const auditCall = (
      audit.log.mock.calls[0] as unknown as [
        { action: string; metadata: { kind: string; soDong: number } },
      ]
    )[0];
    expect(auditCall.action).toBe('INCIDENT_EXPORTED');
    expect(auditCall.metadata).toMatchObject({ kind: 'day-du', soDong: 1 });
  });
});
