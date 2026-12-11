import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from 'pg';
import type { BackupDrill, PrismaClient } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BACKUP_AUDIT, BACKUP_ERRORS, BACKUP_FAILURES } from './backup.codes';
import {
  pgArgs,
  pgEnv,
  pgTargetOf,
  pgTool,
  readBackupConfig,
  urlForDatabase,
  type BackupConfig,
} from './backup-config';
import { takeBackupTurn } from './backup-lock';
import { runTool } from './backup-process';
import {
  DUMP_FILE,
  UPLOADS_FILE,
  vnStamp,
  type BackupActor,
} from './backup-runner.service';

/** Every drill database carries this prefix and nothing else does: the only names the drill ever creates or drops. */
export const DRILL_PREFIX = 'pc02_drill_';
const DRILL_NAME = /^pc02_drill_[0-9]{8}_[0-9]{6}_[0-9a-f]{6}$/;

export interface Mismatch {
  table: string;
  expected: number;
  actual: number | null;
}

/**
 * A restore drill: the dump of a run is restored into a throwaway database, every table is counted and compared with
 * the counts read when the dump was taken (same snapshot, so they must be equal), then the database is dropped,
 * whatever happened. A backup nobody ever restored is a hope, not a backup.
 */
@Injectable()
export class BackupDrillService implements OnModuleInit {
  private readonly logger = new Logger(BackupDrillService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private get db(): PrismaClient {
    return this.prisma as unknown as PrismaClient;
  }

  protected config(): BackupConfig {
    return readBackupConfig();
  }

  /** A process that died mid-drill leaves a RUNNING row and maybe its database: both cleaned at the next start. */
  async onModuleInit(): Promise<void> {
    try {
      const config = this.config();
      // Only while holding the turn: a drill that holds it is alive and its database is in use.
      const turn = await takeBackupTurn(config.databaseUrl);
      if (!turn) return;
      try {
        const leftovers = await turn.client.query<{ datname: string }>(
          "SELECT datname FROM pg_database WHERE datname LIKE 'pc02_drill_%'", // each name is re-checked by DRILL_NAME
        );
        for (const { datname } of leftovers.rows)
          await this.dropDrillDatabase(config, datname);
        await this.db.backupDrill.updateMany({
          where: { status: 'RUNNING' },
          data: {
            status: 'FAILED',
            finishedAt: new Date(),
            errorCode: BACKUP_FAILURES.INTERRUPTED,
          },
        });
      } finally {
        await turn.release();
      }
    } catch (error) {
      this.logger.warn(`Could not close interrupted drills: ${String(error)}`);
    }
  }

  /** Starts a drill of `runId` (default: the newest successful run whose files are still here). */
  async start(
    runId: string | undefined,
    actor?: BackupActor,
  ): Promise<{ drill: BackupDrill; done: Promise<BackupDrill> }> {
    const config = this.config();
    const run = runId
      ? await this.db.backupRun.findUnique({ where: { id: runId } })
      : await this.db.backupRun.findFirst({
          where: { status: 'SUCCEEDED', localPrunedAt: null },
          orderBy: { startedAt: 'desc' },
        });
    if (runId && !run)
      throw new NotFoundException({ code: BACKUP_ERRORS.NOT_FOUND });
    if (!run || run.status !== 'SUCCEEDED' || run.localPrunedAt)
      throw new ConflictException({ code: BACKUP_ERRORS.NOTHING_TO_DRILL });
    const turn = await takeBackupTurn(config.databaseUrl);
    if (!turn) throw new ConflictException({ code: BACKUP_ERRORS.BUSY });
    let drill: BackupDrill;
    try {
      const startedAt = new Date();
      drill = await this.db.backupDrill.create({
        data: {
          backupRunId: run.id,
          startedAt,
          triggeredById: actor?.id ?? null,
          databaseName: `${DRILL_PREFIX}${vnStamp(startedAt)}_${randomBytes(3).toString('hex')}`,
        },
      });
    } catch (error) {
      await turn.release();
      throw error;
    }
    const expected = run.tableCounts as Record<string, number>;
    const done = this.execute(
      drill,
      join(config.dir, run.folder),
      expected,
      config,
      actor,
    ).finally(() => turn.release());
    return { drill, done };
  }

  private async execute(
    drill: BackupDrill,
    folder: string,
    expected: Record<string, number>,
    config: BackupConfig,
    actor?: BackupActor,
  ): Promise<BackupDrill> {
    let code: string | null = null;
    let detail: string | null = null;
    let mismatches: Mismatch[] = [];
    let checked = 0;
    const dumpPath = join(folder, DUMP_FILE);
    const uploadsPath = join(folder, UPLOADS_FILE);
    try {
      const missing: string[] = [];
      for (const path of [dumpPath, uploadsPath])
        if (!(await stat(path).catch(() => null))) missing.push(path);
      if (missing.length > 0) {
        code = BACKUP_FAILURES.FILES_MISSING;
        detail = missing.join(', ');
      } else if ((await runTool('tar', ['-tzf', uploadsPath])).code !== 0) {
        // The uploads archive must read back whole: a truncated or corrupt one fails here, not on the day it is needed.
        code = BACKUP_FAILURES.UPLOADS_UNREADABLE;
        detail = uploadsPath;
      } else {
        await this.createDrillDatabase(config, drill.databaseName);
        const target = pgTargetOf(config.databaseUrl, drill.databaseName);
        const restored = await runTool(
          pgTool(config, 'pg_restore'),
          [
            ...pgArgs(target),
            '--no-owner',
            '--no-acl',
            '--exit-on-error',
            '-d',
            drill.databaseName,
            dumpPath,
          ],
          { env: pgEnv(target) },
        );
        if (restored.code !== 0) {
          code = BACKUP_FAILURES.RESTORE_FAILED;
          detail = restored.stderr || `pg_restore exited ${restored.code}`;
        } else {
          ({ mismatches, checked } = await this.compare(
            config,
            drill.databaseName,
            expected,
          ));
          if (mismatches.length > 0) {
            code = BACKUP_FAILURES.ROW_COUNTS_DIFFER;
            detail = `${mismatches.length} of ${checked} tables differ`;
          }
        }
      }
    } catch (error) {
      code = BACKUP_FAILURES.UNEXPECTED;
      detail = error instanceof Error ? error.message : String(error);
    } finally {
      // A database left behind is a full copy of production on the disk: a drill that cannot drop it did not pass.
      if (
        !(await this.dropDrillDatabase(config, drill.databaseName)) &&
        code === null
      ) {
        code = BACKUP_FAILURES.CLEANUP_FAILED;
        detail = drill.databaseName;
      }
    }
    const passed = code === null;
    const ended = await this.db.backupDrill.update({
      where: { id: drill.id },
      data: {
        status: passed ? 'PASSED' : 'FAILED',
        finishedAt: new Date(),
        tablesChecked: checked,
        mismatches: mismatches as never,
        errorCode: code,
        errorDetail: detail?.slice(0, 2000) ?? null,
      },
    });
    await this.audit
      .log({
        userId: actor?.id,
        action: passed ? BACKUP_AUDIT.DRILL_PASSED : BACKUP_AUDIT.DRILL_FAILED,
        subject: 'BackupDrill',
        subjectId: drill.id,
        metadata: { run: drill.backupRunId, tablesChecked: checked, code },
      })
      .catch((error) =>
        this.logger.warn(`Drill not audited: ${String(error)}`),
      );
    if (!passed)
      this.logger.error(
        `Restore drill ${drill.id} failed: ${code} ${detail ?? ''}`,
      );
    return ended;
  }

  /** Counts every table the run counted, in the restored copy; a table missing from the copy is a mismatch too. */
  private async compare(
    config: BackupConfig,
    database: string,
    expected: Record<string, number>,
  ): Promise<{ mismatches: Mismatch[]; checked: number }> {
    const client = new Client({
      connectionString: urlForDatabase(config.databaseUrl, database),
    });
    await client.connect();
    try {
      const present = new Set(
        (
          await client.query<{ name: string }>(
            `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r'`,
          )
        ).rows.map((r) => r.name),
      );
      const mismatches: Mismatch[] = [];
      const tables = Object.keys(expected).sort();
      for (const table of tables) {
        if (!present.has(table)) {
          mismatches.push({ table, expected: expected[table], actual: null });
          continue;
        }
        const { rows } = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM public."${table.replace(/"/g, '""')}"`,
        );
        const actual = Number(rows[0].n);
        if (actual !== expected[table])
          mismatches.push({ table, expected: expected[table], actual });
      }
      return { mismatches, checked: tables.length };
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  private async withAdminClient<T>(
    config: BackupConfig,
    work: (client: Client) => Promise<T>,
  ): Promise<T> {
    const client = new Client({
      connectionString: urlForDatabase(
        config.databaseUrl,
        pgTargetOf(config.databaseUrl).database,
      ),
    });
    await client.connect();
    try {
      return await work(client);
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  private async createDrillDatabase(
    config: BackupConfig,
    name: string,
  ): Promise<void> {
    if (!DRILL_NAME.test(name))
      throw new Error(`refused drill database name ${name}`);
    await this.withAdminClient(config, (c) =>
      c.query(`CREATE DATABASE "${name}"`),
    );
  }

  /** Drops a drill database; answers whether it is gone. Only a name of the drill's own shape is ever dropped. */
  private async dropDrillDatabase(
    config: BackupConfig,
    name: string,
  ): Promise<boolean> {
    if (!DRILL_NAME.test(name)) return false;
    try {
      await this.withAdminClient(config, (c) =>
        c.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`),
      );
      return true;
    } catch (error) {
      this.logger.error(
        `Could not drop drill database ${name}: ${String(error)}`,
      );
      return false;
    }
  }
}
