/**
 * The tab "Bị can" of an entry of a case (AC-19): one block per person, in order, each with the decisions that concern
 * them. No accused is a valid state (E-13: a case suspended because nobody is accused yet). A decision cell the case's
 * field policy hides is said and takes nothing. When the entry is about a case, a person can be chosen among the
 * subjects of that case.
 *
 * Controlled: the page keeps the rows (and what is wrong with them); this draws them and reports each change.
 */
import { useEffect, useRef } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { FKSelect } from '@/components/FKSelect';
import { BTN_SECONDARY, FIELD_ERROR_TEXT, INPUT_BASE, LABEL_BASE, LABEL_REQUIRED_MARKER } from '@/constants/styles';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import type { StayRegisterKind } from '@/shared/enums/generated';
import {
  accusedCellLabel,
  blankAccusedRow,
  type AccusedCell,
  type AccusedDecisionColumn,
  type AccusedRow,
  type AccusedRowErrors,
} from '../accusedModel';

const T = L.form.accused;

/** The subjects of the entry's case the person can be chosen from: `undefined` for an entry with no case. */
export interface AccusedSubjects {
  state: 'loading' | 'ready' | 'failed';
  items: { id: string; fullName: string; birthYear: number | null }[];
}

interface Props {
  register: StayRegisterKind;
  rows: readonly AccusedRow[];
  onChange: (rows: AccusedRow[]) => void;
  /** Rows can be added, edited, moved and removed. */
  editable: boolean;
  /** Decision cells of the accused the person may not read. */
  hidden: ReadonlySet<AccusedDecisionColumn>;
  /** What is wrong, by the key of the row. */
  errors: Record<string, AccusedRowErrors>;
  subjects?: AccusedSubjects;
}

const HIDDEN_CELLS: readonly AccusedDecisionColumn[] = [
  'prosecutionDecisionNumber',
  'prosecutionDecisionDate',
  'stayDecisionNumber',
  'stayDecisionDate',
];

