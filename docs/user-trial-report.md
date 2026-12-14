# Dùng thử như người dùng thật: Sổ tạm đình chỉ / Sổ đình chỉ, mốc 1

**Môi trường:** máy tại chỗ, CSDL `pc02_uat_so_tdc_trial` (dữ liệu mẫu của `tools/uat-so-tdc`), máy chủ cổng 3961, web cổng 5211, đồng hồ máy chủ và trình duyệt đặt ngày 11/12/2026, Chromium 1366x768.

**Vai đã đăng nhập:** cb1, cb2, tt1, ld, qt, kq, ht. Phân quyền theo tổ ở chế độ ENFORCE, dựng bằng bộ kiểm của mốc 1.

**Không kiểm (thuộc mốc sau):** tạm đình chỉ từ Vụ án, gắn và gộp hồ sơ, nhập và xuất Excel, rà soát, chuông, thẻ thống kê, tab Bị can, tab Lịch sử.

## Phát hiện

| Mã | Màn hình hoặc hành trình | Điều người dùng gặp | Quy tắc bị trái hoặc lý do vô lý | Mức | Ảnh chụp | Trạng thái |
| --- | --- | --- | --- | --- | --- | --- |
| BH-1 | Form Vụ việc, nút "Tạm đình chỉ" | Đang gõ dở trên form (ô "Số phiếu chuyển" có chữ), bấm "Tạm đình chỉ", lưu hộp thoại, bấm Đóng: form tự nạp lại, chữ vừa gõ mất. Không hỏi, không báo. | QR-11, QR-15: mất dữ liệu đã nhập | cao | `evidence/m1-trial/cb1-dirty-before-suspend.png`, `cb1-dirty-after-suspend.png` | mở |
| BH-2 | Form bản ghi sổ và bộ lọc, ô "Cán bộ quản lý" (cb1, cb2, tt1, ld, ht) | Ô báo "Không tải được danh sách để chọn", mở ra "Chưa có dữ liệu để chọn" (đường `/admin/users` trả 403; chỉ qt chọn được). Bản ghi nhập tay lưu ra không có cán bộ quản lý, nên chính người vừa nhập cũng không xoá được bản ghi nhập nhầm của mình. | QR-20, QR-09; SPEC mục 2 (cán bộ xoá được bản ghi mình quản lý); "tạo thì phải xoá được". Vai thử theo bộ kiểm không có quyền đọc người dùng | cao | `evidence/m1-trial/cb1-new-officer-picker.png`, `cb1-delete-own-record.png` | mở |
| BH-3 | Chi tiết bản ghi đã phục hồi | Vừa nhập số QĐ, ngày, căn cứ, kết quả phục hồi nhưng mở bản ghi không thấy ô nào trong số đó, cũng không thấy chữ "Đã phục hồi". Ở chế độ xem, dấu hiệu duy nhất là mất nút "Phục hồi". Danh sách chỉ có cột Trạng thái, không có QĐ phục hồi. | QR-02, QR-32: sổ không cho tra lại việc đã ghi | cao | `evidence/m1-trial/cb1-restored-detail.png` | mở |
| BH-4 | Hộp "Đã tạm đình chỉ, mã sổ …" | Bấm "Mở bản ghi TDC-…": trang đổi sang bản ghi nhưng hộp thoại vẫn che phía trên, phải bấm Đóng. Người dùng tưởng liên kết không chạy. | QR-13, QR-17 | vừa | `evidence/m1-trial/cb1-new-entry-detail.png` | mở |
| BH-5 | Sau phục hồi, bấm "Mở hồ sơ VV-XM-1" | Tới trang xem ghi "Vụ việc này nằm ngoài phạm vi ghi của bạn… hãy nhờ tổ đang thụ lý", trong khi chính cb1 là điều tra viên và bấm "Chỉnh sửa" thì sửa được. Trang xem của VV-PC-1 cũng ghi vậy (có thể là lỗi có từ trước). | QR-05: thông báo sai, xui người dùng đi nhờ người khác | vừa | `evidence/m1-trial/cb1-after-open-incident.png` | mở |
| BH-6 | Chi tiết bản ghi sổ đã gắn hồ sơ | Không có mã, tên hay liên kết tới Vụ việc gốc. Đang đọc bản ghi thì không biết là hồ sơ nào và không mở được. | QR-12, QR-14; hành trình J-01, J-04 | vừa | `evidence/m1-trial/cb1-detail-do1-full.png` | mở |
| BH-7 | Chi tiết bản ghi mình không xoá được (TDC-1999-00001, bản ghi vừa nhập tay) | Vẫn có nút "Xoá" (F3 cũng mở), trong khi danh sách ẩn biểu tượng xoá. Bấm thì hộp thoại báo "Không tìm thấy bản ghi, hoặc bạn không có quyền xem" ngay trên bản ghi đang xem, vẫn kèm nút "Xoá bản ghi". | QR-27, QR-05 | vừa | `evidence/m1-trial/cb1-f3-undeletable.png` | mở |
| BH-8 | Chi tiết bản ghi đã hết thời hiệu (TDC-2026-00006) | Danh sách ẩn nút phục hồi nhưng trang chi tiết vẫn có. Nhập đủ số QĐ, ngày, căn cứ rồi mới bị từ chối, kèm lời bảo "người có quyền sửa thời hiệu cần sửa ngày hết thời hiệu", việc chưa có chỗ nào làm được. | QR-27, QR-17; SPEC L5: nút được thay bằng lời giải thích | vừa | `evidence/m1-trial/cb1-expired-restore-result.png` | mở |
| BH-9 | Phục hồi bản ghi lệch với hồ sơ gốc (VV-R-LECH) | Hộp thoại nói hồ sơ "sẽ trở về Đang xác minh", cho nhập hết, rồi báo "Trạng thái hiện tại của hồ sơ không cho phép thao tác này": không nói trạng thái nào, không nói làm gì tiếp. Trên bản ghi không có dấu hiệu lệch. | QR-05; SPEC L5: nêu trạng thái hiện tại và mời quản trị xử lý | vừa | `evidence/m1-trial/cb1-diverged-restore-result.png` | mở |
| BH-10 | Danh sách Vụ việc, "Chuyển trạng thái" trên hồ sơ đang tạm đình chỉ | Đường phục hồi thứ hai: không bắt "Căn cứ" như hộp "Phục hồi" của sổ, không có kết quả phục hồi; chọn "Phục hồi nguồn tin" nhưng hồ sơ lại thành "Đang xác minh". Không có lời giải thích. | QR-29, QR-21: hai đường cho một việc, luật khác nhau | vừa | `evidence/m1-trial/cb1-oldpath-restore-disabled.png`, `cb1-oldpath-restore-result.png` | mở |
| BH-11 | Hộp "Chuyển trạng thái Vụ việc" | Khi còn thiếu số và ngày QĐ, nút "Xác nhận" bị khoá nhưng vẫn xanh đậm như bấm được; bấm không có gì xảy ra, không báo thiếu gì. | QR-17, QR-18 | vừa | `evidence/m1-trial/cb1-oldpath-restore-disabled.png` | mở |
| BH-12 | Hộp "Tạm đình chỉ Vụ việc" | Bấm Esc là hộp đóng ngay, mọi ô đã nhập mất, mở lại thì trống. | QR-11 | vừa | `evidence/m1-trial/cb1-suspend-after-escape.png` | mở |
| BH-13 | Form bản ghi sổ đang nhập dở | Bấm mục menu bên trái hoặc tải lại trang là mất hết, không hỏi; trong khi nút mũi tên và "Hủy" thì có hỏi. (Kịch bản SDC-08-16 xếp ở mốc 5.) | QR-15; J-01 "lưu dở" | vừa | `evidence/m1-trial/cb1-leave-dirty-form.png` | mở |
| BH-14 | Hết phiên giữa chừng khi sửa bản ghi | Bấm F2 thì bị đưa về đăng nhập; đăng nhập xong tới Bảng điều khiển, không về bản ghi, chữ đã gõ mất. (SDC-08-17 xếp ở mốc 5.) | QR-28 | vừa | `evidence/m1-trial/cb2-session-expired.png` | mở |
| BH-15 | Danh sách Sổ TĐC | Bảng rộng 3248 px trong khung 1104 px; chỉ cột "Thao tác" được ghim, cột "Mã" không. Cuộn sang xem Thời hiệu, Trạng thái thì không biết đang đọc dòng nào. | QR-31 | vừa | `evidence/m1-trial/cb1-tdc-list-scroll2.png` | mở |
| BH-16 | Danh sách Sổ TĐC | Cuộn xuống thì tiêu đề cột trôi mất. Khung bảng cao 2027 px nên thanh cuộn ngang nằm tận cuối trang. | QR-25 | vừa | `evidence/m1-trial/cb1-tdc-list-vscroll.png` | mở |
| BH-17 | Danh sách, nút mật độ "Gọn" | Chú thích "Mỗi ô một dòng" nhưng dòng thường vẫn cao 98 px như chế độ "Đọc"; mã và căn cứ vẫn xuống dòng. Chỉ dòng có nội dung dài mới thấp đi. | QR-17 | vừa | `evidence/m1-trial/cb1-list-compact.png` | mở |
| BH-18 | Menu "Sổ đình chỉ" | Trang trắng chỉ có tiêu đề, không nói chưa làm. Bản ghi đình chỉ đang có không mở được bằng cách bấm. (Đã biết: làm ở Task 84.) | QR-17, QR-26, QR-12 | vừa | `evidence/m1-trial/cb1-dc-list.png` | mở |
| BH-19 | Bộ lọc "Đơn vị lưu giữ", vai lãnh đạo (xem toàn bộ) | Danh sách tổ rỗng, ghi "Chưa có dữ liệu để chọn" và không báo lỗi (đường `/teams/options` trả 403). | QR-26, QR-20 | vừa | `evidence/m1-trial/ld-filter-unit.png` | mở |
| BH-20 | Danh sách, cột "Mã" | Mã bị bẻ hai dòng "TDC-2026-" / "00001". | QR-31 | thấp | `evidence/m1-trial/cb1-tdc-list.png` | mở |
| BH-21 | Menu trái | Sang trang 2 hoặc thẻ "Vụ án" thì mục "Sổ tạm đình chỉ" không còn được tô. | Người dùng mất dấu đang ở đâu | thấp | `evidence/m1-trial/cb1-back-page2.png` | mở |
| BH-22 | Nút quay lại trên bản ghi mở từ Danh sách Vụ việc | Đưa về danh sách sổ, không về danh sách Vụ việc đang làm. | QR-15 | thấp | `evidence/m1-trial/cb1-back-from-entry.png` | mở |
| BH-23 | Chi tiết bản ghi (chế độ xem) | Có nút "Hủy" trong khi không sửa gì. | QR-29 | thấp | `evidence/m1-trial/cb1-detail-do1.png` | mở |
| BH-24 | Ô "Đơn vị lưu giữ" khi sửa hoặc nhập | Liệt kê cả tổ ngoài phạm vi ghi; chọn rồi lưu mới bị từ chối (lời từ chối rõ ràng). | QR-20 | thấp | `evidence/m1-trial/cb1-unit-outside-scope.png` | mở |
| BH-25 | Lãnh đạo mở địa chỉ `…/edit` | Thấy form sửa được và nút "Lưu"; lưu mới bị từ chối. Chỉ tới được bằng địa chỉ. | QR-27 | thấp | `evidence/m1-trial/ld-edit-save.png` | mở |
| BH-26 | Người không có quyền mở địa chỉ Sổ đình chỉ | Thấy tiêu đề "Sổ đình chỉ" và trang trống, không có lời từ chối như Sổ TĐC. | QR-27, QR-26 | thấp | `evidence/m1-trial/kq-dc-list.png` | mở |
| BH-27 | Phục hồi qua "Chuyển trạng thái" | Lưu xong không có chữ nào báo thành công. | QR-01 | thấp | `evidence/m1-trial/cb1-oldpath-restore-result.png` | mở |
| BH-28 | Hai người cùng tạm đình chỉ một Vụ việc | Người sau được báo "Tải lại rồi thực hiện lại" nhưng hộp thoại không có nút tải lại (hộp Phục hồi thì có). | QR-05 | thấp | `evidence/m1-trial/cb1-suspend-stale.png` | mở |
| BH-29 | Danh sách Vụ việc, Ctrl+K | Không đưa con trỏ vào ô tìm. Ở Sổ TĐC thì Ctrl+K chạy đúng. | Phím tắt không nhất quán | thấp | `evidence/m1-trial/cb1-ctrlk-vuviec.png` | mở |
| BH-30 | Chi tiết bản ghi | Không hiện thời hiệu hay mức cảnh báo, dù danh sách có. (Ô trên form xếp ở mốc 2.) | QR-06 | thấp | `evidence/m1-trial/cb1-detail-do1-full.png` | mở |

