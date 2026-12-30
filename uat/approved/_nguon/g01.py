# -*- coding: utf-8 -*-
from _lib import S, API, PETITION_ACCOUNTS

NAP = "Bộ dữ liệu mẫu vừa nạp. "
S("01-01", "Giao đơn cho Tổ công tác Số 7 thì cả bốn tài khoản của tổ thấy và mở được đơn", ac="AC-01", who="d1b", t="E2E", p="P0", s="S1",
  ref="L1; S-01, S-03", qr="QR-01 QR-02 QR-08", pre=NAP + "Đăng nhập d1b.", data="Đơn mới, người gửi \"Trần Văn Bảy\", Giao đơn, Đơn vị xử lý \"Tổ công tác Số 7\".",
  steps=["Tạo đơn với dữ liệu trên, đọc câu dưới ô Đơn vị xử lý, lưu.", "Đăng nhập lần lượt tct7.truong, .canbo, .canbo2, .canbo3, mở Đơn thư, tìm \"tran van bay\".", "Mở đơn."],
  exp=["Câu dưới ô: \"Tổ công tác Số 7 sẽ thấy đơn này\".", "Cả bốn tài khoản thấy đúng 1 dòng.", "Chi tiết mở được, đúng nội dung đã nhập."],
  bug="Ô Đơn vị xử lý chỉ lưu chữ, đơn vị không thấy đơn")
S("01-02", "Tên đơn vị viết khác vẫn nối đúng; tên ngoài không nối ai", ac="AC-02", who="d1b", plat="api", ref="L1; BR-02", pre=NAP,
  data="\"đội 4 (tt)\", \"  TỔ CÔNG TÁC  số 7 \", \"Đội 4\", \"BCH Tổ công tác số 8\", \"Phòng PC01 Công an TP Hồ Chí Minh\".",
  steps=["Lưu năm đơn, mỗi đơn một tên trên.", "Hỏi danh sách bằng d4a, t7a, t8a, cs2a.", "Mở form với tên cuối, đọc câu dưới ô."],
  exp=["d4a thấy đơn 1 và 3; t7a thấy đơn 2; t8a thấy đơn 4.", "Không đơn vị nào thấy đơn 5; đơn 5 lưu thành công.", "Câu dưới ô của đơn 5: \"Không phải đơn vị nội bộ, không đơn vị nào thấy thêm\"."],
  bug="So tên phân biệt hoa thường, dấu cách hoặc đuôi (TT)")
S("01-03", "Đơn vị không tới được đơn của đơn vị khác bằng bất kỳ đường nào", ac="AC-03", who="t7a", t="SECURITY", p="P0", s="S1", plat="api",
  ref="L3; BR-03", pre=NAP, data="D-T8.", steps=["Bằng t7a: tìm tên người gửi, gọi thẻ thống kê, xuất Excel, rà đơn trùng, bảng điều khiển, sổ theo dõi, màn Hồ sơ quá hạn (D-T8 đã quá hạn) và màn Lịch; ở hai màn cuối xem cả vụ việc, vụ án của Tổ 8.", "Gọi chi tiết, in, tải tệp, lịch sử kết quả của D-T8.", "Mở đường dẫn D-T8 trên trình duyệt."],
  exp=["Không kết quả nào chứa D-T8 hay vụ việc, vụ án của Tổ 8, số trên thẻ bằng số dòng danh sách của t7a.", "Mọi lệnh ở bước 2 bị 403.", "Trình duyệt hiện câu không có quyền xem và nút về danh sách."],
  bug="Một đường đọc quên lọc phạm vi",
  access=dict(url=API + "/petitions/{petition:D-T8}", method="GET", allow=["t8a", "d1a", "d1b", "dp", "ql", "ql2"], deny_status=[403], must_not_contain=["Nguyễn Thị Thanh Hằng"]))
