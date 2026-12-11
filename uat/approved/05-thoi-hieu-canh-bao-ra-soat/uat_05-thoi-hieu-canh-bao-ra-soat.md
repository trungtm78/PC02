# UAT — Thời hiệu, cảnh báo, rà soát (05-thoi-hieu-canh-bao-ra-soat)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g05.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo SDC-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| SDC-05-01 | AC-44 | Thời hiệu tính đúng cho bốn phân loại với mốc là ngày xảy ra |
| SDC-05-02 | AC-44 | Ngày xảy ra 29/02: giữ 29/02 khi năm đích nhuận, thành 28/02 khi không nhuận |
| SDC-05-03 | AC-45 | Thiếu ngày xảy ra thì tính từ ngày tiếp nhận và gắn nhãn "Tạm tính"; bổ sung thì tính lại, mất nhãn |
| SDC-05-04 | AC-46 | Thiếu phân loại hoặc thiếu cả hai ngày: không có ngày, hiện "Chưa đủ dữ liệu để tính" và lọc ra được |
| SDC-05-05 | AC-47 | Sửa tay ngày hết thời hiệu: bắt buộc lý do, lịch sử ghi cũ → mới, không bị tính đè, "Tính lại theo quy tắc" đưa về giá trị tính |
| SDC-05-06 | AC-47, AC-74 | Người không có quyền sửa thời hiệu không thấy nút và bị máy chủ từ chối |
| SDC-05-07 | AC-48 | Đánh dấu "Không áp dụng thời hiệu": cột hiện "Không áp dụng", không cảnh báo, không chuông |
| SDC-05-08 | AC-49 | Ranh giới mức Đỏ: D = 28/02/2027 thì 27/11/2026 còn Vàng, 28/11/2026 là Đỏ |
| SDC-05-09 | AC-49 | Mốc ngưỡng được kẹp về ngày cuối tháng khi tháng đích ngắn hơn: D = 31/05/2027 |
| SDC-05-10 | AC-49 | Ranh giới mức Xanh và Vàng: D = 15/08/2027 |
| SDC-05-11 | AC-49 | Ngày D còn Đỏ, ngày D + 1 mới là "Đã hết thời hiệu", tính theo giờ Việt Nam |
| SDC-05-12 | AC-49, AC-55 | Đổi ngưỡng có hiệu lực ngay ở lần đọc kế tiếp; đổi số năm thì ngày hết thời hiệu của mọi bản ghi tự tính đã đổi xong khi yêu cầu lưu trả về |
| SDC-05-13 | AC-50 | Bản ghi sang mức mới: cán bộ quản lý và tổ trưởng mỗi người đúng một chuông; chạy lại không gửi thêm |
| SDC-05-14 | AC-50 | Mức "Đã hết thời hiệu" được nhắc lại sau 7 ngày nếu chưa ghi nhận, và thôi nhắc khi đã ghi nhận |
| SDC-05-15 | AC-51 | Bấm chuông mở đúng bản ghi |
| SDC-05-16 | AC-51, AC-111 | Người không đọc được bản ghi không nhận chuông về nó |
| SDC-05-17 | AC-52, AC-108 | Ghi nhận rà soát một bản ghi: thêm dòng có kỳ, cột "Rà soát gần nhất" đổi, cờ quá kỳ tắt |
| SDC-05-18 | AC-52 | Ngày rà soát ở tương lai hoặc trước ngày quyết định bị chặn cạnh ô |
| SDC-05-19 | AC-52 | Dòng rà soát không sửa, không xoá được; ghi sai thì thêm dòng "Đính chính" |
| SDC-05-20 | AC-53 | Ghi nhận rà soát hàng loạt: dòng hợp lệ được ghi, dòng không hợp lệ được nêu lý do và không chặn dòng khác |
| SDC-05-21 | AC-54 | Cờ "Quá kỳ rà soát" bật đúng khi quá kỳ cấu hình; bản ghi thiếu ngày QĐ lấy mốc là ngày tạo; thẻ và bộ lọc khớp |
| SDC-05-22 | AC-55 | Màn cài đặt có đủ các ô và từ chối giá trị vô lý kèm lý do |
| SDC-05-23 | AC-55 | Trước khi lưu thay đổi ngưỡng hoặc số năm, màn cài đặt nêu số bản ghi sẽ đổi mức |
| SDC-05-24 | AC-95 | Thời hiệu được sửa làm mức nhẹ đi thì không gửi chuông; nặng lại thì gửi một chuông |
| SDC-05-25 | AC-97 | Bản ghi đã kết thúc và mọi bản ghi Sổ ĐC không có màu cảnh báo, không nhận chuông |
| SDC-05-26 | AC-104 | Một lượt tính làm nhiều hơn 5 bản ghi của một người đổi mức thì người đó nhận một thông báo tổng |
| SDC-05-27 | AC-105 | Chuông tới tổ trưởng được đánh dấu; bản ghi chưa gán cán bộ hoặc cán bộ bị khoá thì chỉ tổ trưởng nhận |
| SDC-05-28 | AC-108 | Danh sách lọc được theo kỳ của lần rà soát gần nhất |
| SDC-05-29 | AC-50 | Thông báo và dấu đã gửi nằm trong một giao dịch: lỗi sau khi ghi thì không còn cả hai, lượt sau gửi đúng một chuông |
| SDC-05-30 | AC-124 | Hai loại chuông của sổ không tắt được: không có trong tuỳ chọn thông báo, API tắt bị từ chối, người đã tắt mọi loại khác vẫn nhận |

### SDC-05-01 — Thời hiệu tính đúng cho bốn phân loại với mốc là ngày xảy ra

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-44 | EP | P1 / S2 | cb1 | web | S-02 | QR-30, QR-21, QR-06 | không |

**Điều kiện đầu.** Số năm thời hiệu trong cài đặt là mặc định 5/10/15/20. Đăng nhập cb1.

**Dữ liệu.** Ít nghiêm trọng + 10/10/2022; Nghiêm trọng + 08/03/2018; Rất nghiêm trọng + 15/06/2015; Đặc biệt nghiêm trọng + 20/12/2010.

**Các bước.**

1. Tạo bốn bản ghi nhập tay loại Vụ việc của T1, mỗi bản ghi một cặp phân loại + ngày xảy ra ở cột Dữ liệu (có nhập cả ngày tiếp nhận sau ngày xảy ra 1 tháng).
2. Đọc ngày hết thời hiệu và dòng giải thích trên form trước khi lưu, rồi lưu.
3. Đọc cột Thời hiệu của bốn dòng ở danh sách.

**Kết quả mong đợi.**

- Ít nghiêm trọng: 10/10/2027 ("+ 5 năm").
- Nghiêm trọng: 08/03/2028 ("+ 10 năm").
- Rất nghiêm trọng: 15/06/2030 ("+ 15 năm").
- Đặc biệt nghiêm trọng: 20/12/2030 ("+ 20 năm").
- Mốc dùng là ngày xảy ra, không phải ngày tiếp nhận; không dòng nào có nhãn "Tạm tính".
- Ngày trên form, ở danh sách và trong tệp xuất "Danh sách" giống nhau.

**Lỗi mà kịch bản này bắt.** Bảng số năm gán lệch mức (ví dụ Rất nghiêm trọng lấy 10 năm), hoặc mốc lấy ngày tiếp nhận.


