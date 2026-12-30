# Research (30–31/12/2026)

| Sản phẩm | Cách làm | Nguồn |
| --- | --- | --- |
| ServiceNow | "Work notes" là trường nhật ký: mỗi lần lưu là một dòng riêng trong bảng nhật ký, không ghi đè; người dùng ITIL mới ghi được | https://www.servicenow.com/docs/r/washingtondc/platform-administration/c_JournalFields.html |
| Salesforce Service Cloud | Ghi chú hồ sơ (CaseComment) là bản ghi con; người không đủ quyền không xoá được; quyền trên hồ sơ có mức Read và Edit | https://developer.salesforce.com/docs/platform/object-reference/references/standard-objects/object-casecomment.html · https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/api/sforce_api_objects_caseshare.htm |
| VNPT iOffice 5.0 | Phân quyền theo từng người dùng, lưu vết mọi thao tác, giao việc theo cơ cấu tổ chức, cảnh báo việc đến hạn | https://dti.angiang.gov.vn/sites/default/files/2025-02/TLHN/TL/Tham%20luan-trien%20khai%20he%20thong%20QLVB-iOffice%205.0-VNPT.pdf |
| Phần mềm QLVB tỉnh Phú Thọ | "Xử lý chính" trực tiếp xử lý; "đồng xử lý" chỉ góp ý | https://sokhoahoccongnghe.phutho.gov.vn/Uploads/files/phu%20luc%203_%20qlvbdh-lanhdao.pdf |

Không tìm được nguồn xác nhận iOffice cho đơn vị cập nhật kết quả nhiều lần kèm lịch sử.

**Thực hành chung:** kết quả là nhật ký chỉ thêm; quyền trên hồ sơ tách mức xem và mức sửa; đơn vị xử lý chỉ thấy việc của mình; quản trị cấp ngoại lệ theo đơn vị.

| Nghiệp vụ thị trường có | Đã nêu chưa | Đề xuất | Lý do |
| --- | --- | --- | --- |
| Nhật ký kết quả chỉ thêm | Có | Đưa vào | Yêu cầu 2 |
| Ghi người nhập ở mỗi dòng | Chưa | Đưa vào | Tài khoản dùng chung nên cần truy vết |
| Mức Xem / Cập nhật theo đơn vị | Có | Đưa vào | Yêu cầu 4 |
| Tệp kèm kết quả | Có sẵn | Giữ, siết xoá tệp người khác | Bảo toàn bằng chứng |
| Quyền cấp có ngày hết hạn | Chưa | Để sau | Bảng dữ liệu đã có cột; chủ dự án chưa cần |
| Thông báo khi đơn vị nộp kết quả | Chưa | Để sau | Chủ dự án để ngoài phạm vi |
| Nhắc đơn vị chưa báo cáo | Chưa | Để sau | Như trên |
| Xử lý chính / phối hợp nhiều đơn vị | Chưa | Để sau | Form chỉ có một đơn vị xử lý |

Không có tích hợp với hệ thống ngoài nên không làm bản thử trong `spikes/`.
