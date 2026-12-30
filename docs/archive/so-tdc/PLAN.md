# Sổ Tạm đình chỉ và Sổ Đình chỉ — Kế hoạch triển khai

> **Cho người/agent thực thi:** BẮT BUỘC dùng skill `superpowers:subagent-driven-development`, từng task một, tuần tự, theo `AUTONOMOUS_EXECUTION_PROTOCOL.md` (§3 Definition of Done, §4 vòng lặp task, §6 checkpoint milestone). Làm trong thư mục gốc, trên nhánh `feat/suspension-register`, không tạo worktree. Kế hoạch này nói LÀM GÌ; mã nguồn viết theo TDD lúc thực thi.

**Mục tiêu:** Sổ TĐC và Sổ ĐC là dữ liệu có lịch sử, ba nguồn (Excel, chuyển từ hồ sơ, nhập tay), phục hồi về trạng thái trước, tự tính thời hiệu và cảnh báo, thao tác như màn Đơn thư (`docs/spec/SPEC.md`).

**Kiến trúc:** Một module backend `backend/src/stay-register/` với `StayRegisterService` là cửa duy nhất mở/đóng bản ghi sổ trong cùng giao dịch với việc đổi trạng thái hồ sơ gốc (BR-03); một bảng `stay_entries` cho cả hai sổ và hai loại hồ sơ (K-01); các cột TĐC/ĐC cũ trên `incidents`/`cases` vẫn được sổ ghi lại (K-02, BR-21). Vụ án đã nhận quản trị: sổ mở/đóng trong bước `execute` của hành động pháp lý (K-03); Vụ án chưa nhận quản trị đi đường sửa thẳng qua cửa ghi. Không đường nào khác đưa hồ sơ vào hay ra TĐC/ĐC (BR-40), có cổng danh sách cho phép canh (BR-41). Frontend: `frontend/src/features/stay-register/` + `frontend/src/pages/stay-register/`, dựng theo khuôn `ward-assignments`.

**Công nghệ:** NestJS 11, Prisma 7, PostgreSQL 18 (`127.0.0.1:5433`), React 19 + Vite + react-query, jest, vitest, ExcelJS theo khuôn `teams/team-ward-charges.import.ts`.

## Ràng buộc chung (mọi task đều phải theo)

- Công tắc `stay-register` mặc định TẮT; chỉ điều khiển menu, màn hình, route của hai sổ. Việc mở/đóng bản ghi khi hồ sơ đổi trạng thái luôn chạy (BR-26).
- Migration chỉ thêm bảng, cột, giá trị enum; có kịch bản lùi (NF-05). Không route cũ nào bị bỏ.
- Mọi quy tắc SPEC ghi "ép ở máy chủ" phải có ca kiểm ở máy chủ; giao diện chỉ là lớp thứ hai.
- Mọi lệnh ghi: khoá dòng, so dấu thời gian người dùng đang thấy (409 khi lệch, BR-20), kiểm quyền + phạm vi, ghi `StayEntryChange` và audit (chỉ metadata, BR-24) trong MỘT giao dịch.
- Ca kiểm chạm CSDL đặt tên `*.database.spec.ts`, chạy trên PostgreSQL thật; thư mục `src/stay-register/` vào Database Gate bằng mẫu `src/stay-register/.*\.database\.spec\.ts`; spec ở thư mục khác phải thêm tên tệp vào dòng `Run database-backed specs` của `.github/workflows/ci.yml` ngay trong task tạo ra nó.
- Mọi ô chọn trong màn và hộp thoại mới dùng `frontend/src/components/FKSelect.tsx` (nhiều giá trị: `MultiFKSelect.tsx`); không dùng `<select>` thường (BR-23, cổng ở Task 20).
- Mã nguồn, chú thích, tên ca kiểm bằng tiếng Anh; chữ hiện cho người dùng nằm trong `frontend/src/locales/stayRegister.vi.ts`; máy chủ trả MÃ lỗi (`stay-register.codes.ts`), giao diện dịch (QR-05).
- Cột tổ của bản ghi sổ đặt tên `assignedTeamId` (bộ máy phạm vi `scopeConditions` đọc đúng tên này), nhãn màn hình là "Đơn vị lưu giữ"; cột chủ là `custodyOfficerId`.
- Ngày tính theo ngày Việt Nam bằng `backend/src/common/utils/thoi-gian-vn.util.ts`; không so cột Prisma với `NOW()`.
- Không sửa `docs/spec/**`, `uat/approved/**`, `.claude/**`, `docs/decision-rules.md`, `AUTONOMOUS_EXECUTION_PROTOCOL.md`. Ngoại lệ duy nhất: Task 116 bổ sung khối tầng sâu vào nguồn kịch bản `uat/approved/_nguon/` (không đổi bước, không đổi kết quả mong đợi).
- Thứ tự thực thi là thứ tự task XUẤT HIỆN trong tệp này, không theo số: các task từ 108 trở đi được thêm sau review kỹ thuật (`docs/spec/review-fixes.md`) và nằm đúng milestone của chúng. "Phụ thuộc" chỉ trỏ tới task đứng trước trong tệp.
- Hai hành động pháp lý mới (`RESTORE_DISCONTINUED`, `DISCONTINUE_SUSPENDED`) chỉ chạy được khi phiên bản quy tắc chứa chúng đã phát hành (BR-42, Task 111); mọi ca kiểm và kịch bản dùng chúng phải phát hành phiên bản ấy ở bước chuẩn bị.
- Stage theo đường dẫn (cấm `git add -A`); commit bằng `command git commit`; sau lần sửa cuối chạy `npx tsc --noEmit` (backend) và `npx tsc -b` (frontend).
- Mỗi task đóng theo §3 của protocol: đúng AC, patch coverage ≥ 90%, full suite xanh, lint/tsc sạch.

## Bản đồ tệp

| Vùng | Tệp chính | Trách nhiệm |
| --- | --- | --- |
| Lược đồ | `backend/prisma/schema.prisma`, `backend/prisma/migrations/<ts>_stay_register/migration.sql`, `backend/scripts/rollback/stay-register-down.sql` | 9 bảng mới, enum, cột mới của `incidents`, `crimes`, giá trị `NotificationType` |
| Cửa ghi | `backend/src/stay-register/stay-register.service.ts` | Mở/đóng bản ghi cùng giao dịch với hồ sơ gốc; ghi cột cũ |
| Luật thuần | `stay-entry.rules.ts`, `limitation.ts`, `alert-level.ts`, `stay-import/cell-parsers.ts` | Không chạm CSDL, kiểm bằng unit test |
| Lệnh | `stay-entry-command.service.ts`, `stay-limitation.service.ts`, `stay-review.service.ts`, `stay-link.service.ts`, `stay-lifecycle.service.ts` | Nhập tay, sửa, xoá; thời hiệu; rà soát; gắn/gộp; lưu trữ, huỷ, đóng do đối soát |
| Đọc | `stay-entry-query.service.ts`, `xuat-danh-sach-so.ts`, `backend/src/common/tim-kiem/khai/so-tam-dinh-chi.khai.ts` | Danh sách, thẻ, xuất, tìm kiếm |
| Nhập Excel | `stay-import/sheet-layout.ts`, `stay-import.preview.ts`, `stay-import.confirm.ts` | Một khai bố cục cho tệp mẫu, nhập, xuất "Theo mẫu sổ" |
| Cảnh báo | `stay-alerts/stay-alert.calculator.ts`, `stay-alert.recipients.ts`, `stay-alert.dispatch.ts`, `stay-alert.scheduler.ts` | Thế hệ mức, người nhận, dấu đã gửi (`StayAlertSent`), lịch 07:00 |
| CLI | `backend/src/stay-register/cli/nap-so-tu-ho-so.ts` | Nạp dữ liệu đang có, đối soát sau di trú, hoàn tác theo lượt |
| Cổng một cửa | `backend/src/stay-register/stay-status-writers.gate.spec.ts`, `stay-status-writers.allowlist.ts` | Danh sách cho phép mọi chỗ ghi `status` của Vụ việc (M1) và Vụ án (M3), kèm số đếm ghim |
| HTTP | `stay-register.controller.ts`, `stay-import/stay-import.controller.ts`, `dto/` | Route `/stay-register/*` |
| Quyền | `backend/prisma/permission-resources.ts`, `backend/prisma/seed-permissions.ts`, `backend/src/common/utils/precise-scope.ts`, `scope-filter.util.ts`, `backend/src/authz/authz-scope.service.ts`, `record-readers.ts`, `admin/starter-templates.ts` | Hai tài nguyên, hai loại bản ghi, ba mẫu |
| Module sửa | `backend/src/incidents/incidents.service.ts`, `incidents.constants.ts`, `backend/src/cases/cases.service.ts`, `backend/src/cases/governance/legal-workflow.service.ts`, `legal-action.catalog.ts`, `backend/src/reports/tdac/tdac.service.ts`, `backend/src/scheduler/deadline.scheduler.ts`, `backend/src/teams/team-merge.service.ts`, `backend/src/settings/settings.service.ts`, `backend/src/crimes/` | Điểm nối |
| Frontend mới | `frontend/src/features/stay-register/*`, `frontend/src/pages/stay-register/*`, `frontend/src/locales/stayRegister.vi.ts` | 12 màn/hộp thoại mới |
| Frontend sửa | `frontend/src/features/_shared/modals/StatusTransitionModalProvider.tsx`, `frontend/src/pages/incidents/IncidentFormPage.tsx`, `IncidentListPageShell.tsx`, `frontend/src/features/cases/governance/LegalActionsPanel.tsx`, `frontend/src/features/cases/legacy-form-layout.def.ts`, `frontend/src/pages/cases/CaseFormPage/tabs.tsx`, `frontend/src/components/NotificationDropdown.tsx`, `frontend/src/pages/admin/SettingsPage.tsx`, `frontend/src/pages/directories/DirectoriesPage.tsx`, `frontend/src/constants/giaoDienSettings.ts` | 8 màn sửa |

Tên dùng thống nhất trong mọi task: tài nguyên quyền `SuspensionEntry`, `DiscontinuationEntry`; model `StayEntry`, `StayEntryAccused`, `StayEntryReview`, `StayEntryChange`, `StayImportBatch`, `StayImportBatchRow`, `StayImportPreview`, `StayCodeCounter`, `StayAlertSent`; enum `StayRegisterKind` (SUSPENSION, DISCONTINUATION), `StayRecordKind` (INCIDENT, CASE), `StaySource` (MANUAL, EXCEL, FROM_INCIDENT, FROM_CASE, LEGACY), `StayEntryStatus` (ACTIVE, RESTORED, EXPIRED, MOVED_TO_DISCONTINUATION, MERGED, RECONCILED), `StayLimitationMode` (BY_OCCURRENCE, PROVISIONAL, MANUAL, NOT_APPLICABLE), `StayReviewPeriod` (MONTH, HALF_YEAR, YEAR), `StayAlertLevel` (NONE, GREEN, YELLOW, RED, EXPIRED). Đường dẫn màn hình: `/so-tam-dinh-chi`, `/so-dinh-chi`.

---

## Milestone 1 — Lát mỏng dùng được: một cửa ghi cho Vụ việc + sổ TĐC nhập tay (công tắc tắt)

Kết quả: TĐC/phục hồi Vụ việc đi qua sổ; người có quyền mở Sổ TĐC, thêm, sửa, xem, xoá bản ghi nhập tay. Bắt đầu bằng các ca kiểm ghim hành vi hiện có.

### Task 1: Ghim hành vi đổi trạng thái Vụ việc vào và ra Tạm đình chỉ
- **AC:** AC-R02, AC-R03
- **Tệp:** Tạo: `backend/src/incidents/incident-suspension-baseline.database.spec.ts`. Sửa: `.github/workflows/ci.yml` (thêm tệp vào Database Gate).
- **Phụ thuộc:** không
- **Việc:** Trên PostgreSQL thật, gọi `IncidentsService.updateStatus` với thân yêu cầu hiện nay: vào `TAM_DINH_CHI` từ `DANG_XAC_MINH`, `DA_PHAN_CONG`, `QUA_HAN`, `PHUC_HOI_NGUON_TIN`; ra `PHUC_HOI_NGUON_TIN`, `TDC_HET_THOI_HIEU`, `TDC_HTH_KHONG_KT`; thiếu số/ngày/lý do bị từ chối; thiếu căn cứ vẫn THÀNH CÔNG và `canCuTamDinhChi` giữ giá trị đang có (as-is H1). Ghim thêm: đích `DA_CHUYEN_VU_AN` qua route này bị từ chối 400 `BUSINESS_ACTION_REQUIRED`, chỉ `prosecute` tới được. Ghim: cột nào của `incidents` được ghi, dòng `incident_status_history`, dòng audit, hạn. Thêm nhóm ca cho các chuyển trạng thái không liên quan TĐC (tiếp nhận, phân công, giải quyết, không khởi tố).
- **Xong khi:** Spec xanh trên mã CHƯA sửa; gieo lỗi (đổi một cột ghi trong service) làm spec đỏ; tên tệp có trong `ci.yml`.

### Task 2: Ghim thực thi hành động pháp lý TĐC, ĐC, phục hồi của Vụ án
- **AC:** AC-R04
- **Tệp:** Tạo: `backend/src/cases/governance/legal-stay-baseline.database.spec.ts`. Sửa: `.github/workflows/ci.yml`.
- **Phụ thuộc:** không
- **Việc:** Trình → duyệt → thực thi `SUSPEND_INITIAL`, `DISCONTINUE_INITIAL`, `REVIEW_EXPIRY`, `DISCONTINUE_EXPIRED` (sau `REVIEW_EXPIRY`), `RESTORE_SUSPENDED` và một hành động không liên quan; ghim `cases.status`, `investigationPhase`, `case_status_history`, `CaseDecision`, hạn, hàng chờ thông báo của Vụ án (`case-outbox`); ghim rằng từ chối duyệt không đổi Vụ án. Dùng fixture của `legal-workflow.private-db.spec.ts`.
- **Xong khi:** Spec xanh trên mã chưa sửa; gieo lỗi vào `plan.status` làm đỏ; có trong `ci.yml`.

### Task 3: Ghim đường sửa thẳng `PUT /cases/:id` vào và ra TĐC/ĐC theo từng Vụ án đã nhận / chưa nhận quản trị
- **AC:** AC-R04, AC-R05
- **Tệp:** Tạo: `backend/src/cases/case-suspension-baseline.database.spec.ts`. Sửa: `.github/workflows/ci.yml`.
- **Phụ thuộc:** không
- **Việc:** Vụ án CHƯA nhận quản trị (không có `governanceRuleVersionId`, `fieldDefinitionVersionId`, `governanceRevision = 0`): `CasesService.update` sang `TAM_DINH_CHI` (đòi ngày QĐ có thật, tăng `soLanTamDinhChi`), sang `DINH_CHI`, quay lại `DANG_DIEU_TRA`, ở cả hai trạng thái của công tắc `CASE_GOVERNANCE_V1`. Vụ án ĐÃ nhận quản trị: đổi `status` và đổi cột pháp lý bị từ chối, cũng ở cả hai trạng thái công tắc (as-is H2: khoá theo từng Vụ án, không theo công tắc). Ghim thêm số trên thẻ "Tạm đình chỉ", "Đình chỉ" của `cases-stats.service` và thẻ nhóm `tam-dinh-chi` của `incidents-stats.service` trên cùng bộ dữ liệu.
- **Xong khi:** Spec xanh trên mã chưa sửa; có trong `ci.yml`.

### Task 4: Ghim số liệu Báo cáo TĐC, Phụ lục 1–6 và gói báo cáo tháng
- **AC:** AC-R01
- **Tệp:** Tạo: `backend/src/reports/tdac/tdac-baseline.database.spec.ts`, `backend/src/reports/tdac/__fixtures__/tdac-baseline.fixture.ts`, `backend/src/reports/monthly-package/monthly-report-stay-baseline.database.spec.ts`. Sửa: `.github/workflows/ci.yml`.
- **Phụ thuộc:** không
- **Việc:** Gieo một bộ hồ sơ cố định (Vụ việc, Vụ án ở TĐC, đã phục hồi, hết thời hiệu; lý do một giá trị và nhiều giá trị; nhiều tổ). Chạy `TdacService.computeTdcVuAn`, `computeTdcVuViec`, bộ xuất `reports/phu-luc-1-6` và `monthly-report-builder.service` (as-is H15) trên cùng bộ gieo; chốt mọi con số thành giá trị mong đợi viết tay từ dữ liệu gieo (không chép từ kết quả chạy). Ghi riêng nhóm "theo lý do" là nhóm DUY NHẤT được phép đổi ở Task 98.
- **Xong khi:** Spec xanh; fixture dùng lại được cho Task 90, Task 97, Task 98 và Task 102; có trong `ci.yml`.

### Task 5: Ghim phạm vi dữ liệu của bốn loại hồ sơ hiện có
- **AC:** AC-R11
- **Tệp:** Sửa: `backend/src/common/utils/scope-golden.spec.ts`, `backend/src/authz/enforce-end-to-end.database.spec.ts`.
- **Phụ thuộc:** không
- **Việc:** Bổ sung ca vàng cho `Petition`, `Incident`, `Case`, `WardAssignment` ở mọi mức (`OWN`, `TEAM`, `TEAM_OWN`, `TEAM_TREE`, `ALL`) cho đọc và ghi: điều kiện sinh ra và tập bản ghi thấy được trên CSDL thật. Đây là ảnh chụp phải giữ nguyên sau Task 10 (Task 10 phụ thuộc task này và chạy lại nguyên các ca vàng).
- **Xong khi:** Hai spec xanh trước khi thêm loại bản ghi mới; số ca vàng mới được ghi trong mô tả commit.

### Task 6: Ghim gộp tổ, đồng hồ quy trình, bộ nhắc hạn và các luồng chuyển hồ sơ
- **AC:** AC-R07, AC-R08, AC-R09, AC-R10
- **Tệp:** Sửa: `backend/src/teams/team-merge.database.spec.ts`, `backend/src/scheduler/deadline-reminder.database.spec.ts`. Tạo: `backend/src/processing-flow/records/processing-pause-suspension.database.spec.ts`.
- **Phụ thuộc:** không
- **Việc:** (a) Gộp tổ và hoàn tác với tổ nguồn đang giữ Vụ việc/Vụ án TĐC: ghim số bản ghi chuyển và trả lại. (b) Hồ sơ TĐC dừng đồng hồ; mở lại thì hạn bước dời đúng thời gian dừng. (c) Bộ nhắc hạn hôm nay không nhắc hồ sơ TĐC (ghim kết quả, kể cả lý do hiện nay là "coi như kết thúc"). (d) Xác nhận bằng cách chạy: `incidents-handoff.integration.spec.ts`, `incidents-prosecution-integrity.spec.ts`, `teams/team-ward-charges.database.spec.ts` xanh và ghi tên chúng vào `docs/evidence-report.md` là đường cơ sở của AC-R09, AC-R10.
- **Xong khi:** Ba spec xanh trên mã chưa sửa; spec mới thuộc mẫu `src/processing-flow/.*` đã có trong Database Gate.

### Task 108: Kê mọi chỗ ghi trạng thái của Vụ việc, Vụ án và ghim các đường lọt của "một cửa"
- **AC:** AC-R12, AC-116
- **Tệp:** Tạo: `backend/src/stay-register/stay-status-writers.inventory.md` (bảng kê có tệp:dòng), `backend/src/incidents/incident-status-side-doors-baseline.database.spec.ts`, `backend/src/cases/case-status-side-doors-baseline.database.spec.ts`. Sửa: `.github/workflows/ci.yml`.
- **Phụ thuộc:** không (thứ tự thực thi: ngay sau khi xong nhóm ghim hành vi, trước task lược đồ)
- **Việc:** Bằng trình biên dịch TypeScript, liệt kê mọi lời gọi `incident.update/updateMany/create` và `case.update/updateMany/create` có khoá `status` trong `backend/src` (kể cả CLI); ghi bảng kê và số đếm. Ghim hành vi các đường as-is H11–H14, H16 trên PostgreSQL thật: (a) phân công ĐTV đơn (`assignInvestigator`) và hàng loạt cho Vụ việc ở từng trạng thái không kết thúc: Vụ việc sang `DANG_XAC_MINH` khi có ĐTV, KỂ CẢ Vụ việc đang `TAM_DINH_CHI` (đây là hành vi sẽ đổi ở Task 109, ghi rõ trong tên ca); (b) `POST /cases` kèm `status` TĐC/ĐC hiện được nhận; (c) `PUT /incidents/:id` hiện ghi các cột TĐC/phục hồi/thời hiệu; (d) xoá mềm chỉ ở `TIEP_NHAN`; (e) CLI di trú ghi `status` thẳng (chỉ kê, không chạy).
- **Xong khi:** Hai spec xanh trên mã CHƯA sửa và có trong `ci.yml`; bảng kê lần theo cả đối tượng dữ liệu dựng riêng rồi mới truyền vào lệnh ghi (ví dụ `ap-trang-thai-he-cu.ts:309`, `cases.service.ts:2404`), không chỉ lời gọi có khoá `status` viết thẳng; bảng kê có số đếm cho Vụ việc và cho Vụ án, được Task 15 và Task 113 dùng làm danh sách cho phép ban đầu.

