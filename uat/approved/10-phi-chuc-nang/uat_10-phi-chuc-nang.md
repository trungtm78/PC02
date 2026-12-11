# UAT — Phi chức năng (10-phi-chuc-nang)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g10.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo SDC-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| SDC-10-01 | AC-85 | Danh sách và thẻ thống kê với 5.000 bản ghi: lần chậm thứ ba trong 50 lần gọi không quá 1.000 ms |
| SDC-10-02 | AC-86 | Nhập tệp 2.000 dòng: xem trước xong trong 20 giây, xác nhận trong 30 giây |
| SDC-10-03 | AC-87 | Bộ tính cảnh báo 5.000 bản ghi chạy xong trong 60 giây |
| SDC-10-04 | AC-87 | Hai tiến trình tính cảnh báo chạy song song không gửi trùng chuông |
| SDC-10-05 | AC-88 | Migration chỉ thêm và chạy trên bản sao production không lỗi |
| SDC-10-06 | AC-88 | Sổ chưa có bản ghi nhập tay, Excel, rà soát: kịch bản lùi gỡ được bảng và cột mới, hệ thống cũ chạy lại bình thường |
| SDC-10-07 | AC-89 | Ở bề rộng 1366 px với dữ liệu dài: không cuộn ngang ngoài bảng, không ô nào đè nhau, tiêu đề cột còn thấy |
| SDC-10-08 | AC-88 | Sổ đã có bản ghi nhập tay, Excel hoặc rà soát: kịch bản lùi từ chối chạy; đường lùi là xuất Excel đầy đủ rồi tắt công tắc, dữ liệu giữ nguyên |
| SDC-10-09 | AC-118 | Mã bản ghi cấp từ bộ đếm riêng theo (sổ, năm QĐ): 20 lệnh tạo đồng thời ra 20 mã khác nhau, mã đã xoá không cấp lại, dãy số của văn bản khác không đổi |

### SDC-10-01 — Danh sách và thẻ thống kê với 5.000 bản ghi: lần chậm thứ ba trong 50 lần gọi không quá 1.000 ms

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-85 | BOUNDARY | P1 / S2 | tt1 | api | S-01 | QR-25 | không |

**Điều kiện đầu.** PostgreSQL tại máy thử có 5.000 bản ghi sổ (nhân bộ mẫu lên, đủ trạng thái và mức cảnh báo), tt1 thấy ít nhất 2.000 bản ghi. Máy chủ chạy bản dựng nghiệm thu, không có tải khác.

**Dữ liệu.** Lệnh danh sách: trang 20 dòng, lọc Phân loại = Nghiêm trọng, tìm "trom cap", sắp theo ngày hết thời hiệu. Lệnh thẻ thống kê với cùng bộ lọc. Mỗi lệnh 3 lần làm nóng rồi 50 lần đo.

**Các bước.**

1. Bằng phiên tt1, gọi lệnh danh sách 3 lần làm nóng rồi 50 lần, ghi thời gian từng lần.
2. Làm tương tự với lệnh thẻ thống kê.
3. Xếp 50 thời gian của mỗi loại giảm dần, lấy giá trị thứ ba.
4. Kiểm mọi lần gọi đều thành công và trả đúng 20 dòng.

**Kết quả mong đợi.**

- Lệnh danh sách: giá trị chậm thứ ba ≤ 1.000 ms.
- Lệnh thẻ thống kê: giá trị chậm thứ ba ≤ 1.000 ms.
- 100 lần gọi đo đều thành công, không lần nào lỗi hoặc hết giờ.
- Báo cáo ghi rõ cấu hình máy, số bản ghi thực có và cả 100 số đo.

**Lỗi mà kịch bản này bắt.** Tìm "mọi cột" quét toàn bảng nên danh sách chậm dần theo số bản ghi.

**Khối tầng sâu chưa khai.** perf_budget — route danh sách và route thẻ thống kê là route mới; ngân sách p95 = 1000 ms do AC-85 đặt, mẫu 50 lần mỗi loại


### SDC-10-02 — Nhập tệp 2.000 dòng: xem trước xong trong 20 giây, xác nhận trong 30 giây

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-86 | BOUNDARY | P1 / S2 | tt1 | web | S-05 | QR-03, QR-25, QR-01 | không |

**Điều kiện đầu.** F-2000 (2.000 dòng sạch của T1). Sổ đang có 5.000 bản ghi. Ghi lại tổng số bản ghi.

**Dữ liệu.** F-2000.

**Các bước.**

1. Đăng nhập tt1, chọn F-2000, bấm xem trước; bấm đồng hồ từ lúc bấm tới lúc bảng xem trước hiện đủ.
2. Bấm "Xác nhận nhập"; bấm đồng hồ tới lúc có thông báo kết quả.
3. Đếm tổng số bản ghi.

