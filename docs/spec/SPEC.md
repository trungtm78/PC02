# SPEC — Sổ Tạm đình chỉ và Sổ Đình chỉ

Phần bổ sung trên hệ thống PC02 Case Management. Hiện trạng: `as-is.md`. Research: `research.md`. Vòng hỏi: `intake.md`.

Từ dùng thống nhất: **Sổ TĐC** (tạm đình chỉ Vụ việc và Vụ án), **Sổ ĐC** (đình chỉ Vụ án), **bản ghi sổ** (một lần TĐC hoặc ĐC), **hồ sơ gốc** (Vụ việc hoặc Vụ án mà bản ghi sổ gắn vào), **thời hiệu** (ngày hết thời hiệu truy cứu TNHS).

## 1. Bối cảnh, mục tiêu, phạm vi

| Mục | Nội dung |
| --- | --- |
| Bối cảnh | PC02 theo dõi hồ sơ TĐC bằng Excel (`docs/Requirements/Mẫu Module quản lý Tạm đình chỉ.xlsx`). Hệ thống có trạng thái TĐC/ĐC nhưng không có sổ, không nhớ trạng thái trước, không tính thời hiệu, ba đường ghi lệch nhau (`as-is.md` L1–L8). Production: 504 Vụ việc và 29 Vụ án đang TĐC |
| Mục tiêu | (1) Sổ TĐC và Sổ ĐC là dữ liệu có lịch sử; (2) ba nguồn: nhập Excel, chuyển từ hồ sơ, nhập tay; (3) phục hồi về trạng thái trước; (4) tự tính thời hiệu và cảnh báo; (5) thao tác như màn Đơn thư |
| Trong phạm vi | Hai sổ (danh sách, form, nhập Excel, xuất Excel); một cửa ghi TĐC/ĐC/phục hồi cho Vụ việc và Vụ án; phân loại tội phạm cho Vụ việc; thời hiệu, cảnh báo, chuông; rà soát định kỳ; nạp dữ liệu TĐC đang có; quyền và nhật ký; sửa các chỗ lệch L1–L7 |
| Ngoài phạm vi | App điện thoại; kết nối phần mềm VKS; in QĐ TĐC/ĐC/phục hồi ra Word; màn kế hoạch khắc phục lý do TĐC; đính kèm tệp vào bản ghi sổ; Đình chỉ Vụ việc; TĐC của Đơn thư; TĐC hoặc phục hồi riêng từng bị can khi Vụ án vẫn đang điều tra; một bản ghi nhiều điều luật khác mức (bản ghi lấy một điều luật chính); tự gợi ý "không áp dụng thời hiệu" theo điều luật; cảnh báo riêng cho kỳ rà soát 6 tháng và 1 năm |

## 2. Vai trò và ma trận phân quyền

Hệ thống phân quyền theo tổ (mẫu quyền gán cho tổ), không theo tên vai trò. Hai tài nguyên mới: **Sổ TĐC** (`SuspensionEntry`) và **Sổ ĐC** (`DiscontinuationEntry`); ma trận dưới áp cho từng tài nguyên. Mỗi quyền có mức phạm vi (Chỉ của mình / Đúng tổ / Cả tổ / Toàn bộ) như Vụ việc; "tổ" của bản ghi là Đơn vị lưu giữ, "của mình" là Cán bộ quản lý hồ sơ.

| Thao tác | Quyền | Cán bộ quản lý hồ sơ (mẫu "Sổ: cán bộ") | Tổ trưởng (mẫu "Sổ: tổ trưởng") | Lãnh đạo (mẫu xem toàn bộ) | Quản trị (ADMIN) | Không có quyền |
| --- | --- | --- | --- | --- | --- | --- |
| Xem danh sách, chi tiết, lịch sử | `read` | Có | Có | Có | Có | Không: menu ẩn, route từ chối |
| Thêm bản ghi nhập tay | `write` | Có | Có | Không | Có | Không |
| Sửa bản ghi | `edit` | Có | Có | Không | Có | Không |
| Xoá bản ghi chưa gắn hồ sơ | `delete` | Có, mức Chỉ của mình (bản ghi mình là cán bộ quản lý) | Có | Không | Có | Không |
| Lưu trữ ⇄ Khôi phục lưu trữ (chỉ bản ghi đã kết thúc) | `edit` | Có | Có | Không | Có | Không |
| Nhập Excel | `import` | Không | Có | Không | Có | Không |
| Phục hồi; Ghi nhận hết thời hiệu; Huỷ phục hồi, Huỷ ghi nhận (Vụ việc, trong 7 ngày) | `restore` + sửa được hồ sơ gốc khi bản ghi đã gắn | Có | Có | Không | Có | Không |
| Phục hồi bằng "Tạo hồ sơ mới" | `restore` + quyền tạo Vụ việc hoặc Vụ án | Có nếu có quyền tạo | Có nếu có quyền tạo | Không | Có | Không |
| Ghi nhận rà soát | `recordReview` | Có | Có | Có | Có | Không |
| Sửa tay thời hiệu, đánh dấu không áp dụng | `adjustLimitation` | Không | Có | Không | Có | Không |
| Gắn hồ sơ gốc, gộp; Bỏ gộp (khi bản ghi đích chưa đổi) | `edit` + sửa được hồ sơ gốc | Có | Có | Không | Có | Không |
| Đổi đơn vị lưu giữ hoặc cán bộ quản lý | `edit`; đơn vị mới phải trong phạm vi ghi của người sửa | Có | Có | Không | Có | Không |
| Xem Lịch sử nhập, tải tệp lỗi | `import` | Không | Có | Không | Có | Không |
| "Đóng do đối soát" bản ghi lệch với hồ sơ gốc hoặc gắn sai hồ sơ (có lý do) | chỉ ADMIN | Không | Không | Không | Có | Không |
| Xuất Excel danh sách, xuất "Theo mẫu sổ" | `read` | Có | Có | Có | Có | Không |
| Xuất Excel đầy đủ | `exportFull` | Không | Có | Có | Có | Không |
| Xoá kèm dữ liệu (gõ lại mã) | chỉ ADMIN | Không | Không | Không | Có | Không |
| Cài đặt thời hiệu, ngưỡng, kỳ rà soát; hai danh mục | `write:Setting`, quyền danh mục sẵn có | Không | Không | Không | Có | Không |

Khi deploy, chỉ ADMIN có các quyền mới; ba mẫu quyền dựng sẵn được thêm vào màn Phân quyền để quản trị gán cho tổ.

## 3. Luồng nghiệp vụ

### L1. Tạm đình chỉ từ Vụ việc
1. Người có quyền sửa Vụ việc bấm "Tạm đình chỉ" (trên dòng danh sách hoặc trong form), khi Vụ việc ở Đang xác minh, Đã phân công, Quá hạn hoặc Phục hồi nguồn tin (trạng thái sau chỉ còn ở dữ liệu cũ). Hộp thoại này không phụ thuộc công tắc của sổ.
2. Hộp thoại hiện các ô: số QĐ, ngày QĐ, lý do (danh mục), căn cứ (điều luật + nội dung; bắt buộc ở hộp thoại này, API cũ thì không), phân loại tội phạm, ngày xảy ra, đơn vị lưu giữ (mặc định tổ đang giữ Vụ việc), cán bộ quản lý (mặc định ĐTV), tình trạng hồ sơ. Ô đã có trên Vụ việc được điền sẵn. Ngày hết thời hiệu hiện ngay khi đủ dữ liệu.
3. Bấm Lưu: trong một giao dịch, Vụ việc sang Tạm đình chỉ, bản ghi sổ TĐC "Đang hiệu lực" được tạo với trạng thái trước, "Lần thứ" tăng, các cột TĐC của Vụ việc được ghi, lịch sử và nhật ký được ghi.
4. Người dùng thấy thông báo "Đã tạm đình chỉ, mã sổ TDC-…"; liên kết mở bản ghi sổ chỉ hiện khi người đó có quyền xem sổ và công tắc bật; dòng Vụ việc đổi trạng thái tại chỗ.
- Lỗi: thiếu ô bắt buộc → lỗi cạnh ô, không ghi gì. Vụ việc đã đổi bởi người khác → báo "Hồ sơ đã thay đổi, tải lại". Vụ việc đã có bản ghi đang hiệu lực → từ chối, dẫn tới bản ghi đó.
- Phân công ĐTV (đơn hoặc hàng loạt) cho Vụ việc đang Tạm đình chỉ chỉ đổi ĐTV; trạng thái và bản ghi sổ giữ nguyên.

### L2. Tạm đình chỉ / Đình chỉ từ Vụ án
1. Người dùng mở Vụ án, chọn "Tạm đình chỉ" hoặc "Đình chỉ" (hoặc từ Sổ bấm "Thêm từ Vụ án" rồi chọn Vụ án bằng ô gõ-để-tìm).
2. Vụ án đã nhận quản trị (mọi Vụ án trên production): hệ thống mở hành động pháp lý tương ứng (`SUSPEND_*`, `DISCONTINUE_*`), thêm nhóm ô của sổ (phân loại tội phạm, ngày xảy ra, đơn vị lưu giữ, cán bộ quản lý, tình trạng hồ sơ, danh sách bị can TĐC). Hành động đi qua trình → duyệt → thực thi như hiện nay.
3. Lúc thực thi, cùng giao dịch: Vụ án đổi trạng thái, bản ghi sổ được tạo với trạng thái và giai đoạn trước, các cột TĐC/ĐC của Vụ án được ghi.
4. Vụ án chưa nhận quản trị: bước 2 thay bằng hộp thoại như L1, lưu là thực thi ngay bằng đường sửa thẳng đi qua dịch vụ sổ.
5. Người thực thi thấy liên kết tới bản ghi sổ; người trình thấy trạng thái hành động như hiện nay.
6. Vụ án đang TĐC bị đình chỉ vì căn cứ khác thời hiệu: dùng hành động `DISCONTINUE_SUSPENDED` (mới; hết thời hiệu thì đi L6). Khi thực thi, bản ghi TĐC đóng "Chuyển đình chỉ" và bản ghi Sổ ĐC mới được tạo, nối với nó.
7. Trong lúc hành động chờ duyệt, bản ghi sổ liên quan (nếu có) và Vụ án hiện nhãn "Đang chờ duyệt: <tên hành động>". Giá trị đã nhập ở hộp thoại của sổ được điền sẵn vào form hành động.
8. `RESTORE_DISCONTINUED` và `DISCONTINUE_SUSPENDED` chỉ trình được sau khi phiên bản quy tắc chứa hai mã này được phát hành (soạn → duyệt hai người → phát hành); trước đó nút bị vô hiệu kèm lý do.
- Lỗi: hành động bị từ chối duyệt → không có bản ghi sổ, nhãn chờ duyệt mất. Vụ án đã có bản ghi đang hiệu lực cùng sổ → hành động không trình được, kèm liên kết tới bản ghi đó.

### L3. Nhập trực tiếp
1. Ở Sổ, bấm "+ Tạo mới" (Alt+N), chọn loại hồ sơ (Vụ việc / Vụ án; Sổ ĐC chỉ có Vụ án).
2. Nhập các ô (mục 7). Form nhập tay không có ô hồ sơ gốc: hồ sơ đang TĐC/ĐC luôn đã có bản ghi (BR-03), nên việc nối với hồ sơ làm bằng L8 sau khi lưu.
3. Lưu (F2): bản ghi nguồn "Nhập tay" được tạo; về danh sách, dòng mới được tô sáng.
- Lỗi: thiếu ô bắt buộc; trùng (cùng số + ngày QĐ + đơn vị lưu giữ) → hỏi "Bản ghi TDC-… đã có QĐ này. Mở bản ghi đó hay vẫn lưu?".

### L4. Nhập Excel
1. Bấm "Nhập từ Excel"; hộp thoại có "Tải tệp mẫu" và ô chọn tệp, chọn sheet cần nhập.
2. Máy chủ đọc tệp, trả bảng xem trước: từng dòng với giá trị đã hiểu, lỗi chặn (đỏ), cảnh báo (vàng), dòng trùng (cam, kèm bản ghi trùng).
3. Người nhập chọn "Bỏ qua" hoặc "Cập nhật" cho từng dòng trùng (có nút áp cho mọi dòng trùng). Trùng với bản ghi đã kết thúc thì lựa chọn là "Bỏ qua" hoặc "Tạo bản ghi mới (lần khác)". Trùng với bản ghi ngoài phạm vi của người nhập thì chỉ báo "trùng với một bản ghi anh/chị không xem được" và chỉ có "Bỏ qua".
4. Bấm "Xác nhận nhập N dòng": chỉ bấm được khi không còn lỗi chặn và mọi dòng trùng đã chọn. Ghi tất cả trong một giao dịch.
5. Kết quả: "Đã thêm A, cập nhật B, bỏ qua C"; danh sách lọc sẵn theo lượt nhập vừa xong. Lượt nhập có trong "Lịch sử nhập".
- Lỗi: dòng có đơn vị lưu giữ ngoài phạm vi ghi của người nhập → lỗi chặn; tệp sai định dạng, quá 5 MB hoặc quá 5.000 dòng → từ chối với lý do; token xem trước hết hạn → mời tải lại tệp; có lỗi chặn → tải được tệp lỗi (tệp gốc thêm cột "Lỗi").

### L5. Phục hồi
1. Ở bản ghi "Đang hiệu lực" chưa hết thời hiệu, bấm "Phục hồi". Hộp thoại hiện trạng thái sẽ trở về và các ô: số QĐ phục hồi, ngày QĐ, căn cứ, kết quả phục hồi (danh mục). Bản ghi đã hết thời hiệu không phục hồi được: nút được thay bằng lời "Đã hết thời hiệu; muốn phục hồi phải có người có quyền sửa thời hiệu (kèm lý do) trước".
2. Vụ việc: lưu thì trong một giao dịch Vụ việc về trạng thái trước, lịch sử ghi mốc Phục hồi rồi (sau 1 mili giây) trạng thái trước, hạn giải quyết đặt theo BR-30, bản ghi sổ thành "Đã phục hồi".
3. Vụ án đã nhận quản trị: hệ thống mở hành động pháp lý phục hồi (`RESTORE_SUSPENDED`, hoặc `RESTORE_DISCONTINUED` mới cho Sổ ĐC); khi thực thi, Vụ án về Đang điều tra giai đoạn phục hồi, bản ghi sổ thành "Đã phục hồi".
4. Bản ghi không có hồ sơ gốc: hộp thoại bắt chọn "Tạo hồ sơ mới từ bản ghi này" (cần quyền tạo hồ sơ loại đó) hoặc "Gắn hồ sơ có sẵn". Vụ việc: hồ sơ mới được tạo và phục hồi trong một giao dịch. Vụ án đã nhận quản trị: hồ sơ mới được tạo ở trạng thái TĐC/ĐC và gắn với bản ghi, rồi hành động phục hồi có duyệt được mở.
6. Huỷ phục hồi (chỉ Vụ việc, trong 7 ngày, khi Vụ việc chưa đổi trạng thái tiếp): Vụ việc trở lại Tạm đình chỉ, bản ghi trở lại "Đang hiệu lực", các dòng lịch sử trạng thái do lần phục hồi sinh ra được gỡ; việc huỷ kèm lý do ghi ở lịch sử bản ghi sổ và nhật ký kiểm toán.
5. Người dùng thấy "Đã phục hồi, hồ sơ … trở về trạng thái …" kèm liên kết mở hồ sơ gốc.
- Lỗi: ngày QĐ phục hồi trước ngày QĐ TĐC/ĐC hoặc sau hôm nay → lỗi cạnh ô; Vụ việc không biết trạng thái trước (dữ liệu nạp) → bắt chọn Đang xác minh hoặc Đã phân công; hồ sơ gốc đã bị người khác đổi → 409; hồ sơ gốc không còn ở TĐC/ĐC (dữ liệu lệch) → từ chối, nêu trạng thái hiện tại và mời quản trị "Đóng do đối soát".

### L6. Hết thời hiệu
1. Bản ghi sang mức "Đã hết thời hiệu": hiện cờ, gửi chuông; trạng thái không đổi.
2. Cán bộ bấm "Ghi nhận hết thời hiệu", nhập số + ngày QĐ và chọn kết quả.
3. Vụ việc: sang "TĐC hết thời hiệu" hoặc "TĐC hết thời hiệu, không khởi tố"; bản ghi TĐC đóng với kết quả "Hết thời hiệu".
4. Vụ án đã nhận quản trị: "Ghi nhận hết thời hiệu" là hành động `REVIEW_EXPIRY` (trình → duyệt → thực thi); khi thực thi, bản ghi vẫn "Đang hiệu lực" và mang nhãn "Đã xác nhận hết thời hiệu". Sau đó hành động `DISCONTINUE_EXPIRED` được thực thi thì bản ghi TĐC đóng "Chuyển đình chỉ" và bản ghi Sổ ĐC mới được tạo, nối với bản ghi TĐC. Vụ án chưa nhận quản trị: ghi nhận tại hộp thoại, hai việc xảy ra trong một giao dịch.
5. Bản ghi chưa gắn hồ sơ: ghi nhận tại sổ. Vụ việc: bản ghi đóng "Hết thời hiệu". Vụ án: bản ghi TĐC đóng "Chuyển đình chỉ" và một bản ghi Sổ ĐC chưa gắn hồ sơ được tạo, nối với nó.
6. Vụ việc chưa tính được thời hiệu (thiếu phân loại hoặc ngày): vẫn ghi nhận được nhưng bắt buộc lý do.
7. Huỷ ghi nhận (chỉ Vụ việc và bản ghi chưa gắn, trong 7 ngày): đưa bản ghi và Vụ việc về đúng ảnh chụp trước lúc ghi nhận, kèm lý do.
- Lỗi: bản ghi còn thời hiệu → nút không hiện; gọi thẳng API → từ chối.

### L7. Rà soát định kỳ
1. Ở bản ghi (hoặc chọn nhiều dòng ở danh sách), bấm "Ghi nhận rà soát": ngày rà soát (mặc định hôm nay), kết luận (danh mục), nội dung.
2. Lưu: thêm một dòng rà soát (có ô "Kỳ": Tháng / 6 tháng / Năm, mặc định Tháng); cờ "Quá kỳ rà soát" tắt; cột "Rà soát gần nhất" cập nhật.
3. Ghi sai: thêm dòng "Đính chính" trỏ tới dòng sai, nêu nội dung đúng; dòng sai hiện gạch kèm chữ "đã đính chính"; cờ quá kỳ tính theo dòng hợp lệ gần nhất.
- Lỗi: ngày rà soát ở tương lai hoặc trước ngày QĐ → lỗi cạnh ô.

