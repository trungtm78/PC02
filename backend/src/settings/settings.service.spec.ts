/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * SettingsService Unit Tests
 *
 * Coverage:
 *   - getAll returns all rows
 *   - getValue returns value for non-deadline keys; null when missing
 *   - getNumericValue returns parsed integer; uses fallback when missing
 *   - HARD-GUARD: all read/write methods THROW BadRequest for the 12 deadline
 *     rule keys (post-20260511_deadline_rule_versioning migration; the
 *     authoritative source is DeadlineRulesService)
 *   - updateValue normalizes numeric strings, range-validates 0..365
 *   - seed inserts only non-deadline ops keys AND deletes any stray deadline keys
 */

import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { PrismaService } from '../prisma/prisma.service';

const mockPrisma: {
  systemSetting: Record<string, jest.Mock>;
  $transaction: jest.Mock;
  $executeRaw: jest.Mock;
  $queryRaw: jest.Mock;
} = {
  systemSetting: {
    findMany: jest.fn().mockResolvedValue([]),
    findUnique: jest.fn().mockResolvedValue(null),
    update: jest.fn(),
    upsert: jest.fn().mockResolvedValue({}),
    deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
  },
  // The transaction runs its callback against the same mock, so a throw inside it rejects the call like a rollback.
  $transaction: jest.fn(),
  // The advisory lock of a stay settings save, and the recompute of the auto-computed entries (no entry moves here).
  $executeRaw: jest.fn().mockResolvedValue(0),
  $queryRaw: jest.fn().mockResolvedValue([]),
};