**Kết quả mong đợi.**

- Xem trước xong trong ≤ 20 giây; trong lúc chờ có dấu đang chạy.
- Xác nhận xong trong ≤ 30 giây; nút bị vô hiệu trong lúc ghi.
- Kết quả "Đã thêm 2.000, cập nhật 0, bỏ qua 0"; tổng số bản ghi tăng đúng 2.000.
- Trình duyệt không treo khi bảng xem trước 2.000 dòng hiện ra.

**Lỗi mà kịch bản này bắt.** Bước xác nhận ghi từng dòng với từng lần cấp mã riêng nên vượt giờ ở tệp lớn.

**Khối tầng sâu chưa khai.** perf_budget — lệnh xem trước và xác nhận là route mới; ngân sách 20 s và 30 s do AC-86 đặt


### SDC-10-03 — Bộ tính cảnh báo 5.000 bản ghi chạy xong trong 60 giây

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-87 | BOUNDARY | P1 / S2 | qt | cli | L9 | QR-06 | không |

**Điều kiện đầu.** 5.000 bản ghi Sổ TĐC đang hiệu lực có ngày hết thời hiệu; chưa bản ghi nào được tính mức (lượt đầu).

**Dữ liệu.** Một lượt chạy bộ tính cảnh báo.

**Các bước.**

1. Khởi chạy bộ tính, đo thời gian tới khi nó báo xong.
2. Đăng nhập ld, cộng số trên các thẻ mức; xuất "Danh sách" và đếm số bản ghi có mức.

**Kết quả mong đợi.**

- Lượt tính xong trong ≤ 60 giây.
- Sau lượt tính, mọi bản ghi trong 5.000 bản ghi có mức đúng theo ngày hết thời hiệu của nó (lấy mẫu 50 bản ghi so tay theo BR-10).
- Số trên thẻ khớp tệp xuất.

**Lỗi mà kịch bản này bắt.** Bộ tính xử lý từng bản ghi một giao dịch nên không kịp trong cửa sổ 07:00.


### SDC-10-04 — Hai tiến trình tính cảnh báo chạy song song không gửi trùng chuông

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-87 | RED | P1 / S2 | qt | cli | L9 | QR-08 | không |

**Điều kiện đầu.** 4 bản ghi của T1 (cán bộ quản lý cb1) cùng chạm mốc Đỏ trong lượt này; dùng 4 bản ghi (không quá 5) để mỗi người nhận chuông riêng từng bản ghi. Ghi lại số chuông của cb1, tt1.

**Dữ liệu.** 4 bản ghi cùng sang Đỏ; hai tiến trình tính khởi động cùng lúc.

**Các bước.**

1. Khởi chạy hai tiến trình tính cảnh báo cùng một thời điểm.
2. Chờ cả hai xong.
3. Đăng nhập cb1 và tt1, đếm chuông mới theo từng bản ghi.

**Kết quả mong đợi.**

- Cả hai tiến trình kết thúc không lỗi.
- cb1 có đúng 4 chuông mới, mỗi bản ghi đúng một; tt1 cũng vậy.
- Không bản ghi nào có hai chuông cùng mức cho cùng một người.

**Lỗi mà kịch bản này bắt.** Hai máy chủ cùng chạy lịch 07:00 làm mỗi người nhận chuông đôi.

**Khối tầng sâu chưa khai.** idempotency — đếm chuông theo người nhận và bản ghi cần truy vấn tới bảng mới; khai khi có


### SDC-10-05 — Migration chỉ thêm và chạy trên bản sao production không lỗi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-88 | GREEN | P1 / S2 | qt | cli | vận hành | QR-06 | không |

**Điều kiện đầu.** Một bản sao production ở phiên bản trước khi triển khai. Chụp đối chứng trước khi chạy: số Vụ việc, Vụ án, Đơn thư; số trên thẻ "Tạm đình chỉ", "Đình chỉ"; kết quả Báo cáo TĐC (`/reports/tdac`).

**Dữ liệu.** Lệnh migrate deploy của quy trình triển khai.

**Các bước.**

1. Chạy lệnh migrate trên bản sao.
2. Đọc kết quả lệnh.
3. Đọc nội dung các tệp migration của đợt này.
4. Khởi động máy chủ, gọi `GET /api/v1/health`; chụp lại bộ số đối chứng.

**Kết quả mong đợi.**

- Lệnh migrate kết thúc không lỗi.
- Các tệp migration chỉ có lệnh thêm bảng, thêm cột, thêm giá trị enum; không có lệnh xoá cột, xoá bảng, đổi kiểu cột đang có.
- Máy chủ khởi động, kiểm tra sức khoẻ trả `{"status":"ok"}`.
- Bộ số đối chứng sau migrate bằng trước migrate.

