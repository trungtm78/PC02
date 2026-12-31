# Báo cáo UAT — don-vi

Chạy lúc 2026-12-31T16:55:30+07:00 · nguồn ca `uat\run\don-vi-3112-3\uat-all.json` · kỹ năng `uat-test-only` (chỉ kiểm và báo cáo, không sửa)

```
VERDICT: FAIL
KẾT LUẬN: NO-GO
TỔNG: 87 | PASS: 47 | FAIL: 0 | KHÔNG CHẠY: 40
BUILD: 13a46ed4b6 · URL: http://127.0.0.1:5180 · Playwright 1.62.1 · spec-hash 22e5e671d59f · rào: git · monkey: web×2
FILE: uat/run/don-vi-3112-3/report.md
```

**Rào không-sửa:** sạch

## Cổng

| Cổng | Tên | Trạng thái | Chi tiết | Hệ quả |
|---|---|---|---|---|
| G0 | Môi trường | ĐẠT | http://127.0.0.1:5180 → HTTP 200 |  |
| G1 | Lớp chạy | ĐẠT | api (64 test), cli (19 test), e2e (38 test), perf (2 test) |  |
| G2 | Đường găng P0/P1 | HỎNG | 40/87 ca P0/P1 không đạt: DVX-01-01(KHÔNG CHẠY), DVX-01-04(KHÔNG CHẠY), DVX-01-06(KHÔNG CHẠY), DVX-01-08(KHÔNG CHẠY), DVX-01-09(KHÔNG CHẠY), DVX-01-11(KHÔNG CHẠY), DVX-01-12(KHÔNG CHẠY), DVX-01-14(KHÔNG CHẠY), DVX-02-01(KHÔNG CHẠY), DVX-02-02(KHÔNG CHẠY), DVX-02-05(KHÔNG CHẠY), DVX-02-06(KHÔNG CHẠY) | NO-GO |
| G3 | Độ phủ thực thi | HỎNG | 47/87 ca đã chạy = 54.0% < 95% | NO-GO |
| G5 | Hồi quy | KHÔNG ÁP | không có baseline do người chỉ định (kỹ năng không bao giờ tự ghi baseline) |  |
| G8 | Độ bền (monkey) | HỎNG | 3 bất thường S1/S2: treo@bước21; treo@bước23; treo@bước42 | NO-GO |
| G9 | Rào không-sửa | ĐẠT | sạch · phương thức git · tệp bị .gitignore cũng nằm trong tầm quét |  |
| G10 | Oracle-binding | KHÔNG ĐO ĐƯỢC | thiếu oracle_bind.json — chưa chạy check_oracle_binding.py trước khi đóng băng | HẠ TRẦN |
| G11 | Chứng âm (negative control) | ĐẠT | cả 3 mệnh đề chắc chắn sai đều đỏ — bộ đo của lượt này có thể bắt lỗi |  |
| G12 | Bằng chứng đủ | HỎNG | 80 ca ĐẠT thiếu bằng chứng: DVX-01-01(screenshot-final), DVX-01-01(trace), DVX-01-04(screenshot-final), DVX-01-04(trace), DVX-01-06(screenshot-final), DVX-01-06(trace), DVX-01-08(screenshot-final), DVX-01-08(trace), DVX-01-09(screenshot-final), DVX-01-09(trace) | NO-GO |
| G13 | Phủ yêu cầu | HỎNG | 41 yêu cầu chỉ được phủ bởi ca KHÔNG CHẠY (phủ trên giấy): AC-01, AC-04, AC-06, AC-08, AC-09, AC-11, AC-12, AC-13 | NO-GO |
| G14 | Ma trận quyền · IDOR | KHÔNG ĐO ĐƯỢC | 4/8 ca không chạy được (thieu-bang-chung) | HẠ TRẦN |
| G15 | Dữ liệu · Audit · Idempotency · Trạng thái | KHÔNG ĐO ĐƯỢC | 1/7 ca không chạy được (thieu-bang-chung) | HẠ TRẦN |
| G16 | Khả năng tiếp cận (đo được) | HỎNG | 11 vi phạm critical/serious: target-size@login, aria-allowed-attr@petitions, target-size@petitions, aria-allowed-attr@new, target-size@new, aria-allowed-attr@new, target-size@new, aria-allowed-attr@new · axe-core bắt ~57% lỗi a11y theo số lượng; chỉ 29,5% tiêu chí WCAG 2.2 tự động hoá được, 60,2% buộc kiểm thủ công — G16 xanh KHÔNG phải là tuyên bố tuân thủ WCAG 2.2 AA | NO-GO |
| G17 | Hiệu năng (ngân sách người đặt) | KHÔNG ĐO ĐƯỢC | 1/2 ca không chạy được (thieu-bang-chung) | HẠ TRẦN |
| G4 | Ngân sách lỗi | CẦN NGƯỜI | ngưỡng S2 cho phép là thoả thuận của người, không có trong hiện vật |  |
| G6 | Phi chức năng | CẦN NGƯỜI | a11y/hiệu năng cần ngân sách do người đặt |  |
| G7 | Ký duyệt | CẦN NGƯỜI | cần người có thẩm quyền ký — AI không bao giờ tự duyệt |  |

