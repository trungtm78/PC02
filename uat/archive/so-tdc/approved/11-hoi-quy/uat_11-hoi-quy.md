# UAT — Hồi quy (hành vi đang có) (11-hoi-quy)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g11.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo SDC-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| SDC-11-01 | AC-R01 | Báo cáo TĐC, Phụ lục 1–6 và gói báo cáo tháng cho cùng số liệu trước và sau khi triển khai cộng nạp dữ liệu cũ |
| SDC-11-02 | AC-R01 | Báo cáo TĐC nhóm theo lý do: mỗi lý do một nhóm, hồ sơ có hai lý do được đếm ở cả hai nhóm |
| SDC-11-03 | AC-R02 | Đổi trạng thái Vụ việc không liên quan TĐC hoạt động như trước |
| SDC-11-04 | AC-R03 | `PATCH /incidents/:id/status` sang Tạm đình chỉ với thân yêu cầu cũ vẫn thành công, kể cả khi thân không có căn cứ |
| SDC-11-05 | AC-R03 | Từ Tạm đình chỉ, `PATCH /incidents/:id/status` sang "Phục hồi nguồn tin" với thân cũ vẫn thành công; đường ra ngoài ba đích bị từ chối |
| SDC-11-06 | AC-R03 | Sau triển khai: API cũ sang Tạm đình chỉ tạo bản ghi sổ mang cờ "Thiếu thông tin"; API cũ sang Phục hồi nguồn tin đóng bản ghi và đưa Vụ việc về trạng thái trước |
| SDC-11-07 | AC-R04 | Hành động pháp lý Vụ án không thuộc nhóm TĐC/ĐC/phục hồi: trình, duyệt, thực thi, từ chối không đổi |
| SDC-11-08 | AC-R05 | Thẻ "Tạm đình chỉ" ở danh sách Vụ việc và thẻ "Tạm đình chỉ", "Đình chỉ" ở danh sách Vụ án không đổi số |
| SDC-11-09 | AC-R06 | Tab "Vụ việc TĐC" và "Vụ án TĐC" trong form Vụ án vẫn mở và hiện dữ liệu |
| SDC-11-10 | AC-R06 | Sau triển khai: các ô do sổ ghi trong hai tab TĐC của form Vụ án thành chỉ đọc kèm liên kết tới sổ |
| SDC-11-11 | AC-R07 | Hồ sơ tạm đình chỉ vẫn dừng đồng hồ quy trình; phục hồi thì hạn bước dời đúng thời gian dừng |
| SDC-11-12 | AC-R08 | Bộ nhắc hạn không nhắc hồ sơ đang tạm đình chỉ |
| SDC-11-13 | AC-R08 | Hồ sơ tạm đình chỉ không bị tính là đã kết thúc ở các màn đếm hồ sơ |
| SDC-11-14 | AC-R09 | Chuyển Vụ việc → Vụ án, Đơn thư → Vụ án, Đơn thư → Vụ việc không đổi; gửi trùng không tạo hai hồ sơ |
| SDC-11-15 | AC-R10 | Nhập Excel phường/xã phụ trách của Tổ không đổi |
| SDC-11-16 | AC-R11 | Phạm vi dữ liệu Đơn thư, Vụ việc, Vụ án, Hồ sơ phân công của mọi tài khoản không đổi |
| SDC-11-17 | AC-R12 | Phân công ĐTV (đơn và hàng loạt) cho Vụ việc không ở Tạm đình chỉ: Vụ việc sang Đang xác minh, giống trước triển khai |
| SDC-11-18 | AC-R12 | Sau triển khai: phân công ĐTV (đơn và hàng loạt) cho Vụ việc đang Tạm đình chỉ chỉ đổi ĐTV; Vụ việc vẫn Tạm đình chỉ, bản ghi sổ vẫn hiệu lực, lịch sử không có dòng mới |
| SDC-11-19 | AC-R06 | Sau triển khai: các ô TĐC, phục hồi, thời hiệu trong form Vụ việc vẫn hiện dữ liệu, thành chỉ đọc kèm liên kết tới sổ; ô khác lưu được |

### SDC-11-01 — Báo cáo TĐC, Phụ lục 1–6 và gói báo cáo tháng cho cùng số liệu trước và sau khi triển khai cộng nạp dữ liệu cũ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R01 | METAMORPHIC | P1 / S2 | qt | web | /reports/tdac; Phụ lục 1–6; gói báo cáo tháng | QR-06 | regression: true — /reports/tdac (vụ án, vụ việc), Phụ lục 1–6 và gói báo cáo tháng |

**Điều kiện đầu.** Kịch bản hồi quy: chạy lần một trên hệ thống trước khi triển khai để lấy bản chụp đối chứng (phải đạt ngay trên hệ thống đó), chạy lần hai sau khi triển khai trên cùng dữ liệu. Một bản sao dữ liệu production (504 Vụ việc và 29 Vụ án đang TĐC). Cùng một kỳ báo cáo cho hai lần chạy.

**Dữ liệu.** Kỳ báo cáo: 01/01/2026 – 30/11/2026. Báo cáo TĐC vụ án, Báo cáo TĐC vụ việc, Phụ lục 1 đến 6. Gói báo cáo tháng 11/2026.

**Các bước.**

1. Trên bản sao chưa triển khai: đăng nhập qt, mở `/reports/tdac` cho vụ án rồi vụ việc với kỳ đã chọn; mở từng Phụ lục 1–6; dựng gói báo cáo tháng 11/2026; xuất hoặc chép mọi con số.
2. Triển khai bản mới lên bản sao, chạy công cụ nạp dữ liệu cũ ở chế độ ghi thật.
3. Mở lại đúng các báo cáo với cùng kỳ; xuất hoặc chép mọi con số.
4. So từng ô số của hai lần.

