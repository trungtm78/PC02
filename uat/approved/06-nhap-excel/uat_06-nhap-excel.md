# UAT — Nhập Excel (06-nhap-excel)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g06.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo SDC-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| SDC-06-01 | AC-56 | "Tải tệp mẫu" trả tệp ba sheet đúng bố cục tệp của chủ dự án |
| SDC-06-02 | AC-57 | Nhập đúng tệp mẫu gốc của chủ dự án: xem trước hiểu đúng từng ô |
| SDC-06-03 | AC-57 | Các dạng ô "số ↵ ngày" và ô ngày được đọc đúng |
| SDC-06-04 | AC-58 | Ô ngày hết thời hiệu trong tệp không được tin: hệ thống tự tính và cảnh báo khi lệch |
| SDC-06-05 | AC-59 | Lỗi chặn theo dòng: mỗi loại nêu đúng ô và cách sửa |
| SDC-06-06 | AC-59 | Thiếu số QĐ và cán bộ không khớp tài khoản nào chỉ là cảnh báo: vẫn nhập được, bản ghi mang cờ |
| SDC-06-07 | AC-60 | Có lỗi chặn: nút Xác nhận vô hiệu kèm lý do; gọi thẳng lệnh xác nhận vẫn bị từ chối, không dòng nào được ghi |
| SDC-06-08 | AC-61 | Dòng trùng bản ghi đang hiệu lực: phải chọn Bỏ qua hoặc Cập nhật; Cập nhật chỉ ghi ô có giá trị |
| SDC-06-09 | AC-61 | Dòng trùng bản ghi đã kết thúc: lựa chọn là Bỏ qua hoặc Tạo bản ghi mới, bản ghi cũ không đổi |
| SDC-06-10 | AC-61, AC-111 | Dòng trùng bản ghi ngoài phạm vi người nhập: chỉ có lời báo và Bỏ qua, không lộ nội dung |
| SDC-06-11 | AC-62 | Xác nhận nhập: kết quả nêu số thêm, cập nhật, bỏ qua và danh sách lọc theo lượt nhập |
| SDC-06-12 | AC-62 | Lỗi ở dòng cuối lúc xác nhận thì không dòng nào được ghi |
| SDC-06-13 | AC-63 | Mã xem trước dùng một lần và chỉ người tạo dùng được |
| SDC-06-14 | AC-63 | Mã xem trước hết hạn sau 30 phút, kèm lời mời tải lại tệp |
| SDC-06-15 | AC-64 | Tệp không hợp lệ bị từ chối với lý do bằng lời |
| SDC-06-16 | AC-65 | "Lịch sử nhập" liệt kê từng lượt và bấm ra đúng bản ghi của lượt đó |
| SDC-06-17 | AC-66 | Sheet Vụ án có nhiều dòng cùng vụ khác bị can: gộp thành một bản ghi nhiều bị can |
| SDC-06-18 | AC-99 | Hộp thoại nhập: chọn sheet, "Áp cho mọi dòng trùng", và tải tệp lỗi là tệp gốc thêm cột "Lỗi" |
| SDC-06-19 | AC-100 | Gọi xem trước nhập quá 10 lần trong một phút bị từ chối với lời "thử lại sau" |
| SDC-06-20 | AC-63 | Hai yêu cầu xác nhận đồng thời chỉ một thành công; bản xem trước còn dùng được sau khi máy chủ khởi động lại |

### SDC-06-01 — "Tải tệp mẫu" trả tệp ba sheet đúng bố cục tệp của chủ dự án

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-56 | GREEN | P1 / S2 | cb1 | web | S-05 | QR-17, QR-29 | không |

**Điều kiện đầu.** Đăng nhập tt1. Có sẵn tệp F-GOC để so.

**Dữ liệu.** Tệp mẫu tải về; F-GOC.

**Các bước.**

1. Mở Sổ tạm đình chỉ, bấm "Nhập từ Excel", bấm "Tải tệp mẫu".
2. Mở tệp, đọc tên sheet, hai dòng tiêu đề và các ô gộp của từng sheet; so với F-GOC.
3. Bấm vào một ô của cột Phân loại.
4. Điền 1 dòng hợp lệ vào sheet Vụ việc TĐC của chính tệp mẫu, nhập thử tới bước xem trước.

**Kết quả mong đợi.**

- Tệp là .xlsx có đúng ba sheet: Vụ việc TĐC, Vụ án TĐC, Vụ án ĐC.
- Hai sheet TĐC có tiêu đề hai dòng và các ô gộp trùng với F-GOC (cùng tên cột, cùng thứ tự).
- Sheet Vụ án ĐC dựng theo sheet Vụ án TĐC: "QĐ TĐC" thành "QĐ đình chỉ", không có cột QĐ TĐC bị can.
- Cột Phân loại có sẵn danh sách chọn bốn mức.
- Tệp mẫu vừa tải, sau khi điền 1 dòng, được bước xem trước đọc không lỗi.

