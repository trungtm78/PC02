/**
 * "Phục hồi" from a row of the list (S-06 reached from S-01): the row does not carry what the dialog needs, so the entry
 * is read as it is now, then the dialog of the form is shown. The list is read again when the dialog closes after a
 * restore, not before: the notice of the restore stays until the person closes it.
 */
import { useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
  const restored = useRef(false);
  const reread = () => void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });

  if (entry.data) {
    return (
      <RestoreDialog
        entry={entry.data}
        onClose={() => {
          onClose();
          if (restored.current) reread();
        }}
        onRestored={() => {
          restored.current = true;
        }}
        onReload={() => {
          onClose();
          reread();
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
      {entry.isError ? (
        <p role="alert" className="text-sm text-red-700">
          {L.list.actions.restoreLoadFailed}
        </p>
      ) : (
        <p role="status" className="text-sm text-slate-600">
          {L.restore.loading}
        </p>
      )}
    </Modal>
  );
}