**Kết quả mong đợi.**

- Mọi báo cáo mở được ở cả hai lần, không lỗi.
- Mọi con số của Báo cáo TĐC vụ án, vụ việc, Phụ lục 1–6 và gói báo cáo tháng ở lần hai bằng lần một.
- Khác biệt duy nhất được chấp nhận nằm ở phần nhóm theo lý do tạm đình chỉ (xem SDC-11-02); tổng của phần đó không đổi.

**Lỗi mà kịch bản này bắt.** Công cụ nạp hoặc sổ ghi lại cột thời hiệu, rà soát, số lần TĐC làm đổi số báo cáo.

**Ghi chú.** Lượt đường cơ sở 11/12/2026 chụp Báo cáo TĐC và Phụ lục 1–6, chưa chụp gói báo cáo tháng; phải chụp bổ sung trước khi triển khai.


### SDC-11-02 — Báo cáo TĐC nhóm theo lý do: mỗi lý do một nhóm, hồ sơ có hai lý do được đếm ở cả hai nhóm

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R01 | EDGE | P1 / S2 | qt | web | M-07; /reports/tdac | QR-06, QR-32 | không |

**Điều kiện đầu.** Bộ dữ liệu thử cho báo cáo: 3 Vụ án đang TĐC trong kỳ: X có lý do A; Y có lý do B; Z có cả hai lý do A và B.

**Dữ liệu.** Kỳ báo cáo chứa ngày TĐC của cả ba vụ.

**Các bước.**

1. Đăng nhập qt, mở Báo cáo TĐC vụ án (`/reports/tdac`) với kỳ đã chọn.
2. Đọc phần nhóm theo lý do.

**Kết quả mong đợi.**

- Phần nhóm theo lý do có đúng hai nhóm: lý do A và lý do B; không có nhóm ghép kiểu "{A,B}".
- Nhóm A đếm 2 (X và Z); nhóm B đếm 2 (Y và Z).
- Tên nhóm là tên lý do bằng chữ, không phải mã.

**Lỗi mà kịch bản này bắt.** Hồ sơ nhiều lý do tạo ra một nhóm riêng mang tên ghép của mảng lý do.


### SDC-11-03 — Đổi trạng thái Vụ việc không liên quan TĐC hoạt động như trước

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R02 | STATE | P1 / S2 | cb1 | api | PATCH /incidents/:id/status; POST /incidents/:id/prosecute; màn Vụ việc | QR-01, QR-08 | regression: true — PATCH /incidents/:id/status (các đích ngoài TĐC), POST /incidents/:id/prosecute và nút đổi trạng thái trên màn Vụ việc |

**Điều kiện đầu.** Kịch bản hồi quy: chạy lần một trên hệ thống trước khi triển khai để lấy bản chụp đối chứng (phải đạt ngay trên hệ thống đó), chạy lần hai sau khi triển khai trên cùng dữ liệu. Chín Vụ việc mới tiếp nhận của T1 (ĐTV cb1), giống hệt nhau ở hai lần chạy: bốn cho giao diện, năm cho lệnh gọi thẳng.

**Dữ liệu.** Chuỗi chuyển: (1) tiếp nhận → phân công; (2) phân công → giải quyết; (3) một Vụ việc → không khởi tố; (4) một Vụ việc → chuyển vụ án. Thân yêu cầu như giao diện đang gửi.

**Các bước.**

1. Bằng cb1, thực hiện bốn chuỗi chuyển trên giao diện màn Vụ việc.
2. Lặp lại trên bốn Vụ việc khác bằng lệnh gọi thẳng: chuỗi 1–3 bằng `PATCH /incidents/:id/status`; chuỗi 4 (chuyển vụ án) bằng `POST /incidents/:id/prosecute`; gọi thêm `PATCH /incidents/:id/status` với đích chuyển vụ án cho một Vụ việc thứ chín.
3. Với mỗi lần chuyển, ghi: thành công hay bị từ chối, trạng thái sau, dòng lịch sử trạng thái, ô bắt buộc được đòi.
4. Mở Sổ tạm đình chỉ (lần chạy sau triển khai), lọc theo chín Vụ việc này.

**Kết quả mong đợi.**

- Mỗi lần chuyển cho kết quả giống bản chụp đối chứng: cùng thành công/từ chối, cùng trạng thái sau, cùng ô bắt buộc.
- Mỗi lần chuyển thành công ghi một dòng lịch sử trạng thái (từ, đến, lúc).
- Chuỗi 4 bằng `POST /incidents/:id/prosecute`: trả 201, Vụ việc sang trạng thái đã chuyển vụ án, Vụ án mới được tạo.
- `PATCH /incidents/:id/status` với đích chuyển vụ án: bị từ chối 400 với mã `BUSINESS_ACTION_REQUIRED`, Vụ việc thứ chín giữ trạng thái, không có dòng lịch sử mới (giống bản chụp đối chứng).
- Sau triển khai, không Vụ việc nào trong chín Vụ việc có bản ghi sổ.

**Lỗi mà kịch bản này bắt.** Việc đưa TĐC qua dịch vụ mới làm hỏng bảng chuyển của các trạng thái khác.

**Ghi chú.** Lượt đường cơ sở 11/12/2026 cho thấy đích "chuyển vụ án" không đi qua `PATCH /incidents/:id/status` (bị từ chối, Vụ việc giữ trạng thái) mà chỉ qua `POST /incidents/:id/prosecute`; chuỗi 4 đã sửa theo đó, kết quả đường cơ sở ghi ở UAT-COVERAGE là của lời kịch bản trước khi sửa.


### SDC-11-04 — `PATCH /incidents/:id/status` sang Tạm đình chỉ với thân yêu cầu cũ vẫn thành công, kể cả khi thân không có căn cứ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R03 | STATE | P1 / S2 | cb1 | api | PATCH /incidents/:id/status | QR-05 | regression: true — PATCH /incidents/:id/status → Tạm đình chỉ |

