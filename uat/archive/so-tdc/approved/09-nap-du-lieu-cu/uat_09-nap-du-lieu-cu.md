# UAT — Nạp dữ liệu đang có (09-nap-du-lieu-cu)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g09.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo SDC-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| SDC-09-01 | AC-82 | Chạy thử công cụ nạp dữ liệu: in số liệu, 20 dòng mẫu và số bản ghi nạp chưa có thời hiệu, không ghi gì |
| SDC-09-02 | AC-83 | Chạy thật: mỗi hồ sơ đang TĐC/ĐC có đúng một bản ghi đang hiệu lực với dữ liệu lấy từ hồ sơ |
| SDC-09-03 | AC-83 | Chạy lần hai tạo 0 bản ghi |
| SDC-09-04 | AC-83 | Hoàn tác theo mã lượt xoá đúng các bản ghi của lượt, không chạm bản ghi khác |
| SDC-09-05 | AC-84, AC-38 | Bản ghi nạp có trạng thái trước lấy từ lịch sử; hồ sơ không có lịch sử thì để trống và phải chọn khi phục hồi |
| SDC-09-06 | AC-83, AC-96 | Hồ sơ không có tổ: bản ghi nạp vào nhóm "Chưa có đơn vị lưu giữ", chỉ người có phạm vi Toàn bộ thấy |
| SDC-09-07 | AC-R01, AC-83 | Nạp dữ liệu cũ không tính, không ghi đè cột thời hiệu, rà soát, số lần TĐC đang có của hồ sơ |
| SDC-09-08 | AC-117 | Chạy lại công cụ nạp sổ sau CLI di trú dữ liệu hệ cũ: hồ sơ mới vào TĐC nhận bản ghi, bản ghi của hồ sơ đã rời TĐC mang cờ lệch, không tạo trùng |

### SDC-09-01 — Chạy thử công cụ nạp dữ liệu: in số liệu, 20 dòng mẫu và số bản ghi nạp chưa có thời hiệu, không ghi gì

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-82 | GREEN | P1 / S2 | qt | cli | L10 bước 1 | QR-21, QR-06 | không |

**Điều kiện đầu.** Một bản sao dữ liệu production đã có lược đồ mới và chưa từng chạy công cụ nạp. Trước khi chạy, người chạy đếm bằng màn danh sách (đăng nhập quản trị): số Vụ việc đang Tạm đình chỉ (V), số Vụ án đang Tạm đình chỉ (A), số Vụ án đang Đình chỉ (D), và số Vụ việc TĐC thiếu số QĐ, thiếu ngày QĐ, thiếu phân loại. Theo số đo 11/12/2026: V = 504, A = 29, D = 0, 386 Vụ việc không có số/ngày QĐ.

**Dữ liệu.** Công cụ nạp dữ liệu chạy không kèm tuỳ chọn ghi thật (mặc định là chạy thử).

**Các bước.**

1. Đăng nhập qt, ghi lại tổng số bản ghi của hai sổ (mọi trạng thái) và số trên thẻ "Tạm đình chỉ" của danh sách Vụ việc, Vụ án.
2. Chạy công cụ nạp ở chế độ mặc định.
3. Đọc báo cáo in ra.
4. Đếm lại tổng số bản ghi của hai sổ; mở tab Lịch sử trạng thái của ba hồ sơ TĐC bất kỳ.

**Kết quả mong đợi.**

- Công cụ tự nói rõ đang ở chế độ chạy thử và không cần tuỳ chọn nào để ở chế độ đó.
- Báo cáo nêu: số bản ghi sẽ tạo theo loại (Vụ việc TĐC = V, Vụ án TĐC = A, Vụ án ĐC = D), số hồ sơ thiếu số QĐ, thiếu ngày QĐ, thiếu phân loại (bằng số đã đếm tay), và 20 dòng mẫu.
- Báo cáo có một câu nêu rõ bao nhiêu bản ghi nạp chưa có thời hiệu cho tới khi bổ sung phân loại; trên bản sao production là 504/504 Vụ việc (không Vụ việc TĐC nào có phân loại).
- Sau khi chạy: tổng số bản ghi của hai sổ không đổi; không hồ sơ nào có dòng lịch sử mới; thẻ đếm của danh sách Vụ việc, Vụ án không đổi.

**Lỗi mà kịch bản này bắt.** Chế độ "chạy thử" vẫn ghi dữ liệu, con số in ra khác số sẽ thực ghi, hoặc báo cáo không nói rằng bản ghi nạp chưa có thời hiệu nên người duyệt tưởng cảnh báo sẽ chạy ngay.


