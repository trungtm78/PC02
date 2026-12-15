-- The row-click settings of the two stay register lists (`giao-dien.constants.ts`, M-08). Seeded here because the
-- deploy does not run the settings seed. Default XEM: a click on a row opens the record (AC-03).
-- Idempotent: a value an administrator has set is kept.
INSERT INTO "system_settings" ("id", "key", "value", "label", "updatedAt")
VALUES
  ('cfg_bam_dong_so_tam_dinh_chi', 'BAM_DONG_SO_TAM_DINH_CHI', 'XEM', 'Bấm vào dòng — Sổ tạm đình chỉ', CURRENT_TIMESTAMP),
  ('cfg_bam_dong_so_dinh_chi', 'BAM_DONG_SO_DINH_CHI', 'XEM', 'Bấm vào dòng — Sổ đình chỉ', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
