# UAT — Gắn, gộp, sửa, lưu trữ, xoá (07-gan-gop-luu-tru-xoa)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g07.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo SDC-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| SDC-07-01 | AC-67 | Gắn bản ghi chưa gắn vào hồ sơ chưa có bản ghi: có liên kết hai chiều, trạng thái trước lấy từ lịch sử |
| SDC-07-02 | AC-122 | Gắn sai hồ sơ: không có thao tác gỡ liên kết; quản trị "Đóng do đối soát" rồi chạy đối soát thì hồ sơ có bản ghi đúng |
| SDC-07-03 | AC-67, AC-103 | Hồ sơ gốc của bản ghi đã kết thúc bị xoá mềm: bản ghi còn, liên kết hiện "Hồ sơ gốc đã bị xoá" |
| SDC-07-04 | AC-68 | Gắn vào hồ sơ đã có bản ghi đang hiệu lực: so từng ô rồi gộp, bản ghi kia thành "Đã gộp" |
| SDC-07-05 | AC-68 | Gộp bản ghi Vụ án: thêm bị can chưa có theo họ tên không dấu + năm sinh |
| SDC-07-06 | AC-68, AC-121 | "Bỏ gộp" khi bản ghi đích chưa đổi kể từ lúc gộp đưa cả hai bản ghi về đúng như trước khi gộp |
| SDC-07-07 | AC-18, AC-67 | Ô chọn hồ sơ gốc chỉ có hồ sơ hợp lệ; không có hồ sơ hợp lệ thì nói rõ điều kiện; gọi thẳng bị từ chối |
| SDC-07-08 | AC-69 | Lưu trữ và Khôi phục lưu trữ bản ghi đã kết thúc: bản ghi đổi thẻ, hồ sơ gốc không đổi |
| SDC-07-09 | AC-69 | Bản ghi "Đang hiệu lực" không lưu trữ được |
| SDC-07-10 | AC-70 | Xoá bản ghi hợp lệ: hộp xác nhận nêu mã, số bị can, số dòng rà soát; xoá xong biến mất khỏi danh sách và thẻ đếm |
| SDC-07-11 | AC-71 | Bản ghi đã gắn hồ sơ hoặc đã phục hồi không xoá được; máy chủ từ chối và mời Lưu trữ |
| SDC-07-12 | AC-72 | Quản trị xoá kèm dữ liệu một bản ghi chưa gắn hồ sơ: phải gõ đúng mã |
| SDC-07-13 | AC-72 | Người không phải quản trị không thấy "Xoá kèm dữ liệu" và bị máy chủ từ chối; bản ghi đã từng gắn hồ sơ thì quản trị cũng không xoá được |
| SDC-07-14 | AC-73 | Bản ghi gắn Vụ án đã nhận quản trị: số QĐ, ngày QĐ, căn cứ chỉ đọc kèm chú thích |
| SDC-07-15 | AC-93 | Bản ghi "Đang hiệu lực" đã gắn: sửa phân loại hoặc ngày xảy ra ở sổ thì hồ sơ gốc đổi theo, và ngược lại |
| SDC-07-16 | AC-93 | Khi gắn hoặc gộp: giá trị của hồ sơ gốc thắng nếu có, ngược lại hồ sơ nhận giá trị của bản ghi |
| SDC-07-17 | AC-103 | Xoá mềm Vụ việc hoặc Vụ án đang Tạm đình chỉ bị từ chối; hồ sơ có bản ghi "Đang hiệu lực" thì lời từ chối kèm liên kết tới bản ghi |
| SDC-07-18 | AC-103 | Bản ghi lệch với hồ sơ gốc: hiện cờ, phục hồi bị từ chối, chỉ quản trị "Đóng do đối soát" kèm lý do |
| SDC-07-19 | AC-106 | Đổi đơn vị lưu giữ sang tổ ngoài phạm vi ghi của người sửa bị từ chối |
| SDC-07-20 | AC-106 | Sửa ngày quyết định sang năm khác không đổi mã bản ghi |
| SDC-07-21 | AC-110 | Gộp tổ chuyển bản ghi sổ của tổ nguồn sang tổ đích; hoàn tác gộp tổ trả lại |
| SDC-07-22 | AC-110 | Bản ghi của tổ đã ngừng hiện "(đã ngừng)"; khi sửa phải chọn tổ đang hoạt động |
| SDC-07-23 | AC-110 | Bản ghi Vụ án không có bị can hiện "Chưa xác định bị can" ở tab Bị can |
| SDC-07-24 | AC-121, AC-68 | "Bỏ gộp" bị từ chối khi bản ghi đích đã được sửa sau lúc gộp; lời báo nêu các ô đã đổi, hai bản ghi giữ nguyên |
| SDC-07-25 | AC-123, AC-93 | Bản ghi đã kết thúc giữ nguyên phân loại, ngày xảy ra, ngày hết thời hiệu lúc kết thúc khi hồ sơ gốc được sửa sau đó |

### SDC-07-01 — Gắn bản ghi chưa gắn vào hồ sơ chưa có bản ghi: có liên kết hai chiều, trạng thái trước lấy từ lịch sử

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-67 | E2E | P1 / S2 | cb1 | web | L8 bước 1, 3; S-09 | QR-01, QR-14, QR-08, QR-20 | không |

**Điều kiện đầu.** R-TAY-1 (Vụ việc, chưa gắn, T1). VV-TDC-CU đang TĐC, chưa có bản ghi sổ, lịch sử ghi vào TĐC từ Đang xác minh. Ghi lại thẻ "Chưa gắn hồ sơ gốc".

**Dữ liệu.** R-TAY-1 → VV-TDC-CU.

**Các bước.**

1. Đăng nhập cb1, mở R-TAY-1, bấm "Gắn hồ sơ gốc".
2. Gõ mã VV-TDC-CU, chọn, xác nhận.
3. Đọc form bản ghi.
4. Bấm dải liên kết hồ sơ gốc; ở form Vụ việc bấm dải dẫn tới sổ.
5. Về danh sách, đọc thẻ "Chưa gắn hồ sơ gốc".

**Kết quả mong đợi.**

