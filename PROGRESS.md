STATUS: RUNNING

# PROGRESS
Cập nhật: 2026-12-31 | Milestone: M0/5 | Task: 0/23
Quyết định thay blocker chờ duyệt: 0 | Giả định nghiệp vụ chờ duyệt: 0

Lượt: đơn vị xử lý, lịch sử kết quả, quyền dữ liệu, liên hệ hồ sơ phân công. Nhánh `feat/unit-accounts-result-history`. Đặc tả `docs/spec/SPEC.md` (nhãn `plan-approved`), kế hoạch `PLAN.md`, kịch bản `uat/approved/`. Hạn của chủ dự án: 09:00 31/12/2026. Tài liệu lượt trước: `docs/archive/so-tdc/`.

Chủ dự án đã cho phép trước (intake câu 26): deploy production, chạy hai công cụ, tạo/đổi tên 68 tài khoản và đặt mật khẩu trong đêm; điều kiện dừng ghi ở Task 23 của PLAN.md.

## Đã hoàn thành
- [x] Đặc tả, review, đường cơ sở — commit dd4201af
- [x] Duyệt (`/sdlc approve all`)

## Đang làm dở
Task: 1 — Ghim hành vi hiện có của vùng sắp sửa
Đã làm: chưa bắt đầu
BƯỚC TIẾP THEO: viết `backend/src/petitions/petition-scope-baseline.database.spec.ts` ở chế độ ENFORCE, xanh trên mã chưa sửa.
File liên quan: `uat/run/don-vi-baseline/baseline.cjs` (cách dựng dữ liệu và chế độ ENFORCE), `backend/src/authz/enforce-end-to-end.database.spec.ts`

## Hàng đợi task kế tiếp
1. Task 2 (lược đồ, migration, kịch bản lùi)
2. Task 3 (khung hợp đồng cho các làn)
3. Mở làn song song Q, K, G, P, C theo bảng "Phân công agent" của PLAN.md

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
