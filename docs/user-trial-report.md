# Dùng thử như người dùng thật: Sổ tạm đình chỉ / Sổ đình chỉ, mốc 1

**Môi trường:** máy tại chỗ, CSDL `pc02_uat_so_tdc_trial` (dữ liệu mẫu của `tools/uat-so-tdc`), máy chủ cổng 3961, web cổng 5211, đồng hồ máy chủ và trình duyệt đặt ngày 11/12/2026, Chromium 1366x768.

**Vai đã đăng nhập:** cb1, cb2, tt1, ld, qt, kq, ht. Phân quyền theo tổ ở chế độ ENFORCE, dựng bằng bộ kiểm của mốc 1.

**Không kiểm (thuộc mốc sau):** tạm đình chỉ từ Vụ án, gắn và gộp hồ sơ, nhập và xuất Excel, rà soát, chuông, thẻ thống kê, tab Bị can, tab Lịch sử.

## Phát hiện

| Mã | Màn hình hoặc hành trình | Điều người dùng gặp | Quy tắc bị trái hoặc lý do vô lý | Mức | Ảnh chụp | Trạng thái |
| --- | --- | --- | --- | --- | --- | --- |
| BH-1 | Form Vụ việc, nút "Tạm đình chỉ" | Đang gõ dở trên form (ô "Số phiếu chuyển" có chữ), bấm "Tạm đình chỉ", lưu hộp thoại, bấm Đóng: form tự nạp lại, chữ vừa gõ mất. Không hỏi, không báo. | QR-11, QR-15: mất dữ liệu đã nhập | cao | `evidence/m1-trial/cb1-dirty-before-suspend.png`, `cb1-dirty-after-suspend.png` | ĐÃ SỬA. Form có chữ chưa lưu thì hộp thoại không mở, form bảo lưu trước; "Lưu rồi tạm đình chỉ" lưu đúng chữ vừa gõ. Sau khi tạm đình chỉ, chữ đang gõ ở ô bàn giao, loại tài liệu đã chọn, báo cáo ở "Kết quả xử lý" và ô điều chỉnh hạn đang mở ở "Phân công xử lý" đều còn. `evidence/m1-trial/v-bh1-save-first.png`, `evidence/m1-trial/v-bh1-after-save-then-suspend.png`, `evidence/m1-trial/v-task2-after-suspend-info.png`, `evidence/m1-trial/v-task2-after-suspend-results.png`, `evidence/m1-trial/v-task2-after-suspend-assignment.png` |
| BH-2 | Form bản ghi sổ và bộ lọc, ô "Cán bộ quản lý" (cb1, cb2, tt1, ld, ht) | Ô báo "Không tải được danh sách để chọn", mở ra "Chưa có dữ liệu để chọn" (đường `/admin/users` trả 403; chỉ qt chọn được). Bản ghi nhập tay lưu ra không có cán bộ quản lý, nên chính người vừa nhập cũng không xoá được bản ghi nhập nhầm của mình. | QR-20, QR-09; SPEC mục 2 (cán bộ xoá được bản ghi mình quản lý); "tạo thì phải xoá được". Vai thử theo bộ kiểm không có quyền đọc người dùng | cao | `evidence/m1-trial/cb1-new-officer-picker.png`, `cb1-delete-own-record.png` | ĐÃ SỬA. cb1, cb2, tt1, ht, qt chọn được cán bộ; bản ghi nhập tay mặc định là người đang đăng nhập và cb1 xoá được bản ghi vừa nhập nhầm. `evidence/m1-trial/v-bh2-officer-picker.png`, `evidence/m1-trial/v-bh2-manual-entry-view.png`, `evidence/m1-trial/v-bh2-delete-dialog.png` |
| BH-3 | Chi tiết bản ghi đã phục hồi | Vừa nhập số QĐ, ngày, căn cứ, kết quả phục hồi nhưng mở bản ghi không thấy ô nào trong số đó, cũng không thấy chữ "Đã phục hồi". Ở chế độ xem, dấu hiệu duy nhất là mất nút "Phục hồi". Danh sách chỉ có cột Trạng thái, không có QĐ phục hồi. | QR-02, QR-32: sổ không cho tra lại việc đã ghi | cao | `evidence/m1-trial/cb1-restored-detail.png` | ĐÃ SỬA. Tạm đình chỉ, mở bản ghi, phục hồi: màn bản ghi hiện khối "Phục hồi" (số, ngày, căn cứ, kết quả), còn sau khi tải lại trang. Danh sách vẫn không có cột QĐ phục hồi (không thuộc yêu cầu đợt sửa). `evidence/m1-trial/v-bh3-restore-done.png`, `evidence/m1-trial/v-bh3-restored-detail-full.png`, `evidence/m1-trial/v-bh3-old-path-restoration.png` |
| BH-4 | Hộp "Đã tạm đình chỉ, mã sổ …" | Bấm "Mở bản ghi TDC-…": trang đổi sang bản ghi nhưng hộp thoại vẫn che phía trên, phải bấm Đóng. Người dùng tưởng liên kết không chạy. | QR-13, QR-17 | vừa | `evidence/m1-trial/cb1-new-entry-detail.png` | ĐÃ SỬA, cả khi mở hộp thoại từ form và từ dòng danh sách Vụ việc. `evidence/m1-trial/v-bh4-open-entry.png`, `evidence/m1-trial/v-bh4-from-list-row.png` |
| BH-5 | Sau phục hồi, bấm "Mở hồ sơ VV-XM-1" | Tới trang xem ghi "Vụ việc này nằm ngoài phạm vi ghi của bạn… hãy nhờ tổ đang thụ lý", trong khi chính cb1 là điều tra viên và bấm "Chỉnh sửa" thì sửa được. Trang xem của VV-PC-1 cũng ghi vậy (có thể là lỗi có từ trước). | QR-05: thông báo sai, xui người dùng đi nhờ người khác | vừa | `evidence/m1-trial/cb1-after-open-incident.png` | ĐÃ SỬA. cb1 không còn thấy câu "ngoài phạm vi ghi" ở VV-XM-1, VV-PC-1, VV-DO-1 và sau khi phục hồi; lãnh đạo (chỉ xem) vẫn thấy đúng. `evidence/m1-trial/v-bh5-view-own.png`, `evidence/m1-trial/v-bh5-view-leader.png`, `evidence/m1-trial/v-bh5-after-restore-open-record.png` |
| BH-6 | Chi tiết bản ghi sổ đã gắn hồ sơ | Không có mã, tên hay liên kết tới Vụ việc gốc. Đang đọc bản ghi thì không biết là hồ sơ nào và không mở được. | QR-12, QR-14; hành trình J-01, J-04 | vừa | `evidence/m1-trial/cb1-detail-do1-full.png` | ĐÃ SỬA. Có mã, tên, liên kết mở đúng Vụ việc; hồ sơ hạn chế (VA-HC) chỉ tt1 và quản trị thấy dòng này, cb1 và ld không. `evidence/m1-trial/v-bh6-source-record.png` |
| BH-7 | Chi tiết bản ghi mình không xoá được (TDC-1999-00001, bản ghi vừa nhập tay) | Vẫn có nút "Xoá" (F3 cũng mở), trong khi danh sách ẩn biểu tượng xoá. Bấm thì hộp thoại báo "Không tìm thấy bản ghi, hoặc bạn không có quyền xem" ngay trên bản ghi đang xem, vẫn kèm nút "Xoá bản ghi". | QR-27, QR-05 | vừa | `evidence/m1-trial/cb1-f3-undeletable.png` | ĐÃ SỬA. TDC-1999-00001 không còn nút "Xoá", F3 không mở gì. `evidence/m1-trial/v-bh7-undeletable.png` |
| BH-8 | Chi tiết bản ghi đã hết thời hiệu (TDC-2026-00006) | Danh sách ẩn nút phục hồi nhưng trang chi tiết vẫn có. Nhập đủ số QĐ, ngày, căn cứ rồi mới bị từ chối, kèm lời bảo "người có quyền sửa thời hiệu cần sửa ngày hết thời hiệu", việc chưa có chỗ nào làm được. | QR-27, QR-17; SPEC L5: nút được thay bằng lời giải thích | vừa | `evidence/m1-trial/cb1-expired-restore-result.png` | ĐÃ SỬA theo SPEC L5: TDC-2026-00006 hiện lời giải thích thay nút. Lưu ý: chưa có màn sửa thời hiệu nên lời ấy chưa làm theo được (mốc sau). `evidence/m1-trial/v-bh8-expired.png` |
| BH-9 | Phục hồi bản ghi lệch với hồ sơ gốc (VV-R-LECH) | Hộp thoại nói hồ sơ "sẽ trở về Đang xác minh", cho nhập hết, rồi báo "Trạng thái hiện tại của hồ sơ không cho phép thao tác này": không nói trạng thái nào, không nói làm gì tiếp. Trên bản ghi không có dấu hiệu lệch. | QR-05; SPEC L5: nêu trạng thái hiện tại và mời quản trị xử lý | vừa | `evidence/m1-trial/cb1-diverged-restore-result.png` | ĐÃ SỬA. Nêu trạng thái hiện tại và mời quản trị, cả trên màn bản ghi lẫn khi hồ sơ đổi giữa lúc hộp đang mở. Lưu ý: thao tác "Đóng do đối soát" được nhắc tên nhưng chưa có (Task 91, 92). `evidence/m1-trial/v-bh9-diverged-view.png`, `evidence/m1-trial/v-bh9-diverged-race.png` |
| BH-10 | Danh sách Vụ việc, "Chuyển trạng thái" trên hồ sơ đang tạm đình chỉ | Đường phục hồi thứ hai: không bắt "Căn cứ" như hộp "Phục hồi" của sổ, không có kết quả phục hồi; chọn "Phục hồi nguồn tin" nhưng hồ sơ lại thành "Đang xác minh". Không có lời giải thích. | QR-29, QR-21: hai đường cho một việc, luật khác nhau | vừa | `evidence/m1-trial/cb1-oldpath-restore-disabled.png`, `cb1-oldpath-restore-result.png` | ĐÃ SỬA theo yêu cầu đợt này (hộp nói rõ đây là phục hồi và về trạng thái nào; VV-DO-2 về đúng "Đã phân công"). Đường cũ vẫn không bắt "Căn cứ" (BR-31), bản ghi hiện "—". Sinh ra BH-32. `evidence/m1-trial/v-bh10-bh11-restore-by-transition.png` |
| BH-11 | Hộp "Chuyển trạng thái Vụ việc" | Khi còn thiếu số và ngày QĐ, nút "Xác nhận" bị khoá nhưng vẫn xanh đậm như bấm được; bấm không có gì xảy ra, không báo thiếu gì. | QR-17, QR-18 | vừa | `evidence/m1-trial/cb1-oldpath-restore-disabled.png` | ĐÃ SỬA. Nút khoá mờ, con trỏ cấm, có dòng "Còn thiếu: …". `evidence/m1-trial/v-bh10-bh11-restore-by-transition.png` |
| BH-12 | Hộp "Tạm đình chỉ Vụ việc" | Bấm Esc là hộp đóng ngay, mọi ô đã nhập mất, mở lại thì trống. | QR-11 | vừa | `evidence/m1-trial/cb1-suspend-after-escape.png` | ĐÃ SỬA ở hộp Tạm đình chỉ: Esc, bấm ra ngoài, "Huỷ", dấu X đều hỏi. Hộp Phục hồi còn lỗi cùng loại (BH-31). |
| BH-13 | Form bản ghi sổ đang nhập dở | Bấm mục menu bên trái hoặc tải lại trang là mất hết, không hỏi; trong khi nút mũi tên và "Hủy" thì có hỏi. (Kịch bản SDC-08-16 xếp ở mốc 5.) | QR-15; J-01 "lưu dở" | vừa | `evidence/m1-trial/cb1-leave-dirty-form.png` | CHƯA SỬA (Task 60). Bấm "Danh sách vụ án" khi đang nhập: rời trang, không hỏi. |
| BH-14 | Hết phiên giữa chừng khi sửa bản ghi | Bấm F2 thì bị đưa về đăng nhập; đăng nhập xong tới Bảng điều khiển, không về bản ghi, chữ đã gõ mất. (SDC-08-17 xếp ở mốc 5.) | QR-28 | vừa | `evidence/m1-trial/cb2-session-expired.png` | CHƯA SỬA (Task 60). F2 khi hết phiên đưa về đăng nhập (không thử lại bước đăng nhập lại). |
| BH-15 | Danh sách Sổ TĐC | Bảng rộng 3248 px trong khung 1104 px; chỉ cột "Thao tác" được ghim, cột "Mã" không. Cuộn sang xem Thời hiệu, Trạng thái thì không biết đang đọc dòng nào. | QR-31 | vừa | `evidence/m1-trial/cb1-tdc-list-scroll2.png` | ĐÃ SỬA. Cột "Mã" đứng yên khi cuộn ngang hết cỡ; bấm chuột, kéo chọn chữ, đổi thẻ trình duyệt và lấy lại tiêu điểm không làm bảng nhảy. `evidence/m1-trial/v-bh15-bh16-list-scrolled.png`, `evidence/m1-trial/v-bh15-after-clicks.png` |
| BH-16 | Danh sách Sổ TĐC | Cuộn xuống thì tiêu đề cột trôi mất. Khung bảng cao 2027 px nên thanh cuộn ngang nằm tận cuối trang. | QR-25 | vừa | `evidence/m1-trial/cb1-tdc-list-vscroll.png` | ĐÃ SỬA. Tiêu đề cột đứng yên; thanh cuộn ngang phía trên bảng thấy ngay khi mở trang (y=353 ở 1366x768 và 1366x657). `evidence/m1-trial/v-bh16-list-load-h768.png` |
| BH-17 | Danh sách, nút mật độ "Gọn" | Chú thích "Mỗi ô một dòng" nhưng dòng thường vẫn cao 98 px như chế độ "Đọc"; mã và căn cứ vẫn xuống dòng. Chỉ dòng có nội dung dài mới thấp đi. | QR-17 | vừa | `evidence/m1-trial/cb1-list-compact.png` | ĐÃ SỬA. "Gọn": mọi dòng cao 58 px ở cả hai thẻ (chế độ "Đọc" 98 px). `evidence/m1-trial/v-bh17-compact-h768.png`, `evidence/m1-trial/v-bh17-compact-case-tab.png` |
| BH-18 | Menu "Sổ đình chỉ" | Trang trắng chỉ có tiêu đề, không nói chưa làm. Bản ghi đình chỉ đang có không mở được bằng cách bấm. (Đã biết: làm ở Task 84.) | QR-17, QR-26, QR-12 | vừa | `evidence/m1-trial/cb1-dc-list.png` | CHƯA SỬA (Task 84). Vẫn chỉ có tiêu đề. `evidence/m1-trial/v-bh18-dc-list.png` |
| BH-19 | Bộ lọc "Đơn vị lưu giữ", vai lãnh đạo (xem toàn bộ) | Danh sách tổ rỗng, ghi "Chưa có dữ liệu để chọn" và không báo lỗi (đường `/teams/options` trả 403). | QR-26, QR-20 | vừa | `evidence/m1-trial/ld-filter-unit.png` | ĐÃ SỬA. Lãnh đạo thấy 5 tổ và 11 cán bộ trong bộ lọc. `evidence/m1-trial/v-bh19-ld-filter-don-vi.png`, `evidence/m1-trial/v-bh19-ld-filter-can-bo.png` |
| BH-20 | Danh sách, cột "Mã" | Mã bị bẻ hai dòng "TDC-2026-" / "00001". | QR-31 | thấp | `evidence/m1-trial/cb1-tdc-list.png` | ĐÃ SỬA. Mã nằm trên một dòng ở cả ba mật độ. `evidence/m1-trial/v-bh17-compact-h768.png` |
| BH-21 | Menu trái | Sang trang 2 hoặc thẻ "Vụ án" thì mục "Sổ tạm đình chỉ" không còn được tô. | Người dùng mất dấu đang ở đâu | thấp | `evidence/m1-trial/cb1-back-page2.png` | CHƯA SỬA (để mở). Trang 2 và thẻ "Vụ án" không tô mục menu. |
| BH-22 | Nút quay lại trên bản ghi mở từ Danh sách Vụ việc | Đưa về danh sách sổ, không về danh sách Vụ việc đang làm. | QR-15 | thấp | `evidence/m1-trial/cb1-back-from-entry.png` | CHƯA SỬA (để mở). Nút quay lại đưa về danh sách sổ. |
| BH-23 | Chi tiết bản ghi (chế độ xem) | Có nút "Hủy" trong khi không sửa gì. | QR-29 | thấp | `evidence/m1-trial/cb1-detail-do1.png` | ĐÃ SỬA. Chế độ xem không còn "Hủy". `evidence/m1-trial/v-bh6-source-record.png` |
| BH-24 | Ô "Đơn vị lưu giữ" khi sửa hoặc nhập | Liệt kê cả tổ ngoài phạm vi ghi; chọn rồi lưu mới bị từ chối (lời từ chối rõ ràng). | QR-20 | thấp | `evidence/m1-trial/cb1-unit-outside-scope.png` | ĐÃ SỬA. Ô chỉ đưa tổ trong phạm vi ghi (cb1: Tổ 1 và Nhóm 1) khi nhập lẫn khi sửa. `evidence/m1-trial/v-bh24-unit-picker.png`, `evidence/m1-trial/v-bh24-edit-unit-picker.png` |
| BH-25 | Lãnh đạo mở địa chỉ `…/edit` | Thấy form sửa được và nút "Lưu"; lưu mới bị từ chối. Chỉ tới được bằng địa chỉ. | QR-27 | thấp | `evidence/m1-trial/ld-edit-save.png` | ĐÃ SỬA. Lãnh đạo mở `…/edit` thấy chế độ xem kèm lời giải thích, không có "Lưu"; không có "Sửa", F2 không làm gì. `evidence/m1-trial/v-bh25-ld-edit.png` |
| BH-26 | Người không có quyền mở địa chỉ Sổ đình chỉ | Thấy tiêu đề "Sổ đình chỉ" và trang trống, không có lời từ chối như Sổ TĐC. | QR-27, QR-26 | thấp | `evidence/m1-trial/kq-dc-list.png` | CHƯA SỬA (Task 84). |
| BH-27 | Phục hồi qua "Chuyển trạng thái" | Lưu xong không có chữ nào báo thành công. | QR-01 | thấp | `evidence/m1-trial/cb1-oldpath-restore-result.png` | CHƯA SỬA (để mở). Không có chữ báo thành công. `evidence/m1-trial/v-bh27-after-transition.png` |
| BH-28 | Hai người cùng tạm đình chỉ một Vụ việc | Người sau được báo "Tải lại rồi thực hiện lại" nhưng hộp thoại không có nút tải lại (hộp Phục hồi thì có). | QR-05 | thấp | `evidence/m1-trial/cb1-suspend-stale.png` | ĐÃ SỬA. Có nút "Tải lại"; bấm xong chữ đã nhập còn, lưu được. `evidence/m1-trial/v-bh28-stale-reload.png`, `evidence/m1-trial/v-bh28-after-reload.png` |
| BH-29 | Danh sách Vụ việc, Ctrl+K | Không đưa con trỏ vào ô tìm. Ở Sổ TĐC thì Ctrl+K chạy đúng. | Phím tắt không nhất quán | thấp | `evidence/m1-trial/cb1-ctrlk-vuviec.png` | CHƯA SỬA (để mở). Ctrl+K vẫn không đưa con trỏ đi đâu. |
| BH-30 | Chi tiết bản ghi | Không hiện thời hiệu hay mức cảnh báo, dù danh sách có. (Ô trên form xếp ở mốc 2.) | QR-06 | thấp | `evidence/m1-trial/cb1-detail-do1-full.png` | CHƯA SỬA (Task 56). |
| BH-31 | Hộp "Phục hồi" (mở từ màn bản ghi) | Đã gõ số QĐ và căn cứ, bấm Esc, dấu X hoặc "Huỷ": hộp đóng ngay, không hỏi; mở lại thì trống. Hộp "Tạm đình chỉ" thì hỏi (BH-12). Bấm ra ngoài không đóng hộp. | QR-11; hai hộp cùng loại cư xử khác nhau | vừa | `evidence/m1-trial/v-new-restore-esc-lost.png` | ĐÃ SỬA. Esc, dấu X, "Huỷ" hỏi trước khi bỏ nội dung đã nhập, cùng câu hỏi với hộp Tạm đình chỉ; mở từ màn bản ghi và từ danh sách sổ đều vậy. Chưa gõ gì hoặc đã phục hồi xong thì đóng ngay. Ca kiểm tự động, chưa bấm thử lại trên bản chạy. |
| BH-32 | Hộp "Chuyển trạng thái Vụ việc", chọn "Phục hồi nguồn tin" | Hộp cao 736 px, không cuộn được. Ở 1366x657 (laptop 1366x768 trừ thanh trình duyệt) tiêu đề và dấu X nằm ngoài màn hình (đỉnh -39 px), đáy nút "Xác nhận" bị cắt (672 > 657). Ở 1366x600 hai nút nằm ở 598–644 px, không bấm chuột tới được. Do đợt sửa BH-10, BH-11 thêm đoạn giải thích và dòng "Còn thiếu" vào một hộp vốn không có cuộn. | QR-25; nội dung không cuộn tới được | vừa | `evidence/m1-trial/v-bh11-transition-h657.png`, `evidence/m1-trial/v-bh11-transition-h600.png` | ĐÃ SỬA. Phần giữa hộp cuộn, tiêu đề, dấu X, dòng "Còn thiếu" và hai nút đứng yên; hộp cao tối đa 90% màn hình. Đo lại bằng Edge không đầu trên khung dựng riêng (HTML của hộp + CSS đã build), cao 657, 600, 360: tiêu đề và nút đều trong màn hình; chưa đo lại trên bản chạy. |
| BH-33 | Danh sách Vụ việc khi tháng hiện tại không có hồ sơ | Ghi "Chưa có vụ việc nào. Tạo vụ việc đầu tiên…" trong khi cb1 có 44 Vụ việc nhận từ các tháng trước. Người dùng tưởng mất dữ liệu. Không thuộc mã của sổ (gặp khi đi tới Vụ việc cần thử). | QR-26: rỗng do kỳ thống kê không phân biệt được với chưa có dữ liệu | thấp | `evidence/m1-trial/v-new-incident-list-empty-period.png` | mở (ngoài đợt sửa) |
| BH-34 | Thẻ "Phân công xử lý" của Vụ việc, ô điều chỉnh hạn | Gõ ngày và lý do, sang thẻ khác rồi quay lại: ô đóng, chữ mất. Thẻ "Kết quả xử lý" thì giữ được. Không do tạm đình chỉ (đứng nguyên ở thẻ thì còn). Thuộc phân hệ quy trình xử lý. | QR-11 | thấp | `evidence/m1-trial/v-task2-assignment-typed.png` | mở (ngoài đợt sửa) |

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

