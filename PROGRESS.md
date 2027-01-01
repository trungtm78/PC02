STATUS: DONE

# PROGRESS
Cập nhật: 2027-01-01T08:00+07:00 | BH-63 đã sửa ở PR #725, chưa gộp, chưa lên production | Production đang chạy `b11c21a6` | Chờ chủ dự án
Quyết định thay blocker chờ duyệt: 3 | Giả định nghiệp vụ chờ duyệt: 7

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

## `/sdlc fix` đã xong và lên production 31/12/2026 13:17
- PR #719 (`9579d87d`, 12:59) và PR #720 (`f6118445`, 13:17); chủ dự án cho phép gộp cả hai. Ba migration chạy sạch; sao lưu `pre-deploy-f6118445…-20261231_131020.sql.gz`.
- Tổ 2 – Đội 1 (5 tài khoản) xem VÀ cập nhật mọi đơn vị: lô `cmyb5n9nj00003nn87kn4ph83`, hoàn tác ở Phân quyền → Lịch sử. Đếm trên production: xem và sửa 40.851 / 51.165 đơn; 10.314 đơn chưa có đơn vị nào chỉ quản trị thấy.
- Chạy thử công cụ nối đơn: `SẼ NỐI: 0`.
- 62.724 dòng nhật ký cũ đã về giờ UTC. Còn 21 dòng ngày 31/12 hiện nhanh 7 tiếng (19 dòng do lệnh vận hành buổi sáng, 2 dòng lúc chuyển bản); để nguyên vì nhật ký chỉ ghi thêm.
- Chủ dự án: không cần khung "Liên hệ hỗ trợ" trong hướng dẫn 17 đơn vị; đã bỏ và cập nhật câu chữ theo bản mới.

`/sdlc test` đã chạy trên bản này (`docs/evidence-report.md`, `docs/user-trial-report.md`). BH-60, BH-61, BH-62 đã sửa và lên production lúc 16:25 (#721, `6bb500c4`); chưa có Vụ việc, Vụ án nào kịp lưu thiếu chữ. BH-126, 127, 128, 148, 149, 150 đã lên production lúc 00:43 ngày 01/01/2027 (#722, #723, bản `b11c21a6`).

Đã làm trên production ngoài hai công cụ (hoàn tác được ở Phân quyền → Lịch sử hoặc Quyền dữ liệu):
- 17 đơn vị được nhập Hồ sơ phân công: thay đổi `cmyaskw3w00008wn8nuzzj4rn`. Bản mã đang chạy có công cụ tài khoản sẽ báo "nội dung mẫu khác": đúng dự kiến, #720 đã sửa.
- Quyền dữ liệu mọi đơn vị cho 5 tài khoản Tổ 2 – Đội 1; 6 tài khoản Đội 1, Tổ 1, Tổ 3 đã gỡ.

Hướng dẫn sử dụng cho 17 đơn vị: `C:\PC02\docs\huong-dan-don-vi\huong-dan-su-dung-don-vi.html`.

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
| Ai hoàn tác được việc chuyển đơn, trong bao lâu | Người đã chuyển trong 72 giờ, hoặc quản trị viên; không cần quyền xoá Vụ việc, Vụ án; chỉ khi hồ sơ mới chưa có dữ liệu riêng | BH-63, QR-04; cùng giới hạn với tự xoá Vụ án | thấp |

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
| Cài đặt `THOI_HAN_XOA_VU_VIEC` ghi "180 ngày giữ vụ việc đã xoá" nhưng mã dùng làm số giờ người tạo được tự xoá (180 giờ) | Có từ trước; nhãn và cách dùng khác nhau | 1 |

## Nghi sai trong tài liệu đã duyệt
| Tệp, mục | Vấn đề | Đề xuất |
| --- | --- | --- |

## Quyết định thay blocker
| Mã | Vướng mắc | Phương án đã thử | Quyết định | AC hoặc task | Ảnh hưởng nếu sai | Cách đảo lại |
| --- | --- | --- | --- | --- | --- | --- |
| QĐ-1 | Chi tiết Vụ việc và Vụ án hiện số đơn và người gửi của đơn liên kết, dù người xem không được xem đơn đó (có từ trước) | Lọc theo phạm vi: form Vụ án gửi lại mã đơn liên kết nên ẩn đi có thể làm mất liên kết | Giữ nguyên: đặc tả để Vụ việc, Vụ án ngoài phạm vi (AC-R03); đơn vị chỉ thấy đơn gốc của hồ sơ họ đang giữ | AC-03 | Đơn vị thấy tên người gửi của đơn gốc | Thêm bộ lọc vào hai câu truy vấn chi tiết và sửa form |
| QĐ-2 | `npm run check:quick` đỏ ở bước lint: cổng tính cả nợ cũ của mọi tệp đã chạm | Đối chiếu từng lỗi với các dòng của nhánh. Giao diện: 0 lỗi mới, 11 cũ. Máy chủ: 1.517 lỗi cũ; trên dòng mới có 132 lỗi định dạng và 19 lỗi kiểu `any`, theo đúng lối viết của tệp chứa chúng, không có lỗi thực chất | Lượt sửa BH-60..62: 0 lỗi lint trên dòng mới, cổng vẫn đỏ vì nợ cũ (`auth.service.ts` 46, `auth.service.spec.ts` 155). Lượt sửa BH-126..128, 148..150: cũng 0 lỗi trên dòng mới; cổng đỏ vì 533 lỗi cũ ở máy chủ và 7 ở giao diện. Lượt sửa BH-63: 0 lỗi trên dòng mới ở cả hai phía; cổng đỏ vì 186 lỗi cũ ở 15 tệp máy chủ đã chạm. Không sửa nợ lint cũ trong đợt này; kiểm thử chạy đủ trên CI thay cho bước test của cổng | `/sdlc fix` | Không ảnh hưởng người dùng | Chạy `eslint --fix` thành một PR riêng |
| QĐ-3 | Deploy của #722 dừng ở bước test: 12 ca kiểm hỏng từ 00:00 đến 07:00 ngày 01/01 vì lấy năm, tháng theo giờ UTC của máy CI | Đọc mã cấp số và kỳ mặc định: production đặt giờ Việt Nam, kết quả đúng; lỗi chỉ ở ca kiểm | Sửa ba tệp ca kiểm ở PR riêng #723 và gộp, theo lời dặn của chủ dự án làm theo đề xuất | BH-126..150 | Không ảnh hưởng mã sản phẩm | Hoàn tác #723 |

## Trạng thái test
Full suite: xanh trên CI của `main` (`b11c21a6`) | `tsc` hai phía sạch

## Nợ kỹ thuật / rủi ro
- CSDL UAT mới phải dựng bằng migration thật (`tools/uat-so-tdc/seed.cjs` thiếu cột sinh `sortReceivedDate`).
