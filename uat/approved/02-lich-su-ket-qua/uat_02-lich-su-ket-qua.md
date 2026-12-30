# UAT — Lịch sử kết quả xử lý (02-lich-su-ket-qua)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g02.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo DVX-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| DVX-02-01 | AC-12, AC-13 | Nhập kết quả hai lần, lịch sử giữ đủ và cột hiện lần mới nhất |
| DVX-02-02 | AC-14 | Ô trống và giới hạn độ dài |
| DVX-02-03 | AC-15 | Không ai sửa, xoá được một lần báo cáo |
| DVX-02-04 | AC-16 | Hai người lưu cùng lúc; bấm đúp không nhân đôi |
| DVX-02-05 | AC-17 | Sửa kết quả trong form thêm đúng một dòng |
| DVX-02-06 | AC-18 | Xoá trắng kết quả trong form bị từ chối |
| DVX-02-07 | AC-19 | Kết quả cũ thành dòng đầu, không bịa giờ |
| DVX-02-08 | AC-20 | Lỗi khi lưu không làm mất chữ đã gõ |
| DVX-02-09 | AC-21 | Tệp kết quả: thêm được, chỉ xoá tệp của mình |
| DVX-02-10 | AC-22 | Người chỉ được xem không nhập được |
| DVX-02-11 | AC-23 | Lịch sử dài tải theo trang |
| DVX-02-12 | AC-59 | Đơn đã xoá và đơn đã chuyển vụ việc |
| DVX-02-13 | AC-60 | Lưu form khi đơn vị vừa báo cáo |
| DVX-02-14 | AC-63 | Cập nhật từ hệ cũ và chép đơn không làm hỏng kết quả |
| DVX-02-15 | AC-64 | Đối soát lịch sử sau deploy |

### DVX-02-01 — Nhập kết quả hai lần, lịch sử giữ đủ và cột hiện lần mới nhất

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-12, AC-13 | E2E | P0 / S1 | t7a | web | L2; S-02 | QR-01, QR-02, QR-03, QR-08, QR-30, QR-31 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. Đăng nhập t7a.

**Đồng hồ máy chủ thử.** 2026-12-31T08:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Lần 1: "Đã mời làm việc ngày 05/01/2027". Lần 2: hai dòng chữ.

**Các bước.**

1. Ở dòng D-T7 bấm "Nhập kết quả".
2. Nhập lần 1, bấm Lưu kết quả.
3. Nhìn danh sách phía sau, đóng popup.
4. Lúc 14:00 bấm bút sửa ở ô kết quả, nhập lần 2, lưu.

**Kết quả mong đợi.**

- Popup nêu mã đơn, người gửi, ô trống, "Chưa có lần báo cáo nào".
- Có câu "Đã lưu kết quả lúc 08:00"; dòng lịch sử có ngày giờ, nội dung, người nhập, đơn vị; ô nhập trống; popup còn mở.
- Cột kết quả và Thời điểm báo cáo đổi mà không tải lại trang.
- Lịch sử 2 dòng, 14:00 đứng trước, giữ xuống dòng; cột hiện lần 2 và 31/12/2026 14:00.

**Lỗi mà kịch bản này bắt.** Lần sau ghi đè lần trước


### DVX-02-02 — Ô trống và giới hạn độ dài

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-14 | VALIDATION | P1 / S2 | t7a | web | BR-09; S-02 | QR-05, QR-18, QR-19 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Rỗng; ba dấu cách; 5.000 ký tự; 5.001 ký tự.

**Các bước.**

1. Mở popup D-T7, thử từng giá trị.
2. Gọi thẳng máy chủ với từng giá trị.

**Kết quả mong đợi.**

- Rỗng và dấu cách: nút Lưu khoá. 5.001: báo quá dài cạnh ô.
- Máy chủ: 400, 400, nhận, 400; chỉ thêm 1 dòng.

**Lỗi mà kịch bản này bắt.** Chỉ kiểm ở giao diện


### DVX-02-03 — Không ai sửa, xoá được một lần báo cáo

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-15 | DATA | P0 / S1 | ql | api | BR-08 | — | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-T7-3.

**Các bước.**

1. Bằng ql gọi PUT, PATCH, DELETE lên một lần báo cáo.
2. Dùng tài khoản CSDL của ứng dụng thử UPDATE nội dung và DELETE.
3. Mở popup bằng ql.

**Kết quả mong đợi.**

- Không có đường gọi nào nhận.
- CSDL từ chối cả hai lệnh.
- Không có nút sửa, xoá; vẫn 3 dòng nguyên nội dung.

**Lỗi mà kịch bản này bắt.** Lịch sử sửa được qua đường phụ

**Khối tầng sâu.** `db_assert` (xem `uat.json`)


