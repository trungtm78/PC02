import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { CapDoToiPham } from '@prisma/client';
import { CrimesService } from './crimes.service';
import { CRIME_DEFAULT_SEVERITY_CHANGED } from './crimes.constants';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const mockPrisma = {
  crime: {
    findMany: jest.fn(),
    count: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  $transaction: jest.fn(),
};
const mockAudit = { log: jest.fn() };
const ACTOR = { id: 'admin-1', ipAddress: '10.0.0.1', userAgent: 'jest' };

/** The arguments of the first list query the service sent. */
function firstQuery(): { where: Record<string, unknown>; orderBy?: unknown } {
  const [query] = mockPrisma.crime.findMany.mock.calls[0] as [
    { where: Record<string, unknown>; orderBy?: unknown },
  ];
  return query;
}

describe('CrimesService', () => {
  let service: CrimesService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CrimesService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
      ],
    }).compile();
    service = module.get<CrimesService>(CrimesService);
    jest.clearAllMocks();
    mockPrisma.crime.findMany.mockResolvedValue([]);
    mockPrisma.crime.count.mockResolvedValue(0);
    mockPrisma.$transaction.mockImplementation(
      (work: (tx: unknown) => unknown) => work(mockPrisma),
    );
  });

  describe('findAll', () => {
    it('mặc định chỉ trả tội danh PC02 + isActive', async () => {
      await service.findAll({});
      const where = firstQuery().where;
      expect(where.pc02Relevant).toBe(true);
      expect(where.isActive).toBe(true);
    });

    it('pc02Only=false → KHÔNG lọc pc02Relevant', async () => {
      await service.findAll({ pc02Only: false });
      const where = firstQuery().where;
      expect(where.pc02Relevant).toBeUndefined();
    });

    it('khi search → BỎ lọc pc02 (tìm trên toàn bộ) + OR code/name', async () => {
      await service.findAll({ search: 'giết' });
      const where = firstQuery().where;
      expect(where.pc02Relevant).toBeUndefined();
      expect(where.OR).toEqual([
        { code: { contains: 'giết', mode: 'insensitive' } },
        { name: { contains: 'giết', mode: 'insensitive' } },
      ]);
    });

    it('lọc theo chapter khi truyền', async () => {
      await service.findAll({ chapter: 'XIV', pc02Only: false });
      const where = firstQuery().where;
      expect(where.chapter).toBe('XIV');
    });

    it('sắp theo order asc và trả shape {data,total,limit,offset}', async () => {
      mockPrisma.crime.findMany.mockResolvedValue([
        { code: 'D123', name: 'Tội giết người', defaultSeverity: null },
      ]);
      mockPrisma.crime.count.mockResolvedValue(1);
      const res = await service.findAll({ limit: 10, offset: 0 });
      expect(firstQuery().orderBy).toEqual({
        order: 'asc',
      });
      expect(res).toEqual({
        data: [
          {
            code: 'D123',
            name: 'Tội giết người',
            defaultSeverity: null,
            abbreviation: 'Giết người',
          },
        ],
        total: 1,
        limit: 10,
        offset: 0,
      });
    });

    it('carries the default gravity and the abbreviated name of every article (AC-14)', async () => {
      mockPrisma.crime.findMany.mockResolvedValue([
        {
          id: 'c1',
          name: 'Tội trộm cắp tài sản',
          defaultSeverity: CapDoToiPham.NGHIEM_TRONG,
        },
        {
          id: 'c2',
          name: 'Tội lừa đảo chiếm đoạt tài sản',
          defaultSeverity: null,
        },
      ]);
      const res = await service.findAll({});
      expect(res.data.map((c) => [c.abbreviation, c.defaultSeverity])).toEqual([
        ['Trộm cắp tài sản', CapDoToiPham.NGHIEM_TRONG],
        ['Lừa đảo chiếm đoạt tài sản', null],
      ]);
    });
  });

  describe('findOne', () => {
    it('trả crime khi tìm thấy theo id', async () => {
      const crime = {
        id: 'c1',
        code: 'D168',
        name: 'Tội buôn bán ma túy',
        defaultSeverity: null,
      };
      mockPrisma.crime.findUnique.mockResolvedValue(crime);
      await expect(service.findOne('c1')).resolves.toEqual({
        ...crime,
        abbreviation: 'Buôn bán ma túy',
      });
    });

    it('throw NotFoundException khi không tìm thấy id', async () => {
      mockPrisma.crime.findUnique.mockResolvedValue(null);
      await expect(service.findOne('not-exist')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
  describe('updateDefaultSeverity', () => {
    const before = {
      id: 'c1',
      code: 'D173',
      name: 'Tội trộm cắp tài sản',
      defaultSeverity: null,
    };

    it('sets the default gravity, in one transaction with its audit line (no case data in the metadata)', async () => {
      mockPrisma.crime.findUnique.mockResolvedValue(before);
      mockPrisma.crime.update.mockResolvedValue({
        ...before,
        defaultSeverity: CapDoToiPham.NGHIEM_TRONG,
      });

      const res = await service.updateDefaultSeverity(
        'c1',
        CapDoToiPham.NGHIEM_TRONG,
        ACTOR,
      );

      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockPrisma.crime.update).toHaveBeenCalledWith({
        where: { id: 'c1' },
        data: { defaultSeverity: CapDoToiPham.NGHIEM_TRONG },
      });
      expect(mockAudit.log).toHaveBeenCalledWith(
        {
          userId: 'admin-1',
          action: CRIME_DEFAULT_SEVERITY_CHANGED,
          subject: 'Crime',
          subjectId: 'c1',
          metadata: { code: 'D173', from: null, to: CapDoToiPham.NGHIEM_TRONG },
          ipAddress: '10.0.0.1',
          userAgent: 'jest',
        },
        mockPrisma,
      );
      expect(res).toMatchObject({
        id: 'c1',
        defaultSeverity: CapDoToiPham.NGHIEM_TRONG,
        abbreviation: 'Trộm cắp tài sản',
      });
    });

    it('clears the default gravity with null: the way back of setting it', async () => {
      mockPrisma.crime.findUnique.mockResolvedValue({
        ...before,
        defaultSeverity: CapDoToiPham.RAT_NGHIEM_TRONG,
      });
      mockPrisma.crime.update.mockResolvedValue(before);

      const res = await service.updateDefaultSeverity('c1', null, ACTOR);

      expect(mockPrisma.crime.update).toHaveBeenCalledWith({
        where: { id: 'c1' },
        data: { defaultSeverity: null },
      });
      const [line] = mockAudit.log.mock.calls[0] as [{ metadata: unknown }];
      expect(line.metadata).toEqual({
        code: 'D173',
        from: CapDoToiPham.RAT_NGHIEM_TRONG,
        to: null,
      });
      expect(res.defaultSeverity).toBeNull();
    });

    it('changes only the crime row: no register entry and no incident is rewritten', async () => {
      mockPrisma.crime.findUnique.mockResolvedValue(before);
      mockPrisma.crime.update.mockResolvedValue({
        ...before,
        defaultSeverity: CapDoToiPham.NGHIEM_TRONG,
      });
      await service.updateDefaultSeverity(
        'c1',
        CapDoToiPham.NGHIEM_TRONG,
        ACTOR,
      );
      expect(Object.keys(mockPrisma).sort()).toEqual(['$transaction', 'crime']);
      expect(mockPrisma.crime.update).toHaveBeenCalledTimes(1);
    });

    it('writes nothing and no audit line when the value does not change', async () => {
      mockPrisma.crime.findUnique.mockResolvedValue({
        ...before,
        defaultSeverity: CapDoToiPham.NGHIEM_TRONG,
      });
      const res = await service.updateDefaultSeverity(
        'c1',
        CapDoToiPham.NGHIEM_TRONG,
        ACTOR,
      );
      expect(mockPrisma.crime.update).not.toHaveBeenCalled();
      expect(mockAudit.log).not.toHaveBeenCalled();
      expect(res.defaultSeverity).toBe(CapDoToiPham.NGHIEM_TRONG);
    });

    it('throws NotFoundException for an unknown article and writes nothing', async () => {
      mockPrisma.crime.findUnique.mockResolvedValue(null);
      await expect(
        service.updateDefaultSeverity('nope', CapDoToiPham.NGHIEM_TRONG, ACTOR),
      ).rejects.toThrow(NotFoundException);
      expect(mockPrisma.crime.update).not.toHaveBeenCalled();
      expect(mockAudit.log).not.toHaveBeenCalled();
    });
  });
});
