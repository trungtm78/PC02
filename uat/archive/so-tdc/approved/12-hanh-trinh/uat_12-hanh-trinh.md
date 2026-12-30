# UAT — Hành trình người dùng (12-hanh-trinh)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g12.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo SDC-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| SDC-12-01 | AC-51, AC-52, AC-07, AC-32, AC-37, AC-13, AC-16, J-01 | J-01 Cán bộ quản lý hồ sơ: từ chuông Đỏ tới rà soát, phục hồi và nhập dở một bản ghi giấy cũ |
| SDC-12-02 | AC-59, AC-60, AC-99, AC-61, AC-62, AC-67, AC-68, AC-65, J-02 | J-02 Tổ trưởng nhập sổ cũ: tệp 300 dòng có lỗi và trùng, sửa, nhập, gắn hồ sơ gốc, xem lịch sử nhập |
| SDC-12-03 | AC-04, AC-54, AC-53, AC-08, J-03 | J-03 Tổ trưởng theo dõi: xử lý 12 bản ghi quá kỳ rà soát hàng loạt rồi xuất danh sách sắp hết thời hiệu |
| SDC-12-04 | AC-22, AC-23, AC-24, AC-32, AC-34, AC-31, AC-30, J-04 | J-04 Điều tra viên Vụ việc: tạm đình chỉ, hai tháng sau phục hồi, rồi tạm đình chỉ lần hai |
| SDC-12-05 | AC-27, AC-98, AC-92, AC-112, AC-36, AC-35, AC-43, AC-91, AC-30, J-05 | J-05 ĐTV và người duyệt Vụ án: tạm đình chỉ có duyệt, đình chỉ khi đang tạm đình chỉ, phục hồi từ Sổ đình chỉ; vụ khác hết thời hiệu thì ghi nhận, đình chỉ và không còn phục hồi được |
| SDC-12-06 | AC-55, AC-49, AC-77, AC-82, AC-72, J-06 | J-06 Quản trị: đổi ngưỡng, thêm giá trị danh mục, gán mẫu quyền, tra cứu quyền, chạy thử công cụ nạp, xoá kèm dữ liệu |

### SDC-12-01 — J-01 Cán bộ quản lý hồ sơ: từ chuông Đỏ tới rà soát, phục hồi và nhập dở một bản ghi giấy cũ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-51, AC-52, AC-07, AC-32, AC-37, AC-13, AC-16, J-01 | E2E | P0 / S1 | cb1 | web | J-01: M-05 → S-02 → S-08 → S-01 → S-06 → M-01 → S-02 | QR-01, QR-02, QR-08, QR-11, QR-13, QR-14, QR-16, QR-18, QR-21, QR-24, QR-30, QR-32, QR-33, QR-34 | không |

**Điều kiện đầu.** Chạy trong trình duyệt thật (Chromium, cửa sổ 1366 × 768) trên máy chủ và cơ sở dữ liệu thật đã nạp bộ dữ liệu mẫu mục 7.3 (xem `_bo-du-lieu-mau.md`), đồng hồ máy chủ ở ngày chuẩn 11/12/2026. Không giả lập máy chủ. Lượt tính cảnh báo sáng nay vừa đưa R-DO-1 và R-DO-2 sang mức Đỏ; cb1 có đúng hai chuông chưa đọc về hai bản ghi này.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Rà soát R-DO-1: kết luận "Tiếp tục TĐC", nội dung "chưa có thông tin mới về đối tượng". Phục hồi R-DO-2: QĐ "41/QĐ-PH", ngày 11/12/2026, căn cứ "đã bắt được đối tượng". Bản ghi giấy cũ: Vụ việc, điều luật A, nội dung "Trộm cắp tài sản tại kho số 4", số QĐ "63/QĐ", ngày QĐ 14/05/2019, đơn vị T1, phân loại Nghiêm trọng, ngày xảy ra 02/04/2019; căn cứ nhập sau.

**Các bước.**

