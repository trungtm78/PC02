STATUS: RUNNING

# PROGRESS
Cập nhật: 2026-12-31T01:56+07:00 | Milestone: M1–M4 mã xong, đang sửa theo review và chạy UAT | Task: 21/23
Quyết định thay blocker chờ duyệt: 1 | Giả định nghiệp vụ chờ duyệt: 4

Lượt: đơn vị xử lý, lịch sử kết quả, quyền dữ liệu, liên hệ hồ sơ phân công. Nhánh `feat/unit-accounts-result-history`. Đặc tả `docs/spec/SPEC.md` (nhãn `plan-approved`), kế hoạch `PLAN.md`, kịch bản `uat/approved/`. Hạn của chủ dự án: 09:00 31/12/2026. Tài liệu lượt trước: `docs/archive/so-tdc/`.

Chủ dự án đã cho phép trước (intake câu 26): deploy production, chạy hai công cụ, tạo/đổi tên 68 tài khoản và đặt mật khẩu trong đêm; điều kiện dừng ghi ở Task 23 của PLAN.md.

## Đã hoàn thành
- [x] Đặc tả, review, đường cơ sở, duyệt — e3f15646
- [x] Task 1 (M1) Ghim hành vi hiện có, 23 ca
- [x] Task 2 (M1) Lược đồ, migration, kịch bản lùi — migration 39–48 giây trên bản sao 51.571 đơn, 11.568 dòng kết quả cũ = số đơn có kết quả
- [x] Task 3 (M1) Khung hợp đồng (cổng danh mục quyền do làn Q hoàn tất)
- [x] Task 19 (M4) Công cụ nối đơn — 5 ca; chạy thử trên bản sao: nối 33.467 đơn

- [x] Task 4, 5, 6, 12 (Q), 7–11 (K), 13–16 (G), 17–18 (P), 20 (tài khoản, 12 ca) — commit 4a39dfce … 50478318; mỗi làn có một review độc lập, làn Q và K thêm Codex
- [x] Task 21 diễn tập trên bản sao: 34 tài khoản mới, 36 đổi; nối 33.467 đơn trong 4 phút 22 giây (máy đang tải nặng); chạy lại đổi 0

## Đang làm dở
PR nháp #718 (CI chạy bộ test đầy đủ). Đang sửa theo hai lượt review an ninh: tổ gốc không phải đơn vị; "Cả tổ" không mở đơn qua đồng nghiệp; quyền xoá đo theo chính quyền xoá; màn tác động quy tắc hạn; đồng bộ loại đơn từ Vụ án; tải tệp và xoá hàng loạt kiểm lại dưới khoá.
UAT HTTP và trình duyệt đang chạy (`tools/uat-don-vi/`, CSDL `pc02_uat_dvx_run`).
BƯỚC TIẾP THEO: nhận sửa của làn Q và K → commit → đẩy → CI xanh → nhận kết quả UAT, sửa lỗi sản phẩm → dùng thử mù + monkey test → Task 23 theo `docs/van-hanh/don-vi-xu-ly.md`.

## Giả định nghiệp vụ chờ duyệt
| Điểm mơ hồ | Diễn giải đã chọn | Căn cứ | Ảnh hưởng nếu sai |
| --- | --- | --- | --- |
| Quyền cấp mức Cập nhật có cho tạo hồ sơ mới thay đơn vị đó không | Không: chỉ xem và sửa hồ sơ của đơn vị | Ma trận mục 2, dòng "Tạo đơn: Không đổi" | thấp |
| Người chỉ có quyền nhập kết quả xem được những tệp nào của đơn | Mọi tệp của đơn họ được xem; chỉ thêm và xoá tệp kết quả của mình | BR-13, ma trận "Xem … tệp" | thấp |
| Hoàn tác lô nối đơn có bỏ qua đơn đã sửa ô khác không | Không: chỉ bỏ qua đơn đã đổi đơn vị; nếu bỏ qua mọi đơn đã sửa thì khi lùi vẫn còn đơn nối | L6, BR-27 | thấp |
| Đổi loại đơn từ màn Vụ án khi người sửa không có quyền sửa đơn | Vụ án lưu bình thường, đơn giữ nguyên | BR-06 | thấp |

## Backlog đề xuất
| Nội dung tăng scope | Lý do | Số task ước lượng |
| --- | --- | --- |

## Nghi sai trong tài liệu đã duyệt
| Tệp, mục | Vấn đề | Đề xuất |
| --- | --- | --- |

## Quyết định thay blocker
| Mã | Vướng mắc | Phương án đã thử | Quyết định | AC hoặc task | Ảnh hưởng nếu sai | Cách đảo lại |
| --- | --- | --- | --- | --- | --- | --- |
| QĐ-1 | Chi tiết Vụ việc và Vụ án hiện số đơn và người gửi của đơn liên kết, dù người xem không được xem đơn đó (có từ trước) | Lọc theo phạm vi: form Vụ án gửi lại mã đơn liên kết nên ẩn đi có thể làm mất liên kết | Giữ nguyên: đặc tả để Vụ việc, Vụ án ngoài phạm vi (AC-R03); đơn vị chỉ thấy đơn gốc của hồ sơ họ đang giữ | AC-03 | Đơn vị thấy tên người gửi của đơn gốc | Thêm bộ lọc vào hai câu truy vấn chi tiết và sửa form |

## Trạng thái test
Full suite: chưa chạy ở lượt này | `tsc` hai phía sạch trên `29205033`

## Nợ kỹ thuật / rủi ro
- Hai điểm Codex nêu ở vòng 2 (bù kết quả trong cửa sổ deploy, điền đơn vị tạo cho đơn mới) đã sửa vào đặc tả nhưng chưa được Codex kiểm lại: hỏi Codex ở Task 2 và Task 7.
- CSDL UAT mới phải dựng bằng migration thật (`tools/uat-so-tdc/seed.cjs` thiếu cột sinh `sortReceivedDate`).
