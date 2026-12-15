import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { RestoreDialog, type RestoreDialogProps } from '../components/RestoreDialog';
import { restoreTargetOf } from '../restoreTarget';
import { legalActionAddress } from '../components/legalActionAddress';

/**
 * S-06 (L5): "Phục hồi" of an entry linked to an incident. AC-37: the sentence "Hồ sơ … sẽ trở về trạng thái …" before
 * anything is confirmed; the number, day and basis required next to their cells; a day before the suspension or after
 * today refused next to the day; two people restoring: the second is told the entry changed and offered to reload.
 * AC-32/AC-33: where the incident goes back to. AC-38: an unknown status before is chosen. S-06: "Đã phục hồi, hồ sơ …
 * trở về trạng thái …" with a link to the incident.
 */
vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
}));

// The type-to-search boxes scroll their highlighted row into view; jsdom has no such method.
Element.prototype.scrollIntoView = vi.fn();

const INCIDENT = {
  id: 'inc-1',
  code: '2026-00042',
  status: 'TAM_DINH_CHI',
  investigatorId: 'u-cb1',
};
const ENTRY = {
  id: 'e-1',
  incidentId: 'inc-1',
  previousStatus: 'DANG_XAC_MINH',
  decisionDate: '2026-03-03T00:00:00.000Z',
  updatedAt: '2026-12-10T01:00:00.000Z',
};
const RESTORED = {
  entry: { ...ENTRY, status: 'RESTORED' },
  status: 'DANG_XAC_MINH',
  applied: true,
  incident: { id: 'inc-1', code: '2026-00042' },
};

const refusal = (status: number, code: string, details: Record<string, unknown>[] = []) =>
  Object.assign(new Error(code), {
    isAxiosError: true,
    response: {
      status,
      data: { success: false, error: { code, message: code, details } },
    },
  });

function serveIncident(incident: Record<string, unknown> | Error = INCIDENT) {
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url !== '/incidents/inc-1') return Promise.reject(new Error(`unexpected GET ${url}`));
    return incident instanceof Error
      ? Promise.reject(incident)
      : Promise.resolve({ data: { success: true, data: incident } });
  });
}

