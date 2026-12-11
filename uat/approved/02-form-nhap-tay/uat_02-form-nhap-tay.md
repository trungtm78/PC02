# UAT — Form bản ghi và nhập tay (02-form-nhap-tay)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g02.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo SDC-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| SDC-02-01 | AC-11, AC-12 | Form có ba chế độ với tiêu đề đúng cho từng sổ |
| SDC-02-02 | AC-11 | Phím tắt của form và khung lỗi tổng đưa người dùng tới đúng ô sai |
| SDC-02-03 | AC-12 | Số tab của form theo loại hồ sơ: Vụ việc bốn tab, Vụ án năm tab |
| SDC-02-04 | AC-13 | Nhập tay thiếu ô bắt buộc: lỗi hiện cạnh đúng ô, dữ liệu đã nhập còn nguyên |
| SDC-02-05 | AC-13 | Bản ghi mang cờ "Thiếu thông tin" lưu được khi chỉ đổi ô khác |
| SDC-02-06 | AC-14 | Chọn điều luật thì tội danh viết tắt tự điền và phân loại được gợi ý theo mức mặc định |
| SDC-02-07 | AC-15, AC-44 | Ngày hết thời hiệu hiện và đổi ngay trên form trước khi lưu, kèm dòng giải thích |
| SDC-02-08 | AC-16 | Lưu bản ghi nhập tay: có mã theo năm quyết định, về danh sách và dòng mới được tô sáng |
| SDC-02-09 | AC-16 | Bấm F2 hai lần liên tiếp chỉ tạo một bản ghi |
| SDC-02-10 | AC-16 | Mất mạng khi lưu: báo lỗi, dữ liệu trên form còn nguyên, lưu lại không tạo trùng |
| SDC-02-11 | AC-17 | Lưu bản ghi trùng quyết định với bản ghi đã có: được hỏi mở bản ghi cũ hay vẫn lưu |
| SDC-02-12 | AC-18 | Form nhập tay không có ô hồ sơ gốc; sau khi lưu mới có nút Gắn hồ sơ gốc |
| SDC-02-13 | AC-19 | Tab Bị can: thêm, sửa, xoá dòng; họ tên bắt buộc; tên dài không vỡ bố cục |
| SDC-02-14 | AC-19 | Bản ghi gắn Vụ án: chọn bị can từ danh sách đối tượng của chính Vụ án đó |
| SDC-02-15 | AC-20 | Hai người cùng sửa một bản ghi: người lưu sau được báo và không ghi đè |
| SDC-02-16 | AC-21 | Tab Lịch sử liệt kê đủ các việc đã làm với bản ghi theo thời gian, kèm người và lúc |

### SDC-02-01 — Form có ba chế độ với tiêu đề đúng cho từng sổ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-11, AC-12 | GREEN | P1 / S2 | cb1 | web | S-02, S-04 | QR-29, QR-12, QR-17 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu.

**Dữ liệu.** R-TAY-1 (Sổ TĐC), R-DC-1 (Sổ ĐC).

**Các bước.**

1. Đăng nhập tt1. Ở Sổ tạm đình chỉ bấm "+ Tạo mới".
2. Quay lại, mở R-TAY-1 ở chế độ Chi tiết.
3. Bấm "Sửa".
4. Sang Sổ đình chỉ, lặp lại ba bước trên với R-DC-1.

**Kết quả mong đợi.**

- Tiêu đề lần lượt: "Thêm mới bản ghi sổ tạm đình chỉ", "Chi tiết bản ghi sổ tạm đình chỉ", "Cập nhật bản ghi sổ tạm đình chỉ"; ở Sổ ĐC thay bằng "… sổ đình chỉ".
- Mỗi chế độ có thanh nút ở trên và ở dưới với cùng các nút.
- Chế độ Chi tiết: mọi ô chỉ đọc, có dải "Đang xem, bấm Sửa để thay đổi"; bấm Sửa thì các ô mở ra.
- Mọi chế độ đều có đường về danh sách (QR-12).

**Lỗi mà kịch bản này bắt.** Form Sổ ĐC dùng nguyên tiêu đề của Sổ TĐC, hoặc chế độ Chi tiết vẫn cho gõ.


