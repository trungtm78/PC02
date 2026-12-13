import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { authStore, type AuthUser } from '@/stores/auth.store';
import { api } from '@/lib/api';
import { stayRegister } from '@/locales/stayRegister.vi';

/**
 * AC-26: the incident form has a "Phân loại tội phạm" box (type-to-search, four levels) and a "Ngày tội phạm xảy ra"
 * date, ONE input each, on the first tab; both are saved, shown again, and an empty cell is sent as null. The date IS
 * the column `ngayXayRa` the stay register reads (the older `fromDate` no longer has an input).
 */
vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(() => Promise.resolve({ data: { success: true, data: [] } })),
    post: vi.fn(() => Promise.resolve({ data: { success: true, data: { id: 'inc-1' } } })),
    put: vi.fn(() => Promise.resolve({ data: { success: true, data: { updatedAt: '2026-12-01T00:00:00Z' } } })),
  },
  authApi: { me: vi.fn() },
}));

vi.mock('@/features/document-numbers/api', () => ({
  documentNumbersApi: {
    draft: vi.fn().mockResolvedValue({ previewNumber: 'VV-2026-00001', isDraft: true, templateId: 'tmpl-1' }),
  },
}));

// FKSelect scrolls the highlighted option into view; jsdom has no such method.
Element.prototype.scrollIntoView = vi.fn();

const PROFILE: AuthUser = {
  id: 'u1',
  email: 'a@b.com',
  username: 'a',
  firstName: 'A',
  lastName: 'B',
  role: 'OFFICER',
  canDispatch: false,
  teams: [{ teamId: 'team-doi-1', teamName: 'Đội 1', isLeader: true }],
  primaryTeam: { teamId: 'team-doi-1', teamName: 'Đội 1' },
};

async function renderForm(path: string) {
  const { IncidentFormPage } = await import('../IncidentFormPage');
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/vu-viec/new" element={<IncidentFormPage />} />
            <Route path="/vu-viec/:id" element={<IncidentFormPage />} />
            <Route path="/vu-viec" element={<div>Danh sách vụ việc</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await Promise.resolve();
  });
}

const sentPayload = (method: 'post' | 'put', url: string) => {
  const call = vi.mocked(api[method]).mock.calls.find(([sentTo]) => sentTo === url);
  expect(call, `expected ${method.toUpperCase()} ${url}`).toBeDefined();
  return call![1] as Record<string, unknown>;
};

/** The options of the box under test: other boxes on the form (hidden tabs) also carry `role="option"` rows. */
const levelOptions = () =>
  screen.getAllByTestId(/^field-capDoToiPham-option-/).map((o) => o.textContent);

const waitForCall = (method: 'post' | 'put', url: string) =>
  waitFor(() => expect(vi.mocked(api[method]).mock.calls.some(([sentTo]) => sentTo === url)).toBe(true));

const openTab = (id: 'case' | 'statistics') => fireEvent.click(screen.getByTestId(`tab-nut-${id}`));

/** The first tab: the class and the offence date are ONE input each, here (the cells of the other tabs are not drawn). */

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  authStore.setProfile(PROFILE);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('IncidentFormPage: Phân loại tội phạm (AC-26)', () => {
  it('is a type-to-search box with exactly the four levels, light to heavy', async () => {
    await renderForm('/vu-viec/new');

    fireEvent.click(await screen.findByTestId('field-capDoToiPham-trigger'));

    expect(levelOptions()).toEqual([
      'Ít nghiêm trọng',
      'Nghiêm trọng',
      'Rất nghiêm trọng',
      'Đặc biệt nghiêm trọng',
    ]);
    expect(document.querySelector('select[data-testid="field-capDoToiPham"]')).toBeNull();
  });

  it('finds a level typed without accents', async () => {
    await renderForm('/vu-viec/new');
    fireEvent.click(await screen.findByTestId('field-capDoToiPham-trigger'));

    fireEvent.change(screen.getByTestId('field-capDoToiPham-search'), { target: { value: 'dac biet' } });

    expect(levelOptions()).toEqual(['Đặc biệt nghiêm trọng']);
  });

  it('saves the picked level as the code in its own column, not inside metadata', async () => {
    await renderForm('/vu-viec/new');
    fireEvent.change(screen.getByTestId('field-name'), { target: { value: 'Vụ việc có phân loại' } });
    fireEvent.click(await screen.findByTestId('field-capDoToiPham-trigger'));
    await act(async () => {
      fireEvent.click(await screen.findByTestId('field-capDoToiPham-option-DAC_BIET_NGHIEM_TRONG'));
    });
    await waitFor(() =>
      expect(screen.getByTestId('field-capDoToiPham-trigger')).toHaveTextContent('Đặc biệt nghiêm trọng'),
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-save-top'));
    });

    await waitForCall('post', '/incidents');
    const payload = sentPayload('post', '/incidents');
    expect(payload.capDoToiPham).toBe('DAC_BIET_NGHIEM_TRONG');
    expect(payload.metadata).not.toHaveProperty('capDoToiPham');
  });

  it('sends null, not a missing key, when the level was never chosen', async () => {
    await renderForm('/vu-viec/new');
    fireEvent.change(screen.getByTestId('field-name'), { target: { value: 'Vụ việc chưa phân loại' } });

    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-save-top'));
    });

    await waitForCall('post', '/incidents');
    const payload = sentPayload('post', '/incidents');
    expect(payload).toHaveProperty('capDoToiPham', null);
    expect(payload).toHaveProperty('ngayXayRa', null);
  });
});

