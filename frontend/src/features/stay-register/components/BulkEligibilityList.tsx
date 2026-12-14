/**
 * The rows of a confirmation box of the bulk bar, one line each: the code, then what will happen to that row, said in
 * words as well as by colour.
 */
import type { StayListItem } from '../types';

interface Props<Row extends Pick<StayListItem, 'id' | 'code'>> {
  rows: Row[];
  /** The line of a row: `refused` holds the reason when the command leaves the row. */
  refusal: (row: Row) => string | null;
  taken: string;
  refused: (reason: string) => string;
}

export function BulkEligibilityList<Row extends Pick<StayListItem, 'id' | 'code'>>({
  rows,
  refusal,
  taken,
  refused,
}: Props<Row>) {
  return (
    <ul data-testid="stay-bulk-eligibility" className="max-h-64 space-y-1 overflow-y-auto">
      {rows.map((row) => {
        const reason = refusal(row);
        return (
          <li
            key={row.id}
            data-testid={`stay-bulk-eligibility-${row.id}`}
            className={`rounded p-2 ${reason === null ? 'bg-slate-50 text-slate-800' : 'bg-amber-50 text-amber-900'}`}
          >
            <span className="font-medium">{row.code}</span>
            {': '}
            {reason === null ? taken : refused(reason)}
          </li>
        );
      })}
    </ul>
  );
}