**Lỗi mà kịch bản này bắt.** Tệp mẫu tải về lệch tiêu đề với bộ đọc nên chính tệp mẫu cũng bị từ chối.


### SDC-06-02 — Nhập đúng tệp mẫu gốc của chủ dự án: xem trước hiểu đúng từng ô

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-57 | E2E | P1 / S2 | tt1 | web | L4; S-05 | QR-21, QR-30, QR-06 | không |

**Điều kiện đầu.** F-GOC (2 dòng mỗi sheet). Trước khi chạy, người chạy mở F-GOC và chép tay giá trị từng ô của 2 dòng mỗi sheet ra bảng đối chiếu; đổi tên tổ trong tệp thành tên T1 nếu tệp gốc ghi tổ không có trong môi trường thử.

**Dữ liệu.** F-GOC; bảng đối chiếu chép tay.

**Các bước.**

1. Đăng nhập tt1, mở "Nhập từ Excel", chọn F-GOC, chọn sheet Vụ việc TĐC.
2. Đọc bảng xem trước, so từng ô với bảng đối chiếu.
3. Lặp lại với sheet Vụ án TĐC.
4. Xác nhận nhập sheet Vụ việc TĐC, mở một bản ghi vừa nhập.

**Kết quả mong đợi.**

- Mỗi dòng của tệp ra một dòng xem trước; mỗi ô có giá trị trùng bảng đối chiếu.
- Ô "47 ↵ 11/01/2000" được tách thành số QĐ "47" và ngày 11/01/2000.
- Giá trị của cột "Ngày tiếp nhận nguồn tin/ Ngày xảy ra" nằm ở ô Ngày xảy ra; Ngày tiếp nhận để trống.
- Sheet Vụ án: bị can, năm sinh, QĐ khởi tố bị can, QĐ TĐC bị can vào đúng cột.
- Bản ghi đã nhập có Nguồn "Excel" và các ô đúng như xem trước; mã theo năm của ngày QĐ (TDC-2000-… cho QĐ ngày 11/01/2000).

**Lỗi mà kịch bản này bắt.** Bộ đọc lệch một cột so với tệp thật của chủ dự án.


### SDC-06-03 — Các dạng ô "số ↵ ngày" và ô ngày được đọc đúng

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-57 | EP | P1 / S2 | tt1 | web | S-05 | QR-05, QR-30 | không |

**Điều kiện đầu.** Một tệp theo mẫu, sheet Vụ việc TĐC, 6 dòng của T1, mỗi dòng một dạng ô QĐ TĐC.

**Dữ liệu.** Dòng 1: "47 ↵ 11/01/2000". Dòng 2: "↵ 26/7/1999" (chỉ có ngày). Dòng 3: số "1949A/QĐ-ĐTTH" ↵ ngày kiểu Excel (ô định dạng ngày) 26/07/1999. Dòng 4: "105/QĐ ↵ 02/06/2026" dạng chữ dd/mm/yyyy. Dòng 5: "88 ↵ 31/02/2020". Dòng 6: "99 ↵ ngày mười tháng ba".

**Các bước.**

1. Đăng nhập tt1, nhập tệp, sheet Vụ việc TĐC, xem trước.
2. Đọc số QĐ, ngày QĐ và trạng thái của từng dòng.

**Kết quả mong đợi.**

- Dòng 1: số "47", ngày 11/01/2000.
- Dòng 2: số QĐ trống, ngày 26/07/1999; dòng mang cảnh báo vàng "Thiếu QĐ", không phải lỗi chặn.
- Dòng 3: số "1949A/QĐ-ĐTTH", ngày 26/07/1999.
- Dòng 4: số "105/QĐ", ngày 02/06/2026.
- Dòng 5 và 6: lỗi chặn đỏ ở ô đó, lời báo nói ngày không đọc được và nêu cách ghi đúng (dd/mm/yyyy).
- Ngày hiện dạng dd/mm/yyyy, không bị đảo ngày–tháng.

**Lỗi mà kịch bản này bắt.** Ô "26/7/1999" bị đọc thành 07/26 hoặc ngày kiểu Excel bị lệch một ngày.


### SDC-06-04 — Ô ngày hết thời hiệu trong tệp không được tin: hệ thống tự tính và cảnh báo khi lệch

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-58 | RED | P1 / S2 | tt1 | web | S-05 | QR-21, QR-06 | không |

**Điều kiện đầu.** Tệp theo mẫu, 2 dòng của T1.

**Dữ liệu.** Dòng 1: Nghiêm trọng, ngày xảy ra 08/03/2018, ô thời hiệu trong tệp ghi 08/03/2030. Dòng 2: Ít nghiêm trọng, ngày xảy ra 10/10/2022, ô thời hiệu ghi 10/10/2027.

**Các bước.**

1. Đăng nhập tt1, nhập tệp, xem trước.
2. Đọc cột thời hiệu và cảnh báo của hai dòng.
3. Xác nhận nhập, mở hai bản ghi.

