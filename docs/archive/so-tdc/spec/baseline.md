# Đường cơ sở (baseline) — Sổ Tạm đình chỉ / Đình chỉ

Lượt chạy **chỉ báo cáo**: không sửa mã sản phẩm, không sửa kịch bản, không chạm production. Kết quả mong đợi lấy từ
`uat/approved/*/uat.json`, `docs/spec/SPEC.md` mục 5.11 (AC-R01..AC-R11) và `docs/spec/as-is.md` (H1..H10), không lấy từ mã nguồn.

| Mục | Giá trị |
| --- | --- |
| Ngày chạy | 11/12/2026, 12:50–13:00 (giờ Việt Nam) — trùng ngày chuẩn của bộ mẫu |
| Commit | `3592f5d2`, nhánh `feat/suspension-register` (= `main` + tài liệu) |
| Máy chủ thử | backend build từ commit trên (`/health` báo 0.74.0.0), `127.0.0.1:3927`; riêng SDC-11-09: backend `127.0.0.1:3000` + vite `127.0.0.1:5173` |
| CSDL | `pc02_uat_so_tdc` (PostgreSQL 18, `127.0.0.1:5433`), dựng mới trước lượt chạy |
| Công tắc | Như production theo as-is.md: `CASE_GOVERNANCE_V1` bật, `processing_flow*` bật; thêm `ward-assignments` bật |
| Tài khoản | 8 tài khoản của bộ mẫu (cb1, cb2, tt1, tt2, ld, qt, kq, ht) + 2 tài khoản phụ; dùng một lần, mật khẩu sinh ngẫu nhiên, đã khoá sau lượt chạy |
| Bộ chạy | `uat/run/so-tdc-baseline/` (`baseline.cjs`, `web/tabs.cjs`, `lib.cjs`, `setup.cjs`, `prepare-db.sh`) |
| Bằng chứng | `uat/run/so-tdc-baseline/results/`: `console.txt`, `results.json`, `request-response-log.json`, `snapshot.json` (bản chụp đối chứng), `screens/*.png` |

## Lệnh đã chạy

```bash
# 1. CSDL mới + seed (drop/create đúng một CSDL pc02_uat_so_tdc)
bash uat/run/so-tdc-baseline/prepare-db.sh
# 2. Build và chạy backend
cd backend && NODE_OPTIONS=--max-old-space-size=8192 npm run build
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc PORT=3927 THROTTLE_DISABLE=true \
  FEATURE_FLAG_CACHE_TTL_MS=1000 NODE_ENV=development node dist/src/main.js
# 3. Lượt API (12 kịch bản hồi quy + 11 kịch bản mẫu của tính năng mới + 2 chứng âm)
E2E_DB=postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc E2E_BASE=http://127.0.0.1:3927/api/v1 \
  node uat/run/so-tdc-baseline/baseline.cjs
# 4. Lượt trên màn hình cho SDC-11-09 (backend thứ hai ở PORT=3000, `npx vite --port 5173` trong frontend/)
cd uat/run/so-tdc-baseline/web && npm install && npx playwright install chromium
E2E_DB=<như trên> E2E_BASE=http://127.0.0.1:3000/api/v1 node tabs.cjs
```

`prepare-db.sh` dùng `prisma db push` + `tools/uat-quy-trinh/install-triggers.cjs` thay cho `prisma migrate deploy`, rồi
`db:seed`, `db:seed:features`, `db:seed:crimes`, `db:seed:quyen`, `prisma/seed-document-numbers.ts` (lý do: mục "Quan sát khác", dòng 1).

## Kết quả kịch bản hồi quy (`regression: true`, 13 kịch bản của `uat/approved/11-hoi-quy`)

