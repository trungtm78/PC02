import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { api } from '@/lib/api';
import OverdueRecordsPage from '../OverdueRecordsPage';

const rights = vi.hoisted(() => ({ settings: true }));
vi.mock('@/hooks/usePermission', () => ({ usePermission: () => ({ canView: () => rights.settings }) }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));

const record = (id: string, recordType: string, daysOverdue: number, priority: string, unit = 'Tổ 1') => ({
  id, recordType, daysOverdue, priority, unit,
  recordNumber: `N-${id}`, title: `Title ${id}`, assignedTo: '', status: 'X',
  dueDate: '2026-12-01T00:00:00.000Z', receivedDate: '2026-11-01T00:00:00.000Z',
});
const RECORDS = [
  record('a', 'case', 9, 'critical'),
  record('b', 'incident', 4, 'high'),
  record('c', 'petition', 3, 'high', 'Tổ 2'),
  record('d', 'petition', 1, 'medium'),
];

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}
function open() {
  render(
    <MemoryRouter initialEntries={['/settings/overdue-records']}>
      <Routes>
        <Route path="/settings/overdue-records" element={<OverdueRecordsPage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}
const rowOf = async (id: string) => (await screen.findByText(`Title ${id}`)).closest('tr')!;

describe('OverdueRecordsPage: where its links and cards lead', () => {
  beforeEach(() => {
    rights.settings = true;
    vi.mocked(api.get).mockResolvedValue({ data: { success: true, data: RECORDS, total: 4 } });
  });

  it.each([['a', '/cases/a'], ['b', '/incidents/b'], ['c', '/petitions/c']])(
    'BH-15: "Xem" and the row of %s open the screen of its kind',
    async (id, path) => {
      open();
      fireEvent.click(within(await rowOf(id)).getByRole('button', { name: 'Xem' }));
      expect(screen.getByTestId('where')).toHaveTextContent(path);
    },
  );

  it('BH-16: the settings button opens the screen that holds the warning days, and is there only for whoever may read it', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Cấu hình cảnh báo' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/admin/settings');
  });

  it('BH-16: no button for somebody who may not read the settings', async () => {
    rights.settings = false;
    open();
    await rowOf('a');
    expect(screen.queryByRole('button', { name: 'Cấu hình cảnh báo' })).not.toBeInTheDocument();
  });

  it('BH-41: a card leads to exactly as many rows as its number, and the other numbers stay', async () => {
    open();
    await rowOf('a');
    for (const [card, rows] of [[/^Cao/, 2], [/^Nghiêm trọng/, 1], [/^Trung bình/, 1], [/^Tổng hồ sơ/, 4]] as const) {
      const button = screen.getByRole('button', { name: card });
      expect(button).toHaveTextContent(new RegExp(`${rows}$`));
      fireEvent.click(button);
      expect(screen.getAllByRole('button', { name: 'Xem' })).toHaveLength(rows);
    }
  });

  it('the unit filter offers the units of the records', async () => {
    open();
    await rowOf('a');
    fireEvent.click(screen.getByRole('button', { name: /Lọc nâng cao/ }));
    fireEvent.change(screen.getByRole('option', { name: 'Tổ 2' }).closest('select')!, { target: { value: 'Tổ 2' } });
    expect(screen.getAllByRole('button', { name: 'Xem' })).toHaveLength(1);
  });

  it('draws one page of a long list, counts all of it, and goes back to the first page when a card is chosen', async () => {
    const many = Array.from({ length: 120 }, (_, i) => record(`m${i}`, 'case', 9, i < 60 ? 'critical' : 'high'));
    vi.mocked(api.get).mockResolvedValue({ data: { success: true, data: many, total: 120 } });
    open();
    await rowOf('m0');
    expect(screen.getAllByRole('button', { name: 'Xem' })).toHaveLength(50);
    expect(screen.getByRole('button', { name: /^Tổng hồ sơ/ })).toHaveTextContent(/120$/);
    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
    expect(screen.getAllByRole('button', { name: 'Xem' })).toHaveLength(20);
    expect(screen.getByText('Title m119')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Nghiêm trọng/ }));
    expect(screen.getByText('Title m0')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Xem' })).toHaveLength(50);
  });
});