describe('IncidentFormPage: shows a saved level and offence date again, and clearing them saves null (AC-26)', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockImplementation((url: string) =>
      Promise.resolve({
        data: {
          success: true,
          data:
            url === '/incidents/inc-9'
              ? {
                  id: 'inc-9',
                  code: '2026-9',
                  name: 'Vụ việc đã phân loại',
                  capDoToiPham: 'NGHIEM_TRONG',
                  ngayXayRa: '2018-03-08T00:00:00.000Z',
                  updatedAt: '2026-12-01T00:00:00.000Z',
                  metadata: {},
                }
              : [],
        },
      }),
    );
  });

  it('shows the saved level on the form', async () => {
    await renderForm('/vu-viec/inc-9');

    await waitFor(() =>
      expect(screen.getByTestId('field-capDoToiPham-trigger')).toHaveTextContent('Nghiêm trọng'),
    );
  });

  it('shows the saved offence date as the day typed, not shifted by the time zone', async () => {
    await renderForm('/vu-viec/inc-9');

    await waitFor(() =>
      expect((screen.getByTestId('field-ngayXayRa') as HTMLInputElement).value).toBe('2018-03-08'),
    );
  });

  it('clearing the level and saving sends null for it and keeps the date', async () => {
    await renderForm('/vu-viec/inc-9');
    await waitFor(() =>
      expect(screen.getByTestId('field-capDoToiPham-trigger')).toHaveTextContent('Nghiêm trọng'),
    );

    fireEvent.click(screen.getByTestId('field-capDoToiPham-clear'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-save-top'));
    });

    await waitForCall('put', '/incidents/inc-9');
    const payload = sentPayload('put', '/incidents/inc-9');
    expect(payload).toHaveProperty('capDoToiPham', null);
    expect(payload.ngayXayRa).toBe('2018-03-08');
  });

  it('clearing the offence date and saving sends null for it', async () => {
    await renderForm('/vu-viec/inc-9');
    await waitFor(() =>
      expect((screen.getByTestId('field-ngayXayRa') as HTMLInputElement).value).toBe('2018-03-08'),
    );

    fireEvent.change(screen.getByTestId('field-ngayXayRa'), { target: { value: '' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-save-top'));
    });

    await waitForCall('put', '/incidents/inc-9');
    expect(sentPayload('put', '/incidents/inc-9')).toHaveProperty('ngayXayRa', null);
  });
});

