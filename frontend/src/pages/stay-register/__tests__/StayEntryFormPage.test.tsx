import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AxiosError, AxiosHeaders } from 'axios';
import { api } from '@/lib/api';
import { stayRegisterApi } from '@/features/stay-register/api';
import type { StayEntryDetail } from '@/features/stay-register/types';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { CATALOG_LEGAL } from '@/shared/catalog/catalog.generated';
import { StayRecordKind, StayRegisterKind, StaySource } from '@/shared/enums/generated';
import StayEntryFormPage from '../StayEntryFormPage';

vi.mock('@/features/stay-register/api', async (orig) => {
  const real = await orig<typeof import('@/features/stay-register/api')>();
  return {
    ...real,
    stayRegisterApi: {
      list: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      deletionImpact: vi.fn(),
      remove: vi.fn(),
      restore: vi.fn(),
    },
  };
});
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));
const held = vi.hoisted(() => ({ permissions: null as string[] | null }));
vi.mock('@/hooks/usePermission', () => ({ usePermission: () => ({ permissions: held.permissions }) }));
vi.mock('@/stores/auth.store', () => ({
  authStore: { getUser: () => ({ id: 'u1', primaryTeam: { teamId: 't1', teamName: 'Đội 1' } }) },
}));

const stay = vi.mocked(stayRegisterApi);
const { SUSPENSION, DISCONTINUATION } = StayRegisterKind;
const { INCIDENT, CASE } = StayRecordKind;

const CRIMES = [
  { id: 'c173', code: 'D173', name: 'Tội trộm cắp tài sản', pc02Relevant: true, articleNo: 173, defaultSeverity: null, abbreviation: 'TCTS' },
];

function serveLookups() {
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url === '/teams/options') return { data: [{ id: 't1', name: 'Đội 1', wardId: null }, { id: 't2', name: 'Đội 2', wardId: null }] };
    if (url.startsWith('/crimes')) return { data: { data: CRIMES } };
    if (url === '/directories') return { data: { data: [{ id: 'fs1', name: 'Kiểm diện' }] } };
    if (url === '/admin/users') return { data: { data: [{ id: 'o1', firstName: 'An', lastName: 'Nguyễn Văn' }], total: 1 } };
    return { data: [] };
  });
}

function detail(over: Partial<StayEntryDetail> = {}): StayEntryDetail {
  return {
    id: 'e1',
    code: 'TDC-2026-00007',
    register: SUSPENSION,
    recordKind: INCIDENT,
    incidentId: null,
    caseId: null,
    source: StaySource.MANUAL,
    importBatchId: null,
    sequenceNo: 1,
    status: 'ACTIVE',
    previousStatus: null,
    previousInvestigationPhase: null,
    crimeId: 'c173',
    crimeAbbreviation: 'TCTS',
    content: 'Mất xe máy tại chợ',
    receivedOn: '2026-01-05T00:00:00.000Z',
    occurredOn: null,
    severity: null,
    assignmentDecisionNumber: null,
    assignmentDecisionDate: null,
    prosecutionDecisionNumber: null,
    prosecutionDecisionDate: null,
    decisionNumber: '22/QĐ',
    decisionDate: '2026-03-03T00:00:00.000Z',
    reasonCodes: [],
    legalBasisClause: null,
    legalBasisContent: null,
    limitationEndsOn: null,
    limitationMode: 'BY_OCCURRENCE',
    limitationAdjustReason: null,
    fileStatusId: null,
    resolutionResultId: null,
    assignedTeamId: 't1',
    custodyOfficerId: null,
    custodyOfficerName: null,
    missingInfo: false,
    missingDecision: false,
    officerUnassigned: false,
    divergesFromRecord: false,
    everLinked: false,
    expiryConfirmed: false,
    note: 'ghi chú cũ',
    restoreDecisionNumber: null,
    restoreDecisionDate: null,
    restoreBasis: null,
    restoreResult: null,
    expiryDecisionNumber: null,
    expiryDecisionDate: null,
    expiryResult: null,
    expiryReason: null,
    endedAt: null,
    previousEntryId: null,
    mergedIntoId: null,
    archivedAt: null,
    archivedById: null,
    createdById: 'u1',
    createdAt: '2026-03-03T01:00:00.000Z',
    updatedAt: '2026-03-03T01:00:00.000Z',
    accused: [],
    ...over,
  } as StayEntryDetail;
}

function refusal(status: number, code: string, details: unknown[] = []) {
  const headers = new AxiosHeaders();
  return new AxiosError('x', 'ERR', { headers }, null, {
    status,
    statusText: '',
    headers,
    config: { headers },
    data: { error: { code, details } },
  });
}

function Where() {
  const location = useLocation();
  return (
    <output data-testid="where" data-state={JSON.stringify(location.state ?? null)}>
      {location.pathname + location.search}
    </output>
  );
}

function renderAt(path: string) {
  const routesOf = (list: string, register: StayRegisterKind) => [
    <Route key={`${list}-l`} path={list} element={<Where />} />,
    <Route key={`${list}-n`} path={`${list}/new`} element={<StayEntryFormPage register={register} mode="create" />} />,
    <Route
      key={`${list}-v`}
      path={`${list}/:id`}
      element={
        <>
          <StayEntryFormPage key="view" register={register} mode="view" />
          <Where />
        </>
      }
    />,
    <Route
      key={`${list}-e`}
      path={`${list}/:id/edit`}
      element={
        <>
          <StayEntryFormPage key="edit" register={register} mode="edit" />
          <Where />
        </>
      }
    />,
  ];
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          {routesOf('/so-tam-dinh-chi', SUSPENSION)}
          {routesOf('/so-dinh-chi', DISCONTINUATION)}
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function choose(testId: string, value: string) {
  fireEvent.click(await screen.findByTestId(`${testId}-trigger`));
  fireEvent.click(await screen.findByTestId(`${testId}-option-${value}`));
}

const type = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), { target: { value } });
const press = (key: string) => fireEvent.keyDown(document.body, { key, code: key });

