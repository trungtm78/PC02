import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import UserManagementPage from '../UserManagementPage';
import { USERS_PER_PAGE, USERS_PER_REQUEST } from '../thamSoDanhSachNguoiDung';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock('@/hooks/usePermission', () => ({
  usePermission: () => ({ canEdit: () => true, canDelete: () => true, canDispatch: true }),
}));
const downloadCsv = vi.fn();
vi.mock('@/lib/csv', () => ({ downloadCsv: (...args: unknown[]) => downloadCsv(...args) }));

import { api } from '@/lib/api';
const m = vi.mocked(api) as unknown as Record<'get' | 'patch', ReturnType<typeof vi.fn>>;

type Params = { limit: number; offset: number; roleId?: string };
let everybody: { id: string; username: string; workId?: string }[];

/** The server as it is: at most what is asked for, 20 when nothing is said. */
function serve() {
  m.get.mockImplementation((url: string, options?: { params?: Partial<Params> }) => {
    if (url === '/admin/users') {
      const { limit = 20, offset = 0 } = options?.params ?? {};
      return Promise.resolve({ data: { data: everybody.slice(offset, offset + limit), total: everybody.length } });
    }
    if (url === '/admin/roles') return Promise.resolve({ data: [{ id: 'r1', name: 'OFFICER' }] });
    return Promise.resolve({ data: { data: [] } });
  });
}
const asked = () =>
  m.get.mock.calls.filter((c) => c[0] === '/admin/users').map((c) => (c[1] as { params: Params }).params);
const lastAsked = () => asked()[asked().length - 1];

function open(url = '/') {
  const router = createMemoryRouter([{ path: '/', element: <UserManagementPage /> }], { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
}
const pageNumber = () => screen.getByTestId('list-page-shell-pagination-current').textContent;
const next = () => fireEvent.click(screen.getByText('Sau'));

/** The list of 341 people showed the 20 newest and nothing said there were more. */
describe('UserManagementPage: every person can be reached', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    everybody = Array.from({ length: 341 }, (_, i) => ({ id: `u${i}`, username: `user.${i}`, workId: `CB${i}` }));
    serve();
  });

  it('says how many there are and turns the pages', async () => {
    open();
    expect(await screen.findByText('user.0')).toBeInTheDocument();
    expect(screen.getByTestId('users-total')).toHaveTextContent('341 người dùng');
    expect(pageNumber()).toBe('Trang 1 / 7');
    next();
    expect(await screen.findByText(`user.${USERS_PER_PAGE}`)).toBeInTheDocument();
    expect(screen.queryByText('user.0')).toBeNull();
    expect(lastAsked()).toMatchObject({ limit: USERS_PER_PAGE, offset: USERS_PER_PAGE });
  });

  it('stays on the page while somebody on it is edited', async () => {
    open('/?users_page=3');
    fireEvent.click(await screen.findByText('user.100'));
    const save = await screen.findByText('Cập nhật');
    m.patch.mockResolvedValue({ data: {} });
    const before = asked().length;
    fireEvent.click(save);
    await waitFor(() => expect(asked().length).toBeGreaterThan(before));
    expect(lastAsked().offset).toBe(2 * USERS_PER_PAGE);
    expect(await screen.findByText('user.100')).toBeInTheDocument();
    expect(pageNumber()).toBe('Trang 3 / 7');
  });

  it('goes back to the first page when a filter changes', async () => {
    const router = open('/?users_page=3');
    await screen.findByText('user.100');
    fireEvent.change(await screen.findByDisplayValue('Tất cả trạng thái'), { target: { value: 'active' } });
    await waitFor(() => expect(lastAsked()).toMatchObject({ status: 'active', offset: 0 }));
    expect(router.state.location.search).not.toContain('users_page');
  });

  it('shows the last page when the one asked for is no longer there', async () => {
    open('/?users_page=40');
    expect(await screen.findByText('user.340')).toBeInTheDocument();
    expect(pageNumber()).toBe('Trang 7 / 7');
  });

  it('exports everybody the filters let through, not the page', async () => {
    everybody = Array.from({ length: USERS_PER_REQUEST + 3 }, (_, i) => ({ id: `u${i}`, username: `user.${i}` }));
    open();
    await screen.findByText('user.0');
    fireEvent.click(within(screen.getByTestId('user-management-page')).getByTestId('btn-export-users'));
    await waitFor(() => expect(downloadCsv).toHaveBeenCalledTimes(1));
    expect(downloadCsv.mock.calls[0][0]).toHaveLength(USERS_PER_REQUEST + 3);
  });
});
