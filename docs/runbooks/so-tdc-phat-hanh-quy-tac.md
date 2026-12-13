# Phát hành phiên bản quy tắc cho hai hành động của Sổ TĐC / Sổ ĐC

Bước triển khai bắt buộc (NF-05, BR-42, AC-113). **Trước khi làm xong bước này, hai hành động sau chưa dùng được trên
production (G-29):**

| Mã | Tên trên màn hình | Từ trạng thái | Sang |
| --- | --- | --- | --- |
| `RESTORE_DISCONTINUED` | Phục hồi vụ án từ vụ án đình chỉ | Đình chỉ | Đang điều tra, giai đoạn phục hồi |
| `DISCONTINUE_SUSPENDED` | Đình chỉ vụ án tạm đình chỉ (căn cứ khác thời hiệu) | Tạm đình chỉ | Đình chỉ |

Trong lúc chưa phát hành: trên form Vụ án, nút của hành động bị vô hiệu kèm lời "Chưa dùng được: phiên bản quy tắc chứa
hành động này chưa được phát hành"; lệnh gọi thẳng API bị từ chối HTTP 400 mã `ACTION_NOT_IN_PUBLISHED_RULE`; không dự
thảo nào được tạo. Deploy không tự phát hành gì.

## 1. Điều kiện

- Công tắc `CASE_GOVERNANCE_V1` đang bật.
- **Hai người khác nhau**, tài khoản nội bộ. Quyền `CaseGovernance` không tự có theo vai trò ADMIN, phải được cấp riêng:
  - Người soạn: `operate:CaseGovernance`.
  - Người thẩm định và công bố (không phải người soạn): `review:CaseGovernance` và `publish:CaseGovernance` (có thể chia
    cho người thứ hai và người thứ ba).
  - Cả hai cần `read:Case` để mở màn hình.
- Đã có nguồn pháp lý của từng hành động: văn bản, điều khoản, URL `https://`, thẩm quyền, khoảng hiệu lực. Không dùng
  nguồn thử.
- Đã sao lưu CSDL. **Phiên bản đã công bố không sửa và không gỡ được**; muốn đổi nội dung thì công bố phiên bản mới.

## 2. Soạn phiên bản mới (người soạn)

1. Mở `/cases/governance/configuration`, thẻ **Quy tắc nghiệp vụ**.
2. Ở **Phiên bản cấu hình cần xem**, chọn phiên bản đã công bố đang dùng, rồi bấm **Tạo bản thay thế từ phiên bản này**.
   Mã cấu hình và các thao tác cũ được giữ nguyên. Chưa có phiên bản nào thì điền từ đầu.
3. Đặt **Có hiệu lực từ**. Hành động mới chỉ nhận quyết định có **Ngày có hiệu lực** nằm trong khoảng hiệu lực của phiên
   bản, nên ngày này phải không muộn hơn quyết định sớm nhất sẽ được ghi qua hai hành động.
4. **Thêm thao tác quy tắc** cho `Phục hồi vụ án từ vụ án đình chỉ`:
   - Nguồn pháp lý của hành động.
   - **Thời hạn, cách xử lý**: "Tính từ dữ kiện thực tế đã thẩm định", **giai đoạn** `RESTORED`. Chép mốc, đường dẫn mức
     nghiêm trọng, các kỳ thời hạn và lịch làm việc theo `RESTORE_SUSPENDED` của cùng phiên bản, sau khi người có thẩm
     quyền xác nhận áp dụng được. Thiếu phần này thì **Kiểm tra cấu hình** báo lỗi.
5. **Thêm thao tác quy tắc** cho `Đình chỉ vụ án tạm đình chỉ (căn cứ khác thời hiệu)`: nguồn pháp lý; thời hạn để
   "Giữ thời hạn hiện tại".
6. **Lưu dự thảo cấu hình**, rồi **Kiểm tra cấu hình**.

## 3. Thẩm định và công bố (người thứ hai)

1. Đăng nhập tài khoản khác người soạn, mở đúng phiên bản vừa soạn.
2. Đối chiếu nội dung và nguồn pháp lý, bấm **Thẩm định độc lập cấu hình**.
3. Bấm **Công bố bản đã thẩm định**.

Người soạn tự thẩm định hoặc tự công bố bị hệ thống từ chối.

## 4. Kiểm sau khi công bố

Kiểm bằng một Vụ án đã nhận quản trị (chỉ đọc, không trình gì):

1. Mở một Vụ án đang **Tạm đình chỉ**: nút `Đình chỉ vụ án tạm đình chỉ (căn cứ khác thời hiệu)` bấm được, không còn lời
   "Chưa dùng được". Mở một Vụ án đang **Đình chỉ**: tương tự với nút `Phục hồi vụ án từ vụ án đình chỉ`.
2. Hoặc gọi `GET /api/v1/cases/{id}/actions/capabilities` (phiên đã đăng nhập). Ở hai mục `RESTORE_DISCONTINUED` và
   `DISCONTINUE_SUSPENDED`:
   - `reasons` **không** còn `ACTION_NOT_IN_PUBLISHED_RULE`;
   - `ruleVersionIds` có mã phiên bản vừa công bố.

   Lý do khác (ví dụ `SOURCE_STATUS_MISMATCH` khi Vụ án không ở trạng thái nguồn) là bình thường.

Nếu còn `ACTION_NOT_IN_PUBLISHED_RULE`: phiên bản chưa ở trạng thái "Đã công bố", không chứa đúng mã, hoặc ngày đang xét
(tham số `asOf`, mặc định hôm nay) nằm ngoài khoảng hiệu lực của phiên bản.

## 5. Đường lùi

Không có thao tác gỡ công bố. Phát hiện nội dung sai thì soạn, thẩm định và công bố phiên bản mới; trong lúc đó không
trình hai hành động này. Phiên bản cũ vẫn còn trong danh sách chọn **Phiên bản quy tắc đã công bố** của form Vụ án, nên
báo người lập chọn đúng phiên bản mới.
