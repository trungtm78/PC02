# Năm đánh số chứng từ bắt đầu từ 15/12 — vận hành và lùi lại

Lịch sử thay đổi:
- Hotfix #712 (16/12/2026): đưa mốc 15/12 vào từng mẫu số.
- #714: mã Sổ TĐC/ĐC theo cùng mốc.
- Từ nhánh `feat/numbering-year-setting`: mốc là **một mục cài đặt chung** `NAM_DANH_SO_BAT_DAU` ở **Cấu hình hệ thống**.

## Quy tắc

Năm đánh số của **mọi mã số** (14 loại số chứng từ và mã Sổ TĐC/ĐC) bắt đầu từ ngày ghi ở mục **"Ngày bắt đầu năm đánh số chứng từ"**. Mặc định là `15/12`. Từ ngày đó, mọi loại số mang năm sau và đếm lại từ 1:

| Loại | Ngày 14/12/2026 | Từ 15/12/2026 (năm đánh số 2027) |
|---|---|---|
| Đơn thư / Vụ việc / Vụ án / Phân công | `2026-14985` | `2027-1`, `2027-2`, … |
| Phiếu yêu cầu | `0003/PYC-PC02-Đ1` | `0001/PYC-PC02-Đ1`, … |
| Đề xuất | `DX-2026-…` | `DX-2027-00001`, … |
| Sổ TĐC (quyết định 20/12/2026) | — | `TDC-2027-…` |

- Ngày 01/01 **không** đếm lại. Ngày 15/12 năm sau mở năm đánh số kế tiếp.
- **Kỳ báo cáo/thống kê không theo mốc này.** "Năm/Quý/Tháng hiện tại" vẫn tính theo lịch dương (quyết định của anh ngày 16/12/2026).
- Máy chủ đọc mục này **ở mỗi lần cấp số**, không qua bộ nhớ đệm, nên đổi là có hiệu lực ngay ở số kế tiếp.
- Không có dòng cài đặt, hoặc giá trị không đọc được, thì số theo năm dương lịch. Màn hình từ chối lưu giá trị sai.

Khoá `counterConfig.yearStartsOn` do hotfix ghi trên từng mẫu **không còn được đọc**. Khoá được giữ lại một lần deploy, để mã cũ còn chạy giữa lúc migration và lúc khởi động lại vẫn cấp số 2027. Lần deploy sau sẽ xoá.

## Kiểm tra (chỉ đọc)

```bash
ssh pc02vm 'cd /home/pc02/current/backend && set -a && . ./.env && set +a && psql "${DATABASE_URL%%\?*}" -X -c "
  select key, value from system_settings where key = '"'"'NAM_DANH_SO_BAT_DAU'"'"'" -c "
  select t.\"documentType\", c.\"periodKey\", c.\"currentValue\" from document_number_counters c
    join document_number_templates t on t.id = c.\"templateId\" where c.\"periodKey\" in ('"'"'2026'"'"','"'"'2027'"'"') order by 1, 2"'
```

## Lùi lại (từ nhanh nhất)

### 1. Trên màn hình — có hiệu lực ngay, không cần SSH, không cần deploy

Vào **Cấu hình hệ thống**, sửa "Ngày bắt đầu năm đánh số chứng từ" thành **`01/01`** rồi Lưu. Từ số kế tiếp:
- số quay về năm dương lịch, nối tiếp số 2026 (`2026-14985`…);
- các số `2027-…` đã cấp vẫn hợp lệ, không trùng nhau;
- bộ đếm 2027 được giữ, nên đến 01/01/2027 năm 2027 đếm tiếp từ số đã cấp, không quay về 1.

Bật lại thì sửa thành **`15/12`**, hoặc bấm "Trả về mặc định".

### 2. Bằng script trên VM

Script đặt cả mục cài đặt lẫn khoá cũ trên mẫu, nên đúng với mọi bản mã đang chạy.

```bash
ssh pc02vm 'cd /home/pc02/current/backend && set -a && . ./.env && set +a \
  && psql "${DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/rollback/numbering-year-15-12-down.sql'
```

Bật lại: chạy `scripts/rollback/numbering-year-15-12-up.sql`.

### 3. Lùi mã

```bash
ssh pc02@171.244.40.245 'bash /home/pc02/bin/rollback.sh'
```

Về bản trước. Bản trước đọc khoá trên mẫu, và khoá đó vẫn còn, nên vẫn cấp số 2027. Muốn số 2026 thì chạy thêm `down.sql` ở bước 2.

### 4. Lùi CSDL (chỉ khi hỏng nặng)

`pg_restore` từ bản sao lưu `/var/backups/pc02/pre-deploy-<sha>-*.sql.gz` mà `deploy.sh` tạo trước migration. Xem `docs/DEPLOY.md`.

## Đã kiểm chứng

`backend/src/document-numbers/numbering-year.database.spec.ts` chạy trên PostgreSQL. Spec lấy lượt trên dòng cài đặt dùng chung, chạy migration và hai script lùi đúng như đã viết:
- Cài đặt `15/12`, ngày 16/12/2026: `2027-1`, `2027-2`, `0001/PYC-PC02-Đ1`. Ngày 01/01/2027 cấp tiếp `2027-9`.
- Đổi sang `01/01`: số kế tiếp ngay lập tức ra `2026-<kế tiếp>`. Đổi lại `15/12`: `2027-<kế tiếp>`.
- Khoá cũ trên mẫu bị bỏ qua. Không có dòng cài đặt thì theo năm dương lịch.
- Migration chuyển giá trị: còn khoá trên mẫu thì `15/12`, đã lùi thì `01/01`, và không đè dòng đã có.