### Task 7: Lược đồ và migration của sổ
- **AC:** AC-88, AC-94, AC-120
- **Tệp:** Sửa: `backend/prisma/schema.prisma`. Tạo: `backend/prisma/migrations/<timestamp>_stay_register/migration.sql`, `backend/scripts/rollback/stay-register-down.sql`, `backend/src/stay-register/stay-schema.database.spec.ts`. Sửa: `.github/workflows/ci.yml` (thêm mẫu `src/stay-register/.*\.database\.spec\.ts`).
- **Phụ thuộc:** không
- **Việc:** Thêm 9 model và các enum đã nêu ở "Bản đồ tệp" theo mục 7.1 của SPEC. `StayEntry` có đủ trường của quyết định F9: QĐ ghi nhận hết thời hiệu (số, ngày, kết quả, lý do); lúc kết thúc và ảnh chụp giá trị lúc kết thúc; ảnh chụp hồ sơ gốc trước phục hồi/ghi nhận (trạng thái, hạn, cột cũ, id các dòng lịch sử đã sinh); ảnh chụp lúc gộp (giá trị trước và sau của bản ghi đích, bị can được chép, dấu phiên bản của bản ghi đích); cờ "đã từng gắn hồ sơ", "đã xác nhận hết thời hiệu"; thế hệ mức và mức đã báo; khoá yêu cầu chống trùng. `StayImportBatch` có cột loại (EXCEL / LEGACY) và `StayImportBatchRow` nối lượt với bản ghi (một bản ghi thuộc nhiều lượt); `StayImportPreview` (người tạo, nội dung, hết hạn, đã dùng lúc); `StayCodeCounter` (sổ, năm, số đã cấp); cột `capDoToiPham`, `ngayXayRa` cho `Incident` (cho phép trống); cột `defaultSeverity` cho `Crime`; hai giá trị `NotificationType`: `STAY_ALERT_LEVEL`, `STAY_ALERT_DIGEST`. Ràng buộc CSDL: HAI chỉ mục duy nhất từng phần riêng "một bản ghi ACTIVE cho mỗi (sổ, Vụ việc)" và "mỗi (sổ, Vụ án)" (BR-02); CHECK "loại hồ sơ khớp khoá ngoại" (INCIDENT thì không có khoá Vụ án và ngược lại); khoá yêu cầu duy nhất; khoá duy nhất (sổ, năm) của `stay_code_counters`; CHECK "sổ DISCONTINUATION thì loại hồ sơ là CASE" (BR-01); CHECK "đúng một trong hai khoá hồ sơ gốc hoặc cả hai trống"; khoá duy nhất của `stay_alert_sent` (bản ghi, thế hệ mức, người nhận, số thứ tự nhắc lại); mọi quan hệ `Restrict` trừ con của bản ghi. Chèn dòng `feature_flags` `stay-register` ở trạng thái tắt trong migration (cờ không có dòng đọc là BẬT). Dùng `CREATE INDEX` thường, không `CONCURRENTLY`. Kịch bản lùi gỡ bảng, cột, không gỡ giá trị enum, và TỰ TỪ CHỐI chạy (RAISE EXCEPTION) khi sổ đã có bản ghi nguồn MANUAL/EXCEL hoặc có dòng rà soát (F13).
- **Xong khi:** `prisma migrate deploy` chạy trên CSDL trống và trên CSDL đang có dữ liệu mẫu; spec chứng minh từng ràng buộc từ chối đúng (bản ghi ACTIVE thứ hai cho cùng Vụ việc, cho cùng Vụ án; sổ ĐC loại Vụ việc; loại hồ sơ không khớp khoá ngoại; khoá yêu cầu trùng); kịch bản lùi chạy được khi sổ trống và từ chối khi có một bản ghi nhập tay; chạy kịch bản lùi rồi migrate lại không lỗi; `npm run gen:enums` đã chạy.

### Task 8: Quyết định gộp tổ cho các khoá ngoại mới tới `teams`
- **AC:** AC-110
- **Tệp:** Sửa: `backend/src/teams/team-merge.service.ts`, `backend/src/teams/team-merge.database.spec.ts`.
- **Phụ thuộc:** Task 6, Task 7
- **Việc:** Cổng "every foreign key to teams has a decision" sẽ đỏ ngay khi Task 7 thêm `stay_entries.assignedTeamId`. Khai chiến lược: gộp tổ chuyển bản ghi sổ của tổ nguồn sang tổ đích, ghi `TeamRecordMoveItem`; hoàn tác trả lại, không ghi đè bản ghi đã đổi tổ sau đó.
- **Xong khi:** Ca "knows what to do with every reference" xanh; ca mới: gộp chuyển N bản ghi sổ, hoàn tác trả đúng N, bản ghi đã đổi tay được để yên và được báo.

### Task 9: Hai tài nguyên quyền và manifest của module
- **AC:** AC-74
- **Tệp:** Sửa: `backend/prisma/permission-resources.ts`, `backend/prisma/seed-permissions.ts`, `backend/src/app.module.ts`, `frontend/src/locales/permissions.vi.ts`, `backend/src/authz/permission-resources.gate.spec.ts`. Tạo: `backend/src/stay-register/feature.manifest.ts`, `backend/src/stay-register/stay-register.module.ts`.
- **Phụ thuộc:** Task 7
- **Việc:** Khai `SuspensionEntry`, `DiscontinuationEntry` nhóm `business`, `recordScope` kiểu `own` với `ownerField: custodyOfficerId`; cặp cơ bản `read/write/edit/delete`, cặp thêm `import`, `restore`, `recordReview`, `adjustLimitation`, `exportFull`. Seed chỉ cấp cho ADMIN. Manifest `key: 'stay-register'`, `defaultEnabled: false`, liệt kê đủ 18 cặp quyền. Nhãn tiếng Việt cho từng tài nguyên và cặp thêm.
- **Xong khi:** `permission-resources.gate.spec.ts` xanh (mọi cặp có nhãn, mọi cặp được seed); seed chạy hai lần không đổi gì; vai trò khác ADMIN không có cặp nào.

### Task 10: Hai loại bản ghi mới trong bộ máy phạm vi
- **AC:** AC-R11
- **Tệp:** Sửa: `backend/src/common/utils/precise-scope.ts`, `backend/src/common/utils/scope-filter.util.ts`, `backend/src/authz/authz-scope.service.ts`, `backend/src/authz/record-readers.ts`, và các spec cùng tên; `backend/src/common/utils/scope-fields.gate.spec.ts`, `backend/src/authz/role-readers.gate.spec.ts`.
- **Phụ thuộc:** Task 5, Task 9
- **Việc:** Thêm `SuspensionEntry`, `DiscontinuationEntry` vào `RECORD_SUBJECTS`, `OWNER_FIELD` (`custodyOfficerId`), `SCOPED_ACTIONS` (`restore`, `recordReview`, `adjustLimitation`, `import`, `exportFull`). Bản ghi không có `assignedTeamId` chỉ nằm trong phạm vi `ALL` (BR-28, G-07): không dùng nhánh `assignedTeamId: null` của danh sách cũ cho hai loại này. `readersOf` trả người đọc của bản ghi sổ.
- **Xong khi:** Ca vàng của Task 5 KHÔNG đổi một dòng; ca mới cho hai loại ở năm mức xanh; các cổng `scope-subject`, `scope-fields`, `role-readers` xanh.

### Task 11: Cấp mã `TDC-<năm>-<5 số>` và `DC-<năm>-<5 số>` từ bộ đếm riêng của sổ
- **AC:** AC-16, AC-118
- **Tệp:** Tạo: `backend/src/stay-register/stay-entry-code.ts`, `backend/src/stay-register/stay-entry-code.database.spec.ts`.
- **Phụ thuộc:** Task 7
- **Việc:** `nextStayCode(tx, register, decisionDate)`: bộ đếm riêng theo (sổ, năm) ở bảng `stay_code_counters`, năm là NĂM CỦA NGÀY QĐ (thiếu ngày QĐ thì năm tạo); tăng bằng `INSERT … ON CONFLICT DO UPDATE … RETURNING` trong giao dịch của lệnh tạo, thử lại khi xung đột tuần tự hoá; số đã cấp không dùng lại khi bản ghi bị xoá. Không đụng `DocumentNumbersService` và các mẫu số của nó (K-07). Ca: QĐ năm 1999 ra `TDC-1999-00001` (E-12); 20 lệnh tạo song song không trùng mã; dãy số của các loại văn bản khác không đổi.
- **Xong khi:** Spec CSDL xanh, gồm ca song song và ca năm cũ.

### Task 12: Luật thuần của bản ghi sổ và bảng mã lỗi
- **AC:** AC-33, AC-79
- **Tệp:** Tạo: `backend/src/stay-register/stay-entry.rules.ts`, `stay-entry.rules.spec.ts`, `stay-register.codes.ts`, `stay-errors.ts`, `stay-errors.spec.ts`.
- **Phụ thuộc:** Task 7
- **Việc:** Hàm thuần: vòng đời bản ghi (bảng 7.2); trạng thái đích khi phục hồi Vụ việc (BR-05: `QUA_HAN`/`PHUC_HOI_NGUON_TIN` → `DA_PHAN_CONG` khi có ĐTV, ngược lại `DANG_XAC_MINH`); kiểm ô bắt buộc theo nguồn (BR-27) và "chỉ ép ô vừa đổi" cho bản ghi mang cờ thiếu thông tin; kiểm dữ liệu vô lý (ngày QĐ tương lai, trước ngày tiếp nhận, ngày xảy ra sau ngày tiếp nhận, năm sinh ngoài 1900–năm nay, số QĐ quá 50 ký tự); khoá trùng (BR-15: bỏ khoảng trắng, không phân biệt hoa thường); số "Lần thứ" (BR-07). Mỗi lỗi một mã.
- **Xong khi:** Unit test phủ mọi nhánh; mỗi mã lỗi có đúng một chỗ ném.

### Task 13: `StayRegisterService` — tạm đình chỉ Vụ việc qua một cửa
- **AC:** AC-22, AC-25, AC-30, AC-31
- **Tệp:** Tạo: `backend/src/stay-register/stay-register.service.ts`, `backend/src/stay-register/stay-incident-door.database.spec.ts`.
- **Phụ thuộc:** Task 10, Task 11, Task 12
- **Việc:** `suspendIncident(tx, input, actor)`: khoá dòng Vụ việc, so `expectedUpdatedAt`, từ chối khi đã có bản ghi ACTIVE (kèm mã bản ghi đó), ghi trạng thái trước, tạo bản ghi nguồn FROM_INCIDENT với "Lần thứ", ghi các cột TĐC cũ của Vụ việc (số, ngày QĐ, lý do, căn cứ, `soLanTamDinhChiVV` không bao giờ giảm), lịch sử trạng thái, `StayEntryChange`, audit — một giao dịch. Mặc định đơn vị lưu giữ = tổ đang giữ, cán bộ quản lý = ĐTV. Lệnh mang khoá yêu cầu (gửi lại cùng khoá không tạo bản ghi thứ hai).
- **Xong khi:** Spec CSDL: tạo đúng một bản ghi; ép lỗi ở bước tạo bản ghi thì trạng thái Vụ việc không đổi; gọi hai lần song song chỉ một lần thắng; TĐC lần hai sau phục hồi ra "Lần thứ 2" và cột số lần = 2; cột cũ khớp bản ghi.

### Task 14: `StayRegisterService` — phục hồi Vụ việc về trạng thái trước
- **AC:** AC-32, AC-33, AC-34, AC-37
- **Tệp:** Sửa: `backend/src/stay-register/stay-register.service.ts`, `backend/src/incidents/incidents.constants.ts`, `backend/src/stay-register/stay-incident-door.database.spec.ts`. Đọc (không sửa): bộ quy tắc hạn có phiên bản `backend/src/deadline-rules/` (khoá `THOI_HAN_PHUC_HOI`) và bộ gác hạn của quy trình xử lý (`assertDeadlineNotManaged`).
- **Phụ thuộc:** Task 13
- **Việc:** `restoreIncident(tx, input, actor)`: kiểm số, ngày QĐ (không trước ngày QĐ TĐC, không sau hôm nay), căn cứ; ghi HAI dòng lịch sử, mốc Phục hồi (→ `PHUC_HOI_NGUON_TIN`) trước, dòng trạng thái đích theo Task 12 sau đó đúng 1 mili giây, bằng đường chuyển riêng chỉ dịch vụ sổ dùng (K-04); hạn giải quyết = ngày QĐ phục hồi + số ngày của quy tắc hạn có phiên bản `THOI_HAN_PHUC_HOI` (30 ngày; không thêm khoá cài đặt), còn Vụ việc do quy trình xử lý giữ hạn thì KHÔNG ghi hạn (BR-30); trước khi ghi, lưu ảnh chụp hồ sơ gốc (trạng thái, hạn, cột cũ) và id hai dòng lịch sử vào bản ghi để Task 90 huỷ được; ghi cột phục hồi và `ketQuaPhucHoiVuViec`; bản ghi thành RESTORED. Hồ sơ gốc không còn ở TĐC → từ chối, nêu trạng thái hiện tại.
- **Xong khi:** Spec CSDL: về đúng `DANG_XAC_MINH` và `DA_PHAN_CONG`; hai dòng lịch sử cách nhau 1 mili giây, đúng thứ tự; QĐ 05/12/2026 ra hạn 04/01/2027; Vụ việc do quy trình giữ hạn không bị ghi hạn; hai người cùng phục hồi thì một người nhận 409; ngày sai trả mã lỗi theo ô.

### Task 15: Nối `PATCH /incidents/:id/status` vào cửa ghi
- **AC:** AC-R02, AC-R03, AC-81, AC-101, AC-116
- **Tệp:** Sửa: `backend/src/incidents/incidents.service.ts`, `backend/src/incidents/incidents.module.ts`, `backend/src/incidents/dto/` (ô tuỳ chọn của sổ), `backend/src/incidents/incident-suspension-baseline.database.spec.ts`. Tạo: `backend/src/stay-register/stay-status-writers.gate.spec.ts`, `stay-status-writers.allowlist.ts`.
- **Phụ thuộc:** Task 1, Task 14, Task 108
- **Việc:** `updateStatus` sang `TAM_DINH_CHI` gọi `suspendIncident` (thân cũ vẫn nhận; bản ghi mang cờ "Thiếu thông tin"). Sang `PHUC_HOI_NGUON_TIN` được nhận như lệnh phục hồi và đi tiếp về trạng thái trước, thiếu căn cứ thì để trống (BR-31); hồ sơ TĐC chưa có bản ghi thì tạo bản ghi nguồn LEGACY rồi đóng. Việc này chạy cả khi công tắc tắt. Thân cũ thiếu căn cứ vẫn được nhận (F5). Cổng một cửa, GIAI ĐOẠN 1 (Vụ việc): đọc mã bằng trình biên dịch TypeScript, liệt kê mọi chỗ ghi `status` của `Incident` và mọi chỗ ghi các cột TĐC cũ của Vụ việc, so với `stay-status-writers.allowlist.ts` (tệp, hàm, lý do, số đếm ghim; khởi từ bảng kê Task 108). Chỗ ghi ngoài danh sách hoặc số đếm lệch làm cổng đỏ; chỗ ghi đưa `Incident` vào/ra `TAM_DINH_CHI` chỉ được nằm trong `stay-register.service.ts`. Cổng có ca gieo lỗi và không xanh khi tìm thấy 0 chỗ ghi. Phần Vụ án của cổng bật ở Task 113.
- **Xong khi:** Spec đường cơ sở của Task 1 xanh với các khẳng định mới (có bản ghi sổ; phục hồi về trạng thái trước); các chuyển trạng thái không liên quan TĐC không đổi; cổng đỏ khi thêm một chỗ ghi lậu.

### Task 109: Phân công ĐTV không đưa Vụ việc ra khỏi TĐC; `PUT /incidents/:id` bỏ qua cột do sổ ghi
- **AC:** AC-R12, AC-115
- **Tệp:** Sửa: `backend/src/incidents/incidents.service.ts` (`assignInvestigator`, `update`), `backend/src/incidents/bulk/incidents.bulk.service.ts`, `backend/src/incidents/incident-status-side-doors-baseline.database.spec.ts`, `incidents.bulk.service.spec.ts`, `backend/src/stay-register/stay-status-writers.allowlist.ts`.
- **Phụ thuộc:** Task 15, Task 108
- **Việc:** Phân công đơn và hàng loạt: Vụ việc đang `TAM_DINH_CHI` chỉ đổi ĐTV (và tổ), `status` giữ nguyên, không thêm dòng lịch sử trạng thái, bản ghi sổ vẫn ACTIVE; mọi trạng thái khác giữ hành vi đã ghim ở Task 108. `update`: gỡ các cột do sổ ghi (số, ngày QĐ TĐC, lý do, căn cứ, số và ngày QĐ phục hồi, kết quả phục hồi, ngày hết thời hiệu, rà soát) khỏi danh sách được ghi; thân yêu cầu vẫn mang chúng thì bỏ qua, không lỗi, các ô khác lưu bình thường. `POST /incidents` (trạng thái luôn Tiếp nhận) không đổi. Cập nhật số đếm của danh sách cho phép.
- **Xong khi:** Spec Task 108 xanh với đúng MỘT nhóm ca đổi kỳ vọng (Vụ việc đang TĐC); ca `PUT` gửi cột của sổ: 200, cột giữ giá trị của sổ; cổng Task 15 xanh.

### Task 16: Lệnh nhập tay, sửa, xoá bản ghi sổ
- **AC:** AC-13, AC-16, AC-17, AC-20, AC-70, AC-71, AC-94, AC-106
- **Tệp:** Tạo: `backend/src/stay-register/stay-entry-command.service.ts`, `stay-entry-commands.database.spec.ts`, `dto/create-stay-entry.dto.ts`, `dto/update-stay-entry.dto.ts`.
- **Phụ thuộc:** Task 11, Task 12, Task 10
- **Việc:** Tạo (nguồn MANUAL, có `requestKey` chống tạo trùng khi bấm hai lần hoặc gửi lại sau mất mạng); trùng QĐ trả mã "trùng" kèm mã bản ghi, gửi lại với cờ xác nhận thì tạo. Sửa: so `updatedAt`, ghi từng ô đổi vào `StayEntryChange`; đổi đơn vị lưu giữ phải trong phạm vi ghi; sửa ngày QĐ sang năm khác không đổi mã. Xoá cứng chỉ khi nguồn MANUAL/EXCEL, chưa từng gắn hồ sơ, đang ACTIVE; trả số bị can, số dòng rà soát cho hộp xác nhận; ngoài điều kiện → từ chối với mã "mời lưu trữ". Từ chối sổ ĐC loại Vụ việc. Thứ tự xoá con trước cha (mọi quan hệ Restrict).
- **Xong khi:** Spec CSDL phủ từng nhánh trên, gồm 409 khi hai người cùng sửa (dữ liệu người lưu trước còn nguyên) và `requestKey` lặp chỉ tạo một bản ghi.

### Task 17: Truy vấn danh sách và chi tiết tối thiểu, đúng phạm vi
- **AC:** AC-75, AC-76, AC-96, AC-111
- **Tệp:** Tạo: `backend/src/stay-register/stay-entry-query.service.ts`, `stay-entry-query.database.spec.ts`.
- **Phụ thuộc:** Task 10, Task 16
- **Việc:** Danh sách phân trang 20 dòng theo sổ và loại hồ sơ, chi tiết một bản ghi. Điều kiện đọc = phạm vi của tài nguyên sổ VÀ, khi bản ghi gắn hồ sơ gốc, người xem đọc được hồ sơ gốc đó (BR-18, kể cả Vụ án hạn chế). Ngoài phạm vi trả "không tìm thấy". Một hàm dựng `where` dùng chung (`stayReadWhere`) là nơi DUY NHẤT áp chính sách đọc, dùng cho danh sách, thẻ, tìm kiếm, xuất, ô chọn, lịch sử, báo trùng khi nhập và lọc người nhận chuông về sau (F11; ca kiểm trọn các đường ở Task 118).
- **Xong khi:** Spec CSDL: `OWN` chỉ thấy bản ghi mình là cán bộ quản lý; `TEAM` không thấy tổ con; `TEAM_TREE` thấy tổ con; `ALL` thấy cả bản ghi không có đơn vị; tổ A không thấy tổ B; người không đọc được Vụ án hạn chế không thấy bản ghi gắn nó.

### Task 18: Controller `/stay-register` và các lớp gác
- **AC:** AC-74, AC-81
- **Tệp:** Tạo: `backend/src/stay-register/stay-register.controller.ts`, `stay-register.controller.spec.ts`. Sửa: `backend/src/stay-register/stay-register.module.ts`.
- **Phụ thuộc:** Task 16, Task 17
- **Việc:** Route `GET /stay-register/entries`, `GET /stay-register/entries/:id`, `POST`, `PATCH`, `DELETE`; tham số `register` chọn tài nguyên quyền. Mọi route: đăng nhập, `@FeatureFlag('stay-register')`, quyền theo tài nguyên, phạm vi. Ca cho công tắc tắt (404), thiếu quyền (403).
- **Xong khi:** Spec controller xanh; ca `permission-resources.gate.spec.ts` "every pair a route asks for is in the catalogue" xanh.

### Task 19: Khung tính năng frontend: manifest, menu, route, API, chữ
- **AC:** AC-01, AC-81
- **Tệp:** Tạo: `frontend/src/features/stay-register/feature.manifest.ts`, `index.ts`, `menu.ts`, `routes.tsx`, `api.ts`, `types.ts`, `errors.ts`, `__tests__/menu.test.ts`, `__tests__/errors.test.ts`, `frontend/src/locales/stayRegister.vi.ts`. Sửa: `frontend/src/lib/features/__tests__/featureRegistry.test.tsx`.
- **Phụ thuộc:** Task 18
- **Việc:** Nhóm menu "Tạm đình chỉ – Đình chỉ" ngay dưới Vụ án (đặt `order` tường minh), hai mục con với `quyen: ['read:SuspensionEntry']` và `['read:DiscontinuationEntry']`. Route `/so-tam-dinh-chi`, `/so-tam-dinh-chi/new`, `/:id`, `/:id/edit` (và bộ `/so-dinh-chi`). `errors.ts` dịch từng mã lỗi của `stay-register.codes.ts` thành lời; test bắt mã chưa có lời.
- **Xong khi:** `quyenMenu.gate.test.ts`, `featureRegistry.test.tsx`, `taiNguyenQuyenDungMayChu.gate.test.ts` xanh; công tắc tắt thì không có menu, route trả trang không tìm thấy.

