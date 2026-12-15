/**
 * "Phục hồi" on the screen of a suspended or discontinued case the governed workflow has not taken over: the button,
 * or, where the restoration would be refused (BR-32), the reason. Both read the one answer.
 */
import { useRecordRestoreBlock } from '../useRecordRestoreBlock';
import { RestoreBlockedNotice } from './RestoreBlockedNotice';

export function CaseRestoreButton({
  caseId,
  label,
  onRestore,
}: {
  caseId: string;
  label: string;
  onRestore: () => void;
}) {
  const { block, pending } = useRecordRestoreBlock('cases', caseId, true);
  if (pending || block) return null;
  return (
    <button
      type="button"
      onClick={onRestore}
      className="px-4 py-2 border border-green-300 text-green-700 bg-green-50 rounded-lg hover:bg-green-100 transition-colors text-sm font-medium"
      data-testid="btn-case-restore"
    >
      {label}
    </button>
  );
}

export function CaseRestoreBlockedReason({ caseId }: { caseId: string }) {
  const { block } = useRecordRestoreBlock('cases', caseId, true);
  return block ? <RestoreBlockedNotice block={block} /> : null;
}
