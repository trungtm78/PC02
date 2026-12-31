import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { authStore, type AuthUser } from '@/stores/auth.store';
import { api } from '@/lib/api';
import { FeatureFlagsContext } from '@/lib/features/featureFlagsContextObject';
import { DungLaiTheoId } from '@/lib/features/dungLaiTheoId';
import { INCIDENT_STATUS_LABEL } from '@/shared/enums/status-labels';
import { recFlow, recStep } from '@/features/processing-flow/record-tabs/__tests__/fixtures';

/**
 * The incident form reads the record again after a suspension or a hand-over. That read happens in place: what is being
 * typed anywhere on the page stays, what the person did not touch follows the newer record, and the processing steps are
 * asked for again. The full-page spinner belongs to the first read only.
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

const VERIFYING: Record<string, unknown> = {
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
  doiTuongToChuc: 'Tổ chức cũ',
  metadata: {},
};
const NEWER = '2026-12-11T02:00:00.000Z';

const flow = (suspended: boolean, revision: number) =>
  recFlow({ recordKind: 'INCIDENT', recordId: 'inc-1', suspended, revision }, [
    recStep(),
    recStep({ stepKey: 's2', order: 1, name: 'Xác minh', status: 'WAITING_ANCHOR', anchor: 'ACCEPTED' }),
  ]);

/** What the server holds now; a test changes it before the form reads the record again. */
const served: { row: Record<string, unknown>; flow: ReturnType<typeof flow> } = {
  row: VERIFYING,
  flow: flow(false, 5),
};

const incidentCalls = () => vi.mocked(api.get).mock.calls.filter(([url]) => url === '/incidents/inc-1');
const flowCalls = () =>
  vi.mocked(api.get).mock.calls.filter(([url]) => url === '/processing/records/INCIDENT/inc-1');

function serve(row: Record<string, unknown>) {
  served.row = row;
  served.flow = flow(false, 5);
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/incidents/inc-1') return Promise.resolve({ data: { success: true, data: served.row } });
    if (url === '/processing/records/INCIDENT/inc-1') return Promise.resolve({ data: served.flow });
    if (url.startsWith('/processing/records/INCIDENT/inc-1/steps/'))
      return Promise.resolve({ data: { reports: [], opinions: [] } });
    if (url === '/incidents/inc-1/handoffs')
      return Promise.resolve({
        data: {
          data: [{ id: 'h1', state: 'PENDING', toTeamId: 'team-2', sentAt: NEWER, updatedAt: NEWER }],
        },
      });
    if (url === '/teams/options') return Promise.resolve({ data: [{ id: 'team-2', name: 'Tổ 2' }] });
    return Promise.resolve({ data: { success: true, data: [] } });
  });
  vi.mocked(api.post).mockResolvedValue({ data: [] });
}

const profile: AuthUser = {
  id: 'u-cb1',
  email: 'cb1@example.test',
  username: 'cb1',
  firstName: 'Văn Một',
  lastName: 'Nguyễn',
  role: 'OFFICER',
  canDispatch: true,
  teams: [{ teamId: 'team-1', teamName: 'Tổ 1', isLeader: false }],
  primaryTeam: { teamId: 'team-1', teamName: 'Tổ 1' },
  permissions: ['read:Incident', 'edit:Incident', 'write:Document', 'read:ProcessingStep', 'assign:ProcessingStep'],
};

const flag = (key: string) => [
  key,
  { key, label: key, description: null, enabled: true, domain: null, rolloutPct: 100 },
] as const;

/** Stands for the browser's "Back" and for opening the edit screen. */
function Back() {
  const navigate = useNavigate();
  return (
    <button type="button" data-testid="go-back" onClick={() => navigate(-1)}>
      back
    </button>
  );
}

async function renderForm(entries = ['/vu-viec/inc-1/edit']) {
  authStore.setProfile(profile);
  const { IncidentFormPage } = await import('../IncidentFormPage');
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const flags = new Map([flag('stay-register'), flag('processing_flow_records'), flag('INCIDENT_INTAKE_HANDOFF')]);
  await act(async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <FeatureFlagsContext.Provider value={{ flags, isLoading: false, error: null, refresh: vi.fn() }}>
          <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
            <Back />
            {/* As the app routes them: both screens of one record keep one mounted form. */}
            <Routes>
              <Route path="/vu-viec/:id" element={<DungLaiTheoId><IncidentFormPage readOnly /></DungLaiTheoId>} />
              <Route path="/vu-viec/:id/edit" element={<DungLaiTheoId><IncidentFormPage /></DungLaiTheoId>} />
            </Routes>
          </MemoryRouter>
        </FeatureFlagsContext.Provider>
      </QueryClientProvider>,
    );
    await Promise.resolve();
  });
  await screen.findByTestId('incident-current-status');
}

