| Mã kịch bản | AC | Mô tả | Đã viết | Kết quả | Ghi chú |
| --- | --- | --- | --- | --- | --- |
| DVX-01-01 | AC-01 | Giao đơn cho Tổ công tác Số 7 thì cả bốn tài khoản của tổ thấy và mở được đơn | có | chưa chạy | 01-pham-vi-don-thu |
| DVX-01-02 | AC-02 | Tên đơn vị viết khác vẫn nối đúng; tên ngoài không nối ai | có | chưa chạy | 01-pham-vi-don-thu |
| DVX-01-03 | AC-03 | Đơn vị không tới được đơn của đơn vị khác bằng bất kỳ đường nào | có | chưa chạy | khối tầng sâu: access; 01-pham-vi-don-thu |
| DVX-01-04 | AC-04 | Đơn do một người của đơn vị tạo thì cả đơn vị thấy và sửa được | có | chưa chạy | 01-pham-vi-don-thu |
| DVX-01-05 | AC-05 | Đơn cũ chưa phân đơn vị chỉ ADMIN thấy | có | chưa chạy | khối tầng sâu: access; 01-pham-vi-don-thu |
| DVX-01-06 | AC-06 | Chuyển đơn từ Tổ 7 sang Tổ 8 kèm lịch sử | có | chưa chạy | 01-pham-vi-don-thu |
| DVX-01-07 | AC-07 | Đơn được giao: máy chủ từ chối mọi thao tác ngoài nhập kết quả | có | chưa chạy | khối tầng sâu: access; 01-pham-vi-don-thu |
| DVX-01-08 | AC-08 | Đơn tự tạo: đơn vị sửa đủ ô, chuyển đổi và xoá được; Tổ 10 thì không | có | chưa chạy | 01-pham-vi-don-thu |
| DVX-01-09 | AC-09 | Nút trên danh sách và form đúng với từng đơn | có | chưa chạy | 01-pham-vi-don-thu |
| DVX-01-10 | AC-10 | Không giả được đơn vị tạo | có | chưa chạy | 01-pham-vi-don-thu |
| DVX-01-11 | AC-11 | Gộp đơn vị thì đơn theo sang đơn vị đích | có | chưa chạy | 01-pham-vi-don-thu |
| DVX-01-12 | AC-55 | Lưu lại đơn cũ ghi BCH Đội 4 không làm mất đơn vị | có | chưa chạy | 01-pham-vi-don-thu |
| DVX-01-14 | AC-65 | Không lưu được mẫu quyền cho sửa rộng hơn xem | có | chưa chạy | 01-pham-vi-don-thu |
| DVX-01-13 | AC-56 | Đơn cũ giao Tổ 7, nay chọn Tổ 8 | có | chưa chạy | 01-pham-vi-don-thu |
| DVX-02-01 | AC-12, AC-13 | Nhập kết quả hai lần, lịch sử giữ đủ và cột hiện lần mới nhất | có | chưa chạy | 02-lich-su-ket-qua |
| DVX-02-02 | AC-14 | Ô trống và giới hạn độ dài | có | chưa chạy | 02-lich-su-ket-qua |
| DVX-02-03 | AC-15 | Không ai sửa, xoá được một lần báo cáo | có | chưa chạy | khối tầng sâu: db_assert; 02-lich-su-ket-qua |
| DVX-02-04 | AC-16 | Hai người lưu cùng lúc; bấm đúp không nhân đôi | có | chưa chạy | khối tầng sâu: idempotency; 02-lich-su-ket-qua |
| DVX-02-05 | AC-17 | Sửa kết quả trong form thêm đúng một dòng | có | chưa chạy | 02-lich-su-ket-qua |
| DVX-02-06 | AC-18 | Xoá trắng kết quả trong form bị từ chối | có | chưa chạy | 02-lich-su-ket-qua |
| DVX-02-07 | AC-19 | Kết quả cũ thành dòng đầu, không bịa giờ | có | chưa chạy | khối tầng sâu: db_assert; 02-lich-su-ket-qua |
| DVX-02-08 | AC-20 | Lỗi khi lưu không làm mất chữ đã gõ | có | chưa chạy | cần gieo lỗi / giả lập; 02-lich-su-ket-qua |
| DVX-02-09 | AC-21 | Tệp kết quả: thêm được, chỉ xoá tệp của mình | có | chưa chạy | khối tầng sâu: access; 02-lich-su-ket-qua |
| DVX-02-10 | AC-22 | Người chỉ được xem không nhập được | có | chưa chạy | khối tầng sâu: access; 02-lich-su-ket-qua |
| DVX-02-11 | AC-23 | Lịch sử dài tải theo trang | có | chưa chạy | khối tầng sâu: perf_budget; 02-lich-su-ket-qua |
| DVX-02-12 | AC-59 | Đơn đã xoá và đơn đã chuyển vụ việc | có | chưa chạy | 02-lich-su-ket-qua |
| DVX-02-13 | AC-60 | Lưu form khi đơn vị vừa báo cáo | có | chưa chạy | 02-lich-su-ket-qua |
| DVX-02-14 | AC-63 | Cập nhật từ hệ cũ và chép đơn không làm hỏng kết quả | có | chưa chạy | cần gieo lỗi / giả lập; 02-lich-su-ket-qua |
| DVX-02-15 | AC-64 | Đối soát lịch sử sau deploy | có | chưa chạy | khối tầng sâu: db_assert; 02-lich-su-ket-qua |
| DVX-03-01 | AC-24 | Cột Thời điểm báo cáo đứng ngay sau cột kết quả, kể cả với người đã tuỳ chỉnh cột | có | chưa chạy | 03-cot-thoi-diem |
| DVX-03-02 | AC-25 | Sắp xếp theo thời điểm báo cáo | có | chưa chạy | 03-cot-thoi-diem |
| DVX-03-03 | AC-26 | Tìm theo ngày báo cáo đúng ở sát nửa đêm | có | chưa chạy | 03-cot-thoi-diem |
| DVX-03-04 | AC-27 | Excel danh sách có cột mới, giá trị trùng màn hình | có | chưa chạy | 03-cot-thoi-diem |
| DVX-04-01 | AC-28 | Cấp Xem Đội 4: thấy trong 5 giây, không có nút ghi | có | chưa chạy | 04-quyen-du-lieu |
| DVX-04-02 | AC-29 | Cấp Cập nhật Đội 4: đúng bằng quyền thành viên | có | chưa chạy | khối tầng sâu: access; 04-quyen-du-lieu |
| DVX-04-03 | AC-30 | Quyền cấp áp cho Vụ việc, Vụ án | có | chưa chạy | 04-quyen-du-lieu |
| DVX-04-04 | AC-31 | Danh sách đơn vị đúng người đúng loại; máy chủ chặn mã bị cấm | có | chưa chạy | 04-quyen-du-lieu |
| DVX-04-05 | AC-32 | Chọn tất cả và quan hệ hai ô | có | chưa chạy | 04-quyen-du-lieu |
| DVX-04-06 | AC-33 | Bỏ hết quyền thì về phạm vi ban đầu | có | chưa chạy | 04-quyen-du-lieu |
| DVX-04-07 | AC-34 | Hai quản trị cùng sửa | có | chưa chạy | 04-quyen-du-lieu |
| DVX-04-08 | AC-35 | Chỉ quản trị dùng được; mở cho ADMIN chỉ có lời giải thích | có | chưa chạy | khối tầng sâu: access; 04-quyen-du-lieu |
| DVX-04-09 | AC-61 | Đơn vị ngừng hoạt động thì quyền cấp hết hiệu lực | có | chưa chạy | 04-quyen-du-lieu |
| DVX-05-01 | AC-36 | Chạy thử công cụ nạp đơn vị không ghi gì | có | chưa chạy | 05-cong-cu |
| DVX-05-02 | AC-37 | Biến thể tên nối đúng, tên mơ hồ để lại, chạy lại không đổi | có | chưa chạy | 05-cong-cu |
| DVX-05-03 | AC-38 | Hoàn tác lô nạp đơn vị | có | chưa chạy | 05-cong-cu |
| DVX-05-04 | AC-39 | Đơn vị tạo của đơn cũ | có | chưa chạy | 05-cong-cu |
| DVX-05-05 | AC-40 | Đủ 68 tài khoản đúng tên; chạy lại không tạo thêm, không đổi mật khẩu | có | chưa chạy | khối tầng sâu: db_assert; 05-cong-cu |
| DVX-05-06 | AC-41 | Đăng nhập được bằng mật khẩu trong Excel và bị buộc đổi | có | chưa chạy | 05-cong-cu |
| DVX-05-07 | AC-42 | Tệp tổng và 17 tệp riêng | có | chưa chạy | 05-cong-cu |
| DVX-05-08 | AC-43 | Mật khẩu không lọt ra ngoài Excel | có | chưa chạy | 05-cong-cu |
| DVX-05-09 | AC-44 | Cờ điều phối tắt, khoá riêng của Tổ 10 còn | có | chưa chạy | 05-cong-cu |
| DVX-05-10 | AC-45 | Hoàn tác lô tài khoản | có | chưa chạy | 05-cong-cu |
| DVX-05-11 | AC-57 | Thứ tự hai công cụ được máy ép | có | chưa chạy | 05-cong-cu |
| DVX-05-12 | AC-58 | Mẫu mới chỉ đổi phần Đơn thư | có | chưa chạy | 05-cong-cu |
| DVX-05-13 | AC-62 | Tài khoản bị khoá và tên trùng | có | chưa chạy | 05-cong-cu |
| DVX-06-01 | AC-46 | Form có bốn ô liên hệ, bỏ trống vẫn trình được | có | chưa chạy | 06-ho-so-phan-cong |
| DVX-06-02 | AC-47 | Kiểm dạng số điện thoại | có | chưa chạy | 06-ho-so-phan-cong |
| DVX-06-03 | AC-48 | Cập nhật liên hệ sau duyệt không đụng quyết định | có | chưa chạy | khối tầng sâu: access; 06-ho-so-phan-cong |
| DVX-06-04 | AC-49 | Hồ sơ Đã trình chưa sửa liên hệ được | có | chưa chạy | 06-ho-so-phan-cong |
| DVX-06-05 | AC-50 | Liên hệ hiện ở chi tiết, lịch sử lần trình và Excel | có | chưa chạy | 06-ho-so-phan-cong |
| DVX-06-06 | AC-51 | Hai người cùng cập nhật liên hệ | có | chưa chạy | 06-ho-so-phan-cong |
| DVX-07-01 | AC-52 | Mỗi thao tác một dòng nhật ký, không lộ nội dung | có | chưa chạy | khối tầng sâu: audit_assert; 07-nhat-ky-phi-chuc-nang |
| DVX-07-02 | AC-53 | Tốc độ trên 51.000 đơn | có | chưa chạy | khối tầng sâu: perf_budget; 07-nhat-ky-phi-chuc-nang |
| DVX-07-03 | AC-54 | Migration nhanh và lùi được | có | chưa chạy | 07-nhat-ky-phi-chuc-nang |
| DVX-08-01 | AC-R01 | Tổ của Đội 1 vẫn tạo và sửa đủ ô | có | chưa chạy | regression: true — POST/PUT /petitions; 08-hoi-quy |
| DVX-08-02 | AC-R02 | ADMIN thấy và sửa mọi đơn | có | chưa chạy | regression: true — GET/PUT /petitions; 08-hoi-quy |
| DVX-08-03 | AC-R03 | Đơn vị vẫn thấy và sửa Vụ việc, Vụ án của mình | có | chưa chạy | regression: true — GET/PUT /incidents, /cases; 08-hoi-quy |
| DVX-08-04 | AC-R04 | Danh sách Đơn thư cho cùng kết quả với ADMIN | có | chưa chạy | regression: true — GET /petitions, /petitions/stats, /petitions/export/danh-sach; 08-hoi-quy |
| DVX-08-05 | AC-R05 | Popup kết quả của Vụ việc như cũ | có | chưa chạy | regression: true — PATCH kết quả Vụ việc; 08-hoi-quy |
| DVX-08-06 | AC-R06 | Hồ sơ phân công không có liên hệ chạy như cũ | có | chưa chạy | regression: true — /ward-assignments: nháp, trình, duyệt, phiếu; 08-hoi-quy |
| DVX-08-07 | AC-R07 | Phiếu in Đơn thư lấy đúng đơn vị và kết quả | có | chưa chạy | regression: true — POST /petitions/:id/export-documents; 08-hoi-quy |
| DVX-08-08 | AC-R08 | API cấp quyền từng dòng vẫn chạy | có | chưa chạy | regression: true — GET/POST/DELETE /admin/data-grants; 08-hoi-quy |
| DVX-08-09 | AC-R09 | Đơn vị nêu ở bước quy trình mở xem được đơn | có | chưa chạy | regression: true — GET /petitions/:id qua bước quy trình; 08-hoi-quy |
| DVX-08-10 | AC-R10 | Tệp đơn thư với người sửa được đơn | có | chưa chạy | regression: true — POST/GET/DELETE /documents; 08-hoi-quy |
| DVX-09-01 | AC-01, AC-09, AC-12, AC-20, AC-21, AC-26, AC-41, J-01 | J-01 Một ngày của cán bộ Tổ công tác Số 7 | có | chưa chạy | 09-hanh-trinh |
| DVX-09-02 | AC-06, AC-13, AC-24, AC-27, J-02 | J-02 Đội 1 giao đơn, theo dõi và chuyển đơn vị | có | chưa chạy | 09-hanh-trinh |
| DVX-09-03 | AC-28, AC-29, AC-32, AC-33, AC-52, J-03 | J-03 Quản trị cấp rồi hạ quyền dữ liệu | có | chưa chạy | 09-hanh-trinh |
| DVX-09-04 | AC-46, AC-48, AC-50, J-04 | J-04 Phường trình hồ sơ, PC02 duyệt, phường bổ sung người giải quyết | có | chưa chạy | 09-hanh-trinh |
| DVX-09-05 | AC-04, AC-07, AC-08, AC-12, J-05 | J-05 Trưởng Đội 4 quản đơn của đội | có | chưa chạy | 09-hanh-trinh |
