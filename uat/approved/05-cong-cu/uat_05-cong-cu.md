# UAT — Công cụ nạp đơn vị và tài khoản (05-cong-cu)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g05.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo DVX-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| DVX-05-01 | AC-36 | Chạy thử công cụ nạp đơn vị không ghi gì |
| DVX-05-02 | AC-37 | Biến thể tên nối đúng, tên mơ hồ để lại, chạy lại không đổi |
| DVX-05-03 | AC-38 | Hoàn tác lô nạp đơn vị |
| DVX-05-04 | AC-39 | Đơn vị tạo của đơn cũ |
| DVX-05-05 | AC-40 | Đủ 68 tài khoản đúng tên; chạy lại không tạo thêm, không đổi mật khẩu |
| DVX-05-06 | AC-41 | Đăng nhập được bằng mật khẩu trong Excel và bị buộc đổi |
| DVX-05-07 | AC-42 | Tệp tổng và 17 tệp riêng |
| DVX-05-08 | AC-43 | Mật khẩu không lọt ra ngoài Excel |
| DVX-05-09 | AC-44 | Cờ điều phối tắt, khoá riêng của Tổ 10 còn |
| DVX-05-10 | AC-45 | Hoàn tác lô tài khoản |
| DVX-05-11 | AC-57 | Thứ tự hai công cụ được máy ép |
| DVX-05-12 | AC-58 | Mẫu mới chỉ đổi phần Đơn thư |
| DVX-05-13 | AC-62 | Tài khoản bị khoá và tên trùng |

### DVX-05-01 — Chạy thử công cụ nạp đơn vị không ghi gì

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-36 | GREEN | P1 / S2 | vh | cli | L6 | — | không |

**Điều kiện đầu.** BẢN-SAO đã chạy migration, đã chạy công cụ tài khoản. 

**Dữ liệu.** Lệnh không có cờ ghi thật.

**Các bước.**

1. Chạy thử, giữ màn hình lệnh.
2. So toàn bộ bảng đơn thư trước và sau.

**Kết quả mong đợi.**

- In số đơn từng đơn vị, 20 dòng mẫu, danh sách tên không xác định, số người và số đơn thấy thêm hoặc mất.
- Không dòng nào đổi.

**Lỗi mà kịch bản này bắt.** Chạy thử vẫn ghi


### DVX-05-02 — Biến thể tên nối đúng, tên mơ hồ để lại, chạy lại không đổi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-37 | GREEN | P0 / S1 | vh | cli | BR-24 | — | không |

**Điều kiện đầu.** BẢN-SAO đã chạy migration, đã chạy công cụ tài khoản. 

**Dữ liệu.** "BCH Đội 4", "Tổ Công tác số 5", "Cơ sở 1 - PC02 Công an TP. HCM", "PC02 Cơ sở 2 (Vũng Tàu)"; mơ hồ: "Đội 3, Thanh Tra PC02 (…)", "Lưu đơn (tổ 2 Đội 1)", "Tổ hình sự khu vực 3".

**Các bước.**

1. Chạy thật với số lượng vừa đọc.
2. Xem đơn vị của từng tên.
3. Chạy thật với số lượng sai.
4. Chạy lại.

**Kết quả mong đợi.**

- Có mã lô, số dòng đổi bằng số chạy thử.
- Bốn tên đầu nối đúng; ba tên mơ hồ không nối và có trong danh sách.
- Bị từ chối, không ghi.
- Đổi 0 dòng.

**Lỗi mà kịch bản này bắt.** Khớp một phần tên, giao nhầm đơn vị


### DVX-05-03 — Hoàn tác lô nạp đơn vị

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-38 | GREEN | P1 / S2 | vh | cli | L6 | — | không |

**Điều kiện đầu.** BẢN-SAO đã chạy migration, đã chạy công cụ tài khoản. Vừa chạy thật; sau đó 1 đơn được đổi đơn vị xử lý bằng tay.

**Dữ liệu.** Mã lô.

**Các bước.**

1. Hoàn tác theo mã lô.
2. Hoàn tác lần nữa.

**Kết quả mong đợi.**

