# Tóm tắt để duyệt — Sổ Tạm đình chỉ / Đình chỉ (11/12/2026)

Tài liệu: `docs/spec/SPEC.md` (mục 4 quy tắc, mục 5 tiêu chí, mục 11 ví dụ), `PLAN.md`, `uat/approved/`, `docs/spec/baseline.md`, `docs/spec/review-fixes.md`.

## Giả định cần duyệt (33 mục, ảnh hưởng cao trước)
| Mã | Giả định | Lý do | Ảnh hưởng nếu sai | Trạng thái |
| --- | --- | --- | --- | --- |
| G-01 | Cột "Ngày tiếp nhận nguồn tin/ Ngày xảy ra" trong Excel được nhập vào **Ngày xảy ra**; Ngày tiếp nhận để trống | Tệp gộp hai ý vào một cột; chủ dự án chốt thời hiệu tính từ ngày xảy ra | cao | cần duyệt |
| G-02 | Hạn giải quyết Vụ việc sau phục hồi = ngày QĐ phục hồi + 30 ngày, lấy từ quy tắc hạn có phiên bản `THOI_HAN_PHUC_HOI` sẵn có; sổ không có ô cài đặt riêng | BLTTHS Đ.149; chưa đối chiếu bản hợp nhất 2025 | cao | cần duyệt |
| G-03 | Bản ghi gắn Vụ án chỉ hiện với người đọc được Vụ án đó (ngoài quyền của sổ) | Không để sổ làm lộ Vụ án hạn chế | cao | cần duyệt |
| G-04 | Vụ án đã nhận quản trị: TĐC/ĐC/phục hồi từ sổ vẫn phải qua trình → duyệt → thực thi | Mọi Vụ án trên production đã nhận quản trị; giữ luật hai người | cao | cần duyệt |
| G-05 | Thêm hành động pháp lý "Phục hồi từ Đình chỉ" (`RESTORE_DISCONTINUED`) | Yêu cầu 2 đòi phục hồi từ ĐC; danh mục hành động hiện chưa có | cao | cần duyệt |
| G-06 | **Khác với D4 đã chốt:** cán bộ quản lý trong tệp Excel không khớp tài khoản nào thì không báo lỗi mà lưu tên dạng chữ, cờ "Chưa gán cán bộ"; tên tổ không khớp vẫn là lỗi | Sổ giấy cũ có cán bộ đã nghỉ, không có tài khoản; chặn cả tệp thì không nhập được sổ cũ | cao | cần duyệt |
| G-17 | Không phục hồi bản ghi đã hết thời hiệu, trừ khi người có quyền sửa thời hiệu kèm lý do | BLTTHS Đ.235 theo hiểu biết sẵn có (chưa đối chiếu toàn văn) | cao | cần duyệt |
| G-28 | Thêm hành động pháp lý `DISCONTINUE_SUSPENDED` (Tạm đình chỉ → Đình chỉ, căn cứ khác thời hiệu) | Danh mục hành động không có đường đình chỉ Vụ án đang TĐC ngoài lý do thời hiệu | cao | cần duyệt |
| G-29 | Trước khi phiên bản quy tắc chứa `RESTORE_DISCONTINUED` và `DISCONTINUE_SUSPENDED` được phát hành (soạn → duyệt hai người → phát hành), hai hành động chưa dùng được trên production; màn hình nêu rõ lý do | Hành động pháp lý chỉ chạy theo phiên bản quy tắc đã phát hành | cao | cần duyệt |
| G-30 | Phân công ĐTV (đơn, hàng loạt) cho Vụ việc đang TĐC chỉ đổi ĐTV, không đưa Vụ việc ra khỏi TĐC (trước đây đổi sang Đang xác minh) | Ra khỏi TĐC phải có QĐ phục hồi và đi qua sổ | cao | cần duyệt |
| G-32 | Không có thao tác gỡ liên kết hồ sơ khỏi bản ghi; gắn sai thì ADMIN "Đóng do đối soát" rồi chạy đối soát. Bỏ gộp chỉ khi bản ghi đích chưa đổi kể từ lúc gộp | Gỡ liên kết để lại hồ sơ đang TĐC không có bản ghi (trái BR-03); Bỏ gộp muộn xoá việc đã làm sau đó | cao | cần duyệt |
| G-33 | Lùi bằng gỡ bảng chỉ cho phép khi sổ chưa có bản ghi nhập tay/Excel/rà soát; sau khi đã dùng, lùi = tắt công tắc và xuất Excel đầy đủ trước khi gỡ | Dữ liệu nhập tay, Excel, rà soát chỉ nằm ở bảng mới | cao | cần duyệt |
| G-07 | Đơn vị lưu giữ bắt buộc với nhập tay và Excel; bản ghi nạp từ hồ sơ không có tổ thì chỉ người có phạm vi Toàn bộ thấy | Phạm vi theo tổ cần tổ | vừa | cần duyệt |
| G-08 | Ngưỡng 12/6/3 tháng, nhắc lại "đã hết" mỗi 7 ngày, kỳ rà soát 1 tháng | Vòng hỏi C4, C5; TTLT 01/2020 | vừa | cần duyệt |
| G-11 | Mẫu Excel Sổ ĐC = sheet Vụ án TĐC, đổi "QĐ TĐC" thành "QĐ đình chỉ", bỏ cột QĐ TĐC bị can | Chưa có tệp mẫu ĐC | vừa | cần duyệt |
| G-13 | Nạp dữ liệu cũ tạo 504 + 29 bản ghi; 386 Vụ việc không có số/ngày QĐ sẽ có ô đó trống và cờ "Thiếu QĐ" | Số đo production 11/12 | vừa | cần duyệt |
| G-15 | Số điều luật tố tụng không viết cứng trên màn hình; căn cứ là ô chọn danh mục + chữ | TTLT 01/2026 và Luật 99/2025 chưa đối chiếu toàn văn | vừa | cần duyệt |
| G-18 | Ngày hết thời hiệu D là ngày cuối còn thời hiệu; "Đã hết" từ ngày D + 1 | Cần định nghĩa để chấm mức cảnh báo | vừa | cần duyệt |
| G-19 | Sổ ĐC không có cảnh báo và chuông; chỉ hiện còn hay hết thời hiệu | Sổ ĐC không có việc phải làm khi hết thời hiệu | vừa | cần duyệt |
| G-20 | Huỷ phục hồi, huỷ ghi nhận hết thời hiệu chỉ cho Vụ việc, trong 7 ngày | Cần đường sửa sai; Vụ án đã nhận quản trị sửa bằng hành động mới | vừa | cần duyệt |
| G-21 | Vụ việc chưa tính được thời hiệu vẫn ghi nhận hết thời hiệu được, kèm lý do | Production: 0/504 Vụ việc TĐC có phân loại | vừa | cần duyệt |
| G-22 | Đổi ngưỡng có hiệu lực ngay; đổi số năm thời hiệu thì cập nhật ngay ngày hết thời hiệu của mọi bản ghi tự tính | Một quy tắc cho cả sổ | vừa | cần duyệt |
| G-23 | Đường cũ sang "Phục hồi nguồn tin" được nhận như lệnh phục hồi và đi tiếp về trạng thái trước | Không để đường cũ làm lệch sổ | vừa | cần duyệt |
| G-25 | Xoá mềm vẫn chỉ cho hồ sơ ở Tiếp nhận; hồ sơ có bản ghi sổ hiệu lực bị từ chối với lời báo dẫn tới bản ghi | Tránh bản ghi mồ côi còn hạn pháp lý | vừa | cần duyệt |
| G-27 | Lưu trữ chỉ cho bản ghi đã kết thúc | Bản ghi đang hiệu lực còn hạn pháp lý, không được ẩn | vừa | cần duyệt |
| G-31 | Vụ việc do quy trình xử lý giữ hạn: sau phục hồi sổ không ghi hạn giải quyết, quy trình dời hạn bước | Một hồ sơ chỉ có một nơi giữ hạn | vừa | cần duyệt |
| G-34 | Huỷ phục hồi, huỷ ghi nhận gỡ các dòng lịch sử trạng thái do lần đó sinh ra; báo cáo đếm như chưa từng phục hồi | Dòng đảo chiều làm báo cáo đếm thêm một lần TĐC | vừa | cần duyệt |
| G-35 | Người dùng không tắt được chuông của sổ | Chuông gắn với hạn pháp lý | vừa | cần duyệt |
| G-36 | Bản ghi đã kết thúc giữ giá trị lúc kết thúc; lần TĐC sau không kế thừa thời hiệu sửa tay của lần trước, chỉ hiện gợi ý | Bản ghi lịch sử phải bất biến | vừa | cần duyệt |
| G-10 | Mã bản ghi `TDC-<năm>-<5 số>`, `DC-<năm>-<5 số>` theo năm QĐ | Chưa ai nêu; cần mã để gõ lại khi xoá | thấp | cần duyệt |
| G-12 | Mức mặc định theo điều luật ban đầu để trống cho mọi điều luật; quản trị điền dần | Một điều luật có nhiều khoản với mức khác nhau | thấp | cần duyệt |
| G-24 | Tổ trưởng nhận chuông là thành viên được đánh dấu tổ trưởng của tổ lưu giữ | Hệ thống đã có dấu tổ trưởng trên thành viên tổ | thấp | cần duyệt |
| G-26 | Rà soát ghi kỳ Tháng / 6 tháng / Năm nhưng cờ quá kỳ chỉ tính theo một kỳ cấu hình | TTLT 01/2020 nêu ba kỳ; cảnh báo riêng từng kỳ để sau | thấp | cần duyệt |

