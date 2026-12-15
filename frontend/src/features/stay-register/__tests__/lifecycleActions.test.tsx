import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterLifecycle as T } from '@/locales/stayRegisterLifecycle.vi';
import { BulkArchiveButton } from '../components/BulkArchiveButton';
import { LifecycleDialog, type LifecycleTarget } from '../components/LifecycleDialog';
import { stayRowActions } from '../row-actions';
import type { StayEntryDetail, StayListItem, StayRowCan } from '../types';
import { useEntryLifecycle } from '../useEntryLifecycle';

/**
 * The buttons and dialogs of the lifecycle operations (AC-68, AC-69, AC-72, AC-102, AC-103, AC-119). The matrix of which
 * entry offers which operation to which person is written from SPEC section 2 (who) and 7.2 (from which status): the
 * server says it in `can`, the screen draws exactly that and nothing it was not told.
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const refusal = (status: number, code: string, details: Record<string, unknown>[] = []) =>
  Object.assign(new Error(code), {
    isAxiosError: true,
    response: { status, data: { success: false, error: { code, message: code, details } } },
  });

const STAMP = '2026-12-10T01:00:00.000Z';
const NO_CAN: StayRowCan = { edit: false, delete: false, restore: false };

const row = (can: Partial<StayRowCan>): StayListItem =>
  ({ id: 'e-1', code: 'TDC-2026-00007', register: 'SUSPENSION', updatedAt: STAMP, can: { ...NO_CAN, ...can } }) as unknown as StayListItem;

/** The lifecycle operations the registry offers on `entry`, in the order of the menu. */
function offered(entry: StayListItem): string[] {
  const actions = stayRowActions({ edit: true }, { restore: vi.fn(), delete: vi.fn(), lifecycle: vi.fn() });
  const ctx = {} as never;
  return actions
    .all()
    .filter((action) => action.position === 'menu' && (action.visible?.(entry, ctx) ?? true))
    .map((action) => action.key);
}

describe('the menu of a row offers what its server verdict says (SPEC 2, 7.2)', () => {
  // [who and what the row is, what the server says of it, what the menu offers]
  const MATRIX: [string, Partial<StayRowCan>, string[]][] = [
    ['an entry in force, officer or head of team', { edit: true, delete: true, restore: true }, []],
    ['a restored entry inside the window, who restores and edits (L5.6)', { edit: true, archive: true, undoRestore: true }, ['archive', 'undoRestore']],
    ['an entry that ended by an expiry inside the window (L6.7)', { edit: true, archive: true, undoExpiry: true }, ['archive', 'undoExpiry']],
    ['a merged entry whose target did not change (AC-68)', { edit: true, archive: true, unmerge: true }, ['archive', 'unmerge']],
    ['an ended entry past the window', { edit: true, archive: true }, ['archive']],
    ['an archived entry', { edit: true, unarchive: true }, ['unarchive']],
    ['a leader who only reads', { edit: false }, []],
    ['a person who may not restore or change the record: no undo', { edit: true, archive: true }, ['archive']],
    ['the administrator, an entry in force that no longer matches its record (AC-103)', { edit: true, reconcile: true }, ['reconcile']],
    ['the administrator, an entry never linked to a record (AC-72)', { edit: true, delete: true, purge: true }, ['purge']],
  ];
  it.each(MATRIX)('%s', (_who, can, expected) => {
    expect(offered(row(can))).toEqual(expected);
  });

  it('draws nothing of it where the screen gave no opener (QR-17: no button that does nothing)', () => {
    const actions = stayRowActions({ edit: true }, { restore: vi.fn(), delete: vi.fn() });
    const visible = actions
      .all()
      .filter((action) => action.position === 'menu' && (action.visible?.(row({ archive: true }), {} as never) ?? true));
    expect(visible).toEqual([]);
  });

  it('opens the dialog of the operation that was chosen, on the row it was chosen on', () => {
    const lifecycle = vi.fn();
    const actions = stayRowActions({ edit: true }, { restore: vi.fn(), delete: vi.fn(), lifecycle });
    const entry = row({ archive: true, unmerge: true });
    actions.all().find((action) => action.key === 'unmerge')!.execute(entry, {} as never);
    expect(lifecycle).toHaveBeenCalledWith(entry, 'unmerge');
  });
});