### Task 20: Cổng cấm `<select>` thường trong thư mục tính năng
- **AC:** AC-80
- **Tệp:** Tạo: `frontend/src/pages/__tests__/soKhongDungSelectThuong.gate.test.ts`.
- **Phụ thuộc:** Task 19
- **Việc:** Đọc mọi `.tsx` dưới `frontend/src/features/stay-register/` và `frontend/src/pages/stay-register/` bằng trình biên dịch TypeScript (không khớp chuỗi): thẻ JSX `select`, `datalist`, hay `option` làm cổng đỏ. Danh sách tệp các hộp thoại mới đặt ở module cũ (Task 23, Task 45) được khai trong cổng. Có ca gieo lỗi (chuỗi nguồn chứa `<select>`) và khẳng định số tệp đã quét lớn hơn 0.
- **Xong khi:** Cổng xanh trên mã hiện có, đỏ với ca gieo.

### Task 21: Danh sách Sổ TĐC tối thiểu (S-01)
- **AC:** AC-02, AC-09
- **Tệp:** Tạo: `frontend/src/pages/stay-register/SuspensionRegisterListPage.tsx`, `frontend/src/pages/stay-register/__tests__/SuspensionRegisterListPage.test.tsx`, `frontend/src/features/stay-register/columns.tsx`.
- **Phụ thuộc:** Task 19
- **Việc:** Dựng trên `components/shared/ListPageShell` (bảng dùng chung): hai thẻ loại "Vụ việc", "Vụ án" kèm số lượng; bộ cột của AC-02 cho từng loại (khai một lần trong `columns.tsx`); nút "+ Tạo mới" theo quyền `write`; ba trạng thái trống riêng (chưa có bản ghi, không có kết quả theo lọc, tải lỗi kèm Thử lại).
- **Xong khi:** Test màn: đúng bộ cột cho từng thẻ loại; ba trạng thái trống hiện ba lời khác nhau; người không có `write` không thấy nút tạo.

### Task 22: Form bản ghi tối thiểu (S-02): thêm, sửa, xem, xoá
- **AC:** AC-11, AC-13, AC-16, AC-17, AC-18, AC-20, AC-70
- **Tệp:** Tạo: `frontend/src/pages/stay-register/StayEntryFormPage.tsx`, `__tests__/StayEntryFormPage.test.tsx`, `frontend/src/features/stay-register/formModel.ts`, `__tests__/formModel.test.ts`.
- **Phụ thuộc:** Task 20, Task 21
- **Việc:** Ba chế độ với tiêu đề đúng AC-11; ô bắt buộc có dấu *; lỗi cạnh ô, dữ liệu đã nhập giữ nguyên; F2 lưu (nút khoá khi đang gửi, gửi kèm `requestKey`), Esc huỷ có hỏi lại; hộp "Mở bản ghi đã có / Vẫn lưu" khi trùng QĐ; 409 hiện "Bản ghi đã được người khác thay đổi" kèm nút tải lại; lưu xong về danh sách và tô sáng dòng mới; nút Xoá (F3) với hộp xác nhận nêu mã, số bị can, số dòng rà soát. Form nhập tay KHÔNG có ô hồ sơ gốc. Mọi ô chọn là `FKSelect`.
- **Xong khi:** Test form phủ các nhánh trên; cổng Task 20 xanh; `npx tsc -b` sạch.

### Task 23: Hộp thoại Tạm đình chỉ Vụ việc (S-10) và dải liên kết sổ
- **AC:** AC-23, AC-24, AC-25
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/SuspendIncidentDialog.tsx`, `__tests__/SuspendIncidentDialog.test.tsx`, `components/RegisterLinkBanner.tsx`. Sửa: `frontend/src/features/_shared/modals/StatusTransitionModalProvider.tsx`, `frontend/src/pages/incidents/IncidentFormPage.tsx`, `frontend/src/pages/incidents/IncidentListPageShell.tsx`.
- **Phụ thuộc:** Task 15, Task 19
- **Việc:** Đích `TAM_DINH_CHI` của hộp đổi trạng thái mở S-10 (không phụ thuộc công tắc): ô của L1, điền sẵn từ Vụ việc, mặc định đơn vị = tổ đang giữ, cán bộ = ĐTV; ô căn cứ BẮT BUỘC ở hộp thoại này (lỗi cạnh ô), dù API cũ không bắt buộc. Lưu xong: thông báo "Đã tạm đình chỉ, mã sổ TDC-…"; liên kết và dải "Đang tạm đình chỉ, bản ghi sổ TDC-…" chỉ hiện khi có `read:SuspensionEntry` và công tắc bật (BR-39); dòng danh sách đổi trạng thái tại chỗ. Lỗi "đã có bản ghi" dẫn tới bản ghi; 409 báo "Hồ sơ đã thay đổi".
- **Xong khi:** Test hộp thoại và test form Vụ việc: điền sẵn đúng, hai nhánh quyền của liên kết, hai nhánh lỗi; `IncidentListPageShell.test.tsx` xanh.

### Task 24: Hộp thoại Phục hồi (S-06) cho bản ghi gắn Vụ việc
- **AC:** AC-32, AC-37, AC-40
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/RestoreDialog.tsx`, `__tests__/RestoreDialog.test.tsx`. Sửa: `backend/src/stay-register/stay-register.controller.ts` (`POST /stay-register/entries/:id/restore`), `frontend/src/pages/stay-register/StayEntryFormPage.tsx`.
- **Phụ thuộc:** Task 14, Task 22
- **Việc:** Hộp thoại nêu "Hồ sơ … sẽ trở về trạng thái …" trước khi xác nhận; số, ngày QĐ, căn cứ, kết quả (danh mục, `FKSelect`); lỗi cạnh ô; 409 mời tải lại. Xong: "Đã phục hồi, hồ sơ … trở về trạng thái …" kèm liên kết mở hồ sơ gốc; bản ghi RESTORED hiện chỉ đọc, chỉ còn sửa Ghi chú, không còn nút Phục hồi. Máy chủ từ chối sửa ô khác Ghi chú của bản ghi RESTORED.
- **Xong khi:** Test hộp thoại; ca CSDL "chỉ Ghi chú sửa được sau phục hồi"; chạy tay luồng V-01 → V-02 → V-03 trên máy với công tắc bật.

---

## Milestone 2 — Thời hiệu và cài đặt

### Task 25: Hàm thuần tính ngày hết thời hiệu
- **AC:** AC-44, AC-45, AC-46
- **Tệp:** Tạo: `backend/src/stay-register/limitation.ts`, `limitation.spec.ts`.
- **Phụ thuộc:** Task 7
- **Việc:** `computeLimitation({ severity, occurredOn, receivedOn, years })` trả ngày, cách tính (BY_OCCURRENCE / PROVISIONAL), dòng giải thích có cấu trúc (mốc, số năm) hoặc "chưa đủ dữ liệu". Giữ ngày và tháng; 29/02 thành 28/02 khi năm đích không nhuận. Ca từ SPEC: NT + 08/03/2018 → 08/03/2028; ĐBNT + 29/02/2004 → 29/02/2024; INT + 29/02/2020 → 28/02/2025; thiếu ngày xảy ra → tính từ ngày tiếp nhận, PROVISIONAL; thiếu phân loại hoặc cả hai ngày → không tính.
- **Xong khi:** Unit test xanh với đủ các ví dụ trên và bốn phân loại.

### Task 26: Hàm thuần tính mức cảnh báo
- **AC:** AC-49
- **Tệp:** Tạo: `backend/src/stay-register/alert-level.ts`, `alert-level.spec.ts`.
- **Phụ thuộc:** Task 25
- **Việc:** `alertLevelOf(expiresOn, todayVn, thresholds)`: mốc ngưỡng X tháng = D lùi X tháng lịch, kẹp về cuối tháng; trước X1 NONE, từ X1 GREEN, từ X2 YELLOW, từ X3 RED, sau D EXPIRED. Trả thêm "còn N tháng M ngày" / "đã hết N ngày" cho cột Thời hiệu. Ca ranh giới đúng bảng của AC-49 (D = 28/02/2027, 31/05/2027, 15/08/2027; ngày D còn RED, D + 1 là EXPIRED).
- **Xong khi:** Unit test xanh với mọi ranh giới của AC-49.

### Task 27: Khoá cài đặt của sổ và kiểm tra giá trị
- **AC:** AC-55
- **Tệp:** Sửa: `backend/src/common/constants/settings-keys.constants.ts`, `backend/src/settings/settings.service.ts`, `settings.service.spec.ts`. Tạo: `backend/src/stay-register/stay-settings.ts`, `stay-settings.spec.ts`.
- **Phụ thuộc:** Task 26
- **Việc:** Khoá mới có mặc định: số năm thời hiệu ×4 (5/10/15/20), ngưỡng ×3 (12/6/3), kỳ rà soát (1 tháng), số ngày nhắc lại (7), thời hạn huỷ phục hồi (7 ngày). KHÔNG có khoá thời hạn sau phục hồi: Task 14 đọc quy tắc hạn có phiên bản `THOI_HAN_PHUC_HOI`. Từ chối kèm mã lỗi: số không dương, ngưỡng không giảm dần. Đổi cài đặt ghi audit. `readStaySettings(db)` là nơi đọc duy nhất.
- **Xong khi:** Unit test của kiểm tra giá trị; spec settings xanh; mặc định có khi CSDL chưa có dòng.

### Task 28: Phân loại tội phạm và ngày xảy ra của Vụ việc
- **AC:** AC-26
- **Tệp:** Sửa: `backend/src/incidents/dto/` (create, update, query), `backend/src/incidents/incidents.service.ts`, `backend/src/common/tim-kiem/khai/vu-viec.khai.ts`, `backend/src/incidents/xuat-danh-sach-vu-viec.ts`, `frontend/src/pages/incidents/IncidentFormPage.tsx`, `incident-form.types.ts`, `buildIncidentPayload.ts`, `mergeIncidentApiToFormData.ts`, `frontend/src/features/incidents/list-filters.ts`, và spec/test đi kèm.
- **Phụ thuộc:** Task 7
- **Việc:** Lưu và trả `capDoToiPham`, `ngayXayRa`; ô "Phân loại tội phạm" là `FKSelect` bốn mức (dùng `{ENUM}_OPTIONS` của `frontend/src/shared/enums`); bộ lọc danh sách Vụ việc theo phân loại. Ô rỗng gửi `null`. Chạy `npm run gen:tim-kiem` nếu khai tìm kiếm đổi.
- **Xong khi:** Ca "update whitelist persists" của `incidents.service.spec.ts` có hai ô mới; test form lưu và hiện lại đúng; lọc danh sách đúng; các cổng `timKiemCotKhai`, `khaiCotXuat`, `cotDanhSachPhaiTroDungCotForm` xanh.

### Task 29: Mức mặc định theo điều luật và tội danh viết tắt
- **AC:** AC-14
- **Tệp:** Sửa: `backend/src/crimes/crimes.service.ts`, `crimes.controller.ts`, `backend/src/crimes/dto/`, `crimes.service.spec.ts`, `frontend/src/components/CrimeSelect.tsx`, `frontend/src/pages/directories/DirectoriesPage.tsx`.
- **Phụ thuộc:** Task 7
- **Việc:** API điều luật trả `defaultSeverity` và tên viết tắt; quản trị sửa được mức mặc định ở màn Danh mục (ô `FKSelect`, cho phép trống; ban đầu trống cho mọi điều luật, G-12).
- **Xong khi:** Spec crimes xanh; test màn Danh mục lưu và xoá được mức mặc định.

### Task 30: Ba loại danh mục mới của sổ
- **AC:** AC-06
- **Tệp:** Sửa: `backend/prisma/seed-directory-types.ts`, `seed-directory-types.spec.ts`, `frontend/src/pages/directories/DirectoriesPage.tsx`.
- **Phụ thuộc:** Task 7
- **Việc:** Nạp sẵn "Tình trạng hồ sơ" (Kiểm diện, Chưa kiểm diện, Mất), "Kết quả giải quyết của sổ" (bộ Vụ việc, bộ Vụ án theo mục 7.1), "Kết luận rà soát" (Tiếp tục TĐC, Đề xuất phục hồi, Đề xuất đình chỉ, Khác). Seed idempotent; quản trị thêm, sửa, ngừng được như danh mục khác. Máy chủ từ chối mã danh mục không tồn tại (mã lỗi của Task 12).
- **Xong khi:** Spec seed xanh; chạy seed hai lần không tạo trùng; màn Danh mục hiện ba loại.

### Task 31: Cửa ghi tính thời hiệu và giữ một giá trị dùng chung với hồ sơ gốc
- **AC:** AC-30, AC-45, AC-93, AC-123
- **Tệp:** Tạo: `backend/src/stay-register/stay-limitation.service.ts`, `stay-limitation.database.spec.ts`. Sửa: `backend/src/stay-register/stay-register.service.ts`, `stay-entry-command.service.ts`, `backend/src/incidents/incidents.service.ts`, `backend/src/cases/cases.service.ts`.
- **Phụ thuộc:** Task 25, Task 27, Task 16, Task 28
- **Việc:** Mỗi lần mở hoặc sửa bản ghi: tính lại ngày hết thời hiệu (trừ cách tính MANUAL, NOT_APPLICABLE), lưu cách tính. Chỉ bản ghi ACTIVE đã gắn: phân loại, ngày xảy ra, ngày tiếp nhận, ngày hết thời hiệu là một giá trị; sửa ở sổ ghi hồ sơ gốc (`ngayHetThoiHieuVV` / `ngayHetThoiHieu`), sửa ở Vụ việc/Vụ án gọi `StayLimitationService.syncFromParent` trong cùng giao dịch (BR-34). Bổ sung ngày xảy ra thì tính lại và mất nhãn tạm tính. Bản ghi đã kết thúc giữ ảnh chụp giá trị lúc kết thúc: `syncFromParent` bỏ qua nó. Lần TĐC sau tính lại theo quy tắc, không kế thừa giá trị sửa tay của lần trước; API mở bản ghi trả `previousManualLimitation` (ngày, lý do) của lần trước để giao diện gợi ý (Task 117).
- **Xong khi:** Spec CSDL: sửa hai chiều, ngày ở hai nơi luôn bằng nhau; bản ghi chưa gắn giữ giá trị riêng; sửa hồ sơ gốc sau khi bản ghi kết thúc không đổi bản ghi; cổng Task 15 vẫn xanh (cột thời hiệu cũ chỉ sổ ghi).

### Task 32: Sửa tay thời hiệu, "Không áp dụng", "Tính lại theo quy tắc"
- **AC:** AC-47, AC-48, AC-91
- **Tệp:** Sửa: `backend/src/stay-register/stay-limitation.service.ts`, `stay-limitation.database.spec.ts`, `stay-register.controller.ts`, `stay-register.service.ts`.
- **Phụ thuộc:** Task 31
- **Việc:** Ba lệnh cần `adjustLimitation` + lý do; ghi cũ → mới, người, lúc vào `StayEntryChange`; sau sửa tay hệ thống không tự tính đè (sửa phân loại không đổi ngày) cho tới "Tính lại". `restoreIncident` và mọi đường phục hồi từ chối bản ghi ở mức EXPIRED (BR-32); sau khi sửa thời hiệu làm bản ghi còn hạn thì phục hồi được.
- **Xong khi:** Spec CSDL phủ ba lệnh, thiếu quyền (403), thiếu lý do (mã lỗi), và chuỗi "hết thời hiệu → phục hồi bị từ chối → sửa thời hiệu → phục hồi được".

### Task 33: Xem trước thời hiệu trên form và hộp thoại
- **AC:** AC-14, AC-15, AC-45, AC-46, AC-47, AC-48
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/LimitationPreview.tsx`, `LimitationAdjustDialog.tsx`, `__tests__/LimitationPreview.test.tsx`, `__tests__/LimitationAdjustDialog.test.tsx`. Sửa: `backend/src/stay-register/stay-register.controller.ts` (`POST /stay-register/limitation/preview`), `frontend/src/pages/stay-register/StayEntryFormPage.tsx`, `frontend/src/features/stay-register/components/SuspendIncidentDialog.tsx`.
- **Phụ thuộc:** Task 29, Task 32, Task 23
- **Việc:** Một quy tắc ở máy chủ: form gọi endpoint xem trước (chỉ tính, không ghi) mỗi khi phân loại hoặc ngày đổi; hiện ngày và dòng giải thích ("Ngày xảy ra 08/03/2018 + 10 năm"), nhãn "Tạm tính", "Chưa đủ dữ liệu để tính", "Không áp dụng". Chọn điều luật tự điền "Tội danh (viết tắt)" và gợi ý Phân loại (người dùng đổi được). Hộp sửa tay / không áp dụng / tính lại chỉ hiện với người có quyền, bắt buộc lý do.
- **Xong khi:** Test thành phần cho từng nhãn; ví dụ V-04, V-05 chạy đúng trên form.

### Task 34: Khối Cài đặt Sổ TĐC/ĐC (S-12) và số bản ghi sẽ đổi mức
- **AC:** AC-55
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/StaySettingsSection.tsx`, `__tests__/StaySettingsSection.test.tsx`. Sửa: `frontend/src/pages/admin/SettingsPage.tsx`, `backend/src/stay-register/stay-register.controller.ts` (`POST /stay-register/settings/impact`), `backend/src/stay-register/stay-limitation.service.ts`.
- **Phụ thuộc:** Task 27, Task 26
- **Việc:** Khối có đủ các ô của AC-55; lỗi cạnh ô theo mã lỗi; trước khi lưu thay đổi ngưỡng hoặc số năm, gọi endpoint tác động và nêu "N bản ghi sẽ đổi mức" (tính bằng `computeLimitation` + `alertLevelOf` trên bản ghi tự tính, không ghi). Không có ô thời hạn sau phục hồi. Lưu có hiệu lực ngay: mức tính lúc truy vấn nên đổi ngưỡng không cần việc nào chạy nền; đổi số năm thì `StayLimitationService.recomputeAuto` chạy MỘT câu cập nhật ngày hết thời hiệu của mọi bản ghi tự tính trong cùng yêu cầu lưu (F16). Xong hiện "Đã lưu".
- **Xong khi:** Test khối cài đặt: ngưỡng không giảm dần và số không dương bị từ chối kèm lý do; số tác động khớp ca CSDL; ca CSDL: yêu cầu lưu số năm trả về thì mọi bản ghi tự tính đã có ngày mới, bản ghi sửa tay không đổi.

---

## Milestone 3 — Vụ án và hành động pháp lý

### Task 35: Cửa ghi cho Vụ án: mở và đóng bản ghi
- **AC:** AC-27, AC-30
- **Tệp:** Sửa: `backend/src/stay-register/stay-register.service.ts`. Tạo: `backend/src/stay-register/stay-case-door.database.spec.ts`.
- **Phụ thuộc:** Task 13, Task 31
- **Việc:** `openForCase(tx, { register, caseRecord, decision, registerFields, accused }, actor)` và `closeForCase(tx, { register, caseId, outcome, decision }, actor)`: ghi trạng thái và giai đoạn điều tra trước (BR-04), "Lần thứ", danh sách bị can; ghi các cột cũ của Vụ án mà hành động pháp lý hiện không ghi (`soQuyetDinhTamDinhChi`, `ngayTamDinhChi`, `lyDoTamDinhChiVuAn`, `soLanTamDinhChi`, `canCuTamDinhChiVuAn`, `soQDDinhChiVuAn`, `ngayDinhChiVuAn`, cột phục hồi, `ngayHetThoiHieu`). Khi đóng, lưu lúc kết thúc và ảnh chụp giá trị lúc kết thúc. Hàm KHÔNG đổi `cases.status`: người gọi đổi, cùng giao dịch.
- **Xong khi:** Spec CSDL: mở TĐC, mở ĐC, đóng bằng phục hồi; cột cũ khớp bản ghi; bản ghi ACTIVE thứ hai bị từ chối.

### Task 36: Thực thi hành động TĐC/ĐC/phục hồi gọi cửa ghi
- **AC:** AC-27, AC-30, AC-98, AC-R04
- **Tệp:** Sửa: `backend/src/cases/governance/legal-workflow.service.ts`, `legal-action.catalog.ts`, `legal-action.validation.ts`, `legal-workflow.validation.ts`, `case-governance.module.ts`, `legal-stay-baseline.database.spec.ts`, `legal-action.validation.spec.ts`.
- **Phụ thuộc:** Task 2, Task 35
- **Việc:** Thân hành động `SUSPEND_*`, `DISCONTINUE_*` nhận nhóm ô tuỳ chọn `register` (phân loại, ngày xảy ra, đơn vị lưu giữ, cán bộ quản lý, tình trạng hồ sơ, danh sách bị can TĐC). Trong giao dịch của `execute`: `SUSPEND_*` → `openForCase(SUSPENSION)`; `RESTORE_SUSPENDED` → `closeForCase(RESTORED)`; `DISCONTINUE_*` → `openForCase(DISCONTINUATION)`. Khi trình hoặc bị từ chối: không có bản ghi. Kết quả `execute` trả mã và id bản ghi sổ cho người thực thi.
- **Xong khi:** Spec đường cơ sở Task 2 xanh với khẳng định mới (bản ghi xuất hiện đúng lúc thực thi, có trạng thái + giai đoạn trước); hành động không liên quan không đổi; ép lỗi ở cửa ghi thì Vụ án, quyết định, lịch sử đều lùi.