## Phần tăng scope (anh giữ hoặc bỏ từng mục; số trong ngoặc là số task)
- T1 Rà soát định kỳ (4) · T2 Theo dõi từng bị can (3) · T3 Xuất "Theo mẫu sổ" nhập lại được (2) · T4 Lịch sử nhập + tệp lỗi (2) · T5 Phục hồi từ Đình chỉ (3)
- T6 Ba mẫu quyền dựng sẵn (1) · T7 Gộp bản ghi khi gắn hồ sơ (3) · T8 Sửa nhóm lý do Báo cáo TĐC, bộ nhắc hạn, gỡ thành phần mồ côi (3) · T9 Đường sửa sai (5) · T10 Thông báo tổng (1)
- T11 Hành động `DISCONTINUE_SUSPENDED` (2) · T12 Phát hành phiên bản quy tắc chứa hai hành động mới (2) · T13 Đóng đường lọt của "một cửa" + cổng kiểm (6)

## Thị trường có, đề xuất để sau hoặc bỏ
Để sau: màn kế hoạch khắc phục lý do TĐC; in QĐ ra Word; TĐC/phục hồi riêng từng bị can; cảnh báo riêng kỳ rà soát 6 tháng, 1 năm. Bỏ: đồng bộ với phần mềm VKS.

