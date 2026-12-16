-- 16/12/2026 — takes away the `yearStartsOn` the hotfix #712 wrote on the document-number templates.
--
-- Since migration 20261216200000 (#715) the day the numbering year begins is ONE setting, `NAM_DANH_SO_BAT_DAU`
-- ("Cấu hình hệ thống"), and the code reads only that. The template key was kept for one deploy because the code still
-- running between that migration and the restart read it; the code running when THIS migration applies (#715) reads
-- the setting, so taking the key away changes no number.
--
-- No counter and no number is touched. Idempotent. The way back of the numbering year is still the setting (01/01),
-- see docs/runbooks/nam-danh-so-15-12.md.
UPDATE "document_number_templates"
SET "counterConfig" = ("counterConfig"::jsonb - 'yearStartsOn'),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "counterConfig"::jsonb ? 'yearStartsOn';
