import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { stayRegisterApi } from '@/features/stay-register/api';
import { api } from '@/lib/api';
import { datLaiCauHinhGiaoDienChoCaKiem } from '@/hooks/useCauHinhGiaoDien';
import { stayRegisterIo as T } from '@/locales/stayRegisterIo.vi';
import { StayRecordKind } from '@/shared/enums/generated';
import DiscontinuationRegisterListPage from '../DiscontinuationRegisterListPage';
import SuspensionRegisterListPage from '../SuspensionRegisterListPage';

/**
 * "Nhập từ Excel" on the list (AC-60, AC-99): the button is for who holds `import` of the register, and after the import
 * the list opens on that batch alone (the filter "Lượt nhập" of the address), in the tab of the sheet.
 */
const layouts = vi.hoisted(() => ({ list: vi.fn(), luu: vi.fn(), datLai: vi.fn() }));
const densities = vi.hoisted(() => ({ list: vi.fn(), luu: vi.fn() }));
vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  userTableLayoutsApi: layouts,
  matDoDongApi: densities,
}));
vi.mock('@/features/stay-register/api', async (orig) => {
  const real = await orig<typeof import('@/features/stay-register/api')>();
  return { ...real, stayRegisterApi: { list: vi.fn(), listStats: vi.fn(), get: vi.fn() } };
});
const held = vi.hoisted(() => ({ value: null as string[] | null }));
vi.mock('@/hooks/usePermission', () => ({ usePermission: () => ({ permissions: held.value }) }));

// The type-to-search boxes scroll their highlighted row into view; jsdom has no such method.
Element.prototype.scrollIntoView = vi.fn();
configure({ asyncUtilTimeout: 5000 });

const list = vi.mocked(stayRegisterApi.list);
const post = vi.mocked(api.post);

function open(address = '/so-tam-dinh-chi?stdc_nguon=MANUAL&stdc_the=active') {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[address]}>
        <Routes>
          <Route path="/so-tam-dinh-chi" element={<SuspensionRegisterListPage />} />
          <Route path="/so-dinh-chi" element={<DiscontinuationRegisterListPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  held.value = null;
  list.mockReset().mockImplementation(() => Promise.resolve({ items: [], total: 0, page: 1, pageSize: 20 }));
  vi.mocked(stayRegisterApi.listStats)
    .mockReset()
    .mockResolvedValue({ cards: [], recordKinds: { INCIDENT: 0, CASE: 0 } });
  vi.mocked(api.get)
    .mockReset()
    .mockImplementation((url: string) =>
      Promise.resolve(
        url === '/stay-register/choices' ? { data: { units: [], officers: [] } } : url === '/settings/giao-dien' ? { data: { data: {} } } : { data: [] },
      ),
    );
  post.mockReset();
  datLaiCauHinhGiaoDienChoCaKiem();
  layouts.list.mockReset().mockResolvedValue({ data: {} });
  layouts.luu.mockReset().mockResolvedValue({ data: {} });
  layouts.datLai.mockReset().mockResolvedValue({ data: { deleted: 1 } });
  densities.list.mockReset().mockResolvedValue({ data: {} });
  densities.luu.mockReset().mockResolvedValue({ data: {} });
  localStorage.clear();
  sessionStorage.clear();
});

