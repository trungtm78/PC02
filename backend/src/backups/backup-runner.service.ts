import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import type { ChildProcess } from 'node:child_process';
import { mkdir, readdir, realpath, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { BackupRun, PrismaClient } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BACKUP_AUDIT, BACKUP_ERRORS, BACKUP_FAILURES } from './backup.codes';
import {
  pgArgs,
  pgEnv,
  pgTargetOf,
  pgTool,
  readBackupConfig,
  type BackupConfig,
} from './backup-config';
import { takeBackupTurn, type BackupTurn } from './backup-lock';
import { runTool, sha256OfFile } from './backup-process';
import { localRunsToPrune } from './backup-retention';

export interface BackupActor {
  id: string;
  ip?: string;
  userAgent?: string;
}

export interface BackupFile {
  name: string;
  bytes: number;
  sha256: string;
}

/** What the audit trail needs of AuditService; a spec passes its own. */
export type BackupAuditSink = Pick<AuditService, 'log'>;

class BackupFailure extends Error {
  constructor(
    readonly code: string,
    detail: string,
  ) {
    super(detail);
  }
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
/** `20261203_023000`, Viet Nam time: the folder names sort by time and read as the admin's clock. */
export function vnStamp(at: Date): string {
  return new Date(at.getTime() + VN_OFFSET_MS)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace('T', '_')
    .slice(0, 15);
}

export const DUMP_FILE = 'db.dump';
export const UPLOADS_FILE = 'uploads.tar.gz';

/**
 * One backup run: the database (pg_dump, custom format, in the snapshot its row counts were read in) and the uploaded
 * files, into a folder of its own under BACKUP_DIR. Never two at once (`takeBackupTurn`). A run that fails or is
 * cancelled leaves no files behind; a successful one is checked before it is called successful: the dump is big
 * enough, `pg_restore` can read its table of contents, and it holds the data of every table that was counted.
 */
@Injectable()
export class BackupRunner implements OnModuleInit {
  private readonly logger = new Logger(BackupRunner.name);
  private readonly running = new Map<
    string,
    { cancelled: boolean; child?: ChildProcess }
  >();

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

