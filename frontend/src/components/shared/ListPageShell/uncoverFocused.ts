import type { FocusEvent, PointerEvent } from 'react';

/** Room left beside what is brought out, for its focus ring. */
const GAP = 4;

/** Frames the pointer is down in: what a click focuses stays under the pointer. */
const pressed = new WeakSet<Element>();
/** What had the focus when the window lost it: it gets it back on return, the table where the person left it. */
const leftWithWindow = new WeakSet<Element>();

function notePointer(event: PointerEvent<HTMLElement>): void {
  const frame = event.currentTarget;
  pressed.add(frame);
  // A press ends one way or the other: both listeners go, or the one left would hold on to the table.
  const release = () => {
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', release);
    // Once the click is over: a click on a label focuses its box then.
    setTimeout(() => pressed.delete(frame), 0);
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
}

function noteBlur(event: FocusEvent<HTMLElement>): void {
  // Still the active element: the window went away, not the focus.
  if (document.activeElement === event.target) leftWithWindow.add(event.target);
}

/**
 * Brings what the keyboard focused out from under the sticky header and the pinned columns of a table frame, and moves
 * nothing when it is already clear.
 *
 * Done by hand because the two CSS ways do not work in Chromium (both measured): a scroll padding on the frame also
 * pushes at what is pinned, so every focus of a pinned element scrolled the table; a scroll margin on the elements does
 * not uncover them, one whose margin box shows at all counts as already in view.
 */
function uncoverFocused(event: FocusEvent<HTMLElement>): void {
  const frame = event.currentTarget;
  const target = event.target;
  if (leftWithWindow.delete(target)) return;
  // React hands on what is drawn through a portal too: it is not in this frame.
  if (!frame.contains(target)) return;
  // A click focuses too: moving then would take the element from under the pointer. A text box is "focus-visible"
  // even then, so the pointer is watched as well.
  if (pressed.has(frame) || !target.matches(':focus-visible')) return;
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

/** The handlers of the frame of a sticky-header table. */
export const uncoverFocusHandlers = {
  onFocus: uncoverFocused,
  onBlur: noteBlur,
  onPointerDown: notePointer,
};
