# Nhật ký quyết định

## Kỹ thuật
| Ngày | Quyết định | Lý do |
| --- | --- | --- |
| 2026-12-11 | Sổ TĐC/ĐC: một bảng bản ghi sổ cho cả hai sổ, hai tài nguyên quyền (SPEC K-01) | Một bộ lọc, nhập, cảnh báo; TĐC → ĐC nối trong cùng bảng |
| 2026-12-11 | Sổ là nơi ghi; cột TĐC cũ trên hồ sơ gốc được ghi lại trong cùng giao dịch (K-02) | Báo cáo TĐC, Phụ lục giữ nguyên cách đọc; lùi được |
| 2026-12-11 | Vụ án đã nhận quản trị: sổ mở/đóng trong bước thực thi hành động pháp lý (K-03) | Giữ luật hai người duyệt |
| 2026-12-11 | Thêm hai loại bản ghi vào bộ máy quyền theo tổ thay vì lọc riêng (K-05) | Một bộ máy quyền, Tra cứu quyền giải thích được |
| 2026-12-11 | Mã bản ghi sổ dùng bộ đếm riêng theo (sổ, năm QĐ), không dùng dịch vụ số văn bản (review F7) | Dịch vụ số văn bản luôn lấy kỳ theo ngày hiện tại |
| 2026-12-11 | Bản xem trước nhập Excel lưu trong CSDL, nhận-dùng nguyên tử một lần (F14) | Sống qua khởi động lại; không phụ thuộc bộ nhớ một tiến trình |
| 2026-12-11 | Mức cảnh báo tính lúc truy vấn; chống gửi trùng bằng "thế hệ mức", bỏ hàng chờ riêng (F15, F16) | Ít thành phần hơn với cùng chức năng ở quy mô 5.000 bản ghi |
| 2026-12-11 | Cổng "một cửa ghi trạng thái" là danh sách cho phép kèm số đếm ghim, làm hai giai đoạn (F4, F17) | Bắt cả đường ra khỏi TĐC và chỗ ghi `status` động |
| 2026-12-11 | Cổng kiểm tra nhanh `npm run check:quick` (tools/check-quick): lint + test liên quan của tệp đổi so với nhãn quy trình gần nhất, chưa có nhãn thì so với merge-base `origin/main` | Chạy nhanh và đạt ngay; nhãn phiên bản cũ quá xa nên không dùng làm mốc |
| 2026-12-11 | Lượt đặc tả Sổ TĐC/ĐC làm trên nhánh riêng `feat/suspension-register` từ `main`, không trên nhánh sao lưu đang dở | Không trộn hai việc không liên quan vào một PR |

## Ảnh hưởng hành vi người dùng thấy
| Ngày | Quyết định | Lý do | Phương án đã loại |
| --- | --- | --- | --- |
| 2026-12-11 | Chủ dự án duyệt toàn bộ bản tóm tắt Sổ TĐC/ĐC (`/sdlc approve all`): 33 giả định G-01..G-36 (trừ G-09, G-14, G-16 đã chốt) thành "đã duyệt"; giữ toàn bộ phần tăng scope T1..T13 | Duyệt tất cả | Không có |
| 2026-12-11 | Phục hồi Vụ việc đưa về trạng thái trước khi TĐC; lịch sử ghi mốc Phục hồi trước 1 ms (K-04, F8) | Chủ dự án chốt B3 | Dừng ở "Phục hồi nguồn tin" |
| 2026-12-11 | Phân công ĐTV cho Vụ việc đang TĐC chỉ đổi ĐTV, không đổi trạng thái (F4a) | Không để một thao tác phụ đưa hồ sơ ra khỏi TĐC mà không có QĐ phục hồi | Giữ hành vi cũ (tự sang Đang xác minh) |
| 2026-12-11 | Thêm hành động pháp lý `RESTORE_DISCONTINUED` và `DISCONTINUE_SUSPENDED`; dùng được sau khi phát hành phiên bản quy tắc mới (F2, F3) | Yêu cầu phục hồi từ ĐC và đình chỉ Vụ án đang TĐC không làm được với danh mục hiện có | Chỉ hỗ trợ Vụ án chưa nhận quản trị |
| 2026-12-11 | Bỏ thao tác "Gỡ hồ sơ gốc"; Bỏ gộp chỉ khi bản ghi đích chưa đổi (F10) | Giữ bất biến hồ sơ TĐC luôn có đúng một bản ghi hiệu lực | Cho gỡ tự do |
| 2026-12-11 | Hạn sau phục hồi lấy từ quy tắc hạn có phiên bản `THOI_HAN_PHUC_HOI` (30 ngày) (F6) | Đã có quy tắc được duyệt; không tạo nguồn thứ hai | Thêm ô cài đặt theo tháng |

