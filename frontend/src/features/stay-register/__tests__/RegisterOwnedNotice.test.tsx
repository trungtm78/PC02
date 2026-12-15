import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { stayRegisterOwned as L } from '@/locales/stayRegisterOwned.vi';
import { StayEntryStatus, StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { authStore, type AuthUser } from '@/stores/auth.store';
import { stayRegisterApi } from '../api';
import { RegisterOwnedNotice } from '../components/RegisterOwnedNotice';

/**
 * The note over the cells the register writes (AC-R06, BR-39): always the sentence; a link to the entry of the record
 * only for a reader of the register with the switch on, and nothing asked of the server for anybody else or for a
 * record not saved yet.
 */
const allowed = vi.hoisted(() => ({ suspension: true, discontinuation: false }));
vi.mock('../useRegisterLink', () => ({
  useCanOpenRegister: (register: string) => (register === 'SUSPENSION' ? allowed.suspension : allowed.discontinuation),
}));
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
  ...over,
});
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 20 });
const listed = (bySuspension: unknown[], byDiscontinuation: unknown[] = []) =>
  vi.mocked(stayRegisterApi.list).mockImplementation(async (query) =>
    page(query.register === StayRegisterKind.SUSPENSION ? bySuspension : byDiscontinuation) as never,
  );

function renderNotice(kind: StayRecordKind, recordId?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RegisterOwnedNotice kind={kind} recordId={recordId} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('RegisterOwnedNotice', () => {
  beforeEach(() => {
    vi.mocked(stayRegisterApi.list).mockReset();
    allowed.suspension = true;
    allowed.discontinuation = false;
  });

  it('says the cells are the register\'s, and asks nothing for a record that is not saved yet', () => {
    renderNotice(StayRecordKind.CASE);
    expect(screen.getByTestId('register-owned-notice')).toHaveTextContent(L.notice.text);
    expect(stayRegisterApi.list).not.toHaveBeenCalled();
    expect(screen.queryByTestId('register-owned-link')).toBeNull();
  });

  it('draws no link and asks nothing of a person who may open neither register', () => {
    allowed.suspension = false;
    renderNotice(StayRecordKind.CASE, 'case-1');
    expect(screen.getByTestId('register-owned-notice')).toHaveTextContent(L.notice.text);
    expect(stayRegisterApi.list).not.toHaveBeenCalled();
    expect(screen.queryByTestId('register-owned-link')).toBeNull();
    expect(screen.queryByTestId('register-owned-no-entry')).toBeNull();
  });

  it('tells a person who may open no register what they can do, and not to open an entry they cannot reach', () => {
    allowed.suspension = false;
    authStore.setProfile({ id: 'u-1', username: 'cb1', permissions: ['read:Incident'] } as unknown as AuthUser);
    renderNotice(StayRecordKind.INCIDENT, 'inc-1');
    const notice = screen.getByTestId('register-owned-notice');
    expect(notice).toHaveTextContent(L.notice.noAccess[StayRecordKind.INCIDENT]);
    expect(notice).not.toHaveTextContent(L.notice.howToChange);
    authStore.clearTokens();
  });

  it('tells a reader of the register that the change is made on the entry', async () => {
    authStore.setProfile({ id: 'u-1', username: 'cb1', permissions: ['read:SuspensionEntry'] } as unknown as AuthUser);
    listed([entry()]);
    renderNotice(StayRecordKind.INCIDENT, 'inc-1');
    await screen.findByTestId('register-owned-link');
    const notice = screen.getByTestId('register-owned-notice');
    expect(notice).toHaveTextContent(L.notice.howToChange);
    expect(notice).not.toHaveTextContent(L.notice.noAccess[StayRecordKind.INCIDENT]);
    authStore.clearTokens();
  });

  it('links a case to the entry in force of the register the person may read', async () => {
    listed([entry()]);
    renderNotice(StayRecordKind.CASE, 'case-1');
    const link = await screen.findByTestId('register-owned-link');
    expect(link).toHaveTextContent(L.notice.openEntry('TDC-2026-0001'));
    expect(link).toHaveAttribute('href', '/so-tam-dinh-chi/e-1');
    expect(stayRegisterApi.list).toHaveBeenCalledWith(
      expect.objectContaining({ register: StayRegisterKind.SUSPENSION, recordKind: StayRecordKind.CASE, caseId: 'case-1' }),
    );
    expect(stayRegisterApi.list).not.toHaveBeenCalledWith(
      expect.objectContaining({ register: StayRegisterKind.DISCONTINUATION }),
    );
  });

  it('links a case that moved on to the discontinuance register to its entry there, the one in force first', async () => {
    allowed.discontinuation = true;
    listed(
      [entry({ id: 'e-old', status: StayEntryStatus.RESTORED, createdAt: '2026-01-01T00:00:00.000Z' })],
      [entry({ id: 'e-dc', code: 'DC-2026-0001', register: StayRegisterKind.DISCONTINUATION })],
    );
    renderNotice(StayRecordKind.CASE, 'case-1');
    const link = await screen.findByTestId('register-owned-link');
    expect(link).toHaveAttribute('href', '/so-dinh-chi/e-dc');
  });

  it('links to the newest entry when none is in force any more', async () => {
    listed([
      entry({ id: 'e-1', status: StayEntryStatus.RESTORED, createdAt: '2026-01-01T00:00:00.000Z' }),
      entry({ id: 'e-2', code: 'TDC-2026-0002', status: StayEntryStatus.RESTORED, createdAt: '2026-06-01T00:00:00.000Z' }),
    ]);
    renderNotice(StayRecordKind.CASE, 'case-1');
    expect(await screen.findByTestId('register-owned-link')).toHaveAttribute('href', '/so-tam-dinh-chi/e-2');
  });

  it('asks for the entries of an incident in the suspension register only', async () => {
    allowed.discontinuation = true;
    listed([entry()]);
    renderNotice(StayRecordKind.INCIDENT, 'inc-1');
    await screen.findByTestId('register-owned-link');
    expect(stayRegisterApi.list).toHaveBeenCalledTimes(1);
    expect(stayRegisterApi.list).toHaveBeenCalledWith(
      expect.objectContaining({ register: StayRegisterKind.SUSPENSION, recordKind: StayRecordKind.INCIDENT, incidentId: 'inc-1' }),
    );
  });

  it('says the record has no entry when the register answers with none', async () => {
    listed([]);
    renderNotice(StayRecordKind.INCIDENT, 'inc-1');
    expect(await screen.findByTestId('register-owned-no-entry')).toHaveTextContent(L.notice.noEntry);
  });

  it('says the entries could not be read, rather than that there are none', async () => {
    vi.mocked(stayRegisterApi.list).mockRejectedValue(new Error('down'));
    renderNotice(StayRecordKind.INCIDENT, 'inc-1');
    expect(await screen.findByTestId('register-owned-failed')).toHaveTextContent(L.notice.loadFailed);
    expect(screen.queryByTestId('register-owned-no-entry')).toBeNull();
  });
});