**Lỗi mà kịch bản này bắt.** Migration đổi kiểu một cột đang dùng làm deploy hỏng trên dữ liệu thật.


### SDC-10-06 — Sổ chưa có bản ghi nhập tay, Excel, rà soát: kịch bản lùi gỡ được bảng và cột mới, hệ thống cũ chạy lại bình thường

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-88 | GREEN | P1 / S2 | qt | cli | vận hành | QR-06 | không |

**Điều kiện đầu.** Tiếp theo SDC-10-05 trên cùng bản sao; trên bản sao đã tạm đình chỉ thêm 1 Vụ việc bằng bản mới (để có dữ liệu ở cả bảng mới lẫn cột cũ). Sổ chưa có bản ghi nhập tay, bản ghi nhập Excel hay dòng rà soát nào: chỉ có bản ghi sinh từ hồ sơ.

**Dữ liệu.** Kịch bản lùi của đợt này; bản dựng của phiên bản trước.

**Các bước.**

1. Chạy kịch bản lùi trên bản sao.
2. Khởi động bản dựng của phiên bản trước, gọi `GET /api/v1/health`.
3. Mở danh sách Vụ việc, Vụ án và Báo cáo TĐC; mở Vụ việc vừa tạm đình chỉ ở điều kiện đầu.

**Kết quả mong đợi.**

- Kịch bản lùi chạy không lỗi; bảng mới và cột mới không còn.
- Bản dựng cũ khởi động và trả `{"status":"ok"}`.
- Vụ việc vừa tạm đình chỉ vẫn ở Tạm đình chỉ với đủ số, ngày QĐ ở các ô TĐC cũ (không mất dữ liệu vì cột cũ vẫn được ghi).
- Báo cáo TĐC có dòng của Vụ việc đó.

**Lỗi mà kịch bản này bắt.** Lùi phiên bản làm mất các lần tạm đình chỉ đã ghi sau khi triển khai.


### SDC-10-07 — Ở bề rộng 1366 px với dữ liệu dài: không cuộn ngang ngoài bảng, không ô nào đè nhau, tiêu đề cột còn thấy

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-89 | UX | P1 / S2 | tt1 | web | S-01, S-02, S-03, S-05, S-09 | QR-25, QR-31, QR-33 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu (300 dòng Vụ việc TĐC của T1, R-DAI có nội dung 1.500 ký tự và bị can họ tên 60 ký tự, tên tổ dài, số QĐ "1949A/QĐ-ĐTTH"). Cửa sổ trình duyệt 1366 × 768, thu phóng 100%.

**Dữ liệu.** R-DAI; danh sách 300 dòng.

**Các bước.**

1. Đăng nhập tt1, mở Sổ tạm đình chỉ ở 1366 × 768; đo bề rộng nội dung trang so với bề rộng cửa sổ.
2. Cuộn bảng xuống cuối trang và sang phải; đặt mật độ gọn và mật độ rộng.
3. Tìm R-DAI, đọc ô Nội dung và ô Số bị can; mở form của nó, xem cả năm tab.
4. Đi qua 15 trang của danh sách liên tục.
5. Mở hộp thoại Nhập từ Excel với F-300, hộp thoại so sánh khi gộp, và Sổ đình chỉ.

**Kết quả mong đợi.**

- Trang không có thanh cuộn ngang; chỉ vùng bảng cuộn ngang được.
- Tiêu đề cột và cột Thao tác còn thấy khi cuộn dọc và ngang.
- Nội dung 1.500 ký tự được cắt gọn có dấu hiệu còn nữa và xem đủ được; không đè sang ô bên cạnh, không làm dòng cao bất thường che dòng khác.
- Họ tên 60 ký tự, tên tổ dài, số QĐ dài hiện đủ hoặc xuống dòng trong ô của nó; không chữ nào tràn ra ngoài ô, nút hay hộp thoại.
- Chuyển 15 trang liên tục trình duyệt không treo.
- Các hộp thoại nằm trọn trong cửa sổ 1366 × 768, nút xác nhận bấm tới được.

**Lỗi mà kịch bản này bắt.** Bảng nhiều cột đẩy cả trang cuộn ngang, nút Lưu của hộp thoại nằm ngoài màn hình.


### SDC-10-08 — Sổ đã có bản ghi nhập tay, Excel hoặc rà soát: kịch bản lùi từ chối chạy; đường lùi là xuất Excel đầy đủ rồi tắt công tắc, dữ liệu giữ nguyên

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-88 | RED | P1 / S2 | qt | cli | vận hành; S-01 | QR-05, QR-06 | không |

**Điều kiện đầu.** Bản sao production đã migrate (SDC-10-05). Ba lượt riêng trên bản sao, mỗi lượt bắt đầu từ sổ chỉ có bản ghi sinh từ hồ sơ: (a) tt1 thêm một bản ghi nhập tay (QĐ "412/QĐ" ngày 09/12/2026); (b) tt1 nhập một tệp Excel 2 dòng; (c) cb1 ghi nhận một lần rà soát cho một bản ghi sinh từ Vụ việc. Ghi lại tổng số bản ghi và số dòng rà soát của sổ ở mỗi lượt.

