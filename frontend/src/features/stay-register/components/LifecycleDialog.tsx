/**
 * The dialog of one lifecycle operation of an entry (archive, unarchive, undo a restoration, undo an expiry, un-merge,
 * close by reconciliation, delete with data), whichever screen opens it: the row of a list, the form of the entry. The
 * screen says which operation and on which entry (as it read it); this chooses the dialog, and reads the registers again
 * when the operation is done or the entry turns out to have changed.
 */
import { useQueryClient } from '@tanstack/react-query';
import { STAY_QUERY_KEYS } from '../api';
import { PurgeDialog } from './PurgeDialog';
import { ReasonDialog, type ReasonAction, type ReasonDialogEntry } from './ReasonDialog';

export type LifecycleAction = ReasonAction | 'purge';

/** What a screen opens the dialog with: the operation and the entry as the screen read it. */
export interface LifecycleTarget {
  action: LifecycleAction;
  entry: ReasonDialogEntry;
}

interface Props {
  target: LifecycleTarget;
  onClose: () => void;
  /** The operation was done: the sentence that says so, for the screen's notice. */
  onDone: (notice: string, target: LifecycleTarget) => void;
}

export function LifecycleDialog({ target, onClose, onDone }: Props) {
  const qc = useQueryClient();
  const reread = () => void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
  const done = (notice: string) => {
    reread();
    onDone(notice, target);
  };
  if (target.action === 'purge')
    return <PurgeDialog id={target.entry.id} onClose={onClose} onDone={done} onReload={() => { reread(); onClose(); }} />;
  return (
    <ReasonDialog
      action={target.action}
      entry={target.entry}
      onClose={onClose}
      onDone={done}
      onReload={() => {
        reread();
        onClose();
      }}
    />
  );
}
