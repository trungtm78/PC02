# UAT — Phục hồi và hết thời hiệu (04-phuc-hoi-het-thoi-hieu)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g04.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo SDC-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| SDC-04-01 | AC-32 | Phục hồi bản ghi gắn Vụ việc: Vụ việc về Đang xác minh, lịch sử có hai dòng cách nhau 1 mili giây, bản ghi "Đã phục hồi" |
| SDC-04-02 | AC-32 | Phục hồi Vụ việc có trạng thái trước là Đã phân công |
| SDC-04-03 | AC-33 | Trạng thái trước là Quá hạn hoặc Phục hồi nguồn tin: về Đã phân công khi có ĐTV, Đang xác minh khi không |
| SDC-04-04 | AC-34 | Sau phục hồi, hạn giải quyết của Vụ việc = ngày QĐ phục hồi + 30 ngày theo quy tắc hạn `THOI_HAN_PHUC_HOI`, và các ô phục hồi được ghi |
| SDC-04-05 | AC-34, AC-55 | Hạn sau phục hồi không phải cài đặt của sổ: S-12 không có ô đó, và Vụ việc do quy trình xử lý giữ hạn thì sổ không ghi hạn |
| SDC-04-06 | AC-37 | Hộp thoại Phục hồi chặn dữ liệu thiếu và ngày vô lý ngay cạnh ô |
| SDC-04-07 | AC-37 | Hai người cùng phục hồi một bản ghi: một người thành công, người kia được báo bản ghi đã thay đổi |
| SDC-04-08 | AC-38 | Bản ghi không rõ trạng thái trước: hộp thoại bắt chọn; Vụ án không hỏi |
| SDC-04-09 | AC-35 | Phục hồi bản ghi gắn Vụ án đã nhận quản trị: mở hành động pháp lý, bản ghi vẫn hiệu lực kèm nhãn chờ duyệt |
| SDC-04-10 | AC-35 | Hành động phục hồi được thực thi: Vụ án về Đang điều tra giai đoạn phục hồi, bản ghi "Đã phục hồi" |
| SDC-04-11 | AC-36 | Phục hồi từ Đình chỉ: Vụ án về Đang điều tra giai đoạn phục hồi, bản ghi Sổ ĐC "Đã phục hồi" |
| SDC-04-12 | AC-39 | Phục hồi bản ghi Vụ việc chưa gắn hồ sơ bằng "Tạo hồ sơ mới" |
| SDC-04-13 | AC-39, AC-114 | Phục hồi bản ghi Vụ án chưa gắn bằng "Tạo hồ sơ mới" khi Vụ án mới thuộc diện nhận quản trị: Vụ án tạo ở TĐC, phục hồi chờ duyệt |
| SDC-04-14 | AC-39 | Người thiếu quyền tạo hồ sơ không thấy "Tạo hồ sơ mới"; "Gắn hồ sơ có sẵn" đi qua bước gắn rồi phục hồi |
| SDC-04-15 | AC-40 | Bản ghi "Đã phục hồi" chỉ còn sửa được Ghi chú và không còn nút Phục hồi, Rà soát |
| SDC-04-16 | AC-41 | Nút "Ghi nhận hết thời hiệu" chỉ hiện khi đã hết thời hiệu; gọi thẳng với bản ghi còn thời hiệu bị từ chối |
| SDC-04-17 | AC-41 | Bản ghi chưa tính được thời hiệu: ghi nhận hết thời hiệu được nhưng bắt buộc lý do |
| SDC-04-18 | AC-42 | Ghi nhận hết thời hiệu Vụ việc: Vụ việc sang đúng trạng thái đã chọn, bản ghi đóng "Hết thời hiệu" |
| SDC-04-19 | AC-43, AC-35 | Ghi nhận hết thời hiệu Vụ án đã nhận quản trị: `REVIEW_EXPIRY` giữ bản ghi hiệu lực kèm nhãn, `DISCONTINUE_EXPIRED` mới đóng bản ghi TĐC và mở bản ghi Sổ ĐC nối qua lại |
| SDC-04-20 | AC-90 | Ghi nhận hết thời hiệu bản ghi chưa gắn hồ sơ: ghi nhận tại sổ, không hồ sơ nào bị đổi |
| SDC-04-21 | AC-91 | Bản ghi đã hết thời hiệu không phục hồi được ở cả hai sổ |
| SDC-04-22 | AC-91, AC-47 | Sau khi người có quyền sửa thời hiệu kèm lý do, bản ghi phục hồi được |
| SDC-04-23 | AC-102, AC-119 | Huỷ phục hồi một Vụ việc trong 7 ngày: Vụ việc về Tạm đình chỉ, bản ghi về "Đang hiệu lực" |
| SDC-04-24 | AC-102 | Không huỷ phục hồi được sau 7 ngày, khi Vụ việc đã đổi trạng thái tiếp, hoặc với Vụ án đã nhận quản trị |
| SDC-04-25 | AC-102 | Huỷ ghi nhận hết thời hiệu trong 7 ngày đưa bản ghi và Vụ việc về như trước |
| SDC-04-26 | AC-101 | Đường cũ: Vụ việc đang TĐC chưa có bản ghi được chuyển "Phục hồi nguồn tin" thì sổ tự có bản ghi đã phục hồi |
| SDC-04-27 | AC-119, AC-102 | Phục hồi rồi Huỷ phục hồi: lịch sử trạng thái không còn hai dòng của lần phục hồi và các báo cáo đếm như chưa từng phục hồi |

### SDC-04-01 — Phục hồi bản ghi gắn Vụ việc: Vụ việc về Đang xác minh, lịch sử có hai dòng cách nhau 1 mili giây, bản ghi "Đã phục hồi"

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-32 | E2E | P1 / S2 | cb1 | web | L5; S-06 | QR-01, QR-04, QR-08, QR-14, QR-21 | không |

**Điều kiện đầu.** R-DO-1 đang hiệu lực, còn thời hiệu, gắn VV-DO-1 (trạng thái trước Đang xác minh). Ghi lại số trên thẻ "Đang hiệu lực" và "Đã phục hồi".

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ phục hồi "12/QĐ-PH", ngày 10/12/2026, căn cứ "đã bắt được đối tượng", kết quả phục hồi: một giá trị trong danh mục.

**Các bước.**

1. Đăng nhập cb1, mở R-DO-1, bấm "Phục hồi".
2. Đọc câu đầu hộp thoại.
3. Nhập dữ liệu, bấm xác nhận.
4. Đọc thông báo, bấm liên kết mở hồ sơ gốc.
5. Mở lịch sử trạng thái của VV-DO-1.
6. Quay lại Sổ, đọc hai thẻ thống kê.

**Kết quả mong đợi.**

- Hộp thoại ghi "Hồ sơ <mã VV-DO-1> sẽ trở về trạng thái Đang xác minh" trước khi xác nhận.
- Thông báo "Đã phục hồi, hồ sơ … trở về trạng thái Đang xác minh" kèm liên kết mở đúng VV-DO-1.
- VV-DO-1 ở "Đang xác minh".
- Lịch sử trạng thái có hai dòng mới cách nhau đúng 1 mili giây, mốc Phục hồi ghi trước: Tạm đình chỉ → Phục hồi nguồn tin, rồi (sau 1 mili giây) Phục hồi nguồn tin → Đang xác minh; sắp theo thời gian luôn ra đúng thứ tự đó.
- R-DO-1 ở "Đã phục hồi", vẫn mở được, nay chỉ đọc.
- Thẻ "Đang hiệu lực" giảm 1, thẻ "Đã phục hồi" tăng 1; R-DO-1 không còn trong danh sách mặc định.

