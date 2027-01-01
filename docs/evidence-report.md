# Báo cáo bằng chứng: đơn vị xử lý, tài khoản, quyền dữ liệu, liên hệ hồ sơ phân công

Chạy ngày 31/12/2026, 16:05–17:10. Mã sản phẩm: `6bb500c4` (PR #721), đúng bản lên production lúc 16:25. Lượt này chỉ báo cáo, không sửa mã. Hai lượt trước trong ngày: `git log -- docs/evidence-report.md`.

## Lên production (01/01/2027, 00:43)

Bản `b11c21a6` (#722 và #723). CI trên `main` 5/5 xanh. Kiểm chỉ đọc: `/health` trả `ok` và đúng mã bản; dịch vụ chạy, 0 lần khởi động lại, 0 dòng lỗi; đường dẫn danh sách cán bộ và thu hồi gia hạn đòi đăng nhập (401); trang web tải được. Chưa đăng nhập bằng tài khoản đơn vị thật trên production.

## Lượt sửa BH-63 (01/01/2027, 07:00–08:00)

PR #725, chưa lên production. Nguyên nhân gốc: không có thao tác ngược của "Chuyển đổi".

| Phép kiểm | Kết quả |
| --- | --- |
| Ca PostgreSQL mới `conversion-undo.database.spec.ts` (phiên CSDL ở giờ Việt Nam) | 28/28 |
| Toàn bộ test máy chủ, trước ba chỗ sửa theo review | 13.060 đạt, 1 hỏng (cổng tên vai trò, đã khai và chạy lại đạt); 4.187 ca cần CSDL bỏ qua ở lượt này, chạy trên CI |
| Toàn bộ test giao diện | 9.284/9.284 |
| UAT qua HTTP trên bản sao | 68/68 |
| UAT trình duyệt: phần 01, 03 (trước khi sửa theo review), BS (mã cuối) | 4/4, 4/4, 7/7 |
| Review độc lập (Codex) | 3 điểm, cả ba tái hiện được, đã sửa |
| Lint | 0 lỗi trên dòng mới; cổng nhanh đỏ vì 186 lỗi cũ (QĐ-2) |

Hai lỗi có từ trước, sửa kèm: đơn có tệp không chuyển thành Vụ án được khi CSDL đặt giờ Việt Nam; chuyển lại cùng nội dung sau hoàn tác bị coi là gửi lại.

## Lượt sửa BH-126, 127, 128, 148, 149, 150 (31/12/2026, 21:22–22:50)

Nhánh `fix/bh-126-150`, PR #722, mã `e96bccf3` (commit sau đó chỉ sửa một tệp kiểm thử). Chưa lên production.

| Kiểm tra | Kết quả |
| --- | --- |
| CI của PR (máy chủ, giao diện, PostgreSQL, hai trình duyệt, monkey) | 5/5 xanh |
| Kịch bản UAT phần máy chủ | 68/68 đạt, gồm DVX-BS-09, 11, 12, 13 |
| Kịch bản UAT trên trình duyệt | 42 đạt, 0 hỏng, 3 chưa trọn trên màn hình (DVX-01-11, 05-06, 05-09: có bước thuộc phần dòng lệnh hoặc cần mật khẩu tài khoản cũ), như các lượt trước |
| Công cụ dòng lệnh | 19/19 đạt |
| Tốc độ (DVX-07-02, lưu kết quả p95 không quá 500 ms) | Bốn lần đo lúc máy đang chạy việc khác: 606, 517, 403, 531 ms (ba lần vượt). Ba lần lúc máy rảnh: 402, 240, 256 ms, đạt |
| Ca mới chạy trên mã cũ | 12 ca giao diện đều đỏ, chứng tỏ bắt được lỗi |

Review độc lập nêu 10 điểm. Đã sửa: phân công trong cùng tổ làm đổi đơn vị xử lý; hạn sau khi rút gia hạn không theo ngày nhận lại đã sửa; Enter bấm trước khi danh mục lớn tải xong; ba nút ở form Vụ án không tính là đã sửa; danh mục tải hỏng vẫn báo "chưa có dữ liệu". Còn mở, mức thấp: BH-163, BH-164, BH-165.

## 1. Môi trường thử nghiệm

Dự án không có máy chủ thử riêng nên dựng tại máy.

| Việc | Lệnh | Kết quả |
| --- | --- | --- |
| Dữ liệu | dựng lại `pc02_uat_dvx_run` từ bản sao production; `prisma migrate deploy`; `node tools/uat-don-vi/seed.cjs --link` | 51.571 đơn, quyền `ENFORCE`, nối 33.467 đơn |
| Chạy | thư mục phát hành riêng ngoài kho mã, như trên production | `/health` trả `buildId 6bb500c4…` |
| Địa chỉ | http://127.0.0.1:5180 (máy chủ `127.0.0.1:3978`) | 200 |

Bản sao có dữ liệu cá nhân thật, chỉ nằm trên máy này.

## 2. Nghiệm thu: kịch bản truy được về AC

Lệnh: `tools/uat-don-vi/workflow.cjs`, `browser.cjs 01…09, BS`, `perf.cjs`, `cli.cjs migration|tools|lists`. Thư mục kết quả: `uat/run/don-vi-3112-3/`.

**87 kịch bản (79 đã duyệt, 8 bổ sung): 87 đạt ngay lần đầu.**

| Phần | Phép kiểm đạt |
| --- | --- |
| Máy chủ | 64/64 |
| Màn hình | 38/38; ba kịch bản DVX-01-11, DVX-05-06, DVX-05-09 đạt ở máy chủ và dòng lệnh, phần màn hình chưa đi hết |
| Dòng lệnh | 19/19 |
| Tốc độ, 10 người cùng lúc | p95 danh sách 831 ms (ngưỡng 1.500), thẻ 307 ms (2.000), lưu kết quả 280 ms (500) |

Hai ca không đạt của lượt trước (DVX-04-06, DVX-07-02) đạt ngay lần đầu. Lượt trước DVX-04-06 chạy cùng lúc với một thư mục khác dùng chung tài khoản `cp`; đây là nguyên nhân khả dĩ, chưa chứng minh.

**Kết luận do công cụ tính vẫn là NO-GO**, vì các lý do ngoài kịch bản:
- 40 ca đạt bị hạ thành "không chạy" do bộ kịch bản của dự án không lưu tệp `trace` cho từng ca như danh mục khai.
- Monkey: 3 lần "treo" ở form Vụ việc. Bộ thử tải lại trang khi form đang có chữ và không trả lời hộp hỏi "rời trang?" của trình duyệt.
- Khả năng tiếp cận: 11 vi phạm (mục 3).
- Chưa đo được: G10, G14, G15, G17.

Rào không-sửa: sạch. Chứng âm: cả ba đều đỏ, tức bộ đo bắt được lỗi.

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

## 3. Ngoài SPEC.md: chủ dự án quyết có xử lý hay không

| Phép đo | Kết quả |
| --- | --- |
| Monkey của skill, hai vai (hạt 51311, 51312), 205 thao tác | 3 lần "treo" do hộp hỏi rời trang; còn lại là 403 trong console |
| Khả năng tiếp cận (axe, WCAG 2.2 AA), 6 màn | 11 vi phạm thuộc hai loại: ô tìm có thuộc tính ARIA không hợp lệ; nút sao và nút hiện mật khẩu nhỏ hơn 24 px |
| Bố cục, 88 màn ở ba chiều cao, hai vai | 0 nội dung không cuộn tới, 0 tràn ngang trang, 0 lỗi 5xx; một màn hết giờ khi máy bận, mở lại bình thường |
| Nút không hoạt động | mã giao diện chỉ khác lượt trước ở một hook; lượt trước 0 nút chết, không quét lại |

## 4. Review độc lập

Một người review mới, chỉ đọc mã. **Chấm 7/10 tiêu chí** (không đạt: 5, 8, 9; lượt trước 4/10). Không có phát hiện mức cao, không thấy đường rò dữ liệu.

| Mã | Mức | Phát hiện | Đã xác minh |
| --- | --- | --- | --- |
| F1 | vừa | Gộp Tổ A vào B thì mọi đơn A đã báo cáo thành "B chưa báo cáo" (`awaiting-report.ts:15-26`, `team-merge.service.ts:58-61`); do #721 | Đọc mã |
| F2 | vừa | Phân công đơn cho Tổ 8 (`PATCH /petitions/:id/assign`) không đổi Đơn vị xử lý: Tổ 7 vẫn xem và báo cáo được, đơn không vào "chưa báo cáo" của Tổ 8 | Chạy thật trên bản thử |
| F3 | vừa | Form Vụ việc, Vụ án không hỏi khi rời trang nếu chỉ đổi ô chọn tự dựng; do #720 | Chạy thật, 2/2 form |
| F4 | vừa | Người thuộc 17 đơn vị mà có quyền thẩm định hồ sơ phân công thì chỉ còn thấy hồ sơ mình nhập | Đọc mã; chưa biết production có ai như vậy |
| F5 | thấp–vừa | "Tài khoản dùng chung" suy từ quyền: thêm một quyền khác cho bàn nhập thì hai tài khoản đó tự đổi được mật khẩu | Đọc mã |
| F6 | thấp | Người không có đơn vị: lọc "chưa báo cáo" trả mọi đơn họ thấy, trong khi ô trang chủ ghi 0 | Chạy thật |
| F7 | thấp | Gọi thẳng máy chủ không kèm mốc phiên bản thì ghi đè được kết quả bằng chữ cũ | Đọc mã |
| F8 | thấp | Đơn vị có thể còn tải được tệp của hồ sơ phân công sau khi đã trình | Đọc mã, chưa lần hết |
| F9 | thấp | Dòng nhật ký ghi lúc chuyển bản còn lệch 7 giờ; bộ làm sạch chữ giữ thẻ có ký tự tiếng Việt | Đọc mã |

R8, R9, R10 của lượt trước chưa sửa.

Hành vi chưa có trong SPEC.md hay `docs/decisions.md`: luật kiểm năm sinh, CCCD, hộ chiếu, ngày khi lưu đơn; hai bộ lọc báo cáo và "Tính theo: Thời điểm báo cáo"; tên đơn vị báo cáo trên danh sách; popup tự đọc lại mỗi 15 giây; nhãn bản nháp; hỏi khi rời form; tìm hồ sơ phân công theo số điện thoại liên hệ; không báo chuông khi người được cấp quyền báo cáo thay.
