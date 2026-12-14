/** The word of a cell of an entry, for the screens that name cells: the history and a refusal that lists them. */
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterHistory as T } from '@/locales/stayRegisterHistory.vi';
import type { StayRegisterKind } from '@/shared/enums/generated';

/** The word of a cell of the entry: its own (limitation, expiry), else the form's (the decision cells by register). */
export function cellLabel(field: string, register: StayRegisterKind): string | null {
  const own = (T.fields as Record<string, string>)[field];
  if (own) return own;
  const labels = L.form.fields as Record<string, unknown>;
  const label = labels[field] ?? labels[field.replace(/Id$/, '')];
  if (typeof label === 'string') return label;
  if (typeof label === 'object' && label !== null) return (label as Record<string, string>)[register] ?? null;
  return null;
}
