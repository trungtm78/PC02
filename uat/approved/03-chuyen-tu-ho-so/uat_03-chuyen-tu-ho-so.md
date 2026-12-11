# UAT — Chuyển từ Vụ việc và Vụ án (03-chuyen-tu-ho-so)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g03.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo SDC-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| SDC-03-01 | AC-22 | Tạm đình chỉ một Vụ việc đang xác minh: Vụ việc đổi trạng thái và sổ có đúng một bản ghi |
| SDC-03-02 | AC-22 | Nút Tạm đình chỉ chỉ có ở các trạng thái được phép và nhớ đúng trạng thái trước |
| SDC-03-03 | AC-22 | Lỗi ở bước tạo bản ghi sổ thì trạng thái Vụ việc không đổi |
| SDC-03-04 | AC-23 | Hộp thoại Tạm đình chỉ điền sẵn những gì Vụ việc đã có và đặt mặc định hợp lý |
| SDC-03-05 | AC-22, AC-23 | Hộp thoại Tạm đình chỉ thiếu ô bắt buộc: lỗi cạnh ô, không ghi gì |
| SDC-03-06 | AC-24 | Người có quyền xem sổ thấy liên kết tới bản ghi và dải trên form Vụ việc |
| SDC-03-07 | AC-24 | Người không có quyền xem sổ vẫn tạm đình chỉ được nhưng không thấy liên kết và dải |
| SDC-03-08 | AC-25 | Tạm đình chỉ Vụ việc đã có bản ghi đang hiệu lực bị từ chối và dẫn tới bản ghi đó |
| SDC-03-09 | AC-25 | Vụ việc vừa bị người khác đổi thì hộp thoại báo "Hồ sơ đã thay đổi" và không ghi gì |
| SDC-03-10 | AC-26 | Vụ việc có ô Phân loại tội phạm: lưu, hiện lại và lọc danh sách theo phân loại |
| SDC-03-11 | AC-27 | Vụ án đã nhận quản trị: hành động Tạm đình chỉ mới trình thì sổ chưa có bản ghi, Vụ án chưa đổi |
| SDC-03-12 | AC-27, AC-98 | Hành động Tạm đình chỉ được duyệt và thực thi: sổ có bản ghi kèm trạng thái, giai đoạn trước và bị can |
| SDC-03-13 | AC-27 | Hành động Tạm đình chỉ bị từ chối duyệt: không có bản ghi sổ, nhãn chờ duyệt mất |
| SDC-03-14 | AC-27 | Vụ án đang có hành động Tạm đình chỉ chờ duyệt: người khác không trình thêm được |
| SDC-03-15 | AC-27, AC-30 | Đình chỉ một Vụ án đang điều tra bằng hành động pháp lý: Sổ đình chỉ có bản ghi |
| SDC-03-16 | AC-28 | Vụ án chưa nhận quản trị: tạm đình chỉ và đình chỉ qua hộp thoại, lưu là có bản ghi ngay |
| SDC-03-17 | AC-29 | Từ Sổ: "Thêm từ Vụ việc" và "Thêm từ Vụ án" chỉ liệt kê hồ sơ được phép và mở đúng nơi |
| SDC-03-18 | AC-30 | Các ô TĐC cũ của Vụ việc khớp bản ghi sổ sau khi tạm đình chỉ |
| SDC-03-19 | AC-30 | Các ô TĐC cũ của Vụ án khớp bản ghi sổ sau khi hành động pháp lý được thực thi |
| SDC-03-20 | AC-31 | Tạm đình chỉ lần hai một Vụ việc đã phục hồi: bản ghi mới "Lần thứ 2", bản ghi cũ còn nguyên |
| SDC-03-21 | AC-31 | "Lần thứ" lấy số lớn hơn giữa cột số lần của hồ sơ và số bản ghi đã có, cộng 1 |
| SDC-03-22 | AC-98 | Trình hành động Tạm đình chỉ cho Vụ án đã có bản ghi đang hiệu lực bị từ chối kèm liên kết |
| SDC-03-23 | AC-92, AC-112 | Vụ án đang tạm đình chỉ bị đình chỉ không do thời hiệu bằng `DISCONTINUE_SUSPENDED`: bản ghi TĐC đóng và Sổ ĐC có bản ghi nối |
| SDC-03-24 | AC-109 | Sửa thẳng Vụ án chưa nhận quản trị: đưa vào Tạm đình chỉ cũng mở bản ghi sổ |
| SDC-03-25 | AC-109 | Sửa thẳng Vụ án chưa nhận quản trị: đưa ra khỏi Tạm đình chỉ cũng đóng bản ghi sổ |
| SDC-03-26 | AC-109 | Vụ án đã nhận quản trị: `PUT /cases/:id` đổi trạng thái vào hoặc ra Tạm đình chỉ, Đình chỉ bị từ chối dù công tắc quản trị ở trạng thái nào |
| SDC-03-27 | AC-112 | Hành động `DISCONTINUE_SUSPENDED`: bắt buộc số QĐ, ngày QĐ và căn cứ khác thời hiệu; Vụ án không ở Tạm đình chỉ thì không trình được |
| SDC-03-28 | AC-113 | Trước khi phiên bản quy tắc chứa hai hành động mới được phát hành: nút vô hiệu kèm lý do, API trả mã lỗi riêng; soạn, người thứ hai duyệt, phát hành thì trình được |
| SDC-03-29 | AC-114 | `POST /cases` kèm trạng thái Tạm đình chỉ hoặc Đình chỉ bị từ chối, không Vụ án nào được tạo |
| SDC-03-30 | AC-123, AC-31 | Tạm đình chỉ lần sau: thời hiệu tính lại theo quy tắc; lần trước có sửa tay thì hộp thoại chỉ hiện gợi ý, không tự điền |

### SDC-03-01 — Tạm đình chỉ một Vụ việc đang xác minh: Vụ việc đổi trạng thái và sổ có đúng một bản ghi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-22 | E2E | P1 / S2 | cb1 | web | L1; M-01 → S-10 → S-01 | QR-01, QR-02, QR-08, QR-03 | không |

**Điều kiện đầu.** VV-XM-1 đang ở Đang xác minh, chưa từng TĐC. Ghi lại số trên thẻ "Đang hiệu lực" của Sổ TĐC và thẻ "Tạm đình chỉ" của danh sách Vụ việc.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Số QĐ "145/QĐ-TĐC", ngày QĐ 10/12/2026, một lý do trong danh mục, căn cứ (một điều luật + nội dung "chưa xác định được đối tượng"), phân loại Nghiêm trọng, ngày xảy ra 08/03/2018, tình trạng hồ sơ Kiểm diện.

**Các bước.**

1. Đăng nhập cb1, mở danh sách Vụ việc, ở dòng VV-XM-1 bấm "Tạm đình chỉ".
2. Nhập các ô ở cột Dữ liệu, bấm Lưu.
3. Đọc thông báo và dòng VV-XM-1.
4. Mở Sổ tạm đình chỉ, tìm theo mã Vụ việc.
5. Mở bản ghi, đọc tab Thông tin chung và tab Lịch sử.

**Kết quả mong đợi.**

- Thông báo "Đã tạm đình chỉ, mã sổ TDC-2026-…"; dòng VV-XM-1 đổi sang "Tạm đình chỉ" tại chỗ, không cần tải lại.
- Sổ có đúng một bản ghi "Đang hiệu lực" gắn VV-XM-1, Nguồn "Từ Vụ việc", "Trạng thái trước: Đang xác minh", Lần thứ 1.
- Bản ghi mang đúng số QĐ, ngày QĐ, lý do, căn cứ, phân loại, đơn vị T1, cán bộ cb1; ngày hết thời hiệu 08/03/2028.
- Thẻ "Đang hiệu lực" của sổ và thẻ "Tạm đình chỉ" của danh sách Vụ việc mỗi thẻ tăng đúng 1.
- Lịch sử trạng thái của Vụ việc có dòng Đang xác minh → Tạm đình chỉ.