function renderDialog(entry: Partial<RestoreDialogProps['entry']> = {}) {
  const props = { onClose: vi.fn(), onRestored: vi.fn(), onOutdated: vi.fn() };
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/so-tam-dinh-chi/e-1']}>
        <Routes>
          <Route path="/so-tam-dinh-chi/:id" element={<RestoreDialog entry={{ ...ENTRY, ...entry }} {...props} />} />
          <Route path="/vu-viec/:id" element={<div data-testid="incident-page" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return props;
}

const loaded = () => screen.findByTestId('restore-decision-number');

async function fillValid(date = '2026-12-10') {
  await loaded();
  fireEvent.change(screen.getByTestId('restore-decision-number'), {
    target: { value: ' 12/QĐ-PH ' },
  });
  fireEvent.change(screen.getByTestId('restore-decision-date'), {
    target: { value: date },
  });
  fireEvent.change(screen.getByTestId('restore-basis'), {
    target: { value: ' đã bắt được đối tượng ' },
  });
}

const confirm = () =>
  act(async () => {
    fireEvent.click(screen.getByTestId('btn-restore-confirm'));
  });

beforeEach(() => {
  // "Today" in Việt Nam is 11/12/2026 (the clock of the locked scenarios).
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T02:00:00.000Z'));
  serveIncident();
  vi.mocked(api.post).mockResolvedValue({ data: RESTORED });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('restoreTargetOf: where the incident goes back to (BR-05)', () => {
  it.each([
    ['DANG_XAC_MINH', false, 'DANG_XAC_MINH'],
    ['DA_PHAN_CONG', true, 'DA_PHAN_CONG'],
    ['QUA_HAN', true, 'DA_PHAN_CONG'],
    ['QUA_HAN', false, 'DANG_XAC_MINH'],
    ['PHUC_HOI_NGUON_TIN', true, 'DA_PHAN_CONG'],
    ['PHUC_HOI_NGUON_TIN', false, 'DANG_XAC_MINH'],
    [null, true, null],
    ['DA_GIAI_QUYET', true, null],
  ])('before %s, investigator %s → %s', (before, hasInvestigator, target) => {
    expect(restoreTargetOf(before, hasInvestigator)).toBe(target);
  });
});

describe('RestoreDialog: before confirming (AC-37)', () => {
  it('says which incident goes back to which status, and marks the three cells required', async () => {
    renderDialog();
    await loaded();
    expect(screen.getByTestId('restore-target-sentence')).toHaveTextContent(
      'Hồ sơ 2026-00042 sẽ trở về trạng thái Đang xác minh.',
    );
    for (const testId of ['restore-decision-number', 'restore-decision-date', 'restore-basis'])
      expect(screen.getByTestId(testId)).toHaveAttribute('aria-required', 'true');
    expect(screen.queryByTestId('restore-target-trigger')).toBeNull();
    expect(screen.getByTestId('restore-dialog').querySelector('select, option, datalist')).toBeNull();
  });

  it('an incident suspended from Quá hạn goes back to Đã phân công when it has an investigator (AC-33)', async () => {
    renderDialog({ previousStatus: 'QUA_HAN' });
    await loaded();
    expect(screen.getByTestId('restore-target-sentence')).toHaveTextContent('sẽ trở về trạng thái Đã phân công');
  });

  it('an unknown status before is chosen, Đã phân công only with an investigator (AC-38)', async () => {
    serveIncident({ ...INCIDENT, investigatorId: null });
    renderDialog({ previousStatus: null });
    await fillValid();
    expect(screen.getByTestId('restore-target-sentence')).toHaveTextContent('Không rõ trạng thái của hồ sơ 2026-00042');
    await confirm();
    expect(screen.getByTestId('restore-target-field')).toHaveTextContent('Chọn trạng thái hồ sơ sẽ trở về.');
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('restore-target-trigger'));
    expect(screen.queryByTestId('restore-target-option-DA_PHAN_CONG')).toBeNull();
    fireEvent.click(await screen.findByTestId('restore-target-option-DANG_XAC_MINH'));
    expect(screen.getByTestId('restore-target-sentence')).toHaveTextContent('sẽ trở về trạng thái Đang xác minh');
    await confirm();
    expect(vi.mocked(api.post).mock.calls[0][1]).toMatchObject({
      chosenStatus: 'DANG_XAC_MINH',
    });
  });

  it('names every missing cell next to it and sends nothing', async () => {
    renderDialog();
    await loaded();
    fireEvent.change(screen.getByTestId('restore-basis'), {
      target: { value: 'kept' },
    });
    await confirm();
    expect(screen.getByTestId('restore-decision-number-error')).toHaveTextContent('Bắt buộc nhập ô này.');
    expect(screen.getByTestId('restore-decision-date-error')).toHaveTextContent('Bắt buộc nhập ô này.');
    expect(screen.queryByTestId('restore-basis-error')).toBeNull();
    expect((screen.getByTestId('restore-basis') as HTMLTextAreaElement).value).toBe('kept');
    expect(api.post).not.toHaveBeenCalled();
  });

  it.each([
    ['2026-03-02', 'không được trước ngày quyết định tạm đình chỉ 03/03/2026'],
    ['2026-12-12', 'không được sau hôm nay'],
  ])('refuses the day %s next to the day', async (date, message) => {
    renderDialog();
    await fillValid(date);
    await confirm();
    expect(screen.getByTestId('restore-decision-date-error')).toHaveTextContent(message);
    expect(api.post).not.toHaveBeenCalled();
  });

  // The day that bounds a restoration of a discontinuation entry is the discontinuation's: it may never have been
  // suspended.
  it('names the discontinuation decision when the entry is one of the discontinuation register', async () => {
    renderDialog({ register: 'DISCONTINUATION' });
    await fillValid('2026-03-02');
    await confirm();
    expect(screen.getByTestId('restore-decision-date-error')).toHaveTextContent(
      'Ngày quyết định phục hồi không được trước ngày quyết định đình chỉ 03/03/2026.',
    );
    expect(api.post).not.toHaveBeenCalled();
  });

  it('refuses a decision number longer than 50 characters', async () => {
    renderDialog();
    await fillValid();
    fireEvent.change(screen.getByTestId('restore-decision-number'), {
      target: { value: 'x'.repeat(51) },
    });
    await confirm();
    expect(screen.getByTestId('restore-decision-number-error')).toHaveTextContent('không được dài quá 50');
  });

  it('accepts the day of the suspension decision itself and today', async () => {
    renderDialog();
    await fillValid('2026-03-03');
    await confirm();
    expect(api.post).toHaveBeenCalledTimes(1);
  });
});

describe('RestoreDialog: confirming', () => {
  it('sends the decision with the stamp of the entry and one request key, then says where the incident went (S-06)', async () => {
    const { onRestored } = renderDialog();
    await fillValid();
    fireEvent.click(screen.getByTestId('restore-result-trigger'));
    fireEvent.click(await screen.findByTestId('restore-result-option-QUYET_DINH_KHOI_TO'));
    await confirm();
    expect(api.post).toHaveBeenCalledWith('/stay-register/entries/e-1/restore', {
      expectedUpdatedAt: ENTRY.updatedAt,
      requestKey: expect.any(String) as string,
      restoreDecisionNumber: '12/QĐ-PH',
      restoreDecisionDate: '2026-12-10',
      restoreBasis: 'đã bắt được đối tượng',
      restoreResult: 'QUYET_DINH_KHOI_TO',
    });
    expect(screen.getByTestId('restore-done')).toHaveTextContent(
      'Đã phục hồi, hồ sơ 2026-00042 trở về trạng thái Đang xác minh.',
    );
    expect(onRestored).toHaveBeenCalledWith(RESTORED);
    fireEvent.click(screen.getByTestId('restore-record-link'));
    expect(await screen.findByTestId('incident-page')).toBeInTheDocument();
  });

  it('sends the same request key again after a failure', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(refusal(500, 'INTERNAL'));
    renderDialog();
    await fillValid();
    await confirm();
    expect(screen.getByTestId('restore-error')).toBeInTheDocument();
    await confirm();
    const [first, second] = vi
      .mocked(api.post)
      .mock.calls.map((call) => (call[1] as { requestKey: string }).requestKey);
    expect(second).toBe(first);
  });

  it('a refusal about a cell is shown next to that cell', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(
      refusal(400, 'STAY_RESTORE_DATE_BEFORE_DECISION', [{ field: 'restoreDecisionDate' }]),
    );
    renderDialog();
    await fillValid();
    await confirm();
    expect(screen.getByTestId('restore-decision-date-error')).toHaveTextContent(
      L.errors.STAY_RESTORE_DATE_BEFORE_DECISION,
    );
    expect(screen.queryByTestId('restore-done')).toBeNull();
  });

  it('a decision number the server finds too long is shown next to the number', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(
      refusal(400, 'STAY_DECISION_NUMBER_TOO_LONG', [{ field: 'restoreDecisionNumber' }]),
    );
    renderDialog();
    await fillValid();
    await confirm();
    expect(screen.getByTestId('restore-decision-number-error')).toHaveTextContent('không được dài quá 50');
  });

  it('a refusal about the status to go back to is shown next to the choice', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(refusal(400, 'STAY_RESTORE_TARGET_NOT_ALLOWED'));
    renderDialog({ previousStatus: null });
    await fillValid();
    fireEvent.click(screen.getByTestId('restore-target-trigger'));
    fireEvent.click(await screen.findByTestId('restore-target-option-DA_PHAN_CONG'));
    await confirm();
    expect(screen.getByTestId('restore-target-field')).toHaveTextContent('không trở về được trạng thái đã chọn');
  });

  it('two people restoring: the second is told the entry changed and offered to reload (409, E-08)', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(refusal(409, 'STAY_ENTRY_CHANGED'));
    const { onOutdated } = renderDialog();
    await fillValid();
    await confirm();
    expect(screen.getByTestId('restore-error')).toHaveTextContent('Bản ghi đã thay đổi: có người khác vừa sửa');
    expect(screen.getByTestId('btn-restore-reload')).toBeInTheDocument();
    // The screen behind is out of date: it reads the entry again once the dialog is closed.
    expect(onOutdated).toHaveBeenCalled();
  });

  // BH-9, SPEC L5: a record that left Tạm đình chỉ by another door: its status now, and who can close the entry.
  it('a record no longer suspended: names its status now and asks for an administrator to close the entry', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(
      refusal(409, 'STAY_RECORD_STATUS_NOT_ALLOWED', [{ status: 'DA_GIAI_QUYET', target: 'DANG_XAC_MINH' }]),
    );
    renderDialog();
    await fillValid();
    await confirm();
    expect(screen.getByTestId('restore-error')).toHaveTextContent(
      'Hồ sơ gốc đang ở trạng thái Đã giải quyết, không còn Tạm đình chỉ nên không phục hồi được. Nhờ quản trị viên đóng bản ghi này bằng "Đóng do đối soát".',
    );
  });

  it('a status refusal that names no status keeps the general words', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(refusal(409, 'STAY_RECORD_STATUS_NOT_ALLOWED'));
    renderDialog();
    await fillValid();
    await confirm();
    expect(screen.getByTestId('restore-error')).toHaveTextContent(L.errors.STAY_RECORD_STATUS_NOT_ALLOWED);
  });

  it('an expired entry is refused in words, with no reload offered (AC-91)', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(refusal(409, 'STAY_RESTORE_LIMITATION_EXPIRED'));
    renderDialog();
    await fillValid();
    await confirm();
    expect(screen.getByTestId('restore-error')).toHaveTextContent('đã hết thời hiệu');
    expect(screen.queryByTestId('btn-restore-reload')).toBeNull();
  });
});

