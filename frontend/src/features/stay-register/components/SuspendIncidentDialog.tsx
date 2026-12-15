/**
 * S-10, "Tạm đình chỉ Vụ việc" (L1): the dialog that suspends an incident through `PATCH /incidents/:id/status`, the
 * door that opens the register entry in the same transaction (BR-03). It does not depend on the register's switch
 * (BR-26): only the link to the entry does (BR-39).
 *
 * The cells of L1 step 2. What the incident holds is filled in: its class of offence and offence day (the incident's
 * own cells: changed here, the incident is changed with the status, BR-34), the custody unit (the team holding the
 * incident) and officer (its investigator). The units offered are the ones the person may choose for the register
 * (`GET /incidents/:id/suspension-choices`). The decision, a reason and the basis are required HERE, although the older
 * API does not require the basis (AC-23). An earlier decision stored on the incident is never offered: it belongs to
 * the earlier suspension. Only what the person changed is sent: the body of an untouched cell is the legacy body.
 *
 * Nothing typed is thrown away unasked (Escape, the backdrop, the close button, "Huỷ", "back", a reload), and the
 * dialog goes with the page it was opened on. A refusal is said above the buttons. "Hồ sơ đã thay đổi" offers to read the
 * incident again: what was typed stays, the untouched cells follow the newer record and its stamp is the one sent.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { canSuspendIncident } from '@/features/incidents/row-actions';
import { toDateInput, today } from '@/lib/dates';
import { useLeaveGuard } from '@/lib/useLeaveGuard';
import { hoTen, type NguoiDungCoTen } from '@/lib/hoTen';
import { useCatalog } from '@/hooks/useCatalog';
import { FKSelect, type FKOption } from '@/components/FKSelect';
import { MultiFKSelect } from '@/components/MultiFKSelect';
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
import { CAP_DO_TOI_PHAM_OPTIONS, INCIDENT_STATUS_LABEL } from '@/shared/enums/status-labels';
import { CapDoToiPham, IncidentStatus, StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { STAY_QUERY_KEYS } from '../api';
import { explainStayError, type StayExplainedError } from '../errors';
import { STAY_PATHS } from '../menu';
import { STAY_FORM_DIRECTORY, useStayDirectory } from '../useStayChoices';
import { useCanOpenRegister } from '../useRegisterLink';
import { useRevealRefusal } from '../useRevealRefusal';
import { LimitationPreview } from './LimitationPreview';
import { PreviousManualLimitationHint } from './PreviousManualLimitationHint';

const T = L.suspendIncident;
const SUSPENSION_REASONS = 'LY_DO_TAM_DINH_CHI_VU_VIEC';
/** The longest decision number the register keeps (`DECISION_NUMBER_MAX_LENGTH` of `stay-entry.rules.ts`). */
const DECISION_NUMBER_MAX_LENGTH = 50;
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The cells of the incident the dialog reads (`GET /incidents/:id`). */
interface IncidentForSuspension {
  id: string;
  updatedAt: string;
  status: string;
  intakeStage?: string | null;
  quyenGhi?: boolean;
  ngayTiepNhanNguonTin?: string | null;
  /** "Ngày phát hiện". */
  toDate?: string | null;
  ngayXayRa?: string | null;
  capDoToiPham?: CapDoToiPham | null;
  assignedTeamId?: string | null;
  investigatorId?: string | null;
  investigator?: NguoiDungCoTen | null;
}

/** What the dialog may offer for the custody (`IncidentsService.suspensionChoices`). */
interface SuspensionChoices {
  units: { id: string; name: string }[];
  officers: (NguoiDungCoTen & { id: string })[];
}

/** What `PATCH /incidents/:id/status` answers for a suspension (`IncidentsService.suspendThroughRegister`). */
export interface SuspendIncidentResponse {
  success: boolean;
  data: Record<string, unknown>;
  stayEntry: {
    id: string;
    code: string;
    previousManualLimitation?: string | null;
    previousRecordLimitation?: string | null;
  };
}

