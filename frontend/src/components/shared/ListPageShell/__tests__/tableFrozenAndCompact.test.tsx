import { describe, it, expect, vi } from 'vitest';
import { createPortal } from 'react-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ListPageShell, type ColumnDef, type MatDo, type TableProps } from '..';
import type { UseBulkSelectionResult } from '@/features/_shared/bulk/useBulkSelection';

/**
 * The options a wide register turns on (real-user trial, BH-15/16/17): a second pinned column, a frame of bounded
 * height with a header that stays, and a compact density whose cells are one line whatever draws them.
 *
 * jsdom lays nothing out, so these cases fix the declarations; positions and row heights are measured in Chromium.
 */
interface Row {
  id: string;
  code: string;
}
const columns: ColumnDef<Row>[] = [
  { key: 'actions', header: 'Thao tác', width: '10rem', sticky: true, thuGonTrenDienThoai: true, render: () => <button type="button">x</button> },
  { key: 'code', header: 'Mã', width: '12rem', sticky: true, cellClassName: 'px-3 py-3 align-top', render: (r) => r.code },
  { key: 'basis', header: 'Căn cứ', width: '16rem', cellClassName: 'px-3 py-3 align-top', render: () => <div className="flex flex-col"><span>a</span><span>b</span></div> },
];
const data: Row[] = [{ id: 'a', code: 'TDC-2026-00001' }];

type Options = Partial<TableProps<Row>>;

function element(options: Options) {
  return (
    <MemoryRouter>
      <ListPageShell>
        <ListPageShell.Table<Row> state="ready" columns={columns} data={data} rowKey={(r) => r.id} title="Bảng" totalCount={1} {...options} />
      </ListPageShell>
    </MemoryRouter>
  );
}
const table = (options: Options = {}) => render(element(options));

const th = (name: string) => screen.getByRole('columnheader', { name });
const cellOf = (text: string) => screen.getByText(text).closest('td')!;
const actionCell = () => screen.getByRole('button', { name: 'x' }).closest('td')!;
const frame = () => screen.getByRole('table').parentElement!;
const thead = () => screen.getByRole('table').querySelector('thead')!;

describe('several pinned columns', () => {
  it('each later one starts where the earlier ones end, header and cells alike', () => {
    table();
    for (const cell of [th('Mã'), cellOf('TDC-2026-00001')]) {
      expect(cell.className).toMatch(/\bsticky\b/);
      expect(cell.style.left).toBe('calc(10rem)');
    }
    // The first pinned column keeps the class that anchors it, with no offset of its own.
    for (const cell of [th('Thao tác'), actionCell()]) {
      expect(cell.className).toMatch(/\bleft-0\b/);
      expect(cell.style.left).toBe('');
    }
    expect(th('Mã').style.width).toBe('12rem');
  });

  it('on a phone only the first stays pinned: the others would leave no room to read the rest', () => {
    table();
    for (const cell of [th('Mã'), cellOf('TDC-2026-00001')]) {
      // Back in the flow (not shifted by its offset), and under the pinned one that scrolls over it.
      for (const name of ['max-md:relative', 'max-md:!left-0', 'max-md:z-0']) expect(cell.className.split(' ')).toContain(name);
    }
    for (const cell of [th('Thao tác'), actionCell()]) expect(cell.className).not.toContain('max-md:relative');
  });

  it('with a tick column: the first pinned one follows it on every width, the next one is offset past both', () => {
    const bulkSelection = { pageState: 'none', isSelected: () => false } as unknown as UseBulkSelectionResult;
    table({ bulkSelection, stickyHeader: true });
    for (const cell of [th('Thao tác'), actionCell()]) {
      expect(cell.className).toMatch(/\bleft-10\b/);
      expect(cell.style.left).toBe('');
      expect(cell.className).not.toContain('max-md:relative');
    }
    for (const cell of [th('Mã'), cellOf('TDC-2026-00001')]) {
      // The tick column (2.5rem) and the first pinned one (10rem); jsdom adds them up itself.
      expect(cell.style.left).toBe('calc(12.5rem)');
      expect(cell.className.split(' ')).toContain('max-md:!left-0');
    }
  });

  it('a column that is not pinned gets no offset', () => {
    table();
    expect(th('Căn cứ').style.left).toBe('');
    expect(screen.getByText('a').closest('td')!.style.left).toBe('');
  });
});