### Task 37: Đình chỉ Vụ án đang TĐC: bản ghi TĐC chuyển sang Sổ ĐC
- **AC:** AC-43
- **Tệp:** Sửa: `backend/src/stay-register/stay-register.service.ts`, `stay-case-door.database.spec.ts`, `backend/src/cases/governance/legal-workflow.service.ts`.
- **Phụ thuộc:** Task 36
- **Việc:** `moveToDiscontinuation(tx, …)` ở cửa ghi, gọi từ bước thực thi của hành động đình chỉ trên Vụ án có bản ghi TĐC ACTIVE: `DISCONTINUE_EXPIRED` ở task này (sau `REVIEW_EXPIRY`, Task 112), `DISCONTINUE_SUSPENDED` khi hành động ấy được thêm ở Task 110: bản ghi TĐC đóng MOVED_TO_DISCONTINUATION, bản ghi Sổ ĐC mới được tạo và nối hai chiều, các cột đình chỉ của Vụ án được ghi — cùng giao dịch (BR-33).
- **Xong khi:** Spec CSDL cho đường `DISCONTINUE_EXPIRED` (đường không do thời hiệu thêm ca ở Task 110); hai bản ghi trỏ nhau; BR-02 vẫn giữ ở cả hai sổ.

### Task 38: Hành động pháp lý mới `RESTORE_DISCONTINUED`
- **AC:** AC-36
- **Tệp:** Sửa: `backend/src/cases/governance/legal-action.catalog.ts`, `legal-action.catalog.spec.ts`, `legal-action.validation.ts`, `configuration.validation.ts`, `configuration.validation.spec.ts`, `case-deadline-effect.ts`, `case-deadline-effect.spec.ts`, `legal-workflow.service.ts`, `legal-stay-baseline.database.spec.ts`, `frontend/src/features/cases/governance/shared.ts`, `frontend/src/features/cases/governance/__tests__/legal-workflows.test.tsx`.
- **Phụ thuộc:** Task 36
- **Việc:** Thêm mục danh mục theo khuôn `RESTORE_SUSPENDED`: nguồn `DINH_CHI`, đích `DANG_DIEU_TRA` giai đoạn `RESTORED`, cùng bộ ô bắt buộc, cùng luật hai người; hiệu ứng hạn như phục hồi từ TĐC. Thực thi gọi `closeForCase(DISCONTINUATION, RESTORED)`. Hành động mới CHỈ dùng được trên Vụ án có phiên bản quy tắc đã phát hành chứa mã này (F3): spec tự soạn → duyệt hai người → phát hành một phiên bản chứa mã rồi mới trình; phiên bản đang phát hành trước đó không tự nhận hành động mới (việc phát hành và lời báo trên màn ở Task 111).
- **Xong khi:** Spec CSDL: trình → duyệt → thực thi đưa Vụ án `DINH_CHI` về `DANG_DIEU_TRA`/`RESTORED`, bản ghi Sổ ĐC thành RESTORED; trạng thái nguồn sai bị từ chối; `legal-action.catalog.spec.ts` xanh.

### Task 110: Hành động pháp lý mới `DISCONTINUE_SUSPENDED` (Tạm đình chỉ → Đình chỉ ngoài lý do thời hiệu)
- **AC:** AC-92, AC-112
- **Tệp:** Sửa: `backend/src/cases/governance/legal-action.catalog.ts`, `legal-action.catalog.spec.ts`, `legal-action.validation.ts`, `configuration.validation.ts`, `configuration.validation.spec.ts`, `case-deadline-effect.ts`, `case-deadline-effect.spec.ts`, `legal-workflow.service.ts`, `legal-stay-baseline.database.spec.ts`, `backend/src/stay-register/stay-case-door.database.spec.ts`, `frontend/src/features/cases/governance/shared.ts`, `frontend/src/features/cases/governance/__tests__/legal-workflows.test.tsx`.
- **Phụ thuộc:** Task 37, Task 38
- **Việc:** Thêm mục danh mục (K-06): nguồn `TAM_DINH_CHI`, đích `DINH_CHI`; bắt buộc số QĐ, ngày QĐ, căn cứ; căn cứ "hết thời hiệu" bị từ chối với lời dẫn sang `REVIEW_EXPIRY` / `DISCONTINUE_EXPIRED`; luật hai người như mọi hành động. Thực thi gọi `moveToDiscontinuation` (Task 37): bản ghi TĐC thành MOVED_TO_DISCONTINUATION, bản ghi Sổ ĐC mới nối hai chiều, các cột đình chỉ của Vụ án được ghi. Cũng như Task 38, chỉ chạy theo phiên bản quy tắc đã phát hành chứa mã.
- **Xong khi:** Spec CSDL: trình → duyệt → thực thi trên Vụ án đang TĐC cho đúng hai bản ghi nối nhau; trình cho Vụ án không ở TĐC bị từ chối; căn cứ thời hiệu bị từ chối; `legal-action.catalog.spec.ts` xanh; spec ghim Task 2 không đổi.

### Task 111: Phát hành phiên bản quy tắc chứa hai hành động mới; màn hình nêu lý do khi chưa phát hành
- **AC:** AC-36, AC-113
- **Tệp:** Sửa: `backend/src/cases/governance/legal-workflow.service.ts` (`readiness`), `legal-action.capabilities.spec.ts`, `backend/src/cases/governance/case-configuration.service.spec.ts`, `frontend/src/features/cases/governance/LegalActionsPanel.tsx`, `frontend/src/features/cases/governance/__tests__/legal-workflows.test.tsx`, `frontend/src/locales/stayRegister.vi.ts`. Tạo: `docs/runbooks/so-tdc-phat-hanh-quy-tac.md`.
- **Phụ thuộc:** Task 38, Task 110
- **Việc:** Máy chủ: trình `RESTORE_DISCONTINUED` / `DISCONTINUE_SUSPENDED` khi phiên bản quy tắc đang hiệu lực của Vụ án không chứa mã → từ chối với mã lỗi riêng `ACTION_NOT_IN_PUBLISHED_RULE` (không phải lỗi 500); `capabilities` trả lý do cho từng hành động. Giao diện: nút của hai hành động (ở Vụ án và ở Sổ) bị vô hiệu kèm lời "Chưa dùng được: phiên bản quy tắc chứa hành động này chưa được phát hành". Runbook triển khai (NF-05): soạn phiên bản quy tắc thêm hai mã → người thứ hai duyệt → phát hành → kiểm bằng `capabilities` của một Vụ án; ghi rõ trước bước này hai hành động chưa dùng được trên production (G-29).
- **Xong khi:** Ca CSDL: trước phát hành cả hai bị từ chối đúng mã; người soạn tự duyệt bị từ chối; sau soạn → duyệt → phát hành cả hai trình được. Test giao diện: nút vô hiệu kèm đúng lời. Runbook có trong kho và được Task 107 chạy thử trên máy.

### Task 112: `REVIEW_EXPIRY`: ghi nhận hết thời hiệu của Vụ án đã nhận quản trị
- **AC:** AC-43
- **Tệp:** Sửa: `backend/src/cases/governance/legal-workflow.service.ts`, `legal-stay-baseline.database.spec.ts`, `backend/src/stay-register/stay-register.service.ts`, `stay-case-door.database.spec.ts`.
- **Phụ thuộc:** Task 36, Task 37
- **Việc:** Khi `REVIEW_EXPIRY` được thực thi trên Vụ án có bản ghi TĐC ACTIVE: cửa ghi lưu QĐ ghi nhận hết thời hiệu (số, ngày, kết quả, lý do) và bật cờ "đã xác nhận hết thời hiệu"; bản ghi VẪN ACTIVE, Vụ án vẫn `TAM_DINH_CHI` (F1). `DISCONTINUE_EXPIRED` thực thi sau đó mới đóng bản ghi (Task 37). Khi trình hoặc bị từ chối: bản ghi không đổi.
- **Xong khi:** Spec CSDL: sau `REVIEW_EXPIRY` bản ghi ACTIVE có nhãn và đủ bốn ô QĐ; sau `DISCONTINUE_EXPIRED` bản ghi MOVED_TO_DISCONTINUATION và Sổ ĐC có bản ghi nối; ép lỗi ở cửa ghi thì hành động lùi trọn.

### Task 39: Chặn trình trùng, nhãn "Đang chờ duyệt", chặn phục hồi khi hết thời hiệu
- **AC:** AC-35, AC-91, AC-98
- **Tệp:** Sửa: `backend/src/cases/governance/legal-workflow.service.ts` (`readiness`), `backend/src/stay-register/stay-entry-query.service.ts`, `stay-case-door.database.spec.ts`.
- **Phụ thuộc:** Task 37, Task 112
- **Việc:** Không trình được `SUSPEND_*` khi Vụ án đã có bản ghi TĐC ACTIVE (lỗi kèm mã bản ghi); không trình được hành động phục hồi khi bản ghi đã EXPIRED. Truy vấn bản ghi trả `pendingAction` (tên hành động đang chờ duyệt của Vụ án gốc: phục hồi, đình chỉ, `REVIEW_EXPIRY`) để hiện nhãn; nhãn mất khi hành động bị từ chối hoặc đã thực thi.
- **Xong khi:** Spec CSDL cho ba luật; bản ghi vẫn ACTIVE trong lúc chờ duyệt.

### Task 40: Đường `PUT /cases/:id` của Vụ án chưa nhận quản trị đi qua cửa ghi
- **AC:** AC-28, AC-109
- **Tệp:** Sửa: `backend/src/cases/cases.service.ts`, `backend/src/cases/cases.module.ts`, `backend/src/cases/case-suspension-baseline.database.spec.ts`.
- **Phụ thuộc:** Task 3, Task 35
- **Việc:** Với Vụ án CHƯA nhận quản trị, `update` đưa Vụ án vào/ra TĐC/ĐC gọi `openForCase` / `closeForCase` / `moveToDiscontinuation` trong giao dịch của nó. Vụ án ĐÃ nhận quản trị: giữ nguyên khoá hiện có (đổi `status` bị từ chối dù công tắc ở trạng thái nào). Vụ án được nhận quản trị sau khi đã có bản ghi: bản ghi giữ nguyên, thao tác kế đi đường của Vụ án lúc đó (E-15). Thêm `cases.service.ts` vào danh sách người gọi hợp lệ của cổng Task 15 (gọi cửa, không tự ghi cột).
- **Xong khi:** Spec đường cơ sở Task 3 xanh với khẳng định mới; ca cho cả hai loại Vụ án × hai trạng thái công tắc; cổng Task 15 xanh.

### Task 113: `POST /cases` từ chối trạng thái TĐC/ĐC; cổng một cửa giai đoạn 2 (Vụ án)
- **AC:** AC-114, AC-116
- **Tệp:** Sửa: `backend/src/cases/cases.service.ts` (`create`), `backend/src/cases/case-status-side-doors-baseline.database.spec.ts`, `backend/src/stay-register/stay-status-writers.gate.spec.ts`, `stay-status-writers.allowlist.ts`.
- **Phụ thuộc:** Task 40, Task 108, Task 15
- **Việc:** `create`: thân yêu cầu mang `status` `TAM_DINH_CHI` hoặc `DINH_CHI` bị từ chối với mã lỗi, không Vụ án nào được tạo; đường nội bộ của cửa ghi cho "Tạo hồ sơ mới" (BR-17, Task 73) là ngoại lệ duy nhất và không đi qua DTO. Cổng một cửa, GIAI ĐOẠN 2: bật phần Vụ án — mọi chỗ ghi `status` của `Case` và các cột TĐC/ĐC/phục hồi cũ của Vụ án nằm trong danh sách cho phép kèm số đếm ghim (bước thực thi hành động pháp lý, `update` của Vụ án chưa nhận quản trị, cửa ghi, CLI di trú với lý do "đối soát bằng Task 114"); chỗ đưa `Case` vào/ra TĐC/ĐC chỉ được gọi cửa ghi.
- **Xong khi:** Spec Task 108 xanh với đúng một nhóm ca đổi kỳ vọng (`POST /cases` kèm TĐC/ĐC nay bị từ chối); cổng đỏ khi gieo một chỗ ghi `case.update({ status })` mới, đỏ khi số đếm lệch, không xanh rỗng.

### Task 41: Lệnh phục hồi và lệnh TĐC/ĐC khởi từ sổ cho Vụ án
- **AC:** AC-28, AC-35
- **Tệp:** Sửa: `backend/src/stay-register/stay-register.service.ts`, `stay-register.controller.ts`, `stay-case-door.database.spec.ts`.
- **Phụ thuộc:** Task 38, Task 39, Task 40, Task 111
- **Việc:** `POST /stay-register/entries/:id/restore` với bản ghi gắn Vụ án: Vụ án đã nhận quản trị → tạo bản nháp hành động `RESTORE_SUSPENDED`/`RESTORE_DISCONTINUED` với số, ngày QĐ, căn cứ đã nhập (trả id hành động để giao diện mở form hành động điền sẵn), bản ghi vẫn ACTIVE; `RESTORE_DISCONTINUED` chưa có trong phiên bản quy tắc đã phát hành thì trả mã lỗi của Task 111. Vụ án chưa nhận quản trị → thực thi ngay qua đường của Task 40. Cần `restore` của sổ + sửa được Vụ án.
- **Xong khi:** Spec CSDL cho Vụ án đã nhận và chưa nhận quản trị; thiếu quyền sửa Vụ án bị từ chối.

### Task 42: Ghi nhận hết thời hiệu (L6)
- **AC:** AC-41, AC-42, AC-43, AC-90
- **Tệp:** Sửa: `backend/src/stay-register/stay-register.service.ts`, `stay-register.controller.ts`, `backend/src/incidents/incidents.service.ts`. Tạo: `backend/src/stay-register/stay-expiry.database.spec.ts`.
- **Phụ thuộc:** Task 32, Task 37, Task 112
- **Việc:** `POST /stay-register/entries/:id/recognise-expiry`: chỉ khi mức EXPIRED, hoặc chưa tính được thời hiệu và có lý do; cần số + ngày QĐ. Vụ việc: sang `TDC_HET_THOI_HIEU` hoặc `TDC_HTH_KHONG_KT` theo lựa chọn, bản ghi EXPIRED; đường cũ `updateStatus` sang hai trạng thái ấy cũng đi qua cửa. Vụ án đã nhận quản trị: tạo bản nháp `REVIEW_EXPIRY` (thực thi thì bản ghi vẫn ACTIVE kèm nhãn, Task 112); sau đó người dùng trình `DISCONTINUE_EXPIRED` (đóng sổ khi thực thi, Task 37). Vụ án chưa nhận quản trị: ghi nhận và chuyển Sổ ĐC trong một giao dịch qua đường Task 40. Mọi nhánh lưu QĐ ghi nhận (số, ngày, kết quả, lý do) và ảnh chụp hồ sơ gốc trước lúc ghi nhận để Task 90 huỷ được. Chưa gắn hồ sơ: Vụ việc → EXPIRED; Vụ án → MOVED_TO_DISCONTINUATION + bản ghi Sổ ĐC chưa gắn, nối nhau; không hồ sơ nào bị đổi.
- **Xong khi:** Spec CSDL cho từng nhánh; gọi với bản ghi còn thời hiệu bị từ chối.

### Task 43: Nhóm ô của sổ trong bảng hành động pháp lý và dải liên kết ở Vụ án
- **AC:** AC-24, AC-27, AC-35, AC-98
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/RegisterFieldGroup.tsx`, `__tests__/RegisterFieldGroup.test.tsx`. Sửa: `frontend/src/features/cases/governance/LegalActionsPanel.tsx`, `frontend/src/features/cases/governance/__tests__/legal-workflows.test.tsx`, `frontend/src/pages/cases/CaseDetailPage.tsx`, `frontend/src/pages/cases/CaseFormPage/index.tsx`.
- **Phụ thuộc:** Task 36, Task 39, Task 41, Task 23
- **Việc:** Form hành động TĐC/ĐC có nhóm ô của sổ (mọi ô chọn là `FKSelect`; bị can chọn từ đối tượng của Vụ án); mở từ sổ thì số, ngày QĐ, căn cứ được điền sẵn; sau thực thi người thực thi thấy liên kết tới bản ghi; lỗi "đã có bản ghi" kèm liên kết. Vụ án và bản ghi hiện nhãn "Đang chờ duyệt: <tên hành động>". Dải liên kết sổ trên Vụ án theo quyền `read` + công tắc. Thêm tệp `LegalActionsPanel.tsx` vào danh sách của cổng Task 20 cho phần nhóm ô mới.
- **Xong khi:** `legal-workflows.test.tsx` xanh với các ca mới; cổng Task 20 xanh.

### Task 44: Hộp thoại TĐC/ĐC cho Vụ án chưa nhận quản trị
- **AC:** AC-28
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/StayCaseDialog.tsx`, `__tests__/StayCaseDialog.test.tsx`. Sửa: `frontend/src/pages/cases/CaseDetailPage.tsx`.
- **Phụ thuộc:** Task 40, Task 43
- **Việc:** Với Vụ án chưa nhận quản trị (theo `useCaseCapabilities` của chính Vụ án, không theo công tắc), nút "Tạm đình chỉ" / "Đình chỉ" của Vụ án mở hộp thoại như S-10 (thêm tab bị can); lưu là có bản ghi sổ ngay, hiện thông báo kèm mã sổ.
- **Xong khi:** Test hộp thoại cho Vụ án đã nhận và chưa nhận quản trị.

### Task 45: Hộp thoại Ghi nhận hết thời hiệu (S-07)
- **AC:** AC-41, AC-42, AC-43
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/RecogniseExpiryDialog.tsx`, `__tests__/RecogniseExpiryDialog.test.tsx`. Sửa: `frontend/src/pages/stay-register/StayEntryFormPage.tsx`, `frontend/src/features/stay-register/row-actions.ts` (tạo nếu chưa có).
- **Phụ thuộc:** Task 42
- **Việc:** Nút chỉ hiện ở bản ghi EXPIRED hoặc chưa tính được thời hiệu (khi đó ô lý do bắt buộc); số, ngày QĐ; Vụ việc chọn một trong hai kết quả (`FKSelect`). Xong: trạng thái bản ghi mới; Vụ án đã nhận quản trị: mở form hành động `REVIEW_EXPIRY` điền sẵn, bản ghi hiện nhãn "Đang chờ duyệt" rồi "Đã xác nhận hết thời hiệu" kèm lời dẫn trình `DISCONTINUE_EXPIRED`; Vụ án chưa nhận quản trị hoặc chưa gắn: liên kết sang bản ghi Sổ ĐC.
- **Xong khi:** Test hộp thoại cho ba loại bản ghi (Vụ việc, Vụ án, chưa gắn).

### Task 46: "Thêm từ Vụ việc" / "Thêm từ Vụ án" ở Sổ
- **AC:** AC-29
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/AddFromRecordDialog.tsx`, `__tests__/AddFromRecordDialog.test.tsx`. Sửa: `backend/src/stay-register/stay-entry-query.service.ts`, `stay-register.controller.ts` (`GET /stay-register/eligible-records`), `stay-entry-query.database.spec.ts`, `frontend/src/pages/stay-register/SuspensionRegisterListPage.tsx`.
- **Phụ thuộc:** Task 44, Task 45
- **Việc:** Endpoint gõ-để-tìm chỉ trả hồ sơ được phép TĐC/ĐC (đúng trạng thái nguồn, chưa có bản ghi ACTIVE) trong phạm vi SỬA của người gọi. Chọn xong mở đúng S-10 (Vụ việc), hộp thoại Task 44 hoặc form hành động pháp lý (Vụ án).
- **Xong khi:** Ca CSDL: hồ sơ ngoài phạm vi sửa, sai trạng thái, đã có bản ghi không xuất hiện; test giao diện mở đúng đích.

### Task 117: Gợi ý "lần trước đã sửa tay" khi TĐC lại
- **AC:** AC-123
- **Tệp:** Sửa: `frontend/src/features/stay-register/components/SuspendIncidentDialog.tsx`, `RegisterFieldGroup.tsx`, `StayCaseDialog.tsx`, test đi kèm, `frontend/src/locales/stayRegister.vi.ts`, `backend/src/stay-register/stay-entry-query.service.ts`, `stay-limitation.database.spec.ts`.
- **Phụ thuộc:** Task 31, Task 32, Task 43, Task 44
- **Việc:** Hộp thoại TĐC (Vụ việc, Vụ án) của hồ sơ từng có bản ghi mà thời hiệu được sửa tay: hiện dòng gợi ý "Lần trước đã sửa tay: <ngày>, lý do <…>"; ô thời hiệu vẫn là giá trị tính theo quy tắc, không tự điền giá trị cũ. Người có quyền `adjustLimitation` muốn dùng lại thì sửa tay như thường (Task 32).
- **Xong khi:** Ca CSDL: lần TĐC thứ hai có thời hiệu theo quy tắc dù lần một sửa tay; bản ghi lần một (đã kết thúc) không đổi khi hồ sơ gốc được sửa. Test giao diện: có gợi ý khi có lần trước sửa tay, không có khi không.

---

## Milestone 4 — Danh sách và form đồng nhất với Đơn thư

### Task 47: Khai tìm kiếm "mọi cột" của sổ
- **AC:** AC-03
- **Tệp:** Tạo: `backend/src/common/tim-kiem/khai/so-tam-dinh-chi.khai.ts`. Sửa: `backend/src/common/tim-kiem/khai/index.ts`, tệp sinh của `backend/src/common/tim-kiem/sinh/`, migration cột bóng (thêm vào migration mới `<ts>_stay_register_search`), `backend/src/stay-register/stay-entry-query.service.ts`, `stay-entry-query.database.spec.ts`.
- **Phụ thuộc:** Task 17
- **Việc:** Khai các cột tìm được (mã, điều luật, tội danh, nội dung, số QĐ, căn cứ, đơn vị, cán bộ, họ tên bị can, ghi chú, các cột ngày), tìm không dấu, thẻ "mọi cột". Chạy `npm run gen:tim-kiem`. Tìm kiếm luôn AND với điều kiện phạm vi.
- **Xong khi:** Các cổng `tim-kiem-sinh-khop`, `tim-kiem-khong-pha-pham-vi`, `vao-tat-ca`, `cot-bong-khong-lot-payload`, `ghep-phai-nam-trong-update-of` xanh; ca CSDL nhóm "tags": gõ không dấu, viết thường, một phần tên ra đúng dòng; tổ A tìm không ra bản ghi tổ B.

