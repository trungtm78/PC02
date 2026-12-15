import { AuditService } from '../audit/audit.service';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { takeTurnOnSharedRow } from '../common/testing/shared-row-turn';
import { SettingsService } from '../settings/settings.service';
import {
  DEFAULT_STAY_SETTINGS,
  STAY_SETTING_DESCRIPTORS,
  STAY_SETTING_KEYS,
  STAY_SETTINGS_SAVED_EVENT,
  readStaySettings,
} from './stay-settings';

/**
 * The settings of the stay registers, ON REAL POSTGRESQL (SPEC AC-55, BR-10).
 *
 * Expected values come from the SPEC: with no row the defaults are 5/10/15/20 years, 12/6/3 months, 1 month, 7 days,
 * 7 days; a saved value is what the next read gives (no cache between); a refused value changes nothing and leaves no
 * audit line; an audit line that cannot be written takes the change with it (one transaction); a row corrupted by hand
 * never makes a read throw.
 *
 * The ten rows are one set for the whole database, so the suite takes its turn on them, sets them aside (a copy of
 * what was there) and puts them back in `afterAll`.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const K = SETTINGS_KEY;

interface StoredRow {
  id: string;
  key: string;
  value: string;
  label: string;
  unit: string | null;
  legalBasis: string | null;
}

run('stay register settings on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let service: SettingsService;
  let setAside: StoredRow[] = [];
  const tag = `stay-settings-${Math.random().toString(36).slice(2, 8)}`;
  let adminId: string;
  let roleId: string;

  const valueOf = async (key: string) =>
    (await scratch.db.systemSetting.findUnique({ where: { key } }))?.value ??
    null;

  const auditLinesOf = async (key: string) => {
    const { rows } = await scratch.pg.query(
      `SELECT metadata FROM audit_logs WHERE action = 'SETTING_UPDATED' AND subject = 'SystemSetting' AND "subjectId" = $1 AND "userId" = $2`,
      [key, adminId],
    );
    return rows as {
      metadata: { before: { value: string }; after: { value: string } };
    }[];
  };

  /** The ten rows as the migration leaves them (its text is held to the descriptors by `stay-settings.spec.ts`). */
  const reseed = async () => {
    await scratch.db.systemSetting.deleteMany({
      where: { key: { in: [...STAY_SETTING_KEYS] } },
    });
    await scratch.db.systemSetting.createMany({
      data: STAY_SETTING_DESCRIPTORS.map((d) => ({
        key: d.key,
        value: String(d.defaultValue),
        label: d.label,
        unit: d.unit,
      })),
    });
  };

  beforeAll(async () => {
    scratch = await openScratchDatabase(url as string);
    await takeTurnOnSharedRow(scratch.pg, 'stay-settings');
    service = new SettingsService(
      scratch.db as never,
      new AuditService(scratch.db as never),
    );
    setAside = (await scratch.db.systemSetting.findMany({
      where: { key: { in: [...STAY_SETTING_KEYS] } },
    })) as StoredRow[];
    const role = await scratch.db.role.create({
      data: { name: `${tag}-role` },
    });
    roleId = role.id;
    adminId = (
      await scratch.db.user.create({
        data: { username: `${tag}-admin`, passwordHash: 'x', roleId },
      })
    ).id;
  });

  afterAll(async () => {
    await scratch.db.systemSetting.deleteMany({
      where: { key: { in: [...STAY_SETTING_KEYS] } },
    });
    if (setAside.length)
      await scratch.db.systemSetting.createMany({ data: setAside });
    await scratch.pg.query(`DELETE FROM audit_logs WHERE "userId" = $1`, [
      adminId,
    ]);
    await scratch.db.user.delete({ where: { id: adminId } });
    await scratch.db.role.delete({ where: { id: roleId } });
    await scratch.close();
  });

  beforeEach(async () => {
    await scratch.pg.query(`DELETE FROM audit_logs WHERE "userId" = $1`, [
      adminId,
    ]);
    await reseed();
  });

  it('a database with no row of ours reads the SPEC defaults, and one with the seeded rows reads the same', async () => {
    expect(await readStaySettings(scratch.db)).toEqual(DEFAULT_STAY_SETTINGS);
    await scratch.db.systemSetting.deleteMany({
      where: { key: { in: [...STAY_SETTING_KEYS] } },
    });
    expect(await readStaySettings(scratch.db)).toEqual(DEFAULT_STAY_SETTINGS);
  });

  it('a saved value is what the very next read gives, and the change is audited with before and after', async () => {
    const result = await service.updateValue(
      K.NAM_THOI_HIEU_IT_NGHIEM_TRONG,
      '6',
      adminId,
    );
    expect(result.success).toBe(true);
    expect(
      (await readStaySettings(scratch.db)).limitationYears.IT_NGHIEM_TRONG,
    ).toBe(6);
    const lines = await auditLinesOf(K.NAM_THOI_HIEU_IT_NGHIEM_TRONG);
    expect(lines).toHaveLength(1);
    expect(lines[0].metadata).toMatchObject({
      before: { value: '5' },
      after: { value: '6' },
    });
  });

  it('thresholds are judged against the stored ones: 6/12/3 and 12/6/6 reach nobody, 18/9/3 is saved in two steps', async () => {
    await expect(
      service.updateValue(K.CANH_BAO_THOI_HIEU_XANH_THANG, '6', adminId),
    ).rejects.toMatchObject({
      code: 'STAY_SETTING_THRESHOLDS_NOT_DECREASING',
    });
    await expect(
      service.updateValue(K.CANH_BAO_THOI_HIEU_DO_THANG, '6', adminId),
    ).rejects.toMatchObject({
      code: 'STAY_SETTING_THRESHOLDS_NOT_DECREASING',
    });
    expect((await readStaySettings(scratch.db)).alertThresholds).toEqual({
      greenMonths: 12,
      yellowMonths: 6,
      redMonths: 3,
    });
    await service.updateValue(K.CANH_BAO_THOI_HIEU_XANH_THANG, '18', adminId);
    await service.updateValue(K.CANH_BAO_THOI_HIEU_VANG_THANG, '9', adminId);
    expect((await readStaySettings(scratch.db)).alertThresholds).toEqual({
      greenMonths: 18,
      yellowMonths: 9,
      redMonths: 3,
    });
  });

  it('a refused value leaves the stored value as it was and writes no audit line', async () => {
    for (const bad of ['0', '-1', '', 'abc']) {
      await expect(
        service.updateValue(K.KY_RA_SOAT_THANG, bad, adminId),
      ).rejects.toMatchObject({
        code: 'STAY_SETTING_NOT_POSITIVE',
      });
    }
    expect(await valueOf(K.KY_RA_SOAT_THANG)).toBe('1');
    expect(await auditLinesOf(K.KY_RA_SOAT_THANG)).toHaveLength(0);
  });

  it('an audit line that cannot be written takes the change with it: both or neither', async () => {
    const failing = new SettingsService(
      scratch.db as never,
      {
        log: () => Promise.reject(new Error('audit down')),
      } as never,
    );
    await expect(
      failing.updateValue(K.NHAC_LAI_HET_THOI_HIEU_NGAY, '14', adminId),
    ).rejects.toThrow('audit down');
    expect(await valueOf(K.NHAC_LAI_HET_THOI_HIEU_NGAY)).toBe('7');
  });

  it('a row corrupted by hand never makes the read throw: that key, or the thresholds, fall back to the defaults', async () => {
    await scratch.db.systemSetting.update({
      where: { key: K.NAM_THOI_HIEU_NGHIEM_TRONG },
      data: { value: 'ten' },
    });
    await scratch.db.systemSetting.update({
      where: { key: K.CANH_BAO_THOI_HIEU_XANH_THANG },
      data: { value: '2' },
    });
    const settings = await readStaySettings(scratch.db);
    expect(settings.limitationYears.NGHIEM_TRONG).toBe(10);
    expect(settings.alertThresholds).toEqual({
      greenMonths: 12,
      yellowMonths: 6,
      redMonths: 3,
    });
  });

  it('a threshold saved by the generic settings route says the settings changed, once stored (L9.1)', async () => {
    const heard: [string, string | null][] = [];
    const announcing = new SettingsService(
      scratch.db as never,
      new AuditService(scratch.db as never),
      {
        emitAsync: async (event: string) => {
          heard.push([event, await valueOf(K.NHAC_LAI_HET_THOI_HIEU_NGAY)]);
          return [];
        },
      } as never,
    );
    await announcing.updateValue(K.NHAC_LAI_HET_THOI_HIEU_NGAY, '14', adminId);
    expect(heard).toEqual([[STAY_SETTINGS_SAVED_EVENT, '14']]);
  });

  it('a corrupted threshold set does not stop an admin from correcting a year count', async () => {
    await scratch.db.systemSetting.update({
      where: { key: K.CANH_BAO_THOI_HIEU_XANH_THANG },
      data: { value: '2' },
    });
    const result = await service.updateValue(
      K.NAM_THOI_HIEU_RAT_NGHIEM_TRONG,
      '16',
      adminId,
    );
    expect(result.success).toBe(true);
    expect(await valueOf(K.NAM_THOI_HIEU_RAT_NGHIEM_TRONG)).toBe('16');
  });
});
