import {
  fireEvent,
  render,
  screen,
  waitFor,
  act,
} from "./render-governance";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryRouter } from "react-router-dom";
import { AxiosError, AxiosHeaders } from "axios";
import { beforeEach, expect, it, vi } from "vitest";
import inventory from "../../../../../../docs/requirements/case-governance/action-inventory.json";
import { api } from "@/lib/api";
import { stayCodeMessage } from "@/features/stay-register/errors";
import { stayRegister } from "@/locales/stayRegister.vi";
import { caseDeadline } from "@/locales/caseDeadline.vi";
import { LyDoKhongKhoiTo } from "@/shared/enums/generated";
import { LegalActionsPanel } from "../LegalActionsPanel";
import { emptyWorkspace, type WorkspaceData } from "../shared";
vi.mock("@/lib/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}));
const version = "2026-10-06T01:00:00.000Z";
const decision = {
  type: "Actual decision",
  number: "Q-01",
  date: "2026-10-01",
  effectiveDate: "2026-10-02",
  issuer: "Issuing authority",
  signatory: "Actual signatory",
  legalBasis: "Reviewed basis",
  sourceDocumentId: "doc1",
};
const extra = [
  "VERIFY_PHASE",
  "SPLIT_CASE",
  "CORRECT_DECISION",
  "LINK_RELATED",
  "LINK_SOURCE",
  "CLASSIFY_SENSITIVITY",
];
// New catalogue actions the server serves beside the frozen legacy inventory (AC-36, AC-112).
const restoreDiscontinued = {
  code: "RESTORE_DISCONTINUED",
  label: "Phục hồi vụ án từ vụ án đình chỉ",
};
const discontinueSuspended = {
  code: "DISCONTINUE_SUSPENDED",
  label: "Đình chỉ vụ án tạm đình chỉ (căn cứ khác thời hiệu)",
};
const actions = [
  ...inventory.rows,
  restoreDiscontinued,
  discontinueSuspended,
  ...extra.map((code) => ({ code, label: code })),
];
function data(overrides: Partial<WorkspaceData> = {}): WorkspaceData {
  return {
    ...emptyWorkspace,
    capabilities: {
      enabled: true,
      canEdit: true,
      operate: true,
      review: true,
      actorId: "reviewer",
      caseAccessMode: "INTERNAL",
    },
    snapshot: { caseId: "c1", updatedAt: version, handoffs: [], events: [] },
    actions,
    readiness: actions.map((action) => ({
      code: action.code,
      allowed: true,
      ready: false,
      reasons: ["Phải thẩm định bản thực tế"],
      requiredFields: [],
      ruleVersionIds: ["rule1"],
    })),
    ...overrides,
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.get).mockImplementation(async (url) => ({
    data: {
      data: url.includes("/actions/capabilities")
        ? {
            actions: actions.map((action) => ({
              code: action.code,
              allowed: true,
              ready: true,
              reasons: [],
              requiredFields: [],
              ruleVersionIds: ["rule1"],
            })),
          }
        : url.startsWith("/documents")
          ? [{ id: "doc1", title: "Actual decision", updatedAt: version }]
          : url === "/teams/options"
            ? [{ id: "team1", name: "Authorized team" }]
            : url.startsWith("/cases?")
              ? [
                  {
                    id: "target1",
                    name: "Authorized target",
                    updatedAt: version,
                  },
                ]
              : url.includes("/subjects")
                ? [
                    {
                      id: "subject1",
                      name: "Subject selected for allocation",
                      updatedAt: version,
                    },
                  ]
                : url.includes("/evidences")
                  ? [
                      {
                        id: "physical1",
                        name: "Physical evidence selected",
                        updatedAt: version,
                      },
                    ]
                  : url.startsWith("/incidents")
                    ? [
                        {
                          id: "incident1",
                          name: "Authorized source",
                          updatedAt: version,
                        },
                      ]
                    : [],
    },
  }));
  vi.mocked(api.post).mockResolvedValue({ data: { data: {} } });
  vi.mocked(api.patch).mockResolvedValue({ data: { data: {} } });
});
function mount(value = data(), address = "/") {
  render(
    <MemoryRouter initialEntries={[address]}>
      <LegalActionsPanel caseId="c1" data={value} refresh={async () => {}} />
    </MemoryRouter>,
  );
}
function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
async function fillDecision() {
  for (const [label, value] of Object.entries({
    "Loại quyết định": decision.type,
    "Số quyết định": decision.number,
    "Ngày quyết định": decision.date,
    "Ngày có hiệu lực": decision.effectiveDate,
    "Cơ quan ban hành": decision.issuer,
    "Người ký": decision.signatory,
    "Căn cứ pháp lý": decision.legalBasis,
  }))
    change(label, value);
  await waitFor(() =>
    expect(
      screen
        .getByLabelText("Tài liệu quyết định gốc")
        .querySelector("option[value=doc1]"),
    ).not.toBeNull(),
  );
  change("Tài liệu quyết định gốc", "doc1");
}

