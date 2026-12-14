/**
 * The lifecycle operations of the entry shown on its form (archive, unarchive, undo a restoration, undo an expiry,
 * un-merge, close by reconciliation, delete with data): the buttons the server says the person may use (`detail.can*`),
 * the dialog, the notice of what was done, and the band that says the entry no longer matches its record (AC-103). The
 * same dialogs as the rows of the list.
 */
import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, AlertTriangle, CheckCircle, GitMerge, ShieldAlert, Trash2, Undo2 } from 'lucide-react';
import { BTN_SECONDARY } from '@/constants/styles';
import { StayEntryStatus } from '@/shared/enums/generated';
import { stayRegisterLifecycle as T } from '@/locales/stayRegisterLifecycle.vi';
import { LifecycleDialog, type LifecycleAction, type LifecycleTarget } from './components/LifecycleDialog';
import type { StayEntryDetail } from './types';

interface Offer {
  action: LifecycleAction;
  offered: (detail: StayEntryDetail) => boolean | undefined;
  icon: typeof Archive;
}

const OFFERS: Offer[] = [
  { action: 'archive', offered: (d) => d.canArchive, icon: Archive },
  { action: 'unarchive', offered: (d) => d.canUnarchive, icon: ArchiveRestore },
  { action: 'undoRestore', offered: (d) => d.canUndoRestore, icon: Undo2 },
  { action: 'undoExpiry', offered: (d) => d.canUndoExpiry, icon: Undo2 },
  { action: 'unmerge', offered: (d) => d.canUnmerge, icon: GitMerge },
  { action: 'reconcile', offered: (d) => d.canReconcile, icon: ShieldAlert },
  { action: 'purge', offered: (d) => d.canPurge, icon: Trash2 },
];

export interface EntryLifecycle {
  /** Whether any operation is offered for this entry (the action bar is drawn for it). */
  any: boolean;
  buttons: (at: '' | '-bottom') => ReactNode;
  /** The dialog and the notice of what was done: drawn once by the form. */
  dialog: ReactNode;
  notice: ReactNode;
  /** "Hồ sơ gốc đã bị xoá" / "không còn khớp": drawn once, where the form says what is wrong with the entry. */
  divergence: ReactNode;
}

/**
 * `onPurged`: the entry is gone (deleted with its data): the form leaves for the list, which says so. `mode` view only:
 * a form being edited offers none of these.
 */
export function useEntryLifecycle(
  detail: StayEntryDetail | undefined,
  mode: string,
  onPurged: (code: string) => void,
): EntryLifecycle {
  const [target, setTarget] = useState<LifecycleTarget | null>(null);
  // The words of what was done are held by the query client, not by the component: an operation gives the entry a new
  // stamp, and a new stamp starts the form again, which would take component state away with it. `gcTime: 0` forgets
  // them when the page of the entry is left (the form started again picks them up within the same commit).
  const qc = useQueryClient();
  const doneKey = ['stay-lifecycle-done', detail?.id ?? ''];
  const { data: done } = useQuery<string | null>({ queryKey: doneKey, queryFn: () => null, enabled: false, gcTime: 0 });
  const setDone = (words: string | null) => qc.setQueryData(doneKey, words);
  const offers = detail && mode === 'view' ? OFFERS.filter((offer) => offer.offered(detail) === true) : [];
  const open = (action: LifecycleAction) => {
    if (!detail) return;
    setDone(null);
    setTarget({
      action,
      entry: { id: detail.id, code: detail.code, updatedAt: detail.updatedAt, register: detail.register },
    });
  };
  // Only an entry in force can diverge from its record: an ended one is history (AC-103).
  const diverged =
    !!detail && detail.status === StayEntryStatus.ACTIVE && (detail.divergesFromRecord || detail.sourceRecord?.deleted === true);
  return {
    any: offers.length > 0,
    buttons: (at) =>
      offers.map(({ action, icon: Icon }) => (
        <button
          key={action}
          type="button"
          data-testid={`stay-${action}${at}`}
          className={`${BTN_SECONDARY} flex items-center gap-2`}
          onClick={() => open(action)}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
          {T.actions[action]}
        </button>
      )),
    dialog: target ? (
      <LifecycleDialog
        target={target}
        onClose={() => setTarget(null)}
        onDone={(notice, done_) => {
          setTarget(null);
          if (done_.action === 'purge') onPurged(done_.entry.code);
          else setDone(notice);
        }}
      />
    ) : null,
    notice: done ? (
      <p
        role="status"
        data-testid="stay-lifecycle-notice"
        className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800"
      >
        <CheckCircle className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
        {done}
      </p>
    ) : null,
    divergence:
      diverged && detail ? (
        <p
          role="status"
          data-testid="stay-diverges"
          className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
        >
          <AlertTriangle className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
          <strong className="font-semibold">{T.banner.flag}.</strong>
          {detail.sourceRecord?.deleted ? T.banner.recordDeleted : T.banner.diverges}
          {detail.canReconcile ? ` ${T.banner.reconcileHint}` : ''}
        </p>
      ) : null,
  };
}
