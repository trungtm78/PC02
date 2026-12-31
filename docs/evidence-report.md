# Báo cáo bằng chứng: đơn vị xử lý, tài khoản, quyền dữ liệu, liên hệ hồ sơ phân công

Chạy ngày 31/12/2026, 05:15–06:10. Mã sản phẩm: `7942f4ce`, đúng bản đang chạy ở production. Lượt này chỉ báo cáo, không sửa mã.

## 1. Môi trường thử nghiệm

Dự án không có máy chủ thử riêng nên dựng tại máy.

| Việc | Lệnh | Kết quả |
| --- | --- | --- |
| Dữ liệu | `pg_restore -j 8` bản `pre-deploy-7942f4ce…-20261231_041104.sql.gz` vào `pc02_uat_dvx_prod`, nhân ra `pc02_uat_dvx_run` | 51.571 đơn, chế độ quyền `ENFORCE` |
| Migration | `prisma migrate deploy` | "All migrations have been successfully applied" |
| Build | `cd backend && npm run build`; `vite build` giao diện | cả hai thành công |
| Dữ liệu mẫu | `node tools/uat-don-vi/seed.cjs --link` | tạo 34, cập nhật 36 tài khoản; nối 33.467 đơn |
| Địa chỉ | giao diện http://127.0.0.1:5180, máy chủ `127.0.0.1:3978` | cả hai trả 200 |

Bản sao có dữ liệu cá nhân thật, chỉ nằm trên máy này.

## 2. Nghiệm thu: kịch bản truy được về AC

Lệnh: `tools/uat-don-vi/workflow.cjs`, `cli.cjs migration|tools|lists`, `browser.cjs 01…09`, `perf.cjs`. Thư mục kết quả: `uat/run/don-vi-3112/` (`report.md`, `verdict.txt`, `results.json`); kết quả thô: `docs/test-evidence/don-vi/`.

**79 kịch bản: 74 đạt ngay, 5 không đạt ở lần chạy đầu.** Chạy lại riêng: 4 đạt, 1 vẫn không đạt.

| Kịch bản | Lần đầu | Chạy lại | Nguyên nhân |
| --- | --- | --- | --- |
| DVX-01-01, DVX-01-06 | Tạo đơn trả 500 | đạt | Giao dịch quá 5 giây vì máy đang nhân ba CSDL cùng lúc |
| DVX-09-02, DVX-09-05 | Kết quả hoặc nút chưa hiện kịp | đạt | Nhiều việc chạy cùng lúc |
| DVX-09-03 | Màn Nhật ký trống | **không đạt** | Màn hiện "Không tìm thấy bản ghi nào" trong lúc đang tải; ngoài ra giờ nhanh 7 tiếng (có từ trước) |

Ba kịch bản DVX-01-11, DVX-05-06, DVX-05-09 đạt ở máy chủ và dòng lệnh, nhưng phần màn hình chưa đi hết.

**Kết luận do script tính: BÁO CÁO VÔ HIỆU (`VERDICT: FAIL`).** Rào không-sửa thấy 19 tệp mới, đều là tệp thử ứng dụng lưu vào `backend/uploads/documents`; không có mã nguồn, đặc tả hay kịch bản nào đổi. Kể cả bỏ qua rào này, kết luận vẫn là NO-GO vì có kịch bản P0 không đạt ở lần đầu. Chưa đo được theo chuẩn của skill: gắn oracle từng phép so (G10), chứng âm (G11), trace đủ từng ca (G12), khả năng tiếp cận (G16).

### Theo từng AC

