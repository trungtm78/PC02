import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { api } from '@/lib/api';
import { authStore, type AuthUser } from '@/stores/auth.store';
import { FeatureFlagsContext } from '@/lib/features/featureFlagsContextObject';
import type { FeatureFlag } from '@/lib/features/types';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { SuspendIncidentDialog } from '../components/SuspendIncidentDialog';

/**
 * S-10 (L1): the dialog that suspends an incident. AC-23: what the incident has is filled in, the custody defaults to
 * the team holding the incident and its investigator, the decision and the basis are required next to their cells.
 * AC-24: the notice names the register code; the link to the entry only for a reader of the register with the switch
 * on (BR-39). AC-25: an incident that already has an active entry is led to it; a changed incident is a 409.
 */
vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), patch: vi.fn(), post: vi.fn() },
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
  investigatorId: 'u-cb1',
  investigator: { id: 'u-cb1', firstName: 'Văn Một', lastName: 'Nguyễn', username: 'cb1' },
};

/** The custody the person may choose (`GET /incidents/:id/suspension-choices`): their own team and team 2. */
const CHOICES = {
  units: [
    { id: 'team-1', name: 'Tổ 1' },
    { id: 'team-2', name: 'Tổ 2' },
  ],
  officers: [
    { id: 'u-cb1', firstName: 'Văn Một', lastName: 'Nguyễn', username: 'cb1' },
    { id: 'u-cb2', firstName: 'Thị Hai', lastName: 'Trần', username: 'cb2' },
  ],
};

/** The directory "Tình trạng hồ sơ": one item serving incidents, one only cases. */
const FILE_STATUSES = [
  { id: 'fs-1', name: 'Kiểm diện', metadata: { recordKinds: ['INCIDENT', 'CASE'] } },
  { id: 'fs-2', name: 'Chỉ của Vụ án', metadata: { recordKinds: ['CASE'] } },
];

const NO_PREVIOUS = { previousManualLimitation: null };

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

function serveIncident(incident: Record<string, unknown> = INCIDENT, choices: unknown = CHOICES) {
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/incidents/inc-1') return Promise.resolve({ data: { success: true, data: incident } });
    if (url === '/incidents/inc-1/suspension-choices')
      return choices instanceof Error ? Promise.reject(choices) : Promise.resolve({ data: choices });
    if (url === '/directories') return Promise.resolve({ data: { data: FILE_STATUSES } });
    // The hint of the time before (AC-123): none, unless a test says the entry before was set by hand.
    if (url === '/stay-register/limitation/previous-manual') return Promise.resolve({ data: NO_PREVIOUS });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
}

interface Options {
  permissions?: string[];
  switchOn?: boolean;
  onSuspended?: () => void;
  onClose?: () => void;
  onCancel?: () => void;
  onReload?: () => void;
  expectedUpdatedAt?: string;
}

function renderDialog({
  permissions = READER,
  switchOn = true,
  onSuspended = vi.fn(),
  onClose = vi.fn(),
  onCancel,
  onReload,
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
        onCancel={onCancel}
        onSuspended={onSuspended}
        onReload={onReload}
      />,
    ),
  );
  return { onSuspended, onClose, queryClient };
}