describe('IncidentFormPage: one input for each cell, and what the server refuses (AC-26, AC-79)', () => {
  const loadLegacy = (row: Record<string, unknown>) =>
    vi.mocked(api.get).mockImplementation((url: string) =>
      Promise.resolve({
        data: {
          success: true,
          data:
            url === '/incidents/inc-9'
              ? { id: 'inc-9', code: '2026-9', name: 'Vụ việc cũ', updatedAt: '2026-12-01T00:00:00.000Z', metadata: {}, ...row }
              : [],
        },
      }),
    );

  it('draws the class with its reason, and the date, once: the other tabs do not draw a second input', async () => {
    await renderForm('/vu-viec/new');
    expect(screen.getByText('Dùng để tính thời hiệu của sổ Tạm đình chỉ')).toBeInTheDocument();
    expect(screen.getByText('Ngày tội phạm xảy ra', { selector: 'label' })).toBeInTheDocument();
    expect(screen.queryByTestId('field-fromDate')).toBeNull();

    for (const tab of ['case', 'statistics'] as const) {
      openTab(tab);
      expect(screen.getAllByTestId('field-ngayXayRa')).toHaveLength(1);
      expect(screen.getAllByTestId('field-capDoToiPham-trigger')).toHaveLength(1);
    }
  });

  it('shows the older fromDate as the offence date while the row has no ngayXayRa, and saves it into ngayXayRa without sending fromDate', async () => {
    loadLegacy({ fromDate: '2019-04-02T00:00:00.000Z', ngayXayRa: null });
    await renderForm('/vu-viec/inc-9');
    await waitFor(() =>
      expect((screen.getByTestId('field-ngayXayRa') as HTMLInputElement).value).toBe('2019-04-02'),
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-save-top'));
    });

    await waitForCall('put', '/incidents/inc-9');
    const payload = sentPayload('put', '/incidents/inc-9');
    expect(payload.ngayXayRa).toBe('2019-04-02');
    expect(payload).not.toHaveProperty('fromDate');
  });

  it('refuses before sending an offence date after the detection date, next to the date', async () => {
    await renderForm('/vu-viec/new');
    fireEvent.change(screen.getByTestId('field-name'), { target: { value: 'Vụ việc sai ngày' } });
    fireEvent.change(screen.getByTestId('field-ngayXayRa'), { target: { value: '2026-06-02' } });
    fireEvent.change(screen.getByTestId('field-toDate'), { target: { value: '2026-06-01' } });

    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-save-top'));
    });

    expect(vi.mocked(api.post).mock.calls.some(([url]) => url === '/incidents')).toBe(false);
    expect(await screen.findAllByText('Ngày tội phạm xảy ra không được sau Ngày phát hiện')).not.toHaveLength(0);
  });

  it.each([
    ['STAY_OCCURRED_AFTER_RECEIPT', 'Ngày tội phạm xảy ra không được sau ngày tiếp nhận nguồn tin'],
    ['STAY_OCCURRED_IN_FUTURE', 'Ngày tội phạm xảy ra không được sau hôm nay (chưa có ngày tiếp nhận để so)'],
    ['STAY_OCCURRED_AFTER_DETECTED', 'Ngày tội phạm xảy ra không được sau Ngày phát hiện'],
  ])('a server refusal %s is said in Vietnamese next to the date, not as a bare code', async (code, words) => {
    const refusal = Object.assign(new Error('Bad Request'), {
      isAxiosError: true,
      response: { status: 400, data: { success: false, error: { code, message: code, details: [{ field: 'occurredOn' }] } } },
    });
    vi.mocked(api.post).mockImplementation((url: string) =>
      url === '/incidents'
        ? Promise.reject(refusal)
        : Promise.resolve({ data: { success: true, data: [] } }),
    );
    await renderForm('/vu-viec/new');
    fireEvent.change(screen.getByTestId('field-name'), { target: { value: 'Vụ việc bị từ chối' } });
    fireEvent.change(screen.getByTestId('field-ngayXayRa'), { target: { value: '2026-03-01' } });

    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-save-top'));
    });

    expect(await screen.findByTestId('field-ngayXayRa-loi')).toHaveTextContent(words);
    expect(screen.queryByText(code)).toBeNull();
    // Editing the date takes the refusal away.
    fireEvent.change(screen.getByTestId('field-ngayXayRa'), { target: { value: '2026-02-01' } });
    await waitFor(() => expect(screen.queryByTestId('field-ngayXayRa-loi')).toBeNull());
  });
});

describe('IncidentFormPage: a save the suspension register refuses is said in its words (BR-27, BR-34)', () => {
  it('shows the sentence of the code, never the code or the field list', async () => {
    await renderForm('/vu-viec/new');
    fireEvent.change(screen.getByTestId('field-name'), { target: { value: 'Vụ việc bị từ chối' } });
    const refusal = {
      isAxiosError: true,
      response: {
        status: 422,
        data: {
          success: false,
          code: 'STAY_DECISION_DATE_BEFORE_RECEIPT',
          error: {
            code: 'STAY_DECISION_DATE_BEFORE_RECEIPT',
            message: 'STAY_DECISION_DATE_BEFORE_RECEIPT',
            details: [{ field: 'decisionDate' }],
          },
        },
      },
    };
    // Only the save is refused: the form also posts before it (the duplicate check).
    vi.mocked(api.post).mockImplementation((url: string) =>
      url === '/incidents'
        ? Promise.reject(refusal)
        : Promise.resolve({ data: { success: true, data: { id: 'x' } } }),
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('btn-save-top'));
    });

    expect(await screen.findByText(stayRegister.errors.STAY_DECISION_DATE_BEFORE_RECEIPT!)).toBeInTheDocument();
    expect(screen.queryByText(/decisionDate|STAY_/)).not.toBeInTheDocument();
    vi.mocked(api.post).mockImplementation(() =>
      Promise.resolve({ data: { success: true, data: { id: 'inc-1' } } }),
    );
  });
});
