# Báo cáo bằng chứng: đơn vị xử lý, tài khoản, quyền dữ liệu, liên hệ hồ sơ phân công

Chạy ngày 31/12/2026, 13:40–15:10. Mã sản phẩm: `f6118445`, đúng bản đang chạy ở production. Lượt này chỉ báo cáo, không sửa mã. Báo cáo của lượt sáng: `git show f6118445:docs/evidence-report.md`.

## 1. Môi trường thử nghiệm

Dự án không có máy chủ thử riêng nên dựng tại máy.

| Việc | Lệnh | Kết quả |
| --- | --- | --- |
| Dữ liệu | nhân `pc02_uat_dvx_prod` (bản sao production trước đợt này) ra `pc02_uat_dvx_run`; `prisma migrate deploy` | 51.571 đơn, quyền `ENFORCE`, 62.528 dòng nhật ký được đổi giờ |
| Build | `cd backend && npm run build`; `vite build` | thành công |
| Dữ liệu mẫu | `node tools/uat-don-vi/seed.cjs --link` | tạo 34, cập nhật 36 tài khoản; nối 33.467 đơn |
| Chạy | thư mục phát hành riêng ngoài kho mã (dist, uploads riêng), như trên production | `/health` trả `buildId f6118445…` |
| Địa chỉ | http://127.0.0.1:5180 (máy chủ `127.0.0.1:3978`) | 200 |

Bản sao có dữ liệu cá nhân thật, chỉ nằm trên máy này.

## 2. Nghiệm thu: kịch bản truy được về AC

Lệnh: `tools/uat-don-vi/workflow.cjs`, `browser.cjs 01…09`, `perf.cjs`, `cli.cjs migration|tools|lists`. Thư mục kết quả: `uat/run/don-vi-3112-2/` (`report.md`, `verdict.txt`, `results.json`).

**84 kịch bản (79 đã duyệt, 5 bổ sung): 82 đạt, 2 không đạt ở lần chạy đầu.**

| Kịch bản | Lần đầu | Chạy lại |
| --- | --- | --- |
| DVX-04-06 Bỏ hết quyền dữ liệu | Bấm lưu "xem 0" nhưng quyền vẫn là xem 28, cập nhật 1 | đạt 2/2; chưa rõ do sản phẩm hay do kịch bản |
| DVX-07-02 Tốc độ, 10 người cùng lúc | p95 danh sách 2.190 ms (ngưỡng 1.500), lưu kết quả 780 ms (ngưỡng 500) | lần 1: lưu 587 ms, không đạt; lần 2: 971 và 469 ms, đạt |

Ba kịch bản DVX-01-11, DVX-05-06, DVX-05-09 đạt ở máy chủ và dòng lệnh, phần màn hình chưa đi hết.

**Kết luận do công cụ tính: NO-GO.** Ngoài hai ca trên, công cụ hạ 39 ca đạt thành "không chạy" vì bộ kịch bản của dự án không lưu tệp `trace` cho từng ca như danh mục khai. Rào không-sửa: sạch. Chứng âm: cả ba đều đỏ, tức bộ đo bắt được lỗi. Chưa đo được: G10 (neo mong đợi), G14, G15.

Hai phép kiểm Playwright viết thêm trong lượt này hỏng do kịch bản (phiên đăng nhập nằm ở `sessionStorage`), không tính vào kết quả; hai kịch bản tương ứng đạt ở bộ chính.

### Theo từng AC

| AC | Kịch bản | Kết quả |
| --- | --- | --- |
| AC-01 | DVX-01-01, DVX-09-01 | đạt |
| AC-02 | DVX-01-02 | đạt |
| AC-03 | DVX-01-03 | đạt |
| AC-04 | DVX-01-04, DVX-09-05 | đạt |
| AC-05 | DVX-01-05 | đạt |
| AC-06 | DVX-01-06, DVX-09-02 | đạt |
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
| AC-33 | DVX-04-06, DVX-09-03 | không đạt (DVX-04-06) |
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
| AC-53 | DVX-07-02 | không đạt (DVX-07-02) |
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

