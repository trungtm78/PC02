/**
 * S-06, "Phục hồi" of an entry linked to an incident (L5): `POST /stay-register/entries/:id/restore`, the register's
 * door sending the incident back to the status it had before (BR-05) in the same transaction.
 *
 * Before anything is confirmed the dialog says where the incident goes back to (AC-37), by the rule of the server
 * (`incidentRestoreTarget`): the status before when it was Đang xác minh or Đã phân công; Đã phân công or Đang xác minh
 * by the investigator when it was Quá hạn or Phục hồi nguồn tin; otherwise the person chooses (AC-38). The decision
 * number, day and basis are required; the day is neither after today nor before the suspension decision. A refusal is
 * shown next to its cell; an entry changed meanwhile offers to load it again, in this dialog: what was typed stays, and
 * the newer stamp is the one sent. Done: "Đã phục hồi, hồ sơ … trở về trạng
 * thái …" with a link to the incident (S-06), and the form behind stays on the entry, now read-only.
 *
 * An entry with no record (BR-17, AC-39) has nothing to read: the box forces a choice first, "Tạo hồ sơ mới từ bản ghi
 * này" (hidden without the right to create the record: `POST …/restore-new-record`, the server makes the record in
 * Tạm đình chỉ and restores it in the same step) or "Gắn hồ sơ có sẵn" (the dialog of S-09 opens; once attached the
 * entry is restored as any other).
 *
 * Nothing typed is thrown away unasked (Escape, the close button, "Huỷ", "back", a reload), with the words of the
 * suspension dialog. A refusal is said above the buttons.
 */
import { formatHoSoCode } from '@/components/shared/ListPageShell/hoSoCode';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import { FKSelect } from '@/components/FKSelect';
import {
  A11Y_FOCUS_RING,
  BTN_OUTLINE_SLATE,
  BTN_PRIMARY,
  FIELD_ERROR_TEXT,
  LABEL_BASE,
  MODAL_NOTICE,
  TEXTAREA_BASE,
  getInputClass,
} from '@/constants/styles';
import { api } from '@/lib/api';
import { formatVNDate, toDateInput, today } from '@/lib/dates';
import { useLeaveGuard } from '@/lib/useLeaveGuard';
import { randomUUID } from '@/lib/uuid';
import { stayDiscontinuation as D } from '@/locales/stayDiscontinuation.vi';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import {
  IncidentStatus,
  KetQuaPhucHoiVuAn,
  KetQuaPhucHoiVuViec,
  StayRecordKind,
  StayRegisterKind,
} from '@/shared/enums/generated';
import { INCIDENT_STATUS_LABEL } from '@/shared/enums/status-labels';
import { stayRegisterApi } from '../api';
import { RestoreBlockedNotice } from './RestoreBlockedNotice';
import { explainStayError, type StayExplainedError } from '../errors';
import { restoreTargetOf, type RestoreTarget } from '../restoreTarget';
import { useRestoreGoverned, useRestoreUnpublished } from '../useRestoreUnpublished';
import { useRevealRefusal } from '../useRevealRefusal';
import type {
  StayEntryDetail,
  StayRestoreCaseResult,
  StayRestoreNewRecordResult,
  StayRestoreResult,
} from '../types';
import { legalActionAddress } from './legalActionAddress';

const T = L.restore;
const U = L.restoreUnattached;
/** The longest decision number the register keeps (`DECISION_NUMBER_MAX_LENGTH` of `stay-entry.rules.ts`). */
const DECISION_NUMBER_MAX_LENGTH = 50;
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Refusals that say the entry behind the dialog is out of date: it may no longer offer to restore. */
const OUTDATING_CODES = new Set(['STAY_RECORD_STATUS_NOT_ALLOWED', 'STAY_RESTORE_LIMITATION_EXPIRED']);

const RESULT_OPTIONS = Object.values(KetQuaPhucHoiVuViec).map((value) => ({
  value,
  label: T.results[value],
}));