1. Đăng nhập cb1. NHÌN: biểu tượng chuông ở đầu trang.
2. Bấm chuông. NHÌN: danh sách thông báo.
3. Bấm thông báo về R-DO-1. NHÌN: màn hình mở ra.
4. Bấm "Ghi nhận rà soát", chọn kết luận, gõ nội dung, lưu. NHÌN: thông báo và tab "Thời hiệu và rà soát".
5. Bấm mục menu "Sổ tạm đình chỉ", bấm thẻ lọc mức "Đỏ" (bộ lọc Mức cảnh báo = Đỏ). NHÌN: danh sách và địa chỉ.
6. Bấm dòng R-DO-2. NHÌN: form. Bấm nút quay lại của trình duyệt. NHÌN: danh sách.
7. Bấm lại dòng R-DO-2, bấm "Phục hồi". NHÌN: câu đầu hộp thoại.
8. Nhập QĐ phục hồi, ngày, căn cứ, chọn kết quả; xác nhận. NHÌN: thông báo và form bản ghi.
9. Bấm liên kết mở hồ sơ gốc trong thông báo. NHÌN: form Vụ việc VV-DO-2 và lịch sử trạng thái.
10. Quay về Sổ tạm đình chỉ, bấm Alt+N, nhập bản ghi giấy cũ nhưng để trống số QĐ (chưa tra được), bấm F2. NHÌN: form.
11. Nhập số QĐ "63/QĐ", để trống căn cứ, bấm F2. NHÌN: thông báo, danh sách.
12. Đăng xuất. Đặt đồng hồ máy chủ sang 12/12/2026 09:00, đăng nhập lại cb1 (hôm sau).
13. Mở Sổ tạm đình chỉ, bật bộ lọc Nguồn = Nhập tay, mở bản ghi "63/QĐ", bấm Sửa, sang tab "Quyết định và căn cứ", nhập căn cứ, bấm F2. NHÌN: thông báo và tab Lịch sử.

**Kết quả mong đợi.**

- Bước 1: chuông có số 2.
- Bước 2: hai thông báo, mỗi cái nêu mã bản ghi và chữ mức "Đỏ".
- Bước 3: mở đúng form R-DO-1 ở chế độ Chi tiết, ô thời hiệu ghi "14/02/2027" màu đỏ, "Đỏ · còn 2 tháng 3 ngày"; chuông còn số 1.
- Bước 4: thông báo "Đã ghi nhận rà soát 1 bản ghi"; tab có dòng mới ngày 11/12/2026, kỳ Tháng, người ghi cb1; người dùng vẫn ở form bản ghi.
- Bước 5: danh sách chỉ còn các dòng mức Đỏ; cột "Rà soát gần nhất" của R-DO-1 là 11/12/2026 mà không cần tải lại; địa chỉ chứa bộ lọc.
- Bước 6: form mở đúng R-DO-2; quay lại thì bộ lọc "Đỏ" còn giữ, vẫn đúng trang cũ.
- Bước 7: hộp thoại ghi "Hồ sơ <mã VV-DO-2> sẽ trở về trạng thái Đã phân công".
- Bước 8: thông báo "Đã phục hồi, hồ sơ … trở về trạng thái Đã phân công" kèm liên kết; form bản ghi chuyển chỉ đọc, trạng thái "Đã phục hồi", không còn nút Phục hồi.
- Bước 9: Vụ việc ở "Đã phân công"; lịch sử có hai dòng mới cách nhau 1 mili giây, mốc Phục hồi trước (→ Phục hồi nguồn tin, rồi → Đã phân công); hạn giải quyết 10/01/2027 (ngày QĐ phục hồi 11/12/2026 + 30 ngày).
- Bước 10: không lưu; lỗi cạnh ô số QĐ và trong khung lỗi tổng; nội dung, điều luật, ngày, phân loại đã nhập còn nguyên; ô thời hiệu trên form đã hiện "02/04/2029" (Ngày xảy ra 02/04/2019 + 10 năm).
- Bước 11: lưu được (căn cứ không bắt buộc khi nhập tay); thông báo "Đã lưu bản ghi TDC-2019-…"; về danh sách, dòng mới tô sáng; R-DO-2 không còn trong danh sách mặc định.
- Bước 13: bản ghi hôm qua còn đủ dữ liệu; lưu căn cứ thành công; tab Lịch sử có dòng tạo ngày 11/12/2026 và dòng sửa ô căn cứ ngày 12/12/2026, cùng người cb1.
- Suốt hành trình: ngày hiện dd/mm/yyyy, trạng thái hiện bằng chữ, không lần nào phải tải lại trang để thấy kết quả.

**Lỗi mà kịch bản này bắt.** Từng chức năng chạy riêng thì đúng nhưng nối lại thì gãy: chuông không mở đúng bản ghi, bộ lọc mất khi quay lại, hoặc bản ghi lưu dở hôm trước không sửa tiếp được.


### SDC-12-02 — J-02 Tổ trưởng nhập sổ cũ: tệp 300 dòng có lỗi và trùng, sửa, nhập, gắn hồ sơ gốc, xem lịch sử nhập

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-59, AC-60, AC-99, AC-61, AC-62, AC-67, AC-68, AC-65, J-02 | E2E | P0 / S1 | tt1 | web | J-02: S-01 → S-05 → S-01 → S-09 → S-11 | QR-01, QR-02, QR-03, QR-05, QR-07, QR-08, QR-13, QR-14, QR-17, QR-21, QR-25, QR-33 | không |

