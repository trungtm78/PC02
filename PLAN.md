# Đơn vị xử lý, lịch sử kết quả, quyền dữ liệu, liên hệ hồ sơ phân công — Kế hoạch triển khai

> **Cho người/agent thực thi:** dùng skill `superpowers:subagent-driven-development` theo `AUTONOMOUS_EXECUTION_PROTOCOL.md`. Làm trong thư mục gốc, nhánh `feat/unit-accounts-result-history`, không tạo worktree. Kế hoạch nói LÀM GÌ; mã viết theo TDD lúc thực thi.

**Mục tiêu:** đơn vị xử lý thấy đúng đơn của mình và chỉ báo cáo kết quả; kết quả có lịch sử; quản trị cấp quyền dữ liệu theo đơn vị; 68 tài khoản + Excel; liên hệ trên hồ sơ phân công (`docs/spec/SPEC.md`).

**Kiến trúc:** Đơn thư có ba cột đơn vị (được giao, xử lý, tạo); bộ máy phạm vi `precise-scope` đọc cả ba. Kết quả có một cửa ghi (`PetitionResultService`) và bảng chỉ thêm. Luật "chỉ nhập kết quả" là một mẫu quyền, không viết cứng tên đơn vị.

**Công nghệ:** NestJS 11, Prisma 7, PostgreSQL 18 (`127.0.0.1:5433`), React 19 + Vite, jest, vitest, ExcelJS.

## Ràng buộc chung

- Mã, chú thích, tên ca kiểm bằng tiếng Anh. Chữ hiện cho người dùng nằm trong `frontend/src/locales/*.vi.ts`; máy chủ trả mã lỗi.
- Quy tắc "ép ở máy chủ" phải có ca kiểm máy chủ. Lệnh ghi: khoá dòng, kiểm quyền, ghi, nhật ký trong MỘT giao dịch.
- Spec chạm CSDL đặt tên `*.database.spec.ts`, chạy trên PostgreSQL thật, thêm vào bước `Run database-backed specs` của `.github/workflows/ci.yml` ngay trong task tạo ra nó. CI chỉ `db push`: spec cần trigger phải tự áp SQL của migration.
- Ba cột đơn vị của Đơn thư chỉ được đọc cho phạm vi qua `precise-scope.ts`/`scope-filter.util.ts`; cột `ketQuaXuLyKhac` của Đơn thư chỉ được ghi qua `PetitionResultService` (cổng ở Task 7).
- Không so cột Prisma với `NOW()`; ngày theo giờ Việt Nam bằng tiện ích sẵn có.
- Không sửa `docs/spec/**`, `uat/approved/**`, `.claude/**`. Stage theo đường dẫn; `command git commit`; chạy `tsc` sau lần sửa cuối.
- Mật khẩu, tên thật cán bộ không vào kho mã (kho PUBLIC), nhật ký hay màn hình lệnh.

## Phân công agent

Chủ dự án yêu cầu nhiều agent làm song song để kịp hạn. Đây là ngoại lệ được chủ dự án chỉ đạo của mục 4 protocol ("từng task một"). Điều kiện: Task 1–3 làm trước, một mình; sau đó mỗi làn giữ một nhóm tệp riêng, không làn nào sửa tệp của làn khác; phiên chính commit từng làn và chạy `tsc` + toàn bộ test sau mỗi lần gộp.

