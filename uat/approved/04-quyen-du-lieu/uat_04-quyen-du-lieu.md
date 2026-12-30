# UAT — Quyền quản lý dữ liệu (04-quyen-du-lieu)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g04.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo DVX-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| DVX-04-01 | AC-28 | Cấp Xem Đội 4: thấy trong 5 giây, không có nút ghi |
| DVX-04-02 | AC-29 | Cấp Cập nhật Đội 4: đúng bằng quyền thành viên |
| DVX-04-03 | AC-30 | Quyền cấp áp cho Vụ việc, Vụ án |
| DVX-04-04 | AC-31 | Danh sách đơn vị đúng người đúng loại; máy chủ chặn mã bị cấm |
| DVX-04-05 | AC-32 | Chọn tất cả và quan hệ hai ô |
| DVX-04-06 | AC-33 | Bỏ hết quyền thì về phạm vi ban đầu |
| DVX-04-07 | AC-34 | Hai quản trị cùng sửa |
| DVX-04-08 | AC-35 | Chỉ quản trị dùng được; mở cho ADMIN chỉ có lời giải thích |
| DVX-04-09 | AC-61 | Đơn vị ngừng hoạt động thì quyền cấp hết hiệu lực |

### DVX-04-01 — Cấp Xem Đội 4: thấy trong 5 giây, không có nút ghi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-28 | E2E | P0 / S1 | ql | web | L5; S-04 | QR-01, QR-08, QR-27 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. cp đang đăng nhập ở trình duyệt khác.

**Dữ liệu.** cp; Xem Đội 4.

**Các bước.**

1. ql mở Quản lý người dùng, bấm "Quyền dữ liệu" ở dòng cp, tích Xem Đội 4, lưu.
2. Sau 5 giây cp tải lại danh sách.

**Kết quả mong đợi.**

- Thông báo "Đã lưu quyền dữ liệu của …: xem 1, cập nhật 0 đơn vị".
- cp thấy D-G4, D-4TAO; hai đơn không có nút sửa hay nhập.

**Lỗi mà kịch bản này bắt.** Phải đăng nhập lại mới có quyền


### DVX-04-02 — Cấp Cập nhật Đội 4: đúng bằng quyền thành viên

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-29 | PERMISSIONS | P0 / S1 | cp | web | BR-15 | QR-27 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. cp có Cập nhật Đội 4.

**Dữ liệu.** D-G4, D-4TAO.

**Các bước.**

1. cp nhập kết quả D-G4.
2. cp sửa tên người gửi D-G4.
3. cp sửa D-4TAO.
4. Lặp lại cả ba bằng d4a.

**Kết quả mong đợi.**

- Được.
- Không có đường sửa; gọi thẳng 403.
- Được.
- Kết quả của cp trùng d4a ở mọi bước.

**Lỗi mà kịch bản này bắt.** Người được cấp có quyền rộng hơn thành viên

**Khối tầng sâu.** `access` (xem `uat.json`)


### DVX-04-03 — Quyền cấp áp cho Vụ việc, Vụ án

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-30 | GREEN | P1 / S2 | cp | api | BR-15 | — | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. Đội 4 có 2 vụ việc, 1 vụ án; Đội 1 có 1 vụ việc chưa có tổ.

**Dữ liệu.** Xem Đội 4, rồi Cập nhật Đội 4, rồi Xem Đội 1.

**Các bước.**

1. Ở mỗi mức, cp hỏi danh sách và thử sửa một vụ việc của Đội 4.
2. Với Đội 1, cp hỏi vụ việc chưa có tổ.

**Kết quả mong đợi.**

- Xem: thấy, sửa bị 403. Cập nhật: thấy và sửa được như d4a.
- Không thấy vụ việc chưa có tổ.

**Lỗi mà kịch bản này bắt.** Chỉ Đơn thư theo quyền cấp


### DVX-04-04 — Danh sách đơn vị đúng người đúng loại; máy chủ chặn mã bị cấm

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-31 | GREEN | P1 / S2 | ql | web | BR-16; S-04 | QR-20, QR-23 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Người dùng cp (Đội 3); mã Đội 3, một phường, tổ gốc, một quận đã ngừng.