export function AccusedTable({ register, rows, onChange, editable, hidden, errors, subjects }: Props) {
  // The row just added takes the cursor on its name.
  const focusKey = useRef<string | null>(null);
  useEffect(() => {
    if (!focusKey.current) return;
    const index = rows.findIndex((row) => row.key === focusKey.current);
    focusKey.current = null;
    if (index >= 0) document.querySelector<HTMLInputElement>(`[data-testid="stay-accused-${index}-fullName"]`)?.focus();
  }, [rows]);

  const put = (index: number, patch: Partial<AccusedRow>) =>
    onChange(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  const add = () => {
    const row = blankAccusedRow();
    focusKey.current = row.key;
    onChange([...rows, row]);
  };
  const remove = (index: number) => onChange(rows.filter((_, at) => at !== index));
  const move = (index: number, by: -1 | 1) => {
    const next = [...rows];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  };
  const pick = (index: number, subjectId: string) => {
    const subject = subjects?.items.find((item) => item.id === subjectId);
    const row = rows[index];
    // A name or year the person already typed stays; only the empty cells are filled from the subject.
    put(index, {
      subjectId,
      ...(subject && row.fullName.trim() === '' ? { fullName: subject.fullName } : {}),
      ...(subject && row.birthYear.trim() === '' && subject.birthYear !== null ? { birthYear: String(subject.birthYear) } : {}),
    });
  };

  const cell = (index: number, row: AccusedRow, name: Exclude<AccusedCell, 'subjectId'>, kind: 'text' | 'date' | 'year') => {
    const error = errors[row.key]?.[name];
    const masked = (HIDDEN_CELLS as readonly string[]).includes(name) && hidden.has(name as AccusedDecisionColumn);
    // Six columns: the name takes four so a long one is read whole, its year the other two; the rest go two to a line.
    const span = name === 'fullName' ? 'md:col-span-4' : kind === 'year' ? 'md:col-span-2' : 'md:col-span-3';
    return (
      <div data-testid={`stay-accused-field-${index}-${name}`} className={span}>
        <label className="block">
          <span className={LABEL_BASE}>
            {accusedCellLabel(name, register)}
            {name === 'fullName' && <span className={LABEL_REQUIRED_MARKER}> *</span>}
          </span>
          <input
            type={kind === 'date' && !masked ? 'date' : 'text'}
            data-testid={`stay-accused-${index}-${name}`}
            className={`${INPUT_BASE}${kind === 'date' ? ' max-w-[12rem]' : ''}${kind === 'year' ? ' max-w-[8rem]' : ''}`}
            value={masked ? L.restricted : row[name]}
            readOnly={masked || !editable}
            maxLength={kind === 'year' ? 4 : name === 'fullName' || kind === 'text' ? 200 : undefined}
            inputMode={kind === 'year' ? 'numeric' : undefined}
            aria-invalid={error ? true : undefined}
            onChange={(e) => put(index, { [name]: e.target.value })}
          />
        </label>
        {error && <p className={FIELD_ERROR_TEXT}>{error}</p>}
      </div>
    );
  };

  return (
    <div className="space-y-4" data-testid="stay-accused-table">
      {rows.length === 0 && (
        <div className="space-y-1">
          <p data-testid="stay-accused-none" className="text-sm text-slate-600">
            {L.form.accusedNone}
          </p>
          {editable && (
            <p data-testid="stay-accused-none-hint" className="text-sm text-slate-500">
              {T.noneHint}
            </p>
          )}
        </div>
      )}

      {rows.map((row, index) => (
        <div key={row.key} data-testid={`stay-accused-row-${index}`} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-800">{T.rowTitle(index + 1)}</h3>
            {editable && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid={`stay-accused-up-${index}`}
                  aria-label={T.moveUp(index + 1)}
                  title={T.moveUp(index + 1)}
                  className={`${BTN_SECONDARY} flex min-h-[36px] items-center px-2 disabled:opacity-40`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid={`stay-accused-down-${index}`}
                  aria-label={T.moveDown(index + 1)}
                  title={T.moveDown(index + 1)}
                  className={`${BTN_SECONDARY} flex min-h-[36px] items-center px-2 disabled:opacity-40`}
                  disabled={index === rows.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid={`stay-accused-remove-${index}`}
                  aria-label={T.remove(index + 1)}
                  title={T.remove(index + 1)}
                  className={`${BTN_SECONDARY} flex min-h-[36px] items-center px-2 text-red-700`}
                  onClick={() => remove(index)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          {editable && subjects && (
            <div data-testid={`stay-accused-field-${index}-subjectId`}>
              {subjects.state === 'ready' && subjects.items.length > 0 ? (
                <FKSelect
                  testId={`stay-accused-${index}-subjectId`}
                  label={T.pickSubject}
                  value={row.subjectId}
                  placeholder={T.pickSubjectPlaceholder}
                  options={subjects.items.map((item) => ({ value: item.id, label: item.fullName }))}
                  onChange={(value) => pick(index, value)}
                />
              ) : subjects.state === 'loading' ? null : (
                <p
                  data-testid={subjects.state === 'failed' ? 'stay-accused-subjects-failed' : 'stay-accused-no-subjects'}
                  className="text-sm text-slate-500"
                >
                  {subjects.state === 'failed' ? T.subjectsFailed : T.noSubjects}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
            {cell(index, row, 'fullName', 'text')}
            {cell(index, row, 'birthYear', 'year')}
            {cell(index, row, 'prosecutionDecisionNumber', 'text')}
            {cell(index, row, 'prosecutionDecisionDate', 'date')}
            {cell(index, row, 'stayDecisionNumber', 'text')}
            {cell(index, row, 'stayDecisionDate', 'date')}
          </div>
        </div>
      ))}

      {editable && (
        <button type="button" data-testid="stay-accused-add" className={`${BTN_SECONDARY} flex min-h-[44px] items-center gap-2`} onClick={add}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {T.add}
        </button>
      )}
    </div>
  );
}
