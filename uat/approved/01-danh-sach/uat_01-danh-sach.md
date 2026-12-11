# UAT — Danh sách hai sổ (01-danh-sach)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g01.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo SDC-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| SDC-01-01 | AC-01 | Người có quyền xem thấy nhóm menu hai sổ ngay dưới Vụ án và bấm tới được |
| SDC-01-02 | AC-01, AC-74 | Menu của sổ ẩn với người không có quyền và chỉ hiện mục của sổ được cấp |
| SDC-01-03 | AC-02 | Hai thẻ loại Vụ việc và Vụ án của Sổ TĐC hiện đúng bộ cột và số lượng |
| SDC-01-04 | AC-03 | Danh sách mặc định chỉ hiện bản ghi đang hiệu lực, sắp theo thời hiệu gần nhất trước |
| SDC-01-05 | AC-03 | Phím tắt và công cụ của danh sách làm đúng việc ghi trên nó |
| SDC-01-06 | AC-03 | Ô tìm dạng thẻ tìm ra bản ghi theo cách người dùng thật gõ, ở mọi cột |
| SDC-01-07 | AC-03 | Chọn nhiều dòng: thanh hàng loạt nêu lý do cho dòng không hợp lệ và không chặn dòng hợp lệ |
| SDC-01-08 | AC-04 | Số trên mỗi thẻ thống kê bằng số dòng khi bấm thẻ, kể cả khi đang có bộ lọc khác |
| SDC-01-09 | AC-05 | Cột Thời hiệu hiện ngày, màu và chữ đúng cho từng trường hợp |
| SDC-01-10 | AC-05, AC-06 | Lọc và sắp xếp theo ngày hết thời hiệu |
| SDC-01-11 | AC-06, AC-80 | Từng tiêu chí của bộ lọc chỉ để lại dòng thoả tiêu chí và đều là ô gõ-để-tìm |
| SDC-01-12 | AC-07 | Bộ lọc, trang và sắp xếp được giữ khi mở bản ghi rồi quay lại, và nằm trên địa chỉ |
| SDC-01-13 | AC-08 | Xuất Excel "Danh sách" ra đúng cột đang hiện và đúng các dòng theo bộ lọc |
| SDC-01-14 | AC-08, AC-74 | Xuất "Đầy đủ" chỉ dành cho người có quyền xuất đầy đủ |
| SDC-01-15 | AC-08 | Xuất "Theo mẫu sổ" ra đúng bố cục tệp mẫu và nhập lại được |
| SDC-01-16 | AC-09 | Ba trạng thái trống của danh sách nói khác nhau và có đúng nút đi tiếp |
| SDC-01-17 | AC-10 | Sổ đình chỉ: danh sách không có thẻ loại, có bộ cột Vụ án đình chỉ và bộ thẻ thống kê riêng |
| SDC-01-18 | AC-10 | Sổ đình chỉ: tìm, lọc, giữ bộ lọc, xuất và trạng thái trống hoạt động như Sổ tạm đình chỉ |

### SDC-01-01 — Người có quyền xem thấy nhóm menu hai sổ ngay dưới Vụ án và bấm tới được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-01 | GREEN | P1 / S2 | cb1 | web | M-03 → S-01, S-03 | QR-12, QR-17, QR-29 | không |

**Điều kiện đầu.** Công tắc của hai sổ bật. cb1 có quyền xem cả hai sổ.

**Dữ liệu.** Tài khoản cb1.

**Các bước.**

1. Đăng nhập bằng cb1, nhìn menu bên trái.
2. Bấm mục "Sổ tạm đình chỉ".
3. Bấm mục "Sổ đình chỉ".
4. Bấm nút quay lại của trình duyệt.

**Kết quả mong đợi.**

- Menu có nhóm "Tạm đình chỉ – Đình chỉ" nằm ngay dưới mục Vụ án, gồm đúng hai mục "Sổ tạm đình chỉ" và "Sổ đình chỉ".
- Mỗi mục mở đúng danh sách của sổ đó; tiêu đề màn hình trùng tên mục menu (QR-29).
- Quay lại thì về danh sách Sổ tạm đình chỉ, không lỗi (QR-12).

**Lỗi mà kịch bản này bắt.** Nhóm menu đặt sai chỗ, hoặc mục menu dẫn tới màn hình của sổ kia.


### SDC-01-02 — Menu của sổ ẩn với người không có quyền và chỉ hiện mục của sổ được cấp

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-01, AC-74 | RED | P1 / S2 | kq | web | M-03 | QR-27, QR-26 | không |