**Các bước.**

1. Mở hộp thoại của cp.
2. Gửi thẳng từng mã bị cấm tới API mới và API từng dòng.

**Kết quả mong đợi.**

- Có Đội 1, 7, 8, 9 và 16 đơn vị còn lại; không có Đội 3, phường/xã, tổ gốc, đơn vị ngừng; Đội 3 hiện ở phần "đang thuộc về".
- Mọi lệnh 400, quyền không đổi.

**Lỗi mà kịch bản này bắt.** API cũ lách được luật mới


### DVX-04-05 — Chọn tất cả và quan hệ hai ô

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-32 | GREEN | P1 / S2 | ql | web | S-04 | QR-21, QR-31 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Hộp thoại của cp.

**Các bước.**

1. Bấm Chọn tất cả ở cột Cập nhật.
2. Bỏ Xem Đội 4.
3. Gõ "to cong tac so 1".
4. Đi hết hộp thoại bằng bàn phím.

**Kết quả mong đợi.**

- Cả hai cột tích hết, số đang chọn bằng số đơn vị.
- Cập nhật Đội 4 tự bỏ; số giảm 1.
- Còn Tổ công tác Số 1 và Số 10; lựa chọn của dòng bị ẩn không mất.
- Tới được mọi ô và nút.

**Lỗi mà kịch bản này bắt.** Chọn tất cả chỉ tác động dòng đang lọc mà không báo


### DVX-04-06 — Bỏ hết quyền thì về phạm vi ban đầu

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-33 | GREEN | P0 / S1 | ql | web | BR-17 | QR-01 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. cp đang có Xem tất cả, Cập nhật Đội 4.

**Dữ liệu.** Bỏ hết.

**Các bước.**

1. Ghi số đơn của cp trước khi cấp.
2. Bỏ hết, lưu.
3. Sau 5 giây hỏi lại.

**Kết quả mong đợi.**

- Có số để so.
- Thông báo xem 0, cập nhật 0.
- Số đơn bằng đúng số ban đầu.

**Lỗi mà kịch bản này bắt.** Còn sót dòng quyền cũ


### DVX-04-07 — Hai quản trị cùng sửa

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-34 | GREEN | P1 / S2 | ql2 | web | BR-17 | QR-05, QR-11 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** ql và ql2 cùng mở hộp thoại của cp.

**Các bước.**

1. ql lưu Xem Đội 4.
2. ql2 lưu Xem Đội 5.
3. Lặp lại, ql dùng API từng dòng.

**Kết quả mong đợi.**

- Thành công.
- ql2 bị báo có người vừa sửa và thấy giá trị mới; Đội 4 không bị mất.
- ql2 cũng bị báo như trên.

**Lỗi mà kịch bản này bắt.** Người sau đè người trước


### DVX-04-08 — Chỉ quản trị dùng được; mở cho ADMIN chỉ có lời giải thích

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-35 | PERMISSIONS | P0 / S1 | ql | web | BR-16 | QR-27 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** cp, d4t, d1a; người dùng ql2.

**Các bước.**

1. Các tài khoản không phải ADMIN mở Quản lý người dùng và gọi API.
2. ql mở hộp thoại của ql2.

**Kết quả mong đợi.**

- Không thấy nút; API 403.
- Câu "Quản trị viên đã thấy toàn bộ", không có ô chọn.

**Lỗi mà kịch bản này bắt.** Trưởng đơn vị tự cấp quyền

**Khối tầng sâu.** `access` (xem `uat.json`)


### DVX-04-09 — Đơn vị ngừng hoạt động thì quyền cấp hết hiệu lực

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-61 | GREEN | P1 / S2 | ql | api | BR-16 | — | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. cp được Xem một tổ thử có 2 đơn.

**Dữ liệu.** Ngừng hoạt động tổ thử.

**Các bước.**

1. ql ngừng tổ thử.
2. Sau 5 giây cp hỏi danh sách.

**Kết quả mong đợi.**

- Thành công.
- cp không còn thấy 2 đơn.

**Lỗi mà kịch bản này bắt.** Quyền treo trên đơn vị đã đóng