const cell = (testId: string) => screen.getByTestId(testId) as HTMLInputElement;
const type = (testId: string, value: string) => fireEvent.change(cell(testId), { target: { value } });
const statusLine = () => screen.getByTestId('incident-current-status');

/** The hand-over panel's "cancel": the shortest of the actions that make the form read the record again. */
async function cancelHandoff() {
  fireEvent.change(await screen.findByLabelText('Lý do hủy giao'), { target: { value: 'Giao nhầm tổ' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Hủy lượt giao đang chờ' }));
  });
}

/** The "save" shortcut of the forms. */
const pressSave = () => fireEvent.keyDown(document.body, { key: 'F2', code: 'F2' });

async function fillSuspension() {
  await screen.findByTestId('suspend-decision-number');
  type('suspend-decision-number', '150/QĐ-TĐC');
  type('suspend-decision-date', '2026-12-10');
  fireEvent.click(screen.getByTestId('suspend-reasons-trigger'));
  fireEvent.click(await screen.findByTestId('suspend-reasons-option-CHUA_CO_KET_QUA_GIAM_DINH'));
  type('suspend-basis-clause', 'Điều 148 BLTTHS');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T02:00:00.000Z'));
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  authStore.clearTokens();
});

describe('IncidentFormPage: reading the record again keeps what is typed on the page', () => {
  it('after a suspension, what is typed in the documents, hand-over and processing areas is still there', async () => {
    serve(VERIFYING);
    vi.mocked(api.patch).mockImplementation(() => {
      served.row = { ...VERIFYING, status: 'TAM_DINH_CHI', updatedAt: NEWER };
      served.flow = flow(true, 6);
      return Promise.resolve({
        data: { success: true, data: served.row, stayEntry: { id: 'e-7', code: 'TDC-2026-00007' } },
      });
    });
    await renderForm();

    fireEvent.click(screen.getByTestId('btn-mo-tai-len'));
    const title = screen.getByPlaceholderText('VD: Biên bản khám nghiệm hiện trường') as HTMLInputElement;
    fireEvent.change(title, { target: { value: 'Biên bản đang nhập' } });
    const files = screen.getByTestId('entity-documents-incident').querySelector('input[type="file"]')!;
    fireEvent.change(files, { target: { files: [new File(['x'], 'bien-ban.pdf')] } });
    fireEvent.change(await screen.findByLabelText('Lý do hủy giao'), { target: { value: 'Đang viết dở' } });
    fireEvent.click(screen.getByTestId('tab-nut-phan-cong-xu-ly'));
    fireEvent.change(await screen.findByTestId('assignment-accepted-date'), { target: { value: '2026-12-01' } });
    expect(screen.queryByTestId('assignment-suspended')).toBeNull();

    fireEvent.click(screen.getByTestId('btn-suspend-incident'));
    await fillSuspension();
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-suspend-save'));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-suspend-close'));
    });

    // What the server changed is shown: the status and the processing steps.
    await waitFor(() => expect(statusLine()).toHaveTextContent('Tạm đình chỉ'));
    expect(await screen.findByTestId('assignment-suspended')).toBeInTheDocument();
    // What the person was writing is not gone.
    expect(screen.getByPlaceholderText('VD: Biên bản khám nghiệm hiện trường')).toHaveValue('Biên bản đang nhập');
    expect(screen.getByText('bien-ban.pdf')).toBeInTheDocument();
    expect((screen.getByLabelText('Lý do hủy giao') as HTMLTextAreaElement).value).toBe('Đang viết dở');
    expect(cell('assignment-accepted-date').value).toBe('2026-12-01');
  });

  it('after a hand-over change: typed cells stay, untouched ones and the stamp follow the newer record', async () => {
    serve(VERIFYING);
    vi.mocked(api.put).mockResolvedValue({ data: { data: { id: 'inc-1', updatedAt: NEWER } } });
    await renderForm();
    type('field-name', 'Tên đang gõ dở');
    fireEvent.click(screen.getByTestId('tab-nut-phan-cong-xu-ly'));
    await screen.findByTestId('assignment-steps');
    expect(flowCalls()).toHaveLength(1);

    served.row = { ...VERIFYING, status: 'DA_PHAN_CONG', doiTuongToChuc: 'Tổ chức mới', updatedAt: NEWER };
    await cancelHandoff();

    await waitFor(() => expect(statusLine()).toHaveTextContent(INCIDENT_STATUS_LABEL.DA_PHAN_CONG));
    expect(cell('field-name').value).toBe('Tên đang gõ dở');
    expect(cell('field-doiTuongToChuc').value).toBe('Tổ chức mới');
    await waitFor(() => expect(flowCalls()).toHaveLength(2));
    // Nobody else touched the typed cell: nothing to warn about.
    expect(screen.queryByTestId('reread-notice')).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-save'));
    });
    expect(api.put).toHaveBeenCalledWith(
      '/incidents/inc-1',
      expect.objectContaining({
        name: 'Tên đang gõ dở',
        doiTuongToChuc: 'Tổ chức mới',
        expectedUpdatedAt: NEWER,
      }),
    );
  });

  it('a typed cell another person changed meanwhile keeps what was typed, and the form says so', async () => {
    serve(VERIFYING);
    await renderForm();
    type('field-name', 'Tên đang gõ dở');
    served.row = { ...VERIFYING, name: 'Tên người khác vừa sửa', updatedAt: NEWER };
    await cancelHandoff();

    const notice = await screen.findByTestId('reread-notice');
    expect(notice).toHaveAttribute('role', 'alert');
    expect(notice).toHaveTextContent('người khác vừa sửa');
    expect(cell('field-name').value).toBe('Tên đang gõ dở');
  });

  it('a record that became view-only keeps what was typed in sight and says it is not saved', async () => {
    serve(VERIFYING);
    await renderForm();
    type('field-name', 'Tên đang gõ dở');
    served.row = { ...VERIFYING, intakeStage: 'CHO_NHAN', quyenGhi: false, updatedAt: NEWER };
    await cancelHandoff();

    expect(await screen.findByTestId('reread-notice')).toHaveTextContent('chưa được lưu');
    expect(cell('field-name').value).toBe('Tên đang gõ dở');
    expect(screen.queryByTestId('btn-save')).toBeNull();
  });

  it('with nothing typed the form shows the newer record and is clean', async () => {
    serve(VERIFYING);
    await renderForm();
    served.row = { ...VERIFYING, name: 'Tên mới', updatedAt: NEWER };
    await cancelHandoff();

    await waitFor(() => expect(cell('field-name').value).toBe('Tên mới'));
    fireEvent.click(screen.getByTestId('btn-suspend-incident'));
    expect(await screen.findByTestId('suspend-decision-number')).toBeInTheDocument();
    expect(screen.queryByTestId('suspend-save-first')).toBeNull();
    expect(screen.queryByTestId('reread-notice')).toBeNull();
  });

  it('the "Ngày viết đơn" box, which keeps its own text, follows the newer record', async () => {
    serve({ ...VERIFYING, ngayVietDonChu: 'khoảng đầu năm' });
    await renderForm();
    expect(cell('field-ngayVietDon').value).toBe('khoảng đầu năm');
    served.row = { ...VERIFYING, ngayVietDonChu: 'sau Tết', updatedAt: NEWER };
    await cancelHandoff();
    await waitFor(() => expect(cell('field-ngayVietDon').value).toBe('sau Tết'));
  });

  it('a failed read keeps the page and what was typed, and offers to read again before anything is saved', async () => {
    serve(VERIFYING);
    await renderForm();
    type('field-name', 'Tên đang gõ dở');
    const usual = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/incidents/inc-1' ? Promise.reject(new Error('down')) : usual(url),
    );
    await cancelHandoff();

    const said = await screen.findByTestId('reread-state');
    expect(said).toHaveAttribute('role', 'alert');
    expect(said).toHaveTextContent('Chưa đọc lại được Vụ việc');
    expect(cell('field-name').value).toBe('Tên đang gõ dở');
    expect(screen.getByTestId('btn-save')).toBeDisabled();

    vi.mocked(api.get).mockImplementation(usual);
    served.row = { ...VERIFYING, doiTuongToChuc: 'Tổ chức mới', updatedAt: NEWER };
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-reread-retry'));
    });
    await waitFor(() => expect(screen.queryByTestId('reread-state')).toBeNull());
    expect(cell('field-name').value).toBe('Tên đang gõ dở');
    expect(cell('field-doiTuongToChuc').value).toBe('Tổ chức mới');
    expect(screen.getByTestId('btn-save')).not.toBeDisabled();
  });

  it('while the record is being read again, neither F2 nor "Cập nhật" sends the old stamp', async () => {
    serve(VERIFYING);
    vi.mocked(api.put).mockResolvedValue({ data: { data: { id: 'inc-1', updatedAt: NEWER } } });
    await renderForm();
    type('field-name', 'Tên đang gõ dở');
    const usual = vi.mocked(api.get).getMockImplementation()!;
    let answer: () => void = () => {};
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/incidents/inc-1'
        ? new Promise((resolve) => {
            answer = () => resolve({ data: { success: true, data: { ...VERIFYING, updatedAt: NEWER } } });
          })
        : usual(url),
    );
    await cancelHandoff();

    const said = screen.getByTestId('reread-state');
    expect(said).toHaveAttribute('role', 'status');
    expect(said).toHaveTextContent('Đang đọc lại Vụ việc');
    expect(screen.getByTestId('btn-save')).toBeDisabled();
    expect(screen.getByTestId('btn-save-top')).toBeDisabled();
    expect(screen.getByTestId('btn-suspend-incident')).toBeDisabled();
    await act(async () => {
      pressSave();
    });
    await act(async () => {
      fireEvent.submit(screen.getByTestId('field-name').closest('form')!);
    });
    expect(api.put).not.toHaveBeenCalled();

    await act(async () => {
      answer();
    });
    expect(screen.queryByTestId('reread-state')).toBeNull();
    await act(async () => {
      pressSave();
    });
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.put).mock.calls[0][1]).toHaveProperty('expectedUpdatedAt', NEWER);
  });

  it('two old-layout cells are two cells: each person\'s change stays, and both are saved', async () => {
    const row = { ...VERIFYING, metadata: { nhapVaoVuViecSo: '1/A', lenhNhapKho: '1/K' } };
    serve(row);
    vi.mocked(api.put).mockResolvedValue({ data: { data: { id: 'inc-1', updatedAt: NEWER } } });
    await renderForm();
    fireEvent.click(screen.getByTestId('tab-nut-incident'));
    type('field-legacyExtra.nhapVaoVuViecSo', 'Số tôi đang sửa');
    served.row = { ...row, metadata: { nhapVaoVuViecSo: '1/A', lenhNhapKho: 'Lệnh người khác sửa' }, updatedAt: NEWER };
    await cancelHandoff();

    await waitFor(() => expect(cell('field-legacyExtra.lenhNhapKho').value).toBe('Lệnh người khác sửa'));
    expect(cell('field-legacyExtra.nhapVaoVuViecSo').value).toBe('Số tôi đang sửa');
    expect(screen.queryByTestId('reread-notice')).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-save'));
    });
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({
      metadata: { nhapVaoVuViecSo: 'Số tôi đang sửa', lenhNhapKho: 'Lệnh người khác sửa' },
      expectedUpdatedAt: NEWER,
    });
  });

  it('the same old-layout cell changed by both keeps what was typed and says so', async () => {
    serve({ ...VERIFYING, metadata: { lenhNhapKho: '1/K' } });
    await renderForm();
    fireEvent.click(screen.getByTestId('tab-nut-incident'));
    type('field-legacyExtra.lenhNhapKho', 'Lệnh tôi đang sửa');
    served.row = { ...VERIFYING, metadata: { lenhNhapKho: 'Lệnh người khác sửa' }, updatedAt: NEWER };
    await cancelHandoff();

    expect(await screen.findByTestId('reread-notice')).toHaveTextContent('người khác vừa sửa');
    expect(cell('field-legacyExtra.lenhNhapKho').value).toBe('Lệnh tôi đang sửa');
  });

  it('"Ngày viết đơn" is one cell: a typed text is never paired with another person\'s date', async () => {
    serve(VERIFYING);
    vi.mocked(api.put).mockResolvedValue({ data: { data: { id: 'inc-1', updatedAt: NEWER } } });
    await renderForm();
    type('field-ngayVietDon', 'khoảng đầu năm');
    served.row = { ...VERIFYING, ngayVietDon: '2026-03-05T00:00:00.000Z', ngayVietDonEdtf: '2026-03-05', updatedAt: NEWER };
    await cancelHandoff();

    expect(await screen.findByTestId('reread-notice')).toHaveTextContent('người khác vừa sửa');
    expect(cell('field-ngayVietDon').value).toBe('khoảng đầu năm');
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-save'));
    });
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({
      ngayVietDonChu: 'khoảng đầu năm',
      ngayVietDon: null,
      ngayVietDonEdtf: null,
    });
  });

  it('the source type and its source are one choice: another person\'s source is not emptied unsaid', async () => {
    const row = { ...VERIFYING, loaiDonVu: 'TO_GIAC' };
    serve(row);
    await renderForm();
    fireEvent.click(screen.getByTestId('field-loaiDonVu-trigger'));
    fireEvent.click(await screen.findByTestId('field-loaiDonVu-option-KIEN_NGHI_KHOI_TO'));
    served.row = { ...row, nguonPhatTin: 'CA_NHAN_TO_GIAC', updatedAt: NEWER };
    await cancelHandoff();

    expect(await screen.findByTestId('reread-notice')).toHaveTextContent('người khác vừa sửa');
  });

  it('of two reads that overlap, the answer of the later one stays', async () => {
    serve(VERIFYING);
    await renderForm();
    const answers: ((row: Record<string, unknown>) => void)[] = [];
    const usual = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/incidents/inc-1'
        ? new Promise((resolve) => answers.push((row) => resolve({ data: { success: true, data: row } })))
        : usual(url),
    );
    await cancelHandoff();
    await cancelHandoff();
    expect(incidentCalls()).toHaveLength(3);

    await act(async () => {
      answers[1]({ ...VERIFYING, name: 'Lần đọc sau', updatedAt: NEWER });
    });
    await act(async () => {
      answers[0]({ ...VERIFYING, name: 'Lần đọc trước', updatedAt: NEWER });
    });
    expect(cell('field-name').value).toBe('Lần đọc sau');
  });
});