/** The six required cells of SDC-02-04, typed as the person types them. */
async function fillRequired() {
  await choose('stay-recordKind', INCIDENT);
  fireEvent.click(await screen.findByTestId('stay-crimeId-trigger'));
  fireEvent.click(await screen.findByTestId('stay-crimeId-option-D173'));
  type('stay-content', 'Trộm cắp xe máy tại hẻm 12');
  type('stay-decisionNumber', '105/QĐ');
  type('stay-decisionDate', '2026-06-02');
  await waitFor(() => expect(screen.getByTestId('stay-assignedTeamId')).toHaveTextContent('Đội 1'));
}

beforeEach(() => {
  vi.resetAllMocks();
  held.permissions = null;
  sessionStorage.clear();
  serveLookups();
});
afterEach(() => vi.restoreAllMocks());

describe('the three modes and their titles (AC-11)', () => {
  it.each([
    ['/so-tam-dinh-chi/new', L.titles[SUSPENSION].create],
    ['/so-tam-dinh-chi/e1', L.titles[SUSPENSION].view],
    ['/so-tam-dinh-chi/e1/edit', L.titles[SUSPENSION].edit],
    ['/so-dinh-chi/new', L.titles[DISCONTINUATION].create],
    ['/so-dinh-chi/e1', L.titles[DISCONTINUATION].view],
    ['/so-dinh-chi/e1/edit', L.titles[DISCONTINUATION].edit],
  ])('%s is titled "%s"', async (path, title) => {
    stay.get.mockResolvedValue(detail());
    renderAt(path);
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
  });

  it('has the action bar on top and at the bottom', async () => {
    renderAt('/so-tam-dinh-chi/new');
    expect(await screen.findByTestId('stay-save')).toBeInTheDocument();
    expect(screen.getByTestId('stay-save-bottom')).toBeInTheDocument();
  });

  it('reading: every cell read-only, the "viewing" strip, and Sửa opens the same entry to edit', async () => {
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByText(L.form.viewing)).toBeInTheDocument();
    expect(screen.getByTestId('stay-content')).toHaveAttribute('readonly');
    expect(screen.getByTestId('stay-note')).toHaveAttribute('readonly');
    expect(screen.getByTestId('stay-decisionDate')).toHaveAttribute('readonly');
    expect(screen.queryByTestId('stay-save')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('stay-edit'));
    expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/e1/edit');
  });

  it('reading without the permission to edit: no Sửa', async () => {
    held.permissions = ['read:SuspensionEntry'];
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByText(L.form.subtitle('TDC-2026-00007'));
    expect(screen.queryByTestId('stay-edit')).not.toBeInTheDocument();
    expect(screen.queryByText(L.form.viewing)).not.toBeInTheDocument();
  });

  it('an entry that cannot be read: its own message and a way back to the list', async () => {
    stay.get.mockRejectedValue(refusal(404, 'STAY_ENTRY_NOT_FOUND'));
    renderAt('/so-tam-dinh-chi/zz');
    expect(await screen.findByRole('alert')).toHaveTextContent(L.errors.STAY_ENTRY_NOT_FOUND);
    fireEvent.click(screen.getByRole('button', { name: L.form.backToList }));
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/so-tam-dinh-chi$/);
  });
});

