import { IncidentStatus } from '@prisma/client';
import { openLegacySuspensionIfMissing } from './stay-legacy-entry';

/**
 * The legacy entry opened by the old status door (BR-31): what happens when the database refuses it. The happy paths
 * and the race of two restorations run on PostgreSQL in `incidents/incident-suspension-baseline.database.spec.ts`; a
 * unique violation needs another writer to commit an ACTIVE entry between the check and the insert (the load of legacy
 * data, Task 97), which a database spec cannot time reliably, so the transaction is a stand-in here.
 */
describe('openLegacySuspensionIfMissing when the insert fails', () => {
  const suspended = {
    id: 'inc-1',
    status: IncidentStatus.TAM_DINH_CHI,
    soLanTamDinhChiVV: 0,
    soQuyetDinhTamDinhChiVV: null,
    ngayTamDinhChiVV: null,
    lyDoTamDinhChiVuViec: [],
    canCuTamDinhChi: null,
    description: 'x',
    name: 'x',
    crimeChinhId: null,
    assignedTeamId: null,
    investigatorId: null,
    ngayTiepNhanNguonTin: null,
    ngayXayRa: null,
    capDoToiPham: null,
    soQDPhanCongNguonTin: null,
    ngayQDPhanCongNguonTin: null,
  };
  const build = (failure: unknown) => {
    const raw: string[] = [];
    const tx = {
      stayEntry: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockRejectedValue(failure),
      },
      incidentStatusHistory: { findFirst: jest.fn().mockResolvedValue(null) },
      stayEntryChange: { create: jest.fn() },
      // The start day of the numbering year (`NAM_DANH_SO_BAT_DAU`): no row, the calendar year.
      systemSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      // The code counter's statement; then the savepoint commands of the opener.
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ lastNumber: 1 }]),
      $queryRaw: jest.fn().mockResolvedValue([{ lastNumber: 1 }]),
      $executeRawUnsafe: jest.fn((sql: string) => {
        raw.push(sql);
        return Promise.resolve(0);
      }),
      $executeRaw: jest.fn().mockResolvedValue(0),
    };
    const audit = { log: jest.fn() };
    return { tx, audit, raw };
  };

  it.each([
    ['Prisma', { code: 'P2002' }],
    ['PostgreSQL through the adapter', { cause: { originalCode: '23505' } }],
    [
      'the adapter metadata',
      { meta: { driverAdapterError: { cause: { originalCode: '23505' } } } },
    ],
  ])(
    'a unique violation reported by %s: another command holds the place, nothing is opened and the transaction goes on',
    async (_by, failure) => {
      const { tx, audit, raw } = build(failure);
      await expect(
        openLegacySuspensionIfMissing(
          tx as never,
          suspended as never,
          { id: 'u1' },
          audit as never,
        ),
      ).resolves.toBeNull();
      expect(raw).toContain('ROLLBACK TO SAVEPOINT stay_legacy_open');
      expect(tx.stayEntryChange.create).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['another database error', { code: 'P2003' }],
    ['a thrown string', 'boom'],
  ])('%s is not swallowed', async (_what, failure) => {
    const { tx, audit, raw } = build(failure);
    await expect(
      openLegacySuspensionIfMissing(
        tx as never,
        suspended as never,
        { id: 'u1' },
        audit as never,
      ),
    ).rejects.toBe(failure);
    expect(raw).toContain('ROLLBACK TO SAVEPOINT stay_legacy_open');
  });
});
