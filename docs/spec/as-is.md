# Hiện trạng (mã nguồn là chuẩn) — 11/12/2026, `origin/main` 3592f5d2 + PR #710

## Công nghệ và kiến trúc
- Backend NestJS 11 + Prisma 7 + PostgreSQL (prod 16, local/CI 18); mỗi module một thư mục `backend/src/<module>` có `feature.manifest.ts`; công tắc `feature_flags` + `@FeatureFlag`.
- Frontend React 19 + Vite + react-query; `frontend/src/features/*` (menu, routes), `frontend/src/pages/*`; khung danh sách dùng chung `components/shared/ListPageShell`.
- Quyền: `action:subject` (`backend/prisma/permission-resources.ts`), quyền theo tổ đang ENFORCE trên production; phạm vi bản ghi qua `common/utils/scope-filter.util.ts`.
- Deploy: merge `main` → GitHub Actions → VM; `prisma migrate deploy` tự chạy.

## Mô hình dữ liệu liên quan
| Thực thể | Trường / trạng thái liên quan TĐC, ĐC |
| --- | --- |
| `Incident` (Vụ việc) | `status`: … `TAM_DINH_CHI`, `PHUC_HOI_NGUON_TIN`, `TDC_HET_THOI_HIEU`, `TDC_HTH_KHONG_KT`, `DINH_CHI` (chỉ dữ liệu cũ); `soQuyetDinhTamDinhChiVV`, `ngayTamDinhChiVV`, `canCuTamDinhChi`, `lyDoTamDinhChiVuViec[]`, `soLanTamDinhChiVV`, `daRaSoatVV`, `ngayRaSoatVV`, `soQuyetDinhPhucHoiVV`, `ngayPhucHoiVV`, `ketQuaPhucHoiVuViec`, `ngayHetThoiHieuVV`. Không có phân loại tội phạm |
| `Case` (Vụ án) | `status`: … `TAM_DINH_CHI`, `DINH_CHI`; `capDoToiPham`; `lyDoTamDinhChiVuAn[]`, `soQuyetDinhTamDinhChi`, `ngayTamDinhChi`, `soLanTamDinhChi`, `daRaSoat`, `ngayRaSoat`, `soQuyetDinhPhucHoi`, `ngayPhucHoi`, `ketQuaPhucHoiVuAn`, `ngayHetThoiHieu`, `soQDDinhChiVuAn`, `ngayDinhChiVuAn`, `canCuTamDinhChiVuAn`, `canCuPhucHoiVuAn`; `investigationPhase` (INITIAL / SUPPLEMENTARY / REINVESTIGATION / RESTORED) |
| `Subject` (bị can) | Không có TĐC theo bị can |
| `IncidentStatusHistory`, `CaseStatusHistory` | Từ / đến / lúc; chỉ bên Vụ việc có ghi chú |
| `SuspensionActionPlan` | Kế hoạch khắc phục; có API tạo/xoá, không có màn hình |
| `ProcRecordPause` | Dừng đồng hồ quy trình khi hồ sơ TĐC |
| `Crime` | Danh mục điều luật; không có mức nghiêm trọng |

