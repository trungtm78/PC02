# UAT — Quyền, nhật ký, dữ liệu sai (08-quyen-nhat-ky)

Nguồn kết quả mong đợi: `docs/spec/SPEC.md` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g08.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.

Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi "Tiếp theo SDC-…". Chưa kịch bản nào được chạy.

| Mã | AC | Kịch bản |
| --- | --- | --- |
| SDC-08-01 | AC-74 | Ma trận quyền, cột Cán bộ quản lý hồ sơ (mẫu "Sổ: cán bộ"): ô Có làm được, ô Không bị từ chối |
| SDC-08-02 | AC-74 | Ma trận quyền, cột Tổ trưởng (mẫu "Sổ: tổ trưởng") |
| SDC-08-03 | AC-74 | Ma trận quyền, cột Lãnh đạo (mẫu xem toàn bộ): chỉ xem, rà soát và xuất |
| SDC-08-04 | AC-74 | Ma trận quyền, cột Quản trị: mọi thao tác làm được |
| SDC-08-05 | AC-74 | Ma trận quyền, cột Không có quyền: menu ẩn và mọi route của sổ từ chối |
| SDC-08-06 | AC-75 | Cán bộ tổ này không thấy bản ghi của tổ khác ở bất kỳ đâu |
| SDC-08-07 | AC-76, AC-111 | Người thấy sổ nhưng không đọc được Vụ án gốc hạn chế thì không thấy bản ghi đó |
| SDC-08-08 | AC-77 | Ba mẫu quyền dựng sẵn có ở màn Phân quyền; gán cho tổ thì thành viên có đúng quyền; Tra cứu quyền giải thích được |
| SDC-08-09 | AC-96 | Bốn mức phạm vi xem: Chỉ của mình, Đúng tổ, Cả tổ, Toàn bộ |
| SDC-08-10 | AC-78 | Mỗi thao tác để lại một dòng nhật ký kiểm toán không chứa nội dung vụ việc và họ tên bị can |
| SDC-08-11 | AC-79 | Dữ liệu sai bị máy chủ từ chối và giao diện nói bằng lời cạnh đúng ô |
| SDC-08-12 | AC-80 | Mọi ô chọn ở các màn và hộp thoại mới là ô gõ-để-tìm |
| SDC-08-13 | AC-80 | Cổng kiểm tự động đỏ khi thư mục tính năng có thẻ select thường |
| SDC-08-14 | AC-81 | Công tắc của sổ tắt: menu và route không dùng được, nhưng tạm đình chỉ Vụ việc vẫn tạo bản ghi |
| SDC-08-15 | AC-94 | Máy chủ từ chối tạo bản ghi Sổ đình chỉ loại Vụ việc qua form, lệnh gọi thẳng và Excel |
| SDC-08-16 | AC-107 | Rời form đang sửa dở có hỏi lại |
| SDC-08-17 | AC-107 | Hết phiên giữa chừng: sau khi đăng nhập lại người dùng về đúng bản ghi đang mở |
| SDC-08-18 | AC-107 | Tải lại trang ở bước xem trước nhập: phải chọn tệp lại và được báo rõ |
| SDC-08-19 | AC-111, AC-76 | Chính sách đọc áp cho mọi đường đọc: người không đọc được Vụ án gốc không thấy bản ghi ở thẻ đếm, tìm kiếm, tệp xuất, ô chọn, lịch sử, lượt nhập và không nhận chuông |
| SDC-08-20 | AC-115 | `PUT /incidents/:id` gửi kèm các cột do sổ ghi: yêu cầu thành công, ô khác được lưu, các cột ấy giữ giá trị của sổ |
| SDC-08-21 | AC-116 | Cổng kiểm chỗ ghi `status` của Vụ việc và Vụ án: đỏ khi có chỗ ghi ngoài danh sách cho phép hoặc số đếm lệch, không xanh khi tìm thấy 0 chỗ ghi |
| SDC-08-22 | AC-120 | Cơ sở dữ liệu tự từ chối bản ghi "Đang hiệu lực" thứ hai, loại hồ sơ không khớp khoá hồ sơ gốc, và lệnh tạo thứ hai mang cùng khoá yêu cầu |

### SDC-08-01 — Ma trận quyền, cột Cán bộ quản lý hồ sơ (mẫu "Sổ: cán bộ"): ô Có làm được, ô Không bị từ chối

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-74 | DECISION | P1 / S2 | cb1 | web | mục 2; S-01, S-02 | QR-27, QR-17, QR-05 | không |

**Điều kiện đầu.** cb1 thuộc T1 với mẫu "Sổ: cán bộ" và có quyền sửa, tạo Vụ việc của T1. Bộ dữ liệu mẫu. Một bản ghi nhập tay chưa gắn của T1 có cán bộ quản lý là người khác (gọi là R-NK).

**Dữ liệu.** Ô Có: xem danh sách/chi tiết/lịch sử; thêm nhập tay; sửa; xoá bản ghi chưa gắn mà mình là cán bộ quản lý (R-TAY-1); lưu trữ ⇄ khôi phục; phục hồi, ghi nhận hết thời hiệu, huỷ; phục hồi bằng tạo hồ sơ mới; ghi nhận rà soát; gắn, gộp, bỏ gộp; đổi đơn vị lưu giữ trong phạm vi; xuất Danh sách và Theo mẫu sổ. Ô Không: nhập Excel; xem Lịch sử nhập, tải tệp lỗi; sửa tay thời hiệu, đánh dấu không áp dụng; xuất Đầy đủ; đóng do đối soát; xoá kèm dữ liệu; cài đặt và hai danh mục; xoá R-NK (không phải của mình).

**Các bước.**

1. Đăng nhập cb1. Với từng ô Có: tìm nút trên màn hình và làm thao tác trên một bản ghi mẫu phù hợp.
2. Với từng ô Không: tìm nút trên màn hình tương ứng.
3. Với từng ô Không: bằng phiên cb1, gọi thẳng máy chủ lệnh tương ứng với dữ liệu hợp lệ.
4. Kiểm lại các bản ghi bị nhắm tới ở bước 3.

**Kết quả mong đợi.**

- Mỗi ô Có: nút hiện và thao tác thành công với thông báo bằng chữ.
- Mỗi ô Không: không có nút, mục menu hay khối cài đặt tương ứng.
- Mỗi lệnh gọi thẳng của ô Không bị từ chối (403 hoặc không tìm thấy), kèm lời giải thích; không có dữ liệu nào đổi.
- Riêng Xoá: cb1 xoá được R-TAY-1 (mình là cán bộ quản lý), không có nút Xoá ở R-NK và lệnh xoá R-NK bị từ chối.