### SDC-05-02 — Ngày xảy ra 29/02: giữ 29/02 khi năm đích nhuận, thành 28/02 khi không nhuận

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-44 | BOUNDARY | P1 / S2 | cb1 | web | S-02 | QR-34, QR-30 | không |

**Điều kiện đầu.** Số năm thời hiệu mặc định. Đăng nhập cb1.

**Dữ liệu.** Đặc biệt nghiêm trọng + 29/02/2004; Ít nghiêm trọng + 29/02/2020; Nghiêm trọng + 29/02/2016.

**Các bước.**

1. Tạo ba bản ghi nhập tay với ba cặp ở cột Dữ liệu.
2. Đọc ngày hết thời hiệu trên form và ở danh sách.

**Kết quả mong đợi.**

- Đặc biệt nghiêm trọng + 29/02/2004 → 29/02/2024 (năm đích nhuận, giữ 29/02).
- Ít nghiêm trọng + 29/02/2020 → 28/02/2025 (năm đích không nhuận).
- Nghiêm trọng + 29/02/2016 → 28/02/2026.
- Không trường hợp nào ra 01/03.

**Lỗi mà kịch bản này bắt.** Cộng năm bằng thư viện ngày làm 29/02 trôi sang 01/03.


### SDC-05-03 — Thiếu ngày xảy ra thì tính từ ngày tiếp nhận và gắn nhãn "Tạm tính"; bổ sung thì tính lại, mất nhãn

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-45 | EDGE | P1 / S2 | cb1 | web | S-02, S-01 | QR-06, QR-21, QR-02 | không |

**Điều kiện đầu.** R-TAM: Nghiêm trọng, không có ngày xảy ra, ngày tiếp nhận 20/05/2019.

**Dữ liệu.** Ngày xảy ra bổ sung: 08/03/2018.

**Các bước.**

1. Đăng nhập cb1, đọc ô Thời hiệu của R-TAM ở danh sách.
2. Mở R-TAM, tab "Thời hiệu và rà soát".
3. Bấm Sửa, nhập Ngày xảy ra 08/03/2018; đọc vùng thời hiệu trước khi lưu; lưu.
4. Về danh sách, đọc ô Thời hiệu.
5. Nhập thử Ngày xảy ra 21/05/2019 (sau ngày tiếp nhận) và lưu.

**Kết quả mong đợi.**

- Danh sách: "20/05/2029" kèm nhãn "Tạm tính".
- Form: 20/05/2029, nhãn "Tạm tính", dòng giải thích nêu mốc là ngày tiếp nhận 20/05/2019 + 10 năm.
- Sau khi nhập ngày xảy ra: đổi ngay thành 08/03/2028, nhãn "Tạm tính" mất, ở cả form và danh sách.
- Ngày xảy ra sau ngày tiếp nhận bị chặn với lỗi cạnh ô (QR-19).

**Lỗi mà kịch bản này bắt.** Nhãn "Tạm tính" còn dính lại sau khi đã có ngày xảy ra.


### SDC-05-04 — Thiếu phân loại hoặc thiếu cả hai ngày: không có ngày, hiện "Chưa đủ dữ liệu để tính" và lọc ra được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-46 | EP | P1 / S2 | cb1 | web | S-02, S-01 | QR-26, QR-07 | không |

**Điều kiện đầu.** R-CDL (thiếu phân loại, có ngày xảy ra). Tạo thêm bản ghi nhập tay của T1 có phân loại Nghiêm trọng nhưng không có ngày xảy ra lẫn ngày tiếp nhận.

**Dữ liệu.** Hai bản ghi ở cột Điều kiện đầu; R-KHONG-MAU làm đối chứng.

**Các bước.**

1. Đăng nhập cb1, mở từng bản ghi, đọc vùng thời hiệu.
2. Ở danh sách bật bộ lọc "Chưa tính được thời hiệu".
3. Bỏ lọc, sắp theo Thời hiệu tăng dần, sang trang cuối.
4. Mở R-CDL, chọn Phân loại Ít nghiêm trọng, lưu.

**Kết quả mong đợi.**

- Cả hai bản ghi hiện "Chưa đủ dữ liệu để tính", không có ngày, không có màu.
- Bộ lọc "Chưa tính được thời hiệu" có cả hai bản ghi và không có R-KHONG-MAU; dòng tổng bằng số dòng liệt kê.
- Khi sắp theo thời hiệu, hai bản ghi nằm cuối danh sách.
- Sau khi bổ sung phân loại, R-CDL có ngày hết thời hiệu và rời khỏi bộ lọc.

**Lỗi mà kịch bản này bắt.** Bản ghi thiếu dữ liệu được gán một ngày mặc định và sinh cảnh báo giả.


### SDC-05-05 — Sửa tay ngày hết thời hiệu: bắt buộc lý do, lịch sử ghi cũ → mới, không bị tính đè, "Tính lại theo quy tắc" đưa về giá trị tính

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-47 | E2E | P1 / S2 | tt1 | web | S-02 tab Thời hiệu và rà soát | QR-18, QR-04, QR-01, QR-06 | không |

**Điều kiện đầu.** R-KHONG-MAU: Nghiêm trọng, xảy ra 08/03/2018, D tự tính 08/03/2028, gắn Vụ việc.

**Dữ liệu.** Ngày sửa tay 08/03/2030; lý do "cộng thời gian đối tượng trốn theo văn bản VKS số 12".

**Các bước.**

1. Đăng nhập tt1, mở R-KHONG-MAU, tab "Thời hiệu và rà soát", bấm sửa thời hiệu.
2. Nhập 08/03/2030, để trống lý do, lưu.
3. Nhập lý do, lưu.
4. Đổi Phân loại sang Rất nghiêm trọng, lưu.
5. Mở tab Lịch sử.
6. Bấm "Tính lại theo quy tắc", xác nhận.

**Kết quả mong đợi.**

- Thiếu lý do: bị chặn, lỗi cạnh ô lý do.
- Có lý do: ngày hết thời hiệu là 08/03/2030, cách tính hiện "sửa tay".
- Đổi phân loại sau đó không làm đổi ngày: vẫn 08/03/2030.
- Lịch sử có dòng sửa thời hiệu: 08/03/2028 → 08/03/2030, lý do đã nhập, người tt1, ngày giờ.
- "Tính lại theo quy tắc": ngày về 08/03/2033 (Rất nghiêm trọng, 15 năm từ 08/03/2018), cách tính không còn "sửa tay"; lịch sử thêm dòng tính lại.
- Ngày trên Vụ việc gốc bằng ngày trên bản ghi ở mọi bước.

**Lỗi mà kịch bản này bắt.** Bộ tính tự động ghi đè lên ngày đã sửa tay ở lượt chạy kế tiếp.


### SDC-05-06 — Người không có quyền sửa thời hiệu không thấy nút và bị máy chủ từ chối

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-47, AC-74 | RED | P1 / S2 | cb1 | web | S-02 | QR-27 | không |

**Điều kiện đầu.** R-KHONG-MAU; cb1 (mẫu cán bộ, không có quyền sửa thời hiệu), ld (chỉ xem).

**Dữ liệu.** Ngày 08/03/2030, lý do hợp lệ.

**Các bước.**

1. Đăng nhập cb1, mở R-KHONG-MAU, bấm Sửa, sang tab "Thời hiệu và rà soát".
2. Bằng phiên cb1, gọi thẳng máy chủ lệnh sửa tay thời hiệu và lệnh đánh dấu không áp dụng.
3. Đăng nhập ld, mở cùng tab.

