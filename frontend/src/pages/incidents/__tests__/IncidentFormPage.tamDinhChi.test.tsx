import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { authStore, type AuthUser } from '@/stores/auth.store';
import { api } from '@/lib/api';
import { FeatureFlagsContext } from '@/lib/features/featureFlagsContextObject';

/**
 * The incident form and the suspension register (L1, M-01): the "Tạm đình chỉ" button opens S-10 with what the incident
 * holds (AC-23); a suspended incident carries the band "Đang tạm đình chỉ, bản ghi sổ TDC-…" leading to that very
 * entry, for a reader of the register with the switch on, and nothing for anybody else (AC-24, BR-39).
 */
vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() },
  authApi: { me: vi.fn() },
}));

vi.mock('@/features/document-numbers/api', () => ({
  documentNumbersApi: {
    draft: vi.fn().mockResolvedValue({ previewNumber: 'VV-2026-00001', isDraft: true, templateId: 'tmpl-1' }),
  },
}));

Element.prototype.scrollIntoView = vi.fn();

const VERIFYING = {
  id: 'inc-1',
  code: '2026-00042',
  name: 'Vụ việc đang xác minh',
  status: 'DANG_XAC_MINH',
  intakeStage: 'DA_NHAN',
  quyenGhi: true,
  updatedAt: '2026-12-10T01:00:00.000Z',
  ngayTiepNhanNguonTin: '2026-02-02T00:00:00.000Z',
  ngayXayRa: '2026-01-20T00:00:00.000Z',
  capDoToiPham: 'NGHIEM_TRONG',
  assignedTeamId: 'team-1',
  investigatorId: 'u-cb1',
  investigator: { id: 'u-cb1', firstName: 'Văn Một', lastName: 'Nguyễn', username: 'cb1' },
  metadata: {},
};
const SUSPENDED = { ...VERIFYING, status: 'TAM_DINH_CHI', updatedAt: '2026-12-11T02:00:00.000Z' };

const ENTRY = { id: 'e-7', code: 'TDC-2026-00007', status: 'ACTIVE' };
const ENDED = { id: 'e-3', code: 'TDC-2025-00003', status: 'RESTORED' };

const READER = ['read:Incident', 'edit:Incident', 'read:SuspensionEntry'];
const NOT_READER = ['read:Incident', 'edit:Incident'];

const profile = (permissions: string[]): AuthUser => ({
  id: 'u-cb1',
  email: 'cb1@example.test',
  username: 'cb1',
  firstName: 'Văn Một',
  lastName: 'Nguyễn',
  role: 'OFFICER',
  canDispatch: false,
  teams: [{ teamId: 'team-1', teamName: 'Tổ 1', isLeader: false }],
  primaryTeam: { teamId: 'team-1', teamName: 'Tổ 1' },
  permissions,
});

/** The incident as the server holds it now: `served.row` changes when a suspension is saved. */
const served: { row: Record<string, unknown> } = { row: VERIFYING };

function serve(row: Record<string, unknown>) {
  served.row = row;
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/incidents/inc-1') return Promise.resolve({ data: { success: true, data: served.row } });
    if (url === '/teams/options') return Promise.resolve({ data: [{ id: 'team-1', name: 'Tổ 1' }] });
    if (url === '/stay-register/entries')
      return Promise.resolve({ data: { items: [ENDED, ENTRY], total: 2, page: 1, pageSize: 20 } });
    return Promise.resolve({ data: { success: true, data: [] } });
  });
}

const registerCalls = () => vi.mocked(api.get).mock.calls.filter(([url]) => url === '/stay-register/entries');
const incidentCalls = () => vi.mocked(api.get).mock.calls.filter(([url]) => url === '/incidents/inc-1');

async function renderForm({ permissions = READER, switchOn = true } = {}) {
  authStore.setProfile(profile(permissions));
  const { IncidentFormPage } = await import('../IncidentFormPage');
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const switches = new Map([
    [
      'stay-register',
      { key: 'stay-register', label: 'Sổ', description: null, enabled: switchOn, domain: null, rolloutPct: 100 },
    ],
  ]);
  await act(async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <FeatureFlagsContext.Provider value={{ flags: switches, isLoading: false, error: null, refresh: vi.fn() }}>
          <MemoryRouter initialEntries={['/vu-viec/inc-1']}>
            <Routes>
              <Route path="/vu-viec/:id" element={<IncidentFormPage />} />
              <Route path="/so-tam-dinh-chi/:id" element={<div data-testid="entry-page" />} />
            </Routes>
          </MemoryRouter>
        </FeatureFlagsContext.Provider>
      </QueryClientProvider>,
    );
    await Promise.resolve();
  });
  await screen.findByTestId('incident-current-status');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T02:00:00.000Z'));
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  authStore.clearTokens();
});