**Điều kiện đầu.** Công tắc bật. kq không có quyền nào của hai sổ. Quản trị đã cấp riêng cho một tổ thử quyền xem Sổ TĐC mà không cấp Sổ ĐC (tài khoản ht tạm thời ở cấu hình này).

**Dữ liệu.** Tài khoản kq; tài khoản ht ở cấu hình chỉ có quyền xem Sổ TĐC.

**Các bước.**

1. Đăng nhập kq, nhìn menu.
2. Vẫn bằng kq, dán địa chỉ danh sách Sổ tạm đình chỉ (lấy từ phiên của cb1) vào thanh địa chỉ.
3. Đăng nhập ht, nhìn menu.
4. Bằng ht, dán địa chỉ danh sách Sổ đình chỉ.

**Kết quả mong đợi.**

- kq không thấy nhóm "Tạm đình chỉ – Đình chỉ".
- kq mở thẳng địa chỉ thì nhận lời giải thích không có quyền xem bằng tiếng Việt và có đường về trang chính; không phải trang lỗi, không lộ dòng dữ liệu nào (QR-27).
- ht thấy nhóm menu với đúng một mục "Sổ tạm đình chỉ".
- ht mở thẳng địa chỉ Sổ đình chỉ thì bị từ chối bằng lời như trên.

**Lỗi mà kịch bản này bắt.** Menu chỉ ẩn ở giao diện còn route vẫn trả dữ liệu, hoặc quyền của sổ này mở luôn sổ kia.

**Khối tầng sâu chưa khai.** access — route của sổ là route mới, chưa có địa chỉ để khai


### SDC-01-03 — Hai thẻ loại Vụ việc và Vụ án của Sổ TĐC hiện đúng bộ cột và số lượng

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-02 | GREEN | P1 / S2 | cb1 | web | S-01 | QR-06, QR-07, QR-29, QR-30, QR-32 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu đã nạp.

**Dữ liệu.** Bản ghi R-VA-2BC (2 bị can), R-VA-0BC (không bị can).

**Các bước.**

1. Đăng nhập tt1, mở Sổ tạm đình chỉ.
2. Đọc số trên thẻ loại "Vụ việc", bấm thẻ, đếm tổng số dòng của danh sách (dòng tổng ở chân bảng).
3. Đọc tên các cột.
4. Bấm thẻ loại "Vụ án", đọc số trên thẻ, tổng số dòng và tên các cột.
5. Ở dòng R-VA-2BC bấm vào ô "Số bị can".

**Kết quả mong đợi.**

- Số trên mỗi thẻ loại bằng tổng số dòng của danh sách khi bấm thẻ đó (QR-07).
- Thẻ Vụ việc có các cột: Mã, Điều luật, Tội danh, Nội dung, Ngày tiếp nhận, Ngày xảy ra, Phân loại, QĐ phân công (số, ngày), QĐ TĐC (số, ngày), Căn cứ (điều luật, nội dung), Thời hiệu, Tình trạng hồ sơ, Kết quả giải quyết, Đơn vị lưu giữ, Cán bộ quản lý, Rà soát gần nhất, Trạng thái, Ghi chú.
- Thẻ Vụ án có các cột như trên nhưng thay QĐ phân công bằng QĐ khởi tố vụ án (số, ngày) và có thêm cột Số bị can.
- Bấm ô Số bị can của R-VA-2BC hiện danh sách đúng 2 bị can với họ tên và năm sinh.
- Ngày hiện dạng dd/mm/yyyy ở mọi cột; cột Trạng thái hiện chữ tiếng Việt, không phải mã (QR-30, QR-32).

**Lỗi mà kịch bản này bắt.** Cột của Vụ án lẫn sang Vụ việc, hoặc số trên thẻ loại đếm theo cách khác danh sách.


### SDC-01-04 — Danh sách mặc định chỉ hiện bản ghi đang hiệu lực, sắp theo thời hiệu gần nhất trước

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-03 | GREEN | P1 / S2 | cb1 | web | S-01 | QR-22, QR-25 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu; chưa đặt bộ lọc nào (vào từ menu).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** R-1999 (D 01/03/2004), R-HET-1 (D 29/11/2026), R-DO-2 (D 20/01/2027), R-DO-1 (D 14/02/2027), R-CDL (chưa tính được), R-PH-1 (Đã phục hồi).

**Các bước.**

1. Đăng nhập tt1, mở Sổ tạm đình chỉ từ menu, thẻ Vụ việc.
2. Đọc cột Trạng thái và cột Thời hiệu của trang 1.
3. Sang trang cuối.
4. Tìm R-PH-1 bằng mã của nó trong ô tìm khi chưa đổi bộ lọc trạng thái.

