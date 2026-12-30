# Hiện trạng (đọc mã ở `29205033`, đo production 30/12/2026 bằng SELECT)

## Kiến trúc
NestJS 11 + Prisma 7 + PostgreSQL 18; React 19 + Vite. Kiến trúc và lệnh: `CLAUDE.md`. Quyền theo tổ: `backend/src/authz` (mẫu quyền gán cho tổ, chế độ `QUYEN_THEO_TO_CHE_DO`; production là ENFORCE).

## Đơn thư
| # | Hiện trạng | Dẫn chứng |
| --- | --- | --- |
| H1 | "Đơn vị xử lý" chỉ lưu CHỮ (tên tổ) vào `donViGiaiQuyet`; không nối tới tổ | `PetitionFormPage/index.tsx:918-975`, `petitions.service.ts:1287` |
| H2 | Phạm vi xem/ghi chỉ so `enteredById` và `assignedTeamId` | `common/utils/precise-scope.ts:131-143`, `scope-filter.util.ts:169` |
| H3 | `assignedTeamId` khi tạo mặc định là tổ của người nhập; ở dữ liệu di trú lại là đơn vị giải quyết; `PUT` không ghi cột này, chỉ `PATCH :id/assign` ghi | `PetitionFormPage/index.tsx:289,325`; `petitions.service.ts:833,1845` |
| H4 | Popup kết quả gọi `PUT /petitions/:id` với một ô, ghi đè; không có bảng lịch sử | `features/petitions/components/KetQuaXuLyModal.tsx` |
| H5 | `edit:Petition` mở cả chuyển thành vụ việc/vụ án, phân công cán bộ | `petitions.controller.ts:449-523` |
| H6 | Người có cờ điều phối (`canDispatch`) đọc MỌI đơn thư | `scope-filter.util.ts:53-64` |
| H7 | Tệp của đơn thư: thêm, sửa, xoá đều theo quyền ghi đơn | `documents.service.ts:491,740,887` |
| H8 | Mức TEAM_TREE gồm cả đơn chưa có tổ (trừ cán bộ phường) | `authz/engine/scope.ts` |
| H9 | Màn "Hồ sơ quá hạn" chỉ đòi `read:Case`, không lọc phạm vi: mọi cán bộ thấy mã và tóm tắt đơn của mọi đơn vị | `reports.controller.ts:322`, `reports.service.ts:777-812` |
| H9b | Màn Lịch lấy hạn xử lý của mọi đơn thư, vụ việc, vụ án, không lọc phạm vi | `calendar.service.ts:67-92` |
| H9c | Kết quả gửi qua API tạo/sửa đơn giới hạn 2.000 ký tự; dài nhất trên production 444 | `create-petition.dto.ts:413` |
| H9d | Tên tệp tiếng Việt tải lên `/documents` bị vỡ mã; hàm sửa `uploadedFileName` đã có nhưng đường này chưa dùng | `documents.controller.ts:85` |
| H10 | `PATCH :id/assign` chỉ kiểm cờ điều phối, không kiểm phạm vi | `petitions.controller.ts:479`, `petitions.service.ts:1823` |
| H11 | Công cụ cập nhật từ hệ cũ ghi đè `ketQuaXuLyKhac` | `legacy-mapper.ts:382`, `legacy-migration.service.ts:571` |
| H12 | Nhật ký sửa đơn lưu cả bản ghi trước và sau, gồm nội dung kết quả | `petitions.service.ts:1379`, `audit.service.ts:128` |
| H13 | Bản mã gặp giá trị `PermissionReach` lạ trong CSDL thì từ chối mọi yêu cầu ở ENFORCE | `authz.service.ts:251` |

## Số đo production (51.136 đơn chưa xoá)
- 13.399 đơn không có tổ. Đơn ghi tên một trong 17 đơn vị nhưng đơn vị không thấy: ví dụ Tổ công tác Số 4 621 đơn, thấy 378; Tổ công tác Số 2 1.013 đơn, thấy 0.
- Biến thể tên: "Đội 4", "Đội 4 (TT)", "BCH Đội 4", "Tổ Công tác số 5", "Cơ sở 1 - PC02 Công an TP. HCM", "PC02 Cơ sở 1 (Bình Dương)"; có tên mơ hồ ("Đội 3, Thanh Tra PC02 (…)", "Lưu đơn (tổ 2 Đội 1)").
- Khoảng 11.500 đơn đã có kết quả xử lý, không rõ thời điểm.
- Mọi đơn đều có người nhập. Người nhập dữ liệu di trú phần lớn thuộc tổ gốc "PC02".

