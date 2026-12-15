/**
 * The bar of the rows ticked on a register list (AC-03, AC-53): "Xuất Excel" of the rows ticked, "Ghi nhận rà soát"
 * "Lưu trữ" and "Xoá". A button is drawn only for a command that exists and that the person holds the right to (QR-17,
 * QR-27). The server judges each row on its own and says why a row was
 * not done: this bar lists those rows and the others are done all the same.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { ClipboardCheck, FileSpreadsheet, Loader2, Trash2, X } from 'lucide-react';
import { Modal } from '@/components/shared/Modal';
import { A11Y_FOCUS_RING, BTN_DANGER, BTN_OUTLINE_BLUE, BTN_SECONDARY } from '@/constants/styles';
import { parseBlobError, triggerDownload } from '@/features/document-templates/export.api';
import type { UseBulkSelectionResult } from '@/features/_shared/bulk/useBulkSelection';
import { api } from '@/lib/api';
import { extractApiError } from '@/lib/api-errors';
import { stayRegisterIo } from '@/locales/stayRegisterIo.vi';
import { stayRegisterReview } from '@/locales/stayRegisterReview.vi';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import type { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { STAY_BULK_MAX_ITEMS, STAY_EXPORT_MAX_IDS, stayBulkApi, type StayBulkDeleteResult } from '../bulk.api';
import { deleteRefusal } from '../bulkEligibility';
import { explainStayError, stayCodeMessage } from '../errors';
import type { StayListItem } from '../types';
import { BulkArchiveButton } from './BulkArchiveButton';
import { BulkEligibilityList } from './BulkEligibilityList';

const T = stayRegisterIo.bulk;

interface Props {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  selection: UseBulkSelectionResult;
  /** The rows on the page: what the selection names (its ids), with the stamps a delete is sent with. */
  rows: StayListItem[];
  /** The keys of the columns shown, in their order (without the actions column). */
  columns: string[];
  /** Whether the person holds `delete` of the register; the server asks it again for every row. */
  canDelete: boolean;
  /** Whether the person holds `edit` of the register: "Lưu trữ" of the rows ticked is drawn for them (AC-69). */
  canArchive?: boolean;
  /** "Ghi nhận rà soát" of the rows ticked; the button is drawn only when the command is given (QR-17). */
  onReview?: () => void;
  /** Rows were deleted: the list reads again. */
  onChanged: () => void;
}

interface Outcome {
  result: StayBulkDeleteResult;
  /** The codes of the entries, as they were when the command was sent (a deleted entry is no longer on the list). */
  codes: Record<string, string>;
}