- Vì VV-TDC-CU chưa có bản ghi đang hiệu lực nên bản ghi được gắn thẳng, không có màn so sánh.
- Form bản ghi hiện dải liên kết tới VV-TDC-CU và "Trạng thái trước: Đang xác minh".
- Dải mở đúng VV-TDC-CU; Vụ việc có dải "Đang tạm đình chỉ, bản ghi sổ TDC-…" mở ngược về R-TAY-1.
- Thẻ "Chưa gắn hồ sơ gốc" giảm 1.
- R-TAY-1 không còn nút Xoá (đã gắn hồ sơ).

**Lỗi mà kịch bản này bắt.** Bản ghi gắn xong không biết trạng thái trước nên sau này không phục hồi đúng được.


### SDC-07-02 — Gắn sai hồ sơ: không có thao tác gỡ liên kết; quản trị "Đóng do đối soát" rồi chạy đối soát thì hồ sơ có bản ghi đúng

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-122 | STATE | P1 / S2 | qt | web | L8 bước 4; L11 bước 4; L10 | QR-17, QR-27, QR-18, QR-04, QR-08 | không |

**Điều kiện đầu.** Tiếp theo SDC-07-01: R-TAY-1 đã được gắn thẳng vào VV-TDC-CU, nay phát hiện gắn nhầm (R-TAY-1 là của vụ khác). VV-TDC-CU đang Tạm đình chỉ. Ghi lại tổng số bản ghi Sổ TĐC.

**Dữ liệu.** Lý do đóng: "gắn nhầm hồ sơ, bản ghi giấy này thuộc vụ khác". Thân lệnh sửa bản ghi gọi thẳng: hồ sơ gốc để trống; hồ sơ gốc là VV-TDC-CU-2.

**Các bước.**

1. Đăng nhập cb1, mở R-TAY-1 ở chế độ Chi tiết và chế độ Sửa; tìm mọi nút hoặc ô cho phép bỏ hay đổi hồ sơ gốc.
2. Bằng phiên cb1, gọi thẳng máy chủ lệnh sửa R-TAY-1 với hai thân ở cột Dữ liệu.
3. Đăng nhập tt1, mở R-TAY-1, tìm nút "Đóng do đối soát".
4. Đăng nhập qt, mở R-TAY-1, bấm "Đóng do đối soát", để trống lý do, xác nhận; rồi nhập lý do, xác nhận.
5. Mở VV-TDC-CU; lọc Sổ tạm đình chỉ theo hồ sơ gốc VV-TDC-CU, mọi trạng thái.
6. Chạy công cụ nạp sổ (đối soát) ở chế độ ghi thật; lọc lại sổ theo VV-TDC-CU; chạy công cụ lần hai.

**Kết quả mong đợi.**

- Form của R-TAY-1 không có nút hay ô nào để bỏ hoặc đổi hồ sơ gốc đã gắn.
- Hai lệnh gọi thẳng không đổi được liên kết: R-TAY-1 vẫn gắn VV-TDC-CU.
- tt1 không thấy nút "Đóng do đối soát".
- qt: thiếu lý do thì bị chặn với lỗi cạnh ô; có lý do thì R-TAY-1 sang "Đóng do đối soát", lý do có trong tab Lịch sử; VV-TDC-CU vẫn ở Tạm đình chỉ.
- Sau khi chạy đối soát: VV-TDC-CU có đúng một bản ghi "Đang hiệu lực" mới, Nguồn "Dữ liệu cũ", trạng thái trước Đang xác minh (theo lịch sử); R-TAY-1 vẫn "Đóng do đối soát".
- Lần chạy thứ hai tạo 0 bản ghi; tổng số bản ghi Sổ TĐC tăng đúng 1 so với đầu kịch bản.

**Lỗi mà kịch bản này bắt.** Bản ghi gắn nhầm hồ sơ không có đường sửa; hoặc có đường bỏ liên kết, để lại một hồ sơ đang Tạm đình chỉ không có bản ghi sổ.

**Khối tầng sâu chưa khai.** access — lệnh sửa bản ghi và lệnh đóng do đối soát là route mới


### SDC-07-03 — Hồ sơ gốc của bản ghi đã kết thúc bị xoá mềm: bản ghi còn, liên kết hiện "Hồ sơ gốc đã bị xoá"

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-67, AC-103 | EDGE | P1 / S2 | tt1 | web | S-02; M-01 | QR-26, QR-17, QR-05 | không |

**Điều kiện đầu.** Một bản ghi "Đóng do đối soát" của T1 (gọi là R-DS) gắn Vụ việc VV-TN đang ở Tiếp nhận (dữ liệu lệch đã được quản trị đóng); VV-TN không có bản ghi "Đang hiệu lực" nào. R-PH-CU ở "Đã phục hồi", gắn một Vụ việc đang ở Đang xác minh. tt1 có quyền xoá hai Vụ việc này.

**Dữ liệu.** R-DS và VV-TN; R-PH-CU và Vụ việc gốc của nó.

**Các bước.**

1. Đăng nhập tt1, ở danh sách Vụ việc xoá Vụ việc gốc của R-PH-CU (đang ở Đang xác minh).
2. Xoá VV-TN (đang ở Tiếp nhận) bằng chức năng xoá của màn Vụ việc.
3. Mở Sổ tạm đình chỉ, lọc mọi trạng thái, mở R-DS.
4. Bấm vào chỗ liên kết hồ sơ gốc.

**Kết quả mong đợi.**

- Vụ việc gốc của R-PH-CU không xoá được: lời báo nói chỉ xoá được hồ sơ ở trạng thái Tiếp nhận; liên kết từ R-PH-CU tới Vụ việc vẫn mở được.
- Việc xoá VV-TN được phép (ở Tiếp nhận, không có bản ghi "Đang hiệu lực").
- R-DS vẫn còn trong sổ với đủ dữ liệu.
- Chỗ liên kết hồ sơ gốc của R-DS hiện chữ "Hồ sơ gốc đã bị xoá"; bấm vào không dẫn tới trang lỗi.

**Lỗi mà kịch bản này bắt.** Bản ghi biến mất khỏi sổ theo hồ sơ bị xoá, hoặc liên kết dẫn tới trang "không tìm thấy".


### SDC-07-04 — Gắn vào hồ sơ đã có bản ghi đang hiệu lực: so từng ô rồi gộp, bản ghi kia thành "Đã gộp"

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-68 | E2E | P1 / S2 | tt1 | web | L8 bước 2; S-09 | QR-21, QR-04, QR-08, QR-14 | không |

