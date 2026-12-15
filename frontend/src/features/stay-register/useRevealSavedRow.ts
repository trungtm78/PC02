import { useEffect, useRef } from 'react';

/**
 * Back on the list after a save (AC-16), the row of the entry is highlighted: it is also brought into view, once, because
 * a row low on a page of 20 is below the fold and the highlight is of no use there. Waits for the row to be drawn.
 */
export function useRevealSavedRow(savedId: string | undefined, rows: readonly { id: string }[]): void {
  const revealed = useRef<string | null>(null);
  useEffect(() => {
    if (!savedId || revealed.current === savedId || !rows.some((row) => row.id === savedId)) return;
    const drawn = Array.from(document.querySelectorAll('[data-testid^="stay-row-"]')).find(
      (element) => element.getAttribute('data-testid') === `stay-row-${savedId}`,
    );
    if (!drawn) return;
    revealed.current = savedId;
    // jsdom has no `scrollIntoView`.
    drawn.scrollIntoView?.({ block: 'nearest' });
  }, [savedId, rows]);
}
