import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { api } from '@/lib/api';
import CaseDetailPage from '@/pages/cases/CaseDetailPage';
import { StatusTransitionModalProvider } from '@/features/_shared/modals/StatusTransitionModalProvider';
import { useStatusTransitionModal } from '@/features/_shared/modals/StatusTransitionModalContext';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayCaseDialog } from '../components/StayCaseDialog';

/**
 * BR-32: a record whose limitation has run out is not restored. The screen of the record says so where "Phục hồi"
 * would be, as the screen of the register entry does, instead of letting the person type the decision first.
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
Element.prototype.scrollIntoView = vi.fn();

const EXPIRED = { reason: 'LIMITATION_EXPIRED' };

function serve(status: string, restoreBlock: unknown) {
  const record = { id: 'c1', name: 'Synthetic case', caseCode: 'VA-1', status, quyenGhi: true, updatedAt: '2026-12-10T01:00:00.000Z' };
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url.endsWith('/stay-restore-block')) return { data: { success: true, data: { restoreBlock } } };
    if (url.endsWith('/capabilities'))
      return { data: { data: { canEdit: true, canDispatch: false, caseAccessMode: 'INTERNAL', governed: false, enabled: false } } };
    return { data: { data: url === '/cases/c1' ? record : [] } };
  });
}

const withClient = (ui: ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
);

const renderPage = async () => {
  render(
    withClient(
      <MemoryRouter initialEntries={['/cases/c1']}>
        <Routes>
          <Route path="/cases/:id" element={<CaseDetailPage />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  await screen.findByTestId('detail-tabs');
};

afterEach(() => vi.clearAllMocks());

describe('the case screen of a case whose limitation has run out', () => {
  it.each([['TAM_DINH_CHI'], ['DINH_CHI']])('%s: offers no "Phục hồi" and says why', async (status) => {
    serve(status, EXPIRED);
    await renderPage();
    expect(await screen.findByTestId('stay-restore-blocked')).toHaveTextContent(L.restore.limitationExpired);
    expect(screen.queryByTestId('btn-case-restore')).toBeNull();
    expect(api.get).toHaveBeenCalledWith('/cases/c1/stay-restore-block');
  });

  it('offers "Phục hồi" and no notice while the limitation runs', async () => {
    serve('DINH_CHI', null);
    await renderPage();
    expect(await screen.findByTestId('btn-case-restore')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-restore-blocked')).toBeNull();
  });
});

describe('the case dialog asked to restore such a case (from "Cập nhật tiến độ" or the form)', () => {
  it('says why, asks no cell and offers no save', async () => {
    serve('DINH_CHI', EXPIRED);
    render(
      withClient(
        <MemoryRouter>
          <StayCaseDialog caseId="c1" targetStatus="DANG_DIEU_TRA" onClose={vi.fn()} />
        </MemoryRouter>,
      ),
    );
    expect(await screen.findByTestId('stay-restore-blocked')).toHaveTextContent(L.restore.limitationExpired);
    expect(screen.queryByTestId('stay-case-restore-number')).toBeNull();
    expect(screen.queryByTestId('btn-stay-case-save')).toBeNull();
  });
});

describe('the status dialog of a suspended incident whose limitation has run out', () => {
  function Open() {
    const modal = useStatusTransitionModal();
    return (
      <button
        type="button"
        onClick={() => modal.open({ recordId: 'i1', currentStatus: 'TAM_DINH_CHI', currentUpdatedAt: '2026-12-10T01:00:00.000Z' })}
      >
        open
      </button>
    );
  }
  const openDialog = async (restoreBlock: unknown) => {
    vi.mocked(api.get).mockImplementation(async () => ({ data: { success: true, data: { restoreBlock } } }));
    render(
      withClient(
        <StatusTransitionModalProvider>
          <Open />
        </StatusTransitionModalProvider>,
      ),
    );
    await act(async () => {
      fireEvent.click(screen.getByText('open'));
    });
  };
  const targets = () =>
    Array.from((screen.getByTestId('status-transition-select') as HTMLSelectElement).options).map((o) => o.value);

  it('does not offer the restoration and says why', async () => {
    await openDialog(EXPIRED);
    expect(await screen.findByTestId('stay-restore-blocked')).toHaveTextContent(L.restore.limitationExpired);
    expect(targets()).not.toContain('PHUC_HOI_NGUON_TIN');
    expect(targets()).toContain('TDC_HET_THOI_HIEU');
    expect(api.get).toHaveBeenCalledWith('/incidents/i1/stay-restore-block');
  });

  it('offers it while the limitation runs', async () => {
    await openDialog(null);
    await waitFor(() => expect(targets()).toContain('PHUC_HOI_NGUON_TIN'));
    expect(screen.queryByTestId('stay-restore-blocked')).toBeNull();
  });
});