describe('IncidentFormPage: "Tạm đình chỉ" opens S-10 (L1, AC-23)', () => {
  it('suspends from the form: prefilled dialog, the code in the notice, the band once the notice is closed', async () => {
    serve(VERIFYING);
    vi.mocked(api.patch).mockImplementation(() => {
      served.row = SUSPENDED;
      return Promise.resolve({
        data: { success: true, data: SUSPENDED, stayEntry: { id: 'e-7', code: 'TDC-2026-00007' } },
      });
    });
    await renderForm();
    expect(screen.queryByTestId('register-link-banner')).toBeNull();

    fireEvent.click(screen.getByTestId('btn-suspend-incident'));
    await screen.findByTestId('suspend-decision-number');
    // The form's read, then the dialog's own.
    expect(incidentCalls()).toHaveLength(2);
    expect(screen.getByTestId('suspend-severity-trigger')).toHaveTextContent('Nghiêm trọng');
    expect((screen.getByTestId('suspend-occurred-on') as HTMLInputElement).value).toBe('2026-01-20');
    expect(screen.getByTestId('suspend-custody-officer-trigger')).toHaveTextContent('Nguyễn Văn Một');

    fireEvent.change(screen.getByTestId('suspend-decision-number'), { target: { value: '150/QĐ-TĐC' } });
    fireEvent.change(screen.getByTestId('suspend-decision-date'), { target: { value: '2026-12-10' } });
    fireEvent.click(screen.getByTestId('suspend-reasons-trigger'));
    fireEvent.click(await screen.findByTestId('suspend-reasons-option-CHUA_CO_KET_QUA_GIAM_DINH'));
    fireEvent.change(screen.getByTestId('suspend-basis-clause'), { target: { value: 'Điều 148 BLTTHS' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-suspend-save'));
    });

    expect(api.patch).toHaveBeenCalledWith(
      '/incidents/inc-1/status',
      expect.objectContaining({ status: 'TAM_DINH_CHI', expectedUpdatedAt: '2026-12-10T01:00:00.000Z' }),
    );
    expect(await screen.findByTestId('suspend-done')).toHaveTextContent('Đã tạm đình chỉ, mã sổ TDC-2026-00007');
    // The form is not read again under the open notice.
    expect(incidentCalls()).toHaveLength(2);

    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-suspend-close'));
    });
    await waitFor(() => expect(incidentCalls()).toHaveLength(3));
    const band = await screen.findByTestId('register-link-banner');
    expect(band).toHaveTextContent('Đang tạm đình chỉ, bản ghi sổ TDC-2026-00007');
    expect(screen.getByTestId('incident-current-status')).toHaveTextContent('Tạm đình chỉ');
    expect(screen.queryByTestId('btn-suspend-incident')).toBeNull();
  });

  it('cancelling the dialog reads nothing again and changes nothing', async () => {
    serve(VERIFYING);
    await renderForm();
    fireEvent.click(screen.getByTestId('btn-suspend-incident'));
    await screen.findByTestId('suspend-decision-number');
    fireEvent.click(screen.getByTestId('btn-suspend-cancel'));
    expect(screen.queryByTestId('suspend-incident-dialog')).toBeNull();
    // The form's read and the dialog's: nothing read again after the cancel.
    expect(incidentCalls()).toHaveLength(2);
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('no button for a person who may not edit incidents', async () => {
    serve(VERIFYING);
    await renderForm({ permissions: ['read:Incident'] });
    expect(screen.queryByTestId('btn-suspend-incident')).toBeNull();
  });

  it('no button where the incident is out of the person\'s reach of writing', async () => {
    serve({ ...VERIFYING, quyenGhi: false });
    await renderForm();
    expect(screen.queryByTestId('btn-suspend-incident')).toBeNull();
  });

  it('a record that does not say whether it is writable keeps the button (as before: the server decides)', async () => {
    const unsaid: Record<string, unknown> = { ...VERIFYING };
    delete unsaid.quyenGhi;
    serve(unsaid);
    await renderForm();
    expect(screen.getByTestId('btn-suspend-incident')).toBeInTheDocument();
  });

  it('no button on a status that cannot go to Tạm đình chỉ (still being received)', async () => {
    serve({ ...VERIFYING, status: 'TIEP_NHAN' });
    await renderForm();
    expect(screen.queryByTestId('btn-suspend-incident')).toBeNull();
  });
});

describe('IncidentFormPage: the band to the register on a suspended incident (AC-24, BR-39)', () => {
  it('a reader of the register, switch on: the band names the ACTIVE entry and opens it', async () => {
    serve(SUSPENDED);
    await renderForm();
    const band = await screen.findByTestId('register-link-banner');
    expect(band).toHaveTextContent('Đang tạm đình chỉ, bản ghi sổ TDC-2026-00007');
    expect(band).toHaveAttribute('href', '/so-tam-dinh-chi/e-7');
    expect(registerCalls()[0][1]).toEqual({
      params: { register: 'SUSPENSION', recordKind: 'INCIDENT', incidentId: 'inc-1' },
    });
    // An incident already suspended has no "Tạm đình chỉ" button (SDC-03-08).
    expect(screen.queryByTestId('btn-suspend-incident')).toBeNull();
    fireEvent.click(band);
    expect(await screen.findByTestId('entry-page')).toBeInTheDocument();
  });

  it('no read permission of the register: no band, and the register is never asked', async () => {
    serve(SUSPENDED);
    await renderForm({ permissions: NOT_READER });
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId('register-link-banner')).toBeNull();
    expect(registerCalls()).toHaveLength(0);
  });

  it('the switch off: no band either, the register never asked', async () => {
    serve(SUSPENDED);
    await renderForm({ switchOn: false });
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId('register-link-banner')).toBeNull();
    expect(registerCalls()).toHaveLength(0);
  });

  it('an incident that is not suspended asks the register nothing', async () => {
    serve(VERIFYING);
    await renderForm();
    expect(registerCalls()).toHaveLength(0);
  });

  it('a failed read of the register is said, not shown as "no entry"', async () => {
    serve(SUSPENDED);
    const usual = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation((url: string, ...rest: unknown[]) =>
      url === '/stay-register/entries' ? Promise.reject(new Error('down')) : usual(url, ...(rest as [])),
    );
    await renderForm();
    expect(await screen.findByTestId('register-link-failed')).toBeInTheDocument();
    expect(screen.queryByTestId('register-link-banner')).toBeNull();
  });
});
