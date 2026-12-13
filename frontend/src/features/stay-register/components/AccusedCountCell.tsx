/**
 * The "Số bị can" cell of the case records (AC-02): the number, which opens the list of the accused of the entry. The
 * list is read when it is opened. The dialog is drawn inside a row that opens the record on click, so its clicks stop
 * here (not its keys: the dialog closes on Escape, which it hears on the document).
 */
import { useState, type MouseEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/shared/Modal';
import { A11Y_FOCUS_RING } from '@/constants/styles';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { STAY_QUERY_KEYS, stayRegisterApi } from '../api';
import { explainStayError } from '../errors';
import type { StayListItem } from '../types';

const T = L.list.accused;

const stop = (event: MouseEvent) => event.stopPropagation();

function AccusedList({ id }: { id: string }) {
  const entry = useQuery({
    queryKey: STAY_QUERY_KEYS.detail(id),
    queryFn: () => stayRegisterApi.get(id),
    retry: false,
  });
  if (entry.isError)
    return (
      <p role="alert" className="text-red-700">
        {explainStayError(entry.error).message}
      </p>
    );
  if (!entry.data) return <p className="text-slate-500">{T.loading}</p>;
  return (
    <ol className="list-decimal space-y-1 pl-5">
      {entry.data.accused.map((person) => (
        <li key={person.id}>
          <span className="font-medium">{person.fullName}</span>
          <span className="text-slate-600">
            {' · '}
            {person.birthYear ? T.birthYear(person.birthYear) : T.birthYearUnknown}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function AccusedCountCell({ entry }: { entry: Pick<StayListItem, 'id' | 'code' | '_count'> }) {
  const [open, setOpen] = useState(false);
  const count = entry._count.accused;
  if (count === 0)
    return (
      <span data-testid="stay-accused-count" className="tabular-nums">
        {count}
      </span>
    );
  return (
    <div onClick={stop} onDoubleClick={stop} onAuxClick={stop}>
      <button
        type="button"
        data-testid="stay-accused-count"
        aria-label={T.show(count, entry.code)}
        className={`rounded px-1 font-medium tabular-nums text-blue-700 underline ${A11Y_FOCUS_RING}`}
        onClick={() => setOpen(true)}
      >
        {count}
      </button>
      {open && (
        <Modal open onClose={() => setOpen(false)} title={T.title(entry.code)} maxWidth="max-w-md">
          <div className="whitespace-normal text-left text-sm text-slate-800">
            <AccusedList id={entry.id} />
          </div>
        </Modal>
      )}
    </div>
  );
}
