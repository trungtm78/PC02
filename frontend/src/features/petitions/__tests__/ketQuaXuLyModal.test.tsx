import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { LOAI_TEP_KET_QUA } from '@/features/petitions/loai-tep.def';
import type { ResultEntry } from '../api/petitionResults';
import { KetQuaXuLyModal } from '../components/KetQuaXuLyModal';
import { RESULT_DRAFT_PREFIX, forgetResultDrafts } from '../resultDraft';

const get = vi.fn();
const post = vi.fn();
const put = vi.fn();
vi.mock('@/lib/api', () => ({
  api: {
    get: (...a: unknown[]) => get(...a),
    post: (...a: unknown[]) => post(...a),
    put: (...a: unknown[]) => put(...a),
  },
}));
vi.mock('@/hooks/useCatalog', () => ({
  useCatalog: () => ({ options: [{ code: LOAI_TEP_KET_QUA, label: 'Kết quả từ đơn vị xử lý' }] }),
}));

const entry = (seq: number, over: Partial<ResultEntry> = {}): ResultEntry => ({
  id: `e${seq}`,
  seq,
  content: `Báo cáo đợt ${seq}`,
  // 01:05 UTC = 08:05 in Vietnam.
  reportedAt: '2026-12-31T01:05:00.000Z',
  source: 'POPUP',
  enteredBy: { id: 'u1', name: 'Tổng hợp Đội 4 (1)' },
  enteredTeam: { id: 't4', name: 'Đội 4 (TT)' },
  ...over,
});

let history: { data: ResultEntry[]; total: number; nextCursor: number | null };

const answer = (e: ResultEntry) => ({
  data: {
    data: e,
    petition: { id: 'p1', ketQuaXuLyKhac: e.content, ketQuaBaoCaoLuc: e.reportedAt, updatedAt: 'NEW' },
  },
});

/** What axios throws: with `status` 0, a request nobody answered. */
function refusal(status: number, code?: string): AxiosError {
  const config = { headers: new AxiosHeaders() };
  if (status === 0) return new AxiosError('Network Error', 'ERR_NETWORK', config);
  return new AxiosError('refused', 'ERR', config, null, {
    status,
    statusText: '',
    headers: {},
    config,
    data: { success: false, error: { code, message: code, details: [] } },
  });
}

function open(over: Partial<Parameters<typeof KetQuaXuLyModal>[0]> = {}) {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const view = render(
    <KetQuaXuLyModal
      petitionId="p1"
      stt="2026-11973"
      senderName="Nguyễn Văn A"
      canReport
      onClose={onClose}
      onSaved={onSaved}
      {...over}
    />,
  );
  return { onClose, onSaved, ...view };
}

const input = () => screen.getByTestId<HTMLTextAreaElement>('o-ket-qua-xu-ly');
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const saveButton = () => screen.getByTestId('btn-luu-ket-qua');
const sentKeys = () => post.mock.calls.map((c) => (c[1] as { requestKey: string }).requestKey);

beforeEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
  [get, post, put].forEach((m) => m.mockReset());
  history = { data: [entry(1)], total: 1, nextCursor: null };
  get.mockImplementation((url: string) =>
    Promise.resolve({ data: url === '/petitions/p1/results' ? history : { data: [] } }),
  );
});

