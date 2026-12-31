import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import type { PrismaService } from '../prisma/prisma.service';
import { AuditService } from './audit.service';

/**
 * BH-14 on a real PostgreSQL whose clock is not UTC, as production's is: what the log stores is UTC, and the migration
 * moves the rows stored before, only those, once, and back. The migration runs on copies of the tables in a schema of
 * the suite's own.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const sql = (path: string) =>
  readFileSync(join(__dirname, '../..', path), 'utf8');
const UP = sql(
  'prisma/migrations/20261231100000_audit_log_times_in_utc/migration.sql',
);
const DOWN = sql('scripts/rollback/audit-log-times-in-utc-down.sql');

run('times of the audit log, on PostgreSQL', () => {
  jest.setTimeout(60_000);
  let scratch: ScratchDatabase;
  const tag = `audit-times-${randomUUID().slice(0, 8)}`;

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
  });
  afterAll(async () => {
    await scratch.db.bulkOperation.deleteMany({ where: { resource: tag } });
    await scratch.db.auditLog.deleteMany({ where: { subjectId: tag } });
    await scratch.close();
  });

  it('writes UTC when the session is seven hours ahead', async () => {
    const ahead = new URL(url!);
    ahead.searchParams.set('options', '-c TimeZone=Asia/Ho_Chi_Minh');
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: ahead.toString() }),
    });
    try {
      const [{ zone }] = await db.$queryRaw<{ zone: string }[]>`
        SELECT current_setting('TimeZone') AS zone`;
      expect(zone).toBe('Asia/Ho_Chi_Minh');

      const audit = new AuditService(db as unknown as PrismaService);
      const { bulkOperationId } = await audit.logBulkHeader({
        actorId: null as unknown as string,
        resource: tag,
        action: 'BULK_DELETE',
      });
      await audit.log({ action: 'USER_LOGIN', subjectId: tag });
      await audit.logBulkItem({
        bulkOperationId,
        userId: null as unknown as string,
        action: 'CASE_DELETED',
        subject: 'Case',
        subjectId: tag,
      });
      await audit.completeBulk(bulkOperationId, {
        succeeded: 1,
        skipped: 0,
        failed: 0,
      });

      const lines = await db.auditLog.findMany({ where: { subjectId: tag } });
      const header = await db.bulkOperation.findUniqueOrThrow({
        where: { id: bulkOperationId },
      });
      const times = [
        ...lines.map((l) => l.createdAt),
        header.startedAt,
        header.completedAt!,
      ];
      expect(times).toHaveLength(4);
      for (const at of times)
        expect(Math.abs(at.getTime() - Date.now())).toBeLessThan(60_000);
    } finally {
      await db.$disconnect();
    }
  });

  describe('the migration of the rows already stored', () => {
    const schema = `audit_times_${randomUUID().slice(0, 8)}`;
    const TABLES = [
      'audit_logs',
      'bulk_operations',
      'petitions',
      'incidents',
      'cases',
    ];
    const id = {
      request: randomUUID(),
      ward: randomUUID(),
      byHand: randomUUID(),
      prisma: 'cmaaaaaaaaaaaaaaaaaaaaaaa',
      script: 'khoa-tk-1',
      bulk: randomUUID(),
      later: randomUUID(),
    };
    /** The wall clock in Hanoi when it is 01:00 UTC. */
    const LOCAL = '2026-10-01 08:00:00';
    const UTC = '2026-10-01 01:00:00';

    const stored = async () =>
      Object.fromEntries(
        (
          await scratch.pg.query<{ id: string; at: string }>(
            `SELECT "id", to_char("createdAt", 'YYYY-MM-DD HH24:MI:SS') AS at FROM "audit_logs" WHERE "id" = ANY($1)
             UNION ALL SELECT "id", to_char("startedAt", 'YYYY-MM-DD HH24:MI:SS') || ' ' || to_char("completedAt", 'HH24:MI') FROM "bulk_operations"`,
            [Object.values(id)],
          )
        ).rows.map((r) => [r.id, r.at]),
      );
    const line = (
      lineId: string,
      action: string,
      ip: string | null,
      at = LOCAL,
      subjectId: string | null = null,
    ) =>
      scratch.pg.query(
        `INSERT INTO "audit_logs" ("id", "action", "ipAddress", "createdAt", "subjectId") VALUES ($1, $2, $3, $4::timestamp, $5)`,
        [lineId, action, ip, at, subjectId],
      );

    beforeEach(async () => {
      await scratch.pg.query(`CREATE SCHEMA "${schema}"`);
      for (const t of TABLES)
        await scratch.pg.query(
          t === 'audit_logs' || t === 'bulk_operations'
            ? `CREATE TABLE "${schema}"."${t}" (LIKE public."${t}" INCLUDING DEFAULTS)`
            : `CREATE TABLE "${schema}"."${t}" ("id" text, "createdAt" timestamp(3))`,
        );
      await scratch.pg.query(`SET search_path TO "${schema}"`);
      await scratch.pg.query(`SET TimeZone TO 'Asia/Ho_Chi_Minh'`);
      await line(id.request, 'USER_LOGIN', '10.0.0.1');
      await line(id.ward, 'WARD_ASSIGNMENT_CREATED', null);
      await line(id.byHand, 'USER_CREATED', null);
      await line(id.prisma, 'CASE_ACTION_PLAN_CREATED', '10.0.0.1');
      await line(id.script, 'USER_DEACTIVATED_SECURITY', null);
      await scratch.pg.query(
        `INSERT INTO "bulk_operations" ("id", "resource", "action", "startedAt", "completedAt") VALUES ($1, 'Case', 'BULK_DELETE', $2::timestamp, $2::timestamp)`,
        [id.bulk, LOCAL],
      );
    });
    afterEach(async () => {
      await scratch.pg.query('RESET search_path; RESET TimeZone');
      await scratch.pg.query(`DROP SCHEMA "${schema}" CASCADE`);
    });

    it('moves only the rows proved to be in local time, once, and the reverse script puts them back', async () => {
      await scratch.pg.query(UP);
      const corrected = {
        [id.request]: UTC,
        [id.ward]: UTC,
        [id.byHand]: LOCAL,
        [id.prisma]: LOCAL,
        [id.script]: LOCAL,
        [id.bulk]: `${UTC} 01:00`,
      };
      expect(await stored()).toEqual(corrected);
      const { rows } = await scratch.pg.query(
        `SELECT "metadata" FROM "audit_logs" WHERE "action" = 'AUDIT_LOG_TIMES_CORRECTED'`,
      );
      expect(rows).toEqual([
        { metadata: { zone: 'Asia/Ho_Chi_Minh', auditRows: 2, bulkRows: 1 } },
      ]);

      await scratch.pg.query(UP);
      expect(await stored()).toEqual(corrected);

      // Written by the new code after the migration: the reverse leaves it alone.
      await scratch.pg.query(
        `INSERT INTO "audit_logs" ("id", "action", "ipAddress", "createdAt") VALUES ($1, 'USER_LOGIN', '10.0.0.1', '2999-01-01 00:00:00')`,
        [id.later],
      );
      await scratch.pg.query(DOWN);
      const back = {
        [id.request]: LOCAL,
        [id.ward]: LOCAL,
        [id.byHand]: LOCAL,
        [id.prisma]: LOCAL,
        [id.script]: LOCAL,
        [id.bulk]: `${LOCAL} 08:00`,
        [id.later]: '2999-01-01 00:00:00',
      };
      expect(await stored()).toEqual(back);
      await scratch.pg.query(DOWN);
      await scratch.pg.query(UP);
      expect(await stored()).toEqual(back);
    });

    it('moves nothing in a database whose time zone is UTC', async () => {
      await scratch.pg.query(`SET TimeZone TO 'UTC'`);
      const before = await stored();
      await scratch.pg.query(UP);
      expect(await stored()).toEqual(before);
    });

    it('changes nothing when a stored row already agrees with its record', async () => {
      await scratch.pg.query(
        `INSERT INTO "petitions" ("id", "createdAt") VALUES ('p1', '${UTC}')`,
      );
      await line(id.later, 'PETITION_CREATED', '10.0.0.1', UTC, 'p1');
      const before = await stored();
      await scratch.pg.query(UP);
      expect(await stored()).toEqual(before);
    });

    it('works with row security forced on the log, and leaves it forced', async () => {
      await scratch.pg.query(
        `ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY`,
      );
      await scratch.pg.query(UP);
      expect((await stored())[id.request]).toBe(UTC);
      const { rows } = await scratch.pg.query(
        `SELECT relforcerowsecurity AS forced FROM pg_class WHERE oid = '"audit_logs"'::regclass`,
      );
      expect(rows).toEqual([{ forced: true }]);
    });
  });
});
