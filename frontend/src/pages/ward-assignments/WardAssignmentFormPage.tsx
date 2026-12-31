/**
 * /ho-so-phan-cong/new · /ho-so-phan-cong/:id (read) · /ho-so-phan-cong/:id/edit — one request on one page, three blocks:
 *   1. "Thông tin trình" — written by the ward unit (or by PC02 on its behalf), read-only once submitted;
 *   2. "Thẩm định của PC02" — the review (requirements, return or approve, and their reverse actions);
 *   3. "Sau duyệt và kết quả" — received back, result deadline (extend), result, completion (reopen).
 * Blocks 2 and 3 show once the request has been submitted; the ward unit reads them. What a button may do is the
 * server's answer (`can`), so the page offers exactly what the server would accept. Every write carries the stamp the
 * page read; a 409 offers to load the request again.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, AlertTriangle, CheckCircle, Loader2, Pencil, Save, Send } from 'lucide-react';
import { CheDoXemProvider, useCheDoXem } from '@/components/form/CheDoXem';
import { CrimeSelect } from '@/components/CrimeSelect';
import { FKSelect } from '@/components/FKSelect';
import { FormActionBar } from '@/components/shared/FormActionBar';
import { ConfirmModal, Modal } from '@/components/shared/Modal';
import { BTN_DANGER, BTN_ICON_BLUE, BTN_PRIMARY, BTN_SECONDARY, FIELD_ERROR_TEXT, INPUT_BASE, LABEL_BASE, LABEL_REQUIRED_MARKER, SELECT_BASE, TEXTAREA_BASE } from '@/constants/styles';
import { useFormShortcuts } from '@/hooks/useFormShortcuts';
import { useFormErrorNavigation } from '@/hooks/useFormErrorNavigation';
import { useDauHieuDangSua } from '@/lib/cap-nhat/formDoDang';
import { useLeaveGuard } from '@/lib/useLeaveGuard';
import { useCrimeOptions } from '@/hooks/useCrimeOptions';
import { formatVNDate, today } from '@/lib/dates';
import { authStore } from '@/stores/auth.store';
import { wardAssignments as L } from '@/locales/wardAssignments.vi';
import { wardAssignmentsApi, WARD_QUERY_KEYS } from '@/features/ward-assignments/api';
import { explainWardError } from '@/features/ward-assignments/errors';
import { fieldProblems } from '@/features/ward-assignments/formProblems';
import { wardListPath } from '@/features/ward-assignments/listAddress';
import { WARD_PATHS } from '@/features/ward-assignments/menu';
import {
  badBirthYearRows,
  displayStatus,
  emptyForm,
  formFromDetail,
  investigatorLabel,
  toPayload,
  type WardFormState,
} from '@/features/ward-assignments/formModel';
import type { WardAssignmentDetail, WardCaseType, WardInvestigator, WardKind } from '@/features/ward-assignments/types';
import { WardStatusBadge } from '@/features/ward-assignments/components/WardStatusBadge';
import { ContactsBlock } from '@/features/ward-assignments/components/ContactsBlock';
import { ContactsDialog } from '@/features/ward-assignments/components/ContactsDialog';
import { badPhones, CONTACT_TEST_ID, contactValues, type ContactField } from '@/features/ward-assignments/contacts';
import { SubjectsTable } from '@/features/ward-assignments/components/SubjectsTable';
import { ReviewBlock, type RunAction } from '@/features/ward-assignments/components/ReviewBlock';
import { FollowUpBlock } from '@/features/ward-assignments/components/FollowUpBlock';
import { RoundHistory, type DescribeValue } from '@/features/ward-assignments/components/RoundHistory';
import { InvestigatorDirectoryDialog } from '@/features/ward-assignments/components/InvestigatorDirectoryDialog';
import { InvestigatorQuickDialog } from '@/features/ward-assignments/components/InvestigatorQuickDialog';
import { RequestSlipDialog } from '@/features/ward-assignments/components/RequestSlipDialog';
import { useApprovedOfUnit, useUnitInvestigators, useWardUnits, useWardViewer } from '@/features/ward-assignments/useWardChoices';
import { SubjectMatches } from '@/features/ward-assignments/components/SubjectMatches';
import { SubjectReviewDialog } from '@/features/ward-assignments/components/SubjectReviewDialog';
import { wardAlertsApi, type SubjectMatch } from '@/features/ward-assignments/api/alerts';
import { wardAssignmentAlerts as TA } from '@/locales/wardAssignmentAlerts.vi';

const F = L.form.fields;
const A = L.form.actions;
const I = L.intake;

/** Where on this long page the outcome is said: beside what was pressed. */
type Slot = 'top' | 'bottom' | 'contacts' | 'review' | 'result';
type Banner = { kind: 'error' | 'conflict' | 'ok'; text: string; missing?: string[]; at?: Slot } | null;

function bannerOf(err: unknown, at: Slot): Banner {
  const e = explainWardError(err);
  return { kind: e.conflict ? 'conflict' : 'error', text: e.conflict ? L.form.changed.text : e.message, missing: e.missing, at };
}

interface SignedIn {
  id?: string;
  firstName?: string | null;
  lastName?: string | null;
  username?: string;
  phone?: string | null;
  isWardOfficer?: boolean;
  wardTeam?: { id: string; name: string } | null;
  teams?: { teamId: string; teamName: string }[];
}

function Labelled({ label, required, children, hint, error }: { label: string; required?: boolean; children: ReactNode; hint?: string; error?: string }) {
  return (
    <label className="block">
      <span className={LABEL_BASE}>
        {label}
        {required && <span className={LABEL_REQUIRED_MARKER}> *</span>}
        {hint && <span className="ml-1 font-normal text-slate-500">({hint})</span>}
      </span>
      {children}
      {error && (
        <span role="alert" className={`block ${FIELD_ERROR_TEXT}`}>
          {error}
        </span>
      )}
    </label>
  );
}

/** A segmented choice of two or more values (radios), locked in read mode. */
function Segmented<T extends string>({ name, value, options, onChange, testId }: { name: string; value: T; options: Record<T, string>; onChange: (v: T) => void; testId: string }) {
  const readOnly = useCheDoXem();
  return (
    <div role="radiogroup" aria-label={name} className="inline-flex overflow-hidden rounded-lg border border-slate-300">
      {(Object.keys(options) as T[]).map((k) => (
        <label key={k} className={`cursor-pointer px-4 py-2 text-sm ${value === k ? 'bg-blue-600 text-white' : 'bg-white text-slate-700'} ${readOnly ? 'cursor-default' : ''}`}>
          <input type="radio" className="sr-only" name={name} data-testid={`${testId}-${k}`} checked={value === k} disabled={readOnly} onChange={() => onChange(k)} />
          {options[k]}
        </label>
      ))}
    </div>
  );
}