**Kết quả mong đợi.**

- Dòng 1: thời hiệu hiểu là 08/03/2028; có cảnh báo vàng nêu cả hai giá trị (tệp ghi 08/03/2030, hệ thống tính 08/03/2028).
- Dòng 2: 10/10/2027, không cảnh báo.
- Cảnh báo không chặn: nút Xác nhận vẫn bấm được.
- Sau khi nhập, bản ghi 1 có ngày hết thời hiệu 08/03/2028 với cách tính theo ngày xảy ra, không phải "sửa tay".

**Lỗi mà kịch bản này bắt.** Ngày thời hiệu sai trong sổ Excel cũ được nhập nguyên vào hệ thống.


### SDC-06-05 — Lỗi chặn theo dòng: mỗi loại nêu đúng ô và cách sửa

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-59 | EP | P1 / S2 | tt1 | web | S-05 | QR-05, QR-18, QR-19 | không |

**Điều kiện đầu.** Hệ thống có hai tài khoản cùng họ tên "Nguyễn Văn An". Tệp theo mẫu, sheet Vụ việc TĐC, 10 dòng; dòng 1 hợp lệ, mỗi dòng 2–10 chứa đúng một lỗi.

**Dữ liệu.** Dòng 2: thiếu Nội dung. Dòng 3: thiếu Đơn vị lưu giữ. Dòng 4: ngày QĐ "32/13/2020". Dòng 5: Phân loại "Hơi nghiêm trọng". Dòng 6: điều luật "Điều 999" không có trong danh mục. Dòng 7: Đơn vị lưu giữ "Tổ công tác Số 1A". Dòng 8: Đơn vị lưu giữ T2 (ngoài phạm vi ghi của tt1). Dòng 9: cán bộ "Nguyễn Văn An". Dòng 10: trùng số QĐ, ngày QĐ, đơn vị với dòng 1.

**Các bước.**

1. Đăng nhập tt1, nhập tệp, xem trước.
2. Đọc lỗi của từng dòng và dòng tổng kết của bảng xem trước.

**Kết quả mong đợi.**

- Dòng 1 không lỗi.
- Dòng 2–9 mỗi dòng có lỗi chặn màu đỏ nêu đúng tên cột bằng tiếng Việt và việc phải làm; dòng 10 bị báo lỗi chặn vì trùng dòng 1.
- Dòng 7: nói tên tổ không khớp tổ nào. Dòng 8: nói đơn vị ngoài phạm vi được nhập của người nhập. Dòng 9: nói tên khớp nhiều người và nêu hai tài khoản. Dòng 10: nói trùng với dòng 1 trong cùng tệp.
- Bảng xem trước nêu tổng số dòng lỗi chặn; nút "Xác nhận nhập" bị vô hiệu.
- Lỗi báo theo số dòng của tệp Excel để người dùng tìm lại được.

**Lỗi mà kịch bản này bắt.** Một loại lỗi không bị bắt ở xem trước và làm hỏng cả lô lúc xác nhận với thông báo kỹ thuật.


### SDC-06-06 — Thiếu số QĐ và cán bộ không khớp tài khoản nào chỉ là cảnh báo: vẫn nhập được, bản ghi mang cờ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-59 | EDGE | P1 / S2 | tt1 | web | S-05; S-01 | QR-21, QR-07 | không |

**Điều kiện đầu.** Tệp theo mẫu, 3 dòng của T1.

**Dữ liệu.** Dòng 1: không có số QĐ, có ngày QĐ. Dòng 2: cán bộ "Lê Thị Đã Nghỉ" (không khớp tài khoản nào). Dòng 3: để trống cán bộ quản lý.

**Các bước.**

1. Đăng nhập tt1, nhập tệp, xem trước.
2. Xác nhận nhập.
3. Ở danh sách bật lần lượt bộ lọc "Thiếu QĐ" và "Chưa gán cán bộ hoặc cán bộ đã ngừng".
4. Mở bản ghi của dòng 2.

**Kết quả mong đợi.**

- Dòng 1 và 2 có cảnh báo vàng, không có lỗi đỏ; nút Xác nhận bấm được.
- Kết quả "Đã thêm 3, cập nhật 0, bỏ qua 0".
- Bản ghi dòng 1 mang cờ "Thiếu QĐ" và có trong bộ lọc đó.
- Bản ghi dòng 2 lưu tên "Lê Thị Đã Nghỉ" dạng chữ, mang cờ "Chưa gán cán bộ"; bản ghi dòng 3 được lưu dù không có cán bộ quản lý.
- Hai dòng thiếu số QĐ trong cùng tệp không bị coi là trùng nhau.

**Lỗi mà kịch bản này bắt.** Sổ giấy cũ có cán bộ đã nghỉ không nhập được vì cả tệp bị chặn.


