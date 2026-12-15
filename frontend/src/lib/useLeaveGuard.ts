import { useEffect } from 'react';

/** Set when the app itself leaves the page for good (the session ended): nothing is left to save, so nothing is asked. */
let released = false;

/** The app is about to load another page by itself: the browser's "leave this page?" question is not asked. */
export function releaseLeaveGuard(): void {
  released = true;
}

/** The screens that are asking about steps of history at this moment; one answers `true` when it kept the step. */
const stepGuards = new Set<(event: PopStateEvent) => boolean>();

// The one listener of "back" and "forward", added when this module is loaded, so before the router mounts and adds its
// own. A browser calls the listeners of the window in the order they were added, whatever their phase: one added by a
// screen would run after the router's, which by then has drawn the other page and taken the screen's listener away.
if (typeof window !== 'undefined') {
  window.addEventListener(
    'popstate',
    (event) => {
      // The newest first (a dialog over a screen asks before the screen). Once one has kept the step, no other asks
      // about it: a second question, or a second step back, would be about a page the person never left.
      for (const guard of [...stepGuards].reverse()) if (guard(event)) break;
    },
    true,
  );
}

/** The place of the current entry in the router's history; `undefined` outside it. */
const historyIndex = (state: unknown): number | undefined => (state as { idx?: number } | null)?.idx;

/**
 * Asks before a screen with unsaved changes is left (AC-107, BH-13). The app uses `<BrowserRouter>`, which has no
 * blocker, so the ways out the screen does not own are caught here:
 * - a click on any link to another page of the app (the left menu, the breadcrumb, a link in the page) asks `message`;
 * - the back and forward buttons, within the app, ask `message`; answered no, the browser is sent back to the screen;
 * - closing the tab or reloading shows the browser's own question, which cannot carry words of ours.
 * With nothing unsaved, nothing is installed and every way out goes straight through.
 */
export function useLeaveGuard(dirty: boolean, message: string): void {
  useEffect(() => {
    if (!dirty) return undefined;
    const onUnload = (event: BeforeUnloadEvent) => {
      if (released) return;
      event.preventDefault();
      event.returnValue = '';
    };
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      // Marked by the screen: what was typed cannot be saved any more, and this link is the way it offers.
      if (link.hasAttribute('data-leaves-freely')) return;
      let to: URL;
      try {
        to = new URL(link.href, window.location.href);
      } catch {
        return;
      }
      // Another site: the browser asks on its own (`beforeunload`). The same page: nothing is left.
      if (to.origin !== window.location.origin) return;
      if (to.pathname === window.location.pathname && to.search === window.location.search) return;
      if (!window.confirm(message)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const path = window.location.pathname;
    const index = historyIndex(window.history.state);
    let returning = false;
    const onPopState = (event: PopStateEvent) => {
      // The return asked for below: the router never heard of the step, so it must not hear of the way back.
      if (returning) {
        returning = false;
        event.stopImmediatePropagation();
        return true;
      }
      if (window.location.pathname === path || window.confirm(message)) return false;
      event.stopImmediatePropagation();
      returning = true;
      const to = historyIndex(event.state);
      window.history.go(index !== undefined && to !== undefined ? index - to : 1);
      return true;
    };
    window.addEventListener('beforeunload', onUnload);
    stepGuards.add(onPopState);
    // Capture phase: before the router's own handler of the link, which would navigate.
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      stepGuards.delete(onPopState);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty, message]);
}
