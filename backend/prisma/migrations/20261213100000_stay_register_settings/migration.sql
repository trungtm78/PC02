-- 13/12/2026 — seed the ten settings of the Sổ Tạm đình chỉ / Sổ Đình chỉ (SPEC AC-55, BR-08, BR-10, BR-13).
--
-- Why a migration: `deploy.sh` runs `prisma migrate deploy` only, never the settings seed, and
-- `SettingsService.updateValue` answers "does not exist" for a key that has no row, so an admin could not save them.
-- The code reads the same defaults when a row is missing (`stay-register/stay-settings.ts`, the one place that does).
-- There is no row for the deadline after a restoration: that is the versioned deadline rule THOI_HAN_PHUC_HOI (BR-30).
-- Idempotent: ON CONFLICT DO NOTHING keeps what an admin has set if the migration runs again.
INSERT INTO "system_settings" ("id", "key", "value", "label", "unit", "updatedAt")
VALUES
  ('cfg_nam_thoi_hieu_it_nghiem_trong', 'NAM_THOI_HIEU_IT_NGHIEM_TRONG', '5', 'Sổ TĐC/ĐC — số năm thời hiệu: tội ít nghiêm trọng', 'năm', CURRENT_TIMESTAMP),
  ('cfg_nam_thoi_hieu_nghiem_trong', 'NAM_THOI_HIEU_NGHIEM_TRONG', '10', 'Sổ TĐC/ĐC — số năm thời hiệu: tội nghiêm trọng', 'năm', CURRENT_TIMESTAMP),
  ('cfg_nam_thoi_hieu_rat_nghiem_trong', 'NAM_THOI_HIEU_RAT_NGHIEM_TRONG', '15', 'Sổ TĐC/ĐC — số năm thời hiệu: tội rất nghiêm trọng', 'năm', CURRENT_TIMESTAMP),
  ('cfg_nam_thoi_hieu_dac_biet_nghiem_trong', 'NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG', '20', 'Sổ TĐC/ĐC — số năm thời hiệu: tội đặc biệt nghiêm trọng', 'năm', CURRENT_TIMESTAMP),
  ('cfg_canh_bao_thoi_hieu_xanh_thang', 'CANH_BAO_THOI_HIEU_XANH_THANG', '12', 'Sổ TĐC/ĐC — cảnh báo Xanh khi còn bao nhiêu tháng thời hiệu (phải lớn hơn ngưỡng Vàng)', 'tháng', CURRENT_TIMESTAMP),
  ('cfg_canh_bao_thoi_hieu_vang_thang', 'CANH_BAO_THOI_HIEU_VANG_THANG', '6', 'Sổ TĐC/ĐC — cảnh báo Vàng khi còn bao nhiêu tháng thời hiệu (phải lớn hơn ngưỡng Đỏ)', 'tháng', CURRENT_TIMESTAMP),
  ('cfg_canh_bao_thoi_hieu_do_thang', 'CANH_BAO_THOI_HIEU_DO_THANG', '3', 'Sổ TĐC/ĐC — cảnh báo Đỏ khi còn bao nhiêu tháng thời hiệu', 'tháng', CURRENT_TIMESTAMP),
  ('cfg_ky_ra_soat_thang', 'KY_RA_SOAT_THANG', '1', 'Sổ TĐC/ĐC — kỳ rà soát (số tháng)', 'tháng', CURRENT_TIMESTAMP),
  ('cfg_nhac_lai_het_thoi_hieu_ngay', 'NHAC_LAI_HET_THOI_HIEU_NGAY', '7', 'Sổ TĐC/ĐC — số ngày giữa hai lần nhắc bản ghi đã hết thời hiệu', 'ngày', CURRENT_TIMESTAMP),
  ('cfg_han_huy_phuc_hoi_ngay', 'HAN_HUY_PHUC_HOI_NGAY', '7', 'Sổ TĐC/ĐC — số ngày còn huỷ được một lần phục hồi', 'ngày', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