### SDC-06-07 — Có lỗi chặn: nút Xác nhận vô hiệu kèm lý do; gọi thẳng lệnh xác nhận vẫn bị từ chối, không dòng nào được ghi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-60 | RED | P1 / S2 | tt1 | web | S-05 | QR-03, QR-05, QR-17 | không |

**Điều kiện đầu.** F-300-LOI (4 dòng tên tổ sai, 6 dòng trùng). Ghi lại tổng số bản ghi của Sổ TĐC (đăng nhập ld, mọi trạng thái).

**Dữ liệu.** F-300-LOI.

**Các bước.**

1. Đăng nhập tt1, nhập F-300-LOI, xem trước.
2. Di chuột vào nút "Xác nhận nhập".
3. Bằng phiên tt1 và mã xem trước vừa nhận, gọi thẳng máy chủ lệnh xác nhận.
4. Đăng nhập ld, đếm lại tổng số bản ghi; mở Lịch sử nhập bằng tt1.

**Kết quả mong đợi.**

- Xem trước báo 4 lỗi chặn (dòng 17, 58, 120, 233: tên tổ không khớp) và 6 dòng trùng.
- Nút Xác nhận bị vô hiệu và nêu lý do: còn 4 dòng lỗi chặn.
- Lệnh gọi thẳng bị từ chối bằng lời.
- Tổng số bản ghi của sổ không đổi: không dòng nào trong 290 dòng sạch được ghi.
- Lịch sử nhập không có lượt nào của tệp này.

**Lỗi mà kịch bản này bắt.** Máy chủ ghi các dòng sạch và bỏ dòng lỗi khi bị gọi thẳng.

**Khối tầng sâu chưa khai.** lệnh xác nhận nhập là route mới, chưa có địa chỉ


### SDC-06-08 — Dòng trùng bản ghi đang hiệu lực: phải chọn Bỏ qua hoặc Cập nhật; Cập nhật chỉ ghi ô có giá trị

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-61 | DECISION | P1 / S2 | tt1 | web | S-05 | QR-21, QR-04, QR-14 | không |

**Điều kiện đầu.** R-TAY-1 đang hiệu lực: QĐ "22/QĐ" ngày 03/03/2026, T1, Ghi chú "sổ quyển 3", Tình trạng hồ sơ "Kiểm diện". R-XL-VA: Vụ án chưa gắn, 3 bị can trong đó có "Nguyễn Văn Bình" sinh 1980. Một bản ghi gắn Vụ án đã nhận quản trị (R-VA-2BC, QĐ "08/QĐ-TĐC").

**Dữ liệu.** Tệp A (Vụ việc): dòng 1 có QĐ " 22/qđ " ngày 03/03/2026, T1, Tình trạng hồ sơ "Mất", ô Ghi chú để trống. Tệp B (Vụ án): dòng trùng R-XL-VA với hai bị can "nguyen van binh" 1980 và "Trần Thị Mới" 1991. Tệp C (Vụ án): dòng trùng R-VA-2BC nhưng ghi căn cứ khác.

**Các bước.**

1. Đăng nhập tt1, nhập tệp A, xem trước; đọc dòng 1.
2. Thử bấm Xác nhận khi chưa chọn gì cho dòng trùng.
3. Chọn "Cập nhật", xác nhận; mở R-TAY-1.
4. Nhập tệp B, chọn "Cập nhật", xác nhận; mở tab Bị can của R-XL-VA.
5. Nhập tệp C, chọn "Cập nhật", xác nhận; mở R-VA-2BC.
6. Nhập lại tệp A, chọn "Bỏ qua", xác nhận.

**Kết quả mong đợi.**

- Dòng 1 của tệp A được tô cam, báo trùng và hiện mã của R-TAY-1 ("22/QĐ" và " 22/qđ " coi là một).
- Chưa chọn thì nút Xác nhận bị vô hiệu.
- Sau Cập nhật: Tình trạng hồ sơ của R-TAY-1 thành "Mất"; Ghi chú vẫn "sổ quyển 3" (ô Excel trống không xoá dữ liệu đang có); mã bản ghi không đổi; kết quả "cập nhật 1".
- R-XL-VA có 4 bị can: 3 người cũ còn nguyên, thêm "Trần Thị Mới"; "nguyen van binh" 1980 không bị thêm lần hai.
- R-VA-2BC: số QĐ, ngày QĐ, căn cứ không đổi (ô khoá); các ô khác có giá trị trong tệp thì đổi.
- Bỏ qua: kết quả "bỏ qua 1", R-TAY-1 không đổi.

**Lỗi mà kịch bản này bắt.** "Cập nhật" ghi đè ô trống của Excel lên dữ liệu đang có, hoặc nhân đôi bị can.


### SDC-06-09 — Dòng trùng bản ghi đã kết thúc: lựa chọn là Bỏ qua hoặc Tạo bản ghi mới, bản ghi cũ không đổi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-61 | DECISION | P1 / S2 | tt1 | web | S-05 | QR-21 | không |

