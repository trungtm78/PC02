/**
 * The limitation block of an entry's form: the date as the server's rule gives it for the cells typed, or as it is
 * stored when it is not the rule's to give; and, for who may adjust it, the three commands of BR-09. The commands act on
 * the entry as stored, so they are offered only while nothing typed is waiting to be saved, and not at all when the case
 * hides the limitation from this person (the routes would answer 403).
 */
import { useCallback, useState } from 'react';
import { BTN_SECONDARY } from '@/constants/styles';
import { usePermission } from '@/hooks/usePermission';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayEntryStatus, StayLimitationMode, type StayRegisterKind } from '@/shared/enums/generated';
import { stayResourceOf, type StayFormState } from '../formModel';
import type { StayEntryDetail } from '../types';
import { LimitationAdjustDialog, type LimitationAdjustKind } from './LimitationAdjustDialog';
import { LimitationPreview, type StoredLimitation } from './LimitationPreview';

const T = L.limitation;

/** The cells the preview is computed from: when the case hides one, the stored date is the only honest answer. */
const INPUT_CELLS = ['severity', 'occurredOn', 'receivedOn'] as const;

interface Props {
  register: StayRegisterKind;
  detail: StayEntryDetail | null;
  form: Pick<StayFormState, 'severity' | 'occurredOn' | 'receivedOn'>;
  masked: readonly string[];
  /** Something typed is not saved yet. */
  dirty: boolean;
  /** The entry changed meanwhile: read it again. */
  onReload: () => void;
  /** A command was saved and its dialog closed: every screen that shows the entry reads it again. */
  onChanged: () => void;
}

export function LimitationSection({ register, detail, form, masked, dirty, onReload, onChanged }: Props) {
  const { permissions } = usePermission();
  const [command, setCommand] = useState<LimitationAdjustKind | null>(null);
  const close = useCallback(() => setCommand(null), []);
  const done = useCallback(() => {
    setCommand(null);
    onChanged();
  }, [onChanged]);

  const restricted = masked.includes('limitationEndsOn');
  const inputsHidden = INPUT_CELLS.some((cell) => masked.includes(cell));
  const ended = !!detail && detail.status !== StayEntryStatus.ACTIVE;
  const byHand =
    detail?.limitationMode === StayLimitationMode.MANUAL || detail?.limitationMode === StayLimitationMode.NOT_APPLICABLE;
  const stored: StoredLimitation | null =
    detail && (ended || byHand || inputsHidden)
      ? { mode: detail.limitationMode, endsOn: detail.limitationEndsOn, reason: detail.limitationAdjustReason, ended }
      : null;

  const holds = permissions === null || permissions.includes(`adjustLimitation:${stayResourceOf(register)}`);
  const canAdjust = !!detail && !ended && !restricted && holds;
  const notApplicable = detail?.limitationMode === StayLimitationMode.NOT_APPLICABLE;

  const actions: { kind: LimitationAdjustKind; label: string; testId: string }[] = [
    { kind: 'MANUAL', label: T.adjust.manual, testId: 'limitation-action-manual' },
    ...(notApplicable ? [] : [{ kind: 'NOT_APPLICABLE' as const, label: T.adjust.notApplicable, testId: 'limitation-action-not-applicable' }]),
    ...(byHand ? [{ kind: 'RECOMPUTE' as const, label: T.adjust.recompute, testId: 'limitation-action-recompute' }] : []),
  ];

  return (
    <div data-testid="limitation-section" className="space-y-3">
      <LimitationPreview
        severity={form.severity}
        occurredOn={form.occurredOn}
        receivedOn={form.receivedOn}
        stored={stored}
        restricted={restricted}
      />
      {canAdjust && !dirty && (
        <div className="flex flex-wrap gap-2">
          {actions.map(({ kind, label, testId }) => (
            <button key={kind} type="button" data-testid={testId} className={BTN_SECONDARY} onClick={() => setCommand(kind)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {canAdjust && dirty && (
        <p data-testid="limitation-save-first" className="text-xs text-slate-600">
          {T.adjust.saveFirst}
        </p>
      )}
      {command && detail && (
        <LimitationAdjustDialog command={command} entry={detail} onClose={close} onReload={onReload} onDone={done} />
      )}
    </div>
  );
}