## Tài khoản và quyền
- 17 đơn vị đều ACTIVE, mỗi đơn vị có `<mã>.truong` (trưởng) và `<mã>.canbo` (tạo 26/11 bằng `authz/cli/ap-so-do-pc02.ts`). Chỉ `tct10.canbo` từng đăng nhập. Tên đội trong CSDL có đuôi "(TT)".
- Ngoài ra có tài khoản cũ: `coso1`, `coso2`, `doi3`..`doi6`, `tocongtacso3`..`tocongtacso10`, `tonghop1to4pc02`. **`doi4`, `doi5` có cờ điều phối nên đang đọc được mọi đơn thư.**
- 17 đơn vị và Tổ 1, 2, 3 – Đội 1 dùng mẫu `STARTER_TEAM_ONLY`. **Mẫu trên production đã được một quản trị viên sửa ngày 22/12/2026**, khác mặc định trong mã: Đơn thư chỉ còn quyền xem (TEAM_OWN), bỏ thêm/sửa/xoá; bỏ xoá Vụ việc, Vụ án; bỏ xem Người dùng, Tổ; thêm xem hai sổ TĐC/ĐC và Báo cáo.
- Vai Cán bộ và các mẫu trên không có quyền Tài liệu, nên người không phải ADMIN hiện không mở được khối tệp.
- 60 ngày gần đây không có đơn nào do người không phải ADMIN nhập.
- Tổ công tác Số 10 có ba khoá riêng do quản trị đặt 22/12/2026, lý do "Tổ không được thêm đơn thư": tắt `write`, `edit`, `delete` Đơn thư.
- Đội 1 dùng `STARTER_AS_TODAY` (TEAM_TREE); Tổ 1, 2, 3 – Đội 1 dùng `STARTER_TEAM_ONLY`. Tổ gốc "PC02" và Đội 7, 8, 9 chưa có cấu hình.
- 27 tài khoản không phải ADMIN có cờ điều phối (15 đang hoạt động).
- `DataAccessGrant` có bảng, API từng dòng (`admin.controller.ts:147-169`), không có màn hình, 0 dòng trên production. Quyền cấp mở rộng quyền sẵn có của người nhận, không cho thêm quyền mới.

## Hồ sơ phân công
- Có: Cán bộ nhập + SĐT, ĐTV đề xuất, ĐTV được phân công (danh bạ: họ tên, cấp bậc, chức vụ, ngạch). Không có chỗ cho trưởng/phó phường hay ĐTV do phường phân công.
- Khối phường nhập chỉ sửa được khi Nháp hoặc Trả về; Đã duyệt thì không ai sửa. PC02 sau duyệt chỉ ghi `receivedOn`, `resultText`, `pc02Note`.
- Bàn nhập chung mất quyền xem khi hồ sơ đã có mã.

## Test hiện có
Backend jest, spec trên PostgreSQL thật (`*.database.spec.ts`), frontend vitest, kịch bản HTTP/Chromium trong `tools/uat-*`. Cổng dễ đỏ: `permission-resources.gate`, `scope-fields.gate`, `role-names.gate`, `role-readers.gate`, `common/tim-kiem/*.gate`, `cot-danh-sach-phai-duoc-tra-ve.gate`, `khaiCotXuat.gate`, `team-merge.database.spec`, `pc02-unit-chart.spec`, `ward-assignment-writers.gate`.

## Tài liệu lệch mã
| Tài liệu | Mã |
| --- | --- |
| Câu dưới ô Đơn vị xử lý: "Giao Tổ/Nhóm nội bộ tiếp nhận…" | Không giao gì: tổ được chọn không thấy đơn (H1, H2) |
| Chú thích `schema.prisma` dòng `stt`: `DT-{YEAR}-{SEQ}` | Mã thật `YYYY-NNNNN` |