S("01-04", "Đơn do một người của đơn vị tạo thì cả đơn vị thấy và sửa được", ac="AC-04", who="t7b", ref="BR-01; S-03", qr="QR-01 QR-02", pre=NAP,
  data="D-7TAO do t7a nhập.", steps=["Đăng nhập t7b, mở D-7TAO.", "Sửa tóm tắt nội dung, lưu."], exp=["Form ở chế độ sửa, đủ ô.", "Lưu thành công; t7t thấy nội dung mới."],
  bug="\"Do mình tạo\" chỉ tính theo từng tài khoản")
S("01-05", "Đơn cũ chưa phân đơn vị chỉ ADMIN thấy", ac="AC-05", who="ql", t="PERMISSIONS", p="P0", s="S1", plat="api", ref="BR-04", pre=NAP, data="D-TRONG.",
  steps=["Hỏi chi tiết và danh sách D-TRONG bằng mọi tài khoản.", "dp gọi phân công D-TRONG."], exp=["Chỉ ql, ql2 thấy.", "dp phân công bị 403.", "d1a, d1b, dp và mọi đơn vị: không có trong danh sách, chi tiết 403."],
  bug="Mức Cả tổ hoặc cờ điều phối vẫn mở đơn chưa phân",
  access=dict(url=API + "/petitions/{petition:D-TRONG}", method="GET", allow=["ql", "ql2"], deny_status=[403]))
S("01-06", "Chuyển đơn từ Tổ 7 sang Tổ 8 kèm lịch sử", ac="AC-06", who="d1b", p="P0", s="S1", ref="L1; BR-05", qr="QR-08", pre=NAP, data="D-T7-3; D-7TAO.",
  steps=["d1b đổi Đơn vị xử lý của D-T7-3 sang Tổ công tác Số 8, lưu.", "Hỏi bằng t7a, t8a.", "ql đặt D-7TAO sang Tổ 8, hỏi bằng t7a.", "Đổi D-T7-3 sang \"Phòng PC01 Công an TP Hồ Chí Minh\", hỏi bằng t7a, t8a."],
  exp=["t7a không thấy D-T7-3; t8a thấy và có đủ 3 lần báo cáo cũ.", "t7a vẫn thấy D-7TAO.", "Sau bước 4 cả t7a và t8a không thấy D-T7-3."],
  bug="Đơn vị cũ còn quyền qua cột tổ được giao")
S("01-07", "Đơn được giao: máy chủ từ chối mọi thao tác ngoài nhập kết quả", ac="AC-07", who="t7a", t="SECURITY", p="P0", s="S1", plat="api", ref="BR-06", pre=NAP, data="D-T7; lô xoá gồm D-T7 và D-7TAO.",
  steps=["Gọi sửa tên người gửi, sửa Đơn vị xử lý, xoá, chuyển thành vụ việc, chuyển thành vụ án, thêm cán bộ.", "Gọi xoá hàng loạt với lô trên.", "Đọc lại hai đơn bằng ql."],
  exp=["Mọi lệnh bước 1 bị 403.", "Bước 2 bị từ chối, nêu D-T7; không đơn nào bị xoá.", "Dữ liệu hai đơn không đổi."], bug="Chỉ ẩn nút ở giao diện",
  access=dict(url=API + "/petitions/{petition:D-T7}", method="PUT", allow=["d1a", "d1b", "ql", "ql2"], deny_status=[403], body={"senderName": "Đổi tên"}))
S("01-08", "Đơn tự tạo: đơn vị sửa đủ ô, chuyển đổi và xoá được; Tổ 10 thì không", ac="AC-08", who="d4t", ref="BR-06, BR-20", qr="QR-01 QR-04", pre=NAP, data="D-4TAO; một đơn nữa do d4t tạo.",
  steps=["d4t sửa tên người gửi và nội dung D-4TAO, lưu.", "Chuyển D-4TAO thành vụ việc.", "Xoá đơn còn lại.", "t10a mở Đơn thư."],
  exp=["Lưu thành công.", "Vụ việc được tạo.", "Có hỏi xác nhận; đơn rời danh sách.", "t10a không có nút Tạo mới; gọi tạo đơn bị 403."], bug="Mẫu mới chặn cả đơn tự tạo, hoặc mở lại quyền Tổ 10")
