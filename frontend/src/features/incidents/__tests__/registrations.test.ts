import { describe, it, expect, vi } from "vitest";
import {
  incidentsRowActions,
  type IncidentRowForActions,
} from "../row-actions";
import { incidentsListFilters } from "../list-filters";
import type { ActionContext } from "@/features/_shared/row-actions/registry";

function makeCtx(overrides: Partial<ActionContext> = {}): ActionContext {
  return {
    navigate: vi.fn() as unknown as ActionContext["navigate"],
    perms: { canDispatch: true, canEdit: true, canDelete: true },
    assignModal: { open: vi.fn() },
    deleteModal: { open: vi.fn() },
    printModal: { open: vi.fn() },
    ...overrides,
  };
}

describe("incidentsRowActions", () => {
  it("release: pending/intake commands stay blocked while restored received source can prosecute", () => {
    const context = makeCtx({
      statusTransition: { open: vi.fn() },
      prosecute: { open: vi.fn() },
      mergeIncident: { open: vi.fn() },
    });
    for (const intakeStage of ["PHAN_LOAI", "CHO_NHAN"]) {
      const row = {
        id: "I",
        status: "DANG_XAC_MINH",
        intakeStage,
      } as IncidentRowForActions;
      for (const key of ["assign", "transition", "merge", "prosecute"]) {
        expect(
          incidentsRowActions
            .all()
            .find((action) => action.key === key)!
            .visible?.(row, context),
        ).toBe(false);
      }
    }
    expect(
      incidentsRowActions
        .all()
        .find((action) => action.key === "prosecute")!
        .visible?.(
          {
            id: "I",
            status: "PHUC_HOI_NGUON_TIN",
            intakeStage: "DA_NHAN",
          } as IncidentRowForActions,
          context,
        ),
    ).toBe(true);
  });
  it("registers View/Edit/Delete/Print/Assign/Transition/Suspend/Merge/Prosecute in order", () => {
    expect(incidentsRowActions.all().map((a) => a.key)).toEqual([
      "view",
      "edit",
      "delete",
      // 'print' đứng ngay sau nhóm chung: nó là nút INLINE trên cột Thao tác (anh yêu cầu
      // 09/09/2026), không phải mục trong menu ⋮.
      "print",
      "assign",
      "transition",
      // L1 step 1: "Tạm đình chỉ" on the row, next to the transition it shortens.
      "suspend",
      "merge",
      "prosecute",
    ]);
  });

  it("Merge uses the dedicated command modal only for a valid transition", () => {
    const action = incidentsRowActions
      .all()
      .find((item) => item.key === "merge")!;
    const open = vi.fn();
    const context = makeCtx({ mergeIncident: { open } });
    expect(
      action.visible?.({ id: "I", status: "DANG_XAC_MINH" }, context),
    ).toBe(true);
    expect(action.visible?.({ id: "I", status: "TIEP_NHAN" }, context)).toBe(
      false,
    );
    action.execute(
      { id: "I", status: "DANG_XAC_MINH", updatedAt: "2026-09-29T00:00:00Z" },
      context,
    );
    expect(open).toHaveBeenCalledWith({
      recordId: "I",
      currentUpdatedAt: "2026-09-29T00:00:00Z",
    });
  });

  it("hides every write command when the row capability removes edit access", () => {
    const context = makeCtx({
      perms: { canDispatch: true, canEdit: false, canDelete: false },
      statusTransition: { open: vi.fn() },
      prosecute: { open: vi.fn() },
      mergeIncident: { open: vi.fn() },
    });
    const row = { id: "I", status: "DANG_XAC_MINH" };
    const visibleKeys = incidentsRowActions
      .all()
      .filter((action) =>
        action.visible ? action.visible(row, context) : true,
      )
      .map((action) => action.key);

    expect(visibleKeys).toContain("view");
    expect(visibleKeys).toContain("print");
    expect(visibleKeys).toContain("assign");
    expect(visibleKeys).not.toContain("edit");
    expect(visibleKeys).not.toContain("delete");
    expect(visibleKeys).not.toContain("transition");
    expect(visibleKeys).not.toContain("merge");
    expect(visibleKeys).not.toContain("prosecute");
  });

  it("Transition visible when statusTransition provided + status has valid transitions", () => {
    const action = incidentsRowActions
      .all()
      .find((a) => a.key === "transition")!;
    const ctxWith = makeCtx({ statusTransition: { open: vi.fn() } });
    expect(action.visible?.({ id: "I", status: "TIEP_NHAN" }, ctxWith)).toBe(
      true,
    );
    expect(
      action.visible?.({ id: "I", status: "DA_CHUYEN_VU_AN" }, ctxWith),
    ).toBe(false);
    expect(action.visible?.({ id: "I", status: "TIEP_NHAN" }, makeCtx())).toBe(
      false,
    );
  });

  describe('"Tạm đình chỉ" on the row (L1 step 1, M-01)', () => {
    const suspend = () => incidentsRowActions.all().find((a) => a.key === "suspend")!;
    const ctx = () => makeCtx({ statusTransition: { open: vi.fn() } });

    it.each(["DANG_XAC_MINH", "DA_PHAN_CONG", "QUA_HAN", "PHUC_HOI_NGUON_TIN"])(
      "is offered on an incident %s, received, the person may edit",
      (status) => {
        expect(suspend().visible?.({ id: "I", status, intakeStage: "DA_NHAN" }, ctx())).toBe(true);
        // A row that does not say whether it is writable is not refused here (the server decides).
        expect(suspend().visible?.({ id: "I", status }, ctx())).toBe(true);
      },
    );

    it("is absent where it is not allowed: suspended already, still received, not received, not writable, no edit permission", () => {
      expect(suspend().visible?.({ id: "I", status: "TAM_DINH_CHI" }, ctx())).toBe(false);
      expect(suspend().visible?.({ id: "I", status: "TIEP_NHAN" }, ctx())).toBe(false);
      expect(
        suspend().visible?.({ id: "I", status: "DANG_XAC_MINH", intakeStage: "CHO_NHAN" }, ctx()),
      ).toBe(false);
      expect(suspend().visible?.({ id: "I", status: "DANG_XAC_MINH", quyenGhi: false }, ctx())).toBe(false);
      const noEdit = makeCtx({
        statusTransition: { open: vi.fn() },
        perms: { canDispatch: true, canEdit: false, canDelete: true },
      });
      expect(suspend().visible?.({ id: "I", status: "DANG_XAC_MINH" }, noEdit)).toBe(false);
      expect(suspend().visible?.({ id: "I", status: "DANG_XAC_MINH" }, makeCtx())).toBe(false);
    });

    it("opens S-10 straight, with the stamp of the row", () => {
      const open = vi.fn();
      suspend().execute(
        { id: "I4", status: "DANG_XAC_MINH", updatedAt: "2026-01-01T00:00:00Z" },
        makeCtx({ statusTransition: { open } }),
      );
      expect(open).toHaveBeenCalledWith({
        recordId: "I4",
        currentStatus: "DANG_XAC_MINH",
        currentUpdatedAt: "2026-01-01T00:00:00Z",
        target: "TAM_DINH_CHI",
      });
    });
  });

  it("Transition execute opens statusTransition modal", () => {
    const action = incidentsRowActions
      .all()
      .find((a) => a.key === "transition")!;
    const open = vi.fn();
    const ctx = makeCtx({ statusTransition: { open } });
    action.execute(
      { id: "I3", status: "DANG_XAC_MINH", updatedAt: "2026-01-01T00:00:00Z" },
      ctx,
    );
    expect(open).toHaveBeenCalledWith({
      recordId: "I3",
      currentStatus: "DANG_XAC_MINH",
      currentUpdatedAt: "2026-01-01T00:00:00Z",
    });
  });

  it("Prosecute visible only when status ∈ {DANG_XAC_MINH, DA_PHAN_CONG} + provider", () => {
    const action = incidentsRowActions
      .all()
      .find((a) => a.key === "prosecute")!;
    const ctxWith = makeCtx({ prosecute: { open: vi.fn() } });
    expect(
      action.visible?.({ id: "I", status: "DANG_XAC_MINH" }, ctxWith),
    ).toBe(true);
    expect(action.visible?.({ id: "I", status: "DA_PHAN_CONG" }, ctxWith)).toBe(
      true,
    );
    expect(action.visible?.({ id: "I", status: "TIEP_NHAN" }, ctxWith)).toBe(
      false,
    );
    expect(
      action.visible?.({ id: "I", status: "DANG_XAC_MINH" }, makeCtx()),
    ).toBe(false);
  });

  it("Prosecute execute opens prosecute modal with incident name", () => {
    const action = incidentsRowActions
      .all()
      .find((a) => a.key === "prosecute")!;
    const open = vi.fn();
    const ctx = makeCtx({ prosecute: { open } });
    action.execute(
      {
        id: "I4",
        status: "DANG_XAC_MINH",
        name: "Vụ việc HS-2026-007",
        updatedAt: "2026-05-01T00:00:00Z",
      },
      ctx,
    );
    expect(open).toHaveBeenCalledWith({
      recordId: "I4",
      incidentName: "Vụ việc HS-2026-007",
      currentUpdatedAt: "2026-05-01T00:00:00Z",
    });
  });

  it("View navigates to /vu-viec/:id", () => {
    const ctx = makeCtx();
    const view = incidentsRowActions.all().find((a) => a.key === "view")!;
    view.execute({ id: "I1", status: "TIEP_NHAN" }, ctx);
    expect(ctx.navigate).toHaveBeenCalledWith("/vu-viec/I1");
  });

  it("Phân công requires canDispatch, opens AssignModal with resourceType=incidents", () => {
    const assign = incidentsRowActions.all().find((a) => a.key === "assign")!;
    expect(
      assign.visible?.(
        { id: "I", status: "X" },
        makeCtx({ perms: { canDispatch: false } }),
      ),
    ).toBe(false);
    const ctx = makeCtx();
    const row: IncidentRowForActions = {
      id: "I2",
      status: "TIEP_NHAN",
      assignedTeamId: "T9",
      updatedAt: "2026-01-02T00:00:00Z",
    };
    assign.execute(row, ctx);
    expect(ctx.assignModal.open).toHaveBeenCalledWith({
      resourceType: "incidents",
      recordId: "I2",
      currentTeamId: "T9",
      currentUpdatedAt: "2026-01-02T00:00:00Z",
    });
  });

  it("Delete TIEP_NHAN-only", () => {
    const del = incidentsRowActions.all().find((a) => a.key === "delete")!;
    expect(
      del.disabled?.({ id: "I", status: "TIEP_NHAN" }, makeCtx()),
    ).toBeNull();
    expect(
      del.disabled?.({ id: "I", status: "DANG_XAC_MINH" }, makeCtx()),
    ).toContain("Tiếp nhận");
  });
});