**Lỗi mà kịch bản này bắt.** Vụ việc đổi trạng thái nhưng sổ không có bản ghi, hoặc bản ghi không nhớ trạng thái trước.


### SDC-03-02 — Nút Tạm đình chỉ chỉ có ở các trạng thái được phép và nhớ đúng trạng thái trước

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-22 | STATE | P1 / S2 | cb1 | web | L1 | QR-17, QR-20 | không |

**Điều kiện đầu.** VV-PC-1 (Đã phân công), VV-QH-1 (Quá hạn), VV-GQ-1 (Đã giải quyết).

**Dữ liệu.** QĐ hợp lệ cho mỗi Vụ việc: "146/QĐ-TĐC" và "147/QĐ-TĐC", ngày 10/12/2026, đủ lý do và căn cứ.

**Các bước.**

1. Đăng nhập cb1, mở VV-PC-1, bấm "Tạm đình chỉ", nhập QĐ, lưu.
2. Làm tương tự với VV-QH-1.
3. Mở VV-GQ-1 và dòng của nó ở danh sách, tìm nút "Tạm đình chỉ".
4. Mở hai bản ghi sổ vừa sinh.

**Kết quả mong đợi.**

- VV-PC-1 và VV-QH-1 sang Tạm đình chỉ; mỗi Vụ việc có một bản ghi sổ đang hiệu lực.
- Bản ghi của VV-PC-1 ghi "Trạng thái trước: Đã phân công"; của VV-QH-1 ghi "Trạng thái trước: Quá hạn".
- VV-GQ-1 không có nút "Tạm đình chỉ" ở cả dòng danh sách lẫn form.

**Lỗi mà kịch bản này bắt.** Trạng thái trước luôn được ghi là Đang xác minh bất kể Vụ việc đang ở đâu.


### SDC-03-03 — Lỗi ở bước tạo bản ghi sổ thì trạng thái Vụ việc không đổi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-22 | RED | P1 / S2 | cb1 | api | L1 bước 3 | QR-05 | không |

**Điều kiện đầu.** VV-XM-1 đang ở Đang xác minh. Máy chủ thử bật điểm gieo lỗi: bước tạo bản ghi sổ luôn thất bại.

**Dữ liệu.** Thân yêu cầu TĐC hợp lệ như kịch bản SDC-03-01.

**Các bước.**

1. Bằng phiên cb1, gửi lệnh tạm đình chỉ VV-XM-1 với dữ liệu hợp lệ.
2. Đọc trả lời.
3. Mở VV-XM-1 và lịch sử trạng thái của nó; tìm bản ghi sổ theo mã Vụ việc.
4. Tắt điểm gieo lỗi, gửi lại lệnh.

**Kết quả mong đợi.**

- Lệnh trả lỗi, người dùng nhận lời báo không lưu được.
- VV-XM-1 vẫn ở Đang xác minh; lịch sử trạng thái không có dòng mới; các cột số, ngày QĐ TĐC của Vụ việc vẫn trống; số lần TĐC không tăng.
- Sổ không có bản ghi nào của VV-XM-1; không có mã TDC nào bị bỏ dở gắn với nó.
- Sau khi tắt gieo lỗi, lệnh thành công và sinh đúng một bản ghi.

**Lỗi mà kịch bản này bắt.** Đổi trạng thái và tạo bản ghi nằm ở hai giao dịch nên lỗi giữa chừng để lại Vụ việc TĐC không có bản ghi.

**Có gieo lỗi / giả lập.** Tiêu chí đòi "ép lỗi ở bước tạo bản ghi": phải có điểm gieo lỗi ở máy chủ thử làm bước tạo bản ghi sổ thất bại; không có đường nào từ giao diện tạo ra lỗi này

**Ghi chú.** Chỉ chạy được ở tầng tích hợp có điểm gieo lỗi; chưa có thì ghi KHÔNG CHẠY, không tính đạt.


### SDC-03-04 — Hộp thoại Tạm đình chỉ điền sẵn những gì Vụ việc đã có và đặt mặc định hợp lý

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-23 | GREEN | P1 / S2 | cb1 | web | S-10 | QR-09, QR-10, QR-21, QR-20 | không |

**Điều kiện đầu.** VV-XM-1 thuộc T1, ĐTV cb1, đã có điều luật, ngày tiếp nhận 02/02/2026, ngày xảy ra 20/01/2026, phân loại Nghiêm trọng (vừa nhập ở form Vụ việc).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** VV-XM-1.

**Các bước.**

1. Đăng nhập cb1, mở VV-XM-1, bấm "Tạm đình chỉ".
2. Đọc các ô của hộp thoại trước khi gõ gì.
3. Mở ô Đơn vị lưu giữ và ô Cán bộ quản lý, gõ một phần tên không dấu.

**Kết quả mong đợi.**

- Hộp thoại có các ô: số QĐ, ngày QĐ, lý do, căn cứ (điều luật + nội dung), phân loại tội phạm, ngày xảy ra, đơn vị lưu giữ, cán bộ quản lý, tình trạng hồ sơ.
- Phân loại = Nghiêm trọng và Ngày xảy ra = 20/01/2026 được điền sẵn từ Vụ việc.
- Đơn vị lưu giữ mặc định là T1; Cán bộ quản lý mặc định là cb1.
- Ngày hết thời hiệu hiện sẵn 20/01/2036 kèm dòng giải thích, trước khi lưu.
- Ô số QĐ và ngày QĐ trống, có dấu bắt buộc.
- Các ô chọn là ô gõ-để-tìm; ô Đơn vị lưu giữ chỉ liệt kê tổ trong phạm vi ghi của cb1.

**Lỗi mà kịch bản này bắt.** Người dùng phải gõ lại phân loại và ngày xảy ra đã có trên Vụ việc.


### SDC-03-05 — Hộp thoại Tạm đình chỉ thiếu ô bắt buộc: lỗi cạnh ô, không ghi gì

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-22, AC-23 | RED | P1 / S2 | cb1 | web | S-10; L1 lỗi | QR-18, QR-11, QR-19, QR-05 | không |

**Điều kiện đầu.** VV-XM-1 đang ở Đang xác minh, ngày tiếp nhận 02/02/2026.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Lượt 1: để trống số QĐ. Lượt 2: để trống ngày QĐ. Lượt 3: không chọn lý do. Lượt 4: để trống căn cứ. Lượt 5: ngày QĐ = ngày mai. Lượt 6: ngày QĐ 01/02/2026 (trước ngày tiếp nhận).

**Các bước.**

1. Đăng nhập cb1, mở hộp thoại Tạm đình chỉ của VV-XM-1.
2. Lần lượt thử sáu lượt ở cột Dữ liệu, mỗi lượt bấm Lưu.
3. Đóng hộp thoại, đọc trạng thái VV-XM-1 và tìm bản ghi sổ theo mã Vụ việc.

**Kết quả mong đợi.**

- Mỗi lượt: hộp thoại không đóng, lỗi bằng tiếng Việt hiện cạnh đúng ô sai, các ô khác giữ nguyên giá trị.
- Lượt 5 báo ngày QĐ không được ở tương lai; lượt 6 báo ngày QĐ không được trước ngày tiếp nhận.
- Sau sáu lượt, VV-XM-1 vẫn ở Đang xác minh và sổ không có bản ghi nào của nó.

**Lỗi mà kịch bản này bắt.** Hộp thoại mới không ép căn cứ hoặc một ô của quyết định, lưu được một lần tạm đình chỉ thiếu căn cứ.


