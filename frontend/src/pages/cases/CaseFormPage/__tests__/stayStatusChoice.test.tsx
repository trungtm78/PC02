/**
 * The edit form of a case must not be able to send a move into or out of Tạm đình chỉ / Đình chỉ: the register owns the
 * decision cells (BR-21), so the server refuses such a status with STAY_REQUIRED_FIELD_MISSING and the form would be a
 * dead end. The options stay visible; choosing one hands over to the register dialog (case not taken over) or to the
 * governed legal actions (taken over), with a sentence before anything is asked, and what was typed is kept.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { stayCaseForm as T } from '@/locales/stayCaseForm.vi';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
  authApi: { me: vi.fn() },
}));
vi.mock('@/components/ProvinceWardSelect', () => ({ ProvinceWardSelect: () => null }));
vi.mock('@/features/document-numbers/api', () => ({
  documentNumbersApi: { draft: vi.fn().mockResolvedValue({ previewNumber: 'HS-2026-00001' }) },
}));

interface DialogProps {
  caseId: string;
  targetStatus: string;
  expectedUpdatedAt: string | null;
  onClose: () => void;
  onSaved?: (response: { success: boolean; data: Record<string, unknown> }) => void;
  onReload?: (newer: Record<string, unknown>) => void;
}
/** The dialog has its own specs (`StayCaseDialog.test.tsx`): here only what the form hands over and takes back. */
vi.mock('@/features/stay-register/components/StayCaseDialog', () => ({
  StayCaseDialog: (props: DialogProps) => (
    <div role="dialog" data-testid="stay-dialog" data-target={props.targetStatus} data-stamp={props.expectedUpdatedAt ?? ''}>
      <button
        type="button"
        data-testid="stub-dialog-saved"
        onClick={() =>
          props.onSaved?.({
            success: true,
            data: {
              id: props.caseId,
              status: props.targetStatus,
              updatedAt: '2026-12-14T09:00:00Z',
              soQuyetDinhTamDinhChi: '12/QĐ-TĐC',
              ngayTamDinhChi: '2026-12-10T00:00:00.000Z',
            },
          })
        }
      />
      <button type="button" data-testid="stub-dialog-reload" onClick={() => props.onReload?.({ id: props.caseId })} />
      <button type="button" data-testid="stub-dialog-close" onClick={props.onClose} />
    </div>
  ),
}));

const stored = (status: string) => ({
  id: 'case-1',
  name: 'Vụ án test',
  caseProvenance: 'DIRECT_DISCOVERY',
  investigatorId: 'u1',
  updatedAt: '2026-12-01T00:00:00Z',
  metadata: { receiveDate: '2026-06-01' },
  status,
});

function serve(status: string, capabilities: Record<string, unknown>) {
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url.endsWith('/field-schema')) return Promise.resolve({ data: { data: null } });
    if (url.endsWith('/capabilities')) return Promise.resolve({ data: { data: { canEdit: true, ...capabilities } } });
    if (url === '/cases/case-1') return Promise.resolve({ data: { data: stored(status) } });
    return Promise.resolve({ data: { success: true, data: [] } });
  });
  vi.mocked(api.put).mockReset();
  vi.mocked(api.put).mockResolvedValue({ data: { success: true, data: { ...stored(status), updatedAt: '2026-12-02T00:00:00Z' } } });
}

async function renderEdit() {
  const { default: CaseFormPage } = await import('../index');
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/cases/case-1/edit']}>
        <Routes>
          <Route path="/cases/:id/edit" element={<CaseFormPage />} />
          <Route path="/cases" element={<div>list</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('btn-save')).toBeEnabled());
  const select = (await screen.findByLabelText('Trạng thái')) as HTMLSelectElement;
  await waitFor(() => expect(select.value).not.toBe(''));
  return select;
}

const choose = (select: HTMLSelectElement, value: string) => fireEvent.change(select, { target: { value } });
const sentBody = () => vi.mocked(api.put).mock.calls[0][1] as Record<string, unknown>;
const save = async () => {
  fireEvent.click(screen.getByTestId('btn-save'));
  await waitFor(() => expect(api.put).toHaveBeenCalled());
};

beforeEach(() => {
  vi.spyOn(window, 'alert').mockImplementation(() => {});
});

