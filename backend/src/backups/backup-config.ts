import { join } from 'node:path';

/**
 * Where the backup system reads and writes, from the environment. Production defaults; the database specs point every
 * path at a temporary folder and the database at the local scratch one.
 *  - BACKUP_DIR: the folder of the runs (production: /var/backups/pc02, owned by pc02, mode 700; deploy.sh writes its
 *    pre-deploy dumps there too).
 *  - BACKUP_PG_BIN: folder of pg_dump/pg_restore when they are not on PATH (CI: the client matching the server).
 *  - BACKUP_UPLOADS_DIR: the uploaded files (production: the release's `uploads`, a link to shared/uploads).
 *  - BACKUP_MIN_DUMP_BYTES: a smaller dump is a failure (deploy.sh's rule: a real dump of this database is ~190 MB).
 */
export interface BackupConfig {
  dir: string;
  pgBin: string;
  uploadsDir: string;
  databaseUrl: string;
  minDumpBytes: number;
}

export function readBackupConfig(
  env: NodeJS.ProcessEnv = process.env,
): BackupConfig {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl)
    throw new Error('DATABASE_URL is required by the backup system');
  return {
    dir: env.BACKUP_DIR || '/var/backups/pc02',
    pgBin: env.BACKUP_PG_BIN || '',
    uploadsDir: env.BACKUP_UPLOADS_DIR || join(process.cwd(), 'uploads'),
    databaseUrl,
    minDumpBytes: Number(env.BACKUP_MIN_DUMP_BYTES || 1024 * 1024),
  };
}

/** The pieces of a connection URL the PostgreSQL tools take; the password goes in the environment, never argv. */
export interface PgTarget {
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
}

export function pgTargetOf(url: string, database?: string): PgTarget {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: u.port || '5432',
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: database ?? decodeURIComponent(u.pathname.replace(/^\//, '')),
  };
}

/** The same URL on another database, query string (schema, sslmode) dropped. */
export function urlForDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  u.search = '';
  return u.toString();
}

export function pgTool(
  config: BackupConfig,
  tool: 'pg_dump' | 'pg_restore',
): string {
  const exe = process.platform === 'win32' ? `${tool}.exe` : tool;
  return config.pgBin ? join(config.pgBin, exe) : exe;
}

export function pgArgs(target: PgTarget): string[] {
  return [
    '-h',
    target.host,
    '-p',
    target.port,
    '-U',
    target.user,
    '--no-password',
  ];
}

export function pgEnv(target: PgTarget): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PGPASSWORD: target.password,
    PGDATABASE: target.database,
  };
}
