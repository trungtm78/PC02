/**
 * /so-tam-dinh-chi/new · /so-tam-dinh-chi/:id (read) · /so-tam-dinh-chi/:id/edit — and the same three under
 * /so-dinh-chi: one entry of a register, typed by hand (S-02, S-04).
 *
 * A new entry has no cell for the record it would come from (AC-18): a record is attached afterwards. Every save carries
 * what makes it safe to repeat: a new entry the request key of this form (a double F2, a resend after the network
 * dropped, creates one entry), an edit the stamp the page read (a 409 offers to load the entry again, AC-20). What the
 * person may do with a stored entry is the server's verdict, read with it. A cell the case's field policy hides from
 * the person says so, takes nothing and is not sent (BR-18).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type RefObject, type SetStateAction } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle, AlertTriangle, Hourglass, Info, Link2, Loader2, RotateCcw, Save, Trash2 } from 'lucide-react';
import { CheDoXemProvider } from '@/components/form/CheDoXem';
import { CrimeSelect } from '@/components/CrimeSelect';
import { FKSelect } from '@/components/FKSelect';
import { MultiFKSelect } from '@/components/MultiFKSelect';
import { FormActionBar } from '@/components/shared/FormActionBar';
import { Modal } from '@/components/shared/Modal';
import { TabBar, type TabItem } from '@/components/shared/TabBar';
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
import {
  accusedCellLabel,
  accusedErrorsOf,
  accusedRowsFrom,
  hiddenAccusedColumns,
  sameAccused,
  toAccusedInput,
  validateAccused,
  type AccusedRow,
  type AccusedRowErrors,
} from '@/features/stay-register/accusedModel';
import { statusLabels } from '@/features/cases/governance/shared';
import { STAY_QUERY_KEYS, stayRegisterApi } from '@/features/stay-register/api';
import { AccusedTable } from '@/features/stay-register/components/AccusedTable';
import { DeleteEntryDialog } from '@/features/stay-register/components/DeleteEntryDialog';
import { LimitationSection } from '@/features/stay-register/components/LimitationSection';
import { ExpiryConfirmedNotice, PendingActionNotice } from '@/features/stay-register/components/PendingActionNotice';
import { RecogniseExpiryDialog } from '@/features/stay-register/components/RecogniseExpiryDialog';
import { RestorationSection } from '@/features/stay-register/components/RestorationSection';
import { HistoryTab } from '@/features/stay-register/components/HistoryTab';
import { ReviewSection } from '@/features/stay-register/components/ReviewSection';
import { RestoreBlockedNotice } from '@/features/stay-register/components/RestoreBlockedNotice';
import { AttachRecordDialog } from '@/features/stay-register/components/AttachRecordDialog';
import { RestoreDialog } from '@/features/stay-register/components/RestoreDialog';
import { SourceRecordLine } from '@/features/stay-register/components/SourceRecordLine';
import { StayEntryLinkBanner } from '@/features/stay-register/components/StayEntryLinkBanner';
import { useEntryLifecycle } from '@/features/stay-register/useEntryLifecycle';
import { useRestoreUnpublished } from '@/features/stay-register/useRestoreUnpublished';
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
  listSearchOf,
  missingRequired,
  sanityErrors,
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
import { isStoppedTeam, unitName } from '@/features/stay-register/unitName';
import { readStampOf, type UnsavedForm } from '@/features/stay-register/unsavedForm';
import { STAY_FORM_DIRECTORY, useStayDirectory, useStayRegisterChoices } from '@/features/stay-register/useStayChoices';
import { useAccusedSubjects } from '@/features/stay-register/useAccusedSubjects';
import { useCatalog } from '@/hooks/useCatalog';
import { useFormErrorNavigation } from '@/hooks/useFormErrorNavigation';
import { useFormShortcuts } from '@/hooks/useFormShortcuts';
import { usePermission } from '@/hooks/usePermission';
import { useDauHieuDangSua } from '@/lib/cap-nhat/formDoDang';
import { today } from '@/lib/dates';
import { useLeaveGuard } from '@/lib/useLeaveGuard';
import { hoTen } from '@/lib/hoTen';
import { randomUUID } from '@/lib/uuid';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterReview } from '@/locales/stayRegisterReview.vi';
import { StayEntryStatus, StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { CAP_DO_TOI_PHAM_OPTIONS, CASE_STATUS_LABEL, INCIDENT_STATUS_LABEL } from '@/shared/enums/status-labels';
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

/** The five tabs of the form (AC-11). "Bị can" is for the entries of a case only; "Lịch sử" for a stored entry. */
type StayTab = 'general' | 'decision' | 'accused' | 'limitation' | 'history';

