# Tóm tắt để duyệt (31/12/2026)

65 AC mới + 10 AC hồi quy · 79 kịch bản UAT · 23 task · 5 milestone · kiểm tra nhanh: `npm run check:quick`

## Cần anh quyết trước: vòng hỏi có một điểm em nói sai

Em đã nói 17 đơn vị "đang sửa được mọi ô". Thực tế trên production, ngày 22/12 tài khoản một quản trị viên đã **tắt quyền thêm, sửa, xoá Đơn thư** của cả 17 đơn vị; họ chỉ xem. Anh chọn "đơn tự tạo thì sửa đủ các ô" dựa trên câu sai đó.
- **Mặc định em làm (G-03):** mở lại quyền thêm, sửa, xoá đơn **tự tạo** cho 16 đơn vị; Tổ công tác Số 10 giữ khoá.
- **Nếu anh muốn các đơn vị chỉ nhập kết quả, không tạo đơn:** gõ `/sdlc approve all, trừ G-03: không cho tạo đơn`.

## Giả định cần duyệt (16)

| Mã | Giả định | Ảnh hưởng nếu sai |
| --- | --- | --- |
| G-03 | Như trên | cao |
| G-01 | "Chưa được phân quyền" = đơn không có đơn vị xử lý và không có tổ được giao. Cán bộ Đội 1 không phải admin và người điều phối cũng không thấy, trừ người hoặc đơn vị đã nhập đơn | cao |
| G-02 | Tắt cờ điều phối của tài khoản cũ `doi4`, `doi5` (cờ này cho đọc mọi đơn) | cao |
| G-04 | Đơn di trú từ hệ cũ mà tổ đang giữ tính là "được giao": đơn vị chỉ nhập kết quả | vừa |
| G-05 | Trả đơn/Lưu đơn, Chuyển đơn mà ghi tên đơn vị nội bộ thì đơn vị đó cũng thấy | vừa |
| G-07 | Quyền cấp ở mục 4 áp cho Đơn thư, Vụ việc, Vụ án; không gồm hai sổ TĐC/ĐC và hồ sơ phân công | vừa |
| G-13 | Đơn cũ giao Tổ 7, nay chọn đơn vị khác thì Tổ 7 hết thấy | vừa |
| G-15 | Màn Hồ sơ quá hạn và màn Lịch chỉ còn hiện hồ sơ trong phạm vi người xem | vừa |
| G-06 | Người của tổ gốc "PC02" chỉ thấy đơn chưa phân do chính mình nhập | thấp |
| G-08 | Người được cấp quyền cũng nhận thông báo của đơn vị đó | thấp |
| G-09 | "Trưởng/phó phường" nhập một người | thấp |
| G-10 | Sửa liên hệ sau duyệt không cần PC02 đồng ý | thấp |
| G-11 | Chép sang đơn mới không mang kết quả cũ | thấp |
| G-12 | Lưu kết quả không hỏi xác nhận, chỉ có câu cảnh báo cạnh nút | thấp |
| G-14 | Được xoá trắng liên hệ; vết sửa không hiện số cũ | thấp |
| G-16 | Đơn đã có lần báo cáo thì không xoá cứng được | thấp |

## Phần thêm so với câu trả lời của anh

| Nội dung | Lý do | Task |
| --- | --- | --- |
| Lọc phạm vi màn Hồ sơ quá hạn và Lịch | Hai màn này đang cho mọi cán bộ thấy đơn của mọi đơn vị | gộp Task 4 |
| Người nhập và đơn vị ở mỗi lần báo cáo; chặn sửa lịch sử ngay ở CSDL | Tài khoản dùng chung cần truy vết | gộp Task 2, 7 |
| Hoàn tác cho hai công cụ | Ghi trên production | gộp Task 19, 20 |
| Sửa tên tệp tiếng Việt bị vỡ khi tải lên | Đơn vị sẽ gặp ngay ở popup | gộp Task 10 |

**Để sau:** ngày hết hạn của quyền cấp, thông báo khi có kết quả, nhắc đơn vị chưa báo cáo, một đơn nhiều đơn vị phối hợp.

## Quyết định khó đảo ngược

