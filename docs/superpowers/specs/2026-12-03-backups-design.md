# Thiết kế: Sao lưu tự động + hệ thống quản lý sao lưu (anh duyệt 03/12/2026)


## Context

Rà soát production 03/12 cho thấy **sao lưu hằng ngày chưa từng chạy**: `/etc/cron.d/pc02-backup` (02:30) có, nhưng gói `cron` không được cài. Bản sao lưu duy nhất là bản `deploy.sh` tạo trước mỗi lần deploy (gần nhất 26/11; em đã tạo tay `manual-20261203_135242.sql.gz`). Mọi bản nằm cùng ổ máy ảo: máy ảo hỏng là mất cả dữ liệu lẫn bản sao lưu. `scripts/deploy/offsite-backup.sh` (rclone → B2, 08/2026) chưa từng được cài; không ai biết khi sao lưu hỏng; chưa từng thử khôi phục.

Anh chốt 03/12: nơi lưu ngoài máy là **Viettel Cloud Object Storage**; màn quản lý **xem + Sao lưu ngay + thử khôi phục** cho ADMIN, khôi phục đè production vẫn chỉ bằng lệnh trên máy chủ.

## Số đo (production, chỉ đọc 03/12)
- CSDL `pc02_case_mgmt` 1,65 GB, bản dump `-Fc -Z9` ≈ 191 MB, 169 bảng; `uploads/` 86 MB; `keys/` 16 KB; `.env` 1,5 KB.
- Tài khoản CSDL của ứng dụng `pc02_user` có **CREATEDB** (thử khôi phục vào CSDL tạm được), không superuser. `pg_dump`/`pg_restore` 16.15 có sẵn. `/var/backups/pc02` thuộc `pc02`, chế độ 700, đang 12 GB bản pre-deploy. Ổ còn 137 GB.
- `pc02` không có sudo không mật khẩu; máy không có cron, không có rclone. Backend có sẵn bộ lập lịch (`scheduler/`), thông báo chuông `notification-event.service.ts` `sendInApp`.

## Hai cách đã cân
- **A (chọn): module `backups` chạy trong backend** (tiến trình `pc02`): không cần quyền root, chung kho mã và CI, ca kiểm được, màn quản lý đọc thẳng dữ liệu của chính nó. Điểm yếu: backend sập thì không sao lưu → bù bằng cảnh báo quá hạn và bản pre-deploy của `deploy.sh` (giữ nguyên).
- B (loại): systemd timer + kịch bản shell, ứng dụng đọc tệp trạng thái. Cần anh chạy sudo để cài, "Sao lưu ngay" phải đi đường vòng qua tệp kích hoạt, khó kiểm thử.

## Thiết kế

### 1. Một lượt sao lưu (`BackupRunner`)
- Khoá tư vấn PostgreSQL: mỗi lúc một lượt. Trong một giao dịch `REPEATABLE READ`: `pg_export_snapshot()` + đếm chính xác `count(*)` từng bảng; `pg_dump -Fc -Z9 --snapshot=<id>` → **số dòng ghi lúc sao lưu khớp tuyệt đối với bản dump**.
- Ba hiện vật: `db-<thời điểm>.dump`, `uploads-<thời điểm>.tar.gz`, `secrets-<thời điểm>.tar.gz` (`.env` + `keys/`, chỉ đẩy ra ngoài, không giữ bản rời ở máy). Ghi kích thước + SHA-256; dump nhỏ hơn 1 MB hoặc `pg_restore -l` hỏng ⇒ THẤT BẠI (cùng luật với `deploy.sh`).
- Lịch: 02:30 hằng ngày (giờ VN). Nút "Sao lưu ngay" (ADMIN, có lý do). Huỷ lượt đang chạy ⇒ dừng tiến trình con, xoá tệp dở, trạng thái HUỶ.