## Kiểm lại sau đợt sửa (14/12/2026, mã 61659503)

**Môi trường:** CSDL `pc02_uat_m1verify` (dữ liệu mẫu `tools/uat-so-tdc`), máy chủ cổng 3973, web cổng 5233, đồng hồ 11/12/2026, Chromium 1366x768, phân quyền ENFORCE. Vai: cb1, cb2, tt1, ht, ld, qt, kq, cbn. Riêng phần thử chữ đang gõ còn hay mất: qt được thêm vào Tổ 1, VV-XM-1 đặt đã nhận, bật bàn giao và quy trình xử lý trên CSDL thử. Ảnh mới có tiền tố `v-` (không đưa vào git).

**Kết quả:** trong 30 phát hiện cũ, 21 đã sửa (BH-1..12, 15..17, 19, 20, 23..25, 28), 9 còn nguyên (vừa: BH-13, 14, 18; thấp: BH-21, 22, 26, 27, 29, 30), đều là mục đã hoãn hoặc để mở. Mới: 4 (vừa: BH-31, BH-32; thấp: BH-33, BH-34). Không có mục mức cao còn mở.

## Soát giao diện lúc chạy (ui-runtime-audit)

**Đo trên:** danh sách sổ, bản ghi sổ (xem, nhập, sửa), hộp Tạm đình chỉ, hộp Phục hồi, form Vụ việc; khung 1366 x 900, 768, 657, 640, 600, 360 (không phải pha nào cũng đo đủ các cỡ); chỉ tiếng Việt.