**Điều kiện đầu.** R-DO-1 đang hiệu lực gắn VV-DO-1: có số QĐ "145/QĐ", Tình trạng hồ sơ trống, Ghi chú trống. Một bản ghi nhập Excel chưa gắn của T1 (gọi là R-E): cùng vụ, số QĐ "145/QĐ-TĐC", Tình trạng hồ sơ "Kiểm diện", Ghi chú "sổ giấy trang 14". Chép lại mọi ô của cả hai bản ghi.

**Dữ liệu.** R-E → VV-DO-1.

**Các bước.**

1. Đăng nhập tt1, mở R-E, bấm "Gắn hồ sơ gốc", chọn VV-DO-1.
2. Đọc màn so sánh.
3. Xác nhận gộp.
4. Mở R-DO-1; mở danh sách mặc định; tìm R-E.
5. Mở tab Lịch sử của R-DO-1, bấm liên kết tới bản ghi đã gộp.

**Kết quả mong đợi.**

- Màn so sánh đặt hai bản ghi cạnh nhau theo từng ô và đánh dấu ô nào của R-DO-1 sẽ được điền (Tình trạng hồ sơ, Ghi chú) và ô nào giữ nguyên (số QĐ "145/QĐ").
- Sau khi gộp: R-DO-1 có Tình trạng hồ sơ "Kiểm diện", Ghi chú "sổ giấy trang 14"; số QĐ vẫn "145/QĐ" (ô đã có giá trị không bị ghi đè).
- R-E ở trạng thái "Đã gộp", trỏ tới R-DO-1, không còn trong danh sách mặc định và trong thẻ "Chưa gắn hồ sơ gốc".
- R-E mở được từ tab Lịch sử của R-DO-1.
- VV-DO-1 vẫn chỉ có một bản ghi đang hiệu lực.

**Lỗi mà kịch bản này bắt.** Gộp ghi đè số quyết định đúng của hồ sơ bằng số trong Excel.


### SDC-07-05 — Gộp bản ghi Vụ án: thêm bị can chưa có theo họ tên không dấu + năm sinh

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-68 | EDGE | P1 / S2 | tt1 | web | L8 bước 2 | QR-21 | không |

**Điều kiện đầu.** R-VA-2BC gắn VA-2BC có 2 bị can: "Lê Văn Cường" 1985, "Phạm Thị Dung" 1990. R-XL-VA chưa gắn có 3 bị can: "le van cuong" 1985, "Phạm Thị Dung" 1991, "Hoàng Văn Em" 1988.

**Dữ liệu.** R-XL-VA → VA-2BC.

**Các bước.**

1. Đăng nhập tt1, mở R-XL-VA, bấm "Gắn hồ sơ gốc", chọn VA-2BC, đọc phần bị can của màn so sánh, xác nhận.
2. Mở tab Bị can của R-VA-2BC.

**Kết quả mong đợi.**

- R-VA-2BC có 4 bị can: hai người cũ; thêm "Phạm Thị Dung" 1991 (khác năm sinh nên là người khác) và "Hoàng Văn Em" 1988.
- "le van cuong" 1985 không bị thêm lần hai (trùng họ tên không dấu + năm sinh).
- Màn so sánh đã nêu trước đúng hai người sẽ được thêm.

**Lỗi mà kịch bản này bắt.** Gộp nhân đôi bị can vì so tên có phân biệt dấu và hoa thường.


### SDC-07-06 — "Bỏ gộp" khi bản ghi đích chưa đổi kể từ lúc gộp đưa cả hai bản ghi về đúng như trước khi gộp

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-68, AC-121 | STATE | P1 / S2 | tt1 | web | L8 bước 4 | QR-04, QR-08, QR-06 | không |

**Điều kiện đầu.** Tiếp theo SDC-07-04 và SDC-07-05 (đã có bản chép mọi ô của bốn bản ghi trước khi gộp). Từ lúc gộp tới giờ không ai sửa R-DO-1 và R-VA-2BC (bản ghi đích chưa đổi).

**Dữ liệu.** R-E; R-XL-VA.

**Các bước.**

1. Đăng nhập tt1, mở R-E (từ lịch sử của R-DO-1), bấm "Bỏ gộp", xác nhận.
2. So R-E và R-DO-1 với bản chép trước khi gộp.
3. Làm tương tự với R-XL-VA; so R-XL-VA và R-VA-2BC với bản chép.

**Kết quả mong đợi.**

- R-E trở lại "Đang hiệu lực", chưa gắn hồ sơ, hiện lại ở danh sách mặc định.
- R-DO-1: Tình trạng hồ sơ và Ghi chú trở lại trống; mọi ô khác đúng như bản chép.
- R-VA-2BC trở lại đúng 2 bị can ban đầu; R-XL-VA có lại 3 bị can và "Đang hiệu lực".
- Lịch sử của cả bốn bản ghi có dòng gộp và dòng bỏ gộp.

**Lỗi mà kịch bản này bắt.** Bỏ gộp chỉ đổi trạng thái, để lại các ô và bị can đã chép sang bản ghi kia.


### SDC-07-07 — Ô chọn hồ sơ gốc chỉ có hồ sơ hợp lệ; không có hồ sơ hợp lệ thì nói rõ điều kiện; gọi thẳng bị từ chối

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-18, AC-67 | RED | P1 / S2 | cb1 | web | S-09; L8 lỗi | QR-20, QR-26, QR-27 | không |

**Điều kiện đầu.** R-TAY-1 (Vụ việc, Sổ TĐC, chưa gắn, T1). Một bản ghi Sổ ĐC chưa gắn của T1. Có một Vụ việc đang TĐC của T2 và VV-XM-1 (không ở TĐC). cb2 không sửa được hồ sơ của T1.

**Dữ liệu.** Chuỗi tìm "zzqq"; mã Vụ việc TĐC của T2; mã VV-XM-1.

**Các bước.**

1. Đăng nhập cb1, mở R-TAY-1, bấm "Gắn hồ sơ gốc", gõ "zzqq".
2. Mở bản ghi Sổ ĐC chưa gắn, bấm "Gắn hồ sơ gốc", gõ mã của VA-2BC (đang TĐC, không phải Đình chỉ) rồi mã VA-DC-1.
3. Bằng phiên cb1, gọi thẳng máy chủ lệnh gắn R-TAY-1 vào Vụ việc TĐC của T2, rồi vào VV-XM-1.

