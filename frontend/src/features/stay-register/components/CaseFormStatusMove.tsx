/**
 * Under the status select of the case edit form: says, before anything is asked, that a move into or out of
 * Tạm đình chỉ / Đình chỉ is made by a decision in the register, and, once such a status is chosen, hands the choice
 * over to the right place (the register dialog for a case not taken over, the governed legal actions for a taken-over
 * one). The form itself never sends that status.
 */
import { Link } from 'react-router-dom';
import { CASE_STATUS_LABEL } from '@/shared/enums/status-labels';
import { stayCaseForm as T } from '@/locales/stayCaseForm.vi';
import { A11Y_FOCUS_RING, BTN_OUTLINE_SLATE, BTN_PRIMARY } from '@/constants/styles';

/** Where the choice goes: the dialog, the governed legal actions, or the detail page when neither is known. */
export type StayMoveRoute = 'dialog' | 'legal' | 'detail';

interface Props {
  caseId: string | undefined;
  /** The status the case has as saved. */
  storedStatus: string | null;
  /** The stay-related status the person chose (kept off the form), `null` when none waits. */
  chosenStatus: string | null;
  route: StayMoveRoute;
  onOpenDialog: () => void;
  onDismiss: () => void;
}

const labelOf = (status: string | null) =>
  status ? ((CASE_STATUS_LABEL as Record<string, string>)[status] ?? status) : '';

export function CaseFormStatusMove({ caseId, storedStatus, chosenStatus, route, onOpenDialog, onDismiss }: Props) {
  return (
    <div className="space-y-2" data-testid="status-stay-move">
      <p className="text-xs text-slate-500" data-testid="status-stay-hint">
        {T.hint}
      </p>
      {chosenStatus && (
        <div
          role="status"
          data-testid="status-stay-notice"
          className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <p>{T.notice.chosen(labelOf(storedStatus), labelOf(chosenStatus))}</p>
          <p className="mt-1">
            {route === 'dialog' ? T.notice.dialog : route === 'legal' ? T.notice.legal : T.notice.unknown}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {route === 'dialog' && (
              <button type="button" data-testid="btn-open-stay-dialog" className={BTN_PRIMARY} onClick={onOpenDialog}>
                {T.notice.openDialog}
              </button>
            )}
            {route !== 'dialog' && caseId && (
              <Link
                to={route === 'legal' ? `/cases/${caseId}/governance?tab=legal` : `/cases/${caseId}`}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="link-open-stay-route"
                className={`${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING}`}
              >
                {route === 'legal' ? T.notice.openLegal : T.notice.openDetail}
              </Link>
            )}
            <button type="button" data-testid="btn-dismiss-stay-choice" className={BTN_OUTLINE_SLATE} onClick={onDismiss}>
              {T.notice.keepCurrent}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
