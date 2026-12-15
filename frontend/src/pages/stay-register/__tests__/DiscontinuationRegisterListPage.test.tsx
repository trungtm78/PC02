import { stayRegisterIo } from '@/locales/stayRegisterIo.vi';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AxiosError, AxiosHeaders } from 'axios';
import { stayRegisterApi } from '@/features/stay-register/api';
import { stayListSearchKey } from '@/features/stay-register/formModel';
import { api } from '@/lib/api';
import type {
  StayCardFilter,
  StayDiscontinuationCardKey,
  StayListItem,
  StayListQuery,
  StayListStats,
} from '@/features/stay-register/types';
import { datLaiCauHinhGiaoDienChoCaKiem } from '@/hooks/useCauHinhGiaoDien';
import { stayDiscontinuation as D } from '@/locales/stayDiscontinuation.vi';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import DiscontinuationRegisterListPage from '../DiscontinuationRegisterListPage';

/**
 * S-03, the list of the discontinuation register (AC-10): the list of the suspension register with the columns of cases,
 * no tab of the kind of record, no alert level or colour (BR-29, AC-97), the words of the limitation, its own six cards
 * and the register's own rights. The expectations come from the SPEC (AC-02 to AC-09, AC-97), not from running the code.
 */
const layouts = vi.hoisted(() => ({ list: vi.fn(), luu: vi.fn(), datLai: vi.fn() }));
const densities = vi.hoisted(() => ({ list: vi.fn(), luu: vi.fn() }));
vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  userTableLayoutsApi: layouts,
  matDoDongApi: densities,
}));
vi.mock('@/features/stay-register/api', async (orig) => {
  const real = await orig<typeof import('@/features/stay-register/api')>();
  return {
    ...real,
    stayRegisterApi: { list: vi.fn(), listStats: vi.fn(), get: vi.fn(), deletionImpact: vi.fn(), remove: vi.fn(), restore: vi.fn() },
  };
});
const held = vi.hoisted(() => ({ value: null as string[] | null }));
vi.mock('@/hooks/usePermission', () => ({ usePermission: () => ({ permissions: held.value }) }));

// The page draws 20 rows of 19 cells and a panel of 19 boxes: in jsdom one render takes longer than the default wait.
configure({ asyncUtilTimeout: 5000 });

const list = vi.mocked(stayRegisterApi.list);
const listStats = vi.mocked(stayRegisterApi.listStats);
const { CASE, INCIDENT } = StayRecordKind;

/** The columns of the cases of AC-02 with the decision of this register in the place of "QĐ TĐC" (AC-10). */
const COLUMNS = [
  'Thao tác',
  'Mã',
  'Điều luật',
  'Tội danh',
  'Nội dung',
  'Ngày tiếp nhận',
  'Ngày xảy ra',
  'Phân loại',
  'Số bị can',
  'QĐ khởi tố vụ án',
  'QĐ đình chỉ',
  'Căn cứ',
  'Thời hiệu',
  'Tình trạng hồ sơ',
  'Kết quả giải quyết',
  'Đơn vị lưu giữ',
  'Cán bộ quản lý',
  'Rà soát gần nhất',
  'Trạng thái',
  'Ghi chú',
];

function item(over: Partial<StayListItem> = {}): StayListItem {
  return {
    id: 'd1',
    code: 'DC-2026-00001',
    register: StayRegisterKind.DISCONTINUATION,
    recordKind: CASE,
    status: 'ACTIVE',
    crimeAbbreviation: 'TCTS',
    content: 'Trộm cắp tài sản có tổ chức',
    receivedOn: '2026-01-05T00:00:00.000Z',
    occurredOn: '2025-12-30T00:00:00.000Z',
    severity: 'NGHIEM_TRONG',
    prosecutionDecisionNumber: 'KT-88',
    prosecutionDecisionDate: '2026-01-07T00:00:00.000Z',
    decisionNumber: 'DC-99',
    decisionDate: '2026-03-15T00:00:00.000Z',
    legalBasisClause: 'điểm b khoản 1 Điều 230',
    legalBasisContent: 'Hết thời hạn điều tra',
    limitationEndsOn: '2031-12-29T00:00:00.000Z',
    limitationMode: 'AUTO',
    limitationState: 'RUNNING',
    alert: null,
    can: { edit: true, delete: true, restore: true },
    caseId: 'case1',
    custodyOfficerName: null,
    note: 'Chờ phục hồi',
    crime: { articleNo: 173, name: 'Tội trộm cắp tài sản' },
    fileStatus: { name: 'Kiểm diện' },
    resolutionResult: { name: 'Chuyển Viện kiểm sát' },
    assignedTeam: { name: 'Đội 2' },
    custodyOfficer: { firstName: 'An', lastName: 'Nguyễn Văn', username: 'annv' },
    reviews: [],
    _count: { accused: 2 },
    maskedCells: [],
    ...over,
  } as StayListItem;
}

