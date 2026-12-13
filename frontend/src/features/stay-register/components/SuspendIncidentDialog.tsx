/**
 * S-10, "Tạm đình chỉ Vụ việc" (L1): the dialog that suspends an incident through `PATCH /incidents/:id/status`, the
 * door that opens the register entry in the same transaction (BR-03). It does not depend on the register's switch
 * (BR-26): only the link to the entry does (BR-39).
 *
 * What the incident holds is shown as it is (its class and offence date are the incident's own cells, read by the
 * register); the custody unit and officer are the defaults the door takes: the team holding the incident and its
 * investigator. The decision, a reason and the basis are required HERE, although the older API does not require the
 * basis (AC-23). An earlier decision stored on the incident is never offered: it belongs to the earlier suspension.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { formatVNDate, toDateInput, today } from '@/lib/dates';
import { hoTen, type NguoiDungCoTen } from '@/lib/hoTen';
import { useCatalog } from '@/hooks/useCatalog';
import { MultiFKSelect } from '@/components/MultiFKSelect';
import {
  A11Y_FOCUS_RING,
  BTN_OUTLINE_SLATE,
  BTN_PRIMARY,
  FIELD_ERROR_TEXT,
  LABEL_BASE,
  TEXTAREA_BASE,
  getInputClass,
} from '@/constants/styles';
import { CAP_DO_TOI_PHAM_LABEL } from '@/shared/enums/status-labels';
import { CapDoToiPham, IncidentStatus, StayRegisterKind } from '@/shared/enums/generated';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { explainStayError, type StayExplainedError } from '../errors';
import { STAY_PATHS } from '../menu';
import { useCanOpenRegister } from '../useRegisterLink';

const T = L.suspendIncident;
const SUSPENSION_REASONS = 'LY_DO_TAM_DINH_CHI_VU_VIEC';
/** The longest decision number the register keeps (`DECISION_NUMBER_MAX_LENGTH` of `stay-entry.rules.ts`). */
const DECISION_NUMBER_MAX_LENGTH = 50;