### SDC-03-06 — Người có quyền xem sổ thấy liên kết tới bản ghi và dải trên form Vụ việc

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-24 | GREEN | P1 / S2 | cb1 | web | L1 bước 4; M-01 | QR-01, QR-14, QR-12 | không |

**Điều kiện đầu.** cb1 vừa tạm đình chỉ VV-PC-1 (kịch bản SDC-03-02) và có quyền xem Sổ TĐC; công tắc bật.

**Dữ liệu.** VV-PC-1 và bản ghi sổ của nó.

**Các bước.**

1. Ngay sau khi lưu hộp thoại TĐC, đọc thông báo.
2. Bấm liên kết trong thông báo.
3. Quay lại, mở form VV-PC-1.
4. Bấm dải "Đang tạm đình chỉ, bản ghi sổ TDC-…".

**Kết quả mong đợi.**

- Thông báo có mã sổ và một liên kết mở bản ghi.
- Liên kết mở đúng bản ghi của VV-PC-1.
- Form Vụ việc có dải "Đang tạm đình chỉ, bản ghi sổ TDC-…" với đúng mã đó; bấm dải mở đúng bản ghi.
- Từ bản ghi có dải liên kết ngược về VV-PC-1.

**Lỗi mà kịch bản này bắt.** Dải trên form trỏ tới danh sách sổ thay vì đúng bản ghi.


### SDC-03-07 — Người không có quyền xem sổ vẫn tạm đình chỉ được nhưng không thấy liên kết và dải

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-24 | RED | P1 / S2 | kq | web | L1 bước 4 | QR-27, QR-01 | không |

**Điều kiện đầu.** kq sửa được Vụ việc của T10 và không có quyền nào của sổ. Có một Vụ việc Đang xác minh của T10.

**Dữ liệu.** QĐ "12/QĐ-TĐC" ngày 10/12/2026, đủ lý do, căn cứ.

**Các bước.**

1. Đăng nhập kq, mở Vụ việc của T10, bấm "Tạm đình chỉ", nhập, lưu.
2. Đọc thông báo; mở form Vụ việc.
3. Đăng nhập qt, mở Sổ tạm đình chỉ, tìm theo mã Vụ việc đó.

**Kết quả mong đợi.**

- kq mở được hộp thoại và lưu được (hộp thoại không phụ thuộc quyền của sổ).
- Thông báo có mã sổ nhưng không có liên kết; form Vụ việc không có dải dẫn tới sổ.
- qt thấy bản ghi đang hiệu lực của Vụ việc đó trong sổ, đơn vị lưu giữ T10.

**Lỗi mà kịch bản này bắt.** Thiếu quyền xem sổ làm việc tạm đình chỉ thất bại, hoặc liên kết hiện ra rồi dẫn tới trang từ chối.


### SDC-03-08 — Tạm đình chỉ Vụ việc đã có bản ghi đang hiệu lực bị từ chối và dẫn tới bản ghi đó

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-25 | RED | P1 / S2 | cb1 | api | L1 lỗi | QR-05, QR-14 | không |

**Điều kiện đầu.** VV-DO-1 đang Tạm đình chỉ và có bản ghi R-DO-1 đang hiệu lực.

**Dữ liệu.** Thân yêu cầu TĐC hợp lệ với số QĐ khác: "999/QĐ-TĐC", ngày 10/12/2026.

**Các bước.**

1. Đăng nhập cb1, mở VV-DO-1 trên giao diện, tìm nút "Tạm đình chỉ".
2. Bằng phiên cb1, gọi `PATCH /incidents/:id/status` cho VV-DO-1 với đích Tạm đình chỉ và thân ở cột Dữ liệu.
3. Mở Sổ tạm đình chỉ, lọc theo hồ sơ gốc VV-DO-1, mọi trạng thái.

**Kết quả mong đợi.**

- Giao diện không có nút "Tạm đình chỉ" cho Vụ việc đang TĐC.
- Lệnh gọi thẳng bị từ chối; lời báo nêu Vụ việc đã có bản ghi đang hiệu lực kèm mã của R-DO-1.
- Sổ vẫn chỉ có một bản ghi đang hiệu lực của VV-DO-1 là R-DO-1, số QĐ không đổi; cột số lần TĐC của Vụ việc không tăng.

**Lỗi mà kịch bản này bắt.** Một Vụ việc có hai bản ghi đang hiệu lực trong cùng sổ.


### SDC-03-09 — Vụ việc vừa bị người khác đổi thì hộp thoại báo "Hồ sơ đã thay đổi" và không ghi gì

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-25 | RED | P1 / S2 | cb1 | web | S-10; L1 lỗi | QR-05, QR-11 | không |

**Điều kiện đầu.** VV-XM-1 đang ở Đang xác minh. Hai trình duyệt: cb1 và tt1.

**Dữ liệu.** cb1 nhập QĐ "150/QĐ-TĐC" ngày 10/12/2026; tt1 sửa Ghi chú của Vụ việc.

**Các bước.**

1. cb1 mở hộp thoại Tạm đình chỉ của VV-XM-1 và nhập đủ, chưa lưu.
2. tt1 mở VV-XM-1, sửa một ô và lưu.
3. cb1 bấm Lưu ở hộp thoại.
4. cb1 tải lại, mở lại hộp thoại, nhập và lưu.

**Kết quả mong đợi.**

- cb1 nhận lời "Hồ sơ đã thay đổi, tải lại"; Vụ việc vẫn ở Đang xác minh, sổ chưa có bản ghi.
- Thay đổi của tt1 còn nguyên.
- Sau khi tải lại, cb1 tạm đình chỉ được và sổ có đúng một bản ghi.

**Lỗi mà kịch bản này bắt.** Hộp thoại ghi đè lên thay đổi của người khác hoặc tạo bản ghi dựa trên dữ liệu cũ.


### SDC-03-10 — Vụ việc có ô Phân loại tội phạm: lưu, hiện lại và lọc danh sách theo phân loại

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-26 | GREEN | P1 / S2 | cb1 | web | M-01 | QR-20, QR-23, QR-07, QR-02 | không |

**Điều kiện đầu.** VV-XM-1 chưa có phân loại.

**Dữ liệu.** Bốn mức: Ít nghiêm trọng, Nghiêm trọng, Rất nghiêm trọng, Đặc biệt nghiêm trọng.

**Các bước.**

1. Đăng nhập cb1, mở form VV-XM-1, tìm ô "Phân loại tội phạm".
2. Mở ô, gõ "dac biet".
3. Chọn "Đặc biệt nghiêm trọng", lưu, mở lại form.
4. Ở danh sách Vụ việc, đặt bộ lọc Phân loại tội phạm = Đặc biệt nghiêm trọng.
5. Xoá giá trị ô Phân loại, lưu, mở lại.

**Kết quả mong đợi.**

- Ô Phân loại là ô gõ-để-tìm có đúng bốn mức; gõ không dấu ra lựa chọn.
- Mở lại form thấy đúng "Đặc biệt nghiêm trọng".
- Danh sách lọc theo phân loại có VV-XM-1; mọi dòng đang hiện có đúng phân loại đó; dòng tổng khớp.
- Ô cho phép để trống; lưu trống rồi mở lại vẫn trống.

**Lỗi mà kịch bản này bắt.** Ô phân loại hiện trên form nhưng không được lưu, hoặc bộ lọc danh sách không tác dụng.


### SDC-03-11 — Vụ án đã nhận quản trị: hành động Tạm đình chỉ mới trình thì sổ chưa có bản ghi, Vụ án chưa đổi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-27 | E2E | P1 / S2 | cb1 | web | L2 bước 2, 7; M-02 | QR-16, QR-08, QR-09 | không |

