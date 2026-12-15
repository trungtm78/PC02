import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { stayRegisterApi } from '@/features/stay-register/api';
import { api } from '@/lib/api';
import type { StayListItem, StayListQuery } from '@/features/stay-register/types';
import { datLaiCauHinhGiaoDienChoCaKiem } from '@/hooks/useCauHinhGiaoDien';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterReview } from '@/locales/stayRegisterReview.vi';
import { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import SuspensionRegisterListPage from '../SuspensionRegisterListPage';

/**
 * "Ghi nhận rà soát" from the bar of the rows ticked (AC-53, S-08): the button is drawn only for who holds
 * `recordReview`, the dialog lists the rows that were done and, for each row that was not, the reason; the list and its
 * counters are read again as soon as the answer is in, and the ticks are taken back.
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
const T = stayRegisterReview.dialog;

const entry = (id: string, code: string) =>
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

beforeEach(() => {
  held.value = null;
  rows = [entry('a', 'TDC-1'), entry('bb', 'TDC-2'), entry('ccc', 'TDC-3')];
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

describe('"Ghi nhận rà soát" of the rows ticked (AC-53)', () => {
  it('is drawn for who holds the right to record a review, and not for a reader (QR-27)', async () => {
    held.value = ['read:SuspensionEntry'];
    const view = open();
    await tick('a');
    expect(screen.queryByTestId('stay-bulk-review')).toBeNull();
    view.unmount();
    held.value = ['read:SuspensionEntry', 'recordReview:SuspensionEntry'];
    open();
    await tick('a');
    expect(screen.getByTestId('stay-bulk-review')).toHaveTextContent(stayRegisterReview.list.record);
  });

  it('opens the dialog for exactly the rows ticked, with the stamp each was read with', async () => {
    open();
    await tick('a');
    await tick('ccc');
    fireEvent.click(screen.getByTestId('stay-bulk-review'));
    expect(await screen.findByText(T.titleMany(2))).toBeInTheDocument();
    fireEvent.click(await screen.findByTestId('review-conclusion-trigger'));
    fireEvent.click(await screen.findByTestId('review-conclusion-option-k1'));
    post.mockResolvedValue({ data: { reviewed: [{ id: 'a', code: 'TDC-1' }, { id: 'ccc', code: 'TDC-3' }], refused: [] } });
    fireEvent.click(screen.getByTestId('review-dialog-confirm'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][0]).toBe('/stay-register/reviews/bulk');
    expect((post.mock.calls[0][1] as { items: unknown[] }).items).toEqual([
      { id: 'a', expectedUpdatedAt: rows[0].updatedAt },
      { id: 'ccc', expectedUpdatedAt: rows[2].updatedAt },
    ]);
  });

  it('says how many rows were done and why the others were not, reads the list and its counters again, and takes the ticks back', async () => {
    open();
    await tick('a');
    await tick('bb');
    fireEvent.click(screen.getByTestId('stay-bulk-review'));
    fireEvent.click(await screen.findByTestId('review-conclusion-trigger'));
    fireEvent.click(await screen.findByTestId('review-conclusion-option-k1'));
    post.mockResolvedValue({
      data: {
        reviewed: [{ id: 'a', code: 'TDC-1' }],
        refused: [{ id: 'bb', code: 'STAY_REVIEW_ENTRY_ENDED', details: [] }],
      },
    });
    const listReads = list.mock.calls.length;
    const statReads = stats.mock.calls.length;
    fireEvent.click(screen.getByTestId('review-dialog-confirm'));
    expect(await screen.findByTestId('review-dialog-done')).toHaveTextContent('Đã ghi nhận rà soát 1 bản ghi');
    expect(screen.getByTestId('review-dialog-refused-row')).toHaveTextContent(`TDC-2: ${L.errors.STAY_REVIEW_ENTRY_ENDED}`);
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(listReads));
    expect(stats.mock.calls.length).toBeGreaterThan(statReads);
    expect(screen.queryByTestId('stay-bulk-bar')).toBeNull();
    fireEvent.click(screen.getByTestId('review-dialog-close'));
    expect(screen.queryByTestId('review-dialog-result')).toBeNull();
  });
});
