import { AuditService } from '../audit/audit.service';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { takeTurnOnSharedRow } from '../common/testing/shared-row-turn';
import { StayLimitationService } from './stay-limitation.service';
import { STAY_SETTING_KEYS } from './stay-settings';

/**
 * The preview of the limitation on REAL POSTGRESQL (AC-15): it counts with the years the settings hold NOW, so a
 * change of the settings is what the next preview shows, and it writes nothing. Expected dates are SPEC AC-44's.
 * The setting rows are one set for the whole database: the suite takes its turn on them and puts them back.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

run('stay limitation preview on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let setAside: Record<string, unknown>[] = [];
  const service = new StayLimitationService(new AuditService({} as never));
  const cells = {
    severity: 'NGHIEM_TRONG' as const,
    occurredOn: day('2018-03-08'),
    receivedOn: null,
  };

  beforeAll(async () => {
    scratch = await openScratchDatabase(url as string);
    await takeTurnOnSharedRow(scratch.pg, 'stay-settings');
    setAside = await scratch.db.systemSetting.findMany({
      where: { key: { in: [...STAY_SETTING_KEYS] } },
    });
  });

  afterAll(async () => {
    await scratch.db.systemSetting.deleteMany({
      where: { key: { in: [...STAY_SETTING_KEYS] } },
    });
    if (setAside.length)
      await scratch.db.systemSetting.createMany({ data: setAside as never });
    await scratch.close();
  });

  beforeEach(async () => {
    await scratch.db.systemSetting.deleteMany({
      where: { key: { in: [...STAY_SETTING_KEYS] } },
    });
  });

  it('V-04: with the default years, "Nghiêm trọng" + 08/03/2018 ends on 08/03/2028', async () => {
    const preview = await service.previewLimitation(scratch.db, cells);
    expect(preview).toMatchObject({
      status: 'COMPUTED',
      endsOn: '2028-03-08',
      mode: 'BY_OCCURRENCE',
      explanation: { anchorOn: '2018-03-08', years: 10 },
    });
  });

  it('counts with the years saved in the settings, and writes no setting', async () => {
    await scratch.db.systemSetting.create({
      data: {
        key: SETTINGS_KEY.NAM_THOI_HIEU_NGHIEM_TRONG,
        value: '12',
        label: 'x',
        unit: 'năm',
      },
    });
    const before = await scratch.db.systemSetting.count();
    const preview = await service.previewLimitation(scratch.db, cells);
    expect(preview.endsOn).toBe('2030-03-08');
    expect(await scratch.db.systemSetting.count()).toBe(before);
  });

  it('V-05: without the day of the offence, counts from the day of receipt and says it is provisional', async () => {
    const preview = await service.previewLimitation(scratch.db, {
      severity: 'NGHIEM_TRONG',
      occurredOn: null,
      receivedOn: day('2020-01-15'),
    });
    expect(preview).toMatchObject({
      endsOn: '2030-01-15',
      mode: 'PROVISIONAL',
    });
  });
});