### Task 48: Bộ lọc, sắp xếp, phân trang ở máy chủ
- **AC:** AC-03, AC-05, AC-06, AC-07
- **Tệp:** Tạo: `backend/src/stay-register/dto/list-stay-entries.dto.ts`. Sửa: `backend/src/stay-register/stay-entry-query.service.ts`, `stay-entry-query.database.spec.ts`.
- **Phụ thuộc:** Task 47, Task 26
- **Việc:** Mọi bộ lọc của AC-06 trừ hai bộ lọc rà soát (Task 77): loại hồ sơ, trạng thái bản ghi, mức cảnh báo (tính bằng mốc ngày từ `alertLevelOf` đổi thành khoảng ngày hết thời hiệu), phân loại, điều luật, đơn vị, cán bộ, tình trạng, kết quả, nguồn, lượt nhập, khoảng ngày QĐ, khoảng ngày hết thời hiệu, có/chưa gắn, chưa tính được thời hiệu, thiếu QĐ, thiếu thông tin, chưa gán cán bộ hoặc cán bộ đã ngừng, chưa có đơn vị. Mặc định chỉ ACTIVE chưa lưu trữ; sắp mặc định ngày hết thời hiệu gần nhất trước, chưa tính được ở cuối; sắp theo từng cột qua `common/utils/list-sort.util.ts`, giá trị rỗng xuống cuối.
- **Xong khi:** Ca CSDL cho từng bộ lọc (có dòng khớp và dòng không khớp), thứ tự mặc định, và tổ hợp lọc + tìm + phạm vi.

### Task 49: Thẻ thống kê trong một câu trả lời
- **AC:** AC-04, AC-75
- **Tệp:** Sửa: `backend/src/stay-register/stay-entry-query.service.ts`, `stay-register.controller.ts` (`GET /stay-register/list-stats`), `stay-entry-query.database.spec.ts`.
- **Phụ thuộc:** Task 48
- **Việc:** Bảy thẻ Sổ TĐC (Đang hiệu lực · Sắp hết thời hiệu · Đã hết thời hiệu · Quá kỳ rà soát · Chưa gắn hồ sơ gốc · Đã phục hồi · Đã lưu trữ) và số của hai thẻ loại, tính dưới ĐÚNG hàm `where` của danh sách với các bộ lọc khác đang bật. Thẻ "Quá kỳ rà soát" trả 0 cho tới Task 77 (khai rõ trong test, không ẩn thẻ).
- **Xong khi:** Ca CSDL nhóm "the cards": với năm tổ hợp bộ lọc, số mỗi thẻ = số dòng danh sách khi bấm thẻ; thẻ không đếm bản ghi ngoài phạm vi.

### Task 50: Thanh công cụ, ô tìm dạng thẻ, khung bộ lọc, trạng thái trên URL
- **AC:** AC-03, AC-06, AC-07
- **Tệp:** Tạo: `frontend/src/features/stay-register/list-filters.ts`, `__tests__/list-filters.test.ts`. Sửa: `frontend/src/pages/stay-register/SuspensionRegisterListPage.tsx`, `__tests__/SuspensionRegisterListPage.test.tsx`.
- **Phụ thuộc:** Task 48, Task 21
- **Việc:** `useListShortcuts` (Alt+N, Alt+R, Ctrl+K) kèm chip gợi ý; `OTimKiemThe` + `useTheTimKiem`; khung Bộ lọc + đếm lọc + Xoá lọc, mọi ô chọn là `FKSelect`/`MultiFKSelect`; `useListPageUrlState` với khoá phân trang có tiền tố (`stdc_page`), xoá lọc phải xoá cả khoá trang; bộ lọc, trang, sắp xếp nằm trên URL và còn nguyên khi mở bản ghi rồi quay lại.
- **Xong khi:** Test màn: phím tắt, lọc ghi URL, quay lại giữ trạng thái, xoá lọc; cổng Task 20 xanh.

### Task 51: Cột, mật độ dòng, sắp xếp, cột Thao tác, bấm dòng
- **AC:** AC-02, AC-03, AC-05
- **Tệp:** Tạo: `frontend/src/features/stay-register/row-actions.ts` (nếu chưa có), `components/LimitationCell.tsx`, `__tests__/LimitationCell.test.tsx`, `components/AccusedCountCell.tsx`. Sửa: `frontend/src/features/stay-register/columns.tsx`, `frontend/src/pages/stay-register/SuspensionRegisterListPage.tsx`, `backend/src/common/constants/giao-dien.constants.ts`, `backend/src/common/constants/settings-keys.constants.ts`, `backend/src/settings/giao-dien.spec.ts`, `frontend/src/constants/giaoDienSettings.ts`, `frontend/src/pages/admin/__tests__/SettingsPage.bamDong.test.tsx`.
- **Phụ thuộc:** Task 50
- **Việc:** `useBoCucCot('stay-suspension')`, `useMatDoDong`, `SummaryCell`, `DateCell`, `SortableHeader`; cột Thao tác đầu bảng, dính trái, hành động theo `can` của từng dòng; hai khoá bấm dòng mới `BAM_DONG_SO_TAM_DINH_CHI`, `BAM_DONG_SO_DINH_CHI` qua `useBamDong` (M-08). Cột "Thời hiệu": ngày + màu + chữ ("Đỏ · còn 2 tháng 3 ngày", "Đã hết 12 ngày", "Tạm tính", "Không áp dụng", "Chưa đủ dữ liệu"). "Số bị can" bấm xem danh sách. Bề rộng cột lấy từ số đo dữ liệu mẫu, `table-fixed`.
- **Xong khi:** Test ô Thời hiệu cho năm trạng thái chữ; `giao-dien.spec.ts` và test bấm dòng xanh.

### Task 52: Ghi tên hai màn sổ vào các cổng đồng nhất danh sách
- **AC:** AC-03, AC-10
- **Tệp:** Sửa: `frontend/src/pages/__tests__/moiManDanhSachDungBangChung.gate.test.ts`, `bangDeDoc.gate.test.ts`, `timKiemCotKhai.gate.test.ts`, `xoaLocGhiUrlCuoi.gate.test.ts`, `khaiCotXuat.gate.test.ts`, `locTheoTheManTrinhDuyet.gate.test.ts`, `congSoLieuKhiTaiHong.test.ts`, `traLoiYenTamKhiHong.test.tsx`, `timKhongThayKhacHoiKhongDuoc.test.tsx`, `frontend/src/hooks/__tests__/bamDongMoiManPhaiQuaHook.gate.test.ts`, `frontend/src/components/shared/ListPageShell/__tests__/cotThaoTac.gate.test.ts`, `cotThaoTacBienCss.gate.test.ts`, `cotThaoTacKhongNhanBeRongDaLuu.gate.test.ts`, cổng `giaoDienDongBo.gate.test.ts`, `docs/audit/shell-parity-matrix.md`.
- **Phụ thuộc:** Task 51
- **Việc:** Tên tệp màn không theo mẫu `*ListPageShell.tsx` nên job `shell-parity-gate` không tự bắt: thêm `SuspensionRegisterListPage.tsx` (và `DiscontinuationRegisterListPage.tsx` khi có ở Task 84) vào danh sách màn của từng cổng trên. Thêm mục "Sổ TĐC / Sổ ĐC làm giống danh sách Đơn thư" vào ma trận: từng năng lực của Đơn thư, có hay cố ý không, bằng chứng.
- **Xong khi:** Mọi cổng trên xanh VÀ mỗi cổng đỏ khi gỡ năng lực tương ứng khỏi màn sổ (gieo lỗi từng cổng một lần, ghi kết quả vào mô tả commit).

### Task 53: Trạng thái trống, tải lỗi và thẻ thống kê trên màn
- **AC:** AC-04, AC-09
- **Tệp:** Sửa: `frontend/src/pages/stay-register/SuspensionRegisterListPage.tsx`, `__tests__/SuspensionRegisterListPage.test.tsx`.
- **Phụ thuộc:** Task 49, Task 51
- **Việc:** `StatsCardsStrip` với bảy thẻ bấm được (bấm thẻ = đặt bộ lọc qua `useLocTheoThe`); tải thẻ hỏng thì hiện dấu hỏng, không hiện số 0 (`LoadErrorBanner`); trạng thái "chưa có bản ghi" kèm nút Tạo mới và Nhập từ Excel, "không có kết quả" kèm Xoá lọc.
- **Xong khi:** Test màn: bấm thẻ đổi URL và dòng; tải hỏng khác rỗng (cổng `congSoLieuKhiTaiHong` xanh).

### Task 54: Xuất Excel "Danh sách" và "Đầy đủ"
- **AC:** AC-08, AC-75
- **Tệp:** Tạo: `backend/src/stay-register/xuat-danh-sach-so.ts`, `xuat-day-du-so.ts`, `xuat-so.spec.ts`. Sửa: `backend/src/stay-register/stay-entry-query.service.ts`, `stay-register.controller.ts`, `stay-entry-query.database.spec.ts`, `frontend/src/pages/stay-register/SuspensionRegisterListPage.tsx`.
- **Phụ thuộc:** Task 51
- **Việc:** Khai cột xuất bằng `KhaiCotXuat` của `backend/src/common/xuat-danh-sach/`; "Danh sách" = cột đang hiện, đúng bộ lọc, thứ tự, phạm vi; "Đầy đủ" = mọi trường, cần `exportFull`, ghi audit. Thoát công thức bằng `xlsx-formula-escape.util.ts`.
- **Xong khi:** Ca CSDL nhóm "Excel": tệp có đúng dòng của danh sách; bản ghi ngoài phạm vi không có trong tệp; thiếu `exportFull` bị 403; cổng `khaiCotXuat.gate.test.ts` xanh.

### Task 55: Thanh thao tác hàng loạt
- **AC:** AC-03, AC-53
- **Tệp:** Sửa: `frontend/src/pages/stay-register/SuspensionRegisterListPage.tsx`, `__tests__/SuspensionRegisterListPage.test.tsx`, `backend/src/stay-register/stay-entry-command.service.ts`, `stay-register.controller.ts`, `stay-entry-commands.database.spec.ts`.
- **Phụ thuộc:** Task 54
- **Việc:** Chọn nhiều dòng + `BulkBar`: Xuất Excel và Xoá có ngay; Ghi nhận rà soát và Lưu trữ được nối ở Task 78 và Task 92 (nút chỉ hiện khi lệnh tồn tại, QR-17). Lệnh hàng loạt ở máy chủ xử lý từng bản ghi với dấu thời gian của chính nó và trả danh sách dòng không hợp lệ kèm lý do, không chặn các dòng khác.
- **Xong khi:** Test màn nhóm "several rows at once"; ca CSDL: xoá hàng loạt 5 dòng trong đó 2 dòng không hợp lệ → 3 xoá, 2 lý do.

### Task 56: Form đủ năm tab, ba chế độ, phím tắt
- **AC:** AC-11, AC-12
- **Tệp:** Sửa: `frontend/src/pages/stay-register/StayEntryFormPage.tsx`, `__tests__/StayEntryFormPage.test.tsx`, `frontend/src/features/stay-register/formModel.ts`.
- **Phụ thuộc:** Task 33
- **Việc:** Tab "Thông tin chung", "Quyết định và căn cứ", "Bị can" (chỉ Vụ án), "Thời hiệu và rà soát", "Lịch sử"; `FormActionBar` trên và dưới; `useFormShortcuts` (F2, Esc, F3, F8), `useFormErrorNavigation` (Shift+Enter tới lỗi kế), khung lỗi tổng và nhảy tới ô lỗi đầu; chế độ Chi tiết chỉ đọc có dải "Đang xem, bấm Sửa để thay đổi"; màn không tìm thấy và không có quyền là hai thông báo riêng kèm nút về danh sách.
- **Xong khi:** Test form phủ phím tắt, ba chế độ, lỗi ở tab khác tab đang mở vẫn nhảy tới được; `formSuaChiXem.test.tsx` có ca cho form sổ.

### Task 57: Tab Bị can
- **AC:** AC-19, AC-110
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/AccusedTable.tsx`, `__tests__/AccusedTable.test.tsx`. Sửa: `backend/src/stay-register/stay-entry-command.service.ts`, `dto/update-stay-entry.dto.ts`, `stay-entry-commands.database.spec.ts`.
- **Phụ thuộc:** Task 56
- **Việc:** Thêm, sửa, xoá dòng bị can (họ tên bắt buộc, năm sinh 1900–năm nay, số + ngày QĐ khởi tố bị can, số + ngày QĐ TĐC bị can), có thứ tự; bản ghi gắn Vụ án có ô `FKSelect` chọn bị can từ đối tượng của Vụ án (`doi-tuong-bi-can.ts`). Bản ghi Vụ án không có bị can hiện "Chưa xác định bị can". Thay đổi bị can ghi `StayEntryChange` (không ghi họ tên vào audit).
- **Xong khi:** Test bảng bị can; ca CSDL lưu, sửa, xoá dòng và từ chối năm sinh ngoài khoảng.

### Task 58: Tab Lịch sử và nhật ký thay đổi
- **AC:** AC-21, AC-78
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/HistoryTab.tsx`, `__tests__/HistoryTab.test.tsx`, `backend/src/stay-register/stay-audit.gate.spec.ts`. Sửa: `backend/src/stay-register/stay-entry-query.service.ts`, `stay-register.controller.ts` (`GET /stay-register/entries/:id/history`).
- **Phụ thuộc:** Task 56
- **Việc:** Tab liệt kê theo thời gian từ `StayEntryChange` + rà soát: tạo, sửa (ô nào), sửa thời hiệu (cũ → mới, lý do), rà soát, gắn, gộp, phục hồi, lưu trữ, kèm người và lúc. Cổng audit: mọi phương thức công khai của các dịch vụ lệnh trong `src/stay-register/` phải gọi ghi audit và ghi `StayEntryChange`; nội dung audit chỉ có người, lúc, mã bản ghi, loại thao tác (ca CSDL quét mọi dòng audit của module tìm nội dung vụ việc và họ tên bị can đã gieo).
- **Xong khi:** Cổng audit xanh, đỏ khi thêm một lệnh không ghi audit; test tab.

### Task 59: Ô bị khoá theo trạng thái và theo hồ sơ gốc
- **AC:** AC-13, AC-40, AC-73
- **Tệp:** Sửa: `backend/src/stay-register/stay-entry.rules.ts`, `stay-entry.rules.spec.ts`, `stay-entry-command.service.ts`, `stay-entry-commands.database.spec.ts`, `frontend/src/features/stay-register/formModel.ts`, `frontend/src/pages/stay-register/StayEntryFormPage.tsx`.
- **Phụ thuộc:** Task 56, Task 36
- **Việc:** Một hàm `lockedFields(entry, parent, governance)` ở máy chủ, giao diện đọc kết quả từ API chi tiết: bản ghi gắn Vụ án đã nhận quản trị khoá số QĐ, ngày QĐ, căn cứ kèm chú thích "Đổi bằng hành động pháp lý tại Vụ án"; bản ghi đã kết thúc chỉ còn Ghi chú; bản ghi mang cờ "Thiếu thông tin" lưu được khi chỉ đổi ô khác. Máy chủ từ chối ghi ô bị khoá.
- **Xong khi:** Unit test của hàm; ca CSDL ghi ô khoá bị từ chối; test form hiện chú thích.

### Task 60: Rời form dở dang, hết phiên, tải lại
- **AC:** AC-107
- **Tệp:** Sửa: `frontend/src/pages/stay-register/StayEntryFormPage.tsx`, `__tests__/StayEntryFormPage.test.tsx`.
- **Phụ thuộc:** Task 56
- **Việc:** Rời form đang sửa dở (liên kết khác, nút quay lại) có hỏi lại, theo cách `WardAssignmentFormPage.tsx` và form Đơn thư đang làm; hết phiên giữa chừng thì sau đăng nhập lại về đúng bản ghi đang mở (đường về của `ProtectedRoute`).
- **Xong khi:** Test: điều hướng khi có thay đổi bị chặn có hỏi; không thay đổi thì đi thẳng; ca đường về sau đăng nhập.

---

## Milestone 5 — Nhập Excel

### Task 61: Bộ đọc ô thuần ("số ↵ ngày", ngày kiểu chữ, ngày kiểu Excel)
- **AC:** AC-57
- **Tệp:** Tạo: `backend/src/stay-register/stay-import/cell-parsers.ts`, `cell-parsers.spec.ts`.
- **Phụ thuộc:** Task 12
- **Việc:** Tách "47 ↵ 11/01/2000" thành số 47 và ngày 11/01/2000; ô chỉ có ngày ("↵ 26/7/1999"); ngày số sê-ri Excel; ngày chữ dd/mm/yyyy; số QĐ dạng "1949A/QĐ-ĐTTH"; không đọc được trả lỗi có mã và nêu cách sửa. Ca kiểm lấy nguyên văn các ô của tệp `docs/Requirements/Mẫu Module quản lý Tạm đình chỉ.xlsx` (đọc tệp thật, không gõ lại).
- **Xong khi:** Unit test xanh với mọi dạng ô có trong tệp mẫu gốc.

### Task 62: Một khai bố cục cho ba sheet và tệp mẫu tải về
- **AC:** AC-56
- **Tệp:** Tạo: `backend/src/stay-register/stay-import/sheet-layout.ts`, `sheet-layout.spec.ts`, `stay-import/template.ts`, `stay-import/stay-import.controller.ts`.
- **Phụ thuộc:** Task 61
- **Việc:** Khai MỘT lần bố cục ba sheet (Vụ việc TĐC, Vụ án TĐC, Vụ án ĐC theo G-11): tiêu đề hai dòng, ô gộp, cột ↔ trường; bộ sinh tệp mẫu, bộ nhập (Task 63) và bộ xuất "Theo mẫu sổ" (Task 70) cùng đọc khai này. `GET /stay-register/import/template` trả tệp có danh sách chọn cho Phân loại. Cột "Ngày tiếp nhận nguồn tin/ Ngày xảy ra" khai vào Ngày xảy ra (G-01).
- **Xong khi:** Test: tệp mẫu sinh ra có đúng tiêu đề và ô gộp như tệp của chủ dự án (so từng ô tiêu đề với tệp gốc); cổng "bộ nạp và bộ đọc cùng một khai" có ca gieo lỗi (đổi tên một cột ở khai làm cả hai phía đổi theo).

### Task 63: Xem trước: đọc tệp, lỗi chặn, cảnh báo, mã xem trước
- **AC:** AC-57, AC-58, AC-59, AC-64
- **Tệp:** Tạo: `backend/src/stay-register/stay-import/stay-import.preview.ts`, `stay-import.codes.ts`, `stay-import.database.spec.ts`.
- **Phụ thuộc:** Task 62, Task 31, Task 30
- **Việc:** Theo khuôn `teams/team-ward-charges.import.ts` + `xlsx-imports/hostile-xlsx-guard.ts`: từ chối kèm lý do bằng lời khi không phải .xlsx, quá 5 MB, quá 5.000 dòng, sai tên sheet/tiêu đề, có macro hoặc công thức ngoài. Chọn sheet. Từng dòng: giá trị đã hiểu; lỗi chặn (thiếu ô bắt buộc trừ số QĐ và cán bộ, ngày không đọc được, phân loại lạ, điều luật không có trong danh mục, đơn vị không khớp tổ nào hoặc ngoài phạm vi ghi, cán bộ khớp nhiều người — nêu các tài khoản); cảnh báo (thiếu số QĐ → cờ "Thiếu QĐ"; cán bộ không khớp ai → lưu tên chữ, cờ "Chưa gán cán bộ"; ngày hết thời hiệu trong tệp lệch giá trị tự tính → nêu hai giá trị). Lưu kết quả xem trước vào bảng `StayImportPreview` (không giữ trong bộ nhớ): người tạo, hết hạn 30 phút, cột "đã dùng lúc"; mã trả về là id của dòng này nên còn dùng được sau khi máy chủ khởi động lại (F14).
- **Xong khi:** Ca CSDL: nhập đúng tệp mẫu gốc (2 dòng mỗi sheet) hiểu đúng từng ô; mỗi loại lỗi và cảnh báo có một ca; mỗi loại tệp bị từ chối có một ca.

### Task 64: Phát hiện trùng và gộp dòng cùng vụ khác bị can
- **AC:** AC-61, AC-66
- **Tệp:** Sửa: `backend/src/stay-register/stay-import/stay-import.preview.ts`, `stay-import.database.spec.ts`.
- **Phụ thuộc:** Task 63
- **Việc:** Khoá trùng của Task 12 ("22/QĐ" và " 22/qđ " là một). Trùng bản ghi ACTIVE → lựa chọn Bỏ qua/Cập nhật, kèm bản ghi trùng; trùng bản ghi đã kết thúc → Bỏ qua/Tạo bản ghi mới; trùng bản ghi ngoài phạm vi người nhập → chỉ lời báo và Bỏ qua, không lộ nội dung; số QĐ trống không xét trùng; hai dòng trùng nhau trong tệp là lỗi chặn, trừ sheet Vụ án nhiều dòng cùng vụ (cùng số + ngày QĐ khởi tố và QĐ TĐC) khác bị can thì gộp thành một bản ghi nhiều bị can.
- **Xong khi:** Ca CSDL cho bốn loại trùng và ca V-16 (3 dòng → một bản ghi 3 bị can).