**Kết quả mong đợi.**

- Mọi dòng đang hiện có trạng thái "Đang hiệu lực".
- Trang 1 có đúng 20 dòng; ngày hết thời hiệu tăng dần từ trên xuống: R-1999 đứng trước R-HET-1, R-HET-1 trước R-DO-2, R-DO-2 trước R-DO-1.
- Các bản ghi chưa tính được thời hiệu (trong đó có R-CDL) nằm ở cuối danh sách, sau mọi bản ghi có ngày.
- R-PH-1 không hiện khi bộ lọc trạng thái còn mặc định.
- Tiêu đề cột còn thấy khi cuộn trong trang (QR-25).

**Lỗi mà kịch bản này bắt.** Sắp xếp theo ngày tạo thay vì ngày hết thời hiệu, hoặc bản ghi thiếu ngày nổi lên đầu che mất bản ghi sắp hết hạn.


### SDC-01-05 — Phím tắt và công cụ của danh sách làm đúng việc ghi trên nó

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-03 | UX | P1 / S2 | cb1 | web | S-01, M-08 | QR-17, QR-14 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu. Cài đặt giao diện của tt1: bấm dòng = mở Chi tiết.

**Dữ liệu.** Tài khoản tt1.

**Các bước.**

1. Mở Sổ tạm đình chỉ. Nhìn nút "+ Tạo mới".
2. Bấm Alt+N, rồi Esc để quay lại.
3. Bấm Ctrl+K.
4. Bấm Alt+R.
5. Mở Chọn cột, bỏ cột Ghi chú; đổi mật độ dòng sang gọn.
6. Bấm tiêu đề cột "QĐ TĐC" hai lần.
7. Cuộn bảng sang phải hết cỡ.
8. Bấm vào một dòng.
9. Vào Cài đặt giao diện, đổi bấm dòng của Sổ tạm đình chỉ thành mở Sửa, quay lại bấm một dòng.

**Kết quả mong đợi.**

- Nút "+ Tạo mới" có gợi ý Alt+N; Alt+N mở form Thêm mới.
- Ctrl+K đưa con trỏ vào ô tìm; Alt+R tải lại danh sách và giữ nguyên bộ lọc đang đặt.
- Cột Ghi chú biến mất; khoảng cách dòng đổi; cả hai lựa chọn còn nguyên sau khi tải lại trang.
- Bấm tiêu đề cột lần một sắp tăng, lần hai sắp giảm, có mũi tên chỉ chiều.
- Cột Thao tác luôn dính ở mép trái khi cuộn ngang.
- Bấm dòng mở đúng bản ghi của dòng đó (QR-14) ở chế độ Chi tiết; sau khi đổi cài đặt thì mở ở chế độ Sửa.

**Lỗi mà kịch bản này bắt.** Phím tắt không gắn, hoặc cài đặt bấm dòng của hai sổ không được đọc.


### SDC-01-06 — Ô tìm dạng thẻ tìm ra bản ghi theo cách người dùng thật gõ, ở mọi cột

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-03 | EP | P1 / S2 | cb1 | web | S-01 | QR-23, QR-07 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu.

**Dữ liệu.** R-1999 có QĐ "1949A/QĐ-ĐTTH" và cán bộ dạng chữ "Trần Văn Cũ"; một bản ghi của T1 có nội dung chứa "trộm cắp tài sản tại chợ Bến Thành".

**Các bước.**

1. Đăng nhập tt1, mở Sổ tạm đình chỉ, đặt bộ lọc trạng thái là mọi trạng thái.
2. Gõ "1949a/qd-dtth" vào ô tìm, Enter.
3. Xoá thẻ tìm, gõ "tran van cu".
4. Xoá, gõ "cho ben thanh".
5. Thêm thẻ tìm thứ hai "trom cap" bên cạnh thẻ đang có.
6. Gõ một chuỗi không có trong dữ liệu: "zzqq-khong-co".

**Kết quả mong đợi.**

- "1949a/qd-dtth" ra R-1999 (không dấu, viết thường vẫn khớp).
- "tran van cu" ra R-1999 (khớp cột Cán bộ quản lý).
- "cho ben thanh" ra bản ghi có nội dung đó (khớp một phần nội dung).
- Hai thẻ tìm cùng lúc chỉ còn các dòng thoả cả hai; dòng tổng đổi theo (QR-07).
- Chuỗi không có: hiện trạng thái "không có kết quả theo bộ lọc" kèm nút Xoá lọc, không phải trang trắng.

**Lỗi mà kịch bản này bắt.** Tìm phân biệt dấu hoặc chỉ tìm ở cột Mã.