**Điều kiện đầu.** VA-DT-1 đã nhận quản trị (như mọi Vụ án trên production), đang điều tra, giai đoạn ban đầu, có 2 đối tượng.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ TĐC "08/QĐ-TĐC" ngày 09/12/2026, lý do, căn cứ; nhóm ô của sổ: phân loại Nghiêm trọng, ngày xảy ra 05/05/2020, đơn vị T1, cán bộ cb1, tình trạng hồ sơ Kiểm diện, 2 bị can chọn từ đối tượng của Vụ án.

**Các bước.**

1. Đăng nhập cb1, mở VA-DT-1, chọn "Tạm đình chỉ".
2. Đọc form hành động pháp lý.
3. Nhập dữ liệu, bấm trình.
4. Đọc form Vụ án; mở Sổ tạm đình chỉ, lọc theo hồ sơ gốc VA-DT-1.
5. Đăng nhập tt1, mở màn hình đầu tiên có việc chờ duyệt.

**Kết quả mong đợi.**

- Form hành động có nhóm ô của sổ: phân loại tội phạm, ngày xảy ra, đơn vị lưu giữ, cán bộ quản lý, tình trạng hồ sơ, danh sách bị can TĐC; ngày hết thời hiệu hiện 05/05/2030 khi đủ dữ liệu.
- Sau khi trình: Vụ án vẫn "Đang điều tra" và hiện nhãn "Đang chờ duyệt: <tên hành động tạm đình chỉ>".
- Sổ không có bản ghi nào của VA-DT-1.
- tt1 thấy hành động này trong danh sách chờ duyệt của mình.

**Lỗi mà kịch bản này bắt.** Bản ghi sổ được mở ngay lúc trình, trước khi có người duyệt.


### SDC-03-12 — Hành động Tạm đình chỉ được duyệt và thực thi: sổ có bản ghi kèm trạng thái, giai đoạn trước và bị can

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-27, AC-98 | E2E | P1 / S2 | tt1 | web | L2 bước 3, 5 | QR-01, QR-08, QR-14 | không |

**Điều kiện đầu.** Tiếp theo SDC-03-11: hành động TĐC của VA-DT-1 đang chờ duyệt.

**Dữ liệu.** Hành động đang chờ của VA-DT-1.

**Các bước.**

1. Đăng nhập tt1, duyệt hành động, rồi thực thi.
2. Đọc thông báo sau khi thực thi; bấm liên kết.
3. Đọc bản ghi sổ: tab Thông tin chung, tab Bị can.
4. Mở VA-DT-1.
5. Đăng nhập cb1 (người trình), mở danh sách hành động của VA-DT-1.

**Kết quả mong đợi.**

- Người thực thi thấy liên kết tới bản ghi sổ mới; liên kết mở đúng bản ghi.
- Bản ghi: "Đang hiệu lực", Nguồn "Từ Vụ án", "Trạng thái trước: Đang điều tra", giai đoạn trước là giai đoạn ban đầu; số QĐ "08/QĐ-TĐC", ngày 09/12/2026.
- Tab Bị can có đúng 2 bị can đã chọn.
- VA-DT-1 ở "Tạm đình chỉ", nhãn "Đang chờ duyệt" đã mất, có dải dẫn tới bản ghi sổ.
- cb1 thấy trạng thái hành động là đã thực thi.

**Lỗi mà kịch bản này bắt.** Bản ghi được tạo mà thiếu giai đoạn trước hoặc thiếu bị can đã nhập ở form hành động.


### SDC-03-13 — Hành động Tạm đình chỉ bị từ chối duyệt: không có bản ghi sổ, nhãn chờ duyệt mất

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-27 | RED | P1 / S2 | tt1 | web | L2 lỗi | QR-08, QR-01 | không |

**Điều kiện đầu.** VA-DT-2 đang điều tra; cb1 đã trình hành động Tạm đình chỉ với đủ nhóm ô của sổ.

**Dữ liệu.** Lý do từ chối: "chưa đủ căn cứ".

**Các bước.**

1. Đăng nhập tt1, mở hành động chờ duyệt của VA-DT-2, từ chối với lý do.
2. Mở VA-DT-2.
3. Mở Sổ tạm đình chỉ, lọc theo hồ sơ gốc VA-DT-2, mọi trạng thái.

**Kết quả mong đợi.**

- VA-DT-2 vẫn "Đang điều tra"; nhãn "Đang chờ duyệt: …" không còn.
- Sổ không có bản ghi nào của VA-DT-2 ở bất kỳ trạng thái nào.
- Các cột TĐC của Vụ án (số, ngày QĐ, số lần) không đổi.

**Lỗi mà kịch bản này bắt.** Bản ghi nháp được tạo lúc trình và còn sót lại sau khi bị từ chối.


### SDC-03-14 — Vụ án đang có hành động Tạm đình chỉ chờ duyệt: người khác không trình thêm được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-27 | RED | P1 / S2 | tt1 | web | L2 | QR-05 | không |

**Điều kiện đầu.** VA-DT-2 đang có hành động Tạm đình chỉ do cb1 trình, chưa duyệt.

**Dữ liệu.** Hành động TĐC thứ hai với QĐ "09/QĐ-TĐC".

**Các bước.**

1. Đăng nhập tt1, mở VA-DT-2, chọn "Tạm đình chỉ", nhập và trình.
2. Mở danh sách hành động của VA-DT-2.

**Kết quả mong đợi.**

- Lần trình thứ hai bị từ chối bằng lời nói rõ đang có hành động chờ duyệt.
- Danh sách hành động vẫn chỉ có một hành động TĐC đang chờ; sổ không có bản ghi.

**Lỗi mà kịch bản này bắt.** Hai hành động TĐC cùng được thực thi sinh hai bản ghi cho một vụ án.


### SDC-03-15 — Đình chỉ một Vụ án đang điều tra bằng hành động pháp lý: Sổ đình chỉ có bản ghi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-27, AC-30 | E2E | P1 / S2 | cb1 | web | L2; S-03 | QR-01, QR-08 | không |

**Điều kiện đầu.** VA-DT-2 đã nhận quản trị, đang điều tra, không có hành động nào đang chờ.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ đình chỉ "03/QĐ-ĐC" ngày 08/12/2026, căn cứ; nhóm ô của sổ: phân loại Ít nghiêm trọng, ngày xảy ra 10/10/2022, đơn vị T1, cán bộ cb1.

**Các bước.**

1. Đăng nhập cb1, mở VA-DT-2, chọn "Đình chỉ", nhập, trình.
2. Mở Sổ đình chỉ, lọc theo hồ sơ gốc VA-DT-2.
3. Đăng nhập tt1, duyệt và thực thi.
4. Mở Sổ đình chỉ, lọc theo hồ sơ gốc VA-DT-2; mở bản ghi.
5. Mở VA-DT-2, đọc các ô đình chỉ của Vụ án.

**Kết quả mong đợi.**

- Trước khi thực thi: Sổ ĐC không có bản ghi của VA-DT-2.
- Sau khi thực thi: Sổ ĐC có đúng một bản ghi "Đang hiệu lực" mã DC-2026-…, Nguồn "Từ Vụ án", trạng thái trước Đang điều tra.
- Bản ghi hiện "Còn thời hiệu tới 10/10/2027", không màu.
- VA-DT-2 ở "Đình chỉ"; số và ngày QĐ đình chỉ trên Vụ án bằng "03/QĐ-ĐC", 08/12/2026.
- Sổ TĐC không có bản ghi nào của VA-DT-2.

**Lỗi mà kịch bản này bắt.** Hành động đình chỉ chỉ đổi trạng thái Vụ án, không mở bản ghi Sổ ĐC hoặc mở nhầm sang Sổ TĐC.