## Hành vi hiện có liên quan
| # | Hành vi | Nơi |
| --- | --- | --- |
| H1 | Vụ việc đổi trạng thái qua `PATCH /incidents/:id/status` theo bảng chuyển (`incidents.constants.ts:50-95`). Vào TĐC bắt buộc số + ngày QĐ (`incidents.service.ts:1886-1906`) và ≥ 1 lý do (`:1908-1911`); **căn cứ không bắt buộc**: thiếu thì giữ giá trị đang có (`dto.canCu ?? existing.canCuTamDinhChi`, `:1913`). Ra khỏi TĐC chỉ tới `PHUC_HOI_NGUON_TIN` (bắt buộc số + ngày QĐ), `TDC_HET_THOI_HIEU`, `TDC_HTH_KHONG_KT`. Ba đích kết quả nghiệp vụ `DA_CHUYEN_VU_AN`, `DA_NHAP_VU_KHAC`, `DA_CHUYEN_DON_VI` (`incidents.constants.ts:5-9`) bị route này từ chối 400 `BUSINESS_ACTION_REQUIRED`, trạng thái giữ nguyên (`:1845-1850`; đo lại ở lượt đường cơ sở, `baseline.md` SDC-11-03). Ghi lịch sử + audit | `incidents.service.ts:1829-1984` |
| H2 | Vụ án, đường sửa thẳng `PUT /cases/:id` (`update`, `cases.service.ts:2302`): không có bảng chuyển; vào TĐC đòi ngày QĐ có thật và tăng `soLanTamDinhChi` (`:2698-2714`). Bị **khoá theo từng Vụ án đã nhận quản trị, không theo công tắc**: `adopted` = có `governanceRuleVersionId` hoặc `fieldDefinitionVersionId` hoặc `governanceRevision > 0` (`:2763-2766`); Vụ án đã nhận mà đổi `status` thì bị từ chối (`:2767-2774`), đổi cột pháp lý (ngày, số QĐ, lý do, căn cứ TĐC/phục hồi/ĐC, `soLanTamDinhChi`, hạn) cũng bị từ chối (`:2775-2817`). Vụ án chưa nhận quản trị vẫn sửa thẳng được kể cả khi `CASE_GOVERNANCE_V1` bật | `cases.service.ts:2698-2817` |
| H3 | Vụ án, hành động pháp lý có duyệt (`POST /cases/:id/actions` → submit → review → execute): `SUSPEND_*`, `DISCONTINUE_*`, `RESTORE_SUSPENDED` (TĐC → Đang điều tra, giai đoạn RESTORED), `REVIEW_EXPIRY`, `DISCONTINUE_EXPIRED`. Ghi `CaseDecision`, lịch sử, hạn. **Không** ghi các cột TĐC cũ | `cases/governance/legal-action.catalog.ts`, `legal-workflow.service.ts:1167-1192` |
| H4 | Báo cáo TĐC (`/reports/tdac`) và Phụ lục 1–6 đọc lịch sử trạng thái + các cột TĐC, `ngayHetThoiHieu*`, `SuspensionActionPlan` | `reports/tdac/tdac.service.ts` |
| H5 | Danh sách Vụ việc có thẻ "Tạm đình chỉ" (nhóm `tam-dinh-chi`); danh sách Vụ án có thẻ "Tạm đình chỉ", "Đình chỉ" | `IncidentListPageShell.tsx:292`, `CaseListPageShell.tsx:285-302` |
| H6 | Form Vụ án có tab "Vụ việc TĐC", "Vụ án TĐC" (trường cũ, sửa tự do) | `features/cases/legacy-form-layout.def.ts:856,994` |
| H7 | Hồ sơ TĐC làm dừng đồng hồ quy trình xử lý; mở lại thì dời hạn bước | `processing-flow/records/processing-pause.service.ts` |
| H8 | TĐC không tính là "đã kết thúc" (`common/trang-thai/trang-thai-ket-thuc.ts`) | |
| H9 | Chuyển Vụ việc → Vụ án chỉ bằng `POST /incidents/:id/prosecute` (`incidents.controller.ts:513`; `PATCH …/status` không tới được `DA_CHUYEN_VU_AN`, xem H1), Đơn thư → Vụ án: một giao dịch, có `requestKey` chống trùng | `incidents.service.ts:2585`, `case-source-creation.service.ts` |
| H10 | Nhập Excel kiểu xem trước → xác nhận (token một lần, lỗi theo dòng, tệp mẫu) | `teams/team-ward-charges.import.ts` |
| H11 | Phân công ĐTV cho Vụ việc ghi `status`. Đơn (`assignInvestigator`, `incidents.service.ts:2378`): chỉ chặn hồ sơ đã kết thúc (`:2408-2412`), mà TĐC không thuộc nhóm kết thúc (H8), nên Vụ việc đang TĐC được phân công và `status` bị ghi thành `DANG_XAC_MINH` khi có ĐTV (`:2470-2472`), tức ra khỏi TĐC không qua QĐ phục hồi. Hàng loạt: cùng cách (chỉ bỏ qua trạng thái kết thúc `:144`, ghi `DANG_XAC_MINH` `:187-189`) | `incidents.service.ts:2408-2472`, `incidents/bulk/incidents.bulk.service.ts:144-189` |
| H12 | `POST /cases` nhận `status` từ thân yêu cầu (`status: dto.status ?? CaseStatus.TIEP_NHAN`), nên tạo được Vụ án thẳng ở TĐC/ĐC | `cases.service.ts:1662`, `cases/dto/create-case.dto.ts:216` |
| H13 | `PUT /incidents/:id` (`update`, `incidents.service.ts:1320`) không ghi `status` nhưng danh sách cột được ghi có các cột TĐC/phục hồi/thời hiệu: `lyDoTamDinhChiText` (`:1406`), `lyDoTamDinhChiVuViec`, `daRaSoatVV`, `ketQuaPhucHoiVuViec` (`:1411-1415`), `canCuTamDinhChi` (`:1419`), số QĐ TĐC và phục hồi (`:1425-1426`), ngày TĐC, phục hồi, hết thời hiệu (`:1469-1471`). `POST /incidents` cũng nhận các cột này lúc tạo (`:1161-1190`), trạng thái luôn `TIEP_NHAN` (`:1248`) | `incidents.service.ts:1320, 1406-1471` |
| H14 | CLI di trú dữ liệu hệ cũ ghi `status` thẳng vào bảng, không qua service: Vụ án (`legacy-migration/cli/enrich-status.ts:53`), Đơn thư / Vụ việc / Vụ án (`legacy-migration/trang-thai/ap-trang-thai-he-cu.ts:307-311`, có đích `TAM_DINH_CHI`) | `backend/src/legacy-migration/` |
| H15 | Gói báo cáo tháng là một nơi ĐỌC nữa của trạng thái TĐC và các cột TĐC/phục hồi/thời hiệu (ngoài H4): nhóm trạng thái (`:40, :56`), danh sách cột (`:133-177`), ngày hết thời hiệu (`:303, :319-320, :349`) | `reports/monthly-package/monthly-report-builder.service.ts` |
| H16 | Xoá mềm chỉ làm được khi hồ sơ ở `TIEP_NHAN`: Vụ việc (`incidents.service.ts:1674-1675`), Vụ án (`cases.service.ts:3033-3034`, khoá nguyên tử `:3167-3171`). Hồ sơ đang TĐC/ĐC không xoá mềm được | như cột trái |

