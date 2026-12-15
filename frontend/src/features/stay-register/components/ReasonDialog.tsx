/**
 * The dialog of the operations that end or take back a state of an entry and ask a reason, or only a confirmation:
 * archive, unarchive, undo a restoration, undo a recorded expiry, un-merge, close by reconciliation. It says what will
 * happen BEFORE it asks, keeps the typed reason when the server refuses, and sends the stamp the screen read the entry
 * with. The server judges every rule again; the words of its refusal are the screen's (`explainStayError`).
 */
import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Modal } from '@/components/shared/Modal';
import { BTN_DANGER, BTN_PRIMARY, BTN_SECONDARY, LABEL_BASE, LABEL_REQUIRED_MARKER, TEXTAREA_BASE } from '@/constants/styles';
import { useLeaveGuard } from '@/lib/useLeaveGuard';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterLifecycle as T } from '@/locales/stayRegisterLifecycle.vi';
import { StayRegisterKind } from '@/shared/enums/generated';
import { cellLabel } from '../cellLabel';
import { explainStayError, type StayExplainedError } from '../errors';
import { stayLifecycleApi } from '../lifecycle.api';
import { useRevealRefusal } from '../useRevealRefusal';

export type ReasonAction = 'archive' | 'unarchive' | 'undoRestore' | 'undoExpiry' | 'unmerge' | 'reconcile';

/** What each operation needs: whether it asks a reason (the corrections do, BR-35) and the call it makes. */
const OPERATIONS: Record<
  ReasonAction,
  { reason: boolean; danger: boolean; run: (id: string, stamp: string, reason: string) => Promise<unknown> }
> = {
  archive: { reason: false, danger: false, run: (id, stamp) => stayLifecycleApi.archive(id, stamp) },
  unarchive: { reason: false, danger: false, run: (id, stamp) => stayLifecycleApi.unarchive(id, stamp) },
  undoRestore: {
    reason: true,
    danger: false,
    run: (id, expectedUpdatedAt, reason) => stayLifecycleApi.undoRestore(id, { expectedUpdatedAt, reason }),
  },
  undoExpiry: {
    reason: true,
    danger: false,
    run: (id, expectedUpdatedAt, reason) => stayLifecycleApi.undoExpiry(id, { expectedUpdatedAt, reason }),
  },
  unmerge: {
    reason: true,
    danger: false,
    run: (id, expectedUpdatedAt, reason) => stayLifecycleApi.unmerge(id, { expectedUpdatedAt, reason }),
  },
  reconcile: {
    reason: true,
    danger: true,
    run: (id, expectedUpdatedAt, reason) => stayLifecycleApi.reconcile(id, { expectedUpdatedAt, reason }),
  },
};

/** The entry the dialog acts on, as the screen read it: its stamp is what the command is sent with. */
export interface ReasonDialogEntry {
  id: string;
  code: string;
  updatedAt: string;
  /** Which register it is of: the words of the decision cells differ. */
  register?: StayRegisterKind;
}

/**
 * The sentence of a refusal; a refused un-merge also names the cells of the target that changed since the merge, as the
 * server lists them (AC-121).
 */
function refusalText(explained: StayExplainedError, register: StayRegisterKind): string {
  if (explained.code !== 'STAY_UNMERGE_TARGET_CHANGED') return explained.message;
  const cells = explained.details.flatMap((detail) => {
    const field = typeof detail.field === 'string' ? detail.field : typeof detail.status === 'string' ? 'status' : null;
    const label = field === null ? null : cellLabel(field, register);
    return label === null ? [] : [label];
  });
  const named = [...new Set(cells)].join(', ');
  return named === '' ? explained.message : `${explained.message} ${T.dialog.changedCells(named)}`;
}

interface Props {
  action: ReasonAction;
  entry: ReasonDialogEntry;
  onClose: () => void;
  /** The operation was done: the screen behind says so and reads again. */
  onDone: (notice: string) => void;
  /** The entry changed meanwhile: the screen behind reads it again. */
  onReload: () => void;
}

export function ReasonDialog({ action, entry, onClose, onDone, onReload }: Props) {
  const operation = OPERATIONS[action];
  const words = T[action];
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; conflict: boolean } | null>(null);
  const missing = operation.reason && reason.trim() === '';
  const { container: cellsRef, reveal } = useRevealRefusal();
  useLeaveGuard(reason.trim() !== '', L.suspendIncident.discardConfirm);

  const go = async () => {
    setTouched(true);
    if (missing) {
      reveal();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await operation.run(entry.id, entry.updatedAt, reason.trim());
      onDone(words.done(entry.code));
    } catch (err) {
      const explained = explainStayError(err);
      // The typed reason stays: the person fixes what the server says and sends it again.
      setError({
        text: refusalText(explained, entry.register ?? StayRegisterKind.SUSPENSION),
        conflict: explained.conflict,
      });
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={words.title}
      maxWidth="max-w-lg"
      notice={
        error && (
          <div role="alert" className="flex items-center gap-2 text-sm text-red-700">
            <p className="flex-1">{error.text}</p>
            {error.conflict && (
              <button type="button" className={BTN_SECONDARY} onClick={onReload}>
                {T.dialog.reload}
              </button>
            )}
          </div>
        )
      }
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={BTN_SECONDARY} onClick={onClose} disabled={busy}>
            {T.dialog.cancel}
          </button>
          <button
            type="button"
            data-testid="stay-lifecycle-confirm"
            className={operation.danger ? BTN_DANGER : BTN_PRIMARY}
            disabled={busy}
            onClick={() => void go()}
          >
            {busy ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {T.dialog.working}
              </span>
            ) : (
              words.confirm
            )}
          </button>
        </div>
      }
    >
      <div ref={cellsRef} className="space-y-3 text-sm" data-testid={`stay-lifecycle-${action}`}>
        <p className="font-medium text-slate-800">{T.dialog.codeLine(entry.code)}</p>
        <p className="text-slate-600">{words.explain}</p>
        {operation.reason && (
          <div>
            <label htmlFor="stay-lifecycle-reason" className={LABEL_BASE}>
              {T.dialog.reasonLabel} <span className={LABEL_REQUIRED_MARKER}>*</span>
            </label>
            <textarea
              id="stay-lifecycle-reason"
              data-testid="stay-lifecycle-reason"
              className={TEXTAREA_BASE}
              rows={3}
              maxLength={2000}
              placeholder={T.dialog.reasonPlaceholder}
              value={reason}
              disabled={busy}
              aria-invalid={touched && missing}
              onChange={(event) => setReason(event.target.value)}
            />
            {touched && missing && (
              <p role="alert" className="mt-1 text-xs text-red-600">
                {T.dialog.reasonRequired}
              </p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