**Lỗi mà kịch bản này bắt.** Vụ việc dừng ở "Phục hồi nguồn tin" như trước đây, không đi tiếp về trạng thái trước; hoặc hai dòng lịch sử mang cùng một thời điểm nên có lúc sắp ngược, báo cáo đọc sai trạng thái cuối.


### SDC-04-02 — Phục hồi Vụ việc có trạng thái trước là Đã phân công

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-32 | STATE | P1 / S2 | cb1 | web | L5 | QR-08 | không |

**Điều kiện đầu.** R-DO-2 đang hiệu lực, gắn VV-DO-2 (trạng thái trước Đã phân công, ĐTV cb1).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ phục hồi "13/QĐ-PH", ngày 10/12/2026, căn cứ, kết quả.

**Các bước.**

1. Đăng nhập cb1, mở R-DO-2, bấm "Phục hồi", đọc câu đầu.
2. Nhập, xác nhận.
3. Mở VV-DO-2 và lịch sử trạng thái.

**Kết quả mong đợi.**

- Hộp thoại nêu sẽ trở về "Đã phân công".
- VV-DO-2 ở "Đã phân công", ĐTV vẫn là cb1.
- Lịch sử có hai dòng cách nhau 1 mili giây, mốc Phục hồi trước: → Phục hồi nguồn tin, rồi → Đã phân công.
- R-DO-2 ở "Đã phục hồi".

**Lỗi mà kịch bản này bắt.** Phục hồi luôn đưa về Đang xác minh, bỏ qua trạng thái trước đã lưu.


### SDC-04-03 — Trạng thái trước là Quá hạn hoặc Phục hồi nguồn tin: về Đã phân công khi có ĐTV, Đang xác minh khi không

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-33 | DECISION | P1 / S2 | cb1 | web | L5 | QR-21, QR-08 | không |

**Điều kiện đầu.** Bốn bản ghi đang hiệu lực, còn thời hiệu, của T1: (a) trạng thái trước Quá hạn, Vụ việc có ĐTV; (b) trạng thái trước Quá hạn, Vụ việc không có ĐTV; (c) trạng thái trước Phục hồi nguồn tin, có ĐTV; (d) trạng thái trước Phục hồi nguồn tin, không có ĐTV.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ phục hồi "14/QĐ-PH" tới "17/QĐ-PH", ngày 10/12/2026, căn cứ.

**Các bước.**

1. Đăng nhập tt1. Với từng bản ghi (a) đến (d): bấm "Phục hồi", đọc câu "sẽ trở về trạng thái …", nhập, xác nhận.
2. Mở từng Vụ việc, đọc trạng thái.

**Kết quả mong đợi.**

- (a) về "Đã phân công".
- (b) về "Đang xác minh".
- (c) về "Đã phân công".
- (d) về "Đang xác minh".
- Câu trong hộp thoại nêu đúng trạng thái đích của từng trường hợp trước khi xác nhận; không Vụ việc nào ở lại "Quá hạn" hay "Phục hồi nguồn tin".

**Lỗi mà kịch bản này bắt.** Vụ việc được đưa về "Quá hạn" ngay khi vừa phục hồi.


### SDC-04-04 — Sau phục hồi, hạn giải quyết của Vụ việc = ngày QĐ phục hồi + 30 ngày theo quy tắc hạn `THOI_HAN_PHUC_HOI`, và các ô phục hồi được ghi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-34 | BOUNDARY | P1 / S2 | cb1 | web | L5; M-01 | QR-34, QR-06, QR-30 | không |

**Điều kiện đầu.** Hai bản ghi đang hiệu lực còn thời hiệu của T1 gắn hai Vụ việc (gọi là X và Y); QĐ TĐC của cả hai trước 01/11/2026. Quy tắc hạn có phiên bản `THOI_HAN_PHUC_HOI` đang phát hành là 30 ngày. Hai Vụ việc không do quy trình xử lý giữ hạn.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** X: QĐ phục hồi "18/QĐ-PH" ngày 15/11/2026, kết quả phục hồi K1. Y: QĐ phục hồi "19/QĐ-PH" ngày 05/12/2026, kết quả K2.

**Các bước.**

1. Đăng nhập cb1, phục hồi X và Y với dữ liệu trên.
2. Mở form từng Vụ việc: đọc hạn giải quyết, số QĐ phục hồi, ngày phục hồi, kết quả phục hồi.
3. Mở Báo cáo TĐC vụ việc (`/reports/tdac`), tìm hai dòng.

**Kết quả mong đợi.**

- X: hạn giải quyết 15/12/2026 (15/11/2026 + 30 ngày).
- Y: hạn giải quyết 04/01/2027 (05/12/2026 + 30 ngày, qua năm), không phải 05/01/2027.
- Trên mỗi Vụ việc: số QĐ phục hồi, ngày phục hồi và kết quả phục hồi đúng như đã nhập ở hộp thoại.
- Báo cáo TĐC hiện cùng số và ngày QĐ phục hồi.

**Lỗi mà kịch bản này bắt.** Hạn tính bằng cộng một tháng lịch (05/12 thành 05/01) thay vì 30 ngày của quy tắc hạn, hoặc giữ nguyên hạn cũ đã quá nên Vụ việc vừa phục hồi lập tức báo quá hạn.


### SDC-04-05 — Hạn sau phục hồi không phải cài đặt của sổ: S-12 không có ô đó, và Vụ việc do quy trình xử lý giữ hạn thì sổ không ghi hạn

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-34, AC-55 | EDGE | P1 / S2 | qt | web | S-12; L5; quy trình xử lý của Vụ việc | QR-06, QR-34 | không |

**Điều kiện đầu.** Công tắc quy trình xử lý bật. Vụ việc Z của T1 do quy trình xử lý giữ hạn: đang ở một bước có hạn bước 20/12/2026, được tạm đình chỉ ngày 01/12/2026 (bản ghi sổ đang hiệu lực, còn thời hiệu). Vụ việc W của T1 không do quy trình xử lý giữ hạn, có một bản ghi đang hiệu lực còn thời hiệu. Chép hạn giải quyết đang ghi trên form của Z (gọi là H).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ phục hồi của Z: "20/QĐ-PH" ngày 10/12/2026. QĐ phục hồi của W: "29/QĐ-PH" ngày 10/12/2026.

**Các bước.**

1. Đăng nhập qt, vào Cài đặt hệ thống, khối Sổ TĐC/ĐC; tìm ô thời hạn sau phục hồi.
2. Đăng nhập cb1, phục hồi bản ghi của Z và bản ghi của W (ngày thao tác 11/12/2026).
3. Mở form Z: đọc hạn giải quyết; mở màn quy trình của Z: đọc hạn bước.
4. Mở form W: đọc hạn giải quyết.

**Kết quả mong đợi.**

