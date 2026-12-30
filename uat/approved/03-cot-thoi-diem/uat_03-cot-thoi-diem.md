# UAT — Cột Thời điểm báo cáo (03-cot-thoi-diem)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g03.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo DVX-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| DVX-03-01 | AC-24 | Cột Thời điểm báo cáo đứng ngay sau cột kết quả, kể cả với người đã tuỳ chỉnh cột |
| DVX-03-02 | AC-25 | Sắp xếp theo thời điểm báo cáo |
| DVX-03-03 | AC-26 | Tìm theo ngày báo cáo đúng ở sát nửa đêm |
| DVX-03-04 | AC-27 | Excel danh sách có cột mới, giá trị trùng màn hình |

### DVX-03-01 — Cột Thời điểm báo cáo đứng ngay sau cột kết quả, kể cả với người đã tuỳ chỉnh cột

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-24 | GREEN | P1 / S2 | d1b | web | S-01 | QR-30, QR-31 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. d1b đã lưu bố cục cột từ trước khi có cột mới.

**Dữ liệu.** D-T7-3, D-T7.

**Các bước.**

1. Mở danh sách ở cửa sổ 1366 × 768.
2. Ẩn cột mới rồi tải lại trang.

**Kết quả mong đợi.**

- Cột ngay sau "Kết quả xử lý, giải quyết khác", dạng dd/MM/yyyy HH:mm; đơn chưa báo cáo hiện "—".
- Lựa chọn ẩn được giữ.

**Lỗi mà kịch bản này bắt.** Bố cục đã lưu che mất cột mới


### DVX-03-02 — Sắp xếp theo thời điểm báo cáo

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-25 | GREEN | P1 / S2 | ql | web | S-01 | QR-22 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Toàn bộ đơn mẫu.

**Các bước.**

1. Bấm tiêu đề cột hai lần.
2. Tới trang cuối ở mỗi chiều.

**Kết quả mong đợi.**

- Đúng thứ tự tăng, rồi giảm.
- Đơn chưa có thời điểm ở cuối trong cả hai chiều.

**Lỗi mà kịch bản này bắt.** Giá trị trống nổi lên đầu


### DVX-03-03 — Tìm theo ngày báo cáo đúng ở sát nửa đêm

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-26 | BOUNDARY | P1 / S2 | ql | web | S-01 | QR-34 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Báo cáo lúc 31/12/2026 23:59, 01/01/2027 00:30, 01/01/2027 23:59.

**Các bước.**

1. Tìm khoảng 01/01/2027 đến 01/01/2027.
2. Tìm 31/12/2026.

**Kết quả mong đợi.**

- Đúng 2 đơn có giờ 00:30 và 23:59 ngày 01/01.
- Đúng 1 đơn.

**Lỗi mà kịch bản này bắt.** Lọc theo giờ UTC, lệch 7 giờ


### DVX-03-04 — Excel danh sách có cột mới, giá trị trùng màn hình

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-27 | GREEN | P1 / S2 | t7a | web | S-01 | QR-06 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Danh sách của t7a.

**Các bước.**

1. Xuất Excel danh sách.
2. So 10 dòng với màn hình.

**Kết quả mong đợi.**

- Cột "Thời điểm báo cáo" ngay sau cột kết quả.
- Giá trị trùng; số dòng bằng tổng trên màn hình.

**Lỗi mà kịch bản này bắt.** Xuất thiếu cột hoặc lệch giờ

