/**
 * SDC-11-02 (AC-R01): the preview of "Báo cáo TĐC" shows the figures the server computed. The server answers each row
 * as `{ total, byTeam: [{ teamId, teamName, value }] }` (backend `reports/tdac/types.ts`); the screen used to read
 * other names and showed nothing or zero in every cell.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

const row = (rowKey: string, label: string, total: number, ofTeam: number) => ({
  rowKey,
  label,
  total,
  byTeam: [{ teamId: 't-1', teamName: 'Tổ công tác Số 1', value: ofTeam }],
});

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn((url: string) =>
      Promise.resolve(
        url === '/teams/options'
          ? { data: { data: [{ id: 't-1', name: 'Tổ công tác Số 1' }] } }
          : { data: { rows: [row('2', 'Số ra QĐ TĐC trong kỳ', 7, 5), row('2.1', 'Lý do thứ nhất', 4, 3), row('2.1.1', 'Chi tiết của lý do', 1, 1)] } },
      ),
    ),
    post: vi.fn(),
  },
}));

import TdacReportPage from '../TdacReportPage';

const cells = (label: string) =>
  within(screen.getByText(label).closest('tr') as HTMLTableRowElement)
    .getAllByRole('cell')
    .map((cell) => cell.textContent?.trim());

describe('TdacReportPage figures', () => {
  it('shows the total and the figure of each team of every row', async () => {
    render(
      <MemoryRouter>
        <TdacReportPage />
      </MemoryRouter>,
    );
    await screen.findByText('Tổ công tác Số 1');
    fireEvent.click(screen.getAllByText('Xem trước')[0]);
    await screen.findByText('Lý do thứ nhất');

    expect(cells('Số ra QĐ TĐC trong kỳ').slice(2)).toEqual(['7', '5']);
    expect(cells('Lý do thứ nhất').slice(2)).toEqual(['4', '3']);
    // The number of an item is the one of the report's form (the server's row key), not its place in the list.
    expect(cells('Số ra QĐ TĐC trong kỳ')[0]).toBe('2');
    expect(cells('Chi tiết của lý do')[0]).toBe('2.1.1');
  });
});