describe("incidentsListFilters", () => {
  it("registers existing fields plus the approved intake/history/empty-field filters", () => {
    // Vụ việc trước đây KHÔNG có ô ngày nào trong registry, nên Từ/Đến ngày ở đây là ô
    // mới thật, không phải trùng với ô sẵn có như ở Đơn thư và Vụ án.
    // 15/09/2026: Đơn vị / STT / STT cũ chuyển sang ô tìm kiếm dạng thẻ. `reporter` Ở LẠI: nó tra
    // CCCD/SĐT người tố giác — không cột nào trên danh sách mang nó nên không thành thẻ được.
    expect(incidentsListFilters.all().map((f) => f.key)).toEqual([
      "tinhTrangHoSo",
      "tinhTrangThoiHieu",
      "intakeStage",
      "emptyField",
      "historyStatus",
      "loaiDonVu",
      // "Phân loại tội phạm" (AC-26): ô gõ-để-tìm bốn mức.
      "capDoToiPham",
      "reporter",
      "fromDateRange",
      "toDateRange",
      "canBoNhapId",
      // Ô "Tính theo" (25/08/2026): cán bộ đổi TẠM kỳ thống kê tính theo ngày tiếp nhận hay
      // ngày tạo; để trống thì theo cấu hình admin đặt trong Cài đặt hệ thống.
      "thongKeTruongNgay",
      // Mức cảnh báo của quy trình xử lý (PR 11): ô chỉ hiện khi máy chủ trả cảnh báo.
      "alertBand",
    ]);
  });

  it("khoá địa chỉ trang không trùng nhau", () => {
    const keys = incidentsListFilters.all().map((f) => f.urlKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  /**
   * HỢP ĐỒNG ĐỔI CÓ CHỦ ĐÍCH (trước: có field 'keyword').
   *
   * `keyword` trùng chức năng với ô tìm kiếm trên thanh công cụ (cùng tra mã/tên), và
   * param này KHÔNG có trong `QueryIncidentsDto` — mà backend bật `forbidNonWhitelisted`
   * nên gửi lên là 400. Tức là dùng bộ lọc đó đang làm mất trắng danh sách.
   */
  it("KHÔNG còn field keyword (trùng ô tìm kiếm + gây 400)", () => {
    expect(
      incidentsListFilters.all().find((f) => f.key === "keyword"),
    ).toBeUndefined();
  });

  it("capDoToiPham is a type-to-search box (FKSelect) with the four levels, light to heavy (AC-26, BR-23)", () => {
    const f = incidentsListFilters.all().find((x) => x.key === "capDoToiPham")!;
    expect(f.type).toBe("fkSelect");
    expect(f.options).toEqual([
      { value: "IT_NGHIEM_TRONG", label: "Ít nghiêm trọng" },
      { value: "NGHIEM_TRONG", label: "Nghiêm trọng" },
      { value: "RAT_NGHIEM_TRONG", label: "Rất nghiêm trọng" },
      { value: "DAC_BIET_NGHIEM_TRONG", label: "Đặc biệt nghiêm trọng" },
    ]);
  });

  it("loaiDonVu is enumSelect with 3 options", () => {
    const f = incidentsListFilters.all().find((x) => x.key === "loaiDonVu")!;
    expect(f.type).toBe("enumSelect");
    expect(f.options).toHaveLength(3);
    expect(f.options?.map((o) => o.value)).toEqual([
      "TO_GIAC",
      "TIN_BAO",
      "KIEN_NGHI_KHOI_TO",
    ]);
  });

  it("legacy testid pattern preserved", () => {
    expect(incidentsListFilters.all().map((f) => f.testid)).toEqual([
      "filter-tinh-trang-ho-so",
      "filter-thoi-hieu",
      "filter-intake-stage",
      "filter-empty-field",
      "filter-history-status",
      "filter-loai-don-vu",
      "filter-cap-do-toi-pham",
      "filter-reporter",
      "filter-from-date",
      "filter-to-date",
      "filter-can-bo-nhap",
      "filter-tinh-theo",
      "filter-alert-band",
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
describe("incidentsRowActions — in chứng từ từ danh sách", () => {
  it("có hành động in, nằm NGAY TRÊN cột Thao tác chứ không nấp trong menu", () => {
    const inChungTu = incidentsRowActions.all().find((a) => a.key === "print");

    expect(inChungTu).toBeDefined();
    // Nấp trong menu ⋮ là vẫn tốn hai lần bấm — đúng thứ anh yêu cầu bỏ đi.
    expect(inChungTu!.position).toBe("inline");
  });

  it("bấm in mở modal với ĐÚNG thực thể và id của dòng", () => {
    const ctx = makeCtx();
    const inChungTu = incidentsRowActions.all().find((a) => a.key === "print")!;

    inChungTu.execute({ id: "I9", status: "TIEP_NHAN" }, ctx);

    expect(ctx.printModal.open).toHaveBeenCalledWith({
      entity: "incidents",
      entityId: "I9",
    });
  });
});