**Điều kiện đầu.** Kịch bản hồi quy: chạy lần một trên hệ thống trước khi triển khai để lấy bản chụp đối chứng (phải đạt ngay trên hệ thống đó), chạy lần hai sau khi triển khai trên cùng dữ liệu. Năm Vụ việc Đang xác minh của T1 (ĐTV cb1).

**Dữ liệu.** Thân cũ có căn cứ: số QĐ "170/QĐ-TĐC", ngày QĐ 10/12/2026, một lý do, căn cứ. Thân cũ không có căn cứ: số QĐ "172/QĐ-TĐC", ngày QĐ 10/12/2026, một lý do. Ba thân thiếu: thiếu số QĐ; thiếu ngày QĐ; không có lý do nào.

**Các bước.**

1. Bằng phiên cb1, gọi `PATCH /incidents/:id/status` với thân có căn cứ cho Vụ việc thứ nhất.
2. Gọi với thân không có căn cứ cho Vụ việc thứ hai.
3. Gọi với từng thân thiếu cho ba Vụ việc còn lại.
4. Mở năm Vụ việc trên giao diện: đọc trạng thái, ô số và ngày QĐ TĐC, ô căn cứ, lịch sử trạng thái.
5. Sau triển khai: mở Sổ tạm đình chỉ, lọc theo hai Vụ việc đã tạm đình chỉ.

**Kết quả mong đợi.**

- Thân có căn cứ: thành công; Vụ việc ở "Tạm đình chỉ"; số QĐ "170/QĐ-TĐC" và ngày 10/12/2026 nằm ở các ô TĐC của Vụ việc; lịch sử có dòng Đang xác minh → Tạm đình chỉ.
- Thân không có căn cứ: cũng thành công, trả 200 (API này không bắt buộc căn cứ; chỉ hộp thoại Tạm đình chỉ mới bắt buộc); Vụ việc thứ hai ở "Tạm đình chỉ" với số QĐ "172/QĐ-TĐC", `canCuTamDinhChi` là null (ô căn cứ để trống).
- Ba thân thiếu số QĐ, thiếu ngày QĐ, không có lý do: bị từ chối, nêu ô thiếu; ba Vụ việc vẫn ở Đang xác minh (đúng như bản chụp đối chứng).
- Năm kết quả giống nhau ở lần chạy trước và sau triển khai.
- Sau triển khai: mỗi Vụ việc trong hai Vụ việc đã tạm đình chỉ có đúng một bản ghi sổ "Đang hiệu lực" mang cờ "Thiếu thông tin"; bản ghi của thân không có căn cứ để trống ô căn cứ.

**Lỗi mà kịch bản này bắt.** Dịch vụ mới đem quy tắc bắt buộc căn cứ của hộp thoại áp cho API cũ, làm ứng dụng đang gọi với thân không có căn cứ bị từ chối.

**Ghi chú.** Lời kịch bản đã sửa theo quyết định F5 (API này không bắt buộc căn cứ). Kết quả đường cơ sở ghi ở UAT-COVERAGE là của lời cũ, vốn đòi từ chối thân thiếu căn cứ; lượt ấy đã đo đúng điều lời mới nêu (thân thiếu căn cứ thành công), cần chạy lại để ghi nhận.


### SDC-11-05 — Từ Tạm đình chỉ, `PATCH /incidents/:id/status` sang "Phục hồi nguồn tin" với thân cũ vẫn thành công; đường ra ngoài ba đích bị từ chối

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R03 | STATE | P1 / S2 | cb1 | api | PATCH /incidents/:id/status | QR-05 | regression: true — PATCH /incidents/:id/status → Phục hồi nguồn tin; → trạng thái ngoài bảng chuyển |

**Điều kiện đầu.** Kịch bản hồi quy: chạy lần một trên hệ thống trước khi triển khai để lấy bản chụp đối chứng (phải đạt ngay trên hệ thống đó), chạy lần hai sau khi triển khai trên cùng dữ liệu. Ba Vụ việc đang Tạm đình chỉ của T1, vào TĐC từ Đang xác minh (qua API ở SDC-11-04 hoặc tương đương).

**Dữ liệu.** Thân cũ đủ: số QĐ phục hồi "06/QĐ-PH", ngày 10/12/2026. Thân thiếu: không có số và ngày QĐ. Đích không hợp lệ: Đã giải quyết.

**Các bước.**

1. Gọi `PATCH /incidents/:id/status` đích Phục hồi nguồn tin với thân thiếu cho Vụ việc thứ nhất.
2. Gọi với thân đủ cho Vụ việc thứ nhất.
3. Gọi đích Đã giải quyết cho Vụ việc thứ hai.
4. Mở lịch sử trạng thái của Vụ việc thứ nhất.

**Kết quả mong đợi.**

- Thân thiếu số và ngày QĐ: bị từ chối, Vụ việc vẫn Tạm đình chỉ.
- Thân đủ: lệnh thành công; lịch sử trạng thái có dòng Tạm đình chỉ → Phục hồi nguồn tin.
- Đích Đã giải quyết từ Tạm đình chỉ: bị từ chối; Vụ việc thứ hai vẫn Tạm đình chỉ.
- Ba kết quả trên giống nhau ở lần chạy trước và sau triển khai (trạng thái cuối cùng sau dòng Phục hồi nguồn tin được kiểm riêng ở SDC-11-06).

**Lỗi mà kịch bản này bắt.** Sau triển khai, API cũ sang Phục hồi nguồn tin trả lỗi vì không tìm thấy bản ghi sổ.


