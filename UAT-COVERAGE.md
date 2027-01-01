# UAT coverage — ward assignment requests ("Hồ sơ phân công Công an cấp phường/xã")

Oracle: the owner's decisions of 16/11/2026 (statuses Trình duyệt → Đã duyệt / Trả về, resubmission counted, PC02 enters block 3 with
defaults: due = received + 2 months, the real completion day, a slip printed on return and on approval, structured subjects,
approval = investigator + PC02 follower and unit) and the plan's decisions (A2, A3, A5, A8, A11, A14, A15, R1, R3–R6, C2, C4, C7).
The calendar arithmetic is the script's own; nothing expected is read back from the product.

Evidence: `tools/uat-phan-cong/workflow.cjs`, run 17/11/2026 00:12 over HTTP against a local stack built from
`feat/ward-assignments-integration` (`df13bb2d` + the two checks added after it), on a fresh database `pc02_uat_phan_cong`
(`prisma db push` + `tools/uat-quy-trinh/install-triggers.cjs` + the deploy seeds + the data parts of the ward migrations), in
**ENFORCE** mode switched on by two administrators, with the starter templates "Phường/xã: trình phân công" on two ward units and
"PC02: thẩm định phân công" on a PC02 unit (as the owner would apply them). Checks: **103 PASS, 0 FAIL, 0 NOT RUN**.

| Requirement | What it says | Checks | Layer | Status | Note |
|---|---|---|---|---|---|
| FLAG | switch OFF: the routes do not answer; ON: they do | PC-002..003 | HTTP | PASS | — |
| AUTHZ | the two starter templates hold what the plan says; applied with a reason (sensitive); ENFORCE on and back OFF | PC-004..008, last | HTTP | PASS | — |
| INV | ward directory of investigators: add, another ward cannot add; stop ⇄ use again | PC-010..011, last block | HTTP | PASS | — |
| DRAFT / CRUD | a draft saves incomplete; submitting names the missing fields; a never-submitted draft is deleted; a submitted one is not | PC-013..016, C7 block | HTTP | PASS | — |
| A5 | another ward unit sees nothing: request (404), list, directory, slip, files, matches, statistics | 8 checks | HTTP | PASS | — |
| SUBMIT / A15 | code `năm-số`; withdrawal does not count; resubmission after withdrawal keeps the count and the code | PC-019..024 | HTTP | PASS | — |
| A14 | a stale form: 409 on submit and on approve | 2 checks | HTTP | PASS | two people at the same instant: covered by the PostgreSQL specs, not here |
| A2 / A3 | a ward officer neither reviews nor writes block 3 nor extends (403); a person in both the ward and PC02 cannot decide, and the screen offers no button | 6 checks | HTTP | PASS | — |
| RETURN / COUNT | three returns with catalogue reason and 3 numbered requirements; the ward sees them in order, corrects, resubmits: count 2, 3, 4 | 17 checks | HTTP | PASS | — |
| Q1 | every round keeps a snapshot of what was submitted | PC-044..045 | HTTP | PASS | the "what changed" view is a web feature: vitest only |
| APPROVE / A11 | approval with another investigator; follower = reviewer, unit = their PC02 unit; received today, due + 2 months; a new received day moves the due | 5 checks | HTTP | PASS | month-end clamp (31/12 → 28/02) in the rules spec, not here |
| SLIP / A8 | slips of a return and of an approval; issued once (same number twice); a number by hand `nnnnA/PYC-PC02-Đ1`; reuse refused; the download is the Word file, the same bytes for the ward | 6 checks | HTTP | PASS | the content of the slip field by field: PostgreSQL spec `ward-docs.database.spec.ts` (PizZip), not here |
| FILES / C2 | PC02 uploads two result files (Vietnamese names kept), the ward lists and downloads them, cannot upload; PC02 removes one | 4 checks | HTTP | PASS | — |
| R6 | extension needs a reason and a later day; history kept; an extended deadline is not pulled back by a new received day | 4 checks | HTTP | PASS | — |
| C7 / R3 | completion needs a result, not in the future; on time; a completed request is frozen until reopened with a reason; cancel approval refused with a result or a file, allowed without; take a return back while the ward has not touched it, refused after | 12 checks | HTTP | PASS | — |
| ARCHIVE | PC02 archives (out of the list, in the archive list, not editable) ⇄ restores | 3 checks | HTTP | PASS | — |
| R5 | a re-assignment needs the previous approved request of the unit and a reason | 3 checks | HTTP | PASS | — |
| R4 | same ID number in two requests of the unit: "certain"; PC02 sees it; "not the same person" hides it | 3 checks | HTTP | PASS | petitions and cases as sources: PostgreSQL spec only |
| NOTIFY / A12 | the ward unit is told of each return and the approval; PC02 of the submission and the resubmission; another ward of nothing | 3 checks | HTTP | PASS | the 07:00 deadline reminders: PostgreSQL spec with a fake clock, not here |
| DELETE | delete with data: administrators only, impact counts, the code typed again | 5 checks | HTTP | PASS | — |
| STATS | the statistics total of a unit = the rows its link opens | 1 check | HTTP | PASS | per-month and per-crime tables: PostgreSQL spec only |

## Browser pass (Chromium via Playwright, 1366x900), 17/11/2026 00:40 — `tools/uat-phan-cong/browser.cjs`, 14/14 PASS

ENFORCE with the two starter templates; a ward officer and a PC02 reviewer. Checks: the menu entry sits under Đơn thư and above
Uỷ thác điều tra; PC02 sees the submitted request in the list, opens it, sees "Trả về" and "Duyệt", the return reasons list the
catalogue, a return clicked on the screen leaves the request RETURNED; the statistics page renders; the ward officer reads PC02's
reason, has no review buttons, opens "Trình mới". **No page error, console error, 403 or 5xx** during the pass.

The first runs found two real defects the HTTP UAT could not see, both fixed with tests before this pass:
- the review block filled "Cán bộ theo dõi" and "Tổ theo dõi" from `/admin/users` and `/teams/options`: a PC02 reviewer holding only
  the review template got 403 and blank pickers → module route `GET /ward-assignments/follow-up-choices` (review permission); the
  request carries its follower's name and unit, so the ward unit no longer sees blanks either;
- the menu counts (`/dashboard/badge-counts`, `read:Case`) were asked every two minutes by accounts that cannot read cases → asked
  only once the loaded profile holds `read:Case`.
Screenshots: `docs/test-evidence/ward-assignments/01..06-*.png` (local, git-ignored).

## Monkey run (once, at the end), 17/11/2026 00:45 — profile `tools/monkey-test/profiles/ho-so-phan-cong.json`
List, new request, an approved request (view and edit), statistics. Seed 101 Chromium 1600×1000: 5 screens · 125 actions · **0
suspicious · 0 NOT CHECKED**. Seed 102 Chromium + WebKit 390×844: 10 screens · 250 actions · **0 suspicious · 0 NOT CHECKED**.

**Not covered (stated, not counted):** a full click-through of every button (approve, block 3, slips, files) in the browser — those
are covered over HTTP above and by vitest; the 07:00 reminder run on the real scheduler; incidents as a matching
source (not built: free-text suspects).

---

# UAT coverage — processing flow and deadlines per information type ("Quy trình & hạn xử lý")