/** The tab each cell is on: an error on a cell of another tab is reached by opening that tab first. */
const FIELD_TAB: Record<StayFormField, StayTab> = {
  recordKind: 'general',
  crimeId: 'general',
  crimeAbbreviation: 'general',
  content: 'general',
  receivedOn: 'general',
  occurredOn: 'general',
  severity: 'general',
  fileStatusId: 'general',
  resolutionResultId: 'general',
  assignedTeamId: 'general',
  custodyOfficerId: 'general',
  note: 'general',
  assignmentDecisionNumber: 'decision',
  assignmentDecisionDate: 'decision',
  prosecutionDecisionNumber: 'decision',
  prosecutionDecisionDate: 'decision',
  decisionNumber: 'decision',
  decisionDate: 'decision',
  reasonCodes: 'decision',
  legalBasisClause: 'decision',
  legalBasisContent: 'decision',
};

/** The tab of a `data-testid` the error navigation is about (`stay-<cell>`), when it is a cell of the form. */
function tabOfTestId(testId: string): StayTab | undefined {
  if (testId.startsWith('stay-accused-')) return 'accused';
  const field = testId.replace(/^stay-/, '') as StayFormField;
  return FIELD_TAB[field];
}

const REQUIRED: ReadonlySet<StayFormField> = new Set(STAY_FORM_REQUIRED);
const KIND_OPTIONS = [StayRecordKind.INCIDENT, StayRecordKind.CASE].map((value) => ({ value, label: L.list.kinds[value] }));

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
  return (
    STAY_PATHS[register].list +
    listSearchOf(register, sessionStorage.getItem(stayListSearchKey(register)) ?? '', kind, { firstPage })
  );
}

/** The name of the status the source record had: a case or an incident status. Undefined when it is unknown. */
function previousStatusName({ recordKind, previousStatus }: StayEntryDetail): string | undefined {
  const names: Record<string, string> = recordKind === StayRecordKind.CASE ? CASE_STATUS_LABEL : INCIDENT_STATUS_LABEL;
  return previousStatus ? names[previousStatus] : undefined;
}

/** The investigation phase the case was in (BR-05), by its name. Undefined when there is none or it is unknown. */
const previousPhaseName = ({ previousInvestigationPhase }: StayEntryDetail): string | undefined =>
  previousInvestigationPhase ? statusLabels[previousInvestigationPhase] : undefined;

/** A cell typed into (text, day, long text): a label with its * and the error right under it. */
function Cell({
  field,
  label,
  required,
  error,
  note,
  children,
}: {
  field: StayFormField;
  label: string;
  required: boolean;
  error?: string;
  note?: ReactNode;
  children: ReactNode;
}) {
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
      {note}
    </div>
  );
}

/**
 * A default whose list arrives after the form opened: put then, as part of the blank form (so it is no change to ask
 * about on leaving), unless a value was chosen meanwhile. One call per cell: a cell the person cleared stays cleared.
 */
function useLateDefault(
  field: 'assignedTeamId' | 'custodyOfficerId',
  value: string | undefined,
  setStart: Dispatch<SetStateAction<StayFormState>>,
  setForm: Dispatch<SetStateAction<StayFormState>>,
) {
  useEffect(() => {
    if (!value) return;
    const put = (state: StayFormState) => (state[field] ? state : { ...state, [field]: value });
    setStart(put);
    setForm(put);
  }, [field, value, setStart, setForm]);
}

interface FormProps {
  register: StayRegisterKind;
  mode: StayFormMode;
  detail: StayEntryDetail | null;
  reload: () => void;
  /** "Gắn hồ sơ có sẵn" was chosen in the Restore box: held above the form, which starts again once attached. */
  resumeRestore: RefObject<boolean>;
  /** The tab on screen: held above the form, so a re-read of the entry leaves the person where they were. */
  tab: StayTab;
  onTabChange: (tab: StayTab) => void;
  /** What was typed before the entry was read again, held above the form; and how the form hands it up. */
  unsaved: UnsavedForm | null;
  onUnsaved: (unsaved: UnsavedForm | null) => void;
  /** Read the entry again and start over: what is typed is dropped. */
  onStartAgain: () => void;
}