**Điều kiện đầu.** Chạy trong trình duyệt thật (Chromium, cửa sổ 1366 × 768) trên máy chủ và cơ sở dữ liệu thật đã nạp bộ dữ liệu mẫu mục 7.3 (xem `_bo-du-lieu-mau.md`), đồng hồ máy chủ ở ngày chuẩn 11/12/2026. Không giả lập máy chủ. F-300-LOI và F-300-SUA có sẵn trên máy người chạy. Trong 300 dòng có 3 dòng ứng với ba Vụ việc đang TĐC của T1: hai Vụ việc đã có bản ghi đang hiệu lực nguồn Dữ liệu cũ không có số QĐ (cờ "Thiếu QĐ", nên dòng Excel của chúng không bị coi là trùng), một Vụ việc là VV-TDC-CU chưa có bản ghi. Ghi lại thẻ "Đang hiệu lực" và "Chưa gắn hồ sơ gốc".

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** F-300-LOI: dòng 17, 58, 120, 233 ghi "Tổ công tác Số 1A"; 6 dòng trùng bản ghi đang hiệu lực của T1. F-300-SUA: bản đã sửa bốn tên tổ.

**Các bước.**

1. Đăng nhập tt1, bấm menu "Sổ tạm đình chỉ". NHÌN: danh sách.
2. Bấm "Nhập từ Excel", chọn F-300-LOI, sheet Vụ việc TĐC, bấm xem trước. NHÌN: bảng xem trước và nút Xác nhận.
3. Bấm tải tệp lỗi, mở tệp. NHÌN: cột "Lỗi".
4. Chọn tệp F-300-SUA, xem trước lại. NHÌN: bảng xem trước.
5. Bấm "Cập nhật" ở một dòng trùng rồi "Áp cho mọi dòng trùng". NHÌN: 6 dòng trùng và nút Xác nhận.
6. Bấm "Xác nhận nhập" một lần. NHÌN: nút, thông báo, danh sách.
7. Ở danh sách đang lọc theo lượt nhập, mở dòng ứng với VV-TDC-CU, bấm "Gắn hồ sơ gốc", gõ mã VV-TDC-CU, chọn, xác nhận. NHÌN: form.
8. Mở dòng ứng với Vụ việc thứ hai (đã có bản ghi), bấm "Gắn hồ sơ gốc", chọn Vụ việc. NHÌN: màn so sánh. Xác nhận gộp. NHÌN: form.
9. Làm tương tự với dòng thứ ba.
10. Bấm "Lịch sử nhập". NHÌN: bảng lượt. Bấm lượt vừa nhập. NHÌN: danh sách.

**Kết quả mong đợi.**

- Bước 2: bảng xem trước hiện 300 dòng; 4 dòng đỏ ở dòng 17, 58, 120, 233 với lời "tên tổ không khớp tổ nào" và cách sửa; 6 dòng cam kèm mã bản ghi trùng; nút Xác nhận bị vô hiệu, nêu lý do còn 4 lỗi chặn.
- Bước 3: tệp tải về là tệp gốc đủ 300 dòng, thêm cột "Lỗi" có chữ ở đúng 4 dòng đó.
- Bước 4: không còn dòng đỏ; còn 6 dòng cam; nút Xác nhận vẫn vô hiệu vì dòng trùng chưa có lựa chọn.
- Bước 5: cả 6 dòng trùng chuyển "Cập nhật" sau một lần bấm; nút Xác nhận bấm được và nêu số dòng sẽ nhập.
- Bước 6: nút vô hiệu và có dấu đang chạy trong lúc ghi; thông báo "Đã thêm 294, cập nhật 6, bỏ qua 0"; danh sách tự lọc theo lượt nhập vừa xong; thẻ "Đang hiệu lực" tăng 294.
- Bước 7: gắn thẳng (Vụ việc chưa có bản ghi); form hiện dải liên kết tới VV-TDC-CU và trạng thái trước lấy từ lịch sử (Đang xác minh).
- Bước 8: màn so sánh đặt hai bản ghi cạnh nhau theo từng ô; sau khi gộp, bản ghi vừa nhập ở "Đã gộp" và trỏ tới bản ghi của Vụ việc; bản ghi của Vụ việc nhận các ô còn trống.
- Sau bước 9: thẻ "Chưa gắn hồ sơ gốc" đã giảm 3 so với ngay sau khi nhập; mỗi Vụ việc trong ba Vụ việc có đúng một bản ghi đang hiệu lực.
- Bước 10: bảng có dòng của lượt vừa nhập: người tt1, giờ Việt Nam, tên tệp F-300-SUA, thêm 294 / cập nhật 6 / bỏ qua 0; bấm vào ra danh sách của lượt đó.