**Kết quả mong đợi.**

- Không có kết quả thì ô chọn nói rõ điều kiện: chỉ Vụ việc đang Tạm đình chỉ mà anh/chị sửa được.
- Ở Sổ ĐC, ô chọn chỉ ra Vụ án đang Đình chỉ (VA-DC-1), không ra VA-2BC.
- Hai lệnh gọi thẳng bị từ chối bằng lời; R-TAY-1 vẫn chưa gắn.

**Lỗi mà kịch bản này bắt.** Bản ghi Sổ ĐC gắn được vào Vụ án đang tạm đình chỉ.

**Khối tầng sâu chưa khai.** access — lệnh gắn hồ sơ gốc là route mới


### SDC-07-08 — Lưu trữ và Khôi phục lưu trữ bản ghi đã kết thúc: bản ghi đổi thẻ, hồ sơ gốc không đổi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-69 | STATE | P1 / S2 | cb1 | web | L11 bước 2; S-01 | QR-01, QR-08, QR-07 | không |

**Điều kiện đầu.** R-PH-CU ở "Đã phục hồi", chưa lưu trữ. Ghi lại thẻ "Đã phục hồi", "Đã lưu trữ" và trạng thái Vụ việc gốc.

**Dữ liệu.** R-PH-CU.

**Các bước.**

1. Đăng nhập cb1, bấm thẻ "Đã phục hồi", ở dòng R-PH-CU bấm "Lưu trữ".
2. Đọc hai thẻ; bấm thẻ "Đã lưu trữ".
3. Ở dòng R-PH-CU bấm "Khôi phục lưu trữ".
4. Đọc lại hai thẻ; mở Vụ việc gốc.

**Kết quả mong đợi.**

- Sau Lưu trữ: thông báo đã lưu trữ; R-PH-CU rời thẻ "Đã phục hồi" (giảm 1) và vào thẻ "Đã lưu trữ" (tăng 1).
- Ở thẻ "Đã lưu trữ", R-PH-CU vẫn ghi trạng thái "Đã phục hồi" và có nút "Khôi phục lưu trữ".
- Sau Khôi phục: hai thẻ về số ban đầu, R-PH-CU hiện lại ở thẻ "Đã phục hồi".
- Vụ việc gốc không đổi trạng thái, không có dòng lịch sử mới.

**Lỗi mà kịch bản này bắt.** Lưu trữ là đường một chiều, hoặc làm đổi trạng thái của bản ghi.


### SDC-07-09 — Bản ghi "Đang hiệu lực" không lưu trữ được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-69 | RED | P1 / S2 | cb1 | web | L11 bước 2 | QR-17, QR-05 | không |

**Điều kiện đầu.** R-DO-1 đang hiệu lực. R-HTH, R-CDC, R-GOP đã kết thúc.

**Dữ liệu.** R-DO-1; ba bản ghi đã kết thúc.

**Các bước.**

1. Đăng nhập cb1, mở R-DO-1 và dòng của nó ở danh sách, tìm nút "Lưu trữ".
2. Bằng phiên cb1, gọi thẳng máy chủ lệnh lưu trữ R-DO-1.
3. Đặt lọc mọi trạng thái, tìm nút "Lưu trữ" ở R-HTH, R-CDC, R-GOP.

**Kết quả mong đợi.**

- R-DO-1 không có nút "Lưu trữ".
- Lệnh gọi thẳng bị từ chối với lời nói bản ghi đang hiệu lực còn hạn phải theo dõi; R-DO-1 vẫn ở danh sách mặc định.
- R-HTH (Hết thời hiệu), R-CDC (Chuyển đình chỉ), R-GOP (Đã gộp) đều có nút "Lưu trữ".

**Lỗi mà kịch bản này bắt.** Bản ghi còn hạn pháp lý bị ẩn khỏi danh sách theo dõi.

**Khối tầng sâu chưa khai.** lệnh lưu trữ là route mới, chưa có địa chỉ


### SDC-07-10 — Xoá bản ghi hợp lệ: hộp xác nhận nêu mã, số bị can, số dòng rà soát; xoá xong biến mất khỏi danh sách và thẻ đếm

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-70 | E2E | P1 / S2 | cb1 | web | L11 bước 3; S-02 → S-01 | QR-04, QR-01, QR-08, QR-13 | không |

**Điều kiện đầu.** R-XL-VA (Vụ án, Excel, chưa từng gắn, đang hiệu lực, 3 bị can, 1 dòng rà soát), cán bộ quản lý cb1. Ghi lại thẻ "Đang hiệu lực", "Chưa gắn hồ sơ gốc" và số trên thẻ loại Vụ án.

**Dữ liệu.** R-XL-VA.

**Các bước.**

1. Đăng nhập cb1, mở R-XL-VA ở chế độ Sửa, bấm F3.
2. Đọc hộp xác nhận; bấm huỷ.
3. Bấm F3 lại, xác nhận.
4. Đọc danh sách và ba thẻ; tìm mã của R-XL-VA với lọc mọi trạng thái.
5. Mở địa chỉ cũ của bản ghi.

**Kết quả mong đợi.**

- Hộp xác nhận nêu mã của R-XL-VA, "3 bị can" và "1 lần rà soát" sẽ mất.
- Bấm huỷ thì không có gì bị xoá.
- Sau khi xác nhận: thông báo đã xoá; màn hình về danh sách.
- Bản ghi không còn ở bất kỳ thẻ nào; ba thẻ mỗi thẻ giảm 1.
- Địa chỉ cũ báo không tìm thấy bằng lời, có nút về danh sách.

**Lỗi mà kịch bản này bắt.** Hộp xác nhận không nói sẽ mất bị can và rà soát, hoặc thẻ đếm còn tính bản ghi đã xoá.


### SDC-07-11 — Bản ghi đã gắn hồ sơ hoặc đã phục hồi không xoá được; máy chủ từ chối và mời Lưu trữ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-71 | RED | P1 / S2 | cb1 | web | L11 bước 3 | QR-17, QR-05, QR-27 | không |

**Điều kiện đầu.** R-DO-1 (đã gắn, đang hiệu lực). R-PH-CU (Đã phục hồi).

**Dữ liệu.** R-DO-1; R-PH-CU.

**Các bước.**

