# Sổ phủ — Đơn vị xử lý, lịch sử kết quả (31/12/2026)

Sinh từ `_build.py`. Mỗi dòng là một tiêu chí chấp nhận của `docs/spec/SPEC.md` mục 5 và các kịch bản phủ nó. Chưa kịch bản nào được chạy, nên đây là độ phủ của việc VIẾT, không phải của việc ĐO.

`risk=CRITICAL` (đổi phạm vi dữ liệu và quyền ghi Đơn thư). `M2` (độ phức tạp của mã) và `FP` chưa khai được vì mã chưa tồn tại: sàn `TC_min` chưa phải ENSEMBLE, số kịch bản ở đây chỉ là hệ quả của việc phủ từng AC và từng hành trình.

| cov_id | Kịch bản | Số kịch bản |
| --- | --- | --- |
| AC-01 | DVX-01-01, DVX-09-01 | 2 |
| AC-02 | DVX-01-02 | 1 |
| AC-03 | DVX-01-03 | 1 |
| AC-04 | DVX-01-04, DVX-09-05 | 2 |
| AC-05 | DVX-01-05 | 1 |
| AC-06 | DVX-01-06, DVX-09-02 | 2 |
| AC-07 | DVX-01-07, DVX-09-05 | 2 |
| AC-08 | DVX-01-08, DVX-09-05 | 2 |
| AC-09 | DVX-01-09, DVX-09-01 | 2 |
| AC-10 | DVX-01-10 | 1 |
| AC-11 | DVX-01-11 | 1 |
| AC-12 | DVX-02-01, DVX-09-01, DVX-09-05 | 3 |
| AC-13 | DVX-02-01, DVX-09-02 | 2 |
| AC-14 | DVX-02-02 | 1 |
| AC-15 | DVX-02-03 | 1 |
| AC-16 | DVX-02-04 | 1 |
| AC-17 | DVX-02-05 | 1 |
| AC-18 | DVX-02-06 | 1 |
| AC-19 | DVX-02-07 | 1 |
| AC-20 | DVX-02-08, DVX-09-01 | 2 |
| AC-21 | DVX-02-09, DVX-09-01 | 2 |
| AC-22 | DVX-02-10 | 1 |
| AC-23 | DVX-02-11 | 1 |
| AC-24 | DVX-03-01, DVX-09-02 | 2 |
| AC-25 | DVX-03-02 | 1 |
| AC-26 | DVX-03-03, DVX-09-01 | 2 |
| AC-27 | DVX-03-04, DVX-09-02 | 2 |
| AC-28 | DVX-04-01, DVX-09-03 | 2 |
| AC-29 | DVX-04-02, DVX-09-03 | 2 |
| AC-30 | DVX-04-03 | 1 |
| AC-31 | DVX-04-04 | 1 |
| AC-32 | DVX-04-05, DVX-09-03 | 2 |
| AC-33 | DVX-04-06, DVX-09-03 | 2 |
| AC-34 | DVX-04-07 | 1 |
| AC-35 | DVX-04-08 | 1 |
| AC-36 | DVX-05-01 | 1 |
| AC-37 | DVX-05-02 | 1 |
| AC-38 | DVX-05-03 | 1 |
| AC-39 | DVX-05-04 | 1 |
| AC-40 | DVX-05-05 | 1 |
| AC-41 | DVX-05-06, DVX-09-01 | 2 |
| AC-42 | DVX-05-07 | 1 |
| AC-43 | DVX-05-08 | 1 |
| AC-44 | DVX-05-09 | 1 |
| AC-45 | DVX-05-10 | 1 |
| AC-46 | DVX-06-01, DVX-09-04 | 2 |
| AC-47 | DVX-06-02 | 1 |
| AC-48 | DVX-06-03, DVX-09-04 | 2 |
| AC-49 | DVX-06-04 | 1 |
| AC-50 | DVX-06-05, DVX-09-04 | 2 |
| AC-51 | DVX-06-06 | 1 |
| AC-52 | DVX-07-01, DVX-09-03 | 2 |
| AC-53 | DVX-07-02 | 1 |
| AC-54 | DVX-07-03 | 1 |
| AC-55 | DVX-01-12 | 1 |
| AC-56 | DVX-01-13 | 1 |
| AC-57 | DVX-05-11 | 1 |
| AC-58 | DVX-05-12 | 1 |
| AC-59 | DVX-02-12 | 1 |
| AC-60 | DVX-02-13 | 1 |
| AC-61 | DVX-04-09 | 1 |
| AC-62 | DVX-05-13 | 1 |
| AC-63 | DVX-02-14 | 1 |
| AC-64 | DVX-02-15 | 1 |
| AC-65 | DVX-01-14 | 1 |
| AC-R01 | DVX-08-01 | 1 |
| AC-R02 | DVX-08-02 | 1 |
| AC-R03 | DVX-08-03 | 1 |
| AC-R04 | DVX-08-04 | 1 |
| AC-R05 | DVX-08-05 | 1 |
| AC-R06 | DVX-08-06 | 1 |
| AC-R07 | DVX-08-07 | 1 |
| AC-R08 | DVX-08-08 | 1 |
| AC-R09 | DVX-08-09 | 1 |
| AC-R10 | DVX-08-10 | 1 |
| J-01 | DVX-09-01 | 1 |
| J-02 | DVX-09-02 | 1 |
| J-03 | DVX-09-03 | 1 |
| J-04 | DVX-09-04 | 1 |
| J-05 | DVX-09-05 | 1 |

