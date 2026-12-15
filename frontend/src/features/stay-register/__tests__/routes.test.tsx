import { beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes } from 'react-router-dom';
import { api } from '@/lib/api';
import { FeatureFlagsProvider } from '@/lib/features/FeatureFlagsContext';
import { RETRY_DELAYS_MS } from '@/lib/features/featureFlagsContextObject';
import type { FeatureFlag } from '@/lib/features/types';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRegisterKind } from '@/shared/enums/generated';
import { renderStayRegisterRoutes } from '../routes';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));

const flag = (enabled: boolean): FeatureFlag => ({
  key: 'stay-register',
  label: 'stay-register',
  description: null,
  enabled,
  domain: null,
  rolloutPct: 100,
});

function open(path: string, flags?: FeatureFlag[]) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <FeatureFlagsProvider initialFlags={flags}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>{renderStayRegisterRoutes()}</Routes>
        </MemoryRouter>
      </FeatureFlagsProvider>
    </QueryClientProvider>,
  );
}

const { SUSPENSION, DISCONTINUATION } = StayRegisterKind;
const SCREENS: [string, string][] = [
  ['/so-tam-dinh-chi', L.titles[SUSPENSION].list],
  ['/so-tam-dinh-chi/new', L.titles[SUSPENSION].create],
  ['/so-tam-dinh-chi/abc', L.titles[SUSPENSION].view],
  ['/so-tam-dinh-chi/abc/edit', L.titles[SUSPENSION].edit],
  ['/so-dinh-chi', L.titles[DISCONTINUATION].list],
  ['/so-dinh-chi/new', L.titles[DISCONTINUATION].create],
  ['/so-dinh-chi/abc', L.titles[DISCONTINUATION].view],
  ['/so-dinh-chi/abc/edit', L.titles[DISCONTINUATION].edit],
];

// The screens are loaded lazily.
const heading = (name: string) => screen.findByRole('heading', { name }, { timeout: 10_000 });

describe('stay register routes', () => {
  // The first load of a lazy screen also transforms its chunk: many seconds when the whole folder runs in parallel.
  // Paid here once, so that no case waits for it.
  beforeAll(async () => {
    await Promise.all([
      import('@/pages/stay-register/DiscontinuationRegisterListPage'),
      import('@/pages/stay-register/SuspensionRegisterListPage'),
      import('@/pages/stay-register/StayEntryFormPage'),
    ]);
  }, 90_000);

  beforeEach(() => {
    // What a list screen reads once it is open: an empty page.
    vi.mocked(api.get)
      .mockReset()
      .mockResolvedValue({ data: { items: [], total: 0, page: 1, pageSize: 20 } });
  });

  it.each(SCREENS)('%s opens its screen while the switch is on', async (path, title) => {
    open(path, [flag(true)]);
    expect(await heading(title)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: L.notFound.title })).not.toBeInTheDocument();
  });

  it.each(SCREENS)('%s is "not found" while the switch is off (AC-81)', async (path, title) => {
    open(path, [flag(false)]);
    expect(await heading(L.notFound.title)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: L.notFound.home })).toHaveAttribute('href', '/dashboard');
    expect(screen.queryByRole('heading', { name: title })).not.toBeInTheDocument();
  });

  it('is "not found" when the server knows no such switch', async () => {
    open('/so-tam-dinh-chi', []);
    expect(await heading(L.notFound.title)).toBeInTheDocument();
  });

  it('waits for the switches before deciding', () => {
    vi.mocked(api.get).mockReturnValue(new Promise(() => {}));
    open('/so-tam-dinh-chi');
    expect(screen.getByText('Đang tải...')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: L.notFound.title })).not.toBeInTheDocument();
  });

  it('says the switches could not be read, not "not found", and reads them again on demand', async () => {
    const delays = RETRY_DELAYS_MS.splice(0);
    try {
      vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'));
      open('/so-tam-dinh-chi');
      expect(await screen.findByRole('alert')).toHaveTextContent(L.flagsUnread.message);
      expect(screen.queryByRole('heading', { name: L.notFound.title })).not.toBeInTheDocument();

      vi.mocked(api.get).mockResolvedValueOnce({ data: [flag(true)] });
      fireEvent.click(screen.getByRole('button', { name: L.flagsUnread.retry }));
      expect(await heading(L.titles[SUSPENSION].list)).toBeInTheDocument();
    } finally {
      RETRY_DELAYS_MS.push(...delays);
    }
  });
});
