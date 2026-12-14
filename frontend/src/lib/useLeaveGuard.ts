import { useEffect } from 'react';

/** Set when the app itself leaves the page for good (the session ended): nothing is left to save, so nothing is asked. */
let released = false;

/** The app is about to load another page by itself: the browser's "leave this page?" question is not asked. */
export function releaseLeaveGuard(): void {
  released = true;
}

/**
 * Asks before a screen with unsaved changes is left (AC-107, BH-13). The app uses `<BrowserRouter>`, which has no
 * blocker, so the two ways out the screen does not own are caught here:
 * - a click on any link to another page of the app (the left menu, the breadcrumb, a link in the page) asks `message`;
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
    window.addEventListener('beforeunload', onUnload);
    // Capture phase: before the router's own handler of the link, which would navigate.
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty, message]);
}
