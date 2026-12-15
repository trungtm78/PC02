import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { api } from '@/lib/api';
import { authStore, type AuthUser } from '@/stores/auth.store';
import { FeatureFlagsContext } from '@/lib/features/featureFlagsContextObject';
import type { FeatureFlag } from '@/lib/features/types';
import { StayCaseDialog } from '../components/StayCaseDialog';
import { caseStayMove, opensDirectStayDialog } from '../caseStayMove';

/**
 * AC-28: suspension, discontinuance and their restoration of a case the governed workflow has not taken over, through
 * `PUT /cases/:id`. The decision is typed every time (nothing of an earlier one is filled in), only the cells of the
 * move are sent, a refusal is said next to its cell or in the register's words, typed text survives a reload.
 * The dialog is one like L1's: the register's own cells (those of the group of a legal action) are on it, filled from
 * the case where the case holds them.
 */
vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

Element.prototype.scrollIntoView = vi.fn();

/** A case suspended once before and restored: its columns still hold that earlier decision. */
const CASE = {
  id: 'case-1',
  caseCode: 'VA-2026-0042',
  name: 'Vụ trộm cắp',
  status: 'DANG_DIEU_TRA',
  updatedAt: '2026-12-10T01:00:00.000Z',
  receiveDate: '2026-02-02T00:00:00.000Z',
  soQuyetDinhTamDinhChi: '1/QĐ-TĐC',
  ngayTamDinhChi: '2026-03-10T00:00:00.000Z',
  canCuTamDinhChiVuAn: 'Điều 229',
  lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH'],
  soQDDinhChiVuAn: '7/QĐ-ĐC',
  ngayDinhChiVuAn: '2026-01-10T00:00:00.000Z',
  soQuyetDinhPhucHoi: '5/QĐ-PH',
  ngayPhucHoi: '2026-04-20T00:00:00.000Z',
  canCuPhucHoiVuAn: 'Điều 235',
};
const SUSPENDED_CASE = { ...CASE, status: 'TAM_DINH_CHI', ngayTamDinhChi: '2026-11-02T00:00:00.000Z' };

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

const flags = (enabled: boolean): FeatureFlag[] => [
  { key: 'stay-register', label: 'Sổ', description: null, enabled, domain: null, rolloutPct: 100 },
];

const refusal = (status: number, code: string, details: Record<string, unknown>[] = []) =>
  Object.assign(new Error(code), {
    isAxiosError: true,
    response: { status, data: { success: false, error: { code, message: code, details } } },
  });

function serveCase(...readings: Record<string, unknown>[]) {
  let call = 0;
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/cases/case-1') {
      const reading = readings[Math.min(call, readings.length - 1)];
      call += 1;
      return Promise.resolve({ data: { success: true, data: reading } });
    }
    // The hint of the time before (AC-123): none, unless a test says the entry before was set by hand.
    if (url === '/stay-register/limitation/previous-manual') return Promise.resolve({ data: previousHint });
    if (url === '/cases/case-1/subjects')
      return Promise.resolve({ data: { data: [{ id: 'sub-1', fullName: 'Nguyen Van A', dateOfBirth: '1985-04-02T00:00:00.000Z', type: 'SUSPECT' }] } });
    if (url === '/stay-register/choices')
      return Promise.resolve({
        data: {
          units: [
            { id: 'team-1', name: 'Team One', writable: true },
            { id: 'team-2', name: 'Team Two', writable: true },
          ],
          officers: [{ id: 'off-1', firstName: 'One', lastName: 'Officer', isActive: true, teams: [] }],
        },
      });
    if (url === '/directories') return Promise.resolve({ data: { data: [{ id: 'fs-1', name: 'File kept' }] } });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
}

let previousHint: unknown = { previousManualLimitation: null };

function answer(data: Record<string, unknown>) {
  vi.mocked(api.put).mockResolvedValue({ data: { success: true, data } });
}