describe('import from Excel on the list', () => {
  it('is offered to who holds the import right and not to who does not (QR-27)', async () => {
    held.value = ['read:SuspensionEntry', 'write:SuspensionEntry'];
    open();
    await screen.findByTestId('stay-create');
    expect(screen.queryByTestId('stay-import')).toBeNull();
  });

  it('is offered by the empty register too, next to "Tạo mới" (AC-09)', async () => {
    held.value = ['read:SuspensionEntry', 'write:SuspensionEntry', 'import:SuspensionEntry'];
    open('/so-tam-dinh-chi');
    const state = await screen.findByTestId('list-page-shell-table-empty');
    expect(within(state).getAllByRole('button')).toHaveLength(2);
    fireEvent.click(within(state).getByRole('button', { name: T.import.open }));
    expect(await screen.findByRole('dialog')).toHaveTextContent(T.import.title);
  });

  it('is not offered by the empty register to who cannot import', async () => {
    held.value = ['read:SuspensionEntry', 'write:SuspensionEntry'];
    open('/so-tam-dinh-chi');
    const state = await screen.findByTestId('list-page-shell-table-empty');
    expect(within(state).queryByRole('button', { name: T.import.open })).toBeNull();
  });

  it('opens on the batch just imported, in the tab of its sheet, and drops the other filters', async () => {
    held.value = ['read:SuspensionEntry', 'import:SuspensionEntry'];
    open();
    fireEvent.click(await screen.findByTestId('stay-import'));
    post.mockResolvedValueOnce({
      data: {
        previewId: 'pv-1',
        expiresAt: '2026-12-14T10:30:00.000Z',
        fileName: 'so.xlsx',
        sheet: 'Vụ án TĐC',
        register: 'SUSPENSION',
        recordKind: 'CASE',
        sheets: [],
        columns: [],
        rows: [
          {
            rowNumber: 2,
            entry: { decisionNumber: '1/QD', decisionDate: '2026-03-10', content: 'x' },
            accused: null,
            errors: [],
            warnings: [],
            duplicate: null,
            mergedInto: null,
            mergedRows: [],
          },
        ],
        totals: { rows: 1, blockedRows: 0, errors: 0, warnings: 0, duplicates: 0 },
        canConfirm: true,
      },
    });
    fireEvent.change(screen.getByTestId('stay-import-file'), {
      target: { files: [new File([new Uint8Array(10)], 'so.xlsx')] },
    });
    fireEvent.click(screen.getByTestId('stay-import-preview'));
    await screen.findByTestId('stay-import-step-preview');
    post.mockResolvedValueOnce({
      data: { batchId: 'b-7', register: 'SUSPENSION', recordKind: 'CASE', added: 1, updated: 0, skipped: 0 },
    });
    fireEvent.click(screen.getByTestId('stay-import-confirm'));
    await screen.findByTestId('stay-import-done');
    expect(screen.getByTestId('stay-import-done')).toHaveTextContent(T.import.done(1, 0, 0));

    fireEvent.click(screen.getByTestId('stay-import-show-batch'));

    await waitFor(() => {
      // The query of the tab shown: the tab of the sheet, the batch, and none of the filters the address had before.
      const shown = list.mock.calls.map(([q]) => q).filter((q) => q.recordKind === StayRecordKind.CASE && q.importBatchId?.[0] === 'b-7');
      expect(shown.length).toBeGreaterThan(0);
      expect(shown.every((q) => q.source === undefined)).toBe(true);
    });
    expect(screen.queryByTestId('stay-import-dialog')).toBeNull();
  });

  it('opens the discontinuation register on the batch when its sheet was imported from here', async () => {
    held.value = ['read:SuspensionEntry', 'import:SuspensionEntry', 'read:DiscontinuationEntry', 'import:DiscontinuationEntry'];
    open();
    fireEvent.click(await screen.findByTestId('stay-import'));
    post.mockResolvedValueOnce({
      data: {
        previewId: 'pv-3',
        expiresAt: '2026-12-14T10:30:00.000Z',
        fileName: 'so.xlsx',
        sheet: 'Vụ án ĐC',
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
        sheets: [],
        columns: [],
        rows: [],
        totals: { rows: 0, blockedRows: 0, errors: 0, warnings: 0, duplicates: 0 },
        canConfirm: true,
      },
    });
    fireEvent.change(screen.getByTestId('stay-import-file'), { target: { files: [new File([new Uint8Array(10)], 'so.xlsx')] } });
    fireEvent.click(screen.getByTestId('stay-import-preview'));
    await screen.findByTestId('stay-import-step-preview');
    post.mockResolvedValueOnce({
      data: { batchId: 'b-8', register: 'DISCONTINUATION', recordKind: 'CASE', added: 1, updated: 0, skipped: 0 },
    });
    fireEvent.click(screen.getByTestId('stay-import-confirm'));
    fireEvent.click(await screen.findByTestId('stay-import-show-batch'));

    await waitFor(() =>
      expect(list).toHaveBeenCalledWith(
        expect.objectContaining({ register: 'DISCONTINUATION', recordKind: StayRecordKind.CASE, importBatchId: ['b-8'] }),
      ),
    );
    expect(screen.queryByTestId('stay-import-dialog')).toBeNull();
  });

  async function previewFile(name: string) {
    fireEvent.click(await screen.findByTestId('stay-import'));
    post.mockResolvedValueOnce({
      data: {
        previewId: 'pv-2',
        expiresAt: '2026-12-14T10:30:00.000Z',
        fileName: name,
        sheet: 'Vụ việc TĐC',
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        sheets: [],
        columns: [],
        rows: [],
        totals: { rows: 0, blockedRows: 0, errors: 0, warnings: 0, duplicates: 0 },
        canConfirm: true,
      },
    });
    fireEvent.change(screen.getByTestId('stay-import-file'), { target: { files: [new File([new Uint8Array(10)], name)] } });
    fireEvent.click(screen.getByTestId('stay-import-preview'));
    await screen.findByTestId('stay-import-step-preview');
  }

  it('says after a reload that the preview was lost and the file must be chosen again (AC-107)', async () => {
    held.value = ['read:SuspensionEntry', 'import:SuspensionEntry'];
    open();
    await previewFile('so.xlsx');

    // A reload runs no cleanup of the page that was on screen: a second page is loaded while the first is still there.
    const reloaded = within(open().container);

    const notice = await reloaded.findByTestId('stay-import-lost');
    expect(notice).toHaveTextContent(T.import.lostPreview('so.xlsx'));
    fireEvent.click(within(notice).getByRole('button', { name: T.import.chooseAgain }));
    expect(await screen.findAllByTestId('stay-import-step-file')).toHaveLength(1);
    expect(reloaded.queryByTestId('stay-import-lost')).toBeNull();
  });

  it('says nothing of a lost preview after the box was closed', async () => {
    held.value = ['read:SuspensionEntry', 'import:SuspensionEntry'];
    open();
    await previewFile('so.xlsx');
    // Closing a preview asks first: the person says yes.
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByTestId('stay-import-cancel'));

    const next = within(open().container);

    await next.findByTestId('stay-import');
    expect(next.queryByTestId('stay-import-lost')).toBeNull();
  });

  it('shows the history of imports only to who holds the import right (QR-27)', async () => {
    held.value = ['read:SuspensionEntry', 'write:SuspensionEntry'];
    open();
    await screen.findByTestId('stay-create');
    expect(screen.queryByTestId('stay-import-history-open')).toBeNull();
  });

  it('opens the list on the batch chosen in the history, in the tab of its sheet', async () => {
    held.value = ['read:SuspensionEntry', 'import:SuspensionEntry'];
    vi.mocked(api.get).mockImplementation((url: string) =>
      Promise.resolve(
        url === '/stay-register/import/batches'
          ? {
              data: {
                items: [
                  {
                    id: 'b-9',
                    kind: 'EXCEL',
                    register: 'SUSPENSION',
                    fileName: 'vu-an.xlsx',
                    sheetName: 'Vụ án TĐC',
                    added: 2,
                    updated: 0,
                    skipped: 0,
                    createdAt: '2026-12-10T03:04:00.000Z',
                    createdBy: { id: 'u', name: 'A' },
                    undone: false,
                  },
                ],
              },
            }
          : url === '/stay-register/choices'
            ? { data: { units: [], officers: [] } }
            : url === '/settings/giao-dien'
              ? { data: { data: {} } }
              : { data: [] },
      ),
    );
    open();
    fireEvent.click(await screen.findByTestId('stay-import-history-open'));
    fireEvent.click(await screen.findByTestId('stay-history-open-b-9'));

    await waitFor(() => {
      const shown = list.mock.calls.map(([q]) => q).filter((q) => q.recordKind === StayRecordKind.CASE && q.importBatchId?.[0] === 'b-9');
      expect(shown.length).toBeGreaterThan(0);
      expect(shown.every((q) => q.source === undefined)).toBe(true);
    });
    expect(screen.queryByTestId('stay-import-history')).toBeNull();
  });
});
