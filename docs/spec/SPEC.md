# SPEC — Đơn vị xử lý đơn thư, lịch sử kết quả, quyền quản lý dữ liệu, liên hệ trên hồ sơ phân công

Phần bổ sung trên PC02 Case Management. Hiện trạng: `as-is.md`. Research: `research.md`. Vòng hỏi: `intake.md`.

Từ dùng thống nhất: **17 đơn vị** (Đội 2–6, Cơ sở 1–2, Tổ công tác Số 1–10); **đơn vị tạo** (đơn vị của người nhập đơn); **đơn vị xử lý** (đơn vị chọn ở ô "Đơn vị xử lý"); **đơn vị được giao** (cột tổ đang có, `assignedTeamId`); **kết quả** ("Kết quả xử lý, giải quyết khác"); **lần báo cáo** (một dòng lịch sử kết quả).

## 1. Bối cảnh, mục tiêu, phạm vi

| Mục | Nội dung |
| --- | --- |
| Bối cảnh | Đội 1 nhập đơn thư và chọn đơn vị xử lý, nhưng ô đó chỉ lưu chữ nên đơn vị không thấy đơn. Kết quả xử lý là một ô ghi đè. |
| Mục tiêu | (1) Đơn vị xử lý thấy đúng đơn của mình và chỉ báo cáo kết quả; (2) kết quả có lịch sử; (3) quản trị cấp quyền xem/cập nhật theo đơn vị cho từng người; (4) 68 tài khoản sẵn sàng bàn giao; (5) hồ sơ phân công có người liên hệ |
| Trong phạm vi | Phạm vi xem/sửa Đơn thư; popup và cột kết quả; màn cài đặt quyền; công cụ nạp đơn vị xử lý; công cụ tài khoản + Excel; bốn ô liên hệ trên hồ sơ phân công |
| Ngoài phạm vi | Vụ việc, Vụ án (giữ nguyên, trừ hai màn chung Hồ sơ quá hạn và Lịch ở G-15); thông báo và nhắc báo cáo; ứng dụng di động; phiếu in của hồ sơ phân công; ngày hết hạn của quyền cấp; một đơn nhiều đơn vị phối hợp |

## 2. Vai trò và ma trận phân quyền

| Vai | Là ai |
| --- | --- |
| Đơn vị | Mọi tài khoản thuộc một trong 17 đơn vị, gồm trưởng |
| Đội 1 | Cán bộ Đội 1 và Tổ 1, 2, 3 – Đội 1, không phải ADMIN |
| Người được cấp | Người không phải ADMIN được cấp Xem hoặc Cập nhật một đơn vị |
| Người điều phối | Người không phải ADMIN có cờ điều phối, không thuộc 17 đơn vị |
| Đơn vị khác | Đội 7, 8, 9, tổ gốc "PC02": theo quyền của vai như hiện nay, trong phạm vi BR-03, BR-04 |
| ADMIN | Quản trị viên, kể cả khi thuộc một trong 17 đơn vị |
| Phường/xã | Tài khoản Công an phường/xã (chỉ liên quan mục hồ sơ phân công) |
| PC02 thẩm định | Người có quyền thẩm định hồ sơ phân công |

**Đơn thư**

| Thao tác | Đơn vị, đơn tự tạo | Đơn vị, đơn được giao/xử lý | Đơn vị, đơn khác | Đội 1 (đơn trong phạm vi) | Được cấp Xem | Được cấp Cập nhật | ADMIN |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Xem danh sách, chi tiết, lịch sử kết quả, in, xuất | Có | Có | Không | Có | Có | Có | Có |
| Nhập kết quả | Có | Có | Không | Có | Không | Có | Có |
| Thêm tệp kết quả | Có | Có | Không | Theo quyền Tài liệu | Không | Có | Có |
| Xoá tệp kết quả | Chỉ tệp mình tải | Chỉ tệp mình tải | Không | Theo quyền Tài liệu | Không | Như thành viên đơn vị đó | Có |
| Sửa các ô khác, chuyển thành vụ việc/vụ án, phân công cán bộ | Có | Không | Không | Có | Không | Như thành viên đơn vị đó | Có |
| Xoá đơn | Có | Không | Không | Có | Không | Như thành viên đơn vị đó | Có |
| Sửa, xoá một lần báo cáo đã lưu | Không | Không | Không | Không | Không | Không | Không |
| Tạo đơn | Có | — | — | Có | Không đổi | Không đổi | Có |

Tổ công tác Số 10 không tạo, sửa, xoá đơn nào (BR-20), vẫn nhập kết quả và thêm tệp kết quả. Người điều phối: xem và phân công mọi đơn trừ đơn ở BR-04; sửa trong phạm vi của đơn vị mình.

**Khác**

| Thao tác | ADMIN | Phường/xã (hồ sơ của mình) | PC02 thẩm định | Người khác |
| --- | --- | --- | --- | --- |
| Xem, lưu cài đặt quyền quản lý dữ liệu | Có | Không | Không | Không |
| Nhập liên hệ khi hồ sơ Nháp / Trả về | Có | Có | Theo quyền sửa đang có | Không |
| Bổ sung liên hệ khi hồ sơ Đã duyệt | Có | Có | Có | Không |

## 3. Luồng nghiệp vụ

### L1. Giao đơn cho đơn vị
1. Cán bộ Đội 1 tạo hoặc mở đơn, chọn Hướng xử lý và Đơn vị xử lý, lưu.
2. Dưới ô có câu cho biết hệ quả: "<Đơn vị> sẽ thấy đơn này" hoặc "Không phải đơn vị nội bộ, không đơn vị nào thấy thêm". Máy chủ ghi chữ như hiện nay và nối đơn với đơn vị trùng tên.
3. Mọi tài khoản của đơn vị đó thấy đơn trong danh sách ngay lần tải kế tiếp.
- Lỗi: tên không phải đơn vị nội bộ (ví dụ "PC01…") → đơn không nối đơn vị nào, vẫn lưu được.
- Đổi sang đơn vị khác → đơn vị cũ không còn thấy (trừ đơn vị tạo), đơn vị mới thấy cả lịch sử.

### L2. Đơn vị báo cáo kết quả
1. Người của đơn vị mở danh sách Đơn thư, bấm "Nhập kết quả" (ô rỗng) hoặc bút sửa (ô đã có).
2. Popup hiện: mã đơn, người gửi, ô nhập **trống**, lịch sử các lần báo cáo (mới nhất trước), tệp nhận từ đơn vị xử lý.
3. Nhập nội dung, bấm "Lưu kết quả". Máy chủ thêm một lần báo cáo với giờ máy chủ.
4. Popup vẫn mở: dòng mới ở đầu lịch sử, ô nhập trống lại, có câu "Đã lưu kết quả lúc …". Cột kết quả và cột Thời điểm báo cáo trên danh sách đổi theo mà không tải lại trang.
- Lỗi: ô trống → nút Lưu khoá, máy chủ từ chối. Không còn quyền (đơn vừa chuyển đơn vị khác) → báo rõ, giữ chữ đã gõ. Mất mạng hoặc hết phiên → báo lỗi, giữ chữ; đăng nhập lại thì về danh sách và chữ dở được khôi phục trong phiên trình duyệt đó. Đóng popup khi còn chữ chưa lưu → hỏi lại.

### L3. Mở đơn được giao
1. Người của đơn vị bấm dòng đơn. Form mở ở chế độ chỉ xem, có câu "Đơn được giao cho đơn vị: chỉ nhập được Kết quả xử lý" và nút "Nhập kết quả" mở popup của L2.
- Người chỉ có quyền xem: câu "Bạn chỉ được xem đơn này", không có nút.
- Lỗi: mở bằng đường dẫn đơn ngoài phạm vi → thông báo không có quyền xem.

