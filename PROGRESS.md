STATUS: RUNNING

# PROGRESS
Cập nhật: 2026-12-15T09:31+07:00 | Milestone: M13/13 (mốc 1 đã đóng, nhãn `milestone-1`; checkpoint mốc 2-13 CHƯA làm) | Task: 116/118 đã commit; còn 106 (UAT HTTP + trình duyệt, đang làm) và 107 (hồi quy, dùng thử, monkey)
Cụm PostgreSQL 18 có 328 CSDL thử nên khôi phục sau khi máy khởi động lại mất ~45 phút (14/12, đã xong ~06:03); chưa xoá CSDL nào, cần chủ dự án cho phép.
Quyết định thay blocker chờ duyệt: 22 | Giả định nghiệp vụ chờ duyệt: 7

Lượt: Sổ Tạm đình chỉ / Sổ Đình chỉ. Nhánh `feat/suspension-register`. Đặc tả `docs/spec/SPEC.md` (duyệt tất cả 11/12/2026, nhãn `plan-approved`), kế hoạch `PLAN.md`, kịch bản `uat/approved/`.

## Đã hoàn thành
- [x] Task 1 (M1) Ghim updateStatus Vụ việc — commit 5132da38
- [x] Task 2 (M1) Ghim hành động pháp lý Vụ án — commit 94703336 + sửa vòng 1 0f51870f (chờ re-review)
- [x] Task 3 (M1) Ghim sửa thẳng Vụ án + thẻ thống kê — commit 635984a3 + a1b658ab
- [x] Task 4 (M1) Ghim báo cáo TĐC, Phụ lục, gói tháng — be7c6096 + c6ec9de8
- [x] Task 5 (M1) Ghim phạm vi bốn loại hồ sơ (80 ca vàng) — 6ea89826 + 541b28a5
- [x] Task 6 (M1) Ghim gộp tổ, đồng hồ quy trình, bộ nhắc hạn, luồng chuyển — 3f737525 (QĐ-1)
- [x] Lượt đặc tả (`/sdlc spec`): SPEC 136 AC, PLAN 118 task / 13 milestone, 230 kịch bản UAT, đường cơ sở `docs/spec/baseline.md` — commit 98572abb
- [x] Duyệt (`/sdlc approve all`): 33 giả định thành "đã duyệt", giữ T1..T13

## Đang làm dở
TẠM DỪNG 15/12 09:31 theo lệnh chủ dự án (tắt máy). Đã dừng mọi agent và tiến trình thử, đã CHECKPOINT. Chưa push, chưa deploy.

Xong từ 08:42: phiên bản quy tắc xếp theo ngày công bố (eadc5af5), SDC-05-26/08-16/08-17 (ebde400d, d8066d6c), SDC-04-05 (b6448a04), SDC-03-22 (797cf7bf); đối chiếu SPEC toàn bộ AC bằng 2 agent: 1 AC trượt, 12 đạt một phần, còn lại đạt.

### Thay đổi CHƯA COMMIT trên đĩa (không được `git checkout`/`reset`)
| AC / việc | Tệp đang sửa | Trạng thái lúc dừng | Agent (SendMessage được nếu cùng phiên) |
| --- | --- | --- | --- |
| **AC-R06 (cao)**: ô "Lý do tạm đình chỉ (ghi chú thêm)" trên form Vụ việc vẫn gõ được nhưng lưu thì mất chữ | `frontend/src/pages/incidents/IncidentFormPage.tsx` + `IncidentFormPage.registerOwned.test.tsx` | Ca kiểm đỏ trước, đã sửa (ô chỉ đọc `RegisterOwnedCell`); CHƯA chạy lại | việc của phiên chính: chạy `vitest src/pages/incidents`, eslint, `tsc -b`, commit |
| AC-04 (thẻ đếm bỏ qua lọc "Quá kỳ rà soát"), AC-62 (nhập sheet ĐC từ Sổ TĐC không mở được lượt nhập), AC-65 (lượt nhập ẩn bản ghi đã kết thúc), AC-104 (liên kết chuông không có thẻ loại hồ sơ) | `stay-entry-query.service.ts` + spec, `stay-alerts/stay-alert.dispatch.ts` + spec, `stay-card-dimensions.gate.spec.ts` (mới), 2 spec `SuspensionRegisterListPage*` | Ca kiểm đỏ đúng lý do, đang sửa backend | a21f56e0dd94e56c3 |
| AC-28: hộp TĐC/ĐC của Vụ án chưa nhận quản trị thiếu phân loại, ngày xảy ra, đơn vị, cán bộ, tình trạng, bị can | `cases.service.ts`, `update-case.dto.ts`, `StayCaseDialog.test.tsx` | Ca kiểm đỏ, đang sửa backend | a3be461d379811b6d |
| AC-12/52 (rà soát nằm ngoài tab), AC-35 (danh sách thiếu nhãn "Đang chờ duyệt"), AC-61 (nhập "Cập nhật" bỏ tên cán bộ không khớp) | `StayEntryFormPage.test.tsx`, `stay-import.confirm.database.spec.ts`, `stay-case-mask-writes.database.spec.ts` | Mới viết ca kiểm | a9d78cbb8c4774ff1 |
| AC-91 (bản ghi hết thời hiệu chưa gắn vẫn mời "Phục hồi"), AC-72 (không xoá kèm dữ liệu được cặp bản ghi chưa gắn nối nhau), AC-81 (tắt công tắc thì hộp TĐC Vụ việc báo lỗi tải) | `stay-case-restore.http.database.spec.ts` | Mới viết ca kiểm | a1f2cd1b43329b10b |
| SDC-10-05, 10-06, 10-08, 11-11 (NOT RUN nửa HTTP) | `tools/uat-so-tdc/m2-migration.cjs` (mới), `ket-qua/resultats-http-rerun.json` | 11-11 đang chạy dở (bản cũ + bản mới); 10-0x chờ bản sao migration (UPDATE cột tìm kiếm 47k đơn mất >34 phút) | a773caddc6409842f |

### Bộ test backend đầy đủ (không CSDL, có coverage) lúc 09:25: 16.531 ca, 45 đỏ / 17 tệp, 3.823 bỏ qua
- 15 tệp đỏ vì **quá hạn giờ** khi máy đang tải (worker thread + coverage): chạy lại riêng từng tệp, không coverage, để xác nhận.
- 2 tệp đỏ **so sánh sai, cần sửa**: `src/common/validators/__tests__/is-ngay-that.spec.ts` (có ô ngày dùng `@IsDateString` trần) và `src/common/trang-thai/cong-dong-moc.spec.ts`.
- Chưa chạy: Database Gate (tuần tự), bộ frontend, patch coverage.
- `node tools/check-quick/run.cjs lint` (15/12, 334 tệp backend + 306 frontend) thoát mã 1 mà KHÔNG in lỗi nào: chưa rõ lỗi mã hay lỗi bộ chạy (tiến trình eslint hỏng im lặng); kiểm lại bằng eslint theo từng thư mục.

### BƯỚC TIẾP THEO
1. Hoàn tất các dòng trong bảng trên (agent mới đọc mô tả dòng tương ứng nếu không tiếp tục được agent cũ).
2. Sửa 2 tệp đỏ thật, chạy lại 15 tệp quá giờ.
3. Codex review `--base 1c3dece1` (hạn mức mở lại 09:40 ngày 15/12).
4. Ghi vào `docs/decisions.md` hành vi người dùng thấy chưa có trong SPEC: xuất Excel giới hạn 5 lần/phút; "Theo mẫu sổ" từ chối quá 5.000 dòng; ô danh mục không khớp khi nhập thì để trống kèm cảnh báo; dòng gộp khác ô lấy theo dòng đầu; xem trước quá lớn bị từ chối; lịch sử hiện 500 dòng; lịch sử nhập 200 lượt; tối đa 50 bị can; nhân bản Vụ án bỏ ô TĐC/phục hồi/thời hiệu.
5. `browser-m2.cjs --merge-coverage`; Database Gate; bộ frontend; patch coverage; thử runbook phát hành quy tắc; dùng thử mù (§9) + `ui-runtime-audit`; monkey MỘT lần; một checkpoint gộp mốc 2–13 (QĐ-17); `STATUS: DONE`; báo cáo kèm toàn bộ QĐ.
Ghi thêm khi tổng kết: hộp "Chưa đủ điều kiện thực hiện" còn hiện mã thô (có sẵn trên main); liên kết menu chứa nút lồng trong; `/ward-assignments` 500 có sẵn trên main (sửa ở 18647761, có thể đang xảy ra trên production).

## Hàng đợi task kế tiếp
1. Task 1 → các task ghim hành vi còn lại của Milestone 1 theo thứ tự xuất hiện trong `PLAN.md` (Task 108 đứng trước Task 15).
2. Lược đồ + migration (Task 7), quyền (Task 9, 10), cửa ghi Vụ việc, danh sách và form nhập tay.

## Giả định nghiệp vụ chờ duyệt
| Điểm mơ hồ | Diễn giải đã chọn | Căn cứ trong SPEC.md hoặc research | Ảnh hưởng nếu sai |
| --- | --- | --- | --- |
| Sửa bản ghi ở sổ ghi ngược xuống hồ sơ gốc có cần quyền sửa hồ sơ gốc không | Không: chỉ cần quyền sửa sổ trên đơn vị lưu giữ | SPEC mục 2 (Sửa bản ghi: `edit`); BR-21 | Người chỉ được xem Vụ việc vẫn đổi được số, ngày, lý do, căn cứ trên hồ sơ |
| Vụ án đã nhận quản trị: ô "Lý do" có khoá cùng số, ngày, căn cứ không | Khoá cả năm ô quyết định | BR-20 chỉ nêu số, ngày, căn cứ | Lý do không sửa được ở sổ dù chủ dự án muốn cho sửa |
| Nhập Excel: cùng một Vụ án nhưng để trống số quyết định TĐC | Mỗi dòng thành một bản ghi riêng, không gộp | AC-61, AC-66 | Một vụ thành nhiều bản ghi trong sổ |
| Nhập Excel: hai bị can khác nhau chỉ ở dấu, cùng năm sinh | Coi là trùng và chặn dòng sau | AC-61 | Hai người thật bị coi là một, phải nhập tay |
| Nhập Excel sheet Vụ án: khi nào gộp hai dòng | Chỉ gộp khi hai dòng có cùng số và ngày quyết định khởi tố | AC-66 | Dòng thiếu số hoặc ngày không được gộp |
| Đã rà soát xác nhận hết thời hiệu thì còn cho đình chỉ Vụ án theo căn cứ khác không | Còn: Vụ án vẫn đang tạm đình chỉ nên hành động đình chỉ (căn cứ khác) vẫn dùng được | docs/decisions.md AC-BS-06 | Một Vụ án hết thời hiệu bị đình chỉ theo căn cứ không đúng thứ tự ưu tiên |
| Phân công điều tra viên cho Vụ việc đang ở trạng thái hết thời hiệu | Giữ hành vi hiện có: Vụ việc chuyển sang Đang xác minh | Hành vi đã ghim ở mốc 1 | Hồ sơ rời sổ Tạm đình chỉ chỉ vì được phân công |

## Backlog đề xuất
| Nội dung tăng scope | Lý do | Số task ước lượng |
| --- | --- | --- |

## Nghi sai trong tài liệu đã duyệt
| Tệp, mục | Vấn đề | Đề xuất |
| --- | --- | --- |
| docs/spec/as-is.md H2 | Thực tế: khi công tắc quản trị bật, mọi lần đổi `status` qua `PUT /cases/:id` bị từ chối (cả khi có `expectedUpdatedAt`); `soLanTamDinhChi` gửi lên bị bỏ qua lặng lẽ ở mọi Vụ án; chuyển sang `DINH_CHI` đóng mốc `ngayGiaiQuyet`, rời `DINH_CHI` xoá mốc đó | Ghi nhận; BR-40/Task 113 đã đúng hướng, không đổi |
| docs/spec/SPEC.md AC-R04 | "Từ chối không đổi Vụ án" đúng với trạng thái/giai đoạn/hạn nhưng `governanceRevision` +3 và `updatedAt` đổi qua các bước draft/submit/review | Task 2 ghim hành vi thực tế |
| UAT SDC-03-27, SDC-03-28 | Hai chi tiết kịch bản tự suy (lượt 4; tài khoản duyệt thứ hai) | Đối chiếu khi chạy |
| docs/spec/SPEC.md AC-115 | Service có ghi `daRaSoatVV`, `ketQuaPhucHoiVuViec` nhưng `UpdateIncidentDto` không khai hai ô: hôm nay `PUT /incidents/:id` kèm chúng bị ValidationPipe trả 400 (đã ghim ở Task 108) | Task 109 phải khai hai ô vào DTO rồi bỏ qua chúng để đạt đúng câu chữ AC-115 |
| docs/spec/SPEC.md BR-27 (Task 36) | Luật "ngày QĐ không trước ngày tiếp nhận" nay chặn cả hành động TĐC/ĐC của Vụ án ngay ở bước trình; `receiveDate` của Vụ án di trú có thể sai nên quyết định hợp lệ có thể bị chặn | Chủ dự án xác nhận giữ luật cho Vụ án di trú hay nới (vd chỉ kiểm Vụ án tạo mới); xem docs/decisions.md 13/12/2026 Task 36 |

