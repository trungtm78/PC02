import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { AttachRecordDialog, type AttachRecordDialogProps } from '../components/AttachRecordDialog';
import type { StayAttachableRecord, StayMergeComparison } from '../types';

/**
 * S-09 (L8, AC-18, AC-67, AC-68): "Gắn hồ sơ gốc" and "Gộp". Type-to-search over the records the server lists; none valid
 * says the conditions; a record without an entry in force is attached to, one with an entry is compared cell by cell and
 * the merge confirmed; done shows the link; a changed entry offers to be read again, and nothing is reported as done.
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
// The strips of the register are screens of their own (tested apart): here they only say which record they were drawn for.
vi.mock('../components/RegisterLinkBanner', () => ({
  RegisterLinkBanner: ({ incidentId }: { incidentId: string }) => <div data-testid="banner-incident">{incidentId}</div>,
}));
vi.mock('../components/CaseRegisterLink', () => ({
  CaseRegisterLink: ({ caseId }: { caseId: string }) => <div data-testid="banner-case">{caseId}</div>,
}));

const ENTRY = {
  id: 'e-1',
  code: 'TDC-0007',
  updatedAt: '2026-12-10T01:00:00.000Z',
  recordKind: StayRecordKind.INCIDENT,
  register: StayRegisterKind.SUSPENSION,
};

const FREE: StayAttachableRecord = {
  kind: StayRecordKind.INCIDENT,
  id: 'inc-1',
  code: '2026-00042',
  name: 'Trộm cắp tài sản',
  status: 'TAM_DINH_CHI',
  activeEntry: null,
};
const TAKEN: StayAttachableRecord = {
  kind: StayRecordKind.INCIDENT,
  id: 'inc-2',
  code: '2026-00099',
  name: 'Lừa đảo',
  status: 'TAM_DINH_CHI',
  activeEntry: { id: 'e-9', code: 'TDC-0003' },
};

const COMPARISON: StayMergeComparison = {
  record: { kind: StayRecordKind.INCIDENT, id: 'inc-2', code: '2026-00099' },
  source: { id: 'e-1', code: 'TDC-0007', updatedAt: '2026-12-10T02:00:00.000Z' },
  target: { id: 'e-9', code: 'TDC-0003', updatedAt: '2026-12-09T03:00:00.000Z' },
  cells: [
    { field: 'decisionNumber', outcome: 'KEEP', source: '12/QĐ-TĐC', target: '07/QĐ-TĐC' },
    { field: 'content', outcome: 'FILL', source: 'Nội dung của dòng nhập', target: null },
    { field: 'receivedOn', outcome: 'SAME', source: '2026-03-03T00:00:00.000Z', target: '2026-03-03T00:00:00.000Z' },
    { field: 'note', outcome: 'HIDDEN', source: 'Ghi chú riêng', target: null },
    { field: 'crimeId', outcome: 'FILL', source: 'crime-uuid', target: null },
  ],
  accused: [
    { fullName: 'Nguyễn Văn An', birthYear: 1990, duplicate: false },
    { fullName: 'Trần Thị Bình', birthYear: null, duplicate: true },
  ],
};

const refusal = (status: number, code: string) =>
  Object.assign(new Error(code), {
    isAxiosError: true,
    response: { status, data: { success: false, error: { code, message: code, details: [] } } },
  });

function serve(items: StayAttachableRecord[], comparison: StayMergeComparison | Error = COMPARISON) {
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url.endsWith('/attachable-records')) return Promise.resolve({ data: { items } });
    if (url.endsWith('/merge-comparison'))
      return comparison instanceof Error ? Promise.reject(comparison) : Promise.resolve({ data: comparison });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
}

function renderDialog(entry: Partial<AttachRecordDialogProps['entry']> = {}) {
  const props = { onClose: vi.fn(), onDone: vi.fn(), onReload: vi.fn() };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AttachRecordDialog entry={{ ...ENTRY, ...entry }} {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return props;
}

beforeEach(() => {
  serve([FREE, TAKEN]);
});
afterEach(() => {
  vi.clearAllMocks();
});

describe('AttachRecordDialog: finding the record (AC-18)', () => {
  it('lists what the server lists, and asks again with what was typed', async () => {
    renderDialog();
    expect(await screen.findByTestId('attach-list')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/stay-register/entries/e-1/attachable-records', { params: {} });
    await userEvent.type(screen.getByTestId('attach-search'), 'trộm');
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/stay-register/entries/e-1/attachable-records', { params: { q: 'trộm' } }),
    );
    expect(screen.getByTestId('attach-pick-inc-1')).toHaveAccessibleName('Chọn hồ sơ 2026-00042');
    // A record that has an entry in force says it will be merged, before it is chosen.
    expect(within(screen.getByTestId('attach-list')).getByText(/TDC-0003/)).toBeInTheDocument();
  });

  it('says the conditions when nothing fits what was typed', async () => {
    serve([]);
    renderDialog();
    await screen.findByTestId('attach-empty');
    expect(screen.getByTestId('attach-empty')).toHaveTextContent(L.attachRecord.typeToSearch);
    await userEvent.type(screen.getByTestId('attach-search'), 'zzz');
    await waitFor(() =>
      expect(screen.getByTestId('attach-empty')).toHaveTextContent(
        L.attachRecord.empty('Vụ việc', 'Tạm đình chỉ'),
      ),
    );
    expect(screen.getByTestId('attach-empty').textContent).toMatch(/phạm vi bạn được sửa/);
  });

  it('names the case and the register of the entry in those conditions', async () => {
    serve([]);
    renderDialog({ recordKind: StayRecordKind.CASE, register: StayRegisterKind.DISCONTINUATION });
    await screen.findByTestId('attach-empty');
    await userEvent.type(screen.getByTestId('attach-search'), 'zzz');
    await waitFor(() =>
      expect(screen.getByTestId('attach-empty')).toHaveTextContent(L.attachRecord.empty('Vụ án', 'Đình chỉ')),
    );
  });

  it('says so, with a way to try again, when the search fails', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(refusal(500, 'X'));
    renderDialog();
    expect(await screen.findByTestId('attach-list-error')).toBeInTheDocument();
  });
});

describe('AttachRecordDialog: a record with no entry in force is attached to (AC-18, AC-67)', () => {
  it('sends the record and the stamp of the entry as the screen read it, then shows the link', async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: { entry: {}, record: { kind: StayRecordKind.INCIDENT, id: 'inc-1', code: '2026-00042' } },
    });
    const props = renderDialog();
    fireEvent.click(await screen.findByTestId('attach-pick-inc-1'));
    expect(screen.getByTestId('attach-sentence')).toHaveTextContent('Gắn bản ghi TDC-0007 vào hồ sơ 2026-00042');
    // Nothing is written by choosing.
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('attach-confirm'));
    await screen.findByTestId('attach-done');
    expect(api.post).toHaveBeenCalledWith('/stay-register/entries/e-1/attach', {
      recordId: 'inc-1',
      expectedUpdatedAt: ENTRY.updatedAt,
    });
    expect(screen.getByTestId('attach-done')).toHaveTextContent('Đã gắn bản ghi TDC-0007 vào hồ sơ 2026-00042.');
    expect(screen.getByTestId('banner-incident')).toHaveTextContent('inc-1');
    expect(props.onDone).toHaveBeenCalledWith({
      kind: 'ATTACHED',
      record: { kind: StayRecordKind.INCIDENT, id: 'inc-1', code: '2026-00042' },
    });
  });

  it('shows the strip of the register of a case when the record is a case', async () => {
    serve([{ ...FREE, kind: StayRecordKind.CASE, id: 'case-1', code: 'VA-1' }]);
    vi.mocked(api.post).mockResolvedValue({
      data: { entry: {}, record: { kind: StayRecordKind.CASE, id: 'case-1', code: 'VA-1' } },
    });
    renderDialog({ recordKind: StayRecordKind.CASE });
    fireEvent.click(await screen.findByTestId('attach-pick-case-1'));
    fireEvent.click(screen.getByTestId('attach-confirm'));
    await screen.findByTestId('attach-done');
    expect(screen.getByTestId('banner-case')).toHaveTextContent('case-1');
    expect(screen.queryByTestId('banner-incident')).toBeNull();
  });

  it('can go back and choose another record without anything written', async () => {
    renderDialog();
    fireEvent.click(await screen.findByTestId('attach-pick-inc-1'));
    fireEvent.click(screen.getByTestId('attach-back'));
    expect(await screen.findByTestId('attach-list')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('offers to read the entry again when it changed meanwhile, and does not say it is done', async () => {
    vi.mocked(api.post).mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
    const props = renderDialog();
    fireEvent.click(await screen.findByTestId('attach-pick-inc-1'));
    fireEvent.click(screen.getByTestId('attach-confirm'));
    expect(await screen.findByTestId('attach-error')).toHaveTextContent(L.errors.STAY_ENTRY_CHANGED);
    expect(screen.queryByTestId('attach-done')).toBeNull();
    expect(props.onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('attach-reload'));
    expect(props.onReload).toHaveBeenCalledTimes(1);
  });

  it('says in words a record that can no longer take the entry', async () => {
    vi.mocked(api.post).mockRejectedValue(refusal(409, 'STAY_LINK_RECORD_NOT_ATTACHABLE'));
    renderDialog();
    fireEvent.click(await screen.findByTestId('attach-pick-inc-1'));
    fireEvent.click(screen.getByTestId('attach-confirm'));
    expect(await screen.findByTestId('attach-error')).toHaveTextContent(L.errors.STAY_LINK_RECORD_NOT_ATTACHABLE);
    expect(screen.queryByTestId('attach-reload')).toBeNull();
  });

  it('sends only once for a confirmation clicked twice', async () => {
    let finish: (value: unknown) => void = () => undefined;
    vi.mocked(api.post).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderDialog();
    fireEvent.click(await screen.findByTestId('attach-pick-inc-1'));
    fireEvent.click(screen.getByTestId('attach-confirm'));
    fireEvent.click(screen.getByTestId('attach-confirm'));
    expect(api.post).toHaveBeenCalledTimes(1);
    finish({ data: { entry: {}, record: { kind: StayRecordKind.INCIDENT, id: 'inc-1', code: '2026-00042' } } });
    await screen.findByTestId('attach-done');
  });
});

describe('AttachRecordDialog: a record with an entry in force is merged into (AC-68)', () => {
  it('compares the two entries cell by cell before anything is written', async () => {
    renderDialog();
    fireEvent.click(await screen.findByTestId('attach-pick-inc-2'));
    expect(screen.getByTestId('attach-merge-note')).toHaveTextContent('TDC-0003');
    await screen.findByTestId('merge-compare');
    const row = (field: string) => screen.getByTestId(`merge-cell-${field}`);
    expect(row('decisionNumber')).toHaveAttribute('data-outcome', 'KEEP');
    expect(screen.getByTestId('merge-source-decisionNumber')).toHaveTextContent('12/QĐ-TĐC');
    expect(screen.getByTestId('merge-target-decisionNumber')).toHaveTextContent('07/QĐ-TĐC');
    expect(screen.getByTestId('merge-outcome-decisionNumber')).toHaveTextContent(L.attachRecord.compare.outcomes.KEEP);
    expect(screen.getByTestId('merge-target-content')).toHaveTextContent('—');
    expect(screen.getByTestId('merge-outcome-content')).toHaveTextContent(L.attachRecord.compare.outcomes.FILL);
    // A day is shown as a day, a name of a catalogue as "chosen" (the comparison carries ids, never names).
    expect(screen.getByTestId('merge-source-receivedOn')).toHaveTextContent('03/03/2026');
    expect(screen.getByTestId('merge-source-crimeId')).toHaveTextContent(L.attachRecord.compare.chosen);
    // A cell the person may not read is said, never shown empty.
    expect(screen.getByTestId('merge-target-note')).toHaveTextContent(L.attachRecord.compare.restricted);
    expect(screen.getByTestId('merge-outcome-note')).toHaveTextContent(L.attachRecord.compare.outcomes.HIDDEN);
    expect(screen.getByTestId('merge-accused-0')).toHaveTextContent('Nguyễn Văn An (1990) — sẽ được thêm');
    expect(screen.getByTestId('merge-accused-1')).toHaveTextContent('Trần Thị Bình — đã có, không thêm lại');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('sends the stamps of both entries as the comparison showed them, then links the entry merged into', async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: { merged: { id: 'e-1', code: 'TDC-0007' }, target: { id: 'e-9', code: 'TDC-0003' } },
    });
    const props = renderDialog();
    fireEvent.click(await screen.findByTestId('attach-pick-inc-2'));
    await screen.findByTestId('merge-compare');
    fireEvent.click(screen.getByTestId('attach-confirm-merge'));
    await screen.findByTestId('attach-done');
    expect(api.post).toHaveBeenCalledWith('/stay-register/entries/e-1/merge', {
      recordId: 'inc-2',
      expectedUpdatedAt: COMPARISON.source.updatedAt,
      targetExpectedUpdatedAt: COMPARISON.target.updatedAt,
    });
    expect(screen.getByTestId('attach-done')).toHaveTextContent('Đã gộp bản ghi TDC-0007 vào bản ghi TDC-0003.');
    expect(screen.getByTestId('attach-open-entry')).toHaveAttribute('href', '/so-tam-dinh-chi/e-9');
    expect(props.onDone).toHaveBeenCalledWith({ kind: 'MERGED', target: { id: 'e-9', code: 'TDC-0003' } });
  });

  it('cannot confirm before the comparison is read, and says so when it cannot be read', async () => {
    serve([TAKEN], refusal(500, 'X') as unknown as Error);
    renderDialog();
    fireEvent.click(await screen.findByTestId('attach-pick-inc-2'));
    expect(await screen.findByTestId('attach-compare-failed')).toBeInTheDocument();
    expect(screen.getByTestId('attach-confirm-merge')).toBeDisabled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('says an entry of the record that changed meanwhile, and offers to read again', async () => {
    vi.mocked(api.post).mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
    const props = renderDialog();
    fireEvent.click(await screen.findByTestId('attach-pick-inc-2'));
    await screen.findByTestId('merge-compare');
    fireEvent.click(screen.getByTestId('attach-confirm-merge'));
    expect(await screen.findByTestId('attach-error')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('attach-reload'));
    expect(props.onReload).toHaveBeenCalled();
    expect(props.onDone).not.toHaveBeenCalled();
  });
});