const CASE_RESULT_OPTIONS = Object.values(KetQuaPhucHoiVuAn).map((value) => ({
  value,
  label: T.caseResults[value],
}));

/** The page of the record a restoration made. */
const PAGE_OF_RECORD: Record<StayRecordKind, string> = {
  [StayRecordKind.INCIDENT]: '/vu-viec',
  [StayRecordKind.CASE]: '/cases',
};

/** How the person gives an entry with no record its record (BR-17); nothing is chosen for them. */
type Choice = 'NEW' | 'ATTACH' | '';

/** The cells of the incident the dialog reads (`GET /incidents/:id`). */
interface IncidentForRestore {
  id: string;
  code: string;
  investigatorId?: string | null;
}

type Cell = 'decisionNumber' | 'decisionDate' | 'basis' | 'target';
type CellErrors = Partial<Record<Cell, string>>;

/** The cells the server names in `details[].field`, as the cells of this dialog. */
const CELL_OF_SERVER_FIELD: Record<string, Cell> = {
  restoreDecisionNumber: 'decisionNumber',
  restoreDecisionDate: 'decisionDate',
  restoreBasis: 'basis',
};
/** Codes about the status to go back to: shown next to the choice. */
const TARGET_CODES = new Set(['STAY_RESTORE_TARGET_REQUIRED', 'STAY_RESTORE_TARGET_NOT_ALLOWED']);

interface Values {
  decisionNumber: string;
  decisionDate: string;
  basis: string;
  result: string;
  target: string;
}

const EMPTY: Values = {
  decisionNumber: '',
  decisionDate: '',
  basis: '',
  result: '',
  target: '',
};

/** Whether the person has put anything in the dialog that closing it would lose. */
function hasTyped(values: Values): boolean {
  return JSON.stringify(values) !== JSON.stringify(EMPTY);
}

/** The refusals the dialog gives before sending (the server checks the same again). */
function checkValues(
  values: Values,
  decidedOn: string,
  register: StayRegisterKind | undefined,
  choosing: boolean,
): CellErrors {
  const found: CellErrors = {};
  const number = values.decisionNumber.trim();
  if (!number) found.decisionNumber = T.required;
  else if ([...number].length > DECISION_NUMBER_MAX_LENGTH)
    found.decisionNumber = L.errors.STAY_DECISION_NUMBER_TOO_LONG;
  if (!values.decisionDate) found.decisionDate = T.required;
  else if (values.decisionDate > today()) found.decisionDate = T.dateInFuture;
  else if (decidedOn && values.decisionDate < decidedOn) {
    // The words name the decision whose day it is: an entry of the discontinuation register may never have been
    // suspended.
    const tooEarly =
      register === StayRegisterKind.DISCONTINUATION ? T.dateBeforeDiscontinuation : T.dateBeforeSuspension;
    found.decisionDate = tooEarly(formatVNDate(decidedOn));
  }
  if (!values.basis.trim()) found.basis = T.required;
  if (choosing && !values.target) found.target = T.requiredTarget;
  return found;
}

