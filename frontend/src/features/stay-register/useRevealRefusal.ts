import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

/**
 * After a press was refused for some cells: the first of them is brought into view and given the focus, so that the
 * refusal is seen where the button was pressed even when the cell is scrolled out of the dialog (QR-05, QR-18).
 *
 * `container` goes on an element around the cells; call `reveal` in the same turn the errors are set. It runs once per
 * call, after those errors are drawn: typing in a cell afterwards moves nothing.
 */
export function useRevealRefusal<T extends HTMLElement = HTMLDivElement>(): {
  container: RefObject<T | null>;
  reveal: () => void;
} {
  const container = useRef<T | null>(null);
  const [refusals, setRefusals] = useState(0);
  useEffect(() => {
    if (refusals === 0) return;
    const cell = container.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    cell?.focus({ preventScroll: true });
    // jsdom has no `scrollIntoView`.
    cell?.scrollIntoView?.({ block: 'center' });
  }, [refusals]);
  const reveal = useCallback(() => setRefusals((count) => count + 1), []);
  return { container, reveal };
}
