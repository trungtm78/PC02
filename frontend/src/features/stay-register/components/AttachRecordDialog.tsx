/**
 * S-09, "Gắn hồ sơ gốc" and "Gộp" (L8, BR-16, AC-18, AC-67, AC-68). An entry that has no record is given one: a
 * type-to-search box lists only the records the server says may take it now
 * (`GET /stay-register/entries/:id/attachable-records`: same kind, the status of the register, within what the person
 * may change); none valid says the conditions. A record without an entry in force is attached to; a record that has one
 * is compared with the entry cell by cell, and the person confirms the merge. Done, the link to the entry that now
 * stands for the record is shown (the strip of the register on the incident or the case, or the entry merged into).
 *
 * The entry as the screen read it is sent (BR-20): of two people acting on it, the second is told it changed and
 * offered to read it again; nothing is written by a refused request.
 */
import { formatHoSoCode } from '@/components/shared/ListPageShell/hoSoCode';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { Modal } from '@/components/shared/Modal';
import { BTN_PRIMARY, BTN_SECONDARY, INPUT_BASE, LABEL_BASE } from '@/constants/styles';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { CaseStatus, StayRecordKind, type IncidentStatus, type StayRegisterKind } from '@/shared/enums/generated';
import { CASE_STATUS_LABEL, INCIDENT_STATUS_LABEL } from '@/shared/enums/status-labels';
import { stayRegisterApi } from '../api';
import { explainStayError, type StayExplainedError } from '../errors';
import { STAY_PATHS } from '../menu';
import type { StayAttachableRecord, StayEntryDetail } from '../types';
import { CaseRegisterLink } from './CaseRegisterLink';
import { MergeCompareTable } from './MergeCompareTable';
import { RegisterLinkBanner } from './RegisterLinkBanner';

const T = L.attachRecord;
/** The pause after the last key before the server is asked. */
const TYPING_PAUSE_MS = 250;

/** What the dialog did, for the screen behind. */
export type AttachRecordOutcome =
  | {
      kind: 'ATTACHED';
      record: { kind: StayRecordKind; id: string; code: string };
    }
  | { kind: 'MERGED'; target: { id: string; code: string } };

export interface AttachRecordDialogProps {
  /** The entry as the screen read it: its stamp is sent, its kind and register say which records are listed. */
  entry: Pick<StayEntryDetail, 'id' | 'code' | 'updatedAt' | 'recordKind' | 'register'>;
  onClose: () => void;
  /** The entry was attached or merged: the screen behind is out of date (it reads again once the dialog is closed). */
  onDone: (outcome: AttachRecordOutcome) => void;
  /** The entry changed meanwhile: the screen behind reads it again and the dialog goes. */
  onReload: () => void;
}

const statusName = (record: StayAttachableRecord) =>
  record.kind === StayRecordKind.INCIDENT
    ? (INCIDENT_STATUS_LABEL[record.status as IncidentStatus] ?? record.status)
    : (CASE_STATUS_LABEL[record.status as CaseStatus] ?? record.status);

