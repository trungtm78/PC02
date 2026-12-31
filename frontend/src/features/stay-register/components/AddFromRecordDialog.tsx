/**
 * "Thêm từ Vụ việc" / "Thêm từ Vụ án" (AC-29): the register takes a record that exists already. A type-to-search box lists only the records
 * the register may take now: the right status, no entry in force in the register yet, and within what the person may
 * change (the server decides all of it: `GET /stay-register/eligible-records`). Choosing one opens the screen that does
 * the work, the same as from the record itself: the suspension dialog of an incident (S-10), the dialog of a case the
 * governed workflow has not taken over, or the legal action form of a case it has.
 */
import { formatHoSoCode } from '@/components/shared/ListPageShell/hoSoCode';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Modal } from '@/components/shared/Modal';
import { BTN_SECONDARY, INPUT_BASE, LABEL_BASE } from '@/constants/styles';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { CaseStatus, StayRecordKind, StayRegisterKind, type IncidentStatus } from '@/shared/enums/generated';
import { CASE_STATUS_LABEL, INCIDENT_STATUS_LABEL } from '@/shared/enums/status-labels';
import { stayRegisterApi } from '../api';
import { explainStayError } from '../errors';
import type { StayEligibleRecord } from '../types';
import { legalActionAddress } from './legalActionAddress';
import { StayCaseDialog } from './StayCaseDialog';
import { SuspendIncidentDialog } from './SuspendIncidentDialog';

const T = L.addFromRecord;
/** The pause after the last key before the server is asked. */
const TYPING_PAUSE_MS = 250;

export interface AddFromRecordDialogProps {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  onClose: () => void;
  /** A record entered the register: the list behind is out of date. */
  onChanged: () => void;
}

const statusName = (record: StayEligibleRecord) =>
  record.kind === StayRecordKind.INCIDENT
    ? (INCIDENT_STATUS_LABEL[record.status as IncidentStatus] ?? record.status)
    : (CASE_STATUS_LABEL[record.status as CaseStatus] ?? record.status);

export function AddFromRecordDialog({ register, recordKind, onClose, onChanged }: AddFromRecordDialogProps) {
  const navigate = useNavigate();
  const [typed, setTyped] = useState('');
  const [asked, setAsked] = useState('');
  const [chosen, setChosen] = useState<StayEligibleRecord | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setAsked(typed.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const found = useQuery({
    queryKey: ['stay-register', 'eligible-records', register, recordKind, asked],
    queryFn: () => stayRegisterApi.eligibleRecords({ register, recordKind, q: asked }),
    enabled: chosen === null,
    retry: false,
    staleTime: 0,
  });

  const choose = (record: StayEligibleRecord) => {
    // A case under legal actions is not changed from here: its legal action form opens, the action chosen for it.
    if (record.kind === StayRecordKind.CASE && record.governed) {
      onClose();
      navigate(
        `${legalActionAddress(record.id)}${record.actionCode ? `&newAction=${encodeURIComponent(record.actionCode)}` : ''}`,
      );
      return;
    }
    setChosen(record);
  };

  if (chosen?.kind === StayRecordKind.INCIDENT)
    return (
      <SuspendIncidentDialog
        incidentId={chosen.id}
        expectedUpdatedAt={chosen.updatedAt}
        onClose={onClose}
        onCancel={() => setChosen(null)}
        onSuspended={onChanged}
        onReload={onChanged}
      />
    );
  if (chosen?.kind === StayRecordKind.CASE)
    return (
      <StayCaseDialog
        caseId={chosen.id}
        targetStatus={register === StayRegisterKind.SUSPENSION ? CaseStatus.TAM_DINH_CHI : CaseStatus.DINH_CHI}
        expectedUpdatedAt={chosen.updatedAt}
        onClose={onClose}
        onSaved={onChanged}
        onReload={onChanged}
      />
    );

  const items = found.data?.items ?? [];
  return (
    <Modal
      open
      onClose={onClose}
      title={T.action[recordKind]}
      maxWidth="max-w-xl"
      footer={
        <div className="flex justify-end">
          <button type="button" data-testid="add-from-record-close" className={BTN_SECONDARY} onClick={onClose}>
            {T.close}
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">{T.hint[recordKind]}</p>
        <label className="block">
          <span className={LABEL_BASE}>{T.searchLabel}</span>
          <input
            type="text"
            autoFocus
            data-testid="add-from-record-search"
            className={INPUT_BASE}
            value={typed}
            placeholder={T.searchPlaceholder}
            onChange={(e) => setTyped(e.target.value)}
          />
        </label>
        {found.isError ? (
          <div role="alert" data-testid="add-from-record-error" className="flex items-center gap-3 text-red-700">
            <p className="flex-1">{explainStayError(found.error).message || T.loadFailed}</p>
            <button type="button" className={BTN_SECONDARY} onClick={() => void found.refetch()}>
              {T.retry}
            </button>
          </div>
        ) : found.isPending ? (
          <p role="status" className="text-slate-600">
            {T.loading}
          </p>
        ) : items.length === 0 ? (
          <p data-testid="add-from-record-empty" className="text-slate-600">
            {asked ? T.empty : T.typeToSearch}
          </p>
        ) : (
          <ul data-testid="add-from-record-list" className="divide-y divide-slate-200 rounded-md border border-slate-200">
            {items.map((record) => (
              <li key={`${record.kind}-${record.id}`} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-900">
                    {formatHoSoCode(record.code) || T.restricted}
                    {record.name ? ` · ${record.name}` : ''}
                  </p>
                  <p className="text-xs text-slate-600">
                    {statusName(record)}
                    {record.governed ? ` · ${T.governed}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid={`add-from-record-pick-${record.id}`}
                  className={BTN_SECONDARY}
                  aria-label={T.pick(formatHoSoCode(record.code) || record.id)}
                  onClick={() => choose(record)}
                >
                  {T.choose}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
