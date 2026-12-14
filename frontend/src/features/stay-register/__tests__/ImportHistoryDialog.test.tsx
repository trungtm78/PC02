import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatVNDateTime } from '@/lib/dates';
import { stayRegisterIo } from '@/locales/stayRegisterIo.vi';
import { ImportHistoryDialog } from '../components/ImportHistoryDialog';
import { recordKindOfSheet, type ImportBatchItem } from '../import.api';

/**
 * S-11 "Lịch sử nhập" (AC-65): the table of the imports, a batch of the old system with its own label, an empty history said
 * in words, and a click on a batch handing it to the list to filter by.
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));

const T = stayRegisterIo.history;

const batch = (id: string, over: Partial<ImportBatchItem> = {}): ImportBatchItem => ({
  id,
  kind: 'EXCEL',
  register: 'SUSPENSION',
  fileName: `${id}.xlsx`,
  sheetName: 'Vụ việc TĐC',
  added: 5,
  updated: 2,
  skipped: 1,
  createdAt: '2026-12-10T03:04:00.000Z',
  createdBy: { id: 'u-1', name: 'Nguyen Van A' },
  undone: false,
  ...over,
});

function renderDialog() {
  const onClose = vi.fn();
  const onOpenBatch = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ImportHistoryDialog register="SUSPENSION" onClose={onClose} onOpenBatch={onOpenBatch} />
    </QueryClientProvider>,
  );
  return { onClose, onOpenBatch };
}

const answer = (items: ImportBatchItem[]) => vi.mocked(api.get).mockResolvedValue({ data: { items } });

describe('ImportHistoryDialog (S-11)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says there is no import yet, in words, not with an empty table', async () => {
    answer([]);
    renderDialog();
    expect(await screen.findByTestId('stay-history-empty')).toHaveTextContent('Chưa có lượt nhập nào');
    expect(screen.queryByTestId('stay-history-table')).toBeNull();
    expect(api.get).toHaveBeenCalledWith('/stay-register/import/batches');
  });

  it('lists each batch with who, when, which file and the three numbers', async () => {
    answer([batch('b-1'), batch('b-2', { added: 0, updated: 7, skipped: 3, createdBy: null })]);
    renderDialog();

    const first = await screen.findByTestId('stay-history-row-b-1');
    expect(first).toHaveTextContent(formatVNDateTime('2026-12-10T03:04:00.000Z'));
    expect(first).toHaveTextContent('Nguyen Van A');
    expect(first).toHaveTextContent('b-1.xlsx');
    expect(within(first).getAllByRole('cell').slice(3).map((cell) => cell.textContent)).toEqual(['5', '2', '1']);
    expect(screen.getByTestId('stay-history-row-b-2')).toHaveTextContent(T.unknownPerson);
  });

  it('labels a load of the old system "Dữ liệu cũ" and leaves out a batch of the other register', async () => {
    answer([
      batch('legacy-1', { kind: 'LEGACY', register: null, fileName: null, sheetName: null }),
      batch('other', { register: 'DISCONTINUATION' }),
      batch('own'),
    ]);
    renderDialog();

    const legacy = await screen.findByTestId('stay-history-row-legacy-1');
    expect(within(legacy).getByTestId('stay-history-legacy')).toHaveTextContent('Dữ liệu cũ');
    expect(legacy).toHaveTextContent(T.legacyFile);
    expect(screen.queryByTestId('stay-history-row-other')).toBeNull();
    expect(screen.getByTestId('stay-history-row-own')).toBeInTheDocument();
    expect(within(screen.getByTestId('stay-history-row-own')).queryByTestId('stay-history-legacy')).toBeNull();
  });

  it('hands the batch chosen to the list', async () => {
    const items = [batch('b-1'), batch('b-2')];
    answer(items);
    const { onOpenBatch } = renderDialog();

    fireEvent.click(await screen.findByTestId('stay-history-open-b-2'));

    expect(onOpenBatch).toHaveBeenCalledWith(items[1]);
  });

  it('says it could not load, and loads again on "Thử lại"', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error('down'));
    renderDialog();
    expect(await screen.findByTestId('stay-history-error')).toHaveTextContent(T.loadFailed);

    answer([batch('b-1')]);
    fireEvent.click(screen.getByRole('button', { name: T.retry }));

    await waitFor(() => expect(screen.getByTestId('stay-history-row-b-1')).toBeInTheDocument());
  });
});

describe('recordKindOfSheet', () => {
  it('reads the kind of record from the name of the sheet, and none from any other name', () => {
    expect(recordKindOfSheet('Vụ việc TĐC')).toBe('INCIDENT');
    expect(recordKindOfSheet('Vụ án TĐC')).toBe('CASE');
    expect(recordKindOfSheet('Vụ án ĐC')).toBe('CASE');
    expect(recordKindOfSheet(null)).toBeNull();
    expect(recordKindOfSheet('Sheet1')).toBeNull();
  });
});