it.each(inventory.rows)(
  "drafts legacy action $legacyId $code with actual structured decision facts",
  async (action) => {
    mount();
    change("Thao tác nghiệp vụ", action.code);
    await fillDecision();
    if (action.code.includes("MERGE")) {
      await waitFor(() =>
        expect(
          screen
            .getByLabelText("Vụ án đích được phép truy cập")
            .querySelector("option[value=target1]"),
        ).not.toBeNull(),
      );
      change("Vụ án đích được phép truy cập", "target1");
    }
    if (action.code.includes("TRANSFER"))
      change("Cơ quan nhận chuyển pháp lý", "Actual receiving agency");
    if (action.code.includes("EXPIR"))
      change("Kết quả đánh giá hết thời hạn", "EXPIRED_VERIFIED");
    if (
      [
        "RESTORE_SUSPENDED",
        "SUPPLEMENT_AFTER_CONCLUSION",
        "REINVESTIGATE_AFTER_CONCLUSION",
        "REINVESTIGATE_AFTER_SUPPLEMENT",
      ].includes(action.code)
    ) {
      change("Ngày phục hồi thực tế", "2026-10-02");
      change("Chất lượng ngày phục hồi thực tế", "VERIFIED");
      change("Ngày nhận hồ sơ", "2026-10-03");
      change("Chất lượng ngày nhận hồ sơ", "COMPLETE");
      change("Ngày nhận yêu cầu", "2026-10-04");
      change("Chất lượng ngày nhận yêu cầu", "VERIFIED");
      change("Mức độ nghiêm trọng", "NGHIEM_TRONG");
      change("Cơ quan yêu cầu", "VKS");
    }
    fireEvent.click(
      screen.getByRole("button", { name: "Lưu dự thảo quyết định" }),
    );
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        "/cases/c1/actions",
        expect.objectContaining({
          actionCode: action.code,
          ruleVersionId: "rule1",
          expectedUpdatedAt: version,
          payload: expect.objectContaining({ decision }),
        }),
      ),
    );
  },
);

it("drafts the new action RESTORE_DISCONTINUED under its label, with the restoration facts its deadline is calculated from", async () => {
  mount();
  expect(
    screen.getByRole("option", { name: restoreDiscontinued.label }),
  ).toHaveValue(restoreDiscontinued.code);
  change("Thao tác nghiệp vụ", restoreDiscontinued.code);
  await fillDecision();
  change("Ngày phục hồi thực tế", "2026-10-02");
  change("Chất lượng ngày phục hồi thực tế", "VERIFIED");
  change("Mức độ nghiêm trọng", "NGHIEM_TRONG");
  fireEvent.click(
    screen.getByRole("button", { name: "Lưu dự thảo quyết định" }),
  );
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      "/cases/c1/actions",
      expect.objectContaining({
        actionCode: restoreDiscontinued.code,
        ruleVersionId: "rule1",
        expectedUpdatedAt: version,
        payload: expect.objectContaining({
          decision,
          deadlineFacts: expect.objectContaining({
            restoration: expect.objectContaining({
              date: "2026-10-02",
              quality: "VERIFIED",
            }),
          }),
        }),
      }),
    ),
  );
});

