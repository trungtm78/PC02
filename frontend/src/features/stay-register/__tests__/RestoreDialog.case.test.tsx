import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { stayDiscontinuation as D } from '@/locales/stayDiscontinuation.vi';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { RestoreDialog, type RestoreDialogProps } from '../components/RestoreDialog';

/**
 * S-06 from the So Dinh chi (Task 86, AC-36, AC-91): "Phuc hoi" of an entry linked to a CASE. A case under legal actions
 * is not restored here: the dialog drafts `RESTORE_DISCONTINUED` (its button is locked, with the reason, while the rule
 * version that names it is not published, Task 111); a case not under them goes back to investigation at once. Nothing is
 * asked about a status to go back to (a case has one), and no incident is read.
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
Element.prototype.scrollIntoView = vi.fn();

const ENTRY = {
  id: 'e-9',
  incidentId: null,
  caseId: 'case-1',
  recordKind: 'CASE' as const,
  register: 'DISCONTINUATION' as const,
  previousStatus: 'DANG_DIEU_TRA',
  decisionDate: '2026-03-03T00:00:00.000Z',
  updatedAt: '2026-12-10T01:00:00.000Z',
};
const RESTORED = {
  outcome: 'RESTORED',
  entry: { ...ENTRY, status: 'RESTORED' },
  action: null,
  case: { id: 'case-1' },
};
const DRAFTED = {
  outcome: 'ACTION_DRAFTED',
  entry: { ...ENTRY, status: 'ACTIVE' },
  action: { id: 'req-7', actionCode: 'RESTORE_DISCONTINUED' },
  case: { id: 'case-1' },
};

const refusal = (status: number, code: string) =>
  Object.assign(new Error(code), {
    isAxiosError: true,
    response: { status, data: { success: false, error: { code, message: code, details: [] } } },
  });

/** What `GET /cases/:id/actions/capabilities` answers: the readiness of the legal actions of the case. */
const readiness = (code: string, reasons: string[]) => ({
  data: { success: true, data: { actions: [{ code, allowed: true, ready: false, reasons, requiredFields: [], ruleVersionIds: [] }] } },
});

function serve(capabilities: unknown | Error) {
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/cases/case-1/actions/capabilities')
      return capabilities instanceof Error ? Promise.reject(capabilities) : Promise.resolve(capabilities as never);
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
}

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
}

