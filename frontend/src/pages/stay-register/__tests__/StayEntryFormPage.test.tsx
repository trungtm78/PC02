import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AxiosError, AxiosHeaders } from 'axios';
import { api } from '@/lib/api';
import { stayRegisterApi } from '@/features/stay-register/api';
import type { StayEntryDetail, StayLimitationPreview } from '@/features/stay-register/types';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterReview } from '@/locales/stayRegisterReview.vi';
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
      restoreNewRecord: vi.fn(),
      attachableRecords: vi.fn(),
      mergeComparison: vi.fn(),
      attach: vi.fn(),
      merge: vi.fn(),
      previewLimitation: vi.fn(),
      adjustLimitation: vi.fn(),
    },
  };
});
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
const held = vi.hoisted(() => ({ permissions: null as string[] | null }));
vi.mock('@/hooks/usePermission', () => ({ usePermission: () => ({ permissions: held.permissions }) }));
vi.mock('@/stores/auth.store', () => ({
  authStore: { getUser: () => ({ id: 'u1', primaryTeam: { teamId: 't1', teamName: 'Đội 1' } }) },
}));

const stay = vi.mocked(stayRegisterApi);
const { SUSPENSION, DISCONTINUATION } = StayRegisterKind;
const { INCIDENT, CASE } = StayRecordKind;

const unit = (id: string, name: string, writable = true) => ({ id, name, writable });
const officer = (id: string, firstName: string, lastName: string, isActive = true) => ({
  id,
  firstName,
  lastName,
  username: id,
  isActive,
  teams: [],
});
const choicesBody = (over: Partial<{ units: unknown[]; officers: unknown[] }> = {}) => ({
  canCreate: true,
  canEdit: true,
  units: [unit('t1', 'Đội 1'), unit('t2', 'Đội 2')],
  officers: [officer('o1', 'An', 'Nguyễn Văn')],
  ...over,
});

const CRIMES = [
  { id: 'c173', code: 'D173', name: 'Tội trộm cắp tài sản', pc02Relevant: true, articleNo: 173, defaultSeverity: null, abbreviation: 'TCTS' },
];

const LIMITATION_INSUFFICIENT: StayLimitationPreview = {
  status: 'INSUFFICIENT',
  endsOn: null,
  mode: null,
  explanation: null,
  missing: ['SEVERITY', 'DATES'],
};

const REVIEWS_NONE = { items: [], lastReviewedOn: null, overdue: false };
const HISTORY_NONE = { items: [], truncated: false };

function serveLookups(choices: ReturnType<typeof choicesBody> = choicesBody()) {
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url === '/stay-register/choices') return { data: choices };
    if (url.startsWith('/crimes')) return { data: { data: CRIMES } };
    if (url === '/directories') return { data: { data: [{ id: 'fs1', name: 'Kiểm diện' }] } };
    if (url.endsWith('/reviews')) return { data: REVIEWS_NONE };
    if (url.endsWith('/history')) return { data: HISTORY_NONE };
    return { data: [] };
  });
}

/** The cells of the entry the server locks (`lockedFields`): what `GET /stay-register/entries/:id` answers with. */
const ENTRY_CELLS = [
  'crimeId',
  'crimeAbbreviation',
  'content',
  'receivedOn',
  'occurredOn',
  'severity',
  'assignmentDecisionNumber',
  'assignmentDecisionDate',
  'prosecutionDecisionNumber',
  'prosecutionDecisionDate',
  'decisionNumber',
  'decisionDate',
  'reasonCodes',
  'legalBasisClause',
  'legalBasisContent',
  'fileStatusId',
  'resolutionResultId',
  'assignedTeamId',
  'custodyOfficerId',
  'note',
];
const GOVERNED = ['decisionNumber', 'decisionDate', 'reasonCodes', 'legalBasisClause', 'legalBasisContent'];
const lockedBy = (status: string) =>
  status !== 'RESTORED'
    ? []
    : [...ENTRY_CELLS.filter((cell) => cell !== 'note'), 'accused'].map((field) => ({
        field,
        reason: 'RESTORED',
      }));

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
    canEdit: true,
    canDelete: true,
    canRestore: false,
    canAttach: false,
    canRestoreUnattached: false,
    canCreateRecord: false,
    restoreBlock: null,
    sourceRecord: null,
    maskedCells: [],
    duplicates: [],
    lockedFields: lockedBy(over.status ?? 'ACTIVE'),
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
  stay.previewLimitation.mockResolvedValue(LIMITATION_INSUFFICIENT);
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

  // The role may hold "edit" and the entry still be out of the person's write reach: only the server knows.
  it('reading an entry the server says the person may not edit: no Sửa', async () => {
    held.permissions = ['read:SuspensionEntry', 'edit:SuspensionEntry'];
    stay.get.mockResolvedValue(detail({ canEdit: false }));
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

describe('the five tabs of the form (AC-11, AC-12)', () => {
  const panel = (id: string) => screen.getByTestId(`stay-panel-${id}`);
  const shownPanels = () =>
    screen
      .getAllByRole('tabpanel')
      .filter((element) => element.getAttribute('data-active') === 'true')
      .map((element) => element.getAttribute('data-testid'));
  const tabIds = () => screen.getAllByTestId(/^tab-(?!list)/).map((element) => element.getAttribute('data-testid'));

  it('a new incident entry has three tabs: general, decision, limitation (no history yet, no accused)', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-save');
    await choose('stay-recordKind', INCIDENT);
    expect(tabIds()).toEqual(['tab-general', 'tab-decision', 'tab-limitation']);
    expect(shownPanels()).toEqual(['stay-panel-general']);
  });

  it('a stored case entry has the five, in the order of the SPEC; an incident has no "Bị can"', async () => {
    stay.get.mockResolvedValue(detail({ recordKind: CASE }));
    const view = renderAt('/so-tam-dinh-chi/e1');
    await screen.findByTestId('stay-form');
    expect(screen.getAllByTestId(/^tab-(?!list)/).map((element) => element.textContent)).toEqual([
      L.form.tabs.general,
      L.form.tabs.decision,
      L.form.tabs.accused,
      L.form.tabs.limitation,
      L.form.tabs.history,
    ]);
    view.unmount();
    stay.get.mockResolvedValue(detail({ recordKind: INCIDENT }));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByTestId('stay-form');
    expect(tabIds()).toEqual(['tab-general', 'tab-decision', 'tab-limitation', 'tab-history']);
  });

  it('shows one tab at a time; what is typed on a tab left is still there when it is back', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    type('stay-content', 'Mất xe máy');
    fireEvent.click(screen.getByTestId('tab-decision'));
    expect(shownPanels()).toEqual(['stay-panel-decision']);
    expect(panel('general')).toHaveClass('hidden');
    type('stay-decisionNumber', '105/QĐ');
    fireEvent.click(screen.getByTestId('tab-general'));
    expect(shownPanels()).toEqual(['stay-panel-general']);
    expect(screen.getByTestId('stay-content')).toHaveValue('Mất xe máy');
    expect(screen.getByTestId('stay-decisionNumber')).toHaveValue('105/QĐ');
  });

  it('the cells of each tab are those of the SPEC: the limitation is on its own tab, the decision on its own', async () => {
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByTestId('stay-form');
    expect(within(panel('general')).getByTestId('stay-content')).toBeInTheDocument();
    expect(within(panel('decision')).getByTestId('stay-decisionNumber')).toBeInTheDocument();
    expect(within(panel('decision')).getByTestId('stay-legalBasisContent')).toBeInTheDocument();
    expect(within(panel('limitation')).getByTestId('limitation-section')).toBeInTheDocument();
    expect(within(panel('general')).queryByTestId('limitation-section')).not.toBeInTheDocument();
  });

  it('the tab of the accused is for a case: changing a new entry to an incident takes it away and returns to the first tab', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-save');
    await choose('stay-recordKind', CASE);
    fireEvent.click(screen.getByTestId('tab-accused'));
    expect(shownPanels()).toEqual(['stay-panel-accused']);
    expect(screen.getByTestId('stay-accused-none')).toHaveTextContent(L.form.accusedNone);
    await choose('stay-recordKind', INCIDENT);
    expect(screen.queryByTestId('tab-accused')).not.toBeInTheDocument();
    expect(shownPanels()).toEqual(['stay-panel-general']);
  });

  it('F2 with a cell missing on ANOTHER tab opens that tab, focuses the cell, and names the tab with its count of errors', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    await choose('stay-recordKind', INCIDENT);
    fireEvent.click(screen.getByTestId('stay-crimeId-trigger'));
    fireEvent.click(await screen.findByTestId('stay-crimeId-option-D173'));
    type('stay-content', 'Trộm cắp');
    // Everything of the first tab is filled: only the decision (its own tab) is missing.
    press('F2');
    await screen.findByTestId('stay-errors');
    await waitFor(() => expect(shownPanels()).toEqual(['stay-panel-decision']));
    await waitFor(() => expect(screen.getByTestId('stay-decisionNumber')).toHaveFocus());
    expect(screen.getByTestId('tab-decision')).toHaveTextContent(L.form.tabs.withErrors(L.form.tabs.decision, 2));
    expect(screen.getByTestId('tab-general').textContent).toBe(L.form.tabs.general);
    expect(stay.create).not.toHaveBeenCalled();
  });

  it('the summary of errors reaches a cell of a tab that is not on screen', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    type('stay-content', 'Chưa đủ');
    press('F2');
    const summary = await screen.findByTestId('stay-errors');
    // The first error (the kind) is on the first tab; "Số quyết định" is on the second.
    fireEvent.click(within(summary).getByRole('button', { name: new RegExp(L.form.fields.decisionNumber[SUSPENSION]) }));
    await waitFor(() => expect(shownPanels()).toEqual(['stay-panel-decision']));
    await waitFor(() => expect(screen.getByTestId('stay-decisionNumber')).toHaveFocus());
  });

  it('Shift+Enter goes to the next error, from one tab to the other', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    press('F2');
    await screen.findByTestId('stay-errors');
    const form = screen.getByTestId('stay-form');
    // The kind, the article and the content are on the first tab, the decision number and day on the second.
    await waitFor(() => expect(screen.getByTestId('stay-recordKind-trigger')).toHaveFocus());
    fireEvent.keyDown(form, { key: 'Enter', code: 'Enter', shiftKey: true });
    await waitFor(() => expect(screen.getByTestId('stay-crimeId-trigger')).toHaveFocus());
    fireEvent.keyDown(form, { key: 'Enter', code: 'Enter', shiftKey: true });
    await waitFor(() => expect(screen.getByTestId('stay-content')).toHaveFocus());
    fireEvent.keyDown(form, { key: 'Enter', code: 'Enter', shiftKey: true });
    await waitFor(() => expect(shownPanels()).toEqual(['stay-panel-decision']));
    await waitFor(() => expect(screen.getByTestId('stay-decisionNumber')).toHaveFocus());
    fireEvent.keyDown(form, { key: 'Enter', code: 'Enter', shiftKey: true });
    await waitFor(() => expect(screen.getByTestId('stay-decisionDate')).toHaveFocus());
    // …and round to the first again.
    fireEvent.keyDown(form, { key: 'Enter', code: 'Enter', shiftKey: true });
    await waitFor(() => expect(shownPanels()).toEqual(['stay-panel-general']));
  });

  it('reading shows the same tabs, every cell read-only, and the "viewing" strip', async () => {
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByTestId('stay-form');
    fireEvent.click(screen.getByTestId('tab-decision'));
    expect(screen.getByTestId('stay-decisionNumber')).toHaveAttribute('readonly');
    expect(screen.getByTestId('stay-viewing')).toHaveTextContent(L.form.viewing);
  });
});