### SDC-02-02 — Phím tắt của form và khung lỗi tổng đưa người dùng tới đúng ô sai

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-11 | UX | P1 / S2 | cb1 | web | S-02 | QR-18, QR-11, QR-04, QR-15 | không |

**Điều kiện đầu.** Đăng nhập tt1.

**Dữ liệu.** Form Thêm mới, loại Vụ việc; chỉ nhập Nội dung = "Thử phím tắt".

**Các bước.**

1. Mở form Thêm mới, chọn loại Vụ việc, gõ Nội dung, để trống các ô bắt buộc khác.
2. Bấm F2.
3. Bấm vào dòng lỗi thứ hai trong khung lỗi tổng.
4. Bấm Shift+Enter hai lần.
5. Bấm Esc; ở hộp hỏi chọn ở lại.
6. Bấm F8.
7. Bấm Esc khi form đã trống.

**Kết quả mong đợi.**

- F2 không lưu; phía trên form hiện khung lỗi tổng liệt kê từng ô thiếu, con trỏ nhảy tới ô lỗi đầu tiên.
- Bấm một dòng trong khung lỗi đưa tới đúng ô đó, kể cả khi ô nằm ở tab khác.
- Shift+Enter đưa con trỏ tới ô lỗi kế tiếp, lần hai tới ô sau nữa.
- Esc khi đã có thay đổi thì hỏi lại trước khi rời; chọn ở lại thì Nội dung đã gõ còn nguyên.
- F8 làm trống mọi ô đã nhập.
- Esc khi không có thay đổi thì về danh sách ngay, không hỏi.

**Lỗi mà kịch bản này bắt.** Khung lỗi tổng không nhảy sang tab chứa ô lỗi nên người dùng không tìm ra ô sai.


### SDC-02-03 — Số tab của form theo loại hồ sơ: Vụ việc bốn tab, Vụ án năm tab

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-12 | GREEN | P1 / S2 | cb1 | web | S-02 | QR-29 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu.

**Dữ liệu.** R-DO-1 (Vụ việc), R-VA-2BC (Vụ án).

**Các bước.**

1. Đăng nhập cb1, mở R-DO-1 ở chế độ Chi tiết, đọc tên các tab.
2. Mở R-VA-2BC ở chế độ Chi tiết, đọc tên các tab, bấm tab Bị can.
3. Mở form Thêm mới, chọn loại Vụ việc rồi đổi sang Vụ án.

**Kết quả mong đợi.**

- R-DO-1 có bốn tab: Thông tin chung, Quyết định và căn cứ, Thời hiệu và rà soát, Lịch sử; không có tab Bị can.
- R-VA-2BC có năm tab, thêm tab Bị can giữa "Quyết định và căn cứ" và "Thời hiệu và rà soát"; tab Bị can liệt kê 2 bị can.
- Ở form Thêm mới, tab Bị can chỉ xuất hiện khi loại là Vụ án; đổi loại không xoá các ô chung đã nhập (QR-11).

**Lỗi mà kịch bản này bắt.** Tab Bị can hiện cả ở bản ghi Vụ việc.


### SDC-02-04 — Nhập tay thiếu ô bắt buộc: lỗi hiện cạnh đúng ô, dữ liệu đã nhập còn nguyên

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-13 | RED | P1 / S2 | cb1 | web | S-02 | QR-18, QR-11, QR-05 | không |

**Điều kiện đầu.** Đăng nhập cb1.

**Dữ liệu.** Sáu ô bắt buộc: loại hồ sơ, điều luật, nội dung, số QĐ, ngày QĐ, đơn vị lưu giữ. Bộ giá trị đủ: Vụ việc; một điều luật trong danh mục; Nội dung "Trộm cắp xe máy tại hẻm 12"; số QĐ "105/QĐ"; ngày QĐ 02/06/2026; đơn vị T1; ghi chú "sổ giấy quyển 3".

**Các bước.**

1. Mở form Thêm mới, nhìn nhãn các ô trước khi gõ gì.
2. Lặp sáu lần: nhập đủ bộ giá trị trừ đúng một ô bắt buộc, bấm F2, đọc kết quả, rồi F8 làm trống.
3. Lần cuối: để trống cả số QĐ và ngày QĐ, bấm F2; sau đó nhập hai ô còn thiếu và bấm F2.