function renderDialog(target: LifecycleTarget) {
  const props = { onClose: vi.fn(), onDone: vi.fn() };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <LifecycleDialog target={target} {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return props;
}

const ENTRY = { id: 'e-1', code: 'TDC-2026-00007', updatedAt: STAMP };

describe('the dialog of a correction (BR-35): explains first, asks the reason, keeps what was typed', () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.mocked(api.get).mockReset();
    vi.mocked(api.delete).mockReset();
  });

  it.each(['undoRestore', 'undoExpiry', 'unmerge', 'reconcile'] as const)(
    '%s says what will happen and asks a reason before it sends anything',
    async (action) => {
      renderDialog({ action, entry: ENTRY });
      expect(screen.getByText(T[action].explain)).toBeInTheDocument();
      await userEvent.click(screen.getByTestId('stay-lifecycle-confirm'));
      expect(screen.getByText(T.dialog.reasonRequired)).toBeInTheDocument();
      expect(api.post).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['undoRestore', 'undo-restore'],
    ['undoExpiry', 'undo-expiry'],
    ['unmerge', 'unmerge'],
    ['reconcile', 'reconcile'],
  ] as const)('%s sends the stamp the screen read and the reason, then says it is done', async (action, route) => {
    vi.mocked(api.post).mockResolvedValue({ data: {} });
    const props = renderDialog({ action, entry: ENTRY });
    await userEvent.type(screen.getByTestId('stay-lifecycle-reason'), '  Nhầm bản ghi  ');
    await userEvent.click(screen.getByTestId('stay-lifecycle-confirm'));
    await waitFor(() => expect(props.onDone).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith(`/stay-register/entries/e-1/${route}`, {
      expectedUpdatedAt: STAMP,
      reason: 'Nhầm bản ghi',
    });
    expect(props.onDone).toHaveBeenCalledWith(T[action].done('TDC-2026-00007'), expect.objectContaining({ action }));
  });

  it('keeps the reason and says the sentence of the refusal, with a way to read the entry again on a conflict', async () => {
    vi.mocked(api.post).mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
    renderDialog({ action: 'undoRestore', entry: ENTRY });
    await userEvent.type(screen.getByTestId('stay-lifecycle-reason'), 'Nhầm');
    await userEvent.click(screen.getByTestId('stay-lifecycle-confirm'));
    expect(await screen.findByRole('alert')).toHaveTextContent(L.errors.STAY_ENTRY_CHANGED);
    expect(screen.getByTestId('stay-lifecycle-reason')).toHaveValue('Nhầm');
    expect(screen.getByText(T.dialog.reload)).toBeInTheDocument();
  });

  it('says why the window or the record refuses, in the words of the code (never the code)', async () => {
    vi.mocked(api.post).mockRejectedValue(refusal(409, 'STAY_UNDO_WINDOW_PASSED'));
    renderDialog({ action: 'undoExpiry', entry: ENTRY });
    await userEvent.type(screen.getByTestId('stay-lifecycle-reason'), 'Nhầm');
    await userEvent.click(screen.getByTestId('stay-lifecycle-confirm'));
    expect(await screen.findByRole('alert')).toHaveTextContent(L.errors.STAY_UNDO_WINDOW_PASSED);
    expect(screen.getByRole('alert')).not.toHaveTextContent('STAY_UNDO_WINDOW_PASSED');
  });

  it('names the cells of the target that changed since the merge (AC-121)', async () => {
    vi.mocked(api.post).mockRejectedValue(
      refusal(409, 'STAY_UNMERGE_TARGET_CHANGED', [{ field: 'note' }, { field: 'fileStatusId' }, { field: 'note' }]),
    );
    renderDialog({ action: 'unmerge', entry: ENTRY });
    await userEvent.type(screen.getByTestId('stay-lifecycle-reason'), 'Nhầm');
    await userEvent.click(screen.getByTestId('stay-lifecycle-confirm'));
    const said = await screen.findByRole('alert');
    expect(said).toHaveTextContent(L.errors.STAY_UNMERGE_TARGET_CHANGED);
    expect(said).toHaveTextContent(T.dialog.changedCells(`${L.form.fields.note}, ${L.form.fields.fileStatus}`));
  });

  it('archive and unarchive ask no reason: they are undone by each other', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: {} });
    const props = renderDialog({ action: 'archive', entry: ENTRY });
    expect(screen.queryByTestId('stay-lifecycle-reason')).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('stay-lifecycle-confirm'));
    await waitFor(() => expect(props.onDone).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith('/stay-register/entries/e-1/archive', { expectedUpdatedAt: STAMP });
  });
});