describe('an entry that cannot be shown: gone, or not for this person (AC-12)', () => {
  it('gone, with no code of ours: its own sentence and the way back to the list', async () => {
    stay.get.mockRejectedValue(refusal(404, ''));
    renderAt('/so-tam-dinh-chi/zz');
    expect(await screen.findByRole('alert')).toHaveTextContent(L.form.notFound);
    fireEvent.click(screen.getByRole('button', { name: L.form.backToList }));
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/so-tam-dinh-chi$/);
  });

  it('not for this person, with no code of ours: a different sentence, also with the way back', async () => {
    stay.get.mockRejectedValue(refusal(403, ''));
    renderAt('/so-tam-dinh-chi/zz');
    expect(await screen.findByRole('alert')).toHaveTextContent(L.form.noPermission);
    expect(screen.getByRole('alert')).not.toHaveTextContent(L.form.notFound);
    expect(screen.getByRole('button', { name: L.form.backToList })).toBeInTheDocument();
  });

  it('the server answers one sentence for "gone" and "not yours" so as not to say which: that sentence is shown', async () => {
    stay.get.mockRejectedValue(refusal(404, 'STAY_ENTRY_NOT_FOUND'));
    renderAt('/so-tam-dinh-chi/zz');
    expect(await screen.findByRole('alert')).toHaveTextContent(L.errors.STAY_ENTRY_NOT_FOUND);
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

  it('F2 says the dates the server would refuse in the same pass as the empty cells, not one group per save (AC-11)', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    type('stay-content', 'Mất xe');
    type('stay-decisionNumber', '12/QĐ');
    type('stay-decisionDate', '2099-01-01');
    type('stay-receivedOn', '2026-05-01');
    type('stay-occurredOn', '2026-05-02');
    press('F2');
    const summary = await screen.findByTestId('stay-errors');
    expect(stay.create).not.toHaveBeenCalled();
    expect(within(screen.getByTestId('stay-field-crimeId')).getByText(L.form.required)).toBeInTheDocument();
    expect(within(screen.getByTestId('stay-field-decisionDate')).getByText(L.errors.STAY_DECISION_DATE_IN_FUTURE)).toBeInTheDocument();
    expect(within(screen.getByTestId('stay-field-occurredOn')).getByText(L.errors.STAY_OCCURRED_AFTER_RECEIPT)).toBeInTheDocument();
    expect(summary).toHaveTextContent(L.form.fields.occurredOn);
    // What was typed stays, and mending the days is enough once the cells are filled.
    expect(screen.getByTestId('stay-decisionDate')).toHaveValue('2099-01-01');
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

describe('the tab of the accused (AC-19, E-13)', () => {
  const PEOPLE = [
    { id: 'a1', entryId: 'e1', fullName: 'Lê Văn A', birthYear: 1990, prosecutionDecisionNumber: '12/QĐ-KT', prosecutionDecisionDate: '2026-02-01T00:00:00.000Z', stayDecisionNumber: null, stayDecisionDate: null, subjectId: null, position: 0 },
    { id: 'a2', entryId: 'e1', fullName: 'Trần Thị B', birthYear: null, prosecutionDecisionNumber: null, prosecutionDecisionDate: null, stayDecisionNumber: '7/QĐ', stayDecisionDate: '2026-03-01T00:00:00.000Z', subjectId: null, position: 1 },
  ];
  const shownPanels = () =>
    screen
      .getAllByRole('tabpanel')
      .filter((element) => element.getAttribute('data-active') === 'true')
      .map((element) => element.getAttribute('data-testid'));
  const caseDetail = (over: Partial<StayEntryDetail> = {}) => detail({ recordKind: CASE, caseId: 'c1', accused: PEOPLE, ...over } as never);
  const openTab = async (path = '/so-tam-dinh-chi/e1/edit') => {
    renderAt(path);
    await screen.findByTestId('stay-form');
    fireEvent.click(await screen.findByTestId('tab-accused'));
  };

  it('reading: the people in their order, every cell read-only, nothing to add, remove or move', async () => {
    stay.get.mockResolvedValue(caseDetail());
    await openTab('/so-tam-dinh-chi/e1');
    expect(screen.getByTestId('stay-accused-0-fullName')).toHaveValue('Lê Văn A');
    expect(screen.getByTestId('stay-accused-0-birthYear')).toHaveValue('1990');
    expect(screen.getByTestId('stay-accused-0-prosecutionDecisionDate')).toHaveValue('2026-02-01');
    expect(screen.getByTestId('stay-accused-1-fullName')).toHaveValue('Trần Thị B');
    expect(screen.getByTestId('stay-accused-1-birthYear')).toHaveValue('');
    expect(screen.getByTestId('stay-accused-0-fullName')).toHaveAttribute('readonly');
    expect(screen.queryByTestId('stay-accused-add')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-accused-remove-0')).not.toBeInTheDocument();
  });

  it('a case with nobody accused says so, valid: "Chưa xác định bị can" (E-13)', async () => {
    stay.get.mockResolvedValue(caseDetail({ accused: [] }));
    await openTab('/so-tam-dinh-chi/e1');
    expect(screen.getByTestId('stay-accused-none')).toHaveTextContent(L.form.accusedNone);
  });

  it('saving without touching the tab sends no list: only the cells changed', async () => {
    stay.get.mockResolvedValue(caseDetail());
    stay.update.mockResolvedValue(caseDetail());
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('ghi chú cũ');
    type('stay-note', 'đổi ghi chú');
    press('F2');
    await waitFor(() => expect(stay.update).toHaveBeenCalledWith('e1', { note: 'đổi ghi chú' }, expect.any(String)));
  });

  it('adds a person, types them, and saves the WHOLE list with the ids of those already there; no other cell is sent', async () => {
    stay.get.mockResolvedValue(caseDetail());
    stay.update.mockResolvedValue(caseDetail());
    await openTab();
    fireEvent.click(screen.getByTestId('stay-accused-add'));
    type('stay-accused-2-fullName', '  Phạm Văn C ');
    type('stay-accused-2-birthYear', '1985');
    type('stay-accused-2-stayDecisionDate', '2026-04-01');
    press('F2');
    await waitFor(() => expect(stay.update).toHaveBeenCalledTimes(1));
    const [id, body, stamp] = stay.update.mock.calls[0];
    expect([id, stamp]).toEqual(['e1', '2026-03-03T01:00:00.000Z']);
    expect(Object.keys(body)).toEqual(['accused']);
    expect(body.accused).toEqual([
      { id: 'a1', fullName: 'Lê Văn A', birthYear: 1990, prosecutionDecisionNumber: '12/QĐ-KT', prosecutionDecisionDate: '2026-02-01', stayDecisionNumber: null, stayDecisionDate: null, subjectId: null },
      { id: 'a2', fullName: 'Trần Thị B', birthYear: null, prosecutionDecisionNumber: null, prosecutionDecisionDate: null, stayDecisionNumber: '7/QĐ', stayDecisionDate: '2026-03-01', subjectId: null },
      { fullName: 'Phạm Văn C', birthYear: 1985, prosecutionDecisionNumber: null, prosecutionDecisionDate: null, stayDecisionNumber: null, stayDecisionDate: '2026-04-01', subjectId: null },
    ]);
  });

  it('a person removed is a person left out of the list', async () => {
    stay.get.mockResolvedValue(caseDetail());
    stay.update.mockResolvedValue(caseDetail());
    await openTab();
    fireEvent.click(screen.getByTestId('stay-accused-remove-0'));
    press('F2');
    await waitFor(() => expect(stay.update).toHaveBeenCalledTimes(1));
    expect(stay.update.mock.calls[0][1].accused?.map((p) => p.id)).toEqual(['a2']);
  });

  it('every person removed sends the empty list: nobody accused is a valid state', async () => {
    stay.get.mockResolvedValue(caseDetail());
    stay.update.mockResolvedValue(caseDetail());
    await openTab();
    fireEvent.click(screen.getByTestId('stay-accused-remove-1'));
    fireEvent.click(screen.getByTestId('stay-accused-remove-0'));
    expect(screen.getByTestId('stay-accused-none')).toBeInTheDocument();
    press('F2');
    await waitFor(() => expect(stay.update).toHaveBeenCalledTimes(1));
    expect(stay.update.mock.calls[0][1]).toEqual({ accused: [] });
  });

  it('moving a person changes the order sent', async () => {
    stay.get.mockResolvedValue(caseDetail());
    stay.update.mockResolvedValue(caseDetail());
    await openTab();
    fireEvent.click(screen.getByTestId('stay-accused-down-0'));
    press('F2');
    await waitFor(() => expect(stay.update).toHaveBeenCalledTimes(1));
    expect(stay.update.mock.calls[0][1].accused?.map((p) => p.id)).toEqual(['a2', 'a1']);
  });

  it('a name left blank or a year out of range stops the save, opens the tab, says it next to the cell and in the summary', async () => {
    stay.get.mockResolvedValue(caseDetail());
    await openTab();
    fireEvent.click(screen.getByTestId('stay-accused-add'));
    type('stay-accused-2-birthYear', '1899');
    fireEvent.click(screen.getByTestId('tab-general'));
    press('F2');
    await waitFor(() => expect(shownPanels()).toEqual(['stay-panel-accused']));
    expect(stay.update).not.toHaveBeenCalled();
    expect(within(screen.getByTestId('stay-accused-field-2-fullName')).getByText(L.form.accused.nameRequired)).toBeInTheDocument();
    expect(within(screen.getByTestId('stay-accused-field-2-birthYear')).getByText(L.form.accused.birthYearRange(new Date().getFullYear()))).toBeInTheDocument();
    expect(screen.getByTestId('tab-accused')).toHaveTextContent(L.form.tabs.withErrors(L.form.tabs.accused, 2));
    expect(screen.getByTestId('stay-errors')).toHaveTextContent(L.form.accused.rowTitle(3));
    await waitFor(() => expect(screen.getByTestId('stay-accused-2-fullName')).toHaveFocus());
    // Shift+Enter goes on to the next error of the tab.
    fireEvent.keyDown(screen.getByTestId('stay-accused-2-fullName'), { key: 'Enter', shiftKey: true });
    await waitFor(() => expect(screen.getByTestId('stay-accused-2-birthYear')).toHaveFocus());
  });

  it('a cell of the entry left empty and a row without a name are listed together, the entry first (AC-11)', async () => {
    stay.get.mockResolvedValue(caseDetail());
    await openTab();
    fireEvent.click(screen.getByTestId('stay-accused-add'));
    type('stay-accused-2-birthYear', '1987');
    fireEvent.click(screen.getByTestId('tab-general'));
    type('stay-content', '');
    press('F2');
    const summary = await screen.findByTestId('stay-errors');
    expect(summary).toHaveTextContent(L.form.fields.content);
    expect(summary).toHaveTextContent(L.form.accused.rowTitle(3));
    expect(stay.update).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('stay-content')).toHaveFocus());
  });

  it('a year of the server\'s refusal lands on the row it names', async () => {
    stay.get.mockResolvedValue(caseDetail());
    stay.update.mockRejectedValue(refusal(400, 'STAY_BIRTH_YEAR_OUT_OF_RANGE', [{ field: 'birthYear', position: 2 }]));
    await openTab();
    type('stay-accused-1-fullName', 'Trần Thị B (sửa)');
    press('F2');
    const cell = await screen.findByTestId('stay-accused-field-1-birthYear');
    expect(await within(cell).findByText(L.errors.STAY_BIRTH_YEAR_OUT_OF_RANGE)).toBeInTheDocument();
    expect(screen.getByTestId('stay-accused-1-fullName')).toHaveValue('Trần Thị B (sửa)');
  });

  it('an unsaved change of the list counts as unsaved: Esc asks before leaving', async () => {
    stay.get.mockResolvedValue(caseDetail());
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await openTab();
    fireEvent.click(screen.getByTestId('stay-accused-add'));
    press('Escape');
    expect(confirm).toHaveBeenCalledWith(L.form.cancelConfirm);
    // Declined: still here, the row still there.
    expect(screen.getByTestId('stay-accused-2-fullName')).toBeInTheDocument();
  });

  it('with the list as it was read, Esc leaves without asking', async () => {
    stay.get.mockResolvedValue(caseDetail());
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await openTab();
    press('Escape');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi'));
    expect(confirm).not.toHaveBeenCalled();
  });

  it('a new entry of a case takes its accused with it; the same typed on an incident is not sent', async () => {
    stay.create.mockResolvedValue({ entry: { ...detail(), id: 'n', code: 'TDC-2026-00050' }, created: true });
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-save');
    await choose('stay-recordKind', CASE);
    fireEvent.click(screen.getByTestId('tab-accused'));
    expect(screen.getByTestId('stay-accused-none')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('stay-accused-add'));
    type('stay-accused-0-fullName', 'Võ Văn D');
    fireEvent.click(screen.getByTestId('tab-general'));
    fireEvent.click(await screen.findByTestId('stay-crimeId-trigger'));
    fireEvent.click(await screen.findByTestId('stay-crimeId-option-D173'));
    type('stay-content', 'Trộm cắp xe máy');
    type('stay-decisionNumber', '105/QĐ');
    type('stay-decisionDate', '2026-06-02');
    await waitFor(() => expect(screen.getByTestId('stay-assignedTeamId')).toHaveTextContent('Đội 1'));
    press('F2');
    await waitFor(() => expect(stay.create).toHaveBeenCalledTimes(1));
    expect(stay.create.mock.calls[0][0].accused).toEqual([
      { fullName: 'Võ Văn D', birthYear: null, prosecutionDecisionNumber: null, prosecutionDecisionDate: null, stayDecisionNumber: null, stayDecisionDate: null, subjectId: null },
    ]);
  });

  it('a new entry changed from a case to an incident leaves the accused behind', async () => {
    stay.create.mockResolvedValue({ entry: { ...detail(), id: 'n', code: 'TDC-2026-00051' }, created: true });
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    await choose('stay-recordKind', CASE);
    fireEvent.click(screen.getByTestId('tab-accused'));
    fireEvent.click(screen.getByTestId('stay-accused-add'));
    type('stay-accused-0-fullName', 'Bị bỏ lại');
    await choose('stay-recordKind', INCIDENT);
    press('F2');
    await waitFor(() => expect(stay.create).toHaveBeenCalledTimes(1));
    expect(stay.create.mock.calls[0][0]).not.toHaveProperty('accused');
  });

  it('a restored entry keeps its accused: the tab is read, only the note is edited (BR-05)', async () => {
    stay.get.mockResolvedValue(caseDetail({ status: 'RESTORED' }));
    await openTab();
    expect(screen.getByTestId('stay-accused-0-fullName')).toHaveAttribute('readonly');
    expect(screen.queryByTestId('stay-accused-add')).not.toBeInTheDocument();
  });

  it('a decision cell the case hides from the person is said and never sent as a value', async () => {
    stay.get.mockResolvedValue(caseDetail({ maskedCells: ['decisionNumber'] } as never));
    stay.update.mockResolvedValue(caseDetail());
    await openTab();
    expect(screen.getByTestId('stay-accused-1-stayDecisionNumber')).toHaveValue(L.restricted);
    type('stay-accused-1-fullName', 'Trần Thị B (sửa)');
    press('F2');
    await waitFor(() => expect(stay.update).toHaveBeenCalledTimes(1));
    expect(stay.update.mock.calls[0][1].accused?.[1]).toMatchObject({ id: 'a2', fullName: 'Trần Thị B (sửa)', stayDecisionNumber: null });
  });

  it('the person can be chosen among the subjects of the case; an entry with no case offers no choice', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/cases/c1/subjects') return { data: { data: [{ id: 's1', fullName: 'Đỗ Văn E', dateOfBirth: '1988-05-05T00:00:00.000Z', type: 'SUSPECT' }, { id: 's2', fullName: 'Nạn nhân', type: 'VICTIM' }] } };
      if (url === '/stay-register/choices') return { data: choicesBody() };
      if (url.startsWith('/crimes')) return { data: { data: CRIMES } };
      if (url.endsWith('/reviews')) return { data: REVIEWS_NONE };
      return { data: [] };
    });
    stay.get.mockResolvedValue(caseDetail({ accused: [] }));
    stay.update.mockResolvedValue(caseDetail());
    await openTab();
    fireEvent.click(screen.getByTestId('stay-accused-add'));
    await choose('stay-accused-0-subjectId', 's1');
    expect(screen.queryByTestId('stay-accused-0-subjectId-option-s2')).not.toBeInTheDocument();
    expect(screen.getByTestId('stay-accused-0-fullName')).toHaveValue('Đỗ Văn E');
    expect(screen.getByTestId('stay-accused-0-birthYear')).toHaveValue('1988');
    press('F2');
    await waitFor(() => expect(stay.update).toHaveBeenCalledTimes(1));
    expect(stay.update.mock.calls[0][1].accused).toEqual([expect.objectContaining({ fullName: 'Đỗ Văn E', birthYear: 1988, subjectId: 's1' })]);
  });

  it('an entry with no case has no list of subjects to choose from', async () => {
    stay.get.mockResolvedValue(caseDetail({ caseId: null, accused: [] }));
    await openTab();
    fireEvent.click(screen.getByTestId('stay-accused-add'));
    expect(screen.queryByTestId('stay-accused-field-0-subjectId')).not.toBeInTheDocument();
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
    // SDC-02-15 (AC-20): the heading says it in these exact words. SDC-04-07: the message under it in the others.
    expect(within(banner).getByText('Bản ghi đã được người khác thay đổi')).toBeInTheDocument();
    expect(within(banner).getByText(/^Bản ghi đã thay đổi: có người khác/)).toBeInTheDocument();
    expect(screen.getByTestId('stay-note')).toHaveValue('của tt1');
    stay.get.mockResolvedValueOnce(detail({ note: 'ghi chú của cb1', updatedAt: '2026-03-05T00:00:00.000Z' }));
    // Something is typed: the person agrees to lose it.
    vi.spyOn(window, 'confirm').mockReturnValue(true);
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

describe('what is typed survives the entry being read again (AC-20, AC-52, BH-13)', () => {
  const reviewed = '2026-03-04T01:00:00.000Z';

  /** Edit the entry, type a note, then record a review from the tab of the reviews. */
  async function typeThenReview() {
    held.permissions = ['recordReview:SuspensionEntry', 'write:SuspensionEntry'];
    vi.mocked(api.post).mockResolvedValue({ data: {} });
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('ghi chú cũ');
    type('stay-note', 'đang gõ dở');
    fireEvent.click(screen.getByTestId('tab-limitation'));
    fireEvent.click(screen.getByTestId('review-record'));
    await choose('review-conclusion', 'fs1');
    fireEvent.click(screen.getByTestId('review-dialog-confirm'));
    fireEvent.click(await screen.findByTestId('review-dialog-close'));
    await waitFor(() => expect(stay.get).toHaveBeenCalledTimes(2));
  }

  it('a review recorded on the form being edited keeps what was typed, and saves with the new stamp', async () => {
    stay.get.mockResolvedValueOnce(detail()).mockResolvedValue(detail({ updatedAt: reviewed }));
    stay.update.mockResolvedValue(detail());
    await typeThenReview();
    // The limitation commands wait for a save: the form still knows it holds something unsaved.
    await waitFor(() => expect(screen.getByTestId('stay-note')).toHaveValue('đang gõ dở'));
    press('F2');
    await waitFor(() => expect(stay.update).toHaveBeenCalledWith('e1', { note: 'đang gõ dở' }, reviewed));
  });

  it('when the entry read again holds another change, what was typed is kept and the save keeps the old stamp (AC-20)', async () => {
    stay.get
      .mockResolvedValueOnce(detail())
      .mockResolvedValue(detail({ updatedAt: reviewed, content: 'người khác sửa' }));
    stay.update.mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
    await typeThenReview();
    await waitFor(() => expect(screen.getByTestId('stay-note')).toHaveValue('đang gõ dở'));
    press('F2');
    // The stamp the person read their values with: the server refuses, nothing of the other person is overwritten.
    await waitFor(() =>
      expect(stay.update).toHaveBeenCalledWith('e1', { note: 'đang gõ dở' }, '2026-03-03T01:00:00.000Z'),
    );
    expect(await screen.findByTestId('stay-conflict')).toBeInTheDocument();
  });

  it('an entry that may no longer be edited does not turn the typed form into a read one', async () => {
    stay.get
      .mockResolvedValueOnce(detail())
      .mockResolvedValue(detail({ updatedAt: reviewed, status: 'RESTORED', canEdit: false }));
    await typeThenReview();
    await waitFor(() => expect(screen.getByTestId('stay-note')).toHaveValue('đang gõ dở'));
    expect(screen.queryByTestId('stay-not-editable')).not.toBeInTheDocument();
  });

  it('a read that fails after the review leaves the typed form on screen', async () => {
    stay.get.mockResolvedValueOnce(detail()).mockRejectedValue(new Error('network'));
    await typeThenReview();
    await act(() => new Promise<void>((done) => setTimeout(done, 20)));
    expect(screen.getByTestId('stay-note')).toHaveValue('đang gõ dở');
  });

  /** Type a note, meet the conflict of another person's save, and press its reload. */
  async function reloadAfterConflict(answer: boolean) {
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(answer);
    stay.get.mockResolvedValueOnce(detail()).mockResolvedValue(detail({ note: 'của người khác', updatedAt: reviewed }));
    stay.update.mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('ghi chú cũ');
    type('stay-note', 'đang gõ dở');
    press('F2');
    const banner = await screen.findByTestId('stay-conflict');
    fireEvent.click(within(banner).getByRole('button', { name: L.form.changed.reload }));
    return asked;
  }

  it('"Tải lại" after a conflict asks before dropping what was typed; answered no, nothing changes', async () => {
    const asked = await reloadAfterConflict(false);
    expect(asked).toHaveBeenCalledWith(L.form.changed.reloadConfirm);
    await act(() => new Promise<void>((done) => setTimeout(done, 20)));
    expect(screen.getByTestId('stay-note')).toHaveValue('đang gõ dở');
    expect(stay.get).toHaveBeenCalledTimes(1);
  });

  it('answered yes, the entry is read again as stored', async () => {
    await reloadAfterConflict(true);
    await waitFor(() => expect(screen.getByTestId('stay-note')).toHaveValue('của người khác'));
    expect(screen.queryByTestId('stay-conflict')).not.toBeInTheDocument();
  });

  it('the reload offered by a refused delete keeps what was typed', async () => {
    stay.get.mockResolvedValueOnce(detail()).mockResolvedValue(detail({ updatedAt: reviewed }));
    stay.deletionImpact.mockResolvedValue({ id: 'e1', code: 'TDC-2026-00007', accusedCount: 0, reviewCount: 0, updatedAt: 'x' });
    stay.remove.mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('ghi chú cũ');
    type('stay-note', 'đang gõ dở');
    fireEvent.click(screen.getByTestId('stay-delete'));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(L.form.remove.message('TDC-2026-00007', 0, 0));
    fireEvent.click(within(dialog).getByRole('button', { name: L.form.remove.confirm }));
    fireEvent.click(await within(dialog).findByRole('button', { name: L.form.changed.reload }));
    await waitFor(() => expect(stay.get).toHaveBeenCalledTimes(2));
    await act(() => new Promise<void>((done) => setTimeout(done, 20)));
    expect(screen.getByTestId('stay-note')).toHaveValue('đang gõ dở');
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

describe('leaving the form by a way it does not own (AC-107, BH-13)', () => {
  /** A link of the left menu: outside the form, to another page of the app. */
  const menuLink = () => {
    const link = document.createElement('a');
    link.href = '/dashboard';
    link.textContent = 'menu';
    document.body.appendChild(link);
    return link;
  };
  const reload = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  afterEach(() => {
    for (const link of document.querySelectorAll('body > a')) link.remove();
  });

  it('a menu click with something typed asks, and staying keeps what was typed', async () => {
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    type('stay-content', 'Đang nhập dở');
    expect(fireEvent.click(menuLink())).toBe(false);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(asked).toHaveBeenCalledWith(L.form.cancelConfirm);
    expect(screen.getByTestId('stay-content')).toHaveValue('Đang nhập dở');
  });

  it('answered yes, the menu is followed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    type('stay-content', 'Đang nhập dở');
    expect(fireEvent.click(menuLink())).toBe(true);
  });

  it('a menu click with nothing typed goes straight through', async () => {
    const asked = vi.spyOn(window, 'confirm');
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    expect(fireEvent.click(menuLink())).toBe(true);
    expect(asked).not.toHaveBeenCalled();
  });

  it('a change of an entry being edited asks too, and putting it back stops the asking', async () => {
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('ghi chú cũ');
    type('stay-note', 'chưa lưu');
    expect(fireEvent.click(menuLink())).toBe(false);
    type('stay-note', 'ghi chú cũ');
    expect(fireEvent.click(menuLink())).toBe(true);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('a reload with something typed shows the question of the browser; with nothing typed, not', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    expect(reload()).toBe(false);
    type('stay-content', 'Đang nhập dở');
    expect(reload()).toBe(true);
  });

  it('the link to the source record asks once, not once for the page and once for the menu', async () => {
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(true);
    stay.get.mockResolvedValue(detail({ sourceRecord: { kind: INCIDENT, id: 'i1', code: 'VV-2026-00007', name: 'Mất trộm tại chợ', deleted: false } }));
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('ghi chú cũ');
    type('stay-note', 'chưa lưu');
    fireEvent.click(screen.getByRole('link', { name: 'VV-2026-00007 · Mất trộm tại chợ' }));
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('the page is left to nothing once saved: no question on the way out', async () => {
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByText(L.form.viewing);
    expect(fireEvent.click(menuLink())).toBe(true);
    expect(reload()).toBe(false);
    expect(asked).not.toHaveBeenCalled();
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

  // BH-7: one rule, the server's: a hand-typed entry in force, never linked, may still be out of reach of a delete.
  it('an entry the server says cannot be deleted offers no delete, by button or F3', async () => {
    stay.get.mockResolvedValue(detail({ canDelete: false }));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByText(L.form.subtitle('TDC-2026-00007'));
    expect(screen.queryByTestId('stay-delete')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-delete-bottom')).not.toBeInTheDocument();
    press('F3');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers the delete the server allows, without a second rule on the screen', async () => {
    held.permissions = ['read:SuspensionEntry'];
    stay.get.mockResolvedValue(detail({ canDelete: true, everLinked: true }));
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('stay-delete')).toBeInTheDocument();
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
      if (url === '/stay-register/choices') throw lost();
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

  it('a new form does not default to a unit it does not offer: no raw id shown', async () => {
    serveLookups(choicesBody({ units: [unit('t1', 'Đội 1', false), unit('t2', 'Đội 2')] }));
    renderAt('/so-tam-dinh-chi/new');
    // The list is read: Đội 2 is offered, the person's own unit, which they may not write into, is not.
    fireEvent.click(await screen.findByTestId('stay-assignedTeamId-trigger'));
    await screen.findByTestId('stay-assignedTeamId-option-t2');
    expect(screen.queryByTestId('stay-assignedTeamId-option-t1')).not.toBeInTheDocument();
    expect(screen.getByTestId('stay-assignedTeamId-trigger')).not.toHaveTextContent('t1');
    press('F2');
    expect(await within(screen.getByTestId('stay-field-assignedTeamId')).findByText(L.form.required)).toBeInTheDocument();
  });

  it('the list of units not read: the new form shows no raw id for the default', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/stay-register/choices') throw lost();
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
  const LINKED = {
    source: StaySource.FROM_INCIDENT,
    incidentId: 'i1',
    everLinked: true,
    previousStatus: 'DANG_XAC_MINH',
    canDelete: false,
    canRestore: true,
  };
  const RESTORER = ['read:SuspensionEntry', 'edit:SuspensionEntry', 'restore:SuspensionEntry', 'edit:Incident'];

  function serveIncident() {
    const lookups = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, config?: unknown) =>
      url === '/incidents/i1'
        ? { data: { success: true, data: { id: 'i1', code: '2026-00042', investigatorId: null } } }
        : lookups(url, config as never),
    );
  }

  it('offers "Phục hồi" when the server says the entry can be restored', async () => {
    held.permissions = RESTORER;
    stay.get.mockResolvedValue(detail(LINKED));
    serveIncident();
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-restore'));
    expect(await screen.findByTestId('restore-target-sentence')).toHaveTextContent(
      'Hồ sơ 2026-00042 sẽ trở về trạng thái Đang xác minh.',
    );
  });

  // BH-8: the client keeps no rule of its own, so it can neither offer what the server refuses nor hide what it allows.
  it('has no "Phục hồi" when the server says it cannot be restored', async () => {
    held.permissions = RESTORER;
    stay.get.mockResolvedValue(detail({ ...LINKED, canRestore: false }));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByTestId('stay-form');
    expect(screen.queryByTestId('stay-restore')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-restore-blocked')).not.toBeInTheDocument();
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
    stay.get.mockResolvedValue(detail({ ...LINKED, status: 'RESTORED', canRestore: false, updatedAt: '2026-03-11T01:00:00.000Z' }));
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

  // The server has just said what this screen did not know: read again, the reason stands where the button was.
  it.each<[string, Partial<StayEntryDetail>, Record<string, unknown>[], string]>([
    [
      'STAY_RECORD_STATUS_NOT_ALLOWED',
      { restoreBlock: { reason: 'RECORD_NOT_SUSPENDED', recordStatus: 'DA_GIAI_QUYET' } },
      [{ status: 'DA_GIAI_QUYET', target: 'DANG_XAC_MINH' }],
      'Đã giải quyết',
    ],
    ['STAY_RESTORE_LIMITATION_EXPIRED', { restoreBlock: { reason: 'LIMITATION_EXPIRED' } }, [], 'Đã hết thời hiệu'],
  ])('a restoration refused with %s reads the entry again when the dialog closes', async (code, now, details, words) => {
    held.permissions = RESTORER;
    stay.get.mockResolvedValue(detail(LINKED));
    stay.restore.mockRejectedValue(refusal(409, code, details));
    serveIncident();
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-restore'));
    await screen.findByTestId('restore-decision-number');
    type('restore-decision-number', '12/QĐ-PH');
    type('restore-decision-date', '2026-03-10');
    type('restore-basis', 'đã bắt được đối tượng');
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-restore-confirm'));
    });
    await screen.findByTestId('restore-error');
    // Not while the dialog is open: what was typed and the refusal stay.
    expect(stay.get).toHaveBeenCalledTimes(1);
    stay.get.mockResolvedValue(detail({ ...LINKED, canRestore: false, ...now }));
    // Typed text is asked about first (BH-31): refused, the dialog stays; agreed, it closes.
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByTestId('btn-restore-cancel'));
    expect(screen.getByTestId('restore-dialog')).toBeInTheDocument();
    asked.mockReturnValue(true);
    fireEvent.click(screen.getByTestId('btn-restore-cancel'));
    expect(await screen.findByTestId('stay-restore-blocked')).toHaveTextContent(words);
    expect(screen.queryByTestId('stay-restore')).not.toBeInTheDocument();
  });

  // The screen behind must not read the entry again under the dialog: a new stamp would start the form, and the dialog
  // with it, afresh.
  it('"load again" in the restore dialog keeps what was typed; the screen behind reads the entry on close', async () => {
    held.permissions = RESTORER;
    stay.get.mockResolvedValue(detail(LINKED));
    stay.restore.mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
    serveIncident();
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-restore'));
    await screen.findByTestId('restore-decision-number');
    type('restore-decision-number', '12/QĐ-PH');
    type('restore-decision-date', '2026-03-10');
    type('restore-basis', 'đã bắt được đối tượng');
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-restore-confirm'));
    });
    stay.get.mockResolvedValue(detail({ ...LINKED, updatedAt: '2026-12-11T01:00:00.000Z' }));
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-restore-reload'));
    });
    await waitFor(() => expect(screen.queryByTestId('restore-error')).not.toBeInTheDocument());
    expect(screen.getByTestId('restore-decision-number')).toHaveValue('12/QĐ-PH');
    const reads = stay.get.mock.calls.length;
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByTestId('btn-restore-cancel'));
    await waitFor(() => expect(stay.get.mock.calls.length).toBeGreaterThan(reads));
  });

  it('closing the dialog after a refusal that says nothing new about the entry does not read it again', async () => {
    held.permissions = RESTORER;
    stay.get.mockResolvedValue(detail(LINKED));
    stay.restore.mockRejectedValue(refusal(400, 'STAY_DECISION_NUMBER_TOO_LONG', [{ field: 'restoreDecisionNumber' }]));
    serveIncident();
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-restore'));
    await screen.findByTestId('restore-decision-number');
    type('restore-decision-number', '12/QĐ-PH');
    type('restore-decision-date', '2026-03-10');
    type('restore-basis', 'đã bắt được đối tượng');
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-restore-confirm'));
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByTestId('btn-restore-cancel'));
    expect(screen.queryByTestId('restore-dialog')).not.toBeInTheDocument();
    await act(() => new Promise<void>((done) => setTimeout(done, 10)));
    expect(stay.get).toHaveBeenCalledTimes(1);
  });

  it('the edit address of an entry the person may not edit shows it to read, and says why', async () => {
    stay.get.mockResolvedValue(detail({ canEdit: false }));
    renderAt('/so-tam-dinh-chi/e1/edit');
    expect(await screen.findByTestId('stay-not-editable')).toHaveTextContent(L.form.notEditable);
    expect(screen.getByTestId('stay-note')).toHaveAttribute('readonly');
    expect(screen.queryByTestId('stay-save')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-save-bottom')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-edit')).not.toBeInTheDocument();
    press('F2');
    expect(stay.update).not.toHaveBeenCalled();
  });

  it.each(['/so-tam-dinh-chi/e1', '/so-tam-dinh-chi/e1/edit'])(
    '%s of an entry the person may edit, or only reads, gives no such reason',
    async (path) => {
      stay.get.mockResolvedValue(detail({ canEdit: path.endsWith('/edit') }));
      renderAt(path);
      await screen.findByDisplayValue('ghi chú cũ');
      expect(screen.queryByTestId('stay-not-editable')).not.toBeInTheDocument();
    },
  );

  it.each<[string, Partial<StayEntryDetail>]>([
    ['can be restored', {}],
    ['cannot, for a reason', { canRestore: false, restoreBlock: { reason: 'LIMITATION_EXPIRED' } }],
  ])('edit mode offers neither "Phục hồi" nor the reason against it, for an entry that %s', async (_, over) => {
    held.permissions = RESTORER;
    stay.get.mockResolvedValue(detail({ ...LINKED, ...over }));
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('ghi chú cũ');
    expect(screen.queryByTestId('stay-restore')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-restore-bottom')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-restore-blocked')).not.toBeInTheDocument();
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

  it('says the investigation phase the case was in, in words', async () => {
    stay.get.mockResolvedValue(detail({ recordKind: CASE, caseId: 'c1', previousStatus: 'DANG_DIEU_TRA', previousInvestigationPhase: 'INITIAL' }));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByDisplayValue('ghi chú cũ');
    expect(within(history()).getByText('Giai đoạn trước: Điều tra ban đầu')).toBeInTheDocument();
  });

  it.each([null, 'KHONG_RO'])('a phase %s is not written, never a code', async (previousInvestigationPhase) => {
    stay.get.mockResolvedValue(detail({ recordKind: CASE, caseId: 'c1', previousStatus: 'DANG_DIEU_TRA', previousInvestigationPhase }));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByDisplayValue('ghi chú cũ');
    expect(history()).not.toHaveTextContent('Giai đoạn trước');
    expect(history()).not.toHaveTextContent('KHONG_RO');
  });

  it('a phase the person may not read says so', async () => {
    stay.get.mockResolvedValue(detail({ recordKind: CASE, caseId: 'c1', previousStatus: 'DANG_DIEU_TRA', maskedCells: ['previousInvestigationPhase'] }));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByDisplayValue('ghi chú cũ');
    expect(within(history()).getByText('Giai đoạn trước: Hạn chế')).toBeInTheDocument();
  });

  it('says where the entry came from (AC-16)', async () => {
    stay.get.mockResolvedValue(detail({ source: 'MANUAL' }));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByDisplayValue('ghi chú cũ');
    expect(within(history()).getByText('Nguồn: Nhập tay')).toBeInTheDocument();
  });

  it('a new entry has neither', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-content');
    expect(screen.queryByTestId('stay-record-history')).not.toBeInTheDocument();
  });
});

describe('what the unit and officer are chosen from (BH-2, BH-19, BH-24)', () => {
  const CHOICES = choicesBody({
    units: [unit('t1', 'Đội 1'), unit('t2', 'Đội 2', false), unit('t3', 'Đội 3')],
    officers: [officer('o1', 'An', 'Nguyễn Văn'), officer('o2', 'Khoá', 'Lê Văn', false)],
  });
  const open = async (testId: string) => fireEvent.click(await screen.findByTestId(`${testId}-trigger`));

  it.each([
    ['/so-tam-dinh-chi/new', SUSPENSION],
    ['/so-dinh-chi/new', DISCONTINUATION],
  ])('%s asks the choices of its own register, never the team or account lists', async (path, register) => {
    renderAt(path);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/stay-register/choices', { params: { register } }));
    const asked = vi.mocked(api.get).mock.calls.map(([url]) => url);
    expect(asked).not.toContain('/teams/options');
    expect(asked).not.toContain('/admin/users');
  });

  it('a new entry offers the units the person may write into and the accounts in use', async () => {
    serveLookups(CHOICES);
    renderAt('/so-tam-dinh-chi/new');
    await waitFor(() => expect(screen.getByTestId('stay-assignedTeamId')).toHaveTextContent('Đội 1'));
    await open('stay-assignedTeamId');
    expect(screen.getByTestId('stay-assignedTeamId-option-t3')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-assignedTeamId-option-t2')).not.toBeInTheDocument();
    await open('stay-custodyOfficerId');
    expect(screen.getByTestId('stay-custodyOfficerId-option-o1')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-custodyOfficerId-option-o2')).not.toBeInTheDocument();
  });

  it('editing keeps the current unit and officer of the entry on offer, also after another was chosen', async () => {
    serveLookups(CHOICES);
    stay.get.mockResolvedValue(
      detail({
        assignedTeamId: 't2',
        assignedTeam: { name: 'Đội 2' },
        custodyOfficerId: 'o2',
        custodyOfficer: { firstName: 'Khoá', lastName: 'Lê Văn', username: 'o2' },
      }),
    );
    renderAt('/so-tam-dinh-chi/e1/edit');
    await waitFor(() => expect(screen.getByTestId('stay-custodyOfficerId')).toHaveTextContent('Lê Văn Khoá'));
    await choose('stay-assignedTeamId', 't3');
    await open('stay-assignedTeamId');
    expect(screen.getByTestId('stay-assignedTeamId-option-t2')).toBeInTheDocument();
    await choose('stay-custodyOfficerId', 'o1');
    await open('stay-custodyOfficerId');
    expect(screen.getByTestId('stay-custodyOfficerId-option-o2')).toBeInTheDocument();
  });

  describe('an entry of a stopped team (E-05, AC-110)', () => {
    const stoppedEntry = () =>
      detail({
        assignedTeamId: 't-stopped',
        assignedTeam: { name: 'Đội cũ', status: 'INACTIVE' },
        note: 'ghi chú cũ',
      });

    it('names the stopped team with "(đã ngừng)", in the view too, and does not offer it among the units', async () => {
      serveLookups(CHOICES);
      stay.get.mockResolvedValue(stoppedEntry());
      renderAt('/so-tam-dinh-chi/e1/edit');
      await waitFor(() => expect(screen.getByTestId('stay-assignedTeamId')).toHaveTextContent(L.unitStopped('Đội cũ')));
      await open('stay-assignedTeamId');
      await screen.findByTestId('stay-assignedTeamId-option-t3');
      expect(screen.queryByTestId('stay-assignedTeamId-option-t-stopped')).not.toBeInTheDocument();
    });

    it('a working team keeps its plain name', async () => {
      serveLookups(CHOICES);
      stay.get.mockResolvedValue(
        detail({ assignedTeamId: 't1', assignedTeam: { name: 'Đội 1', status: 'ACTIVE' }, note: 'ghi chú cũ' }),
      );
      renderAt('/so-tam-dinh-chi/e1/edit');
      await waitFor(() => expect(screen.getByTestId('stay-assignedTeamId')).toHaveTextContent('Đội 1'));
      expect(screen.getByTestId('stay-assignedTeamId')).not.toHaveTextContent(L.unitStopped('Đội 1'));
    });

    it('a save that leaves the unit is refused at the unit cell with the note kept; choosing a working team saves it', async () => {
      serveLookups(CHOICES);
      stay.get.mockResolvedValue(stoppedEntry());
      stay.update
        .mockRejectedValueOnce(refusal(400, 'STAY_UNIT_STOPPED', [{ field: 'assignedTeamId' }]))
        .mockResolvedValueOnce({} as never);
      renderAt('/so-tam-dinh-chi/e1/edit');
      await screen.findByDisplayValue('ghi chú cũ');
      type('stay-note', 'ghi chú mới');
      fireEvent.click(screen.getByTestId('stay-save'));
      await within(screen.getByTestId('stay-field-assignedTeamId')).findByText(L.errors.STAY_UNIT_STOPPED);
      expect(stay.update.mock.calls[0][1]).toEqual({ note: 'ghi chú mới' });
      expect(screen.getByTestId('stay-note')).toHaveValue('ghi chú mới');
      await choose('stay-assignedTeamId', 't3');
      fireEvent.click(screen.getByTestId('stay-save'));
      await waitFor(() => expect(stay.update).toHaveBeenCalledTimes(2));
      expect(stay.update.mock.calls[1][1]).toEqual({ note: 'ghi chú mới', assignedTeamId: 't3' });
    });
  });

  const WITH_ME = choicesBody({ officers: [officer('o1', 'An', 'Nguyễn Văn'), officer('u1', 'Tôi', 'Trần')] });

  it('a new entry names the signed-in person as custody officer, which is no change to ask about', async () => {
    serveLookups(WITH_ME);
    const asked = vi.spyOn(window, 'confirm');
    renderAt('/so-tam-dinh-chi/new');
    await waitFor(() => expect(screen.getByTestId('stay-custodyOfficerId')).toHaveTextContent('Trần Tôi'));
    press('Escape');
    expect(asked).not.toHaveBeenCalled();
  });

  it('the officer put by default is saved, and can be cleared', async () => {
    serveLookups(WITH_ME);
    stay.create.mockRejectedValue(refusal(400, 'STAY_DECISION_DATE_IN_FUTURE', [{ field: 'decisionDate' }]));
    renderAt('/so-tam-dinh-chi/new');
    await fillRequired();
    fireEvent.click(screen.getByTestId('stay-save'));
    await waitFor(() => expect(stay.create).toHaveBeenCalledTimes(1));
    expect(stay.create.mock.calls[0][0].custodyOfficerId).toBe('u1');
    fireEvent.click(screen.getByTestId('stay-custodyOfficerId-clear'));
    await waitFor(() => expect(screen.getByTestId('stay-save')).toBeEnabled());
    fireEvent.click(screen.getByTestId('stay-save'));
    await waitFor(() => expect(stay.create).toHaveBeenCalledTimes(2));
    expect(stay.create.mock.calls[1][0].custodyOfficerId).toBeUndefined();
    expect(screen.getByTestId('stay-custodyOfficerId')).not.toHaveTextContent('Trần Tôi');
  });

  it('an entry without an officer gets none when it is edited', async () => {
    serveLookups(WITH_ME);
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('ghi chú cũ');
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/stay-register/choices', expect.anything()));
    await open('stay-custodyOfficerId');
    await screen.findByTestId('stay-custodyOfficerId-option-u1');
    expect(screen.getByTestId('stay-custodyOfficerId-trigger')).not.toHaveTextContent('Trần Tôi');
  });
});

describe('a restored entry shows its restoration (BH-3)', () => {
  const RESTORED = {
    status: 'RESTORED' as const,
    canDelete: false,
    restoreDecisionNumber: '21/QĐ-PH',
    restoreDecisionDate: '2026-03-10T00:00:00.000Z',
    restoreBasis: 'đã bắt được đối tượng',
    restoreResult: 'QUYET_DINH_KHOI_TO',
    note: 'đã trả hồ sơ',
  };

  it.each(['/so-tam-dinh-chi/e1', '/so-tam-dinh-chi/e1/edit'])(
    '%s: status in words, decision number, date, basis, result and note',
    async (path) => {
      stay.get.mockResolvedValue(detail(RESTORED));
      renderAt(path);
      const section = await screen.findByTestId('stay-restoration');
      for (const text of ['21/QĐ-PH', '10/03/2026', 'đã bắt được đối tượng', 'Quyết định khởi tố vụ án hình sự']) {
        expect(within(section).getByText(text)).toBeInTheDocument();
      }
      expect(section).not.toHaveTextContent('QUYET_DINH_KHOI_TO');
      expect(screen.getByTestId('stay-record-history')).toHaveTextContent('Trạng thái: Đã phục hồi');
      expect(screen.getByTestId('stay-note')).toHaveValue('đã trả hồ sơ');
    },
  );

  it('a result it has no words for and empty cells are a dash, never a code', async () => {
    stay.get.mockResolvedValue(detail({ status: 'RESTORED', restoreResult: 'MA_LA' }));
    renderAt('/so-tam-dinh-chi/e1');
    const section = await screen.findByTestId('stay-restoration');
    expect(within(section).getAllByText('—')).toHaveLength(4);
    expect(section).not.toHaveTextContent('MA_LA');
  });

  it('an entry still in force has no such section, and says it is in force', async () => {
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByText(L.form.viewing);
    expect(screen.queryByTestId('stay-restoration')).not.toBeInTheDocument();
    expect(screen.getByTestId('stay-record-history')).toHaveTextContent('Trạng thái: Đang hiệu lực');
  });
});

describe('the source record of an entry (BH-6, SDC-03-06, AC-103)', () => {
  const source = (over: Partial<NonNullable<StayEntryDetail['sourceRecord']>> = {}) => ({
    kind: INCIDENT,
    id: 'i1',
    code: 'VV-2026-00007',
    name: 'Mất trộm tại chợ' as string | null,
    deleted: false,
    ...over,
  });

  it.each([
    ['an incident', source(), '/vu-viec/i1'],
    ['a case', source({ kind: CASE, id: 'c1' }), '/cases/c1'],
  ])('names and links %s', async (_, sourceRecord, href) => {
    stay.get.mockResolvedValue(detail({ sourceRecord }));
    renderAt('/so-tam-dinh-chi/e1');
    const link = await screen.findByRole('link', { name: 'VV-2026-00007 · Mất trộm tại chợ' });
    expect(link).toHaveAttribute('href', href);
    expect(screen.getByTestId('stay-source-record')).toHaveTextContent(L.form.sourceRecord.label(L.list.kinds[sourceRecord.kind]));
  });

  it('shows what a case leaves readable, and still links one whose code and name are both hidden', async () => {
    stay.get.mockResolvedValueOnce(detail({ sourceRecord: source({ kind: CASE, id: 'c1', name: null }) }));
    const first = renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByRole('link', { name: 'VV-2026-00007' })).toBeInTheDocument();
    first.unmount();

    stay.get.mockResolvedValueOnce(detail({ sourceRecord: source({ kind: CASE, id: 'c1', code: null, name: null }) }));
    renderAt('/so-tam-dinh-chi/e1');
    const link = await screen.findByRole('link', { name: L.form.sourceRecord.open(L.list.kinds[CASE]) });
    expect(link).toHaveAttribute('href', '/cases/c1');
    expect(screen.getByTestId('stay-source-record')).not.toHaveTextContent('null');
  });

  it('a deleted record is named and said to be deleted, with no link', async () => {
    stay.get.mockResolvedValue(detail({ sourceRecord: source({ deleted: true }) }));
    renderAt('/so-tam-dinh-chi/e1');
    const line = await screen.findByTestId('stay-source-record');
    expect(line).toHaveTextContent('VV-2026-00007 · Mất trộm tại chợ');
    expect(line).toHaveTextContent('Hồ sơ gốc đã bị xoá');
    expect(within(line).queryByRole('link')).not.toBeInTheDocument();
  });

  it('an entry with no source record the person may read has no line', async () => {
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByText(L.form.viewing);
    expect(screen.queryByTestId('stay-source-record')).not.toBeInTheDocument();
  });

  it('following the link with unsaved changes asks first, and staying keeps them', async () => {
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    stay.get.mockResolvedValue(detail({ sourceRecord: source() }));
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('ghi chú cũ');
    type('stay-note', 'chưa lưu');
    fireEvent.click(screen.getByRole('link', { name: 'VV-2026-00007 · Mất trộm tại chợ' }));
    expect(asked).toHaveBeenCalledWith(L.form.cancelConfirm);
    expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/e1/edit');
    expect(screen.getByTestId('stay-note')).toHaveValue('chưa lưu');
  });
});

describe('why an entry cannot be restored (BH-8, BH-9, SPEC L5)', () => {
  const blocked = (restoreBlock: StayEntryDetail['restoreBlock']) =>
    detail({ incidentId: 'i1', canDelete: false, canRestore: false, restoreBlock });

  it.each<[string, StayEntryDetail['restoreBlock'], string]>([
    [
      'the limitation has run out',
      { reason: 'LIMITATION_EXPIRED' },
      'Đã hết thời hiệu; muốn phục hồi phải có người có quyền sửa thời hiệu (kèm lý do) trước',
    ],
    [
      'the record is no longer suspended',
      { reason: 'RECORD_NOT_SUSPENDED', recordStatus: 'DANG_XAC_MINH' },
      'Hồ sơ gốc đang ở trạng thái Đang xác minh, không còn Tạm đình chỉ nên không phục hồi được. Nhờ quản trị viên đóng bản ghi này bằng "Đóng do đối soát".',
    ],
    [
      'the decision is dated after today',
      { reason: 'DECISION_DATE_IN_FUTURE' },
      L.form.restoreBlockedByFutureDecision,
    ],
    [
      'the case hides the limitation from the person',
      { reason: 'LIMITATION_UNREADABLE' },
      'Bạn không được xem thời hiệu của hồ sơ này nên không phục hồi được. Người được xem thời hiệu phải thực hiện việc phục hồi.',
    ],
  ])('when %s: the words stand where the button would be', async (_, restoreBlock, words) => {
    stay.get.mockResolvedValue(blocked(restoreBlock));
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('stay-restore-blocked')).toHaveTextContent(words);
    expect(screen.queryByTestId('stay-restore')).not.toBeInTheDocument();
  });
});

describe('reading has nothing to cancel (BH-23)', () => {
  it('the view has no "Hủy", top or bottom; the back arrow still leaves', async () => {
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByText(L.form.viewing);
    expect(screen.queryByTestId('form-action-cancel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('form-action-cancel-bottom')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('btn-back'));
    expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi?stdc_loai=INCIDENT');
  });

  it('a view with nothing to do has no empty bar at the bottom', async () => {
    stay.get.mockResolvedValue(detail({ canEdit: false, canDelete: false }));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByText(L.form.subtitle('TDC-2026-00007'));
    expect(screen.queryByTestId('form-action-bar-bottom')).not.toBeInTheDocument();
  });

  it.each(['/so-tam-dinh-chi/new', '/so-tam-dinh-chi/e1/edit'])('%s keeps "Hủy"', async (path) => {
    stay.get.mockResolvedValue(detail());
    renderAt(path);
    expect(await screen.findByTestId('form-action-cancel')).toBeInTheDocument();
    expect(screen.getByTestId('form-action-cancel-bottom')).toBeInTheDocument();
  });
});

describe('cells the case\'s field policy hides from this person (BR-18)', () => {
  const MASKED = [
    'crimeId',
    'content',
    'occurredOn',
    'severity',
    'reasonCodes',
    'decisionNumber',
    'decisionDate',
    'assignedTeamId',
    'custodyOfficerId',
    'legalBasisClause',
  ] as const;
  /** An entry of a case as such a person reads it: the hidden cells blank, their names listed. */
  const masked = (over: Partial<StayEntryDetail> = {}) =>
    detail({
      recordKind: CASE,
      caseId: 'c1',
      crimeId: null,
      content: null,
      occurredOn: null,
      severity: null,
      reasonCodes: [],
      decisionNumber: null,
      decisionDate: null,
      assignedTeamId: null,
      custodyOfficerId: null,
      legalBasisClause: null,
      maskedCells: [...MASKED, 'previousStatus'],
      ...over,
    });

  it.each(['/so-tam-dinh-chi/e1', '/so-tam-dinh-chi/e1/edit'])(
    '%s says "Hạn chế" in each, read-only and not required',
    async (path) => {
      stay.get.mockResolvedValue(masked());
      renderAt(path);
      await screen.findByDisplayValue('ghi chú cũ');
      for (const cell of MASKED) {
        const input = screen.getByTestId(`stay-${cell}`);
        expect(input, cell).toHaveValue('Hạn chế');
        expect(input, cell).toHaveAttribute('readonly');
        expect(screen.getByTestId(`stay-field-${cell}`), cell).not.toHaveTextContent('*');
      }
      expect(screen.getByTestId('stay-record-history')).toHaveTextContent('Trạng thái trước: Hạn chế');
    },
  );

  it('saves what was changed without asking for the hidden cells or sending them', async () => {
    // A strict source: every required cell is asked for, hidden ones excepted.
    stay.get.mockResolvedValue(masked({ source: StaySource.MANUAL }));
    stay.update.mockResolvedValue(masked());
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByDisplayValue('ghi chú cũ');
    type('stay-note', 'đã đối chiếu');
    press('F2');
    await waitFor(() => expect(stay.update).toHaveBeenCalledWith('e1', { note: 'đã đối chiếu' }, expect.any(String)));
    expect(screen.queryByTestId('stay-errors')).not.toBeInTheDocument();
  });

  it('an article chosen does not fill a hidden cell to be sent', async () => {
    CRIMES.push({ id: 'c200', code: 'D200', name: 'Tội có phân loại', pc02Relevant: true, articleNo: 200, defaultSeverity: 'NGHIEM_TRONG' as never, abbreviation: 'TPL' });
    try {
      stay.get.mockResolvedValue(detail({ maskedCells: ['severity'] }));
      stay.update.mockResolvedValue(detail());
      renderAt('/so-tam-dinh-chi/e1/edit');
      await screen.findByDisplayValue('ghi chú cũ');
      await choose('stay-crimeId', 'D200');
      press('F2');
      await waitFor(() => expect(stay.update).toHaveBeenCalled());
      expect(stay.update.mock.calls[0][1]).toEqual({ crimeId: 'c200', crimeAbbreviation: 'TPL' });
    } finally {
      CRIMES.pop();
    }
  });

  it('a restored entry says which cells of its restoration are restricted', async () => {
    stay.get.mockResolvedValue(
      masked({ status: 'RESTORED', restoreResult: 'QUYET_DINH_KHOI_TO', maskedCells: ['restoreDecisionNumber', 'restoreBasis'] }),
    );
    renderAt('/so-tam-dinh-chi/e1');
    const section = await screen.findByTestId('stay-restoration');
    expect(within(section).getAllByText('Hạn chế')).toHaveLength(2);
    // The day of the decision was never recorded: empty, not restricted.
    expect(within(section).getByText('—')).toBeInTheDocument();
  });

  it.each([
    ['its name', { code: 'VA-1', name: null }, ['sourceName'], 'VA-1 · Hạn chế'],
    ['code and name', { code: null, name: null }, ['sourceName', 'sourceCode'], 'Mở Vụ án · Hạn chế'],
  ])('the source record says it hides %s', async (_, shown, maskedCells, text) => {
    stay.get.mockResolvedValue(
      masked({ maskedCells, sourceRecord: { kind: CASE, id: 'c1', deleted: false, ...shown } }),
    );
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByRole('link', { name: text })).toHaveAttribute('href', '/cases/c1');
  });
});

// BR-15: a pair saved by who could not be told of it is found again by who reads both (the server decides who).
describe('another entry of the same decision', () => {
  const others = [
    { id: 'e2', code: 'TDC-2026-00008' },
    { id: 'e3', code: 'TDC-2026-00009' },
  ];

  it('is warned of on the detail, with the way to each', async () => {
    stay.get.mockResolvedValue(detail({ duplicates: others }));
    renderAt('/so-tam-dinh-chi/e1');
    const warning = await screen.findByTestId('stay-duplicates');
    expect(warning).toHaveTextContent(L.form.sameDecision('TDC-2026-00008, TDC-2026-00009'));
    fireEvent.click(within(warning).getByRole('button', { name: L.form.openEntry('TDC-2026-00008') }));
    expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/e2');
  });

  it('opens the other entry on its first tab, whatever tab the person left', async () => {
    stay.get.mockImplementation(async (id: string) => (id === 'e2' ? detail({ id: 'e2' }) : detail({ duplicates: others })));
    renderAt('/so-tam-dinh-chi/e1');
    const warning = await screen.findByTestId('stay-duplicates');
    fireEvent.click(screen.getByTestId('tab-decision'));
    fireEvent.click(within(warning).getByRole('button', { name: L.form.openEntry('TDC-2026-00008') }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/e2'));
    await waitFor(() => expect(screen.getByTestId('stay-panel-general')).toHaveAttribute('data-active', 'true'));
  });

  it('is silent when the server names none', async () => {
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('stay-form')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-duplicates')).not.toBeInTheDocument();
  });

  it('offers no way out of a form with unsaved changes', async () => {
    stay.get.mockResolvedValue(detail({ duplicates: others }));
    renderAt('/so-tam-dinh-chi/e1/edit');
    const warning = await screen.findByTestId('stay-duplicates');
    expect(within(warning).getAllByRole('button')).toHaveLength(2);
    fireEvent.change(screen.getByTestId('stay-note'), { target: { value: 'ghi chú mới' } });
    expect(within(warning).queryByRole('button')).not.toBeInTheDocument();
    expect(warning).toHaveTextContent('TDC-2026-00008');
  });
});

// AC-15, AC-45 to AC-48: the date shown while the cells are filled, and the commands on it.
describe('the limitation on the form', () => {
  const computed = (over: Record<string, unknown> = {}) => ({
    status: 'COMPUTED',
    endsOn: '2028-03-08',
    mode: 'BY_OCCURRENCE',
    explanation: { anchor: 'OCCURRED_ON', anchorOn: '2018-03-08', years: 10, severity: 'NGHIEM_TRONG' },
    missing: [],
    ...over,
  });
  const adjusters = ['edit:SuspensionEntry', 'adjustLimitation:SuspensionEntry'];

  it('V-04: "Nghiêm trọng" + a day of the offence shows 08/03/2028 and its line, before anything is saved', async () => {
    stay.previewLimitation.mockResolvedValue(computed() as never);
    renderAt('/so-tam-dinh-chi/new');
    await choose('stay-severity', 'NGHIEM_TRONG');
    type('stay-occurredOn', '2018-03-08');
    await waitFor(() => expect(screen.getByTestId('limitation-date')).toHaveTextContent('08/03/2028'));
    expect(screen.getByTestId('limitation-explanation')).toHaveTextContent('Ngày xảy ra 08/03/2018 + 10 năm');
    expect(stay.previewLimitation).toHaveBeenLastCalledWith({
      severity: 'NGHIEM_TRONG',
      occurredOn: '2018-03-08',
      receivedOn: null,
    });
    expect(stay.create).not.toHaveBeenCalled();
  });

  it('V-05: without the day of the offence it counts from the day of receipt and says "Tạm tính"', async () => {
    stay.previewLimitation.mockImplementation(async (input) =>
      (input.occurredOn
        ? computed()
        : computed({
            endsOn: '2036-01-05',
            mode: 'PROVISIONAL',
            explanation: { anchor: 'RECEIVED_ON', anchorOn: '2026-01-05', years: 10, severity: 'NGHIEM_TRONG' },
          })) as never,
    );
    renderAt('/so-tam-dinh-chi/new');
    await choose('stay-severity', 'NGHIEM_TRONG');
    type('stay-receivedOn', '2026-01-05');
    await waitFor(() => expect(screen.getByTestId('limitation-provisional')).toHaveTextContent(L.limitation.provisional));
    expect(screen.getByTestId('limitation-explanation')).toHaveTextContent('Ngày tiếp nhận 05/01/2026 + 10 năm');
    // The day of the offence typed later takes the label away (AC-45).
    type('stay-occurredOn', '2018-03-08');
    await waitFor(() => expect(screen.queryByTestId('limitation-provisional')).not.toBeInTheDocument());
  });

  it('a new entry has no command to adjust: there is nothing stored to adjust', async () => {
    held.permissions = ['write:SuspensionEntry', ...adjusters];
    renderAt('/so-tam-dinh-chi/new');
    expect(await screen.findByTestId('limitation-preview')).toBeInTheDocument();
    expect(screen.queryByTestId('limitation-action-manual')).not.toBeInTheDocument();
  });

  it('an entry set by hand shows its date with the reason and offers to go back to the rule', async () => {
    held.permissions = adjusters;
    stay.get.mockResolvedValue(
      detail({ limitationMode: 'MANUAL', limitationEndsOn: '2031-06-30T00:00:00.000Z', limitationAdjustReason: 'Theo công văn 12' }),
    );
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('limitation-date')).toHaveTextContent('30/06/2031');
    expect(screen.getByText(L.limitation.reason('Theo công văn 12'))).toBeInTheDocument();
    expect(stay.previewLimitation).not.toHaveBeenCalled();
    expect(screen.getByTestId('limitation-action-recompute')).toBeInTheDocument();
    expect(screen.getByTestId('limitation-action-manual')).toBeInTheDocument();
  });

  it('who holds the right sees the three commands; the dialog saves with the stamp read and the entry is read again', async () => {
    held.permissions = adjusters;
    stay.get.mockResolvedValue(detail({ severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08T00:00:00.000Z' }));
    stay.previewLimitation.mockResolvedValue(computed() as never);
    stay.adjustLimitation.mockResolvedValue({} as never);
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('limitation-action-not-applicable'));
    fireEvent.change(await screen.findByTestId('limitation-adjust-reason'), { target: { value: 'Tội danh không có thời hiệu' } });
    fireEvent.click(screen.getByTestId('limitation-adjust-confirm'));
    expect(await screen.findByTestId('limitation-adjust-done')).toBeInTheDocument();
    expect(stay.adjustLimitation).toHaveBeenCalledWith('e1', {
      kind: 'NOT_APPLICABLE',
      reason: 'Tội danh không có thời hiệu',
      expectedUpdatedAt: '2026-03-03T01:00:00.000Z',
    });
    stay.get.mockClear();
    fireEvent.click(screen.getByTestId('limitation-adjust-close'));
    await waitFor(() => expect(stay.get).toHaveBeenCalled());
  });

  it('without the right to adjust the limitation there is no command', async () => {
    held.permissions = ['edit:SuspensionEntry'];
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('limitation-preview')).toBeInTheDocument();
    expect(screen.queryByTestId('limitation-action-manual')).not.toBeInTheDocument();
  });

  // The routes answer 403 to who the case's policy hides the limitation from: the buttons are not offered at all.
  it('a limitation the case hides from the person: said to be restricted, no command, nothing computed', async () => {
    held.permissions = adjusters;
    stay.get.mockResolvedValue(detail({ maskedCells: ['limitationEndsOn'] }));
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('limitation-restricted')).toHaveTextContent(L.restricted);
    expect(screen.queryByTestId('limitation-action-manual')).not.toBeInTheDocument();
    expect(screen.queryByTestId('limitation-action-not-applicable')).not.toBeInTheDocument();
    expect(screen.queryByTestId('limitation-action-recompute')).not.toBeInTheDocument();
    expect(stay.previewLimitation).not.toHaveBeenCalled();
  });

  it('with a cell typed and not saved, the commands wait: they act on the entry as stored', async () => {
    held.permissions = adjusters;
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1/edit');
    expect(await screen.findByTestId('limitation-action-manual')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('stay-note'), { target: { value: 'ghi chú mới' } });
    expect(screen.queryByTestId('limitation-action-manual')).not.toBeInTheDocument();
    expect(screen.getByTestId('limitation-save-first')).toHaveTextContent(L.limitation.adjust.saveFirst);
  });

  it('an entry that has ended keeps the date it ended with and has no command', async () => {
    held.permissions = adjusters;
    stay.get.mockResolvedValue(detail({ status: 'EXPIRED', limitationEndsOn: '2026-02-01T00:00:00.000Z' }));
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('limitation-date')).toHaveTextContent('01/02/2026');
    expect(screen.getByText(L.limitation.ended)).toBeInTheDocument();
    expect(screen.queryByTestId('limitation-action-manual')).not.toBeInTheDocument();
  });
});

describe('the reviews of the entry on its form (S-07, AC-52, AC-54)', () => {
  const reviewer = ['recordReview:SuspensionEntry'];
  const person = { id: 'u1', firstName: 'An', lastName: 'Nguyễn', username: 'an' };
  const row = (over: Record<string, unknown>) => ({
    id: 'r1',
    entryId: 'e1',
    reviewedOn: '2026-12-01T00:00:00.000Z',
    period: 'MONTH',
    conclusion: { id: 'k1', name: 'Tiếp tục theo dõi' },
    content: 'đã kiểm tra',
    correctsReviewId: null,
    createdBy: person,
    createdAt: '2026-12-01T03:00:00.000Z',
    corrected: false,
    ...over,
  });
  const serveReviews = (body: object) => {
    const lookups = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, config?: object) =>
      url.endsWith('/reviews') ? { data: body } : lookups(url, config),
    );
  };

  it('shows the latest review that counts, the flag, and the rows with "Đính chính" as their only action', async () => {
    held.permissions = reviewer;
    stay.get.mockResolvedValue(detail());
    serveReviews({ items: [row({})], lastReviewedOn: '2026-12-01T00:00:00.000Z', overdue: true });
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('review-last')).toHaveTextContent('01/12/2026');
    expect(screen.getByTestId('review-overdue-flag')).toHaveTextContent(stayRegisterReview.list.overdue);
    expect(within(await screen.findByTestId('review-row')).getAllByRole('button')).toHaveLength(1);
    expect(screen.getByTestId('review-record')).toBeInTheDocument();
  });

  it('a corrected row is struck through with "đã đính chính"', async () => {
    held.permissions = reviewer;
    stay.get.mockResolvedValue(detail());
    serveReviews({
      items: [row({ id: 'r2', correctsReviewId: 'r1', content: 'ghi nhầm' }), row({ corrected: true })],
      lastReviewedOn: null,
      overdue: false,
    });
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('review-corrected-note')).toHaveTextContent(stayRegisterReview.list.corrected);
  });

  it('without the right to record a review there is no button and no correction, but the rows can be read', async () => {
    held.permissions = ['read:SuspensionEntry'];
    stay.get.mockResolvedValue(detail());
    serveReviews({ items: [row({})], lastReviewedOn: '2026-12-01T00:00:00.000Z', overdue: false });
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('review-row')).toBeInTheDocument();
    expect(screen.queryByTestId('review-record')).not.toBeInTheDocument();
    expect(screen.queryByTestId('review-correct')).not.toBeInTheDocument();
  });

  it('an entry that has ended takes no review: no button, no correction, no overdue flag', async () => {
    held.permissions = reviewer;
    stay.get.mockResolvedValue(detail({ status: 'RESTORED' }));
    serveReviews({ items: [row({})], lastReviewedOn: '2026-12-01T00:00:00.000Z', overdue: false });
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('review-row')).toBeInTheDocument();
    expect(screen.queryByTestId('review-record')).not.toBeInTheDocument();
    expect(screen.queryByTestId('review-correct')).not.toBeInTheDocument();
    expect(screen.queryByTestId('review-overdue-flag')).not.toBeInTheDocument();
  });

  it('is on the tab "Thời hiệu và rà soát" with the limitation, and under no other tab (AC-12)', async () => {
    held.permissions = reviewer;
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1');
    const section = await screen.findByTestId('stay-section-reviews');
    expect(section.closest('[role="tabpanel"]')).toBe(screen.getByTestId('stay-panel-limitation'));
  });

  it('takes a new review on an entry being read: the box is not in the read-only mode of the form', async () => {
    held.permissions = reviewer;
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('tab-limitation'));
    fireEvent.click(screen.getByTestId('review-record'));
    expect(await screen.findByTestId('review-conclusion-trigger')).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('review-period-trigger')).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('review-content')).not.toHaveAttribute('readonly');
  });

  it('keeps the person on that tab once a written review made the entry read again (AC-52)', async () => {
    held.permissions = reviewer;
    stay.get
      .mockResolvedValueOnce(detail())
      .mockResolvedValue(detail({ updatedAt: '2026-03-04T01:00:00.000Z', note: 'đọc lại' }));
    vi.mocked(api.post).mockResolvedValue({ data: {} });
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('tab-limitation'));
    fireEvent.click(screen.getByTestId('review-record'));
    await choose('review-conclusion', 'fs1');
    fireEvent.click(screen.getByTestId('review-dialog-confirm'));
    fireEvent.click(await screen.findByTestId('review-dialog-close'));
    await waitFor(() => expect(screen.getByTestId('stay-note')).toHaveValue('đọc lại'));
    expect(screen.getByTestId('stay-panel-limitation')).toHaveAttribute('data-active', 'true');
  });

  it('a failed read of the reviews is said and can be tried again, never shown as "no review yet"', async () => {
    held.permissions = reviewer;
    stay.get.mockResolvedValue(detail());
    const lookups = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, config?: object) => {
      if (url.endsWith('/reviews')) throw new Error('network');
      return lookups(url, config);
    });
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('review-load-error')).toHaveTextContent(stayRegisterReview.list.loadFailed);
    expect(screen.queryByTestId('review-list-empty')).not.toBeInTheDocument();
  });
});

