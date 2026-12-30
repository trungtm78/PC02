# Bộ dữ liệu mẫu cho UAT

Nguồn: `docs/spec/SPEC.md` mục 7. Tệp này chỉ đặt tên cho bản ghi mà kịch bản nhắc tới. Chế độ quyền: ENFORCE. 17 đơn vị mang mẫu "Đơn vị xử lý: chỉ nhập kết quả"; Đội 1 và Tổ 1–3 – Đội 1 giữ mẫu đang dùng. Giờ Việt Nam. Mật khẩu cấp qua biến môi trường, không nằm trong kho mã.

| Tài khoản | Đơn vị, vai |
| --- | --- |
| t7a, t7b, t7t | `tct7.canbo`, `tct7.canbo2`, `tct7.truong` |
| t8a, t10a, d4a, d4t, cs2a | cán bộ Tổ 8, Tổ 10; cán bộ và trưởng Đội 4; cán bộ Cơ sở 2 |
| d1a, d1b | cán bộ Đội 1 (thấy cả Tổ 1, 2, 3); cán bộ Tổ 2 – Đội 1 (đều không phải ADMIN) |
| dp | có cờ điều phối, không thuộc 17 đơn vị |
| cp | cán bộ Đội 3, dùng để cấp quyền |
| ql, ql2 | ADMIN |
| ph, ph2, td | hai phường khác nhau; người thẩm định hồ sơ phân công |
| vh | người chạy lệnh trên máy thử |

| Đơn | Đặc điểm |
| --- | --- |
| D-T7 | d1b nhập (đơn vị tạo Tổ 2 – Đội 1), Đơn vị xử lý Tổ công tác Số 7, chưa có kết quả |
| D-T7-3 | như D-T7, đã có 3 lần báo cáo |
| D-T7-200 | như D-T7, 200 lần báo cáo |
| D-T8 | d1b nhập (đơn vị tạo Tổ 2 – Đội 1), đã quá hạn, Đơn vị xử lý Tổ công tác Số 8, người gửi "Nguyễn Thị Thanh Hằng" |
| D-7TAO | t7a nhập, không có đơn vị xử lý |
| D-4TAO | d4t nhập, Đơn vị xử lý Đội 4 |
| D-G4 | d1b nhập, Đơn vị xử lý Đội 4 |
| D-TRONG | đơn cũ do người tổ gốc "PC02" nhập, đơn vị ghi "Trả đơn", không đơn vị nào |
| D-BCH4 | đơn cũ ghi "BCH Đội 4", đã nối Đội 4, đơn vị được giao Đội 4 |
| D-CU7 | đơn cũ, đơn vị được giao Tổ 7, ô Đơn vị xử lý trống |
| D-CUKQ | đơn cũ có kết quả "Đã ra quyết định phân công", giao Tổ 7 |
| D-NGOAI | ghi "Phòng PC01 Công an TP Hồ Chí Minh", d1b nhập |
| D-XOA, D-CHUYEN | giao Tổ 7: một đơn đã xoá mềm, một đơn đã chuyển thành vụ việc |

| Hồ sơ phân công | Đặc điểm |
| --- | --- |
| W-NHAP, W-TRINH, W-TRA, W-DUYET | của phường A, đủ bốn trạng thái; W-DUYET đã có phiếu |

Đo hiệu năng và công cụ nạp đơn vị chạy trên bản sao cục bộ 51.000 đơn (BẢN-SAO).