**Lỗi mà kịch bản này bắt.** Một quyền chỉ được ẩn ở nút mà máy chủ không kiểm, hoặc quyền xoá của cán bộ áp cho cả tổ thay vì chỉ bản ghi của mình.

**Khối tầng sâu chưa khai.** access — mọi lệnh của sổ là route mới, chưa có địa chỉ; khai khối ma trận quyền khi route có


### SDC-08-02 — Ma trận quyền, cột Tổ trưởng (mẫu "Sổ: tổ trưởng")

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-74 | DECISION | P1 / S2 | tt1 | web | mục 2 | QR-27, QR-17, QR-05 | không |

**Điều kiện đầu.** tt1 thuộc T1 với mẫu "Sổ: tổ trưởng". Bộ dữ liệu mẫu, có R-LECH và một bản ghi chưa gắn đã kết thúc.

**Dữ liệu.** Ô Có: mọi ô Có của cán bộ, thêm: nhập Excel; xem Lịch sử nhập và tải tệp lỗi; sửa tay thời hiệu và đánh dấu không áp dụng; xuất Đầy đủ; xoá bản ghi chưa gắn của người khác trong tổ (R-NK). Ô Không: đóng do đối soát bản ghi lệch hoặc gắn sai hồ sơ; xoá kèm dữ liệu; cài đặt thời hiệu, ngưỡng, kỳ rà soát và hai danh mục.

**Các bước.**

1. Đăng nhập tt1. Làm từng ô Có trên bản ghi mẫu phù hợp.
2. Tìm nút của từng ô Không; gọi thẳng máy chủ lệnh tương ứng bằng phiên tt1.
3. Kiểm lại dữ liệu bị nhắm tới.

**Kết quả mong đợi.**

- Mỗi ô Có: nút hiện, thao tác thành công.
- tt1 không thấy "Đóng do đối soát", "Xoá kèm dữ liệu", khối cài đặt của sổ.
- Ba nhóm lệnh gọi thẳng bị từ chối (403); R-LECH vẫn "Đang hiệu lực", bản ghi đã kết thúc còn nguyên, cài đặt không đổi.

**Lỗi mà kịch bản này bắt.** Tổ trưởng đổi được ngưỡng cảnh báo của toàn hệ thống.

**Khối tầng sâu chưa khai.** access — mọi lệnh của sổ là route mới, chưa có địa chỉ; khai khối ma trận quyền khi route có


### SDC-08-03 — Ma trận quyền, cột Lãnh đạo (mẫu xem toàn bộ): chỉ xem, rà soát và xuất

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-74 | DECISION | P1 / S2 | ld | web | mục 2 | QR-27, QR-17, QR-05 | không |

**Điều kiện đầu.** ld có mẫu Lãnh đạo (xem Toàn bộ). Bộ dữ liệu mẫu.

**Dữ liệu.** Ô Có: xem danh sách, chi tiết, lịch sử của mọi tổ; ghi nhận rà soát; xuất Danh sách, Theo mẫu sổ, Đầy đủ. Ô Không: thêm; sửa; xoá; lưu trữ ⇄ khôi phục; nhập Excel; Lịch sử nhập; phục hồi, ghi nhận hết thời hiệu, huỷ; sửa tay thời hiệu; gắn, gộp, bỏ gộp; đổi đơn vị hoặc cán bộ; đóng do đối soát; xoá kèm dữ liệu; cài đặt.

**Các bước.**

1. Đăng nhập ld, mở hai sổ; mở R-DO-1 (T1) và R-T2-1 (T2).
2. Ghi nhận rà soát cho R-DO-1; xuất ba kiểu tệp.
3. Tìm nút "+ Tạo mới", Sửa, Xoá, Lưu trữ, Nhập từ Excel, Phục hồi, Gắn hồ sơ gốc trên danh sách và form.
4. Bằng phiên ld, gọi thẳng máy chủ từng lệnh của ô Không với dữ liệu hợp lệ.

**Kết quả mong đợi.**

- ld thấy bản ghi của cả T1 và T2; form mở ở chế độ Chi tiết, không có nút Sửa.
- Rà soát được ghi với người ghi là ld; ba tệp xuất tải được.
- Không nút nào của ô Không hiện ra; Alt+N và F3 không mở gì.
- Mọi lệnh gọi thẳng của ô Không bị từ chối (403); không bản ghi nào đổi.

**Lỗi mà kịch bản này bắt.** Vai chỉ-xem vẫn sửa được bản ghi qua lệnh gọi thẳng.

**Khối tầng sâu chưa khai.** access — mọi lệnh của sổ là route mới, chưa có địa chỉ; khai khối ma trận quyền khi route có


### SDC-08-04 — Ma trận quyền, cột Quản trị: mọi thao tác làm được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-74 | DECISION | P1 / S2 | qt | web | mục 2; S-12; M-06 | QR-17, QR-01 | không |

**Điều kiện đầu.** qt là ADMIN. Bộ dữ liệu mẫu có R-LECH và một bản ghi chưa gắn đã kết thúc.

**Dữ liệu.** Các thao tác chỉ quản trị có: đóng do đối soát bản ghi lệch; xoá kèm dữ liệu; cài đặt thời hiệu, ngưỡng, kỳ rà soát; sửa hai danh mục "Tình trạng hồ sơ" và "Kết quả giải quyết" của sổ. Cùng mọi thao tác của tổ trưởng.

**Các bước.**

1. Đăng nhập qt, làm lần lượt bốn thao tác chỉ quản trị có.
2. Thêm một bản ghi nhập tay cho T2, sửa, sửa tay thời hiệu, xuất Đầy đủ, nhập một tệp Excel 2 dòng của T2.
3. Mở danh mục "Tình trạng hồ sơ", đọc giá trị nạp sẵn; thêm giá trị "Đang mượn"; mở form bản ghi, mở ô Tình trạng hồ sơ.

**Kết quả mong đợi.**

- Bốn thao tác chỉ quản trị có đều thành công với thông báo bằng chữ.
- Các thao tác của tổ trưởng làm được trên bản ghi của mọi tổ.
- Danh mục "Tình trạng hồ sơ" nạp sẵn Kiểm diện, Chưa kiểm diện, Mất; "Kết quả giải quyết" nạp sẵn đúng bộ giá trị cho Vụ việc và cho Vụ án; "Kết luận rà soát" có Tiếp tục TĐC, Đề xuất phục hồi, Đề xuất đình chỉ, Khác.
- Giá trị "Đang mượn" vừa thêm xuất hiện ngay trong ô chọn của form.

