import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { api } from '@/lib/api';
import { authStore, type AuthUser } from '@/stores/auth.store';
import { FeatureFlagsContext } from '@/lib/features/featureFlagsContextObject';
import type { FeatureFlag } from '@/lib/features/types';
import { SuspendIncidentDialog } from '../components/SuspendIncidentDialog';

/**
 * S-10 (L1): the dialog that suspends an incident. AC-23: what the incident has is filled in, the custody defaults to
 * the team holding the incident and its investigator, the decision and the basis are required next to their cells.
 * AC-24: the notice names the register code; the link to the entry only for a reader of the register with the switch
 * on (BR-39). AC-25: an incident that already has an active entry is led to it; a changed incident is a 409.
 */
vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), patch: vi.fn() },
}));

// The type-to-search boxes scroll their highlighted row into view; jsdom has no such method.
Element.prototype.scrollIntoView = vi.fn();

const INCIDENT = {
  id: 'inc-1',
  code: '2026-00042',
  status: 'DANG_XAC_MINH',
  updatedAt: '2026-12-10T01:00:00.000Z',
  ngayTiepNhanNguonTin: '2026-02-02T00:00:00.000Z',
  ngayXayRa: '2026-01-20T00:00:00.000Z',
  capDoToiPham: 'NGHIEM_TRONG',
  assignedTeamId: 'team-1',
  investigator: { id: 'u-cb1', firstName: 'Văn Một', lastName: 'Nguyễn', username: 'cb1' },
};

const SUSPENDED = {
  success: true,
  data: { ...INCIDENT, status: 'TAM_DINH_CHI', updatedAt: '2026-12-11T02:00:00.000Z' },
  stayEntry: { id: 'e-7', code: 'TDC-2026-00007', previousManualLimitation: null, previousRecordLimitation: null },
};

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

const READER = ['read:Incident', 'edit:Incident', 'read:SuspensionEntry'];
const NOT_READER = ['read:Incident', 'edit:Incident'];

const flags = (enabled: boolean): FeatureFlag[] => [
  { key: 'stay-register', label: 'Sổ', description: null, enabled, domain: null, rolloutPct: 100 },
];

const refusal = (status: number, code: string, details: Record<string, unknown>[] = []) =>
  Object.assign(new Error(code), {
    isAxiosError: true,
    response: { status, data: { success: false, error: { code, message: code, details } } },
  });

function serveIncident(incident: Record<string, unknown> = INCIDENT) {
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/incidents/inc-1') return Promise.resolve({ data: { success: true, data: incident } });
    if (url === '/teams/options') return Promise.resolve({ data: [{ id: 'team-1', name: 'Tổ 1' }] });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
}

interface Options {
  permissions?: string[];
  switchOn?: boolean;
  onSuspended?: () => void;
  onClose?: () => void;
  expectedUpdatedAt?: string;
}

function renderDialog({
  permissions = READER,
  switchOn = true,
  onSuspended = vi.fn(),
  onClose = vi.fn(),
  expectedUpdatedAt = '2026-12-10T01:00:00.000Z',
}: Options = {}) {
  authStore.setProfile(profile(permissions));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const flagMap = new Map(flags(switchOn).map((f) => [f.key, f]));
  const wrap = (ui: ReactNode) => (
    <QueryClientProvider client={queryClient}>
      <FeatureFlagsContext.Provider value={{ flags: flagMap, isLoading: false, error: null, refresh: vi.fn() }}>
        <MemoryRouter initialEntries={['/vu-viec']}>
          <Routes>
            <Route path="/vu-viec" element={ui} />
            <Route path="/so-tam-dinh-chi/:id" element={<div data-testid="entry-page" />} />
          </Routes>
        </MemoryRouter>
      </FeatureFlagsContext.Provider>
    </QueryClientProvider>
  );
  render(
    wrap(
      <SuspendIncidentDialog
        incidentId="inc-1"
        expectedUpdatedAt={expectedUpdatedAt}
        onClose={onClose}
        onSuspended={onSuspended}
      />,
    ),
  );
  return { onSuspended, onClose };
}

const loaded = () => screen.findByTestId('suspend-decision-number');

async function fillValid() {
  await loaded();
  fireEvent.change(screen.getByTestId('suspend-decision-number'), { target: { value: ' 150/QĐ-TĐC ' } });
  fireEvent.change(screen.getByTestId('suspend-decision-date'), { target: { value: '2026-12-10' } });
  fireEvent.click(screen.getByTestId('suspend-reasons-trigger'));
  fireEvent.click(await screen.findByTestId('suspend-reasons-option-CHUA_CO_KET_QUA_GIAM_DINH'));
  fireEvent.change(screen.getByTestId('suspend-basis-clause'), { target: { value: 'điểm a khoản 1 Điều 148 BLTTHS' } });
}

