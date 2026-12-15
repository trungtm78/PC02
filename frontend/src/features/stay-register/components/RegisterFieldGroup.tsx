/**
 * The register's own cells on the form of a legal action that opens or moves an entry of the stay registers (AC-24,
 * AC-27, AC-98), and on the stay dialog of a case not under legal actions (AC-28): classification, day it happened, custody unit and officer, file status, the reasons of a suspension and
 * the accused, each accused CHOSEN from the subjects of the case (never typed: a name typed by hand cannot be told from
 * a person). Every choice cell is a type-to-search box. The group is the `register` object of the action's payload; the
 * server reads only the keys it names and checks each against the case in the transaction of the execution.
 *
 * The value is controlled and left as typed (a row with no accused chosen yet stays on screen); `cleanRegisterGroup`
 * turns it into what is sent.
 */
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FKSelect } from '@/components/FKSelect';
import { MultiFKSelect } from '@/components/MultiFKSelect';
import { BTN_SECONDARY, FIELD_ERROR_TEXT, INPUT_BASE, LABEL_BASE } from '@/constants/styles';
import { useCatalog } from '@/hooks/useCatalog';
import { api } from '@/lib/api';
import { toDateInput } from '@/lib/dates';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRecordKind, StayRegisterKind, type CapDoToiPham } from '@/shared/enums/generated';
import { CAP_DO_TOI_PHAM_OPTIONS } from '@/shared/enums/status-labels';
import { STAY_FORM_DIRECTORY, useStayDirectory, useStayRegisterChoices } from '../useStayChoices';
import { LimitationPreview } from './LimitationPreview';
import { PreviousManualLimitationHint } from './PreviousManualLimitationHint';
import {
  REGISTER_GROUP_LAYOUTS,
  type RegisterAccusedValue,
  type RegisterGroupLayout,
  type RegisterGroupValue,
} from './registerGroup';

const T = L.registerGroup;
/** The catalogue of the reasons of a suspension of a case (the same the case dialog offers). */
const SUSPENSION_REASONS = 'LY_DO_TAM_DINH_CHI_VU_AN';

interface SubjectRow {
  id: string;
  fullName?: string;
  dateOfBirth?: string | null;
  type?: string;
}

/** The subjects of a case as the register offers them: the accused (a victim or a witness is not one). */
function useCaseSubjects(caseId: string) {
  return useQuery({
    queryKey: ['stay-register', 'case-subjects', caseId],
    queryFn: async (): Promise<SubjectRow[]> => {
      const res = await api.get(`/cases/${encodeURIComponent(caseId)}/subjects`);
      const body = res.data as unknown;
      const data = (body as { data?: unknown } | null)?.data ?? body;
      const rows = Array.isArray(data) ? data : ((data as { items?: unknown } | null)?.items ?? []);
      return (rows as SubjectRow[]).filter((row) => row.type === undefined || row.type === 'SUSPECT');
    },
    staleTime: 60_000,
    retry: false,
  });
}

/**
 * What the case already holds of the group's cells: a cell left empty counts it, as the server does (BR-08 for the
 * limitation; the custody unit and officer of the entry default to the case's).
 */
export interface CaseFacts {
  assignedTeamId?: string | null;
  investigatorId?: string | null;
  capDoToiPham?: CapDoToiPham | null;
  ngayXayRa?: string | null;
  receiveDate?: string | null;
}

function useCaseFacts(caseId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['stay-register', 'case-facts', caseId],
    queryFn: async (): Promise<CaseFacts> => {
      const res = await api.get(`/cases/${encodeURIComponent(caseId)}`);
      const body = res.data as { data?: CaseFacts };
      return body.data ?? (res.data as CaseFacts);
    },
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}

const yearOf = (value: string | null | undefined): number | null => {
  if (!value) return null;
  const year = new Date(value).getUTCFullYear();
  return Number.isFinite(year) ? year : null;
};

/** What a refusal says next to a cell of the group. */
export type RegisterGroupErrors = Partial<
  Record<'occurredOn' | 'assignedTeamId' | 'custodyOfficerId' | 'fileStatusId', string>
>;

export interface RegisterFieldGroupProps {
  caseId: string;
  /** The action the form is for: it decides which cells are shown. */
  actionCode?: string;
  /** The cells to show, for a form that is not an action's; stands in place of `actionCode`. */
  layout?: RegisterGroupLayout;
  /** The case as the caller already read it: not read again. */
  facts?: CaseFacts;
  /** What the form does with the cells, when it is not an action's execution. */
  hint?: string;
  errors?: RegisterGroupErrors;
  value: RegisterGroupValue;
  onChange: (next: RegisterGroupValue) => void;
  disabled?: boolean;
  /** A new form: the custody unit and officer of the case are filled in, for the person to see or change. */
  prefill?: boolean;
}