**Lỗi mà kịch bản này bắt.** Danh mục của sổ viết cứng trong mã nên quản trị thêm giá trị mà form không thấy.


### SDC-08-05 — Ma trận quyền, cột Không có quyền: menu ẩn và mọi route của sổ từ chối

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-74 | RED | P1 / S2 | kq | web | mục 2 | QR-27, QR-26 | không |

**Điều kiện đầu.** kq không có quyền nào của hai sổ. Có sẵn địa chỉ của R-DO-1 và mã xem trước nhập hợp lệ do tt1 tạo.

**Dữ liệu.** Mọi dòng của ma trận.

**Các bước.**

1. Đăng nhập kq, tìm menu của sổ.
2. Dán địa chỉ danh sách hai sổ, địa chỉ form của R-DO-1, địa chỉ Lịch sử nhập.
3. Bằng phiên kq, gọi thẳng máy chủ: lấy danh sách, lấy thẻ thống kê, lấy chi tiết R-DO-1, thêm, sửa, xoá, lưu trữ, nhập (xem trước và xác nhận), phục hồi, rà soát, sửa thời hiệu, gắn, xuất ba kiểu.
4. Không đăng nhập (phiên trống), gọi lấy danh sách.

**Kết quả mong đợi.**

- Không có nhóm menu của sổ.
- Mỗi địa chỉ cho lời giải thích không có quyền bằng tiếng Việt và đường về trang chính; không hiện dữ liệu.
- Mọi lệnh gọi thẳng bị từ chối (403 hoặc không tìm thấy); thân trả lời không chứa mã bản ghi, nội dung vụ việc hay họ tên bị can.
- Phiên trống bị từ chối vì chưa đăng nhập (401).

**Lỗi mà kịch bản này bắt.** Route thẻ thống kê hoặc route xuất quên kiểm quyền.

**Khối tầng sâu chưa khai.** access — mọi lệnh của sổ là route mới, chưa có địa chỉ; khai khối ma trận quyền khi route có


### SDC-08-06 — Cán bộ tổ này không thấy bản ghi của tổ khác ở bất kỳ đâu

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-75 | RED | P1 / S2 | cb1 | web | S-01, S-02 | QR-27, QR-26, QR-07 | không |

**Điều kiện đầu.** cb1 (T1, mức Cả tổ). R-T2-1 của T2: QĐ "88/QĐ-T2", nội dung có cụm "kho hàng Bình Tân". Lấy địa chỉ form của R-T2-1 từ phiên cb2.

**Dữ liệu.** R-T2-1.

**Các bước.**

1. Đăng nhập cb1, mở Sổ tạm đình chỉ, lọc mọi trạng thái; tìm "88/QĐ-T2" rồi "kho hang binh tan".
2. Mở bộ lọc Đơn vị lưu giữ và Cán bộ quản lý, gõ "so 2" và tên của cb2.
3. Xuất "Danh sách" không lọc, tìm "88/QĐ-T2" trong tệp.
4. Mở hộp "Gắn hồ sơ gốc" của R-TAY-1, gõ mã Vụ việc gốc của R-T2-1.
5. Dán địa chỉ form của R-T2-1.
6. Đăng nhập ld, cộng số thẻ "Đang hiệu lực" theo từng tổ; so với thẻ của cb1.

**Kết quả mong đợi.**

- Hai lần tìm đều không ra R-T2-1.
- Bộ lọc Đơn vị lưu giữ của cb1 không liệt kê T2; bộ lọc Cán bộ không liệt kê cb2.
- Tệp xuất không có dòng nào của T2.
- Ô chọn hồ sơ gốc không ra Vụ việc của T2.
- Mở thẳng địa chỉ: lời "không tìm thấy" kèm nút về danh sách, không phải lời "không có quyền" và không lộ mã hay nội dung.
- Thẻ "Đang hiệu lực" của cb1 bằng số bản ghi đang hiệu lực của T1 và tổ con T1N theo ld, không cộng T2.

**Lỗi mà kịch bản này bắt.** Danh sách lọc đúng phạm vi nhưng thẻ đếm, tìm kiếm hoặc tệp xuất thì không.

**Khối tầng sâu chưa khai.** access — route chi tiết bản ghi là route mới


### SDC-08-07 — Người thấy sổ nhưng không đọc được Vụ án gốc hạn chế thì không thấy bản ghi đó

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-76, AC-111 | RED | P1 / S2 | cb1 | web | S-01, S-02 | QR-27, QR-07 | không |

**Điều kiện đầu.** R-HC của T1 gắn Vụ án hạn chế VA-HC; cb1 không đọc được VA-HC, tt1 đọc được. Lấy địa chỉ form và mã của R-HC từ phiên tt1.

**Dữ liệu.** R-HC.

**Các bước.**

1. Đăng nhập tt1, tìm R-HC, đọc thẻ loại Vụ án.
2. Đăng nhập cb1, tìm mã và số QĐ của R-HC với lọc mọi trạng thái; đọc thẻ loại Vụ án.
3. Xuất "Danh sách"; dán địa chỉ form của R-HC.
4. Bằng phiên cb1, gọi thẳng máy chủ lệnh ghi nhận rà soát cho R-HC.

**Kết quả mong đợi.**

- tt1 thấy R-HC.
- cb1 không tìm ra R-HC; số trên thẻ loại Vụ án của cb1 nhỏ hơn của tt1 đúng bằng số bản ghi gắn Vụ án hạn chế mà cb1 không đọc được.
- Tệp xuất của cb1 không có R-HC; mở thẳng địa chỉ cho lời "không tìm thấy".
- Lệnh rà soát bị từ chối, R-HC không có dòng rà soát mới.

**Lỗi mà kịch bản này bắt.** Sổ trở thành cửa sau để đọc vụ án hạn chế.

**Khối tầng sâu chưa khai.** access — route chi tiết bản ghi là route mới


### SDC-08-08 — Ba mẫu quyền dựng sẵn có ở màn Phân quyền; gán cho tổ thì thành viên có đúng quyền; Tra cứu quyền giải thích được

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-77 | E2E | P1 / S2 | qt | web | M-04 | QR-08, QR-16, QR-29, QR-01 | không |

**Điều kiện đầu.** T10 chưa được gán mẫu nào của sổ; kq là thành viên T10 và chưa thấy menu sổ.

**Dữ liệu.** Mẫu "Sổ: cán bộ" gán cho T10.

