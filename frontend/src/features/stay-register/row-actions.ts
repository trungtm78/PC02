/**
 * The quick actions of a row of a register list (AC-03, S-01). What a row offers is what the server says of it
 * (`row.can`): a delete or a restore that is not possible is not offered at all (AC-40, AC-71); an edit out of reach is
 * shown locked, with its reason.
 */
import { Eye, Hourglass, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { createRowActionRegistry } from '@/features/_shared/row-actions/registry';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { STAY_PATHS } from './menu';
import type { StayListItem } from './types';

export interface StayRowOpeners {
  restore: (row: StayListItem) => void;
  delete: (row: StayListItem) => void;
}

/** `may.edit`: whether this person holds the permission to edit entries at all. */
export function stayRowActions(may: { edit: boolean }, open: StayRowOpeners) {
  return createRowActionRegistry<StayListItem>().registerMany([
    {
      key: 'view',
      label: L.list.actions.view,
      icon: Eye,
      position: 'inline',
      execute: (row, ctx) => ctx.navigate(STAY_PATHS[row.register].view(row.id)),
      testid: 'btn-view',
    },
    {
      key: 'edit',
      label: L.list.actions.edit,
      icon: Pencil,
      position: 'inline',
      visible: () => may.edit,
      disabled: (row) => (row.can.edit ? null : L.list.actions.editLocked),
      execute: (row, ctx) => ctx.navigate(STAY_PATHS[row.register].edit(row.id)),
      testid: 'btn-edit',
    },
    {
      key: 'restore',
      label: L.list.actions.restore,
      icon: RotateCcw,
      position: 'inline',
      visible: (row) => row.can.restore,
      execute: (row) => open.restore(row),
      testid: 'btn-restore',
    },
    {
      // The form of the entry opens the dialog: it reads the entry as it is now, and holds the stamp the record is sent with.
      key: 'recogniseExpiry',
      label: L.recogniseExpiry.action,
      icon: Hourglass,
      position: 'inline',
      visible: (row) => row.canRecogniseExpiry === true,
      execute: (row, ctx) => ctx.navigate(`${STAY_PATHS[row.register].view(row.id)}?recogniseExpiry=1`),
      testid: 'btn-recognise-expiry',
    },
    {
      key: 'delete',
      label: L.list.actions.delete,
      icon: Trash2,
      position: 'inline',
      danger: true,
      visible: (row) => row.can.delete,
      execute: (row) => open.delete(row),
      testid: 'btn-delete',
    },
  ]);
}
