-- The three directory types of the suspension / discontinuation register, as Directory rows: "Tình trạng hồ sơ"
-- (STAY_FILE_STATUS), "Kết quả giải quyết" (STAY_RESOLUTION_RESULT, each item says which kinds of record it serves) and
-- "Kết luận rà soát" (STAY_REVIEW_CONCLUSION). A starting set; administrators edit, add and switch off rows in the
-- directory screens. The deploy does not run the full directory seed, so the rows are made here. Idempotent, and a row
-- that exists (maybe changed by an administrator) is left exactly as it is. The same rows as
-- `src/stay-register/stay-directory-types.ts`: `stay-directories.database.spec.ts` compares the two.
INSERT INTO "directories" ("id", "type", "code", "name", "order", "isActive", "metadata", "createdAt", "updatedAt")
VALUES
  (gen_random_uuid()::text, 'STAY_FILE_STATUS', 'KIEM_DIEN', 'Kiểm diện', 1, TRUE, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'STAY_FILE_STATUS', 'CHUA_KIEM_DIEN', 'Chưa kiểm diện', 2, TRUE, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'STAY_FILE_STATUS', 'MAT', 'Mất', 3, TRUE, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'STAY_RESOLUTION_RESULT', 'KHOI_TO_VU_AN', 'Khởi tố vụ án', 1, TRUE, '{"recordKinds":["INCIDENT"]}'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'STAY_RESOLUTION_RESULT', 'KHONG_KHOI_TO', 'Không khởi tố', 2, TRUE, '{"recordKinds":["INCIDENT"]}'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'STAY_RESOLUTION_RESULT', 'KET_LUAN_DIEU_TRA', 'Kết luận điều tra', 3, TRUE, '{"recordKinds":["CASE"]}'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'STAY_RESOLUTION_RESULT', 'DINH_CHI', 'Đình chỉ', 4, TRUE, '{"recordKinds":["CASE"]}'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'STAY_RESOLUTION_RESULT', 'DANG_XAC_MINH', 'Đang xác minh', 5, TRUE, '{"recordKinds":["INCIDENT","CASE"]}'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'STAY_RESOLUTION_RESULT', 'CHUYEN_NOI_BO_PC02', 'Chuyển nội bộ PC02', 6, TRUE, '{"recordKinds":["INCIDENT","CASE"]}'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'STAY_REVIEW_CONCLUSION', 'TIEP_TUC_TDC', 'Tiếp tục TĐC', 1, TRUE, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'STAY_REVIEW_CONCLUSION', 'DE_XUAT_PHUC_HOI', 'Đề xuất phục hồi', 2, TRUE, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'STAY_REVIEW_CONCLUSION', 'DE_XUAT_DINH_CHI', 'Đề xuất đình chỉ', 3, TRUE, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'STAY_REVIEW_CONCLUSION', 'KHAC', 'Khác', 4, TRUE, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("type", "code") DO NOTHING;