**Lỗi mà kịch bản này bắt.** Luồng nhập sổ cũ gãy ở chỗ nối: tệp lỗi không dùng lại được, hoặc bản ghi vừa nhập không gắn được vào hồ sơ đã có bản ghi nạp.


### SDC-12-03 — J-03 Tổ trưởng theo dõi: xử lý 12 bản ghi quá kỳ rà soát hàng loạt rồi xuất danh sách sắp hết thời hiệu

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-04, AC-54, AC-53, AC-08, J-03 | E2E | P0 / S2 | tt1 | web | J-03: S-01 → S-08 → S-01 → tệp Excel | QR-01, QR-06, QR-07, QR-08, QR-16, QR-21, QR-22, QR-30 | không |

**Điều kiện đầu.** Chạy trong trình duyệt thật (Chromium, cửa sổ 1366 × 768) trên máy chủ và cơ sở dữ liệu thật đã nạp bộ dữ liệu mẫu mục 7.3 (xem `_bo-du-lieu-mau.md`), đồng hồ máy chủ ở ngày chuẩn 11/12/2026. Không giả lập máy chủ. T1 có đúng 12 bản ghi đang hiệu lực quá kỳ rà soát (R-QH-01 … R-QH-12).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Rà soát hàng loạt: kết luận "Tiếp tục TĐC", nội dung "rà soát định kỳ tháng 12/2026".

**Các bước.**

1. Đăng nhập tt1, mở "Sổ tạm đình chỉ". NHÌN: hàng thẻ thống kê.
2. Bấm thẻ "Quá kỳ rà soát". NHÌN: danh sách.
3. Tích ô chọn tất cả. NHÌN: thanh thao tác hàng loạt.
4. Bấm "Ghi nhận rà soát". NHÌN: hộp thoại. Chọn kết luận, gõ nội dung, lưu. NHÌN: thông báo.
5. NHÌN: thẻ "Quá kỳ rà soát" và danh sách đang lọc theo thẻ đó.
6. Bấm thẻ "Sắp hết thời hiệu". NHÌN: danh sách.
7. Bấm Xuất → "Danh sách". Mở tệp.

**Kết quả mong đợi.**

- Bước 1: thẻ "Quá kỳ rà soát" hiện 12.
- Bước 2: danh sách có đúng 12 dòng, đều có cờ quá kỳ.
- Bước 3: thanh hàng loạt ghi "Đã chọn 12".
- Bước 4: hộp thoại liệt kê 12 dòng được ghi, 0 dòng không hợp lệ; ngày mặc định 11/12/2026; lưu xong có thông báo "Đã ghi nhận rà soát 12 bản ghi".
- Bước 5: thẻ "Quá kỳ rà soát" về 0 ngay; danh sách theo thẻ đó hiện trạng thái "không có kết quả theo bộ lọc", không phải lỗi.
- Bước 6: danh sách chỉ có dòng mức Xanh, Vàng, Đỏ, sắp theo ngày hết thời hiệu gần nhất trước; dòng tổng bằng số trên thẻ.
- Bước 7: tệp có số dòng dữ liệu bằng số trên thẻ "Sắp hết thời hiệu", đúng các cột đang hiện, ngày dạng dd/mm/yyyy, cột Rà soát gần nhất của 12 bản ghi vừa rà soát (nếu nằm trong tệp) là 11/12/2026.

**Lỗi mà kịch bản này bắt.** Thẻ đếm không cập nhật sau thao tác hàng loạt, hoặc tệp xuất lệch với danh sách đang xem.


### SDC-12-04 — J-04 Điều tra viên Vụ việc: tạm đình chỉ, hai tháng sau phục hồi, rồi tạm đình chỉ lần hai

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-22, AC-23, AC-24, AC-32, AC-34, AC-31, AC-30, J-04 | E2E | P0 / S1 | cb1 | web | J-04: M-01 → S-10 → S-01 → S-06 → M-01 → S-10 → S-01 | QR-01, QR-02, QR-06, QR-08, QR-09, QR-10, QR-14, QR-21, QR-34 | không |

