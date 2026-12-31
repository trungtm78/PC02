# Shell Parity Matrix — Legacy (git 2cbdd90) vs Current Shells

## 2026-12-14 — Sổ Tạm đình chỉ / Sổ Đình chỉ làm giống danh sách Đơn thư

Màn `/so-tam-dinh-chi` (`pages/stay-register/SuspensionRegisterListPage.tsx`) không theo mẫu tên `*ListPageShell.tsx` nên job `shell-parity-gate` không tự bắt; các cổng mã nguồn dưới đây đã ghi tên màn này (Task 52). Màn Sổ Đình chỉ (`DiscontinuationRegisterListPage.tsx`, Task 84) đã có và nằm trong đúng các cổng ấy: xem mục "Sổ Đình chỉ" ngay dưới bảng này.

| Năng lực của danh sách Đơn thư | Sổ Tạm đình chỉ | Bằng chứng |
|---|---|---|
| Nút `+ Tạo mới` kèm chip phím tắt; Alt+N, Alt+R, Ctrl+K, Ctrl+E | Có (`useListShortcuts`); chỉ hiện với người có quyền ghi của sổ | `SuspensionRegisterListPage.test.tsx` (nhóm "the shortcuts of the list", "the create button follows the write permission") |
| Thẻ thống kê bấm được, số thẻ = số dòng | Bảy thẻ (Đang hiệu lực, Sắp hết thời hiệu, Đã hết thời hiệu, Quá kỳ rà soát, Chưa gắn hồ sơ gốc, Đã phục hồi, Đã lưu trữ) trong MỘT câu trả lời `GET /stay-register/entries/list-stats`, mỗi thẻ kèm bộ lọc của chính nó nên bấm thẻ = bộ lọc danh sách. Thẻ nằm trên địa chỉ (`stdc_the`), thay các ô Trạng thái / Mức cảnh báo / Hồ sơ gốc của khung lọc (ô khung lọc chọn sau thì thắng); bấm lại thẻ đang chọn là bỏ. Thẻ chưa có bộ lọc (Quá kỳ rà soát, tới Task 77) hiện số nhưng không bấm được. Không đọc được số thì thẻ hiện "—" kèm khối báo lỗi và nút Thử lại, không hiện 0 | `SuspensionRegisterListPage.test.tsx` (nhóm "the cards of the register"), `StatsCardsStrip.test.tsx`, `congSoLieuKhiTaiHong.test.ts`, `stay-entry-query.database.spec.ts` (nhóm "the cards") |
| Chip trạng thái | **Không có, cố ý**: "Trạng thái bản ghi" là một ô của khung Bộ lọc (mặc định chỉ bản ghi đang hiệu lực) | `SuspensionRegisterListPage.test.tsx` (nhóm "the filter panel") |
| Ô tìm dạng thẻ, "mọi cột", không dấu | Có, tìm Ở MÁY CHỦ (`useTheTimKiem` + `OTimKiemThe`), không tải hết dòng về lọc tại chỗ; `useLocTheoThe` cố ý không dùng | `timKiemCotKhai.gate.test.ts`, `locTheoTheManTrinhDuyet.gate.test.ts` (ranh giới hai lớp) |
| Khung Bộ lọc + đếm lọc + Xóa lọc | Có; xoá lọc giữ khoá tab loại hồ sơ (`url.clearAll([], KEPT_ON_CLEAR)`), tiền tố `stdc` | `xoaLocGhiUrlCuoi.gate.test.ts`, `SuspensionRegisterListPage.test.tsx` |
| Sắp xếp cột | Có, thứ tự do máy chủ quyết định | `SuspensionRegisterListPage.test.tsx` (nhóm "the order of the list") |
| Cột: ẩn/hiện, kéo giãn, đổi chỗ, mật độ dòng, xuống dòng | Có (`useBoCucCot('stay-suspension')`, `useMatDoDong('stay-suspension')`, `SummaryCell`, `DateCell`) | `moiManDanhSachDungBangChung.gate.test.ts`, `bangDeDoc.gate.test.ts` |
| Cột Thao tác đầu bảng, ghim trái | Có, `BE_RONG_COT_THAO_TAC`, `khongDoiBeRong`, thu gọn trên điện thoại | `cotThaoTac.gate.test.ts`, `cotThaoTacBienCss.gate.test.ts`, `cotThaoTacKhongNhanBeRongDaLuu.gate.test.ts` |
| Bấm vào dòng theo cài đặt hệ thống | Khoá `BAM_DONG_SO_TAM_DINH_CHI` (mặc định KHONG) | `bamDongMoiManPhaiQuaHook.gate.test.ts`, `giaoDienDongBo.gate.test.ts` |
| Chọn nhiều dòng + thanh hàng loạt | **Chưa có — Task 55** | — |
| Xuất Excel theo bộ lọc | Có (Task 54): các cột đang xem hoặc mọi cột | `khaiCotXuat.gate.test.ts` (cột bảng = cột xuất, khai bằng `column('khoá', …)`) |
| Tải hỏng khác rỗng | Có: hỏng nói là hỏng kèm "Thử lại", số tab hiện "—"; 403 nói "không được phép", không mời thử lại | `SuspensionRegisterListPage.test.tsx` (nhóm "the three empty states"), `congSoLieuKhiTaiHong.test.ts` |
| Sửa nhanh ngay trên dòng | **Không có, cố ý**: bản ghi sổ có quy tắc khoá trường theo hồ sơ nguồn và thời hiệu, sửa trong form | — |

Kết quả gieo lỗi từng cổng (Task 52, mỗi cổng một lần trên bản sao mã nguồn của màn): bỏ `Table`/`onKeoGian`/`datTongBeRong`/`ColumnPicker`/`onDoiCho`/`useBoCucCot` → `moiManDanhSachDungBangChung` đỏ; bỏ `SummaryCell`/`DateCell`/`ChonMatDo`/`useMatDoDong` → `bangDeDoc` đỏ; bỏ `{ timKiem: 'dieuLuat' }` hoặc khai khoá lạ → `timKiemCotKhai` đỏ; đảo `reset`/`clearAll`, bỏ `clearAll`, lệch tiền tố → `xoaLocGhiUrlCuoi` đỏ; thêm cột bảng mà không khai xuất, hoặc đổi khoá khai xuất → `khaiCotXuat` đỏ; đổi `useTheTimKiem` thành `useLocTheoThe` → `locTheoTheManTrinhDuyet` đỏ.

### Sổ Đình chỉ (`/so-dinh-chi`, Task 84)

Màn `pages/stay-register/DiscontinuationRegisterListPage.tsx` chỉ khai cấu hình (`SCREEN`: tiền tố `sdc`, khoá bảng `stay-discontinuation`, khoá bấm dòng `SO_DINH_CHI`, thẻ, cột, mặt lọc) và dựng `RegisterListView.tsx` (thân danh sách dùng chung, dựng từ mã của Sổ Tạm đình chỉ). Các cổng đọc mã nguồn ghép HAI tệp qua `pages/__tests__/registerScreenSource.ts` (thay `screen.<khoá>` bằng chữ trang khai) nên thấy đúng thứ màn chạy. Khác Sổ Tạm đình chỉ: chỉ Vụ án (không có thẻ loại), sáu thẻ (Đang hiệu lực, Còn thời hiệu, Đã hết thời hiệu, Chưa gắn hồ sơ gốc, Đã phục hồi, Đã lưu trữ), KHÔNG có mức cảnh báo và màu (BR-29), cột thời hiệu nói bằng lời "Còn thời hiệu tới …" / "Đã hết thời hiệu", ô lọc "Thời hiệu" thay "Mức cảnh báo", không có "Quá kỳ rà soát".

| Năng lực | Sổ Đình chỉ | Bằng chứng |
|---|---|---|
| Bảng chung, kéo giãn, chọn cột, mật độ, xuống dòng | Có; khoá `stay-discontinuation` khác khoá của Sổ Tạm đình chỉ | `moiManDanhSachDungBangChung.gate.test.ts`, `bangDeDoc.gate.test.ts` |
| Cột Thao tác đầu bảng | Có, bề rộng `BE_RONG_COT_THAO_TAC_HEP` | `cotThaoTac*.gate.test.ts` (tệp `RegisterListView.tsx` thêm vào danh sách quét; ngưỡng 6 → 7) |
| Xóa lọc | reset trước, `url.clearAll([], KEPT_ON_CLEAR)` sau, tiền tố `sdc` khác `stdc` | `xoaLocGhiUrlCuoi.gate.test.ts` |
| Tìm ở máy chủ | `useTheTimKiem` + khai chung `TIM_KIEM_SO_TAM_DINH_CHI`, không lọc tại chỗ | `locTheoTheManTrinhDuyet.gate.test.ts`, `timKiemCotKhai.gate.test.ts` (cột chung `columns.tsx`) |
| Bấm vào dòng theo cài đặt | Khoá `BAM_DONG_SO_DINH_CHI` | `bamDongMoiManPhaiQuaHook.gate.test.ts` |
| Xuất Excel | Cùng khai cột `KHAI_COT_XUAT_SO_TAM_DINH_CHI` | `khaiCotXuat.gate.test.ts` |
| Hộp nhập mở từ sổ này chọn sẵn sheet "Vụ án ĐC" | Có (Task 87) | `DiscontinuationRegisterListPage.test.tsx`, `ImportDialog.test.tsx` |

Kết quả gieo lỗi (Task 84, 14/12/2026): mỗi lần sửa MỘT chỗ trên bản thật của màn rồi chạy chín cổng + ca kiểm của màn; chỗ gieo đều làm ít nhất 2 ca đỏ, và mã được trả lại nguyên vẹn sau mỗi lần. Trang: khoá bảng thành `stay-suspension` (6 đỏ), khoá bấm dòng thành `SO_TAM_DINH_CHI` (2), tiền tố thành `stdc` (16), đối tượng quyền thành `SuspensionEntry` (6). Thân dùng chung: bỏ `onKeoGian` (2), `xuongDong` (2), `datTongBeRong` (2), `ColumnPicker` (47), đảo `reset`/`clearAll` (4), bỏ bề rộng cột Thao tác (2), `useTheTimKiem` thành `useLocTheoThe` (47), bỏ `ChonMatDo` (48). Mốc không gieo: 196 ca của các cổng và màn đều xanh.

## 2026-11-17 — Hồ sơ phân công phường/xã làm giống danh sách Đơn thư

Màn `/ho-so-phan-cong` (`pages/ward-assignments/WardAssignmentListPage.tsx`) lên production 17/11 dựng gọn; chủ dự án yêu cầu mọi xử lý giống danh sách Đơn thư. Tên tệp không theo mẫu `*ListPageShell.tsx` nên job `shell-parity-gate` không tự bắt: các cổng mã nguồn dưới đây đã ghi tên màn này.

| Năng lực của danh sách Đơn thư | Hồ sơ phân công | Bằng chứng |
|---|---|---|
| Nút `+ Tạo mới` kèm chip phím tắt; Alt+N, Alt+R, Ctrl+K, Ctrl+E | Có (`useListShortcuts`); chỉ hiện với người có `write:WardAssignment` | `WardAssignmentListPage.test.tsx`, `tools/uat-phan-cong/browser.cjs` |
| Thẻ thống kê bấm được, số thẻ = số dòng | Sáu thẻ (Tất cả, Nháp, Chờ duyệt, Trả về, Đã duyệt, Lưu trữ) trong MỘT câu trả lời `GET /ward-assignments/list-stats` dưới đúng điều kiện của danh sách | `ward-assignment-commands.database.spec.ts` (nhóm "the cards"), ca đo số thẻ = số dòng trong `browser.cjs` |
| Chip trạng thái | **Không có, cố ý**: sáu thẻ đã là bộ lọc trạng thái; thêm chip là hai chỗ cùng ghi một trạng thái. Vì cùng lý do, "Tình trạng" không phải là thẻ tìm (máy chủ trả 400) | khai `ho-so-phan-cong.khai.ts` |
| Ô tìm dạng thẻ, "mọi cột", không dấu | Có: Mã, Trích yếu, Tội danh (danh mục + chữ tay), Nơi xảy ra, Cán bộ nhập, Loại hồ sơ, Phân công, Ngày trình, Hạn báo kết quả. Địa chỉ cũ `hspc_q` mở thành thẻ "mọi cột" | `timKiemCotKhai.gate.test.ts`, `tim-kiem-sinh-khop.gate.spec.ts`, database spec (nhóm "tags") |
| Khung Bộ lọc + đếm lọc + Xóa lọc | Trình lần đầu từ–đến, Đơn vị (các đơn vị có hồ sơ người đó đọc được), Loại hồ sơ, Phân công, Hạn báo kết quả | `xoaLocGhiUrlCuoi.gate.test.ts`, `WardAssignmentListPage.test.tsx` |
| Sắp xếp cột | Mã (theo SỐ: cột `codeSort` do trigger giữ), Ngày trình, Loại hồ sơ, Phân công, Trích yếu, Tình trạng, Lần trình, Hạn báo kết quả; giá trị rỗng xuống cuối | database spec (nhóm "order"), ca đo trong `browser.cjs` |
| Cột: ẩn/hiện, kéo giãn, đổi chỗ, mật độ dòng, xuống dòng | Có (`useBoCucCot('ward-assignments')`, `useMatDoDong`, `SummaryCell`, `DateCell`); thêm hai cột ẩn sẵn: Nơi xảy ra, Cán bộ nhập | `moiManDanhSachDungBangChung.gate.test.ts`, `bangDeDoc.gate.test.ts` |
| Cột Thao tác đầu bảng, ghim trái | Xem, Sửa, In phiếu yêu cầu, Xoá (nháp) theo `can` của từng dòng | `cotThaoTac.gate.test.ts`, `cotGhimKhongOTick.test.tsx` |
| Bấm vào dòng theo cài đặt hệ thống | Khoá thứ tám `BAM_DONG_HO_SO_PHAN_CONG`, mặc định KHONG như các màn Đơn thư | `bamDongMoiManPhaiQuaHook.gate.test.ts`, `giaoDienDongBo.gate.test.ts`, `giao-dien.spec.ts` |
| Chọn nhiều dòng + thanh hàng loạt | Xoá các bản nháp chưa từng trình (mỗi bản một lệnh xoá với dấu thời gian của chính nó). Xuất Word hàng loạt: **chưa có** (phiếu yêu cầu phát hành theo từng lượt thẩm định, in từ nút trên dòng) | `WardAssignmentListPage.test.tsx` (nhóm "several rows at once"), `browser.cjs` |
| Xuất Excel theo bộ lọc | Hai nút: các cột đang xem, hoặc mọi cột; đúng điều kiện, thứ tự, phạm vi của danh sách; có ghi audit | `khaiCotXuat.gate.test.ts`, database spec (nhóm "Excel"), ca mở tệp trong `browser.cjs` |
| Sửa nhanh ngay trên dòng ("Kết quả xử lý") | **Không có**: khối kết quả của hồ sơ phân công gồm nhiều trường do PC02 nhập, sửa trong form | — |

Sửa kèm ở bảng dùng chung: cột ghim neo ở `left-10` (sau ô tick) ngay cả khi bảng không có ô tick, nên đè lên cột kế bên. Màn này là màn đầu tiên có người xem không có ô tick (người không có quyền xoá); `Table.tsx` giờ neo `left-0` khi không có ô tick.

## 2026-11-15 — Cột "Cảnh báo" của quy trình xử lý + màn "Theo dõi xử lý" (PR 11)

Chỉ có khi công tắc `processing_flow_records` BẬT: máy chủ khi ấy trả `alert` trên từng dòng và `alertAsOf` ở gốc câu trả lời. Công tắc TẮT thì ba màn danh sách y nguyên như trước (không cột, không ô lọc, không tham số mới).