describe('result popup: reporting', () => {
  it('names the petition and its sender, and starts with an EMPTY input', async () => {
    open();
    expect(screen.getByRole('dialog', { name: 'Kết quả xử lý, đơn 26-11973, Nguyễn Văn A' })).toBeInTheDocument();
    expect(await screen.findByText('Báo cáo đợt 1')).toBeInTheDocument();
    expect(input().value).toBe('');
    expect(screen.getByText('Đã lưu thì không sửa, không xoá được. Nhập sai thì lưu thêm một lần để đính chính.')).toBeInTheDocument();
  });

  it('keeps Save disabled for a blank text and for 5,001 characters, and accepts 5,000', async () => {
    open();
    await screen.findByText('Báo cáo đợt 1');
    expect(saveButton()).toBeDisabled();
    type('   \n ');
    expect(saveButton()).toBeDisabled();
    type('a'.repeat(5001));
    expect(saveButton()).toBeDisabled();
    expect(screen.getByTestId('dem-ky-tu-ket-qua')).toHaveTextContent('5.001/5.000');
    type(` ${'a'.repeat(5000)} `);
    expect(saveButton()).toBeEnabled();
  });

  it('after a save stays open: entry on top, empty input, the hour, and the petition handed to the list', async () => {
    const saved = entry(2, { content: 'Đã mời làm việc' });
    post.mockResolvedValue(answer(saved));
    const { onClose, onSaved } = open();
    await screen.findByText('Báo cáo đợt 1');
    type('  Đã mời làm việc ');
    fireEvent.click(saveButton());
    expect(await screen.findByTestId('da-luu-ket-qua')).toHaveTextContent('Đã lưu kết quả lúc 08:05');
    expect(post).toHaveBeenCalledWith('/petitions/p1/results', {
      content: 'Đã mời làm việc',
      requestKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(input().value).toBe('');
    const lines = within(screen.getByTestId('result-history')).getAllByRole('listitem');
    expect(lines.map((l) => l.textContent)).toEqual([
      'Lần 2 · 31/12/2026 08:05 · Tổng hợp Đội 4 (1), Đội 4 (TT)Mới nhấtĐã mời làm việc',
      'Lần 1 · 31/12/2026 08:05 · Tổng hợp Đội 4 (1), Đội 4 (TT)Báo cáo đợt 1',
    ]);
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1', ketQuaXuLyKhac: 'Đã mời làm việc' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it('reads the history again when somebody else reported in between', async () => {
    post.mockResolvedValue(answer(entry(3)));
    open();
    await screen.findByText('Báo cáo đợt 1');
    history = { data: [entry(3), entry(2), entry(1)], total: 3, nextCursor: null };
    type('x');
    fireEvent.click(saveButton());
    expect(await screen.findByText('Báo cáo đợt 2')).toBeInTheDocument();
  });

  it('two clicks in one go send one request', async () => {
    let settle: (v: unknown) => void = () => {};
    post.mockReturnValue(new Promise((r) => (settle = r)));
    open();
    await screen.findByText('Báo cáo đợt 1');
    type('x');
    act(() => {
      saveButton().click();
      saveButton().click();
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(saveButton()).toBeDisabled();
    await act(async () => settle(answer(entry(2))));
  });
});

describe('result popup: a save that fails', () => {
  it.each([
    [0, undefined, /Mất kết nối/],
    [401, 'UNAUTHORIZED', /Phiên đăng nhập đã hết/],
    [403, 'PETITION_RESULT_FORBIDDEN', /không còn quyền nhập kết quả/],
    [403, 'FORBIDDEN', /không còn quyền nhập kết quả/],
    [404, 'PETITION_NOT_FOUND', /không tồn tại/],
    [500, 'INTERNAL_ERROR', /Chưa lưu được kết quả/],
  ])('status %i keeps the text and says why', async (status, code, words) => {
    post.mockRejectedValue(refusal(status, code));
    const { onClose, onSaved } = open();
    await screen.findByText('Báo cáo đợt 1');
    type('Đoạn dài vừa soạn');
    fireEvent.click(saveButton());
    expect(await screen.findByTestId('loi-ket-qua-xu-ly')).toHaveTextContent(words);
    expect(input().value).toBe('Đoạn dài vừa soạn');
    expect(onClose).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('no answer: says the outcome is unknown and reads the history again, where a report that did arrive shows', async () => {
    open();
    await screen.findByText('Báo cáo đợt 1');
    post.mockImplementation(() => {
      history = { data: [entry(2), entry(1)], total: 2, nextCursor: null };
      return Promise.reject(refusal(0));
    });
    type('Báo cáo đợt 2');
    fireEvent.click(saveButton());
    expect(await screen.findByTestId('loi-ket-qua-xu-ly')).toHaveTextContent(/chưa rõ/);
    expect(await screen.findByTestId('result-entry-2')).toBeInTheDocument();
    expect(input().value).toBe('Báo cáo đợt 2');
  });

  it('a retry of the same text is the same save; a changed text and the next report are new ones', async () => {
    post.mockRejectedValueOnce(refusal(0)).mockRejectedValueOnce(refusal(0)).mockResolvedValue(answer(entry(2)));
    open();
    await screen.findByText('Báo cáo đợt 1');
    type('A');
    fireEvent.click(saveButton());
    await screen.findByTestId('loi-ket-qua-xu-ly');
    fireEvent.click(saveButton());
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    await screen.findByTestId('loi-ket-qua-xu-ly');
    type('A, bổ sung');
    fireEvent.click(saveButton());
    await screen.findByTestId('da-luu-ket-qua');
    type('A, bổ sung');
    fireEvent.click(saveButton());
    await waitFor(() => expect(post).toHaveBeenCalledTimes(4));
    const [first, retry, changed, next] = sentKeys();
    expect(retry).toBe(first);
    expect(new Set([first, changed, next]).size).toBe(3);
    await screen.findByTestId('da-luu-ket-qua');
  });
});

describe('result popup: unsaved text', () => {
  it.each([
    ['X', () => fireEvent.click(screen.getByTestId('modal-close-btn'))],
    ['Đóng', () => fireEvent.click(screen.getByTestId('btn-dong-ket-qua'))],
    ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['the backdrop', () => fireEvent.click(screen.getByTestId('modal-overlay'))],
  ])('closing by %s asks first, and stays when the answer is no', async (_way, close) => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = open();
    await screen.findByText('Báo cáo đợt 1');
    type('dở dang');
    close();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    close();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(sessionStorage.length).toBe(0);
  });

  it('closes without a question when nothing was typed', async () => {
    const ask = vi.spyOn(window, 'confirm');
    const { onClose } = open();
    await screen.findByText('Báo cáo đợt 1');
    fireEvent.click(screen.getByTestId('btn-dong-ket-qua'));
    expect(onClose).toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });

  it('comes back after the session expired, for that petition alone, under the same request key', async () => {
    post.mockRejectedValueOnce(refusal(401));
    const { unmount } = open();
    await screen.findByText('Báo cáo đợt 1');
    type('gõ dở');
    fireEvent.click(saveButton());
    await screen.findByTestId('loi-ket-qua-xu-ly');
    // The app leaves for the sign-in page: the popup never gets to close.
    unmount();

    const other = open({ petitionId: 'p2' });
    expect(input().value).toBe('');
    other.unmount();

    post.mockResolvedValue(answer(entry(2)));
    open();
    expect(input().value).toBe('gõ dở');
    expect(screen.getByTestId('khoi-phuc-ket-qua')).toBeInTheDocument();
    await screen.findByText('Báo cáo đợt 1');
    fireEvent.click(saveButton());
    await screen.findByTestId('da-luu-ket-qua');
    expect(new Set(sentKeys()).size).toBe(1);
    expect(sessionStorage.length).toBe(0);
  });

  it('is not offered to another person on the same tab, and goes when the person signs out', async () => {
    const token = (sub: string) => `h.${btoa(JSON.stringify({ sub }))}.s`;
    sessionStorage.setItem('accessToken', token('u1'));
    const { unmount } = open();
    type('của u1');
    unmount();
    sessionStorage.setItem('accessToken', token('u2'));
    const second = open();
    expect(input().value).toBe('');
    second.unmount();
    expect(Object.keys(sessionStorage).some((k) => k.startsWith(RESULT_DRAFT_PREFIX))).toBe(true);
    forgetResultDrafts();
    expect(Object.keys(sessionStorage)).toEqual(['accessToken']);
  });
});

describe('result popup: history', () => {
  it('shows a result from before the history without an hour or a person', async () => {
    history = { data: [entry(1, { source: 'LEGACY', reportedAt: null, enteredBy: null, enteredTeam: null })], total: 1, nextCursor: null };
    open();
    expect(await screen.findByTestId('result-entry-1')).toHaveTextContent('Dữ liệu cũ, không rõ thời điểmMới nhấtBáo cáo đợt 1');
  });

  it('says so when there is no report yet', async () => {
    history = { data: [], total: 0, nextCursor: null };
    open();
    expect(await screen.findByText('Chưa có lần báo cáo nào')).toBeInTheDocument();
  });

  it('loads 20 at a time and continues from the cursor', async () => {
    const all = Array.from({ length: 25 }, (_, i) => entry(25 - i));
    history = { data: all.slice(0, 20), total: 25, nextCursor: 6 };
    open();
    const more = await screen.findByTestId('result-history-more');
    expect(more).toHaveTextContent('còn 5');
    expect(get).toHaveBeenCalledWith('/petitions/p1/results', { params: { limit: 20 } });
    history = { data: all.slice(20), total: 25, nextCursor: null };
    fireEvent.click(more);
    expect(await screen.findByText('Báo cáo đợt 1')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/petitions/p1/results', { params: { limit: 20, cursor: 6 } });
    expect(within(screen.getByTestId('result-history')).getAllByRole('listitem')).toHaveLength(25);
    expect(screen.queryByTestId('result-history-more')).toBeNull();
  });

  it('a history that fails to load is not an empty one, can be retried, and does not stop a report', async () => {
    let fail = true;
    get.mockImplementation((url: string) =>
      url === '/petitions/p1/results'
        ? fail
          ? Promise.reject(refusal(500))
          : Promise.resolve({ data: history })
        : Promise.resolve({ data: { data: [] } }),
    );
    open();
    const retry = await screen.findByTestId('result-history-retry');
    expect(screen.queryByText('Chưa có lần báo cáo nào')).toBeNull();
    type('vẫn nhập được');
    expect(saveButton()).toBeEnabled();
    fail = false;
    fireEvent.click(retry);
    expect(await screen.findByText('Báo cáo đợt 1')).toBeInTheDocument();
    expect(input().value).toBe('vẫn nhập được');
  });

  it('for who may only look: the history, no input, no Save, no upload', async () => {
    open({ canReport: false });
    expect(await screen.findByText('Báo cáo đợt 1')).toBeInTheDocument();
    expect(screen.getByText('Bạn chỉ được xem đơn này')).toBeInTheDocument();
    expect(screen.queryByTestId('o-ket-qua-xu-ly')).toBeNull();
    expect(screen.queryByTestId('btn-luu-ket-qua')).toBeNull();
    expect(screen.queryByTestId('btn-mo-tai-len')).toBeNull();
  });

  it('asks only for the files of the result type', async () => {
    open();
    await waitFor(() =>
      expect(
        get.mock.calls.some(
          ([url]) => String(url).includes('petitionId=p1') && String(url).includes(`documentType=${LOAI_TEP_KET_QUA}`),
        ),
      ).toBe(true),
    );
  });
});