### SDC-03-16 — Vụ án chưa nhận quản trị: tạm đình chỉ và đình chỉ qua hộp thoại, lưu là có bản ghi ngay

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-28 | E2E | P1 / S2 | cb1 | web | L2 bước 4 | QR-01, QR-02 | không |

**Điều kiện đầu.** Dữ liệu thử gieo riêng hai Vụ án CHƯA nhận quản trị, đang điều tra, của T1 (ĐTV cb1), gọi là VA-A và VA-B; các Vụ án khác của bộ mẫu đã nhận quản trị. Không đổi công tắc nào của môi trường.

**Dữ liệu.** VA-A: QĐ TĐC "21/QĐ-TĐC" ngày 09/12/2026, lý do, căn cứ. VA-B: QĐ đình chỉ "05/QĐ-ĐC" ngày 09/12/2026.

**Các bước.**

1. Đăng nhập cb1, mở VA-A, chọn "Tạm đình chỉ".
2. Nhập, bấm Lưu.
3. Mở VA-B, chọn "Đình chỉ", nhập, lưu.
4. Mở hai sổ, lọc theo hai Vụ án.
5. Dữ liệu thử đưa VA-A sang diện đã nhận quản trị; mở bản ghi của VA-A, bấm "Phục hồi".

**Kết quả mong đợi.**

- Hiện hộp thoại có các ô như hộp thoại của Vụ việc (không phải form hành động có trình duyệt).
- Lưu xong Vụ án đổi trạng thái ngay, có thông báo kèm mã sổ.
- Sổ TĐC có bản ghi đang hiệu lực của VA-A; Sổ ĐC có bản ghi đang hiệu lực của VA-B; cả hai ghi trạng thái trước Đang điều tra.
- Sau khi VA-A được nhận quản trị: bản ghi đã có giữ nguyên; bấm Phục hồi nay mở hành động pháp lý có duyệt (thao tác tiếp theo đi đường của Vụ án lúc đó).

**Lỗi mà kịch bản này bắt.** Đường hộp thoại của Vụ án chưa nhận quản trị đổi trạng thái mà bỏ qua sổ.


### SDC-03-17 — Từ Sổ: "Thêm từ Vụ việc" và "Thêm từ Vụ án" chỉ liệt kê hồ sơ được phép và mở đúng nơi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-29 | GREEN | P1 / S2 | cb1 | web | S-01 → S-10 / M-02 | QR-20, QR-23, QR-14, QR-12 | không |

**Điều kiện đầu.** VV-XM-1 (Đang xác minh, T1), VV-GQ-1 (Đã giải quyết), VV-DO-1 (đang TĐC), một Vụ việc Đang xác minh của T2; VA-DT-1 (Đang điều tra, T1).

**Dữ liệu.** Các hồ sơ ở cột Điều kiện đầu.

**Các bước.**

1. Đăng nhập cb1, mở Sổ tạm đình chỉ, bấm "Thêm từ Vụ việc".
2. Gõ lần lượt một phần mã không dấu của VV-XM-1, VV-GQ-1, VV-DO-1, Vụ việc của T2.
3. Chọn VV-XM-1.
4. Đóng, bấm "Thêm từ Vụ án", gõ mã VA-DT-1, chọn.
5. Sang Sổ đình chỉ, tìm nút "Thêm từ Vụ việc".

**Kết quả mong đợi.**

- Ô chọn là ô gõ-để-tìm; chỉ VV-XM-1 xuất hiện. VV-GQ-1 (không được phép TĐC), VV-DO-1 (đã TĐC) và Vụ việc của T2 (ngoài phạm vi sửa) không xuất hiện.
- Chọn VV-XM-1 mở hộp thoại Tạm đình chỉ của chính VV-XM-1 với dữ liệu điền sẵn.
- Chọn VA-DT-1 mở hành động pháp lý Tạm đình chỉ của VA-DT-1 (Vụ án đã nhận quản trị).
- Sổ đình chỉ chỉ có "Thêm từ Vụ án", không có "Thêm từ Vụ việc".

**Lỗi mà kịch bản này bắt.** Ô chọn liệt kê hồ sơ không thể TĐC khiến người dùng chọn rồi mới bị từ chối.


### SDC-03-18 — Các ô TĐC cũ của Vụ việc khớp bản ghi sổ sau khi tạm đình chỉ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-30 | GREEN | P1 / S2 | cb1 | web | M-01; /reports/tdac | QR-06, QR-08 | không |

**Điều kiện đầu.** cb1 vừa tạm đình chỉ VV-XM-1 như SDC-03-01 (QĐ "145/QĐ-TĐC", 10/12/2026, phân loại Nghiêm trọng, ngày xảy ra 08/03/2018).

**Dữ liệu.** VV-XM-1 và bản ghi sổ của nó.

**Các bước.**

1. Mở form VV-XM-1, đọc các ô TĐC: số QĐ, ngày QĐ, lý do, căn cứ, số lần TĐC, ngày hết thời hiệu.
2. Mở bản ghi sổ, đọc các ô tương ứng.
3. Mở Báo cáo TĐC vụ việc (`/reports/tdac`), tìm dòng của VV-XM-1.

**Kết quả mong đợi.**

- Trên Vụ việc: số QĐ "145/QĐ-TĐC", ngày 10/12/2026, lý do và căn cứ đúng như đã nhập, số lần TĐC = 1, ngày hết thời hiệu 08/03/2028.
- Sáu giá trị đó bằng đúng giá trị trên bản ghi sổ.
- Báo cáo TĐC hiện VV-XM-1 với cùng số, ngày QĐ và ngày hết thời hiệu.

**Lỗi mà kịch bản này bắt.** Sổ có dữ liệu nhưng cột cũ của Vụ việc trống, làm Báo cáo TĐC thiếu dòng.


### SDC-03-19 — Các ô TĐC cũ của Vụ án khớp bản ghi sổ sau khi hành động pháp lý được thực thi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-30 | GREEN | P1 / S2 | cb1 | web | M-02; /reports/tdac | QR-06, QR-08 | không |

**Điều kiện đầu.** Tiếp theo SDC-03-12: VA-DT-1 đã TĐC bằng hành động pháp lý (QĐ "08/QĐ-TĐC", 09/12/2026).

**Dữ liệu.** VA-DT-1 và bản ghi sổ của nó.

**Các bước.**

1. Đăng nhập cb1, mở form VA-DT-1, tab "Vụ án TĐC".
2. Đọc số QĐ, ngày QĐ, lý do, số lần TĐC, ngày hết thời hiệu.
3. Mở Báo cáo TĐC vụ án (`/reports/tdac`), tìm dòng của VA-DT-1.

**Kết quả mong đợi.**

- Tab "Vụ án TĐC": số QĐ "08/QĐ-TĐC", ngày 09/12/2026, lý do đúng như đã nhập, số lần TĐC = 1, ngày hết thời hiệu 05/05/2030.
- Các giá trị bằng đúng giá trị trên bản ghi sổ.
- Báo cáo TĐC vụ án có VA-DT-1 với cùng số liệu.

**Lỗi mà kịch bản này bắt.** Hành động pháp lý vẫn không ghi các cột mà báo cáo đọc.


### SDC-03-20 — Tạm đình chỉ lần hai một Vụ việc đã phục hồi: bản ghi mới "Lần thứ 2", bản ghi cũ còn nguyên

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-31 | E2E | P1 / S2 | cb1 | web | L1; S-01 | QR-06, QR-08 | không |

**Điều kiện đầu.** VV-XM-1 đã TĐC (SDC-03-01) rồi được phục hồi về Đang xác minh với QĐ phục hồi "02/QĐ-PH"; bản ghi thứ nhất ở "Đã phục hồi".

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ TĐC lần hai: "201/QĐ-TĐC", ngày 11/12/2026.

**Các bước.**