it.each([
  ["DRAFT", "Gửi thẩm định quyết định", "submit", undefined],
  ["SUBMITTED", "Phê duyệt quyết định", "review", true],
  ["SUBMITTED", "Từ chối quyết định", "review", false],
  ["APPROVED", "Thực hiện quyết định đã phê duyệt", "execute", undefined],
] as const)(
  "handles independent legal %s transition with exact Case/request revision",
  async (status, button, operation, approve) => {
    const request = {
      id: "r1",
      actionCode: "CONCLUDE_INITIAL",
      ruleVersionId: "rule1",
      revision: 3,
      status,
      updatedAt: version,
      authorId: "maker",
      payload: { decision },
    };
    mount(data({ requests: [request] }));
    change("Dự thảo cần xử lý", "r1");
    change("Ý kiến thẩm định quyết định", "Reviewed actual source");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: button })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: button }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        `/cases/c1/actions/r1/${operation}`,
        expect.objectContaining({
          expectedUpdatedAt: version,
          expectedAggregateUpdatedAt: version,
          expectedRevision: 3,
          ...(operation === "review" && {
            approve,
            note: "Reviewed actual source",
          }),
        }),
      ),
    );
  },
);

it("rejects self-review in the operator UI", async () => {
  mount(
    data({
      requests: [
        {
          id: "r1",
          actionCode: "CONCLUDE_INITIAL",
          ruleVersionId: "rule1",
          revision: 2,
          status: "SUBMITTED",
          updatedAt: version,
          authorId: "reviewer",
          payload: { decision },
        },
      ],
    }),
  );
  change("Dự thảo cần xử lý", "r1");
  change("Ý kiến thẩm định quyết định", "Attempt self review");
  expect(
    screen.getByRole("button", { name: "Phê duyệt quyết định" }),
  ).toBeDisabled();
  expect(api.post).not.toHaveBeenCalled();
  await act(async () => {
    await Promise.resolve();
  });
});
it("revises payload and strips all server-owned source/allocation snapshots", async () => {
  mount(
    data({
      requests: [
        {
          id: "r1",
          actionCode: "CONCLUDE_INITIAL",
          ruleVersionId: "rule1",
          revision: 2,
          status: "APPROVED",
          updatedAt: version,
          authorId: "maker",
          payload: {
            decision,
            sourceSnapshot: { protected: "server-only" },
            allocationSnapshot: {},
            utdtSourceSnapshot: {},
          },
        },
      ],
    }),
  );
  change("Dự thảo cần xử lý", "r1");
  change("Số quyết định", "Q-02");
  await waitFor(() =>
    expect(
      screen
        .getByLabelText("Tài liệu quyết định gốc")
        .querySelector("option[value=doc1]"),
    ).not.toBeNull(),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Lưu sửa dự thảo và hủy phê duyệt cũ" }),
  );
  await waitFor(() => expect(api.patch).toHaveBeenCalled());
  const body = vi.mocked(api.patch).mock.calls[0][1];
  expect(body).toHaveProperty("payload.decision.number", "Q-02");
  expect(body).not.toHaveProperty("payload.sourceSnapshot");
  expect(body).not.toHaveProperty("payload.allocationSnapshot");
  expect(body).not.toHaveProperty("payload.utdtSourceSnapshot");
});
it("links an existing authorized source with its precise version and no phantom create", async () => {
  mount();
  change("Thao tác nghiệp vụ", "LINK_SOURCE");
  await fillDecision();
  change("Loại nguồn cần liên kết", "INCIDENT");
  await waitFor(() =>
    expect(
      screen
        .getByLabelText("Nguồn hiện có được phép truy cập")
        .querySelector("option[value=incident1]"),
    ).not.toBeNull(),
  );
  change("Nguồn hiện có được phép truy cập", "incident1");
  fireEvent.click(
    screen.getByRole("button", { name: "Lưu dự thảo quyết định" }),
  );
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      "/cases/c1/actions",
      expect.objectContaining({
        payload: expect.objectContaining({
          sourceType: "INCIDENT",
          sourceId: "incident1",
          sourceUpdatedAt: version,
        }),
      }),
    ),
  );
  expect(
    vi
      .mocked(api.post)
      .mock.calls.every(([path]) => path === "/cases/c1/actions"),
  ).toBe(true);
});
it("allocates selected concrete source parts into a split draft without moving them", async () => {
  mount();
  change("Thao tác nghiệp vụ", "SPLIT_CASE");
  await fillDecision();
  change("Tên hồ sơ tách", "Split case");
  change("Tội danh hồ sơ tách", "Verified crime");
  await waitFor(() =>
    expect(
      screen
        .getByLabelText("Đội quản lý hồ sơ tách")
        .querySelector("option[value=team1]"),
    ).not.toBeNull(),
  );
  change("Đội quản lý hồ sơ tách", "team1");
  change("Căn cứ phân bổ", "Reviewed allocation basis");
  fireEvent.click(
    await screen.findByLabelText(/Subject selected for allocation/),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Lưu dự thảo quyết định" }),
  );
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      "/cases/c1/actions",
      expect.objectContaining({
        payload: expect.objectContaining({
          newCase: {
            name: "Split case",
            crime: "Verified crime",
            assignedTeamId: "team1",
            allocationBasis: "Reviewed allocation basis",
          },
          allocation: {
            subjects: [{ id: "subject1", expectedUpdatedAt: version }],
          },
        }),
      }),
    ),
  );
});