- Khối cài đặt của sổ không có ô thời hạn sau phục hồi.
- W (không do quy trình giữ hạn): hạn giải quyết 09/01/2027 (10/12/2026 + 30 ngày theo quy tắc hạn `THOI_HAN_PHUC_HOI`).
- Z (quy trình xử lý giữ hạn): hạn giải quyết trên form vẫn là H, sổ không ghi 09/01/2027 vào đó.
- Hạn bước của Z là 30/12/2026 (quy trình dời đúng 10 ngày đã dừng, từ 01/12 tới 11/12/2026).

**Lỗi mà kịch bản này bắt.** Sổ ghi đè hạn giải quyết lên Vụ việc đang do quy trình xử lý giữ hạn, nên một hồ sơ có hai hạn mâu thuẫn nhau.


### SDC-04-06 — Hộp thoại Phục hồi chặn dữ liệu thiếu và ngày vô lý ngay cạnh ô

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-37 | BOUNDARY | P1 / S2 | cb1 | web | S-06 | QR-18, QR-19, QR-11, QR-05 | không |

**Điều kiện đầu.** Một bản ghi đang hiệu lực còn thời hiệu của T1 gắn Vụ việc, QĐ TĐC ngày 03/03/2026.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Lượt 1: trống số QĐ. Lượt 2: trống ngày QĐ. Lượt 3: trống căn cứ. Lượt 4: ngày QĐ phục hồi 02/03/2026. Lượt 5: ngày 12/12/2026 (ngày mai). Lượt 6: ngày 03/03/2026 (bằng ngày QĐ TĐC). Lượt 7: ngày 11/12/2026 (hôm nay) trên một bản ghi tương tự thứ hai.

**Các bước.**

1. Đăng nhập cb1, mở bản ghi, bấm "Phục hồi".
2. Thử lượt 1 đến 5, mỗi lượt bấm xác nhận.
3. Thử lượt 6 trên bản ghi này.
4. Thử lượt 7 trên bản ghi thứ hai.

**Kết quả mong đợi.**

- Lượt 1–3: lỗi cạnh đúng ô thiếu; hộp thoại không đóng; các ô khác giữ giá trị.
- Lượt 4: lỗi cạnh ô ngày, nói ngày QĐ phục hồi không được trước ngày QĐ tạm đình chỉ 03/03/2026.
- Lượt 5: lỗi cạnh ô ngày, nói ngày không được sau hôm nay.
- Sau lượt 1–5 bản ghi vẫn "Đang hiệu lực", Vụ việc vẫn Tạm đình chỉ.
- Lượt 6 (bằng ngày QĐ TĐC) và lượt 7 (hôm nay) được chấp nhận, phục hồi thành công.

**Lỗi mà kịch bản này bắt.** Ngày phục hồi trước ngày tạm đình chỉ được nhận, hoặc đúng ngày biên bị từ chối oan.


### SDC-04-07 — Hai người cùng phục hồi một bản ghi: một người thành công, người kia được báo bản ghi đã thay đổi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-37 | RED | P1 / S2 | cb1 | web | S-06 | QR-05, QR-03 | không |

**Điều kiện đầu.** Một bản ghi đang hiệu lực còn thời hiệu gắn Vụ việc của T1. Hai trình duyệt: cb1 và tt1, cả hai đã mở hộp thoại Phục hồi và nhập đủ.

**Dữ liệu.** cb1: QĐ "21/QĐ-PH"; tt1: QĐ "22/QĐ-PH"; cùng ngày 10/12/2026.

**Các bước.**

1. cb1 bấm xác nhận.
2. Ngay sau đó tt1 bấm xác nhận.
3. Mở bản ghi và lịch sử trạng thái của Vụ việc.

**Kết quả mong đợi.**

- cb1 thành công.
- tt1 nhận lời "Bản ghi đã thay đổi" (máy chủ trả 409) kèm mời tải lại.
- Bản ghi mang QĐ phục hồi "21/QĐ-PH"; lịch sử Vụ việc chỉ có một cặp dòng phục hồi.

**Lỗi mà kịch bản này bắt.** Phục hồi chạy hai lần sinh hai cặp dòng lịch sử và ghi đè quyết định.


### SDC-04-08 — Bản ghi không rõ trạng thái trước: hộp thoại bắt chọn; Vụ án không hỏi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-38 | DECISION | P1 / S2 | cb1 | web | S-06 | QR-20, QR-18 | không |

**Điều kiện đầu.** R-KHONG-RO (Vụ việc có ĐTV, nguồn Dữ liệu cũ, không rõ trạng thái trước). Một bản ghi tương tự gắn Vụ việc không có ĐTV. Một bản ghi Vụ án nguồn Dữ liệu cũ không rõ trạng thái trước, gắn một Vụ án đã nhận quản trị.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ phục hồi hợp lệ.

**Các bước.**

1. Đăng nhập cb1, mở R-KHONG-RO, bấm "Phục hồi"; đọc hộp thoại.
2. Bấm xác nhận khi chưa chọn trạng thái trở về.
3. Chọn "Đã phân công", xác nhận.
4. Mở bản ghi gắn Vụ việc không có ĐTV, bấm "Phục hồi", mở ô chọn trạng thái.
5. Mở bản ghi Vụ án, bấm "Phục hồi".

**Kết quả mong đợi.**

- Hộp thoại không có câu "sẽ trở về …" định sẵn mà có ô bắt buộc chọn trạng thái trở về với hai lựa chọn: Đang xác minh, Đã phân công.
- Chưa chọn thì bị chặn với lỗi cạnh ô.
- Chọn "Đã phân công": Vụ việc về Đã phân công.
- Vụ việc không có ĐTV: ô chỉ có "Đang xác minh".
- Vụ án: không có ô chọn trạng thái; đi thẳng sang hành động pháp lý phục hồi.

**Lỗi mà kịch bản này bắt.** Bản ghi nạp từ dữ liệu cũ không phục hồi được vì thiếu trạng thái trước.


### SDC-04-09 — Phục hồi bản ghi gắn Vụ án đã nhận quản trị: mở hành động pháp lý, bản ghi vẫn hiệu lực kèm nhãn chờ duyệt

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-35 | E2E | P1 / S2 | cb1 | web | L5 bước 3; M-02 | QR-09, QR-16, QR-08 | không |

**Điều kiện đầu.** VA-2BC đã nhận quản trị. R-VA-2BC đang hiệu lực, còn thời hiệu, gắn VA-2BC.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Ở hộp thoại của sổ: QĐ phục hồi "07/QĐ-PH", ngày 10/12/2026, căn cứ "lý do tạm đình chỉ không còn".

**Các bước.**

1. Đăng nhập cb1, mở R-VA-2BC, bấm "Phục hồi", nhập số, ngày, căn cứ, bấm tiếp tục.
2. Đọc form hành động pháp lý phục hồi vừa mở.
3. Trình hành động.
4. Mở R-VA-2BC và VA-2BC.
5. Đăng nhập tt1, mở danh sách việc chờ duyệt.

**Kết quả mong đợi.**

