import { describe, it, expect, vi } from 'vitest';
import { petitionsRowActions, type PetitionRowForActions } from '../row-actions';
import { petitionsListFilters } from '../list-filters';
import type { ActionContext } from '@/features/_shared/row-actions/registry';

function makeCtx(overrides: Partial<ActionContext> = {}): ActionContext {
  return {
    navigate: vi.fn() as unknown as ActionContext['navigate'],
    perms: { canDispatch: true, canEdit: true, canDelete: true },
    assignModal: { open: vi.fn() },
    deleteModal: { open: vi.fn() },
    printModal: { open: vi.fn() },
    ...overrides,
  };
}

describe('petitionsRowActions', () => {
  it('registers View/Edit/Delete/Print/Assign in order', () => {
    expect(petitionsRowActions.all().map((a) => a.key)).toEqual([
      'view',
      'edit',
      'delete',
      // 'print' đứng ngay sau nhóm chung: nó là nút INLINE trên cột Thao tác (anh yêu cầu
      // 09/09/2026), không phải mục trong menu ⋮.
      'print',
      // Reporting from the pinned column (BH-22): a button, or a menu line where Edit is there too.
      'report',
      'report-more',
      'assign',
    ]);
  });

  it('View navigates to /petitions/:id', () => {
    const ctx = makeCtx();
    const view = petitionsRowActions.all().find((a) => a.key === 'view')!;
    view.execute({ id: 'P1', status: 'MOI_TIEP_NHAN' }, ctx);
    expect(ctx.navigate).toHaveBeenCalledWith('/petitions/P1');
  });

  it('Phân công opens AssignModal with resourceType=petitions', () => {
    const assign = petitionsRowActions.all().find((a) => a.key === 'assign')!;
    const ctx = makeCtx();
    const row: PetitionRowForActions = {
      id: 'P2',
      status: 'DANG_XU_LY',
      assignedTeamId: 'T5',
    };
    assign.execute(row, ctx);
    expect(ctx.assignModal.open).toHaveBeenCalledWith(
      expect.objectContaining({ resourceType: 'petitions', recordId: 'P2', currentTeamId: 'T5' }),
    );
  });

  it('Phân công hidden when canDispatch=false', () => {
    const assign = petitionsRowActions.all().find((a) => a.key === 'assign')!;
    expect(assign.visible?.({ id: 'P', status: 'X' }, makeCtx({ perms: { canDispatch: false } }))).toBe(false);
  });

  it('Delete enabled for all petition statuses (no status guard)', () => {
    const del = petitionsRowActions.all().find((a) => a.key === 'delete')!;
    expect(del.disabled?.({ id: 'P', status: 'MOI_TIEP_NHAN' }, makeCtx())).toBeNull();
    expect(del.disabled?.({ id: 'P', status: 'DA_GIAI_QUYET' }, makeCtx())).toBeNull();
  });
});