### SDC-11-06 — Sau triển khai: API cũ sang Tạm đình chỉ tạo bản ghi sổ mang cờ "Thiếu thông tin"; API cũ sang Phục hồi nguồn tin đóng bản ghi và đưa Vụ việc về trạng thái trước

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R03 | E2E | P1 / S2 | cb1 | api | PATCH /incidents/:id/status; S-01 | QR-08, QR-06 | không |

**Điều kiện đầu.** Hệ thống đã triển khai. VV-PC-1 đang ở Đã phân công, thuộc T1, ĐTV cb1.

**Dữ liệu.** Thân cũ TĐC: số "171/QĐ-TĐC", ngày 09/12/2026, một lý do, căn cứ. Thân cũ phục hồi: số "07/QĐ-PH", ngày 10/12/2026.

**Các bước.**

1. Bằng phiên cb1, gọi `PATCH /incidents/:id/status` đích Tạm đình chỉ với thân cũ.
2. Đăng nhập cb1 trên giao diện, mở Sổ tạm đình chỉ, lọc theo hồ sơ gốc VV-PC-1; mở bản ghi.
3. Gọi `PATCH /incidents/:id/status` đích Phục hồi nguồn tin với thân cũ.
4. Mở VV-PC-1, lịch sử trạng thái và bản ghi sổ.

**Kết quả mong đợi.**

- Sau lệnh thứ nhất: sổ có đúng một bản ghi "Đang hiệu lực" của VV-PC-1, mang cờ "Thiếu thông tin", đơn vị lưu giữ T1 và cán bộ quản lý cb1 (lấy từ Vụ việc), số QĐ "171/QĐ-TĐC", trạng thái trước Đã phân công.
- Sau lệnh thứ hai: VV-PC-1 ở "Đã phân công"; lịch sử có hai dòng → Phục hồi nguồn tin → Đã phân công.
- Bản ghi ở "Đã phục hồi" với QĐ phục hồi "07/QĐ-PH"; căn cứ phục hồi để trống.

**Lỗi mà kịch bản này bắt.** Ứng dụng khác còn gọi API cũ làm sổ lệch với hồ sơ.


### SDC-11-07 — Hành động pháp lý Vụ án không thuộc nhóm TĐC/ĐC/phục hồi: trình, duyệt, thực thi, từ chối không đổi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R04 | E2E | P1 / S2 | cb1 | web | POST /cases/:id/actions → submit → review → execute; M-02 | QR-01, QR-16, QR-08 | regression: true — POST /cases/:id/actions và các bước submit, review, execute của một hành động ngoài nhóm SUSPEND_*, DISCONTINUE_* (kể cả DISCONTINUE_SUSPENDED), RESTORE_* (kể cả RESTORE_DISCONTINUED), REVIEW_EXPIRY |

**Điều kiện đầu.** Kịch bản hồi quy: chạy lần một trên hệ thống trước khi triển khai để lấy bản chụp đối chứng (phải đạt ngay trên hệ thống đó), chạy lần hai sau khi triển khai trên cùng dữ liệu. Hai Vụ án đang điều tra của T1 (ĐTV cb1; tt1 duyệt). Chọn một hành động pháp lý có trong danh mục hành động của Vụ án mà không thuộc nhóm tạm đình chỉ, đình chỉ, phục hồi, hết thời hiệu; dùng cùng hành động ở hai lần chạy.

**Dữ liệu.** Vụ án 1: trình → duyệt → thực thi. Vụ án 2: trình → từ chối.

**Các bước.**

1. cb1 tạo và trình hành động đã chọn cho Vụ án 1; tt1 duyệt và thực thi.
2. cb1 tạo và trình cho Vụ án 2; tt1 từ chối với lý do.
3. Ghi lại: các ô form hành động, trạng thái hành động qua từng bước, trạng thái và giai đoạn của Vụ án, dòng quyết định và lịch sử sinh ra.
4. Sau triển khai: mở hai sổ, lọc theo hai Vụ án.

**Kết quả mong đợi.**

- Form của hành động này không có nhóm ô của sổ.
- Trạng thái hành động, trạng thái Vụ án, quyết định và lịch sử sinh ra giống bản chụp đối chứng ở từng bước.
- Hành động bị từ chối không đổi gì trên Vụ án 2.
- Hai sổ không có bản ghi nào của hai Vụ án.

**Lỗi mà kịch bản này bắt.** Điểm nối với sổ được gắn vào mọi hành động nên hành động khác cũng sinh bản ghi hoặc bị chặn.


### SDC-11-08 — Thẻ "Tạm đình chỉ" ở danh sách Vụ việc và thẻ "Tạm đình chỉ", "Đình chỉ" ở danh sách Vụ án không đổi số

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R05 | METAMORPHIC | P1 / S2 | qt | web | thẻ thống kê danh sách Vụ việc, danh sách Vụ án | QR-06, QR-07 | regression: true — thẻ thống kê của danh sách Vụ việc (nhóm tạm đình chỉ) và danh sách Vụ án (Tạm đình chỉ, Đình chỉ) |

**Điều kiện đầu.** Kịch bản hồi quy: chạy lần một trên hệ thống trước khi triển khai để lấy bản chụp đối chứng (phải đạt ngay trên hệ thống đó), chạy lần hai sau khi triển khai trên cùng dữ liệu. Một bản sao dữ liệu production.

**Dữ liệu.** Ba thẻ: "Tạm đình chỉ" (Vụ việc); "Tạm đình chỉ", "Đình chỉ" (Vụ án). Số đo 11/12/2026 trên production: 504, 29, 0.

**Các bước.**

1. Trước triển khai: đăng nhập qt, đọc số trên ba thẻ; bấm từng thẻ, đọc dòng tổng.
2. Triển khai, nạp dữ liệu cũ ở chế độ ghi thật.
3. Đọc lại ba thẻ và dòng tổng khi bấm.
4. Đăng nhập một tài khoản tổ (tt1), đọc ba thẻ trước và sau.

