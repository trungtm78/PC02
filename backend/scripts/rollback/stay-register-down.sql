-- Rollback of migration 20261211100000_stay_register (suspension and discontinuation registers).
-- SPEC NF-05, AC-88; review fix F13.
--
-- Run it in ONE transaction, after the application code that uses the registers is gone:
--   psql "$DATABASE_URL" --single-transaction -v ON_ERROR_STOP=1 -f scripts/rollback/stay-register-down.sql
-- then deploy again (`prisma migrate deploy`) whenever the registers come back: the record of the migration is removed
-- here, so Prisma applies it again.
--
-- What it removes: the nine register tables, the columns `incidents.capDoToiPham`, `incidents.ngayXayRa`,
-- `crimes.defaultSeverity`, and the `stay-register` row of `feature_flags`.
-- What it keeps: every enum type and enum value (PostgreSQL cannot drop an enum value that rows may still use; the
-- migration creates them only when missing, so it applies again after this script).
--
-- It REFUSES to run (and changes nothing) once people have typed data into the registers: an entry entered by hand
-- (MANUAL) or imported from a workbook (EXCEL), or any review row. Entries opened from a record's status change and
-- entries loaded from existing records can be rebuilt from the records, so they do not stop it. Once the registers are
-- in use, the way back is to turn the `stay-register` switch off (the data stays) and export the registers in full
-- before anything is removed.

LOCK TABLE "stay_entries", "stay_entry_reviews" IN ACCESS EXCLUSIVE MODE;

DO $$
DECLARE
    typed_in BIGINT;
    reviews  BIGINT;
BEGIN
    SELECT count(*) INTO typed_in FROM "stay_entries" WHERE "source" IN ('MANUAL', 'EXCEL');
    SELECT count(*) INTO reviews FROM "stay_entry_reviews";
    IF typed_in > 0 OR reviews > 0 THEN
        RAISE EXCEPTION 'STAY_REGISTER_IN_USE: % register entries entered by hand or imported, % review rows', typed_in, reviews
            USING HINT = 'Turn the stay-register feature flag off instead (the data stays) and export the registers in full first.';
    END IF;
END $$;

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

ALTER TABLE "incidents" DROP COLUMN "capDoToiPham", DROP COLUMN "ngayXayRa";

ALTER TABLE "crimes" DROP COLUMN "defaultSeverity";

DELETE FROM "feature_flags" WHERE "key" = 'stay-register';

-- Prisma's record of the migration: without it `prisma migrate deploy` applies the migration again. A database built
-- by `prisma db push` has no such table.
DO $$
BEGIN
    IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
        DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261211100000_stay_register';
    END IF;
END $$;
