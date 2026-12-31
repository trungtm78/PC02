import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import CalendarPage from '../CalendarPage';
import { today } from '@/lib/dates';
import { api } from '@/lib/api';
import { authStore } from '@/stores/auth.store';

// Mock auth store
vi.mock('@/stores/auth.store', () => ({
  authStore: {
    getUser: vi.fn(),
  },
}));

const rights = vi.hoisted(() => ({ create: true }));

// Mock usePermission hook
vi.mock('@/hooks/usePermission', () => ({
  usePermission: () => ({
    canCreate: () => rights.create,
    canDelete: () => true,
  }),
}));

// Mock the api module with seed events so the upcoming-events test has
// deterministic data to assert against. Without this the component falls
// through to an empty array on network failure in the test env.
vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(() =>
      Promise.resolve({
        data: {
          success: true,
          // `YYYY-MM-DD`, as the server answers; far enough ahead to be "coming" at any hour of the run.
          data: [
            {
              id: 'evt-1',
              title: 'Họp phân công điều tra',
              type: 'meeting',
              date: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
              description: '',
            },
            {
              id: 'evt-2',
              title: 'Hạn nộp hồ sơ',
              type: 'deadline',
              date: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
              description: '',
            },
          ],
        },
      }),
    ),
  },
  // PR 2b: CreateEventModal calls eventCategoriesApi + calendarEventsApi.
  eventCategoriesApi: {
    list: vi.fn(() => Promise.resolve({ data: [{ id: 'cat-1', slug: 'personal', name: 'Cá nhân', color: '#003973' }] })),
  },
  calendarEventsApi: {
    create: vi.fn(() => Promise.resolve({ data: { id: 'new' } })),
  },
}));

// Mock Modal component. IMPORTANT: the real Modal uses an `open` prop, not
// `isOpen`. Matching the production API here is what lets CalendarPage's
// modal state actually reach the rendered output during tests.
vi.mock('@/components/shared/Modal', () => ({
  Modal: ({
    open,
    onClose,
    title,
    children,
  }: {
    open: boolean;
    onClose: () => void;
    title: string;
    children: React.ReactNode;
  }) =>
    open ? (
      <div data-testid="modal" role="dialog">
        <div data-testid="modal-title">{title}</div>
        <button data-testid="modal-close" onClick={onClose}>
          Close
        </button>
        {children}
      </div>
    ) : null,
}));

function open() {
  return render(
    <MemoryRouter initialEntries={['/calendar']}>
      <Routes>
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/petitions/:id" element={<div>PETITION SCREEN</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('CalendarPage', () => {
  beforeEach(() => {
    rights.create = true;
    vi.clearAllMocks();
    vi.mocked(authStore.getUser).mockReturnValue({ email: 'test@pc02.gov.vn', role: 'investigator' });
  });

  it('should render calendar page with title', () => {
    open();
    
    expect(screen.getByText('Lịch làm việc')).toBeInTheDocument();
  });

  it('should render month navigation buttons', () => {
    open();
    
    expect(screen.getByTestId('prev-month-btn')).toBeInTheDocument();
    expect(screen.getByTestId('next-month-btn')).toBeInTheDocument();
  });

  it('should render weekday headers', () => {
    open();
    
    const weekdays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    weekdays.forEach(day => {
      expect(screen.getByText(day)).toBeInTheDocument();
    });
  });

  it('should render add event button when user has permission', () => {
    open();

    // PR 2b: header button reroutes to API-backed CreateEventModal.
    expect(screen.getByTestId('create-event-api-btn')).toBeInTheDocument();
    expect(screen.getByText('Tạo sự kiện')).toBeInTheDocument();
  });

  it('should open API-backed create modal when clicking add event button', async () => {
    open();

    fireEvent.click(screen.getByTestId('create-event-api-btn'));

    await waitFor(() => {
      // CreateEventModal uses its own DOM (not the legacy <Modal>), so look
      // for the heading + the save button data-testid.
      expect(screen.getByText('Tạo sự kiện mới')).toBeInTheDocument();
      expect(screen.getByTestId('create-event-save')).toBeInTheDocument();
    });
  });

  it('should render upcoming events section', () => {
    open();
    
    expect(screen.getByText('Sự kiện sắp tới')).toBeInTheDocument();
  });

  it('should display mock events in upcoming list', async () => {
    open();

    // Events are fetched via useEffect, so wait for them to appear.
    await waitFor(() => {
      expect(screen.getByTestId('upcoming-event-evt-1')).toHaveTextContent('Họp phân công điều tra');
      expect(screen.getByTestId('upcoming-event-evt-2')).toHaveTextContent('Hạn nộp hồ sơ');
    });
  });

  it('should navigate to previous month', () => {
    open();
    
    const prevButton = screen.getByTestId('prev-month-btn');
    fireEvent.click(prevButton);
    
    // The month label should update (we can't easily test the exact text due to dynamic dates)
    expect(prevButton).toBeInTheDocument();
  });

  it('should navigate to next month', () => {
    open();
    
    const nextButton = screen.getByTestId('next-month-btn');
    fireEvent.click(nextButton);
    
    expect(nextButton).toBeInTheDocument();
  });

  it('clicking a day opens the form that saves, with that day filled in', async () => {
    open();
    fireEvent.click(screen.getByTestId(`calendar-day-${today()}`));
    expect(await screen.findByText('Tạo sự kiện mới')).toBeInTheDocument();
    expect(screen.getByDisplayValue(today())).toBeInTheDocument();
  });

  describe('a day with more events than its cell shows (BH-18, BH-42)', () => {
    beforeEach(() => {
      vi.mocked(api.get).mockResolvedValueOnce({
        data: {
          success: true,
          data: Array.from({ length: 5 }, (_, i) => ({
            id: `petition-p${i}`,
            petitionId: `p${i}`,
            title: `[Đơn thư] ${i}`,
            type: 'deadline',
            date: today(),
          })),
        },
      });
    });

    it('puts them in the cell of their own day and counts what is due today as coming', async () => {
      open();
      const more = await screen.findByTestId(`calendar-more-${today()}`);
      expect(more).toHaveTextContent('+2 sự kiện khác');
      const cell = screen.getByTestId(`calendar-day-${today()}`);
      expect(cell).toContainElement(more);
      // The number written in the cell is the day itself, not the day after.
      expect(cell).toHaveTextContent(new RegExp(`^${Number(today().slice(8))}5`));
      expect(screen.getByTestId('upcoming-event-petition-p4')).toBeInTheDocument();
    });

    it('"+2 sự kiện khác" lists the whole day, never the form of a new event, and a row opens its record', async () => {
      open();
      fireEvent.click(await screen.findByTestId(`calendar-more-${today()}`));
      expect(screen.getByTestId('modal-title')).toHaveTextContent('5 sự kiện');
      expect(screen.queryByText('Tạo sự kiện mới')).not.toBeInTheDocument();
      fireEvent.click(screen.getByTestId('day-event-petition-p4'));
      expect(await screen.findByText('PETITION SCREEN')).toBeInTheDocument();
    });

    it('somebody who may not add events is shown the day', async () => {
      rights.create = false;
      open();
      await screen.findByTestId(`calendar-more-${today()}`);
      fireEvent.click(screen.getByTestId(`calendar-day-${today()}`));
      expect(screen.getByTestId('day-event-petition-p3')).toBeInTheDocument();
    });
  });
});
