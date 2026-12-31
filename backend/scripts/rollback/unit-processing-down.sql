-- Removes what migration 20261231000000_unit_processing_and_results added. Optional: the old code runs with it in place.
-- Run after the old code is live and after unit-processing-reach-down.sql. When ward-contacts-search-down.sql applies, run
-- it first: the search trigger names the contact columns dropped here.
--
-- LOSES the result history and the ward contacts. The latest result of every petition stays in "ketQuaXuLyKhac". Take a
-- dump first. One DO block, so everything or nothing. The migration's record is removed: the next `prisma migrate
-- deploy` applies it again (existing results become entries without a time).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "permission_template_entries" WHERE "reach" = 'TEAM_CREATED')
     OR EXISTS (SELECT 1 FROM "team_permission_overrides" WHERE "reach" = 'TEAM_CREATED')
     OR EXISTS (SELECT 1 FROM "user_permission_overrides" WHERE "reach" = 'TEAM_CREATED') THEN
    RAISE EXCEPTION 'TEAM_CREATED is still in use: run unit-processing-reach-down.sql first';
  END IF;
  DROP TABLE "petition_result_entries";
  DROP FUNCTION pc02_petition_result_append_only();
  DROP FUNCTION pc02_reconcile_petition_results(timestamp);
  DROP TYPE "PetitionResultSource";
  DROP TABLE "unit_tool_batches";
  ALTER TABLE "petitions" DROP COLUMN "processingTeamId", DROP COLUMN "createdTeamId", DROP COLUMN "ketQuaBaoCaoLuc";
  ALTER TABLE "ward_assignments"
    DROP COLUMN "wardChiefName", DROP COLUMN "wardChiefPhone", DROP COLUMN "wardOfficerName", DROP COLUMN "wardOfficerPhone",
    DROP COLUMN "contactsUpdatedAt", DROP COLUMN "contactsUpdatedById", DROP COLUMN "contactsChangedFields";
  DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261231000000_unit_processing_and_results';
END $$;
