/**
 * /so-tam-dinh-chi/new · /so-tam-dinh-chi/:id (read) · /so-tam-dinh-chi/:id/edit — and the same three under
 * /so-dinh-chi: one entry of a register, typed by hand (S-02, S-04).
 *
 * A new entry has no cell for the record it would come from (AC-18): a record is attached afterwards. Every save carries
 * what makes it safe to repeat: a new entry the request key of this form (a double F2, a resend after the network
 * dropped, creates one entry), an edit the stamp the page read (a 409 offers to load the entry again, AC-20). What the
 * person may do is said by the permissions; the server decides.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, AlertTriangle, Info, Loader2, RotateCcw, Save, Trash2 } from 'lucide-react';
import { CheDoXemProvider } from '@/components/form/CheDoXem';
import { CrimeSelect } from '@/components/CrimeSelect';
import { FKSelect } from '@/components/FKSelect';
import { MultiFKSelect } from '@/components/MultiFKSelect';
import { FormActionBar } from '@/components/shared/FormActionBar';
import { Modal } from '@/components/shared/Modal';
import {
  BTN_DANGER,
  BTN_PRIMARY,
  BTN_SECONDARY,
  FIELD_ERROR_TEXT,
  INPUT_BASE,
  LABEL_BASE,
  LABEL_REQUIRED_MARKER,
  TEXTAREA_BASE,
} from '@/constants/styles';
import { STAY_QUERY_KEYS, stayRegisterApi } from '@/features/stay-register/api';
import { RestoreDialog } from '@/features/stay-register/components/RestoreDialog';
import { explainStayError } from '@/features/stay-register/errors';
import {
  STAY_FORM_REQUIRED,
  STAY_MAX_LENGTH,
  STAY_REASON_CATALOG,
  changedFields,
  createSignature,
  duplicateOf,
  emptyStayForm,
  fieldErrorsOf,
  formFromEntry,
  isShown,
  listSearchFor,
  missingRequired,
  stayListSearchKey,
  stayResourceOf,
  toCreateInput,
  type StayFormField,
  type StayFormState,
  type StayListHandoff,
  type StayTextField,
} from '@/features/stay-register/formModel';
import { STAY_PATHS } from '@/features/stay-register/menu';
import type { StayEntryDetail } from '@/features/stay-register/types';
import { STAY_FORM_DIRECTORY, useStayDirectory, useStayTeams } from '@/features/stay-register/useStayChoices';
import { useCatalog } from '@/hooks/useCatalog';
import { useFormErrorNavigation } from '@/hooks/useFormErrorNavigation';
import { useFormShortcuts } from '@/hooks/useFormShortcuts';
import { useOfficerOptions } from '@/hooks/useOfficerOptions';
import { usePermission } from '@/hooks/usePermission';
import { useDauHieuDangSua } from '@/lib/cap-nhat/formDoDang';
import { hoTen } from '@/lib/hoTen';
import { randomUUID } from '@/lib/uuid';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayEntryStatus, StayRecordKind, StayRegisterKind, StaySource } from '@/shared/enums/generated';
import { CAP_DO_TOI_PHAM_OPTIONS } from '@/shared/enums/status-labels';
import { authStore } from '@/stores/auth.store';

export type StayFormMode = 'create' | 'view' | 'edit';

const F = L.form.fields;

/** The order of the cells on the screen: the summary of errors lists them in it. */
const FIELD_ORDER: readonly StayFormField[] = [
  'recordKind',
  'crimeId',
  'crimeAbbreviation',
  'content',
  'receivedOn',
  'occurredOn',
  'severity',
  'assignmentDecisionNumber',
  'assignmentDecisionDate',
  'prosecutionDecisionNumber',
  'prosecutionDecisionDate',
  'decisionNumber',
  'decisionDate',
  'reasonCodes',
  'legalBasisClause',
  'legalBasisContent',
  'fileStatusId',
  'resolutionResultId',
  'assignedTeamId',
  'custodyOfficerId',
  'note',
];

