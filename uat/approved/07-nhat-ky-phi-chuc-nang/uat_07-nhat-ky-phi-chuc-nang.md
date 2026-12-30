# UAT — Nhật ký và phi chức năng (07-nhat-ky-phi-chuc-nang)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g07.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo DVX-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| DVX-07-01 | AC-52 | Mỗi thao tác một dòng nhật ký, không lộ nội dung |
| DVX-07-02 | AC-53 | Tốc độ trên 51.000 đơn |
| DVX-07-03 | AC-54 | Migration nhanh và lùi được |

### DVX-07-01 — Mỗi thao tác một dòng nhật ký, không lộ nội dung

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-52 | DATA | P0 / S1 | ql | api | BR-23 | — | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp.

**Dữ liệu.** Nhập kết quả D-T7; sửa kết quả D-T7-3 trong form; sửa ghi chú D-T7-3; đổi đơn vị D-T7; lưu quyền cp; cập nhật liên hệ W-DUYET; một lô mỗi công cụ.

**Các bước.**

1. Làm lần lượt các việc.
2. Đọc nhật ký.
3. Tìm nội dung kết quả, SĐT, mật khẩu trong nhật ký.

**Kết quả mong đợi.**

- Đều thành công.
- Mỗi việc đúng 1 dòng (sửa kết quả trong form: 1 dòng sửa đơn, 1 dòng thêm kết quả), đúng người, đối tượng, giờ; đổi đơn vị có đơn vị cũ và mới.
- 0 lần xuất hiện.

**Lỗi mà kịch bản này bắt.** Nhật ký chép dữ liệu nhạy cảm

**Khối tầng sâu.** `audit_assert` (xem `uat.json`)


### DVX-07-02 — Tốc độ trên 51.000 đơn

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-53 | PERFORMANCE | P1 / S2 | t7a | api | NF-01 | — | không |

**Điều kiện đầu.** BẢN-SAO sau hai công cụ.

**Dữ liệu.** 10 tài khoản đơn vị cùng lúc.

**Các bước.**

1. Gọi danh sách, thẻ thống kê, lưu kết quả, mỗi loại 100 lượt.

**Kết quả mong đợi.**

- p95 danh sách ≤ 1,5 giây; thẻ ≤ 2 giây; lưu ≤ 500 ms; không lỗi.

**Lỗi mà kịch bản này bắt.** Điều kiện ba cột làm quét toàn bảng

**Khối tầng sâu.** `perf_budget` (xem `uat.json`)


### DVX-07-03 — Migration nhanh và lùi được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-54 | GREEN | P1 / S2 | vh | cli | NF-03 | — | không |

**Điều kiện đầu.** BẢN-SAO ở lược đồ production.

**Dữ liệu.** Hai migration và kịch bản lùi.

**Các bước.**

1. Chạy migration, bấm giờ.
2. Chạy cả hai công cụ, rồi lùi đủ bốn bước ở BR-27, khởi động bản mã cũ, mở danh sách.
3. Chạy migration lần nữa.

**Kết quả mong đợi.**

- ≤ 3 phút.
- Bản cũ chạy được, kết quả mới nhất của đơn còn nguyên.
- Thành công.

**Lỗi mà kịch bản này bắt.** Không lùi được sau khi deploy

