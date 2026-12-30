STATUS: RUNNING

# PROGRESS
Cập nhật: 2026-12-31T01:05+07:00 | Milestone: M1–M4 chạy song song theo làn | Task: 4/23 đóng
Quyết định thay blocker chờ duyệt: 0 | Giả định nghiệp vụ chờ duyệt: 0

Lượt: đơn vị xử lý, lịch sử kết quả, quyền dữ liệu, liên hệ hồ sơ phân công. Nhánh `feat/unit-accounts-result-history`. Đặc tả `docs/spec/SPEC.md` (nhãn `plan-approved`), kế hoạch `PLAN.md`, kịch bản `uat/approved/`. Hạn của chủ dự án: 09:00 31/12/2026. Tài liệu lượt trước: `docs/archive/so-tdc/`.

Chủ dự án đã cho phép trước (intake câu 26): deploy production, chạy hai công cụ, tạo/đổi tên 68 tài khoản và đặt mật khẩu trong đêm; điều kiện dừng ghi ở Task 23 của PLAN.md.

## Đã hoàn thành
- [x] Đặc tả, review, đường cơ sở, duyệt — e3f15646
- [x] Task 1 (M1) Ghim hành vi hiện có, 23 ca
- [x] Task 2 (M1) Lược đồ, migration, kịch bản lùi — migration 39–48 giây trên bản sao 51.571 đơn, 11.568 dòng kết quả cũ = số đơn có kết quả
- [x] Task 3 (M1) Khung hợp đồng (cổng danh mục quyền do làn Q hoàn tất)
- [x] Task 19 (M4) Công cụ nối đơn — 5 ca; chạy thử trên bản sao: nối 33.467 đơn

## Đang làm dở
Các làn chạy song song trong cùng cây làm việc (sổ: `.superpowers/sdd/PLAN/dvx/progress.md`, luật: `rules.md` cùng thư mục):
- Q: Task 4, 5, 6, 12 · K: Task 7–11 · G: Task 13–16 · P: Task 17, 18 · UAT HTTP và UAT trình duyệt đang viết bộ chạy ở `tools/uat-don-vi/`
- Task 20 (tài khoản): mã và 11 ca xong, chờ commit cùng `starter-templates.ts` của làn Q
- Task 21: diễn tập trên `pc02_uat_dvx_reh` (bản gốc không được ghi: `pc02_uat_dvx_prod`)
BƯỚC TIẾP THEO: làn nào báo xong thì chạy `tsc` + ca kiểm của làn, commit theo làn; đủ bốn làn thì chạy toàn bộ test, ghi "UAT: go" vào sổ, rồi review Codex + subagent.

## Hàng đợi task kế tiếp
1. Task 22 (UAT, hiệu năng, dùng thử) 2. Task 23 (production)

## Giả định nghiệp vụ chờ duyệt
| Điểm mơ hồ | Diễn giải đã chọn | Căn cứ | Ảnh hưởng nếu sai |
| --- | --- | --- | --- |

## Backlog đề xuất
| Nội dung tăng scope | Lý do | Số task ước lượng |
| --- | --- | --- |

## Nghi sai trong tài liệu đã duyệt
| Tệp, mục | Vấn đề | Đề xuất |
| --- | --- | --- |

## Quyết định thay blocker
| Mã | Vướng mắc | Phương án đã thử | Quyết định | AC hoặc task | Ảnh hưởng nếu sai | Cách đảo lại |
| --- | --- | --- | --- | --- | --- | --- |

## Trạng thái test
Full suite: chưa chạy ở lượt này | `tsc` hai phía sạch trên `29205033`

## Nợ kỹ thuật / rủi ro
- Hai điểm Codex nêu ở vòng 2 (bù kết quả trong cửa sổ deploy, điền đơn vị tạo cho đơn mới) đã sửa vào đặc tả nhưng chưa được Codex kiểm lại: hỏi Codex ở Task 2 và Task 7.
- CSDL UAT mới phải dựng bằng migration thật (`tools/uat-so-tdc/seed.cjs` thiếu cột sinh `sortReceivedDate`).