const GROUND = LyDoKhongKhoiTo.HANH_VI_KHONG_CAU_THANH_TOI_PHAM;
const groundOption = (code: string) =>
  screen.getByTestId(`discontinue-ground-option-${code}`);
function openGrounds() {
  fireEvent.click(screen.getByTestId("discontinue-ground-trigger"));
}
function chooseGround(code: string) {
  openGrounds();
  fireEvent.click(groundOption(code));
}

it("drafts the new action DISCONTINUE_SUSPENDED under its label, with the decision and no restoration facts", async () => {
  mount();
  expect(
    screen.getByRole("option", { name: discontinueSuspended.label }),
  ).toHaveValue(discontinueSuspended.code);
  change("Thao tác nghiệp vụ", discontinueSuspended.code);
  expect(screen.queryByLabelText("Ngày phục hồi thực tế")).toBeNull();
  await fillDecision();
  chooseGround(GROUND);
  fireEvent.click(
    screen.getByRole("button", { name: "Lưu dự thảo quyết định" }),
  );
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      "/cases/c1/actions",
      expect.objectContaining({
        actionCode: discontinueSuspended.code,
        ruleVersionId: "rule1",
        payload: expect.objectContaining({
          decision,
          register: { reasonCodes: [GROUND] },
        }),
      }),
    ),
  );
});

it("asks the ground of DISCONTINUE_SUSPENDED as a choice of every legal ground, the expiry among them", () => {
  mount();
  change("Thao tác nghiệp vụ", "DISCONTINUE_INITIAL");
  expect(screen.queryByTestId("discontinue-ground-trigger")).toBeNull();
  change("Thao tác nghiệp vụ", discontinueSuspended.code);
  expect(
    screen.getByRole("combobox", { name: "Căn cứ đình chỉ" }),
  ).toBeInTheDocument();
  openGrounds();
  for (const code of Object.values(LyDoKhongKhoiTo))
    expect(groundOption(code)).toBeInTheDocument();
  expect(groundOption(LyDoKhongKhoiTo.HET_THOI_HIEU)).toHaveTextContent(
    "Hết thời hiệu truy cứu TNHS",
  );
});

