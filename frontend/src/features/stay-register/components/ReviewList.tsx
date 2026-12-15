/**
 * The reviews of an entry, newest first (BR-13). A review row has no edit and no delete: the only thing to do to a row is
 * "Đính chính", which adds a row that names it. A row that was corrected is shown struck through with "đã đính chính" and
 * counts for nothing; the row that corrects it says what is right.
 */
import { useState } from 'react';
import { Modal } from '@/components/shared/Modal';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD_ERROR_TEXT, LABEL_BASE, LABEL_REQUIRED_MARKER, TEXTAREA_BASE } from '@/constants/styles';
import { formatVNDate } from '@/lib/dates';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterReview } from '@/locales/stayRegisterReview.vi';
import { explainStayError } from '../errors';
import { stayReviewApi, type StayReviewItem } from '../review.api';

const T = stayRegisterReview.list;

const personOf = (user: StayReviewItem['createdBy']): string =>
  [user.lastName, user.firstName].filter(Boolean).join(' ') || user.username;

interface Props {
  items: StayReviewItem[];
  /** The entry as the screen last read it: a correction is sent with its stamp (BR-20). Null: no correction offered. */
  correctable: { entryId: string; updatedAt: string } | null;
  /** A correction was saved: the screen reads the entry and its reviews again. */
  onChanged: () => void;
  /** The entry changed meanwhile: read it again. */
  onReload: () => void;
}

export function ReviewList({ items, correctable, onChanged, onReload }: Props) {
  const [correcting, setCorrecting] = useState<StayReviewItem | null>(null);

  if (items.length === 0)
    return (
      <p data-testid="review-list-empty" className="text-sm text-slate-600">
        {T.empty}
      </p>
    );

  return (
    <>
      <div className="overflow-x-auto">
        <table data-testid="review-list" className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-slate-600">
              <th className="px-2 py-2 font-medium">{T.columns.reviewedOn}</th>
              <th className="px-2 py-2 font-medium">{T.columns.period}</th>
              <th className="px-2 py-2 font-medium">{T.columns.conclusion}</th>
              <th className="px-2 py-2 font-medium">{T.columns.content}</th>
              <th className="px-2 py-2 font-medium">{T.columns.by}</th>
              <th className="px-2 py-2 font-medium">{T.columns.actions}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const isCorrection = item.correctsReviewId !== null;
              return (
                <tr
                  key={item.id}
                  data-testid="review-row"
                  data-corrected={item.corrected ? 'true' : undefined}
                  className="border-b border-slate-100 align-top"
                >
                  <td className={`px-2 py-2 ${item.corrected ? 'text-slate-500 line-through' : ''}`}>
                    {isCorrection ? (
                      <span className="font-medium text-slate-700">
                        {T.correction} · {formatVNDate(item.reviewedOn)}
                      </span>
                    ) : (
                      formatVNDate(item.reviewedOn)
                    )}
                  </td>
                  <td className={`px-2 py-2 ${item.corrected ? 'text-slate-500 line-through' : ''}`}>
                    {isCorrection ? '' : L.list.filters.reviewPeriods[item.period]}
                  </td>
                  <td className={`px-2 py-2 ${item.corrected ? 'text-slate-500 line-through' : ''}`}>{item.conclusion?.name ?? ''}</td>
                  <td className={`whitespace-pre-wrap px-2 py-2 ${item.corrected ? 'text-slate-500 line-through' : ''}`}>
                    {item.content ?? ''}
                  </td>
                  <td className="px-2 py-2">{personOf(item.createdBy)}</td>
                  <td className="px-2 py-2">
                    {item.corrected && (
                      <span data-testid="review-corrected-note" className="text-slate-600">
                        {T.corrected}
                      </span>
                    )}
                    {!item.corrected && !isCorrection && correctable && (
                      <button
                        type="button"
                        data-testid="review-correct"
                        className="text-blue-700 underline hover:text-blue-900"
                        onClick={() => setCorrecting(item)}
                      >
                        {T.correctAction}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {correcting && correctable && (
        <CorrectionDialog
          review={correcting}
          entry={correctable}
          onClose={() => setCorrecting(null)}
          onDone={() => {
            setCorrecting(null);
            onChanged();
          }}
          onReload={onReload}
        />
      )}
    </>
  );
}

interface CorrectionProps {
  review: StayReviewItem;
  entry: { entryId: string; updatedAt: string };
  onClose: () => void;
  onDone: () => void;
  onReload: () => void;
}

function CorrectionDialog({ review, entry, onClose, onDone, onReload }: CorrectionProps) {
  const D = T.correctDialog;
  const [content, setContent] = useState('');
  const [error, setError] = useState('');
  const [failure, setFailure] = useState<{ text: string; conflict: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (busy) return;
    setFailure(null);
    if (!content.trim()) {
      setError(D.required);
      return;
    }
    setError('');
    setBusy(true);
    try {
      await stayReviewApi.correct(entry.entryId, review.id, content.trim(), entry.updatedAt);
      onDone();
    } catch (err) {
      const explained = explainStayError(err);
      if (explained.details.some((detail) => detail.field === 'content')) setError(explained.message);
      else setFailure({ text: explained.message, conflict: explained.conflict });
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={D.title}
      maxWidth="max-w-lg"
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={BTN_SECONDARY} disabled={busy} onClick={onClose}>
            {D.cancel}
          </button>
          <button type="button" data-testid="review-correct-confirm" className={BTN_PRIMARY} disabled={busy} onClick={() => void save()}>
            {busy ? D.saving : D.confirm}
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-slate-700">{D.intro}</p>
        <p className="rounded bg-slate-50 p-2 text-slate-700">
          {formatVNDate(review.reviewedOn)} · {L.list.filters.reviewPeriods[review.period]}
          {review.conclusion ? ` · ${review.conclusion.name}` : ''}
        </p>
        <div data-testid="review-correct-field">
          <label className="block">
            <span className={LABEL_BASE}>
              {D.content}
              <span className={LABEL_REQUIRED_MARKER}> *</span>
            </span>
            <textarea
              rows={3}
              data-testid="review-correct-content"
              className={TEXTAREA_BASE}
              value={content}
              maxLength={5000}
              aria-invalid={error ? true : undefined}
              onChange={(e) => setContent(e.target.value)}
            />
          </label>
          {error && <p className={FIELD_ERROR_TEXT}>{error}</p>}
        </div>
        {failure && (
          <div data-testid="review-correct-error" role="alert" className="flex items-center gap-3 text-red-700">
            <p className="flex-1">{failure.text}</p>
            {failure.conflict && (
              <button type="button" className={BTN_SECONDARY} onClick={onReload}>
                {stayRegisterReview.dialog.reload}
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