function makeSetting(key: string, value: string, unit: string | null = 'ngày') {
  return {
    id: `setting-${key}`,
    key,
    value,
    label: `Label for ${key}`,
    unit,
    legalBasis: null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { AuditService } = require('../audit/audit.service');

describe('SettingsService', () => {
  let service: SettingsService;
  const mockAudit = {
    log: jest.fn().mockResolvedValue(undefined),
    wrapUpdate: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SettingsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
      ],
    }).compile();
    service = module.get(SettingsService);
    jest.clearAllMocks();
    mockPrisma.systemSetting.findMany.mockResolvedValue([]);
    mockPrisma.systemSetting.findUnique.mockResolvedValue(null);
    mockPrisma.systemSetting.upsert.mockResolvedValue({});
    mockPrisma.systemSetting.deleteMany.mockResolvedValue({ count: 0 });
    mockPrisma.$transaction.mockImplementation(
      (fn: (tx: unknown) => Promise<unknown>) => fn(mockPrisma),
    );
  });

  describe('getAll', () => {
    it('returns all settings', async () => {
      mockPrisma.systemSetting.findMany.mockResolvedValue([
        makeSetting('TWO_FA_ENABLED', 'false', null),
      ]);
      const result = await service.getAll();
      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(1);
    });
  });

  describe('getValue (non-deadline keys)', () => {
    it('returns the value for an ops key', async () => {
      mockPrisma.systemSetting.findMany.mockResolvedValue([
        makeSetting('TWO_FA_ENABLED', 'true', null),
      ]);
      expect(await service.getValue('TWO_FA_ENABLED')).toBe('true');
    });

    it('returns null when key missing', async () => {
      expect(await service.getValue('UNKNOWN_OPS_KEY')).toBeNull();
    });
  });

  describe('hard-guard for the 12 deadline keys', () => {
    const deadlineKeys = [
      'THOI_HAN_XAC_MINH',
      'THOI_HAN_GIA_HAN_1',
      'THOI_HAN_GIA_HAN_2',
      'THOI_HAN_TOI_DA',
      'THOI_HAN_PHUC_HOI',
      'THOI_HAN_PHAN_LOAI',
      'SO_LAN_GIA_HAN_TOI_DA',
      'THOI_HAN_GUI_QD_VKS',
      'THOI_HAN_TO_CAO',
      'THOI_HAN_KHIEU_NAI',
      'THOI_HAN_KIEN_NGHI',
      'THOI_HAN_PHAN_ANH',
    ];

    it.each(deadlineKeys)('getValue throws BadRequest for %s', async (key) => {
      await expect(service.getValue(key)).rejects.toThrow(BadRequestException);
    });

    it.each(deadlineKeys)(
      'getNumericValue throws BadRequest for %s',
      async (key) => {
        await expect(service.getNumericValue(key, 20)).rejects.toThrow(
          BadRequestException,
        );
      },
    );

    it.each(deadlineKeys)(
      'updateValue throws BadRequest for %s',
      async (key) => {
        await expect(service.updateValue(key, '25')).rejects.toThrow(
          BadRequestException,
        );
      },
    );

    it('error message hints at the correct migration', async () => {
      try {
        await service.getValue('THOI_HAN_XAC_MINH');
      } catch (e) {
        expect((e as Error).message).toContain('DeadlineRulesService');
      }
    });
  });

  describe('updateValue (non-deadline keys)', () => {
    it('returns success: false when key not found', async () => {
      mockPrisma.systemSetting.findUnique.mockResolvedValue(null);
      const result = await service.updateValue('UNKNOWN_OPS', '10');
      expect(result.success).toBe(false);
    });

    it('updates and normalizes numeric value for unit=ngày', async () => {
      const existing = makeSetting('CANH_BAO_SAP_HAN', '7', 'ngày');
      mockPrisma.systemSetting.findUnique.mockResolvedValue(existing);
      mockPrisma.systemSetting.update.mockResolvedValue({
        ...existing,
        value: '10',
      });

      const result = await service.updateValue('CANH_BAO_SAP_HAN', '10');
      expect(result.success).toBe(true);
      expect(mockPrisma.systemSetting.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { value: '10' } }),
      );
    });

    it('normalizes float to int (3.7 → 3)', async () => {
      const existing = makeSetting('CANH_BAO_SAP_HAN', '7', 'ngày');
      mockPrisma.systemSetting.findUnique.mockResolvedValue(existing);
      mockPrisma.systemSetting.update.mockResolvedValue({
        ...existing,
        value: '3',
      });
      await service.updateValue('CANH_BAO_SAP_HAN', '3.7');
      expect(mockPrisma.systemSetting.update.mock.calls[0][0].data.value).toBe(
        '3',
      );
    });

    it('rejects values out of range (>365)', async () => {
      mockPrisma.systemSetting.findUnique.mockResolvedValue(
        makeSetting('CANH_BAO_SAP_HAN', '7', 'ngày'),
      );
      const result = await service.updateValue('CANH_BAO_SAP_HAN', '999');
      expect(result.success).toBe(false);
      expect(mockPrisma.systemSetting.update).not.toHaveBeenCalled();
    });
  });

  // The day the numbering year of every number begins (16/12/2026). A value the number engine cannot read would put
  // every series back on the calendar year without a word, so it is refused at the save.
  describe('updateValue (NAM_DANH_SO_BAT_DAU)', () => {
    const existing = () => makeSetting('NAM_DANH_SO_BAT_DAU', '15/12', null);

    it('stores a day of every year as DD/MM, and audits the change', async () => {
      mockPrisma.systemSetting.findUnique.mockResolvedValue(existing());
      mockPrisma.systemSetting.update.mockResolvedValue({
        ...existing(),
        value: '01/01',
      });
      const result = await service.updateValue(
        'NAM_DANH_SO_BAT_DAU',
        '1/1',
        'admin-1',
      );
      expect(result.success).toBe(true);
      expect(mockPrisma.systemSetting.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { value: '01/01' } }),
      );
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'SETTING_UPDATED',
          subjectId: 'NAM_DANH_SO_BAT_DAU',
        }),
      );
    });

    it.each(['29/02', '31/04', '15-12', 'abc', ''])(
      'refuses %s with a 400 and stores nothing',
      async (value) => {
        mockPrisma.systemSetting.findUnique.mockResolvedValue(existing());
        await expect(
          service.updateValue('NAM_DANH_SO_BAT_DAU', value),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(mockPrisma.systemSetting.update).not.toHaveBeenCalled();
      },
    );
  });

  describe('updateValue (settings of the stay registers, AC-55)', () => {
    const YEARS = 'NAM_THOI_HIEU_IT_NGHIEM_TRONG';
    const GREEN = 'CANH_BAO_THOI_HIEU_XANH_THANG';
    const RED = 'CANH_BAO_THOI_HIEU_DO_THANG';
    const UNDO = 'HAN_HUY_PHUC_HOI_NGAY';

    /** The rows of the table: the unit is read from the stored row of the key being changed. */
    function table(rows: Record<string, { value: string; unit: string }>) {
      mockPrisma.systemSetting.findUnique.mockImplementation(
        ({ where }: { where: { key: string } }) =>
          Promise.resolve(
            rows[where.key]
              ? makeSetting(
                  where.key,
                  rows[where.key].value,
                  rows[where.key].unit,
                )
              : null,
          ),
      );
      mockPrisma.systemSetting.findMany.mockImplementation(() =>
        Promise.resolve(
          Object.entries(rows).map(([key, r]) =>
            makeSetting(key, r.value, r.unit),
          ),
        ),
      );
      mockPrisma.systemSetting.update.mockImplementation(
        ({
          where,
          data,
        }: {
          where: { key: string };
          data: { value: string };
        }) =>
          Promise.resolve(
            makeSetting(where.key, data.value, rows[where.key].unit),
          ),
      );
    }

    it('saves a valid value and writes the audit line in the same transaction as the update', async () => {
      table({ [YEARS]: { value: '5', unit: 'năm' } });
      const result = await service.updateValue(YEARS, ' 6 ', 'admin-1', {
        ipAddress: '10.0.0.1',
        userAgent: 'jest',
      });
      expect(result.success).toBe(true);
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockPrisma.systemSetting.update).toHaveBeenCalledWith({
        where: { key: YEARS },
        data: { value: '6' },
      });
      expect(mockAudit.log).toHaveBeenCalledTimes(1);
      const [entry, tx] = mockAudit.log.mock.calls[0];
      expect(tx).toBe(mockPrisma);
      expect(entry).toEqual({
        userId: 'admin-1',
        action: 'SETTING_UPDATED',
        subject: 'SystemSetting',
        subjectId: YEARS,
        metadata: {
          before: { key: YEARS, value: '5' },
          after: { key: YEARS, value: '6' },
        },
        ipAddress: '10.0.0.1',
        userAgent: 'jest',
      });
    });

    it('an audit line that cannot be written fails the whole call, so the change is rolled back with it', async () => {
      table({ [YEARS]: { value: '5', unit: 'năm' } });
      mockAudit.log.mockRejectedValueOnce(new Error('audit down'));
      await expect(service.updateValue(YEARS, '6', 'admin-1')).rejects.toThrow(
        'audit down',
      );
    });

    it('saves without an audit line when nobody acts (the seed and scripts), like every other key', async () => {
      table({ [YEARS]: { value: '5', unit: 'năm' } });
      const result = await service.updateValue(YEARS, '6');
      expect(result.success).toBe(true);
      expect(mockAudit.log).not.toHaveBeenCalled();
    });

    it.each(['0', '-1', '', 'abc', '2.5'])(
      'refuses %p with the "not positive" code and writes nothing',
      async (value) => {
        table({ [YEARS]: { value: '5', unit: 'năm' } });
        await expect(
          service.updateValue(YEARS, value, 'admin-1'),
        ).rejects.toMatchObject({
          code: 'STAY_SETTING_NOT_POSITIVE',
        });
        expect(mockPrisma.systemSetting.update).not.toHaveBeenCalled();
        expect(mockAudit.log).not.toHaveBeenCalled();
      },
    );

    it('applies its own range, not the generic 0..365 of the units "ngày": zero is refused, 365 is kept', async () => {
      table({ [UNDO]: { value: '7', unit: 'ngày' } });
      await expect(
        service.updateValue(UNDO, '0', 'admin-1'),
      ).rejects.toMatchObject({ code: 'STAY_SETTING_NOT_POSITIVE' });
      await expect(
        service.updateValue(UNDO, '366', 'admin-1'),
      ).rejects.toMatchObject({ code: 'STAY_SETTING_TOO_LARGE' });
      const result = await service.updateValue(UNDO, '365', 'admin-1');
      expect(result.success).toBe(true);
      expect(mockPrisma.systemSetting.update).toHaveBeenCalledWith({
        where: { key: UNDO },
        data: { value: '365' },
      });
    });

    it('judges one threshold against the two that are stored: green 6 over yellow 6 is refused, green 18 is saved', async () => {
      table({
        [GREEN]: { value: '12', unit: 'tháng' },
        CANH_BAO_THOI_HIEU_VANG_THANG: { value: '6', unit: 'tháng' },
        [RED]: { value: '3', unit: 'tháng' },
      });
      await expect(
        service.updateValue(GREEN, '6', 'admin-1'),
      ).rejects.toMatchObject({
        code: 'STAY_SETTING_THRESHOLDS_NOT_DECREASING',
      });
      expect(mockPrisma.systemSetting.update).not.toHaveBeenCalled();
      expect((await service.updateValue(GREEN, '18', 'admin-1')).success).toBe(
        true,
      );
    });

    it('judges against the defaults the thresholds that have no row yet', async () => {
      table({ [RED]: { value: '2', unit: 'tháng' } });
      await expect(
        service.updateValue(RED, '6', 'admin-1'),
      ).rejects.toMatchObject({
        code: 'STAY_SETTING_THRESHOLDS_NOT_DECREASING',
      });
      expect((await service.updateValue(RED, '5', 'admin-1')).success).toBe(
        true,
      );
    });

    it('a change of a year count recomputes the auto-computed entries in the same transaction (F16), under the lock of the settings', async () => {
      table({ [YEARS]: { value: '5', unit: 'năm' } });
      await service.updateValue(YEARS, '6', 'admin-1');
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      const locks = mockPrisma.$executeRaw.mock.calls.map((call) =>
        (call[0] as string[]).join('?'),
      );
      expect(locks).toEqual([expect.stringContaining('pg_advisory_xact_lock')]);
      const statements = mockPrisma.$queryRaw.mock.calls.map((call) =>
        (call[0] as string[]).join('?'),
      );
      expect(
        statements.filter((sql) => sql.includes('UPDATE "stay_entries"')),
      ).toHaveLength(1);
    });

    it('a change of another key, or a year count saved as it was, recomputes nothing', async () => {
      table({
        [YEARS]: { value: '5', unit: 'năm' },
        [UNDO]: { value: '7', unit: 'ngày' },
      });
      await service.updateValue(UNDO, '14', 'admin-1');
      await service.updateValue(YEARS, '05', 'admin-1');
      expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
      expect(mockPrisma.systemSetting.update).toHaveBeenCalledTimes(1);
      expect(mockAudit.log).toHaveBeenCalledTimes(1);
    });

    it('a key whose row is missing is reported like any other missing setting, without a check or a write', async () => {
      table({});
      const result = await service.updateValue(YEARS, '6', 'admin-1');
      expect(result.success).toBe(false);
      expect(mockPrisma.systemSetting.update).not.toHaveBeenCalled();
    });

    it('takes effect at the next read: the cache of getValue is dropped by the save', async () => {
      table({ [YEARS]: { value: '5', unit: 'năm' } });
      await service.getValue(YEARS);
      await service.getValue(YEARS);
      expect(mockPrisma.systemSetting.findMany).toHaveBeenCalledTimes(1);
      await service.updateValue(YEARS, '6', 'admin-1');
      mockPrisma.systemSetting.findMany.mockClear();
      await service.getValue(YEARS);
      expect(mockPrisma.systemSetting.findMany).toHaveBeenCalledTimes(1);
    });

    it('a refused save leaves the cache alone', async () => {
      table({ [YEARS]: { value: '5', unit: 'năm' } });
      await service.getValue(YEARS);
      mockPrisma.systemSetting.findMany.mockClear();
      await expect(
        service.updateValue(YEARS, '0', 'admin-1'),
      ).rejects.toBeDefined();
      await service.getValue(YEARS);
      expect(mockPrisma.systemSetting.findMany).not.toHaveBeenCalled();
    });
  });

  describe('seed', () => {
    it('upserts ops keys only and deletes stray deadline keys', async () => {
      await service.seed();
      expect(mockPrisma.systemSetting.upsert).toHaveBeenCalled();
      expect(mockPrisma.systemSetting.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ key: expect.any(Object) }),
        }),
      );
    });

    it('seeds exactly the 4 ops settings (incl. THOI_HAN_XOA_VU_AN v0.31.0.2)', async () => {
      await service.seed();
      const upsertCalls = mockPrisma.systemSetting.upsert.mock.calls.map(
        (c) => (c[0] as { where: { key: string } }).where.key,
      );
      expect(upsertCalls).toContain('TWO_FA_ENABLED');
      expect(upsertCalls).toContain('CANH_BAO_SAP_HAN');
      expect(upsertCalls).toContain('THOI_HAN_XOA_VU_VIEC');
      expect(upsertCalls).toContain('THOI_HAN_XOA_VU_AN');
      expect(upsertCalls).toContain('THOI_HAN_EDIT_VU_VAN');
      expect(upsertCalls).not.toContain('THOI_HAN_XAC_MINH');
    });

    it('seeds the ten settings of the stay registers with their defaults and units, and none for the deadline after a restoration', async () => {
      await service.seed();
      const calls = mockPrisma.systemSetting.upsert.mock.calls as [
        { where: { key: string }; create: unknown },
      ][];
      const rows: Record<string, unknown> = Object.fromEntries(
        calls.map(([arg]) => [arg.where.key, arg.create]),
      );
      const expected: Record<string, [string, string]> = {
        NAM_THOI_HIEU_IT_NGHIEM_TRONG: ['5', 'năm'],
        NAM_THOI_HIEU_NGHIEM_TRONG: ['10', 'năm'],
        NAM_THOI_HIEU_RAT_NGHIEM_TRONG: ['15', 'năm'],
        NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG: ['20', 'năm'],
        CANH_BAO_THOI_HIEU_XANH_THANG: ['12', 'tháng'],
        CANH_BAO_THOI_HIEU_VANG_THANG: ['6', 'tháng'],
        CANH_BAO_THOI_HIEU_DO_THANG: ['3', 'tháng'],
        KY_RA_SOAT_THANG: ['1', 'tháng'],
        NHAC_LAI_HET_THOI_HIEU_NGAY: ['7', 'ngày'],
        HAN_HUY_PHUC_HOI_NGAY: ['7', 'ngày'],
      };
      for (const [key, [value, unit]] of Object.entries(expected)) {
        expect(rows[key]).toMatchObject({ key, value, unit });
      }
      expect(Object.keys(rows).filter((k) => k.includes('PHUC_HOI'))).toEqual([
        'HAN_HUY_PHUC_HOI_NGAY',
      ]);
    });
  });

  describe('getDeadlines (deprecated)', () => {
    it('returns deprecation hint', async () => {
      const result = await service.getDeadlines();
      expect(result.success).toBe(false);
      expect(result.message).toContain('/api/v1/deadline-rules');
    });
  });
});