function labelOf(field: StayFormField, register: StayRegisterKind): string {
  switch (field) {
    case 'crimeId':
      return F.crime;
    case 'decisionNumber':
      return F.decisionNumber[register];
    case 'decisionDate':
      return F.decisionDate[register];
    case 'fileStatusId':
      return F.fileStatus;
    case 'resolutionResultId':
      return F.resolutionResult;
    case 'assignedTeamId':
      return F.assignedTeam;
    case 'custodyOfficerId':
      return F.custodyOfficer;
    default:
      return F[field];
  }
}

const REQUIRED: ReadonlySet<StayFormField> = new Set(STAY_FORM_REQUIRED);
const KIND_OPTIONS = [StayRecordKind.INCIDENT, StayRecordKind.CASE].map((value) => ({ value, label: L.list.kinds[value] }));
/** Only an entry typed by hand or imported, never attached to a record, still in force can be deleted (BR-19). */
const DELETABLE_SOURCES: ReadonlySet<StaySource> = new Set([StaySource.MANUAL, StaySource.EXCEL]);

type Errors = Partial<Record<StayFormField, string>>;
type Banner = { kind: 'error' | 'conflict'; text: string } | null;
type Duplicate = { entryId: string | null; code: string | null };
type Option = { value: string; label: string };

/** The stored value of a cell put among the options when they no longer offer it, named as the entry names it. */
function withStored(options: Option[], stored: string, label: string | null | undefined): Option[] {
  if (!stored || options.some((o) => o.value === stored)) return options;
  return [{ value: stored, label: label || stored }, ...options];
}

/** The list address the form goes back to: the one the list last had, on the tab of `kind`. */
function listAddress(register: StayRegisterKind, kind: StayRecordKind | '', firstPage = false): string {
  const list = STAY_PATHS[register].list;
  if (register !== StayRegisterKind.SUSPENSION) return list;
  return list + listSearchFor(sessionStorage.getItem(stayListSearchKey(register)) ?? '', kind, { firstPage });
}

/** A cell typed into (text, day, long text): a label with its * and the error right under it. */
function Cell({ field, label, required, error, children }: { field: StayFormField; label: string; required: boolean; error?: string; children: ReactNode }) {
  return (
    <div data-testid={`stay-field-${field}`}>
      <label className="block">
        <span className={LABEL_BASE}>
          {label}
          {required && <span className={LABEL_REQUIRED_MARKER}> *</span>}
        </span>
        {children}
      </label>
      {error && <p className={FIELD_ERROR_TEXT}>{error}</p>}
    </div>
  );
}

interface FormProps {
  register: StayRegisterKind;
  mode: StayFormMode;
  detail: StayEntryDetail | null;
  reload: () => void;
}