| AC | Kịch bản | Kết quả |
| --- | --- | --- |
| AC-01 | DVX-01-01, DVX-09-01 | đạt |
| AC-02 | DVX-01-02 | đạt |
| AC-03 | DVX-01-03 | đạt |
| AC-04 | DVX-01-04, DVX-09-05 | đạt |
| AC-05 | DVX-01-05 | đạt |
| AC-06 | DVX-01-06, DVX-09-02 | đạt khi chạy lại |
| AC-07 | DVX-01-07, DVX-09-05 | đạt |
| AC-08 | DVX-01-08, DVX-09-05 | đạt |
| AC-09 | DVX-01-09, DVX-09-01 | đạt |
| AC-10 | DVX-01-10 | đạt |
| AC-11 | DVX-01-11 | đạt |
| AC-12 | DVX-02-01, DVX-09-01, DVX-09-05 | đạt |
| AC-13 | DVX-02-01, DVX-09-02 | đạt |
| AC-14 | DVX-02-02 | đạt |
| AC-15 | DVX-02-03 | đạt |
| AC-16 | DVX-02-04 | đạt |
| AC-17 | DVX-02-05 | đạt |
| AC-18 | DVX-02-06 | đạt |
| AC-19 | DVX-02-07 | đạt |
| AC-20 | DVX-02-08, DVX-09-01 | đạt |
| AC-21 | DVX-02-09, DVX-09-01 | đạt |
| AC-22 | DVX-02-10 | đạt |
| AC-23 | DVX-02-11 | đạt |
| AC-24 | DVX-03-01, DVX-09-02 | đạt |
| AC-25 | DVX-03-02 | đạt |
| AC-26 | DVX-03-03, DVX-09-01 | đạt |
| AC-27 | DVX-03-04, DVX-09-02 | đạt |
| AC-28 | DVX-04-01, DVX-09-03 | đạt |
| AC-29 | DVX-04-02, DVX-09-03 | đạt |
| AC-30 | DVX-04-03 | đạt |
| AC-31 | DVX-04-04 | đạt |
| AC-32 | DVX-04-05, DVX-09-03 | đạt |
| AC-33 | DVX-04-06, DVX-09-03 | đạt |
| AC-34 | DVX-04-07 | đạt |
| AC-35 | DVX-04-08 | đạt |
| AC-36 | DVX-05-01 | đạt |
| AC-37 | DVX-05-02 | đạt |
| AC-38 | DVX-05-03 | đạt |
| AC-39 | DVX-05-04 | đạt |
| AC-40 | DVX-05-05 | đạt |
| AC-41 | DVX-05-06, DVX-09-01 | đạt |
| AC-42 | DVX-05-07 | đạt |
| AC-43 | DVX-05-08 | đạt |
| AC-44 | DVX-05-09 | đạt |
| AC-45 | DVX-05-10 | đạt |
| AC-46 | DVX-06-01, DVX-09-04 | đạt |
| AC-47 | DVX-06-02 | đạt |
| AC-48 | DVX-06-03, DVX-09-04 | đạt |
| AC-49 | DVX-06-04 | đạt |
| AC-50 | DVX-06-05, DVX-09-04 | đạt |
| AC-51 | DVX-06-06 | đạt |
| AC-52 | DVX-07-01, DVX-09-03 | đạt |
| AC-53 | DVX-07-02 | đạt |
| AC-54 | DVX-07-03 | đạt |
| AC-55 | DVX-01-12 | đạt |
| AC-56 | DVX-01-13 | đạt |
| AC-57 | DVX-05-11 | đạt |
| AC-58 | DVX-05-12 | đạt |
| AC-59 | DVX-02-12 | đạt |
| AC-60 | DVX-02-13 | đạt |
| AC-61 | DVX-04-09 | đạt |
| AC-62 | DVX-05-13 | đạt |
| AC-63 | DVX-02-14 | đạt |
| AC-64 | DVX-02-15 | đạt |
| AC-65 | DVX-01-14 | đạt |
| AC-R01 | DVX-08-01 | đạt |
| AC-R02 | DVX-08-02 | đạt |
| AC-R03 | DVX-08-03 | đạt |
| AC-R04 | DVX-08-04 | đạt |
| AC-R05 | DVX-08-05 | đạt |
| AC-R06 | DVX-08-06 | đạt |
| AC-R07 | DVX-08-07 | đạt |
| AC-R08 | DVX-08-08 | đạt |
| AC-R09 | DVX-08-09 | đạt |
| AC-R10 | DVX-08-10 | đạt |

## 3. Ngoài SPEC: để chủ dự án quyết

- **Tốc độ (AC-53), máy yên:** danh sách p95 483 và 535 ms, ngưỡng 1.500 ms. Khi năm người đang dùng thử cùng lúc: 1.518 ms.
- **Monkey test của dự án:** 750 thao tác, 0 màn hình trắng, 0 lỗi 5xx. Chưa kiểm: chi tiết và form sửa hồ sơ phân công (tài khoản dùng không có hồ sơ). Một lần gọi cấp số nháp khi đang ở màn xem đơn.
- **Monkey test của skill:** không dùng được. 354/400 bước không bấm được gì, nên "0 bất thường" của nó không chứng minh điều gì.
- **Đo 88 màn hình** ở 768, 640 và 360 px chiều cao: không nội dung nào bị che khuất, không tràn ngang.
- **Không chạy:** quét khả năng tiếp cận, `expert-test-runner` (lượt này không thêm phép tính; số liệu lệch giữa các màn ghi ở báo cáo dùng thử).

## 4. Review độc lập (đọc mã, không dựa vào báo cáo của phiên này)

Không thấy lỗ rò mức cao trên các đường của Đơn thư. Phiên chính đã tự kiểm lại ba điểm đầu.

