# Đối soát Sổ TĐC / Sổ ĐC sau mỗi lần chạy CLI di trú có ghi trạng thái

Bước bắt buộc (BR-28, BR-36, AC-117, AC-122, L10). Công cụ: `nap-so-tu-ho-so` (`npm run stay:nap-so`), chạy lại bao
nhiêu lần cũng được: **không tạo trùng**, và **không bao giờ tự đóng** một bản ghi.

## 1. Vì sao phải làm

CLI di trú dữ liệu hệ cũ (`legacy-migration/`: `suy-trang-thai`, `enrich-status`, và mọi lệnh khác có ghi `status`) ghi
**thẳng cột trạng thái** của Vụ việc / Vụ án, không đi qua cửa của sổ (quyết định "as-is", H14). Hệ quả:

| Hồ sơ sau di trú | Sổ đang thiếu / lệch gì | Công cụ làm gì |
| --- | --- | --- |
| Vừa bị ghi **vào** Tạm đình chỉ / Đình chỉ, chưa có bản ghi đang hiệu lực trong sổ tương ứng | Thiếu bản ghi | **Tạo** đúng một bản ghi nguồn "Dữ liệu cũ" (cùng một lượt nạp) |
| Vừa bị ghi **ra khỏi** Tạm đình chỉ / Đình chỉ (hoặc bị xoá mềm), mà bản ghi cũ vẫn "Đang hiệu lực" | Bản ghi lệch hồ sơ | **Chỉ liệt kê**, cờ "Lệch với hồ sơ gốc". Không đóng, không sửa |
| Vụ án chuyển thẳng Tạm đình chỉ sang Đình chỉ (hoặc ngược lại) | Cả hai: thiếu bản ghi ở sổ mới, thừa bản ghi ở sổ cũ | Tạo bản ghi ở sổ mới; liệt kê bản ghi ở sổ cũ |
| Hồ sơ đang TĐC/ĐC nhưng bản ghi gắn nhầm nó đã được ADMIN "Đóng do đối soát" | Hồ sơ không còn bản ghi hiệu lực | Tạo bản ghi nguồn "Dữ liệu cũ" mới cho hồ sơ (AC-122) |

Bản ghi đã lưu trữ hoặc đã kết thúc (khôi phục, hết hạn, đối soát...) là lịch sử, **không** bị coi là lệch.
Công cụ **không ghi cột nào của hồ sơ**: thời hiệu, đợt rà soát, bộ đếm của hồ sơ giữ nguyên.

## 2. Khi nào chạy

Sau **mỗi** lần chạy lệnh di trú có ghi trạng thái (kể cả chạy lại, kể cả `--apply` chỉ một phần). Không chạy trước:
số liệu sổ phải đo trên trạng thái hồ sơ cuối cùng.

## 3. Điều kiện

- Chạy **trên máy chủ chứa CSDL** (công cụ từ chối ghi vào CSDL ở máy khác, trừ khi thêm `--cho-phep-may-chu-tu-xa`).
- Một tài khoản **ADMIN đang hoạt động** làm người thực hiện (`--nguoi-thuc-hien <tên đăng nhập>`); lượt nạp ghi là việc
  của người này.
- Đã sao lưu CSDL nếu sổ đã có dữ liệu thật. Ghi vào sổ đã có bản ghi cần chủ hệ thống đồng ý trước khi chạy `--that`.

## 4. Các bước

Trên máy chủ, từ `/home/pc02/current/backend`, sau `set -a && . ./.env && set +a` (từ mã nguồn dùng
`npm run stay:nap-so -- <cùng tham số>`):

1. **Chạy thử** (mặc định, không ghi gì):

   ```bash
   node dist/src/stay-register/cli/nap-so-tu-ho-so.js
   ```

   Đọc ba phần của báo cáo:
   - `Bản ghi sẽ tạo: N` và số theo từng loại (Vụ việc TĐC, Vụ án TĐC, Vụ án ĐC). **N phải khớp** số hồ sơ vừa bị di trú
     ghi vào TĐC/ĐC. Lệch nhiều so với dự kiến thì dừng, tìm nguyên nhân (nhầm môi trường? lệnh di trú chạy dở?) rồi
     mới sang bước sau.
   - "Hồ sơ còn thiếu" (số QĐ, ngày QĐ, phân loại, tổ, trạng thái trước): bản ghi nạp sẽ ở trạng thái "thiếu thông tin"
     và **chưa có thời hiệu** cho tới khi bổ sung phân loại (dòng `n/m bản ghi nạp chưa có thời hiệu`).
   - **`Lệch với hồ sơ gốc: K`**: danh sách bản ghi đang hiệu lực mà hồ sơ không còn ở trạng thái của sổ (mã bản ghi, mã
     hồ sơ, trạng thái hồ sơ đang ở, trạng thái sổ cần). Chép danh sách này ra để xử lý ở bước 6.

