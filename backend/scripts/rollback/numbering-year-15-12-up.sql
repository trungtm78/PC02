-- SETS AGAIN what numbering-year-15-12-down.sql took away: the numbering year of every number begins on 15 December.
-- Runbook: docs/runbooks/nam-danh-so-15-12.md. The quickest way needs no SSH: on "Cấu hình hệ thống" set
-- "Ngày bắt đầu năm đánh số chứng từ" to 15/12. The next numbers continue the counter of 2027 where it stopped.
--
-- Sets the setting (read by the code since the setting) and the key on the yearly templates (read by the code before
-- it), so the way forward holds whatever code runs.
--
-- Run on the VM:
--   cd /home/pc02/current/backend && set -a && . ./.env && set +a \
--     && psql "${DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/rollback/numbering-year-15-12-up.sql
UPDATE "system_settings"
SET "value" = '15/12', "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'NAM_DANH_SO_BAT_DAU';

UPDATE "document_number_templates"
SET "counterConfig" = jsonb_set("counterConfig"::jsonb, '{yearStartsOn}', '{"month": 12, "day": 15}'::jsonb),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE ("counterConfig"::jsonb ->> 'resetPeriod') = 'YEARLY'
  AND NOT ("counterConfig"::jsonb ? 'yearStartsOn');

SELECT 'setting' AS "where", "value" FROM "system_settings" WHERE "key" = 'NAM_DANH_SO_BAT_DAU'
UNION ALL
SELECT 'templates with the key', count(*)::text FROM "document_number_templates"
WHERE "counterConfig"::jsonb ? 'yearStartsOn';