**Kết quả mong đợi.**

- Ở cả hai lần, số trên mỗi thẻ bằng dòng tổng khi bấm thẻ.
- Số trên ba thẻ sau triển khai bằng trước triển khai, với qt và với tt1.
- Trên bản sao production tại ngày đo: thẻ Vụ việc 504, thẻ Vụ án 29 và 0.

**Lỗi mà kịch bản này bắt.** Bản ghi sổ nạp thêm làm đổi cách đếm của danh sách hồ sơ.


### SDC-11-09 — Tab "Vụ việc TĐC" và "Vụ án TĐC" trong form Vụ án vẫn mở và hiện dữ liệu

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R06 | GREEN | P1 / S2 | cb1 | web | form Vụ án, tab Vụ việc TĐC và Vụ án TĐC | QR-06, QR-17 | regression: true — form Vụ án: tab "Vụ việc TĐC", "Vụ án TĐC" |

**Điều kiện đầu.** Kịch bản hồi quy: chạy lần một trên hệ thống trước khi triển khai để lấy bản chụp đối chứng (phải đạt ngay trên hệ thống đó), chạy lần hai sau khi triển khai trên cùng dữ liệu. Một Vụ án đang TĐC có sẵn số QĐ, ngày TĐC, lý do, số lần TĐC ở các ô cũ (trên production có 9 Vụ án có trường TĐC).

**Dữ liệu.** Vụ án đó; chép giá trị các ô của hai tab.

**Các bước.**

1. Đăng nhập cb1, mở form Vụ án, bấm tab "Vụ việc TĐC" rồi tab "Vụ án TĐC".
2. Chép giá trị từng ô.
3. Sau triển khai: mở lại hai tab, so với bản chép.

**Kết quả mong đợi.**

- Hai tab mở được, không lỗi, ở cả hai lần.
- Mọi ô có giá trị ở lần một vẫn hiện đúng giá trị đó ở lần hai.

**Lỗi mà kịch bản này bắt.** Tab cũ bị gỡ cùng các thành phần mồ côi nên dữ liệu TĐC cũ không còn chỗ xem.


### SDC-11-10 — Sau triển khai: các ô do sổ ghi trong hai tab TĐC của form Vụ án thành chỉ đọc kèm liên kết tới sổ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R06 | RED | P1 / S2 | cb1 | web | M-02 | QR-17, QR-14, QR-27 | không |

**Điều kiện đầu.** Hệ thống đã triển khai. VA-2BC đang TĐC với R-VA-2BC. cb1 có quyền xem sổ; một ĐTV khác sửa được Vụ án nhưng không có quyền xem sổ.

**Dữ liệu.** Số QĐ TĐC thử sửa: "999/QĐ".

**Các bước.**

1. Đăng nhập cb1, mở form VA-2BC ở chế độ sửa, tab "Vụ án TĐC".
2. Thử sửa số QĐ, ngày TĐC, lý do, số lần TĐC, ngày hết thời hiệu.
3. Bấm liên kết tới sổ.
4. Đăng nhập ĐTV không có quyền xem sổ, mở cùng tab.

**Kết quả mong đợi.**

- Các ô do sổ ghi (số, ngày QĐ, lý do, số lần, phục hồi, thời hiệu, rà soát) bị khoá, không gõ được.
- Có liên kết tới bản ghi sổ; bấm mở đúng R-VA-2BC.
- ĐTV không có quyền xem sổ vẫn thấy giá trị các ô (chỉ đọc) nhưng không thấy liên kết.
- Lưu form Vụ án với các ô khác thay đổi không làm đổi các ô TĐC.

**Lỗi mà kịch bản này bắt.** Tab cũ vẫn sửa tự do làm cột TĐC của Vụ án lệch với sổ.


### SDC-11-11 — Hồ sơ tạm đình chỉ vẫn dừng đồng hồ quy trình; phục hồi thì hạn bước dời đúng thời gian dừng

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R07 | BOUNDARY | P1 / S2 | cb1 | api | quy trình xử lý của Vụ việc; PATCH /incidents/:id/status | QR-34, QR-06 | regression: true — đồng hồ quy trình xử lý (dừng khi TĐC, dời hạn khi mở lại) qua PATCH /incidents/:id/status |

**Điều kiện đầu.** Kịch bản hồi quy: chạy lần một trên hệ thống trước khi triển khai để lấy bản chụp đối chứng (phải đạt ngay trên hệ thống đó), chạy lần hai sau khi triển khai trên cùng dữ liệu. Công tắc quy trình xử lý bật. Một Vụ việc Đang xác minh của T1 đang ở một bước quy trình có hạn bước 20/12/2026. Đồng hồ giả.

**Dữ liệu.** TĐC ngày 01/12/2026 (QĐ ngày 01/12/2026); phục hồi ngày 11/12/2026 (QĐ ngày 11/12/2026): dừng 10 ngày.

**Các bước.**

1. Đặt đồng hồ 01/12/2026, chuyển Vụ việc sang Tạm đình chỉ bằng `PATCH /incidents/:id/status`.
2. Đặt đồng hồ 05/12/2026, mở màn quy trình của Vụ việc: đọc trạng thái đồng hồ và hạn bước.
3. Đặt đồng hồ 11/12/2026, chuyển sang Phục hồi nguồn tin bằng cùng API.
4. Đọc hạn bước.

**Kết quả mong đợi.**

- Trong lúc TĐC, đồng hồ quy trình ở trạng thái dừng; bước không bị tính quá hạn.
- Sau phục hồi, hạn bước là 30/12/2026 (dời đúng 10 ngày đã dừng).
- Kết quả giống nhau trước và sau triển khai; sau triển khai, phục hồi từ hộp thoại của sổ cũng cho hạn bước 30/12/2026.