**Điều kiện đầu.** R-PH-CU ở "Đã phục hồi" (QĐ TĐC "61/QĐ" ngày 02/02/2026, T1). Chép lại mọi ô của R-PH-CU.

**Dữ liệu.** Tệp có một dòng Vụ việc trùng số, ngày QĐ, đơn vị với R-PH-CU.

**Các bước.**

1. Đăng nhập tt1, nhập tệp, xem trước; đọc các lựa chọn của dòng trùng.
2. Chọn "Tạo bản ghi mới (lần khác)", xác nhận.
3. Lọc sổ theo số QĐ "61/QĐ", mọi trạng thái.

**Kết quả mong đợi.**

- Dòng trùng hiện mã R-PH-CU và trạng thái "Đã phục hồi"; hai lựa chọn là "Bỏ qua" và "Tạo bản ghi mới (lần khác)"; không có "Cập nhật".
- Sau khi xác nhận: có hai bản ghi cùng QĐ; bản ghi mới "Đang hiệu lực" với mã riêng; R-PH-CU đúng như bản đã chép.
- Kết quả ghi "Đã thêm 1".

**Lỗi mà kịch bản này bắt.** "Cập nhật" mở lại một bản ghi đã phục hồi và ghi đè lịch sử của nó.


### SDC-06-10 — Dòng trùng bản ghi ngoài phạm vi người nhập: chỉ có lời báo và Bỏ qua, không lộ nội dung

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-61, AC-111 | RED | P1 / S2 | tt1 | web | S-05 | QR-27, QR-05 | không |

**Điều kiện đầu.** R-HC-2 là bản ghi Sổ TĐC đang hiệu lực của T1 gắn một Vụ án hạn chế mà tt1 KHÔNG đọc được, QĐ "70/QĐ-TĐC" ngày 04/04/2026.

**Dữ liệu.** Tệp Vụ án có một dòng trùng số, ngày QĐ, đơn vị với R-HC-2.

**Các bước.**

1. Đăng nhập tt1, nhập tệp, xem trước; đọc dòng trùng.
2. Tìm lựa chọn "Cập nhật".
3. Chọn "Bỏ qua", xác nhận.

**Kết quả mong đợi.**

- Dòng báo "trùng với một bản ghi anh/chị không xem được"; không hiện mã, nội dung, bị can hay hồ sơ gốc của R-HC-2.
- Chỉ có lựa chọn "Bỏ qua".
- Sau khi xác nhận: R-HC-2 không đổi; không có bản ghi mới cho dòng đó.

**Lỗi mà kịch bản này bắt.** Bước xem trước làm lộ dữ liệu của một vụ án hạn chế qua thông tin bản ghi trùng.


### SDC-06-11 — Xác nhận nhập: kết quả nêu số thêm, cập nhật, bỏ qua và danh sách lọc theo lượt nhập

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-62 | E2E | P1 / S2 | tt1 | web | L4 bước 4–5; S-05 → S-01 | QR-01, QR-13, QR-03, QR-07, QR-08 | không |

**Điều kiện đầu.** F-300-SUA (300 dòng, 6 dòng trùng bản ghi đang hiệu lực của T1). Ghi lại thẻ "Đang hiệu lực".

**Dữ liệu.** Với 6 dòng trùng: 4 dòng chọn "Cập nhật", 2 dòng chọn "Bỏ qua".

**Các bước.**

1. Đăng nhập tt1, nhập F-300-SUA, xem trước.
2. Chọn cho 6 dòng trùng như cột Dữ liệu; đọc nhãn nút Xác nhận.
3. Bấm xác nhận một lần.
4. Đọc thông báo và danh sách.

**Kết quả mong đợi.**

- Nút "Xác nhận nhập N dòng" nêu số dòng sẽ nhập và chỉ bấm được khi cả 6 dòng trùng đã có lựa chọn.
- Trong lúc ghi, nút bị vô hiệu và có dấu đang chạy.
- Thông báo "Đã thêm 294, cập nhật 4, bỏ qua 2".
- Danh sách tự lọc theo lượt nhập vừa xong; mọi dòng đang hiện thuộc lượt này và có đủ 294 bản ghi mới thêm.
- Thẻ "Đang hiệu lực" (bỏ lọc lượt nhập) tăng đúng 294.

**Lỗi mà kịch bản này bắt.** Con số trong thông báo không khớp số bản ghi thực sự được ghi.


### SDC-06-12 — Lỗi ở dòng cuối lúc xác nhận thì không dòng nào được ghi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-62 | RED | P1 / S2 | tt1 | api | L4 bước 4 | QR-05 | không |

**Điều kiện đầu.** F-300 đã xem trước không lỗi. Máy chủ thử bật điểm gieo lỗi: ghi dòng thứ 300 thất bại. Ghi lại tổng số bản ghi của sổ và số lượt trong Lịch sử nhập.

