/**
 * "Sửa tay", "Không áp dụng thời hiệu" and "Tính lại theo quy tắc" (BR-09, AC-47, AC-48): the three commands on the
 * limitation of an entry. A reason is required for the first two (and the day for "Sửa tay"), said next to the cell
 * before anything is sent; the server judges again. The entry is read again only when the dialog is closed after a
 * save: reading it under the dialog would start the form over and take the dialog's answer away with it.
 */
import { useCallback, useRef, useState } from 'react';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD_ERROR_TEXT, INPUT_BASE, LABEL_BASE, LABEL_REQUIRED_MARKER, TEXTAREA_BASE } from '@/constants/styles';
import { Modal } from '@/components/shared/Modal';
import { toDateInput } from '@/lib/dates';
import { useLeaveGuard } from '@/lib/useLeaveGuard';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterApi } from '../api';
import { explainStayError } from '../errors';
import type { StayEntryDetail, StayLimitationCommand } from '../types';
import { useRevealRefusal } from '../useRevealRefusal';
import { LimitationPreview } from './LimitationPreview';

const T = L.limitation.adjust;

export type LimitationAdjustKind = StayLimitationCommand['kind'];

export interface LimitationAdjustDialogProps {
  command: LimitationAdjustKind;
  entry: Pick<StayEntryDetail, 'id' | 'updatedAt' | 'limitationEndsOn' | 'severity' | 'occurredOn' | 'receivedOn'>;
  onClose: () => void;
  /** The entry changed meanwhile: the screen behind reads it again. */
  onReload: () => void;
  /** The command was saved and the dialog is closed: read the entry again. */
  onDone: () => void;
}

type Cell = 'endsOn' | 'reason';
type Errors = Partial<Record<Cell, string>>;

export function LimitationAdjustDialog({ command, entry, onClose, onReload, onDone }: LimitationAdjustDialogProps) {
  const [endsOn, setEndsOn] = useState(toDateInput(entry.limitationEndsOn));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<{ text: string; conflict: boolean } | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  // A ref, not the `busy` state: two clicks of one frame both see the old state.
  const running = useRef(false);

  const needsReason = command !== 'RECOMPUTE';
  const needsDay = command === 'MANUAL';
  const { container: cellsRef, reveal } = useRevealRefusal();
  const typed = reason !== '' || (needsDay && endsOn !== toDateInput(entry.limitationEndsOn));
  useLeaveGuard(!saved && typed, L.suspendIncident.discardConfirm);

  const confirm = async () => {
    if (running.current) return;
    const missing: Errors = {};
    if (needsDay && !endsOn) missing.endsOn = T.required;
    if (needsReason && !reason.trim()) missing.reason = T.required;
    setErrors(missing);
    setFailure(null);
    if (Object.keys(missing).length > 0) {
      reveal();
      return;
    }
    running.current = true;
    setBusy(true);
    const stamp = entry.updatedAt;
    try {
      await stayRegisterApi.adjustLimitation(
        entry.id,
        command === 'MANUAL'
          ? { kind: 'MANUAL', endsOn, reason: reason.trim(), expectedUpdatedAt: stamp }
          : command === 'NOT_APPLICABLE'
            ? { kind: 'NOT_APPLICABLE', reason: reason.trim(), expectedUpdatedAt: stamp }
            : { kind: 'RECOMPUTE', expectedUpdatedAt: stamp },
      );
      setSaved(true);
    } catch (err) {
      const explained = explainStayError(err);
      const onCells: Errors = {};
      for (const detail of explained.details) {
        if (detail.field === 'endsOn' || detail.field === 'reason') onCells[detail.field] = T.required;
      }
      if (Object.keys(onCells).length > 0) {
        setErrors(onCells);
        reveal();
      } else setFailure({ text: explained.message, conflict: explained.conflict });
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  // Stable between renders: the modal re-arms its focus handling whenever this changes, which would pull the focus
  // back to the first cell while the person types.
  const close = useCallback(() => (saved ? onDone() : onClose()), [saved, onDone, onClose]);

  return (
    <Modal
      open
      onClose={close}
      title={T.titles[command]}
      maxWidth="max-w-lg"
      notice={
        !saved &&
        failure && (
          <div data-testid="limitation-adjust-error" role="alert" className="flex items-center gap-3 text-sm text-red-700">
            <p className="flex-1">{failure.text}</p>
            {failure.conflict && (
              <button type="button" className={BTN_SECONDARY} onClick={onReload}>
                {T.reload}
              </button>
            )}
          </div>
        )
      }
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          {saved ? (
            <button type="button" data-testid="limitation-adjust-close" className={BTN_PRIMARY} onClick={close}>
              {T.close}
            </button>
          ) : (
            <>
              <button type="button" className={BTN_SECONDARY} disabled={busy} onClick={onClose}>
                {T.cancel}
              </button>
              <button type="button" data-testid="limitation-adjust-confirm" className={BTN_PRIMARY} disabled={busy} onClick={() => void confirm()}>
                {busy ? T.saving : T.confirm[command]}
              </button>
            </>
          )}
        </div>
      }
    >
      {saved ? (
        <p data-testid="limitation-adjust-done" role="status" className="text-sm text-green-800">
          {T.done[command]}
        </p>
      ) : (
        <div ref={cellsRef} className="space-y-4 text-sm">
          {command === 'NOT_APPLICABLE' && <p className="text-slate-700">{T.notApplicableWarning}</p>}
          {command === 'RECOMPUTE' && (
            <>
              <p className="text-slate-700">{T.recomputeWarning}</p>
              <p className="text-slate-600">{T.recomputeResult}</p>
              <LimitationPreview
                severity={entry.severity ?? ''}
                occurredOn={toDateInput(entry.occurredOn)}
                receivedOn={toDateInput(entry.receivedOn)}
              />
            </>
          )}
          {needsDay && (
            <div data-testid="limitation-adjust-field-endsOn">
              <label className="block">
                <span className={LABEL_BASE}>
                  {T.fields.endsOn}
                  <span className={LABEL_REQUIRED_MARKER}> *</span>
                </span>
                <input
                  type="date"
                  data-testid="limitation-adjust-ends-on"
                  className={`${INPUT_BASE} max-w-[12rem]`}
                  value={endsOn}
                  aria-invalid={errors.endsOn ? true : undefined}
                  onChange={(e) => setEndsOn(e.target.value)}
                />
              </label>
              {errors.endsOn && <p className={FIELD_ERROR_TEXT}>{errors.endsOn}</p>}
            </div>
          )}
          {needsReason && (
            <div data-testid="limitation-adjust-field-reason">
              <label className="block">
                <span className={LABEL_BASE}>
                  {T.fields.reason}
                  <span className={LABEL_REQUIRED_MARKER}> *</span>
                </span>
                <textarea
                  rows={3}
                  data-testid="limitation-adjust-reason"
                  className={TEXTAREA_BASE}
                  value={reason}
                  maxLength={2000}
                  aria-invalid={errors.reason ? true : undefined}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              {errors.reason && <p className={FIELD_ERROR_TEXT}>{errors.reason}</p>}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