S("01-09", "Nút trên danh sách và form đúng với từng đơn", ac="AC-09", who="t7a", ref="L3; S-01, S-03", qr="QR-17 QR-27 QR-12 QR-24", pre=NAP, data="D-T7, D-7TAO; cs2a chưa có đơn.",
  steps=["t7a mở danh sách, so nút của D-T7 và D-7TAO.", "Lọc theo trạng thái, bấm dòng D-T7.", "Bấm quay lại.", "cs2a mở danh sách; rồi tìm \"zzz\"."],
  exp=["D-T7: có Nhập kết quả, Xem, In; không có Sửa, Xoá, Phân công. D-7TAO: đủ nút.", "Form chỉ xem, có câu \"Đơn được giao cho đơn vị: chỉ nhập được Kết quả xử lý\" và nút Nhập kết quả.", "Danh sách còn nguyên bộ lọc.", "Hai câu khác nhau: chưa có đơn được giao; không tìm thấy."], bug="Cờ quyền tính theo người, không theo đơn")
S("01-10", "Không giả được đơn vị tạo", ac="AC-10", who="t7a", t="RED", plat="api", ref="BR-01", pre=NAP, data="Thân yêu cầu có createdTeamId của Đội 4, enteredById của d4t.",
  steps=["t7a tạo đơn với thân trên.", "Hỏi bằng d4a và ql."], exp=["Đơn vị tạo là Tổ 7, người nhập là t7a, hoặc yêu cầu bị từ chối.", "d4a không thấy đơn."], bug="Máy chủ tin giá trị do máy khách gửi")
S("01-11", "Gộp đơn vị thì đơn theo sang đơn vị đích", ac="AC-11", who="ql", ref="BR-26", qr="QR-04 QR-08", pre=NAP + "Tổ thử A và B, A có 2 đơn xử lý, 1 đơn tự tạo, 1 lần báo cáo.", data="Gộp A vào B.",
  steps=["ql gộp A vào B ở màn Tổ.", "Người của B mở danh sách và lịch sử.", "Hoàn tác gộp.", "Làm lại bằng công cụ chuyển hồ sơ, rồi hoàn tác."], exp=["B thấy đủ 3 đơn.", "Lần báo cáo cũ vẫn ghi đơn vị A.", "A thấy lại đủ 3 đơn.", "Kết quả như trên."], bug="Gộp tổ bỏ sót hai cột mới, đơn mồ côi")
S("01-12", "Lưu lại đơn cũ ghi BCH Đội 4 không làm mất đơn vị", ac="AC-55", who="d1b", p="P0", s="S1", ref="BR-02", qr="QR-08", pre=NAP + "ql đăng nhập thay d1b nếu d1b không sửa được.", data="D-BCH4.",
  steps=["Mở D-BCH4, sửa ghi chú, lưu.", "Hỏi bằng d4a."], exp=["Lưu thành công.", "d4a vẫn thấy đơn; ba đơn vị của đơn không đổi."], bug="Mỗi lần lưu nối lại và gỡ mất đơn vị")
S("01-14", "Không lưu được mẫu quyền cho sửa rộng hơn xem", ac="AC-65", who="ql", ref="BR-06", qr="QR-05 QR-19", pre=NAP, data="Mẫu thử: xem Đơn thư \"Đúng tổ\", sửa \"Đơn do đơn vị tạo\".", steps=["Tạo mẫu trên ở màn Phân quyền, lưu.", "Đổi xem thành \"Tổ mình và của mình\", lưu."],
  exp=["Bị từ chối, nêu quyền sửa rộng hơn quyền xem.", "Lưu được."], bug="So mức quyền theo thứ hạng thay vì theo tập đơn")
S("01-13", "Đơn cũ giao Tổ 7, nay chọn Tổ 8", ac="AC-56", who="ql", plat="api", ref="BR-05", pre=NAP, data="D-CU7.", steps=["ql đặt Đơn vị xử lý Tổ công tác Số 8.", "Hỏi bằng t7a, t8a."],
  exp=["t7a không thấy.", "t8a thấy."], bug="Quyền cũ còn sót qua tổ được giao")