| Pha | Kết quả |
| --- | --- |
| 1. Cuộn tới được | Năm màn và hai hộp thoại được giao đều tới được đầu và cuối ở cao 900, 640, 360. Hộp "Chuyển trạng thái" (mở từ danh sách Vụ việc) không đạt: BH-32. |
| 2. Ba ngôn ngữ | Không đo được: các màn này chỉ có tiếng Việt. |
| 3. Bấm tới được | Trang chủ, menu, Sổ tạm đình chỉ, Tạo mới, dòng xem, "Sửa", "Phục hồi", liên kết hồ sơ gốc, dòng danh sách Vụ việc tới hộp Tạm đình chỉ: đều tới được. "Sổ đình chỉ" là trang trống (BH-18). |
| 4. Nút có làm gì | "Tải lại", "Cột", "Bộ lọc", đổi thẻ, "Sau", "Tạo mới", "Hủy", "Sửa", "Phục hồi", "Thử lại" trong hộp Tạm đình chỉ, nút của hai hộp thoại: đều có tác dụng. Không thấy báo thành công giả. |
| 5. Trạng thái rỗng và lỗi | Danh sách (không có kết quả, tải lỗi), bản ghi (tải lỗi, không tồn tại, không có quyền), ô chọn của form, hai hộp thoại (tải Vụ việc lỗi, tải danh sách chọn lỗi): mỗi trường hợp có lời riêng. Ngoài phạm vi sổ: BH-33. |
| 6. So sánh bằng chữ hiển thị | Tìm trong mã của ba thư mục màn hình: không có phép so sánh nào với chữ tiếng Việt. |