describe('a new entry typed by hand (AC-13, AC-18)', () => {
  it('marks exactly the six required cells with *', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    for (const field of ['recordKind', 'crimeId', 'content', 'decisionNumber', 'decisionDate', 'assignedTeamId']) {
      expect(screen.getByTestId(`stay-field-${field}`), field).toHaveTextContent('*');
    }
    for (const field of ['custodyOfficerId', 'fileStatusId', 'note', 'receivedOn', 'crimeAbbreviation']) {
      expect(screen.getByTestId(`stay-field-${field}`), field).not.toHaveTextContent('*');
    }
  });

  it('has no cell for the record it would come from', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    expect(screen.queryAllByTestId(/^stay-(field-)?(incidentId|caseId)/)).toHaveLength(0);
    expect(screen.queryByText(/hồ sơ gốc/i)).not.toBeInTheDocument();
  });

  it('defaults the custody unit to the person\'s team', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await waitFor(() => expect(screen.getByTestId('stay-assignedTeamId')).toHaveTextContent('Đội 1'));
  });

  it('shows the assignment decision for an incident and the prosecution decision for a case', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await choose('stay-recordKind', INCIDENT);
    expect(screen.getByTestId('stay-assignmentDecisionNumber')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-prosecutionDecisionNumber')).not.toBeInTheDocument();
    type('stay-content', 'giữ khi đổi loại');
    await choose('stay-recordKind', CASE);
    expect(screen.getByTestId('stay-prosecutionDecisionNumber')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-assignmentDecisionNumber')).not.toBeInTheDocument();
    expect(screen.getByTestId('stay-content')).toHaveValue('giữ khi đổi loại');
  });

  it('fills the abbreviation from the article chosen', async () => {
    renderAt('/so-tam-dinh-chi/new');
    fireEvent.click(await screen.findByTestId('stay-crimeId-trigger'));
    fireEvent.click(await screen.findByTestId('stay-crimeId-option-D173'));
    expect(screen.getByTestId('stay-crimeAbbreviation')).toHaveValue('TCTS');
  });

  it('the discontinuation register holds cases only: the kind is fixed', async () => {
    renderAt('/so-dinh-chi/new');
    expect(await screen.findByTestId('stay-recordKind')).toHaveTextContent(L.list.kinds[CASE]);
    expect(screen.getByTestId('stay-prosecutionDecisionNumber')).toBeInTheDocument();
  });

  it('F2 with cells missing sends nothing: each error next to its cell, in the summary, and what was typed stays', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    type('stay-content', 'Thử phím tắt');
    type('stay-note', 'sổ giấy quyển 3');
    press('F2');
    const summary = await screen.findByTestId('stay-errors');
    expect(stay.create).not.toHaveBeenCalled();
    for (const field of ['recordKind', 'crimeId', 'decisionNumber', 'decisionDate']) {
      expect(within(screen.getByTestId(`stay-field-${field}`)).getByText(L.form.required), field).toBeInTheDocument();
    }
    expect(within(screen.getByTestId('stay-field-content')).queryByText(L.form.required)).not.toBeInTheDocument();
    expect(within(summary).getAllByRole('button')).toHaveLength(4);
    expect(screen.getByTestId('stay-content')).toHaveValue('Thử phím tắt');
    expect(screen.getByTestId('stay-note')).toHaveValue('sổ giấy quyển 3');
  });

  it('saves with a request key, then goes to the list of its kind with the new row to highlight (AC-16)', async () => {
    stay.create.mockResolvedValue({ entry: { ...detail(), id: 'new1', code: 'TDC-2026-00042' }, created: true });
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    type('stay-note', 'sổ giấy');
    fireEvent.click(screen.getByTestId('stay-save'));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi?stdc_loai=INCIDENT'));
    expect(stay.create).toHaveBeenCalledTimes(1);
    const sent = stay.create.mock.calls[0][0];
    expect(sent).toMatchObject({
      register: SUSPENSION,
      recordKind: INCIDENT,
      crimeId: 'c173',
      crimeAbbreviation: 'TCTS',
      content: 'Trộm cắp xe máy tại hẻm 12',
      decisionNumber: '105/QĐ',
      decisionDate: '2026-06-02',
      assignedTeamId: 't1',
      note: 'sổ giấy',
    });
    expect(sent.requestKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(screen.getByTestId('where').dataset.state!)).toEqual({
      stayEntrySaved: { id: 'new1', code: 'TDC-2026-00042' },
    });
  });

  it('F2 twice while the first save runs sends one save, the button locked meanwhile (AC-16)', async () => {
    let answer!: (value: Awaited<ReturnType<typeof stay.create>>) => void;
    stay.create.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    press('F2');
    press('F2');
    fireEvent.click(screen.getByTestId('stay-save'));
    await waitFor(() => expect(screen.getByTestId('stay-save')).toBeDisabled());
    expect(screen.getByTestId('stay-save')).toHaveTextContent(L.form.saving);
    expect(stay.create).toHaveBeenCalledTimes(1);
    await act(async () => answer({ entry: { ...detail(), id: 'n', code: 'TDC-2026-00043' }, created: true }));
  });

  it('a save lost to the network says so, keeps every cell, and the retry carries the same request key', async () => {
    const headers = new AxiosHeaders();
    stay.create.mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK', { headers }));
    stay.create.mockResolvedValueOnce({ entry: { ...detail(), id: 'n', code: 'TDC-2026-00044' }, created: false });
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    press('F2');
    expect(await screen.findByText(L.networkError)).toBeInTheDocument();
    expect(screen.getByTestId('stay-content')).toHaveValue('Trộm cắp xe máy tại hẻm 12');
    press('F2');
    await waitFor(() => expect(stay.create).toHaveBeenCalledTimes(2));
    expect(stay.create.mock.calls[1][0].requestKey).toBe(stay.create.mock.calls[0][0].requestKey);
  });

  it('a rule of the server is said next to its cell, the data kept', async () => {
    stay.create.mockRejectedValue(refusal(400, 'STAY_DECISION_DATE_IN_FUTURE', [{ field: 'decisionDate' }]));
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    press('F2');
    const cell = screen.getByTestId('stay-field-decisionDate');
    expect(await within(cell).findByText(L.errors.STAY_DECISION_DATE_IN_FUTURE)).toBeInTheDocument();
    expect(screen.getByTestId('stay-decisionDate')).toHaveValue('2026-06-02');
  });
});

