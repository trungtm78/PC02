import { mkdtemp, readdir, rm, stat, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { NotificationEventService } from '../notifications/notification-event.service';
import { BACKUP_ERRORS, BACKUP_FAILURES } from './backup.codes';
import type { BackupConfig } from './backup-config';
import { BackupDrillService } from './backup-drill.service';
import { BackupHealthService } from './backup-health.service';
import { BackupRunner, DUMP_FILE, UPLOADS_FILE } from './backup-runner.service';

/**
 * The backup system against a real PostgreSQL: pg_dump and pg_restore of the scratch database, restore drills into
 * throwaway databases, and the faults a backup system exists to catch. Needs BACKUP_PG_BIN when the PostgreSQL tools
 * on PATH do not match the server (CI installs the client of the server's version).
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

jest.setTimeout(240_000);

run('backups (PostgreSQL)', () => {
  let scratch: ScratchDatabase;
  let root: string;
  let config: BackupConfig;
  const audits: { action: string }[] = [];
  const audit = {
    log: (input: { action: string }) => {
      audits.push(input);
      return Promise.resolve();
    },
  } as unknown as AuditService;
  const createdRuns: string[] = [];

  class TestRunner extends BackupRunner {
    protected config() {
      return config;
    }
  }
  class TestDrills extends BackupDrillService {
    protected config() {
      return config;
    }
  }
  let runner: TestRunner;
  let drills: TestDrills;

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    root = await mkdtemp(join(tmpdir(), 'pc02-backup-spec-'));
    const uploads = join(root, 'uploads');
    await mkdir(join(uploads, 'documents'), { recursive: true });
    await writeFile(join(uploads, 'documents', 'a.txt'), 'scan of a petition');
    config = {
      dir: join(root, 'backups'),
      pgBin: process.env.BACKUP_PG_BIN ?? '',
      uploadsDir: uploads,
      databaseUrl: url!,
      minDumpBytes: 1,
    };
    const prisma = scratch.db as unknown as PrismaService;
    runner = new TestRunner(prisma, audit);
    drills = new TestDrills(prisma, audit);
  });

  afterAll(async () => {
    if (createdRuns.length)
      await scratch.db.backupRun.deleteMany({
        where: { id: { in: createdRuns } },
      });
    await scratch.close();
    await rm(root, { recursive: true, force: true });
  });

  async function backup(kind: 'DAILY' | 'MANUAL' = 'MANUAL') {
    const { run: started, done } = await runner.start(
      kind,
      { id: 'spec-admin' },
      'spec',
    );
    createdRuns.push(started.id);
    return done;
  }

  const drillDatabases = async () =>
    (
      await scratch.pg.query<{ datname: string }>(
        "SELECT datname FROM pg_database WHERE datname LIKE 'pc02_drill_%'",
      )
    ).rows.map((r) => r.datname);

  it('backs up the database and the uploads, and records the row counts of the dump', async () => {
    const done = await backup();
    expect(done.status).toBe('SUCCEEDED');
    const folder = join(config.dir, done.folder);
    expect((await readdir(folder)).sort()).toEqual(
      [DUMP_FILE, UPLOADS_FILE].sort(),
    );
    const files = done.files as {
      name: string;
      bytes: number;
      sha256: string;
    }[];
    expect(files.map((f) => f.name).sort()).toEqual(
      [DUMP_FILE, UPLOADS_FILE].sort(),
    );
    for (const f of files) {
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect((await stat(join(folder, f.name))).size).toBe(f.bytes);
    }
    const counts = done.tableCounts as Record<string, number>;
    expect(counts).toHaveProperty('backup_runs');
    expect(counts).toHaveProperty('users');
    expect(Number(done.totalBytes)).toBe(
      files.reduce((s, f) => s + f.bytes, 0),
    );
    expect(audits.map((a) => a.action)).toEqual(
      expect.arrayContaining(['BACKUP_RUN_STARTED', 'BACKUP_RUN_SUCCEEDED']),
    );
  });

  it('never runs two at once: the second start is refused with BACKUP_BUSY', async () => {
    const first = await runner.start('MANUAL', { id: 'spec-admin' }, 'first');
    createdRuns.push(first.run.id);
    await expect(
      runner.start('MANUAL', { id: 'spec-admin' }, 'second'),
    ).rejects.toMatchObject({ response: { code: BACKUP_ERRORS.BUSY } });
    await first.done;
  });

  it('a restore drill restores the dump into a throwaway database, finds every count equal, and drops it', async () => {
    const done = await backup();
    const { drill, done: drilled } = await drills.start(done.id, {
      id: 'spec-admin',
    });
    const ended = await drilled;
    expect(ended.status).toBe('PASSED');
    expect(ended.tablesChecked).toBe(
      Object.keys(done.tableCounts as object).length,
    );
    expect(ended.mismatches).toEqual([]);
    expect(await drillDatabases()).not.toContain(drill.databaseName);
  });

  it('a drill catches a dump that does not hold what was counted (seeded fault), and still drops its database', async () => {
    const done = await backup();
    const counts = { ...(done.tableCounts as Record<string, number>) };
    counts.backup_runs += 1;
    await scratch.db.backupRun.update({
      where: { id: done.id },
      data: { tableCounts: counts },
    });
    const { drill, done: drilled } = await drills.start(done.id);
    const ended = await drilled;
    expect(ended.status).toBe('FAILED');
    expect(ended.errorCode).toBe(BACKUP_FAILURES.ROW_COUNTS_DIFFER);
    expect(ended.mismatches).toEqual([
      {
        table: 'backup_runs',
        expected: counts.backup_runs,
        actual: counts.backup_runs - 1,
      },
    ]);
    expect(await drillDatabases()).not.toContain(drill.databaseName);
  });

  it('a drill whose dump file is gone fails as FILES_MISSING', async () => {
    const done = await backup();
    await rm(join(config.dir, done.folder, DUMP_FILE));
    const ended = await (await drills.start(done.id)).done;
    expect(ended.status).toBe('FAILED');
    expect(ended.errorCode).toBe(BACKUP_FAILURES.FILES_MISSING);
  });

  it('a dump smaller than the floor is a failure, and the run leaves no files behind', async () => {
    const floor = config.minDumpBytes;
    config.minDumpBytes = 10 * 1024 * 1024 * 1024;
    try {
      const done = await backup();
      expect(done.status).toBe('FAILED');
      expect(done.errorCode).toBe(BACKUP_FAILURES.DUMP_TOO_SMALL);
      await expect(stat(join(config.dir, done.folder))).rejects.toThrow();
    } finally {
      config.minDumpBytes = floor;
    }
  });

  it('a manual run is deleted only with its folder name typed back; a daily run is never deleted by hand', async () => {
    const manual = await backup('MANUAL');
    await expect(
      runner.deleteManual(manual.id, 'wrong', { id: 'spec-admin' }),
    ).rejects.toMatchObject({
      response: { code: BACKUP_ERRORS.CONFIRM_MISMATCH },
    });
    await runner.deleteManual(manual.id, manual.folder, { id: 'spec-admin' });
    expect(
      await scratch.db.backupRun.findUnique({ where: { id: manual.id } }),
    ).toBeNull();
    await expect(stat(join(config.dir, manual.folder))).rejects.toThrow();

    const daily = await backup('DAILY');
    await expect(
      runner.deleteManual(daily.id, daily.folder, { id: 'spec-admin' }),
    ).rejects.toMatchObject({
      response: { code: BACKUP_ERRORS.NOT_DELETABLE },
    });
  });

  it('the health check rings every active administrator once for a new problem, not again an hour later', async () => {
    const told: { toUserId: string; title: string }[] = [];
    const notifications = {
      deliverInApp: (n: { toUserId: string; title: string }) => {
        told.push(n);
        return Promise.resolve(true);
      },
      ringBell: () => undefined,
    } as unknown as NotificationEventService;
    const health = new BackupHealthService(
      scratch.db as unknown as PrismaService,
      notifications,
    );
    const previous = await scratch.db.backupAlertState.findUnique({
      where: { id: 'main' },
    });
    // An administrator of the suite's own: the scratch database may have none, and then the bell proves nothing.
    const adminRole = await scratch.db.role.findFirstOrThrow({
      where: { name: 'ADMIN' },
    });
    const ownAdmin = await scratch.db.user.create({
      data: {
        username: `spec_backup_${Date.now()}`,
        passwordHash: 'x',
        roleId: adminRole.id,
        isActive: true,
      },
    });
    try {
      await scratch.db.backupAlertState.upsert({
        where: { id: 'main' },
        create: { id: 'main', codes: [] },
        update: { codes: [], lastNotifiedAt: null },
      });
      const admins = await scratch.db.user.count({
        where: { isActive: true, role: { name: 'ADMIN' } },
      });
      expect(admins).toBeGreaterThan(0); // otherwise the bell assertions below prove nothing
      // A day without a successful run, seen from the future.
      const future = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
      const codes = await health.check(future);
      expect(codes).toContain('NO_RECENT_BACKUP');
      expect(told).toHaveLength(admins);
      told.length = 0;
      await health.check(new Date(future.getTime() + 60 * 60 * 1000));
      expect(told).toHaveLength(0);
    } finally {
      await scratch.db.user.delete({ where: { id: ownAdmin.id } });
      if (previous)
        await scratch.db.backupAlertState.update({
          where: { id: 'main' },
          data: {
            codes: previous.codes,
            lastNotifiedAt: previous.lastNotifiedAt,
          },
        });
      else
        await scratch.db.backupAlertState.deleteMany({ where: { id: 'main' } });
    }
  });
});