### L4. Đội 1 sửa kết quả trong form
1. Ô kết quả trong form hiện nội dung lần mới nhất. Sửa rồi lưu form → thêm một lần báo cáo.
- Không đổi ô đó → không thêm dòng. Xoá trắng ô đang có kết quả → bị từ chối, nêu cách làm đúng (nhập dòng đính chính).

### L5. Quản trị cấp quyền quản lý dữ liệu
1. ADMIN mở Quản lý người dùng, bấm "Quyền dữ liệu" ở dòng một người.
2. Hộp thoại hiện đơn vị người đó đang thuộc về (chỉ đọc) và danh sách đơn vị khác, mỗi dòng có Xem và Cập nhật; có ô tìm, "Chọn tất cả" cho từng cột, số đơn vị đang chọn.
3. Bấm Lưu. Máy chủ thay cả bộ trong một giao dịch, ghi nhật ký. Người đó có quyền mới trong vòng 5 giây, không phải đăng nhập lại.
- Lỗi: người khác vừa sửa cùng cài đặt → báo và tải lại, giữ hộp thoại. Người đó là ADMIN → hộp thoại nói rõ "Quản trị viên đã thấy toàn bộ", không có ô chọn.

### L6. Nạp đơn vị xử lý cho đơn cũ (dòng lệnh)
1. Chạy thử: in số đơn theo từng đơn vị, mẫu 20 dòng, danh sách tên không xác định, số đơn từng nhóm người sẽ thấy thêm/mất. Không ghi gì.
2. Chạy thật với số lượng đã đọc ở bước 1 → ghi theo lô, in mã lô.
3. Hoàn tác theo mã lô trả lại đúng giá trị trước, trừ đơn đã được sửa sau đó (in ra danh sách).
- Lỗi: số lượng xác nhận lệch với lúc chạy thật, hoặc còn đơn vị trong 17 đơn vị chưa mang mẫu quyền mới (BR-27) → từ chối, không ghi.

### L7. Cấp tài khoản và Excel (dòng lệnh)
1. Chạy thử: in từng đơn vị, tài khoản dùng lại/đổi tên/tạo mới, cờ điều phối sẽ tắt, mẫu quyền sẽ đổi.
2. Chạy thật: một giao dịch; gán mẫu quyền mới; ghi 1 tệp Excel tổng và 17 tệp riêng vào thư mục ngoài kho mã.
3. Hoàn tác theo mã lô: khoá tài khoản đã tạo, trả lại tên, cờ và mẫu quyền cũ. Mật khẩu cũ không khôi phục được (in cảnh báo). Từ chối khi lô nạp đơn vị xử lý chưa hoàn tác.
- Lỗi: thư mục xuất nằm trong kho mã → từ chối. Ghi tệp hỏng → không đổi gì trong CSDL.

### L8. Liên hệ trên hồ sơ phân công
1. Phường/xã lập hồ sơ, nhập (không bắt buộc) họ tên + SĐT Trưởng/Phó Công an phường và họ tên + SĐT ĐTV được phường phân công.
2. Sau khi hồ sơ Đã duyệt, phường/xã hoặc PC02 bấm "Cập nhật liên hệ", sửa hoặc xoá trắng bốn ô, lưu. Chi tiết hồ sơ hiện "Liên hệ cập nhật bởi <người> lúc <giờ>: <tên ô đã đổi>". Quyết định, phiếu và hạn không đổi.
- Lỗi: SĐT sai dạng → lỗi cạnh ô. Hồ sơ vừa đổi bởi người khác → báo tải lại, giữ chữ đã gõ. Hồ sơ Đã trình → chưa sửa được, nêu lý do.

### Hành trình người dùng
- **J-01 (đơn vị):** `tct7.canbo` nhận mật khẩu, đăng nhập lần đầu, đổi mật khẩu, mở Đơn thư, thấy đơn được giao, mở một đơn để đọc, báo cáo kết quả đợt 1 kèm tệp; gõ dở đợt 2 ở đơn khác rồi đóng và bị hỏi lại; chiều quay lại báo cáo tiếp đơn đầu; tìm đơn đã báo cáo hôm nay.
- **J-02 (Đội 1):** tạo đơn giao Tổ công tác Số 7, hôm sau xem cột Thời điểm báo cáo, mở lịch sử, chuyển đơn sang Tổ công tác Số 8, xuất Excel.
- **J-03 (ADMIN):** cấp cho một cán bộ Xem tất cả đơn vị và Cập nhật Đội 4, kiểm danh sách của người đó, hạ Đội 4 xuống Xem, xem nhật ký.
- **J-04 (phường/xã và PC02):** lập hồ sơ có liên hệ phường, lưu nháp, hôm sau trình; PC02 duyệt; phường bổ sung ĐTV do phường phân công; PC02 mở xem và gọi được.
- **J-05 (trưởng đơn vị):** `doi4.truong` tạo một đơn của Đội 4, sửa lại đủ các ô, báo cáo kết quả, xoá đơn nhập nhầm; không sửa được đơn Đội 1 giao.

## 4. Quy tắc nghiệp vụ

Trừ khi ghi khác, mọi quy tắc **ép ở máy chủ**.

