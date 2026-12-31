import { useCallback, useMemo, useState } from 'react';

const CHOSEN = 'pc02:chosen';

/**
 * A select drawn by hand has no cell of its own, so the browser sends no `change` when something is chosen in it
 * (BH-150). It calls this after its own `onChange`, with any element of itself: the form around it then knows.
 */
export function announceChoice(from: Element | null) {
  from?.dispatchEvent(new Event(CHOSEN, { bubbles: true }));
}

/**
 * Whether the person has changed a cell since the form was opened, or last saved. For a form that fills many cells by
 * itself while it loads (defaults, a copied record, the address): comparing values would take those for typing. Spread
 * `watch` on the element around the cells; give `typed` to `useLeaveGuard`; call `forget` once the form is saved.
 */
export function useTyped() {
  const [typed, setTyped] = useState(false);
  const note = useCallback(() => setTyped(true), []);
  const forget = useCallback(() => setTyped(false), []);
  const listen = useCallback(
    (around: HTMLElement | null) => {
      around?.addEventListener(CHOSEN, note);
      return () => around?.removeEventListener(CHOSEN, note);
    },
    [note],
  );
  // Never the capture handlers (BH-60): a browser lets React draw between the two halves of an event, and drawing before
  // the cell has taken the character puts the old value back: the first one typed was lost.
  // Nor `onInput`: a select sends `input` before `change`, so the same happens to the first choice. React's `onChange` is
  // every keystroke of a text cell and every choice, in the very event the cell itself listens to.
  const watch = useMemo(() => ({ onChange: note, ref: listen }), [note, listen]);
  return { typed, forget, watch };
}
