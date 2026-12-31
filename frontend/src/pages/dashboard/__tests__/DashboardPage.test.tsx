import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DashboardPage from '../DashboardPage';
import { authStore } from '@/stores/auth.store';
import { api } from '@/lib/api';

// Mock auth store
vi.mock('@/stores/auth.store', () => ({
  authStore: {
    getUser: vi.fn(),
  },
}));

// Mock the api module
vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn((url: string) => {
      if (url.includes('stats')) {
        // Match production wrapped envelope: { success, data }
        return Promise.resolve({
          data: {
            success: true,
            data: {
              totalCases: 1258,
              newCases: 42,
              overdueCases: 0,
              overdueRecords: 433,
          awaitingReport: 12,
              processedCases: 1198,
              totalIncidents: 0,
              totalPetitions: 0,
            },
          },
        });
      }
      if (url.includes('charts')) {
        return Promise.resolve({
          data: {
            success: true,
            data: {
              monthly: [],
              caseTypes: [],
            },
          },
        });
      }
      return Promise.resolve({ data: { success: true, data: {} } });
    }),
  },
}));

// Mock recharts
vi.mock('recharts', () => ({
  LineChart: ({ children }: { children: React.ReactNode }) => <div data-testid="line-chart">{children}</div>,
  Line: () => <div data-testid="line"></div>,
  PieChart: ({ children }: { children: React.ReactNode }) => <div data-testid="pie-chart">{children}</div>,
  Pie: () => <div data-testid="pie"></div>,
  XAxis: () => <div data-testid="x-axis"></div>,
  YAxis: () => <div data-testid="y-axis"></div>,
  CartesianGrid: () => <div data-testid="cartesian-grid"></div>,
  Tooltip: () => <div data-testid="tooltip"></div>,
  Legend: () => <div data-testid="legend"></div>,
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="responsive-container" style={{ width: '100%', height: '300px' }}>{children}</div>
  ),
  Cell: () => <div data-testid="cell"></div>,
}));

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(authStore.getUser).mockReturnValue({ email: 'test@pc02.gov.vn', role: 'investigator' });
  });

  it('should render dashboard with welcome message', () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    
    expect(screen.getByText('Tổng quan')).toBeInTheDocument();
    expect(screen.getByText('Chào mừng trở lại! Dưới đây là thống kê hồ sơ vụ án.')).toBeInTheDocument();
  });

  it('asks for the decisions that wait for the person, for the card of the first screen (QR-16)', async () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/cases/governance/pending-reviews'));
  });

  it('should render stat card labels after loading', async () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    
    await waitFor(() => {
      expect(screen.getByText('Tổng vụ án')).toBeInTheDocument();
      expect(screen.getByText('Vụ án mới trong tháng')).toBeInTheDocument();
      expect(screen.getByText('Hồ sơ quá hạn')).toBeInTheDocument();
      expect(screen.getByText('Vụ án đã xử lý')).toBeInTheDocument();
    });
  });

  it('should display stat values from API', async () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    
    await waitFor(() => {
      expect(screen.getByTestId('stat-total-cases-value')).toHaveTextContent('1.258');
      expect(screen.getByTestId('stat-new-cases-value')).toHaveTextContent('42');
      // BH-41: the three kinds of record, and the card opens the list the number counts.
      expect(screen.getByTestId('stat-overdue-records-value')).toHaveTextContent('433');
      expect(screen.getByTestId('stat-overdue-records').closest('a')).toHaveAttribute('href', '/settings/overdue-records');
      expect(screen.getByTestId('stat-processed-cases-value')).toHaveTextContent('1.198');
    });
  });

  it('should render chart containers', async () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    
    await waitFor(() => {
      expect(screen.getByTestId('chart-trends')).toBeInTheDocument();
      expect(screen.getByTestId('chart-structure')).toBeInTheDocument();
    });
  });

  it('should display user info in header', () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    
    expect(screen.getByText('test@pc02.gov.vn')).toBeInTheDocument();
    expect(screen.getByText('investigator')).toBeInTheDocument();
  });

  it('should handle refresh button click', async () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    
    const refreshButton = screen.getByTestId('refresh-btn');
    expect(refreshButton).toBeInTheDocument();
    
    fireEvent.click(refreshButton);
    
    // Button should be disabled during loading
    await waitFor(() => {
      expect(refreshButton).toBeDisabled();
    });
    
    // Button should be re-enabled after loading
    await waitFor(() => {
      expect(refreshButton).not.toBeDisabled();
    });
  });

  it('should render chart section headings', async () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);

    await waitFor(() => {
      expect(screen.getByText('Xu hướng theo tháng')).toBeInTheDocument();
      expect(screen.getByText('Cơ cấu trạng thái vụ án')).toBeInTheDocument();
    });
  });

  // BH-25, QR-16: work that waits for the person's unit, at the first screen, leading to exactly those rows.
  it('says how many petitions given to my unit wait for a report, and opens them', async () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    const card = await screen.findByTestId('stat-awaiting-report');
    expect(card).toHaveTextContent('12');
    expect(card.closest('a')).toHaveAttribute('href', '/petitions?petitions_reported=WAITING');
  });
});
