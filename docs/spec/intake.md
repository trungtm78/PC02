# Vòng hỏi đầu vào (30/12/2026)

## Yêu cầu nguyên ý của chủ dự án
1. 17 đơn vị PC02: Đội 2, 3, 4, 5, 6; Cơ sở 1, 2; Tổ công tác Số 1 đến Số 10.
   a) 3 tài khoản mỗi đơn vị, tên "Tổng hợp <đơn vị>"; b) 1 tài khoản trưởng mỗi đơn vị, cùng kiểu tên; c) chỉ thấy dữ liệu do mình tạo hoặc được phân công ở "Nội dung phiếu đề xuất" → "Đơn vị xử lý"; d) dữ liệu được phân công chỉ được nhập "Kết quả xử lý, giải quyết khác"; e) tệp Excel thông tin đăng nhập để gửi từng đơn vị.
2. Kết quả xử lý nhập được nhiều lần; popup ở danh sách đơn thư có lịch sử (ngày giờ, nội dung), không sửa được; cột kết quả hiện lần mới nhất.
3. Danh sách đơn thư thêm cột "Thời điểm báo cáo" ngay sau cột kết quả, hiện ngày giờ lần gần nhất.
4. Cài đặt quyền quản lý dữ liệu: mỗi người dùng chọn được nhiều đơn vị (có chọn tất cả) để xem/cập nhật như một thành viên của đơn vị đó; không liệt kê đơn vị người đó đã thuộc về.
5. Hồ sơ phân công thêm SĐT trưởng/phó phường được phân công, họ tên + SĐT ĐTV được phường phân công.
6. Chia việc cho agent; xong toàn bộ kể cả test trước 09:00 ngày 31/12/2026.

## Câu trả lời
| # | Câu hỏi | Trả lời |
| --- | --- | --- |
| 1 | Tên hiển thị | "Tổng hợp Đội 2 (1)", "(2)", "(3)", "Tổng hợp Đội 2 (Trưởng)" (theo khuyên) |
| 2 | 34 tài khoản đã có | Dùng lại, đổi tên; tạo thêm `.canbo2`, `.canbo3` (theo khuyên) |
| 3 | Mật khẩu | Ngẫu nhiên, buộc đổi lần đầu; giữ nguyên `tct10.canbo` (theo khuyên) |
| 4 | Tài khoản cũ (`doi3`, `coso1`…) | Để nguyên, chịu quyền mới (theo khuyên) |
| 5 | Excel | Một tệp tổng + 17 tệp riêng ở `C:\PC02\Refs` (theo khuyên) |
| 6 | Quyền của trưởng | Như 3 tài khoản kia (theo khuyên) |
| 7 | "Do mình tạo ra" | Tính theo cả đơn vị (theo khuyên) |
| 8 | Đơn tự tạo sửa được gì | **Sửa đủ các ô** (chủ dự án chọn) |
| 9 | Loại hồ sơ bị giới hạn | **Chỉ Đơn thư** (chủ dự án chọn) |
| 10 | Đơn cũ | Nạp lại theo tên đơn vị rõ nghĩa. **Hồ sơ cũ chưa được phân quyền chỉ admin thấy** (chủ dự án nói thêm) |
| 11 | Đổi đơn vị xử lý | Đơn vị cũ không thấy nữa, trừ khi đã tạo đơn (theo khuyên) |
| 12 | Nhập sai | Không sửa, không xoá, kể cả admin; nhập dòng đính chính (theo khuyên) |
| 13 | Cột lịch sử | Ngày giờ, nội dung, người nhập (theo khuyên) |
| 14 | Kết quả cũ | Thành dòng đầu "Dữ liệu cũ, không rõ thời điểm"; cột thời điểm "—" (theo khuyên) |
| 15 | Sửa kết quả trong form | Tự thêm dòng lịch sử (theo khuyên) |
| 16 | Tệp trong popup | Đơn vị thêm được, chỉ xoá tệp mình tải (theo khuyên) |
| 17 | Cột thời điểm | Sắp xếp, tìm theo ngày, xuất Excel (theo khuyên) |
| 18 | Ai cài đặt quyền | Chỉ admin, trong Quản lý người dùng (theo khuyên) |
| 19 | Mức quyền | Hai ô Xem, Cập nhật; Cập nhật bằng quyền thành viên (theo khuyên) |
| 20 | Danh sách đơn vị | Mọi đơn vị PC02 gồm Đội 7, 8, 9; không gồm phường/xã (theo khuyên) |
| 21 | Chọn tất cả | Chỉ đơn vị đang có (theo khuyên) |
| 22 | Trưởng/phó phường | **Là người khác** với ĐTV được phân công: thêm họ tên + SĐT riêng (chủ dự án chọn) |
| 23 | Bắt buộc | Không (theo khuyên) |
| 24 | Nhập lúc nào | Khi lập hồ sơ và bổ sung sau khi duyệt, có ghi vết (theo khuyên) |
| 25 | Phiếu in | Giữ nguyên mẫu (theo khuyên) |
| 26 | Production trong đêm | **Được làm hết**: deploy, nạp đơn vị xử lý, đổi quyền 17 đơn vị, tạo/đổi tên 68 tài khoản và đặt mật khẩu; sao lưu trước, chạy thử trước, có hoàn tác (chủ dự án chọn) |

Ngoài phạm vi: thông báo khi có kết quả, nhắc đơn vị chưa báo cáo, ứng dụng di động.
