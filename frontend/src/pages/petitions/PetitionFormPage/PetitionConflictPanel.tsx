import { AlertTriangle } from "lucide-react";
import { BTN_PRIMARY } from "@/constants/styles";
import { petitionForm } from "@/locales/petitionForm.vi";

const L = petitionForm.conflict;

export interface PetitionConflict {
  /** A result was reported since the form was opened. */
  newResult: { text: string; reportedAt: string } | null;
  /** The person typed in the result cell too. */
  ownResult: boolean;
  /** Cells both sides changed: what the form keeps is the person's, so theirs is shown. */
  bothChanged: { caption: string; theirs: string | null }[];
  /** The newer version may no longer be edited by this person. */
  readOnly: boolean;
}

/**
 * Somebody saved the petition while the form was open (AC-60): nothing was saved, and nothing typed is lost (BH-11).
 * The person takes the newer version over with their own text kept, then saves on top of it.
 */
export function PetitionConflictPanel({ conflict, onTake }: { conflict: PetitionConflict; onTake: () => void }) {
  const { newResult, ownResult, bothChanged, readOnly } = conflict;
  return (
    <div role="alert" data-testid="petition-conflict" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden="true" />
        <div className="flex-1 space-y-2">
          <p className="font-semibold">{L.title}</p>
          <p>{L.kept}</p>
          {newResult && (
            <div data-testid="conflict-new-result">
              <p>{L.newResult(newResult.reportedAt)}</p>
              <p className="mt-1 font-medium">{L.newResultText}</p>
              <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded border border-amber-200 bg-white p-2 text-slate-800">
                {newResult.text}
              </p>
              {ownResult && <p className="mt-1">{L.ownResult}</p>}
            </div>
          )}
          {bothChanged.length > 0 && (
            <div data-testid="conflict-both-changed">
              <p>{L.bothChanged}</p>
              <ul className="list-inside list-disc">
                {bothChanged.map(({ caption, theirs }) => (
                  <li key={caption} className="break-words">
                    <span className="font-medium">{caption}</span>
                    {theirs !== null && ` (${L.theirs(theirs || L.empty)})`}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {readOnly ? (
            <p className="font-medium">{L.noLongerEditable}</p>
          ) : (
            <button type="button" onClick={onTake} className={BTN_PRIMARY} data-testid="btn-lay-ban-moi">
              {L.take}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