| Mã | Quy tắc |
| --- | --- |
| BR-01 | Đơn vị tạo do máy chủ ghi lúc tạo đơn, từ đơn vị của người nhập: thuộc một đơn vị thì lấy đơn vị đó; thuộc nhiều đơn vị thì lấy tổ gửi kèm nếu người đó thuộc tổ ấy, không thì đơn vị gia nhập sớm nhất. Tổ gốc "PC02" không tính là đơn vị tạo. Không ai sửa được. |
| BR-02 | Khi chữ ở Đơn vị xử lý thực sự đổi (hoặc khi tạo đơn), máy chủ nối đơn với đơn vị PC02 (không gồm phường/xã, không gồm tổ gốc) đang hoạt động trùng tên. So không phân biệt hoa thường, dấu cách, dạng Unicode, đuôi "(TT)" và các biến thể BR-24 (một bộ nhận tên dùng chung). Không trùng → không nối. Lưu đơn mà không đổi ô này thì mọi đơn vị của đơn giữ nguyên. |
| BR-03 | Người không phải ADMIN thấy một đơn khi đơn vị trong phạm vi xem của họ là đơn vị xử lý, đơn vị được giao hoặc đơn vị tạo của đơn, hoặc chính họ nhập đơn. Ngoài ra: người điều phối xem mọi đơn trừ đơn ở BR-04; đơn vị được nêu ở một bước quy trình mở xem được đúng đơn đó (không sửa, không hiện ở danh sách), kể cả đơn ở BR-04. Áp cho danh sách, chi tiết, thẻ thống kê, tìm kiếm, đơn trùng, xuất, in, tệp, bảng điều khiển, sổ theo dõi, màn Hồ sơ quá hạn, màn Lịch, bước quy trình của đơn. Số tổng hợp toàn đơn vị trong báo cáo (không nêu đơn nào) giữ như hiện nay. |
| BR-04 | Đơn không có đơn vị xử lý và không có đơn vị được giao (tổ gốc "PC02" coi như không có): chỉ ADMIN, chính người nhập và đơn vị tạo thấy. Cờ điều phối và mức "Cả tổ" không mở, không phân công được đơn này. |
| BR-05 | Đổi Đơn vị xử lý: đơn vị được giao đổi theo đơn vị mới, hoặc bỏ trống khi đơn vị mới không phải nội bộ. Riêng khi đơn vị được giao chính là đơn vị tạo thì giữ nguyên. |
| BR-06 | Người của 17 đơn vị chỉ sửa, xoá, chuyển đổi, phân công trên đơn do đơn vị mình tạo hoặc chính mình nhập. Đơn khác trong phạm vi xem: chỉ nhập kết quả và thêm tệp kết quả. Xoá hàng loạt có lẫn đơn không được xoá → từ chối cả lô, liệt kê các đơn đó. |
| BR-07 | Nhập kết quả được khi người đó sửa được đơn, hoặc có quyền "Nhập kết quả xử lý" với đơn đó. |
| BR-08 | Lần báo cáo chỉ thêm. Không có đường sửa, xoá ở bất kỳ vai nào; cơ sở dữ liệu cũng chặn. Sai thì thêm lần mới. (Ngoại lệ có chủ đích của tiêu chuẩn "tạo thì phải sửa và xoá".) |
| BR-09 | Nội dung bắt buộc, cắt khoảng trắng hai đầu, tối đa 5.000 ký tự. Giờ lấy từ máy chủ. Lưu kèm người nhập và đơn vị của họ lúc nhập. Giới hạn không áp cho "Dữ liệu cũ": giữ nguyên, không cắt. |
| BR-10 | Trong cùng giao dịch, đơn mang nội dung và giờ của lần báo cáo mới nhất. Hai người lưu cùng lúc: cả hai dòng được giữ theo thứ tự máy chủ nhận. Trước khi thêm, nếu kết quả trên đơn khác lần mới nhất (bản mã cũ vừa ghi) thì bù dòng đó trước. |
| BR-11 | Mọi đường ghi kết quả khác (tạo đơn, sửa form, công cụ cập nhật từ hệ cũ) cũng tạo lần báo cáo khi nội dung khác nội dung hiện có. Công cụ cập nhật từ hệ cũ không thay kết quả của đơn đã có báo cáo trên hệ mới. Xoá trắng kết quả đang có ở form → từ chối; ô trống trong nguồn nhập → bỏ qua, giữ kết quả cũ. Chép sang đơn mới không mang kết quả theo. |
| BR-12 | Kết quả có trước ngày triển khai thành lần báo cáo đầu, nguồn "Dữ liệu cũ", không có giờ và không có người nhập. |
| BR-13 | Tệp trong popup thuộc loại "Tệp nhận từ đơn vị xử lý". Người chỉ có quyền nhập kết quả chỉ thêm loại này và chỉ xoá tệp chính mình tải; việc này đi theo quyền nhập kết quả, không cần quyền Tài liệu và không mở kho tệp của hồ sơ khác. Người sửa được đơn: theo quyền Tài liệu đang có. Tên tệp tiếng Việt giữ đúng dấu. |
| BR-14 | Thời điểm báo cáo = giờ của lần mới nhất, giờ Việt Nam, dạng `dd/MM/yyyy HH:mm`. Dữ liệu cũ hiện "—". |
| BR-15 | Quyền cấp một đơn vị cho một người bằng đúng quyền của thành viên thường của đơn vị đó đối với Đơn thư, Vụ việc, Vụ án: Xem = phần xem; Cập nhật = phần xem và phần sửa. Cập nhật luôn gồm Xem. Đơn vị chưa cấu hình quyền: dùng quyền của vai người nhận, trên hồ sơ của đúng đơn vị đó. Đơn vị có mức "Cả tổ" (Đội 1): gồm tổ con, không gồm hồ sơ chưa có tổ. |
| BR-16 | Chỉ người có quyền ghi Người dùng (hiện chỉ ADMIN) xem và lưu cài đặt này. Không cấp cho ADMIN, không cấp đơn vị người đó đang thuộc về, đơn vị phường/xã, tổ gốc hoặc đơn vị ngừng hoạt động. API cấp từng dòng đang có áp cùng kiểm tra. |
| BR-17 | Lưu cài đặt thay cả bộ trong một giao dịch; so phiên bản đã đọc, lệch → từ chối. "Chọn tất cả" chỉ gồm đơn vị đang liệt kê. |
| BR-18 | Mỗi đơn vị trong 17 đơn vị có đúng 4 tài khoản chuẩn: `<mã>.truong` (cờ trưởng), `<mã>.canbo`, `<mã>.canbo2`, `<mã>.canbo3`; họ tên "Tổng hợp <đơn vị> (Trưởng)", "(1)", "(2)", "(3)". Đội 2–6 viết "Đội N", không đuôi "(TT)". |
| BR-19 | Mật khẩu ngẫu nhiên, đủ chính sách, buộc đổi ở lần đăng nhập đầu. Tài khoản đã từng đăng nhập giữ mật khẩu, tệp ghi "Giữ mật khẩu đang dùng". Tài khoản đã được cấp ở một lô chưa hoàn tác cũng giữ, tệp ghi "Đã cấp ở lô <mã>"; tệp của lô trước không bị ghi đè. Mật khẩu chỉ nằm trong tệp Excel ngoài kho mã; không vào nhật ký, màn hình lệnh hay CSDL dạng đọc được. |
| BR-20 | Tài khoản thuộc 17 đơn vị không có cờ điều phối. Khoá riêng quản trị đã đặt cho một đơn vị (Tổ công tác Số 10 không thêm, sửa, xoá đơn) được giữ nguyên; đơn vị đó vẫn nhập kết quả được. |
| BR-21 | Bốn ô liên hệ của hồ sơ phân công không bắt buộc; họ tên tối đa 200 ký tự. SĐT chấp nhận 8–15 chữ số, có thể có "+" ở đầu và dấu cách, chấm, gạch. |
| BR-22 | Người sửa: mọi tài khoản của phường/xã đang sửa được hồ sơ, PC02 thẩm định, ADMIN; không mở lại cho bàn nhập chung. Liên hệ sửa được khi Nháp, Trả về (trong form) và Đã duyệt (bằng "Cập nhật liên hệ", kể cả đã hoàn thành). Không đổi quyết định, phiếu, hạn, số lần trình. |
| BR-23 | Nhật ký kiểm toán ghi: nhập kết quả, đổi đơn vị xử lý, lưu quyền dữ liệu, cập nhật liên hệ, mỗi lô nạp đơn vị, mỗi lô tài khoản. Nhật ký, kể cả nhật ký sửa form Đơn thư, không chứa nội dung kết quả, SĐT liên hệ hay mật khẩu; chỉ ghi "đã đổi". |
| BR-24 | Công cụ nạp đơn vị nhận các biến thể: tiền tố "BCH", "số/Số/SỐ", đuôi "(TT)", "Cơ sở N - PC02 …", "PC02 Cơ sở N (…)". Chuỗi nhắc từ hai đơn vị trở lên hoặc không khớp trọn mẫu → không nối, đưa vào danh sách. |
| BR-25 | BR-04, BR-06, BR-07, BR-15 có hiệu lực khi hệ thống ở chế độ áp dụng quyền theo tổ (production đang ở chế độ này). |
| BR-26 | Gộp hoặc chuyển đơn vị thì đơn vị xử lý, đơn vị tạo của đơn chuyển theo như đơn vị được giao; lần báo cáo giữ nguyên đơn vị lúc nhập. |
| BR-27 | Công cụ tài khoản gán mẫu "Đơn vị xử lý: chỉ nhập kết quả" cho cả 17 đơn vị; mẫu được chép từ mẫu mà 17 đơn vị đang dùng tại thời điểm chạy (gồm mọi chỉnh sửa của quản trị), chỉ thay phần Đơn thư. Mẫu đã có mà nội dung lệch → dừng, báo, không gán. Thứ tự trên production: sao lưu → deploy → đối soát lịch sử kết quả và đơn vị tạo → tài khoản (L7) → nạp đơn vị (L6). Lùi: hoàn tác L6 → hoàn tác L7 → dọn mức quyền mới khỏi mọi mẫu → lùi mã. |