- Hệ thống mở hành động pháp lý phục hồi từ tạm đình chỉ của VA-2BC.
- Số QĐ "07/QĐ-PH" và ngày 10/12/2026 đã được điền sẵn vào form hành động, không phải gõ lại.
- Sau khi trình: R-VA-2BC vẫn "Đang hiệu lực" kèm nhãn "Đang chờ duyệt: <tên hành động phục hồi>"; VA-2BC vẫn "Tạm đình chỉ" kèm cùng nhãn.
- tt1 thấy hành động trong danh sách chờ duyệt.

**Lỗi mà kịch bản này bắt.** Bản ghi chuyển "Đã phục hồi" ngay lúc trình trong khi Vụ án chưa được duyệt phục hồi.


### SDC-04-10 — Hành động phục hồi được thực thi: Vụ án về Đang điều tra giai đoạn phục hồi, bản ghi "Đã phục hồi"

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-35 | E2E | P1 / S2 | tt1 | web | L5 bước 3 | QR-01, QR-08 | không |

**Điều kiện đầu.** Tiếp theo SDC-04-09: hành động phục hồi của VA-2BC đang chờ duyệt.

**Dữ liệu.** Hành động đang chờ.

**Các bước.**

1. Đăng nhập tt1, duyệt và thực thi.
2. Mở VA-2BC.
3. Mở R-VA-2BC.
4. Mở tab "Vụ án TĐC" của form Vụ án.

**Kết quả mong đợi.**

- VA-2BC ở "Đang điều tra", giai đoạn điều tra là giai đoạn phục hồi.
- R-VA-2BC ở "Đã phục hồi", nhãn chờ duyệt đã mất; bản ghi còn hiện trạng thái và giai đoạn trước (Đang điều tra, giai đoạn ban đầu) để tham khảo.
- Số và ngày QĐ phục hồi trên Vụ án bằng "07/QĐ-PH", 10/12/2026.

**Lỗi mà kịch bản này bắt.** Vụ án được đưa về giai đoạn ban đầu thay vì giai đoạn phục hồi.


### SDC-04-11 — Phục hồi từ Đình chỉ: Vụ án về Đang điều tra giai đoạn phục hồi, bản ghi Sổ ĐC "Đã phục hồi"

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-36 | E2E | P1 / S2 | cb1 | web | L5 bước 3; S-04; M-02 | QR-01, QR-08, QR-14 | không |

**Điều kiện đầu.** Phiên bản quy tắc chứa hai hành động mới đã được phát hành. VA-DC-1 đã nhận quản trị. R-DC-1 đang hiệu lực, còn thời hiệu tới 05/05/2030, gắn VA-DC-1 đang Đình chỉ.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ phục hồi "09/QĐ-PH", ngày 10/12/2026, căn cứ "có căn cứ mới".

**Các bước.**

1. Đăng nhập cb1, mở Sổ đình chỉ, mở R-DC-1, bấm "Phục hồi", nhập, tiếp tục.
2. Trình hành động pháp lý vừa mở.
3. Đăng nhập tt1, duyệt và thực thi.
4. Mở VA-DC-1 và R-DC-1; đọc thẻ thống kê của Sổ đình chỉ.

**Kết quả mong đợi.**

- Hành động mở ra là hành động phục hồi từ Đình chỉ (`RESTORE_DISCONTINUED`), với số và ngày QĐ đã điền sẵn.
- Trước khi thực thi: R-DC-1 "Đang hiệu lực" kèm nhãn chờ duyệt; VA-DC-1 vẫn "Đình chỉ".
- Sau khi thực thi: VA-DC-1 ở "Đang điều tra", giai đoạn phục hồi; R-DC-1 ở "Đã phục hồi".
- Thẻ "Đang hiệu lực" của Sổ ĐC giảm 1, thẻ "Đã phục hồi" tăng 1.

**Lỗi mà kịch bản này bắt.** Không có đường nào đưa một Vụ án đã nhận quản trị đang Đình chỉ trở lại điều tra.


### SDC-04-12 — Phục hồi bản ghi Vụ việc chưa gắn hồ sơ bằng "Tạo hồ sơ mới"

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-39 | E2E | P1 / S2 | cb1 | web | L5 bước 4; S-06 | QR-09, QR-13, QR-14, QR-21 | không |

**Điều kiện đầu.** R-TAY-1 (Vụ việc, nhập tay, chưa gắn, còn thời hiệu; điều luật, nội dung, phân loại Nghiêm trọng, ngày xảy ra 10/10/2020, đơn vị T1). cb1 có quyền tạo Vụ việc.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ phục hồi "23/QĐ-PH", ngày 10/12/2026, căn cứ.

**Các bước.**

1. Đăng nhập cb1, mở R-TAY-1, bấm "Phục hồi".
2. Bấm xác nhận khi chưa chọn cách nào.
3. Chọn "Tạo hồ sơ mới từ bản ghi này", nhập QĐ, xác nhận.
4. Bấm liên kết mở hồ sơ gốc trong thông báo.
5. Mở danh sách Vụ việc, tìm Vụ việc mới.

**Kết quả mong đợi.**

- Hộp thoại bắt chọn một trong hai: "Tạo hồ sơ mới từ bản ghi này" hoặc "Gắn hồ sơ có sẵn"; chưa chọn thì không xác nhận được.
- Một Vụ việc mới được tạo với mã theo dãy số Vụ việc đang dùng, ở trạng thái "Đang xác minh".
- Vụ việc mới mang điều luật, nội dung, phân loại Nghiêm trọng, ngày xảy ra 10/10/2020, tổ T1 lấy từ bản ghi.
- R-TAY-1 ở "Đã phục hồi" và có dải liên kết tới Vụ việc mới; Vụ việc có dải dẫn về bản ghi.
- Vụ việc mới không qua trạng thái Tạm đình chỉ một cách treo: danh sách Vụ việc đang TĐC không tăng.

**Lỗi mà kịch bản này bắt.** Vụ việc được tạo nhưng phục hồi thất bại, để lại một Vụ việc TĐC mồ côi.


### SDC-04-13 — Phục hồi bản ghi Vụ án chưa gắn bằng "Tạo hồ sơ mới" khi Vụ án mới thuộc diện nhận quản trị: Vụ án tạo ở TĐC, phục hồi chờ duyệt

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-39, AC-114 | E2E | P1 / S2 | tt1 | web | L5 bước 4 | QR-16, QR-08 | không |

**Điều kiện đầu.** Vụ án tạo mới trong môi trường thử thuộc diện nhận quản trị (như production). R-XL-VA (Vụ án, Excel, chưa gắn, còn thời hiệu, 3 bị can). tt1 có quyền tạo Vụ án.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ phục hồi "24/QĐ-PH", ngày 10/12/2026, căn cứ.

**Các bước.**

1. Đăng nhập tt1, mở R-XL-VA, bấm "Phục hồi", chọn "Tạo hồ sơ mới từ bản ghi này", nhập, xác nhận.
2. Mở Vụ án mới.
3. Mở R-XL-VA.
4. Mở danh sách hành động của Vụ án mới.

**Kết quả mong đợi.**

- Một Vụ án mới được tạo với mã theo dãy số Vụ án đang dùng, ở trạng thái "Tạm đình chỉ", dữ liệu lấy từ bản ghi.
- R-XL-VA đã gắn với Vụ án mới và vẫn "Đang hiệu lực".
- Một hành động pháp lý phục hồi đã được mở cho Vụ án mới, ở trạng thái chờ duyệt; bản ghi và Vụ án hiện nhãn "Đang chờ duyệt: …".
- Vụ án chưa về Đang điều tra cho tới khi hành động được thực thi.

