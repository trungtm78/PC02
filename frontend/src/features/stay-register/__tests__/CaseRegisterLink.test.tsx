import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayEntryStatus, StayRegisterKind } from '@/shared/enums/generated';
import { api } from '@/lib/api';
import { stayRegisterApi } from '../api';
import { CaseRegisterLink } from '../components/CaseRegisterLink';
import { legalActionAddress } from '../components/legalActionAddress';
import { ExpiryConfirmedNotice, PendingActionNotice } from '../components/PendingActionNotice';

/**
 * The strip on a case that is in a register of stays (AC-35, AC-98, BR-39): drawn only for a reader of the register with
 * the switch on (nothing is even asked otherwise), a link to the entry in force, "Đang chờ duyệt: <action>" while a legal
 * action waits, and, right after an action ended the entry, the latest entry so that the link is still there.
 */
const allowed = vi.hoisted(() => ({ suspension: true, discontinuation: false }));
vi.mock('../useRegisterLink', () => ({
  useCanOpenRegister: (register: string) => (register === 'SUSPENSION' ? allowed.suspension : allowed.discontinuation),
}));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));
vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return { ...real, stayRegisterApi: { ...real.stayRegisterApi, list: vi.fn() } };
});

const entry = (over: Record<string, unknown> = {}) => ({
  id: 'e-1',
  code: 'TDC-2026-0001',
  register: StayRegisterKind.SUSPENSION,
  status: StayEntryStatus.ACTIVE,
  createdAt: '2026-12-01T00:00:00.000Z',
  pendingAction: null,
  ...over,
});
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 20 });