describe('recognising the expiry of an entry (S-11, AC-41, AC-42, AC-43)', () => {
  const EXPIRED = { canRecogniseExpiry: true, expiryNeedsReason: false, canEdit: false, canDelete: false };

  it('offers "Ghi nhận hết thời hiệu" when the server says the entry may take it, and opens the dialog', async () => {
    stay.get.mockResolvedValue(detail(EXPIRED));
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-recognise-expiry'));
    expect(await screen.findByTestId('expiry-decision-number')).toBeInTheDocument();
    // The limitation is computed: the reason is optional and no star marks it.
    expect(screen.getByTestId('expiry-field-reason')).not.toHaveTextContent('*');
  });

  it('asks the reason too when the limitation cannot be computed (BR-12)', async () => {
    stay.get.mockResolvedValue(detail({ ...EXPIRED, expiryNeedsReason: true }));
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-recognise-expiry'));
    expect(await screen.findByTestId('expiry-field-reason')).toHaveTextContent('*');
  });

  it('has no such button while the limitation is running, the client keeping no rule of its own', async () => {
    stay.get.mockResolvedValue(detail({ canRecogniseExpiry: false }));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByTestId('stay-form');
    expect(screen.queryByTestId('stay-recognise-expiry')).not.toBeInTheDocument();
  });

  it('comes from a row of the list: ?recogniseExpiry=1 opens the dialog once the entry is read', async () => {
    stay.get.mockResolvedValue(detail(EXPIRED));
    renderAt('/so-tam-dinh-chi/e1?recogniseExpiry=1');
    expect(await screen.findByTestId('expiry-decision-number')).toBeInTheDocument();
  });

  it('does not open the dialog for an entry that cannot take the expiry, whatever the address says', async () => {
    stay.get.mockResolvedValue(detail({ canRecogniseExpiry: false }));
    renderAt('/so-tam-dinh-chi/e1?recogniseExpiry=1');
    await screen.findByTestId('stay-form');
    expect(screen.queryByTestId('expiry-decision-number')).not.toBeInTheDocument();
  });

  it('says "Đang chờ duyệt: <action>" on the entry while a legal action of its case waits', async () => {
    stay.get.mockResolvedValue(
      detail({
        recordKind: CASE,
        caseId: 'case-1',
        pendingAction: { actionCode: 'RESTORE_SUSPENDED', status: 'SUBMITTED', requestId: 'req-1' },
      }),
    );
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('pending-action')).toHaveTextContent('Đang chờ duyệt');
    expect(screen.getByTestId('pending-action-open')).toHaveAttribute(
      'href',
      '/cases/case-1/governance?tab=legal&action=req-1',
    );
  });

  it('after the expiry of a case under legal actions is confirmed, says so and what comes next', async () => {
    stay.get.mockResolvedValue(detail({ recordKind: CASE, caseId: 'case-1', expiryConfirmed: true }));
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('expiry-confirmed')).toBeInTheDocument();
    expect(screen.queryByTestId('pending-action')).not.toBeInTheDocument();
  });

  it('shows no label when nothing waits', async () => {
    stay.get.mockResolvedValue(detail());
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByTestId('stay-form');
    expect(screen.queryByTestId('pending-action')).not.toBeInTheDocument();
    expect(screen.queryByTestId('expiry-confirmed')).not.toBeInTheDocument();
  });
});