**Kết quả mong đợi.**

- Sáu ô bắt buộc có dấu * ngay từ đầu; các ô khác (cán bộ quản lý, tình trạng hồ sơ, ghi chú…) không có dấu *.
- Mỗi lần thiếu một ô: không có bản ghi nào được tạo; lời lỗi bằng tiếng Việt hiện ngay cạnh đúng ô thiếu và trong khung lỗi tổng; các ô đã nhập (kể cả Ghi chú) còn nguyên.
- Lần cuối: hai lỗi cạnh hai ô; nhập bù rồi F2 thì lưu được, không phải nhập lại ô nào khác.
- Sau cả lượt, danh sách chỉ có thêm đúng một bản ghi.

**Lỗi mà kịch bản này bắt.** Máy chủ nhận bản ghi nhập tay thiếu ô bắt buộc, hoặc form xoá sạch dữ liệu khi báo lỗi.


### SDC-02-05 — Bản ghi mang cờ "Thiếu thông tin" lưu được khi chỉ đổi ô khác

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-13 | EDGE | P1 / S2 | cb1 | web | S-02 | QR-01, QR-11 | không |

**Điều kiện đầu.** Có một bản ghi nguồn "Từ Vụ việc" của T1 mang cờ "Thiếu thông tin": thiếu Nội dung và thiếu Điều luật (sinh từ đường API cũ).

**Dữ liệu.** Ghi chú mới: "đã đối chiếu sổ giấy"; Tình trạng hồ sơ: Kiểm diện.

**Các bước.**

1. Đăng nhập cb1, lọc "Thiếu thông tin", mở bản ghi đó, bấm Sửa.
2. Chỉ đổi Ghi chú và Tình trạng hồ sơ, bấm F2.
3. Mở lại, bấm Sửa; gõ Nội dung "abc" rồi xoá trống ô Nội dung, bấm F2.
4. Gõ Nội dung "Cố ý gây thương tích tại quán ăn", bấm F2.

**Kết quả mong đợi.**

- Bước 2 lưu được, có thông báo đã lưu; bản ghi vẫn mang cờ "Thiếu thông tin".
- Bước 3 bị chặn với lỗi cạnh ô Nội dung (ô người dùng vừa đổi thì bị ép); ô Điều luật chưa đụng tới không bị báo lỗi.
- Bước 4 lưu được; Nội dung mới hiện ở danh sách.

**Lỗi mà kịch bản này bắt.** Sửa một bản ghi sinh từ hồ sơ gốc bị chặn vĩnh viễn vì các ô nó chưa từng có.


### SDC-02-06 — Chọn điều luật thì tội danh viết tắt tự điền và phân loại được gợi ý theo mức mặc định

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-14 | GREEN | P1 / S2 | cb1 | web | S-02, M-06 | QR-09, QR-20, QR-23 | không |

**Điều kiện đầu.** Trong danh mục điều luật, quản trị đã đặt mức mặc định "Nghiêm trọng" cho điều luật A; điều luật B để trống mức mặc định.

**Dữ liệu.** Điều luật A (có mức mặc định Nghiêm trọng), điều luật B (không có).

**Các bước.**

1. Đăng nhập cb1, mở form Thêm mới loại Vụ việc.
2. Ở ô Điều luật gõ một phần tên không dấu của điều luật A, chọn A.
3. Đổi ô Phân loại sang "Rất nghiêm trọng".
4. Đổi Điều luật sang B.
5. Lưu với đủ ô bắt buộc, mở lại bản ghi.

**Kết quả mong đợi.**

- Ô Điều luật là ô gõ-để-tìm, gõ không dấu ra A.
- Chọn A: ô "Tội danh (viết tắt)" tự điền theo A; ô Phân loại được gợi ý "Nghiêm trọng" và vẫn sửa được.
- Người dùng đổi Phân loại sang "Rất nghiêm trọng" được.
- Chọn B: Tội danh viết tắt đổi theo B; vì B không có mức mặc định nên Phân loại không bị gợi ý đè, giá trị người dùng đã chọn còn nguyên.
- Mở lại: Điều luật, Tội danh, Phân loại đúng như lúc lưu.

