# Vận hành: đơn vị xử lý, tài khoản 17 đơn vị

Dành cho người đưa bản này lên production và người phải lùi lại. Đặc tả: `docs/spec/SPEC.md` (BR-24, BR-27).

Mọi lệnh chạy trên máy chủ, tại `/home/pc02/current/backend`, sau `set -a && . ./.env && set +a`. Lệnh không có `--that` chỉ đọc và in ra màn hình.

## Đưa lên: đúng thứ tự này

| Bước | Lệnh | Đối chiếu trước khi đi tiếp |
| --- | --- | --- |
| 1. Sao lưu | `deploy.sh` tự làm (`/var/backups/pc02/pre-deploy-<sha>-*.sql.gz`) | Tệp có thật, cỡ gần bằng lần trước |
| 2. Deploy | merge vào `main` | `/api/v1/health` trả đúng mã bản |
| 3. Đối soát | `psql "${DATABASE_URL%%\?*}" -c "SELECT * FROM pc02_reconcile_petition_results('<giờ UTC bắt đầu migration>')"` | Chạy lần hai ra `0 \| 0` |
| 4. Tài khoản, chạy thử | `node dist/src/authz/cli/cap-tai-khoan-don-vi.js` | Dùng lại 34, tạo mới 34; đủ 17 đơn vị đổi mẫu |
| 5. Tài khoản, chạy thật | thêm `--that --nguoi-thuc-hien <admin> --ra <thư mục ngoài kho mã> --dia-chi <địa chỉ>` | 18 tệp trong một thư mục mới; ghi lại mã lô |
| 6. Nối đơn, chạy thử | `node dist/src/petitions/cli/nap-don-vi-xu-ly-don-thu.js` | Số đơn lệch không quá 2% so với diễn tập |
| 7. Nối đơn, chạy thật | thêm `--that --xac-nhan <số ở bước 6> --nguoi-thuc-hien <admin>` | Chạy thử lại ra `SẼ NỐI: 0`; ghi lại mã lô |
| 8. Bàn giao | Chép 18 tệp về máy chủ dự án rồi xoá trên máy chủ | Thư mục trên máy chủ trống |

Bước 4–5 phải xong trước bước 6–7. Nối trước thì các đơn vị có lúc sửa, xoá được đơn vừa nối; công cụ nối đơn tự từ chối trong trường hợp này.

## Lùi: đúng thứ tự này

| Bước | Lệnh |
| --- | --- |
| 1. Bỏ nối đơn | `node dist/src/petitions/cli/nap-don-vi-xu-ly-don-thu.js --hoan-tac <mã lô> --nguoi-thuc-hien <admin>` |
| 2. Bỏ tài khoản | `node dist/src/authz/cli/cap-tai-khoan-don-vi.js --hoan-tac <mã lô> --nguoi-thuc-hien <admin>` |
| 3. Dọn mức quyền mới | `psql "${DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/rollback/unit-processing-reach-down.sql` |
| 4. Đổi loại thông báo mới | `psql "${DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/rollback/petition-unit-notices-down.sql` |
| 5. Lùi mã | `bash /home/pc02/bin/rollback.sh` |
| 6. Trả giờ nhật ký về giờ địa phương | `psql "${DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/rollback/audit-log-times-in-utc-down.sql` |
| 7. Gỡ tìm kiếm liên hệ phường (chỉ khi làm bước 8) | `psql "${DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/rollback/ward-contacts-search-down.sql` |
| 8. Gỡ bảng, cột (không bắt buộc) | `psql "${DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/rollback/unit-processing-down.sql` |

**Không được bỏ bước 3.** Bản mã cũ gặp mức quyền `TEAM_CREATED` sẽ từ chối mọi yêu cầu của mọi người.

**Không được bỏ bước 4** khi lùi về bản trước PR #720: bản cũ không đọc được loại thông báo mới, chuông của người đã nhận sẽ báo lỗi. Nếu chỉ lùi từ PR #720 về bản liền trước thì làm bước 4, 5, 6; giữ nguyên tài khoản, đơn đã nối và mức quyền.

Bước 2 bị từ chối nếu sau đó có người sửa quyền của một trong 17 đơn vị: hoàn tác lần sửa ấy ở Phân quyền → Lịch sử trước.

Không khôi phục được: mật khẩu cũ của tài khoản dùng lại (đặt lại ở Quản lý người dùng); lịch sử kết quả nếu chạy bước 8 (kết quả mới nhất vẫn còn trên đơn).

## Việc thường gặp

- **Đơn vị báo không thấy đơn:** mở đơn, xem ô Đơn vị xử lý có đúng tên đơn vị nội bộ không. Chọn lại đơn vị rồi lưu là đơn vị thấy ngay.
- **Đơn không ai ngoài quản trị viên thấy:** đơn không có đơn vị nào. Đây là quy tắc, không phải lỗi.
- **Sau khi chạy công cụ cập nhật từ hệ cũ:** chạy lại bước 6–7; công cụ chỉ nối phần còn thiếu.
- **Cho một người xem nhiều đơn vị:** Quản lý người dùng → Quyền dữ liệu.
- **Thêm đơn vị vào chế độ "chỉ nhập kết quả":** Phân quyền → Tổ → chọn mẫu "Đơn vị xử lý: chỉ nhập kết quả".
- **Xoá cứng một đơn đã có lần báo cáo:** cơ sở dữ liệu từ chối. Dùng xoá mềm trên màn hình.
