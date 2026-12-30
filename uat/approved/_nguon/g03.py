# -*- coding: utf-8 -*-
from _lib import S
NAP = "Bộ dữ liệu mẫu vừa nạp. "
S("03-01", "Cột Thời điểm báo cáo đứng ngay sau cột kết quả, kể cả với người đã tuỳ chỉnh cột", ac="AC-24", who="d1b", ref="S-01", qr="QR-30 QR-31", pre=NAP + "d1b đã lưu bố cục cột từ trước khi có cột mới.", data="D-T7-3, D-T7.",
  steps=["Mở danh sách ở cửa sổ 1366 × 768.", "Ẩn cột mới rồi tải lại trang."], exp=["Cột ngay sau \"Kết quả xử lý, giải quyết khác\", dạng dd/MM/yyyy HH:mm; đơn chưa báo cáo hiện \"—\".", "Lựa chọn ẩn được giữ."], bug="Bố cục đã lưu che mất cột mới")
S("03-02", "Sắp xếp theo thời điểm báo cáo", ac="AC-25", who="ql", ref="S-01", qr="QR-22", pre=NAP, data="Toàn bộ đơn mẫu.", steps=["Bấm tiêu đề cột hai lần.", "Tới trang cuối ở mỗi chiều."], exp=["Đúng thứ tự tăng, rồi giảm.", "Đơn chưa có thời điểm ở cuối trong cả hai chiều."], bug="Giá trị trống nổi lên đầu")
S("03-03", "Tìm theo ngày báo cáo đúng ở sát nửa đêm", ac="AC-26", who="ql", ref="S-01", qr="QR-34", t="BOUNDARY", pre=NAP, data="Báo cáo lúc 31/12/2026 23:59, 01/01/2027 00:30, 01/01/2027 23:59.", steps=["Tìm khoảng 01/01/2027 đến 01/01/2027.", "Tìm 31/12/2026."], exp=["Đúng 2 đơn có giờ 00:30 và 23:59 ngày 01/01.", "Đúng 1 đơn."], bug="Lọc theo giờ UTC, lệch 7 giờ")
S("03-04", "Excel danh sách có cột mới, giá trị trùng màn hình", ac="AC-27", who="t7a", ref="S-01", qr="QR-06", pre=NAP, data="Danh sách của t7a.", steps=["Xuất Excel danh sách.", "So 10 dòng với màn hình."], exp=["Cột \"Thời điểm báo cáo\" ngay sau cột kết quả.", "Giá trị trùng; số dòng bằng tổng trên màn hình."], bug="Xuất thiếu cột hoặc lệch giờ")
