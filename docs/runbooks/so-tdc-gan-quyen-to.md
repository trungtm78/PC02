# Gán quyền của Sổ TĐC / Sổ ĐC cho tổ

Bước sau khi triển khai. Khi deploy chỉ ADMIN có quyền của hai sổ; cán bộ và tổ trưởng chưa thấy menu.

## Điều phải biết trước khi bấm

**Một tổ chỉ nhận một mẫu quyền cho thành viên và một mẫu cho tổ trưởng.** Hai mẫu dựng sẵn "Sổ: cán bộ" và "Sổ: tổ
trưởng" chỉ gồm quyền của hai sổ. Chọn thẳng một trong hai làm mẫu của một tổ đang làm việc là **thay** mẫu cũ: cả tổ
mất quyền Đơn thư, Vụ việc, Vụ án (màn hình trả lỗi 403) ngay khi lưu. Màn hình cho lưu mà không bắt xem trước.

Chỉ gán thẳng hai mẫu này cho tổ mới, chưa làm gì ngoài hai sổ.

## Cách làm cho tổ đang làm việc

Chọn một trong hai cách.

### Cách 1: sao chép mẫu đang dùng (nên dùng khi nhiều tổ chung một mẫu)

1. Phân quyền, thẻ **Mẫu quyền**: ở mẫu tổ đang dùng, bấm **Sao chép**, đặt tên, ví dụ "Cán bộ + Sổ".
2. Thêm vào bản sao các quyền của "Sổ: cán bộ", đúng mức phạm vi của mẫu đó.
3. Làm tương tự một bản cho tổ trưởng, thêm quyền của "Sổ: tổ trưởng".
4. Thẻ **Quyền theo tổ**: chọn hai bản sao làm mẫu thành viên và mẫu tổ trưởng.

### Cách 2: thêm ngoại lệ ở tổ

Giữ nguyên mẫu của tổ, ở thẻ **Quyền theo tổ** bấm **+ Thêm ngoại lệ** cho từng quyền của sổ (cho tất cả, hoặc chỉ tổ trưởng).

## Trước khi lưu

Bấm **Xem trước thay đổi** ở thẻ **Quyền theo tổ**. Danh sách không được có dòng mất quyền nào. Có dòng mất quyền thì đừng lưu.

## Sau khi lưu

Phân quyền, thẻ **Tra cứu quyền**: chọn một cán bộ của tổ, kiểm thấy cả quyền cũ lẫn "Sổ TĐC · Xem". Rồi đăng nhập bằng tài khoản
đó, mở danh sách Vụ việc và Sổ Tạm đình chỉ.