1. Đăng nhập cb1, chép lại mọi ô của bản ghi thứ nhất.
2. Mở VV-XM-1, bấm "Tạm đình chỉ", nhập QĐ lần hai, lưu.
3. Mở Sổ tạm đình chỉ, lọc theo hồ sơ gốc VV-XM-1, mọi trạng thái.
4. Mở form VV-XM-1, đọc số lần TĐC.

**Kết quả mong đợi.**

- Sổ có hai bản ghi của VV-XM-1: bản ghi cũ "Đã phục hồi" Lần thứ 1; bản ghi mới "Đang hiệu lực" Lần thứ 2 với mã khác.
- Mọi ô của bản ghi cũ (số QĐ, ngày, QĐ phục hồi, trạng thái) đúng như bản đã chép.
- Cột số lần TĐC của Vụ việc = 2; số và ngày QĐ TĐC trên Vụ việc là của lần hai.

**Lỗi mà kịch bản này bắt.** Lần TĐC thứ hai ghi đè lên bản ghi cũ làm mất lịch sử lần một.


### SDC-03-21 — "Lần thứ" lấy số lớn hơn giữa cột số lần của hồ sơ và số bản ghi đã có, cộng 1

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-31 | BOUNDARY | P1 / S2 | cb1 | web | L1 | QR-06 | không |

**Điều kiện đầu.** VV-3-LAN đang ở Đang xác minh; cột số lần TĐC của nó là 3 (dữ liệu cũ); sổ chỉ có 1 bản ghi đã phục hồi của nó.

**Dữ liệu.** QĐ "77/QĐ-TĐC" ngày 10/12/2026.

**Các bước.**

1. Đăng nhập cb1, tạm đình chỉ VV-3-LAN.
2. Mở bản ghi mới, đọc "Lần thứ".
3. Mở form VV-3-LAN, đọc số lần TĐC.

**Kết quả mong đợi.**

- Bản ghi mới ghi "Lần thứ 4" (số lớn hơn giữa 3 và 1, cộng 1), không phải 2.
- Cột số lần TĐC của Vụ việc = 4, không giảm xuống 2.

**Lỗi mà kịch bản này bắt.** "Lần thứ" chỉ đếm bản ghi sổ nên làm tụt số lần TĐC đã ghi nhận trước khi có sổ.


### SDC-03-22 — Trình hành động Tạm đình chỉ cho Vụ án đã có bản ghi đang hiệu lực bị từ chối kèm liên kết

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-98 | RED | P1 / S2 | cb1 | api | L2 lỗi | QR-05, QR-14 | không |

**Điều kiện đầu.** VA-2BC đang Tạm đình chỉ, có bản ghi R-VA-2BC đang hiệu lực.

**Dữ liệu.** Hành động Tạm đình chỉ với QĐ "55/QĐ-TĐC".

**Các bước.**

1. Đăng nhập cb1, mở VA-2BC trên giao diện, xem các hành động chọn được.
2. Bằng phiên cb1, gọi `POST /cases/:id/actions` tạo hành động Tạm đình chỉ cho VA-2BC rồi gửi trình.
3. Lọc Sổ tạm đình chỉ theo hồ sơ gốc VA-2BC.

**Kết quả mong đợi.**

- Hành động không trình được; lời từ chối nêu Vụ án đã có bản ghi đang hiệu lực và kèm liên kết (mã) tới R-VA-2BC.
- Không có hành động TĐC mới nào ở trạng thái chờ duyệt.
- Sổ vẫn chỉ có R-VA-2BC cho Vụ án này.

**Lỗi mà kịch bản này bắt.** Hành động trùng được trình, tới lúc thực thi mới vỡ ở ràng buộc một bản ghi hiệu lực.


### SDC-03-23 — Vụ án đang tạm đình chỉ bị đình chỉ không do thời hiệu bằng `DISCONTINUE_SUSPENDED`: bản ghi TĐC đóng và Sổ ĐC có bản ghi nối

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-92, AC-112 | E2E | P1 / S2 | tt1 | web | L2 bước 6; S-02 → S-04 | QR-08, QR-14, QR-01 | không |

**Điều kiện đầu.** Phiên bản quy tắc chứa hai hành động mới đã được phát hành. VA-2BC đã nhận quản trị, đang TĐC; R-VA-2BC đang hiệu lực và còn thời hiệu (D 05/05/2030). cb1 đã trình hành động `DISCONTINUE_SUSPENDED` (đình chỉ khi đang tạm đình chỉ, căn cứ khác thời hiệu) với QĐ "06/QĐ-ĐC" ngày 10/12/2026, căn cứ "hành vi không cấu thành tội phạm".

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Hành động `DISCONTINUE_SUSPENDED` đang chờ duyệt của VA-2BC.

**Các bước.**

1. Đăng nhập cb1, mở R-VA-2BC khi hành động còn chờ duyệt.
2. Đăng nhập tt1, mở danh sách việc chờ duyệt; duyệt rồi thực thi hành động.
3. Mở R-VA-2BC.
4. Bấm liên kết sang bản ghi Sổ ĐC; từ đó bấm liên kết "Sinh từ bản ghi TDC-…".
5. Mở VA-2BC, đọc các ô đình chỉ.

**Kết quả mong đợi.**

- Khi chờ duyệt: R-VA-2BC vẫn "Đang hiệu lực" kèm nhãn "Đang chờ duyệt: <tên hành động đình chỉ>"; Sổ ĐC chưa có bản ghi của VA-2BC.
- Hành động đi qua trình → duyệt → thực thi: tt1 không thực thi được trước khi duyệt.
- Sau khi thực thi: R-VA-2BC ở trạng thái "Chuyển đình chỉ".
- Sổ ĐC có một bản ghi mới "Đang hiệu lực" của VA-2BC, số QĐ "06/QĐ-ĐC", có dòng "Sinh từ bản ghi" mang mã của R-VA-2BC; hai liên kết qua lại mở đúng bản ghi.
- VA-2BC ở "Đình chỉ"; số và ngày QĐ đình chỉ trên Vụ án bằng "06/QĐ-ĐC", 10/12/2026.

**Lỗi mà kịch bản này bắt.** Vụ án sang Đình chỉ mà bản ghi TĐC vẫn "Đang hiệu lực", tiếp tục sinh cảnh báo thời hiệu.


### SDC-03-24 — Sửa thẳng Vụ án chưa nhận quản trị: đưa vào Tạm đình chỉ cũng mở bản ghi sổ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-109 | STATE | P1 / S2 | cb1 | api | L2 bước 4 | QR-08 | không |

**Điều kiện đầu.** Dữ liệu thử gieo riêng một Vụ án CHƯA nhận quản trị, đang điều tra, của T1, gọi là VA-C. Không đổi công tắc nào của môi trường.

**Dữ liệu.** Thân yêu cầu như đường sửa thẳng đang dùng: trạng thái Tạm đình chỉ, lý do, ngày TĐC 09/12/2026.

**Các bước.**

1. Bằng phiên cb1, gọi `PUT /cases/:id` cho VA-C với thân ở cột Dữ liệu.
2. Đăng nhập cb1 trên giao diện, mở Sổ tạm đình chỉ, lọc theo hồ sơ gốc VA-C.
3. Mở VA-C, đọc số lần TĐC.

**Kết quả mong đợi.**

- Lệnh thành công, VA-C ở "Tạm đình chỉ".
- Sổ TĐC có đúng một bản ghi "Đang hiệu lực" của VA-C, trạng thái trước Đang điều tra, mang cờ "Thiếu thông tin".
- Số lần TĐC của Vụ án = 1.

**Lỗi mà kịch bản này bắt.** Đường sửa thẳng của Vụ án chưa nhận quản trị đi vòng qua sổ nên hồ sơ TĐC không có bản ghi.