## Quyết định khó đảo ngược
| Quyết định | Phương án đã loại |
| --- | --- |
| Một bảng bản ghi cho cả hai sổ và hai loại hồ sơ (K-01) | Hai hoặc bốn bảng riêng |
| Sổ là nơi ghi; cột TĐC cũ trên hồ sơ được ghi lại cùng giao dịch (K-02) | Bỏ cột cũ, báo cáo đọc sổ |
| Vụ án đã nhận quản trị: sổ mở/đóng lúc thực thi hành động có duyệt (K-03) | Sổ tự đổi trạng thái, bỏ qua duyệt |
| Phục hồi Vụ việc về trạng thái trước, lịch sử vẫn có mốc Phục hồi (K-04) | Dừng ở "Phục hồi nguồn tin" |
| Thêm hai hành động pháp lý mới (K-06) | Chỉ hỗ trợ Vụ án chưa nhận quản trị |

## Điểm review và phát hiện chưa xử lý
- Review nghiệp vụ (subagent): 16 chặn, đã sửa hết. Review kỹ thuật (subagent): vòng 1 9 chặn, 7/10; vòng 2 cả 9 đã sửa thật, **10/10**.
- Codex: vòng 1: 7 P1 + 4 P2, đã có quyết định và áp vào tài liệu (F1–F19). **Vòng 2 dừng giữa chừng do tài khoản Codex hết hạn mức (mở lại 14:14 hôm nay)**: chưa có kết luận từng điểm của Codex.
- Không chặn còn lại: 35 kịch bản quyền/hiệu năng/gửi trùng còn thiếu khối kiểm sâu (Task 116 bổ sung trước UAT cuối); 2 chi tiết kịch bản tự suy (SDC-03-27 lượt 4, SDC-03-28 tài khoản duyệt thứ hai).

## Rủi ro chưa kiểm chứng
- Toàn văn TTLT 01/2026 và số điều BLTTHS sau Luật 99/2025 chưa đối chiếu (G-15, G-17).
- Hai hành động mới cần một vòng soạn → duyệt hai người → phát hành quy tắc trên production (G-29).