## Bổ sung khi thực thi
| Mã AC bổ sung | Mô tả | Kịch bản UAT |
| --- | --- | --- |

## Sổ tạm đình chỉ — quyết định kỹ thuật

- 11/12/2026 — Phục hồi Vụ việc mà trạng thái trước KHÔNG thuộc {Đang xác minh, Đã phân công, Quá hạn, Phục hồi nguồn tin} (không có, hoặc giá trị lạ như Tiếp nhận, Đã giải quyết) được coi là không rõ: hộp thoại bắt người dùng chọn Đang xác minh, hoặc Đã phân công chỉ khi có ĐTV (AC-38). Lý do: đoán một trạng thái kết thúc rồi phục hồi về đó sẽ đóng đúng hồ sơ đang mở lại. Cài ở `incidentRestoreTarget` (`backend/src/stay-register/stay-entry.rules.ts`).
- Nhập Excel của sổ: năm hai chữ số ("dd/mm/yy") được đọc là 20yy, trừ khi 20yy lớn hơn năm hiện tại theo giờ Việt Nam thì đọc là 19yy (mọi ngày trong sổ là ngày đã xảy ra; dữ liệu mẫu từ 1999 đến 2026). Hệ quả: một ngày tương lai gõ hai chữ số bị đọc thành năm cũ và lọt qua kiểm "ngày tương lai"; xem trước nhập phải hiện cảnh báo cho mọi ô ngày chỉ có hai chữ số năm (Task 63). Đặc tả AC-57 chỉ nêu "dd/mm/yyyy". (Task 61, 13/12/2026)

