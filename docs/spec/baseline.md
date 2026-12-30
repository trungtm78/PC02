# Đường cơ sở (31/12/2026)

Đo hành vi hiện tại qua HTTP trên mã `29205033` (đúng bản production), CSDL thử `pc02_uat_don_vi_base`, chế độ ENFORCE. Chỉ báo cáo, không sửa mã. Không chạm production.

```
node uat/run/don-vi-baseline/prepare-db.cjs
node uat/run/don-vi-baseline/baseline.cjs      # ~30 giây, mã thoát 1 nếu có AC-R hỏng
```

| AC | Kết quả | Quan sát |
| --- | --- | --- |
| AC-R01 | đạt | Tổ 2 – Đội 1 tạo đơn; Tổ 2 và Đội 1 mỗi bên sửa 59 ô, đọc lại đúng (mẫu quyền mặc định của mã; xem as-is về mẫu trên production). Tổ 1, Tổ 3 chưa chạy |
| AC-R02 | đạt | ADMIN thấy 12/12 đơn, sửa được đơn không đơn vị |
| AC-R03 | đạt | Đội 4 thấy, sửa vụ việc, vụ án của mình; của Tổ 7 bị 403 |
| AC-R04 | đạt | 45 phép tìm/lọc, 8 cột sắp xếp hai chiều, Excel 50 cột; ảnh chụp `r04-snapshot.json` |
| AC-R05 | đạt | Ghi đè, bản cũ 409, xoá trắng được; popup chưa bấm thử trên trình duyệt |
| AC-R06 | đạt | Nháp, trình, duyệt, phiếu; chữ trên phiếu khớp `r06-slip.txt` |
| AC-R07 | đạt | Đơn vị in đúng; không mẫu dựng sẵn nào in kết quả, đo bằng mẫu thử tải lên |
| AC-R08 | đạt | Có hiệu lực sau 0,9–2,9 giây |
| AC-R09 | đạt | Xem được qua bước quy trình, sửa 403 |
| AC-R10 | đạt | Tải lên, xem, tải về, xoá với hai loại tệp |
| AC-01, 05, 07, 12, 24, 31, 46, 48 | không đạt, đúng kỳ vọng | Hành vi mới chưa có |

Không chạy: xoá hàng loạt và chuyển thành vụ án của AC-07; giao diện; các AC mới còn lại.

Lỗi có sẵn thấy khi đo: `/documents` lưu tên tệp tiếng Việt bị vỡ mã; API đơn thư giới hạn kết quả 2.000 ký tự; `tools/uat-so-tdc/seed.cjs` dựng CSDL thiếu cột sinh `sortReceivedDate` (bộ UAT mới phải dựng bằng migration thật).