### Task 65: Xác nhận nhập trong một giao dịch
- **AC:** AC-60, AC-62, AC-63, AC-94
- **Tệp:** Tạo: `backend/src/stay-register/stay-import/stay-import.confirm.ts`. Sửa: `stay-import.controller.ts`, `stay-import.database.spec.ts`.
- **Phụ thuộc:** Task 64
- **Việc:** Chỉ ghi khi không còn lỗi chặn và mọi dòng trùng đã có lựa chọn; kiểm lại phạm vi và trùng trong giao dịch (dữ liệu có thể đổi sau xem trước). "Cập nhật" chỉ ghi ô Excel có giá trị, không xoá dữ liệu đang có, không đổi ô khoá (Task 59), thêm bị can chưa có (khớp họ tên không dấu + năm sinh, dùng `chuan-hoa-ten.util.ts`), không xoá ai. Nhận-dùng bản xem trước NGUYÊN TỬ một lần (`UPDATE … SET usedAt WHERE usedAt IS NULL AND expiresAt > now RETURNING`, trong giao dịch ghi; ngày so bằng giá trị truyền vào, không dùng `NOW()` của CSDL). Tạo `StayImportBatch` loại EXCEL (người, lúc, tên tệp, mã băm, sổ, sheet, số thêm/cập nhật/bỏ qua) và một dòng `StayImportBatchRow` cho mỗi bản ghi chạm tới (một bản ghi thuộc nhiều lượt), cấp mã, tính thời hiệu, ghi audit. Mã xem trước: dùng lần hai, người khác dùng, quá 30 phút → từ chối với mã lỗi riêng. Sheet ĐC không nhận Vụ việc.
- **Xong khi:** Ca CSDL: ép lỗi ở dòng cuối thì không dòng nào được ghi; gọi xác nhận khi còn lỗi chặn không ghi gì; ba ca của mã xem trước; hai yêu cầu xác nhận đồng thời chỉ một thành công và mỗi dòng chỉ được ghi một lần; dựng lại service (giả lập khởi động lại) rồi xác nhận vẫn được; kết quả trả đúng ba con số.

### Task 66: Giới hạn tần suất xem trước
- **AC:** AC-100
- **Tệp:** Sửa: `backend/src/stay-register/stay-import/stay-import.controller.ts`. Tạo: `stay-import.controller.spec.ts`.
- **Phụ thuộc:** Task 63
- **Việc:** `@Throttle` 10 lần/phút cho mỗi người trên route xem trước (theo cách `admin/bulk/bulk-import.controller.ts` đang làm); lời từ chối "thử lại sau" qua mã lỗi.
- **Xong khi:** Spec: lần gọi thứ 11 trong một phút bị từ chối; người khác không bị ảnh hưởng.

### Task 67: Tệp lỗi tải về và Lịch sử nhập
- **AC:** AC-65, AC-99
- **Tệp:** Tạo: `backend/src/stay-register/stay-import/error-file.ts`, `error-file.spec.ts`. Sửa: `stay-import.controller.ts` (`GET /stay-register/import/preview/:token/errors`, `GET /stay-register/import/batches`), `stay-import.database.spec.ts`.
- **Phụ thuộc:** Task 65
- **Việc:** Tệp lỗi = tệp gốc thêm cột "Lỗi" đúng từng dòng (tệp gốc giữ tạm bằng `xlsx-imports/upload-storage.service.ts` theo hạn của mã xem trước). Lịch sử nhập: từng lượt với người, lúc, tên tệp, ba con số; cần quyền `import`; lọc theo phạm vi của người xem; lượt loại LEGACY (nạp dữ liệu cũ) hiện cùng danh sách với nhãn "Dữ liệu cũ".
- **Xong khi:** Ca: tệp lỗi mở được, lỗi nằm đúng dòng; lịch sử chỉ liệt kê lượt trong phạm vi.

### Task 68: Hộp thoại Nhập từ Excel (S-05)
- **AC:** AC-60, AC-61, AC-62, AC-99, AC-107
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/ImportDialog.tsx`, `__tests__/ImportDialog.test.tsx`, `frontend/src/features/stay-register/import.api.ts`. Sửa: `frontend/src/pages/stay-register/SuspensionRegisterListPage.tsx`.
- **Phụ thuộc:** Task 66, Task 67
- **Việc:** Theo khuôn `pages/admin/WardChargeImportDialog.tsx`: "Tải tệp mẫu", chọn tệp, chọn sheet (`FKSelect`); bảng xem trước tô đỏ (lỗi chặn), vàng (cảnh báo), cam (trùng, kèm bản ghi trùng); lựa chọn từng dòng trùng + "Áp cho mọi dòng trùng"; nút "Xác nhận nhập N dòng" bị vô hiệu kèm lý do khi còn lỗi chặn hoặc còn dòng trùng chưa chọn; nút tải tệp lỗi. Tải dữ liệu tệp bằng blob (không dùng `a.download` trần). Tải lại trang ở bước xem trước: phải chọn tệp lại và được báo rõ; mã hết hạn: mời tải lại tệp. Xong: "Đã thêm A, cập nhật B, bỏ qua C" và danh sách lọc sẵn theo lượt nhập.
- **Xong khi:** Test hộp thoại cho từng trạng thái trên; cổng Task 20 xanh.

### Task 69: Màn Lịch sử nhập (S-11)
- **AC:** AC-65
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/ImportHistoryDialog.tsx`, `__tests__/ImportHistoryDialog.test.tsx`. Sửa: `frontend/src/pages/stay-register/SuspensionRegisterListPage.tsx`.
- **Phụ thuộc:** Task 68
- **Việc:** Bảng lượt nhập; bấm một lượt ra danh sách đã lọc theo lượt đó; trống thì "Chưa có lượt nhập nào"; chỉ hiện với quyền `import`.
- **Xong khi:** Test màn; bấm lượt đặt đúng bộ lọc trên URL.

### Task 70: Xuất "Theo mẫu sổ" nhập lại được
- **AC:** AC-08
- **Tệp:** Tạo: `backend/src/stay-register/stay-import/register-layout-export.ts`, `register-round-trip.database.spec.ts`. Sửa: `stay-register.controller.ts`, `frontend/src/pages/stay-register/SuspensionRegisterListPage.tsx`.
- **Phụ thuộc:** Task 65, Task 54
- **Việc:** Xuất các dòng của danh sách (theo bộ lọc, phạm vi) ra đúng bố cục `sheet-layout.ts`. Ca khứ hồi: xuất → nhập lại tệp vừa xuất → xem trước báo mọi dòng là trùng với chính nó, không lỗi chặn; nhập vào CSDL trống cho ra bản ghi bằng bản ghi gốc ở mọi trường của bố cục.
- **Xong khi:** Ca khứ hồi xanh; gieo lỗi lệch một cột giữa bộ xuất và bộ nhập làm ca đỏ.

---

## Milestone 6 — Gắn hồ sơ gốc, gộp, phục hồi bản ghi chưa gắn

### Task 71: Gắn bản ghi vào hồ sơ chưa có bản ghi đang hiệu lực
- **AC:** AC-18, AC-67, AC-93
- **Tệp:** Tạo: `backend/src/stay-register/stay-link.service.ts`, `stay-link.database.spec.ts`. Sửa: `stay-register.controller.ts`, `stay-entry-query.service.ts`.
- **Phụ thuộc:** Task 46, Task 31
- **Việc:** `GET /stay-register/entries/:id/attachable-records`: chỉ hồ sơ cùng loại, đang TĐC (Sổ TĐC) hoặc Đình chỉ (Sổ ĐC), trong phạm vi sửa. Gắn thẳng: trạng thái (và giai đoạn) trước lấy từ dòng lịch sử chuyển vào TĐC/ĐC gần nhất; giá trị dùng chung theo BR-34 (hồ sơ gốc thắng nếu có, ngược lại hồ sơ nhận giá trị của bản ghi); bật cờ "đã từng gắn hồ sơ" (bản ghi này từ nay không xoá cứng được, BR-19). Không có thao tác gỡ liên kết: gắn sai thì đi đường Task 91. Cần `edit` của sổ + sửa được hồ sơ gốc.
- **Xong khi:** Ca CSDL: gắn, hồ sơ nhận phân loại của bản ghi khi chưa có; hồ sơ ngoài phạm vi ghi, sai loại, sai trạng thái bị từ chối cả ở ô chọn lẫn gọi thẳng API.

### Task 72: Gộp vào bản ghi đang hiệu lực của hồ sơ
- **AC:** AC-68
- **Tệp:** Sửa: `backend/src/stay-register/stay-link.service.ts`, `stay-link.database.spec.ts`, `stay-register.controller.ts`.
- **Phụ thuộc:** Task 71
- **Việc:** Endpoint so sánh trả hai bản ghi theo từng ô. Xác nhận gộp: bản ghi của hồ sơ nhận các ô còn trống và bị can chưa có (khớp họ tên không dấu + năm sinh); bản ghi đang gắn thành MERGED và trỏ tới bản ghi kia; lúc gộp lưu ảnh chụp trên bản ghi MERGED: giá trị trước và sau của bản ghi đích, bị can được chép, dấu phiên bản (`updatedAt`) của bản ghi đích ngay sau gộp; `StayEntryChange` loại MERGE ghi việc gộp. Bản ghi MERGED ẩn khỏi danh sách mặc định, mở được từ lịch sử.
- **Xong khi:** Ca CSDL: ô đã có giá trị không bị ghi đè; bị can trùng không nhân đôi; ảnh chụp đủ để dựng lại trạng thái trước của bản ghi đích.

### Task 73: Phục hồi bản ghi chưa gắn và bản ghi không rõ trạng thái trước
- **AC:** AC-38, AC-39
- **Tệp:** Sửa: `backend/src/stay-register/stay-register.service.ts`, `stay-register.controller.ts`, `stay-link.database.spec.ts`, `backend/src/incidents/incidents.service.ts`, `backend/src/cases/cases.service.ts`.
- **Phụ thuộc:** Task 72, Task 41, Task 113
- **Việc:** Phục hồi bản ghi không có hồ sơ gốc bắt buộc một trong hai: "Tạo hồ sơ mới" (cần quyền tạo loại hồ sơ đó; mã theo dãy số hiện có; dữ liệu sổ điền sẵn) hoặc "Gắn hồ sơ có sẵn" (Task 71/72 rồi phục hồi). Vụ việc: tạo + gắn + phục hồi trong một giao dịch, kết thúc ở `DANG_XAC_MINH`. Vụ án: tạo ở trạng thái TĐC/ĐC kèm bản ghi đã gắn (vẫn ACTIVE) bằng đường nội bộ của cửa ghi (ngoại lệ duy nhất của Task 113, có tên trong danh sách cho phép), rồi mở bản nháp hành động phục hồi. Vụ việc không rõ trạng thái trước: thân yêu cầu phải chọn `DANG_XAC_MINH` hoặc `DA_PHAN_CONG` (chỉ khi có ĐTV); Vụ án không hỏi.
- **Xong khi:** Ca CSDL cho từng nhánh; thiếu quyền tạo hồ sơ bị từ chối; ép lỗi giữa chừng không để lại hồ sơ mồ côi.

### Task 74: Hộp thoại Gắn hồ sơ gốc / Gộp (S-09) và lựa chọn trong hộp Phục hồi
- **AC:** AC-18, AC-38, AC-39, AC-67, AC-68
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/AttachRecordDialog.tsx`, `MergeCompareTable.tsx`, `__tests__/AttachRecordDialog.test.tsx`. Sửa: `components/RestoreDialog.tsx`, `__tests__/RestoreDialog.test.tsx`, `frontend/src/pages/stay-register/StayEntryFormPage.tsx`.
- **Phụ thuộc:** Task 73, Task 24
- **Việc:** Ô gõ-để-tìm hồ sơ (`FKSelect` gọi endpoint Task 71); không có hồ sơ hợp lệ thì nói rõ điều kiện; hồ sơ đã có bản ghi → bảng so hai bản ghi theo từng ô rồi xác nhận gộp; xong hiện dải liên kết hồ sơ gốc. Hộp Phục hồi của bản ghi chưa gắn bắt chọn "Tạo hồ sơ mới từ bản ghi này" (ẩn khi thiếu quyền tạo) hoặc "Gắn hồ sơ có sẵn"; bản ghi Vụ việc không rõ trạng thái trước bắt chọn trạng thái trở về.
- **Xong khi:** Test hai hộp thoại cho mọi nhánh; ví dụ V-10 chạy đúng.

---

## Milestone 7 — Rà soát định kỳ

### Task 75: Ghi nhận rà soát, đính chính, cờ quá kỳ
- **AC:** AC-52, AC-54, AC-108
- **Tệp:** Tạo: `backend/src/stay-register/stay-review.service.ts`, `stay-review.rules.ts`, `stay-review.rules.spec.ts`, `stay-review.database.spec.ts`. Sửa: `stay-register.controller.ts`, `stay-register.service.ts`.
- **Phụ thuộc:** Task 27, Task 30, Task 16
- **Việc:** Bảng rà soát chỉ thêm: ngày (không tương lai, không trước ngày QĐ), kỳ (MONTH/HALF_YEAR/YEAR, mặc định MONTH), kết luận (danh mục), nội dung. Đính chính = dòng mới trỏ tới dòng sai. Hàm thuần "quá kỳ": bản ghi ACTIVE quá kỳ cấu hình kể từ dòng hợp lệ gần nhất, hoặc từ ngày QĐ khi chưa rà soát. Cập nhật "Rà soát gần nhất" trên bản ghi và cột `daRaSoat*`, `ngayRaSoat*` của hồ sơ gốc (BR-21). Cần `recordReview`. Không có route sửa hay xoá dòng rà soát.
- **Xong khi:** Unit test của hàm quá kỳ (qua cuối tháng, cuối năm); ca CSDL: thêm, đính chính, cờ tính theo dòng hợp lệ gần nhất, bản ghi đã kết thúc bị từ chối.

### Task 76: Rà soát hàng loạt
- **AC:** AC-53
- **Tệp:** Sửa: `backend/src/stay-register/stay-review.service.ts`, `stay-review.database.spec.ts`, `stay-register.controller.ts`.
- **Phụ thuộc:** Task 75, Task 55
- **Việc:** `POST /stay-register/reviews/bulk`: mỗi bản ghi ACTIVE trong quyền nhận một dòng rà soát; bản ghi không hợp lệ (đã phục hồi, ngoài quyền, ngày trước ngày QĐ của chính nó) được trả kèm lý do, không chặn các dòng khác.
- **Xong khi:** Ca CSDL: 12 bản ghi trong đó 2 không hợp lệ → 10 dòng rà soát, 2 lý do.

### Task 77: Bộ lọc và thẻ "Quá kỳ rà soát", lọc theo kỳ
- **AC:** AC-04, AC-06, AC-54, AC-108
- **Tệp:** Sửa: `backend/src/stay-register/stay-entry-query.service.ts`, `dto/list-stay-entries.dto.ts`, `stay-entry-query.database.spec.ts`, `frontend/src/features/stay-register/list-filters.ts`.
- **Phụ thuộc:** Task 75, Task 49
- **Việc:** Bộ lọc "quá kỳ rà soát" và "kỳ của lần rà soát gần nhất"; thẻ "Quá kỳ rà soát" trả số thật (thay số 0 của Task 49), dùng đúng hàm quá kỳ của Task 75 đổi thành điều kiện ngày.
- **Xong khi:** Ca CSDL: số thẻ = số dòng khi bấm thẻ; đổi kỳ trong cài đặt thì số đổi theo.

### Task 78: Hộp thoại Ghi nhận rà soát (S-08) và phần rà soát trong form
- **AC:** AC-52, AC-53, AC-108
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/ReviewDialog.tsx`, `ReviewList.tsx`, `__tests__/ReviewDialog.test.tsx`, `__tests__/ReviewList.test.tsx`. Sửa: `frontend/src/pages/stay-register/StayEntryFormPage.tsx`, `SuspensionRegisterListPage.tsx`.
- **Phụ thuộc:** Task 76, Task 77
- **Việc:** Ngày (mặc định hôm nay), kỳ, kết luận (`FKSelect`), nội dung; lỗi cạnh ô. Mở từ thanh hàng loạt: danh sách dòng được / không được kèm lý do; xong "Đã ghi nhận rà soát N bản ghi", thẻ đếm đổi ngay. Trong tab: dòng rà soát không có nút sửa, xoá; chỉ có "Đính chính"; dòng đã đính chính hiện gạch kèm chữ "đã đính chính".
- **Xong khi:** Test hai thành phần; hành trình J-03 chạy được trên máy.

---

## Milestone 8 — Cảnh báo và chuông

### Task 79: Bộ phát chuông: thế hệ mức và dấu đã gửi
- **AC:** AC-49, AC-50, AC-95, AC-97
- **Tệp:** Tạo: `backend/src/stay-register/stay-alerts/stay-alert.calculator.ts`, `stay-alert.calculator.database.spec.ts`.
- **Phụ thuộc:** Task 26, Task 31
- **Việc:** Một lượt tính (theo ngày Việt Nam, đồng hồ truyền vào): với bản ghi Sổ TĐC ACTIVE có ngày hết thời hiệu và không "Không áp dụng", tính mức bằng `alertLevelOf` (mức không lưu để hiển thị: danh sách và thẻ tính lúc truy vấn bằng khoảng ngày, Task 48/49). Mức khác "mức đã báo" → tăng "thế hệ mức" và cập nhật mức đã báo; mức mới NẶNG hơn → kết quả lượt tính có một mục cần báo (bản ghi, thế hệ, mức); mức nhẹ đi → không báo; mức EXPIRED nhắc lại mỗi N ngày (cài đặt) bằng số thứ tự nhắc lại, tới khi ghi nhận. Bản ghi đã kết thúc, bản ghi Sổ ĐC, "Không áp dụng": không mức, không mục nào. Không có bảng hộp chờ: việc ghi thông báo và dấu đã gửi ở Task 81 (K-09).
- **Xong khi:** Ca CSDL với đồng hồ giả lúc 23:59 và 00:00 giờ Việt Nam; chạy lại trong ngày không sinh mục nào; Đỏ → Vàng không báo, trở lại Đỏ là thế hệ mới và báo đúng một lần (E-19); EXPIRED sau 7 ngày gửi lại; từng trạng thái đã kết thúc và Sổ ĐC không có dòng.

### Task 80: Người nhận và thông báo tổng
- **AC:** AC-51, AC-104, AC-105
- **Tệp:** Tạo: `backend/src/stay-register/stay-alerts/stay-alert.recipients.ts`, `stay-alert.recipients.database.spec.ts`. Sửa: `stay-alert.calculator.ts`.
- **Phụ thuộc:** Task 79
- **Việc:** Người nhận = cán bộ quản lý + thành viên `UserTeam.isLeader` của đơn vị lưu giữ, lọc qua `readersOf` và chính sách đọc của Task 17 NGAY LÚC GỬI (không gửi cho người không đọc được bản ghi hoặc không đọc được Vụ án gốc, F11). Bản ghi "Chưa gán cán bộ" hoặc cán bộ đã bị khoá: chỉ tổ trưởng. Một lượt tính làm hơn 5 bản ghi của cùng một người nhận đổi mức: người đó nhận MỘT thông báo tổng "N bản ghi đổi mức cảnh báo" thay cho từng cái; từ 5 trở xuống thì từng cái.
- **Xong khi:** Ca CSDL: 300 bản ghi của một tổ trưởng → đúng một thông báo tổng; 3 bản ghi → 3 thông báo; người mất quyền đọc không nhận; cán bộ bị khoá không nhận.

### Task 81: Ghi thông báo trong giao dịch của bộ phát chuông, lịch 07:00, phát sau commit
- **AC:** AC-49, AC-50, AC-87
- **Tệp:** Tạo: `backend/src/stay-register/stay-alerts/stay-alert.dispatch.ts`, `stay-alert.scheduler.ts`, `stay-alert.dispatch.database.spec.ts`. Sửa: `backend/src/stay-register/stay-register.module.ts`, `stay-limitation.service.ts`.
- **Phụ thuộc:** Task 80
- **Việc:** Trong CÙNG giao dịch của lượt tính (Task 79): với mỗi mục cần báo và mỗi người nhận (Task 80), chèn `StayAlertSent` (khoá duy nhất bản ghi + thế hệ mức + người nhận + số thứ tự nhắc lại; `ON CONFLICT DO NOTHING`) và chỉ khi chèn được mới tạo `Notification` (loại `STAY_ALERT_LEVEL` / `STAY_ALERT_DIGEST`, kèm đường dẫn bản ghi hoặc Sổ đã lọc). Sau khi commit mới đẩy SSE qua `NotificationSseService`. Không có bảng hộp chờ, không có bộ gửi riêng (F15). Lịch cron 07:00 giờ Việt Nam; lượt tính cũng chạy cho đúng bản ghi ngay sau lệnh làm đổi thời hiệu của nó. Đổi ngưỡng hoặc số năm không cần việc chạy nền (Task 34); lượt 07:00 kế tiếp phát chuông theo mức mới.
- **Xong khi:** Ca CSDL: hai tiến trình chạy song song không gửi trùng; ép lỗi sau khi chèn thì không còn dấu đã gửi lẫn thông báo; SSE chỉ phát sau commit; 5.000 bản ghi tính xong dưới 60 giây (ca đo, ghi số đo).

### Task 82: Loại thông báo mới trên chuông
- **AC:** AC-51, AC-104
- **Tệp:** Sửa: `frontend/src/components/NotificationDropdown.tsx`, test đi kèm của nó, `frontend/src/shared/enums/generated.ts` (qua `npm run gen:enums`), `frontend/src/locales/stayRegister.vi.ts`.
- **Phụ thuộc:** Task 81
- **Việc:** Bấm chuông mức cảnh báo mở đúng bản ghi; bấm thông báo tổng mở Sổ TĐC đã lọc sẵn theo mức; nhãn và biểu tượng cho hai loại mới. Người mở liên kết khi đã mất quyền thấy thông báo "không có quyền xem", không phải trang lỗi.
- **Xong khi:** Test chuông cho hai loại; `usePermission` và đường dẫn đúng.

