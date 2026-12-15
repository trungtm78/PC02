import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { stayRegisterApi } from '@/features/stay-register/api';
import { STAY_SELECT_ALL_MAX } from '@/features/stay-register/bulk.api';
import { api } from '@/lib/api';
import type { StayListItem, StayListQuery } from '@/features/stay-register/types';
import { datLaiCauHinhGiaoDienChoCaKiem } from '@/hooks/useCauHinhGiaoDien';
import { stayRegisterIo } from '@/locales/stayRegisterIo.vi';
import { stayRegisterReview } from '@/locales/stayRegisterReview.vi';
import { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import SuspensionRegisterListPage from '../SuspensionRegisterListPage';

/**
 * "Chọn cả N bản ghi khớp bộ lọc" (J-03): the header tick takes the 20 rows of the page; with more rows matching, the
 * list offers to take them all, so that "Ghi nhận rà soát" brings a card to 0 in one go. The rows are read 100 at a time
 * (the most a page may hold and a bulk command takes), the review goes in turns of 100, and a selection larger than
 * `STAY_SELECT_ALL_MAX` is not offered (the bulk commands are throttled): the screen says so.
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
  return { ...real, stayRegisterApi: { list: vi.fn(), listStats: vi.fn(), get: vi.fn(), deletionImpact: vi.fn(), remove: vi.fn(), restore: vi.fn() } };
});
const held = vi.hoisted(() => ({ value: null as string[] | null }));
vi.mock('@/hooks/usePermission', () => ({ usePermission: () => ({ permissions: held.value }) }));

configure({ asyncUtilTimeout: 5000 });

const list = vi.mocked(stayRegisterApi.list);
const stats = vi.mocked(stayRegisterApi.listStats);
const get = vi.mocked(api.get);
const post = vi.mocked(api.post);
const T = stayRegisterIo.bulk;

const entry = (n: number) =>
  ({
    id: `e${n}`,
    code: `TDC-${n}`,
    register: StayRegisterKind.SUSPENSION,
    recordKind: StayRecordKind.INCIDENT,
    status: 'ACTIVE',
    updatedAt: `2026-05-05T08:00:${String(n % 60).padStart(2, '0')}.000Z`,
    can: { edit: true, delete: true, restore: false },
    alert: null,
    reviews: [],
    maskedCells: [],
    _count: { accused: 0 },
  }) as unknown as StayListItem;

let rows: StayListItem[];
/** The server's paging: 20 a page unless a size is asked for. */
const answer = (q: StayListQuery) => {
  const size = q.pageSize ?? 20;
  const page = q.page ?? 1;
  return Promise.resolve({
    items: q.recordKind === StayRecordKind.INCIDENT ? rows.slice((page - 1) * size, page * size) : [],
    total: q.recordKind === StayRecordKind.INCIDENT ? rows.length : 0,
    page,
    pageSize: size,
  });
};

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

const tickPage = async () => {
  await screen.findByTestId('stay-row-e1');
  fireEvent.click(screen.getByRole('checkbox', { name: /Chọn tất cả/ }));
};

beforeEach(() => {
  held.value = null;
  rows = Array.from({ length: 45 }, (_, k) => entry(k + 1));
  list.mockReset().mockImplementation(answer);
  stats.mockReset().mockResolvedValue({ cards: [], recordKinds: { INCIDENT: 0, CASE: 0 } });
  get.mockReset().mockImplementation((url: string) =>
    Promise.resolve(
      url === '/stay-register/choices'
        ? { data: { units: [], officers: [] } }
        : url === '/settings/giao-dien'
          ? { data: { data: {} } }
          : url === '/directories'
            ? { data: { data: [{ id: 'k1', name: 'Tiếp tục theo dõi' }] } }
            : { data: [] },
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
});

describe('"Chọn cả N bản ghi khớp bộ lọc" (J-03)', () => {
  it('is offered once the whole page is ticked and more rows match', async () => {
    open();
    await screen.findByTestId('stay-row-e1');
    expect(screen.queryByTestId('stay-select-all')).toBeNull();
    await tickPage();
    const notice = await screen.findByTestId('stay-select-all');
    expect(notice).toHaveTextContent(T.selectAll.onPage(20, 45));
    expect(within(notice).getByRole('button')).toHaveTextContent(T.selectAll.all(45));
  });

  it('is not offered when the page holds every matching row', async () => {
    rows = rows.slice(0, 12);
    open();
    await tickPage();
    expect(await screen.findByTestId('stay-bulk-count')).toHaveTextContent(T.selected(12));
    expect(screen.queryByTestId('stay-select-all')).toBeNull();
  });

  it('reads every matching row, 100 a page, in the order of the list, and ticks them all', async () => {
    open();
    await tickPage();
    fireEvent.click(within(await screen.findByTestId('stay-select-all')).getByRole('button'));
    expect(await screen.findByTestId('stay-bulk-count')).toHaveTextContent(T.selected(45));
    expect(screen.getByTestId('stay-select-all')).toHaveTextContent(T.selectAll.chosen(45));
    const asked = list.mock.calls.map(([query]) => query).filter((query) => query.pageSize !== undefined);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ pageSize: 100, page: 1, recordKind: StayRecordKind.INCIDENT });
  });

  it('records the review for all of them: the whole selection is sent, with the stamps the rows were read with', async () => {
    held.value = ['read:SuspensionEntry', 'recordReview:SuspensionEntry'];
    open();
    await tickPage();
    fireEvent.click(within(await screen.findByTestId('stay-select-all')).getByRole('button'));
    await screen.findByText(T.selectAll.chosen(45));
    fireEvent.click(screen.getByTestId('stay-bulk-review'));
    fireEvent.click(await screen.findByTestId('review-conclusion-trigger'));
    fireEvent.click(await screen.findByTestId('review-conclusion-option-k1'));
    post.mockResolvedValue({ data: { reviewed: rows.map(({ id, code }) => ({ id, code })), refused: [] } });
    fireEvent.click(screen.getByTestId('review-dialog-confirm'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const items = (post.mock.calls[0][1] as { items: { id: string; expectedUpdatedAt: string }[] }).items;
    expect(items.map((row) => row.id)).toEqual(rows.map((row) => row.id));
    expect(items[44].expectedUpdatedAt).toBe(rows[44].updatedAt);
  });

  it('unticking a row afterwards leaves exactly the others in the selection', async () => {
    open();
    await tickPage();
    fireEvent.click(within(await screen.findByTestId('stay-select-all')).getByRole('button'));
    await screen.findByText(T.selectAll.chosen(45));
    fireEvent.click(within(screen.getByTestId('stay-row-e3')).getByRole('checkbox'));
    expect(await screen.findByTestId('stay-bulk-count')).toHaveTextContent(T.selected(44));
  });

  it('is not offered above the most one selection may take: it says so, and what to do', async () => {
    rows = Array.from({ length: STAY_SELECT_ALL_MAX + 1 }, (_, k) => entry(k + 1));
    open();
    await tickPage();
    const notice = await screen.findByTestId('stay-select-all');
    expect(notice).toHaveTextContent(T.selectAll.tooMany(STAY_SELECT_ALL_MAX + 1, STAY_SELECT_ALL_MAX));
    expect(within(notice).queryByRole('button')).toBeNull();
  });

  it('says so when the rows could not be read, and keeps the ticks of the page', async () => {
    open();
    await tickPage();
    list.mockImplementation((q) => (q.pageSize === 100 ? Promise.reject(new Error('down')) : answer(q)));
    fireEvent.click(within(await screen.findByTestId('stay-select-all')).getByRole('button'));
    expect(await screen.findByRole('alert')).toHaveTextContent(T.selectAll.failed);
    expect(screen.getByTestId('stay-bulk-count')).toHaveTextContent(T.selected(20));
  });

  it('a review dialog of many rows has its cells before the list of the rows (J-03)', async () => {
    held.value = ['read:SuspensionEntry', 'recordReview:SuspensionEntry'];
    open();
    await tickPage();
    fireEvent.click(screen.getByTestId('stay-bulk-review'));
    const dialog = await screen.findByRole('dialog');
    const cells = within(dialog).getByTestId('review-reviewed-on');
    const rowsList = within(dialog).getByTestId('stay-bulk-eligibility');
    expect(cells.compareDocumentPosition(rowsList) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(dialog).getByText(stayRegisterReview.dialog.titleMany(20))).toBeInTheDocument();
  });
});
