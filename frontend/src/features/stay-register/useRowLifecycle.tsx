/**
 * What a list of a register needs to offer the lifecycle operations of a row (archive, unarchive, undo a restoration,
 * undo an expiry, un-merge, close by reconciliation, delete with data): `open` for the menu of the row, the dialog to
 * draw once, and the notice that says what was done. Both registers' lists use it, so they cannot differ.
 */
import { useCallback, useState, type ReactNode } from 'react';
import { CheckCircle } from 'lucide-react';
import { LifecycleDialog, type LifecycleAction, type LifecycleTarget } from './components/LifecycleDialog';
import type { StayListItem } from './types';

export interface RowLifecycle {
  /** Opens the dialog of `action` on `row`, with the stamp the list read it with. */
  open: (row: StayListItem, action: LifecycleAction) => void;
  /** The dialog, drawn by the list (not inside the row: a click in it must not reach the row). */
  dialog: ReactNode;
  /** The sentence that says what was done, until the next operation. */
  notice: ReactNode;
}

export function useRowLifecycle(): RowLifecycle {
  const [target, setTarget] = useState<LifecycleTarget | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const open = useCallback((row: StayListItem, action: LifecycleAction) => {
    setDone(null);
    setTarget({ action, entry: { id: row.id, code: row.code, updatedAt: row.updatedAt, register: row.register } });
  }, []);
  return {
    open,
    dialog: target ? (
      <LifecycleDialog
        target={target}
        onClose={() => setTarget(null)}
        onDone={(notice) => {
          setTarget(null);
          setDone(notice);
        }}
      />
    ) : null,
    notice: done ? (
      <div
        role="status"
        data-testid="stay-lifecycle-notice"
        className="mx-6 mt-2 flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800"
      >
        <CheckCircle className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
        {done}
      </div>
    ) : null,
  };
}