Oracle: the top part of the plan `t-i-m-n-h-nh-danh-twinkling-acorn.md` (the owner's rules, sections 1–4, decisions C1–C16, R3–R11) and the engine rules listed in `PROGRESS.md`. Expected values are computed by the script, never read back from the product.

Evidence: `tools/uat-quy-trinh/workflow.cjs`, run on 2026-11-15 over HTTP against a local stack built from `origin/feat/processing-flow-assign-delegate-attach` at `c52d6e3b` (plus the UAT script), on a freshly created database `pc02_uat_quy_trinh` (`prisma db push` + `tools/uat-quy-trinh/install-triggers.cjs` + the seeds; `prisma migrate deploy` does not replay on an empty database). Checks: **203 PASS, 1 FAIL, 0 NOT RUN** of 204. One run; the script refuses a database that already holds processing flows.

**HTTP coverage: 55 of 56 requirements = 98.2%** (PASS only; FAIL 1, NOT RUN 0 and GAP 0 count as not covered). The seven screens are outside this percentage: see the browser pass below. A PASS covers what its row says; what a row's note lists as "no check" is NOT covered.

| Requirement | What it says | Checks | Layer | Status | Note |
|---|---|---|---|---|---|
| O1 | Thời hạn bước theo giờ / ngày / ngày làm việc (qua 30/4, 1/5, cuối tuần) / tháng; hạn do script tự tính | QT-027..030 | HTTP | PASS | — |
| O2 | Bước giao cho đơn vị; không chỉ định thì trưởng đơn vị chịu trách nhiệm (Việc của tôi) | QT-048 | HTTP | PASS | — |
| O2b | Chỉ định cán bộ của bước: tổ trưởng chỉ định, thành viên tự nhận / trả lại, người ngoài đơn vị bị từ chối, danh sách ứng viên | QT-079..084 | HTTP | PASS | — |
| O3 | Mức màu theo số ngày còn lại; đúng hạn = ĐỎ, sau hạn = QUÁ HẠN; ranh giới nửa đêm VN | QT-036..044 | HTTP | PASS | — |
| O3b / C12 | Nhắc việc: chỉ mức hiện tại, một lần mỗi mức, không dồn, quá hạn mỗi ngày VN, nhắc lại sau đổi hạn | QT-186..191 | in-process tick on the real database + SQL read of proc_reminders + HTTP /notifications | PASS | the tick is driven by tools/uat-quy-trinh/reminder-tick.ts, not by the server's scheduler; bands exercised: YELLOW, RED, OVERDUE (a GREEN reminder was not exercised); the 'may not read' check only shows that people outside the step got nothing; the escalation ladder (R4) and the off-hours deferral: no check |
| O4 | Đơn vị được giao bước đang mở: xem hồ sơ, báo cáo bước mình, KHÔNG sửa hồ sơ; hết khi bước xong; tổ ngoài 403/404 | QT-061..066, QT-124 | HTTP | PASS | mode OFF |
| O4-ENFORCE | Cùng các ca quyền ở chế độ ENFORCE như production (bật bằng hai quản trị, trả về OFF) | QT-158..161, QT-164..165 | HTTP | PASS | trigger sections installed on the db-push database |
| CFG-CREATE | Tạo quy trình, có bản nháp; quy trình mặc định | QT-006..007, QT-021 | HTTP | PASS | — |
| CFG-STEPS | Bước: 4 đơn vị tính, 4 vai trò, ngưỡng, căn cứ pháp lý, mốc | QT-013, QT-015 | HTTP | PASS | — |
| CFG-PUBLISH | Kiểm khi xuất bản: đúng một xử lý chính, ngưỡng giảm dần, giờ cần mốc có giờ, tối đa một hạn chung | QT-008..012, QT-014 | HTTP | PASS | — |
| D09 | Bản đã xuất bản bất biến; sửa = bản nháp mới | QT-016..017 | HTTP | PASS | moving a running record to a new version: no check |
| CFG-BIND | Gắn với Loại thông tin | QT-019 | HTTP | PASS | binding by deadline group and binding conflicts: no check |
| CFG-ARCHIVE | Lưu trữ ⇄ khôi phục | QT-020 | HTTP | PASS | — |
| CFG-DELETE | Xoá bị chặn khi đang được dùng | QT-128 | HTTP | PASS | — |
| TAO-SUA-XOA | Tạo thì phải sửa và xoá (bản nháp xoá được; quy trình chưa dùng xoá cứng khi gõ đúng tên) | QT-018, QT-154 | HTTP | PASS | — |
| CFG-COPY | Sao chép từ quy trình khác | QT-153 | HTTP | PASS | — |
| CFG-TEMPLATES | Bộ mẫu theo luật có sẵn; bước của mẫu ở trạng thái chưa đối chiếu | QT-151..152 | HTTP | PASS | — |
| C1 | Vụ án HẠN CHẾ không lộ qua bước (bước, kết quả, hồ sơ, màn Theo dõi) | QT-141..142 | HTTP | PASS | the case is marked RESTRICTED by SQL (set-up) |
| C2 | Ma trận quyền: thiếu quyền của hành động → 403; có quyền → không bị từ chối vì quyền | QT-070..078 | HTTP | PASS | refused without the permission: reopen, skip, adjustDue, extend, approve, assign, nudge; allowed with it: report, complete; opine without the permission: no check |
| C3 | Mẫu Lãnh đạo: xem toàn bộ, không cấp quyền sửa; người hai tổ | QT-156..157, QT-162..163 | HTTP | PASS | ENFORCE |
| C4 | Đính kèm vào báo cáo của bước: đơn vị phối hợp đính kèm, thấy, tải đúng byte, gỡ; đơn vị khác và hồ sơ khác bị từ chối; hết sau khi bước xong; POST /documents vẫn từ chối; tên tệp tiếng Việt giữ nguyên; DELETE /documents/:id bị từ chối 409 | QT-090..097, QT-125 | HTTP | PASS | — |
| C5 | Một đầu mối ghi hạn: form cũ gửi hạn khác → 409 DEADLINE_MANAGED_BY_FLOW; cùng ngày thì nhận | QT-034..035 | HTTP | PASS | Đơn thư only; the assign and /extend paths of Vụ việc: no check |
| C6 | Hạn quy định chỉ đổi bằng Gia hạn trong giới hạn; hạn nội bộ chỉ bằng hoặc sớm hơn; record.deadline = hạn quy định của bước hạn chung | QT-032..033, QT-056..060 | HTTP | PASS | — |
| C7 | Duyệt không tự kết thúc hồ sơ | QT-122 | HTTP | PASS | — |
| C8 | Máy trạng thái: hoàn thành, mở lại, bỏ qua ⇄ bỏ bỏ qua, bước chờ bước trước | QT-031, QT-108, QT-111..113, QT-123 | HTTP | PASS | the 'upstream reopened' flag: no check |
| C8-IDEM | Thử lại cùng khoá idempotency không ghi hai lần | QT-109 | HTTP | PASS | — |
| C8-REV | expectedRevision cũ → 409 REVISION_CONFLICT | QT-110 | HTTP | PASS | — |
| C8-APPROVE | Bước cần duyệt chỉ xong khi lãnh đạo đồng ý; sửa chỉ khi OPEN; rút lại trước khi duyệt; ý kiến duyệt ghi mã + phiên bản báo cáo | QT-114..118, QT-120..121 | HTTP | PASS | — |
| C8-REWORK | Yêu cầu bổ sung mở lại bước | QT-119 | HTTP | PASS | the reminder to the handling unit: no check |
| C9 | Ghim căn cứ chọn quy trình (khớp theo LOẠI) | QT-026 | HTTP | PASS | — |
| C10 | Loại không nhận diện được → đề xuất: không màu, không đếm trong bốn mức, đếm riêng (summary.unconfirmed), danh sách theo RECORD_DEADLINE; xác nhận một lần bấm | QT-130..136 | HTTP | PASS | — |
| C11 | Lịch làm việc theo năm: nhập ngày nghỉ, xác nhận, hạn ngày làm việc dùng lịch đó | QT-004..005 | HTTP | PASS | make-up days and the provisional label: no check |
| C11b | Bước hạn chung chưa đối chiếu: không ghi hạn chung; đối chiếu rồi mới ghi | QT-022..023 | HTTP | PASS | — |
| C13 | Lời nhắc dẫn tới form của hồ sơ, tab Phân công xử lý (Đơn thư, Vụ việc, Vụ án) | QT-192..194 | in-process tick + HTTP /notifications | PASS | the nudge notification's link and opening the step from a closed app (push): no check |
| C14 | Quy trình tự nạp sau khi lưu hồ sơ; chuyển Đơn thư → Vụ việc mở quy trình đích, việc của nguồn rời màn Theo dõi | QT-024..025, QT-129, QT-143 | HTTP | PASS | Vụ việc → Vụ án (prosecute): no check |
| C15 | Số thẻ = số dòng ở cùng đồng hồ; đếm bước × đơn vị xử lý chính; dòng tổng không đếm trùng | QT-045..047, QT-049, QT-168 | HTTP | PASS | — |
| C16 | Bật → ghi → tắt (route 404 kể cả Đôn đốc, tick không ghi, danh sách như trước, quyền theo bước hết) → bật (dữ liệu còn) | QT-002..003, QT-197, QT-199..204 | HTTP + in-process tick | PASS | — |
| C16-LEGACY | Bộ nhắc hạn cũ bỏ qua hồ sơ do quy trình giữ hạn chỉ khi bộ nhắc mới bật; tắt thì nhắc lại | QT-195..196 | in-process call of DeadlineScheduler.checkDeadlines + HTTP /notifications | FAIL | SCRIPT fault, not a product verdict: the control record of QT-195 was the petition created before the legal check, which counts as flow-managed once the step is verified, so the legacy reminder rightly skipped it. The database of the run shows the expected behaviour (switch ON: only the petition with no flow was reminded; switch OFF: every overdue petition was). The control is corrected in the script; not run again. Đơn thư only |
| R3 | Tạm đình chỉ dừng đồng hồ; phục hồi dời hạn đúng thời gian dừng | QT-145..147 | HTTP | PASS | the end of the pause is bracketed by the script's clock (the API does not report it), so the shift is checked within that bracket, not to the millisecond |
| R4 | Đôn đốc kèm lời nhắn, ghi vào sổ ý kiến (NUDGE); chặn 30 phút | QT-182..185 | HTTP | PASS | the escalation ladder (after N / M days): no check |
| R5 | Tỷ lệ đúng hạn theo đơn vị = đúng hạn / (đúng hạn + chậm + đang quá hạn) | QT-177..179 | HTTP | PASS | the average days: no check |
| R6 | CLI áp quy trình: chạy thử không ghi; chạy thật áp được; chạy lại không còn gì | QT-138..140 | CLI + HTTP + SQL counts | PASS | — |
| R7 | Vai trò Xem để biết: được xem, không có hạn riêng, không được đếm là việc, không báo cáo | QT-067..069 | HTTP | PASS | whether it receives reminders: no check |
| R8 | Uỷ quyền theo khoảng ngày: mở chỉ đọc, báo cáo thay (ghi làm thay ai), Việc của tôi, không sửa, không mở hồ sơ khác, thu hồi, chồng khoảng, không cùng tổ | QT-098..107 | HTTP (+ one SQL read of the history as a fallback for onBehalfOfUserId) | PASS | the delegate receiving the reminders: no check |
| R9 | Cột Cảnh báo: mức nặng nhất trong các bước đang mở, trên cả ba danh sách | QT-053..054, QT-149..150, QT-198 | HTTP | PASS | — |
| LIST-FILTER | Lọc alertBand, sắp xếp sortBy=alert | QT-051..052, QT-055 | HTTP | PASS | Đơn thư only |
| R10 | Một tệp hợp đồng mã cho máy chủ, web, Flutter | QT-155 | HTTP + files | PASS | — |
| R11 | Hồ sơ không có quy trình giữ hạn như cũ (Vụ án không tự tính) | QT-137 | HTTP | PASS | Đơn thư / Vụ việc legacy deadlines and the legacy reminder (pinned by the repository's database specs): no HTTP check |
| VIEWER | DTO `viewer` khớp với máy chủ: canReport, canApprove, canAssignByScope (qua bước: không; trong phạm vi: có) | QT-085..088 | HTTP | PASS | — |
| TRACK-MINE | Lọc Việc của tôi | QT-048 | HTTP | PASS | — |
| TRACK-SCOPE | Người ngoài phạm vi không thấy việc của tổ khác | QT-050 | HTTP | PASS | — |
| TRACK-TEAMS | Danh sách đơn vị để lọc, cho cán bộ không có read:User | QT-089 | HTTP | PASS | — |
| TRACK-LEAVES | Bước xong / hồ sơ bị xoá / đã chuyển / tạm đình chỉ / đã kết thúc rời số đếm ngay | QT-126..127, QT-144, QT-148 | HTTP | PASS | — |
| BACKLOG | Tồn đọng theo đơn vị: mọi ô = số dòng mở ra; người ngoài không thấy đơn vị khác | QT-166..167, QT-169 | HTTP | PASS | the oldest record column and the 'chưa áp quy trình' column: no check |
| BACKLOG-FILTER | Bộ lọc loại hồ sơ, vai trò, khoảng ngày: ô vẫn bằng số dòng | QT-170..176 | HTTP | PASS | filter by information type: no check |
| BACKLOG-XLSX | Xuất Excel mở được, số khớp bảng | QT-180..181 | HTTP + ExcelJS | PASS | — |

Not verified by this run: the screens (see the browser pass), the monkey run, the server's own schedulers firing the reminder tick and the legacy reminder (both were called in process), push delivery (FCM), the escalation ladder by days overdue (R4), `prisma migrate deploy` on an empty database (it fails at the first migration), anything on production.

## Browser pass (Chromium via Playwright, 1366x900 and 400x800), 15/11/2026

Second pass, on `a64f564e` (local stack, database `pc02_uat_browser`). A line says PASS only for what was clicked.

| Screen / piece | Status | What was clicked |
|---|---|---|
| Settings: flows, steps, Gantt preview, versions, publish, legal check, binding an information type, working calendar year | PASS | create, edit, move, publish, verify, bind, calendar days in dd/mm/yyyy; a user without the permission gets the Vietnamese no-permission state on all four screens |
| Tab "Phân công xử lý" on the three forms | PASS | tab order Thông tin → Phân công xử lý → Kết quả xử lý → the rest; complete, reopen, skip / unskip, own deadline, extend (hidden when none is left), acceptance date, confirm a proposal, re-apply; Enter in a tab text box does not save the record; name / change / clear the person, "Nhận việc" |
| Tab "Kết quả xử lý" | PASS, one defect fixed after the pass | progress and result report, opinion, decision (agree / rework), withdraw; a 409 locks the second page and keeps the typed text; forms offered only to a person the server accepts; attachments: upload (multipart, 200), download (same bytes), remove, upload control gone after the step is done. DEFECT: the Vietnamese name of an attached file was garbled — fixed in `c52d6e3b`, not re-clicked |
| "Theo dõi xử lý" | PASS | a card's number equals its rows; filters in the URL survive a reload; Back undoes a card; the line "chưa xác định quy trình" and its count going down after a confirmation; an officer's unit filter lists units |
| "Tồn đọng theo đơn vị" | PASS | a number opens exactly that many rows; filters; on-time table; roll-up with a real parent / child unit; the Excel export equals the screen, also rolled up |
| Column "Cảnh báo" on the three lists | PASS | cell text, filter by band, sort by the header on petitions, incidents and cases; with the switch off the column, the filter and the two tabs are gone and the lists / forms still work |
| "Uỷ quyền xử lý" | PASS, two points open | create, in force, the delegate sees the work under "Việc của tôi", opens the record on the tab, reports, revoke removes it. OPEN: the server refusing a delegate who saves the record's own fields was not proven in the browser (the form's own validation stopped the save; the HTTP UAT proves it); after a revoke the report form was still offered to a person who is ALSO a member of that unit (expected for a member; not separated by the test data) |
| Mobile app (Flutter) | NOT RUN on a device | `flutter test` 155/155 and the Maestro job of CI only |

Not clicked: edit / withdraw of a report that has files, the 10 MB limit and a forbidden file type in the browser, a comparison with the wireframe side by side, write actions at 400 px beyond naming a person and a report with a file.

## Earlier ledgers (preserved)

# UAT coverage ? petition all-column search

Original spec: docs/superpowers/specs/2026-09-27-petition-all-column-search-design.md
Evidence: docs/uat/petition-all-column-search/REPORT.md; isolated UAT 27/27 PASS, retries 0, 0 cached. Scope covers this feature, not historical whole-application UAT.

| ID | M?n h?nh/Ch?c n?ng | Vi?t test | Ch?y test | K?t qu? |
|---|---|---|---|---|
| C01 | Danh s?ch ??n th?: stt | C? | API + E2E | PASS |
| C02 | Danh s?ch ??n th?: sttCu | C? | API + E2E | PASS |
| C03 | Danh s?ch ??n th?: loaiThongTin | C? | API + E2E | PASS |
| C04 | Danh s?ch ??n th?: nguonDon | C? | API + E2E | PASS |
| C05 | Danh s?ch ??n th?: nguoiGui | C? | API + E2E | PASS |
| C06 | Danh s?ch ??n th?: tomTat | C? | API + E2E | PASS |
| C07 | Danh s?ch ??n th?: donViGiaiQuyet | C? | API + E2E | PASS |
| C08 | Danh s?ch ??n th?: ketQuaXuLyKhac | C? | API + E2E | PASS |
| C09 | Danh s?ch ??n th?: nguoiNhap | C? | API + E2E | PASS |
| C10 | Danh s?ch ??n th?: trangThai | C? | API + E2E | PASS |
| C11 | Danh s?ch ??n th?: doiTuong | C? | API + E2E | PASS |
| C12 | Danh s?ch ??n th?: hanXuLy | C? | API + E2E | PASS |
| C13 | Danh s?ch ??n th?: ngayTao | C? | API + E2E | PASS |
| C14 | Danh s?ch ??n th?: ngayDeXuat | C? | API + E2E | PASS |
| C15 | Danh s?ch ??n th?: ngayTiepNhan | C? | API + E2E | PASS |
| C16 | Danh s?ch ??n th?: ngayTiepNhanNguonTin | C? | API + E2E | PASS |
| C17 | Danh s?ch ??n th?: ngayVietDon | C? | API + E2E | PASS |
| C18 | Danh s?ch ??n th?: ngayGiaoDonViGiaiQuyet | C? | API + E2E | PASS |
| C19 | Danh s?ch ??n th?: ngayPhieuChuyen | C? | API + E2E | PASS |
| C20 | Danh s?ch ??n th?: ngayCapCCCD | C? | API + E2E | PASS |
| C21 | Danh s?ch ??n th?: ngayVietDonChu | C? | API + E2E | PASS |
| B01 | Enter, kh?ng t?m live khi g? | C? | E2E | PASS |
| B02 | Ch?n g?i ? Lo?i th?ng tin | C? | E2E | PASS |
| B03 | ?n c?t kh?ng ??i ph?m vi t?m | C? | E2E | PASS |
| B04 | T?m kh?ng d?u | C? | API + E2E | PASS |
| B05 | Chip Lo?i th?ng tin v? search c? | C? | API | PASS |
| B06 | Ng?y ??y ??/th?ng/n?m | C? | API + E2E | PASS |
| B07 | Giao b? l?c tr?ng th?i v? ph?n trang | C? | API | PASS |
| B08 | Th?ng k? c?ng ?i?u ki?n | C? | API | PASS |
| B09 | Ph?n quy?n v? t? ch?i kh?ng ??ng nh?p | C? | API | PASS |
| B10 | Xu?t ??ng h? s? ?? t?m | C? | API + E2E | PASS |
| B11 | Kh?ng c? k?t qu? | C? | API | PASS |
| B12 | H? s? c? c? ch? m?c kh?ng r?ng ???c n?p l?i | C? | PostgreSQL integration | PASS |
| B13 | S?a d? li?u c?p nh?t ch? m?c, kh?ng ??i ng?y khi n?p l?i | C? | PostgreSQL integration | PASS |
| B14 | Petition list: select a calendar date, create a global-search chip, and find the matching record | Yes | API smoke + Playwright Chromium | PASS |

Reverse alignment: every data column in the petition list registry appears above, including hidden columns and free-text petition dates. API and UI behavior rows map to persisted qa/petition-search tests; database rows map to the isolated fixture assertions. Overall protocol remains NOT DONE because full-repository lint, default Playwright fixtures and cross-model review have outstanding gates.


---

## Historical UAT guidance (preserved)

# UAT-COVERAGE — đã chuyển về đúng chỗ

Tệp này từng chứa một ma trận **46 dòng viết tay** cho đợt 22/09/2026. Nó sai ở hai điểm, và
cả hai đều là lỗi quy trình chứ không phải lỗi nội dung:

1. **Đặt sai chỗ.** Quy ước của kho là mỗi đợt một thư mục `docs/uat/dot-XXXX/` gồm **bốn** tệp:
   `_domain-pack.md` (oracle) · `_coverage-ledger.md` (sổ phủ + `TC_min`) · `_platform.json`
   (nền tảng + vật cản) · `UAT-COVERAGE.md` (ma trận). Xem `docs/uat/dot-1809/` và
   `docs/uat/dot-2009/`. Tệp ở gốc kho không đi qua được công cụ nào.

2. **Con số 46 là em tự đặt.** Không tính từ phương pháp nào. Sàn thật do
   `coverage_calc.py` tính từ sổ phủ: `M1=140 · M2=120 · M3=33 · M4=120 → TC_min = 140`.
   Ma trận viết tay thiếu **94 ca**.

## Đợt 22–23/09/2026 nay nằm ở

**[`docs/uat/dot-2309/`](docs/uat/dot-2309/)** — 140 ca / 10 nhóm A–J, phủ trọn 12 PR
(#467 → #482) và cả 14 yêu cầu của anh trong hai ngày.

| Tệp | Vai |
|---|---|
| [`_domain-pack.md`](docs/uat/dot-2309/_domain-pack.md) | Oracle — 47 luật lấy từ yêu cầu của anh, không lấy từ mã |
| [`_coverage-ledger.md`](docs/uat/dot-2309/_coverage-ledger.md) | Sổ phủ 140 mệnh đề + cách tính `TC_min` |
| [`_platform.json`](docs/uat/dot-2309/_platform.json) | Nền tảng, phạm vi, vật cản |
| [`UAT-COVERAGE.md`](docs/uat/dot-2309/UAT-COVERAGE.md) | Ma trận 140 dòng |
| [`uat.json`](docs/uat/dot-2309/uat.json) | Bản máy đọc, bàn giao cho `uat-test-runner` |

## Trạng thái đo được

| | |
|---|---|
| Cổng máy | `validate_uat_json` ĐẠT · `coverage_calc` ĐẠT (140/140) · `self_audit` **SẴN SÀNG-KÈM-KHUYẾT** |
| Độ phủ | 134/140 item = 95,7% · 6 item là GAP có lý do |
| Đã chạy | **2/140** — mốc bản dựng, đo 23/09 04:38, `buildId 290f65d17c` khớp `origin/main` |
| Chưa chạy | **138/140** — chặn ở tài khoản thử prod |

Hai trong ba mục máy không đo được **đã làm**: soát đối kháng (Codex, 7 lỗi thật, đã sửa,
bộ ca 136 → 140) và gieo lỗi (`_fault-seeding.md`, 47 luật, 0 luật không ca nào bắt).
Còn trống **đánh giá trải nghiệm bằng người đóng vai thật** — cần tài khoản prod.

## Chặn ở anh

1. **Một tài khoản thử trên prod.** 5 tài khoản cũ khoá từ 20/09 vì mật khẩu lộ ở repo công khai.
2. **Một tài khoản cán bộ thuộc tổ khác.** Không có tài khoản thứ hai thì bốn ca phạm vi dữ liệu
   chỉ chứng minh được là mình thấy hồ sơ của mình, không chứng minh được ranh giới.

---

## Đợt 14/11/2026 (vòng đời Tổ · tiêu chí báo cáo theo tổ · quyền theo Tổ)

Nằm ở **[`docs/uat/dot-1411/`](docs/uat/dot-1411/)**: `_domain-pack.md` (59 luật, lấy từ yêu cầu và tệp kế hoạch) · `_coverage-ledger.md` · `_platform.json` · `UAT-COVERAGE.md` (179 dòng) · `uat.json`. Ba tệp sau sinh từ một bảng mệnh đề (`_build.py`).

Trạng thái đo được ngày 14/11: `validate_uat_json` đạt; độ phủ 179/179 mục; **`TC_min` hỏng (179 < 807, M2 chi phối)**; đã chạy **0/179 trên production**, 46/179 trên máy chủ dựng cục bộ qua HTTP (`tools/uat-phan-quyen/workflow.cjs`, `tools/uat-to/workflow.cjs`); gieo lỗi, soát đối kháng và đánh giá bằng người đóng vai chưa làm. Chặn ở tài khoản thử production.

---

## Sổ Tạm đình chỉ / Đình chỉ (11/12/2026)

Kịch bản viết TRƯỚC khi có mã, từ `docs/spec/SPEC.md` (AC-01…AC-124, AC-R01…AC-R12, hành trình J-01…J-06) và `docs/quality-rules.md`.
Nằm ở **[`uat/approved/`](uat/approved/)**, mỗi nhóm chức năng một thư mục (`uat.json` + `uat_<nhóm>.md`); bộ dữ liệu đặt tên ở
`uat/approved/_bo-du-lieu-mau.md`; sổ phủ AC → kịch bản ở `uat/approved/_coverage-ledger.md`. Sinh từ `uat/approved/_build.py`.

Trạng thái ngày 11/12/2026: **230 kịch bản đã viết; chưa kịch bản nào chạy trên bản đã có mã.** 24 dòng mang kết quả của lượt đường cơ sở (`docs/spec/baseline.md`, chạy trên hệ thống trước triển khai), giữ nguyên ở cột Kết quả. `validate_uat_json` đạt cho cả 12 tệp; 136/136 AC và 6/6 hành trình có kịch bản.
14/12/2026 (Task 116): 35 kịch bản trước đây mang `deep_block_pending` nay đã khai khối tầng sâu (`access`, `db_assert`, `audit_assert`, `idempotency`, `perf_budget`; cột Ghi chú nêu khối nào) và đổi `type` cho đúng; bảng "Khối tầng sâu chưa khai" của `uat/approved/_coverage-ledger.md` trống. Bước và kết quả mong đợi của mọi kịch bản không đổi (`tools/uat-so-tdc/kiem-khong-doi-ca.py`). Các cổng quyền, dữ liệu, hiệu năng của bộ chạy nay áp cho 35 kịch bản ấy; chưa kịch bản nào được chạy.
Bộ kịch bản đã cập nhật theo quyết định review kỹ thuật F1…F19 (`docs/spec/review-fixes.md`): 21 kịch bản mới cho AC-111…AC-124, AC-R12 và các nửa còn thiếu của AC-50, AC-63, AC-88, AC-109, AC-R06; kịch bản cũ được sửa lời theo SPEC mới, giữ nguyên mã. Dòng nào đã sửa lời sau lượt đường cơ sở thì cột Ghi chú nói rõ phải chạy lại hoặc chụp bổ sung.
Kịch bản ghi `regression: true` phải đạt ngay trên hệ thống trước khi triển khai (cột Ghi chú nêu route hoặc màn đang có mà nó chạm).

| Mã kịch bản | AC | Mô tả | Đã viết | Kết quả | Ghi chú |
| --- | --- | --- | --- | --- | --- |
| SDC-01-01 | AC-01 | Người có quyền xem thấy nhóm menu hai sổ ngay dưới Vụ án và bấm tới được | có | PASS · cơ sở: FAIL (đường cơ sở) | 01-danh-sach |
| SDC-01-02 | AC-01, AC-74 | Menu của sổ ẩn với người không có quyền và chỉ hiện mục của sổ được cấp | có | PASS (adapter) | khối tầng sâu: access; 01-danh-sach |
| SDC-01-03 | AC-02 | Hai thẻ loại Vụ việc và Vụ án của Sổ TĐC hiện đúng bộ cột và số lượng | có | PASS | 01-danh-sach |
| SDC-01-04 | AC-03 | Danh sách mặc định chỉ hiện bản ghi đang hiệu lực, sắp theo thời hiệu gần nhất trước | có | PASS | 01-danh-sach |
| SDC-01-05 | AC-03 | Phím tắt và công cụ của danh sách làm đúng việc ghi trên nó | có | PASS | 01-danh-sach |
| SDC-01-06 | AC-03 | Ô tìm dạng thẻ tìm ra bản ghi theo cách người dùng thật gõ, ở mọi cột | có | PASS | 01-danh-sach |
| SDC-01-07 | AC-03 | Chọn nhiều dòng: thanh hàng loạt nêu lý do cho dòng không hợp lệ và không chặn dòng hợp lệ | có | PASS | 01-danh-sach |
| SDC-01-08 | AC-04 | Số trên mỗi thẻ thống kê bằng số dòng khi bấm thẻ, kể cả khi đang có bộ lọc khác | có | PASS | 01-danh-sach |
| SDC-01-09 | AC-05 | Cột Thời hiệu hiện ngày, màu và chữ đúng cho từng trường hợp | có | PASS | 01-danh-sach |
| SDC-01-10 | AC-05, AC-06 | Lọc và sắp xếp theo ngày hết thời hiệu | có | PASS | 01-danh-sach |
| SDC-01-11 | AC-06, AC-80 | Từng tiêu chí của bộ lọc chỉ để lại dòng thoả tiêu chí và đều là ô gõ-để-tìm | có | PASS | 01-danh-sach |
| SDC-01-12 | AC-07 | Bộ lọc, trang và sắp xếp được giữ khi mở bản ghi rồi quay lại, và nằm trên địa chỉ | có | PASS | 01-danh-sach |
| SDC-01-13 | AC-08 | Xuất Excel "Danh sách" ra đúng cột đang hiện và đúng các dòng theo bộ lọc | có | PASS | 01-danh-sach |
| SDC-01-14 | AC-08, AC-74 | Xuất "Đầy đủ" chỉ dành cho người có quyền xuất đầy đủ | có | PASS | khối tầng sâu: access, db_assert; 01-danh-sach |
| SDC-01-15 | AC-08 | Xuất "Theo mẫu sổ" ra đúng bố cục tệp mẫu và nhập lại được | có | NGHI SAI KỊCH BẢN (QĐ-14) | 01-danh-sach |
| SDC-01-16 | AC-09 | Ba trạng thái trống của danh sách nói khác nhau và có đúng nút đi tiếp | có | PASS | cần gieo lỗi / giả lập; 01-danh-sach |
| SDC-01-17 | AC-10 | Sổ đình chỉ: danh sách không có thẻ loại, có bộ cột Vụ án đình chỉ và bộ thẻ thống kê riêng | có | PASS | 01-danh-sach |
| SDC-01-18 | AC-10 | Sổ đình chỉ: tìm, lọc, giữ bộ lọc, xuất và trạng thái trống hoạt động như Sổ tạm đình chỉ | có | PASS | 01-danh-sach |
| SDC-02-01 | AC-11, AC-12 | Form có ba chế độ với tiêu đề đúng cho từng sổ | có | PASS | 02-form-nhap-tay |
| SDC-02-02 | AC-11 | Phím tắt của form và khung lỗi tổng đưa người dùng tới đúng ô sai | có | PASS | 02-form-nhap-tay |
| SDC-02-03 | AC-12 | Số tab của form theo loại hồ sơ: Vụ việc bốn tab, Vụ án năm tab | có | PASS | 02-form-nhap-tay |
| SDC-02-04 | AC-13 | Nhập tay thiếu ô bắt buộc: lỗi hiện cạnh đúng ô, dữ liệu đã nhập còn nguyên | có | PASS | 02-form-nhap-tay |
| SDC-02-05 | AC-13 | Bản ghi mang cờ "Thiếu thông tin" lưu được khi chỉ đổi ô khác | có | NGHI SAI KỊCH BẢN (QĐ-15) | 02-form-nhap-tay |
| SDC-02-06 | AC-14 | Chọn điều luật thì tội danh viết tắt tự điền và phân loại được gợi ý theo mức mặc định | có | PASS | 02-form-nhap-tay |
| SDC-02-07 | AC-15, AC-44 | Ngày hết thời hiệu hiện và đổi ngay trên form trước khi lưu, kèm dòng giải thích | có | PASS | 02-form-nhap-tay |
| SDC-02-08 | AC-16 | Lưu bản ghi nhập tay: có mã theo năm quyết định, về danh sách và dòng mới được tô sáng | có | PASS · cơ sở: FAIL (đường cơ sở) | 02-form-nhap-tay |
| SDC-02-09 | AC-16 | Bấm F2 hai lần liên tiếp chỉ tạo một bản ghi | có | PASS | 02-form-nhap-tay |
| SDC-02-10 | AC-16 | Mất mạng khi lưu: báo lỗi, dữ liệu trên form còn nguyên, lưu lại không tạo trùng | có | PASS | cần gieo lỗi / giả lập; 02-form-nhap-tay |
| SDC-02-11 | AC-17 | Lưu bản ghi trùng quyết định với bản ghi đã có: được hỏi mở bản ghi cũ hay vẫn lưu | có | PASS | 02-form-nhap-tay |
| SDC-02-12 | AC-18 | Form nhập tay không có ô hồ sơ gốc; sau khi lưu mới có nút Gắn hồ sơ gốc | có | PASS | 02-form-nhap-tay |
| SDC-02-13 | AC-19 | Tab Bị can: thêm, sửa, xoá dòng; họ tên bắt buộc; tên dài không vỡ bố cục | có | PASS | 02-form-nhap-tay |
| SDC-02-14 | AC-19 | Bản ghi gắn Vụ án: chọn bị can từ danh sách đối tượng của chính Vụ án đó | có | PASS | 02-form-nhap-tay |
| SDC-02-15 | AC-20 | Hai người cùng sửa một bản ghi: người lưu sau được báo và không ghi đè | có | PASS | 02-form-nhap-tay |
| SDC-02-16 | AC-21 | Tab Lịch sử liệt kê đủ các việc đã làm với bản ghi theo thời gian, kèm người và lúc | có | PASS | 02-form-nhap-tay |
| SDC-03-01 | AC-22 | Tạm đình chỉ một Vụ việc đang xác minh: Vụ việc đổi trạng thái và sổ có đúng một bản ghi | có | PASS (adapter) · cơ sở: FAIL (đường cơ sở) | 03-chuyen-tu-ho-so |
| SDC-03-02 | AC-22 | Nút Tạm đình chỉ chỉ có ở các trạng thái được phép và nhớ đúng trạng thái trước | có | PASS | 03-chuyen-tu-ho-so |
| SDC-03-03 | AC-22 | Lỗi ở bước tạo bản ghi sổ thì trạng thái Vụ việc không đổi | có | chưa chạy (không chạy được qua HTTP: xem ket-qua/classification.json) | cần gieo lỗi / giả lập; Chỉ chạy được ở tầng tích hợp có điểm gieo lỗi; chưa có thì ghi KHÔNG CHẠY, không tính đạt.; 03-chuyen-tu-ho-so |
| SDC-03-04 | AC-23 | Hộp thoại Tạm đình chỉ điền sẵn những gì Vụ việc đã có và đặt mặc định hợp lý | có | PASS | 03-chuyen-tu-ho-so |
| SDC-03-05 | AC-22, AC-23 | Hộp thoại Tạm đình chỉ thiếu ô bắt buộc: lỗi cạnh ô, không ghi gì | có | PASS (adapter) | 03-chuyen-tu-ho-so |
| SDC-03-06 | AC-24 | Người có quyền xem sổ thấy liên kết tới bản ghi và dải trên form Vụ việc | có | PASS | 03-chuyen-tu-ho-so |
| SDC-03-07 | AC-24 | Người không có quyền xem sổ vẫn tạm đình chỉ được nhưng không thấy liên kết và dải | có | PASS (adapter) | 03-chuyen-tu-ho-so |
| SDC-03-08 | AC-25 | Tạm đình chỉ Vụ việc đã có bản ghi đang hiệu lực bị từ chối và dẫn tới bản ghi đó | có | PASS (adapter) | 03-chuyen-tu-ho-so |
| SDC-03-09 | AC-25 | Vụ việc vừa bị người khác đổi thì hộp thoại báo "Hồ sơ đã thay đổi" và không ghi gì | có | PASS | 03-chuyen-tu-ho-so |
| SDC-03-10 | AC-26 | Vụ việc có ô Phân loại tội phạm: lưu, hiện lại và lọc danh sách theo phân loại | có | PASS · cơ sở: FAIL (đường cơ sở) | 03-chuyen-tu-ho-so |
| SDC-03-11 | AC-27 | Vụ án đã nhận quản trị: hành động Tạm đình chỉ mới trình thì sổ chưa có bản ghi, Vụ án chưa đổi | có | PASS (adapter) | 03-chuyen-tu-ho-so |
| SDC-03-12 | AC-27, AC-98 | Hành động Tạm đình chỉ được duyệt và thực thi: sổ có bản ghi kèm trạng thái, giai đoạn trước và bị can | có | PASS | 03-chuyen-tu-ho-so |
| SDC-03-13 | AC-27 | Hành động Tạm đình chỉ bị từ chối duyệt: không có bản ghi sổ, nhãn chờ duyệt mất | có | PASS (adapter) | 03-chuyen-tu-ho-so |
| SDC-03-14 | AC-27 | Vụ án đang có hành động Tạm đình chỉ chờ duyệt: người khác không trình thêm được | có | PASS | 03-chuyen-tu-ho-so |
| SDC-03-15 | AC-27, AC-30 | Đình chỉ một Vụ án đang điều tra bằng hành động pháp lý: Sổ đình chỉ có bản ghi | có | PASS (adapter) | 03-chuyen-tu-ho-so |
| SDC-03-16 | AC-28 | Vụ án chưa nhận quản trị: tạm đình chỉ và đình chỉ qua hộp thoại, lưu là có bản ghi ngay | có | PASS (adapter) | 03-chuyen-tu-ho-so |
| SDC-03-17 | AC-29 | Từ Sổ: "Thêm từ Vụ việc" và "Thêm từ Vụ án" chỉ liệt kê hồ sơ được phép và mở đúng nơi | có | PASS | 03-chuyen-tu-ho-so |
| SDC-03-18 | AC-30 | Các ô TĐC cũ của Vụ việc khớp bản ghi sổ sau khi tạm đình chỉ | có | NGHI SAI KỊCH BẢN (QĐ-n) | 03-chuyen-tu-ho-so |
| SDC-03-19 | AC-30 | Các ô TĐC cũ của Vụ án khớp bản ghi sổ sau khi hành động pháp lý được thực thi | có | NGHI SAI KỊCH BẢN (QĐ-n) | 03-chuyen-tu-ho-so |
| SDC-03-20 | AC-31 | Tạm đình chỉ lần hai một Vụ việc đã phục hồi: bản ghi mới "Lần thứ 2", bản ghi cũ còn nguyên | có | NGHI SAI KỊCH BẢN (QĐ-n) | 03-chuyen-tu-ho-so |
| SDC-03-21 | AC-31 | "Lần thứ" lấy số lớn hơn giữa cột số lần của hồ sơ và số bản ghi đã có, cộng 1 | có | NGHI SAI KỊCH BẢN (QĐ-n) | 03-chuyen-tu-ho-so |
| SDC-03-22 | AC-98 | Trình hành động Tạm đình chỉ cho Vụ án đã có bản ghi đang hiệu lực bị từ chối kèm liên kết | có | PASS (adapter) | 03-chuyen-tu-ho-so |
| SDC-03-23 | AC-92, AC-112 | Vụ án đang tạm đình chỉ bị đình chỉ không do thời hiệu bằng `DISCONTINUE_SUSPENDED`: bản ghi TĐC đóng và Sổ ĐC có bản ghi nối | có | PASS | 03-chuyen-tu-ho-so |
| SDC-03-24 | AC-109 | Sửa thẳng Vụ án chưa nhận quản trị: đưa vào Tạm đình chỉ cũng mở bản ghi sổ | có | PASS (adapter) | 03-chuyen-tu-ho-so |
| SDC-03-25 | AC-109 | Sửa thẳng Vụ án chưa nhận quản trị: đưa ra khỏi Tạm đình chỉ cũng đóng bản ghi sổ | có | NGHI SAI KỊCH BẢN (QĐ-n) | 03-chuyen-tu-ho-so |
| SDC-03-26 | AC-109 | Vụ án đã nhận quản trị: `PUT /cases/:id` đổi trạng thái vào hoặc ra Tạm đình chỉ, Đình chỉ bị từ chối dù công tắc quản trị ở trạng thái nào | có | FAIL (QĐ-n) | 03-chuyen-tu-ho-so |
| SDC-03-27 | AC-112 | Hành động `DISCONTINUE_SUSPENDED`: bắt buộc số QĐ, ngày QĐ và căn cứ khác thời hiệu; Vụ án không ở Tạm đình chỉ thì không trình được | có | PASS (adapter) | SPEC không nêu cách hệ thống nhận biết "căn cứ khác thời hiệu"; lượt 4 chỉ chạy được khi danh mục căn cứ có mục hết thời hiệu, không có thì ghi KHÔNG CHẠY cho riêng lượt đó.; 03-chuyen-tu-ho-so |
| SDC-03-28 | AC-113 | Trước khi phiên bản quy tắc chứa hai hành động mới được phát hành: nút vô hiệu kèm lý do, API trả mã lỗi riêng; soạn, người thứ hai duyệt, phát hành thì trình được | có | PASS (adapter) | khối tầng sâu: db_assert; 03-chuyen-tu-ho-so |
| SDC-03-29 | AC-114 | `POST /cases` kèm trạng thái Tạm đình chỉ hoặc Đình chỉ bị từ chối, không Vụ án nào được tạo | có | PASS | Nửa còn lại của AC-114 ("Tạo hồ sơ mới" từ bản ghi sổ vẫn tạo được Vụ án ở trạng thái đó kèm bản ghi đã gắn) kiểm ở SDC-04-13.; 03-chuyen-tu-ho-so |
| SDC-03-30 | AC-123, AC-31 | Tạm đình chỉ lần sau: thời hiệu tính lại theo quy tắc; lần trước có sửa tay thì hộp thoại chỉ hiện gợi ý, không tự điền | có | PASS | 03-chuyen-tu-ho-so |
| SDC-04-01 | AC-32 | Phục hồi bản ghi gắn Vụ việc: Vụ việc về Đang xác minh, lịch sử có hai dòng cách nhau 1 mili giây, bản ghi "Đã phục hồi" | có | PASS (adapter) · cơ sở: FAIL (đường cơ sở) | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-02 | AC-32 | Phục hồi Vụ việc có trạng thái trước là Đã phân công | có | PASS (adapter) | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-03 | AC-33 | Trạng thái trước là Quá hạn hoặc Phục hồi nguồn tin: về Đã phân công khi có ĐTV, Đang xác minh khi không | có | PASS (adapter) | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-04 | AC-34 | Sau phục hồi, hạn giải quyết của Vụ việc = ngày QĐ phục hồi + 30 ngày theo quy tắc hạn `THOI_HAN_PHUC_HOI`, và các ô phục hồi được ghi | có | NGHI SAI KỊCH BẢN (QĐ-n) | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-05 | AC-34, AC-55 | Hạn sau phục hồi không phải cài đặt của sổ: S-12 không có ô đó, và Vụ việc do quy trình xử lý giữ hạn thì sổ không ghi hạn | có | NGHI SAI KỊCH BẢN (QĐ-n) | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-06 | AC-37 | Hộp thoại Phục hồi chặn dữ liệu thiếu và ngày vô lý ngay cạnh ô | có | PASS | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-07 | AC-37 | Hai người cùng phục hồi một bản ghi: một người thành công, người kia được báo bản ghi đã thay đổi | có | PASS (adapter) | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-08 | AC-38 | Bản ghi không rõ trạng thái trước: hộp thoại bắt chọn; Vụ án không hỏi | có | PASS (adapter) | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-09 | AC-35 | Phục hồi bản ghi gắn Vụ án đã nhận quản trị: mở hành động pháp lý, bản ghi vẫn hiệu lực kèm nhãn chờ duyệt | có | PASS (adapter) | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-10 | AC-35 | Hành động phục hồi được thực thi: Vụ án về Đang điều tra giai đoạn phục hồi, bản ghi "Đã phục hồi" | có | PASS | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-11 | AC-36 | Phục hồi từ Đình chỉ: Vụ án về Đang điều tra giai đoạn phục hồi, bản ghi Sổ ĐC "Đã phục hồi" | có | PASS (adapter) | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-12 | AC-39 | Phục hồi bản ghi Vụ việc chưa gắn hồ sơ bằng "Tạo hồ sơ mới" | có | PASS (adapter) | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-13 | AC-39, AC-114 | Phục hồi bản ghi Vụ án chưa gắn bằng "Tạo hồ sơ mới" khi Vụ án mới thuộc diện nhận quản trị: Vụ án tạo ở TĐC, phục hồi chờ duyệt | có | PASS (adapter) | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-14 | AC-39 | Người thiếu quyền tạo hồ sơ không thấy "Tạo hồ sơ mới"; "Gắn hồ sơ có sẵn" đi qua bước gắn rồi phục hồi | có | PASS | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-15 | AC-40 | Bản ghi "Đã phục hồi" chỉ còn sửa được Ghi chú và không còn nút Phục hồi, Rà soát | có | PASS | khối tầng sâu: db_assert; 04-phuc-hoi-het-thoi-hieu |
| SDC-04-16 | AC-41 | Nút "Ghi nhận hết thời hiệu" chỉ hiện khi đã hết thời hiệu; gọi thẳng với bản ghi còn thời hiệu bị từ chối | có | PASS (adapter) | khối tầng sâu: db_assert; 04-phuc-hoi-het-thoi-hieu |
| SDC-04-17 | AC-41 | Bản ghi chưa tính được thời hiệu: ghi nhận hết thời hiệu được nhưng bắt buộc lý do | có | PASS | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-18 | AC-42 | Ghi nhận hết thời hiệu Vụ việc: Vụ việc sang đúng trạng thái đã chọn, bản ghi đóng "Hết thời hiệu" | có | PASS | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-19 | AC-43, AC-35 | Ghi nhận hết thời hiệu Vụ án đã nhận quản trị: `REVIEW_EXPIRY` giữ bản ghi hiệu lực kèm nhãn, `DISCONTINUE_EXPIRED` mới đóng bản ghi TĐC và mở bản ghi Sổ ĐC nối qua lại | có | PASS | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-20 | AC-90 | Ghi nhận hết thời hiệu bản ghi chưa gắn hồ sơ: ghi nhận tại sổ, không hồ sơ nào bị đổi | có | PASS | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-21 | AC-91 | Bản ghi đã hết thời hiệu không phục hồi được ở cả hai sổ | có | PASS (adapter) | khối tầng sâu: db_assert; 04-phuc-hoi-het-thoi-hieu |
| SDC-04-22 | AC-91, AC-47 | Sau khi người có quyền sửa thời hiệu kèm lý do, bản ghi phục hồi được | có | PASS | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-23 | AC-102, AC-119 | Huỷ phục hồi một Vụ việc trong 7 ngày: Vụ việc về Tạm đình chỉ, bản ghi về "Đang hiệu lực" | có | PASS (adapter) | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-24 | AC-102 | Không huỷ phục hồi được sau 7 ngày, khi Vụ việc đã đổi trạng thái tiếp, hoặc với Vụ án đã nhận quản trị | có | PASS (adapter) | khối tầng sâu: db_assert; 04-phuc-hoi-het-thoi-hieu |
| SDC-04-25 | AC-102 | Huỷ ghi nhận hết thời hiệu trong 7 ngày đưa bản ghi và Vụ việc về như trước | có | PASS (adapter) | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-26 | AC-101 | Đường cũ: Vụ việc đang TĐC chưa có bản ghi được chuyển "Phục hồi nguồn tin" thì sổ tự có bản ghi đã phục hồi | có | chưa chạy (không chạy được qua HTTP: xem ket-qua/classification.json) | 04-phuc-hoi-het-thoi-hieu |
| SDC-04-27 | AC-119, AC-102 | Phục hồi rồi Huỷ phục hồi: lịch sử trạng thái không còn hai dòng của lần phục hồi và các báo cáo đếm như chưa từng phục hồi | có | PASS (adapter) | 04-phuc-hoi-het-thoi-hieu |
| SDC-05-01 | AC-44 | Thời hiệu tính đúng cho bốn phân loại với mốc là ngày xảy ra | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-02 | AC-44 | Ngày xảy ra 29/02: giữ 29/02 khi năm đích nhuận, thành 28/02 khi không nhuận | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-03 | AC-45 | Thiếu ngày xảy ra thì tính từ ngày tiếp nhận và gắn nhãn "Tạm tính"; bổ sung thì tính lại, mất nhãn | có | PASS (adapter) | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-04 | AC-46 | Thiếu phân loại hoặc thiếu cả hai ngày: không có ngày, hiện "Chưa đủ dữ liệu để tính" và lọc ra được | có | PASS (adapter) | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-05 | AC-47 | Sửa tay ngày hết thời hiệu: bắt buộc lý do, lịch sử ghi cũ → mới, không bị tính đè, "Tính lại theo quy tắc" đưa về giá trị tính | có | PASS (adapter) | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-06 | AC-47, AC-74 | Người không có quyền sửa thời hiệu không thấy nút và bị máy chủ từ chối | có | PASS | khối tầng sâu: access, db_assert; 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-07 | AC-48 | Đánh dấu "Không áp dụng thời hiệu": cột hiện "Không áp dụng", không cảnh báo, không chuông | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-08 | AC-49 | Ranh giới mức Đỏ: D = 28/02/2027 thì 27/11/2026 còn Vàng, 28/11/2026 là Đỏ | có | PASS (adapter) | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-09 | AC-49 | Mốc ngưỡng được kẹp về ngày cuối tháng khi tháng đích ngắn hơn: D = 31/05/2027 | có | PASS (adapter) | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-10 | AC-49 | Ranh giới mức Xanh và Vàng: D = 15/08/2027 | có | PASS (adapter) | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-11 | AC-49 | Ngày D còn Đỏ, ngày D + 1 mới là "Đã hết thời hiệu", tính theo giờ Việt Nam | có | PASS (adapter) | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-12 | AC-49, AC-55 | Đổi ngưỡng có hiệu lực ngay ở lần đọc kế tiếp; đổi số năm thì ngày hết thời hiệu của mọi bản ghi tự tính đã đổi xong khi yêu cầu lưu trả về | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-13 | AC-50 | Bản ghi sang mức mới: cán bộ quản lý và tổ trưởng mỗi người đúng một chuông; chạy lại không gửi thêm | có | PASS (adapter) | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-14 | AC-50 | Mức "Đã hết thời hiệu" được nhắc lại sau 7 ngày nếu chưa ghi nhận, và thôi nhắc khi đã ghi nhận | có | PASS (adapter) (QĐ-11) | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-15 | AC-51 | Bấm chuông mở đúng bản ghi | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-16 | AC-51, AC-111 | Người không đọc được bản ghi không nhận chuông về nó | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-17 | AC-52, AC-108 | Ghi nhận rà soát một bản ghi: thêm dòng có kỳ, cột "Rà soát gần nhất" đổi, cờ quá kỳ tắt | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-18 | AC-52 | Ngày rà soát ở tương lai hoặc trước ngày quyết định bị chặn cạnh ô | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-19 | AC-52 | Dòng rà soát không sửa, không xoá được; ghi sai thì thêm dòng "Đính chính" | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-20 | AC-53 | Ghi nhận rà soát hàng loạt: dòng hợp lệ được ghi, dòng không hợp lệ được nêu lý do và không chặn dòng khác | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-21 | AC-54 | Cờ "Quá kỳ rà soát" bật đúng khi quá kỳ cấu hình; bản ghi thiếu ngày QĐ lấy mốc là ngày tạo; thẻ và bộ lọc khớp | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-22 | AC-55 | Màn cài đặt có đủ các ô và từ chối giá trị vô lý kèm lý do | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-23 | AC-55 | Trước khi lưu thay đổi ngưỡng hoặc số năm, màn cài đặt nêu số bản ghi sẽ đổi mức | có | PASS (adapter) | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-24 | AC-95 | Thời hiệu được sửa làm mức nhẹ đi thì không gửi chuông; nặng lại thì gửi một chuông | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-25 | AC-97 | Bản ghi đã kết thúc và mọi bản ghi Sổ ĐC không có màu cảnh báo, không nhận chuông | có | PASS (adapter) | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-26 | AC-104 | Một lượt tính làm nhiều hơn 5 bản ghi của một người đổi mức thì người đó nhận một thông báo tổng | có | PASS (adapter) | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-27 | AC-105 | Chuông tới tổ trưởng được đánh dấu; bản ghi chưa gán cán bộ hoặc cán bộ bị khoá thì chỉ tổ trưởng nhận | có | PASS (adapter) | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-28 | AC-108 | Danh sách lọc được theo kỳ của lần rà soát gần nhất | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-29 | AC-50 | Thông báo và dấu đã gửi nằm trong một giao dịch: lỗi sau khi ghi thì không còn cả hai, lượt sau gửi đúng một chuông | có | PASS (adapter) (QĐ-11) | cần gieo lỗi / giả lập; Chỉ chạy được ở tầng tích hợp có điểm gieo lỗi; chưa có thì ghi KHÔNG CHẠY, không tính đạt.; khối tầng sâu: db_assert; 05-thoi-hieu-canh-bao-ra-soat |
| SDC-05-30 | AC-124 | Hai loại chuông của sổ không tắt được: không có trong tuỳ chọn thông báo, API tắt bị từ chối, người đã tắt mọi loại khác vẫn nhận | có | PASS | 05-thoi-hieu-canh-bao-ra-soat |
| SDC-06-01 | AC-56 | "Tải tệp mẫu" trả tệp ba sheet đúng bố cục tệp của chủ dự án | có | PASS · cơ sở: FAIL (đường cơ sở) | 06-nhap-excel |
| SDC-06-02 | AC-57 | Nhập đúng tệp mẫu gốc của chủ dự án: xem trước hiểu đúng từng ô | có | PASS (adapter) | 06-nhap-excel |
| SDC-06-03 | AC-57 | Các dạng ô "số ↵ ngày" và ô ngày được đọc đúng | có | NGHI SAI KỊCH BẢN (QĐ-n) | 06-nhap-excel |
| SDC-06-04 | AC-58 | Ô ngày hết thời hiệu trong tệp không được tin: hệ thống tự tính và cảnh báo khi lệch | có | PASS | 06-nhap-excel |
| SDC-06-05 | AC-59 | Lỗi chặn theo dòng: mỗi loại nêu đúng ô và cách sửa | có | PASS | 06-nhap-excel |
| SDC-06-06 | AC-59 | Thiếu số QĐ và cán bộ không khớp tài khoản nào chỉ là cảnh báo: vẫn nhập được, bản ghi mang cờ | có | PASS | 06-nhap-excel |
| SDC-06-07 | AC-60 | Có lỗi chặn: nút Xác nhận vô hiệu kèm lý do; gọi thẳng lệnh xác nhận vẫn bị từ chối, không dòng nào được ghi | có | PASS | khối tầng sâu: db_assert; 06-nhap-excel |
| SDC-06-08 | AC-61 | Dòng trùng bản ghi đang hiệu lực: phải chọn Bỏ qua hoặc Cập nhật; Cập nhật chỉ ghi ô có giá trị | có | PASS (adapter) | 06-nhap-excel |
| SDC-06-09 | AC-61 | Dòng trùng bản ghi đã kết thúc: lựa chọn là Bỏ qua hoặc Tạo bản ghi mới, bản ghi cũ không đổi | có | PASS (adapter) | 06-nhap-excel |
| SDC-06-10 | AC-61, AC-111 | Dòng trùng bản ghi ngoài phạm vi người nhập: chỉ có lời báo và Bỏ qua, không lộ nội dung | có | PASS | 06-nhap-excel |
| SDC-06-11 | AC-62 | Xác nhận nhập: kết quả nêu số thêm, cập nhật, bỏ qua và danh sách lọc theo lượt nhập | có | PASS | 06-nhap-excel |
| SDC-06-12 | AC-62 | Lỗi ở dòng cuối lúc xác nhận thì không dòng nào được ghi | có | PASS (adapter) (QĐ-11) | cần gieo lỗi / giả lập; Chỉ chạy được ở tầng tích hợp có điểm gieo lỗi; chưa có thì ghi KHÔNG CHẠY, không tính đạt.; 06-nhap-excel |
| SDC-06-13 | AC-63 | Mã xem trước dùng một lần và chỉ người tạo dùng được | có | PASS (adapter) · cơ sở: FAIL (đường cơ sở) | khối tầng sâu: idempotency; 06-nhap-excel |
| SDC-06-14 | AC-63 | Mã xem trước hết hạn sau 30 phút, kèm lời mời tải lại tệp | có | PASS (adapter) | 06-nhap-excel |
| SDC-06-15 | AC-64 | Tệp không hợp lệ bị từ chối với lý do bằng lời | có | PASS | 06-nhap-excel |
| SDC-06-16 | AC-65 | "Lịch sử nhập" liệt kê từng lượt và bấm ra đúng bản ghi của lượt đó | có | PASS | 06-nhap-excel |
| SDC-06-17 | AC-66 | Sheet Vụ án có nhiều dòng cùng vụ khác bị can: gộp thành một bản ghi nhiều bị can | có | PASS | 06-nhap-excel |
| SDC-06-18 | AC-99 | Hộp thoại nhập: chọn sheet, "Áp cho mọi dòng trùng", và tải tệp lỗi là tệp gốc thêm cột "Lỗi" | có | PASS | 06-nhap-excel |
| SDC-06-19 | AC-100 | Gọi xem trước nhập quá 10 lần trong một phút bị từ chối với lời "thử lại sau" | có | PASS (adapter) (QĐ-11) | khối tầng sâu: access; 06-nhap-excel |
| SDC-06-20 | AC-63 | Hai yêu cầu xác nhận đồng thời chỉ một thành công; bản xem trước còn dùng được sau khi máy chủ khởi động lại | có | PASS (adapter) (QĐ-11) | khối tầng sâu: idempotency; 06-nhap-excel |
| SDC-07-01 | AC-67 | Gắn bản ghi chưa gắn vào hồ sơ chưa có bản ghi: có liên kết hai chiều, trạng thái trước lấy từ lịch sử | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-02 | AC-122 | Gắn sai hồ sơ: không có thao tác gỡ liên kết; quản trị "Đóng do đối soát" rồi chạy đối soát thì hồ sơ có bản ghi đúng | có | PASS (adapter) | khối tầng sâu: access, db_assert; 07-gan-gop-luu-tru-xoa |
| SDC-07-03 | AC-67, AC-103 | Hồ sơ gốc của bản ghi đã kết thúc bị xoá mềm: bản ghi còn, liên kết hiện "Hồ sơ gốc đã bị xoá" | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-04 | AC-68 | Gắn vào hồ sơ đã có bản ghi đang hiệu lực: so từng ô rồi gộp, bản ghi kia thành "Đã gộp" | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-05 | AC-68 | Gộp bản ghi Vụ án: thêm bị can chưa có theo họ tên không dấu + năm sinh | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-06 | AC-68, AC-121 | "Bỏ gộp" khi bản ghi đích chưa đổi kể từ lúc gộp đưa cả hai bản ghi về đúng như trước khi gộp | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-07 | AC-18, AC-67 | Ô chọn hồ sơ gốc chỉ có hồ sơ hợp lệ; không có hồ sơ hợp lệ thì nói rõ điều kiện; gọi thẳng bị từ chối | có | PASS | khối tầng sâu: access, db_assert; 07-gan-gop-luu-tru-xoa |
| SDC-07-08 | AC-69 | Lưu trữ và Khôi phục lưu trữ bản ghi đã kết thúc: bản ghi đổi thẻ, hồ sơ gốc không đổi | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-09 | AC-69 | Bản ghi "Đang hiệu lực" không lưu trữ được | có | PASS (adapter) | khối tầng sâu: db_assert; 07-gan-gop-luu-tru-xoa |
| SDC-07-10 | AC-70 | Xoá bản ghi hợp lệ: hộp xác nhận nêu mã, số bị can, số dòng rà soát; xoá xong biến mất khỏi danh sách và thẻ đếm | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-11 | AC-71 | Bản ghi đã gắn hồ sơ hoặc đã phục hồi không xoá được; máy chủ từ chối và mời Lưu trữ | có | PASS (adapter) | khối tầng sâu: db_assert; 07-gan-gop-luu-tru-xoa |
| SDC-07-12 | AC-72 | Quản trị xoá kèm dữ liệu một bản ghi chưa gắn hồ sơ: phải gõ đúng mã | có | PASS (adapter) | 07-gan-gop-luu-tru-xoa |
| SDC-07-13 | AC-72 | Người không phải quản trị không thấy "Xoá kèm dữ liệu" và bị máy chủ từ chối; bản ghi đã từng gắn hồ sơ thì quản trị cũng không xoá được | có | PASS | khối tầng sâu: access, db_assert; 07-gan-gop-luu-tru-xoa |
| SDC-07-14 | AC-73 | Bản ghi gắn Vụ án đã nhận quản trị: số QĐ, ngày QĐ, căn cứ chỉ đọc kèm chú thích | có | PASS | khối tầng sâu: db_assert; 07-gan-gop-luu-tru-xoa |
| SDC-07-15 | AC-93 | Bản ghi "Đang hiệu lực" đã gắn: sửa phân loại hoặc ngày xảy ra ở sổ thì hồ sơ gốc đổi theo, và ngược lại | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-16 | AC-93 | Khi gắn hoặc gộp: giá trị của hồ sơ gốc thắng nếu có, ngược lại hồ sơ nhận giá trị của bản ghi | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-17 | AC-103 | Xoá mềm Vụ việc hoặc Vụ án đang Tạm đình chỉ bị từ chối; hồ sơ có bản ghi "Đang hiệu lực" thì lời từ chối kèm liên kết tới bản ghi | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-18 | AC-103 | Bản ghi lệch với hồ sơ gốc: hiện cờ, phục hồi bị từ chối, chỉ quản trị "Đóng do đối soát" kèm lý do | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-19 | AC-106 | Đổi đơn vị lưu giữ sang tổ ngoài phạm vi ghi của người sửa bị từ chối | có | PASS (adapter) | khối tầng sâu: access, db_assert; 07-gan-gop-luu-tru-xoa |
| SDC-07-20 | AC-106 | Sửa ngày quyết định sang năm khác không đổi mã bản ghi | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-21 | AC-110 | Gộp tổ chuyển bản ghi sổ của tổ nguồn sang tổ đích; hoàn tác gộp tổ trả lại | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-22 | AC-110 | Bản ghi của tổ đã ngừng hiện "(đã ngừng)"; khi sửa phải chọn tổ đang hoạt động | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-23 | AC-110 | Bản ghi Vụ án không có bị can hiện "Chưa xác định bị can" ở tab Bị can | có | PASS | 07-gan-gop-luu-tru-xoa |
| SDC-07-24 | AC-121, AC-68 | "Bỏ gộp" bị từ chối khi bản ghi đích đã được sửa sau lúc gộp; lời báo nêu các ô đã đổi, hai bản ghi giữ nguyên | có | PASS (adapter) | khối tầng sâu: db_assert; 07-gan-gop-luu-tru-xoa |
| SDC-07-25 | AC-123, AC-93 | Bản ghi đã kết thúc giữ nguyên phân loại, ngày xảy ra, ngày hết thời hiệu lúc kết thúc khi hồ sơ gốc được sửa sau đó | có | PASS (adapter) | 07-gan-gop-luu-tru-xoa |
| SDC-08-01 | AC-74 | Ma trận quyền, cột Cán bộ quản lý hồ sơ (mẫu "Sổ: cán bộ"): ô Có làm được, ô Không bị từ chối | có | PASS | khối tầng sâu: access; 08-quyen-nhat-ky |
| SDC-08-02 | AC-74 | Ma trận quyền, cột Tổ trưởng (mẫu "Sổ: tổ trưởng") | có | PASS | khối tầng sâu: access; 08-quyen-nhat-ky |
| SDC-08-03 | AC-74 | Ma trận quyền, cột Lãnh đạo (mẫu xem toàn bộ): chỉ xem, rà soát và xuất | có | PASS | khối tầng sâu: access; 08-quyen-nhat-ky |
| SDC-08-04 | AC-74 | Ma trận quyền, cột Quản trị: mọi thao tác làm được | có | PASS | 08-quyen-nhat-ky |
| SDC-08-05 | AC-74 | Ma trận quyền, cột Không có quyền: menu ẩn và mọi route của sổ từ chối | có | PASS | khối tầng sâu: access; 08-quyen-nhat-ky |
| SDC-08-06 | AC-75 | Cán bộ tổ này không thấy bản ghi của tổ khác ở bất kỳ đâu | có | PASS (adapter) | khối tầng sâu: access; 08-quyen-nhat-ky |
| SDC-08-07 | AC-76, AC-111 | Người thấy sổ nhưng không đọc được Vụ án gốc hạn chế thì không thấy bản ghi đó | có | PASS | khối tầng sâu: access, db_assert; 08-quyen-nhat-ky |
| SDC-08-08 | AC-77 | Ba mẫu quyền dựng sẵn có ở màn Phân quyền; gán cho tổ thì thành viên có đúng quyền; Tra cứu quyền giải thích được | có | PASS · cơ sở: FAIL (đường cơ sở) | 08-quyen-nhat-ky |
| SDC-08-09 | AC-96 | Bốn mức phạm vi xem: Chỉ của mình, Đúng tổ, Cả tổ, Toàn bộ | có | PASS (adapter) | 08-quyen-nhat-ky |
| SDC-08-10 | AC-78 | Mỗi thao tác để lại một dòng nhật ký kiểm toán không chứa nội dung vụ việc và họ tên bị can | có | PASS (adapter) | khối tầng sâu: db_assert, audit_assert; 08-quyen-nhat-ky |
| SDC-08-11 | AC-79 | Dữ liệu sai bị máy chủ từ chối và giao diện nói bằng lời cạnh đúng ô | có | PASS | 08-quyen-nhat-ky |
| SDC-08-12 | AC-80 | Mọi ô chọn ở các màn và hộp thoại mới là ô gõ-để-tìm | có | PASS | 08-quyen-nhat-ky |
| SDC-08-13 | AC-80 | Cổng kiểm tự động đỏ khi thư mục tính năng có thẻ select thường | có | chưa chạy (không chạy được qua HTTP: xem ket-qua/classification.json) | Chạy trên một bản sao làm việc tạm, không sửa kho mã chính.; 08-quyen-nhat-ky |
| SDC-08-14 | AC-81 | Công tắc của sổ tắt: menu và route không dùng được, nhưng tạm đình chỉ Vụ việc vẫn tạo bản ghi | có | PASS (adapter) · cơ sở: FAIL (đường cơ sở) | 08-quyen-nhat-ky |
| SDC-08-15 | AC-94 | Máy chủ từ chối tạo bản ghi Sổ đình chỉ loại Vụ việc qua form, lệnh gọi thẳng và Excel | có | PASS (adapter) | khối tầng sâu: db_assert; 08-quyen-nhat-ky |
| SDC-08-16 | AC-107 | Rời form đang sửa dở có hỏi lại | có | PASS | 08-quyen-nhat-ky |
| SDC-08-17 | AC-107 | Hết phiên giữa chừng: sau khi đăng nhập lại người dùng về đúng bản ghi đang mở | có | PASS (adapter) | cần gieo lỗi / giả lập; 08-quyen-nhat-ky |
| SDC-08-18 | AC-107 | Tải lại trang ở bước xem trước nhập: phải chọn tệp lại và được báo rõ | có | PASS | 08-quyen-nhat-ky |
| SDC-08-19 | AC-111, AC-76 | Chính sách đọc áp cho mọi đường đọc: người không đọc được Vụ án gốc không thấy bản ghi ở thẻ đếm, tìm kiếm, tệp xuất, ô chọn, lịch sử, lượt nhập và không nhận chuông | có | PASS | khối tầng sâu: access, db_assert; 08-quyen-nhat-ky |
| SDC-08-20 | AC-115 | `PUT /incidents/:id` gửi kèm các cột do sổ ghi: yêu cầu thành công, ô khác được lưu, các cột ấy giữ giá trị của sổ | có | chưa chạy (không chạy được qua HTTP: xem ket-qua/classification.json) | 08-quyen-nhat-ky |
| SDC-08-21 | AC-116 | Cổng kiểm chỗ ghi `status` của Vụ việc và Vụ án: đỏ khi có chỗ ghi ngoài danh sách cho phép hoặc số đếm lệch, không xanh khi tìm thấy 0 chỗ ghi | có | PASS (adapter) (QĐ-11) | Chạy trên một bản sao làm việc tạm, không sửa kho mã chính.; 08-quyen-nhat-ky |
| SDC-08-22 | AC-120 | Cơ sở dữ liệu tự từ chối bản ghi "Đang hiệu lực" thứ hai, loại hồ sơ không khớp khoá hồ sơ gốc, và lệnh tạo thứ hai mang cùng khoá yêu cầu | có | PASS | Ca kiểm trên PostgreSQL thật: các lượt 1–4 và lượt đối chứng ghi thẳng vào cơ sở dữ liệu thử, bỏ qua lớp dịch vụ, để chứng minh chính cơ sở dữ liệu từ chối.; khối tầng sâu: db_assert; 08-quyen-nhat-ky |
| SDC-09-01 | AC-82 | Chạy thử công cụ nạp dữ liệu: in số liệu, 20 dòng mẫu và số bản ghi nạp chưa có thời hiệu, không ghi gì | có | PASS (adapter) (QĐ-11) · cơ sở: FAIL (đường cơ sở) | 09-nap-du-lieu-cu |
| SDC-09-02 | AC-83 | Chạy thật: mỗi hồ sơ đang TĐC/ĐC có đúng một bản ghi đang hiệu lực với dữ liệu lấy từ hồ sơ | có | PASS (adapter) | 09-nap-du-lieu-cu |
| SDC-09-03 | AC-83 | Chạy lần hai tạo 0 bản ghi | có | PASS (adapter) (QĐ-11) | 09-nap-du-lieu-cu |
| SDC-09-04 | AC-83 | Hoàn tác theo mã lượt xoá đúng các bản ghi của lượt, không chạm bản ghi khác | có | PASS (adapter) | 09-nap-du-lieu-cu |
| SDC-09-05 | AC-84, AC-38 | Bản ghi nạp có trạng thái trước lấy từ lịch sử; hồ sơ không có lịch sử thì để trống và phải chọn khi phục hồi | có | PASS | 09-nap-du-lieu-cu |
| SDC-09-06 | AC-83, AC-96 | Hồ sơ không có tổ: bản ghi nạp vào nhóm "Chưa có đơn vị lưu giữ", chỉ người có phạm vi Toàn bộ thấy | có | PASS | 09-nap-du-lieu-cu |
| SDC-09-07 | AC-R01, AC-83 | Nạp dữ liệu cũ không tính, không ghi đè cột thời hiệu, rà soát, số lần TĐC đang có của hồ sơ | có | PASS (adapter) | 09-nap-du-lieu-cu |
| SDC-09-08 | AC-117 | Chạy lại công cụ nạp sổ sau CLI di trú dữ liệu hệ cũ: hồ sơ mới vào TĐC nhận bản ghi, bản ghi của hồ sơ đã rời TĐC mang cờ lệch, không tạo trùng | có | PASS (adapter) | 09-nap-du-lieu-cu |
| SDC-10-01 | AC-85 | Danh sách và thẻ thống kê với 5.000 bản ghi: lần chậm thứ ba trong 50 lần gọi không quá 1.000 ms | có | PASS (adapter) (QĐ-11) | khối tầng sâu: perf_budget; 10-phi-chuc-nang |
| SDC-10-02 | AC-86 | Nhập tệp 2.000 dòng: xem trước xong trong 20 giây, xác nhận trong 30 giây | có | PASS (adapter) | khối tầng sâu: perf_budget; 10-phi-chuc-nang |
| SDC-10-03 | AC-87 | Bộ tính cảnh báo 5.000 bản ghi chạy xong trong 60 giây | có | PASS (adapter) (QĐ-11) | 10-phi-chuc-nang |
| SDC-10-04 | AC-87 | Hai tiến trình tính cảnh báo chạy song song không gửi trùng chuông | có | PASS (adapter) (QĐ-11) | khối tầng sâu: db_assert; 10-phi-chuc-nang |
| SDC-10-05 | AC-88 | Migration chỉ thêm và chạy trên bản sao production không lỗi | có | PASS (adapter) (QĐ-11) | 10-phi-chuc-nang |
| SDC-10-06 | AC-88 | Sổ chưa có bản ghi nhập tay, Excel, rà soát: kịch bản lùi gỡ được bảng và cột mới, hệ thống cũ chạy lại bình thường | có | PASS (adapter) (QĐ-11) | 10-phi-chuc-nang |
| SDC-10-07 | AC-89 | Ở bề rộng 1366 px với dữ liệu dài: không cuộn ngang ngoài bảng, không ô nào đè nhau, tiêu đề cột còn thấy | có | PASS | 10-phi-chuc-nang |
| SDC-10-08 | AC-88 | Sổ đã có bản ghi nhập tay, Excel hoặc rà soát: kịch bản lùi từ chối chạy; đường lùi là xuất Excel đầy đủ rồi tắt công tắc, dữ liệu giữ nguyên | có | PASS (adapter) (QĐ-11) | 10-phi-chuc-nang |
| SDC-10-09 | AC-118 | Mã bản ghi cấp từ bộ đếm riêng theo (sổ, năm QĐ): 20 lệnh tạo đồng thời ra 20 mã khác nhau, mã đã xoá không cấp lại, dãy số của văn bản khác không đổi | có | PASS; bước chưa chạy (HTTP): bước 5 (số kế tiếp của loại văn bản khác, Đơn thư mới) | khối tầng sâu: db_assert; 10-phi-chuc-nang |
| SDC-11-01 | AC-R01 | Báo cáo TĐC, Phụ lục 1–6 và gói báo cáo tháng cho cùng số liệu trước và sau khi triển khai cộng nạp dữ liệu cũ | có | PASS (adapter) · cơ sở: PASS | regression: true — /reports/tdac (vụ án, vụ việc), Phụ lục 1–6 và gói báo cáo tháng; Lượt đường cơ sở 11/12/2026 chụp Báo cáo TĐC và Phụ lục 1–6, chưa chụp gói báo cáo tháng; phải chụp bổ sung trước khi triển khai.; 11-hoi-quy |
| SDC-11-02 | AC-R01 | Báo cáo TĐC nhóm theo lý do: mỗi lý do một nhóm, hồ sơ có hai lý do được đếm ở cả hai nhóm | có | PASS | 11-hoi-quy |
| SDC-11-03 | AC-R02 | Đổi trạng thái Vụ việc không liên quan TĐC hoạt động như trước | có | chưa chạy (không chạy được qua HTTP: xem ket-qua/classification.json) · cơ sở: FAIL (đường cơ sở) → kịch bản đã sửa theo hiện trạng | regression: true — PATCH /incidents/:id/status (các đích ngoài TĐC), POST /incidents/:id/prosecute và nút đổi trạng thái trên màn Vụ việc; Lượt đường cơ sở 11/12/2026 cho thấy đích "chuyển vụ án" không đi qua `PATCH /incidents/:id/status` (bị từ chối, Vụ việc giữ trạng thái) mà chỉ qua `POST /incidents/:id/prosecute`; chuỗi 4 đã sửa theo đó, kết quả đường cơ sở ghi ở UAT-COVERAGE là của lời kịch bản trước khi sửa.; 11-hoi-quy |
| SDC-11-04 | AC-R03 | `PATCH /incidents/:id/status` sang Tạm đình chỉ với thân yêu cầu cũ vẫn thành công, kể cả khi thân không có căn cứ | có | chưa chạy (không chạy được qua HTTP: xem ket-qua/classification.json) · cơ sở: FAIL (đường cơ sở) → kịch bản đã sửa theo hiện trạng | regression: true — PATCH /incidents/:id/status → Tạm đình chỉ; Lời kịch bản đã sửa theo quyết định F5 (API này không bắt buộc căn cứ). Kết quả đường cơ sở ghi ở UAT-COVERAGE là của lời cũ, vốn đòi từ chối thân thiếu căn cứ; lượt ấy đã đo đúng điều lời mới nêu (thân thiếu căn cứ thành công), cần chạy lại để ghi nhận.; 11-hoi-quy |
| SDC-11-05 | AC-R03 | Từ Tạm đình chỉ, `PATCH /incidents/:id/status` sang "Phục hồi nguồn tin" với thân cũ vẫn thành công; đường ra ngoài ba đích bị từ chối | có | chưa chạy (không chạy được qua HTTP: xem ket-qua/classification.json) · cơ sở: PASS | regression: true — PATCH /incidents/:id/status → Phục hồi nguồn tin; → trạng thái ngoài bảng chuyển; 11-hoi-quy |
| SDC-11-06 | AC-R03 | Sau triển khai: API cũ sang Tạm đình chỉ tạo bản ghi sổ mang cờ "Thiếu thông tin"; API cũ sang Phục hồi nguồn tin đóng bản ghi và đưa Vụ việc về trạng thái trước | có | chưa chạy (không chạy được qua HTTP: xem ket-qua/classification.json) · cơ sở: FAIL (đường cơ sở) | 11-hoi-quy |
| SDC-11-07 | AC-R04 | Hành động pháp lý Vụ án không thuộc nhóm TĐC/ĐC/phục hồi: trình, duyệt, thực thi, từ chối không đổi | có | PASS (adapter) · cơ sở: PASS | regression: true — POST /cases/:id/actions và các bước submit, review, execute của một hành động ngoài nhóm SUSPEND_*, DISCONTINUE_* (kể cả DISCONTINUE_SUSPENDED), RESTORE_* (kể cả RESTORE_DISCONTINUED), REVIEW_EXPIRY; 11-hoi-quy |
| SDC-11-08 | AC-R05 | Thẻ "Tạm đình chỉ" ở danh sách Vụ việc và thẻ "Tạm đình chỉ", "Đình chỉ" ở danh sách Vụ án không đổi số | có | PASS (adapter) · cơ sở: PASS | regression: true — thẻ thống kê của danh sách Vụ việc (nhóm tạm đình chỉ) và danh sách Vụ án (Tạm đình chỉ, Đình chỉ); 11-hoi-quy |
| SDC-11-09 | AC-R06 | Tab "Vụ việc TĐC" và "Vụ án TĐC" trong form Vụ án vẫn mở và hiện dữ liệu | có | PASS · cơ sở: PASS | regression: true — form Vụ án: tab "Vụ việc TĐC", "Vụ án TĐC"; 11-hoi-quy |
| SDC-11-10 | AC-R06 | Sau triển khai: các ô do sổ ghi trong hai tab TĐC của form Vụ án thành chỉ đọc kèm liên kết tới sổ | có | PASS (adapter) | 11-hoi-quy |
| SDC-11-11 | AC-R07 | Hồ sơ tạm đình chỉ vẫn dừng đồng hồ quy trình; phục hồi thì hạn bước dời đúng thời gian dừng | có | PASS (adapter) (QĐ-11) · cơ sở: KHÔNG CHẠY | regression: true — đồng hồ quy trình xử lý (dừng khi TĐC, dời hạn khi mở lại) qua PATCH /incidents/:id/status; 11-hoi-quy |
| SDC-11-12 | AC-R08 | Bộ nhắc hạn không nhắc hồ sơ đang tạm đình chỉ | có | chưa chạy (không chạy được qua HTTP: xem ket-qua/classification.json) · cơ sở: PASS | regression: true — bộ nhắc hạn hằng ngày (scheduler) và chuông nhắc hạn; 11-hoi-quy |
| SDC-11-13 | AC-R08 | Hồ sơ tạm đình chỉ không bị tính là đã kết thúc ở các màn đếm hồ sơ | có | PASS (adapter) · cơ sở: PASS | regression: true — thẻ thống kê của danh sách Vụ việc, Vụ án, bảng điều khiển trang chủ và bảng chỉ tiêu /kpi; Lượt đường cơ sở 11/12/2026 đo thẻ thống kê và `/kpi`, chưa đo bảng điều khiển trang chủ; phải chụp bổ sung trước khi triển khai.; 11-hoi-quy |
| SDC-11-14 | AC-R09 | Chuyển Vụ việc → Vụ án, Đơn thư → Vụ án, Đơn thư → Vụ việc không đổi; gửi trùng không tạo hai hồ sơ | có | PASS (adapter) · cơ sở: PASS | regression: true — POST /incidents/:id/prosecute; chuyển Đơn thư → Vụ án; chuyển Đơn thư → Vụ việc; 11-hoi-quy |
| SDC-11-15 | AC-R10 | Nhập Excel phường/xã phụ trách của Tổ không đổi | có | PASS (adapter) · cơ sở: PASS | regression: true — nhập Excel phường/xã phụ trách (xem trước → xác nhận) ở màn quản lý Tổ; 11-hoi-quy |
| SDC-11-16 | AC-R11 | Phạm vi dữ liệu Đơn thư, Vụ việc, Vụ án, Hồ sơ phân công của mọi tài khoản không đổi | có | PASS (adapter) · cơ sở: PASS | regression: true — phạm vi dữ liệu ở bốn danh sách: Đơn thư, Vụ việc, Vụ án, Hồ sơ phân công; 11-hoi-quy |
| SDC-11-17 | AC-R12 | Phân công ĐTV (đơn và hàng loạt) cho Vụ việc không ở Tạm đình chỉ: Vụ việc sang Đang xác minh, giống trước triển khai | có | chưa chạy (không chạy được qua HTTP: xem ket-qua/classification.json) | regression: true — PATCH /incidents/:id/assign (phân công đơn) và POST /incidents/bulk-assign (phân công hàng loạt); 11-hoi-quy |
| SDC-11-18 | AC-R12 | Sau triển khai: phân công ĐTV (đơn và hàng loạt) cho Vụ việc đang Tạm đình chỉ chỉ đổi ĐTV; Vụ việc vẫn Tạm đình chỉ, bản ghi sổ vẫn hiệu lực, lịch sử không có dòng mới | có | chưa chạy (không chạy được qua HTTP: xem ket-qua/classification.json) | regression: true — PATCH /incidents/:id/assign và POST /incidents/bulk-assign với Vụ việc đang Tạm đình chỉ (thay đổi có chủ đích ghi ở mục 14: trước triển khai Vụ việc bị đưa sang Đang xác minh, nên nửa này chỉ chạy sau triển khai); 11-hoi-quy |
| SDC-11-19 | AC-R06 | Sau triển khai: các ô TĐC, phục hồi, thời hiệu trong form Vụ việc vẫn hiện dữ liệu, thành chỉ đọc kèm liên kết tới sổ; ô khác lưu được | có | PASS | 11-hoi-quy |
| SDC-12-01 | AC-51, AC-52, AC-07, AC-32, AC-37, AC-13, AC-16, J-01 | J-01 Cán bộ quản lý hồ sơ: từ chuông Đỏ tới rà soát, phục hồi và nhập dở một bản ghi giấy cũ | có | PASS (adapter) | 12-hanh-trinh |
| SDC-12-02 | AC-59, AC-60, AC-99, AC-61, AC-62, AC-67, AC-68, AC-65, J-02 | J-02 Tổ trưởng nhập sổ cũ: tệp 300 dòng có lỗi và trùng, sửa, nhập, gắn hồ sơ gốc, xem lịch sử nhập | có | PASS (adapter) | 12-hanh-trinh |
| SDC-12-03 | AC-04, AC-54, AC-53, AC-08, J-03 | J-03 Tổ trưởng theo dõi: xử lý 12 bản ghi quá kỳ rà soát hàng loạt rồi xuất danh sách sắp hết thời hiệu | có | PASS | 12-hanh-trinh |
| SDC-12-04 | AC-22, AC-23, AC-24, AC-32, AC-34, AC-31, AC-30, J-04 | J-04 Điều tra viên Vụ việc: tạm đình chỉ, hai tháng sau phục hồi, rồi tạm đình chỉ lần hai | có | PASS (adapter) | 12-hanh-trinh |
| SDC-12-05 | AC-27, AC-98, AC-92, AC-112, AC-36, AC-35, AC-43, AC-91, AC-30, J-05 | J-05 ĐTV và người duyệt Vụ án: tạm đình chỉ có duyệt, đình chỉ khi đang tạm đình chỉ, phục hồi từ Sổ đình chỉ; vụ khác hết thời hiệu thì ghi nhận, đình chỉ và không còn phục hồi được | có | PASS | 12-hanh-trinh |
| SDC-12-06 | AC-55, AC-49, AC-77, AC-82, AC-72, J-06 | J-06 Quản trị: đổi ngưỡng, thêm giá trị danh mục, gán mẫu quyền, tra cứu quyền, chạy thử công cụ nạp, xoá kèm dữ liệu | có | PASS (adapter) | 12-hanh-trinh |

# UAT coverage — đơn vị xử lý, lịch sử kết quả, quyền dữ liệu, liên hệ hồ sơ phân công (31/12/2026)

Nguồn: `docs/spec/SPEC.md`; kịch bản: `uat/approved/`. Tài liệu của lượt Sổ TĐC/ĐC ở trên đã chuyển sang `uat/archive/so-tdc/approved/`.

| Mã kịch bản | AC | Mô tả | Đã viết | Kết quả | Ghi chú |
| --- | --- | --- | --- | --- | --- |
| DVX-01-01 | AC-01 | Giao đơn cho Tổ công tác Số 7 thì cả bốn tài khoản của tổ thấy và mở được đơn | có | đạt (31/12, 16:11–16:55) | 01-pham-vi-don-thu |
| DVX-01-02 | AC-02 | Tên đơn vị viết khác vẫn nối đúng; tên ngoài không nối ai | có | đạt (31/12, 16:11–16:55) | 01-pham-vi-don-thu |
| DVX-01-03 | AC-03 | Đơn vị không tới được đơn của đơn vị khác bằng bất kỳ đường nào | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: access; 01-pham-vi-don-thu |
| DVX-01-04 | AC-04 | Đơn do một người của đơn vị tạo thì cả đơn vị thấy và sửa được | có | đạt (31/12, 16:11–16:55) | 01-pham-vi-don-thu |
| DVX-01-05 | AC-05 | Đơn cũ chưa phân đơn vị chỉ ADMIN thấy | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: access; 01-pham-vi-don-thu |
| DVX-01-06 | AC-06 | Chuyển đơn từ Tổ 7 sang Tổ 8 kèm lịch sử | có | đạt (31/12, 16:11–16:55) | 01-pham-vi-don-thu |
| DVX-01-07 | AC-07 | Đơn được giao: máy chủ từ chối mọi thao tác ngoài nhập kết quả | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: access; 01-pham-vi-don-thu |
| DVX-01-08 | AC-08 | Đơn tự tạo: đơn vị sửa đủ ô, chuyển đổi và xoá được; Tổ 10 thì không | có | đạt (31/12, 16:11–16:55) | 01-pham-vi-don-thu |
| DVX-01-09 | AC-09 | Nút trên danh sách và form đúng với từng đơn | có | đạt (31/12, 16:11–16:55) | 01-pham-vi-don-thu |
| DVX-01-10 | AC-10 | Không giả được đơn vị tạo | có | đạt (31/12, 16:11–16:55) | 01-pham-vi-don-thu |
| DVX-01-11 | AC-11 | Gộp đơn vị thì đơn theo sang đơn vị đích | có | đạt ở máy chủ/dòng lệnh; màn hình chưa đi hết | 01-pham-vi-don-thu |
| DVX-01-12 | AC-55 | Lưu lại đơn cũ ghi BCH Đội 4 không làm mất đơn vị | có | đạt (31/12, 16:11–16:55) | 01-pham-vi-don-thu |
| DVX-01-14 | AC-65 | Không lưu được mẫu quyền cho sửa rộng hơn xem | có | đạt (31/12, 16:11–16:55) | 01-pham-vi-don-thu |
| DVX-01-13 | AC-56 | Đơn cũ giao Tổ 7, nay chọn Tổ 8 | có | đạt (31/12, 16:11–16:55) | 01-pham-vi-don-thu |
| DVX-02-01 | AC-12, AC-13 | Nhập kết quả hai lần, lịch sử giữ đủ và cột hiện lần mới nhất | có | đạt (31/12, 16:11–16:55) | 02-lich-su-ket-qua |
| DVX-02-02 | AC-14 | Ô trống và giới hạn độ dài | có | đạt (31/12, 16:11–16:55) | 02-lich-su-ket-qua |
| DVX-02-03 | AC-15 | Không ai sửa, xoá được một lần báo cáo | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: db_assert; 02-lich-su-ket-qua |
| DVX-02-04 | AC-16 | Hai người lưu cùng lúc; bấm đúp không nhân đôi | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: idempotency; 02-lich-su-ket-qua |
| DVX-02-05 | AC-17 | Sửa kết quả trong form thêm đúng một dòng | có | đạt (31/12, 16:11–16:55) | 02-lich-su-ket-qua |
| DVX-02-06 | AC-18 | Xoá trắng kết quả trong form bị từ chối | có | đạt (31/12, 16:11–16:55) | 02-lich-su-ket-qua |
| DVX-02-07 | AC-19 | Kết quả cũ thành dòng đầu, không bịa giờ | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: db_assert; 02-lich-su-ket-qua |
| DVX-02-08 | AC-20 | Lỗi khi lưu không làm mất chữ đã gõ | có | đạt (31/12, 16:11–16:55) | cần gieo lỗi / giả lập; 02-lich-su-ket-qua |
| DVX-02-09 | AC-21 | Tệp kết quả: thêm được, chỉ xoá tệp của mình | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: access; 02-lich-su-ket-qua |
| DVX-02-10 | AC-22 | Người chỉ được xem không nhập được | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: access; 02-lich-su-ket-qua |
| DVX-02-11 | AC-23 | Lịch sử dài tải theo trang | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: perf_budget; 02-lich-su-ket-qua |
| DVX-02-12 | AC-59 | Đơn đã xoá và đơn đã chuyển vụ việc | có | đạt (31/12, 16:11–16:55) | 02-lich-su-ket-qua |
| DVX-02-13 | AC-60 | Lưu form khi đơn vị vừa báo cáo | có | đạt (31/12, 16:11–16:55) | 02-lich-su-ket-qua |
| DVX-02-14 | AC-63 | Cập nhật từ hệ cũ và chép đơn không làm hỏng kết quả | có | đạt (31/12, 16:11–16:55) | cần gieo lỗi / giả lập; 02-lich-su-ket-qua |
| DVX-02-15 | AC-64 | Đối soát lịch sử sau deploy | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: db_assert; 02-lich-su-ket-qua |
| DVX-03-01 | AC-24 | Cột Thời điểm báo cáo đứng ngay sau cột kết quả, kể cả với người đã tuỳ chỉnh cột | có | đạt (31/12, 16:11–16:55) | 03-cot-thoi-diem |
| DVX-03-02 | AC-25 | Sắp xếp theo thời điểm báo cáo | có | đạt (31/12, 16:11–16:55) | 03-cot-thoi-diem |
| DVX-03-03 | AC-26 | Tìm theo ngày báo cáo đúng ở sát nửa đêm | có | đạt (31/12, 16:11–16:55) | 03-cot-thoi-diem |
| DVX-03-04 | AC-27 | Excel danh sách có cột mới, giá trị trùng màn hình | có | đạt (31/12, 16:11–16:55) | 03-cot-thoi-diem |
| DVX-04-01 | AC-28 | Cấp Xem Đội 4: thấy trong 5 giây, không có nút ghi | có | đạt (31/12, 16:11–16:55) | 04-quyen-du-lieu |
| DVX-04-02 | AC-29 | Cấp Cập nhật Đội 4: đúng bằng quyền thành viên | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: access; 04-quyen-du-lieu |
| DVX-04-03 | AC-30 | Quyền cấp áp cho Vụ việc, Vụ án | có | đạt (31/12, 16:11–16:55) | 04-quyen-du-lieu |
| DVX-04-04 | AC-31 | Danh sách đơn vị đúng người đúng loại; máy chủ chặn mã bị cấm | có | đạt (31/12, 16:11–16:55) | 04-quyen-du-lieu |
| DVX-04-05 | AC-32 | Chọn tất cả và quan hệ hai ô | có | đạt (31/12, 16:11–16:55) | 04-quyen-du-lieu |
| DVX-04-06 | AC-33 | Bỏ hết quyền thì về phạm vi ban đầu | có | đạt (31/12, 16:11–16:55) | 04-quyen-du-lieu |
| DVX-04-07 | AC-34 | Hai quản trị cùng sửa | có | đạt (31/12, 16:11–16:55) | 04-quyen-du-lieu |
| DVX-04-08 | AC-35 | Chỉ quản trị dùng được; mở cho ADMIN chỉ có lời giải thích | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: access; 04-quyen-du-lieu |
| DVX-04-09 | AC-61 | Đơn vị ngừng hoạt động thì quyền cấp hết hiệu lực | có | đạt (31/12, 16:11–16:55) | 04-quyen-du-lieu |
| DVX-05-01 | AC-36 | Chạy thử công cụ nạp đơn vị không ghi gì | có | đạt (31/12, 16:11–16:55) | 05-cong-cu |
| DVX-05-02 | AC-37 | Biến thể tên nối đúng, tên mơ hồ để lại, chạy lại không đổi | có | đạt (31/12, 16:11–16:55) | 05-cong-cu |
| DVX-05-03 | AC-38 | Hoàn tác lô nạp đơn vị | có | đạt (31/12, 16:11–16:55) | 05-cong-cu |
| DVX-05-04 | AC-39 | Đơn vị tạo của đơn cũ | có | đạt (31/12, 16:11–16:55) | 05-cong-cu |
| DVX-05-05 | AC-40 | Đủ 68 tài khoản đúng tên; chạy lại không tạo thêm, không đổi mật khẩu | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: db_assert; 05-cong-cu |
| DVX-05-06 | AC-41 | Đăng nhập được bằng mật khẩu trong Excel và bị buộc đổi | có | đạt ở máy chủ/dòng lệnh; màn hình chưa đi hết | 05-cong-cu |
| DVX-05-07 | AC-42 | Tệp tổng và 17 tệp riêng | có | đạt (31/12, 16:11–16:55) | 05-cong-cu |
| DVX-05-08 | AC-43 | Mật khẩu không lọt ra ngoài Excel | có | đạt (31/12, 16:11–16:55) | 05-cong-cu |
| DVX-05-09 | AC-44 | Cờ điều phối tắt, khoá riêng của Tổ 10 còn | có | đạt ở máy chủ/dòng lệnh; màn hình chưa đi hết | 05-cong-cu |
| DVX-05-10 | AC-45 | Hoàn tác lô tài khoản | có | đạt (31/12, 16:11–16:55) | 05-cong-cu |
| DVX-05-11 | AC-57 | Thứ tự hai công cụ được máy ép | có | đạt (31/12, 16:11–16:55) | 05-cong-cu |
| DVX-05-12 | AC-58 | Mẫu mới chỉ đổi phần Đơn thư | có | đạt (31/12, 16:11–16:55) | 05-cong-cu |
| DVX-05-13 | AC-62 | Tài khoản bị khoá và tên trùng | có | đạt (31/12, 16:11–16:55) | 05-cong-cu |
| DVX-06-01 | AC-46 | Form có bốn ô liên hệ, bỏ trống vẫn trình được | có | đạt (31/12, 16:11–16:55) | 06-ho-so-phan-cong |
| DVX-06-02 | AC-47 | Kiểm dạng số điện thoại | có | đạt (31/12, 16:11–16:55) | 06-ho-so-phan-cong |
| DVX-06-03 | AC-48 | Cập nhật liên hệ sau duyệt không đụng quyết định | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: access; 06-ho-so-phan-cong |
| DVX-06-04 | AC-49 | Hồ sơ Đã trình chưa sửa liên hệ được | có | đạt (31/12, 16:11–16:55) | 06-ho-so-phan-cong |
| DVX-06-05 | AC-50 | Liên hệ hiện ở chi tiết, lịch sử lần trình và Excel | có | đạt (31/12, 16:11–16:55) | 06-ho-so-phan-cong |
| DVX-06-06 | AC-51 | Hai người cùng cập nhật liên hệ | có | đạt (31/12, 16:11–16:55) | 06-ho-so-phan-cong |
| DVX-07-01 | AC-52 | Mỗi thao tác một dòng nhật ký, không lộ nội dung | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: audit_assert; 07-nhat-ky-phi-chuc-nang |
| DVX-07-02 | AC-53 | Tốc độ trên 51.000 đơn | có | đạt (31/12, 16:11–16:55) | khối tầng sâu: perf_budget; 07-nhat-ky-phi-chuc-nang |
| DVX-07-03 | AC-54 | Migration nhanh và lùi được | có | đạt (31/12, 16:11–16:55) | 07-nhat-ky-phi-chuc-nang |
| DVX-08-01 | AC-R01 | Tổ của Đội 1 vẫn tạo và sửa đủ ô | có | đạt (31/12, 16:11–16:55) | regression: true — POST/PUT /petitions; 08-hoi-quy |
| DVX-08-02 | AC-R02 | ADMIN thấy và sửa mọi đơn | có | đạt (31/12, 16:11–16:55) | regression: true — GET/PUT /petitions; 08-hoi-quy |
| DVX-08-03 | AC-R03 | Đơn vị vẫn thấy và sửa Vụ việc, Vụ án của mình | có | đạt (31/12, 16:11–16:55) | regression: true — GET/PUT /incidents, /cases; 08-hoi-quy |
| DVX-08-04 | AC-R04 | Danh sách Đơn thư cho cùng kết quả với ADMIN | có | đạt (31/12, 16:11–16:55) | regression: true — GET /petitions, /petitions/stats, /petitions/export/danh-sach; 08-hoi-quy |
| DVX-08-05 | AC-R05 | Popup kết quả của Vụ việc như cũ | có | đạt (31/12, 16:11–16:55) | regression: true — PATCH kết quả Vụ việc; 08-hoi-quy |
| DVX-08-06 | AC-R06 | Hồ sơ phân công không có liên hệ chạy như cũ | có | đạt (31/12, 16:11–16:55) | regression: true — /ward-assignments: nháp, trình, duyệt, phiếu; 08-hoi-quy |
| DVX-08-07 | AC-R07 | Phiếu in Đơn thư lấy đúng đơn vị và kết quả | có | đạt (31/12, 16:11–16:55) | regression: true — POST /petitions/:id/export-documents; 08-hoi-quy |
| DVX-08-08 | AC-R08 | API cấp quyền từng dòng vẫn chạy | có | đạt (31/12, 16:11–16:55) | regression: true — GET/POST/DELETE /admin/data-grants; 08-hoi-quy |
| DVX-08-09 | AC-R09 | Đơn vị nêu ở bước quy trình mở xem được đơn | có | đạt (31/12, 16:11–16:55) | regression: true — GET /petitions/:id qua bước quy trình; 08-hoi-quy |
| DVX-08-10 | AC-R10 | Tệp đơn thư với người sửa được đơn | có | đạt (31/12, 16:11–16:55) | regression: true — POST/GET/DELETE /documents; 08-hoi-quy |
| DVX-09-01 | AC-01, AC-09, AC-12, AC-20, AC-21, AC-26, AC-41, J-01 | J-01 Một ngày của cán bộ Tổ công tác Số 7 | có | đạt (31/12, 16:11–16:55) | 09-hanh-trinh |
| DVX-09-02 | AC-06, AC-13, AC-24, AC-27, J-02 | J-02 Đội 1 giao đơn, theo dõi và chuyển đơn vị | có | đạt (31/12, 16:11–16:55) | 09-hanh-trinh |
| DVX-09-03 | AC-28, AC-29, AC-32, AC-33, AC-52, J-03 | J-03 Quản trị cấp rồi hạ quyền dữ liệu | có | đạt (31/12, 16:11–16:55) | 09-hanh-trinh |
| DVX-09-04 | AC-46, AC-48, AC-50, J-04 | J-04 Phường trình hồ sơ, PC02 duyệt, phường bổ sung người giải quyết | có | đạt (31/12, 16:11–16:55) | 09-hanh-trinh |
| DVX-09-05 | AC-04, AC-07, AC-08, AC-12, J-05 | J-05 Trưởng Đội 4 quản đơn của đội | có | đạt (31/12, 16:11–16:55) | 09-hanh-trinh |
| DVX-BS-01 | BH-25 | Đơn vị được báo chuông khi nhận đơn | có | đạt (31/12, 16:11–16:55) | uat/added, chạy trên bản sao tại máy 31/12/2026 |
| DVX-BS-02 | BH-25 | Bên gửi được báo khi có kết quả; quản trị tắt được | có | đạt (31/12, 16:11–16:55) | uat/added, chạy trên bản sao tại máy 31/12/2026 |
| DVX-BS-03 | BH-23, BH-25 | Lọc đơn chưa và đã báo cáo; ô trên trang chủ bằng danh sách của nó | có | đạt (31/12, 16:11–16:55) | uat/added, chạy trên bản sao tại máy 31/12/2026 |
| DVX-BS-04 | Yêu cầu 31/12 | 17 đơn vị nhập Hồ sơ phân công phường/xã | có | đạt (31/12, 16:11–16:55) | uat/added, chạy trên bản sao tại máy 31/12/2026 |
| DVX-BS-05 | Yêu cầu 31/12 | Chỉ Tổ 2 – Đội 1 xem và cập nhật mọi đơn vị | có | đạt (31/12, 16:11–16:55) | uat/added, chạy trên bản sao tại máy 31/12/2026 |
| DVX-BS-06 | BH-60 | Chữ đầu tiên gõ vào form Vụ việc, Vụ án mới không mất | có | đạt (31/12, 16:11–16:55) | uat/added |
| DVX-BS-07 | BH-61 | Đơn chuyển sang đơn vị khác chờ đơn vị mới báo cáo | có | đạt (31/12, 16:11–16:55) | uat/added |
| DVX-BS-08 | BH-62 | 17 đơn vị tự đổi được mật khẩu; bàn nhập dùng chung thì không | có | đạt (31/12, 16:11–16:55) | uat/added |
| DVX-BS-09 | BH-126 | Người của đơn vị chọn được cán bộ ở ba form; tải hỏng thì báo | có | đạt (31/12, 21:55–22:12) | uat/added |
| DVX-BS-10 | BH-127 | Gõ đúng tên mục rồi Enter hoặc Tab là chọn | có | đạt (31/12, 21:55–22:12) | uat/added |
| DVX-BS-11 | BH-128 | Gia hạn nhầm năm bị chặn; rút được gia hạn | có | đạt (31/12, 21:55–22:12) | uat/added |
| DVX-BS-12 | BH-148 | Phân công lại thì tổ mới xử lý và nợ báo cáo | có | đạt (31/12, 21:55–22:12) | uat/added |
| DVX-BS-13 | BH-149 | Gộp đơn vị giữ kết quả đã báo cáo | có | đạt (31/12, 21:55–22:12) | uat/added |
| DVX-BS-14 | BH-150 | Chỉ đổi ô chọn tự dựng rồi rời form thì được hỏi | có | đạt (31/12, 21:55–22:12) | uat/added |
| DVX-BS-15 | BH-63 | Chuyển nhầm đơn thành Vụ việc, Vụ án rồi hoàn tác, chuyển lại | có | đạt (01/01, 07:50–07:56) | uat/added |
| DVX-BS-16 | BH-63 | Khi nào không hoàn tác được: người khác, đã có dữ liệu, quá hạn | có | đạt (01/01, 07:50–07:56) | uat/added |