type Cell =
  | 'decisionNumber'
  | 'decisionDate'
  | 'reasons'
  | 'basisClause'
  | 'basisContent'
  | 'occurredOn'
  | 'teamId'
  | 'officerId'
  | 'fileStatusId';
type CellErrors = Partial<Record<Cell, string>>;

/** The cells the server names in `details[].field`, as the cells of this dialog. */
const CELL_OF_SERVER_FIELD: Record<string, Cell> = {
  decisionNumber: 'decisionNumber',
  decisionDate: 'decisionDate',
  reasonCodes: 'reasons',
  legalBasisClause: 'basisClause',
  legalBasisContent: 'basisContent',
  occurredOn: 'occurredOn',
  assignedTeamId: 'teamId',
  custodyOfficerId: 'officerId',
  fileStatusId: 'fileStatusId',
};

interface Values {
  decisionNumber: string;
  decisionDate: string;
  reasons: string[];
  basisClause: string;
  basisContent: string;
  severity: string;
  occurredOn: string;
  teamId: string;
  officerId: string;
  fileStatusId: string;
  note: string;
}

/** The values the incident gives the dialog before anything is typed. */
function initialValues(incident: IncidentForSuspension): Values {
  return {
    decisionNumber: '',
    decisionDate: '',
    reasons: [],
    basisClause: '',
    basisContent: '',
    severity: incident.capDoToiPham ?? '',
    occurredOn: toDateInput(incident.ngayXayRa),
    teamId: incident.assignedTeamId ?? '',
    officerId: incident.investigatorId ?? '',
    fileStatusId: '',
    note: '',
  };
}

/** The cells filled from the incident: untouched, they follow the incident when it is read again. */
const CELLS_OF_RECORD = ['severity', 'occurredOn', 'teamId', 'officerId'] as const;

/** What was typed, with the cells left as the old reading had them taken from the new one. */
function onNewerRecord(values: Values, before: IncidentForSuspension, after: IncidentForSuspension): Values {
  const was = initialValues(before);
  const is = initialValues(after);
  const next = { ...values };
  for (const key of CELLS_OF_RECORD) if (values[key] === was[key]) next[key] = is[key];
  return next;
}

/** Whether the person has put anything in the dialog that closing it would lose. */
function hasTyped(values: Values, filledFrom: IncidentForSuspension): boolean {
  return JSON.stringify(values) !== JSON.stringify(initialValues(filledFrom));
}

/** Why the incident read again can no longer be suspended: the hand-over first, then the reach, then the status. */
function whyNotNow(incident: IncidentForSuspension): string {
  if (incident.intakeStage === 'CHO_NHAN') return T.awaitingReceipt;
  if (incident.intakeStage && incident.intakeStage !== 'DA_NHAN') return T.notReceived;
  if (incident.quyenGhi === false) return T.outOfReachNow;
  return T.noLongerSuspendable(INCIDENT_STATUS_LABEL[incident.status as IncidentStatus] ?? incident.status);
}

/** The refusals the dialog gives before sending (the server checks the same again). */
function checkValues(values: Values, incident: IncidentForSuspension): CellErrors {
  const found: CellErrors = {};
  const receivedOn = toDateInput(incident.ngayTiepNhanNguonTin);
  const number = values.decisionNumber.trim();
  if (!number) found.decisionNumber = T.required;
  else if ([...number].length > DECISION_NUMBER_MAX_LENGTH)
    found.decisionNumber = L.errors.STAY_DECISION_NUMBER_TOO_LONG;
  if (!values.decisionDate) found.decisionDate = T.required;
  else if (values.decisionDate > today()) found.decisionDate = L.errors.STAY_DECISION_DATE_IN_FUTURE;
  else if (receivedOn && values.decisionDate < receivedOn)
    found.decisionDate = L.errors.STAY_DECISION_DATE_BEFORE_RECEIPT;
  if (values.reasons.length === 0) found.reasons = T.requiredReason;
  if (!values.basisClause.trim()) found.basisClause = T.required;
  // The offence day, when changed, as an edit of the incident judges it (the receipt first, else today; then detection).
  const occurred = values.occurredOn;
  if (occurred && occurred !== toDateInput(incident.ngayXayRa)) {
    const detectedOn = toDateInput(incident.toDate);
    if (receivedOn && occurred > receivedOn) found.occurredOn = L.errors.STAY_OCCURRED_AFTER_RECEIPT;
    else if (!receivedOn && occurred > today()) found.occurredOn = L.errors.STAY_OCCURRED_IN_FUTURE;
    else if (detectedOn && occurred > detectedOn) found.occurredOn = L.errors.STAY_OCCURRED_AFTER_DETECTED;
  }
  return found;
}