**Dữ liệu.** F-300.

**Các bước.**

1. Bằng phiên tt1, xác nhận nhập.
2. Đếm lại tổng số bản ghi; mở Lịch sử nhập.
3. Tắt điểm gieo lỗi, tải lại tệp, xem trước, xác nhận.

**Kết quả mong đợi.**

- Lệnh xác nhận báo lỗi bằng lời.
- Tổng số bản ghi không đổi: 0 trong 299 dòng đầu được ghi; không mã TDC nào của lô xuất hiện trong sổ.
- Lịch sử nhập không có lượt thành công nào của lần này.
- Lần nhập lại sau khi tắt gieo lỗi ghi đủ 300 dòng.

**Lỗi mà kịch bản này bắt.** Lô nhập ghi từng dòng riêng nên lỗi giữa chừng để lại nửa sổ.

**Có gieo lỗi / giả lập.** Tiêu chí đòi "ép lỗi ở dòng cuối": mọi lỗi dữ liệu đã bị bước xem trước chặn, nên phải có điểm gieo lỗi ở máy chủ thử làm việc ghi dòng cuối thất bại

**Ghi chú.** Chỉ chạy được ở tầng tích hợp có điểm gieo lỗi; chưa có thì ghi KHÔNG CHẠY, không tính đạt.


### SDC-06-13 — Mã xem trước dùng một lần và chỉ người tạo dùng được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-63 | RED | P1 / S2 | tt1 | api | S-05 | QR-03, QR-05 | không |

**Điều kiện đầu.** tt1 đã xem trước một tệp 5 dòng sạch của T1 và nhận mã xem trước M1; tt1 xem trước thêm một tệp 5 dòng khác, nhận M2. Ghi lại tổng số bản ghi.

**Dữ liệu.** M1, M2.

**Các bước.**

1. Trên giao diện, tt1 bấm "Xác nhận nhập" hai lần thật nhanh với M1.
2. Bằng phiên tt1, gọi thẳng lệnh xác nhận với M1 lần nữa.
3. Bằng phiên tt2, gọi thẳng lệnh xác nhận với M2.
4. Đếm tổng số bản ghi; đọc Lịch sử nhập.

**Kết quả mong đợi.**

- Lần bấm đầu thành công, thêm 5 bản ghi; lần bấm thứ hai không ghi gì.
- Lệnh gọi lại với M1 bị từ chối vì mã đã dùng.
- tt2 dùng M2 bị từ chối; không dòng nào của tệp thứ hai được ghi.
- Tổng số bản ghi tăng đúng 5 sau ba bước đầu; Lịch sử nhập có đúng một lượt.

**Lỗi mà kịch bản này bắt.** Bấm đúp nút xác nhận nhập hai lần cùng một tệp.

**Khối tầng sâu chưa khai.** idempotency — lệnh xác nhận nhập là route mới, chưa có địa chỉ


### SDC-06-14 — Mã xem trước hết hạn sau 30 phút, kèm lời mời tải lại tệp

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-63 | BOUNDARY | P1 / S2 | tt1 | web | S-05 | QR-05, QR-28 | không |

**Điều kiện đầu.** tt1 xem trước hai tệp 5 dòng sạch vào lúc 09:00 (đồng hồ giả), nhận mã M3 và M4.

**Dữ liệu.** Đồng hồ giả: 09:29 (dùng M3); 09:31 (dùng M4).

**Các bước.**

1. Đặt đồng hồ 09:29, bấm xác nhận với M3.
2. Đặt đồng hồ 09:31, bấm xác nhận với M4.
3. Làm theo lời mời: chọn lại tệp, xem trước, xác nhận.

**Kết quả mong đợi.**

- 09:29: xác nhận thành công.
- 09:31: bị từ chối với lời nói bản xem trước đã hết hạn và mời tải lại tệp; không dòng nào được ghi.
- Sau khi tải lại tệp, nhập thành công.

**Lỗi mà kịch bản này bắt.** Mã xem trước sống mãi, cho phép xác nhận một bản xem trước đã cũ so với dữ liệu hiện tại.


### SDC-06-15 — Tệp không hợp lệ bị từ chối với lý do bằng lời

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-64 | EP | P1 / S2 | tt1 | web | S-05 | QR-05, QR-26 | không |

**Điều kiện đầu.** Đăng nhập tt1.

**Dữ liệu.** (1) tệp .xls; (2) tệp .csv đổi đuôi thành .xlsx; (3) F-6MB; (4) F-5001; (5) F-5000; (6) tệp đổi tên sheet thành "Sheet1"; (7) F-SAI-TIEU-DE; (8) F-MACRO; (9) F-CT-NGOAI.

**Các bước.**

1. Lần lượt chọn từng tệp ở hộp thoại Nhập từ Excel và bấm xem trước.
2. Đọc lời báo của từng tệp.

**Kết quả mong đợi.**

