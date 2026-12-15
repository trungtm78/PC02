import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { api } from '@/lib/api';
import { stayRegisterApi } from '@/features/stay-register/api';
import { stayLifecycleApi } from '@/features/stay-register/lifecycle.api';
import type { StayEntryDetail } from '@/features/stay-register/types';
import { stayRegisterLifecycle as T } from '@/locales/stayRegisterLifecycle.vi';
import { StayRecordKind, StayRegisterKind, StaySource } from '@/shared/enums/generated';
import StayEntryFormPage from '../StayEntryFormPage';

/**
 * An operation of the form changes the stamp of the entry, and a new stamp starts the form again from what is stored.
 * The words that say what was done must still be there after that (the server is the real one in this respect).
 */
vi.mock('@/features/stay-register/api', async (orig) => {
  const real = await orig<typeof import('@/features/stay-register/api')>();
  return { ...real, stayRegisterApi: { get: vi.fn() } };
});
vi.mock('@/features/stay-register/lifecycle.api', async (orig) => {
  const real = await orig<typeof import('@/features/stay-register/lifecycle.api')>();
  return { ...real, stayLifecycleApi: { archive: vi.fn(), unarchive: vi.fn() } };
});
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));
vi.mock('@/hooks/usePermission', () => ({ usePermission: () => ({ permissions: null }) }));
vi.mock('@/stores/auth.store', () => ({ authStore: { getUser: () => ({ id: 'u1' }) } }));

const entry = (over: Partial<StayEntryDetail>): StayEntryDetail =>
  ({
    id: 'e1',
    code: 'TDC-2026-00007',
    register: StayRegisterKind.SUSPENSION,
    recordKind: StayRecordKind.INCIDENT,
    incidentId: null,
    caseId: null,
    source: StaySource.MANUAL,
    status: 'RESTORED',
    content: 'Mất xe máy tại chợ',
    reasonCodes: [],
    accused: [],
    links: [],
    duplicates: [],
    maskedCells: [],
    lockedFields: [],
    sourceRecord: null,
    restoreBlock: null,
    updatedAt: '2026-03-03T01:00:00.000Z',
    ...over,
  }) as unknown as StayEntryDetail;

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/so-tam-dinh-chi/e1']}>
        <Routes>
          <Route path="/so-tam-dinh-chi/:id" element={<StayEntryFormPage register={StayRegisterKind.SUSPENSION} mode="view" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.get).mockResolvedValue({ data: { items: [], data: [], units: [], officers: [] } });
  vi.mocked(stayLifecycleApi.archive).mockResolvedValue(undefined as never);
  vi.mocked(stayLifecycleApi.unarchive).mockResolvedValue(undefined as never);
});

describe('the form says what an operation did, after it has read the entry again', () => {
  it('keeps the words of "Lưu trữ", and then of its way back, across the new stamp', async () => {
    const archived = entry({ canUnarchive: true, updatedAt: '2026-03-04T01:00:00.000Z' });
    const back = entry({ canArchive: true, updatedAt: '2026-03-05T01:00:00.000Z' });
    vi.mocked(stayRegisterApi.get)
      .mockResolvedValueOnce(entry({ canArchive: true }))
      .mockResolvedValueOnce(archived)
      .mockResolvedValue(back);
    open();

    fireEvent.click(await screen.findByTestId('stay-archive'));
    fireEvent.click(screen.getByTestId('stay-lifecycle-confirm'));
    const wayBack = await screen.findByTestId('stay-unarchive');
    expect(screen.getByTestId('stay-lifecycle-notice')).toHaveTextContent(T.archive.done('TDC-2026-00007'));

    // Choosing the next operation takes the previous words away until that one is done.
    fireEvent.click(wayBack);
    expect(screen.queryByTestId('stay-lifecycle-notice')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('stay-lifecycle-confirm'));
    await screen.findByTestId('stay-archive');
    expect(screen.getByTestId('stay-lifecycle-notice')).toHaveTextContent(T.unarchive.done('TDC-2026-00007'));
  });
});
