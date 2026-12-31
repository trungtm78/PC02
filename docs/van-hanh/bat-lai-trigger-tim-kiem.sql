-- SINH TỰ ĐỘNG từ backend/src/common/tim-kiem/khai/*.khai.ts bằng `npm run gen:tim-kiem` — không sửa tay.
--
-- BẬT LẠI trigger tìm kiếm sau khi đã chạy tat-trigger-tim-kiem.sql — thân hàm y hệt migration.
--
-- Sau khi chạy: dòng sửa trong lúc tắt đang có cột bóng NULL (thẻ vẫn đúng nhờ lùi về cột gốc).
-- Nạp lại để chúng dùng lại chỉ mục, từ thư mục backend đang chạy:
--   node dist/src/common/tim-kiem/cli/nap-cot-bong-tim-kiem.js          # chạy thử, đếm dòng lệch
--   node dist/src/common/tim-kiem/cli/nap-cot-bong-tim-kiem.js --that   # nạp theo lô, không đẩy updatedAt
--
-- Chạy: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f docs/van-hanh/bat-lai-trigger-tim-kiem.sql

BEGIN;

-- SINH TỰ ĐỘNG từ backend/src/common/tim-kiem/bo-dau.ts (sinhHamFBoDau) — không sửa tay.
CREATE OR REPLACE FUNCTION public.f_bo_dau(text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $f$
  SELECT btrim(regexp_replace(lower(replace(replace(replace(replace(translate(coalesce($1, ''), 'đĐÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöùúûüýÿĀāĂăĄąĆćĈĉĊċČčĎďĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĨĩĪīĬĭĮįİĴĵĶķĹĺĻļĽľŃńŅņŇňŌōŎŏŐőŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽžƠơƯưǍǎǏǐǑǒǓǔǕǖǗǘǙǚǛǜǞǟǠǡǦǧǨǩǪǫǬǭǰǴǵǸǹǺǻȀȁȂȃȄȅȆȇȈȉȊȋȌȍȎȏȐȑȒȓȔȕȖȗȘșȚțȞȟȦȧȨȩȪȫȬȭȮȯȰȱȲȳḀḁḂḃḄḅḆḇḈḉḊḋḌḍḎḏḐḑḒḓḔḕḖḗḘḙḚḛḜḝḞḟḠḡḢḣḤḥḦḧḨḩḪḫḬḭḮḯḰḱḲḳḴḵḶḷḸḹḺḻḼḽḾḿṀṁṂṃṄṅṆṇṈṉṊṋṌṍṎṏṐṑṒṓṔṕṖṗṘṙṚṛṜṝṞṟṠṡṢṣṤṥṦṧṨṩṪṫṬṭṮṯṰṱṲṳṴṵṶṷṸṹṺṻṼṽṾṿẀẁẂẃẄẅẆẇẈẉẊẋẌẍẎẏẐẑẒẓẔẕẖẗẘẙẠạẢảẤấẦầẨẩẪẫẬậẮắẰằẲẳẴẵẶặẸẹẺẻẼẽẾếỀềỂểỄễỆệỈỉỊịỌọỎỏỐốỒồỔổỖỗỘộỚớỜờỞởỠỡỢợỤụỦủỨứỪừỬửỮữỰựỲỳỴỵỶỷỸỹ–—“”‘’·²³                 　﻿̴̵̶̷̸̡̢̧̨̛̖̗̘̙̜̝̞̟̠̣̤̥̦̩̪̫̬̭̮̯̰̱̲̳̹̺̻̼͇͈͉͍͎̀́̂̃̄̅̆̇̈̉̊̋̌̍̎̏̐̑̒̓̔̽̾̿̀́͂̓̈́͆͊͋͌̕̚ͅ͏͓͔͕͖͙͚͐͑͒͗͛ͣͤͥͦͧͨͩͪͫͬͭͮͯ͘͜͟͢͝͞͠͡', 'ddaaaaaaceeeeiiiinooooouuuuyaaaaaaceeeeiiiinooooouuuuyyaaaaaaccccccccddeeeeeeeeeegggggggghhiiiiiiiiijjkkllllllnnnnnnoooooorrrrrrssssssssttttuuuuuuuuuuuuwwyyyzzzzzzoouuaaiioouuuuuuuuuuaaaaggkkoooojggnnaaaaaaeeeeiiiioooorrrruuuusstthhaaeeooooooooyyaabbbbbbccddddddddddeeeeeeeeeeffgghhhhhhhhhhiiiikkkkkkllllllllmmmmmmnnnnnnnnoooooooopppprrrrrrrrssssssssssttttttttuuuuuuuuuuvvvvwwwwwwwwwwxxxxyyzzzzzzhtwyaaaaaaaaaaaaaaaaaaaaaaaaeeeeeeeeeeeeeeeeiiiioooooooooooooooooooooooouuuuuuuuuuuuuuyyyyyyyy--""''''.23                   '), '…', '...'), '¼', '1/4'), '½', '1/2'), '¾', '3/4')), '[ \t\n\r\f\v]+', ' ', 'g'))
$f$;

-- ── users: họ tên người nhập / cán bộ (thẻ kiểu người lọc qua quan hệ) ──
-- ── users (nguoi-dung) ──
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

-- ── subjects: họ tên đối tượng (thẻ kiểu đối tượng lọc qua quan hệ) ──
-- ── subjects (doi-tuong) ──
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

-- ── petitions (don-thu) ──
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

-- ── incidents (vu-viec) ──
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

-- ── cases (vu-an) ──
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

-- ── lawyers (luat-su) ──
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

-- ── directories (danh-muc) ──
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

-- ── documents (tai-lieu) ──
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

-- ── address_mappings (anh-xa-dia-chi) ──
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

-- ── audit_logs (nhat-ky) ──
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

-- ── guidance_records (huong-dan) ──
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

-- ── proposals (kien-nghi) ──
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

-- ── delegations (uy-thac) ──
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

-- ── exchanges (trao-doi) ──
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

-- ── crimes (toi-danh) ──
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

-- ── ward_assignments (ho-so-phan-cong) ──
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

-- ── stay_entries (so-tam-dinh-chi) ──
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

-- ── stay_entry_accused (bi-can-so-tam-dinh-chi) ──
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

-- ── teams (to-cong-tac) ──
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

COMMIT;
