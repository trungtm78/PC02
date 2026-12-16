-- 16/12/2026 — a FRESH installation gets the unit's day (15/12) for the numbering year, not 01/01.
--
-- Found by the Codex review of #715: migration 20261216200000 chooses the value from the templates ("15/12 when they carry
-- the hotfix key, 01/01 when not"). On a fresh database the migrations run BEFORE any template is seeded, so the check is
-- false and the setting was stored as 01/01; the seed keeps an existing row, so a fresh installation would number by the
-- calendar year for good.
--
-- A fresh installation is the one with NO document-number template at all. An installation whose numbering year was
-- rolled back (setting 01/01) has its templates, so it is left alone, as is every setting an administrator has set.
-- Production has templates: this changes nothing there. Idempotent.
UPDATE "system_settings"
SET "value" = '15/12', "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'NAM_DANH_SO_BAT_DAU'
  AND "value" = '01/01'
  AND NOT EXISTS (SELECT 1 FROM "document_number_templates");
