/**
 * AC-28: "Tạm đình chỉ", "Đình chỉ" and the restoration out of them, for a case the governed workflow has not taken over
 * (decided per case by the caller, `opensDirectStayDialog`). It goes through `PUT /cases/:id`, whose status change
 * opens or closes the register entry through the register's one door in the same transaction (BR-03), and says the
 * register code once saved.
 *
 * The decision of THIS time is typed every time: none of its cells is filled from the case, because the columns of the
 * case may hold the decision of an earlier stay (the server leaves such a cell off the entry, decisions 14/12/2026). Only
 * what the dialog asks is sent; every other column of the case stays as it is.
 *
 * A move that opens an entry also carries the register's own cells, the group of a legal action's form (a dialog like
 * L1's): classification, day it happened, custody, file status and accused. They are filled from what the case holds, as
 * L1 fills them from the incident; a move from suspension to discontinuance leaves custody empty, so that the register
 * keeps the suspension entry's.
 *
 * Nothing typed is thrown away unasked (Escape, the backdrop, the close button, "Huỷ", "back", a reload). A refusal is
 * said above the buttons; a case changed meanwhile is read again here on "Tải lại": what was typed stays and the newer
 * stamp is the one sent.
 */
import { formatHoSoCode } from '@/components/shared/ListPageShell/hoSoCode';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { formatVNDate, toDateInput, today } from '@/lib/dates';
import { useLeaveGuard } from '@/lib/useLeaveGuard';
import { useCatalog } from '@/hooks/useCatalog';
import { FKSelect } from '@/components/FKSelect';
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
import { CaseStatus, StayRegisterKind, type CapDoToiPham } from '@/shared/enums/generated';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { STAY_QUERY_KEYS } from '../api';
import { explainStayError, type StayExplainedError } from '../errors';
import { STAY_PATHS } from '../menu';
import { caseStayMove, type CaseStayMove } from '../caseStayMove';
import { useCanOpenRegister } from '../useRegisterLink';
import { useRecordRestoreBlock } from '../useRecordRestoreBlock';
import { useRevealRefusal } from '../useRevealRefusal';
import { RegisterFieldGroup, type RegisterGroupErrors } from './RegisterFieldGroup';
import { RestoreBlockedNotice } from './RestoreBlockedNotice';
import { cleanRegisterGroup, DIRECT_STAY_LAYOUTS, type RegisterGroupValue } from './registerGroup';

