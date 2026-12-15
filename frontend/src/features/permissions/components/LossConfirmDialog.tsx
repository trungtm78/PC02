import { Modal } from '@/components/shared/Modal';
import { permissions as L } from '@/locales/permissions.vi';
import { permissionLabel, type CatalogueIndex } from '../labels';
import { lostPermissions } from '../losses';
import type { PersonImpact } from '../types';
import { BTN, ImpactList } from './ui';

interface Props {
  /** The people who lose something, as `lossesOf` returns them. */
  losses: readonly PersonImpact[];
  teamNames?: Readonly<Record<string, string>>;
  index: CatalogueIndex;
  onConfirm: () => void;
  onCancel: () => void;
}

const T = L.teams.loss;
const BTN_CONFIRM = 'px-3 py-1.5 text-sm font-semibold bg-red-600 text-white rounded-md hover:bg-red-700';

/** Stands between a save and what it takes away: nothing is written until the person says so here. */
export function LossConfirmDialog({ losses, teamNames, index, onConfirm, onCancel }: Props) {
  return (
    <Modal
      open
      onClose={onCancel}
      title={T.title}
      footer={
        <>
          <button type="button" data-testid="loss-cancel" className={BTN} onClick={onCancel}>
            {T.cancel}
          </button>
          <button type="button" data-testid="loss-confirm" className={BTN_CONFIRM} onClick={onConfirm}>
            {T.confirm}
          </button>
        </>
      }
    >
      <div role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
        <p className="font-semibold">{T.people(losses.length)}</p>
        <p className="mt-1">{T.hint}</p>
      </div>
      <div className="text-sm text-slate-800">
        <h3 className="font-semibold">{T.permissions}</h3>
        <ul className="mt-1 list-disc pl-5">
          {lostPermissions(losses).map((row) => (
            <li key={row.permission} data-testid={`loss-permission-${row.permission}`}>
              {permissionLabel(index, row.permission)}: {T.holders(row.holders)}
              {row.narrowedOnly && ` (${L.preview.narrower})`}
            </li>
          ))}
        </ul>
      </div>
      <div className="text-sm text-slate-800">
        <h3 className="font-semibold">{T.detail}</h3>
        <ImpactList impacts={losses} teamNames={teamNames} index={index} testId="loss" />
      </div>
    </Modal>
  );
}