- Mọi đơn khác về đúng giá trị trước; đơn sửa tay được bỏ qua và nêu tên.
- Báo lô đã hoàn tác, không đổi gì.

**Lỗi mà kịch bản này bắt.** Hoàn tác đè thay đổi của người dùng


### DVX-05-04 — Đơn vị tạo của đơn cũ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-39 | GREEN | P1 / S2 | vh | cli | BR-01 | — | không |

**Điều kiện đầu.** BẢN-SAO ở lược đồ production.

**Dữ liệu.** Đơn do người Tổ 2 – Đội 1 nhập; do người tổ gốc nhập; do người hai đơn vị nhập.

**Các bước.**

1. Chạy migration.
2. Đọc đơn vị tạo của ba nhóm.

**Kết quả mong đợi.**

- Thành công.
- Nhóm 1 là Tổ 2 – Đội 1; nhóm 2 và 3 để trống.

**Lỗi mà kịch bản này bắt.** Gán tổ gốc làm đơn vị tạo, cả PC02 thấy đơn chưa phân


### DVX-05-05 — Đủ 68 tài khoản đúng tên; chạy lại không tạo thêm, không đổi mật khẩu

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-40 | DATA | P0 / S1 | vh | cli | BR-18 | — | không |

**Điều kiện đầu.** BẢN-SAO đã chạy migration, 34 tài khoản có sẵn.

**Dữ liệu.** 17 đơn vị.

**Các bước.**

1. Chạy thử, rồi chạy thật.
2. Đếm và đọc tên.
3. Chạy thật lần hai.

**Kết quả mong đợi.**

- Báo dùng lại 34, tạo mới 34.
- Mỗi đơn vị 4 tài khoản, 1 cờ trưởng, tên "Tổng hợp Đội 2 (1)", "… (Trưởng)"; không có "(TT)".
- Tạo 0, đổi mật khẩu 0; tệp lô trước còn nguyên.

**Lỗi mà kịch bản này bắt.** Chạy lại đặt lại mật khẩu đã gửi đi

**Khối tầng sâu.** `db_assert` (xem `uat.json`)


### DVX-05-06 — Đăng nhập được bằng mật khẩu trong Excel và bị buộc đổi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-41 | GREEN | P0 / S1 | vh | web | BR-19 | QR-05 | không |

**Điều kiện đầu.** Vừa cấp tài khoản.

**Dữ liệu.** Mọi dòng của tệp tổng.

**Các bước.**

1. Đăng nhập từng dòng có mật khẩu qua máy chủ.
2. Trên trình duyệt, đăng nhập 1 tài khoản mỗi loại (Đội, Cơ sở, Tổ), đổi mật khẩu.

**Kết quả mong đợi.**

- Mọi dòng có mật khẩu đăng nhập được; dòng "Giữ mật khẩu đang dùng" không có mật khẩu.
- Bị đưa tới màn đổi mật khẩu; đổi xong vào hệ thống, mật khẩu cũ hết dùng được.

**Lỗi mà kịch bản này bắt.** Excel lệch với mật khẩu trong hệ thống


### DVX-05-07 — Tệp tổng và 17 tệp riêng

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-42 | GREEN | P1 / S2 | vh | cli | L7 | — | không |

**Điều kiện đầu.** Vừa cấp tài khoản vào thư mục ngoài kho mã.

**Dữ liệu.** 18 tệp.

**Các bước.**

1. Mở tệp tổng và 17 tệp riêng.
2. Chạy với thư mục nằm trong kho mã.

**Kết quả mong đợi.**

- Tệp tổng 68 dòng; mỗi tệp riêng 4 dòng, chỉ của đơn vị đó; đủ 6 cột.
- Bị từ chối, CSDL không đổi.

**Lỗi mà kịch bản này bắt.** Tệp riêng lộ mật khẩu đơn vị khác


### DVX-05-08 — Mật khẩu không lọt ra ngoài Excel

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-43 | RED | P0 / S1 | vh | cli | BR-19 | — | không |

**Điều kiện đầu.** Vừa cấp tài khoản, giữ màn hình lệnh.

**Dữ liệu.** Mọi mật khẩu trong tệp tổng.

**Các bước.**

