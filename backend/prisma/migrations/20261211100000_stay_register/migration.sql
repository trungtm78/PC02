-- Suspension register (Sổ Tạm đình chỉ) and discontinuation register (Sổ Đình chỉ). SPEC section 7.1, BR-01, BR-02,
-- BR-25, BR-11, NF-05; review fixes F9, F13.
-- Additive only: new enum types, two new NotificationType values, nine new tables, three nullable columns
-- (`incidents.capDoToiPham`, `incidents.ngayXayRa`, `crimes.defaultSeverity`) and the switch row of the feature.
-- Every relation is RESTRICT except the children of an entry (accused, reviews, changes, batch rows, alert marks).
-- Plain CREATE INDEX (no CONCURRENTLY): Prisma runs a migration in one transaction.
-- Rollback: scripts/rollback/stay-register-down.sql. It keeps the enum types and values, so this migration creates
-- them only when missing and applies again after a rollback.

-- CreateEnum (kept by the rollback, so created only when missing)
DO $$ BEGIN
    CREATE TYPE "StayRegisterKind" AS ENUM ('SUSPENSION', 'DISCONTINUATION');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum (kept by the rollback, so created only when missing)
DO $$ BEGIN
    CREATE TYPE "StayRecordKind" AS ENUM ('INCIDENT', 'CASE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum (kept by the rollback, so created only when missing)
DO $$ BEGIN
    CREATE TYPE "StaySource" AS ENUM ('MANUAL', 'EXCEL', 'FROM_INCIDENT', 'FROM_CASE', 'LEGACY');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum (kept by the rollback, so created only when missing)
DO $$ BEGIN
    CREATE TYPE "StayEntryStatus" AS ENUM ('ACTIVE', 'RESTORED', 'EXPIRED', 'MOVED_TO_DISCONTINUATION', 'MERGED', 'RECONCILED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum (kept by the rollback, so created only when missing)
DO $$ BEGIN
    CREATE TYPE "StayLimitationMode" AS ENUM ('BY_OCCURRENCE', 'PROVISIONAL', 'MANUAL', 'NOT_APPLICABLE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum (kept by the rollback, so created only when missing)
DO $$ BEGIN
    CREATE TYPE "StayReviewPeriod" AS ENUM ('MONTH', 'HALF_YEAR', 'YEAR');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum (kept by the rollback, so created only when missing)
DO $$ BEGIN
    CREATE TYPE "StayAlertLevel" AS ENUM ('NONE', 'GREEN', 'YELLOW', 'RED', 'EXPIRED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum (kept by the rollback, so created only when missing)
DO $$ BEGIN
    CREATE TYPE "StayImportKind" AS ENUM ('EXCEL', 'LEGACY');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum (kept by the rollback, so created only when missing)
DO $$ BEGIN
    CREATE TYPE "StayImportRowAction" AS ENUM ('ADDED', 'UPDATED', 'SKIPPED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AlterEnum (IF NOT EXISTS: the rollback never removes enum values)
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'STAY_ALERT_LEVEL';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'STAY_ALERT_DIGEST';

-- AlterTable
ALTER TABLE "crimes" ADD COLUMN     "defaultSeverity" "CapDoToiPham";

-- AlterTable
ALTER TABLE "incidents" ADD COLUMN     "capDoToiPham" "CapDoToiPham",
ADD COLUMN     "ngayXayRa" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "stay_entries" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "register" "StayRegisterKind" NOT NULL,
    "recordKind" "StayRecordKind" NOT NULL,
    "incidentId" TEXT,
    "caseId" TEXT,
    "source" "StaySource" NOT NULL,
    "importBatchId" TEXT,
    "sequenceNo" INTEGER NOT NULL DEFAULT 1,
    "status" "StayEntryStatus" NOT NULL DEFAULT 'ACTIVE',
    "previousStatus" TEXT,
    "previousInvestigationPhase" "CaseInvestigationPhase",
    "crimeId" TEXT,
    "crimeAbbreviation" TEXT,
    "content" TEXT,
    "receivedOn" DATE,
    "occurredOn" DATE,
    "severity" "CapDoToiPham",
    "assignmentDecisionNumber" TEXT,
    "assignmentDecisionDate" DATE,
    "prosecutionDecisionNumber" TEXT,
    "prosecutionDecisionDate" DATE,
    "decisionNumber" TEXT,
    "decisionDate" DATE,
    "reasonCodes" TEXT[],
    "legalBasisClause" TEXT,
    "legalBasisContent" TEXT,
    "limitationEndsOn" DATE,
    "limitationMode" "StayLimitationMode" NOT NULL DEFAULT 'BY_OCCURRENCE',
    "limitationAdjustReason" TEXT,
    "fileStatusId" TEXT,
    "resolutionResultId" TEXT,
    "assignedTeamId" TEXT,
    "custodyOfficerId" TEXT,
    "custodyOfficerName" TEXT,
    "missingInfo" BOOLEAN NOT NULL DEFAULT false,
    "missingDecision" BOOLEAN NOT NULL DEFAULT false,
    "officerUnassigned" BOOLEAN NOT NULL DEFAULT false,
    "divergesFromRecord" BOOLEAN NOT NULL DEFAULT false,
    "everLinked" BOOLEAN NOT NULL DEFAULT false,
    "expiryConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "restoreDecisionNumber" TEXT,
    "restoreDecisionDate" DATE,
    "restoreBasis" TEXT,
    "restoreResult" TEXT,
    "expiryDecisionNumber" TEXT,
    "expiryDecisionDate" DATE,
    "expiryResult" TEXT,
    "expiryReason" TEXT,
    "endedAt" TIMESTAMP(3),
    "endSnapshot" JSONB,
    "recordSnapshot" JSONB,
    "mergeSnapshot" JSONB,
    "previousEntryId" TEXT,
    "mergedIntoId" TEXT,
    "alertGeneration" INTEGER NOT NULL DEFAULT 0,
    "alertedLevel" "StayAlertLevel" NOT NULL DEFAULT 'NONE',
    "requestKey" TEXT,
    "archivedAt" TIMESTAMP(3),
    "archivedById" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stay_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_entry_accused" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "birthYear" INTEGER,
    "prosecutionDecisionNumber" TEXT,
    "prosecutionDecisionDate" DATE,
    "stayDecisionNumber" TEXT,
    "stayDecisionDate" DATE,
    "subjectId" TEXT,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stay_entry_accused_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_entry_reviews" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "reviewedOn" DATE NOT NULL,
    "period" "StayReviewPeriod" NOT NULL,
    "conclusionId" TEXT,
    "content" TEXT,
    "correctsReviewId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stay_entry_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_entry_changes" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "field" TEXT,
    "oldValue" JSONB,
    "newValue" JSONB,
    "reason" TEXT,
    "changedById" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stay_entry_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_import_batches" (
    "id" TEXT NOT NULL,
    "kind" "StayImportKind" NOT NULL,
    "register" "StayRegisterKind",
    "fileName" TEXT,
    "fileHash" TEXT,
    "sheetName" TEXT,
    "addedCount" INTEGER NOT NULL DEFAULT 0,
    "updatedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMP(3),
    "undoneById" TEXT,

    CONSTRAINT "stay_import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_import_batch_rows" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "action" "StayImportRowAction" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stay_import_batch_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_import_previews" (
    "id" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stay_import_previews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_code_counters" (
    "id" TEXT NOT NULL,
    "register" "StayRegisterKind" NOT NULL,
    "year" INTEGER NOT NULL,
    "lastNumber" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stay_code_counters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_alert_sent" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "levelGeneration" INTEGER NOT NULL,
    "level" "StayAlertLevel" NOT NULL,
    "recipientId" TEXT NOT NULL,
    "repeatSequence" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stay_alert_sent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stay_entries_code_key" ON "stay_entries"("code");

-- CreateIndex
CREATE UNIQUE INDEX "stay_entries_previousEntryId_key" ON "stay_entries"("previousEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "stay_entries_requestKey_key" ON "stay_entries"("requestKey");

-- CreateIndex
CREATE INDEX "stay_entries_register_status_idx" ON "stay_entries"("register", "status");

-- CreateIndex
CREATE INDEX "stay_entries_assignedTeamId_register_idx" ON "stay_entries"("assignedTeamId", "register");

-- CreateIndex
CREATE INDEX "stay_entries_custodyOfficerId_idx" ON "stay_entries"("custodyOfficerId");

-- CreateIndex
CREATE INDEX "stay_entries_incidentId_idx" ON "stay_entries"("incidentId");

-- CreateIndex
CREATE INDEX "stay_entries_caseId_idx" ON "stay_entries"("caseId");

-- CreateIndex
CREATE INDEX "stay_entries_importBatchId_idx" ON "stay_entries"("importBatchId");

-- CreateIndex
CREATE INDEX "stay_entries_mergedIntoId_idx" ON "stay_entries"("mergedIntoId");

-- CreateIndex
CREATE INDEX "stay_entries_crimeId_idx" ON "stay_entries"("crimeId");

-- CreateIndex
CREATE INDEX "stay_entries_limitationEndsOn_idx" ON "stay_entries"("limitationEndsOn");

-- CreateIndex
CREATE INDEX "stay_entries_decisionDate_idx" ON "stay_entries"("decisionDate");

-- CreateIndex
CREATE INDEX "stay_entry_accused_entryId_position_idx" ON "stay_entry_accused"("entryId", "position");

-- CreateIndex
CREATE INDEX "stay_entry_accused_subjectId_idx" ON "stay_entry_accused"("subjectId");

-- CreateIndex
CREATE INDEX "stay_entry_reviews_entryId_reviewedOn_idx" ON "stay_entry_reviews"("entryId", "reviewedOn");

-- CreateIndex
CREATE INDEX "stay_entry_reviews_correctsReviewId_idx" ON "stay_entry_reviews"("correctsReviewId");

-- CreateIndex
CREATE INDEX "stay_entry_changes_entryId_changedAt_idx" ON "stay_entry_changes"("entryId", "changedAt");

-- CreateIndex
CREATE INDEX "stay_import_batches_createdById_createdAt_idx" ON "stay_import_batches"("createdById", "createdAt");

-- CreateIndex
CREATE INDEX "stay_import_batch_rows_entryId_idx" ON "stay_import_batch_rows"("entryId");

-- CreateIndex
CREATE UNIQUE INDEX "stay_import_batch_rows_batchId_entryId_key" ON "stay_import_batch_rows"("batchId", "entryId");

-- CreateIndex
CREATE INDEX "stay_import_previews_createdById_expiresAt_idx" ON "stay_import_previews"("createdById", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "stay_code_counters_register_year_key" ON "stay_code_counters"("register", "year");

-- CreateIndex
CREATE INDEX "stay_alert_sent_recipientId_idx" ON "stay_alert_sent"("recipientId");

-- CreateIndex
CREATE UNIQUE INDEX "stay_alert_sent_entryId_levelGeneration_recipientId_repeatS_key" ON "stay_alert_sent"("entryId", "levelGeneration", "recipientId", "repeatSequence");

-- AddForeignKey
ALTER TABLE "stay_entries" ADD CONSTRAINT "stay_entries_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "incidents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entries" ADD CONSTRAINT "stay_entries_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entries" ADD CONSTRAINT "stay_entries_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "stay_import_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entries" ADD CONSTRAINT "stay_entries_crimeId_fkey" FOREIGN KEY ("crimeId") REFERENCES "crimes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entries" ADD CONSTRAINT "stay_entries_fileStatusId_fkey" FOREIGN KEY ("fileStatusId") REFERENCES "directories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entries" ADD CONSTRAINT "stay_entries_resolutionResultId_fkey" FOREIGN KEY ("resolutionResultId") REFERENCES "directories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entries" ADD CONSTRAINT "stay_entries_assignedTeamId_fkey" FOREIGN KEY ("assignedTeamId") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entries" ADD CONSTRAINT "stay_entries_custodyOfficerId_fkey" FOREIGN KEY ("custodyOfficerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entries" ADD CONSTRAINT "stay_entries_previousEntryId_fkey" FOREIGN KEY ("previousEntryId") REFERENCES "stay_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entries" ADD CONSTRAINT "stay_entries_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "stay_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entries" ADD CONSTRAINT "stay_entries_archivedById_fkey" FOREIGN KEY ("archivedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entries" ADD CONSTRAINT "stay_entries_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entry_accused" ADD CONSTRAINT "stay_entry_accused_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "stay_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entry_accused" ADD CONSTRAINT "stay_entry_accused_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entry_reviews" ADD CONSTRAINT "stay_entry_reviews_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "stay_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entry_reviews" ADD CONSTRAINT "stay_entry_reviews_conclusionId_fkey" FOREIGN KEY ("conclusionId") REFERENCES "directories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entry_reviews" ADD CONSTRAINT "stay_entry_reviews_correctsReviewId_fkey" FOREIGN KEY ("correctsReviewId") REFERENCES "stay_entry_reviews"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entry_reviews" ADD CONSTRAINT "stay_entry_reviews_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entry_changes" ADD CONSTRAINT "stay_entry_changes_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "stay_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_entry_changes" ADD CONSTRAINT "stay_entry_changes_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_import_batches" ADD CONSTRAINT "stay_import_batches_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_import_batches" ADD CONSTRAINT "stay_import_batches_undoneById_fkey" FOREIGN KEY ("undoneById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_import_batch_rows" ADD CONSTRAINT "stay_import_batch_rows_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "stay_import_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_import_batch_rows" ADD CONSTRAINT "stay_import_batch_rows_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "stay_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_import_previews" ADD CONSTRAINT "stay_import_previews_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_alert_sent" ADD CONSTRAINT "stay_alert_sent_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "stay_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_alert_sent" ADD CONSTRAINT "stay_alert_sent_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules Prisma cannot express (schema.prisma documents them above `model StayEntry`). This section is idempotent: the
-- database specs apply it again on a database built by `prisma db push`, which cannot create it.

-- BR-02: at most one ACTIVE entry per (register, incident) and per (register, case). Two separate partial indexes.
CREATE UNIQUE INDEX IF NOT EXISTS "stay_entries_one_active_incident" ON "stay_entries" ("register", "incidentId")
    WHERE "status" = 'ACTIVE' AND "incidentId" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "stay_entries_one_active_case" ON "stay_entries" ("register", "caseId")
    WHERE "status" = 'ACTIVE' AND "caseId" IS NOT NULL;

-- The record kind matches the record key: an INCIDENT entry carries no case key, a CASE entry no incident key.
ALTER TABLE "stay_entries" DROP CONSTRAINT IF EXISTS "stay_entries_record_kind_matches_key",
    ADD CONSTRAINT "stay_entries_record_kind_matches_key"
    CHECK (("recordKind" = 'INCIDENT' AND "caseId" IS NULL) OR ("recordKind" = 'CASE' AND "incidentId" IS NULL));

-- One of the two record keys, or neither (an entry entered by hand that is not linked yet).
ALTER TABLE "stay_entries" DROP CONSTRAINT IF EXISTS "stay_entries_at_most_one_record",
    ADD CONSTRAINT "stay_entries_at_most_one_record"
    CHECK (num_nonnulls("incidentId", "caseId") <= 1);

-- BR-01: the discontinuation register takes cases only.
ALTER TABLE "stay_entries" DROP CONSTRAINT IF EXISTS "stay_entries_discontinuation_takes_cases",
    ADD CONSTRAINT "stay_entries_discontinuation_takes_cases"
    CHECK ("register" <> 'DISCONTINUATION' OR "recordKind" = 'CASE');

-- An entry is never merged into, nor continued from, itself.
ALTER TABLE "stay_entries" DROP CONSTRAINT IF EXISTS "stay_entries_not_merged_into_self",
    ADD CONSTRAINT "stay_entries_not_merged_into_self"
    CHECK ("mergedIntoId" IS NULL OR "mergedIntoId" <> "id");
ALTER TABLE "stay_entries" DROP CONSTRAINT IF EXISTS "stay_entries_not_continuing_self",
    ADD CONSTRAINT "stay_entries_not_continuing_self"
    CHECK ("previousEntryId" IS NULL OR "previousEntryId" <> "id");

-- The switch of the registers, OFF until an administrator turns it on. A flag with no row reads as ON
-- (FeatureFlagsService.isEnabled is default-allow), so the row is inserted explicitly. It drives the menu, the screens
-- and the routes of the two registers only; entries still open and close with the status of their records (BR-26).
INSERT INTO "feature_flags" ("key","label","description","enabled","domain","rolloutPct","updatedAt")
VALUES ('stay-register','Sổ Tạm đình chỉ / Sổ Đình chỉ','Sổ theo dõi các lần tạm đình chỉ, đình chỉ Vụ việc và Vụ án: nhập tay, nhập Excel, chuyển từ hồ sơ, phục hồi, thời hiệu và cảnh báo',FALSE,'case-domain',100,CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
