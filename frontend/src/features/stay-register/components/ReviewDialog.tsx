/**
 * "Ghi nhận rà soát" (S-08): the date (today unless said), the period, the conclusion of the directory and the content of
 * ONE review, written for one entry (its form) or for every row ticked on the list (AC-52, AC-53). What is missing is said
 * beside its cell before anything is sent; the server judges again and a refusal is put beside the cell it concerns.
 *
 * For several rows each one is its own command on the server: the dialog then lists the rows that were done and, for each
 * row that was not, the reason, and says "Đã ghi nhận rà soát N bản ghi". The list behind it is read again as soon as the
 * answer is in, so its counters change at once. For one entry the screen behind is read again only when the dialog is
 * closed after a save: reading it under the dialog would start the form over and take the dialog's answer away with it.
 */
import { useCallback, useRef, useState } from 'react';
import { FKSelect, type FKOption } from '@/components/FKSelect';
import { Modal } from '@/components/shared/Modal';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD_ERROR_TEXT, INPUT_BASE, LABEL_BASE, LABEL_REQUIRED_MARKER, TEXTAREA_BASE } from '@/constants/styles';
import { today } from '@/lib/dates';
import { useLeaveGuard } from '@/lib/useLeaveGuard';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterReview } from '@/locales/stayRegisterReview.vi';
import { StayEntryStatus, StayReviewPeriod } from '@/shared/enums/generated';
import { explainStayError, stayCodeMessage } from '../errors';
import {
  STAY_BULK_REVIEW_MAX_ROWS,
  stayReviewApi,
  type StayBulkReviewResult,
  type StayReviewInput,
} from '../review.api';
import { useRevealRefusal } from '../useRevealRefusal';
import { STAY_FORM_DIRECTORY, useStayDirectory } from '../useStayChoices';
import { BulkEligibilityList } from './BulkEligibilityList';

const T = stayRegisterReview.dialog;

/** A row of the list the review is written for, with the stamp the list read it with (BR-20). */
export interface ReviewRow {
  id: string;
  code: string;
  updatedAt: string;
  /** As the list showed it: a row that has ended is said before anything is saved. */
  status?: StayEntryStatus;
}

export type ReviewTarget = { kind: 'one'; entry: ReviewRow } | { kind: 'many'; rows: ReviewRow[] };

export interface ReviewDialogProps {
  target: ReviewTarget;
  onClose: () => void;
  /** The entry changed meanwhile: the screen behind reads it again (one entry). */
  onReload?: () => void;
  /** At least one row got its review: the screen behind reads again. */
  onDone: () => void;
}

type Cell = 'reviewedOn' | 'conclusionId' | 'content';
type Errors = Partial<Record<Cell, string>>;

const PERIOD_OPTIONS: FKOption[] = Object.values(StayReviewPeriod).map((value) => ({
  value,
  label: L.list.filters.reviewPeriods[value],
}));

const isCell = (field: unknown): field is Cell => field === 'reviewedOn' || field === 'conclusionId' || field === 'content';

/** Why the row will not take a review; `null` when it will (the server judges every row again). */
const endedRefusal = (status: StayEntryStatus | undefined): string | null =>
  status === undefined || status === StayEntryStatus.ACTIVE ? null : T.ended(L.status[status]);

/** The reason of a refused row: an ended one says in which state it ended. */
function refusedReason({ code, details }: StayBulkReviewResult['refused'][number]): string {
  const status = details?.find((detail) => typeof detail.status === 'string')?.status as StayEntryStatus | undefined;
  const ended = code === 'STAY_REVIEW_ENTRY_ENDED' ? endedRefusal(status) : null;
  return ended ?? stayCodeMessage(code) ?? L.unknownError;
}