describe('the tab of the history (AC-21)', () => {
  const ROW = {
    id: 'ch1',
    kind: 'UPDATE',
    at: '2026-12-10T03:00:00.000Z',
    by: { id: 'u1', firstName: 'An', lastName: 'Nguyễn', username: 'an' },
    field: 'decisionNumber',
    oldValue: '21/QĐ',
    newValue: '22/QĐ',
    reason: null,
    restricted: false,
  };

  it('lists what the server recorded for the entry, in place of the note that said "later"', async () => {
    stay.get.mockResolvedValue(detail());
    const lookups = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, config?: object) =>
      url === '/stay-register/entries/e1/history' ? { data: { items: [ROW], truncated: false } } : lookups(url, config),
    );
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByTestId('stay-form');
    fireEvent.click(await screen.findByTestId('tab-history'));
    const row = await screen.findByTestId('stay-history-row');
    expect(row).toHaveTextContent('Sửa ô “Số QĐ tạm đình chỉ”');
    expect(row).toHaveTextContent('21/QĐ → 22/QĐ');
    expect(screen.queryByTestId('stay-history-soon')).not.toBeInTheDocument();
  });

  it('a new entry has no history tab: nothing was recorded yet', async () => {
    renderAt('/so-tam-dinh-chi/new');
    await screen.findByTestId('stay-form');
    expect(screen.queryByTestId('tab-history')).not.toBeInTheDocument();
  });
});