## Số đo production (chỉ đọc, 11/12/2026)
| Chỉ số | Giá trị |
| --- | --- |
| Vụ việc đang `TAM_DINH_CHI` | 504 (118 có số + ngày QĐ; 0 có ngày hết thời hiệu) |
| Vụ án đang `TAM_DINH_CHI` | 29 (0 có QĐ, 0 có thời hiệu, 0 có mức nghiêm trọng) |
| Vụ án `DINH_CHI` | 0 |
| Vụ án có bất kỳ trường TĐC nào | 9 |
| Công tắc | `CASE_GOVERNANCE_V1` bật; `processing_flow*` bật |

## Chỗ lệch và nợ kỹ thuật
| # | Chỗ lệch | Xử lý trong đợt này |
| --- | --- | --- |
| L1 | Ba đường ghi TĐC/phục hồi không thống nhất; H3 không ghi cột mà H4 đọc | Sửa: một cửa ghi |
| L11 | Ngoài ba đường của L1 còn bốn chỗ ghi trạng thái hoặc cột TĐC đi vòng qua bảng chuyển: phân công ĐTV đơn và hàng loạt (H11), `POST /cases` (H12), `PUT /incidents/:id` (H13), CLI di trú (H14) | Sửa: SPEC BR-40, BR-41; CLI di trú thì chạy lại công cụ nạp sổ để đối soát |
| L2 | Không nhớ trạng thái trước khi TĐC | Sửa |
| L3 | Phân loại tội phạm chỉ có ở Vụ án; thời hiệu nhập tay | Sửa |
| L4 | `soLanTamDinhChiVV`, `ketQuaPhucHoiVuViec` không bao giờ được ghi | Sửa (L5 trong vòng hỏi) |
| L5 | Báo cáo TĐC nhóm theo lý do sai từ khi lý do là mảng (`tdac.service.ts:193,580`) | Sửa (L6 trong vòng hỏi) |
| L6 | `scheduler/deadline.scheduler.ts:21-31` coi TĐC là đã kết thúc, trái H8 | Sửa (L6 trong vòng hỏi) |
| L7 | `SuspensionModal`, `ResumeModal`, `ActionPlanTab`, `TdcBackfillBanner` không được màn nào dùng | Gỡ hoặc thay bằng thành phần mới (L7 trong vòng hỏi) |
| L8 | Không có TĐC theo bị can | Thêm ở sổ |
| L9 | `IncidentStatus.DINH_CHI` không thuộc nhóm thẻ nào; `CaseStatusHistory` không có ghi chú | Ghi nhận, không sửa |
| L10 | Tài liệu `CLAUDE.md` ghi "15 trạng thái vụ việc"; mã có 16 | Ghi nhận |

## Test và lệnh
- Backend: jest (`backend/`), spec PostgreSQL thật `*.database.spec.ts` chạy với `DYN_REPORTS_DATABASE_URL`; lượt đầy đủ gần nhất 03/12: 11.226 đạt, 1.393 bỏ qua (cần CSDL), 1 đỏ đã sửa.
- Frontend: vitest (`frontend/`), kiểm kiểu `npx tsc -b`.
- UAT HTTP + Chromium theo từng đợt trong `tools/uat-*`.
- Lệnh đầy đủ: mục "Lệnh của quy trình" trong `CLAUDE.md`.
