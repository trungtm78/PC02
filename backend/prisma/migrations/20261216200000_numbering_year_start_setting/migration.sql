-- 16/12/2026 — ONE setting for the day the numbering year of every number begins (owner's decision after hotfix #712):
-- `NAM_DANH_SO_BAT_DAU`, `DD/MM`, edited on "Cấu hình hệ thống". The 14 document-number series and the register codes
-- (`TDC-`/`DC-`) read it at every number; the statistics periods do not.
--
-- The value carries over what the hotfix set: 15/12 when the templates carry `yearStartsOn` (they do on production),
-- 01/01 when it was rolled back (no template carries it). The numbers keep counting where they are.
--
-- The `yearStartsOn` of the templates is LEFT in place on purpose: `deploy.sh` runs this migration before the restart,
-- and the code still running until then reads that key; taking it away now would number in 2026 for a minute or two.
-- The new code no longer reads it; a later migration takes it away.
--
-- Way back, at once and without a deploy: set the setting to 01/01 on "Cấu hình hệ thống", or run
-- backend/scripts/rollback/numbering-year-15-12-down.sql. Idempotent: an existing row is kept.
INSERT INTO "system_settings" ("id", "key", "value", "label", "updatedAt")
SELECT
  'cfg_nam_danh_so_bat_dau',
  'NAM_DANH_SO_BAT_DAU',
  CASE
    WHEN EXISTS (
      SELECT 1 FROM "document_number_templates" WHERE "counterConfig"::jsonb ? 'yearStartsOn'
    ) THEN '15/12'
    ELSE '01/01'
  END,
  'Ngày bắt đầu năm đánh số chứng từ (ngày/tháng; 01/01 = năm dương lịch; chỉ áp cho mã số, không áp cho kỳ báo cáo)',
  CURRENT_TIMESTAMP
ON CONFLICT ("key") DO NOTHING;