**Các bước.**

1. Đăng nhập qt, mở màn Phân quyền, tìm các mẫu của sổ.
2. Mở mẫu Lãnh đạo, đọc các quyền của hai tài nguyên Sổ TĐC, Sổ ĐC.
3. Gán mẫu "Sổ: cán bộ" cho T10.
4. Mở Tra cứu quyền, chọn kq.
5. Đăng nhập kq: xem menu; thêm một bản ghi nhập tay cho T10; tìm nút Nhập từ Excel.
6. qt gỡ mẫu khỏi T10; kq tải lại trang.

**Kết quả mong đợi.**

- Màn Phân quyền có hai tài nguyên "Sổ TĐC", "Sổ ĐC" và ba mẫu: "Sổ: cán bộ", "Sổ: tổ trưởng", mẫu Lãnh đạo đã có thêm quyền xem hai sổ.
- Tra cứu quyền của kq hiện dòng "Sổ TĐC · Xem: Cả tổ ← mẫu Sổ: cán bộ của Tổ công tác Số 10".
- kq thấy menu hai sổ, thêm được bản ghi nhập tay, không có nút Nhập từ Excel (đúng cột cán bộ của ma trận).
- Sau khi gỡ mẫu: kq mất menu, mở địa chỉ sổ bị từ chối bằng lời; bản ghi kq đã tạo vẫn còn (qt thấy).

**Lỗi mà kịch bản này bắt.** Mẫu dựng sẵn cấp thừa quyền nhập Excel cho cán bộ.


### SDC-08-09 — Bốn mức phạm vi xem: Chỉ của mình, Đúng tổ, Cả tổ, Toàn bộ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-96 | DECISION | P1 / S2 | qt | web | M-04; S-01 | QR-07, QR-27 | không |

**Điều kiện đầu.** Bộ mẫu ở T1 có: bản ghi mà ht là cán bộ quản lý (gọi là R-HT, 3 bản ghi), bản ghi của cán bộ khác trong T1, R-T1N (tổ con), R-T2-1 (tổ khác), R-KHONG-TO (chưa có đơn vị lưu giữ). ht tạm chỉ thuộc T1 (đã gỡ khỏi T2). qt đổi mức phạm vi xem Sổ TĐC của mẫu quyền đang gán cho T1 ở màn Phân quyền.

**Dữ liệu.** Bốn mức: Chỉ của mình; Đúng tổ; Cả tổ; Toàn bộ.

**Các bước.**

1. Với từng mức: qt đặt mức phạm vi xem Sổ TĐC của mẫu gán cho T1 ở màn Phân quyền.
2. ht đăng nhập, mở Sổ tạm đình chỉ lọc mọi trạng thái; tìm lần lượt R-HT, một bản ghi của cb1, R-T1N, R-T2-1, R-KHONG-TO; đọc dòng tổng và thẻ "Chưa có đơn vị lưu giữ" (bộ lọc).
3. Mở Tra cứu quyền của ht ở mỗi mức.

**Kết quả mong đợi.**

- Chỉ của mình: chỉ thấy 3 bản ghi R-HT; không thấy bản ghi của cb1, R-T1N, R-T2-1, R-KHONG-TO.
- Đúng tổ: thấy bản ghi có đơn vị lưu giữ là T1 (cả của cb1); không thấy R-T1N (tổ con), R-T2-1, R-KHONG-TO.
- Cả tổ: thấy bản ghi của T1 và R-T1N; không thấy R-T2-1, R-KHONG-TO.
- Toàn bộ: thấy tất cả, kể cả R-T2-1 và R-KHONG-TO.
- Ở mỗi mức, dòng tổng bằng số bản ghi thuộc phạm vi đó và Tra cứu quyền ghi đúng mức đang áp.

**Lỗi mà kịch bản này bắt.** Mức "Đúng tổ" và "Cả tổ" cho cùng kết quả, hoặc bản ghi không có đơn vị lọt vào phạm vi của mọi tổ.


### SDC-08-10 — Mỗi thao tác để lại một dòng nhật ký kiểm toán không chứa nội dung vụ việc và họ tên bị can

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-78 | E2E | P1 / S2 | qt | web | màn Nhật ký kiểm toán | QR-30, QR-32 | không |

**Điều kiện đầu.** Dùng một bản ghi Vụ án nhập tay mới của T1 với Nội dung "ZXQ-NOIDUNG-KIEMTRA lừa đảo qua mạng" và bị can "ZXQ-BICAN Nguyễn Văn Kiểm". Lần lượt làm đủ các thao tác: tạo; sửa; ghi nhận rà soát; sửa tay thời hiệu; gắn hồ sơ gốc; gộp; bỏ gộp; phục hồi; lưu trữ; khôi phục lưu trữ; ghi nhận hết thời hiệu (trên bản ghi khác); nhập Excel một lượt; xuất Đầy đủ; đổi một cài đặt; xoá một bản ghi nhập tay khác.

**Dữ liệu.** Hai chuỗi đánh dấu: "ZXQ-NOIDUNG-KIEMTRA", "ZXQ-BICAN".

**Các bước.**

1. Làm đủ chuỗi thao tác ở cột Điều kiện đầu bằng cb1, tt1 và qt theo quyền.
2. Đăng nhập qt, mở Nhật ký kiểm toán, lọc theo khoảng thời gian vừa làm.
3. Đếm số dòng theo từng loại thao tác; đọc từng dòng.
4. Tìm hai chuỗi đánh dấu trong nhật ký (ô tìm và tệp xuất của nhật ký nếu có).

**Kết quả mong đợi.**

- Mỗi thao tác trong chuỗi có đúng một dòng nhật ký với: người làm, ngày giờ Việt Nam, mã bản ghi (hoặc mã lượt nhập, tên cài đặt), loại thao tác bằng chữ.
- Thao tác bị từ chối (ví dụ lệnh gọi thẳng của người thiếu quyền) không sinh dòng "đã làm".
- Không dòng nào chứa "ZXQ-NOIDUNG-KIEMTRA" hay "ZXQ-BICAN".

**Lỗi mà kịch bản này bắt.** Nhật ký chép nguyên thân yêu cầu nên lộ nội dung vụ việc và tên bị can.

**Khối tầng sâu chưa khai.** audit_assert — tên thực thể nhật ký là chi tiết triển khai, khai khi có


### SDC-08-11 — Dữ liệu sai bị máy chủ từ chối và giao diện nói bằng lời cạnh đúng ô

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-79 | BOUNDARY | P1 / S2 | cb1 | web | S-02 | QR-05, QR-19, QR-18, QR-11 | không |