function BannerView({ banner, onReload }: { banner: Banner; onReload: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // Said beside the button pressed, and brought into view in case that is not where the person looks (a shortcut).
  useEffect(() => {
    if (banner) ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [banner]);
  if (!banner) return null;
  const tone =
    banner.kind === 'ok' ? 'border-green-200 bg-green-50 text-green-800' : banner.kind === 'conflict' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-red-200 bg-red-50 text-red-700';
  const Icon = banner.kind === 'ok' ? CheckCircle : banner.kind === 'conflict' ? AlertTriangle : AlertCircle;
  return (
    <div ref={ref} data-testid="ward-banner" role={banner.kind === 'ok' ? 'status' : 'alert'} className={`flex items-start gap-3 rounded-lg border p-3 text-sm ${tone}`}>
      <Icon className="mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden="true" />
      <div className="flex-1">
        {banner.kind === 'conflict' && <p className="font-semibold">{L.form.changed.title}</p>}
        <p>{banner.text}</p>
        {banner.missing && banner.missing.length > 0 && (
          <>
            <p className="mt-1">{L.form.missing}</p>
            <ul className="list-disc pl-5">
              {banner.missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </>
        )}
      </div>
      {banner.kind === 'conflict' && (
        <button type="button" className={BTN_SECONDARY} onClick={onReload}>
          {L.form.changed.reload}
        </button>
      )}
    </div>
  );
}

interface FormProps {
  detail: WardAssignmentDetail | null;
  mode: 'view' | 'edit';
  user: SignedIn | null;
  reload: () => void;
  /** Kept by the page: the form starts again on every new stamp, and the outcome of an action must survive it. */
  banner: Banner;
  setBanner: (b: Banner) => void;
  /** Kept by the page for the same reason: the slip dialog opens after a decision, which starts the form again. */
  slipOpen: boolean;
  setSlipOpen: (open: boolean) => void;
  /** Kept by the page: the dialog keeps what was typed while the request is read again under it. */
  onEditContacts: () => void;
  /** The reader is the shared desk at PC02: it enters for any ward unit and loses sight of a request once submitted. */
  intake: boolean;
  /** The shared desk submitted this request (`code`: its code; null when the server says it was submitted already). */
  onSubmittedAway: (id: string, code: string | null) => Promise<void>;
}

function WardAssignmentForm({ detail, mode, user, reload, banner, setBanner, slipOpen, setSlipOpen, onEditContacts, intake, onSubmittedAway }: FormProps) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const isNew = !detail;
  const can = detail?.can;
  const wardOfficer = !!user?.isWardOfficer && !!user.wardTeam;
  const editing = mode === 'edit' && (isNew || !!can?.edit);
  // PC02's part of the request (the review, the follow-up after approval) is written in its own blocks, whatever
  // the state of block 1: opened "to edit", the page says where the person's part is instead of looking read-only.
  const pc02Writes = !!can && [can.returnIt, can.approve, can.revokeReturn, can.cancelApproval, can.followUp, can.extend, can.complete, can.reopen].some(Boolean);
  const openedToEdit = mode === 'edit' && !isNew;
  // At the shared desk the account is not the officer: their name and phone are typed, never taken from the account.
  const blankForm = () => emptyForm(intake ? null : user);
  const [form, setForm] = useState<WardFormState>(() => (detail ? formFromDetail(detail) : blankForm()));
  // The shared desk names the request a re-assignment follows by its code; the server answers which request that is.
  const [previousCode, setPreviousCode] = useState(() => detail?.previousAssignment?.code ?? '');
  const [previousFound, setPreviousFound] = useState<string | null>(() => (detail?.previousAssignmentId ? (detail.previousAssignment?.code ?? null) : null));
  const [previousProblem, setPreviousProblem] = useState<string | null>(null);
  const [previousChecking, setPreviousChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<null | 'submit' | 'withdraw' | 'delete' | 'archive' | 'restore'>(null);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [purgeOpen, setPurgeOpen] = useState(false);
  /** The small dialog of the "ĐTV đề xuất" field: a new investigator (with the name typed) or the chosen one, corrected. */
  const [quick, setQuick] = useState<null | { investigator: WardInvestigator | null; suggestedName?: string }>(null);
  /** What was last asked of block 1: from then on what is wrong for it is said beside each field, until corrected. */
  const [attempt, setAttempt] = useState<null | 'save' | 'submit'>(null);
  /** Which action bar was pressed: the outcome is said there. */
  const pressed = useRef<'top' | 'bottom'>('top');
  /** The contact phones refused (here or by the server), each said next to its field. */
  const [badContacts, setBadContacts] = useState<ContactField[]>([]);
  // What the form started from: leaving is asked about only when something was typed since.
  const [startedFrom] = useState(() => JSON.stringify(form));
  // PC02's own typing (the review, the result) lives in its blocks: they say when something is not yet sent.
  const [reviewTyped, setReviewTyped] = useState(false);
  // "Rà soát đối tượng" before PC02 decides (like the petition's "Rà soát trùng"): opened by itself once per request
  // when some match is not concluded yet, and again when an approval is refused for one.
  const decidingNow = !!detail && detail.status === 'SUBMITTED' && !!detail.can?.approve;
  const [matchReviewOpen, setMatchReviewOpen] = useState(false);
  const pendingMatchesQ = useQuery({
    queryKey: ['ward-assignments', 'pending-matches', detail?.id ?? ''],
    queryFn: () => wardAlertsApi.subjectMatches(detail!.id),
    enabled: decidingNow,
    retry: false,
  });
  const unconcluded = (pendingMatchesQ.data ?? []).filter((m) => m.concluded === false).length;
  const openedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!decidingNow || !detail || openedFor.current === detail.id || unconcluded === 0) return;
    openedFor.current = detail.id;
    setMatchReviewOpen(true);
  }, [decidingNow, detail, unconcluded]);
  const matchesLoaded = (found: SubjectMatch[]) => qc.setQueryData(['ward-assignments', 'pending-matches', detail?.id ?? ''], found);
  const [resultTyped, setResultTyped] = useState(false);
  const problemContext = { needsUnit: isNew && !wardOfficer, intake, today: today() };
  const problems = editing && attempt ? fieldProblems(form, { to: attempt, ...problemContext }) : [];
  const errorOf = (testId: string) => problems.find((p) => p.testId === testId)?.message;
  const dirty = (editing && JSON.stringify(form) !== startedFrom) || reviewTyped || resultTyped;

  const teamId = detail?.assignedTeamId ?? (wardOfficer ? user!.wardTeam!.id : form.assignedTeamId);
  const units = useWardUnits(isNew && !wardOfficer);
  const investigatorsQ = useUnitInvestigators(teamId);
  const investigators = useMemo(() => investigatorsQ.data ?? [], [investigatorsQ.data]);
  const approvedQ = useApprovedOfUnit(teamId, editing && form.kind === 'REASSIGN' && !intake);
  const crimes = useCrimeOptions();
  const set = <K extends keyof WardFormState>(key: K, value: WardFormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const afterChange = useCallback(() => qc.invalidateQueries({ queryKey: WARD_QUERY_KEYS.all }), [qc]);
  /** A slip issued: the history shows its number. The banner stays (the dialog says what happened). */
  const reloadQuietly = () => void afterChange();

  const fail = (err: unknown, at: Slot) => {
    // An approval refused for an unconcluded match of the same identity number: the review opens again, on top.
    if (explainWardError(err).code === 'WARD_MATCH_REVIEW_REQUIRED') setMatchReviewOpen(true);
    setBanner(bannerOf(err, at));
  };

  // One write at a time: a second click or F2 while one runs would send it again with the same, soon stale, stamp
  // (or create a second draft). A ref, not the `busy` state: two events in one frame both see the old state.
  const inFlight = useRef(false);
  const exclusive = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (inFlight.current) return undefined;
    inFlight.current = true;
    setBusy(true);
    try {
      return await fn();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const runAt = (at: Slot): RunAction => async (fn, done, onRefused) =>
    (await exclusive(async () => {
      setBanner(null);
      try {
        await fn();
        await afterChange();
        if (done) setBanner({ kind: 'ok', text: done, at });
        return true;
      } catch (err) {
        fail(err, at);
        onRefused?.(explainWardError(err).message);
        return false;
      }
    })) ?? false;

  /** Says what is wrong beside each field and brings the first one into view; true when there is nothing. */
  const checked = (to: 'save' | 'submit'): boolean => {
    setAttempt(to);
    const wrongPhones = badPhones(form);
    setBadContacts(wrongPhones);
    const first = fieldProblems(form, { to, ...problemContext })[0]?.testId ?? (wrongPhones.length > 0 ? CONTACT_TEST_ID[wrongPhones[0]] : undefined);
    if (first) focusField(first);
    return !first;
  };

  /** Saves block 1 (create or update) and answers the stored record; null when refused (the banner says why). */
  const save = async (): Promise<{ id: string; updatedAt: string } | null> => {
    const payload = toPayload(form);
    try {
      if (isNew) return await wardAssignmentsApi.create({ ...payload, ...(wardOfficer ? {} : { assignedTeamId: form.assignedTeamId || null }) });
      return await wardAssignmentsApi.update(detail.id, payload, detail.updatedAt);
    } catch (err) {
      const refused = explainWardError(err).fields as ContactField[];
      if (refused.length > 0) {
        setBadContacts(refused);
        focusField(CONTACT_TEST_ID[refused[0]]);
      }
      fail(err, pressed.current);
      return null;
    }
  };

  /** To the list, which says what was done. A new request goes to the whole list: the filters may not show it. */
  const leave = (text: string) => navigate(isNew ? WARD_PATHS.list : wardListPath(), { state: { notice: { kind: 'ok', text } } });

  const onSaveDraft = () =>
    exclusive(async () => {
      setBanner(null);
      if (!checked('save')) return;
      const saved = await save();
      if (!saved) return;
      await afterChange();
      // As the petition form does: saved, back to the list.
      leave(L.form.savedNotSubmitted);
    });

  /** "Trình duyệt": what is missing is said before anything is asked or sent (the server checks the same). */
  const askSubmit = () => {
    if (inFlight.current) return;
    setBanner(null);
    if (editing && !checked('submit')) return;
    setConfirm('submit');
  };

  const onSubmit = () =>
    exclusive(async () => {
      const target = editing ? await save() : detail ? { id: detail.id, updatedAt: detail.updatedAt } : null;
      if (!target) return;
      let sent: { code?: string | null } | undefined;
      try {
        sent = await wardAssignmentsApi.submit(target.id, target.updatedAt);
      } catch (err) {
        // The shared desk no longer sees a request once it is submitted: "not found" on its own submission is a
        // second click after the first one went through.
        const refused = explainWardError(err);
        if (intake && refused.status === 404 && refused.code === 'WARD_ASSIGNMENT_NOT_FOUND') {
          await onSubmittedAway(target.id, null);
          return;
        }
        const why = bannerOf(err, pressed.current);
        await afterChange();
        // The draft was saved: from here on it is the stored request that is shown and corrected, still saying why.
        if (isNew) navigate(WARD_PATHS.edit(target.id), { replace: true, state: { banner: why } });
        else setBanner(why);
        return;
      }
      if (intake) {
        // Nothing of it is read again (the server would answer "not found"): on to the next officer's request.
        await onSubmittedAway(target.id, sent?.code ?? null);
        return;
      }
      await afterChange();
      const done = sent?.code ? I.submitted(sent.code) : L.form.submitted;
      if (editing || isNew) leave(done);
      else setBanner({ kind: 'ok', text: done, at: pressed.current });
    });

  const confirmed = async () => {
    if (!confirm) return;
    const which = confirm;
    setConfirm(null);
    if (which === 'submit') {
      await onSubmit();
      return;
    }
    if (!detail) return;
    const run = runAt(pressed.current);
    const stamp = detail.updatedAt;
    if (which === 'withdraw') await run(() => wardAssignmentsApi.withdraw(detail.id, stamp), L.form.done.withdraw);
    if (which === 'archive') await run(() => wardAssignmentsApi.archive(detail.id, stamp), L.form.done.archive);
    if (which === 'restore') await run(() => wardAssignmentsApi.restore(detail.id, stamp), L.form.done.restore);
    if (which === 'delete' && (await run(() => wardAssignmentsApi.remove(detail.id, stamp)))) leave(L.list.deleted);
  };

  const goList = () => navigate(wardListPath());
  /** "Hủy": what was typed and not saved is lost, so it is asked about; nothing typed, nothing asked. */
  const onCancel = () => {
    if (dirty && !window.confirm(L.form.cancelConfirm)) return;
    goList();
  };
  const onReset = () => {
    if (!window.confirm(L.form.resetConfirm)) return;
    setForm(blankForm());
    setPreviousCode('');
    setPreviousFound(null);
    setPreviousProblem(null);
    setAttempt(null);
    setBadContacts([]);
    setBanner(null);
  };
  /** "Kiểm tra": asks the server which approved request of the unit carries the code typed. */
  // What is on the screen now (the unit and the code typed): an answer about anything else is not applied, or the
  // form would name request A while the field shows code B.
  const previousAsked = useRef('');
  previousAsked.current = `${teamId}|${previousCode.trim()}`;
  const checkPrevious = async () => {
    const code = previousCode.trim();
    if (!teamId || !code || previousChecking) return;
    const asked = `${teamId}|${code}`;
    setPreviousChecking(true);
    setPreviousProblem(null);
    try {
      const found = await wardAssignmentsApi.previousByCode(teamId, code);
      if (previousAsked.current !== asked) return;
      setPreviousFound(found.code);
      set('previousAssignmentId', found.id);
    } catch (err) {
      if (previousAsked.current !== asked) return;
      const e = explainWardError(err);
      setPreviousFound(null);
      set('previousAssignmentId', '');
      setPreviousProblem(e.status === 404 ? I.previousNotFound : e.message);
    } finally {
      setPreviousChecking(false);
    }
  };
  const previousBlocked = !teamId ? I.previousPickUnitFirst : !previousCode.trim() ? I.previousTypeCodeFirst : null;
  const submittable = isNew || !!can?.submit;
  // The decision in force whose slip is printed: the latest one PC02 has not revoked.
  const latestDecision =
    (detail?.rounds ?? [])
      .flatMap((r) => r.decisions)
      .filter((d) => !d.revokedAt)
      .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt))[0] ?? null;
  const printable = !!detail && !!latestDecision && (!!can?.issueSlip || !!latestDecision.slipNumber);
  const { focusField, handleFormKeyDown } = useFormErrorNavigation(() => problems.map((p) => p.testId));
  useDauHieuDangSua(dirty);
  // The ways out this form does not own: the menu, the browser's Back, a reload, the tab closed.
  useLeaveGuard(dirty, L.form.leaveConfirm);
  /** "Tải lại" after a conflict starts the form again from what is stored: what was typed is lost, so it is asked. */
  const onReload = () => {
    if (dirty && !window.confirm(L.form.reloadConfirm)) return;
    reload();
  };
  const bannerAt = (at: Slot) => ((banner?.at ?? 'top') === at ? <BannerView banner={banner} onReload={onReload} /> : null);
  // "Hủy" is for something being written; a page only read is left by the arrow beside its title.
  const cancel = editing || decidingNow || can?.followUp ? onCancel : undefined;
  useFormShortcuts({
    onSave: editing ? () => void onSaveDraft() : undefined,
    onCancel,
    onExportDocs: printable ? () => setSlipOpen(true) : undefined,
    onDelete: () => setConfirm('delete'),
    canDelete: !!can?.delete,
    onReset: isNew ? onReset : undefined,
  });

  const describe: DescribeValue = (field, value) => {
    if (field === 'crimeId') return (crimes.data ?? []).find((c) => c.id === value)?.name ?? null;
    if (field === 'proposedInvestigatorId') return investigatorLabel(investigators.find((i) => i.id === value)) || null;
    return null;
  };

  const resubmit = (detail?.submissionCount ?? 0) > 0;
  const unitName = detail?.assignedTeam?.name ?? user?.wardTeam?.name ?? units.data.find((u) => u.id === form.assignedTeamId)?.name ?? '';
  const submitted = !!detail && detail.rounds.length > 0;
  const status = detail ? displayStatus(detail) : 'DRAFT';
  const returned = detail?.status === 'RETURNED';
  const lastReturn = returned ? [...detail.rounds].sort((a, b) => b.sequence - a.sequence)[0]?.decisions.filter((d) => !d.revokedAt).at(-1) : null;
  const activeInvestigators = investigators.filter((i) => i.isActive || i.id === form.proposedInvestigatorId);
  const chosenInvestigator = investigators.find((i) => i.id === form.proposedInvestigatorId) ?? null;
  const defaultFollowUpTeamId = user?.teams?.find((t) => t.teamId !== user.wardTeam?.id)?.teamId ?? null;

  const press = (at: '' | '-bottom', action: () => void) => {
    pressed.current = at === '' ? 'top' : 'bottom';
    action();
  };
  /** The buttons of one action bar. The page has two (top and bottom, as the petition form): `at` keeps their test ids apart. */
  const actions = (at: '' | '-bottom') => (
    <>
      {can?.withdraw && (
        <button type="button" data-testid={`ward-withdraw${at}`} className={BTN_SECONDARY} disabled={busy} onClick={() => press(at, () => setConfirm('withdraw'))}>
          {A.withdraw}
        </button>
      )}
      {can?.archive && (
        <button type="button" data-testid={`ward-archive${at}`} className={BTN_SECONDARY} disabled={busy} onClick={() => press(at, () => setConfirm('archive'))}>
          {A.archive}
        </button>
      )}
      {can?.restore && (
        <button type="button" data-testid={`ward-restore${at}`} className={BTN_SECONDARY} disabled={busy} onClick={() => press(at, () => setConfirm('restore'))}>
          {A.restore}
        </button>
      )}
      {can?.delete && (
        <button type="button" data-testid={`ward-delete${at}`} className={BTN_DANGER} disabled={busy} onClick={() => press(at, () => setConfirm('delete'))}>
          {A.delete}
        </button>
      )}
      {can?.deleteWithData && (
        <button type="button" data-testid={`ward-delete-with-data${at}`} className={BTN_DANGER} disabled={busy} onClick={() => setPurgeOpen(true)}>
          {A.deleteWithData}
        </button>
      )}
      {editing && (
        <button type="button" data-testid={`ward-save-draft${at}`} className={`${BTN_PRIMARY} flex min-h-[44px] items-center gap-2 disabled:opacity-50`} disabled={busy} onClick={() => press(at, () => void onSaveDraft())}>
          <Save className="h-4 w-4" aria-hidden="true" />
          {busy ? A.saving : isNew ? A.saveDraft : A.save}
        </button>
      )}
      {submittable && (
        <button
          type="button"
          data-testid={`ward-submit${at}`}
          className="flex min-h-[44px] items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
          disabled={busy}
          onClick={() => press(at, askSubmit)}
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          {resubmit ? A.resubmit : A.submit}
        </button>
      )}
    </>
  );
  const editAction = (at: '' | '-bottom') =>
    mode === 'view' && can?.edit ? { label: A.edit, testId: `ward-edit${at}`, onClick: () => navigate(WARD_PATHS.edit(detail!.id)) } : undefined;
  // Always there on a stored request, as "In chứng từ" on the petition form; while there is no slip to print it says why.
  const printBlocked = !detail ? null : !latestDecision ? L.list.actions.printNoDecision : !printable ? L.list.actions.printNotIssued : null;
  const printAction = (at: '' | '-bottom') =>
    detail ? { label: A.print, testId: `ward-print${at}`, onClick: () => setSlipOpen(true), disabled: !printable, title: printBlocked ?? undefined } : undefined;
  const count = L.form.submissionCount(detail?.submissionCount ?? 0);

  return (
    // Not a form element (the update-when-idle rule reads forms by its own mark, `useDauHieuDangSua`); the key handler
    // is the "next error" shortcut of the data-entry forms.
    <div data-testid="ward-assignment-form-page" className="space-y-4 p-4 sm:p-6" onKeyDown={handleFormKeyDown}>
      <FormActionBar
        title={isNew ? L.form.titleNew : editing || (openedToEdit && pc02Writes) ? L.form.titleEdit : L.form.titleView}
        subtitle={isNew ? `${L.form.subtitleNew} · ${L.form.codeLater}` : `${editing || (openedToEdit && pc02Writes) ? L.form.subtitleEdit(detail.code) : L.form.subtitleView(detail.code)} · ${count}`}
        onBack={onCancel}
        onCancel={cancel}
        editAction={editAction('')}
        printAction={printAction('')}
        saveAction={actions('')}
      />
      <div className="flex flex-wrap items-center gap-2">
        <WardStatusBadge status={status} testId="ward-status" />
        {detail?.submittedAt && (
          <span className="text-sm text-slate-600">
            {F.submittedAt}: {formatVNDate(detail.submittedAt)}
          </span>
        )}
      </div>

      {intake && (
        <p data-testid="ward-intake-notice" className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
          {I.formNotice}
        </p>
      )}
      {bannerAt('top')}
      {problems.length > 0 && (
        <div data-testid="validation-errors" role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <p className="font-semibold">{L.form.checkErrors}</p>
          <ul className="list-disc pl-5">
            {problems.map((p) => (
              <li key={p.testId}>{p.message}</li>
            ))}
          </ul>
        </div>
      )}
      {openedToEdit && !editing && (
        <p data-testid="ward-edit-scope" className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
          {pc02Writes ? L.form.editScopePc02 : L.form.editScopeNone}
        </p>
      )}
      {mode === 'view' && can?.edit && (
        <p data-testid="ward-viewing" className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
          {L.form.viewing}
        </p>
      )}
      {detail?.archivedAt && <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">{L.form.archivedBanner}</p>}
      {returned && (
        <div data-testid="ward-returned-banner" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p>{L.form.returnedBanner}</p>
          {lastReturn && (
            <>
              {(lastReturn.reasonText || lastReturn.reasonCode) && (
                <p className="mt-1">
                  <span className="font-semibold">{L.review.returnReason}: </span>
                  {[lastReturn.reasonCode, lastReturn.reasonText].filter(Boolean).join(' · ')}
                </p>
              )}
              {(lastReturn.requirements ?? []).length > 0 && (
                <ol className="mt-1 list-decimal pl-6">
                  {(lastReturn.requirements ?? []).map((q, i) => (
                    <li key={i}>{q}</li>
                  ))}
                </ol>
              )}
            </>
          )}
        </div>
      )}

      <CheDoXemProvider xem={!editing}>
        <section data-testid="ward-block-content" aria-labelledby="ward-block-content-title" className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <h2 id="ward-block-content-title" className="text-base font-semibold text-slate-800">
            {L.form.block1}
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {isNew && !wardOfficer ? (
              // Type to find, as "Nguồn đơn/Đơn vị giao" of the petition form. A unit is not created here: it is a
              // team of the organisation (bound to a ward and to permissions), made in the administration screens.
              <FKSelect
                label={F.unit}
                required
                error={errorOf('ward-unit')}
                testId="ward-unit"
                value={form.assignedTeamId}
                options={units.data.map((u) => ({ value: u.id, label: u.name }))}
                loading={units.isLoading}
                placeholder={F.unitPick}
                searchPlaceholder={F.unitSearch}
                onChange={(v) => {
                  setForm((f) => ({ ...f, assignedTeamId: v, proposedInvestigatorId: '', previousAssignmentId: '' }));
                  // The code typed stays; whether this unit has an approved request of that code is asked again.
                  setPreviousFound(null);
                  setPreviousProblem(null);
                }}
              />
            ) : (
              <div>
                <span className={LABEL_BASE}>
                  {F.unit}
                  <span className={LABEL_REQUIRED_MARKER}> *</span>
                </span>
                <p data-testid="ward-unit-fixed" className="py-2.5 text-sm font-medium text-slate-800">
                  {detail?.assignedTeam?.name ?? user?.wardTeam?.name ?? ''}
                </p>
              </div>
            )}
            <div className="flex flex-wrap gap-6">
              <div>
                <span className={LABEL_BASE}>
                  {F.caseType}
                  <span className={LABEL_REQUIRED_MARKER}> *</span>
                </span>
                <Segmented<WardCaseType> name={F.caseType} testId="ward-case-type" value={form.caseType} options={L.caseType} onChange={(v) => set('caseType', v)} />
              </div>
              <div>
                <span className={LABEL_BASE}>
                  {F.kind}
                  <span className={LABEL_REQUIRED_MARKER}> *</span>
                </span>
                <Segmented<WardKind> name={F.kind} testId="ward-kind" value={form.kind} options={L.kind} onChange={(v) => set('kind', v)} />
              </div>
            </div>

            {form.kind === 'REASSIGN' && (
              <>
                {intake ? (
                  // The shared desk reads no approved request: the one re-assigned is named by its code, and the server
                  // answers which request of the unit that is.
                  <div>
                    <span className={LABEL_BASE}>
                      {F.previous}
                      <span className={LABEL_REQUIRED_MARKER}> *</span>
                    </span>
                    <div className="flex items-start gap-2">
                      <input
                        data-testid="ward-previous-code"
                        aria-label={I.previousCodeLabel}
                        className={`${INPUT_BASE} min-w-0 flex-1`}
                        readOnly={!editing}
                        placeholder={editing ? I.previousCodePlaceholder : undefined}
                        value={previousCode}
                        onChange={(e) => {
                          // Another code is another request: what was found for the old one no longer stands.
                          setPreviousCode(e.target.value);
                          setPreviousFound(null);
                          setPreviousProblem(null);
                          set('previousAssignmentId', '');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing && editing) {
                            e.preventDefault();
                            void checkPrevious();
                          }
                        }}
                      />
                      {editing && (
                        <button
                          type="button"
                          data-testid="ward-previous-check"
                          className={`${BTN_SECONDARY} flex-shrink-0 disabled:opacity-50`}
                          disabled={!!previousBlocked || previousChecking}
                          title={previousBlocked ?? undefined}
                          onClick={() => void checkPrevious()}
                        >
                          {previousChecking ? I.previousChecking : I.previousCheck}
                        </button>
                      )}
                    </div>
                    {form.previousAssignmentId && previousFound && (
                      <span data-testid="ward-previous-found" role="status" className="mt-1 block text-xs text-green-700">
                        {I.previousFound(previousFound)}
                      </span>
                    )}
                    {!previousProblem && errorOf('ward-previous-code') && <span className={`block ${FIELD_ERROR_TEXT}`}>{errorOf('ward-previous-code')}</span>}
                    {previousProblem && (
                      <span data-testid="ward-previous-problem" role="alert" className="mt-1 block text-xs text-red-700">
                        {previousProblem}
                      </span>
                    )}
                  </div>
                ) : (
                  <Labelled label={F.previous} required error={errorOf('ward-previous')}>
                    <select data-testid="ward-previous" className={SELECT_BASE} disabled={!editing} value={form.previousAssignmentId} onChange={(e) => set('previousAssignmentId', e.target.value)}>
                      <option value="">{F.previousPick}</option>
                      {form.previousAssignmentId && !(approvedQ.data ?? []).some((r) => r.id === form.previousAssignmentId) && (
                        <option value={form.previousAssignmentId}>{form.previousAssignmentId}</option>
                      )}
                      {(approvedQ.data ?? [])
                        .filter((r) => r.id !== detail?.id)
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.code} · {r.summary}
                          </option>
                        ))}
                    </select>
                    {editing && approvedQ.isSuccess && approvedQ.data.length === 0 && <span className="mt-1 block text-xs text-slate-500">{F.previousNone}</span>}
                  </Labelled>
                )}
                <Labelled label={F.reassignReason} required error={errorOf('ward-reassign-reason')}>
                  <textarea data-testid="ward-reassign-reason" rows={2} className={TEXTAREA_BASE} readOnly={!editing} value={form.reassignReason} onChange={(e) => set('reassignReason', e.target.value)} />
                </Labelled>
              </>
            )}

            <CrimeSelect label={F.crime} required error={errorOf('ward-crime')} value={form.crimeId} onChange={(v) => set('crimeId', v)} testId="ward-crime" />
            <Labelled label={F.crimeOther}>
              <input data-testid="ward-crime-other" className={INPUT_BASE} readOnly={!editing} value={form.crimeOther} onChange={(e) => set('crimeOther', e.target.value)} />
            </Labelled>
            <div className="md:col-span-2">
              <Labelled label={F.summary} required hint={F.summaryHint} error={errorOf('ward-summary')}>
                <input data-testid="ward-summary" className={INPUT_BASE} readOnly={!editing} maxLength={500} value={form.summary} onChange={(e) => set('summary', e.target.value)} />
              </Labelled>
            </div>
            <div className="md:col-span-2">
              <Labelled label={F.content} required error={errorOf('ward-content')}>
                <textarea data-testid="ward-content" rows={5} className={TEXTAREA_BASE} readOnly={!editing} value={form.content} onChange={(e) => set('content', e.target.value)} />
              </Labelled>
            </div>
            <Labelled label={F.discoveredOn} error={errorOf('ward-discovered-on')}>
              <input type="date" data-testid="ward-discovered-on" max={problemContext.today} className={`${INPUT_BASE} max-w-[12rem]`} readOnly={!editing} value={form.discoveredOn} onChange={(e) => set('discoveredOn', e.target.value)} />
            </Labelled>
            <Labelled label={F.place} required error={errorOf('ward-place')}>
              <input data-testid="ward-place" className={INPUT_BASE} readOnly={!editing} value={form.place} onChange={(e) => set('place', e.target.value)} />
            </Labelled>
          </div>

          <div>
            <span className={LABEL_BASE}>
              {F.subjects}
              <span className={LABEL_REQUIRED_MARKER}> *</span>
            </span>
            <SubjectsTable
              rows={form.subjects}
              unknown={form.subjectsUnknown}
              badBirthYears={badBirthYearRows(form)}
              onRowsChange={(rows) => set('subjects', rows)}
              onUnknownChange={(v) => set('subjectsUnknown', v)}
            />
            {errorOf('ward-subjects') && <p role="alert" className={FIELD_ERROR_TEXT}>{errorOf('ward-subjects')}</p>}
            {detail?.id && <SubjectMatches assignmentId={detail.id} canConclude={detail.can.review} />}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  {/* Type to find; nobody of that name → Enter (or "Tạo mới") opens the dialog with the name typed. */}
                  <FKSelect
                    label={F.proposedInvestigator}
                    required
                    error={errorOf('ward-proposed-investigator')}
                    testId="ward-proposed-investigator"
                    value={form.proposedInvestigatorId}
                    options={activeInvestigators.map((i) => ({ value: i.id, label: investigatorLabel(i) }))}
                    loading={investigatorsQ.isLoading}
                    disabled={!teamId}
                    placeholder={teamId ? F.investigatorPick : F.investigatorPickUnitFirst}
                    searchPlaceholder={F.investigatorSearch}
                    onChange={(v) => set('proposedInvestigatorId', v)}
                    canCreate={editing && !!teamId}
                    onCreateNew={(typed) => setQuick({ investigator: null, suggestedName: typed })}
                  />
                </div>
                {/* The shared desk adds investigators; correcting or stopping one is the unit's and PC02's. */}
                {editing && chosenInvestigator && !intake && (
                  <button
                    type="button"
                    data-testid="ward-edit-investigator"
                    className={`${BTN_ICON_BLUE} mb-1.5`}
                    title={F.investigatorEdit}
                    aria-label={F.investigatorEdit}
                    onClick={() => setQuick({ investigator: chosenInvestigator })}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500">{F.proposedInvestigatorHint}</p>
              {(editing || !!can?.review) && !intake && (
                <button type="button" data-testid="ward-open-directory" className="mt-1 text-sm text-blue-700 hover:underline disabled:text-slate-400" disabled={!teamId} onClick={() => setDirectoryOpen(true)}>
                  {L.investigators.open}
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Labelled label={F.entryOfficerName} required error={errorOf('ward-entry-officer')}>
                <input data-testid="ward-entry-officer" className={INPUT_BASE} readOnly={!editing} value={form.entryOfficerName} onChange={(e) => set('entryOfficerName', e.target.value)} />
              </Labelled>
              <Labelled label={F.entryOfficerPhone} required={intake} error={errorOf('ward-entry-phone')}>
                <input data-testid="ward-entry-phone" className={INPUT_BASE} readOnly={!editing} value={form.entryOfficerPhone} onChange={(e) => set('entryOfficerPhone', e.target.value)} />
              </Labelled>
            </div>
            <div className="md:col-span-2">
              <Labelled label={F.unitNote}>
                <textarea data-testid="ward-unit-note" rows={2} className={TEXTAREA_BASE} readOnly={!editing} value={form.unitNote} onChange={(e) => set('unitNote', e.target.value)} />
              </Labelled>
            </div>
          </div>
        </section>
      </CheDoXemProvider>

      <ContactsBlock
        detail={detail}
        editing={editing}
        values={contactValues(form)}
        errors={badContacts}
        onChange={(field, value) => {
          set(field, value);
          setBadContacts((bad) => bad.filter((f) => f !== field));
        }}
        onUpdate={onEditContacts}
        unsaved={reviewTyped || resultTyped}
        notice={bannerAt('contacts')}
      />

      {submitted && detail && (
        <>
          {decidingNow && (pendingMatchesQ.data?.length ?? 0) > 0 && (
            <button type="button" data-testid="ward-subject-review-open" className={BTN_SECONDARY} onClick={() => setMatchReviewOpen(true)}>
              {unconcluded > 0 ? TA.review.openCount(unconcluded) : TA.review.open}
            </button>
          )}
          {matchReviewOpen && (
            <SubjectReviewDialog assignmentId={detail.id} canConclude={!!detail.can.review} onClose={() => setMatchReviewOpen(false)} onLoaded={matchesLoaded} />
          )}
          <ReviewBlock
            key={`review-${detail.updatedAt}`}
            detail={detail}
            investigators={investigators}
            defaultFollowUpTeamId={defaultFollowUpTeamId}
            run={runAt('review')}
            notice={bannerAt('review')}
            busy={busy}
            // Returned or approved: the slip of that decision is what PC02 prints next.
            onDecided={() => setSlipOpen(true)}
            onDirtyChange={setReviewTyped}
          />
          <FollowUpBlock key={`follow-${detail.updatedAt}`} detail={detail} run={runAt('result')} notice={bannerAt('result')} busy={busy} onFilesChanged={reload} onDirtyChange={setResultTyped} />
        </>
      )}
      {detail && (
        <RoundHistory
          rounds={detail.rounds}
          describe={describe}
          contactsNow={detail.status === 'APPROVED' ? contactValues(detail) : undefined}
          slip={{ assignmentId: detail.id, canIssue: !!detail.can.issueSlip, onChanged: reload }}
        />
      )}

      {bannerAt('bottom')}
      <FormActionBar actionsOnly testId="form-action-bar-bottom" cancelTestId="form-action-cancel-bottom" onCancel={cancel} editAction={editAction('-bottom')} printAction={printAction('-bottom')} saveAction={actions('-bottom')} />

      {quick && (
        <InvestigatorQuickDialog
          teamId={teamId}
          investigator={quick.investigator}
          suggestedName={quick.suggestedName}
          known={investigators}
          createOnly={intake}
          onClose={() => setQuick(null)}
          onSaved={(inv) => {
            // Created, or corrected and still in use: the field names them. Stopped: the field lets go of them.
            if (editing) set('proposedInvestigatorId', inv.isActive ? inv.id : '');
          }}
        />
      )}
      {slipOpen && detail && latestDecision && (
        <RequestSlipDialog
          assignmentId={detail.id}
          decision={{ id: latestDecision.id, kind: latestDecision.kind, slipNumber: latestDecision.slipNumber }}
          canIssue={!!can?.issueSlip}
          onClose={() => setSlipOpen(false)}
          onChanged={reloadQuietly}
        />
      )}
      <InvestigatorDirectoryDialog
        open={directoryOpen}
        teamId={teamId}
        onClose={() => setDirectoryOpen(false)}
        onCreated={(inv) => {
          if (editing) set('proposedInvestigatorId', inv.id);
        }}
      />
      <ConfirmModal
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        onConfirm={() => void confirmed()}
        title={confirm === 'submit' ? L.form.confirm.submitTitle : L.form.confirm.title}
        message={confirm === 'submit' ? L.form.confirm[intake ? 'submitIntake' : 'submit'](form.summary.trim(), unitName) : confirm ? L.form.confirm[confirm] : ''}
        confirmLabel={confirm === 'submit' ? (resubmit ? A.resubmit : A.submit) : L.form.confirm.yes}
        cancelLabel={L.form.confirm.cancel}
        variant={confirm === 'delete' ? 'danger' : 'default'}
      />
      {detail && purgeOpen && <DeleteWithDataDialog detail={detail} onClose={() => setPurgeOpen(false)} onDone={() => leave(L.form.done.deletedWithData)} />}
    </div>
  );
}

/** Admin: delete the request with all its data. Says how many records go, and asks for the code typed again. */
function DeleteWithDataDialog({ detail, onClose, onDone }: { detail: WardAssignmentDetail; onClose: () => void; onDone: () => void }) {
  const D = L.form.deleteWithData;
  const qc = useQueryClient();
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const impact = useQuery({ queryKey: ['ward-assignments', 'impact', detail.id], queryFn: () => wardAssignmentsApi.deletionImpact(detail.id), retry: false });
  const code = detail.code ?? '';
  const go = async () => {
    setBusy(true);
    try {
      await wardAssignmentsApi.removeWithData(detail.id, typed.trim(), detail.updatedAt);
      await qc.invalidateQueries({ queryKey: WARD_QUERY_KEYS.all });
      onDone();
    } catch (err) {
      setError(explainWardError(err).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={D.title}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>
            {L.form.confirm.cancel}
          </button>
          <button type="button" data-testid="ward-purge-confirm" className={BTN_DANGER} disabled={busy || !impact.isSuccess || typed.trim() !== code} onClick={() => void go()}>
            {D.confirm}
          </button>
        </div>
      }
    >
      <div data-testid="ward-purge" className="space-y-3 text-sm">
        <p>{D.intro}</p>
        {impact.isLoading ? (
          <p className="flex items-center gap-2 text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            {D.counting}
          </p>
        ) : impact.data ? (
          <ul className="list-disc pl-5">
            {(Object.keys(D.lines) as (keyof typeof D.lines)[]).map((k) => (
              <li key={k}>{D.lines[k](impact.data[k] ?? 0)}</li>
            ))}
          </ul>
        ) : (
          impact.isError && <p className="text-red-700">{explainWardError(impact.error).message}</p>
        )}
        <label className="block">
          <span className={LABEL_BASE}>{D.typeCode(code)}</span>
          <input data-testid="ward-purge-code" className={INPUT_BASE} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </label>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

export default function WardAssignmentFormPage({ mode }: { mode: 'view' | 'edit' }) {
  const { id } = useParams<{ id: string }>();
  const user = authStore.getUser() as SignedIn | null;
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const viewer = useWardViewer();
  // The request the shared desk has just submitted: it is no longer this account's to read, so it is not read again.
  const [submittedAway, setSubmittedAway] = useState<string | null>(null);
  // A banner handed over by the page that moved here (a new draft saved, its submission refused).
  const [banner, setBanner] = useState<Banner>(() => (location.state as { banner?: Banner } | null)?.banner ?? null);
  const [slipOpen, setSlipOpen] = useState(false);
  const [contactsOpen, setContactsOpen] = useState(false);
  const detailQ = useQuery({
    queryKey: WARD_QUERY_KEYS.detail(id ?? ''),
    queryFn: () => wardAssignmentsApi.get(id!),
    enabled: !!id && id !== submittedAway,
    retry: false,
    // Read fresh every time the page opens: its stamp and `can` are what every write is sent with. No refetch on
    // window focus: a new stamp starts the form again, and that must not happen under the person's typing.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });

  const onSubmittedAway = async (submittedId: string, code: string | null) => {
    // Out of the cache BEFORE the others are read again: a refetch of it would answer "not found" over the form.
    setSubmittedAway(submittedId);
    qc.removeQueries({ queryKey: WARD_QUERY_KEYS.detail(submittedId) });
    await qc.invalidateQueries({ queryKey: WARD_QUERY_KEYS.all });
    const done: Banner = { kind: 'ok', text: code ? I.submitted(code) : I.alreadySubmitted };
    // Both ways: this page stays mounted when the person was already on the new form, and starts again otherwise.
    setBanner(done);
    navigate(WARD_PATHS.create, { state: { banner: done, blank: Date.now() } });
  };

  // The form starts from who is reading (the shared desk's new form is not prefilled from the account): it waits for
  // that answer. A request the shared desk has just submitted is not shown again while the page moves on.
  if ((id && detailQ.isLoading) || !viewer.settled || (id && id === submittedAway)) {
    return (
      <div data-testid="ward-form-loading" className="flex items-center gap-2 p-6 text-slate-600">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
        {L.form.loading}
      </div>
    );
  }
  if (id && detailQ.isError) {
    const { status } = explainWardError(detailQ.error);
    const absent = status === 404 || status === 403;
    return (
      <div data-testid="ward-form-error" role="alert" className="m-6 flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        <AlertCircle className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
        {/* One answer of the server for "does not exist" and "not yours to read" (it does not say which): both are said. */}
        <div className="flex-1">
          <p>{absent ? L.form.notFound : L.form.loadFailed}</p>
          {absent && <p className="mt-1">{L.form.notFoundHint}</p>}
        </div>
        {!absent && (
          <button type="button" className={BTN_SECONDARY} onClick={() => void detailQ.refetch()}>
            {L.list.retry}
          </button>
        )}
        <button type="button" data-testid="ward-back-to-list" className={BTN_SECONDARY} onClick={() => navigate(wardListPath())}>
          {L.form.backToList}
        </button>
      </div>
    );
  }
  const detail = id ? (detailQ.data ?? null) : null;
  // A blank form after each submission of the shared desk, also when the address stays "new".
  const blank = (location.state as { blank?: number } | null)?.blank;
  return (
    <>
      <WardAssignmentForm
        // A new stamp (after an action, or a reload after a conflict) starts the form again from what is stored.
        key={detail?.updatedAt ?? `new:${blank ?? ''}`}
        intake={viewer.intake || detail?.intake === true}
        onSubmittedAway={onSubmittedAway}
        detail={detail}
        mode={mode}
        user={user}
        banner={banner}
        setBanner={setBanner}
        slipOpen={slipOpen}
        setSlipOpen={setSlipOpen}
        onEditContacts={() => {
          setBanner(null);
          setContactsOpen(true);
        }}
        reload={() => {
          setBanner(null);
          void detailQ.refetch();
        }}
      />
      {contactsOpen && detail && (
        <ContactsDialog
          detail={detail}
          onClose={() => setContactsOpen(false)}
          onSaved={() => {
            setContactsOpen(false);
            setBanner({ kind: 'ok', text: L.contacts.saved, at: 'contacts' });
          }}
        />
      )}
    </>
  );
}
