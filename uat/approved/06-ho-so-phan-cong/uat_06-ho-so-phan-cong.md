# UAT — Liên hệ trên hồ sơ phân công (06-ho-so-phan-cong)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g06.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo DVX-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| DVX-06-01 | AC-46 | Form có bốn ô liên hệ, bỏ trống vẫn trình được |
| DVX-06-02 | AC-47 | Kiểm dạng số điện thoại |
| DVX-06-03 | AC-48 | Cập nhật liên hệ sau duyệt không đụng quyết định |
| DVX-06-04 | AC-49 | Hồ sơ Đã trình chưa sửa liên hệ được |
| DVX-06-05 | AC-50 | Liên hệ hiện ở chi tiết, lịch sử lần trình và Excel |
| DVX-06-06 | AC-51 | Hai người cùng cập nhật liên hệ |

### DVX-06-01 — Form có bốn ô liên hệ, bỏ trống vẫn trình được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-46 | GREEN | P1 / S2 | ph | web | L8; S-05 | QR-01, QR-11, QR-18 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Hồ sơ mới; sau đó điền Trưởng CAP "Lê Văn Trưởng", 0903123456.

**Các bước.**

1. Tạo hồ sơ, để trống bốn ô, lưu nháp.
2. Mở lại, điền Trưởng/Phó, lưu nháp, mở lại.
3. Trình duyệt.

**Kết quả mong đợi.**

- Lưu được, bốn ô không có dấu bắt buộc.
- Giá trị còn nguyên.
- Trình được.

**Lỗi mà kịch bản này bắt.** Ô mới chặn hồ sơ đang dở


### DVX-06-02 — Kiểm dạng số điện thoại

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-47 | VALIDATION | P1 / S2 | ph | web | BR-21 | QR-05, QR-18 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Nhận: 0903.123.456; 028 3838 1234; +84903123456; 8 chữ số; 15 chữ số. Từ chối: abc; 7 chữ số; 16 chữ số.

**Các bước.**

1. Nhập từng giá trị ở W-NHAP, lưu.
2. Gửi thẳng máy chủ các giá trị bị từ chối.

**Kết quả mong đợi.**

- Đúng hai nhóm; lỗi cạnh đúng ô, chữ còn.
- 400.

**Lỗi mà kịch bản này bắt.** Từ chối số máy bàn 11 chữ số


### DVX-06-03 — Cập nhật liên hệ sau duyệt không đụng quyết định

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-48 | PERMISSIONS | P0 / S1 | ph | web | L8; S-06 | QR-01, QR-09 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** W-DUYET.

**Các bước.**

1. ph bấm Cập nhật liên hệ, nhập ĐTV do phường phân công, lưu.
2. td sửa SĐT Trưởng/Phó; ph xoá trắng một ô.
3. ph2 gọi thẳng.
4. So quyết định, phiếu, hạn, trạng thái trước và sau.

**Kết quả mong đợi.**

- Hộp thoại điền sẵn giá trị cũ; lưu xong chi tiết hiện giá trị mới và dòng ai sửa, lúc nào, ô nào.
- Cả hai lưu được.
- 403.
- Không đổi.

**Lỗi mà kịch bản này bắt.** Phải huỷ duyệt mới bổ sung được

**Khối tầng sâu.** `access` (xem `uat.json`)


### DVX-06-04 — Hồ sơ Đã trình chưa sửa liên hệ được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-49 | STATE | P1 / S2 | ph | web | BR-22 | QR-27 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** W-TRINH.

**Các bước.**

1. Mở W-TRINH.
2. Gọi thẳng máy chủ.

**Kết quả mong đợi.**

- Nút khoá, nêu lý do và cách làm (rút lại hoặc chờ duyệt).
- Bị từ chối, giá trị không đổi.

**Lỗi mà kịch bản này bắt.** Sửa khi đang chờ duyệt


### DVX-06-05 — Liên hệ hiện ở chi tiết, lịch sử lần trình và Excel

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-50 | GREEN | P1 / S2 | td | web | L8 | QR-06, QR-31 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. W-DUYET có đủ bốn ô.

**Dữ liệu.** Họ tên 60 ký tự.

**Các bước.**

1. Mở chi tiết W-DUYET, nhìn SĐT.
2. Xem khác biệt giữa hai lần trình của W-TRA.
3. Xuất Excel danh sách.

**Kết quả mong đợi.**

- Bốn ô đúng nhãn; SĐT là liên kết gọi.
- Ô liên hệ đã đổi có trong khác biệt.
- Bốn cột có giá trị trùng màn hình, số 0 đầu còn.

**Lỗi mà kịch bản này bắt.** Excel làm mất số 0 đầu


### DVX-06-06 — Hai người cùng cập nhật liên hệ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-51 | GREEN | P1 / S2 | td | web | L8 | QR-05, QR-11 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** W-DUYET.

**Các bước.**

1. ph và td cùng mở hộp thoại.
2. ph lưu, rồi td lưu.

**Kết quả mong đợi.**

- Cả hai mở được.
- td bị báo vừa có thay đổi, chữ đã gõ còn, có nút tải lại.

**Lỗi mà kịch bản này bắt.** Ghi đè im lặng

