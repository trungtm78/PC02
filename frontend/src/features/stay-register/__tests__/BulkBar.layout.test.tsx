import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import type { UseBulkSelectionResult } from '@/features/_shared/bulk/useBulkSelection';
import { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { BulkBar } from '../components/BulkBar';

/**
 * The bar of the rows ticked is fixed to the bottom of the screen. Two things a phone showed (runtime audit): its four
 * buttons were laid out in one unbreakable line (the last two were off the screen), and the bar lay over the pager so a
 * person who had ticked rows could not turn the page. jsdom has no layout: the tests pin the rules that make the
 * browser lay it out right (the buttons may wrap, the bar reserves its own height in the flow).
 */

const selection = (count: number) =>
  ({ count, isSelected: () => true, clear: vi.fn() }) as unknown as UseBulkSelectionResult;

const bar = (count: number) =>
  render(
    <BulkBar
      register={StayRegisterKind.SUSPENSION}
      recordKind={StayRecordKind.INCIDENT}
      selection={selection(count)}
      rows={[]}
      columns={['code']}
      canDelete
      canArchive
      onReview={() => undefined}
      onChanged={() => undefined}
    />,
  );

describe('BulkBar layout', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lets the command buttons wrap, so none is pushed off a narrow screen', () => {
    bar(2);
    const commands = within(screen.getByTestId('stay-bulk-bar')).getByTestId('stay-bulk-delete').parentElement!;
    expect(commands.className).toContain('flex-wrap');
    expect(commands.className).not.toContain('flex-shrink-0');
    expect(commands.className).toContain('min-w-0');
  });

  it('draws no spacer while no row is ticked', () => {
    bar(0);
    expect(screen.queryByTestId('stay-bulk-bar')).toBeNull();
    expect(screen.queryByTestId('stay-bulk-bar-spacer')).toBeNull();
  });

  it('reserves the height of the bar in the page flow, after the content it follows, and follows its growth', () => {
    let notify: () => void = () => undefined;
    let height = 99;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          notify = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => height });
    try {
      bar(2);
      const spacer = screen.getByTestId('stay-bulk-bar-spacer');
      expect(spacer.style.height).toBe('99px');
      expect(spacer.getAttribute('aria-hidden')).toBe('true');
      expect(getComputedStyle(spacer).position).not.toBe('fixed');
      height = 140;
      act(() => notify());
      expect(spacer.style.height).toBe('140px');
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', original);
    }
  });
});