### SDC-01-07 — Chọn nhiều dòng: thanh hàng loạt nêu lý do cho dòng không hợp lệ và không chặn dòng hợp lệ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-03 | DECISION | P1 / S2 | cb1 | web | S-01 | QR-04, QR-05, QR-21 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu, đặt bộ lọc mọi trạng thái.

**Dữ liệu.** R-TAY-1 (nhập tay, chưa gắn, đang hiệu lực), R-DO-1 (đã gắn, đang hiệu lực), R-PH-CU (Đã phục hồi).

**Các bước.**

1. Đăng nhập tt1, tích chọn ba dòng R-TAY-1, R-DO-1, R-PH-CU.
2. Đọc thanh thao tác hàng loạt.
3. Bấm "Xoá" trên thanh.
4. Đóng hộp, bấm "Lưu trữ" trên thanh.
5. Đóng hộp, bấm "Xuất Excel" trên thanh.

**Kết quả mong đợi.**

- Thanh hàng loạt hiện "Đã chọn 3" và bốn nút: Ghi nhận rà soát, Xuất Excel, Lưu trữ, Xoá.
- Hộp Xoá liệt kê: R-TAY-1 xoá được; R-DO-1 không xoá được vì đã gắn hồ sơ gốc; R-PH-CU không xoá được vì đã phục hồi. Nút xác nhận ghi rõ số bản ghi sẽ xoá là 1.
- Hộp Lưu trữ liệt kê: R-PH-CU lưu trữ được; R-TAY-1 và R-DO-1 không lưu trữ được vì đang hiệu lực.
- Tệp Excel xuất ra có đúng 3 dòng dữ liệu là ba bản ghi đã chọn.

**Lỗi mà kịch bản này bắt.** Một dòng không hợp lệ làm cả lô bị chặn mà không nói dòng nào, hoặc lô chạy cả trên dòng không hợp lệ.


### SDC-01-08 — Số trên mỗi thẻ thống kê bằng số dòng khi bấm thẻ, kể cả khi đang có bộ lọc khác

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-04 | METAMORPHIC | P1 / S2 | cb1 | web | S-01 | QR-06, QR-07, QR-08 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Bảy thẻ: Đang hiệu lực, Sắp hết thời hiệu, Đã hết thời hiệu, Quá kỳ rà soát, Chưa gắn hồ sơ gốc, Đã phục hồi, Đã lưu trữ.

**Các bước.**

1. Đăng nhập tt1, mở Sổ tạm đình chỉ.
2. Với từng thẻ trong bảy thẻ: đọc số trên thẻ, bấm thẻ, đọc tổng số dòng ở chân bảng.
3. Đặt bộ lọc Phân loại tội phạm = Nghiêm trọng, lặp lại bước 2 cho bảy thẻ.
4. Bấm thẻ "Sắp hết thời hiệu", đọc cột Thời hiệu của mọi trang.
5. Đăng nhập cb2 (tổ khác), đọc số trên bảy thẻ.

**Kết quả mong đợi.**

- Ở cả hai lượt (không lọc và có lọc Phân loại), số trên thẻ bằng đúng tổng số dòng sau khi bấm thẻ, cho cả bảy thẻ.
- Khi đặt lọc Phân loại, số trên các thẻ đổi theo và không lớn hơn số lúc chưa lọc.
- Thẻ "Sắp hết thời hiệu" chỉ chứa dòng mức Xanh, Vàng hoặc Đỏ; không có dòng không màu, không có dòng "Đã hết".
- Thẻ "Quá kỳ rà soát" của tt1 hiện 12.
- cb2 thấy bộ số của T2, khác bộ số của tt1; không thẻ nào của cb2 đếm bản ghi của T1.

**Lỗi mà kịch bản này bắt.** Thẻ đếm bằng truy vấn riêng lệch với danh sách, hoặc thẻ bỏ qua bộ lọc đang đặt.


### SDC-01-09 — Cột Thời hiệu hiện ngày, màu và chữ đúng cho từng trường hợp

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-05 | DECISION | P1 / S2 | cb1 | web | S-01 | QR-30, QR-32, QR-06 | không |

**Điều kiện đầu.** Đồng hồ máy chủ thử ở ngày chuẩn 11/12/2026. Bộ tính cảnh báo đã chạy.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** R-DO-1 (D 14/02/2027), R-HET-1 (D 29/11/2026), R-VANG (D 20/04/2027), R-XANH (D 15/08/2027), R-KHONG-MAU (D 08/03/2028), R-TAM, R-KAD, R-CDL, R-1999 (D 01/03/2004).