| Làn | Tệp giữ | Task |
| --- | --- | --- |
| Q (quyền) | `backend/src/authz/**` (trừ `cli/cap-*`, `cli/unit-accounts*`), `backend/prisma/permission-resources.ts`, `seed-permissions.ts`, `backend/src/common/utils/**`, `backend/src/admin/**`, `backend/src/teams/**`, `backend/src/reports/**`, `backend/src/calendar/**`, `backend/src/authz/cli/pc02-unit-chart.ts`, `backend/src/case-child-access/**`, `backend/src/processing-flow/gateway/**`, `backend/src/cases/governance/legal-workflow.service.ts`, `frontend/src/locales/permissions.vi.ts` | 4, 5, 6, 12 |
| K (kết quả) | `backend/src/petitions/**` (trừ `cli/`), `backend/src/documents/**`, `backend/src/common/tim-kiem/**`, `backend/src/cases/cases.service.ts`, `backend/src/legacy-migration/**`, `backend/src/audit/**` | 7, 8, 9, 10, 11 |
| G (giao diện đơn thư, quyền) | `frontend/src/features/petitions/**`, `pages/petitions/**`, `pages/users/**`, `features/permissions/**`, `components/documents/EntityDocumentsTab.tsx`, `components/shared/ListPageShell/**`, locale tương ứng (trừ `permissions.vi.ts`) | 13, 14, 15, 16 |
| P (phân công) | `backend/src/ward-assignments/**`, `frontend/src/features/ward-assignments/**`, `pages/ward-assignments/**`, locale | 17, 18 |
| C (công cụ) | `backend/src/authz/cli/cap-*`, `cli/unit-accounts*`, `backend/src/petitions/cli/**`, `backend/package.json` | 19, 20, 21 |

Phiên chính giữ `ci.yml`, `schema.prisma`, `PROGRESS.md`, `docs/**`: làn nào cần thêm dòng thì báo phiên chính.

## Tên dùng thống nhất

- Cột: `Petition.processingTeamId`, `createdTeamId`, `ketQuaBaoCaoLuc`; `WardAssignment.wardChiefName`, `wardChiefPhone`, `wardOfficerName`, `wardOfficerPhone`.
- Model `PetitionResultEntry { id, petitionId, seq, content, reportedAt?, source, enteredById?, enteredTeamId?, requestKey?, createdAt }`, `@@unique([petitionId, seq])`, `@@unique([petitionId, requestKey])`; enum `PetitionResultSource { POPUP FORM CREATE IMPORT LEGACY }`.
- Model `UnitToolBatch { id, kind, actorId, createdAt, revertedAt?, items Json }`.
- Mức `TEAM_CREATED` trong `PermissionReach` và `PERMISSION_DEPTHS` (giữa OWN và TEAM), chỉ cho tài nguyên Đơn thư; `PreciseScope.createdTeamIds: string[]`.
- Quyền `reportResult:Petition`; mẫu `STARTER_PROCESSING_UNIT` "Đơn vị xử lý: chỉ nhập kết quả" = bản chép của mẫu mà 17 đơn vị đang dùng lúc chạy công cụ, với `write/edit/delete:Petition` ở `TEAM_CREATED` và `reportResult:Petition` ở `TEAM_OWN`.
- `PetitionResultService.append(tx, { petitionId, content, source, actorId, requestKey? }): Promise<PetitionResultEntry>`; `list(petitionId, { cursor?, limit })`.
- Cờ từng đơn trả về máy khách: `quyenGhi` (đã có ở chi tiết), `quyenNhapKetQua`.
- `PetitionUnits = { assignedTeamId, processingTeamId, createdTeamId: string | null }`: ba trường BẮT BUỘC trong kiểu tham số của mọi hàm kiểm một đơn thư, để `tsc` chỉ ra chỗ nạp thiếu.
- Quan hệ giữa các mức so bằng bao hàm tập phạm vi `reachIncludes(wider, narrower)`, không so thứ hạng (AC-65).
- Một bộ nhận tên dùng chung cho form và công cụ nạp (BR-02, BR-24): `resolveProcessingTeam(name, teams): string | null`, `normaliseUnitName(name)` ở `backend/src/petitions/processing-unit.ts`.

---

## Milestone 1 — Giao đơn, đơn vị thấy, nhập kết quả có lịch sử

### Task 1: Ghim hành vi hiện có của vùng sắp sửa
- **AC:** AC-R01, AC-R02, AC-R03, AC-R07, AC-R08, AC-R09, AC-R10
- **Tệp:** tạo `backend/src/petitions/petition-scope-baseline.database.spec.ts`, `backend/src/documents/petition-documents-baseline.database.spec.ts`; sửa `ci.yml`.
- **Phụ thuộc:** không
- **Việc:** ở ENFORCE, ghim: cán bộ TEAM_OWN và TEAM_TREE xem/sửa đơn theo tổ được giao; ADMIN; Vụ việc/Vụ án của 17 đơn vị; tệp đơn thư thêm/xoá; API `data-grants`; đọc qua bước quy trình; nguồn dữ liệu phiếu in.
- **Xong khi:** xanh trên mã chưa sửa; gieo lỗi vào bộ lọc phạm vi làm spec đỏ.

