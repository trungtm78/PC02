-- SETS AGAIN what numbering-year-15-12-down.sql took away: the numbering year of every yearly template begins on
-- 15 December (the statement of migration 20261216100000_numbering_year_starts_15_12). Runbook:
-- docs/runbooks/nam-danh-so-15-12.md. The next numbers continue the counter of 2027 where it stopped.
--
-- Run on the VM:
--   cd /home/pc02/current/backend && set -a && . ./.env && set +a \
--     && psql "${DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/rollback/numbering-year-15-12-up.sql
UPDATE "document_number_templates"
SET "counterConfig" = jsonb_set("counterConfig"::jsonb, '{yearStartsOn}', '{"month": 12, "day": 15}'::jsonb),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE ("counterConfig"::jsonb ->> 'resetPeriod') = 'YEARLY'
  AND NOT ("counterConfig"::jsonb ? 'yearStartsOn');

SELECT "documentType", "counterConfig"::jsonb -> 'yearStartsOn' AS "yearStartsOn"
FROM "document_number_templates"
ORDER BY "documentType";
