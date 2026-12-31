# Kịch bản bổ sung khi thực thi: đơn vị xử lý, 31/12/2026

Căn cứ: yêu cầu của chủ dự án sáng 31/12/2026, ghi ở `docs/decisions.md` mục "Bổ sung khi thực thi". Dữ liệu và tài khoản: `uat/approved/_bo-du-lieu-mau.md`. Quy tắc hợp lý áp cho mọi màn đi qua: `docs/quality-rules.md`.

| Mã | Căn cứ | Mô tả | Ưu tiên |
| --- | --- | --- | --- |
| DVX-BS-01 | BH-25 | Đơn vị được báo chuông khi nhận đơn | P1 |
| DVX-BS-02 | BH-25 | Bên gửi được báo khi có kết quả; quản trị tắt được | P1 |
| DVX-BS-03 | BH-23 | Lọc đơn chưa báo cáo và đã báo cáo | P1 |
| DVX-BS-04 | Yêu cầu 31/12 | 17 đơn vị nhập Hồ sơ phân công phường/xã | P0 |
| DVX-BS-05 | Yêu cầu 31/12 | Chỉ Tổ 2 – Đội 1 xem và cập nhật mọi đơn vị | P0 |
| DVX-BS-06 | BH-60 | Chữ đầu tiên gõ vào form Vụ việc, Vụ án mới không mất | P0 |
| DVX-BS-07 | BH-61 | Đơn chuyển sang đơn vị khác chờ đơn vị mới báo cáo | P0 |
| DVX-BS-08 | BH-62 | Người của 17 đơn vị tự đổi được mật khẩu; bàn nhập dùng chung thì không | P0 |

### DVX-BS-01 — Đơn vị được báo khi nhận đơn
Vai: d1b.
1. Tạo đơn, Đơn vị xử lý "Tổ công tác Số 7".
2. Mở lại đơn, sửa Ghi chú khác, lưu.
3. Đăng nhập tct7.canbo, mở chuông, bấm thông báo.

Mong đợi: đúng 1 thông báo về đơn đó, chỉ nêu mã đơn dạng ngắn, không có tên người gửi hay nội dung; bấm vào mở đúng đơn; d1b không nhận thông báo về việc của chính mình.

### DVX-BS-02 — Bên gửi được báo khi có kết quả, và tắt được
Vai: t7a, d1b, ql.
1. t7a nhập kết quả cho đơn ở DVX-BS-01.
2. d1b mở chuông.
3. ql tắt "Thông báo chuông cho đơn vị xử lý" ở Cấu hình hệ thống, rồi t7a nhập thêm một kết quả.

Mong đợi: sau bước 1, d1b có 1 thông báo, không chứa nội dung kết quả; t7a không nhận. Sau bước 3 không có thông báo mới.

### DVX-BS-03 — Lọc đơn chưa báo cáo và đã báo cáo
Vai: t7a.
1. Lọc "Chưa báo cáo".
2. Nhập kết quả cho một đơn trong danh sách.
3. Lọc "Đã báo cáo".

Mong đợi: tổng hai bộ lọc bằng tổng danh sách; đơn ở bước 2 rời danh sách "Chưa báo cáo" và có ở "Đã báo cáo".

### DVX-BS-04 — Đơn vị nhập Hồ sơ phân công phường/xã
Vai: t7a, t7t, td.
1. t7a tạo hồ sơ cho một phường bất kỳ, lưu nháp.
2. t7t mở hồ sơ nháp đó.
3. t7a trình hồ sơ, rồi mở lại.
4. td mở hồ sơ.

Mong đợi: bước 1 lưu được; bước 2 không thấy; sau khi trình, t7a không còn thấy và td thấy.

### DVX-BS-05 — Chỉ Tổ 2 – Đội 1 xem và cập nhật mọi đơn vị
Vai: d1b (Tổ 2 – Đội 1), t1a (Tổ 1 – Đội 1), t8a.
1. d1b mở và sửa một đơn cũ của Tổ 7 không rõ đơn vị tạo.
2. d1b mở một đơn chưa có đơn vị nào.
3. t1a và t8a mở đơn ở bước 1.

Mong đợi: bước 1 sửa được; bước 2 bị từ chối; bước 3 cả hai bị từ chối.

### DVX-BS-06 — Chữ đầu tiên gõ vào form mới không mất
Vai: t7a. Chạy trên Chromium và WebKit.
1. Mở form tạo Vụ việc, gõ "Dung" bằng bàn phím vào ô chữ đầu tiên.
2. Mở lại form, chọn một lựa chọn ở một hộp chọn trước khi gõ gì.
3. Làm lại bước 1 và 2 ở form tạo Vụ án.
4. Gõ dở rồi bấm sang mục khác trên menu.

Mong đợi: ô hiện đủ "Dung"; hộp chọn giữ lựa chọn vừa chọn; bước 4 vẫn hỏi trước khi rời.

### DVX-BS-07 — Đơn chuyển sang đơn vị khác chờ đơn vị mới báo cáo
Vai: d1b, t7a, t8a.
1. d1b giao đơn cho Tổ công tác Số 7; t7a báo cáo một lần.
2. d1b chuyển đơn sang Tổ công tác Số 8.
3. t8a xem ô "Đơn giao đơn vị bạn, chưa báo cáo kết quả" và danh sách nó mở ra.
4. t8a báo cáo một lần.

Mong đợi: sau bước 2, đơn có trong danh sách của t8a và ô tăng 1; sau bước 4, đơn rời danh sách.

### DVX-BS-08 — Tự đổi mật khẩu
Vai: t7a; một tài khoản chỉ có quyền Hồ sơ phân công của bàn nhập.
1. Mỗi người gửi yêu cầu đổi mật khẩu với mật khẩu hiện tại sai.

Mong đợi: t7a nhận "Mật khẩu hiện tại không đúng" (được phép đổi); tài khoản bàn nhập bị từ chối vì là tài khoản dùng chung.