**Điều kiện đầu.** Đăng nhập cb1; form Thêm mới loại Vụ án với bộ giá trị hợp lệ sẵn; ngày tiếp nhận 02/02/2026.

**Đồng hồ máy chủ thử.** 2026-12-11T09:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Lượt 1: ngày QĐ 12/12/2026 (ngày mai). 1b: ngày QĐ 11/12/2026 (hôm nay). Lượt 2: ngày QĐ 01/02/2026 (trước ngày tiếp nhận). 2b: ngày QĐ 02/02/2026. Lượt 3: ngày xảy ra 03/02/2026 (sau ngày tiếp nhận). 3b: ngày xảy ra 02/02/2026. Lượt 4: năm sinh bị can 1899; 4b: 1900; 4c: 2026; 4d: 2027. Lượt 5: số QĐ 51 ký tự; 5b: 50 ký tự. Lượt 6: mã Tình trạng hồ sơ không tồn tại (chỉ gửi được bằng lệnh gọi thẳng).

**Các bước.**

1. Trên form, thử lượt 1 đến 5 (kể cả các biến thể b, c, d), mỗi lượt bấm F2.
2. Bằng phiên cb1, gọi thẳng máy chủ lệnh thêm bản ghi cho các lượt 1, 2, 3, 4, 4d, 5 và 6 (bỏ qua kiểm tra của giao diện).

**Kết quả mong đợi.**

- Lượt 1, 2, 3, 4, 4d, 5: form không lưu; lỗi bằng tiếng Việt cạnh đúng ô, nói điều gì sai; không có mã lỗi trần hay tên trường kỹ thuật; các ô khác giữ nguyên.
- Các biến thể biên hợp lệ 1b, 2b, 3b, 4b, 4c, 5b lưu được.
- Mọi lệnh gọi thẳng với dữ liệu sai (kể cả lượt 6) bị máy chủ từ chối kèm mã lỗi; không bản ghi nào được tạo.
- Khi lệnh gọi thẳng trả lỗi về giao diện, người dùng thấy lời tiếng Việt tương ứng với mã lỗi đó.

**Lỗi mà kịch bản này bắt.** Kiểm tra chỉ có ở giao diện; lệnh gọi thẳng ghi được ngày quyết định ở tương lai.


### SDC-08-12 — Mọi ô chọn ở các màn và hộp thoại mới là ô gõ-để-tìm

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-80 | UX | P1 / S2 | tt1 | web | S-01 tới S-12 | QR-20, QR-23 | không |

**Điều kiện đầu.** Bộ dữ liệu mẫu.

**Dữ liệu.** 12 màn và hộp thoại mới: S-01 đến S-12; cùng hộp thoại "Thêm từ Vụ việc/Vụ án".

**Các bước.**

1. Đăng nhập tt1 (và qt cho S-12). Lần lượt mở từng màn, từng hộp thoại.
2. Ở mỗi nơi, bấm vào từng ô chọn một giá trị từ một tập (danh mục, tổ, cán bộ, điều luật, phân loại, hồ sơ gốc, sheet, kỳ, kết luận, bộ lọc).
3. Ở mỗi ô gõ một phần tên không dấu và một chữ viết tắt.

**Kết quả mong đợi.**

- Mọi ô chọn mở ra danh sách có ô gõ; gõ không dấu và viết tắt đều thu hẹp được lựa chọn.
- Không ô nào là danh sách thả thường của trình duyệt.
- Danh sách dài (điều luật, cán bộ) không phải cuộn hết mới tìm được.

**Lỗi mà kịch bản này bắt.** Một hộp thoại mới dùng danh sách thả thường cho ô cán bộ hơn hai trăm người.


### SDC-08-13 — Cổng kiểm tự động đỏ khi thư mục tính năng có thẻ select thường

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-80 | RED | P1 / S2 | qt | cli | cổng kiểm của dự án | QR-20 | không |

**Điều kiện đầu.** Một bản sao làm việc tạm của kho mã ở đúng phiên bản đang nghiệm thu.

**Dữ liệu.** Một tệp giao diện trong thư mục tính năng của sổ được thêm một thẻ `select` thường.

**Các bước.**

1. Chạy cổng kiểm trên bản sao chưa sửa.
2. Thêm một thẻ `select` thường vào một tệp trong thư mục tính năng của sổ trên bản sao.
3. Chạy lại cổng kiểm.
4. Bỏ thay đổi, chạy lại.

**Kết quả mong đợi.**

- Lần 1: cổng xanh.
- Lần 2: cổng đỏ, lời báo nêu tên tệp vừa sửa.
- Lần 3: cổng xanh lại.

**Lỗi mà kịch bản này bắt.** Cổng kiểm tồn tại nhưng không quét đúng thư mục nên không bao giờ đỏ.

**Ghi chú.** Chạy trên một bản sao làm việc tạm, không sửa kho mã chính.


### SDC-08-14 — Công tắc của sổ tắt: menu và route không dùng được, nhưng tạm đình chỉ Vụ việc vẫn tạo bản ghi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-81 | E2E | P1 / S2 | qt | web | M-03; L1 | QR-27, QR-26, QR-08 | không |

**Điều kiện đầu.** Công tắc `stay-register` đang bật. VV-PC-1 đang ở Đã phân công. Lấy địa chỉ danh sách Sổ TĐC.

**Dữ liệu.** QĐ "160/QĐ-TĐC" ngày 10/12/2026.

**Các bước.**

1. Đăng nhập qt, tắt công tắc `stay-register`.
2. Đăng nhập cb1: xem menu; dán địa chỉ danh sách sổ; bằng phiên cb1 gọi thẳng lệnh lấy danh sách.
3. cb1 mở VV-PC-1, bấm "Tạm đình chỉ", nhập, lưu; đọc thông báo và form Vụ việc.
4. qt bật lại công tắc.
5. cb1 mở Sổ tạm đình chỉ, tìm theo mã VV-PC-1; mở form VV-PC-1.

**Kết quả mong đợi.**

- Khi tắt: cb1 không thấy nhóm menu; địa chỉ sổ không dùng được và có lời báo bằng tiếng Việt kèm đường về trang chính, lệnh gọi thẳng bị từ chối.
- Hộp thoại Tạm đình chỉ vẫn mở và lưu được; Vụ việc sang Tạm đình chỉ; thông báo có mã sổ nhưng không có liên kết; form không có dải dẫn tới sổ.
- Sau khi bật lại: sổ có đúng một bản ghi đang hiệu lực của VV-PC-1 với QĐ "160/QĐ-TĐC", trạng thái trước Đã phân công; form Vụ việc nay có dải liên kết.