describe('cells the server locks (BR-05, BR-20, BR-34; AC-40, AC-73)', () => {
  const governed = GOVERNED.map((field) => ({ field, reason: 'GOVERNED_BY_CASE' }));
  const CASE_LOCKED = { recordKind: CASE, caseId: 'c1', lockedFields: governed } as Partial<StayEntryDetail>;

  it('a case under legal governance: the number, the date and the grounds are read-only and say how to change them (AC-73)', async () => {
    stay.get.mockResolvedValue(detail(CASE_LOCKED));
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByTestId('stay-form');
    for (const cell of ['stay-decisionNumber', 'stay-decisionDate', 'stay-legalBasisClause', 'stay-legalBasisContent'])
      expect(screen.getByTestId(cell)).toHaveAttribute('readonly');
    for (const field of GOVERNED)
      expect(screen.getByTestId(`stay-locked-${field}`)).toHaveTextContent(L.form.locked.governed);
    expect(L.form.locked.governed).toBe('Đổi bằng hành động pháp lý tại Vụ án');
    expect(screen.getByTestId('stay-content')).not.toHaveAttribute('readonly');
    expect(screen.getByTestId('stay-note')).not.toHaveAttribute('readonly');
    expect(screen.queryByTestId('stay-locked-content')).not.toBeInTheDocument();
  });

  it('the note is on the same screen in reading mode', async () => {
    stay.get.mockResolvedValue(detail(CASE_LOCKED));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByTestId('stay-form');
    expect(screen.getByTestId('stay-locked-decisionNumber')).toHaveTextContent(L.form.locked.governed);
  });

  it('saving after another cell changed sends that cell and none of the locked ones', async () => {
    stay.get.mockResolvedValue(detail(CASE_LOCKED));
    stay.update.mockResolvedValue(detail(CASE_LOCKED));
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByTestId('stay-form');
    type('stay-note', 'ghi chú mới');
    await act(async () => {
      fireEvent.click(screen.getByTestId('stay-save'));
    });
    expect(stay.update).toHaveBeenCalledWith('e1', { note: 'ghi chú mới' }, '2026-03-03T01:00:00.000Z');
  });

  it('an entry in force with nothing locked keeps every cell open and shows no note', async () => {
    stay.get.mockResolvedValue(detail({ lockedFields: [] }));
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByTestId('stay-form');
    expect(screen.getByTestId('stay-decisionNumber')).not.toHaveAttribute('readonly');
    expect(screen.queryByTestId('stay-locked-decisionNumber')).not.toBeInTheDocument();
  });

  it.each(['EXPIRED', 'MOVED_TO_DISCONTINUATION', 'MERGED', 'RECONCILED'])(
    'an entry ended as %s but not restored keeps its cells open: the server locks nothing of it (BR-05)',
    async (status) => {
      stay.get.mockResolvedValue(detail({ status } as never));
      renderAt('/so-tam-dinh-chi/e1/edit');
      await screen.findByTestId('stay-form');
      expect(screen.queryByTestId('stay-restored-note-only')).not.toBeInTheDocument();
      for (const cell of ['stay-content', 'stay-decisionNumber', 'stay-legalBasisClause'])
        expect(screen.getByTestId(cell)).not.toHaveAttribute('readonly');
    },
  );

  it('the server refusing a locked cell is worded, never shown as its code', async () => {
    stay.get.mockResolvedValue(detail({ lockedFields: [] }));
    stay.update.mockRejectedValue(refusal(409, 'STAY_ENTRY_RESTORED_NOTE_ONLY', [{ field: 'content' }]));
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByTestId('stay-form');
    type('stay-content', 'khác');
    await act(async () => {
      fireEvent.click(screen.getByTestId('stay-save'));
    });
    expect(await screen.findByText(L.errors.STAY_ENTRY_RESTORED_NOTE_ONLY)).toBeInTheDocument();
    expect(L.errors.STAY_ENTRY_RESTORED_NOTE_ONLY).toBe('Bản ghi đã phục hồi chỉ còn sửa được Ghi chú.');
  });

  it('an entry flagged "Thiếu thông tin" is saved when only another cell changes (AC-13)', async () => {
    const flagged = detail({ missingInfo: true, source: 'EXCEL', decisionNumber: null, decisionDate: null, content: '' } as never);
    stay.get.mockResolvedValue(flagged);
    stay.update.mockResolvedValue(flagged);
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByTestId('stay-form');
    type('stay-note', 'bổ sung sau');
    await act(async () => {
      fireEvent.click(screen.getByTestId('stay-save'));
    });
    expect(stay.update).toHaveBeenCalledWith('e1', { note: 'bổ sung sau' }, '2026-03-03T01:00:00.000Z');
  });
});

