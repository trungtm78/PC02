# UAT — Hành trình người dùng (09-hanh-trinh)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g09.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo DVX-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| DVX-09-01 | AC-01, AC-09, AC-12, AC-20, AC-21, AC-26, AC-41, J-01 | J-01 Một ngày của cán bộ Tổ công tác Số 7 |
| DVX-09-02 | AC-06, AC-13, AC-24, AC-27, J-02 | J-02 Đội 1 giao đơn, theo dõi và chuyển đơn vị |
| DVX-09-03 | AC-28, AC-29, AC-32, AC-33, AC-52, J-03 | J-03 Quản trị cấp rồi hạ quyền dữ liệu |
| DVX-09-04 | AC-46, AC-48, AC-50, J-04 | J-04 Phường trình hồ sơ, PC02 duyệt, phường bổ sung người giải quyết |
| DVX-09-05 | AC-04, AC-07, AC-08, AC-12, J-05 | J-05 Trưởng Đội 4 quản đơn của đội |

### DVX-09-01 — J-01 Một ngày của cán bộ Tổ công tác Số 7

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-01, AC-09, AC-12, AC-20, AC-21, AC-26, AC-41, J-01 | E2E | P0 / S1 | t7b | web | J-01 | QR-01, QR-02, QR-05, QR-08, QR-11, QR-12, QR-13, QR-14, QR-17, QR-24, QR-27, QR-30, QR-31, QR-33 | không |

**Điều kiện đầu.** Chromium thật, cửa sổ 1366 × 768, máy chủ và CSDL thật đã nạp bộ dữ liệu mẫu, không giả lập máy chủ. t7b chưa đăng nhập lần nào.

**Dữ liệu.** Mật khẩu ban đầu từ Excel; D-T7, D-T7-3; một PDF.

**Các bước.**

1. Đăng nhập, đổi mật khẩu. NHÌN: màn đầu và menu.
2. Mở Đơn thư. NHÌN: số đơn, cột kết quả và thời điểm.
3. Bấm D-T7 đọc nội dung, bấm Nhập kết quả. NHÌN: popup.
4. Gõ đợt 1, lưu, thêm PDF. NHÌN: lịch sử và tệp.
5. Mở D-T7-3, gõ dở, bấm Đóng. NHÌN: câu hỏi. Chọn ở lại, rồi bỏ.
6. Buổi chiều nhập đợt 2 cho D-T7. NHÌN: hai dòng.
7. Tìm Thời điểm báo cáo = hôm nay. NHÌN: danh sách.

**Kết quả mong đợi.**

- Vào được, không thấy chức năng không có quyền.
- Chỉ đơn của Tổ 7, chữ không tràn cột.
- Form khoá, có câu giải thích; popup đúng mã đơn.
- Có câu đã lưu kèm giờ; tệp hiện ngay.
- Hỏi trước khi mất chữ; bỏ thì D-T7-3 vẫn 3 dòng.
- Mới nhất ở trên, dòng cũ không có nút sửa.
- Có D-T7, không có D-T7-3.

**Lỗi mà kịch bản này bắt.** Chức năng đúng từng phần nhưng đứt khi làm liền mạch


### DVX-09-02 — J-02 Đội 1 giao đơn, theo dõi và chuyển đơn vị

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-06, AC-13, AC-24, AC-27, J-02 | E2E | P0 / S1 | d1b | web | J-02 | QR-01, QR-02, QR-05, QR-08, QR-11, QR-12, QR-13, QR-14, QR-17, QR-24, QR-27, QR-30, QR-31, QR-33 | không |

**Điều kiện đầu.** Chromium thật, cửa sổ 1366 × 768, máy chủ và CSDL thật đã nạp bộ dữ liệu mẫu, không giả lập máy chủ. 

**Dữ liệu.** Đơn mới giao Tổ 7, sau chuyển Tổ 8.

**Các bước.**

1. Tạo đơn, chọn Tổ công tác Số 7. NHÌN: câu hệ quả.
2. Tổ 7 báo cáo; hôm sau d1b mở danh sách, sắp theo Thời điểm báo cáo. NHÌN: dòng đơn.
3. Mở lịch sử. NHÌN: ai báo cáo.
4. Đổi sang Tổ công tác Số 8, lưu, quay lại danh sách. NHÌN: đơn vị.
5. Xuất Excel. NHÌN: tệp.

**Kết quả mong đợi.**

- Nêu đúng đơn vị sẽ thấy đơn.
- Có nội dung và giờ báo cáo.
- Người nhập và Tổ công tác Số 7.
- Bộ lọc, sắp xếp còn nguyên; d1b vẫn thấy đơn.
- Cột thời điểm đúng.