## Kết quả theo ca

| Ca | Ưu tiên | Nền tảng | Trạng thái | Lý do / lỗi | Tái hiện | Bằng chứng |
|---|---|---|---|---|---|---|
| DVX-01-01 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-01-03 | P0 | api | ĐẠT |  |  |  |
| DVX-01-05 | P0 | api | ĐẠT |  |  |  |
| DVX-01-06 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-01-07 | P0 | api | ĐẠT |  |  |  |
| DVX-01-12 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-02-01 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-02-03 | P0 | api | ĐẠT |  |  |  |
| DVX-02-04 | P0 | api | ĐẠT |  |  |  |
| DVX-02-10 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-02-15 | P0 | cli | ĐẠT |  |  |  |
| DVX-04-01 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-04-02 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-04-06 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-04-08 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-05-02 | P0 | cli | ĐẠT |  |  |  |
| DVX-05-05 | P0 | cli | ĐẠT |  |  |  |
| DVX-05-06 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-05-08 | P0 | cli | ĐẠT |  |  |  |
| DVX-05-09 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-05-11 | P0 | cli | ĐẠT |  |  |  |
| DVX-05-12 | P0 | cli | ĐẠT |  |  |  |
| DVX-06-03 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-07-01 | P0 | api | ĐẠT |  |  |  |
| DVX-08-01 | P0 | api | ĐẠT |  |  |  |
| DVX-08-02 | P0 | api | ĐẠT |  |  |  |
| DVX-08-03 | P0 | api | ĐẠT |  |  |  |
| DVX-08-06 | P0 | api | ĐẠT |  |  |  |
| DVX-09-01 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-09-02 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-09-03 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-09-04 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-09-05 | P0 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-BS-04 | P0 | api | ĐẠT |  |  |  |
| DVX-BS-05 | P0 | api | ĐẠT |  |  |  |
| DVX-BS-06 | P0 | web | ĐẠT |  |  |  |
| DVX-BS-07 | P0 | api | ĐẠT |  |  |  |
| DVX-BS-08 | P0 | api | ĐẠT |  |  |  |
| DVX-01-02 | P1 | api | ĐẠT |  |  |  |
| DVX-01-04 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-01-08 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-01-09 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-01-10 | P1 | api | ĐẠT |  |  |  |
| DVX-01-11 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-01-13 | P1 | api | ĐẠT |  |  |  |
| DVX-01-14 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-02-02 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-02-05 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-02-06 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-02-07 | P1 | api | ĐẠT |  |  |  |
| DVX-02-08 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-02-09 | P1 | api | ĐẠT |  |  |  |
| DVX-02-11 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-02-12 | P1 | api | ĐẠT |  |  |  |
| DVX-02-13 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-02-14 | P1 | cli | ĐẠT |  |  |  |
| DVX-03-01 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-03-02 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-03-03 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-03-04 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-04-03 | P1 | api | ĐẠT |  |  |  |
| DVX-04-04 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-04-05 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-04-07 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-04-09 | P1 | api | ĐẠT |  |  |  |
| DVX-05-01 | P1 | cli | ĐẠT |  |  |  |
| DVX-05-03 | P1 | cli | ĐẠT |  |  |  |
| DVX-05-04 | P1 | cli | ĐẠT |  |  |  |
| DVX-05-07 | P1 | cli | ĐẠT |  |  |  |
| DVX-05-10 | P1 | cli | ĐẠT |  |  |  |
| DVX-05-13 | P1 | cli | ĐẠT |  |  |  |
| DVX-06-01 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-06-02 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-06-04 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-06-05 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-06-06 | P1 | web | KHÔNG CHẠY | ca báo ĐẠT nhưng thiếu hiện vật đã khai `trace` — không truy ngược được |  |  |
| DVX-07-02 | P1 | api | ĐẠT |  |  |  |
| DVX-07-03 | P1 | cli | ĐẠT |  |  |  |
| DVX-08-04 | P1 | api | ĐẠT |  |  |  |
| DVX-08-05 | P1 | api | ĐẠT |  |  |  |
| DVX-08-07 | P1 | api | ĐẠT |  |  |  |
| DVX-08-08 | P1 | api | ĐẠT |  |  |  |
| DVX-08-09 | P1 | api | ĐẠT |  |  |  |
| DVX-08-10 | P1 | api | ĐẠT |  |  |  |
| DVX-BS-01 | P1 | api | ĐẠT |  |  |  |
| DVX-BS-02 | P1 | api | ĐẠT |  |  |  |
| DVX-BS-03 | P1 | api | ĐẠT |  |  |  |