### SDC-09-02 — Chạy thật: mỗi hồ sơ đang TĐC/ĐC có đúng một bản ghi đang hiệu lực với dữ liệu lấy từ hồ sơ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-83 | E2E | P1 / S2 | qt | cli | L10 bước 2; S-01 | QR-06, QR-07, QR-08 | không |

**Điều kiện đầu.** Một bản sao dữ liệu production đã có lược đồ mới và chưa từng chạy công cụ nạp. Trước khi chạy, người chạy đếm bằng màn danh sách (đăng nhập quản trị): số Vụ việc đang Tạm đình chỉ (V), số Vụ án đang Tạm đình chỉ (A), số Vụ án đang Đình chỉ (D), và số Vụ việc TĐC thiếu số QĐ, thiếu ngày QĐ, thiếu phân loại. Theo số đo 11/12/2026: V = 504, A = 29, D = 0, 386 Vụ việc không có số/ngày QĐ. Đã có báo cáo chạy thử của SDC-09-01.

**Dữ liệu.** Công cụ nạp chạy với tuỳ chọn ghi thật; ghi lại mã lượt in ra.

**Các bước.**

1. Chạy công cụ ở chế độ ghi thật, chép mã lượt.
2. Đăng nhập qt, mở Sổ tạm đình chỉ, lọc Nguồn = Dữ liệu cũ; đọc số trên thẻ loại Vụ việc và Vụ án.
3. Chọn ngẫu nhiên 20 Vụ việc và 10 Vụ án đang TĐC; với mỗi hồ sơ lọc sổ theo hồ sơ gốc.
4. Mở 5 bản ghi: so đơn vị lưu giữ, cán bộ quản lý, số và ngày QĐ, mã với hồ sơ gốc.
5. Bật bộ lọc "Thiếu QĐ".

**Kết quả mong đợi.**

- Số bản ghi nguồn "Dữ liệu cũ": Vụ việc = V, Vụ án = A, đúng bằng số báo cáo chạy thử đã in.
- Mỗi hồ sơ trong 30 hồ sơ có đúng một bản ghi "Đang hiệu lực" ở Sổ TĐC; form hồ sơ có dải dẫn tới bản ghi.
- Trên mỗi bản ghi: đơn vị lưu giữ = tổ đang giữ hồ sơ, cán bộ quản lý = ĐTV của hồ sơ, số và ngày QĐ bằng của hồ sơ.
- Mã lấy năm của ngày QĐ; bản ghi thiếu ngày QĐ có mã mang năm tạo bản ghi.
- Bộ lọc "Thiếu QĐ" có 386 bản ghi Vụ việc (các hồ sơ không có số/ngày QĐ), ô QĐ của chúng để trống.
- Trạng thái của mọi Vụ việc, Vụ án không đổi; thẻ "Tạm đình chỉ" ở hai danh sách hồ sơ giữ nguyên số.

**Lỗi mà kịch bản này bắt.** Một hồ sơ TĐC bị bỏ sót hoặc nhận hai bản ghi.


### SDC-09-03 — Chạy lần hai tạo 0 bản ghi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-83 | RED | P1 / S2 | qt | cli | L10 bước 3 | QR-03, QR-06 | không |

**Điều kiện đầu.** Tiếp theo SDC-09-02 trên cùng bản sao. Ghi lại tổng số bản ghi hai sổ.

**Dữ liệu.** Công cụ nạp, chế độ ghi thật, chạy lại.

**Các bước.**

1. Chạy công cụ ở chế độ chạy thử; đọc báo cáo.
2. Chạy công cụ ở chế độ ghi thật lần hai.
3. Đếm tổng số bản ghi hai sổ; lọc sổ theo một hồ sơ gốc bất kỳ.

**Kết quả mong đợi.**

- Chạy thử lần này báo sẽ tạo 0 bản ghi.
- Lần ghi thật thứ hai báo đã tạo 0 bản ghi.
- Tổng số bản ghi không đổi; mỗi hồ sơ vẫn chỉ có một bản ghi đang hiệu lực.

**Lỗi mà kịch bản này bắt.** Chạy lại công cụ nhân đôi sổ.


### SDC-09-04 — Hoàn tác theo mã lượt xoá đúng các bản ghi của lượt, không chạm bản ghi khác

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-83 | E2E | P1 / S2 | qt | cli | L10 bước 3 | QR-04, QR-08, QR-06 | không |

**Điều kiện đầu.** Tiếp theo SDC-09-02 (đã có mã lượt). Sau khi nạp, tt1 đã thêm 2 bản ghi nhập tay và cb1 đã tạm đình chỉ thêm 1 Vụ việc qua hộp thoại (3 bản ghi không thuộc lượt). Ghi lại mã của ba bản ghi này.