### L8. Gắn hồ sơ gốc và gộp
1. Ở bản ghi chưa gắn, bấm "Gắn hồ sơ gốc", chọn hồ sơ bằng ô gõ-để-tìm (chỉ hiện hồ sơ hợp lệ).
2. Hồ sơ đã có bản ghi đang hiệu lực (trường hợp thường gặp, vì BR-03): màn so hai bản ghi theo từng ô; xác nhận thì bản ghi của hồ sơ nhận các ô còn trống và các bị can chưa có (khớp họ tên không dấu + năm sinh), bản ghi đang gắn thành "Đã gộp".
3. Hồ sơ chưa có bản ghi đang hiệu lực (chỉ xảy ra trước khi chạy L10): bản ghi được gắn thẳng, trạng thái trước lấy từ lịch sử hồ sơ.
4. Bỏ gộp: chỉ khi bản ghi đích chưa đổi kể từ lúc gộp (so dấu phiên bản); bản ghi "Đã gộp" trở lại "Đang hiệu lực", bản ghi đích trở về giá trị trước lúc gộp theo ảnh chụp. Đã đổi thì từ chối và nêu ô đã đổi. Gắn sai hồ sơ: ADMIN "Đóng do đối soát" bản ghi rồi chạy đối soát (L10) để hồ sơ có bản ghi đúng; không có thao tác gỡ liên kết hồ sơ.
- Lỗi: hồ sơ ngoài phạm vi ghi → không xuất hiện trong ô chọn; gọi thẳng API → từ chối.

### L9. Cảnh báo
1. Mức cảnh báo tính lúc truy vấn từ ngày hết thời hiệu và ngưỡng (không lưu). Hằng ngày 07:00 và ngay sau mỗi lệnh làm đổi thời hiệu, bộ phát chuông so mức hiện tại với mức đã báo.
2. Bản ghi sang mức mới → chuông cho cán bộ quản lý hồ sơ và các tổ trưởng của đơn vị lưu giữ; bấm chuông mở đúng bản ghi.
3. Mức "Đã hết thời hiệu" nhắc lại mỗi 7 ngày tới khi ghi nhận (L6).
4. Một lượt tính làm nhiều hơn 5 bản ghi của cùng một người nhận đổi mức: người đó nhận một thông báo tổng ("N bản ghi đổi mức cảnh báo"), bấm mở Sổ đã lọc sẵn.
5. Cảnh báo chỉ có ở Sổ TĐC. Sổ ĐC chỉ hiện chữ "Còn thời hiệu tới …" hoặc "Đã hết thời hiệu", không màu, không chuông.
6. Người dùng không tắt được chuông của sổ trong tuỳ chọn thông báo (hạn pháp lý).

### L10. Nạp dữ liệu đang có
1. Quản trị chạy công cụ ở chế độ chạy thử: in số bản ghi sẽ tạo theo loại, 20 dòng mẫu, số hồ sơ thiếu dữ liệu; nêu rõ số hồ sơ thiếu phân loại và rằng bản ghi nạp chưa có thời hiệu cho tới khi bổ sung phân loại.
2. Chủ dự án duyệt số liệu; chạy thật: tạo bản ghi "Đang hiệu lực" nguồn "Dữ liệu cũ" cho mỗi hồ sơ đang TĐC/ĐC chưa có bản ghi.
3. Chạy lại không tạo trùng; có lệnh hoàn tác theo mã lượt.
4. Sau mỗi lần chạy CLI di trú dữ liệu hệ cũ (có ghi trạng thái hồ sơ), chạy lại công cụ này để đối soát: hồ sơ mới vào TĐC/ĐC nhận bản ghi, bản ghi "Đang hiệu lực" của hồ sơ đã rời TĐC/ĐC được gắn cờ lệch (ghi trong runbook).

### L11. Sửa, lưu trữ, xoá
1. Sửa: mở bản ghi, bấm Sửa, đổi ô, Lưu. Ô do hồ sơ gốc quyết định (số, ngày QĐ của Vụ án đã nhận quản trị) bị khoá kèm chú thích.
2. Lưu trữ: chỉ bản ghi đã kết thúc (Đã phục hồi, Hết thời hiệu, Chuyển đình chỉ, Đã gộp, Đóng do đối soát); bản ghi hiện ở thẻ "Đã lưu trữ"; Khôi phục lưu trữ đưa về. Bản ghi "Đang hiệu lực" không lưu trữ được vì còn hạn pháp lý phải theo dõi.
4. Đóng do đối soát (ADMIN): khi hồ sơ gốc không còn ở TĐC/ĐC mà bản ghi vẫn "Đang hiệu lực", hoặc bản ghi gắn sai hồ sơ, quản trị đóng bản ghi với kết quả "Đóng do đối soát" kèm lý do.
5. Xoá mềm Vụ việc/Vụ án vốn chỉ làm được ở trạng thái Tiếp nhận nên hồ sơ đang TĐC/ĐC không xoá được; hồ sơ có bản ghi "Đang hiệu lực" thì lời từ chối kèm liên kết tới bản ghi.
3. Xoá (F3): chỉ bản ghi nhập tay/Excel chưa gắn hồ sơ, chưa phục hồi; hộp xác nhận nêu mã và số bị can, số lần rà soát sẽ mất.

### Hành trình người dùng

| Mã | Vai | Một ngày làm việc |
| --- | --- | --- |
| J-01 | Cán bộ quản lý hồ sơ | Đăng nhập → chuông báo 2 bản ghi sang mức đỏ → bấm chuông mở bản ghi thứ nhất → ghi nhận rà soát → quay lại Sổ TĐC (bộ lọc "Đỏ" còn giữ) → mở bản ghi thứ hai, phục hồi vì đã bắt được đối tượng → mở Vụ việc vừa phục hồi thấy đúng trạng thái trước → bắt đầu nhập tay một bản ghi giấy cũ, lưu dở (thiếu căn cứ) → hôm sau mở lại sửa tiếp và lưu |
| J-02 | Tổ trưởng nhập sổ cũ | Đăng nhập → Sổ TĐC → Nhập từ Excel tệp 300 dòng → xem trước báo 4 lỗi (tên tổ sai) và 6 dòng trùng → tải tệp lỗi, sửa, tải lại → chọn Cập nhật cho 6 dòng trùng → xác nhận → danh sách lọc theo lượt nhập → gắn hồ sơ gốc cho 3 dòng → xem "Lịch sử nhập" |
| J-03 | Tổ trưởng theo dõi | Đăng nhập → Sổ TĐC → thẻ "Quá kỳ rà soát" hiện 12 → bấm thẻ → chọn cả 12 dòng → Ghi nhận rà soát hàng loạt → thẻ về 0 → bấm thẻ "Sắp hết thời hiệu" → xuất Excel danh sách để báo cáo |
| J-04 | Điều tra viên Vụ việc | Mở Vụ việc đang xác minh → Tạm đình chỉ (L1) → thấy mã sổ → 2 tháng sau mở Sổ, phục hồi → Vụ việc về Đang xác minh, hạn mới → sau đó TĐC lần hai → sổ có bản ghi mới "Lần thứ 2", bản ghi cũ còn nguyên |
| J-05 | ĐTV + người duyệt Vụ án | (Phiên bản quy tắc chứa hai hành động mới đã phát hành.) ĐTV mở Vụ án → Tạm đình chỉ → trình hành động → người duyệt đồng ý, thực thi → Sổ TĐC có bản ghi kèm 2 bị can → về sau Vụ án bị đình chỉ vì căn cứ khác thời hiệu bằng `DISCONTINUE_SUSPENDED` → thực thi → bản ghi TĐC đóng, Sổ ĐC có bản ghi mới → có căn cứ mới khi còn thời hiệu, phục hồi từ Sổ ĐC (`RESTORE_DISCONTINUED`) → Vụ án về Đang điều tra; một Vụ án khác TĐC hết thời hiệu → ghi nhận (`REVIEW_EXPIRY`: trình, duyệt, thực thi; bản ghi mang nhãn "Đã xác nhận hết thời hiệu") → trình `DISCONTINUE_EXPIRED` → thực thi → bản ghi TĐC đóng, bản ghi Sổ ĐC không còn nút Phục hồi |
| J-06 | Quản trị | Đăng nhập → Cài đặt: đổi ngưỡng cảnh báo 12/6/3 thành 18/9/3, kỳ rà soát 1 tháng → danh mục "Tình trạng hồ sơ" thêm một giá trị → Phân quyền: gán mẫu "Sổ: cán bộ" cho Tổ công tác Số 10 → Tra cứu quyền một cán bộ → chạy thử công cụ nạp dữ liệu, đọc báo cáo → xoá kèm dữ liệu một bản ghi nhập nhầm (gõ lại mã) |

## 4. Quy tắc nghiệp vụ

