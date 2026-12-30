# UAT — Phạm vi và quyền trên Đơn thư (01-pham-vi-don-thu)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g01.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo DVX-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| DVX-01-01 | AC-01 | Giao đơn cho Tổ công tác Số 7 thì cả bốn tài khoản của tổ thấy và mở được đơn |
| DVX-01-02 | AC-02 | Tên đơn vị viết khác vẫn nối đúng; tên ngoài không nối ai |
| DVX-01-03 | AC-03 | Đơn vị không tới được đơn của đơn vị khác bằng bất kỳ đường nào |
| DVX-01-04 | AC-04 | Đơn do một người của đơn vị tạo thì cả đơn vị thấy và sửa được |
| DVX-01-05 | AC-05 | Đơn cũ chưa phân đơn vị chỉ ADMIN thấy |
| DVX-01-06 | AC-06 | Chuyển đơn từ Tổ 7 sang Tổ 8 kèm lịch sử |
| DVX-01-07 | AC-07 | Đơn được giao: máy chủ từ chối mọi thao tác ngoài nhập kết quả |
| DVX-01-08 | AC-08 | Đơn tự tạo: đơn vị sửa đủ ô, chuyển đổi và xoá được; Tổ 10 thì không |
| DVX-01-09 | AC-09 | Nút trên danh sách và form đúng với từng đơn |
| DVX-01-10 | AC-10 | Không giả được đơn vị tạo |
| DVX-01-11 | AC-11 | Gộp đơn vị thì đơn theo sang đơn vị đích |
| DVX-01-12 | AC-55 | Lưu lại đơn cũ ghi BCH Đội 4 không làm mất đơn vị |
| DVX-01-14 | AC-65 | Không lưu được mẫu quyền cho sửa rộng hơn xem |
| DVX-01-13 | AC-56 | Đơn cũ giao Tổ 7, nay chọn Tổ 8 |

### DVX-01-01 — Giao đơn cho Tổ công tác Số 7 thì cả bốn tài khoản của tổ thấy và mở được đơn

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-01 | E2E | P0 / S1 | d1b | web | L1; S-01, S-03 | QR-01, QR-02, QR-08 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. Đăng nhập d1b.

**Dữ liệu.** Đơn mới, người gửi "Trần Văn Bảy", Giao đơn, Đơn vị xử lý "Tổ công tác Số 7".

**Các bước.**

1. Tạo đơn với dữ liệu trên, đọc câu dưới ô Đơn vị xử lý, lưu.
2. Đăng nhập lần lượt tct7.truong, .canbo, .canbo2, .canbo3, mở Đơn thư, tìm "tran van bay".
3. Mở đơn.

**Kết quả mong đợi.**

- Câu dưới ô: "Tổ công tác Số 7 sẽ thấy đơn này".
- Cả bốn tài khoản thấy đúng 1 dòng.
- Chi tiết mở được, đúng nội dung đã nhập.

**Lỗi mà kịch bản này bắt.** Ô Đơn vị xử lý chỉ lưu chữ, đơn vị không thấy đơn


### DVX-01-02 — Tên đơn vị viết khác vẫn nối đúng; tên ngoài không nối ai

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-02 | GREEN | P1 / S2 | d1b | api | L1; BR-02 | — | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** "đội 4 (tt)", "  TỔ CÔNG TÁC  số 7 ", "Đội 4", "BCH Tổ công tác số 8", "Phòng PC01 Công an TP Hồ Chí Minh".

**Các bước.**

1. Lưu năm đơn, mỗi đơn một tên trên.
2. Hỏi danh sách bằng d4a, t7a, t8a, cs2a.
3. Mở form với tên cuối, đọc câu dưới ô.

**Kết quả mong đợi.**

- d4a thấy đơn 1 và 3; t7a thấy đơn 2; t8a thấy đơn 4.
- Không đơn vị nào thấy đơn 5; đơn 5 lưu thành công.
- Câu dưới ô của đơn 5: "Không phải đơn vị nội bộ, không đơn vị nào thấy thêm".

**Lỗi mà kịch bản này bắt.** So tên phân biệt hoa thường, dấu cách hoặc đuôi (TT)


### DVX-01-03 — Đơn vị không tới được đơn của đơn vị khác bằng bất kỳ đường nào

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-03 | SECURITY | P0 / S1 | t7a | api | L3; BR-03 | — | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-T8.

**Các bước.**

1. Bằng t7a: tìm tên người gửi, gọi thẻ thống kê, xuất Excel, rà đơn trùng, bảng điều khiển, sổ theo dõi, màn Hồ sơ quá hạn (D-T8 đã quá hạn) và màn Lịch; ở hai màn cuối xem cả vụ việc, vụ án của Tổ 8.
2. Gọi chi tiết, in, tải tệp, lịch sử kết quả của D-T8.
3. Mở đường dẫn D-T8 trên trình duyệt.

