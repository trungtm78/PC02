-- Backups (Quản trị → Sao lưu): runs of the database + uploads backup, restore drills, and the alert state.
-- Only new tables; nothing existing changes. A drill belongs to its run (CASCADE): deleting a manual run deletes its drills.

CREATE TYPE "BackupRunKind" AS ENUM ('DAILY', 'MANUAL');
CREATE TYPE "BackupRunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');
CREATE TYPE "BackupDrillStatus" AS ENUM ('RUNNING', 'PASSED', 'FAILED');

CREATE TABLE "backup_runs" (
    "id" TEXT NOT NULL,
    "kind" "BackupRunKind" NOT NULL,
    "status" "BackupRunStatus" NOT NULL DEFAULT 'RUNNING',
    "triggeredById" TEXT,
    "reason" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "folder" TEXT NOT NULL,
    "files" JSONB NOT NULL DEFAULT '[]',
    "tableCounts" JSONB NOT NULL DEFAULT '{}',
    "totalBytes" BIGINT NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "errorDetail" TEXT,
    "localPrunedAt" TIMESTAMP(3),

    CONSTRAINT "backup_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "backup_runs_status_startedAt_idx" ON "backup_runs"("status", "startedAt");
CREATE INDEX "backup_runs_kind_startedAt_idx" ON "backup_runs"("kind", "startedAt");

CREATE TABLE "backup_drills" (
    "id" TEXT NOT NULL,
    "backupRunId" TEXT NOT NULL,
    "status" "BackupDrillStatus" NOT NULL DEFAULT 'RUNNING',
    "triggeredById" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "databaseName" TEXT NOT NULL,
    "tablesChecked" INTEGER NOT NULL DEFAULT 0,
    "mismatches" JSONB NOT NULL DEFAULT '[]',
    "errorCode" TEXT,
    "errorDetail" TEXT,

    CONSTRAINT "backup_drills_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "backup_drills_startedAt_idx" ON "backup_drills"("startedAt");

ALTER TABLE "backup_drills" ADD CONSTRAINT "backup_drills_backupRunId_fkey" FOREIGN KEY ("backupRunId") REFERENCES "backup_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "backup_alert_state" (
    "id" TEXT NOT NULL,
    "codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lastNotifiedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "backup_alert_state_pkey" PRIMARY KEY ("id")
);
