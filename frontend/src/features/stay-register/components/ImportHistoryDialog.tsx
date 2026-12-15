/**
 * S-11 "Lịch sử nhập" (AC-65, AC-99): the imports the person may see, newest first, with who, when, which file and the three
 * numbers. A batch of the load of the old system is in the same list with the label "Dữ liệu cũ". Choosing a batch opens
 * the list filtered to it. The server limits the list to the registers the person imports into and to what they may read;
 * the screen offers it only to who holds `import` (QR-27).
 */
import { useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/shared/Modal';
import { A11Y_FOCUS_RING, BTN_SECONDARY } from '@/constants/styles';
import { formatVNDateTime } from '@/lib/dates';
import { stayRegisterIo } from '@/locales/stayRegisterIo.vi';
import type { StayRegisterKind } from '@/shared/enums/generated';
import { explainStayError } from '../errors';
import { stayImportApi, type ImportBatchItem } from '../import.api';

const T = stayRegisterIo.history;

export const IMPORT_BATCHES_KEY = ['stay-register', 'import-batches'] as const;

export interface ImportHistoryDialogProps {
  /** The register of the screen: the batches of the other register are not on it, so they are not listed. */
  register: StayRegisterKind;
  onClose: () => void;
  /** A batch was chosen: the list opens on it. */
  onOpenBatch: (batch: ImportBatchItem) => void;
}

const nameOfFile = (batch: ImportBatchItem) => batch.fileName ?? (batch.kind === 'LEGACY' ? T.legacyFile : '');

export function ImportHistoryDialog({ register, onClose, onOpenBatch }: ImportHistoryDialogProps) {
  const query = useQuery({
    queryKey: IMPORT_BATCHES_KEY,
    queryFn: () => stayImportApi.batches(),
    staleTime: 0,
    retry: false,
  });
  // A load of the old system belongs to no register of its own (`register` is empty): it is listed everywhere.
  const items = (query.data ?? []).filter((batch) => batch.register === null || batch.register === register);

  return (
    <Modal
      open
      onClose={onClose}
      title={T.title}
      maxWidth="max-w-4xl"
      footer={
        <button type="button" className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING}`} onClick={onClose} data-testid="stay-history-close">
          {T.close}
        </button>
      }
    >
      <div data-testid="stay-import-history">
        {query.isPending ? (
          <p role="status" className="text-sm text-slate-500">
            {T.loading}
          </p>
        ) : query.isError ? (
          <div role="alert" data-testid="stay-history-error" className="space-y-2 text-sm text-red-700">
            <p>{T.loadFailed}</p>
            <p className="text-xs">{explainStayError(query.error).message}</p>
            <button type="button" className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING}`} onClick={() => void query.refetch()}>
              {T.retry}
            </button>
          </div>
        ) : items.length === 0 ? (
          <p data-testid="stay-history-empty" className="text-sm text-slate-600">
            {T.empty}
          </p>
        ) : (
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full border-collapse text-sm" data-testid="stay-history-table">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="border px-2 py-1">{T.columns.at}</th>
                  <th className="border px-2 py-1">{T.columns.by}</th>
                  <th className="border px-2 py-1">{T.columns.file}</th>
                  <th className="w-16 border px-2 py-1 text-right">{T.columns.added}</th>
                  <th className="w-20 border px-2 py-1 text-right">{T.columns.updated}</th>
                  <th className="w-16 border px-2 py-1 text-right">{T.columns.skipped}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((batch) => (
                  <tr key={batch.id} data-testid={`stay-history-row-${batch.id}`}>
                    <td className="whitespace-nowrap border px-2 py-1 align-top">{formatVNDateTime(batch.createdAt)}</td>
                    <td className="border px-2 py-1 align-top">{batch.createdBy?.name ?? T.unknownPerson}</td>
                    <td className="border px-2 py-1 align-top">
                      <button
                        type="button"
                        data-testid={`stay-history-open-${batch.id}`}
                        aria-label={T.openBatch(nameOfFile(batch))}
                        className={`text-left text-blue-700 underline-offset-2 hover:underline ${A11Y_FOCUS_RING}`}
                        onClick={() => onOpenBatch(batch)}
                      >
                        {nameOfFile(batch)}
                      </button>
                      {batch.kind === 'LEGACY' && (
                        <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700" data-testid="stay-history-legacy">
                          {T.legacy}
                        </span>
                      )}
                      {batch.undone && <span className="ml-2 text-xs text-slate-500">{T.undone}</span>}
                    </td>
                    <td className="border px-2 py-1 text-right align-top">{batch.added.toLocaleString('vi-VN')}</td>
                    <td className="border px-2 py-1 text-right align-top">{batch.updated.toLocaleString('vi-VN')}</td>
                    <td className="border px-2 py-1 text-right align-top">{batch.skipped.toLocaleString('vi-VN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}