### Task 2: Lược đồ, migration, kịch bản lùi
- **AC:** AC-15, AC-19, AC-39, AC-54, AC-64
- **Tệp:** sửa `backend/prisma/schema.prisma`; tạo `backend/prisma/migrations/20261231000000_unit_processing_and_results/migration.sql`, `backend/prisma/migrations/20261231000100_permission_reach_team_created/migration.sql` (giá trị enum riêng một migration), `backend/scripts/rollback/unit-processing-down.sql`, `backend/src/petitions/petition-results.migration.database.spec.ts`.
- **Phụ thuộc:** 1
- **Việc:** thêm cột, bảng, enum, chỉ mục cho `processingTeamId`, `createdTeamId`, `ketQuaBaoCaoLuc`; trigger chặn UPDATE/DELETE trên lần báo cáo (hai cột người nhập, đơn vị được phép về trống khi tài khoản/tổ bị xoá); chèn lần báo cáo LEGACY cho đơn đang có kết quả, chạy lại không nhân đôi; điền đơn vị tạo cho đơn cũ bằng SQL (AC-39); hàm SQL đối soát thêm lần báo cáo còn thiếu và điền đơn vị tạo cho đơn mới, chạy lại sau deploy; không đổi `updatedAt` của đơn. Kịch bản lùi có bước dọn `TEAM_CREATED` khỏi mẫu và hai bảng ghi đè, chạy TRƯỚC khi lùi mã.
- **Xong khi:** `migrate deploy` trên bản sao 51.000 đơn ≤ 3 phút; số dòng LEGACY = số đơn có kết quả; kịch bản lùi chạy rồi tiến lại được; bản mã cũ khởi động ở ENFORCE sau khi dọn.

### Task 3: Khung hợp đồng cho các làn
- **AC:** không trực tiếp (mở khoá Task 4–21)
- **Tệp:** sửa `backend/prisma/permission-resources.ts`, `seed-permissions.ts`, `backend/src/common/utils/precise-scope.ts` (chỉ kiểu và hằng số), `backend/src/authz/engine/types.ts`, `frontend/src/shared/enums/generated.ts` (sinh lại); tạo `backend/src/petitions/processing-unit.ts` với ca kiểm.
- **Phụ thuộc:** 2
- **Việc:** khai mức, quyền, kiểu và hai hàm chuẩn hoá tên; cập nhật các cổng danh mục quyền.
- **Xong khi:** `tsc` hai phía và các cổng `permission-resources`, `scope-fields` xanh.

### Task 4 (Q): Bộ máy phạm vi đọc ba cột đơn vị
- **AC:** AC-01, AC-03, AC-04, AC-05, AC-07, AC-08, AC-65
- **Tệp:** sửa `backend/src/common/utils/precise-scope.ts`, `scope-filter.util.ts`, `backend/src/authz/engine/scope.ts`, `engine/validate.ts`, `authz-scope.service.ts`, `record-readers.ts`, `cli/reach-oracle.ts`, `case-child-access/case-child-access.service.ts`, `case-source-creation.service.ts`, `processing-flow/gateway/petition.adapter.ts`, `cases/governance/legal-workflow.service.ts`, `reports/reports.controller.ts`, `reports.service.ts`, `calendar/calendar.controller.ts`, `calendar.service.ts`; tạo `backend/src/authz/petition-units-scope.database.spec.ts`, `backend/src/common/utils/petition-scope-columns.gate.spec.ts`.
- **Phụ thuộc:** 3
- **Việc:** với Đơn thư, "của tổ" = một trong ba cột; `TEAM_CREATED` = đơn vị tạo hoặc chính mình nhập; đơn không có đơn vị xử lý và đơn vị được giao chỉ ADMIN, người nhập, đơn vị tạo thấy, kể cả với TEAM_TREE và người có cờ điều phối; bỏ nhánh "đơn do người trong tổ nhập" với đơn chưa phân, không chỉ `includeUnassigned`; quyền `reportResult` có phạm vi riêng; màn Hồ sơ quá hạn và màn Lịch lọc phạm vi (G-15). Cổng: mọi nơi kiểm một đơn thư trong tay phải nạp đủ ba cột.
- **Xong khi:** bảng quyết định (mức × cột × vai) chạy trên PostgreSQL khớp giữa điều kiện `where` và hàm kiểm từng bản ghi.