describe('the same decision already in the register (AC-17)', () => {
  it('asks: "Mở bản ghi đã có" opens it, nothing created', async () => {
    stay.create.mockRejectedValue(refusal(409, 'STAY_DUPLICATE_DECISION', [{ entryId: 'e9', code: 'TDC-2026-00001' }]));
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    press('F2');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(L.form.duplicate.message('TDC-2026-00001'));
    stay.get.mockResolvedValue(detail({ id: 'e9', code: 'TDC-2026-00001' }));
    fireEvent.click(within(dialog).getByRole('button', { name: L.form.duplicate.open }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/e9'));
    expect(stay.create).toHaveBeenCalledTimes(1);
  });

  it('"Vẫn lưu" saves again with the confirmation and the same request key', async () => {
    stay.create
      .mockRejectedValueOnce(refusal(409, 'STAY_DUPLICATE_DECISION', [{ entryId: 'e9', code: 'TDC-2026-00001' }]))
      .mockResolvedValueOnce({ entry: { ...detail(), id: 'n2', code: 'TDC-2026-00050' }, created: true });
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    press('F2');
    fireEvent.click(await screen.findByRole('button', { name: L.form.duplicate.saveAnyway }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi?stdc_loai=INCIDENT'));
    expect(stay.create.mock.calls[1][0]).toMatchObject({ confirmDuplicate: true, requestKey: stay.create.mock.calls[0][0].requestKey });
  });

  it('an entry out of sight is not offered to open, saving anyway still is', async () => {
    stay.create.mockRejectedValue(refusal(409, 'STAY_DUPLICATE_DECISION', [{ visible: false }]));
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    press('F2');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(L.form.duplicate.hidden);
    expect(within(dialog).queryByRole('button', { name: L.form.duplicate.open })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: L.form.duplicate.back }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('stay-decisionNumber')).toHaveValue('105/QĐ');
  });
});

describe('editing an entry (AC-13, AC-20)', () => {
  it('sends only the cells changed, with the stamp read, then goes back to the list', async () => {
    stay.get.mockResolvedValue(detail());
    stay.update.mockResolvedValue({ ...detail(), updatedAt: '2026-03-04T00:00:00.000Z' });
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('ghi chú cũ');
    type('stay-note', 'ghi chú của cb1');
    press('F2');
    await waitFor(() => expect(stay.update).toHaveBeenCalledWith('e1', { note: 'ghi chú của cb1' }, '2026-03-03T01:00:00.000Z'));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi?stdc_loai=INCIDENT'));
    expect(JSON.parse(screen.getByTestId('where').dataset.state!)).toEqual({
      stayEntrySaved: { id: 'e1', code: 'TDC-2026-00007' },
    });
  });

  it('an entry flagged "Thiếu thông tin" saves when only other cells change', async () => {
    stay.get.mockResolvedValue(detail({ source: StaySource.FROM_INCIDENT, missingInfo: true, content: null, crimeId: null }));
    stay.update.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('ghi chú cũ');
    type('stay-note', 'đã đối chiếu sổ giấy');
    press('F2');
    await waitFor(() => expect(stay.update).toHaveBeenCalledWith('e1', { note: 'đã đối chiếu sổ giấy' }, expect.any(String)));
  });

  it('a required cell emptied is refused next to it', async () => {
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('Mất xe máy tại chợ');
    type('stay-content', '');
    press('F2');
    expect(await within(screen.getByTestId('stay-field-content')).findByText(L.form.required)).toBeInTheDocument();
    expect(stay.update).not.toHaveBeenCalled();
  });

  it('changed meanwhile by someone else: says so with a reload, which reads the entry again (AC-20)', async () => {
    stay.get.mockResolvedValueOnce(detail());
    stay.update.mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('ghi chú cũ');
    type('stay-note', 'của tt1');
    press('F2');
    const banner = await screen.findByTestId('stay-conflict');
    expect(banner).toHaveTextContent(L.form.changed.title);
    // SDC-04-07: the person is told in these words, by the heading and by the message under it.
    expect(within(banner).getByText(/^Bản ghi đã thay đổi do người khác/)).toBeInTheDocument();
    expect(within(banner).getByText(/^Bản ghi đã thay đổi: có người khác/)).toBeInTheDocument();
    expect(screen.getByTestId('stay-note')).toHaveValue('của tt1');
    stay.get.mockResolvedValueOnce(detail({ note: 'ghi chú của cb1', updatedAt: '2026-03-05T00:00:00.000Z' }));
    fireEvent.click(within(banner).getByRole('button', { name: L.form.changed.reload }));
    expect(await screen.findByDisplayValue('ghi chú của cb1')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-conflict')).not.toBeInTheDocument();
  });

  it('the kind of record is not editable', async () => {
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('ghi chú cũ');
    expect(screen.getByTestId('stay-recordKind-trigger')).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('leaving the form (AC-11)', () => {
  it('Esc with nothing typed goes back to the list without asking', async () => {
    const asked = vi.spyOn(window, 'confirm');
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    press('Escape');
    expect(asked).not.toHaveBeenCalled();
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/so-tam-dinh-chi$/);
  });

  it('Esc after typing asks; staying keeps what was typed', async () => {
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    type('stay-content', 'Thử phím tắt');
    press('Escape');
    expect(asked).toHaveBeenCalledWith(L.form.cancelConfirm);
    expect(screen.getByTestId('stay-content')).toHaveValue('Thử phím tắt');
  });

  it('F8 empties the new form after asking', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    type('stay-content', 'Thử');
    press('F8');
    expect(screen.getByTestId('stay-content')).toHaveValue('');
  });
});

describe('deleting an entry (AC-70)', () => {
  it('F3 asks with the code, the accused and the review rows, then deletes with the stamp and goes to the list', async () => {
    stay.get.mockResolvedValue(detail());
    stay.deletionImpact.mockResolvedValue({ id: 'e1', code: 'TDC-2026-00007', accusedCount: 2, reviewCount: 3, updatedAt: '2026-03-03T02:00:00.000Z' });
    stay.remove.mockResolvedValue({ id: 'e1', code: 'TDC-2026-00007', accusedCount: 2, reviewCount: 3 });
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByText(L.form.viewing);
    press('F3');
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(L.form.remove.message('TDC-2026-00007', 2, 3))).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: L.form.remove.confirm }));
    await waitFor(() => expect(stay.remove).toHaveBeenCalledWith('e1', '2026-03-03T02:00:00.000Z'));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi?stdc_loai=INCIDENT'));
    expect(JSON.parse(screen.getByTestId('where').dataset.state!)).toEqual({ stayEntryDeleted: { code: 'TDC-2026-00007' } });
  });

  it('a refused delete is said in the dialog, nothing left', async () => {
    stay.get.mockResolvedValue(detail());
    stay.deletionImpact.mockResolvedValue({ id: 'e1', code: 'TDC-2026-00007', accusedCount: 0, reviewCount: 0, updatedAt: 'x' });
    stay.remove.mockRejectedValue(refusal(400, 'STAY_DELETE_EVER_LINKED'));
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-delete'));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(L.form.remove.message('TDC-2026-00007', 0, 0));
    fireEvent.click(within(dialog).getByRole('button', { name: L.form.remove.confirm }));
    expect(await within(dialog).findByText(L.errors.STAY_DELETE_EVER_LINKED)).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/e1');
  });

  it('opened again, it cannot be confirmed with the count of the opening before', async () => {
    stay.get.mockResolvedValue(detail());
    const counted = { id: 'e1', code: 'TDC-2026-00007', accusedCount: 0, reviewCount: 0, updatedAt: 'x' };
    stay.deletionImpact.mockResolvedValueOnce(counted).mockReturnValue(new Promise(() => {}));
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-delete'));
    const first = await screen.findByRole('dialog');
    await within(first).findByText(L.form.remove.message('TDC-2026-00007', 0, 0));
    fireEvent.click(within(first).getByRole('button', { name: L.form.remove.cancel }));
    // The cache of a closed dialog is dropped on the next tick, sooner than a person can open it again.
    await act(() => new Promise<void>((done) => setTimeout(done, 10)));

    fireEvent.click(screen.getByTestId('stay-delete'));
    const second = await screen.findByRole('dialog');
    expect(within(second).getByText(L.form.remove.counting)).toBeInTheDocument();
    expect(within(second).getByRole('button', { name: L.form.remove.confirm })).toBeDisabled();
  });

  it.each([
    ['linked once', { everLinked: true }],
    ['ended', { status: 'RESTORED' as const }],
    ['opened from a record', { source: StaySource.FROM_INCIDENT }],
  ])('an entry %s offers no delete', async (_, over) => {
    stay.get.mockResolvedValue(detail(over));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByText(L.form.subtitle('TDC-2026-00007'));
    expect(screen.queryByTestId('stay-delete')).not.toBeInTheDocument();
    press('F3');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('without the permission to delete: no delete', async () => {
    held.permissions = ['read:SuspensionEntry', 'edit:SuspensionEntry'];
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByText(L.form.viewing);
    expect(screen.queryByTestId('stay-delete')).not.toBeInTheDocument();
  });
});

describe('fix round 1', () => {
  const lost = () => new AxiosError('Network Error', 'ERR_NETWORK', { headers: new AxiosHeaders() });

  it('F8 starts another entry with another request key (I-1)', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    stay.create.mockRejectedValueOnce(lost()).mockResolvedValueOnce({ entry: { ...detail(), id: 'n', code: 'TDC-2026-00060' }, created: true });
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    press('F2');
    await screen.findByText(L.networkError);
    press('F8');
    await fillRequired();
    press('F2');
    await waitFor(() => expect(stay.create).toHaveBeenCalledTimes(2));
    expect(stay.create.mock.calls[1][0].requestKey).not.toBe(stay.create.mock.calls[0][0].requestKey);
  });

  it('a repeat answered with the entry of an earlier save, for other data, is said and never reported as saved (I-1)', async () => {
    stay.create
      .mockRejectedValueOnce(lost())
      .mockResolvedValueOnce({ entry: { ...detail(), id: 'old', code: 'TDC-2026-00061' }, created: false })
      .mockResolvedValueOnce({ entry: { ...detail(), id: 'new', code: 'TDC-2026-00062' }, created: true });
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    press('F2');
    await screen.findByText(L.networkError);
    type('stay-content', 'Một vụ khác');
    press('F2');
    const notice = await screen.findByTestId('stay-replayed');
    expect(notice).toHaveTextContent(L.form.replayed('TDC-2026-00061'));
    expect(screen.queryByTestId('where')).not.toBeInTheDocument();
    expect(screen.getByTestId('stay-content')).toHaveValue('Một vụ khác');
    // The next save is a new entry: a new key.
    press('F2');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi'));
    expect(stay.create.mock.calls[2][0].requestKey).not.toBe(stay.create.mock.calls[1][0].requestKey);
  });

  it('the replay notice opens the entry that was created (I-1)', async () => {
    stay.create
      .mockRejectedValueOnce(lost())
      .mockResolvedValueOnce({ entry: { ...detail(), id: 'old', code: 'TDC-2026-00061' }, created: false });
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    press('F2');
    await screen.findByText(L.networkError);
    type('stay-content', 'Một vụ khác');
    press('F2');
    stay.get.mockResolvedValue(detail({ id: 'old', code: 'TDC-2026-00061' }));
    fireEvent.click(await screen.findByRole('button', { name: L.form.openEntry('TDC-2026-00061') }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/old'));
  });

  it('shows stored values no longer offered for choosing, by the names the entry carries (I-3)', async () => {
    stay.get.mockResolvedValue(
      detail({
        crimeId: 'c-old',
        crime: { articleNo: 999, name: 'Tội đã ngừng' },
        assignedTeamId: 't-old',
        assignedTeam: { name: 'Đội đã gộp' },
        custodyOfficerId: 'o-old',
        custodyOfficer: { firstName: 'Bình', lastName: 'Trần Văn', username: 'binhtv' },
        fileStatusId: 'fs-old',
        fileStatus: { name: 'Tình trạng đã ẩn' },
        resolutionResultId: 'rr-old',
        resolutionResult: { name: 'Kết quả đã ẩn' },
      }),
    );
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByText(L.form.viewing);
    await waitFor(() => expect(screen.getByTestId('stay-assignedTeamId')).toHaveTextContent('Đội đã gộp'));
    expect(screen.getByTestId('stay-custodyOfficerId')).toHaveTextContent('Trần Văn Bình');
    expect(screen.getByTestId('stay-fileStatusId')).toHaveTextContent('Tình trạng đã ẩn');
    expect(screen.getByTestId('stay-resolutionResultId')).toHaveTextContent('Kết quả đã ẩn');
    expect(screen.getByTestId('stay-crimeId-trigger')).toHaveTextContent(L.list.crime(999, 'Tội đã ngừng'));
  });

  it('an officer kept as a name only is shown as that name (BR-37)', async () => {
    stay.get.mockResolvedValue(detail({ custodyOfficerId: null, custodyOfficerName: 'Lê Văn Cũ' }));
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByText(L.form.officerNameOnly('Lê Văn Cũ'))).toBeInTheDocument();
  });

  it('Esc on a case entry goes back to the case tab with the tags the list had (I-4)', async () => {
    sessionStorage.setItem('stay-register:list-search:SUSPENSION', '?stdc_loai=INCIDENT&stdc_page=3&stdc_tk=ma~TDC');
    stay.get.mockResolvedValue(detail({ recordKind: CASE }));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByText(L.form.viewing);
    press('Escape');
    expect(screen.getByTestId('where').textContent).toBe('/so-tam-dinh-chi?stdc_loai=CASE&stdc_tk=ma%7ETDC');
  });

  it('Esc on an entry of the tab the list was on keeps its page (I-4)', async () => {
    sessionStorage.setItem('stay-register:list-search:SUSPENSION', '?stdc_loai=INCIDENT&stdc_page=3');
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByText(L.form.viewing);
    press('Escape');
    expect(screen.getByTestId('where').textContent).toBe('/so-tam-dinh-chi?stdc_loai=INCIDENT&stdc_page=3');
  });

  it('changing the kind of record empties "Kết quả giải quyết" (its list is per kind)', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string, config?: { params?: { type?: string } }) => {
      if (url === '/directories' && config?.params?.type === 'STAY_RESOLUTION_RESULT') {
        return { data: { data: [{ id: 'rr1', name: 'Khởi tố vụ án' }] } };
      }
      return { data: [] };
    });
    renderAt('/so-tam-dinh-chi/new');
    await choose('stay-recordKind', INCIDENT);
    await choose('stay-resolutionResultId', 'rr1');
    expect(screen.getByTestId('stay-resolutionResultId')).toHaveTextContent('Khởi tố vụ án');
    await choose('stay-recordKind', CASE);
    expect(screen.getByTestId('stay-resolutionResultId')).not.toHaveTextContent('Khởi tố vụ án');
  });

  it('an article without an abbreviation leaves the abbreviation typed', async () => {
    CRIMES.push({ id: 'c999', code: 'D999', name: 'Tội không viết tắt', pc02Relevant: true, articleNo: 999, defaultSeverity: null, abbreviation: '' });
    try {
      renderAt('/so-tam-dinh-chi/new');
      await screen.findByTestId('stay-crimeAbbreviation');
      type('stay-crimeAbbreviation', 'TỰ GÕ');
      fireEvent.click(await screen.findByTestId('stay-crimeId-trigger'));
      fireEvent.click(await screen.findByTestId('stay-crimeId-option-D999'));
      expect(screen.getByTestId('stay-crimeAbbreviation')).toHaveValue('TỰ GÕ');
    } finally {
      CRIMES.pop();
    }
  });

  it('text cells take no more than the server keeps', async () => {
    renderAt('/so-tam-dinh-chi/new');
    expect(await screen.findByTestId('stay-content')).toHaveAttribute('maxLength', '20000');
    expect(screen.getByTestId('stay-decisionNumber')).toHaveAttribute('maxLength', '200');
    expect(screen.getByTestId('stay-note')).toHaveAttribute('maxLength', '5000');
  });

  it('a list of choices that cannot be read says so with a retry, not as "no data"', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/teams/options') throw lost();
      return { data: [] };
    });
    renderAt('/so-tam-dinh-chi/new');
    const failed = await screen.findByTestId('stay-assignedTeamId-options-failed');
    expect(failed).toHaveTextContent(L.form.optionsFailed);
    serveLookups();
    fireEvent.click(within(failed).getByRole('button', { name: L.form.retry }));
    await waitFor(() => expect(screen.queryByTestId('stay-assignedTeamId-options-failed')).not.toBeInTheDocument());
  });

  it('without the right to add, the new form is refused with a way back', async () => {
    held.permissions = ['read:SuspensionEntry'];
    renderAt('/so-tam-dinh-chi/new');
    expect(await screen.findByRole('alert')).toHaveTextContent(L.forbidden);
    expect(screen.queryByTestId('stay-save')).not.toBeInTheDocument();
  });

  it('a delete refused because the entry changed offers to load it again', async () => {
    stay.get.mockResolvedValue(detail());
    stay.deletionImpact.mockResolvedValue({ id: 'e1', code: 'TDC-2026-00007', accusedCount: 0, reviewCount: 0, updatedAt: 'x' });
    stay.remove.mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-delete'));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(L.form.remove.message('TDC-2026-00007', 0, 0));
    fireEvent.click(within(dialog).getByRole('button', { name: L.form.remove.confirm }));
    fireEvent.click(await within(dialog).findByRole('button', { name: L.form.changed.reload }));
    await waitFor(() => expect(stay.get).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('fix round 2', () => {
  const lost = () => new AxiosError('Network Error', 'ERR_NETWORK', { headers: new AxiosHeaders() });

  it('A created but lost, B never reached the server, B again answered with A: not reported as saved (I-1)', async () => {
    stay.create
      .mockRejectedValueOnce(lost())
      .mockRejectedValueOnce(lost())
      .mockResolvedValueOnce({ entry: { ...detail(), id: 'a', code: 'TDC-2026-00070' }, created: false });
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    press('F2');
    await screen.findByText(L.networkError);
    type('stay-content', 'Vụ B');
    press('F2');
    await waitFor(() => expect(stay.create).toHaveBeenCalledTimes(2));
    await screen.findByText(L.networkError);
    press('F2');
    expect(await screen.findByTestId('stay-replayed')).toHaveTextContent(L.form.replayed('TDC-2026-00070'));
    expect(screen.queryByTestId('where')).not.toBeInTheDocument();
  });

  it('a refusal known to store nothing does not count as a sent version (I-1)', async () => {
    stay.create
      .mockRejectedValueOnce(refusal(400, 'STAY_DECISION_DATE_IN_FUTURE', [{ field: 'decisionDate' }]))
      .mockRejectedValueOnce(lost())
      .mockResolvedValueOnce({ entry: { ...detail(), id: 'b', code: 'TDC-2026-00071' }, created: false });
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    press('F2');
    await within(screen.getByTestId('stay-field-decisionDate')).findByText(L.errors.STAY_DECISION_DATE_IN_FUTURE);
    type('stay-decisionDate', '2026-06-01');
    press('F2');
    await screen.findByText(L.networkError);
    press('F2');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi?stdc_loai=INCIDENT'));
  });

  it('a new form does not default to a unit the list does not offer: no raw id shown', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/teams/options') return { data: [{ id: 't2', name: 'Đội 2', wardId: null }, { id: 't1', name: 'CA phường', wardId: 'w1' }] };
      return { data: [] };
    });
    renderAt('/so-tam-dinh-chi/new');
    // The list is read: Đội 2 is offered, the person's own (ward) unit is not.
    fireEvent.click(await screen.findByTestId('stay-assignedTeamId-trigger'));
    await screen.findByTestId('stay-assignedTeamId-option-t2');
    expect(screen.queryByTestId('stay-assignedTeamId-option-t1')).not.toBeInTheDocument();
    expect(screen.getByTestId('stay-assignedTeamId-trigger')).not.toHaveTextContent('t1');
    press('F2');
    expect(await within(screen.getByTestId('stay-field-assignedTeamId')).findByText(L.form.required)).toBeInTheDocument();
  });

  it('the list of units not read: the new form shows no raw id for the default', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/teams/options') throw lost();
      return { data: [] };
    });
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-assignedTeamId-options-failed');
    expect(screen.getByTestId('stay-assignedTeamId')).not.toHaveTextContent('t1');
  });

  it('the default unit is set once the list offers it, and is not a change to ask about', async () => {
    const asked = vi.spyOn(window, 'confirm');
    renderAt('/so-tam-dinh-chi/new');
    await waitFor(() => expect(screen.getByTestId('stay-assignedTeamId')).toHaveTextContent('Đội 1'));
    press('Escape');
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('restoring an entry linked to an incident (S-06, AC-32, AC-40)', () => {
  const LINKED = { source: StaySource.FROM_INCIDENT, incidentId: 'i1', everLinked: true, previousStatus: 'DANG_XAC_MINH' };
  const RESTORER = ['read:SuspensionEntry', 'edit:SuspensionEntry', 'restore:SuspensionEntry', 'edit:Incident'];

  function serveIncident() {
    const lookups = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, config?: unknown) =>
      url === '/incidents/i1'
        ? { data: { success: true, data: { id: 'i1', code: '2026-00042', investigatorId: null } } }
        : lookups(url, config as never),
    );
  }

  it('offers "Phục hồi" on an entry in force linked to an incident, to a holder of restore and of the incident edit', async () => {
    held.permissions = RESTORER;
    stay.get.mockResolvedValue(detail(LINKED));
    serveIncident();
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-restore'));
    expect(await screen.findByTestId('restore-target-sentence')).toHaveTextContent(
      'Hồ sơ 2026-00042 sẽ trở về trạng thái Đang xác minh.',
    );
  });

  it.each<[string, Partial<StayEntryDetail>, string[]]>([
    ['without restore', LINKED, ['read:SuspensionEntry', 'edit:Incident']],
    ['without the right to change incidents', LINKED, ['read:SuspensionEntry', 'restore:SuspensionEntry']],
    ['on an entry not linked to an incident', { incidentId: null }, RESTORER],
    ['on a restored entry', { ...LINKED, status: 'RESTORED' }, RESTORER],
    ['on an archived entry', { ...LINKED, archivedAt: '2026-12-01T00:00:00.000Z' }, RESTORER],
  ])('has no "Phục hồi" %s', async (_name, over, permissions) => {
    held.permissions = permissions;
    stay.get.mockResolvedValue(detail(over));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByTestId('stay-form');
    expect(screen.queryByTestId('stay-restore')).not.toBeInTheDocument();
  });

  it('closing the dialog after the restoration reads the entry again, which stays open (S-06)', async () => {
    held.permissions = RESTORER;
    stay.get.mockResolvedValue(detail(LINKED));
    stay.restore.mockResolvedValue({
      entry: detail({ ...LINKED, status: 'RESTORED' }),
      status: 'DANG_XAC_MINH',
      applied: true,
      incident: { id: 'i1', code: '2026-00042' },
    });
    serveIncident();
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-restore'));
    await screen.findByTestId('restore-decision-number');
    type('restore-decision-number', '12/QĐ-PH');
    type('restore-decision-date', '2026-03-10');
    type('restore-basis', 'đã bắt được đối tượng');
    stay.get.mockResolvedValue(detail({ ...LINKED, status: 'RESTORED', updatedAt: '2026-03-11T01:00:00.000Z' }));
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-restore-confirm'));
    });
    expect(await screen.findByTestId('restore-done')).toHaveTextContent('Đã phục hồi, hồ sơ 2026-00042');
    expect(stay.get).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('btn-restore-close'));
    await waitFor(() => expect(stay.get).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByTestId('stay-restore')).not.toBeInTheDocument());
    expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/e1');
  });

  it('a restored entry in edit mode locks every cell but the note, and says so (AC-40)', async () => {
    held.permissions = RESTORER;
    stay.get.mockResolvedValue(detail({ ...LINKED, status: 'RESTORED' }));
    stay.update.mockResolvedValue(detail({ ...LINKED, status: 'RESTORED' }));
    renderAt('/so-tam-dinh-chi/e1/edit');
    expect(await screen.findByTestId('stay-restored-note-only')).toHaveTextContent(L.form.restoredNoteOnly);
    for (const cell of ['stay-content', 'stay-decisionNumber', 'stay-legalBasisClause', 'stay-crimeAbbreviation'])
      expect(screen.getByTestId(cell)).toHaveAttribute('readonly');
    expect(screen.getByTestId('stay-decisionDate')).toHaveAttribute('readonly');
    for (const choice of ['stay-severity', 'stay-assignedTeamId', 'stay-crimeId'])
    {
      const trigger = screen.getByTestId(`${choice}-trigger`);
      expect(trigger.getAttribute('aria-disabled') === 'true' || trigger.hasAttribute('disabled')).toBe(true);
    }
    expect(screen.getByTestId('stay-note')).not.toHaveAttribute('readonly');
    type('stay-note', 'đã lưu hồ sơ giấy tại kho');
    await act(async () => {
      fireEvent.click(screen.getByTestId('stay-save'));
    });
    expect(stay.update).toHaveBeenCalledWith('e1', { note: 'đã lưu hồ sơ giấy tại kho' }, '2026-03-03T01:00:00.000Z');
  });

  it('an entry in force in edit mode keeps every cell open', async () => {
    held.permissions = RESTORER;
    stay.get.mockResolvedValue(detail(LINKED));
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByTestId('stay-form');
    expect(screen.queryByTestId('stay-restored-note-only')).not.toBeInTheDocument();
    expect(screen.getByTestId('stay-content')).not.toHaveAttribute('readonly');
  });
});