### SDC-03-25 — Sửa thẳng Vụ án chưa nhận quản trị: đưa ra khỏi Tạm đình chỉ cũng đóng bản ghi sổ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-109 | STATE | P1 / S2 | cb1 | api | L2 bước 4; L5 | QR-08 | không |

**Điều kiện đầu.** Tiếp theo SDC-03-24: VA-C đang TĐC, có một bản ghi đang hiệu lực. VA-C vẫn là Vụ án chưa nhận quản trị.

**Dữ liệu.** Thân yêu cầu: trạng thái Đang điều tra, số QĐ phục hồi "04/QĐ-PH", ngày 10/12/2026.

**Các bước.**

1. Bằng phiên cb1, gọi `PUT /cases/:id` cho VA-C với thân ở cột Dữ liệu.
2. Mở Sổ tạm đình chỉ, lọc theo hồ sơ gốc VA-C, mọi trạng thái.
3. Gọi tiếp `PUT /cases/:id` đưa VA-C sang Đình chỉ; mở Sổ đình chỉ.

**Kết quả mong đợi.**

- VA-C về "Đang điều tra"; bản ghi sổ của nó thành "Đã phục hồi"; sổ không còn bản ghi đang hiệu lực nào của VA-C.
- Sau lệnh đình chỉ: Sổ ĐC có đúng một bản ghi "Đang hiệu lực" của VA-C.

**Lỗi mà kịch bản này bắt.** Vụ án đã về điều tra mà bản ghi TĐC vẫn đang hiệu lực, thành bản ghi lệch.


### SDC-03-26 — Vụ án đã nhận quản trị: `PUT /cases/:id` đổi trạng thái vào hoặc ra Tạm đình chỉ, Đình chỉ bị từ chối dù công tắc quản trị ở trạng thái nào

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-109 | RED | P1 / S2 | cb1 | api | L2; PUT /cases/:id | QR-05 | không |

**Điều kiện đầu.** VA-DT-2 đã nhận quản trị, đang điều tra. VA-2BC đã nhận quản trị, đang Tạm đình chỉ với R-VA-2BC đang hiệu lực. Ghi lại trạng thái công tắc quản trị của môi trường thử.

**Dữ liệu.** Ba thân yêu cầu đổi trạng thái: VA-DT-2 → Tạm đình chỉ (lý do, ngày TĐC 09/12/2026); VA-DT-2 → Đình chỉ; VA-2BC → Đang điều tra (số QĐ phục hồi "04/QĐ-PH", ngày 10/12/2026).

**Các bước.**

1. Bằng phiên cb1, gọi `PUT /cases/:id` với từng thân trong ba thân.
2. Bằng phiên qt, đổi công tắc quản trị của môi trường sang trạng thái còn lại; bằng phiên cb1 gửi lại ba thân.
3. Trả công tắc về trạng thái đã ghi.
4. Mở hai sổ, lọc theo VA-DT-2 và VA-2BC, mọi trạng thái; mở hai Vụ án và lịch sử trạng thái của chúng.

**Kết quả mong đợi.**

- Ba lệnh bị từ chối kèm mã lỗi và lời nói việc đổi trạng thái của Vụ án này phải làm bằng hành động pháp lý; không lệnh nào trả lỗi máy chủ.
- Sau khi đổi công tắc, ba lệnh vẫn bị từ chối y như lần đầu (khoá đi theo từng Vụ án đã nhận quản trị, không theo công tắc).
- VA-DT-2 vẫn "Đang điều tra" và hai sổ không có bản ghi nào của nó; VA-2BC vẫn "Tạm đình chỉ" và R-VA-2BC vẫn "Đang hiệu lực".
- Lịch sử trạng thái của hai Vụ án không có dòng mới.

**Lỗi mà kịch bản này bắt.** Khoá đường sửa thẳng gắn vào công tắc, nên chỉ cần đổi công tắc là Vụ án đã nhận quản trị bị đưa vào hoặc ra Tạm đình chỉ không qua duyệt.


### SDC-03-27 — Hành động `DISCONTINUE_SUSPENDED`: bắt buộc số QĐ, ngày QĐ và căn cứ khác thời hiệu; Vụ án không ở Tạm đình chỉ thì không trình được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-112 | RED | P1 / S2 | cb1 | web | L2 bước 6; M-02 | QR-18, QR-05, QR-11, QR-16 | không |

**Điều kiện đầu.** Phiên bản quy tắc chứa hai hành động mới đã được phát hành. Ba Vụ án đã nhận quản trị của T1: VA-2BC đang Tạm đình chỉ (R-VA-2BC đang hiệu lực, còn thời hiệu), VA-DT-2 đang điều tra, VA-DC-1 đang Đình chỉ.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Lượt 1: trống số QĐ. Lượt 2: trống ngày QĐ. Lượt 3: trống căn cứ. Lượt 4: căn cứ là mục hết thời hiệu truy cứu trách nhiệm hình sự của danh mục. Lượt 5 (đủ): QĐ "12/QĐ-ĐC" ngày 10/12/2026, căn cứ "hành vi không cấu thành tội phạm".

**Các bước.**

1. Đăng nhập cb1, mở VA-2BC, chọn hành động đình chỉ khi đang tạm đình chỉ; thử lượt 1 đến 4, mỗi lượt bấm trình.
2. Thử lượt 5, bấm trình; mở danh sách hành động của VA-2BC và mở R-VA-2BC.
3. Mở VA-DT-2 và VA-DC-1, tìm hành động này trong các hành động chọn được.
4. Bằng phiên cb1, gọi `POST /cases/:id/actions` tạo hành động `DISCONTINUE_SUSPENDED` cho VA-DT-2 rồi cho VA-DC-1 với dữ liệu của lượt 5 và gửi trình.
5. Đăng nhập tt1, mở danh sách việc chờ duyệt; tìm nút thực thi của hành động vừa trình.

**Kết quả mong đợi.**

- Lượt 1–3: không trình được; lỗi bằng tiếng Việt cạnh đúng ô thiếu; các ô khác giữ giá trị.
- Lượt 4: không trình được; lời báo nói hành động này chỉ nhận căn cứ khác thời hiệu.
- Lượt 5: trình được; hành động ở trạng thái chờ duyệt; R-VA-2BC vẫn "Đang hiệu lực" kèm nhãn "Đang chờ duyệt: <tên hành động>"; VA-2BC vẫn "Tạm đình chỉ".
- VA-DT-2 (Đang điều tra) và VA-DC-1 (Đình chỉ) không có hành động này để chọn; hai lệnh gọi thẳng bị từ chối với lời nói Vụ án không ở Tạm đình chỉ; hai Vụ án đó không có hành động nào ở trạng thái chờ duyệt.
- tt1 thấy đúng một hành động chờ duyệt, của VA-2BC; chưa duyệt thì không thực thi được.

**Lỗi mà kịch bản này bắt.** Hành động mới trình được cho Vụ án đang điều tra, thành một đường đình chỉ thứ hai bỏ qua kiểm tra của giai đoạn điều tra.

**Ghi chú.** SPEC không nêu cách hệ thống nhận biết "căn cứ khác thời hiệu"; lượt 4 chỉ chạy được khi danh mục căn cứ có mục hết thời hiệu, không có thì ghi KHÔNG CHẠY cho riêng lượt đó.


### SDC-03-28 — Trước khi phiên bản quy tắc chứa hai hành động mới được phát hành: nút vô hiệu kèm lý do, API trả mã lỗi riêng; soạn, người thứ hai duyệt, phát hành thì trình được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-113 | STATE | P1 / S2 | qt | web | L2 bước 8; M-02; S-04; màn quản lý phiên bản quy tắc | QR-17, QR-05, QR-27, QR-08 | không |