| Mã | Quy tắc | Ép ở |
| --- | --- | --- |
| BR-01 | Một bản ghi sổ là một lần TĐC hoặc ĐC của một Vụ việc hoặc một Vụ án. Sổ ĐC chỉ nhận Vụ án | máy chủ |
| BR-02 | Mỗi hồ sơ gốc có tối đa một bản ghi "Đang hiệu lực" trong mỗi sổ | máy chủ (ràng buộc CSDL) |
| BR-03 | Hồ sơ gốc ở trạng thái TĐC/ĐC khi và chỉ khi có đúng một bản ghi "Đang hiệu lực" gắn với nó ở sổ tương ứng. Mọi đường đổi trạng thái vào hoặc ra TĐC/ĐC đi qua một dịch vụ duy nhất, cùng giao dịch với việc mở hoặc đóng bản ghi sổ | máy chủ |
| BR-04 | Khi mở bản ghi từ hồ sơ gốc, hệ thống lưu trạng thái trước; với Vụ án lưu thêm giai đoạn điều tra | máy chủ |
| BR-05 | Phục hồi bắt buộc số QĐ, ngày QĐ (không trước ngày QĐ TĐC/ĐC, không sau hôm nay), căn cứ. Vụ việc về trạng thái trước; lịch sử trạng thái ghi mốc Phục hồi trước, dòng trạng thái trước sau đó 1 mili giây. Trạng thái trước là Quá hạn hoặc Phục hồi nguồn tin thì về Đã phân công nếu có ĐTV, ngược lại Đang xác minh. Vụ án luôn về Đang điều tra, giai đoạn phục hồi (trạng thái và giai đoạn trước chỉ để hiển thị). Bản ghi thành "Đã phục hồi" và chỉ còn sửa được Ghi chú | máy chủ |
| BR-06 | Vụ án đã nhận quản trị: TĐC, ĐC, phục hồi, ghi nhận hết thời hiệu chỉ thực hiện bằng hành động pháp lý có duyệt; bản ghi sổ mở/đóng lúc hành động được thực thi, không phải lúc trình. Vụ án chưa nhận quản trị đi đường sửa thẳng qua dịch vụ sổ | máy chủ |
| BR-07 | TĐC lại sau phục hồi tạo bản ghi mới; "Lần thứ" = số lớn hơn giữa cột số lần TĐC đang có của hồ sơ và số bản ghi TĐC đã có của hồ sơ, cộng 1 (bản ghi nạp từ dữ liệu cũ lấy đúng cột đang có, tối thiểu 1); cột số lần TĐC của hồ sơ gốc không bao giờ giảm | máy chủ |
| BR-08 | Ngày hết thời hiệu = mốc + số năm theo phân loại (ít nghiêm trọng 5, nghiêm trọng 10, rất nghiêm trọng 15, đặc biệt nghiêm trọng 20; cấu hình được), giữ ngày và tháng, 29/02 thành 28/02 nếu năm đích không nhuận. Mốc là Ngày xảy ra; thiếu thì Ngày tiếp nhận và gắn nhãn "tạm tính"; thiếu cả hai hoặc thiếu phân loại thì không tính và hiện "Chưa đủ dữ liệu để tính" | máy chủ |
| BR-09 | Sửa tay ngày hết thời hiệu hoặc đánh dấu "Không áp dụng thời hiệu" cần quyền `adjustLimitation` và lý do; lưu giá trị cũ, mới, người, lúc. Sau đó hệ thống không tự tính đè cho tới khi người có quyền bấm "Tính lại theo quy tắc" | máy chủ |
| BR-10 | Mức cảnh báo tính ở máy chủ theo ngày Việt Nam, chỉ cho bản ghi **Sổ TĐC** "Đang hiệu lực" có ngày hết thời hiệu D (D là ngày cuối cùng còn thời hiệu). Mốc của ngưỡng X tháng = D lùi X tháng lịch, kẹp về ngày cuối tháng khi tháng đích ngắn hơn. Hôm nay trước mốc X1: không màu; từ mốc X1: Xanh; từ mốc X2: Vàng; từ mốc X3: Đỏ; hôm nay sau D: "Đã hết thời hiệu". Mặc định X1/X2/X3 = 12/6/3, cấu hình được, phải giảm dần. Mức không lưu mà tính lúc truy vấn bằng khoảng ngày: đổi ngưỡng có hiệu lực ngay; đổi số năm thì ngày hết thời hiệu của mọi bản ghi tự tính được cập nhật bằng một câu lệnh trong cùng yêu cầu lưu cài đặt | máy chủ |
| BR-11 | Mỗi bản ghi có "thế hệ mức" tăng mỗi lần mức đổi. Mỗi lần bản ghi sang mức nặng hơn, mỗi người nhận (cán bộ quản lý hồ sơ, các tổ trưởng của đơn vị lưu giữ) nhận đúng một thông báo chuông; khoá chống trùng = bản ghi + thế hệ + người nhận (+ số thứ tự nhắc lại của mức "Đã hết thời hiệu", mỗi 7 ngày). Thông báo và dấu đã gửi ghi trong cùng giao dịch của bộ phát chuông, chuông phát sau khi commit. Không gửi cho người không đọc được bản ghi (kiểm lại lúc gửi). Mức nhẹ đi thì không gửi. Người dùng không tắt được chuông của sổ | máy chủ |
| BR-12 | Hết thời hiệu không tự đổi trạng thái hồ sơ. "Ghi nhận hết thời hiệu" làm được khi bản ghi ở mức "Đã hết thời hiệu", hoặc khi chưa tính được thời hiệu và có lý do; cần số và ngày QĐ. Vụ án đã nhận quản trị: ghi nhận = hành động `REVIEW_EXPIRY` (bản ghi vẫn "Đang hiệu lực", thêm nhãn "Đã xác nhận hết thời hiệu"); `DISCONTINUE_EXPIRED` thực thi sau đó mới đóng bản ghi TĐC "Chuyển đình chỉ" và mở bản ghi Sổ ĐC nối với nó. Vụ án chưa nhận quản trị và bản ghi Vụ án chưa gắn hồ sơ: hai việc trong một giao dịch. Bản ghi chưa gắn hồ sơ được ghi nhận tại sổ, không đụng hồ sơ nào | máy chủ |
| BR-13 | Rà soát chỉ thêm, không sửa, không xoá; ghi sai thì thêm dòng "Đính chính" trỏ tới dòng sai. Bản ghi "Đang hiệu lực" có cờ "Quá kỳ rà soát" khi đã quá kỳ (mặc định 1 tháng, cấu hình) kể từ lần rà soát gần nhất; chưa rà soát thì từ ngày QĐ; thiếu cả ngày QĐ thì từ ngày tạo bản ghi | máy chủ |
| BR-14 | Nhập Excel hai bước. Xác nhận chỉ ghi khi không dòng nào có lỗi chặn và mọi dòng trùng đã có lựa chọn; ghi tất cả trong một giao dịch. Bản xem trước lưu trong CSDL (sống qua khởi động lại máy chủ), nhận-dùng nguyên tử một lần, hết hạn sau 30 phút, chỉ người tạo dùng được | máy chủ |
| BR-15 | Hai dòng là trùng khi cùng sổ, cùng loại hồ sơ, cùng số QĐ (bỏ khoảng trắng, không phân biệt hoa thường), cùng ngày QĐ, cùng đơn vị lưu giữ. Dòng có số QĐ trống không xét trùng và mang cờ "Thiếu QĐ". Trùng với bản ghi "Đang hiệu lực": người nhập chọn Bỏ qua hoặc Cập nhật; Cập nhật chỉ ghi ô Excel có giá trị, không xoá dữ liệu đang có, không đổi ô bị khoá theo BR-20, bị can thì thêm người chưa có (khớp họ tên không dấu + năm sinh), không xoá ai. Trùng với bản ghi đã kết thúc: Bỏ qua hoặc Tạo bản ghi mới. Trùng với bản ghi ngoài phạm vi người nhập: chỉ Bỏ qua, không lộ nội dung. Hai dòng trùng nhau trong cùng tệp là lỗi chặn (trừ các dòng cùng vụ khác bị can của sheet Vụ án) | máy chủ |
| BR-16 | Gắn hồ sơ gốc chỉ nhận hồ sơ cùng loại, người gắn sửa được, đang ở trạng thái TĐC (Sổ TĐC) hoặc Đình chỉ (Sổ ĐC). Hồ sơ đã có bản ghi "Đang hiệu lực" thì gộp: bản ghi của hồ sơ nhận các ô còn trống và bị can chưa có, bản ghi đang gắn thành "Đã gộp" và trỏ tới bản ghi kia; lúc gộp lưu ảnh chụp (giá trị trước và sau của bản ghi đích, bị can được chép). Bỏ gộp chỉ làm được khi bản ghi đích chưa đổi kể từ lúc gộp (so dấu phiên bản); đã đổi thì từ chối và nêu ô đã đổi. Không có thao tác gỡ liên kết hồ sơ: gắn sai thì ADMIN "Đóng do đối soát" rồi chạy đối soát tạo bản ghi đúng | máy chủ |
| BR-17 | Phục hồi bản ghi không có hồ sơ gốc bắt buộc tạo hồ sơ mới hoặc gắn hồ sơ có sẵn trước. Tạo hồ sơ mới cần quyền tạo loại hồ sơ đó; mã cấp theo dãy số hiện có; dữ liệu sổ điền sẵn. Vụ việc: tạo và phục hồi trong một giao dịch, kết thúc ở Đang xác minh. Vụ án: tạo ở trạng thái TĐC/ĐC kèm bản ghi đã gắn bằng đường nội bộ của dịch vụ sổ (ngoại lệ duy nhất của BR-40 về `POST /cases`); Vụ án mới thuộc diện nhận quản trị thì việc phục hồi đi tiếp bằng hành động có duyệt (BR-06) | máy chủ |
| BR-18 | Người dùng thấy và thao tác bản ghi theo quyền theo tổ của sổ (tổ = đơn vị lưu giữ, chủ = cán bộ quản lý hồ sơ). Bản ghi gắn hồ sơ gốc còn đòi người dùng đọc được hồ sơ gốc đó. Điều kiện này áp cho mọi đường đọc: danh sách, thẻ đếm, tìm kiếm, xuất, ô chọn, báo trùng khi nhập, lịch sử, và người nhận chuông (kiểm lại lúc gửi) | máy chủ |
| BR-19 | Xoá cứng chỉ cho bản ghi nguồn Nhập tay hoặc Excel, chưa từng gắn hồ sơ, ở "Đang hiệu lực". Lưu trữ ⇄ Khôi phục lưu trữ chỉ cho bản ghi đã kết thúc. ADMIN xoá kèm dữ liệu một bản ghi chưa gắn hồ sơ ở bất kỳ trạng thái nào, phải gõ lại mã. Bản ghi đã từng gắn hồ sơ gốc không xoá được | máy chủ |
| BR-20 | Mọi lệnh ghi mang dấu thời gian bản ghi đang thấy; lệch thì từ chối (409). Bản ghi gắn Vụ án đã nhận quản trị: số, ngày QĐ và căn cứ chỉ đọc, đổi bằng hành động pháp lý | máy chủ |
| BR-21 | Các cột TĐC/ĐC/phục hồi/thời hiệu/rà soát trên Vụ việc và Vụ án được ghi từ sổ trong cùng giao dịch, để Báo cáo TĐC, Phụ lục 1–6 và gói báo cáo tháng không đổi cách đọc; ngoài sổ không đường nào ghi được các cột này | máy chủ |
| BR-22 | Vụ việc có trường Phân loại tội phạm. Khi chọn điều luật có "mức mặc định" trong danh mục thì ô phân loại được gợi ý sẵn; người dùng đổi được | giao diện + máy chủ lưu |
| BR-23 | Mọi ô chọn một giá trị từ một tập (danh mục, tổ, cán bộ, điều luật, phân loại, hồ sơ gốc, bộ lọc) dùng ô gõ-để-tìm `FKSelect`: tìm không dấu, viết tắt; không dùng danh sách thả thường | giao diện (cổng kiểm) |
| BR-24 | Mọi thao tác tạo, sửa, xoá, lưu trữ, khôi phục, phục hồi, ghi nhận hết thời hiệu, rà soát, nhập, gắn, gộp, sửa thời hiệu, xuất đầy đủ, đổi cài đặt ghi nhật ký kiểm toán (ai, lúc, bản ghi, loại thao tác; không ghi nội dung vụ việc) | máy chủ |
| BR-25 | Mã bản ghi `TDC-<năm>-<5 số>` hoặc `DC-<năm>-<5 số>`, năm theo ngày QĐ, cấp từ bộ đếm riêng của sổ theo (sổ, năm) (`StayCodeCounter`), tăng trong cùng giao dịch tạo bản ghi, thử lại khi xung đột; không trùng, không dùng lại; không đi qua bộ cấp số của văn bản | máy chủ |
| BR-26 | Công tắc `stay-register` chỉ điều khiển menu, màn hình và route của hai sổ. Việc mở/đóng bản ghi sổ khi hồ sơ đổi trạng thái (BR-03) luôn chạy | máy chủ |
| BR-27 | Ô bắt buộc (loại hồ sơ, điều luật, nội dung, số QĐ, ngày QĐ, đơn vị lưu giữ) ép khi nhập tay; nhập Excel cho phép thiếu số QĐ (cờ "Thiếu QĐ") và thiếu cán bộ quản lý; bản ghi sinh từ hồ sơ gốc, từ API cũ hoặc từ dữ liệu cũ được lưu dù thiếu, mang cờ "Thiếu thông tin", và khi sửa chỉ ép các ô người dùng vừa đổi. Ngày QĐ không ở tương lai; ngày QĐ TĐC/ĐC không trước Ngày tiếp nhận; Ngày xảy ra không sau Ngày tiếp nhận; năm sinh bị can từ 1900 tới năm hiện tại; số QĐ tối đa 50 ký tự | máy chủ |
| BR-28 | Nạp dữ liệu đang có: mặc định chạy thử; tạo bản ghi nguồn "Dữ liệu cũ" cho hồ sơ đang TĐC/ĐC chưa có bản ghi; trạng thái trước lấy từ dòng lịch sử chuyển vào TĐC/ĐC gần nhất, không có thì để trống; đơn vị lưu giữ = tổ đang giữ hồ sơ, cán bộ quản lý = ĐTV của hồ sơ; hồ sơ không có tổ thì bản ghi vào thẻ "Chưa có đơn vị lưu giữ" mà chỉ người có phạm vi Toàn bộ thấy; mã lấy năm của ngày QĐ, thiếu ngày QĐ thì năm tạo bản ghi; không tính, không ghi đè cột thời hiệu, rà soát, số lần TĐC đang có của hồ sơ; chạy lại không tạo trùng; hoàn tác được theo mã lượt (lượt nạp là một lượt nhập loại "Dữ liệu cũ"); báo cáo chạy thử nêu số hồ sơ thiếu phân loại và rằng bản ghi nạp chưa có thời hiệu cho tới khi bổ sung; chạy lại sau mỗi lần chạy CLI di trú dữ liệu hệ cũ để đối soát | máy chủ (CLI) |
| BR-29 | Bản ghi đã kết thúc ("Đã phục hồi", "Hết thời hiệu", "Chuyển đình chỉ", "Đã gộp", "Đóng do đối soát") và mọi bản ghi Sổ ĐC không có mức cảnh báo, không nhận chuông; bản ghi đã kết thúc không có cờ rà soát | máy chủ |
| BR-30 | Hạn giải quyết của Vụ việc sau phục hồi = ngày QĐ phục hồi + số ngày của quy tắc hạn có phiên bản `THOI_HAN_PHUC_HOI` sẵn có (30 ngày); sổ không có cài đặt riêng cho hạn này. Vụ việc do quy trình xử lý giữ hạn thì sổ không ghi hạn (quy trình dời hạn bước, AC-R07) | máy chủ |
| BR-31 | Đường cũ đưa Vụ việc sang "Phục hồi nguồn tin" (API hoặc màn cũ) được nhận như một lệnh phục hồi: đóng bản ghi đang hiệu lực và đưa Vụ việc về trạng thái trước; thiếu căn cứ thì để trống. Hồ sơ đang TĐC/ĐC mà chưa có bản ghi (trước khi nạp dữ liệu cũ) thì dịch vụ tự tạo bản ghi nguồn "Dữ liệu cũ" rồi mới đóng | máy chủ |
| BR-32 | Không phục hồi bản ghi đã hết thời hiệu. Người có quyền `adjustLimitation` sửa thời hiệu kèm lý do (BR-09) thì mới phục hồi được | máy chủ |
| BR-33 | Vụ án đang TĐC bị đình chỉ: do hết thời hiệu bằng `DISCONTINUE_EXPIRED` (sau `REVIEW_EXPIRY`), do căn cứ khác bằng hành động mới `DISCONTINUE_SUSPENDED`; khi thực thi, bản ghi TĐC đóng "Chuyển đình chỉ" và bản ghi Sổ ĐC được tạo, nối với nó, trong cùng giao dịch | máy chủ |
| BR-34 | Bản ghi "Đang hiệu lực" đã gắn hồ sơ gốc: phân loại tội phạm, ngày xảy ra, ngày tiếp nhận và ngày hết thời hiệu là một giá trị dùng chung; sửa ở sổ hay ở hồ sơ gốc đều ghi cả hai nơi và tính lại thời hiệu trong cùng giao dịch. Bản ghi đã kết thúc giữ ảnh chụp giá trị lúc kết thúc, không đổi theo hồ sơ. Lần TĐC sau tính thời hiệu lại theo quy tắc; lần trước có sửa tay thì form hiện gợi ý "lần trước đã sửa tay: …, lý do …", không tự kế thừa. Bản ghi chưa gắn giữ giá trị riêng; khi gắn hoặc gộp, giá trị của hồ sơ gốc thắng nếu có, ngược lại hồ sơ nhận giá trị của bản ghi | máy chủ |
| BR-35 | Huỷ phục hồi và Huỷ ghi nhận hết thời hiệu: chỉ Vụ việc hoặc bản ghi chưa gắn, trong 7 ngày (cấu hình), khi hồ sơ gốc chưa đổi trạng thái tiếp; bắt buộc lý do; đưa hồ sơ và bản ghi về đúng ảnh chụp trước lúc phục hồi/ghi nhận (trạng thái, hạn, các cột cũ) và gỡ đúng các dòng lịch sử trạng thái do lần đó sinh ra; việc huỷ ghi ở lịch sử bản ghi sổ và nhật ký kiểm toán; báo cáo đếm như chưa từng phục hồi. Vụ án đã nhận quản trị không huỷ được: làm hành động pháp lý mới | máy chủ |
| BR-36 | Xoá mềm Vụ việc/Vụ án vốn chỉ cho trạng thái Tiếp nhận; lớp bảo vệ thêm: hồ sơ đang có bản ghi "Đang hiệu lực" bị từ chối với lời báo dẫn tới bản ghi. Bản ghi lệch với hồ sơ gốc (hồ sơ không còn ở TĐC/ĐC) hoặc gắn sai hồ sơ chỉ ADMIN "Đóng do đối soát", kèm lý do | máy chủ |
| BR-37 | Nhập Excel: đơn vị lưu giữ của mỗi dòng phải nằm trong phạm vi ghi của người nhập. Cán bộ quản lý không khớp tài khoản nào thì tên được lưu dạng chữ, bản ghi mang cờ "Chưa gán cán bộ", chuông chỉ tới tổ trưởng | máy chủ |
| BR-38 | Tổ trưởng nhận chuông là thành viên được đánh dấu tổ trưởng của đơn vị lưu giữ. Một lượt tính làm hơn 5 bản ghi của một người nhận đổi mức thì gửi một thông báo tổng thay cho từng cái | máy chủ |
| BR-39 | Liên kết và dải dẫn tới sổ trên hồ sơ gốc chỉ hiện khi người xem có quyền `read` của sổ và công tắc bật. Sửa ngày QĐ sang năm khác không đổi mã bản ghi | giao diện + máy chủ |
| BR-40 | Không đường nào ngoài dịch vụ sổ đưa hồ sơ vào hay ra TĐC/ĐC: phân công ĐTV (đơn, hàng loạt) cho Vụ việc đang TĐC chỉ đổi ĐTV; `POST /cases` kèm trạng thái TĐC/ĐC bị từ chối (trừ đường nội bộ của BR-17); `PUT /cases/:id` đổi trạng thái bị khoá theo TỪNG Vụ án đã nhận quản trị (không theo công tắc), Vụ án chưa nhận thì đi qua dịch vụ sổ; `PUT /incidents/:id` bỏ qua các cột TĐC/phục hồi/thời hiệu/rà soát do sổ ghi (không lỗi). Ngoại lệ duy nhất: CLI di trú dữ liệu hệ cũ vẫn ghi thẳng trạng thái, và sau mỗi lần chạy phải chạy công cụ đối soát sổ (AC-117) | máy chủ |
| BR-41 | Mọi chỗ trong mã ghi `status` của Vụ việc/Vụ án nằm trong một danh sách cho phép kèm số đếm ghim; chỗ ghi ngoài danh sách hoặc số đếm lệch làm cổng kiểm đỏ (Vụ việc trước, Vụ án sau) | cổng kiểm |
| BR-42 | Hành động `RESTORE_DISCONTINUED` và `DISCONTINUE_SUSPENDED` chỉ dùng được khi phiên bản quy tắc đã phát hành (soạn → duyệt hai người → phát hành) chứa mã đó; trước đó màn hình vô hiệu nút và nêu lý do, API trả mã lỗi riêng | máy chủ + giao diện |

## 5. Chức năng và tiêu chí chấp nhận

### 5.1 Danh sách hai sổ (đồng nhất Đơn thư)
| Mã | Tiêu chí | Dẫn tới |
| --- | --- | --- |
| AC-01 | Menu có nhóm "Tạm đình chỉ – Đình chỉ" ngay dưới Vụ án với hai mục "Sổ tạm đình chỉ", "Sổ đình chỉ"; chỉ hiện với người có quyền `read` của sổ tương ứng và khi công tắc bật | E3, BR-26 |
| AC-02 | Danh sách Sổ TĐC có hai thẻ loại "Vụ việc" và "Vụ án" (mỗi thẻ kèm số lượng). Cột Vụ việc: Mã, Điều luật, Tội danh, Nội dung, Ngày tiếp nhận, Ngày xảy ra, Phân loại, QĐ phân công (số, ngày), QĐ TĐC (số, ngày), Căn cứ (điều luật, nội dung), Thời hiệu, Tình trạng hồ sơ, Kết quả giải quyết, Đơn vị lưu giữ, Cán bộ quản lý, Rà soát gần nhất, Trạng thái, Ghi chú. Cột Vụ án: như trên, thay QĐ phân công bằng QĐ khởi tố vụ án (số, ngày), thêm Số bị can (bấm xem danh sách) | L3, mục 7 |
| AC-03 | Danh sách có: nút "+ Tạo mới" kèm gợi ý Alt+N; Alt+R tải lại; Ctrl+K vào ô tìm; ô tìm dạng thẻ tìm "mọi cột" không dấu; bộ lọc; chọn cột; mật độ dòng; sắp xếp theo cột; trang 20 dòng; cột Thao tác dính trái; bấm dòng mở bản ghi theo cài đặt bấm dòng; chọn nhiều + thanh thao tác hàng loạt (Ghi nhận rà soát, Xuất Excel, Lưu trữ, Xoá; dòng không hợp lệ được nêu lý do). Mặc định chỉ hiện bản ghi "Đang hiệu lực", sắp theo ngày hết thời hiệu gần nhất trước, bản ghi chưa tính được thời hiệu ở cuối | yêu cầu đồng nhất Đơn thư |
| AC-04 | Thẻ thống kê: Đang hiệu lực · Sắp hết thời hiệu (Xanh+Vàng+Đỏ) · Đã hết thời hiệu · Quá kỳ rà soát · Chưa gắn hồ sơ gốc · Đã phục hồi · Đã lưu trữ. Số trên thẻ bằng số dòng khi bấm thẻ, với cùng bộ lọc khác | L9, BR-10, BR-13 |
| AC-05 | Cột "Thời hiệu" hiện ngày và màu theo mức, kèm chữ ("Đỏ · còn 2 tháng 3 ngày", "Đã hết 12 ngày", "Tạm tính", "Không áp dụng", "Chưa đủ dữ liệu"); lọc và sắp xếp được theo ngày hết thời hiệu | BR-08, BR-10 |
| AC-06 | Bộ lọc: loại hồ sơ, trạng thái bản ghi, mức cảnh báo, phân loại tội phạm, điều luật, đơn vị lưu giữ, cán bộ quản lý, tình trạng hồ sơ, kết quả giải quyết, nguồn, lượt nhập, khoảng ngày QĐ, khoảng ngày hết thời hiệu, có/chưa gắn hồ sơ gốc, chưa tính được thời hiệu, thiếu QĐ, thiếu thông tin, chưa gán cán bộ hoặc cán bộ đã ngừng, chưa có đơn vị lưu giữ, quá kỳ rà soát, kỳ của lần rà soát gần nhất. Mọi ô chọn là ô gõ-để-tìm | BR-23 |
| AC-07 | Bộ lọc, trang, sắp xếp được giữ khi mở một bản ghi rồi quay lại, và nằm trên URL | QR-24 |
| AC-08 | Xuất Excel "Danh sách" (cột đang hiện, theo bộ lọc) và "Đầy đủ" (mọi trường, cần `exportFull`); thêm "Theo mẫu sổ" ra đúng bố cục tệp mẫu, nhập lại được | L4, tăng scope T3 |
| AC-09 | Trạng thái trống phân biệt: chưa có bản ghi (kèm nút Tạo mới và Nhập từ Excel), không có kết quả theo bộ lọc (kèm Xoá lọc), tải lỗi (kèm Thử lại) | QR-26 |
| AC-10 | Danh sách Sổ ĐC có đủ AC-03 tới AC-09 với bộ cột của Vụ án đình chỉ | L2 |

### 5.2 Form bản ghi và nhập tay
| Mã | Tiêu chí | Dẫn tới |
| --- | --- | --- |
| AC-11 | Form có ba chế độ với tiêu đề "Thêm mới / Cập nhật / Chi tiết bản ghi sổ tạm đình chỉ (đình chỉ)"; thanh nút trên và dưới; F2 lưu, Esc hủy (hỏi lại khi có thay đổi), F3 xoá, F8 làm trống, Shift+Enter tới lỗi kế; khung lỗi tổng và nhảy tới ô lỗi đầu | L3, L11 |
| AC-12 | Tab: "Thông tin chung", "Quyết định và căn cứ", "Bị can" (chỉ Vụ án), "Thời hiệu và rà soát", "Lịch sử". Chế độ Chi tiết chỉ đọc, có dải "Đang xem, bấm Sửa để thay đổi" | L11 |
| AC-13 | Nhập tay: ô bắt buộc có dấu *: loại hồ sơ, điều luật, nội dung, số QĐ, ngày QĐ, đơn vị lưu giữ. Lưu thiếu ô → lỗi cạnh ô, dữ liệu đã nhập còn nguyên. Sửa bản ghi mang cờ "Thiếu thông tin" lưu được khi chỉ đổi ô khác | BR-27, QR-11, QR-18 |
| AC-14 | Chọn điều luật thì ô "Tội danh (viết tắt)" tự điền; có mức mặc định thì ô Phân loại được gợi ý | BR-22 |
| AC-15 | Ngày hết thời hiệu hiện và đổi ngay khi nhập đủ phân loại và mốc ngày, trước khi lưu; kèm dòng giải thích ("Ngày xảy ra 08/03/2018 + 10 năm") | BR-08, QR-21 |
| AC-16 | Lưu bản ghi nhập tay: tạo bản ghi nguồn "Nhập tay", mã theo BR-25, về danh sách và dòng mới được tô sáng; bấm F2 hai lần liên tiếp chỉ tạo một bản ghi | L3, QR-02, QR-03 |
| AC-17 | Lưu bản ghi trùng QĐ (BR-15) với bản ghi đã có: hộp hỏi "Mở bản ghi đã có" hoặc "Vẫn lưu"; chọn "Vẫn lưu" thì tạo | L3 |
| AC-18 | Form nhập tay không có ô hồ sơ gốc; sau khi lưu, bản ghi có nút "Gắn hồ sơ gốc" (L8). Ô chọn hồ sơ ở L8 chỉ liệt kê hồ sơ đúng loại, đang TĐC/ĐC, trong phạm vi sửa | BR-16, QR-20 |
| AC-19 | Tab Bị can: thêm, sửa, xoá dòng (họ tên *, năm sinh, số + ngày QĐ khởi tố bị can, số + ngày QĐ TĐC bị can); bản ghi gắn Vụ án có ô chọn bị can từ danh sách đối tượng của Vụ án | A2, mục 7 |
| AC-20 | Hai người cùng sửa: người lưu sau nhận thông báo "Bản ghi đã được người khác thay đổi" và nút tải lại; dữ liệu của người lưu trước còn nguyên | BR-20 |
| AC-21 | Tab Lịch sử liệt kê theo thời gian: tạo, sửa (ô nào), sửa thời hiệu (cũ → mới, lý do), rà soát, gắn, gộp, bỏ gộp, phục hồi, huỷ phục hồi, huỷ ghi nhận, lưu trữ, cùng người và lúc | BR-09, BR-24 |