## 5. Chức năng và tiêu chí chấp nhận

**Phạm vi đơn thư**

| Mã | Tiêu chí | Dẫn |
| --- | --- | --- |
| AC-01 | Lưu đơn với Đơn vị xử lý "Tổ công tác Số 7" → cả 4 tài khoản của tổ thấy đơn ở lần tải danh sách kế tiếp và mở được chi tiết | L1, BR-02, BR-03 |
| AC-02 | Tên khác hoa thường, thừa dấu cách, có hoặc không "(TT)" vẫn nối đúng đơn vị; tên ngoài → đơn lưu được, không đơn vị nào thấy thêm; câu hệ quả dưới ô đúng cả hai trường hợp | L1, BR-02 |
| AC-03 | Đơn vị không thấy đơn của đơn vị khác ở danh sách, tìm kiếm, thẻ thống kê, xuất Excel, đơn trùng, bảng điều khiển, sổ theo dõi, Hồ sơ quá hạn, Lịch; in, tải tệp, mở bằng đường dẫn hay gọi máy chủ trực tiếp bị 403 kèm lời giải thích | L3, BR-03 |
| AC-04 | Đơn do một tài khoản của đơn vị tạo thì 3 tài khoản còn lại thấy và sửa được | BR-01, BR-03, BR-06 |
| AC-05 | Đơn không có đơn vị xử lý và đơn vị được giao: chỉ ADMIN, người nhập, đơn vị tạo thấy; người điều phối và cán bộ Đội 1 không thấy khi đơn không do họ nhập và đơn vị tạo không nằm trong phạm vi xem của họ; người điều phối phân công đơn này → 403 | BR-04 |
| AC-06 | Đổi đơn vị xử lý từ Tổ 7 sang Tổ 8 → Tổ 7 mất quyền xem, Tổ 8 thấy đơn và toàn bộ lịch sử; Tổ 7 vẫn thấy nếu là đơn vị tạo. Đổi sang đơn vị ngoài → cả hai không thấy | L1, BR-05 |
| AC-07 | Với đơn được giao, đơn vị gọi sửa ô khác, xoá, xoá hàng loạt, chuyển thành vụ việc/vụ án, phân công cán bộ → máy chủ từ chối 403, dữ liệu không đổi; xoá hàng loạt lẫn đơn bị cấm → 0 đơn bị xoá, có danh sách đơn bị cấm | BR-06 |
| AC-08 | Với đơn tự tạo, đơn vị (trừ Tổ công tác Số 10) sửa được mọi ô, chuyển đổi và xoá được | BR-06 |
| AC-09 | Danh sách và form chỉ hiện nút việc người đó làm được trên từng đơn; đơn được giao mở ở chế độ chỉ xem với câu giải thích và nút "Nhập kết quả" | L3, BR-06 |
| AC-10 | Người nhập không gửi hay giả được đơn vị tạo; gửi kèm giá trị lạ thì bị bỏ qua | BR-01 |
| AC-11 | Gộp Tổ A vào Tổ B, hoặc chuyển hồ sơ từ A sang B bằng công cụ, rồi hoàn tác: đơn có A là đơn vị xử lý hoặc đơn vị tạo chuyển sang B, người của B thấy; lần báo cáo cũ vẫn ghi Tổ A; hoàn tác trả lại cả ba đơn vị | BR-26 |

**Lịch sử kết quả**

| Mã | Tiêu chí | Dẫn |
| --- | --- | --- |
| AC-12 | Lưu hai lần khác giờ → lịch sử có 2 dòng, mới nhất trước, mỗi dòng có ngày giờ, nội dung, người nhập và đơn vị | L2, BR-08, BR-09 |
| AC-13 | Sau khi lưu, cột kết quả và cột Thời điểm báo cáo của dòng đó đổi ngay; popup còn mở, ô nhập trống, có câu xác nhận kèm giờ | L2, BR-10 |
| AC-14 | Ô trống hoặc chỉ khoảng trắng: nút khoá, máy chủ trả 400; 5.001 ký tự bị từ chối, 5.000 được nhận, ở cả popup và form | L2, BR-09 |
| AC-15 | Không có nút hay đường gọi nào sửa, xoá được một lần báo cáo, kể cả ADMIN; UPDATE và DELETE bằng tài khoản CSDL của ứng dụng bị CSDL từ chối | BR-08 |
| AC-16 | Hai người lưu cùng lúc: đủ 2 dòng, cột hiện dòng có số thứ tự lớn hơn; bấm Lưu hai lần liền chỉ tạo 1 dòng | BR-10 |
| AC-17 | Sửa kết quả trong form → thêm 1 dòng; lưu form không đổi ô đó → 0 dòng; tạo đơn có sẵn kết quả → 1 dòng | L4, BR-11 |
| AC-18 | Xoá trắng ô kết quả trong form rồi lưu → bị từ chối với lời hướng dẫn, các ô khác giữ chữ đã gõ | L4, BR-11 |
| AC-19 | Đơn cũ có kết quả: lịch sử có 1 dòng "Dữ liệu cũ, không rõ thời điểm"; số dòng này bằng số đơn có kết quả lúc triển khai | BR-12 |
| AC-20 | Mất quyền, mất mạng hoặc hết phiên khi lưu: báo lỗi, chữ còn nguyên (hết phiên: còn sau khi đăng nhập lại); đóng popup khi còn chữ → hỏi lại | L2 |
| AC-21 | Người chỉ nhập kết quả thêm được tệp loại kết quả, không thêm được loại khác, xoá được tệp mình tải, không xoá được tệp người khác; tệp "Biên bản làm việc.pdf" hiện và tải về đúng tên | BR-13 |
| AC-22 | Người chỉ được xem: thấy chữ và lịch sử, không có nút nhập; gọi máy chủ → 403 | BR-07 |
| AC-23 | Lịch sử tải 20 dòng mỗi trang, trang đầu ≤ 1 giây với đơn có 200 lần báo cáo | L2 |

**Cột Thời điểm báo cáo**

| Mã | Tiêu chí | Dẫn |
| --- | --- | --- |
| AC-24 | Cột đứng ngay sau cột kết quả, mặc định hiện, cả với người đã tuỳ chỉnh cột trước đó; dạng `31/12/2026 08:05` | BR-14 |
| AC-25 | Sắp xếp hai chiều; đơn chưa có thời điểm luôn ở cuối | BR-14 |
| AC-26 | Tìm theo khoảng ngày của thời điểm báo cáo ra đúng đơn theo ngày Việt Nam, kể cả báo cáo lúc 00:30 và 23:59 | BR-14 |
| AC-27 | Xuất Excel danh sách có cột này ngay sau cột kết quả, giá trị trùng màn hình | BR-14 |

**Quyền quản lý dữ liệu**