**Điều kiện đầu.** Chạy trong trình duyệt thật (Chromium, cửa sổ 1366 × 768) trên máy chủ và cơ sở dữ liệu thật đã nạp bộ dữ liệu mẫu mục 7.3 (xem `_bo-du-lieu-mau.md`), đồng hồ máy chủ ở ngày chuẩn 11/12/2026. Không giả lập máy chủ. VV-XM-1 đang ở Đang xác minh, thuộc T1, ĐTV cb1, chưa từng TĐC. Hành trình dùng đồng hồ máy chủ ba mốc: 11/12/2026, 11/02/2027, 12/02/2027.

**Dữ liệu.** Lần 1 (11/12/2026): QĐ "145/QĐ-TĐC" ngày 10/12/2026, lý do, căn cứ, phân loại Nghiêm trọng, ngày xảy ra 08/03/2018. Phục hồi (11/02/2027): QĐ "02/QĐ-PH" ngày 10/02/2027, căn cứ. Lần 2 (12/02/2027): QĐ "201/QĐ-TĐC" ngày 12/02/2027.

**Các bước.**

1. Đồng hồ 11/12/2026. Đăng nhập cb1, mở Vụ việc VV-XM-1. NHÌN: trạng thái và các nút.
2. Bấm "Tạm đình chỉ". NHÌN: hộp thoại trước khi gõ.
3. Nhập dữ liệu lần 1. NHÌN: ô ngày hết thời hiệu. Bấm Lưu. NHÌN: thông báo và form Vụ việc.
4. Bấm dải "Đang tạm đình chỉ, bản ghi sổ TDC-…". NHÌN: bản ghi sổ.
5. Đặt đồng hồ 11/02/2027. Đăng nhập cb1, mở "Sổ tạm đình chỉ", tìm mã Vụ việc, mở bản ghi, bấm "Phục hồi". NHÌN: hộp thoại.
6. Nhập dữ liệu phục hồi, xác nhận. NHÌN: thông báo. Bấm liên kết mở hồ sơ gốc. NHÌN: form Vụ việc.
7. Đặt đồng hồ 12/02/2027. Mở VV-XM-1, bấm "Tạm đình chỉ", nhập dữ liệu lần 2, lưu. NHÌN: thông báo.
8. Mở "Sổ tạm đình chỉ", đặt bộ lọc mọi trạng thái, lọc theo hồ sơ gốc VV-XM-1. NHÌN: danh sách.
9. Mở form VV-XM-1. NHÌN: các ô TĐC.

**Kết quả mong đợi.**

- Bước 1: Vụ việc "Đang xác minh", có nút "Tạm đình chỉ".
- Bước 2: đơn vị lưu giữ điền sẵn T1, cán bộ quản lý điền sẵn cb1; các ô đã có trên Vụ việc được điền sẵn.
- Bước 3: ô thời hiệu hiện "08/03/2028" trước khi lưu; sau khi lưu có thông báo "Đã tạm đình chỉ, mã sổ TDC-2026-…" kèm liên kết; Vụ việc đổi sang "Tạm đình chỉ" tại chỗ và có dải dẫn tới sổ.
- Bước 4: bản ghi "Đang hiệu lực", Nguồn "Từ Vụ việc", "Trạng thái trước: Đang xác minh", Lần thứ 1.
- Bước 5: hộp thoại ghi "Hồ sơ … sẽ trở về trạng thái Đang xác minh".
- Bước 6: thông báo "Đã phục hồi …"; Vụ việc ở "Đang xác minh"; hạn giải quyết mới là 12/03/2027 (ngày QĐ phục hồi 10/02/2027 + 30 ngày theo quy tắc hạn); các ô số, ngày QĐ phục hồi trên Vụ việc đã có.
- Bước 7: thông báo kèm một mã sổ mới, khác mã lần 1.
- Bước 8: hai dòng của VV-XM-1: bản ghi cũ "Đã phục hồi" Lần thứ 1 với QĐ "145/QĐ-TĐC" và QĐ phục hồi "02/QĐ-PH" còn nguyên; bản ghi mới "Đang hiệu lực" Lần thứ 2 với QĐ "201/QĐ-TĐC", mã TDC-2027-….
- Bước 9: số lần TĐC của Vụ việc là 2; số, ngày QĐ TĐC trên Vụ việc là của lần hai; ngày hết thời hiệu 08/03/2028 ở cả Vụ việc lẫn bản ghi mới.

**Lỗi mà kịch bản này bắt.** Vòng TĐC → phục hồi → TĐC lại làm mất bản ghi lần một hoặc không tăng "Lần thứ".


