/** What the petition list offers on each row, by the server's answer on that row (SPEC S-01, AC-09, AC-13, AC-22, AC-24). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import { writeResultDraft } from '@/features/petitions/resultDraft';
import { authStore, type AuthUser } from '@/stores/auth.store';
import { CompositeModalProvider } from '@/features/_shared/modals/CompositeModalProvider';
import { DeleteResourceModalProvider } from '@/features/_shared/modals/DeleteResourceModalProvider';
import { datLaiCauHinhGiaoDienChoCaKiem } from '@/hooks/useCauHinhGiaoDien';
import { petitionsListPath } from '@/features/petitions/petitionsListPath';
import { PetitionListPageShell } from '../PetitionListPageShell';

const get = vi.fn();
const post = vi.fn();
let layout: Record<string, unknown> = {};
vi.mock('@/lib/api', () => ({
  api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
  userTableLayoutsApi: { list: () => Promise.resolve({ data: layout }), luu: vi.fn(), datLai: vi.fn() },
}));

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  stt: `2026-${id}`,
  receivedDate: '2026-12-30T00:00:00Z',
  createdAt: '2026-12-30T00:00:00Z',
  senderName: `Người gửi ${id}`,
  status: 'DANG_XU_LY',
  updatedAt: 'OLD',
  ketQuaXuLyKhac: `Kết quả ${id}`,
  ketQuaBaoCaoLuc: null,
  ...over,
});
const OWN = row('own', { quyenGhi: true, quyenNhapKetQua: true });
const GIVEN = row('given', { quyenGhi: false, quyenNhapKetQua: true, ketQuaXuLyKhac: null });
// 17:30 UTC on the 30th = 00:30 on the 31st in Vietnam.
const SEEN = row('seen', { quyenGhi: false, quyenNhapKetQua: false, ketQuaBaoCaoLuc: '2026-12-30T17:30:00.000Z' });

const person = (over: Partial<AuthUser> = {}): AuthUser => ({
  id: 'u1',
  email: 'a@b.c',
  username: 'doi4.canbo',
  role: 'OFFICER',
  canDispatch: false,
  teams: [],
  primaryTeam: null,
  permissions: ['read:Petition', 'write:Petition', 'edit:Petition', 'delete:Petition'],
  ...over,
});

let list: () => Promise<unknown>;
const answers = (rows: unknown[]) => () => Promise.resolve({ data: { data: rows, total: rows.length } });

function open(url = '/petitions') {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <CompositeModalProvider>
          <DeleteResourceModalProvider>
            <Routes>
              <Route path="/petitions" element={<PetitionListPageShell />} />
              <Route path="*" element={<div>elsewhere</div>} />
            </Routes>
          </DeleteResourceModalProvider>
        </CompositeModalProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const rowOf = async (id: string) => within((await screen.findByText(`Người gửi ${id}`)).closest('tr')!);
const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent?.trim() ?? '');

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  layout = {};
  datLaiCauHinhGiaoDienChoCaKiem();
  authStore.setProfile(person());
  list = answers([OWN, GIVEN, SEEN]);
  post.mockReset();
  get.mockReset().mockImplementation((url: string) => {
    if (url === '/petitions') return list();
    if (url === '/petitions/stats') return Promise.resolve({ data: { total: 3, byStatus: {}, byGroup: {} } });
    if (/\/results$/.test(url)) return Promise.resolve({ data: { data: [], total: 0, nextCursor: null } });
    return Promise.resolve({ data: { data: [] } });
  });
});

describe('petition list: the buttons of each row', () => {
  it('own petition: edit, delete, report; given one: only report; seen one: only the history', async () => {
    open();
    const own = await rowOf('own');
    expect(own.getByTestId('btn-edit-own')).toBeInTheDocument();
    expect(own.getByTestId('btn-delete-own')).toBeInTheDocument();
    expect(own.getByTestId('o-ket-qua-own')).toBeInTheDocument();

    const given = await rowOf('given');
    expect(given.getByTestId('btn-view-given')).toBeInTheDocument();
    expect(given.getByTestId('btn-print-given')).toBeInTheDocument();
    expect(given.queryByTestId('btn-edit-given')).toBeNull();
    expect(given.queryByTestId('btn-delete-given')).toBeNull();
    expect(given.getByTestId('o-ket-qua-given')).toHaveTextContent('Nhập kết quả');

    const seen = await rowOf('seen');
    expect(seen.queryByTestId('btn-edit-seen')).toBeNull();
    expect(seen.queryByTestId('o-ket-qua-seen')).toBeNull();
    expect(seen.getByText('Kết quả seen')).toBeInTheDocument();
    fireEvent.click(seen.getByTestId('lich-su-ket-qua-seen'));
    expect(await screen.findByTestId('modal-ket-qua-xu-ly')).toBeInTheDocument();
    expect(screen.queryByTestId('o-ket-qua-xu-ly')).toBeNull();
  });

  it('the permission of the role still counts: the flag alone gives no edit button', async () => {
    authStore.setProfile(person({ permissions: ['read:Petition', 'reportResult:Petition'] }));
    open();
    const own = await rowOf('own');
    expect(own.queryByTestId('btn-edit-own')).toBeNull();
    expect(own.queryByTestId('btn-delete-own')).toBeNull();
    expect(own.getByTestId('o-ket-qua-own')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tạo mới/ })).toBeNull();
  });

  it('deleting follows its own answer: a petition that may be edited but not deleted, and the other way round', async () => {
    list = answers([
      row('keep', { quyenGhi: true, quyenXoa: false, quyenNhapKetQua: true }),
      row('drop', { quyenGhi: false, quyenXoa: true, quyenNhapKetQua: true }),
    ]);
    open();
    const keep = await rowOf('keep');
    expect(keep.getByTestId('btn-edit-keep')).toBeInTheDocument();
    expect(keep.queryByTestId('btn-delete-keep')).toBeNull();
    const drop = await rowOf('drop');
    expect(drop.queryByTestId('btn-edit-drop')).toBeNull();
    expect(drop.getByTestId('btn-delete-drop')).toBeInTheDocument();
  });

  it('deleting several: offered for own petitions, withdrawn with the reason once another is among them', async () => {
    open();
    const pick = async (id: string) => fireEvent.click((await rowOf(id)).getByRole('checkbox'));
    await pick('own');
    // The rows have a button of that name too: this is the one of the bar.
    const bar = () => within(screen.getByText(/Đã chọn/).closest('[role="status"]') as HTMLElement);
    expect(bar().getByRole('button', { name: 'Xóa' })).toBeInTheDocument();
    await pick('given');
    expect(bar().queryByRole('button', { name: 'Xóa' })).toBeNull();
    expect(screen.getByTestId('bulk-note')).toHaveTextContent('1 đơn đã chọn bạn không được xoá');
    expect(bar().getByRole('button', { name: 'Xuất Excel' })).toBeInTheDocument();
  });
});

describe('petition list: "Thời điểm báo cáo"', () => {
  it('stands right after the result, in Vietnam time, with a dash when the moment is unknown', async () => {
    open();
    const seen = await rowOf('seen');
    expect(seen.getByText('31/12/2026 00:30')).toBeInTheDocument();
    const at = headers().indexOf('Thời điểm báo cáo');
    expect(headers()[at - 1]).toBe('Kết quả xử lý, giải quyết khác');
    expect((await rowOf('own')).getAllByRole('cell')[at]).toHaveTextContent('—');
  });

  it('is there for a person whose saved layout is older than the column', async () => {
    const old = [
      'ketQuaXuLyKhac', 'ngayDeXuat', 'loaiThongTin', 'nguonDon', 'senderName', 'detailContent', 'donViGiaiQuyet',
      'enteredBy', 'status',
    ];
    layout = { petitions: Object.fromEntries(old.map((key, position) => [key, { position }])) };
    open();
    await rowOf('own');
    await waitFor(() => expect(headers().indexOf('Kết quả xử lý, giải quyết khác')).toBeLessThan(headers().indexOf('Ngày đề xuất')));
    expect(headers()[headers().indexOf('Kết quả xử lý, giải quyết khác') + 1]).toBe('Thời điểm báo cáo');
  });

  it('a saved report changes its row at once, without asking for the list again', async () => {
    post.mockResolvedValue({
      data: {
        data: { id: 'e1', seq: 1, content: 'Đã làm việc', reportedAt: '2026-12-31T01:05:00.000Z', source: 'POPUP', enteredBy: null, enteredTeam: null },
        petition: { id: 'given', ketQuaXuLyKhac: 'Đã làm việc', ketQuaBaoCaoLuc: '2026-12-31T01:05:00.000Z', updatedAt: 'NEW' },
      },
    });
    open();
    fireEvent.click((await rowOf('given')).getByTestId('o-ket-qua-given'));
    await screen.findByText('Chưa có lần báo cáo nào');
    const asked = () => get.mock.calls.filter(([url]) => url === '/petitions').length;
    const before = asked();
    fireEvent.change(screen.getByTestId('o-ket-qua-xu-ly'), { target: { value: 'Đã làm việc' } });
    fireEvent.click(screen.getByTestId('btn-luu-ket-qua'));
    await screen.findByTestId('da-luu-ket-qua');
    const given = await rowOf('given');
    expect(given.getByText('Đã làm việc')).toBeInTheDocument();
    expect(given.getByText('31/12/2026 08:05')).toBeInTheDocument();
    expect(asked()).toBe(before);
  });
});

it('a list asked for before the report was saved does not put the old row back', async () => {
  const before = { ...GIVEN, updatedAt: '2026-12-31T01:00:00.000Z' };
  list = answers([before]);
  post.mockResolvedValue({
    data: {
      data: { id: 'e1', seq: 1, content: 'Đã làm việc', reportedAt: '2026-12-31T01:05:00.000Z', source: 'POPUP', enteredBy: null, enteredTeam: null },
      petition: { id: 'given', ketQuaXuLyKhac: 'Đã làm việc', ketQuaBaoCaoLuc: '2026-12-31T01:05:00.000Z', updatedAt: '2026-12-31T01:05:00.000Z' },
    },
  });
  open();
  fireEvent.click((await rowOf('given')).getByTestId('o-ket-qua-given'));
  await screen.findByText('Chưa có lần báo cáo nào');
  let settle: (v: unknown) => void = () => {};
  list = () => new Promise((r) => (settle = r));
  // A sort asks for the list again; its answer was read before the save.
  fireEvent.click(within(screen.getByRole('columnheader', { name: /Thời điểm báo cáo/ })).getByRole('button', { name: /Thời điểm báo cáo/ }));
  fireEvent.change(screen.getByTestId('o-ket-qua-xu-ly'), { target: { value: 'Đã làm việc' } });
  fireEvent.click(screen.getByTestId('btn-luu-ket-qua'));
  await screen.findByTestId('da-luu-ket-qua');
  await act(async () => settle({ data: { data: [before], total: 1 } }));
  expect((await rowOf('given')).getByText('Đã làm việc')).toBeInTheDocument();
});

describe('petition list: nothing to show', () => {
  it('a unit without petitions, a filter that finds none and a failed load say three different things', async () => {
    list = answers([]);
    const first = open();
    expect(await screen.findByText('Chưa có đơn thư nào được giao cho đơn vị của bạn')).toBeInTheDocument();
    first.unmount();

    const second = open('/petitions?petitions_status=DANG_XU_LY');
    expect(await screen.findByText('Không có kết quả phù hợp bộ lọc')).toBeInTheDocument();
    second.unmount();

    list = () => Promise.reject(new Error('down'));
    open();
    expect(await screen.findByTestId('list-page-shell-table-error')).toBeInTheDocument();
    list = answers([OWN]);
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await rowOf('own')).toBeTruthy();
  });

  it('an administrator is told there is no petition at all', async () => {
    authStore.setProfile(person({ role: 'ADMIN' }));
    list = answers([]);
    open();
    expect(await screen.findByText('Chưa có đơn thư nào')).toBeInTheDocument();
  });
});

it('remembers its filters for the way back from a petition', async () => {
  open('/petitions?petitions_status=DANG_XU_LY&petitions_page=1');
  await rowOf('own');
  expect(petitionsListPath()).toBe('/petitions?petitions_status=DANG_XU_LY&petitions_page=1');
  // Another person signing in on this tab after the session expired starts from the plain list.
  authStore.setProfile(person({ id: 'u2' }));
  expect(petitionsListPath()).toBe('/petitions');
});

describe('petition list: what the trial of 31/12/2026 found', () => {
  const unit = (...more: string[]) => person({ permissions: ['read:Petition', 'edit:Petition', 'reportResult:Petition', ...more] });
  const paramsOf = (url: string) => (get.mock.calls.filter(([u]) => u === url).at(-1)?.[1] as { params: Record<string, unknown> }).params;

  it('BH-19: a click opens a petition the person can only read; one they can edit keeps the setting of the screen', async () => {
    open();
    const own = (await screen.findByText('Người gửi own')).closest('tr')!;
    expect(own.className).not.toContain('cursor-pointer');
    fireEvent.click(screen.getByText('Người gửi own'));
    expect(screen.queryByText('elsewhere')).toBeNull();
    expect(screen.getByText('Người gửi given').closest('tr')!.className).toContain('cursor-pointer');
    fireEvent.click(screen.getByText('Người gửi given'));
    expect(await screen.findByText('elsewhere')).toBeInTheDocument();
  });

  it('BH-22: a unit has its result columns before the summary and a report button in the pinned column', async () => {
    authStore.setProfile(unit());
    open();
    fireEvent.click((await rowOf('given')).getByTestId('btn-report-given'));
    expect(await screen.findByTestId('o-ket-qua-xu-ly')).toBeInTheDocument();
    const at = headers().indexOf('Kết quả xử lý, giải quyết khác');
    expect(headers()[at + 1]).toBe('Thời điểm báo cáo');
    expect(at).toBeLessThan(headers().indexOf('Tóm tắt nội dung'));
    expect((await rowOf('own')).queryByTestId('btn-report-own')).toBeNull();
    expect((await rowOf('seen')).queryByTestId('btn-report-seen')).toBeNull();
  });

  it('BH-22: everybody else, and a unit that arranged its columns, keep their order', async () => {
    const first = open();
    await rowOf('own');
    expect(headers().indexOf('Kết quả xử lý, giải quyết khác')).toBeGreaterThan(headers().indexOf('Tóm tắt nội dung'));
    first.unmount();
    authStore.setProfile(unit());
    layout = {
      petitions: Object.fromEntries(
        ['ngayDeXuat', 'loaiThongTin', 'nguonDon', 'senderName', 'detailContent', 'donViGiaiQuyet', 'ketQuaXuLyKhac', 'ketQuaBaoCaoLuc', 'enteredBy', 'status']
          .map((key, position) => [key, { position }]),
      ),
    };
    open();
    await rowOf('own');
    await waitFor(() =>
      expect(headers().indexOf('Kết quả xử lý, giải quyết khác')).toBeGreaterThan(headers().indexOf('Tóm tắt nội dung')),
    );
  });

  it('BH-23: "Chưa báo cáo" and the period of the report reach the list, the cards and nothing else', async () => {
    open('/petitions?petitions_reported=NO&petitions_tinh_theo=THOI_DIEM_BAO_CAO');
    await rowOf('own');
    for (const url of ['/petitions', '/petitions/stats'])
      expect(paramsOf(url)).toMatchObject({ reported: 'NO', thongKeTruongNgay: 'THOI_DIEM_BAO_CAO' });
  });

  it('BH-24: the unit of the latest report stands under its time', async () => {
    list = answers([{ ...SEEN, reportedBy: 'Tổ công tác Số 7' }]);
    open();
    expect((await rowOf('seen')).getByTestId('nguoi-bao-cao-seen')).toHaveTextContent('Tổ công tác Số 7');
  });

  it('BH-26: a petition with text typed and never saved carries a mark, gone once it is discarded', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    writeResultDraft('given', { text: 'dở dang', attempt: null });
    open();
    expect((await rowOf('given')).getByTestId('ban-nhap-ket-qua-given')).toBeInTheDocument();
    expect((await rowOf('own')).queryByTestId('ban-nhap-ket-qua-own')).toBeNull();
    fireEvent.click((await rowOf('given')).getByTestId('o-ket-qua-given'));
    fireEvent.click(await screen.findByTestId('btn-dong-ket-qua'));
    await waitFor(() => expect(screen.queryByTestId('ban-nhap-ket-qua-given')).toBeNull());
  });

  it('BH-38: the export of every field is offered only to whoever holds it', async () => {
    const first = open();
    await rowOf('own');
    expect(screen.getByTestId('btn-xuat-excel-theo-bo-loc').closest('[inert]')).toBeNull();
    expect(screen.queryByTestId('btn-xuat-day-du')).toBeNull();
    first.unmount();
    authStore.setProfile(unit('export_full:Petition'));
    open();
    await rowOf('own');
    expect(screen.getByTestId('btn-xuat-day-du')).toBeInTheDocument();
  });

  it('BH-54: after a refusal the list is read again', async () => {
    post.mockRejectedValue(new AxiosError('no', 'ERR', undefined, null, { status: 403, data: {} } as never));
    open();
    fireEvent.click((await rowOf('given')).getByTestId('o-ket-qua-given'));
    fireEvent.change(await screen.findByTestId('o-ket-qua-xu-ly'), { target: { value: 'x' } });
    list = answers([{ ...GIVEN, quyenNhapKetQua: false }]);
    fireEvent.click(screen.getByTestId('btn-luu-ket-qua'));
    await waitFor(() => expect(screen.queryByTestId('o-ket-qua-given')).toBeNull());
    expect(screen.getByTestId<HTMLTextAreaElement>('o-ket-qua-xu-ly').value).toBe('x');
  });

  it('BH-57: a period that ends before it starts is not applied nor exported, and no empty list of people is offered', async () => {
    open();
    await rowOf('own');
    await waitFor(() => expect(screen.queryByTestId('filter-can-bo-nhap')).toBeNull());
    fireEvent.change(screen.getByTestId('filter-from-date'), { target: { value: '2026-12-31' } });
    fireEvent.change(screen.getByTestId('filter-to-date'), { target: { value: '2026-12-01' } });
    expect(screen.getByTestId('filter-problem')).toHaveTextContent('Từ ngày phải trước');
    expect(screen.getByTestId('btn-apply-filters')).toBeDisabled();
    expect(screen.getByTestId('btn-xuat-excel-theo-bo-loc')).toBeDisabled();
    fireEvent.change(screen.getByTestId('filter-to-date'), { target: { value: '2026-12-31' } });
    expect(screen.getByTestId('btn-apply-filters')).toBeEnabled();
  });

  it('R6: a refused bulk delete names the petitions concerned and keeps the selection', async () => {
    list = answers([OWN]);
    post.mockRejectedValue(
      new AxiosError('no', 'ERR', undefined, null, {
        status: 403,
        data: { error: { code: 'PETITION_BULK_DELETE_FORBIDDEN', message: 'x', details: [{ id: 'own', stt: '2026-11973' }, { id: 'z', stt: null }] } },
      } as never),
    );
    open();
    fireEvent.click((await rowOf('own')).getByRole('checkbox'));
    const bar = within(screen.getByText(/Đã chọn/).closest('[role="status"]') as HTMLElement);
    fireEvent.click(bar.getByRole('button', { name: 'Xóa' }));
    fireEvent.change(await screen.findByPlaceholderText(/Phân công lại/), { target: { value: 'nhập nhầm hồ sơ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    const banner = await screen.findByTestId('petitions-bulk-banner');
    expect(banner).toHaveTextContent('đơn 26-11973 và 1 đơn ngoài phạm vi');
    expect(screen.getByText(/Đã chọn/)).toBeInTheDocument();
  });
});
