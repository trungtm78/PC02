# Bộ dữ liệu mẫu cho UAT Sổ Tạm đình chỉ / Đình chỉ

Nguồn: `docs/spec/SPEC.md` mục 7.3. Tệp này chỉ **đặt tên** cho các dòng mà kịch bản nhắc tới, để người chạy và máy chạy
cùng trỏ vào một bản ghi. Số lượng, đặc điểm của cả bộ giữ đúng mục 7.3 (420 + 180 + 60 bản ghi, mỗi trạng thái ≥ 15,
mỗi mức cảnh báo ≥ 10, 100 Vụ việc và 40 Vụ án gốc trong đó 6 Vụ án hạn chế, nội dung 1.500 ký tự, họ tên 60 ký tự).

**Ngày chuẩn của bộ mẫu: 11/12/2026, 09:00 giờ Việt Nam.** Kịch bản phụ thuộc ngày ghi rõ giờ đồng hồ máy chủ thử phải đặt;
kịch bản không ghi thì chạy ở ngày chuẩn. Các ca ranh giới dùng đồng hồ giả theo AC-49.

Mặc định của môi trường thử: công tắc của hai sổ **bật**; mọi Vụ án của bộ mẫu **đã nhận quản trị** (như production), trừ Vụ án
mà kịch bản ghi rõ là "chưa nhận quản trị" (dữ liệu gieo riêng cho kịch bản đó); phiên bản quy tắc chứa `RESTORE_DISCONTINUED` và
`DISCONTINUE_SUSPENDED` **đã phát hành** (trừ SDC-03-28, kịch bản kiểm chính bước phát hành); ngưỡng cảnh báo 12/6/3 tháng;
số năm thời hiệu 5/10/15/20; kỳ rà soát 1 tháng; nhắc lại "đã hết" 7 ngày; thời hạn huỷ 7 ngày. Hạn giải quyết sau phục hồi không
phải cài đặt của sổ: lấy 30 ngày từ quy tắc hạn có phiên bản `THOI_HAN_PHUC_HOI`.

## Tổ

| Nhãn | Tên | Ghi chú |
| --- | --- | --- |
| T1 | Tổ công tác Số 1 | tổ chính của các kịch bản |
| T1N | Nhóm 1 thuộc Tổ công tác Số 1 | tổ con của T1 |
| T2 | Tổ công tác Số 2 | tổ "khác" để kiểm ranh giới phạm vi |
| T10 | Tổ công tác Số 10 | tổ mới, chưa có bản ghi sổ nào, chưa được gán mẫu quyền của sổ |

## Tài khoản (8)

Mật khẩu và token không nằm trong kho mã; người chạy cấp qua biến môi trường theo tên vai.

| Nhãn | Vai | Tổ | Quyền của sổ |
| --- | --- | --- | --- |
| cb1 | Cán bộ quản lý hồ sơ, là ĐTV của các hồ sơ gốc mẫu của T1 | T1 | mẫu "Sổ: cán bộ" |
| cb2 | Cán bộ quản lý hồ sơ | T2 | mẫu "Sổ: cán bộ" |
| tt1 | Tổ trưởng (được đánh dấu tổ trưởng), có quyền duyệt và thực thi hành động pháp lý của Vụ án thuộc T1 | T1 | mẫu "Sổ: tổ trưởng" |
| tt2 | Tổ trưởng (được đánh dấu tổ trưởng) | T2 | mẫu "Sổ: tổ trưởng" |
| ld | Lãnh đạo | không thuộc tổ nào trong bốn tổ | mẫu Lãnh đạo, xem Toàn bộ |
| qt | Quản trị (ADMIN) | | mọi quyền |
| kq | Người không có quyền của sổ (vẫn có quyền xem, sửa Vụ việc của tổ mình) | T10 | không |
| ht | Người thuộc hai tổ | T1 và T2 | mẫu "Sổ: cán bộ" ở cả hai tổ |

## Bản ghi sổ được đặt tên

Cột "Thời hiệu ở ngày chuẩn" là kết quả tính tay theo BR-08 và BR-10, không lấy từ phần mềm.