describe('RestoreDialog: around the form', () => {
  it('says the incident could not be read, and reads it again on Thử lại', async () => {
    serveIncident(new Error('down'));
    renderDialog();
    expect(await screen.findByTestId('restore-load-failed')).toBeInTheDocument();
    expect(screen.queryByTestId('btn-restore-confirm')).toBeNull();
    serveIncident();
    fireEvent.click(screen.getByTestId('btn-restore-retry'));
    expect(await screen.findByTestId('restore-decision-number')).toBeInTheDocument();
  });

  it('closes on Escape, on Huỷ and on the cross, and on Đóng once done', async () => {
    const { onClose } = renderDialog();
    await loaded();
    fireEvent.keyDown(screen.getByTestId('restore-dialog'), { key: 'Escape' });
    fireEvent.click(screen.getByTestId('btn-restore-cancel'));
    fireEvent.click(screen.getByTestId('btn-restore-x'));
    expect(onClose).toHaveBeenCalledTimes(3);
    await fillValid();
    await confirm();
    fireEvent.click(screen.getByTestId('btn-restore-close'));
    expect(onClose).toHaveBeenCalledTimes(4);
  });

  // BH-31: the three ways out ask before typed text is lost, as the suspension dialog does.
  it.each([
    ['Escape', () => fireEvent.keyDown(screen.getByTestId('restore-dialog'), { key: 'Escape' })],
    ['the cancel button', () => fireEvent.click(screen.getByTestId('btn-restore-cancel'))],
    ['the cross', () => fireEvent.click(screen.getByTestId('btn-restore-x'))],
  ])('asks before %s throws away what was typed', async (_name, leave) => {
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = renderDialog();
    await fillValid();
    leave();
    expect(asked).toHaveBeenCalledWith(L.suspendIncident.discardConfirm);
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByTestId('restore-basis') as HTMLTextAreaElement).value).toBe(' đã bắt được đối tượng ');
    asked.mockReturnValue(true);
    leave();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a choice alone counts as typed', async () => {
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = renderDialog();
    await loaded();
    fireEvent.click(screen.getByTestId('restore-result-trigger'));
    fireEvent.click(await screen.findByTestId('restore-result-option-QUYET_DINH_KHOI_TO'));
    fireEvent.click(screen.getByTestId('btn-restore-x'));
    expect(asked).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('asks nothing when nothing was typed, or once the entry is restored', async () => {
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = renderDialog();
    await loaded();
    fireEvent.keyDown(screen.getByTestId('restore-dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    await fillValid();
    await confirm();
    fireEvent.keyDown(screen.getByTestId('restore-dialog'), { key: 'Escape' });
    fireEvent.click(screen.getByTestId('btn-restore-x'));
    expect(onClose).toHaveBeenCalledTimes(3);
    expect(asked).not.toHaveBeenCalled();
  });

  it('keeps Tab inside the dialog', async () => {
    renderDialog();
    await loaded();
    const dialog = screen.getByTestId('restore-dialog');
    const confirmButton = screen.getByTestId('btn-restore-confirm');
    confirmButton.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByTestId('btn-restore-x'));
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(confirmButton);
    await waitFor(() => expect(dialog).toBeInTheDocument());
  });
});

describe('RestoreDialog: "Tải lại" after somebody else changed the entry', () => {
  const NEWER = { ...ENTRY, updatedAt: '2026-12-11T01:00:00.000Z', canRestore: true, restoreBlock: null };

  function serveReload(entry: Record<string, unknown> | Error) {
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url === '/incidents/inc-1') return Promise.resolve({ data: { success: true, data: INCIDENT } });
      if (url !== '/stay-register/entries/e-1') return Promise.reject(new Error(`unexpected GET ${url}`));
      return entry instanceof Error ? Promise.reject(entry) : Promise.resolve({ data: entry });
    });
  }

  async function reloadAfterConflict(newer: Record<string, unknown> | Error) {
    vi.mocked(api.post).mockRejectedValueOnce(refusal(409, 'STAY_ENTRY_CHANGED'));
    const props = renderDialog();
    await fillValid();
    await confirm();
    serveReload(newer);
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-restore-reload'));
    });
    return props;
  }

  const value = (testId: string) => (screen.getByTestId(testId) as HTMLInputElement).value;
  const expectTypedKept = () => {
    expect(value('restore-decision-number')).toBe(' 12/QĐ-PH ');
    expect(value('restore-decision-date')).toBe('2026-12-10');
    expect(value('restore-basis')).toBe(' đã bắt được đối tượng ');
  };

  it('keeps the dialog and what was typed, and sends the stamp of the newer reading', async () => {
    const asked = vi.spyOn(window, 'confirm');
    const { onClose } = await reloadAfterConflict(NEWER);
    await waitFor(() => expect(screen.queryByTestId('restore-error')).toBeNull());
    expectTypedKept();
    await confirm();
    const [first, second] = vi
      .mocked(api.post)
      .mock.calls.map((call) => call[1] as { requestKey: string; expectedUpdatedAt: string });
    expect(second.expectedUpdatedAt).toBe(NEWER.updatedAt);
    expect(second.requestKey).toBe(first.requestKey);
    expect(screen.getByTestId('restore-done')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(asked).not.toHaveBeenCalled();
  });

  // The reload itself asks nothing: the reason must be on screen before anybody is asked to give the text up.
  it('no longer restorable: says why and keeps the text, asks nothing and lets nothing be confirmed', async () => {
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = await reloadAfterConflict({
      ...NEWER,
      canRestore: false,
      restoreBlock: { reason: 'RECORD_NOT_SUSPENDED', recordStatus: 'DA_GIAI_QUYET' },
    });
    expect(asked).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expectTypedKept();
    expect(screen.getByTestId('restore-no-longer')).toHaveTextContent('Hồ sơ gốc đang ở trạng thái Đã giải quyết');
    expect(screen.queryByTestId('btn-restore-confirm')).toBeNull();
    expect(screen.queryByTestId('restore-target-sentence')).toBeNull();
  });

  it('no longer restorable: leaving afterwards still asks before the text goes', async () => {
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = await reloadAfterConflict({ ...NEWER, canRestore: false });
    fireEvent.click(screen.getByTestId('btn-restore-cancel'));
    expect(asked).toHaveBeenCalledWith(L.suspendIncident.discardConfirm);
    expect(onClose).not.toHaveBeenCalled();
    asked.mockReturnValue(true);
    fireEvent.click(screen.getByTestId('btn-restore-x'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('no longer restorable with no reason named says so in its own words', async () => {
    await reloadAfterConflict({ ...NEWER, canRestore: false });
    expect(screen.getByTestId('restore-no-longer')).toHaveTextContent(L.restore.noLongerRestorable);
  });

  it('a reload that fails says so and keeps the text and the way to try again', async () => {
    await reloadAfterConflict(new Error('down'));
    expect(screen.getByTestId('restore-error')).toHaveTextContent(L.restore.reloadFailed);
    expect(screen.getByTestId('btn-restore-reload')).toBeInTheDocument();
    expectTypedKept();
  });
});

describe('RestoreDialog: an entry that has no record (BR-17, AC-39, V-10)', () => {
  const NO_RECORD = { id: 'e-1', incidentId: null, previousStatus: null, decisionDate: ENTRY.decisionDate, updatedAt: ENTRY.updatedAt };
  const MADE = {
    outcome: 'RESTORED',
    entry: { ...NO_RECORD, status: 'RESTORED' },
    record: { kind: 'INCIDENT', id: 'inc-new', code: '2026-00100' },
    status: 'DANG_XAC_MINH',
    action: null,
  };

  function renderUnattached(
    over: {
      entry?: Partial<RestoreDialogProps['entry']>;
      canCreateRecord?: boolean;
      canAttach?: boolean;
    } = {},
  ) {
    const props = { onClose: vi.fn(), onRestored: vi.fn(), onRestoredNew: vi.fn(), onOutdated: vi.fn(), onAttach: vi.fn() };
    const { onAttach, ...dialogProps } = props;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/so-tam-dinh-chi/e-1']}>
          <Routes>
            <Route
              path="/so-tam-dinh-chi/:id"
              element={
                <RestoreDialog
                  entry={{ ...NO_RECORD, recordKind: 'INCIDENT', ...over.entry }}
                  unattached={{ canCreateRecord: over.canCreateRecord ?? true, canAttach: over.canAttach ?? true, onAttach }}
                  {...dialogProps}
                />
              }
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    return props;
  }

  async function fillAndConfirm() {
    fireEvent.click(await screen.findByTestId('restore-choice-new'));
    await loaded();
    fireEvent.change(screen.getByTestId('restore-decision-number'), { target: { value: '23/QĐ-PH' } });
    fireEvent.change(screen.getByTestId('restore-decision-date'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByTestId('restore-basis'), { target: { value: 'căn cứ' } });
    await confirm();
  }

  it('asks how the entry gets its record and chooses nothing for the person; the incident is never read', async () => {
    renderUnattached();
    expect(await screen.findByTestId('restore-choice')).toBeInTheDocument();
    expect(screen.getByTestId('restore-choice-new')).not.toBeChecked();
    expect(screen.getByTestId('restore-choice-attach')).not.toBeChecked();
    expect(screen.getByRole('radio', { name: /Tạo hồ sơ mới từ bản ghi này/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Gắn hồ sơ có sẵn/ })).toBeInTheDocument();
    // The decision cells wait for the choice; no incident exists to read.
    expect(screen.queryByTestId('restore-decision-number')).toBeNull();
    expect(screen.queryByTestId('restore-target-sentence')).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('refuses a confirmation with no choice, next to the choice, and sends nothing', async () => {
    renderUnattached();
    await screen.findByTestId('restore-choice');
    await confirm();
    expect(screen.getByTestId('restore-choice-error')).toHaveTextContent(L.restoreUnattached.requiredChoice);
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('restore-choice-new'));
    expect(screen.queryByTestId('restore-choice-error')).toBeNull();
  });

  it('hides "Tạo hồ sơ mới" from a person who may not create the record', async () => {
    renderUnattached({ canCreateRecord: false });
    await screen.findByTestId('restore-choice');
    expect(screen.queryByTestId('restore-choice-new')).toBeNull();
    expect(screen.getByTestId('restore-choice-attach')).toBeInTheDocument();
  });

  it('offers nothing to confirm to a person who may do neither, and says why', async () => {
    renderUnattached({ canCreateRecord: false, canAttach: false });
    expect(await screen.findByTestId('restore-no-choice')).toHaveTextContent(L.restoreUnattached.noChoice);
    expect(screen.queryByTestId('btn-restore-confirm')).toBeNull();
  });

  it('"Gắn hồ sơ có sẵn" hands over to the dialog of S-09 without sending anything', async () => {
    const props = renderUnattached();
    fireEvent.click(await screen.findByTestId('restore-choice-attach'));
    expect(screen.queryByTestId('restore-decision-number')).toBeNull();
    expect(screen.getByTestId('btn-restore-confirm')).toHaveTextContent(L.restoreUnattached.confirmAttach);
    await confirm();
    expect(props.onAttach).toHaveBeenCalledTimes(1);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('"Tạo hồ sơ mới" needs the same three cells as any restoration, next to their cells', async () => {
    renderUnattached();
    fireEvent.click(await screen.findByTestId('restore-choice-new'));
    await loaded();
    await confirm();
    for (const testId of ['restore-decision-number', 'restore-decision-date', 'restore-basis'])
      expect(screen.getByTestId(`${testId}-error`)).toHaveTextContent(L.restore.required);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('creates the record and restores in one request, with no status to choose, then links the new incident', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: MADE });
    const props = renderUnattached();
    await fillAndConfirm();
    expect(api.post).toHaveBeenCalledTimes(1);
    const [url, body] = vi.mocked(api.post).mock.calls[0] as [string, Record<string, unknown>];
    expect(url).toBe('/stay-register/entries/e-1/restore-new-record');
    expect(body).toMatchObject({
      expectedUpdatedAt: ENTRY.updatedAt,
      restoreDecisionNumber: '23/QĐ-PH',
      restoreDecisionDate: '2026-12-10',
      restoreBasis: 'căn cứ',
    });
    expect(body).not.toHaveProperty('chosenStatus');
    expect(screen.getByTestId('restore-done-new')).toHaveTextContent(
      'Đã tạo hồ sơ 2026-00100 và phục hồi, hồ sơ trở về trạng thái Đang xác minh.',
    );
    expect(screen.getByTestId('restore-record-link')).toHaveAttribute('href', '/vu-viec/inc-new');
    expect(props.onRestoredNew).toHaveBeenCalledTimes(1);
    expect(props.onRestored).not.toHaveBeenCalled();
  });

  it('says a case was created and restored, with the link to the case', async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: { ...MADE, record: { kind: 'CASE', id: 'case-new', code: 'VA-77' }, status: null },
    });
    renderUnattached({ entry: { recordKind: 'CASE' } });
    await fillAndConfirm();
    expect(screen.getByTestId('restore-done-new')).toHaveTextContent('Đã tạo Vụ án VA-77 và phục hồi điều tra.');
    expect(screen.getByTestId('restore-record-link')).toHaveAttribute('href', '/cases/case-new');
  });

  it('says when the restoration of the new case waits for a legal action', async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: { ...MADE, outcome: 'ACTION_DRAFTED', record: { kind: 'CASE', id: 'case-new', code: 'VA-77' }, status: null },
    });
    renderUnattached({ entry: { recordKind: 'CASE' } });
    await fillAndConfirm();
    expect(screen.getByTestId('restore-done-new')).toHaveTextContent(L.restoreUnattached.doneNewDrafted('VA-77'));
  });

  it('links the drafted action of the new case, not only its page, when the restoration waits for it', async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: {
        ...MADE,
        outcome: 'ACTION_DRAFTED',
        record: { kind: 'CASE', id: 'case-new', code: 'VA-77' },
        status: null,
        action: { id: 'req-9' },
      },
    });
    renderUnattached({ entry: { recordKind: 'CASE' } });
    await fillAndConfirm();
    expect(screen.getByTestId('restore-record-link')).toHaveAttribute('href', legalActionAddress('case-new', 'req-9'));
  });

  it('a refusal of a cell is shown next to it and nothing is reported as made', async () => {
    vi.mocked(api.post).mockRejectedValue(
      refusal(400, 'STAY_RESTORE_DATE_BEFORE_DECISION', [{ field: 'restoreDecisionDate' }]),
    );
    renderUnattached();
    await fillAndConfirm();
    expect(screen.queryByTestId('restore-done-new')).toBeNull();
    expect(screen.getByTestId('restore-decision-date-error')).toBeInTheDocument();
  });

  it('a stale entry offers to read it again, without reading any incident', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(refusal(409, 'STAY_ENTRY_CHANGED'));
    const props = renderUnattached();
    await fillAndConfirm();
    expect(props.onOutdated).toHaveBeenCalled();
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/stay-register/entries/e-1'
        ? Promise.resolve({
            data: { ...NO_RECORD, updatedAt: '2026-12-11T01:00:00.000Z', canRestoreUnattached: false, restoreBlock: null },
          })
        : Promise.reject(new Error(`unexpected GET ${url}`)),
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-restore-reload'));
    });
    // The entry was given a record meanwhile: the box no longer offers to restore it this way.
    expect(await screen.findByTestId('restore-no-longer')).toBeInTheDocument();
    expect(screen.queryByTestId('btn-restore-confirm')).toBeNull();
  });
});

describe('RestoreDialog: an incident entry whose status before is unknown (AC-38)', () => {
  it('forces the choice of the status to return to, and sends it', async () => {
    renderDialog({ previousStatus: null });
    await loaded();
    expect(screen.getByTestId('restore-target-sentence')).toHaveTextContent(L.restore.unknownBefore('2026-00042'));
    expect(screen.getByTestId('restore-target-field')).toBeInTheDocument();
    await fillValid();
    await confirm();
    expect(screen.getByTestId('restore-target-field')).toHaveTextContent(L.restore.requiredTarget);
    expect(api.post).not.toHaveBeenCalled();
  });
});
