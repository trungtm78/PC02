/**
 * "Gộp" (L8, S-09, BR-16, AC-68): the entry to merge in next to the entry in force of the record, cell by cell, and what
 * the merge does to each cell. The server decides every outcome (`planMergeCells`); this only shows it: a cell the
 * person may not read arrives as `null` and is said, never shown empty; a cell naming a catalogue entry or a person is
 * said "Đã chọn" (the comparison carries ids, not names).
 */
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { formatVNDate } from '@/lib/dates';
import { CAP_DO_TOI_PHAM_LABEL } from '@/shared/enums/status-labels';
import type { CapDoToiPham, StayRegisterKind } from '@/shared/enums/generated';
import type { StayMergeCell, StayMergeComparison } from '../types';

const T = L.attachRecord.compare;
const F = L.form.fields;

/** The label of a cell, by the name the server gives it. */
function labelOf(field: string, register: StayRegisterKind): string {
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
      return (F as Record<string, unknown>)[field] === undefined
        ? field
        : String((F as Record<string, unknown>)[field]);
  }
}

const DAY_CELLS = new Set([
  'receivedOn',
  'occurredOn',
  'assignmentDecisionDate',
  'prosecutionDecisionDate',
  'decisionDate',
]);

const isEmpty = (value: unknown) =>
  value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

/** One value as the table shows it. */
function showMergeValue(
  cell: Pick<StayMergeCell, 'field' | 'outcome'>,
  value: unknown,
  side: 'source' | 'target',
) {
  if (side === 'target' && cell.outcome === 'HIDDEN') return T.restricted;
  if (isEmpty(value)) return T.empty;
  if (cell.field.endsWith('Id') && cell.field !== 'id') return T.chosen;
  if (DAY_CELLS.has(cell.field) && typeof value === 'string') return formatVNDate(value);
  if (cell.field === 'severity') return CAP_DO_TOI_PHAM_LABEL[value as CapDoToiPham] ?? String(value);
  if (Array.isArray(value)) return value.map(String).join(', ');
  return String(value);
}

export function MergeCompareTable({
  comparison,
  register,
}: {
  comparison: StayMergeComparison;
  register: StayRegisterKind;
}) {
  return (
    <div className="space-y-3" data-testid="merge-compare">
      <div className="overflow-x-auto rounded-md border border-slate-200">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{T.caption}</caption>
          <thead className="bg-slate-50 text-xs uppercase text-slate-600">
            <tr>
              <th scope="col" className="px-3 py-2">
                {T.columns.field}
              </th>
              <th scope="col" className="px-3 py-2">
                {T.columns.source} ({comparison.source.code})
              </th>
              <th scope="col" className="px-3 py-2">
                {T.columns.target} ({comparison.target.code})
              </th>
              <th scope="col" className="px-3 py-2">
                {T.columns.outcome}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {comparison.cells.map((cell) => (
              <tr key={cell.field} data-testid={`merge-cell-${cell.field}`} data-outcome={cell.outcome}>
                <th scope="row" className="px-3 py-2 font-medium text-slate-900">
                  {labelOf(cell.field, register)}
                </th>
                <td
                  className="max-w-xs break-words px-3 py-2 text-slate-800"
                  data-testid={`merge-source-${cell.field}`}
                >
                  {showMergeValue(cell, cell.source, 'source')}
                </td>
                <td
                  className="max-w-xs break-words px-3 py-2 text-slate-800"
                  data-testid={`merge-target-${cell.field}`}
                >
                  {showMergeValue(cell, cell.target, 'target')}
                </td>
                <td
                  className={`px-3 py-2 text-xs ${cell.outcome === 'FILL' ? 'font-medium text-green-800' : 'text-slate-600'}`}
                  data-testid={`merge-outcome-${cell.field}`}
                >
                  {T.outcomes[cell.outcome]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div data-testid="merge-accused">
        <p className="text-sm font-medium text-slate-900">{T.accusedTitle}</p>
        {comparison.accused.length === 0 ? (
          <p className="text-sm text-slate-600">{T.accusedNone}</p>
        ) : (
          <ul className="list-disc pl-5 text-sm text-slate-800">
            {comparison.accused.map((person, index) => (
              <li key={`${person.fullName}-${person.birthYear ?? index}`} data-testid={`merge-accused-${index}`}>
                {person.fullName}
                {person.birthYear !== null ? ` (${person.birthYear})` : ''} —{' '}
                {person.duplicate ? T.accusedDuplicate : T.accusedAdded}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
