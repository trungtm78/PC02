# UAT — Hồi quy (hành vi đang có) (08-hoi-quy)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g08.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo DVX-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| DVX-08-01 | AC-R01 | Tổ của Đội 1 vẫn tạo và sửa đủ ô |
| DVX-08-02 | AC-R02 | ADMIN thấy và sửa mọi đơn |
| DVX-08-03 | AC-R03 | Đơn vị vẫn thấy và sửa Vụ việc, Vụ án của mình |
| DVX-08-04 | AC-R04 | Danh sách Đơn thư cho cùng kết quả với ADMIN |
| DVX-08-05 | AC-R05 | Popup kết quả của Vụ việc như cũ |
| DVX-08-06 | AC-R06 | Hồ sơ phân công không có liên hệ chạy như cũ |
| DVX-08-07 | AC-R07 | Phiếu in Đơn thư lấy đúng đơn vị và kết quả |
| DVX-08-08 | AC-R08 | API cấp quyền từng dòng vẫn chạy |
| DVX-08-09 | AC-R09 | Đơn vị nêu ở bước quy trình mở xem được đơn |
| DVX-08-10 | AC-R10 | Tệp đơn thư với người sửa được đơn |

### DVX-08-01 — Tổ của Đội 1 vẫn tạo và sửa đủ ô

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R01 | GREEN | P0 / S1 | d1b | api | S-03 | — | regression: true — POST/PUT /petitions |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Đơn của Tổ 2 – Đội 1; mẫu quyền có thêm, sửa; rồi mẫu chỉ xem như production.

**Các bước.**

1. Tạo đơn, sửa tên người gửi, nội dung, Đơn vị xử lý.
2. Làm lại bằng người Tổ 1, Tổ 3.
3. Đổi sang mẫu chỉ xem, làm lại.

**Kết quả mong đợi.**

- Mọi lệnh thành công, đọc lại đúng.
- Như trên.
- Xem được, thêm và sửa bị 403.

**Lỗi mà kịch bản này bắt.** Luật mới chặn cả Đội 1


### DVX-08-02 — ADMIN thấy và sửa mọi đơn

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R02 | GREEN | P0 / S1 | ql | api | S-01 | — | regression: true — GET/PUT /petitions |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Toàn bộ đơn.

**Các bước.**

1. Đếm danh sách, so CSDL.
2. Sửa D-T7, D-TRONG.

**Kết quả mong đợi.**

- Hai số bằng nhau.
- Sửa được.

**Lỗi mà kịch bản này bắt.** ADMIN bị lọc phạm vi


### DVX-08-03 — Đơn vị vẫn thấy và sửa Vụ việc, Vụ án của mình

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R03 | GREEN | P0 / S1 | t7a | api | — | — | regression: true — GET/PUT /incidents, /cases |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Vụ việc, vụ án giao Tổ 7 và Tổ 8.

**Các bước.**

1. Hỏi danh sách.
2. Sửa một vụ việc và một vụ án của Tổ 7; thử với Tổ 8.

**Kết quả mong đợi.**

- Chỉ thấy của Tổ 7.
- Tổ 7 sửa được; Tổ 8 bị 403.

**Lỗi mà kịch bản này bắt.** Mẫu mới làm mất quyền Vụ việc, Vụ án


### DVX-08-04 — Danh sách Đơn thư cho cùng kết quả với ADMIN

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R04 | GREEN | P1 / S2 | ql | api | S-01 | — | regression: true — GET /petitions, /petitions/stats, /petitions/export/danh-sach |

**Điều kiện đầu.** Cùng một CSDL, bản mã trước và sau.

**Dữ liệu.** 20 truy vấn: mọi thẻ tìm, mọi cột sắp xếp, trang 1 và 5, xuất Excel.

**Các bước.**

1. Chạy 20 truy vấn ở hai bản mã.
2. So danh sách mã đơn, tổng, thẻ, cột cũ của Excel.

**Kết quả mong đợi.**

- Đều thành công.
- Giống hệt, trừ cột mới.

**Lỗi mà kịch bản này bắt.** Đổi thứ tự hoặc số dòng ngoài ý muốn


### DVX-08-05 — Popup kết quả của Vụ việc như cũ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R05 | GREEN | P1 / S2 | d1b | api | — | — | regression: true — PATCH kết quả Vụ việc |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Một vụ việc của Tổ 2 – Đội 1.

**Các bước.**

1. Nhập kết quả hai lần, rồi xoá trắng.

**Kết quả mong đợi.**

- Lần sau thay lần trước; xoá trắng được.

**Lỗi mà kịch bản này bắt.** Luật chỉ thêm lan sang Vụ việc


### DVX-08-06 — Hồ sơ phân công không có liên hệ chạy như cũ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R06 | GREEN | P0 / S1 | ph | api | S-05 | — | regression: true — /ward-assignments: nháp, trình, duyệt, phiếu |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Hồ sơ không gửi bốn ô mới.

**Các bước.**

1. Lưu nháp, trình, td duyệt, phát hành phiếu.
2. So chữ của phiếu với phiếu mẫu cùng dữ liệu.

**Kết quả mong đợi.**

- Đều thành công.
- Giống hệt trừ số phiếu.

**Lỗi mà kịch bản này bắt.** Ô mới thành bắt buộc hoặc lọt vào phiếu


### DVX-08-07 — Phiếu in Đơn thư lấy đúng đơn vị và kết quả

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R07 | GREEN | P1 / S2 | d1b | api | — | — | regression: true — POST /petitions/:id/export-documents |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-T7-3.

**Các bước.**

1. In Phiếu đề xuất và một mẫu có ô kết quả.
2. Đọc chữ trong tệp.

**Kết quả mong đợi.**

- Đơn vị: "Tổ công tác Số 7"; kết quả là lần mới nhất.

**Lỗi mà kịch bản này bắt.** Phiếu mất chữ đơn vị sau khi nối mã


### DVX-08-08 — API cấp quyền từng dòng vẫn chạy

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R08 | GREEN | P1 / S2 | ql | api | — | — | regression: true — GET/POST/DELETE /admin/data-grants |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** cp, Đội 4, READ.

**Các bước.**

1. Cấp, liệt kê, thu hồi.

**Kết quả mong đợi.**

- Mỗi lệnh thành công; quyền có rồi mất.

**Lỗi mà kịch bản này bắt.** API cũ hỏng


### DVX-08-09 — Đơn vị nêu ở bước quy trình mở xem được đơn

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R09 | GREEN | P1 / S2 | t8a | api | BR-03 | — | regression: true — GET /petitions/:id qua bước quy trình |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. D-T7 có bước đang làm nêu Tổ 8.

**Dữ liệu.** D-T7.

**Các bước.**

1. t8a mở chi tiết.
2. t8a sửa; nhập kết quả.

**Kết quả mong đợi.**

- 200.
- Đều 403.

**Lỗi mà kịch bản này bắt.** Bộ lọc mới cắt đường xem qua quy trình


### DVX-08-10 — Tệp đơn thư với người sửa được đơn

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R10 | GREEN | P1 / S2 | d1b | api | — | — | regression: true — POST/GET/DELETE /documents |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** PDF 200 KB, loại bất kỳ.

**Các bước.**

1. Tải lên, tải xuống, xoá tệp của mình và của người khác trên đơn của tổ.

**Kết quả mong đợi.**

- Đều được; tệp tải xuống giống tệp gốc.

**Lỗi mà kịch bản này bắt.** Luật tệp kết quả siết cả người sửa đơn