**Các bước.**

1. Đăng nhập tt1, mở Sổ tạm đình chỉ, thẻ Vụ việc, bộ lọc mọi trạng thái.
2. Tìm lần lượt từng bản ghi ở cột Dữ liệu và đọc ô Thời hiệu.
3. Mở form Chi tiết của R-DO-1 và R-HET-1, đọc ngày hết thời hiệu ở tab "Thời hiệu và rà soát".

**Kết quả mong đợi.**

- R-DO-1: "14/02/2027", màu đỏ, chữ "Đỏ · còn 2 tháng 3 ngày".
- R-HET-1: "29/11/2026", chữ "Đã hết 12 ngày".
- R-VANG: màu vàng kèm chữ "Vàng"; R-XANH: màu xanh kèm chữ "Xanh"; R-KHONG-MAU: có ngày 08/03/2028, không màu.
- R-TAM: ngày 20/05/2029 kèm chữ "Tạm tính".
- R-KAD: chữ "Không áp dụng", không có màu.
- R-CDL: chữ "Chưa đủ dữ liệu", không có ngày.
- R-1999: "01/03/2004", chữ "Đã hết" kèm số ngày; mã của nó có dạng TDC-1999-…
- Mức màu luôn đi kèm chữ, không chỉ có màu; ngày ở danh sách trùng ngày ở form (QR-06).

**Lỗi mà kịch bản này bắt.** Chữ "còn …" tính lệch một ngày do múi giờ, hoặc bản ghi rất cũ hiện số âm.


### SDC-01-10 — Lọc và sắp xếp theo ngày hết thời hiệu

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-05, AC-06 | BOUNDARY | P1 / S2 | cb1 | web | S-01 | QR-07, QR-19 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu ở ngày chuẩn.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Khoảng ngày hết thời hiệu 20/01/2027 – 14/02/2027; R-DO-2 (D 20/01/2027), R-DO-1 (D 14/02/2027), R-HET-1 (D 29/11/2026).

**Các bước.**

1. Đăng nhập tt1, mở Sổ tạm đình chỉ.
2. Đặt bộ lọc khoảng ngày hết thời hiệu từ 20/01/2027 đến 14/02/2027.
3. Bấm tiêu đề cột Thời hiệu để sắp giảm dần.
4. Sửa bộ lọc thành từ 14/02/2027 đến 20/01/2027 (ngày đầu sau ngày cuối).

**Kết quả mong đợi.**

- Danh sách có cả R-DO-2 và R-DO-1 (hai đầu mút được tính), không có R-HET-1.
- Mọi dòng có ngày hết thời hiệu nằm trong khoảng; dòng tổng bằng số dòng đang liệt kê.
- Sắp giảm dần: R-DO-1 đứng trước R-DO-2.
- Khoảng ngược bị chặn ngay ở ô lọc bằng lời (QR-19), danh sách không tải ra kết quả sai.

**Lỗi mà kịch bản này bắt.** Bộ lọc khoảng ngày bỏ mất bản ghi ở ngày đầu mút do so sánh theo giờ UTC.


### SDC-01-11 — Từng tiêu chí của bộ lọc chỉ để lại dòng thoả tiêu chí và đều là ô gõ-để-tìm

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-06, AC-80 | EP | P1 / S2 | cb1 | web | S-01 | QR-20, QR-23, QR-07 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu. Có một lượt nhập Excel F-300 đã xác nhận. Một cán bộ của T1 đã bị khoá tài khoản và còn là cán bộ quản lý của 2 bản ghi.

**Dữ liệu.** Tiêu chí chọn giá trị: loại hồ sơ; trạng thái bản ghi; mức cảnh báo; phân loại tội phạm; điều luật; đơn vị lưu giữ; cán bộ quản lý; tình trạng hồ sơ; kết quả giải quyết; nguồn; lượt nhập; kỳ của lần rà soát gần nhất. Tiêu chí khoảng ngày: ngày QĐ; ngày hết thời hiệu. Tiêu chí có/không: có/chưa gắn hồ sơ gốc; chưa tính được thời hiệu; thiếu QĐ; thiếu thông tin; chưa gán cán bộ hoặc cán bộ đã ngừng; chưa có đơn vị lưu giữ; quá kỳ rà soát.

**Các bước.**