**Lỗi mà kịch bản này bắt.** Gợi ý phân loại ghi đè lựa chọn của người dùng mỗi lần đổi điều luật.


### SDC-02-07 — Ngày hết thời hiệu hiện và đổi ngay trên form trước khi lưu, kèm dòng giải thích

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-15, AC-44 | GREEN | P1 / S2 | cb1 | web | S-02 | QR-21, QR-30 | không |

**Điều kiện đầu.** Đăng nhập cb1.

**Dữ liệu.** Phân loại Nghiêm trọng, ngày xảy ra 08/03/2018; sau đó đổi phân loại Rất nghiêm trọng.

**Các bước.**

1. Mở form Thêm mới loại Vụ việc; chưa nhập gì, nhìn vùng thời hiệu.
2. Chọn Phân loại = Nghiêm trọng.
3. Nhập Ngày xảy ra 08/03/2018.
4. Đổi Phân loại = Rất nghiêm trọng.
5. Xoá Ngày xảy ra.

**Kết quả mong đợi.**

- Khi chưa đủ dữ liệu: hiện "Chưa đủ dữ liệu để tính".
- Chỉ có phân loại, chưa có ngày nào: vẫn "Chưa đủ dữ liệu để tính".
- Đủ hai ô: hiện ngay "08/03/2028" kèm dòng "Ngày xảy ra 08/03/2018 + 10 năm", chưa cần bấm lưu.
- Đổi sang Rất nghiêm trọng: đổi ngay thành "08/03/2033" và "… + 15 năm".
- Xoá ngày xảy ra (không có ngày tiếp nhận): trở lại "Chưa đủ dữ liệu để tính".

**Lỗi mà kịch bản này bắt.** Thời hiệu chỉ được tính sau khi lưu nên người nhập không thấy trước hệ quả.


### SDC-02-08 — Lưu bản ghi nhập tay: có mã theo năm quyết định, về danh sách và dòng mới được tô sáng

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-16 | E2E | P1 / S2 | cb1 | web | S-02 → S-01 | QR-01, QR-02, QR-13, QR-08 | không |

**Điều kiện đầu.** Đăng nhập cb1; ghi lại số trên thẻ "Đang hiệu lực" và "Chưa gắn hồ sơ gốc".

**Dữ liệu.** Bản ghi 1: Vụ việc, điều luật A, Nội dung "Cướp giật dây chuyền trên đường Lê Lợi", số QĐ "311/QĐ", ngày QĐ 14/09/2026, đơn vị T1. Bản ghi 2: như trên nhưng số QĐ "47", ngày QĐ 11/01/2000.

**Các bước.**

1. Bấm Alt+N, nhập bản ghi 1, bấm F2.
2. Đọc thông báo và danh sách.
3. Mở bản ghi vừa tạo, đọc Nguồn và trạng thái.
4. Tạo tiếp bản ghi 2.

**Kết quả mong đợi.**

- Thông báo "Đã lưu bản ghi TDC-2026-…" (5 chữ số); màn hình về danh sách, không đứng lại ở form trống.
- Dòng mới hiện trong danh sách và được tô sáng mà không cần tải lại trang.
- Thẻ "Đang hiệu lực" và "Chưa gắn hồ sơ gốc" mỗi thẻ tăng 1 ngay.
- Bản ghi có Nguồn "Nhập tay", trạng thái "Đang hiệu lực", Lần thứ 1.
- Bản ghi 2 có mã TDC-2000-… (năm lấy theo ngày QĐ, không theo năm tạo); mã của hai bản ghi khác nhau.

**Lỗi mà kịch bản này bắt.** Mã lấy năm hiện tại thay vì năm của quyết định, hoặc dòng mới chỉ hiện sau khi tải lại.


### SDC-02-09 — Bấm F2 hai lần liên tiếp chỉ tạo một bản ghi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-16 | RED | P1 / S2 | cb1 | web | S-02 | QR-03 | không |

**Điều kiện đầu.** Đăng nhập cb1.

**Dữ liệu.** Bản ghi hợp lệ với số QĐ "909/QĐ-TEST", ngày QĐ 01/10/2026, đơn vị T1.