describe('an entry that has no record (BR-17, L8, AC-18, AC-39)', () => {
  const FREE_ENTRY = { canAttach: true, canRestoreUnattached: true, canCreateRecord: true };
  const HOLDER = [
    'read:SuspensionEntry',
    'edit:SuspensionEntry',
    'restore:SuspensionEntry',
    'edit:Incident',
    'write:Incident',
  ];
  const CANDIDATE = {
    kind: INCIDENT,
    id: 'inc-1',
    code: '2026-00042',
    name: 'Trộm cắp',
    status: 'TAM_DINH_CHI',
    activeEntry: null,
  };

  it('offers "Gắn hồ sơ gốc" and "Phục hồi" exactly when the server says so', async () => {
    held.permissions = HOLDER;
    stay.get.mockResolvedValue(detail(FREE_ENTRY));
    renderAt('/so-tam-dinh-chi/e1');
    expect(await screen.findByTestId('stay-attach')).toBeInTheDocument();
    expect(screen.getByTestId('stay-restore')).toBeInTheDocument();
  });

  it('offers neither when the server says no: the client keeps no rule of its own', async () => {
    held.permissions = HOLDER;
    stay.get.mockResolvedValue(detail({ canAttach: false, canRestoreUnattached: false }));
    renderAt('/so-tam-dinh-chi/e1');
    await screen.findByTestId('stay-form');
    expect(screen.queryByTestId('stay-attach')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-restore')).not.toBeInTheDocument();
  });

  it('offers neither on the edit address of the entry: they act on an entry that is only read', async () => {
    held.permissions = HOLDER;
    stay.get.mockResolvedValue(detail(FREE_ENTRY));
    renderAt('/so-tam-dinh-chi/e1/edit');
    await screen.findByTestId('stay-form');
    expect(screen.queryByTestId('stay-attach')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-restore')).not.toBeInTheDocument();
  });

  /** The capabilities of the case: why an action cannot run now, by action code. */
  const capabilities = (code: string, reasons: string[]) => {
    const lookups = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, config?: object) =>
      url === '/cases/c1/actions/capabilities'
        ? ({ data: { success: true, data: { actions: [{ code, reasons }] } } } as never)
        : lookups(url, config),
    );
  };

  it.each([
    ['/so-tam-dinh-chi/e1', 'SUSPENSION', 'RESTORE_SUSPENDED'],
    ['/so-dinh-chi/e1', 'DISCONTINUATION', 'RESTORE_DISCONTINUED'],
  ])('%s: "Phục hồi" of a case entry is locked, with the reason, while no published rule has the action (AC-113)', async (path, register, code) => {
    held.permissions = HOLDER;
    stay.get.mockResolvedValue(detail({ recordKind: CASE, caseId: 'c1', register, canRestore: true } as never));
    capabilities(code, ['ACTION_NOT_IN_PUBLISHED_RULE']);
    renderAt(path);
    expect(await screen.findByTestId('stay-restore-unpublished')).toHaveTextContent(
      L.legalActionErrors.ACTION_NOT_IN_PUBLISHED_RULE,
    );
    expect(screen.getByTestId('stay-restore')).toBeDisabled();
  });

  it('a case entry whose restoring action is published can be restored', async () => {
    held.permissions = HOLDER;
    stay.get.mockResolvedValue(detail({ recordKind: CASE, caseId: 'c1', canRestore: true } as never));
    capabilities('RESTORE_SUSPENDED', ['SOURCE_STATE_MISMATCH']);
    renderAt('/so-tam-dinh-chi/e1');
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/cases/c1/actions/capabilities'));
    expect(screen.getByTestId('stay-restore')).toBeEnabled();
    expect(screen.queryByTestId('stay-restore-unpublished')).not.toBeInTheDocument();
  });

  it('"Phục hồi" asks how the entry gets its record, without reading any incident', async () => {
    held.permissions = HOLDER;
    stay.get.mockResolvedValue(detail(FREE_ENTRY));
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-restore'));
    expect(await screen.findByTestId('restore-choice')).toBeInTheDocument();
    expect(vi.mocked(api.get).mock.calls.some(([url]) => String(url).startsWith('/incidents/'))).toBe(false);
  });

  it('"Tạo hồ sơ mới" restores through the new record, and closing reads the entry again (V-10)', async () => {
    held.permissions = HOLDER;
    stay.get.mockResolvedValue(detail(FREE_ENTRY));
    stay.restoreNewRecord.mockResolvedValue({
      outcome: 'RESTORED',
      entry: detail({ status: 'RESTORED' }),
      record: { kind: INCIDENT, id: 'inc-new', code: '2026-00100' },
      status: 'DANG_XAC_MINH',
    });
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-restore'));
    fireEvent.click(await screen.findByTestId('restore-choice-new'));
    await screen.findByTestId('restore-decision-number');
    type('restore-decision-number', '23/QĐ-PH');
    type('restore-decision-date', '2026-03-10');
    type('restore-basis', 'căn cứ');
    stay.get.mockResolvedValue(detail({ status: 'RESTORED', updatedAt: '2026-03-11T01:00:00.000Z' }));
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-restore-confirm'));
    });
    expect(await screen.findByTestId('restore-done-new')).toHaveTextContent('2026-00100');
    expect(stay.restoreNewRecord).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({ restoreDecisionNumber: '23/QĐ-PH', expectedUpdatedAt: '2026-03-03T01:00:00.000Z' }),
    );
    expect(stay.get).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('btn-restore-close'));
    await waitFor(() => expect(stay.get).toHaveBeenCalledTimes(2));
  });

  it('"Gắn hồ sơ có sẵn" in the Restore box opens the dialog of S-09 in its place', async () => {
    held.permissions = HOLDER;
    stay.get.mockResolvedValue(detail(FREE_ENTRY));
    stay.attachableRecords.mockResolvedValue({ items: [CANDIDATE] });
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-restore'));
    fireEvent.click(await screen.findByTestId('restore-choice-attach'));
    fireEvent.click(screen.getByTestId('btn-restore-confirm'));
    expect(await screen.findByTestId('attach-list')).toBeInTheDocument();
    expect(screen.queryByTestId('restore-dialog')).not.toBeInTheDocument();
  });

  it.each([
    ['carries on with the restoration once the record is attached', true],
    ['does not carry on where the entry can no longer be restored (merged into another)', false],
  ])('"Gắn hồ sơ có sẵn" from the Restore box %s', async (_name, canRestore) => {
    held.permissions = HOLDER;
    stay.get.mockResolvedValue(detail(FREE_ENTRY));
    stay.attachableRecords.mockResolvedValue({ items: [CANDIDATE] });
    stay.attach.mockResolvedValue({
      entry: detail({ incidentId: 'inc-1' }),
      record: { kind: INCIDENT, id: 'inc-1', code: '2026-00042' },
    });
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-restore'));
    fireEvent.click(await screen.findByTestId('restore-choice-attach'));
    fireEvent.click(screen.getByTestId('btn-restore-confirm'));
    fireEvent.click(await screen.findByTestId('attach-pick-inc-1'));
    stay.get.mockResolvedValue(detail({ incidentId: 'inc-1', canAttach: false, canRestore, updatedAt: '2026-03-11T01:00:00.000Z' }));
    fireEvent.click(screen.getByTestId('attach-confirm'));
    await screen.findByTestId('attach-done');
    fireEvent.click(screen.getByTestId('attach-close'));
    await waitFor(() => expect(stay.get).toHaveBeenCalledTimes(2));
    if (canRestore) expect(await screen.findByTestId('restore-dialog')).toBeInTheDocument();
    else {
      await waitFor(() => expect(screen.queryByTestId('stay-attach')).not.toBeInTheDocument());
      expect(screen.queryByTestId('restore-dialog')).not.toBeInTheDocument();
    }
  });

  it('attaches from "Gắn hồ sơ gốc", and closing the dialog reads the entry again', async () => {
    held.permissions = HOLDER;
    stay.get.mockResolvedValue(detail(FREE_ENTRY));
    stay.attachableRecords.mockResolvedValue({ items: [CANDIDATE] });
    stay.attach.mockResolvedValue({
      entry: detail({ incidentId: 'inc-1' }),
      record: { kind: INCIDENT, id: 'inc-1', code: '2026-00042' },
    });
    renderAt('/so-tam-dinh-chi/e1');
    fireEvent.click(await screen.findByTestId('stay-attach'));
    fireEvent.click(await screen.findByTestId('attach-pick-inc-1'));
    stay.get.mockResolvedValue(detail({ incidentId: 'inc-1', canAttach: false, updatedAt: '2026-03-11T01:00:00.000Z' }));
    fireEvent.click(screen.getByTestId('attach-confirm'));
    await screen.findByTestId('attach-done');
    expect(stay.attach).toHaveBeenCalledWith('e1', { recordId: 'inc-1', expectedUpdatedAt: '2026-03-03T01:00:00.000Z' });
    expect(stay.get).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('attach-close'));
    await waitFor(() => expect(stay.get).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByTestId('stay-attach')).not.toBeInTheDocument());
  });
});
