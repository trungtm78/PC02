# Dùng thử như người dùng thật, lượt 3, 31/12/2026, 16:30–17:05

Năm người thử mới, mỗi người một hành trình, không đọc mã nguồn, tiêu chí, kịch bản hay báo cáo cũ. Mã `6bb500c4`, đúng bản production. **Cả năm hành trình làm được trọn vẹn.**

**Ba lỗi cao của lượt 2 đã hết:** BH-60 (29 ô ở ba hồ sơ khớp từng ký tự), BH-61 (đơn chuyển tổ hiện đúng ở tổ mới, 401 → 400 sau khi báo cáo), BH-62 (đổi mật khẩu được từ góc phải).

**Điểm mới: 37 (3 cao, 22 vừa, 12 thấp).** Còn mở từ lượt 2: 1 cao (BH-63), 36 vừa, 25 thấp; phần lớn được người thử lượt này gặp lại. **Tổng đang mở: 4 cao, 58 vừa, 37 thấp**, chưa tính điểm sửa một phần của lượt 1. Ảnh: `%TEMP%\dvx2\trial3\<hành trình>\shots` trên máy này; không đưa vào kho mã vì có dữ liệu thật.

| Mã | Màn hình hoặc hành trình | Điều người dùng gặp | Quy tắc bị trái, hoặc lý do | Mức | Ảnh hoặc phép đo | Trạng thái |
| --- | --- | --- | --- | --- | --- | --- |
| BH-126 | Đơn thư, Vụ việc, Vụ án: ô chọn cán bộ | "Chưa có dữ liệu để chọn": trưởng đơn vị không phân công được ai. Máy chủ từ chối danh sách người dùng (403) mà màn hình không báo | QR-17, QR-20, QR-26; SPEC mục 2 | cao | J-05 051, 028, 076; đo production: 92 người mắc (83 của 17 đơn vị, 9 của Đội 1) | Đã sửa 31/12 (DVX-BS-09); lên production 01/01/2027 (#722) |
| BH-127 | Form Vụ việc, ô Loại thông tin | Gõ đúng "Tố giác" rồi Enter hoặc Tab: không chọn gì, không báo; lưu xong ô rỗng. Phải bấm mũi tên xuống | QR-01, QR-17 | cao | J-01 32a, 32b; đo lại 2/2 | Đã sửa 31/12 (DVX-BS-10); lên production 01/01/2027 (#722) |
| BH-128 | Hồ sơ phân công, Gia hạn | Gõ nhầm 31/12/2099 vẫn lưu ngay, không hỏi; không có đường rút, chỉ gia hạn về sau | QR-19, QR-04 | cao | J-04 td-36 | Đã sửa 31/12 (DVX-BS-11); lên production 01/01/2027 (#722) |
| BH-129 | Đổi mật khẩu ở góc phải | Đổi xong bị đưa về đăng nhập với câu "Phiên đăng nhập đã hết hạn", không nói đã đổi thành công | QR-01 | vừa | J-01 25a, 25b | Mở |
| BH-130 | Form Vụ án | Số điện thoại nhận `abc12`, năm sinh 1790; "Điều tra viên chính *" để trống vẫn lưu | QR-18, QR-19 | vừa | J-01 39a, 44a; J-05 076 | Mở |
| BH-131 | Hồ sơ phân công | SĐT cán bộ nhập `abc`, CCCD `12ab` vẫn lưu và trình được | QR-19 | vừa | J-01 51b; J-04 td-22 | Mở |
| BH-132 | Lọc Đơn thư | "Đã báo cáo" và "Hôm nay" ra 0 dòng: ngày đang tính theo ngày đề xuất | QR-10, QR-26 | vừa | J-01 21b, 21c | Mở |
| BH-133 | Hộp xác nhận lưu Vụ án | Chữ "sẽ lưu vào DB", ngày 2026-12-31; mã ghi 27-27 nhưng lưu ra 27-28 | QR-05, QR-30, QR-06 | vừa | J-01 42b | Mở |
| BH-134 | Form đơn, Chuyển đơn | Gõ "to cong tac so 7" ra 22 tên na ná; chọn "Tổ công tác Số 7; PC01…" thì không đơn vị nào thấy đơn | QR-20 | vừa | J-02 081, 083 | Mở |
| BH-135 | Chuông Đội 1 | "Đơn vị xử lý vừa báo cáo" không nêu đơn vị nào; bấm vào tới đầu form, xa ô kết quả | QR-14 | vừa | J-02 075, 076 | Mở |
| BH-136 | Hồ sơ phân công, hoàn thành | Nhận ngày hoàn thành trước ngày trình và ghi "Đúng hạn" | QR-19 | vừa | J-04 td-29 | Mở |
| BH-137 | Hồ sơ phân công, kết quả | Ô ngày hoàn thành khoá mà không nói vì sao; lưu kết quả rỗng vẫn báo "Đã lưu" | QR-17, QR-01 | vừa | J-04 err-1798710038147 | Mở |
| BH-138 | Hồ sơ phân công, Excel | Nút xuất nằm trong bộ lọc đang đóng; tệp thiếu ĐTV được phân công, ngày hoàn thành, kết quả | QR-06 | vừa | J-04 td-33 | Mở |
| BH-139 | Hồ sơ phân công, xoá nháp | Hộp hỏi ghi "bản nháp Chưa cấp mã", nháp nào cũng vậy | QR-04 | vừa | J-04 ph-47 | Mở |
| BH-140 | Xuất Word hàng loạt | 2 mẫu cho 2 đơn chỉ ra 2 văn bản, màn hình không báo; lý do nằm trong tệp nén | QR-01, QR-05 | vừa | J-05 094, 096 | Mở |
| BH-141 | In chứng từ, bổ sung | "Loại đơn" bổ sung xong mở lại vẫn báo thiếu; hai ô trùng tên | QR-09, QR-29 | vừa | J-05 078, 099, 100 | Mở |
| BH-142 | Văn bản in ra | Vài chỗ để trống không cảnh báo; ghi Đội 1 dù Đội 4 lập; người đề xuất khác người đã chọn | QR-21, QR-06 | vừa | J-05, tệp đã xoá | Mở |
| BH-143 | Xoá hàng loạt | Hộp hỏi không nêu đơn nào, không cảnh báo mất lịch sử kết quả; lý do 4 ký tự thì bấm không phản hồi | QR-04, QR-01 | vừa | J-05 102–106 | Mở |
| BH-144 | Chuyển đơn thành hồ sơ | Nút "Chuyển đổi" chỉ có ở cuối form sửa | QR-13 | vừa | J-05 042, 054 | Mở |
| BH-145 | Sau khi chuyển | Tên và Loại vụ việc bắt nhập nhưng không hiện ở đâu; Thẩm quyền thành cột "Đơn vị giải quyết" | QR-09, QR-29 | vừa | J-05 055, 063, 075 | Mở |
| BH-146 | Đơn đã chuyển | Không có đường từ đơn tới vụ việc, vụ án mới | QR-14 | vừa | J-05 066 | Mở |
| BH-147 | Sửa Vụ án | "Chọn Đơn thư gốc" treo ở "Đang tải…" | QR-09 | vừa | J-05 071 | Mở |
| BH-148 | Phân công lại đơn (F2) | Tổ cũ vẫn xem và báo cáo được; đơn không vào "chưa báo cáo" của tổ mới | AC-06, QR-16 | vừa | Review; chạy thật | Đã sửa 31/12 (DVX-BS-12); lên production 01/01/2027 (#722) |
| BH-149 | Gộp đơn vị (F1) | Đơn tổ cũ đã báo cáo thành "chưa báo cáo" của tổ mới | QR-06 | vừa | Review; đọc mã; do #721 | Đã sửa 31/12 (DVX-BS-13); lên production 01/01/2027 (#722) |
| BH-150 | Rời form Vụ việc, Vụ án (F3) | Chỉ đổi ô chọn tự dựng rồi bấm menu thì mất lựa chọn, không được hỏi | QR-15 | vừa | Review; chạy thật 2/2; do #720 | Đã sửa 31/12 (DVX-BS-14); lên production 01/01/2027 (#722) |
| BH-151 | Đơn thư của người vừa bị thu quyền | Màn đang mở giữ số cũ tới khi tải lại | QR-08 | thấp | J-03 58 | Mở |
| BH-152 | Hộp Quyền dữ liệu | Không cho biết sẽ thấy thêm bao nhiêu đơn; đang lọc mà Chọn tất cả thì chọn cả 26 | QR-21 | thấp | J-03 17 | Mở |
| BH-153 | Tìm người dùng | "Chưa có người dùng nào" đi cùng "Không tìm thấy với" | QR-26 | thấp | J-03 12 | Mở |
| BH-154 | Màn chỉ xem | Có nút "Hủy", dấu × không tác dụng, gợi ý "Enter để tạo mới" | QR-17 | thấp | J-01 09a; J-03 25 | Mở |
| BH-155 | Nhật ký khi lọc | "Hôm nay" không đổi theo bộ lọc | QR-07 | thấp | J-03 49 | Mở |
| BH-156 | Form tạo đơn | Khung lỗi còn nguyên sau khi đã nhập đủ | QR-01 | thấp | J-02 019 | Mở |
| BH-157 | Chuông đơn vị cũ | Không báo đơn đã chuyển đi; bấm thông báo cũ ra "không có quyền xem" | QR-08 | thấp | J-02 047, 048 | Mở |
| BH-158 | Hộp Gia hạn | Không hiện hạn đang có; lỗi cũ còn nằm lại | QR-21, QR-05 | thấp | J-04 td-23 | Mở |
| BH-159 | Danh sách Vụ án | Vụ án vừa tạo nằm cuối vì Ngày đề xuất rỗng | QR-22 | thấp | J-01 42c | Mở |
| BH-160 | Form Vụ án, Đơn thư | Tải lại trang là mất phần đang gõ, khác popup kết quả | QR-15 | thấp | J-01 38c; J-05 027 | Mở |
| BH-161 | Ô tìm trên cùng | Đang ở Đơn thư, Enter thì sang Vụ án | QR-14 | thấp | J-01 61e | Mở |
| BH-162 | Lọc "chưa báo cáo" (F6) | Người không có đơn vị thấy mọi đơn, trang chủ ghi 0 | QR-06 | thấp | Review; chạy thật | Mở |
| BH-163 | Chuyển hồ sơ giữa hai tổ bằng công cụ | Đơn tổ cũ đã báo cáo hiện "chưa báo cáo" ở tổ mới (gộp đơn vị thì đã đúng) | QR-06 | thấp | Review lượt sửa; đọc mã | Mở |
| BH-164 | Hoàn tác gộp đơn vị | Báo cáo làm trong lúc đang gộp không tính cho tổ cũ, nên bị nhắc lại | QR-06 | thấp | Review lượt sửa; đọc mã | Mở; có từ trước |
| BH-165 | Phân công lại đơn có đơn vị xử lý viết tay của PC02 mà chưa nối | Tổ mới thấy đơn nhưng không bị nhắc báo cáo | QR-16 | thấp | Review lượt sửa; đọc mã | Mở |

Chưa thử được: hết phiên giữa chừng ở phần lớn vai; Safari và điện thoại thật; qua ngày, qua năm; đơn của đơn vị khác bằng đường dẫn thật ở J-01, J-05. Ô ngày hiện `mm/dd/yyyy` là do trình duyệt thử.

---

# Dùng thử như người dùng thật, lượt 2, chiều 31/12/2026

Năm người thử mới, mỗi người một hành trình, không đọc mã nguồn, tiêu chí, kịch bản hay báo cáo cũ. Mã `f6118445`, đúng bản production. **Cả năm hành trình làm được trọn vẹn.**

**66 điểm: 4 cao, 36 vừa, 26 thấp.** Ba điểm cao đầu là lỗi mới do đợt sửa vừa rồi và đang ở production. Ảnh: `%TEMP%\dvx2\trial2\<hành trình>\shots` trên máy này; không đưa vào kho mã vì có dữ liệu thật.

| Mã | Màn hình hoặc hành trình | Điều người dùng gặp | Quy tắc bị trái, hoặc lý do | Mức | Ảnh hoặc phép đo | Trạng thái |
| --- | --- | --- | --- | --- | --- | --- |
| BH-60 | Tạo Vụ việc, Vụ án | Ký tự đầu tiên gõ vào form bị nuốt: gõ "Dung" còn "ung". Hồ sơ lưu thiếu chữ mà không báo | QR-11; lưu sai lặng lẽ | cao | J-01 76, 77; đo lại 4/4 | Đã sửa, lên production 31/12 16:25 (#721); lượt 3 xác nhận |
| BH-61 | Đơn thư, ô và bộ lọc "Giao đơn vị tôi, chưa báo cáo" | Đơn vừa chuyển từ Tổ 7 sang Tổ 8 không hiện với Tổ 8, vì Tổ 7 đã từng báo cáo | QR-08, QR-16 | cao | J-02 058 | Đã sửa, lên production 31/12 16:25 (#721); lượt 3 xác nhận |
| BH-62 | Đổi mật khẩu, 17 đơn vị | Sau lần đăng nhập đầu, không tự đổi được mật khẩu; báo sai là "tài khoản dùng chung" | QR-05, QR-27 | cao | Review R7; gọi máy chủ: 403 | Đã sửa, lên production 31/12 16:25 (#721); lượt 3 xác nhận |
| BH-63 | Chuyển đơn thành Vụ việc, Vụ án | Không báo trước là không hoàn tác được; hồ sơ sinh ra đơn vị không xoá được: chuyển nhầm là kẹt | QR-04 | cao | J-05 39a, 64 | Đã sửa 01/01/2027 (DVX-BS-15, DVX-BS-16); chưa lên production |
| BH-64 | Danh sách Đơn thư | Bấm vào dòng sửa được thì không mở gì, dòng chỉ xem thì mở | QR-14 | vừa | J-02 042; J-03 19, 57a | Mở; theo cài đặt BAM_DONG_DON_THU |
| BH-65 | Tạo đơn khi đang lọc | Về danh sách còn lọc cũ nên đơn vừa tạo không hiện | QR-02 | vừa | J-02 070; J-05 37b | Mở |
| BH-66 | Bộ lọc | "N dòng khớp bộ lọc" cạnh nút Áp dụng không đổi khi đã chọn điều kiện mới | QR-07, QR-21 | vừa | J-01 15b; J-02 037 | Mở |
| BH-67 | Form đơn, ô kết quả | Xoá trắng bị từ chối nhưng chữ cũ không quay lại; muốn lưu phải gõ thêm một lần báo cáo hoặc tải lại | QR-11 | vừa | J-02 047 | Mở |
| BH-68 | Lịch sử báo cáo | Không ghi việc chuyển đơn từ tổ này sang tổ khác | mất dấu vết bàn giao | vừa | J-02 059 | Mở |
| BH-69 | Danh sách, cột kết quả | Muốn xem lịch sử phải bấm bút "Báo cáo thêm kết quả" | QR-29 | vừa | J-02 029, 030 | Mở |
| BH-70 | Excel đơn thư | Thời điểm báo cáo thiếu tên đơn vị; không có cột Cảnh báo; đầu tệp không ghi từ khoá và bộ lọc | QR-06 | vừa | J-02 tệp A, C | Mở |
| BH-71 | Thẻ và nhãn trạng thái | Thẻ "Đã giải quyết 213", nhãn "Giải quyết 1": thẻ gộp bốn trạng thái mà không nói | QR-06, QR-29 | vừa | J-05 56a; đo: 213 và 1 | Mở |
| BH-72 | Số trên menu | Đứng yên sau khi tạo, xoá, chuyển; lệch trang chủ (4.895 và 4.900) | QR-06, QR-08 | vừa | J-05 52b; J-03 40a | Mở |
| BH-73 | Cấu hình, mẫu số, danh mục | Cán bộ tổ thấy nút Lưu, Thêm, Sửa, Xoá mà máy chủ từ chối | QR-27 | vừa | J-01 66; J-05 c12; đo: 403 | Mở; máy chủ chặn đúng |
| BH-74 | Popup kết quả và form | Tải tệp trong popup xong, khung tệp trên form vẫn "Chưa có tài liệu nào" | QR-02, QR-08 | vừa | J-01 29 | Mở |
| BH-75 | Đăng nhập | Tên đăng nhập viết hoa bị từ chối | QR-05, QR-23 | vừa | J-01 43; J-05 c09 | Mở |
| BH-76 | Danh sách Vụ việc | Đơn vị không xoá được vụ việc mình vừa tạo | tạo xong là kẹt | vừa | J-01 78 | Cần chủ dự án quyết |
| BH-77 | Chi tiết đơn được giao | Ô khoá trông như nhập được; nút Nhập kết quả chỉ ở đầu trang dài; "Cán bộ đã chọn" thay tên | QR-13, QR-32 | vừa | J-01 18-3, 18-4 | Mở |
| BH-78 | Danh sách đơn, điện thoại 390 px | Tên người gửi và cột kết quả nằm ngoài màn hình; khung thông báo cắt mép trái | QR-31 | vừa | J-01 m02, m09 | Mở |
| BH-79 | Hành trình hồ sơ | Tiêu đề là mã máy; đếm Vụ việc, Vụ án ngược với Danh sách tổng hợp | QR-32, QR-06 | vừa | J-01 65 | Mở; chưa đo lại |
| BH-80 | Chuyển thành Vụ án | Ô Thẩm quyền gõ tự do, nhận "xyz" | QR-20 | vừa | J-05 49a, 51a | Mở |
| BH-81 | Chuyển thành Vụ việc | Phải gõ lại Tên, Loại; đơn vị xử lý và kết quả không sang theo | QR-09 | vừa | J-05 40a | Mở |
| BH-82 | Vụ việc vừa chuyển | Trưởng đơn vị không có quyền xem tài liệu dù hộp thoại hứa tệp chuyển theo | lời hứa sai | vừa | J-05, không ảnh | Mở |
| BH-83 | Tìm kiếm | Số điện thoại gõ có dấu cách như form hiện thì không ra | QR-23 | vừa | J-05 67b | Mở |
| BH-84 | Danh sách, 1366 px | Bảng đơn rộng 2.072 px, bảng hồ sơ phân công cũng tràn; cuộn xuống mất tiêu đề cột | QR-25, QR-31 | vừa | J-02 022; J-04 07; J-05 70a | Mở |
| BH-85 | Phân trang | 375 trang chỉ có Trước, Sau; trang 9999 ra bảng trắng | QR-25, QR-26 | vừa | J-05 05b, 30b | Mở |
| BH-86 | Người dùng, hai tab | Sau khi bị báo xung đột, nhãn quyền trên dòng vẫn là số cũ | QR-08 | vừa | J-03 25a | Mở |
| BH-87 | Phân quyền → Lịch sử | Không có lần đổi quyền dữ liệu; dòng không nói đổi gì | QR-08 | vừa | J-03 32a | Mở |
| BH-88 | Nhật ký | Đối tượng tác động còn hiện mã hoặc trống; các dòng cùng loại giống hệt nhau | QR-32 | vừa | J-03 30b | Mở |
| BH-89 | Hồ sơ trễ hạn | Mở một dòng ở trang 2 rồi quay lại thì về trang 1; ở 1366 px một dòng cao hơn màn hình | QR-24, QR-31 | vừa | J-03 36b, 35a | Mở; phần trang do #720 |
| BH-90 | Người dùng | Dòng rất cao ở 1366 px; không có cột hay bộ lọc đơn vị | QR-31, QR-20 | vừa | J-03 05a | Mở |
| BH-91 | Xuất người dùng | Nút ghi Excel nhưng ra tệp .csv; cột Phòng ban rỗng; thiếu đơn vị và quyền dữ liệu | QR-17, QR-06 | vừa | J-03 39c | Mở |
| BH-92 | Quyền dữ liệu | Cấp Xem đơn vị thì mở cả Vụ án, Vụ việc của đơn vị đó | SPEC mục 1 | vừa | J-03 15 | Cần chủ dự án xác nhận |
| BH-93 | Hồ sơ phân công, trả về | Lý do hiện mã THONG_TIN_CHUA_DU | QR-32 | vừa | J-04 55, 49 | Mở |
| BH-94 | Chuông | Bấm thông báo của chính hồ sơ đang mở thì trang không cập nhật | QR-14, QR-08 | vừa | J-04 59, 60 | Mở |
| BH-95 | Hồ sơ phân công, tạo mới | Form trống vẫn lưu được nháp không tên | QR-19 | vừa | J-04 09 | Mở |
| BH-96 | Bảng điều khiển, phường và PC02 | Không có số hồ sơ chờ duyệt hay bị trả về | QR-16 | vừa | J-04 21, 53 | Mở |
| BH-97 | Huỷ duyệt | Hộp xác nhận không nói hệ quả | QR-04 | vừa | J-04 83 | Mở |
| BH-98 | Phường bổ sung liên hệ | PC02 không được báo | QR-08 | vừa | J-04 75 | Mở; SPEC để ngoài phạm vi |
| BH-99 | Phím Esc | Đang mở chuông, Esc thoát về danh sách thay vì đóng chuông | QR-17 | vừa | J-04 43a | Mở |
| BH-100 | Popup kết quả | Gõ thẻ `<b>` bị bỏ không báo; chọn .exe báo "Chưa chọn tệp nào"; nhãn "Tệp nhận từ đơn vị xử lý" ngược vai | QR-05, QR-29 | thấp | J-01 20, 23 | Mở |
| BH-101 | Form đơn, vụ việc | Lỗi ghi tên khác nhãn ô; Tóm tắt vụ việc bắt buộc mà không có dấu * | QR-18, QR-29 | thấp | J-01 54, 69 | Mở |
| BH-102 | Hồ sơ phân công | Hỏi xác nhận trình rồi mới báo thiếu ô; nút xoá ghi "Đồng ý" | QR-19, QR-29 | thấp | J-01 87, 89 | Mở |
| BH-103 | Đổi mật khẩu | Không có ô nhập lại | dễ gõ nhầm tự khoá | thấp | J-01 err | Mở |
| BH-104 | Đăng nhập lại | Bị đưa tới chi tiết một đơn xem trước đó | QR-13 | thấp | J-01 95 | Mở |
| BH-105 | Form đơn | "Ngày giao đơn vị giải quyết" trống sau khi giao | QR-09 | thấp | J-02 047 | Mở |
| BH-106 | Tên gọi | Đơn vị xử lý và Đơn vị giải quyết; Hồ sơ quá hạn và trễ hạn; Xoá và Xóa; Nhật ký hoạt động và nghiệp vụ | QR-29 | thấp | J-02 009; J-03 26a | Mở |
| BH-107 | Số | 3742 và 3.742; 91.7% và 1.286 | QR-30 | thấp | J-02 007; J-04 88 | Mở |
| BH-108 | Trạng thái đơn | Vẫn "Mới tiếp nhận" sau khi giao và 6 lần báo cáo | không phản ánh tiến độ | thấp | J-02 080 | Mở |
| BH-109 | Ô đơn vị | Ba tên khác nhau cho PC01 TP.HCM; "Đội 4", "Đội 4 (TT)", "BCH Đội 4" | QR-20, QR-29 | thấp | J-02 068; J-05 18b | Mở |
| BH-110 | Trang đầu của Đội 1 | Chỉ có thống kê vụ án, không có đơn thư hay báo cáo mới | QR-16 | thấp | J-02 003 | Mở |
| BH-111 | Danh sách Đơn thư | Mỗi lần mở gọi danh sách người dùng và bị 403 | không có triệu chứng | thấp | J-02, J-03 | Nâng thành BH-126: danh sách cán bộ rỗng |
| BH-112 | Popup kết quả của người được cấp quyền | Ghi đơn vị của người đó trên đơn của đơn vị khác | dễ hiểu nhầm | thấp | J-03 46b | Mở |
| BH-113 | Bộ lọc Người dùng, Nhật ký | Mất khi tải lại trang | QR-15 | thấp | J-03 30b | Mở |
| BH-114 | Chi tiết nhật ký | Tên đối tượng trông như liên kết nhưng bấm không ra gì | QR-17 | thấp | J-03 30a | Mở |
| BH-115 | Hồ sơ trễ hạn | Lúc tải chậm bốn thẻ hiện 0 | số sai khi đang tải | thấp | J-03 55a | Mở |
| BH-116 | Tra cứu quyền | Gõ "uatdv.cp" không ra | QR-23 | thấp | J-03 34a | Mở |
| BH-117 | Biểu đồ | Chú giải hiện DA_CHUYEN_DON_VI | QR-32 | thấp | J-03; J-04 21 | Mở |
| BH-118 | Phường rút lại hồ sơ | PC02 không được báo; chuông còn hai dòng giống nhau | QR-08 | thấp | J-04 42 | Mở |
| BH-119 | Thẻ Nháp của PC02 | PC02 thấy nháp phường chưa trình | trái lời báo cho phường | thấp | J-04 89 | Mở |
| BH-120 | Trả về và Trình lại | Nhãn "Bắt buộc" sai; không sửa gì vẫn trình lại được | QR-18 | thấp | J-04 47, 56 | Mở |
| BH-121 | Chi tiết hồ sơ phân công | Câu hướng dẫn của phường hiện cả cho PC02; nút Hủy thực ra là quay về; chỉ giữ lần sửa liên hệ cuối | QR-29 | thấp | J-04 50, 76, 73 | Mở |
| BH-122 | Mở hồ sơ không có hoặc không có quyền | Chung một câu | QR-26 | thấp | J-04 78, 80 | Mở |
| BH-123 | Form đơn | "Ngày viết đơn" nhận 32/13/2026; ngày phiếu chuyển năm 2031 không hỏi | QR-19 | thấp | J-05 16a | Mở |
| BH-124 | Form đơn, in chứng từ | Nhãn có dấu * mà không có ô; chữ "di trú hệ cũ"; mã PHIEU_DE_XUAT | QR-17, QR-32 | thấp | J-05 18b, 74a | Mở |
| BH-125 | Thông báo | Trưởng không được báo khi cán bộ xoá đơn của mình; lại nhận thông báo do chính mình | vô lý | thấp | J-05 63a | Mở |

Không kết luận được: ô ngày hiện `mm/dd/yyyy` (do trình duyệt thử); trang lỗi thoáng hiện một lần ở J-03 và J-05, thử lại không lặp.

Chưa thử được: hết phiên và mất mạng ở vai quản trị, phường, trưởng đơn vị; in phiếu; bấm gọi thật trên điện thoại.

---

# Lượt 1, sáng 31/12/2026

Năm người thử, mỗi người một hành trình (J-01 đến J-05), không đọc mã nguồn, tiêu chí hay kịch bản. **Cả năm hành trình làm được trọn vẹn.** Bảng gộp thêm phép đo 88 màn hình (`ui-runtime-audit`) và soát nút không hoạt động (`stub-check`).

**51 điểm: 10 cao, 31 vừa, 10 thấp. Đã sửa trên nhánh `fix/trial-findings` (PR #720), chưa deploy và chưa dùng thử lại.** Cột trạng thái ghi điểm nào do đợt này. Ảnh: số đầu tên tệp trong `%TEMP%\dvx2\trial\<hành trình>\shots` trên máy này; không đưa vào kho mã vì có dữ liệu thật.

| Mã | Màn hình hoặc hành trình | Điều người dùng gặp | Quy tắc bị trái hoặc lý do | Mức | Ảnh | Trạng thái |
| --- | --- | --- | --- | --- | --- | --- |
| BH-9 | Popup kết quả | Chữ nằm giữa dấu < và > bị mất khi lưu: "vay <5 triệu, lãi >10%" thành "vay 10%", vẫn báo "Đã lưu" và không sửa được | QR-01; mất dữ liệu | cao | J-01 67, 68; tự kiểm lại: đúng | Đã sửa, lên production 31/12 (xong); đợt này (bộ lọc có từ 05/2026, dùng cả ở ô khác) |
| BH-10 | Popup kết quả | Chọn tệp, gõ tiêu đề rồi bấm "Lưu kết quả": báo đã lưu, đóng không hỏi, tệp không được tải lên | QR-01, QR-11 | cao | J-01 27, 28 | Đã sửa, lên production 31/12 (xong); đợt này |
| BH-11 | Form sửa đơn | Đang sửa mà đơn vị vừa báo cáo thì lưu bị từ chối (đúng AC-60), nhưng tải lại là mất hết chữ đã gõ | QR-11, QR-15 | cao | J-02 072 | Đã sửa, lên production 31/12 (xong); đợt này |
| BH-12 | Tài liệu của Vụ việc (17 đơn vị) | Không tải được danh sách, tải lên báo "Insufficient permissions"; nút tải lên vẫn hiện | QR-17, QR-27 | cao | J-05 070 | Đã sửa, lên production 31/12 (xong); cấu hình quyền 22/12 |
| BH-13 | Form đơn mới, form hồ sơ phân công | Tải lại trang, bấm Quay lại hoặc menu: mất hết chữ, không hỏi | QR-15 | cao | J-02 020; J-04 13, 15; J-01 80; J-05 021 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-14 | Nhật ký nghiệp vụ | Giờ nhanh 7 tiếng | QR-30, QR-06 | cao | J-03 127 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-15 | Hồ sơ quá hạn | Bấm "Xem" ở dòng đơn thư mở trang vụ án, báo không tìm thấy | QR-14, QR-17 | cao | J-05 095 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-16 | Hồ sơ quá hạn | "Cấu hình cảnh báo" đẩy ra màn đăng nhập, không lời giải thích | QR-27, QR-28 | cao | J-05 105 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-17 | Vụ án chuyển từ đơn | Báo "chọn ngày tiếp nhận" dù ô đã điền; ô bắt buộc thật nằm trong khối đang gập | QR-18, QR-09 | cao | J-05 079, 084 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-18 | Quá hạn, Danh sách, Lịch | Cùng một hạn xử lý lệch nhau một ngày giữa các màn | QR-06, QR-30 | cao | J-05 093, 099, 103 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-19 | Danh sách Đơn thư | Bấm vào dòng không mở đơn, trái luồng L3; phải bấm biểu tượng mắt | QR-14 | vừa | J-01 15b; J-02 049; J-03 028; J-05 053 | Đã sửa, lên production 31/12 (một phần: đơn không sửa được thì bấm dòng là mở; đơn khác theo cài đặt BAM_DONG_DON_THU (đang KHONG trên production)); lệch SPEC |
| BH-20 | Số trên menu và danh sách | Lệch nhau: 962 và 965; 7.411 và 7.476; 50.295 và 51.215 | QR-06 | vừa | J-01 13; J-03 150; J-05 005 | Đã sửa, lên production 31/12 (xong); chưa rõ |
| BH-21 | Popup kết quả, hai người cùng lưu | Người lưu trước vẫn thấy dòng mình là "Mới nhất" tới khi tải lại | QR-08 | vừa | J-01 60, 61 | Đã sửa, lên production 31/12 (xong); đợt này |
| BH-22 | Danh sách ở 1366 px và điện thoại | Cột kết quả và nút "Nhập kết quả" nằm ngoài màn hình, phải cuộn ngang | QR-31 | vừa | J-01 14, m04 | Đã sửa, lên production 31/12 (một phần: cột thời điểm vẫn bị cắt ở 1366 px; điện thoại dùng menu ⋮); đợt này một phần |
| BH-23 | Tìm đơn đã hoặc chưa báo cáo | Không lọc được đơn chưa báo cáo; nút "Hôm nay" lọc theo ngày tiếp nhận | phải đi vòng | vừa | J-01 54, 51 | Đã sửa, lên production 31/12 (xong); đợt này |
| BH-24 | Cột Thời điểm báo cáo | Không nói ai báo; Đội 1 tự ghi thì cột cũng đổi | phải đi vòng | vừa | J-02 103 | Đã sửa, lên production 31/12 (xong); đợt này |
| BH-25 | Trang chủ, chuông | Không có số đơn chờ báo cáo, không báo khi được giao | QR-16 | vừa | J-01 78, 74; J-04 62 | Đã sửa, lên production 31/12 (xong: chuông và ô đơn chưa báo cáo trên trang chủ); ngoài phạm vi đã chốt |
| BH-26 | Hết phiên khi đang lưu kết quả | Về trang đăng nhập, không lời báo; chữ nháp còn nhưng không có dấu hiệu | QR-28 | vừa | J-01 38, 40 | Đã sửa, lên production 31/12 (phần lớn không phải lỗi; đã thêm dấu "có nháp" ở dòng); đợt này một phần |
| BH-27 | Hộp Quyền dữ liệu | Tích rồi bỏ "chọn tất cả Cập nhật": cột Xem ở lại đủ 26 đơn vị | QR-21 | vừa | J-03 148 | Đã sửa, lên production 31/12 (xong); đợt này |
| BH-28 | Danh sách Người dùng | Không có dấu ai đang được cấp quyền dữ liệu | QR-08 | vừa | J-03 021 | Đã sửa, lên production 31/12 (xong); đợt này |
| BH-29 | Nhật ký nghiệp vụ | Người và đơn vị hiện bằng mã máy; tìm "quyền dữ liệu" ra 0; chỉ 50 dòng, không phân trang; khi đang tải lại hiện "Không tìm thấy bản ghi nào" | QR-32, QR-23, QR-25, QR-26 | vừa | J-03 128, 133, 126, 135 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-30 | Liên hệ sau duyệt | Xoá trắng cả bốn ô không hỏi; không xem lại được giá trị cũ | QR-04 | vừa | J-04 71 | Đã sửa, lên production 31/12 (một phần: giá trị nhập sau duyệt không được lưu nên không xem lại được, cần yêu cầu thay đổi); đợt này |
| BH-31 | Hồ sơ phân công | Tên và SĐT liên hệ không tìm được | QR-23 | vừa | J-04 55 | Đã sửa, lên production 31/12 (xong); đợt này |
| BH-32 | Hồ sơ phân công | Trình, Duyệt, Trả về không hỏi xác nhận; lưu xong không báo; thiếu ô chỉ báo ở đầu trang; ngày tương lai vẫn trình được; quay về mất bộ lọc; báo xung đột nằm ngoài tầm nhìn | QR-01, QR-04, QR-18, QR-19, QR-24 | vừa | J-04 29, 63, 25, 67, 77, 78 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-33 | Form Đơn thư | Lưu, sửa, xoá, chuyển đổi không báo thành công; Địa chỉ bắt buộc mà không có dấu *; lỗi chỉ hiện ở đầu form; năm sinh 3000 lưu được | QR-01, QR-18, QR-19 | vừa | J-02 008, 066; J-03 107; J-05 010, 032, 036 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-34 | Hướng xử lý | Ghi "sẽ chuyển sang Đang xử lý" nhưng lưu xong vẫn "Mới tiếp nhận" | QR-21, QR-08 | vừa | J-02 019, 026; J-05 018 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-35 | Ô Đơn vị xử lý | Gõ "to 7" không ra Tổ công tác Số 7, lại mời tạo đơn vị mới | QR-23, QR-20 | vừa | J-02 064 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-36 | Chuyển đơn thành Vụ việc, Vụ án | Người gửi, địa chỉ, tội danh không sang theo; ô "Đơn thư gốc" trống | QR-09, QR-20 | vừa | J-05 066, 078 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-37 | Xoá đơn | Đơn đã có báo cáo và tệp, hoặc đã chuyển vụ việc, vẫn xoá được; hộp xác nhận chỉ ghi mã | QR-04 | vừa | J-05 110; J-02 093 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-38 | Xuất Excel (mọi trường) | Nút hiện cho Đội 1 nhưng bấm báo "Insufficient permissions" | QR-27, QR-17 | vừa | J-02 059 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-39 | In chứng từ | Báo thiếu bằng tên máy: loaiDon, tenTruongPhong, nhanThay | QR-05, QR-32 | vừa | J-01 75; J-02 091 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-40 | Tài liệu của đơn (người điều phối) | Bị từ chối quyền nhưng báo "Không tải được", nút Thử lại vô ích | QR-26 | vừa | J-02 077 | Đã sửa, lên production 31/12 (xong); đợt này |
| BH-41 | Hồ sơ quá hạn, Tra cứu tổng hợp, Vụ án, Bảng điều khiển | Số trên thẻ khác số dòng; "Quá hạn 0" khi có 433 đơn quá hạn | QR-06, QR-07 | vừa | J-05 093, 130, 085, 092 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-42 | Lịch | Bấm "+7 sự kiện khác" mở form thêm sự kiện | QR-14, QR-17 | vừa | J-05 103 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-43 | Menu của cán bộ | Có Di trú dữ liệu cũ và Người dùng & Phân quyền; máy chủ chặn đúng (403) | QR-27 | vừa | J-05 117, 132; J-03 145 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-44 | Ủy thác điều tra, Kiến nghị VKS | Không tải được danh sách kể cả với quản trị viên, kèm câu "Authenticated current actor required" | QR-17, QR-05 | vừa | đo 88 màn hình | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-45 | Hai nút không làm gì | "Xem chi tiết" ở Người dùng (`UserManagementPage.tsx:722`), "Xuất Excel" ở Hướng dẫn đơn (`PetitionGuidancePage.tsx:474`) | QR-17 | vừa | stub-check | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-46 | Đăng nhập | "Invalid credentials" | QR-05 | vừa | J-01 02 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-47 | Mã đơn | Khi "27-686", khi "2027-686" | QR-06, QR-29 | vừa | J-01 55 | Đã sửa, lên production 31/12 (đã sửa, trừ câu cảnh báo trong báo cáo tháng); có từ trước |
| BH-48 | Tìm trong menu | Gõ không dấu không ra | QR-23 | vừa | J-03 124 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-49 | Xuất Excel | Nút nằm trong bảng Bộ lọc | phải đoán | vừa | J-02 058 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-50 | Tên gọi | "Đơn vị xử lý" và "Đơn vị giải quyết"; "Hủy" ở màn chỉ xem; ba nhãn ĐTV dễ lẫn; vai trò ADMIN, OFFICER | QR-29, QR-32 | thấp | cả năm hành trình | Đã sửa, lên production 31/12 (đã sửa, trừ tên "Đơn vị xử lý" và "Đơn vị giải quyết" (đổi tên cột cần yêu cầu thay đổi)); có từ trước, trừ nhãn ĐTV |
| BH-51 | Tệp Excel | Tên tệp ghi ngày hôm trước khi xuất trước 7 giờ sáng | QR-30 | thấp | J-02; J-04 73 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-52 | Tải tệp | Phải tự gõ tiêu đề; lỗi tệp chỉ hiện sau khi bấm; không ghi ai tải | QR-09, QR-18 | thấp | J-01 25, 29; J-02 086 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-53 | Popup kết quả | Giờ không có giây; tìm theo nội dung lần cũ không ra; nút Lưu xuống hai dòng | khó đối chiếu | thấp | J-01 60, 46; J-02 032 | Đã sửa, lên production 31/12 (một phần: tìm nội dung lần cũ và hiện giây cần yêu cầu thay đổi); đợt này |
| BH-54 | Danh sách sau khi bị từ chối | Nút "Báo cáo thêm" còn hiện tới khi tải lại | QR-08 | thấp | J-03 119 | Đã sửa, lên production 31/12 (xong); đợt này |
| BH-55 | Đổi đơn vị xử lý | Không nói đơn vị cũ sẽ mất quyền xem | QR-21 | thấp | J-02 044 | Đã sửa, lên production 31/12 (xong); đợt này |
| BH-56 | Hộp Quyền dữ liệu | Tải lại trang khi chưa lưu thì mất, không hỏi | QR-15 | thấp | J-03 139 | Đã sửa, lên production 31/12 (xong); đợt này |
| BH-57 | Bộ lọc | Từ ngày sau đến ngày trước vẫn áp dụng; "Cán bộ nhập" chỉ có "Tất cả" với đơn vị | QR-19, QR-17 | thấp | J-02 099, 100 | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-58 | Hồ sơ phân công | Hai dòng cùng "Lần 1" sau khi rút; nháp xếp trên hồ sơ chờ duyệt; trang bị chặn gộp hai lý do | QR-06, QR-22, QR-26 | thấp | J-04 34b, 50, 58b | Đã sửa, lên production 31/12 (xong); có từ trước |
| BH-59 | Danh mục đơn vị, màn Người dùng | Hai mục "Phòng PC01" gần trùng; nhãn vai trò xuống bốn dòng | QR-20, QR-31 | thấp | J-02 061; J-03 005 | Đã sửa, lên production 31/12 (nhãn đã sửa; danh mục PC01 trùng là dữ liệu (640, 18, 3 đơn), chưa đụng); có từ trước |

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
