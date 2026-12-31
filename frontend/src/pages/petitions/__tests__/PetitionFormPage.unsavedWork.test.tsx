// BH-11, BH-13, BH-33, BH-34, BH-55: what is typed on the petition form is not lost, and what a save does is said.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, Link } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FlashMessageBar } from '@/components/shared/FlashMessageBar';
import { dismissFlash } from '@/hooks/useFlashMessage';
import { DungLaiTheoId } from '@/lib/features/dungLaiTheoId';
import { authStore, type AuthUser } from '@/stores/auth.store';

Element.prototype.scrollIntoView = vi.fn();
window.scrollTo = vi.fn() as never;

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: http, authApi: { me: vi.fn() } }));
vi.mock('@/features/document-numbers/api', () => ({
  documentNumbersApi: { draft: vi.fn().mockResolvedValue({ previewNumber: '2027-9', isDraft: true, templateId: 't' }) },
}));
vi.mock('@/features/_shared/modals/useQuickCreateDirectoryModal', () => ({
  useQuickCreateDirectoryModalSafe: () => ({ open: vi.fn() }),
}));

const ME: AuthUser = {
  id: 'u1', email: 'a@b.c', username: 'a', firstName: 'A', lastName: 'B', role: 'ADMIN', canDispatch: true,
  teams: [{ teamId: 'd1', teamName: 'Đội 1', isLeader: false }],
  primaryTeam: { teamId: 'd1', teamName: 'Đội 1' },
};
const TEAMS = [
  { id: 'root', name: 'PC02', parentId: null, wardId: null },
  { id: 'd1', name: 'Đội 1 (TT)', parentId: 'root', wardId: null },
  { id: 't7', name: 'Tổ công tác Số 7', parentId: 'root', wardId: null },
  { id: 't8', name: 'Tổ công tác Số 8', parentId: 'root', wardId: null },
];
const STORED = {
  id: 'p1', stt: '2027-5', receivedDate: '2026-12-01', senderName: 'Sender', senderAddress: 'Street 1',
  detailContent: 'Content', notes: 'old note', donViGiaiQuyet: 'Tổ công tác Số 7', huongXuLy: 'GIAO_DON',
  processingTeamId: 't7', assignedTeamId: 't7', createdTeamId: 'd1', status: 'DANG_XU_LY',
  ketQuaXuLyKhac: null, updatedAt: 'V1', quyenGhi: true,
};

let stored: Record<string, unknown>;
const conflict = () =>
  Promise.reject(
    Object.assign(new Error('409'), {
      isAxiosError: true,
      response: {
        status: 409,
        data: { error: { code: 'CONFLICT', message: 'Dữ liệu đã được chỉnh sửa bởi người dùng khác. Vui lòng tải lại trang.', details: [] } },
      },
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  dismissFlash();
  authStore.setProfile(ME);
  stored = { ...STORED };
  http.get.mockImplementation((url: string) => {
    if (url === '/petitions/p1') return Promise.resolve({ data: { success: true, data: stored } });
    if (url === '/teams/options') return Promise.resolve({ data: TEAMS });
    return Promise.resolve({ data: { success: true, data: [] } });
  });
  http.put.mockReset();
  http.put.mockImplementation(() => Promise.resolve({ data: { success: true, data: { ...stored, updatedAt: 'V3' } } }));
});
afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

async function open(at: string | { pathname: string; state: unknown }) {
  const { PetitionFormPage } = await import('../PetitionFormPage');
  const form = <DungLaiTheoId><PetitionFormPage /></DungLaiTheoId>;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[at]}>
        <FlashMessageBar />
        <Link to="/dashboard">menu</Link>
        <Routes>
          <Route path="/petitions/new" element={form} />
          <Route path="/petitions/:id/edit" element={form} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByTestId('field-senderName');
  await act(async () => {
    await new Promise((done) => setTimeout(done, 50));
  });
}
const type = (field: string, value: string) =>
  fireEvent.change(screen.getByTestId(`field-${field}`), { target: { value } });
