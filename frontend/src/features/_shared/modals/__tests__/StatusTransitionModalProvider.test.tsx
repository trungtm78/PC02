import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { StatusTransitionModalProvider } from "../StatusTransitionModalProvider";
import { useStatusTransitionModal } from "../StatusTransitionModalContext";
import { stayRegister } from "@/locales/stayRegister.vi";
import { incidentStatus } from "@/locales/incidentStatus.vi";
import { INCIDENT_STATUS_LABEL } from "@/shared/enums/status-labels";

// CatalogSelect (dùng trong modal) gọi useQuery → cần QueryClient (như app thật ở root).
function renderWithQC(ui: ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const patchMock = vi.fn();
const getMock = vi.fn();
vi.mock("@/lib/api", () => ({
  api: {
    patch: (...args: unknown[]) => patchMock(...args),
    get: (...args: unknown[]) => getMock(...args),
  },
}));

// The type-to-search boxes of the suspension dialog scroll their highlighted row into view; jsdom has none.
Element.prototype.scrollIntoView = vi.fn();

function Consumer({
  currentStatus = "DANG_XAC_MINH",
  onSuccessSpy = vi.fn(),
}: {
  currentStatus?: string;
  onSuccessSpy?: () => void;
}) {
  const m = useStatusTransitionModal();
  return (
    <button
      data-testid="open-transition"
      onClick={() =>
        m.open({
          recordId: "I1",
          currentStatus,
          currentUpdatedAt: "2026-01-01T00:00:00Z",
          onSuccess: onSuccessSpy,
        })
      }
    >
      open
    </button>
  );
}

afterEach(() => vi.restoreAllMocks());

beforeEach(() => {
  patchMock.mockReset();
  patchMock.mockResolvedValue({ data: { success: true } });
  getMock.mockReset();
  getMock.mockImplementation((url: string) =>
    url === "/incidents/I1"
      ? Promise.resolve({
          data: {
            success: true,
            data: {
              id: "I1",
              status: "DANG_XAC_MINH",
              updatedAt: "2026-01-01T00:00:00Z",
              ngayTiepNhanNguonTin: "2025-12-01T00:00:00.000Z",
            },
          },
        })
      : Promise.resolve({ data: [] }),
  );
});

describe("StatusTransitionModalProvider", () => {
  it("restored transfer requires a destination and uses the dedicated transfer API with checked version", async () => {
    renderWithQC(<StatusTransitionModalProvider><Consumer currentStatus="PHUC_HOI_NGUON_TIN" /></StatusTransitionModalProvider>);
    act(() => screen.getByTestId("open-transition").click());
    fireEvent.change(screen.getByTestId("status-transition-select"), { target: { value: "DA_CHUYEN_DON_VI" } });
    const submit = screen.getByTestId("btn-confirm-transition");
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByTestId("transition-transfer-unit"), { target: { value: "   " } });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByTestId("transition-transfer-unit"), { target: { value: "  Đơn vị nhận mới  " } });
    expect(submit).not.toBeDisabled();
    fireEvent.click(submit);
    await waitFor(() => expect(patchMock).toHaveBeenCalledWith("/incidents/I1/transfer", { donViMoi: "Đơn vị nhận mới", expectedUpdatedAt: "2026-01-01T00:00:00Z" }));
    expect(patchMock).not.toHaveBeenCalledWith("/incidents/I1/status", expect.anything());
  });
  it("exposes useStatusTransitionModal().open which mounts modal", () => {
    renderWithQC(
      <StatusTransitionModalProvider>
        <Consumer />
      </StatusTransitionModalProvider>,
    );
    expect(
      screen.queryByTestId("status-transition-modal"),
    ).not.toBeInTheDocument();
    act(() => screen.getByTestId("open-transition").click());
    expect(screen.getByTestId("status-transition-modal")).toBeInTheDocument();
  });

  it("renders only valid transitions for current status", () => {
    renderWithQC(
      <StatusTransitionModalProvider>
        <Consumer currentStatus="TIEP_NHAN" />
      </StatusTransitionModalProvider>,
    );
    act(() => screen.getByTestId("open-transition").click());
    // TIEP_NHAN → DANG_XAC_MINH, DA_PHAN_CONG, DA_CHUYEN_DON_VI, PHAN_LOAI_DAN_SU
    const select = screen.getByTestId(
      "status-transition-select",
    ) as HTMLSelectElement;
    const optionValues = Array.from(select.options).map((o) => o.value);
    expect(optionValues).toContain("DANG_XAC_MINH");
    expect(optionValues).toContain("DA_PHAN_CONG");
    // NOT in TIEP_NHAN's valid transitions:
    expect(optionValues).not.toContain("TIEP_NHAN"); // can't transition to self
    expect(optionValues).not.toContain("KHONG_KHOI_TO"); // not valid from TIEP_NHAN
  });

  it("shows conditional lyDoKhongKhoiTo field only when status=KHONG_KHOI_TO", () => {
    renderWithQC(
      <StatusTransitionModalProvider>
        <Consumer currentStatus="DANG_XAC_MINH" />
      </StatusTransitionModalProvider>,
    );
    act(() => screen.getByTestId("open-transition").click());
    expect(
      screen.queryByTestId("field-ly-do-khong-khoi-to"),
    ).not.toBeInTheDocument();
    const select = screen.getByTestId(
      "status-transition-select",
    ) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "KHONG_KHOI_TO" } });
    expect(screen.getByTestId("field-ly-do-khong-khoi-to")).toBeInTheDocument();
  });

  it("PR-1 catalog: select lý do hiển thị NHÃN tiếng Việt, không phải code thô", () => {
    renderWithQC(
      <StatusTransitionModalProvider>
        <Consumer currentStatus="DANG_XAC_MINH" />
      </StatusTransitionModalProvider>,
    );
    act(() => screen.getByTestId("open-transition").click());
    const select = screen.getByTestId(
      "status-transition-select",
    ) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "KHONG_KHOI_TO" } });
    const lyDo = screen.getByTestId("ly-do-khong-khoi-to-select");
    // Khoản 1e = "đại xá"; KHÔNG được hiển thị code enum thô.
    expect(lyDo.textContent).toContain("đại xá");
    expect(lyDo.textContent).not.toContain("TOI_PHAM_DA_DUOC_XOA_AN_TICH");
    // value option vẫn là code (gửi BE đúng).
    const opts = Array.from((lyDo as HTMLSelectElement).options).map(
      (o) => o.value,
    );
    expect(opts).toContain("KHONG_CO_SU_VIEC");
  });

  it("submit calls PATCH /incidents/:id/status with status + payload", async () => {
    const onSuccess = vi.fn();
    renderWithQC(
      <StatusTransitionModalProvider>
        <Consumer currentStatus="DANG_XAC_MINH" onSuccessSpy={onSuccess} />
      </StatusTransitionModalProvider>,
    );
    act(() => screen.getByTestId("open-transition").click());
    const select = screen.getByTestId(
      "status-transition-select",
    ) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "DA_PHAN_CONG" } });
    fireEvent.change(screen.getByTestId("transition-decision-number"), {
      target: { value: "QD-PC-001" },
    });
    fireEvent.change(screen.getByTestId("transition-decision-date"), {
      target: { value: "2026-10-06" },
    });
    await act(async () => {
      screen.getByTestId("btn-confirm-transition").click();
    });
    await waitFor(() => {
      expect(patchMock).toHaveBeenCalledWith(
        "/incidents/I1/status",
        expect.objectContaining({
          status: "DA_PHAN_CONG",
          expectedUpdatedAt: "2026-01-01T00:00:00Z",
        }),
      );
      expect(onSuccess).toHaveBeenCalled();
    });
  });

  it("blocks submit when KHONG_KHOI_TO selected but lyDoKhongKhoiTo empty", async () => {
    renderWithQC(
      <StatusTransitionModalProvider>
        <Consumer currentStatus="DANG_XAC_MINH" />
      </StatusTransitionModalProvider>,
    );
    act(() => screen.getByTestId("open-transition").click());
    const select = screen.getByTestId(
      "status-transition-select",
    ) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "KHONG_KHOI_TO" } });
    const confirm = screen.getByTestId("btn-confirm-transition");
    expect(confirm).toBeDisabled();
  });

  it("the target Tạm đình chỉ opens the suspension dialog S-10 in place of this one (L1)", async () => {
    const onSuccess = vi.fn();
    renderWithQC(
      <StatusTransitionModalProvider>
        <Consumer currentStatus="DANG_XAC_MINH" onSuccessSpy={onSuccess} />
      </StatusTransitionModalProvider>,
    );
    act(() => screen.getByTestId("open-transition").click());
    fireEvent.change(screen.getByTestId("status-transition-select"), {
      target: { value: "TAM_DINH_CHI" },
    });
    expect(screen.queryByTestId("status-transition-modal")).not.toBeInTheDocument();
    expect(screen.getByTestId("suspend-incident-dialog")).toBeInTheDocument();
    // The older cells of the transition (no required basis) are not drawn for this target any more.
    expect(screen.queryByTestId("transition-tdc-reasons")).not.toBeInTheDocument();

    fireEvent.change(await screen.findByTestId("suspend-decision-number"), {
      target: { value: "150/QĐ-TĐC" },
    });
    fireEvent.change(screen.getByTestId("suspend-decision-date"), {
      target: { value: "2026-01-02" },
    });
    fireEvent.click(screen.getByTestId("suspend-reasons-trigger"));
    fireEvent.click(
      await screen.findByTestId("suspend-reasons-option-CHUA_CO_KET_QUA_GIAM_DINH"),
    );
    fireEvent.change(screen.getByTestId("suspend-basis-clause"), {
      target: { value: "Điều 148 BLTTHS" },
    });
    patchMock.mockResolvedValue({
      data: { success: true, data: {}, stayEntry: { id: "e-7", code: "TDC-2026-00007" } },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("btn-suspend-save"));
    });

    expect(patchMock).toHaveBeenCalledWith(
      "/incidents/I1/status",
      expect.objectContaining({
        status: "TAM_DINH_CHI",
        legalBasisClause: "Điều 148 BLTTHS",
        expectedUpdatedAt: "2026-01-01T00:00:00Z",
      }),
    );
    // The list behind refreshes its row at once; the notice stays until it is closed.
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId("suspend-done")).toHaveTextContent("TDC-2026-00007");
    fireEvent.click(screen.getByTestId("btn-suspend-close"));
    expect(screen.queryByTestId("suspend-incident-dialog")).not.toBeInTheDocument();
  });

  it("Huỷ on the suspension dialog goes back to the choice of the target; closing it changes nothing", async () => {
    const onSuccess = vi.fn();
    renderWithQC(
      <StatusTransitionModalProvider>
        <Consumer currentStatus="DANG_XAC_MINH" onSuccessSpy={onSuccess} />
      </StatusTransitionModalProvider>,
    );
    act(() => screen.getByTestId("open-transition").click());
    fireEvent.change(screen.getByTestId("status-transition-select"), {
      target: { value: "TAM_DINH_CHI" },
    });
    fireEvent.click(await screen.findByTestId("btn-suspend-cancel"));
    expect(screen.queryByTestId("suspend-incident-dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("status-transition-modal")).toBeInTheDocument();
    expect((screen.getByTestId("status-transition-select") as HTMLSelectElement).value).toBe("");
    // Back to S-10, then closed with its close button: nothing is left open, nothing written.
    fireEvent.change(screen.getByTestId("status-transition-select"), {
      target: { value: "TAM_DINH_CHI" },
    });
    fireEvent.click(await screen.findByTestId("btn-suspend-x"));
    expect(screen.queryByTestId("suspend-incident-dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("status-transition-modal")).not.toBeInTheDocument();
    expect(patchMock).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("opened straight on Tạm đình chỉ (the row's button), S-10 opens alone and Huỷ closes it", async () => {
    function Straight() {
      const m = useStatusTransitionModal();
      return (
        <button
          data-testid="open-suspend"
          onClick={() =>
            m.open({
              recordId: "I1",
              currentStatus: "DANG_XAC_MINH",
              currentUpdatedAt: "2026-01-01T00:00:00Z",
              target: "TAM_DINH_CHI",
            })
          }
        >
          suspend
        </button>
      );
    }
    renderWithQC(
      <StatusTransitionModalProvider>
        <Straight />
      </StatusTransitionModalProvider>,
    );
    act(() => screen.getByTestId("open-suspend").click());
    expect(screen.queryByTestId("status-transition-modal")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByTestId("btn-suspend-cancel"));
    expect(screen.queryByTestId("suspend-incident-dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("status-transition-modal")).not.toBeInTheDocument();
  });

  it("cancel closes modal without API call", () => {
    renderWithQC(
      <StatusTransitionModalProvider>
        <Consumer />
      </StatusTransitionModalProvider>,
    );
    act(() => screen.getByTestId("open-transition").click());
    act(() => screen.getByTestId("btn-cancel-transition").click());
    expect(
      screen.queryByTestId("status-transition-modal"),
    ).not.toBeInTheDocument();
    expect(patchMock).not.toHaveBeenCalled();
  });

  const openOn = (currentStatus: string) => {
    renderWithQC(
      <StatusTransitionModalProvider>
        <Consumer currentStatus={currentStatus} />
      </StatusTransitionModalProvider>,
    );
    act(() => screen.getByTestId("open-transition").click());
  };
  const chooseTarget = (value: string) =>
    fireEvent.change(screen.getByTestId("status-transition-select"), { target: { value } });

  it("restoring a suspended incident says it returns to the status before the suspension (BH-10, BR-31)", () => {
    openOn("TAM_DINH_CHI");
    expect(screen.queryByTestId("transition-restore-notice")).not.toBeInTheDocument();
    chooseTarget("PHUC_HOI_NGUON_TIN");
    const notice = screen.getByTestId("transition-restore-notice");
    expect(notice).toHaveTextContent("trở về trạng thái trước khi tạm đình chỉ");
    expect(notice).toHaveTextContent("không dừng ở “Phục hồi nguồn tin”");
    expect(notice).toHaveTextContent("Sổ tạm đình chỉ");
    chooseTarget("TDC_HET_THOI_HIEU");
    expect(screen.queryByTestId("transition-restore-notice")).not.toBeInTheDocument();
  });

  // The older way of restoring ends the same entry as the register's own dialog, so it says the same words (L5.5).
  it("after a restoration says which status the incident returned to, with a link to it", async () => {
    patchMock.mockResolvedValue({
      data: {
        success: true,
        data: { id: "I1", code: "VV-2026-00007", status: "DANG_XAC_MINH" },
        stayEntry: { id: "E1", code: "TDC-2026-00001" },
      },
    });
    openOn("TAM_DINH_CHI");
    chooseTarget("PHUC_HOI_NGUON_TIN");
    fireEvent.change(screen.getByTestId("transition-decision-number"), { target: { value: "1/QĐ" } });
    fireEvent.change(screen.getByTestId("transition-decision-date"), { target: { value: "2026-01-02" } });
    await act(async () => {
      fireEvent.click(screen.getByTestId("btn-confirm-transition"));
    });
    const done = screen.getByTestId("transition-restored");
    expect(done).toHaveAttribute("role", "status");
    expect(done).toHaveTextContent(
      stayRegister.restore.done("VV-2026-00007", INCIDENT_STATUS_LABEL.DANG_XAC_MINH),
    );
    expect(screen.getByRole("link", { name: stayRegister.restore.openRecord("VV-2026-00007") })).toHaveAttribute(
      "href",
      "/vu-viec/I1",
    );
    fireEvent.click(screen.getByTestId("btn-dismiss-restored"));
    expect(screen.queryByTestId("transition-restored")).not.toBeInTheDocument();
  });

  it("says nothing of a restoration after any other change of status", async () => {
    openOn("PHUC_HOI_NGUON_TIN");
    chooseTarget("DA_CHUYEN_DON_VI");
    fireEvent.change(screen.getByTestId("transition-transfer-unit"), { target: { value: "Đơn vị khác" } });
    await act(async () => {
      fireEvent.click(screen.getByTestId("btn-confirm-transition"));
    });
    expect(screen.queryByTestId("transition-restored")).not.toBeInTheDocument();
  });

  // The register records the expiry with the decision (L6.3, BR-12): the server answers 400 without its number and date,
  // so this dialog explains what the two statuses do and asks for both before it sends anything (I-3).
  it.each(["TDC_HET_THOI_HIEU", "TDC_HTH_KHONG_KT"])(
    "choosing %s explains the recording of the expiry and asks for the decision number and date",
    async (target) => {
      openOn("TAM_DINH_CHI");
      expect(screen.queryByTestId("transition-expiry-notice")).not.toBeInTheDocument();
      // Changing the target takes the explanation away; choosing it again brings it back.
      chooseTarget(target);
      chooseTarget("PHUC_HOI_NGUON_TIN");
      expect(screen.queryByTestId("transition-expiry-notice")).not.toBeInTheDocument();
      chooseTarget(target);
      const notice = screen.getByTestId("transition-expiry-notice");
      expect(notice).toHaveTextContent(incidentStatus.transition.expiry.notice);
      expect(notice).toHaveTextContent("Sổ tạm đình chỉ");
      const confirm = screen.getByTestId("btn-confirm-transition");
      expect(confirm).toBeDisabled();
      expect(screen.getByTestId("transition-missing")).toHaveTextContent(
        "Còn thiếu: Số quyết định, Ngày quyết định.",
      );
      fireEvent.change(screen.getByTestId("transition-decision-number"), { target: { value: "99/QĐ-HTH" } });
      fireEvent.change(screen.getByTestId("transition-decision-date"), { target: { value: "2026-01-04" } });
      fireEvent.change(screen.getByTestId("transition-basis"), { target: { value: "Hết thời hiệu theo Điều 27" } });
      expect(confirm).not.toBeDisabled();
      await act(async () => {
        fireEvent.click(confirm);
      });
      expect(patchMock).toHaveBeenCalledTimes(1);
      expect(patchMock).toHaveBeenCalledWith(
        "/incidents/I1/status",
        expect.objectContaining({
          status: target,
          decisionNumber: "99/QĐ-HTH",
          decisionDate: "2026-01-04",
          canCu: "Hết thời hiệu theo Điều 27",
          expectedUpdatedAt: "2026-01-01T00:00:00Z",
        }),
      );
    },
  );

  it("a locked Xác nhận looks locked and the missing cells are named (BH-11)", () => {
    openOn("TAM_DINH_CHI");
    const confirm = screen.getByTestId("btn-confirm-transition");
    const missing = () => screen.getByTestId("transition-missing");
    expect(confirm).toBeDisabled();
    expect(confirm.className).toContain("disabled:opacity-50");
    expect(confirm.className).toContain("disabled:cursor-not-allowed");
    expect(missing()).toHaveTextContent("Còn thiếu: Chuyển sang trạng thái.");

    chooseTarget("PHUC_HOI_NGUON_TIN");
    expect(missing()).toHaveTextContent("Còn thiếu: Số quyết định, Ngày quyết định.");
    expect(confirm).toHaveAttribute("aria-describedby", missing().id);
    fireEvent.change(screen.getByTestId("transition-decision-number"), { target: { value: "1/QĐ" } });
    expect(missing()).toHaveTextContent("Còn thiếu: Ngày quyết định.");
    fireEvent.change(screen.getByTestId("transition-decision-date"), { target: { value: "2026-01-02" } });
    expect(screen.queryByTestId("transition-missing")).not.toBeInTheDocument();
    expect(confirm).not.toBeDisabled();
    expect(confirm).not.toHaveAttribute("aria-describedby");
  });

  it("names the destination of a transfer and the reason of a refusal to prosecute when they are missing (BH-11)", () => {
    openOn("PHUC_HOI_NGUON_TIN");
    chooseTarget("DA_CHUYEN_DON_VI");
    expect(screen.getByTestId("transition-missing")).toHaveTextContent("Còn thiếu: Đơn vị nhận.");
    chooseTarget("KHONG_KHOI_TO");
    expect(screen.getByTestId("transition-missing")).toHaveTextContent(
      "Còn thiếu: Số quyết định, Ngày quyết định, Lý do không khởi tố.",
    );
  });

  it("reading a changed incident again in S-10 refreshes the row behind too (BH-28)", async () => {
    const onSuccess = vi.fn();
    patchMock.mockRejectedValue(
      Object.assign(new Error("x"), {
        isAxiosError: true,
        response: { status: 409, data: { error: { code: "STAY_RECORD_CHANGED", details: [] } } },
      }),
    );
    renderWithQC(
      <StatusTransitionModalProvider>
        <Consumer currentStatus="DANG_XAC_MINH" onSuccessSpy={onSuccess} />
      </StatusTransitionModalProvider>,
    );
    act(() => screen.getByTestId("open-transition").click());
    chooseTarget("TAM_DINH_CHI");
    fireEvent.change(await screen.findByTestId("suspend-decision-number"), { target: { value: "150/QĐ-TĐC" } });
    fireEvent.change(screen.getByTestId("suspend-decision-date"), { target: { value: "2026-01-02" } });
    fireEvent.click(screen.getByTestId("suspend-reasons-trigger"));
    fireEvent.click(await screen.findByTestId("suspend-reasons-option-CHUA_CO_KET_QUA_GIAM_DINH"));
    fireEvent.change(screen.getByTestId("suspend-basis-clause"), { target: { value: "Điều 148 BLTTHS" } });
    await act(async () => {
      fireEvent.click(screen.getByTestId("btn-suspend-save"));
    });
    expect(onSuccess).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(await screen.findByTestId("btn-suspend-reload"));
    });
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("suspend-incident-dialog")).toBeInTheDocument();
  });

  it('"Huỷ" after "Tải lại" goes back to the targets of the incident as it is now', async () => {
    patchMock.mockRejectedValueOnce(
      Object.assign(new Error("x"), {
        isAxiosError: true,
        response: { status: 409, data: { error: { code: "STAY_RECORD_CHANGED", details: [] } } },
      }),
    );
    openOn("DANG_XAC_MINH");
    chooseTarget("TAM_DINH_CHI");
    fireEvent.change(await screen.findByTestId("suspend-decision-number"), { target: { value: "150/QĐ-TĐC" } });
    fireEvent.change(screen.getByTestId("suspend-decision-date"), { target: { value: "2026-01-02" } });
    fireEvent.click(screen.getByTestId("suspend-reasons-trigger"));
    fireEvent.click(await screen.findByTestId("suspend-reasons-option-CHUA_CO_KET_QUA_GIAM_DINH"));
    fireEvent.change(screen.getByTestId("suspend-basis-clause"), { target: { value: "Điều 148 BLTTHS" } });
    await act(async () => {
      fireEvent.click(screen.getByTestId("btn-suspend-save"));
    });
    // Another person suspended it meanwhile.
    getMock.mockImplementation((url: string) =>
      url === "/incidents/I1"
        ? Promise.resolve({
            data: { success: true, data: { id: "I1", status: "TAM_DINH_CHI", updatedAt: "2026-01-03T00:00:00Z" } },
          })
        : Promise.resolve({ data: [] }),
    );
    await act(async () => {
      fireEvent.click(await screen.findByTestId("btn-suspend-reload"));
    });
    await screen.findByTestId("suspend-no-longer");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByTestId("btn-suspend-cancel"));

    expect(screen.getByTestId("status-transition-modal")).toHaveTextContent("Trạng thái hiện tại: Tạm đình chỉ");
    chooseTarget("TDC_HET_THOI_HIEU");
    // The server refuses the two expiry statuses without the decision: this dialog asks for it (I-3).
    fireEvent.change(screen.getByTestId("transition-decision-number"), { target: { value: "99/QĐ-HTH" } });
    fireEvent.change(screen.getByTestId("transition-decision-date"), { target: { value: "2026-01-04" } });
    await act(async () => {
      fireEvent.click(screen.getByTestId("btn-confirm-transition"));
    });
    expect(patchMock).toHaveBeenLastCalledWith(
      "/incidents/I1/status",
      expect.objectContaining({
        status: "TDC_HET_THOI_HIEU",
        expectedUpdatedAt: "2026-01-03T00:00:00Z",
        decisionNumber: "99/QĐ-HTH",
        decisionDate: "2026-01-04",
      }),
    );
  });

  const leaveWays = [
    ["the close button", () => fireEvent.click(screen.getByTestId("btn-suspend-x")), false],
    ["Escape", () => fireEvent.keyDown(screen.getByTestId("suspend-decision-number"), { key: "Escape" }), false],
    ['"Huỷ"', () => fireEvent.click(screen.getByTestId("btn-suspend-cancel")), true],
  ] as const;

  it.each(leaveWays)("leaving by %s while \"Tải lại\" is on its way does not bring the dialog back", async (_, leave, backToTargets) => {
    patchMock.mockRejectedValueOnce(
      Object.assign(new Error("x"), {
        isAxiosError: true,
        response: { status: 409, data: { error: { code: "STAY_RECORD_CHANGED", details: [] } } },
      }),
    );
    openOn("DANG_XAC_MINH");
    chooseTarget("TAM_DINH_CHI");
    fireEvent.change(await screen.findByTestId("suspend-decision-number"), { target: { value: "150/QĐ-TĐC" } });
    fireEvent.change(screen.getByTestId("suspend-decision-date"), { target: { value: "2026-01-02" } });
    fireEvent.click(screen.getByTestId("suspend-reasons-trigger"));
    fireEvent.click(await screen.findByTestId("suspend-reasons-option-CHUA_CO_KET_QUA_GIAM_DINH"));
    fireEvent.change(screen.getByTestId("suspend-basis-clause"), { target: { value: "Điều 148 BLTTHS" } });
    await act(async () => {
      fireEvent.click(screen.getByTestId("btn-suspend-save"));
    });
    let answer: () => void = () => {};
    getMock.mockImplementation((url: string) =>
      url === "/incidents/I1"
        ? new Promise((resolve) => {
            answer = () =>
              resolve({
                data: { success: true, data: { id: "I1", status: "DANG_XAC_MINH", updatedAt: "2026-01-03T00:00:00Z" } },
              });
          })
        : Promise.resolve({ data: [] }),
    );
    fireEvent.click(await screen.findByTestId("btn-suspend-reload"));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    leave();
    expect(screen.queryByTestId("suspend-incident-dialog")).not.toBeInTheDocument();
    await act(async () => {
      answer();
    });

    expect(screen.queryByTestId("suspend-incident-dialog")).not.toBeInTheDocument();
    expect(screen.queryAllByRole("dialog")).toHaveLength(backToTargets ? 1 : 0);
  });

  it("throws if hook called outside provider", () => {
    const Bad = () => {
      useStatusTransitionModal();
      return null;
    };
    const ce = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Bad />)).toThrow(/StatusTransitionModalProvider/);
    ce.mockRestore();
  });
});