**Lỗi mà kịch bản này bắt.** Vụ án đã nhận quản trị được phục hồi thẳng, bỏ qua bước duyệt; hoặc việc chặn `POST /cases` chặn luôn đường tạo hồ sơ mới từ bản ghi sổ.


### SDC-04-14 — Người thiếu quyền tạo hồ sơ không thấy "Tạo hồ sơ mới"; "Gắn hồ sơ có sẵn" đi qua bước gắn rồi phục hồi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-39 | RED | P1 / S2 | cb1 | web | S-06 → S-09 → S-06 | QR-27, QR-20, QR-13 | không |

**Điều kiện đầu.** Quản trị đã bỏ quyền tạo Vụ việc của tổ thử chứa ht (ht vẫn có mẫu "Sổ: cán bộ" ở T1). Một bản ghi Vụ việc nhập tay chưa gắn, còn thời hiệu, của T1. VV-TDC-CU đang TĐC, chưa có bản ghi.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ phục hồi "25/QĐ-PH", ngày 10/12/2026.

**Các bước.**

1. Đăng nhập ht, mở bản ghi, bấm "Phục hồi", đọc các lựa chọn.
2. Chọn "Gắn hồ sơ có sẵn", chọn VV-TDC-CU, xác nhận gắn.
3. Tiếp tục phục hồi: nhập QĐ, xác nhận.

**Kết quả mong đợi.**

- ht chỉ thấy "Gắn hồ sơ có sẵn"; không có lựa chọn "Tạo hồ sơ mới từ bản ghi này".
- Sau khi gắn, hộp thoại phục hồi tiếp tục với câu "sẽ trở về trạng thái Đang xác minh" (lấy từ lịch sử của VV-TDC-CU).
- Phục hồi xong: VV-TDC-CU về Đang xác minh, bản ghi "Đã phục hồi" và gắn VV-TDC-CU.

**Lỗi mà kịch bản này bắt.** Lựa chọn tạo hồ sơ hiện cho người thiếu quyền rồi vỡ ở bước lưu.


### SDC-04-15 — Bản ghi "Đã phục hồi" chỉ còn sửa được Ghi chú và không còn nút Phục hồi, Rà soát

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-40 | STATE | P1 / S2 | cb1 | web | S-02 | QR-17, QR-27 | không |

**Điều kiện đầu.** R-PH-CU ở "Đã phục hồi".

**Dữ liệu.** Ghi chú mới "đã lưu hồ sơ giấy tại kho".

**Các bước.**

1. Đăng nhập cb1, mở Sổ tạm đình chỉ, bấm thẻ "Đã phục hồi", mở R-PH-CU.
2. Đọc thanh nút.
3. Bấm Sửa, thử đổi từng ô; đổi Ghi chú, lưu.
4. Bằng phiên cb1, gọi thẳng máy chủ lệnh phục hồi R-PH-CU lần nữa và lệnh ghi nhận rà soát cho R-PH-CU.

**Kết quả mong đợi.**

- R-PH-CU có trong thẻ "Đã phục hồi".
- Không có nút "Phục hồi", không có nút "Ghi nhận rà soát", không có nút "Ghi nhận hết thời hiệu".
- Ở chế độ Sửa, mọi ô bị khoá trừ Ghi chú; Ghi chú mới lưu được.
- Hai lệnh gọi thẳng đều bị từ chối bằng lời; bản ghi không đổi, tab rà soát không thêm dòng.
- Cột Thời hiệu của R-PH-CU không có màu cảnh báo.

**Lỗi mà kịch bản này bắt.** Bản ghi đã phục hồi vẫn sửa được quyết định TĐC, làm sai lịch sử.

**Khối tầng sâu chưa khai.** lệnh phục hồi và lệnh rà soát gọi thẳng là route mới, chưa có địa chỉ


### SDC-04-16 — Nút "Ghi nhận hết thời hiệu" chỉ hiện khi đã hết thời hiệu; gọi thẳng với bản ghi còn thời hiệu bị từ chối

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-41 | RED | P1 / S2 | cb1 | web | L6; S-01, S-02 | QR-17, QR-27, QR-05 | không |

**Điều kiện đầu.** R-HET-1 (Đã hết 12 ngày), R-DO-1 (Đỏ, còn thời hiệu), R-KHONG-MAU (còn thời hiệu), R-KAD (Không áp dụng).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ "30/QĐ" ngày 10/12/2026.

**Các bước.**

1. Đăng nhập cb1, mở lần lượt bốn bản ghi, đọc thanh nút.
2. Bằng phiên cb1, gọi thẳng máy chủ lệnh ghi nhận hết thời hiệu cho R-DO-1 với QĐ hợp lệ.

**Kết quả mong đợi.**

- R-HET-1 có nút "Ghi nhận hết thời hiệu".
- R-DO-1, R-KHONG-MAU và R-KAD không có nút này.
- Lệnh gọi thẳng bị từ chối với lời nói bản ghi còn thời hiệu; R-DO-1 vẫn "Đang hiệu lực", VV-DO-1 vẫn Tạm đình chỉ.

**Lỗi mà kịch bản này bắt.** Hồ sơ còn thời hiệu bị chốt "hết thời hiệu" qua lệnh gọi thẳng.

**Khối tầng sâu chưa khai.** lệnh ghi nhận hết thời hiệu là route mới, chưa có địa chỉ


### SDC-04-17 — Bản ghi chưa tính được thời hiệu: ghi nhận hết thời hiệu được nhưng bắt buộc lý do

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-41 | EDGE | P1 / S2 | cb1 | web | S-07 | QR-18, QR-11 | không |

**Điều kiện đầu.** R-CDL (thiếu phân loại, "Chưa đủ dữ liệu"), gắn VV-CDL đang TĐC.

**Dữ liệu.** QĐ "31/QĐ" ngày 10/12/2026; kết quả "TĐC hết thời hiệu"; lý do "sổ giấy ghi tội ít nghiêm trọng, xảy ra năm 2015".

**Các bước.**

1. Đăng nhập cb1, mở R-CDL, đọc thanh nút.
2. Bấm "Ghi nhận hết thời hiệu"; nhập số, ngày, kết quả; để trống lý do; xác nhận.
3. Nhập lý do, xác nhận.
4. Mở tab Lịch sử.

**Kết quả mong đợi.**

- R-CDL có nút "Ghi nhận hết thời hiệu".
- Hộp thoại có ô Lý do đánh dấu bắt buộc; để trống thì lỗi cạnh ô, các ô khác giữ nguyên.
- Có lý do thì ghi nhận được: bản ghi "Hết thời hiệu", VV-CDL sang "TĐC hết thời hiệu".
- Lịch sử ghi lý do đã nhập.

**Lỗi mà kịch bản này bắt.** Hơn năm trăm Vụ việc TĐC không có phân loại không thể chốt hết thời hiệu.


### SDC-04-18 — Ghi nhận hết thời hiệu Vụ việc: Vụ việc sang đúng trạng thái đã chọn, bản ghi đóng "Hết thời hiệu"

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-42 | STATE | P1 / S2 | cb1 | web | L6 bước 2–3; S-07 | QR-01, QR-08, QR-04, QR-32 | không |

