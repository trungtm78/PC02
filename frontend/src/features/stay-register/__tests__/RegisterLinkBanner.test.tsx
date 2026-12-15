import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterApi } from '../api';
import { RegisterLinkBanner } from '../components/RegisterLinkBanner';

/** The band of an incident leads to its entry of the register: the one in force, else the last one that ended (AC-39). */
vi.mock('../useRegisterLink', () => ({ useCanOpenRegister: () => true }));
vi.mock('../api', () => ({
  STAY_QUERY_KEYS: { list: (query: unknown) => ['list', query] },
  stayRegisterApi: { list: vi.fn() },
}));

const entry = (id: string, status: string, sequenceNo: number) => ({ id, code: `TDC-2026-0000${sequenceNo}`, status, sequenceNo });

function show(items: unknown[]) {
  vi.mocked(stayRegisterApi.list).mockResolvedValue({ items } as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <RegisterLinkBanner incidentId="inc-1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('RegisterLinkBanner', () => {
  beforeEach(() => {
    vi.mocked(stayRegisterApi.list).mockReset();
  });

  it('asks for the entries in force and the ended ones', async () => {
    show([]);
    await waitFor(() =>
      expect(stayRegisterApi.list).toHaveBeenCalledWith({
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        incidentId: 'inc-1',
        status: ['ACTIVE', 'RESTORED', 'EXPIRED', 'MOVED_TO_DISCONTINUATION'],
      }),
    );
  });

  it('of an incident restored from the register: leads back to the entry and says it is restored', async () => {
    show([entry('e-1', 'RESTORED', 1), entry('e-2', 'RESTORED', 2)]);
    const band = await screen.findByTestId('register-link-banner');
    expect(band).toHaveTextContent(L.recordLink.ended('TDC-2026-00002', L.status.RESTORED));
    expect(band).toHaveAttribute('href', '/so-tam-dinh-chi/e-2');
  });

  it('the entry in force comes before any that ended', async () => {
    show([entry('e-1', 'RESTORED', 1), entry('e-2', 'ACTIVE', 2)]);
    const band = await screen.findByTestId('register-link-banner');
    expect(band).toHaveTextContent(L.recordLink.suspended('TDC-2026-00002'));
    expect(band).toHaveAttribute('href', '/so-tam-dinh-chi/e-2');
  });
});
