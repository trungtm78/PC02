import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { NotificationDropdown } from '../NotificationDropdown';
import { stayRegister as L } from '@/locales/stayRegister.vi';

// Whether the person may open the register (permission AND switch): decided by each test.
const registerOpen = vi.hoisted(() => ({ value: true }));
vi.mock('@/features/stay-register/useRegisterLink', () => ({
  useCanOpenRegister: () => registerOpen.value,
}));

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn().mockResolvedValue({ data: { data: [], unreadCount: 0 } }),
    post: vi.fn().mockResolvedValue({ data: {} }),
    patch: vi.fn().mockResolvedValue({ data: {} }),
    delete: vi.fn().mockResolvedValue({ data: {} }),
  },
}));

vi.mock('@/stores/auth.store', () => ({
  authStore: { getAccessToken: vi.fn().mockReturnValue('test-token') },
}));

// Stub EventSource — prevents real SSE connections in tests
vi.stubGlobal('EventSource', class FakeEventSource {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  close = vi.fn();
});

import { api } from '@/lib/api';

function renderDropdown() {
  const router = createMemoryRouter([
    { path: '/', element: <NotificationDropdown /> },
    { path: '/so-tam-dinh-chi', element: <p>register list</p> },
    { path: '/so-tam-dinh-chi/:id', element: <p>register entry</p> },
  ]);
  return { ...render(<RouterProvider router={router} />), router };
}

