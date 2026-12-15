import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { AddFromRecordDialog } from '../components/AddFromRecordDialog';

/**
 * "Thêm từ hồ sơ" (AC-29): type-to-search over the records the register may take now (the server decides which); choosing
 * one opens the screen that does the work: the suspension dialog of an incident (S-10), the dialog of a case not under
 * legal actions, or the legal action form of a case that is (its action chosen for it).
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));

// The destinations are screens of their own (tested apart): here they only say what they were opened with.
vi.mock('../components/SuspendIncidentDialog', () => ({
  SuspendIncidentDialog: (props: { incidentId: string; expectedUpdatedAt?: string | null; onCancel?: () => void }) => (
    <div data-testid="dest-incident" data-id={props.incidentId} data-stamp={props.expectedUpdatedAt ?? ''}>
      <button type="button" data-testid="dest-incident-cancel" onClick={props.onCancel}>
        back
      </button>
    </div>
  ),
}));
vi.mock('../components/StayCaseDialog', () => ({
  StayCaseDialog: (props: { caseId: string; targetStatus: string; expectedUpdatedAt?: string | null }) => (
    <div data-testid="dest-case" data-id={props.caseId} data-status={props.targetStatus} data-stamp={props.expectedUpdatedAt ?? ''} />
  ),
}));

const INCIDENT = {
  kind: 'INCIDENT',
  id: 'inc-1',
  code: '2026-00042',
  name: 'Trộm cắp tài sản',
  status: 'DANG_XAC_MINH',
  governed: false,
  actionCode: null,
  updatedAt: '2026-12-10T01:00:00.000Z',
};
const CASE = {
  kind: 'CASE',
  id: 'case-1',
  code: 'VA-2026-0007',
  name: 'Vụ án lừa đảo',
  status: 'DANG_DIEU_TRA',
  governed: false,
  actionCode: null,
  updatedAt: '2026-12-11T01:00:00.000Z',
};
const GOVERNED = { ...CASE, id: 'case-2', code: 'VA-2026-0008', governed: true, actionCode: 'SUSPEND_INITIAL' };

function Where() {
  const location = useLocation();
  return <div data-testid="where">{`${location.pathname}${location.search}`}</div>;
}

function open(recordKind: 'INCIDENT' | 'CASE', items: unknown[] | Error) {
  vi.mocked(api.get).mockImplementation(() =>
    items instanceof Error ? Promise.reject(items) : Promise.resolve({ data: { items } }),
  );
  const props = { onClose: vi.fn(), onChanged: vi.fn() };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/so-tam-dinh-chi']}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <AddFromRecordDialog register="SUSPENSION" recordKind={recordKind} {...props} />
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return props;
}

describe('AddFromRecordDialog', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
  });

  it('asks the server for the kind of record of the tab, and again with what was typed', async () => {
    open('INCIDENT', [INCIDENT]);
    expect(await screen.findByTestId('add-from-record-list')).toHaveTextContent('2026-00042');
    expect(api.get).toHaveBeenCalledWith('/stay-register/eligible-records', {
      params: { register: 'SUSPENSION', recordKind: 'INCIDENT', q: '' },
    });
    await userEvent.type(screen.getByTestId('add-from-record-search'), 'trộm');
    await waitFor(() =>
      expect(api.get).toHaveBeenLastCalledWith('/stay-register/eligible-records', {
        params: { register: 'SUSPENSION', recordKind: 'INCIDENT', q: 'trộm' },
      }),
    );
  });

  it('says there is nothing to take when nothing matches what was typed', async () => {
    open('CASE', []);
    expect(await screen.findByTestId('add-from-record-empty')).toHaveTextContent(L.addFromRecord.typeToSearch);
    await userEvent.type(screen.getByTestId('add-from-record-search'), 'zzz');
    await waitFor(() => expect(screen.getByTestId('add-from-record-empty')).toHaveTextContent(L.addFromRecord.empty));
  });

  it('says a failed search in words and offers to try again', async () => {
    open('INCIDENT', new Error('network'));
    expect(await screen.findByTestId('add-from-record-error')).toBeInTheDocument();
    vi.mocked(api.get).mockResolvedValue({ data: { items: [INCIDENT] } });
    await userEvent.click(screen.getByText(L.addFromRecord.retry));
    expect(await screen.findByTestId('add-from-record-list')).toBeInTheDocument();
  });

  it('opens the suspension dialog of an incident with the stamp read, and comes back to the search on Huỷ', async () => {
    open('INCIDENT', [INCIDENT]);
    await userEvent.click(await screen.findByTestId('add-from-record-pick-inc-1'));
    const destination = screen.getByTestId('dest-incident');
    expect(destination).toHaveAttribute('data-id', 'inc-1');
    expect(destination).toHaveAttribute('data-stamp', INCIDENT.updatedAt);
    await userEvent.click(screen.getByTestId('dest-incident-cancel'));
    expect(await screen.findByTestId('add-from-record-list')).toBeInTheDocument();
  });

  it('opens the dialog of a case not under legal actions for the status of the register', async () => {
    open('CASE', [CASE]);
    await userEvent.click(await screen.findByTestId('add-from-record-pick-case-1'));
    const destination = screen.getByTestId('dest-case');
    expect(destination).toHaveAttribute('data-id', 'case-1');
    expect(destination).toHaveAttribute('data-status', 'TAM_DINH_CHI');
    expect(destination).toHaveAttribute('data-stamp', CASE.updatedAt);
  });

  it('opens the legal action form of a case under legal actions, with its action chosen, and closes itself', async () => {
    const props = open('CASE', [GOVERNED]);
    expect(await screen.findByTestId('add-from-record-list')).toHaveTextContent(L.addFromRecord.governed);
    await userEvent.click(screen.getByTestId('add-from-record-pick-case-2'));
    expect(screen.getByTestId('where')).toHaveTextContent('/cases/case-2/governance?tab=legal&newAction=SUSPEND_INITIAL');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('names a case whose code the person may not read by the restricted word, never by an empty cell', async () => {
    open('CASE', [{ ...CASE, code: null, name: null }]);
    expect(await screen.findByTestId('add-from-record-list')).toHaveTextContent(L.addFromRecord.restricted);
  });
});