export function ReviewDialog({ target, onClose, onReload, onDone }: ReviewDialogProps) {
  const rows = target.kind === 'one' ? [target.entry] : target.rows;
  const [reviewedOn, setReviewedOn] = useState(today());
  const [period, setPeriod] = useState<StayReviewPeriod>(StayReviewPeriod.MONTH);
  const [conclusionId, setConclusionId] = useState('');
  const [content, setContent] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<{ text: string; conflict: boolean } | null>(null);
  const [outcome, setOutcome] = useState<StayBulkReviewResult | 'one' | null>(null);
  // Several rows sent in turns, and a later turn failed: why, and how many rows were never sent.
  const [stopped, setStopped] = useState<{ text: string; remaining: number } | null>(null);
  const [busy, setBusy] = useState(false);
  // A ref, not the `busy` state: two clicks of one frame both see the old state.
  const running = useRef(false);
  const conclusions = useStayDirectory(STAY_FORM_DIRECTORY.REVIEW_CONCLUSION, '');
  const { container: cellsRef, reveal } = useRevealRefusal();
  const typed =
    !!conclusionId || !!content || reviewedOn !== today() || period !== StayReviewPeriod.MONTH;
  useLeaveGuard(outcome === null && typed, L.suspendIncident.discardConfirm);

  const send = async () => {
    if (running.current) return;
    const missing: Errors = {};
    if (!reviewedOn) missing.reviewedOn = T.required;
    else if (reviewedOn > today()) missing.reviewedOn = stayCodeMessage('STAY_REVIEW_DATE_IN_FUTURE') ?? T.required;
    if (!conclusionId) missing.conclusionId = T.required;
    setErrors(missing);
    setFailure(null);
    if (Object.keys(missing).length > 0) {
      reveal();
      return;
    }
    running.current = true;
    setBusy(true);
    const body: StayReviewInput = { reviewedOn, period, conclusionId, content: content.trim() };
    // The answers of the turns already in, kept outside the `try` so that a failed later turn does not lose them.
    const total: StayBulkReviewResult = { reviewed: [], refused: [] };
    try {
      if (target.kind === 'one') {
        await stayReviewApi.record(target.entry.id, body, target.entry.updatedAt);
        setOutcome('one');
      } else {
        // The server takes a bounded number of rows at once: a larger selection goes in turns, the answers added up.
        for (let from = 0; from < rows.length; from += STAY_BULK_REVIEW_MAX_ROWS) {
          const part = await stayReviewApi.recordMany(
            rows.slice(from, from + STAY_BULK_REVIEW_MAX_ROWS).map((row) => ({ id: row.id, expectedUpdatedAt: row.updatedAt })),
            body,
          );
          total.reviewed.push(...part.reviewed);
          total.refused.push(...part.refused);
        }
        setOutcome(total);
        if (total.reviewed.length > 0) onDone();
      }
    } catch (err) {
      const explained = explainStayError(err);
      // A later turn failed after earlier ones were written: those rows ARE recorded, so the list behind is read again
      // and the dialog says what was done and what was not, instead of showing only the error.
      const written = total.reviewed.length + total.refused.length;
      if (target.kind === 'many' && written > 0) {
        setOutcome(total);
        setStopped({ text: explained.message, remaining: rows.length - written });
        if (total.reviewed.length > 0) onDone();
        return;
      }
      const onCells: Errors = {};
      for (const detail of explained.details) {
        if (isCell(detail.field)) onCells[detail.field] = explained.message;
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
  const close = useCallback(() => {
    if (outcome === 'one') onDone();
    else onClose();
  }, [outcome, onDone, onClose]);

  const codeOf = (id: string) => rows.find((row) => row.id === id)?.code ?? id;
  const doneCount = outcome === null ? 0 : outcome === 'one' ? 1 : outcome.reviewed.length;
  const title = target.kind === 'one' ? T.title : T.titleMany(rows.length);

  return (
    <Modal
      open
      onClose={busy ? () => undefined : close}
      title={title}
      maxWidth="max-w-lg"
      notice={
        outcome === null &&
        failure && (
          <div data-testid="review-dialog-error" role="alert" className="flex items-center gap-3 text-sm text-red-700">
            <p className="flex-1">{failure.text}</p>
            {failure.conflict && onReload && (
              <button type="button" className={BTN_SECONDARY} onClick={onReload}>
                {T.reload}
              </button>
            )}
          </div>
        )
      }
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          {outcome !== null ? (
            <button type="button" data-testid="review-dialog-close" className={BTN_PRIMARY} onClick={close}>
              {T.close}
            </button>
          ) : (
            <>
              <button type="button" data-testid="review-dialog-cancel" className={BTN_SECONDARY} disabled={busy} onClick={onClose}>
                {T.cancel}
              </button>
              <button type="button" data-testid="review-dialog-confirm" className={BTN_PRIMARY} disabled={busy} onClick={() => void send()}>
                {busy ? T.saving : T.confirm}
              </button>
            </>
          )}
        </div>
      }
    >
      {outcome !== null ? (
        <div data-testid="review-dialog-result" className="space-y-3 text-sm">
          <p role="status" data-testid="review-dialog-done" className={doneCount > 0 ? 'font-medium text-green-800' : 'font-medium text-red-700'}>
            {doneCount === 0 ? T.nothingDone : outcome === 'one' ? T.done : T.doneMany(doneCount)}
          </p>
          {stopped && (
            <div data-testid="review-dialog-stopped" role="alert" className="rounded bg-red-50 p-2 text-red-800">
              <p>{T.stopped(stopped.remaining)}</p>
              <p className="mt-1">{stopped.text}</p>
            </div>
          )}
          {outcome !== 'one' && outcome.reviewed.length > 0 && outcome.refused.length > 0 && (
            <>
              <p className="font-medium text-slate-700">{T.reviewedTitle(outcome.reviewed.length)}</p>
              <ul data-testid="review-dialog-reviewed" className="max-h-40 space-y-1 overflow-y-auto">
                {outcome.reviewed.map((row) => (
                  <li key={row.id} className="rounded bg-green-50 p-2 text-green-800">
                    {row.code}
                  </li>
                ))}
              </ul>
            </>
          )}
          {outcome !== 'one' && outcome.refused.length > 0 && (
            <>
              <p className="font-medium text-red-700">{T.refusedTitle(outcome.refused.length)}</p>
              <ul data-testid="review-dialog-refused" className="max-h-64 space-y-1 overflow-y-auto">
                {outcome.refused.map((row) => (
                  <li key={row.id} data-testid="review-dialog-refused-row" className="rounded bg-red-50 p-2 text-red-800">
                    <span className="font-medium">{codeOf(row.id)}</span>
                    {': '}
                    {refusedReason(row)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : (
        <div ref={cellsRef} className="space-y-4 text-sm">
          {target.kind === 'many' && <p className="text-slate-600">{T.manyRule}</p>}
          <div data-testid="review-field-reviewedOn">
            <label className="block">
              <span className={LABEL_BASE}>
                {T.fields.reviewedOn}
                <span className={LABEL_REQUIRED_MARKER}> *</span>
              </span>
              <input
                type="date"
                data-testid="review-reviewed-on"
                className={`${INPUT_BASE} max-w-[12rem]`}
                value={reviewedOn}
                max={today()}
                aria-invalid={errors.reviewedOn ? true : undefined}
                onChange={(e) => setReviewedOn(e.target.value)}
              />
            </label>
            {errors.reviewedOn && <p className={FIELD_ERROR_TEXT}>{errors.reviewedOn}</p>}
          </div>
          <FKSelect
            label={T.fields.period}
            required
            value={period}
            onChange={(next) => setPeriod((next || StayReviewPeriod.MONTH) as StayReviewPeriod)}
            options={PERIOD_OPTIONS}
            testId="review-period"
          />
          <div data-testid="review-field-conclusionId">
            <FKSelect
              label={T.fields.conclusion}
              required
              value={conclusionId}
              onChange={setConclusionId}
              options={conclusions.options}
              loading={conclusions.isLoading}
              placeholder={T.pickConclusion}
              error={errors.conclusionId}
              testId="review-conclusion"
            />
          </div>
          <div data-testid="review-field-content">
            <label className="block">
              <span className={LABEL_BASE}>{T.fields.content}</span>
              <textarea
                rows={3}
                data-testid="review-content"
                className={TEXTAREA_BASE}
                value={content}
                maxLength={5000}
                aria-invalid={errors.content ? true : undefined}
                onChange={(e) => setContent(e.target.value)}
              />
            </label>
            {errors.content && <p className={FIELD_ERROR_TEXT}>{errors.content}</p>}
          </div>
          {/* After the cells: with the rows of a whole page, or of every row that matches, the list would push them out of reach. */}
          {target.kind === 'many' && rows.some((row) => row.status !== undefined) && (
            <div data-testid="review-eligibility" className="space-y-2">
              <p className="font-medium text-slate-700">
                {T.willWrite(
                  rows.filter((row) => endedRefusal(row.status) === null).length,
                  rows.filter((row) => endedRefusal(row.status) !== null).length,
                )}
              </p>
              <BulkEligibilityList
                rows={rows}
                refusal={(row) => endedRefusal(row.status)}
                taken={T.written}
                refused={T.notWritten}
              />
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