| Năng lực của các shell danh sách (Đơn thư, Vụ việc, Vụ án) | Hành vi trong release | Bằng chứng |
|---|---|---|
| Cột "Cảnh báo" (`alert`, tích sẵn, đứng ngay trước "Trạng thái", 12rem) | Thẻ màu + chữ: "Đỏ · còn 1 ngày · Xác minh", "Quá hạn 2 ngày · Xác minh"; hồ sơ chưa có quy trình hiện theo hạn chung (không có tên bước); không có cảnh báo VÀ hồ sơ chưa tới ngưỡng nào (mức NONE) hiện "—" như wireframe đã duyệt, không hiện thẻ xám. Chữ và màu lấy từ MỘT bộ trình bày (`bandPresenter.ts`) dùng chung với tab Phân công xử lý | `features/processing-flow/alerts/__tests__/listPageSuite.tsx` chạy cho cả ba màn (`*ListPageShell.canhBao.test.tsx`), `bandPresenter.test.ts` |
| Bố cục cột đã lưu | Cột mới khai trong mã ở cạnh "Trạng thái"; người đã đổi chỗ / ẩn / kéo cột vẫn giữ nguyên tuỳ chỉnh và thấy cột mới ở đúng khu vực ấy (luật `sapXepCot` sẵn có), ẩn được qua nút "Cột" | `listAlert.test.tsx` (nhóm "a person with a SAVED layout") |
| Lọc theo mức cảnh báo | MỘT ô `enumSelect` trong registry `list-filters` sẵn có của từng màn (`alertBand`, khoá địa chỉ `{prefix}_alert`: Quá hạn / Đỏ / Vàng / Xanh / Chưa tới ngưỡng); đi xuống danh sách, thẻ thống kê và tệp xuất qua `baseQueryParams`; ô chỉ hiện khi máy chủ trả cảnh báo (`<Filters hiddenKeys>`) | `listPageSuite.tsx`, `Filters.test.tsx`, ba ca registry |
| Sắp theo cảnh báo | Bấm tiêu đề cột: nhịp đầu là NẶNG NHẤT TRƯỚC (`sortBy=alert&sortOrder=asc`), nhịp hai đảo chiều, nhịp ba về mặc định (`ColumnDef.sortFirst`, mở rộng luật ba nhịp sẵn có) | `sortFirst.test.tsx`, `listPageSuite.tsx` |
| Một mốc thời gian cho mọi trang | Đang lọc hoặc sắp theo cảnh báo thì trang 2 trở đi gửi lại `alertAsOf` mà trang đầu của CHÍNH danh sách ấy đã trả; đổi bộ lọc là lấy mốc mới | `listPageSuite.tsx`, `listAlert.test.tsx` |
| Xuất Excel (đang xem và mọi trường) | KHÔNG gửi khoá `alert` trong `cot` (tệp xuất chưa có cột này, gửi lên là 400); mang `alertBand` và CÙNG mốc `alertAsOf` của danh sách đang hiện nên tệp khớp đúng các dòng trên màn; sắp theo cảnh báo thì tệp ra đúng thứ tự của màn (máy chủ: `thuTuDanhSach` của ba service dùng chung cho màn và mọi tệp xuất) | `listPageSuite.tsx`, `record-list-alert.database.spec.ts` |
| Thẻ thống kê khi đang lọc theo mức cảnh báo | Chờ danh sách trả lời rồi mới đếm, với đúng mốc `alertAsOf` của danh sách; danh sách lấy mốc mới thì thẻ đếm lại theo mốc ấy | `listPageSuite.tsx`, `record-list-alert.database.spec.ts` |
| Địa chỉ còn `{prefix}_alert` / `{prefix}_sort=alert` khi công tắc TẮT | Không gửi `alertBand`, không tính là bộ lọc đang bật, sắp theo cảnh báo coi như không sắp (thứ tự mặc định). Lượt gọi đầu tiên theo cờ tính năng của ứng dụng; nếu câu trả lời cho thấy cờ sai thì KHÔNG vẽ các dòng ấy mà gọi lại ngay (bảng vẫn ở trạng thái đang tải) | `listPageSuite.tsx`, `listAlert.test.tsx` |
| Màn Tổng hợp, Ủy thác điều tra, Đơn thư phường/xã | KHÔNG đổi: chưa có cột Cảnh báo | — |

| Màn mới | Hành vi trong release | Bằng chứng |
|---|---|---|
| "Theo dõi xử lý" (`/theo-doi-xu-ly`, mục menu trong "Quy trình xử lý", cần `read:ProcessingStep`, chỉ hiện khi công tắc bật) | Bốn thẻ Quá hạn / Đỏ / Vàng / Xanh; bấm thẻ lọc bảng, bấm lại là bỏ lọc; lọc Việc của tôi, Đơn vị, Loại hồ sơ; thẻ và bộ lọc nằm trong địa chỉ trang (`tracking_band`, `tracking_mine`, `tracking_team`, `tracking_kind`, `tracking_page`). Số trên thẻ và danh sách dùng CHUNG một mốc `asOf`; nếu số dòng khác số trên thẻ thì hiện "Số liệu lúc hh:mm đã thay đổi." kèm nút cập nhật cho cả hai. Bấm dòng mở hồ sơ ở tab Phân công xử lý (`?tab=phan-cong-xu-ly`). Mỗi dòng là một VIỆC (bước x đơn vị xử lý chính), khoá theo `id` máy chủ trả; cập nhật số liệu thì về trang 1, và trang không còn tồn tại tự về trang 1 | `features/processing-flow/tracking/__tests__/TrackingPage.test.tsx`, `module.test.tsx`, ba ca `*FormPage.quyTrinh.test.tsx` |

## 2026-10-09 — Giờ tiếp nhận của Đơn thư

| Năng lực của PetitionListPageShell | Hành vi trong release | Bằng chứng |
|---|---|---|
| Cột "Ngày tiếp nhận" | Hiện thêm GIỜ khai (HH:mm) nhỏ dưới ngày khi hồ sơ có giờ; hồ sơ cũ chưa có giờ chỉ hiện ngày (không bịa giờ). Bản xuất Excel ghi "d/m/yyyy HH:mm" khi có giờ | `petitions.service.ts` `CHON_DONG_DANH_SACH_DON_THU`, `xuat-danh-sach-don-thu.gio.spec.ts` |
| Form Đơn thư (không phải shell danh sách) | Ô "Giờ tiếp nhận" cạnh Ngày tiếp nhận: gõ liền `0830` → `08:30`, mặc định giờ hiện tại VN khi tạo mới, hồ sơ cũ để trống; Giấy biên nhận in giờ khai thay cho "07 giờ 00" | `tests/e2e/gio-tiep-nhan-uat.e2e.spec.ts` (Chromium + WebKit), `petition-templates-render.spec.ts` |

## 2026-10-08 — Thao tác trên dòng ở điện thoại (≤767px)

| Năng lực của các shell danh sách (Đơn thư, Vụ việc, Vụ án, Tổng hợp) | Hành vi trong release | Bằng chứng |
|---|---|---|
| Cột Thao tác trên điện thoại | Mỗi dòng chỉ còn MỘT nút ⋮ cỡ 32px; cột rộng 2.5rem, ẩn chữ tiêu đề "Thao tác" và thu lề ô (chỉ còn dấu ⋮) (biến CSS `--be-rong-cot-thao-tac`, máy tính vẫn 12rem). Không còn 4 nút nhanh chiếm nửa màn hình | `RowActions.dienThoai.test.tsx`, cổng `cotThaoTacBienCss.gate.test.ts`, `tests/e2e/cot-thao-tac-uat.e2e.spec.ts` (390×844, 360×640) |
| Menu thao tác | Bảng trượt từ đáy (hộp thoại: Escape, nền mờ, bẫy Tab, trả tiêu điểm, khoá/mở khoá cuộn nền, vùng an toàn đáy). Mọi thao tác nhanh + phụ cùng một danh sách; Xoá ở cuối, cách đường kẻ; mục bị khoá hiện kèm lý do bằng chữ | `BangThaoTacDuoi.test.tsx` |
| Máy tính (>767px) | KHÔNG đổi: các nút nhanh + ⋮ mở menu nổi như cũ | `RowActions.test.tsx` (hợp đồng hồi quy), ca đối chứng ở `RowActions.dienThoai.test.tsx` |
| Nghe thay đổi khung nhìn | Một `MediaQueryList` dùng chung cho cả trang (không một bộ lắng nghe mỗi dòng) | `useMediaQuery.test.tsx` |

## 2026-10-08 — Bấm vào dòng danh sách do admin cấu hình

| Năng lực của các shell danh sách (Đơn thư, Vụ việc, Vụ án, Tổng hợp, Ủy thác, Đơn thư phường/xã, Đơn trùng) | Hành vi trong release | Bằng chứng |
|---|---|---|
| Hành động khi bấm vào dòng | Không còn cứng `navigate`: đọc cấu hình `BAM_DONG_*` (Không làm gì / Xem / Xem bấm đúp / Sửa / Sửa bấm đúp) qua `useBamDong`. Mặc định: 3 màn Đơn thư = không làm gì (để bôi chữ chép dữ liệu), 4 màn còn lại = xem như trước. Cấu hình Sửa mà không có quyền sửa → rơi về xem | `useBamDong.test.tsx`, `PetitionListPageShell.test.tsx`, cổng `bamDongMoiManPhaiQuaHook.gate.test.ts` |
| Bôi chữ trên dòng | Đang bôi chữ trong dòng thì không chuyển trang; bấm nút/liên kết con không mở dòng | `bamDong.test.tsx` (có gieo lỗi) |
| Mở tab mới | Ctrl/⌘+bấm và nút giữa mở đích ở tab mới khi dòng có đích | `bamDong.test.tsx` |
| Nút Xem ở Đơn thư phường/xã và Đơn trùng | Mở trang xem `/petitions/:id` (trước đây mở thẳng form sửa) | `WardPetitionsPage.test.tsx` |
| Cài đặt hệ thống | Nhóm "Hành vi danh sách", ô chọn đủ 5 giá trị, lưu xong màn đang mở nhận giá trị mới | `SettingsPage.bamDong.test.tsx`, `giao-dien.spec.ts`, migration `20261008090000_bam_dong_settings` |

## 2026-10-06 — v0.73.0.0: Tiếp nhận và quản lý Vụ việc

| Năng lực của IncidentListPageShell | Hành vi trong release | Bằng chứng |
|---|---|---|
| Hai view tiếp nhận/phân loại và quản lý | Reuse shell/form/Incident; management gồm hồ sơ đã nhận và legacy chưa xác minh, loại bản source có handled link | Predicate 4/4, HTTP/DB và form UAT |
| Giao và nhận riêng | Inbox chờ nhận, nhận giữ ID/STT/legal status/ngày đề xuất/hạn | DB 16/16, browser handoff; sai tổ/READ/stale/replay được kiểm |
| Thẻ giai đoạn, lọc/URL, tìm kiếm và xuất | Giữ bộ cột/STT/sort/density/shell hiện hữu; thêm stage, lịch sử sự kiện và trường bỏ trống vào cùng predicate list/stats/Excel | Full backend/frontend; HTTP 10/10, history URL/Back UAT |
| Row actions | Giữ result/merge/edit/assign/Word; pending và chưa nhận chặn hành động nghiệp vụ; khởi tố/transfer dùng command chuyên biệt | Modal 9/9; amendment browser 5/5 |
| Bulk assign/delete | Snapshot server ràng buộc ownership/status/stage/version; delete kiểm lại tài liệu/đơn liên quan | Race unit + controlled DB handoff/document races |
| History thiếu dữ kiện | Thông báo kết quả chỉ dựa trên event thật, không suy từ trạng thái hiện tại | History DB và browser/HTTP |

Phạm vi kiểm chứng là release Incident và các mapping/command liên quan. Backfill legacy và nghiệm thu toàn bộ ledger parity bốn thực thể được theo dõi riêng. Bằng chứng: `docs/releases/incident-workflow-0.73.0.0.md`, `docs/reviews/incident-production-release-review.md`.

## 2026-09-30 — Bộ lọc và Excel mọi trường

| Cách dùng | Đơn thư | Vụ án | Vụ việc | Ủy thác điều tra |
|---|---|---|---|---|
| Chọn điều kiện rồi Áp dụng; xóa lọc về trang đầu | ✅ | ✅ | ✅ | ✅ |
| Số dòng khớp, Excel đang xem, Excel mọi trường trong hàng thao tác lọc | ✅ | ✅ | ✅ | ✅ |
| Khoảng ngày nhanh | ✅ | ✅ | ✅ | ✅ |
| Bấm dòng mở chi tiết; sửa bằng nút riêng | ✅ | ✅ | ✅ | ✅ |

Excel mọi trường của Vụ án, Vụ việc và Ủy thác dùng nhãn biểu mẫu, một dòng mỗi hồ sơ.
Đối tượng, vật chứng và tài liệu được ghi vào sheet riêng, nối bằng mã định danh hồ sơ.
Quyền xem hồ sơ tương ứng đủ để xuất; phạm vi dữ liệu được kiểm lại khi đọc từng lô.
Quyền xuất riêng của Đơn thư giữ nguyên.

**Updated**: 2026-09-29 (đồng bộ tìm kiếm/xuất/thao tác hàng loạt cho Ủy thác điều tra và các shell dùng chung; đơn thư có bộ chọn ngày cạnh ô tìm kiếm dạng thẻ từ 28/09). Trước đó: 2026-09-16 (giới hạn khi tắt cờ `TIM_KIEM_THE` ở Đơn thư + Tổng hợp), 2026-09-15 (ô tìm kiếm dạng thẻ, M2–M6), 2026-09-09 (nút In trên cột Thao tác + STT cũ trong cột STT).
**Truth-of-record**: legacy commit `2cbdd90` (parent of `a8016b6` v0.57.0.0 deletion).
**Method**: testid extraction + registry inspection.

## v0.73.1.0 — Đồng bộ danh sách Vụ việc với Đơn thư

`IncidentListPageShell` giữ nguyên các năng lực đã có và bổ sung các điểm đồng nhất sau:

| Năng lực | Vụ việc | Quan hệ với Đơn thư |
|---|---|---|
| Thẻ giai đoạn và chip trạng thái | ✅ Một nguồn lọc; bỏ tab giai đoạn trùng chức năng | Cùng nhịp lọc và trạng thái URL |
| Tìm kiếm mọi cột được phép, kể cả cột ẩn và ngày EDTF/chữ tự do | ✅ | Cùng `OTimKiemThe` và khai báo tìm kiếm máy chủ |
| Danh sách, thống kê, Excel đang xem và Excel đầy đủ | ✅ Dùng cùng bộ điều kiện/kỳ thống kê | Cùng hợp đồng bộ lọc và quyền xuất |
| Sửa nhanh kết quả | ✅ Endpoint hẹp, optimistic lock, chỉ khi dòng có `quyenGhi` | Giữ command nghiệp vụ cho chuyển trạng thái có side effect |
| Capability theo từng dòng | ✅ Máy chủ trả `quyenGhi` | UI không suy quyền ghi từ quyền global |
| Chọn cột, mật độ, loading/error/empty và thao tác hàng loạt | ✅ | Dùng cùng cấu hình/shell chung |
| Word hàng loạt | ✅ Tối đa 100 hồ sơ, kiểm lại scope từng lô | Cùng manifest lỗi một phần |

Không xóa năng lực danh sách cũ. Các thay đổi mở rộng cách tìm, xuất và cập nhật kết quả; quy tắc pháp lý riêng của Vụ việc vẫn đi qua command nghiệp vụ tương ứng.

## Status v0.66 (chain complete)

- ✅ Cases (v0.63 PR1b): 8 actions + 5 filters via casesRowActions + casesListFilters.
- ✅ Incidents (v0.64 PR2): 4 actions + 4 filters. Transition+Prosecute → PR2-bis.
- ✅ Petitions (v0.65 PR3): 4 actions + 5 filters. Archive+Convert → PR3-bis.
- ✅ Comprehensive (v0.66 PR4): 3 polyglot actions (dispatched by row.recordType) + 5 filters.

## CI Gate (this file = process fix)

`.github/workflows/shell-parity-gate.yml`:
- Any PR modifying `*ListPageShell.tsx` MUST also update this matrix file.
- Bypass: `[parity-skip]` in PR title for refactor-only changes.

## v0.72.1.0 — Đồng bộ luồng danh sách và Ủy thác điều tra