### SDC-12-05 — J-05 ĐTV và người duyệt Vụ án: tạm đình chỉ có duyệt, đình chỉ khi đang tạm đình chỉ, phục hồi từ Sổ đình chỉ; vụ khác hết thời hiệu thì ghi nhận, đình chỉ và không còn phục hồi được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-27, AC-98, AC-92, AC-112, AC-36, AC-35, AC-43, AC-91, AC-30, J-05 | E2E | P0 / S1 | cb1 | web | J-05: M-02 → S-01 → S-02 → S-03 → S-04 → M-02; S-07 | QR-01, QR-08, QR-09, QR-14, QR-16, QR-17, QR-21, QR-27, QR-32 | không |

**Điều kiện đầu.** Chạy trong trình duyệt thật (Chromium, cửa sổ 1366 × 768) trên máy chủ và cơ sở dữ liệu thật đã nạp bộ dữ liệu mẫu mục 7.3 (xem `_bo-du-lieu-mau.md`), đồng hồ máy chủ ở ngày chuẩn 11/12/2026. Không giả lập máy chủ. Phiên bản quy tắc chứa hai hành động mới đã được phát hành. VA-DT-1 và VA-HET đã nhận quản trị. VA-DT-1 đang điều tra (giai đoạn ban đầu), ĐTV cb1, 2 đối tượng; tt1 duyệt và thực thi. Vụ án khác VA-HET đang TĐC với R-HET-VA đã hết thời hiệu (D 01/06/2026). Hai trình duyệt: cb1 và tt1.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** TĐC VA-DT-1: QĐ "08/QĐ-TĐC" ngày 09/12/2026, lý do, căn cứ, phân loại Nghiêm trọng, ngày xảy ra 05/05/2020, 2 bị can. Đình chỉ VA-DT-1 bằng `DISCONTINUE_SUSPENDED` (căn cứ khác thời hiệu): QĐ "06/QĐ-ĐC" ngày 10/12/2026, căn cứ "hành vi không cấu thành tội phạm". Phục hồi từ Sổ ĐC: QĐ "09/QĐ-PH" ngày 11/12/2026, căn cứ "có căn cứ mới". VA-HET: QĐ ghi nhận hết thời hiệu "35/QĐ" ngày 11/12/2026; QĐ đình chỉ "10/QĐ-ĐC" ngày 11/12/2026.

**Các bước.**

1. cb1 mở Vụ án VA-DT-1, chọn "Tạm đình chỉ". NHÌN: form hành động.
2. cb1 nhập dữ liệu, chọn 2 bị can, trình. NHÌN: form Vụ án. Mở "Sổ tạm đình chỉ", lọc theo VA-DT-1. NHÌN: danh sách.
3. tt1 đăng nhập. NHÌN: màn hình đầu. Mở hành động, duyệt, thực thi. NHÌN: thông báo.
4. tt1 bấm liên kết tới bản ghi sổ. NHÌN: bản ghi và tab Bị can.
5. cb1 mở VA-DT-1, chọn "Đình chỉ" (hành động `DISCONTINUE_SUSPENDED`, căn cứ khác thời hiệu), nhập QĐ và căn cứ, trình. NHÌN: bản ghi TĐC.
6. tt1 duyệt, thực thi. cb1 mở bản ghi TĐC. NHÌN: trạng thái và liên kết. Bấm liên kết sang bản ghi Sổ ĐC. NHÌN: bản ghi ĐC.
7. cb1 ở bản ghi Sổ ĐC bấm "Phục hồi", nhập QĐ phục hồi, tiếp tục, trình hành động. NHÌN: bản ghi ĐC.
8. tt1 duyệt, thực thi. cb1 mở VA-DT-1. NHÌN: trạng thái, giai đoạn. Mở bản ghi Sổ ĐC. NHÌN: trạng thái.
9. cb1 mở "Sổ tạm đình chỉ", bấm thẻ "Đã hết thời hiệu", mở R-HET-VA. NHÌN: thanh nút.
10. cb1 bấm "Ghi nhận hết thời hiệu", nhập QĐ ghi nhận, tiếp tục, trình hành động `REVIEW_EXPIRY`. tt1 duyệt, thực thi. cb1 mở R-HET-VA và VA-HET. NHÌN: trạng thái và nhãn của bản ghi, trạng thái Vụ án.
11. cb1 mở VA-HET, trình hành động đình chỉ do hết thời hiệu (`DISCONTINUE_EXPIRED`) với QĐ đình chỉ. tt1 duyệt, thực thi. cb1 mở R-HET-VA. NHÌN: trạng thái. Bấm liên kết sang bản ghi Sổ ĐC. NHÌN: thanh nút và ô thời hiệu.

