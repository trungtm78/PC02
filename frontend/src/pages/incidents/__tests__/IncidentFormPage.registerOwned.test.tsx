import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { authStore, type AuthUser } from '@/stores/auth.store';
import { api } from '@/lib/api';
import { FeatureFlagsContext } from '@/lib/features/featureFlagsContextObject';
import { stayRegisterOwned as L } from '@/locales/stayRegisterOwned.vi';
import { INCIDENT_REGISTER_OWNED_FIELDS } from '@/features/stay-register/registerOwnedFields';

/**
 * AC-R06, BR-21: the cells of the incident form that the suspension register writes are read-only, link to the entry
 * of the register (permission + switch), and never travel in the save; the cells beside them save as before.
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
window.scrollTo = vi.fn();

const HELD: Record<string, unknown> = {
  id: 'inc-1',
  code: '2026-00042',
  name: 'Vụ việc tạm đình chỉ',
  status: 'TAM_DINH_CHI',
  intakeStage: 'DA_NHAN',
  quyenGhi: true,
  updatedAt: '2026-12-10T01:00:00.000Z',
  ngayTiepNhanNguonTin: '2026-02-02T00:00:00.000Z',
  ngayXayRa: '2026-01-20T00:00:00.000Z',
  capDoToiPham: 'NGHIEM_TRONG',
  assignedTeamId: 'team-1',
  investigatorId: 'u-cb1',
  soQuyetDinhTamDinhChiVV: '150/QĐ-TĐC',
  ngayTamDinhChiVV: '2026-12-01T00:00:00.000Z',
  canCuTamDinhChi: 'Điều 148 BLTTHS',
  lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
  lyDoTamDinhChiText: 'Chờ giám định bổ sung',
  ngayHetThoiHieuVV: '2031-12-01T00:00:00.000Z',
  soQuyetDinhPhucHoiVV: null,
  ngayPhucHoiVV: null,
  tienDoKhacPhucTDC: 'Chờ kết quả giám định',
  metadata: {},
};

const ENTRY = {
  id: 'e-1',
  code: 'TDC-2026-0001',
  register: 'SUSPENSION',
  status: 'ACTIVE',
  createdAt: '2026-12-01T00:00:00.000Z',
};

const profile = (permissions: string[]): AuthUser => ({
  id: 'u-cb1',
  email: 'cb1@example.test',
  username: 'cb1',
  firstName: 'Văn Một',
  lastName: 'Nguyễn',
  role: 'OFFICER',
  canDispatch: true,
  teams: [{ teamId: 'team-1', teamName: 'Tổ 1', isLeader: false }],
  primaryTeam: { teamId: 'team-1', teamName: 'Tổ 1' },
  permissions,
});

const flagOf = (key: string, enabled: boolean) =>
  [key, { key, label: key, description: null, enabled, domain: null, rolloutPct: 100 }] as const;

function serve() {
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/incidents/inc-1') return Promise.resolve({ data: { success: true, data: HELD } });
    if (url === '/stay-register/entries')
      return Promise.resolve({ data: { items: [ENTRY], total: 1, page: 1, pageSize: 20 } });
    return Promise.resolve({ data: { success: true, data: [] } });
  });
  vi.mocked(api.post).mockResolvedValue({ data: [] });
  vi.mocked(api.put).mockResolvedValue({ data: { data: { id: 'inc-1', updatedAt: '2026-12-11T00:00:00.000Z' } } });
}

async function renderForm(permissions: string[], switchedOn = true) {
  authStore.setProfile(profile(permissions));
  const { IncidentFormPage } = await import('../IncidentFormPage');
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const flags = new Map([flagOf('stay-register', switchedOn)]);
  await act(async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <FeatureFlagsContext.Provider value={{ flags, isLoading: false, error: null, refresh: vi.fn() }}>
          <MemoryRouter initialEntries={['/vu-viec/inc-1/edit']}>
            <Routes>
              <Route path="/vu-viec/:id/edit" element={<IncidentFormPage />} />
              <Route path="/vu-viec" element={<div>list</div>} />
            </Routes>
          </MemoryRouter>
        </FeatureFlagsContext.Provider>
      </QueryClientProvider>,
    );
    await Promise.resolve();
  });
  await screen.findByTestId('incident-current-status');
  fireEvent.click(screen.getByTestId('tab-nut-incident-tdc'));
}

const BASE_PERMISSIONS = ['read:Incident', 'edit:Incident'];

describe('IncidentFormPage: the cells of the suspension register', () => {
  beforeEach(() => {
    serve();
  });
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('draws the cells the register writes read-only, with what the incident holds', async () => {
    await renderForm(BASE_PERMISSIONS);
    expect((await screen.findByTestId('field-soQuyetDinhTamDinhChiVV')).tagName).toBe('DIV');
    expect(screen.getByTestId('field-soQuyetDinhTamDinhChiVV')).toHaveTextContent('150/QĐ-TĐC');
    expect(screen.getByTestId('field-canCuTamDinhChi')).toHaveTextContent('Điều 148 BLTTHS');
    expect(screen.getByTestId('field-ngayHetThoiHieuVV')).toHaveTextContent('01/12/2031');
    expect(screen.getByTestId('field-lyDoTamDinhChiVuViec')).toHaveTextContent('Chưa có kết quả giám định');
    for (const field of INCIDENT_REGISTER_OWNED_FIELDS) {
      const bound = document.querySelector(`[data-testid="field-${field}"]`);
      if (bound) expect(bound.getAttribute('aria-readonly'), field).toBe('true');
    }
  });

  it('the free-text note on the reason is read-only too: what were typed there would be dropped on saving', async () => {
    await renderForm(BASE_PERMISSIONS);
    fireEvent.click(screen.getByTestId('tab-nut-info'));
    // The section of a record already suspended may be open already: it is opened only when its cells are not drawn.
    if (!screen.queryByText('Lý do tạm đình chỉ (ghi chú thêm)'))
      fireEvent.click(within(screen.getByTestId('section-tam-dinh-chi')).getAllByRole('button')[0]);
    const note = await screen.findByTestId('field-lyDoTamDinhChi');
    expect(note.tagName).toBe('DIV');
    expect(note).toHaveAttribute('aria-readonly', 'true');
    expect(note).toHaveTextContent('Chờ giám định bổ sung');
  });

  it('links to the entry of the register for a reader of it with the switch on', async () => {
    await renderForm([...BASE_PERMISSIONS, 'read:SuspensionEntry']);
    const link = await screen.findByTestId('register-owned-link');
    expect(link).toHaveAttribute('href', '/so-tam-dinh-chi/e-1');
    expect(link).toHaveTextContent(L.notice.openEntry('TDC-2026-0001'));
  });

  it.each([
    ['without the permission', BASE_PERMISSIONS, true],
    ['with the switch off', [...BASE_PERMISSIONS, 'read:SuspensionEntry'], false],
  ] as const)('draws the note but no link %s', async (_name, permissions, switchedOn) => {
    await renderForm([...permissions], switchedOn);
    expect(await screen.findByTestId('register-owned-notice')).toHaveTextContent(L.notice.text);
    expect(screen.queryByTestId('register-owned-link')).toBeNull();
    expect(vi.mocked(api.get).mock.calls.some(([url]) => url === '/stay-register/entries')).toBe(false);
  });

  it('saves the cells beside them and sends none of the cells the register writes', async () => {
    await renderForm(BASE_PERMISSIONS);
    const progress = (await screen.findByTestId('field-tienDoKhacPhucTDC')) as HTMLInputElement;
    fireEvent.change(progress, { target: { value: 'Đã có kết quả giám định' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-save'));
    });
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const [url, body] = vi.mocked(api.put).mock.calls[0] as [string, Record<string, unknown>];
    expect(url).toBe('/incidents/inc-1');
    expect(body).toMatchObject({ tienDoKhacPhucTDC: 'Đã có kết quả giám định' });
    for (const column of [
      'soQuyetDinhTamDinhChiVV',
      'ngayTamDinhChiVV',
      'canCuTamDinhChi',
      'lyDoTamDinhChiVuViec',
      'lyDoTamDinhChi',
      'ngayHetThoiHieuVV',
      'soQuyetDinhPhucHoiVV',
      'ngayPhucHoiVV',
    ])
      expect(Object.keys(body), column).not.toContain(column);
  });
});