describe('"Lý do" on the form (SPEC L3, 7.1)', () => {
  const reasonsOf = (key: 'LY_DO_TAM_DINH_CHI_VU_VIEC' | 'LY_DO_TAM_DINH_CHI_VU_AN') => CATALOG_LEGAL[key];

  it('a new incident entry chooses several reasons of the incident catalogue and saves them', async () => {
    stay.create.mockResolvedValue({ entry: { id: 'e9', code: 'TDC-2026-00009' }, created: true } as never);
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    const [first, second] = reasonsOf('LY_DO_TAM_DINH_CHI_VU_VIEC');
    await choose('stay-reasonCodes', first.code);
    fireEvent.click(screen.getByTestId(`stay-reasonCodes-option-${second.code}`));
    fireEvent.click(screen.getByTestId('stay-save'));
    await waitFor(() => expect(stay.create).toHaveBeenCalled());
    expect(stay.create.mock.calls[0][0].reasonCodes).toEqual([first.code, second.code]);
  });

  it('a case entry offers the case catalogue, and changing the kind empties the choice', async () => {
    renderAt('/so-tam-dinh-chi/new');
    const incidentReason = reasonsOf('LY_DO_TAM_DINH_CHI_VU_VIEC')[0];
    const caseReason = reasonsOf('LY_DO_TAM_DINH_CHI_VU_AN')[0];
    await choose('stay-recordKind', INCIDENT);
    await choose('stay-reasonCodes', incidentReason.code);
    expect(screen.getByTestId(`stay-reasonCodes-chip-${incidentReason.code}`)).toBeInTheDocument();
    // A click elsewhere closes the open list (it listens to the mouse going down).
    fireEvent.mouseDown(document.body);
    await choose('stay-recordKind', CASE);
    expect(screen.queryByTestId(`stay-reasonCodes-chip-${incidentReason.code}`)).not.toBeInTheDocument();
    await choose('stay-reasonCodes', caseReason.code);
    expect(screen.getByTestId(`stay-reasonCodes-chip-${caseReason.code}`)).toHaveTextContent(caseReason.label);
  });

  it('reading an entry shows its reasons and lets nothing be changed; editing sends the new choice', async () => {
    const [first, second] = reasonsOf('LY_DO_TAM_DINH_CHI_VU_VIEC');
    stay.get.mockResolvedValue(detail({ reasonCodes: [first.code] }));
    stay.update.mockResolvedValue({ id: 'e1' } as never);
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId(`stay-reasonCodes-chip-${first.code}`)).toHaveTextContent(first.label);
    expect(screen.getByTestId('stay-reasonCodes-trigger')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByTestId(`stay-reasonCodes-chip-remove-${first.code}`)).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('stay-edit'));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/e1/edit'));
    await choose('stay-reasonCodes', second.code);
    fireEvent.click(screen.getByTestId('stay-save'));
    await waitFor(() => expect(stay.update).toHaveBeenCalled());
    expect(stay.update.mock.calls[0][1]).toEqual({ reasonCodes: [first.code, second.code] });
  });

  it('a restored entry keeps its reasons locked', async () => {
    const [first] = reasonsOf('LY_DO_TAM_DINH_CHI_VU_VIEC');
    stay.get.mockResolvedValue(detail({ reasonCodes: [first.code], status: 'RESTORED' }));
    renderAt('/so-tam-dinh-chi/e1/edit');
    expect(await screen.findByTestId('stay-reasonCodes-trigger')).toHaveAttribute('aria-disabled', 'true');
  });

  it('the discontinuation register has no cell for reasons', async () => {
    renderAt('/so-dinh-chi/new');
    await screen.findByTestId('stay-content');
    expect(screen.queryByTestId('stay-field-reasonCodes')).not.toBeInTheDocument();
  });
});

