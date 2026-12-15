/** Stands where "Phục hồi" would be when the server offers none, saying why and what to do (SPEC L5). */
import { Info } from 'lucide-react';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { INCIDENT_STATUS_LABEL } from '@/shared/enums/status-labels';
import type { StayRestoreBlock } from '../types';

function wordsOf(block: StayRestoreBlock): string {
  switch (block.reason) {
    case 'LIMITATION_EXPIRED':
      return L.restore.limitationExpired;
    case 'LIMITATION_UNREADABLE':
      // The words of the refusal the server gives the same person.
      return L.errors.STAY_RESTORE_LIMITATION_UNREADABLE;
    case 'DECISION_DATE_IN_FUTURE':
      return L.form.restoreBlockedByFutureDecision;
    case 'RECORD_NOT_SUSPENDED':
      return L.restore.recordNotSuspended(INCIDENT_STATUS_LABEL[block.recordStatus] ?? '—');
  }
}

export function RestoreBlockedNotice({ block }: { block: StayRestoreBlock }) {
  return (
    <p
      data-testid="stay-restore-blocked"
      className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
    >
      <Info className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
      {wordsOf(block)}
    </p>
  );
}