1. Đăng nhập ld (xem Toàn bộ), mở Sổ tạm đình chỉ, mở bộ lọc.
2. Với từng tiêu chí chọn giá trị: bấm vào ô, gõ một phần tên không dấu (ví dụ "nghiem" ở Phân loại, "so 1" ở Đơn vị lưu giữ), chọn một giá trị, áp dụng, đọc cột tương ứng của các dòng và dòng tổng, rồi bỏ tiêu chí.
3. Với từng tiêu chí có/không: bật, đọc các dòng, rồi tắt.
4. Đặt cùng lúc: Đơn vị lưu giữ = T1, Mức cảnh báo = Đỏ, Nguồn = Từ Vụ việc.
5. Bấm "Xoá lọc".

**Kết quả mong đợi.**

- Mỗi ô chọn giá trị mở ra danh sách có ô gõ, gõ không dấu và gõ một phần tên vẫn ra lựa chọn; không ô nào là danh sách thả thường.
- Sau mỗi lần áp dụng, mọi dòng đang hiện đều thoả tiêu chí vừa chọn và dòng tổng bằng số dòng liệt kê.
- "Chưa tính được thời hiệu" có R-CDL; "Chưa gán cán bộ hoặc cán bộ đã ngừng" có R-1999 và 2 bản ghi của cán bộ đã khoá; "Chưa có đơn vị lưu giữ" có R-KHONG-TO; "Quá kỳ rà soát" + Đơn vị T1 ra đúng 12 dòng; lọc Lượt nhập ra đúng số dòng của lượt F-300.
- Ba tiêu chí cùng lúc chỉ để lại dòng thoả cả ba (có R-DO-1, R-DO-2).
- "Xoá lọc" đưa danh sách về mặc định (chỉ Đang hiệu lực).

**Lỗi mà kịch bản này bắt.** Một tiêu chí lọc không được máy chủ áp dụng nên danh sách vẫn đủ dòng, hoặc ô lọc là danh sách thả thường.


### SDC-01-12 — Bộ lọc, trang và sắp xếp được giữ khi mở bản ghi rồi quay lại, và nằm trên địa chỉ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-07 | UX | P1 / S2 | cb1 | web | S-01 → S-02 → S-01 | QR-24, QR-15 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu.

**Dữ liệu.** Bộ lọc: Phân loại = Nghiêm trọng, sắp theo QĐ TĐC giảm dần, trang 2.

**Các bước.**

1. Đăng nhập tt1, mở Sổ tạm đình chỉ; đặt lọc Phân loại = Nghiêm trọng, sắp theo cột QĐ TĐC giảm dần, sang trang 2.
2. Chép địa chỉ trên thanh địa chỉ.
3. Bấm vào dòng thứ ba, xem form, rồi bấm nút về danh sách của form.
4. Mở lại dòng đó, lần này bấm nút quay lại của trình duyệt.
5. Bấm F5.
6. Mở một thẻ trình duyệt mới, dán địa chỉ đã chép.

**Kết quả mong đợi.**

- Sau cả hai cách quay lại, danh sách vẫn ở trang 2, vẫn lọc Phân loại = Nghiêm trọng, vẫn sắp theo QĐ TĐC giảm dần.
- F5 giữ nguyên ba thứ trên.
- Thẻ mới mở địa chỉ đã chép ra đúng cùng trang, cùng bộ lọc, cùng thứ tự, cùng dòng tổng.

**Lỗi mà kịch bản này bắt.** Bộ lọc chỉ nằm trong bộ nhớ của trang nên mất khi quay lại hoặc khi gửi địa chỉ cho người khác.


### SDC-01-13 — Xuất Excel "Danh sách" ra đúng cột đang hiện và đúng các dòng theo bộ lọc

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-08 | GREEN | P1 / S2 | cb1 | web | S-01 | QR-06, QR-07, QR-30, QR-01, QR-03 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu.

**Dữ liệu.** Bộ lọc: Mức cảnh báo = Đỏ; đã ẩn cột Ghi chú.

**Các bước.**

1. Đăng nhập cb1, mở Sổ tạm đình chỉ, lọc Mức cảnh báo = Đỏ, ẩn cột Ghi chú.
2. Đọc dòng tổng.
3. Bấm Xuất → "Danh sách".
4. Mở tệp tải về.

**Kết quả mong đợi.**

- Trong lúc tạo tệp, nút Xuất bị vô hiệu và có dấu đang chạy; xong thì có thông báo bằng chữ.
- Tệp có số dòng dữ liệu bằng dòng tổng trên màn hình (tất cả các trang, không chỉ trang đang xem).
- Tệp có đúng các cột đang hiện, không có cột Ghi chú.
- Mọi dòng trong tệp ở mức Đỏ; ngày trong tệp dạng dd/mm/yyyy như trên màn hình.
- Tệp không chứa bản ghi nào của tổ khác.

