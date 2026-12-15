/** "Xoá" of one entry: names the entry and what goes with it (AC-70), and deletes with the stamp the count was read with. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { Modal } from '@/components/shared/Modal';
import { BTN_DANGER, BTN_SECONDARY } from '@/constants/styles';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { STAY_QUERY_KEYS, stayRegisterApi } from '../api';
import { explainStayError } from '../errors';

const D = L.form.remove;

interface Props {
  id: string;
  onClose: () => void;
  onDone: (code: string) => void;
  /** The entry changed meanwhile: the screen behind reads it again. */
  onReload: () => void;
}

export function DeleteEntryDialog({ id, onClose, onDone, onReload }: Props) {
  const [error, setError] = useState<{ text: string; conflict: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const impact = useQuery({
    queryKey: [...STAY_QUERY_KEYS.detail(id), 'deletion-impact'],
    queryFn: () => stayRegisterApi.deletionImpact(id),
    staleTime: 0,
    // Never the count of an earlier opening: its stamp is what the delete is sent with.
    gcTime: 0,
    retry: false,
  });
  const go = async () => {
    if (!impact.data) return;
    setBusy(true);
    setError(null);
    try {
      await stayRegisterApi.remove(id, impact.data.updatedAt);
      onDone(impact.data.code);
    } catch (err) {
      const explained = explainStayError(err);
      setError({ text: explained.message, conflict: explained.conflict });
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={D.title}
      maxWidth="max-w-md"
      notice={
        error && (
          <div role="alert" className="flex items-center gap-2 text-sm text-red-700">
            <p className="flex-1">{error.text}</p>
            {error.conflict && (
              <button type="button" className={BTN_SECONDARY} onClick={onReload}>
                {L.form.changed.reload}
              </button>
            )}
          </div>
        )
      }
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>
            {D.cancel}
          </button>
          <button
            type="button"
            data-testid="stay-delete-confirm"
            className={BTN_DANGER}
            disabled={busy || !impact.data}
            onClick={() => void go()}
          >
            {D.confirm}
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-sm">
        {impact.data ? (
          <p>{D.message(impact.data.code, impact.data.accusedCount, impact.data.reviewCount)}</p>
        ) : impact.isError ? (
          <p role="alert" className="text-red-700">
            {explainStayError(impact.error).message}
          </p>
        ) : (
          <p className="flex items-center gap-2 text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            {D.counting}
          </p>
        )}
      </div>
    </Modal>
  );
}