describe('"Xoá kèm dữ liệu" (AC-72): the counts, the code typed back', () => {
  const IMPACT = {
    id: 'e-1',
    code: 'TDC-2026-00007',
    status: 'ACTIVE',
    updatedAt: STAMP,
    accusedCount: 3,
    reviewCount: 2,
    changeCount: 11,
    importRowCount: 1,
    alertCount: 0,
  };
  beforeEach(() => {
    vi.mocked(api.get).mockReset().mockResolvedValue({ data: IMPACT });
    vi.mocked(api.delete).mockReset();
  });

  it('names every count that goes, and keeps the button off until the code is typed back exactly', async () => {
    renderDialog({ action: 'purge', entry: ENTRY });
    const counts = await screen.findByTestId('stay-purge-counts');
    expect(counts).toHaveTextContent(`3 ${T.purge.counts.accusedCount}`);
    expect(counts).toHaveTextContent(`11 ${T.purge.counts.changeCount}`);
    const confirm = screen.getByTestId('stay-purge-confirm');
    expect(confirm).toBeDisabled();
    await userEvent.type(screen.getByTestId('stay-purge-code'), 'TDC-2026-0000');
    expect(confirm).toBeDisabled();
    await userEvent.type(screen.getByTestId('stay-purge-code'), '7');
    expect(confirm).toBeEnabled();
  });

  it('sends the code and the stamp the count was read with, and says it is done', async () => {
    vi.mocked(api.delete).mockResolvedValue({ data: { id: 'e-1', code: 'TDC-2026-00007' } });
    const props = renderDialog({ action: 'purge', entry: ENTRY });
    await userEvent.type(await screen.findByTestId('stay-purge-code'), 'TDC-2026-00007');
    await userEvent.click(screen.getByTestId('stay-purge-confirm'));
    await waitFor(() => expect(props.onDone).toHaveBeenCalled());
    expect(api.delete).toHaveBeenCalledWith('/stay-register/entries/e-1/with-data', {
      data: { confirmCode: 'TDC-2026-00007', expectedUpdatedAt: STAMP },
    });
    expect(props.onDone).toHaveBeenCalledWith(T.purge.done('TDC-2026-00007'), expect.objectContaining({ action: 'purge' }));
  });

  it('names the other entry of the chain that goes too, and sends its stamp (AC-72)', async () => {
    const linked = {
      id: 'e-2',
      code: 'DC-2026-00003',
      register: 'DISCONTINUATION',
      status: 'ACTIVE',
      updatedAt: '2026-12-10T00:00:00.000Z',
    };
    vi.mocked(api.get).mockReset().mockResolvedValue({ data: { ...IMPACT, linked: [linked] } });
    vi.mocked(api.delete).mockResolvedValue({ data: { id: 'e-1', code: 'TDC-2026-00007' } });
    const props = renderDialog({ action: 'purge', entry: ENTRY });
    expect(await screen.findByTestId('stay-purge-linked')).toHaveTextContent(
      T.purge.linkedLine('DC-2026-00003', L.titles.DISCONTINUATION.list),
    );
    await userEvent.type(screen.getByTestId('stay-purge-code'), 'TDC-2026-00007');
    await userEvent.click(screen.getByTestId('stay-purge-confirm'));
    await waitFor(() => expect(props.onDone).toHaveBeenCalled());
    expect(api.delete).toHaveBeenCalledWith('/stay-register/entries/e-1/with-data', {
      data: {
        confirmCode: 'TDC-2026-00007',
        expectedUpdatedAt: STAMP,
        linked: [{ id: 'e-2', expectedUpdatedAt: '2026-12-10T00:00:00.000Z' }],
      },
    });
    expect(props.onDone).toHaveBeenCalledWith(
      T.purge.done('TDC-2026-00007, DC-2026-00003'),
      expect.objectContaining({ action: 'purge' }),
    );
  });

  it('keeps the typed code when the server refuses', async () => {
    vi.mocked(api.delete).mockRejectedValue(refusal(403, 'STAY_DELETE_WITH_DATA_ADMIN_ONLY'));
    renderDialog({ action: 'purge', entry: ENTRY });
    await userEvent.type(await screen.findByTestId('stay-purge-code'), 'TDC-2026-00007');
    await userEvent.click(screen.getByTestId('stay-purge-confirm'));
    expect(await screen.findByRole('alert')).toHaveTextContent(L.errors.STAY_DELETE_WITH_DATA_ADMIN_ONLY);
    expect(screen.getByTestId('stay-purge-code')).toHaveValue('TDC-2026-00007');
  });

  it('says so when the count cannot be read, and offers no delete', async () => {
    vi.mocked(api.get).mockReset().mockRejectedValue(refusal(403, 'STAY_DELETE_WITH_DATA_ADMIN_ONLY'));
    renderDialog({ action: 'purge', entry: ENTRY });
    expect(await screen.findByRole('alert')).toHaveTextContent(L.errors.STAY_DELETE_WITH_DATA_ADMIN_ONLY);
    expect(screen.getByTestId('stay-purge-confirm')).toBeDisabled();
  });
});