**Kết quả mong đợi.**

- Bước 1: form hành động có nhóm ô của sổ (phân loại, ngày xảy ra, đơn vị lưu giữ, cán bộ quản lý, tình trạng hồ sơ, bị can TĐC); đơn vị và cán bộ điền sẵn.
- Bước 2: Vụ án vẫn "Đang điều tra" kèm nhãn "Đang chờ duyệt: …"; Sổ TĐC chưa có dòng nào của VA-DT-1.
- Bước 3: tt1 thấy việc chờ duyệt kèm số lượng ngay ở màn hình đầu; sau khi thực thi có liên kết tới bản ghi sổ mới.
- Bước 4: bản ghi "Đang hiệu lực", Nguồn "Từ Vụ án", trạng thái trước Đang điều tra, giai đoạn trước là giai đoạn ban đầu, 2 bị can; ô thời hiệu 05/05/2030.
- Bước 5: bản ghi TĐC vẫn "Đang hiệu lực" kèm nhãn "Đang chờ duyệt: <hành động đình chỉ>".
- Bước 6: bản ghi TĐC ở "Chuyển đình chỉ", có liên kết sang bản ghi Sổ ĐC; bản ghi Sổ ĐC "Đang hiệu lực", mã DC-2026-…, có dòng "Sinh từ bản ghi TDC-…", ô thời hiệu ghi "Còn thời hiệu tới 05/05/2030" không màu, có nút "Phục hồi".
- Bước 7: số, ngày QĐ phục hồi được điền sẵn vào form hành động; sau khi trình, bản ghi ĐC vẫn "Đang hiệu lực" kèm nhãn chờ duyệt.
- Bước 8: VA-DT-1 ở "Đang điều tra", giai đoạn phục hồi; bản ghi Sổ ĐC ở "Đã phục hồi"; bản ghi TĐC cũ vẫn "Chuyển đình chỉ".
- Bước 9: R-HET-VA có nút "Ghi nhận hết thời hiệu"; chỗ nút "Phục hồi" là lời "Đã hết thời hiệu; muốn phục hồi phải có người có quyền sửa thời hiệu (kèm lý do) trước".
- Bước 10: sau khi `REVIEW_EXPIRY` được thực thi, R-HET-VA vẫn "Đang hiệu lực" và mang nhãn "Đã xác nhận hết thời hiệu"; VA-HET vẫn "Tạm đình chỉ"; Sổ ĐC chưa có bản ghi của VA-HET.
- Bước 11: VA-HET ở "Đình chỉ"; R-HET-VA ở "Chuyển đình chỉ"; bản ghi Sổ ĐC mới của VA-HET ghi "Đã hết thời hiệu" và không còn nút "Phục hồi".
- Suốt hành trình: tab "Vụ án TĐC" của hai Vụ án có số, ngày QĐ khớp sổ sau mỗi lần thực thi.

**Lỗi mà kịch bản này bắt.** Sổ và hành động pháp lý không ăn khớp: bản ghi mở lúc trình thay vì lúc thực thi, đình chỉ xong mà bản ghi TĐC vẫn hiệu lực, hoặc bản ghi TĐC bị đóng ngay ở bước ghi nhận hết thời hiệu khi Vụ án còn Tạm đình chỉ.


### SDC-12-06 — J-06 Quản trị: đổi ngưỡng, thêm giá trị danh mục, gán mẫu quyền, tra cứu quyền, chạy thử công cụ nạp, xoá kèm dữ liệu

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-55, AC-49, AC-77, AC-82, AC-72, J-06 | E2E | P0 / S1 | qt | web | J-06: S-12 → M-06 → M-04 → công cụ nạp → S-02 | QR-01, QR-04, QR-05, QR-08, QR-12, QR-18, QR-21, QR-27, QR-29 | không |

**Điều kiện đầu.** Chạy trong trình duyệt thật (Chromium, cửa sổ 1366 × 768) trên máy chủ và cơ sở dữ liệu thật đã nạp bộ dữ liệu mẫu mục 7.3 (xem `_bo-du-lieu-mau.md`), đồng hồ máy chủ ở ngày chuẩn 11/12/2026. Không giả lập máy chủ. Cài đặt mặc định (12/6/3, kỳ rà soát 1 tháng). T10 chưa được gán mẫu của sổ; kq thuộc T10. R-XANH đang Xanh (D 15/08/2027). Có một bản ghi chưa gắn hồ sơ, đã ở "Hết thời hiệu", nhập nhầm (gọi là R-NHAM, 2 dòng rà soát). Bộ mẫu có đúng ba hồ sơ đang TĐC chưa có bản ghi sổ: VV-TDC-CU, VV-TDC-CU-2, VA-TDC-CU; không Vụ án nào đang Đình chỉ mà thiếu bản ghi.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Ngưỡng mới 18/9/3; kỳ rà soát giữ 1 tháng. Giá trị danh mục mới của "Tình trạng hồ sơ": "Đang cho mượn". Mẫu "Sổ: cán bộ" cho Tổ công tác Số 10. Mã của R-NHAM.