### Task 115: Chuông của sổ không tắt được trong tuỳ chọn thông báo
- **AC:** AC-124
- **Tệp:** Sửa: `backend/src/notification-preferences/notification-preferences.service.ts`, `notification-preferences.service.spec.ts`, màn tuỳ chọn thông báo ở frontend và test của nó, `backend/src/stay-register/stay-alerts/stay-alert.dispatch.ts`.
- **Phụ thuộc:** Task 81, Task 82
- **Việc:** Hai loại `STAY_ALERT_LEVEL`, `STAY_ALERT_DIGEST` KHÔNG được thêm vào `ALL_PREF_TYPES` (danh sách loại người dùng tắt được); thêm ca khẳng định điều đó để lần sau ai thêm vào thì đỏ. API tuỳ chọn nhận yêu cầu tắt hai loại này thì từ chối với mã lỗi. Bộ phát chuông của sổ không đọc tuỳ chọn tắt/bật của người nhận (hạn pháp lý, G-35).
- **Xong khi:** Ca: màn tuỳ chọn không liệt kê hai loại; API tắt bị từ chối; người đã tắt mọi loại khác vẫn nhận chuông của sổ.

---

## Milestone 9 — Sổ Đình chỉ

### Task 83: Truy vấn, thẻ và lệnh cho Sổ ĐC
- **AC:** AC-10, AC-94, AC-97
- **Tệp:** Sửa: `backend/src/stay-register/stay-entry-query.service.ts`, `stay-entry-command.service.ts`, `xuat-danh-sach-so.ts`, `stay-entry-query.database.spec.ts`, `stay-entry-commands.database.spec.ts`.
- **Phụ thuộc:** Task 54, Task 49
- **Việc:** Mọi truy vấn và lệnh nhận `register = DISCONTINUATION` với tài nguyên `DiscontinuationEntry`; bộ cột Vụ án đình chỉ; thẻ riêng của S-03 (Đang hiệu lực · Còn thời hiệu · Đã hết thời hiệu · Chưa gắn hồ sơ gốc · Đã phục hồi · Đã lưu trữ); không có mức cảnh báo, chỉ trả chữ "Còn thời hiệu tới …" / "Đã hết thời hiệu". Nhập tay Sổ ĐC chỉ loại Vụ án; mọi đường tạo loại Vụ việc bị từ chối (form, API, Excel).
- **Xong khi:** Ca CSDL: người chỉ có quyền Sổ TĐC không đọc được Sổ ĐC và ngược lại; số thẻ = số dòng; ba đường tạo Vụ việc bị từ chối.

### Task 84: Danh sách Sổ ĐC (S-03)
- **AC:** AC-10
- **Tệp:** Tạo: `frontend/src/pages/stay-register/DiscontinuationRegisterListPage.tsx`, `__tests__/DiscontinuationRegisterListPage.test.tsx`, `frontend/src/pages/stay-register/RegisterListView.tsx`. Sửa: `SuspensionRegisterListPage.tsx`, `frontend/src/features/stay-register/routes.tsx`, `columns.tsx`, `list-filters.ts`, các cổng của Task 52.
- **Phụ thuộc:** Task 83, Task 53
- **Việc:** Tách phần chung của danh sách thành `RegisterListView.tsx`; hai trang chỉ khai sổ, bộ cột, bộ thẻ. S-03 không có thẻ loại, không màu cảnh báo, có đủ AC-03 tới AC-09. Ghi tên trang mới vào từng cổng đã liệt kê ở Task 52.
- **Xong khi:** Test màn S-03; mọi cổng của Task 52 xanh với cả hai trang; test S-01 không đổi kết quả.

### Task 85: Form Sổ ĐC (S-04) và liên kết qua lại TĐC ⇄ ĐC
- **AC:** AC-10, AC-43
- **Tệp:** Sửa: `frontend/src/pages/stay-register/StayEntryFormPage.tsx`, `__tests__/StayEntryFormPage.test.tsx`, `frontend/src/features/stay-register/formModel.ts`, `frontend/src/features/stay-register/components/RegisterLinkBanner.tsx`.
- **Phụ thuộc:** Task 84, Task 59
- **Việc:** Form theo sổ: tiêu đề "…sổ đình chỉ", nhãn "QĐ đình chỉ", không có QĐ TĐC bị can; dải "Sinh từ bản ghi TDC-…" ở bản ghi ĐC và "Đã chuyển sang bản ghi DC-…" ở bản ghi TĐC, bấm được theo quyền đọc sổ kia.
- **Xong khi:** Test form cho sổ ĐC; hai liên kết đi đúng bản ghi.

### Task 86: Phục hồi từ Sổ ĐC trên giao diện
- **AC:** AC-36, AC-91
- **Tệp:** Sửa: `frontend/src/features/stay-register/components/RestoreDialog.tsx`, `__tests__/RestoreDialog.test.tsx`, `frontend/src/features/stay-register/row-actions.ts`.
- **Phụ thuộc:** Task 85, Task 38, Task 111
- **Việc:** Nút Phục hồi ở bản ghi Sổ ĐC mở hành động `RESTORE_DISCONTINUED` (Vụ án đã nhận quản trị; nút vô hiệu kèm lý do khi phiên bản quy tắc chưa phát hành, Task 111) hoặc phục hồi ngay (Vụ án chưa nhận quản trị). Bản ghi đã hết thời hiệu ở cả hai sổ: nút được thay bằng lời "Đã hết thời hiệu; muốn phục hồi phải có người có quyền sửa thời hiệu (kèm lý do) trước".
- **Xong khi:** Test hộp thoại cho bản ghi ĐC còn và hết thời hiệu; hành trình J-05 chạy được trên máy.

### Task 87: Sheet "Vụ án ĐC" trong nhập, mẫu và xuất theo mẫu
- **AC:** AC-56, AC-94
- **Tệp:** Sửa: `backend/src/stay-register/stay-import/stay-import.preview.ts`, `stay-import.confirm.ts`, `register-layout-export.ts`, `stay-import.database.spec.ts`, `register-round-trip.database.spec.ts`, `frontend/src/features/stay-register/components/ImportDialog.tsx`.
- **Phụ thuộc:** Task 83, Task 70
- **Việc:** Nhập và xuất theo mẫu cho Sổ ĐC dùng sheet thứ ba của `sheet-layout.ts`; quyền `import` của `DiscontinuationEntry`; mở hộp nhập từ S-03 chọn sẵn sheet ĐC.
- **Xong khi:** Ca CSDL nhập sheet ĐC và ca khứ hồi cho Sổ ĐC xanh.

---

## Milestone 10 — Chiều ngược của mọi thao tác, lưu trữ, xoá, quyền

### Task 88: Lưu trữ ⇄ Khôi phục lưu trữ
- **AC:** AC-69
- **Tệp:** Tạo: `backend/src/stay-register/stay-lifecycle.service.ts`, `stay-lifecycle.database.spec.ts`. Sửa: `stay-register.controller.ts`, `stay-entry-query.service.ts`.
- **Phụ thuộc:** Task 83
- **Việc:** Chỉ bản ghi đã kết thúc; đặt/xoá `archivedAt`, không đổi trạng thái, không đụng hồ sơ gốc; bản ghi chuyển giữa thẻ trạng thái của nó và thẻ "Đã lưu trữ". Bản ghi ACTIVE bị từ chối. Có lệnh hàng loạt cho thanh thao tác.
- **Xong khi:** Ca CSDL cho từng trạng thái đã kết thúc và ca ACTIVE bị từ chối.

### Task 89: Quản trị xoá kèm dữ liệu (gõ lại mã)
- **AC:** AC-72
- **Tệp:** Sửa: `backend/src/stay-register/stay-lifecycle.service.ts`, `stay-lifecycle.database.spec.ts`, `stay-register.controller.ts`.
- **Phụ thuộc:** Task 88
- **Việc:** Chỉ ADMIN; bản ghi chưa từng gắn hồ sơ ở bất kỳ trạng thái nào; thân yêu cầu phải có mã gõ lại khớp; trả trước số bị can, rà soát, thay đổi sẽ mất; xoá theo thứ tự con → cha (hộp chờ chuông, rà soát, bị can, thay đổi, mục lượt nạp, rồi bản ghi) trong một giao dịch; audit chỉ metadata. Bản ghi đã từng gắn hồ sơ không xoá được.
- **Xong khi:** Ca CSDL thứ tự xoá trên PostgreSQL thật; gõ sai mã bị từ chối; người không phải ADMIN bị từ chối.

### Task 90: Huỷ phục hồi, Huỷ ghi nhận hết thời hiệu, Bỏ gộp
- **AC:** AC-68, AC-102, AC-119, AC-121
- **Tệp:** Sửa: `backend/src/stay-register/stay-register.service.ts`, `stay-link.service.ts`, `stay-lifecycle.service.ts`, `stay-lifecycle.database.spec.ts`, `stay-link.database.spec.ts`, `stay-register.controller.ts`, `backend/src/reports/tdac/tdac-baseline.database.spec.ts`, `backend/src/reports/monthly-package/monthly-report-stay-baseline.database.spec.ts`.
- **Phụ thuộc:** Task 89, Task 73, Task 42
- **Việc:** Huỷ phục hồi và Huỷ ghi nhận: chỉ Vụ việc hoặc bản ghi chưa gắn, trong thời hạn cấu hình (7 ngày, tính theo ngày Việt Nam), khi hồ sơ gốc chưa đổi trạng thái tiếp, bắt buộc lý do. Đưa hồ sơ về đúng ảnh chụp đã lưu lúc phục hồi/ghi nhận (trạng thái, hạn, cột cũ) và XOÁ đúng các dòng lịch sử trạng thái do lần đó sinh ra (theo id đã lưu, K-08); bản ghi về ACTIVE; việc huỷ ghi ở `StayEntryChange` và audit, không ghi vào lịch sử trạng thái của hồ sơ. Vụ án đã nhận quản trị: từ chối, nêu phải làm hành động pháp lý mới. Bỏ gộp: chỉ khi dấu phiên bản của bản ghi đích còn bằng dấu lưu lúc gộp; khi đó bản ghi đích trở về giá trị trước gộp theo ảnh chụp, bản ghi MERGED về ACTIVE; bản ghi đích đã đổi thì từ chối với mã lỗi kèm danh sách ô đã đổi; từ chối khi BR-02 sẽ vỡ. Không có lệnh gỡ liên kết hồ sơ (F10).
- **Xong khi:** Ca CSDL cho ba lệnh, gồm ca quá 7 ngày, ca hồ sơ đã đổi trạng thái, ca Bỏ gộp khi đích đã đổi (từ chối, nêu ô); sau Bỏ gộp hai bản ghi bằng đúng ảnh chụp trước khi gộp; phục hồi rồi huỷ: lịch sử trạng thái bằng trước khi phục hồi, và spec ghim của Task 4 (Báo cáo TĐC, Phụ lục, gói báo cáo tháng) cho cùng số liệu như chưa từng phục hồi.

### Task 91: Bản ghi lệch với hồ sơ gốc, Đóng do đối soát, lời từ chối xoá mềm hồ sơ gốc
- **AC:** AC-67, AC-103, AC-122
- **Tệp:** Sửa: `backend/src/stay-register/stay-lifecycle.service.ts`, `stay-entry-query.service.ts`, `stay-lifecycle.database.spec.ts`, `backend/src/incidents/incidents.service.ts` (`delete`), `backend/src/cases/cases.service.ts` (`delete`), `backend/src/incidents/bulk/`, `backend/src/cases/bulk/`.
- **Phụ thuộc:** Task 90
- **Việc:** Cờ "Lệch với hồ sơ gốc" tính khi đọc (bản ghi ACTIVE mà hồ sơ gốc không còn ở TĐC/ĐC). Đóng do đối soát: chỉ ADMIN, kèm lý do, cho bản ghi lệch và cho bản ghi gắn sai hồ sơ; bản ghi thành RECONCILED (hồ sơ gốc không đổi; lượt đối soát của Task 114 tạo bản ghi đúng cho hồ sơ còn ở TĐC/ĐC). Xoá mềm Vụ việc/Vụ án vốn chỉ cho trạng thái Tiếp nhận (as-is H16) và giữ nguyên; lớp bảo vệ thêm (đơn và hàng loạt): hồ sơ có bản ghi ACTIVE bị từ chối với lỗi kèm mã bản ghi để giao diện dẫn tới sổ. Hồ sơ gốc có bản ghi đã kết thúc bị xoá mềm: bản ghi còn, API trả dấu "hồ sơ gốc đã bị xoá".
- **Xong khi:** Ca CSDL cho từng luật; ca xoá hàng loạt (`xoa-hang-loat-pham-vi.spec.ts`) có nhánh mới.

### Task 92: Nút và hộp thoại của các thao tác vòng đời
- **AC:** AC-03, AC-67, AC-68, AC-69, AC-71, AC-72, AC-102, AC-103, AC-121, AC-122
- **Tệp:** Tạo: `frontend/src/features/stay-register/components/ReasonDialog.tsx`, `PurgeDialog.tsx`, `__tests__/lifecycleActions.test.tsx`. Sửa: `frontend/src/features/stay-register/row-actions.ts`, `frontend/src/pages/stay-register/StayEntryFormPage.tsx`, `RegisterListView.tsx`, `components/RegisterLinkBanner.tsx`.
- **Phụ thuộc:** Task 91
- **Việc:** Mỗi thao tác có nút cùng chỗ với chiều thuận của nó: Lưu trữ/Khôi phục lưu trữ, Huỷ phục hồi, Huỷ ghi nhận, Bỏ gộp (bị từ chối thì hiện các ô đã đổi), Đóng do đối soát (chỉ ADMIN), Xoá kèm dữ liệu (chỉ ADMIN, gõ lại mã, nêu số bản ghi sẽ mất). Nút chỉ hiện khi máy chủ nói làm được (`can` của dòng, kể cả hết hạn 7 ngày). Bản ghi đã gắn hoặc đã phục hồi không có nút Xoá; gọi API xoá hiện lời mời Lưu trữ. Liên kết hồ sơ gốc đã xoá hiện "Hồ sơ gốc đã bị xoá". Thanh hàng loạt thêm Lưu trữ.
- **Xong khi:** Test ma trận nút theo trạng thái bản ghi × vai (bảng trong test lấy từ mục 2 và 7.2 của SPEC, không lấy từ mã).

### Task 93: Ba mẫu quyền dựng sẵn và dòng Tra cứu quyền
- **AC:** AC-77
- **Tệp:** Sửa: `backend/src/authz/admin/starter-templates.ts`, `starter-templates.spec.ts`, `backend/src/authz/authz-lookup.service.ts`, `frontend/src/locales/permissions.vi.ts`, `frontend/src/features/permissions/labels.ts`.
- **Phụ thuộc:** Task 10
- **Việc:** Thêm `STARTER_STAY_OFFICER` ("Sổ: cán bộ"), `STARTER_STAY_LEADER` ("Sổ: tổ trưởng") với đúng bộ quyền và mức của ma trận mục 2 (xoá ở mẫu cán bộ là mức `OWN`); bổ sung `read:SuspensionEntry`, `read:DiscontinuationEntry`, `recordReview`, `exportFull` vào `LEADERSHIP_PERMISSIONS` theo cột Lãnh đạo. Màn Tra cứu quyền hiện dòng "Sổ TĐC · Xem: Cả tổ ← mẫu Sổ: cán bộ của <tên tổ>".
- **Xong khi:** `starter-templates.spec.ts` xanh; ca CSDL: gán mẫu cho tổ thì thành viên có đúng quyền; tra cứu trả đúng nguồn.

### Task 94: Ca kiểm trọn ma trận quyền mục 2
- **AC:** AC-74, AC-75, AC-76, AC-96, AC-106
- **Tệp:** Tạo: `backend/src/stay-register/stay-permission-matrix.database.spec.ts`, `frontend/src/features/stay-register/__tests__/permissionMatrix.test.tsx`.
- **Phụ thuộc:** Task 92, Task 93
- **Việc:** Bảng ma trận viết tay từ mục 2 của SPEC (thao tác × năm cột vai × hai sổ). Với mỗi ô: "Có" thì gọi API thành công; "Không" thì 403 hoặc không tìm thấy; giao diện: nút tương ứng hiện/không hiện. Ca "thuộc tất cả": số route của `stay-register.controller.ts` và `stay-import.controller.ts` phải bằng số dòng ma trận đã ánh xạ (route mới không có trong ma trận làm đỏ). Thêm ca phạm vi cho từng đường đọc: danh sách, thẻ, tìm kiếm, xuất, ô chọn, mở thẳng địa chỉ.
- **Xong khi:** Hai spec xanh; gỡ một `@RequirePermissions` làm đỏ.

### Task 118: Ca kiểm chính sách đọc trên mọi đường đọc
- **AC:** AC-111
- **Tệp:** Tạo: `backend/src/stay-register/stay-read-policy.database.spec.ts`, `backend/src/stay-register/stay-read-policy.gate.spec.ts`.
- **Phụ thuộc:** Task 94, Task 80, Task 54, Task 65, Task 58, Task 77
- **Việc:** Một bộ gieo có bản ghi gắn Vụ án hạn chế và một người có quyền sổ nhưng không đọc được Vụ án đó. Với người ấy, đi qua TỪNG đường đọc: danh sách, thẻ đếm, tìm kiếm, xuất Danh sách / Đầy đủ / Theo mẫu sổ, ô chọn (gắn, thêm từ hồ sơ), tab Lịch sử, chi tiết, báo trùng khi nhập (chỉ lời "trùng với một bản ghi anh/chị không xem được"), người nhận chuông (kiểm lúc gửi). Cổng đọc mã: mọi truy vấn `stayEntry.findMany/count/findFirst` trong `src/stay-register/` phải đi qua `stayReadWhere` hoặc có tên trong danh sách miễn kèm lý do (đường ghi nội bộ); cổng có ca gieo lỗi, không xanh rỗng.
- **Xong khi:** Spec CSDL: không đường nào lộ bản ghi; cổng đỏ khi gieo một truy vấn không qua `stayReadWhere`.

### Task 95: Tổ đã ngừng trên bản ghi sổ
- **AC:** AC-110
- **Tệp:** Sửa: `backend/src/stay-register/stay-entry-query.service.ts`, `stay-entry-command.service.ts`, `stay-entry-commands.database.spec.ts`, `frontend/src/features/stay-register/columns.tsx`, `frontend/src/pages/stay-register/StayEntryFormPage.tsx`.
- **Phụ thuộc:** Task 8, Task 59
- **Việc:** Bản ghi của tổ đã ngừng hiện tên tổ kèm "(đã ngừng)"; khi sửa phải chọn tổ đang hoạt động (máy chủ từ chối lưu với tổ ngừng nếu ô đơn vị bị đổi hoặc bản ghi được lưu lại ở chế độ sửa); ô chọn đơn vị chỉ liệt kê tổ đang hoạt động trong phạm vi ghi (`useTeamOptions`).
- **Xong khi:** Ca CSDL và test form; ca gộp tổ của Task 8 vẫn xanh.

---

## Milestone 11 — Nạp dữ liệu đang có

### Task 96: CLI nạp sổ từ hồ sơ: chạy thử
- **AC:** AC-82
- **Tệp:** Tạo: `backend/src/stay-register/cli/nap-so-tu-ho-so.ts`, `backend/src/stay-register/stay-backfill.ts`, `stay-backfill.database.spec.ts`. Sửa: `backend/package.json` (script `stay:nap-so`).
- **Phụ thuộc:** Task 35, Task 13
- **Việc:** Theo khuôn `authz/cli/ap-so-do-pc02.ts`. Mặc định chạy thử: in số bản ghi sẽ tạo theo loại (Vụ việc TĐC, Vụ án TĐC, Vụ án ĐC), số hồ sơ thiếu số QĐ / ngày QĐ / phân loại, 20 dòng mẫu; không ghi gì. Báo cáo chạy thử có một câu riêng: "N/M bản ghi nạp chưa có thời hiệu cho tới khi bổ sung phân loại" (production: 504/504 Vụ việc, F19). Cờ `--that` mới ghi, và dừng xin xác nhận trước khi ghi.
- **Xong khi:** Ca CSDL: chạy thử trả đúng các con số của bộ gieo và số dòng mọi bảng không đổi.

### Task 97: CLI nạp sổ: chạy thật, chạy lại, hoàn tác theo lượt
- **AC:** AC-83, AC-84, AC-R01
- **Tệp:** Sửa: `backend/src/stay-register/stay-backfill.ts`, `cli/nap-so-tu-ho-so.ts`, `stay-backfill.database.spec.ts`.
- **Phụ thuộc:** Task 96
- **Việc:** Tạo bản ghi ACTIVE nguồn LEGACY cho mỗi hồ sơ đang TĐC/ĐC chưa có bản ghi: trạng thái (và giai đoạn) trước từ dòng lịch sử chuyển vào gần nhất, không có thì trống; đơn vị = tổ đang giữ, cán bộ = ĐTV; hồ sơ không có tổ thì bản ghi không có đơn vị; "Lần thứ" = cột đang có, tối thiểu 1; mã theo năm ngày QĐ, thiếu thì năm tạo; cờ "Thiếu QĐ"/"Thiếu thông tin". KHÔNG tính, KHÔNG ghi đè cột thời hiệu, rà soát, số lần TĐC của hồ sơ. Lượt nạp là một `StayImportBatch` loại LEGACY với một `StayImportBatchRow` cho mỗi bản ghi tạo ra (không có bảng lượt nạp riêng, F16); chạy lại tạo 0; `--hoan-tac <mã lượt>` xoá đúng các bản ghi của lượt còn nguyên trạng (bản ghi đã bị thao tác sau đó được để lại và báo).
- **Xong khi:** Ca CSDL: mỗi hồ sơ TĐC/ĐC có đúng một bản ghi ACTIVE; lần hai 0; hoàn tác không chạm bản ghi khác; ảnh chụp các cột cũ của hồ sơ trước và sau bằng nhau; spec Task 4 xanh sau khi nạp.