1. Tìm từng mật khẩu trong màn hình lệnh, nhật ký máy chủ, mọi bảng CSDL, cây kho mã.

**Kết quả mong đợi.**

- 0 lần xuất hiện.

**Lỗi mà kịch bản này bắt.** Lô công cụ lưu mật khẩu dạng đọc được


### DVX-05-09 — Cờ điều phối tắt, khoá riêng của Tổ 10 còn

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-44 | GREEN | P0 / S1 | t10a | web | BR-20 | QR-27 | không |

**Điều kiện đầu.** BẢN-SAO sau hai công cụ.

**Dữ liệu.** doi4, doi5 (tài khoản cũ), t10a.

**Các bước.**

1. Đăng nhập tài khoản cũ doi4, đếm đơn.
2. t10a mở đơn được giao, nhập kết quả.
3. t10a thử tạo đơn.

**Kết quả mong đợi.**

- Chỉ thấy đơn của Đội 4.
- Lưu được.
- Không có nút; gọi thẳng 403.

**Lỗi mà kịch bản này bắt.** Tài khoản cũ còn đọc mọi đơn


### DVX-05-10 — Hoàn tác lô tài khoản

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-45 | GREEN | P1 / S2 | vh | cli | L7 | — | không |

**Điều kiện đầu.** BẢN-SAO sau công cụ tài khoản, chưa nạp đơn vị.

**Dữ liệu.** Mã lô.

**Các bước.**

1. Hoàn tác.
2. Đọc lại.

**Kết quả mong đợi.**

- In cảnh báo về mật khẩu.
- 34 tài khoản mới bị khoá; tên, cờ điều phối, mẫu quyền như trước.

**Lỗi mà kịch bản này bắt.** Không có đường lùi


### DVX-05-11 — Thứ tự hai công cụ được máy ép

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-57 | GREEN | P0 / S1 | vh | cli | BR-27 | — | không |

**Điều kiện đầu.** BẢN-SAO đã chạy migration.

**Dữ liệu.** Hai công cụ.

**Các bước.**

1. Chạy thật công cụ nạp đơn vị trước.
2. Chạy công cụ tài khoản, rồi nạp đơn vị, rồi hoàn tác công cụ tài khoản.

**Kết quả mong đợi.**

- Bị từ chối, nêu đơn vị chưa có mẫu mới.
- Hoàn tác bị từ chối vì lô nạp đơn vị còn hiệu lực.

**Lỗi mà kịch bản này bắt.** Đơn vị sửa, xoá được hàng nghìn đơn vừa nối


### DVX-05-12 — Mẫu mới chỉ đổi phần Đơn thư

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-58 | GREEN | P0 / S1 | vh | cli | BR-27 | — | không |

**Điều kiện đầu.** BẢN-SAO có mẫu quyền như production sau 22/12.

**Dữ liệu.** Quyền hiệu lực của mọi tài khoản 17 đơn vị.

**Các bước.**

1. Xuất quyền hiệu lực trước và sau công cụ tài khoản.
2. So sánh.
3. Sửa tay mẫu mới rồi chạy lại công cụ.

**Kết quả mong đợi.**

- 17/17 đơn vị mang mẫu mới.
- Khác biệt chỉ nằm ở quyền Đơn thư; chỉnh sửa ngày 22/12 của quản trị ở phần khác còn nguyên.
- Dừng, báo mẫu lệch, không gán.

**Lỗi mà kịch bản này bắt.** Mất quyền Vụ việc, Vụ án


### DVX-05-13 — Tài khoản bị khoá và tên trùng

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-62 | GREEN | P1 / S2 | vh | cli | mục 6 | — | không |

**Điều kiện đầu.** BẢN-SAO: khoá `cs1.canbo`; hoặc tạo người lạ tên `doi2.canbo2`.

**Dữ liệu.** Hai tình huống, chạy riêng.

**Các bước.**

1. Chạy thật với tình huống 1.
2. Chạy thật với tình huống 2.

**Kết quả mong đợi.**

- Liệt kê `cs1.canbo` đang khoá, không mở; Excel ghi chú.
- Dừng, nêu `doi2.canbo2`, không đổi gì.

**Lỗi mà kịch bản này bắt.** Chiếm tài khoản của người khác

