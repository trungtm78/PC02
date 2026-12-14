import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ListPageShell, type ColumnDef, type MatDo, type TableProps } from '..';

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

  it('new rows (another page or order) start at the top of the frame; the same rows read again stay put', () => {
    const view = table({ stickyHeader: true });
    frame().scrollTop = 500;
    view.rerender(element({ stickyHeader: true, data: [{ ...data[0] }] }));
    expect(frame().scrollTop).toBe(500);
    view.rerender(element({ stickyHeader: true, data: [{ id: 'b', code: 'TDC-2026-00002' }] }));
    expect(frame().scrollTop).toBe(0);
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
