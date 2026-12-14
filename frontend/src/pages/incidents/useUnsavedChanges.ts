import { useCallback, useState } from 'react';

/** An emptied cell and a cell the record never had are the same thing. */
const comparable = (values: unknown) =>
  JSON.stringify(values, (_key, value: unknown) => (value === '' || value === null ? undefined : value));

/**
 * Whether a form holds something the record does not (BH-1). The screen says what the record holds: when it reads it
 * into the form, and when it saves. Anything the form rewrites by itself on reading must be part of what is said.
 */
export function useUnsavedChanges<T>(current: T) {
  const [record, setRecord] = useState<{ values: T } | null>(null);

  /** The record holds these values: just read, or just saved. */
  const accept = useCallback((values: T) => setRecord({ values }), []);
  /** The record changed by another road (an assignment saved in its own window): apply the same change to it. */
  const rebase = useCallback(
    (change: (values: T) => T) => setRecord((held) => held && { values: change(held.values) }),
    [],
  );

  return { dirty: record !== null && comparable(current) !== comparable(record.values), accept, rebase };
}
