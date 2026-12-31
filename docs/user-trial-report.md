# Dùng thử như người dùng thật, 31/12/2026

Năm người thử, mỗi người một hành trình (J-01 đến J-05), không đọc mã nguồn, tiêu chí hay kịch bản. **Cả năm hành trình làm được trọn vẹn.** Bảng gộp thêm phép đo 88 màn hình (`ui-runtime-audit`) và soát nút không hoạt động (`stub-check`).

**51 điểm: 10 cao, 31 vừa, 10 thấp. Đã sửa trên nhánh `fix/trial-findings` (PR #720), chưa deploy và chưa dùng thử lại.** Cột trạng thái ghi điểm nào do đợt này. Ảnh: số đầu tên tệp trong `%TEMP%\dvx2\trial\<hành trình>\shots` trên máy này; không đưa vào kho mã vì có dữ liệu thật.

| Mã | Màn hình hoặc hành trình | Điều người dùng gặp | Quy tắc bị trái hoặc lý do | Mức | Ảnh | Trạng thái |
| --- | --- | --- | --- | --- | --- | --- |
| BH-9 | Popup kết quả | Chữ nằm giữa dấu < và > bị mất khi lưu: "vay <5 triệu, lãi >10%" thành "vay 10%", vẫn báo "Đã lưu" và không sửa được | QR-01; mất dữ liệu | cao | J-01 67, 68; tự kiểm lại: đúng | Đã sửa trên nhánh, chưa deploy (xong); đợt này (bộ lọc có từ 05/2026, dùng cả ở ô khác) |
| BH-10 | Popup kết quả | Chọn tệp, gõ tiêu đề rồi bấm "Lưu kết quả": báo đã lưu, đóng không hỏi, tệp không được tải lên | QR-01, QR-11 | cao | J-01 27, 28 | Đã sửa trên nhánh, chưa deploy (xong); đợt này |
| BH-11 | Form sửa đơn | Đang sửa mà đơn vị vừa báo cáo thì lưu bị từ chối (đúng AC-60), nhưng tải lại là mất hết chữ đã gõ | QR-11, QR-15 | cao | J-02 072 | Đã sửa trên nhánh, chưa deploy (xong); đợt này |
| BH-12 | Tài liệu của Vụ việc (17 đơn vị) | Không tải được danh sách, tải lên báo "Insufficient permissions"; nút tải lên vẫn hiện | QR-17, QR-27 | cao | J-05 070 | Đã sửa trên nhánh, chưa deploy (xong); cấu hình quyền 22/12 |
| BH-13 | Form đơn mới, form hồ sơ phân công | Tải lại trang, bấm Quay lại hoặc menu: mất hết chữ, không hỏi | QR-15 | cao | J-02 020; J-04 13, 15; J-01 80; J-05 021 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-14 | Nhật ký nghiệp vụ | Giờ nhanh 7 tiếng | QR-30, QR-06 | cao | J-03 127 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-15 | Hồ sơ quá hạn | Bấm "Xem" ở dòng đơn thư mở trang vụ án, báo không tìm thấy | QR-14, QR-17 | cao | J-05 095 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-16 | Hồ sơ quá hạn | "Cấu hình cảnh báo" đẩy ra màn đăng nhập, không lời giải thích | QR-27, QR-28 | cao | J-05 105 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-17 | Vụ án chuyển từ đơn | Báo "chọn ngày tiếp nhận" dù ô đã điền; ô bắt buộc thật nằm trong khối đang gập | QR-18, QR-09 | cao | J-05 079, 084 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-18 | Quá hạn, Danh sách, Lịch | Cùng một hạn xử lý lệch nhau một ngày giữa các màn | QR-06, QR-30 | cao | J-05 093, 099, 103 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-19 | Danh sách Đơn thư | Bấm vào dòng không mở đơn, trái luồng L3; phải bấm biểu tượng mắt | QR-14 | vừa | J-01 15b; J-02 049; J-03 028; J-05 053 | Đã sửa trên nhánh, chưa deploy (một phần: đơn không sửa được thì bấm dòng là mở; đơn khác theo cài đặt BAM_DONG_DON_THU (đang KHONG trên production)); lệch SPEC |
| BH-20 | Số trên menu và danh sách | Lệch nhau: 962 và 965; 7.411 và 7.476; 50.295 và 51.215 | QR-06 | vừa | J-01 13; J-03 150; J-05 005 | Đã sửa trên nhánh, chưa deploy (xong); chưa rõ |
| BH-21 | Popup kết quả, hai người cùng lưu | Người lưu trước vẫn thấy dòng mình là "Mới nhất" tới khi tải lại | QR-08 | vừa | J-01 60, 61 | Đã sửa trên nhánh, chưa deploy (xong); đợt này |
| BH-22 | Danh sách ở 1366 px và điện thoại | Cột kết quả và nút "Nhập kết quả" nằm ngoài màn hình, phải cuộn ngang | QR-31 | vừa | J-01 14, m04 | Đã sửa trên nhánh, chưa deploy (một phần: cột thời điểm vẫn bị cắt ở 1366 px; điện thoại dùng menu ⋮); đợt này một phần |
| BH-23 | Tìm đơn đã hoặc chưa báo cáo | Không lọc được đơn chưa báo cáo; nút "Hôm nay" lọc theo ngày tiếp nhận | phải đi vòng | vừa | J-01 54, 51 | Đã sửa trên nhánh, chưa deploy (xong); đợt này |
| BH-24 | Cột Thời điểm báo cáo | Không nói ai báo; Đội 1 tự ghi thì cột cũng đổi | phải đi vòng | vừa | J-02 103 | Đã sửa trên nhánh, chưa deploy (xong); đợt này |
| BH-25 | Trang chủ, chuông | Không có số đơn chờ báo cáo, không báo khi được giao | QR-16 | vừa | J-01 78, 74; J-04 62 | Đã sửa trên nhánh, chưa deploy (xong: chuông và ô đơn chưa báo cáo trên trang chủ); ngoài phạm vi đã chốt |
| BH-26 | Hết phiên khi đang lưu kết quả | Về trang đăng nhập, không lời báo; chữ nháp còn nhưng không có dấu hiệu | QR-28 | vừa | J-01 38, 40 | Đã sửa trên nhánh, chưa deploy (phần lớn không phải lỗi; đã thêm dấu "có nháp" ở dòng); đợt này một phần |
| BH-27 | Hộp Quyền dữ liệu | Tích rồi bỏ "chọn tất cả Cập nhật": cột Xem ở lại đủ 26 đơn vị | QR-21 | vừa | J-03 148 | Đã sửa trên nhánh, chưa deploy (xong); đợt này |
| BH-28 | Danh sách Người dùng | Không có dấu ai đang được cấp quyền dữ liệu | QR-08 | vừa | J-03 021 | Đã sửa trên nhánh, chưa deploy (xong); đợt này |
| BH-29 | Nhật ký nghiệp vụ | Người và đơn vị hiện bằng mã máy; tìm "quyền dữ liệu" ra 0; chỉ 50 dòng, không phân trang; khi đang tải lại hiện "Không tìm thấy bản ghi nào" | QR-32, QR-23, QR-25, QR-26 | vừa | J-03 128, 133, 126, 135 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-30 | Liên hệ sau duyệt | Xoá trắng cả bốn ô không hỏi; không xem lại được giá trị cũ | QR-04 | vừa | J-04 71 | Đã sửa trên nhánh, chưa deploy (một phần: giá trị nhập sau duyệt không được lưu nên không xem lại được, cần yêu cầu thay đổi); đợt này |
| BH-31 | Hồ sơ phân công | Tên và SĐT liên hệ không tìm được | QR-23 | vừa | J-04 55 | Đã sửa trên nhánh, chưa deploy (xong); đợt này |
| BH-32 | Hồ sơ phân công | Trình, Duyệt, Trả về không hỏi xác nhận; lưu xong không báo; thiếu ô chỉ báo ở đầu trang; ngày tương lai vẫn trình được; quay về mất bộ lọc; báo xung đột nằm ngoài tầm nhìn | QR-01, QR-04, QR-18, QR-19, QR-24 | vừa | J-04 29, 63, 25, 67, 77, 78 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-33 | Form Đơn thư | Lưu, sửa, xoá, chuyển đổi không báo thành công; Địa chỉ bắt buộc mà không có dấu *; lỗi chỉ hiện ở đầu form; năm sinh 3000 lưu được | QR-01, QR-18, QR-19 | vừa | J-02 008, 066; J-03 107; J-05 010, 032, 036 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-34 | Hướng xử lý | Ghi "sẽ chuyển sang Đang xử lý" nhưng lưu xong vẫn "Mới tiếp nhận" | QR-21, QR-08 | vừa | J-02 019, 026; J-05 018 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-35 | Ô Đơn vị xử lý | Gõ "to 7" không ra Tổ công tác Số 7, lại mời tạo đơn vị mới | QR-23, QR-20 | vừa | J-02 064 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-36 | Chuyển đơn thành Vụ việc, Vụ án | Người gửi, địa chỉ, tội danh không sang theo; ô "Đơn thư gốc" trống | QR-09, QR-20 | vừa | J-05 066, 078 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-37 | Xoá đơn | Đơn đã có báo cáo và tệp, hoặc đã chuyển vụ việc, vẫn xoá được; hộp xác nhận chỉ ghi mã | QR-04 | vừa | J-05 110; J-02 093 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-38 | Xuất Excel (mọi trường) | Nút hiện cho Đội 1 nhưng bấm báo "Insufficient permissions" | QR-27, QR-17 | vừa | J-02 059 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-39 | In chứng từ | Báo thiếu bằng tên máy: loaiDon, tenTruongPhong, nhanThay | QR-05, QR-32 | vừa | J-01 75; J-02 091 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-40 | Tài liệu của đơn (người điều phối) | Bị từ chối quyền nhưng báo "Không tải được", nút Thử lại vô ích | QR-26 | vừa | J-02 077 | Đã sửa trên nhánh, chưa deploy (xong); đợt này |
| BH-41 | Hồ sơ quá hạn, Tra cứu tổng hợp, Vụ án, Bảng điều khiển | Số trên thẻ khác số dòng; "Quá hạn 0" khi có 433 đơn quá hạn | QR-06, QR-07 | vừa | J-05 093, 130, 085, 092 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-42 | Lịch | Bấm "+7 sự kiện khác" mở form thêm sự kiện | QR-14, QR-17 | vừa | J-05 103 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-43 | Menu của cán bộ | Có Di trú dữ liệu cũ và Người dùng & Phân quyền; máy chủ chặn đúng (403) | QR-27 | vừa | J-05 117, 132; J-03 145 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-44 | Ủy thác điều tra, Kiến nghị VKS | Không tải được danh sách kể cả với quản trị viên, kèm câu "Authenticated current actor required" | QR-17, QR-05 | vừa | đo 88 màn hình | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-45 | Hai nút không làm gì | "Xem chi tiết" ở Người dùng (`UserManagementPage.tsx:722`), "Xuất Excel" ở Hướng dẫn đơn (`PetitionGuidancePage.tsx:474`) | QR-17 | vừa | stub-check | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-46 | Đăng nhập | "Invalid credentials" | QR-05 | vừa | J-01 02 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-47 | Mã đơn | Khi "27-686", khi "2027-686" | QR-06, QR-29 | vừa | J-01 55 | Đã sửa trên nhánh, chưa deploy (đã sửa, trừ câu cảnh báo trong báo cáo tháng); có từ trước |
| BH-48 | Tìm trong menu | Gõ không dấu không ra | QR-23 | vừa | J-03 124 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-49 | Xuất Excel | Nút nằm trong bảng Bộ lọc | phải đoán | vừa | J-02 058 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-50 | Tên gọi | "Đơn vị xử lý" và "Đơn vị giải quyết"; "Hủy" ở màn chỉ xem; ba nhãn ĐTV dễ lẫn; vai trò ADMIN, OFFICER | QR-29, QR-32 | thấp | cả năm hành trình | Đã sửa trên nhánh, chưa deploy (đã sửa, trừ tên "Đơn vị xử lý" và "Đơn vị giải quyết" (đổi tên cột cần yêu cầu thay đổi)); có từ trước, trừ nhãn ĐTV |
| BH-51 | Tệp Excel | Tên tệp ghi ngày hôm trước khi xuất trước 7 giờ sáng | QR-30 | thấp | J-02; J-04 73 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-52 | Tải tệp | Phải tự gõ tiêu đề; lỗi tệp chỉ hiện sau khi bấm; không ghi ai tải | QR-09, QR-18 | thấp | J-01 25, 29; J-02 086 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-53 | Popup kết quả | Giờ không có giây; tìm theo nội dung lần cũ không ra; nút Lưu xuống hai dòng | khó đối chiếu | thấp | J-01 60, 46; J-02 032 | Đã sửa trên nhánh, chưa deploy (một phần: tìm nội dung lần cũ và hiện giây cần yêu cầu thay đổi); đợt này |
| BH-54 | Danh sách sau khi bị từ chối | Nút "Báo cáo thêm" còn hiện tới khi tải lại | QR-08 | thấp | J-03 119 | Đã sửa trên nhánh, chưa deploy (xong); đợt này |
| BH-55 | Đổi đơn vị xử lý | Không nói đơn vị cũ sẽ mất quyền xem | QR-21 | thấp | J-02 044 | Đã sửa trên nhánh, chưa deploy (xong); đợt này |
| BH-56 | Hộp Quyền dữ liệu | Tải lại trang khi chưa lưu thì mất, không hỏi | QR-15 | thấp | J-03 139 | Đã sửa trên nhánh, chưa deploy (xong); đợt này |
| BH-57 | Bộ lọc | Từ ngày sau đến ngày trước vẫn áp dụng; "Cán bộ nhập" chỉ có "Tất cả" với đơn vị | QR-19, QR-17 | thấp | J-02 099, 100 | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-58 | Hồ sơ phân công | Hai dòng cùng "Lần 1" sau khi rút; nháp xếp trên hồ sơ chờ duyệt; trang bị chặn gộp hai lý do | QR-06, QR-22, QR-26 | thấp | J-04 34b, 50, 58b | Đã sửa trên nhánh, chưa deploy (xong); có từ trước |
| BH-59 | Danh mục đơn vị, màn Người dùng | Hai mục "Phòng PC01" gần trùng; nhãn vai trò xuống bốn dòng | QR-20, QR-31 | thấp | J-02 061; J-03 005 | Đã sửa trên nhánh, chưa deploy (nhãn đã sửa; danh mục PC01 trùng là dữ liệu (640, 18, 3 đơn), chưa đụng); có từ trước |

**Chưa thử được:** mất mạng giữa lúc lưu, qua nửa đêm và qua năm thật, Safari, in phiếu ra tệp, tệp trên 10 MB, người điều phối phân công thật.

## Lần dùng thử lúc 03:00, đã sửa trước khi đưa lên production

| Mã | Người thử gặp | Đã sửa |
| --- | --- | --- |
| BH-1 | Góc phải hiện "—" thay tên tài khoản đơn vị | Hiện họ tên, thiếu thì tên đăng nhập |
| BH-2 | Ô "Cán bộ đề xuất" ghi "Cán bộ không còn hoạt động" về chính người đang nhập | Không tải được danh sách cán bộ thì chỉ hiện tên, không kết luận là đã nghỉ |
| BH-3 | Bút chì "Sửa nhanh kết quả" trái với câu "không sửa được" | Đổi thành "Báo cáo thêm" |
| BH-4 | Lịch sử không nói lần nào là hiện hành, không chỉ cách đính chính | Nhãn "Mới nhất", câu "Nhập sai thì lưu thêm một lần để đính chính" |
| BH-5 | Hộp Quyền dữ liệu không nói đơn vị nào vắng mặt và vì sao | Thêm lời giải thích, cả khi tìm không ra |
| BH-6 | Cấp xem mọi đơn vị vẫn ít đơn hơn quản trị viên | Nêu trong hộp: đơn chưa gắn đơn vị chỉ quản trị viên, người nhập và đơn vị tạo thấy |
| BH-7 | "Cập nhật" dễ hiểu là sửa được mọi ô | Nêu trong hộp: đơn được giao thì chỉ nhập được kết quả |
| BH-8 | Nhật ký hiện tên thao tác bằng tiếng Anh | Đặt tên tiếng Việt cho 8 thao tác mới |