**Các bước.**

1. Nhập đủ form Thêm mới.
2. Bấm F2 hai lần thật nhanh (và bấm nút Lưu thêm một lần ngay sau).
3. Về danh sách, tìm "909/QĐ-TEST".

**Kết quả mong đợi.**

- Sau lần bấm đầu, nút Lưu bị vô hiệu và có dấu đang chạy.
- Danh sách có đúng một bản ghi với số QĐ "909/QĐ-TEST"; chỉ một mã được cấp.
- Không hiện hộp hỏi trùng QĐ (lần bấm thứ hai không được xử lý như một lần lưu mới).

**Lỗi mà kịch bản này bắt.** Bấm đúp tạo hai bản ghi cùng quyết định với hai mã khác nhau.


### SDC-02-10 — Mất mạng khi lưu: báo lỗi, dữ liệu trên form còn nguyên, lưu lại không tạo trùng

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-16 | RED | P1 / S2 | cb1 | web | S-02 | QR-11, QR-05, QR-28 | không |

**Điều kiện đầu.** Đăng nhập cb1.

**Dữ liệu.** Bản ghi hợp lệ với số QĐ "910/QĐ-TEST", ngày QĐ 01/10/2026, đơn vị T1.

**Các bước.**

1. Nhập đủ form Thêm mới.
2. Cắt kết nối mạng của trình duyệt, bấm F2.
3. Nối lại mạng, bấm F2.
4. Về danh sách, tìm "910/QĐ-TEST".

**Kết quả mong đợi.**

- Khi mất mạng: thông báo bằng tiếng Việt nói không lưu được vì mất kết nối và mời thử lại; không hiện mã lỗi trần.
- Mọi ô trên form còn nguyên, nút Lưu bấm lại được.
- Sau khi nối mạng, F2 lưu thành công.
- Danh sách có đúng một bản ghi với số QĐ đó.

**Lỗi mà kịch bản này bắt.** Form bị xoá trắng sau lỗi mạng, hoặc lần lưu lại sinh bản ghi thứ hai.

**Có gieo lỗi / giả lập.** Phải cắt kết nối của trình duyệt đúng lúc bấm lưu; máy chủ và cơ sở dữ liệu vẫn là thật


### SDC-02-11 — Lưu bản ghi trùng quyết định với bản ghi đã có: được hỏi mở bản ghi cũ hay vẫn lưu

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-17 | DECISION | P1 / S2 | cb1 | web | S-02 | QR-19, QR-21, QR-14 | không |

**Điều kiện đầu.** R-TAY-1 đang có: số QĐ "22/QĐ", ngày QĐ 03/03/2026, đơn vị T1, loại Vụ việc.

**Dữ liệu.** Bản ghi mới: loại Vụ việc, số QĐ " 22/qđ " (có khoảng trắng, viết thường), ngày QĐ 03/03/2026, đơn vị T1. Biến thể không trùng: cùng số và ngày nhưng đơn vị T1N; cùng số, đơn vị nhưng ngày 04/03/2026.

**Các bước.**

1. Đăng nhập tt1, nhập bản ghi mới ở cột Dữ liệu, bấm F2.
2. Ở hộp hỏi chọn "Mở bản ghi đã có".
3. Quay lại nhập lại như bước 1, bấm F2, chọn "Vẫn lưu".
4. Nhập biến thể đơn vị T1N, bấm F2.
5. Nhập biến thể ngày 04/03/2026, bấm F2.

**Kết quả mong đợi.**

- Bước 1: hộp hỏi nêu mã của R-TAY-1 ("Bản ghi TDC-… đã có QĐ này. Mở bản ghi đó hay vẫn lưu?"); chưa có gì được tạo.
- "Mở bản ghi đã có" mở đúng R-TAY-1.
- "Vẫn lưu" tạo bản ghi mới với mã riêng; R-TAY-1 không đổi.
- Hai biến thể (khác đơn vị lưu giữ, khác ngày QĐ) lưu thẳng, không có hộp hỏi.

**Lỗi mà kịch bản này bắt.** So trùng phân biệt hoa thường và khoảng trắng nên " 22/qđ " lọt qua, hoặc so trùng bỏ qua đơn vị lưu giữ.


