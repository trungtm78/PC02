import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '@/components/shared/Modal';
import { BTN_PRIMARY, BTN_SECONDARY } from '@/constants/styles';
import { extractApiError } from '@/lib/api-errors';
import { khopKhongDau } from '@/lib/bo-dau';
import { useLeaveGuard } from '@/lib/useLeaveGuard';
import { dataAccess as L } from '@/locales/dataAccess.vi';
import {
  choiceOf,
  dataAccessApi,
  sameChoice,
  withTicks,
  type AccessChoice,
  type AccessColumn,
  type DataAccess,
} from './dataAccess';

const COLUMNS: readonly { key: AccessColumn; label: string }[] = [
  { key: 'view', label: L.view },
  { key: 'update', label: L.update },
];
const NONE: AccessChoice = { view: new Set(), update: new Set(), implied: new Set() };

export interface DataAccessDialogProps {
  userId: string;
  userName: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}

/** Ticks a whole column; half-ticked while only some of its units are. */
function SelectAll({
  label,
  count,
  total,
  disabled,
  onChange,
}: {
  label: string;
  count: number;
  total: number;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const box = useRef<HTMLInputElement>(null);
  // Before the paint: the box never shows "none" for a moment while some units are ticked.
  useLayoutEffect(() => {
    if (box.current) box.current.indeterminate = count > 0 && count < total;
  }, [count, total]);
  return (
    <input
      ref={box}
      type="checkbox"
      className="h-4 w-4"
      checked={total > 0 && count === total}
      disabled={disabled}
      onChange={() => onChange(count < total)}
      aria-label={label}
      title={label}
    />
  );
}

/** What one person may see and update of the units they do not belong to (SPEC L5, S-04). Saved as a whole set. */
export function DataAccessDialog({ userId, userName, onClose, onSaved }: DataAccessDialogProps) {
  const [access, setAccess] = useState<DataAccess | null>(null);
  const [choice, setChoice] = useState<AccessChoice>(NONE);
  const [loadFailed, setLoadFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    dataAccessApi
      .read(userId)
      .then((read) => {
        if (!current) return;
        setAccess(read);
        setChoice(choiceOf(read.units));
      })
      .catch(() => {
        if (current) setLoadFailed(true);
      });
    return () => {
      current = false;
    };
  }, [userId, round]);

  const reload = useCallback(() => {
    setAccess(null);
    setLoadFailed(false);
    setRound((n) => n + 1);
  }, []);

  const units = useMemo(() => access?.units ?? [], [access]);
  const shown = useMemo(() => units.filter((u) => khopKhongDau(u.name, search)), [units, search]);
  const editable = access !== null && !access.user.isAdmin;
  const dirty = editable && !sameChoice(choice, choiceOf(units));
  // Reloading, closing the tab, going back: the ways out that are not a button of this dialog.
  useLeaveGuard(dirty, L.confirmDiscard);

  const tick = (column: AccessColumn, ids: readonly string[], on: boolean) => {
    setChoice((prev) => withTicks(prev, column, ids, on));
    setError('');
  };

  const close = () => {
    if (saving || (dirty && !window.confirm(L.confirmDiscard))) return;
    onClose();
  };

  const save = async () => {
    if (!access || saving) return;
    setSaving(true);
    setError('');
    try {
      await dataAccessApi.save(userId, { version: access.version, view: [...choice.view], update: [...choice.update] });
      onSaved(L.saved(access.user.name, choice.view.size, choice.update.size));
      onClose();
    } catch (err: unknown) {
      const { code, status } = extractApiError(err);
      const known = code ? L.errors[code] : undefined;
      setError(known ?? (status === 403 ? L.forbidden : L.saveFailed));
      // These three mean that what is on screen is no longer what the server has: show what it has now.
      if (known) reload();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={close}
      title={L.title(userName)}
      maxWidth="max-w-2xl"
      notice={
        error ? (
          <p role="alert" className="text-sm text-red-700" data-testid="data-access-error">
            {error}
          </p>
        ) : null
      }
      footer={
        <>
          {editable && (
            <p role="status" className="mr-auto self-center text-sm text-slate-700" data-testid="data-access-counts">
              {L.counts(choice.view.size, choice.update.size)}
            </p>
          )}
          <button type="button" onClick={close} disabled={saving} className={BTN_SECONDARY}>
            {L.close}
          </button>
          {editable && (
            <button type="button" onClick={() => void save()} disabled={saving || !dirty} className={BTN_PRIMARY} data-testid="data-access-save">
              {saving ? L.saving : L.save}
            </button>
          )}
        </>
      }
    >
      {loadFailed ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700">
          <span>{L.loadFailed}</span>
          <button type="button" onClick={reload} className={BTN_SECONDARY}>
            {L.retry}
          </button>
        </div>
      ) : access === null ? (
        <p role="status" className="text-sm text-slate-500">
          {L.loading}
        </p>
      ) : access.user.isAdmin ? (
        <p className="text-sm text-slate-700">{L.admin}</p>
      ) : (
        <>
          <p className="text-sm text-slate-700" data-testid="data-access-own-units">
            <span className="font-semibold">{L.ownUnits}:</span>{' '}
            {access.ownUnits.length > 0 ? access.ownUnits.map((u) => u.name).join(', ') : L.noOwnUnits}
          </p>
          <p className="text-xs text-slate-500">{L.explain}</p>
          {units.length === 0 ? (
            <p className="text-sm text-slate-500">{L.noUnits}</p>
          ) : (
            <>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label={L.search}
                placeholder={L.search}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {search.trim() !== '' && <p className="text-xs text-slate-600">{L.filterNote(units.length)}</p>}
              <div className="max-h-[42vh] overflow-y-auto rounded-lg border border-slate-200">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr className="border-b border-slate-200">
                      <th scope="col" className="px-3 py-2 text-left font-semibold text-slate-700">
                        {L.unit}
                      </th>
                      {COLUMNS.map(({ key, label }) => (
                        <th key={key} scope="col" className="w-32 px-3 py-2 text-left font-semibold text-slate-700">
                          <span className="inline-flex items-center gap-2">
                            <SelectAll
                              label={L.selectAll(label, units.length)}
                              count={choice[key].size}
                              total={units.length}
                              disabled={saving}
                              onChange={(on) => tick(key, units.map((u) => u.id), on)}
                            />
                            {label}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {shown.map((unit) => (
                      <tr key={unit.id} className="hover:bg-slate-50">
                        <th scope="row" className="px-3 py-1.5 text-left font-normal text-slate-800">
                          {unit.name}
                        </th>
                        {COLUMNS.map(({ key, label }) => (
                          <td key={key} className="px-3 py-1.5">
                            <input
                              type="checkbox"
                              className="h-4 w-4"
                              checked={choice[key].has(unit.id)}
                              disabled={saving}
                              onChange={(e) => tick(key, [unit.id], e.target.checked)}
                              aria-label={L.cell(label, unit.name)}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {shown.length === 0 && <p className="px-3 py-4 text-sm text-slate-500">{L.noMatch(search.trim())}</p>}
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