### Task 5 (Q): Mẫu quyền "Đơn vị xử lý: chỉ nhập kết quả"
- **AC:** AC-07, AC-08, AC-44, AC-58
- **Tệp:** sửa `backend/src/authz/admin/starter-templates.ts`, `cli/pc02-unit-chart.ts` cùng spec, `frontend/src/locales/permissions.vi.ts`.
- **Phụ thuộc:** 3
- **Việc:** hàm `processingUnitTemplate(current)` dựng mẫu mới từ mẫu đang dùng; chạy lại `ap-so-do-pc02` không gỡ mẫu này.
- **Xong khi:** mẫu hợp lệ theo bộ kiểm mẫu; màn Phân quyền hiện nhãn tiếng Việt cho mức và quyền mới; mọi quyền ngoài Đơn thư bằng mẫu đang dùng.

### Task 6 (Q): Gộp và chuyển đơn vị kèm hai cột mới
- **AC:** AC-11
- **Tệp:** sửa `backend/src/teams/team-merge.service.ts`, `team-merge.database.spec.ts`, `backend/src/authz/cli/team-record-move.ts` cùng spec. `enteredTeamId` khai là lịch sử, không chuyển.
- **Phụ thuộc:** 2
- **Xong khi:** gộp và chuyển từ A sang B mang theo cả ba cột, hoàn tác được; lần báo cáo giữ đơn vị cũ.

### Task 7 (K): Dịch vụ kết quả, đường gọi, một cửa ghi
- **AC:** AC-12, AC-14, AC-15, AC-16, AC-22, AC-23, AC-52, AC-59
- **Tệp:** tạo `backend/src/petitions/results/petition-result.service.ts`, `petition-result.controller.ts`, `dto/create-petition-result.dto.ts`, `petition-result.database.spec.ts`, `petition-result-writers.gate.spec.ts`; sửa `petitions.module.ts`.
- **Phụ thuộc:** 3, 4
- **Việc:** `GET/POST /petitions/:id/results`; khoá dòng đơn, bù dòng thiếu do bản mã cũ ghi (BR-10), cấp số thứ tự, ghi kết quả và giờ mới nhất lên đơn; khoá chống bấm đúp; nhật ký không có nội dung; cổng một cửa bắt cả dữ liệu truyền qua toán tử trải.
- **Xong khi:** hai giao dịch song song đủ 2 dòng; cùng khoá gửi hai lần chỉ 1 dòng; ma trận quyền mục 2 đúng.

### Task 8 (K): Nối đơn vị xử lý và đơn vị tạo khi ghi đơn
- **AC:** AC-01, AC-02, AC-05, AC-06, AC-10, AC-17, AC-18, AC-55, AC-56, AC-60, AC-63
- **Tệp:** sửa `petitions.service.ts`, `petition-data.builder.ts`, `backend/src/cases/cases.service.ts` (đường tạo đơn từ vụ án), `legacy-migration/legacy-mapper.ts`, `legacy-migration.service.ts`, `audit/audit.utils.ts`, spec liên quan; tạo `processing-unit.database.spec.ts`.
- **Phụ thuộc:** 3, 7
- **Việc:** BR-01, BR-02, BR-05, BR-11; `PATCH :id/assign` và thêm/bớt cán bộ của đơn nhận phạm vi, kiểm trên dòng đã khoá; nhật ký sửa đơn bỏ nội dung kết quả (chỉ Đơn thư, không đổi Vụ việc, Vụ án); nâng giới hạn của API lên 5.000 ký tự; công cụ hệ cũ đi qua cửa chung và nối đơn vị.
- **Xong khi:** các AC đạt; lưu form không đổi kết quả thêm 0 dòng.

