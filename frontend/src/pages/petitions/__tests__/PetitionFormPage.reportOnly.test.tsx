/** The petition form for who may only report or only look, and the result cell (SPEC S-03, AC-09, AC-17, AC-18, AC-22). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { authStore } from '@/stores/auth.store';
import { rememberPetitionsList } from '@/features/petitions/petitionsListPath';
import { PetitionFormPage } from '../PetitionFormPage';

Element.prototype.scrollIntoView = vi.fn();

const get = vi.fn();
const post = vi.fn();
const put = vi.fn();
vi.mock('@/lib/api', () => ({
  api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a), put: (...a: unknown[]) => put(...a) },
  authApi: { me: vi.fn() },
}));

const refusal = (status: number, code = 'X') =>
  new AxiosError('refused', 'ERR', { headers: new AxiosHeaders() }, null, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { success: false, code, error: { code, message: code, details: [] } },
  });

let petition: Record<string, unknown>;
let read: () => Promise<unknown>;

function Where() {
  const { pathname, search } = useLocation();
  return <div data-testid="where">{pathname + search}</div>;
}

async function open(mode: 'xem' | 'sua' = 'xem') {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/petitions/p1']}>
        <Where />
        <Routes>
          <Route path="/petitions/:id" element={<PetitionFormPage cheDo={mode} />} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const cell = () => screen.getByTestId<HTMLTextAreaElement>('field-ketQuaXuLyKhac');

beforeEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
  petition = {
    id: 'p1', stt: '2026-7', receivedDate: '2026-12-01', senderName: 'Nguyễn Văn A', senderIsAnonymous: true,
    detailContent: 'Nội dung', donViGiaiQuyet: 'Đội 4', ketQuaXuLyKhac: 'Kết quả cũ',
    ketQuaBaoCaoLuc: '2026-12-31T01:05:00.000Z', updatedAt: 'OLD', quyenGhi: true, quyenNhapKetQua: true,
  };
  read = () => Promise.resolve({ data: { success: true, data: petition } });
  [post, put].forEach((m) => m.mockReset());
  get.mockReset().mockImplementation((url: string) => {
    if (url === '/petitions/p1') return read();
    if (url === '/petitions/p1/results') return Promise.resolve({ data: { data: [], total: 0, nextCursor: null } });
    if (url === '/teams/options') return Promise.resolve({ data: [{ name: 'Đội 4', parentId: 'root', wardId: null }] });
    return Promise.resolve({ data: { data: [] } });
  });
  authStore.setProfile({
    id: 'u1', email: 'a@b.c', username: 'a', role: 'OFFICER', canDispatch: false, teams: [], primaryTeam: null,
    permissions: ['read:Petition', 'edit:Petition', 'write:Petition'],
  });
});

describe('petition form: who may not edit it', () => {
  it('a petition given to the unit: the sentence, "Nhập kết quả", and the saved result back in the form', async () => {
    petition = { ...petition, quyenGhi: false };
    await open();
    expect(await screen.findByTestId('bang-chi-xem')).toHaveTextContent('Đơn được giao cho đơn vị: chỉ nhập được Kết quả xử lý');
    expect(cell().readOnly).toBe(true);
    expect(screen.queryByTestId('btn-sua-don')).toBeNull();
    fireEvent.click(screen.getByTestId('btn-nhap-ket-qua'));
    post.mockResolvedValue({
      data: {
        data: { id: 'e2', seq: 2, content: 'Mới', reportedAt: '2026-12-31T03:00:00.000Z', source: 'POPUP', enteredBy: null, enteredTeam: null },
        petition: { id: 'p1', ketQuaXuLyKhac: 'Mới', ketQuaBaoCaoLuc: '2026-12-31T03:00:00.000Z', updatedAt: 'NEW' },
      },
    });
    fireEvent.change(await screen.findByTestId('o-ket-qua-xu-ly'), { target: { value: 'Mới' } });
    fireEvent.click(screen.getByTestId('btn-luu-ket-qua'));
    await waitFor(() => expect(cell().value).toBe('Mới'));
    expect(screen.getByTestId('bao-cao-gan-nhat')).toHaveTextContent('Báo cáo gần nhất: 31/12/2026 10:00');
  });

  it('one that may only be seen: the sentence and the history, no way to report', async () => {
    petition = { ...petition, quyenGhi: false, quyenNhapKetQua: false };
    await open();
    expect(await screen.findByTestId('bang-chi-xem')).toHaveTextContent('Bạn chỉ được xem đơn này');
    expect(screen.queryByTestId('btn-nhap-ket-qua')).toBeNull();
    fireEvent.click(screen.getByTestId('lien-ket-lich-su-ket-qua'));
    expect(await screen.findByTestId('modal-ket-qua-xu-ly')).toBeInTheDocument();
    expect(screen.queryByTestId('o-ket-qua-xu-ly')).toBeNull();
  });

  it('going back asks nothing and finds the list with its filters', async () => {
    const ask = vi.spyOn(window, 'confirm');
    rememberPetitionsList('?petitions_status=DANG_XU_LY');
    petition = { ...petition, quyenGhi: false };
    await open();
    fireEvent.click(await screen.findByTestId('btn-cancel-top'));
    expect(screen.getByTestId('where')).toHaveTextContent('/petitions?petitions_status=DANG_XU_LY');
    expect(ask).not.toHaveBeenCalled();
  });

  it.each([
    [403, 'petition-load-forbidden'],
    [404, 'petition-load-missing'],
    [500, 'petition-load-failed'],
  ])('a petition that answers %i is explained, never shown as an empty form', async (status, testId) => {
    read = () => Promise.reject(refusal(status));
    await open('sua');
    expect(await screen.findByTestId(testId)).toBeInTheDocument();
    expect(screen.queryByTestId('petition-form-page')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Về danh sách đơn thư' }));
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/petitions$/);
  });
});

describe('petition form: the result cell of who may edit', () => {
  it('says who will see the petition, and when the latest report was', async () => {
    await open('sua');
    expect(await screen.findByTestId('bao-cao-gan-nhat')).toHaveTextContent('Báo cáo gần nhất: 31/12/2026 08:05');
    expect(await screen.findByTestId('he-qua-don-vi-xu-ly')).toHaveTextContent('Đội 4 sẽ thấy đơn này');
    // The cell is the input here: the popup has none.
    fireEvent.click(screen.getByTestId('lien-ket-lich-su-ket-qua'));
    await screen.findByTestId('modal-ket-qua-xu-ly');
    expect(screen.queryByTestId('o-ket-qua-xu-ly')).toBeNull();
  });

  it.each([
    [{ ketQuaBaoCaoLuc: null }, 'Báo cáo gần nhất: dữ liệu cũ, không rõ thời điểm'],
    [{ ketQuaBaoCaoLuc: null, ketQuaXuLyKhac: null }, 'Chưa có lần báo cáo nào'],
  ])('%o: %s', async (over, words) => {
    petition = { ...petition, ...over };
    await open('sua');
    expect(await screen.findByTestId('bao-cao-gan-nhat')).toHaveTextContent(words);
  });

  it('counts the result, and a CHANGED one over 5,000 is stopped at the cell before anything is sent', async () => {
    await open('sua');
    await screen.findByTestId('bao-cao-gan-nhat');
    fireEvent.change(cell(), { target: { value: 'a'.repeat(5001) } });
    expect(screen.getByTestId('dem-ky-tu-field-ketQuaXuLyKhac')).toHaveTextContent('5.001/5.000');
    fireEvent.click(screen.getByTestId('btn-save-top-main'));
    expect(await screen.findByTestId('loi-field-ketQuaXuLyKhac')).toHaveTextContent(/5\.000 ký tự/);
    expect(put).not.toHaveBeenCalled();
    put.mockResolvedValue({ data: { success: true, data: { updatedAt: 'NEW' } } });
    fireEvent.change(cell(), { target: { value: 'a'.repeat(5000) } });
    fireEvent.click(screen.getByTestId('btn-save-top-main'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  });

  it('an old result longer than the limit, left alone, does not stop the save', async () => {
    petition = { ...petition, ketQuaXuLyKhac: 'b'.repeat(6000) };
    put.mockResolvedValue({ data: { success: true, data: { updatedAt: 'NEW' } } });
    await open('sua');
    await screen.findByTestId('bao-cao-gan-nhat');
    fireEvent.click(screen.getByTestId('btn-save-top-main'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][1].ketQuaXuLyKhac).toHaveLength(6000);
  });

  it('the server\'s own refusal of the length is shown at the cell', async () => {
    put.mockRejectedValue(refusal(400, 'PETITION_RESULT_TOO_LONG'));
    await open('sua');
    await screen.findByTestId('bao-cao-gan-nhat');
    fireEvent.change(cell(), { target: { value: 'x' } });
    fireEvent.click(screen.getByTestId('btn-save-top-main'));
    expect(await screen.findByTestId('loi-field-ketQuaXuLyKhac')).toHaveTextContent(/5\.000 ký tự/);
  });

  it('clearing a reported result is refused at the cell, with the way to do it, and nothing typed is lost', async () => {
    put.mockRejectedValue(refusal(400, 'PETITION_RESULT_CANNOT_BE_CLEARED'));
    await open('sua');
    await screen.findByTestId('bao-cao-gan-nhat');
    fireEvent.change(screen.getByTestId('field-detailContent'), { target: { value: 'Nội dung vừa sửa' } });
    fireEvent.change(cell(), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('btn-save-top-main'));
    expect(await screen.findByTestId('loi-field-ketQuaXuLyKhac')).toHaveTextContent(/nhập nội dung đính chính/);
    expect(screen.getByTestId<HTMLTextAreaElement>('field-detailContent').value).toBe('Nội dung vừa sửa');
    expect(screen.getByTestId('where')).toHaveTextContent('/petitions/p1');
    fireEvent.change(cell(), { target: { value: 'Đính chính' } });
    expect(screen.queryByTestId('loi-field-ketQuaXuLyKhac')).toBeNull();
  });
});