### 5.3 Chuyển từ Vụ việc và Vụ án
| Mã | Tiêu chí | Dẫn tới |
| --- | --- | --- |
| AC-22 | Tạm đình chỉ một Vụ việc qua hộp thoại (L1): Vụ việc sang Tạm đình chỉ và Sổ TĐC có đúng một bản ghi "Đang hiệu lực" nguồn "Từ Vụ việc", ghi trạng thái trước, trong một giao dịch (kiểm bằng ca kiểm trên PostgreSQL: ép lỗi ở bước tạo bản ghi thì trạng thái Vụ việc không đổi) | L1, BR-03, BR-04 |
| AC-23 | Hộp thoại TĐC Vụ việc điền sẵn ô đã có trên Vụ việc; mặc định đơn vị lưu giữ = tổ đang giữ, cán bộ quản lý = ĐTV; ô căn cứ bắt buộc, lưu thiếu thì lỗi cạnh ô | L1, QR-09, QR-10 |
| AC-24 | Sau khi TĐC, người dùng thấy thông báo kèm mã sổ; người có quyền xem sổ (và công tắc bật) thấy thêm liên kết, và form Vụ việc có dải "Đang tạm đình chỉ, bản ghi sổ TDC-…" bấm mở được; người không có quyền không thấy liên kết và dải | L1, QR-01, QR-14 |
| AC-25 | TĐC Vụ việc đã có bản ghi "Đang hiệu lực" bị từ chối với lời dẫn tới bản ghi đó; Vụ việc vừa bị người khác đổi thì hộp thoại báo "Hồ sơ đã thay đổi" và không ghi gì | BR-02, L1 |
| AC-26 | Form Vụ việc có ô "Phân loại tội phạm" (ô gõ-để-tìm bốn mức); lưu và hiện lại đúng; danh sách Vụ việc lọc được theo phân loại | BR-22, C2 |
| AC-27 | Vụ án đã nhận quản trị: hành động TĐC/ĐC có nhóm ô của sổ; khi hành động được thực thi, bản ghi sổ xuất hiện với trạng thái và giai đoạn trước; khi mới trình hoặc bị từ chối, sổ không có bản ghi | L2, BR-06 |
| AC-28 | Vụ án chưa nhận quản trị: TĐC/ĐC qua hộp thoại, lưu là có bản ghi sổ ngay | L2 |
| AC-29 | Từ Sổ, "Thêm từ Vụ việc" / "Thêm từ Vụ án" mở ô gõ-để-tìm chỉ liệt kê hồ sơ được phép TĐC/ĐC trong phạm vi sửa, chọn xong mở đúng hộp thoại hoặc hành động của hồ sơ đó | L2, BR-23 |
| AC-30 | Mọi cột TĐC/ĐC cũ của hồ sơ gốc (số, ngày QĐ, lý do, số lần, ngày hết thời hiệu) có giá trị khớp bản ghi sổ sau mỗi lần TĐC/ĐC, cả qua hành động pháp lý | BR-21 |
| AC-31 | TĐC lần hai một hồ sơ đã phục hồi: bản ghi mới "Lần thứ 2", bản ghi cũ không đổi, cột số lần TĐC của hồ sơ = 2 | BR-07 |

### 5.4 Phục hồi và hết thời hiệu
| Mã | Tiêu chí | Dẫn tới |
| --- | --- | --- |
| AC-32 | Phục hồi bản ghi gắn Vụ việc: Vụ việc về đúng trạng thái trước (thử với Đang xác minh, Đã phân công); lịch sử trạng thái có hai dòng cách nhau 1 mili giây, mốc Phục hồi trước (→ Phục hồi nguồn tin → trạng thái trước); bản ghi "Đã phục hồi" | L5, BR-05 |
| AC-33 | Trạng thái trước là Quá hạn hoặc Phục hồi nguồn tin: Vụ việc về Đã phân công khi có ĐTV, Đang xác minh khi không | BR-05 |
| AC-34 | Sau phục hồi Vụ việc, hạn giải quyết = ngày QĐ phục hồi + 30 ngày theo quy tắc hạn có phiên bản `THOI_HAN_PHUC_HOI` (QĐ 05/12/2026 → hạn 04/01/2027); Vụ việc do quy trình xử lý giữ hạn thì sổ không ghi hạn; các cột phục hồi và kết quả phục hồi của Vụ việc được ghi | BR-30, BR-21 |
| AC-35 | Phục hồi bản ghi gắn Vụ án đã nhận quản trị mở hành động pháp lý phục hồi; khi thực thi, Vụ án về Đang điều tra giai đoạn phục hồi và bản ghi "Đã phục hồi"; chưa thực thi thì bản ghi vẫn "Đang hiệu lực" kèm nhãn "Đang chờ duyệt: <tên hành động>" (áp cho phục hồi, đình chỉ, ghi nhận hết thời hiệu); số, ngày QĐ đã nhập ở hộp thoại được điền sẵn vào form hành động | L5, L2, BR-06, QR-09 |
| AC-36 | Có hành động pháp lý phục hồi từ Đình chỉ (`RESTORE_DISCONTINUED`): Vụ án Đình chỉ → Đang điều tra giai đoạn phục hồi, bản ghi Sổ ĐC "Đã phục hồi"; dùng được sau khi phiên bản quy tắc chứa mã này phát hành (AC-113) | L5, yêu cầu 2, BR-42 |
| AC-37 | Hộp thoại phục hồi nêu rõ "Hồ sơ … sẽ trở về trạng thái …" trước khi xác nhận; thiếu số/ngày/căn cứ, ngày QĐ phục hồi trước ngày QĐ TĐC hoặc sau hôm nay → lỗi cạnh ô; hai người cùng phục hồi thì một người nhận "Bản ghi đã thay đổi" | BR-05, QR-04, QR-21 |
| AC-38 | Bản ghi Vụ việc không rõ trạng thái trước (dữ liệu nạp): hộp thoại bắt chọn Đang xác minh hoặc Đã phân công (chỉ khi có ĐTV); Vụ án không hỏi | L5, BR-28 |
| AC-39 | Phục hồi bản ghi chưa gắn hồ sơ. Vụ việc + "Tạo hồ sơ mới": tạo Vụ việc với dữ liệu sổ và mã theo dãy số, kết thúc ở Đang xác minh, bản ghi gắn và "Đã phục hồi". Vụ án đã nhận quản trị + "Tạo hồ sơ mới": tạo Vụ án ở trạng thái TĐC/ĐC, bản ghi gắn và vẫn "Đang hiệu lực", hành động phục hồi được mở chờ duyệt. Người thiếu quyền tạo hồ sơ không thấy lựa chọn này. "Gắn hồ sơ có sẵn" đi L8 rồi phục hồi | BR-17 |
| AC-40 | Bản ghi "Đã phục hồi": mọi ô chỉ đọc trừ Ghi chú; không còn nút Phục hồi, Rà soát; hiện ở thẻ "Đã phục hồi" | BR-05, BR-29 |
| AC-41 | Nút "Ghi nhận hết thời hiệu" hiện ở bản ghi mức "Đã hết thời hiệu" và ở bản ghi chưa tính được thời hiệu (khi đó bắt buộc lý do); gọi API với bản ghi còn thời hiệu bị từ chối | L6, BR-12 |
| AC-42 | Ghi nhận hết thời hiệu Vụ việc: Vụ việc sang trạng thái đã chọn trong hai trạng thái hết thời hiệu, bản ghi đóng "Hết thời hiệu" | L6 |
| AC-43 | Ghi nhận hết thời hiệu Vụ án đã nhận quản trị: thực thi `REVIEW_EXPIRY` thì bản ghi TĐC vẫn "Đang hiệu lực" và có nhãn "Đã xác nhận hết thời hiệu", Vụ án vẫn Tạm đình chỉ; sau đó thực thi `DISCONTINUE_EXPIRED` thì bản ghi TĐC đóng "Chuyển đình chỉ", Sổ ĐC có bản ghi mới; hai bản ghi có liên kết qua lại bấm được | L6, BR-12 |

### 5.5 Thời hiệu, cảnh báo, rà soát
| Mã | Tiêu chí | Dẫn tới |
| --- | --- | --- |
| AC-44 | Thời hiệu tính đúng cho bốn phân loại, với mốc ngày xảy ra; ví dụ NT + 08/03/2018 → 08/03/2028; ĐBNT + 29/02/2004 → 29/02/2024; INT + 29/02/2020 → 28/02/2025 | BR-08 |
| AC-45 | Thiếu ngày xảy ra: tính từ ngày tiếp nhận và hiện nhãn "Tạm tính" ở form và danh sách; bổ sung ngày xảy ra thì tính lại và mất nhãn | BR-08 |
| AC-46 | Thiếu phân loại hoặc thiếu cả hai ngày: không có ngày, hiện "Chưa đủ dữ liệu để tính", bản ghi có trong bộ lọc "Chưa tính được thời hiệu" | BR-08 |
| AC-47 | Sửa tay thời hiệu: cần quyền và lý do; lịch sử ghi cũ → mới; sửa phân loại sau đó không làm đổi ngày; "Tính lại theo quy tắc" đưa về giá trị tính | BR-09 |
| AC-48 | Đánh dấu "Không áp dụng thời hiệu" (kèm lý do): cột hiện "Không áp dụng", bản ghi không có mức cảnh báo và không nhận chuông | BR-09, BR-29 |
| AC-49 | Mức cảnh báo đúng theo bảng ranh giới: D = 28/02/2027 → mốc 3 tháng 28/11/2026 (27/11 Vàng, 28/11 Đỏ); D = 31/05/2027 → mốc 3 tháng 28/02/2027; D = 15/08/2027 → mốc 12 tháng 15/08/2026 (14/08 không màu, 15/08 Xanh), mốc 6 tháng 15/02/2027; ngày D còn Đỏ, ngày D + 1 là "Đã hết"; kiểm bằng đồng hồ giả lúc 23:59 và 00:00 giờ Việt Nam; đổi ngưỡng trong cài đặt thì mức của mọi bản ghi đổi ngay ở lần đọc kế tiếp (không có việc tính lại chạy nền); đổi số năm thì ngày hết thời hiệu của mọi bản ghi tự tính đã đổi xong khi yêu cầu lưu trả về | BR-10 |
| AC-50 | Bản ghi sang mức mới: cán bộ quản lý và tổ trưởng đơn vị lưu giữ mỗi người nhận đúng một chuông; chạy lại bộ tính trong ngày không gửi thêm; mức "Đã hết" sau 7 ngày chưa ghi nhận thì gửi lại; thông báo và dấu đã gửi nằm trong một giao dịch (ép lỗi sau khi ghi thì không còn cả hai) | BR-11, L9 |
| AC-51 | Bấm chuông mở đúng bản ghi; người đã mất quyền đọc bản ghi không nhận chuông | BR-11, QR-14 |
| AC-52 | Ghi nhận rà soát một bản ghi: thêm dòng vào tab, cột "Rà soát gần nhất" đổi, cờ quá kỳ tắt; ngày rà soát tương lai hoặc trước ngày QĐ → lỗi cạnh ô; dòng rà soát không có nút sửa, xoá, chỉ có "Đính chính" (thêm dòng mới trỏ tới dòng sai, dòng sai hiện gạch) | L7, BR-13 |
| AC-53 | Chọn nhiều dòng → "Ghi nhận rà soát": mỗi bản ghi đang hiệu lực nhận một dòng rà soát; bản ghi không hợp lệ (đã phục hồi, ngoài quyền) được liệt kê lý do, không chặn các dòng khác | L7 |
| AC-54 | Cờ "Quá kỳ rà soát" bật khi hôm nay sau ngày (lần rà soát hợp lệ gần nhất, hoặc ngày QĐ, cộng kỳ cấu hình): rà soát 10/11 với kỳ 1 tháng thì 10/12 chưa bật, 11/12 bật; bản ghi thiếu ngày QĐ và chưa rà soát lấy mốc là ngày tạo bản ghi; thẻ thống kê và bộ lọc khớp | BR-13 |
| AC-55 | Màn cài đặt có: số năm thời hiệu theo bốn mức, ba ngưỡng cảnh báo, kỳ rà soát, số ngày nhắc lại, thời hạn huỷ phục hồi; không có ô thời hạn sau phục hồi (lấy từ quy tắc hạn, BR-30); ngưỡng không giảm dần hoặc số không dương bị từ chối kèm lý do; trước khi lưu thay đổi ngưỡng hoặc số năm, màn hình nêu số bản ghi sẽ đổi mức; lưu xong có hiệu lực ngay | BR-08, BR-10, BR-13, QR-21 |

### 5.6 Nhập Excel
| Mã | Tiêu chí | Dẫn tới |
| --- | --- | --- |
| AC-56 | "Tải tệp mẫu" trả tệp có ba sheet (Vụ việc TĐC, Vụ án TĐC, Vụ án ĐC) đúng bố cục tệp của chủ dự án (tiêu đề hai dòng, ô gộp), có sẵn danh sách chọn cho Phân loại | D3 |
| AC-57 | Nhập đúng tệp mẫu gốc của chủ dự án (2 dòng mỗi sheet): xem trước hiểu đúng từng ô, kể cả "47 ↵ 11/01/2000" thành số 47 và ngày 11/01/2000, ô chỉ có ngày ("↵ 26/7/1999"), ngày kiểu Excel và ngày kiểu chữ dd/mm/yyyy | D3, L4 |
| AC-58 | Ô ngày hết thời hiệu trong tệp không được tin: hệ thống tự tính theo BR-08; lệch với ô trong tệp thì dòng có cảnh báo nêu hai giá trị | BR-08, C1 |
| AC-59 | Lỗi chặn theo dòng, nêu ô và cách sửa: thiếu ô bắt buộc (trừ số QĐ và cán bộ), ngày không đọc được, phân loại lạ, điều luật không có trong danh mục, đơn vị lưu giữ không khớp tổ nào hoặc ngoài phạm vi ghi của người nhập, cán bộ khớp nhiều người, hai dòng trùng nhau trong tệp. Cảnh báo (không chặn): thiếu số QĐ (cờ "Thiếu QĐ"), cán bộ không khớp ai (lưu tên chữ, cờ "Chưa gán cán bộ") | D2, D4, BR-15, BR-37 |
| AC-60 | Có lỗi chặn: nút Xác nhận bị vô hiệu kèm lý do; gọi API xác nhận vẫn bị từ chối và không dòng nào được ghi | BR-14 |
| AC-61 | Dòng trùng bản ghi đang hiệu lực (số QĐ "22/QĐ" và " 22/qđ " coi là một): hiện bản ghi trùng; phải chọn Bỏ qua/Cập nhật; "Cập nhật" chỉ đổi ô Excel có giá trị, không xoá dữ liệu đang có, không đổi ô khoá, thêm bị can chưa có. Trùng bản ghi đã kết thúc: lựa chọn là Bỏ qua/Tạo bản ghi mới, bản ghi cũ không đổi. Trùng bản ghi ngoài phạm vi: chỉ thấy lời báo và Bỏ qua | BR-15 |
| AC-62 | Xác nhận: mọi dòng được ghi trong một giao dịch (ép lỗi ở dòng cuối thì không dòng nào được ghi); kết quả nêu số thêm, cập nhật, bỏ qua; danh sách lọc theo lượt nhập | BR-14, QR-01, QR-13 |
| AC-63 | Bản xem trước: xác nhận lần hai bị từ chối; hai yêu cầu xác nhận đồng thời chỉ một thành công và các dòng chỉ được ghi một lần; người khác dùng bị từ chối; sau 30 phút bị từ chối với lời mời tải lại tệp; còn dùng được sau khi máy chủ khởi động lại | BR-14 |
| AC-64 | Tệp không phải .xlsx, quá 5 MB, quá 5.000 dòng dữ liệu, sai tên sheet/tiêu đề cột, hoặc tệp độc hại (công thức ngoài, macro) bị từ chối với lý do bằng lời | L4 |
| AC-65 | "Lịch sử nhập" liệt kê từng lượt: người, lúc, tên tệp, số thêm/cập nhật/bỏ qua; bấm một lượt ra danh sách bản ghi của lượt đó | L4, BR-24 |
| AC-66 | Sheet Vụ án có nhiều dòng cùng vụ (cùng số + ngày QĐ khởi tố vụ án và QĐ TĐC) khác bị can: gộp thành một bản ghi với nhiều bị can, không coi là trùng | A2, BR-15 |

### 5.7 Gắn, gộp, sửa, lưu trữ, xoá
| Mã | Tiêu chí | Dẫn tới |
| --- | --- | --- |
| AC-67 | Gắn bản ghi chưa gắn vào hồ sơ chưa có bản ghi (dữ liệu trước khi nạp): bản ghi có liên kết tới hồ sơ, trạng thái trước lấy từ lịch sử hồ sơ, hồ sơ có dải dẫn tới bản ghi. Hồ sơ gốc có bản ghi đã kết thúc bị xoá mềm thì liên kết hiện "Hồ sơ gốc đã bị xoá" | L8, BR-16 |
| AC-68 | Gắn vào hồ sơ đã có bản ghi đang hiệu lực: màn so sánh từng ô; xác nhận thì bản ghi của hồ sơ nhận ô còn trống, bản ghi kia thành "Đã gộp" (ẩn khỏi danh sách mặc định, mở được từ lịch sử); "Bỏ gộp" khi bản ghi đích chưa đổi đưa cả hai bản ghi về đúng như trước khi gộp | BR-16 |
| AC-69 | Lưu trữ ⇄ Khôi phục lưu trữ bản ghi đã kết thúc: bản ghi chuyển giữa thẻ trạng thái của nó và thẻ "Đã lưu trữ"; hồ sơ gốc không đổi; bản ghi "Đang hiệu lực" không có nút Lưu trữ và API từ chối | L11, BR-19 |
| AC-70 | Xoá bản ghi hợp lệ: hộp xác nhận nêu mã, số bị can, số dòng rà soát; xoá xong bản ghi biến mất khỏi danh sách và thẻ đếm | BR-19, QR-04 |
| AC-71 | Bản ghi đã gắn hồ sơ hoặc đã phục hồi: không có nút Xoá; gọi API xoá bị từ chối với lời mời Lưu trữ | BR-19 |
| AC-72 | ADMIN xoá kèm dữ liệu bản ghi chưa gắn hồ sơ: phải gõ đúng mã; gõ sai bị từ chối; người không phải ADMIN không thấy nút và bị API từ chối | BR-19 |
| AC-73 | Bản ghi gắn Vụ án đã nhận quản trị: ô số QĐ, ngày QĐ, căn cứ chỉ đọc kèm chú thích "Đổi bằng hành động pháp lý tại Vụ án" | BR-20 |

