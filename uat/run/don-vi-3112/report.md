# Báo cáo UAT — Đơn vị xử lý 31/12/2026

Chạy lúc 2026-12-31T06:06:41+07:00 · nguồn ca `uat\run\don-vi-3112\uat-all.json` · kỹ năng `uat-test-only` (chỉ kiểm và báo cáo, không sửa)

```
VERDICT: FAIL
KẾT LUẬN: BÁO CÁO VÔ HIỆU
TỔNG: 79 | PASS: 74 | FAIL: 5 | KHÔNG CHẠY: 0
BUILD: 95c7621100 · URL: — · Playwright — · spec-hash — · rào: VI PHẠM · monkey: KHÔNG CHẠY
FILE: uat/run/don-vi-3112/report.md
```

**Rào không-sửa:** mới bẩn: backend/uploads/documents/1798669384483-b17603ffcb1c85b99d75cf27a8c33ef6.pdf; mới bẩn: backend/uploads/documents/1798669466682-51abd3d88874da74dab1e368d98e8d94.pdf; mới bẩn: backend/uploads/documents/1798669466789-c7df45943c54fabe8041d990d82afdba.pdf; mới bẩn: backend/uploads/documents/1798669467340-b41843d667ba4126f5f26e24288e05ed.pdf; mới bẩn: backend/uploads/documents/1798669603920-e3f1a1332a592033.docx; mới bẩn: backend/uploads/documents/1798669605511-e0ebf1258d2b3a3d.docx; mới bẩn: backend/uploads/documents/1798669606809-f9af757236aec5af.docx; mới bẩn: backend/uploads/documents/1

## Cổng

| Cổng | Tên | Trạng thái | Chi tiết | Hệ quả |
|---|---|---|---|---|
| G0 | Môi trường | HỎNG | thiếu probe.json | NO-RUN |
| G1 | Lớp chạy | HỎNG | api: lớp 'api' có ca kế hoạch nhưng KHÔNG có kết quả nào; e2e: lớp 'e2e' có ca kế hoạch nhưng KHÔNG có kết quả nào | NO-GO |
| G2 | Đường găng P0/P1 | HỎNG | 5/79 ca P0/P1 không đạt: DVX-01-01(KHÔNG ĐẠT), DVX-01-06(KHÔNG ĐẠT), DVX-09-02(KHÔNG ĐẠT), DVX-09-03(KHÔNG ĐẠT), DVX-09-05(KHÔNG ĐẠT) | NO-GO |
| G3 | Độ phủ thực thi | ĐẠT | 79/79 ca đã chạy = 100.0% |  |
| G5 | Hồi quy | KHÔNG ÁP | không có baseline do người chỉ định (kỹ năng không bao giờ tự ghi baseline) |  |
| G8 | Độ bền (monkey) | KHÔNG ĐO ĐƯỢC | không có URL để chạy monkey (bộ ca chỉ có cli) | HẠ TRẦN |
| G9 | Rào không-sửa | HỎNG | mới bẩn: backend/uploads/documents/1798669384483-b17603ffcb1c85b99d75cf27a8c33ef6.pdf; mới bẩn: backend/uploads/documents/1798669466682-51abd3d88874da74dab1e368d98e8d94.pdf; mới bẩn: backend/uploads/documents/1798669466789-c7df45943c54fabe8041d990d82afdba.pdf; mới bẩn: backend/uploads/documents/1798669467340-b41843d667ba4126f5f26e24288e05ed.pdf; mới bẩn: backend/uploads/documents/1798669603920-e3f | BÁO CÁO VÔ HIỆU |
| G10 | Oracle-binding | KHÔNG ĐO ĐƯỢC | thiếu oracle_bind.json — chưa chạy check_oracle_binding.py trước khi đóng băng | HẠ TRẦN |
| G11 | Chứng âm (negative control) | KHÔNG ĐO ĐƯỢC | thiếu canary.json — chưa chạy canary.py verify sau lượt chạy chính | HẠ TRẦN |
| G12 | Bằng chứng đủ | KHÔNG ĐO ĐƯỢC | thiếu evidence.json — chưa chạy check_evidence.py | HẠ TRẦN |
| G13 | Phủ yêu cầu | ĐẠT | 80 yêu cầu đều có ít nhất một ca đã chạy · đối chiếu với ledger `uat/approved/_coverage-ledger.md` |  |
| G14 | Ma trận quyền · IDOR | ĐẠT | 8 ca đều đạt |  |
| G15 | Dữ liệu · Audit · Idempotency · Trạng thái | ĐẠT | 7 ca đều đạt |  |
| G16 | Khả năng tiếp cận (đo được) | KHÔNG ĐO ĐƯỢC | thiếu a11y.json — chưa chạy run_a11y.mjs | HẠ TRẦN |
| G17 | Hiệu năng (ngân sách người đặt) | ĐẠT | 2 ca đều đạt |  |
| G4 | Ngân sách lỗi | CẦN NGƯỜI | ngưỡng S2 cho phép là thoả thuận của người, không có trong hiện vật |  |
| G6 | Phi chức năng | CẦN NGƯỜI | a11y/hiệu năng cần ngân sách do người đặt |  |
| G7 | Ký duyệt | CẦN NGƯỜI | cần người có thẩm quyền ký — AI không bao giờ tự duyệt |  |