function StayEntryForm({ register, mode, detail, reload }: FormProps) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const paths = STAY_PATHS[register];
  const isNew = detail === null;
  const editing = mode !== 'view';
  const resource = stayResourceOf(register);
  const { permissions } = usePermission();
  // Unknown until the profile is loaded: shown, the server still refuses.
  const may = (action: 'edit' | 'delete' | 'restore') => permissions === null || permissions.includes(`${action}:${resource}`);
  // BR-05, AC-40: a restored entry keeps every cell but the note (the server refuses the others).
  const restored = detail?.status === StayEntryStatus.RESTORED;
  const editable = (field: StayFormField) => editing && (!restored || field === 'note');

  const teams = useStayTeams();
  /** The person's own unit, when the list of custody units offers it: never a default the select cannot show. */
  const defaultTeam = (): string | undefined => {
    const user = authStore.getUser() as { primaryTeam?: { teamId: string } | null } | null;
    const own = user?.primaryTeam?.teamId;
    return own && (teams.data ?? []).some((t) => t.value === own) ? own : undefined;
  };
  const blankForm = () => emptyStayForm(register, { assignedTeamId: defaultTeam() });
  const [start, setStart] = useState<StayFormState>(() => (detail ? formFromEntry(detail) : blankForm()));
  const [form, setForm] = useState<StayFormState>(start);
  const [errors, setErrors] = useState<Errors>({});
  const [banner, setBanner] = useState<Banner>(null);
  const [duplicate, setDuplicate] = useState<Duplicate | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  // Set once the dialog restored the entry: closing it reads the entry again, now read-only (S-06 "ở lại bản ghi").
  const restoredHere = useRef(false);
  const [busy, setBusy] = useState(false);
  // One key for the saves of one new entry: the server answers a repeat with the entry the first one created. F8 (a new
  // entry) takes a new key. `sentUnderKey` holds every version of the data sent under the key that may have been stored
  // (a refusal known to store nothing is taken out): a repeat is a success only when all of them are the data now sent,
  // otherwise it is said, never reported as saved.
  const [requestKey, setRequestKey] = useState(randomUUID);
  const sentUnderKey = useRef(new Set<string>());
  const [replayed, setReplayed] = useState<{ id: string; code: string } | null>(null);
  const dirty = editing && JSON.stringify(form) !== JSON.stringify(start);
  const set = <K extends StayFormField>(key: K, value: StayFormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const officers = useOfficerOptions();
  // The list of units arrives after the form opens: the default unit is set then, as part of the blank form (so it is
  // no change to ask about on leaving), unless a unit was chosen meanwhile.
  const ownTeam = isNew ? defaultTeam() : undefined;
  useEffect(() => {
    if (!ownTeam) return;
    setStart((s) => (s.assignedTeamId ? s : { ...s, assignedTeamId: ownTeam }));
    setForm((f) => (f.assignedTeamId ? f : { ...f, assignedTeamId: ownTeam }));
  }, [ownTeam]);
  const fileStatuses = useStayDirectory(STAY_FORM_DIRECTORY.FILE_STATUS, form.recordKind);
  const results = useStayDirectory(STAY_FORM_DIRECTORY.RESOLUTION_RESULT, form.recordKind);
  // A legal catalogue, built in: before a kind is chosen the cell is hidden, so either will do.
  const reasons = useCatalog(STAY_REASON_CATALOG[form.recordKind || StayRecordKind.INCIDENT]);

  const canEdit = !!detail && may('edit');
  const canDelete =
    !!detail &&
    may('delete') &&
    DELETABLE_SOURCES.has(detail.source) &&
    !detail.everLinked &&
    detail.status === StayEntryStatus.ACTIVE &&
    !detail.archivedAt;
  // S-06 here restores an entry linked to an incident, still in force; restoring changes the incident too (section 2:
  // "restore + sửa được hồ sơ gốc").
  const canRestore =
    !!detail &&
    mode === 'view' &&
    register === StayRegisterKind.SUSPENSION &&
    detail.recordKind === StayRecordKind.INCIDENT &&
    !!detail.incidentId &&
    detail.status === StayEntryStatus.ACTIVE &&
    !detail.archivedAt &&
    may('restore') &&
    (permissions === null || permissions.includes('edit:Incident'));

  const errorFields = FIELD_ORDER.filter((field) => errors[field]);
  const { focusField, handleFormKeyDown } = useFormErrorNavigation(() => errorFields.map((field) => `stay-${field}`));

  /** Back to the list where it was (tags, page), on the tab of the entry's kind; after a save on its page 1. */
  const toList = (state?: StayListHandoff) => {
    const kind = form.recordKind || detail?.recordKind || '';
    navigate(listAddress(register, kind, !!state?.stayEntrySaved), state ? { state } : undefined);
  };

  // One save at a time. A ref, not the `busy` state: two F2 of one frame both see the old state.
  const running = useRef(false);
  const save = async (confirmDuplicate = false) => {
    if (running.current) return;
    const missing = missingRequired(form, detail ? { start, source: detail.source, missingInfo: detail.missingInfo } : null);
    if (missing.length > 0) {
      setBanner(null);
      setErrors(Object.fromEntries(missing.map((field) => [field, L.form.required])));
      focusField(`stay-${missing[0]}`);
      return;
    }
    running.current = true;
    setBusy(true);
    setBanner(null);
    setReplayed(null);
    setErrors({});
    const signature = detail ? null : createSignature(form, register);
    const firstTime = signature !== null && !sentUnderKey.current.has(signature);
    try {
      let saved: { id: string; code: string };
      if (detail) {
        await stayRegisterApi.update(detail.id, changedFields(start, form), detail.updatedAt);
        saved = { id: detail.id, code: detail.code };
      } else {
        sentUnderKey.current.add(signature!);
        const { entry, created } = await stayRegisterApi.create(toCreateInput(form, register, { requestKey, confirmDuplicate }));
        saved = { id: entry.id, code: entry.code };
        if (!created && [...sentUnderKey.current].some((sent) => sent !== signature)) {
          // An earlier save of this key created the entry and its answer was lost; the form now holds other data, which
          // is NOT stored. Said so; the next save is a new entry.
          setReplayed(saved);
          setRequestKey(randomUUID());
          sentUnderKey.current = new Set();
          void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
          return;
        }
      }
      // Away first: invalidating while still here would read the entry again under the person's eyes.
      toList({ stayEntrySaved: saved });
      void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
    } catch (err) {
      const e = explainStayError(err);
      // Refused by a rule (4xx): nothing was stored with this version. No answer, or a server error: it may have been.
      const status = e.status ?? 0;
      if (firstTime && status >= 400 && status < 500) sentUnderKey.current.delete(signature!);
      const same = duplicateOf(e);
      if (same) {
        setDuplicate(same);
        return;
      }
      const onCells = fieldErrorsOf(e);
      const first = FIELD_ORDER.find((field) => onCells[field]);
      if (first) {
        setErrors(onCells);
        focusField(`stay-${first}`);
        return;
      }
      setBanner({ kind: e.conflict ? 'conflict' : 'error', text: e.message });
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const onCancel = () => {
    if (dirty && !window.confirm(L.form.cancelConfirm)) return;
    toList();
  };
  const onReset = () => {
    if (!window.confirm(L.form.resetConfirm)) return;
    setForm(blankForm());
    setErrors({});
    setBanner(null);
    setReplayed(null);
    // Another entry: another key, or a save of it would be answered with the entry the previous key created.
    setRequestKey(randomUUID());
    sentUnderKey.current = new Set();
  };

  useDauHieuDangSua(dirty);
  useFormShortcuts({
    onSave: editing ? () => void save() : undefined,
    onCancel,
    onDelete: () => setDeleting(true),
    canDelete,
    onReset: isNew ? onReset : undefined,
  });

  const saveButton = (at: '' | '-bottom') =>
    editing && (
      <button
        type="button"
        data-testid={`stay-save${at}`}
        className={`${BTN_PRIMARY} flex min-h-[44px] items-center gap-2 disabled:opacity-50`}
        disabled={busy}
        onClick={() => void save()}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
        {busy ? L.form.saving : L.form.save}
      </button>
    );
  const actions = (at: '' | '-bottom') => (
    <>
      {canRestore && (
        <button
          type="button"
          data-testid={`stay-restore${at}`}
          className={`${BTN_SECONDARY} flex items-center gap-2`}
          onClick={() => setRestoring(true)}
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          {L.form.restore}
        </button>
      )}
      {canDelete && (
        <button type="button" data-testid={`stay-delete${at}`} className={`${BTN_DANGER} flex items-center gap-2`} disabled={busy} onClick={() => setDeleting(true)}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          {L.form.delete}
        </button>
      )}
      {saveButton(at)}
    </>
  );
  const editAction = (at: '' | '-bottom') =>
    mode === 'view' && canEdit ? { label: L.form.edit, testId: `stay-edit${at}`, onClick: () => navigate(paths.edit(detail.id)) } : undefined;

  const text = (field: StayTextField, multiline = false) => {
    const props = {
      'data-testid': `stay-${field}`,
      value: form[field],
      readOnly: !editable(field),
      onChange: (e: { target: { value: string } }) => set(field, e.target.value as never),
      'aria-invalid': errors[field] ? true : undefined,
      maxLength: STAY_MAX_LENGTH[field],
    };
    return (
      <Cell field={field} label={labelOf(field, register)} required={REQUIRED.has(field)} error={errors[field]}>
        {multiline ? <textarea rows={3} className={TEXTAREA_BASE} {...props} /> : <input type="text" className={INPUT_BASE} {...props} />}
      </Cell>
    );
  };
  const date = (field: StayTextField) => (
    <Cell field={field} label={labelOf(field, register)} required={REQUIRED.has(field)} error={errors[field]}>
      <input
        type="date"
        data-testid={`stay-${field}`}
        className={`${INPUT_BASE} max-w-[12rem]`}
        value={form[field]}
        readOnly={!editable(field)}
        aria-invalid={errors[field] ? true : undefined}
        onChange={(e) => set(field, e.target.value as never)}
      />
    </Cell>
  );
  const choice = (
    field: StayTextField,
    options: Option[],
    extra: { loading?: boolean; disabled?: boolean; failed?: boolean; retry?: () => void; hint?: string } = {},
  ) => (
    <div data-testid={`stay-field-${field}`}>
      <FKSelect
        testId={`stay-${field}`}
        label={labelOf(field, register)}
        required={REQUIRED.has(field)}
        error={errors[field]}
        value={form[field]}
        options={options}
        loading={extra.loading}
        disabled={extra.disabled || (editing && !editable(field))}
        onChange={(value) => set(field, value as never)}
      />
      {extra.hint && <p className="mt-1 text-xs text-slate-600">{extra.hint}</p>}
      {extra.failed && (
        <p role="alert" data-testid={`stay-${field}-options-failed`} className="mt-1 flex items-center gap-2 text-xs text-red-700">
          {L.form.optionsFailed}
          {extra.retry && (
            <button type="button" className="underline" onClick={extra.retry}>
              {L.form.retry}
            </button>
          )}
        </p>
      )}
    </div>
  );
  /** The option lists, each with the stored value when the list no longer offers it (AC-11 view and edit). */
  const stored = (field: StayTextField) => (form[field] === start[field] ? start[field] : '');
  // Only a stored entry has values of its own to keep showing; a new form offers what the lists offer.
  const teamOptions = detail ? withStored(teams.data ?? [], stored('assignedTeamId'), detail.assignedTeam?.name) : (teams.data ?? []);
  const officerOptions = detail
    ? withStored(officers.data ?? [], stored('custodyOfficerId'), hoTen(detail.custodyOfficer))
    : (officers.data ?? []);
  const fileStatusOptions = detail ? withStored(fileStatuses.options, stored('fileStatusId'), detail.fileStatus?.name) : fileStatuses.options;
  const resultOptions = detail ? withStored(results.options, stored('resolutionResultId'), detail.resolutionResult?.name) : results.options;
  const storedCrime = form.crimeId === start.crimeId && detail?.crime ? L.list.crime(detail.crime.articleNo, detail.crime.name) : undefined;
  const shown = (field: StayFormField) => isShown(field, form.recordKind, register);

  return (
    // Not a form element: the shortcuts are the page's; the key handler is the "next error" shortcut.
    <div data-testid="stay-form" className="space-y-4 p-4 sm:p-6" onKeyDown={handleFormKeyDown}>
      <FormActionBar
        title={L.titles[register][mode]}
        subtitle={detail ? L.form.subtitle(detail.code) : L.form.subtitleNew}
        onBack={onCancel}
        onCancel={onCancel}
        editAction={editAction('')}
        saveAction={actions('')}
      />

      {mode === 'view' && canEdit && (
        <p data-testid="stay-viewing" className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
          {L.form.viewing}
        </p>
      )}
      {editing && restored && (
        <p
          data-testid="stay-restored-note-only"
          className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700"
        >
          <Info className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
          {L.form.restoredNoteOnly}
        </p>
      )}
      {banner?.kind === 'conflict' && (
        <div data-testid="stay-conflict" role="alert" className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden="true" />
          <div className="flex-1">
            <p className="font-semibold">{L.form.changed.title}</p>
            <p>{banner.text}</p>
          </div>
          <button type="button" className={BTN_SECONDARY} onClick={reload}>
            {L.form.changed.reload}
          </button>
        </div>
      )}
      {banner?.kind === 'error' && (
        <div data-testid="stay-error" role="alert" className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden="true" />
          <p className="flex-1">{banner.text}</p>
        </div>
      )}
      {replayed && (
        <div data-testid="stay-replayed" role="alert" className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden="true" />
          <p className="flex-1">{L.form.replayed(replayed.code)}</p>
          <button type="button" className={BTN_SECONDARY} onClick={() => navigate(paths.view(replayed.id))}>
            {L.form.openEntry(replayed.code)}
          </button>
        </div>
      )}
      {errorFields.length > 0 && (
        <div data-testid="stay-errors" role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <p className="font-semibold">{L.form.checkErrors}</p>
          <ul className="list-disc pl-5">
            {errorFields.map((field) => (
              <li key={field}>
                <button type="button" className="text-left underline" onClick={() => focusField(`stay-${field}`)}>
                  {labelOf(field, register)}: {errors[field]}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <CheDoXemProvider xem={!editing}>
        <section aria-labelledby="stay-section-general" className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <h2 id="stay-section-general" className="text-base font-semibold text-slate-800">
            {L.form.sections.general}
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div data-testid="stay-field-recordKind">
              <FKSelect
                testId="stay-recordKind"
                label={F.recordKind}
                required
                error={errors.recordKind}
                value={form.recordKind}
                options={KIND_OPTIONS}
                disabled={!isNew || register === StayRegisterKind.DISCONTINUATION}
                // "Kết quả giải quyết" and the reasons are lists per kind of record: one of the other kind would be refused.
                onChange={(value) =>
                  setForm((f) =>
                    value === f.recordKind ? f : { ...f, recordKind: value as StayRecordKind | '', resolutionResultId: '', reasonCodes: [] },
                  )
                }
              />
            </div>
            <div data-testid="stay-field-crimeId">
              <CrimeSelect
                testId="stay-crimeId"
                label={F.crime}
                required
                error={errors.crimeId}
                value={form.crimeId}
                disabled={editing && !editable('crimeId')}
                currentLabel={storedCrime}
                onChange={(value) => set('crimeId', value)}
                onChangeCrime={(crime) => {
                  if (!crime) return;
                  // The abbreviation follows the article; the gravity is suggested only when the article has one (AC-14).
                  setForm((f) => ({
                    ...f,
                    // An article without an abbreviation leaves the one typed.
                    crimeAbbreviation: crime.abbreviation || f.crimeAbbreviation,
                    severity: crime.defaultSeverity ?? f.severity,
                  }));
                }}
              />
            </div>
            {text('crimeAbbreviation')}
            {choice('severity', CAP_DO_TOI_PHAM_OPTIONS)}
          </div>
          {text('content', true)}
          <div className="grid gap-4 md:grid-cols-2">
            {date('receivedOn')}
            {date('occurredOn')}
            {choice('fileStatusId', fileStatusOptions, {
              loading: fileStatuses.isLoading,
              failed: fileStatuses.isError,
              retry: () => void fileStatuses.refetch(),
            })}
            {choice('resolutionResultId', resultOptions, {
              loading: results.isLoading,
              failed: results.isError,
              retry: () => void results.refetch(),
            })}
            {choice('assignedTeamId', teamOptions, { loading: teams.isLoading, failed: teams.isError, retry: () => void teams.refetch() })}
            {choice('custodyOfficerId', officerOptions, {
              loading: officers.isLoading,
              failed: officers.isError,
              retry: () => void officers.refetch(),
              hint: !form.custodyOfficerId && detail?.custodyOfficerName ? L.form.officerNameOnly(detail.custodyOfficerName) : undefined,
            })}
          </div>
          {text('note', true)}
        </section>

        <section aria-labelledby="stay-section-decision" className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <h2 id="stay-section-decision" className="text-base font-semibold text-slate-800">
            {L.form.sections.decision}
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {shown('assignmentDecisionNumber') && text('assignmentDecisionNumber')}
            {shown('assignmentDecisionDate') && date('assignmentDecisionDate')}
            {shown('prosecutionDecisionNumber') && text('prosecutionDecisionNumber')}
            {shown('prosecutionDecisionDate') && date('prosecutionDecisionDate')}
            {text('decisionNumber')}
            {date('decisionDate')}
            {shown('reasonCodes') && (
              <div className="md:col-span-2" data-testid="stay-field-reasonCodes">
                <MultiFKSelect
                  testId="stay-reasonCodes"
                  label={F.reasonCodes}
                  values={form.reasonCodes}
                  options={reasons.options.map((option) => ({ value: option.code, label: option.label }))}
                  error={errors.reasonCodes}
                  disabled={!editable('reasonCodes')}
                  onChange={(value) => set('reasonCodes', value)}
                />
              </div>
            )}
            {text('legalBasisClause')}
          </div>
          {text('legalBasisContent', true)}
        </section>
      </CheDoXemProvider>

      <FormActionBar actionsOnly testId="form-action-bar-bottom" cancelTestId="form-action-cancel-bottom" onCancel={onCancel} editAction={editAction('-bottom')} saveAction={actions('-bottom')} />

      {duplicate && (
        <Modal
          open
          onClose={() => setDuplicate(null)}
          title={L.form.duplicate.title}
          maxWidth="max-w-md"
          footer={
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={BTN_SECONDARY} onClick={() => setDuplicate(null)}>
                {L.form.duplicate.back}
              </button>
              {duplicate.entryId && (
                <button type="button" className={BTN_SECONDARY} onClick={() => navigate(paths.view(duplicate.entryId!))}>
                  {L.form.duplicate.open}
                </button>
              )}
              <button
                type="button"
                className={BTN_PRIMARY}
                onClick={() => {
                  setDuplicate(null);
                  void save(true);
                }}
              >
                {L.form.duplicate.saveAnyway}
              </button>
            </div>
          }
        >
          <p className="text-sm">{duplicate.code ? L.form.duplicate.message(duplicate.code) : L.form.duplicate.hidden}</p>
        </Modal>
      )}
      {restoring && detail && (
        <RestoreDialog
          entry={detail}
          onClose={() => {
            setRestoring(false);
            // Read again only now: a new stamp starts the form again, which would take the notice away with the dialog.
            if (restoredHere.current) void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
          }}
          onRestored={() => {
            restoredHere.current = true;
          }}
          onReload={() => {
            setRestoring(false);
            reload();
          }}
        />
      )}
      {deleting && detail && (
        <DeleteDialog
          detail={detail}
          onClose={() => setDeleting(false)}
          onReload={() => {
            setDeleting(false);
            reload();
          }}
          onDone={(code) => {
            // Away first, then forget the entry: reading it again here would answer "not found" over the form.
            toList({ stayEntryDeleted: { code } });
            qc.removeQueries({ queryKey: STAY_QUERY_KEYS.detail(detail.id) });
            void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
          }}
        />
      )}
    </div>
  );
}

/** "Xoá": names the entry and what goes with it (AC-70), and deletes with the stamp the count was read with. */
function DeleteDialog({
  detail,
  onClose,
  onDone,
  onReload,
}: {
  detail: StayEntryDetail;
  onClose: () => void;
  onDone: (code: string) => void;
  onReload: () => void;
}) {
  const D = L.form.remove;
  const [error, setError] = useState<{ text: string; conflict: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const impact = useQuery({
    queryKey: [...STAY_QUERY_KEYS.detail(detail.id), 'deletion-impact'],
    queryFn: () => stayRegisterApi.deletionImpact(detail.id),
    staleTime: 0,
    retry: false,
  });
  const go = async () => {
    if (!impact.data) return;
    setBusy(true);
    setError(null);
    try {
      await stayRegisterApi.remove(detail.id, impact.data.updatedAt);
      onDone(impact.data.code);
    } catch (err) {
      const e = explainStayError(err);
      setError({ text: e.message, conflict: e.conflict });
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={D.title}
      maxWidth="max-w-md"
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>
            {D.cancel}
          </button>
          <button type="button" data-testid="stay-delete-confirm" className={BTN_DANGER} disabled={busy || !impact.data} onClick={() => void go()}>
            {D.confirm}
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-sm">
        {impact.data ? (
          <p>{D.message(impact.data.code, impact.data.accusedCount, impact.data.reviewCount)}</p>
        ) : impact.isError ? (
          <p role="alert" className="text-red-700">
            {explainStayError(impact.error).message}
          </p>
        ) : (
          <p className="flex items-center gap-2 text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            {D.counting}
          </p>
        )}
        {error && (
          <div role="alert" className="flex items-center gap-2 text-red-700">
            <p className="flex-1">{error.text}</p>
            {error.conflict && (
              <button type="button" className={BTN_SECONDARY} onClick={onReload}>
                {L.form.changed.reload}
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

export default function StayEntryFormPage({ register, mode }: { register: StayRegisterKind; mode: StayFormMode }) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const reading = mode !== 'create' && !!id;
  const detailQ = useQuery({
    queryKey: STAY_QUERY_KEYS.detail(id ?? ''),
    queryFn: () => stayRegisterApi.get(id!),
    enabled: reading,
    retry: false,
    // Read fresh every time the page opens: its stamp is what every write is sent with. Not on window focus: a new stamp
    // starts the form again, and that must not happen under the person's typing.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const { permissions } = usePermission();
  const backToList = () => navigate(listAddress(register, detailQ.data?.recordKind ?? ''));

  // Without the right to add to this register there is no form to fill (the server would refuse the save).
  if (mode === 'create' && permissions !== null && !permissions.includes(`write:${stayResourceOf(register)}`)) {
    return (
      <div className="space-y-4 p-4 sm:p-6">
        <h1 className="text-2xl font-bold text-slate-800">{L.titles[register][mode]}</h1>
        <div role="alert" className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
          <p className="flex-1">{L.forbidden}</p>
          <button type="button" className={BTN_SECONDARY} onClick={backToList}>
            {L.form.backToList}
          </button>
        </div>
      </div>
    );
  }

  if (reading && (detailQ.isPending || detailQ.isError)) {
    return (
      <div className="space-y-4 p-4 sm:p-6">
        <h1 className="text-2xl font-bold text-slate-800">{L.titles[register][mode]}</h1>
        {detailQ.isError ? (
          <div role="alert" className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
            <p className="flex-1">{explainStayError(detailQ.error).message}</p>
            <button type="button" className={BTN_SECONDARY} onClick={backToList}>
              {L.form.backToList}
            </button>
          </div>
        ) : (
          <p className="flex items-center gap-2 text-slate-600">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            {L.form.loading}
          </p>
        )}
      </div>
    );
  }
  const detail = reading ? (detailQ.data ?? null) : null;
  return (
    <StayEntryForm
      // A new stamp (a reload after a conflict) starts the form again from what is stored.
      key={detail?.updatedAt ?? 'new'}
      register={register}
      mode={mode}
      detail={detail}
      reload={() => void detailQ.refetch()}
    />
  );
}