### 5.8 Quyền, nhật ký, dữ liệu sai
| Mã | Tiêu chí | Dẫn tới |
| --- | --- | --- |
| AC-74 | Mỗi ô "Có" của ma trận mục 2 làm được; mỗi ô "Không" bị từ chối ở API (403 hoặc không tìm thấy) và nút tương ứng không hiện | mục 2, QR-27 |
| AC-75 | Cán bộ tổ A (mức Cả tổ) không thấy bản ghi có đơn vị lưu giữ là tổ B trong danh sách, thẻ đếm, tìm kiếm, xuất Excel, ô chọn, và mở thẳng địa chỉ thì nhận "không tìm thấy" | BR-18 |
| AC-76 | Người thấy bản ghi theo sổ nhưng không đọc được Vụ án gốc (Vụ án hạn chế) không thấy bản ghi đó | BR-18 |
| AC-77 | Ba mẫu quyền dựng sẵn ("Sổ: cán bộ", "Sổ: tổ trưởng", bổ sung quyền xem vào mẫu Lãnh đạo) có ở màn Phân quyền; gán cho tổ thì thành viên có đúng quyền theo ma trận; màn Tra cứu quyền của một thành viên hiện dòng "Sổ TĐC · Xem: Cả tổ ← mẫu Sổ: cán bộ của <tên tổ>" | mục 2, E1 |
| AC-78 | Mỗi thao tác của BR-24 để lại một dòng nhật ký có người, lúc, mã bản ghi, loại thao tác; nhật ký không chứa nội dung vụ việc, họ tên bị can | BR-24 |
| AC-79 | Dữ liệu sai bị từ chối ở máy chủ kèm mã lỗi mà giao diện dịch thành lời: ngày QĐ tương lai, ngày QĐ trước ngày tiếp nhận, ngày xảy ra sau ngày tiếp nhận, năm sinh ngoài khoảng, số QĐ quá dài, mã danh mục không tồn tại | BR-27, QR-05, QR-19 |
| AC-80 | Mọi ô chọn trong các màn mới và các hộp thoại mới là ô gõ-để-tìm; cổng kiểm tự động thất bại khi có thẻ `select` thường trong thư mục tính năng | BR-23, F1 |
| AC-81 | Công tắc `stay-register` tắt: menu và route của sổ không dùng được; TĐC một Vụ việc vẫn tạo bản ghi sổ (thấy lại khi bật) | BR-26 |

### 5.9 Nạp dữ liệu đang có
| Mã | Tiêu chí | Dẫn tới |
| --- | --- | --- |
| AC-82 | Chạy thử in: số bản ghi sẽ tạo theo loại, số hồ sơ thiếu số QĐ / ngày QĐ / phân loại, 20 dòng mẫu, và câu nêu rõ bao nhiêu bản ghi nạp chưa có thời hiệu cho tới khi bổ sung phân loại (production: 504/504 Vụ việc); không ghi gì vào CSDL | L10, BR-28 |
| AC-83 | Chạy thật trên bản sao dữ liệu: mỗi hồ sơ đang TĐC/ĐC có đúng một bản ghi đang hiệu lực; chạy lần hai tạo 0 bản ghi; hoàn tác theo mã lượt xoá đúng các bản ghi của lượt, không chạm bản ghi khác | BR-28, BR-02 |
| AC-84 | Bản ghi nạp có trạng thái trước lấy từ lịch sử khi có; hồ sơ không có lịch sử thì để trống và AC-38 áp dụng | BR-28 |

### 5.10 Phi chức năng
| Mã | Tiêu chí | Dẫn tới |
| --- | --- | --- |
| AC-85 | Với 5.000 bản ghi trên PostgreSQL tại máy, 50 lần gọi API danh sách (trang 20 dòng, có lọc và tìm) và 50 lần gọi API thẻ thống kê: lần chậm thứ ba mỗi loại (p95) không quá 1.000 ms | NF-01 |
| AC-86 | Xem trước tệp 2.000 dòng xong trong 20 giây; xác nhận trong 30 giây | NF-02 |
| AC-87 | Bộ tính cảnh báo 5.000 bản ghi chạy xong trong 60 giây và không gửi trùng khi chạy song song hai tiến trình | NF-03 |
| AC-88 | Migration chỉ thêm bảng, cột, giá trị enum; chạy trên bản sao production không lỗi. Kịch bản lùi (gỡ bảng mới, cột mới) chạy được trên bản sao khi sổ chưa có bản ghi nhập tay/Excel/rà soát; khi đã có thì kịch bản lùi từ chối chạy và đường lùi là tắt công tắc (dữ liệu giữ nguyên) sau khi xuất Excel đầy đủ | NF-05 |
| AC-89 | Ở bề rộng 1366 px với bộ dữ liệu mẫu (nội dung 1.500 ký tự, họ tên 60 ký tự, 300 dòng): trang không có thanh cuộn ngang ngoài bảng, không ô nào đè lên ô khác, tiêu đề cột còn thấy khi cuộn | NF-04, QR-25, QR-31 |

### 5.11 Hồi quy (hành vi hiện có)
| Mã | Tiêu chí | Dẫn tới |
| --- | --- | --- |
| AC-R01 | Trên cùng một bản sao dữ liệu, Báo cáo TĐC (`/reports/tdac` vụ án, vụ việc), Phụ lục 1–6 và gói báo cáo tháng cho cùng số liệu trước khi deploy và sau khi deploy + nạp dữ liệu cũ; khác biệt duy nhất được phép là dòng nhóm theo lý do (mỗi lý do một nhóm). Nạp dữ liệu cũ không ghi cột thời hiệu, rà soát, số lần TĐC của hồ sơ | H4, L5, BR-28 |
| AC-R02 | Đổi trạng thái Vụ việc không liên quan TĐC qua `PATCH /incidents/:id/status` (tiếp nhận, phân công, giải quyết, không khởi tố) hoạt động như trước; đích "chuyển vụ án" vẫn bị route này từ chối (400 `BUSINESS_ACTION_REQUIRED`) và chỉ đi qua `POST /incidents/:id/prosecute` | H1, H9 |
| AC-R03 | `PATCH /incidents/:id/status` sang Tạm đình chỉ với thân yêu cầu cũ (số, ngày, lý do; có hoặc không có căn cứ) vẫn thành công và nay tạo thêm bản ghi sổ mang cờ "Thiếu thông tin", đơn vị lưu giữ và cán bộ lấy từ Vụ việc; cùng API sang "Phục hồi nguồn tin" với thân cũ vẫn thành công, đóng bản ghi và đưa Vụ việc về trạng thái trước | H1, BR-03, BR-31 |
| AC-R04 | Hành động pháp lý Vụ án (trình, duyệt, thực thi, từ chối) của các hành động không phải TĐC/ĐC/phục hồi không đổi | H3 |
| AC-R05 | Danh sách Vụ việc và Vụ án: số trên thẻ "Tạm đình chỉ", "Đình chỉ" không đổi | H5 |
| AC-R06 | Tab "Vụ việc TĐC", "Vụ án TĐC" trong form Vụ án và các ô TĐC/phục hồi/thời hiệu trong form Vụ việc vẫn mở và hiện dữ liệu; các ô nay do sổ ghi thành chỉ đọc kèm liên kết tới sổ; các ô khác của hai form lưu như trước | H6, BR-21 |
| AC-R07 | Hồ sơ TĐC vẫn dừng đồng hồ quy trình xử lý; phục hồi thì hạn bước dời đúng thời gian dừng | H7 |
| AC-R08 | Hồ sơ TĐC không được đếm là đã giải quyết ở ba nơi: thẻ thống kê danh sách Vụ việc và Vụ án, bảng điều khiển trang chủ, màn `/kpi` (số trước và sau bằng nhau trên cùng dữ liệu); bộ nhắc hạn không gửi nhắc hạn cho hồ sơ đang TĐC | H8, L6 |
| AC-R09 | Chuyển Vụ việc → Vụ án, Đơn thư → Vụ án, Đơn thư → Vụ việc không đổi | H9 |
| AC-R10 | Nhập Excel phường/xã phụ trách không đổi | H10 |
| AC-R11 | Phạm vi dữ liệu Đơn thư, Vụ việc, Vụ án, Hồ sơ phân công của mọi người dùng không đổi sau khi thêm hai loại bản ghi mới vào bộ máy quyền | BR-18 |
| AC-R12 | Phân công ĐTV (đơn và hàng loạt) cho Vụ việc không ở Tạm đình chỉ hoạt động như trước (Vụ việc sang Đang xác minh). Với Vụ việc đang Tạm đình chỉ: chỉ ĐTV đổi, Vụ việc vẫn Tạm đình chỉ, bản ghi sổ vẫn "Đang hiệu lực", lịch sử trạng thái không có dòng mới | BR-40 |

### 5.11b Bổ sung sau review nghiệp vụ
| Mã | Tiêu chí | Dẫn tới |
| --- | --- | --- |
| AC-90 | Ghi nhận hết thời hiệu bản ghi chưa gắn hồ sơ: Vụ việc → bản ghi "Hết thời hiệu"; Vụ án → bản ghi TĐC "Chuyển đình chỉ" và Sổ ĐC có bản ghi mới chưa gắn hồ sơ, hai bản ghi nối nhau; không hồ sơ nào bị đổi | L6, BR-12 |
| AC-91 | Bản ghi đã hết thời hiệu (cả hai sổ) không có nút Phục hồi và API phục hồi từ chối; sau khi người có quyền sửa thời hiệu kèm lý do làm bản ghi còn thời hiệu thì phục hồi được | BR-32, L5 |
| AC-92 | Vụ án đang TĐC được thực thi hành động `DISCONTINUE_SUSPENDED` (căn cứ khác thời hiệu): bản ghi TĐC đóng "Chuyển đình chỉ", Sổ ĐC có bản ghi mới nối với nó, các cột đình chỉ của Vụ án được ghi | BR-33, L2 |
| AC-93 | Bản ghi "Đang hiệu lực" đã gắn: sửa phân loại hoặc ngày xảy ra ở sổ thì hồ sơ gốc đổi theo và ngược lại; ngày hết thời hiệu ở hai nơi luôn bằng nhau. Khi gắn bản ghi có phân loại vào hồ sơ chưa có phân loại, hồ sơ nhận phân loại của bản ghi | BR-34 |
| AC-94 | Máy chủ từ chối tạo bản ghi Sổ ĐC loại Vụ việc qua mọi đường (form, API, Excel) | BR-01 |
| AC-95 | Thời hiệu của một bản ghi được sửa làm mức nhẹ đi (Đỏ → Vàng hoặc hết màu): không có chuông nào được gửi; sau đó trở lại mức nặng hơn thì gửi một chuông | BR-11 |
| AC-96 | Người có quyền xem mức "Chỉ của mình" chỉ thấy bản ghi mình là cán bộ quản lý; mức "Đúng tổ" không thấy bản ghi của tổ con; mức "Cả tổ" thấy cả tổ con; mức "Toàn bộ" thấy cả bản ghi chưa có đơn vị lưu giữ | BR-18 |
| AC-97 | Bản ghi ở từng trạng thái đã kết thúc (Hết thời hiệu, Chuyển đình chỉ, Đã gộp, Đóng do đối soát) và mọi bản ghi Sổ ĐC: không màu cảnh báo, không nhận chuông khi bộ tính chạy; Sổ ĐC hiện chữ "Còn thời hiệu tới …" hoặc "Đã hết thời hiệu" | BR-29, L9 |
| AC-98 | Trình hành động TĐC cho Vụ án đã có bản ghi TĐC đang hiệu lực bị từ chối kèm liên kết tới bản ghi; sau khi hành động được thực thi, người thực thi thấy liên kết tới bản ghi sổ mới | L2 |
| AC-99 | Hộp thoại nhập: chọn được sheet; có nút "Áp cho mọi dòng trùng"; khi có lỗi chặn tải được tệp lỗi là tệp gốc thêm cột "Lỗi" đúng từng dòng | L4 |
| AC-100 | Gọi API xem trước nhập quá 10 lần trong một phút bị từ chối với lời "thử lại sau" | NF-06 |
| AC-101 | Đường cũ: Vụ việc đang TĐC chưa có bản ghi (trước khi nạp) được chuyển sang "Phục hồi nguồn tin": hệ thống tạo bản ghi nguồn "Dữ liệu cũ" rồi đóng nó "Đã phục hồi", Vụ việc về trạng thái trước theo lịch sử | BR-31 |
| AC-102 | Huỷ phục hồi một Vụ việc trong 7 ngày (tính theo ngày Việt Nam; ngày thứ 7 kể từ ngày phục hồi còn huỷ được, ngày thứ 8 thì không) khi Vụ việc chưa đổi trạng thái tiếp: Vụ việc về Tạm đình chỉ với hạn và các cột cũ như trước lúc phục hồi, bản ghi về "Đang hiệu lực", lịch sử bản ghi có dòng huỷ kèm lý do; sau 7 ngày hoặc khi Vụ việc đã đổi trạng thái thì nút không hiện và API từ chối. Huỷ ghi nhận hết thời hiệu tương tự | BR-35 |
| AC-103 | Xoá mềm Vụ việc/Vụ án đang TĐC/ĐC bị từ chối (xoá mềm chỉ cho trạng thái Tiếp nhận); hồ sơ có bản ghi "Đang hiệu lực" thì lời từ chối kèm liên kết tới bản ghi. Bản ghi "Đang hiệu lực" mà hồ sơ gốc không còn ở TĐC/ĐC hiện cờ "Lệch với hồ sơ gốc"; ADMIN "Đóng do đối soát" kèm lý do, người khác không thấy nút | BR-36, L11 |
| AC-104 | Một lượt tính làm 300 bản ghi của một tổ trưởng đổi mức: người đó nhận đúng một thông báo tổng, bấm mở Sổ đã lọc; lượt làm 3 bản ghi đổi mức thì nhận 3 thông báo riêng | BR-38, L9 |
| AC-105 | Tổ trưởng nhận chuông là thành viên được đánh dấu tổ trưởng của đơn vị lưu giữ; bản ghi "Chưa gán cán bộ" hoặc có cán bộ đã bị khoá thì chỉ tổ trưởng nhận | BR-38, BR-37 |
| AC-106 | Đổi đơn vị lưu giữ sang tổ ngoài phạm vi ghi của người sửa bị từ chối; sửa ngày QĐ sang năm khác không đổi mã bản ghi | BR-39, mục 2 |
| AC-107 | Rời form đang sửa dở (bấm liên kết khác, nút quay lại) có hỏi lại; hết phiên giữa chừng thì sau khi đăng nhập lại người dùng về đúng bản ghi đang mở; tải lại trang ở bước xem trước nhập thì phải chọn tệp lại và được báo rõ | QR-15, QR-28 |
| AC-108 | Dòng rà soát ghi kỳ (Tháng / 6 tháng / Năm); danh sách lọc được theo kỳ của lần rà soát gần nhất | L7, research N1 |
| AC-109 | `PUT /cases/:id` đưa Vụ án chưa nhận quản trị vào hoặc ra TĐC/ĐC thì mở/đóng bản ghi sổ trong cùng giao dịch; với Vụ án đã nhận quản trị, đổi trạng thái bằng đường này bị từ chối dù công tắc quản trị ở trạng thái nào | BR-03, BR-40 |
| AC-110 | Gộp tổ chuyển bản ghi sổ của tổ nguồn sang tổ đích (hoàn tác gộp tổ trả lại); bản ghi của tổ đã ngừng hiện "(đã ngừng)" và khi sửa phải chọn tổ đang hoạt động; bản ghi Vụ án không có bị can hiện "Chưa xác định bị can" ở tab Bị can | E-05, E-13 |

### 5.11c Bổ sung sau review kỹ thuật
| Mã | Tiêu chí | Dẫn tới |
| --- | --- | --- |
| AC-111 | Chính sách đọc của BR-18 (quyền của sổ và đọc được hồ sơ gốc) áp cho mọi đường đọc: người không đọc được Vụ án gốc không thấy bản ghi ở danh sách, thẻ đếm, tìm kiếm, tệp xuất, ô chọn, lịch sử; nhập Excel trùng bản ghi đó chỉ báo "trùng với một bản ghi anh/chị không xem được"; người nhận chuông được kiểm lại lúc gửi nên không nhận chuông của bản ghi đó | BR-18, BR-11 |
| AC-112 | Có hành động pháp lý `DISCONTINUE_SUSPENDED` (Tạm đình chỉ → Đình chỉ): bắt buộc số QĐ, ngày QĐ và căn cứ khác thời hiệu; trình cho Vụ án không ở Tạm đình chỉ bị từ chối; đi qua trình → duyệt → thực thi như mọi hành động | BR-33, K-06 |
| AC-113 | Trước khi phiên bản quy tắc chứa `RESTORE_DISCONTINUED` và `DISCONTINUE_SUSPENDED` được phát hành: nút của hai hành động bị vô hiệu kèm lời "Chưa dùng được: phiên bản quy tắc chứa hành động này chưa được phát hành", API trình trả mã lỗi riêng (không phải lỗi máy chủ); người soạn tự duyệt bị từ chối; sau khi soạn → người thứ hai duyệt → phát hành thì cả hai hành động trình được | BR-42, NF-05 |
| AC-114 | `POST /cases` kèm trạng thái Tạm đình chỉ hoặc Đình chỉ bị từ chối với mã lỗi, không Vụ án nào được tạo; "Tạo hồ sơ mới" từ bản ghi sổ (BR-17) vẫn tạo được Vụ án ở trạng thái đó kèm bản ghi đã gắn | BR-40, BR-17 |
| AC-115 | `PUT /incidents/:id` gửi kèm các cột do sổ ghi (số, ngày QĐ TĐC, lý do, căn cứ, số và ngày QĐ phục hồi, kết quả phục hồi, ngày hết thời hiệu, rà soát): yêu cầu thành công, các ô khác được lưu, các cột ấy giữ nguyên giá trị của sổ | BR-40, BR-21 |
| AC-116 | Cổng kiểm tự động liệt kê mọi chỗ trong mã ghi `status` của Vụ việc và Vụ án và so với danh sách cho phép kèm số đếm ghim: thêm một chỗ ghi ngoài danh sách hoặc số đếm lệch thì cổng đỏ; cổng có ca gieo lỗi và không xanh khi tìm thấy 0 chỗ ghi | BR-41 |
| AC-117 | Sau khi CLI di trú dữ liệu hệ cũ đưa một Vụ việc vào TĐC và một Vụ việc khác ra khỏi TĐC, chạy lại công cụ nạp sổ: hồ sơ mới vào TĐC có đúng một bản ghi "Đang hiệu lực" nguồn "Dữ liệu cũ", bản ghi của hồ sơ đã rời TĐC mang cờ "Lệch với hồ sơ gốc", không bản ghi nào bị tạo trùng | BR-28, L10 |
| AC-118 | Mã bản ghi cấp từ bộ đếm riêng theo (sổ, năm QĐ): 20 lệnh tạo đồng thời cùng sổ cùng năm ra 20 mã khác nhau; mã của bản ghi đã xoá không được cấp lại; dãy số của các loại văn bản khác trong hệ thống không đổi | BR-25 |
| AC-119 | Phục hồi rồi Huỷ phục hồi một Vụ việc: lịch sử trạng thái của Vụ việc không còn hai dòng do lần phục hồi sinh ra; Báo cáo TĐC, Phụ lục 1–6 và gói báo cáo tháng cho cùng số liệu như trước khi phục hồi (không đếm thêm một lần TĐC); việc huỷ có trong tab Lịch sử của bản ghi và nhật ký kiểm toán | BR-35 |
| AC-120 | CSDL tự từ chối: bản ghi "Đang hiệu lực" thứ hai trong cùng sổ cho cùng một Vụ việc, và cho cùng một Vụ án (hai chỉ mục duy nhất riêng); bản ghi có loại hồ sơ không khớp khoá hồ sơ gốc (loại Vụ việc mà gắn Vụ án và ngược lại); lệnh tạo thứ hai mang cùng khoá yêu cầu | BR-02, BR-01 |
| AC-121 | Bỏ gộp khi bản ghi đích đã được sửa sau lúc gộp bị từ chối, lời báo nêu các ô đã đổi, hai bản ghi giữ nguyên; bản ghi đích chưa đổi thì Bỏ gộp đưa nó về đúng giá trị trước lúc gộp, kể cả bị can đã chép | BR-16 |
| AC-122 | Không có nút hay API gỡ liên kết hồ sơ khỏi bản ghi. Bản ghi gắn sai hồ sơ: ADMIN "Đóng do đối soát" kèm lý do, sau đó chạy đối soát thì hồ sơ đang TĐC/ĐC ấy có một bản ghi "Đang hiệu lực" mới nguồn "Dữ liệu cũ"; người không phải ADMIN không thấy nút | BR-36, BR-16 |
| AC-123 | Bản ghi đã kết thúc giữ nguyên phân loại, ngày xảy ra, ngày hết thời hiệu lúc kết thúc khi hồ sơ gốc được sửa sau đó. TĐC lần sau: thời hiệu tính lại theo quy tắc; nếu lần trước có sửa tay thì hộp thoại hiện gợi ý "Lần trước đã sửa tay: <ngày>, lý do <…>" và không tự điền giá trị đó | BR-34 |
| AC-124 | Hai loại chuông của sổ không có trong màn tuỳ chọn thông báo; gọi API tuỳ chọn để tắt chúng bị từ chối; người đã tắt mọi loại thông báo khác vẫn nhận chuông của sổ | BR-11 |