  /**
   * A process that died mid-run leaves rows RUNNING: they are failures, said so at the next start. Only while holding
   * the turn: a run that holds it is alive (another instance, or an overlapping restart) and is left alone.
   */
  async onModuleInit(): Promise<void> {
    try {
      const turn = await takeBackupTurn(this.config().databaseUrl);
      if (!turn) return;
      try {
        await this.db.backupRun.updateMany({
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
      this.logger.warn(
        `Could not close interrupted backup runs: ${String(error)}`,
      );
    }
  }

  /**
   * Starts a run and answers once it holds the turn and has its row (`409 BACKUP_BUSY` otherwise); `done` settles when
   * the run ends. The admin screen answers at once; the scheduler awaits `done`.
   */
  async start(
    kind: 'DAILY' | 'MANUAL',
    actor?: BackupActor,
    reason?: string,
  ): Promise<{ run: BackupRun; done: Promise<BackupRun> }> {
    const config = this.config();
    const turn = await takeBackupTurn(config.databaseUrl);
    if (!turn) throw new ConflictException({ code: BACKUP_ERRORS.BUSY });
    let run: BackupRun;
    try {
      const startedAt = new Date();
      const folder = `run-${vnStamp(startedAt)}-${kind.toLowerCase()}`;
      run = await this.db.backupRun.create({
        data: {
          kind,
          startedAt,
          folder,
          triggeredById: actor?.id ?? null,
          reason: reason?.trim() || null,
        },
      });
    } catch (error) {
      await turn.release();
      throw error;
    }
    // From here the run owns the turn: whatever fails, `execute` ends the row and `finally` releases the turn.
    this.running.set(run.id, { cancelled: false });
    const done = this.audit
      .log({
        userId: actor?.id,
        action: BACKUP_AUDIT.RUN_STARTED,
        subject: 'BackupRun',
        subjectId: run.id,
        metadata: { kind, reason: run.reason },
        ipAddress: actor?.ip,
        userAgent: actor?.userAgent,
      })
      .catch((error) =>
        this.logger.warn(`Backup start not audited: ${String(error)}`),
      )
      .then(() => this.execute(run, config, turn, actor))
      .finally(() => {
        this.running.delete(run.id);
        return turn.release();
      });
    return { run, done };
  }

  async cancel(runId: string, actor: BackupActor): Promise<void> {
    const state = this.running.get(runId);
    if (!state)
      throw new ConflictException({ code: BACKUP_ERRORS.NOT_RUNNING });
    state.cancelled = true;
    state.child?.kill();
    await this.audit.log({
      userId: actor.id,
      action: BACKUP_AUDIT.RUN_CANCELLED,
      subject: 'BackupRun',
      subjectId: runId,
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });
  }

  isRunning(runId: string): boolean {
    return this.running.has(runId);
  }

  private async execute(
    run: BackupRun,
    config: BackupConfig,
    turn: BackupTurn,
    actor?: BackupActor,
  ): Promise<BackupRun> {
    const folder = join(config.dir, run.folder);
    const state = this.running.get(run.id)!;
    const guard = () => {
      if (state.cancelled)
        throw new BackupFailure(
          BACKUP_FAILURES.CANCELLED,
          'cancelled by an administrator',
        );
    };
    let outcome: { files: BackupFile[]; tableCounts: Record<string, number> };
    try {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const tableCounts = await this.dumpDatabase(
        config,
        turn,
        join(folder, DUMP_FILE),
        state,
      );
      guard();
      await this.archiveUploads(config, join(folder, UPLOADS_FILE), state);
      guard();
      const files: BackupFile[] = [];
      for (const name of [DUMP_FILE, UPLOADS_FILE]) {
        const path = join(folder, name);
        const info = await stat(path).catch(() => null);
        if (info)
          files.push({
            name,
            bytes: info.size,
            sha256: await sha256OfFile(path),
          });
      }
      if (!files.some((f) => f.name === UPLOADS_FILE)) {
        throw new BackupFailure(
          BACKUP_FAILURES.UPLOADS_FAILED,
          'no uploads archive was written',
        );
      }
      outcome = { files, tableCounts };
    } catch (error) {
      return this.fail(run, folder, state, error, actor);
    }
    // The files are complete and checked: from here nothing deletes them. A failed audit is logged, never fatal.
    const totalBytes = outcome.files.reduce((sum, f) => sum + f.bytes, 0);
    const done = await this.db.backupRun.update({
      where: { id: run.id },
      data: {
        status: 'SUCCEEDED',
        finishedAt: new Date(),
        files: outcome.files as never,
        tableCounts: outcome.tableCounts,
        totalBytes: BigInt(totalBytes),
      },
    });
    await this.audit
      .log({
        userId: actor?.id,
        action: BACKUP_AUDIT.RUN_SUCCEEDED,
        subject: 'BackupRun',
        subjectId: run.id,
        metadata: {
          totalBytes,
          tables: Object.keys(outcome.tableCounts).length,
        },
      })
      .catch((error) =>
        this.logger.warn(`Backup success not audited: ${String(error)}`),
      );
    return done;
  }

  private async fail(
    run: BackupRun,
    folder: string,
    state: { cancelled: boolean },
    error: unknown,
    actor?: BackupActor,
  ): Promise<BackupRun> {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    const failure =
      error instanceof BackupFailure
        ? error
        : new BackupFailure(
            BACKUP_FAILURES.UNEXPECTED,
            String(error instanceof Error ? error.message : error),
          );
    // A cancel kills pg_dump or tar, which then fail on their own: the run was still cancelled.
    const cancelled =
      state.cancelled || failure.code === BACKUP_FAILURES.CANCELLED;
    this.logger.error(
      `Backup run ${run.id} ${cancelled ? 'cancelled' : 'failed'}: ${failure.code} ${failure.message}`,
    );
    const ended = await this.db.backupRun.update({
      where: { id: run.id },
      data: {
        status: cancelled ? 'CANCELLED' : 'FAILED',
        finishedAt: new Date(),
        errorCode: cancelled ? BACKUP_FAILURES.CANCELLED : failure.code,
        errorDetail: failure.message.slice(0, 2000),
      },
    });
    if (!cancelled) {
      await this.audit
        .log({
          userId: actor?.id,
          action: BACKUP_AUDIT.RUN_FAILED,
          subject: 'BackupRun',
          subjectId: run.id,
          metadata: { code: failure.code },
        })
        .catch((e) =>
          this.logger.warn(`Backup failure not audited: ${String(e)}`),
        );
    }
    return ended;
  }

  /**
   * Counts every table and dumps the database in ONE snapshot (`pg_export_snapshot` + `pg_dump --snapshot`): the
   * counts kept with the run are exactly the rows the dump holds, which is what a drill compares against.
   */
  private async dumpDatabase(
    config: BackupConfig,
    turn: BackupTurn,
    path: string,
    state: { child?: ChildProcess },
  ): Promise<Record<string, number>> {
    const client = turn.client;
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
      const snapshot = (
        await client.query<{ id: string }>('SELECT pg_export_snapshot() AS id')
      ).rows[0].id;
      const tables = (
        await client.query<{ name: string }>(
          `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname`,
        )
      ).rows.map((r) => r.name);
      const counts: Record<string, number> = {};
      for (const name of tables) {
        const { rows } = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM public."${name.replace(/"/g, '""')}"`,
        );
        counts[name] = Number(rows[0].n);
      }
      const target = pgTargetOf(config.databaseUrl);
      const result = await runTool(
        pgTool(config, 'pg_dump'),
        [
          ...pgArgs(target),
          '-Fc',
          '-Z9',
          `--snapshot=${snapshot}`,
          '-f',
          path,
          target.database,
        ],
        { env: pgEnv(target), onSpawn: (child) => (state.child = child) },
      );
      state.child = undefined;
      if (result.code !== 0)
        throw new BackupFailure(
          BACKUP_FAILURES.DUMP_FAILED,
          result.stderr || `pg_dump exited ${result.code ?? result.signal}`,
        );
      await this.verifyDump(config, path, tables.length, state);
      return counts;
    } finally {
      await client.query('COMMIT').catch(() => undefined);
    }
  }