/** The body of the status door: the dialog's own cells, and of the others only what the person changed. */
function bodyOf(values: Values, incident: IncidentForSuspension, expectedUpdatedAt: string) {
  const content = values.basisContent.trim();
  const note = values.note.trim();
  const severityChanged = values.severity !== (incident.capDoToiPham ?? '');
  const occurredChanged = values.occurredOn !== toDateInput(incident.ngayXayRa);
  const teamChanged = values.teamId !== '' && values.teamId !== (incident.assignedTeamId ?? '');
  const officerChanged = values.officerId !== '' && values.officerId !== (incident.investigatorId ?? '');
  return {
    status: IncidentStatus.TAM_DINH_CHI,
    decisionNumber: values.decisionNumber.trim(),
    decisionDate: values.decisionDate,
    lyDoTamDinhChiVuViec: values.reasons,
    legalBasisClause: values.basisClause.trim(),
    ...(content && { legalBasisContent: content }),
    ...(severityChanged && { capDoToiPham: (values.severity || null) as CapDoToiPham | null }),
    ...(occurredChanged && { ngayXayRa: values.occurredOn || null }),
    ...(teamChanged && { assignedTeamId: values.teamId }),
    ...(officerChanged && { custodyOfficerId: values.officerId }),
    ...(values.fileStatusId && { fileStatusId: values.fileStatusId }),
    ...(note && { note }),
    expectedUpdatedAt,
  };
}