// BH-32: with the restore-source option the dialog is taller than a laptop viewport. jsdom has no layout, so the
// structure that lets it scroll is asserted: a panel bounded by the viewport, one scrolling body, and the title, the
// close button and the actions outside that body.
describe("StatusTransitionModalProvider: a short viewport", () => {
  it("scrolls the body inside a panel bounded by the viewport, with title and actions outside the body", () => {
    renderWithQC(
      <StatusTransitionModalProvider>
        <Consumer currentStatus="TAM_DINH_CHI" />
      </StatusTransitionModalProvider>,
    );
    act(() => screen.getByTestId("open-transition").click());
    fireEvent.change(screen.getByTestId("status-transition-select"), {
      target: { value: "PHUC_HOI_NGUON_TIN" },
    });

    expect(screen.getByTestId("status-transition-panel")).toHaveClass("flex", "flex-col", "max-h-[90vh]");
    const body = screen.getByTestId("status-transition-body");
    expect(body).toHaveClass("min-h-0", "overflow-y-auto");
    expect(body).toContainElement(screen.getByTestId("status-transition-select"));
    expect(body).toContainElement(screen.getByTestId("transition-restore-notice"));
    expect(body).toContainElement(screen.getByTestId("transition-note"));
    for (const fixed of [
      screen.getByRole("heading"),
      screen.getByRole("button", { name: "Đóng" }),
      screen.getByTestId("transition-missing"),
      screen.getByTestId("btn-cancel-transition"),
      screen.getByTestId("btn-confirm-transition"),
    ]) {
      expect(body).not.toContainElement(fixed);
    }
  });
});