- Ngày xảy ra của Vụ việc: MỘT khái niệm, MỘT cột `incidents.ngayXayRa` (nguồn của thời hiệu BR-08 và của bản ghi sổ). Ô "Ngày tội phạm xảy ra" trên tab Thông tin của form ghi/đọc đúng cột ấy; ô cũ nhãn "Ngày xảy ra" ghi `fromDate` đã bỏ khỏi form (SPEC 7.1: thêm cột "nếu chưa có trường tương đương" — `fromDate` chính là trường ấy, nên giá trị cũ được chép sang). `fromDate` giữ lại như cột kế thừa (dữ liệu di trú, API cũ, `incidentSourceToCase` đọc `ngayXayRa ?? fromDate`); form hiện `ngayXayRa ?? fromDate` cho hồ sơ chưa có ngày riêng và không gửi lại `fromDate`. Migration `20261213110000_incident_offence_date_backfill` chép `fromDate` sang `ngayXayRa` một lần, idempotent (kịch bản lùi của sổ xoá `ngayXayRa` không mất gì vì giá trị chép từ `fromDate`). Phép kiểm "Từ ngày ≤ Đến ngày" chuyển thành "Ngày tội phạm xảy ra ≤ Ngày phát hiện" (`toDate`); ngày xảy ra không sau ngày tiếp nhận nguồn tin và không sau hôm nay (mã `STAY_OCCURRED_AFTER_RECEIPT`, `STAY_OCCURRED_IN_FUTURE`), chỉ xét khi lần lưu THAY ĐỔI một trong các ngày (form gửi mọi ngày ở mọi lần lưu). (Task 28, 13/12/2026)
- 13/12/2026 — Tên tội danh viết tắt của sổ được suy ra ở máy chủ (`crime-abbreviation.ts`), không lưu: bỏ chữ "Tội" đầu, viết hoa chữ đầu, gộp khoảng trắng, cắt ở 200 ký tự; ô trong sổ vẫn sửa được. Chủ dự án cần xác nhận với dữ liệu thật (ba tên dài nhất 145–184 ký tự gần như không được rút gọn). (Task 29)
- 13/12/2026 — Bộ nhắc hạn giữ danh sách "đã giải quyết" riêng (`REMINDER_RESOLVED_STATUSES`), không dùng `TRANG_THAI_KET_THUC`, vì hai định nghĩa lệch và Task 6 đã ghim hành vi nhắc hiện tại; TĐC được loại khỏi danh sách đó và loại trừ qua nhóm tạm dừng chung `TRANG_THAI_TAM_DINH_CHI` (Vụ việc, Vụ án; Đơn thư TĐC vẫn được nhắc). Brief Task 99 giả định hai danh sách trùng nhau, sai theo số đo của Task 6. (Task 99, QĐ-3)
- 13/12/2026 — Lệnh của bản ghi sổ (Task 16): phạm vi tạo bản ghi nhập tay lấy theo phạm vi `edit:<Sổ>` (bộ máy phạm vi chỉ có hai thao tác đọc/ghi; ghi = `edit`), dù ma trận mục 2 gọi quyền tạo là `write` — quyền `write` chỉ do route gác (có hay không), còn tới đâu là phạm vi `edit`. Xoá đo bằng phạm vi riêng của `delete` (thao tác có phạm vi của hai sổ), không bằng phạm vi sửa: mẫu "Sổ: cán bộ" sửa cả tổ, xoá chỉ bản ghi của mình.
- 13/12/2026 — Đơn vị lưu giữ được CHỌN (mọi lần tạo, và lần sửa đổi đơn vị) phải nằm trong phạm vi ghi tính theo TỔ, bất kể ai là cán bộ quản lý: phạm vi "của mình" (OWN) không cho tổ nào, nếu không thì tự ghi mình làm cán bộ là đưa được bản ghi sang mọi tổ (AC-106). Người chỉ có `edit` mức OWN vì thế không tạo được bản ghi nhập tay và không đổi được đơn vị; vẫn sửa được các ô khác của bản ghi mình quản lý và giữ nguyên đơn vị đang có. Mức TEAM_OWN chọn được đúng tổ mình. (Task 16, vòng sửa 1)
- 13/12/2026 — Ngày QĐ phân công và ngày QĐ khởi tố vụ án của bản ghi sổ muộn hơn hôm nay (giờ Việt Nam) bị từ chối bằng `STAY_DECISION_DATE_IN_FUTURE`, nêu đúng ô, như ngày QĐ TĐC/ĐC. (Task 16)
- 13/12/2026 — Chính sách đọc của sổ (`stayReadWhere`) lấy phạm vi người đọc từ MÁY CHỦ (`currentActorScope`, cùng nguồn với nhánh Vụ án), không nhận phạm vi từ nơi gọi: nơi gọi không có request (chuông, cảnh báo trùng khi nhập) không thể quên phạm vi mà đọc toàn bộ, và không nơi gọi nào nới rộng được. Phạm vi request chỉ còn quyết định quyền GHI/thao tác của lệnh. (Task 17, vòng sửa 1)
- 13/12/2026 — `PATCH /incidents/:id/status` (đường cũ) sang Tạm đình chỉ đi qua cửa ghi của sổ, nên áp luật BR-27 của cửa: số QĐ dài hơn 50 ký tự (`STAY_DECISION_NUMBER_TOO_LONG`) và ngày QĐ sau hôm nay hoặc trước ngày tiếp nhận (`STAY_DECISION_DATE_IN_FUTURE`, `STAY_DECISION_DATE_BEFORE_RECEIPT`) nay bị từ chối 400 — trước đây đường cũ nhận (DTO cho tới 100 ký tự). Phục hồi qua đường cũ: ngày QĐ phục hồi sau hôm nay hoặc trước ngày QĐ TĐC bị từ chối (BR-05). QĐ đã lưu trên hồ sơ chỉ được dùng thay cho thân yêu cầu thiếu khi hồ sơ CHƯA từng TĐC (với TĐC) / CHƯA từng phục hồi (với phục hồi); sau đó các cột ấy là QĐ của lần trước, thiếu thì 400. Trạng thái trước không rõ mà thân cũ không chọn: cửa đưa về Đã phân công nếu có ĐTV, ngược lại Đang xác minh (đường cũ không có hộp thoại để hỏi, AC-38). (Task 15)
- 13/12/2026 — Ô tìm "mọi cột" của sổ không tìm cột "Rà soát gần nhất" (và cột đếm "Số bị can"): lọc qua quan hệ sẽ khớp MỌI lần rà soát chứ không riêng lần cuối (AC-03 lệch so với bộ cột AC-02). (Task 47)