**Kết quả mong đợi.**

- Không kết quả nào chứa D-T8 hay vụ việc, vụ án của Tổ 8, số trên thẻ bằng số dòng danh sách của t7a.
- Mọi lệnh ở bước 2 bị 403.
- Trình duyệt hiện câu không có quyền xem và nút về danh sách.

**Lỗi mà kịch bản này bắt.** Một đường đọc quên lọc phạm vi

**Khối tầng sâu.** `access` (xem `uat.json`)


### DVX-01-04 — Đơn do một người của đơn vị tạo thì cả đơn vị thấy và sửa được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-04 | GREEN | P1 / S2 | t7b | web | BR-01; S-03 | QR-01, QR-02 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-7TAO do t7a nhập.

**Các bước.**

1. Đăng nhập t7b, mở D-7TAO.
2. Sửa tóm tắt nội dung, lưu.

**Kết quả mong đợi.**

- Form ở chế độ sửa, đủ ô.
- Lưu thành công; t7t thấy nội dung mới.

**Lỗi mà kịch bản này bắt.** "Do mình tạo" chỉ tính theo từng tài khoản


### DVX-01-05 — Đơn cũ chưa phân đơn vị chỉ ADMIN thấy

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-05 | PERMISSIONS | P0 / S1 | ql | api | BR-04 | — | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-TRONG.

**Các bước.**

1. Hỏi chi tiết và danh sách D-TRONG bằng mọi tài khoản.
2. dp gọi phân công D-TRONG.

**Kết quả mong đợi.**

- Chỉ ql, ql2 thấy.
- dp phân công bị 403.
- d1a, d1b, dp và mọi đơn vị: không có trong danh sách, chi tiết 403.

**Lỗi mà kịch bản này bắt.** Mức Cả tổ hoặc cờ điều phối vẫn mở đơn chưa phân

**Khối tầng sâu.** `access` (xem `uat.json`)


### DVX-01-06 — Chuyển đơn từ Tổ 7 sang Tổ 8 kèm lịch sử

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-06 | GREEN | P0 / S1 | d1b | web | L1; BR-05 | QR-08 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-T7-3; D-7TAO.

**Các bước.**

1. d1b đổi Đơn vị xử lý của D-T7-3 sang Tổ công tác Số 8, lưu.
2. Hỏi bằng t7a, t8a.
3. ql đặt D-7TAO sang Tổ 8, hỏi bằng t7a.
4. Đổi D-T7-3 sang "Phòng PC01 Công an TP Hồ Chí Minh", hỏi bằng t7a, t8a.

**Kết quả mong đợi.**

- t7a không thấy D-T7-3; t8a thấy và có đủ 3 lần báo cáo cũ.
- t7a vẫn thấy D-7TAO.
- Sau bước 4 cả t7a và t8a không thấy D-T7-3.

**Lỗi mà kịch bản này bắt.** Đơn vị cũ còn quyền qua cột tổ được giao


### DVX-01-07 — Đơn được giao: máy chủ từ chối mọi thao tác ngoài nhập kết quả

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-07 | SECURITY | P0 / S1 | t7a | api | BR-06 | — | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-T7; lô xoá gồm D-T7 và D-7TAO.

**Các bước.**

1. Gọi sửa tên người gửi, sửa Đơn vị xử lý, xoá, chuyển thành vụ việc, chuyển thành vụ án, thêm cán bộ.
2. Gọi xoá hàng loạt với lô trên.
3. Đọc lại hai đơn bằng ql.

**Kết quả mong đợi.**

- Mọi lệnh bước 1 bị 403.
- Bước 2 bị từ chối, nêu D-T7; không đơn nào bị xoá.
- Dữ liệu hai đơn không đổi.

**Lỗi mà kịch bản này bắt.** Chỉ ẩn nút ở giao diện

**Khối tầng sâu.** `access` (xem `uat.json`)


### DVX-01-08 — Đơn tự tạo: đơn vị sửa đủ ô, chuyển đổi và xoá được; Tổ 10 thì không

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-08 | GREEN | P1 / S2 | d4t | web | BR-06, BR-20 | QR-01, QR-04 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-4TAO; một đơn nữa do d4t tạo.

**Các bước.**

1. d4t sửa tên người gửi và nội dung D-4TAO, lưu.
2. Chuyển D-4TAO thành vụ việc.
3. Xoá đơn còn lại.
4. t10a mở Đơn thư.

**Kết quả mong đợi.**

- Lưu thành công.
- Vụ việc được tạo.
- Có hỏi xác nhận; đơn rời danh sách.
- t10a không có nút Tạo mới; gọi tạo đơn bị 403.