**Điều kiện đầu.** R-HET-1 (gắn VV-HET-1) và một bản ghi thứ hai đã hết thời hiệu gắn Vụ việc khác của T1 (gọi là VV-HET-2).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** R-HET-1: QĐ "32/QĐ" ngày 10/12/2026, kết quả "TĐC hết thời hiệu". Bản ghi thứ hai: QĐ "33/QĐ", kết quả "TĐC hết thời hiệu, không khởi tố".

**Các bước.**

1. Đăng nhập cb1, mở R-HET-1, bấm "Ghi nhận hết thời hiệu"; đọc các lựa chọn kết quả.
2. Xác nhận khi thiếu số QĐ; rồi nhập đủ, xác nhận.
3. Làm với bản ghi thứ hai, chọn kết quả còn lại.
4. Mở hai Vụ việc; đọc thẻ thống kê của sổ.

**Kết quả mong đợi.**

- Ô kết quả có đúng hai lựa chọn: "TĐC hết thời hiệu" và "TĐC hết thời hiệu, không khởi tố".
- Thiếu số QĐ thì lỗi cạnh ô.
- VV-HET-1 sang "TĐC hết thời hiệu"; VV-HET-2 sang "TĐC hết thời hiệu, không khởi tố".
- Hai bản ghi ở trạng thái "Hết thời hiệu", không còn màu cảnh báo.
- Thẻ "Đã hết thời hiệu" và "Đang hiệu lực" mỗi thẻ giảm 2.

**Lỗi mà kịch bản này bắt.** Hai lựa chọn kết quả cùng đưa Vụ việc về một trạng thái.


### SDC-04-19 — Ghi nhận hết thời hiệu Vụ án đã nhận quản trị: `REVIEW_EXPIRY` giữ bản ghi hiệu lực kèm nhãn, `DISCONTINUE_EXPIRED` mới đóng bản ghi TĐC và mở bản ghi Sổ ĐC nối qua lại

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-43, AC-35 | E2E | P1 / S2 | cb1 | web | L6 bước 4; S-07 → M-02 → S-04 | QR-16, QR-14, QR-08, QR-09 | không |

**Điều kiện đầu.** VA-HET đã nhận quản trị, đang Tạm đình chỉ; R-HET-VA đã hết thời hiệu (D 01/06/2026), gắn VA-HET. Hai trình duyệt: cb1 và tt1 (tt1 duyệt và thực thi).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ ghi nhận hết thời hiệu "35/QĐ" ngày 10/12/2026. QĐ đình chỉ "10/QĐ-ĐC" ngày 11/12/2026.

**Các bước.**

1. Đăng nhập cb1, mở R-HET-VA, bấm "Ghi nhận hết thời hiệu", nhập số và ngày QĐ ghi nhận, tiếp tục.
2. Đọc form hành động pháp lý vừa mở; trình.
3. Mở R-HET-VA và VA-HET.
4. Đăng nhập tt1, duyệt và thực thi hành động `REVIEW_EXPIRY`.
5. cb1 mở R-HET-VA, VA-HET, và Sổ đình chỉ lọc theo hồ sơ gốc VA-HET.
6. cb1 mở VA-HET, chọn hành động đình chỉ do hết thời hiệu (`DISCONTINUE_EXPIRED`), nhập QĐ đình chỉ, trình; tt1 duyệt và thực thi.
7. Mở R-HET-VA; bấm liên kết sang bản ghi Sổ ĐC; bấm liên kết ngược lại.
8. Mở bản ghi Sổ ĐC, đọc thanh nút.

**Kết quả mong đợi.**

- Hành động mở ra ở bước 1 là hành động ghi nhận hết thời hiệu (`REVIEW_EXPIRY`), không phải hành động đình chỉ; số và ngày QĐ đã nhập ở hộp thoại được điền sẵn vào form hành động.
- Khi chờ duyệt: R-HET-VA vẫn "Đang hiệu lực" kèm nhãn "Đang chờ duyệt: <tên hành động>"; VA-HET vẫn "Tạm đình chỉ".
- Sau khi `REVIEW_EXPIRY` được thực thi: R-HET-VA vẫn "Đang hiệu lực" và mang nhãn "Đã xác nhận hết thời hiệu"; VA-HET vẫn "Tạm đình chỉ"; Sổ ĐC chưa có bản ghi nào của VA-HET.
- Sau khi `DISCONTINUE_EXPIRED` được thực thi: VA-HET ở "Đình chỉ"; R-HET-VA ở "Chuyển đình chỉ".
- Sổ ĐC có bản ghi mới của VA-HET, số QĐ "10/QĐ-ĐC"; từ bản ghi TĐC bấm sang được bản ghi ĐC và ngược lại.
- Bản ghi Sổ ĐC hiện "Đã hết thời hiệu" và không có nút "Phục hồi".

**Lỗi mà kịch bản này bắt.** Bản ghi TĐC bị đóng ngay khi `REVIEW_EXPIRY` được thực thi trong lúc Vụ án còn Tạm đình chỉ (hồ sơ TĐC không còn bản ghi hiệu lực), hoặc đình chỉ xong mà Sổ ĐC không có bản ghi.


### SDC-04-20 — Ghi nhận hết thời hiệu bản ghi chưa gắn hồ sơ: ghi nhận tại sổ, không hồ sơ nào bị đổi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-90 | E2E | P1 / S2 | cb1 | web | L6 bước 5 | QR-01, QR-08, QR-14 | không |

**Điều kiện đầu.** R-1999 (Vụ việc, chưa gắn, đã hết thời hiệu). Một bản ghi Vụ án chưa gắn, đã hết thời hiệu, của T1 (gọi là R-VA-CU). Ghi lại tổng số Vụ việc và Vụ án của hệ thống.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** R-1999: QĐ "34/QĐ" ngày 10/12/2026. R-VA-CU: QĐ đình chỉ "11/QĐ-ĐC" ngày 10/12/2026.

**Các bước.**

1. Đăng nhập tt1, mở R-1999, bấm "Ghi nhận hết thời hiệu", nhập, xác nhận.
2. Mở R-VA-CU, làm tương tự.
3. Mở Sổ đình chỉ, bấm thẻ "Chưa gắn hồ sơ gốc".
4. Đếm lại tổng số Vụ việc và Vụ án.

**Kết quả mong đợi.**

- R-1999 ở "Hết thời hiệu".
- R-VA-CU ở "Chuyển đình chỉ" và có liên kết sang một bản ghi Sổ ĐC mới.
- Bản ghi Sổ ĐC mới chưa gắn hồ sơ gốc, có dòng "Sinh từ bản ghi" mang mã của R-VA-CU; nằm trong thẻ "Chưa gắn hồ sơ gốc" của Sổ ĐC.
- Không Vụ việc hay Vụ án nào được tạo hoặc đổi trạng thái; tổng số không đổi.
- Với Vụ án chưa gắn, việc ghi nhận xong ngay, không mở hành động pháp lý nào.

**Lỗi mà kịch bản này bắt.** Ghi nhận trên bản ghi chưa gắn cố đổi trạng thái một hồ sơ không tồn tại và báo lỗi.


