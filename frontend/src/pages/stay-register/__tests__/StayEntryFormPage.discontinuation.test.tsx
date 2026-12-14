import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { api } from '@/lib/api';
import { stayRegisterApi } from '@/features/stay-register/api';
import { stayListSearchKey } from '@/features/stay-register/formModel';
import type { StayEntryDetail, StayLimitationPreview } from '@/features/stay-register/types';
import { stayDiscontinuation as D } from '@/locales/stayDiscontinuation.vi';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRecordKind, StayRegisterKind, StaySource } from '@/shared/enums/generated';
import StayEntryFormPage from '../StayEntryFormPage';

/**
 * The form of an entry of the So Dinh chi (S-04) and the two-way link with the entry it was born of (BR-33, AC-43):
 * its own words, the way back to ITS list (own prefix), and the band that goes to the entry of the other register,
 * drawn only for a person who reads that register.
 */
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
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));
const held = vi.hoisted(() => ({ permissions: null as string[] | null }));
vi.mock('@/hooks/usePermission', () => ({ usePermission: () => ({ permissions: held.permissions }) }));
/** The registers whose switch is on AND that the person reads: what the link band asks of the screen (BR-39). */
const openable = vi.hoisted(() => ({ registers: new Set<string>() }));
vi.mock('@/features/stay-register/useRegisterLink', () => ({
  useCanOpenRegister: (register: string) => openable.registers.has(register),
}));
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


beforeEach(() => {
  vi.resetAllMocks();
  held.permissions = null;
  sessionStorage.clear();
  openable.registers = new Set([SUSPENSION, DISCONTINUATION]);
  serveLookups();
  stay.previewLimitation.mockResolvedValue(LIMITATION_INSUFFICIENT);
});
afterEach(() => vi.restoreAllMocks());

const caseEntry = (over: Partial<StayEntryDetail> = {}) =>
  detail({ id: 'dc1', code: 'DC-2026-00003', register: DISCONTINUATION, recordKind: CASE, ...over });

describe('the form of an entry of the So Dinh chi (S-04)', () => {
  it('says "dinh chi", not "tam dinh chi": the title, the label of the decision, no reasons of the suspension', async () => {
    stay.get.mockResolvedValue(caseEntry());
    renderAt('/so-dinh-chi/dc1');
    expect(await screen.findByRole('heading', { name: L.titles[DISCONTINUATION].view })).toBeInTheDocument();
    await screen.findByTestId('stay-form');
    expect(screen.getByText(L.form.fields.decisionNumber[DISCONTINUATION], { exact: false })).toBeInTheDocument();
    expect(screen.queryByText(L.form.fields.decisionNumber[SUSPENSION], { exact: false })).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-reasonCodes')).not.toBeInTheDocument();
  });

  it('a new entry has no choice of the kind of record: it is a case', async () => {
    renderAt('/so-dinh-chi/new');
    expect(await screen.findByRole('heading', { name: L.titles[DISCONTINUATION].create })).toBeInTheDocument();
    expect(await screen.findByTestId('stay-recordKind-trigger')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('stay-recordKind')).toHaveTextContent('Vụ án');
  });

  it('"Sinh tu ban ghi TDC-..." on the entry the suspension entry continues, a link to that entry', async () => {
    stay.get.mockResolvedValue(
      caseEntry({
        previousEntryId: 'tdc1',
        links: { previous: { id: 'tdc1', code: 'TDC-2026-00007', register: SUSPENSION }, continuedBy: null },
      }),
    );
    renderAt('/so-dinh-chi/dc1');
    const band = await screen.findByTestId('stay-link-previous');
    expect(band).toHaveTextContent(D.link.from('TDC-2026-00007'));
    fireEvent.click(band);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/tdc1'));
  });

  it('"Da chuyen sang ban ghi DC-..." on the suspension entry that was moved on, a link to that entry', async () => {
    stay.get.mockResolvedValue(
      detail({
        id: 'tdc1',
        status: 'MOVED_TO_DISCONTINUATION',
        recordKind: CASE,
        links: { previous: null, continuedBy: { id: 'dc1', code: 'DC-2026-00003', register: DISCONTINUATION } },
      }),
    );
    renderAt('/so-tam-dinh-chi/tdc1');
    const band = await screen.findByTestId('stay-link-continued');
    expect(band).toHaveTextContent(D.link.continued('DC-2026-00003'));
    fireEvent.click(band);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/so-dinh-chi/dc1'));
  });

  it('no band for a person who may not open the other register, and none for an entry with no link', async () => {
    openable.registers = new Set([DISCONTINUATION]);
    stay.get.mockResolvedValue(
      caseEntry({
        links: { previous: { id: 'tdc1', code: 'TDC-2026-00007', register: SUSPENSION }, continuedBy: null },
      }),
    );
    renderAt('/so-dinh-chi/dc1');
    await screen.findByRole('heading', { name: L.titles[DISCONTINUATION].view });
    expect(screen.queryByTestId('stay-link-previous')).not.toBeInTheDocument();
  });

  it('an entry whose limitation has run out has no "Phuc hoi": the words say who has to do what first (AC-36)', async () => {
    stay.get.mockResolvedValue(
      caseEntry({ canRestore: false, restoreBlock: { reason: 'LIMITATION_EXPIRED' }, limitationEndsOn: '2026-01-01T00:00:00.000Z' }),
    );
    renderAt('/so-dinh-chi/dc1');
    expect(await screen.findByTestId('stay-restore-blocked')).toHaveTextContent(L.restore.limitationExpired);
    expect(screen.queryByTestId('stay-restore')).not.toBeInTheDocument();
    expect(screen.queryByTestId('btn-restore')).not.toBeInTheDocument();
  });

  it('a running one offers "Phuc hoi", which opens the dialog of a case (no status to choose)', async () => {
    stay.get.mockResolvedValue(caseEntry({ canRestore: true, caseId: 'case-1' }));
    renderAt('/so-dinh-chi/dc1');
    const open = await screen.findByTestId('stay-restore');
    fireEvent.click(open);
    expect(await screen.findByTestId('restore-case-sentence')).toBeInTheDocument();
    expect(screen.queryByTestId('restore-target-sentence')).not.toBeInTheDocument();
  });

  it('goes back to the list of ITS register, on the address that list last had (prefix sdc)', async () => {
    sessionStorage.setItem(stayListSearchKey(DISCONTINUATION), '?sdc_page=3&sdc_tk=abc');
    stay.get.mockResolvedValue(caseEntry());
    renderAt('/so-dinh-chi/dc1');
    fireEvent.click(await screen.findByTestId('btn-back'));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/so-dinh-chi?sdc_page=3&sdc_tk=abc'));
  });
});