### SDC-02-12 — Form nhập tay không có ô hồ sơ gốc; sau khi lưu mới có nút Gắn hồ sơ gốc

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-18 | GREEN | P1 / S2 | cb1 | web | S-02 → S-09 | QR-20, QR-17 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu. VV-TDC-CU là Vụ việc đang TĐC của T1 chưa có bản ghi sổ; VV-XM-1 đang xác minh; có Vụ việc đang TĐC của T2.

**Dữ liệu.** R-TAY-1 (Vụ việc, chưa gắn).

**Các bước.**

1. Đăng nhập cb1, mở form Thêm mới, xem hết bốn tab.
2. Mở R-TAY-1 ở chế độ Chi tiết.
3. Bấm "Gắn hồ sơ gốc", gõ vào ô chọn mã của VV-TDC-CU, rồi mã của VV-XM-1, rồi mã Vụ việc TĐC của T2, rồi mã của VA-TDC-CU.
4. Đóng hộp thoại không chọn gì.

**Kết quả mong đợi.**

- Form Thêm mới không có ô nào để chọn hồ sơ gốc.
- Bản ghi đã lưu có nút "Gắn hồ sơ gốc".
- Ô chọn là ô gõ-để-tìm và chỉ ra VV-TDC-CU. VV-XM-1 (không ở TĐC), Vụ việc của T2 (ngoài phạm vi sửa) và VA-TDC-CU (khác loại) không xuất hiện.
- Đóng hộp thoại thì bản ghi không đổi.

**Lỗi mà kịch bản này bắt.** Ô chọn hồ sơ liệt kê mọi hồ sơ, kể cả hồ sơ không ở TĐC hoặc của tổ khác.


### SDC-02-13 — Tab Bị can: thêm, sửa, xoá dòng; họ tên bắt buộc; tên dài không vỡ bố cục

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-19 | GREEN | P1 / S2 | cb1 | web | S-02 | QR-18, QR-31, QR-04, QR-02 | không |

**Điều kiện đầu.** R-XL-VA (Vụ án, chưa gắn, 3 bị can).

**Dữ liệu.** Bị can mới: họ tên 60 ký tự "Nguyễn Hoàng Phương Thảo Trần Lê Bảo Ngọc Đặng Thị Minh Khuê A", năm sinh 1987, QĐ khởi tố bị can "15/QĐ-KTBC" ngày 02/02/2020, QĐ TĐC bị can "31/QĐ" ngày 05/06/2020.

**Các bước.**

1. Đăng nhập cb1, mở R-XL-VA, bấm Sửa, sang tab Bị can.
2. Thêm một dòng, để trống Họ tên, nhập năm sinh 1987, bấm F2.
3. Nhập họ tên và các ô ở cột Dữ liệu, bấm F2.
4. Mở lại, sửa năm sinh của dòng vừa thêm thành 1988, F2.
5. Mở lại, xoá dòng bị can thứ nhất, F2.
6. Về danh sách, đọc ô Số bị can và bấm vào nó.

**Kết quả mong đợi.**

- Cột Họ tên có dấu *; lưu thiếu họ tên bị chặn với lỗi cạnh ô của đúng dòng đó.
- Sau bước 3, tab có 4 dòng; dòng mới giữ đủ sáu giá trị đã nhập, họ tên 60 ký tự hiện đủ, không đè sang cột khác.
- Sửa năm sinh được lưu.
- Sau khi xoá và lưu, tab còn 3 dòng; ba dòng còn lại không đổi.
- Ô Số bị can ở danh sách là 3 và danh sách bấm ra khớp tab Bị can.

**Lỗi mà kịch bản này bắt.** Sửa một dòng bị can làm mất các dòng khác, hoặc cột Số bị can không cập nhật.


### SDC-02-14 — Bản ghi gắn Vụ án: chọn bị can từ danh sách đối tượng của chính Vụ án đó

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-19 | GREEN | P1 / S2 | cb1 | web | S-02 | QR-09, QR-20 | không |

**Điều kiện đầu.** R-VA-0BC gắn Vụ án VA-0BC; quản trị dữ liệu thử vừa thêm 2 đối tượng vào VA-0BC. VA-DT-1 là Vụ án khác có đối tượng riêng.

