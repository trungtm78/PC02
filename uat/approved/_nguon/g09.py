# -*- coding: utf-8 -*-
from _lib import S
REAL = "Chromium thật, cửa sổ 1366 × 768, máy chủ và CSDL thật đã nạp bộ dữ liệu mẫu, không giả lập máy chủ. "
QR = "QR-01 QR-02 QR-05 QR-08 QR-11 QR-12 QR-13 QR-14 QR-17 QR-24 QR-27 QR-30 QR-31 QR-33"
def J(n, title, **k):
    S("09-0%d" % n, "J-0%d %s" % (n, title), t="E2E", p="P0", s="S1", j="J-0%d" % n, ref="J-0%d" % n, qr=QR, src="mục 3 Hành trình", **k)
J(1, "Một ngày của cán bộ Tổ công tác Số 7", ac="AC-01 AC-09 AC-12 AC-20 AC-21 AC-26 AC-41", who="t7b", pre=REAL + "t7b chưa đăng nhập lần nào.", data="Mật khẩu ban đầu từ Excel; D-T7, D-T7-3; một PDF.",
  steps=["Đăng nhập, đổi mật khẩu. NHÌN: màn đầu và menu.", "Mở Đơn thư. NHÌN: số đơn, cột kết quả và thời điểm.", "Bấm D-T7 đọc nội dung, bấm Nhập kết quả. NHÌN: popup.", "Gõ đợt 1, lưu, thêm PDF. NHÌN: lịch sử và tệp.", "Mở D-T7-3, gõ dở, bấm Đóng. NHÌN: câu hỏi. Chọn ở lại, rồi bỏ.", "Buổi chiều nhập đợt 2 cho D-T7. NHÌN: hai dòng.", "Tìm Thời điểm báo cáo = hôm nay. NHÌN: danh sách."],
  exp=["Vào được, không thấy chức năng không có quyền.", "Chỉ đơn của Tổ 7, chữ không tràn cột.", "Form khoá, có câu giải thích; popup đúng mã đơn.", "Có câu đã lưu kèm giờ; tệp hiện ngay.", "Hỏi trước khi mất chữ; bỏ thì D-T7-3 vẫn 3 dòng.", "Mới nhất ở trên, dòng cũ không có nút sửa.", "Có D-T7, không có D-T7-3."], bug="Chức năng đúng từng phần nhưng đứt khi làm liền mạch")
J(2, "Đội 1 giao đơn, theo dõi và chuyển đơn vị", ac="AC-06 AC-13 AC-24 AC-27", who="d1b", pre=REAL, data="Đơn mới giao Tổ 7, sau chuyển Tổ 8.",
  steps=["Tạo đơn, chọn Tổ công tác Số 7. NHÌN: câu hệ quả.", "Tổ 7 báo cáo; hôm sau d1b mở danh sách, sắp theo Thời điểm báo cáo. NHÌN: dòng đơn.", "Mở lịch sử. NHÌN: ai báo cáo.", "Đổi sang Tổ công tác Số 8, lưu, quay lại danh sách. NHÌN: đơn vị.", "Xuất Excel. NHÌN: tệp."],
  exp=["Nêu đúng đơn vị sẽ thấy đơn.", "Có nội dung và giờ báo cáo.", "Người nhập và Tổ công tác Số 7.", "Bộ lọc, sắp xếp còn nguyên; d1b vẫn thấy đơn.", "Cột thời điểm đúng."], bug="Đội 1 mất đơn sau khi chuyển")
J(3, "Quản trị cấp rồi hạ quyền dữ liệu", ac="AC-28 AC-29 AC-32 AC-33 AC-52", who="ql", pre=REAL, data="cp thuộc Đội 3.",
  steps=["Mở Quản lý người dùng, tìm cp, bấm Quyền dữ liệu. NHÌN: đơn vị đang thuộc về.", "Chọn tất cả cột Xem, tích Cập nhật Đội 4, lưu. NHÌN: thông báo.", "Ở máy khác cp tải lại danh sách. NHÌN: số đơn, nút.", "Hạ Đội 4 xuống Xem, lưu; cp tải lại. NHÌN: nút.", "Mở nhật ký. NHÌN: hai dòng."],
  exp=["Ghi Đội 3, không có trong bảng chọn.", "Nêu số đơn vị xem và cập nhật.", "Thấy mọi đơn đã phân đơn vị; nhập được ở đơn Đội 4.", "Nút nhập biến mất.", "Có người làm, người được cấp, giờ."], bug="Quyền đổi mà người dùng không thấy")
J(4, "Phường trình hồ sơ, PC02 duyệt, phường bổ sung người giải quyết", ac="AC-46 AC-48 AC-50", who="ph", pre=REAL, data="Hồ sơ mới; Trưởng CAP và SĐT; ĐTV phường và SĐT.",
  steps=["Lập hồ sơ, nhập Trưởng/Phó và SĐT, lưu nháp, đăng xuất.", "Hôm sau mở lại, trình. NHÌN: trạng thái.", "td mở, duyệt. NHÌN: khối liên hệ.", "ph mở hồ sơ đã duyệt, bấm Cập nhật liên hệ, nhập ĐTV phường. NHÌN: chi tiết.", "td mở lại, bấm SĐT. NHÌN: số."],
  exp=["Nháp còn nguyên.", "Đã trình.", "Thấy tên và SĐT Trưởng/Phó.", "Giá trị mới và dòng ai sửa; vẫn Đã duyệt.", "Đúng số, bấm gọi được."], bug="Người theo dõi không liên lạc được phường")
J(5, "Trưởng Đội 4 quản đơn của đội", ac="AC-04 AC-07 AC-08 AC-12", who="d4t", pre=REAL, data="Hai đơn mới của Đội 4; D-G4.",
  steps=["Tạo đơn thứ nhất. NHÌN: danh sách.", "Sửa nội dung, báo cáo kết quả. NHÌN: cột kết quả.", "Tạo đơn thứ hai nhập nhầm, xoá. NHÌN: câu xác nhận.", "Mở D-G4. NHÌN: form.", "Đăng nhập d4a, mở đơn thứ nhất. NHÌN: nút Sửa."],
  exp=["Đơn mới ở danh sách.", "Kết quả và giờ hiện ngay.", "Nêu đúng đơn sẽ xoá; đơn rời danh sách.", "Chỉ xem, có nút Nhập kết quả.", "d4a sửa được."], bug="Trưởng không quản được đơn của đơn vị")
