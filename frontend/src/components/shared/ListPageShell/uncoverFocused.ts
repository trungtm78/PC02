import type { FocusEvent } from 'react';

/** Room left beside what is brought out, for its focus ring. */
const GAP = 4;

/**
 * Brings what the keyboard focused out from under the sticky header and the pinned columns of a table frame, and moves
 * nothing when it is already clear.
 *
 * Done by hand because the two CSS ways do not work in Chromium (both measured): a scroll padding on the frame also
 * pushes at what is pinned, so every focus of a pinned element scrolled the table; a scroll margin on the elements does
 * not uncover them, one whose margin box shows at all counts as already in view.
 */
export function uncoverFocused(event: FocusEvent<HTMLElement>): void {
  const frame = event.currentTarget;
  const target = event.target;
  // A click focuses too: moving then would take the element from under the pointer.
  if (!target.matches(':focus-visible')) return;
  const cell = target.closest<HTMLTableCellElement>('td, th');
  // A dialog drawn inside a cell lies over the page, not in the frame.
  if (!cell || target.closest('[role="dialog"]')) return;
  const box = target.getBoundingClientRect();

  // What can cover a cell from the side are the pinned cells before it in its row.
  const pinned = Array.from(cell.parentElement!.children)
    .slice(0, cell.cellIndex)
    .filter((before) => before.classList.contains('sticky'));
  const pinnedRight = Math.max(...pinned.map((before) => before.getBoundingClientRect().right));
  if (box.left < pinnedRight) frame.scrollLeft -= pinnedRight + GAP - box.left;

  // The header is never under itself.
  const header = cell.tagName === 'TD' ? frame.querySelector('thead') : null;
  const headerBottom = header?.getBoundingClientRect().bottom ?? Number.NEGATIVE_INFINITY;
  if (box.top < headerBottom) frame.scrollTop -= headerBottom + GAP - box.top;
}
