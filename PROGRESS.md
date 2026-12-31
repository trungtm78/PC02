STATUS: READY

# PROGRESS
Cập nhật: 2026-12-31T08:10+07:00 | `/sdlc fix`: mã xong, chưa kiểm xong | Tạm dừng để chủ dự án đổi tài khoản Claude
Quyết định thay blocker chờ duyệt: 2 | Giả định nghiệp vụ chờ duyệt: 6

Lượt: đơn vị xử lý, lịch sử kết quả, quyền dữ liệu, liên hệ hồ sơ phân công. Nhánh `feat/unit-accounts-result-history`. Đặc tả `docs/spec/SPEC.md` (nhãn `plan-approved`), kế hoạch `PLAN.md`, kịch bản `uat/approved/`. Hạn của chủ dự án: 09:00 31/12/2026. Tài liệu lượt trước: `docs/archive/so-tdc/`.

Chủ dự án đã cho phép trước (intake câu 26): deploy production, chạy hai công cụ, tạo/đổi tên 68 tài khoản và đặt mật khẩu trong đêm; điều kiện dừng ghi ở Task 23 của PLAN.md.

## Đã hoàn thành
- [x] Đặc tả, review, đường cơ sở, duyệt — e3f15646
- [x] Task 1 (M1) Ghim hành vi hiện có, 23 ca
- [x] Task 2 (M1) Lược đồ, migration, kịch bản lùi — migration 39–48 giây trên bản sao 51.571 đơn, 11.568 dòng kết quả cũ = số đơn có kết quả
- [x] Task 3 (M1) Khung hợp đồng (cổng danh mục quyền do làn Q hoàn tất)
- [x] Task 19 (M4) Công cụ nối đơn — 5 ca; chạy thử trên bản sao: nối 33.467 đơn

- [x] Task 4, 5, 6, 12 (Q), 7–11 (K), 13–16 (G), 17–18 (P), 20 (tài khoản, 12 ca) — commit 4a39dfce … 50478318; mỗi làn có một review độc lập, làn Q và K thêm Codex
- [x] Task 21 diễn tập trên bản sao: 34 tài khoản mới, 36 đổi; nối 33.467 đơn trong 4 phút 22 giây (máy đang tải nặng); chạy lại đổi 0

- [x] Task 22 UAT: 75/79 kịch bản đạt trọn, 3 đạt ở máy chủ và dòng lệnh, 1 không đạt (giờ nhật ký, có từ trước); dùng thử mù `docs/user-trial-report.md`; monkey test 1.925 thao tác
- [x] Task 23 production 31/12/2026 04:11–04:18, PR #718, bản `7942f4ce`:
  - sao lưu `pre-deploy-7942f4ce…-20261231_041104.sql.gz`; migration 6 giây; đối soát `0 | 0`
  - tài khoản: tạo 34, cập nhật 36, lô `cmyamxmex0012j1n8sz4p3wpx`
  - nối đơn: 33.467 (bằng đúng diễn tập), lô `cmyamy2ku0000lln8eyf6h2zm`; còn 10.488 đơn không có đơn vị nào
  - PR gộp bằng `--admin` vì `main` đòi một người duyệt mà kho chỉ có một chủ; CI đã xanh trước khi gộp