| Mã | Tiêu chí | Dẫn |
| --- | --- | --- |
| AC-28 | Cấp Xem Đội 4 → người đó thấy đơn của Đội 4 trong 5 giây, không có nút nhập kết quả hay sửa trên các đơn đó | L5, BR-15 |
| AC-29 | Cấp Cập nhật Đội 4 → nhập được kết quả đơn giao Đội 4; sửa đủ ô được đơn do Đội 4 tạo; không sửa ô khác của đơn giao Đội 4 | BR-15 |
| AC-30 | Quyền cấp áp cả cho Vụ việc, Vụ án của đơn vị đó, đúng bằng thành viên thường | BR-15 |
| AC-31 | Danh sách không có đơn vị người đó thuộc về, phường/xã, tổ gốc, đơn vị ngừng hoạt động; có Đội 1, 7, 8, 9; gửi thẳng mã bị cấm → 400 ở cả API mới và API từng dòng | BR-16 |
| AC-32 | "Chọn tất cả" từng cột; tích Cập nhật tự tích Xem, bỏ Xem tự bỏ Cập nhật; có ô tìm không dấu và số đang chọn | L5, BR-15 |
| AC-33 | Lưu thay cả bộ; bỏ hết → người đó về đúng phạm vi ban đầu trong 5 giây | BR-17 |
| AC-34 | Hai quản trị cùng sửa: người lưu sau bị báo xung đột và thấy giá trị mới | BR-17 |
| AC-35 | Người không có quyền ghi Người dùng: không thấy nút, gọi máy chủ → 403; mở cho một ADMIN thì chỉ có câu giải thích | BR-16 |

**Nạp dữ liệu và tài khoản**

| Mã | Tiêu chí | Dẫn |
| --- | --- | --- |
| AC-36 | Chạy thử không đổi dòng nào và in số đơn từng đơn vị, mẫu, danh sách tên không xác định, ảnh hưởng theo nhóm người | L6 |
| AC-37 | Biến thể ở BR-24 nối đúng; tên mơ hồ không nối; chạy lại lần hai đổi 0 dòng | BR-24 |
| AC-38 | Hoàn tác theo lô trả lại đúng giá trị cũ, bỏ qua và liệt kê đơn đã đổi sau đó | L6 |
| AC-39 | Ngay sau migration, đơn vị tạo của đơn cũ được điền khi người nhập thuộc đúng một đơn vị khác tổ gốc | BR-01 |
| AC-40 | Mỗi đơn vị có đúng 4 tài khoản chuẩn đúng tên, 1 cờ trưởng; chạy lại không tạo thêm và không đổi mật khẩu | BR-18 |
| AC-41 | Đăng nhập bằng từng dòng Excel có mật khẩu đều được (trừ dòng "Giữ mật khẩu" và "Đã cấp ở lô") và bị buộc đổi mật khẩu | BR-19 |
| AC-42 | 1 tệp tổng (68 dòng) và 17 tệp riêng (4 dòng, chỉ đơn vị đó); cột: Đơn vị, Họ tên, Tên đăng nhập, Mật khẩu ban đầu, Địa chỉ truy cập, Ghi chú; thư mục trong kho mã bị từ chối | L7, BR-19 |
| AC-43 | Mật khẩu không xuất hiện trong màn hình lệnh, nhật ký, CSDL dạng đọc được | BR-19, BR-23 |
| AC-44 | Mọi tài khoản của 17 đơn vị không còn cờ điều phối; khoá riêng của Tổ công tác Số 10 còn nguyên và tổ vẫn nhập được kết quả | BR-20 |
| AC-45 | Hoàn tác lô tài khoản: tài khoản tạo mới bị khoá; tên, cờ điều phối, mẫu quyền trở lại như trước | L7 |

**Hồ sơ phân công**

| Mã | Tiêu chí | Dẫn |
| --- | --- | --- |
| AC-46 | Form có khối "Liên hệ của phường/xã": Trưởng/Phó Công an phường (họ tên, SĐT), ĐTV được phường phân công (họ tên, SĐT); bỏ trống vẫn lưu nháp và trình được | L8, BR-21 |
| AC-47 | SĐT "0903.123.456", "028 3838 1234", "+84903123456" được nhận; "abc", 7 chữ số, 16 chữ số bị từ chối, lỗi cạnh ô | BR-21 |
| AC-48 | Hồ sơ Đã duyệt: phường/xã chủ hồ sơ và PC02 thẩm định cập nhật được bốn ô; quyết định, phiếu, hạn, trạng thái không đổi; người khác → 403; chi tiết hiện người sửa, giờ, tên ô đã đổi | L8, BR-22 |
| AC-49 | Hồ sơ Đã trình: nút khoá kèm lý do; máy chủ từ chối | BR-22 |
| AC-50 | Bốn ô hiện ở chi tiết và lịch sử thay đổi của lần trình, có trong Excel danh sách; SĐT bấm gọi được | L8 |
| AC-51 | Hai người cùng cập nhật liên hệ: người sau bị báo xung đột, chữ đã gõ còn nguyên | L8 |

**Nhật ký và phi chức năng**

| Mã | Tiêu chí | Dẫn |
| --- | --- | --- |
| AC-52 | Mỗi thao tác ở BR-23 có đúng một dòng nhật ký của thao tác đó (sửa kết quả trong form: một dòng sửa đơn và một dòng thêm kết quả) với người làm, đối tượng, thời điểm; không chứa nội dung kết quả, SĐT, mật khẩu | BR-23 |
| AC-53 | Trên bộ 51.000 đơn, 10 người cùng lúc: danh sách của tài khoản đơn vị p95 ≤ 1,5 giây; thẻ thống kê p95 ≤ 2 giây; lưu kết quả p95 ≤ 500 ms | NF-01 |
| AC-54 | Migration chạy trên bản sao 51.000 đơn ≤ 3 phút; lùi được cả khi đã chạy hai công cụ: sau khi lùi, bản mã cũ khởi động và phục vụ bình thường ở chế độ áp dụng quyền | NF-03, NF-04 |

**Bổ sung sau review nghiệp vụ**

| Mã | Tiêu chí | Dẫn |
| --- | --- | --- |
| AC-55 | Mở đơn cũ ghi "BCH Đội 4", sửa ô khác rồi lưu → Đội 4 vẫn thấy đơn, ba đơn vị của đơn không đổi | BR-02 |
| AC-56 | Đơn cũ được giao Tổ 7 chưa có đơn vị xử lý, nay chọn Tổ 8 → Tổ 7 không thấy, Tổ 8 thấy | BR-05 |
| AC-57 | Công cụ nạp đơn vị từ chối chạy khi còn đơn vị chưa mang mẫu mới; công cụ tài khoản từ chối hoàn tác khi lô nạp đơn vị chưa hoàn tác | BR-27 |
| AC-58 | Sau công cụ tài khoản, cả 17 đơn vị mang mẫu mới; quyền ngoài Đơn thư của từng tài khoản không đổi | BR-27 |
| AC-59 | Nhập kết quả cho đơn đã xoá → "Đơn thư không tồn tại"; đơn đã chuyển thành vụ việc/vụ án → nhập được | L2 |
| AC-60 | Form đang mở, đơn vị báo cáo, rồi lưu form → báo xung đột, kết quả mới còn nguyên | BR-10 |
| AC-61 | Đơn vị ngừng hoạt động → quyền đã cấp trên đơn vị đó hết hiệu lực trong 5 giây | BR-16 |
| AC-62 | Tài khoản chuẩn đang bị khoá → công cụ liệt kê, không mở khoá; `.canbo2` đã thuộc người khác → dừng, không đổi gì | BR-18 |
| AC-63 | Công cụ cập nhật từ hệ cũ: ô kết quả trống hoặc đơn đã báo cáo trên hệ mới → kết quả giữ nguyên; nội dung khác ở đơn chưa báo cáo → thêm 1 lần báo cáo; chép sang đơn mới → ô kết quả trống | BR-11 |
| AC-64 | Bản mã cũ ghi kết quả hoặc tạo đơn trong lúc deploy → không mất kết quả nào, kể cả khi bản mới ghi tiếp trước khi đối soát; sau đối soát số đơn có kết quả khác lần mới nhất = 0 và đơn mới tạo có đơn vị tạo | BR-12, BR-27 |
| AC-65 | Không lưu được mẫu quyền có phạm vi sửa không nằm trong phạm vi xem (ví dụ xem "Đúng tổ", sửa "Đơn do đơn vị tạo") | BR-06 |