it("shows the ground of the draft being edited, keeps its other register cells and can clear the choice", async () => {
  mount(
    data({
      requests: [
        {
          id: "r1",
          actionCode: discontinueSuspended.code,
          ruleVersionId: "rule1",
          revision: 2,
          status: "DRAFT",
          updatedAt: version,
          authorId: "maker",
          payload: {
            decision,
            register: { assignedTeamId: "team1", reasonCodes: [GROUND] },
          },
        },
      ],
    }),
  );
  change("Dự thảo cần xử lý", "r1");
  expect(screen.getByTestId("discontinue-ground-trigger")).toHaveTextContent(
    "Hành vi không cấu thành tội phạm",
  );
  fireEvent.click(screen.getByTestId("discontinue-ground-clear"));
  await waitFor(() =>
    expect(
      screen.getByRole("button", {
        name: "Lưu sửa dự thảo và hủy phê duyệt cũ",
      }),
    ).toBeEnabled(),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Lưu sửa dự thảo và hủy phê duyệt cũ" }),
  );
  await waitFor(() => expect(api.patch).toHaveBeenCalled());
  const body = vi.mocked(api.patch).mock.calls[0][1] as {
    payload: { register: Record<string, unknown> };
  };
  expect(body.payload.register).toEqual({ assignedTeamId: "team1" });
});

it.each(["SOURCE_STATUS_MISMATCH", "SOURCE_PHASE_MISMATCH"])(
  "does not offer an action that does not apply to the case's state (%s), but keeps the one of the draft read",
  async (reason) => {
    mount(
      data({
        readiness: data().readiness.map((entry) =>
          entry.code === discontinueSuspended.code
            ? { ...entry, allowed: false, reasons: [reason] }
            : entry,
        ),
        requests: [
          {
            id: "r1",
            actionCode: discontinueSuspended.code,
            ruleVersionId: "rule1",
            revision: 1,
            status: "EXECUTED",
            updatedAt: version,
            authorId: "maker",
            payload: { decision },
          },
        ],
      }),
    );
    const option = () =>
      screen.queryByRole("option", { name: discontinueSuspended.label });
    expect(option()).toBeNull();
    expect(
      screen.getByRole("option", { name: restoreDiscontinued.label }),
    ).toBeInTheDocument();
    change("Dự thảo cần xử lý", "r1");
    expect(screen.getByLabelText("Thao tác nghiệp vụ")).toHaveValue(
      discontinueSuspended.code,
    );
    await act(async () => {
      await Promise.resolve();
    });
  },
);

function refused(status: number, code: string, details: unknown[]) {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError("refused", "ERR_BAD_REQUEST", config, null, {
    status,
    statusText: "",
    headers: {},
    config,
    data: { success: false, error: { code, message: code, details } },
  });
}
async function submitDraft(error: AxiosError) {
  vi.mocked(api.post).mockRejectedValueOnce(error);
  mount(
    data({
      requests: [
        {
          id: "r1",
          actionCode: discontinueSuspended.code,
          ruleVersionId: "rule1",
          revision: 1,
          status: "DRAFT",
          updatedAt: version,
          authorId: "maker",
          payload: { decision },
        },
      ],
    }),
  );
  change("Dự thảo cần xử lý", "r1");
  const submit = screen.getByRole("button", {
    name: "Gửi thẩm định quyết định",
  });
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);
}

it.each([
  [400, "STAY_DISCONTINUE_GROUND_IS_EXPIRY", { field: "reasonCodes" }],
  [400, "STAY_REQUIRED_FIELD_MISSING", { field: "reasonCodes" }],
  [409, "STAY_DISCONTINUE_CASE_NOT_SUSPENDED", { status: "DANG_DIEU_TRA" }],
])(
  "says a %i refusal of the registers (%s) in words, never as the code or its details",
  async (status, code, detail) => {
    await submitDraft(refused(status, code, [detail]));
    const sentence = stayRegister.errors[code];
    expect(sentence).toBeTruthy();
    expect(await screen.findByText(sentence)).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(Object.keys(detail)[0]))).toBeNull();
  },
);

it("keeps showing what the server said for a refusal that is not of the registers", async () => {
  await submitDraft(
    refused(400, "BAD_REQUEST", ["Published verified rule required"]),
  );
  expect(
    await screen.findByText("Published verified rule required"),
  ).toBeInTheDocument();
});

// AC-113, BR-42: the two new actions run only under a published rule version that names them.
const NOT_PUBLISHED =
  "Chưa dùng được: phiên bản quy tắc chứa hành động này chưa được phát hành";