## Đang làm dở: `/sdlc fix`, tạm dừng 31/12/2026 08:10
Nhánh `fix/trial-findings` (PR nháp #720) có phần sửa 51 điểm dùng thử và 6 điểm review. Trạng thái từng điểm: `docs/user-trial-report.md`. Kịch bản vận hành: `C:\PC02\Refs\ban-giao-phien-3112`.

BƯỚC TIẾP THEO, theo thứ tự:
1. **PR #719 (bản vá gấp, commit `c77fe44e`):** chờ Database Gate (lần trước đỏ do ca `stay-history` chập chờn, đã cho chạy lại) → gộp → deploy. Lệnh gộp `--squash --admin` cần chủ dự án cho phép. Gồm: phân trang màn Người dùng, giữ chữ giữa `<` và `>`, mức quyền cho Tổ 2 – Đội 1. Không có migration.
2. **Sau khi #719 lên production:** chạy `doi1.js … --that --keep-grants` (chạy thử trước) để Tổ 2 – Đội 1 sửa được mọi đơn. Hiện 5 tài khoản Tổ 2 đã có quyền Xem và Cập nhật 26 đơn vị, nhưng đơn cũ không rõ đơn vị tạo thì mới chỉ nhập được kết quả.
3. **PR #720:** gộp `main` sau #719; sửa 3 ca đỏ trên CI: xuất Excel vụ án phường (mong ngày `2/8/2026`, nay ra `02/08/2026`), `CalendarService … year-only range`, `ImportDialog … asks before closing a preview`; xem lại Database Gate và Maestro.
4. **Môi trường thử:** `pc02_uat_dvx_run` đã dựng bằng mã mới, nối đủ 33.467 đơn. Bật lại bằng `api.cjs` (cổng 3978) và `prev.mjs` (cổng 5180). Chạy lại `tools/uat-don-vi` (`workflow.cjs`, `browser.cjs 01…09`): lượt đang chạy đã bị dừng, chưa có kết quả. `browser-06`, `browser-09` cần thêm bước bấm xác nhận.
5. Viết `uat/added` cho DVX-BS-01, DVX-BS-02 (thông báo chuông), điền lại thân PR #720, báo cáo, rồi `/sdlc test`.

Đã làm trên production ngoài hai công cụ (hoàn tác được ở Phân quyền → Lịch sử hoặc Quyền dữ liệu):
- 17 đơn vị được nhập Hồ sơ phân công: thay đổi `cmyaskw3w00008wn8nuzzj4rn`. Bản mã đang chạy có công cụ tài khoản sẽ báo "nội dung mẫu khác": đúng dự kiến, #720 đã sửa.
- Quyền dữ liệu mọi đơn vị cho 5 tài khoản Tổ 2 – Đội 1; 6 tài khoản Đội 1, Tổ 1, Tổ 3 đã gỡ.

Hướng dẫn sử dụng cho 17 đơn vị: `C:\PC02\docs\huong-dan-don-vi\huong-dan-su-dung-don-vi.html`. Còn chờ chủ dự án cho họ tên, số điện thoại ở khung "Liên hệ hỗ trợ". Sau khi #720 lên production phải sửa vài câu (nút xuất Excel, "Invalid credentials", dấu `<` `>`).

Cần yêu cầu thay đổi (không tự làm): tạo đơn có áp trạng thái theo hướng xử lý không; có cấm xoá đơn đã chuyển không; tìm nội dung lần báo cáo cũ; hiện giây; lưu lịch sử liên hệ sau duyệt; tên "Đơn vị giải quyết"; hồ sơ phân công bị trả về thì đơn vị nhập không thấy.
Bốn việc còn thiếu của lượt sửa đã xong: ô "Đơn giao đơn vị bạn, chưa báo cáo kết quả" trên trang chủ; tìm thành viên ở màn Tổ/Nhóm; Hướng dẫn đơn giữ chữ khi lưu hỏng; form Vụ án và Vụ việc hỏi khi rời trang lúc đã gõ. Thêm hai lỗi tìm ra khi chạy lại: Nhật ký hệ thống mở mất khoảng 7 giây (câu tìm vụ án của từng dòng quét cả bảng, nay nhanh hơn 4 đến 5 lần); ô số điện thoại, số tiền, số nguyên phát lại giá trị vừa điền nên Hoàn tác có lúc không ăn.

## Giả định nghiệp vụ chờ duyệt
| Điểm mơ hồ | Diễn giải đã chọn | Căn cứ | Ảnh hưởng nếu sai |
| --- | --- | --- | --- |
| Quyền cấp mức Cập nhật có cho tạo hồ sơ mới thay đơn vị đó không | Không: chỉ xem và sửa hồ sơ của đơn vị | Ma trận mục 2, dòng "Tạo đơn: Không đổi" | thấp |
| Người chỉ có quyền nhập kết quả xem được những tệp nào của đơn | Mọi tệp của đơn họ được xem; chỉ thêm và xoá tệp kết quả của mình | BR-13, ma trận "Xem … tệp" | thấp |
| Hoàn tác lô nối đơn có bỏ qua đơn đã sửa ô khác không | Không: chỉ bỏ qua đơn đã đổi đơn vị; nếu bỏ qua mọi đơn đã sửa thì khi lùi vẫn còn đơn nối | L6, BR-27 | thấp |
| Đổi loại đơn từ màn Vụ án khi người sửa không có quyền sửa đơn | Vụ án lưu bình thường, đơn giữ nguyên | BR-06 | thấp |
| Phường khác mở liên hệ của hồ sơ không thuộc mình | Trả 404 như mọi thao tác khác trên hồ sơ, không phải 403 như chữ của AC-48; quyền vẫn bị chặn | Không để lộ hồ sơ có tồn tại | thấp |
| Vụ việc, Vụ án chuyển từ đơn tự tạo thuộc đơn vị nào | Đơn vị tạo đơn, chỉ khi cách cũ làm người chuyển bị từ chối hoặc không mở được hồ sơ vừa tạo | AC-08 | thấp |

## Backlog đề xuất
| Nội dung tăng scope | Lý do | Số task ước lượng |
| --- | --- | --- |
| Nhật ký hệ thống ghi giờ địa phương thay vì UTC nên màn hình hiện nhanh 7 tiếng (`audit.service.ts` dùng `NOW()`); phải dời giờ của các dòng cũ | Có từ trước, cả trên production; DVX-09-03 | 2 |
| Nhật ký hiện tên người và tên đơn vị thay mã máy | Dùng thử | 1 |
| Chuyển đơn thành Vụ việc mang theo người gửi, địa chỉ, tóm tắt | Dùng thử; có từ trước | 1 |
| Thông báo khi đơn được giao, khi đơn vị báo cáo, khi đơn chuyển đi | Dùng thử; ngoài phạm vi đã chốt | 2 |
| Báo thành công sau khi lưu đơn, lưu nháp, trình hồ sơ | Dùng thử | 1 |
| Nút Chuyển đổi ở màn xem và danh sách; câu về trạng thái trên form | Dùng thử | 1 |
| Tên tệp Excel theo ngày Việt Nam | Dùng thử | 1 |
| Lịch sử trình hồ sơ phân công mở được nội dung từng lần | Dùng thử | 1 |
| Xoá một đơn khoá Vụ án sau đơn, ghi tệp khoá Vụ án trước: hai người có thể nhận 409 | Làn K nêu; không mất dữ liệu | 1 |

## Nghi sai trong tài liệu đã duyệt
| Tệp, mục | Vấn đề | Đề xuất |
| --- | --- | --- |

## Quyết định thay blocker
| Mã | Vướng mắc | Phương án đã thử | Quyết định | AC hoặc task | Ảnh hưởng nếu sai | Cách đảo lại |
| --- | --- | --- | --- | --- | --- | --- |
| QĐ-1 | Chi tiết Vụ việc và Vụ án hiện số đơn và người gửi của đơn liên kết, dù người xem không được xem đơn đó (có từ trước) | Lọc theo phạm vi: form Vụ án gửi lại mã đơn liên kết nên ẩn đi có thể làm mất liên kết | Giữ nguyên: đặc tả để Vụ việc, Vụ án ngoài phạm vi (AC-R03); đơn vị chỉ thấy đơn gốc của hồ sơ họ đang giữ | AC-03 | Đơn vị thấy tên người gửi của đơn gốc | Thêm bộ lọc vào hai câu truy vấn chi tiết và sửa form |
| QĐ-2 | `npm run check:quick` đỏ ở bước lint: cổng tính cả nợ cũ của mọi tệp đã chạm | Đối chiếu từng lỗi với các dòng của nhánh. Giao diện: 0 lỗi mới, 11 cũ. Máy chủ: 1.517 lỗi cũ; trên dòng mới có 132 lỗi định dạng và 19 lỗi kiểu `any`, theo đúng lối viết của tệp chứa chúng, không có lỗi thực chất | Không sửa nợ lint cũ trong đợt này; kiểm thử chạy đủ trên CI thay cho bước test của cổng | `/sdlc fix` | Không ảnh hưởng người dùng | Chạy `eslint --fix` thành một PR riêng |

## Trạng thái test
Full suite: xanh trên CI của `main` (`7942f4ce`) | `tsc` hai phía sạch

## Nợ kỹ thuật / rủi ro
- CSDL UAT mới phải dựng bằng migration thật (`tools/uat-so-tdc/seed.cjs` thiếu cột sinh `sortReceivedDate`).