describe('NotificationDropdown — handleNotificationClick', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.post).mockResolvedValue({ data: {} });
    vi.mocked(api.patch).mockResolvedValue({ data: {} });
    vi.mocked(api.get).mockResolvedValue({ data: { data: [], unreadCount: 0 } });
  });

  it('calls PATCH /notifications/:id/read even when notification.isRead=true (C1 fix)', async () => {
    const alreadyRead = {
      id: 'notif-already-read',
      type: 'CASE_ASSIGNED',
      title: 'Vụ án ABC',
      message: 'Message',
      isRead: true,
      link: '/cases/case-1',
      createdAt: new Date().toISOString(),
    };

    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url.includes('unread-count')) return Promise.resolve({ data: { unreadCount: 0 } });
      return Promise.resolve({ data: { data: [alreadyRead], unreadCount: 0 } });
    });

    renderDropdown();
    fireEvent.click(screen.getByTestId('notification-bell'));

    await waitFor(() => {
      expect(screen.getByText('Vụ án ABC')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Vụ án ABC'));

    await waitFor(() => {
      expect(vi.mocked(api.patch)).toHaveBeenCalledWith(
        expect.stringContaining('/notifications/notif-already-read/read'),
      );
    });
  });

  // 20/09/2026: mở chuông từng gọi POST /notifications/seed → tài khoản chưa có thông báo nào nhận 5 thông báo GIẢ
  // ("Vụ án VA-2026-001 đã chuyển sang Đang điều tra"...) trên prod — cán bộ tưởng thật.
  it('mở chuông KHÔNG tạo thông báo demo', async () => {
    renderDropdown();
    fireEvent.click(screen.getByTestId('notification-bell'));
    await waitFor(() => expect(vi.mocked(api.get)).toHaveBeenCalledWith('/notifications', expect.anything()));
    expect(vi.mocked(api.post)).not.toHaveBeenCalled();
    // Chưa có thông báo nào → nói rõ là không có, không bịa ra.
    expect(await screen.findByText('Không có thông báo')).toBeInTheDocument();
  });

  it('calls PATCH /notifications/:id/read when notification.isRead=false', async () => {
    const unread = {
      id: 'notif-unread',
      type: 'CASE_ASSIGNED',
      title: 'Thông báo mới',
      message: 'Message',
      isRead: false,
      link: '/cases/case-2',
      createdAt: new Date().toISOString(),
    };

    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url.includes('unread-count')) return Promise.resolve({ data: { unreadCount: 1 } });
      return Promise.resolve({ data: { data: [unread], unreadCount: 1 } });
    });

    renderDropdown();
    fireEvent.click(screen.getByTestId('notification-bell'));

    await waitFor(() => {
      expect(screen.getByText('Thông báo mới')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Thông báo mới'));

    await waitFor(() => {
      expect(vi.mocked(api.patch)).toHaveBeenCalledWith(
        expect.stringContaining('/notifications/notif-unread/read'),
      );
    });
  });

  it('PR9 slice 3: renders a DYN_REPORT_* notification without falling back to the generic SYSTEM look', async () => {
    const reminder = {
      id: 'notif-reminder',
      type: 'DYN_REPORT_DEADLINE_REMINDER',
      title: 'Sắp đến hạn nộp báo cáo',
      message: 'Báo cáo "HSLN" kỳ 2026-06 chưa nộp, hạn 2026-06-20T17:00:00.000Z',
      isRead: false,
      link: '/bao-cao-dong/nhap/assign1',
      createdAt: new Date().toISOString(),
    };

    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url.includes('unread-count')) return Promise.resolve({ data: { unreadCount: 1 } });
      return Promise.resolve({ data: { data: [reminder], unreadCount: 1 } });
    });

    renderDropdown();
    fireEvent.click(screen.getByTestId('notification-bell'));

    await waitFor(() => {
      expect(screen.getByText('Sắp đến hạn nộp báo cáo')).toBeInTheDocument();
    });
    expect(screen.getByText(/chưa nộp, hạn/)).toBeInTheDocument();
  });

  describe('the bells of the suspension register (Task 82: AC-51, AC-104)', () => {
    const level = {
      id: 'stay-level',
      type: 'STAY_ALERT_LEVEL',
      title: 'Cảnh báo thời hiệu: Đỏ',
      message: 'Bản ghi TDC-2026-00001 của Sổ tạm đình chỉ đã chuyển sang mức Đỏ.',
      isRead: false,
      link: '/so-tam-dinh-chi/entry-1',
      createdAt: new Date().toISOString(),
    };
    const digest = {
      id: 'stay-digest',
      type: 'STAY_ALERT_DIGEST',
      title: 'Cảnh báo thời hiệu: 7 bản ghi',
      message: '7 bản ghi đổi mức cảnh báo.',
      isRead: false,
      link: '/so-tam-dinh-chi?stdc_canh_bao=RED&stdc_canh_bao=EXPIRED',
      createdAt: new Date().toISOString(),
    };

    const open = async (...notices: object[]) => {
      vi.mocked(api.get).mockImplementation((url: string) => {
        if (url.includes('unread-count')) return Promise.resolve({ data: { unreadCount: notices.length } });
        return Promise.resolve({ data: { data: notices, unreadCount: notices.length } });
      });
      const view = renderDropdown();
      fireEvent.click(screen.getByTestId('notification-bell'));
      await screen.findByText(notices.length === 1 ? (notices[0] as { title: string }).title : level.title);
      return view;
    };

    beforeEach(() => {
      registerOpen.value = true;
    });

    it('a level bell carries its own label and icon, not the generic SYSTEM look', async () => {
      await open(level);
      const item = screen.getByTestId('notification-item');
      expect(within(item).getByText(L.alerts.typeLabels.STAY_ALERT_LEVEL)).toBeInTheDocument();
      expect(item.querySelector('[data-icon="stay-alert-level"]')).not.toBeNull();
    });

    it('a summary bell carries its own label and icon', async () => {
      await open(digest);
      const item = screen.getByTestId('notification-item');
      expect(within(item).getByText(L.alerts.typeLabels.STAY_ALERT_DIGEST)).toBeInTheDocument();
      expect(item.querySelector('[data-icon="stay-alert-digest"]')).not.toBeNull();
    });

    it('a click on a level bell opens that entry', async () => {
      const { router } = await open(level);
      fireEvent.click(screen.getByText(level.title));
      await waitFor(() => expect(router.state.location.pathname).toBe('/so-tam-dinh-chi/entry-1'));
    });

    it('a click on a summary opens the register already filtered by the levels', async () => {
      const { router } = await open(digest);
      fireEvent.click(screen.getByText(digest.title));
      await waitFor(() => expect(router.state.location.pathname).toBe('/so-tam-dinh-chi'));
      expect(router.state.location.search).toBe('?stdc_canh_bao=RED&stdc_canh_bao=EXPIRED');
    });

    it('whoever may no longer open the register is told so, and is not sent to an error page; the bell is still marked read', async () => {
      registerOpen.value = false;
      const { router } = await open(level);
      fireEvent.click(screen.getByText(level.title));
      expect(await screen.findByText(L.alerts.noAccess)).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/');
      expect(vi.mocked(api.patch)).toHaveBeenCalledWith(expect.stringContaining('/notifications/stay-level/read'));
    });

    it('a bell of another kind is not held back by the register permission', async () => {
      registerOpen.value = false;
      const other = { ...level, id: 'case', type: 'CASE_ASSIGNED', title: 'Vụ án ABC', link: '/' };
      await open(other);
      fireEvent.click(screen.getByText('Vụ án ABC'));
      await waitFor(() => expect(vi.mocked(api.patch)).toHaveBeenCalled());
      expect(screen.queryByText(L.alerts.noAccess)).toBeNull();
    });
  });
});