### Task 9 (K): Cờ quyền từng đơn ở danh sách và chi tiết
- **AC:** AC-09, AC-22
- **Tệp:** sửa `petitions.service.ts`, `petitions/bulk/petitions.bulk.service.ts`, spec.
- **Phụ thuộc:** 4, 7
- **Xong khi:** `quyenGhi`, `quyenNhapKetQua` đúng cho từng dòng; danh sách không thêm truy vấn theo dòng; xoá hàng loạt chỉ nhận đơn sửa được.

### Task 13 (G): Popup kết quả có lịch sử
- **AC:** AC-12, AC-13, AC-14, AC-20, AC-23
- **Tệp:** sửa `features/petitions/components/KetQuaXuLyModal.tsx` cùng spec; tạo `ResultHistory.tsx`, `features/petitions/api/petitionResults.ts`, `locales/petitionResults.vi.ts`; sửa `components/documents/EntityDocumentsTab.tsx`.
- **Phụ thuộc:** 7 (hợp đồng)
- **Xong khi:** đủ hành vi L2; dùng `randomUUID` của `@/lib/uuid`; Codex/QR: đóng khi còn chữ hỏi lại, lỗi giữ chữ.

### Task 14 (G): Danh sách và form theo quyền từng đơn
- **AC:** AC-09, AC-13, AC-17, AC-18
- **Tệp:** sửa `pages/petitions/PetitionListPageShell.tsx`, `PetitionFormPage/index.tsx`, `chepSangDonMoi.ts`, spec.
- **Phụ thuộc:** 9, 13
- **Việc:** thêm câu hệ quả dưới ô Đơn vị xử lý (`ChiDanDonViXuLy.tsx`).
- **Xong khi:** đơn được giao mở chỉ xem kèm câu giải thích và nút; ba trạng thái rỗng khác nhau (S-01).

**Checkpoint M1:** toàn bộ test; đối chiếu AC; dùng thử J-02, một phần J-01.

## Milestone 2 — Tệp kết quả, cột thời điểm, quyền quản lý dữ liệu

### Task 10 (K): Luật tệp kết quả
- **AC:** AC-21, AC-R10
- **Tệp:** sửa `backend/src/documents/documents.service.ts`, `documents.controller.ts` (nhận quyền nhập kết quả; `uploadedFileName`), `petition-documents-baseline.database.spec.ts`. Phần giao diện (nút xoá theo cờ từng tệp) ở Task 13.
- **Phụ thuộc:** 4
- **Xong khi:** đủ bốn trường hợp của AC-21 qua HTTP; người sửa được đơn không đổi.

### Task 11 (K): Cột Thời điểm báo cáo ở máy chủ
- **AC:** AC-25, AC-26, AC-27
- **Tệp:** sửa `common/tim-kiem/khai/don-thu.khai.ts` (sinh lại), `petitions.service.ts` (sắp xếp, trống ở cuối), `xuat-danh-sach-don-thu.ts`, spec.
- **Phụ thuộc:** 2
- **Xong khi:** mốc 00:30 và 23:59 giờ Việt Nam vào đúng ngày; các cổng tìm kiếm và xuất xanh.

### Task 15 (G): Cột Thời điểm báo cáo trên danh sách
- **AC:** AC-24, AC-25, AC-26
- **Tệp:** sửa `PetitionListPageShell.tsx`, `components/shared/ListPageShell/boCucCot` (cột mới chèn đúng chỗ với người đã lưu bố cục), spec.
- **Phụ thuộc:** 11, 14
- **Xong khi:** người có bố cục đã lưu vẫn thấy cột ngay sau cột kết quả.