export function AttachRecordDialog({ entry, onClose, onDone, onReload }: AttachRecordDialogProps) {
  const [typed, setTyped] = useState('');
  const [asked, setAsked] = useState('');
  const [chosen, setChosen] = useState<StayAttachableRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<StayExplainedError | null>(null);
  const [done, setDone] = useState<AttachRecordOutcome | null>(null);
  const sending = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => setAsked(typed.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const found = useQuery({
    queryKey: ['stay-register', 'attachable-records', entry.id, asked],
    queryFn: () => stayRegisterApi.attachableRecords(entry.id, asked),
    enabled: chosen === null && done === null,
    retry: false,
    staleTime: 0,
  });

  const merging = chosen?.activeEntry != null;
  const comparison = useQuery({
    queryKey: ['stay-register', 'merge-comparison', entry.id, chosen?.id],
    queryFn: () => stayRegisterApi.mergeComparison(entry.id, chosen!.id),
    enabled: merging && done === null,
    retry: false,
    staleTime: 0,
  });

  const choose = (record: StayAttachableRecord) => {
    setFailure(null);
    setChosen(record);
  };

  const refuse = (error: unknown) => setFailure(explainStayError(error));

  const attach = async () => {
    if (!chosen || sending.current) return;
    sending.current = true;
    setSaving(true);
    setFailure(null);
    try {
      const result = await stayRegisterApi.attach(entry.id, {
        recordId: chosen.id,
        expectedUpdatedAt: entry.updatedAt,
      });
      const outcome: AttachRecordOutcome = {
        kind: 'ATTACHED',
        record: result.record,
      };
      setDone(outcome);
      onDone(outcome);
    } catch (error) {
      refuse(error);
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  const merge = async () => {
    if (!chosen || !comparison.data || sending.current) return;
    sending.current = true;
    setSaving(true);
    setFailure(null);
    try {
      // Both stamps are the ones the comparison showed: a merge never writes over an entry that changed since.
      const result = await stayRegisterApi.merge(entry.id, {
        recordId: chosen.id,
        expectedUpdatedAt: comparison.data.source.updatedAt,
        targetExpectedUpdatedAt: comparison.data.target.updatedAt,
      });
      const outcome: AttachRecordOutcome = {
        kind: 'MERGED',
        target: { id: result.target.id, code: result.target.code },
      };
      setDone(outcome);
      onDone(outcome);
    } catch (error) {
      refuse(error);
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  const items = found.data?.items ?? [];
  const kindName = L.attachRecord.kinds[entry.recordKind];
  const statusOfRegister = L.attachRecord.registerStatus[entry.register as StayRegisterKind];

  const failureBox = failure && (
    <div
      role="alert"
      data-testid="attach-error"
      className="flex items-start gap-2 rounded bg-red-50 px-3 py-2 text-sm text-red-700"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
      <div className="flex-1 space-y-2">
        <p>{failure.message}</p>
        {failure.conflict && (
          <button type="button" data-testid="attach-reload" className={BTN_SECONDARY} onClick={onReload}>
            {T.reload}
          </button>
        )}
      </div>
    </div>
  );

  let body;
  let footer;
  if (done) {
    body = (
      <div className="space-y-3 text-sm">
        <div
          role="status"
          data-testid="attach-done"
          className="flex items-start gap-2 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-green-800"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
          <p className="font-medium">
            {done.kind === 'ATTACHED'
              ? T.attached(entry.code, formatHoSoCode(done.record.code))
              : T.merged(entry.code, done.target.code)}
          </p>
        </div>
        {done.kind === 'ATTACHED' ? (
          done.record.kind === StayRecordKind.INCIDENT ? (
            <RegisterLinkBanner incidentId={done.record.id} />
          ) : (
            <CaseRegisterLink caseId={done.record.id} />
          )
        ) : (
          <Link
            to={STAY_PATHS[entry.register as StayRegisterKind].view(done.target.id)}
            data-testid="attach-open-entry"
            className="font-medium text-blue-700 hover:underline"
          >
            {T.openEntry(done.target.code)}
          </Link>
        )}
      </div>
    );
    footer = (
      <div className="flex justify-end">
        <button type="button" data-testid="attach-close" className={BTN_PRIMARY} onClick={onClose}>
          {T.close}
        </button>
      </div>
    );
  } else if (chosen) {
    body = (
      <div className="space-y-3 text-sm">
        <p className="font-medium text-slate-900" data-testid="attach-chosen">
          {formatHoSoCode(chosen.code)}
          {chosen.name ? ` · ${chosen.name}` : ''}
          <span className="font-normal text-slate-600"> — {statusName(chosen)}</span>
        </p>
        {merging ? (
          <>
            <p className="rounded-md bg-blue-50 px-3 py-2 text-blue-900" data-testid="attach-merge-note">
              {T.hasEntry(chosen.activeEntry!.code)}
            </p>
            {comparison.isError ? (
              <div role="alert" data-testid="attach-compare-failed" className="flex items-center gap-3 text-red-700">
                <p className="flex-1">{T.compare.failed}</p>
                <button type="button" className={BTN_SECONDARY} onClick={() => void comparison.refetch()}>
                  {T.retry}
                </button>
              </div>
            ) : comparison.data ? (
              <>
                <p className="text-slate-700">
                  {T.compare.intro(
                    comparison.data.source.code,
                    comparison.data.target.code,
                    formatHoSoCode(comparison.data.record.code),
                  )}
                </p>
                <MergeCompareTable comparison={comparison.data} register={entry.register as StayRegisterKind} />
              </>
            ) : (
              <p role="status" className="text-slate-600">
                {T.compare.loading}
              </p>
            )}
          </>
        ) : (
          <p data-testid="attach-sentence" className="rounded-md bg-blue-50 px-3 py-2 text-blue-900">
            {T.attachSentence(entry.code, formatHoSoCode(chosen.code))} {T.noEntry}
          </p>
        )}
      </div>
    );
    footer = (
      <div className="flex justify-end gap-2">
        <button
          type="button"
          data-testid="attach-back"
          className={BTN_SECONDARY}
          disabled={saving}
          onClick={() => {
            setChosen(null);
            setFailure(null);
          }}
        >
          {T.back}
        </button>
        {merging ? (
          <button
            type="button"
            data-testid="attach-confirm-merge"
            className={BTN_PRIMARY}
            disabled={saving || !comparison.data}
            onClick={() => void merge()}
          >
            {saving ? T.compare.merging : T.compare.confirm}
          </button>
        ) : (
          <button
            type="button"
            data-testid="attach-confirm"
            className={BTN_PRIMARY}
            disabled={saving}
            onClick={() => void attach()}
          >
            {saving ? T.attaching : T.confirmAttach}
          </button>
        )}
      </div>
    );
  } else {
    body = (
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">{T.hint[entry.recordKind]}</p>
        <label className="block">
          <span className={LABEL_BASE}>{T.searchLabel}</span>
          <input
            type="text"
            autoFocus
            data-testid="attach-search"
            className={INPUT_BASE}
            value={typed}
            placeholder={T.searchPlaceholder}
            onChange={(e) => setTyped(e.target.value)}
          />
        </label>
        {found.isError ? (
          <div role="alert" data-testid="attach-list-error" className="flex items-center gap-3 text-red-700">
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
          <p data-testid="attach-empty" className="text-slate-600">
            {asked ? T.empty(kindName, statusOfRegister) : T.typeToSearch}
          </p>
        ) : (
          <ul data-testid="attach-list" className="divide-y divide-slate-200 rounded-md border border-slate-200">
            {items.map((record) => (
              <li key={`${record.kind}-${record.id}`} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-900">
                    {formatHoSoCode(record.code)}
                    {record.name ? ` · ${record.name}` : ''}
                  </p>
                  <p className="text-xs text-slate-600">
                    {statusName(record)}
                    {record.activeEntry ? ` · ${T.hasEntry(record.activeEntry.code)}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid={`attach-pick-${record.id}`}
                  className={BTN_SECONDARY}
                  aria-label={T.pick(formatHoSoCode(record.code))}
                  onClick={() => choose(record)}
                >
                  {T.choose}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
    footer = (
      <div className="flex justify-end">
        <button type="button" data-testid="attach-cancel" className={BTN_SECONDARY} onClick={onClose}>
          {T.cancel}
        </button>
      </div>
    );
  }

  return (
    <Modal
      open
      onClose={saving ? () => undefined : onClose}
      title={T.title}
      maxWidth="max-w-3xl"
      footer={footer}
      notice={done ? null : failureBox}
    >
      {body}
    </Modal>
  );
}