**Dữ liệu.** Hai đối tượng của VA-0BC.

**Các bước.**

1. Đăng nhập cb1, mở R-VA-0BC, bấm Sửa, sang tab Bị can.
2. Bấm thêm dòng, mở ô chọn bị can, gõ một phần tên không dấu.
3. Chọn một đối tượng, lưu.

**Kết quả mong đợi.**

- Ô chọn bị can là ô gõ-để-tìm và chỉ liệt kê 2 đối tượng của VA-0BC, không có đối tượng của VA-DT-1.
- Chọn xong thì họ tên và năm sinh được điền sẵn theo đối tượng, không phải gõ lại.
- Sau khi lưu, tab Bị can có 1 dòng và dòng "Chưa xác định bị can" không còn.

**Lỗi mà kịch bản này bắt.** Ô chọn bị can liệt kê đối tượng của mọi vụ án.


### SDC-02-15 — Hai người cùng sửa một bản ghi: người lưu sau được báo và không ghi đè

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-20 | RED | P1 / S2 | cb1 | web | S-02 | QR-05, QR-11 | không |

**Điều kiện đầu.** R-TAY-1; hai trình duyệt riêng, một đăng nhập cb1, một đăng nhập tt1.

**Dữ liệu.** cb1 đổi Ghi chú thành "ghi chú của cb1"; tt1 đổi Tình trạng hồ sơ thành "Mất".

**Các bước.**

1. Cả hai mở R-TAY-1 và bấm Sửa.
2. cb1 đổi Ghi chú, bấm F2.
3. tt1 đổi Tình trạng hồ sơ, bấm F2.
4. tt1 bấm nút tải lại trong thông báo, rồi đổi lại Tình trạng hồ sơ và lưu.

**Kết quả mong đợi.**

- cb1 lưu thành công.
- tt1 nhận thông báo "Bản ghi đã được người khác thay đổi" kèm nút tải lại; không có gì của tt1 được ghi.
- Sau khi tải lại, tt1 thấy Ghi chú "ghi chú của cb1" còn nguyên.
- Lần lưu thứ hai của tt1 thành công; bản ghi có cả hai thay đổi.

**Lỗi mà kịch bản này bắt.** Người lưu sau ghi đè lặng lẽ lên thay đổi của người lưu trước.


### SDC-02-16 — Tab Lịch sử liệt kê đủ các việc đã làm với bản ghi theo thời gian, kèm người và lúc

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-21 | GREEN | P1 / S2 | cb1 | web | S-02 | QR-30, QR-32 | không |

**Điều kiện đầu.** Dùng một bản ghi nhập tay mới của T1 (cb1 tạo). Sau đó lần lượt: cb1 sửa Ghi chú; tt1 sửa tay thời hiệu từ 10/10/2030 thành 10/10/2031 với lý do "theo kết luận của VKS"; cb1 ghi nhận rà soát; cb1 gắn vào VV-TDC-CU; cb1 phục hồi; cb1 lưu trữ.

**Dữ liệu.** Chuỗi bảy việc ở cột Điều kiện đầu.

**Các bước.**

1. Đăng nhập cb1, mở bản ghi, sang tab Lịch sử.
2. Đọc từng dòng từ trên xuống.
3. Đăng nhập ld, mở cùng bản ghi, sang tab Lịch sử.

**Kết quả mong đợi.**

- Có đủ các dòng: tạo; sửa (nêu ô Ghi chú); sửa thời hiệu (10/10/2030 → 10/10/2031, lý do "theo kết luận của VKS"); rà soát; gắn hồ sơ gốc; phục hồi; lưu trữ.
- Mỗi dòng có tên người làm và ngày giờ theo giờ Việt Nam; thứ tự theo thời gian.
- Dòng sửa thời hiệu ghi tt1, các dòng khác ghi cb1.
- Loại việc hiện bằng chữ tiếng Việt, không phải mã.
- ld (chỉ có quyền xem) đọc được cùng nội dung.

**Lỗi mà kịch bản này bắt.** Lịch sử chỉ ghi "đã sửa" mà không nói ô nào, hoặc thiếu giá trị cũ và lý do khi sửa thời hiệu.

