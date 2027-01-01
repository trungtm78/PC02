import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { extractApiError } from '@/lib/api-errors';
import { Modal } from '@/components/shared/Modal';
import { formatHoSoCode } from '@/components/shared/ListPageShell/hoSoCode';
import { BTN_DANGER, BTN_SECONDARY, FIELD_ERROR_TEXT, LABEL_BASE, TEXTAREA_BASE } from '@/constants/styles';
import { petitionForm } from '@/locales/petitionForm.vi';

const L = petitionForm.undo;

interface UndoPreview {
  kind: 'INCIDENT' | 'CASE';
  code: string | null;
  name: string;
  alreadyDeleted: boolean;
  files: number;
  allowed: boolean;
  reasons: string[];
}

export interface UndoConversionDialogProps {
  petitionId: string;
  onClose: () => void;
  onUndone: () => void;
}

/** Takes back the conversion of a petition (BH-63): says first what is deleted and what returns, or why it cannot be. */
export function UndoConversionDialog({ petitionId, onClose, onUndone }: UndoConversionDialogProps) {
  const [preview, setPreview] = useState<UndoPreview | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api
      .get<{ data: UndoPreview }>(`/petitions/${petitionId}/undo-conversion`)
      .then((answer) => current && setPreview(answer.data.data))
      .catch((problem: unknown) => current && setFailed(extractApiError(problem, L.failed).message));
    return () => {
      current = false;
    };
  }, [petitionId, round]);

  const empty = reason.trim() === '';
  const close = () => {
    if (!busy) onClose();
  };
  const confirm = async () => {
    setTried(true);
    if (empty) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/petitions/${petitionId}/undo-conversion`, { reason: reason.trim() });
      onUndone();
    } catch (problem: unknown) {
      setError(extractApiError(problem, L.error).message);
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={close}
      title={L.action}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={BTN_SECONDARY} disabled={busy} onClick={close}>
            {L.cancel}
          </button>
          {preview?.allowed && (
            <button type="button" data-testid="undo-conversion-confirm" className={BTN_DANGER} disabled={busy} onClick={() => void confirm()}>
              {busy ? L.busy : L.confirm}
            </button>
          )}
        </div>
      }
    >
      <div data-testid="undo-conversion" className="space-y-3 text-sm text-slate-700">
        {!preview && !failed && <p>{L.loading}</p>}
        {failed && (
          <div role="alert" className="space-y-2">
            <p className={FIELD_ERROR_TEXT}>{failed}</p>
            <button
              type="button"
              className={BTN_SECONDARY}
              onClick={() => {
                setFailed(null);
                setRound((n) => n + 1);
              }}
            >
              {L.retry}
            </button>
          </div>
        )}
        {preview && (
          <p className="font-medium text-slate-800">
            {L.target(L.kind[preview.kind], [formatHoSoCode(preview.code ?? ''), preview.name].filter(Boolean).join(', '))}
          </p>
        )}
        {preview && !preview.allowed && (
          <div role="alert" data-testid="undo-conversion-blocked">
            <p className="font-medium">{L.blocked}</p>
            <ul className="list-disc pl-5">
              {preview.reasons.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </div>
        )}
        {preview?.allowed && (
          <>
            <p>{preview.alreadyDeleted ? L.alreadyDeleted(L.kind[preview.kind]) : L.willDelete(L.kind[preview.kind])}</p>
            <p>{L.petitionBack(preview.files)}</p>
            <label className="block">
              <span className={LABEL_BASE}>
                {L.reason} <span className="text-red-500">*</span>
              </span>
              <textarea
                data-testid="undo-conversion-reason"
                rows={3}
                maxLength={500}
                className={TEXTAREA_BASE}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            {tried && empty && <p className={FIELD_ERROR_TEXT}>{L.reasonRequired}</p>}
            {error && (
              <p role="alert" className={FIELD_ERROR_TEXT}>
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