**Không đo được:** pha 2; thanh cuộn trên Safari và Firefox; thiết bị cảm ứng; lấy lại tiêu điểm cửa sổ thật (trình duyệt không đầu, đã giả lập bằng sự kiện focusout/focusin và đổi thẻ).

## Lượt dùng thử cuối, toàn hệ thống (15/12/2026)

**Môi trường:** CSDL `pc02_uat_so_tdc_trial` (bộ mẫu 7.3 cộng tập có tên, 420 + 180 + 60 bản ghi), máy chủ tại máy, đồng hồ cố định 11/12/2026, Chromium 1366x768, phân quyền ENFORCE, tổ 1 và tổ 2 nhận mẫu quyền của sổ. Hai người dùng thử mù (không đọc mã, tiêu chí, kịch bản): A làm J-01, J-02, J-03 bằng cb1, tt1, cb2; B làm J-04, J-05, J-06 bằng qt, ld, kq, ht, tt2. Ảnh ở `C:\PC02\Refs\uat-so-tdc\trial-final-a\` và `trial-final-b\shots\`.

**Hành trình làm trọn:** J-01 đến J-06, trừ: luồng trình, duyệt, thực thi hành động pháp lý của J-05 (môi trường chưa có phiên bản quy tắc đã công bố; phần đó đã được các kịch bản UAT SDC-03, 04, 12 chạy), và bước chạy thử công cụ nạp của J-06 (không có màn trình duyệt, chạy bằng dòng lệnh ở SDC-10). Môi trường dùng thử lúc đầu thiếu mẫu quyền của sổ cho tổ: lỗi dựng môi trường của người chạy, không phải của phần mềm; các phát hiện về menu mất đã bỏ.

**Kết quả:** 51 phát hiện. Cao 5, vừa 20, thấp 26. Sửa hết mục cao và vừa thuộc phạm vi đợt này; mục nằm ngoài (có sẵn trên `main`) ghi ở QĐ-18.

| Mã | Màn hình hoặc hành trình | Điều người dùng gặp | Quy tắc bị trái | Mức | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| BH-35 | Đình chỉ Vụ án, hộp thoại | Ngày quyết định đình chỉ trước ngày tạm đình chỉ vẫn được nhận | QR-19 | cao | đã sửa |
| BH-36 | Chi tiết Vụ án | "Bị can 0 người" trong khi tab có 2; tổ viên thấy "Chưa có bị can" mà hộp Tạm đình chỉ liệt kê đủ họ tên. Đường `/cases/:id/subjects` đưa họ tên, CCCD, địa chỉ cho người không có quyền xem bị can (có từ #430, trên `main`) | QR-06, QR-26, bảo mật | cao | đã sửa (cả máy chủ) |
| BH-37 | Phân quyền theo tổ | Gán mẫu "Sổ: cán bộ" làm mẫu của tổ thì cả tổ mất quyền Vụ án, Vụ việc, Đơn thư mà không được báo trước | QR-21 | cao | đã sửa: hộp xác nhận nêu quyền sẽ mất (QĐ-16) |
| BH-38 | Nhập Excel, "Cập nhật" dòng trùng | Ghi đè ngày xảy ra (nên cả hạn pháp lý) mà xem trước không nói ô nào đổi | QR-21, QR-04 | cao | đã sửa: xem trước nêu từng ô cũ → mới |
| BH-39 | Chuông sau nhập Excel và nhiều lệnh khác | Hàng trăm bản ghi đã hết thời hiệu mà không ai nhận chuông | AC-104, L9 | cao | đã sửa: mọi lệnh làm đổi thời hiệu gọi bộ phát chuông |
| BH-40 | Hộp Chuyển trạng thái | Lỗi ngày hiện "Request failed with status code 400" | QR-05 | vừa | đã sửa |
| BH-41 | Hộp Tạm đình chỉ, nhiều hộp khác | Lời từ chối nằm ngoài vùng cuộn, tưởng nút không chạy | QR-01 | vừa | đã sửa (13 hộp) |
| BH-42 | Hộp thoại của sổ | Back để hộp nổi trên trang khác; tải lại mất chữ không hỏi | QR-15, QR-13 | vừa | đã sửa |
| BH-43 | Form bản ghi sổ | Ghi rà soát khi đang sửa dở làm mất chữ đã gõ | QR-11, QR-15 | vừa | đã sửa |
| BH-44 | Trang Vụ án đã hết thời hiệu | Còn nút Phục hồi, điền ba ô mới bị từ chối | QR-17, QR-27 | vừa | đã sửa |
| BH-45 | Sổ ĐC, Phục hồi | Lỗi ngày nói "ngày quyết định tạm đình chỉ" trong khi là ngày đình chỉ | QR-05 | vừa | đã sửa |
| BH-46 | Hộp Đình chỉ Vụ án | Không có ô căn cứ, bản ghi sinh ra có căn cứ trống | L2 | vừa | đã sửa |
| BH-47 | Xuất "Theo mẫu sổ" | Tiêu đề "CÒN THỜI HIỆU" có dòng đã hết; mất ngày tiếp nhận | QR-06 | vừa | đã sửa |
| BH-48 | Nhập Excel, cột "Ngày tiếp nhận / Ngày xảy ra" | Không có cách ghi hai ngày | QR-05 | vừa | đã sửa (quy ước mới, cần chủ dự án xác nhận) |
| BH-49 | Tìm "Tất cả các cột" | Không ra theo mã hồ sơ gốc | QR-23 | vừa | đã sửa |
| BH-50 | Tệp xuất đầy đủ | Mã trạng thái thô | QR-32 | vừa | đã sửa |
| BH-51 | Xem trước nhập Excel | Nút khoá vẫn xanh, lý do ở cuối 300 dòng; "Tạo mới tất cả" không làm gì | QR-01, QR-17 | vừa | đã sửa |
| BH-52 | Rà soát hàng loạt | Chỉ chọn được 20 dòng của trang; 307 dòng phải lặp 16 lần | QR-25 | vừa | đã sửa: "Chọn cả N bản ghi khớp" |
| BH-53 | Tiêu đề đầu trang sổ ở 1366 px | Bị cắt "Sổ tạm …" | QR-31 | vừa | đã sửa (cả component dùng chung) |
| BH-54 | Chuyển trạng thái → Phục hồi | Không có lời báo thành công | QR-01 | vừa | đã sửa. Việc phục hồi bằng đường này không cần quyền của sổ là thiết kế đã chốt (BR-31, AC-R03) |
| BH-55 | Tab "Vụ việc TĐC" | Lời "mở bản ghi trong sổ" nhưng người không có quyền sổ không có đường | QR-21 | vừa | đã sửa |
| BH-56 | Nhập tay | Lỗi từng nhóm (lưu ba lần); dòng vừa lưu ngoài tầm nhìn; rà soát hàng loạt đẩy ô cần điền xuống | QR-18, QR-02 | thấp | đã sửa |
| BH-57 | Tiêu đề phụ Sổ tạm đình chỉ | Ghi nhầm có đình chỉ | QR-17 | thấp | đã sửa |
| BH-58 | Hộp Phục hồi Vụ án | Nói cả hai trường hợp thay vì trường hợp này | QR-21 | thấp | đã sửa |
| BH-59 | Xem trước nhập Excel | Đóng bằng X mất tệp không hỏi; hai câu lỗi khác chữ; dòng hết thời hiệu từ 2021 vẫn "Hợp lệ" | QR-15, QR-29 | thấp | đã sửa |
| BH-60 | Danh sách Vụ việc, Vụ án, bảng điều khiển | Trống "Chưa có vụ việc nào" khi mặc định lọc theo tháng; số bảng điều khiển khác danh sách | QR-26, QR-06 | vừa | mở, QĐ-18 (có sẵn trên `main`, ngoài phạm vi sổ) |
| BH-61 | Trang Vụ án | Trạng thái hiện mã `DANG_DIEU_TRA`; điều tra viên đảo họ tên; giờ máy chủ thô | QR-32, QR-30 | vừa | mở, QĐ-18 |
| BH-62 | Danh mục "Tình trạng hồ sơ" | Thêm mã quá 10 ký tự báo tiếng Anh; mã sẵn có dài 14 ký tự | QR-05 | vừa | mở, QĐ-18 |
| BH-63 | Phân quyền, Cấu hình | "Tạo 3 mẫu khởi đầu" tạo 10; chữ "NgườI dùng"; lời từ chối tiếng Anh ở màn người không có quyền | QR-17, QR-29 | thấp | mở, QĐ-18 |
| BH-64 | Hộp Tạm đình chỉ, Xem Vụ việc, Nhập tay | Esc ở chế độ xem hỏi "dữ liệu chưa lưu"; Back sau lưu hiện form trống; mở địa chỉ không có ra trang đăng nhập; thẻ mới phải đăng nhập lại | QR-13, QR-24 | thấp | mở, QĐ-18 |
| BH-65 | Chi tiết Vụ việc sau phục hồi | Nhãn "Tạm đình chỉ" cạnh "Đã phân công" dễ đọc nhầm | QR-21 | thấp | mở |

Ghi chú trạng thái: mục "đã sửa" được kiểm lại bằng ca kiểm tự động (mỗi ca thấy đỏ trước) và bằng lượt chạy UAT màn hình cuối; mục "mở" là điểm thấp hoặc điểm nằm ngoài phạm vi sổ.

## Soát giao diện lúc chạy, bản cuối (15/12/2026)

**Đo trên:** 43 màn (29 trang, 14 hộp thoại) × 3 khung (1366x768, 1366x657, 360x740) = 129 lượt, Chromium, máy chủ thử tại máy. Pha 1 (cuộn tới được), 3 (bấm tới được), 4 (nút có làm gì), 5 (trạng thái rỗng và lỗi): đo được. Pha 2 (ba ngôn ngữ): các màn này chỉ có tiếng Việt. Pha 6: bỏ qua theo yêu cầu.

| Mã | Màn hình | Điều đo được | Quy tắc | Mức | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| BH-66 | Thanh hàng loạt của Sổ tạm đình chỉ ở 360 px | Bốn nút trải x=16..855, hai nút (Lưu trữ, Xoá) ngoài khung và không cuộn tới được | QR-31 | vừa | đã sửa: nút xuống dòng, ở 360 `scrollWidth` = 360, năm nút trong x=16..321 |
| BH-67 | Thanh hàng loạt ở cả 3 khung | Nút "Xoá các dòng đã chọn" đè lên nút "Sau" của phân trang | QR-25 | vừa | đã sửa: thanh chừa chỗ, "Sau" bấm được |
| BH-68 | Trang Vụ án khi tải hỏng | Hiện hồ sơ rỗng "Mã vụ án: (chưa cấp)", nút Chỉnh sửa và Phân công vẫn bấm được (có sẵn trên `main`) | QR-26, QR-27 | vừa | đã sửa: nói riêng "không tìm thấy", "không có quyền", "không tải được" và không còn nút |
| BH-69 | Hai danh sách sổ, bộ lọc đóng | 31 trong 40 lần Tab rơi vào ô lọc vô hình | QR-13 | thấp | đã sửa (cả khung danh sách dùng chung) |
| BH-70 | Trang Vụ án, "Trạng thái" | Hiện mã `TAM_DINH_CHI`, `DANG_DIEU_TRA` (cùng BH-61) | QR-32 | vừa | mở, QĐ-18 |
| BH-71 | Form sửa Vụ việc và Vụ án, nút "Hủy" khi chưa gõ gì | Không làm gì khi mở thẳng bằng địa chỉ (không có trang trước) | QR-17 | thấp | mở, QĐ-18 |
| BH-72 | Phân quyền theo tổ, panel tổ có thiết lập riêng | Rộng 1451 px trong vùng 1106 px, nút "Bỏ thiết lập riêng" ngoài mép phải | QR-31 | thấp | mở, QĐ-18 (bố cục có sẵn) |
| BH-73 | Danh sách sổ khi tải lỗi | Vừa "0 dòng khớp bộ lọc" vừa "Không tải được danh sách"; lỗi 500 và mất mạng chung một câu | QR-26 | thấp | mở |

**Không đo được:** thẻ hành động chờ của trang chủ (không có hành động nào chờ trong dữ liệu mẫu); nút chính của các hộp thoại ghi dữ liệu thật; Lịch sử nhập ở trạng thái rỗng và lỗi.