  private async verifyDump(
    config: BackupConfig,
    path: string,
    tableCount: number,
    state: { child?: ChildProcess },
  ): Promise<void> {
    const size = (await stat(path)).size;
    if (size < config.minDumpBytes)
      throw new BackupFailure(BACKUP_FAILURES.DUMP_TOO_SMALL, `${size} bytes`);
    const list = await runTool(pgTool(config, 'pg_restore'), ['-l', path], {
      onSpawn: (child) => (state.child = child),
    });
    state.child = undefined;
    if (list.code !== 0)
      throw new BackupFailure(BACKUP_FAILURES.DUMP_UNREADABLE, list.stderr);
    const dataEntries = list.stdout
      .split(/\r?\n/)
      .filter((line) => / TABLE DATA public /.test(line)).length;
    if (dataEntries !== tableCount) {
      throw new BackupFailure(
        BACKUP_FAILURES.DUMP_INCOMPLETE,
        `${dataEntries} tables of data in the dump, ${tableCount} tables counted`,
      );
    }
  }

  /** The uploaded files, as one archive. The folder is resolved first: in production `uploads` is a link. */
  private async archiveUploads(
    config: BackupConfig,
    path: string,
    state: { child?: ChildProcess },
  ): Promise<void> {
    const source = await realpath(config.uploadsDir).catch(() => null);
    // A backup without the uploaded files is not a backup of the system: a broken link or a permission error fails the
    // run (and the alert says so) instead of a database-only "success" retention could keep as the only copy.
    if (!source) {
      throw new BackupFailure(
        BACKUP_FAILURES.UPLOADS_FAILED,
        `uploads folder ${config.uploadsDir} cannot be read`,
      );
    }
    const result = await runTool(
      'tar',
      ['-czf', path, '-C', dirname(source), basename(source)],
      { onSpawn: (child) => (state.child = child) },
    );
    state.child = undefined;
    if (result.code !== 0)
      throw new BackupFailure(
        BACKUP_FAILURES.UPLOADS_FAILED,
        result.stderr || `tar exited ${result.code}`,
      );
  }