let rows: StayListItem[];
let archivedIds: Set<string>;

/** The dimensions a card stands for, applied to a row as the server applies them. */
function underCard(row: StayListItem, q: Partial<StayCardFilter>) {
  if ((q.archived ?? false) !== archivedIds.has(row.id)) return false;
  if (q.status && !q.status.includes(row.status)) return false;
  if (q.limitationState && !(row.limitationState && q.limitationState.includes(row.limitationState))) return false;
  if (q.linked !== undefined && !row.caseId === q.linked) return false;
  return true;
}

function answer(q: StayListQuery) {
  const all = q.tk?.length ? [] : rows.filter((r) => underCard(r, q));
  const page = q.page ?? 1;
  return Promise.resolve({ items: all.slice((page - 1) * 20, page * 20), total: all.length, page, pageSize: 20 });
}

/** The six cards as the server declares them (`STAY_DISCONTINUATION_CARDS`): the filter of the list each one stands for. */
const CARD_FILTERS: Record<StayDiscontinuationCardKey, StayCardFilter> = {
  active: { status: ['ACTIVE'] },
  running: { limitationState: ['RUNNING'] },
  expired: { limitationState: ['EXPIRED'] },
  unlinked: { linked: false },
  restored: { status: ['RESTORED'] },
  archived: { archived: true },
};
const CARD_KEYS = Object.keys(CARD_FILTERS) as StayDiscontinuationCardKey[];

function statsAnswer(q: Omit<StayListQuery, 'page'>): Promise<StayListStats> {
  const held = q.tk?.length ? [] : rows;
  return Promise.resolve({
    cards: CARD_KEYS.map((key) => ({ key, count: held.filter((r) => underCard(r, CARD_FILTERS[key])).length, filter: CARD_FILTERS[key] })),
    recordKinds: { INCIDENT: 0, CASE: rows.length },
  });
}

let rowClick: string | null;
const get = vi.mocked(api.get);

function choices(url: string, config?: { params?: { type?: string } }) {
  if (url === '/settings/giao-dien') {
    return Promise.resolve({ data: { success: true, data: rowClick ? { BAM_DONG_SO_DINH_CHI: rowClick } : {} } });
  }
  if (url === '/stay-register/choices')
    return Promise.resolve({
      data: {
        units: [{ id: 't1', name: 'Đội 2', writable: true }],
        officers: [{ id: 'u1', firstName: 'An', lastName: 'Nguyễn Văn', username: 'annv', isActive: true, teams: [] }],
      },
    });
  if (url === '/directories') {
    const name = config?.params?.type === 'STAY_FILE_STATUS' ? 'Kiểm diện' : 'Chuyển Viện kiểm sát';
    return Promise.resolve({ data: { data: [{ id: `d-${config?.params?.type}`, name }] } });
  }
  if (url.startsWith('/crimes'))
    return Promise.resolve({ data: { data: [{ id: 'cr1', code: '173', name: 'Tội trộm cắp tài sản', articleNo: 173 }] } });
  return Promise.resolve({ data: [] });
}

function refusal(status: number) {
  const headers = new AxiosHeaders();
  return new AxiosError('refused', 'ERR', undefined, null, { status, statusText: '', headers, config: { headers }, data: {} });
}

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + decodeURIComponent(search)}</output>;
}