### SDC-04-21 — Bản ghi đã hết thời hiệu không phục hồi được ở cả hai sổ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-91 | RED | P1 / S2 | cb1 | web | L5 bước 1; S-02, S-04 | QR-17, QR-05, QR-27 | không |

**Điều kiện đầu.** R-HET-1 (Sổ TĐC, đã hết), R-DC-HET (Sổ ĐC, đã hết).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ phục hồi hợp lệ "26/QĐ-PH", ngày 10/12/2026.

**Các bước.**

1. Đăng nhập tt1, mở R-HET-1, tìm nút "Phục hồi".
2. Mở R-DC-HET ở Sổ đình chỉ, tìm nút "Phục hồi".
3. Bằng phiên tt1, gọi thẳng máy chủ lệnh phục hồi cho R-HET-1 và cho R-DC-HET.

**Kết quả mong đợi.**

- Cả hai bản ghi không có nút "Phục hồi"; ở chỗ đó có lời "Đã hết thời hiệu; muốn phục hồi phải có người có quyền sửa thời hiệu (kèm lý do) trước".
- Hai lệnh gọi thẳng bị từ chối với lời nói đã hết thời hiệu.
- Hai bản ghi và hai hồ sơ gốc không đổi; không hành động pháp lý phục hồi nào được mở.

**Lỗi mà kịch bản này bắt.** Hồ sơ đã hết thời hiệu truy cứu vẫn được phục hồi điều tra.

**Khối tầng sâu chưa khai.** lệnh phục hồi là route mới, chưa có địa chỉ


### SDC-04-22 — Sau khi người có quyền sửa thời hiệu kèm lý do, bản ghi phục hồi được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-91, AC-47 | E2E | P1 / S2 | tt1 | web | L5 bước 1 | QR-08, QR-18 | không |

**Điều kiện đầu.** R-HET-1 đã hết thời hiệu (D 29/11/2026), gắn VV-HET-1.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Ngày hết thời hiệu mới 29/11/2031, lý do "có thời gian đối tượng trốn, tính lại theo kết luận của VKS". QĐ phục hồi "27/QĐ-PH" ngày 10/12/2026.

**Các bước.**

1. Đăng nhập tt1, mở R-HET-1, tab "Thời hiệu và rà soát", sửa tay ngày hết thời hiệu, nhập lý do, lưu.
2. Đọc thanh nút.
3. Bấm "Phục hồi", nhập QĐ, xác nhận.

**Kết quả mong đợi.**

- Sau khi sửa: cột Thời hiệu hiện 29/11/2031, không còn "Đã hết"; nút "Ghi nhận hết thời hiệu" mất, nút "Phục hồi" xuất hiện.
- Phục hồi thành công: VV-HET-1 về trạng thái trước, R-HET-1 "Đã phục hồi".
- Tab Lịch sử có dòng sửa thời hiệu (29/11/2026 → 29/11/2031, lý do, tt1) đứng trước dòng phục hồi.

**Lỗi mà kịch bản này bắt.** Sửa thời hiệu xong nút Phục hồi vẫn bị chặn vì mức "đã hết" không được tính lại.


### SDC-04-23 — Huỷ phục hồi một Vụ việc trong 7 ngày: Vụ việc về Tạm đình chỉ, bản ghi về "Đang hiệu lực"

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-102, AC-119 | STATE | P1 / S2 | cb1 | web | L5 bước 6; S-02 | QR-04, QR-18, QR-08, QR-01 | không |

**Điều kiện đầu.** R-PH-1 được phục hồi ngày 08/12/2026 (3 ngày trước); Vụ việc của nó đang ở Đang xác minh và chưa đổi trạng thái tiếp. Chép hạn giải quyết và các cột TĐC của Vụ việc như chúng có trước lúc phục hồi (theo dữ liệu mẫu).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Lý do huỷ: "nhập nhầm quyết định của vụ khác".

**Các bước.**

1. Đăng nhập cb1, mở R-PH-1, bấm "Huỷ phục hồi".
2. Xác nhận khi để trống lý do.
3. Nhập lý do, xác nhận.
4. Mở Vụ việc, đọc trạng thái, hạn giải quyết, các ô phục hồi và lịch sử trạng thái.
5. Mở tab Lịch sử của bản ghi; mở Nhật ký kiểm toán (bằng qt), lọc theo mã bản ghi.

**Kết quả mong đợi.**

- Hộp xác nhận nói rõ Vụ việc sẽ trở lại Tạm đình chỉ và bản ghi trở lại "Đang hiệu lực".
- Thiếu lý do thì bị chặn, lỗi cạnh ô.
- Sau khi huỷ: Vụ việc ở "Tạm đình chỉ"; R-PH-1 ở "Đang hiệu lực", QĐ phục hồi không còn trên bản ghi; các ô phục hồi và hạn giải quyết của Vụ việc trở lại như trước lúc phục hồi.
- Lịch sử trạng thái của Vụ việc không còn hai dòng do lần phục hồi sinh ra (→ Phục hồi nguồn tin, → Đang xác minh) và không có dòng đảo chiều nào được thêm.
- Tab Lịch sử của bản ghi có dòng huỷ phục hồi kèm lý do, người và lúc; nhật ký kiểm toán có một dòng huỷ phục hồi cho mã bản ghi này.
- R-PH-1 có lại nút "Phục hồi" và mức cảnh báo thời hiệu.

**Lỗi mà kịch bản này bắt.** Phục hồi nhầm không có đường sửa, phải nhờ can thiệp cơ sở dữ liệu.


### SDC-04-24 — Không huỷ phục hồi được sau 7 ngày, khi Vụ việc đã đổi trạng thái tiếp, hoặc với Vụ án đã nhận quản trị

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-102 | RED | P1 / S2 | cb1 | web | L5 bước 6 | QR-17, QR-05, QR-27 | không |

**Điều kiện đầu.** (a) R-PH-CU phục hồi ngày 01/11/2026 (40 ngày trước). (b) Một bản ghi phục hồi ngày 03/12/2026 (hôm nay là ngày thứ 8 kể từ ngày phục hồi), Vụ việc chưa đổi trạng thái. (c) Một bản ghi phục hồi ngày 04/12/2026 (hôm nay là ngày thứ 7, tính theo ngày Việt Nam), Vụ việc chưa đổi trạng thái. (d) Một bản ghi phục hồi ngày 09/12/2026 nhưng Vụ việc sau đó đã được chuyển sang Đã phân công → Đã giải quyết. (e) Bản ghi gắn một Vụ án đã nhận quản trị, đã phục hồi bằng hành động pháp lý hôm 09/12/2026.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Lý do huỷ hợp lệ.

**Các bước.**

1. Đăng nhập cb1, mở lần lượt năm bản ghi, tìm nút "Huỷ phục hồi".
2. Bằng phiên cb1, gọi thẳng máy chủ lệnh huỷ phục hồi cho (a), (b), (d), (e).

**Kết quả mong đợi.**

- (c) có nút "Huỷ phục hồi" (ngày thứ 7 kể từ ngày phục hồi còn huỷ được).
- (a), (b), (d), (e) không có nút; riêng (b) là ngày thứ 8 nên đã hết hạn huỷ.
- Bốn lệnh gọi thẳng bị từ chối bằng lời nêu lý do (quá thời hạn; hồ sơ đã đổi trạng thái; Vụ án phải làm hành động pháp lý mới).
- Không bản ghi nào và không hồ sơ nào đổi.