describe('"Lưu trữ" of the rows ticked (AC-69)', () => {
  beforeEach(() => vi.mocked(api.post).mockReset());

  it('archives the rows the server takes and lists the others with the sentence of their code', async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: {
        archived: [{ id: 'a', code: 'TDC-1' }],
        refused: [{ id: 'b', code: 'STAY_ARCHIVE_NOT_ENDED', details: [] }],
      },
    });
    const onChanged = vi.fn();
    const rows = [
      { id: 'a', code: 'TDC-1', updatedAt: STAMP },
      { id: 'b', code: 'TDC-2', updatedAt: STAMP },
    ] as unknown as StayListItem[];
    render(<BulkArchiveButton rows={rows} onChanged={onChanged} />);
    await userEvent.click(screen.getByTestId('stay-bulk-archive'));
    expect(screen.getByText(T.bulk.archiveExplain)).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('stay-bulk-archive-confirm'));
    const refused = await screen.findByTestId('stay-bulk-archive-refused');
    expect(refused).toHaveTextContent('TDC-2');
    expect(refused).toHaveTextContent(L.errors.STAY_ARCHIVE_NOT_ENDED);
    expect(api.post).toHaveBeenCalledWith('/stay-register/bulk/archive', {
      items: [
        { id: 'a', expectedUpdatedAt: STAMP },
        { id: 'b', expectedUpdatedAt: STAMP },
      ],
    });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('does not read the list again when nothing was archived', async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: { archived: [], refused: [{ id: 'a', code: 'STAY_ARCHIVE_NOT_ENDED', details: [] }] },
    });
    const onChanged = vi.fn();
    render(<BulkArchiveButton rows={[{ id: 'a', code: 'TDC-1', updatedAt: STAMP } as unknown as StayListItem]} onChanged={onChanged} />);
    await userEvent.click(screen.getByTestId('stay-bulk-archive'));
    await userEvent.click(screen.getByTestId('stay-bulk-archive-confirm'));
    expect(await screen.findByText(T.bulk.nothingDone)).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });
});

function Form({ detail, mode = 'view' }: { detail: Partial<StayEntryDetail>; mode?: string }) {
  const lifecycle = useEntryLifecycle(detail as StayEntryDetail, mode, vi.fn());
  return (
    <div>
      {lifecycle.divergence}
      {lifecycle.buttons('')}
      {lifecycle.dialog}
    </div>
  );
}

const draw = (detail: Partial<StayEntryDetail>, mode?: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Form detail={{ id: 'e-1', code: 'TDC-1', updatedAt: STAMP, status: 'ACTIVE', ...detail }} mode={mode} />
    </QueryClientProvider>,
  );

describe('the form of an entry (S-02, S-04): the same operations as the row, said by the entry itself', () => {
  it('offers exactly the operations the server says, and opens the dialog of the one pressed', async () => {
    draw({ canArchive: true, canUndoRestore: true });
    expect(screen.getByTestId('stay-archive')).toBeInTheDocument();
    expect(screen.getByTestId('stay-undoRestore')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-unmerge')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-purge')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('stay-undoRestore'));
    expect(await screen.findByTestId('stay-lifecycle-undoRestore')).toBeInTheDocument();
  });

  it('offers none of them while the form is being edited', () => {
    draw({ canArchive: true }, 'edit');
    expect(screen.queryByTestId('stay-archive')).not.toBeInTheDocument();
  });

  it('says the entry no longer matches its record, and invites the administrator only where they can close it (AC-103)', () => {
    draw({ divergesFromRecord: true, canReconcile: true });
    expect(screen.getByTestId('stay-diverges')).toHaveTextContent('Lệch với hồ sơ gốc');
    expect(screen.getByTestId('stay-diverges')).toHaveTextContent(T.banner.diverges);
    expect(screen.getByTestId('stay-diverges')).toHaveTextContent(T.banner.reconcileHint);
    expect(screen.getByTestId('stay-reconcile')).toBeInTheDocument();
  });

  it('says the record was deleted, without inviting a person who cannot close the entry', () => {
    draw({ sourceRecord: { kind: 'INCIDENT', id: 'i', code: 'VV-1', name: 'x', deleted: true } });
    expect(screen.getByTestId('stay-diverges')).toHaveTextContent(T.banner.recordDeleted);
    expect(screen.getByTestId('stay-diverges')).not.toHaveTextContent(T.banner.reconcileHint);
    expect(screen.queryByTestId('stay-reconcile')).not.toBeInTheDocument();
  });

  it('says nothing of a divergence on an entry that has ended: it is history', () => {
    draw({ status: 'RESTORED', sourceRecord: { kind: 'INCIDENT', id: 'i', code: 'VV-1', name: 'x', deleted: true } });
    expect(screen.queryByTestId('stay-diverges')).not.toBeInTheDocument();
  });
});