Các shell dùng chung được mở rộng để Ủy thác điều tra có cùng cách dùng với Đơn thư,
Vụ việc và Vụ án. Các thay đổi trong bốn `ListPageShell` giữ một nguồn cấu hình chung cho
tìm kiếm, lựa chọn hàng, xuất dữ liệu và thao tác hàng loạt.

| Năng lực | Cases | Incidents | Petitions | Comprehensive | Ủy thác điều tra |
|---|---|---|---|---|---|
| Tìm kiếm theo cột và thẻ, lưu trong URL | ✅ | ✅ | ✅ | ✅ | ✅ THÊM MỚI |
| Excel theo phần đang xem | ✅ | ✅ | ✅ | ✅ | ✅ THÊM MỚI |
| Excel mọi trường có quyền | ✅ | ✅ | ✅ | theo từng loại | ✅ THÊM MỚI |
| Word hàng loạt | ✅ | ✅ | ✅ | theo từng loại | ✅ THÊM MỚI |
| Chọn hàng và thao tác hàng loạt | ✅ | ✅ | ✅ | ✅ | ✅ THÊM MỚI |
| Máy chủ ép đúng loại hồ sơ và phạm vi ghi/xuất | ✅ | ✅ | ✅ | ✅ | ✅ THÊM MỚI |
| Thống kê dùng cùng điều kiện với danh sách | ✅ | ✅ | ✅ | ✅ | ✅, 4 trạng thái phản hồi |

Các thay đổi nhỏ trong `IncidentListPageShell`, `PetitionListPageShell` và
`ComprehensiveListPageShell` nối hành động Word/Excel dùng chung; không xóa cột, bộ lọc hay
hành động hiện có. `CaseListPageShell` bổ sung các tham số chung để danh sách và thống kê
không lệch nhau. Màn Ủy thác vẫn buộc `caseType=UY_THAC_DIEU_TRA` tại máy chủ cho cả xem,
ghi và xuất; màn Vụ án thường mặc định `caseType=REGULAR`.

## v0.72.0.0 — Sắp xếp danh sách (feat/list-sort-newest-first)

Bổ sung năng lực MỚI cho cả ba shell, không có ở bản cũ (legacy `2cbdd90` cũng không có):

| Năng lực | Cases | Incidents | Petitions | Ghi chú |
|---|---|---|---|---|
| Bấm tiêu đề cột để sắp | ✅ | ✅ | ✅ | `ColumnDef.sortKey` + `SortableHeader`, có `aria-sort` |
| Thứ tự lưu trong địa chỉ trang | ✅ | ✅ | ✅ | `useListSort` (tiền tố riêng mỗi shell) |
| Sắp mặc định mới→cũ theo ngày nhận | ✅ `ngayDeXuat` | ✅ `ngayDeXuat` | ✅ `receivedDate` | trước đây cả ba dùng `createdAt` |
| Cột "Ngày tiếp nhận" | ✅ THÊM MỚI | ✅ THÊM MỚI | ✅ đã có ("Ngày nhận") | |
| Cột "Ngày tạo" | ✅ đã có | ✅ đã có | ✅ THÊM MỚI | có chú giải: hồ sơ di trú cùng một ngày |
| Đánh dấu ngày phi lý | ✅ | ✅ | ✅ | `DateCell`, ngoài khoảng 1900–2100 |

**Không xoá năng lực nào.** Mọi hành động và bộ lọc sẵn có giữ nguyên; thay đổi chỉ thêm
cột và khả năng sắp xếp.

Cơ sở chọn trường sắp (đo trên dữ liệu thật 2026-08-24): `createdAt` giống hệt nhau ở toàn
bộ hồ sơ di trú (45.459 đơn thư và 4.713 vụ việc cùng MỘT ngày), nên không dùng được.
`cases.receiveDate` chỉ có 2/3.304 hồ sơ → phải dùng `ngayDeXuat` (98,8%).

## v0.73.0.0 — Danh sách theo bố cục hệ cũ (feat/danh-sach-giong-he-cu)

Cán bộ vừa chuyển sang hệ mới yêu cầu ba trang danh sách **giống hệ cũ**. Đối chiếu ảnh
chụp hệ cũ cho thấy khoảng cách nằm ở GIAO DIỆN, không ở dữ liệu: mọi cột hệ cũ đều đã có
sẵn trong cơ sở dữ liệu, chỉ là không được hiện.

### Cột bổ sung

| Cột hệ cũ | Cases | Incidents | Petitions | Nguồn dữ liệu · độ phủ thật (25/08) |
|---|---|---|---|---|
| **Tóm tắt nội dung** | ✅ THÊM MỚI | ✅ THÊM MỚI | ✅ THÊM MỚI | `moTaChiTiet` 98% · `description` 99,98% · `summary` 99,99% |
| Nguồn đơn/Đơn vị giao | — | — | ✅ THÊM MỚI | `nguonDon` 99,9% |
| Kết quả xử lý, giải quyết khác | — | ✅ THÊM MỚI | ✅ THÊM MỚI | `ketQuaXuLy` 54% · `ketQuaXuLyKhac` 24% |
| Người nhập | ✅ THÊM MỚI | ✅ THÊM MỚI | ✅ THÊM MỚI | `createdBy` · `canBoNhap` · `enteredBy` |
| Thao tác ở ĐẦU, ngay sau ô tick | ✅ | ✅ | ✅ | **CỐ Ý KHÁC hệ cũ** — xem ghi chú dưới |
| Mã hồ sơ hiện dạng ngắn `26-11171` | ✅ | ✅ | ✅ | `formatHoSoCode` — chỉ đổi HIỂN THỊ, dữ liệu giữ nguyên |

### Cột NGÀY mở cho tìm kiếm (21/09/2026)

Anh nêu "hiện tại cũng không thể search theo ngày". Đo trên dữ liệu thật: mỗi màn chỉ có 3–4 thẻ
ngày, mà thẻ "Hạn xử lý" của Đơn thư khớp **0 hồ sơ** (cột `deadline` rỗng sạch trên 46.741 đơn),
trong khi các cột đầy dữ liệu lại không tìm được.

Mỗi cột dưới đây khai **cả** một trường tìm kiếm **và** một cột bảng `optional: 'hide'` — cổng
`timKiemCotKhai` đòi mọi trường tìm được phải có cột mang nó, và đòi hỏi ấy đúng: tìm theo một
thứ không bao giờ xem được là nửa vời. Danh sách **đo riêng từng màn**, không chép của nhau.

| Cột ngày | Cases | Incidents | Petitions | Số hồ sơ có dữ liệu (đo 21/09) |
|---|---|---|---|---|
| Ngày tiếp nhận (`receivedDate`) | — | — | ✅ THÊM MỚI | 46.741 |
| Ngày tiếp nhận nguồn tin | — | ✅ THÊM MỚI | ✅ THÊM MỚI | 3.039 · 44.367 |
| **Ngày viết đơn** | ✅ THÊM MỚI | ✅ THÊM MỚI | ✅ THÊM MỚI | 338 · 298 · 41.820 |
| Ngày giao đơn vị giải quyết | — | ✅ THÊM MỚI | ✅ THÊM MỚI | 365 · 25.386 |
| Ngày phiếu chuyển | ✅ THÊM MỚI | ✅ THÊM MỚI | ✅ THÊM MỚI | 1.717 · 86 · 9.315 |
| Ngày cấp CCCD | ✅ THÊM MỚI | ✅ THÊM MỚI | ✅ THÊM MỚI | 219 · 37 · 2.168 |
| Ngày QĐ phân công nguồn tin | — | ✅ THÊM MỚI | — | 474 |
| Ngày nhận (`receiveDate`) | ✅ THÊM MỚI | — | — | 3.339 |
| Ngày khởi tố | ✅ THÊM MỚI | — | — | 787 |

**Hồ sơ ngày THIẾU thành phần**: ~4.400 đơn thư mang `ngayVietDonEdtf` = `2026-12-XX` với cột
ngày thật rỗng. Khai `cotEdtf` thêm một nhánh OR rời nhau để gõ `12/2026` hay `2026` tìm ra
chúng; gõ đủ `15/12/2026` thì KHÔNG khớp — hệ không biết ngày ấy, bịa là sai.

**Ba khoá thành khoá CHUNG** (`ngayVietDon`, `ngayPhieuChuyen`, `ngayCapCCCD`) vì cả ba thực thể
đều có: màn Tổng hợp nay lọc được theo chúng.

#### Bảng cuộn ngang — vá 25/08/2026

Anh báo "thiếu scroll ngang". Vùng cuộn không hề thiếu: `TABLE_WRAPPER` là `overflow-x-auto`
từ lâu. Thứ thiếu là **cái để tràn ra** — ô không cấm chữ xuống dòng nên bề rộng tối thiểu
của bảng tụt rất thấp, bảng luôn vừa khít khung chứa, và 13 cột bị ép vào bề ngang khung với
chữ vỡ vụn ba bốn dòng.

| Hạng mục | Trước | Sau |
|---|---|---|
| Ô dữ liệu | xuống dòng tự do | **một dòng** (`whitespace-nowrap`) |
| Tiêu đề cột | xuống dòng | **giữ nguyên** — nhãn 45 ký tự không được quyết bề rộng cột |
| Cột chữ tự do | không trần | `TABLE_CELL_TRUNCATE` (trần 20rem + cắt đuôi) |
| Cột Tóm tắt | tự cắt 150 ký tự | **giữ nguyên** — `SummaryCell` tự lo |
| Ô tick + Thao tác khi cuộn | trôi mất | **ghim mép trái** |
| Nền ô ghim | đặt cứng `bg-white` | **nền thật của hàng** |

Ghi chú: cần ghim cột Thao tác vì bảng nay cuộn thật — không ghim thì cột vừa đưa lên đầu sẽ
trôi khỏi màn hình ngay khi cuộn, mất đúng cái lợi vừa làm.

Vá kèm hai lỗi có sẵn: ô ghim đặt cứng nền trắng nên hàng đang chọn / hàng quá hạn hiện một
vệt trắng lệch màu ở mép trái; và ô tick hàng tiêu đề dùng `bg-slate-50` lệch tông với hàng
tiêu đề `#003973/5`.

#### Bề rộng cột lấy từ số đo dữ liệu thật — 25/08/2026

Có thanh cuộn rồi nhưng bề rộng cột vẫn do **chuỗi dài nhất trong cột** quyết, không do người
thiết kế quyết: bố cục bảng `auto` lấy bề rộng nội dung tối thiểu làm mốc, mà ô đang
`whitespace-nowrap` nên `width` khai trên cột bị bỏ qua và `truncate` không bao giờ cắt.

Bật `table-fixed` cho ba bảng này để `width` thành lệnh, rồi đặt bề rộng theo **số đo trên
bản chạy thật** (độ dài nội dung, trung vị / phân vị 90):

| Cột | Đơn thư | Vụ việc | Vụ án | Bề rộng |
|---|---|---|---|---|
| Tóm tắt nội dung | 350 / 973 | 855 / 1776 | 309 / 1332 | **30rem** — rộng nhất |
| Kết quả xử lý | 39 / 85 | — | — | 16rem |
| Tên cá nhân… | 16 / 38 | *(xem dưới)* | 40 / 117 | 14-16rem |
| Nguồn đơn | 9 / 33 | — | — | 12rem |
| STT / mã hồ sơ | 9 / 9 | — | — | 7rem |

Anh nêu đích danh: Tóm tắt phải rộng hơn Tên cá nhân. Có ca kiểm chốt điều đó ở cả ba trang.

**Cảnh báo dữ liệu (chưa xử lý):** 4.598/4.716 vụ việc — **97,5%** — có ô "Tên" trùng y hệt ô
"Tóm tắt"; di trú hệ cũ đổ mô tả vào cả hai cột. Bề rộng cột Tên của Vụ việc vì vậy đặt theo
NGHĨA của cột (tên người / cơ quan) chứ không theo độ dài đang có — đặt theo độ dài đang có là
hợp thức hoá lỗi dữ liệu và tốn thêm 30rem để hiện lại đúng thứ cột bên cạnh đã hiện.

##### Vá tiếp: chữ đè sang cột bên (anh chụp màn hình 25/08/2026)

Đặt bề rộng cố định xong thì lộ ra vế còn thiếu: ô `whitespace-nowrap` mà **không**
`overflow-hidden` thì bản ghi dài hơn cột sẽ tràn ra và **vẽ đè** lên cột bên cạnh. Trên Vụ
việc, mã `VV-LEGACY-TamDinhChi_vu_viec_21_…` (~35 ký tự) trong cột STT rộng 7rem đè lên cột
"Tên cá nhân" — hai dòng chữ chồng nhau, không đọc được cột nào.

`whitespace-nowrap` và `overflow-hidden` là một **cặp**, không phải hai lựa chọn độc lập. Đã
thêm `overflow-hidden text-ellipsis` vào `TABLE_CELL`. Menu "Thao tác khác" không bị cắt vì
nó render qua portal ra `document.body`.

Ghi chú còn lại: 121 vụ việc mang mã tạm `VV-LEGACY-…` nay hiện dạng cắt cụt (`VV-LEGACY-T…`).
Cắt cụt đúng hơn là đè chữ, nhưng mã ấy vẫn vô nghĩa với cán bộ — gốc rễ là những hồ sơ chưa
suy được mã từ nguồn `TamDinhChi_vu_viec_21` (không có `nam`/`stt`), chưa xử lý.

#### Bộ cột mặc định = bộ hệ cũ, phần còn lại bật/tắt kiểu Odoo — 25/08/2026

Anh gửi ba ảnh hệ cũ và yêu cầu cột hiện mặc định **đúng như ảnh**, phần còn lại ẩn đi và cho
tích để hiện lại như treeview Odoo. Đối chiếu ba ảnh: **cả ba màn hình hệ cũ dùng chung MỘT
bộ 9 cột** — STT · Ngày đề xuất · Nguồn đơn/Đơn vị giao · Tên cá nhân… · Tóm tắt nội dung ·
Đơn vị giải quyết · Kết quả xử lý, giải quyết khác · Người nhập · Thao tác.

Anh chốt ba điểm: Thao tác **giữ ở đầu** (yêu cầu 25/08 thắng ảnh hệ cũ); Trạng thái **giữ
hiện sẵn** (hệ cũ không có khái niệm này, hệ mới có 15 trạng thái và có chip lọc theo chúng);
lựa chọn lưu ở **trình duyệt**, đúng cách Odoo làm.

| | Đơn thư | Vụ việc | Vụ án |
|---|---|---|---|
| Luôn hiện, không vào menu | Thao tác · STT | Thao tác · STT | Thao tác · STT |
| Tích sẵn | 8 cột hệ cũ + Trạng thái | 7 cột + Trạng thái | 8 cột hệ cũ + Trạng thái |
| Chưa tích | Đối tượng bị tố · Hạn xử lý · Ngày tạo | Điều tra viên · Hạn xử lý · Ngày tạo | Nguồn đơn/Đơn vị giao · Điều tra viên · Ngày tạo |
| Bề rộng bộ mặc định | ~96rem (1.544px) | ~94rem (1.496px) | ~101rem (1.616px) |

Bộ mặc định vừa một màn hình; bật thêm cột thì tổng vượt bề ngang và thanh cuộn ngang xuất
hiện — đúng điều anh nêu.

**Cột thêm mới cho Vụ án** (hệ cũ có, hệ mới thiếu): `nguonDon` phủ **89,9%** (3.038/3.380) và
`ketQuaXuLyKhac` phủ **6,6%** (222/3.380). Cột thứ hai sẽ gần như trống — thêm vì hệ cũ có, và
ảnh hệ cũ anh gửi cũng đang trống ở cột ấy. API danh sách vụ án dùng `select` tường minh nên
đã mở thêm hai trường ở máy chủ, có ca kiểm chốt.

**Nhãn đổi theo chữ hệ cũ:** "Ngày nhận" / "Ngày tiếp nhận" → **"Ngày đề xuất"**; "Đơn vị"
(vụ án) → **"Đơn vị giải quyết"**.