**Lỗi mà kịch bản này bắt.** Tắt công tắc làm việc tạm đình chỉ ngừng tạo bản ghi, khi bật lại sổ thiếu hồ sơ.


### SDC-08-15 — Máy chủ từ chối tạo bản ghi Sổ đình chỉ loại Vụ việc qua form, lệnh gọi thẳng và Excel

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-94 | RED | P1 / S2 | tt1 | web | S-04; S-05 | QR-20, QR-05 | không |

**Điều kiện đầu.** Đăng nhập tt1. Ghi lại tổng số bản ghi Sổ ĐC.

**Dữ liệu.** Thân lệnh thêm bản ghi hợp lệ với sổ = Đình chỉ, loại hồ sơ = Vụ việc. Tệp Excel theo mẫu, sheet Vụ việc TĐC 2 dòng.

**Các bước.**

1. Ở Sổ đình chỉ bấm "+ Tạo mới", mở ô Loại hồ sơ.
2. Bằng phiên tt1, gọi thẳng máy chủ lệnh thêm bản ghi ở cột Dữ liệu.
3. Ở Sổ đình chỉ bấm "Nhập từ Excel", chọn tệp, mở ô chọn sheet; bằng phiên tt1 gọi thẳng lệnh xem trước cho Sổ ĐC với sheet Vụ việc TĐC.
4. Đếm lại tổng số bản ghi Sổ ĐC; lọc Sổ ĐC theo loại Vụ việc nếu có bộ lọc đó.

**Kết quả mong đợi.**

- Form Sổ ĐC chỉ có loại Vụ án (không chọn được Vụ việc).
- Lệnh gọi thẳng bị từ chối với lời nói Sổ đình chỉ chỉ nhận Vụ án.
- Hộp nhập của Sổ ĐC chỉ cho chọn sheet Vụ án ĐC; lệnh xem trước với sheet Vụ việc bị từ chối bằng lời.
- Tổng số bản ghi Sổ ĐC không đổi; không bản ghi Sổ ĐC nào có loại Vụ việc.

**Lỗi mà kịch bản này bắt.** Ràng buộc chỉ ở form, lệnh gọi thẳng tạo được bản ghi đình chỉ Vụ việc.

**Khối tầng sâu chưa khai.** lệnh thêm bản ghi và lệnh nhập là route mới, chưa có địa chỉ


### SDC-08-16 — Rời form đang sửa dở có hỏi lại

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-107 | UX | P1 / S2 | cb1 | web | S-02 | QR-15, QR-11 | không |

**Điều kiện đầu.** Đăng nhập cb1, mở R-TAY-1 ở chế độ Sửa.

**Dữ liệu.** Ghi chú gõ dở: "đang gõ dở".

**Các bước.**

1. Gõ Ghi chú, chưa lưu; bấm mục menu Vụ việc.
2. Ở hộp hỏi chọn ở lại; bấm nút quay lại của trình duyệt.
3. Chọn ở lại; bấm F5 hoặc đóng thẻ.
4. Chọn ở lại; bấm F2 lưu; rồi bấm mục menu Vụ việc.

**Kết quả mong đợi.**

- Ba cách rời (liên kết khác, nút quay lại, tải lại/đóng thẻ) đều có hỏi lại trước khi mất thay đổi.
- Chọn ở lại thì Ghi chú đang gõ còn nguyên.
- Sau khi lưu, rời form không còn bị hỏi.

**Lỗi mà kịch bản này bắt.** Bấm nhầm menu làm mất toàn bộ dữ liệu đang nhập.


### SDC-08-17 — Hết phiên giữa chừng: sau khi đăng nhập lại người dùng về đúng bản ghi đang mở

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-107 | EDGE | P1 / S2 | cb1 | web | S-02 | QR-28, QR-05 | không |

**Điều kiện đầu.** Đăng nhập cb1, đang mở R-DO-1 ở chế độ Chi tiết.

**Dữ liệu.** R-DO-1.

**Các bước.**

1. Làm phiên đăng nhập hết hạn.
2. Bấm sang tab Lịch sử của bản ghi (thao tác cần gọi máy chủ).
3. Đăng nhập lại bằng cb1.

**Kết quả mong đợi.**

- Người dùng được báo bằng lời là phiên đã hết và được đưa tới màn đăng nhập; không thấy trang lỗi trắng.
- Sau khi đăng nhập lại, màn hình mở đúng form của R-DO-1, không phải trang chính.

**Lỗi mà kịch bản này bắt.** Hết phiên đưa người dùng về trang chính, phải tìm lại bản ghi từ đầu.

**Có gieo lỗi / giả lập.** Phải làm phiên đăng nhập hết hạn giữa chừng (xoá hoặc làm hỏng phiên trong trình duyệt); máy chủ vẫn là thật


### SDC-08-18 — Tải lại trang ở bước xem trước nhập: phải chọn tệp lại và được báo rõ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-107 | EDGE | P1 / S2 | tt1 | web | S-05 | QR-15, QR-26 | không |

**Điều kiện đầu.** tt1 đã chọn F-300 và đang ở bảng xem trước, chưa xác nhận. Ghi lại tổng số bản ghi.

**Dữ liệu.** F-300.

**Các bước.**

1. Bấm F5.
2. Đọc màn hình.
3. Đếm tổng số bản ghi; mở Lịch sử nhập.

**Kết quả mong đợi.**

- Sau khi tải lại, bảng xem trước không còn; màn hình báo rõ bằng lời rằng bản xem trước đã mất và phải chọn tệp lại.
- Không dòng nào được ghi; Lịch sử nhập không có lượt mới.
- Chọn lại tệp thì xem trước và nhập được như thường.

**Lỗi mà kịch bản này bắt.** Tải lại trang để lại hộp thoại trống không lời giải thích, hoặc gửi lại lệnh nhập.


### SDC-08-19 — Chính sách đọc áp cho mọi đường đọc: người không đọc được Vụ án gốc không thấy bản ghi ở thẻ đếm, tìm kiếm, tệp xuất, ô chọn, lịch sử, lượt nhập và không nhận chuông

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-111, AC-76 | RED | P1 / S2 | tt1 | web | S-01, S-02, S-05, S-11; M-05 | QR-27, QR-07, QR-26, QR-06 | không |

