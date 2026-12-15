/**
 * A case saved for the first time on the create form stays on the page (the "Lưu và xuất file" path, or an upload that
 * needs another attempt): from then on it is a saved case, and a stay status chosen on its select must go to the register
 * (the dialog or the governed legal actions), never into the form's own save (M-6, BR-21).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import * as exportApi from '@/features/document-templates/export.api';

// The tabs call the network on their own; the info tab here only fills the required cells and says whether it was
// handed the stay-move of the status select.
vi.mock('../tabs', () => {
  const Noop = () => null;
  return {
    TabInfo: (props: {
      formData: Record<string, unknown>;
      setFormData: (next: Record<string, unknown>) => void;
      statusMove?: { intercept: (status: string) => boolean; slot: React.ReactNode };
      isCreateMode: boolean;
    }) => (
      <div>
        <button
          type="button"
          data-testid="stub-fill"
          onClick={() =>
            props.setFormData({
              ...props.formData,
              caseTitle: 'Vụ án mới',
              handler: 'u1',
              receiveDate: '2026-06-01',
              caseProvenance: 'DIRECT_DISCOVERY',
            })
          }
        />
        <span data-testid="stub-create-mode">{String(props.isCreateMode)}</span>
        <span data-testid="stub-stay-move">{props.statusMove ? 'on' : 'off'}</span>
        <button
          type="button"
          data-testid="stub-choose-stay"
          onClick={() => props.statusMove?.intercept('TAM_DINH_CHI')}
        />
        {props.statusMove?.slot}
      </div>
    ),
    TabIncident: Noop, TabCase: Noop, TabSubjects: Noop,
    TabIncidentTDC: Noop, TabCaseTDC: Noop, TabEvidence: Noop,
    TabBusinessFiles: Noop, TabStatistics: Noop, TabMedia: Noop, TabUyThac: Noop,
  };
});

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn((url: string) => {
      if (url.endsWith('/field-schema')) return Promise.resolve({ data: { data: null } });
      if (url.endsWith('/capabilities')) return Promise.resolve({ data: { data: { canEdit: true, governed: false, enabled: false } } });
      return Promise.resolve({ data: { success: true, data: [] } });
    }),
    post: vi.fn(() => Promise.resolve({ data: { success: true, data: { id: 'case-new', status: 'DANG_DIEU_TRA', updatedAt: '2026-12-01T00:00:00Z' } } })),
    put: vi.fn(() => Promise.resolve({ data: { success: true, data: { id: 'case-new', updatedAt: '2026-12-02T00:00:00Z' } } })),
  },
  authApi: { me: vi.fn() },
}));
vi.mock('@/features/document-numbers/api', () => ({
  documentNumbersApi: { draft: vi.fn().mockResolvedValue({ previewNumber: 'HS-2026-00001' }) },
}));

beforeEach(() => {
  vi.spyOn(window, 'alert').mockImplementation(() => {});
  // The export popup the save opens has nothing to list here.
  vi.spyOn(exportApi, 'listExportTemplates').mockResolvedValue([]);
});

describe('CaseFormPage create: after the first save the page is a saved case (M-6)', () => {
  it('hands the stay-move to the select once the case is made, and not before', async () => {
    const { default: CaseFormPage } = await import('../index');
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/cases/new']}>
          <Routes>
            <Route path="/cases/new" element={<CaseFormPage />} />
            <Route path="/cases" element={<div>list</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByTestId('stub-fill');
    expect(screen.getByTestId('stub-stay-move')).toHaveTextContent('off');

    fireEvent.click(screen.getByTestId('stub-fill'));
    // "Lưu và xuất file": the page stays after the save.
    fireEvent.click(await screen.findByTestId('btn-save-caret'));
    fireEvent.click(screen.getByTestId('btn-save-item-export'));
    fireEvent.click(await screen.findByTestId('pre-save-confirm-btn'));
    await waitFor(() => expect(api.post).toHaveBeenCalled());

    await waitFor(() => expect(screen.getByTestId('stub-create-mode')).toHaveTextContent('false'));
    expect(screen.getByTestId('stub-stay-move')).toHaveTextContent('on');
    // The choice goes to the register's dialog on the case just made, and the status is not put on the form.
    fireEvent.click(screen.getByTestId('stub-choose-stay'));
    expect(await screen.findByTestId('btn-open-stay-dialog')).toBeInTheDocument();
  });
});
