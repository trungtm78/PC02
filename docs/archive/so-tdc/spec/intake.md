# Vòng hỏi đầu vào (11/12/2026)

## Yêu cầu của chủ dự án (nguyên văn rút gọn)
Phân tích mã nguồn hiện tại và tệp `docs/Requirements/Mẫu Module quản lý Tạm đình chỉ.xlsx`; cần thì sửa chức năng cũ; mọi xử lý đồng nhất với danh sách, tạo mới/cập nhật của Đơn thư.
1. Quản lý TĐC (Vụ việc + Vụ án): nguồn dữ liệu (a) nhập Excel, (b) chuyển từ Vụ việc/Vụ án, (c) nhập trực tiếp; trường thông tin theo tệp Excel; phục hồi từ TĐC về trạng thái trước để xử lý tiếp; chọn loại vụ việc để tính kỳ hạn hiệu lực, có cảnh báo; lưu thành dữ liệu để giữ lịch sử.
2. Đình chỉ, tương tự: nguồn (a) Vụ án, (b) nhập tệp, (c) nhập trực tiếp; phục hồi từ ĐC; chọn loại vụ án để tính kỳ hạn, có cảnh báo; lưu lịch sử.

## Câu hỏi và trả lời
Chủ dự án trả lời trực tiếp bốn câu (A1, B3, C1, A3); các câu khác không sửa nên theo phương án khuyên (★).

| Mã | Câu hỏi | Chốt | Nguồn |
| --- | --- | --- | --- |
| A1 | Một dòng sổ là gì | Bản ghi riêng cho mỗi lần TĐC/ĐC, có lịch sử; gắn Vụ việc/Vụ án khi có; dòng nhập Excel/nhập tay chưa có hồ sơ gốc vẫn lưu, gắn sau | chủ dự án |
| A2 | Vụ án nhiều bị can | Một bản ghi TĐC vụ án chứa danh sách bị can (QĐ khởi tố, QĐ TĐC, họ tên, năm sinh) | ★ |
| A3 | Dữ liệu TĐC/ĐC đang có | Nạp vào sổ mới bằng công cụ chạy thử trước, chủ dự án duyệt số liệu rồi mới ghi | chủ dự án |
| A4 | Tội danh | Chọn từ danh mục điều luật (như Đơn thư); tên viết tắt suy ra | ★ |
| A5 | Tình trạng hồ sơ, Kết quả giải quyết | Danh mục quản trị sửa được, nạp sẵn giá trị trong tệp mẫu | ★ |
| B1 | Chuyển từ Vụ việc/Vụ án | Nút TĐC/ĐC trên hồ sơ đổi trạng thái và tạo bản ghi sổ trong một giao dịch | ★ |
| B2 | Một cửa ghi | Mọi đường TĐC/ĐC/phục hồi hiện có đi qua module mới | ★ |
| B3 | Phục hồi về đâu | Về đúng trạng thái trước khi TĐC/ĐC, kèm QĐ phục hồi; lịch sử ghi mốc Phục hồi | chủ dự án |
| B4 | Bản ghi sổ sau phục hồi | Đóng với kết quả "Đã phục hồi", giữ làm lịch sử; TĐC lại tạo bản ghi mới | ★ |
| B5 | Bản ghi không có hồ sơ gốc khi phục hồi | Hỏi tạo Vụ việc/Vụ án mới từ dữ liệu sổ | ★ |
| B6 | Đình chỉ Vụ việc | Sổ ĐC chỉ cho Vụ án | ★ |
| B7 | Hết thời hiệu | Chỉ cảnh báo; cán bộ ghi nhận QĐ mới chuyển trạng thái | ★ |
| C1 | Mốc tính thời hiệu | Ngày xảy ra; thiếu thì ngày tiếp nhận, gắn nhãn "tạm tính" | chủ dự án |
| C2 | Phân loại tội phạm cho Vụ việc | Thêm trường vào Vụ việc và bản ghi sổ, gợi ý theo điều luật, sửa được | ★ |
| C3 | Ngoại lệ thời hiệu | Tự tính, sửa tay kèm lý do, có ô "không áp dụng thời hiệu" | ★ |
| C4 | Ngưỡng cảnh báo | 12 / 6 / 3 tháng và "đã hết"; quản trị sửa được; cột màu + chuông cho cán bộ quản lý và tổ trưởng | ★ |
| C5 | Rà soát định kỳ | Nút "Ghi nhận rà soát", có lịch sử, cảnh báo quá kỳ | ★ |
| D1 | Dòng Excel trùng | Báo trùng ở bước xem trước, người nhập chọn bỏ qua hay cập nhật từng dòng | ★ |
| D2 | Dòng Excel lỗi | Có lỗi chặn thì không ghi dòng nào; cảnh báo vẫn ghi được | ★ |
| D3 | Định dạng tệp | Đúng bố cục tệp mẫu, kể cả ô gộp "số ↵ ngày", ngày dạng chữ; có tệp mẫu tải về; sheet ĐC dựng theo sheet Vụ án TĐC | ★ |
| D4 | Tên tổ/cán bộ không khớp | Lỗi dòng | ★ |
| E1 | Quyền | Hai tài nguyên mới (Sổ TĐC, Sổ ĐC): xem/thêm/sửa/xoá/nhập Excel/phục hồi; phạm vi theo tổ; ban đầu chỉ ADMIN | ★ |
| E2 | Xoá | Nhập tay chưa gắn hồ sơ: xoá được; đã gắn hoặc đã phục hồi: lưu trữ; ADMIN xoá kèm gõ lại mã | ★ |
| E3 | Menu | Nhóm "Tạm đình chỉ – Đình chỉ" dưới Vụ án; công tắc tắt tới khi UAT xong | ★ |
| E4 | Hành vi cũ | Báo cáo TĐC + Phụ lục 1–6 giữ đúng số; được sửa các chỗ lệch 1, 2, 3, 5, 6, 7 của hiện trạng | ★ |
| E5 | Ngoài phạm vi | App điện thoại; kết nối phần mềm VKS; in QĐ TĐC/ĐC ra Word | ★ |
| E6 | Quy mô | Vài nghìn bản ghi | ★ |

## Việc còn chờ chủ dự án
- Tệp mẫu Đình chỉ (chưa có; dựng theo sheet Vụ án TĐC nếu không gửi).
- Xác nhận TTLT 01/2026 có thay đổi gì với TĐC/ĐC không.

## Chỉ đạo thêm trong lượt chạy đặc tả (11/12/2026)
| Mã | Chỉ đạo | Chốt |
| --- | --- | --- |
| F1 | "Các chức năng list, select thì dùng smart select (FKSelect), không dùng list" | Mọi ô chọn một giá trị từ một tập (danh mục, tổ, cán bộ, tội danh, phân loại, hồ sơ gốc, bộ lọc) dùng `FKSelect` gõ-để-tìm; không dùng `<select>` thường |