**Dữ liệu.** Lệnh hoàn tác với mã lượt đã chép; một mã lượt không tồn tại "LUOT-KHONG-CO".

**Các bước.**

1. Chạy lệnh hoàn tác với mã lượt không tồn tại.
2. Chạy lệnh hoàn tác với mã lượt đúng.
3. Đăng nhập qt, lọc sổ theo Nguồn = Dữ liệu cũ; tìm ba bản ghi không thuộc lượt.
4. Mở một Vụ việc TĐC bất kỳ của lượt.
5. Chạy lại công cụ nạp ở chế độ chạy thử.

**Kết quả mong đợi.**

- Mã lượt không tồn tại: lệnh báo không tìm thấy lượt, không xoá gì.
- Sau hoàn tác: không còn bản ghi nguồn "Dữ liệu cũ" nào của lượt đó; lệnh in số bản ghi đã xoá bằng V + A + D.
- Ba bản ghi không thuộc lượt còn nguyên với mã cũ.
- Vụ việc vẫn ở Tạm đình chỉ với đủ các ô TĐC như trước khi nạp; không còn dải dẫn tới sổ.
- Chạy thử lại báo sẽ tạo đúng V + A + D bản ghi như lần đầu.

**Lỗi mà kịch bản này bắt.** Hoàn tác xoá theo nguồn "Dữ liệu cũ" nên cuốn theo bản ghi của lượt khác.


### SDC-09-05 — Bản ghi nạp có trạng thái trước lấy từ lịch sử; hồ sơ không có lịch sử thì để trống và phải chọn khi phục hồi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-84, AC-38 | EDGE | P1 / S2 | cb1 | web | L10; S-02; S-06 | QR-06, QR-20 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu ở trạng thái chưa nạp: VV-TDC-CU (lịch sử ghi vào TĐC từ Đang xác minh) và VV-TDC-CU-2 (không có dòng lịch sử nào), VA-TDC-CU. Quản trị vừa chạy công cụ nạp ở chế độ ghi thật.

**Dữ liệu.** Ba bản ghi nạp của VV-TDC-CU, VV-TDC-CU-2, VA-TDC-CU.

**Các bước.**

1. Đăng nhập cb1, mở bản ghi của VV-TDC-CU, đọc "Trạng thái trước".
2. Mở bản ghi của VV-TDC-CU-2, đọc "Trạng thái trước".
3. Ở bản ghi của VV-TDC-CU bấm "Phục hồi", đọc câu đầu rồi đóng.
4. Ở bản ghi của VV-TDC-CU-2 bấm "Phục hồi", đọc hộp thoại rồi đóng.

**Kết quả mong đợi.**

- Bản ghi của VV-TDC-CU: Nguồn "Dữ liệu cũ", "Trạng thái trước: Đang xác minh".
- Bản ghi của VV-TDC-CU-2: "Trạng thái trước" để trống (không bịa một giá trị).
- Hộp phục hồi của VV-TDC-CU nêu "sẽ trở về trạng thái Đang xác minh".
- Hộp phục hồi của VV-TDC-CU-2 bắt chọn Đang xác minh hoặc Đã phân công.

**Lỗi mà kịch bản này bắt.** Bản ghi nạp gán mặc định "Đang xác minh" cho mọi hồ sơ thiếu lịch sử.


### SDC-09-06 — Hồ sơ không có tổ: bản ghi nạp vào nhóm "Chưa có đơn vị lưu giữ", chỉ người có phạm vi Toàn bộ thấy

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-83, AC-96 | RED | P1 / S2 | ld | web | L10; S-01 | QR-07, QR-27 | không |

**Điều kiện đầu.** Bộ mẫu chưa nạp có 3 Vụ việc đang TĐC không thuộc tổ nào. Quản trị vừa chạy công cụ nạp ở chế độ ghi thật.

**Dữ liệu.** 3 bản ghi nạp không có đơn vị lưu giữ.

**Các bước.**

1. Đăng nhập ld (Toàn bộ), mở Sổ tạm đình chỉ, bật bộ lọc "Chưa có đơn vị lưu giữ".
2. Đăng nhập tt1 (Cả tổ), bật cùng bộ lọc; tìm mã của ba bản ghi.
3. Đăng nhập qt, mở một bản ghi trong ba bản ghi, bấm Sửa, chọn đơn vị lưu giữ T1, lưu.
4. tt1 tìm lại bản ghi đó.

**Kết quả mong đợi.**

- ld thấy đúng 3 bản ghi, ô Đơn vị lưu giữ trống.
- tt1 không thấy bản ghi nào trong ba bản ghi; bộ lọc ra danh sách trống với lời "không có kết quả theo bộ lọc".
- Sau khi qt gán đơn vị T1, bản ghi rời bộ lọc "Chưa có đơn vị lưu giữ"; bộ lọc còn 2 dòng.
- tt1 nay thấy bản ghi đó.