### Task 114: Đối soát sổ sau khi chạy CLI di trú dữ liệu hệ cũ
- **AC:** AC-117, AC-122
- **Tệp:** Sửa: `backend/src/stay-register/stay-backfill.ts`, `cli/nap-so-tu-ho-so.ts`, `stay-backfill.database.spec.ts`. Tạo: `docs/runbooks/so-tdc-doi-soat-sau-di-tru.md`.
- **Phụ thuộc:** Task 97, Task 91
- **Việc:** Chạy lại công cụ nạp là phép đối soát idempotent: (1) hồ sơ đang TĐC/ĐC chưa có bản ghi ACTIVE (do CLI di trú `legacy-migration/` ghi `status` thẳng, as-is H14, hoặc do ADMIN vừa "Đóng do đối soát" một bản ghi gắn sai) nhận bản ghi nguồn LEGACY; (2) bản ghi ACTIVE mà hồ sơ gốc đã rời TĐC/ĐC được liệt kê trong báo cáo với cờ "Lệch với hồ sơ gốc" (không tự đóng); (3) không tạo trùng. Runbook: sau MỖI lần chạy CLI di trú có ghi trạng thái phải chạy công cụ này (chạy thử rồi chạy thật) và xử lý danh sách lệch.
- **Xong khi:** Ca CSDL: gieo một Vụ việc bị ghi thẳng vào TĐC và một Vụ việc bị ghi thẳng ra khỏi TĐC rồi chạy: đúng một bản ghi mới, đúng một bản ghi được báo lệch, lần chạy kế tạo 0; bản ghi gắn sai đã đóng do đối soát thì hồ sơ của nó nhận bản ghi mới.

---

## Milestone 12 — Sửa các chỗ lệch L5–L7 và khép hồi quy

### Task 98: Báo cáo TĐC nhóm đúng theo từng lý do (L5)
- **AC:** AC-R01
- **Tệp:** Sửa: `backend/src/reports/tdac/tdac.service.ts`, `tdac.service.spec.ts`, `tdac-baseline.database.spec.ts`.
- **Phụ thuộc:** Task 4, Task 97
- **Việc:** Hai truy vấn nhóm lý do (Vụ án và Vụ việc) đang ép mảng thành chữ (`::text`) nên `{A,B}` thành một nhóm sai: tách mảng để mỗi lý do một nhóm. Trong spec đường cơ sở, chỉ nhóm "theo lý do" đổi giá trị mong đợi (viết tay lại từ dữ liệu gieo); mọi số khác giữ nguyên.
- **Xong khi:** Spec đường cơ sở xanh với đúng một nhóm khẳng định đổi; `tdac.service.spec.ts` xanh.

### Task 99: Bộ nhắc hạn coi TĐC là đang tạm dừng (L6)
- **AC:** AC-R08
- **Tệp:** Sửa: `backend/src/scheduler/deadline.scheduler.ts`, `deadline.scheduler.spec.ts`, `deadline-reminder.database.spec.ts`, `backend/src/common/trang-thai/trang-thai-ket-thuc.ts` (chỉ khi cần thêm nhóm "tạm dừng"), `trang-thai-ket-thuc.spec.ts`.
- **Phụ thuộc:** Task 6
- **Việc:** Bỏ `TAM_DINH_CHI` khỏi hai danh sách "đã kết thúc" viết riêng trong bộ nhắc hạn; dùng nguồn chung `TRANG_THAI_KET_THUC` cộng một nhóm "đang tạm dừng" để không nhắc hạn hồ sơ đang TĐC. Kết quả người dùng thấy không đổi (không nhắc), lý do đổi (tạm dừng, không phải kết thúc); TĐC không tính là đã kết thúc ở mọi nơi.
- **Xong khi:** Ca ghim của Task 6 xanh; cổng `cong-dong-moc.spec.ts` xanh; không còn danh sách trạng thái kết thúc thứ hai trong `scheduler/`.

### Task 100: Gỡ bốn thành phần mồ côi (L7)
- **AC:** AC-R06
- **Tệp:** Xoá: `frontend/src/components/cases/SuspensionModal.tsx`, `ResumeModal.tsx`, `ActionPlanTab.tsx`, `TdcBackfillBanner.tsx`, `frontend/src/components/cases/__tests__/SuspensionModal.test.tsx`. Sửa: `frontend/src/components/cases/index.ts`, `frontend/src/components/cases/__tests__/xoaHongKhongDuocGoDong.test.tsx`.
- **Phụ thuộc:** Task 44
- **Việc:** Xác nhận bằng tìm kiếm rằng không màn nào nhập bốn thành phần này (chỉ `index.ts` và test của chính chúng) rồi gỡ; `CaseTdcBackfillPage.tsx` đang được route dùng, GIỮ. Chạy skill `stub-check`.
- **Xong khi:** `npx tsc -b` và vitest xanh; tìm tên bốn thành phần trong `frontend/src` không còn kết quả.

### Task 101: Ô do sổ ghi trong form Vụ án (tab "Vụ việc TĐC", "Vụ án TĐC") và form Vụ việc thành chỉ đọc
- **AC:** AC-R06
- **Tệp:** Sửa: `frontend/src/features/cases/legacy-form-layout.def.ts`, `frontend/src/pages/cases/CaseFormPage/tabs.tsx`, `LegacyTabBody.tsx`, `buildCreateCasePayload.ts`, test của `CaseFormPage/__tests__/`, `backend/src/cases/cases.service.ts`, `frontend/src/pages/incidents/IncidentFormPage.tsx` và khai bố cục form Vụ việc, test đi kèm.
- **Phụ thuộc:** Task 40, Task 43, Task 109
- **Việc:** Hai tab vẫn mở và hiện dữ liệu; các ô nay do sổ ghi (số, ngày QĐ, lý do, số lần, thời hiệu, rà soát, phục hồi) thành chỉ đọc kèm liên kết tới sổ (theo quyền + công tắc). Form Vụ việc: các ô TĐC/phục hồi/thời hiệu/rà soát do sổ ghi cũng thành chỉ đọc kèm liên kết (máy chủ đã bỏ qua chúng từ Task 109). Payload lưu của hai form không gửi các ô ấy; máy chủ bỏ qua nếu vẫn nhận (thân cũ không bị 400); các ô khác lưu như trước.
- **Xong khi:** Test form Vụ án và form Vụ việc: ô chỉ đọc, liên kết đúng, ô khác lưu được; cổng ghi lậu của Task 15 xanh; cổng `cotDanhSachPhaiTroDungCotForm` xanh.

### Task 102: So số liệu trước và sau trên cùng một bản sao dữ liệu
- **AC:** AC-R01, AC-R05
- **Tệp:** Tạo: `tools/uat-so-tdc/so-sanh-bao-cao.cjs`, `tools/uat-so-tdc/README.md`.
- **Phụ thuộc:** Task 98
- **Việc:** Kịch bản gọi `/reports/tdac` (vụ án, vụ việc), xuất Phụ lục 1–6, dựng gói báo cáo tháng và đọc số thẻ TĐC/ĐC của danh sách Vụ việc, Vụ án; lưu ảnh chụp số liệu ở commit gốc của nhánh, rồi chạy lại sau migrate + nạp dữ liệu cũ; in khác biệt và thoát mã 1 khi có khác biệt ngoài nhóm theo lý do.
- **Xong khi:** Chạy trên bản sao dữ liệu tại máy: khác biệt duy nhất là nhóm theo lý do; kết quả ghi vào `docs/evidence-report.md`.

---

## Milestone 13 — Dữ liệu mẫu, phi chức năng, UAT và monkey

### Task 103: Bộ sinh dữ liệu mẫu cho kiểm thử
- **AC:** AC-85, AC-89
- **Tệp:** Tạo: `tools/uat-so-tdc/gieo-du-lieu.cjs`, `tools/uat-so-tdc/sinh-tep-excel.cjs`, `tools/uat-so-tdc/package.json`.
- **Phụ thuộc:** Task 97, Task 87
- **Việc:** Sinh đúng mục 7.3 của SPEC qua API thật (không chèn thẳng CSDL, trừ việc lùi ngày cho bản ghi cũ): 420 Sổ TĐC Vụ việc, 180 Sổ TĐC Vụ án, 60 Sổ ĐC; mỗi trạng thái ≥ 15, mỗi mức cảnh báo ≥ 10 gồm 5 bản ghi đúng ranh giới; rà soát 0–8 dòng, 12 quá kỳ; nội dung 1.500 ký tự, họ tên 60 ký tự; 4 tổ, 8 tài khoản; 100 Vụ việc + 40 Vụ án gồm 6 Vụ án hạn chế; một tổ trống. Chế độ `--5000` cho đo hiệu năng. Sinh các tệp Excel: 300 dòng sạch, 300 dòng có 4 lỗi + 6 trùng, 2.000 dòng, sai tiêu đề, có macro. Có seed cố định; chạy lại không nhân đôi.
- **Xong khi:** Chạy trên CSDL thử trống cho ra đúng các con số của 7.3 (kịch bản tự đếm và in bảng đối chiếu).

### Task 104: Đo hiệu năng danh sách, thẻ, nhập, bộ tính cảnh báo
- **AC:** AC-85, AC-86, AC-87
- **Tệp:** Tạo: `backend/src/stay-register/stay-performance.database.spec.ts`, `tools/uat-so-tdc/do-hieu-nang.cjs`.
- **Phụ thuộc:** Task 103, Task 81, Task 65
- **Việc:** Với 5.000 bản ghi: 50 lần gọi API danh sách (trang 20, có lọc và tìm) và 50 lần thẻ thống kê, lấy lần chậm thứ ba (p95) ≤ 1.000 ms; xem trước 2.000 dòng ≤ 20 giây, xác nhận ≤ 30 giây; bộ tính 5.000 bản ghi ≤ 60 giây và hai tiến trình song song không gửi trùng. Chậm thì thêm chỉ mục (migration chỉ thêm) dựa trên `EXPLAIN ANALYZE`, ghi số đo trước/sau.
- **Xong khi:** Mọi ngưỡng đạt trên PostgreSQL tại máy; số đo ghi vào `docs/evidence-report.md`.

### Task 105: Đo bố cục ở 1366 px và thử migration, kịch bản lùi trên bản sao
- **AC:** AC-88, AC-89
- **Tệp:** Tạo: `tools/uat-so-tdc/do-bo-cuc.cjs`. Sửa: `docs/evidence-report.md`.
- **Phụ thuộc:** Task 103
- **Việc:** Chromium thật ở 1366 × 768 trên hai danh sách và form với bộ dữ liệu mẫu (300 dòng): đo bằng toạ độ rằng trang không có thanh cuộn ngang ngoài bảng, không ô nào đè ô khác, tiêu đề cột còn thấy khi cuộn. Trên bản sao dữ liệu production tại máy, thử HAI trường hợp lùi (F13): (a) sổ chưa dùng (chỉ có bản ghi chuyển từ hồ sơ / nạp dữ liệu cũ): `prisma migrate deploy` → `backend/scripts/rollback/stay-register-down.sql` → migrate lại, không lỗi, các cột TĐC cũ của hồ sơ còn nguyên; (b) sổ đã có một bản ghi nhập tay, một lượt Excel, một dòng rà soát: kịch bản lùi TỪ CHỐI chạy; đường lùi là tắt công tắc `stay-register` (dữ liệu còn nguyên, bật lại thấy đủ) sau khi xuất Excel đầy đủ. Đối chiếu rằng migration chỉ có `CREATE`/`ADD`.
- **Xong khi:** Kịch bản đo thoát 0 và có ca gieo lỗi (ép một cột rộng) thoát 1; nhật ký migrate/lùi ghi vào báo cáo.

### Task 116: Khai đủ khối tầng sâu cho các kịch bản `deep_block_pending`
- **AC:** AC-74, AC-85, AC-86
- **Tệp:** Sửa: `uat/approved/_nguon/g*.py` (chỉ thêm khối `access`, `db_assert`, `audit_assert`, `perf_budget`, `idempotency` và đổi `type`; không đổi bước, không đổi kết quả mong đợi), `uat/approved/_build.py` (nhận khối mới), các tệp sinh ra, `uat/approved/_coverage-ledger.md`, `UAT-COVERAGE.md` (ghi chú).
- **Phụ thuộc:** Task 94, Task 104, Task 118
- **Việc:** Lúc review kỹ thuật có 26 kịch bản mang `deep_block_pending` vì route của sổ chưa tồn tại; sau khi thêm kịch bản cho các AC mới con số là 35 (bảng "Khối tầng sâu chưa khai" trong `_coverage-ledger.md`; đếm lại từ tệp ấy lúc làm). Nay route, tên bảng, tên thực thể nhật ký đã có: khai khối cho TỪNG kịch bản, đổi `type` sang SECURITY / PERMISSIONS / DATA / PERFORMANCE cho đúng, gỡ `deep_block_pending`. Đây là ngoại lệ duy nhất của luật "không sửa `uat/approved/**`"; giá trị trong khối lấy từ SPEC (ma trận mục 2, AC-85, AC-86), không lấy từ mã.
- **Xong khi:** `python uat/approved/_build.py --check` không còn PROBLEM; bảng "Khối tầng sâu chưa khai" trống; `git diff` của nguồn kịch bản không chạm dòng `steps=`/`exp=` nào.

### Task 106: Bộ chạy UAT HTTP + Chromium cho mọi kịch bản đã duyệt
- **AC:** AC-01, AC-74, AC-81
- **Tệp:** Tạo: `tools/uat-so-tdc/workflow.cjs`, `tools/uat-so-tdc/browser.cjs`. Sửa: `UAT-COVERAGE.md` (cột Kết quả).
- **Phụ thuộc:** Task 103, Task 102, Task 116
- **Việc:** Theo khuôn `tools/uat-phan-cong/`: chạy từng dòng của `UAT-COVERAGE.md` thuộc lượt này (kịch bản trong `uat/approved/`, cộng `uat/added/` nếu có) trên máy chủ thật tại máy với dữ liệu Task 103, gồm sáu hành trình J-01 tới J-06 và 19 ví dụ V-01 tới V-19; bước chuẩn bị phát hành phiên bản quy tắc chứa hai hành động mới theo runbook Task 111; kỳ vọng lấy từ kịch bản, không lấy từ mã. Tránh bẫy đã biết: không chờ `networkidle` (SSE), tắt service worker khi chặn route, giãn nhịp theo giới hạn tần suất. Bộ chạy đếm số ca đã chạy và thoát 1 khi 0 ca. Kết quả của lượt đường cơ sở đã ghi trong `UAT-COVERAGE.md` (`docs/spec/baseline.md`) được giữ làm cột đối chứng, không ghi đè mất.
- **Xong khi:** Mọi dòng của ma trận có kết quả thuộc một trong bốn loại của protocol §9; dòng không PASS có `QĐ-n`.

### Task 107: Hồi quy toàn bộ, dùng thử như người dùng thật, monkey một lần
- **AC:** AC-R02, AC-R04, AC-R05, AC-R07, AC-R09, AC-R10, AC-R11, AC-R12
- **Tệp:** Sửa: `tools/monkey-test/profiles/` (thêm hai màn sổ), `tools/monkey-test/duong-mac-dinh.txt`, `docs/evidence-report.md`, `docs/user-trial-report.md`, `PROGRESS.md`.
- **Phụ thuộc:** Task 104, Task 105, Task 106
- **Việc:** Chạy lần lượt (không song song): backend `npm test`, Database Gate đầy đủ tại máy, frontend `npx vitest run --no-coverage`, `npx tsc -b`, engine gate. Xác nhận mọi spec ghim của Task 1–6 và Task 108 xanh; chạy thử hai runbook (Task 111, Task 114) trên máy. Lượt dùng thử cuối theo protocol §9 bước 5 trên sáu hành trình và mọi vai; chạy `stub-check`, `ui-runtime-audit` trên 12 màn mới và 8 màn sửa. Chạy bộ monkey MỘT LẦN ở cuối với seed ghi lại. Sửa mọi điểm mức cao và vừa rồi chạy lại kịch bản bị ảnh hưởng.
- **Xong khi:** Bốn điều kiện §8(a) của protocol đạt; `docs/evidence-report.md` có số ca, số đo và seed monkey; `PROGRESS.md` ghi trạng thái cuối.

---

## Bảng AC → Task

| AC | Task |
| --- | --- |
| AC-01 | 19, 106 |
| AC-02 | 21, 51 |
| AC-03 | 47, 48, 50, 51, 52, 55, 92 |
| AC-04 | 49, 53, 77 |
| AC-05 | 48, 51 |
| AC-06 | 30, 48, 50, 77 |
| AC-07 | 48, 50 |
| AC-08 | 54, 70 |
| AC-09 | 21, 53 |
| AC-10 | 52, 83, 84, 85 |
| AC-11 | 22, 56 |
| AC-12 | 56 |
| AC-13 | 16, 22, 59 |
| AC-14 | 29, 33 |
| AC-15 | 33 |
| AC-16 | 11, 16, 22 |
| AC-17 | 16, 22 |
| AC-18 | 22, 71, 74 |
| AC-19 | 57 |
| AC-20 | 16, 22 |
| AC-21 | 58 |
| AC-22 | 13 |
| AC-23 | 23 |
| AC-24 | 23, 43 |
| AC-25 | 13, 23 |
| AC-26 | 28 |
| AC-27 | 35, 36, 43 |
| AC-28 | 40, 41, 44 |
| AC-29 | 46 |
| AC-30 | 13, 31, 35, 36 |
| AC-31 | 13 |
| AC-32 | 14, 24 |
| AC-33 | 12, 14 |
| AC-34 | 14 |
| AC-35 | 39, 41, 43 |
| AC-36 | 38, 86, 111 |
| AC-37 | 14, 24 |
| AC-38 | 73, 74 |
| AC-39 | 73, 74 |
| AC-40 | 24, 59 |
| AC-41 | 42, 45 |
| AC-42 | 42, 45 |
| AC-43 | 37, 42, 45, 85, 112 |
| AC-44 | 25 |
| AC-45 | 25, 31, 33 |
| AC-46 | 25, 33 |
| AC-47 | 32, 33 |
| AC-48 | 32, 33 |
| AC-49 | 26, 79, 81 |
| AC-50 | 79, 81 |
| AC-51 | 80, 82 |
| AC-52 | 75, 78 |
| AC-53 | 55, 76, 78 |
| AC-54 | 75, 77 |
| AC-55 | 27, 34 |
| AC-56 | 62, 87 |
| AC-57 | 61, 63 |
| AC-58 | 63 |
| AC-59 | 63 |
| AC-60 | 65, 68 |
| AC-61 | 64, 68 |
| AC-62 | 65, 68 |
| AC-63 | 65 |
| AC-64 | 63 |
| AC-65 | 67, 69 |
| AC-66 | 64 |
| AC-67 | 71, 74, 91, 92 |
| AC-68 | 72, 74, 90, 92 |
| AC-69 | 88, 92 |
| AC-70 | 16, 22 |
| AC-71 | 16, 92 |
| AC-72 | 89, 92 |
| AC-73 | 59 |
| AC-74 | 9, 18, 94, 106, 116 |
| AC-75 | 17, 49, 54, 94 |
| AC-76 | 17, 94 |
| AC-77 | 93 |
| AC-78 | 58 |
| AC-79 | 12 |
| AC-80 | 20 |
| AC-81 | 15, 18, 19, 106 |
| AC-82 | 96 |
| AC-83 | 97 |
| AC-84 | 97 |
| AC-85 | 103, 104, 116 |
| AC-86 | 104, 116 |
| AC-87 | 81, 104 |
| AC-88 | 7, 105 |
| AC-89 | 103, 105 |
| AC-90 | 42 |
| AC-91 | 32, 39, 86 |
| AC-92 | 110 |
| AC-93 | 31, 71 |
| AC-94 | 7, 16, 65, 83, 87 |
| AC-95 | 79 |
| AC-96 | 17, 94 |
| AC-97 | 79, 83 |
| AC-98 | 36, 39, 43 |
| AC-99 | 67, 68 |
| AC-100 | 66 |
| AC-101 | 15 |
| AC-102 | 90, 92 |
| AC-103 | 91, 92 |
| AC-104 | 80, 82 |
| AC-105 | 80 |
| AC-106 | 16, 94 |
| AC-107 | 60, 68 |
| AC-108 | 75, 77, 78 |
| AC-109 | 40 |
| AC-110 | 8, 57, 95 |
| AC-111 | 17, 118 |
| AC-112 | 110 |
| AC-113 | 111 |
| AC-114 | 113 |
| AC-115 | 109 |
| AC-116 | 15, 108, 113 |
| AC-117 | 114 |
| AC-118 | 11 |
| AC-119 | 90 |
| AC-120 | 7 |
| AC-121 | 90, 92 |
| AC-122 | 91, 92, 114 |
| AC-123 | 31, 117 |
| AC-124 | 115 |
| AC-R01 | 4, 97, 98, 102 |
| AC-R02 | 1, 15, 107 |
| AC-R03 | 1, 15 |
| AC-R04 | 2, 3, 36, 107 |
| AC-R05 | 3, 102, 107 |
| AC-R06 | 100, 101 |
| AC-R07 | 6, 107 |
| AC-R08 | 6, 99 |
| AC-R09 | 6, 107 |
| AC-R10 | 6, 107 |
| AC-R11 | 5, 10, 107 |
| AC-R12 | 107, 108, 109 |

Đã kiểm bằng máy (sau khi áp `docs/spec/review-fixes.md`): 136 mã AC (AC-01..AC-124, AC-R01..AC-R12), không mã nào thiếu task; 118 task, số task duy nhất (1..118); thứ tự thực thi là thứ tự trong tệp và không task nào phụ thuộc task đứng sau trong tệp.
