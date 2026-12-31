import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import CaseDetailPage from '../CaseDetailPage';

/**
 * AC-28 on the case screen: a case the governed workflow has NOT taken over (its own capabilities say so, with the
 * switch off) enters and leaves Tạm đình chỉ / Đình chỉ through the register dialog, from its own buttons and from
 * "Cập nhật tiến độ". A taken-over case keeps what it did before: the dialog never opens.
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
Element.prototype.scrollIntoView = vi.fn();

function serve(status: string, capabilities: Record<string, unknown>) {
  const record = { id: 'c1', name: 'Synthetic case', caseCode: 'VA-1', status, quyenGhi: true, updatedAt: '2026-12-10T01:00:00.000Z' };
  vi.mocked(api.get).mockImplementation(async (url: string) => ({
    data: { data: url.endsWith('/capabilities') ? { canEdit: true, canDispatch: false, caseAccessMode: 'INTERNAL', ...capabilities } : url === '/cases/c1' ? record : [] },
  }));
  vi.mocked(api.put).mockResolvedValue({ data: { data: { ...record } } });
}

async function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/cases/c1']}>
        <Routes>
          <Route path="/cases/:id" element={<CaseDetailPage />} />
          <Route path="/cases/:id/governance" element={<p>Governed decision workflow</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByTestId('detail-tabs');
  // The tabs do not wait for the capabilities; what each case below looks at does.
  await waitFor(() => expect(vi.mocked(api.get).mock.calls.some(([url]) => url.endsWith('/capabilities'))).toBe(true));
  await act(async () => {
    await Promise.all(vi.mocked(api.get).mock.results.map((r) => r.value));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function chooseProgress(status: string) {
  fireEvent.click(screen.getByTestId('btn-update-progress'));
  fireEvent.change(await screen.findByTestId('select-progress-status'), { target: { value: status } });
  await act(async () => {
    fireEvent.click(screen.getByTestId('btn-progress-save'));
  });
}

afterEach(() => vi.clearAllMocks());

describe('the case screen of a case not taken over (switch off)', () => {
  it('offers Tạm đình chỉ and Đình chỉ, and each opens the register dialog', async () => {
    serve('DANG_DIEU_TRA', { governed: false, enabled: false });
    await renderPage();
    fireEvent.click(await screen.findByTestId('btn-case-suspend'));
    expect(await screen.findByTestId('stay-case-dialog')).toHaveTextContent('Tạm đình chỉ Vụ án');
    expect(screen.queryByTestId('btn-case-restore')).toBeNull();
    expect(screen.getByTestId('btn-case-discontinue')).toBeInTheDocument();
  });

  it('hands a suspension chosen in "Cập nhật tiến độ" to the dialog after saying so, and sends nothing itself', async () => {
    serve('DANG_DIEU_TRA', { governed: false, enabled: false });
    await renderPage();
    fireEvent.click(await screen.findByTestId('btn-update-progress'));
    fireEvent.change(await screen.findByTestId('select-progress-status'), { target: { value: 'TAM_DINH_CHI' } });
    expect(screen.getByTestId('progress-needs-decision')).toBeInTheDocument();
    expect(screen.getByTestId('btn-progress-save')).toHaveTextContent('Tiếp tục');
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-progress-save'));
    });
    expect(await screen.findByTestId('stay-case-decision-number')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('offers Phục hồi on a suspended case, and leaving the stay from "Cập nhật tiến độ" asks the restoration', async () => {
    serve('TAM_DINH_CHI', { governed: false, enabled: false });
    await renderPage();
    expect(await screen.findByTestId('btn-case-restore')).toBeInTheDocument();
    expect(screen.queryByTestId('btn-case-suspend')).toBeNull();
    await chooseProgress('DANG_DIEU_TRA');
    expect(await screen.findByTestId('stay-case-restore-number')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('still saves a status change that enters and leaves neither state from the modal itself', async () => {
    serve('DANG_DIEU_TRA', { governed: false, enabled: false });
    await renderPage();
    await chooseProgress('DA_KET_LUAN');
    expect(api.put).toHaveBeenCalledWith('/cases/c1', { status: 'DA_KET_LUAN' });
    expect(screen.queryByTestId('stay-case-dialog')).toBeNull();
  });
});

describe('the case screen of a case taken over by the governed workflow', () => {
  it('switch off: no register buttons, and "Cập nhật tiến độ" keeps sending the status as before; the dialog does not open', async () => {
    serve('DANG_DIEU_TRA', { governed: true, enabled: false });
    await renderPage();
    expect(screen.queryByTestId('btn-case-suspend')).toBeNull();
    expect(screen.queryByTestId('btn-case-discontinue')).toBeNull();
    await chooseProgress('TAM_DINH_CHI');
    expect(screen.queryByTestId('stay-case-dialog')).toBeNull();
    expect(screen.queryByTestId('progress-needs-decision')).toBeNull();
    expect(api.put).toHaveBeenCalledWith('/cases/c1', { status: 'TAM_DINH_CHI' });
  });

  it('switch on: "Cập nhật tiến độ" leads to the legal actions; the dialog does not open', async () => {
    serve('TAM_DINH_CHI', { governed: true, enabled: true });
    await renderPage();
    expect(screen.queryByTestId('btn-case-restore')).toBeNull();
    fireEvent.click(screen.getByTestId('btn-update-progress'));
    expect(await screen.findByText('Governed decision workflow')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-case-dialog')).toBeNull();
  });
});

describe('the case screen when it is not known whether the case was taken over', () => {
  it('offers no register button and refuses a stay move from "Cập nhật tiến độ" without sending it', async () => {
    serve('DANG_DIEU_TRA', {});
    await renderPage();
    expect(screen.queryByTestId('btn-case-suspend')).toBeNull();
    await chooseProgress('DINH_CHI');
    expect(await screen.findByTestId('progress-error')).toHaveTextContent('Chưa xác minh được');
    expect(api.put).not.toHaveBeenCalled();
    expect(screen.queryByTestId('stay-case-dialog')).toBeNull();
  });
});