describe('petitionsListFilters', () => {
  /**
   * HỢP ĐỒNG ĐỔI CÓ CHỦ ĐÍCH (15/09/2026, trước: có thêm sender/unit/stt/sttCu).
   *
   * Bốn ô lọc CHỮ chuyển sang ô tìm kiếm dạng thẻ (thẻ `nguoiGui`, `donViGiaiQuyet`, `stt`,
   * `sttCu`). Giữ cả ô chữ lẫn thẻ là hai lối vào một bộ lọc — "ô nào đang có hiệu lực" không có
   * câu trả lời đúng (đã mắc với hai ô "Từ ngày", #233). Mặt lọc còn ngày, cán bộ nhập, kỳ.
   */
  it('mặt lọc còn ngày + cán bộ nhập + kỳ; ô lọc chữ đã thành thẻ', () => {
    expect(petitionsListFilters.all().map((f) => f.key)).toEqual([
      'fromDate',
      'toDate',
      'enteredById',
      // Ô "Tính theo" (25/08/2026): cán bộ đổi TẠM kỳ thống kê tính theo ngày tiếp nhận hay
      // ngày tạo; để trống thì theo cấu hình admin đặt trong Cài đặt hệ thống.
      'thongKeTruongNgay',
      // Reported or not yet (BH-23).
      'reported',
      // Mức cảnh báo của quy trình xử lý (PR 11): ô chỉ hiện khi máy chủ trả cảnh báo.
      'alertBand',
    ]);
  });

  it('khoá địa chỉ trang của ô mới KHÔNG đụng khoá sẵn có', () => {
    // `petitions_status` từng bị hai control cùng ghi và làm gãy bộ lọc nâng cao — xem chú
    // thích bên dưới. Ca này chốt để chuyện đó không tái diễn.
    const keys = petitionsListFilters.all().map((f) => f.urlKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('entered_by');
    // Khoá của ô chữ cũ nay do ô thẻ đọc lại (đường dẫn cũ → thẻ). Mặt lọc mà khai lại khoá ấy
    // là hai nơi cùng ghi một khoá — đúng kiểu lỗi `petitions_status` bên dưới.
    for (const cu of ['sender', 'unit', 'stt', 'stt_cu']) expect(keys).not.toContain(cu);
  });

  /**
   * HỢP ĐỒNG ĐỔI CÓ CHỦ ĐÍCH (trước: có field 'status').
   *
   * Field đó khai `urlKey:'status'` nên `useListFilters` ghi vào `petitions_status` —
   * ĐÚNG key mà thanh chip trạng thái đang dùng. Hai control cùng ghi một state, khiến
   * trang gửi kèm param `advancedStatus` không tồn tại trong `QueryPetitionsDto`, mà
   * backend bật `forbidNonWhitelisted` → 400. Tức là bộ lọc nâng cao ĐANG GÃY.
   *
   * Lọc theo trạng thái nay đã có thanh chip + thẻ thống kê bấm được nên field này thừa.
   */
  it('KHÔNG còn field status (trùng key với thanh chip → gây 400)', () => {
    expect(petitionsListFilters.all().find((f) => f.key === 'status')).toBeUndefined();
  });

  it('không field nào ghi vào urlKey "status" của thanh chip', () => {
    expect(petitionsListFilters.all().map((f) => f.urlKey)).not.toContain('status');
  });

  it('legacy testid pattern preserved', () => {
    expect(petitionsListFilters.all().map((f) => f.testid)).toEqual([
      'filter-from-date',
      'filter-to-date',
      'filter-can-bo-nhap',
      'filter-tinh-theo',
      'filter-reported',
      'filter-alert-band',
    ]);
  });
});

/**
 * In chứng từ NGAY TỪ DANH SÁCH.
 *
 * Anh báo 09/09/2026: ba màn danh sách không có nút In, muốn in phải mở hồ sơ ra rồi bấm
 * "In chứng từ" trong màn sửa — ba lần bấm cho một việc cán bộ làm liên tục.
 *
 * Mở đúng modal sẵn có (`DynamicExportDocumentsModal`) qua provider dùng chung, KHÔNG dựng
 * màn in thứ hai: modal ấy chỉ cần `{entity, entityId}` và tự gọi API lấy phần còn lại.
 */
describe('petitionsRowActions — in chứng từ từ danh sách', () => {
  it('có hành động in, nằm NGAY TRÊN cột Thao tác chứ không nấp trong menu', () => {
    const inChungTu = petitionsRowActions.all().find((a) => a.key === 'print');

    expect(inChungTu).toBeDefined();
    // Nấp trong menu ⋮ là vẫn tốn hai lần bấm — đúng thứ anh yêu cầu bỏ đi.
    expect(inChungTu!.position).toBe('inline');
  });

  it('bấm in mở modal với ĐÚNG thực thể và id của dòng', () => {
    const ctx = makeCtx();
    const inChungTu = petitionsRowActions.all().find((a) => a.key === 'print')!;

    inChungTu.execute({ id: 'P9', status: 'MOI_TIEP_NHAN' }, ctx);

    expect(ctx.printModal.open).toHaveBeenCalledWith({
      entity: 'petitions',
      entityId: 'P9',
    });
  });
});