1. Đăng nhập tt1, mở R-DO-1 và R-PH-CU, tìm nút Xoá; bấm F3.
2. Bằng phiên tt1, gọi thẳng máy chủ lệnh xoá R-DO-1 và R-PH-CU.
3. Đọc lại hai bản ghi.

**Kết quả mong đợi.**

- Cả hai không có nút Xoá; F3 không làm gì.
- Lệnh xoá R-DO-1 bị từ chối với lời nói bản ghi đã gắn hồ sơ gốc.
- Lệnh xoá R-PH-CU bị từ chối kèm lời mời dùng Lưu trữ.
- Hai bản ghi còn nguyên.

**Lỗi mà kịch bản này bắt.** Xoá một bản ghi đang gắn hồ sơ làm Vụ việc TĐC mất bản ghi sổ.

**Khối tầng sâu chưa khai.** access — lệnh xoá là route mới


### SDC-07-12 — Quản trị xoá kèm dữ liệu một bản ghi chưa gắn hồ sơ: phải gõ đúng mã

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-72 | E2E | P1 / S2 | qt | web | L11; S-02 | QR-04, QR-18, QR-01, QR-08 | không |

**Điều kiện đầu.** R-1999 chưa gắn hồ sơ; tt1 đã ghi nhận hết thời hiệu cho nó nên nó ở "Hết thời hiệu" (không còn xoá thường được). Nó có 2 dòng rà soát.

**Dữ liệu.** Mã thật của R-1999 (dạng TDC-1999-…); mã gõ sai: đổi một chữ số cuối.

**Các bước.**

1. Đăng nhập qt, mở R-1999, bấm "Xoá kèm dữ liệu".
2. Đọc màn xác nhận.
3. Gõ mã sai, bấm xác nhận.
4. Gõ đúng mã, xác nhận.
5. Tìm mã đó với lọc mọi trạng thái; mở nhật ký kiểm toán.

**Kết quả mong đợi.**

- Màn xác nhận nêu mã bản ghi và số bản ghi phụ sẽ mất (2 lần rà soát, số bị can nếu có).
- Gõ sai mã: bị từ chối, lỗi cạnh ô, bản ghi còn nguyên.
- Gõ đúng: bản ghi bị xoá, có thông báo, màn hình về danh sách.
- Tìm không ra bản ghi ở thẻ nào.
- Nhật ký có một dòng xoá kèm dữ liệu: người qt, lúc, mã bản ghi; không có nội dung vụ việc.

**Lỗi mà kịch bản này bắt.** Xoá kèm dữ liệu chạy mà không cần gõ lại mã.


### SDC-07-13 — Người không phải quản trị không thấy "Xoá kèm dữ liệu" và bị máy chủ từ chối; bản ghi đã từng gắn hồ sơ thì quản trị cũng không xoá được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-72 | RED | P1 / S2 | tt1 | web | L11 | QR-27, QR-05 | không |

**Điều kiện đầu.** Một bản ghi chưa gắn ở "Hết thời hiệu" của T1 (gọi là R-K). R-PH-CU đã gắn hồ sơ.

**Dữ liệu.** Mã đúng của R-K và của R-PH-CU.

**Các bước.**

1. Đăng nhập tt1, mở R-K, tìm nút "Xoá kèm dữ liệu".
2. Bằng phiên tt1, gọi thẳng máy chủ lệnh xoá kèm dữ liệu R-K với mã đúng.
3. Đăng nhập qt, mở R-PH-CU, tìm nút "Xoá kèm dữ liệu"; gọi thẳng lệnh đó với mã đúng của R-PH-CU.

**Kết quả mong đợi.**

- tt1 không thấy nút; lệnh gọi thẳng của tt1 bị từ chối (403); R-K còn nguyên.
- Với R-PH-CU (đã gắn hồ sơ gốc): qt không có nút và lệnh gọi thẳng bị từ chối; bản ghi còn nguyên.

**Lỗi mà kịch bản này bắt.** Tổ trưởng xoá được dữ liệu lịch sử bằng lệnh gọi thẳng.

**Khối tầng sâu chưa khai.** access — lệnh xoá kèm dữ liệu là route mới


### SDC-07-14 — Bản ghi gắn Vụ án đã nhận quản trị: số QĐ, ngày QĐ, căn cứ chỉ đọc kèm chú thích

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-73 | RED | P1 / S2 | cb1 | web | L11 bước 1; S-02 | QR-17, QR-05, QR-29 | không |

**Điều kiện đầu.** VA-2BC đã nhận quản trị; R-VA-2BC gắn VA-2BC. R-XL-VA là bản ghi Vụ án chưa gắn. R-DO-1 gắn Vụ việc.

**Dữ liệu.** Số QĐ mới "999/QĐ".

**Các bước.**

1. Đăng nhập cb1, mở R-VA-2BC, bấm Sửa, sang tab "Quyết định và căn cứ".
2. Đổi Ghi chú và Tình trạng hồ sơ, lưu.
3. Bằng phiên cb1, gọi thẳng máy chủ lệnh sửa số QĐ của R-VA-2BC thành "999/QĐ".
4. Mở R-XL-VA và R-DO-1 ở chế độ Sửa, xem ba ô đó.

**Kết quả mong đợi.**

- Ở R-VA-2BC, ba ô số QĐ, ngày QĐ, căn cứ bị khoá và có chú thích "Đổi bằng hành động pháp lý tại Vụ án".
- Ghi chú và Tình trạng hồ sơ sửa và lưu được.
- Lệnh gọi thẳng không đổi được số QĐ: bị từ chối, số QĐ còn nguyên.
- Ở R-XL-VA (chưa gắn) và R-DO-1 (Vụ việc), ba ô đó sửa được.

**Lỗi mà kịch bản này bắt.** Sửa số quyết định ở sổ làm lệch với sổ quyết định của Vụ án đã nhận quản trị.

**Khối tầng sâu chưa khai.** lệnh sửa bản ghi là route mới, chưa có địa chỉ


### SDC-07-15 — Bản ghi "Đang hiệu lực" đã gắn: sửa phân loại hoặc ngày xảy ra ở sổ thì hồ sơ gốc đổi theo, và ngược lại

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-93 | E2E | P1 / S2 | cb1 | web | S-02 ↔ M-01 | QR-06, QR-08, QR-09 | không |

**Điều kiện đầu.** R-KHONG-MAU đang hiệu lực, gắn một Vụ việc (gọi là VV-K): Nghiêm trọng, xảy ra 08/03/2018, D 08/03/2028 ở cả hai nơi.