**Lỗi mà kịch bản này bắt.** Xuất bỏ qua bộ lọc, hoặc chỉ xuất 20 dòng của trang hiện tại.


### SDC-01-14 — Xuất "Đầy đủ" chỉ dành cho người có quyền xuất đầy đủ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-08, AC-74 | RED | P1 / S2 | cb1 | web | S-01 | QR-27, QR-05 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu.

**Dữ liệu.** tt1 (có quyền xuất đầy đủ), ld (có), cb1 (không).

**Các bước.**

1. Đăng nhập tt1, mở Sổ tạm đình chỉ, bấm Xuất → "Đầy đủ", mở tệp.
2. Đăng nhập ld, làm như bước 1.
3. Đăng nhập cb1, mở menu Xuất.
4. Bằng phiên của cb1, gọi thẳng máy chủ lệnh xuất đầy đủ (không qua giao diện).
5. Đăng nhập qt, mở nhật ký kiểm toán.

**Kết quả mong đợi.**

- tt1 và ld nhận tệp có mọi trường của bản ghi (kể cả các cột đang ẩn trên màn hình), số dòng bằng dòng tổng.
- Menu Xuất của cb1 không có mục "Đầy đủ" (vẫn có "Danh sách" và "Theo mẫu sổ").
- Lệnh gọi thẳng của cb1 bị từ chối (403), không trả tệp.
- Nhật ký có hai dòng xuất đầy đủ của tt1 và ld, không có dòng nào của cb1.

**Lỗi mà kịch bản này bắt.** Quyền xuất đầy đủ chỉ được ẩn ở nút, máy chủ vẫn trả tệp cho người thiếu quyền.

**Khối tầng sâu chưa khai.** access — route xuất là route mới


### SDC-01-15 — Xuất "Theo mẫu sổ" ra đúng bố cục tệp mẫu và nhập lại được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-08 | E2E | P1 / S2 | cb1 | web | S-01 → S-05 | QR-06 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu.

**Dữ liệu.** Bộ lọc: Đơn vị lưu giữ = T1, Nguồn = Nhập tay (40 bản ghi nhập tay của bộ mẫu thuộc T1).

**Các bước.**

1. Đăng nhập tt1, mở Sổ tạm đình chỉ thẻ Vụ việc, đặt bộ lọc ở cột Dữ liệu, đọc dòng tổng.
2. Bấm Xuất → "Theo mẫu sổ", mở tệp.
3. Bấm "Nhập từ Excel", chọn chính tệp vừa xuất, sheet Vụ việc TĐC, xem trước.

**Kết quả mong đợi.**

- Tệp có tiêu đề hai dòng và ô gộp như tệp mẫu tải về ở hộp thoại nhập; số dòng dữ liệu bằng dòng tổng.
- Ô QĐ trong tệp ở dạng "số ↵ ngày" như tệp mẫu.
- Xem trước đọc được mọi dòng, không có lỗi chặn nào.
- Mọi dòng được báo trùng với chính bản ghi đã xuất (màu cam, kèm mã bản ghi trùng); không dòng nào được coi là dòng mới.

**Lỗi mà kịch bản này bắt.** Chiều xuất và chiều nhập dùng hai quy ước ô khác nhau nên tệp xuất ra không nhập lại được.


### SDC-01-16 — Ba trạng thái trống của danh sách nói khác nhau và có đúng nút đi tiếp

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-09 | UX | P1 / S2 | cb1 | web | S-01 | QR-26, QR-05, QR-13 | không |

**Điều kiện đầu.** Quản trị đã gán mẫu "Sổ: tổ trưởng" cho T10 (tổ chưa có bản ghi nào), nên kq xem được sổ, có quyền thêm và nhập Excel, nhưng sổ trống.

**Dữ liệu.** Tài khoản kq (T10); tài khoản tt1.

**Các bước.**

1. Đăng nhập kq, mở Sổ tạm đình chỉ.
2. Bấm nút "+ Tạo mới" trong vùng trống rồi quay lại.
3. Đăng nhập tt1, mở Sổ tạm đình chỉ, gõ vào ô tìm "zzqq-khong-co".
4. Bấm "Xoá lọc".
5. Chặn kết nối tới máy chủ, bấm Alt+R.
6. Mở lại kết nối, bấm "Thử lại".

**Kết quả mong đợi.**

