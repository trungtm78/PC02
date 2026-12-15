import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { api } from '@/lib/api';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { stayRegisterApi } from '../api';
import { stayImportApi } from '../import.api';
import { stayLifecycleApi } from '../lifecycle.api';
import { AttachRecordDialog } from '../components/AttachRecordDialog';
import { BulkArchiveButton } from '../components/BulkArchiveButton';
import { DeleteEntryDialog } from '../components/DeleteEntryDialog';
import { ImportDialog } from '../components/ImportDialog';
import { LimitationAdjustDialog } from '../components/LimitationAdjustDialog';
import { PurgeDialog } from '../components/PurgeDialog';
import { ReasonDialog } from '../components/ReasonDialog';
import { RecogniseExpiryDialog } from '../components/RecogniseExpiryDialog';
import { RestoreDialog } from '../components/RestoreDialog';
import { ReviewDialog } from '../components/ReviewDialog';
import { StayCaseDialog } from '../components/StayCaseDialog';
import { SuspendIncidentDialog } from '../components/SuspendIncidentDialog';

/**
 * The dialogs of the registers, two things each of them owes the person:
 * - a refusal is seen where the button was pressed: the sentence stays outside the part that scrolls, and a refused
 *   cell is brought into view and given the focus (QR-05, QR-18);
 * - what was typed is not lost unasked by "back" or a reload, and a dialog never floats over another page (QR-15).
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn() } }));
Element.prototype.scrollIntoView = vi.fn();

const stale = (details: Record<string, unknown>[] = [], code = 'STAY_ENTRY_CHANGED') =>
  Object.assign(new Error(code), {
    isAxiosError: true,
    response: { status: 409, data: { success: false, error: { code, message: code, details } } },
  });

const STAMP = '2026-12-10T01:00:00.000Z';
const INCIDENT = { id: 'inc-1', code: '2026-00042', status: 'DANG_XAC_MINH', updatedAt: STAMP };
const CASE = { id: 'case-1', caseCode: 'VA-1', status: 'DANG_DIEU_TRA', updatedAt: STAMP };
const ENTRY = {
  id: 'e-1',
  code: 'TDC-2026-00001',
  recordKind: StayRecordKind.CASE,
  register: StayRegisterKind.SUSPENSION,
  incidentId: null,
  caseId: 'case-1',
  previousStatus: 'DANG_DIEU_TRA',
  decisionDate: '2026-03-03T00:00:00.000Z',
  updatedAt: STAMP,
} as const;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T02:00:00.000Z'));
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/incidents/inc-1') return Promise.resolve({ data: { data: INCIDENT } });
    if (url === '/incidents/inc-1/suspension-choices') return Promise.resolve({ data: { units: [], officers: [] } });
    if (url === '/cases/case-1') return Promise.resolve({ data: { data: CASE } });
    if (url === '/directories') return Promise.resolve({ data: { data: [{ id: 'dir-1', name: 'Mục 1' }] } });
    return Promise.resolve({ data: { data: [] } });
  });
  for (const write of [api.post, api.patch, api.put]) vi.mocked(write).mockRejectedValue(stale());
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function show(dialog: ReactElement) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/so']}>{dialog}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const noop = () => undefined;
const suspendDialog = (onClose = noop) => <SuspendIncidentDialog incidentId="inc-1" onClose={onClose} />;
const caseDialog = () => <StayCaseDialog caseId="case-1" targetStatus="DINH_CHI" onClose={noop} />;
const restoreDialog = () => <RestoreDialog entry={ENTRY} onClose={noop} onRestored={noop} onOutdated={noop} />;
const expiryDialog = () => (
  <RecogniseExpiryDialog entry={ENTRY} needsReason={false} onClose={noop} onReload={noop} onDone={noop} />
);
const reviewDialog = () => (
  <ReviewDialog target={{ kind: 'one', entry: ENTRY }} onClose={() => noop()} onReload={noop} onDone={() => noop()} />
);
const reasonDialog = () => (
  <ReasonDialog action="undoRestore" entry={ENTRY} onClose={noop} onDone={noop} onReload={noop} />
);
const adjustDialog = () => (
  <LimitationAdjustDialog command="MANUAL" entry={ENTRY as never} onClose={noop} onReload={noop} onDone={noop} />
);

const type = async (testId: string, value: string) =>
  fireEvent.change(await screen.findByTestId(testId), { target: { value } });
const press = (testId: string) =>
  act(async () => {
    fireEvent.click(screen.getByTestId(testId));
  });
const pick = async (testId: string, value: string) => {
  fireEvent.click(await screen.findByTestId(`${testId}-trigger`));
  fireEvent.click(await screen.findByTestId(`${testId}-option-${value}`));
};
/** The frame a modal takes to give its first cell the focus. */
const nextFrame = () => act(() => new Promise((done) => requestAnimationFrame(() => done(undefined))));

/** Seen where the button was pressed: in the dialog, and not in a part of it that scrolls. */
const expectInView = (refusal: HTMLElement) => {
  expect(refusal.closest('[role="dialog"]')).not.toBeNull();
  expect(refusal.closest('.overflow-y-auto, .overflow-auto')).toBeNull();
};

