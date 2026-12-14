import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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
