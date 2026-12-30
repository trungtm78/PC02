-- Processing unit and creating unit of a petition, append-only history of its processing result, tool batches, and the
-- contacts of a ward request (docs/spec/SPEC.md: BR-01, BR-02, BR-08..BR-12, BR-21, BR-22, BR-27).
--
-- Only adds. Existing petitions keep `updatedAt` (no optimistic-lock conflict for an open form) and the search trigger
-- does not fire (it listens to other columns).
-- Rollback: scripts/rollback/unit-processing-reach-down.sql BEFORE the old code starts, unit-processing-down.sql after.

CREATE TYPE "PetitionResultSource" AS ENUM ('POPUP', 'FORM', 'CREATE', 'IMPORT', 'LEGACY');

ALTER TABLE "petitions"
  ADD COLUMN "processingTeamId" TEXT,
  ADD COLUMN "createdTeamId" TEXT,
  ADD COLUMN "ketQuaBaoCaoLuc" TIMESTAMP(3);

ALTER TABLE "petitions"
  ADD CONSTRAINT "petitions_processingTeamId_fkey" FOREIGN KEY ("processingTeamId") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "petitions_createdTeamId_fkey" FOREIGN KEY ("createdTeamId") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "petition_result_entries" (
  "id" TEXT NOT NULL,
  "petitionId" TEXT NOT NULL,
  "seq" INTEGER NOT NULL,
  "content" TEXT NOT NULL,
  "reportedAt" TIMESTAMP(3),
  "source" "PetitionResultSource" NOT NULL,
  "enteredById" TEXT,
  "enteredTeamId" TEXT,
  "requestKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "petition_result_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "petition_result_entries_petitionId_fkey" FOREIGN KEY ("petitionId") REFERENCES "petitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "petition_result_entries_enteredById_fkey" FOREIGN KEY ("enteredById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "petition_result_entries_enteredTeamId_fkey" FOREIGN KEY ("enteredTeamId") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "petition_result_entries_petitionId_seq_key" ON "petition_result_entries"("petitionId", "seq");
CREATE UNIQUE INDEX "petition_result_entries_petitionId_requestKey_key" ON "petition_result_entries"("petitionId", "requestKey");
CREATE INDEX "petition_result_entries_enteredById_idx" ON "petition_result_entries"("enteredById");
CREATE INDEX "petition_result_entries_enteredTeamId_idx" ON "petition_result_entries"("enteredTeamId");

CREATE TABLE "unit_tool_batches" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "items" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revertedAt" TIMESTAMP(3),
  CONSTRAINT "unit_tool_batches_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "unit_tool_batches_kind_createdAt_idx" ON "unit_tool_batches"("kind", "createdAt");

ALTER TABLE "ward_assignments"
  ADD COLUMN "wardChiefName" TEXT,
  ADD COLUMN "wardChiefPhone" TEXT,
  ADD COLUMN "wardOfficerName" TEXT,
  ADD COLUMN "wardOfficerPhone" TEXT,
  ADD COLUMN "contactsUpdatedAt" TIMESTAMP(3),
  ADD COLUMN "contactsUpdatedById" TEXT,
  ADD COLUMN "contactsChangedFields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ward_assignments"
  ADD CONSTRAINT "ward_assignments_contactsUpdatedById_fkey" FOREIGN KEY ("contactsUpdatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- TRIGGER-SECTION
-- An entry is final (BR-08): no role corrects or removes one, a mistake is followed by a new entry. The only change let
-- through is the database emptying the author or the unit when that account or team is deleted.
CREATE OR REPLACE FUNCTION pc02_petition_result_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (NEW."enteredById" IS NULL OR NEW."enteredById" IS NOT DISTINCT FROM OLD."enteredById")
     AND (NEW."enteredTeamId" IS NULL OR NEW."enteredTeamId" IS NOT DISTINCT FROM OLD."enteredTeamId")
     AND (to_jsonb(NEW) - 'enteredById' - 'enteredTeamId') = (to_jsonb(OLD) - 'enteredById' - 'enteredTeamId') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'PETITION_RESULT_APPEND_ONLY' USING ERRCODE = 'restrict_violation';
END $$;
DROP TRIGGER IF EXISTS pc02_petition_result_append_only ON "petition_result_entries";
CREATE TRIGGER pc02_petition_result_append_only
  BEFORE UPDATE OR DELETE ON "petition_result_entries"
  FOR EACH ROW EXECUTE FUNCTION pc02_petition_result_append_only();

-- Brings history and creating unit up to date with what was written past the application (this migration, and the old
-- code still running between the migration and the restart: AC-64). Idempotent.
--   entries_added  petitions whose current result is not their latest entry: the result becomes one more entry, with
--                  no time and no author, because neither is known (BR-12);
--   creators_set   petitions created since `since` without a creating unit, entered by somebody who belongs to exactly
--                  ONE unit. A unit is a team with a parent, or a ward's: the root team is none (BR-01).
CREATE OR REPLACE FUNCTION pc02_reconcile_petition_results(since timestamp DEFAULT '-infinity')
RETURNS TABLE (entries_added integer, creators_set integer)
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "petition_result_entries" ("id", "petitionId", "seq", "content", "source")
  SELECT gen_random_uuid()::text, p."id", coalesce(last."seq", 0) + 1, p."ketQuaXuLyKhac", 'LEGACY'
  FROM "petitions" p
  LEFT JOIN LATERAL (
    SELECT e."seq", e."content" FROM "petition_result_entries" e
    WHERE e."petitionId" = p."id" ORDER BY e."seq" DESC LIMIT 1
  ) last ON true
  WHERE btrim(coalesce(p."ketQuaXuLyKhac", ''), E' \t\r\n') <> ''
    AND last."content" IS DISTINCT FROM p."ketQuaXuLyKhac";
  GET DIAGNOSTICS entries_added = ROW_COUNT;

  WITH unit_of AS (
    SELECT ut."userId", min(ut."teamId") AS "teamId"
    FROM "user_teams" ut JOIN "teams" t ON t."id" = ut."teamId"
    WHERE t."parentId" IS NOT NULL OR t."wardId" IS NOT NULL
    GROUP BY ut."userId" HAVING count(DISTINCT ut."teamId") = 1
  )
  UPDATE "petitions" p SET "createdTeamId" = u."teamId"
  FROM unit_of u
  WHERE p."enteredById" = u."userId" AND p."createdTeamId" IS NULL AND p."createdAt" >= since;
  GET DIAGNOSTICS creators_set = ROW_COUNT;
  RETURN NEXT;
END $$;
-- END-TRIGGER-SECTION

SELECT * FROM pc02_reconcile_petition_results();

CREATE INDEX IF NOT EXISTS "petitions_processingTeamId_idx" ON "petitions"("processingTeamId");
CREATE INDEX IF NOT EXISTS "petitions_createdTeamId_idx" ON "petitions"("createdTeamId");
CREATE INDEX IF NOT EXISTS "petitions_ketQuaBaoCaoLuc_idx" ON "petitions"("ketQuaBaoCaoLuc");
