/**
 * The decision cells of a suspension, a discontinuance and a restoration: the case form sends only those the person
 * changed (plan Task 44). The server judges every cell it is sent as of THIS decision unless it can tell it apart from
 * an earlier one, so a cell sent back as loaded says nothing it can use; left out, the server reads the value the case
 * holds (`sent ?? stored`, `cases.service.ts`). Every other column of the form is sent as before.
 */
import { toDateInput } from '@/lib/dates';

export const CASE_DECISION_COLUMNS = [
  'soQuyetDinhTamDinhChi',
  'ngayTamDinhChi',
  'lyDoTamDinhChiVuAn',
  'canCuTamDinhChiVuAn',
  'soQDDinhChiVuAn',
  'ngayDinhChiVuAn',
  'soQuyetDinhPhucHoi',
  'ngayPhucHoi',
  'canCuPhucHoiVuAn',
  'ketQuaPhucHoiVuAn',
] as const;

type DecisionColumn = (typeof CASE_DECISION_COLUMNS)[number];
export type DecisionBaseline = Record<DecisionColumn, unknown>;

const isDateColumn = (column: DecisionColumn) => column.startsWith('ngay');

/** One cell as the form would send it: text trimmed (empty is null), a date as its day, reasons as a sorted list. */
function normalized(column: DecisionColumn, value: unknown): string {
  if (column === 'lyDoTamDinhChiVuAn')
    return JSON.stringify(Array.isArray(value) ? [...(value as string[])].sort() : []);
  if (value === null || value === undefined) return 'null';
  if (isDateColumn(column)) return JSON.stringify(toDateInput(String(value)) || null);
  const text = String(value).trim();
  return JSON.stringify(text === '' ? null : text);
}

/** The decision cells of the case as it was read (`GET /cases/:id`) or as a save answered it. */
export function decisionBaseline(record: Record<string, unknown>): DecisionBaseline {
  return Object.fromEntries(CASE_DECISION_COLUMNS.map((column) => [column, record[column] ?? null])) as DecisionBaseline;
}

/** `payload` without the decision cells that still hold what the case held: the person did not change them. */
export function omitUnchangedDecisionCells<T extends Record<string, unknown>>(payload: T, baseline: DecisionBaseline): T {
  const next: Record<string, unknown> = { ...payload };
  for (const column of CASE_DECISION_COLUMNS) {
    if (!(column in next)) continue;
    if (normalized(column, next[column]) === normalized(column, baseline[column])) delete next[column];
  }
  return next as T;
}