describe('a refusal is said outside the part of the dialog that scrolls', () => {
  it('suspending an incident another person changed', async () => {
    show(suspendDialog());
    await type('suspend-decision-number', '1/QĐ');
    await type('suspend-decision-date', '2026-12-10');
    await pick('suspend-reasons', 'CHUA_CO_KET_QUA_GIAM_DINH');
    await type('suspend-basis-clause', 'Điều 148');
    await press('btn-suspend-save');
    expectInView(await screen.findByTestId('suspend-error'));
    expectInView(screen.getByTestId('btn-suspend-reload'));
  });

  it('discontinuing a case', async () => {
    show(caseDialog());
    await type('stay-case-decision-number', '1/QĐ');
    await type('stay-case-decision-date', '2026-12-10');
    await type('stay-case-basis', 'Điều 230');
    await press('btn-stay-case-save');
    expectInView(await screen.findByTestId('stay-case-error'));
  });

  it('restoring', async () => {
    show(restoreDialog());
    await type('restore-decision-number', '1/QĐ');
    await type('restore-decision-date', '2026-12-10');
    await type('restore-basis', 'căn cứ');
    await press('btn-restore-confirm');
    expectInView(await screen.findByTestId('restore-error'));
  });

  it('recording an expiry', async () => {
    show(expiryDialog());
    await type('expiry-decision-number', '1/QĐ');
    await type('expiry-decision-date', '2026-12-10');
    await press('expiry-confirm');
    expectInView(await screen.findByTestId('expiry-error'));
  });

  it('recording a review', async () => {
    show(reviewDialog());
    await pick('review-conclusion', 'dir-1');
    await press('review-dialog-confirm');
    expectInView(await screen.findByTestId('review-dialog-error'));
  });

  it('a lifecycle operation that asks a reason', async () => {
    show(reasonDialog());
    await type('stay-lifecycle-reason', 'nhầm');
    await press('stay-lifecycle-confirm');
    expectInView(await screen.findByRole('alert'));
  });

  it('changing a limitation by hand', async () => {
    show(adjustDialog());
    await type('limitation-adjust-ends-on', '2030-01-01');
    await type('limitation-adjust-reason', 'lý do');
    await press('limitation-adjust-confirm');
    expectInView(await screen.findByTestId('limitation-adjust-error'));
  });

  it('deleting an entry', async () => {
    vi.spyOn(stayRegisterApi, 'deletionImpact').mockResolvedValue({
      id: 'e-1',
      code: ENTRY.code,
      updatedAt: STAMP,
      accusedCount: 0,
      reviewCount: 0,
    } as never);
    vi.spyOn(stayRegisterApi, 'remove').mockRejectedValue(stale());
    show(<DeleteEntryDialog id="e-1" onClose={noop} onDone={noop} onReload={noop} />);
    await screen.findByText(L.form.remove.message(ENTRY.code, 0, 0));
    await press('stay-delete-confirm');
    expectInView(await screen.findByRole('alert'));
  });

  it('deleting an entry with its data', async () => {
    vi.spyOn(stayLifecycleApi, 'purgeImpact').mockResolvedValue({
      id: 'e-1',
      code: ENTRY.code,
      status: 'ACTIVE',
      updatedAt: STAMP,
      accusedCount: 0,
      reviewCount: 0,
      changeCount: 0,
      importRowCount: 0,
      alertCount: 0,
    });
    vi.spyOn(stayLifecycleApi, 'purge').mockRejectedValue(stale());
    show(<PurgeDialog id="e-1" onClose={noop} onDone={noop} onReload={noop} />);
    await type('stay-purge-code', ENTRY.code);
    await press('stay-purge-confirm');
    expectInView(await screen.findByRole('alert'));
  });

  it('archiving the ticked rows', async () => {
    vi.spyOn(stayLifecycleApi, 'archiveMany').mockRejectedValue(stale());
    show(<BulkArchiveButton rows={[{ ...ENTRY, can: { archive: true } } as never]} onChanged={noop} />);
    await press('stay-bulk-archive');
    await press('stay-bulk-archive-confirm');
    expectInView(await screen.findByRole('alert'));
  });

  it('attaching a record to an entry', async () => {
    vi.spyOn(stayRegisterApi, 'attachableRecords').mockResolvedValue({
      items: [{ kind: StayRecordKind.CASE, id: 'case-1', code: 'VA-1', name: null, status: 'TAM_DINH_CHI', activeEntry: null }],
    } as never);
    vi.spyOn(stayRegisterApi, 'attach').mockRejectedValue(stale());
    show(<AttachRecordDialog entry={ENTRY} onClose={noop} onDone={noop} onReload={noop} />);
    fireEvent.click(await screen.findByTestId('attach-pick-case-1'));
    await press('attach-confirm');
    expectInView(await screen.findByTestId('attach-error'));
  });

  it('reading the preview of an import', async () => {
    vi.spyOn(stayImportApi, 'preview').mockRejectedValue(stale([], 'STAY_IMPORT_SHEET_NOT_FOUND'));
    show(<ImportDialog onClose={noop} onImported={noop} />);
    fireEvent.change(screen.getByTestId('stay-import-file'), { target: { files: [new File(['x'], 'so.xlsx')] } });
    await press('stay-import-preview');
    expectInView(await screen.findByTestId('stay-import-error'));
  });
});

