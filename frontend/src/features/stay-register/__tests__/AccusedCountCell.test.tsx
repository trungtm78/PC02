import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { stayRegisterApi } from '../api';
import { AccusedCountCell } from '../components/AccusedCountCell';
import type { StayEntryDetail } from '../types';

vi.mock('../api', async (orig) => {
  const real = await orig<typeof import('../api')>();
  return { ...real, stayRegisterApi: { get: vi.fn() } };
});
const get = vi.mocked(stayRegisterApi.get);

const rowClick = vi.fn();
const draw = (accused: number) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      {/* The cell sits inside a row that opens the record on click. */}
      <div onClick={rowClick} onDoubleClick={rowClick}>
        <AccusedCountCell entry={{ id: 'e1', code: 'TDC-2026-00001', _count: { accused } }} />
      </div>
    </QueryClientProvider>,
  );

const detail = {
  id: 'e1',
  accused: [
    { id: 'a1', fullName: 'Trần Văn Bình', birthYear: 1990 },
    { id: 'a2', fullName: 'Lê Thị Cúc', birthYear: null },
  ],
} as unknown as StayEntryDetail;

beforeEach(() => {
  vi.clearAllMocks();
  get.mockResolvedValue(detail);
});

describe('AccusedCountCell (AC-02): the number of accused opens their list', () => {
  it('no accused: the number, nothing to open', () => {
    draw(0);
    expect(screen.getByTestId('stay-accused-count')).toHaveTextContent('0');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('lists the accused with their year of birth, and closes again, without opening the record', async () => {
    draw(2);
    expect(get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Xem 2 bị can của bản ghi TDC-2026-00001' }));
    const dialog = await screen.findByRole('dialog', { name: 'Bị can của bản ghi TDC-2026-00001' });
    expect(await screen.findByText('Trần Văn Bình')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Năm sinh 1990');
    expect(dialog).toHaveTextContent('Lê Thị Cúc');
    expect(dialog).toHaveTextContent('Chưa rõ năm sinh');
    expect(get).toHaveBeenCalledWith('e1');
    fireEvent.click(screen.getByText('Trần Văn Bình'));
    fireEvent.doubleClick(screen.getByText('Trần Văn Bình'));
    fireEvent.click(screen.getByTestId('modal-close-btn'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(rowClick).not.toHaveBeenCalled();
  });

  it('Escape closes the list', async () => {
    draw(2);
    fireEvent.click(screen.getByRole('button', { name: /Xem 2 bị can/ }));
    await screen.findByRole('dialog');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a refused or failed read is said, not shown as an empty list', async () => {
    get.mockRejectedValue(new Error('down'));
    draw(2);
    fireEvent.click(screen.getByRole('button', { name: /Xem 2 bị can/ }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