## Hai điểm biết trước

- Ctrl+K: trên Sổ TĐC đưa đúng con trỏ vào ô tìm; trên Danh sách Vụ việc thì không (BH-29).
- Cột "Thời hiệu": rộng 192 px; các nhãn gặp trong dữ liệu mẫu ("Đỏ · còn 1 tháng 9 ngày", "Đã hết 8320 ngày", "Chưa đủ dữ liệu", "Không áp dụng", "Tạm tính") đều nằm gọn, không tràn.

## Đã thử và chạy đúng

- Bấm đúp "Lưu", "Xác nhận phục hồi", "Vẫn lưu", "Xoá bản ghi" và bấm F2 hai lần chỉ gửi một lệnh.
- Mất mạng khi lưu: báo lỗi, giữ dữ liệu, lưu lại được.
- Hai người cùng sửa hoặc cùng phục hồi: người sau được báo, không ghi đè.
- Ngày quyết định ở tương lai, trước ngày tiếp nhận, ngày phục hồi trước ngày tạm đình chỉ: bị chặn cạnh ô.
- Trùng quyết định: được hỏi mở bản ghi cũ hay vẫn lưu.
- Tìm không dấu, gõ một phần; giữ trang và sắp xếp khi quay lại hoặc tải lại.
- Trạng thái đang tải, lỗi tải, không có kết quả, bản ghi không tồn tại hoặc ngoài phạm vi: mỗi trường hợp có lời riêng.