| Nhãn | Sổ / loại | Đơn vị, cán bộ | Hồ sơ gốc | Phân loại, mốc | Ngày hết thời hiệu D | Thời hiệu ở ngày chuẩn | Ghi chú |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R-DO-1 | TĐC / Vụ việc | T1, cb1 | Vụ việc VV-DO-1, trạng thái trước Đang xác minh | Nghiêm trọng, xảy ra 14/02/2017 | 14/02/2027 | Đỏ · còn 2 tháng 3 ngày | vừa sang Đỏ trong lượt tính gần nhất |
| R-DO-2 | TĐC / Vụ việc | T1, cb1 | Vụ việc VV-DO-2, trạng thái trước Đã phân công, ĐTV cb1 | Ít nghiêm trọng, xảy ra 20/01/2022 | 20/01/2027 | Đỏ · còn 1 tháng 9 ngày | vừa sang Đỏ trong lượt tính gần nhất |
| R-VANG | TĐC / Vụ việc | T1, cb1 | có | Ít nghiêm trọng, xảy ra 20/04/2022 | 20/04/2027 | Vàng | |
| R-XANH | TĐC / Vụ việc | T1, cb1 | có | Ít nghiêm trọng, xảy ra 15/08/2022 | 15/08/2027 | Xanh | dùng cho ca đổi ngưỡng |
| R-KHONG-MAU | TĐC / Vụ việc | T1, cb1 | có | Nghiêm trọng, xảy ra 08/03/2018 | 08/03/2028 | không màu | |
| R-HET-1 | TĐC / Vụ việc | T1, cb1 | Vụ việc VV-HET-1 | Ít nghiêm trọng, xảy ra 29/11/2021 | 29/11/2026 | Đã hết 12 ngày | |
| R-HET-VA | TĐC / Vụ án | T1, cb1 | Vụ án VA-HET | Ít nghiêm trọng, xảy ra 01/06/2021 | 01/06/2026 | Đã hết | 1 bị can |
| R-1999 | TĐC / Vụ việc | T1, chưa gán cán bộ (tên chữ "Trần Văn Cũ") | chưa gắn | Ít nghiêm trọng, xảy ra 01/03/1999 | 01/03/2004 | Đã hết (hơn 22 năm) | QĐ số "1949A/QĐ-ĐTTH" ngày 26/07/1999, nguồn Excel |
| R-TAM | TĐC / Vụ việc | T1, cb1 | chưa gắn | Nghiêm trọng, không có ngày xảy ra, tiếp nhận 20/05/2019 | 20/05/2029 | Tạm tính, không màu | |
| R-KAD | TĐC / Vụ việc | T1, cb1 | có | đã đánh dấu Không áp dụng thời hiệu | | Không áp dụng | |
| R-CDL | TĐC / Vụ việc | T1, cb1 | Vụ việc VV-CDL | không có phân loại | | Chưa đủ dữ liệu | |
| R-TAY-1 | TĐC / Vụ việc | T1, cb1 | chưa gắn, chưa từng gắn | Nghiêm trọng, xảy ra 10/10/2020 | 10/10/2030 | không màu | nguồn Nhập tay; QĐ "22/QĐ" ngày 03/03/2026; 2 dòng rà soát |
| R-XL-VA | TĐC / Vụ án | T1, cb1 | chưa gắn | Rất nghiêm trọng, xảy ra 15/06/2015 | 15/06/2030 | không màu | nguồn Excel; 3 bị can; 1 dòng rà soát |
| R-VA-2BC | TĐC / Vụ án | T1, cb1 | Vụ án VA-2BC (trước: Đang điều tra, giai đoạn ban đầu) | Nghiêm trọng, xảy ra 05/05/2020 | 05/05/2030 | không màu | 2 bị can |
| R-VA-0BC | TĐC / Vụ án | T1, cb1 | Vụ án VA-0BC | Nghiêm trọng | | không màu | không có bị can |
| R-KHONG-RO | TĐC / Vụ việc | T1, cb1 | Vụ việc VV-KHONG-RO (có ĐTV) | | | | nguồn Dữ liệu cũ, không rõ trạng thái trước |
| R-PH-1 | TĐC / Vụ việc | T1, cb1 | Vụ việc đã về Đang xác minh | | | | Đã phục hồi ngày 08/12/2026 (QĐ phục hồi 08/12/2026) |
| R-PH-CU | TĐC / Vụ việc | T1, cb1 | có | | | | Đã phục hồi ngày 01/11/2026 |
| R-HTH | TĐC / Vụ việc | T1, cb1 | có | | | | trạng thái Hết thời hiệu |
| R-CDC | TĐC / Vụ án | T1, cb1 | có | | | | trạng thái Chuyển đình chỉ, nối với R-DC-TU-TDC |
| R-GOP | TĐC / Vụ việc | T1, cb1 | | | | | trạng thái Đã gộp |
| R-LT | TĐC / Vụ việc | T1, cb1 | | | | | Đã phục hồi và đang Lưu trữ |
| R-QH-01 … R-QH-12 | TĐC / Vụ việc | T1 | có | | | | 12 bản ghi quá kỳ rà soát của T1 (không bản ghi nào khác của T1 quá kỳ) |
| R-T1N | TĐC / Vụ việc | T1N, cán bộ của T1N | có | | | | bản ghi của tổ con; T1N có đúng 5 bản ghi sổ |
| R-T2-1 | TĐC / Vụ việc | T2, cb2 | có | | | | QĐ số "88/QĐ-T2" ngày 05/05/2026; nội dung có cụm "kho hàng Bình Tân" |
| R-HC | TĐC / Vụ án | T1, cb1 | Vụ án hạn chế VA-HC mà cb1 không đọc được, tt1 đọc được | Ít nghiêm trọng, xảy ra 12/03/2022 | 12/03/2027 | Vàng (sang Đỏ ngày 12/12/2026) | |
| R-HC-2 | TĐC / Vụ án | T1, cb1 | Vụ án hạn chế thứ hai mà cả cb1 lẫn tt1 không đọc được | | | | QĐ "70/QĐ-TĐC" ngày 04/04/2026 |
| R-LECH | TĐC / Vụ việc | T1, cb1 | một Vụ việc đã ở "Đã giải quyết" (dữ liệu lệch) | | | | đang hiệu lực, mang cờ "Lệch với hồ sơ gốc" |
| R-KHONG-TO | TĐC / Vụ việc | chưa có đơn vị lưu giữ | có | | | | nguồn Dữ liệu cũ |
| R-DC-1 | ĐC / Vụ án | T1, cb1 | Vụ án VA-DC-1 đang Đình chỉ | Nghiêm trọng, xảy ra 05/05/2020 | 05/05/2030 | Còn thời hiệu tới 05/05/2030 | |
| R-DC-HET | ĐC / Vụ án | T1, cb1 | có | | 01/06/2026 | Đã hết thời hiệu | |
| R-DC-TU-TDC | ĐC / Vụ án | T1, cb1 | có | | | | "Sinh từ bản ghi" R-CDC |
| R-DAI | TĐC / Vụ án | T1, cb1 | chưa gắn | | | | nội dung 1.500 ký tự có dấu; một bị can họ tên 60 ký tự |