**Hồi quy**

| Mã | Tiêu chí |
| --- | --- |
| AC-R01 | Cán bộ Đội 1 và Tổ 1, 2, 3 – Đội 1 có quyền trên Đơn thư đúng như mẫu quyền đang gán cho họ: mẫu cho thêm, sửa thì vẫn thêm, sửa đủ ô |
| AC-R02 | ADMIN thấy và sửa mọi đơn |
| AC-R03 | Người của 17 đơn vị vẫn thấy và sửa Vụ việc, Vụ án của đơn vị như trước |
| AC-R04 | Các cột, thẻ tìm, sắp xếp, xuất đang có của danh sách Đơn thư cho cùng kết quả với ADMIN |
| AC-R05 | Popup kết quả của Vụ việc hoạt động như trước (một ô, ghi đè) |
| AC-R06 | Hồ sơ phân công không nhập liên hệ: lưu nháp, trình, duyệt, in phiếu như trước; nội dung phiếu không đổi |
| AC-R07 | Phiếu in của Đơn thư vẫn lấy chữ ở Đơn vị xử lý và kết quả mới nhất |
| AC-R08 | API cấp quyền dữ liệu từng dòng đang có (`/admin/data-grants`) vẫn chạy |
| AC-R09 | Đơn vị được nêu ở một bước quy trình vẫn mở xem được đơn đó, không sửa được |
| AC-R10 | Tải lên, xem, xoá tệp của Đơn thư với người sửa được đơn như trước |

**Bảng phủ**

| Nguồn | AC |
| --- | --- |
| BR-01 → 06 | 04, 10, 39 · 01, 02, 55 · 03, 05, R09 · 05 · 06, 56 · 07, 08, 65 |
| BR-07 → 14 | 22, 29 · 12, 15 · 12, 14 · 13, 16, 60 · 17, 18, 63 · 19 · 21 · 24–27 |
| BR-15 → 20 | 28–30 · 31, 35, 61 · 32–34 · 40, 62 · 41–43 · 44 |
| BR-21 → 27 | 46, 47 · 48, 49 · 52 · 37 · 03, 05, 07 (chạy ở chế độ áp dụng) · 11 · 57, 58, 64 |
| L1 bước 1–3, lỗi, đổi đơn vị | 01 · 02 · 06 |
| L2 bước 1–4, lỗi | 09, 12, 13 · 14, 20 |
| L3, lỗi · L4, lỗi | 09 · 03 · 17 · 18 |
| L5 bước 1–3, lỗi | 31, 32, 33 · 34, 35 |
| L6 · L7 (cả lỗi) | 36, 37, 38 · 40–45 |
| L8 bước 1–2, lỗi | 46, 48 · 47, 49, 51 |
| Ma trận Đơn thư: xem | 01, 03, 04, 05, 28, R01, R02 |
| Ma trận Đơn thư: kết quả, tệp | 12, 21, 22, 29, R10 |
| Ma trận Đơn thư: sửa, xoá, chuyển, tạo | 07, 08, 29, 44, R01, R02 |
| Ma trận Đơn thư: sửa lần báo cáo | 15 |
| Ma trận Khác | 35, 46, 48, 49 |
| NF-01 → 05 | 53 · 03, 07, 43 · 54 · 36, 38, 45, 57 · 28, 33 |
| J-01 → J-05 | 01, 09, 12, 20, 21, 26, 41 · 06, 13, 24, 27 · 28–33, 52 · 46, 48, 50 · 04, 07, 08, 12 |
| Ví dụ 1–14 (mục 11) | 01, 09, 07, 03, 12, 14, 16, 06, 31, 28, 33, 48, 05, 02 |

## 6. Trường hợp biên và ngoại lệ

| Trường hợp | Xử lý | AC |
| --- | --- | --- |
| Người nhập thuộc hai đơn vị | BR-01 | 10 |
| Đơn vị xử lý trùng đơn vị tạo | Coi là đơn tự tạo: sửa đủ ô | 08 |
| Đơn đã xoá mềm | Không nhập kết quả được, báo đơn không tồn tại | 59 |
| Đơn đã chuyển thành vụ việc/vụ án | Vẫn nhập kết quả được | 59 |
| Form đang mở khi đơn vị báo cáo | Lưu form báo xung đột như hiện nay, không đè kết quả mới | 60 |
| Báo cáo sát nửa đêm, qua năm | Giờ máy chủ, hiển thị và lọc theo ngày Việt Nam | 26 |
| Nội dung nhiều dòng, 5.000 ký tự | Giữ xuống dòng; danh sách rút gọn như cột tóm tắt, popup hiện đủ | 12, 14 |
| Người được cấp quyền sau đó vào chính đơn vị đó | Đơn vị không còn hiện trong cài đặt; quyền thành viên áp dụng | 31 |
| Đơn vị ngừng hoạt động sau khi đã cấp | Quyền cấp không còn hiệu lực | 61 |
| Tài khoản chuẩn bị khoá trước đó | Công cụ liệt kê, không tự mở khoá | 62 |
| Tên đăng nhập `.canbo2` đã có người khác dùng | Dừng, không đổi gì, nêu tên trùng | 62 |

## 7. Dữ liệu

| Thực thể | Thay đổi |
| --- | --- |
| Đơn thư (`petitions`) | Thêm `processingTeamId` (đơn vị xử lý), `createdTeamId` (đơn vị tạo), `ketQuaBaoCaoLuc` (giờ lần mới nhất). `donViGiaiQuyet`, `ketQuaXuLyKhac` giữ nguyên |
| Lần báo cáo (`petition_result_entries`) — mới | đơn, số thứ tự trong đơn, nội dung, giờ báo cáo (trống = dữ liệu cũ), nguồn (POPUP, FORM, CREATE, IMPORT, LEGACY), người nhập, đơn vị lúc nhập, khoá chống bấm đúp |
| Quyền cấp (`data_access_grants`) | Giữ bảng; mỗi cặp người – đơn vị tối đa một dòng mức cao nhất khi lưu từ màn mới |
| Mẫu quyền | Mức phạm vi mới "Đơn do đơn vị tạo"; quyền mới "Nhập kết quả xử lý"; mẫu mới "Đơn vị xử lý: chỉ nhập kết quả" |
| Lô công cụ (`unit_tool_batches`) — mới | loại, người chạy, giờ, giá trị trước/sau từng dòng (không mật khẩu), trạng thái đã hoàn tác |
| Hồ sơ phân công (`ward_assignments`) | Thêm người và giờ cập nhật liên hệ gần nhất, tên ô đã đổi; `wardChiefName`, `wardChiefPhone`, `wardOfficerName`, `wardOfficerPhone` |

Lần báo cáo không có vòng đời: tạo xong là cuối. Trạng thái đơn thư và hồ sơ phân công không đổi.