describe('a refused cell is brought into view and given the focus', () => {
  const focused = () => document.activeElement;

  it('suspending an incident', async () => {
    show(suspendDialog());
    await type('suspend-decision-number', '1/QĐ');
    await press('btn-suspend-save');
    expect(focused()).toBe(screen.getByTestId('suspend-decision-date'));
  });

  it('discontinuing a case', async () => {
    show(caseDialog());
    await type('stay-case-decision-number', '1/QĐ');
    await press('btn-stay-case-save');
    expect(focused()).toBe(screen.getByTestId('stay-case-decision-date'));
  });

  it('restoring', async () => {
    show(restoreDialog());
    await type('restore-decision-number', '1/QĐ');
    await press('btn-restore-confirm');
    expect(focused()).toBe(screen.getByTestId('restore-decision-date'));
  });

  it('recording an expiry', async () => {
    show(expiryDialog());
    await type('expiry-decision-number', '1/QĐ');
    await nextFrame();
    await press('expiry-confirm');
    expect(focused()).toBe(screen.getByTestId('expiry-decision-date'));
  });

  it('a choice box left empty', async () => {
    show(reviewDialog());
    await screen.findByTestId('review-conclusion-trigger');
    await nextFrame();
    await press('review-dialog-confirm');
    expect(focused()).toBe(screen.getByTestId('review-conclusion-trigger'));
  });

  it('a cell the server refuses keeps the focus after the dialog has drawn again', async () => {
    vi.mocked(api.post).mockRejectedValue(stale([{ field: 'content' }], 'VALIDATION'));
    show(reviewDialog());
    // The modal gives its first cell the focus in its first frame; a person cannot press before that, so neither does the test.
    await nextFrame();
    await pick('review-conclusion', 'dir-1');
    await press('review-dialog-confirm');
    await nextFrame();
    expect(focused()).toBe(screen.getByTestId('review-content'));
  });

  it('changing a limitation by hand', async () => {
    show(adjustDialog());
    await type('limitation-adjust-ends-on', '2030-01-01');
    await nextFrame();
    await press('limitation-adjust-confirm');
    expect(focused()).toBe(screen.getByTestId('limitation-adjust-reason'));
  });
});

/** Whether the browser would ask "leave this page?" on a reload now. */
const reloadAsks = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('a reload asks while something typed in a dialog is not saved', () => {
  it.each([
    ['suspending an incident', suspendDialog, 'suspend-decision-number'],
    ['the stay dialog of a case', caseDialog, 'stay-case-decision-number'],
    ['restoring', restoreDialog, 'restore-basis'],
    ['recording an expiry', expiryDialog, 'expiry-decision-number'],
    ['recording a review', reviewDialog, 'review-content'],
    ['a lifecycle operation that asks a reason', reasonDialog, 'stay-lifecycle-reason'],
    ['changing a limitation by hand', adjustDialog, 'limitation-adjust-reason'],
  ])('%s', async (_name, dialog, cell) => {
    show(dialog());
    await screen.findByTestId(cell);
    expect(reloadAsks()).toBe(false);
    await type(cell, 'đang gõ dở');
    expect(reloadAsks()).toBe(true);
    await type(cell, '');
    expect(reloadAsks()).toBe(false);
  });
});

describe('the suspension dialog opened over a list goes with its page', () => {
  function Elsewhere() {
    const navigate = useNavigate();
    return (
      <button type="button" data-testid="go-elsewhere" onClick={() => navigate('/dashboard')}>
        go
      </button>
    );
  }

  it('closes when the page behind it changes, so it is never left over another page', async () => {
    const onClose = vi.fn();
    show(
      <>
        <Elsewhere />
        {suspendDialog(onClose)}
      </>,
    );
    await screen.findByTestId('suspend-decision-number');
    expect(onClose).not.toHaveBeenCalled();
    await press('go-elsewhere');
    expect(onClose).toHaveBeenCalled();
  });

  it('asks on "back" before what was typed is lost, and stays when told no', async () => {
    window.history.replaceState({ idx: 3 }, '', '/vu-viec');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const go = vi.spyOn(window.history, 'go').mockImplementation(noop);
    const onClose = vi.fn();
    show(suspendDialog(onClose));
    await type('suspend-decision-number', 'đang gõ dở');
    window.history.replaceState({ idx: 2 }, '', '/dashboard');
    window.dispatchEvent(new PopStateEvent('popstate', { state: { idx: 2 } }));
    expect(confirm).toHaveBeenCalledWith(L.suspendIncident.discardConfirm);
    expect(go).toHaveBeenCalledWith(1);
    expect(onClose).not.toHaveBeenCalled();
    // The return the guard asked for, which the router does not hear of either.
    window.history.replaceState({ idx: 3 }, '', '/vu-viec');
    window.dispatchEvent(new PopStateEvent('popstate', { state: { idx: 3 } }));
  });
});
