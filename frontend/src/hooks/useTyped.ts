import { useCallback, useMemo, useState } from 'react';

/**
 * Whether the person has changed a cell since the form was opened, or last saved. For a form that fills many cells by
 * itself while it loads (defaults, a copied record, the address): comparing values would take those for typing. Spread
 * `watch` on the element around the cells; give `typed` to `useLeaveGuard`; call `forget` once the form is saved.
 */
export function useTyped() {
  const [typed, setTyped] = useState(false);
  const note = useCallback(() => setTyped(true), []);
  const forget = useCallback(() => setTyped(false), []);
  // `change` too: a native select does not send `input` everywhere.
  const watch = useMemo(() => ({ onInputCapture: note, onChangeCapture: note }), [note]);
  return { typed, forget, watch };
}