**Bộ dữ liệu mẫu:** 40 đơn vị như production; 68 tài khoản chuẩn + 2 cán bộ Đội 1, 1 người có cờ điều phối, 1 ADMIN, 1 phường, 1 thẩm định; 600 đơn chức năng (đủ 7 trạng thái, 3 hướng xử lý, có đơn ngoài, đơn không đơn vị, đơn 0/1/3/25 lần báo cáo, đơn dữ liệu cũ, người gửi tên 60 ký tự, kết quả 5.000 ký tự có xuống dòng); một đơn vị danh sách rỗng (Cơ sở 2); 60 hồ sơ phân công đủ 4 trạng thái. Đo hiệu năng và công cụ nạp chạy trên bản sao cục bộ 51.000 đơn.

## 8. Màn hình

| Màn | Mục đích, trường | Rỗng / lỗi | Tới từ → đi đâu, thấy gì sau thao tác |
| --- | --- | --- | --- |
| S-01 Danh sách Đơn thư (sửa) | Thêm cột Thời điểm báo cáo; nút theo quyền từng dòng | Đơn vị chưa có đơn: "Chưa có đơn thư nào được giao cho đơn vị của bạn"; lọc không ra: câu khác; lỗi tải: câu khác, có Thử lại | Menu Đơn thư → S-02 hoặc S-03 |
| S-02 Popup Kết quả xử lý (sửa) | Tiêu đề "Kết quả xử lý, đơn <mã>, <người gửi>"; ô nhập (đếm ký tự, dấu bắt buộc), câu "Đã lưu thì không sửa, không xoá được" cạnh nút Lưu; Lịch sử báo cáo; Tệp | "Chưa có lần báo cáo nào"; lỗi tải lịch sử có Thử lại, vẫn nhập được | S-01, S-03 → ở lại popup, dòng mới ở đầu |
| S-03 Form Đơn thư (sửa) | Chế độ chỉ xem cho đơn được giao, câu giải thích, nút "Nhập kết quả", dòng "Báo cáo gần nhất: …" và liên kết lịch sử cạnh ô kết quả | Không có quyền: trang giải thích, nút về danh sách | S-01 → S-01, giữ bộ lọc |
| S-04 Hộp thoại Quyền quản lý dữ liệu (mới) | Đơn vị đang thuộc về; bảng Đơn vị / Xem / Cập nhật; ô tìm; chọn tất cả | Tìm không ra; ADMIN: câu giải thích | Quản lý người dùng → đóng, thông báo "Đã lưu quyền dữ liệu của <tên>: xem n, cập nhật m đơn vị" |
| S-05 Form Hồ sơ phân công (sửa) | Khối "Liên hệ của phường/xã" (4 ô) | Lỗi cạnh ô | Như hiện nay |
| S-06 Hộp thoại Cập nhật liên hệ (mới) | 4 ô, điền sẵn | Xung đột: báo và nút tải lại | Chi tiết hồ sơ đã duyệt → chi tiết với giá trị mới |

Theo `docs/quality-rules.md`. Không áp QR-16 (số việc chờ ở màn đầu) cho đơn mới giao: chủ dự án để thông báo ngoài phạm vi; huy hiệu menu Đơn thư vẫn đếm theo phạm vi mới. Ngoại lệ QR-04: lưu kết quả không hỏi xác nhận vì là việc làm nhiều lần mỗi ngày; câu cảnh báo đặt sẵn cạnh nút.

## 9. Yêu cầu phi chức năng

| Mã | Yêu cầu |
| --- | --- |
| NF-01 | Danh sách p95 ≤ 1,5 giây, thẻ thống kê ≤ 2 giây, lưu kết quả ≤ 500 ms trên 51.000 đơn, 10 người cùng lúc |
| NF-02 | Mọi giới hạn ở mục 2 ép ở máy chủ; mật khẩu không vào kho mã (kho PUBLIC), nhật ký hay màn hình lệnh |
| NF-03 | Migration chỉ thêm; ≤ 3 phút trên 51.000 đơn; có kịch bản lùi |
| NF-04 | Production: sao lưu trước, chạy thử trước khi ghi, mọi lô hoàn tác được |
| NF-05 | Đổi quyền có hiệu lực trong 5 giây, không phải đăng nhập lại |

## 10. Kiến trúc

| Module | Việc |
| --- | --- |
| `backend/src/petitions` | Nối đơn vị xử lý, ghi đơn vị tạo; dịch vụ kết quả là cửa ghi duy nhất của `ketQuaXuLyKhac`; cờ quyền từng dòng; cột mới ở danh sách, tìm, xuất |
| `backend/src/authz`, `backend/src/common/utils` | Mức phạm vi mới, quyền mới, mẫu mới; ba cột đơn vị trong điều kiện phạm vi Đơn thư; quyền cấp tính như thành viên |
| `backend/src/admin` | Đọc và lưu cả bộ quyền dữ liệu của một người |
| `backend/src/authz/cli`, `backend/src/petitions/cli` | Hai công cụ dòng lệnh |
| `backend/src/ward-assignments` | Bốn cột, lệnh cập nhật liên hệ |
| `backend/src/documents`, `backend/src/teams`, `backend/src/reports` | Luật tệp kết quả; gộp/chuyển đơn vị kèm hai cột mới; lọc phạm vi màn Hồ sơ quá hạn |
| `backend/src/legacy-migration` | Ghi kết quả qua cửa chung |
| `frontend/src` | S-01 đến S-06 |

**API:** thêm `GET/POST /petitions/:id/results`, `GET/PUT /admin/users/:id/data-access`, `PATCH /ward-assignments/:id/contacts`. Route cũ giữ nguyên. **Rollback:** cột và bảng mới không cản bản cũ, nhưng giá trị mức quyền mới thì có (bản cũ gặp giá trị lạ sẽ từ chối mọi yêu cầu), nên phải theo đúng thứ tự lùi ở BR-27. Kết quả mới nhất vẫn nằm ở cột cũ.

| Quyết định khó đảo ngược | Phương án loại | Lý do chọn |
| --- | --- | --- |
| K-01. Cột đơn vị xử lý riêng, tách đơn vị tạo | Ghi đè `assignedTeamId` | Ghi đè làm đơn vị tạo mất quyền và không phân biệt được "tự tạo" với "được giao" |
| K-02. Giữ chữ `donViGiaiQuyet`, nối đơn vị ở máy chủ | Đổi ô thành chọn mã tổ | Phiếu in, tìm, xuất và hơn 30.000 đơn cũ dùng chữ; client cũ vẫn chạy |
| K-03. Bảng lịch sử chỉ thêm, chặn ở CSDL | Đọc lịch sử từ nhật ký kiểm toán | Nhật ký có thể bị dọn và không chứa đủ nội dung |
| K-04. Quyền "nhập kết quả" riêng cùng mức "Đơn do đơn vị tạo" trong bộ máy mẫu quyền | Viết cứng luật cho 17 đơn vị | Quản trị đổi được cho đơn vị khác ở màn Phân quyền, không sửa mã |
| K-05. Quyền cấp = quyền thành viên của đơn vị đó | Giữ cách mở rộng quyền sẵn có của người nhận | Cách cũ cho người được cấp sửa mọi ô đơn được giao, trái yêu cầu 4; production có 0 dòng nên đổi an toàn |

## 11. Ví dụ