**Dữ liệu.** Ở sổ: đổi phân loại sang Rất nghiêm trọng. Ở Vụ việc: đổi ngày xảy ra sang 08/03/2019.

**Các bước.**

1. Đăng nhập cb1, mở R-KHONG-MAU, đổi Phân loại sang Rất nghiêm trọng, lưu.
2. Mở form VV-K, đọc Phân loại tội phạm và ngày hết thời hiệu.
3. Ở form VV-K đổi Ngày xảy ra thành 08/03/2019, lưu.
4. Mở R-KHONG-MAU, đọc Ngày xảy ra và ngày hết thời hiệu; đọc ô Thời hiệu ở danh sách sổ.

**Kết quả mong đợi.**

- Sau bước 1: VV-K có Phân loại "Rất nghiêm trọng" và ngày hết thời hiệu 08/03/2033, bằng bản ghi.
- Sau bước 3: bản ghi có Ngày xảy ra 08/03/2019 và ngày hết thời hiệu 08/03/2034; Vụ việc cũng 08/03/2034.
- Ở mọi thời điểm ngày hết thời hiệu trên sổ, trên Vụ việc và ở danh sách là một.
- Tab Lịch sử của bản ghi có dòng cho cả thay đổi làm từ phía Vụ việc.

**Lỗi mà kịch bản này bắt.** Sổ và hồ sơ gốc giữ hai ngày hết thời hiệu khác nhau, báo cáo và cảnh báo nói hai điều.


### SDC-07-16 — Khi gắn hoặc gộp: giá trị của hồ sơ gốc thắng nếu có, ngược lại hồ sơ nhận giá trị của bản ghi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-93 | DECISION | P1 / S2 | cb1 | web | L8; S-09 | QR-21, QR-06 | không |

**Điều kiện đầu.** (a) VV-TDC-CU chưa có phân loại, chưa có ngày xảy ra; bản ghi chưa gắn R-A có Nghiêm trọng, xảy ra 10/10/2020. (b) VV-TDC-CU-2 đã có phân loại Ít nghiêm trọng, xảy ra 01/01/2022; bản ghi chưa gắn R-B có Rất nghiêm trọng, xảy ra 05/05/2015.

**Dữ liệu.** R-A → VV-TDC-CU; R-B → VV-TDC-CU-2.

**Các bước.**

1. Đăng nhập cb1, gắn R-A vào VV-TDC-CU.
2. Mở form VV-TDC-CU và R-A.
3. Gắn R-B vào VV-TDC-CU-2.
4. Mở form VV-TDC-CU-2 và R-B.

**Kết quả mong đợi.**

- (a) VV-TDC-CU nhận Phân loại Nghiêm trọng, Ngày xảy ra 10/10/2020; ngày hết thời hiệu 10/10/2030 ở cả hai nơi.
- (b) R-B đổi theo hồ sơ: Ít nghiêm trọng, 01/01/2022; ngày hết thời hiệu 01/01/2027 ở cả hai nơi; giá trị riêng cũ của R-B (Rất nghiêm trọng, 05/05/2015) không còn hiện ở ô nào.
- Sau cả hai lần gắn, ngày hết thời hiệu ở danh sách sổ bằng ngày trên form Vụ việc.

**Lỗi mà kịch bản này bắt.** Gắn bản ghi Excel làm ghi đè phân loại đã xác định trên Vụ việc.


### SDC-07-17 — Xoá mềm Vụ việc hoặc Vụ án đang Tạm đình chỉ bị từ chối; hồ sơ có bản ghi "Đang hiệu lực" thì lời từ chối kèm liên kết tới bản ghi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-103 | RED | P1 / S2 | tt1 | web | L11 bước 5; M-01, M-02 | QR-05, QR-14 | không |

**Điều kiện đầu.** VV-DO-1 đang Tạm đình chỉ, có R-DO-1 đang hiệu lực; VA-2BC đang Tạm đình chỉ, có R-VA-2BC đang hiệu lực. tt1 có quyền xoá hai hồ sơ này và có quyền xem sổ. kq có quyền xoá Vụ việc của T10 nhưng không có quyền xem sổ; T10 có một Vụ việc đang Tạm đình chỉ kèm bản ghi đang hiệu lực.

**Dữ liệu.** VV-DO-1; VA-2BC; Vụ việc đang TĐC của T10.

**Các bước.**

1. Đăng nhập tt1, ở danh sách Vụ việc bấm xoá VV-DO-1 và xác nhận.
2. Đọc lời báo, bấm liên kết.
3. Làm tương tự với VA-2BC ở danh sách Vụ án.
4. Đăng nhập kq, bấm xoá Vụ việc đang TĐC của T10; đọc lời báo.
5. Tìm lại ba hồ sơ ở danh sách; mở ba bản ghi sổ bằng qt.

**Kết quả mong đợi.**

- Việc xoá VV-DO-1 bị từ chối: lời báo nói chỉ xoá được hồ sơ ở trạng thái Tiếp nhận và hồ sơ này đang có bản ghi sổ đang hiệu lực, kèm liên kết mở đúng R-DO-1.
- Việc xoá VA-2BC bị từ chối tương tự, liên kết mở đúng R-VA-2BC.
- kq cũng bị từ chối; lời báo của kq không có liên kết tới sổ (không có quyền xem sổ).
- Ba hồ sơ còn trong danh sách với trạng thái Tạm đình chỉ; ba bản ghi sổ vẫn "Đang hiệu lực".

**Lỗi mà kịch bản này bắt.** Hồ sơ bị xoá để lại bản ghi sổ mồ côi còn hạn pháp lý, hoặc lời từ chối không chỉ cho người dùng bản ghi đang chặn.


### SDC-07-18 — Bản ghi lệch với hồ sơ gốc: hiện cờ, phục hồi bị từ chối, chỉ quản trị "Đóng do đối soát" kèm lý do

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-103 | E2E | P1 / S2 | qt | web | L11 bước 4; L5 lỗi | QR-05, QR-27, QR-18, QR-04, QR-32 | không |

**Điều kiện đầu.** Bộ mẫu có một bản ghi lệch R-LECH: "Đang hiệu lực", của T1, gắn một Vụ việc mà dữ liệu thử đã đưa sang "Đã giải quyết" không qua sổ.

