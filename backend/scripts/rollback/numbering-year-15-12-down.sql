-- WAY BACK of the numbering year that begins on 15/12 (runbook: docs/runbooks/nam-danh-so-15-12.md).
--
-- The quickest way needs no SSH: on "Cấu hình hệ thống" set "Ngày bắt đầu năm đánh số chứng từ" to 01/01.
-- This script does the same from the VM, and also takes the key the hotfix of 16/12/2026 left on the templates, so
-- the way back holds whatever code runs (the code since the setting reads the setting; the code before it read the
-- templates).
--
-- Effect at the next number, no deploy, no restart: numbers go back to the calendar year and continue those of 2026
-- (`2026-14985`, ...). Numbers `2027-...` already given stay valid and unique; their counter is kept, so on
-- 1 January 2027 the calendar year 2027 continues after them instead of starting again at 1.
--
-- Run on the VM:
--   cd /home/pc02/current/backend && set -a && . ./.env && set +a \
--     && psql "${DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/rollback/numbering-year-15-12-down.sql
UPDATE "system_settings"
SET "value" = '01/01', "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'NAM_DANH_SO_BAT_DAU';

UPDATE "document_number_templates"
SET "counterConfig" = ("counterConfig"::jsonb - 'yearStartsOn'),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "counterConfig"::jsonb ? 'yearStartsOn';

SELECT 'setting' AS "where", "value" FROM "system_settings" WHERE "key" = 'NAM_DANH_SO_BAT_DAU'
UNION ALL
SELECT 'templates with the old key', count(*)::text FROM "document_number_templates"
WHERE "counterConfig"::jsonb ? 'yearStartsOn';