**Lỗi mà kịch bản này bắt.** Huỷ phục hồi kéo một Vụ việc đã giải quyết xong ngược về Tạm đình chỉ.

**Khối tầng sâu chưa khai.** lệnh huỷ phục hồi là route mới, chưa có địa chỉ


### SDC-04-25 — Huỷ ghi nhận hết thời hiệu trong 7 ngày đưa bản ghi và Vụ việc về như trước

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-102 | STATE | P1 / S2 | cb1 | web | L6 bước 7 | QR-04, QR-18, QR-08 | không |

**Điều kiện đầu.** Tiếp theo SDC-04-18: R-HET-1 vừa được ghi nhận hết thời hiệu hôm nay, VV-HET-1 đang ở "TĐC hết thời hiệu". Tiếp theo SDC-04-20: R-1999 (chưa gắn) vừa được ghi nhận.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Lý do huỷ: "chọn nhầm bản ghi".

**Các bước.**

1. Đăng nhập cb1, mở R-HET-1, bấm "Huỷ ghi nhận", nhập lý do, xác nhận.
2. Mở VV-HET-1 và lịch sử trạng thái của nó.
3. Đăng nhập tt1, mở R-1999, bấm "Huỷ ghi nhận", nhập lý do, xác nhận.
4. Mở một bản ghi gắn Vụ án đã nhận quản trị đã "Chuyển đình chỉ" bằng hành động pháp lý, tìm nút "Huỷ ghi nhận".

**Kết quả mong đợi.**

- R-HET-1 trở lại "Đang hiệu lực" với mức "Đã hết thời hiệu" và có lại nút "Ghi nhận hết thời hiệu"; VV-HET-1 trở lại "Tạm đình chỉ" và lịch sử trạng thái của nó không còn dòng do lần ghi nhận sinh ra.
- R-1999 trở lại "Đang hiệu lực".
- Lịch sử của hai bản ghi có dòng huỷ kèm lý do.
- Bản ghi gắn Vụ án đã nhận quản trị không có nút "Huỷ ghi nhận".

**Lỗi mà kịch bản này bắt.** Ghi nhận hết thời hiệu là thao tác một chiều, chọn nhầm là không gỡ được.


### SDC-04-26 — Đường cũ: Vụ việc đang TĐC chưa có bản ghi được chuyển "Phục hồi nguồn tin" thì sổ tự có bản ghi đã phục hồi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-101 | STATE | P1 / S2 | cb1 | api | L5; PATCH /incidents/:id/status | QR-08, QR-06 | không |

**Điều kiện đầu.** VV-TDC-CU đang Tạm đình chỉ, chưa có bản ghi sổ (trước khi nạp dữ liệu cũ); lịch sử ghi nó vào TĐC từ Đang xác minh.

**Dữ liệu.** Thân yêu cầu kiểu cũ: đích Phục hồi nguồn tin, số QĐ phục hồi "05/QĐ-PH", ngày 10/12/2026; không có căn cứ.

**Các bước.**

1. Bằng phiên cb1, gọi `PATCH /incidents/:id/status` cho VV-TDC-CU với thân ở cột Dữ liệu.
2. Đăng nhập cb1 trên giao diện, mở VV-TDC-CU và lịch sử trạng thái.
3. Mở Sổ tạm đình chỉ, lọc theo hồ sơ gốc VV-TDC-CU, mọi trạng thái.

**Kết quả mong đợi.**

- Lệnh thành công dù thiếu căn cứ.
- VV-TDC-CU ở "Đang xác minh" (trạng thái trước theo lịch sử); lịch sử có hai dòng cách nhau 1 mili giây, mốc Phục hồi trước: → Phục hồi nguồn tin, rồi → Đang xác minh.
- Sổ có đúng một bản ghi của VV-TDC-CU, Nguồn "Dữ liệu cũ", trạng thái "Đã phục hồi", QĐ phục hồi "05/QĐ-PH" ngày 10/12/2026, căn cứ phục hồi để trống.
- Sổ không có bản ghi đang hiệu lực nào của VV-TDC-CU.

**Lỗi mà kịch bản này bắt.** Đường cũ phục hồi Vụ việc mà không để lại dấu trong sổ, hoặc bị từ chối vì chưa có bản ghi.


### SDC-04-27 — Phục hồi rồi Huỷ phục hồi: lịch sử trạng thái không còn hai dòng của lần phục hồi và các báo cáo đếm như chưa từng phục hồi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-119, AC-102 | METAMORPHIC | P1 / S2 | qt | web | L5 bước 6; /reports/tdac; Phụ lục 1–6; gói báo cáo tháng | QR-06, QR-08, QR-04 | không |

**Điều kiện đầu.** R-DO-1 đang hiệu lực, gắn VV-DO-1 (trạng thái trước Đang xác minh). Chép số dòng lịch sử trạng thái của VV-DO-1 (gọi là N). Với kỳ 01/01/2026 – 31/12/2026, đăng nhập qt chép mọi con số của Báo cáo TĐC vụ việc (`/reports/tdac`), Phụ lục 1–6 và gói báo cáo tháng 12/2026 (bản chụp A).

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** QĐ phục hồi "28/QĐ-PH" ngày 10/12/2026, căn cứ "đã bắt được đối tượng". Lý do huỷ: "nhập nhầm quyết định của vụ khác".

**Các bước.**

1. Đăng nhập cb1, phục hồi R-DO-1; đếm dòng lịch sử trạng thái của VV-DO-1.
2. Ở R-DO-1 bấm "Huỷ phục hồi", nhập lý do, xác nhận.
3. Mở lịch sử trạng thái của VV-DO-1; mở tab Lịch sử của R-DO-1.
4. Đăng nhập qt, mở lại đúng các báo cáo với cùng kỳ, chép mọi con số (bản chụp B); so A với B.
5. Mở Nhật ký kiểm toán, lọc theo mã của R-DO-1.

**Kết quả mong đợi.**

- Sau phục hồi: lịch sử trạng thái có N + 2 dòng (mốc Phục hồi, rồi Đang xác minh sau 1 mili giây).
- Sau khi huỷ: lịch sử trạng thái trở lại đúng N dòng; hai dòng do lần phục hồi sinh ra không còn và không có dòng đảo chiều nào được thêm.
- Mọi con số của Báo cáo TĐC, Phụ lục 1–6 và gói báo cáo tháng ở bản chụp B bằng bản chụp A; VV-DO-1 không bị đếm thêm một lần tạm đình chỉ.
- Tab Lịch sử của R-DO-1 có dòng phục hồi và dòng huỷ phục hồi kèm lý do, người, lúc.
- Nhật ký kiểm toán có dòng phục hồi và dòng huỷ phục hồi của cb1 cho mã bản ghi này, không chứa nội dung vụ việc.

**Lỗi mà kịch bản này bắt.** Huỷ phục hồi ghi thêm một dòng đảo chiều "→ Tạm đình chỉ" nên báo cáo đếm Vụ việc này hai lần tạm đình chỉ.