/** The readiness the server answers for a case where `unpublished` wait for a rule version and `elsewhere` do not apply. */
function readinessWith(unpublished: string[], elsewhere: string[] = []) {
  return actions.map((action) => {
    const waiting = unpublished.includes(action.code);
    return {
      code: action.code,
      allowed: !waiting && !elsewhere.includes(action.code),
      ready: false,
      reasons: [
        ...(waiting ? ["ACTION_NOT_IN_PUBLISHED_RULE"] : []),
        ...(elsewhere.includes(action.code) ? ["SOURCE_STATUS_MISMATCH"] : []),
      ],
      requiredFields: [],
      ruleVersionIds: waiting ? [] : ["rule1"],
    };
  });
}
const actionButton = (action: { label: string }) =>
  screen.queryByRole("button", { name: action.label });

it.each([
  [discontinueSuspended, restoreDiscontinued],
  [restoreDiscontinued, discontinueSuspended],
])(
  "shows the action of the case's state ($code) as a locked button saying why, before anything is chosen",
  (offered, other) => {
    mount(
      data({
        readiness: readinessWith([offered.code, other.code], [other.code]),
      }),
    );
    expect(actionButton(offered)).toBeDisabled();
    expect(screen.getAllByText(NOT_PUBLISHED)).toHaveLength(1);
    expect(actionButton(other)).toBeNull();
  },
);

it("says why in the same words once the unpublished action is chosen, keeps the draft locked and shows no code", () => {
  mount(
    data({
      readiness: readinessWith(
        [discontinueSuspended.code],
        [restoreDiscontinued.code],
      ),
    }),
  );
  change("Thao tác nghiệp vụ", discontinueSuspended.code);
  // Once beside the button of the action, once in the conditions of the chosen action.
  expect(screen.getAllByText(NOT_PUBLISHED)).toHaveLength(2);
  expect(
    screen.getByRole("button", { name: "Lưu dự thảo quyết định" }),
  ).toBeDisabled();
  expect(screen.queryByText("ACTION_NOT_IN_PUBLISHED_RULE")).toBeNull();
});

it("once published, the button opens the action in the form, leaving any draft being read, and says nothing", async () => {
  mount(
    data({
      readiness: readinessWith([], [restoreDiscontinued.code]),
      requests: [
        {
          id: "r1",
          actionCode: "CONCLUDE_INITIAL",
          ruleVersionId: "rule1",
          revision: 1,
          status: "DRAFT",
          updatedAt: version,
          authorId: "reviewer",
          payload: { decision },
        },
      ],
    }),
  );
  change("Dự thảo cần xử lý", "r1");
  fireEvent.click(actionButton(discontinueSuspended)!);
  expect(screen.getByLabelText("Thao tác nghiệp vụ")).toHaveValue(
    discontinueSuspended.code,
  );
  expect(screen.getByLabelText("Dự thảo cần xử lý")).toHaveValue("");
  expect(screen.getByLabelText("Số quyết định")).toHaveValue("");
  expect(screen.queryByText(NOT_PUBLISHED)).toBeNull();
  await act(async () => {
    await Promise.resolve();
  });
});

it("offers no action button to somebody who may not operate the case", () => {
  mount(
    data({
      capabilities: { enabled: true, canEdit: true, actorId: "reader" },
      readiness: readinessWith([discontinueSuspended.code]),
    }),
  );
  expect(actionButton(discontinueSuspended)).toBeNull();
  expect(screen.queryByText(NOT_PUBLISHED)).toBeNull();
});

it("says a refusal of the server for an unpublished action in the same words, never as its code", async () => {
  await submitDraft(
    refused(400, "ACTION_NOT_IN_PUBLISHED_RULE", [
      { actionCode: discontinueSuspended.code },
    ]),
  );
  expect(await screen.findByText(NOT_PUBLISHED)).toBeInTheDocument();
  expect(
    screen.queryByText(/ACTION_NOT_IN_PUBLISHED_RULE|actionCode/),
  ).toBeNull();
});