#### Đọc thẳng mã nguồn ba màn hệ cũ — 27/08/2026 (tối)

Anh chỉ đúng đường: menu **"Phân loại đơn, vụ việc, vụ án"** → `/doi-1/don-thu`,
`/doi-1/vu-viec-da-phan-loai`, `/doi-1/vu-an-da-phan-loai`. Em đăng nhập (CHỈ ĐỌC) và lấy
phần khai cột trong mã nguồn từng màn. **Cả ba màn khai cùng một bộ cột:**

```
STT · Ngày đề xuất · Nguồn đơn/Đơn vị giao · Tên cá nhân, cơ quan, tổ chức cung cấp, bị hại
· Tóm tắt nội dung · Đơn vị giải quyết · Kết quả xử lý, giải quyết khác · Người nhập · Thao tác
```

Hệ cũ **tắt cột bằng cách chú thích dòng khai** chứ không xoá. Ba cột đang tắt ở cả ba màn:
`bi_can_info` (Đối tượng bị can) · `don_vi_ten` (Đơn vị) · `stt_cu` (STT cũ).

Trường mà mỗi cột đọc — xác nhận trực tiếp bốn bản vá cùng ngày:

| Cột hệ cũ | Trường hệ cũ |
|---|---|
| Ngày đề xuất | `ngay_de_xuat` |
| Tên cá nhân, cơ quan… | `ten_ca_nhan_co_quan_to_chuc_cung_cap` |
| Tóm tắt nội dung | `tom_tat_noi_dung` |
| Đơn vị giải quyết | `don_vi_giai_quyet` |
| Người nhập | `nguoi_them_ten` |

**Sắp mặc định của hệ cũ là `stt` TĂNG dần.** Anh yêu cầu giảm dần, nên hệ mới để giảm dần —
khác hệ cũ, có chủ ý.

Hai chỗ phải sửa sau khi đọc đúng màn:

- **Vụ án** thiếu cột "Nguồn đơn/Đơn vị giao" — trước đó ẩn đi vì đo màn `/VuAn`, một màn
  KHÁC. Nay hiện.
- **Vụ án** giữ cả "Đối tượng bị can": màn `/VuAn` có cột ấy và anh chốt 26/08/2026 lấy
  `/VuAn` làm chuẩn, còn màn 27/08 anh chỉ thì tắt nó. Hai lần chốt khác nhau vì hai màn khác
  nhau — giữ cả hai vì cả hai đều có dữ liệu thật, bỏ cột nào cũng là lấy đi một thứ cán bộ
  đang nhìn thấy.

Hai cột hệ cũ **không dựng được**, đã đo: "Đơn vị" (`don_vi_ten` — hệ cũ suy tên lúc chạy,
bản gốc 0 bản ghi, mã đơn vị ánh xạ ra nhiều tên) và "Đối tượng bị can" của Vụ việc
(`bi_can_info` rỗng ở cả 5.000 hồ sơ mẫu). Dựng cột rỗng cho khớp danh sách là bịa.

Cổng `boCotMacDinhKhopHeCu.gate.test.ts` chốt bộ cột mặc định của ba màn.

#### Rà soát TỪNG CỘT ba màn so bản gốc hệ cũ — 27/08/2026 (chiều)

Anh yêu cầu kiểm từng cột, và thêm yêu cầu sắp xếp theo STT. Em so từng ô, từng hồ sơ, trên
54.736 hồ sơ di trú — mỗi hồ sơ mang nguyên bản ghi gốc trong `legacyRaw`.

Không cột nào **hụt** dữ liệu, và bộ cột mặc định đã khớp hệ cũ. Nhưng **bốn cột đầy dữ liệu
mà nội dung không phải thứ hệ cũ hiển thị**:

| Màn | Cột | Đang đọc | Phải đọc | Số đo |
|---|---|---|---|---|
| Đơn thư | Ngày đề xuất | `receivedDate` = ngày **tiếp nhận** | `ngayDeXuat` | lệch **29.026**/46.499 |
| Đơn thư | Tóm tắt nội dung | `summary` (bản rút gọn) | `detailContent` | lệch 58, hụt 1 |
| Vụ việc | Tên cá nhân… | `doiTuongCaNhan` = **đối tượng bị tố** | `benVu` | khớp gốc **0%** |
| Vụ án | Tên cá nhân… | `name` = **tên vụ án** | `tenCungCap` | khớp gốc **0%** |

Form đã trỏ đúng cả bốn từ trước — chỉ danh sách lệch. Bỏ luôn dự phòng `|| r.name` của Vụ
việc: rơi về tên vụ việc là bịa dữ liệu vào ô mà hệ cũ để trống.

**Hệ quả nhìn thấy được:** cột "Tên cá nhân…" của Vụ án trống ở **2.613/3.359** dòng, vì hệ
cũ chỉ có 746 hồ sơ điền ô ấy. Đó là đúng.

Các cột còn lại khớp bản gốc **100%**, và "Người nhập" cũng đúng: 25 mã cán bộ hệ cũ, mỗi mã
ánh xạ đúng một tài khoản hệ mới, 0 mã lệch.

Cổng `cotDanhSachPhaiTroDungCotForm.gate.test.ts` nay duyệt **mọi nhãn** của cả ba màn thay
vì chốt từng nhãn một — nhãn nào có trong bố cục hệ cũ thì cột danh sách phải trỏ đúng cột
form ghi.

#### Sắp xếp mặc định theo STT giảm dần, bấm tiêu đề đổi chiều — 27/08/2026

> **Đã thay 19/09/2026:** anh yêu cầu mặc định sắp theo **Ngày đề xuất giảm dần**; STT lùi xuống làm khoá
> thứ hai (cùng ngày thì số lớn trước), rồi `id`. Cột STT vẫn bấm được. Xem `thenBy` trong
> `backend/src/common/utils/list-sort.util.ts`.

Anh yêu cầu. Mã hồ sơ là chuỗi `"2026-11171"` nên sắp thẳng trên nó ra sai thứ tự
(`2026-9395` đứng sau `2026-11171`). Thêm cột số `sttSort` do **trigger của CSDL** giữ — mã
được sinh ở nhiều đường nên tính trong mã ứng dụng kiểu gì cũng sót một đường.

Mã không đúng dạng `năm-số` cho ra NULL và chìm xuống cuối: đơn thư 426 · vụ việc 250 · vụ
án 330 (trong đó 218 mã rỗng).

#### Cột "Đơn vị giải quyết" đọc `donViGiaiQuyet`, không đọc `unit` — 27/08/2026

Anh chỉ ra trên ảnh chụp hệ cũ: cột ấy không có dữ liệu. Đo lại thì hỏng thật, và hỏng hoàn
toàn — ba lớp (ô form · cột danh sách · bộ lọc) của Đơn thư và Vụ án đều trỏ `unit`, trong khi
bộ di trú đổ vào `donViGiaiQuyet`.

| Cột | Đơn thư | Vụ án | Vụ việc |
|---|---|---|---|
| `unit` (đang đọc trước 27/08) | 0 | 0 | — |
| `donViGiaiQuyet` (dữ liệu thật) | 46.642 | 3.286 | 4.203 |

Lược đồ tách hai khái niệm: `unit` là đơn vị **tiếp nhận**, `donViGiaiQuyet` là đơn vị **giải
quyết**. Hệ quả kép — danh sách hiện dấu gạch mọi dòng, và bộ lọc theo đơn vị không bao giờ ra
kết quả. Quy cả ba màn về `donViGiaiQuyet` (Vụ việc vốn đã đúng). `unit` giữ trong lược đồ cho
"đơn vị tiếp nhận" — hiện chưa có ô nhập nào, khai vào nợ kỹ thuật.

Cổng `o-form-va-cot-danh-sach-phai-trung-cot.gate.spec.ts` chốt sáu nhánh của cùng một cột: ô
form · cột danh sách · bộ lọc `getList`/`getStats` · đường đọc · đường tạo · đường sửa.

**Vụ việc KHÔNG THỂ có cột "Nguồn đơn/Đơn vị giao"** — bảng `incidents` không có trường
`nguonDon`. Không bịa cột rỗng; cần quyết có bổ sung trường hay không.

#### Vụ án lấy `/VuAn` làm màn chuẩn, không phải `/doi-1` — 26/08/2026

Lần chốt 25/08 gộp ba ảnh hệ cũ thành "một bộ 9 cột chung". Đối chiếu lại trực tiếp trên hệ cũ
ngày 26/08 cho thấy điều đó **sai với riêng màn Vụ án**: `/doi-1` (DS đơn, vụ việc, vụ án) và
`/VuAn` (Danh sách vụ án) khác nhau đúng **một cột — cột thứ ba**:

| | `/doi-1` | `/VuAn` |
|---|---|---|
| Cột 3 | Nguồn đơn/Đơn vị giao | **Đối tượng bị can** |

Anh chốt màn chuẩn cho `/cases` là **`/VuAn`**. Vì vậy:

- Thêm cột **`Đối tượng bị can`** ở vị trí thứ ba, tích sẵn. Nguồn dữ liệu là bảng `subjects`
  (`type = SUSPECT`) — **không** dùng ô văn bản `nghiVanDoiTuong`: ô ấy là nghi vấn ban đầu ở
  tab Thông tin, còn cột hệ cũ in danh sách bị can đã khởi tố.
- `Nguồn đơn/Đơn vị giao` chuyển sang **chưa tích** (vẫn bật lại được từ menu chọn cột), vì
  `/VuAn` không có cột ấy. Không xoá — ai quen màn `/doi-1` vẫn dùng được.
- Máy chủ cắt sẵn ở **5 tên** (`LIST_SUSPECT_NAMES_LIMIT`); phần dư hiển thị `+N` suy từ
  `subjectsCount` đã có. Bảng dùng bố cục cố định nên một hồ sơ nhiều bị can mà in hết sẽ kéo
  dòng cao bất thường.

Bộ cột mặc định của Vụ án nay là: Thao tác · STT · Ngày đề xuất · **Đối tượng bị can** ·
Tên cá nhân… · Tóm tắt nội dung · Đơn vị giải quyết · Kết quả xử lý, giải quyết khác ·
Người nhập · Trạng thái.

Nút chọn cột đặt ở **thanh công cụ** cạnh nút "Bộ lọc", không ở góc phải hàng tiêu đề như
Odoo: bảng của ta cuộn ngang, nút ở hàng tiêu đề sẽ trôi khỏi màn hình đúng lúc cần nó nhất.

#### Kỳ thống kê áp cho thẻ số · danh sách · badge menu — 25/08/2026

Anh yêu cầu mọi con số đếm tính theo một **kỳ cấu hình được** trong Cài đặt hệ thống. Anh
chốt: kỳ áp cho **cả thẻ lẫn danh sách** (hai bên không được nói hai con số); **admin đặt mặc
định, cán bộ đổi tạm** trên trang.

| Khoá cấu hình | Giá trị | Mặc định |
|---|---|---|
| `THONG_KE_KY` | tháng · quý · năm hiện tại · khoảng tuỳ chọn · tất cả | **tháng hiện tại** |
| `THONG_KE_TRUONG_NGAY` | ngày tiếp nhận · ngày tạo | **ngày tiếp nhận** |

Một hàm duy nhất tính kỳ (`giaiKyThongKe` + `apDungKyVaoWhere`) cho **bảy** chỗ đếm: danh sách
và thống kê của ba module, cộng badge menu. Ca kiểm so **thẳng điều kiện truy vấn** của
`getStats` với `getList` — so hai con số thì chúng có thể tình cờ bằng nhau.

Giao diện: nhãn kỳ trên thanh thẻ lấy từ kỳ **máy chủ thật sự đã áp**, không phải kỳ giao diện
tự đoán. Ô "Tính theo" khai vào registry lọc sẵn có, **không** dựng bộ chọn ngày thứ hai.

**ĐỔI HÀNH VI:** hai ô ngày của **Vụ án** trước đây lọc theo `createdAt`, khác hẳn Đơn thư
(`receivedDate`) và Vụ việc (`ngayDeXuat`) — mà hồ sơ di trú dồn chung MỘT ngày tạo nên bộ lọc
ấy gần như không lọc được gì. Nay theo `ngayDeXuat` như hai module kia.

**Hai điều chưa xử lý, cần quyết riêng:** badge menu không lọc theo phạm vi dữ liệu (cán bộ
thấy con số toàn đơn vị); và badge đếm khác thẻ số (badge: vụ án REGULAR, vụ việc/đơn thư chưa
giải quyết — thẻ: tất cả). Giữ nguyên ngữ nghĩa cũ, có ca kiểm ghi rõ.

#### Cột Điều tra viên: sửa thứ tự họ tên — 25/08/2026

Anh báo ô "Điều tra viên chính" hiện "Thành Phường Tân". Gốc bệnh không nằm ở danh mục
phường/xã mà ở phép ghép họ tên: cơ sở dữ liệu lưu `lastName` = họ và tên đệm, `firstName` =
tên gọi, còn mã ghép `[firstName, lastName]` theo quy ước tiếng Anh.

Cột "Điều tra viên" trên cả ba shell dùng chung phép ghép ấy nên cũng sai. Nay dùng hàm chung
`lib/hoTen.ts` (họ trước, tên sau) — một nơi duy nhất quyết định thứ tự, thay cho 19 chỗ chép
tay. 256/257 tài khoản có cả hai trường nên lỗi chạm gần như mọi cán bộ.

Không đổi cột nào, không đổi thứ tự cột — chỉ đổi cách hiển thị tên trong ô.

#### Vị trí cột Thao tác — một chỗ cố ý khác hệ cũ

24/08/2026 bản đầu chuyển Thao tác về **cuối** bảng cho giống hệ cũ. 25/08/2026 anh yêu cầu
ngược lại: đưa lên **đầu**, ngay sau ô tick, lý do là thao tác.

Lý do ấy đo được. Ba bảng rộng 10-13 cột nên phải cuộn ngang. Thao tác ở cuối thì mỗi lần
muốn bấm sửa/xoá một hồ sơ là phải cuộn sang phải, bấm xong cuộn ngược về để đọc hồ sơ kế
tiếp. Ở đầu thì nút nằm sẵn trong tầm nhìn ngay khi mở trang.

Hệ quả phụ tốt: cả hàng bấm được để mở hồ sơ, trừ ô tick và nút thao tác — xếp hai thứ ấy
cạnh nhau ở mép trái tạo một vùng điều khiển gọn, phần còn lại của hàng thuần tuý là "bấm
để mở".

Sau thay đổi này **cả năm bảng danh sách thống nhất** — Tra cứu tổng hợp và Ủy thác điều tra
vốn đã để Thao tác ở đầu từ trước, chỉ ba bảng này lệch.

**Chưa làm, cần anh quyết:** ô tick có `sticky left-0` nên vẫn ghim khi cuộn ngang, còn cột
Thao tác thì không. Nghĩa là cuộn sang phải một đoạn thì nút thao tác trôi khỏi màn hình.
Ghim luôn cột Thao tác sẽ trọn vẹn hơn, nhưng vướng một lỗi sẵn có: ô tick đang đặt cứng
`bg-white`, nên trên hàng đang chọn (`bg-blue-50`) hay hàng quá hạn, ô ghim vẫn trắng trong
khi phần còn lại của hàng đổi màu. Ghim thêm một cột nữa là nhân đôi lỗi ấy.

### Ngày viết đơn: giữ NGUYÊN VĂN chữ cán bộ gõ (21/09/2026)

Cán bộ gõ `../../2026, 31/01/2026 (đơn không có chữ ký người đứng đơn)` và bị chặn với "Năm
phải đủ 4 chữ số" — trong khi năm đã đủ bốn chữ số.

Đo bản sao prod, 47.169 đơn thư:

| | Số hồ sơ |
|---|---|
| Có chữ ngày viết đơn từ hệ cũ | 46.129 |
| Đọc ra được một ngày | 41.675 |
| **Không đọc được — chữ tự do** | **4.454** |

