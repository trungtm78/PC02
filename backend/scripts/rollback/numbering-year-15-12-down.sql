-- WAY BACK of the hotfix 20261216100000_numbering_year_starts_15_12 (runbook: docs/runbooks/nam-danh-so-15-12.md).
--
-- Takes the start day of the numbering year away from every template: the counters go back to the calendar year at
-- once, no deploy, no restart (the engine reads the template at every number). The next numbers continue those of
-- 2026 (`2026-14985`, ...). Numbers `2027-...` already given stay valid and unique; their counter is kept, so on
-- 1 January 2027 the calendar year 2027 continues after them instead of starting again at 1.
--
-- Run on the VM:
--   cd /home/pc02/current/backend && set -a && . ./.env && set +a \
--     && psql "${DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/rollback/numbering-year-15-12-down.sql
UPDATE "document_number_templates"
SET "counterConfig" = ("counterConfig"::jsonb - 'yearStartsOn'),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "counterConfig"::jsonb ? 'yearStartsOn';

SELECT "documentType", "counterConfig"::jsonb -> 'yearStartsOn' AS "yearStartsOn"
FROM "document_number_templates"
ORDER BY "documentType";
