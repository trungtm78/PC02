-- Rollback of migration 20261211100000_stay_register (suspension and discontinuation registers).
-- SPEC NF-05, AC-88; review fix F13.
--
-- Run it after the application code that uses the registers is gone, for example:
--   psql "$DATABASE_URL" -f scripts/rollback/stay-register-down.sql
-- then deploy again (`prisma migrate deploy`) whenever the registers come back: the record of the migration is removed
-- here, so Prisma applies it again.
--
-- The whole script is ONE `DO` block, and a `DO` block is one transaction: the refusal and the removals succeed or fail
-- together, whatever flags psql is given (autocommit, no ON_ERROR_STOP, inside an outer transaction or not).
--
-- What it removes: the nine register tables, the columns `incidents.capDoToiPham`, `incidents.ngayXayRa`,
-- `crimes.defaultSeverity`, the `stay-register` row of `feature_flags`, and the "search every column" shadows of the
-- registers (migration 20261213130000_tim_kiem_stay_register): the team columns, trigger and trigger functions. The
-- records of that search migration and of every newer one are removed too: each search migration re-creates the
-- triggers of all tables, so applying this one again after a newer one would leave the older definitions in place.
-- The record of the offence-date backfill (20261213110000) is removed as well: it copied `fromDate` into the column
-- this script drops, so the next deploy must copy it again.
-- What it keeps: every enum type and enum value (PostgreSQL cannot drop an enum value that rows may still use; the
-- migration creates them only when missing, so it applies again after this script).
--
-- It REFUSES to run (and changes nothing) once people have typed data in that the removal would lose:
--   - an entry entered by hand (MANUAL) or imported from a workbook (EXCEL), or any review row (F13);
--   - an incident with a crime gravity (`capDoToiPham`), which is typed on the incident form and exists nowhere else;
--   - an incident with an offence day (`ngayXayRa`) that is NOT a copy of `fromDate`: migration
--     20261213110000_incident_offence_date_backfill copied `fromDate` into `ngayXayRa`, and `fromDate` stays after this
--     script, so an offence day equal to `fromDate` loses nothing. One typed with no `fromDate`, or a different one,
--     exists nowhere else and stops it.
-- Entries opened from a record's status change and entries loaded from existing records can be rebuilt from the
-- records, so they do not stop it. `crimes.defaultSeverity` does not stop it either: it is catalogue data an
-- administrator or the seed sets and can set again. Once the registers are in use, the way back is to turn the
-- `stay-register` switch off (the data stays) and export the registers in full before anything is removed.

DO $$
DECLARE
    typed_in  BIGINT;
    reviews   BIGINT;
    incidents BIGINT;
BEGIN
    LOCK TABLE "stay_entries", "stay_entry_reviews", "incidents" IN ACCESS EXCLUSIVE MODE;

    SELECT count(*) INTO typed_in FROM "stay_entries" WHERE "source" IN ('MANUAL', 'EXCEL');
    SELECT count(*) INTO reviews FROM "stay_entry_reviews";
    SELECT count(*) INTO incidents FROM "incidents"
     WHERE "capDoToiPham" IS NOT NULL
        OR ("ngayXayRa" IS NOT NULL AND "ngayXayRa" IS DISTINCT FROM "fromDate");
    IF typed_in > 0 OR reviews > 0 OR incidents > 0 THEN
        RAISE EXCEPTION 'STAY_REGISTER_IN_USE: % register entries entered by hand or imported, % review rows, % incidents with a crime gravity or an offence day that `fromDate` does not hold',
            typed_in, reviews, incidents
            USING HINT = 'Turn the stay-register feature flag off instead (the data stays) and export the registers in full first.';
    END IF;

    DROP TABLE
        "stay_alert_sent",
        "stay_code_counters",
        "stay_import_previews",
        "stay_import_batch_rows",
        "stay_entry_changes",
        "stay_entry_reviews",
        "stay_entry_accused",
        "stay_entries",
        "stay_import_batches";

    -- The trigger on teams goes before the columns it sets, or every later write to a team would fail.
    DROP TRIGGER IF EXISTS pc02_tim_kiem_teams ON "teams";
    DROP FUNCTION IF EXISTS
        pc02_dat_tim_kiem_stay_entries(),
        pc02_dat_tim_kiem_stay_entry_accused(),
        pc02_dat_tim_kiem_teams();
    ALTER TABLE "teams" DROP COLUMN IF EXISTS "name_bd", DROP COLUMN IF EXISTS "tim_kiem_bd";

    ALTER TABLE "incidents" DROP COLUMN "capDoToiPham", DROP COLUMN "ngayXayRa";

    ALTER TABLE "crimes" DROP COLUMN "defaultSeverity";

    DELETE FROM "feature_flags" WHERE "key" = 'stay-register';

    -- Prisma's records of the migrations: without them `prisma migrate deploy` applies them again. A database
    -- built by `prisma db push` has no such table. The offence-date backfill is listed because its DATA effect dies
    -- with the column it filled: with its record kept, the second deploy would build `ngayXayRa` empty and never copy
    -- `fromDate` into it again (Task 105: 93 incidents before, 0 after). The settings, directories and row-click
    -- migrations only insert rows this script never deletes, so their records stay.
    IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
        DELETE FROM "_prisma_migrations"
         WHERE "migration_name" IN (
                   '20261211100000_stay_register',
                   '20261213110000_incident_offence_date_backfill'
               )
            OR ("migration_name" >= '20261213130000' AND "migration_name" LIKE '%\_tim\_kiem\_%');
    END IF;
END $$;