### DVX-02-04 — Hai người lưu cùng lúc; bấm đúp không nhân đôi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-16 | DATA | P0 / S1 | t7a | api | BR-10 | — | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** t7a và t7b, hai nội dung khác nhau; 5 lệnh cùng khoá.

**Các bước.**

1. Gửi hai lệnh cùng lúc.
2. Gửi 5 lệnh trùng khoá chống bấm đúp.
3. Đọc lịch sử và danh sách.

**Kết quả mong đợi.**

- Hai dòng khác số thứ tự.
- Chỉ thêm 1 dòng.
- Cột kết quả bằng nội dung dòng có số thứ tự lớn nhất.

**Lỗi mà kịch bản này bắt.** Mất dòng khi ghi đồng thời

**Khối tầng sâu.** `idempotency` (xem `uat.json`)


### DVX-02-05 — Sửa kết quả trong form thêm đúng một dòng

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-17 | GREEN | P1 / S2 | d1b | web | L4 | QR-01, QR-06 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-T7-3; một đơn tạo mới có sẵn kết quả.

**Các bước.**

1. Mở form D-T7-3, sửa ô kết quả, lưu.
2. Mở lại, chỉ sửa ghi chú, lưu.
3. Tạo đơn có sẵn kết quả.

**Kết quả mong đợi.**

- Lịch sử 4 dòng, dòng mới có người nhập d1b.
- Vẫn 4 dòng.
- Đơn mới có 1 dòng.

**Lỗi mà kịch bản này bắt.** Form ghi thẳng cột, bỏ qua lịch sử


### DVX-02-06 — Xoá trắng kết quả trong form bị từ chối

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-18 | GREEN | P1 / S2 | d1b | web | L4 | QR-05, QR-11 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-T7-3.

**Các bước.**

1. Xoá trắng ô kết quả, sửa ghi chú, lưu.

**Kết quả mong đợi.**

- Báo không xoá được kết quả và cách làm đúng: nhập lần đính chính.
- Chữ ở ô ghi chú còn nguyên; đơn không đổi.

**Lỗi mà kịch bản này bắt.** Xoá trắng làm mất kết quả mới nhất


### DVX-02-07 — Kết quả cũ thành dòng đầu, không bịa giờ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-19 | DATA | P1 / S2 | t7a | api | BR-12 | — | không |

**Điều kiện đầu.** BẢN-SAO vừa chạy migration.

**Dữ liệu.** D-CUKQ; toàn bộ đơn.

**Các bước.**

1. Mở lịch sử D-CUKQ.
2. So số dòng dữ liệu cũ với số đơn có kết quả.

**Kết quả mong đợi.**

- 1 dòng "Dữ liệu cũ, không rõ thời điểm"; cột Thời điểm báo cáo "—".
- Hai số bằng nhau; nội dung không bị cắt.

**Lỗi mà kịch bản này bắt.** Gán ngày cập nhật cuối làm thời điểm báo cáo

**Khối tầng sâu.** `db_assert` (xem `uat.json`)


### DVX-02-08 — Lỗi khi lưu không làm mất chữ đã gõ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-20 | GREEN | P1 / S2 | t7a | web | L2; S-02 | QR-05, QR-11, QR-28 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Một đoạn 300 ký tự.

**Các bước.**

1. Gõ đoạn chữ, ngắt mạng, bấm Lưu; nối lại, bấm Lưu.
2. Gõ chữ ở D-T7; trong lúc đó d1b chuyển đơn sang Tổ 8; bấm Lưu.
3. Gõ chữ, bấm Đóng.
4. Gõ chữ, làm hết phiên, bấm Lưu, đăng nhập lại.

**Kết quả mong đợi.**

- Báo lỗi mạng, chữ còn; lần hai lưu được đúng 1 dòng.
- Báo không còn quyền với đơn này, chữ còn để chép.
- Hỏi lại trước khi đóng.
- Sau đăng nhập, chữ dở được khôi phục.

**Lỗi mà kịch bản này bắt.** Popup đóng hoặc xoá ô khi lỗi

**Có gieo lỗi / giả lập.** cần ngắt mạng và hết phiên có chủ đích


### DVX-02-09 — Tệp kết quả: thêm được, chỉ xoá tệp của mình

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-21 | SECURITY | P1 / S2 | t7a | api | BR-13 | — | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. D-T7 có 1 tệp do d1b tải.

**Dữ liệu.** PDF 200 KB tên "Biên bản làm việc.pdf".

**Các bước.**

1. t7a tải tệp loại kết quả.
2. t7a tải tệp loại khác.
3. t7a xoá tệp của mình; t7a xoá tệp của d1b.
4. t7b xoá tệp của t7a (tải lại tệp trước).

**Kết quả mong đợi.**

- Được, tên tệp hiện và tải về đúng dấu.
- 403.
- Được; 403.
- 403; giao diện không hiện nút xoá ở tệp người khác.