**Kết quả mong đợi.**

- cb1 và ld không thấy nút sửa thời hiệu, nút "Không áp dụng thời hiệu", nút "Tính lại theo quy tắc"; ngày hết thời hiệu là chỉ đọc.
- Hai lệnh gọi thẳng bị từ chối (403); ngày vẫn 08/03/2028; lịch sử không có dòng mới.

**Lỗi mà kịch bản này bắt.** Cán bộ quản lý hồ sơ tự kéo dài thời hiệu của hồ sơ mình giữ.

**Khối tầng sâu chưa khai.** access — lệnh sửa thời hiệu là route mới


### SDC-05-07 — Đánh dấu "Không áp dụng thời hiệu": cột hiện "Không áp dụng", không cảnh báo, không chuông

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-48 | STATE | P1 / S2 | tt1 | web | S-02; L9 | QR-18, QR-08, QR-06 | không |

**Điều kiện đầu.** R-DO-1 đang mức Đỏ. Ghi lại số chuông chưa đọc của cb1 và tt1, số trên thẻ "Sắp hết thời hiệu".

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Lý do: "tội phạm thuộc trường hợp không áp dụng thời hiệu theo Điều 28 BLHS".

**Các bước.**

1. Đăng nhập tt1, mở R-DO-1, bấm "Không áp dụng thời hiệu", để trống lý do, lưu.
2. Nhập lý do, lưu.
3. Về danh sách, đọc ô Thời hiệu của R-DO-1 và thẻ "Sắp hết thời hiệu".
4. Chạy bộ tính cảnh báo; đặt đồng hồ sang 15/02/2027 (sau ngày D cũ) và chạy lại.
5. Đọc chuông của cb1 và tt1; mở thanh nút của R-DO-1.

**Kết quả mong đợi.**

- Thiếu lý do thì bị chặn.
- Ô Thời hiệu hiện "Không áp dụng", không màu; thẻ "Sắp hết thời hiệu" giảm 1.
- Sau hai lượt tính, cb1 và tt1 không nhận chuông nào về R-DO-1; bản ghi không vào thẻ "Đã hết thời hiệu".
- R-DO-1 không có nút "Ghi nhận hết thời hiệu".
- Lịch sử ghi việc đánh dấu kèm lý do và người làm.

**Lỗi mà kịch bản này bắt.** Bản ghi "không áp dụng" vẫn bị bộ tính đưa vào mức "đã hết" và gửi chuông.


### SDC-05-08 — Ranh giới mức Đỏ: D = 28/02/2027 thì 27/11/2026 còn Vàng, 28/11/2026 là Đỏ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-49 | BOUNDARY | P1 / S2 | cb1 | api | L9; S-01 | QR-34, QR-06 | không |

**Điều kiện đầu.** Ngưỡng mặc định 12/6/3. Một bản ghi Sổ TĐC đang hiệu lực của T1 có ngày hết thời hiệu D = 28/02/2027 (Ít nghiêm trọng, xảy ra 28/02/2022).

**Dữ liệu.** Đồng hồ giả (giờ Việt Nam): 27/11/2026 23:59; 28/11/2026 00:00; 27/08/2026 12:00; 28/08/2026 12:00; 27/02/2026 12:00; 28/02/2026 12:00.

**Các bước.**

1. Với từng mốc đồng hồ ở cột Dữ liệu: đặt đồng hồ máy chủ thử rồi đọc ngay mức của bản ghi ở danh sách Sổ tạm đình chỉ, không chạy tác vụ nào ở giữa (mức tính lúc đọc).

**Kết quả mong đợi.**

- 27/11/2026 23:59 → Vàng.
- 28/11/2026 00:00 → Đỏ (mốc 3 tháng là 28/11/2026).
- 27/08/2026 → Xanh; 28/08/2026 → Vàng (mốc 6 tháng là 28/08/2026).
- 27/02/2026 → không màu; 28/02/2026 → Xanh (mốc 12 tháng là 28/02/2026).
- Ở mọi mốc, chữ trong ô Thời hiệu khớp màu.

**Lỗi mà kịch bản này bắt.** Mốc bị tính lệch một ngày, hoặc 00:00 giờ Việt Nam bị coi là ngày hôm trước theo giờ UTC.


### SDC-05-09 — Mốc ngưỡng được kẹp về ngày cuối tháng khi tháng đích ngắn hơn: D = 31/05/2027

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-49 | BOUNDARY | P1 / S2 | cb1 | api | L9 | QR-34 | không |

**Điều kiện đầu.** Ngưỡng mặc định. Một bản ghi Sổ TĐC đang hiệu lực có D = 31/05/2027 (Ít nghiêm trọng, xảy ra 31/05/2022).

**Dữ liệu.** Đồng hồ giả: 27/02/2027 12:00; 28/02/2027 12:00; 29/11/2026 12:00; 30/11/2026 12:00.

**Các bước.**

1. Với từng mốc đồng hồ: đặt đồng hồ rồi đọc ngay mức của bản ghi, không chạy tác vụ nào ở giữa.

**Kết quả mong đợi.**

- 27/02/2027 → Vàng; 28/02/2027 → Đỏ (mốc 3 tháng kẹp về 28/02/2027 vì tháng 2 năm 2027 có 28 ngày).
- 29/11/2026 → Xanh; 30/11/2026 → Vàng (mốc 6 tháng kẹp về 30/11/2026 vì tháng 11 có 30 ngày; suy từ quy tắc kẹp của BR-10).
- Không mốc nào rơi sang 01/03 hay 01/12.

**Lỗi mà kịch bản này bắt.** Lùi tháng từ ngày 31 làm mốc tràn sang đầu tháng sau, cảnh báo đến muộn.


### SDC-05-10 — Ranh giới mức Xanh và Vàng: D = 15/08/2027

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-49 | BOUNDARY | P1 / S2 | cb1 | api | L9 | QR-34 | không |

**Điều kiện đầu.** Ngưỡng mặc định. R-XANH có D = 15/08/2027.

**Dữ liệu.** Đồng hồ giả: 14/08/2026 12:00; 15/08/2026 12:00; 14/02/2027 12:00; 15/02/2027 12:00; 14/05/2027 12:00; 15/05/2027 12:00.

**Các bước.**

1. Với từng mốc đồng hồ: đặt đồng hồ rồi đọc ngay mức của R-XANH, không chạy tác vụ nào ở giữa.

**Kết quả mong đợi.**

- 14/08/2026 → không màu; 15/08/2026 → Xanh (mốc 12 tháng).
- 14/02/2027 → Xanh; 15/02/2027 → Vàng (mốc 6 tháng).
- 14/05/2027 → Vàng; 15/05/2027 → Đỏ (mốc 3 tháng).

**Lỗi mà kịch bản này bắt.** So sánh "sau mốc" thay vì "từ mốc" làm mức đổi chậm một ngày.


### SDC-05-11 — Ngày D còn Đỏ, ngày D + 1 mới là "Đã hết thời hiệu", tính theo giờ Việt Nam

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-49 | BOUNDARY | P1 / S2 | cb1 | api | L9; L6 | QR-34, QR-17 | không |

**Điều kiện đầu.** Bản ghi có D = 28/02/2027 như SDC-05-08, gắn một Vụ việc.