## Hồ sơ gốc được đặt tên

| Nhãn | Loại | Trạng thái | Ghi chú |
| --- | --- | --- | --- |
| VV-XM-1 | Vụ việc | Đang xác minh | T1, ĐTV cb1; đã có điều luật, ngày tiếp nhận 02/02/2026, chưa có phân loại |
| VV-PC-1 | Vụ việc | Đã phân công | T1, ĐTV cb1 |
| VV-QH-1 | Vụ việc | Quá hạn | T1, ĐTV cb1 |
| VV-QH-2 | Vụ việc | Quá hạn | T1, không có ĐTV |
| VV-GQ-1 | Vụ việc | Đã giải quyết | T1 |
| VV-TDC-CU | Vụ việc | Tạm đình chỉ, chưa có bản ghi sổ (trước khi nạp dữ liệu cũ) | T1, ĐTV cb1; lịch sử ghi vào TĐC từ Đang xác minh |
| VV-TDC-CU-2 | Vụ việc | Tạm đình chỉ, chưa có bản ghi sổ, không có dòng lịch sử nào | T1, ĐTV cb1 |
| VV-3-LAN | Vụ việc | Đang xác minh, cột số lần TĐC đang là 3, sổ có 1 bản ghi đã phục hồi | T1 |
| VA-DT-1 | Vụ án | Đang điều tra, giai đoạn ban đầu | T1, ĐTV cb1; 2 bị can trong danh sách đối tượng |
| VA-DT-2 | Vụ án | Đang điều tra | T1, ĐTV cb1 |
| VA-TDC-CU | Vụ án | Tạm đình chỉ, chưa có bản ghi sổ | T1 |
| VA-HC | Vụ án | Tạm đình chỉ, hạn chế | cb1 không đọc được |

## Tệp Excel

| Nhãn | Nội dung |
| --- | --- |
| F-GOC | Tệp mẫu gốc của chủ dự án (`docs/Requirements/Mẫu Module quản lý Tạm đình chỉ.xlsx`), 2 dòng mỗi sheet |
| F-300 | 300 dòng Vụ việc TĐC sạch, đơn vị lưu giữ T1 |
| F-300-LOI | 300 dòng Vụ việc TĐC của T1: dòng 17, 58, 120, 233 ghi tên tổ "Tổ công tác Số 1A" (không khớp tổ nào); 6 dòng trùng bản ghi "Đang hiệu lực" đã có của T1 |
| F-300-SUA | F-300-LOI sau khi sửa bốn tên tổ thành "Tổ công tác Số 1" |
| F-2000 | 2.000 dòng sạch |
| F-5000, F-5001 | đúng 5.000 và 5.001 dòng dữ liệu |
| F-SAI-TIEU-DE | sheet đúng tên nhưng đổi tiêu đề một cột |
| F-MACRO | tệp có macro; F-CT-NGOAI: tệp có công thức trỏ ra ngoài |
| F-6MB | tệp .xlsx hợp lệ nặng hơn 5 MB |
| F-VA-3BC | sheet Vụ án TĐC có 3 dòng cùng số + ngày QĐ khởi tố vụ án và QĐ TĐC, khác bị can |
