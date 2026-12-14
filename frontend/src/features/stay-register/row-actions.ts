/**
 * The quick actions of a row of a register list (AC-03, S-01). What a row offers is what the server says of it
 * (`row.can`): a delete or a restore that is not possible is not offered at all (AC-40, AC-71); an edit out of reach is
 * shown locked, with its reason.
 */
import { Archive, ArchiveRestore, Eye, GitMerge, Hourglass, Pencil, RotateCcw, ShieldAlert, Trash2, Undo2 } from 'lucide-react';
import { createRowActionRegistry } from '@/features/_shared/row-actions/registry';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterLifecycle as T } from '@/locales/stayRegisterLifecycle.vi';
import { STAY_PATHS } from './menu';
import type { LifecycleAction } from './components/LifecycleDialog';
import type { StayListItem } from './types';

export interface StayRowOpeners {
  restore: (row: StayListItem) => void;
  delete: (row: StayListItem) => void;
  /** The dialog of a lifecycle operation (archive, undo, un-merge, reconcile, delete with data) on the row. */
  lifecycle?: (row: StayListItem, action: LifecycleAction) => void;
}

/** The lifecycle operations of a row, in the order of the menu: each is offered only where the row says it can (AC-68, AC-69, AC-72, AC-102, AC-103). */
const LIFECYCLE_MENU: {
  action: LifecycleAction;
  can: (row: StayListItem) => boolean | undefined;
  icon: typeof Archive;
  danger?: boolean;
}[] = [
  { action: 'archive', can: (row) => row.can.archive, icon: Archive },
  { action: 'unarchive', can: (row) => row.can.unarchive, icon: ArchiveRestore },
  { action: 'undoRestore', can: (row) => row.can.undoRestore, icon: Undo2 },
  { action: 'undoExpiry', can: (row) => row.can.undoExpiry, icon: Undo2 },
  { action: 'unmerge', can: (row) => row.can.unmerge, icon: GitMerge },
  { action: 'reconcile', can: (row) => row.can.reconcile, icon: ShieldAlert, danger: true },
  { action: 'purge', can: (row) => row.can.purge, icon: Trash2, danger: true },
];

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
    ...LIFECYCLE_MENU.map(({ action, can, icon, danger }) => ({
      key: action,
      label: T.actions[action],
      icon,
      position: 'menu' as const,
      danger,
      visible: (row: StayListItem) => can(row) === true && open.lifecycle !== undefined,
      execute: (row: StayListItem) => open.lifecycle?.(row, action),
      testid: `btn-${action}`,
    })),
  ]);
}