## Monkey test

- `web-51311.json`: seed 51311 · 97 thao tác · bất thường 6 · tái hiện: `node <skill>/scripts/monkey_web.mjs --url http://127.0.0.1:5180/vu-viec/new --seed 51311 --actions <bước>`
  - S3 **console.error** bước 4 ×2: Failed to load resource: the server responded with a status of 403 (Forbidden) — ảnh `monkey\shots\s51311-b4-console.error.png`
  - S2 **treo** bước 21 ×1: thao tác không xong sau 15000 ms: {"step":21,"action":"dialog","text":""} — ảnh `monkey\shots\s51311-b21-treo.png`
  - S2 **treo** bước 23 ×1: thao tác không xong sau 15000 ms: {"step":23,"action":"dialog","text":""} — ảnh `monkey\shots\s51311-b23-treo.png`
  - S2 **treo** bước 42 ×1: thao tác không xong sau 15000 ms: {"step":42,"action":"dialog","text":""} — ảnh `monkey\shots\s51311-b42-treo.png`
  - S3 **console.error** bước 62 ×2: Failed to load resource: the server responded with a status of 403 (Forbidden) — ảnh `monkey\shots\s51311-b62-console.error.png`
  - S3 **console.error** bước 75 ×3: Failed to load resource: the server responded with a status of 403 (Forbidden) — ảnh `monkey\shots\s51311-b75-console.error.png`
- `web-51312.json`: seed 51312 · 108 thao tác · bất thường 4 · tái hiện: `node <skill>/scripts/monkey_web.mjs --url http://127.0.0.1:5180/cases/new --seed 51312 --actions <bước>`
  - S3 **console.error** bước 4 ×2: Failed to load resource: the server responded with a status of 403 (Forbidden) — ảnh `monkey\shots\s51312-b4-console.error.png`
  - S3 **console.error** bước 18 ×1: Failed to load resource: the server responded with a status of 403 (Forbidden) — ảnh `monkey\shots\s51312-b18-console.error.png`
  - S3 **console.error** bước 29 ×3: Failed to load resource: the server responded with a status of 403 (Forbidden) — ảnh `monkey\shots\s51312-b29-console.error.png`
  - S3 **console.error** bước 101 ×2: Failed to load resource: the server responded with a status of 403 (Forbidden) — ảnh `monkey\shots\s51312-b101-console.error.png`

---

Kỹ năng này **không** đề xuất cách sửa và **không** sửa gì. Phát hiện được bàn giao cho
người hoặc cho stage `fix` của harness; người có thẩm quyền quyết định ký duyệt (G7).