function renderLink(props: Partial<Parameters<typeof CaseRegisterLink>[0]> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CaseRegisterLink caseId="case-1" {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const listed = (bySuspension: unknown[], byDiscontinuation: unknown[] = []) =>
  vi.mocked(stayRegisterApi.list).mockImplementation(async (query) =>
    page(query.register === StayRegisterKind.SUSPENSION ? bySuspension : byDiscontinuation) as never,
  );

/** What the legal actions of the case answer: the requests of the case, newest first. */
const filed = (...requests: Record<string, unknown>[]) =>
  vi.mocked(api.get).mockResolvedValue({ data: { success: true, data: { requests, decisions: [] } } } as never);

describe('CaseRegisterLink', () => {
  beforeEach(() => {
    vi.mocked(stayRegisterApi.list).mockReset();
    vi.mocked(api.get).mockReset();
    filed();
    allowed.suspension = true;
    allowed.discontinuation = false;
  });

  it('draws nothing and asks nothing of a person who may open neither register', () => {
    allowed.suspension = false;
    renderLink();
    expect(screen.queryByTestId('case-register-link')).toBeNull();
    expect(stayRegisterApi.list).not.toHaveBeenCalled();
  });

  it('asks for the entries of this case only, in the register the person may read', async () => {
    listed([entry()]);
    renderLink();
    await screen.findByTestId('case-register-link');
    expect(stayRegisterApi.list).toHaveBeenCalledWith(
      expect.objectContaining({ register: StayRegisterKind.SUSPENSION, recordKind: 'CASE', caseId: 'case-1' }),
    );
    expect(stayRegisterApi.list).not.toHaveBeenCalledWith(
      expect.objectContaining({ register: StayRegisterKind.DISCONTINUATION }),
    );
  });

  it('links to the entry in force, in words that name its code', async () => {
    listed([entry()]);
    renderLink();
    const link = await screen.findByTestId('case-register-link-e-1');
    expect(link).toHaveTextContent(L.caseLink.suspended('TDC-2026-0001'));
    expect(link).toHaveAttribute('href', '/so-tam-dinh-chi/e-1');
  });

  it('says "Đang chờ duyệt: <action>" while a legal action waits, with the way to it', async () => {
    listed([entry({ pendingAction: { actionCode: 'RESTORE_SUSPENDED', status: 'SUBMITTED', requestId: 'req-9' } })]);
    renderLink();
    expect(await screen.findByTestId('pending-action')).toHaveTextContent(
      L.pending.label(L.pending.actionNames.RESTORE_SUSPENDED),
    );
    expect(screen.getByTestId('pending-action-open')).toHaveAttribute('href', legalActionAddress('case-1', 'req-9'));
  });

  it('shows no label when nothing waits (it went away with the rejection or the execution)', async () => {
    listed([entry()]);
    renderLink();
    await screen.findByTestId('case-register-link');
    expect(screen.queryByTestId('pending-action')).toBeNull();
  });

  it('draws nothing for a case that is in no register', async () => {
    listed([]);
    renderLink();
    await waitFor(() => expect(stayRegisterApi.list).toHaveBeenCalled());
    expect(screen.queryByTestId('case-register-link')).toBeNull();
  });

  it('after an action, links the latest entry although none is in force any more', async () => {
    listed([entry({ id: 'old', code: 'TDC-2026-0001', status: StayEntryStatus.RESTORED, createdAt: '2026-01-01T00:00:00.000Z' })]);
    renderLink({ includeEnded: true });
    expect(await screen.findByTestId('case-register-link-old')).toHaveTextContent(
      L.caseLink.latest('TDC-2026-0001', L.status.RESTORED),
    );
    expect(stayRegisterApi.list).toHaveBeenCalledWith(
      expect.objectContaining({ status: expect.arrayContaining([StayEntryStatus.RESTORED]) }),
    );
  });

  it('without the flag, an entry that is no longer in force is not shown', async () => {
    listed([entry({ status: StayEntryStatus.RESTORED })]);
    renderLink();
    await waitFor(() => expect(stayRegisterApi.list).toHaveBeenCalled());
    expect(screen.queryByTestId('case-register-link')).toBeNull();
  });

  it('says so when the register cannot be read, instead of nothing', async () => {
    vi.mocked(stayRegisterApi.list).mockRejectedValue(new Error('down'));
    renderLink();
    expect(await screen.findByTestId('case-register-link-failed')).toHaveTextContent(L.caseLink.loadFailed);
  });

  it('shows the entries of both registers when the person reads both', async () => {
    allowed.discontinuation = true;
    listed([entry()], [entry({ id: 'e-2', code: 'DC-2026-0002', register: StayRegisterKind.DISCONTINUATION })]);
    renderLink();
    expect(await screen.findByTestId('case-register-link-e-2')).toHaveTextContent(L.caseLink.discontinued('DC-2026-0002'));
    expect(screen.getByTestId('case-register-link-e-1')).toBeInTheDocument();
  });
});

/** An action that will open an entry has none to carry its label: the case itself says it waits (L2 step 7). */
describe('CaseRegisterLink: an action that waits and has no entry yet', () => {
  beforeEach(() => {
    vi.mocked(stayRegisterApi.list).mockReset();
    vi.mocked(api.get).mockReset();
    allowed.suspension = true;
    allowed.discontinuation = false;
    listed([]);
  });

  it.each(['SUBMITTED', 'APPROVED'])('says "Đang chờ duyệt: <action>" for a %s suspension, with the way to it', async (status) => {
    filed({ id: 'req-1', actionCode: 'SUSPEND_INITIAL', status });
    renderLink();
    expect(await screen.findByTestId('pending-action')).toHaveTextContent(
      L.pending.label(L.pending.actionNames.SUSPEND_INITIAL),
    );
    expect(L.pending.actionNames.SUSPEND_INITIAL).toBe('Tạm đình chỉ điều tra vụ án');
    expect(screen.getByTestId('pending-action-open')).toHaveAttribute('href', legalActionAddress('case-1', 'req-1'));
    expect(api.get).toHaveBeenCalledWith('/cases/case-1/actions');
  });

  it.each(['DRAFT', 'REJECTED', 'EXECUTED'])('says nothing for a %s request', async (status) => {
    filed({ id: 'req-1', actionCode: 'SUSPEND_INITIAL', status });
    renderLink();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByTestId('pending-action')).toBeNull();
  });

  it('leaves the actions that label an entry to their entry, and ignores actions that touch no register', async () => {
    filed(
      { id: 'req-1', actionCode: 'RESTORE_SUSPENDED', status: 'SUBMITTED' },
      { id: 'req-2', actionCode: 'CONCLUDE_INITIAL', status: 'SUBMITTED' },
    );
    renderLink();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByTestId('pending-action')).toBeNull();
  });

  it('says nothing of a register the person may not read', async () => {
    filed({ id: 'req-1', actionCode: 'DISCONTINUE_INITIAL', status: 'SUBMITTED' });
    renderLink();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByTestId('pending-action')).toBeNull();
  });

  it('takes the requests a page already holds, and asks for none', async () => {
    renderLink({ requests: [{ id: 'req-2', actionCode: 'SUSPEND_INITIAL', status: 'SUBMITTED' }] });
    expect(await screen.findByTestId('pending-action')).toHaveTextContent(L.pending.actionNames.SUSPEND_INITIAL);
    expect(api.get).not.toHaveBeenCalled();
  });

  it('asks nothing of a person who may open neither register', () => {
    allowed.suspension = false;
    renderLink();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('says so when the actions cannot be read, instead of nothing', async () => {
    vi.mocked(api.get).mockRejectedValue(new Error('down'));
    renderLink();
    expect(await screen.findByTestId('case-register-link-failed')).toHaveTextContent(L.caseLink.loadFailed);
  });
});

describe('PendingActionNotice', () => {
  it('names an action it has no name for by its code, and links only where the page can', () => {
    render(
      <MemoryRouter>
        <PendingActionNotice pending={{ actionCode: 'SOMETHING_NEW', status: 'APPROVED', requestId: 'r' }} caseId={null} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('pending-action')).toHaveTextContent(L.pending.label('SOMETHING_NEW'));
    expect(screen.queryByTestId('pending-action-open')).toBeNull();
  });
});

describe('ExpiryConfirmedNotice', () => {
  const base = { register: StayRegisterKind.SUSPENSION, status: StayEntryStatus.ACTIVE, caseId: 'case-1', expiryConfirmed: true };
  const draw = (over: Partial<typeof base>) =>
    render(
      <MemoryRouter>
        <ExpiryConfirmedNotice entry={{ ...base, ...over } as never} />
      </MemoryRouter>,
    );

  it('says the expiry is confirmed and what is next, for an entry in force of a case', () => {
    draw({});
    expect(screen.getByTestId('expiry-confirmed')).toHaveTextContent(L.pending.expiryConfirmed);
    expect(screen.getByTestId('expiry-confirmed-open')).toHaveAttribute('href', legalActionAddress('case-1'));
  });

  it.each([
    { expiryConfirmed: false },
    { caseId: null },
    { status: StayEntryStatus.RESTORED },
    { register: StayRegisterKind.DISCONTINUATION },
  ])('is not drawn for %j', (over) => {
    draw(over as never);
    expect(screen.queryByTestId('expiry-confirmed')).toBeNull();
  });
});