const save = () =>
  act(async () => {
    fireEvent.click(screen.getByTestId('btn-suspend-save'));
  });

beforeEach(() => {
  // "Today" in Việt Nam is 11/12/2026 (the clock of the locked scenarios).
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T02:00:00.000Z'));
  serveIncident();
  vi.mocked(api.patch).mockResolvedValue({ data: SUSPENDED });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  authStore.clearTokens();
});

describe('SuspendIncidentDialog: what is filled in before anything is typed (AC-23)', () => {
  it('shows the class and the offence date of the incident, the team holding it and its investigator', async () => {
    renderDialog();
    await loaded();
    expect(screen.getByTestId('suspend-severity')).toHaveTextContent('Nghiêm trọng');
    expect(screen.getByTestId('suspend-occurred-on')).toHaveTextContent('20/01/2026');
    await waitFor(() => expect(screen.getByTestId('suspend-custody-team')).toHaveTextContent('Tổ 1'));
    expect(screen.getByTestId('suspend-custody-officer')).toHaveTextContent('Nguyễn Văn Một');
  });

  it('leaves the decision empty and marked required; never inherits an earlier decision of the incident', async () => {
    serveIncident({
      ...INCIDENT,
      soQuyetDinhTamDinhChiVV: '12/QĐ-CŨ',
      ngayTamDinhChiVV: '2025-05-05T00:00:00.000Z',
      lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
      canCuTamDinhChi: 'căn cứ cũ',
    });
    renderDialog();
    const number = (await loaded()) as HTMLInputElement;
    const date = screen.getByTestId('suspend-decision-date') as HTMLInputElement;
    expect(number.value).toBe('');
    expect(date.value).toBe('');
    expect((screen.getByTestId('suspend-basis-clause') as HTMLInputElement).value).toBe('');
    expect(screen.queryByTestId('suspend-reasons-chip-CHUA_CO_KET_QUA_GIAM_DINH')).toBeNull();
    for (const required of [number, date, screen.getByTestId('suspend-basis-clause')]) {
      expect(required).toHaveAttribute('aria-required', 'true');
    }
  });

  it('says what is missing on the incident instead of a blank cell', async () => {
    serveIncident({ ...INCIDENT, ngayXayRa: null, capDoToiPham: null, assignedTeamId: null, investigator: null });
    renderDialog();
    await loaded();
    expect(screen.getByTestId('suspend-severity')).toHaveTextContent('Chưa có');
    expect(screen.getByTestId('suspend-occurred-on')).toHaveTextContent('Chưa có');
    expect(screen.getByTestId('suspend-custody-team')).toHaveTextContent('Vụ việc chưa giao tổ');
    expect(screen.getByTestId('suspend-custody-officer')).toHaveTextContent('Vụ việc chưa phân công điều tra viên');
  });

  it('names the team as "the team holding the incident" when the list of teams cannot be read', async () => {
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/incidents/inc-1'
        ? Promise.resolve({ data: { success: true, data: INCIDENT } })
        : Promise.reject(refusal(403, 'FORBIDDEN')),
    );
    renderDialog();
    await loaded();
    await waitFor(() => expect(screen.getByTestId('suspend-custody-team')).toHaveTextContent('Tổ đang giữ Vụ việc'));
  });

  it('a failed read of the incident is said, with a retry, and nothing can be saved', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(refusal(500, 'BOOM'));
    renderDialog();
    expect(await screen.findByTestId('suspend-load-failed')).toBeInTheDocument();
    expect(screen.queryByTestId('btn-suspend-save')).toBeNull();
    serveIncident();
    fireEvent.click(screen.getByTestId('btn-suspend-retry'));
    expect(await loaded()).toBeInTheDocument();
  });
});