### 5.12 Bảng phủ
| Nguồn | AC |
| --- | --- |
| BR-01 | AC-10, AC-56, AC-94, AC-120 |
| BR-02 | AC-25, AC-83, AC-120 |
| BR-03 | AC-22, AC-27, AC-32, AC-35, AC-R03, AC-109, AC-116 |
| BR-04 | AC-22, AC-27 |
| BR-05 | AC-32, AC-33, AC-35, AC-37, AC-40 |
| BR-06 | AC-27, AC-35, AC-43 |
| BR-07 | AC-31 |
| BR-08 | AC-15, AC-44, AC-45, AC-46, AC-58 |
| BR-09 | AC-47, AC-48 |
| BR-10 | AC-05, AC-49 |
| BR-11 | AC-50, AC-51, AC-95, AC-111, AC-124 |
| BR-12 | AC-41, AC-42, AC-43, AC-90 |
| BR-13 | AC-52, AC-54 |
| BR-14 | AC-60, AC-62, AC-63 |
| BR-15 | AC-17, AC-59, AC-61, AC-66 |
| BR-16 | AC-18, AC-67, AC-68, AC-121, AC-122 |
| BR-17 | AC-39, AC-114 |
| BR-18 | AC-75, AC-76, AC-96, AC-111, AC-R11 |
| BR-19 | AC-69, AC-70, AC-71, AC-72 |
| BR-20 | AC-20, AC-73 |
| BR-21 | AC-30, AC-34, AC-115, AC-R01, AC-R06 |
| BR-22 | AC-14, AC-26 |
| BR-23 | AC-06, AC-29, AC-80 |
| BR-24 | AC-21, AC-65, AC-78 |
| BR-25 | AC-16, AC-118 |
| BR-26 | AC-01, AC-81 |
| BR-27 | AC-13, AC-79 |
| BR-28 | AC-82, AC-83, AC-84, AC-117 |
| BR-29 | AC-40, AC-97 |
| BR-30 | AC-34 |
| BR-31 | AC-R03, AC-101 |
| BR-32 | AC-91 |
| BR-33 | AC-92, AC-112 |
| BR-34 | AC-93, AC-123 |
| BR-35 | AC-102, AC-119 |
| BR-36 | AC-103, AC-122 |
| BR-37 | AC-59, AC-105 |
| BR-38 | AC-104, AC-105 |
| BR-39 | AC-24, AC-106 |
| BR-40 | AC-109, AC-114, AC-115, AC-R12 |
| BR-41 | AC-116 |
| BR-42 | AC-36, AC-112, AC-113 |
| L1 (kể cả lỗi) | AC-22, AC-23, AC-24, AC-25, AC-R12 |
| L2 (kể cả lỗi) | AC-27, AC-28, AC-29, AC-35, AC-92, AC-98, AC-112, AC-113 |
| L3 | AC-11, AC-13, AC-16, AC-17, AC-18 |
| L4 (kể cả lỗi) | AC-56 tới AC-66, AC-99 |
| L5 (kể cả lỗi) | AC-32 tới AC-40, AC-91, AC-102, AC-119 |
| L6 | AC-41, AC-42, AC-43, AC-90, AC-102 |
| L7 (kể cả lỗi) | AC-52, AC-53, AC-108 |
| L8 | AC-67, AC-68, AC-121, AC-122 |
| L9 | AC-49, AC-50, AC-51, AC-97, AC-104, AC-124 |
| L10 | AC-82, AC-83, AC-84, AC-117 |
| L11 | AC-12, AC-69, AC-70, AC-71, AC-73, AC-103 |
| Ma trận quyền (ô Có, ô Không) | AC-74, AC-75, AC-76, AC-77, AC-96, AC-106 |
| NF-01 tới NF-05 | AC-85 tới AC-89, AC-113 |
| NF-06 | AC-64, AC-74, AC-78, AC-100 |
| Đồng nhất Đơn thư (mục 5.1, QR-24, QR-26) | AC-02, AC-03, AC-04, AC-07, AC-08, AC-09 |
| Theo dõi bị can (T2), tổ ngừng và gộp tổ (E-05, E-13) | AC-19, AC-110 |
| Màn cài đặt S-12 | AC-55 |
| Rời form dở dang, hết phiên (QR-15, QR-28) | AC-107 |
| Hành vi hiện có (mục 14) | AC-R01, AC-R02, AC-R03, AC-R04, AC-R05, AC-R06, AC-R07, AC-R08, AC-R09, AC-R10, AC-R11, AC-R12 |
| Ví dụ V-01 tới V-19 | xem cột AC ở mục 11 |
| Hành trình J-01 tới J-06 | kịch bản UAT hành trình (mục 5 của lượt chạy) |

## 6. Trường hợp biên và ngoại lệ
| # | Trường hợp | Xử lý | AC |
| --- | --- | --- | --- |
| E-01 | Ngày xảy ra 29/02, năm đích không nhuận | 28/02 | AC-44 |
| E-02 | Ô ngày trong Excel là chữ, có xuống dòng, hoặc chỉ có ngày không có số | Tách số và ngày; không đọc được thì lỗi dòng | AC-57, AC-59 |
| E-03 | Tên cán bộ trong Excel khớp hai người | Lỗi dòng, nêu hai tài khoản | AC-59 |
| E-04 | Xoá mềm hồ sơ gốc đang TĐC/ĐC | Từ chối: xoá mềm chỉ cho trạng thái Tiếp nhận; có bản ghi hiệu lực thì lời báo dẫn tới bản ghi (BR-36). Hồ sơ có bản ghi đã kết thúc bị xoá: bản ghi còn, liên kết hiện "Hồ sơ gốc đã bị xoá" | AC-103, AC-67 |
| E-05 | Tổ lưu giữ bị ngừng hoặc gộp | Gộp tổ chuyển bản ghi sang tổ đích; tổ ngừng: bản ghi còn, ô đơn vị hiện tên kèm "(đã ngừng)", sửa thì phải chọn tổ đang hoạt động | AC-110 |
| E-06 | Cán bộ quản lý bị khoá tài khoản | Bản ghi còn; chuông chỉ tới tổ trưởng; danh sách có bộ lọc "Cán bộ đã ngừng" | AC-06, AC-105 |
| E-07 | Phục hồi khi hồ sơ gốc không còn ở TĐC/ĐC (dữ liệu lệch) | Từ chối, nêu trạng thái hiện tại; bản ghi hiện cờ lệch; ADMIN "Đóng do đối soát" | AC-103 |
| E-08 | Hai người cùng phục hồi một bản ghi | Một thành công, một nhận 409 | AC-37 |
| E-09 | Bấm Xác nhận nhập hai lần | Lần hai bị từ chối vì mã đã dùng; không ghi trùng | AC-63 |
| E-10 | Vụ án có hành động TĐC đang chờ duyệt, người khác trình thêm | Từ chối theo luật hiện có của hành động pháp lý | AC-27 |
| E-11 | Bản ghi hết thời hiệu nhưng được sửa phân loại làm thời hiệu dài ra | Mức tính lại; không gửi chuông "nhẹ đi" | AC-95 |
| E-12 | Sổ có bản ghi rất cũ (QĐ năm 1999) | Mã theo năm QĐ (TDC-1999-…); thời hiệu có thể đã hết từ lâu, hiện "Đã hết N ngày" | AC-05, AC-16 |
| E-13 | Vụ án không có bị can (TĐC vì chưa xác định được bị can) | Tab Bị can trống hợp lệ, hiện "Chưa xác định bị can" | AC-110 |
| E-14 | Nhập Excel dòng trùng bản ghi đã kết thúc | Lựa chọn là Bỏ qua hoặc Tạo bản ghi mới (lần khác) | AC-61 |
| E-15 | Vụ án được nhận quản trị sau khi đã có bản ghi sổ | Bản ghi đã có giữ nguyên; thao tác tiếp theo đi đường của Vụ án lúc đó (đã nhận: hành động pháp lý; chưa nhận: sửa thẳng qua dịch vụ sổ) | AC-28, AC-109 |
| E-17 | Nhập 300 dòng sổ cũ đã hết thời hiệu từ lâu | Lượt tính đầu gửi thông báo tổng, không gửi 300 chuông | AC-104 |
| E-18 | Vụ việc có trạng thái trước là "Phục hồi nguồn tin" (dữ liệu cũ) | Phục hồi về Đã phân công hoặc Đang xác minh | AC-33 |
| E-16 | Mất mạng khi lưu form | Báo lỗi, dữ liệu trên form còn nguyên, lưu lại không tạo trùng | AC-16, QR-11 |
| E-19 | Mức đi Đỏ → Vàng (sửa thời hiệu) → Đỏ | Thế hệ mức tăng mỗi lần đổi; lần trở lại Đỏ gửi một chuông mới | AC-95 |
| E-20 | Hai yêu cầu xác nhận nhập đồng thời, hoặc máy chủ khởi động lại giữa xem trước và xác nhận | Một yêu cầu thắng, không ghi trùng; bản xem trước còn dùng được sau khởi động lại | AC-63 |
| E-21 | Bỏ gộp khi bản ghi đích đã được sửa sau lúc gộp | Từ chối, nêu ô đã đổi | AC-121 |
| E-22 | Trình hành động mới khi phiên bản quy tắc chứa nó chưa phát hành | Nút vô hiệu kèm lý do; API trả mã lỗi riêng | AC-113 |
| E-23 | Phân công ĐTV cho Vụ việc đang TĐC | Chỉ đổi ĐTV, giữ TĐC và bản ghi sổ | AC-R12 |
| E-24 | Bản ghi thiếu ngày QĐ, chưa rà soát lần nào | Mốc quá kỳ rà soát = ngày tạo bản ghi | AC-54 |

## 7. Dữ liệu

### 7.1 Thực thể
| Thực thể | Trường chính | Ghi chú |
| --- | --- | --- |
| Bản ghi sổ (`StayEntry`) | mã; sổ (TĐC / ĐC); loại hồ sơ (Vụ việc / Vụ án); hồ sơ gốc (Vụ việc hoặc Vụ án, có thể trống); nguồn (Nhập tay / Excel / Từ Vụ việc / Từ Vụ án / Dữ liệu cũ); lượt nhập; lần thứ; trạng thái bản ghi; trạng thái trước; giai đoạn trước; điều luật; tội danh viết tắt; nội dung; ngày tiếp nhận; ngày xảy ra; phân loại tội phạm; QĐ phân công (số, ngày; Vụ việc); QĐ khởi tố vụ án (số, ngày; Vụ án); QĐ TĐC hoặc ĐC (số, ngày); lý do (danh mục, nhiều); căn cứ (điểm khoản điều; nội dung); ngày hết thời hiệu; cách tính (theo ngày xảy ra / tạm tính / sửa tay / không áp dụng); lý do sửa thời hiệu; tình trạng hồ sơ; kết quả giải quyết; đơn vị lưu giữ; cán bộ quản lý (tài khoản) hoặc tên cán bộ dạng chữ; các cờ (thiếu thông tin, thiếu QĐ, chưa gán cán bộ, lệch với hồ sơ gốc, đã từng gắn hồ sơ, đã xác nhận hết thời hiệu); ghi chú; QĐ phục hồi (số, ngày, căn cứ, kết quả); QĐ ghi nhận hết thời hiệu (số, ngày, kết quả, lý do); lúc kết thúc; ảnh chụp giá trị lúc kết thúc; ảnh chụp hồ sơ gốc trước phục hồi/ghi nhận (trạng thái, hạn, các cột cũ, các dòng lịch sử đã sinh); ảnh chụp lúc gộp (giá trị trước và sau của bản ghi đích, bị can được chép, dấu phiên bản của bản ghi đích); bản ghi nối (TĐC → ĐC; gộp vào); thế hệ mức và mức đã báo; khoá yêu cầu chống trùng; lưu trữ lúc; người tạo, lúc tạo, lúc sửa | Bảng mới. Hai tài nguyên quyền phân theo cột "sổ". Hai chỉ mục duy nhất riêng "một bản ghi Đang hiệu lực mỗi sổ" cho Vụ việc và cho Vụ án; ràng buộc loại hồ sơ khớp khoá ngoại; khoá yêu cầu duy nhất |
| Bị can của bản ghi (`StayEntryAccused`) | bản ghi; họ tên; năm sinh; QĐ khởi tố bị can (số, ngày); QĐ TĐC bị can (số, ngày); đối tượng của Vụ án (tuỳ chọn); thứ tự | Bảng mới |
| Rà soát (`StayEntryReview`) | bản ghi; ngày rà soát; kỳ (Tháng / 6 tháng / Năm); kết luận (danh mục); nội dung; đính chính cho dòng nào; người ghi; lúc ghi | Bảng mới, chỉ thêm |
| Thay đổi (`StayEntryChange`) | bản ghi; loại; ô; giá trị cũ; giá trị mới; lý do; người; lúc | Bảng mới, chỉ thêm; nguồn của tab Lịch sử |
| Lượt nhập (`StayImportBatch`) | loại (Excel / Dữ liệu cũ); người; lúc; tên tệp; mã băm tệp; sổ; sheet; số thêm / cập nhật / bỏ qua; hoàn tác lúc | Bảng mới; lượt nạp dữ liệu cũ dùng chung bảng này |
| Dòng của lượt nhập (`StayImportBatchRow`) | lượt; bản ghi; việc đã làm (thêm / cập nhật / bỏ qua) | Bảng mới; một bản ghi thuộc nhiều lượt; phục vụ lọc theo lượt và hoàn tác |
| Bản xem trước nhập (`StayImportPreview`) | người tạo; nội dung đã đọc; hết hạn lúc (30 phút); đã dùng lúc | Bảng mới; nhận-dùng nguyên tử một lần, sống qua khởi động lại |
| Bộ đếm mã (`StayCodeCounter`) | sổ; năm; số đã cấp | Bảng mới; khoá duy nhất (sổ, năm) |
| Dấu đã gửi chuông (`StayAlertSent`) | bản ghi; thế hệ mức; người nhận; số thứ tự nhắc lại; lúc | Bảng mới; khoá duy nhất chống gửi trùng; ghi cùng giao dịch với thông báo |
| Vụ việc (`Incident`) | thêm: phân loại tội phạm, ngày xảy ra (nếu chưa có trường tương đương) | Cột mới, cho phép trống |
| Điều luật (`Crime`) | thêm: mức mặc định (trống được) | Cột mới |
| Danh mục (`Directory`) | hai loại mới: Tình trạng hồ sơ (Kiểm diện, Chưa kiểm diện, Mất); Kết quả giải quyết của sổ (Vụ việc: Khởi tố vụ án, Không khởi tố, Đang xác minh, Chuyển nội bộ PC02; Vụ án: Kết luận điều tra, Đình chỉ, Đang xác minh, Chuyển nội bộ PC02); thêm loại Kết luận rà soát (Tiếp tục TĐC, Đề xuất phục hồi, Đề xuất đình chỉ, Khác) | Nạp sẵn, quản trị sửa được |
| Cài đặt (`SystemSetting`) | số năm thời hiệu ×4; ngưỡng cảnh báo ×3; kỳ rà soát; số ngày nhắc lại; thời hạn huỷ phục hồi | Khoá mới, có mặc định. Hạn sau phục hồi không ở đây (quy tắc hạn `THOI_HAN_PHUC_HOI`) |

### 7.2 Vòng đời bản ghi sổ
| Từ | Thao tác | Đến |
| --- | --- | --- |
| (mới) | Nhập tay, Excel, chuyển từ hồ sơ, nạp dữ liệu cũ | Đang hiệu lực |
| Đang hiệu lực | Phục hồi (L5) | Đã phục hồi (kết thúc) |
| Đang hiệu lực (Sổ TĐC) | Ghi nhận hết thời hiệu, Vụ việc (L6) | Hết thời hiệu (kết thúc) |
| Đang hiệu lực (Sổ TĐC, Vụ án đã nhận quản trị) | `REVIEW_EXPIRY` được thực thi (L6) | Đang hiệu lực, thêm nhãn "Đã xác nhận hết thời hiệu" |
| Đang hiệu lực (Sổ TĐC) | `DISCONTINUE_EXPIRED` (sau `REVIEW_EXPIRY`) hoặc `DISCONTINUE_SUSPENDED` được thực thi; ghi nhận hết thời hiệu của Vụ án chưa nhận quản trị hoặc bản ghi Vụ án chưa gắn (L6, L2) | Chuyển đình chỉ (kết thúc; sinh bản ghi Sổ ĐC) |
| Đang hiệu lực | Gộp vào bản ghi khác (L8) | Đã gộp (kết thúc) |
| Đang hiệu lực | Đóng do đối soát: lệch với hồ sơ gốc hoặc gắn sai hồ sơ (ADMIN) | Đóng do đối soát (kết thúc) |
| Đã phục hồi, Hết thời hiệu (Vụ việc hoặc chưa gắn) | Huỷ trong 7 ngày | Đang hiệu lực |
| Đã gộp | Bỏ gộp (bản ghi đích chưa đổi kể từ lúc gộp) | Đang hiệu lực |
| mọi trạng thái đã kết thúc | Lưu trữ ⇄ Khôi phục lưu trữ | cờ lưu trữ, không đổi trạng thái |
| Đang hiệu lực, chưa gắn hồ sơ | Xoá | (không còn) |

