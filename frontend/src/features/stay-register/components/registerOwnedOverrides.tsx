/** The cells of a form tab that the register owns, as the `renderOverride` of that tab draws them (AC-R06). */
import type { ReactNode } from 'react';
import { RegisterOwnedCell } from './RegisterOwnedCell';

/** The items of `items` as read-only cells, keyed by field name. */
export function registerOwnedOverrides(
  items: readonly { field: string; kind: string; source?: string }[],
  read: (field: string) => unknown,
  catalogKeyOf: (item: { field: string; source?: string }) => string | undefined = (item) => item.source,
): Record<string, (label: string) => ReactNode> {
  return Object.fromEntries(
    items.map((item) => [
      item.field,
      (label: string) => (
        <RegisterOwnedCell
          field={item.field}
          label={label}
          kind={item.kind === 'date' ? 'date' : item.kind === 'multiselect' ? 'reasons' : 'text'}
          value={read(item.field)}
          catalogKey={catalogKeyOf(item)}
        />
      ),
    ]),
  );
}