**Lỗi mà kịch bản này bắt.** Mẫu mới chặn cả đơn tự tạo, hoặc mở lại quyền Tổ 10


### DVX-01-09 — Nút trên danh sách và form đúng với từng đơn

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-09 | GREEN | P1 / S2 | t7a | web | L3; S-01, S-03 | QR-17, QR-27, QR-12, QR-24 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-T7, D-7TAO; cs2a chưa có đơn.

**Các bước.**

1. t7a mở danh sách, so nút của D-T7 và D-7TAO.
2. Lọc theo trạng thái, bấm dòng D-T7.
3. Bấm quay lại.
4. cs2a mở danh sách; rồi tìm "zzz".

**Kết quả mong đợi.**

- D-T7: có Nhập kết quả, Xem, In; không có Sửa, Xoá, Phân công. D-7TAO: đủ nút.
- Form chỉ xem, có câu "Đơn được giao cho đơn vị: chỉ nhập được Kết quả xử lý" và nút Nhập kết quả.
- Danh sách còn nguyên bộ lọc.
- Hai câu khác nhau: chưa có đơn được giao; không tìm thấy.

**Lỗi mà kịch bản này bắt.** Cờ quyền tính theo người, không theo đơn


### DVX-01-10 — Không giả được đơn vị tạo

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-10 | RED | P1 / S2 | t7a | api | BR-01 | — | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Thân yêu cầu có createdTeamId của Đội 4, enteredById của d4t.

**Các bước.**

1. t7a tạo đơn với thân trên.
2. Hỏi bằng d4a và ql.

**Kết quả mong đợi.**

- Đơn vị tạo là Tổ 7, người nhập là t7a, hoặc yêu cầu bị từ chối.
- d4a không thấy đơn.

**Lỗi mà kịch bản này bắt.** Máy chủ tin giá trị do máy khách gửi


### DVX-01-11 — Gộp đơn vị thì đơn theo sang đơn vị đích

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-11 | GREEN | P1 / S2 | ql | web | BR-26 | QR-04, QR-08 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. Tổ thử A và B, A có 2 đơn xử lý, 1 đơn tự tạo, 1 lần báo cáo.

**Dữ liệu.** Gộp A vào B.

**Các bước.**

1. ql gộp A vào B ở màn Tổ.
2. Người của B mở danh sách và lịch sử.
3. Hoàn tác gộp.
4. Làm lại bằng công cụ chuyển hồ sơ, rồi hoàn tác.

**Kết quả mong đợi.**

- B thấy đủ 3 đơn.
- Lần báo cáo cũ vẫn ghi đơn vị A.
- A thấy lại đủ 3 đơn.
- Kết quả như trên.

**Lỗi mà kịch bản này bắt.** Gộp tổ bỏ sót hai cột mới, đơn mồ côi


### DVX-01-12 — Lưu lại đơn cũ ghi BCH Đội 4 không làm mất đơn vị

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-55 | GREEN | P0 / S1 | d1b | web | BR-02 | QR-08 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. ql đăng nhập thay d1b nếu d1b không sửa được.

**Dữ liệu.** D-BCH4.

**Các bước.**

1. Mở D-BCH4, sửa ghi chú, lưu.
2. Hỏi bằng d4a.

**Kết quả mong đợi.**

- Lưu thành công.
- d4a vẫn thấy đơn; ba đơn vị của đơn không đổi.

**Lỗi mà kịch bản này bắt.** Mỗi lần lưu nối lại và gỡ mất đơn vị


### DVX-01-14 — Không lưu được mẫu quyền cho sửa rộng hơn xem

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-65 | GREEN | P1 / S2 | ql | web | BR-06 | QR-05, QR-19 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** Mẫu thử: xem Đơn thư "Đúng tổ", sửa "Đơn do đơn vị tạo".

**Các bước.**

1. Tạo mẫu trên ở màn Phân quyền, lưu.
2. Đổi xem thành "Tổ mình và của mình", lưu.

**Kết quả mong đợi.**

- Bị từ chối, nêu quyền sửa rộng hơn quyền xem.
- Lưu được.

**Lỗi mà kịch bản này bắt.** So mức quyền theo thứ hạng thay vì theo tập đơn


### DVX-01-13 — Đơn cũ giao Tổ 7, nay chọn Tổ 8

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-56 | GREEN | P1 / S2 | ql | api | BR-05 | — | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu vừa nạp. 

**Dữ liệu.** D-CU7.

**Các bước.**

1. ql đặt Đơn vị xử lý Tổ công tác Số 8.
2. Hỏi bằng t7a, t8a.

**Kết quả mong đợi.**

- t7a không thấy.
- t8a thấy.

**Lỗi mà kịch bản này bắt.** Quyền cũ còn sót qua tổ được giao

