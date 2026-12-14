import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { stayRegisterApi } from '@/features/stay-register/api';
import { api } from '@/lib/api';
import type { StayListItem, StayListQuery } from '@/features/stay-register/types';
import { datLaiCauHinhGiaoDienChoCaKiem } from '@/hooks/useCauHinhGiaoDien';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterIo as T } from '@/locales/stayRegisterIo.vi';
import { stayRegisterLifecycle as TL } from '@/locales/stayRegisterLifecycle.vi';
import { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import SuspensionRegisterListPage from '../SuspensionRegisterListPage';

const layouts = vi.hoisted(() => ({ list: vi.fn(), luu: vi.fn(), datLai: vi.fn() }));
const densities = vi.hoisted(() => ({ list: vi.fn(), luu: vi.fn() }));
vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  userTableLayoutsApi: layouts,
  matDoDongApi: densities,
}));
vi.mock('@/features/stay-register/api', async (orig) => {
  const real = await orig<typeof import('@/features/stay-register/api')>();
  return { ...real, stayRegisterApi: { list: vi.fn(), listStats: vi.fn(), get: vi.fn(), deletionImpact: vi.fn(), remove: vi.fn(), restore: vi.fn() } };
});
const download = vi.hoisted(() => vi.fn());
vi.mock('@/features/document-templates/export.api', async (orig) => ({
  ...(await orig<typeof import('@/features/document-templates/export.api')>()),
  triggerDownload: download,
  parseBlobError: async (e: unknown) => e,
}));
const held = vi.hoisted(() => ({ value: null as string[] | null }));
vi.mock('@/hooks/usePermission', () => ({ usePermission: () => ({ permissions: held.value }) }));

configure({ asyncUtilTimeout: 5000 });

const list = vi.mocked(stayRegisterApi.list);
const get = vi.mocked(api.get);
const post = vi.mocked(api.post);

const entry = (id: string, code: string, over: Partial<StayListItem> = {}) =>
  ({
    id,
    code,
    register: StayRegisterKind.SUSPENSION,
    recordKind: StayRecordKind.INCIDENT,
    status: 'ACTIVE',
    updatedAt: `2026-05-0${id.length}T08:00:00.000Z`,
    can: { edit: true, delete: true, restore: false },
    alert: null,
    reviews: [],
    maskedCells: [],
    _count: { accused: 0 },
    ...over,
  }) as unknown as StayListItem;

let rows: StayListItem[];
const answer = (q: StayListQuery) =>
  Promise.resolve({ items: q.recordKind === StayRecordKind.INCIDENT ? rows : [], total: rows.length, page: 1, pageSize: 20 });

