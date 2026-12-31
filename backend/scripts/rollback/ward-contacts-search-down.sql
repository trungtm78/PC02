-- Removes what migration 20261231120000_tim_kiem_ward_contacts added: the search of the ward contacts. Optional: the old
-- code runs with it in place. Run after the old code is live, and before unit-processing-down.sql (which drops the
-- columns this trigger reads). Nothing typed is lost: the two columns are copies made by the trigger. The other tables
-- the migration names already had the same functions and triggers. The migration's record is removed: the next
-- `prisma migrate deploy` applies it again.
BEGIN;
CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_ward_assignments() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."summary_bd" := ' ' || f_bo_dau(NEW."summary");
  NEW."crime_other_bd" := ' ' || f_bo_dau(NEW."crimeOther");
  NEW."place_bd" := ' ' || f_bo_dau(NEW."place");
  NEW."entry_officer_name_bd" := ' ' || f_bo_dau(NEW."entryOfficerName");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."code", NEW."summary", NEW."crimeOther", NEW."place", NEW."entryOfficerName"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_ward_assignments: %', SQLERRM;
  NEW."summary_bd" := NULL;
  NEW."crime_other_bd" := NULL;
  NEW."place_bd" := NULL;
  NEW."entry_officer_name_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_ward_assignments ON "ward_assignments";
CREATE TRIGGER pc02_tim_kiem_ward_assignments
  BEFORE INSERT OR UPDATE OF "code", "summary", "crimeOther", "place", "entryOfficerName" ON "ward_assignments"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_ward_assignments();
DROP INDEX IF EXISTS "ward_assignments_ward_chief_name_bd_trgm";
DROP INDEX IF EXISTS "ward_assignments_ward_officer_name_bd_trgm";
ALTER TABLE "ward_assignments" DROP COLUMN IF EXISTS "ward_chief_name_bd", DROP COLUMN IF EXISTS "ward_officer_name_bd";
-- The contacts leave the "every column" copy too.
UPDATE "ward_assignments" SET "summary" = "summary" WHERE "wardChiefName" IS NOT NULL OR "wardChiefPhone" IS NOT NULL OR "wardOfficerName" IS NOT NULL OR "wardOfficerPhone" IS NOT NULL;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261231120000_tim_kiem_ward_contacts';
COMMIT;