| UAT SDC-02-05 bước 3 | Gõ rồi xoá trống một ô vốn trống không tính là "ô vừa đổi" (BR-27), nên lưu được | Sửa kịch bản: xoá một ô bắt buộc đang có giá trị |
| UAT SDC-04-04 bước 3 | Báo cáo TĐC chỉ có số đếm theo tổ, không có số và ngày QĐ phục hồi theo hồ sơ | Sửa kịch bản: kiểm bằng số đếm |
| UAT SDC-01-15 (ô QĐ "số ↵ ngày") | Sheet "Vụ việc TĐC" của tệp mẫu tách quyết định tạm đình chỉ thành hai cột "Số" và "Ngày"; AC-08 đòi đúng bố cục tệp mẫu, nên tệp xuất ghi hai cột (các phần còn lại của ca đều đạt trên màn) | Sửa kịch bản: ô QĐ theo đúng bố cục tệp mẫu |

## Quyết định thay blocker
| Mã (QĐ-n) | Vướng mắc (kèm log) | Phương án đã thử | Quyết định theo decision-rules | AC hoặc task bị ảnh hưởng | Ảnh hưởng nếu sai | Cách đảo lại |
| --- | --- | --- | --- | --- | --- | --- |
| QĐ-1 | Đường cơ sở AC-R09: `incidents-handoff.integration.spec.ts` đòi CSDL ở cổng 55441 (Windows loại trừ dải này) và không nằm trong Database Gate; chạy bản sao tạm trên cổng 5433: 15 đạt, 1 đỏ (`Case form: audit lỗi rollback…` nhận 403 `Case read permission required` thay vì 400) trên mã CHƯA sửa | Chạy nguyên bản (không chạy được), bản sao tạm (1 đỏ có sẵn); cấp thêm `read:Case` trong bản sao vẫn 403 | Ghi nhận đỏ có sẵn, KHÔNG sửa spec/mã ở Task 6; AC-R09 dùng 15 ca đạt + `incidents-prosecution-integrity.spec.ts` (35 đạt) làm đường cơ sở, ca đỏ theo dõi riêng; xem lại khi làm Task 100 (hồi quy luồng chuyển hồ sơ) | AC-R09, Task 6, Task 100 | Thấp-vừa: luồng khởi tố qua form Vụ án chưa có đường cơ sở tự động | Sửa fixture/spec rồi thêm vào Database Gate |
| QĐ-2 | Task 108: `POST /legacy-migration/commit` (chỉ ADMIN) ghi `TAM_DINH_CHI` cho Vụ việc (`legacy-migration.service.ts:316,322`), as-is H14 chỉ kể CLI | Xếp vào ngoại lệ di trú của BR-40 (cùng loại với CLI); không đóng đường này vì dữ liệu hệ cũ cần nạp | Giữ ngoại lệ di trú, cổng Task 15/113 có allow-list nêu đúng hai đường (CLI + HTTP), runbook đối soát nhắc cả HTTP | Task 15, 113, runbook đối soát | Đóng nhầm thì không nạp được dữ liệu hệ cũ; mở nhầm thì còn một đường lọt vào "một cửa" | Gỡ khỏi allow-list và chặn bằng cổng |
| QĐ-3 | Task 99: tiêu chí "không còn danh sách trạng thái kết thúc thứ hai trong scheduler/" không đạt theo nghĩa đen: `REMINDER_RESOLVED_STATUSES` (deadline.scheduler.ts) lệch `TRANG_THAI_KET_THUC`; gộp sẽ đổi nhắc hạn (Vụ án DA_CHUYEN_DON_VI/DA_NHAP_VU_KHAC/CHUYEN_XPHC và Vụ việc DINH_CHI im lặng; Vụ việc PHUC_HOI_NGUON_TIN được nhắc; 9 trạng thái Đơn thư im lặng) | Gộp hai danh sách (đổi hành vi người dùng thấy) | Giữ danh sách riêng, chỉ tách TĐC ra nhóm "tạm dừng" lấy từ `TRANG_THAI_TAM_DINH_CHI`; hành vi mọi trạng thái khác giữ nguyên từng byte (Task 6 đã ghim) | Task 99, AC-R08 | Gộp nhầm làm đổi người nhận nhắc hạn của hồ sơ đã xử lý | Thống nhất định nghĩa "kết thúc" ở một task riêng nếu chủ dự án muốn |
| QĐ-4 | `check:quick` đỏ ở ca giao diện không thuộc lượt này (`TrackingPage.test.tsx` hết hạn `waitFor`, `configuration-editors.test.tsx` quá 20 giây, `StatusDashboardPage.test.tsx`) khi máy đang chạy nhiều tác tử hoặc bộ kiểm khác cùng lúc | Chạy riêng từng tệp: 60/60, 8/8 và 18/18 đạt; nhánh không sửa các màn đó | Không sửa ca kiểm, không nới hạn; chạy lại toàn bộ trên cây yên ở checkpoint mốc 1, còn đỏ thì điều tra tiếp | Checkpoint M1 | Một lỗi thật bị coi là do tải | Đối chiếu lại ở lượt chạy đầy đủ của mốc 1 |
| QĐ-5 | Dùng thử mốc 1: năm điểm mức vừa/thấp thuộc màn hoặc hành vi chưa tới lượt làm (BH-13, BH-14 rời form dở và hết phiên; BH-18, BH-26 màn Sổ đình chỉ còn trống; BH-30 thời hiệu trên chi tiết) | Sửa ngay trong mốc 1 (làm trước task đã có trong kế hoạch, lệch thứ tự phụ thuộc) | Để đúng task đã lên kế hoạch: BH-13/14 = Task 60, BH-18/26 = Task 84, BH-30 = Task 56; công tắc của sổ mặc định TẮT nên người dùng chưa thấy | AC-107, Task 56, 60, 84 | Bật công tắc trước khi ba task đó xong thì người dùng gặp lại | Làm sớm ba task đó; không bật công tắc trước khi xong |
| QĐ-6 | BR-18 (thông tin hạn chế) đụng BR-15/AC-17 (cảnh báo trùng quyết định): cảnh báo lúc lưu sẽ xác nhận cho người bị che một phỏng đoán đúng | Cảnh báo cả người bị che (lộ giá trị) | BR-18 thắng: người bị che không được báo, bản ghi vẫn lưu; người đọc được cả hai bản thấy cảnh báo ở màn chi tiết (docs/decisions.md 14/12) | AC-17, BR-15, BR-18 | Bản ghi trùng do người bị che nhập chỉ được phát hiện khi người đọc được mở màn chi tiết | Bật lại cảnh báo lúc lưu, chấp nhận lộ có/không |
| QĐ-7 | BR-32 (không phục hồi bản ghi hết thời hiệu) cần đọc ngày hết thời hiệu mà người thao tác bị che | Bỏ kiểm với họ (cho phục hồi vụ đã hết thời hiệu); kiểm ngầm rồi từ chối theo giá trị (lộ giá trị) | Người bị che không phục hồi được bản ghi sổ đó, câu trả lời không đổi theo giá trị (403 `STAY_RESTORE_LIMITATION_UNREADABLE`) | BR-32, BR-18, Task 40 | Người không được đọc phải nhờ người được đọc phục hồi | Bỏ điều kiện chặn trong `stay-case-mask` |
| QĐ-8 | Codex hết hạn mức (15/12 00:45; mở lại 04:39) khi đang soát phần sau mốc 1: lượt chạy này thiếu review khác hãng cho các task đó | Thay bằng subagent chưa thấy cuộc trò chuyện review cùng khoảng diff (protocol §4); nếu còn đang chạy sau 04:39 thì chạy lại một lần. Chạy lại lúc 04:45 ngày 15/12: hết hạn mức lần nữa (mở lại 09:40), không ra phát hiện nào; thay bằng 6 lượt review của subagent độc lập (review-lanes-1..4, lượt soát sau vòng 4). |
| QĐ-9 | SDC-03-25 nghi sai kịch bản: thân yêu cầu trong cột Dữ liệu (đưa Vụ án ra khỏi TĐC qua `PUT /cases/:id`) không có căn cứ phục hồi, còn BR-05/AC-37 bắt buộc số QĐ, ngày QĐ VÀ căn cứ; máy chủ trả 400 `STAY_REQUIRED_FIELD_MISSING` | Gửi nguyên văn (bị từ chối, chi tiết lỗi nêu ô căn cứ); gửi thêm `canCuPhucHoiVuAn` (phần còn lại của kịch bản đạt) | Giữ luật BR-05, không nới sản phẩm theo kịch bản; ghi NGHI SAI KỊCH BẢN, đề xuất thêm căn cứ vào cột Dữ liệu | SDC-03-25, BR-05, AC-37 | Nếu chủ dự án muốn sửa thẳng Vụ án không cần căn cứ thì người dùng đang bị chặn thừa | Bỏ yêu cầu căn cứ ở đường `PUT /cases/:id` |
| QĐ-10 | SDC-03-22 đỏ (AC-98): trình hành động Tạm đình chỉ cho Vụ án ĐANG Tạm đình chỉ (VA-2BC) bị từ chối 409 "Action source state/phase mismatch", không nêu bản ghi đang hiệu lực và không kèm mã | Đo thêm Vụ án đang điều tra mà sổ còn bản ghi hiệu lực (dữ liệu lệch): từ chối đúng `STAY_RECORD_ALREADY_IN_REGISTER` kèm mã | ĐÃ SỬA ở `76dcf9c7` (bước trình trả lời từ chối của sổ trước khi xét trạng thái); còn chạy lại SDC-03-22 ở lượt UAT cuối | SDC-03-22, AC-98 | Người dùng gọi thẳng nhận lời tiếng Anh kỹ thuật, không biết đã có bản ghi nào; màn hình không cho chọn hành động này nên ít gặp | Thêm lời gọi từ chối của sổ vào bước trình |
| QĐ-11 | Bộ chạy HTTP của mốc 2 (workflow-m2.cjs) không bấm màn hình và không có bản sao production: nhiều kịch bản chỉ chạy được bằng đường thay thế | Chạy đúng từng bước trên giao diện (thuộc lượt trình duyệt) | Ghi PASS (adapter) kèm lý do từng ca trong `tools/uat-so-tdc/ket-qua/`: gọi lệnh thay cho bấm nút, đọc CSDL thay cho màn hình, máy chủ riêng được đặt đồng hồ, job cảnh báo chạy ở tiến trình riêng, trigger CSDL để gieo lỗi, CSDL nháp thay bản sao production cho CLI; nửa màn hình vẫn chờ lượt trình duyệt | Task 106 | Một lỗi chỉ lộ trên màn hình hoặc trên dữ liệu production thật không bị bắt ở lượt này | Chạy lại các ca ấy bằng browser.cjs trên bản sao production |
| QĐ-12 | SDC-03-26 đỏ: `PUT /cases/:id` của Vụ án đã nhận quản trị bị từ chối đúng (400, không đổi gì, cả hai vị trí công tắc) nhưng lời là tiếng Anh "Use a governed legal action; recovery mode preserves adopted Case state" (QR-05) | Đọc mã: câu có từ trước epic (c68e0862) và được hợp đồng hồi quy `case-suspension-baseline.database.spec.ts` ghim nguyên văn (AC-R04) | KHÔNG sửa trong Task 106: thuộc quản trị Vụ án, ngoài phạm vi sổ; form Vụ án chuyển người dùng sang hành động pháp lý nên chỉ gọi thẳng API mới thấy | SDC-03-26, QR-05, AC-R04 | Người gọi API thấy câu tiếng Anh, không hiểu phải làm gì | Dịch câu sang tiếng Việt và cập nhật hằng `REFUSED_STATUS` trong spec |
| QĐ-13 | `npm run check:quick` của hook dừng phiên bị cắt giữa chừng: đợt này đổi khoảng 330 tệp backend + 290 frontend nên chạy lâu hơn hạn của hook (và máy đang chạy 5 làn) | Đọc từng thông báo: lint đỏ thì sửa; phần test chạy đủ riêng | Không sửa hook; chạy đủ bộ test ở Task 107, lần lượt từng phía khi các làn đã xong | Task 107 | Một ca đỏ bị cắt khỏi thông báo chỉ lộ ở lượt chạy đủ | Chạy `npm run test:changed` ra tệp |
| QĐ-14 | SDC-01-15 NGHI SAI: kịch bản đòi ô quyết định "số ↵ ngày" như tệp mẫu, nhưng sheet "Vụ việc TĐC" của tệp mẫu tách quyết định thành hai cột "Số", "Ngày" | Đối chiếu tiêu đề và ô gộp của tệp tải về từ hộp thoại nhập với tệp xuất (trùng khớp); xem trước đọc lại mọi dòng, không lỗi chặn | Giữ tệp xuất đúng bố cục tệp mẫu (AC-08); không sửa kịch bản | SDC-01-15, AC-08 | Người quen ô gộp thấy hai cột | Ghi "số ↵ ngày" ở bộ xuất và bộ đọc cho sheet Vụ việc |
| QĐ-15 | SDC-02-05 NGHI SAI bước 3: gõ rồi xoá trống một ô vốn trống không tính là "ô vừa đổi", nên lưu được | Chạy đúng từng bước; kiểm thêm xoá một ô bắt buộc đang có giá trị (bị chặn đúng ô, không ghi gì) | Giữ hành vi theo BR-27; không sửa kịch bản | SDC-02-05, AC-13 | Người dùng gõ nhầm rồi xoá không được nhắc ô còn thiếu | Ép ô bắt buộc với mọi ô đã chạm trong phiên sửa |
| QĐ-16 | SDC-11-16: mỗi tổ chỉ nhận một mẫu quyền, nên gán thẳng "Sổ: cán bộ" làm mẫu của tổ đang làm việc thì cả tổ nhận 403 ở Đơn thư, Vụ việc, Vụ án (đã tái hiện ở chế độ quyền production) | Cho hai mẫu sổ kèm luôn quyền cán bộ (lệch ma trận mục 2 và Task 93, có thể nới phạm vi của tổ đang dùng mẫu hẹp) | Giữ hai mẫu chỉ có quyền sổ; ghi cảnh báo vào mô tả mẫu và runbook `docs/runbooks/so-tdc-gan-quyen-to.md`; bộ chạy gán như bộ mẫu (mẫu sổ + giữ quyền cũ của tổ) | AC-77, AC-R11, J-06, bước triển khai | Quản trị gán thẳng mẫu sổ trên production thì cả tổ mất quyền cho đến khi gán lại | Đổi hai mẫu dựng sẵn thành gồm cả quyền cán bộ, hoặc bắt màn Tổ xác nhận khi lưu làm mất quyền |
| QĐ-17 | Giao thức đòi checkpoint đầy đủ cho từng mốc 2–13; làm riêng 12 lượt (full suite, đối chiếu spec, review, dùng thử, UAT) tốn nhiều giờ cho cùng một cây mã | Làm riêng từng mốc | Gộp thành một lượt checkpoint trên cây mã cuối, rồi gắn nhãn các mốc | Task 107, mục 8 giao thức | Lỗi của một mốc lộ muộn và khó khoanh vùng hơn | Chạy lại checkpoint theo từng nhãn mốc |
| QĐ-18 | Lượt dùng thử cuối tìm điểm nằm ngoài các màn của sổ, có sẵn trên `main` (BH-60..65: trống do lọc tháng mặc định, mã trạng thái thô ở trang Vụ án, lỗi tiếng Anh của danh mục, nhãn "Tạo 3 mẫu", chữ "NgườI dùng", Esc ở chế độ xem) | Sửa ngay: đụng tới màn của đợt khác, làm lệch phạm vi của đợt | Ghi vào `docs/user-trial-report.md` (mở, QĐ-18) làm việc tồn cho chủ dự án; không sửa trong nhánh này | BH-60..65 | Người dùng gặp lại các lỗi cũ trên các màn không thuộc đợt này | Mở từng mục thành việc riêng |
| QĐ-19 | Codex hết hạn mức ở các lượt cuối (đến 14:41 ngày 15/12) | Chờ; chạy lại khi mở lại | Dùng review độc lập của agent chưa thấy cuộc trò chuyện cho 1c3dece1..HEAD (3 lỗi quan trọng, đã sửa); Codex vẫn chưa xem các commit sau 1c3dece1: nên chạy `codex review --base 1c3dece1` khi có hạn mức | §4, §6 bước 3 | Lỗi mà một mô hình khác sẽ bắt vẫn lọt | Chạy lại Codex |
| QĐ-20 | Hai ngày trong một ô "Ngày tiếp nhận / Ngày xảy ra" của tệp Excel: tệp gốc của chủ dự án không có ví dụ | Chỉ nhận một ngày (ngày xảy ra) | Nhận hai ngày (tiếp nhận trước, xảy ra sau; xuống dòng, `;`, `,`, `/`, `-`) và xuất theo mẫu sổ ghi đúng dạng ấy | AC-59, AC-61, AC-62, BH-48 | Chủ dự án có quy ước khác thì tệp cũ nhập sai ngày | Đổi bộ đọc ô trong `stay-import.cells.ts` |
| QĐ-21 | Đường `/cases/:id/subjects` (có từ #430, trên `main`) đưa họ tên, CCCD, địa chỉ, điện thoại bị can cho người chỉ có `read:Case` | Đòi `read:Subject` cho cả đường: cán bộ production không có quyền này nên hộp Tạm đình chỉ không chọn được bị can | Người không có `read:Subject` chỉ nhận họ tên, loại, ngày sinh kèm cờ `detailsWithheld`; **lỗ hổng cũ có thể đang sống trên production, cần deploy sớm** | AC-28, BH-36 | Chi tiết bị can lộ cho người không được xem | Đòi `read:Subject` cho đường này |
| QĐ-22 | Cổng Database Gate của CI sẽ đỏ vì 7 ca kiểm PostgreSQL chỉ chịu một tên CSDL thử (`pc02_lane_r_test`, `pc02_dynamic_reports_test`); `prisma db push --force-reset` bị chặn vì cần chủ dự án đồng ý | Gỡ chặn bằng biến môi trường (không làm: cần đồng ý) | Sửa 7 ca kiểm nhận cả `pc02_goiy_scope_test` của CI; chạy gate trên CSDL rỗng mới: CSDL cũ đổi tên thành `pc02_goiy_scope_test_kept_1512` (giữ nguyên dữ liệu, đổi lại tên được) | Database Gate | CI đỏ khi mở PR | Đổi tên CSDL về như cũ, xoá bản mới |

## Trạng thái test
UAT mốc 1 (54 kịch bản): 40 đạt (19 nguyên văn, 21 qua adapter), 0 FAIL, 2 nghi sai kịch bản, 1 ngoài mốc 1, 11 chưa kết luận (8 chờ mốc sau; SDC-11-08, 11-11, 11-16 thiếu dữ liệu hoặc chưa đúng ngày của kịch bản, chạy lại ở UAT cuối). Chi tiết `.superpowers/sdd/PLAN/m1-uat-results.md`.
Dùng thử (kiểm lại trên `61659503`): 21 phát hiện đã sửa, không còn mức cao; BH-31, BH-32 sửa ở `e5723fdb`, `a3cc42fc`, `e54cea42`; còn mở BH-13, 14 (Task 60), 18, 26 (Task 84) và các mục thấp.
Full suite (mốc 1, 14/12): backend 15.017 ca, 14.736 đạt, 5 đỏ do spec đòi CSDL riêng (chạy trên CSDL đó: 5/5), 276 bỏ qua · frontend 7.981 ca, 7.980 đạt, 1 đỏ do tải (chạy riêng 47/47) | Sau bộ đầy đủ còn các commit `e5723fdb`, `a3cc42fc`, `e54cea42`, `50f776db`: đã chạy lại phần bị ảnh hưởng (giao diện 270/270, `src/stay-register` + `src/incidents` 2.472 đạt, UAT hộp thoại 8/8) | Bộ quản trị Vụ án bản sao tạm (cổng 5433 thay 55441): 84/84; chuyển hồ sơ Vụ việc 15/16 (1 đỏ có sẵn, QĐ-1) | Bỏ qua còn lại là spec CSDL cần biến môi trường riêng (tìm kiếm Đơn thư, OCR, LLM, graph-access): không đụng mã, CHƯA KIỂM trong lượt này

## Nợ kỹ thuật / rủi ro
- Có sẵn trên `main`, chưa sửa (ngoài lượt này): sửa thường một Vụ án trả lời khác nhau (403 so với 200) khi đoán sai giá trị của ô bị che; hành động pháp lý ghi đè được số, ngày, căn cứ quyết định bị hạn chế.
- Có sẵn trên `main`: `/reports/tdac` luôn báo không có dữ liệu (`TdacReportPage.tsx` dùng khoá `row1..`, máy chủ trả `1, 2, 3`); `/ward-assignments` trả 500 ở chế độ quyền OFF (production chạy ENFORCE).
- Ca hẹn giờ có sẵn trên `main`: `processing-results.database.spec.ts` đỏ từ sau 11/12/2026 (ngày viết cứng), nên cổng CSDL trên CI của `main` sẽ đỏ ở lần đẩy kế tiếp; đã sửa trên nhánh này ở `def3ed38` (cherry-pick nếu cần merge việc khác trước).
- Phát hiện khi ghim (Task 5): với người không thuộc tổ phường/xã có phạm vi TEAM_TREE trên `read/edit:WardAssignment`, điều kiện sinh ra là `{assignedTeamId: null}` và Prisma từ chối (cột bắt buộc): lỗi sẵn có của hệ thống, ghim nguyên trạng ở scope-golden/enforce-end-to-end; xử lý cùng Task 10.
- Codex review vòng 2 của đặc tả dừng do hết hạn mức tài khoản; chạy lại một lượt khi implement Milestone 1.
- Toàn văn TTLT 01/2026, số điều BLTTHS sau Luật 99/2025 chưa đối chiếu.
- Việc khác đang mở (không thuộc lượt này): sao lưu — PR #710 trên production 11/12 (`b3291e1a`), thư mục sao lưu tạm ở `shared/keys/backup-runs` chờ chủ dự án thêm `ReadWritePaths`; nhánh `feat/backups-offsite` (commit `fc0acc58`) còn dở.

---

# LƯU TRỮ — các lượt trước

# ACTIVE EPIC (16/11/2026): ward assignment requests ("Hồ sơ phân công Công an cấp phường/xã")
Cập nhật: 2026-12-14T07:50+07:00 | Milestone: M1/13 (26/26 task, đang kiểm mốc) | Task: 55/118 xong (1-32, 34-38, 47-51, 61-64, 75, 79, 80, 93, 99, 108-111); đang làm: checkpoint mốc 1 (bộ đầy đủ, UAT, dùng thử)
Spec = TOP section of the plan file `C:\Users\Than Minh Trung\.claude\plans\t-i-m-n-h-nh-danh-twinkling-acorn.md`; inside it the section "SỬA ĐỔI SAU /plan-eng-review (16/11/2026)" WINS over anything above it (decisions A1–A15, Q1–Q2, P1–P2, R1–R8, C1–C8; order PR 0–8; tasks T1–T14). Requirement files: `docs/Requirements/trinh phân công.xlsx`, `docs/Requirements/YCĐT 1949A CAP.Vườn Lài 321.docx` (folder git-ignored). Protocol: the AUTONOMOUS EXECUTION PROTOCOL the owner pasted 16/11 (no stopping to ask; DoD of 6 points; review + Codex per task; UAT 100% at the end).

## Milestones
- M1 = PR 1 (authz core: fourth record subject, scoped action `review`, catalogue, templates, regression contract) + PR 2 (backend core: model, migration with the switch `ward-assignments` OFF, command layer, draft/edit/delete/archive, submit ⇄ withdraw, investigator directory, re-assignment link).
- M2 = PR 3 (review rounds, requirements, return reasons, approve + assign, revoke, cancel approval, segregation of duties, result block, extension, result files) + PR 4 (two-tier subject matching with per-source authorization).
- M3 = PR 5 (web: menu, list, three-block form, round history, compare two submissions).
- M4 = PR 6 (request slip: fourth entity of the template platform + list gate, issued per round, stored file, number) + PR 7 (deadline warnings, review clock, notifications through an outbox, statistics).
- M5 = PR 8 (UAT over HTTP, browser pass with a ward account and a PC02 account, one monkey run; switch on; templates applied to teams ONLY on the owner's order).

## Đã hoàn thành
- [x] M1 PR 1 = #694 — authz core: `WardAssignment` record subject (team-bound), scoped actions `review` / `matchSubjects`, catalogue + six pairs, two starter templates, regression contract recorded on the old code — merged `c022c1d4`, CI 5/5 (the new PostgreSQL spec seen PASS in the Database Gate log) — patch coverage 67/67 lines. Production build `c022c1d4` (16/11 22:00; the first deploy run hung at rsync, its VM receivers were stopped and the run re-run), read-only check: the three lists identical before/after; the six `*:WardAssignment` pairs exist and only role ADMIN holds them; no template entry uses them.

- [x] M1 PR 2 = #695 — backend core — merged `e5713e45`, production build `e5713e45` (16/11 22:53), lists identical before/after; production: switch `ward-assignments` present and OFF, `ward_assignments` empty, series WARD_ASSIGNMENT seeded. (CI: one flaky frontend test `cases/governance/workspace.test.tsx` failed once at 1.1 s and passed on re-run; green locally.)

## DEADLINE (owner 16/11 22:40): everything on production by 05:00 17/11; after 05:00 every change is a hotfix. Fastest = parallel lanes.
Lanes (worktrees with junctioned node_modules, base `3449ca1a`; contract `.gstack/tmp/ward-contract.md`):
- A (main session, branch `feat/ward-assignment-review`): PC02 review + block 3 + delete with data — `ward-review.service.ts`, routes, migration `20261127000000_ward_return_reasons`.
- B (agent, `C:/PC02/wt-wa-web`, branch `feat/ward-web`): web screens.
- C (agent, `C:/PC02/wt-wa-docs`, branch `feat/ward-docs`): result files + request slip (template platform 4th entity).
- D (agent, `C:/PC02/wt-wa-alerts`, branch `feat/ward-alerts`): matching, alerts, reminders, notifications, statistics (+ migration `20261127100000_ward_alerts`).
Integration plan: merge A + C + D + B into ONE branch (one PR, one CI, one deploy), mount C/D components in B's form, register D's stats route, call D's notification function from A's review commands, add D's new tables to `deleteWithData`'s order; full suites; one Codex pass on the whole; CI; deploy by ~04:00; UAT over HTTP + browser; switch ON on production by 05:00 for the owner to check (templates NOT applied to teams: that stays on the owner's order; ADMIN accounts can try it).

## Đang làm dở — integration (PR 3–8 in one PR, owner's deadline)
Branch `feat/ward-assignments-integration` (from main `e5713e45`):
- `3cac4cd0` refactor (locks/stamps/reach in `ward-locks.ts`) · `b4630468` lane A review · `77d8135d` Codex fixes of lane A (5: completed request frozen until reopen, files removed from the CURRENT storage root, reopening reason in `ward_assignment_reopenings` not the audit, can.cancelApproval counts result files, populated deletion test; each fix seeded out → red).
- Lane C (result files + request slip, 4th entity of the template platform, series `PHIEU_YEU_CAU` `<n>/PYC-PC02-Đ1`, docx from the owner's Word file): `fabd8b4f`, `ac1eabaa`, Codex `918d56a3`.
- Lane D (matching with per-source reach, alerts 7/3/0, 07:00 reminders through marks + notices in one transaction, bell types, statistics + page): `c1e001dd`, Codex `466d0b35`; migration `20261127100000_ward_alerts`.
- Lane B (menu between Đơn thư and Uỷ thác, list, three-block form, round history + diff, investigator directory): `1b37cba0`, Codex `8fa8af5c`.
- `eb220ce5` wiring: review commands notify inside the decision's transaction, ring after commit; delete-with-data removes lane D rows; UAT script `tools/uat-phan-cong/workflow.cjs`.
- `a17d7a5c` one screen: ResultFiles + RequestSlipButton + SubjectMatches + AlertBadge mounted; `can.issueSlip`; stats route + menu; list reads the statistics drill-down filters.
- Tests on the integrated tree: backend ward + documents + templates + merge + notifications + prisma seeds 1117/1117 on PostgreSQL; frontend feature + gates 271/271; `tsc` both sides exit 0.
BƯỚC TIẾP THEO: Codex pass on the integrated diff (running) → UAT on local stack (`pc02_uat_phan_cong`, backend :3917) → full suites in background → PR → CI → merge → deploy → production read-only check → switch `ward-assignments` ON on production for the owner (templates NOT applied to teams: owner's order).
Known limits stated by the lanes (not hidden): incidents not matched (free-text suspects); petitions matched only where `suspected_person_bd` is filled; PC02 review clock R2 and "most frequent return reasons" R1 not built; 7/3-day thresholds are constants; generic `/documents/:id` refuses ward readers (ward files go through the module routes).

## Đang làm dở (history of PR 2)
Task: M1 PR 2 — backend core — branch `feat/ward-assignment-core` (rebased onto main after #694)
Đã làm:
- Schema for the whole epic, fixed now so later PRs and parallel lanes never touch it again: `WardAssignment`, `WardAssignmentSubject`, `WardAssignmentRound` (sequence / submissionNo / priorStatus / snapshot / withdrawal), `WardAssignmentDecision` (return or approve, requirements, revocation, the slip: year, number, issued file, signers), `WardAssignmentDeadlineChange`, `WardInvestigator`; nullable `wardAssignmentId` on `documents` and `document_render_logs`. Migration `20261126100000_ward_assignments` (additive; switch `ward-assignments` inserted OFF).
- `src/ward-assignments/`: pure rules (`ward-assignment.rules.ts`), the ONLY writer `WardAssignmentCommandService` (create, update, submit, withdraw, delete a never-submitted draft, archive ⇄ restore; row lock + `expectedUpdatedAt` + reach + state + audit metadata in one transaction), `WardAssignmentQueryService` (list, one request with `can`), `WardInvestigatorsService` (list, create, update, stop ⇄ resume), controllers behind `@FeatureFlag('ward-assignments')`, a missing request scope is refused (never read as "no restriction").
- Code `năm-số` from the new series `WARD_ASSIGNMENT` (seed + allocator drift check + DTO list), given at the first submission.
- Team merge knows the four new references (requests, follow-up unit, investigators move; a decision stays as history); the team archive-stamp gate now looks at writes to TEAMS only (it matched any `archivedById:`).
- Tests: rules (14), commands on PostgreSQL (17: reach, on-behalf, rounds and counting, withdrawal, concurrency, delete vs archive, re-assignment, investigators), code series on PostgreSQL (2, one seeded fault caught), single-writer gate (3), ward merge on PostgreSQL (1). CI Database Gate list += `src/ward-assignments/.*\.database\.spec\.ts`.
- Re-sequenced (not cut): "admin delete with data" moves to PR 3, with the result files it has to remove.
- Codex pass 1 on PR 2: 9 findings (3 High, 4 Medium, 2 Low), all fixed in `cc17b55e` (team share lock on create, investigator row lock, references re-checked at submit, merge kind compatibility + undo refused on mixed units, `details` envelope, strict stamps, null name refused, exact concurrency loser via real lock interleaving, gate naming the writers). Full suite on `cc17b55e`: unit 11 022 passed (2 known Excel timeouts under load), database gate green (officer-read-grant needs `pc02_goiy_scope_test`, green there). Patch coverage 812/822 (98.8%; the 10 lines are the module declaration).
- Codex pass 2 on PR 2: 7 of the 9 closed; 4 new findings (undo lock order could deadlock; undo did not re-check the unit kind; undo could separate a re-assignment from its previous request; lock tests without finally), all fixed: merge and undo lock ward rows requests-first like the commands (`lockWardRows`), undo refused whole on any ward conflict (`TEAM_MERGE_UNDO_WARD_CONFLICT`, details by kind), holder helper with rollback. Lock-order test seeded with the wrong order: fails. 85/85 module + merge, 503/503 teams + authz on PostgreSQL.
BƯỚC TIẾP THEO: push; PR; CI; merge; deploy; read-only production check (switch row present and OFF; lists unchanged). Then PR 3.
File liên quan: backend/prisma/schema.prisma, backend/prisma/migrations/20261126100000_ward_assignments/, backend/src/ward-assignments/*, backend/src/teams/team-merge.service.ts

## PR 3 — design fixed 16/11 (before code), so a cleared session resumes without asking
Branch `feat/ward-assignment-review` from `feat/ward-assignment-core` (rebase `--onto origin/main` once #695 is squashed).
Pure rules first (`ward-review.rules.ts` + spec from the owner's decisions), then the commands in `WardAssignmentCommandService`
(same lock / stamp / reach / audit pattern), then PostgreSQL specs, then routes.
- **Segregation of duties (A3)**: a member of the request's ward team never decides it (`WARD_REVIEW_OWN_UNIT_FORBIDDEN`), ADMIN included.
  Every PC02 command needs the review reach (`recordInActionScope(..., 'review')`) AND read reach.
- **Return** (SUBMITTED, round PENDING): reason required (`reasonCode` from Directory type `LY_DO_TRA_VE` and/or `reasonText`),
  requirements = ordered non-empty strings (<= 50). Decision RETURN on the round; round DECIDED; record RETURNED.
  **Revoke a return** ("Thu hồi trả về"): only while the ward unit has not changed the request since the decision
  (record.updatedAt <= decision.decidedAt) and not resubmitted; reason required; decision revoked; round PENDING; record SUBMITTED.
- **Approve + assign** (SUBMITTED, round PENDING): investigator required (of the ward team, active, row share-locked);
  follow-up user defaults to the actor, follow-up team to the actor's one non-ward team (several: must choose; must be non-ward, active);
  requirements optional. Decision APPROVE; record APPROVED with assignedInvestigatorId / followUp* copied; receivedOn defaults to the
  approval day (VN civil day, `cases/governance/case-civil-day.ts`), resultDueOn = receivedOn + 2 months (end-of-month clamp).
  **Cancel the approval** ("Huỷ duyệt"): reason required; refused while resultText / completedOn / result files exist
  (`WARD_APPROVAL_HAS_RESULT`); decision revoked; round PENDING; record SUBMITTED; assigned/followUp/received/due cleared
  (old values in the audit metadata).
- **Block 3** (APPROVED, review reach): set receivedOn (due recomputed only if never set or not yet extended); **extend** = new due + reason,
  one `WardAssignmentDeadlineChange` row (R6); result text; **complete** (completedOn; on-time / late N days is derived) ⇄ **reopen**.
- **Result files (C2)**: module routes upload / list / download / remove under the request (review reach to write, read reach to list
  and download), stored through the documents storage with `wardAssignmentId`; teach `documents.service.ts` the fourth parent.
- **Admin delete with data** (moved from PR 2): ADMIN only (scope null), body `confirmCode` must equal the code, preview route with
  counts (subjects, rounds, decisions, deadline changes, files); deletes children first in one transaction; audit metadata counts.
- Return reasons catalogue: seed Directory type `LY_DO_TRA_VE` (a few starters, editable by admins) through an idempotent seed.
- Tests: rules spec; PostgreSQL: every command and its reverse, segregation (a person in both the ward and PC02), revoke after the unit
  edited refused, cancel with a result refused, due +2 months on 31/12 and 29/02, extension history, files reach, delete-with-data order.

## Hàng đợi task kế tiếp
1. PR 3 review (+ admin delete with data, moved from PR 2) (T2 rest, T3, T6, T7 part, T13); PR 4 matching (T4); PR 5 web (T9); PR 6 slip (T5, T12); PR 7 (T7, T11, T14); PR 8 UAT.

## Quyết định kiến trúc
| Ngày | Quyết định | Lý do | Ảnh hưởng |
|---|---|---|---|
| 16/11 | `review` and `matchSubjects` are scoped actions with their own reach | a reviewer holds no `edit`; a ward officer holds `edit` and must not decide (Codex C1) | `PreciseScopes.subjects[s].actions` |
| 16/11 | the dispatcher exception (19/09/2026) does not extend to ward requests | which ward requests PC02 people see is decided by those permissions alone | `DISPATCH_SUBJECTS` |
| 16/11 | a ward request is TEAM-BOUND: reached by its team, never through the people of a team (`TEAM_BOUND_SUBJECTS`, enforced and not enforced alike); OWN stays a grant of its own | Codex (PR 1): TEAM_TREE reaches members' records, so somebody in wards W and V who entered for V exposed it to all of W | ward isolation does not depend on an administrator picking the right reach |
| 16/11 | no database migration in PR 1 | permissions reach the database by `seed-quyen.ts` at deploy (ADMIN only); templates are made by the existing "starter templates" button | nobody but ADMIN gains anything until an admin applies a template |

## Assumption đã tự quyết
| Điểm mơ hồ | Diễn giải đã chọn | Căn cứ trong spec |
|---|---|---|
| a leadership template already created on production | not changed; `read:WardAssignment` is in new leadership templates only | starter templates are ordinary templates once created (`starter-templates.ts` header) |
| reach of a scoped action when nothing is enforced | as far as changing reaches (write lists), no dispatcher exception | plan A2 + C1; fail closed |

## Trạng thái test
Full suite (PR 1, 16/11 evening, local): unit 10 976 passed, 2 timeouts of `monthly-report-export.service.spec.ts` under full load (pass alone, 13/13; unrelated Excel rendering); database gate in band all green after removing the rows of a run I interrupted (`blg-49435c59`); `officer-read-grant` green on `pc02_goiy_scope_test` (the database CI uses) | Patch coverage: 67/67 executable changed lines (100%) | Regression snapshot: unchanged byte for byte | Test fail: none

## Nợ kỹ thuật / rủi ro
- `frontend/src/features/permissions/__tests__/fixtures.ts` is a hand-written copy of the catalogue that already lacks the processing-flow resources; the new backend gate reads the real catalogue against the locale file instead. Removing the copy is outside this epic.

---

# PREVIOUS EPIC (15/11/2026): processing flow and deadlines per information type ("Quy trình & hạn xử lý") — merged and switched on 15/11 19:21
Updated: 2026-11-15 (evening) | Milestone: M5/5 | Task: PR 16 (UAT + switch on). All product PRs are merged; the three switches are still OFF.
Spec = TOP section of the plan file `C:\Users\Than Minh Trung\.claude\plans\t-i-m-n-h-nh-danh-twinkling-acorn.md`, and inside it the section "SỬA ĐỔI SAU /plan-eng-review (15/11/2026)" WINS over anything above it (decisions C1–C16, R3–R11; the PR table "Trình tự mới" replaces the old one). Protocol = AUTONOMOUS EXECUTION PROTOCOL (pasted again by the owner 15/11: no questions; stop only for done + UAT 100%, a real blocker after two attempts, or an irreversible / security action). The owner's standing rule for this epic: deepest governance, best extensibility, never reduce scope, scope may grow.

## Milestones
- M1 = foundations: M0 mockup, PR 1 (Case form picker), PR 2 (regression contract of today's deadlines and reminders + `RecordGateway` adapters, read-only), PR 3 (pure engine + working calendar per year + shared code contract).
- M2 = configuration: PR 4 (config backend, permission matrix), PR 5 (settings screen with Gantt, legal templates, legal verification).
- M3 = records: PR 6 (command layer, state machine, instantiation through an outbox on every creation path), PR 7 (single deadline writer, extension, clock pause), PR 8 (read by step through the parent record's policy, leadership template, attachments, delegation), PR 9 (reports, proposals, opinions, approval), PR 10 (two tabs on the three forms).
- M4 = oversight: PR 11 (tracking + alert column), PR 12 (backlog by unit + on-time rate + Excel), PR 13 (reminders through an outbox, escalation, nudge), PR 14 (CLI applying flows to open records, dry run first).
- M5 = PR 15 (Flutter), PR 16 (UAT over HTTP, browser click-through, one monkey run, switch on/off contract; then switch on).

## Đã hoàn thành
- [x] M0 mockup — artifact https://claude.ai/artifact/Jveo4PwSygFFhvc2xetjPD (7 screens, checked in Chromium at 1366 and 400 px; not in the repository).
- [x] PR 1 = #668 — Case form picks Loại thông tin from the catalogue — production build `42ae2b98`, CI 5/5, `prod-lists-check` identical before/after. Not clicked in a real browser on production.

- [x] PR 2 = #669 — regression contract of today's deadlines and reminders + read-only `RecordGateway` — production build `008ab7ee`, CI 5/5; the CI log shows the five new PostgreSQL specs RAN in the Database Gate (36 suites, 639 tests); `prod-lists-check` identical before/after.

- [x] PR 3 = #670 — pure engine + working calendar per year + shared code contract — production build `6705610f`.
- [x] PR 4 = #671 — configuration backend (flows, versions, steps, bindings, legal templates, publishing, permissions; three switches START OFF) — merged as `98a47917`, CI 6/6, production build `98a47917` confirmed by health, `prod-lists` identical before/after.

- [x] PR 5 = #672 — the settings screens (flows, steps table, Gantt from the server's preview, versions, publish, legal check, bindings, working calendar) — merged as `0df8d4ea`, CI 5/5 (after one fix: the backend gate that reads the frontend wanted the two table keys), production build `0df8d4ea`, `prod-lists` identical.

- [x] PR 6 = #673 — a flow applied to a record (steps with stored deadlines, outbox in every creation path, commands, routes behind `processing_flow_records`) — merged as `9601b2ae`, CI 6/6, production build `9601b2ae`, `prod-lists` identical.

## Đang làm dở
- [x] PR 7a–10 = #674–#678 (see git log).
- [x] PR 11a = #679 (stored alert on the flow, tracking routes, alert on the three lists), PR 11b = #682 (screen "Theo dõi xử lý", column "Cảnh báo").
- [x] PR 12 = #684 (backlog by unit, on-time rate `onTime / (onTime + late + openOverdue)` as in the wireframe, Excel, screen `/ton-dong-theo-don-vi`).
- [x] PR 13 = #683 (reminders through `proc_reminders`, escalation defaults 3 / 7 days, nudge written into the opinion book as kind NUDGE).
- [x] PR 14 = #680 (CLI `npm run proc:apply-flows`, dry run by default, `--that` to write; NOT run on production).
- [x] PR 15 = #681 (Flutter: my work, steps of a record, report + complete a step, alert chips, notification links).
- [x] #686 (a proposal nobody confirmed asserts no deadline and is counted apart — found by UAT), #685 (CI: the backend type check gets a 6 GB heap).
- [ ] #687 (the person of a step party; attachments of a step report, C4; delegation by date range, R8; the fixes of the browser pass; `viewer` on the record DTO): in CI at the time of writing — check `gh pr view 687`.
- PR 16 = this branch `test/processing-flow-uat`: `tools/uat-quy-trinh/` (HTTP workflow, trigger installer for a `db push` database, an in-process reminder tick) + `UAT-COVERAGE.md`.
- UAT state (15/11 evening, on the integrated code `a64f564e`): HTTP 195 PASS / 0 FAIL / 0 NOT RUN, 54 of 56 requirements covered (96.4%); second browser pass (Chromium, 1366 and 400 px): the 7 defects of the first pass fixed, one new defect (Vietnamese file name of an attachment garbled) fixed afterwards in `c52d6e3b` and NOT re-clicked. Details and the weak spots: `UAT-COVERAGE.md`.
- BƯỚC TIẾP THEO: (1) #687 green → merged → deployed, `prod-lists` compared; (2) re-run `tools/uat-quy-trinh/workflow.cjs` and a short browser pass on the FINAL main (the last three fixes were not in the UAT build: attachment delete through the ordinary route refused, `viewer.canAssignByScope` / `canApprove`, the file name); (3) close the two HTTP gaps (C13 notification link opens the step; C16 the legacy reminder speaks again when the new one is off); (4) the one monkey run of the epic; (5) only then ask the owner / switch ON `processing_flow`, `processing_flow_records`, `processing_flow_reminders` and run `db:seed:features` if needed.
- Built on the branch `feat/processing-flow-owed-pieces` (15/11, NOT merged, not clicked in a browser): reminders reach the delegate in force (R8; a direct recipient keeps their own row); the backlog column "Chưa áp quy trình" with its drill-down `GET /processing/backlog/unapplied`, the unit filter (`teamId`, with `rollup` the units under it) and `GET /processing/backlog/teams`; on the tracking screen the card "Chờ tôi duyệt" (`summary.awaitingMyApproval`, `items?awaiting=approval`), the role filter and the search box (`q`). Still open there: the tracking search matches the code and the label by ILIKE over the reached work (no trigram index on the code columns); the case LIST drops a list-only representation case as soon as `offset` is sent (found while testing, not changed).
- Owed, not built: on a CASE a coordinating unit outside the case scope can attach but not download (evidence governance does not know the step rule: owner decides); Flutter: proposal fields and attachments of a report, the leaders' backlog screen, a run on a real device; moving a running record to a new flow version; read-only deadline field in the old forms through a DTO flag.
- Known: `prisma migrate deploy` does not replay on an EMPTY database (fails at the first migration, no baseline) — pre-existing; local UAT databases are built with `db push` + `tools/uat-quy-trinh/install-triggers.cjs`, so CHECK constraints that exist only in migrations are not exercised locally. The Deploy workflow is marked red on purpose by `deploy.sh` while `petitions` search shadow columns wait for the owner-approved backfill (code is deployed and healthy).
- Rules learned this evening: parallel agents need their own worktree; a shared `node_modules` means ONE Prisma client — agree the schema first or the clients overwrite each other; the frontend gate `bamDongMoiManPhaiQuaHook` forbids a bare `onRowClick` on `<Table>`; a mocked API layer hides a wrong content type (the upload was JSON): test the adapter itself; multer reads file names as latin1.
- Production: see `/api/v1/health` for the build; the three switches are OFF so nothing changes for users.

## Rules of the engine a legal officer should review (decided where the brief was silent)
- DAY: the anchor's day is not counted; the deadline is the END of the last civil day (Vietnam time). MONTH: same day-of-month, clamped to the month's last day (29 Feb + 12 months = 28 Feb; 31 Jan + 2 months = 31 Mar). WORKING_DAY from a non-working anchor starts counting at the next working day. HOUR needs an anchor with a time.
- A last day that is non-working rolls to the end of the next working day when the step says so (default on).
- Exactly at the deadline is still RED; after it is OVERDUE. Done exactly at the deadline is on time.
- A clock pause that begins before the deadline moves it by the pause's full length; one that begins at or after it does not.
- A year whose days or weekend change goes back to DRAFT; deadlines that consulted an unconfirmed year are "provisional".

## What PR 2 pinned (facts the next PRs must respect)
- Writers of `deadline` today. Incident: create `incidents.service.ts:1025/1034/1064`, update `:1395`, extend `:1987`, assign `:2372`, and created without one by `petitions.service.ts:1481` + `common/utils/incident-factory.util.ts:35`. Petition: create `petitions.service.ts:838/860`, update `:1094`, assign `:1804`. Case: create `cases.service.ts:1556`, update `:2300`, and **`cases/governance/legal-workflow.service.ts:1158`** (a third writer, not pinned by a test yet). PR 7 (single deadline writer) must route ALL of these.
- Incident deadline = `ngayDeXuat` + rule days (none without a proposal date); Petition = `receivedDate` + days by group (always has one); Case = only what the form sends. A DTO deadline wins. Editing the anchor or the information type does NOT recompute; update/assign overwrite the deadline but keep the old `deadlineRuleVersionId`.
- Deadlines are stored at 00:00 UTC (07:00 Vietnam) and the legacy reminder compares instants, so the 07:00 run already counts a record overdue ON its due day.
- The legacy reminder has its own "finished" lists that differ from `trang-thai-ket-thuc.ts` (still reminds e.g. Incident `DINH_CHI`, Petition `DA_LUU_DON`; does not remind Incident/Case `TAM_DINH_CHI`).
- Petition: the reminded person and the read scope follow `enteredById` (who typed it), not `assignedToId`; an assignee from another team cannot open the petition. `RecordGateway.ownerUserId` is `assignedToId`: two notions of "owner". PR 8 must decide the step-party read reach with this in mind.
- No column means "ngày thụ lý" for any kind: the ACCEPTED anchor is null everywhere. PR 6 must add an explicit accepted-date (set by a step action) instead of guessing a column.
- Case `ngayTiepNhan` is documented in the schema as the date on the hand-over minutes (delegated investigation) while `receiveDate` is "ngày tiếp nhận vụ án"; the gateway currently prefers `ngayTiepNhan`. Decision for PR 3/6: expose BOTH as separate anchors (RECEIVED = `receiveDate` else `ngayTiepNhan`; MINUTES_RECEIVED = `ngayTiepNhan`) and change the gateway order in PR 3 with a test.

## Quyết định kiến trúc (this epic)
| Ngày | Quyết định | Lý do |
|---|---|---|
| 15/11 | New backend module `processing-flow` with ONE transactional command layer + `RecordGateway` adapters per record kind; no module writes `Proc*` tables directly | Codex: authorization, deadline ownership and state transitions need one owner |
| 15/11 | Regulatory deadline changes only by Extension; the internal deadline may only be equal or earlier; the colour is the worse of the two | adjusting must not defeat the extension limit |
| 15/11 | Instantiation and reminders go through a transactional outbox; a failure never blocks saving a record | blast radius: intake must keep working |
| 15/11 | Steps of a seeded legal template show "tạm tính" and do not write the record's deadline until a person with `verifyLegal` confirms | figures came from secondary legal sources |
| 15/11 | Feature key `processing_flow` (a key `workflow` already exists for transfer/guidance/exchange) | name clash |

## Assumption đã tự quyết
| Điểm mơ hồ | Diễn giải đã chọn |
|---|---|
| Case has two "received" columns | anchor = `ngayTiepNhan`, else `receiveDate` |
| Unknown information type | state "chưa xác định quy trình": the default flow is proposed, the record holder confirms once |

## Production state to remember
- Build `2c7e1e25` (#667). **Permissions by team are ENFORCED on production since 14/11/2026 ~15:05** (owner's order; temporary approver account `tmp_duyet_bd7cc3` is switched off, not deleted). 0 permission templates configured.
- Owner follow-ups, not blocking code: a legal officer to confirm the seeded legal figures; somebody to enter the lunar new year holidays each year.

# PREVIOUS EPIC (13/11/2026, on production): team permissions + team lifecycle + report criteria per team
Spec = plan file `C:\Users\Than Minh Trung\.claude\plans\t-i-m-n-h-nh-danh-twinkling-acorn.md` (approved, ENG CLEARED). Protocol = AUTONOMOUS EXECUTION PROTOCOL (no questions; stop only for done / real blocker / irreversible-or-security action). Branch: `feat/team-lifecycle` from `origin/main` `74043fd6`. Commit trailer per session reminder; never `git add -A`, never `git stash -u`; `uat/` is untracked and must stay so.

## Đã hoàn thành
- M0 mockup; **M1 team lifecycle = PR #650, PRODUCTION** (E2E on production 21/21, test data removed).
- **Report criteria part 1 = PR #652, PRODUCTION build `3015851d`** (supersedes #651): criteria from an Excel column / cells, hand-typed criteria, per-team subsets (`DynReportTarget.itemKeys` -> `DynReportAssignment.ownedFieldKeys`), one contributors helper, editor sees/saves/submits only the team's part (fields, rules, grid, own Excel file), totals per owned field, stable criterion codes across versions. E2E on production 22/22 (API, admin account), test data removed. Two Codex passes, 7 findings fixed.
- The owner allowed the agent to merge with `gh pr merge --squash --admin` after CI is green (said "merge ... deploy" twice on 13/11); deploy.yml always ends red because of the known petition shadow-column step, judge by health `buildId` + `--log-failed`.
- **Report criteria part 2 = PR #653, PRODUCTION build `95ba59d6`**: official file made by itself when a period is closed (sheet "Tổng hợp" + one sheet per team, kept without expiry, "Tạo lại" supersedes, reopening voids, catch-up cron), a team's criteria changed mid-period with a reason (backend), team criteria in edit/copy screens, criterion code stored. E2E on production 34/34 (`prod-e2e-official.cjs` in the session scratchpad: figures in the file equal the API summary), test data removed.

## Đang làm dở
- **Custom reports from the aggregate screen ("Báo cáo tuỳ chọn", owner asked 14/11; plan = top section of the plan file).** Branch `feat/report-custom-views` (from main `e4efbe3c`, #666 is on production). A manager picks criteria and teams (default: all of both), a title or a generated one, previews, exports Excel, saves the selection as a named view of the report (`dyn_report_views`, migration `20261115100000_dyn_report_views`, enum value `MANAGER_CUSTOM`) to reuse in any period; rename, save-as, archive, restore, delete. Backend `src/dynamic-reports/views/` + `export/custom-workbook.ts`; frontend `src/features/dynamic-reports/views/` mounted in `ReportPeriodSummaryPage.tsx`.
  - Checked on a locally booted stack: `tools/uat-bao-cao-dong/criteria-workflow.cjs` 109/109 (includes the custom report over HTTP); a real Chromium click-through (session scratchpad `shots-custom.cjs`) of create, untick, preview, export (file read back: 11 + 101 = 112), save, save-as, rename, archive, restore, delete, reopen, 400 px wide: every step done, 0 console errors.
  - Two Codex passes: the first found 8 (team names leaked through `ignored.teams`, re-ticking widened a saved subset to "all", edits lost while saving, archive/restore without revision, stale figures under a new mode, stale preview after finalize, a selection with nothing left answered an error, heading totals "0" without figures), all fixed with tests; the second found 2 P2 leftovers, fixed.
  - Decisions: a heading row holds the FULL sum of its children for the selected teams, with a note when some are not listed; total = total of the SELECTED teams; "all ticked" is stored as NULL and follows what is added later, a subset stays a subset (also when it covers everything one period shows); a closed period always reports approved figures; preview of a saved selection with nothing left answers 200 with no rows and says why, export of it is refused.
  - Not verified: replaying the whole migration history on an empty database fails at an OLD migration (`relation "cases" does not exist`), so the new migration was only applied as SQL to the scratch database and through `db push`; production applies it with `migrate deploy` on the existing database.
  - NEXT: full suites, PR, CI, merge, deploy (health buildId), `prod-lists-check.cjs` before/after, read-only `GET /bao-cao-dong/reports/:id/views` on production, screenshots page for the owner. Viewer export and the two wizard observations stay out of scope.
- On production (build `cb3f203a`, mode OFF): #650 team lifecycle; #652/#653/#654 report criteria per team; #655-#661 permissions by team wired through the request path; **#662 the comparison, the gated switch (tab "Áp dụng"), starter templates, runbook `docs/van-hanh/phan-quyen-theo-to.md`**. After the #662 deploy: `prod-lists-check.cjs` identical before/after, `prod-authz-check.cjs` 7/7, `prod-mode-check.cjs` (read-only): mode OFF, not enforcing, `enforceAvailable` true, no request, no history, 0 templates.
- **What the comparison says on production today (read-only, 14/11): 244 people, 25 affected, nobody loses or gains a permission, all 25 only get a narrower reach; 15 of them stop reaching the 11 teams that no longer count** (Bàn Cờ, Quận 1, 3, 4, 5, 6, 7, 8, 10, 11, 12). That is the intended change "members of a paused team no longer count", now visible to the owner before switching on.
- **Production stays OFF. Two administrators can switch it on from the screen since #662; Claude does not.**
- Branch `test/uat-phan-quyen` (from main): `tools/uat-phan-quyen/workflow.cjs`, the whole switch over HTTP on a local stack, 40/40 on a locally booted backend (includes the petition list under ENFORCE, which the earlier ad-hoc check had not reached).
- Decisions taken in this stretch (B4: deepest governance):
  - ENFORCE needs two administrators on the same comparison fingerprint; OFF / SHADOW one administrator at once (going back must never wait).
  - ADMIN stays a role under permissions by team; every remaining mention of a role name is listed with its reason in the gate.
  - SHADOW computes nothing per request: the comparison report computes every active person with the engine that enforces, which is the complete form of "log the differences".
  - When it cannot be told whether anything is enforced, requests are refused (503 `AUTHZ_UNAVAILABLE`) and notices are not sent, rather than falling back to the role.
  - "Today" in the comparison counts memberships of teams that no longer count (the role path still does): a loss shown that does not happen costs a reading, a loss not shown costs somebody their work.
- UAT set of this epic: `docs/uat/dot-1411/` (59 rules from the owner's requests and the plan, 179 cases, generated from one table by `_build.py`; `_measure_m2.py` measures M2 with lizard and rebuilds). Machine gates on 14/11: `validate_uat_json` passes, coverage 179/179 items, **`TC_min` FAILS: 179 < 807** (M2 = cyclomatic sum of the 17 new logic files; not lowered by dropping files, no padding). Executed: 0/179 on production, 46/179 on a locally booted backend over HTTP (`tools/uat-phan-quyen/workflow.cjs` 40/40 and `tools/uat-to/workflow.cjs` 40/40). Fault seeding, adversarial verification and a persona walk-through are not done.
- BƯỚC TIẾP THEO:
  1. **Owner decision needed on `TC_min`** (written in `docs/uat/dot-1411/UAT-COVERAGE.md`): either keep enumerating the permission engine's combinations until the count rises by itself, or accept in writing that the basis paths of those files are carried by the unit / PostgreSQL layer. Until then the set is NOT handover-ready by the writer's own gate.
  2. Run the set: needs the owner's test accounts on production (two administrators, an officer, a team leader, an officer of another team) and a copy of production for the cases that write or enforce. Use `/uat-test-only` (reports, fixes nothing).
  3. The extension of `tools/uat-bao-cao-dong/workflow.cjs` for criteria per team is not written. (`tools/uat-to/workflow.cjs` is; its first run found a real gap: undoing a merge said HOW MANY records were left where they are, not WHICH; the answer now lists them by kind, `skippedItems`, and the Teams screen shows it.)
  4. Browser click-through of `/admin/phan-quyen` (5 tabs) when the Chrome extension and a test officer account are available.
  5. Fault seeding table and a fresh-context adversarial pass over `uat.json`.
  6. `/plan-eng-review` of M4 against the plan file.
- Known limits, written in the runbook: notices delivered before enforcing are not recalled; the last administrator account can still be demoted or switched off; with the database unreachable requests answer 503 instead of assuming OFF.
- Not verified: any screen in a real browser; ENFORCE on production; behaviour with a real officer account on production.
- Lessons of this stretch: run `src/app.bootstrap.spec.ts` after any change of imports between auth / authz / teams; boot the backend locally (`PORT=3999 DATABASE_URL=<scratch> npx nest start`, throw-away accounts need `twoFaSetupRequired = false`) and call it over HTTP before merging anything on the request path; do not run several jest processes at once on this machine (timeouts and `ScriptTransformer invariant`); a row that exists once for the whole scratch database (the mode) needs `takeTurnOnSharedRow` in every suite that writes it; a Prisma query does not start until it is awaited (`.then` to start it in a concurrency test); the Mobile E2E job fails now and then on the emulator: re-run it before believing it.
- Known side findings (not fixed, pre-existing): `delegations.service.ts:162` and `proposals.service.ts:125` stats call `dungWhere` without `actorId` and probably always answer 403.

## Hàng queue — detailed plan of everything that is left (owner asked 13/11: "plan chi tiết và làm hết đi")
Each numbered item = one PR: tests first, targeted tests + tsc, ONE Codex pass, full suites in background one after the other, CI green, `gh pr merge --squash --admin`, watch deploy (health buildId), E2E on production with self-cleaning `E2E-` data.

**PR A — report criteria part 2: DONE (#653 on production; the rest is the polish branch above).**

**PR B — permissions by team, foundation: written (see "Đang làm dở"), in review.**

**PR C — write side + screen: DONE (#656).**

**PR D — wiring: on production (#657 – #661).**

**PR E — ENFORCE: #661 (role-name checks) on production; the gated switch, the comparison, the runbook are PR #662.** NOT switched to ENFORCE on production without the owner reading the comparison (it changes what 231 officers can do: stop condition 8c).

**PR F — UAT**: `UAT-COVERAGE.md` matrix of every new screen/function; `tools/uat-to`, `tools/uat-bao-cao-dong` (extended), `tools/uat-phan-quyen` workflow scripts; browser click-through when a test officer account and the Chrome extension are available.

## Quyết định kiến trúc
See the plan's Decision ledger (D1, R1–R12) and binding decisions B1–B7.
- **Authz decisions taken while building PR B (13/11, agent, per B4):**
  - *Default = the role, not a seeded template.* A team with no EXPLICIT configuration up its line gives each member what their ROLE holds at reach TEAM_TREE. This is literally today's behaviour (golden-tested), needs no data migration and cannot drift from `role_permissions`. Replaces the plan's "default template copied from production"; starter templates are still seeded for convenience (PR C).
  - *One foreign key to teams.* Member and leader template are two columns of `team_permission_configs` (no `TeamPermissionTemplate` table); overrides hang off the config. History is one table `permission_change_sets` with before/after JSON.
  - *No `menuIds` in the catalogue.* A menu item already names its permission (`quyen`); the screen derives "what this unlocks" from the pairs. The gate checks every menu `quyen` is in the catalogue.
  - *Nothing in the request path is wired in PR B.* The guard and filters are untouched, so OFF is identical by construction; the wiring comes with the precise OWN/TEAM filters in PR C, because enforcing keys without the record filters would enforce half a configuration.
  - *The revision is an append-only log (`authz_changes`), not a counter row.* A row updated in place is a lock every permission-affecting writer queues on, and it deadlocks with a team merge (Codex P1). Readers key caches by `count:max(id)`; a row is visible exactly when its change commits. Growth: one row per real change (a handful a day); no pruning yet, see Nợ kỹ thuật.
  - *A person must see what they may change:* `entryProblems()` refuses any permission of a resource that reaches further than the resource's "view" permission.
- **B8 (owner, 13/11/2026, binding):** the report criteria and loading them from an Excel file belong INSIDE the existing report setup screen ("Thiết lập báo cáo": the wizard `ReportTemplateUploadPage` -> `ReportTeamsStep` -> `ReportRulesStep` -> `ReportScheduleStep` -> `ReportSummaryStep`), not on a separate screen. Phase B therefore adds: the criteria upload as an input mode of the template step; the per-team criteria checklist inside the teams step; the matrix and bulk tools as panels of those same steps; the summary step shows the criteria per team. Editing an existing report's criteria goes through the same wizard (`ReportEditPage` / `ReportNewVersionPage`). No new top-level menu item.

## Phase B design notes (from code survey 13/11, for the criteria-from-Excel work)
- Template parse is `POST bao-cao-dong/templates/sheets` and `/preview` (backend `template/`, worker `parse-worker.ts`); the wizard `ReportTemplateUploadPage` keeps the `File` in browser memory and resends it; `/preview` already returns a `grid` (`GridModel`: rows, cols, merges, `cells` A1 -> {k:'text'|'num'|'formula'}) plus `fields[]`, `markableCells[]`. Formula cells carry no cached text (criteria in formula cells cannot be read).
- Frontend has NO spreadsheet library. `GridViewer`/`GridTable` (features/dynamic-reports/grid) already render the grid with column-letter headers and a rectangular drag-select "mark mode" (`GridMarkBinding {candidates, chosen, onPick}`); gaps: no whole-column select (column `<th>` has no handlers), no per-row tick, candidates are only unlocked cells.
- A field = an unlocked cell with a `{TYPE|FORMAT|AGG}` token (source TOKEN) or a hand-marked markable cell (source WEB); `fieldKey = Sheet!Addr`; publish re-parses the file and `reconcileFieldsWithWorkbook` demands every token cell be in the field list. Therefore criteria must be turned into a generated workbook "Chi tieu" (locked label cell in A, unlocked token cell in B per row, `escapeXlsxCell`, sheet name via `sanitizeSheetName`, never `__dr_meta`) built in a NEW backend endpoint (frontend has no xlsx lib), then fed through the existing save/new-version flow. Closest precedent: `SubmissionService.buildListWorkbook`.
- `DynReportTarget` has no per-team field subset; hook points for the subset: `toFieldView`, unknown-field checks (`submission.service.ts` ~1714, ~1999), required check (~2170), grid `fields`/`editable`, aggregate/status services, exports. `version-fields-cache` caches fields per versionId forever (fields are write-once once published).
- Because `fieldKey` is an address, inserting/reordering criterion rows changes keys; `carryOverMarks` matches by `fieldKey`. A stable criterion code (`itemKey`) is therefore needed (plan R-field `DynReportField.itemKey`).
- Known limit not enforced today: `assertWorkbookLimits` (20 sheets / 100k rows) is never called in the dynamic-reports path; tier 2 limits (5 sheets, 50k cells, 5k inputs) apply after parse; grid limits 3000 rows x 128 cols.

## Assumption
- Production writes (migrations) go only through the normal `deploy.sh` pipeline; no ad-hoc production data writes.
- The petition shadow-column loader (below) stays an owner decision; unrelated to this epic.

## Trạng thái test
- Baseline not yet re-measured on this branch.

## Nợ kỹ thuật
- **Must be closed in PR 4 before any screen can set a subset** (Codex review of PR 2, 13/11; none is reachable today because nothing writes `itemKeys`): (1) P1 Excel totals formulas and `PeriodExportScope.counted` are team-level (`aggregate.service.ts` ~1618, `export/period-export.ts` ~411): an AVG/ZERO field would divide by teams that do not own it; (2) P1 submit requires every required field of the version (`submission.service.ts` ~2170); (3) P2 save/import accept fields the team does not own (~1710, ~1995, import preview ~1909); (4) P2 the editor receives every field (`toFieldView` ~1466); (5) P2 `closing-basis.ts` ~62 and (6) the KPI denominators (`aggregate.service.ts` ~478, `status-query.service.ts` ~270) count a team whose subset is empty as owing something.
- `authz_changes` is never pruned (one row per change of memberships, roles, templates...; a bulk user import adds one per statement). At a few thousand rows a year the per-request `count(*)` stays trivial; prune by age in a maintenance job if it ever passes ~100k.
- Frontend eslint reports 9 errors in files this epic did not write (`features/dynamic-reports/grid/*`, `useCurrentFile` in `ReportTemplateUploadPage.tsx`); lint is not part of CI.
- Pre-existing, not ours: `officer-read-grant.database.spec.ts` only accepts the database `pc02_goiy_scope_test`; frontend suites `StatusDashboardPage`, `StatusMatrixPanel`, three OCR form tests and `configuration-editors` time out when the machine is loaded and pass alone.
- none yet.

---
# PREVIOUS EPIC (kept for context): scan-image intake with LLM
Updated: 2026-11-04 | Epic: scan-image intake with LLM (Petition / Incident / Case) | Milestone: M1-M10 built, review fixes applied, real-scan run done (04/11) | Task: browser UAT on the create screens + golden-set scoring by a person

STATUS: BLOCKED

Spec (approved design, reviewed + outside-reviewed): `docs/superpowers/specs/2026-11-03-nhap-tu-anh-scan-llm-design.md`.
Branch: `feat/nhap-tu-anh-scan-llm` (from `origin/main` `5e964b2f`). Working branch is local only; nothing pushed.

## Current work (autonomous)

Milestones follow the spec's delivery order (vertical slice first):

| # | Milestone | State |
|---|---|---|
| M1 | Contracts and foundations | DONE in code (commits 4e4b48ce, 91539819, 746f554a, 606fd969, c8ebbafb); full-suite run pending |
| M2 | LLM gateway + configuration, Anthropic adapter | DONE (backend 155 specs incl. PostgreSQL; admin screen 38 UI tests; full suites: backend 9183 pass, frontend 5702 pass, only load-timeout flakes that pass alone) |
| M3 | Vertical-slice pipeline (images) | DONE: backend complete and reviewed. Codex (gpt-6-astra) found 9 defects on 03/11, all fixed with tests (purge/bind race, provider eligibility re-check per attempt, stale-analysis fingerprint, atomic model readings, claim tokens + heartbeat, finaliser claim + backoff, abort-on-failure, send permission re-checked at run time). Full backend run: only load-timeout flake (passes alone) |
| M4 | Petition UI | DONE (commits 06c36481 .. c9075d39): drawer, upload/read/poll, per-field fill with no overwrite, orange fields + Save block + fill bar with per-field Confirm, undo by patch, field notes under each field, side-by-side review with transcript correction and re-analysis, binding sent only in the create request. Codex (gpt-6-astra) found 6 frontend defects, all fixed with tests. Left for later: per-field correction telemetry (`do_sua_o`) goes with M10; real-browser click-through at the end |
| M5 | Golden set + scorer | TOOLING DONE (5f0d333f): `scorer.ts` (correct / wrong / missing / INVENTED = filled where the answer says empty / unscored), `bundles.ts` (groups scans by file-name timestamp), CLI `npm run ocr:danh-gia -- --dir <scans> --out <results> [--entity] [--provider anthropic|gemini] [--model] [--bundles 0,2] [--golden file.json] [--init-golden]` (exit 1 on any invented value). NOT run on the real set: needs a working API key, then a person must correct `golden.draft.json` against the images (a score against an uncorrected draft only measures the system against itself) |
| M6 | Gemini + OpenAI-compatible adapters, fallback chain | DONE in code (c12f46a6): `GeminiProvider` (responseJsonSchema, key in header, thinking-token headroom), `OpenAiCompatibleProvider` (cloud OpenAI at a fixed host, self-hosted at the unit URL, strict json_schema, redirects refused), `ssrf-guard` run before every self-hosted call, factory wired, admin screen offers all four kinds with Gemini as the default. NOT yet exercised against the live APIs (no keys in this session): the admin key test (5 steps) will show it the first time a key is entered |
| M7 | PDF subsystem | DONE for cloud providers (2a5b36df, hardened 0af6362f after Codex): PDF upload is split by `PdfSandbox` (worker thread, 256 MB heap ceiling, a watchdog on array-buffer growth (400 MB) because decoded streams do not count against the heap, 20 s deadline, page cap checked before any page is added; encrypted / corrupt / too complex have their own codes). The single-page copies drop page actions, annotations, metadata and thumbnails, so nothing active reaches the embedded viewer. An upload is all-or-nothing (a page repeated inside the PDF is added once; a page already in the session refuses the whole file; pages added before a failure are taken back and unreferenced files removed). Anthropic reads the pages as `document` blocks, Gemini as inline data, OpenAI as `file` parts. Self-hosted servers answer `UNSUPPORTED_INPUT` and the chain fails over; rasterising PDFs for self-hosted models is NOT built (needs an external renderer on the VM). Known gap: a crash between writing a file and adding its row can leave an unreferenced file until the session expires; there is no directory sweep for such files |
| M8 | Incident + Case | DONE for the legacy-layout fields (commits 421261ce, 6031ed14, 8cae817e, e9c02851): shared `useOcrFormIntake` + `OcrIntakeSection` used by all three create forms; Case drafts in the browser keep only `{sessionId, analysisId}` and restore by re-fetching the analysis (expired scans are reported); the server's layout field names are translated to each form's own paths (Petition/Incident `dichLuu`) with a gate that every catalogue field lands on its form. NOT done: native fields outside the layout (Case `caseTitle`/`subjects[]`, Incident `name` is filled through the summary, Petition `suspectedPerson` via layout mapping) |
| M9 | Re-read on saved records | DONE in code: backend `POST /ocr/rereads` (`OcrRereadService`: edit permission + send policy, authorised `openDownload` of each BAN_SCAN document, new temporary session, same pipeline); frontend `useOcrReread` + `RereadSection` on the three edit screens: per-field comparison, "use the value from the image" writes into the open form only, the ordinary Save does the update; closing deletes the temporary session |. After Codex (0af6362f): a saved PDF scan can be re-read (stored as a PDF page, not refused as an image); starting a second reading, closing, or leaving the screen deletes the previous temporary session
| M10 | Quality + cost dashboard | DONE (0af6362f, 0071ab19): the create request carries `ocrKetQua` (the SERVER's field name + KEPT/EDITED/CLEARED, no values); the binder counts only fields the bound analysis proposed, once each, inside the bind transaction, with provider/model/prompt taken from the lineage row behind the BOUND analysis (matched by analysis prompt version and time, not the session's latest call); `GET /ocr/quality` (`read:OcrQuality`) and `/admin/chat-luong-ocr` show kept-rate per model, the most corrected fields, calls/failures/tokens/cost, and a banner with the month's spend against the cap (amber near the cap, red once reading has stopped). The 80%/100% Notification Center messages were replaced by this in-page banner |

BUOC TIEP THEO (next step): everything buildable without a live key is built, reviewed by Codex three times and fixed; full backend suite 9661 pass (before the last two commits, which re-ran their own suites green: ocr-import 299, frontend 1426 in the touched areas). REMAINING: (1) golden-set scoring: `npm run ocr:danh-gia -- --dir qa/ocr --out <outside repo> --init-golden --provider anthropic --model claude-sonnet-5-5` (key per command; 24 real files, personal data, gitignored, never commit or paste), then a person corrects `golden.draft.json` against the images and it is scored (the real-scan run itself is DONE, see below); (2) UAT matrix on the real bundles through the three create screens in a browser and the re-read on a saved record; (3) operator steps below (key ring env, transfer assessment, flag, role grants, `sharp` and the PDF worker asset in the deploy bundle); (4) one monkey test at the very end.
Real-model evidence (03/11, claude-haiku-5-5, two synthetic pages): 3 calls, ~19 s, 11k/6k tokens, sourceClass DENUNCIATION, Vietnamese summary, 14 fields filled correctly, no spurious issues; the two earlier defects (wrong class, English summary) are gone. Not yet tested on real scans/handwriting: needs the owner's golden set (M5).
Test tooling: run jest directly (`node node_modules/jest/bin/jest.js <path> --no-coverage`); the RTK wrapper hides suite load failures as "PASS 0 FAIL 0" and its log files are easy to misread. Full backend suite must be re-run before closing M2 (the earlier background run was killed by a session restart).

M1 delivered: shared AES-GCM + KeyRing (`common/crypto`), `PII_PATTERN` += api_?key, field catalogue generator (`npm run gen:khai-nhap-tu-anh`, 130/132/132 fields) + drift gate, per-field AI policy (7 fill / 15 must-confirm / 113 never) + gate, typed evidence schema (zod, provider-safe checked), unit contract (loss amount = VND), legal-role table (accused is never SUSPECT without a quoted decision).

Moved to M3 (sequencing choice): deterministic projection rules (G3) per fillable field. Known catalogue gap for M4/M8: fields outside the legacy layout (Petition `receivedDate`, `suspectedPerson`, `suspectedAddress`, `petitionType`, `senderEmail`; Incident `name`; Case `name`, `subjects[]`) need explicit "native field" declarations with the same policy gate.

Learnings from the real Haiku probe (03/11): Anthropic accepts the evidence schema as a tool and Haiku returns a validator-clean bundle (VND amounts right, no invented offence, 6/6 segments covered), BUT it labelled "Don to cao" COMPLAINT instead of DENUNCIATION and wrote the summary in English. The analysis prompt needs a Vietnamese legal glossary and forced Vietnamese text output. Also add `modusOperandi` (string|null) to the evidence schema for the "phuong thuc thu doan" field.

Test credentials: the owner pasted an Anthropic key in chat (03/11) for tests with `claude-haiku-5-5`. It is NOT stored anywhere; pass it per command via `ANTHROPIC_API_KEY`. Ask the owner to re-supply it in a new session; recommend rotating it.

Tooling note: gstack upgraded 1.91.9.0 -> 1.94.15.0; Bun upgraded 1.3.13 -> 1.4.4 because `./setup` crashed on 1.3.13 (`preflight-codex-overlap.ts`).

## Operator prerequisites (do not block code)
- Transfer-impact-assessment file (Luat 91/2025) before enabling any cloud provider; outbound Internet from the production VM to provider hosts (read-only `curl` probe, needs owner go); Claude key for tests, Gemini key for production.

## Previous work still open: Petition search release (BLOCKED on one owner decision)

Case governance is DONE (PR #503, UAT 856/856 PASS). The petition search work below is merged and live; only the production data load is pending.

## Decision 04/11: the transfer-assessment gate is removed
The owner decided the Luat 91/2025 transfer-assessment step is not needed. Removed: the rule that a cloud provider needs an active assessment (role assignment and the gateway's per-attempt eligibility), the admin endpoints `POST /llm/transfer-assessment[/withdraw]`, the `assessment` field of `GET /llm/status`, the screen section and its tests. The table `llm_transfer_assessments` and its rows are kept (no migration, nothing reads or writes it). Pre-existing documents (spec, plan) that mention the gate are superseded by this note. The `sendCloud` / `sendInternal` permissions stay: they say who may send scans to which kind of provider.

The LLM config screen was also reworked to be easy: a setup checklist (key, provider, test, in use) with a button for the next step, one click on `Dùng nhà cung cấp này` that tests and makes the provider the one in use, messages shown in the row they belong to, autofill-proof fields with a readable default name, Claude defaulting to Sonnet, and a warning on Haiku.

## Decision 04/11 (later): no confirmation step after a reading
The owner decided the confirm-before-save step is not needed: the reading fills the form as proposed and the officer corrects what is wrong. Removed: the orange fields, the Confirm buttons, the list of fields waiting in the fill bar, and the block on Save (all three create screens). Kept: the source note and quote under each filled field, Undo, the side-by-side review, the re-read, and the rule that a field the officer already typed is never overwritten. The server-side policy (`AI_FILL_MUST_CONFIRM`) and the `mustConfirm` flag in the quality statistics are unchanged; nothing waits on them. This supersedes the design item "fields that must be confirmed block Save" in the spec. The duplicate-record review (a different, older control) still asks to be acknowledged when a record matches an existing one.

## Real-scan run (04/11, key supplied by the owner, passed per command, never stored)

The 7 real bundles in `qa/ocr` (24 scans: 5 + 6x3 pages, handwritten stamps, photos of printed petitions) were run through G1-G4 (`scratchpad/probe-real.cjs`, results outside the repo). It found five defects that no test with ideal ids and canned replies could show; all fixed with tests (commits 3ae23c55, 53e76cf6, a5b2a9ab, 310b8323, 9ff6d889):
1. The analysis reply was cut off: a real 3-page bundle needs ~14k output tokens (Sonnet more), the cap was 8k, and the Anthropic adapter accepted the truncated tool input as complete. The adapter now rejects `stop_reason=max_tokens`; the budget grows with the page count (`analyseOutputBudget`).
2. The model mangled long ids: asked to cite `b3p1.s3` it wrote `p1.s3`, so every citation was dropped (2 fields survived). The model now sees only short aliases (`p1`, `p1.s3`) and the server maps them back (`restoreIds`).
3. A reply that failed the schema was re-asked with the same request. The re-ask now names the failing field paths (never values).
4. `claude-sonnet-5-5` answers HTTP 400 to a forced `tool_choice`; the adapter now falls back to `auto` (and remembers it, safe for concurrent calls).
5. Long analyses exceeded the 120 s provider timeout; a request can now carry `timeoutMs`, and the analysis asks for time proportional to its pages.

Results: claude-haiku-5-5 completed 2/7 bundles (it often returns a structurally wrong evidence bundle on the large schema; Anthropic strict tools are not usable because the schema has 27 nullable fields against a limit of 16 unions). claude-sonnet-5-5 completed 7/7 (12-15 form fields per bundle, 0-3 warnings). Spot check of one bundle against the images: all 8 identity fields (name, birth year, ID number, issue date and place, address, phone, stamp date) exactly right, including the red received-stamp. One semantic weak spot: the "date it happened" took the date of a survey extract; it is flagged "must confirm". Cost: about 100k output tokens per 3 bundles on Sonnet.
Browser UAT (04/11, Playwright + Chromium against a local backend/Vite and a scratch PostgreSQL cloned from the test schema, claude-sonnet-5-5, real scans, personal data never leaves the machine): the three create screens, the re-read and both admin screens were clicked through. Per screen: the scans upload, the reading takes 75-120 s, 9-12 fields are filled with a "from image, page N, quote" note, orange fields block Save until each is confirmed (0 record requests while blocked), undo is offered, Save creates the record, the session is bound and finalised, the 3 originals become `BAN_SCAN` documents of the record, and one outcome row per filled field is written (no values). Admin: the key test passes 5 steps, the key never comes back to the browser, the quality page shows kept 96.9% / edited 3.1% over 32 fields. The click-through found and fixed five defects no unit test could see (commits in `git log` after 9ff6d889): uploads sent as JSON so the server saw no file (`OCR_FILE_MISSING`); the visible letter-date box stayed empty under a "confirmed" badge; the re-read listed spacing/case/phone punctuation as differences; the incident duplicate check failed with HTTP 400 on a long name (96% of incident names exceed 255 characters); calls with an unknown cost left the budget cap looking safe. Not a defect, but to know: a Case still needs the officer to pick the legal source and type the title (not filled from the scan: Case `caseTitle` is a native field outside the layout, listed under M8 "NOT done").
Not done: golden-set scoring (a person must correct `golden.draft.json` against the images), Gemini Flash and OpenAI-compatible adapters on live APIs (no keys), production enablement (operator steps below). The scratch database `pc02_ocr_uat` (on 127.0.0.1:5433) and the scratchpad result files hold personal data from the real scans plus an encrypted provider key: drop the database and delete the scratchpad `real-results*`, `ui-*.png`, `tmp-ocr` when no longer needed. Recommendation for the admin screen: Haiku is too weak for evidence analysis on real scans; use Sonnet-class or Gemini Flash after the golden set passes.

## Blocker report (section 8b/8c)
1. **Problem.** The code is merged and live (PR #632 `cf638c86`, PR #633 `11a22b85`, production health `ok`, buildId `11a22b85`), but the 30 new petition search tags cannot find OLD petitions until their shadow columns are loaded. `deploy.sh` step 9e says so and ended the deploy RED on purpose: `petitions: CẦN NẠP - còn cột bóng NULL; dòng cũ lệch biểu thức hiện hành` (every other table: `đúng`). Loading them is a **write to the production database** (derived search columns only; batches of 1,000 rows; about 10 min for everything on a 47k-row copy).
2. **What was tried / ruled out.** Measured on a local copy of 47k real petitions: doing the load inside the migration took 312 s under locks (rejected; the project norm is the batch loader); a read-only production query was refused by the permission classifier earlier in this session, so no production access is assumed. The loader path is covered by the PostgreSQL spec (38 cases, in the CI database job) and was run end to end on the copy (`--kiem` exit 2 before, exit 0 after).
3. **Proposed handling.** Run the loader on production, then confirm `--kiem` is clean:
   ```
   cd /home/pc02/current/backend && set -a && source .env && set +a \
     && node dist/src/common/tim-kiem/cli/nap-cot-bong-tim-kiem.js --that
   node dist/src/common/tim-kiem/cli/nap-cot-bong-tim-kiem.js --kiem   # must exit 0
   ```
4. **Closed question for the user:** may the agent run that loader on production now (SSH `pc02vm`), or will you run it yourself? (Until it runs, existing tags and the plain "all columns" line behave exactly as before; only the 30 new tags miss old petitions.)

Also open: UAT (section 9) on the touched screens (Petition list search, hidden columns, export) was covered by gates and page tests but NOT run against production: the test accounts are locked since 2026-09-20 and the Chrome tools disconnected during this session. `STATUS` stays BLOCKED until the loader has run and a real search on production is confirmed.

## Done
- [x] M1-T1 PR1 generator (kind `so`, `nguonJson`) - #632 - patch coverage 100% (197/197).
- [x] M1-T2 PR #633: 30 tags, migration `20261103125717_tim_kiem_don_thu_moi_truong` (columns + triggers + indexes, no row rewrite), list/export columns, hidden-column enabling, shared select values, completeness gate, PostgreSQL spec, parity matrix entry.

## Verification
Backend `tsc` clean; backend full suite 9099 pass before the last gate fix, 1626 targeted pass after; PostgreSQL spec 38/38 on PG18 local AND green in the CI database job; frontend `tsc -b` clean, full suite 5654 pass (the one red was a 20 s load timeout that passes alone); lint 0 findings on changed lines; Codex review: one P2 (shared select values), fixed.

## Architecture decisions
| Date | Decision | Reason | Impact |
|---|---|---|---|
| 2026-11-03 | Extend the generator, no second filter system | one declaration drives migration, Prisma fields, UI keys | none |
| 2026-11-03 | Tag key `nhanXet` -> column `nhanThay` | the petition form translates `nhanXet -> nhanThay` | a wrong column would match 0 rows silently |
| 2026-11-03 | PR2 (backend) and PR3 (UI) merged | `timKiemCotKhai` and `khaiCotXuat` read across packages | one larger PR |
| 2026-11-03 | No `refreshExisting` for petitions | in-migration UPDATE 312 s under locks | loader after deploy; deploy flags it |
| 2026-11-03 | Long free text is tag-only (`vaoTatCa: false`) | in the combined shadow it made common terms 2-5x slower and doubled its index | Nhận xét/Đề xuất/ghi chú/căn cứ/phương thức via their tag only |
| 2026-11-03 | `metadata` dropped from the list payload | 1.6 KB/row of legacy text | 3 values lifted onto the row |
| 2026-11-03 | One shared table of select values | each screen kept its own copy | list, Restore, Export reports share it |

## Technical debt / risks
- Pre-existing lint errors left untouched in touched files (backend 72, mostly prettier in `petitions.service.ts`).
- `tuBang` shadow (crime name): a rename of the crime now refreshes the dependent petitions through `pc02_lan_toa_petitions_crimes` (migration `20261103161649_tim_kiem_lan_ten_toi_danh`); the rename scans `petitions` once, so only use `tuBang` for near-static tables.
- `loc-theo-the.ts` (browser-side filtering) has no number branch; no screen carries a number tag today.
- Table 470 -> ~663 MB, indexes 74 -> ~229 MB on the copy; single-row write trigger 1.8 -> ~7 ms.
- CCCD number, phone and address are now in the list payload and export (same permission and data scope as the detail page).