**Dữ liệu.** Kịch bản lùi của đợt này; công tắc `stay-register`.

**Các bước.**

1. Ở mỗi lượt (a), (b), (c): chạy kịch bản lùi; đọc kết quả; đếm lại bản ghi và dòng rà soát của sổ.
2. Ở lượt (a): đăng nhập qt, xuất "Đầy đủ" hai sổ; tắt công tắc `stay-register`.
3. Đăng nhập tt1: xem menu, dán địa chỉ sổ; mở danh sách Vụ việc và Báo cáo TĐC (`/reports/tdac`).
4. qt bật lại công tắc; tt1 mở sổ, tìm bản ghi "412/QĐ".

**Kết quả mong đợi.**

- Ở cả ba lượt, kịch bản lùi từ chối chạy và nêu lý do bằng lời (sổ đã có bản ghi nhập tay / nhập Excel / rà soát); không bảng, cột, bản ghi hay dòng rà soát nào bị gỡ.
- Tệp "Đầy đủ" tải được và có bản ghi "412/QĐ" với đủ các trường.
- Khi công tắc tắt: menu và địa chỉ sổ không dùng được; danh sách Vụ việc và Báo cáo TĐC chạy bình thường.
- Bật lại công tắc: bản ghi "412/QĐ" còn nguyên với mã cũ; tổng số bản ghi bằng số đã ghi.

**Lỗi mà kịch bản này bắt.** Lùi phiên bản bằng gỡ bảng xoá sạch các bản ghi nhập tay, nhập Excel và rà soát chỉ có ở bảng mới.


### SDC-10-09 — Mã bản ghi cấp từ bộ đếm riêng theo (sổ, năm QĐ): 20 lệnh tạo đồng thời ra 20 mã khác nhau, mã đã xoá không cấp lại, dãy số của văn bản khác không đổi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-118 | RED | P1 / S2 | tt1 | api | L3; S-01 | QR-03, QR-06 | không |

**Điều kiện đầu.** Ghi lại mã lớn nhất đang có của Sổ TĐC năm 2025 (TDC-2025-…). Ghi lại số kế tiếp sẽ cấp của mọi loại văn bản khác mà màn cấu hình số văn bản liệt kê, và mã của Đơn thư mới nhất.

**Dữ liệu.** 20 thân lệnh thêm bản ghi nhập tay Sổ TĐC hợp lệ của T1, số QĐ "501/QĐ" tới "520/QĐ", cùng ngày QĐ 15/05/2025. Một thân cho Sổ ĐC ngày QĐ 15/05/2025. Một thân Sổ TĐC ngày QĐ 15/05/2024. Một thân Sổ TĐC ngày QĐ 20/05/2025.

**Các bước.**

1. Bằng phiên tt1, gửi đồng thời 20 lệnh thêm bản ghi Sổ TĐC (20 kết nối).
2. Chép 20 mã trả về; lọc sổ theo ngày QĐ 15/05/2025.
3. Gửi lệnh thêm cho Sổ ĐC (năm 2025) và cho Sổ TĐC năm 2024.
4. Xoá bản ghi mang mã lớn nhất trong 20 mã (bản ghi nhập tay chưa gắn); gửi lệnh thêm bản ghi ngày QĐ 20/05/2025.
5. Đọc lại số kế tiếp của các loại văn bản khác; tạo một Đơn thư mới và đọc mã của nó.

**Kết quả mong đợi.**

- Cả 20 lệnh thành công, không lệnh nào lỗi vì xung đột bộ đếm; 20 mã dạng TDC-2025-NNNNN đôi một khác nhau và đều lớn hơn mã lớn nhất đã ghi.
- Bản ghi Sổ ĐC nhận mã DC-2025-… theo dãy riêng của Sổ ĐC; bản ghi ngày QĐ 15/05/2024 nhận mã TDC-2024-… theo dãy riêng của năm 2024.
- Sau khi xoá, bản ghi tạo thêm nhận mã lớn hơn mã vừa xoá; mã đã xoá không xuất hiện lại ở bản ghi nào.
- Số kế tiếp của mọi loại văn bản khác bằng số đã ghi; Đơn thư mới nhận đúng số kế tiếp của dãy Đơn thư.

**Lỗi mà kịch bản này bắt.** Hai lệnh tạo cùng lúc nhận cùng một mã, hoặc bộ đếm của sổ ăn vào dãy số của loại văn bản khác.

**Khối tầng sâu chưa khai.** idempotency — lệnh thêm bản ghi là route mới, chưa có địa chỉ

