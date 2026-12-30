import { Eye } from 'lucide-react';
import { BTN_PRIMARY } from '@/constants/styles';
import { petitionResults } from '@/locales/petitionResults.vi';

const L = petitionResults.form;

/** Over a petition the person cannot edit: what they can still do with it, and the button that does it (S-03). */
export function PetitionReadOnlyBanner({ onReport }: { onReport?: () => void }) {
  return (
    <div
      role="status"
      data-testid="bang-chi-xem"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-300 bg-slate-100 px-4 py-3 text-sm text-slate-700"
    >
      <Eye className="h-4 w-4 flex-shrink-0 text-slate-500" aria-hidden="true" />
      <p className="flex-1">{onReport ? L.reportOnly : L.viewOnly}</p>
      {onReport && (
        <button type="button" onClick={onReport} className={BTN_PRIMARY} data-testid="btn-nhap-ket-qua">
          {L.report}
        </button>
      )}
    </div>
  );
}