Hồ sơ gốc: Vụ việc `… → Tạm đình chỉ → (Phục hồi nguồn tin) → trạng thái trước`; `Tạm đình chỉ → TĐC hết thời hiệu / TĐC hết thời hiệu không khởi tố`. Vụ án `Đang điều tra → Tạm đình chỉ → Đang điều tra (giai đoạn phục hồi)`; `Tạm đình chỉ → Đình chỉ` (`DISCONTINUE_EXPIRED`, hoặc `DISCONTINUE_SUSPENDED` mới); `Đình chỉ → Đang điều tra (giai đoạn phục hồi)` (`RESTORE_DISCONTINUED` mới).

### 7.3 Bộ dữ liệu mẫu cho kiểm thử
| Nhóm | Số lượng | Đặc điểm |
| --- | --- | --- |
| Sổ TĐC Vụ việc | 420 | 300 nhập Excel, 80 từ Vụ việc, 40 nhập tay; QĐ từ năm 1999 tới 2026; đủ 4 phân loại và 15 dòng thiếu phân loại; 25 dòng thiếu ngày xảy ra |
| Sổ TĐC Vụ án | 180 | 0–6 bị can mỗi bản ghi; 10 bản ghi không có bị can |
| Sổ ĐC | 60 | 20 sinh từ TĐC hết thời hiệu (có liên kết) |
| Theo trạng thái | mỗi trạng thái ≥ 15 | Đang hiệu lực, Đã phục hồi, Hết thời hiệu, Chuyển đình chỉ, Đã gộp, Đã lưu trữ |
| Theo mức cảnh báo | mỗi mức ≥ 10 | Không màu, Xanh, Vàng, Đỏ, Đã hết; 5 bản ghi nằm đúng ranh giới |
| Rà soát | 0–8 dòng mỗi bản ghi; 12 bản ghi quá kỳ | |
| Tên và chữ | Nội dung dài 1.500 ký tự có dấu; họ tên bị can 60 ký tự; tên tổ dài; số QĐ dạng "1949A/QĐ-ĐTTH" | |
| Tổ và người | 4 tổ, 8 tài khoản: 2 cán bộ, 2 tổ trưởng, 1 lãnh đạo, 1 quản trị, 1 người không có quyền, 1 người hai tổ | |
| Hồ sơ gốc | 100 Vụ việc và 40 Vụ án ở đủ trạng thái, gồm 6 Vụ án hạn chế | |
| Tệp Excel | tệp mẫu gốc của chủ dự án; tệp 300 dòng sạch; tệp 300 dòng có 4 lỗi + 6 trùng; tệp 2.000 dòng; tệp sai tiêu đề; tệp có macro | |
| Trống | một sổ không có bản ghi nào (tổ mới) | |

## 8. Màn hình

Mọi màn theo `docs/quality-rules.md` (không quy tắc nào bị loại trừ) và theo khuôn Đơn thư (`docs/audit/shell-parity-matrix.md`).

| Mã | Màn hình | Mục đích | Trường / vùng chính | Rỗng và lỗi | Tới từ | Xong thì | Thấy gì sau thao tác chính |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S-01 | Danh sách Sổ TĐC | Theo dõi mọi lần TĐC | Thẻ loại, thẻ thống kê, ô tìm, bộ lọc, bảng, thanh hàng loạt, Xuất, Nhập từ Excel, Thêm từ Vụ việc/Vụ án, Lịch sử nhập | AC-09 | Menu; chuông; dải trên hồ sơ gốc | Mở S-02; hộp thoại | Dòng mới/sửa tô sáng; thẻ đếm đổi ngay |
| S-02 | Form bản ghi Sổ TĐC | Thêm, sửa, xem | 5 tab (AC-12); thanh nút; dải liên kết hồ sơ gốc | Không tìm thấy / không có quyền: thông báo riêng, nút về danh sách | S-01; chuông; liên kết từ hồ sơ | Lưu → S-01; Hủy → nơi đến | Thông báo "Đã lưu bản ghi TDC-…" |
| S-03 | Danh sách Sổ ĐC | Theo dõi Vụ án đình chỉ | Như S-01, không có thẻ loại | AC-09 | Menu; liên kết từ bản ghi TĐC | Mở S-04 | Như S-01 |
| S-04 | Form bản ghi Sổ ĐC | Thêm, sửa, xem | Như S-02, có liên kết "Sinh từ bản ghi TDC-…" | Như S-02 | S-03 | Như S-02 | Như S-02 |
| S-05 | Hộp thoại Nhập từ Excel | Nhập sổ cũ | Tải tệp mẫu; chọn tệp, sheet; bảng xem trước; lựa chọn dòng trùng; Xác nhận | Tệp sai: lý do bằng lời; hết hạn: mời tải lại | S-01, S-03 | Danh sách lọc theo lượt nhập | "Đã thêm A, cập nhật B, bỏ qua C" |
| S-06 | Hộp thoại Phục hồi | Phục hồi hồ sơ | Câu "sẽ trở về trạng thái …"; số, ngày QĐ; căn cứ; kết quả; lựa chọn tạo/gắn hồ sơ khi chưa gắn | Lỗi cạnh ô; 409: mời tải lại | S-01, S-02, S-03, S-04 | Ở lại bản ghi (nay chỉ đọc) | "Đã phục hồi", liên kết mở hồ sơ gốc |
| S-07 | Hộp thoại Ghi nhận hết thời hiệu | Chốt hết thời hiệu | Số, ngày QĐ; kết quả (Vụ việc: hai lựa chọn); lý do khi chưa tính được thời hiệu; Vụ án đã nhận quản trị: mở hành động `REVIEW_EXPIRY` | Lỗi cạnh ô | S-01, S-02 | Ở lại bản ghi | Trạng thái bản ghi mới; Vụ án: liên kết sang bản ghi Sổ ĐC |
| S-08 | Hộp thoại Ghi nhận rà soát | Rà soát một hoặc nhiều | Ngày; kết luận; nội dung; danh sách dòng được/không được | Lỗi cạnh ô; dòng không hợp lệ kèm lý do | S-01 (hàng loạt), S-02 | Ở lại | "Đã ghi nhận rà soát N bản ghi" |
| S-09 | Hộp thoại Gắn hồ sơ gốc / Gộp | Nối bản ghi với hồ sơ | Ô gõ-để-tìm hồ sơ; bảng so hai bản ghi khi gộp; Bỏ gộp nêu ô đã đổi khi bị từ chối | Không có hồ sơ hợp lệ: nói rõ điều kiện | S-02, S-04, S-06 | Ở lại bản ghi | Dải liên kết hồ sơ gốc hiện ra |
| S-10 | Hộp thoại Tạm đình chỉ Vụ việc | TĐC từ Vụ việc (thay hộp thoại đổi trạng thái hiện có cho đích TĐC) | Ô của L1 | Lỗi cạnh ô; 409 | Danh sách và form Vụ việc; S-01 | Ở lại nơi mở | Thông báo kèm mã sổ |
| S-11 | Lịch sử nhập | Xem các lượt nhập | Bảng lượt; bấm ra danh sách | "Chưa có lượt nhập nào" | S-01, S-03 | S-01 lọc theo lượt | |
| S-12 | Cài đặt Sổ TĐC/ĐC (khối trong Cài đặt hệ thống) | Số năm thời hiệu, ngưỡng, kỳ | AC-55 | Lỗi cạnh ô | Menu Cài đặt | Ở lại | "Đã lưu"; ngưỡng và số năm mới có hiệu lực ngay |
| M-01 | Danh sách, form Vụ việc (sửa) | Nút TĐC mở S-10; ô Phân loại tội phạm; dải liên kết sổ; bộ lọc phân loại; ô TĐC/phục hồi/thời hiệu do sổ ghi thành chỉ đọc; phân công ĐTV không đổi trạng thái TĐC | | | | | |
| M-02 | Form Vụ án, bảng hành động pháp lý (sửa) | Nhóm ô của sổ trong hành động TĐC/ĐC; hành động phục hồi từ Đình chỉ và đình chỉ khi đang TĐC (nút vô hiệu kèm lý do khi phiên bản quy tắc chưa phát hành); dải liên kết sổ; tab TĐC cũ chỉ đọc | | | | | |
| M-03 | Menu (sửa) | Nhóm mới dưới Vụ án | | | | | |
| M-04 | Phân quyền (sửa) | Hai tài nguyên, ba mẫu | | | | | |
| M-05 | Chuông thông báo, tuỳ chọn thông báo (sửa) | Loại thông báo mới, mở đúng bản ghi; không có trong danh sách tắt được | | | | | |
| M-06 | Danh mục (sửa) | Ba loại danh mục mới; mức mặc định ở điều luật | | | | | |
| M-07 | Báo cáo TĐC (sửa) | Nhóm theo lý do đúng | | | | | |
| M-08 | Cài đặt giao diện (sửa) | Khoá bấm dòng cho hai sổ | | | | | |

S-03 dùng thẻ thống kê riêng: Đang hiệu lực · Còn thời hiệu · Đã hết thời hiệu · Chưa gắn hồ sơ gốc · Đã phục hồi · Đã lưu trữ.

Tổng: 12 màn/hộp thoại mới, 8 màn sửa.

## 9. Yêu cầu phi chức năng
| Mã | Yêu cầu | Số đo |
| --- | --- | --- |
| NF-01 | Hiệu năng danh sách | 5.000 bản ghi: danh sách và thẻ thống kê p95 ≤ 1 giây |
| NF-02 | Hiệu năng nhập | 2.000 dòng: xem trước ≤ 20 giây, xác nhận ≤ 30 giây; giới hạn 5.000 dòng, 5 MB |
| NF-03 | Bộ tính cảnh báo | 5.000 bản ghi ≤ 60 giây; không gửi trùng khi chạy song song |
| NF-04 | Giao diện | Dùng được ở 1366 × 768; 300 dòng không treo; tên dài không vỡ |
| NF-05 | Vận hành | Migration chỉ thêm; lùi bằng gỡ bảng chỉ khi sổ chưa có bản ghi nhập tay/Excel/rà soát, sau khi đã dùng thì lùi = tắt công tắc (dữ liệu giữ nguyên) và xuất Excel đầy đủ trước khi gỡ; công tắc tắt khi deploy; nạp dữ liệu cũ chạy thử trước; phát hành phiên bản quy tắc chứa `RESTORE_DISCONTINUED` và `DISCONTINUE_SUSPENDED` (soạn → duyệt hai người → phát hành) là một bước triển khai, trước đó hai hành động chưa dùng được |
| NF-06 | Bảo mật | Mọi route kiểm đăng nhập, công tắc, quyền, phạm vi; tệp Excel qua bộ lọc tệp độc hại sẵn có; nhật ký không chứa nội dung vụ việc; giới hạn tần suất nhập 10 lần/phút |

## 10. Kiến trúc

Bám kiến trúc hiện có: một module backend, một thư mục tính năng frontend, các điểm nối nhỏ ở module cũ.

| Phần | Nội dung |
| --- | --- |
| Module mới (backend) | `backend/src/stay-register/`: `StayRegisterService` (cửa duy nhất mở/đóng bản ghi, BR-03), dịch vụ đọc (danh sách, thống kê, xuất), dịch vụ lệnh (nhập tay, sửa, lưu trữ, xoá, gắn, gộp, rà soát, sửa thời hiệu), nhập Excel (xem trước/xác nhận theo khuôn `teams/team-ward-charges.import.ts` + `xlsx-imports/hostile-xlsx-guard.ts`), hàm thuần (thời hiệu, mức cảnh báo, khoá trùng, đọc ô "số ↵ ngày"), bộ đếm mã riêng, bộ phát chuông (thông báo và dấu đã gửi trong một giao dịch, phát sau commit), CLI nạp và đối soát dữ liệu cũ, `feature.manifest.ts` |
| Module mới (frontend) | `frontend/src/features/stay-register/` (menu, routes, bộ lọc, thao tác dòng), `frontend/src/pages/stay-register/` (hai danh sách, form, hộp thoại), `locales/stayRegister.vi.ts` |
| Module sửa | `incidents` (đổi trạng thái TĐC/phục hồi/hết thời hiệu gọi `StayRegisterService`; trường phân loại; phân công ĐTV đơn và hàng loạt không đổi trạng thái TĐC; `PUT` bỏ qua cột do sổ ghi), `cases` + `cases/governance` (thực thi hành động TĐC/ĐC/phục hồi/`REVIEW_EXPIRY` gọi `StayRegisterService`; hai hành động mới `RESTORE_DISCONTINUED`, `DISCONTINUE_SUSPENDED` và phiên bản quy tắc chứa chúng; đường sửa thẳng của Vụ án chưa nhận quản trị; `POST /cases` từ chối trạng thái TĐC/ĐC), `notification-preferences` (chuông của sổ không tắt được), `reports/monthly-package` (chỉ ghim số liệu), `reports/tdac` (sửa nhóm lý do), `scheduler` (L6), `common/utils` phạm vi (hai loại bản ghi mới), `authz` (tài nguyên, mẫu), `directory`/`crimes` (danh mục, mức mặc định), `settings`, `notifications` (loại mới), `teams` (gộp tổ chuyển bản ghi), gỡ bốn thành phần mồ côi (L7) |
| Mô hình dữ liệu | 9 bảng mới (mục 7.1), 2–3 cột mới trên `incidents`, 1 cột trên `crimes`, enum mới, giá trị mới cho enum thông báo. Migration chỉ thêm. Lùi: gỡ bảng và cột mới chỉ khi sổ chưa có bản ghi nhập tay/Excel/rà soát (các cột TĐC cũ vẫn được ghi theo BR-21 nên dữ liệu chuyển từ hồ sơ không mất); sau khi đã dùng thì lùi = tắt công tắc, xuất Excel đầy đủ trước khi gỡ (NF-05) |
| API | Mới: `/stay-register/*`. Giữ tương thích: `PATCH /incidents/:id/status` nhận thêm ô tuỳ chọn; hành động pháp lý nhận thêm nhóm ô tuỳ chọn. Không route cũ nào bị bỏ; `POST /cases` từ chối trạng thái TĐC/ĐC, `PUT /incidents/:id` bỏ qua cột do sổ ghi (BR-40) |

### Quyết định khó đảo ngược
| # | Quyết định | Phương án chọn | Phương án loại | Lý do |
| --- | --- | --- | --- | --- |
| K-01 | Mô hình sổ | Một bảng bản ghi sổ cho cả hai sổ và hai loại hồ sơ, tách bằng cột; hai tài nguyên quyền | Hai hoặc bốn bảng riêng | Một bộ lọc, một bộ nhập, một bộ cảnh báo; TĐC → ĐC nối trong cùng bảng |
| K-02 | Nguồn sự thật | Sổ là nơi ghi; các cột TĐC cũ trên hồ sơ gốc được sổ ghi lại trong cùng giao dịch (BR-21) | Bỏ cột cũ, báo cáo đọc sổ | Báo cáo TĐC và Phụ lục giữ nguyên; lùi được |
| K-03 | Vụ án đã nhận quản trị | Sổ mở/đóng trong bước thực thi hành động pháp lý | Sổ tự đổi trạng thái Vụ án, bỏ qua duyệt | Giữ luật hai người và sổ quyết định hiện có |
| K-04 | Phục hồi về trạng thái trước (Vụ việc) | Ghi hai dòng lịch sử (mốc Phục hồi, rồi trạng thái trước sau 1 mili giây) trong một giao dịch; bảng chuyển trạng thái thêm đường riêng chỉ dịch vụ sổ dùng | Giữ "Phục hồi nguồn tin" là trạng thái dừng | Chủ dự án chốt B3; lịch sử vẫn đủ mốc pháp lý |
| K-05 | Phạm vi dữ liệu | Thêm hai loại bản ghi vào bộ máy quyền theo tổ | Lọc riêng trong module | Một bộ máy quyền; Tra cứu quyền giải thích được |
| K-06 | Đình chỉ Vụ án đang TĐC ngoài lý do thời hiệu | Thêm hành động pháp lý `DISCONTINUE_SUSPENDED` (Tạm đình chỉ → Đình chỉ), phát hành qua phiên bản quy tắc | Dùng lại hành động đình chỉ của giai đoạn điều tra; cho sổ tự đổi trạng thái | Danh mục hành động không có đường TĐC → ĐC ngoài thời hiệu; mã hành động đã nằm trong quyết định thì không đổi tên được |
| K-07 | Cấp mã bản ghi | Bộ đếm riêng của sổ theo (sổ, năm QĐ), tăng trong giao dịch tạo bản ghi | Bộ cấp số của văn bản | Bộ cấp số của văn bản tính kỳ theo ngày cấp, không theo năm QĐ; mã đã cấp không đổi được |
| K-08 | Huỷ phục hồi, huỷ ghi nhận | Gỡ đúng các dòng lịch sử trạng thái do lần đó sinh ra; dấu vết nằm ở lịch sử bản ghi sổ và nhật ký kiểm toán | Thêm dòng lịch sử đảo chiều | Dòng đảo chiều làm báo cáo đếm thêm một lần TĐC |
| K-09 | Chống gửi chuông trùng | Một bảng dấu đã gửi, khoá = bản ghi + thế hệ mức + người nhận (+ số thứ tự nhắc lại), ghi cùng giao dịch với thông báo | Hộp chờ riêng và bộ gửi riêng | Ít thành phần hơn; phân biệt được Đỏ → Vàng → Đỏ |