  /** Applies the retention rule (`backup-retention.ts`): the files go, the row stays as history. */
  async prune(now: Date = new Date()): Promise<string[]> {
    const config = this.config();
    const turn = await takeBackupTurn(config.databaseUrl);
    if (!turn) {
      this.logger.warn(
        'Retention skipped: the backup system is busy; the next daily run prunes',
      );
      return [];
    }
    try {
      return await this.pruneHoldingTurn(config, now);
    } finally {
      await turn.release();
    }
  }

  private async pruneHoldingTurn(
    config: BackupConfig,
    now: Date,
  ): Promise<string[]> {
    const runs = await this.db.backupRun.findMany({
      where: { status: 'SUCCEEDED', localPrunedAt: null },
      select: {
        id: true,
        kind: true,
        status: true,
        startedAt: true,
        localPrunedAt: true,
        folder: true,
      },
    });
    const ids = localRunsToPrune(runs, now);
    for (const id of ids) {
      const run = runs.find((r) => r.id === id)!;
      await rm(join(config.dir, run.folder), { recursive: true, force: true });
      await this.db.backupRun.update({
        where: { id },
        data: { localPrunedAt: now },
      });
    }
    if (ids.length > 0)
      await this.audit.log({
        action: BACKUP_AUDIT.RUNS_PRUNED,
        subject: 'BackupRun',
        metadata: { runs: ids },
      });
    return ids;
  }

  /** Deletes a MANUAL run (files and row, its drills with it). Daily runs only leave by the retention rule. */
  async deleteManual(
    runId: string,
    confirm: string,
    actor: BackupActor,
  ): Promise<void> {
    const run = await this.db.backupRun.findUnique({ where: { id: runId } });
    if (!run) throw new NotFoundException({ code: BACKUP_ERRORS.NOT_FOUND });
    if (run.kind !== 'MANUAL' || run.status === 'RUNNING')
      throw new ConflictException({ code: BACKUP_ERRORS.NOT_DELETABLE });
    if (confirm.trim() !== run.folder)
      throw new ConflictException({ code: BACKUP_ERRORS.CONFIRM_MISMATCH });
    const turn = await takeBackupTurn(this.config().databaseUrl);
    if (!turn) throw new ConflictException({ code: BACKUP_ERRORS.BUSY });
    try {
      await this.deleteHoldingTurn(run, actor);
    } finally {
      await turn.release();
    }
  }

  private async deleteHoldingTurn(
    seen: BackupRun,
    actor: BackupActor,
  ): Promise<void> {
    // Read again under the turn: what was checked before waiting may have changed.
    const runId = seen.id;
    const run = await this.db.backupRun.findUnique({ where: { id: runId } });
    if (!run) throw new NotFoundException({ code: BACKUP_ERRORS.NOT_FOUND });
    await rm(join(this.config().dir, run.folder), {
      recursive: true,
      force: true,
    });
    await this.db.backupRun.delete({ where: { id: runId } });
    await this.audit.log({
      userId: actor.id,
      action: BACKUP_AUDIT.RUN_DELETED,
      subject: 'BackupRun',
      subjectId: runId,
      metadata: { folder: run.folder, files: run.files },
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });
  }

  /** The dumps deploy.sh (and a person by hand) left in BACKUP_DIR: listed on the screen beside the runs. */
  async looseDumps(): Promise<
    { name: string; bytes: number; modifiedAt: Date }[]
  > {
    const dir = this.config().dir;
    const names = await readdir(dir).catch(() => [] as string[]);
    const out: { name: string; bytes: number; modifiedAt: Date }[] = [];
    for (const name of names) {
      if (!/^(pre-deploy|manual)-.*\.sql\.gz$/.test(name)) continue;
      const info = await stat(join(dir, name)).catch(() => null);
      if (info?.isFile())
        out.push({ name, bytes: info.size, modifiedAt: info.mtime });
    }
    return out.sort((a, b) => b.modifiedAt.getTime() - a.modifiedAt.getTime());
  }
}