**Dữ liệu.** Đồng hồ giả (giờ Việt Nam): 28/02/2027 23:59; 01/03/2027 00:00; 01/03/2027 06:30 (khi đó giờ UTC còn là 28/02).

**Các bước.**

1. Đặt đồng hồ 28/02/2027 23:59, đọc mức và thanh nút của bản ghi.
2. Đặt đồng hồ 01/03/2027 00:00, đọc lại (không chạy tác vụ nào ở giữa).
3. Đặt đồng hồ 01/03/2027 06:30, đọc lại.

**Kết quả mong đợi.**

- 28/02/2027 23:59: Đỏ; có nút "Phục hồi", không có nút "Ghi nhận hết thời hiệu".
- 01/03/2027 00:00: "Đã hết thời hiệu" ("Đã hết 1 ngày"); nút "Ghi nhận hết thời hiệu" xuất hiện, nút "Phục hồi" được thay bằng lời giải thích.
- 01/03/2027 06:30: vẫn "Đã hết thời hiệu" dù giờ UTC còn là ngày 28/02.
- Vụ việc gốc vẫn ở "Tạm đình chỉ" suốt ba mốc (hết thời hiệu không tự đổi trạng thái).

**Lỗi mà kịch bản này bắt.** Mức được tính theo ngày UTC, hoặc chỉ đổi khi một tác vụ nền chạy, nên trong 7 giờ đầu ngày bản ghi đã hết thời hiệu vẫn cho phục hồi.


### SDC-05-12 — Đổi ngưỡng có hiệu lực ngay ở lần đọc kế tiếp; đổi số năm thì ngày hết thời hiệu của mọi bản ghi tự tính đã đổi xong khi yêu cầu lưu trả về

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-49, AC-55 | E2E | P1 / S2 | qt | web | S-12 → S-01 | QR-08, QR-21, QR-01, QR-06 | không |

**Điều kiện đầu.** Ngưỡng 12/6/3. R-XANH (D 15/08/2027) đang Xanh. R-KHONG-MAU đã được tt1 sửa tay thành 08/03/2030 (bản ghi sửa tay). Một bản ghi tự tính Ít nghiêm trọng, xảy ra 10/10/2022 (D 10/10/2027).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Ngưỡng mới 18/9/3. Sau đó số năm Ít nghiêm trọng đổi 5 → 6.

**Các bước.**

1. Đăng nhập qt, vào Cài đặt Sổ TĐC/ĐC, đổi ngưỡng thành 18/9/3, lưu.
2. Ngay khi yêu cầu lưu trả về (không chờ, không chạy tác vụ nào), mở Sổ tạm đình chỉ, đọc mức của R-XANH.
3. Quay lại Cài đặt, đổi số năm Ít nghiêm trọng thành 6, lưu.
4. Ngay khi yêu cầu lưu trả về, đọc ngày hết thời hiệu của bản ghi 10/10/2022 và của R-KHONG-MAU.
5. Đổi cài đặt về 12/6/3 và 5 năm.

**Kết quả mong đợi.**

- Lưu cài đặt có thông báo "Đã lưu".
- R-XANH đã là Vàng ngay ở lần đọc đầu tiên sau khi lưu (mốc 9 tháng của D 15/08/2027 là 15/11/2026, đã qua ở ngày chuẩn); không có khoảng chờ nào mà danh sách còn hiện Xanh.
- Bản ghi tự tính đã có D 10/10/2028 (thay cho 10/10/2027) ngay ở lần đọc đầu tiên sau khi yêu cầu lưu trả về; ngày trên Vụ việc gốc (nếu đã gắn) đổi theo.
- R-KHONG-MAU (sửa tay) giữ nguyên 08/03/2030.
- Thẻ thống kê khớp danh sách sau mỗi lần đổi.
- Đưa cài đặt về cũ thì các bản ghi về mức và ngày cũ.

**Lỗi mà kịch bản này bắt.** Cài đặt mới chỉ áp cho bản ghi tạo sau, hoặc phải chờ một tác vụ nền chạy xong mới thấy mức và ngày mới.


### SDC-05-13 — Bản ghi sang mức mới: cán bộ quản lý và tổ trưởng mỗi người đúng một chuông; chạy lại không gửi thêm

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-50 | E2E | P1 / S2 | cb1 | web | L9; M-05 | QR-16, QR-08 | không |

**Điều kiện đầu.** Một bản ghi Sổ TĐC đang hiệu lực của T1, cán bộ quản lý cb1, D = 12/03/2027, đang mức Vàng. tt1 là tổ trưởng được đánh dấu của T1. Ghi lại số chuông của cb1, tt1, cb2, tt2, ld.

**Dữ liệu.** Đồng hồ giả: 12/12/2026 07:00 (mốc 3 tháng của D).

**Các bước.**

1. Đặt đồng hồ 12/12/2026 07:00, chạy bộ tính cảnh báo.
2. Đăng nhập cb1, mở chuông. Đăng nhập tt1, mở chuông.
3. Chạy lại bộ tính hai lần nữa trong cùng ngày.
4. Đọc lại chuông của cb1, tt1; đọc chuông của cb2, tt2, ld.

**Kết quả mong đợi.**

- Bản ghi sang Đỏ.
- cb1 có đúng một chuông mới về bản ghi này, nêu mã bản ghi và mức Đỏ; tt1 cũng đúng một chuông.
- Sau hai lượt chạy lại, số chuông của cb1 và tt1 không tăng.
- cb2, tt2 (tổ khác) và ld không nhận chuông về bản ghi này.

**Lỗi mà kịch bản này bắt.** Mỗi lượt chạy bộ tính gửi lại chuông, hoặc chuông tới người của tổ khác.


### SDC-05-14 — Mức "Đã hết thời hiệu" được nhắc lại sau 7 ngày nếu chưa ghi nhận, và thôi nhắc khi đã ghi nhận

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-50 | BOUNDARY | P1 / S2 | cb1 | api | L9 bước 3 | QR-34 | không |

**Điều kiện đầu.** Một bản ghi Sổ TĐC đang hiệu lực của T1 (cán bộ cb1), D = 30/11/2026, gắn Vụ việc. Số ngày nhắc lại trong cài đặt là 7.

**Dữ liệu.** Đồng hồ giả 07:00 các ngày 01/12, 02/12, 07/12, 08/12, 15/12/2026; ngày 16/12 ghi nhận hết thời hiệu; 22/12/2026.

**Các bước.**

1. Lần lượt đặt đồng hồ từng ngày ở cột Dữ liệu, chạy bộ tính, đếm chuông "Đã hết thời hiệu" của cb1 về bản ghi.
2. Ngày 16/12/2026: cb1 ghi nhận hết thời hiệu cho bản ghi.
3. Đặt đồng hồ 22/12/2026, chạy bộ tính, đếm lại.

**Kết quả mong đợi.**

- 01/12: 1 chuông (lần đầu sang mức "Đã hết").
- 02/12 và 07/12: vẫn 1.
- 08/12 (đủ 7 ngày): 2.
- 15/12: 3.
- Sau khi ghi nhận, 22/12: vẫn 3, không nhắc nữa.
- tt1 nhận cùng số chuông như cb1 ở mọi mốc.

**Lỗi mà kịch bản này bắt.** Nhắc lại hằng ngày, hoặc tiếp tục nhắc sau khi hồ sơ đã được chốt.


