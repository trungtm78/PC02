import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { caseDetailReads as T } from '@/locales/caseDetailReads.vi';
import CaseDetailPage from '../CaseDetailPage';

/**
 * A case that could not be read is said as such. The page used to keep going with an empty record (no code, "not
 * assigned") and offer "Chỉnh sửa" and "Phân công" on it: a person could press an action on something that was never
 * loaded. Gone, not for this person and a failed read are three different sentences.
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
Element.prototype.scrollIntoView = vi.fn();

const RECORD = {
  id: 'c1', name: 'Synthetic case', caseCode: 'VA-1', status: 'DANG_DIEU_TRA', quyenGhi: true,
  updatedAt: '2026-12-10T01:00:00.000Z', subjects: [],
};

const failure = (status?: number) =>
  Promise.reject(Object.assign(new Error('request failed'), { isAxiosError: true, response: status ? { status } : undefined }));

/** `first` answers the first read of the case, later reads get the record. */
function serve(first: number | 'network' | null) {
  let reads = 0;
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/cases/c1') {
      reads += 1;
      if (reads === 1 && first !== null) return failure(first === 'network' ? undefined : first);
      return Promise.resolve({ data: { data: RECORD } });
    }
    if (url.endsWith('/capabilities')) {
      return Promise.resolve({ data: { data: { canEdit: true, canDispatch: true, caseAccessMode: 'INTERNAL', governed: false, enabled: false } } });
    }
    return Promise.resolve({ data: { data: [], total: 0 } });
  });
}

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/cases/c1']}>
        <Routes>
          <Route path="/cases/:id" element={<CaseDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.clearAllMocks());

describe('a case that could not be loaded', () => {
  it.each([
    [404, T.load.notFound],
    [403, T.load.forbidden],
    [500, T.load.failed],
    ['network', T.load.failed],
  ] as const)('says so in its own words for %s and offers no action on an empty record', async (status, sentence) => {
    serve(status);
    renderPage();
    const alert = await screen.findByTestId('case-load-failure');
    expect(alert).toHaveTextContent(sentence);
    expect(screen.queryByTestId('btn-edit-case')).toBeNull();
    expect(screen.queryByTestId('btn-assign-case')).toBeNull();
    expect(screen.queryByTestId('detail-tabs')).toBeNull();
    expect(screen.queryByText('(chưa cấp)')).toBeNull();
    expect(screen.getByTestId('btn-back-to-list')).toBeInTheDocument();
  });

  it('offers a retry only for a failed read, and shows the case once the retry reads it', async () => {
    serve(500);
    renderPage();
    await screen.findByTestId('case-load-failure');
    fireEvent.click(screen.getByTestId('case-load-retry'));
    await screen.findByTestId('detail-tabs');
    expect(screen.queryByTestId('case-load-failure')).toBeNull();
    expect(screen.getByTestId('btn-edit-case')).toBeInTheDocument();
  });

  it('draws no retry for a case that is gone or not for this person', async () => {
    serve(404);
    renderPage();
    await screen.findByTestId('case-load-failure');
    expect(screen.queryByTestId('case-load-retry')).toBeNull();
  });

  it('keeps the normal screen when the case loads', async () => {
    serve(null);
    renderPage();
    await screen.findByTestId('detail-tabs');
    await waitFor(() => expect(screen.queryByTestId('case-load-failure')).toBeNull());
    expect(screen.getByTestId('btn-edit-case')).toBeInTheDocument();
  });
});