/** Picks `value` in the type-to-search box `testId`. */
async function pick(testId: string, value: string) {
  fireEvent.click(screen.getByTestId(`${testId}-trigger`));
  fireEvent.click(await screen.findByTestId(`${testId}-option-${value}`));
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

/** What the server's rule answers for the cells the dialog sends: 10 years for "Nghiêm trọng", nothing without a class. */
function previewOf({ severity, occurredOn }: { severity: string | null; occurredOn: string | null }) {
  if (!severity || !occurredOn) {
    return { status: 'INSUFFICIENT', endsOn: null, mode: null, explanation: null, missing: [severity ? 'DATES' : 'SEVERITY'] };
  }
  const endsOn = `${Number(occurredOn.slice(0, 4)) + 10}${occurredOn.slice(4)}`;
  return {
    status: 'COMPUTED',
    endsOn,
    mode: 'BY_OCCURRENCE',
    explanation: { anchor: 'OCCURRED_ON', anchorOn: occurredOn, years: 10, severity },
    missing: [],
  };
}

beforeEach(() => {
  // "Today" in Việt Nam is 11/12/2026 (the clock of the locked scenarios).
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T02:00:00.000Z'));
  serveIncident();
  vi.mocked(api.patch).mockResolvedValue({ data: SUSPENDED });
  vi.mocked(api.post).mockImplementation(async (url: string, body?: unknown) => {
    if (url !== '/stay-register/limitation/preview') throw new Error(`unexpected POST ${url}`);
    return { data: previewOf(body as { severity: string | null; occurredOn: string | null }) };
  });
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
    expect(screen.getByTestId('suspend-severity-trigger')).toHaveTextContent('Nghiêm trọng');
    expect((screen.getByTestId('suspend-occurred-on') as HTMLInputElement).value).toBe('2026-01-20');
    await waitFor(() => expect(screen.getByTestId('suspend-custody-team-trigger')).toHaveTextContent('Tổ 1'));
    expect(screen.getByTestId('suspend-custody-officer-trigger')).toHaveTextContent('Nguyễn Văn Một');
    expect(screen.getByTestId('suspend-file-status-trigger')).toHaveTextContent('Gõ để tìm…');
  });

  it('every choice is a type-to-search box: the units the person may choose, the officers, the file statuses of incidents', async () => {
    renderDialog();
    await loaded();
    fireEvent.click(screen.getByTestId('suspend-custody-team-trigger'));
    fireEvent.change(await screen.findByTestId('suspend-custody-team-search'), { target: { value: 'to 2' } });
    expect(screen.getByTestId('suspend-custody-team-option-team-2')).toBeInTheDocument();
    expect(screen.queryByTestId('suspend-custody-team-option-team-1')).toBeNull();
    fireEvent.click(screen.getByTestId('suspend-file-status-trigger'));
    expect(await screen.findByTestId('suspend-file-status-option-fs-1')).toBeInTheDocument();
    expect(screen.queryByTestId('suspend-file-status-option-fs-2')).toBeNull();
    expect(screen.getByTestId('suspend-incident-dialog').querySelector('select, option, datalist')).toBeNull();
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
    for (const required of [
      number,
      date,
      screen.getByTestId('suspend-basis-clause'),
      screen.getByTestId('suspend-reasons-trigger'),
    ]) {
      expect(required).toHaveAttribute('aria-required', 'true');
    }
    // The mark is not glued into the name of the cell.
    expect(screen.getByTestId('suspend-reasons-trigger')).toHaveAttribute('aria-label', 'Lý do tạm đình chỉ');
  });

  it('says what is missing on the incident instead of a blank cell', async () => {
    serveIncident({
      ...INCIDENT,
      ngayXayRa: null,
      capDoToiPham: null,
      assignedTeamId: null,
      investigatorId: null,
      investigator: null,
    });
    renderDialog();
    await loaded();
    expect(screen.getByTestId('suspend-severity-trigger')).toHaveTextContent('Chưa phân loại');
    expect((screen.getByTestId('suspend-occurred-on') as HTMLInputElement).value).toBe('');
    expect(screen.getByTestId('suspend-custody-team-trigger')).toHaveTextContent('Vụ việc chưa giao tổ');
    expect(screen.getByTestId('suspend-custody-officer-trigger')).toHaveTextContent(
      'Vụ việc chưa phân công điều tra viên',
    );
  });

  it('the choices cannot be read: the defaults alone, said so, and the suspension can still be saved', async () => {
    serveIncident(INCIDENT, refusal(403, 'FORBIDDEN'));
    renderDialog();
    await loaded();
    await waitFor(() =>
      expect(screen.getByTestId('suspend-custody-hint')).toHaveTextContent('Không tải được danh sách đơn vị và cán bộ'),
    );
    expect(screen.getByTestId('suspend-custody-team-trigger')).toHaveTextContent('Tổ đang giữ Vụ việc');
    expect(screen.getByTestId('suspend-custody-officer-trigger')).toHaveTextContent('Nguyễn Văn Một');
    await fillValid();
    await save();
    const body = vi.mocked(api.patch).mock.calls[0][1] as Record<string, unknown>;
    expect(body).not.toHaveProperty('assignedTeamId');
    expect(body).not.toHaveProperty('custodyOfficerId');
  });

  it('a failed read of the incident is said, with a retry, and nothing can be saved', async () => {
    const usual = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation((url: string, ...rest: unknown[]) =>
      url === '/incidents/inc-1' ? Promise.reject(refusal(500, 'BOOM')) : usual(url, ...(rest as [])),
    );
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

  it.each([
    ['after the receipt', INCIDENT, '2026-02-03', 'Ngày xảy ra không được sau ngày tiếp nhận.'],
    ['in the future, with no receipt to compare', { ...INCIDENT, ngayTiepNhanNguonTin: null }, '2026-12-12', 'Ngày xảy ra không được sau hôm nay.'],
    [
      'after the detection date',
      { ...INCIDENT, toDate: '2026-01-21T00:00:00.000Z' },
      '2026-01-25',
      'Ngày xảy ra không được sau Ngày phát hiện của Vụ việc.',
    ],
  ])('an offence day changed to one %s is refused next to it', async (_, incident, day, words) => {
    serveIncident(incident);
    renderDialog();
    await fillValid();
    fireEvent.change(screen.getByTestId('suspend-occurred-on'), { target: { value: day } });
    await save();
    expect(screen.getByTestId('suspend-occurred-on-error')).toHaveTextContent(words);
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('an offence day left as the incident has it is not judged again (an old, inconsistent pair is not the person\'s doing)', async () => {
    serveIncident({ ...INCIDENT, ngayXayRa: '2026-03-01T00:00:00.000Z' });
    renderDialog();
    await fillValid();
    await save();
    expect(api.patch).toHaveBeenCalledTimes(1);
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
    // The cells taken from the incident and left as they were are not sent: the legacy body.
    for (const untouched of ['capDoToiPham', 'ngayXayRa', 'assignedTeamId', 'custodyOfficerId', 'fileStatusId']) {
      expect(body).not.toHaveProperty(untouched);
    }
  });

  it('sends the class, the offence day, the unit, the officer and the file status the person changed (SDC-03-01)', async () => {
    renderDialog();
    await fillValid();
    await pick('suspend-severity', 'DAC_BIET_NGHIEM_TRONG');
    fireEvent.change(screen.getByTestId('suspend-occurred-on'), { target: { value: '2018-03-08' } });
    await pick('suspend-custody-team', 'team-2');
    await pick('suspend-custody-officer', 'u-cb2');
    await pick('suspend-file-status', 'fs-1');
    await save();
    expect(api.patch).toHaveBeenCalledWith(
      '/incidents/inc-1/status',
      expect.objectContaining({
        capDoToiPham: 'DAC_BIET_NGHIEM_TRONG',
        ngayXayRa: '2018-03-08',
        assignedTeamId: 'team-2',
        custodyOfficerId: 'u-cb2',
        fileStatusId: 'fs-1',
      }),
    );
  });

  it('emptying the class and the day sends them as null; emptying the unit or the officer goes back to the default', async () => {
    renderDialog();
    await fillValid();
    fireEvent.click(screen.getByTestId('suspend-severity-clear'));
    fireEvent.change(screen.getByTestId('suspend-occurred-on'), { target: { value: '' } });
    await pick('suspend-custody-team', 'team-2');
    fireEvent.click(screen.getByTestId('suspend-custody-team-clear'));
    expect(screen.getByTestId('suspend-custody-team-trigger')).toHaveTextContent('Tổ 1');
    await save();
    const body = vi.mocked(api.patch).mock.calls[0][1] as Record<string, unknown>;
    expect(body).toHaveProperty('capDoToiPham', null);
    expect(body).toHaveProperty('ngayXayRa', null);
    expect(body).not.toHaveProperty('assignedTeamId');
  });

  it('the register lists are read again after the suspension', async () => {
    const { queryClient } = renderDialog();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await fillValid();
    await save();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['stay-register'] });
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
      'Hồ sơ đã thay đổi: có người khác vừa sửa. Tải lại rồi thực hiện lại.',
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

  it('a unit refused by the server as out of reach is said next to the unit', async () => {
    vi.mocked(api.patch).mockRejectedValue(refusal(403, 'STAY_CUSTODY_OUT_OF_REACH', [{ field: 'assignedTeamId' }]));
    renderDialog();
    await fillValid();
    await pick('suspend-custody-team', 'team-2');
    await save();
    expect(screen.getByTestId('suspend-custody-team')).toHaveTextContent('nằm ngoài phạm vi bạn được ghi');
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

describe('SuspendIncidentDialog: keyboard and the way back', () => {
  it('Escape closes the dialog', async () => {
    const { onClose } = renderDialog();
    await loaded();
    fireEvent.keyDown(screen.getByTestId('suspend-decision-number'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Escape in an open list closes the list only', async () => {
    const { onClose } = renderDialog();
    await loaded();
    fireEvent.click(screen.getByTestId('suspend-severity-trigger'));
    fireEvent.keyDown(await screen.findByTestId('suspend-severity-search'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Tab stays inside the dialog: from the last control to the first, and back with Shift+Tab', async () => {
    renderDialog();
    await loaded();
    const save = screen.getByTestId('btn-suspend-save');
    const first = screen.getByTestId('btn-suspend-x');
    save.focus();
    fireEvent.keyDown(save, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(save);
  });

  it('Huỷ goes back where the dialog was opened from when that is given; the close button closes', async () => {
    const onCancel = vi.fn();
    const { onClose } = renderDialog({ onCancel });
    await loaded();
    fireEvent.click(screen.getByTestId('btn-suspend-cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('btn-suspend-x'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('SuspendIncidentDialog: a link of the dialog closes it (BH-4)', () => {
  it('"Mở bản ghi" of the notice closes the dialog on the way to the entry', async () => {
    const { onClose } = renderDialog();
    await fillValid();
    await save();
    fireEvent.click(await screen.findByTestId('suspend-entry-link'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId('entry-page')).toBeInTheDocument();
  });

  it('the link to the entry that already holds the incident closes it too', async () => {
    vi.mocked(api.patch).mockRejectedValue(
      refusal(409, 'STAY_RECORD_ALREADY_IN_REGISTER', [{ entryId: 'e-1', code: 'TDC-2026-00001' }]),
    );
    const { onClose } = renderDialog();
    await fillValid();
    await save();
    fireEvent.click(await screen.findByTestId('suspend-existing-entry-link'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('SuspendIncidentDialog: typed data is not thrown away unasked (BH-12)', () => {
  const escape = () => fireEvent.keyDown(screen.getByTestId('suspend-decision-number'), { key: 'Escape' });
  const pressBackdrop = () => {
    const backdrop = screen.getByTestId('suspend-incident-dialog');
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
  };
  const typeNumber = () =>
    fireEvent.change(screen.getByTestId('suspend-decision-number'), { target: { value: '61/QĐ' } });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const pressClose = () => fireEvent.click(screen.getByTestId('btn-suspend-x'));
  const pressCancel = () => fireEvent.click(screen.getByTestId('btn-suspend-cancel'));

  it.each([
    ['Escape', escape],
    ['a click on the backdrop', pressBackdrop],
    ['the close button', pressClose],
    ['"Huỷ"', pressCancel],
  ])('%s with something typed asks first; refused, the dialog stays with what was typed', async (_, leave) => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = renderDialog();
    await loaded();
    typeNumber();
    leave();
    expect(ask).toHaveBeenCalledWith(
      'Bỏ nội dung đã nhập? Đóng hộp thoại bây giờ thì các ô vừa nhập bị mất, chưa có gì được ghi.',
    );
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByTestId('suspend-decision-number') as HTMLInputElement).value).toBe('61/QĐ');
  });

  it.each([
    ['Escape', escape],
    ['a click on the backdrop', pressBackdrop],
    ['the close button', pressClose],
    ['"Huỷ"', pressCancel],
  ])('%s, confirmed, closes', async (_, leave) => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { onClose } = renderDialog();
    await loaded();
    typeNumber();
    leave();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('"Huỷ" that goes back where the dialog came from asks first too', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const onCancel = vi.fn();
    renderDialog({ onCancel });
    await loaded();
    typeNumber();
    pressCancel();
    expect(onCancel).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    pressCancel();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('a chosen reason counts as typed', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderDialog();
    await loaded();
    fireEvent.click(screen.getByTestId('suspend-reasons-trigger'));
    fireEvent.click(await screen.findByTestId('suspend-reasons-option-CHUA_CO_KET_QUA_GIAM_DINH'));
    escape();
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('nothing typed: the backdrop closes without a question, a click inside the dialog does not close', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = renderDialog();
    await loaded();
    fireEvent.click(screen.getByTestId('suspend-decision-number'));
    expect(onClose).not.toHaveBeenCalled();
    pressBackdrop();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(ask).not.toHaveBeenCalled();
  });

  it('a drag that starts inside a cell and ends on the backdrop is not a click on the backdrop', async () => {
    const { onClose } = renderDialog();
    await loaded();
    fireEvent.mouseDown(screen.getByTestId('suspend-decision-number'));
    fireEvent.click(screen.getByTestId('suspend-incident-dialog'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('once suspended there is nothing left to lose: Escape closes unasked', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = renderDialog();
    await fillValid();
    await save();
    fireEvent.keyDown(await screen.findByTestId('btn-suspend-close'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('SuspendIncidentDialog: "Hồ sơ đã thay đổi" offers to load it again (BH-28)', () => {
  const CHANGED = refusal(409, 'STAY_RECORD_CHANGED', [{ updatedAt: '2026-12-11T01:00:00.000Z' }]);
  /** The incident as the other person left it. */
  const NEWER = {
    ...INCIDENT,
    updatedAt: '2026-12-11T01:00:00.000Z',
    assignedTeamId: 'team-2',
    capDoToiPham: 'RAT_NGHIEM_TRONG',
  };
  const reload = () =>
    act(async () => {
      fireEvent.click(screen.getByTestId('btn-suspend-reload'));
    });

  async function refusedAsChanged(onReload = vi.fn()) {
    vi.mocked(api.patch).mockRejectedValueOnce(CHANGED);
    renderDialog({ onReload });
    await fillValid();
    await save();
    await screen.findByTestId('suspend-error');
    return onReload;
  }

  it('reads the incident again: what was typed is kept, the cells of the record follow it, the new stamp is sent', async () => {
    const onReload = await refusedAsChanged();
    expect(screen.getByTestId('btn-suspend-reload')).toHaveTextContent('Tải lại');
    fireEvent.change(screen.getByTestId('suspend-occurred-on'), { target: { value: '2026-01-10' } });
    serveIncident(NEWER);
    await reload();
    expect(onReload).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId('suspend-custody-team-trigger')).toHaveTextContent('Tổ 2'));
    expect(screen.getByTestId('suspend-severity-trigger')).toHaveTextContent('Rất nghiêm trọng');
    expect((screen.getByTestId('suspend-decision-number') as HTMLInputElement).value).toBe(' 150/QĐ-TĐC ');
    expect((screen.getByTestId('suspend-occurred-on') as HTMLInputElement).value).toBe('2026-01-10');
    expect(screen.queryByTestId('suspend-error')).toBeNull();

    await save();
    const body = vi.mocked(api.patch).mock.calls[1][1] as Record<string, unknown>;
    expect(body).toHaveProperty('expectedUpdatedAt', '2026-12-11T01:00:00.000Z');
    expect(body).toHaveProperty('ngayXayRa', '2026-01-10');
    // Cells the person did not touch are not sent back over the other person's change.
    expect(body).not.toHaveProperty('capDoToiPham');
    expect(body).not.toHaveProperty('assignedTeamId');
    expect(await screen.findByTestId('suspend-done')).toBeInTheDocument();
  });

  it('the other person suspended it: said with the status it has now, and nothing left to save', async () => {
    await refusedAsChanged();
    serveIncident({ ...NEWER, status: 'TAM_DINH_CHI' });
    await reload();
    expect(await screen.findByTestId('suspend-no-longer')).toHaveTextContent(
      'Vụ việc nay ở trạng thái Tạm đình chỉ nên không tạm đình chỉ được nữa.',
    );
    expect(screen.queryByTestId('btn-suspend-save')).toBeNull();
  });

  it('the incident left the person\'s reach of writing: said so, not blamed on its status', async () => {
    await refusedAsChanged();
    serveIncident({ ...NEWER, quyenGhi: false });
    await reload();
    expect(await screen.findByTestId('suspend-no-longer')).toHaveTextContent(
      'Vụ việc nay không còn trong phạm vi bạn được ghi nên không tạm đình chỉ được.',
    );
    expect(screen.queryByTestId('btn-suspend-save')).toBeNull();
  });

  it.each([
    ['CHO_NHAN', 'Vụ việc đang chờ đơn vị nhận xác nhận nên chưa tạm đình chỉ được.'],
    ['PHAN_LOAI', 'Vụ việc chưa được đơn vị nhận xử lý nên chưa tạm đình chỉ được.'],
  ])('at intake stage %s the reason is the hand-over, not the status', async (intakeStage, reason) => {
    await refusedAsChanged();
    serveIncident({ ...NEWER, intakeStage, quyenGhi: true });
    await reload();
    const said = await screen.findByTestId('suspend-no-longer');
    expect(said).toHaveTextContent(reason);
    expect(said).not.toHaveTextContent('trạng thái');
    expect(screen.queryByTestId('btn-suspend-save')).toBeNull();
  });

  it('the reload itself fails: said, the form and what was typed stay, and it can be tried again', async () => {
    await refusedAsChanged();
    const usual = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation((url: string, ...rest: unknown[]) =>
      url === '/incidents/inc-1' ? Promise.reject(refusal(500, 'BOOM')) : usual(url, ...(rest as [])),
    );
    await reload();
    expect(await screen.findByTestId('suspend-error')).toHaveTextContent('Không tải lại được');
    expect((screen.getByTestId('suspend-decision-number') as HTMLInputElement).value).toBe(' 150/QĐ-TĐC ');
    serveIncident(NEWER);
    await reload();
    await waitFor(() => expect(screen.queryByTestId('suspend-error')).toBeNull());
  });

  it('a refusal that is not a change by another person offers no reload', async () => {
    vi.mocked(api.patch).mockRejectedValue(refusal(403, 'FORBIDDEN'));
    renderDialog();
    await fillValid();
    await save();
    await screen.findByTestId('suspend-error');
    expect(screen.queryByTestId('btn-suspend-reload')).toBeNull();
  });
});

describe('SuspendIncidentDialog: opened again, the incident is read afresh', () => {
  it('cells are filled from the incident as it is now, not as an earlier opening cached it', async () => {
    authStore.setProfile(profile(READER));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const dialog = () => (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SuspendIncidentDialog incidentId="inc-1" onClose={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const first = render(dialog());
    await loaded();
    first.unmount();
    // Cache entries with no reader are dropped on a timer of zero length.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    serveIncident({ ...INCIDENT, capDoToiPham: 'RAT_NGHIEM_TRONG' });
    render(dialog());
    await loaded();
    expect(screen.getByTestId('suspend-severity-trigger')).toHaveTextContent('Rất nghiêm trọng');
  });
});

describe('SuspendIncidentDialog: the limitation shown before saving (AC-15, V-04)', () => {
  it('shows the date the incident would have, with its line, from the class and the day it already has', async () => {
    renderDialog();
    await loaded();
    await waitFor(() => expect(screen.getByTestId('limitation-date')).toHaveTextContent('20/01/2036'));
    expect(screen.getByTestId('limitation-explanation')).toHaveTextContent('Ngày xảy ra 20/01/2026 + 10 năm');
    expect(api.post).toHaveBeenCalledWith('/stay-register/limitation/preview', {
      severity: 'NGHIEM_TRONG',
      occurredOn: '2026-01-20',
      receivedOn: '2026-02-02',
    });
  });

  it('follows the cells as they are changed, before anything is saved', async () => {
    renderDialog();
    await loaded();
    await waitFor(() => expect(screen.getByTestId('limitation-date')).toHaveTextContent('20/01/2036'));
    fireEvent.change(screen.getByTestId('suspend-occurred-on'), { target: { value: '2018-03-08' } });
    await waitFor(() => expect(screen.getByTestId('limitation-date')).toHaveTextContent('08/03/2028'));
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('an incident without a class says what is missing instead of a date', async () => {
    serveIncident({ ...INCIDENT, capDoToiPham: null });
    renderDialog();
    await loaded();
    expect(await screen.findByTestId('limitation-insufficient')).toHaveTextContent(L.limitation.needs(L.limitation.needSeverity));
    expect(screen.queryByTestId('limitation-date')).toBeNull();
  });
});

describe('SuspendIncidentDialog: the limitation set by hand the time before is only suggested (AC-123)', () => {
  const BY_HAND = {
    previousManualLimitation: {
      entryId: 'e-1',
      code: 'TDC-2025-00001',
      endsOn: '2031-09-09',
      mode: 'MANUAL',
      reason: 'Viện kiểm sát kéo dài',
    },
  };
  const hintAnswer = (body: unknown) => {
    const before = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation((url: string, config?: unknown) =>
      url === '/stay-register/limitation/previous-manual' ? Promise.resolve({ data: body }) : before(url, config as never),
    );
  };

  it('says it with the date and the reason, asks for this incident in the suspension register, and leaves the date to the rule', async () => {
    hintAnswer(BY_HAND);
    renderDialog();
    await loaded();
    const hint = await screen.findByTestId('previous-manual-limitation');
    expect(hint).toHaveTextContent(L.limitation.previousManual.byHand('09/09/2031', 'Viện kiểm sát kéo dài'));
    expect(api.get).toHaveBeenCalledWith('/stay-register/limitation/previous-manual', {
      params: { register: 'SUSPENSION', incidentId: 'inc-1' },
    });
    // The date shown is still the one the rule computes: nothing of the old value was put in a cell.
    await waitFor(() => expect(screen.getByTestId('limitation-date')).toHaveTextContent('20/01/2036'));
    expect(screen.getByTestId('limitation-date')).not.toHaveTextContent('09/09/2031');
  });

  it('says nothing when the time before was not set by hand, or for a first suspension', async () => {
    renderDialog();
    await loaded();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/stay-register/limitation/previous-manual', expect.anything()));
    expect(screen.queryByTestId('previous-manual-limitation')).toBeNull();
  });
});