**Lỗi mà kịch bản này bắt.** Đội 1 mất đơn sau khi chuyển


### DVX-09-03 — J-03 Quản trị cấp rồi hạ quyền dữ liệu

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-28, AC-29, AC-32, AC-33, AC-52, J-03 | E2E | P0 / S1 | ql | web | J-03 | QR-01, QR-02, QR-05, QR-08, QR-11, QR-12, QR-13, QR-14, QR-17, QR-24, QR-27, QR-30, QR-31, QR-33 | không |

**Điều kiện đầu.** Chromium thật, cửa sổ 1366 × 768, máy chủ và CSDL thật đã nạp bộ dữ liệu mẫu, không giả lập máy chủ. 

**Dữ liệu.** cp thuộc Đội 3.

**Các bước.**

1. Mở Quản lý người dùng, tìm cp, bấm Quyền dữ liệu. NHÌN: đơn vị đang thuộc về.
2. Chọn tất cả cột Xem, tích Cập nhật Đội 4, lưu. NHÌN: thông báo.
3. Ở máy khác cp tải lại danh sách. NHÌN: số đơn, nút.
4. Hạ Đội 4 xuống Xem, lưu; cp tải lại. NHÌN: nút.
5. Mở nhật ký. NHÌN: hai dòng.

**Kết quả mong đợi.**

- Ghi Đội 3, không có trong bảng chọn.
- Nêu số đơn vị xem và cập nhật.
- Thấy mọi đơn đã phân đơn vị; nhập được ở đơn Đội 4.
- Nút nhập biến mất.
- Có người làm, người được cấp, giờ.

**Lỗi mà kịch bản này bắt.** Quyền đổi mà người dùng không thấy


### DVX-09-04 — J-04 Phường trình hồ sơ, PC02 duyệt, phường bổ sung người giải quyết

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-46, AC-48, AC-50, J-04 | E2E | P0 / S1 | ph | web | J-04 | QR-01, QR-02, QR-05, QR-08, QR-11, QR-12, QR-13, QR-14, QR-17, QR-24, QR-27, QR-30, QR-31, QR-33 | không |

**Điều kiện đầu.** Chromium thật, cửa sổ 1366 × 768, máy chủ và CSDL thật đã nạp bộ dữ liệu mẫu, không giả lập máy chủ. 

**Dữ liệu.** Hồ sơ mới; Trưởng CAP và SĐT; ĐTV phường và SĐT.

**Các bước.**

1. Lập hồ sơ, nhập Trưởng/Phó và SĐT, lưu nháp, đăng xuất.
2. Hôm sau mở lại, trình. NHÌN: trạng thái.
3. td mở, duyệt. NHÌN: khối liên hệ.
4. ph mở hồ sơ đã duyệt, bấm Cập nhật liên hệ, nhập ĐTV phường. NHÌN: chi tiết.
5. td mở lại, bấm SĐT. NHÌN: số.

**Kết quả mong đợi.**

- Nháp còn nguyên.
- Đã trình.
- Thấy tên và SĐT Trưởng/Phó.
- Giá trị mới và dòng ai sửa; vẫn Đã duyệt.
- Đúng số, bấm gọi được.

**Lỗi mà kịch bản này bắt.** Người theo dõi không liên lạc được phường


### DVX-09-05 — J-05 Trưởng Đội 4 quản đơn của đội

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-04, AC-07, AC-08, AC-12, J-05 | E2E | P0 / S1 | d4t | web | J-05 | QR-01, QR-02, QR-05, QR-08, QR-11, QR-12, QR-13, QR-14, QR-17, QR-24, QR-27, QR-30, QR-31, QR-33 | không |

**Điều kiện đầu.** Chromium thật, cửa sổ 1366 × 768, máy chủ và CSDL thật đã nạp bộ dữ liệu mẫu, không giả lập máy chủ. 

**Dữ liệu.** Hai đơn mới của Đội 4; D-G4.

**Các bước.**

1. Tạo đơn thứ nhất. NHÌN: danh sách.
2. Sửa nội dung, báo cáo kết quả. NHÌN: cột kết quả.
3. Tạo đơn thứ hai nhập nhầm, xoá. NHÌN: câu xác nhận.
4. Mở D-G4. NHÌN: form.
5. Đăng nhập d4a, mở đơn thứ nhất. NHÌN: nút Sửa.

**Kết quả mong đợi.**

- Đơn mới ở danh sách.
- Kết quả và giờ hiện ngay.
- Nêu đúng đơn sẽ xoá; đơn rời danh sách.
- Chỉ xem, có nút Nhập kết quả.
- d4a sửa được.

**Lỗi mà kịch bản này bắt.** Trưởng không quản được đơn của đơn vị