**Lỗi mà kịch bản này bắt.** Phục hồi qua sổ không báo cho quy trình nên đồng hồ dừng mãi hoặc hạn bước không dời.


### SDC-11-12 — Bộ nhắc hạn không nhắc hồ sơ đang tạm đình chỉ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R08 | RED | P1 / S2 | cb1 | api | bộ nhắc hạn hằng ngày; chuông thông báo | QR-16 | regression: true — bộ nhắc hạn hằng ngày (scheduler) và chuông nhắc hạn |

**Điều kiện đầu.** Kịch bản hồi quy: chạy lần một trên hệ thống trước khi triển khai để lấy bản chụp đối chứng (phải đạt ngay trên hệ thống đó), chạy lần hai sau khi triển khai trên cùng dữ liệu. Hai Vụ việc của T1, ĐTV cb1, cùng hạn giải quyết 12/12/2026: M đang Đang xác minh; N đang Tạm đình chỉ. Ghi lại số chuông nhắc hạn của cb1.

**Dữ liệu.** Đồng hồ giả tới thời điểm bộ nhắc hạn chạy cho hạn 12/12/2026.

**Các bước.**

1. Chạy bộ nhắc hạn.
2. Đăng nhập cb1, đọc chuông nhắc hạn.

**Kết quả mong đợi.**

- cb1 nhận nhắc hạn cho M.
- cb1 không nhận nhắc hạn nào cho N (hồ sơ đang tạm đình chỉ).
- Kết quả giống nhau trước và sau triển khai.

**Lỗi mà kịch bản này bắt.** Sửa bộ nhắc hạn để thôi coi TĐC là đã kết thúc lại làm nó bắt đầu nhắc hạn hồ sơ đang TĐC.


### SDC-11-13 — Hồ sơ tạm đình chỉ không bị tính là đã kết thúc ở các màn đếm hồ sơ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R08 | METAMORPHIC | P1 / S2 | qt | web | danh sách Vụ việc, danh sách Vụ án (thẻ thống kê), bảng điều khiển trang chủ, /kpi | QR-06, QR-07 | regression: true — thẻ thống kê của danh sách Vụ việc, Vụ án, bảng điều khiển trang chủ và bảng chỉ tiêu /kpi |

**Điều kiện đầu.** Kịch bản hồi quy: chạy lần một trên hệ thống trước khi triển khai để lấy bản chụp đối chứng (phải đạt ngay trên hệ thống đó), chạy lần hai sau khi triển khai trên cùng dữ liệu. Một bản sao dữ liệu. Chọn một Vụ việc Đang xác minh (gọi là W).

**Dữ liệu.** Các thẻ và chỉ tiêu đếm hồ sơ đã kết thúc / đã giải quyết ở ba nơi nêu ở cột Màn.

**Các bước.**

1. Chép mọi con số của các thẻ thống kê ở danh sách Vụ việc, Vụ án, của bảng điều khiển trang chủ và của `/kpi`.
2. Tạm đình chỉ W.
3. Chép lại mọi con số.
4. Làm cả ba bước trước và sau triển khai.

**Kết quả mong đợi.**

- Sau khi W sang Tạm đình chỉ: thẻ "Tạm đình chỉ" của danh sách Vụ việc tăng 1.
- Với từng thẻ và từng chỉ tiêu, mức thay đổi do việc tạm đình chỉ W gây ra sau triển khai bằng đúng mức thay đổi đo được trước triển khai; không con số nào đếm hồ sơ đã kết thúc tăng thêm so với lần đo trước triển khai.

**Lỗi mà kịch bản này bắt.** Một màn đếm coi TĐC là đã giải quyết làm đẹp giả tỷ lệ giải quyết.

**Ghi chú.** Lượt đường cơ sở 11/12/2026 đo thẻ thống kê và `/kpi`, chưa đo bảng điều khiển trang chủ; phải chụp bổ sung trước khi triển khai.


### SDC-11-14 — Chuyển Vụ việc → Vụ án, Đơn thư → Vụ án, Đơn thư → Vụ việc không đổi; gửi trùng không tạo hai hồ sơ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R09 | E2E | P1 / S2 | cb1 | web | POST /incidents/:id/prosecute; màn Đơn thư (chuyển Vụ án, chuyển Vụ việc) | QR-03, QR-01, QR-13, QR-14 | regression: true — POST /incidents/:id/prosecute; chuyển Đơn thư → Vụ án; chuyển Đơn thư → Vụ việc |

**Điều kiện đầu.** Kịch bản hồi quy: chạy lần một trên hệ thống trước khi triển khai để lấy bản chụp đối chứng (phải đạt ngay trên hệ thống đó), chạy lần hai sau khi triển khai trên cùng dữ liệu. Một Vụ việc đủ điều kiện khởi tố và hai Đơn thư đủ điều kiện chuyển, của T1; giống nhau ở hai lần chạy. Ghi lại tổng số Vụ án và Vụ việc.

**Dữ liệu.** Một `requestKey` cố định cho lệnh khởi tố.

**Các bước.**

1. Bằng phiên cb1, gọi `POST /incidents/:id/prosecute` hai lần với cùng `requestKey`.
2. Trên giao diện Đơn thư: chuyển Đơn thư thứ nhất thành Vụ án, Đơn thư thứ hai thành Vụ việc.
3. Đếm tổng số Vụ án, Vụ việc; mở ba hồ sơ mới và ba hồ sơ nguồn.
4. Sau triển khai: mở hai sổ, lọc theo ba hồ sơ mới.

**Kết quả mong đợi.**

- Hai lần gọi cùng `requestKey` chỉ tạo một Vụ án; Vụ việc nguồn liên kết với đúng Vụ án đó.
- Tổng số Vụ án tăng 2, tổng số Vụ việc tăng 1.
- Dữ liệu chuyển sang hồ sơ mới và trạng thái hồ sơ nguồn giống bản chụp đối chứng.
- Hai sổ không có bản ghi nào của ba hồ sơ mới.