**Lỗi mà kịch bản này bắt.** Bản ghi không có đơn vị hiện với mọi tổ, hoặc không ai thấy để gán tổ.


### SDC-09-07 — Nạp dữ liệu cũ không tính, không ghi đè cột thời hiệu, rà soát, số lần TĐC đang có của hồ sơ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-R01, AC-83 | RED | P1 / S2 | qt | cli | L10; M-01, M-02 | QR-06 | không |

**Điều kiện đầu.** Bộ mẫu chưa nạp có: Vụ việc P đang TĐC với ngày hết thời hiệu nhập tay 01/01/2030, đã rà soát ngày 05/10/2026, số lần TĐC 3; Vụ án Q đang TĐC với các ô đó để trống. Chép lại các ô TĐC, thời hiệu, rà soát, số lần của P và Q.

**Dữ liệu.** Công cụ nạp, chế độ ghi thật.

**Các bước.**

1. Chạy công cụ nạp ở chế độ ghi thật.
2. Mở form P và Q, đọc lại các ô đã chép.
3. Mở hai bản ghi sổ tương ứng, đọc "Lần thứ".

**Kết quả mong đợi.**

- Trên P: ngày hết thời hiệu vẫn 01/01/2030, ngày rà soát vẫn 05/10/2026, số lần TĐC vẫn 3.
- Trên Q: ba ô đó vẫn trống (không bị điền giá trị tính).
- Bản ghi của P ghi "Lần thứ 3"; bản ghi của Q ghi "Lần thứ 1" (lấy đúng cột đang có, tối thiểu 1).

**Lỗi mà kịch bản này bắt.** Công cụ nạp tính lại thời hiệu và ghi vào hồ sơ, làm đổi số liệu Báo cáo TĐC.


### SDC-09-08 — Chạy lại công cụ nạp sổ sau CLI di trú dữ liệu hệ cũ: hồ sơ mới vào TĐC nhận bản ghi, bản ghi của hồ sơ đã rời TĐC mang cờ lệch, không tạo trùng

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-117 | E2E | P1 / S2 | qt | cli | L10 bước 4; S-01 | QR-06, QR-08, QR-03 | không |

**Điều kiện đầu.** Tiếp theo SDC-09-02 trên cùng bản sao (mọi hồ sơ TĐC/ĐC đã có bản ghi). Chọn Vụ việc A đang ở Đang xác minh, chưa có bản ghi sổ, và Vụ việc B đang Tạm đình chỉ có một bản ghi "Đang hiệu lực". Ghi lại tổng số bản ghi hai sổ.

**Dữ liệu.** Một lượt CLI di trú dữ liệu hệ cũ (có ghi trạng thái hồ sơ) đưa A sang Tạm đình chỉ và B sang Đã giải quyết. Sau đó công cụ nạp sổ: chạy thử, ghi thật, ghi thật lần hai.

**Các bước.**

1. Chạy CLI di trú dữ liệu hệ cũ theo dữ liệu ở cột Dữ liệu.
2. Đăng nhập qt, lọc Sổ tạm đình chỉ theo hồ sơ gốc A rồi B, mọi trạng thái.
3. Chạy công cụ nạp sổ ở chế độ chạy thử, đọc báo cáo; rồi chạy ở chế độ ghi thật.
4. Lọc sổ theo A và B; mở bản ghi của B; mở form B.
5. Chạy công cụ nạp sổ ghi thật lần hai; đếm tổng số bản ghi hai sổ.

**Kết quả mong đợi.**

- Ngay sau CLI di trú, trước khi đối soát: A ở Tạm đình chỉ mà sổ chưa có bản ghi của A; bản ghi của B vẫn "Đang hiệu lực" dù B đã ở Đã giải quyết.
- Chạy thử báo sẽ tạo 1 bản ghi và không ghi gì.
- Sau khi ghi thật: A có đúng một bản ghi "Đang hiệu lực" nguồn "Dữ liệu cũ".
- Bản ghi của B mang cờ "Lệch với hồ sơ gốc"; B vẫn ở Đã giải quyết.
- Lần ghi thật thứ hai tạo 0 bản ghi; tổng số bản ghi hai sổ tăng đúng 1 so với đầu kịch bản; không hồ sơ nào có hai bản ghi đang hiệu lực.

**Lỗi mà kịch bản này bắt.** Sau mỗi đợt di trú, sổ lệch với hồ sơ mà không ai biết: hồ sơ TĐC mới không có bản ghi, bản ghi cũ tiếp tục cảnh báo cho hồ sơ đã giải quyết.