- kq thấy lời "chưa có bản ghi" kèm hai nút "+ Tạo mới" và "Nhập từ Excel"; nút "+ Tạo mới" mở form Thêm mới.
- tt1 với chuỗi tìm không có: lời "không có kết quả theo bộ lọc" kèm nút "Xoá lọc"; lời này khác lời ở bước 1.
- "Xoá lọc" đưa danh sách đầy dòng trở lại.
- Khi tải hỏng: lời báo tải lỗi bằng tiếng Việt kèm nút "Thử lại"; không hiện "chưa có bản ghi"; thẻ thống kê không hiện số 0.
- "Thử lại" tải được danh sách, bộ lọc còn nguyên.

**Lỗi mà kịch bản này bắt.** Tải hỏng hiện như sổ trống, khiến người dùng tưởng dữ liệu đã mất.

**Có gieo lỗi / giả lập.** Bước 4 phải làm cho lệnh tải danh sách hỏng (chặn kết nối tới máy chủ ở trình duyệt) để thấy trạng thái tải lỗi; ba bước còn lại chạy trên máy chủ thật


### SDC-01-17 — Sổ đình chỉ: danh sách không có thẻ loại, có bộ cột Vụ án đình chỉ và bộ thẻ thống kê riêng

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-10 | GREEN | P1 / S2 | cb1 | web | S-03 | QR-06, QR-07, QR-29 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu (60 bản ghi Sổ ĐC).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** R-DC-1 (còn thời hiệu tới 05/05/2030), R-DC-HET (đã hết), R-DC-TU-TDC.

**Các bước.**

1. Đăng nhập tt1, mở Sổ đình chỉ.
2. Đọc các thẻ và tên cột.
3. Với từng thẻ thống kê: đọc số, bấm, đọc dòng tổng.
4. Đọc ô Thời hiệu của R-DC-1 và R-DC-HET.

**Kết quả mong đợi.**

- Không có thẻ loại Vụ việc/Vụ án.
- Bộ cột là bộ cột của Vụ án: có QĐ khởi tố vụ án, QĐ đình chỉ (số, ngày), Số bị can; không có QĐ phân công.
- Thẻ thống kê đúng sáu thẻ: Đang hiệu lực · Còn thời hiệu · Đã hết thời hiệu · Chưa gắn hồ sơ gốc · Đã phục hồi · Đã lưu trữ; không có thẻ "Sắp hết thời hiệu", không có thẻ "Quá kỳ rà soát".
- Số trên mỗi thẻ bằng dòng tổng khi bấm.
- R-DC-1 hiện "Còn thời hiệu tới 05/05/2030", R-DC-HET hiện "Đã hết thời hiệu"; cả hai không có màu cảnh báo.

**Lỗi mà kịch bản này bắt.** Sổ ĐC dùng lại nguyên thẻ và màu cảnh báo của Sổ TĐC.


### SDC-01-18 — Sổ đình chỉ: tìm, lọc, giữ bộ lọc, xuất và trạng thái trống hoạt động như Sổ tạm đình chỉ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-10 | E2E | P1 / S2 | cb1 | web | S-03 → S-04 → S-03 | QR-23, QR-24, QR-26, QR-07, QR-22 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu.

**Dữ liệu.** R-DC-1; chuỗi tìm không dấu lấy từ nội dung của R-DC-1.

**Các bước.**

1. Đăng nhập tt1, mở Sổ đình chỉ từ menu; đọc trạng thái của các dòng.
2. Bấm Alt+N rồi Esc; bấm Ctrl+K; gõ chuỗi tìm không dấu của R-DC-1.
3. Xoá tìm; đặt lọc Đơn vị lưu giữ = T1 (gõ "so 1" để chọn), sắp theo QĐ đình chỉ giảm dần, sang trang 2.
4. Mở một dòng rồi quay lại bằng nút của trình duyệt.
5. Bấm Xuất → "Danh sách"; mở tệp.
6. Gõ chuỗi tìm "zzqq-khong-co".
7. Tích chọn hai dòng, đọc thanh hàng loạt.

**Kết quả mong đợi.**

- Mặc định chỉ hiện bản ghi "Đang hiệu lực", 20 dòng mỗi trang.
- Alt+N mở form "Thêm mới bản ghi sổ đình chỉ"; Ctrl+K vào ô tìm; tìm không dấu ra R-DC-1.
- Quay lại thì trang 2, bộ lọc và thứ tự còn nguyên; địa chỉ chứa các lựa chọn đó.
- Tệp xuất có số dòng bằng dòng tổng và đúng cột đang hiện.
- Chuỗi không có ra lời "không có kết quả theo bộ lọc" kèm "Xoá lọc".
- Thanh hàng loạt hiện ra với số dòng đã chọn.

**Lỗi mà kịch bản này bắt.** Sổ ĐC được làm bằng một màn hình riêng thiếu các khả năng của khuôn danh sách chung.