const T = L.stayCase;
/** The longest decision number the register keeps (`DECISION_NUMBER_MAX_LENGTH` of `stay-entry.rules.ts`). */
const DECISION_NUMBER_MAX_LENGTH = 50;
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The case labels of the statuses the dialog names (the case screens' own words). */
const CASE_STATUS_LABEL: Record<string, string> = {
  TIEP_NHAN: 'Tiếp nhận',
  DANG_XAC_MINH: 'Đang xác minh',
  DA_XAC_MINH: 'Đã xác minh',
  DANG_DIEU_TRA: 'Đang điều tra',
  TAM_DINH_CHI: 'Tạm đình chỉ',
  DINH_CHI: 'Đình chỉ',
  DA_KET_LUAN: 'Đã kết luận',
  DANG_TRUY_TO: 'Đang truy tố',
  DANG_XET_XU: 'Đang xét xử',
  DA_LUU_TRU: 'Đã lưu trữ',
  KHOI_TO: 'Khởi tố vụ án',
  DA_KET_THUC: 'Đã kết thúc',
};
const statusLabel = (status: string) => CASE_STATUS_LABEL[status] ?? status;

/** The cells of the case the dialog reads (`GET /cases/:id`). */
export interface CaseForStay {
  id: string;
  updatedAt: string;
  status: string;
  caseCode?: string | null;
  name?: string | null;
  receiveDate?: string | null;
  ngayTamDinhChi?: string | null;
  ngayDinhChiVuAn?: string | null;
  capDoToiPham?: CapDoToiPham | null;
  ngayXayRa?: string | null;
  assignedTeamId?: string | null;
  investigatorId?: string | null;
}

/** What `PUT /cases/:id` answers for a status change that moved a register entry. */
export interface StayCaseResponse {
  success: boolean;
  data: CaseForStay & {
    stayEntry?: { id: string; code: string; register: StayRegisterKind; previousEntry?: { id: string; code: string } };
  };
}

type Cell =
  | 'decisionNumber'
  | 'decisionDate'
  | 'reasons'
  | 'basis'
  | 'restoreNumber'
  | 'restoreDate'
  | 'restoreBasis'
  | keyof RegisterGroupErrors;
type CellErrors = Partial<Record<Cell, string>>;

/** The cells the server names in `details[].field`, as the cells of this dialog. */
const CELL_OF_SERVER_FIELD: Record<string, Cell> = {
  decisionNumber: 'decisionNumber',
  decisionDate: 'decisionDate',
  reasonCodes: 'reasons',
  legalBasisClause: 'basis',
  restoreDecisionNumber: 'restoreNumber',
  restoreDecisionDate: 'restoreDate',
  restoreBasis: 'restoreBasis',
  occurredOn: 'occurredOn',
  assignedTeamId: 'assignedTeamId',
  custodyOfficerId: 'custodyOfficerId',
  fileStatusId: 'fileStatusId',
};

interface Values {
  decisionNumber: string;
  decisionDate: string;
  reasons: string[];
  basis: string;
  restoreNumber: string;
  restoreDate: string;
  restoreBasis: string;
  restoreResult: string;
}

/** Every cell empty: a decision of an earlier stay is never offered (finding of Task 40, decisions 14/12/2026). */
const EMPTY: Values = {
  decisionNumber: '',
  decisionDate: '',
  reasons: [],
  basis: '',
  restoreNumber: '',
  restoreDate: '',
  restoreBasis: '',
  restoreResult: '',
};

const hasTyped = (values: Values) => JSON.stringify(values) !== JSON.stringify(EMPTY);

/** The day of the decision the restoration ends: the suspension's or the discontinuance's, as the case holds it. */
function stayDayOf(record: CaseForStay): string {
  if (record.status === CaseStatus.TAM_DINH_CHI) return toDateInput(record.ngayTamDinhChi);
  if (record.status === CaseStatus.DINH_CHI) return toDateInput(record.ngayDinhChiVuAn);
  return '';
}

/** The cells of the register group the case holds, '' for none. */
const registerCellsOf = (record: CaseForStay) => ({
  severity: record.capDoToiPham ?? '',
  occurredOn: toDateInput(record.ngayXayRa),
  assignedTeamId: record.assignedTeamId ?? '',
  custodyOfficerId: record.investigatorId ?? '',
});
type CellOfCase = keyof ReturnType<typeof registerCellsOf>;

/** The group as the dialog opens: what is the case's own. Custody is filled by the group, from the choices it offers. */
function filledRegister(record: CaseForStay): RegisterGroupValue {
  const { severity, occurredOn } = registerCellsOf(record);
  return { ...(severity && { severity }), ...(occurredOn && { occurredOn }) };
}

/** What was chosen, with the cells left as the old reading had them taken from the new one. */
function registerOnNewerRecord(group: RegisterGroupValue, before: CaseForStay, after: CaseForStay): RegisterGroupValue {
  const was = registerCellsOf(before);
  const is = registerCellsOf(after);
  const next = { ...group };
  for (const key of ['severity', 'occurredOn'] as const) if ((group[key] ?? '') === was[key]) next[key] = is[key];
  // Emptied of the old default: the group fills it again with the new one.
  for (const key of ['assignedTeamId', 'custodyOfficerId'] as const) if (group[key] === was[key]) delete next[key];
  return next;
}

/** Whether the person has put anything in the group that closing the dialog would lose. */
function registerTyped(group: RegisterGroupValue, record: CaseForStay): boolean {
  const own = registerCellsOf(record);
  const changed = (Object.keys(own) as CellOfCase[]).some((key) => group[key] !== undefined && group[key] !== own[key]);
  return changed || Boolean(group.fileStatusId) || (group.accused?.length ?? 0) > 0;
}

/**
 * The `register` object of the body, `undefined` when nothing is left. The classification and the day are sent only when
 * changed: sent as the case holds them, the register would judge them again and an old value would block the move.
 */
function registerToSend(group: RegisterGroupValue, record: CaseForStay): RegisterGroupValue | undefined {
  const own = registerCellsOf(record);
  const changed = { ...group };
  for (const key of ['severity', 'occurredOn'] as const) if (changed[key] === own[key]) delete changed[key];
  return cleanRegisterGroup(changed);
}

const tooLong = (text: string) => [...text].length > DECISION_NUMBER_MAX_LENGTH;

/** The refusals the dialog gives before sending (the server checks the same again). */
function checkValues(
  values: Values,
  register: RegisterGroupValue,
  record: CaseForStay,
  move: CaseStayMove,
): CellErrors {
  const found: CellErrors = {};
  if (move.restores) {
    const number = values.restoreNumber.trim();
    if (!number) found.restoreNumber = T.required;
    else if (tooLong(number)) found.restoreNumber = L.errors.STAY_DECISION_NUMBER_TOO_LONG;
    const stayDay = stayDayOf(record);
    if (!values.restoreDate) found.restoreDate = T.required;
    else if (values.restoreDate > today()) found.restoreDate = T.restoreDateInFuture;
    else if (stayDay && values.restoreDate < stayDay)
      found.restoreDate = T.restoreDateBeforeStay(formatVNDate(stayDay));
    if (!values.restoreBasis.trim()) found.restoreBasis = T.required;
  }
  if (move.opens) {
    const number = values.decisionNumber.trim();
    if (!number) found.decisionNumber = T.required;
    else if (tooLong(number)) found.decisionNumber = L.errors.STAY_DECISION_NUMBER_TOO_LONG;
    const receivedOn = toDateInput(record.receiveDate);
    if (!values.decisionDate) found.decisionDate = T.required;
    else if (values.decisionDate > today()) found.decisionDate = L.errors.STAY_DECISION_DATE_IN_FUTURE;
    else if (receivedOn && values.decisionDate < receivedOn)
      found.decisionDate = L.errors.STAY_DECISION_DATE_BEFORE_RECEIPT;
    if (move.opens === StayRegisterKind.SUSPENSION) {
      if (values.reasons.length === 0) found.reasons = T.requiredReason;
    } else {
      // A discontinuance that ends a suspension is not dated before it (the server refuses it too).
      const suspendedOn = move.moves ? toDateInput(record.ngayTamDinhChi) : '';
      if (!found.decisionDate && suspendedOn && values.decisionDate < suspendedOn)
        found.decisionDate = T.discontinueDateBeforeSuspension(formatVNDate(suspendedOn));
    }
    if (!values.basis.trim()) found.basis = T.required;
    // The day it happened, when changed, as an edit of the case judges it: against the receipt, else against today.
    const occurred = register.occurredOn;
    if (occurred && occurred !== toDateInput(record.ngayXayRa)) {
      if (receivedOn && occurred > receivedOn) found.occurredOn = L.errors.STAY_OCCURRED_AFTER_RECEIPT;
      else if (!receivedOn && occurred > today()) found.occurredOn = L.errors.STAY_OCCURRED_IN_FUTURE;
    }
  }
  return found;
}

/** The body of `PUT /cases/:id`: the status, the cells this move needs, and nothing else of the case. */
function stayCaseBody(
  values: Values,
  move: CaseStayMove,
  target: string,
  expectedUpdatedAt: string,
  extra: Record<string, unknown> = {},
  register?: RegisterGroupValue,
): Record<string, unknown> {
  return {
    ...extra,
    status: target,
    // Every cell above was typed in this dialog, which starts empty: the server takes them as this decision's.
    decisionTypedNow: true,
    ...(move.restores && {
      soQuyetDinhPhucHoi: values.restoreNumber.trim(),
      ngayPhucHoi: values.restoreDate,
      canCuPhucHoiVuAn: values.restoreBasis.trim(),
      ...(values.restoreResult && { ketQuaPhucHoiVuAn: values.restoreResult }),
    }),
    ...(move.opens === StayRegisterKind.SUSPENSION && {
      soQuyetDinhTamDinhChi: values.decisionNumber.trim(),
      ngayTamDinhChi: values.decisionDate,
      lyDoTamDinhChiVuAn: values.reasons,
      canCuTamDinhChiVuAn: values.basis.trim(),
    }),
    ...(move.opens === StayRegisterKind.DISCONTINUATION && {
      soQDDinhChiVuAn: values.decisionNumber.trim(),
      ngayDinhChiVuAn: values.decisionDate,
      canCuDinhChiVuAn: values.basis.trim(),
    }),
    ...(register && { register }),
    expectedUpdatedAt,
  };
}

function titleOf(move: CaseStayMove): string {
  if (move.opens === StayRegisterKind.SUSPENSION) return move.restores ? T.titles.restoreAndSuspend : T.titles.suspend;
  if (move.opens === StayRegisterKind.DISCONTINUATION) return T.titles.discontinue;
  return T.titles.restore;
}

/** A refusal of the case route with no register code: a stale stamp is a 409 of the case itself. */
function explainCaseError(error: unknown): StayExplainedError {
  const explained = explainStayError(error);
  if (explained.status === 409 && !explained.conflict && explained.code === 'CONFLICT')
    return { ...explained, conflict: true, message: T.changedMeanwhile };
  if (explained.conflict) return { ...explained, message: T.changedMeanwhile };
  return explained;
}

function Field({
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

export interface StayCaseDialogProps {
  caseId: string;
  /** The status the case is to take: Tạm đình chỉ, Đình chỉ, or the one it goes back to. */
  targetStatus: string;
  /** The case's `updatedAt` as the screen behind read it: a change made since is refused with 409. */
  expectedUpdatedAt?: string | null;
  /** Other cells the screen behind sends with the status (the deadline of "Cập nhật tiến độ"). */
  extra?: Record<string, unknown>;
  onClose: () => void;
  /** Saved: the screen behind shows the case as answered (the notice stays until the person closes it). */
  onSaved?: (response: StayCaseResponse) => void;
  /** The case changed meanwhile and the dialog read it again: the screen behind is out of date too. */
  onReload?: (newer: CaseForStay) => void;
}

export function StayCaseDialog({
  caseId,
  targetStatus,
  expectedUpdatedAt,
  extra,
  onClose,
  onSaved,
  onReload,
}: StayCaseDialogProps) {
  const titleId = useId();
  const queryClient = useQueryClient();
  const { options: reasonCatalog } = useCatalog('LY_DO_TAM_DINH_CHI_VU_AN');
  const { options: resultCatalog } = useCatalog('KET_QUA_PHUC_HOI_VU_AN');
  const caseQ = useQuery({
    queryKey: ['cases', caseId, 'for-stay'],
    queryFn: async () => {
      const res = await api.get<{ data: CaseForStay }>(`/cases/${encodeURIComponent(caseId)}`);
      return res.data.data;
    },
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });

  // The reading of the case the dialog stands on; a later one replaces it only through "Tải lại".
  const [filledFrom, setFilledFrom] = useState<CaseForStay | null>(null);
  const [reloaded, setReloaded] = useState(false);
  const [values, setValues] = useState<Values>(EMPTY);
  const [register, setRegister] = useState<RegisterGroupValue>({});
  const [cellErrors, setCellErrors] = useState<CellErrors>({});
  const [failure, setFailure] = useState<StayExplainedError | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<StayCaseResponse['data'] | null>(null);
  const sending = useRef(false);
  const firstRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pressedOnBackdrop = useRef(false);
  const onScreen = useRef(true);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
    };
  }, []);

  useEffect(() => {
    if (caseQ.data && filledFrom === null) {
      setFilledFrom(caseQ.data);
      setRegister(filledRegister(caseQ.data));
    }
  }, [caseQ.data, filledFrom]);
  const move = filledFrom ? caseStayMove(filledFrom.status, targetStatus) : null;
  const ready = filledFrom !== null;
  // A restoration that would be refused on the dates of the register entry is said before any cell is typed (BR-32).
  const restoreBlock = useRecordRestoreBlock('cases', caseId, Boolean(move?.restores) && !done);
  const cellsShown = ready && !restoreBlock.pending && !restoreBlock.block;
  useEffect(() => {
    if (cellsShown) firstRef.current?.focus();
  }, [cellsShown]);
  const record = filledFrom;
  const code = formatHoSoCode(record?.caseCode) || record?.name || caseId;
  const canOpenRegister = useCanOpenRegister(move?.opens ?? StayRegisterKind.SUSPENSION);

  const { container: cellsRef, reveal } = useRevealRefusal();
  /** Something typed that is not saved: no way out takes it without asking. */
  const unsaved = !done && (hasTyped(values) || (record !== null && registerTyped(register, record)));
  useLeaveGuard(unsaved, T.discardConfirm);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (key in cellErrors) setCellErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const changeRegister = (next: RegisterGroupValue) => {
    setRegister(next);
    setCellErrors((prev) => {
      const kept = { ...prev };
      for (const key of ['occurredOn', 'assignedTeamId', 'custodyOfficerId', 'fileStatusId'] as const)
        if (next[key] !== register[key]) delete kept[key];
      return kept;
    });
  };

  const save = async () => {
    if (!record || !move || sending.current) return;
    const found = checkValues(values, register, record, move);
    setCellErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) {
      reveal();
      return;
    }
    sending.current = true;
    setSaving(true);
    try {
      const stamp = reloaded ? record.updatedAt : (expectedUpdatedAt ?? record.updatedAt);
      const res = await api.put<StayCaseResponse>(
        `/cases/${encodeURIComponent(caseId)}`,
        stayCaseBody(
          values,
          move,
          targetStatus,
          stamp,
          extra,
          // The cells of the group are shown, and sent, only with a move that opens an entry.
          move.opens ? registerToSend(register, record) : undefined,
        ),
      );
      setDone(res.data.data);
      void queryClient.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
      onSaved?.(res.data);
    } catch (error) {
      const explained = explainCaseError(error);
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
    const read = await caseQ.refetch();
    if (!onScreen.current) return;
    if (read.isError || !read.data) {
      setFailure((prev) => prev && { ...prev, message: T.reloadFailed });
      return;
    }
    if (record) setRegister((prev) => registerOnNewerRecord(prev, record, read.data!));
    setFilledFrom(read.data);
    setReloaded(true);
    setCellErrors({});
    setFailure(null);
    onReload?.(read.data);
  };

  /** Every way out before saving: typed data is asked about first. */
  const leave = () => {
    if (saving) return;
    if (unsaved && !window.confirm(T.discardConfirm)) return;
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && !saving) {
      event.stopPropagation();
      leave();
      return;
    }
    trapTab(event, panelRef.current);
  };

  const reasonOptions = reasonCatalog.map((option) => ({ value: option.code, label: option.label }));
  const resultOptions = resultCatalog.map((option) => ({ value: option.code, label: option.label }));
  // Before the case is read (or once the move no longer applies) the title follows the status asked for.
  const title = move
    ? titleOf(move)
    : targetStatus === CaseStatus.TAM_DINH_CHI
      ? T.titles.suspend
      : targetStatus === CaseStatus.DINH_CHI
        ? T.titles.discontinue
        : T.titles.restore;
  const entry = done?.stayEntry;

  return (
    <div
      data-testid="stay-case-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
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
            {title}
          </h2>
          <button
            type="button"
            data-testid="btn-stay-case-x"
            onClick={leave}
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
              data-testid="stay-case-done"
              className="flex items-start gap-2 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <div className="space-y-1">
                <p className="font-medium">{doneMessage(done, code)}</p>
                {entry && canOpenRegister && (
                  <Link
                    to={STAY_PATHS[entry.register].view(entry.id)}
                    data-testid="stay-case-entry-link"
                    onClick={onClose}
                    className="font-medium text-blue-700 hover:underline"
                  >
                    {T.openEntry(entry.code)}
                  </Link>
                )}
              </div>
            </div>
          ) : caseQ.isError && !ready ? (
            <div role="alert" data-testid="stay-case-load-failed" className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <p>{T.loadFailed}</p>
              <button
                type="button"
                data-testid="btn-stay-case-retry"
                onClick={() => void caseQ.refetch()}
                className={`mt-2 ${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING}`}
              >
                {T.retry}
              </button>
            </div>
          ) : !record || restoreBlock.pending ? (
            <p className="flex items-center gap-2 text-sm text-slate-600" role="status">
              <Loader2 className="h-4 w-4 animate-spin" />
              {T.loading}
            </p>
          ) : restoreBlock.block ? (
            <RestoreBlockedNotice block={restoreBlock.block} />
          ) : (
            <div className="space-y-4">
              {move && (
                <p data-testid="stay-case-sentence" className="rounded-md bg-blue-50 px-3 py-2 text-sm font-medium text-blue-900">
                  {T.willBecome(code, statusLabel(targetStatus))}
                  {move.moves && <span className="mt-1 block font-normal">{T.movesToDiscontinuation}</span>}
                </p>
              )}
              <p className="text-xs text-slate-500">{T.emptyHint}</p>

              {move?.restores && (
                <fieldset className="space-y-4" data-testid="stay-case-restoration">
                  <legend className="text-sm font-semibold text-slate-800">{T.sections.restoration}</legend>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <Field label={T.fields.restoreNumber} testId="stay-case-restore-number" error={cellErrors.restoreNumber} required>
                      {(aria) => (
                        <input
                          {...aria}
                          ref={firstRef}
                          data-testid="stay-case-restore-number"
                          className={getInputClass(Boolean(cellErrors.restoreNumber))}
                          value={values.restoreNumber}
                          onChange={(e) => set('restoreNumber', e.target.value)}
                          disabled={saving}
                        />
                      )}
                    </Field>
                    <Field label={T.fields.restoreDate} testId="stay-case-restore-date" error={cellErrors.restoreDate} required>
                      {(aria) => (
                        <input
                          {...aria}
                          type="date"
                          data-testid="stay-case-restore-date"
                          className={getInputClass(Boolean(cellErrors.restoreDate))}
                          value={values.restoreDate}
                          min={stayDayOf(record) || undefined}
                          max={today()}
                          onChange={(e) => set('restoreDate', e.target.value)}
                          disabled={saving}
                        />
                      )}
                    </Field>
                  </div>
                  <Field label={T.fields.restoreBasis} testId="stay-case-restore-basis" error={cellErrors.restoreBasis} required>
                    {(aria) => (
                      <textarea
                        {...aria}
                        data-testid="stay-case-restore-basis"
                        className={TEXTAREA_BASE}
                        rows={2}
                        value={values.restoreBasis}
                        onChange={(e) => set('restoreBasis', e.target.value)}
                        maxLength={5000}
                        disabled={saving}
                      />
                    )}
                  </Field>
                  <FKSelect
                    label={T.fields.restoreResult}
                    value={values.restoreResult}
                    onChange={(next) => set('restoreResult', next)}
                    options={resultOptions}
                    placeholder={T.pick}
                    disabled={saving}
                    testId="stay-case-restore-result"
                  />
                </fieldset>
              )}

              {move?.opens && (
                <fieldset className="space-y-4" data-testid="stay-case-decision">
                  <legend className="text-sm font-semibold text-slate-800">{T.sections.decision}</legend>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <Field label={T.fields.decisionNumber} testId="stay-case-decision-number" error={cellErrors.decisionNumber} required>
                      {(aria) => (
                        <input
                          {...aria}
                          ref={move.restores ? undefined : firstRef}
                          data-testid="stay-case-decision-number"
                          className={getInputClass(Boolean(cellErrors.decisionNumber))}
                          value={values.decisionNumber}
                          onChange={(e) => set('decisionNumber', e.target.value)}
                          disabled={saving}
                        />
                      )}
                    </Field>
                    <Field label={T.fields.decisionDate} testId="stay-case-decision-date" error={cellErrors.decisionDate} required>
                      {(aria) => (
                        <input
                          {...aria}
                          type="date"
                          data-testid="stay-case-decision-date"
                          className={getInputClass(Boolean(cellErrors.decisionDate))}
                          value={values.decisionDate}
                          max={today()}
                          onChange={(e) => set('decisionDate', e.target.value)}
                          disabled={saving}
                        />
                      )}
                    </Field>
                  </div>
                  {move.opens === StayRegisterKind.SUSPENSION && (
                    <MultiFKSelect
                      label={T.fields.reasons}
                      required
                      values={values.reasons}
                      onChange={(next) => set('reasons', next)}
                      options={reasonOptions}
                      error={cellErrors.reasons}
                      disabled={saving}
                      testId="stay-case-reasons"
                    />
                  )}
                  <Field
                    label={move.opens === StayRegisterKind.SUSPENSION ? T.fields.basis : T.fields.discontinueBasis}
                    testId="stay-case-basis"
                    error={cellErrors.basis}
                    required
                  >
                    {(aria) => (
                      <textarea
                        {...aria}
                        data-testid="stay-case-basis"
                        className={TEXTAREA_BASE}
                        rows={2}
                        value={values.basis}
                        onChange={(e) => set('basis', e.target.value)}
                        maxLength={5000}
                        disabled={saving}
                      />
                    )}
                  </Field>
                </fieldset>
              )}

              {move?.opens && (
                <RegisterFieldGroup
                  caseId={caseId}
                  layout={DIRECT_STAY_LAYOUTS[move.opens]}
                  facts={record}
                  value={register}
                  onChange={changeRegister}
                  disabled={saving}
                  prefill={!move.moves}
                  hint={move.moves ? T.registerHintMove : T.registerHint}
                  errors={cellErrors}
                />
              )}
            </div>
          )}
        </div>

        {!done && record && (failure || !move) && (
          <div className={MODAL_NOTICE}>
            {!move && (
              <p role="alert" data-testid="stay-case-no-longer" className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-800">
                {T.noLongerNeeded(statusLabel(record.status))}
              </p>
            )}
            {failure && (
              <div role="alert" data-testid="stay-case-error" className="flex items-start gap-2 rounded bg-red-50 px-3 py-2 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <div className="space-y-1">
                  <p>{failure.message}</p>
                  {failure.conflict && (
                    <button
                      type="button"
                      data-testid="btn-stay-case-reload"
                      className={`${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING}`}
                      onClick={() => void reload()}
                      disabled={caseQ.isFetching}
                    >
                      {T.reload}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-4">
          {done ? (
            <button
              type="button"
              data-testid="btn-stay-case-close"
              className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING}`}
              onClick={onClose}
            >
              {T.close}
            </button>
          ) : (
            <>
              <button
                type="button"
                data-testid="btn-stay-case-cancel"
                className={`${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING}`}
                onClick={leave}
                disabled={saving}
              >
                {T.cancel}
              </button>
              {ready && move && !restoreBlock.pending && !restoreBlock.block && (
                <button
                  type="button"
                  data-testid="btn-stay-case-save"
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

/** "Đã tạm đình chỉ, mã sổ …" and the like, by what the answer says the case became. */
function doneMessage(done: StayCaseResponse['data'], code: string): string {
  const entry = done.stayEntry;
  if (done.status === CaseStatus.TAM_DINH_CHI && entry) return T.doneSuspended(entry.code);
  if (done.status === CaseStatus.DINH_CHI && entry) return T.doneDiscontinued(entry.code);
  if (entry) return `${T.doneRestored(code, statusLabel(done.status))} ${T.doneRestoredEntry(entry.code)}`;
  return T.doneWithoutEntry(statusLabel(done.status));
}
