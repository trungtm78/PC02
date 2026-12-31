/** The result popup with files (BH-10), other people's reports (BH-21) and a refusal (BH-54). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { LOAI_TEP_KET_QUA } from '@/features/petitions/loai-tep.def';
import { KetQuaXuLyModal } from '../components/KetQuaXuLyModal';
import { REFRESH_EVERY_MS } from '../components/useResultHistory';

const get = vi.fn();
const post = vi.fn();
vi.mock('@/lib/api', () => ({
  api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
}));
vi.mock('@/hooks/useCatalog', () => ({
  useCatalog: () => ({ options: [{ code: LOAI_TEP_KET_QUA, label: 'Kết quả từ đơn vị xử lý' }] }),
}));

const entry = (seq: number) => ({
  id: `e${seq}`,
  seq,
  content: `Báo cáo đợt ${seq}`,
  reportedAt: '2026-12-31T01:05:00.000Z',
  source: 'POPUP',
  enteredBy: { id: 'u1', name: 'Tổng hợp' },
  enteredTeam: { id: 't4', name: 'Đội 4' },
});
const refusal = (status: number) => {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError('refused', 'ERR', config, null, {
    status, statusText: '', headers: {}, config, data: { error: { code: 'X', message: 'Insufficient permissions', details: [] } },
  });
};

let history = { data: [entry(1)], total: 1, nextCursor: null as number | null };
let saveReport: () => Promise<unknown>;
let saveFile: (name: string) => Promise<unknown>;
const sent = (url: string) => post.mock.calls.filter((c) => c[0] === url);

beforeEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
  get.mockReset();
  post.mockReset();
  history = { data: [entry(1)], total: 1, nextCursor: null };
  get.mockImplementation((url: string) => Promise.resolve({ data: /results$/.test(url) ? history : { data: [] } }));
  saveReport = () =>
    Promise.resolve({ data: { data: entry(2), petition: { id: 'p1', ketQuaXuLyKhac: 'x', ketQuaBaoCaoLuc: entry(2).reportedAt, updatedAt: 'N' } } });
  saveFile = () => Promise.resolve({ data: {} });
  post.mockImplementation((url: string, body: FormData) =>
    url === '/documents' ? saveFile((body.get('file') as File).name) : saveReport(),
  );
});
afterEach(() => vi.useRealTimers());

async function open() {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const onRefused = vi.fn();
  render(
    <KetQuaXuLyModal petitionId="p1" stt="2026-1" senderName="A" canReport onClose={onClose} onSaved={onSaved} onRefused={onRefused} />,
  );
  await screen.findByText('Báo cáo đợt 1');
  return { onClose, onSaved, onRefused };
}
const type = (value: string) => fireEvent.change(screen.getByTestId('o-ket-qua-xu-ly'), { target: { value } });
const save = () => fireEvent.click(screen.getByTestId('btn-luu-ket-qua'));
function choose(...names: string[]) {
  fireEvent.click(screen.getByTestId('btn-mo-tai-len'));
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: names.map((n) => new File(['x'], n)) } });
}

describe('BH-10: files chosen but not uploaded', () => {
  it('go up with the report, titled by their own names, and the popup says both', async () => {
    const { onSaved } = await open();
    choose('Biên bản.pdf', 'Ảnh.png');
    expect(screen.getByTestId('tep-cho-tai-len')).toHaveTextContent('2 tệp đã chọn chưa được tải lên');
    type('Đã làm việc');
    save();
    await waitFor(() => expect(screen.getByTestId('da-luu-ket-qua')).toHaveTextContent('lúc 08:05 và tải lên 2 tệp'));
    expect(sent('/documents').map((c) => [(c[1] as FormData).get('title'), (c[1] as FormData).get('documentType')])).toEqual([
      ['Biên bản', LOAI_TEP_KET_QUA],
      ['Ảnh', LOAI_TEP_KET_QUA],
    ]);
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ reportedBy: 'Đội 4' }));
  });

  it('a file that fails stays chosen and is sent again alone: the report is not sent twice', async () => {
    saveFile = (name) => (name === 'hỏng.pdf' ? Promise.reject(refusal(500)) : Promise.resolve({ data: {} }));
    await open();
    choose('tốt.pdf', 'hỏng.pdf');
    type('Đã làm việc');
    save();
    expect(await screen.findByTestId('con-tep-chua-tai')).toHaveTextContent('còn 1 tệp chưa tải lên được');
    expect(screen.getByText('hỏng.pdf')).toBeInTheDocument();
    expect(screen.queryByText('tốt.pdf')).toBeNull();
    saveFile = () => Promise.resolve({ data: {} });
    fireEvent.click(screen.getByTestId('btn-tai-len'));
    await waitFor(() => expect(screen.queryByText('hỏng.pdf')).toBeNull());
    expect(sent('/petitions/p1/results')).toHaveLength(1);
    expect(sent('/documents')).toHaveLength(3);
  });

  it('a report that fails sends no file, and says the files are still there', async () => {
    saveReport = () => Promise.reject(refusal(500));
    await open();
    choose('a.pdf');
    type('x');
    save();
    expect(await screen.findByTestId('loi-ket-qua-xu-ly')).toHaveTextContent('Tệp đã chọn cũng chưa được tải lên');
    expect(sent('/documents')).toHaveLength(0);
    expect(screen.getByText('a.pdf')).toBeInTheDocument();
  });

  it('closing over them asks first', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = await open();
    choose('a.pdf');
    fireEvent.click(screen.getByTestId('btn-dong-ket-qua'));
    expect(ask).toHaveBeenCalledWith(expect.stringContaining('1 tệp đã chọn chưa được tải lên'));
    expect(onClose).not.toHaveBeenCalled();
  });
});

it('BH-21: the report of somebody else shows by itself and takes over "Mới nhất"; what is typed stays', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await open();
  type('đang gõ');
  history = { data: [entry(2), entry(1)], total: 2, nextCursor: null };
  await act(async () => vi.advanceTimersByTimeAsync(REFRESH_EVERY_MS + 100));
  expect(await screen.findByTestId('result-entry-2')).toHaveTextContent('Mới nhất');
  expect(screen.getByTestId('result-entry-1')).not.toHaveTextContent('Mới nhất');
  expect(screen.getByTestId<HTMLTextAreaElement>('o-ket-qua-xu-ly').value).toBe('đang gõ');
});

it('BH-54: a refused report tells the screen behind; a failed one does not', async () => {
  const { onRefused } = await open();
  type('x');
  saveReport = () => Promise.reject(refusal(500));
  save();
  await screen.findByTestId('loi-ket-qua-xu-ly');
  expect(onRefused).not.toHaveBeenCalled();
  saveReport = () => Promise.reject(refusal(403));
  save();
  await waitFor(() => expect(onRefused).toHaveBeenCalledTimes(1));
});
