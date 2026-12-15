import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { useLeaveGuard } from '../useLeaveGuard';

const MESSAGE = 'Leave this page?';

function Screen({ dirty }: { dirty: boolean }) {
  useLeaveGuard(dirty, MESSAGE);
  return (
    <div>
      <a href="/dashboard" data-testid="menu">
        menu
      </a>
      <a href="/" data-testid="here">
        here
      </a>
      <a href="https://other.example/x" data-testid="outside">
        outside
      </a>
      <a href="/dashboard" target="_blank" data-testid="blank">
        blank
      </a>
      <a href="/dashboard" data-leaves-freely data-testid="free">
        free
      </a>
      <button type="button" data-testid="plain">
        plain
      </button>
    </div>
  );
}

describe('useLeaveGuard (AC-107, BH-13: the left menu and a reload ask when something is unsaved)', () => {
  let confirm: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    confirm = vi.spyOn(window, 'confirm');
    window.history.pushState({}, '', '/');
  });
  afterEach(() => {
    cleanup();
    confirm.mockRestore();
  });

  /** `fireEvent.click` answers false when the default action (following the link) was prevented. */
  const click = (el: Element, init: MouseEventInit = {}) => fireEvent.click(el, init);

  it('with unsaved changes, a click on a link to another page asks with the message of the form', () => {
    confirm.mockReturnValue(false);
    const { getByTestId } = render(<Screen dirty />);
    expect(click(getByTestId('menu'))).toBe(false);
    expect(confirm).toHaveBeenCalledWith(MESSAGE);
  });

  it('answered yes, the link is followed', () => {
    confirm.mockReturnValue(true);
    const { getByTestId } = render(<Screen dirty />);
    expect(click(getByTestId('menu'))).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('answered no, the click goes no further: the router never sees it', () => {
    confirm.mockReturnValue(false);
    const reached = vi.fn();
    const { getByTestId } = render(
      <div onClick={reached}>
        <Screen dirty />
      </div>,
    );
    click(getByTestId('menu'));
    expect(reached).not.toHaveBeenCalled();
  });

  it('with nothing unsaved, nothing is asked and the link goes straight through', () => {
    const { getByTestId } = render(<Screen dirty={false} />);
    expect(click(getByTestId('menu'))).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('stops asking once the changes are saved', () => {
    confirm.mockReturnValue(false);
    const { getByTestId, rerender } = render(<Screen dirty />);
    rerender(<Screen dirty={false} />);
    expect(click(getByTestId('menu'))).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it.each([
    ['a link to the page it is on', 'here'],
    ['a link to another site (the browser asks by itself)', 'outside'],
    ['a link that opens another tab', 'blank'],
    ['something that is not a link', 'plain'],
    ['a link the screen marks as the answer to a refusal of what was typed', 'free'],
  ])('does not ask for %s', (_name, id) => {
    const { getByTestId } = render(<Screen dirty />);
    click(getByTestId(id));
    expect(confirm).not.toHaveBeenCalled();
  });

  it.each([{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }])(
    'does not ask for a click that opens another tab or window (%o)',
    (init) => {
      const { getByTestId } = render(<Screen dirty />);
      click(getByTestId('menu'), init);
      expect(confirm).not.toHaveBeenCalled();
    },
  );

  /** What the browser does on "back" inside the app: the address is already the other one when the event arrives. */
  const back = (path: string, idx: number) => {
    window.history.replaceState({ idx }, '', path);
    window.dispatchEvent(new PopStateEvent('popstate', { state: { idx } }));
  };
  /**
   * A router: it listens to the history from the start of the app, before any screen. A browser calls the listeners of
   * the window in the order they were added, whatever their phase (jsdom puts the capturing ones first), so the router
   * here captures too: only a guard that was listening before it can keep a step from it.
   */
  const router = vi.fn();
  beforeAll(() => window.addEventListener('popstate', router, true));
  afterAll(() => window.removeEventListener('popstate', router, true));

  it('the back button asks; answered no, the router never hears of it and the page is returned to', () => {
    window.history.replaceState({ idx: 3 }, '', '/so/e-1/edit');
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    confirm.mockReturnValue(false);
    router.mockClear();
    render(<Screen dirty />);
    back('/so', 2);
    expect(confirm).toHaveBeenCalledWith(MESSAGE);
    expect(go).toHaveBeenCalledWith(1);
    expect(router).not.toHaveBeenCalled();
    // The return is a "popstate" too: nothing is asked of it, and the router does not hear it either.
    back('/so/e-1/edit', 3);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(router).not.toHaveBeenCalled();
    go.mockRestore();
  });

  it('the back button answered yes goes through to the router', () => {
    window.history.replaceState({ idx: 3 }, '', '/so/e-1/edit');
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    confirm.mockReturnValue(true);
    router.mockClear();
    render(<Screen dirty />);
    back('/so', 2);
    expect(router).toHaveBeenCalledTimes(1);
    expect(go).not.toHaveBeenCalled();
    go.mockRestore();
  });

  it('a dialog over a form, both unsaved: one "back" answered no is asked once and sends the browser back once', () => {
    window.history.replaceState({ idx: 3 }, '', '/so/e-1/edit');
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    confirm.mockReturnValue(false);
    render(
      <>
        <Screen dirty />
        <Screen dirty />
      </>,
    );
    back('/so', 2);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledTimes(1);
    back('/so/e-1/edit', 3);
    expect(confirm).toHaveBeenCalledTimes(1);
    go.mockRestore();
  });

  it('a step of history that stays on the page, or with nothing unsaved, is not asked about', () => {
    window.history.replaceState({ idx: 3 }, '', '/so/e-1/edit');
    const { rerender } = render(<Screen dirty />);
    back('/so/e-1/edit#history', 2);
    rerender(<Screen dirty={false} />);
    back('/so', 1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('a reload or closing the tab shows the question of the browser while something is unsaved', () => {
    render(<Screen dirty />);
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('a reload goes straight through with nothing unsaved', () => {
    render(<Screen dirty={false} />);
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('leaves no listener behind once the screen is gone', () => {
    confirm.mockReturnValue(false);
    const { unmount } = render(<Screen dirty />);
    unmount();
    const link = document.createElement('a');
    link.href = '/dashboard';
    document.body.appendChild(link);
    expect(fireEvent.click(link)).toBe(true);
    link.remove();
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
  });
});
