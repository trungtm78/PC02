import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/** An emptied cell and a cell the record never had are the same thing. */
const comparable = (values: unknown) =>
  JSON.stringify(values, (_key, value: unknown) => (value === '' || value === null ? undefined : value));

export const sameValues = (a: unknown, b: unknown) => comparable(a) === comparable(b);

type Cells = Record<string, unknown>;

const cellNames = (...groups: object[]) => [...new Set(groups.flatMap((group) => Object.keys(group)))];

/** `newer`, the record as read again, keeping every cell the person changed since it was last read or saved. */
export function keepTyped<T extends object>(newer: T, held: T, current: T): T {
  const kept: Cells = { ...(newer as Cells) };
  for (const name of cellNames(held, current)) {
    const typed = (current as Cells)[name];
    if (!sameValues(typed, (held as Cells)[name])) kept[name] = typed;
  }
  return kept as T;
}

/** Whether a cell the person changed was also changed in the record, to something else. */
export function changedOnBothSides<T extends object>(newer: T, held: T, current: T): boolean {
  return cellNames(held, current).some((name) => {
    const [was, is, typed] = [held, newer, current].map((group) => (group as Cells)[name]);
    return !sameValues(typed, was) && !sameValues(is, was) && !sameValues(typed, is);
  });
}

/**
 * Whether a form holds something the record does not (BH-1). The screen says what the record holds: when it reads it
 * into the form, and when it saves. Anything the form rewrites by itself on reading must be part of what is said.
 */
export function useUnsavedChanges<T>(current: T) {
  const [record, setRecord] = useState<{ values: T } | null>(null);
  const recordRef = useRef<{ values: T } | null>(null);
  const currentRef = useRef(current);
  useLayoutEffect(() => {
    currentRef.current = current;
  });

  /** The record holds these values: just read, or just saved. */
  const accept = useCallback((values: T) => {
    recordRef.current = { values };
    setRecord(recordRef.current);
  }, []);
  /** The record changed by another road (an assignment saved in its own window): apply the same change to it. */
  const rebase = useCallback(
    (change: (values: T) => T) => {
      if (recordRef.current) accept(change(recordRef.current.values));
    },
    [accept],
  );
  /** What the record holds and what the form holds, for code that answers after the render it was made in. */
  const held = useCallback(() => recordRef.current?.values ?? null, []);
  const latest = useCallback(() => currentRef.current, []);

  return { dirty: record !== null && !sameValues(current, record.values), accept, rebase, held, latest };
}