**Dữ liệu.** Lý do đóng: "hồ sơ đã giải quyết theo QĐ 40/QĐ ngày 01/09/2026, bản ghi không được đóng lúc đó".

**Các bước.**

1. Đăng nhập tt1, mở R-LECH, đọc cờ và thanh nút.
2. Bấm "Phục hồi", nhập QĐ hợp lệ, xác nhận.
3. Tìm nút "Đóng do đối soát".
4. Đăng nhập qt, mở R-LECH, bấm "Đóng do đối soát", để trống lý do, xác nhận; rồi nhập lý do, xác nhận.
5. Đọc trạng thái bản ghi và Vụ việc gốc.

**Kết quả mong đợi.**

- R-LECH hiện cờ "Lệch với hồ sơ gốc".
- Phục hồi bị từ chối; lời báo nêu trạng thái hiện tại của hồ sơ ("Đã giải quyết") và mời quản trị "Đóng do đối soát".
- tt1 không thấy nút "Đóng do đối soát".
- qt: thiếu lý do thì bị chặn; có lý do thì bản ghi sang "Đóng do đối soát", cờ lệch mất, lý do có trong tab Lịch sử.
- Vụ việc gốc vẫn "Đã giải quyết", không có dòng lịch sử trạng thái mới.

**Lỗi mà kịch bản này bắt.** Bản ghi lệch kẹt mãi ở "Đang hiệu lực" và tiếp tục sinh cảnh báo thời hiệu.


### SDC-07-19 — Đổi đơn vị lưu giữ sang tổ ngoài phạm vi ghi của người sửa bị từ chối

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-106 | RED | P1 / S2 | cb1 | web | S-02 | QR-20, QR-27, QR-05 | không |

**Điều kiện đầu.** R-TAY-1 của T1. cb1 ghi được ở T1 và tổ con T1N, không ghi được ở T2.

**Dữ liệu.** Đơn vị mới: T1N (trong phạm vi), T2 (ngoài phạm vi).

**Các bước.**

1. Đăng nhập cb1, mở R-TAY-1 ở chế độ Sửa, mở ô Đơn vị lưu giữ, gõ "so 2".
2. Chọn T1N, lưu.
3. Bằng phiên cb1, gọi thẳng máy chủ lệnh sửa đơn vị lưu giữ của R-TAY-1 thành T2.

**Kết quả mong đợi.**

- Ô Đơn vị lưu giữ không liệt kê T2.
- Đổi sang T1N lưu được; bản ghi hiện đơn vị T1N.
- Lệnh gọi thẳng sang T2 bị từ chối bằng lời; đơn vị vẫn là T1N.

**Lỗi mà kịch bản này bắt.** Cán bộ đẩy bản ghi sang tổ khác bằng lệnh gọi thẳng, làm bản ghi biến mất khỏi tổ mình.

**Khối tầng sâu chưa khai.** access — lệnh sửa bản ghi là route mới


### SDC-07-20 — Sửa ngày quyết định sang năm khác không đổi mã bản ghi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-106 | EDGE | P1 / S2 | cb1 | web | S-02 | QR-06, QR-14 | không |

**Điều kiện đầu.** R-TAY-1 có mã TDC-2026-… và ngày QĐ 03/03/2026.

**Dữ liệu.** Ngày QĐ mới 03/03/2025.

**Các bước.**

1. Đăng nhập cb1, chép mã và địa chỉ của R-TAY-1.
2. Sửa ngày QĐ thành 03/03/2025, lưu.
3. Đọc mã ở form và danh sách; mở lại địa chỉ đã chép.

**Kết quả mong đợi.**

- Ngày QĐ là 03/03/2025.
- Mã bản ghi vẫn là TDC-2026-… như cũ ở form, danh sách và tệp xuất.
- Địa chỉ đã chép vẫn mở đúng bản ghi.

**Lỗi mà kịch bản này bắt.** Mã bị cấp lại theo năm mới làm đứt các liên kết và thông báo đã gửi.


### SDC-07-21 — Gộp tổ chuyển bản ghi sổ của tổ nguồn sang tổ đích; hoàn tác gộp tổ trả lại

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-110 | E2E | P1 / S2 | qt | web | màn quản lý Tổ; S-01 | QR-08, QR-06, QR-07 | không |

**Điều kiện đầu.** T1N có 5 bản ghi sổ (trong đó có R-T1N). Đăng nhập ld, ghi lại số bản ghi theo bộ lọc Đơn vị lưu giữ = T1N và = T2.

**Dữ liệu.** Gộp T1N vào T2 bằng chức năng gộp tổ đang có của màn quản lý Tổ.

**Các bước.**

1. Đăng nhập qt, gộp T1N vào T2.
2. Đăng nhập ld, lọc Sổ tạm đình chỉ theo Đơn vị lưu giữ = T2; mở R-T1N.
3. Đăng nhập tt2, tìm R-T1N.
4. Đăng nhập qt, hoàn tác gộp tổ.
5. ld lọc lại theo T1N và T2.

**Kết quả mong đợi.**

- Sau khi gộp: 5 bản ghi của T1N có đơn vị lưu giữ là T2; số bản ghi của T2 tăng đúng 5.
- tt2 thấy R-T1N trong danh sách của mình.
- Sau khi hoàn tác: 5 bản ghi trở về T1N; số của T2 về như ban đầu; tt2 không còn thấy R-T1N.

**Lỗi mà kịch bản này bắt.** Gộp tổ bỏ quên bản ghi sổ, để chúng treo ở một tổ không còn ai xem.


### SDC-07-22 — Bản ghi của tổ đã ngừng hiện "(đã ngừng)"; khi sửa phải chọn tổ đang hoạt động

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-110 | EDGE | P1 / S2 | qt | web | S-01, S-02 | QR-20, QR-18, QR-32 | không |

**Điều kiện đầu.** Quản trị vừa tạm ngừng tổ T1N (chức năng ngừng tổ đang có). R-T1N có đơn vị lưu giữ T1N.

**Dữ liệu.** R-T1N; tổ thay thế T1.

**Các bước.**

1. Đăng nhập qt, mở Sổ tạm đình chỉ, tìm R-T1N, đọc cột Đơn vị lưu giữ.
2. Mở R-T1N ở chế độ Sửa, đổi Ghi chú, bấm lưu khi ô Đơn vị lưu giữ còn là T1N.
3. Mở ô Đơn vị lưu giữ, tìm T1N.
4. Chọn T1, lưu.