1. Khi Đội 1 chọn "Tổ công tác Số 7" và lưu thì Tổ 7 thấy đơn ở lần tải kế tiếp.
2. Khi Tổ 7 mở đơn đó thì mọi ô khoá, chỉ có nút Nhập kết quả.
3. Khi Tổ 7 gọi thẳng máy chủ sửa tên người gửi thì bị từ chối.
4. Khi Tổ 7 tìm đơn của Tổ 8 thì không ra; mở bằng đường dẫn thì bị chặn.
5. Khi Tổ 7 nhập lúc 08:00 và 14:00 thì lịch sử có 2 dòng, cột hiện lần 14:00.
6. Khi bấm Lưu với ô trống thì không thêm dòng.
7. Khi hai người lưu cùng lúc thì cả hai dòng được giữ.
8. Khi đơn chuyển từ Tổ 7 sang Tổ 8 thì Tổ 8 thấy cả lần nhập của Tổ 7.
9. Khi mở cài đặt của người thuộc Đội 3 thì danh sách không có Đội 3.
10. Khi người đó được Xem Đội 4 thì thấy đơn Đội 4, không có nút nhập.
11. Khi bỏ Đội 4 thì trong 5 giây người đó không thấy nữa.
12. Khi phường bổ sung SĐT ĐTV sau duyệt thì lưu được, quyết định không đổi.
13. Khi một đơn cũ ghi "Trả đơn" không có đơn vị thì cán bộ Đội 1 không phải ADMIN không thấy, trừ khi họ hoặc đơn vị họ đã nhập.
14. Khi đơn ghi "đội 4 (tt)" thì vẫn nối với Đội 4.

## 12. Giả định

| Mã | Giả định | Lý do | Ảnh hưởng nếu sai | Trạng thái |
| --- | --- | --- | --- | --- |
| G-01 | "Chưa được phân quyền" = đơn không có đơn vị xử lý và không có đơn vị được giao; người có cờ điều phối cũng không thấy | Chủ dự án nói chỉ admin mới thấy | cao | cần duyệt |
| G-02 | Tắt cờ điều phối của `doi4`, `doi5` (đang đọc mọi đơn) | Trái yêu cầu 1c | cao | cần duyệt |
| G-03 | Mở lại quyền thêm, sửa, xoá đơn **tự tạo** cho 16 đơn vị; Tổ công tác Số 10 giữ khoá. Ngày 22/12/2026 một quản trị viên đã tắt quyền thêm, sửa, xoá Đơn thư của cả 17 đơn vị; vòng hỏi nói nhầm là các đơn vị đang sửa được | Chủ dự án chọn "Sửa đủ các ô" cho đơn tự tạo và nói đơn vị thấy "dữ liệu do mình tạo ra" | cao | cần duyệt |
| G-04 | Đơn vị được giao ở dữ liệu cũ (đơn di trú) tính là "được giao": đơn vị chỉ nhập kết quả | Họ không phải người nhập | vừa | cần duyệt |
| G-05 | Đơn vị ghi ở Trả đơn/Lưu đơn và Chuyển đơn cũng nối nếu trùng tên đơn vị nội bộ | Yêu cầu nói theo ô Đơn vị xử lý, không theo hướng | vừa | cần duyệt |
| G-06 | Người của tổ gốc "PC02" chỉ thấy đơn chưa phân đơn vị do chính mình nhập | Tổ gốc không phải đơn vị xử lý | thấp | cần duyệt |
| G-07 | Quyền cấp áp cho Đơn thư, Vụ việc, Vụ án; không cho hai sổ TĐC/ĐC và hồ sơ phân công | "xem/update dữ liệu" như thành viên; hai sổ có quyền riêng | vừa | cần duyệt |
| G-08 | Người được cấp cũng nhận thông báo của đơn vị đó như hiện nay | Bộ chọn người nhận đang làm vậy | thấp | cần duyệt |
| G-09 | "Trưởng/phó phường" nhập một người (họ tên + SĐT) | Yêu cầu nêu một mục | thấp | cần duyệt |
| G-10 | Liên hệ không khoá theo vòng duyệt, sửa sau duyệt không cần PC02 đồng ý | Là thông tin liên lạc, không phải nội dung duyệt | thấp | cần duyệt |
| G-11 | Chép sang đơn mới không mang kết quả của đơn cũ | Đơn mới chưa có báo cáo nào | thấp | cần duyệt |
| G-12 | Nhập kết quả không hỏi xác nhận, chỉ có câu cảnh báo cạnh nút (ngoại lệ QR-04) | Việc làm nhiều lần mỗi ngày | thấp | cần duyệt |
| G-13 | Đơn cũ đang giao Tổ 7, nay chọn đơn vị xử lý khác thì Tổ 7 hết thấy (trừ khi là đơn vị tạo) | Theo câu 11 vòng hỏi | vừa | cần duyệt |
| G-14 | Liên hệ được xoá trắng sau duyệt; vết sửa hiện người, giờ, tên ô, không hiện số cũ | Không bắt buộc; SĐT là dữ liệu cá nhân | thấp | cần duyệt |
| G-15 | Màn Hồ sơ quá hạn và màn Lịch (phần hạn xử lý) lọc cả Đơn thư, Vụ việc, Vụ án theo phạm vi người xem | Hai màn này đang để mọi cán bộ thấy hồ sơ của mọi đơn vị | vừa | cần duyệt |
| G-16 | Xoá cứng đơn thư đã có lần báo cáo (chỉ công cụ di trú làm) bị CSDL chặn | Giữ lịch sử | thấp | cần duyệt |

## 13. Phần tăng scope

| Nội dung | Lý do | Nguồn | Số task |
| --- | --- | --- | --- |
| Người nhập và đơn vị ở mỗi lần báo cáo | Truy vết khi dùng chung tài khoản | ServiceNow | gộp trong task lịch sử |
| Chặn sửa/xoá lịch sử ở cả CSDL | Bảo đảm "không cho chỉnh sửa" | ServiceNow | gộp |
| Tìm và sắp theo thời điểm báo cáo | Đã đồng ý ở câu 17 | — | 1 |
| Lọc phạm vi màn Hồ sơ quá hạn và Lịch | Hai màn đang để lộ mã và tóm tắt đơn của mọi đơn vị, trái yêu cầu 1c | review kỹ thuật | gộp trong Task 4 |
| Hoàn tác cho hai công cụ | Ghi trên production | decision-rules | gộp |

## 14. Hành vi hiện có

**Phải giữ nguyên:** AC-R01 đến AC-R10.

**Sẽ đổi:**

| Hành vi | Từ | Thành |
| --- | --- | --- |
| Đơn vị xem đơn | Theo tổ được giao | Thêm đơn vị xử lý, đơn vị tạo |
| Đơn chưa có tổ | Đội 1, tổ gốc, người điều phối thấy | Chỉ ADMIN, người nhập, đơn vị tạo |
| 17 đơn vị trên đơn được giao | Chỉ xem (quản trị đã tắt quyền sửa 22/12) | Xem và nhập kết quả |
| 17 đơn vị trên đơn tự tạo | Không tạo, sửa, xoá được đơn nào | Tạo, sửa, xoá đơn của đơn vị mình (trừ Tổ 10); xem G-03 |
| Lưu kết quả | Ghi đè, đóng popup | Thêm dòng, popup còn mở |
| Xoá trắng kết quả | Được | Không |
| Quyền cấp theo dòng | Mở rộng quyền sẵn có | Bằng quyền thành viên của đơn vị |
| Màn Hồ sơ quá hạn, màn Lịch (hạn xử lý) | Mọi cán bộ thấy hồ sơ của mọi đơn vị | Chỉ hồ sơ trong phạm vi |
| Người điều phối phân công đơn chưa có đơn vị | Được | Không |
| Số trên bảng điều khiển, huy hiệu Đơn thư | Theo phạm vi cũ | Theo phạm vi mới |