```
11/02/2022, 25/10/2022, 26/10/2022 (02 đơn), 27/10/2022 (03 đơn), …
19/4/2021 (03 đơn), 20/4/2021 (9 đơn), 21/4/2021, 22/4/2021 (04 đơn), …
Không ghi ngày
```

Đây là **hồ sơ gộp**: một hồ sơ ôm hàng chục lá đơn viết rải nhiều ngày, kèm số lượng mỗi
ngày. Ô này ở hệ cũ là ghi NGUYÊN VĂN như trên giấy, không phải một ngày. 4.454 hồ sơ ấy in
ra đúng chỉ vì bộ di trú cất bản gốc vào `legacyRaw` — form hệ mới KHÔNG nhập nổi, tức hệ đọc
được thứ nó không cho phép tạo ra.

**Quyết (anh chốt):** để nguyên chữ đã nhập và cho vào file Word, trên **cả ba màn**.

Một nhãn nay ghi bằng BA cột: ngày thật (lọc/sắp) · EDTF (ngày thiếu thành phần) · chữ nguyên
văn (in ra Word đúng từng chữ). Thứ tự đọc ở mọi nơi hiển thị:

    chữ NGUYÊN VĂN  →  EDTF  →  ngày thật  →  bản thô hệ cũ

Vụ việc và Vụ án nhận THÊM cả cột EDTF: trước đó hai màn ấy chỉ có cột ngày trơn nên
`../../2026` mất hẳn khi nhập — hỏng nặng hơn Đơn thư chứ không nhẹ hơn, chỉ là chưa ai báo.

