# Năm đánh số chứng từ bắt đầu từ 15/12 — vận hành và lùi lại

Hotfix 16/12/2026 (nhánh `hotfix/numbering-year-15-12`, migration `20261216100000_numbering_year_starts_15_12`).

## Quy tắc

Năm đánh số của đơn vị bắt đầu từ **ngày 15/12** hằng năm. Từ ngày đó, mọi loại số mang năm sau và đếm lại từ 1:

| Loại | Ngày 14/12/2026 | Từ 15/12/2026 (năm đánh số 2027) |
|---|---|---|
| Đơn thư / Vụ việc / Vụ án / Phân công | `2026-14985` | `2027-1`, `2027-2`, … |
| Phiếu yêu cầu | `0003/PYC-PC02-Đ1` | `0001/PYC-PC02-Đ1`, … |
| Biên nhận | `00031/BN-PC02-Đ1` | `00001/BN-PC02-Đ1`, … |
| Đề xuất | `DX-2026-…` | `DX-2027-00001`, … |

- Ngày 01/01/2027 **không** đếm lại. Năm đánh số 2027 kéo dài đến hết 14/12/2027, và ngày 15/12/2027 mở `2028-1`.
- Năm 2026 thực tế chuyển vào **16/12/2026**, vì hôm 15/12 quên đổi. 37 số đơn thư cấp ngày 15/12 (`2026-14948` … `2026-14984`) giữ nguyên.

Mỗi mẫu số lưu mốc trong `counterConfig.yearStartsOn` (`{"month": 12, "day": 15}`). Không có khoá này nghĩa là tính theo năm dương lịch, đúng như trước hotfix.

## Kiểm tra (chỉ đọc)

```bash
ssh pc02vm 'cd /home/pc02/current/backend && set -a && . ./.env && set +a && psql "${DATABASE_URL%%\?*}" -X -c "
  select \"documentType\", \"counterConfig\"->'"'"'yearStartsOn'"'"' as bat_dau from document_number_templates order by 1" -c "
  select t.\"documentType\", c.\"periodKey\", c.\"currentValue\" from document_number_counters c
    join document_number_templates t on t.id = c.\"templateId\" where c.\"periodKey\" in ('"'"'2026'"'"','"'"'2027'"'"') order by 1, 2"'
```

## Lùi lại (từ nhanh nhất)

### 1. Lùi bằng dữ liệu — khoảng 1 phút, không deploy, không khởi động lại

```bash
ssh pc02vm 'cd /home/pc02/current/backend && set -a && . ./.env && set +a \
  && psql "${DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/rollback/numbering-year-15-12-down.sql'
```

Có hiệu lực ngay ở số kế tiếp, vì bộ cấp số đọc mẫu ở mỗi lần cấp:
- Số mới quay về năm dương lịch và nối tiếp số 2026 (`2026-14985`…).
- Các số `2027-…` đã cấp vẫn hợp lệ, không trùng nhau. Bộ đếm 2027 được giữ, nên đến 01/01/2027 năm 2027 đếm tiếp từ chỗ đã dừng, không quay về 1.

Không cần SSH: quản trị viên mở **Cài đặt số chứng từ**, sửa từng mẫu, đặt ô "Năm đánh số bắt đầu từ ngày" về **1 / 1** rồi Lưu.

Bật lại:

```bash
ssh pc02vm 'cd /home/pc02/current/backend && set -a && . ./.env && set +a \
  && psql "${DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/rollback/numbering-year-15-12-up.sql'
```

Lần deploy sau **không** tự bật lại. `prisma/seed-document-numbers.ts` chạy ở mọi lần deploy, nhưng giữ nguyên `yearStartsOn` đang có trong CSDL. Mẫu chưa có khoá này thì vẫn chưa có.

### 2. Lùi mã

```bash
ssh pc02@171.244.40.245 'bash /home/pc02/bin/rollback.sh'
```

Về bản trước hotfix. Mã cũ không đọc `yearStartsOn`, nên số tự về năm dương lịch. Không phải đụng dữ liệu, và khoá `yearStartsOn` còn lại trong CSDL vô hại.

### 3. Lùi CSDL (chỉ khi hỏng nặng)

`deploy.sh` tự tạo bản sao lưu `/var/backups/pc02/pre-deploy-<sha>-*.sql.gz` trước khi chạy migration. Khôi phục bằng `pg_restore` theo `docs/DEPLOY.md`.

## Đã kiểm chứng trước khi đưa lên

`backend/src/document-numbers/numbering-year.database.spec.ts`, chạy trên PostgreSQL thật, với mẫu số dựng y như seed, và câu lệnh lấy thẳng từ migration và hai script lùi:
- 14/12/2026 23:59 vẫn cấp `2026-14985`.
- 16/12/2026 cấp `2027-1`, `2027-2`; phiếu yêu cầu `0001/PYC-PC02-Đ1`.
- Đơn thư `2027-7` đã có thì số kế tiếp là `2027-8`.
- Ngày 01/01/2027 cấp tiếp `2027-9`.
- Chạy `down.sql` thì ra `2026-14986`; chạy `up.sql` thì ra `2027-10`.
- Migration không đè mốc mà quản trị viên đã đặt.
