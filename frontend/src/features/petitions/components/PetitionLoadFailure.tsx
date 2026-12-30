import { BTN_PRIMARY, BTN_SECONDARY } from '@/constants/styles';
import { petitionResults } from '@/locales/petitionResults.vi';

const L = petitionResults.form;

export type PetitionLoadProblem = 'forbidden' | 'missing' | 'failed';

/** In place of the form when the petition could not be read: an empty form there would look like an empty petition. */
export function PetitionLoadFailure({
  problem,
  onBack,
  onRetry,
}: {
  problem: PetitionLoadProblem;
  onBack: () => void;
  onRetry: () => void;
}) {
  const words = {
    forbidden: [L.forbiddenTitle, L.forbiddenText],
    missing: [L.missingTitle, L.missingText],
    failed: [L.failedTitle, L.failedText],
  }[problem];
  return (
    <div role="alert" className="mx-auto max-w-xl p-6 py-16 text-center" data-testid={`petition-load-${problem}`}>
      <h1 className="text-lg font-bold text-slate-800">{words[0]}</h1>
      <p className="mt-2 text-sm text-slate-600">{words[1]}</p>
      <div className="mt-6 flex justify-center gap-3">
        <button type="button" onClick={onBack} className={problem === 'failed' ? BTN_SECONDARY : BTN_PRIMARY}>
          {L.back}
        </button>
        {problem === 'failed' && (
          <button type="button" onClick={onRetry} className={BTN_PRIMARY}>
            {L.retry}
          </button>
        )}
      </div>
    </div>
  );
}