function renderDialog(
  targetStatus: string,
  { permissions = ['read:Case', 'write:Case', 'read:SuspensionEntry', 'read:DiscontinuationEntry'], extra }: { permissions?: string[]; extra?: Record<string, unknown> } = {},
) {
  authStore.setProfile(profile(permissions));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const flagMap = new Map(flags(true).map((f) => [f.key, f]));
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const wrap = (ui: ReactNode) => (
    <QueryClientProvider client={queryClient}>
      <FeatureFlagsContext.Provider value={{ flags: flagMap, isLoading: false, error: null, refresh: vi.fn() }}>
        <MemoryRouter initialEntries={['/vu-an/case-1']}>
          <Routes>
            <Route path="/vu-an/:id" element={ui} />
          </Routes>
        </MemoryRouter>
      </FeatureFlagsContext.Provider>
    </QueryClientProvider>
  );
  render(
    wrap(
      <StayCaseDialog
        caseId="case-1"
        targetStatus={targetStatus}
        expectedUpdatedAt="2026-12-10T01:00:00.000Z"
        extra={extra}
        onClose={onClose}
        onSaved={onSaved}
      />,
    ),
  );
  return { onClose, onSaved };
}

const type = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), { target: { value } });
const save = () =>
  act(async () => {
    fireEvent.click(screen.getByTestId('btn-stay-case-save'));
  });

async function fillSuspension() {
  await screen.findByTestId('stay-case-decision-number');
  type('stay-case-decision-number', ' 2/QĐ-TĐC ');
  type('stay-case-decision-date', '2026-12-01');
  fireEvent.click(screen.getByTestId('stay-case-reasons-trigger'));
  fireEvent.click(await screen.findByTestId('stay-case-reasons-option-CHUA_CO_KET_QUA_GIAM_DINH'));
  type('stay-case-basis', 'Điều 229 BLTTHS');
}

async function fillRestoration() {
  await screen.findByTestId('stay-case-restore-number');
  type('stay-case-restore-number', '8/QĐ-PH');
  type('stay-case-restore-date', '2026-12-05');
  type('stay-case-restore-basis', 'Điều 235 BLTTHS');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T02:00:00.000Z'));
  serveCase(CASE);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  authStore.clearTokens();
});

describe('caseStayMove and opensDirectStayDialog', () => {
  it('names the register a status change opens and whether the stay it leaves is restored', () => {
    expect(caseStayMove('DANG_DIEU_TRA', 'TAM_DINH_CHI')).toEqual({ opens: 'SUSPENSION', restores: false, moves: false });
    expect(caseStayMove('DANG_DIEU_TRA', 'DINH_CHI')).toEqual({ opens: 'DISCONTINUATION', restores: false, moves: false });
    expect(caseStayMove('TAM_DINH_CHI', 'DANG_DIEU_TRA')).toEqual({ opens: null, restores: true, moves: false });
    expect(caseStayMove('TAM_DINH_CHI', 'DINH_CHI')).toEqual({ opens: 'DISCONTINUATION', restores: false, moves: true });
    expect(caseStayMove('DINH_CHI', 'TAM_DINH_CHI')).toEqual({ opens: 'SUSPENSION', restores: true, moves: false });
    expect(caseStayMove('DANG_DIEU_TRA', 'DA_KET_LUAN')).toBeNull();
    expect(caseStayMove('TAM_DINH_CHI', 'TAM_DINH_CHI')).toBeNull();
  });

  it('opens the direct dialog only for a case known not to be taken over, with the switch off', () => {
    expect(opensDirectStayDialog({ governed: false, enabled: false })).toBe(true);
    expect(opensDirectStayDialog({ governed: false })).toBe(true);
    expect(opensDirectStayDialog({ governed: true, enabled: false })).toBe(false);
    expect(opensDirectStayDialog({ governed: false, enabled: true })).toBe(false);
    // Not known yet (or the server does not say): neither path is assumed.
    expect(opensDirectStayDialog({})).toBe(false);
  });
});

