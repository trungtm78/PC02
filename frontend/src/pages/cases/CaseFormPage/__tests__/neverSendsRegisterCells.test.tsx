/**
 * BR-21, AC-R06: the register writes the decision cells (suspension, discontinuance, restoration, limitation), so the
 * case form shows them read-only and never sends them, even when the case holds them. The status change that
 * carries a decision goes through the dialogs of the case screen (plan Task 44).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';

vi.mock('../tabs', () => {
  const Noop = () => null;
  return {
    TabInfo: Noop, TabIncident: Noop, TabCase: Noop, TabSubjects: Noop,
    TabIncidentTDC: Noop, TabCaseTDC: Noop, TabEvidence: Noop,
    TabBusinessFiles: Noop, TabStatistics: Noop, TabMedia: Noop, TabUyThac: Noop,
  };
});

/** A case suspended once and restored: its decision columns hold that earlier stay. */
const RECORD = {
  id: 'case-1',
  name: 'Vụ án test',
  caseProvenance: 'DIRECT_DISCOVERY',
  investigatorId: 'u1',
  updatedAt: '2026-06-28T00:00:00Z',
  metadata: { receiveDate: '2026-06-01' },
  status: 'DANG_DIEU_TRA',
  soQuyetDinhTamDinhChi: '1/QĐ-TĐC',
  ngayTamDinhChi: '2026-03-10T00:00:00.000Z',
  lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH'],
  canCuTamDinhChiVuAn: 'Điều 229',
  soQuyetDinhPhucHoi: '5/QĐ-PH',
  ngayPhucHoi: '2026-04-20T00:00:00.000Z',
  canCuPhucHoiVuAn: 'Điều 235',
  ngayHetThoiHieu: '2031-03-10T00:00:00.000Z',
  soQDDinhChiVuAn: '33/QĐ-ĐC',
  ngayDinhChiVuAn: '2026-05-05T00:00:00.000Z',
};

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: { success: true, data: { id: 'case-1' } } })),
    put: vi.fn(),
  },
  authApi: { me: vi.fn() },
}));

vi.mock('@/features/document-numbers/api', () => ({
  documentNumbersApi: { draft: vi.fn().mockResolvedValue({ previewNumber: 'HS-2026-00001' }) },
}));

beforeEach(() => {
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url.endsWith('/field-schema')) return Promise.resolve({ data: { data: null } });
    if (url === '/cases/case-1') return Promise.resolve({ data: { data: RECORD } });
    return Promise.resolve({ data: { success: true, data: [] } });
  });
  vi.mocked(api.put).mockReset();
  vi.mocked(api.put).mockResolvedValue({ data: { success: true, data: { ...RECORD, updatedAt: '2026-06-29T00:00:00Z' } } });
});

async function renderEdit() {
  const { default: CaseFormPage } = await import('../index');
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/cases/case-1/edit']}>
        <Routes>
          <Route path="/cases/:id/edit" element={<CaseFormPage />} />
          <Route path="/cases" element={<div>list</div>} />
          <Route path="/cases/:id" element={<div>detail</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('CaseFormPage: an edit never sends the cells the register writes', () => {
  it('leaves out every decision cell the case holds, and sends the other columns as before', async () => {
    await renderEdit();
    await waitFor(() => expect(screen.getByTestId('btn-save')).toBeEnabled());
    fireEvent.click(screen.getByTestId('btn-save'));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    const body = vi.mocked(api.put).mock.calls[0][1] as Record<string, unknown>;
    for (const column of [
      'soQuyetDinhTamDinhChi',
      'ngayTamDinhChi',
      'lyDoTamDinhChiVuAn',
      'canCuTamDinhChiVuAn',
      'soQuyetDinhPhucHoi',
      'ngayPhucHoi',
      'canCuPhucHoiVuAn',
      'soQDDinhChiVuAn',
      'ngayDinhChiVuAn',
      'ngayHetThoiHieu',
    ])
      expect(body).not.toHaveProperty(column);
    expect(body).toMatchObject({ name: 'Vụ án test', expectedUpdatedAt: '2026-06-28T00:00:00Z' });
  });
});