function TextField({
  label,
  testId,
  error,
  required,
  children,
}: {
  label: string;
  testId: string;
  error?: string;
  required?: boolean;
  children: (props: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string; 'aria-required'?: true }) => ReactNode;
}) {
  const id = useId();
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div>
      <label className={LABEL_BASE} htmlFor={id}>
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      {children({
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': errorId,
        'aria-required': required || undefined,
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

export interface SuspendIncidentDialogProps {
  incidentId: string;
  /**
   * The incident's `updatedAt` as the screen that opened the dialog read it: a change made since is refused with 409
   * (BR-20). Left out, the stamp of the incident as the dialog reads it.
   */
  expectedUpdatedAt?: string | null;
  /** Closes the dialog: the close button, Escape, and the notice's Close. */
  onClose: () => void;
  /** "Huỷ": back to where the dialog was opened from; `onClose` when left out. */
  onCancel?: () => void;
  /** The incident is suspended (the notice stays open until the person closes it). */
  onSuspended?: (response: SuspendIncidentResponse) => void;
  /** The incident changed meanwhile and the dialog read it again: the screen behind is out of date too. */
  onReload?: (newer: Pick<IncidentForSuspension, 'status' | 'updatedAt'>) => void;
}

export function SuspendIncidentDialog({
  incidentId,
  expectedUpdatedAt,
  onClose,
  onCancel,
  onSuspended,
  onReload,
}: SuspendIncidentDialogProps) {
  const titleId = useId();
  const queryClient = useQueryClient();
  const canOpenRegister = useCanOpenRegister(StayRegisterKind.SUSPENSION);
  const { options: reasonCatalog } = useCatalog(SUSPENSION_REASONS);
  const fileStatuses = useStayDirectory(STAY_FORM_DIRECTORY.FILE_STATUS, StayRecordKind.INCIDENT);
  const incidentQ = useQuery({
    queryKey: ['incidents', incidentId, 'for-suspension'],
    queryFn: async () => {
      const res = await api.get<{ data: IncidentForSuspension }>(`/incidents/${encodeURIComponent(incidentId)}`);
      return res.data.data;
    },
    retry: false,
    staleTime: 0,
    // The cells are filled once from the first answer: an earlier opening's copy must not be that answer.
    gcTime: 0,
  });
  const choicesQ = useQuery({
    queryKey: ['incidents', incidentId, 'suspension-choices'],
    queryFn: async () => {
      const res = await api.get<SuspensionChoices>(
        `/incidents/${encodeURIComponent(incidentId)}/suspension-choices`,
      );
      return res.data;
    },
    retry: false,
    staleTime: 0,
  });
  const incident = incidentQ.data;

  const [values, setValues] = useState<Values | null>(null);
  // The reading of the incident the cells stand on. A later one (a refetch of the app's own) replaces it only through
  // "Tải lại", so what is judged and sent is never compared with a record the person has not seen.
  const [filledFrom, setFilledFrom] = useState<IncidentForSuspension | null>(null);
  const [reloaded, setReloaded] = useState(false);
  const [cellErrors, setCellErrors] = useState<CellErrors>({});
  const [failure, setFailure] = useState<StayExplainedError | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<SuspendIncidentResponse['stayEntry'] | null>(null);
  const sending = useRef(false);
  const numberRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pressedOnBackdrop = useRef(false);
  // "Tải lại" may answer after the dialog was closed: nothing is told to anybody then.
  const onScreen = useRef(true);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
    };
  }, []);

  // Filled from the incident once, when it is read: a later read never overwrites what the person typed.
  useEffect(() => {
    if (incident && values === null) {
      setValues(initialValues(incident));
      setFilledFrom(incident);
    }
  }, [incident, values]);
  const ready = filledFrom !== null && values !== null;
  // "Đã thay đổi" and read again: it may no longer be an incident that can be suspended.
  const noLongerSuspendable = reloaded && filledFrom !== null && !canSuspendIncident(filledFrom);
  useEffect(() => {
    if (ready) numberRef.current?.focus();
  }, [ready]);

  const { container: cellsRef, reveal } = useRevealRefusal();
  /** Something typed that is not saved: no way out takes it without asking. */
  const unsaved = !done && filledFrom !== null && values !== null && hasTyped(values, filledFrom);
  useLeaveGuard(unsaved, T.discardConfirm);
  // Opened over a list by a provider that outlives the page: it goes when the page does.
  const { pathname } = useLocation();
  const openedOn = useRef(pathname);
  useEffect(() => {
    if (pathname !== openedOn.current) onClose();
  }, [pathname, onClose]);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((prev) => (prev ? { ...prev, [key]: value } : prev));
    if (key in cellErrors) setCellErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const save = async () => {
    if (!filledFrom || !values || sending.current) return;
    const found = checkValues(values, filledFrom);
    setCellErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) {
      reveal();
      return;
    }
    sending.current = true;
    setSaving(true);
    try {
      const res = await api.patch<SuspendIncidentResponse>(
        `/incidents/${encodeURIComponent(incidentId)}/status`,
        bodyOf(values, filledFrom, reloaded ? filledFrom.updatedAt : (expectedUpdatedAt ?? filledFrom.updatedAt)),
      );
      setDone(res.data.stayEntry);
      // The register has a new entry: its lists are read again wherever they are shown.
      void queryClient.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
      onSuspended?.(res.data);
    } catch (error) {
      const explained = explainStayError(error);
      const named: CellErrors = {};
      for (const detail of explained.details) {
        const cell = typeof detail.field === 'string' ? CELL_OF_SERVER_FIELD[detail.field] : undefined;
        if (cell) named[cell] = explained.message;
      }
      if (Object.keys(named).length > 0) {
        setCellErrors(named);
        reveal();
      } else setFailure(explained);
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  const reload = async () => {
    if (!filledFrom) return;
    const [read] = await Promise.all([incidentQ.refetch(), choicesQ.refetch()]);
    if (!onScreen.current) return;
    const newer = read.data;
    if (read.isError || !newer) {
      setFailure((prev) => prev && { ...prev, message: T.reloadFailed });
      return;
    }
    setValues((prev) => prev && onNewerRecord(prev, filledFrom, newer));
    setFilledFrom(newer);
    setReloaded(true);
    setCellErrors({});
    setFailure(null);
    onReload?.(newer);
  };

  /** Every way out before the suspension is saved: typed data is asked about first. */
  const leave = (way: () => void = onClose) => {
    if (saving) return;
    if (unsaved && !window.confirm(T.discardConfirm)) return;
    way();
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

  const reasonOptions = reasonCatalog.map((option) => ({ value: option.code, label: option.label }));
  // Without the list of choices (not read, or not of its shape), the defaults alone: still a suspension that can be saved.
  const choices =
    choicesQ.data && Array.isArray(choicesQ.data.units) && Array.isArray(choicesQ.data.officers)
      ? choicesQ.data
      : undefined;
  const unitOptions: FKOption[] = choices
    ? choices.units.map((unit) => ({ value: unit.id, label: unit.name }))
    : incident?.assignedTeamId
      ? [{ value: incident.assignedTeamId, label: T.teamOfRecord }]
      : [];
  const officerOptions: FKOption[] = choices
    ? choices.officers.map((officer) => ({ value: officer.id, label: hoTen(officer) }))
    : incident?.investigatorId
      ? [{ value: incident.investigatorId, label: hoTen(incident.investigator) || incident.investigatorId }]
      : [];

  return (
    <div
      data-testid="suspend-incident-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      // A click on the backdrop itself, not a drag that started in a cell and ended outside the panel.
      onMouseDown={(event) => {
        pressedOnBackdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (pressedOnBackdrop.current && event.target === event.currentTarget) leave();
      }}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4"
    >
      <div ref={panelRef} className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-lg bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <h2 id={titleId} className="text-lg font-semibold text-slate-900">
            {T.title}
          </h2>
          <button
            type="button"
            data-testid="btn-suspend-x"
            onClick={() => leave()}
            disabled={saving}
            className={`rounded p-1 hover:bg-slate-100 ${A11Y_FOCUS_RING}`}
            aria-label={T.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div ref={cellsRef} className="overflow-y-auto px-6 py-4">
          {done ? (
            <div
              role="status"
              data-testid="suspend-done"
              className="flex items-start gap-2 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <div className="space-y-1">
                <p className="font-medium">{T.done(done.code)}</p>
                {canOpenRegister && (
                  <Link
                    to={STAY_PATHS[StayRegisterKind.SUSPENSION].view(done.id)}
                    data-testid="suspend-entry-link"
                    onClick={onClose}
                    className="font-medium text-blue-700 hover:underline"
                  >
                    {T.openEntry(done.code)}
                  </Link>
                )}
              </div>
            </div>
          ) : incidentQ.isError && !ready ? (
            <div role="alert" data-testid="suspend-load-failed" className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <p>{T.loadFailed}</p>
              <button
                type="button"
                data-testid="btn-suspend-retry"
                onClick={() => void incidentQ.refetch()}
                className={`mt-2 ${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING}`}
              >
                {T.retry}
              </button>
            </div>
          ) : !filledFrom || !values ? (
            <p className="flex items-center gap-2 text-sm text-slate-600" role="status">
              <Loader2 className="h-4 w-4 animate-spin" />
              {T.loading}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <TextField label={T.fields.decisionNumber} testId="suspend-decision-number" error={cellErrors.decisionNumber} required>
                {(aria) => (
                  <input
                    {...aria}
                    ref={numberRef}
                    data-testid="suspend-decision-number"
                    className={getInputClass(Boolean(cellErrors.decisionNumber))}
                    value={values.decisionNumber}
                    onChange={(e) => set('decisionNumber', e.target.value)}
                    disabled={saving}
                  />
                )}
              </TextField>
              <TextField label={T.fields.decisionDate} testId="suspend-decision-date" error={cellErrors.decisionDate} required>
                {(aria) => (
                  <input
                    {...aria}
                    type="date"
                    data-testid="suspend-decision-date"
                    className={getInputClass(Boolean(cellErrors.decisionDate))}
                    value={values.decisionDate}
                    max={today()}
                    onChange={(e) => set('decisionDate', e.target.value)}
                    disabled={saving}
                  />
                )}
              </TextField>
              <div className="md:col-span-2" data-testid="suspend-reasons-field">
                <MultiFKSelect
                  label={T.fields.reasons}
                  required
                  values={values.reasons}
                  onChange={(next) => set('reasons', next)}
                  options={reasonOptions}
                  error={cellErrors.reasons}
                  disabled={saving}
                  testId="suspend-reasons"
                />
              </div>
              <div className="md:col-span-2">
                <TextField label={T.fields.legalBasisClause} testId="suspend-basis-clause" error={cellErrors.basisClause} required>
                  {(aria) => (
                    <input
                      {...aria}
                      data-testid="suspend-basis-clause"
                      className={getInputClass(Boolean(cellErrors.basisClause))}
                      value={values.basisClause}
                      onChange={(e) => set('basisClause', e.target.value)}
                      maxLength={500}
                      disabled={saving}
                    />
                  )}
                </TextField>
              </div>
              <div className="md:col-span-2">
                <TextField label={T.fields.legalBasisContent} testId="suspend-basis-content" error={cellErrors.basisContent}>
                  {(aria) => (
                    <textarea
                      {...aria}
                      data-testid="suspend-basis-content"
                      className={TEXTAREA_BASE}
                      rows={3}
                      value={values.basisContent}
                      onChange={(e) => set('basisContent', e.target.value)}
                      maxLength={5000}
                      disabled={saving}
                    />
                  )}
                </TextField>
              </div>

              <FKSelect
                label={T.fields.severity}
                value={values.severity}
                onChange={(next) => set('severity', next)}
                options={CAP_DO_TOI_PHAM_OPTIONS}
                placeholder={T.severityNone}
                disabled={saving}
                testId="suspend-severity"
              />
              <TextField label={T.fields.occurredOn} testId="suspend-occurred-on" error={cellErrors.occurredOn}>
                {(aria) => (
                  <input
                    {...aria}
                    type="date"
                    data-testid="suspend-occurred-on"
                    className={getInputClass(Boolean(cellErrors.occurredOn))}
                    value={values.occurredOn}
                    max={today()}
                    onChange={(e) => set('occurredOn', e.target.value)}
                    disabled={saving}
                  />
                )}
              </TextField>
              <div className="md:col-span-2">
                <LimitationPreview
                  severity={values.severity as CapDoToiPham | ''}
                  occurredOn={values.occurredOn}
                  receivedOn={toDateInput(filledFrom.ngayTiepNhanNguonTin)}
                />
                <PreviousManualLimitationHint register={StayRegisterKind.SUSPENSION} incidentId={incidentId} />
              </div>
              <p className="text-xs text-slate-500 md:col-span-2">{T.recordCellsHint}</p>

              <FKSelect
                label={T.fields.custodyTeam}
                value={values.teamId}
                // Emptied, the unit goes back to the default: the team holding the incident.
                onChange={(next) => set('teamId', next || (filledFrom.assignedTeamId ?? ''))}
                options={unitOptions}
                placeholder={filledFrom.assignedTeamId ? T.pick : T.noTeam}
                loading={choicesQ.isLoading}
                error={cellErrors.teamId}
                disabled={saving}
                testId="suspend-custody-team"
              />
              <FKSelect
                label={T.fields.custodyOfficer}
                value={values.officerId}
                onChange={(next) => set('officerId', next || (filledFrom.investigatorId ?? ''))}
                options={officerOptions}
                placeholder={filledFrom.investigatorId ? T.pick : T.noOfficer}
                loading={choicesQ.isLoading}
                error={cellErrors.officerId}
                disabled={saving}
                testId="suspend-custody-officer"
              />
              <p className="text-xs text-slate-500 md:col-span-2" data-testid="suspend-custody-hint">
                {choicesQ.isError ? T.choicesFailed : T.custodyHint}
              </p>
              <div className="md:col-span-2">
                <FKSelect
                  label={T.fields.fileStatus}
                  value={values.fileStatusId}
                  onChange={(next) => set('fileStatusId', next)}
                  options={fileStatuses.options}
                  placeholder={T.pick}
                  loading={fileStatuses.isLoading}
                  error={cellErrors.fileStatusId}
                  disabled={saving}
                  testId="suspend-file-status"
                />
              </div>

              <div className="md:col-span-2">
                <TextField label={T.fields.note} testId="suspend-note">
                  {(aria) => (
                    <textarea
                      {...aria}
                      data-testid="suspend-note"
                      className={TEXTAREA_BASE}
                      rows={2}
                      value={values.note}
                      onChange={(e) => set('note', e.target.value)}
                      disabled={saving}
                    />
                  )}
                </TextField>
              </div>
            </div>
          )}
        </div>

        {!done && (failure || noLongerSuspendable) && (
          <div className={MODAL_NOTICE}>
            {failure && (
              <div role="alert" data-testid="suspend-error" className="flex items-start gap-2 rounded bg-red-50 px-3 py-2 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <div className="space-y-1">
                  <p>{failure.message}</p>
                  <ExistingEntry failure={failure} canOpen={canOpenRegister} onOpen={onClose} />
                  {failure.conflict && (
                    <button
                      type="button"
                      data-testid="btn-suspend-reload"
                      className={`${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING}`}
                      onClick={() => void reload()}
                      disabled={incidentQ.isFetching}
                    >
                      {T.reload}
                    </button>
                  )}
                </div>
              </div>
            )}
            {noLongerSuspendable && filledFrom && (
              <p role="alert" data-testid="suspend-no-longer" className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-800">
                {whyNotNow(filledFrom)}
              </p>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-4">
          {done ? (
            <button
              type="button"
              data-testid="btn-suspend-close"
              className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING}`}
              onClick={onClose}
            >
              {T.close}
            </button>
          ) : (
            <>
              <button
                type="button"
                data-testid="btn-suspend-cancel"
                className={`${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING}`}
                onClick={() => leave(onCancel ?? onClose)}
                disabled={saving}
              >
                {T.cancel}
              </button>
              {ready && !noLongerSuspendable && (
                <button
                  type="button"
                  data-testid="btn-suspend-save"
                  className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING}`}
                  onClick={() => void save()}
                  disabled={saving}
                >
                  {saving ? T.saving : T.save}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** "Đã có bản ghi" (AC-25): the entry that holds the incident, as a link for a reader of the register, else its code. */
function ExistingEntry({
  failure,
  canOpen,
  onOpen,
}: {
  failure: StayExplainedError;
  canOpen: boolean;
  onOpen: () => void;
}) {
  if (failure.code !== 'STAY_RECORD_ALREADY_IN_REGISTER') return null;
  const holder = failure.details.find((detail) => typeof detail.code === 'string');
  if (!holder) return null;
  const code = holder.code as string;
  if (canOpen && typeof holder.entryId === 'string') {
    return (
      <Link
        to={STAY_PATHS[StayRegisterKind.SUSPENSION].view(holder.entryId)}
        data-testid="suspend-existing-entry-link"
        // The record is in the register already: what was typed cannot be saved, so this way out is not asked about.
        data-leaves-freely
        onClick={onOpen}
        className="font-medium text-blue-700 hover:underline"
      >
        {T.openEntry(code)}
      </Link>
    );
  }
  return <p>{T.entryCode(code)}</p>;
}