function renderDialog(entry: Partial<RestoreDialogProps['entry']> = {}) {
  const props = { onClose: vi.fn(), onRestored: vi.fn(), onOutdated: vi.fn() };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/so-dinh-chi']}>
        <Routes>
          <Route path="/so-dinh-chi" element={<RestoreDialog entry={{ ...ENTRY, ...entry }} {...props} />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return props;
}

async function fillValid() {
  fireEvent.change(await screen.findByTestId('restore-decision-number'), { target: { value: ' 12/QD-PH ' } });
  fireEvent.change(screen.getByTestId('restore-decision-date'), { target: { value: '2026-12-10' } });
  fireEvent.change(screen.getByTestId('restore-basis'), { target: { value: ' da co can cu moi ' } });
}
const confirm = () =>
  act(async () => {
    fireEvent.click(screen.getByTestId('btn-restore-confirm'));
  });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T02:00:00.000Z'));
  serve(readiness('RESTORE_DISCONTINUED', []));
  vi.mocked(api.post).mockResolvedValue({ data: RESTORED });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('RestoreDialog for an entry linked to a case (S-06, AC-36)', () => {
  it('reads no incident and asks for no status: the case has one to go back to', async () => {
    renderDialog();
    await screen.findByTestId('restore-decision-number');
    expect(screen.queryByTestId('restore-target-sentence')).toBeNull();
    expect(screen.queryByTestId('restore-target-trigger')).toBeNull();
    expect(screen.getByTestId('restore-case-sentence')).toHaveTextContent(D.restoreCase.sentence);
    expect(vi.mocked(api.get).mock.calls.map(([url]) => url)).not.toContainEqual(expect.stringContaining('/incidents/'));
    // The result is the catalogue of cases.
    expect(screen.getByTestId('restore-result')).toBeInTheDocument();
  });

  it('checks the three cells before sending, as for an incident', async () => {
    renderDialog();
    await screen.findByTestId('restore-decision-number');
    await confirm();
    expect(vi.mocked(api.post)).not.toHaveBeenCalled();
    expect(screen.getAllByText(L.restore.required)).toHaveLength(3);
  });

  it('a case not under legal actions is restored at once: says so and links to the case', async () => {
    const props = renderDialog();
    await fillValid();
    await confirm();
    expect(vi.mocked(api.post)).toHaveBeenCalledWith(
      '/stay-register/entries/e-9/restore',
      expect.objectContaining({
        expectedUpdatedAt: ENTRY.updatedAt,
        restoreDecisionNumber: '12/QD-PH',
        restoreDecisionDate: '2026-12-10',
        restoreBasis: 'da co can cu moi',
      }),
    );
    expect(await screen.findByTestId('restore-done-case')).toHaveTextContent(D.restoreCase.done);
    expect(props.onRestored).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('restore-record-link'));
    expect(screen.getByTestId('where')).toHaveTextContent('/cases/case-1');
  });

  it('a case under legal actions: the draft RESTORE_DISCONTINUED is made, the entry stays, and the link opens it', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: DRAFTED });
    const props = renderDialog();
    await fillValid();
    await confirm();
    expect(await screen.findByTestId('restore-done-case')).toHaveTextContent(D.restoreCase.drafted);
    // Nothing was restored yet: the screen behind is not told the entry ended.
    expect(props.onRestored).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('restore-record-link'));
    expect(screen.getByTestId('where')).toHaveTextContent('/cases/case-1/governance?tab=legal&action=req-7');
  });

  it('the rule version that names the action is not published: the button is locked and says why', async () => {
    serve(readiness('RESTORE_DISCONTINUED', ['ACTION_NOT_IN_PUBLISHED_RULE']));
    renderDialog();
    await fillValid();
    const notice = await screen.findByTestId('restore-unpublished');
    expect(notice).toHaveTextContent(L.legalActionErrors.ACTION_NOT_IN_PUBLISHED_RULE);
    expect(screen.getByTestId('btn-restore-confirm')).toBeDisabled();
    expect(vi.mocked(api.post)).not.toHaveBeenCalled();
  });

  it('the readiness of ANOTHER action does not lock this one, and a readiness that cannot be read does not either', async () => {
    serve(readiness('DISCONTINUE_SUSPENDED', ['ACTION_NOT_IN_PUBLISHED_RULE']));
    renderDialog();
    await fillValid();
    await waitFor(() => expect(vi.mocked(api.get)).toHaveBeenCalled());
    expect(screen.queryByTestId('restore-unpublished')).toBeNull();
    expect(screen.getByTestId('btn-restore-confirm')).not.toBeDisabled();
  });

  it('an unreadable readiness (an ungoverned case answers an error) leaves the button usable', async () => {
    serve(refusal(404, 'NOT_FOUND'));
    renderDialog();
    await fillValid();
    await waitFor(() => expect(vi.mocked(api.get)).toHaveBeenCalled());
    expect(screen.queryByTestId('restore-unpublished')).toBeNull();
    expect(screen.getByTestId('btn-restore-confirm')).not.toBeDisabled();
  });

  it('the server refuses what the screen could not know: the words of the refusal, next to the button', async () => {
    vi.mocked(api.post).mockRejectedValue(refusal(409, 'ACTION_NOT_IN_PUBLISHED_RULE'));
    renderDialog();
    await fillValid();
    await confirm();
    expect(await screen.findByTestId('restore-error')).toHaveTextContent(L.legalActionErrors.ACTION_NOT_IN_PUBLISHED_RULE);
  });

  it('an entry changed meanwhile: the reload reads the entry again, never an incident, and what was typed stays', async () => {
    vi.mocked(api.post).mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url === '/cases/case-1/actions/capabilities') return Promise.resolve(readiness('RESTORE_DISCONTINUED', []) as never);
      if (url === '/stay-register/entries/e-9')
        return Promise.resolve({ data: { ...ENTRY, status: 'ACTIVE', canRestore: true, updatedAt: '2026-12-10T05:00:00.000Z' } } as never);
      return Promise.reject(new Error(`unexpected GET ${url}`));
    });
    renderDialog();
    await fillValid();
    await confirm();
    fireEvent.click(await screen.findByTestId('btn-restore-reload'));
    await waitFor(() => expect(vi.mocked(api.get)).toHaveBeenCalledWith('/stay-register/entries/e-9'));
    expect(vi.mocked(api.get).mock.calls.map(([url]) => url)).not.toContainEqual(expect.stringContaining('/incidents/'));
    expect(screen.getByTestId('restore-decision-number')).toHaveValue(' 12/QD-PH ');
  });

  it('a suspension entry about a case asks the readiness of RESTORE_SUSPENDED, not of the new action', async () => {
    serve(readiness('RESTORE_SUSPENDED', ['ACTION_NOT_IN_PUBLISHED_RULE']));
    renderDialog({ register: 'SUSPENSION' });
    await fillValid();
    expect(await screen.findByTestId('restore-unpublished')).toBeInTheDocument();
  });
});
