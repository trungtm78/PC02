import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import UserManagementPage from '../UserManagementPage';

const rights = vi.hoisted(() => ({ edit: true }));
vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock('@/hooks/usePermission', () => ({
  usePermission: () => ({ canEdit: () => rights.edit, canDelete: () => true, canDispatch: true }),
}));

import { api } from '@/lib/api';
const get = vi.mocked(api.get) as unknown as ReturnType<typeof vi.fn>;

const person = (id: string) => ({
  id,
  username: `${id}.thu`,
  firstName: 'Thử',
  lastName: 'Nguyễn Văn',
  workId: 'CB01',
  phone: '',
  email: '',
  isActive: true,
  canDispatch: true,
  lastLoginAt: null,
  role: { id: 'r1', name: 'OFFICER' },
  teams: [{ teamId: 't1', teamName: 'Đội 4', isLeader: true }],
});

beforeEach(() => {
  rights.edit = true;
  get.mockReset().mockImplementation((url: string) => {
    if (url === '/admin/users') return Promise.resolve({ data: { data: [person('u1'), person('u2')], total: 2 } });
    if (url === '/admin/data-access-holders') return Promise.resolve({ data: [{ userId: 'u1', view: 3, update: 1 }] });
    if (url === '/admin/roles') return Promise.resolve({ data: [] });
    return Promise.resolve({ data: {} });
  });
});
const open = () =>
  render(
    <MemoryRouter>
      <UserManagementPage />
    </MemoryRouter>,
  );

describe('UserManagementPage: one person', () => {
  it('marks who holds access to the data of other units, and nobody else (BH-28)', async () => {
    open();
    expect(await screen.findByTestId('data-access-held-u1')).toHaveTextContent('Có quyền dữ liệu: xem 3, cập nhật 1 đơn vị');
    expect(screen.queryByTestId('data-access-held-u2')).toBeNull();
  });

  it('does not ask who holds access for somebody who may not manage accounts', async () => {
    rights.edit = false;
    open();
    await screen.findByText('@u1.thu');
    expect(get.mock.calls.map((c) => c[0])).not.toContain('/admin/data-access-holders');
  });

  it('"Xem chi tiết" shows the person, to read, and does not open the edit form (BH-45)', async () => {
    open();
    await screen.findByTestId('data-access-held-u1');
    fireEvent.click(screen.getByTestId('btn-user-detail-u1'));
    const detail = await screen.findByTestId('user-detail');
    for (const text of ['CB01', 'u1.thu', 'Cán bộ điều tra', 'Đội 4 (tổ trưởng)', 'xem 3, cập nhật 1', 'Chưa đăng nhập lần nào'])
      expect(detail).toHaveTextContent(text);
    expect(screen.queryByText('Cập nhật')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('user-detail')).toBeNull());
  });

  it('keeps the role on one line (BH-59)', async () => {
    open();
    await screen.findByText('@u1.thu');
    for (const badge of screen.getAllByText('Cán bộ điều tra')) expect(badge).toHaveClass('whitespace-nowrap');
  });
});
