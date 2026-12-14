/**
 * A cell of a case or incident form that the register writes: its value, read-only, under the caption (AC-R06, BR-21).
 * Nothing in it can be typed, so nothing of it is sent when the form is saved.
 */
import type { ReactNode } from 'react';
import { useCatalog } from '@/hooks/useCatalog';
import { formatVNDate } from '@/lib/dates';
import { stayRegisterOwned as L } from '@/locales/stayRegisterOwned.vi';

export type RegisterOwnedKind = 'text' | 'date' | 'reasons';

interface Props {
  /** The name of the cell: `field-<name>` marks its value, as the cell of a form has it. */
  field: string;
  label: string;
  kind: RegisterOwnedKind;
  value: unknown;
  /** The catalog that names the reasons of a `reasons` cell. */
  catalogKey?: string;
}

function textOf(kind: RegisterOwnedKind, value: unknown): string {
  if (value === null || value === undefined || value === '') return L.empty;
  if (kind === 'date') {
    const day = formatVNDate(String(value));
    // A date the system cannot read is shown as it was written.
    return day === '—' ? String(value) : day;
  }
  return String(value);
}

/** The reasons by the words of their catalog; a code the catalog no longer knows is shown as it is. */
function ReasonLabels({ catalogKey, codes }: { catalogKey: string; codes: string[] }) {
  const { options } = useCatalog(catalogKey);
  return <>{codes.map((code) => options.find((option) => option.code === code)?.label ?? code).join('; ')}</>;
}

export function RegisterOwnedCell({ field, label, kind, value, catalogKey }: Props) {
  let shown: ReactNode;
  if (kind === 'reasons') {
    const codes = Array.isArray(value) ? (value as string[]) : [];
    shown =
      codes.length === 0 ? (
        L.empty
      ) : catalogKey ? (
        <ReasonLabels catalogKey={catalogKey} codes={codes} />
      ) : (
        codes.join(', ')
      );
  } else shown = textOf(kind, value);
  return (
    <div data-testid={`register-owned-${field}`}>
      <p className="mb-1.5 block text-sm font-medium text-slate-700">{label}</p>
      <div
        data-testid={`field-${field}`}
        aria-readonly="true"
        className="min-h-[2.375rem] rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
      >
        {shown}
      </div>
      <p className="mt-1 text-xs text-slate-500">{L.cellHint}</p>
    </div>
  );
}
