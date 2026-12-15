import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "@/lib/api";
import { IncidentStatus } from "@/shared/enums/generated";
import { INCIDENT_VALID_TRANSITIONS } from "@/shared/enums/incident-transitions.generated";
import { INCIDENT_STATUS_LABEL } from "@/shared/enums/status-labels";
import { CatalogSelect } from "@/components/CatalogSelect";
import { incidentStatus } from "@/locales/incidentStatus.vi";
import { stayRegister } from "@/locales/stayRegister.vi";
import { SuspendIncidentDialog } from "@/features/stay-register/components/SuspendIncidentDialog";
import { RestoreBlockedNotice } from "@/features/stay-register/components/RestoreBlockedNotice";
import type { StayRestoreBlock } from "@/features/stay-register/types";
import { readRestoreBlock } from "@/features/stay-register/useRecordRestoreBlock";
import {
  BTN_PRIMARY,
  BTN_OUTLINE_SLATE,
  A11Y_FOCUS_RING,
} from "@/constants/styles";
import { useModalLifecycle } from "./useModalLifecycle";
import {
  StatusTransitionContext,
  type StatusTransitionArgs,
  type StatusTransitionModalApi,
} from "./StatusTransitionModalContext";

/**
 * v0.67 PR1 T4 — StatusTransitionModalProvider (Issue I1+I2+I4 applied).
 *
 * Cán bộ ĐTV chuyển trạng thái Vụ việc theo state machine VALID_TRANSITIONS.
 * Modal hiển thị dropdown chỉ các trạng thái hợp lệ + conditional lyDoKhongKhoiTo
 * khi chọn KHONG_KHOI_TO (Điều 157 BLTTHS).
 *
 * The target "Tạm đình chỉ" is not written from here: choosing it hands the incident to the suspension dialog S-10
 * (L1), which requires the basis and opens the register entry, whatever the register's switch (BR-26).
 */

const INPUT_BASE =
  "block w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 disabled:bg-slate-100";
const LABEL_BASE = "block text-sm font-medium text-slate-700 mb-1";
const T = incidentStatus.transition;
/** The statuses that end a suspension because the limitation has run out (L6.3). */
const EXPIRY_STATUSES: readonly string[] = [IncidentStatus.TDC_HET_THOI_HIEU, IncidentStatus.TDC_HTH_KHONG_KT];

/** What the status route answers with: the incident as it is after the change. */
interface RestoredIncident {
  id: string;
  code: string;
  status: string;
}

function getValidTransitions(currentStatus: string): string[] {
  const commandOnly = new Set(["DA_CHUYEN_VU_AN", "DA_NHAP_VU_KHAC"]);
  return (
    (INCIDENT_VALID_TRANSITIONS as Record<string, readonly string[]>)[
      currentStatus
    ] ?? []
  ).filter((status) => !commandOnly.has(status));
}

