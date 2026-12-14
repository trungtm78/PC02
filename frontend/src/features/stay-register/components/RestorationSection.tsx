/** What was recorded when an entry was restored (L5): read-only, the "Ghi chú" of the entry staying its own cell. */
import { LABEL_BASE } from '@/constants/styles';
import { formatVNDate } from '@/lib/dates';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import type { StayEntry } from '../types';

const T = L.form.restoration;
const RESULT_WORDS: Record<string, string> = L.restore.results;
const EMPTY = '—';

type Restoration = Pick<StayEntry, 'restoreDecisionNumber' | 'restoreDecisionDate' | 'restoreBasis' | 'restoreResult'>;

export function RestorationSection({ entry, masked }: { entry: Restoration; masked: readonly string[] }) {
  const shown = (cell: keyof Restoration, value: string | null | undefined) =>
    masked.includes(cell) ? L.restricted : value;
  const cells = [
    [T.decisionNumber, shown('restoreDecisionNumber', entry.restoreDecisionNumber)],
    [T.decisionDate, shown('restoreDecisionDate', entry.restoreDecisionDate && formatVNDate(entry.restoreDecisionDate))],
    [T.basis, shown('restoreBasis', entry.restoreBasis)],
    // A code without words is not shown as a code.
    [T.result, entry.restoreResult && RESULT_WORDS[entry.restoreResult]],
  ];
  return (
    <section
      data-testid="stay-restoration"
      aria-labelledby="stay-section-restoration"
      className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
    >
      <h2 id="stay-section-restoration" className="text-base font-semibold text-slate-800">
        {T.title}
      </h2>
      <dl className="grid gap-4 md:grid-cols-2">
        {cells.map(([label, value]) => (
          <div key={label}>
            <dt className={LABEL_BASE}>{label}</dt>
            <dd className="whitespace-pre-wrap break-words text-sm text-slate-800">{value || EMPTY}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