## 11. Ví dụ
| Mã | Khi | Thì hệ thống phải | AC |
| --- | --- | --- | --- |
| V-01 | Cán bộ TĐC Vụ việc đang xác minh, nhập đủ QĐ và căn cứ | Vụ việc sang TĐC; Sổ TĐC có một dòng ghi "Trạng thái trước: Đang xác minh" | AC-22 |
| V-02 | Phục hồi dòng đó với QĐ phục hồi | Vụ việc về Đang xác minh, hạn mới = ngày QĐ + 30 ngày (quy tắc hạn); dòng sổ "Đã phục hồi" | AC-32, AC-34 |
| V-03 | Vụ việc ấy bị TĐC lần hai | Dòng mới "Lần thứ 2"; dòng cũ nguyên vẹn | AC-31 |
| V-04 | Nhập phân loại Nghiêm trọng, ngày xảy ra 08/03/2018 | Ngày hết thời hiệu 08/03/2028 hiện ngay | AC-15, AC-44 |
| V-05 | Thiếu ngày xảy ra, có ngày tiếp nhận | Tính từ ngày tiếp nhận, nhãn "Tạm tính" | AC-45 |
| V-06 | Còn đúng 3 tháng tới ngày hết thời hiệu | Dòng tô đỏ; cán bộ quản lý và tổ trưởng mỗi người một chuông, không lặp | AC-49, AC-50 |
| V-07 | Tệp Excel có ô "47 ↵ 11/01/2000" | Xem trước tách số 47 và ngày 11/01/2000 | AC-57 |
| V-08 | Một dòng Excel trùng số, ngày QĐ, đơn vị với dòng đã có | Xem trước báo trùng; không ghi tới khi chọn Bỏ qua hoặc Cập nhật | AC-61 |
| V-09 | Tên tổ trong tệp không khớp tổ nào | Dòng đó lỗi; không dòng nào của tệp được ghi | AC-59, AC-60 |
| V-10 | Phục hồi dòng nhập Excel chưa có hồ sơ gốc | Bắt chọn tạo hồ sơ mới (dữ liệu điền sẵn) hoặc gắn hồ sơ có sẵn | AC-39 |
| V-11 | Cán bộ tổ A mở Sổ | Không thấy dòng của tổ B ở danh sách, thẻ đếm, tìm kiếm, xuất | AC-75 |
| V-12 | Vụ án TĐC hết thời hiệu, `REVIEW_EXPIRY` rồi `DISCONTINUE_EXPIRED` được thực thi | Sau bước một dòng TĐC còn hiệu lực kèm nhãn "Đã xác nhận hết thời hiệu"; sau bước hai Vụ án sang Đình chỉ, dòng TĐC đóng "Chuyển đình chỉ", Sổ ĐC có dòng mới nối với nó | AC-43 |
| V-13 | Xoá dòng đã gắn hồ sơ | Từ chối, mời Lưu trữ | AC-71 |
| V-14 | Sửa tay ngày hết thời hiệu | Bắt buộc lý do; lịch sử ghi cũ, mới, người sửa | AC-47 |
| V-15 | Hành động TĐC Vụ án mới được trình, chưa duyệt | Sổ chưa có dòng; Vụ án chưa đổi trạng thái | AC-27 |
| V-16 | Sheet Vụ án có 3 dòng cùng vụ, khác bị can | Một bản ghi với 3 bị can | AC-66 |
| V-17 | Vụ án đang TĐC, hành động `DISCONTINUE_SUSPENDED` được thực thi | Vụ án sang Đình chỉ; dòng TĐC đóng "Chuyển đình chỉ"; Sổ ĐC có dòng mới | AC-92, AC-112 |
| V-18 | Phân công ĐTV mới cho Vụ việc đang TĐC | Chỉ ĐTV đổi; Vụ việc vẫn TĐC; dòng sổ vẫn hiệu lực | AC-R12 |
| V-19 | Phục hồi với QĐ ngày 05/12/2026 | Hạn giải quyết 04/01/2027 | AC-34 |

## 12. Bảng giả định
| Mã | Giả định | Lý do | Ảnh hưởng nếu sai | Trạng thái |
| --- | --- | --- | --- | --- |
| G-01 | Cột "Ngày tiếp nhận nguồn tin/ Ngày xảy ra" trong Excel được nhập vào **Ngày xảy ra**; Ngày tiếp nhận để trống | Tệp gộp hai ý vào một cột; chủ dự án chốt thời hiệu tính từ ngày xảy ra | cao | cần duyệt |
| G-02 | Hạn giải quyết Vụ việc sau phục hồi = ngày QĐ phục hồi + 30 ngày, lấy từ quy tắc hạn có phiên bản `THOI_HAN_PHUC_HOI` sẵn có; sổ không có ô cài đặt riêng | BLTTHS Đ.149; chưa đối chiếu bản hợp nhất 2025 | cao | cần duyệt |
| G-03 | Bản ghi gắn Vụ án chỉ hiện với người đọc được Vụ án đó (ngoài quyền của sổ) | Không để sổ làm lộ Vụ án hạn chế | cao | cần duyệt |
| G-04 | Vụ án đã nhận quản trị: TĐC/ĐC/phục hồi từ sổ vẫn phải qua trình → duyệt → thực thi | Mọi Vụ án trên production đã nhận quản trị; giữ luật hai người | cao | cần duyệt |
| G-05 | Thêm hành động pháp lý "Phục hồi từ Đình chỉ" (`RESTORE_DISCONTINUED`) | Yêu cầu 2 đòi phục hồi từ ĐC; danh mục hành động hiện chưa có | cao | cần duyệt |
| G-06 | **Khác với D4 đã chốt:** cán bộ quản lý trong tệp Excel không khớp tài khoản nào thì không báo lỗi mà lưu tên dạng chữ, cờ "Chưa gán cán bộ"; tên tổ không khớp vẫn là lỗi | Sổ giấy cũ có cán bộ đã nghỉ, không có tài khoản; chặn cả tệp thì không nhập được sổ cũ | cao | cần duyệt |
| G-07 | Đơn vị lưu giữ bắt buộc với nhập tay và Excel; bản ghi nạp từ hồ sơ không có tổ thì chỉ người có phạm vi Toàn bộ thấy | Phạm vi theo tổ cần tổ | vừa | cần duyệt |
| G-08 | Ngưỡng 12/6/3 tháng, nhắc lại "đã hết" mỗi 7 ngày, kỳ rà soát 1 tháng | Vòng hỏi C4, C5; TTLT 01/2020 | vừa | cần duyệt |
| G-09 | Số năm thời hiệu 5/10/15/20 theo sheet Ghi chú; ngoại lệ pháp luật xử lý bằng sửa tay có lý do | Vòng hỏi C3 | vừa | đã chốt |
| G-10 | Mã bản ghi `TDC-<năm>-<5 số>`, `DC-<năm>-<5 số>` theo năm QĐ | Chưa ai nêu; cần mã để gõ lại khi xoá | thấp | cần duyệt |
| G-11 | Mẫu Excel Sổ ĐC = sheet Vụ án TĐC, đổi "QĐ TĐC" thành "QĐ đình chỉ", bỏ cột QĐ TĐC bị can | Chưa có tệp mẫu ĐC | vừa | cần duyệt |
| G-12 | Mức mặc định theo điều luật ban đầu để trống cho mọi điều luật; quản trị điền dần | Một điều luật có nhiều khoản với mức khác nhau | thấp | cần duyệt |
| G-13 | Nạp dữ liệu cũ tạo 504 + 29 bản ghi; 386 Vụ việc không có số/ngày QĐ sẽ có ô đó trống và cờ "Thiếu QĐ" | Số đo production 11/12 | vừa | cần duyệt |
| G-14 | Quy mô: dưới 5.000 bản ghi trong 3 năm | Vòng hỏi E6 | thấp | đã chốt |
| G-15 | Số điều luật tố tụng không viết cứng trên màn hình; căn cứ là ô chọn danh mục + chữ | TTLT 01/2026 và Luật 99/2025 chưa đối chiếu toàn văn | vừa | cần duyệt |
| G-16 | Vụ việc ở "Phục hồi nguồn tin" do dữ liệu cũ vẫn TĐC lại được như hiện nay | Giữ hành vi H1 | thấp | đã chốt |
| G-17 | Không phục hồi bản ghi đã hết thời hiệu, trừ khi người có quyền sửa thời hiệu kèm lý do | BLTTHS Đ.235 theo hiểu biết sẵn có (chưa đối chiếu toàn văn) | cao | cần duyệt |
| G-18 | Ngày hết thời hiệu D là ngày cuối còn thời hiệu; "Đã hết" từ ngày D + 1 | Cần định nghĩa để chấm mức cảnh báo | vừa | cần duyệt |
| G-19 | Sổ ĐC không có cảnh báo và chuông; chỉ hiện còn hay hết thời hiệu | Sổ ĐC không có việc phải làm khi hết thời hiệu | vừa | cần duyệt |
| G-20 | Huỷ phục hồi, huỷ ghi nhận hết thời hiệu chỉ cho Vụ việc, trong 7 ngày | Cần đường sửa sai; Vụ án đã nhận quản trị sửa bằng hành động mới | vừa | cần duyệt |
| G-21 | Vụ việc chưa tính được thời hiệu vẫn ghi nhận hết thời hiệu được, kèm lý do | Production: 0/504 Vụ việc TĐC có phân loại | vừa | cần duyệt |
| G-22 | Đổi ngưỡng có hiệu lực ngay; đổi số năm thời hiệu thì cập nhật ngay ngày hết thời hiệu của mọi bản ghi tự tính | Một quy tắc cho cả sổ | vừa | cần duyệt |
| G-23 | Đường cũ sang "Phục hồi nguồn tin" được nhận như lệnh phục hồi và đi tiếp về trạng thái trước | Không để đường cũ làm lệch sổ | vừa | cần duyệt |
| G-24 | Tổ trưởng nhận chuông là thành viên được đánh dấu tổ trưởng của tổ lưu giữ | Hệ thống đã có dấu tổ trưởng trên thành viên tổ | thấp | cần duyệt |
| G-25 | Xoá mềm vẫn chỉ cho hồ sơ ở Tiếp nhận; hồ sơ có bản ghi sổ hiệu lực bị từ chối với lời báo dẫn tới bản ghi | Tránh bản ghi mồ côi còn hạn pháp lý | vừa | cần duyệt |
| G-26 | Rà soát ghi kỳ Tháng / 6 tháng / Năm nhưng cờ quá kỳ chỉ tính theo một kỳ cấu hình | TTLT 01/2020 nêu ba kỳ; cảnh báo riêng từng kỳ để sau | thấp | cần duyệt |
| G-27 | Lưu trữ chỉ cho bản ghi đã kết thúc | Bản ghi đang hiệu lực còn hạn pháp lý, không được ẩn | vừa | cần duyệt |
| G-28 | Thêm hành động pháp lý `DISCONTINUE_SUSPENDED` (Tạm đình chỉ → Đình chỉ, căn cứ khác thời hiệu) | Danh mục hành động không có đường đình chỉ Vụ án đang TĐC ngoài lý do thời hiệu | cao | cần duyệt |
| G-29 | Trước khi phiên bản quy tắc chứa `RESTORE_DISCONTINUED` và `DISCONTINUE_SUSPENDED` được phát hành (soạn → duyệt hai người → phát hành), hai hành động chưa dùng được trên production; màn hình nêu rõ lý do | Hành động pháp lý chỉ chạy theo phiên bản quy tắc đã phát hành | cao | cần duyệt |
| G-30 | Phân công ĐTV (đơn, hàng loạt) cho Vụ việc đang TĐC chỉ đổi ĐTV, không đưa Vụ việc ra khỏi TĐC (trước đây đổi sang Đang xác minh) | Ra khỏi TĐC phải có QĐ phục hồi và đi qua sổ | cao | cần duyệt |
| G-31 | Vụ việc do quy trình xử lý giữ hạn: sau phục hồi sổ không ghi hạn giải quyết, quy trình dời hạn bước | Một hồ sơ chỉ có một nơi giữ hạn | vừa | cần duyệt |
| G-32 | Không có thao tác gỡ liên kết hồ sơ khỏi bản ghi; gắn sai thì ADMIN "Đóng do đối soát" rồi chạy đối soát. Bỏ gộp chỉ khi bản ghi đích chưa đổi kể từ lúc gộp | Gỡ liên kết để lại hồ sơ đang TĐC không có bản ghi (trái BR-03); Bỏ gộp muộn xoá việc đã làm sau đó | cao | cần duyệt |
| G-33 | Lùi bằng gỡ bảng chỉ cho phép khi sổ chưa có bản ghi nhập tay/Excel/rà soát; sau khi đã dùng, lùi = tắt công tắc và xuất Excel đầy đủ trước khi gỡ | Dữ liệu nhập tay, Excel, rà soát chỉ nằm ở bảng mới | cao | cần duyệt |
| G-34 | Huỷ phục hồi, huỷ ghi nhận gỡ các dòng lịch sử trạng thái do lần đó sinh ra; báo cáo đếm như chưa từng phục hồi | Dòng đảo chiều làm báo cáo đếm thêm một lần TĐC | vừa | cần duyệt |
| G-35 | Người dùng không tắt được chuông của sổ | Chuông gắn với hạn pháp lý | vừa | cần duyệt |
| G-36 | Bản ghi đã kết thúc giữ giá trị lúc kết thúc; lần TĐC sau không kế thừa thời hiệu sửa tay của lần trước, chỉ hiện gợi ý | Bản ghi lịch sử phải bất biến | vừa | cần duyệt |

## 13. Phần tăng scope
| Mã | Nội dung | Lý do | Nguồn | Số task |
| --- | --- | --- | --- | --- |
| T1 | Rà soát định kỳ (ghi nhận, hàng loạt, cờ quá kỳ) | Thực hành bắt buộc của ngành | research N1 | 4 |
| T2 | Theo dõi tới từng bị can | TTLT 01/2026; cột trong tệp mẫu | research N2 | 3 |
| T3 | Xuất "Theo mẫu sổ" nhập lại được | Đi vòng tròn với Excel đang dùng | hai chiều một quy ước | 2 |
| T4 | Lịch sử nhập + tệp lỗi tải về | Sửa lỗi nhập nhanh, truy vết | QR-05 | 2 |
| T5 | Hành động "Phục hồi từ Đình chỉ" cho Vụ án đã nhận quản trị | Không có thì yêu cầu 2 không làm được trên production | as-is H3 | 3 |
| T6 | Ba mẫu quyền dựng sẵn | Cấp quyền nhanh cho tổ | khuôn hiện có | 1 |
| T7 | Gộp bản ghi khi gắn vào hồ sơ đã có bản ghi nạp | Tránh hai dòng cho một lần TĐC sau khi nạp dữ liệu cũ rồi nhập Excel | A3 + D1 | 3 |
| T8 | Sửa lỗi nhóm lý do của Báo cáo TĐC, bộ nhắc hạn, gỡ thành phần mồ côi | Vòng hỏi E4 cho phép | as-is L5–L7 | 3 |
| T9 | Đường sửa sai: Huỷ phục hồi, Huỷ ghi nhận, Bỏ gộp, Đính chính rà soát, Đóng do đối soát | Tiêu chuẩn "mọi thao tác có chiều ngược" của dự án; review nghiệp vụ | CLAUDE.md | 5 |
| T10 | Thông báo tổng khi nhiều bản ghi đổi mức | Tránh hàng trăm chuông sau lần nhập sổ cũ | review nghiệp vụ | 1 |
| T11 | Hành động pháp lý `DISCONTINUE_SUSPENDED` (đình chỉ Vụ án đang TĐC ngoài lý do thời hiệu) | Không có thì BR-33 không làm được với Vụ án đã nhận quản trị | review kỹ thuật F2 | 2 |
| T12 | Phát hành phiên bản quy tắc chứa hai hành động mới; màn hình nêu lý do khi chưa phát hành | Hành động mới chỉ chạy theo phiên bản quy tắc đã phát hành | review kỹ thuật F3 | 2 |
| T13 | Đóng các đường lọt của "một cửa" (phân công ĐTV, `POST /cases`, `PUT /incidents/:id`, CLI di trú) và cổng danh sách cho phép chỗ ghi trạng thái | Không đóng thì sổ và hồ sơ lệch nhau | review kỹ thuật F4 | 6 |

## 14. Hành vi hiện có
| Giữ nguyên | AC hồi quy |
| --- | --- |
| Số liệu Báo cáo TĐC và Phụ lục 1–6 | AC-R01 |
| Đổi trạng thái Vụ việc ngoài TĐC | AC-R02 |
| API đổi trạng thái Vụ việc với thân cũ | AC-R03 |
| Hành động pháp lý khác của Vụ án | AC-R04 |
| Thẻ đếm TĐC/ĐC ở danh sách Vụ việc, Vụ án | AC-R05 |
| Dừng đồng hồ quy trình khi TĐC | AC-R07 |
| Các luồng chuyển hồ sơ | AC-R09 |
| Nhập Excel phường/xã phụ trách | AC-R10 |
| Phạm vi dữ liệu bốn loại hồ sơ hiện có | AC-R11 |
| Phân công ĐTV cho Vụ việc không ở Tạm đình chỉ | AC-R12 |
| Số liệu gói báo cáo tháng | AC-R01 |
| Xoá mềm chỉ cho hồ sơ ở trạng thái Tiếp nhận | AC-103 |

| Sẽ đổi | Từ | Thành | AC |
| --- | --- | --- | --- |
| Phục hồi Vụ việc | Dừng ở "Phục hồi nguồn tin" | Về trạng thái trước; lịch sử vẫn có mốc Phục hồi | AC-32 |
| TĐC Vụ việc | Chỉ đổi trạng thái | Tạo thêm bản ghi sổ; hộp thoại có thêm ô | AC-22, AC-R03 |
| Hành động TĐC/ĐC Vụ án | Không ghi cột TĐC cũ | Ghi cột cũ và tạo bản ghi sổ | AC-27, AC-30 |
| Tab "Vụ việc TĐC", "Vụ án TĐC" trong form Vụ án; ô TĐC/phục hồi/thời hiệu trong form Vụ việc | Sửa tự do | Ô do sổ ghi thành chỉ đọc | AC-R06 |
| Nhóm theo lý do ở Báo cáo TĐC | Gộp sai `{A,B}` | Mỗi lý do một nhóm | AC-R01 |
| Bộ nhắc hạn | Coi TĐC là đã kết thúc | Coi là đang tạm dừng, không nhắc | AC-R08 |
| Số lần TĐC, kết quả phục hồi của Vụ việc | Không bao giờ ghi | Ghi theo sổ | AC-31, AC-34 |
| Lời từ chối xoá mềm hồ sơ đang TĐC/ĐC | Lời chung "chỉ xoá được ở trạng thái Tiếp nhận" | Thêm liên kết tới bản ghi sổ hiệu lực | AC-103 |
| Phân công ĐTV (đơn, hàng loạt) cho Vụ việc đang TĐC | Đổi trạng thái sang Đang xác minh | Chỉ đổi ĐTV, giữ Tạm đình chỉ | AC-R12 |
| `POST /cases` kèm trạng thái TĐC/ĐC | Nhận | Từ chối | AC-114 |
| `PUT /incidents/:id` gửi cột TĐC/phục hồi/thời hiệu | Ghi | Bỏ qua, không lỗi | AC-115 |
| `PUT /cases/:id` đổi trạng thái Vụ án chưa nhận quản trị | Chỉ đổi trạng thái | Mở/đóng bản ghi sổ | AC-109 |
| Huỷ được phục hồi và ghi nhận hết thời hiệu của Vụ việc | Không có | Trong 7 ngày, gỡ dòng lịch sử đã sinh | AC-102, AC-119 |
| API cũ sang "Phục hồi nguồn tin" | Dừng ở trạng thái đó | Đi tiếp về trạng thái trước | AC-R03, AC-101 |
