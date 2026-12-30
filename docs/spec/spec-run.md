# Lượt chạy đặc tả

- Lượt chạy này theo tệp `.claude/skills/sdlc/steps/spec.md`, nhánh B (Đặc tả).
- Ngữ cảnh: HỆ THỐNG = PC02 Case Management (NestJS + Prisma + PostgreSQL, React); hệ thống có sẵn; không chia module (chưa có `docs/spec/SYSTEM.md`); PHẦN BỔ SUNG = tài khoản và quyền theo đơn vị xử lý, lịch sử kết quả xử lý đơn thư, cài đặt quyền quản lý dữ liệu, liên hệ trên hồ sơ phân công; không có thành phần AI; nhánh git `feat/unit-accounts-result-history`.
- Ngày bắt đầu: 2026-12-30. Hạn của chủ dự án: 09:00 ngày 31/12/2026.

Tài liệu của lượt trước (Sổ TĐC/ĐC) đã chuyển nguyên trạng vào `docs/archive/so-tdc/` và `uat/archive/so-tdc/`; nhãn git cũ đổi tên thành `plan-approved-so-tdc`, `milestone-N-so-tdc`.

## Tiến độ các mục
| Mục | Trạng thái |
| --- | --- |
| 1. Research + hiện trạng | xong |
| 2. SPEC.md | xong |
| 3. Review nghiệp vụ | xong: 5 phát hiện chặn đã sửa, 9 điểm hỏi thành BR hoặc giả định G-11 đến G-14 |
| 4. PLAN.md | xong: 5 milestone, 23 task |
| 5. UAT viết trước + đường cơ sở | xong: 79 kịch bản; đường cơ sở 10/10 hồi quy đạt, 8/8 AC mới chưa có (`baseline.md`) |
| 6. Review kỹ thuật (Codex + subagent) | xong: subagent 7 chặn, Codex 6 + 1 chặn, đã sửa hết; subagent 10/10 |
| 7. review-summary.md | xong |