**Lỗi mà kịch bản này bắt.** Cột phân loại tội phạm mới trên Vụ việc làm hỏng bước chép dữ liệu sang Vụ án.


### SDC-11-15 — Nhập Excel phường/xã phụ trách của Tổ không đổi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R10 | E2E | P1 / S2 | qt | web | màn Tổ: nhập Excel phường/xã phụ trách | QR-01, QR-05, QR-03 | regression: true — nhập Excel phường/xã phụ trách (xem trước → xác nhận) ở màn quản lý Tổ |

**Điều kiện đầu.** Kịch bản hồi quy: chạy lần một trên hệ thống trước khi triển khai để lấy bản chụp đối chứng (phải đạt ngay trên hệ thống đó), chạy lần hai sau khi triển khai trên cùng dữ liệu. Tệp mẫu của chức năng này (tải từ chính màn đó), điền 3 dòng hợp lệ và 1 dòng sai theo chính quy tắc của tệp mẫu đó (ví dụ một tên không có trong danh mục); một tệp 3 dòng hợp lệ.

**Dữ liệu.** Tệp có lỗi; tệp sạch.

**Các bước.**

1. Đăng nhập qt, mở chức năng nhập phường/xã phụ trách, tải tệp mẫu.
2. Nhập tệp có lỗi, xem trước.
3. Nhập tệp sạch, xem trước, xác nhận.
4. Gửi lại lệnh xác nhận với cùng mã xem trước.
5. Mở danh sách phường/xã phụ trách của tổ.

**Kết quả mong đợi.**

- Tệp mẫu tải được.
- Tệp có lỗi: xem trước báo lỗi theo dòng, không ghi gì.
- Tệp sạch: xác nhận ghi 3 dòng, có thông báo kết quả.
- Gửi lại cùng mã xem trước bị từ chối (mã dùng một lần); không ghi trùng.
- Bốn kết quả giống nhau trước và sau triển khai.

**Lỗi mà kịch bản này bắt.** Bộ lọc tệp độc hại và bộ đọc Excel dùng chung bị sửa cho sổ làm hỏng bộ nhập cũ.


### SDC-11-16 — Phạm vi dữ liệu Đơn thư, Vụ việc, Vụ án, Hồ sơ phân công của mọi tài khoản không đổi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R11 | METAMORPHIC | P1 / S2 | qt | web | danh sách Đơn thư, Vụ việc, Vụ án, Hồ sơ phân công | QR-06, QR-07, QR-27 | regression: true — phạm vi dữ liệu ở bốn danh sách: Đơn thư, Vụ việc, Vụ án, Hồ sơ phân công |

**Điều kiện đầu.** Kịch bản hồi quy: chạy lần một trên hệ thống trước khi triển khai để lấy bản chụp đối chứng (phải đạt ngay trên hệ thống đó), chạy lần hai sau khi triển khai trên cùng dữ liệu. Tám tài khoản của bộ mẫu trên cùng dữ liệu. Sau triển khai, quản trị đã gán ba mẫu quyền của sổ cho T1, T2 như bộ mẫu.

**Dữ liệu.** 8 tài khoản × 4 danh sách = 32 con số; cùng 4 địa chỉ hồ sơ của tổ khác cho mỗi tài khoản tổ.

**Các bước.**

1. Trước triển khai: với từng tài khoản, mở bốn danh sách không lọc, chép dòng tổng; mở thẳng địa chỉ một hồ sơ của tổ khác ở mỗi loại, chép kết quả (thấy / bị từ chối).
2. Sau triển khai và sau khi gán mẫu quyền của sổ: lặp lại y hệt.
3. So 32 con số và các kết quả mở thẳng.

**Kết quả mong đợi.**

- 32 dòng tổng sau triển khai bằng trước triển khai.
- Mọi kết quả mở thẳng (thấy / bị từ chối) giống trước.
- Tài khoản kq (không có quyền của sổ) vẫn thấy Vụ việc của tổ mình như trước.

**Lỗi mà kịch bản này bắt.** Thêm hai tài nguyên vào bộ máy quyền làm đổi phạm vi của các tài nguyên cũ.


### SDC-11-17 — Phân công ĐTV (đơn và hàng loạt) cho Vụ việc không ở Tạm đình chỉ: Vụ việc sang Đang xác minh, giống trước triển khai

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R12 | STATE | P1 / S2 | cb1 | api | PATCH /incidents/:id/assign; POST /incidents/bulk-assign; màn Vụ việc | QR-08, QR-01 | regression: true — PATCH /incidents/:id/assign (phân công đơn) và POST /incidents/bulk-assign (phân công hàng loạt) |

**Điều kiện đầu.** Kịch bản hồi quy: chạy lần một trên hệ thống trước khi triển khai để lấy bản chụp đối chứng (phải đạt ngay trên hệ thống đó), chạy lần hai sau khi triển khai trên cùng dữ liệu. Ba Vụ việc mới tiếp nhận của T1, chưa có ĐTV (gọi là P1, P2, P3), giống hệt nhau ở hai lần chạy. Người phân công: tt1.

**Dữ liệu.** Phân công đơn: P1 cho cb1. Phân công hàng loạt một lô: P2 và P3 cho cb1.

**Các bước.**

1. Bằng phiên tt1, gọi `PATCH /incidents/:id/assign` phân công P1 cho cb1.
2. Gọi `POST /incidents/bulk-assign` phân công lô P2, P3 cho cb1.
3. Với từng Vụ việc ghi: kết quả lệnh, ĐTV, trạng thái sau, dòng lịch sử trạng thái mới.
4. Sau triển khai: mở Sổ tạm đình chỉ, lọc theo ba Vụ việc.

