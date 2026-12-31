import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ScreenAccess } from '../ScreenAccess';

const held = vi.hoisted(() => ({ permissions: null as string[] | null, userRole: 'OFFICER' }));
vi.mock('@/hooks/usePermission', () => ({ usePermission: () => held }));

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <ScreenAccess>
        <p>the screen</p>
      </ScreenAccess>
    </MemoryRouter>,
  );
const refused = () => screen.queryByTestId('no-access-page') !== null;

/** BH-43: an officer saw "Di trú dữ liệu cũ" and "Người dùng" in the menu, and opened a screen the server refuses. */
describe('ScreenAccess', () => {
  beforeEach(() => {
    held.permissions = ['read:User', 'read:Petition'];
    held.userRole = 'OFFICER';
  });

  it.each([
    ['/nguoi-dung', 'Người dùng'],
    ['/admin/di-tru-du-lieu', 'Di trú dữ liệu cũ'],
    ['/activity-log/', 'Nhật ký hoạt động'],
  ])('%s: says that the person may not use it, by name', (path, name) => {
    open(path);
    expect(refused()).toBe(true);
    expect(screen.getByTestId('no-access-page')).toHaveTextContent(name);
    expect(screen.queryByText('the screen')).toBeNull();
  });

  it.each(['/petitions', '/petitions/some-id', '/don-vi-hanh-chinh', '/dashboard', '/nowhere'])('%s: opens', (path) => {
    open(path);
    expect(refused()).toBe(false);
  });

  it('opens for whoever holds the permission, or the role where the server asks for the role', () => {
    held.permissions = ['write:User'];
    open('/nguoi-dung');
    held.userRole = 'ADMIN';
    open('/admin/di-tru-du-lieu');
    expect(screen.getAllByText('the screen')).toHaveLength(2);
  });

  it('opens while what the person holds is not known yet', () => {
    held.permissions = null;
    open('/nguoi-dung');
    expect(refused()).toBe(false);
  });
});
