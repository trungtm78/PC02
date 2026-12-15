/**
 * Under the list, once the whole page is ticked (J-03): says that the rows of the page are the only ones ticked and
 * offers the rest of the rows that match the filters, or says why they cannot all be ticked at once. Drawn only when more
 * rows match than the page holds.
 */
import { Loader2 } from 'lucide-react';
import { A11Y_FOCUS_RING, BTN_OUTLINE_BLUE } from '@/constants/styles';
import { stayRegisterIo } from '@/locales/stayRegisterIo.vi';
import { STAY_SELECT_ALL_MAX } from '../bulk.api';
import type { StaySelection } from '../useStaySelection';

const T = stayRegisterIo.bulk.selectAll;

interface Props {
  state: Pick<StaySelection, 'allMatching' | 'reading' | 'failed' | 'selectAllMatching'>;
  /** Whether every row of the page is ticked. */
  pageTicked: boolean;
  rowsOnPage: number;
  total: number;
}

export function SelectAllMatchingNotice({ state, pageTicked, rowsOnPage, total }: Props) {
  if (total <= rowsOnPage || (!pageTicked && !state.allMatching)) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="stay-select-all"
      className="flex flex-wrap items-center justify-center gap-3 border-b border-blue-100 bg-blue-50 px-4 py-2 text-sm text-blue-900"
    >
      {state.allMatching ? (
        <span>{T.chosen(total)}</span>
      ) : total > STAY_SELECT_ALL_MAX ? (
        <span>{T.tooMany(total, STAY_SELECT_ALL_MAX)}</span>
      ) : (
        <>
          <span>{T.onPage(rowsOnPage, total)}</span>
          <button
            type="button"
            disabled={state.reading}
            onClick={() => void state.selectAllMatching()}
            className={`${BTN_OUTLINE_BLUE} ${A11Y_FOCUS_RING} inline-flex items-center gap-2`}
          >
            {state.reading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {state.reading ? T.reading : T.all(total)}
          </button>
        </>
      )}
      {state.failed && (
        <span role="alert" className="text-red-700">
          {T.failed}
        </span>
      )}
    </div>
  );
}