function StayEntryForm({
  register,
  mode: asked,
  detail,
  reload,
  resumeRestore,
  tab,
  onTabChange: setTab,
  unsaved,
  onUnsaved,
  onStartAgain,
}: FormProps) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const paths = STAY_PATHS[register];
  const isNew = detail === null;
  // The edit address of an entry the person may not change opens it to read, and says so: no form that fails on save.
  // Not under the person's typing: a form that holds something unsaved stays one, and its save is refused.
  const refused = asked === 'edit' && !!detail && !detail.canEdit && !unsaved;
  const mode: StayFormMode = refused ? 'view' : asked;
  const editing = mode !== 'view';
  const masked: readonly string[] = detail?.maskedCells ?? [];
  // The cells the server locks, and why (BR-05, BR-20): it refuses a save that writes one, so the form shows each
  // read-only. A restored entry has every cell but the note locked (AC-40).
  const locks = useMemo(() => new Map((detail?.lockedFields ?? []).map(({ field, reason }) => [field, reason])), [detail]);
  const restored = detail?.status === StayEntryStatus.RESTORED;
  const accusedLocked = locks.has('accused');
  // Set when every cell but the note is locked (the list of accused is locked with them): why, for the line that says so.
  const noteOnly = locks.get('accused') ?? null;
  const editable = (field: StayFormField) => editing && !locks.has(field);
  /** The line under a cell a legal action of the case owns (AC-73); a cell locked for another reason needs no line of its own. */
  const lockNote = (field: StayFormField) =>
    locks.get(field) === 'GOVERNED_BY_CASE' ? (
      <p data-testid={`stay-locked-${field}`} className="mt-1 text-xs text-slate-600">
        {L.form.locked.governed}
      </p>
    ) : null;
  const hiddenAccused = useMemo(() => hiddenAccusedColumns(detail?.maskedCells ?? []), [detail]);
  // The people of the case, to choose the accused from: asked only while the list can be edited.
  const accusedSubjects = useAccusedSubjects(detail?.caseId, editing && !accusedLocked);

  const choices = useStayRegisterChoices(register);
  const writableUnits = choices.data?.writableUnits ?? [];
  const activeOfficers = choices.data?.activeOfficers ?? [];
  // A new entry is kept by the person's own unit and by the person, when the lists offer them: never a default the
  // select cannot show. Without the officer, someone who reaches only their own entries could not delete it again.
  const signedIn = authStore.getUser() as { id?: string; primaryTeam?: { teamId: string } | null } | null;
  const ownTeam = writableUnits.find((t) => t.value === signedIn?.primaryTeam?.teamId)?.value;
  const ownOfficer = activeOfficers.find((o) => o.value === signedIn?.id)?.value;
  const blankForm = () => emptyStayForm(register, { assignedTeamId: ownTeam, custodyOfficerId: ownOfficer });
  const [start, setStart] = useState<StayFormState>(() => unsaved?.start ?? (detail ? formFromEntry(detail) : blankForm()));
  const [form, setForm] = useState<StayFormState>(() => unsaved?.form ?? start);
  // The accused (AC-19): a list of rows beside the cells, saved with them, whole.
  const [accusedStart] = useState<AccusedRow[]>(() => unsaved?.accusedStart ?? accusedRowsFrom(detail?.accused ?? []));
  const [accused, setAccused] = useState<AccusedRow[]>(() => unsaved?.accused ?? accusedStart);
  const [read] = useState(() => (detail ? readStampOf(detail, unsaved) : null));
  const [accusedErrors, setAccusedErrors] = useState<Record<string, AccusedRowErrors>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [banner, setBanner] = useState<Banner>(null);
  const [duplicate, setDuplicate] = useState<Duplicate | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Once attached, the restoration carries on where the entry, read again, can be restored (L8, BR-17).
  const [restoring, setRestoring] = useState(() => resumeRestore.current && !!detail?.canRestore);
  useEffect(() => {
    resumeRestore.current = false;
  }, [resumeRestore]);
  // "Gắn hồ sơ gốc" / "Gộp" (S-09): an entry with no record is given one.
  const [attaching, setAttaching] = useState(false);
  // "Ghi nhận hết thời hiệu" from a row of the list arrives with `?recogniseExpiry=1`: the dialog opens once the entry is read.
  const [searchParams, setSearchParams] = useSearchParams();
  const [recognising, setRecognising] = useState(
    () => searchParams.get('recogniseExpiry') === '1' && !!detail?.canRecogniseExpiry,
  );
  const stopRecognising = () => {
    setRecognising(false);
    // The address no longer asks for it: the entry read again must not open the dialog again.
    if (searchParams.has('recogniseExpiry'))
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.delete('recogniseExpiry');
          return next;
        },
        { replace: true },
      );
  };
  // Set once the dialog restored the entry (closing it reads the entry again, now read-only: S-06 "ở lại bản ghi"), or
  // was refused for what this screen did not know (read again, it says why it cannot be restored).
  const outdated = useRef(false);
  const [busy, setBusy] = useState(false);
  // One key for the saves of one new entry: the server answers a repeat with the entry the first one created. F8 (a new
  // entry) takes a new key. `sentUnderKey` holds every version of the data sent under the key that may have been stored
  // (a refusal known to store nothing is taken out): a repeat is a success only when all of them are the data now sent,
  // otherwise it is said, never reported as saved.
  const [requestKey, setRequestKey] = useState(randomUUID);
  const sentUnderKey = useRef(new Set<string>());
  const [replayed, setReplayed] = useState<{ id: string; code: string } | null>(null);
  // The accused belong to an entry of a case only: typed on a new entry that is then made an incident, they are left behind.
  const withAccused = form.recordKind === StayRecordKind.CASE;
  const accusedChanged = withAccused && !sameAccused(accused, accusedStart);
  const dirty = editing && (JSON.stringify(form) !== JSON.stringify(start) || accusedChanged);
  const set = <K extends StayFormField>(key: K, value: StayFormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  useEffect(() => {
    onUnsaved(dirty && read ? { read, start, form, accusedStart, accused } : null);
  }, [dirty, read, start, form, accusedStart, accused, onUnsaved]);

  useLateDefault('assignedTeamId', isNew ? ownTeam : undefined, setStart, setForm);
  useLateDefault('custodyOfficerId', isNew ? ownOfficer : undefined, setStart, setForm);
  const fileStatuses = useStayDirectory(STAY_FORM_DIRECTORY.FILE_STATUS, form.recordKind);
  const results = useStayDirectory(STAY_FORM_DIRECTORY.RESOLUTION_RESULT, form.recordKind);
  // A legal catalogue, built in: before a kind is chosen the cell is hidden, so either will do.
  const reasons = useCatalog(STAY_REASON_CATALOG[form.recordKind || StayRecordKind.INCIDENT]);

  // The server's verdict, the same as the row of the list: no second copy of the rule here.
  const canEdit = !!detail?.canEdit;
  const canDelete = !!detail?.canDelete;
  // An entry with no record is restored through the box that asks how it is given one (BR-17).
  const canRestore = mode === 'view' && (!!detail?.canRestore || !!detail?.canRestoreUnattached);
  const canAttach = mode === 'view' && !!detail?.canAttach;
  const canRecogniseExpiry = mode === 'view' && !!detail?.canRecogniseExpiry;
  const restoreBlock = mode === 'view' ? detail?.restoreBlock : undefined;
  // "Phục hồi" of a case entry waits for the rule version that names its legal action (AC-113).
  const restoreUnpublished = useRestoreUnpublished(detail, canRestore && !!detail?.canRestore);
  // Archive, undo, un-merge, reconcile, delete with data (the same dialogs as the rows of the list).
  const lifecycle = useEntryLifecycle(detail ?? undefined, mode, (code) => {
    // Away first, then forget the entry: reading it again here would answer "not found" over the form.
    toList({ stayEntryDeleted: { code } });
    if (detail) qc.removeQueries({ queryKey: STAY_QUERY_KEYS.detail(detail.id) });
    void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
  });
  // BR-15: asked of the server, which names only what this person may be warned of.
  const sameDecision = detail?.duplicates ?? [];

  const errorFields = FIELD_ORDER.filter((field) => errors[field]);
  // What is wrong with the rows of the accused, in the order of the rows and of their cells.
  const accusedErrorList = accused.flatMap((row, index) =>
    (Object.entries(accusedErrors[row.key] ?? {}) as [keyof AccusedRowErrors, string][]).map(([cell, message]) => ({
      testId: `stay-accused-${index}-${cell}`,
      label: `${L.form.accused.rowTitle(index + 1)} — ${accusedCellLabel(cell, register)}`,
      message,
    })),
  );
  // All the tabs stay drawn (only the one on screen is shown), so what is typed on a tab the person left is kept and a
  // cell of any tab can be found by the error navigation: an error on another tab opens it first, the focus follows.
  const reveal = useCallback((testId: string) => {
    const target = tabOfTestId(testId);
    if (target) setTab(target);
  }, [setTab]);
  const { focusField, handleFormKeyDown } = useFormErrorNavigation(
    () => [...errorFields.map((field) => `stay-${field}`), ...accusedErrorList.map((error) => error.testId)],
    { reveal },
  );

  /** Back to the list where it was (tags, page), on the tab of the entry's kind; after a save on its page 1. */
  const toList = (state?: StayListHandoff) => {
    const kind = form.recordKind || detail?.recordKind || '';
    navigate(listAddress(register, kind, !!state?.stayEntrySaved), state ? { state } : undefined);
  };

  // One save at a time. A ref, not the `busy` state: two F2 of one frame both see the old state.
  const running = useRef(false);
  const save = async (confirmDuplicate = false) => {
    if (running.current) return;
    const missing = missingRequired(
      form,
      detail ? { start, source: detail.source, missingInfo: detail.missingInfo, masked } : null,
    );
    // The list of accused is held to its own rules before anything is sent. What is wrong there is said together with
    // the empty cells of the entry: one summary, not one round of saving per place (AC-11).
    const wrongRows = withAccused && accusedChanged ? validateAccused(accused, new Date().getFullYear()) : {};
    // So are the days and the number the server would refuse: it reports only the first, which would make a person save
    // once per mistake. An empty cell is said before a wrong one on the same cell.
    const wrongCells: Partial<Record<StayFormField, string>> = {
      ...sanityErrors(form, detail ? { start } : null, today()),
      ...Object.fromEntries(missing.map((field) => [field, L.form.required])),
    };
    const firstWrong = FIELD_ORDER.find((field) => wrongCells[field]);
    if (firstWrong || Object.keys(wrongRows).length > 0) {
      setBanner(null);
      setErrors(wrongCells);
      setAccusedErrors(wrongRows);
      if (firstWrong) {
        focusField(`stay-${firstWrong}`);
      } else {
        const first = accused.findIndex((row) => wrongRows[row.key]);
        focusField(`stay-accused-${first}-${Object.keys(wrongRows[accused[first].key])[0]}`);
      }
      return;
    }
    running.current = true;
    setBusy(true);
    setBanner(null);
    setReplayed(null);
    setErrors({});
    setAccusedErrors({});
    const sentAccused = withAccused ? toAccusedInput(accused, hiddenAccused) : [];
    const signature = detail ? null : createSignature(form, register, sentAccused);
    const firstTime = signature !== null && !sentUnderKey.current.has(signature);
    try {
      let saved: { id: string; code: string };
      if (detail) {
        const cells = changedFields(start, form, masked);
        await stayRegisterApi.update(detail.id, accusedChanged ? { ...cells, accused: sentAccused } : cells, read!.stamp);
        saved = { id: detail.id, code: detail.code };
      } else {
        sentUnderKey.current.add(signature!);
        const { entry, created } = await stayRegisterApi.create(
          toCreateInput(form, register, { requestKey, confirmDuplicate, accused: sentAccused }),
        );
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
      const onRows = withAccused ? accusedErrorsOf(e, accused) : {};
      if (Object.keys(onRows).length > 0) {
        setAccusedErrors(onRows);
        const row = accused.findIndex((candidate) => onRows[candidate.key]);
        focusField(`stay-accused-${row}-${Object.keys(onRows[accused[row].key])[0]}`);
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

  /** "Tải lại" after a refused save: the stored entry, in place of what is typed, so that is asked first. */
  const reloadStored = () => {
    if (dirty && !window.confirm(L.form.changed.reloadConfirm)) return;
    onStartAgain();
  };
  const onCancel = () => {
    if (dirty && !window.confirm(L.form.cancelConfirm)) return;
    toList();
  };
  const onReset = () => {
    if (!window.confirm(L.form.resetConfirm)) return;
    setForm(blankForm());
    setAccused([]);
    setAccusedErrors({});
    setErrors({});
    setBanner(null);
    setReplayed(null);
    // Another entry: another key, or a save of it would be answered with the entry the previous key created.
    setRequestKey(randomUUID());
    sentUnderKey.current = new Set();
  };

  useDauHieuDangSua(dirty);
  // The ways out the form does not own (the left menu, a link of the page, a reload) ask too (AC-107, BH-13).
  useLeaveGuard(dirty, L.form.cancelConfirm);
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
      {canAttach && (
        <button
          type="button"
          data-testid={`stay-attach${at}`}
          className={`${BTN_SECONDARY} flex items-center gap-2`}
          onClick={() => setAttaching(true)}
        >
          <Link2 className="h-4 w-4" aria-hidden="true" />
          {L.attachRecord.action}
        </button>
      )}
      {canRestore && (
        <button
          type="button"
          data-testid={`stay-restore${at}`}
          className={`${BTN_SECONDARY} flex items-center gap-2`}
          onClick={() => setRestoring(true)}
          disabled={restoreUnpublished}
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          {L.form.restore}
        </button>
      )}
      {canRecogniseExpiry && (
        <button
          type="button"
          data-testid={`stay-recognise-expiry${at}`}
          className={`${BTN_SECONDARY} flex items-center gap-2`}
          onClick={() => setRecognising(true)}
        >
          <Hourglass className="h-4 w-4" aria-hidden="true" />
          {L.recogniseExpiry.action}
        </button>
      )}
      {lifecycle.buttons(at)}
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

  /** In place of a cell hidden from the person: said, never shown empty, never required. */
  const restrictedCell = (field: StayFormField) => (
    <Cell field={field} label={labelOf(field, register)} required={false} error={errors[field]}>
      <input type="text" readOnly data-testid={`stay-${field}`} className={INPUT_BASE} value={L.restricted} />
    </Cell>
  );
  const text = (field: StayTextField, multiline = false) => {
    if (masked.includes(field)) return restrictedCell(field);
    const props = {
      'data-testid': `stay-${field}`,
      value: form[field],
      readOnly: !editable(field),
      onChange: (e: { target: { value: string } }) => set(field, e.target.value as never),
      'aria-invalid': errors[field] ? true : undefined,
      maxLength: STAY_MAX_LENGTH[field],
    };
    return (
      <Cell field={field} label={labelOf(field, register)} required={REQUIRED.has(field)} error={errors[field]} note={lockNote(field)}>
        {multiline ? <textarea rows={3} className={TEXTAREA_BASE} {...props} /> : <input type="text" className={INPUT_BASE} {...props} />}
      </Cell>
    );
  };
  const date = (field: StayTextField) =>
    masked.includes(field) ? (
      restrictedCell(field)
    ) : (
    <Cell field={field} label={labelOf(field, register)} required={REQUIRED.has(field)} error={errors[field]} note={lockNote(field)}>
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
    extra: {
      loading?: boolean;
      disabled?: boolean;
      failed?: boolean;
      retry?: () => void;
      hint?: string;
      valueLabel?: string;
    } = {},
  ) =>
    masked.includes(field) ? (
      restrictedCell(field)
    ) : (
    <div data-testid={`stay-field-${field}`}>
      <FKSelect
        testId={`stay-${field}`}
        label={labelOf(field, register)}
        required={REQUIRED.has(field)}
        error={errors[field]}
        value={form[field]}
        options={options}
        valueLabel={extra.valueLabel}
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
  // The unit and officer the entry has stay on offer after another was chosen, so the person can put them back.
  // A stopped team is named but never offered: the person chooses a working one (E-05, AC-110).
  const unitStopped = !!detail && isStoppedTeam(detail.assignedTeam) && form.assignedTeamId === start.assignedTeamId;
  const teamOptions =
    detail && !isStoppedTeam(detail.assignedTeam)
      ? withStored(writableUnits, start.assignedTeamId, detail.assignedTeam?.name)
      : writableUnits;
  const officerOptions = detail
    ? withStored(activeOfficers, start.custodyOfficerId, hoTen(detail.custodyOfficer))
    : activeOfficers;
  const fileStatusOptions = detail ? withStored(fileStatuses.options, stored('fileStatusId'), detail.fileStatus?.name) : fileStatuses.options;
  const resultOptions = detail ? withStored(results.options, stored('resolutionResultId'), detail.resolutionResult?.name) : results.options;
  const storedCrime = form.crimeId === start.crimeId && detail?.crime ? L.list.crime(detail.crime.articleNo, detail.crime.name) : undefined;
  const shown = (field: StayFormField) => isShown(field, form.recordKind, register);
  const statusBefore = masked.includes('previousStatus')
    ? L.restricted
    : detail
      ? previousStatusName(detail)
      : undefined;
  const phaseBefore = masked.includes('previousInvestigationPhase')
    ? L.restricted
    : detail
      ? previousPhaseName(detail)
      : undefined;
  // An entry about a record always has the line, left blank when the status is not known (AC-84).
  const hasSource = Boolean(detail?.incidentId ?? detail?.caseId);

  const errorsOnTab = (id: StayTab) =>
    errorFields.filter((field) => FIELD_TAB[field] === id).length + (id === 'accused' ? accusedErrorList.length : 0);
  const tabs: TabItem<StayTab>[] = (
    [
      { id: 'general', label: L.form.tabs.general },
      { id: 'decision', label: L.form.tabs.decision },
      ...(form.recordKind === StayRecordKind.CASE ? [{ id: 'accused' as const, label: L.form.tabs.accused }] : []),
      { id: 'limitation', label: L.form.tabs.limitation },
      ...(detail ? [{ id: 'history' as const, label: L.form.tabs.history }] : []),
    ] satisfies TabItem<StayTab>[]
  ).map((item) => {
    const count = errorsOnTab(item.id);
    return count > 0 ? { ...item, label: L.form.tabs.withErrors(item.label, count) } : item;
  });
  // The kind of a new entry can change while the tab of the accused is on screen: then the first tab is.
  const shownTab: StayTab = tabs.some((item) => item.id === tab) ? tab : 'general';
  const panel = (id: StayTab) => ({
    id: `stay-panel-${id}`,
    role: 'tabpanel' as const,
    'data-testid': `stay-panel-${id}`,
    'data-active': shownTab === id ? 'true' : 'false',
    // A class, not the `hidden` attribute: the cells of a tab out of sight stay in the document for the navigation to find.
    className: shownTab === id ? 'space-y-4' : 'hidden',
  });

  return (
    // Not a form element: the shortcuts are the page's; the key handler is the "next error" shortcut.
    <div data-testid="stay-form" className="space-y-4 p-4 sm:p-6" onKeyDown={handleFormKeyDown}>
      <FormActionBar
        title={L.titles[register][mode]}
        subtitle={detail ? L.form.subtitle(detail.code) : L.form.subtitleNew}
        onBack={onCancel}
        onCancel={editing ? onCancel : undefined}
        editAction={editAction('')}
        saveAction={actions('')}
      />

      {mode === 'view' && canEdit && (
        <p data-testid="stay-viewing" className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
          {L.form.viewing}
        </p>
      )}
      {refused && (
        <p
          data-testid="stay-not-editable"
          role="status"
          className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
        >
          <AlertTriangle className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
          {L.form.notEditable}
        </p>
      )}
      {detail && <StayEntryLinkBanner register={register} links={detail.links} />}
      {restoreBlock && <RestoreBlockedNotice block={restoreBlock} />}
      {restoreUnpublished && (
        <p data-testid="stay-restore-unpublished" role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {L.legalActionErrors.ACTION_NOT_IN_PUBLISHED_RULE}
        </p>
      )}
      {lifecycle.divergence}
      {lifecycle.notice}
      {detail?.pendingAction && <PendingActionNotice pending={detail.pendingAction} caseId={detail.caseId} />}
      {detail && !detail.pendingAction && <ExpiryConfirmedNotice entry={detail} />}
      {sameDecision.length > 0 && (
        <div data-testid="stay-duplicates" role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
          <p className="flex-1">{L.form.sameDecision(sameDecision.map((other) => other.code).join(', '))}</p>
          {/* Leaving would lose what is typed: the way to the other entry is offered while there is nothing to lose. */}
          {!dirty &&
            sameDecision.map((other) => (
              <button key={other.id} type="button" className={BTN_SECONDARY} onClick={() => navigate(paths.view(other.id))}>
                {L.form.openEntry(other.code)}
              </button>
            ))}
        </div>
      )}
      {editing && noteOnly === 'RESTORED' && (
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
          <button type="button" className={BTN_SECONDARY} onClick={reloadStored}>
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
      {(errorFields.length > 0 || accusedErrorList.length > 0) && (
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
            {accusedErrorList.map((error) => (
              <li key={error.testId}>
                <button type="button" className="text-left underline" onClick={() => focusField(error.testId)}>
                  {error.label}: {error.message}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <TabBar tabs={tabs} activeTab={shownTab} onTabChange={setTab} />

      <CheDoXemProvider xem={!editing}>
        <div {...panel('general')}>
        <section aria-labelledby="stay-section-general" className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <h2 id="stay-section-general" className="text-base font-semibold text-slate-800">
            {L.form.sections.general}
          </h2>
          {detail && (
            <div data-testid="stay-record-history" className="flex flex-wrap gap-x-8 gap-y-1 text-sm font-medium text-slate-700">
              <p>{L.form.status(L.status[detail.status])}</p>
              {(statusBefore || hasSource) && <p>{L.form.previousStatus(statusBefore ?? '—')}</p>}
              {phaseBefore && <p>{L.form.previousPhase(phaseBefore)}</p>}
              <p>{L.form.sequenceNo(detail.sequenceNo)}</p>
              <p>{L.form.source(L.list.filters.sources[detail.source])}</p>
              {detail.sourceRecord && (
                <SourceRecordLine record={detail.sourceRecord} masked={masked} />
              )}
            </div>
          )}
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
            {masked.includes('crimeId') ? (
              restrictedCell('crimeId')
            ) : (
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
            )}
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
            {choice('assignedTeamId', teamOptions, {
              loading: choices.isLoading,
              failed: choices.isError,
              retry: () => void choices.refetch(),
              valueLabel: unitStopped ? unitName(detail?.assignedTeam) : undefined,
            })}
            {choice('custodyOfficerId', officerOptions, {
              loading: choices.isLoading,
              failed: choices.isError,
              retry: () => void choices.refetch(),
              hint: !form.custodyOfficerId && detail?.custodyOfficerName ? L.form.officerNameOnly(detail.custodyOfficerName) : undefined,
            })}
          </div>
          {text('note', true)}
        </section>
        </div>

        <div {...panel('decision')}>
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
            {shown('reasonCodes') && masked.includes('reasonCodes') && (
              <div className="md:col-span-2">{restrictedCell('reasonCodes')}</div>
            )}
            {shown('reasonCodes') && !masked.includes('reasonCodes') && (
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
                {lockNote('reasonCodes')}
              </div>
            )}
            {text('legalBasisClause')}
          </div>
          {text('legalBasisContent', true)}
        </section>
        {detail && (restored || detail.restoreDecisionNumber) && <RestorationSection entry={detail} masked={masked} />}
        </div>

        {form.recordKind === StayRecordKind.CASE && (
          <div {...panel('accused')}>
            <section aria-labelledby="stay-section-accused" className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
              <h2 id="stay-section-accused" className="text-base font-semibold text-slate-800">
                {L.form.sections.accused}
              </h2>
              {accusedLocked && editing && (
                <p data-testid="stay-accused-restored" className="text-sm text-slate-600">
                  {L.form.accused.restoredReadOnly}
                </p>
              )}
              {isNew && editing && (
                <p data-testid="stay-accused-new-hint" className="text-sm text-slate-500">
                  {L.form.accused.newHint}
                </p>
              )}
              <AccusedTable
                register={register}
                rows={accused}
                onChange={setAccused}
                editable={editing && !accusedLocked}
                hidden={hiddenAccused}
                errors={accusedErrors}
                subjects={accusedSubjects}
              />
            </section>
          </div>
        )}

        <div {...panel('limitation')}>
          <section aria-labelledby="stay-section-limitation" className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <h2 id="stay-section-limitation" className="text-base font-semibold text-slate-800">
              {L.form.sections.limitation}
            </h2>
            <LimitationSection
              register={register}
              detail={detail}
              form={form}
              masked={masked}
              dirty={dirty}
              onReload={reload}
              onChanged={() => void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all })}
            />
          </section>
          {detail && (
            // A review is a command of its own, not a cell of the entry: written while the entry is being read too.
            <CheDoXemProvider xem={false}>
              <section
                aria-labelledby="stay-section-reviews"
                data-testid="stay-section-reviews"
                className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
              >
                <h2 id="stay-section-reviews" className="text-base font-semibold text-slate-800">
                  {stayRegisterReview.list.title}
                </h2>
                <ReviewSection
                  register={register}
                  entry={{ id: detail.id, code: detail.code, status: detail.status, updatedAt: detail.updatedAt }}
                  onReload={reload}
                  onChanged={() => void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all })}
                />
              </section>
            </CheDoXemProvider>
          )}
        </div>

        {detail && (
          <div {...panel('history')}>
            <section aria-labelledby="stay-section-history" className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
              <h2 id="stay-section-history" className="text-base font-semibold text-slate-800">
                {L.form.sections.history}
              </h2>
              <HistoryTab entryId={detail.id} register={detail.register} updatedAt={detail.updatedAt} />
            </section>
          </div>
        )}
      </CheDoXemProvider>

      {(editing || canEdit || canDelete || canRestore || canRecogniseExpiry || lifecycle.any) && (
        <FormActionBar
          actionsOnly
          testId="form-action-bar-bottom"
          cancelTestId="form-action-cancel-bottom"
          onCancel={editing ? onCancel : undefined}
          editAction={editAction('-bottom')}
          saveAction={actions('-bottom')}
        />
      )}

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
          unattached={
            detail.canRestoreUnattached
              ? {
                  canCreateRecord: detail.canCreateRecord,
                  canAttach: detail.canAttach,
                  // The choice "Gắn hồ sơ có sẵn": the dialog of S-09 takes over; once attached the entry is restored as any other.
                  onAttach: () => {
                    resumeRestore.current = true;
                    setRestoring(false);
                    setAttaching(true);
                  },
                }
              : undefined
          }
          onRestoredNew={() => {
            outdated.current = true;
          }}
          onClose={() => {
            setRestoring(false);
            // Read again only now: a new stamp starts the form again, which would take the notice away with the dialog.
            if (outdated.current) void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
            outdated.current = false;
          }}
          onRestored={() => {
            outdated.current = true;
          }}
          onOutdated={() => {
            outdated.current = true;
          }}
        />
      )}
      {attaching && detail && (
        <AttachRecordDialog
          entry={detail}
          onClose={() => {
            setAttaching(false);
            // Read again only now: a new stamp starts the form again, which would take the answer away with the dialog.
            if (outdated.current) void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
            else resumeRestore.current = false;
            outdated.current = false;
          }}
          onDone={() => {
            outdated.current = true;
          }}
          onReload={() => {
            setAttaching(false);
            outdated.current = false;
            reload();
          }}
        />
      )}
      {recognising && detail && (
        <RecogniseExpiryDialog
          entry={detail}
          needsReason={detail.expiryNeedsReason}
          onClose={stopRecognising}
          onReload={() => {
            stopRecognising();
            reload();
          }}
          onDone={() => {
            // Read again only now: a new stamp starts the form again, which would take the answer away with the dialog.
            stopRecognising();
            void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
          }}
        />
      )}
      {lifecycle.dialog}
      {deleting && detail && (
        <DeleteEntryDialog
          id={detail.id}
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

/**
 * Why a stored entry cannot be shown. The server's own sentence for its code comes first (it answers one sentence for
 * "not found" and "not yours", so as not to say which); an answer without a code is told by its status: gone (404) and
 * not for this person (403) are two sentences, never one for both.
 */
function entryUnreadable(error: unknown): string {
  const { status, code, message } = explainStayError(error);
  if (code) return message;
  if (status === 404) return L.form.notFound;
  if (status === 403) return L.form.noPermission;
  return message;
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
  const { refetch } = detailQ;
  // Stable: a dialog that takes it re-arms its focus handling whenever it changes.
  const reload = useCallback(() => void refetch(), [refetch]);
  const resumeRestore = useRef(false);
  // The tab chosen, with the entry it was chosen on: another entry opens on its first tab.
  const [chosen, setChosen] = useState<{ entry?: string; tab: StayTab }>({ tab: 'general' });
  const tab = chosen.entry === id ? chosen.tab : 'general';
  const setTab = useCallback((next: StayTab) => setChosen({ entry: id, tab: next }), [id]);
  // What is typed and not saved, with the address it was typed on: another address never starts with it.
  const address = `${mode}:${id ?? ''}`;
  const [held, setHeld] = useState<{ address: string; form: UnsavedForm } | null>(null);
  if (held && held.address !== address) setHeld(null);
  const unsaved = held?.address === address ? held.form : null;
  const onUnsaved = useCallback((form: UnsavedForm | null) => setHeld(form && { address, form }), [address]);
  // Asked for by the person: the entry read again, then a form of what is stored. A read that fails drops nothing.
  const [generation, setGeneration] = useState(0);
  const startAgain = useCallback(async () => {
    if ((await refetch()).isError) return;
    setHeld(null);
    setGeneration((n) => n + 1);
  }, [refetch]);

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

  // A read that fails while something is typed (over an entry already read) does not take the form away.
  const failed = detailQ.isError && !(unsaved && detailQ.data);
  if (reading && (detailQ.isPending || failed)) {
    return (
      <div className="space-y-4 p-4 sm:p-6">
        <h1 className="text-2xl font-bold text-slate-800">{L.titles[register][mode]}</h1>
        {detailQ.isError ? (
          <div role="alert" className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
            <p
              className="flex-1"
              data-testid={detailQ.error ? `stay-unreadable-${explainStayError(detailQ.error).status ?? 'failed'}` : undefined}
            >
              {entryUnreadable(detailQ.error)}
            </p>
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
      // A new stamp (a command taken from the form, a reload after a conflict) starts the form again from what is stored,
      // with what was typed and not saved put back.
      key={`${detail?.updatedAt ?? 'new'}:${generation}`}
      register={register}
      mode={mode}
      detail={detail}
      reload={reload}
      resumeRestore={resumeRestore}
      tab={tab}
      onTabChange={setTab}
      unsaved={unsaved}
      onUnsaved={onUnsaved}
      onStartAgain={() => void startAgain()}
    />
  );
}
