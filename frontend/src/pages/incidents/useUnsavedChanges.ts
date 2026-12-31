import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/** An emptied cell and a cell the record never had are the same thing. */
const comparable = (values: unknown) =>
  JSON.stringify(values, (_key, value: unknown) => (value === '' || value === null ? undefined : value));

export const sameValues = (a: unknown, b: unknown) => comparable(a) === comparable(b);

type Cells = Record<string, unknown>;

const cellNames = (...groups: object[]) => [...new Set(groups.flatMap((group) => Object.keys(group)))];

/** The cells of one object that are not each on their own. */
export interface CellShape {
  /** Cells that are one thing to the person: compared, kept and replaced together. */
  together?: readonly (readonly string[])[];
  /** Cells holding an object whose entries are cells of their own. */
  nested?: readonly string[];
}

/** The cells the person knows, each as the list of names it is made of; the nested objects are gone into apart. */
function cellsOf(held: Cells, current: Cells, { together = [], nested = [] }: CellShape) {
  const taken = new Set([...together.flat(), ...nested]);
  const alone = cellNames(held, current).filter((name) => !taken.has(name));
  return [...together, ...alone.map((name) => [name])];
}

const entriesOf = (value: unknown) => (value ?? {}) as Cells;

/** `newer`, the record as read again, keeping every cell the person changed since it was last read or saved. */
export function keepTyped<T extends object>(newer: T, held: T, current: T, shape: CellShape = {}): T {
  const [is, was, typed] = [newer, held, current] as Cells[];
  const kept: Cells = { ...is };
  for (const names of cellsOf(was, typed, shape)) {
    if (names.every((name) => sameValues(typed[name], was[name]))) continue;
    for (const name of names) kept[name] = typed[name];
  }
  for (const name of shape.nested ?? []) {
    kept[name] = keepTyped(entriesOf(is[name]), entriesOf(was[name]), entriesOf(typed[name]));
  }
  return kept as T;
}

/** The cells the person changed that were also changed in the record, to something else. A nested one is `outer.inner`. */
export function cellsChangedOnBothSides<T extends object>(newer: T, held: T, current: T, shape: CellShape = {}): string[] {
  const [is, was, typed] = [newer, held, current] as Cells[];
  const differ = (names: readonly string[], a: Cells, b: Cells) => names.some((name) => !sameValues(a[name], b[name]));
  return [
    ...cellsOf(was, typed, shape)
      .filter((names) => differ(names, typed, was) && differ(names, is, was) && differ(names, typed, is))
      .flat(),
    ...(shape.nested ?? []).flatMap((name) =>
      cellsChangedOnBothSides(entriesOf(is[name]), entriesOf(was[name]), entriesOf(typed[name])).map((inner) => `${name}.${inner}`),
    ),
  ];
}

/** Whether a cell the person changed was also changed in the record, to something else. */
export const changedOnBothSides = <T extends object>(newer: T, held: T, current: T, shape: CellShape = {}): boolean =>
  cellsChangedOnBothSides(newer, held, current, shape).length > 0;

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