### SDC-05-15 — Bấm chuông mở đúng bản ghi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-51 | UX | P1 / S2 | cb1 | web | M-05 → S-02 | QR-14, QR-12 | không |

**Điều kiện đầu.** cb1 có hai chuông chưa đọc về R-DO-1 và R-DO-2 (vừa sang Đỏ).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Hai chuông của cb1.

**Các bước.**

1. Đăng nhập cb1, mở chuông, đọc nội dung hai thông báo.
2. Bấm thông báo về R-DO-1.
3. Bấm nút về danh sách của form.
4. Mở chuông, bấm thông báo về R-DO-2.

**Kết quả mong đợi.**

- Mỗi thông báo nêu mã bản ghi và mức cảnh báo bằng chữ.
- Bấm thông báo thứ nhất mở form của đúng R-DO-1; thứ hai mở đúng R-DO-2.
- Từ form có đường về danh sách Sổ tạm đình chỉ.
- Thông báo đã bấm được đánh dấu đã đọc; số trên chuông giảm theo.

**Lỗi mà kịch bản này bắt.** Chuông mở danh sách sổ thay vì bản ghi, người dùng phải tự tìm.


### SDC-05-16 — Người không đọc được bản ghi không nhận chuông về nó

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-51, AC-111 | RED | P1 / S2 | cb1 | web | L9 | QR-27 | không |

**Điều kiện đầu.** R-HC là bản ghi Sổ TĐC đang hiệu lực của T1, cán bộ quản lý ghi là cb1, gắn Vụ án hạn chế VA-HC mà cb1 không đọc được còn tt1 đọc được; R-HC có D = 12/03/2027 nên chạm mốc Đỏ ngày 12/12/2026. Ghi lại số chuông của cb1 và tt1.

**Dữ liệu.** Đồng hồ giả 12/12/2026 07:00.

**Các bước.**

1. Đặt đồng hồ, chạy bộ tính.
2. Đăng nhập cb1, mở chuông và danh sách thông báo.
3. Đăng nhập tt1, mở chuông.

**Kết quả mong đợi.**

- cb1 không nhận chuông nào về R-HC dù là cán bộ quản lý ghi trên bản ghi.
- tt1 nhận đúng một chuông về R-HC và bấm mở được bản ghi.
- Mã và mức cảnh báo của R-HC không xuất hiện ở bất kỳ đâu trong phiên của cb1.

**Lỗi mà kịch bản này bắt.** Chuông làm lộ mã và mức cảnh báo của một vụ án hạn chế cho người không được đọc.


### SDC-05-17 — Ghi nhận rà soát một bản ghi: thêm dòng có kỳ, cột "Rà soát gần nhất" đổi, cờ quá kỳ tắt

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-52, AC-108 | E2E | P1 / S2 | cb1 | web | L7; S-08; S-02 | QR-01, QR-02, QR-08, QR-10, QR-20 | không |

**Điều kiện đầu.** R-QH-01 đang quá kỳ rà soát. Thẻ "Quá kỳ rà soát" của tt1 đang là 12.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Kết luận "Tiếp tục TĐC"; nội dung "đã xác minh lại nơi cư trú, chưa có thông tin mới".

**Các bước.**

1. Đăng nhập tt1, mở R-QH-01, bấm "Ghi nhận rà soát".
2. Đọc giá trị mặc định của hộp thoại.
3. Chọn kết luận, gõ nội dung, lưu.
4. Đọc tab "Thời hiệu và rà soát".
5. Về danh sách, đọc cột "Rà soát gần nhất" và thẻ "Quá kỳ rà soát".

**Kết quả mong đợi.**

- Ngày rà soát mặc định là hôm nay 11/12/2026; ô Kỳ mặc định "Tháng" với ba lựa chọn Tháng / 6 tháng / Năm; ô Kết luận là ô gõ-để-tìm có Tiếp tục TĐC, Đề xuất phục hồi, Đề xuất đình chỉ, Khác.
- Thông báo "Đã ghi nhận rà soát 1 bản ghi".
- Tab có thêm một dòng: 11/12/2026, kỳ Tháng, kết luận, nội dung, người ghi tt1.
- Cột "Rà soát gần nhất" của R-QH-01 là 11/12/2026; cờ "Quá kỳ rà soát" tắt.
- Thẻ "Quá kỳ rà soát" còn 11.

**Lỗi mà kịch bản này bắt.** Dòng rà soát được ghi nhưng cờ quá kỳ và thẻ đếm không cập nhật.


### SDC-05-18 — Ngày rà soát ở tương lai hoặc trước ngày quyết định bị chặn cạnh ô

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-52 | BOUNDARY | P1 / S2 | cb1 | web | S-08 | QR-19, QR-18, QR-11 | không |

**Điều kiện đầu.** R-TAY-1 có QĐ TĐC ngày 03/03/2026.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Ngày rà soát: 12/12/2026 (ngày mai); 02/03/2026 (trước ngày QĐ); 03/03/2026 (bằng ngày QĐ); 11/12/2026 (hôm nay).

**Các bước.**

1. Đăng nhập cb1, mở R-TAY-1, bấm "Ghi nhận rà soát", chọn kết luận.
2. Thử lần lượt bốn ngày ở cột Dữ liệu, mỗi lần bấm lưu.

**Kết quả mong đợi.**

- 12/12/2026: lỗi cạnh ô ngày (không được ở tương lai); kết luận đã chọn còn nguyên.
- 02/03/2026: lỗi cạnh ô ngày (không được trước ngày QĐ 03/03/2026).
- 03/03/2026 và 11/12/2026: được chấp nhận, mỗi lần thêm một dòng.
- Tab rà soát tăng đúng 2 dòng sau cả lượt.

**Lỗi mà kịch bản này bắt.** Ngày rà soát tương lai được nhận và tắt cờ quá kỳ cho cả tháng sau.


### SDC-05-19 — Dòng rà soát không sửa, không xoá được; ghi sai thì thêm dòng "Đính chính"

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-52 | STATE | P1 / S2 | cb1 | web | L7 bước 3; S-02 | QR-17, QR-04 | không |

**Điều kiện đầu.** Một bản ghi đang hiệu lực của T1 có QĐ ngày 01/06/2026 và hai dòng rà soát: 10/09/2026 (đúng) và 05/12/2026 (ghi nhầm, thực tế chưa rà soát). Kỳ rà soát 1 tháng.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Đính chính dòng 05/12/2026: nội dung đúng "ghi nhầm bản ghi, chưa rà soát".

**Các bước.**

1. Đăng nhập cb1, mở tab "Thời hiệu và rà soát", đọc các nút trên từng dòng rà soát.
2. Ở dòng 05/12/2026 bấm "Đính chính", nhập nội dung, lưu.
3. Đọc lại tab; về danh sách đọc cột "Rà soát gần nhất" và cờ quá kỳ.

**Kết quả mong đợi.**

- Dòng rà soát không có nút sửa, không có nút xoá; chỉ có "Đính chính".
- Sau khi đính chính: có thêm một dòng mới trỏ tới dòng 05/12/2026; dòng 05/12/2026 hiện gạch ngang kèm chữ "đã đính chính" và vẫn đọc được.
- "Rà soát gần nhất" trở về 10/09/2026 (dòng hợp lệ gần nhất).
- Cờ "Quá kỳ rà soát" bật lại (10/09/2026 đã quá 1 tháng).