function open() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/so-tam-dinh-chi']}>
        <Routes>
          <Route path="/so-tam-dinh-chi" element={<SuspensionRegisterListPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const tick = async (id: string) => fireEvent.click(within(await screen.findByTestId(`stay-row-${id}`)).getByRole('checkbox'));
const bar = () => screen.queryByTestId('stay-bulk-bar');

beforeEach(() => {
  held.value = null;
  rows = [entry('a', 'TDC-1'), entry('bb', 'TDC-2'), entry('ccc', 'TDC-3')];
  list.mockReset().mockImplementation(answer);
  // The cards above the list are not what this file is about: they answer with no number to show.
  vi.mocked(stayRegisterApi.listStats)
    .mockReset()
    .mockResolvedValue({ cards: [], recordKinds: { INCIDENT: 0, CASE: 0 } });
  get.mockReset().mockImplementation((url: string) =>
    Promise.resolve(
      url === '/stay-register/choices' ? { data: { units: [], officers: [] } } : url === '/settings/giao-dien' ? { data: { data: {} } } : { data: [] },
    ),
  );
  post.mockReset();
  download.mockReset();
  datLaiCauHinhGiaoDienChoCaKiem();
  layouts.list.mockReset().mockResolvedValue({ data: {} });
  layouts.luu.mockReset().mockResolvedValue({ data: {} });
  layouts.datLai.mockReset().mockResolvedValue({ data: { deleted: 1 } });
  densities.list.mockReset().mockResolvedValue({ data: {} });
  densities.luu.mockReset().mockResolvedValue({ data: {} });
  localStorage.clear();
});

describe('several rows at once (AC-03, AC-53)', () => {
  it('shows no bar until a row is ticked, then says how many are, and takes the ticks back', async () => {
    open();
    await tick('a');
    expect(screen.getByTestId('stay-bulk-count')).toHaveTextContent(T.bulk.selected(1));
    await tick('bb');
    expect(screen.getByTestId('stay-bulk-count')).toHaveTextContent(T.bulk.selected(2));
    fireEvent.click(screen.getByTestId('stay-bulk-clear'));
    expect(bar()).toBeNull();
  });

  it('ticks every row of the page with the box of the header', async () => {
    open();
    await screen.findByTestId('stay-row-a');
    fireEvent.click(screen.getByRole('checkbox', { name: /Chọn tất cả/ }));
    expect(screen.getByTestId('stay-bulk-count')).toHaveTextContent(T.bulk.selected(3));
  });

  it('offers the export of the ticked rows to a reader and no delete: a person without the right is not shown it (QR-27)', async () => {
    held.value = ['read:SuspensionEntry'];
    open();
    await tick('a');
    expect(screen.getByTestId('stay-bulk-export')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-bulk-delete')).toBeNull();
  });

  it('offers only the commands that exist: the review and the archive are there, in this order (QR-17)', async () => {
    open();
    await tick('a');
    const buttons = within(screen.getByTestId('stay-bulk-bar')).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('data-testid'))).toEqual([
      'stay-bulk-clear',
      'stay-bulk-export',
      'stay-bulk-review',
      'stay-bulk-archive',
      'stay-bulk-delete',
    ]);
  });

  it('exports exactly the ticked rows, with the columns on the screen', async () => {
    get.mockImplementation((url: string) =>
      Promise.resolve(
        url === '/stay-register/export/list'
          ? { data: new Blob(['x']), headers: {} }
          : url === '/stay-register/choices'
            ? { data: { units: [], officers: [] } }
            : { data: url === '/settings/giao-dien' ? { data: {} } : [] },
      ),
    );
    open();
    await tick('a');
    await tick('ccc');
    fireEvent.click(screen.getByTestId('stay-bulk-export'));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const call = get.mock.calls.find(([url]) => url === '/stay-register/export/list')!;
    const { params } = call[1] as { params: Record<string, unknown> };
    expect(params).toMatchObject({ register: 'SUSPENSION', recordKind: 'INCIDENT', ids: ['a', 'ccc'] });
    expect(String(params.cot).split(',')).toContain('code');
    expect(String(params.cot)).not.toContain('actions');
  });

  it('asks before it deletes, sends each row with the stamp it was read with, then names the rows that were not deleted and why', async () => {
    post.mockResolvedValue({
      data: {
        deleted: [{ id: 'a', code: 'TDC-1' }],
        refused: [{ id: 'bb', code: 'STAY_DELETE_NOT_ACTIVE', details: [] }],
      },
    });
    open();
    await tick('a');
    await tick('bb');
    fireEvent.click(screen.getByTestId('stay-bulk-delete'));
    // Nothing is sent before the confirmation, which names the number of rows.
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByText(T.bulk.deleteDialog.message(2))).toBeInTheDocument();
    const listedBefore = list.mock.calls.length;
    fireEvent.click(screen.getByTestId('stay-bulk-delete-confirm'));

    const result = await screen.findByTestId('stay-bulk-result');
    expect(post).toHaveBeenCalledWith('/stay-register/bulk/delete', {
      items: [
        { id: 'a', expectedUpdatedAt: rows[0].updatedAt },
        { id: 'bb', expectedUpdatedAt: rows[1].updatedAt },
      ],
    });
    const refused = within(result).getByTestId('stay-bulk-refused');
    expect(refused).toHaveTextContent('TDC-2');
    expect(refused).toHaveTextContent(L.errors.STAY_DELETE_NOT_ACTIVE);
    expect(refused.textContent).not.toContain('STAY_');
    expect(screen.getByText(T.bulk.result.deleted(1))).toBeInTheDocument();
    // The list is read again; the ticks are gone.
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(listedBefore));
    expect(bar()).toBeNull();
  });

  it('says so when the server could delete none, and does not read the list again for nothing', async () => {
    post.mockResolvedValue({
      data: { deleted: [], refused: [{ id: 'a', code: 'STAY_ENTRY_NOT_FOUND', details: [] }] },
    });
    open();
    await tick('a');
    fireEvent.click(screen.getByTestId('stay-bulk-delete'));
    const listedBefore = list.mock.calls.length;
    fireEvent.click(screen.getByTestId('stay-bulk-delete-confirm'));
    await screen.findByTestId('stay-bulk-result');
    expect(screen.getByText(T.bulk.result.nothingDeleted)).toBeInTheDocument();
    expect(list.mock.calls.length).toBe(listedBefore);
  });

  it('keeps the ticks and says what happened when the request itself fails', async () => {
    post.mockRejectedValue(new Error('network'));
    open();
    await tick('a');
    fireEvent.click(screen.getByTestId('stay-bulk-delete'));
    fireEvent.click(screen.getByTestId('stay-bulk-delete-confirm'));
    await waitFor(() => expect(post).toHaveBeenCalled());
    // A request that failed says so in words, never with the text of the library.
    expect(await screen.findByText(L.unknownError)).toBeInTheDocument();
    expect(screen.getByTestId('stay-bulk-delete-confirm')).not.toBeDisabled();
  });

  // AC-03: a row that cannot be done is named with its reason; the box of an irreversible command says what happens
  // to which row before anything is sent (QR-04, QR-21), and its button counts the rows it will really take.
  const mixed = () => [
    entry('a', 'TDC-1', { source: 'MANUAL', everLinked: false, can: { edit: true, delete: true, restore: false, archive: false } }),
    entry('bb', 'TDC-2', { source: 'FROM_INCIDENT', everLinked: true, can: { edit: true, delete: false, restore: true, archive: false } }),
    entry('ccc', 'TDC-3', { status: 'RESTORED', source: 'FROM_INCIDENT', everLinked: true, can: { edit: true, delete: false, restore: false, archive: true } }),
  ];
  const verdictOf = (id: string) => screen.getByTestId(`stay-bulk-eligibility-${id}`);

  it('lists in the delete box which ticked row can go and why the others cannot, and sends only the ones it named', async () => {
    rows = mixed();
    post.mockResolvedValue({ data: { deleted: [{ id: 'a', code: 'TDC-1' }], refused: [] } });
    open();
    for (const id of ['a', 'bb', 'ccc']) await tick(id);
    fireEvent.click(screen.getByTestId('stay-bulk-delete'));

    expect(verdictOf('a')).toHaveTextContent(`TDC-1: ${T.bulk.eligibility.deletable}`);
    expect(verdictOf('bb')).toHaveTextContent(`TDC-2: ${T.bulk.eligibility.notDeletable(T.bulk.eligibility.everLinked)}`);
    expect(verdictOf('ccc')).toHaveTextContent(`TDC-3: ${T.bulk.eligibility.notDeletable(T.bulk.eligibility.notInForce(L.status.RESTORED))}`);
    expect(screen.getByText(T.bulk.deleteDialog.message(1))).toBeInTheDocument();
    expect(screen.getByTestId('stay-bulk-delete-confirm')).toHaveTextContent(T.bulk.deleteDialog.confirmCount(1));

    fireEvent.click(screen.getByTestId('stay-bulk-delete-confirm'));
    await screen.findByTestId('stay-bulk-result');
    expect(post).toHaveBeenCalledWith('/stay-register/bulk/delete', { items: [{ id: 'a', expectedUpdatedAt: rows[0].updatedAt }] });
  });

  it('lists in the archive box which ticked row can be archived and why the others cannot, and sends only those', async () => {
    rows = mixed();
    post.mockResolvedValue({ data: { archived: [{ id: 'ccc', code: 'TDC-3' }], refused: [] } });
    open();
    for (const id of ['a', 'bb', 'ccc']) await tick(id);
    fireEvent.click(screen.getByTestId('stay-bulk-archive'));

    expect(verdictOf('a')).toHaveTextContent(`TDC-1: ${T.bulk.eligibility.notArchivable(T.bulk.eligibility.stillInForce)}`);
    expect(verdictOf('bb')).toHaveTextContent(`TDC-2: ${T.bulk.eligibility.notArchivable(T.bulk.eligibility.stillInForce)}`);
    expect(verdictOf('ccc')).toHaveTextContent(`TDC-3: ${T.bulk.eligibility.archivable}`);
    expect(screen.getByTestId('stay-bulk-archive-confirm')).toHaveTextContent(TL.bulk.confirmCount(1));

    fireEvent.click(screen.getByTestId('stay-bulk-archive-confirm'));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/stay-register/bulk/archive', { items: [{ id: 'ccc', expectedUpdatedAt: rows[2].updatedAt }] }));
  });

  it('offers no confirmation that would do nothing', async () => {
    rows = mixed();
    open();
    await tick('bb');
    fireEvent.click(screen.getByTestId('stay-bulk-delete'));
    expect(screen.getByTestId('stay-bulk-delete-confirm')).toBeDisabled();
  });

  it('wires the two Excel exports of the list into the filter panel (AC-08)', async () => {
    held.value = ['read:SuspensionEntry', 'exportFull:SuspensionEntry'];
    open();
    await screen.findByTestId('stay-row-a');
    expect(screen.getByTestId('stay-export-list')).toBeInTheDocument();
    expect(screen.getByTestId('stay-export-full')).toBeInTheDocument();
    expect(screen.getByTestId('stay-export-matched')).toHaveTextContent(T.export.matched(3));
  });

  it('does not offer "mọi trường" to a person without exportFull', async () => {
    held.value = ['read:SuspensionEntry'];
    open();
    await screen.findByTestId('stay-row-a');
    expect(screen.getByTestId('stay-export-list')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-export-full')).toBeNull();
  });
});