function Field({
  label,
  testId,
  error,
  children,
}: {
  label: string;
  testId: string;
  error?: string;
  children: (props: {
    id: string;
    'aria-invalid'?: true;
    'aria-describedby'?: string;
    'aria-required': true;
  }) => ReactNode;
}) {
  const id = useId();
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div>
      <label className={LABEL_BASE} htmlFor={id}>
        {label} <span className="text-red-500">*</span>
      </label>
      {children({
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': errorId,
        'aria-required': true,
      })}
      {error && (
        <p className={FIELD_ERROR_TEXT} id={errorId} data-testid={`${testId}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

/** Keeps Tab and Shift+Tab inside `panel`. */
function trapTab(event: KeyboardEvent<HTMLDivElement>, panel: HTMLDivElement | null) {
  if (event.key !== 'Tab' || !panel) return;
  const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export interface RestoreDialogProps {
  /** The entry as the form read it: its stamp is sent, its suspension day bounds the restoration day. */
  entry: Pick<StayEntryDetail, 'id' | 'incidentId' | 'previousStatus' | 'decisionDate' | 'updatedAt'> &
    Partial<Pick<StayEntryDetail, 'recordKind' | 'caseId' | 'register'>>;
  /**
   * Set for an entry that has no record (BR-17): the box asks how it is given one. `canCreateRecord` and `canAttach`
   * are the verdict of the server for this person; `onAttach` opens the dialog of S-09 (this one closes).
   */
  unattached?: { canCreateRecord: boolean; canAttach: boolean; onAttach: () => void };
  /** The entry was restored through a new record: the screen behind reads it again once the dialog is closed. */
  onRestoredNew?: (result: StayRestoreNewRecordResult) => void;
  /** Closes the dialog (the close button, Escape, Huỷ, and Đóng once done). */
  onClose: () => void;
  /** The entry is restored: the screen behind reads it again (the notice stays until the person closes it). */
  onRestored: (result: StayRestoreResult | StayRestoreCaseResult) => void;
  /**
   * Refused for what the screen behind did not know, or the entry changed meanwhile: it reads the entry again once the
   * dialog is closed (not before: that would start it, and this dialog with it, afresh).
   */
  onOutdated: () => void;
}

export function RestoreDialog({
  entry,
  unattached,
  onClose,
  onRestored,
  onRestoredNew,
  onOutdated,
}: RestoreDialogProps) {
  const asksChoice = unattached !== undefined;
  // An entry about a case: no incident to read and no status to choose; the case goes back to investigation (AC-36).
  const isCase = !asksChoice && !!entry.caseId;
  const titleId = useId();
  const incidentId = entry.incidentId ?? '';
  const incidentQ = useQuery({
    queryKey: ['incidents', incidentId, 'for-restore'],
    queryFn: async () => {
      const res = await api.get<{ data: IncidentForRestore }>(`/incidents/${encodeURIComponent(incidentId)}`);
      return res.data.data;
    },
    // An entry with no record has no incident to read, nor has one about a case.
    enabled: !asksChoice && !isCase,
    retry: false,
    staleTime: 0,
  });
  const incident = incidentQ.data;
  // Whether the rule version that names the restoring legal action of the case is published (BR-42, Task 111).
  const unpublished = useRestoreUnpublished(entry, isCase);
  // What confirming will do to THIS case (QR-21); both possibilities only where that cannot be read.
  const governed = useRestoreGoverned(entry, isCase);
  const caseSentence =
    governed === undefined
      ? D.restoreCase.sentence
      : governed
        ? D.restoreCase.sentenceGoverned
        : D.restoreCase.sentenceDirect;

  const [values, setValues] = useState<Values>(EMPTY);
  const [cellErrors, setCellErrors] = useState<CellErrors>({});
  const [failure, setFailure] = useState<StayExplainedError | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<StayRestoreResult | null>(null);
  const [doneNew, setDoneNew] = useState<StayRestoreNewRecordResult | null>(null);
  const [doneCase, setDoneCase] = useState<StayRestoreCaseResult | null>(null);
  const [choice, setChoice] = useState<Choice>('');
  const [choiceError, setChoiceError] = useState<string | null>(null);
  // The entry as "Tải lại" read it: from then on it stands for the one the dialog was opened with.
  const [latest, setLatest] = useState<StayEntryDetail | null>(null);
  const [reloading, setReloading] = useState(false);
  // "Tải lại" may answer after the dialog was closed: nothing is asked or closed then.
  const onScreen = useRef(true);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
    };
  }, []);
  const current = latest ?? entry;
  const noLongerRestorable = latest !== null && !(asksChoice ? latest.canRestoreUnattached : latest.canRestore);
  const locked = saving || reloading;
  // One key for every confirmation of this dialog: a confirmation sent twice restores once.
  const [requestKey] = useState(randomUUID);
  const sending = useRef(false);
  const numberRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const ready = asksChoice || isCase || incident !== undefined;
  useEffect(() => {
    if (ready) numberRef.current?.focus();
  }, [ready]);

  const hasInvestigator = !!incident?.investigatorId;
  const ruled = restoreTargetOf(current.previousStatus, hasInvestigator);
  // A new incident always goes back to Đang xác minh: nothing to choose for an entry with no record.
  const choosing = !asksChoice && !isCase && ruled === null;
  const target = ruled ?? (values.target || null);
  const targetOptions = [IncidentStatus.DANG_XAC_MINH, ...(hasInvestigator ? [IncidentStatus.DA_PHAN_CONG] : [])].map(
    (value) => ({ value, label: INCIDENT_STATUS_LABEL[value] }),
  );
  const suspendedOn = toDateInput(current.decisionDate);

  const { container: cellsRef, reveal } = useRevealRefusal();
  /** Something typed that is not saved: no way out takes it without asking. */
  const unsaved = !done && !doneNew && !doneCase && hasTyped(values);
  useLeaveGuard(unsaved, L.suspendIncident.discardConfirm);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (key in cellErrors) setCellErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const save = async () => {
    if (sending.current) return;
    if (asksChoice) {
      if (choice === '') {
        setChoiceError(U.requiredChoice);
        reveal();
        return;
      }
      if (choice === 'ATTACH') {
        unattached.onAttach();
        return;
      }
    } else if (!isCase && !incident) return;
    if (unpublished) return;
    const found = checkValues(values, suspendedOn, current.register, choosing);
    setCellErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) {
      reveal();
      return;
    }
    sending.current = true;
    setSaving(true);
    try {
      const common = {
        expectedUpdatedAt: current.updatedAt,
        requestKey,
        restoreDecisionNumber: values.decisionNumber.trim(),
        restoreDecisionDate: values.decisionDate,
        restoreBasis: values.basis.trim(),
        ...(values.result && {
          restoreResult: values.result as KetQuaPhucHoiVuViec | KetQuaPhucHoiVuAn,
        }),
      };
      if (asksChoice) {
        const made = await stayRegisterApi.restoreNewRecord(current.id, common);
        setDoneNew(made);
        onRestoredNew?.(made);
      } else if (isCase) {
        const made = await stayRegisterApi.restoreCase(current.id, common);
        setDoneCase(made);
        // A drafted action leaves the entry as it is: the screen behind has nothing to read again.
        if (made.outcome === 'RESTORED') onRestored(made);
      } else {
        const result = await stayRegisterApi.restore(current.id, {
          ...common,
          ...(choosing && { chosenStatus: values.target as RestoreTarget }),
        });
        setDone(result);
        onRestored(result);
      }
    } catch (error) {
      const explained = explainStayError(error);
      if (explained.conflict || (explained.code && OUTDATING_CODES.has(explained.code))) onOutdated();
      const named: CellErrors = {};
      for (const detail of explained.details) {
        const cell = typeof detail.field === 'string' ? CELL_OF_SERVER_FIELD[detail.field] : undefined;
        if (cell) named[cell] = explained.message;
      }
      if (explained.code && TARGET_CODES.has(explained.code)) named.target = explained.message;
      if (Object.keys(named).length > 0) {
        setCellErrors(named);
        reveal();
      } else setFailure(explained);
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  /** Every way out before the restoration is saved: typed data is asked about first. */
  const leave = () => {
    if (saving) return;
    if (unsaved && !window.confirm(L.suspendIncident.discardConfirm)) return;
    onClose();
  };

  /**
   * The entry and its incident read again, here: what was typed stays. No longer restorable, the dialog says why and
   * offers no confirmation; nothing is asked until the person leaves, the reason in front of them.
   */
  const reload = async () => {
    setReloading(true);
    let newer: StayEntryDetail | null = null;
    try {
      const [read, record] = await Promise.all([
        stayRegisterApi.get(entry.id),
        asksChoice || isCase ? Promise.resolve(null) : incidentQ.refetch(),
      ]);
      if (!record?.isError) newer = read;
    } catch {
      // Said below, like a failed reading of the incident.
    }
    if (!onScreen.current) return;
    setReloading(false);
    if (!newer) {
      setFailure((prev) => prev && { ...prev, message: T.reloadFailed });
      return;
    }
    setLatest(newer);
    setCellErrors({});
    setFailure(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // An open list of a choice box takes its own Escape (it stops it): this one closes the dialog.
    if (event.key === 'Escape' && !saving) {
      event.stopPropagation();
      leave();
      return;
    }
    trapTab(event, panelRef.current);
  };

  const statusLabel = (status: string) => INCIDENT_STATUS_LABEL[status as IncidentStatus] ?? status;
  /** The status the record has now, when that is why the server refused. */
  const divergedStatus =
    failure?.code === 'STAY_RECORD_STATUS_NOT_ALLOWED' && typeof failure.details[0]?.status === 'string'
      ? failure.details[0].status
      : null;

  return (
    <div
      data-testid="restore-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4"
    >
      <div ref={panelRef} className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-lg bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <h2 id={titleId} className="text-lg font-semibold text-slate-900">
            {T.title}
          </h2>
          <button
            type="button"
            data-testid="btn-restore-x"
            onClick={leave}
            disabled={saving}
            className={`rounded p-1 hover:bg-slate-100 ${A11Y_FOCUS_RING}`}
            aria-label={T.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div ref={cellsRef} className="overflow-y-auto px-6 py-4">
          {doneNew ? (
            <div
              role="status"
              data-testid="restore-done-new"
              className="flex items-start gap-2 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <div className="space-y-1">
                <p className="font-medium">
                  {doneNew.record.kind === StayRecordKind.INCIDENT
                    ? U.doneNew(formatHoSoCode(doneNew.record.code), statusLabel(doneNew.status ?? IncidentStatus.DANG_XAC_MINH))
                    : doneNew.outcome === 'ACTION_DRAFTED'
                      ? U.doneNewDrafted(formatHoSoCode(doneNew.record.code))
                      : U.doneNewCase(formatHoSoCode(doneNew.record.code))}
                </p>
                {/* As for a case already on file: a drafted action is opened itself, the person submits it there. */}
                <Link
                  to={
                    doneNew.outcome === 'ACTION_DRAFTED'
                      ? legalActionAddress(doneNew.record.id, doneNew.action?.id)
                      : `${PAGE_OF_RECORD[doneNew.record.kind]}/${encodeURIComponent(doneNew.record.id)}`
                  }
                  data-testid="restore-record-link"
                  className="font-medium text-blue-700 hover:underline"
                >
                  {doneNew.outcome === 'ACTION_DRAFTED' ? D.restoreCase.openAction : T.openRecord(formatHoSoCode(doneNew.record.code))}
                </Link>
              </div>
            </div>
          ) : doneCase ? (
            <div
              role="status"
              data-testid="restore-done-case"
              className="flex items-start gap-2 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <div className="space-y-1">
                <p className="font-medium">
                  {doneCase.outcome === 'ACTION_DRAFTED' ? D.restoreCase.drafted : D.restoreCase.done}
                </p>
                <Link
                  to={
                    doneCase.outcome === 'ACTION_DRAFTED'
                      ? legalActionAddress(doneCase.case.id, doneCase.action?.id)
                      : `${PAGE_OF_RECORD[StayRecordKind.CASE]}/${encodeURIComponent(doneCase.case.id)}`
                  }
                  data-testid="restore-record-link"
                  className="font-medium text-blue-700 hover:underline"
                >
                  {doneCase.outcome === 'ACTION_DRAFTED' ? D.restoreCase.openAction : D.restoreCase.openCase}
                </Link>
              </div>
            </div>
          ) : done ? (
            <div
              role="status"
              data-testid="restore-done"
              className="flex items-start gap-2 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <div className="space-y-1">
                <p className="font-medium">{T.done(formatHoSoCode(done.incident.code), statusLabel(done.status))}</p>
                <Link
                  to={`/vu-viec/${encodeURIComponent(done.incident.id)}`}
                  data-testid="restore-record-link"
                  className="font-medium text-blue-700 hover:underline"
                >
                  {T.openRecord(formatHoSoCode(done.incident.code))}
                </Link>
              </div>
            </div>
          ) : !asksChoice && !isCase && incidentQ.isError && !incident ? (
            <div
              role="alert"
              data-testid="restore-load-failed"
              className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800"
            >
              <p>{T.loadFailed}</p>
              <button
                type="button"
                data-testid="btn-restore-retry"
                onClick={() => void incidentQ.refetch()}
                className={`mt-2 ${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING}`}
              >
                {T.retry}
              </button>
            </div>
          ) : !asksChoice && !isCase && !incident ? (
            <p className="flex items-center gap-2 text-sm text-slate-600" role="status">
              <Loader2 className="h-4 w-4 animate-spin" />
              {T.loading}
            </p>
          ) : (
            <div className="space-y-4">
              {asksChoice && !noLongerRestorable && (
                <fieldset data-testid="restore-choice" className="space-y-2" disabled={locked}>
                  <legend className="mb-1 text-sm font-medium text-slate-900">{U.choiceLabel}</legend>
                  <p className="text-sm text-slate-600">{U.intro}</p>
                  {!unattached.canCreateRecord && !unattached.canAttach && (
                    <p data-testid="restore-no-choice" className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-800">
                      {U.noChoice}
                    </p>
                  )}
                  {unattached.canCreateRecord && (
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        type="radio"
                        name="restore-choice"
                        data-testid="restore-choice-new"
                        aria-invalid={choiceError ? true : undefined}
                        checked={choice === 'NEW'}
                        onChange={() => {
                          setChoice('NEW');
                          setChoiceError(null);
                        }}
                      />
                      <span>
                        <span className="font-medium">{U.createNew}</span>
                        <span className="block text-slate-600">
                          {U.createNewHint[entry.recordKind ?? StayRecordKind.INCIDENT]}
                        </span>
                      </span>
                    </label>
                  )}
                  {unattached.canAttach && (
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        type="radio"
                        name="restore-choice"
                        data-testid="restore-choice-attach"
                        aria-invalid={choiceError ? true : undefined}
                        checked={choice === 'ATTACH'}
                        onChange={() => {
                          setChoice('ATTACH');
                          setChoiceError(null);
                        }}
                      />
                      <span>
                        <span className="font-medium">{U.attachExisting}</span>
                        <span className="block text-slate-600">{U.attachExistingHint}</span>
                      </span>
                    </label>
                  )}
                  {choiceError && (
                    <p className={FIELD_ERROR_TEXT} data-testid="restore-choice-error">
                      {choiceError}
                    </p>
                  )}
                </fieldset>
              )}
              {!asksChoice && !noLongerRestorable && incident && (
                <p
                  data-testid="restore-target-sentence"
                  className="rounded-md bg-blue-50 px-3 py-2 text-sm font-medium text-blue-900"
                >
                  {target ? T.willReturn(formatHoSoCode(incident.code), statusLabel(target)) : T.unknownBefore(formatHoSoCode(incident.code))}
                </p>
              )}
              {isCase && !noLongerRestorable && (
                <p
                  data-testid="restore-case-sentence"
                  className="rounded-md bg-blue-50 px-3 py-2 text-sm font-medium text-blue-900"
                >
                  {caseSentence}
                </p>
              )}
              {choosing && (
                <div data-testid="restore-target-field">
                  <FKSelect
                    label={T.fields.target}
                    required
                    value={values.target}
                    onChange={(next) => set('target', next)}
                    options={targetOptions}
                    placeholder={T.pick}
                    error={cellErrors.target}
                    disabled={locked}
                    testId="restore-target"
                  />
                </div>
              )}
              {(!asksChoice || choice === 'NEW') && (
                <>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <Field
                      label={T.fields.decisionNumber}
                      testId="restore-decision-number"
                      error={cellErrors.decisionNumber}
                    >
                      {(aria) => (
                        <input
                          {...aria}
                          ref={numberRef}
                          data-testid="restore-decision-number"
                          className={getInputClass(Boolean(cellErrors.decisionNumber))}
                          value={values.decisionNumber}
                          onChange={(e) => set('decisionNumber', e.target.value)}
                          disabled={locked}
                        />
                      )}
                    </Field>
                    <Field label={T.fields.decisionDate} testId="restore-decision-date" error={cellErrors.decisionDate}>
                      {(aria) => (
                        <input
                          {...aria}
                          type="date"
                          data-testid="restore-decision-date"
                          className={getInputClass(Boolean(cellErrors.decisionDate))}
                          value={values.decisionDate}
                          min={suspendedOn || undefined}
                          max={today()}
                          onChange={(e) => set('decisionDate', e.target.value)}
                          disabled={locked}
                        />
                      )}
                    </Field>
                  </div>
                  <Field label={T.fields.basis} testId="restore-basis" error={cellErrors.basis}>
                    {(aria) => (
                      <textarea
                        {...aria}
                        data-testid="restore-basis"
                        className={TEXTAREA_BASE}
                        rows={3}
                        value={values.basis}
                        onChange={(e) => set('basis', e.target.value)}
                        maxLength={5000}
                        disabled={locked}
                      />
                    )}
                  </Field>
                  <FKSelect
                    label={T.fields.result}
                    value={values.result}
                    onChange={(next) => set('result', next)}
                    options={entry.recordKind === StayRecordKind.CASE || isCase ? CASE_RESULT_OPTIONS : RESULT_OPTIONS}
                    placeholder={T.pick}
                    disabled={locked}
                    testId="restore-result"
                  />
                </>
              )}
            </div>
          )}
        </div>

        {!done && !doneNew && !doneCase && (unpublished || failure || noLongerRestorable) && (
          <div className={MODAL_NOTICE}>
            {unpublished && (
              <p role="alert" data-testid="restore-unpublished" className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-800">
                {L.legalActionErrors.ACTION_NOT_IN_PUBLISHED_RULE}
              </p>
            )}
            {failure && (
              <div role="alert" data-testid="restore-error" className="flex items-start gap-2 rounded bg-red-50 px-3 py-2 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <div className="flex-1 space-y-2">
                  <p>{divergedStatus ? T.recordNotSuspended(statusLabel(divergedStatus)) : failure.message}</p>
                  {failure.conflict && (
                    <button
                      type="button"
                      data-testid="btn-restore-reload"
                      className={`${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING}`}
                      onClick={() => void reload()}
                      disabled={reloading}
                    >
                      {T.reload}
                    </button>
                  )}
                </div>
              </div>
            )}
            {noLongerRestorable && (
              <div role="alert" data-testid="restore-no-longer">
                {latest.restoreBlock ? (
                  <RestoreBlockedNotice block={latest.restoreBlock} />
                ) : (
                  <p className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-800">{T.noLongerRestorable}</p>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-4">
          {done || doneNew || doneCase ? (
            <button
              type="button"
              data-testid="btn-restore-close"
              className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING}`}
              onClick={onClose}
            >
              {T.close}
            </button>
          ) : (
            <>
              <button
                type="button"
                data-testid="btn-restore-cancel"
                className={`${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING}`}
                onClick={leave}
                disabled={saving}
              >
                {T.cancel}
              </button>
              {ready && !noLongerRestorable && (!asksChoice || unattached.canCreateRecord || unattached.canAttach) && (
                <button
                  type="button"
                  data-testid="btn-restore-confirm"
                  className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING}`}
                  onClick={() => void save()}
                  disabled={locked || unpublished}
                >
                  {asksChoice
                    ? choice === 'ATTACH'
                      ? U.confirmAttach
                      : saving
                        ? U.savingNew
                        : U.confirmNew
                    : saving
                      ? T.saving
                      : T.confirm}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