**Lỗi mà kịch bản này bắt.** Dòng rà soát ghi nhầm vẫn được tính là lần rà soát gần nhất, che mất hồ sơ quá kỳ.


### SDC-05-20 — Ghi nhận rà soát hàng loạt: dòng hợp lệ được ghi, dòng không hợp lệ được nêu lý do và không chặn dòng khác

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-53 | DECISION | P1 / S2 | tt1 | web | L7; S-08 | QR-01, QR-05, QR-21, QR-08 | không |

**Điều kiện đầu.** Bộ lọc mọi trạng thái. R-QH-01, R-QH-02, R-QH-03 (đang hiệu lực, T1), R-PH-CU (Đã phục hồi), R-HTH (Hết thời hiệu).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Kết luận "Tiếp tục TĐC", nội dung "rà soát định kỳ tháng 12".

**Các bước.**

1. Đăng nhập tt1, tích chọn năm dòng ở cột Điều kiện đầu, bấm "Ghi nhận rà soát" trên thanh hàng loạt.
2. Đọc danh sách dòng được / không được trong hộp thoại.
3. Chọn kết luận, gõ nội dung, lưu.
4. Mở tab rà soát của R-QH-02 và của R-PH-CU.
5. Bằng phiên cb2, gọi thẳng máy chủ lệnh rà soát hàng loạt với danh sách có R-QH-03 (của T1) và R-T2-1.

**Kết quả mong đợi.**

- Hộp thoại liệt kê 3 dòng được ghi và 2 dòng không được kèm lý do (R-PH-CU: đã phục hồi; R-HTH: đã kết thúc).
- Thông báo "Đã ghi nhận rà soát 3 bản ghi".
- R-QH-01, 02, 03 mỗi bản ghi có thêm đúng một dòng rà soát ngày 11/12/2026; R-PH-CU và R-HTH không có dòng mới.
- Lệnh của cb2: R-T2-1 được ghi; R-QH-03 bị báo không hợp lệ (ngoài quyền) mà không lộ nội dung của nó; lệnh không thất bại toàn bộ.

**Lỗi mà kịch bản này bắt.** Một bản ghi đã phục hồi trong lô làm cả lô rà soát bị từ chối.


### SDC-05-21 — Cờ "Quá kỳ rà soát" bật đúng khi quá kỳ cấu hình; bản ghi thiếu ngày QĐ lấy mốc là ngày tạo; thẻ và bộ lọc khớp

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-54 | BOUNDARY | P1 / S2 | cb1 | web | S-01 | QR-06, QR-07, QR-34 | không |

**Điều kiện đầu.** Kỳ rà soát 1 tháng. Sáu bản ghi đang hiệu lực của T2 (để không lẫn 12 bản ghi quá kỳ của T1): (a) chưa rà soát lần nào, QĐ ngày 10/11/2026; (b) chưa rà soát, QĐ ngày 11/11/2026; (c) QĐ 01/01/2026, rà soát gần nhất 10/11/2026; (d) QĐ 01/01/2026, rà soát gần nhất 11/11/2026; (e) không có ngày QĐ (nguồn Dữ liệu cũ, cờ "Thiếu QĐ"), chưa rà soát, bản ghi tạo ngày 10/11/2026; (f) như (e) nhưng tạo ngày 11/11/2026. T2 không có bản ghi quá kỳ nào khác.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Sáu bản ghi (a)–(f).

**Các bước.**

1. Đăng nhập tt2, mở Sổ tạm đình chỉ (không chạy tác vụ nào trước).
2. Đọc thẻ "Quá kỳ rà soát"; bấm thẻ.
3. Bỏ thẻ, bật bộ lọc "Quá kỳ rà soát".
4. Đăng nhập qt, đổi kỳ rà soát thành 2 tháng; tt2 đọc lại thẻ.

**Kết quả mong đợi.**

- (a) và (c) có cờ "Quá kỳ rà soát" (mốc 10/11 + 1 tháng = 10/12, hôm nay 11/12 đã sau); (b) và (d) không có (mốc 11/11 + 1 tháng = 11/12, hôm nay chưa sau).
- (e) có cờ (mốc là ngày tạo bản ghi 10/11/2026); (f) không có (ngày tạo 11/11/2026).
- Thẻ "Quá kỳ rà soát" của tt2 hiện 3; bấm thẻ ra đúng (a), (c), (e).
- Bộ lọc "Quá kỳ rà soát" ra cùng ba dòng.
- Kỳ 2 tháng: không bản ghi nào trong sáu bản ghi còn cờ; thẻ về 0.

**Lỗi mà kịch bản này bắt.** Bản ghi chưa từng rà soát, nhất là bản ghi nạp không có ngày QĐ, không bao giờ bị coi là quá kỳ vì thiếu mốc tính.


### SDC-05-22 — Màn cài đặt có đủ các ô và từ chối giá trị vô lý kèm lý do

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-55 | RED | P1 / S2 | qt | web | S-12 | QR-18, QR-19, QR-05, QR-11, QR-27 | không |

**Điều kiện đầu.** Cài đặt đang ở mặc định.

**Dữ liệu.** Lượt 1: ngưỡng 6/12/3. Lượt 2: ngưỡng 12/6/6. Lượt 3: ngưỡng 12/6/0. Lượt 4: số năm Nghiêm trọng = 0. Lượt 5: số năm Ít nghiêm trọng = -1. Lượt 6: kỳ rà soát = 0. Lượt 7: số ngày nhắc lại để trống.

**Các bước.**

1. Đăng nhập qt, mở Cài đặt hệ thống, khối Sổ TĐC/ĐC; đọc các ô.
2. Thử bảy lượt ở cột Dữ liệu, mỗi lượt bấm lưu.
3. Đăng nhập tt1, tìm khối cài đặt này.

**Kết quả mong đợi.**

- Khối có: số năm thời hiệu cho bốn mức, ba ngưỡng cảnh báo, kỳ rà soát, số ngày nhắc lại, thời hạn huỷ phục hồi; giá trị mặc định 5/10/15/20, 12/6/3, 1 tháng, 7 ngày, 7 ngày.
- Khối không có ô thời hạn sau phục hồi (hạn ấy lấy từ quy tắc hạn `THOI_HAN_PHUC_HOI`, không phải cài đặt của sổ).
- Lượt 1 và 2: bị từ chối, lỗi cạnh ô nói ba ngưỡng phải giảm dần.
- Lượt 3 đến 7: bị từ chối, lỗi cạnh ô nói giá trị phải là số dương.
- Sau mỗi lượt bị từ chối, giá trị đang lưu không đổi và các ô khác trên màn hình giữ nguyên.
- tt1 không vào được khối cài đặt này.

**Lỗi mà kịch bản này bắt.** Ngưỡng không giảm dần được lưu làm mọi bản ghi nhảy thẳng sang Đỏ.


### SDC-05-23 — Trước khi lưu thay đổi ngưỡng hoặc số năm, màn cài đặt nêu số bản ghi sẽ đổi mức

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-55 | UX | P1 / S2 | qt | web | S-12 | QR-21, QR-04, QR-06 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu ở ngày chuẩn, cài đặt mặc định. Đăng nhập ld, ghi lại mức cảnh báo của mọi bản ghi đang hiệu lực Sổ TĐC (xuất "Danh sách" có cột Thời hiệu).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Ngưỡng mới 18/9/3.

