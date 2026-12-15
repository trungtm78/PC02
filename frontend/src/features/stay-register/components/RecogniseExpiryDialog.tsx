/**
 * S-11, "Ghi nhận hết thời hiệu" (L6, BR-12, AC-41 to AC-43, AC-90): `POST /stay-register/entries/:id/recognise-expiry`.
 * Offered only for an entry whose limitation has run out, or cannot be computed (then the reason is required). The
 * decision number and day are required, the day neither after today nor before the suspension decision; an entry about
 * an incident also says which of the two results it ends with.
 *
 * What it does depends on the record, and the dialog says what happened: an incident goes to the result chosen; a case
 * the governance has not taken over is discontinued and continues in the discontinuation register (a link to that
 * entry); a case under legal actions is not changed: the draft action `REVIEW_EXPIRY` is handed over (a link to its
 * form); an entry with no record ends alone. The entry behind is read again when the dialog is closed after a save,
 * not before: reading it under the dialog would start the form over and take the answer away with it.
 */
import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FKSelect } from '@/components/FKSelect';
import { Modal } from '@/components/shared/Modal';
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  FIELD_ERROR_TEXT,
  INPUT_BASE,
  LABEL_BASE,
  LABEL_REQUIRED_MARKER,
  TEXTAREA_BASE,
} from '@/constants/styles';
import { formatVNDate, toDateInput, today } from '@/lib/dates';
import { useLeaveGuard } from '@/lib/useLeaveGuard';
import { randomUUID } from '@/lib/uuid';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { IncidentStatus, StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { INCIDENT_STATUS_LABEL } from '@/shared/enums/status-labels';
import { stayRegisterApi } from '../api';
import { explainStayError } from '../errors';
import { STAY_PATHS } from '../menu';
import { useRevealRefusal } from '../useRevealRefusal';
import type { StayEntryDetail, StayExpiryResult, StayRecogniseExpiryResult } from '../types';

const T = L.recogniseExpiry;
/** The longest decision number the register keeps (`DECISION_NUMBER_MAX_LENGTH` of `stay-entry.rules.ts`). */
const DECISION_NUMBER_MAX_LENGTH = 50;

const RESULT_OPTIONS = (['TDC_HET_THOI_HIEU', 'TDC_HTH_KHONG_KT'] as const).map((value) => ({
  value,
  label: T.results[value],
}));

type Cell = 'decisionNumber' | 'decisionDate' | 'result' | 'reason';
type Errors = Partial<Record<Cell, string>>;

/** The cells the server names in `details[].field`, as the cells of this dialog. */
const CELL_OF_SERVER_FIELD: Record<string, Cell> = {
  expiryDecisionNumber: 'decisionNumber',
  decisionNumber: 'decisionNumber',
  expiryDecisionDate: 'decisionDate',
  decisionDate: 'decisionDate',
  expiryResult: 'result',
  expiryReason: 'reason',
};

/** The cells the dialog reads of the entry. */
export type RecogniseExpiryEntry = Pick<
  StayEntryDetail,
  'id' | 'code' | 'recordKind' | 'incidentId' | 'caseId' | 'decisionDate' | 'updatedAt'
>;

export interface RecogniseExpiryDialogProps {
  entry: RecogniseExpiryEntry;
  /** The limitation cannot be computed: a reason is required (BR-12). */
  needsReason: boolean;
  /** Closes the dialog (the close button, Escape, Huỷ, and Đóng once nothing is left to read again). */
  onClose: () => void;
  /** The entry changed meanwhile (409) or was refused for what the screen did not know: it reads the entry again. */
  onReload: () => void;
  /** The expiry was recorded and the dialog is closed: read the entry again. */
  onDone: (result: StayRecogniseExpiryResult) => void;
}

export function RecogniseExpiryDialog({ entry, needsReason, onClose, onReload, onDone }: RecogniseExpiryDialogProps) {
  const aboutIncident = entry.recordKind === StayRecordKind.INCIDENT;
  const [values, setValues] = useState({ decisionNumber: '', decisionDate: '', result: '', reason: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<{ text: string; conflict: boolean } | null>(null);
  const [done, setDone] = useState<StayRecogniseExpiryResult | null>(null);
  const [busy, setBusy] = useState(false);
  // One key for every confirmation of this dialog: a confirmation sent twice records once.
  const [requestKey] = useState(randomUUID);
  // A ref, not the `busy` state: two clicks of one frame both see the old state.
  const running = useRef(false);
  const suspendedOn = toDateInput(entry.decisionDate);
  const { container: cellsRef, reveal } = useRevealRefusal();

  const set = (key: Cell, value: string) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const check = (): Errors => {
    const found: Errors = {};
    const number = values.decisionNumber.trim();
    if (!number) found.decisionNumber = T.required;
    else if ([...number].length > DECISION_NUMBER_MAX_LENGTH)
      found.decisionNumber = L.errors.STAY_DECISION_NUMBER_TOO_LONG;
    if (!values.decisionDate) found.decisionDate = T.required;
    else if (values.decisionDate > today()) found.decisionDate = T.dateInFuture;
    else if (suspendedOn && values.decisionDate < suspendedOn)
      found.decisionDate = T.dateBeforeSuspension(formatVNDate(suspendedOn));
    if (aboutIncident && !values.result) found.result = T.required;
    if (needsReason && !values.reason.trim()) found.reason = T.required;
    return found;
  };

  const confirm = async () => {
    if (running.current) return;
    const found = check();
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) {
      reveal();
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      const result = await stayRegisterApi.recogniseExpiry(entry.id, {
        expectedUpdatedAt: entry.updatedAt,
        requestKey,
        decisionNumber: values.decisionNumber.trim(),
        decisionDate: values.decisionDate,
        ...(aboutIncident && { result: values.result as StayExpiryResult }),
        ...(values.reason.trim() && { reason: values.reason.trim() }),
      });
      setDone(result);
    } catch (error) {
      const explained = explainStayError(error);
      const onCells: Errors = {};
      for (const detail of explained.details) {
        const cell = typeof detail.field === 'string' ? CELL_OF_SERVER_FIELD[detail.field] : undefined;
        if (cell) onCells[cell] = explained.code === 'STAY_REQUIRED_FIELD_MISSING' ? T.required : explained.message;
      }
      if (Object.keys(onCells).length > 0) {
        setErrors(onCells);
        reveal();
      } else {
        const reached = explained.code === 'STAY_EXPIRY_NOT_REACHED' ? explained.details[0]?.limitationEndsOn : null;
        setFailure({
          text: typeof reached === 'string' ? T.notReached(formatVNDate(reached)) : explained.message,
          // A limitation or a status that moved meanwhile is as much "changed meanwhile" as a stale stamp.
          conflict: explained.conflict || explained.code === 'STAY_EXPIRY_NOT_REACHED',
        });
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const typed = Object.values(values).some((value) => value !== '');
  // "Back" and a reload ask too while something typed is not saved.
  useLeaveGuard(!done && typed, T.discardConfirm);
  // Read through a ref: `close` must stay the same function while the person types, or the modal re-arms its focus
  // handling and pulls the focus back to the first cell.
  const latest = useRef({ done, busy, typed, onDone, onClose });
  latest.current = { done, busy, typed, onDone, onClose };
  /** Every way out: typed data is asked about first; once done, the entry is read again. */
  const close = useCallback(() => {
    const now = latest.current;
    if (now.done) {
      now.onDone(now.done);
      return;
    }
    if (now.busy) return;
    if (now.typed && !window.confirm(T.discardConfirm)) return;
    now.onClose();
  }, []);

  return (
    <Modal
      open
      onClose={close}
      title={T.title}
      maxWidth="max-w-xl"
      notice={
        failure && (
          <div data-testid="expiry-error" role="alert" className="flex items-center gap-3 text-sm text-red-700">
            <p className="flex-1">{failure.text}</p>
            {failure.conflict && (
              <button type="button" data-testid="expiry-reload" className={BTN_SECONDARY} onClick={onReload}>
                {T.reload}
              </button>
            )}
          </div>
        )
      }
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          {done ? (
            <button type="button" data-testid="expiry-close" className={BTN_PRIMARY} onClick={close}>
              {T.close}
            </button>
          ) : (
            <>
              <button type="button" data-testid="expiry-cancel" className={BTN_SECONDARY} disabled={busy} onClick={close}>
                {T.cancel}
              </button>
              <button type="button" data-testid="expiry-confirm" className={BTN_PRIMARY} disabled={busy} onClick={() => void confirm()}>
                {busy ? T.saving : T.confirm}
              </button>
            </>
          )}
        </div>
      }
    >
      {done ? (
        <Outcome done={done} entry={entry} />
      ) : (
        <div ref={cellsRef} className="space-y-4 text-sm">
          <p data-testid="expiry-intro" className="rounded-md bg-blue-50 px-3 py-2 font-medium text-blue-900">
            {needsReason ? T.introUncomputable(entry.code) : T.intro(entry.code)}
          </p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div data-testid="expiry-field-decisionNumber">
              <label className="block">
                <span className={LABEL_BASE}>
                  {T.fields.decisionNumber}
                  <span className={LABEL_REQUIRED_MARKER}> *</span>
                </span>
                <input
                  type="text"
                  data-testid="expiry-decision-number"
                  className={INPUT_BASE}
                  value={values.decisionNumber}
                  aria-invalid={errors.decisionNumber ? true : undefined}
                  onChange={(e) => set('decisionNumber', e.target.value)}
                />
              </label>
              {errors.decisionNumber && <p className={FIELD_ERROR_TEXT}>{errors.decisionNumber}</p>}
            </div>
            <div data-testid="expiry-field-decisionDate">
              <label className="block">
                <span className={LABEL_BASE}>
                  {T.fields.decisionDate}
                  <span className={LABEL_REQUIRED_MARKER}> *</span>
                </span>
                <input
                  type="date"
                  data-testid="expiry-decision-date"
                  className={`${INPUT_BASE} max-w-[12rem]`}
                  value={values.decisionDate}
                  min={suspendedOn || undefined}
                  max={today()}
                  aria-invalid={errors.decisionDate ? true : undefined}
                  onChange={(e) => set('decisionDate', e.target.value)}
                />
              </label>
              {errors.decisionDate && <p className={FIELD_ERROR_TEXT}>{errors.decisionDate}</p>}
            </div>
          </div>
          {aboutIncident && (
            <div data-testid="expiry-field-result">
              <FKSelect
                label={T.fields.result}
                required
                value={values.result}
                onChange={(next) => set('result', next)}
                options={RESULT_OPTIONS}
                placeholder={T.pick}
                error={errors.result}
                testId="expiry-result"
              />
            </div>
          )}
          <div data-testid="expiry-field-reason">
            <label className="block">
              <span className={LABEL_BASE}>
                {T.fields.reason}
                {needsReason && <span className={LABEL_REQUIRED_MARKER}> *</span>}
              </span>
              <textarea
                rows={3}
                data-testid="expiry-reason"
                className={TEXTAREA_BASE}
                value={values.reason}
                maxLength={2000}
                aria-invalid={errors.reason ? true : undefined}
                onChange={(e) => set('reason', e.target.value)}
              />
            </label>
            {errors.reason && <p className={FIELD_ERROR_TEXT}>{errors.reason}</p>}
          </div>
        </div>
      )}
    </Modal>
  );
}

/** What the recording did, and the way to what it produced. */
function Outcome({ done, entry }: { done: StayRecogniseExpiryResult; entry: RecogniseExpiryEntry }) {
  const linkClass = 'font-medium text-blue-700 hover:underline';
  if (done.outcome === 'ACTION_DRAFTED' && done.action && entry.caseId) {
    return (
      <div data-testid="expiry-done" role="status" className="space-y-2 text-sm text-green-800">
        <p>{T.doneDrafted(L.pending.actionNames[done.action.actionCode] ?? done.action.actionCode)}</p>
        <Link
          data-testid="expiry-open-action"
          className={linkClass}
          to={`/cases/${encodeURIComponent(entry.caseId)}/governance?tab=legal&action=${encodeURIComponent(done.action.id)}`}
        >
          {T.openAction}
        </Link>
      </div>
    );
  }
  if (done.continuation) {
    return (
      <div data-testid="expiry-done" role="status" className="space-y-2 text-sm text-green-800">
        <p>{T.doneCase(done.entry.code, done.continuation.code)}</p>
        <Link
          data-testid="expiry-open-continuation"
          className={linkClass}
          to={STAY_PATHS[StayRegisterKind.DISCONTINUATION].view(done.continuation.id)}
        >
          {T.openContinuation(done.continuation.code)}
        </Link>
      </div>
    );
  }
  if (done.recordStatus && entry.incidentId) {
    return (
      <div data-testid="expiry-done" role="status" className="space-y-2 text-sm text-green-800">
        <p>{T.doneIncident(done.entry.code, INCIDENT_STATUS_LABEL[done.recordStatus as IncidentStatus] ?? done.recordStatus)}</p>
        <Link data-testid="expiry-open-incident" className={linkClass} to={`/vu-viec/${encodeURIComponent(entry.incidentId)}`}>
          {T.openIncident}
        </Link>
      </div>
    );
  }
  return (
    <p data-testid="expiry-done" role="status" className="text-sm text-green-800">
      {T.doneEntry(done.entry.code)}
    </p>
  );
}