- (1), (2): từ chối, nói tệp phải là .xlsx đúng định dạng.
- (3): từ chối, nói tệp vượt 5 MB.
- (4): từ chối, nói vượt 5.000 dòng dữ liệu. (5): được nhận và ra bảng xem trước.
- (6): từ chối, nêu tên sheet cần có. (7): từ chối, nêu cột có tiêu đề sai và tiêu đề đúng.
- (8), (9): từ chối, nói tệp có macro hoặc công thức trỏ ra ngoài nên không được nhận.
- Mọi lời báo bằng tiếng Việt, không có mã lỗi trần hay thông báo tiếng Anh của thư viện; sau mỗi lần từ chối người dùng chọn tệp khác được ngay.

**Lỗi mà kịch bản này bắt.** Tệp sai định dạng làm máy chủ trả lỗi 500 với thông báo kỹ thuật.


### SDC-06-16 — "Lịch sử nhập" liệt kê từng lượt và bấm ra đúng bản ghi của lượt đó

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-65 | GREEN | P1 / S2 | tt1 | web | S-11 → S-01 | QR-14, QR-26, QR-30, QR-12, QR-27 | không |

**Điều kiện đầu.** tt1 đã xác nhận lượt F-300-SUA (thêm 294, cập nhật 4, bỏ qua 2). tt2 chưa nhập lượt nào.

**Dữ liệu.** Lượt nhập của tt1.

**Các bước.**

1. Đăng nhập tt1, ở Sổ tạm đình chỉ bấm "Lịch sử nhập".
2. Đọc dòng của lượt F-300-SUA; bấm vào nó.
3. Đăng nhập tt2, mở "Lịch sử nhập".
4. Đăng nhập cb1, tìm nút "Lịch sử nhập".

**Kết quả mong đợi.**

- Dòng lượt nhập có: người nhập tt1, ngày giờ Việt Nam, tên tệp, số thêm 294 / cập nhật 4 / bỏ qua 2.
- Bấm vào lượt mở Sổ tạm đình chỉ lọc theo lượt đó, có đủ 294 bản ghi mới thêm của lượt; có đường quay lại Lịch sử nhập.
- tt2 không thấy lượt của T1 (ngoài phạm vi); khi không có lượt nào thì thấy "Chưa có lượt nhập nào".
- cb1 (không có quyền nhập) không thấy nút "Lịch sử nhập" và nút "Nhập từ Excel".

**Lỗi mà kịch bản này bắt.** Số ở Lịch sử nhập khác số bản ghi thực của lượt.


### SDC-06-17 — Sheet Vụ án có nhiều dòng cùng vụ khác bị can: gộp thành một bản ghi nhiều bị can

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-66 | EDGE | P1 / S2 | tt1 | web | S-05 | QR-21, QR-06 | không |

**Điều kiện đầu.** F-VA-3BC: 3 dòng cùng số + ngày QĐ khởi tố vụ án và cùng QĐ TĐC, đơn vị T1, ba bị can khác nhau; thêm dòng thứ 4 là một vụ khác 1 bị can.

**Dữ liệu.** F-VA-3BC.

**Các bước.**

1. Đăng nhập tt1, nhập F-VA-3BC, sheet Vụ án TĐC, xem trước.
2. Đọc cách bảng xem trước trình bày 3 dòng đầu.
3. Xác nhận; mở bản ghi của vụ thứ nhất, tab Bị can.

**Kết quả mong đợi.**

- Ba dòng đầu không bị báo trùng nhau trong tệp và không có lỗi chặn; bảng xem trước cho thấy chúng sẽ thành một bản ghi với 3 bị can.
- Kết quả "Đã thêm 2" (hai bản ghi cho bốn dòng).
- Bản ghi thứ nhất có đúng 3 bị can với họ tên, năm sinh, QĐ khởi tố bị can, QĐ TĐC bị can của từng dòng; cột Số bị can ở danh sách là 3.

**Lỗi mà kịch bản này bắt.** Ba dòng cùng vụ bị coi là trùng và chặn cả tệp, hoặc sinh ba bản ghi cho một vụ án.


### SDC-06-18 — Hộp thoại nhập: chọn sheet, "Áp cho mọi dòng trùng", và tải tệp lỗi là tệp gốc thêm cột "Lỗi"

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-99 | UX | P1 / S2 | tt1 | web | S-05 | QR-05, QR-09, QR-17 | không |

**Điều kiện đầu.** F-300-LOI (lỗi ở dòng 17, 58, 120, 233; 6 dòng trùng) và F-300-SUA.

**Dữ liệu.** F-300-LOI; F-300-SUA.

**Các bước.**

1. Đăng nhập tt1, mở "Nhập từ Excel", chọn F-300-LOI; mở ô chọn sheet.
2. Chọn sheet Vụ việc TĐC, xem trước.
3. Bấm tải tệp lỗi, mở tệp.
4. Chọn F-300-SUA, xem trước; chọn "Cập nhật" cho một dòng trùng rồi bấm "Áp cho mọi dòng trùng".
5. Đổi riêng một dòng sang "Bỏ qua".