Ô nhập KHÔNG chặn nữa, nhưng NÓI RA hệ hiểu gì ("Hiểu là ?/?/2026 … Toàn bộ chữ vẫn được in
nguyên văn"). Đọc thầm rồi giữ một phần là lớp mất-im-lặng đã phải vá hai lần ở chính ô này.

Cổng `cotDanhSachPhaiTroDungCotForm` được NỚI ĐÚNG CHỖ chứ không nới lỏng: thêm
`BO_COT_CUNG_NHAN` cho nhãn ghi bằng nhiều cột, và thêm một ca kiểm CHẶT HƠN đòi danh sách
phải đọc cột nguyên văn TRƯỚC — đọc EDTF hay ngày thật trước là quay lại đúng con bug.

Chưa làm: ô tìm kiếm "Ngày viết đơn" vẫn là thẻ kiểu ngày, gõ chữ vào đó trả 400.

### Cột Thao tác: bề rộng KHÔNG cho người dùng đặt (21/09/2026)

Cán bộ báo mất nút "In chứng từ" ở danh sách Đơn thư. Đo trên prod bằng chính tài khoản ấy:

| Màn | Ô Thao tác | Nút tràn khỏi ô |
|---|---|---|
| Đơn thư | **113px** | `btn-print`, `btn-action-menu` |
| Vụ việc | 192px | không |
| Vụ án | 192px | không |

Chỉ một màn hỏng. `style` thẻ `th`: Đơn thư `113px`, Vụ việc `12rem`. Bố cục cột đã lưu của
tài khoản ấy (`user_table_layouts`): `petitions -> actions: { width: 113 }` — bề rộng người
ấy kéo TỪ TRƯỚC khi có nút In, đè lên `12rem` khai trong mã, không bao giờ tự cập nhật.

Nội dung 5 nút chiếm 176px; `overflow: hidden` cắt hai nút cuối.

**Quyết:** `ColumnDef.khongDoiBeRong` — cột khai cờ này bỏ tay nắm kéo VÀ bỏ qua bề rộng đã
lưu. Đặt cho cột "Thao tác" ở **cả bốn** màn (Đơn thư · Vụ việc · Vụ án · Tổng hợp), không
riêng màn đang hỏng: ba màn kia cùng cấu trúc, hôm nay lành chỉ vì chưa ai kéo ở đó.

Cột này chứa nút icon cỡ cố định, số lượng do TA quyết chứ không do dữ liệu — nó không có lý
do gì để người dùng đặt bề rộng, và mỗi lần ta thêm một hành động là bề rộng đã lưu lại sai.

Bỏ QUA chứ không XOÁ dữ liệu: mọi người dùng tự lành ở lần tải kế tiếp, không cần lệnh vá dữ
liệu cho từng tài khoản, và mọi tuỳ chỉnh khác của họ giữ nguyên.

Xác minh trên prod (đưa cột về 12rem ngay trên trang đang chạy): 1920px 126→203px, 1366px
113→192px, 1280px 113→192px — không nút nào tràn.

Cổng: `cotThaoTacKhongNhanBeRongDaLuu.gate.test.ts` (hành vi + phạm vi bốn màn, cả hai gieo
lỗi đều đỏ) và `tools/do-cot-thao-tac.mjs` (đo toạ độ thật trên prod — jsdom không dựng hình
nên ca kiểm đơn vị không bao giờ thấy được lớp lỗi này).

### Bộ lọc bổ sung — khai vào registry `list-filters` sẵn có

Bản đầu (24/08) dựng một thẻ lọc RIÊNG tên `LegacyFilterPanel` đặt cạnh bộ lọc nâng cao có
sẵn từ v0.62. Đó là một mặt lọc THỨ HAI trên cùng màn hình, và nó sinh lỗi thật: trang Đơn
thư và Vụ án có hai ô "Từ ngày" dùng hai khoá địa chỉ trang khác nhau
(`petitions_from_date` với `petitions_fromDate`), không đồng bộ với nhau, nên đặt ngày ở ô
này thì ô kia vẫn trống và người dùng không có cách nào biết ô nào đang có hiệu lực.

25/08 gỡ hẳn thẻ ấy và khai các ô mới vào registry sẵn có. Mỗi trang giờ có **đúng một**
mặt lọc, nên câu hỏi "ô nào đang có hiệu lực" không còn tồn tại.

| Ô lọc | Cases | Incidents | Petitions | Khoá địa chỉ trang · cột máy chủ |
|---|---|---|---|---|
| STT (nhận cả `26-…` lẫn `2026-…`) | ✅ | ✅ | ✅ | `stt` → `caseCode` · `code` · `stt` |
| STT cũ | ✅ | ✅ | ✅ | `stt_cu` → `sttCu` (đã có chỉ mục) |
| Cán bộ nhập | ✅ `created_by` | ✅ `can_bo_nhap` | ✅ `entered_by` | cột thật của từng module |
| Từ ngày · Đến ngày | ✅ ĐÃ CÓ | ✅ THÊM MỚI | ✅ ĐÃ CÓ | `from_date` · `to_date` |
| Khoảng thời gian (5 mốc) | ✅ | ✅ | ✅ | chip `DateRangePresets`, ghi vào hai ô ngày trên |

Ca kiểm chốt hồi quy: mỗi trang chỉ có ĐÚNG MỘT ô "Từ ngày", và mọi khoá địa chỉ trang
trong một registry phải khác nhau — trùng khoá là đúng cơ chế đã sinh ra lỗi này.

### KHÔNG xoá năng lực nào

Chip trạng thái, thẻ thống kê bấm-để-lọc, sắp xếp theo cột, chọn nhiều dòng — **giữ nguyên
toàn bộ**. Anh chốt rõ: giống hệ cũ về nội dung và bảng lọc, nhưng không đánh đổi năng lực
mới lấy giao diện cũ. Có ca kiểm hồi quy chốt điều này ở cả ba shell.

### Cố ý KHÔNG dựng

- **Ô "Từ khóa" trong thẻ lọc** — thanh công cụ ngay trên đã có ô tìm kiếm; hai ô tìm trên
  một màn hình gây nhầm chứ không tiện.
- **"Đã chuyển đội khác"** và **"Tìm trường bỏ trống"** — hệ mới chưa có khái niệm tương
  đương; dựng theo phỏng đoán sẽ cho kết quả lọc sai mà cán bộ không biết.

## Summary (original audit, retained for reference)

| Page | Legacy actions | Legacy filters | Shell actions | Shell filters | MISSING |
|---|---|---|---|---|---|
| Cases | 8 | 5 | **0** | **0** | 13 |
| Incidents | 8 | 1+ | **0** | **0** | 9+ |
| Petitions | 9 | 5 | **0** | **0** | 14 |
| Comprehensive | 3 | 0 (visible) | **0** | **0** | 3 |
| **TOTAL** | **28** | **11+** | **0** | **0** | **39+** |

> Note: v0.61 restored *bulk* actions (export, assign, delete, restore) + chip counts. Matrix below tracks **single-row** actions + **advanced filters** only — those are still missing.

---

## Cases (`/cases`)

### Single-row actions

| testid (legacy) | Action | Status guard | Permission | Current shell | Status |
|---|---|---|---|---|---|
| `btn-view-{id}` | View detail (Eye) | — | — | ❌ missing | NEEDED |
| `btn-edit-{id}` | Edit (Pencil) | — | canEdit | ❌ missing | NEEDED |
| `btn-assign-{id}` | Phân công (UserCheck) | — | canDispatch | ❌ missing | NEEDED |
| `btn-manage-defendants-{id}` | Quản lý bị can (Users) | — | — | ❌ missing | NEEDED |
| `btn-manage-lawyers-{id}` | Quản lý luật sư (Briefcase) | — | — | ❌ missing | NEEDED |
| `btn-conclusion-{id}` | Kết luận điều tra (FileText) | — | — | ❌ missing | NEEDED |
| `btn-transfer-{id}` | Chuyển xử lý (ArrowRightLeft) | — | — | ❌ missing | NEEDED |
| `btn-delete-{id}` | Xóa vụ án (Trash2) | TIEP_NHAN only | canDelete | ❌ missing | NEEDED |

### Advanced filters

| testid (legacy) | Field | Type | Current shell | Status |
|---|---|---|---|---|
| `filter-from-date` | Từ ngày | date | ❌ missing | NEEDED |
| `filter-to-date` | Đến ngày | date | ❌ missing | NEEDED |
| `filter-unit` | Đơn vị | text | ✅ thẻ `donViGiaiQuyet` (15/09/2026) — `cases_unit=` cũ vẫn mở ra thẻ | DONE |
| `filter-investigator` | Điều tra viên | text | ✅ thẻ `dieuTraVien` — `cases_investigator=` cũ vẫn mở ra thẻ | DONE |
| `filter-charges` | Tội danh | text/FKSelect | ✅ thẻ `toiDanh` — `cases_charges=` cũ vẫn mở ra thẻ | DONE |

### Ô tìm kiếm dạng thẻ (15/09/2026) — Vụ án + Ủy thác điều tra

Cùng hành vi với Đơn thư (xem mục Petitions). Khai chung `backend/src/common/tim-kiem/khai/vu-an.khai.ts`
cho cả hai màn vì cùng bảng `cases`.

| Hành vi | Vụ án `/cases` | UTDT `/uy-thac-dieu-tra` |
|---|---|---|
| Ô thẻ thay ô chữ `q` | ✅ `cases_tk` → API `tk` (danh sách + `/cases/stats`) | ✅ `utdt_tk` → API `tk` (danh sách + `/cases/utdt-stats`) |
| Tham số cũ → thẻ | `q` `unit` `investigator` `charges` `stt` `stt_cu` | `q` `dv` (Đơn vị giao) `inv` (Điều tra viên) |
| Ô lọc chữ GỠ khỏi mặt lọc | Đơn vị, Điều tra viên, Tội danh, STT, STT cũ | Đơn vị giao, Điều tra viên (hiện lại khi cờ tắt) |
| Thẻ riêng | `doiTuongBiCan` (lọc qua `subjects` loại SUSPECT) | `ngayTiepNhan` `donViGiao` `soQuyetDinh` `doiTuongNghiVan` `toiDanh` `thoiHan` |
| Nhãn kỳ thống kê trên thanh thẻ | ✅ có sẵn | ✅ THÊM — `utdt-stats` nay trả `ky` |
| Cổng cột ↔ khai | `pages/__tests__/timKiemCotKhai.gate.test.ts` tính HỢP cột của hai màn, VÀ mỗi ô lọc chữ đã gỡ phải có cột mang khoá trên CHÍNH màn ấy | ← |
| Cột mang thẻ thay ô lọc đã gỡ | THÊM cột "Tội danh" (ẩn sẵn, `toiDanh`) — review 15/09 bắt: ô lọc Tội danh gỡ mà màn Vụ án không cột nào mang khoá | có sẵn cột Tội danh |
| Cột "Đối tượng nghi vấn" | — | ✅ đọc cột typed `nghiVanDoiTuong` (CÙNG cột thẻ lọc), metadata chỉ dự phòng; tab Ủy thác của form nay soi gương ô tab Thông tin |
| Công tắc khẩn | cờ `TIM_KIEM_THE` tắt → ô chữ `q` → `search`. Ô lọc chữ đã gỡ KHÔNG hiện lại | cờ tắt → ô chữ `q` + hai ô Đơn vị giao / Điều tra viên hiện lại |

### Header actions (verify shell has)

| testid (legacy) | Action | Current shell |
|---|---|---|
| `btn-refresh` | Refresh | ✅ via PageHeader |
| `btn-add-case` | Tạo mới | ✅ via PageHeader |
| `btn-advanced-filter` | Toggle Bộ lọc nâng cao | ❌ missing (no filter panel exists) |

### Delete modal

| testid (legacy) | Element | Current shell |
|---|---|---|
| `btn-cancel-delete` | Modal cancel button | ❌ missing (no delete UI) |
| `btn-confirm-delete` | Modal confirm button | ❌ missing (no delete UI) |

---

## Incidents (`/incidents`)

### Single-row actions

| testid (legacy) | Action | Current shell | Status |
|---|---|---|---|
| `btn-view-{id}` | View | ❌ missing | NEEDED |
| `btn-edit-{id}` | Edit | ❌ missing | NEEDED |
| `btn-assign` | Phân công | ❌ missing | NEEDED |
| `btn-transition` | Chuyển trạng thái | ❌ missing | NEEDED |
| `btn-confirm-transition` | Modal confirm transition | ❌ missing | NEEDED |
| `btn-prosecute` | Khởi tố | ❌ missing | NEEDED |
| `btn-confirm-prosecute` | Modal confirm prosecute | ❌ missing | NEEDED |
| `btn-delete` | Xóa | ❌ missing | NEEDED |
| `btn-action-menu` | ⋮ kebab | ❌ missing | NEEDED |

### Advanced filters

| testid (legacy) | Field | Current shell | Status |
|---|---|---|---|
| `filter-keyword` | Từ khóa | ❌ missing | NEEDED |
| (also need): `filter-loai-don-vu` enum | TO_GIAC \| TIN_BAO \| KIEN_NGHI_KHOI_TO | ❌ missing | NEEDED |
| (also need): `filter-reporter` | Người tố giác | ❌ missing | NEEDED |
| (also need): `filter-unit` | Đơn vị | ✅ thẻ `donViGiaiQuyet` (15/09/2026) — `incidents_unit=` cũ vẫn mở ra thẻ | DONE |
| `btn-advanced-search` | Toggle advanced filter | ❌ missing | NEEDED |

### Ô tìm kiếm dạng thẻ (15/09/2026) — Vụ việc

Cùng hành vi với Đơn thư (xem mục Petitions). Khai `backend/src/common/tim-kiem/khai/vu-viec.khai.ts`.

| Hành vi | Trạng thái |
|---|---|
| Ô thẻ thay ô chữ `incidents_q` → `incidents_tk` → API `tk` (danh sách + `/incidents/stats`) | ✅ |
| Tham số cũ → thẻ: `q` `unit` `stt` `stt_cu` | ✅ |
| Ô lọc chữ Đơn vị / STT / STT cũ GỠ khỏi mặt lọc | ✅ |
| `filter-reporter` (CCCD/SĐT người tố giác) Ở LẠI mặt lọc — không cột nào mang, không thành thẻ được | ✅ |
| Không kết quả → "Không tìm thấy với" + bỏ từng thẻ | ✅ |
| Cổng cột ↔ khai `pages/__tests__/timKiemCotKhai.gate.test.ts` | ✅ |
| Sửa thẻ của cột đang ẩn giữ đúng cột (không âm thầm thành "tất cả các cột") — cả 4 màn | ✅ |
| Không kết quả chỉ vì bộ lọc ở mặt lọc (ngày, cán bộ nhập) → "lọc không ra", không mời tạo mới — Vụ việc, Vụ án, Đơn thư | ✅ |
| Công tắc khẩn: cờ `TIM_KIEM_THE` tắt → ô chữ `q` → `search`. Ô lọc chữ Đơn vị / STT / STT cũ đã gỡ KHÔNG hiện lại (đường dẫn cũ `incidents_unit=` khi cờ tắt không lọc) | ✅ (giới hạn đã biết) |

### Header / bulk

| testid | Status |
|---|---|
| `btn-add-incident` | ✅ via PageHeader |
| `btn-refresh` | ✅ via PageHeader |
| `btn-export` | ✅ via v0.61 BulkActionBar |

---

## Petitions (`/petitions`)

### Single-row actions

| testid (legacy) | Action | Current shell | Status |
|---|---|---|---|
| `btn-view-{id}` | View | ❌ missing | NEEDED |
| `btn-edit-{id}` | Edit | ❌ missing | NEEDED |
| `btn-assign` | Phân công | ❌ missing | NEEDED |
| `btn-archive` | Lưu trữ | ❌ missing | NEEDED |
| `btn-convert-case` | Chuyển thành vụ án | ❌ missing | NEEDED |
| `btn-confirm-convert-case` | Modal confirm | ❌ missing | NEEDED |
| `btn-convert-incident` | Chuyển thành vụ việc | ❌ missing | NEEDED |
| `btn-confirm-convert-incident` | Modal confirm | ❌ missing | NEEDED |
| `btn-delete-{id}` | Xóa | ❌ missing | NEEDED |
| `btn-action-menu` | ⋮ kebab | ❌ missing | NEEDED |

### Advanced filters

| testid (legacy) | Field | Current shell | Status |
|---|---|---|---|
| `filter-from-date` | Từ ngày | ❌ missing | NEEDED |
| `filter-to-date` | Đến ngày | ❌ missing | NEEDED |
| `filter-sender` | Người gửi | ✅ thẻ `nguoiGui` trong ô tìm kiếm dạng thẻ (15/09/2026) — `petitions_sender=` cũ vẫn mở ra thẻ | DONE |
| `filter-status` | Trạng thái | ✅ chip + thẻ thống kê + thẻ `trangThai` | DONE |
| `filter-unit` | Đơn vị | ✅ thẻ `donViGiaiQuyet` (15/09/2026) — `petitions_unit=` cũ vẫn mở ra thẻ | DONE |
| `btn-advanced-search` | Toggle | ✅ nút "Bộ lọc" của Toolbar | DONE |

### Ô tìm kiếm dạng thẻ (15/09/2026)

Spec: `docs/superpowers/specs/2026-09-14-tim-kiem-dang-the-design.md`.

| Hành vi | testid / vai trò | Trạng thái |
|---|---|---|
| Ô thẻ thay ô chữ `petitions_q` | `o-tim-kiem-the`, `combobox` "Tìm kiếm trong danh sách" | ✅ |
| Thẻ trên URL | `petitions_tk=<khoá>~<giá trị>` (lặp khoá) → API `tk` | ✅ |
| Gợi ý = cột đang hiện | `ColumnDef.timKiem` + `truongGoiY` | ✅ cổng `pages/__tests__/timKiemCotKhai.gate.test.ts` (gộp cả ba thực thể) |
| Ô lọc chữ STT / STT cũ / Người gửi / Đơn vị | GỠ khỏi mặt lọc — thành thẻ | ✅ đường dẫn cũ → thẻ |
| Không kết quả | `list-page-shell-table-empty-filtered` + "Không tìm thấy với" + bỏ từng thẻ | ✅ |
| Công tắc khẩn | cờ `TIM_KIEM_THE` tắt → ô chữ `q` → `search` như cũ. **Bốn ô lọc chữ đã gỡ (Người gửi · Đơn vị · STT · STT cũ) KHÔNG hiện lại**: `features/petitions/list-filters.ts` gỡ hẳn khỏi registry, không có nhánh nào rẽ theo cờ — nên đường dẫn cũ `petitions_sender=` khi cờ tắt không lọc được | ✅ (giới hạn đã biết, 16/09/2026) |

### Header / bulk

| testid | Status |
|---|---|
| `btn-add-petition` | ✅ via PageHeader |
| `btn-refresh` | ✅ via PageHeader |
| `btn-export` | ✅ via v0.61 BulkActionBar |
| `btn-batch-export` | ✅ via v0.61 BulkActionBar |
| `btn-batch-clear` | ✅ via v0.61 useBulkSelection |
| `btn-guide` | ✅ giữ trong shell (verify) |
| Xuất Word hàng loạt | ✅ v0.70.3.0 — **chuyển** từ dropdown header sang BulkActionBar (`export-word`) |

---

## Comprehensive (`/comprehensive`)

### Tìm kiếm — lát mỏng thẻ `*` (15/09/2026)

| Hành vi | Trạng thái |
|---|---|
| Ô chữ `comp_q` → thẻ `*` (khoá chuẩn liên thực thể) tới CẢ BA API danh sách `/cases` `/incidents` `/petitions` | ✅ |
| Cùng thẻ ấy tới ba API thống kê (chế độ một loại) — số trên chip khớp dòng | ✅ |
| Cờ `TIM_KIEM_THE` tắt → `search` như trước. **Ba ô lọc chữ đã gỡ (Quận/Huyện · Trạng thái chung · Người tạo) KHÔNG hiện lại**: `features/comprehensive/list-filters.ts` chỉ còn hai ô ngày, không có nhánh nào rẽ theo cờ — nên đường dẫn cũ `comp_district=` khi cờ tắt không lọc được | ✅ (giới hạn đã biết, 16/09/2026) |
| Ô thẻ chọn cột + cột có khai `timKiem` | ✅ M4 (15/09/2026) — khai theo chip loại: "Tất cả" = khoá chung ba loại (bỏ kiểu chọn); một loại = khai đầy đủ loại ấy; thẻ không hợp lệ với chế độ hiện ĐỎ, không gửi |
| Thống kê chip khi có thẻ riêng một loại | ✅ loại không nhận đủ khoá thì KHÔNG gọi `/stats` (tránh 400 / số không lọc), chip để trống số |
| Mặt lọc: Quận/Huyện · Trạng thái (chung) · Người tạo | GỠ — từng khai mà không đi xuống API; nay là thẻ `donViGiaiQuyet` · `trangThai` · `nguoiNhap`, đường dẫn cũ `comp_district`/`comp_status`/`comp_created_by` mở ra thẻ |
| Mặt lọc: Từ ngày · Đến ngày | ✅ nay THẬT SỰ gửi xuống cả ba API (Vụ việc: `fromDateRange`/`toDateRange`) |
| Cột "Đơn vị" | đổi tên "Đơn vị giải quyết", đọc `donViGiaiQuyet` cả ba loại (bản cũ đọc `unit` — rỗng ở Vụ án) |
| Cột "Người nhập" | THÊM, ẩn sẵn, mang thẻ `nguoiNhap` |

### Single-row actions (polyglot: row type ∈ Case/Incident/Petition)

| testid (legacy) | Action | Current shell | Status |
|---|---|---|---|
| `btn-edit-{id}` | Edit (route per type) | ❌ missing | NEEDED |
| `btn-delete-{id}` | Xóa (route per type) | ❌ missing | NEEDED |
| `btn-transfer-{id}` | Chuyển xử lý | ❌ missing | NEEDED |

### Filters

Legacy Comprehensive had 7 filter fields (FilterData interface lines 29-36):
- `quickSearch`, `fromDate`, `toDate`, `district`, `status`, `createdBy`, `type`

All ❌ missing trong shell.

---

## Ô tìm kiếm dạng thẻ — Đối tượng + Luật sư (M4, 15/09/2026)

Cùng hành vi với Đơn thư / Vụ việc / Vụ án (xem các mục trên). Khai máy chủ
`backend/src/common/tim-kiem/khai/doi-tuong.khai.ts` và `luat-su.khai.ts`.

| Hành vi | Đối tượng (`ObjectListPageShell`) | Luật sư (`LawyerListPageShell`) |
|---|---|---|
| Ô thẻ thay ô chữ `q` | ✅ tiền tố theo loại: `objects_tk` · `victims_tk` · `witnesses_tk`; vẫn gửi `type` | ✅ `lawyers_tk` |
| Tham số cũ → thẻ | `<tiền tố>_q` → `*` | `lawyers_q` → `*` |
| Cột mang thẻ | Họ tên · CCCD · Vụ án (quan hệ `case: { is }`) · Trạng thái (mã) · Ngày tạo | Họ tên · Số thẻ · Văn phòng · Vụ án · Bị can / Thân chủ (quan hệ `subject: { is }`) · SĐT · Ngày tạo |
| Thẻ "tất cả các cột" | họ tên, CCCD, địa chỉ, SĐT (như ô tìm cũ) | họ tên, số thẻ, văn phòng, SĐT (như ô tìm cũ) |
| Phạm vi dữ liệu | [P0] máy chủ nối phạm vi vào AND — không còn gán `where.case` (thẻ Vụ án cùng quan hệ không đè được) | ← |
| Ký tự điều khiển trong URL | lọc ở `the.ts` (thẻ lẫn tham số cũ) — giữ ranh giới tin cậy của `sanitizeStringParam` | ← |
| Không kết quả | "Không tìm thấy với" + bỏ từng thẻ | ← |
| Cổng cột ↔ khai | `pages/__tests__/timKiemCotKhai.gate.test.ts` | ← |
| Công tắc khẩn | cờ `TIM_KIEM_THE` tắt → ô chữ `q` → `search` | ← |

## Cross-cutting v0.61 baselines (must NOT regress)

| Feature | testid pattern | Verify still works after PR1b |
|---|---|---|
| Bulk checkbox header | `bulk-select-all` | ✅ |
| Bulk checkbox row | `bulk-select-row-{id}` | ✅ |
| Status chips | `status-chip-{value}` | ✅ chip counts visible |
| Bulk action bar | `bulk-action-bar` | ✅ appears when selected |
| Bulk export | `bulk-action-export` | ✅ |
| Bulk delete | `bulk-action-delete` | ✅ |

---

## A11y gaps (Claude finding #8 — pre-existing in `ActionMenuPortal`)

| Feature | Status | Fix in PR1a |
|---|---|---|
| Escape closes menu | ✅ exists | — |
| Click outside closes | ✅ exists | — |
| Arrow Up/Down nav | ❌ missing | YES |
| Focus first item on open | ❌ missing | YES |
| Return focus to anchor on close | ❌ missing | YES |
| `role="menu"` + `role="menuitem"` | unverified | YES |
| Focus visible ring on items | unverified | YES |

---

## Action Plan (PR mapping)

- **PR1a (v0.62.0.0)**: Build registry infra + Modal Providers + a11y patch. Wire Lawyers + Subjects (existing, low-risk) as canary. NO new actions on Cases yet — canary validates pattern.
- **PR1b (v0.62.1.0)**: Register 8 Cases actions + 5 Cases filters. Wire CaseListPageShell. ✅ Anh's complaint #1 + #2 resolved for Cases.
- **PR2 (v0.63.0.0)**: Register 8 Incidents actions + 4 Incidents filters.
- **PR3 (v0.64.0.0)**: Register 9 Petitions actions + 5 Petitions filters.
- **PR4 (v0.65.0.0)**: Register 3 Comprehensive actions (polyglot) + 7 Comprehensive filters.
- **PR5 (v0.65.1.0)**: husky pre-commit + CI workflow blocking future swap PRs without parity matrix update. Also: implement `scripts/audit-shell-parity.mjs` (ts-morph) for automated matrix generation.

## Acceptance criteria

After all PRs ship, this matrix must show **0 ❌ missing** rows for Cases/Incidents/Petitions/Comprehensive single-row actions + advanced filters. Bulk + chip baselines must remain ✅.

---

## v0.70.0.0 — Phím tắt danh sách (cross-cutting, không đổi feature parity)

Bổ sung hook `useListShortcuts` (Alt+N thêm mới, Alt+R làm mới, Ctrl+K tìm kiếm)
**đồng nhất** cho cả 4 shell (Cases, Comprehensive, Incidents, Petitions) +
sửa 1 comment stale trong `PetitionListPageShell`. Đây là hành vi bàn phím
xuyên suốt, **không thêm/bớt cột/lọc/bulk-action** nên **không thay đổi ma trận
parity** ở trên — ghi nhận ở đây để thỏa gate `shell-parity-gate`.

---

## v0.70.0.3 — Gợi ý phím tắt cạnh nút (cross-cutting, không đổi feature parity)

Thêm `<ShortcutHint action="newRecord" />` (hiện `<kbd>Alt+N</kbd>`) cạnh nút
"Tạo mới" ở cả 4 shell (Cases, Comprehensive, Incidents, Petitions). Chỉ là gợi
ý phím tắt hiển thị, **không thêm/bớt cột/lọc/bulk-action** nên **không đổi ma
trận parity** — ghi nhận để thỏa gate `shell-parity-gate`.

---

## v0.70.3.0 — Xuất Word hàng loạt: DỜI vị trí + MỞ RỘNG (có đổi parity)

**Chỉ ảnh hưởng `PetitionListPageShell`.** Đây là thay đổi parity thật, không phải
refactor, nên ghi nhận đầy đủ:

**Gỡ khỏi header:** dropdown "Xuất Word (N)" màu hổ phách (`FileText` + `ChevronDown`,
danh sách 7 mã cứng từ `features/petitions/docTypes.ts` — file này đã xoá vì mồ côi).
Dropdown chỉ chọn được **1 mẫu** cho N đơn.

**Thêm vào thanh chọn:** bulk action `export-word` ("Xuất Word", `variant:'outline'`,
quyền `petitions/view`). Bấm → mở `BatchExportDocumentsModal` chọn **nhiều mẫu một
lượt** (danh sách lấy ĐỘNG từ CSDL qua `listExportTemplates`) → 1 file ZIP.

**Không mất tính năng nào**: modal mới là bản mở rộng thực sự của dropdown cũ
(1 mẫu → M mẫu). Để cả hai lối vào sẽ gây rối vì chúng làm hai việc khác nhau.

**Cột / bộ lọc / chip: KHÔNG đổi.** Các shell còn lại (Cases, Incidents,
Comprehensive) **không đụng tới** — `export-word` chỉ bật khi adapter được truyền
`onExportWord`, mặc định tắt.

**Hạ tầng bulk dùng chung có thêm 1 field optional** `BulkAction.skipConfirm`
(bỏ hộp xác nhận cho action tự mở UI kế tiếp). `undefined` → hành vi cũ nguyên vẹn,
nên 5 màn đang dùng `BulkActionBar` không đổi parity.

---

## v0.70.4.0 — Thẻ thống kê bấm được để lọc (có đổi parity, cả 3 shell)

**Ảnh hưởng CẢ BA shell**: `CaseListPageShell`, `IncidentListPageShell`,
`PetitionListPageShell`. Đây là thay đổi parity thật, không phải refactor.

**Thêm — thanh thẻ thống kê (`StatsCardsStrip`) nay là bộ lọc:** bấm thẻ lọc danh sách
theo nhóm trạng thái tương ứng. Thẻ đang chọn nổi bật và `aria-disabled` (không bấm lại);
thẻ "Tổng" bấm để bỏ lọc. Nút Back của trình duyệt quay lại được bộ lọc trước
(`useListPageUrlState` thêm tuỳ chọn `history:'push'`).

| Shell | Param lọc | Nguồn số trên thẻ |
|---|---|---|
| Vụ án | `cases_statusGroup` (mới) | `/cases/stats` → `byGroup` |
| Đơn thư | `petitions_statusGroup` (mới) | `/petitions/stats` → `byGroup` |
| Vụ việc | `incidents_phase` (**sẵn có**, không thêm param) | `/incidents/stats` → `byGroup` |

**Gỡ khỏi bộ lọc nâng cao** (đều đang gây lỗi 400 vì param không có trong DTO):
- Đơn thư: field `status` — ghi trùng key `petitions_status` của thanh chip, là gốc rễ
  param `advancedStatus`. Lọc theo trạng thái nay dùng thanh chip hoặc thẻ.
- Vụ việc: field `keyword` — trùng chức năng với ô tìm kiếm trên thanh công cụ.

**Đổi tên param cho khớp DTO** (không đổi giao diện): `sender`→`senderName`,
`investigator`→`investigatorName`, `unit`→`donViGiaiQuyet` (Vụ việc). Thêm `charges`
(Vụ án) và `reporter` (Vụ việc, tra CCCD/SĐT) vào DTO.

**Cột / chip / bulk action: KHÔNG đổi.** `StatsCardsStrip` chỉ bấm được khi trang truyền
`onCardSelect`, nên 16+ trang khác đang dùng component này giữ nguyên DOM.
`StatusChips` thêm prop optional `groupActive` (chip "Tất cả" không sáng khi đang lọc
theo nhóm) — optional nên không đổi parity của shell nào khác.

## v0.74.0.0 — Cá nhân hoá cột bảng (feat/ca-nhan-hoa-cot-bang)

**Anh yêu cầu 28/08/2026**: cán bộ tự kéo giãn bề rộng cột và đổi thứ tự cột, lưu theo TỪNG
TÀI KHOẢN — *"giống như việc cá nhân hoá ẩn hiện column vậy"*.

**Không phải parity với hệ cũ.** Quét 182 chỗ khởi tạo Kendo Grid trong bản sao mã nguồn hệ
cũ: **0** chỗ khai `resizable`/`reorderable`/`columnMenu`, bề rộng là hằng số cứng
(`VuAn_list.tpl:30-64` — `width: 80/100/120/200/300`), thêm `scrollable: false`, và không lưu
bố cục ở đâu (không localStorage/cookie/`getOptions`). Đây là năng lực hệ mới ĐI XA HƠN hệ cũ,
nên không có bản gốc để đối chiếu — mọi luật phải tự chốt bằng ca kiểm.

### Thêm cho cả 4 shell

| Shell | Khoá bảng | Kéo giãn | Ẩn/hiện | Đổi thứ tự | Về mặc định |
|---|---|---|---|---|---|
| Đơn thư | `petitions` | ✅ | ✅ (đã có, nay lưu máy chủ) | ✅ | ✅ |
| Vụ việc | `incidents` | ✅ | ✅ (đã có, nay lưu máy chủ) | ✅ | ✅ |
| Vụ án | `cases` | ✅ | ✅ (đã có, nay lưu máy chủ) | ✅ | ✅ |
| Tra cứu tổng hợp | `comprehensive` | ✅ | ✅ (**mới** — trước không có) | ✅ | ✅ |

### Đổi chỗ lưu, không thêm hệ thứ hai

Ẩn/hiện trước đây lưu `localStorage` khoá `<trang>_columns` — **từng máy**, nên đổi máy là mất
và cùng một người ngồi hai máy thấy hai kiểu. Nay cả ba loại tuỳ chỉnh dùng CHUNG một chỗ lưu
`user_table_layouts` (một hàng mỗi cặp người-dùng × bảng) và CHUNG nút "Về mặc định".

Lựa chọn cũ trong trình duyệt được **chuyển lên máy chủ một lần** lúc mở trang, và chỉ khi máy
chủ chưa có bố cục cho bảng ấy — không thì cán bộ mở bản mới thấy mọi cột đã tắt hiện lại hết.

### Ràng buộc giữ nguyên parity

- **Người chưa chỉnh gì thấy bảng y hệt trước** — bề rộng khai trong mã không đổi; `onKeoGian`
  không truyền thì `Table` giữ nguyên hoàn toàn (16+ trang khác dùng component này không đổi DOM).
- **Cột Thao tác vẫn ghim mép trái** khi cuộn ngang, và **không đổi chỗ được** — `position`
  chỉ áp trong nhóm cột khai `optional` và không `sticky`.
- **Cột định danh không ẩn được** (Thao tác, STT) — giữ nguyên luật `optional` của v0.73.
- Bộ cột mặc định, chip trạng thái, bulk action: **KHÔNG đổi**.

### Tra cứu tổng hợp — khai thêm bề rộng

Trang này trước chạy bố cục `auto` và chỉ cột `actions` có `width`. Bật `fixedLayout` mà thiếu
width thì phần dư bị chia đều và bảng đổi hình, nên đã khai đủ 7 cột, **bề rộng đo từ dữ liệu
thật trên máy chạy** (trung vị / phân vị 90, 28/08/2026): mã hồ sơ 9/9 → `8rem`; tên & người
gửi 16/42 → `22rem`; đơn vị 9/38 → `14rem`.

## v0.74.1.0 — Ba màn còn lại dùng bảng chung (feat/3-man-dung-bang-chung)

**Anh chốt 28/08/2026**: "làm nốt 3 màn còn lại". Trước đó bảy màn danh sách dùng HAI cách
khác nhau — bốn màn dùng `ListPageShell.Table`, ba màn tự viết thẻ `<table>`. Hệ quả: cán bộ
kéo giãn được cột ở màn này nhưng không ở màn kia, không lý do nào giải thích được.

### Ba shell chuyển sang bảng chung

| Shell | Khoá bảng | Trước | Sau |
|---|---|---|---|
| Đối tượng (`ObjectListPageShell`) | `objects` | `<table>` tự viết | `ListPageShell.Table` |
| Luật sư (`LawyerListPageShell`) | `lawyers` | `<table>` tự viết | `ListPageShell.Table` |
| Quy tắc thời hạn (`DeadlineRulesListPage`) | `deadline-rules` | `<table>` tự viết | `ListPageShell.Table` |

Cả ba nay có đủ: kéo giãn bề rộng · ẩn/hiện cột · đổi thứ tự cột · Về mặc định — lưu theo tài
khoản như bốn màn chính.

### Giữ nguyên parity đã có

- **Nhãn ô tick không đổi**: `bulkRowLabel` giữ nguyên chuỗi cũ ("Chọn bị can Nguyễn Văn A").
  Đó là thứ trình đọc màn hình đọc lên; đổi nó là đổi trải nghiệm người dùng bàn phím.
- **Bộ cột, thứ tự cột, nội dung ô**: KHÔNG đổi. Cột "Vụ án" vẫn đọc `case.name` (không phải
  `caseCode`) đúng như bản vá Codex ở PR4.
- **Trạng thái bảng** (đang tải / lỗi / rỗng / rỗng-sau-lọc) chuyển sang testid chuẩn của
  `ListPageShell.Table`; ba testid riêng cho từng HÀNG (`lawyer-row-…`, `rule-row-…`) không
  còn — ca kiểm đổi sang bám nội dung, vốn đúng hơn.

### Chú thích cũ đã hết đúng

`DeadlineRulesListPage` từng ghi giữ bảng nội tuyến vì "kiểu cột lệch khỏi `ColumnDef<TRow>`".
Lý do ấy không còn: `ColumnDef.render` trả `ReactNode` nên huy hiệu trạng thái, liên kết Lịch
sử / Đề xuất sửa, và ô canh phải đều dựng được. Giữ riêng chỉ có nghĩa là màn ấy mãi không
được hưởng cá nhân hoá cột.

### Cổng mới

`frontend/src/pages/__tests__/moiManDanhSachDungBangChung.gate.test.ts` đọc mã nguồn bảy shell:
phải dùng `ListPageShell.Table`, không tự dựng `<table>`, bật `onKeoGian`, có `datTongBeRong`
(thiếu là bảng đổi bố cục cho cả người chưa hề kéo), có `<ColumnPicker>` + `onDoiCho`, và
**mỗi màn một khoá bảng riêng** — trùng khoá là bố cục hai màn đè lên nhau.

### Chip đếm: câu trả lời thứ BA (29/08/2026)

`StatusChips` trước đây chỉ biết hai trạng thái — **đang hỏi** (`countsLoading` → chấm nhấp
nháy) và **đã hỏi** (hiện con số). Không có chỗ nào cho **đã hỏi và hỏng**, nên các shell truyền
`totalCount` bằng `data.length`, và khi máy chủ chết thì chip "Tất cả" ra **số 0**.

Đo trên máy thật 29/08/2026, chặn `**/api/**`: `/objects` · `/people/suspects` ·
`/people/victims` · `/people/witnesses` · `/lawyers` · `/uy-thac-dieu-tra` đều hiện `Tất cả 0`
trong khi kho có hàng nghìn bản ghi. Số 0 ấy đọc như một câu trả lời chứ không đọc như sự cố.

Thêm cờ **`countsUnknown`** → chip hiện dấu gạch. Sửa **một lần ở `StatusChips`**, không vá sáu
màn: vá theo màn thì màn thứ bảy thêm sau này lại sót.

| Shell | Truyền `countsUnknown` | Vì sao |
|---|---|---|
| `ObjectListPageShell` | `tableState === 'error'` | phục vụ cả 4 màn đối tượng/bị hại/nhân chứng/luật sư |
| `UyThacDieuTraListPage` | `tableState === 'error'` | — |
| `CaseListPageShell` · `IncidentListPageShell` · `PetitionListPageShell` | *không cần* | `countsLoading={stats == null}` vẫn đúng khi hỏng: `stats` ở lại `null` nên hiện chấm nhấp nháy, không hiện số |
| `ComprehensiveListPageShell` | *không cần* | cùng lý do |

Ghi bốn dòng cuối vì đó là **phần đã đo chứ không suy luận**: bốn shell ấy đúng sẵn, thêm cờ vào
là thừa.

## v0.73 — Nút In trên cột Thao tác + STT cũ (feat/in-tu-danh-sach)

Hệ cũ **không có** nút In trên màn danh sách: muốn in phải mở hồ sơ ra. Đây là năng lực THÊM,
cố ý khác bản cũ — cùng lý do đã đưa cột Thao tác lên đầu.

| Năng lực | Cases | Incidents | Petitions | Gộp | Ghi chú |
|---|---|---|---|---|---|
| Nút In ngay trên dòng | ✅ | ✅ | ✅ | ✅ | `position: 'inline'`, mở đúng màn in chứng từ của chế độ sửa |
| Modal in dùng chung | ✅ | ✅ | ✅ | ✅ | `PrintDocumentsModalProvider` trong `CompositeModalProvider`; **không** dựng cơ chế thứ hai |
| Chọn thực thể theo dòng | — | — | — | ✅ | bảng gộp tra `RESOURCE_BY_TYPE[row.recordType]` |
| Cột Thao tác 7rem → 9rem | ✅ | ✅ | ✅ | ✅ | 7rem vừa khít 3 nút; nút thứ tư là tràn |

`printModal` khai **bắt buộc** trong `ActionContext` chứ không tuỳ chọn — nhờ vậy trình biên
dịch bắt được ba shell quên nối, thay vì để nút im lặng không làm gì.

### STT cũ ghép vào cột STT

| Năng lực | Cases | Incidents | Petitions | Ghi chú |
|---|---|---|---|---|
| Hiện STT cũ trong cột STT | ✅ | ✅ | ✅ | dạng `16-243 - (STT cũ: 208)`, nghiêng đỏ — chép từ `doi_1_xem.tpl:44` |
| Vắng hẳn khi không có số cũ | ✅ | ✅ | ✅ | 33–56% hồ sơ không có; in `cũ: —` là làm bảng cao lên mà không nói gì |
| Ô lọc nhận cả `208` lẫn `2016-208` | ✅ | ✅ | ✅ | `dieuKienSttCu`, chép hành vi `act/list.php:140-151` |

Hệ cũ có cột "STT cũ" riêng nhưng **đang bị chú thích tắt** (`doi_1_list.tpl:203`) — nó chỉ nằm
ghép trong ô STT ở màn xem. Ghép vào cột sẵn có là đi theo hệ cũ, không phải rút gọn.

---

## v0.74 — Cột "Loại thông tin" trên màn Đơn thư (feat/don-thu-cot-loai-thong-tin-goi-y-ten)

Anh yêu cầu 22/09/2026. Cột đứng **ngay trước** "Nguồn đơn/Đơn vị giao" — vị trí là một phần
của yêu cầu, không phải chi tiết trình bày.

| Năng lực | Cases | Incidents | Petitions | Ghi chú |
|---|---|---|---|---|
| Cột "Loại thông tin" hiện mặc định | — | — | ✅ | 46.721/47.169 hồ sơ (99,0%) có giá trị, đo bản sao prod 22/09/2026 |
| Đứng trước "Nguồn đơn/Đơn vị giao" | — | — | ✅ | `PetitionListPageShell.test.tsx` so **mảng có thứ tự**, không so tập hợp |
| Có trong tệp Excel xuất ra | — | — | ✅ | `khaiCotXuat.gate` đòi tập cột xuất **bằng đúng** tập cột trên bảng |
| Tìm được bằng thẻ riêng | — | — | ❌ | **hoãn có chủ ý** — xem dưới |

**Chỉ Đơn thư.** Vụ việc và Vụ án không có cột này trong bố cục hệ cũ và anh chỉ nêu màn Đơn
thư; thêm sang hai màn kia là tự mở scope trên dữ liệu chưa đo.

**Vì sao chưa tìm được.** Khai một `truong` mới với `kieu: 'chu'` trong `khai/don-thu.khai.ts`
là ghép cột ấy vào biểu thức cột bóng (`sinh-tim-kiem.ts:236` `cotTatCa`), kéo theo migration
đổi trigger và nạp lại 47.169 dòng. Việc ấy thuộc đợt tìm kiếm đang dở trên nhánh
`wip/mo-rong-cot-ghep-tim-tat-ca`, nơi đã có thiết kế expand–migrate–contract để làm mà không
có cửa sổ suy giảm. Hiện trạng không xấu đi: cột này vốn đã không tìm được trước bản này.

### Ô Tên gợi ý theo dữ liệu đã có

Không phải năng lực của shell — ô nằm trên FORM — nhưng ghi ở đây vì cùng đợt và cùng chạm
`PetitionListPageShell` qua cột `senderName`.

| Năng lực | Cases | Incidents | Petitions | Ghi chú |
|---|---|---|---|---|
| Gợi ý tên đã dùng, xếp theo tần suất | — | — | ✅ | `ONhapGoiY` + `GET /petitions/goi-y-ten-nguoi-gui` |
| Vẫn là ô CHỮ TỰ DO | — | — | ✅ | gõ tên chưa từng có luôn lưu được; không ép chọn |
| Lọc theo phạm vi dữ liệu | — | — | ✅ | thiếu nó là kênh rò tên người tố giác sang tổ khác |

`ONhapGoiY` trích từ ô "Ghi chú trùng đơn" đang chạy — **mở rộng primitive sẵn có**, không dựng
cơ chế gợi ý thứ hai. Hai ô nay dùng chung một cài đặt.

---

## v0.75 — Tệp từ đơn vị xử lý + popup nhập nhanh (feat/don-thu-tep-don-vi-xu-ly)

Anh yêu cầu 22/09/2026. Hệ cũ **không có** hai năng lực này — đây là phần THÊM, cố ý khác bản
cũ, cùng lý do đã đưa nút In lên cột Thao tác ở v0.73.

| Năng lực | Cases | Incidents | Petitions | Ghi chú |
|---|---|---|---|---|
| Bấm ô "Kết quả xử lý" để sửa nhanh | — | — | ✅ | mở từ chính Ô, **không** thêm nút vào cột Thao tác |
| Tải / mở / tải xuống tệp ngay trong popup | — | — | ✅ | dùng lại `EntityDocumentsTab`, lọc loại `KET_QUA_DON_VI_XU_LY` |
| Lưu kèm khoá chống ghi đè | — | — | ✅ | `expectedUpdatedAt`; thiếu là phép chống ghi đè im lặng tắt |
| Xung đột 409 giữ nguyên chữ vừa gõ | — | — | ✅ | đóng popup lúc ấy là bắt gõ lại từ đầu |
| Người chỉ-xem: ô là chữ trơn | — | — | ✅ | cùng luật `chiXem` trên form |

**Cột Thao tác KHÔNG đổi**: vẫn `12rem`, vẫn đúng bộ nút cũ. Nút thứ sáu là đúng hình học đã
làm mất nút In trên prod hôm 21/09 (#464) — ô bề rộng đã lưu của từng cán bộ cắt mất nút mới và
không tự sửa. Đó là lý do popup mở từ Ô chứ không từ một icon.

**Chỉ Đơn thư.** Vụ việc và Vụ án chưa có ô "Kết quả xử lý, giải quyết khác" tương đương trên
danh sách, và anh chỉ nêu màn Đơn thư.

### Khu tệp "Kết quả từ đơn vị xử lý" trên FORM

Không phải năng lực của shell, ghi ở đây vì cùng đợt và cùng dùng một mã loại tài liệu.

| Năng lực | Ghi chú |
|---|---|
| Khu tệp cạnh ô "Kết quả xử lý" | cả chế độ TẠO MỚI lẫn CẬP NHẬT |
| Lọc loại trên MÁY CHỦ | lọc ở trình duyệt thì `limit=100` cắt mất tệp, và bộ đếm nói khác khu tệp |
| Tạo mới: hàng đợi riêng | hai khu, hai hàng đợi, cả hai tải lên sau khi Lưu |

---

## v0.76 — Nút "Xuất đầy đủ" trên màn Đơn thư (feat/don-thu-xuat-day-du)

Anh chốt 22/09/2026: **THÊM** nút thứ hai, giữ nguyên nút cũ.

| Năng lực | Cases | Incidents | Petitions | Ghi chú |
|---|---|---|---|---|
| Nút "Xuất N dòng Excel" (cột đang thấy) | ✅ | ✅ | ✅ | không đổi |
| Nút "Xuất đầy đủ" (mọi trường form) | — | — | ✅ | 127 trường: 39 cột riêng + 88 trong `metadata` |
| Đường riêng + quyền riêng | — | — | ✅ | `GET /petitions/export/day-du`, `export_full Petition` |
| Trần riêng theo phép đo | — | — | ✅ | 5.000 dòng ≈ 12 MB chữ (đo 46.741 hồ sơ) |

**Vì sao hai nút chứ không một cờ truy vấn.** Tệp xuất đầy đủ mang **3.335 số CCCD** và **2.933
số điện thoại**. Gắn `?dayDu=1` vào đường cũ nghĩa là bất kỳ ai đọc được đơn thư đều rút được
toàn bộ khối định danh ấy về máy, qua một tham số không ai nhìn và không cổng nào canh. Nhật ký
là PHÁP CHỨNG, không phải phép phân quyền — nó nói ai đã lấy, sau khi họ đã lấy xong.

**Danh sách trường được SINH** từ bố cục form (`npm run gen:khai-xuat-day-du`), không chép tay
127 nhãn. Cổng chạy lại bộ sinh rồi so với bản đã commit: đổi bố cục mà quên chạy lại là đỏ.

**Cổng đo GIÁ TRỊ, không đếm tiêu đề.** Đếm đủ 130 cột không chứng minh được gì — khoá form có
thể trỏ vào `metadata`, và "Ngày viết đơn" cần bộ đọc ghép ba cột. Cổng dựng một hồ sơ có dữ
liệu ở mọi trường rồi đòi mọi ô ra chữ khác rỗng.

**Chỉ Đơn thư.** Vụ việc và Vụ án dùng chung bố cục hệ cũ nên mở rộng sang được, nhưng anh chỉ
nêu màn Đơn thư và mỗi màn cần phép đo riêng về dung lượng.

---

## v0.77 — Ô sửa nhanh nhìn thấy được + tên nút xuất (fix/o-sua-nhanh-va-xuat-excel)

Anh báo 23/09/2026. **Không phải năng lực mới** — sửa lại đúng ba thứ v0.75/v0.76 làm sai.

| Năng lực | Cases | Incidents | Petitions | Ghi chú |
|---|---|---|---|---|
| Ô sửa nhanh có icon, luôn hiện | — | — | ✅ | `OSuaNhanh` + `Pencil`; trước đó KHÔNG có icon nào |
| Ô rỗng mời nhập, không hiện `—` | — | — | ✅ | đo: **76% ô rỗng** — đó là ca dùng chính |
| Bấm CHỮ vẫn mở hồ sơ | — | — | ✅ | trả lại đúng luật §11.2; v0.75 bọc cả ô trong một nút |
| Nút có vùng chạm ≥24px | — | — | ✅ | bấm trượt nút 14px là rơi xuống `<tr>` và nhảy màn |
| Hai nút xuất nói PHẠM VI CỘT | ✅ | ✅ | ✅ | `NutXuatTheoBoLoc` nhận `nhanRieng`; số dòng nói một lần |

**`NutXuatTheoBoLoc` là component dùng chung ba màn**, nên `nhanRieng`/`testId`/`boQuaCot` có
sẵn cho Vụ án và Vụ việc; hai màn ấy hiện vẫn một nút nên nhãn không đổi.

Cột Thao tác **không đụng tới** (vẫn `12rem`, vẫn đúng bộ nút) — đó là lý do ô sửa nhanh mở từ
chính Ô chứ không từ một nút thứ sáu (xem #464).

### Tệp xuất "mọi trường" — cắt 88 cột rỗng

Không phải năng lực shell, ghi ở đây vì cùng đợt và cùng chạm khung Bộ lọc của shell.

| | |
|---|---|
| trước | 130 cột, **88 rỗng trên cả 46.741 hồ sơ** (68% tệp là cột trắng) |
| sau | 45 cột, cắt theo **danh sách sinh từ phép đo** |
| chống mục | CLI `kiem:cot-xuat-day-du` đo lại mỗi lần deploy, đỏ khi cột đã cắt có dữ liệu trở lại |

Tiêu đề in trong tệp của **cả hai** nút nay là `DANH SÁCH ĐƠN THƯ` — một hằng dùng chung.

---

## v0.78 — Chuẩn hoá bộ cột xuất + căn hàng nút Bộ lọc (fix/chuan-hoa-cot-xuat-va-can-nut)

Anh nêu 23/09/2026. Cả hai đều sửa lại thứ v0.76/v0.77 làm chưa tới.

| Năng lực | Cases | Incidents | Petitions | Ghi chú |
|---|---|---|---|---|
| Hàng nút Bộ lọc căn thẳng | ✅ | ✅ | ✅ | `Filters.tsx` thêm `flex-wrap`; dòng số liệu là ANH EM RUỘT của hàng, không bọc `flex-col` |
| Nút xuất báo lỗi không xô lệch hàng | ✅ | ✅ | ✅ | thông báo lỗi đặt TUYỆT ĐỐI dưới nút — khối nút luôn cao bằng cái nút |
| Hàng nút xuống dòng ở màn hẹp | ✅ | ✅ | ✅ | bốn nút + một dòng chữ, nhãn dài thêm khi chưa áp dụng |

`Filters.tsx` và `NutXuatTheoBoLoc.tsx` **dùng chung ba màn**, nên hai sửa đổi trên áp cho cả
Vụ án, Vụ việc và Tổng hợp — dù hai màn kia hiện chỉ có một nút xuất.

### Tệp "mọi trường" — chuẩn hoá theo dữ liệu prod

| | |
|---|---|
| trước | 45 cột, **3 cột riêng rỗng** trên cả 47.626 hồ sơ |
| sau | **42 cột** |
| cắt thêm | `lanhDaoToTung` · `ngayXayRa` · `noiXayRaPhuongXa` |

Anh chốt: **chuẩn hoá một lần theo dữ liệu hiện tại**, bộ cột cố định cho mọi lần xuất sau —
tệp giữ hình dạng ổn định để hai lần xuất còn đối chiếu được.

CLI `kiem:cot-xuat-day-du` nay đo **cả hai loại chỗ lưu** (`metadata` qua `jsonb_each`, cột
riêng đếm thẳng), và cột có bộ đọc GHÉP (`petitionDate` đọc ba cột) được đếm theo đúng nguồn
của bộ đọc — không thì phép đo khuyên cắt một cột đang có dữ liệu.


## Petition all-column search - 2026-09-28

| Capability | Cases | Incidents | Petitions | Evidence |
|---|---|---|---|---|
| Information-type search chip | Unchanged | Unchanged | Added loaiThongTin | Registry/schema parity and isolated API/UI UAT |
| Global deadline and creation-date matching | Unchanged | Unchanged | Includes hanXuLy and ngayTao | Date and scope API/UAT cases |
| Free-text petition-date global matching | Unchanged | Unchanged | Includes ngayVietDonChu | Raw-date API/UI UAT |
| Hidden columns remain searchable | Unchanged | Unchanged | Verified | Hide-column browser scenario |
| Enter/suggestion submission; chips; accent folding | Unchanged | Unchanged | Preserved | Isolated API-first UAT, 27/27 PASS in original workspace |

The new migration rebuilds stale existing petition search shadows in the same transaction as trigger replacement. List, statistics and exports retain the same filters and access scope. The scope is list data columns, not every detail-form field. Exact release-tree CI is tracked in docs/uat/petition-all-column-search/RELEASE-STATUS.md.
## Case Governance parity — v0.74.0.0 (08/10/2026)

`CaseListPageShell` bổ sung các điều khiển quản trị Vụ án nhưng vẫn dùng chung nguồn tham số cho danh sách và thống kê:

| Hành vi | Danh sách Vụ án | API/nguồn dùng chung | Trạng thái |
|---|---|---|---|
| Bộ lọc giai đoạn, bàn giao, quyết định và dữ liệu thiếu | `CaseGovernanceFilters`; giữ trên URL và được xóa cùng thao tác “Xóa lọc” | `governanceFilterParams` được nhập vào `baseQueryParams`, dùng cho danh sách và `/cases/stats` | DONE |
| Chuyển/phân công khi governance bật | Điều hướng đến tab bàn giao của hồ sơ | Capability từ backend quyết định `canDispatch`; đường cũ giữ nguyên khi cờ tắt | DONE |
| Tài khoản chỉ đại diện | Chỉ cột tóm tắt; ẩn tạo mới, chọn hàng, bulk, in và export chung | `useCaseCapabilities` trả `caseAccessMode`, `canWrite`, `canExport`; backend vẫn kiểm tra từng API/file/export | DONE |
| Export khi có quyền | Export danh sách, đầy đủ và Word nhận cùng `baseQueryParams` | Không tạo bộ lọc thứ hai ở client | DONE |
| Feature flag | Cờ `CASE_GOVERNANCE_V1` mặc định OFF | Migration tạo cờ với `enabled=false`, `rolloutPct=0` | DONE |

Kiểm chứng liên quan: test `CaseListPageShell`, test capability/field policy, backend scope/export tests và UAT Case Governance. UAT tổng vẫn là cổng release độc lập; cập nhật ma trận này không tự cấp GO production.

## Petition list - every form field that holds data is searchable - 2026-11-03

`PetitionListPageShell` gains 30 columns (all hidden by default, offered in the column picker) so that every tag of the petition search declaration has a column the officer can turn on, and each of them is also an export column. Cases and Incidents are unchanged except where the shared declaration already overlaps.

| Capability | Cases | Incidents | Petitions | Evidence |
|---|---|---|---|---|
| 30 searchable form fields (text, relation, dates, selects, numbers, three JSON-backed) | Unchanged | Unchanged | Added | `form-don-thu-tim-duoc.gate.spec.ts` (every non-empty form field is searchable), PostgreSQL spec 38 cases |
| 30 hidden list columns with the form's own captions | Unchanged | Unchanged | Added, `optional: 'hide'` | `timKiemCotKhai`, `cotDanhSachPhaiTroDungCotForm`, `boCotMacDinhKhopHeCu` gates, page tests |
| 30 export columns (same keys as the list columns) | Unchanged | Unchanged | Added | `khaiCotXuat` gate, `petitions-xuat-danh-sach.spec.ts` |
| Choosing the tag of a hidden column switches the column on | Unchanged | Unchanged | Added (`onChonTruongAn`) | `OTimKiemThe` and page tests |
| Select values for the new select tags shared by list, Restore and Export reports | Unchanged | Unchanged | One shared table | `gia-tri-chon-don-thu.test.ts` |
| Number tags validated like the server before they are offered | Unchanged | Unchanged | Added | `the.test.ts`, `OTimKiemThe` tests |
| Long free text is searchable by its own tag, not from the plain "all columns" line | Unchanged | Unchanged | `vaoTatCa: false` on 7 fields | Measured: all fields in the combined shadow made common terms 2-5x slower |
| List payload | Unchanged | Unchanged | Prosecution values lifted out of `metadata`; `metadata` dropped | `petitions-ten-toi-danh-khoi-to.spec.ts` |

Rollout: the migration only creates columns, triggers and indexes. Existing rows are loaded by `nap-cot-bong-tim-kiem --that` after deploy (`deploy.sh` step 9e reports them until then); measured on a copy of 47k petitions, the in-migration UPDATE would have taken 312 s under locks.

## Comprehensive search - petition select tags use the shared values - 2026-11-03

`ComprehensiveListPageShell` with the type "Đơn thư" selected uses the whole petition search declaration, so it now takes the select values (status, handling direction, high-tech flag) from the shared table `GIA_TRI_CHON_DON_THU` instead of a status-only copy. Cases and Incidents are unchanged.

| Capability | Cases | Incidents | Petitions | Evidence |
|---|---|---|---|---|
| Select tags of the petition declaration can be chosen on the comprehensive screen | Unchanged | Unchanged | Hướng xử lý and Tội phạm công nghệ cao now offered | `gia-tri-chon-don-thu.test.ts` (every screen that offers the whole declaration imports the shared table) |

## Petition list - rights per petition, result history and the reported-at column - 2026-12-31

`PetitionListPageShell` now reads what the person may do from each row, not from their role: a unit only reports results on petitions given to it. Cases and Incidents are unchanged (the incident result popup still overwrites one cell, AC-R05).

| Capability | Cases | Incidents | Petitions | Evidence |
|---|---|---|---|---|
| Edit, delete, convert and bulk delete follow the row's `quyenGhi` | Unchanged (role) | Unchanged (role) | Added | `PetitionListPageShell.rights.test.tsx` |
| Result cell opens a popup that ADDS an entry and shows the history | Unchanged | Unchanged (overwrites) | Changed, by `quyenNhapKetQua` | `ketQuaXuLyModal.test.tsx`, `petition-result.database.spec.ts` |
| Column "Thời điểm báo cáo", right after the result, sortable, searchable by date, exported | Not applicable | Not applicable | Added, shown by default, also for saved column layouts | `boCucCot.test.ts`, `khaiCotXuat` and `timKiemCotKhai` gates |
| "Tạo mới" only with the permission to create | Unchanged | Unchanged | Added | `PetitionListPageShell.rights.test.tsx` |
| Empty list says whether the unit has none yet, the filter finds none, or loading failed | Unchanged | Unchanged | Added | same |

## Lists after the trial of 31/12 - 2026-12-31

| Capability | Cases | Incidents | Petitions | Evidence |
|---|---|---|---|---|
| Export buttons stand beside "Cột", outside the filter panel, and are hidden from who may not export | Changed | Changed | Changed | `NutXuatTheoBoLoc`, `PetitionListPageShell.rights.test.tsx` |
| A period whose end is before its start is refused at the field | Added (shared filter) | Added (shared filter) | Added | `useListFilters` tests |
| Filter "Báo cáo kết quả" (reported, not yet) and period counted by the moment of the report | Not applicable | Not applicable | Added | `query-petitions.dto.ts`, `PetitionListPageShell.rights.test.tsx` |
| Who reported last, under the moment | Not applicable | Not applicable | Added | same |
| Records are named by the short code everywhere | Changed | Changed | Changed | `hoSoCode.gate.test.ts` |
| Menu badge counts what the default list shows | Unchanged | Changed | Changed | `record-counts.database.spec.ts` |
| Cards of the case list say what they count ("Đang giải quyết") | Changed | Unchanged | Unchanged | `record-counts.database.spec.ts` |
| A dangling report is refused while the list is stale: the list reloads | Not applicable | Not applicable | Added | `resultPopupFiles.test.tsx` |
