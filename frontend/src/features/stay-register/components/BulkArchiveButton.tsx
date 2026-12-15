/**
 * "Lưu trữ" of the rows ticked on a register list (AC-69): says what will happen, archives every row the server takes and
 * lists the rows it does not, each with the sentence of its code. The rows done are not undone by a refusal elsewhere
 * (the server judges each on its own). Its back side is "Khôi phục lưu trữ" on the row of an archived entry.
 */
import { useState } from 'react';
import { Archive, Loader2 } from 'lucide-react';
import { Modal } from '@/components/shared/Modal';
import { A11Y_FOCUS_RING, BTN_OUTLINE_BLUE, BTN_PRIMARY, BTN_SECONDARY } from '@/constants/styles';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterIo } from '@/locales/stayRegisterIo.vi';
import { stayRegisterLifecycle as T } from '@/locales/stayRegisterLifecycle.vi';
import { STAY_BULK_MAX_ITEMS, type StayBulkRefusal } from '../bulk.api';
import { archiveRefusal } from '../bulkEligibility';
import { explainStayError, stayCodeMessage } from '../errors';
import { stayLifecycleApi } from '../lifecycle.api';
import type { StayListItem } from '../types';
import { BulkEligibilityList } from './BulkEligibilityList';

interface Props {
  /** The rows ticked, with the stamps the list read them with. */
  rows: StayListItem[];
  /** Rows were archived: the list reads again and the selection is cleared. */
  onChanged: () => void;
}

interface Outcome {
  archived: number;
  refused: StayBulkRefusal[];
  codes: Record<string, string>;
}

export function BulkArchiveButton({ rows, onChanged }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // What the box names as going is what is sent: the rows it says are left are not.
  const archivable = rows.filter((row) => archiveRefusal(row) === null);

  const go = async () => {
    setBusy(true);
    setError('');
    try {
      const codes = Object.fromEntries(archivable.map((row) => [row.id, row.code]));
      const done: Outcome = { archived: 0, refused: [], codes };
      // The server takes a bounded number of rows at once: a larger selection goes in turns, the answers added up.
      for (let from = 0; from < archivable.length; from += STAY_BULK_MAX_ITEMS) {
        const part = await stayLifecycleApi.archiveMany(
          archivable.slice(from, from + STAY_BULK_MAX_ITEMS).map((row) => ({ id: row.id, expectedUpdatedAt: row.updatedAt })),
        );
        done.archived += part.archived.length;
        done.refused.push(...part.refused);
      }
      setConfirming(false);
      setOutcome(done);
      if (done.archived > 0) onChanged();
    } catch (e) {
      setError(explainStayError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        data-testid="stay-bulk-archive"
        onClick={() => {
          setError('');
          setConfirming(true);
        }}
        className={`${BTN_OUTLINE_BLUE} ${A11Y_FOCUS_RING} inline-flex items-center gap-2`}
      >
        <Archive className="h-4 w-4" aria-hidden="true" />
        {T.bulk.archive}
      </button>

      {confirming && (
        <Modal
          open
          onClose={busy ? () => undefined : () => setConfirming(false)}
          title={T.bulk.archiveTitle(archivable.length)}
          maxWidth="max-w-md"
          notice={
            error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )
          }
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" className={BTN_SECONDARY} disabled={busy} onClick={() => setConfirming(false)}>
                {T.dialog.cancel}
              </button>
              <button
                type="button"
                data-testid="stay-bulk-archive-confirm"
                className={BTN_PRIMARY}
                disabled={busy || archivable.length === 0}
                onClick={() => void go()}
              >
                {busy ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    {T.dialog.working}
                  </span>
                ) : (
                  T.bulk.confirmCount(archivable.length)
                )}
              </button>
            </div>
          }
        >
          <div className="space-y-3 text-sm">
            <p className="text-slate-600">{T.bulk.archiveExplain}</p>
            <BulkEligibilityList
              rows={rows}
              refusal={archiveRefusal}
              taken={stayRegisterIo.bulk.eligibility.archivable}
              refused={stayRegisterIo.bulk.eligibility.notArchivable}
            />
          </div>
        </Modal>
      )}

      {outcome && (
        <Modal
          open
          onClose={() => setOutcome(null)}
          title={outcome.archived > 0 ? T.bulk.archiveDone(outcome.archived) : T.bulk.nothingDone}
          maxWidth="max-w-lg"
          footer={
            <div className="flex justify-end">
              <button type="button" data-testid="stay-bulk-archive-close" className={BTN_SECONDARY} onClick={() => setOutcome(null)}>
                {T.dialog.close}
              </button>
            </div>
          }
        >
          <div data-testid="stay-bulk-archive-result" className="space-y-3 text-sm">
            {outcome.refused.length > 0 && (
              <>
                <p className="font-medium text-red-700">{T.bulk.refusedTitle(outcome.refused.length)}</p>
                <ul className="max-h-64 space-y-1 overflow-y-auto">
                  {outcome.refused.map((refusal) => (
                    <li key={refusal.id} data-testid="stay-bulk-archive-refused" className="rounded bg-red-50 p-2 text-red-800">
                      <span className="font-medium">{outcome.codes[refusal.id] ?? refusal.id}</span>
                      {': '}
                      {stayCodeMessage(refusal.code) ?? L.unknownError}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
