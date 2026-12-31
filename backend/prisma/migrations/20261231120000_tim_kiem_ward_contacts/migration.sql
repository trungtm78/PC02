-- SINH TỰ ĐỘNG từ backend/src/common/tim-kiem/khai/*.khai.ts bằng `npm run gen:tim-kiem` — không sửa tay.
--
-- Trigger replacement is atomic. Entities opting into refreshExisting also refresh stale shadows.
-- Schedule expanded-index migrations during a maintenance window: refreshing old rows takes locks.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- SINH TỰ ĐỘNG từ backend/src/common/tim-kiem/bo-dau.ts (sinhHamFBoDau) — không sửa tay.
CREATE OR REPLACE FUNCTION public.f_bo_dau(text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $f$
  SELECT btrim(regexp_replace(lower(replace(replace(replace(replace(translate(coalesce($1, ''), 'đĐÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöùúûüýÿĀāĂăĄąĆćĈĉĊċČčĎďĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĨĩĪīĬĭĮįİĴĵĶķĹĺĻļĽľŃńŅņŇňŌōŎŏŐőŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽžƠơƯưǍǎǏǐǑǒǓǔǕǖǗǘǙǚǛǜǞǟǠǡǦǧǨǩǪǫǬǭǰǴǵǸǹǺǻȀȁȂȃȄȅȆȇȈȉȊȋȌȍȎȏȐȑȒȓȔȕȖȗȘșȚțȞȟȦȧȨȩȪȫȬȭȮȯȰȱȲȳḀḁḂḃḄḅḆḇḈḉḊḋḌḍḎḏḐḑḒḓḔḕḖḗḘḙḚḛḜḝḞḟḠḡḢḣḤḥḦḧḨḩḪḫḬḭḮḯḰḱḲḳḴḵḶḷḸḹḺḻḼḽḾḿṀṁṂṃṄṅṆṇṈṉṊṋṌṍṎṏṐṑṒṓṔṕṖṗṘṙṚṛṜṝṞṟṠṡṢṣṤṥṦṧṨṩṪṫṬṭṮṯṰṱṲṳṴṵṶṷṸṹṺṻṼṽṾṿẀẁẂẃẄẅẆẇẈẉẊẋẌẍẎẏẐẑẒẓẔẕẖẗẘẙẠạẢảẤấẦầẨẩẪẫẬậẮắẰằẲẳẴẵẶặẸẹẺẻẼẽẾếỀềỂểỄễỆệỈỉỊịỌọỎỏỐốỒồỔổỖỗỘộỚớỜờỞởỠỡỢợỤụỦủỨứỪừỬửỮữỰựỲỳỴỵỶỷỸỹ–—“”‘’·²³                 　﻿̴̵̶̷̸̡̢̧̨̛̖̗̘̙̜̝̞̟̠̣̤̥̦̩̪̫̬̭̮̯̰̱̲̳̹̺̻̼͇͈͉͍͎̀́̂̃̄̅̆̇̈̉̊̋̌̍̎̏̐̑̒̓̔̽̾̿̀́͂̓̈́͆͊͋͌̕̚ͅ͏͓͔͕͖͙͚͐͑͒͗͛ͣͤͥͦͧͨͩͪͫͬͭͮͯ͘͜͟͢͝͞͠͡', 'ddaaaaaaceeeeiiiinooooouuuuyaaaaaaceeeeiiiinooooouuuuyyaaaaaaccccccccddeeeeeeeeeegggggggghhiiiiiiiiijjkkllllllnnnnnnoooooorrrrrrssssssssttttuuuuuuuuuuuuwwyyyzzzzzzoouuaaiioouuuuuuuuuuaaaaggkkoooojggnnaaaaaaeeeeiiiioooorrrruuuusstthhaaeeooooooooyyaabbbbbbccddddddddddeeeeeeeeeeffgghhhhhhhhhhiiiikkkkkkllllllllmmmmmmnnnnnnnnoooooooopppprrrrrrrrssssssssssttttttttuuuuuuuuuuvvvvwwwwwwwwwwxxxxyyzzzzzzhtwyaaaaaaaaaaaaaaaaaaaaaaaaeeeeeeeeeeeeeeeeiiiioooooooooooooooooooooooouuuuuuuuuuuuuuyyyyyyyy--""''''.23                   '), '…', '...'), '¼', '1/4'), '½', '1/2'), '¾', '3/4')), '[ \t\n\r\f\v]+', ' ', 'g'))
$f$;

-- ── users: họ tên người nhập / cán bộ (thẻ kiểu người lọc qua quan hệ) ──
-- ── users (nguoi-dung) ──
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "ho_ten_bd" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "email_bd" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_users() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."ho_ten_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."lastName", NEW."firstName", NEW."username"));
  NEW."email_bd" := ' ' || f_bo_dau(NEW."email");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."workId", NEW."lastName", NEW."firstName", NEW."username", NEW."email"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_users: %', SQLERRM;
  NEW."ho_ten_bd" := NULL;
  NEW."email_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_users ON "users";
CREATE TRIGGER pc02_tim_kiem_users
  BEFORE INSERT OR UPDATE OF "lastName", "firstName", "username", "workId", "email" ON "users"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_users();

CREATE INDEX IF NOT EXISTS "users_ho_ten_bd_trgm" ON "users" USING gin ("ho_ten_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "users_email_bd_trgm" ON "users" USING gin ("email_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "users_tim_kiem_bd_trgm" ON "users" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "users_tim_kiem_bd_chua_nap" ON "users" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── subjects: họ tên đối tượng (thẻ kiểu đối tượng lọc qua quan hệ) ──
-- ── subjects (doi-tuong) ──
ALTER TABLE "subjects" ADD COLUMN IF NOT EXISTS "full_name_bd" text;
ALTER TABLE "subjects" ADD COLUMN IF NOT EXISTS "id_number_bd" text;
ALTER TABLE "subjects" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_subjects() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."full_name_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."fullName"));
  NEW."id_number_bd" := ' ' || f_bo_dau(NEW."idNumber");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."fullName", NEW."idNumber", NEW."address", NEW."phone"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_subjects: %', SQLERRM;
  NEW."full_name_bd" := NULL;
  NEW."id_number_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_subjects ON "subjects";
CREATE TRIGGER pc02_tim_kiem_subjects
  BEFORE INSERT OR UPDATE OF "fullName", "idNumber", "address", "phone" ON "subjects"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_subjects();

CREATE INDEX IF NOT EXISTS "subjects_full_name_bd_trgm" ON "subjects" USING gin ("full_name_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "subjects_id_number_bd_trgm" ON "subjects" USING gin ("id_number_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "subjects_tim_kiem_bd_trgm" ON "subjects" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "subjects_tim_kiem_bd_chua_nap" ON "subjects" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── petitions (don-thu) ──
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "loai_thong_tin_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "nguon_don_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "sender_name_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "detail_content_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "don_vi_giai_quyet_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "ket_qua_xu_ly_khac_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "suspected_person_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "so_phieu_chuyen_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "nhan_thay_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "de_xuat_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "ra_soat_trung_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "bao_cao_ban_giam_doc_text_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "ghi_chu_khac_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "phuong_thuc_thu_doan_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "phan_loai_nguon_tin_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "dieu_tra_vien_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "sender_phone_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "sender_birth_year_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "sender_id_number_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "sender_id_issue_place_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "sender_address_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "so_qdphan_cong_nguon_tin_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "so_qdtam_dinh_chi_nguon_tin_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "can_cu_tam_dinh_chi_nguon_tin_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "so_phuc_hoi_nguon_tin_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "so_quyet_dinh_khoi_to_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "ngay_khoi_to_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "toi_danh_chinh_khoi_to_bd" text;
ALTER TABLE "petitions" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_petitions() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."loai_thong_tin_bd" := ' ' || f_bo_dau(NEW."loaiThongTin");
  NEW."nguon_don_bd" := ' ' || f_bo_dau(NEW."nguonDon");
  NEW."sender_name_bd" := ' ' || f_bo_dau(NEW."senderName");
  NEW."detail_content_bd" := ' ' || f_bo_dau(NEW."detailContent");
  NEW."don_vi_giai_quyet_bd" := ' ' || f_bo_dau(NEW."donViGiaiQuyet");
  NEW."ket_qua_xu_ly_khac_bd" := ' ' || f_bo_dau(NEW."ketQuaXuLyKhac");
  NEW."suspected_person_bd" := ' ' || f_bo_dau(NEW."suspectedPerson");
  NEW."so_phieu_chuyen_bd" := ' ' || f_bo_dau(NEW."soPhieuChuyen");
  NEW."nhan_thay_bd" := ' ' || f_bo_dau(NEW."nhanThay");
  NEW."de_xuat_bd" := ' ' || f_bo_dau(NEW."deXuat");
  NEW."ra_soat_trung_bd" := ' ' || f_bo_dau(NEW."raSoatTrung");
  NEW."bao_cao_ban_giam_doc_text_bd" := ' ' || f_bo_dau(NEW."baoCaoBanGiamDocText");
  NEW."ghi_chu_khac_bd" := ' ' || f_bo_dau(NEW."ghiChuKhac");
  NEW."phuong_thuc_thu_doan_bd" := ' ' || f_bo_dau(NEW."phuongThucThuDoan");
  NEW."phan_loai_nguon_tin_bd" := ' ' || f_bo_dau(NEW."phanLoaiNguonTin");
  NEW."dieu_tra_vien_bd" := ' ' || f_bo_dau(NEW."dieuTraVien");
  NEW."sender_phone_bd" := ' ' || f_bo_dau(NEW."senderPhone");
  NEW."sender_birth_year_bd" := ' ' || f_bo_dau(NEW."senderBirthYear");
  NEW."sender_id_number_bd" := ' ' || f_bo_dau(NEW."senderIdNumber");
  NEW."sender_id_issue_place_bd" := ' ' || f_bo_dau(NEW."senderIdIssuePlace");
  NEW."sender_address_bd" := ' ' || f_bo_dau(NEW."senderAddress");
  NEW."so_qdphan_cong_nguon_tin_bd" := ' ' || f_bo_dau(NEW."soQDPhanCongNguonTin");
  NEW."so_qdtam_dinh_chi_nguon_tin_bd" := ' ' || f_bo_dau(NEW."soQDTamDinhChiNguonTin");
  NEW."can_cu_tam_dinh_chi_nguon_tin_bd" := ' ' || f_bo_dau(NEW."canCuTamDinhChiNguonTin");
  NEW."so_phuc_hoi_nguon_tin_bd" := ' ' || f_bo_dau(NEW."soPhucHoiNguonTin");
  NEW."so_quyet_dinh_khoi_to_bd" := ' ' || f_bo_dau(NEW."metadata"->>'soQuyetDinhKhoiTo');
  NEW."ngay_khoi_to_bd" := CASE WHEN NEW."metadata"->>'ngayKhoiTo' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN substr(NEW."metadata"->>'ngayKhoiTo', 1, 10) END;
  NEW."toi_danh_chinh_khoi_to_bd" := ' ' || f_bo_dau((SELECT t."name" FROM "crimes" t WHERE t."id" = NEW."metadata"->>'toiDanhChinhKhoiToId'));
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."stt", NEW."sttCu", NEW."loaiThongTin", NEW."nguonDon", NEW."senderName", NEW."detailContent", NEW."donViGiaiQuyet", NEW."ketQuaXuLyKhac", NEW."suspectedPerson", NEW."soPhieuChuyen", NEW."phanLoaiNguonTin", NEW."dieuTraVien", NEW."senderPhone", NEW."senderBirthYear", NEW."senderIdNumber", NEW."senderIdIssuePlace", NEW."senderAddress", NEW."soQDPhanCongNguonTin", NEW."soQDTamDinhChiNguonTin", NEW."soPhucHoiNguonTin", NEW."metadata"->>'soQuyetDinhKhoiTo', (SELECT t."name" FROM "crimes" t WHERE t."id" = NEW."metadata"->>'toiDanhChinhKhoiToId'), NEW."soHoSoCu", NEW."ngay_viet_don_chu"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_petitions: %', SQLERRM;
  NEW."loai_thong_tin_bd" := NULL;
  NEW."nguon_don_bd" := NULL;
  NEW."sender_name_bd" := NULL;
  NEW."detail_content_bd" := NULL;
  NEW."don_vi_giai_quyet_bd" := NULL;
  NEW."ket_qua_xu_ly_khac_bd" := NULL;
  NEW."suspected_person_bd" := NULL;
  NEW."so_phieu_chuyen_bd" := NULL;
  NEW."nhan_thay_bd" := NULL;
  NEW."de_xuat_bd" := NULL;
  NEW."ra_soat_trung_bd" := NULL;
  NEW."bao_cao_ban_giam_doc_text_bd" := NULL;
  NEW."ghi_chu_khac_bd" := NULL;
  NEW."phuong_thuc_thu_doan_bd" := NULL;
  NEW."phan_loai_nguon_tin_bd" := NULL;
  NEW."dieu_tra_vien_bd" := NULL;
  NEW."sender_phone_bd" := NULL;
  NEW."sender_birth_year_bd" := NULL;
  NEW."sender_id_number_bd" := NULL;
  NEW."sender_id_issue_place_bd" := NULL;
  NEW."sender_address_bd" := NULL;
  NEW."so_qdphan_cong_nguon_tin_bd" := NULL;
  NEW."so_qdtam_dinh_chi_nguon_tin_bd" := NULL;
  NEW."can_cu_tam_dinh_chi_nguon_tin_bd" := NULL;
  NEW."so_phuc_hoi_nguon_tin_bd" := NULL;
  NEW."so_quyet_dinh_khoi_to_bd" := NULL;
  NEW."ngay_khoi_to_bd" := NULL;
  NEW."toi_danh_chinh_khoi_to_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_petitions ON "petitions";
CREATE TRIGGER pc02_tim_kiem_petitions
  BEFORE INSERT OR UPDATE OF "stt", "sttCu", "loaiThongTin", "nguonDon", "senderName", "detailContent", "donViGiaiQuyet", "ketQuaXuLyKhac", "suspectedPerson", "soPhieuChuyen", "phanLoaiNguonTin", "dieuTraVien", "senderPhone", "senderBirthYear", "senderIdNumber", "senderIdIssuePlace", "senderAddress", "soQDPhanCongNguonTin", "soQDTamDinhChiNguonTin", "soPhucHoiNguonTin", "soHoSoCu", "ngay_viet_don_chu", "nhanThay", "deXuat", "raSoatTrung", "baoCaoBanGiamDocText", "ghiChuKhac", "phuongThucThuDoan", "canCuTamDinhChiNguonTin", "metadata" ON "petitions"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_petitions();

CREATE INDEX IF NOT EXISTS "petitions_loai_thong_tin_bd_trgm" ON "petitions" USING gin ("loai_thong_tin_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_nguon_don_bd_trgm" ON "petitions" USING gin ("nguon_don_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_sender_name_bd_trgm" ON "petitions" USING gin ("sender_name_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_detail_content_bd_trgm" ON "petitions" USING gin ("detail_content_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_don_vi_giai_quyet_bd_trgm" ON "petitions" USING gin ("don_vi_giai_quyet_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_ket_qua_xu_ly_khac_bd_trgm" ON "petitions" USING gin ("ket_qua_xu_ly_khac_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_suspected_person_bd_trgm" ON "petitions" USING gin ("suspected_person_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_so_phieu_chuyen_bd_trgm" ON "petitions" USING gin ("so_phieu_chuyen_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_nhan_thay_bd_trgm" ON "petitions" USING gin ("nhan_thay_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_de_xuat_bd_trgm" ON "petitions" USING gin ("de_xuat_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_ra_soat_trung_bd_trgm" ON "petitions" USING gin ("ra_soat_trung_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_bao_cao_ban_giam_doc_text_bd_trgm" ON "petitions" USING gin ("bao_cao_ban_giam_doc_text_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_ghi_chu_khac_bd_trgm" ON "petitions" USING gin ("ghi_chu_khac_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_phuong_thuc_thu_doan_bd_trgm" ON "petitions" USING gin ("phuong_thuc_thu_doan_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_phan_loai_nguon_tin_bd_trgm" ON "petitions" USING gin ("phan_loai_nguon_tin_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_dieu_tra_vien_bd_trgm" ON "petitions" USING gin ("dieu_tra_vien_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_sender_phone_bd_trgm" ON "petitions" USING gin ("sender_phone_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_sender_birth_year_bd_trgm" ON "petitions" USING gin ("sender_birth_year_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_sender_id_number_bd_trgm" ON "petitions" USING gin ("sender_id_number_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_sender_id_issue_place_bd_trgm" ON "petitions" USING gin ("sender_id_issue_place_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_sender_address_bd_trgm" ON "petitions" USING gin ("sender_address_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_so_qdphan_cong_nguon_tin_bd_trgm" ON "petitions" USING gin ("so_qdphan_cong_nguon_tin_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_so_qdtam_dinh_chi_nguon_tin_bd_trgm" ON "petitions" USING gin ("so_qdtam_dinh_chi_nguon_tin_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_can_cu_tam_dinh_chi_nguon_tin_bd_trgm" ON "petitions" USING gin ("can_cu_tam_dinh_chi_nguon_tin_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_so_phuc_hoi_nguon_tin_bd_trgm" ON "petitions" USING gin ("so_phuc_hoi_nguon_tin_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_so_quyet_dinh_khoi_to_bd_trgm" ON "petitions" USING gin ("so_quyet_dinh_khoi_to_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_toi_danh_chinh_khoi_to_bd_trgm" ON "petitions" USING gin ("toi_danh_chinh_khoi_to_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_tim_kiem_bd_trgm" ON "petitions" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "petitions_tim_kiem_bd_chua_nap" ON "petitions" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── incidents (vu-viec) ──
ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "chuyen_tu_don_vi_bd" text;
ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "ben_vu_bd" text;
ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "description_bd" text;
ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "don_vi_giai_quyet_bd" text;
ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "ket_qua_xu_ly_bd" text;
ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "name_bd" text;
ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_incidents() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."chuyen_tu_don_vi_bd" := ' ' || f_bo_dau(NEW."chuyenTuDonVi");
  NEW."ben_vu_bd" := ' ' || f_bo_dau(NEW."benVu");
  NEW."description_bd" := ' ' || f_bo_dau(NEW."description");
  NEW."don_vi_giai_quyet_bd" := ' ' || f_bo_dau(NEW."donViGiaiQuyet");
  NEW."ket_qua_xu_ly_bd" := ' ' || f_bo_dau(NEW."ketQuaXuLy");
  NEW."name_bd" := ' ' || f_bo_dau(NEW."name");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."code", NEW."sttCu", NEW."chuyenTuDonVi", NEW."benVu", NEW."description", NEW."donViGiaiQuyet", NEW."ketQuaXuLy", NEW."name", NEW."doiTuongCaNhan", NEW."doiTuongToChuc", NEW."soHoSoCu", NEW."ngay_viet_don_chu"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_incidents: %', SQLERRM;
  NEW."chuyen_tu_don_vi_bd" := NULL;
  NEW."ben_vu_bd" := NULL;
  NEW."description_bd" := NULL;
  NEW."don_vi_giai_quyet_bd" := NULL;
  NEW."ket_qua_xu_ly_bd" := NULL;
  NEW."name_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_incidents ON "incidents";
CREATE TRIGGER pc02_tim_kiem_incidents
  BEFORE INSERT OR UPDATE OF "code", "sttCu", "chuyenTuDonVi", "benVu", "description", "donViGiaiQuyet", "ketQuaXuLy", "name", "doiTuongCaNhan", "doiTuongToChuc", "soHoSoCu", "ngay_viet_don_chu" ON "incidents"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_incidents();

CREATE INDEX IF NOT EXISTS "incidents_chuyen_tu_don_vi_bd_trgm" ON "incidents" USING gin ("chuyen_tu_don_vi_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "incidents_ben_vu_bd_trgm" ON "incidents" USING gin ("ben_vu_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "incidents_description_bd_trgm" ON "incidents" USING gin ("description_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "incidents_don_vi_giai_quyet_bd_trgm" ON "incidents" USING gin ("don_vi_giai_quyet_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "incidents_ket_qua_xu_ly_bd_trgm" ON "incidents" USING gin ("ket_qua_xu_ly_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "incidents_name_bd_trgm" ON "incidents" USING gin ("name_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "incidents_tim_kiem_bd_trgm" ON "incidents" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "incidents_tim_kiem_bd_chua_nap" ON "incidents" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── cases (vu-an) ──
ALTER TABLE "cases" ADD COLUMN IF NOT EXISTS "nguon_don_bd" text;
ALTER TABLE "cases" ADD COLUMN IF NOT EXISTS "ten_cung_cap_bd" text;
ALTER TABLE "cases" ADD COLUMN IF NOT EXISTS "mo_ta_chi_tiet_bd" text;
ALTER TABLE "cases" ADD COLUMN IF NOT EXISTS "don_vi_giai_quyet_bd" text;
ALTER TABLE "cases" ADD COLUMN IF NOT EXISTS "ket_qua_xu_ly_khac_bd" text;
ALTER TABLE "cases" ADD COLUMN IF NOT EXISTS "don_vi_giao_bd" text;
ALTER TABLE "cases" ADD COLUMN IF NOT EXISTS "so_quyet_dinh_uy_thac_bd" text;
ALTER TABLE "cases" ADD COLUMN IF NOT EXISTS "nghi_van_doi_tuong_bd" text;
ALTER TABLE "cases" ADD COLUMN IF NOT EXISTS "ket_qua_uy_thac_bd" text;
ALTER TABLE "cases" ADD COLUMN IF NOT EXISTS "crime_bd" text;
ALTER TABLE "cases" ADD COLUMN IF NOT EXISTS "name_bd" text;
ALTER TABLE "cases" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_cases() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."nguon_don_bd" := ' ' || f_bo_dau(NEW."nguonDon");
  NEW."ten_cung_cap_bd" := ' ' || f_bo_dau(NEW."tenCungCap");
  NEW."mo_ta_chi_tiet_bd" := ' ' || f_bo_dau(NEW."moTaChiTiet");
  NEW."don_vi_giai_quyet_bd" := ' ' || f_bo_dau(NEW."donViGiaiQuyet");
  NEW."ket_qua_xu_ly_khac_bd" := ' ' || f_bo_dau(NEW."ketQuaXuLyKhac");
  NEW."don_vi_giao_bd" := ' ' || f_bo_dau(NEW."don_vi_giao");
  NEW."so_quyet_dinh_uy_thac_bd" := ' ' || f_bo_dau(NEW."so_quyet_dinh_uy_thac");
  NEW."nghi_van_doi_tuong_bd" := ' ' || f_bo_dau(NEW."nghiVanDoiTuong");
  NEW."ket_qua_uy_thac_bd" := ' ' || f_bo_dau(NEW."ket_qua_uy_thac");
  NEW."crime_bd" := ' ' || f_bo_dau(NEW."crime");
  NEW."name_bd" := ' ' || f_bo_dau(NEW."name");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."caseCode", NEW."sttCu", NEW."nguonDon", NEW."tenCungCap", NEW."moTaChiTiet", NEW."donViGiaiQuyet", NEW."ketQuaXuLyKhac", NEW."don_vi_giao", NEW."so_quyet_dinh_uy_thac", NEW."nghiVanDoiTuong", NEW."ket_qua_uy_thac", NEW."crime", NEW."name", NEW."soHoSoCu"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_cases: %', SQLERRM;
  NEW."nguon_don_bd" := NULL;
  NEW."ten_cung_cap_bd" := NULL;
  NEW."mo_ta_chi_tiet_bd" := NULL;
  NEW."don_vi_giai_quyet_bd" := NULL;
  NEW."ket_qua_xu_ly_khac_bd" := NULL;
  NEW."don_vi_giao_bd" := NULL;
  NEW."so_quyet_dinh_uy_thac_bd" := NULL;
  NEW."nghi_van_doi_tuong_bd" := NULL;
  NEW."ket_qua_uy_thac_bd" := NULL;
  NEW."crime_bd" := NULL;
  NEW."name_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_cases ON "cases";
CREATE TRIGGER pc02_tim_kiem_cases
  BEFORE INSERT OR UPDATE OF "caseCode", "sttCu", "nguonDon", "tenCungCap", "moTaChiTiet", "donViGiaiQuyet", "ketQuaXuLyKhac", "don_vi_giao", "so_quyet_dinh_uy_thac", "nghiVanDoiTuong", "ket_qua_uy_thac", "crime", "name", "soHoSoCu" ON "cases"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_cases();

CREATE INDEX IF NOT EXISTS "cases_nguon_don_bd_trgm" ON "cases" USING gin ("nguon_don_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "cases_ten_cung_cap_bd_trgm" ON "cases" USING gin ("ten_cung_cap_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "cases_mo_ta_chi_tiet_bd_trgm" ON "cases" USING gin ("mo_ta_chi_tiet_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "cases_don_vi_giai_quyet_bd_trgm" ON "cases" USING gin ("don_vi_giai_quyet_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "cases_ket_qua_xu_ly_khac_bd_trgm" ON "cases" USING gin ("ket_qua_xu_ly_khac_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "cases_don_vi_giao_bd_trgm" ON "cases" USING gin ("don_vi_giao_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "cases_so_quyet_dinh_uy_thac_bd_trgm" ON "cases" USING gin ("so_quyet_dinh_uy_thac_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "cases_nghi_van_doi_tuong_bd_trgm" ON "cases" USING gin ("nghi_van_doi_tuong_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "cases_ket_qua_uy_thac_bd_trgm" ON "cases" USING gin ("ket_qua_uy_thac_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "cases_crime_bd_trgm" ON "cases" USING gin ("crime_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "cases_name_bd_trgm" ON "cases" USING gin ("name_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "cases_tim_kiem_bd_trgm" ON "cases" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "cases_tim_kiem_bd_chua_nap" ON "cases" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── lawyers (luat-su) ──
ALTER TABLE "lawyers" ADD COLUMN IF NOT EXISTS "full_name_bd" text;
ALTER TABLE "lawyers" ADD COLUMN IF NOT EXISTS "bar_number_bd" text;
ALTER TABLE "lawyers" ADD COLUMN IF NOT EXISTS "law_firm_bd" text;
ALTER TABLE "lawyers" ADD COLUMN IF NOT EXISTS "phone_bd" text;
ALTER TABLE "lawyers" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_lawyers() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."full_name_bd" := ' ' || f_bo_dau(NEW."fullName");
  NEW."bar_number_bd" := ' ' || f_bo_dau(NEW."barNumber");
  NEW."law_firm_bd" := ' ' || f_bo_dau(NEW."lawFirm");
  NEW."phone_bd" := ' ' || f_bo_dau(NEW."phone");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."fullName", NEW."barNumber", NEW."lawFirm", NEW."phone"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_lawyers: %', SQLERRM;
  NEW."full_name_bd" := NULL;
  NEW."bar_number_bd" := NULL;
  NEW."law_firm_bd" := NULL;
  NEW."phone_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_lawyers ON "lawyers";
CREATE TRIGGER pc02_tim_kiem_lawyers
  BEFORE INSERT OR UPDATE OF "fullName", "barNumber", "lawFirm", "phone" ON "lawyers"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_lawyers();

CREATE INDEX IF NOT EXISTS "lawyers_full_name_bd_trgm" ON "lawyers" USING gin ("full_name_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "lawyers_bar_number_bd_trgm" ON "lawyers" USING gin ("bar_number_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "lawyers_law_firm_bd_trgm" ON "lawyers" USING gin ("law_firm_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "lawyers_phone_bd_trgm" ON "lawyers" USING gin ("phone_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "lawyers_tim_kiem_bd_trgm" ON "lawyers" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "lawyers_tim_kiem_bd_chua_nap" ON "lawyers" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── directories (danh-muc) ──
ALTER TABLE "directories" ADD COLUMN IF NOT EXISTS "name_bd" text;
ALTER TABLE "directories" ADD COLUMN IF NOT EXISTS "description_bd" text;
ALTER TABLE "directories" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_directories() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."name_bd" := ' ' || f_bo_dau(NEW."name");
  NEW."description_bd" := ' ' || f_bo_dau(NEW."description");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."code", NEW."name", NEW."description"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_directories: %', SQLERRM;
  NEW."name_bd" := NULL;
  NEW."description_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_directories ON "directories";
CREATE TRIGGER pc02_tim_kiem_directories
  BEFORE INSERT OR UPDATE OF "code", "name", "description" ON "directories"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_directories();

CREATE INDEX IF NOT EXISTS "directories_name_bd_trgm" ON "directories" USING gin ("name_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "directories_description_bd_trgm" ON "directories" USING gin ("description_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "directories_tim_kiem_bd_trgm" ON "directories" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "directories_tim_kiem_bd_chua_nap" ON "directories" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── documents (tai-lieu) ──
ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "title_bd" text;
ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "original_name_bd" text;
ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "description_bd" text;
ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_documents() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."title_bd" := ' ' || f_bo_dau(NEW."title");
  NEW."original_name_bd" := ' ' || f_bo_dau(NEW."originalName");
  NEW."description_bd" := ' ' || f_bo_dau(NEW."description");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."title", NEW."originalName", NEW."description"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_documents: %', SQLERRM;
  NEW."title_bd" := NULL;
  NEW."original_name_bd" := NULL;
  NEW."description_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_documents ON "documents";
CREATE TRIGGER pc02_tim_kiem_documents
  BEFORE INSERT OR UPDATE OF "title", "originalName", "description" ON "documents"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_documents();

CREATE INDEX IF NOT EXISTS "documents_title_bd_trgm" ON "documents" USING gin ("title_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "documents_original_name_bd_trgm" ON "documents" USING gin ("original_name_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "documents_description_bd_trgm" ON "documents" USING gin ("description_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "documents_tim_kiem_bd_trgm" ON "documents" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "documents_tim_kiem_bd_chua_nap" ON "documents" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── address_mappings (anh-xa-dia-chi) ──
ALTER TABLE "address_mappings" ADD COLUMN IF NOT EXISTS "old_ward_bd" text;
ALTER TABLE "address_mappings" ADD COLUMN IF NOT EXISTS "old_district_bd" text;
ALTER TABLE "address_mappings" ADD COLUMN IF NOT EXISTS "new_ward_bd" text;
ALTER TABLE "address_mappings" ADD COLUMN IF NOT EXISTS "note_bd" text;
ALTER TABLE "address_mappings" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_address_mappings() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."old_ward_bd" := ' ' || f_bo_dau(NEW."oldWard");
  NEW."old_district_bd" := ' ' || f_bo_dau(NEW."oldDistrict");
  NEW."new_ward_bd" := ' ' || f_bo_dau(NEW."newWard");
  NEW."note_bd" := ' ' || f_bo_dau(NEW."note");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."oldWard", NEW."oldDistrict", NEW."newWard", NEW."province", NEW."note"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_address_mappings: %', SQLERRM;
  NEW."old_ward_bd" := NULL;
  NEW."old_district_bd" := NULL;
  NEW."new_ward_bd" := NULL;
  NEW."note_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_address_mappings ON "address_mappings";
CREATE TRIGGER pc02_tim_kiem_address_mappings
  BEFORE INSERT OR UPDATE OF "oldWard", "oldDistrict", "newWard", "province", "note" ON "address_mappings"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_address_mappings();

CREATE INDEX IF NOT EXISTS "address_mappings_old_ward_bd_trgm" ON "address_mappings" USING gin ("old_ward_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "address_mappings_old_district_bd_trgm" ON "address_mappings" USING gin ("old_district_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "address_mappings_new_ward_bd_trgm" ON "address_mappings" USING gin ("new_ward_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "address_mappings_note_bd_trgm" ON "address_mappings" USING gin ("note_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "address_mappings_tim_kiem_bd_trgm" ON "address_mappings" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "address_mappings_tim_kiem_bd_chua_nap" ON "address_mappings" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── audit_logs (nhat-ky) ──
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_audit_logs() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."action", NEW."subject", NEW."subjectId", NEW."ipAddress"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_audit_logs: %', SQLERRM;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_audit_logs ON "audit_logs";
CREATE TRIGGER pc02_tim_kiem_audit_logs
  BEFORE INSERT OR UPDATE OF "action", "subject", "subjectId", "ipAddress" ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_audit_logs();

CREATE INDEX IF NOT EXISTS "audit_logs_tim_kiem_bd_trgm" ON "audit_logs" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "audit_logs_tim_kiem_bd_chua_nap" ON "audit_logs" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── guidance_records (huong-dan) ──
ALTER TABLE "guidance_records" ADD COLUMN IF NOT EXISTS "subject_bd" text;
ALTER TABLE "guidance_records" ADD COLUMN IF NOT EXISTS "unit_bd" text;
ALTER TABLE "guidance_records" ADD COLUMN IF NOT EXISTS "nguoi_duoc_huong_dan_bd" text;
ALTER TABLE "guidance_records" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_guidance_records() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."subject_bd" := ' ' || f_bo_dau(NEW."subject");
  NEW."unit_bd" := ' ' || f_bo_dau(NEW."unit");
  NEW."nguoi_duoc_huong_dan_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."guidedPerson", NEW."guidedPersonPhone"));
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."subject", NEW."unit", NEW."guidedPerson", NEW."guidedPersonPhone", NEW."guidanceContent"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_guidance_records: %', SQLERRM;
  NEW."subject_bd" := NULL;
  NEW."unit_bd" := NULL;
  NEW."nguoi_duoc_huong_dan_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_guidance_records ON "guidance_records";
CREATE TRIGGER pc02_tim_kiem_guidance_records
  BEFORE INSERT OR UPDATE OF "subject", "unit", "guidedPerson", "guidedPersonPhone", "guidanceContent" ON "guidance_records"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_guidance_records();

CREATE INDEX IF NOT EXISTS "guidance_records_subject_bd_trgm" ON "guidance_records" USING gin ("subject_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "guidance_records_unit_bd_trgm" ON "guidance_records" USING gin ("unit_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "guidance_records_nguoi_duoc_huong_dan_bd_trgm" ON "guidance_records" USING gin ("nguoi_duoc_huong_dan_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "guidance_records_tim_kiem_bd_trgm" ON "guidance_records" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "guidance_records_tim_kiem_bd_chua_nap" ON "guidance_records" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── proposals (kien-nghi) ──
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "content_bd" text;
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "unit_bd" text;
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_proposals() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."content_bd" := ' ' || f_bo_dau(NEW."content");
  NEW."unit_bd" := ' ' || f_bo_dau(NEW."unit");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."proposalNumber", NEW."content", NEW."unit"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_proposals: %', SQLERRM;
  NEW."content_bd" := NULL;
  NEW."unit_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_proposals ON "proposals";
CREATE TRIGGER pc02_tim_kiem_proposals
  BEFORE INSERT OR UPDATE OF "proposalNumber", "content", "unit" ON "proposals"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_proposals();

CREATE INDEX IF NOT EXISTS "proposals_content_bd_trgm" ON "proposals" USING gin ("content_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "proposals_unit_bd_trgm" ON "proposals" USING gin ("unit_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "proposals_tim_kiem_bd_trgm" ON "proposals" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "proposals_tim_kiem_bd_chua_nap" ON "proposals" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── delegations (uy-thac) ──
ALTER TABLE "delegations" ADD COLUMN IF NOT EXISTS "content_bd" text;
ALTER TABLE "delegations" ADD COLUMN IF NOT EXISTS "receiving_unit_bd" text;
ALTER TABLE "delegations" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_delegations() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."content_bd" := ' ' || f_bo_dau(NEW."content");
  NEW."receiving_unit_bd" := ' ' || f_bo_dau(NEW."receivingUnit");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."delegationNumber", NEW."content", NEW."receivingUnit"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_delegations: %', SQLERRM;
  NEW."content_bd" := NULL;
  NEW."receiving_unit_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_delegations ON "delegations";
CREATE TRIGGER pc02_tim_kiem_delegations
  BEFORE INSERT OR UPDATE OF "delegationNumber", "content", "receivingUnit" ON "delegations"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_delegations();

CREATE INDEX IF NOT EXISTS "delegations_content_bd_trgm" ON "delegations" USING gin ("content_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "delegations_receiving_unit_bd_trgm" ON "delegations" USING gin ("receiving_unit_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "delegations_tim_kiem_bd_trgm" ON "delegations" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "delegations_tim_kiem_bd_chua_nap" ON "delegations" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── exchanges (trao-doi) ──
ALTER TABLE "exchanges" ADD COLUMN IF NOT EXISTS "record_type_bd" text;
ALTER TABLE "exchanges" ADD COLUMN IF NOT EXISTS "sender_unit_bd" text;
ALTER TABLE "exchanges" ADD COLUMN IF NOT EXISTS "receiver_unit_bd" text;
ALTER TABLE "exchanges" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_exchanges() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."record_type_bd" := ' ' || f_bo_dau(NEW."recordType");
  NEW."sender_unit_bd" := ' ' || f_bo_dau(NEW."senderUnit");
  NEW."receiver_unit_bd" := ' ' || f_bo_dau(NEW."receiverUnit");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."recordCode", NEW."recordType", NEW."senderUnit", NEW."receiverUnit", NEW."subject"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_exchanges: %', SQLERRM;
  NEW."record_type_bd" := NULL;
  NEW."sender_unit_bd" := NULL;
  NEW."receiver_unit_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_exchanges ON "exchanges";
CREATE TRIGGER pc02_tim_kiem_exchanges
  BEFORE INSERT OR UPDATE OF "recordCode", "recordType", "senderUnit", "receiverUnit", "subject" ON "exchanges"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_exchanges();

CREATE INDEX IF NOT EXISTS "exchanges_record_type_bd_trgm" ON "exchanges" USING gin ("record_type_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "exchanges_sender_unit_bd_trgm" ON "exchanges" USING gin ("sender_unit_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "exchanges_receiver_unit_bd_trgm" ON "exchanges" USING gin ("receiver_unit_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "exchanges_tim_kiem_bd_trgm" ON "exchanges" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "exchanges_tim_kiem_bd_chua_nap" ON "exchanges" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── crimes (toi-danh) ──
ALTER TABLE "crimes" ADD COLUMN IF NOT EXISTS "name_bd" text;
ALTER TABLE "crimes" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_crimes() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."name_bd" := ' ' || f_bo_dau(NEW."name");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."code", NEW."name"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_crimes: %', SQLERRM;
  NEW."name_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_crimes ON "crimes";
CREATE TRIGGER pc02_tim_kiem_crimes
  BEFORE INSERT OR UPDATE OF "code", "name" ON "crimes"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_crimes();

CREATE INDEX IF NOT EXISTS "crimes_name_bd_trgm" ON "crimes" USING gin ("name_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "crimes_tim_kiem_bd_trgm" ON "crimes" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "crimes_tim_kiem_bd_chua_nap" ON "crimes" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── ward_assignments (ho-so-phan-cong) ──
ALTER TABLE "ward_assignments" ADD COLUMN IF NOT EXISTS "summary_bd" text;
ALTER TABLE "ward_assignments" ADD COLUMN IF NOT EXISTS "crime_other_bd" text;
ALTER TABLE "ward_assignments" ADD COLUMN IF NOT EXISTS "place_bd" text;
ALTER TABLE "ward_assignments" ADD COLUMN IF NOT EXISTS "entry_officer_name_bd" text;
ALTER TABLE "ward_assignments" ADD COLUMN IF NOT EXISTS "ward_chief_name_bd" text;
ALTER TABLE "ward_assignments" ADD COLUMN IF NOT EXISTS "ward_officer_name_bd" text;
ALTER TABLE "ward_assignments" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_ward_assignments() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."summary_bd" := ' ' || f_bo_dau(NEW."summary");
  NEW."crime_other_bd" := ' ' || f_bo_dau(NEW."crimeOther");
  NEW."place_bd" := ' ' || f_bo_dau(NEW."place");
  NEW."entry_officer_name_bd" := ' ' || f_bo_dau(NEW."entryOfficerName");
  NEW."ward_chief_name_bd" := ' ' || f_bo_dau(NEW."wardChiefName");
  NEW."ward_officer_name_bd" := ' ' || f_bo_dau(NEW."wardOfficerName");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."code", NEW."summary", NEW."crimeOther", NEW."place", NEW."entryOfficerName", NEW."wardChiefName", NEW."wardChiefPhone", NEW."wardOfficerName", NEW."wardOfficerPhone"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_ward_assignments: %', SQLERRM;
  NEW."summary_bd" := NULL;
  NEW."crime_other_bd" := NULL;
  NEW."place_bd" := NULL;
  NEW."entry_officer_name_bd" := NULL;
  NEW."ward_chief_name_bd" := NULL;
  NEW."ward_officer_name_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_ward_assignments ON "ward_assignments";
CREATE TRIGGER pc02_tim_kiem_ward_assignments
  BEFORE INSERT OR UPDATE OF "code", "summary", "crimeOther", "place", "entryOfficerName", "wardChiefName", "wardChiefPhone", "wardOfficerName", "wardOfficerPhone" ON "ward_assignments"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_ward_assignments();

CREATE INDEX IF NOT EXISTS "ward_assignments_summary_bd_trgm" ON "ward_assignments" USING gin ("summary_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "ward_assignments_crime_other_bd_trgm" ON "ward_assignments" USING gin ("crime_other_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "ward_assignments_place_bd_trgm" ON "ward_assignments" USING gin ("place_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "ward_assignments_entry_officer_name_bd_trgm" ON "ward_assignments" USING gin ("entry_officer_name_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "ward_assignments_ward_chief_name_bd_trgm" ON "ward_assignments" USING gin ("ward_chief_name_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "ward_assignments_ward_officer_name_bd_trgm" ON "ward_assignments" USING gin ("ward_officer_name_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "ward_assignments_tim_kiem_bd_trgm" ON "ward_assignments" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "ward_assignments_tim_kiem_bd_chua_nap" ON "ward_assignments" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── stay_entries (so-tam-dinh-chi) ──
ALTER TABLE "stay_entries" ADD COLUMN IF NOT EXISTS "crime_abbreviation_bd" text;
ALTER TABLE "stay_entries" ADD COLUMN IF NOT EXISTS "content_bd" text;
ALTER TABLE "stay_entries" ADD COLUMN IF NOT EXISTS "assignment_decision_number_bd" text;
ALTER TABLE "stay_entries" ADD COLUMN IF NOT EXISTS "prosecution_decision_number_bd" text;
ALTER TABLE "stay_entries" ADD COLUMN IF NOT EXISTS "decision_number_bd" text;
ALTER TABLE "stay_entries" ADD COLUMN IF NOT EXISTS "legal_basis_clause_bd" text;
ALTER TABLE "stay_entries" ADD COLUMN IF NOT EXISTS "legal_basis_content_bd" text;
ALTER TABLE "stay_entries" ADD COLUMN IF NOT EXISTS "custody_officer_name_bd" text;
ALTER TABLE "stay_entries" ADD COLUMN IF NOT EXISTS "note_bd" text;
ALTER TABLE "stay_entries" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_stay_entries() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."crime_abbreviation_bd" := ' ' || f_bo_dau(NEW."crimeAbbreviation");
  NEW."content_bd" := ' ' || f_bo_dau(NEW."content");
  NEW."assignment_decision_number_bd" := ' ' || f_bo_dau(NEW."assignmentDecisionNumber");
  NEW."prosecution_decision_number_bd" := ' ' || f_bo_dau(NEW."prosecutionDecisionNumber");
  NEW."decision_number_bd" := ' ' || f_bo_dau(NEW."decisionNumber");
  NEW."legal_basis_clause_bd" := ' ' || f_bo_dau(NEW."legalBasisClause");
  NEW."legal_basis_content_bd" := ' ' || f_bo_dau(NEW."legalBasisContent");
  NEW."custody_officer_name_bd" := ' ' || f_bo_dau(NEW."custodyOfficerName");
  NEW."note_bd" := ' ' || f_bo_dau(NEW."note");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."code", NEW."crimeAbbreviation", NEW."content", NEW."assignmentDecisionNumber", NEW."prosecutionDecisionNumber", NEW."decisionNumber", NEW."legalBasisClause", NEW."legalBasisContent", NEW."custodyOfficerName", NEW."note"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_stay_entries: %', SQLERRM;
  NEW."crime_abbreviation_bd" := NULL;
  NEW."content_bd" := NULL;
  NEW."assignment_decision_number_bd" := NULL;
  NEW."prosecution_decision_number_bd" := NULL;
  NEW."decision_number_bd" := NULL;
  NEW."legal_basis_clause_bd" := NULL;
  NEW."legal_basis_content_bd" := NULL;
  NEW."custody_officer_name_bd" := NULL;
  NEW."note_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_stay_entries ON "stay_entries";
CREATE TRIGGER pc02_tim_kiem_stay_entries
  BEFORE INSERT OR UPDATE OF "code", "crimeAbbreviation", "content", "assignmentDecisionNumber", "prosecutionDecisionNumber", "decisionNumber", "legalBasisClause", "legalBasisContent", "custodyOfficerName", "note" ON "stay_entries"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_stay_entries();

CREATE INDEX IF NOT EXISTS "stay_entries_crime_abbreviation_bd_trgm" ON "stay_entries" USING gin ("crime_abbreviation_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "stay_entries_content_bd_trgm" ON "stay_entries" USING gin ("content_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "stay_entries_assignment_decision_number_bd_trgm" ON "stay_entries" USING gin ("assignment_decision_number_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "stay_entries_prosecution_decision_number_bd_trgm" ON "stay_entries" USING gin ("prosecution_decision_number_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "stay_entries_decision_number_bd_trgm" ON "stay_entries" USING gin ("decision_number_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "stay_entries_legal_basis_clause_bd_trgm" ON "stay_entries" USING gin ("legal_basis_clause_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "stay_entries_legal_basis_content_bd_trgm" ON "stay_entries" USING gin ("legal_basis_content_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "stay_entries_custody_officer_name_bd_trgm" ON "stay_entries" USING gin ("custody_officer_name_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "stay_entries_note_bd_trgm" ON "stay_entries" USING gin ("note_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "stay_entries_tim_kiem_bd_trgm" ON "stay_entries" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "stay_entries_tim_kiem_bd_chua_nap" ON "stay_entries" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── stay_entry_accused (bi-can-so-tam-dinh-chi) ──
ALTER TABLE "stay_entry_accused" ADD COLUMN IF NOT EXISTS "full_name_bd" text;
ALTER TABLE "stay_entry_accused" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_stay_entry_accused() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."full_name_bd" := ' ' || f_bo_dau(NEW."fullName");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."fullName"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_stay_entry_accused: %', SQLERRM;
  NEW."full_name_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_stay_entry_accused ON "stay_entry_accused";
CREATE TRIGGER pc02_tim_kiem_stay_entry_accused
  BEFORE INSERT OR UPDATE OF "fullName" ON "stay_entry_accused"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_stay_entry_accused();

CREATE INDEX IF NOT EXISTS "stay_entry_accused_full_name_bd_trgm" ON "stay_entry_accused" USING gin ("full_name_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "stay_entry_accused_tim_kiem_bd_trgm" ON "stay_entry_accused" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "stay_entry_accused_tim_kiem_bd_chua_nap" ON "stay_entry_accused" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── teams (to-cong-tac) ──
ALTER TABLE "teams" ADD COLUMN IF NOT EXISTS "name_bd" text;
ALTER TABLE "teams" ADD COLUMN IF NOT EXISTS "tim_kiem_bd" text;

CREATE OR REPLACE FUNCTION pc02_dat_tim_kiem_teams() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."name_bd" := ' ' || f_bo_dau(NEW."name");
  NEW."tim_kiem_bd" := ' ' || f_bo_dau(concat_ws(' ', NEW."code", NEW."name"));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_dat_tim_kiem_teams: %', SQLERRM;
  NEW."name_bd" := NULL;
  NEW."tim_kiem_bd" := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pc02_tim_kiem_teams ON "teams";
CREATE TRIGGER pc02_tim_kiem_teams
  BEFORE INSERT OR UPDATE OF "code", "name" ON "teams"
  FOR EACH ROW EXECUTE FUNCTION pc02_dat_tim_kiem_teams();

CREATE INDEX IF NOT EXISTS "teams_name_bd_trgm" ON "teams" USING gin ("name_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "teams_tim_kiem_bd_trgm" ON "teams" USING gin ("tim_kiem_bd" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "teams_tim_kiem_bd_chua_nap" ON "teams" ("id") WHERE "tim_kiem_bd" IS NULL;

-- ── crimes: a renamed row refreshes the petitions shadows that copied its name ──
CREATE OR REPLACE FUNCTION pc02_lan_toa_petitions_crimes() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "petitions" SET "metadata" = "metadata" WHERE "metadata"->>'toiDanhChinhKhoiToId' = NEW."id";
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'pc02_lan_toa_petitions_crimes: %', SQLERRM;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS pc02_lan_toa_petitions_crimes ON "crimes";
CREATE TRIGGER pc02_lan_toa_petitions_crimes
  AFTER UPDATE OF "name" ON "crimes"
  FOR EACH ROW WHEN (OLD."name" IS DISTINCT FROM NEW."name")
  EXECUTE FUNCTION pc02_lan_toa_petitions_crimes();

UPDATE "incidents" SET "chuyen_tu_don_vi_bd" = ' ' || f_bo_dau("chuyenTuDonVi"), "ben_vu_bd" = ' ' || f_bo_dau("benVu"), "description_bd" = ' ' || f_bo_dau("description"), "don_vi_giai_quyet_bd" = ' ' || f_bo_dau("donViGiaiQuyet"), "ket_qua_xu_ly_bd" = ' ' || f_bo_dau("ketQuaXuLy"), "name_bd" = ' ' || f_bo_dau("name"), "tim_kiem_bd" = ' ' || f_bo_dau(concat_ws(' ', "code", "sttCu", "chuyenTuDonVi", "benVu", "description", "donViGiaiQuyet", "ketQuaXuLy", "name", "doiTuongCaNhan", "doiTuongToChuc", "soHoSoCu", "ngay_viet_don_chu")) WHERE ("chuyen_tu_don_vi_bd" IS DISTINCT FROM ' ' || f_bo_dau("chuyenTuDonVi") OR "ben_vu_bd" IS DISTINCT FROM ' ' || f_bo_dau("benVu") OR "description_bd" IS DISTINCT FROM ' ' || f_bo_dau("description") OR "don_vi_giai_quyet_bd" IS DISTINCT FROM ' ' || f_bo_dau("donViGiaiQuyet") OR "ket_qua_xu_ly_bd" IS DISTINCT FROM ' ' || f_bo_dau("ketQuaXuLy") OR "name_bd" IS DISTINCT FROM ' ' || f_bo_dau("name") OR "tim_kiem_bd" IS DISTINCT FROM ' ' || f_bo_dau(concat_ws(' ', "code", "sttCu", "chuyenTuDonVi", "benVu", "description", "donViGiaiQuyet", "ketQuaXuLy", "name", "doiTuongCaNhan", "doiTuongToChuc", "soHoSoCu", "ngay_viet_don_chu")));

UPDATE "cases" SET "nguon_don_bd" = ' ' || f_bo_dau("nguonDon"), "ten_cung_cap_bd" = ' ' || f_bo_dau("tenCungCap"), "mo_ta_chi_tiet_bd" = ' ' || f_bo_dau("moTaChiTiet"), "don_vi_giai_quyet_bd" = ' ' || f_bo_dau("donViGiaiQuyet"), "ket_qua_xu_ly_khac_bd" = ' ' || f_bo_dau("ketQuaXuLyKhac"), "don_vi_giao_bd" = ' ' || f_bo_dau("don_vi_giao"), "so_quyet_dinh_uy_thac_bd" = ' ' || f_bo_dau("so_quyet_dinh_uy_thac"), "nghi_van_doi_tuong_bd" = ' ' || f_bo_dau("nghiVanDoiTuong"), "ket_qua_uy_thac_bd" = ' ' || f_bo_dau("ket_qua_uy_thac"), "crime_bd" = ' ' || f_bo_dau("crime"), "name_bd" = ' ' || f_bo_dau("name"), "tim_kiem_bd" = ' ' || f_bo_dau(concat_ws(' ', "caseCode", "sttCu", "nguonDon", "tenCungCap", "moTaChiTiet", "donViGiaiQuyet", "ketQuaXuLyKhac", "don_vi_giao", "so_quyet_dinh_uy_thac", "nghiVanDoiTuong", "ket_qua_uy_thac", "crime", "name", "soHoSoCu")) WHERE ("nguon_don_bd" IS DISTINCT FROM ' ' || f_bo_dau("nguonDon") OR "ten_cung_cap_bd" IS DISTINCT FROM ' ' || f_bo_dau("tenCungCap") OR "mo_ta_chi_tiet_bd" IS DISTINCT FROM ' ' || f_bo_dau("moTaChiTiet") OR "don_vi_giai_quyet_bd" IS DISTINCT FROM ' ' || f_bo_dau("donViGiaiQuyet") OR "ket_qua_xu_ly_khac_bd" IS DISTINCT FROM ' ' || f_bo_dau("ketQuaXuLyKhac") OR "don_vi_giao_bd" IS DISTINCT FROM ' ' || f_bo_dau("don_vi_giao") OR "so_quyet_dinh_uy_thac_bd" IS DISTINCT FROM ' ' || f_bo_dau("so_quyet_dinh_uy_thac") OR "nghi_van_doi_tuong_bd" IS DISTINCT FROM ' ' || f_bo_dau("nghiVanDoiTuong") OR "ket_qua_uy_thac_bd" IS DISTINCT FROM ' ' || f_bo_dau("ket_qua_uy_thac") OR "crime_bd" IS DISTINCT FROM ' ' || f_bo_dau("crime") OR "name_bd" IS DISTINCT FROM ' ' || f_bo_dau("name") OR "tim_kiem_bd" IS DISTINCT FROM ' ' || f_bo_dau(concat_ws(' ', "caseCode", "sttCu", "nguonDon", "tenCungCap", "moTaChiTiet", "donViGiaiQuyet", "ketQuaXuLyKhac", "don_vi_giao", "so_quyet_dinh_uy_thac", "nghiVanDoiTuong", "ket_qua_uy_thac", "crime", "name", "soHoSoCu")));

UPDATE "ward_assignments" SET "summary_bd" = ' ' || f_bo_dau("summary"), "crime_other_bd" = ' ' || f_bo_dau("crimeOther"), "place_bd" = ' ' || f_bo_dau("place"), "entry_officer_name_bd" = ' ' || f_bo_dau("entryOfficerName"), "ward_chief_name_bd" = ' ' || f_bo_dau("wardChiefName"), "ward_officer_name_bd" = ' ' || f_bo_dau("wardOfficerName"), "tim_kiem_bd" = ' ' || f_bo_dau(concat_ws(' ', "code", "summary", "crimeOther", "place", "entryOfficerName", "wardChiefName", "wardChiefPhone", "wardOfficerName", "wardOfficerPhone")) WHERE ("summary_bd" IS DISTINCT FROM ' ' || f_bo_dau("summary") OR "crime_other_bd" IS DISTINCT FROM ' ' || f_bo_dau("crimeOther") OR "place_bd" IS DISTINCT FROM ' ' || f_bo_dau("place") OR "entry_officer_name_bd" IS DISTINCT FROM ' ' || f_bo_dau("entryOfficerName") OR "ward_chief_name_bd" IS DISTINCT FROM ' ' || f_bo_dau("wardChiefName") OR "ward_officer_name_bd" IS DISTINCT FROM ' ' || f_bo_dau("wardOfficerName") OR "tim_kiem_bd" IS DISTINCT FROM ' ' || f_bo_dau(concat_ws(' ', "code", "summary", "crimeOther", "place", "entryOfficerName", "wardChiefName", "wardChiefPhone", "wardOfficerName", "wardOfficerPhone")));

UPDATE "stay_entries" SET "crime_abbreviation_bd" = ' ' || f_bo_dau("crimeAbbreviation"), "content_bd" = ' ' || f_bo_dau("content"), "assignment_decision_number_bd" = ' ' || f_bo_dau("assignmentDecisionNumber"), "prosecution_decision_number_bd" = ' ' || f_bo_dau("prosecutionDecisionNumber"), "decision_number_bd" = ' ' || f_bo_dau("decisionNumber"), "legal_basis_clause_bd" = ' ' || f_bo_dau("legalBasisClause"), "legal_basis_content_bd" = ' ' || f_bo_dau("legalBasisContent"), "custody_officer_name_bd" = ' ' || f_bo_dau("custodyOfficerName"), "note_bd" = ' ' || f_bo_dau("note"), "tim_kiem_bd" = ' ' || f_bo_dau(concat_ws(' ', "code", "crimeAbbreviation", "content", "assignmentDecisionNumber", "prosecutionDecisionNumber", "decisionNumber", "legalBasisClause", "legalBasisContent", "custodyOfficerName", "note")) WHERE ("crime_abbreviation_bd" IS DISTINCT FROM ' ' || f_bo_dau("crimeAbbreviation") OR "content_bd" IS DISTINCT FROM ' ' || f_bo_dau("content") OR "assignment_decision_number_bd" IS DISTINCT FROM ' ' || f_bo_dau("assignmentDecisionNumber") OR "prosecution_decision_number_bd" IS DISTINCT FROM ' ' || f_bo_dau("prosecutionDecisionNumber") OR "decision_number_bd" IS DISTINCT FROM ' ' || f_bo_dau("decisionNumber") OR "legal_basis_clause_bd" IS DISTINCT FROM ' ' || f_bo_dau("legalBasisClause") OR "legal_basis_content_bd" IS DISTINCT FROM ' ' || f_bo_dau("legalBasisContent") OR "custody_officer_name_bd" IS DISTINCT FROM ' ' || f_bo_dau("custodyOfficerName") OR "note_bd" IS DISTINCT FROM ' ' || f_bo_dau("note") OR "tim_kiem_bd" IS DISTINCT FROM ' ' || f_bo_dau(concat_ws(' ', "code", "crimeAbbreviation", "content", "assignmentDecisionNumber", "prosecutionDecisionNumber", "decisionNumber", "legalBasisClause", "legalBasisContent", "custodyOfficerName", "note")));

UPDATE "stay_entry_accused" SET "full_name_bd" = ' ' || f_bo_dau("fullName"), "tim_kiem_bd" = ' ' || f_bo_dau(concat_ws(' ', "fullName")) WHERE ("full_name_bd" IS DISTINCT FROM ' ' || f_bo_dau("fullName") OR "tim_kiem_bd" IS DISTINCT FROM ' ' || f_bo_dau(concat_ws(' ', "fullName")));

UPDATE "teams" SET "name_bd" = ' ' || f_bo_dau("name"), "tim_kiem_bd" = ' ' || f_bo_dau(concat_ws(' ', "code", "name")) WHERE ("name_bd" IS DISTINCT FROM ' ' || f_bo_dau("name") OR "tim_kiem_bd" IS DISTINCT FROM ' ' || f_bo_dau(concat_ws(' ', "code", "name")));

COMMIT;