## 3. Ngoài SPEC.md: chủ dự án quyết có xử lý hay không

| Phép đo | Kết quả |
| --- | --- |
| Monkey của skill, hai vai (hạt 41207, 41208), 183 thao tác | 0 bất thường mức chặn; 4 lần báo 403 trong console |
| Khả năng tiếp cận (axe, WCAG 2.2 AA), 3 màn | 5 vi phạm chặn: ô tìm có thuộc tính ARIA không hợp lệ (2 màn); nút sao "Bỏ yêu thích" và nút hiện mật khẩu nhỏ hơn 24 px (3 màn) |
| Bố cục, 88 màn ở ba chiều cao, hai vai | 0 nội dung không cuộn tới, 0 tràn ngang trang, 0 lỗi 5xx |
| Nút không hoạt động (`stub-check`) | 0; 19 trong 179 service chưa có tệp kiểm riêng |
| Số liệu giữa trang chủ, danh sách và CSDL | khớp (51.270 đơn, 4.903 vụ việc, 1.705 vụ án); số trên menu chậm cập nhật (BH-72) |

## 4. Review độc lập

Một người review chỉ đọc mã, không đọc báo cáo nào. Không thấy đường rò dữ liệu đơn thư mức cao. **Chấm 4/10 tiêu chí** (đạt: 3, 4, 6, 10).

| Mã | Mức | Phát hiện | Đã xác minh |
| --- | --- | --- | --- |
| R7 | cao | Tài khoản của 17 đơn vị không tự đổi được mật khẩu: quyền `intake:WardAssignment` thêm sáng 31/12 làm máy chủ coi là "tài khoản dùng chung" (`backend/src/auth/auth.service.ts:571`) | Có: 403 trên bản thử; production có 85 tài khoản mang dấu này. Đổi mật khẩu lần đăng nhập đầu vẫn được |
| R8 | vừa | Công cụ nối đơn đọc hết đơn một lần rồi mới ghi; ô Đơn vị xử lý bị người dùng đổi giữa chừng vẫn được nối theo tên cũ (`petitions/cli/nap-don-vi-xu-ly-don-thu.ts:237-246, 352-355`) | Đọc mã |
| R9 | vừa | `scripts/deploy/rollback.sh` không chặn lùi mã khi chưa chạy các bước lùi dữ liệu; thứ tự chỉ có trong tài liệu | Đọc mã |
| R10 | thấp–vừa | Người có quyền xuất đầy đủ ở đơn vị mình, được cấp Xem đơn vị khác thì xuất đầy đủ được cả đơn vị đó (`petitions.service.ts:2885`), trái BR-15 | Đọc mã |
| R11 | thấp | AC-60 chỉ ép khi máy khách gửi mốc phiên bản; form có gửi | Đọc mã |
| R12 | thấp | Bộ làm sạch chữ giữ lại `<a href=…>` có ký tự tiếng Việt trong thẻ; chưa thấy nơi nào hiển thị dạng HTML | Đọc mã |
| R13 | thấp | Chi tiết đơn trả tên, trạng thái vụ án và vụ việc liên kết ngoài phạm vi người xem (có từ trước, QĐ-1) | Đọc mã |
| R14 | thấp | Đổi Đơn vị xử lý của đơn cũ sang tên ngoài thì đơn chỉ còn quản trị viên và người nhập thấy; Tổ 2 – Đội 1 vừa sửa cũng mất (đúng SPEC) | Đọc mã |

Hành vi chưa có trong SPEC.md hay `docs/decisions.md`: cách giữ chữ giữa `<` và `>` ở mọi form; lời báo đăng nhập mới; danh sách người dùng phân trang; 17 đơn vị thêm được điều tra viên của mọi phường; xoá dòng "Liên hệ cập nhật bởi…" khi lưu form; quyền cấp ở mức "Toàn hệ thống" chỉ áp cho đơn vị được cấp. Yêu cầu ngày 31/12 chưa có mã AC.

Sơ đồ quyền trong mã vẫn để ba tổ của Đội 1 giống nhau: chạy lại công cụ sơ đồ có thể xoá quyền riêng của Tổ 2 – Đội 1.