## Kết quả theo ca

| Ca | Ưu tiên | Nền tảng | Trạng thái | Lý do / lỗi | Tái hiện | Bằng chứng |
|---|---|---|---|---|---|---|
| DVX-01-01 | P0 | web | KHÔNG ĐẠT | script error: Error: set-up D-01-01 by d1b: 500 DATABASE_ERROR     at make (C:\PC02\pc02-case-management\tools\uat-don-vi\lib.cjs:253:35); chạy lại: đạt, không  |  |  |
| DVX-01-03 | P0 | api | ĐẠT |  |  |  |
| DVX-01-05 | P0 | api | ĐẠT |  |  |  |
| DVX-01-06 | P0 | web | KHÔNG ĐẠT | script error: Error: set-up D-T7-3 by d1b: 500 INTERNAL_ERROR     at make (C:\PC02\pc02-case-management\tools\uat-don-vi\lib.cjs:253:35); chạy lại: đạt, không t |  |  |
| DVX-01-07 | P0 | api | ĐẠT |  |  |  |
| DVX-01-12 | P0 | web | ĐẠT |  |  |  |
| DVX-02-01 | P0 | web | ĐẠT |  |  |  |
| DVX-02-03 | P0 | api | ĐẠT |  |  |  |
| DVX-02-04 | P0 | api | ĐẠT |  |  |  |
| DVX-02-10 | P0 | web | ĐẠT |  |  |  |
| DVX-02-15 | P0 | cli | ĐẠT |  |  |  |
| DVX-04-01 | P0 | web | ĐẠT |  |  |  |
| DVX-04-02 | P0 | web | ĐẠT |  |  |  |
| DVX-04-06 | P0 | web | ĐẠT |  |  |  |
| DVX-04-08 | P0 | web | ĐẠT |  |  |  |
| DVX-05-02 | P0 | cli | ĐẠT |  |  |  |
| DVX-05-05 | P0 | cli | ĐẠT |  |  |  |
| DVX-05-06 | P0 | web | ĐẠT |  |  |  |
| DVX-05-08 | P0 | cli | ĐẠT |  |  |  |
| DVX-05-09 | P0 | web | ĐẠT |  |  |  |
| DVX-05-11 | P0 | cli | ĐẠT |  |  |  |
| DVX-05-12 | P0 | cli | ĐẠT |  |  |  |
| DVX-06-03 | P0 | web | ĐẠT |  |  |  |
| DVX-07-01 | P0 | api | ĐẠT |  |  |  |
| DVX-08-01 | P0 | api | ĐẠT |  |  |  |
| DVX-08-02 | P0 | api | ĐẠT |  |  |  |
| DVX-08-03 | P0 | api | ĐẠT |  |  |  |
| DVX-08-06 | P0 | api | ĐẠT |  |  |  |
| DVX-09-01 | P0 | web | ĐẠT |  |  |  |
| DVX-09-02 | P0 | web | KHÔNG ĐẠT | row has content and report time; chạy lại: đạt, không tái hiện |  |  |
| DVX-09-03 | P0 | web | KHÔNG ĐẠT | log screen shows the row with who did it and the person granted; QR-32 the action is named in Vietnamese; QR-30 the time shown is Vietnam time: undefined, null  |  |  |
| DVX-09-04 | P0 | web | ĐẠT |  |  |  |
| DVX-09-05 | P0 | web | KHÔNG ĐẠT | script error: Error: locator.click: Timeout 8000ms exceeded. getByTestId('o-ket-qua-cmyapzmqb00a2wwm7a6klzpew')[22m at browser-kit.cjs:181     at C:\PC02\pc02- |  |  |
| DVX-01-02 | P1 | api | ĐẠT |  |  |  |
| DVX-01-04 | P1 | web | ĐẠT |  |  |  |
| DVX-01-08 | P1 | web | ĐẠT |  |  |  |
| DVX-01-09 | P1 | web | ĐẠT |  |  |  |
| DVX-01-10 | P1 | api | ĐẠT |  |  |  |
| DVX-01-11 | P1 | web | ĐẠT |  |  |  |
| DVX-01-13 | P1 | api | ĐẠT |  |  |  |
| DVX-01-14 | P1 | web | ĐẠT |  |  |  |
| DVX-02-02 | P1 | web | ĐẠT |  |  |  |
| DVX-02-05 | P1 | web | ĐẠT |  |  |  |
| DVX-02-06 | P1 | web | ĐẠT |  |  |  |
| DVX-02-07 | P1 | api | ĐẠT |  |  |  |
| DVX-02-08 | P1 | web | ĐẠT |  |  |  |
| DVX-02-09 | P1 | api | ĐẠT |  |  |  |
| DVX-02-11 | P1 | web | ĐẠT |  |  |  |
| DVX-02-12 | P1 | api | ĐẠT |  |  |  |
| DVX-02-13 | P1 | web | ĐẠT |  |  |  |
| DVX-02-14 | P1 | cli | ĐẠT |  |  |  |
| DVX-03-01 | P1 | web | ĐẠT |  |  |  |
| DVX-03-02 | P1 | web | ĐẠT |  |  |  |
| DVX-03-03 | P1 | web | ĐẠT |  |  |  |
| DVX-03-04 | P1 | web | ĐẠT |  |  |  |
| DVX-04-03 | P1 | api | ĐẠT |  |  |  |
| DVX-04-04 | P1 | web | ĐẠT |  |  |  |
| DVX-04-05 | P1 | web | ĐẠT |  |  |  |
| DVX-04-07 | P1 | web | ĐẠT |  |  |  |
| DVX-04-09 | P1 | api | ĐẠT |  |  |  |
| DVX-05-01 | P1 | cli | ĐẠT |  |  |  |
| DVX-05-03 | P1 | cli | ĐẠT |  |  |  |
| DVX-05-04 | P1 | cli | ĐẠT |  |  |  |
| DVX-05-07 | P1 | cli | ĐẠT |  |  |  |
| DVX-05-10 | P1 | cli | ĐẠT |  |  |  |
| DVX-05-13 | P1 | cli | ĐẠT |  |  |  |
| DVX-06-01 | P1 | web | ĐẠT |  |  |  |
| DVX-06-02 | P1 | web | ĐẠT |  |  |  |
| DVX-06-04 | P1 | web | ĐẠT |  |  |  |
| DVX-06-05 | P1 | web | ĐẠT |  |  |  |
| DVX-06-06 | P1 | web | ĐẠT |  |  |  |
| DVX-07-02 | P1 | api | ĐẠT |  |  |  |
| DVX-07-03 | P1 | cli | ĐẠT |  |  |  |
| DVX-08-04 | P1 | api | ĐẠT |  |  |  |
| DVX-08-05 | P1 | api | ĐẠT |  |  |  |
| DVX-08-07 | P1 | api | ĐẠT |  |  |  |
| DVX-08-08 | P1 | api | ĐẠT |  |  |  |
| DVX-08-09 | P1 | api | ĐẠT |  |  |  |
| DVX-08-10 | P1 | api | ĐẠT |  |  |  |

---

Kỹ năng này **không** đề xuất cách sửa và **không** sửa gì. Phát hiện được bàn giao cho
người hoặc cho stage `fix` của harness; người có thẩm quyền quyết định ký duyệt (G7).
