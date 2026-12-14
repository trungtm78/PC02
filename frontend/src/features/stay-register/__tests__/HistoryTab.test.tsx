import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { stayRegisterHistory as T } from '@/locales/stayRegisterHistory.vi';
import { StayRegisterKind } from '@/shared/enums/generated';
import { HistoryTab } from '../components/HistoryTab';
import type { StayHistory, StayHistoryItem } from '../history.api';

/**
 * AC-21, AC-78: the tab lists, newest first, what changed in the entry, by whom and when: a created entry, an edit that
 * names the cell (the limitation with its old and new date and its reason), a review, a restore, an archive. The server
 * answers with codes; the words are the screen's. A value the person may not read is not given, and a failed load is not
 * the same sentence as "nothing yet".
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));

const PERSON = { id: 'u-1', firstName: 'An', lastName: 'Nguyễn', username: 'an' };
const item = (over: Partial<StayHistoryItem>): StayHistoryItem => ({
  id: 'c-1',
  kind: 'UPDATE',
  at: '2026-12-10T03:00:00.000Z',
  by: PERSON,
  field: null,
  oldValue: null,
  newValue: null,
  reason: null,
  restricted: false,
  ...over,
});

const answer = (items: StayHistoryItem[], truncated = false) =>
  vi.mocked(api.get).mockResolvedValue({ data: { items, truncated } satisfies StayHistory });

function show(register: StayRegisterKind = StayRegisterKind.SUSPENSION, updatedAt = '2026-12-10T03:00:00.000Z') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const element = (stamp: string) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <HistoryTab entryId="e-1" register={register} updatedAt={stamp} />
      </QueryClientProvider>
    </MemoryRouter>
  );
  const view = render(element(updatedAt));
  return { ...view, stamp: (next: string) => view.rerender(element(next)) };
}

const rows = async () => (await screen.findAllByTestId('stay-history-row')).map((row) => row.textContent ?? '');

describe('HistoryTab', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
  });

  it('opens the other entry of a merge from its row, and offers nothing when the server did not name it (AC-68)', async () => {
    answer([
      item({ id: 'c-2', kind: 'MERGE', newValue: { role: 'TARGET', entryId: 'e-9', code: 'TDC-2026-00009' } }),
      item({ id: 'c-1', kind: 'UNMERGE', newValue: { role: 'TARGET' } }),
    ]);
    show(StayRegisterKind.DISCONTINUATION);
    await rows();

    expect(screen.getByRole('link', { name: T.openOtherEntry('TDC-2026-00009') })).toHaveAttribute('href', '/so-dinh-chi/e-9');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('reads the history of the entry from the server, once', async () => {
    answer([item({ kind: 'CREATE', newValue: { source: 'MANUAL', sequenceNo: 1 } })]);
    show();
    await rows();
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.get).mock.calls[0][0]).toBe('/stay-register/entries/e-1/history');
  });

  it('lists the rows in the order the server gives (newest first) with the time of Việt Nam and the person', async () => {
    answer([
      item({ id: 'c-3', kind: 'ARCHIVE', at: '2026-12-12T17:30:00.000Z', by: { ...PERSON, firstName: 'Bình', lastName: 'Lê' } }),
      item({ id: 'c-2', kind: 'RESTORE', at: '2026-12-11T03:00:00.000Z' }),
      item({ id: 'c-1', kind: 'CREATE', at: '2026-12-10T03:00:00.000Z' }),
    ]);
    show();
    const texts = await rows();
    expect(texts).toHaveLength(3);
    expect(texts[0]).toContain(T.kinds.ARCHIVE);
    expect(texts[0]).toContain('13/12/2026'); // 17:30 UTC is already the 13th in Việt Nam
    expect(texts[0]).toContain('Lê Bình');
    expect(texts[1]).toContain(T.kinds.RESTORE);
    expect(texts[2]).toContain(T.kinds.CREATE);
  });

  it('says which cell an edit changed, with the old and the new value, in the words of the form', async () => {
    answer([item({ field: 'decisionNumber', oldValue: '12/QĐ-TĐC', newValue: '13/QĐ-TĐC' })]);
    show();
    const [text] = await rows();
    expect(text).toContain('Sửa ô “Số QĐ tạm đình chỉ”');
    expect(text).toContain('12/QĐ-TĐC → 13/QĐ-TĐC');
  });

  it('words the decision cells by the register the entry is in', async () => {
    answer([item({ field: 'decisionDate', oldValue: '2026-01-05', newValue: '2026-01-06' })]);
    show(StayRegisterKind.DISCONTINUATION);
    const [text] = await rows();
    expect(text).toContain('Ngày QĐ đình chỉ');
    expect(text).toContain('05/01/2026 → 06/01/2026');
  });

  it('tells an edit of the limitation: the old and the new date and the reason (AC-21)', async () => {
    answer([
      item({
        field: 'limitationEndsOn',
        oldValue: '2030-03-08',
        newValue: '2031-04-09',
        reason: 'Có kết quả giám định mới',
      }),
    ]);
    show();
    const [text] = await rows();
    expect(text).toContain('Ngày hết thời hiệu');
    expect(text).toContain('08/03/2030 → 09/04/2031');
    expect(text).toContain(T.reason('Có kết quả giám định mới'));
  });

  it('words the way the limitation is counted, and shows an emptied cell as empty, not as "null"', async () => {
    answer([item({ field: 'limitationMode', oldValue: 'PROVISIONAL', newValue: 'MANUAL' }), item({ id: 'c-2', field: 'note', oldValue: 'abc', newValue: null })]);
    show();
    const texts = await rows();
    expect(texts[0]).toContain('Tạm tính từ ngày tiếp nhận → Sửa tay');
    expect(texts[1]).toContain(`abc → ${T.blank}`);
    expect(texts.join(' ')).not.toMatch(/null|undefined/);
  });

  it('words the seriousness of the offence, never its code', async () => {
    answer([item({ field: 'severity', oldValue: 'NGHIEM_TRONG', newValue: 'RAT_NGHIEM_TRONG' })]);
    show();
    const [text] = await rows();
    expect(text).toContain('Nghiêm trọng → Rất nghiêm trọng');
    expect(text).not.toMatch(/NGHIEM_TRONG/);
  });

  it('tells that a cell kept as an id or a list of codes changed, and never shows the id', async () => {
    answer([
      item({ field: 'assignedTeamId', oldValue: 'cm0abcdefghijk1', newValue: 'cm0abcdefghijk2' }),
      item({ id: 'c-2', field: 'reasonCodes', oldValue: ['A_CODE'], newValue: ['B_CODE'] }),
    ]);
    show();
    const texts = await rows();
    expect(texts[0]).toContain('Sửa ô “Đơn vị lưu giữ”');
    expect(texts[0]).toContain(T.changedWithoutValue);
    expect(texts[1]).toContain('Sửa ô “Lý do tạm đình chỉ”');
    expect(texts.join(' ')).not.toMatch(/cm0abcdefghijk|A_CODE|B_CODE/);
  });

  it('a cell the person may not read is named and says so, with no value (BR-18)', async () => {
    answer([item({ field: 'limitationEndsOn', oldValue: null, newValue: null, restricted: true })]);
    show();
    const [text] = await rows();
    expect(text).toContain('Ngày hết thời hiệu');
    expect(text).toContain(T.restricted);
    expect(text).not.toContain('→');
  });

  it('tells a saved list of accused by its counts, never by a name', async () => {
    answer([item({ kind: 'ACCUSED_UPDATED', newValue: { count: 3, added: 1, edited: 0, removed: 1, moved: 2 } })]);
    show();
    const [text] = await rows();
    expect(text).toContain(T.kinds.ACCUSED_UPDATED);
    expect(text).toContain('3 bị can, thêm 1, xoá 1, đổi vị trí 2');
  });

  it('tells a review with its day, and a correction', async () => {
    answer([
      item({ id: 'c-2', kind: 'REVIEW_CORRECTION', newValue: { reviewId: 'r2', correctsReviewId: 'r1' } }),
      item({ id: 'c-1', kind: 'REVIEW', newValue: { reviewId: 'r1', reviewedOn: '2026-12-01', period: 'MONTH' } }),
    ]);
    show();
    const texts = await rows();
    expect(texts[0]).toContain(T.kinds.REVIEW_CORRECTION);
    expect(texts[1]).toContain('Ghi nhận rà soát ngày 01/12/2026');
  });

  it('tells where an entry moved to, and the times of a created entry', async () => {
    answer([
      item({ id: 'c-2', kind: 'MOVE_TO_DISCONTINUATION', newValue: { status: 'MOVED_TO_DISCONTINUATION', continuedByCode: 'DC-2026-00007' } }),
      item({ id: 'c-1', kind: 'CREATE', newValue: { source: 'MANUAL', sequenceNo: 2 } }),
    ]);
    show();
    const texts = await rows();
    expect(texts[0]).toContain('DC-2026-00007');
    expect(texts[1]).toContain(T.kinds.createAgain(2));
  });

  it('words a kind it does not know in general, never as its code', async () => {
    answer([item({ kind: 'SOMETHING_NEW' })]);
    show();
    const [text] = await rows();
    expect(text).toContain(T.kinds.other);
    expect(text).not.toContain('SOMETHING_NEW');
  });

  it('falls back to the username when the person has no name', async () => {
    answer([item({ kind: 'RESTORE', by: { id: 'u-9', firstName: null, lastName: null, username: 'trung.tc' } })]);
    show();
    expect((await rows())[0]).toContain('trung.tc');
  });

  it('says there is nothing yet', async () => {
    answer([]);
    show();
    expect(await screen.findByTestId('stay-history-empty')).toHaveTextContent(T.empty);
    expect(screen.queryByTestId('stay-history-row')).toBeNull();
  });

  it('a failed load is not "nothing yet": it says so and offers to try again, and the retry reads again', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error('network'));
    answer([item({ kind: 'RESTORE' })]);
    show();
    const alert = await screen.findByTestId('stay-history-load-error');
    expect(alert).toHaveTextContent(T.loadFailed);
    expect(screen.queryByTestId('stay-history-empty')).toBeNull();
    await userEvent.click(within(alert).getByRole('button', { name: T.retry }));
    expect((await rows())[0]).toContain(T.kinds.RESTORE);
    expect(screen.queryByTestId('stay-history-load-error')).toBeNull();
  });

  it('an answer that is not the history is a failed load, not "nothing yet"', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: [] });
    show();
    expect(await screen.findByTestId('stay-history-load-error')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-history-empty')).toBeNull();
  });

  it('says when the server gave only the latest rows', async () => {
    answer([item({ kind: 'RESTORE' })], true);
    show();
    expect(await screen.findByTestId('stay-history-truncated')).toHaveTextContent(T.truncated(500));
  });

  it('reads the history again when the entry was saved (its stamp moved)', async () => {
    answer([item({ kind: 'CREATE' })]);
    const view = show();
    await rows();
    answer([item({ id: 'c-2', kind: 'RESTORE' }), item({ kind: 'CREATE' })]);
    view.stamp('2026-12-11T03:00:00.000Z');
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    expect(await rows()).toHaveLength(2);
  });
});