**Các bước.**

1. Đăng nhập qt, mở Cài đặt hệ thống, khối Sổ TĐC/ĐC. NHÌN: các ô.
2. Đổi ngưỡng 12/6/3 thành 18/9/3, giữ kỳ rà soát 1 tháng. NHÌN: lời báo trước khi lưu. Bấm lưu. NHÌN: thông báo.
3. Ngay sau khi lưu (không chờ), mở "Sổ tạm đình chỉ", tìm R-XANH. NHÌN: ô Thời hiệu.
4. Mở Danh mục, loại "Tình trạng hồ sơ". NHÌN: giá trị nạp sẵn. Thêm "Đang cho mượn", lưu.
5. Mở form một bản ghi sổ ở chế độ Sửa, mở ô Tình trạng hồ sơ, gõ "muon". NHÌN: lựa chọn.
6. Mở Phân quyền, chọn mẫu "Sổ: cán bộ", gán cho Tổ công tác Số 10, lưu. NHÌN: thông báo.
7. Mở Tra cứu quyền, chọn kq. NHÌN: các dòng về Sổ TĐC, Sổ ĐC.
8. Chạy công cụ nạp dữ liệu ở chế độ chạy thử (dòng lệnh). NHÌN: báo cáo in ra. Mở "Sổ tạm đình chỉ", lọc Nguồn = Dữ liệu cũ.
9. Mở R-NHAM, bấm "Xoá kèm dữ liệu". NHÌN: màn xác nhận. Gõ sai một ký tự của mã, xác nhận. NHÌN: lỗi. Gõ đúng mã, xác nhận. NHÌN: thông báo và danh sách.
10. Đăng nhập kq. NHÌN: menu.

**Kết quả mong đợi.**

- Bước 1: khối cài đặt có số năm bốn mức, ba ngưỡng, kỳ rà soát, số ngày nhắc lại, thời hạn huỷ phục hồi; không có ô thời hạn sau phục hồi.
- Bước 2: trước khi lưu, màn hình nêu số bản ghi sẽ đổi mức; lưu xong có "Đã lưu".
- Bước 3: R-XANH đã là Vàng ngay ở lần đọc đầu tiên sau khi lưu (mốc 9 tháng 15/11/2026 đã qua); thẻ thống kê khớp danh sách.
- Bước 4: danh mục có sẵn Kiểm diện, Chưa kiểm diện, Mất; giá trị mới lưu được.
- Bước 5: gõ "muon" ra "Đang cho mượn" trong ô chọn của form.
- Bước 6: có thông báo đã gán.
- Bước 7: Tra cứu quyền của kq hiện dòng "Sổ TĐC · Xem: Cả tổ ← mẫu Sổ: cán bộ của Tổ công tác Số 10".
- Bước 8: báo cáo chạy thử nêu số bản ghi sẽ tạo theo loại (Vụ việc TĐC 2, Vụ án TĐC 1, Vụ án ĐC 0), số hồ sơ thiếu số QĐ / ngày QĐ / phân loại, các dòng mẫu (3 dòng vì chỉ có 3 hồ sơ), và câu nêu số bản ghi nạp chưa có thời hiệu cho tới khi bổ sung phân loại; danh sách Nguồn = Dữ liệu cũ không có thêm dòng nào so với trước khi chạy.
- Bước 9: màn xác nhận nêu mã R-NHAM và "2 lần rà soát" sẽ mất; gõ sai thì lỗi cạnh ô và bản ghi còn; gõ đúng thì có thông báo đã xoá, về danh sách, tìm không ra R-NHAM ở thẻ nào.
- Bước 10: kq thấy nhóm menu "Tạm đình chỉ – Đình chỉ" với hai mục và mở được Sổ tạm đình chỉ (sổ trống của T10 với lời "chưa có bản ghi").

**Lỗi mà kịch bản này bắt.** Công việc quản trị một ngày gãy ở chỗ nối: cài đặt lưu mà mức cảnh báo không đổi, mẫu quyền gán mà thành viên không thấy menu, hoặc chạy thử lại ghi dữ liệu.