export function StatusTransitionModalProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [targetStatus, setTargetStatus] = useState<string>("");
  const [note, setNote] = useState<string>("");
  const [lyDoKhongKhoiTo, setLyDoKhongKhoiTo] = useState<string>("");
  const [decisionNumber, setDecisionNumber] = useState("");
  const [decisionDate, setDecisionDate] = useState("");
  const [canCu, setCanCu] = useState("");
  const [transferUnit, setTransferUnit] = useState("");
  // The incident handed to the suspension dialog (S-10) when the target is Tạm đình chỉ, and whether it came from the
  // choice of a target (then "Huỷ" goes back to it) or straight from a "Tạm đình chỉ" button.
  const [suspending, setSuspending] = useState<{
    args: StatusTransitionArgs;
    fromChoice: boolean;
  } | null>(null);

  const missingId = useId();
  /** The incident a restoration has just put back: said until dismissed or another dialog is opened (L5.5). */
  const [restored, setRestored] = useState<RestoredIncident | null>(null);

  const lifecycle = useModalLifecycle<
    StatusTransitionArgs,
    { success: boolean; data?: RestoredIncident },
    {
      status: string;
      note?: string;
      lyDoKhongKhoiTo?: string;
      expectedUpdatedAt?: string;
      decisionNumber?: string;
      decisionDate?: string;
      canCu?: string;
      donViMoi?: string;
    }
  >({
    submitFn: async (args, payload) => {
      const transferring = payload.status === "DA_CHUYEN_DON_VI";
      const response = await api.patch(
        `/incidents/${args.recordId}/${transferring ? "transfer" : "status"}`,
        transferring
          ? {
              donViMoi: payload.donViMoi,
              expectedUpdatedAt: payload.expectedUpdatedAt,
            }
          : payload,
      );
      const result = (response.data as { success: boolean; data?: RestoredIncident }) ?? { success: true };
      // The older way of restoring (BR-31) ends the register entry too; the server answers with the incident as it is now.
      if (payload.status === IncidentStatus.PHUC_HOI_NGUON_TIN && result.data) setRestored(result.data);
      return result;
    },
    onSuccess: (_, args) => {
      args.onSuccess?.();
    },
  });

  const reset = useCallback(() => {
    setTargetStatus("");
    setNote("");
    setLyDoKhongKhoiTo("");
    setDecisionNumber("");
    setDecisionDate("");
    setCanCu("");
    setTransferUnit("");
    setRestored(null);
  }, []);

  const open = useCallback(
    (args: StatusTransitionArgs) => {
      reset();
      if (args.target === "TAM_DINH_CHI") {
        setSuspending({ args, fromChoice: false });
        return;
      }
      lifecycle.open(args);
    },
    [lifecycle, reset],
  );

  const close = useCallback(() => {
    reset();
    lifecycle.close();
  }, [lifecycle, reset]);

  const apiObj = useMemo<StatusTransitionModalApi>(() => ({ open }), [open]);

  /** Asked before what was typed is dropped, with the words of the suspension dialog. */
  const mayDiscard = () => {
    const typed = [note, lyDoKhongKhoiTo, decisionNumber, decisionDate, canCu, transferUnit].some(Boolean);
    return !typed || window.confirm(stayRegister.suspendIncident.discardConfirm);
  };
  const leave = () => {
    if (mayDiscard()) close();
  };

  const requiresLyDo = targetStatus === "KHONG_KHOI_TO";
  // The two expiry statuses are recorded in the register with the decision: the server refuses them without it.
  const recordsExpiry = EXPIRY_STATUSES.includes(targetStatus);
  const requiresDecision =
    recordsExpiry ||
    ["DA_PHAN_CONG", "KHONG_KHOI_TO", "PHUC_HOI_NGUON_TIN"].includes(targetStatus);
  // The required cells left empty, in the order the dialog shows them: what locks "Xác nhận" is also what it says.
  const missing = [
    requiresDecision && !decisionNumber.trim() && T.fields.decisionNumber,
    requiresDecision && !decisionDate && T.fields.decisionDate,
    !targetStatus && T.fields.target,
    targetStatus === "DA_CHUYEN_DON_VI" && !transferUnit.trim() && T.fields.transferUnit,
    requiresLyDo && !lyDoKhongKhoiTo && T.fields.reasonNotProsecuted,
  ].filter((name): name is string => typeof name === "string");
  const canSubmit = missing.length === 0;

  const handleSubmit = async () => {
    if (!lifecycle.args || !canSubmit) return;
    await lifecycle.submit({
      status: targetStatus,
      ...(targetStatus === "DA_CHUYEN_DON_VI" && {
        donViMoi: transferUnit.trim(),
      }),
      note: note || undefined,
      lyDoKhongKhoiTo: requiresLyDo ? lyDoKhongKhoiTo : undefined,
      expectedUpdatedAt: lifecycle.args.currentUpdatedAt,
      ...(requiresDecision && {
        decisionNumber: decisionNumber.trim(),
        decisionDate,
      }),
      ...(canCu.trim() && { canCu: canCu.trim() }),
    });
  };

  // A restoration that would be refused on the dates of the register entry is not offered, and the reason is said
  // before any cell is typed (BR-32). Where it cannot be read, the server judges what is sent.
  const suspendedId =
    lifecycle.isOpen && lifecycle.args?.currentStatus === IncidentStatus.TAM_DINH_CHI ? lifecycle.args.recordId : null;
  const [restoreRead, setRestoreRead] = useState<{ id: string; block: StayRestoreBlock | null } | null>(null);
  useEffect(() => {
    if (!suspendedId) return;
    let current = true;
    readRestoreBlock("incidents", suspendedId)
      .catch(() => null)
      .then((block) => {
        if (current) setRestoreRead({ id: suspendedId, block });
      });
    return () => {
      current = false;
      setRestoreRead(null);
    };
  }, [suspendedId]);
  const restoreBlock = restoreRead && restoreRead.id === suspendedId ? restoreRead.block : null;

  const validOptions = (
    lifecycle.args ? getValidTransitions(lifecycle.args.currentStatus) : []
  ).filter((status) => !(restoreBlock && status === IncidentStatus.PHUC_HOI_NGUON_TIN));

  return (
    <StatusTransitionContext.Provider value={apiObj}>
      {children}
      {lifecycle.isOpen && lifecycle.args && (
        <div
          data-testid="status-transition-modal"
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4"
        >
          {/* Bounded by the viewport: only the body scrolls, the title and the actions stay reachable. */}
          <div
            data-testid="status-transition-panel"
            className="flex max-h-[90vh] w-full max-w-md flex-col rounded-lg bg-white shadow-xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Chuyển trạng thái Vụ việc
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Trạng thái hiện tại:{" "}
                  <strong>
                    {INCIDENT_STATUS_LABEL[
                      lifecycle.args
                        .currentStatus as keyof typeof INCIDENT_STATUS_LABEL
                    ] ?? lifecycle.args.currentStatus}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={leave}
                disabled={lifecycle.isLoading}
                className={`p-1 rounded hover:bg-slate-100 ${A11Y_FOCUS_RING}`}
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              data-testid="status-transition-body"
              className="min-h-0 space-y-3 overflow-y-auto px-6 py-4"
            >
              {targetStatus === "DA_CHUYEN_DON_VI" && (
                <label className={LABEL_BASE}>
                  {T.fields.transferUnit} *
                  <input
                    className={INPUT_BASE}
                    data-testid="transition-transfer-unit"
                    value={transferUnit}
                    onChange={(e) => setTransferUnit(e.target.value)}
                    disabled={lifecycle.isLoading}
                  />
                </label>
              )}
              {requiresDecision && (
                <>
                  <label className={LABEL_BASE}>
                    {T.fields.decisionNumber} *
                    <input
                      data-testid="transition-decision-number"
                      className={INPUT_BASE}
                      value={decisionNumber}
                      onChange={(e) => setDecisionNumber(e.target.value)}
                      maxLength={100}
                      disabled={lifecycle.isLoading}
                    />
                  </label>
                  <label className={LABEL_BASE}>
                    {T.fields.decisionDate} *
                    <input
                      data-testid="transition-decision-date"
                      type="date"
                      className={INPUT_BASE}
                      value={decisionDate}
                      onChange={(e) => setDecisionDate(e.target.value)}
                      disabled={lifecycle.isLoading}
                    />
                  </label>
                  <label className={LABEL_BASE}>
                    {recordsExpiry ? T.expiry.basis : "Căn cứ / nội dung quyết định"}
                    <textarea
                      data-testid="transition-basis"
                      className={INPUT_BASE}
                      value={canCu}
                      onChange={(e) => setCanCu(e.target.value)}
                      maxLength={2000}
                      disabled={lifecycle.isLoading}
                    />
                  </label>
                </>
              )}
              <div>
                <label
                  className={LABEL_BASE}
                  htmlFor="transition-status-select"
                >
                  {T.fields.target} <span className="text-red-500">*</span>
                </label>
                <select
                  id="transition-status-select"
                  data-testid="status-transition-select"
                  value={targetStatus}
                  onChange={(e) => {
                    if (e.target.value === "TAM_DINH_CHI" && lifecycle.args) {
                      // Declined: the dialog and the target chosen before stay.
                      if (!mayDiscard()) return;
                      setSuspending({ args: lifecycle.args, fromChoice: true });
                      close();
                      return;
                    }
                    setTargetStatus(e.target.value);
                    setTransferUnit("");
                    setDecisionNumber("");
                    setDecisionDate("");
                    setCanCu("");
                    setLyDoKhongKhoiTo("");
                  }}
                  className={INPUT_BASE}
                  disabled={lifecycle.isLoading}
                >
                  <option value="">— Chọn trạng thái —</option>
                  {validOptions.map((s) => (
                    <option key={s} value={s}>
                      {INCIDENT_STATUS_LABEL[
                        s as keyof typeof INCIDENT_STATUS_LABEL
                      ] ?? s}
                    </option>
                  ))}
                </select>
                {restoreBlock && (
                  <div className="mt-2">
                    <RestoreBlockedNotice block={restoreBlock} />
                  </div>
                )}
                {validOptions.length === 0 && (
                  <p className="mt-1 text-xs text-amber-600">
                    Trạng thái hiện tại không có phép chuyển tiếp.
                  </p>
                )}
                {recordsExpiry && (
                  <p
                    data-testid="transition-expiry-notice"
                    className="mt-2 rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-900"
                  >
                    {T.expiry.notice}
                  </p>
                )}
                {targetStatus === "PHUC_HOI_NGUON_TIN" && (
                  <p
                    data-testid="transition-restore-notice"
                    className="mt-2 rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-900"
                  >
                    {T.restores}
                  </p>
                )}
              </div>

              {requiresLyDo && (
                <div data-testid="field-ly-do-khong-khoi-to">
                  <label className={LABEL_BASE} htmlFor="ly-do-select">
                    {T.fields.reasonNotProsecuted}{" "}
                    <span className="text-red-500">*</span>
                    <span className="text-xs text-slate-500">
                      {" "}
                      (Điều 157 BLTTHS)
                    </span>
                  </label>
                  {/* PR-1 catalog: 1 component dùng chung, hiển thị nhãn pháp lý (không phải code thô). */}
                  <CatalogSelect
                    catalogKey="LY_DO_KHONG_KHOI_TO"
                    id="ly-do-select"
                    multi={false}
                    value={lyDoKhongKhoiTo}
                    onChange={(v) => setLyDoKhongKhoiTo(v as string)}
                    className={INPUT_BASE}
                    disabled={lifecycle.isLoading}
                    placeholder="— Chọn lý do —"
                    data-testid="ly-do-khong-khoi-to-select"
                  />
                </div>
              )}

              <div>
                <label className={LABEL_BASE} htmlFor="transition-note">
                  Ghi chú
                </label>
                <textarea
                  id="transition-note"
                  data-testid="transition-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={3}
                  className={INPUT_BASE}
                  disabled={lifecycle.isLoading}
                  placeholder="Ghi chú thêm (tuỳ chọn)"
                />
              </div>
            </div>

            <div className="border-t border-slate-200 px-6 py-4">
              {/* With the actions, not at the end of the body: a refusal out of view looks like nothing happened. */}
              {lifecycle.error && (
                <div
                  role="alert"
                  className="mb-3 flex max-h-24 items-start gap-2 overflow-y-auto rounded bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>{lifecycle.error}</span>
                </div>
              )}
              {missing.length > 0 && validOptions.length > 0 && (
                <p id={missingId} data-testid="transition-missing" className="mb-3 text-sm text-amber-700">
                  {T.missing(missing)}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  data-testid="btn-cancel-transition"
                  className={`${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING}`}
                  onClick={leave}
                  disabled={lifecycle.isLoading}
                >
                  Hủy
                </button>
                <button
                  type="button"
                  data-testid="btn-confirm-transition"
                  className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING} disabled:cursor-not-allowed disabled:opacity-50`}
                  onClick={handleSubmit}
                  disabled={!canSubmit || lifecycle.isLoading}
                  aria-describedby={missing.length > 0 && validOptions.length > 0 ? missingId : undefined}
                >
                  {lifecycle.isLoading ? "Đang xử lý..." : "Xác nhận"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {restored && (
        <div
          role="status"
          data-testid="transition-restored"
          className="fixed bottom-4 right-4 z-[9999] flex max-w-md items-start gap-2 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800 shadow-lg"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <div className="space-y-1">
            <p className="font-medium">
              {stayRegister.restore.done(
                restored.code,
                INCIDENT_STATUS_LABEL[restored.status as keyof typeof INCIDENT_STATUS_LABEL] ?? restored.status,
              )}
            </p>
            <Link to={`/vu-viec/${encodeURIComponent(restored.id)}`} className="font-medium text-blue-700 hover:underline">
              {stayRegister.restore.openRecord(restored.code)}
            </Link>
          </div>
          <button
            type="button"
            data-testid="btn-dismiss-restored"
            onClick={() => setRestored(null)}
            className={`p-1 rounded hover:bg-white/40 ${A11Y_FOCUS_RING}`}
            aria-label={stayRegister.restore.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {suspending && (
        <SuspendIncidentDialog
          incidentId={suspending.args.recordId}
          expectedUpdatedAt={suspending.args.currentUpdatedAt}
          onSuspended={() => suspending.args.onSuccess?.()}
          // Changed by another person and read again in the dialog: the row behind is read again too, and "Huỷ" goes
          // back to the targets of the incident as it is now.
          onReload={(newer) => {
            const args = { ...suspending.args, currentStatus: newer.status, currentUpdatedAt: newer.updatedAt };
            setSuspending({ ...suspending, args });
            args.onSuccess?.();
          }}
          onClose={() => setSuspending(null)}
          // From the choice of a target, "Huỷ" goes back to it; the close button and Escape close.
          onCancel={
            suspending.fromChoice
              ? () => {
                  setSuspending(null);
                  open(suspending.args);
                }
              : undefined
          }
        />
      )}
    </StatusTransitionContext.Provider>
  );
}