**Kết quả mong đợi.**

- Bản ghi còn nguyên; cột Đơn vị lưu giữ hiện tên T1N kèm "(đã ngừng)".
- Lưu khi đơn vị còn là tổ đã ngừng bị chặn với lỗi cạnh ô yêu cầu chọn tổ đang hoạt động; Ghi chú đã gõ còn nguyên.
- Ô chọn không liệt kê T1N.
- Chọn T1 thì lưu được.

**Lỗi mà kịch bản này bắt.** Bản ghi của tổ đã ngừng biến mất khỏi danh sách.


### SDC-07-23 — Bản ghi Vụ án không có bị can hiện "Chưa xác định bị can" ở tab Bị can

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-110 | EDGE | P1 / S2 | cb1 | web | S-02 tab Bị can; S-01 | QR-26 | không |

**Điều kiện đầu.** R-VA-0BC (Vụ án TĐC vì chưa xác định được bị can, không có bị can).

**Dữ liệu.** R-VA-0BC.

**Các bước.**

1. Đăng nhập cb1, mở R-VA-0BC, sang tab Bị can.
2. Bấm Sửa, đổi Ghi chú, lưu mà không thêm bị can.
3. Đọc ô Số bị can ở danh sách.

**Kết quả mong đợi.**

- Tab Bị can hiện "Chưa xác định bị can", không phải bảng trống không lời.
- Bản ghi lưu được khi không có bị can nào (không bị coi là thiếu ô bắt buộc).
- Ô Số bị can ở danh sách là 0.

**Lỗi mà kịch bản này bắt.** Form bắt buộc phải có ít nhất một bị can nên vụ án chưa rõ bị can không lưu được.


### SDC-07-24 — "Bỏ gộp" bị từ chối khi bản ghi đích đã được sửa sau lúc gộp; lời báo nêu các ô đã đổi, hai bản ghi giữ nguyên

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-121, AC-68 | RED | P1 / S2 | tt1 | web | L8 bước 4; S-09 | QR-05, QR-04, QR-17 | không |

**Điều kiện đầu.** Tiếp theo SDC-07-04: R-E đã gộp vào R-DO-1 (R-DO-1 nhận Tình trạng hồ sơ "Kiểm diện", Ghi chú "sổ giấy trang 14"). Sau lúc gộp, cb1 đã sửa R-DO-1: Ghi chú thành "sổ giấy trang 14, đã đối chiếu", Tình trạng hồ sơ thành "Mất". Chép lại mọi ô của R-DO-1 và R-E.

**Dữ liệu.** R-E; R-DO-1.

**Các bước.**

1. Đăng nhập tt1, mở R-E (từ tab Lịch sử của R-DO-1), bấm "Bỏ gộp", xác nhận.
2. Đọc lời báo.
3. Bằng phiên tt1, gọi thẳng máy chủ lệnh bỏ gộp R-E.
4. Mở R-E và R-DO-1, so với bản chép; mở tab Lịch sử của hai bản ghi.

**Kết quả mong đợi.**

- Bỏ gộp bị từ chối; lời báo nói bản ghi đích đã thay đổi kể từ lúc gộp và nêu tên các ô đã đổi: Ghi chú, Tình trạng hồ sơ.
- Lệnh gọi thẳng cũng bị từ chối với cùng lý do.
- R-E vẫn "Đã gộp" và trỏ tới R-DO-1; R-DO-1 giữ đúng mọi ô như bản chép (Ghi chú "sổ giấy trang 14, đã đối chiếu", Tình trạng hồ sơ "Mất").
- Tab Lịch sử của hai bản ghi không có dòng bỏ gộp.

**Lỗi mà kịch bản này bắt.** Bỏ gộp muộn đưa bản ghi đích về ảnh chụp lúc gộp, xoá mất những gì cán bộ đã sửa sau đó.

**Khối tầng sâu chưa khai.** lệnh bỏ gộp là route mới, chưa có địa chỉ


### SDC-07-25 — Bản ghi đã kết thúc giữ nguyên phân loại, ngày xảy ra, ngày hết thời hiệu lúc kết thúc khi hồ sơ gốc được sửa sau đó

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-123, AC-93 | EDGE | P1 / S2 | cb1 | web | S-02 ↔ M-01 | QR-06, QR-08, QR-17 | không |

**Điều kiện đầu.** R-PH-1 ở "Đã phục hồi" (phục hồi 08/12/2026), gắn Vụ việc VV-P đang ở Đang xác minh; lúc kết thúc bản ghi có Nghiêm trọng, xảy ra 08/03/2018, ngày hết thời hiệu 08/03/2028. R-KHONG-MAU đang hiệu lực gắn VV-K với cùng ba giá trị (đối chứng).

**Dữ liệu.** Ở form VV-P: đổi Phân loại sang Rất nghiêm trọng, Ngày xảy ra sang 08/03/2019. Làm cùng thay đổi ở form VV-K.

**Các bước.**

1. Đăng nhập cb1, mở form VV-P, đổi Phân loại và Ngày xảy ra, lưu.
2. Mở Sổ tạm đình chỉ, thẻ "Đã phục hồi", mở R-PH-1; đọc Phân loại, Ngày xảy ra, ngày hết thời hiệu và tab Lịch sử.
3. Làm cùng thay đổi ở form VV-K; mở R-KHONG-MAU.
4. Mở R-PH-1 ở chế độ Sửa, thử đổi Phân loại.

**Kết quả mong đợi.**

- Form VV-P lưu được và hiện Rất nghiêm trọng, 08/03/2019.
- R-PH-1 vẫn ghi Nghiêm trọng, 08/03/2018, ngày hết thời hiệu 08/03/2028; tab Lịch sử không có dòng sửa mới.
- R-KHONG-MAU (đang hiệu lực) đổi theo hồ sơ: Rất nghiêm trọng, 08/03/2019, ngày hết thời hiệu 08/03/2034, bằng form VV-K.
- Ở R-PH-1, ô Phân loại bị khoá (bản ghi đã phục hồi chỉ sửa được Ghi chú).

**Lỗi mà kịch bản này bắt.** Sửa hồ sơ sau khi phục hồi viết lại ngày hết thời hiệu của lần tạm đình chỉ đã kết thúc, làm sai sổ lịch sử.