**Điều kiện đầu.** R-HC-2 là bản ghi Sổ TĐC đang hiệu lực của T1, QĐ "70/QĐ-TĐC" ngày 04/04/2026, gắn một Vụ án hạn chế (gọi là VA-HC-2) mà tt1 và cb1 KHÔNG đọc được, ld đọc được. R-HC-2 được nhập trong lượt Excel L-HC gồm 3 dòng (R-HC-2 và hai bản ghi thường của T1) rồi mới gắn hồ sơ; cán bộ quản lý ghi trên bản ghi là cb1; D = 12/03/2027 nên chạm mốc Đỏ ngày 12/12/2026. Lấy mã và địa chỉ form của R-HC-2 từ phiên ld. Ghi lại số chuông của tt1, cb1.

**Đồng hồ máy chủ thử.** 2026-12-12T07:00:00+07:00 (giờ Việt Nam)

**Dữ liệu.** Số QĐ "70/QĐ-TĐC"; mã của R-HC-2; mã của VA-HC-2. Tệp Excel sheet Vụ án TĐC có một dòng trùng số, ngày QĐ, đơn vị với R-HC-2.

**Các bước.**

1. Đăng nhập ld, mở Sổ tạm đình chỉ lọc mọi trạng thái: chép dòng tổng, số trên thẻ loại Vụ án và trên từng thẻ thống kê; tìm "70/QĐ-TĐC".
2. Đăng nhập tt1, làm đúng các việc đó; tìm thêm theo mã của R-HC-2.
3. tt1 xuất "Danh sách", "Theo mẫu sổ" và "Đầy đủ" không lọc; tìm "70/QĐ-TĐC" trong ba tệp.
4. tt1 bấm "Thêm từ Vụ án", gõ mã của VA-HC-2; mở bộ lọc Lượt nhập; mở "Lịch sử nhập", bấm lượt L-HC.
5. tt1 dán địa chỉ form của R-HC-2 kèm tab Lịch sử; bằng phiên tt1 gọi thẳng máy chủ lệnh lấy lịch sử của R-HC-2.
6. tt1 nhập tệp Excel ở cột Dữ liệu, xem trước; đọc dòng trùng.
7. Chạy bộ phát chuông (đồng hồ 12/12/2026 07:00); đọc chuông của tt1 và cb1.

**Kết quả mong đợi.**

- ld thấy R-HC-2 khi tìm "70/QĐ-TĐC".
- tt1 không tìm ra R-HC-2 bằng số QĐ lẫn bằng mã; dòng tổng, thẻ loại Vụ án và mỗi thẻ thống kê có chứa R-HC-2 ở phía ld đều nhỏ hơn bên tt1 đúng bằng số bản ghi gắn Vụ án mà tt1 không đọc được.
- Cả ba tệp xuất của tt1 không có dòng nào mang "70/QĐ-TĐC".
- Ô chọn "Thêm từ Vụ án" không ra VA-HC-2; bấm lượt L-HC ra đúng hai bản ghi thường, không có R-HC-2.
- Địa chỉ form và lệnh lấy lịch sử của R-HC-2 trả "không tìm thấy", không lộ mã hay nội dung.
- Dòng trùng ở bước xem trước chỉ báo "trùng với một bản ghi anh/chị không xem được" và chỉ có "Bỏ qua".
- Sau lượt phát chuông: tt1 và cb1 không nhận chuông nào về R-HC-2; mã và mức cảnh báo của nó không xuất hiện trong danh sách thông báo của hai người.

**Lỗi mà kịch bản này bắt.** Danh sách lọc đúng nhưng một đường đọc khác (thẻ đếm, tệp xuất đầy đủ, lượt nhập, lịch sử hoặc chuông) vẫn để lộ bản ghi của vụ án hạn chế.

**Khối tầng sâu chưa khai.** access — các route đọc của sổ (danh sách, thẻ đếm, xuất, lịch sử, lượt nhập) là route mới


### SDC-08-20 — `PUT /incidents/:id` gửi kèm các cột do sổ ghi: yêu cầu thành công, ô khác được lưu, các cột ấy giữ giá trị của sổ

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-115 | RED | P1 / S2 | cb1 | api | PUT /incidents/:id; M-01 | QR-05, QR-06 | không |

**Điều kiện đầu.** VV-DO-1 đang Tạm đình chỉ với R-DO-1 đang hiệu lực (ngày hết thời hiệu 14/02/2027): chép số QĐ TĐC, ngày QĐ, lý do, căn cứ, ngày hết thời hiệu, ô rà soát trên form VV-DO-1. Vụ việc gốc của R-PH-1 (đã phục hồi, gọi là VV-P): chép số QĐ phục hồi, ngày phục hồi, kết quả phục hồi.

**Dữ liệu.** Thân cho VV-DO-1: Ghi chú mới "bổ sung biên bản ngày 10/12"; kèm số QĐ TĐC "999/QĐ", ngày QĐ TĐC 01/01/2020, một lý do khác, căn cứ "sửa thử", ngày hết thời hiệu 01/01/2040, đánh dấu đã rà soát. Thân cho VV-P: Ghi chú mới "bổ sung lời khai"; kèm số QĐ phục hồi "999/QĐ-PH", ngày phục hồi 01/01/2020, một kết quả phục hồi khác.

**Các bước.**

1. Bằng phiên cb1, gọi `PUT /incidents/:id` cho VV-DO-1 với thân ở cột Dữ liệu; đọc trả lời.
2. Gọi `PUT /incidents/:id` cho VV-P với thân ở cột Dữ liệu; đọc trả lời.
3. Đăng nhập cb1 trên giao diện, mở form hai Vụ việc.
4. Mở R-DO-1 và R-PH-1, tab Thông tin chung và tab Lịch sử; đọc ô Thời hiệu của R-DO-1 ở danh sách sổ.

**Kết quả mong đợi.**

- Hai lệnh thành công, không báo lỗi về các cột gửi kèm.
- Ghi chú mới của hai Vụ việc được lưu.
- Trên VV-DO-1: số QĐ TĐC, ngày QĐ, lý do, căn cứ, ngày hết thời hiệu, ô rà soát đúng như bản chép; không ô nào mang "999/QĐ", 01/01/2020 hay 01/01/2040.
- Trên VV-P: số QĐ phục hồi, ngày phục hồi, kết quả phục hồi đúng như bản chép.
- R-DO-1 và R-PH-1 không đổi; ô Thời hiệu của R-DO-1 ở danh sách sổ vẫn 14/02/2027; tab Lịch sử của hai bản ghi không có dòng mới.