**Lỗi mà kịch bản này bắt.** Quyền nhập kết quả mở cả kho tệp

**Khối tầng sâu.** `access` (xem `uat.json`)


### DVX-02-10 — Người chỉ được xem không nhập được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-22 | PERMISSIONS | P0 / S1 | cp | web | BR-07; S-02 | QR-27 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. cp được cấp Xem Tổ 7.

**Dữ liệu.** D-T7-3.

**Các bước.**

1. cp mở danh sách, nhìn ô kết quả.
2. Mở đơn.
3. Gọi thẳng POST kết quả.

**Kết quả mong đợi.**

- Hiện chữ và cách xem lịch sử, không có nút nhập.
- Câu "Bạn chỉ được xem đơn này".
- 403, không thêm dòng.

**Lỗi mà kịch bản này bắt.** Quyền xem thành quyền ghi

**Khối tầng sâu.** `access` (xem `uat.json`)


### DVX-02-11 — Lịch sử dài tải theo trang

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-23 | PERFORMANCE | P1 / S2 | t7a | web | L2 | QR-25 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-T7-200.

**Các bước.**

1. Mở popup.
2. Bấm xem thêm tới hết.

**Kết quả mong đợi.**

- Trang đầu 20 dòng, ≤ 1 giây.
- Đủ 200 dòng, không trùng, không sót.

**Lỗi mà kịch bản này bắt.** Tải cả lịch sử một lần

**Khối tầng sâu.** `perf_budget` (xem `uat.json`)


### DVX-02-12 — Đơn đã xoá và đơn đã chuyển vụ việc

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-59 | GREEN | P1 / S2 | t7a | api | mục 6 | — | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-XOA, D-CHUYEN.

**Các bước.**

1. t7a nhập kết quả cho từng đơn.

**Kết quả mong đợi.**

- D-XOA: "Đơn thư không tồn tại".
- D-CHUYEN: lưu được.

**Lỗi mà kịch bản này bắt.** Ghi vào đơn đã xoá


### DVX-02-13 — Lưu form khi đơn vị vừa báo cáo

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-60 | GREEN | P1 / S2 | d1b | web | BR-10 | QR-05, QR-11 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-T7.

**Các bước.**

1. d1b mở form D-T7.
2. t7a nhập kết quả.
3. d1b sửa ghi chú, lưu.

**Kết quả mong đợi.**

- Báo đơn đã được người khác thay đổi, chữ của d1b còn.
- Kết quả của t7a còn nguyên.

**Lỗi mà kịch bản này bắt.** Form đè kết quả mới bằng giá trị cũ


### DVX-02-14 — Cập nhật từ hệ cũ và chép đơn không làm hỏng kết quả

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-63 | GREEN | P1 / S2 | vh | cli | BR-11 | — | không |

**Điều kiện đầu.** BẢN-SAO; nguồn hệ cũ giả lập bằng tệp.

**Dữ liệu.** Ba đơn: đã báo cáo trên hệ mới; chưa báo cáo và nguồn có nội dung khác; nguồn để trống.

**Các bước.**

1. Chạy công cụ cập nhật từ hệ cũ.
2. Đọc kết quả và lịch sử ba đơn.
3. Trên form, chép một đơn có kết quả sang đơn mới.

**Kết quả mong đợi.**

- Chạy xong, nêu số đơn giữ nguyên.
- Đơn 1 và 3 không đổi; đơn 2 thêm đúng 1 lần báo cáo nguồn Nhập.
- Ô kết quả của đơn mới trống.

**Lỗi mà kịch bản này bắt.** Công cụ hệ cũ đè báo cáo của đơn vị

**Có gieo lỗi / giả lập.** hệ cũ là hệ ngoài, dùng tệp nguồn thay cho kết nối thật


### DVX-02-15 — Đối soát lịch sử sau deploy

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-64 | DATA | P0 / S1 | vh | cli | BR-27 | — | không |

**Điều kiện đầu.** BẢN-SAO vừa chạy migration.

**Dữ liệu.** Đơn A, B sửa kết quả và đơn C tạo mới bằng bản mã cũ sau migration.

**Các bước.**

1. Khởi động bản mã cũ, sửa A, B, tạo C, tắt.
2. Khởi động bản mới, nhập kết quả mới cho A TRƯỚC khi đối soát.
3. Chạy đối soát hai lần.

**Kết quả mong đợi.**

- Đều được.
- Lịch sử A có cả nội dung bản cũ ghi và nội dung mới, đúng thứ tự.
- Lần đầu bù dòng của B và đơn vị tạo của C; lần sau 0 dòng.

**Lỗi mà kịch bản này bắt.** Mất kết quả nhập trong lúc deploy

**Khối tầng sâu.** `db_assert` (xem `uat.json`)

