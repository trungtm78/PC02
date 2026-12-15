/**
 * "Xoá kèm dữ liệu" (ADMIN, BR-19, AC-72): names what goes with the entry (counts read now, and the other entries of its
 * chain), asks the code typed back, and deletes with the stamps the count was read with. The typed code stays when the
 * server refuses.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { Modal } from '@/components/shared/Modal';
import { BTN_DANGER, BTN_SECONDARY, INPUT_NORMAL, LABEL_BASE } from '@/constants/styles';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterLifecycle as T } from '@/locales/stayRegisterLifecycle.vi';
import { STAY_QUERY_KEYS } from '../api';
import { explainStayError } from '../errors';
import { stayLifecycleApi, type StayEntryDataCounts } from '../lifecycle.api';

const COUNT_KEYS = Object.keys(T.purge.counts) as (keyof StayEntryDataCounts & keyof typeof T.purge.counts)[];

interface Props {
  id: string;
  onClose: () => void;
  onDone: (notice: string) => void;
  /** The entry changed meanwhile: the screen behind reads it again. */
  onReload: () => void;
}

export function PurgeDialog({ id, onClose, onDone, onReload }: Props) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; conflict: boolean } | null>(null);
  const impact = useQuery({
    queryKey: [...STAY_QUERY_KEYS.detail(id), 'purge-impact'],
    queryFn: () => stayLifecycleApi.purgeImpact(id),
    staleTime: 0,
    // Never the count of an earlier opening: its stamp is what the delete is sent with.
    gcTime: 0,
    retry: false,
  });
  const matches = !!impact.data && typed.trim() === impact.data.code;
  const linked = impact.data?.linked ?? [];

  const go = async () => {
    if (!impact.data || !matches) return;
    setBusy(true);
    setError(null);
    try {
      await stayLifecycleApi.purge(id, {
        confirmCode: typed.trim(),
        expectedUpdatedAt: impact.data.updatedAt,
        ...(linked.length > 0 && {
          linked: linked.map((entry) => ({ id: entry.id, expectedUpdatedAt: entry.updatedAt })),
        }),
      });
      onDone(T.purge.done([impact.data.code, ...linked.map((entry) => entry.code)].join(', ')));
    } catch (err) {
      const explained = explainStayError(err);
      setError({ text: explained.message, conflict: explained.conflict });
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={T.purge.title}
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
            data-testid="stay-purge-confirm"
            className={BTN_DANGER}
            disabled={busy || !matches}
            onClick={() => void go()}
          >
            {T.purge.confirm}
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-sm" data-testid="stay-purge">
        {impact.data ? (
          <>
            <p className="text-slate-700">{T.purge.explain(impact.data.code)}</p>
            {linked.length > 0 && (
              <div data-testid="stay-purge-linked">
                <p className="font-medium text-slate-800">{T.purge.linkedTitle}</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-700">
                  {linked.map((entry) => (
                    <li key={entry.id}>{T.purge.linkedLine(entry.code, L.titles[entry.register].list)}</li>
                  ))}
                </ul>
              </div>
            )}
            <div>
              <p className="font-medium text-slate-800">{T.purge.countsTitle}</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-700" data-testid="stay-purge-counts">
                {COUNT_KEYS.map((key) => (
                  <li key={key}>
                    {impact.data[key].toLocaleString('vi-VN')} {T.purge.counts[key]}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <label htmlFor="stay-purge-code" className={LABEL_BASE}>
                {T.purge.typeLabel(impact.data.code)}
              </label>
              <input
                id="stay-purge-code"
                data-testid="stay-purge-code"
                className={INPUT_NORMAL}
                autoComplete="off"
                placeholder={T.purge.typePlaceholder}
                value={typed}
                disabled={busy}
                onChange={(event) => setTyped(event.target.value)}
              />
              {typed !== '' && !matches && <p className="mt-1 text-xs text-slate-500">{T.purge.mismatch}</p>}
            </div>
          </>
        ) : impact.isError ? (
          <p role="alert" className="text-red-700">
            {explainStayError(impact.error).message}
          </p>
        ) : (
          <p className="flex items-center gap-2 text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            {T.purge.loading}
          </p>
        )}
      </div>
    </Modal>
  );
}