| Mã | AC | Kết quả | Bằng chứng một dòng |
| --- | --- | --- | --- |
| SDC-11-01 | AC-R01 | PASS | 2 báo cáo TĐC + Phụ lục 1–6 đều trả 200 cho kỳ 01/01–30/11/2026; bản chụp mọi con số (cả kỳ cả năm 2026: "Số ra QĐ TĐC" Vụ việc = 7) nằm ở `snapshot.json` |
| SDC-11-03 | AC-R02 | **FAIL** | (1) tiếp nhận → phân công 200, (2) phân công → giải quyết 200, (3) → không khởi tố 200, mỗi lần thêm 1 dòng lịch sử; **(4) → chuyển vụ án qua `PATCH /incidents/:id/status` bị từ chối 400 `BUSINESS_ACTION_REQUIRED`** |
| SDC-11-04 | AC-R03 | **FAIL** | Thân đủ: 200, số "170/QĐ-TĐC", ngày 10/12/2026, lịch sử Đang xác minh → TĐC. Thiếu số / thiếu ngày / không lý do: 400. **Thiếu căn cứ: 200, Vụ việc sang Tạm đình chỉ** |
| SDC-11-05 | AC-R03 | PASS | Thiếu số+ngày QĐ: 400, vẫn TĐC; thân đủ "06/QĐ-PH": 200, lịch sử TĐC → Phục hồi nguồn tin; đích Đã giải quyết: 400, vẫn TĐC |
| SDC-11-07 | AC-R04 | PASS | Hành động `CONCLUDE_INITIAL`: Vụ án 1 trình → duyệt → thực thi (SUBMITTED → APPROVED → EXECUTED), 1 quyết định, 1 dòng lịch sử; Vụ án 2 bị từ chối (REJECTED), trạng thái, giai đoạn không đổi, 0 quyết định |
| SDC-11-08 | AC-R05 | PASS | Thẻ = dòng tổng khi bấm thẻ, với qt và tt1: Vụ việc TĐC 7 = 7, Vụ án TĐC 1 = 1, Vụ án ĐC 1 = 1 |
| SDC-11-09 | AC-R06 | PASS | Chromium: hai tab mở được, 0 lỗi JavaScript; tab "Vụ án TĐC" hiện đúng số QĐ, ngày 04/04/2026, căn cứ, ngày hết thời hiệu 05/05/2030, lý do bằng chữ (`screens/SDC-11-09-*.png`) |
| SDC-11-11 | AC-R07 | **KHÔNG CHẠY** (trọn) | 3 ý đo được đều đạt bằng đồng hồ thật: đồng hồ dừng khi TĐC, bước không quá hạn, hạn bước dời 60,0 giây cho lần dừng 21–62 giây. Con số của kịch bản (dừng 10 ngày, 20/12 → 30/12/2026) không chạy được: máy chủ không có đường đặt đồng hồ giả |
| SDC-11-12 | AC-R08 | PASS | Chạy bộ nhắc hạn hằng ngày một lần (ngày thật 11/12/2026, hạn 12/12/2026): cb1 nhận 1 nhắc `INCIDENT_DEADLINE_NEAR` cho M, 0 cho N (đang TĐC) |
| SDC-11-13 | AC-R08 | PASS | Tạm đình chỉ W: thẻ "Tạm đình chỉ" 5 → 6; nhóm "Kết quả" 3 → 3; thẻ Vụ án không đổi; trang chủ "đã xử lý" 0 → 0; `/kpi` chỉ tiêu 2 tử số 3 → 3 |
| SDC-11-14 | AC-R09 | PASS | Hai lần khởi tố cùng `requestKey`: 201 + 201, đúng 1 Vụ án, Vụ việc nguồn liên kết Vụ án đó; Đơn thư → Vụ án 201, Đơn thư → Vụ việc 201; Vụ án +2, Vụ việc +1 |
| SDC-11-15 | AC-R10 | PASS | Tệp mẫu tải được; tệp lỗi: 1/4 dòng có lỗi, không cho xác nhận, không ghi; tệp sạch: xác nhận `{added: 3}`; gửi lại mã: 404 `TEAM_WARD_IMPORT_TOKEN_INVALID`, không ghi trùng |
| SDC-11-16 | AC-R11 | PASS | Chế độ ENFORCE như production: 32 con số đọc được, tổ khác mở thẳng bị 403, kq thấy Vụ việc của T10; bản chụp 32 con số ở cả ENFORCE và OFF trong `snapshot.json` |

Ba kịch bản còn lại của thư mục 11 có `regression: false` (hành vi mới): SDC-11-06 nằm trong bảng dưới; SDC-11-02, SDC-11-10 không chạy.

## Mẫu kịch bản của tính năng mới (phải trượt hôm nay)

| Mã | Kết quả | Hiện trạng quan sát được |
| --- | --- | --- |
| SDC-01-01 | FAIL (đường cơ sở) | `GET /stay-register` cho cả hai sổ: 404; menu trên ảnh chụp SDC-11-09 không có nhóm "Tạm đình chỉ – Đình chỉ" |
| SDC-02-08 | FAIL (đường cơ sở) | `POST /stay-register`: 404, không có mã `TDC-2026-…` |
| SDC-03-01 | FAIL (đường cơ sở) | Vụ việc sang TĐC 200 nhưng không có bản ghi sổ: không có bảng sổ nào trong CSDL, câu trả lời không có mã sổ |
| SDC-03-10 | FAIL (đường cơ sở) | `PUT /incidents/:id` với phân loại tội phạm: 400 "property capDoToiPham should not exist"; Vụ việc không có ô này |
| SDC-04-01 | FAIL (đường cơ sở) | Danh sách bản ghi đang hiệu lực và lệnh phục hồi của sổ: 404 |
| SDC-06-01 | FAIL (đường cơ sở) | Tải tệp mẫu của sổ: 404 |
| SDC-06-13 | FAIL (đường cơ sở) | Xem trước nhập Excel của sổ: 404 |
| SDC-08-08 | FAIL (đường cơ sở) | 25 tài nguyên quyền, không có `SuspensionEntry`, `DiscontinuationEntry`; 8 mẫu dựng sẵn, không có "Sổ: cán bộ", "Sổ: tổ trưởng" |
| SDC-08-14 | FAIL (đường cơ sở) | 45 công tắc, không có `stay-register` |
| SDC-09-01 | FAIL (đường cơ sở) | Không có tệp công cụ nạp, không có lệnh npm nào của sổ |
| SDC-11-06 | FAIL (đường cơ sở) | Sau lệnh phục hồi qua API cũ, Vụ việc dừng ở `PHUC_HOI_NGUON_TIN`, không về "Đã phân công" |