describe('stickyHeader', () => {
  it('left out: the frame scrolls sideways only and the header scrolls with the page', () => {
    table();
    expect(frame().className).not.toMatch(/max-h-/);
    expect(thead().className).not.toMatch(/\bsticky\b/);
  });

  it('on: the rows scroll inside a frame of bounded height, under a header that stays', () => {
    table({ stickyHeader: true });
    expect(frame().className).toMatch(/\boverflow-auto\b/);
    expect(frame().className).toMatch(/\bmax-h-\[/);
    expect(thead().className).toMatch(/\bsticky\b/);
    expect(thead().className).toMatch(/\btop-0\b/);
    // Rows pass underneath, so the header has an opaque ground.
    expect(thead().className).toMatch(/\bbg-slate-100\b/);
    expect(thead().className).not.toMatch(/\/5\b/);
  });

  it('another set of rows asked for starts at the top; rows that change under the same request stay put', () => {
    const view = table({ stickyHeader: true, scrollResetKey: 'page 1' });
    frame().scrollTop = 500;
    // A background read finds a new first row: the person is still reading where they were.
    view.rerender(element({ stickyHeader: true, scrollResetKey: 'page 1', data: [{ id: 'b', code: 'TDC-2026-00002' }] }));
    expect(frame().scrollTop).toBe(500);
    view.rerender(element({ stickyHeader: true, scrollResetKey: 'page 2' }));
    expect(frame().scrollTop).toBe(0);
  });

  // A scroll padding on the frame also pushes at what is pinned: Chromium then scrolls on every focus of it.
  it('keeps no scroll padding on the frame', () => {
    table({ stickyHeader: true });
    expect(frame().className).not.toMatch(/\bscroll-p/);
    expect(frame().getAttribute('style') ?? '').not.toContain('scroll-padding');
  });
});

describe('what the keyboard focuses is brought out from under the header and the pinned columns', () => {
  const withButtons: ColumnDef<Row>[] = [
    columns[0],
    columns[1],
    { key: 'note', header: 'Ghi chú', width: '14rem', sortKey: 'note', render: () => <button type="button">note</button> },
    {
      key: 'count',
      header: 'Số',
      width: '6rem',
      render: () => (
        <div role="dialog">
          <button type="button">close</button>
        </div>
      ),
    },
  ];
  const rect = (left: number, top: number, right: number, bottom: number) => () => ({ left, top, right, bottom }) as DOMRect;
  /** A cell of some other table, where a popover of a cell is drawn. Not a "table" to the queries of these cases. */
  const other = document.createElement('table');
  other.setAttribute('role', 'presentation');
  const elsewhere = other.insertRow().insertCell();
  const withInput: ColumnDef<Row> = {
    key: 'input',
    header: 'Nhập',
    width: '10rem',
    render: () => (
      <>
        <input type="text" aria-label="typed" />
        {createPortal(<button type="button">popover</button>, elsewhere)}
      </>
    ),
  };

  /**
   * The header ends at 100; the first pinned column covers 0 to 100 and the second 100 to 300; the frame is scrolled to
   * (500, 300).
   */
  function laidOut(options: Options = { stickyHeader: true }) {
    table({ columns: [...withButtons, withInput], onSort: () => undefined, ...options });
    thead().getBoundingClientRect = rect(0, 40, 900, 100);
    for (const line of screen.getByRole('table').querySelectorAll('tr')) {
      (line.children[0] as HTMLElement).getBoundingClientRect = rect(0, 0, 100, 400);
      (line.children[1] as HTMLElement).getBoundingClientRect = rect(100, 0, 300, 400);
    }
    frame().scrollLeft = 500;
    frame().scrollTop = 300;
  }
  function focusAt(element: HTMLElement, left: number, top: number) {
    element.getBoundingClientRect = rect(left, top, left + 50, top + 20);
    // Cells are not focusable by themselves: made so here, to stand for whatever a cell holds.
    if (element.matches('td, th')) element.tabIndex = -1;
    act(() => element.focus());
    expect(element).toHaveFocus();
    return [frame().scrollLeft, frame().scrollTop];
  }
  const button = (name: string) => screen.getByRole('button', { name });

  it('an element of an unpinned cell that is covered: the frame moves until it is clear', () => {
    laidOut();
    expect(focusAt(button('note'), 200, 80)).toEqual([396, 276]);
  });

  it('an element in the clear: nothing moves', () => {
    laidOut();
    expect(focusAt(button('note'), 320, 120)).toEqual([500, 300]);
  });

  it('what stands where it is pinned does not move the frame: a row action, a code, the header of either', () => {
    laidOut();
    expect(focusAt(button('x'), 10, 120)).toEqual([500, 300]);
    expect(focusAt(cellOf('TDC-2026-00001'), 112, 120)).toEqual([500, 300]);
    expect(focusAt(th('Thao tác'), 0, 40)).toEqual([500, 300]);
    expect(focusAt(th('Mã'), 100, 40)).toEqual([500, 300]);
  });

  it('a pinned cell under the header is brought down, not sideways', () => {
    laidOut();
    expect(focusAt(button('x'), 10, 80)).toEqual([500, 276]);
  });

  // On a phone the second pinned column is in the flow, so it slides under the first one like any other.
  it('a later pinned cell that slid under the first one is brought out', () => {
    laidOut();
    expect(focusAt(cellOf('TDC-2026-00001'), 20, 120)).toEqual([416, 300]);
  });

  it('a header button of an unpinned column is only moved sideways: the header itself stays', () => {
    laidOut();
    expect(focusAt(screen.getByTestId('sort-note'), 200, 50)).toEqual([396, 300]);
  });

  it('a dialog drawn inside a cell is not the frame’s to move', () => {
    laidOut();
    expect(focusAt(button('close'), 0, 0)).toEqual([500, 300]);
  });

  it('a click is not a keyboard: nothing moves under the pointer', () => {
    laidOut();
    const clicked = button('note');
    clicked.matches = (selector: string) => selector !== ':focus-visible' && Element.prototype.matches.call(clicked, selector);
    expect(focusAt(clicked, 200, 80)).toEqual([500, 300]);
  });

  // A popover drawn through a portal reaches the frame's handler by React, not by the page's layout.
  it('what stands outside the frame is not the frame’s to bring out', () => {
    laidOut();
    document.body.append(other);
    try {
      expect(focusAt(button('popover'), 0, 0)).toEqual([500, 300]);
    } finally {
      other.remove();
    }
  });

  // A text box matches :focus-visible on a click too.
  it('a click into a text box moves nothing; the keyboard does again once the pointer is up', async () => {
    laidOut();
    const box = screen.getByRole('textbox', { name: 'typed' });
    fireEvent.pointerDown(box);
    expect(focusAt(box, 200, 80)).toEqual([500, 300]);
    fireEvent.pointerUp(box);
    await act(() => new Promise<void>((done) => setTimeout(done, 0)));
    expect(focusAt(button('note'), 200, 80)).toEqual([396, 276]);
  });

  it.each(['pointerUp', 'pointerCancel'] as const)('a press ended by %s leaves no listener on the window', (end) => {
    laidOut();
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    try {
      for (let press = 0; press < 3; press += 1) {
        fireEvent.pointerDown(button('note'));
        fireEvent[end](button('note'));
      }
      const pointer = ([type]: unknown[]) => type === 'pointerup' || type === 'pointercancel';
      const gone = removed.mock.calls.filter(pointer);
      expect(added.mock.calls.filter(pointer).length).toBeGreaterThan(0);
      for (const [type, listener] of added.mock.calls.filter(pointer)) {
        expect(gone.some(([t, l]) => t === type && l === listener)).toBe(true);
      }
    } finally {
      added.mockRestore();
      removed.mockRestore();
    }
  });

  it('coming back to the window does not scroll to what is focused; leaving it by Tab and back does', () => {
    laidOut();
    const note = button('note');
    focusAt(note, 200, 80);
    // The person scrolls away, then goes to another window: the element loses focus and stays the active one.
    frame().scrollLeft = 500;
    frame().scrollTop = 300;
    fireEvent.blur(note);
    fireEvent.focus(note);
    expect([frame().scrollLeft, frame().scrollTop]).toEqual([500, 300]);
    act(() => button('x').focus());
    frame().scrollLeft = 500;
    frame().scrollTop = 300;
    expect(focusAt(note, 200, 80)).toEqual([396, 276]);
  });

  it('without stickyHeader the frame is left alone, as every other list is', () => {
    laidOut({});
    expect(focusAt(button('note'), 200, 80)).toEqual([500, 300]);
  });
});

describe('compactOneLine', () => {
  const oneLine = (cell: HTMLElement) => /(^| )!whitespace-nowrap( |$)/.test(cell.className);

  const cases: [MatDo, boolean, boolean][] = [
    ['gon', true, true],
    ['gon', false, false],
    ['doc', true, false],
    ['day-du', true, false],
  ];

  it.each(cases)('density %s, option %s: cells held to one line = %s', (matDo, compactOneLine, expected) => {
    table({ matDo, compactOneLine, xuongDong: true });
    for (const cell of [cellOf('TDC-2026-00001'), screen.getByText('a').closest('td')!]) {
      expect(oneLine(cell)).toBe(expected);
      // The column's own classes stay.
      expect(cell.className).toMatch(/\bpx-3\b/);
    }
  });

  it('a column of icon buttons is left as it is', () => {
    table({ matDo: 'gon', compactOneLine: true });
    expect(oneLine(actionCell())).toBe(false);
  });

  it('flows stacked blocks of a cell inline, and leaves a dialog drawn inside the cell alone', () => {
    table({ matDo: 'gon', compactOneLine: true });
    const classes = screen.getByText('a').closest('td')!.className;
    expect(classes).toContain('[&>div]:inline');
    expect(classes).toContain('[&>div>div:not(.fixed)]:inline');
    expect(classes).toContain('text-ellipsis');
    // The space between stacked blocks must not push a dialog's full-screen ground sideways (measured: 8px).
    expect(classes).toContain('[&>div>*+*:not(.fixed)]:ml-2');
  });
});