it("uses the wire code the server declares (a renamed code would leave the screen without words)", () => {
  const server = readFileSync(
    resolve(
      dirname(fileURLToPath(import.meta.url)),
      "../../../../../../backend/src/cases/governance/legal-action.catalog.ts",
    ),
    "utf8",
  );
  const code = /ACTION_NOT_IN_PUBLISHED_RULE =\s*'([A-Z_]+)'/.exec(server)?.[1];
  expect(code).toBeTruthy();
  expect(stayCodeMessage(code!)).toBe(NOT_PUBLISHED);
});

// ── The register's own cells on the form, and the way between the register and the action (AC-24, AC-27, AC-35, AC-98) ──
/** The answers of the register's own routes, added to what the file already serves. */
function serveRegisterRoutes() {
  const before = vi.mocked(api.get).getMockImplementation()!;
  vi.mocked(api.get).mockImplementation(async (url, config) => {
    if (url.startsWith("/stay-register/choices"))
      return {
        data: {
          units: [{ id: "team1", name: "Authorized team", writable: true }],
          officers: [],
        },
      };
    return before(url, config);
  });
}
const registerGroup = () => screen.queryByTestId("register-group");

it.each([
  ["SUSPEND_INITIAL", true],
  ["DISCONTINUE_INITIAL", true],
  [discontinueSuspended.code, true],
  ["DISCONTINUE_EXPIRED", true],
  ["REVIEW_EXPIRY", false],
  ["RESTORE_SUSPENDED", false],
])(
  "the form of %s carries the register's cells: %s",
  async (code, carries) => {
    mount();
    change("Thao tác nghiệp vụ", code);
    if (carries) expect(await screen.findByTestId("register-group")).toBeInTheDocument();
    else expect(registerGroup()).toBeNull();
  },
);

it("sends the register cells chosen on the form, with the decision, and nothing blank", async () => {
  serveRegisterRoutes();
  mount();
  change("Thao tác nghiệp vụ", "SUSPEND_INITIAL");
  await fillDecision();
  fireEvent.click(await screen.findByTestId("register-team-trigger"));
  fireEvent.click(await screen.findByTestId("register-team-option-team1"));
  fireEvent.click(screen.getByRole("button", { name: "Lưu dự thảo quyết định" }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      "/cases/c1/actions",
      expect.objectContaining({
        actionCode: "SUSPEND_INITIAL",
        payload: expect.objectContaining({
          decision,
          register: { assignedTeamId: "team1" },
        }),
      }),
    ),
  );
});

// An action that moves a suspended case to the discontinuation register: a unit that is not sent is carried over from
// the suspension entry, so the case's own unit must not be filled in over it.
it.each([
  ["SUSPEND_INITIAL", true],
  [discontinueSuspended.code, false],
  ["DISCONTINUE_EXPIRED", false],
])("%s fills the case's unit in by itself: %s", async (code, fills) => {
  serveRegisterRoutes();
  const before = vi.mocked(api.get).getMockImplementation()!;
  vi.mocked(api.get).mockImplementation(async (url, config) =>
    url === "/cases/c1" ? { data: { data: { assignedTeamId: "team1" } } } : before(url, config),
  );
  mount();
  change("Thao tác nghiệp vụ", code);
  const unit = await screen.findByTestId("register-team-trigger");
  // Time for the case and the pickers to be read and the fill to happen.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  expect(unit.textContent?.includes("Authorized team")).toBe(fills);
});

it("sends no register object at all when none of its cells was filled", async () => {
  mount();
  change("Thao tác nghiệp vụ", "SUSPEND_INITIAL");
  await fillDecision();
  fireEvent.click(screen.getByRole("button", { name: "Lưu dự thảo quyết định" }));
  // The form also asks for the limitation day of the cells (AC-15), so the create call is picked by its route.
  const created = () =>
    vi.mocked(api.post).mock.calls.find(([url]) => url === "/cases/c1/actions");
  await waitFor(() => expect(created()).toBeDefined());
  const body = created()![1] as { payload: Record<string, unknown> };
  expect(body.payload).not.toHaveProperty("register");
});