## Khối tầng sâu chưa khai

Hợp đồng bàn giao đòi khối `access`, `db_assert`, `audit_assert`, `perf_budget`, `idempotency` cho các loại kịch bản SECURITY / PERMISSIONS, DATA, PERFORMANCE. Kịch bản nào chưa có địa chỉ route hoặc tên bảng để khai thì mang `deep_block_pending` và các cổng quyền, dữ liệu, hiệu năng của bộ chạy báo KHÔNG ÁP cho nó. Bảng dưới liệt kê những kịch bản còn nợ.

| Kịch bản | Khối còn nợ |
| --- | --- |

Không còn kịch bản nào mang `deep_block_pending`.

## Khối tầng sâu đã khai

Khối khai trong `uat.json` của từng nhóm, từ các tham số `access`, `db`, `audit`, `idem`, `perf` của `S()` ở `_nguon/g*.py`. Giá trị lấy từ SPEC (ma trận mục 2 và các AC mà kịch bản nêu); địa chỉ route, tên bảng và tên thực thể nhật ký lấy từ mã hiện có. Chỗ giữ chỗ `{petition:NHÃN}`, `{ward:NHÃN}`, `{user:TÀI-KHOẢN}`, `{team:NHÃN}`, `{file:NHÃN}` do bộ chạy thay bằng mã thật của bộ dữ liệu mẫu trước khi gọi. Các khoá ngoài hợp đồng (`also`, `body`, `auth_role`, `expected_status_by_role`, `spec_row`, `note`) là phần mở rộng cho bộ chạy của dự án; công cụ chung bỏ qua chúng và chỉ đo khối chính.

| Kịch bản | Loại | Khối đã khai |
| --- | --- | --- |
| DVX-01-03 | SECURITY | `access` |
| DVX-01-05 | PERMISSIONS | `access` |
| DVX-01-07 | SECURITY | `access` |
| DVX-02-03 | DATA | `db_assert` |
| DVX-02-04 | DATA | `idempotency` |
| DVX-02-07 | DATA | `db_assert` |
| DVX-02-09 | SECURITY | `access` |
| DVX-02-10 | PERMISSIONS | `access` |
| DVX-02-11 | PERFORMANCE | `perf_budget` |
| DVX-02-15 | DATA | `db_assert` |
| DVX-04-02 | PERMISSIONS | `access` |
| DVX-04-08 | PERMISSIONS | `access` |
| DVX-05-05 | DATA | `db_assert` |
| DVX-06-03 | PERMISSIONS | `access` |
| DVX-07-01 | DATA | `audit_assert` |
| DVX-07-02 | PERFORMANCE | `perf_budget` |