describe('what the record was and which time this is (BR-04, BR-07, AC-22, AC-31)', () => {
  const history = () => screen.getByTestId('stay-record-history');

  it.each(['/so-tam-dinh-chi/e1', '/so-tam-dinh-chi/e1/edit'])('%s shows both, the status by its name', async (path) => {
    stay.get.mockResolvedValue(detail({ previousStatus: 'DANG_XAC_MINH', sequenceNo: 2 }));
    renderAt(path);
    await screen.findByDisplayValue('ghi chú cũ');
    expect(within(history()).getByText('Trạng thái trước: Đang xác minh')).toBeInTheDocument();
    expect(within(history()).getByText('Lần thứ 2')).toBeInTheDocument();
    expect(history()).not.toHaveTextContent('DANG_XAC_MINH');
  });

  it('the status of a case entry is named from the case statuses', async () => {
    stay.get.mockResolvedValue(detail({ recordKind: CASE, previousStatus: 'DANG_DIEU_TRA' }));
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByText('Trạng thái trước: Đang điều tra')).toBeInTheDocument();
  });

  // SDC-09-05: a loaded entry whose record has no history leaves the cell blank, it does not invent a value.
  it.each([null, 'KHONG_RO'])('previous status %s of an entry about a record: the line is blank, never a code', async (previousStatus) => {
    stay.get.mockResolvedValue(detail({ previousStatus, incidentId: 'i1' }));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByDisplayValue('ghi chú cũ');
    expect(within(history()).getByText('Lần thứ 1')).toBeInTheDocument();
    expect(within(history()).getByText('Trạng thái trước: —')).toBeInTheDocument();
    expect(history()).not.toHaveTextContent('KHONG_RO');
  });

  it('an entry with no source record has no previous status line', async () => {
    stay.get.mockResolvedValue(detail({ previousStatus: null, incidentId: null, caseId: null }));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByDisplayValue('ghi chú cũ');
    expect(history()).not.toHaveTextContent('Trạng thái trước');
  });

  it('a new entry has neither', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    expect(screen.queryByTestId('stay-record-history')).not.toBeInTheDocument();
  });
});