describe('StayCaseDialog: suspension', () => {
  it('fills in nothing of the earlier decision the case still holds', async () => {
    renderDialog('TAM_DINH_CHI');
    await screen.findByTestId('stay-case-decision-number');
    expect((screen.getByTestId('stay-case-decision-number') as HTMLInputElement).value).toBe('');
    expect((screen.getByTestId('stay-case-decision-date') as HTMLInputElement).value).toBe('');
    expect((screen.getByTestId('stay-case-basis') as HTMLTextAreaElement).value).toBe('');
    expect(screen.getByTestId('stay-case-reasons-trigger')).not.toHaveTextContent('kết quả giám định');
    expect(screen.queryByTestId('stay-case-restoration')).toBeNull();
    expect(screen.getByTestId('stay-case-sentence')).toHaveTextContent(
      'Hồ sơ VA-2026-0042 sẽ chuyển sang trạng thái Tạm đình chỉ.',
    );
  });

  it('refuses next to each cell what is missing, and sends nothing', async () => {
    renderDialog('TAM_DINH_CHI');
    await screen.findByTestId('stay-case-decision-number');
    await save();
    expect(screen.getByTestId('stay-case-decision-number-error')).toHaveTextContent('Bắt buộc nhập ô này.');
    expect(screen.getByTestId('stay-case-decision-date-error')).toHaveTextContent('Bắt buộc nhập ô này.');
    expect(screen.getByText('Chọn ít nhất một lý do.')).toBeInTheDocument();
    expect(screen.getByTestId('stay-case-basis-error')).toHaveTextContent('Bắt buộc nhập ô này.');
    expect(api.put).not.toHaveBeenCalled();
  });

  it('refuses a date after today or before the case was received', async () => {
    renderDialog('TAM_DINH_CHI');
    await fillSuspension();
    type('stay-case-decision-date', '2026-12-12');
    await save();
    expect(screen.getByTestId('stay-case-decision-date-error')).toHaveTextContent('không được sau hôm nay');
    type('stay-case-decision-date', '2026-01-02');
    await save();
    expect(screen.getByTestId('stay-case-decision-date-error')).toHaveTextContent('trước ngày tiếp nhận');
    expect(api.put).not.toHaveBeenCalled();
  });

  it('sends the status and the four cells of the decision, nothing else of the case, and names the register code', async () => {
    answer({ ...CASE, status: 'TAM_DINH_CHI', stayEntry: { id: 'e-9', code: 'TDC-2026-00009', register: 'SUSPENSION' } });
    const { onSaved } = renderDialog('TAM_DINH_CHI', { extra: { deadline: '2027-01-31' } });
    await fillSuspension();
    await save();
    expect(api.put).toHaveBeenCalledWith('/cases/case-1', {
      deadline: '2027-01-31',
      status: 'TAM_DINH_CHI',
      decisionTypedNow: true,
      soQuyetDinhTamDinhChi: '2/QĐ-TĐC',
      ngayTamDinhChi: '2026-12-01',
      lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH'],
      canCuTamDinhChiVuAn: 'Điều 229 BLTTHS',
      expectedUpdatedAt: '2026-12-10T01:00:00.000Z',
    });
    expect(await screen.findByTestId('stay-case-done')).toHaveTextContent('Đã tạm đình chỉ, mã sổ TDC-2026-00009.');
    expect(screen.getByTestId('stay-case-entry-link')).toHaveAttribute('href', '/so-tam-dinh-chi/e-9');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('gives no link to the entry to a person who may not read the register', async () => {
    answer({ ...CASE, status: 'TAM_DINH_CHI', stayEntry: { id: 'e-9', code: 'TDC-2026-00009', register: 'SUSPENSION' } });
    renderDialog('TAM_DINH_CHI', { permissions: ['read:Case', 'write:Case'] });
    await fillSuspension();
    await save();
    expect(await screen.findByTestId('stay-case-done')).toHaveTextContent('TDC-2026-00009');
    expect(screen.queryByTestId('stay-case-entry-link')).toBeNull();
  });

  it('says a refusal of the register next to the cell it names', async () => {
    vi.mocked(api.put).mockRejectedValue(refusal(400, 'STAY_REQUIRED_FIELD_MISSING', [{ field: 'decisionDate' }]));
    renderDialog('TAM_DINH_CHI');
    await fillSuspension();
    await save();
    expect(screen.getByTestId('stay-case-decision-date-error')).toHaveTextContent('Chưa nhập đủ các ô bắt buộc.');
  });
});

describe('StayCaseDialog: discontinuance', () => {
  it('asks for the number, the date and the basis, no reasons, and sends only those', async () => {
    answer({ ...CASE, status: 'DINH_CHI', stayEntry: { id: 'e-3', code: 'DC-2026-00003', register: 'DISCONTINUATION' } });
    renderDialog('DINH_CHI');
    await screen.findByTestId('stay-case-decision-number');
    expect(screen.queryByTestId('stay-case-reasons-trigger')).toBeNull();
    expect((screen.getByTestId('stay-case-decision-number') as HTMLInputElement).value).toBe('');
    expect((screen.getByTestId('stay-case-basis') as HTMLTextAreaElement).value).toBe('');
    type('stay-case-decision-number', '8/QĐ-ĐC');
    type('stay-case-decision-date', '2026-12-01');
    type('stay-case-basis', ' Điều 230 BLTTHS ');
    await save();
    expect(api.put).toHaveBeenCalledWith('/cases/case-1', {
      status: 'DINH_CHI',
      decisionTypedNow: true,
      soQDDinhChiVuAn: '8/QĐ-ĐC',
      ngayDinhChiVuAn: '2026-12-01',
      canCuDinhChiVuAn: 'Điều 230 BLTTHS',
      expectedUpdatedAt: '2026-12-10T01:00:00.000Z',
    });
    expect(await screen.findByTestId('stay-case-done')).toHaveTextContent('Đã đình chỉ, mã sổ DC-2026-00003.');
    expect(screen.getByTestId('stay-case-entry-link')).toHaveAttribute('href', '/so-dinh-chi/e-3');
  });

  it('from suspension, says the suspension entry goes on into the discontinuation register and asks no restoration', async () => {
    serveCase(SUSPENDED_CASE);
    renderDialog('DINH_CHI');
    expect(await screen.findByTestId('stay-case-sentence')).toHaveTextContent('Chuyển đình chỉ');
    expect(screen.queryByTestId('stay-case-restoration')).toBeNull();
  });

  it('refuses without the basis of the discontinuation, next to its cell', async () => {
    renderDialog('DINH_CHI');
    await screen.findByTestId('stay-case-decision-number');
    type('stay-case-decision-number', '8/QĐ-ĐC');
    type('stay-case-decision-date', '2026-12-01');
    await save();
    expect(screen.getByTestId('stay-case-basis-error')).toHaveTextContent('Bắt buộc nhập ô này.');
    expect(api.put).not.toHaveBeenCalled();
  });

  it('refuses a discontinuance dated before the suspension it ends, next to the day, naming that day', async () => {
    serveCase(SUSPENDED_CASE);
    renderDialog('DINH_CHI');
    await screen.findByTestId('stay-case-decision-number');
    type('stay-case-decision-number', '8/QĐ-ĐC');
    type('stay-case-decision-date', '2026-11-01');
    type('stay-case-basis', 'Điều 230 BLTTHS');
    await save();
    expect(screen.getByTestId('stay-case-decision-date-error')).toHaveTextContent(
      'Ngày quyết định đình chỉ không được trước ngày quyết định tạm đình chỉ 02/11/2026.',
    );
    expect(api.put).not.toHaveBeenCalled();
    type('stay-case-decision-date', '2026-11-02');
    await save();
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it('says the refusal of the server about the order of the two decisions next to the day', async () => {
    vi.mocked(api.put).mockRejectedValue(
      refusal(400, 'STAY_DISCONTINUE_DATE_BEFORE_SUSPENSION', [{ field: 'decisionDate' }]),
    );
    renderDialog('DINH_CHI');
    await screen.findByTestId('stay-case-decision-number');
    type('stay-case-decision-number', '8/QĐ-ĐC');
    type('stay-case-decision-date', '2026-12-01');
    type('stay-case-basis', 'Điều 230 BLTTHS');
    await save();
    expect(screen.getByTestId('stay-case-decision-date-error')).toHaveTextContent(
      'Ngày quyết định đình chỉ không được trước ngày quyết định tạm đình chỉ.',
    );
  });
});

describe('StayCaseDialog: restoration (leaving Tạm đình chỉ / Đình chỉ)', () => {
  beforeEach(() => serveCase(SUSPENDED_CASE));

  it('says where the case goes back to, and fills in nothing of the earlier restoration', async () => {
    renderDialog('DANG_DIEU_TRA');
    await screen.findByTestId('stay-case-restore-number');
    expect(screen.getByTestId('stay-case-sentence')).toHaveTextContent(
      'Hồ sơ VA-2026-0042 sẽ chuyển sang trạng thái Đang điều tra.',
    );
    expect((screen.getByTestId('stay-case-restore-number') as HTMLInputElement).value).toBe('');
    expect((screen.getByTestId('stay-case-restore-date') as HTMLInputElement).value).toBe('');
    expect((screen.getByTestId('stay-case-restore-basis') as HTMLTextAreaElement).value).toBe('');
    expect(screen.queryByTestId('stay-case-decision')).toBeNull();
  });

  it('refuses a restoration dated before the suspension it ends, and one after today', async () => {
    renderDialog('DANG_DIEU_TRA');
    await fillRestoration();
    type('stay-case-restore-date', '2026-11-01');
    await save();
    expect(screen.getByTestId('stay-case-restore-date-error')).toHaveTextContent('02/11/2026');
    type('stay-case-restore-date', '2026-12-12');
    await save();
    expect(screen.getByTestId('stay-case-restore-date-error')).toHaveTextContent('không được sau hôm nay');
    expect(api.put).not.toHaveBeenCalled();
  });

  it('sends the restoration number, date, basis and result with the status', async () => {
    answer({ ...SUSPENDED_CASE, status: 'DANG_DIEU_TRA', stayEntry: { id: 'e-9', code: 'TDC-2026-00009', register: 'SUSPENSION' } });
    renderDialog('DANG_DIEU_TRA');
    await fillRestoration();
    fireEvent.click(screen.getByTestId('stay-case-restore-result-trigger'));
    fireEvent.click(await screen.findByTestId('stay-case-restore-result-option-DANG_DIEU_TRA_XAC_MINH'));
    await save();
    expect(api.put).toHaveBeenCalledWith('/cases/case-1', {
      status: 'DANG_DIEU_TRA',
      decisionTypedNow: true,
      soQuyetDinhPhucHoi: '8/QĐ-PH',
      ngayPhucHoi: '2026-12-05',
      canCuPhucHoiVuAn: 'Điều 235 BLTTHS',
      ketQuaPhucHoiVuAn: 'DANG_DIEU_TRA_XAC_MINH',
      expectedUpdatedAt: '2026-12-10T01:00:00.000Z',
    });
    expect(await screen.findByTestId('stay-case-done')).toHaveTextContent(
      'Đã phục hồi, hồ sơ VA-2026-0042 trở về trạng thái Đang điều tra. Bản ghi sổ TDC-2026-00009 đã phục hồi.',
    );
  });

  it.each([
    ['STAY_RESTORE_LIMITATION_EXPIRED', 409, 'đã hết thời hiệu'],
    ['STAY_RESTORE_LIMITATION_UNREADABLE', 403, 'không được xem thời hiệu'],
    ['STAY_RESTORE_DATE_BEFORE_DECISION', 400, 'không được trước ngày'],
  ])('says the register refusal %s in its own words', async (code, status, words) => {
    vi.mocked(api.put).mockRejectedValue(refusal(status, code));
    renderDialog('DANG_DIEU_TRA');
    await fillRestoration();
    await save();
    expect(await screen.findByTestId('stay-case-error')).toHaveTextContent(words);
    expect(screen.queryByTestId('btn-stay-case-reload')).toBeNull();
  });

  it('says a missing restoration cell named by the server next to that cell', async () => {
    vi.mocked(api.put).mockRejectedValue(refusal(400, 'STAY_REQUIRED_FIELD_MISSING', [{ field: 'restoreBasis' }]));
    renderDialog('DANG_DIEU_TRA');
    await fillRestoration();
    await save();
    expect(screen.getByTestId('stay-case-restore-basis-error')).toHaveTextContent('Chưa nhập đủ các ô bắt buộc.');
  });

  it('from discontinuance to suspension asks both the restoration and the new decision', async () => {
    serveCase({ ...CASE, status: 'DINH_CHI', ngayDinhChiVuAn: '2026-10-01T00:00:00.000Z' });
    renderDialog('TAM_DINH_CHI');
    expect(await screen.findByTestId('stay-case-restoration')).toBeInTheDocument();
    expect(screen.getByTestId('stay-case-decision')).toBeInTheDocument();
  });
});

describe('StayCaseDialog: keeping what was typed', () => {
  it('a case changed meanwhile is read again here: the typed cells stay and the newer stamp is sent', async () => {
    serveCase(CASE, { ...CASE, updatedAt: '2026-12-11T01:30:00.000Z' });
    vi.mocked(api.put)
      .mockRejectedValueOnce(
        Object.assign(new Error('409'), {
          isAxiosError: true,
          response: { status: 409, data: { success: false, error: { code: 'CONFLICT', message: 'x', details: [] } } },
        }),
      )
      .mockResolvedValueOnce({
        data: { success: true, data: { ...CASE, status: 'TAM_DINH_CHI', stayEntry: { id: 'e-9', code: 'TDC-2026-00009', register: 'SUSPENSION' } } },
      });
    renderDialog('TAM_DINH_CHI');
    await fillSuspension();
    await save();
    expect(await screen.findByTestId('stay-case-error')).toHaveTextContent('Vụ án đã thay đổi');
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-stay-case-reload'));
    });
    await waitFor(() => expect(screen.queryByTestId('stay-case-error')).toBeNull());
    expect((screen.getByTestId('stay-case-decision-number') as HTMLInputElement).value).toBe(' 2/QĐ-TĐC ');
    expect((screen.getByTestId('stay-case-basis') as HTMLTextAreaElement).value).toBe('Điều 229 BLTTHS');
    await save();
    expect(vi.mocked(api.put).mock.calls[1][1]).toMatchObject({ expectedUpdatedAt: '2026-12-11T01:30:00.000Z' });
  });

  it('a case read again in another state says the move no longer applies and offers no save', async () => {
    serveCase(CASE, { ...CASE, status: 'TAM_DINH_CHI', updatedAt: '2026-12-11T01:30:00.000Z' });
    vi.mocked(api.put).mockRejectedValueOnce(
      Object.assign(new Error('409'), {
        isAxiosError: true,
        response: { status: 409, data: { success: false, error: { code: 'CONFLICT', message: 'x', details: [] } } },
      }),
    );
    renderDialog('TAM_DINH_CHI');
    await fillSuspension();
    await save();
    await act(async () => {
      fireEvent.click(await screen.findByTestId('btn-stay-case-reload'));
    });
    expect(await screen.findByTestId('stay-case-no-longer')).toHaveTextContent('Tạm đình chỉ');
    expect(screen.queryByTestId('btn-stay-case-save')).toBeNull();
  });

  it('asks before throwing typed text away, and stays open when the person says no', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = renderDialog('TAM_DINH_CHI');
    await screen.findByTestId('stay-case-decision-number');
    type('stay-case-decision-number', '2/QĐ-TĐC');
    fireEvent.click(screen.getByTestId('btn-stay-case-cancel'));
    fireEvent.keyDown(screen.getByTestId('stay-case-dialog'), { key: 'Escape' });
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByTestId('btn-stay-case-x'));
    expect(onClose).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it('closes without asking when nothing was typed', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { onClose } = renderDialog('TAM_DINH_CHI');
    await screen.findByTestId('stay-case-decision-number');
    fireEvent.click(screen.getByTestId('btn-stay-case-cancel'));
    expect(confirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it('keeps the panel within the viewport and scrolls inside it', async () => {
    renderDialog('TAM_DINH_CHI');
    await screen.findByTestId('stay-case-decision-number');
    const panel = screen.getByRole('dialog').firstElementChild as HTMLElement;
    expect(panel.className).toContain('max-h-[90vh]');
    expect(panel.querySelector('.overflow-y-auto')).not.toBeNull();
  });
});

describe('StayCaseDialog: the limitation set by hand the time before is only suggested (AC-123)', () => {
  beforeEach(() => {
    previousHint = { previousManualLimitation: null };
  });
  afterEach(() => {
    previousHint = { previousManualLimitation: null };
  });

  it('a suspension says it, asking for this case in the suspension register', async () => {
    previousHint = {
      previousManualLimitation: {
        entryId: 'e-1',
        code: 'TDC-2025-00001',
        endsOn: '2031-09-09',
        mode: 'MANUAL',
        reason: 'Viện kiểm sát kéo dài',
      },
    };
    serveCase(CASE);
    renderDialog('TAM_DINH_CHI');
    await screen.findByTestId('stay-case-decision-number');
    expect(await screen.findByTestId('previous-manual-limitation')).toHaveTextContent(
      'Lần trước đã sửa tay: 09/09/2031, lý do Viện kiểm sát kéo dài.',
    );
    expect(api.get).toHaveBeenCalledWith('/stay-register/limitation/previous-manual', {
      params: { register: 'SUSPENSION', caseId: 'case-1' },
    });
  });

  it('says nothing when the time before was not set by hand', async () => {
    serveCase(CASE);
    renderDialog('TAM_DINH_CHI');
    await screen.findByTestId('stay-case-decision-number');
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/stay-register/limitation/previous-manual', expect.anything()));
    expect(screen.queryByTestId('previous-manual-limitation')).toBeNull();
  });

  it('a discontinuance, which has no limitation to compute, asks nothing and says nothing', async () => {
    previousHint = {
      previousManualLimitation: { entryId: 'e-1', code: 'TDC-1', endsOn: '2031-09-09', mode: 'MANUAL', reason: 'x' },
    };
    serveCase(CASE);
    renderDialog('DINH_CHI');
    await screen.findByTestId('stay-case-decision-number');
    expect(api.get).not.toHaveBeenCalledWith('/stay-register/limitation/previous-manual', expect.anything());
    expect(screen.queryByTestId('previous-manual-limitation')).toBeNull();
  });
});

/** A case that holds all four of the cells the register shares with it or defaults to. */
const FILLED_CASE = {
  ...CASE,
  capDoToiPham: 'NGHIEM_TRONG',
  ngayXayRa: '2026-01-20T00:00:00.000Z',
  assignedTeamId: 'team-1',
  investigatorId: 'off-1',
};

const pick = async (testId: string, value: string) => {
  fireEvent.click(screen.getByTestId(`${testId}-trigger`));
  fireEvent.click(await screen.findByTestId(`${testId}-option-${value}`));
};

/** The custody cells are filled once the register's choices are read. */
const custodyFilled = () =>
  waitFor(() => {
    expect(screen.getByTestId('register-team-trigger')).toHaveTextContent('Team One');
    expect(screen.getByTestId('register-officer-trigger')).toHaveTextContent('Officer One');
  });

const sentBody = () => vi.mocked(api.put).mock.calls[0][1] as Record<string, unknown>;

describe('StayCaseDialog: the register cells, as the incident dialog has them (AC-28)', () => {
  beforeEach(() => {
    serveCase(FILLED_CASE);
    vi.mocked(api.post).mockResolvedValue({ data: { status: 'INSUFFICIENT', missing: [] } });
    answer({ ...FILLED_CASE, status: 'TAM_DINH_CHI', stayEntry: { id: 'e-9', code: 'TDC-2026-00009', register: 'SUSPENSION' } });
  });

  const occurredOn = () => screen.getByTestId('register-occurred-on') as HTMLInputElement;

  it('shows classification, day, custody, file status and accused, filled from what the case holds', async () => {
    renderDialog('TAM_DINH_CHI');
    await screen.findByTestId('register-group');
    await custodyFilled();
    expect(screen.getByTestId('register-severity-trigger')).toHaveTextContent('Nghiêm trọng');
    expect(occurredOn().value).toBe('2026-01-20');
    expect(screen.getByTestId('register-file-status')).toBeInTheDocument();
    expect(screen.getByTestId('register-accused-add')).toBeInTheDocument();
    // The reasons stay the dialog's own cell: one box, not two.
    expect(screen.queryByTestId('register-reasons')).toBeNull();
    expect(screen.getByTestId('stay-case-reasons-trigger')).toBeInTheDocument();
  });

  it('sends the cells chosen with the edit, and leaves out the classification and day left as the case holds them', async () => {
    renderDialog('TAM_DINH_CHI');
    await fillSuspension();
    await custodyFilled();
    await pick('register-team', 'team-2');
    await pick('register-file-status', 'fs-1');
    fireEvent.click(screen.getByTestId('register-accused-add'));
    await pick('register-accused-0-subject', 'sub-1');
    type('register-accused-0-stay-number', '3/QĐ-TĐCBC');
    await save();
    expect(sentBody().register).toEqual({
      assignedTeamId: 'team-2',
      custodyOfficerId: 'off-1',
      fileStatusId: 'fs-1',
      accused: [{ subjectId: 'sub-1', fullName: 'Nguyen Van A', birthYear: 1985, stayDecisionNumber: '3/QĐ-TĐCBC' }],
    });
    expect(sentBody()).toMatchObject({ lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH'] });
  });

  it('sends a classification and a day that were changed', async () => {
    renderDialog('TAM_DINH_CHI');
    await fillSuspension();
    await pick('register-severity', 'RAT_NGHIEM_TRONG');
    type('register-occurred-on', '2026-01-15');
    await save();
    expect(sentBody().register).toMatchObject({ severity: 'RAT_NGHIEM_TRONG', occurredOn: '2026-01-15' });
  });

  it('refuses next to the cell a day of occurrence after the case was received, and sends nothing', async () => {
    renderDialog('TAM_DINH_CHI');
    await fillSuspension();
    type('register-occurred-on', '2026-03-01');
    await save();
    expect(screen.getByTestId('register-occurred-on-error')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('says a refusal of the server next to the register cell it names', async () => {
    vi.mocked(api.put).mockRejectedValue(refusal(400, 'STAY_REQUIRED_FIELD_MISSING', [{ field: 'fileStatusId' }]));
    renderDialog('TAM_DINH_CHI');
    await fillSuspension();
    await save();
    expect(screen.getByTestId('register-file-status')).toHaveTextContent('Chưa nhập đủ các ô bắt buộc.');
    expect(screen.queryByTestId('stay-case-error')).toBeNull();
  });

  it('a discontinuance carries the same cells', async () => {
    renderDialog('DINH_CHI');
    await screen.findByTestId('register-group');
    await custodyFilled();
    type('stay-case-decision-number', '8/QĐ-ĐC');
    type('stay-case-decision-date', '2026-12-01');
    type('stay-case-basis', 'Điều 230 BLTTHS');
    await save();
    expect(sentBody().register).toEqual({ assignedTeamId: 'team-1', custodyOfficerId: 'off-1' });
  });

  it('from suspension to discontinuance leaves custody empty, so that the register keeps that of the suspension entry', async () => {
    serveCase({ ...FILLED_CASE, status: 'TAM_DINH_CHI', ngayTamDinhChi: '2026-11-02T00:00:00.000Z' });
    renderDialog('DINH_CHI');
    await screen.findByTestId('register-group');
    type('stay-case-decision-number', '8/QĐ-ĐC');
    type('stay-case-decision-date', '2026-12-01');
    type('stay-case-basis', 'Điều 230 BLTTHS');
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/stay-register/choices', expect.anything()));
    await act(async () => {});
    await save();
    expect(sentBody()).not.toHaveProperty('register');
  });

  it('a restoration alone, which opens no entry, has none of them', async () => {
    serveCase({ ...FILLED_CASE, status: 'TAM_DINH_CHI', ngayTamDinhChi: '2026-11-02T00:00:00.000Z' });
    renderDialog('DANG_DIEU_TRA');
    await screen.findByTestId('stay-case-restore-number');
    expect(screen.queryByTestId('register-group')).toBeNull();
  });

  it('counts the cells filled from the case as nothing typed, and a chosen one as typed', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = renderDialog('TAM_DINH_CHI');
    await screen.findByTestId('register-group');
    await custodyFilled();
    fireEvent.click(screen.getByTestId('btn-stay-case-cancel'));
    expect(confirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
    await pick('register-file-status', 'fs-1');
    fireEvent.click(screen.getByTestId('btn-stay-case-cancel'));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it('a case read again gives the cells left untouched its newer values and keeps the chosen ones', async () => {
    const newer = {
      ...FILLED_CASE,
      updatedAt: '2026-12-11T01:30:00.000Z',
      ngayXayRa: '2026-01-05T00:00:00.000Z',
      assignedTeamId: 'team-2',
    };
    serveCase(FILLED_CASE, newer);
    vi.mocked(api.put).mockRejectedValueOnce(
      Object.assign(new Error('409'), {
        isAxiosError: true,
        response: { status: 409, data: { success: false, error: { code: 'CONFLICT', message: 'x', details: [] } } },
      }),
    );
    renderDialog('TAM_DINH_CHI');
    await fillSuspension();
    await custodyFilled();
    await pick('register-severity', 'RAT_NGHIEM_TRONG');
    await save();
    await act(async () => {
      fireEvent.click(await screen.findByTestId('btn-stay-case-reload'));
    });
    await waitFor(() => expect(occurredOn().value).toBe('2026-01-05'));
    await waitFor(() => expect(screen.getByTestId('register-team-trigger')).toHaveTextContent('Team Two'));
    expect(screen.getByTestId('register-severity-trigger')).toHaveTextContent('Rất nghiêm trọng');
  });
});