describe('IncidentFormPage: "Lưu rồi tạm đình chỉ" at the edges', () => {
  it('on the view screen reached by "Back" the notice leads to the edit screen instead of a dead button', async () => {
    serve(VERIFYING);
    vi.mocked(api.put).mockResolvedValue({ data: { data: { id: 'inc-1', updatedAt: NEWER } } });
    await renderForm(['/vu-viec/inc-1', '/vu-viec/inc-1/edit']);
    type('field-name', 'Tên đang gõ dở');
    fireEvent.click(screen.getByTestId('btn-suspend-incident'));
    fireEvent.click(screen.getByTestId('go-back'));

    expect(screen.queryByTestId('btn-save-then-suspend')).toBeNull();
    expect(screen.getByTestId('suspend-save-first')).toHaveTextContent('màn sửa');
    fireEvent.click(screen.getByTestId('btn-open-to-save'));
    expect(cell('field-name').value).toBe('Tên đang gõ dở');
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-save-then-suspend'));
    });
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId('suspend-decision-number')).toBeInTheDocument();
  });

  it('text typed while the save is on its way keeps the dialog closed, with the notice', async () => {
    serve(VERIFYING);
    let answer: () => void = () => {};
    vi.mocked(api.put).mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = () => resolve({ data: { data: { id: 'inc-1', updatedAt: NEWER } } });
        }),
    );
    await renderForm();
    type('field-name', 'Tên đã sửa');
    fireEvent.click(screen.getByTestId('btn-suspend-incident'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-save-then-suspend'));
    });
    type('field-name', 'Tên đã sửa, gõ thêm');
    await act(async () => {
      answer();
    });

    expect(screen.queryByTestId('suspend-incident-dialog')).toBeNull();
    expect(screen.getByTestId('suspend-save-first')).toBeInTheDocument();
    expect(cell('field-name').value).toBe('Tên đã sửa, gõ thêm');
  });
});