### 2. Đẩy ra Viettel Object Storage (S3-compatible)
- `@aws-sdk/client-s3` + `@aws-sdk/lib-storage` (tải từng phần). Cấu hình trong `/home/pc02/shared/.env`: `BACKUP_S3_ENDPOINT`, `BACKUP_S3_REGION`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY`, `BACKUP_S3_SECRET_KEY`. Khoá chỉ cấp quyền trên đúng bucket đó; bật khoá đối tượng/không cho xoá nếu Viettel hỗ trợ.
- **Mã hoá trước khi gửi, khoá giải mã KHÔNG nằm trên máy chủ:** mỗi tệp một khoá AES-256-GCM ngẫu nhiên, khoá này được bọc bằng khoá công khai RSA-4096 (`BACKUP_ENCRYPTION_PUBLIC_KEY`). Khoá bí mật do anh giữ ngoài máy (em sinh trên máy anh, lưu vào `C:\PC02\Refs`, anh cất vào nơi an toàn). Kẻ lấy được bucket hay chiếm máy chủ cũng không đọc được bản sao lưu ngoài.
- Sau khi tải lên: đọc lại `HeadObject` so kích thước; ghi khoá đối tượng + SHA-256 bản mã hoá.
- Lỗi mạng: thử lại 3 lần giãn cách; vẫn hỏng thì trạng thái "chưa đẩy ra ngoài", lượt sau đẩy bù mọi bản còn thiếu.

### 3. Giữ bao lâu
- Trên máy: 7 bản hằng ngày gần nhất + bản đầu mỗi tuần trong 4 tuần. Luật giữ bản pre-deploy của `deploy.sh` không đổi.
- Ngoài máy: 30 bản hằng ngày + bản đầu mỗi tháng trong 12 tháng. Xoá ngoài máy do ứng dụng làm theo danh sách đã ghi, có nhật ký.
- Không xoá bản cuối cùng thành công dù quá hạn.

### 4. Thử khôi phục (`BackupDrill`)
- Tự động mỗi Chủ nhật 03:30 và nút "Thử khôi phục ngay": `pg_restore` bản dump mới nhất vào CSDL tạm `pc02_drill_<thời điểm>` (tên tự sinh, không bao giờ trùng CSDL thật), so `count(*)` từng bảng với số ghi lúc sao lưu, kiểm `_prisma_migrations` khớp, rồi `DROP DATABASE` CSDL tạm. Mọi lỗi ⇒ vẫn dọn CSDL tạm.
- Bản ngoài máy: lượt thử tải lại bản mã hoá từ bucket, so SHA-256 với số đã ghi (chứng minh bản ngoài máy còn nguyên). Giải mã thật cần khoá bí mật nên làm bằng CLI trên máy anh (mục 7), runbook nhắc làm mỗi quý.

### 5. Theo dõi và cảnh báo
- Kiểm 09:00 hằng ngày và sau mỗi lượt: không có lượt THÀNH CÔNG trong 26 giờ, đẩy ngoài máy hỏng, thử khôi phục hỏng/quá 8 ngày chưa thử, ổ còn dưới 15% ⇒ chuông thông báo cho mọi ADMIN (`sendInApp`) + dải đỏ trên màn Sao lưu. Đổi mức mới báo, không báo trùng mỗi ngày (trừ quá hạn).

### 6. Màn Quản trị → Sao lưu (`/admin/sao-luu`, chỉ ADMIN, quyền `read|manage:Backup`)
- Bốn thẻ: Sao lưu gần nhất · Bản ngoài máy gần nhất · Thử khôi phục gần nhất · Dung lượng ổ. Xanh/vàng/đỏ theo luật mục 5.
- Bảng lượt sao lưu (`ListPageShell`): thời điểm, loại (Hằng ngày / Thủ công / Trước deploy — bản pre-deploy đọc từ thư mục), trạng thái, kích thước, số bảng, trạng thái ngoài máy, kết quả thử khôi phục; bấm dòng xem chi tiết (từng tệp, SHA-256, số dòng từng bảng, lỗi).
- Nút: Sao lưu ngay (nhập lý do) ⇄ Huỷ lượt đang chạy; Thử khôi phục ngay; Đẩy lại ra ngoài máy (lượt hỏng đẩy).
- Tạo thì phải sửa và xoá: bản **Thủ công** xoá được (gõ lại mã lượt để xác nhận, xoá cả trên máy và ngoài máy, có nhật ký); bản Hằng ngày/Trước deploy bất biến, chỉ hết hạn theo luật giữ (nêu rõ trên màn). Không có nút tải bản sao lưu về trình duyệt (tránh rò toàn bộ dữ liệu qua một tài khoản quản trị).
- Chuỗi hiển thị qua `locales/backups.vi.ts`, máy chủ trả mã lỗi.

### 7. Khôi phục thật (ngoài giao diện) + tài liệu
- `docs/BACKUP.md` (thay `BACKUP-OFFSITE.md`): khôi phục từ bản trên máy; từ bản ngoài máy; từ máy ảo mới hoàn toàn. CLI `tools/backup/giai-ma.cjs` (giải mã bằng khoá bí mật trên máy anh) + `tools/backup/khoi-phuc-thu.cjs` (tải từ bucket → giải mã → khôi phục vào CSDL tạm cục bộ → so số dòng).
- Gỡ `/etc/cron.d/pc02-backup` và `pc02-db-backup.sh` khỏi tài liệu (không bao giờ chạy); `offsite-backup.sh` đánh dấu bỏ.

### Dữ liệu (chỉ thêm)
`BackupRun` (loại, trạng thái, người kích hoạt + lý do, bắt đầu/kết thúc, tệp [{tên, kích thước, sha256}], số dòng từng bảng, trạng thái + khoá đối tượng ngoài máy, lỗi), `BackupDrill` (lượt sao lưu, trạng thái, bảng đã so, lệch, lỗi), `BackupAlertState` (mức cảnh báo hiện tại, chống báo trùng). Quyền `read|manage:Backup` (seed + `permission-resources.ts`, chỉ ADMIN), cờ `backups` chèn bằng migration, BẬT khi deploy.

## Trình tự (3 PR, mỗi PR: ca đỏ trước → mã → `tsc` hai phía → một lượt Codex → CI → merge → deploy → đo prod)
| PR | Nội dung | Kiểm chính |
|---|---|---|
| 1 | Lượt sao lưu trên máy + giữ bao lâu + thử khôi phục + cảnh báo + quyền + migration; backend chạy lịch | spec PostgreSQL 18 thật: dump bằng snapshot khớp số dòng; dump hỏng ⇒ THẤT BẠI; hai lượt cùng lúc ⇒ một chạy; thử khôi phục tạo rồi luôn xoá CSDL tạm, phát hiện bảng lệch (gieo lỗi xoá một dòng); luật giữ (đồng hồ giả) không xoá bản cuối cùng tốt |
| 2 | Mã hoá + đẩy Viettel + giữ ngoài máy + kiểm SHA bản ngoài máy; CLI giải mã/khôi phục thử | khứ hồi mã hoá ⇄ giải mã; sai khoá/sửa một byte ⇒ GCM từ chối; S3 giả cục bộ (MinIO trong CI) cho tải lên, đẩy bù, xoá theo hạn |
| 3 | Màn Quản trị → Sao lưu + thông báo chuông + `docs/BACKUP.md` | vitest; bấm thử Chromium: Sao lưu ngay → xong → thử khôi phục → xanh; chỉ ADMIN thấy menu |

## Việc anh làm (em không làm thay được)
1. Tạo bucket riêng trên Viettel Object Storage, khoá truy cập chỉ cho bucket đó; gửi em endpoint/region/bucket (khoá truy cập anh tự dán vào `/home/pc02/shared/.env` hoặc em dán theo lệnh anh, không ghi vào chat/kho mã).
2. Cất khoá bí mật giải mã em sinh ra vào nơi an toàn ngoài máy chủ (USB/két), giữ hai bản.
3. Tuỳ chọn, bằng sudo: `apt install cron` không còn cần; khuyến nghị bật ảnh chụp đĩa máy ảo hằng tuần ở cổng Viettel làm lớp bảo vệ thứ ba.

## Kiểm chứng
- jest `src/backups` trên PostgreSQL 18 cục bộ (tạo/xoá CSDL tạm thật) + MinIO cục bộ cho S3; vitest màn mới; `tsc --noEmit` backend, `tsc -b` frontend.
- Sau deploy PR 1: bấm/gọi "Sao lưu ngay" trên prod → tệp có, `pg_restore -l` đọc được, số dòng ghi lại; "Thử khôi phục ngay" → đạt, `pc02_drill_*` không còn sót; đợi lượt 02:30 đầu tiên chạy thật.
- Sau PR 2: bản đầu tiên có trên bucket; tải về máy anh, giải mã, khôi phục vào PostgreSQL 18 cục bộ, so số dòng khớp số ghi lúc sao lưu.
- Ca gieo lỗi: sai khoá S3 ⇒ cảnh báo chuông trong lượt kiểm kế tiếp; tắt backend qua giờ 02:30 ⇒ cảnh báo "quá 26 giờ" khi bật lại.