function open(entry = '/so-dinh-chi') {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path="/so-dinh-chi"
            element={
              <>
                <DiscontinuationRegisterListPage />
                <Where />
              </>
            }
          />
          <Route path="/so-dinh-chi/new" element={<Where />} />
          <Route path="/so-dinh-chi/:id" element={<Where />} />
          <Route path="/so-dinh-chi/:id/edit" element={<Where />} />
          <Route path="/dashboard" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const row = (id: string) => screen.findByTestId(`stay-row-${id}`);
const columnHeaders = () =>
  screen.getAllByRole('columnheader').filter((th) => !th.querySelector('input[type="checkbox"]'));
const headers = () => columnHeaders().map((th) => th.textContent?.trim());
const where = () => screen.getByTestId('where').textContent ?? '';
const tagBox = () => screen.getByTestId('o-tim-kiem-the');
const searchInput = () => within(tagBox()).getByRole('combobox');
const press = (key: string, code: string, extra: Record<string, boolean> = { altKey: true }) =>
  fireEvent.keyDown(document.body, { key, code, ...extra });
const lastQuery = () => list.mock.calls.map(([q]) => q).at(-1);
const choose = (testId: string, value: string) => {
  fireEvent.click(screen.getByTestId(`${testId}-trigger`));
  fireEvent.click(screen.getByTestId(`${testId}-option-${value}`));
};

beforeEach(() => {
  held.value = null;
  rows = [item(), item({ id: 'd2', code: 'DC-2026-00002', _count: { accused: 0 } })];
  archivedIds = new Set();
  list.mockReset();
  list.mockImplementation(answer);
  listStats.mockReset();
  listStats.mockImplementation(statsAnswer);
  get.mockReset();
  get.mockImplementation(choices);
  rowClick = null;
  datLaiCauHinhGiaoDienChoCaKiem();
  layouts.list.mockReset().mockResolvedValue({ data: {} });
  layouts.luu.mockReset().mockResolvedValue({ data: {} });
  layouts.datLai.mockReset().mockResolvedValue({ data: { deleted: 1 } });
  densities.list.mockReset().mockResolvedValue({ data: {} });
  densities.luu.mockReset().mockResolvedValue({ data: {} });
  localStorage.clear();
});

afterEach(() => {
  sessionStorage.clear();
});

describe('the list of the discontinuation register (AC-10)', () => {
  it('is the register of the discontinuations: its title, asked for cases of its own register, no tab of kind', async () => {
    open();
    await row('d1');
    expect(screen.getByRole('heading', { name: L.titles.DISCONTINUATION.list })).toBeInTheDocument();
    expect(screen.getByText(D.description)).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith({ register: 'DISCONTINUATION', recordKind: CASE });
    expect(screen.queryByTestId(`tab-${CASE}`)).not.toBeInTheDocument();
    expect(screen.queryByTestId(`tab-${INCIDENT}`)).not.toBeInTheDocument();
  });

  it('shows the columns of cases with the decision of this register, and their values as words and days (AC-02)', async () => {
    open();
    const first = await row('d1');
    expect(headers()).toEqual(COLUMNS);
    for (const text of [
      'DC-2026-00001',
      'Điều 173 · Tội trộm cắp tài sản',
      'TCTS',
      'Trộm cắp tài sản có tổ chức',
      '05/01/2026',
      '30/12/2025',
      'Nghiêm trọng',
      'KT-88',
      '07/01/2026',
      'DC-99',
      '15/03/2026',
      'điểm b khoản 1 Điều 230',
      'Hết thời hạn điều tra',
      'Kiểm diện',
      'Chuyển Viện kiểm sát',
      'Đội 2',
      'Nguyễn Văn An',
      'Đang hiệu lực',
      'Chờ phục hồi',
    ]) {
      expect(within(first).getByText(text)).toBeInTheDocument();
    }
    expect(within(first).getByTestId('stay-accused-count')).toHaveTextContent('2');
    // The assignment decision of an incident is not a column of this register.
    expect(headers()).not.toContain('QĐ phân công');
    expect(headers()).not.toContain('QĐ TĐC');
  });

  it('opens an entry of its own register from its code, and creates in it', async () => {
    open();
    fireEvent.click(within(await row('d1')).getByRole('link', { name: L.list.open('DC-2026-00001') }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/so-dinh-chi/d1');
  });

  it('pages by 20, on the address with its own prefix; a page past the end goes back to the first', async () => {
    rows = Array.from({ length: 21 }, (_, n) => item({ id: `p${n}`, code: `DC-2026-${n}` }));
    const view = open();
    await row('p0');
    fireEvent.click(within(screen.getByTestId('list-page-shell-pagination')).getByRole('button', { name: /Sau/ }));
    await row('p20');
    expect(where()).toContain('sdc_page=2');
    expect(where()).not.toContain('stdc_');
    view.unmount();

    open('/so-dinh-chi?sdc_page=9');
    await row('p0');
    expect(where()).not.toContain('sdc_page');
  });

  it('keeps where the list is, for the form to come back to it, apart from the other register', async () => {
    open('/so-dinh-chi?sdc_page=1&sdc_tk=noiDung~x');
    await screen.findByTestId('list-page-shell-table-empty-filtered');
    expect(sessionStorage.getItem(stayListSearchKey('DISCONTINUATION'))).toContain('sdc_tk');
    expect(sessionStorage.getItem(stayListSearchKey('SUSPENSION'))).toBeNull();
  });
});

describe('the limitation cell has words and no colour of a level (BR-29, AC-97)', () => {
  it('says "Còn thời hiệu tới …" for a running limitation and "Đã hết thời hiệu" for one that has run out', async () => {
    rows = [
      item({ id: 'run', limitationEndsOn: '2031-12-29T00:00:00.000Z', limitationState: 'RUNNING' }),
      item({ id: 'out', limitationEndsOn: '2020-02-01T00:00:00.000Z', limitationState: 'EXPIRED' }),
    ];
    open();
    const running = within(await row('run'));
    expect(running.getByText('Còn thời hiệu tới 29/12/2031')).toBeInTheDocument();
    const out = within(await row('out'));
    expect(out.getByText('Đã hết thời hiệu')).toBeInTheDocument();
    expect(out.getByText('01/02/2020')).toBeInTheDocument();
    // No alert level of the suspension register: no "Đỏ", no "Vàng", no level attribute.
    expect(document.querySelector('[data-level]')).toBeNull();
    for (const word of ['Xanh', 'Vàng', 'Đỏ', 'còn 2 tháng']) expect(screen.queryByText(new RegExp(`^${word}`))).not.toBeInTheDocument();
  });

  it('an entry with no state (ended, no date) shows what the cell shows for any register', async () => {
    rows = [
      item({ id: 'ended', status: 'RESTORED', limitationState: null }),
      item({ id: 'none', limitationEndsOn: null, limitationState: null }),
      item({ id: 'na', limitationMode: 'NOT_APPLICABLE', limitationState: null }),
    ];
    held.value = null;
    open('/so-dinh-chi?sdc_status=RESTORED&sdc_status=ACTIVE');
    expect(within(await row('ended')).getByText('29/12/2031')).toBeInTheDocument();
    expect(within(await row('none')).getByText(L.list.limitation.insufficient)).toBeInTheDocument();
    expect(within(await row('na')).getByText(L.list.limitation.notApplicable)).toBeInTheDocument();
  });
});

describe('the three empty states of the list are three different answers (AC-09, QR-26)', () => {
  const emptyState = () => screen.findByTestId('list-page-shell-table-empty');

  it('no entry yet: who may import is offered "Nhập từ Excel" as well', async () => {
    rows = [];
    held.value = ['read:DiscontinuationEntry', 'write:DiscontinuationEntry', 'import:DiscontinuationEntry'];
    open();
    const state = await emptyState();
    expect(within(state).getByRole('button', { name: stayRegisterIo.import.open })).toBeInTheDocument();
  });

  it('no entry yet: says so, with the create button of this register', async () => {
    rows = [];
    open();
    const state = await emptyState();
    expect(state).toHaveTextContent('Sổ chưa có bản ghi Vụ án nào đang hiệu lực');
    fireEvent.click(within(state).getByRole('button', { name: L.list.create }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/so-dinh-chi/new');
  });

  it('nothing for the search tags: says so, and clearing them keeps the page of this register', async () => {
    open('/so-dinh-chi?sdc_tk=noiDung~zzqq');
    const state = await screen.findByTestId('list-page-shell-table-empty-filtered');
    expect(state).toHaveTextContent('Không có kết quả phù hợp bộ lọc');
    expect(tagBox()).toHaveTextContent('zzqq');
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ register: 'DISCONTINUATION', tk: ['noiDung~zzqq'] }));
    fireEvent.click(within(state).getByRole('button', { name: 'Xóa bộ lọc' }));
    await row('d1');
    expect(where()).toBe('/so-dinh-chi');
  });

  it('a failed load is said as such, never as an empty register, with a retry', async () => {
    list.mockRejectedValue(new Error('Network Error'));
    open();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(L.list.loadFailed);
    expect(screen.queryByTestId('list-page-shell-table-empty')).not.toBeInTheDocument();

    list.mockImplementation(answer);
    fireEvent.click(within(alert).getByRole('button', { name: L.list.retry }));
    await row('d1');
  });

  it('a refusal is "not allowed", not a failure to try again, and no card is asked for', async () => {
    list.mockRejectedValue(refusal(403));
    open();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(L.list.forbidden);
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-card-active')).not.toBeInTheDocument();
  });
});

describe('the six cards of the register (AC-04, S-03)', () => {
  const card = (key: StayDiscontinuationCardKey) => screen.getByTestId(`stay-card-${key}`);
  const number = (key: StayDiscontinuationCardKey) => within(card(key)).getByText(/^\d+$/).textContent;

  beforeEach(() => {
    rows = [
      item({ id: 'a1', code: 'DC-2026-00011', limitationState: 'RUNNING' }),
      item({ id: 'a2', code: 'DC-2026-00012', limitationState: 'EXPIRED' }),
      item({ id: 'a3', code: 'DC-2026-00013', limitationState: 'EXPIRED', caseId: null }),
      item({ id: 'r1', code: 'DC-2026-00014', status: 'RESTORED', limitationState: null }),
      item({ id: 'z1', code: 'DC-2026-00015', status: 'EXPIRED', limitationState: null }),
    ];
    archivedIds = new Set(['z1']);
  });

  it('are the six of the SPEC in its order: no alert level, no review card', async () => {
    open();
    await waitFor(() => expect(number('active')).toBe('3'));
    const labels = screen.getAllByTestId(/^stay-card-/).map((el) => el.textContent?.replace(/\d+$/, ''));
    expect(labels).toEqual([
      'Đang hiệu lực',
      'Còn thời hiệu',
      'Đã hết thời hiệu',
      'Chưa gắn hồ sơ gốc',
      'Đã phục hồi',
      'Đã lưu trữ',
    ]);
    expect([number('running'), number('expired'), number('unlinked'), number('restored'), number('archived')]).toEqual([
      '1',
      '2',
      '1',
      '1',
      '1',
    ]);
    expect(listStats).toHaveBeenCalledWith({ register: 'DISCONTINUATION', recordKind: CASE });
    for (const gone of ['Sắp hết thời hiệu', 'Quá kỳ rà soát']) expect(screen.queryByText(gone)).not.toBeInTheDocument();
  });

  it('a click on a card writes it on the address and lists the rows it counted', async () => {
    open();
    await waitFor(() => expect(number('expired')).toBe('2'));
    fireEvent.click(card('expired'));
    await waitFor(() => expect(screen.queryByTestId('stay-row-a1')).not.toBeInTheDocument());
    await row('a2');
    expect(where()).toContain('sdc_the=expired');
    expect(lastQuery()).toMatchObject({ register: 'DISCONTINUATION', limitationState: ['EXPIRED'] });
    expect(card('expired')).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByTestId('stay-list-table')).getAllByTestId(/^stay-row-/)).toHaveLength(Number(number('expired')));
  });

  it('every card lists as many rows as it says (the number is the list)', async () => {
    open();
    await waitFor(() => expect(number('active')).toBe('3'));
    for (const key of CARD_KEYS) {
      const said = Number(number(key));
      fireEvent.click(card(key));
      await waitFor(() => expect(where()).toContain(`sdc_the=${key}`));
      if (said === 0) await screen.findByTestId('list-page-shell-table-empty-filtered');
      else await waitFor(() => expect(within(screen.getByTestId('stay-list-table')).getAllByTestId(/^stay-row-/)).toHaveLength(said));
    }
  });

  it('the archived card asks for the archived entries', async () => {
    open();
    await waitFor(() => expect(number('archived')).toBe('1'));
    fireEvent.click(card('archived'));
    await row('z1');
    expect(lastQuery()).toMatchObject({ archived: true });
    expect(screen.queryByTestId('stay-row-a1')).not.toBeInTheDocument();
  });

  it('a click on the chosen card takes it away', async () => {
    open('/so-dinh-chi?sdc_the=restored');
    await row('r1');
    expect(card('restored')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(card('restored'));
    await row('a1');
    expect(where()).not.toContain('sdc_the');
  });

  it('a card replaces the status, limitation and link boxes of the panel it stands for, keeps the others', async () => {
    open('/so-dinh-chi?sdc_status=RESTORED&sdc_thoi_hieu=RUNNING&sdc_gan_ho_so=false&sdc_phan_loai=NGHIEM_TRONG');
    await waitFor(() => expect(number('expired')).toBe('2'));
    fireEvent.click(card('expired'));
    await waitFor(() => expect(where()).toContain('sdc_the=expired'));
    expect(where()).not.toMatch(/sdc_(status|thoi_hieu|gan_ho_so)/);
    expect(where()).toContain('sdc_phan_loai=NGHIEM_TRONG');
    await waitFor(() => expect(lastQuery()).toMatchObject({ limitationState: ['EXPIRED'], severity: ['NGHIEM_TRONG'] }));
    expect(lastQuery()).not.toHaveProperty('status');
  });

  it('a box of the panel chosen later wins over the card: the card goes off the address', async () => {
    open('/so-dinh-chi?sdc_the=expired&sdc_thoi_hieu=RUNNING');
    await row('a1');
    await waitFor(() => expect(where()).not.toContain('sdc_the'));
    expect(lastQuery()).toMatchObject({ limitationState: ['RUNNING'] });
  });

  it('a card this register does not have is no card (the suspension register\'s "expiringSoon")', async () => {
    open('/so-dinh-chi?sdc_the=expiringSoon');
    await row('a1');
    expect(list).toHaveBeenCalledWith({ register: 'DISCONTINUATION', recordKind: CASE });
    for (const key of CARD_KEYS) expect(card(key)).not.toHaveAttribute('aria-pressed', 'true');
  });

  it('cards that could not be read say so: dashes, never a 0, and a way to ask again; the rows are there', async () => {
    listStats.mockRejectedValue(new Error('Network Error'));
    open();
    const banner = await screen.findByTestId('stay-cards-error');
    expect(banner).toHaveTextContent(L.list.cardsFailed);
    for (const key of CARD_KEYS) {
      expect(within(card(key)).getByText('—')).toBeInTheDocument();
      expect(card(key)).not.toHaveTextContent(/\d/);
    }
    await row('a1');
    listStats.mockImplementation(statsAnswer);
    fireEvent.click(within(banner).getByRole('button', { name: L.list.retry }));
    await waitFor(() => expect(number('active')).toBe('3'));
  });

  it('a card in the address with its numbers unread says the list could not be read, not that it is empty', async () => {
    listStats.mockRejectedValue(new Error('Network Error'));
    open('/so-dinh-chi?sdc_the=expired');
    expect(await screen.findByText(L.list.loadFailed)).toBeInTheDocument();
    expect(screen.queryByTestId('list-page-shell-table-empty')).not.toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
  });

  it('"Xóa lọc" takes the card away', async () => {
    open('/so-dinh-chi?sdc_the=restored&sdc_page=1');
    await row('r1');
    fireEvent.click(screen.getByTestId('list-page-shell-reset-filters'));
    await row('a1');
    expect(where()).toBe('/so-dinh-chi');
  });
});

describe('the filter panel of this register (AC-06)', () => {
  it('has the words of the limitation in the place of the alert level, and no "Quá kỳ rà soát"', async () => {
    const { container } = open();
    await row('d1');
    expect(screen.getByTestId('filter-thoi-hieu-trigger')).toBeInTheDocument();
    expect(screen.getByText('Thời hiệu', { selector: 'label, span, div' })).toBeInTheDocument();
    expect(screen.queryByTestId('filter-canh-bao-trigger')).not.toBeInTheDocument();
    expect(screen.queryByTestId('filter-qua-ky-ra-soat-trigger')).not.toBeInTheDocument();
    for (const id of ['filter-status', 'filter-phan-loai', 'filter-dieu-luat', 'filter-don-vi', 'filter-can-bo', 'filter-gan-ho-so']) {
      expect(screen.getByTestId(`${id}-trigger`)).toBeInTheDocument();
    }
    expect(container.querySelector('select, datalist')).toBeNull();
  });

  it('under the run of an import the empty status box means every status, as the list then shows (AC-65)', async () => {
    open('/so-dinh-chi?sdc_luot_nhap=batch-000123');
    await row('d1');
    expect(screen.getByTestId('filter-status-trigger')).toHaveTextContent('mọi trạng thái');
    expect(screen.getByTestId('filter-status-trigger')).not.toHaveTextContent('Đang hiệu lực');
  });

  it('applying the limitation writes the address with this screen\'s prefix, asks the server and counts the criterion', async () => {
    open();
    await row('d1');
    choose('filter-thoi-hieu', 'EXPIRED');
    fireEvent.click(screen.getByTestId('btn-apply-filters'));
    await waitFor(() => expect(where()).toContain('sdc_thoi_hieu=EXPIRED'));
    await waitFor(() => expect(lastQuery()).toEqual({ register: 'DISCONTINUATION', recordKind: CASE, limitationState: ['EXPIRED'] }));
    expect(screen.getByTestId('list-page-shell-filter-count')).toHaveTextContent('1');
  });

  it('a limitation state the server does not know is not sent', async () => {
    open('/so-dinh-chi?sdc_thoi_hieu=SOON');
    await row('d1');
    expect(lastQuery()).not.toHaveProperty('limitationState');
  });

  it('reads the choices of its own register (the custody units and officers it may read)', async () => {
    open();
    await row('d1');
    await waitFor(() => expect(get).toHaveBeenCalledWith('/stay-register/choices', { params: { register: 'DISCONTINUATION' } }));
  });

  it('"Xóa lọc" of the panel takes back the panel and the page, and keeps the tags', async () => {
    open('/so-dinh-chi?sdc_don_vi=t1&sdc_tk=noiDung~x&sdc_page=2');
    await screen.findByTestId('list-page-shell-table-empty-filtered');
    fireEvent.click(screen.getByTestId('btn-clear-filters'));
    await waitFor(() => expect(where()).toBe('/so-dinh-chi?sdc_tk=noiDung~x'));
  });
});

describe('the order and the tag search (AC-03, AC-07)', () => {
  it('a click on a column sorts it ascending, a second descending, a third takes it back', async () => {
    open();
    await row('d1');
    const header = screen.getByRole('columnheader', { name: /Thời hiệu/ });
    fireEvent.click(within(header).getByRole('button'));
    await waitFor(() => expect(lastQuery()).toMatchObject({ sortBy: 'limitationEndsOn', sortOrder: 'asc' }));
    expect(where()).toContain('sdc_sort=limitationEndsOn');
    fireEvent.click(within(screen.getByRole('columnheader', { name: /Thời hiệu/ })).getByRole('button'));
    await waitFor(() => expect(lastQuery()).toMatchObject({ sortOrder: 'desc' }));
    fireEvent.click(within(screen.getByRole('columnheader', { name: /Thời hiệu/ })).getByRole('button'));
    await waitFor(() => expect(where()).toBe('/so-dinh-chi'));
  });

  it('a text typed and chosen is written on the address, sent, and counted as a filter', async () => {
    open('/so-dinh-chi?sdc_page=2');
    await screen.findByTestId('list-page-shell-table-empty-filtered').catch(() => row('d1'));
    fireEvent.change(searchInput(), { target: { value: 'tran van cu' } });
    fireEvent.keyDown(searchInput(), { key: 'Enter' });
    await screen.findByTestId('list-page-shell-table-empty-filtered');
    expect(where()).toContain('sdc_tk=*~tran+van+cu');
    expect(lastQuery()).toMatchObject({ register: 'DISCONTINUATION', tk: ['*~tran van cu'] });
    expect(screen.getByTestId('list-page-shell-filter-count')).toHaveTextContent('1');
  });

  it('suggests the columns of cases: the prosecution decision, never the assignment one', async () => {
    open();
    await row('d1');
    fireEvent.change(searchInput(), { target: { value: 'QĐ' } });
    const suggested = within(tagBox()).getByRole('listbox').textContent!.split('Cột khác (đang ẩn trên bảng)')[0];
    expect(suggested).toContain('Tìm Số QĐ khởi tố vụ án');
    expect(suggested).not.toContain('Tìm Số QĐ phân công');
  });
});

describe('the create button and the shortcuts follow the rights of THIS register', () => {
  it('shows the chips and Alt+N opens the form of a new entry of this register', async () => {
    open();
    await row('d1');
    expect(within(screen.getByTestId('stay-create')).getByText('Alt+N')).toBeInTheDocument();
    expect(within(screen.getByTestId('stay-refresh')).getByText('Alt+R')).toBeInTheDocument();
    expect(within(screen.getByTestId('stay-search')).getByText('Ctrl+K')).toBeInTheDocument();
    press('n', 'KeyN');
    expect(await screen.findByTestId('where')).toHaveTextContent('/so-dinh-chi/new');
  });

  it('adds from a case only, and says so on the button (AC-29)', async () => {
    held.value = ['read:DiscontinuationEntry', 'write:DiscontinuationEntry'];
    open();
    await row('d1');
    expect(screen.getByTestId('stay-add-from-record')).toHaveTextContent('Thêm từ Vụ án');
    expect(screen.queryByText('Thêm từ Vụ việc')).not.toBeInTheDocument();
  });

  it('the right to write in the suspension register is no right to create here', async () => {
    held.value = ['read:DiscontinuationEntry', 'write:SuspensionEntry'];
    open();
    await row('d1');
    expect(screen.queryByTestId('stay-create')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-add-from-record')).not.toBeInTheDocument();
    press('n', 'KeyN');
    expect(where()).toBe('/so-dinh-chi');
  });

  it('is there with the right of this register', async () => {
    held.value = ['read:DiscontinuationEntry', 'write:DiscontinuationEntry'];
    open();
    fireEvent.click(await screen.findByTestId('stay-create'));
    expect(await screen.findByTestId('where')).toHaveTextContent('/so-dinh-chi/new');
  });

  it('Alt+R and its button read the list again, with the filters in force', async () => {
    open('/so-dinh-chi?sdc_tk=noiDung~zzqq&sdc_phan_loai=NGHIEM_TRONG');
    await screen.findByTestId('list-page-shell-table-empty-filtered');
    for (const read of [() => press('r', 'KeyR'), () => fireEvent.click(screen.getByTestId('stay-refresh'))]) {
      list.mockClear();
      read();
      await waitFor(() => expect(list).toHaveBeenCalled());
      expect(lastQuery()).toMatchObject({ tk: ['noiDung~zzqq'], severity: ['NGHIEM_TRONG'] });
    }
  });

  it('Ctrl+K puts the cursor in the search box', async () => {
    open();
    await row('d1');
    press('k', 'KeyK', { ctrlKey: true });
    expect(searchInput()).toHaveFocus();
  });
});

describe('the Excel import is opened from this register on its own sheet (AC-56, S-05)', () => {
  it('is offered to who holds the right to import into THIS register, with the sheet "Vụ án ĐC" chosen', async () => {
    held.value = ['read:DiscontinuationEntry', 'import:DiscontinuationEntry'];
    open();
    fireEvent.click(await screen.findByTestId('stay-import'));
    expect(await screen.findByTestId('stay-import-dialog')).toBeInTheDocument();
    expect(screen.getByTestId('stay-import-sheet-trigger')).toHaveTextContent('Vụ án ĐC');
    expect(screen.getByTestId('stay-import-history-open')).toBeInTheDocument();
  });

  it('is not offered with the right to import into the suspension register only', async () => {
    held.value = ['read:DiscontinuationEntry', 'import:SuspensionEntry'];
    open();
    await row('d1');
    expect(screen.queryByTestId('stay-import')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-import-history-open')).not.toBeInTheDocument();
  });
});

describe('the actions of a row and the click on a row (AC-03, M-08)', () => {
  it('offer what the server says of the row; the edit needs the right of THIS register', async () => {
    rows = [item({ can: { edit: false, delete: false, restore: true } })];
    held.value = ['read:DiscontinuationEntry', 'edit:SuspensionEntry'];
    open();
    const first = within(await row('d1'));
    expect(first.queryByTestId('btn-edit-d1')).not.toBeInTheDocument();
    expect(first.getByTestId('btn-view-d1')).toBeInTheDocument();
    expect(first.getByTestId('btn-restore-d1')).toBeInTheDocument();
    expect(first.queryByTestId('btn-delete-d1')).not.toBeInTheDocument();
  });

  it('"Phuc hoi" on a row opens the dialog of a case (Task 86): its own sentence, no status to choose, no incident read', async () => {
    vi.mocked(stayRegisterApi.get).mockResolvedValue({
      id: 'd1',
      incidentId: null,
      caseId: 'case1',
      recordKind: 'CASE',
      register: 'DISCONTINUATION',
      status: 'ACTIVE',
      previousStatus: 'DANG_DIEU_TRA',
      decisionDate: '2026-03-03T00:00:00.000Z',
      updatedAt: '2026-12-10T01:00:00.000Z',
      canRestore: true,
    } as never);
    open();
    fireEvent.click(within(await row('d1')).getByTestId('btn-restore-d1'));
    expect(await screen.findByTestId('restore-case-sentence')).toBeInTheDocument();
    expect(screen.queryByTestId('restore-target-sentence')).not.toBeInTheDocument();
    expect(get).not.toHaveBeenCalledWith(expect.stringContaining('/incidents/'));
  });

  it('the view and edit buttons go to the entry of this register', async () => {
    open();
    fireEvent.click(within(await row('d1')).getByTestId('btn-edit-d1'));
    expect(await screen.findByTestId('where')).toHaveTextContent('/so-dinh-chi/d1/edit');
  });

  it('a click on a row does what the administrator set for THIS register ("BAM_DONG_SO_DINH_CHI")', async () => {
    rowClick = 'SUA';
    open();
    await waitFor(() => expect(get).toHaveBeenCalledWith('/settings/giao-dien'));
    await waitFor(async () => expect(await row('d1')).toHaveClass('cursor-pointer'));
    fireEvent.click(within(await row('d1')).getByText('Trộm cắp tài sản có tổ chức'));
    expect(screen.getByTestId('where')).toHaveTextContent('/so-dinh-chi/d1/edit');
  });

  it('with nothing set the row opens the entry', async () => {
    open();
    fireEvent.click(within(await row('d1')).getByText('Trộm cắp tài sản có tổ chức'));
    expect(screen.getByTestId('where')).toHaveTextContent('/so-dinh-chi/d1');
  });
});

describe('the columns and the density a person keeps are those of this register', () => {
  it('a column hidden by this person is not drawn; the code cannot be hidden', async () => {
    layouts.list.mockResolvedValue({ data: { 'stay-discontinuation': { note: { hidden: true } } } });
    open();
    await row('d1');
    await waitFor(() => expect(headers()).toEqual(COLUMNS.filter((name) => name !== 'Ghi chú')));
    fireEvent.click(screen.getByTestId('btn-column-picker'));
    expect(screen.getByTestId('column-toggle-status')).toBeInTheDocument();
    expect(screen.queryByTestId('column-toggle-code')).not.toBeInTheDocument();
  });

  it('what the other register keeps does not change this one', async () => {
    layouts.list.mockResolvedValue({ data: { 'stay-suspension': { note: { hidden: true } } } });
    open();
    await row('d1');
    expect(headers()).toEqual(COLUMNS);
  });

  it('a column switched off and the density chosen are kept under this register\'s key', async () => {
    open();
    await row('d1');
    fireEvent.click(screen.getByTestId('btn-column-picker'));
    fireEvent.click(within(screen.getByTestId('column-toggle-note')).getByRole('checkbox'));
    await waitFor(() => expect(layouts.luu).toHaveBeenCalledWith('stay-discontinuation', { note: { hidden: true } }));
    fireEvent.click(within(screen.getByTestId('chon-mat-do')).getByRole('button', { name: 'Gọn' }));
    await waitFor(() => expect(densities.luu).toHaveBeenCalledWith('stay-discontinuation', 'gon'));
  });
});

describe('the bulk bar of the rows ticked (AC-03, AC-53)', () => {
  it('exports the rows ticked of THIS register, and shows the review button only with the right to review here', async () => {
    held.value = ['read:DiscontinuationEntry', 'recordReview:SuspensionEntry'];
    const view = open();
    const first = await row('d1');
    fireEvent.click(within(first).getByRole('checkbox'));
    expect(await screen.findByTestId('stay-bulk-bar')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-bulk-review')).not.toBeInTheDocument();
    view.unmount();

    held.value = ['read:DiscontinuationEntry', 'recordReview:DiscontinuationEntry'];
    open();
    fireEvent.click(within(await row('d1')).getByRole('checkbox'));
    expect(await screen.findByTestId('stay-bulk-review')).toBeInTheDocument();
  });
});

describe('back from the form (AC-16, AC-70)', () => {
  it('says the entry was saved and highlights its row', async () => {
    const view = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[{ pathname: '/so-dinh-chi', state: { stayEntrySaved: { id: 'd2', code: 'DC-2026-00002' } } }]}>
          <Routes>
            <Route path="/so-dinh-chi" element={<DiscontinuationRegisterListPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('stay-list-notice')).toHaveTextContent(L.list.saved('DC-2026-00002'));
    expect((await row('d2')).className).toContain('bg-');
    view.unmount();
  });
});