**Kết quả mong đợi.**

- Cả hai lệnh thành công; P1, P2, P3 có ĐTV là cb1.
- Ba Vụ việc ở "Đang xác minh".
- Kết quả lệnh, ĐTV, trạng thái sau và dòng lịch sử trạng thái của từng Vụ việc giống bản chụp đối chứng.
- Sau triển khai, không Vụ việc nào trong ba Vụ việc có bản ghi sổ.

**Lỗi mà kịch bản này bắt.** Sửa đường phân công để giữ Tạm đình chỉ làm hỏng luôn việc đưa Vụ việc thường sang Đang xác minh khi được phân công.


### SDC-11-18 — Sau triển khai: phân công ĐTV (đơn và hàng loạt) cho Vụ việc đang Tạm đình chỉ chỉ đổi ĐTV; Vụ việc vẫn Tạm đình chỉ, bản ghi sổ vẫn hiệu lực, lịch sử không có dòng mới

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R12 | STATE | P1 / S2 | cb1 | api | L1; PATCH /incidents/:id/assign; POST /incidents/bulk-assign; S-01 | QR-08, QR-06 | regression: true — PATCH /incidents/:id/assign và POST /incidents/bulk-assign với Vụ việc đang Tạm đình chỉ (thay đổi có chủ đích ghi ở mục 14: trước triển khai Vụ việc bị đưa sang Đang xác minh, nên nửa này chỉ chạy sau triển khai) |

**Điều kiện đầu.** Hệ thống đã triển khai. VV-DO-1 đang Tạm đình chỉ với R-DO-1 đang hiệu lực, ĐTV cb1. VV-DO-2 đang Tạm đình chỉ với R-DO-2 đang hiệu lực, ĐTV cb1. Một Vụ việc mới tiếp nhận của T1 chưa có ĐTV (gọi là P4). ht là thành viên T1. Chép số dòng lịch sử trạng thái của VV-DO-1, VV-DO-2, số trên thẻ "Đang hiệu lực" của sổ và thẻ "Tạm đình chỉ" của danh sách Vụ việc.

**Dữ liệu.** Phân công đơn: VV-DO-1 cho ht. Phân công hàng loạt một lô: VV-DO-2 và P4 cho ht.

**Các bước.**

1. Bằng phiên tt1, gọi `PATCH /incidents/:id/assign` phân công VV-DO-1 cho ht.
2. Gọi `POST /incidents/bulk-assign` với lô VV-DO-2 và P4 cho ht.
3. Mở VV-DO-1, VV-DO-2, P4: đọc ĐTV, trạng thái, lịch sử trạng thái.
4. Mở R-DO-1, R-DO-2; đọc thẻ "Đang hiệu lực" của sổ và thẻ "Tạm đình chỉ" của danh sách Vụ việc.

**Kết quả mong đợi.**

- Cả hai lệnh thành công.
- VV-DO-1 và VV-DO-2: ĐTV là ht; trạng thái vẫn "Tạm đình chỉ"; số dòng lịch sử trạng thái đúng bằng số đã chép (không có dòng mới).
- P4 (không ở Tạm đình chỉ, cùng lô): ĐTV là ht, trạng thái "Đang xác minh".
- R-DO-1 và R-DO-2 vẫn "Đang hiệu lực" với trạng thái trước và quyết định không đổi.
- Thẻ "Đang hiệu lực" của sổ và thẻ "Tạm đình chỉ" của danh sách Vụ việc không đổi số.

**Lỗi mà kịch bản này bắt.** Phân công lại điều tra viên âm thầm kéo Vụ việc ra khỏi Tạm đình chỉ mà không có quyết định phục hồi, để lại bản ghi sổ lệch với hồ sơ.


### SDC-11-19 — Sau triển khai: các ô TĐC, phục hồi, thời hiệu trong form Vụ việc vẫn hiện dữ liệu, thành chỉ đọc kèm liên kết tới sổ; ô khác lưu được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R06 | RED | P1 / S2 | cb1 | web | M-01 | QR-17, QR-14, QR-27, QR-06 | không |

**Điều kiện đầu.** Hệ thống đã triển khai. VV-DO-1 đang TĐC với R-DO-1 (số QĐ, ngày QĐ, lý do, căn cứ đã có; ngày hết thời hiệu 14/02/2027). kq sửa được Vụ việc của T10 nhưng không có quyền xem sổ; T10 có một Vụ việc đang TĐC kèm bản ghi sổ.

**Dữ liệu.** Giá trị thử gõ: số QĐ TĐC "999/QĐ". Ghi chú mới "bổ sung biên bản".

**Các bước.**

1. Đăng nhập cb1, mở form VV-DO-1 ở chế độ sửa; đọc các ô TĐC, phục hồi, thời hiệu, rà soát.
2. Thử gõ vào ô số QĐ TĐC, ngày QĐ, lý do, căn cứ, ngày hết thời hiệu.
3. Đổi Ghi chú, lưu; mở lại form.
4. Bấm liên kết tới sổ.
5. Đăng nhập kq, mở form Vụ việc đang TĐC của T10.

**Kết quả mong đợi.**

- Các ô TĐC, phục hồi, thời hiệu, rà soát hiện đúng giá trị đang có, bằng giá trị trên R-DO-1.
- Các ô đó bị khoá, không gõ được.
- Ghi chú mới lưu được; các ô do sổ ghi không đổi sau khi lưu.
- Liên kết mở đúng R-DO-1.
- kq thấy giá trị các ô (chỉ đọc) nhưng không thấy liên kết tới sổ.

**Lỗi mà kịch bản này bắt.** Form Vụ việc vẫn cho sửa tự do số quyết định tạm đình chỉ, làm cột của Vụ việc lệch với sổ.