const valueOf = (field: string) => (screen.getByTestId(`field-${field}`) as HTMLInputElement).value;
const save = () => fireEvent.click(screen.getByTestId('btn-save-top-main'));
const reload = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('BH-13: leaving a form that holds something unsaved', () => {
  it('a new form with only its defaults is left without a question', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await open('/petitions/new');
    expect(reload()).toBe(false);
    fireEvent.click(screen.getByTestId('btn-cancel-top'));
    expect(ask).not.toHaveBeenCalled();
    expect(screen.getByText('elsewhere')).toBeInTheDocument();
  });

  it.each(['/petitions/new', '/petitions/p1/edit'])('%s: typed in, the menu and a reload ask, and "no" keeps the text', async (at) => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await open(at);
    type('notes', 'typed');
    expect(reload()).toBe(true);
    fireEvent.click(screen.getByText('menu'));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(valueOf('notes')).toBe('typed');
  });

  it('a petition copied from another is unsaved from the start', async () => {
    await open('/petitions/p1/edit');
    expect(reload()).toBe(false);
    fireEvent.click(screen.getByTestId('btn-chep-don'));
    await waitFor(() => expect(screen.queryByTestId('btn-chep-don')).toBeNull());
    expect(reload()).toBe(true);
  });
});

describe('BH-11: a unit reports its result while the form is open (AC-60)', () => {
  const meanwhile = (changes: object) => {
    http.put.mockImplementationOnce(() => {
      stored = { ...stored, ...changes, updatedAt: 'V2' };
      return conflict();
    });
  };

  it('nothing is saved, what was typed stays, and it is saved over the newer version with the report kept', async () => {
    await open('/petitions/p1/edit');
    type('notes', 'my note');
    meanwhile({ ketQuaXuLyKhac: 'Reported by the unit', ketQuaBaoCaoLuc: '2026-12-31T02:00:00Z' });
    save();
    const panel = await screen.findByTestId('petition-conflict');
    expect(panel).toHaveTextContent('Reported by the unit');
    expect(valueOf('notes')).toBe('my note');
    save();
    expect(http.put).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('btn-lay-ban-moi'));
    expect(valueOf('notes')).toBe('my note');
    expect(valueOf('ketQuaXuLyKhac')).toBe('Reported by the unit');
    save();
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(2));
    expect(http.put.mock.calls[1][1]).toMatchObject({
      expectedUpdatedAt: 'V2', notes: 'my note', ketQuaXuLyKhac: 'Reported by the unit',
    });
  });

  it('a result typed on both sides: the person is told theirs becomes one more report', async () => {
    await open('/petitions/p1/edit');
    type('ketQuaXuLyKhac', 'my result');
    meanwhile({ ketQuaXuLyKhac: 'Reported by the unit' });
    save();
    expect(await screen.findByTestId('conflict-new-result')).toHaveTextContent('thành một lần báo cáo mới');
    fireEvent.click(screen.getByTestId('btn-lay-ban-moi'));
    expect(valueOf('ketQuaXuLyKhac')).toBe('my result');
  });

  it('a cell both sides changed is named with the other value', async () => {
    await open('/petitions/p1/edit');
    type('notes', 'my note');
    meanwhile({ notes: 'their note', senderEmail: 'new@b.c' });
    save();
    expect(await screen.findByTestId('conflict-both-changed')).toHaveTextContent('Ghi chú thêm (bản mới: their note)');
    fireEvent.click(screen.getByTestId('btn-lay-ban-moi'));
    expect([valueOf('notes'), valueOf('senderEmail')]).toEqual(['my note', 'new@b.c']);
  });

  it('taken away meanwhile: the person is told, and the text stays to be copied', async () => {
    await open('/petitions/p1/edit');
    type('notes', 'my note');
    http.put.mockImplementationOnce(conflict);
    http.get.mockImplementation((url: string) =>
      url === '/petitions/p1'
        ? Promise.reject(Object.assign(new Error('403'), { isAxiosError: true, response: { status: 403, data: {} } }))
        : Promise.resolve({ data: [] }),
    );
    save();
    expect(await screen.findByTestId('validation-errors')).toHaveTextContent('không còn quyền sửa');
    expect(valueOf('notes')).toBe('my note');
  });

  it('a 409 about something else keeps the words of the server', async () => {
    await open('/petitions/p1/edit');
    type('notes', 'my note');
    http.put.mockImplementationOnce(() =>
      Promise.reject(Object.assign(new Error('409'), {
        isAxiosError: true,
        response: { status: 409, data: { error: { code: 'CONFLICT', message: 'Số tiếp nhận "2027-5" đã tồn tại', details: [] } } },
      })),
    );
    save();
    expect(await screen.findByTestId('validation-errors')).toHaveTextContent('đã tồn tại');
    expect(screen.queryByTestId('petition-conflict')).toBeNull();
  });
});