| # | Mức | Phát hiện | Kiểm lại |
| --- | --- | --- | --- |
| 1 | vừa | Quyền dữ liệu mở luôn Sổ tạm đình chỉ, đình chỉ của đơn vị được cấp, trái G-07 (`authz/engine/scope.ts:101`) | Đúng. Production chưa cấp quyền này cho ai |
| 2 | vừa | Màn Phân quyền: bỏ rồi tích lại "Sửa" Đơn thư trên mẫu của 17 đơn vị thì họ sửa được mọi đơn được giao (`matrix.ts:111`) | Đúng |
| 3 | vừa | Đơn gán tổ gốc "PC02" vẫn tính là có đơn vị (`precise-scope.ts:215`) | Đúng về mã; hiện có 0 đơn như vậy |
| 4 | vừa | Cập nhật từ hệ cũ có thể đưa đơn về đơn vị cũ, và không ghi nhật ký (`legacy-migration.service.ts:603`, `cap-nhat-tu-he-cu.ts:209`) | chưa kiểm lại |
| 5 | vừa | Công cụ nối đơn chỉ kiểm mã mẫu quyền, không kiểm nội dung mẫu | chưa kiểm lại |
| 6 | thấp | Xoá hàng loạt có đơn bị cấm: máy chủ trả danh sách, màn hình chỉ báo "không có quyền" (AC-07) | chưa kiểm lại |

**Hành vi chưa ghi trong SPEC hay `docs/decisions.md`:** đầu trang hiện họ tên thay e-mail; xoá Vụ việc, Vụ án đo theo quyền xoá riêng; vụ việc chuyển từ đơn tự tạo thuộc về đơn vị; lần báo cáo nhập từ hệ cũ mang giờ và tên người chạy công cụ; chạy lại công cụ tài khoản sẽ mở khoá tài khoản do lần hoàn tác khoá. Mục "Bổ sung khi thực thi" không có dòng nào của lượt này.

**Chấm 10 tiêu chí:** đạt 4 (6, 7, 9, 10), không đạt 6 (1, 2, 3, 4, 5, 8), theo các điểm trên.

## Chạy lại trên bản đã sửa (nhánh `fix/trial-findings`, 31/12/2026, 09:30–12:40)

Mã chạy: máy chủ như `7dc00bd4`; giao diện thêm phân trang màn Hồ sơ trễ hạn (`fc19a57e`). Cùng bản sao dữ liệu 51.571 đơn.

| Phần | Đạt | Không đạt | Chưa đi hết |
| --- | --- | --- | --- |
| Máy chủ (`workflow.cjs`, gồm DVX-BS-01..05) | 62 | 0 | 0 |
| Dòng lệnh (`cli.cjs`) | 19 | 0 | 0 |
| Màn hình 01–06, 09 (`browser.cjs`) | 37 | 0 | 3: DVX-01-11, DVX-05-06, DVX-05-09, đạt ở máy chủ và dòng lệnh |
| Tốc độ (`perf.cjs`) | 3 | 0 | 0 |

Kịch bản đã đổi cách đọc, không đổi điều phải đúng: DVX-09-03 (tên hiện họ trước, tên sau); DVX-05-12 (17 đơn vị có thêm quyền Hồ sơ phân công theo yêu cầu 31/12); DVX-07-03 (đủ bước lùi); DVX-08-04 (ngày `02/08/2026` coi bằng `2/8/2026`).

**Lỗi tìm ra trong lượt này và đã sửa:** Nhật ký mở 7 giây, nay 1,4 giây; Hoàn tác bị ô số điện thoại phát lại giá trị cũ; màn Hồ sơ trễ hạn vẽ 3.290 dòng một lúc làm trình duyệt đứng, nay 50 dòng một trang; hướng dẫn lùi bản thiếu ba bước.

**Thử ngẫu nhiên (monkey), 11 hồ sơ, Chromium và WebKit, tài khoản quản trị.** Ngoài màn Hồ sơ trễ hạn, các phát hiện còn lại:

| Phát hiện | Kết luận |
| --- | --- |
| Màn trắng sau phím Backspace, chỉ trên WebKit | Bộ thử quay về `about:blank`; không phải sản phẩm |
| 503 khi đọc lại ảnh | Bản sao chưa cấu hình nhà cung cấp; màn hình có câu báo |
| 400 khi xuất đầy đủ | Quá giới hạn 5.000 dòng; có câu báo |
| 24 dòng gợi ý tên | Bộ thử đếm mỗi dòng hai lần |
| Màn chỉ xem gọi `document-numbers/draft` | Lời gọi xem trước số, không ghi dữ liệu |
| Điện thoại: một lần thấy 5 nút trong ô, một lần ⋮ không mở | Không tái hiện: mở lại 24/24 dòng đều đúng. Chưa rõ nguyên nhân |

Chưa thử ngẫu nhiên được: màn chi tiết Hồ sơ phân công, Sổ tạm đình chỉ, Báo cáo động, vì bộ thử không tìm được bản ghi mẫu trong bản sao.