/** The cells of the incident the dialog reads (`GET /incidents/:id`). */
interface IncidentForSuspension {
  id: string;
  updatedAt: string;
  ngayTiepNhanNguonTin?: string | null;
  ngayXayRa?: string | null;
  capDoToiPham?: CapDoToiPham | null;
  assignedTeamId?: string | null;
  investigator?: NguoiDungCoTen | null;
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

type Cell = 'decisionNumber' | 'decisionDate' | 'reasons' | 'basisClause' | 'basisContent';
type CellErrors = Partial<Record<Cell, string>>;

/** The cells the server names in `details[].field`, as the cells of this dialog. */
const CELL_OF_SERVER_FIELD: Record<string, Cell> = {
  decisionNumber: 'decisionNumber',
  decisionDate: 'decisionDate',
  reasonCodes: 'reasons',
  legalBasisClause: 'basisClause',
  legalBasisContent: 'basisContent',
};

interface Values {
  decisionNumber: string;
  decisionDate: string;
  reasons: string[];
  basisClause: string;
  basisContent: string;
  note: string;
}

const EMPTY: Values = {
  decisionNumber: '',
  decisionDate: '',
  reasons: [],
  basisClause: '',
  basisContent: '',
  note: '',
};

/** The refusals the dialog gives before sending (the server checks the same again). */
function checkValues(values: Values, receivedOn: string): CellErrors {
  const found: CellErrors = {};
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
  return found;
}

function bodyOf(values: Values, expectedUpdatedAt: string) {
  const content = values.basisContent.trim();
  const note = values.note.trim();
  return {
    status: IncidentStatus.TAM_DINH_CHI,
    decisionNumber: values.decisionNumber.trim(),
    decisionDate: values.decisionDate,
    lyDoTamDinhChiVuViec: values.reasons,
    legalBasisClause: values.basisClause.trim(),
    ...(content && { legalBasisContent: content }),
    ...(note && { note }),
    expectedUpdatedAt,
  };
}

/** The team holding the incident, by name when the list of teams can be read. */
function useTeamName(teamId: string | null | undefined): string | null {
  const teams = useQuery({
    queryKey: ['teams', 'options', 'by-id'],
    queryFn: async () => {
      const res = await api.get('/teams/options');
      const rows: { id: string; name: string }[] = Array.isArray(res.data) ? res.data : (res.data?.data ?? []);
      return rows;
    },
    enabled: Boolean(teamId),
    retry: false,
    staleTime: 10 * 60 * 1000,
  });
  if (!teamId) return null;
  return teams.data?.find((team) => team.id === teamId)?.name ?? T.teamOfRecord;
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

/** A value taken from the incident: read, not typed. */
function FromRecord({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <div>
      <span className={LABEL_BASE}>{label}</span>
      <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800" data-testid={testId}>
        {children}
      </p>
    </div>
  );
}

export interface SuspendIncidentDialogProps {
  incidentId: string;
  /**
   * The incident's `updatedAt` as the screen that opened the dialog read it: a change made since is refused with 409
   * (BR-20). Left out, the stamp of the incident as the dialog reads it.
   */
  expectedUpdatedAt?: string | null;
  onClose: () => void;
  /** The incident is suspended (the notice stays open until the person closes it). */
  onSuspended?: (response: SuspendIncidentResponse) => void;
}

export function SuspendIncidentDialog({ incidentId, expectedUpdatedAt, onClose, onSuspended }: SuspendIncidentDialogProps) {
  const titleId = useId();
  const canOpenRegister = useCanOpenRegister(StayRegisterKind.SUSPENSION);
  const { options: reasonCatalog } = useCatalog(SUSPENSION_REASONS);
  const incidentQ = useQuery({
    queryKey: ['incidents', incidentId, 'for-suspension'],
    queryFn: async () => {
      const res = await api.get<{ data: IncidentForSuspension }>(`/incidents/${encodeURIComponent(incidentId)}`);
      return res.data.data;
    },
    retry: false,
    staleTime: 0,
  });
  const incident = incidentQ.data;
  const teamName = useTeamName(incident?.assignedTeamId);

  const [values, setValues] = useState<Values>(EMPTY);
  const [cellErrors, setCellErrors] = useState<CellErrors>({});
  const [failure, setFailure] = useState<StayExplainedError | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<SuspendIncidentResponse['stayEntry'] | null>(null);
  const sending = useRef(false);
  const numberRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (incident) numberRef.current?.focus();
  }, [incident]);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (key in cellErrors) setCellErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const save = async () => {
    if (!incident || sending.current) return;
    const found = checkValues(values, toDateInput(incident.ngayTiepNhanNguonTin));
    setCellErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) return;
    sending.current = true;
    setSaving(true);
    try {
      const res = await api.patch<SuspendIncidentResponse>(
        `/incidents/${encodeURIComponent(incidentId)}/status`,
        bodyOf(values, expectedUpdatedAt ?? incident.updatedAt),
      );
      setDone(res.data.stayEntry);
      onSuspended?.(res.data);
    } catch (error) {
      const explained = explainStayError(error);
      const named: CellErrors = {};
      for (const detail of explained.details) {
        const cell = typeof detail.field === 'string' ? CELL_OF_SERVER_FIELD[detail.field] : undefined;
        if (cell) named[cell] = explained.message;
      }
      if (Object.keys(named).length > 0) setCellErrors(named);
      else setFailure(explained);
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  const reasonOptions = reasonCatalog.map((option) => ({ value: option.code, label: option.label }));
  const officer = hoTen(incident?.investigator);

  return (
    <div
      data-testid="suspend-incident-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-lg bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <h2 id={titleId} className="text-lg font-semibold text-slate-900">
            {T.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className={`rounded p-1 hover:bg-slate-100 ${A11Y_FOCUS_RING}`}
            aria-label={T.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-4">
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
                    className="font-medium text-blue-700 hover:underline"
                  >
                    {T.openEntry(done.code)}
                  </Link>
                )}
              </div>
            </div>
          ) : incidentQ.isError ? (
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
          ) : !incident ? (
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
                  label={`${T.fields.reasons} *`}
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

              <FromRecord label={T.fields.severity} testId="suspend-severity">
                {incident.capDoToiPham ? CAP_DO_TOI_PHAM_LABEL[incident.capDoToiPham] : T.notSet}
              </FromRecord>
              <FromRecord label={T.fields.occurredOn} testId="suspend-occurred-on">
                {incident.ngayXayRa ? formatVNDate(incident.ngayXayRa) : T.notSet}
              </FromRecord>
              <p className="text-xs text-slate-500 md:col-span-2">{T.fromRecord}</p>
              <FromRecord label={T.fields.custodyTeam} testId="suspend-custody-team">
                {teamName ?? T.noTeam}
              </FromRecord>
              <FromRecord label={T.fields.custodyOfficer} testId="suspend-custody-officer">
                {officer || T.noOfficer}
              </FromRecord>
              <p className="text-xs text-slate-500 md:col-span-2">{T.custodyDefault}</p>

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

              {failure && (
                <div
                  role="alert"
                  data-testid="suspend-error"
                  className="flex items-start gap-2 rounded bg-red-50 px-3 py-2 text-sm text-red-700 md:col-span-2"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                  <div className="space-y-1">
                    <p>{failure.message}</p>
                    <ExistingEntry failure={failure} canOpen={canOpenRegister} />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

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
                onClick={onClose}
                disabled={saving}
              >
                {T.cancel}
              </button>
              {incident && (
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
function ExistingEntry({ failure, canOpen }: { failure: StayExplainedError; canOpen: boolean }) {
  if (failure.code !== 'STAY_RECORD_ALREADY_IN_REGISTER') return null;
  const holder = failure.details.find((detail) => typeof detail.code === 'string');
  if (!holder) return null;
  const code = holder.code as string;
  if (canOpen && typeof holder.entryId === 'string') {
    return (
      <Link
        to={STAY_PATHS[StayRegisterKind.SUSPENSION].view(holder.entryId)}
        data-testid="suspend-existing-entry-link"
        className="font-medium text-blue-700 hover:underline"
      >
        {T.openEntry(code)}
      </Link>
    );
  }
  return <p>{T.entryCode(code)}</p>;
}