describe('BH-33: what is required, wrong and saved', () => {
  it('the required cells are marked, and a missing one is said next to it', async () => {
    await open('/petitions/new');
    for (const field of ['senderName', 'senderAddress', 'detailContent', 'crimeChinhId'])
      expect(screen.getByTestId(`legacy-field-${field}`), field).toHaveTextContent('*');
    expect(screen.getByTestId('legacy-field-senderPhone')).not.toHaveTextContent('*');
    save();
    expect(screen.getByTestId('legacy-field-senderAddress')).toHaveTextContent('Địa chỉ người gửi là bắt buộc');
    expect(screen.getByTestId('loi-field-senderName')).toHaveTextContent('Tên người gửi là bắt buộc');
    expect(http.post).not.toHaveBeenCalled();
  });

  it('a birth year of 3000 is refused, at its cell', async () => {
    stored = { ...stored, senderIdNumber: '079000000001' };
    await open('/petitions/p1/edit');
    type('senderBirthYear', '3000');
    save();
    expect(screen.getByTestId('legacy-field-senderBirthYear')).toHaveTextContent('Năm sinh không hợp lệ');
    expect(http.put).not.toHaveBeenCalled();
  });

  it('an old record keeps an odd birth year while another cell is saved, and the save is said', async () => {
    stored = { ...stored, senderBirthYear: '1980 và 1985' };
    await open('/petitions/p1/edit');
    type('notes', 'my note');
    save();
    expect(await screen.findByTestId('flash-message')).toHaveTextContent('Đã cập nhật đơn 27-5.');
    expect(screen.getByText('elsewhere')).toBeInTheDocument();
  });
});

describe('BH-34, BH-55: what a save will do is said truly', () => {
  it('a new petition stays "Mới tiếp nhận" whatever the direction', async () => {
    await open('/petitions/new');
    fireEvent.click(screen.getByTestId('field-huongXuLy-GIAO_DON'));
    expect(screen.getByTestId('trang-thai-sau-khi-luu')).toHaveTextContent('Mới tiếp nhận');
    expect(screen.getByTestId('section-noi-dung-phieu-de-xuat')).not.toHaveTextContent('"Đang xử lý"');
  });

  it('an edit names the new status only when the direction changes, and the unit that loses the petition', async () => {
    await open('/petitions/p1/edit');
    expect(screen.getByTestId('trang-thai-sau-khi-luu')).toHaveTextContent('không đổi');
    expect(screen.queryByTestId('don-vi-mat-quyen-xem')).toBeNull();
    fireEvent.click(screen.getByTestId('field-huongXuLy-CHUYEN_DON'));
    expect(screen.getByTestId('trang-thai-sau-khi-luu')).toHaveTextContent('Đã chuyển đơn vị');
    expect(await screen.findByTestId('don-vi-mat-quyen-xem')).toHaveTextContent('Tổ công tác Số 7 sẽ không còn thấy đơn này');
  });
});

describe('BH-36: the conversion', () => {
  it('offers what the petition knows, and waits for unsaved changes to be saved', async () => {
    stored = { ...stored, crimeChinh: { id: 'c1', name: 'Theft' }, suspectedPerson: 'Suspect' };
    await open('/petitions/p1/edit');
    fireEvent.click(screen.getByTestId('btn-convert-petition'));
    fireEvent.click(screen.getByTestId('convert-option-case'));
    expect(screen.getByTestId('convert-case-crime')).toHaveValue('Theft');
    expect(screen.getByTestId('convert-case-suspect')).toHaveValue('Suspect');
    fireEvent.click(screen.getByTestId('convert-modal-close'));
    type('notes', 'my note');
    fireEvent.click(screen.getByTestId('btn-convert-petition'));
    expect(screen.queryByTestId('convert-modal')).toBeNull();
    expect(screen.getByTestId('validation-errors')).toHaveTextContent('chưa lưu');
  });
});