// The server's refusal must be seen next to the button that was pressed, not at the end of the scrolling body.
describe("StatusTransitionModalProvider: a refusal", () => {
  it("is shown with the actions, outside the scrolling body", async () => {
    patchMock.mockRejectedValue({ response: { data: { message: "Refused by the server" } } });
    renderWithQC(
      <StatusTransitionModalProvider>
        <Consumer />
      </StatusTransitionModalProvider>,
    );
    act(() => screen.getByTestId("open-transition").click());
    fireEvent.change(screen.getByTestId("status-transition-select"), { target: { value: "DA_GIAI_QUYET" } });
    fireEvent.click(screen.getByTestId("btn-confirm-transition"));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Refused by the server");
    expect(screen.getByTestId("status-transition-body")).not.toContainElement(alert);
    expect(screen.getByTestId("status-transition-panel")).toContainElement(alert);
  });
});

// Same class as BH-31: nothing typed is dropped unasked.
describe("StatusTransitionModalProvider: leaving with something typed", () => {
  const open = (currentStatus?: string) => {
    renderWithQC(
      <StatusTransitionModalProvider>
        <Consumer currentStatus={currentStatus} />
      </StatusTransitionModalProvider>,
    );
    act(() => screen.getByTestId("open-transition").click());
  };
  const choose = (value: string) =>
    fireEvent.change(screen.getByTestId("status-transition-select"), { target: { value } });
  const type = (testId: string, value: string) =>
    fireEvent.change(screen.getByTestId(testId), { target: { value } });
  const byCross = () => fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
  const byCancel = () => fireEvent.click(screen.getByTestId("btn-cancel-transition"));
  const modal = () => screen.queryByTestId("status-transition-modal");

  it.each([
    ["the close button", byCross],
    ["the cancel button", byCancel],
  ])("asks before %s throws away what was typed", (_name, leave) => {
    const asked = vi.spyOn(window, "confirm").mockReturnValue(false);
    open();
    type("transition-note", "typed");
    leave();
    expect(asked).toHaveBeenCalledWith(stayRegister.suspendIncident.discardConfirm);
    expect(screen.getByTestId("transition-note")).toHaveValue("typed");
    asked.mockReturnValue(true);
    leave();
    expect(modal()).not.toBeInTheDocument();
  });

  it.each([
    ["DA_PHAN_CONG", "transition-decision-number", "12/QĐ"],
    ["DA_PHAN_CONG", "transition-decision-date", "2026-01-02"],
    ["KHONG_KHOI_TO", "ly-do-khong-khoi-to-select", ""],
  ])("counts the cells of %s: %s", async (target, testId, value) => {
    const asked = vi.spyOn(window, "confirm").mockReturnValue(false);
    open();
    choose(target);
    if (value) type(testId, value);
    else {
      const reason = await screen.findByTestId(testId);
      await waitFor(() => expect(reason.querySelectorAll("option").length).toBeGreaterThan(1));
      type(testId, reason.querySelectorAll("option")[1].value);
    }
    byCross();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(modal()).toBeInTheDocument();
  });

  // Choosing "Tạm đình chỉ" hands the incident to the suspension dialog, which drops what was typed here.
  it("asks before switching to the suspension dialog throws away what was typed", async () => {
    const asked = vi.spyOn(window, "confirm").mockReturnValue(false);
    open();
    choose("DA_GIAI_QUYET");
    type("transition-note", "typed");
    choose("TAM_DINH_CHI");
    expect(asked).toHaveBeenCalledWith(stayRegister.suspendIncident.discardConfirm);
    expect(screen.queryByTestId("suspend-incident-dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("status-transition-select")).toHaveValue("DA_GIAI_QUYET");
    expect(screen.getByTestId("transition-note")).toHaveValue("typed");
    asked.mockReturnValue(true);
    choose("TAM_DINH_CHI");
    expect(await screen.findByTestId("suspend-incident-dialog")).toBeInTheDocument();
    expect(modal()).not.toBeInTheDocument();
  });

  it("switches to the suspension dialog unasked when nothing was typed", async () => {
    const asked = vi.spyOn(window, "confirm").mockReturnValue(false);
    open();
    choose("TAM_DINH_CHI");
    expect(await screen.findByTestId("suspend-incident-dialog")).toBeInTheDocument();
    expect(asked).not.toHaveBeenCalled();
  });

  it("asks nothing when only the target was chosen", () => {
    const asked = vi.spyOn(window, "confirm").mockReturnValue(false);
    open();
    choose("DA_PHAN_CONG");
    byCancel();
    expect(modal()).not.toBeInTheDocument();
    expect(asked).not.toHaveBeenCalled();
  });

  it("asks nothing after a successful change", async () => {
    const asked = vi.spyOn(window, "confirm").mockReturnValue(false);
    open();
    choose("DA_GIAI_QUYET");
    type("transition-note", "typed");
    fireEvent.click(screen.getByTestId("btn-confirm-transition"));
    await waitFor(() => expect(modal()).not.toBeInTheDocument());
    act(() => screen.getByTestId("open-transition").click());
    byCross();
    expect(modal()).not.toBeInTheDocument();
    expect(asked).not.toHaveBeenCalled();
  });
});