**Các bước.**

1. Đăng nhập qt, mở khối cài đặt, đổi ngưỡng thành 18/9/3, chưa lưu.
2. Đọc lời báo trước của màn hình.
3. Bấm lưu; ngay khi yêu cầu lưu trả về (không chờ), ld xuất lại "Danh sách".
4. So hai tệp xuất: đếm số bản ghi có mức khác nhau.

**Kết quả mong đợi.**

- Trước khi lưu, màn hình nêu một con số: số bản ghi sẽ đổi mức cảnh báo.
- Số bản ghi thực sự đổi mức (đếm từ hai tệp xuất) bằng đúng con số đã báo trước; mức mới đã có ngay ở tệp xuất lấy liền sau khi lưu.
- Không đổi gì mà bấm lưu thì không có lời báo đổi mức.

**Lỗi mà kịch bản này bắt.** Con số báo trước tính bằng cách khác bộ tính thật nên lệch với số bản ghi thực sự đổi.


### SDC-05-24 — Thời hiệu được sửa làm mức nhẹ đi thì không gửi chuông; nặng lại thì gửi một chuông

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-95 | STATE | P1 / S2 | tt1 | web | L9 | QR-08 | không |

**Điều kiện đầu.** R-DO-2 đang Đỏ (D 20/01/2027), cb1 và tt1 đã nhận chuông Đỏ. R-HET-1 đang "Đã hết". Ghi lại số chuông của cb1 và tt1.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** R-DO-2: sửa tay D thành 20/04/2027 (→ Vàng), rồi "Tính lại theo quy tắc" (→ Đỏ). R-HET-1: đổi phân loại Ít nghiêm trọng → Nghiêm trọng (D thành 29/11/2031, hết màu).

**Các bước.**

1. Đăng nhập tt1, sửa tay D của R-DO-2 thành 20/04/2027 kèm lý do; chạy bộ tính.
2. Đếm chuông của cb1 và tt1.
3. Bấm "Tính lại theo quy tắc" cho R-DO-2; chạy bộ tính; đếm chuông.
4. Đổi phân loại của R-HET-1 sang Nghiêm trọng; chạy bộ tính; đếm chuông.

**Kết quả mong đợi.**

- Sau bước 1: R-DO-2 hiện Vàng; số chuông của cb1 và tt1 không tăng.
- Sau bước 3: R-DO-2 lại Đỏ; cb1 và tt1 mỗi người nhận đúng một chuông mới (lần trở lại Đỏ là một thế hệ mức mới, không bị coi là trùng với chuông Đỏ đã gửi trước đó).
- Chạy lại bộ tính ngay sau bước 3 không gửi thêm chuông nào.
- Sau bước 4: R-HET-1 không còn "Đã hết", không màu; không ai nhận chuông.

**Lỗi mà kịch bản này bắt.** Mỗi lần mức đổi, kể cả nhẹ đi, đều bắn chuông gây nhiễu; hoặc khoá chống trùng chỉ gồm bản ghi + mức + người nhận nên lần trở lại Đỏ bị nuốt mất chuông.


### SDC-05-25 — Bản ghi đã kết thúc và mọi bản ghi Sổ ĐC không có màu cảnh báo, không nhận chuông

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-97 | EP | P1 / S2 | cb1 | web | L9 bước 5; S-01, S-03 | QR-06, QR-08 | không |

**Điều kiện đầu.** R-HTH (Hết thời hiệu), R-CDC (Chuyển đình chỉ), R-GOP (Đã gộp), một bản ghi "Đóng do đối soát", R-PH-CU (Đã phục hồi); R-DC-1 (Sổ ĐC, D 05/05/2030), R-DC-HET (Sổ ĐC, đã hết). Năm bản ghi đã kết thúc đều có ngày hết thời hiệu trong vòng 3 tháng tới hoặc đã qua. Ghi lại số chuông của cb1, tt1.

**Dữ liệu.** Đồng hồ giả: 11/12/2026 07:00; 06/02/2030 07:00 (mốc 3 tháng của R-DC-1); 06/05/2030 07:00 (R-DC-1 hết thời hiệu).

**Các bước.**

1. Đặt đồng hồ 11/12/2026, chạy bộ tính; đăng nhập tt1, đặt bộ lọc mọi trạng thái, đọc ô Thời hiệu của năm bản ghi đã kết thúc.
2. Mở Sổ đình chỉ, đọc ô Thời hiệu của R-DC-1 và R-DC-HET.
3. Đặt đồng hồ 06/02/2030 rồi 06/05/2030, mỗi lần chạy bộ tính và đọc lại R-DC-1.
4. Đếm chuông của cb1 và tt1 sau mỗi lượt.

**Kết quả mong đợi.**

- Năm bản ghi đã kết thúc: không màu cảnh báo, không có cờ "Quá kỳ rà soát".
- R-DC-1 hiện "Còn thời hiệu tới 05/05/2030" ở 11/12/2026 và ở 06/02/2030 (không chuyển Đỏ); ở 06/05/2030 hiện "Đã hết thời hiệu".
- R-DC-HET hiện "Đã hết thời hiệu", không màu.
- Qua cả ba lượt tính, không chuông nào được gửi về bảy bản ghi này.

**Lỗi mà kịch bản này bắt.** Bộ tính quét mọi bản ghi có ngày hết thời hiệu, kể cả bản ghi đã đóng và Sổ ĐC.


### SDC-05-26 — Một lượt tính làm nhiều hơn 5 bản ghi của một người đổi mức thì người đó nhận một thông báo tổng

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-104 | BOUNDARY | P1 / S2 | cb1 | web | L9 bước 4; M-05 → S-01 | QR-14, QR-16, QR-07 | không |

**Điều kiện đầu.** Bốn lượt riêng, trước mỗi lượt nạp lại dữ liệu: (1) tt1 vừa nhập 300 dòng sổ cũ đều đã hết thời hiệu, đơn vị T1, cán bộ không khớp tài khoản nào; (2) 3 bản ghi của T1 cùng chạm mốc; (3) 5 bản ghi; (4) 6 bản ghi. Ghi lại số chuông của tt1.

**Dữ liệu.** Lượt 1: 300 bản ghi; lượt 2: 3; lượt 3: 5; lượt 4: 6.

**Các bước.**

1. Ở mỗi lượt: chạy bộ tính một lần, đăng nhập tt1, mở chuông, đếm thông báo mới.
2. Ở lượt 1 và 4: bấm thông báo tổng, đọc dòng tổng của danh sách mở ra.

**Kết quả mong đợi.**

- Lượt 1: tt1 nhận đúng một thông báo "300 bản ghi đổi mức cảnh báo", không phải 300 chuông.
- Lượt 2: 3 thông báo riêng, mỗi cái mở đúng một bản ghi.
- Lượt 3: 5 thông báo riêng.
- Lượt 4: một thông báo tổng "6 bản ghi đổi mức cảnh báo".
- Bấm thông báo tổng mở Sổ tạm đình chỉ đã lọc sẵn; dòng tổng bằng con số trong thông báo (300; 6).

**Lỗi mà kịch bản này bắt.** Lần nhập sổ cũ đầu tiên bắn hàng trăm chuông vào tổ trưởng.


### SDC-05-27 — Chuông tới tổ trưởng được đánh dấu; bản ghi chưa gán cán bộ hoặc cán bộ bị khoá thì chỉ tổ trưởng nhận

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-105 | DECISION | P1 / S2 | cb1 | web | L9 | QR-16 | không |

