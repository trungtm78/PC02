import { randomUUID } from 'node:crypto';
import { Prisma, type StayEntry } from '@prisma/client';
import { Client } from 'pg';
import { AuditService } from '../audit/audit.service';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { takeTurnOnSharedRow } from '../common/testing/shared-row-turn';
import { alertLevelOf, todayInVietnam } from './alert-level';
import { StayLimitationService } from './stay-limitation.service';
import { STAY_SETTING_DESCRIPTORS, readStaySettings } from './stay-settings';

/**
 * Saving the settings of the stay registers, ON REAL POSTGRESQL (SPEC AC-55, AC-49, BR-10, F16).
 *
 * Expected values are worked out by hand from the SPEC: an auto-computed entry ends on its anchor day + the years of its
 * classification (29/02 → 28/02); a date set by hand, "Không áp dụng", and an entry that has ended keep their dates; a
 * change of the years has moved every auto-computed date when the save returns (one statement in the same request, no
 * background job); a change of the thresholds moves levels only (they are computed at read time). The number the
 * screen announces before the save is the number of levels that actually move.
 *
 * A test runs in a transaction that is ROLLED BACK at its end: the ten settings rows and the stay entries are shared by
 * every suite of the scratch database, and a save recomputes all auto-computed entries. The two-connection case is the
 * exception: it commits rows of its own and removes them. The suite also takes its turn on the settings rows
 * (`stay-settings`), like `stay-settings.database.spec`.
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
type Tx = Prisma.TransactionClient;

/** 09:00 on 11/12/2026 in Việt Nam: the reference day of the locked UAT. */
const NOW = new Date('2026-12-11T02:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (value: Date | null | undefined) =>
  value ? value.toISOString().slice(0, 10) : null;

class RolledBack extends Error {}

run('saving the stay register settings on PostgreSQL', () => {
  jest.setTimeout(180_000);
  let scratch: ScratchDatabase;
  let limitation: StayLimitationService;
  const tag = `stay-set-save-${randomUUID().slice(0, 8)}`;

  beforeAll(async () => {
    scratch = await openScratchDatabase(url as string);
    await takeTurnOnSharedRow(scratch.pg, 'stay-settings');
    limitation = new StayLimitationService(
      new AuditService(scratch.db as never),
    );
  });

  afterAll(async () => {
    await scratch.close();
  });

  /** Runs `body` in a transaction, then rolls it back whatever happened; a failed expectation inside is rethrown. */
  async function rolledBack(
    body: (tx: Tx) => Promise<void>,
    isolationLevel: Prisma.TransactionIsolationLevel = Prisma
      .TransactionIsolationLevel.RepeatableRead,
  ): Promise<void> {
    try {
      await scratch.db.$transaction(
        async (tx) => {
          await body(tx);
          throw new RolledBack();
        },
        {
          timeout: 150_000,
          maxWait: 60_000,
          isolationLevel,
        },
      );
    } catch (error) {
      if (error instanceof RolledBack) return;
      throw error;
    }
    throw new Error('The transaction of the test was committed');
  }

  /** The ten rows at their SPEC defaults, inside the transaction. */
  async function defaults(tx: Tx): Promise<void> {
    for (const d of STAY_SETTING_DESCRIPTORS) {
      await tx.systemSetting.upsert({
        where: { key: d.key },
        create: {
          key: d.key,
          value: String(d.defaultValue),
          label: d.label,
          unit: d.unit,
        },
        update: { value: String(d.defaultValue) },
      });
    }
  }

  async function fixtures(tx: Tx) {
    const role = await tx.role.create({ data: { name: `${tag}-role` } });
    const admin = await tx.user.create({
      data: { username: `${tag}-admin`, passwordHash: 'x', roleId: role.id },
    });
    const incident = await tx.incident.create({
      data: {
        code: `${tag}-VV`,
        name: `${tag} incident`,
        status: 'TAM_DINH_CHI',
        ngayHetThoiHieuVV: day('2027-10-10'),
      },
    });
    let n = 0;
    const make = (data: Partial<Prisma.StayEntryUncheckedCreateInput>) =>
      tx.stayEntry.create({
        data: {
          code: `${tag}-${++n}`,
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          source: 'MANUAL',
          ...data,
        },
      });
    const entries = {
      /** Ít nghiêm trọng, offence 10/10/2022: D 10/10/2027; linked, so the incident carries the same date. */
      autoLinked: await make({
        incidentId: incident.id,
        severity: 'IT_NGHIEM_TRONG',
        occurredOn: day('2022-10-10'),
        limitationEndsOn: day('2027-10-10'),
        limitationMode: 'BY_OCCURRENCE',
        updatedAt: day('2026-01-01'),
      }),
      /** "Tạm tính" from the day of receipt 29/02/2020: D 28/02/2025. */
      provisional: await make({
        severity: 'IT_NGHIEM_TRONG',
        receivedOn: day('2020-02-29'),
        limitationEndsOn: day('2025-02-28'),
        limitationMode: 'PROVISIONAL',
      }),
      /** R-KHONG-MAU of the UAT: set by hand to 08/03/2030. */
      manual: await make({
        severity: 'IT_NGHIEM_TRONG',
        occurredOn: day('2022-10-10'),
        limitationEndsOn: day('2030-03-08'),
        limitationMode: 'MANUAL',
        limitationAdjustReason: 'r',
      }),
      /** Ended: keeps the value it ended with (BR-34). */
      ended: await make({
        status: 'RESTORED',
        severity: 'IT_NGHIEM_TRONG',
        occurredOn: day('2022-10-10'),
        limitationEndsOn: day('2027-10-10'),
      }),
      notApplicable: await make({
        severity: 'IT_NGHIEM_TRONG',
        occurredOn: day('2022-10-10'),
        limitationMode: 'NOT_APPLICABLE',
        limitationAdjustReason: 'r',
      }),
      /** R-XANH of the UAT: Nghiêm trọng, offence 15/08/2017, D 15/08/2027 (green at 12/6/3, yellow at 18/9/3). */
      rXanh: await make({
        severity: 'NGHIEM_TRONG',
        occurredOn: day('2017-08-15'),
        limitationEndsOn: day('2027-08-15'),
      }),
      /** The discontinuation register: computed the same, without a level. */
      discontinued: await make({
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
        severity: 'IT_NGHIEM_TRONG',
        occurredOn: day('2022-10-10'),
        limitationEndsOn: day('2027-10-10'),
      }),
    };
    return { admin, incident, entries };
  }

  const reload = (tx: Tx, entry: StayEntry) =>
    tx.stayEntry.findUniqueOrThrow({ where: { id: entry.id } });

  /** The level of every ACTIVE entry of the suspension register that has one, by the thresholds stored now. */
  async function levels(tx: Tx): Promise<Map<string, string>> {
    const { alertThresholds } = await readStaySettings(tx);
    const rows = await tx.stayEntry.findMany({
      where: {
        register: 'SUSPENSION',
        status: 'ACTIVE',
        limitationMode: { not: 'NOT_APPLICABLE' },
        limitationEndsOn: { not: null },
      },
      select: { id: true, limitationEndsOn: true },
    });
    const today = todayInVietnam(NOW);
    return new Map(
      rows.map((row) => [
        row.id,
        alertLevelOf(row.limitationEndsOn as Date, today, alertThresholds)
          .level,
      ]),
    );
  }

  const moved = (before: Map<string, string>, after: Map<string, string>) =>
    [...new Set([...before.keys(), ...after.keys()])].filter(
      (id) => before.get(id) !== after.get(id),
    ).length;

  it('a save of the years has moved every auto-computed date when it returns; hand-set, not applicable and ended entries keep theirs', async () => {
    await rolledBack(async (tx) => {
      await defaults(tx);
      const { admin, incident, entries } = await fixtures(tx);
      // A database session away from UTC, so that a stamp written as local time shows up (CI runs in UTC).
      await tx.$executeRawUnsafe(`SET LOCAL TIME ZONE 'Asia/Ho_Chi_Minh'`);

      const saved = await limitation.saveSettings(
        tx,
        { id: admin.id, ipAddress: '10.0.0.9', userAgent: 'jest' },
        { [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: '6' },
      );

      expect(saved.changedKeys).toEqual([K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]);
      expect(saved.values[K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]).toBe(6);
      expect(saved.recomputedEntries).toBeGreaterThanOrEqual(3);

      const linked = await reload(tx, entries.autoLinked);
      expect(iso(linked.limitationEndsOn)).toBe('2028-10-10');
      expect(linked.limitationMode).toBe('BY_OCCURRENCE');
      // Prisma reads the column as UTC: the stamp is not in the future (local time written as UTC would be +7 h).
      expect(linked.updatedAt.getTime()).toBeLessThanOrEqual(
        Date.now() + 60_000,
      );
      expect(linked.updatedAt.getTime()).toBeGreaterThan(
        day('2026-01-01').getTime(),
      );
      expect(
        iso((await reload(tx, entries.provisional)).limitationEndsOn),
      ).toBe('2026-02-28');
      expect((await reload(tx, entries.provisional)).limitationMode).toBe(
        'PROVISIONAL',
      );
      expect(
        iso((await reload(tx, entries.discontinued)).limitationEndsOn),
      ).toBe('2028-10-10');

      expect(iso((await reload(tx, entries.manual)).limitationEndsOn)).toBe(
        '2030-03-08',
      );
      expect(iso((await reload(tx, entries.ended)).limitationEndsOn)).toBe(
        '2027-10-10',
      );
      expect(
        (await reload(tx, entries.notApplicable)).limitationEndsOn,
      ).toBeNull();
      expect(iso((await reload(tx, entries.rXanh)).limitationEndsOn)).toBe(
        '2027-08-15',
      );

      // The record of a linked entry carries the same date (BR-34, one value).
      const record = await tx.incident.findUniqueOrThrow({
        where: { id: incident.id },
      });
      expect(iso(record.ngayHetThoiHieuVV)).toBe('2028-10-10');

      // Each moved date has a history row naming who changed the setting; the setting change is audited.
      const history = await tx.stayEntryChange.findMany({
        where: { entryId: entries.autoLinked.id },
      });
      expect(history).toEqual([
        expect.objectContaining({
          kind: 'UPDATE',
          field: 'limitationEndsOn',
          oldValue: '2027-10-10',
          newValue: '2028-10-10',
          changedById: admin.id,
        }),
      ]);
      const audit = await tx.$queryRaw<{ metadata: unknown }[]>`
        SELECT metadata FROM audit_logs WHERE "userId" = ${admin.id} AND action = 'SETTING_UPDATED'`;
      expect(audit).toEqual([
        {
          metadata: {
            before: { key: K.NAM_THOI_HIEU_IT_NGHIEM_TRONG, value: '5' },
            after: { key: K.NAM_THOI_HIEU_IT_NGHIEM_TRONG, value: '6' },
          },
        },
      ]);
      expect((await readStaySettings(tx)).limitationYears.IT_NGHIEM_TRONG).toBe(
        6,
      );
    });
  });

  it('the number announced before a change of the thresholds is the number of levels that move; 12/6/3 → 18/9/3 saves as one block', async () => {
    await rolledBack(async (tx) => {
      await defaults(tx);
      const { admin, entries } = await fixtures(tx);
      const change = {
        [K.CANH_BAO_THOI_HIEU_XANH_THANG]: '18',
        [K.CANH_BAO_THOI_HIEU_VANG_THANG]: '9',
        [K.CANH_BAO_THOI_HIEU_DO_THANG]: '3',
      };
      const before = await levels(tx);
      expect(before.get(entries.rXanh.id)).toBe('GREEN');

      const impact = await limitation.settingsImpact(tx, change, NOW);
      expect(impact.dateChanges).toBe(0);
      const saved = await limitation.saveSettings(tx, { id: admin.id }, change);
      expect(saved.recomputedEntries).toBe(0);
      // Yellow at the first read after the save: 15/08/2027 − 9 months = 15/11/2026, already past.
      const after = await levels(tx);
      expect(after.get(entries.rXanh.id)).toBe('YELLOW');
      expect(impact.levelChanges).toBeGreaterThanOrEqual(1);
      expect(moved(before, after)).toBe(impact.levelChanges);
      // An unchanged value is not written again: the red threshold has no audit line.
      const audited = await tx.$queryRaw<{ subjectId: string }[]>`
        SELECT "subjectId" FROM audit_logs WHERE "userId" = ${admin.id} AND action = 'SETTING_UPDATED' ORDER BY "subjectId"`;
      expect(audited.map((row) => row.subjectId)).toEqual([
        K.CANH_BAO_THOI_HIEU_VANG_THANG,
        K.CANH_BAO_THOI_HIEU_XANH_THANG,
      ]);
    });
  });

  it('the numbers announced before a change of the years are the dates the save moves and the levels that move', async () => {
    await rolledBack(async (tx) => {
      await defaults(tx);
      const { admin } = await fixtures(tx);
      const change = {
        [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: '6',
        [K.NAM_THOI_HIEU_NGHIEM_TRONG]: '11',
      };
      const before = await levels(tx);
      const impact = await limitation.settingsImpact(tx, change, NOW);
      const saved = await limitation.saveSettings(tx, { id: admin.id }, change);
      expect(saved.recomputedEntries).toBe(impact.dateChanges);
      expect(impact.dateChanges).toBeGreaterThanOrEqual(4);
      expect(moved(before, await levels(tx))).toBe(impact.levelChanges);
    });
  });

  it('an entry set by hand or ended by another connection while the save waits keeps what that connection wrote', async () => {
    const other = new Client({ connectionString: url });
    await other.connect();
    const make = (n: string) =>
      scratch.db.stayEntry.create({
        data: {
          code: `${tag}-race-${n}`,
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          source: 'MANUAL',
          severity: 'IT_NGHIEM_TRONG',
          occurredOn: day('2022-10-10'),
          limitationEndsOn: day('2027-10-10'),
        },
      });
    const byHand = await make('hand');
    const ended = await make('ended');
    try {
      // The other connection changes both entries and holds them, uncommitted, while the save starts.
      await other.query('BEGIN');
      await other.query(
        `UPDATE "stay_entries" SET "limitationMode" = 'MANUAL', "limitationEndsOn" = '2030-03-08', "limitationAdjustReason" = 'r' WHERE id = $1`,
        [byHand.id],
      );
      await other.query(
        `UPDATE "stay_entries" SET "status" = 'RESTORED' WHERE id = $1`,
        [ended.id],
      );
      let saveReturned = false;
      const save = rolledBack(async (tx) => {
        await defaults(tx);
        const role = await tx.role.create({
          data: { name: `${tag}-race-role` },
        });
        const admin = await tx.user.create({
          data: {
            username: `${tag}-race-admin`,
            passwordHash: 'x',
            roleId: role.id,
          },
        });
        await limitation.saveSettings(
          tx,
          { id: admin.id },
          {
            [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: '6',
          },
        );
        saveReturned = true;
        const hand = await reload(tx, byHand);
        expect(hand.limitationMode).toBe('MANUAL');
        expect(iso(hand.limitationEndsOn)).toBe('2030-03-08');
        const restored = await reload(tx, ended);
        expect(restored.status).toBe('RESTORED');
        expect(iso(restored.limitationEndsOn)).toBe('2027-10-10');
      }, Prisma.TransactionIsolationLevel.ReadCommitted);
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      // The save waits on the entries the other connection holds.
      expect(saveReturned).toBe(false);
      await other.query('COMMIT');
      await save;
    } finally {
      await other.query('ROLLBACK').catch(() => undefined);
      await other.end();
      await scratch.db.stayEntry.deleteMany({
        where: { id: { in: [byHand.id, ended.id] } },
      });
    }
  });

  it('a refused block changes nothing: thresholds 12/6/6 do not fall, a year count of 0 is not positive', async () => {
    await rolledBack(async (tx) => {
      await defaults(tx);
      const { admin, entries } = await fixtures(tx);
      await expect(
        limitation.saveSettings(
          tx,
          { id: admin.id },
          {
            [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: '6',
            [K.CANH_BAO_THOI_HIEU_DO_THANG]: '6',
          },
        ),
      ).rejects.toMatchObject({
        code: 'STAY_SETTING_THRESHOLDS_NOT_DECREASING',
      });
      await expect(
        limitation.settingsImpact(
          tx,
          { [K.NAM_THOI_HIEU_NGHIEM_TRONG]: '0' },
          NOW,
        ),
      ).rejects.toMatchObject({ code: 'STAY_SETTING_NOT_POSITIVE' });
      const settings = await readStaySettings(tx);
      expect(settings.limitationYears.IT_NGHIEM_TRONG).toBe(5);
      expect(settings.alertThresholds.redMonths).toBe(3);
      expect(iso((await reload(tx, entries.autoLinked)).limitationEndsOn)).toBe(
        '2027-10-10',
      );
    });
  });
});