describe('CaseFormPage edit: a move into or out of Tạm đình chỉ / Đình chỉ', () => {
  it('says before the choice that these statuses are recorded by a decision, and keeps both options visible', async () => {
    serve('DANG_DIEU_TRA', { governed: false, enabled: false });
    const select = await renderEdit();
    expect(screen.getByTestId('status-stay-hint')).toHaveTextContent(T.hint);
    const values = within(select).getAllByRole('option').map((o) => (o as HTMLOptionElement).value);
    expect(values).toEqual(expect.arrayContaining(['TAM_DINH_CHI', 'DINH_CHI']));
  });

  it('does not put the chosen stay status on the form and never posts it (a save sends the saved status)', async () => {
    serve('DANG_DIEU_TRA', { governed: false, enabled: false });
    const select = await renderEdit();
    choose(select, 'TAM_DINH_CHI');
    expect(select.value).toBe('DANG_DIEU_TRA');
    expect(screen.getByTestId('status-stay-notice')).toHaveTextContent(T.notice.chosen('Đang điều tra', 'Tạm đình chỉ'));
    await save();
    expect(sentBody().status).toBe('DANG_DIEU_TRA');
  });

  it('hands a case not taken over to the register dialog on the saved stamp, and keeps what was typed', async () => {
    serve('DANG_DIEU_TRA', { governed: false, enabled: false });
    const select = await renderEdit();
    fireEvent.change(screen.getByTestId('input-case-title'), { target: { value: 'Tiêu đề đang gõ dở' } });
    choose(select, 'DINH_CHI');
    const notice = screen.getByTestId('status-stay-notice');
    expect(notice).toHaveTextContent(T.notice.dialog);
    expect(screen.queryByTestId('link-open-stay-route')).toBeNull();
    fireEvent.click(screen.getByTestId('btn-open-stay-dialog'));
    const dialog = screen.getByTestId('stay-dialog');
    expect(dialog).toHaveAttribute('data-target', 'DINH_CHI');
    expect(dialog).toHaveAttribute('data-stamp', '2026-12-01T00:00:00Z');
    expect(screen.getByTestId('input-case-title')).toHaveValue('Tiêu đề đang gõ dở');
  });

  it('after the dialog records the move the form follows the case, keeps the typed text and saves without a move', async () => {
    serve('DANG_DIEU_TRA', { governed: false, enabled: false });
    const select = await renderEdit();
    fireEvent.change(screen.getByTestId('input-case-title'), { target: { value: 'Tiêu đề đang gõ dở' } });
    choose(select, 'TAM_DINH_CHI');
    fireEvent.click(screen.getByTestId('btn-open-stay-dialog'));
    fireEvent.click(screen.getByTestId('stub-dialog-saved'));
    expect(select.value).toBe('TAM_DINH_CHI');
    expect(screen.queryByTestId('status-stay-notice')).toBeNull();
    expect(screen.getByTestId('input-case-title')).toHaveValue('Tiêu đề đang gõ dở');
    await save();
    const body = sentBody();
    expect(body.status).toBe('TAM_DINH_CHI');
    expect(body.name).toBe('Tiêu đề đang gõ dở');
    expect(body.expectedUpdatedAt).toBe('2026-12-14T09:00:00Z');
    expect(body).not.toHaveProperty('soQuyetDinhTamDinhChi');
  });

  it('keeps its old stamp when the dialog had to read the case again, so a later save cannot overwrite another edit', async () => {
    serve('DANG_DIEU_TRA', { governed: false, enabled: false });
    const select = await renderEdit();
    choose(select, 'TAM_DINH_CHI');
    fireEvent.click(screen.getByTestId('btn-open-stay-dialog'));
    fireEvent.click(screen.getByTestId('stub-dialog-reload'));
    fireEvent.click(screen.getByTestId('stub-dialog-saved'));
    await save();
    expect(sentBody().expectedUpdatedAt).toBe('2026-12-01T00:00:00Z');
  });

  it('a case leaving Tạm đình chỉ goes the same way (restoration), and the form keeps the saved status', async () => {
    serve('TAM_DINH_CHI', { governed: false, enabled: false });
    const select = await renderEdit();
    choose(select, 'DANG_DIEU_TRA');
    expect(select.value).toBe('TAM_DINH_CHI');
    expect(screen.getByTestId('status-stay-notice')).toHaveTextContent(T.notice.chosen('Tạm đình chỉ', 'Đang điều tra'));
    fireEvent.click(screen.getByTestId('btn-open-stay-dialog'));
    expect(screen.getByTestId('stay-dialog')).toHaveAttribute('data-target', 'DANG_DIEU_TRA');
    await save();
    expect(sentBody().status).toBe('TAM_DINH_CHI');
  });

  it('sends a taken-over case to its governed legal actions in a new tab, with no dialog', async () => {
    serve('DANG_DIEU_TRA', { governed: true, enabled: true });
    const select = await renderEdit();
    choose(select, 'TAM_DINH_CHI');
    const link = screen.getByTestId('link-open-stay-route');
    expect(link).toHaveAttribute('href', '/cases/case-1/governance?tab=legal');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByTestId('status-stay-notice')).toHaveTextContent(T.notice.legal);
    expect(screen.queryByTestId('btn-open-stay-dialog')).toBeNull();
    expect(screen.queryByTestId('stay-dialog')).toBeNull();
  });

  it('assumes neither path while the taken-over state is unknown: says so and links to the detail page', async () => {
    serve('DANG_DIEU_TRA', { enabled: false });
    const select = await renderEdit();
    choose(select, 'TAM_DINH_CHI');
    expect(screen.getByTestId('status-stay-notice')).toHaveTextContent(T.notice.unknown);
    expect(screen.getByTestId('link-open-stay-route')).toHaveAttribute('href', '/cases/case-1');
    expect(screen.queryByTestId('btn-open-stay-dialog')).toBeNull();
  });

  it('lets the person drop the choice and keep the saved status', async () => {
    serve('DANG_DIEU_TRA', { governed: false, enabled: false });
    const select = await renderEdit();
    choose(select, 'TAM_DINH_CHI');
    fireEvent.click(screen.getByTestId('btn-dismiss-stay-choice'));
    expect(screen.queryByTestId('status-stay-notice')).toBeNull();
    expect(select.value).toBe('DANG_DIEU_TRA');
  });

  it('still takes an ordinary status change on the form and posts it', async () => {
    serve('DANG_DIEU_TRA', { governed: false, enabled: false });
    const select = await renderEdit();
    choose(select, 'TAM_DINH_CHI');
    choose(select, 'DA_KET_LUAN');
    expect(select.value).toBe('DA_KET_LUAN');
    expect(screen.queryByTestId('status-stay-notice')).toBeNull();
    await save();
    expect(sentBody().status).toBe('DA_KET_LUAN');
  });
});
