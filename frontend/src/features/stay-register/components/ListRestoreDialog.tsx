/**
 * "Phục hồi" from a row of the list (S-06 reached from S-01): the row does not carry what the dialog needs, so the entry
 * is read as it is now, then the dialog of the form is shown. The list is read again when the dialog closes after a
 * restore, not before: the notice of the restore stays until the person closes it. An entry that is found no longer in
 * force is said so instead of an empty form, and the list behind is read again at once.
 */
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { StayEntryStatus } from '@/shared/enums/generated';
import { Modal } from '@/components/shared/Modal';
import { BTN_PRIMARY, BTN_SECONDARY } from '@/constants/styles';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { STAY_QUERY_KEYS, stayRegisterApi } from '../api';
import { RestoreDialog } from './RestoreDialog';

export function ListRestoreDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const entry = useQuery({
    queryKey: [...STAY_QUERY_KEYS.detail(id), 'for-restore'],
    queryFn: () => stayRegisterApi.get(id),
    retry: false,
    // Never the copy of an earlier opening: the stamp of this one is what the restore is sent with.
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // The restore of this dialog ends the entry too: it must not be taken for somebody else's.
  const [restored, setRestored] = useState(false);
  // A refusal that says the row behind is out of date. A ref: the dialog may say so and close in the same turn.
  const outdated = useRef(false);
  const reread = () => void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
  const gone = !restored && !!entry.data && entry.data.status !== StayEntryStatus.ACTIVE;
  useEffect(() => {
    if (gone) void qc.invalidateQueries({ queryKey: [...STAY_QUERY_KEYS.all, 'list'] });
  }, [gone, qc]);

  if (entry.data && !gone) {
    return (
      <RestoreDialog
        entry={entry.data}
        onClose={() => {
          onClose();
          if (restored || outdated.current) reread();
        }}
        onRestored={() => setRestored(true)}
        onOutdated={() => {
          outdated.current = true;
        }}
      />
    );
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={L.list.actions.restore}
      maxWidth="max-w-md"
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>
            {L.list.actions.close}
          </button>
          {entry.isError && (
            <button type="button" className={BTN_PRIMARY} onClick={() => void entry.refetch()}>
              {L.list.retry}
            </button>
          )}
        </div>
      }
    >
      {entry.isError || gone ? (
        <p role="alert" className="text-sm text-red-700">
          {gone ? L.list.actions.restoreGone : L.list.actions.restoreLoadFailed}
        </p>
      ) : (
        <p role="status" className="text-sm text-slate-600">
          {L.restore.loading}
        </p>
      )}
    </Modal>
  );
}