export function BulkBar({ register, recordKind, selection, rows, columns, canDelete, canArchive, onReview, onChanged }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const count = selection.count;
  // The bar is fixed to the bottom of the screen, so it lies over whatever is last on the page (the pager). A spacer of
  // the bar's own height, kept in the flow right after the content, lets the page scroll until that content is clear.
  const barRef = useRef<HTMLDivElement>(null);
  const [barHeight, setBarHeight] = useState(0);
  const shown = count > 0;
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!shown || !bar) {
      setBarHeight(0);
      return undefined;
    }
    const read = () => setBarHeight(bar.offsetHeight);
    read();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', read);
      return () => window.removeEventListener('resize', read);
    }
    const observer = new ResizeObserver(read);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [shown]);
  const chosen = rows.filter((row) => selection.isSelected(row.id));
  // What the delete box names as going is what is sent: the rows it says are left are not.
  const deletable = chosen.filter((row) => deleteRefusal(row) === null);
  // The ids of an export travel in the address: a selection larger than the server takes is not exported, and says so.
  const exportable = chosen.length <= STAY_EXPORT_MAX_IDS;

  const exportChosen = async () => {
    setExporting(true);
    setExportError('');
    try {
      const response = await api.get<Blob>('/stay-register/export/list', {
        params: { register, recordKind, ids: chosen.map((row) => row.id), cot: columns.join(',') },
        responseType: 'blob',
      });
      triggerDownload(response, T.exportFileName);
    } catch (e) {
      setExportError(extractApiError(await parseBlobError(e), T.exportFailed).messages.join(', '));
    } finally {
      setExporting(false);
    }
  };

  const deleteChosen = async () => {
    setDeleting(true);
    setDeleteError('');
    try {
      const codes = Object.fromEntries(deletable.map((row) => [row.id, row.code]));
      // The server takes a bounded number of rows at once: a larger selection goes in turns, the answers added up.
      const result: StayBulkDeleteResult = { deleted: [], refused: [] };
      for (let from = 0; from < deletable.length; from += STAY_BULK_MAX_ITEMS) {
        const part = await stayBulkApi.deleteMany(
          deletable
            .slice(from, from + STAY_BULK_MAX_ITEMS)
            .map((row) => ({ id: row.id, expectedUpdatedAt: row.updatedAt })),
        );
        result.deleted.push(...part.deleted);
        result.refused.push(...part.refused);
      }
      setConfirming(false);
      setOutcome({ result, codes });
      selection.clear();
      if (result.deleted.length > 0) onChanged();
    } catch (e) {
      setDeleteError(explainStayError(e).message);
    } finally {
      setDeleting(false);
    }
  };

  const closeOutcome = () => setOutcome(null);

  return (
    <>
      {count > 0 && (
        <div
          ref={barRef}
          role="region"
          aria-label={T.barLabel}
          data-testid="stay-bulk-bar"
          className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 shadow-lg"
        >
          <div className="mx-auto flex min-h-14 max-w-screen-2xl flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                data-testid="stay-bulk-clear"
                onClick={selection.clear}
                aria-label={T.clear}
                title={T.clear}
                className={`rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700 ${A11Y_FOCUS_RING}`}
              >
                <X size={16} aria-hidden="true" />
              </button>
              <span role="status" aria-live="polite" data-testid="stay-bulk-count" className="text-sm font-medium text-slate-700">
                {T.selected(count)}
              </span>
              {exportError && (
                <span role="alert" data-testid="stay-bulk-error" className="text-sm text-red-700">
                  {exportError}
                </span>
              )}
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="stay-bulk-export"
                disabled={exporting || !exportable}
                title={exportable ? undefined : T.exportTooMany(STAY_EXPORT_MAX_IDS)}
                onClick={() => void exportChosen()}
                className={`${BTN_OUTLINE_BLUE} ${A11Y_FOCUS_RING} inline-flex items-center gap-2`}
              >
                {exporting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                )}
                {exporting ? T.exporting : T.export}
              </button>
              {onReview && (
                <button
                  type="button"
                  data-testid="stay-bulk-review"
                  onClick={onReview}
                  className={`${BTN_OUTLINE_BLUE} ${A11Y_FOCUS_RING} inline-flex items-center gap-2`}
                >
                  <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                  {stayRegisterReview.list.record}
                </button>
              )}
              {canArchive && (
                <BulkArchiveButton
                  rows={chosen}
                  onChanged={() => {
                    selection.clear();
                    onChanged();
                  }}
                />
              )}
              {canDelete && (
                <button
                  type="button"
                  data-testid="stay-bulk-delete"
                  onClick={() => {
                    setDeleteError('');
                    setConfirming(true);
                  }}
                  className={`${BTN_DANGER} ${A11Y_FOCUS_RING} inline-flex items-center gap-2`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  {T.delete}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {shown && <div aria-hidden="true" data-testid="stay-bulk-bar-spacer" style={{ height: barHeight }} />}

      {confirming && (
        <Modal
          open
          onClose={deleting ? () => undefined : () => setConfirming(false)}
          title={T.deleteDialog.title(deletable.length)}
          maxWidth="max-w-md"
          notice={
            deleteError && (
              <p role="alert" className="text-sm text-red-700">
                {deleteError}
              </p>
            )
          }
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" className={BTN_SECONDARY} disabled={deleting} onClick={() => setConfirming(false)}>
                {T.deleteDialog.cancel}
              </button>
              <button
                type="button"
                data-testid="stay-bulk-delete-confirm"
                className={BTN_DANGER}
                disabled={deleting || deletable.length === 0}
                onClick={() => void deleteChosen()}
              >
                {deleting ? T.deleteDialog.working : T.deleteDialog.confirmCount(deletable.length)}
              </button>
            </div>
          }
        >
          <div className="space-y-3 text-sm">
            <p>{T.deleteDialog.message(deletable.length)}</p>
            <p className="text-slate-600">{T.deleteDialog.rule}</p>
            <BulkEligibilityList
              rows={chosen}
              refusal={deleteRefusal}
              taken={T.eligibility.deletable}
              refused={T.eligibility.notDeletable}
            />
          </div>
        </Modal>
      )}

      {outcome && (
        <Modal
          open
          onClose={closeOutcome}
          title={outcome.result.deleted.length > 0 ? T.result.deleted(outcome.result.deleted.length) : T.result.nothingDeleted}
          maxWidth="max-w-lg"
          footer={
            <div className="flex justify-end">
              <button type="button" data-testid="stay-bulk-result-close" className={BTN_SECONDARY} onClick={closeOutcome}>
                {T.deleteDialog.close}
              </button>
            </div>
          }
        >
          <div data-testid="stay-bulk-result" className="space-y-3 text-sm">
            {outcome.result.refused.length > 0 && (
              <>
                <p className="font-medium text-red-700">{T.result.refusedTitle(outcome.result.refused.length)}</p>
                <ul className="max-h-64 space-y-1 overflow-y-auto">
                  {outcome.result.refused.map((refusal) => (
                    <li key={refusal.id} data-testid="stay-bulk-refused" className="rounded bg-red-50 p-2 text-red-800">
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