Tên route, công tắc, tài nguyên quyền dùng để dò lấy từ `PLAN.md` (SPEC không đặt tên route).

## Tổng

| Nhóm | Số kịch bản | PASS | FAIL | KHÔNG CHẠY |
| --- | --- | --- | --- | --- |
| Hồi quy | 13 | 10 | 2 | 1 |
| Mẫu tính năng mới | 11 | 0 | 11 | 0 |
| Chứng âm (mệnh đề sai, phải đỏ) | 2 | 0 | 2 (đúng như phải có) | 0 |

## Hiện trạng lệch với as-is.md

| Kịch bản | as-is.md / kịch bản nói | Hệ thống hôm nay làm |
| --- | --- | --- |
| SDC-11-03, chuỗi (4) | H1: Vụ việc đổi trạng thái qua `PATCH /incidents/:id/status` theo bảng chuyển; kịch bản ghi chuyển sang "chuyển vụ án" bằng route này là được phép | `PATCH /incidents/:id/status` với `status: DA_CHUYEN_VU_AN` từ Đang xác minh → **400 `BUSINESS_ACTION_REQUIRED`** "Trạng thái này phải được thực hiện qua chức năng nghiệp vụ chuyên biệt (khởi tố, nhập vụ việc hoặc chuyển đơn vị)"; trạng thái vẫn `DANG_XAC_MINH`, 0 dòng lịch sử. Cùng đích qua `POST /incidents/:id/prosecute` → 201, trạng thái `DA_CHUYEN_VU_AN`, lịch sử `DANG_XAC_MINH→DA_CHUYEN_VU_AN` |
| SDC-11-04, thân thiếu căn cứ | H1: vào TĐC bắt buộc số + ngày QĐ, ≥ 1 lý do, **căn cứ**; kịch bản chờ bị từ chối | Thân `{status: TAM_DINH_CHI, decisionNumber, decisionDate, lyDoTamDinhChiVuViec: [1 lý do]}` không có `canCu` → **200**, Vụ việc sang `TAM_DINH_CHI`, `canCuTamDinhChi = null`. Ba thân thiếu khác bị từ chối 400: "Bắt buộc số và ngày quyết định có thật cho nghiệp vụ này" (thiếu số, thiếu ngày), "Bắt buộc lý do tạm đình chỉ" |

## Quan sát khác (không làm kịch bản nào đổi kết quả)

| # | Quan sát |
| --- | --- |
| 1 | `prisma migrate deploy` không dựng được CSDL trống: migration đầu `20260227000000_add_case_metadata` lỗi 42P01 "relation "cases" does not exist" (P3009). Lượt này dùng `prisma db push` + cài trigger như `tools/uat-quy-trinh` |
| 2 | Chế độ quyền OFF (mặc định của CSDL mới, không phải chế độ của production): `GET /ward-assignments` trả **500** cho 7/8 tài khoản, tức mọi tài khoản thuộc một tổ; chỉ qt nhận 200 (Prisma: "Argument `assignedTeamId` is missing"); ở ENFORCE cùng lệnh trả 403 hoặc 200 |
| 3 | Vụ án, Vụ việc sinh từ chuyển Đơn thư không có ngày tiếp nhận nên không hiện ở danh sách kỳ mặc định (tháng này, theo ngày tiếp nhận): dòng tổng Vụ án 3 → 4, Vụ việc 15 → 15 dù CSDL tăng 2 và 1. Đếm theo ngày tạo thì tăng đúng 2 và 1 |
| 4 | Tiếp nhận → Đã phân công đòi số + ngày quyết định (400 khi thiếu); → Không khởi tố đòi `lyDoKhongKhoiTo` |
| 5 | Lần gọi khởi tố thứ hai cùng `requestKey` trả 201 (không phải lỗi), vẫn chỉ một Vụ án |
| 6 | Sau phục hồi qua API cũ, Vụ việc ở `PHUC_HOI_NGUON_TIN` (đối chứng cho SDC-11-06) |

## Giới hạn của lượt chạy

- Không có bản sao production: ba con số 504 / 29 / 0 của SDC-11-08 và số liệu production của SDC-11-01 **không được kiểm**; các kịch bản "so trước/sau" mới chạy nửa "trước", bản chụp nằm ở `snapshot.json`.
- Các bước làm lại trên giao diện của SDC-11-03, SDC-11-07, SDC-11-14 được thay bằng lệnh API tương ứng; chỉ SDC-11-09 chạy trên màn hình.
- Một số trạng thái Vụ án (Đang điều tra, Tạm đình chỉ, Đình chỉ, các ô TĐC cũ) được đặt bằng SQL vì `PUT /cases/:id` bị khoá khi quản trị vụ án bật (H2).
- Đây là đường cơ sở, không phải lượt nghiệm thu: không chạy monkey test, a11y, hiệu năng và các cổng tính kết luận của skill `uat-test-only`.
- Rào không-sửa: sau lượt chạy `git status --short backend frontend .claude` rỗng.