**Điều kiện đầu.** Môi trường thử ở trạng thái ngay sau triển khai: phiên bản quy tắc đang phát hành CHƯA chứa `RESTORE_DISCONTINUED` và `DISCONTINUE_SUSPENDED` (kịch bản này không dùng mặc định "đã phát hành" của bộ mẫu). VA-2BC đã nhận quản trị, đang Tạm đình chỉ với R-VA-2BC; VA-DC-1 đã nhận quản trị, đang Đình chỉ với R-DC-1 còn thời hiệu. Người soạn: qt. Người duyệt thứ hai: một tài khoản quản trị khác có quyền duyệt phiên bản quy tắc (gọi là qt2).

**Dữ liệu.** Đình chỉ VA-2BC: QĐ "13/QĐ-ĐC" ngày 10/12/2026, căn cứ "hành vi không cấu thành tội phạm". Phục hồi R-DC-1: QĐ "11/QĐ-PH" ngày 10/12/2026, căn cứ "có căn cứ mới".

**Các bước.**

1. Đăng nhập cb1, mở VA-2BC, tìm hành động đình chỉ khi đang tạm đình chỉ; mở R-DC-1 ở Sổ đình chỉ, tìm nút "Phục hồi".
2. Bằng phiên cb1, gọi `POST /cases/:id/actions` tạo và trình `DISCONTINUE_SUSPENDED` cho VA-2BC, rồi `RESTORE_DISCONTINUED` cho VA-DC-1.
3. Đăng nhập qt, soạn phiên bản quy tắc mới chứa hai mã hành động; tự duyệt phiên bản vừa soạn.
4. Đăng nhập qt2, duyệt phiên bản; phát hành.
5. Đăng nhập cb1, tải lại VA-2BC và R-DC-1; trình hành động đình chỉ cho VA-2BC và hành động phục hồi cho R-DC-1 với dữ liệu ở cột Dữ liệu.

**Kết quả mong đợi.**

- Trước khi phát hành: hai nút hiện nhưng bị vô hiệu, kèm lời "Chưa dùng được: phiên bản quy tắc chứa hành động này chưa được phát hành".
- Hai lệnh gọi thẳng bị từ chối với một mã lỗi riêng cho trường hợp này (không phải lỗi máy chủ); không hành động nào được tạo; hai bản ghi sổ và hai Vụ án không đổi.
- qt tự duyệt phiên bản mình soạn: bị từ chối bằng lời nói cần người thứ hai duyệt; phiên bản vẫn chưa phát hành.
- Sau khi qt2 duyệt và phiên bản được phát hành: hai nút bấm được, không còn lời "Chưa dùng được".
- Cả hai hành động trình được và ở trạng thái chờ duyệt; R-VA-2BC và R-DC-1 hiện nhãn "Đang chờ duyệt: <tên hành động>".

**Lỗi mà kịch bản này bắt.** Ngay sau khi triển khai người dùng bấm hành động mới và nhận lỗi trần của máy chủ, hoặc một người tự soạn rồi tự phát hành phiên bản quy tắc.

**Khối tầng sâu chưa khai.** lệnh soạn, duyệt, phát hành phiên bản quy tắc: SPEC chưa nêu địa chỉ route


### SDC-03-29 — `POST /cases` kèm trạng thái Tạm đình chỉ hoặc Đình chỉ bị từ chối, không Vụ án nào được tạo

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-114 | RED | P1 / S2 | cb1 | api | POST /cases | QR-05 | không |

**Điều kiện đầu.** cb1 có quyền tạo Vụ án của T1. Ghi lại tổng số Vụ án và tổng số bản ghi của hai sổ.

**Dữ liệu.** Thân tạo Vụ án hợp lệ (tổ T1, ĐTV cb1, ngày tiếp nhận 10/12/2026) gửi ba lần với ba tên khác nhau: "ZXQ-TDC" kèm trạng thái Tạm đình chỉ; "ZXQ-DC" kèm trạng thái Đình chỉ; "ZXQ-THUONG" không kèm trạng thái.

**Các bước.**

1. Bằng phiên cb1, gọi `POST /cases` với thân "ZXQ-TDC".
2. Gọi với thân "ZXQ-DC".
3. Gọi với thân "ZXQ-THUONG".
4. Đếm tổng số Vụ án và tổng số bản ghi của hai sổ; tìm Vụ án theo ba tên.

**Kết quả mong đợi.**

- Hai lệnh kèm trạng thái Tạm đình chỉ, Đình chỉ bị từ chối kèm mã lỗi; không trả lỗi máy chủ.
- Lệnh không kèm trạng thái tạo được Vụ án "ZXQ-THUONG" ở "Tiếp nhận".
- Tổng số Vụ án tăng đúng 1; không có Vụ án nào tên "ZXQ-TDC" hay "ZXQ-DC".
- Tổng số bản ghi của hai sổ không đổi.

**Lỗi mà kịch bản này bắt.** Tạo thẳng một Vụ án ở Tạm đình chỉ qua API làm xuất hiện hồ sơ TĐC không có bản ghi sổ.

**Ghi chú.** Nửa còn lại của AC-114 ("Tạo hồ sơ mới" từ bản ghi sổ vẫn tạo được Vụ án ở trạng thái đó kèm bản ghi đã gắn) kiểm ở SDC-04-13.


### SDC-03-30 — Tạm đình chỉ lần sau: thời hiệu tính lại theo quy tắc; lần trước có sửa tay thì hộp thoại chỉ hiện gợi ý, không tự điền

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-123, AC-31 | EDGE | P1 / S2 | cb1 | web | S-10; L1 | QR-21, QR-09, QR-06 | không |

**Điều kiện đầu.** Vụ việc VV-ST của T1 (ĐTV cb1): Nghiêm trọng, xảy ra 08/03/2018. Ở lần TĐC thứ nhất, tt1 đã sửa tay ngày hết thời hiệu thành 08/03/2030 với lý do "cộng thời gian đối tượng trốn theo văn bản VKS số 12"; sau đó bản ghi được phục hồi. VV-ST đang ở Đang xác minh, bản ghi lần một ở "Đã phục hồi". VV-XM-1 chưa từng TĐC.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ TĐC lần hai "202/QĐ-TĐC" ngày 10/12/2026, lý do, căn cứ.

**Các bước.**

1. Đăng nhập cb1, mở VV-ST, bấm "Tạm đình chỉ"; đọc vùng thời hiệu của hộp thoại trước khi gõ.
2. Nhập QĐ lần hai, lưu.
3. Mở bản ghi mới và bản ghi lần một; mở form VV-ST.
4. Mở hộp thoại Tạm đình chỉ của VV-XM-1, đọc vùng thời hiệu.

**Kết quả mong đợi.**

- Ô ngày hết thời hiệu của hộp thoại hiện 08/03/2028 (Nghiêm trọng, 08/03/2018 + 10 năm), không phải 08/03/2030.
- Cạnh đó có gợi ý "Lần trước đã sửa tay: 08/03/2030, lý do cộng thời gian đối tượng trốn theo văn bản VKS số 12"; giá trị 08/03/2030 không được tự điền vào ô nào.
- Bản ghi mới ghi "Lần thứ 2", ngày hết thời hiệu 08/03/2028, cách tính theo ngày xảy ra (không phải "sửa tay"); form VV-ST cũng 08/03/2028.
- Bản ghi lần một vẫn "Đã phục hồi" với ngày hết thời hiệu 08/03/2030 và cách tính "sửa tay".
- Hộp thoại của VV-XM-1 (chưa lần nào sửa tay) không có dòng gợi ý.

**Lỗi mà kịch bản này bắt.** Lần tạm đình chỉ sau âm thầm kế thừa ngày sửa tay của lần trước, hoặc ghi đè ngày của bản ghi lịch sử.