## Hành vi hiện có
- Sẽ đổi: phục hồi Vụ việc về trạng thái trước; TĐC Vụ việc tạo thêm bản ghi sổ; hành động TĐC/ĐC Vụ án ghi cột cũ và bản ghi sổ; tab TĐC cũ trong form Vụ án thành chỉ đọc; nhóm theo lý do ở Báo cáo TĐC sửa đúng; bộ nhắc hạn không coi TĐC là kết thúc; phân công ĐTV không đưa Vụ việc ra khỏi TĐC; API cũ sang "Phục hồi nguồn tin" đi tiếp về trạng thái trước; `PUT /incidents/:id` bỏ qua cột do sổ ghi; `POST /cases` từ chối trạng thái TĐC/ĐC.
- AC hồi quy: AC-R01 … AC-R12.
- Đường cơ sở (`baseline.md`, máy cục bộ, commit 3592f5d2): hồi quy 10 đạt · 2 không đạt (as-is mô tả sai, đã sửa kịch bản theo hiện trạng: SDC-11-03, SDC-11-04) · 1 không chạy (SDC-11-11 cần đồng hồ giả); 11 kịch bản tính năng mới đều không đạt đúng như phải có.

## Mười ví dụ quan trọng nhất (mục 11 của SPEC)
1. TĐC Vụ việc đang xác minh → Sổ TĐC có dòng ghi "Trạng thái trước: Đang xác minh".
2. Phục hồi dòng đó → Vụ việc về Đang xác minh, hạn mới = ngày QĐ phục hồi + 30 ngày.
3. TĐC lần hai → dòng mới "Lần thứ 2", dòng cũ nguyên vẹn.
4. Nghiêm trọng, ngày xảy ra 08/03/2018 → hết thời hiệu 08/03/2028, hiện ngay khi nhập.
5. Thiếu ngày xảy ra → tính từ ngày tiếp nhận, nhãn "Tạm tính".
6. Còn đúng 3 tháng → dòng tô đỏ; cán bộ quản lý và tổ trưởng mỗi người một chuông.
7. Ô Excel "47 ↵ 11/01/2000" → tách số 47 và ngày 11/01/2000.
8. Dòng Excel trùng QĐ → báo trùng, chưa ghi tới khi chọn Bỏ qua / Cập nhật.
9. Vụ án TĐC hết thời hiệu → xác nhận hết thời hiệu, rồi hành động đình chỉ được thực thi → Sổ ĐC có dòng mới nối với dòng TĐC.
10. Cán bộ tổ A → không thấy dòng của tổ B ở danh sách, thẻ đếm, tìm kiếm, xuất.

## Kịch bản UAT tiêu biểu theo nhóm
| Nhóm | Kịch bản | Kết quả mong đợi |
| --- | --- | --- |
| Danh sách | Bấm thẻ "Sắp hết thời hiệu" | Số dòng bằng số trên thẻ; bộ lọc giữ khi mở bản ghi rồi quay lại |
| Nhập tay | Lưu thiếu số QĐ | Lỗi cạnh ô, dữ liệu đã nhập còn nguyên |
| Chuyển từ hồ sơ | TĐC Vụ việc từ hộp thoại | Vụ việc TĐC, sổ có đúng một dòng, thông báo kèm mã sổ |
| Phục hồi | Phục hồi Vụ việc từng Đã phân công | Về Đã phân công, lịch sử có mốc Phục hồi |
| Thời hiệu | Đồng hồ 27/11/2026 → 28/11/2026, D = 28/02/2027 | Vàng → Đỏ đúng nửa đêm giờ Việt Nam |
| Nhập Excel | Tệp mẫu gốc của anh | Xem trước hiểu đúng mọi ô, kể cả ô gộp số ↵ ngày |
| Gắn, gộp | Gộp rồi Bỏ gộp khi bản ghi đích chưa đổi | Hai bản ghi về đúng như trước |
| Quyền | Cán bộ tổ A mở thẳng địa chỉ bản ghi tổ B | "Không tìm thấy" |
| Nạp dữ liệu cũ | Chạy lần hai | Tạo 0 bản ghi |
| Hồi quy | Báo cáo TĐC trước/sau trên cùng dữ liệu | Số liệu giống nhau (trừ dòng nhóm theo lý do) |
| Hành trình | J-04: TĐC → phục hồi → TĐC lần hai | Mỗi bước đúng màn hình, sổ có hai dòng |

## Số liệu
136 AC (124 mới + 12 hồi quy) · 42 quy tắc · 230 kịch bản UAT · 118 task · 13 milestone · 12 màn mới + 8 màn sửa · Kiểm tra nhanh: `npm run check:quick` (thư mục gốc).