| Chọn | Đã loại |
| --- | --- |
| Đơn thư có ba đơn vị riêng: được giao, xử lý, tạo | Ghi đè một cột: không phân biệt được "tự tạo" với "được giao" |
| Bảng lịch sử chỉ thêm, chặn ở CSDL | Đọc lại từ nhật ký |
| "Chỉ nhập kết quả" là một mẫu quyền | Viết cứng tên 17 đơn vị |
| Quyền cấp = quyền thành viên của đơn vị đó | Mở rộng quyền sẵn có: cho sửa mọi ô |

## Kết quả review

- **Subagent kỹ thuật:** 7 điểm chặn, đã sửa và kiểm lại, 10/10 ở giai đoạn đặc tả (chấm trước đợt sửa cuối).
- **Codex:** 6 điểm chặn; vòng 2 còn 1 và nêu thêm 1. Cả hai đã sửa, nhưng **chưa được Codex kiểm lần ba** (hết hai vòng).
- **Review nghiệp vụ:** 5 điểm chặn, đã sửa.
- **Đường cơ sở:** 10/10 hành vi cũ đạt; 8/8 hành vi mới chưa có, đúng kỳ vọng.

## Rủi ro chưa kiểm chứng

- Số đơn nối được đơn vị và danh sách tên mơ hồ chỉ biết chính xác khi diễn tập (Task 21).
- Tốc độ danh sách với điều kiện ba đơn vị trên 51.000 đơn.
- Sau khi lên production, muốn lùi phải theo đúng bốn bước; làm tắt sẽ khiến hệ thống từ chối mọi yêu cầu.
- Hạn 09:00: hai phần dễ trễ nhất là dùng thử trên trình duyệt và hồ sơ phân công.

## Hành vi hiện có sẽ đổi

Đơn chưa có đơn vị ẩn với người không phải admin · lưu kết quả thành thêm dòng, không xoá trắng được · 17 đơn vị nhập được kết quả và quản đơn tự tạo · Hồ sơ quá hạn, Lịch, số đếm Đơn thư theo phạm vi mới. Giữ nguyên: AC-R01 đến AC-R10.

## Mười ví dụ quan trọng nhất

1. Đội 1 chọn "Tổ công tác Số 7" và lưu thì Tổ 7 thấy đơn ngay.
2. Tổ 7 mở đơn đó thì mọi ô khoá, chỉ có nút Nhập kết quả.
3. Tổ 7 gọi thẳng máy chủ để sửa tên người gửi thì bị từ chối.
4. Tổ 7 tìm đơn của Tổ 8 thì không ra, mở bằng đường dẫn cũng bị chặn.
5. Nhập kết quả lúc 08:00 và 14:00 thì lịch sử có 2 dòng, cột hiện lần 14:00.
6. Đơn chuyển từ Tổ 7 sang Tổ 8 thì Tổ 8 thấy cả các lần nhập của Tổ 7.
7. Người được Xem Đội 4 thì thấy đơn Đội 4, không có nút nhập.
8. Người được Cập nhật Đội 4 thì chỉ nhập kết quả với đơn giao Đội 4.
9. Đơn cũ ghi "Trả đơn", không có đơn vị thì chỉ admin và người hoặc đơn vị đã nhập thấy.
10. Phường bổ sung SĐT ĐTV sau duyệt thì lưu được, quyết định không đổi.

## Kịch bản tiêu biểu

| Nhóm | Kịch bản | Mong đợi |
| --- | --- | --- |
| Phạm vi | 01-03 Không tới được đơn của đơn vị khác | Mọi đường đọc không có đơn đó, gọi thẳng 403 |
| Kết quả | 02-04 Hai người lưu cùng lúc | Đủ 2 dòng, bấm đúp không nhân đôi |
| Cột thời điểm | 03-03 Báo cáo sát nửa đêm | Vào đúng ngày Việt Nam |
| Quyền dữ liệu | 04-02 Cấp Cập nhật Đội 4 | Trùng quyền một cán bộ Đội 4 ở mọi bước |
| Công cụ | 05-06 Đăng nhập theo Excel | Mọi dòng có mật khẩu vào được, bị buộc đổi |
| Hồ sơ phân công | 06-03 Cập nhật liên hệ sau duyệt | Lưu được, phiếu và quyết định không đổi |
| Hồi quy | 08-04 Danh sách của admin | Giống hệt trước, trừ cột mới |
| Hành trình | 09-01 Một ngày của Tổ 7 | Từ đổi mật khẩu tới tìm đơn đã báo cáo |