### Task 12 (Q): Quyền cấp bằng quyền thành viên; đọc và lưu cả bộ
- **AC:** AC-28 đến AC-31, AC-33, AC-34, AC-35, AC-52, AC-61, AC-R08
- **Tệp:** sửa `authz/engine/compile.ts`, `scope.ts`, `types.ts`, `authz-lookup.service.ts`, `admin/admin.controller.ts`; tạo `admin/user-data-access.service.ts`, `admin/dto/save-user-data-access.dto.ts`, `admin/user-data-access.database.spec.ts`.
- **Phụ thuộc:** 4
- **Việc:** quyền cấp thành "tư cách thành viên ảo" cho Đơn thư, Vụ việc, Vụ án (BR-15); `GET/PUT /admin/users/:id/data-access` thay cả bộ, so phiên bản (vân tay của bộ quyền đang có, dưới khoá theo người nhận dùng chung với API từng dòng), từ chối đơn vị bị cấm ở cả hai API. Thành viên ảo không mang phần "hồ sơ của chính mình".
- **Xong khi:** kết quả của người được cấp trùng với một thành viên thường trên cùng dữ liệu (ca đối chứng); có hiệu lực ≤ 5 giây.

### Task 16 (G): Hộp thoại Quyền quản lý dữ liệu
- **AC:** AC-31, AC-32, AC-33, AC-34, AC-35
- **Tệp:** tạo `features/permissions/DataAccessDialog.tsx`, `locales/dataAccess.vi.ts`, spec; sửa `pages/users/UserManagementPage.tsx`.
- **Phụ thuộc:** 12 (hợp đồng)
- **Xong khi:** đủ S-04, dùng được bằng bàn phím, danh sách 24 đơn vị không tràn ở 1366 × 768.

**Checkpoint M2:** toàn bộ test; đối chiếu AC; dùng thử J-01, J-03, J-05.

## Milestone 3 — Liên hệ trên hồ sơ phân công

### Task 17 (P): Máy chủ
- **AC:** AC-46 đến AC-51, AC-52, AC-R06
- **Tệp:** sửa `ward-assignments/dto/ward-assignment.dto.ts`, `ward-assignment-command.service.ts`, `ward-assignment-query.service.ts`, `ward-assignments.controller.ts`, `ward-assignment.codes.ts`, `xuat-danh-sach-ho-so-phan-cong.ts`; tạo `ward-contacts.ts` (kiểm SĐT), `ward-contacts.database.spec.ts`.
- **Phụ thuộc:** 2
- **Xong khi:** `PATCH /ward-assignments/:id/contacts` đúng ma trận; phiếu in không đổi (so nội dung).

### Task 18 (P): Giao diện
- **AC:** AC-46 đến AC-51
- **Tệp:** sửa form, chi tiết, `formModel.ts`, `types.ts`, `roundDiff.ts`, `RoundHistory.tsx`, `wardAssignments.vi.ts`; tạo `components/ContactsDialog.tsx`, spec.
- **Phụ thuộc:** 17 (hợp đồng)
- **Xong khi:** S-05, S-06 đủ; SĐT là liên kết gọi.

**Checkpoint M3:** toàn bộ test; đối chiếu AC; dùng thử J-04.

## Milestone 4 — Hai công cụ dòng lệnh

### Task 19 (C, sau Task 20): Nạp đơn vị xử lý cho đơn cũ
- **AC:** AC-36, AC-37, AC-38, AC-57
- **Tệp:** tạo `backend/src/petitions/cli/nap-don-vi-xu-ly-don-thu.ts`, spec và database spec; sửa `backend/package.json`.
- **Phụ thuộc:** 4, 5, 8, 20
- **Việc:** mặc định chạy thử; `--that --xac-nhan <số>`; `--hoan-tac <lô>`; ghi theo lô 1.000; không đổi `updatedAt`.
- **Xong khi:** chạy trên bản sao 51.000 đơn, danh sách không xác định được đọc bằng mắt; lần hai đổi 0 dòng.