export function RegisterFieldGroup({
  caseId,
  actionCode = '',
  layout: ownLayout,
  facts: givenFacts,
  hint = T.hint,
  errors = {},
  value,
  onChange,
  disabled = false,
  prefill = false,
}: RegisterFieldGroupProps) {
  const layout = ownLayout ?? REGISTER_GROUP_LAYOUTS[actionCode];
  const choices = useStayRegisterChoices(layout?.register ?? StayRegisterKind.SUSPENSION);
  const fileStatuses = useStayDirectory(STAY_FORM_DIRECTORY.FILE_STATUS, StayRecordKind.CASE);
  const { options: reasonCatalog } = useCatalog(SUSPENSION_REASONS);
  const subjects = useCaseSubjects(caseId);
  const caseFacts = useCaseFacts(caseId, !givenFacts && !!layout && (layout.facts || prefill));
  const facts = givenFacts ?? caseFacts.data;

  // Only a cell nobody has touched (`undefined`; an emptied one is ''), and only with a value its picker offers.
  const offered = (options: readonly { value: string }[] | undefined, id: string | null | undefined) =>
    id && options?.some((option) => option.value === id) ? id : undefined;
  const unit =
    prefill && !disabled && value.assignedTeamId === undefined
      ? offered(choices.data?.writableUnits, facts?.assignedTeamId)
      : undefined;
  const officer =
    prefill && !disabled && value.custodyOfficerId === undefined
      ? offered(choices.data?.activeOfficers, facts?.investigatorId)
      : undefined;
  useEffect(() => {
    if (!layout || (!unit && !officer)) return;
    onChange({ ...value, ...(unit && { assignedTeamId: unit }), ...(officer && { custodyOfficerId: officer }) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per value to fill: `onChange` and `value` are new on every render
  }, [layout, unit, officer]);

  if (!layout) return null;

  const set = <K extends keyof RegisterGroupValue>(key: K, next: RegisterGroupValue[K]) => onChange({ ...value, [key]: next });
  const accused = value.accused ?? [];
  const setAccused = (next: RegisterAccusedValue[]) => set('accused', next);
  const patchAccused = (index: number, patch: RegisterAccusedValue) =>
    setAccused(accused.map((row, at) => (at === index ? { ...row, ...patch } : row)));

  const subjectRows = subjects.data ?? [];
  const labelOf = (row: SubjectRow) => {
    const year = yearOf(row.dateOfBirth);
    return `${row.fullName ?? row.id}${year ? ` (${T.accused.birthYear(year)})` : ''}`;
  };
  /** The subjects not yet taken by another row, and the one this row holds. */
  const optionsFor = (index: number) =>
    subjectRows
      .filter((row) => !accused.some((other, at) => at !== index && other.subjectId === row.id))
      .map((row) => ({ value: row.id, label: labelOf(row) }));

  const field = (key: string, label: string, input: React.ReactNode, error?: { testId: string; message?: string }) => (
    <div key={key}>
      <label className="block">
        <span className={LABEL_BASE}>{label}</span>
        {input}
      </label>
      {error?.message && (
        <p className={FIELD_ERROR_TEXT} data-testid={error.testId}>
          {error.message}
        </p>
      )}
    </div>
  );

  return (
    <fieldset data-testid="register-group" className="space-y-4 rounded-lg border p-4" disabled={disabled}>
      <legend className="text-sm font-semibold">{T.title}</legend>
      <p className="text-xs text-slate-600">{hint}</p>
      {layout.register === StayRegisterKind.SUSPENSION && (
        <PreviousManualLimitationHint register={StayRegisterKind.SUSPENSION} caseId={caseId} />
      )}
      {choices.isError && (
        <p role="alert" className={FIELD_ERROR_TEXT}>
          {T.choicesFailed}
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {layout.facts && (
          <FKSelect
            label={T.fields.severity}
            value={value.severity ?? ''}
            onChange={(next) => set('severity', next)}
            options={CAP_DO_TOI_PHAM_OPTIONS}
            placeholder={T.severityNone}
            disabled={disabled}
            testId="register-severity"
          />
        )}
        {layout.facts &&
          field(
            'occurredOn',
            T.fields.occurredOn,
            <input
              type="date"
              data-testid="register-occurred-on"
              className={`${INPUT_BASE} max-w-[12rem]`}
              aria-invalid={errors.occurredOn ? true : undefined}
              value={value.occurredOn ?? ''}
              onChange={(e) => set('occurredOn', e.target.value)}
            />,
            { testId: 'register-occurred-on-error', message: errors.occurredOn },
          )}
        <FKSelect
          label={T.fields.custodyTeam}
          value={value.assignedTeamId ?? ''}
          onChange={(next) => set('assignedTeamId', next)}
          options={choices.data?.writableUnits ?? []}
          placeholder={T.pick}
          error={errors.assignedTeamId}
          disabled={disabled}
          testId="register-team"
        />
        <FKSelect
          label={T.fields.custodyOfficer}
          value={value.custodyOfficerId ?? ''}
          onChange={(next) => set('custodyOfficerId', next)}
          options={choices.data?.activeOfficers ?? []}
          placeholder={T.pick}
          error={errors.custodyOfficerId}
          disabled={disabled}
          testId="register-officer"
        />
        <FKSelect
          label={T.fields.fileStatus}
          value={value.fileStatusId ?? ''}
          onChange={(next) => set('fileStatusId', next)}
          options={fileStatuses.options}
          placeholder={T.pick}
          error={errors.fileStatusId}
          disabled={disabled}
          testId="register-file-status"
        />
      </div>
      {/* The limitation day of these cells, shown and changed before anything is saved (AC-15). */}
      {layout.facts && facts && (
        <LimitationPreview
          severity={(value.severity || facts.capDoToiPham || '') as CapDoToiPham | ''}
          occurredOn={value.occurredOn || toDateInput(facts.ngayXayRa)}
          receivedOn={toDateInput(facts.receiveDate)}
        />
      )}
      {layout.facts && caseFacts.isError && (
        <p role="alert" data-testid="register-limitation-failed" className={FIELD_ERROR_TEXT}>
          {L.limitation.failed}
        </p>
      )}
      {layout.reasons && (
        <MultiFKSelect
          label={T.fields.reasons}
          values={value.reasonCodes ?? []}
          onChange={(next) => set('reasonCodes', next)}
          options={reasonCatalog.map((option) => ({ value: option.code, label: option.label }))}
          disabled={disabled}
          testId="register-reasons"
        />
      )}

      <div className="space-y-3" data-testid="register-accused">
        <div className="flex flex-wrap items-center gap-3">
          <h4 className="text-sm font-semibold">{T.accused.title}</h4>
          <button
            type="button"
            data-testid="register-accused-add"
            className={BTN_SECONDARY}
            disabled={disabled || (subjects.isSuccess && accused.length >= subjectRows.length)}
            onClick={() => setAccused([...accused, {}])}
          >
            {T.accused.add}
          </button>
        </div>
        <p className="text-xs text-slate-600">{T.accused.hint}</p>
        {subjects.isError && (
          <p role="alert" className={FIELD_ERROR_TEXT}>
            {T.accused.subjectsFailed}
          </p>
        )}
        {subjects.isSuccess && subjectRows.length === 0 && <p className="text-xs text-slate-600">{T.accused.noSubjects}</p>}
        {accused.length === 0 && subjectRows.length > 0 && <p className="text-xs text-slate-600">{T.accused.none}</p>}
        {accused.map((row, index) => (
          <div key={index} data-testid={`register-accused-${index}`} className="space-y-3 rounded-md border border-slate-200 p-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[16rem] flex-1">
                <FKSelect
                  label={T.accused.subject}
                  value={row.subjectId ?? ''}
                  onChange={(next) => {
                    const subject = subjectRows.find((candidate) => candidate.id === next);
                    patchAccused(
                      index,
                      subject
                        ? { subjectId: subject.id, fullName: subject.fullName, birthYear: yearOf(subject.dateOfBirth) }
                        : { subjectId: undefined, fullName: undefined, birthYear: null },
                    );
                  }}
                  options={optionsFor(index)}
                  placeholder={T.pick}
                  disabled={disabled}
                  testId={`register-accused-${index}-subject`}
                />
              </div>
              <button
                type="button"
                data-testid={`register-accused-${index}-remove`}
                className={BTN_SECONDARY}
                disabled={disabled}
                onClick={() => setAccused(accused.filter((_, at) => at !== index))}
              >
                {T.accused.remove}
              </button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {field(
                'prosecutionNumber',
                T.accused.prosecutionNumber,
                <input
                  type="text"
                  data-testid={`register-accused-${index}-prosecution-number`}
                  className={INPUT_BASE}
                  value={row.prosecutionDecisionNumber ?? ''}
                  onChange={(e) => patchAccused(index, { prosecutionDecisionNumber: e.target.value })}
                />,
              )}
              {field(
                'prosecutionDate',
                T.accused.prosecutionDate,
                <input
                  type="date"
                  data-testid={`register-accused-${index}-prosecution-date`}
                  className={`${INPUT_BASE} max-w-[12rem]`}
                  value={row.prosecutionDecisionDate ?? ''}
                  onChange={(e) => patchAccused(index, { prosecutionDecisionDate: e.target.value })}
                />,
              )}
              {field(
                'stayNumber',
                T.accused.stayNumber,
                <input
                  type="text"
                  data-testid={`register-accused-${index}-stay-number`}
                  className={INPUT_BASE}
                  value={row.stayDecisionNumber ?? ''}
                  onChange={(e) => patchAccused(index, { stayDecisionNumber: e.target.value })}
                />,
              )}
              {field(
                'stayDate',
                T.accused.stayDate,
                <input
                  type="date"
                  data-testid={`register-accused-${index}-stay-date`}
                  className={`${INPUT_BASE} max-w-[12rem]`}
                  value={row.stayDecisionDate ?? ''}
                  onChange={(e) => patchAccused(index, { stayDecisionDate: e.target.value })}
                />,
              )}
            </div>
          </div>
        ))}
      </div>
    </fieldset>
  );
}