**Điều kiện đầu.** T1 có tt1 được đánh dấu tổ trưởng; ht là thành viên thường của T1 có mẫu quyền của sổ. Ba bản ghi của T1 cùng chạm mốc Đỏ ngày 12/12/2026: (a) cán bộ quản lý cb1; (b) "Chưa gán cán bộ" (tên chữ "Trần Văn Cũ"); (c) cán bộ quản lý là một tài khoản đã bị khoá.

**Dữ liệu.** Đồng hồ giả 12/12/2026 07:00.

**Các bước.**

1. Chạy bộ tính.
2. Đọc chuông của tt1, cb1, ht và (qua quản trị) hộp thông báo của tài khoản đã khoá.

**Kết quả mong đợi.**

- tt1 nhận chuông cho cả (a), (b), (c): ba chuông.
- cb1 chỉ nhận chuông cho (a).
- ht (thành viên không được đánh dấu tổ trưởng, không phải cán bộ quản lý) không nhận chuông nào.
- Tài khoản đã khoá không có thông báo mới.

**Lỗi mà kịch bản này bắt.** Bản ghi sổ cũ không có cán bộ thì không ai được báo khi sắp hết thời hiệu.


### SDC-05-28 — Danh sách lọc được theo kỳ của lần rà soát gần nhất

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-108 | EP | P1 / S2 | cb1 | web | S-08; S-01 | QR-07, QR-20 | không |

**Điều kiện đầu.** Ba bản ghi đang hiệu lực của T2: (a) rà soát gần nhất kỳ Tháng; (b) có dòng kỳ Tháng ngày 01/10/2026 rồi dòng kỳ 6 tháng ngày 01/12/2026; (c) chưa rà soát.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Thêm cho (c) một dòng rà soát kỳ Năm.

**Các bước.**

1. Đăng nhập tt2, ghi nhận rà soát cho (c) với Kỳ = Năm.
2. Lọc "Kỳ của lần rà soát gần nhất" lần lượt = Tháng, 6 tháng, Năm.
3. Mở tab rà soát của (b).

**Kết quả mong đợi.**

- Lọc Tháng: có (a), không có (b), (c).
- Lọc 6 tháng: có (b) (lấy theo dòng gần nhất, không theo dòng cũ).
- Lọc Năm: có (c).
- Mỗi dòng rà soát ở tab hiện kỳ của nó bằng chữ.

**Lỗi mà kịch bản này bắt.** Bộ lọc kỳ khớp theo bất kỳ dòng rà soát nào thay vì dòng gần nhất.


### SDC-05-29 — Thông báo và dấu đã gửi nằm trong một giao dịch: lỗi sau khi ghi thì không còn cả hai, lượt sau gửi đúng một chuông

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-50 | RED | P1 / S2 | cb1 | api | L9 | QR-05 | không |

**Điều kiện đầu.** Một bản ghi Sổ TĐC đang hiệu lực của T1 (cán bộ quản lý cb1, tổ trưởng tt1), D = 12/03/2027, đang Vàng. Máy chủ thử bật điểm gieo lỗi: bộ phát chuông thất bại ngay sau khi ghi thông báo và dấu đã gửi, trước khi hoàn tất giao dịch. Ghi lại số chuông của cb1 và tt1.

**Dữ liệu.** Đồng hồ giả 12/12/2026 07:00 (mốc 3 tháng của D).

**Các bước.**

1. Đặt đồng hồ, chạy bộ phát chuông (lượt bị gieo lỗi).
2. Đếm chuông của cb1, tt1; đọc mức của bản ghi ở danh sách.
3. Tắt điểm gieo lỗi, chạy lại bộ phát chuông.
4. Đếm lại chuông; chạy bộ phát chuông thêm một lần nữa và đếm lại.

**Kết quả mong đợi.**

- Lượt bị gieo lỗi: không ai nhận chuông; không còn thông báo nào và không còn dấu đã gửi nào của bản ghi này.
- Mức của bản ghi ở danh sách vẫn hiện Đỏ (mức tính lúc đọc, không phụ thuộc bộ phát chuông).
- Lượt sau khi tắt gieo lỗi: cb1 và tt1 mỗi người nhận đúng một chuông Đỏ.
- Lượt chạy thêm không gửi gì nữa.

**Lỗi mà kịch bản này bắt.** Dấu đã gửi được ghi mà thông báo thì không (hoặc ngược lại), nên sau một lần lỗi chuông bị nuốt mất hoặc bị gửi đôi.

**Có gieo lỗi / giả lập.** Tiêu chí đòi "ép lỗi sau khi ghi": phải có điểm gieo lỗi ở máy chủ thử làm giao dịch của bộ phát chuông thất bại sau khi đã ghi thông báo và dấu đã gửi; không có đường nào từ giao diện tạo ra lỗi này

**Khối tầng sâu chưa khai.** db_assert — đếm thông báo và dấu đã gửi theo bản ghi, thế hệ mức, người nhận cần tên bảng; khai khi lược đồ có

**Ghi chú.** Chỉ chạy được ở tầng tích hợp có điểm gieo lỗi; chưa có thì ghi KHÔNG CHẠY, không tính đạt.


### SDC-05-30 — Hai loại chuông của sổ không tắt được: không có trong tuỳ chọn thông báo, API tắt bị từ chối, người đã tắt mọi loại khác vẫn nhận

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-124 | RED | P1 / S2 | cb1 | web | M-05; L9 bước 6 | QR-27, QR-17, QR-16, QR-05 | không |

**Điều kiện đầu.** cb1 là cán bộ quản lý của hai bản ghi Sổ TĐC đang hiệu lực của T1: một có D = 12/03/2027 (đang Vàng, chạm mốc Đỏ ngày 12/12/2026), một có D = 11/12/2026 (ngày 12/12/2026 sang "Đã hết thời hiệu"). Ghi lại số chuông của cb1.

**Dữ liệu.** Hai loại thông báo của sổ theo danh sách loại thông báo của bản dựng nghiệm thu. Đồng hồ giả 12/12/2026 07:00.

**Các bước.**

1. Đăng nhập cb1, mở màn tuỳ chọn thông báo, đọc danh sách loại thông báo.
2. Tắt mọi loại thông báo có trong danh sách, lưu.
3. Bằng phiên cb1, gọi `PUT /notification-preferences/:type` để tắt lần lượt từng loại trong hai loại thông báo của sổ.
4. Mở lại màn tuỳ chọn thông báo.
5. Đặt đồng hồ 12/12/2026 07:00, chạy bộ phát chuông; đọc chuông của cb1.

**Kết quả mong đợi.**

- Danh sách tuỳ chọn không có hai loại thông báo của sổ.
- Tắt các loại khác lưu được.
- Hai lệnh gọi thẳng bị từ chối bằng lời nói loại thông báo này không tắt được; không trả lỗi máy chủ.
- Màn tuỳ chọn vẫn không có hai loại đó.
- cb1 nhận đúng hai chuông mới của sổ: một về bản ghi sang Đỏ, một về bản ghi sang "Đã hết thời hiệu"; bấm mỗi chuông mở đúng bản ghi.

**Lỗi mà kịch bản này bắt.** Người dùng tắt "tất cả thông báo" là tắt luôn chuông hạn pháp lý của sổ.

