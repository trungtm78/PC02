import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import ActivityLogPage from '../ActivityLogPage';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
import { api } from '@/lib/api';
const get = vi.mocked(api.get) as unknown as ReturnType<typeof vi.fn>;

const row = (n: number, more: Record<string, unknown> = {}) => ({
  id: `log-${n}`,
  action: 'USER_DATA_ACCESS_SAVED',
  subject: 'User',
  subjectId: 'cmuser0001',
  subjectName: 'Trần Thị Thử',
  names: { cmuser0001: 'Trần Thị Thử', team_doi1: 'Đội 1' },
  userId: 'u1',
  createdAt: '2026-12-30T23:06:24.000Z',
  user: { id: 'u1', lastName: 'Nguyễn Văn', firstName: `Mẫu${n}`, username: 'mau' },
  metadata: null,
  changedFields: [{ field: 'view', oldValue: [], newValue: ['team_doi1'], changeType: 'modified' }],
  ...more,
});
const TOTAL = 120;
let listed: () => Promise<unknown>;
const params = (url: string) => new URLSearchParams(url.split('?')[1]);

function serve() {
  listed = () => Promise.resolve();
  get.mockReset().mockImplementation(async (url: string) => {
    if (url === '/audit-logs/actions') return { data: ['USER_LOGIN', 'USER_DATA_ACCESS_SAVED'] };
    if (url === '/audit-logs/subjects') return { data: ['User', 'Petition'] };
    const p = params(url);
    if (p.get('limit') === '1') return { data: { data: [row(0)], total: 7 } };
    await listed();
    const offset = Number(p.get('offset'));
    const data = Array.from({ length: Math.min(50, Math.max(0, TOTAL - offset)) }, (_, i) => row(offset + i));
    return { data: { data, total: TOTAL } };
  });
}
const lastList = () => {
  const urls = get.mock.calls.map((c) => c[0] as string).filter((u) => u.startsWith('/audit-logs?') && params(u).get('limit') === '50');
  return params(urls[urls.length - 1]);
};
const open = (url = '/') => {
  const router = createMemoryRouter([{ path: '/', element: <ActivityLogPage /> }], { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
};

/** BH-29: people and units were machine codes, 50 rows were all there was, and loading looked like "nothing found". */
describe('ActivityLogPage: reading the log', () => {
  beforeEach(serve);

  it('names the person, the object and the units, and shows no id', async () => {
    open();
    fireEvent.click(await screen.findByText('Nguyễn Văn Mẫu0'));
    expect((await screen.findByTestId('changed-field-view')).textContent).toContain('Đội 1');
    expect(screen.getAllByText('Trần Thị Thử').length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/cmuser0001|team_doi1/);
  });

  it('shows the total and turns the pages', async () => {
    open();
    await screen.findByText('Nguyễn Văn Mẫu0');
    expect(screen.getByTestId('activity-log-count')).toHaveTextContent('Hiển thị 50 trên 120 bản ghi');
    fireEvent.click(screen.getByText('Sau'));
    expect(await screen.findByText('Nguyễn Văn Mẫu50')).toBeInTheDocument();
    expect(lastList().get('offset')).toBe('50');
  });

  it('says that it is loading, not that nothing was found', async () => {
    let answer!: () => void;
    listed = () => new Promise<void>((resolve) => (answer = resolve));
    open();
    expect(await screen.findAllByText('Đang tải nhật ký...')).toHaveLength(2);
    expect(screen.queryByText('Không tìm thấy bản ghi nào')).toBeNull();
    await waitFor(() => expect(answer).toBeDefined());
    answer();
    await screen.findByText('Nguyễn Văn Mẫu0');
    expect(screen.queryByText('Đang tải nhật ký...')).toBeNull();

    fireEvent.click(screen.getByText('Làm mới'));
    expect(await screen.findByText('Đang tải nhật ký...')).toBeInTheDocument();
    expect(screen.queryByText('Không tìm thấy bản ghi nào')).toBeNull();
  });

  it('filters on the server, by words, and starts again at the first page', async () => {
    const router = open('/?activityLog_page=2');
    await screen.findByText('Nguyễn Văn Mẫu50');
    fireEvent.click(screen.getByText('Bộ lọc'));
    const action = screen.getByLabelText('Thao tác');
    await waitFor(() => expect(action).toHaveTextContent('Đặt quyền dữ liệu của người dùng'));
    fireEvent.change(action, { target: { value: 'USER_DATA_ACCESS_SAVED' } });
    fireEvent.change(screen.getByLabelText('Loại đối tượng'), { target: { value: 'User' } });
    const person = screen.getByLabelText('Người thực hiện');
    fireEvent.change(person, { target: { value: 'tran thi' } });
    fireEvent.keyDown(person, { key: 'Enter' });
    await waitFor(() => expect(lastList().getAll('tk')).toEqual(['nguoiThucHien~tran thi']));
    expect(lastList().get('action')).toBe('USER_DATA_ACCESS_SAVED');
    expect(lastList().get('subject')).toBe('User');
    expect(lastList().get('offset')).toBe('0');
    expect(router.state.location.search).not.toContain('activityLog_page');
  });
});