### Task 20 (C): Tài khoản 17 đơn vị và Excel
- **AC:** AC-40 đến AC-45, AC-52, AC-57, AC-58, AC-62
- **Tệp:** tạo `backend/src/authz/cli/cap-tai-khoan-don-vi.ts`, `unit-accounts.ts`, `unit-accounts-xlsx.ts`, spec và database spec; sửa `backend/package.json`.
- **Phụ thuộc:** 5
- **Việc:** dùng lại `memorable-password.ts`, danh sách đơn vị ở `pc02-unit-chart.ts`, cơ chế thay đổi quyền có hoàn tác; mẫu đã có mà nội dung lệch thì dừng; ghi tệp vào thư mục tạm trước khi chốt giao dịch.
- **Xong khi:** đăng nhập thử đủ dòng Excel trên CSDL thử; quét màn hình lệnh, nhật ký, CSDL không có mật khẩu.

### Task 21 (C): Diễn tập trên bản sao dữ liệu
- **AC:** AC-05, AC-36, AC-40, AC-53, AC-54
- **Tệp:** tạo `docs/van-hanh/don-vi-xu-ly.md` (thứ tự chạy, số phải đối chiếu, lệnh lùi theo BR-27).
- **Phụ thuộc:** 19, 20
- **Xong khi:** migration, hai công cụ, hoàn tác và chạy lại đều đạt trên bản sao; có bảng số người và số đơn thay đổi phạm vi; lùi đủ bốn bước rồi khởi động bản cũ đạt; `EXPLAIN ANALYZE` của danh sách với người 1 đơn vị và người mọi đơn vị, chỉnh chỉ mục theo kết quả.

**Checkpoint M4:** toàn bộ test; đối chiếu AC.

## Milestone 5 — Nghiệm thu và đưa lên production

### Task 22: Bộ chạy UAT và đo hiệu năng
- **AC:** mọi AC
- **Tệp:** tạo `tools/uat-don-vi/{seed,workflow,browser,perf}.cjs`; cập nhật `UAT-COVERAGE.md`, `docs/evidence-report.md`, `docs/user-trial-report.md`.
- **Phụ thuộc:** 1–21
- **Xong khi:** mọi kịch bản `uat/approved` có kết quả; hồi quy đạt; monkey test một lần cuối; dùng thử không còn điểm cao, vừa.

### Task 23: Đưa lên production
- **AC:** AC-05, AC-36, AC-40, AC-41, AC-42, AC-44
- **Tệp:** không thêm mã; ghi kết quả vào `docs/evidence-report.md`.
- **Phụ thuộc:** 22
- **Việc:** chủ dự án đã cho phép trước (intake câu 26). Thứ tự: PR, CI xanh, merge, deploy, kiểm health đúng bản và bản sao lưu trước deploy; đối soát lịch sử kết quả; cài mẫu quyền; chạy thử rồi chạy thật công cụ tài khoản (gán mẫu mới); chạy thử rồi chạy thật công cụ nạp đơn vị (BR-27); chép Excel về `C:\PC02\Refs`, xoá trên máy chủ; kiểm chỉ đọc.
- **Dừng khi:** số chạy thử lệch hơn 2% so với diễn tập, sao lưu không có, hoặc health đỏ.
- **Xong khi:** một tài khoản mỗi loại đơn vị đăng nhập được và thấy đúng số đơn; tệp Excel nằm ở máy chủ dự án.

## Đối chiếu AC → Task

| AC | Task | AC | Task |
| --- | --- | --- | --- |
| 01, 02, 06, 10, 55, 56, 60, 63 | 8 (và 4) | 28–31, 33–35, 61 | 12, 16 |
| 03, 05, 65 | 4 (05 thêm 8) | 32 | 16 |
| 04, 07, 08 | 4, 5 | 36–38, 57 | 19, 20 |
| 09 | 9, 14 | 40–45, 58, 62 | 20 |
| 11 | 6 | 46–51 | 17, 18 |
| 12–16, 20, 22, 23, 59 | 7, 13 | 52 | 7, 12, 17, 19, 20 |
| 17, 18 | 8, 14 | 53 | 21, 22 |
| 19, 39, 64 | 2 | 54 | 2, 21 |
| 21 | 10 | R01–R03, R07–R10 | 1, 10, 12 |
| 24–27 | 11, 15 | R04, R05, R06 | 22 (và 11, 17) |