it("opened from the register with an action to open: the action is chosen, the decision prefilled, and the form says why", async () => {
  mount(
    data(),
    "/?tab=legal&newAction=SUSPEND_INITIAL&decisionNumber=Q-77&decisionDate=2026-09-09&legalBasis=Basis%20from%20the%20register",
  );
  expect(await screen.findByTestId("legal-from-register")).toHaveTextContent(
    stayRegister.caseLink.openFromRegister,
  );
  expect(screen.getByLabelText("Thao tác nghiệp vụ")).toHaveValue("SUSPEND_INITIAL");
  expect(screen.getByLabelText("Số quyết định")).toHaveValue("Q-77");
  expect(screen.getByLabelText("Ngày quyết định")).toHaveValue("2026-09-09");
  expect(screen.getByLabelText("Căn cứ pháp lý")).toHaveValue(
    "Basis from the register",
  );
});

it("opened from an entry with a request to show: that draft is chosen", async () => {
  mount(
    data({
      requests: [
        {
          id: "r7",
          actionCode: discontinueSuspended.code,
          ruleVersionId: "rule1",
          revision: 1,
          status: "DRAFT",
          updatedAt: version,
          authorId: "maker",
          payload: { decision },
        },
      ],
    }),
    "/?tab=legal&action=r7",
  );
  await waitFor(() =>
    expect(screen.getByLabelText("Dự thảo cần xử lý")).toHaveValue("r7"),
  );
  expect(screen.getByTestId("legal-from-register")).toBeInTheDocument();
});

it("an address naming an action or a request this case does not have changes nothing", async () => {
  mount(data(), "/?newAction=NOT_AN_ACTION&action=nope");
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  expect(screen.queryByTestId("legal-from-register")).toBeNull();
  expect(screen.getByLabelText("Thao tác nghiệp vụ")).toHaveValue("");
});

it.each([
  ["TDC-2026-0004", "/so-tam-dinh-chi/e-4"],
  ["DC-2026-0004", "/so-dinh-chi/e-4"],
])(
  "the refusal 'the case already has an entry' (%s) carries a link to that entry",
  async (code, href) => {
    await submitDraft(
      refused(409, "STAY_RECORD_ALREADY_IN_REGISTER", [
        { entryId: "e-4", code },
      ]),
    );
    const link = await screen.findByTestId("legal-existing-entry");
    expect(link).toHaveTextContent(stayRegister.caseLink.openExisting(code));
    expect(link).toHaveAttribute("href", href);
  },
);

it("no link to an entry when the refusal is of another kind", async () => {
  await submitDraft(
    refused(409, "STAY_DISCONTINUE_CASE_NOT_SUSPENDED", [
      { status: "DANG_DIEU_TRA" },
    ]),
  );
  await screen.findByText(
    stayRegister.errors.STAY_DISCONTINUE_CASE_NOT_SUSPENDED,
  );
  expect(screen.queryByTestId("legal-existing-entry")).toBeNull();
});

// QR-05: the person is told what to type and where, not the server's English sentence.
it("names the inputs of the new deadline that are missing and the block they are typed in", async () => {
  await submitDraft(
    refused(400, "DEADLINE_INPUTS_NOT_READY", [
      { input: "restoration", source: "PAYLOAD" },
      { input: "gravity", source: "PAYLOAD" },
    ]),
  );
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent(
    caseDeadline.missingOnForm([
      "Ngày phục hồi thực tế (kèm chất lượng ngày, không sau hôm nay)",
      "Mức độ nghiêm trọng",
    ]),
  );
  expect(alert).toHaveTextContent("Căn cứ thời hạn thực tế");
  expect(alert).not.toHaveTextContent("DEADLINE_INPUTS_NOT_READY");
});

it("says a fact of the case record is missing when the form has no cell for it", async () => {
  await submitDraft(
    refused(400, "DEADLINE_INPUTS_NOT_READY", [
      { input: "gravity", source: "CASE" },
    ]),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    caseDeadline.missingOnCase(["Mức độ nghiêm trọng"]),
  );
});

it("says the published rule has no period for the chosen gravity", async () => {
  await submitDraft(
    refused(400, "DEADLINE_DURATION_NOT_CONFIGURED", [
      { gravity: "NGHIEM_TRONG" },
    ]),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    caseDeadline.durationNotConfigured("Nghiêm trọng"),
  );
});