2. **Ghi, bước một** (chỉ in lại bản chạy thử rồi dừng, mã thoát 2):

   ```bash
   node dist/src/stay-register/cli/nap-so-tu-ho-so.js --that --nguoi-thuc-hien <admin>
   ```

3. **Ghi, bước hai**: chạy lại với **đúng số N vừa đọc**. N lệch với CSDL lúc này thì công cụ từ chối (dữ liệu đã đổi từ
   lần chạy thử), phải chạy thử lại.

   ```bash
   node dist/src/stay-register/cli/nap-so-tu-ho-so.js --that --nguoi-thuc-hien <admin> --xac-nhan <N>
   ```

   Kết quả: `Đã tạo N bản ghi (lượt <batchId>)`. **Lưu mã lượt** để hoàn tác khi cần. Dòng `LỖI [...]` (nếu có) là hồ sơ
   chưa nạp được; lần chạy kế tìm lại đúng hồ sơ đó.

4. **Chạy lại lần nữa** (chạy thử). Phải thấy `Bản ghi sẽ tạo: 0`. Số khác 0 nghĩa là còn hồ sơ lỗi ở bước 3 hoặc hồ sơ
   vừa đổi trạng thái: xử lý rồi lặp lại từ bước 1.

5. **Hoàn tác** (khi nạp nhầm): `... --hoan-tac <batchId>` là chạy thử; thêm `--that --nguoi-thuc-hien <admin> --xac-nhan <số
   bản ghi sẽ xoá>` để xoá. Chỉ xoá bản ghi của lượt đó **chưa ai thao tác**; bản ghi đã bị sửa, rà soát, gộp... được giữ
   lại và liệt kê.

6. **Xử lý danh sách lệch** (việc của quản trị viên). Mở từng bản ghi trong danh sách ở bước 1 trên màn hình Sổ TĐC / Sổ ĐC
   (cờ "Lệch với hồ sơ gốc" cũng là một cột của tệp xuất đầy đủ sổ). Với từng dòng, xác định bên nào đúng:
   - **Hồ sơ đúng** (hồ sơ thật sự đã ra khỏi TĐC/ĐC): mở bản ghi, bấm **Đóng do đối soát**, ghi lý do (bắt buộc). Bản ghi
     chuyển sang trạng thái "Đóng do đối soát", còn trong lịch sử.
   - **Bản ghi đúng** (di trú ghi nhầm trạng thái hồ sơ): sửa lại trạng thái hồ sơ cho đúng, bản ghi hết lệch.
   - **Bản ghi gắn nhầm hồ sơ** (không có nút gỡ liên kết, G-32): **Đóng do đối soát** kèm lý do. Sau đó chạy lại công cụ
     (bước 1 đến 4): hồ sơ đang TĐC/ĐC bị gắn nhầm nhận một bản ghi mới nguồn "Dữ liệu cũ"; bản ghi nhập tay đúng nghĩa của hồ sơ
     kia (nếu có) thì tạo/gắn lại theo chức năng "Gắn hồ sơ gốc" như thường lệ.
   - Người không phải ADMIN không thấy nút "Đóng do đối soát".

## 5. Cách kiểm đã xong

- Chạy thử lần cuối cho `Bản ghi sẽ tạo: 0` và `Lệch với hồ sơ gốc: 0` (hoặc đúng những dòng đã chủ ý để lại, có ghi chú).
- Mỗi hồ sơ đang TĐC/ĐC có đúng một bản ghi "Đang hiệu lực" trong sổ của trạng thái ấy (CSDL không cho hai).
- Công cụ không ghi cột nào của hồ sơ, nên các báo cáo TĐC và Phụ lục 1-6 không đổi sau lần nạp.

## 6. Những điều công cụ **không** làm

- Không tự đóng bản ghi lệch: đóng là quyết định của người có thẩm quyền, kèm lý do, có vết kiểm toán (BR-36).
- Không gỡ liên kết bản ghi khỏi hồ sơ.
- Mã thoát luôn là 0 khi chỉ có danh sách lệch: cần đọc dòng `Lệch với hồ sơ gốc`, không dựa vào mã thoát.
- Không thay cho việc chạy lệnh di trú: chỉ đối soát sổ với trạng thái hồ sơ đang có.
