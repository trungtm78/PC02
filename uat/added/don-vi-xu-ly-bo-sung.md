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
| DVX-BS-09 | BH-126 | Người của đơn vị chọn được cán bộ ở Đơn thư, Vụ việc, Vụ án; tải hỏng thì báo | P0 |
| DVX-BS-10 | BH-127 | Gõ đúng tên mục rồi Enter hoặc Tab là chọn; gõ dở thì được chỉ cách chọn | P0 |
| DVX-BS-11 | BH-128 | Gia hạn nhầm năm bị chặn, thấy trước số ngày thêm; rút được lần gia hạn | P0 |
| DVX-BS-12 | BH-148 | Phân công lại đơn thì tổ mới xử lý và nợ báo cáo, tổ cũ thôi thấy | P1 |
| DVX-BS-13 | BH-149 | Gộp đơn vị: đơn tổ cũ đã báo cáo không thành "chưa báo cáo" | P1 |
| DVX-BS-14 | BH-150 | Chỉ đổi ô chọn tự dựng rồi rời form Vụ việc, Vụ án thì được hỏi | P1 |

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

### DVX-BS-09 — Đơn vị chọn được cán bộ
Vai: t7t, t7a.
1. t7t mở form tạo Đơn thư, Vụ việc, Vụ án và mở ô chọn cán bộ của mỗi form.
2. Gõ tên một người của Tổ công tác Số 7, chọn người đó.
3. Làm cho danh sách cán bộ không tải được, mở lại ô.
4. t7a mở danh sách quản lý người dùng.

Mong đợi: bước 1 có danh sách; bước 2 chọn được; bước 3 báo "Không tải được danh sách", không nói là chưa có dữ liệu; bước 4 vẫn bị từ chối.

### DVX-BS-10 — Gõ tên rồi Enter hoặc Tab
Vai: t7a. Chỉ dùng bàn phím trong ô.
1. Ở form Vụ việc, ô "Loại thông tin" gõ "Tố giác", bấm Enter.
2. Mở lại form, làm lại với Tab.
3. Mở lại form, gõ "Tố", bấm Enter.

Mong đợi: bước 1 và 2 ô hiện "Tố giác"; bước 3 không tự chọn, ô chỉ cách chọn bằng phím mũi tên.

### DVX-BS-11 — Gia hạn nhầm và rút gia hạn
Vai: td, trên một hồ sơ phân công đã duyệt.
1. Bấm "Gia hạn", nhập 31/12/2099.
2. Ghi lý do, xác nhận.
3. Đổi hạn mới thành một ngày sau hạn cũ một tháng, xác nhận.
4. Bấm "Rút gia hạn", ghi lý do, xác nhận.

Mong đợi: bước 1 thấy hạn cũ, hạn mới và số ngày thêm; bước 2 bị từ chối, nói rõ giới hạn 2 năm; bước 4 hạn trở về ngày ban đầu, nút "Rút gia hạn" mất, lịch sử còn đủ hai lần đổi.

### DVX-BS-12 — Phân công lại đơn sang tổ khác
Vai: d1b, ql, t7a, t8a.
1. d1b giao đơn cho Tổ công tác Số 7; t7a báo cáo.
2. ql dùng "Phân công lại" chuyển đơn sang Tổ công tác Số 8.

Mong đợi: đơn vị xử lý là Tổ công tác Số 8; đơn nằm trong "chưa báo cáo" của t8a và t8a báo cáo được; t7a không còn mở hay báo cáo được.

### DVX-BS-13 — Gộp đơn vị giữ kết quả đã báo cáo
Vai: ql, một người ở tổ A, một người ở tổ B.
1. Giao hai đơn cho tổ A; tổ A báo cáo một đơn.
2. ql gộp tổ A vào tổ B.

Mong đợi: ở tổ B, chỉ đơn chưa có báo cáo nằm trong "chưa báo cáo".

### DVX-BS-14 — Rời form khi chỉ mới đổi ô chọn tự dựng
Vai: t7a.
1. Mở form tạo Vụ việc, chỉ chọn "Loại thông tin", bấm mục khác trên menu.
2. Làm lại ở form tạo Vụ án.
3. Mở lại form, chỉ gõ vào ô tìm trong hộp chọn rồi đóng hộp, bấm mục khác trên menu.

Mong đợi: bước 1 và 2 được hỏi trước khi rời; bước 3 rời ngay.

### DVX-BS-15 — Chuyển nhầm đơn rồi hoàn tác
Vai: t7a, trên hai đơn do t7a tạo; đơn thứ hai có một tệp do ql đính kèm.
1. Mở đơn thứ nhất, bấm "Chuyển đổi", chọn Vụ việc.
2. Điền và chuyển; mở lại đơn gốc.
3. Bấm "Hoàn tác chuyển đổi"; bấm Hoàn tác khi chưa ghi lý do; ghi lý do rồi bấm lại.
4. Chuyển lại chính đơn đó thành Vụ việc với đúng tên cũ.
5. Làm bước 1 đến 3 với đơn thứ hai, chọn Vụ án.

Mong đợi: bước 1 hộp thoại nói trước cách hoàn tác và thời hạn; bước 3 hộp thoại nêu tên vụ việc sẽ bị xoá và đòi lý do, xong thì báo đã hoàn tác, nút "Chuyển đổi" có lại, vụ việc không còn trong danh sách; bước 4 chuyển được; bước 5 cũng vậy và tệp vẫn nằm ở đơn.

### DVX-BS-16 — Khi nào không hoàn tác được
Vai: t7a, t7b (cùng tổ), t8a (tổ khác), ql.
1. t7a chuyển đơn của mình thành Vụ việc; t7b mở đơn và bấm "Hoàn tác chuyển đổi"; t8a gọi thẳng máy chủ.
2. ql đính thêm một tệp vào vụ việc; t7a mở hộp hoàn tác.
3. Ở một đơn khác đã chuyển quá 72 giờ: t7a mở hộp hoàn tác, sau đó ql hoàn tác.

Mong đợi: bước 1 t7b thấy lý do "chỉ người đã chuyển đơn hoặc quản trị viên" và không có nút Hoàn tác, t8a bị từ chối; bước 2 nói vụ việc đã có 1 tệp; bước 3 t7a được bảo nhờ quản trị viên, ql hoàn tác được. Những lần bị từ chối không đổi gì.