describe('SuspendIncidentDialog: a cell left wrong is refused next to it, nothing sent (AC-23, SDC-03-05)', () => {
  it('the number, the date, the reason and the basis are each required, next to their own cell', async () => {
    renderDialog();
    await loaded();
    await save();
    expect(screen.getByTestId('suspend-decision-number-error')).toHaveTextContent('Bắt buộc nhập ô này.');
    expect(screen.getByTestId('suspend-decision-date-error')).toHaveTextContent('Bắt buộc nhập ô này.');
    expect(within(screen.getByTestId('suspend-reasons-field')).getByText('Chọn ít nhất một lý do.')).toBeInTheDocument();
    expect(screen.getByTestId('suspend-basis-clause-error')).toHaveTextContent('Bắt buộc nhập ô này.');
    expect(api.patch).not.toHaveBeenCalled();
    expect(screen.getByTestId('suspend-incident-dialog')).toBeInTheDocument();
  });

  it('only the basis left empty: the basis alone is refused, the other cells keep what was typed', async () => {
    renderDialog();
    await fillValid();
    fireEvent.change(screen.getByTestId('suspend-basis-clause'), { target: { value: '   ' } });
    await save();
    expect(screen.getByTestId('suspend-basis-clause-error')).toBeInTheDocument();
    expect(screen.queryByTestId('suspend-decision-number-error')).toBeNull();
    expect((screen.getByTestId('suspend-decision-number') as HTMLInputElement).value).toBe(' 150/QĐ-TĐC ');
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('a decision dated tomorrow is refused as in the future', async () => {
    renderDialog();
    await fillValid();
    fireEvent.change(screen.getByTestId('suspend-decision-date'), { target: { value: '2026-12-12' } });
    await save();
    expect(screen.getByTestId('suspend-decision-date-error')).toHaveTextContent(
      'Ngày quyết định không được sau hôm nay.',
    );
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('a decision dated before the receipt of the incident is refused', async () => {
    renderDialog();
    await fillValid();
    fireEvent.change(screen.getByTestId('suspend-decision-date'), { target: { value: '2026-02-01' } });
    await save();
    expect(screen.getByTestId('suspend-decision-date-error')).toHaveTextContent(
      'Ngày quyết định không được trước ngày tiếp nhận.',
    );
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('a number longer than the register keeps (50) is refused before sending', async () => {
    renderDialog();
    await fillValid();
    fireEvent.change(screen.getByTestId('suspend-decision-number'), { target: { value: 'x'.repeat(51) } });
    await save();
    expect(screen.getByTestId('suspend-decision-number-error')).toHaveTextContent('dài quá 50 ký tự');
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('correcting a cell takes its refusal away', async () => {
    renderDialog();
    await loaded();
    await save();
    fireEvent.change(screen.getByTestId('suspend-decision-number'), { target: { value: '1/QĐ' } });
    expect(screen.queryByTestId('suspend-decision-number-error')).toBeNull();
    expect(screen.getByTestId('suspend-decision-date-error')).toBeInTheDocument();
  });
});

describe('SuspendIncidentDialog: saving (L1 step 3, AC-24)', () => {
  it('sends the status door the decision, the reasons, the basis and the stamp the person acted on', async () => {
    const { onSuspended } = renderDialog();
    await fillValid();
    fireEvent.change(screen.getByTestId('suspend-basis-content'), { target: { value: ' Chờ giám định ' } });
    fireEvent.change(screen.getByTestId('suspend-note'), { target: { value: 'ghi chú' } });
    await save();
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.patch).toHaveBeenCalledWith('/incidents/inc-1/status', {
      status: 'TAM_DINH_CHI',
      decisionNumber: '150/QĐ-TĐC',
      decisionDate: '2026-12-10',
      lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
      legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS',
      legalBasisContent: 'Chờ giám định',
      note: 'ghi chú',
      expectedUpdatedAt: '2026-12-10T01:00:00.000Z',
    });
    expect(onSuspended).toHaveBeenCalledTimes(1);
  });

  it('leaves out the optional cells left empty', async () => {
    renderDialog();
    await fillValid();
    await save();
    const body = vi.mocked(api.patch).mock.calls[0][1] as Record<string, unknown>;
    expect(body).not.toHaveProperty('legalBasisContent');
    expect(body).not.toHaveProperty('note');
    expect(body).not.toHaveProperty('canCu');
  });

  it('without a stamp from the opener, the stamp of the incident as the dialog read it is sent', async () => {
    authStore.setProfile(profile(READER));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SuspendIncidentDialog incidentId="inc-1" onClose={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await fillValid();
    await save();
    expect(api.patch).toHaveBeenCalledWith(
      '/incidents/inc-1/status',
      expect.objectContaining({ expectedUpdatedAt: '2026-12-10T01:00:00.000Z' }),
    );
  });

  it('a reader of the register, switch on: the notice names the code and links to the entry', async () => {
    renderDialog();
    await fillValid();
    await save();
    const done = await screen.findByTestId('suspend-done');
    expect(done).toHaveTextContent('Đã tạm đình chỉ, mã sổ TDC-2026-00007');
    const link = within(done).getByTestId('suspend-entry-link');
    expect(link).toHaveAttribute('href', '/so-tam-dinh-chi/e-7');
    fireEvent.click(link);
    expect(await screen.findByTestId('entry-page')).toBeInTheDocument();
  });

  it('no read permission of the register: the notice names the code, with no link (SDC-03-07)', async () => {
    renderDialog({ permissions: NOT_READER });
    await fillValid();
    await save();
    const done = await screen.findByTestId('suspend-done');
    expect(done).toHaveTextContent('Đã tạm đình chỉ, mã sổ TDC-2026-00007');
    expect(screen.queryByTestId('suspend-entry-link')).toBeNull();
  });

  it('the switch off: no link either, the suspension itself still done (BR-26, BR-39)', async () => {
    renderDialog({ switchOn: false });
    await fillValid();
    await save();
    expect(await screen.findByTestId('suspend-done')).toHaveTextContent('TDC-2026-00007');
    expect(screen.queryByTestId('suspend-entry-link')).toBeNull();
  });

  it('closing the notice closes the dialog', async () => {
    const { onClose } = renderDialog();
    await fillValid();
    await save();
    fireEvent.click(await screen.findByTestId('btn-suspend-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('cancel closes without sending anything', async () => {
    const { onClose } = renderDialog();
    await loaded();
    fireEvent.click(screen.getByTestId('btn-suspend-cancel'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('a second press while saving sends nothing more', async () => {
    let finish: (value: unknown) => void = () => undefined;
    vi.mocked(api.patch).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderDialog();
    await fillValid();
    await save();
    expect(screen.getByTestId('btn-suspend-save')).toBeDisabled();
    await save();
    expect(api.patch).toHaveBeenCalledTimes(1);
    await act(async () => finish({ data: SUSPENDED }));
    expect(await screen.findByTestId('suspend-done')).toBeInTheDocument();
  });
});

describe('SuspendIncidentDialog: what the server refuses (AC-25)', () => {
  const ALREADY = refusal(409, 'STAY_RECORD_ALREADY_IN_REGISTER', [{ entryId: 'e-1', code: 'TDC-2026-00001' }]);

  it('an incident that already has an active entry: refused, and the reader is led to that entry', async () => {
    vi.mocked(api.patch).mockRejectedValue(ALREADY);
    const { onSuspended } = renderDialog();
    await fillValid();
    await save();
    const failure = await screen.findByTestId('suspend-error');
    expect(failure).toHaveTextContent('Hồ sơ đã có một bản ghi đang hiệu lực trong sổ này.');
    expect(within(failure).getByTestId('suspend-existing-entry-link')).toHaveAttribute('href', '/so-tam-dinh-chi/e-1');
    expect(within(failure).getByTestId('suspend-existing-entry-link')).toHaveTextContent('TDC-2026-00001');
    expect(onSuspended).not.toHaveBeenCalled();
    expect(screen.queryByTestId('suspend-done')).toBeNull();
  });

  it('the same refusal to a person who may not read the register names the code, with no link', async () => {
    vi.mocked(api.patch).mockRejectedValue(ALREADY);
    renderDialog({ permissions: NOT_READER });
    await fillValid();
    await save();
    const failure = await screen.findByTestId('suspend-error');
    expect(failure).toHaveTextContent('Mã bản ghi: TDC-2026-00001');
    expect(screen.queryByTestId('suspend-existing-entry-link')).toBeNull();
  });

  it('the incident changed meanwhile: "Hồ sơ đã thay đổi", nothing written, what was typed kept (SDC-03-09)', async () => {
    vi.mocked(api.patch).mockRejectedValue(refusal(409, 'STAY_RECORD_CHANGED', [{ updatedAt: '2026-12-11T01:00:00Z' }]));
    const { onSuspended } = renderDialog();
    await fillValid();
    await save();
    expect(await screen.findByTestId('suspend-error')).toHaveTextContent(
      'Hồ sơ đã được người khác thay đổi. Tải lại rồi thực hiện lại.',
    );
    expect(onSuspended).not.toHaveBeenCalled();
    expect((screen.getByTestId('suspend-decision-number') as HTMLInputElement).value).toBe(' 150/QĐ-TĐC ');
  });

  it('a refusal that names a cell is said next to that cell, in words, never as the code', async () => {
    vi.mocked(api.patch).mockRejectedValue(
      refusal(400, 'STAY_DECISION_DATE_BEFORE_RECEIPT', [{ field: 'decisionDate' }]),
    );
    renderDialog();
    await fillValid();
    await save();
    expect(await screen.findByTestId('suspend-decision-date-error')).toHaveTextContent(
      'Ngày quyết định không được trước ngày tiếp nhận.',
    );
    expect(screen.queryByText('STAY_DECISION_DATE_BEFORE_RECEIPT')).toBeNull();
    expect(screen.queryByTestId('suspend-error')).toBeNull();
  });

  it('a refusal without a code of the register is said by its status, never with the text of the server', async () => {
    vi.mocked(api.patch).mockRejectedValue(
      Object.assign(new Error('x'), {
        isAxiosError: true,
        response: { status: 403, data: { message: 'Forbidden resource' } },
      }),
    );
    renderDialog();
    await fillValid();
    await save();
    expect(await screen.findByTestId('suspend-error')).toHaveTextContent('Bạn không có quyền thực hiện thao tác này.');
    expect(screen.queryByText('Forbidden resource')).toBeNull();
  });
});