**Lỗi mà kịch bản này bắt.** Form cũ hoặc ứng dụng khác gửi lại cả bản ghi Vụ việc làm ghi đè số quyết định và thời hiệu mà sổ đang giữ.


### SDC-08-21 — Cổng kiểm chỗ ghi `status` của Vụ việc và Vụ án: đỏ khi có chỗ ghi ngoài danh sách cho phép hoặc số đếm lệch, không xanh khi tìm thấy 0 chỗ ghi

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-116 | RED | P1 / S2 | qt | cli | cổng kiểm của dự án | QR-05 | không |

**Điều kiện đầu.** Một bản sao làm việc tạm của kho mã ở đúng phiên bản đang nghiệm thu.

**Dữ liệu.** Bốn lần gieo, mỗi lần trên bản sao sạch: (1) thêm vào một tệp dịch vụ ngoài danh sách cho phép một lệnh ghi `status` của Vụ việc; (2) thêm tương tự một lệnh ghi `status` của Vụ án; (3) thêm một lệnh ghi `status` nữa vào một tệp ĐÃ có trong danh sách cho phép (số đếm lệch); (4) trỏ cổng vào một thư mục rỗng để nó tìm thấy 0 chỗ ghi.

**Các bước.**

1. Chạy cổng kiểm trên bản sao chưa sửa; đọc danh sách chỗ ghi và số đếm nó in ra.
2. Lần lượt làm từng lần gieo (1) đến (4), mỗi lần chạy lại cổng rồi bỏ thay đổi.
3. Chạy ca gieo lỗi đi kèm cổng (ca kiểm của chính cổng).
4. Bỏ mọi thay đổi, chạy lại cổng.

**Kết quả mong đợi.**

- Bản sao chưa sửa: cổng xanh và in ra số chỗ ghi `status` của Vụ việc và của Vụ án, mỗi số lớn hơn 0 và bằng số ghim trong danh sách cho phép.
- Gieo (1) và (2): cổng đỏ, lời báo nêu tên tệp của chỗ ghi ngoài danh sách.
- Gieo (3): cổng đỏ, lời báo nêu tệp có số đếm lệch, kèm số tìm thấy và số ghim.
- Gieo (4): cổng đỏ (không xanh) với lời nói không tìm thấy chỗ ghi nào.
- Ca gieo lỗi của cổng chạy và đạt; sau khi bỏ mọi thay đổi cổng xanh lại.

**Lỗi mà kịch bản này bắt.** Bộ dò của cổng đọc sai thư mục nên tìm thấy 0 chỗ ghi và báo xanh, để một đường ghi trạng thái mới lọt qua sổ.

**Ghi chú.** Chạy trên một bản sao làm việc tạm, không sửa kho mã chính.


### SDC-08-22 — Cơ sở dữ liệu tự từ chối bản ghi "Đang hiệu lực" thứ hai, loại hồ sơ không khớp khoá hồ sơ gốc, và lệnh tạo thứ hai mang cùng khoá yêu cầu

| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-120 | RED | P1 / S2 | qt | api | mục 7.1; L1; L3 | QR-05, QR-03 | không |

**Điều kiện đầu.** Cơ sở dữ liệu thử đã nạp bộ mẫu. VV-DO-1 có R-DO-1 đang hiệu lực ở Sổ TĐC; VA-2BC có R-VA-2BC đang hiệu lực ở Sổ TĐC. Ghi lại tổng số bản ghi của hai sổ.

**Dữ liệu.** Lượt 1: chèn thẳng một bản ghi "Đang hiệu lực" thứ hai ở Sổ TĐC gắn VV-DO-1. Lượt 2: tương tự gắn VA-2BC. Lượt 3: chèn bản ghi loại Vụ việc mà khoá hồ sơ gốc trỏ tới VA-2BC. Lượt 4: chèn bản ghi loại Vụ án mà khoá hồ sơ gốc trỏ tới VV-DO-1. Đối chứng: chèn thẳng một bản ghi "Đã phục hồi" gắn VV-DO-1 rồi xoá nó. Lượt 5: bằng phiên cb1 gửi hai lần lệnh thêm bản ghi nhập tay hợp lệ (QĐ "411/QĐ" ngày 09/12/2026, T1) với cùng một khoá yêu cầu; rồi chèn thẳng một dòng thứ hai mang cùng khoá yêu cầu đó.

**Các bước.**

1. Chạy lượt 1 và lượt 2; đọc lỗi cơ sở dữ liệu trả về.
2. Chạy lượt 3 và lượt 4; đọc lỗi.
3. Chạy lượt đối chứng.
4. Chạy lượt 5; lọc Sổ tạm đình chỉ theo số QĐ "411/QĐ".
5. Đếm tổng số bản ghi của hai sổ; lọc sổ theo hồ sơ gốc VV-DO-1 và VA-2BC.

**Kết quả mong đợi.**

- Lượt 1 và 2: cơ sở dữ liệu từ chối bằng lỗi vi phạm chỉ mục duy nhất; hai lượt bị chặn bởi hai chỉ mục khác nhau (một cho Vụ việc, một cho Vụ án).
- Lượt 3 và 4: cơ sở dữ liệu từ chối bằng lỗi vi phạm ràng buộc loại hồ sơ khớp khoá hồ sơ gốc.
- Lượt đối chứng chèn được (bản ghi đã kết thúc không bị chỉ mục chặn), chứng tỏ các lượt trên bị từ chối đúng vì ràng buộc đang kiểm.
- Lượt 5: sổ chỉ có một bản ghi QĐ "411/QĐ" sau hai lần gửi; dòng chèn thẳng mang cùng khoá yêu cầu bị cơ sở dữ liệu từ chối.
- Tổng số bản ghi tăng đúng 1 (bản ghi "411/QĐ"); VV-DO-1 và VA-2BC mỗi hồ sơ vẫn chỉ có một bản ghi đang hiệu lực.

**Lỗi mà kịch bản này bắt.** Ràng buộc "một bản ghi hiệu lực" chỉ nằm trong mã dịch vụ, nên hai yêu cầu đồng thời hoặc một lệnh sửa dữ liệu tay tạo được bản ghi thứ hai.

**Khối tầng sâu chưa khai.** db_assert — tên bảng, hai chỉ mục duy nhất và ràng buộc loại hồ sơ là chi tiết triển khai; khai khi lược đồ có

**Ghi chú.** Ca kiểm trên PostgreSQL thật: các lượt 1–4 và lượt đối chứng ghi thẳng vào cơ sở dữ liệu thử, bỏ qua lớp dịch vụ, để chứng minh chính cơ sở dữ liệu từ chối.