**Kết quả mong đợi.**

- Ô chọn sheet là ô gõ-để-tìm liệt kê các sheet nhập được của tệp.
- Tệp lỗi tải về là tệp gốc (đủ 300 dòng, đúng thứ tự, đúng các cột cũ) có thêm cột "Lỗi"; cột này có nội dung ở đúng bốn dòng 17, 58, 120, 233 và trống ở các dòng khác.
- "Áp cho mọi dòng trùng" đặt cả 6 dòng trùng thành "Cập nhật" trong một lần bấm.
- Vẫn đổi được riêng từng dòng sau đó; nhãn nút Xác nhận đổi số theo.

**Lỗi mà kịch bản này bắt.** Tệp lỗi chỉ chứa các dòng lỗi nên người dùng phải tự ghép lại với tệp gốc.


### SDC-06-19 — Gọi xem trước nhập quá 10 lần trong một phút bị từ chối với lời "thử lại sau"

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-100 | BOUNDARY | P1 / S2 | tt1 | api | S-05 | QR-05 | không |

**Điều kiện đầu.** Một tệp 5 dòng sạch. tt1 chưa gọi xem trước trong 60 giây vừa qua.

**Dữ liệu.** 11 lần gọi xem trước liên tiếp trong vòng 60 giây; lần thứ 12 sau khi chờ hơn 1 phút.

**Các bước.**

1. Bằng phiên tt1, gọi xem trước 11 lần liên tiếp trong vòng 60 giây.
2. Chờ hơn 1 phút, gọi lần nữa.
3. Trong lúc tt1 bị chặn, tt2 gọi xem trước một lần.

**Kết quả mong đợi.**

- Lần 1 đến 10 được xử lý.
- Lần 11 bị từ chối với lời mời thử lại sau (không phải lỗi máy chủ).
- Sau hơn 1 phút, tt1 gọi lại được.
- tt2 không bị ảnh hưởng bởi giới hạn của tt1.

**Lỗi mà kịch bản này bắt.** Không có giới hạn tần suất nên một kịch bản tự động làm nghẽn bộ đọc Excel.

**Khối tầng sâu chưa khai.** lệnh xem trước nhập là route mới, chưa có địa chỉ


### SDC-06-20 — Hai yêu cầu xác nhận đồng thời chỉ một thành công; bản xem trước còn dùng được sau khi máy chủ khởi động lại

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-63 | RED | P1 / S2 | tt1 | api | S-05; L4 bước 4 | QR-03, QR-05 | không |

**Điều kiện đầu.** tt1 xem trước hai tệp 5 dòng sạch của T1 (mười số QĐ khác nhau), nhận mã xem trước M5 và M6. Ghi lại tổng số bản ghi và số lượt trong Lịch sử nhập.

**Dữ liệu.** M5: hai yêu cầu xác nhận gửi đồng thời từ hai kết nối. M6: xác nhận sau khi khởi động lại tiến trình máy chủ thử (trong vòng 30 phút kể từ lúc xem trước).

**Các bước.**

1. Bằng phiên tt1, gửi đồng thời hai yêu cầu xác nhận với M5 từ hai kết nối; đọc hai trả lời.
2. Đếm tổng số bản ghi; mở Lịch sử nhập; lọc sổ theo từng số QĐ của tệp thứ nhất.
3. Khởi động lại tiến trình máy chủ thử (không nạp lại dữ liệu).
4. Bằng phiên tt1, gửi yêu cầu xác nhận với M6; rồi gửi lại lần nữa.
5. Đếm tổng số bản ghi; mở Lịch sử nhập.

**Kết quả mong đợi.**

- Đúng một trong hai yêu cầu với M5 thành công ("Đã thêm 5, cập nhật 0, bỏ qua 0"); yêu cầu kia bị từ chối vì bản xem trước đã được dùng, không trả lỗi máy chủ.
- Tổng số bản ghi tăng đúng 5; mỗi số QĐ của tệp chỉ có một bản ghi; Lịch sử nhập có đúng một lượt mới.
- Sau khi máy chủ khởi động lại, xác nhận với M6 thành công và thêm 5 bản ghi (bản xem trước không mất theo tiến trình máy chủ).
- Yêu cầu gửi lại với M6 bị từ chối vì đã dùng.
- Sau cả kịch bản: tổng số bản ghi tăng đúng 10, Lịch sử nhập có đúng hai lượt mới.

**Lỗi mà kịch bản này bắt.** Hai yêu cầu xác nhận tới cùng lúc đều qua bước kiểm "chưa dùng" nên tệp bị ghi hai lần; hoặc một lần triển khai giữa chừng làm mất bản xem trước của người đang nhập.

**Khối tầng sâu chưa khai.** idempotency — lệnh xác nhận nhập là route mới, chưa có địa chỉ

