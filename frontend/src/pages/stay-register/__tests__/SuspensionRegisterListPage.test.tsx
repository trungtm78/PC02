/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AxiosError, AxiosHeaders } from 'axios';
import { stayRegisterApi } from '@/features/stay-register/api';
import { STAY_SAVED_ROW_CLASS, listSearchFor, stayListSearchKey } from '@/features/stay-register/formModel';
import { api } from '@/lib/api';
import type {
  StayCardFilter,
  StayCardKey,
  StayEntryDetail,
  StayListItem,
  StayListQuery,
  StayListStats,
} from '@/features/stay-register/types';
import { datLaiCauHinhGiaoDienChoCaKiem } from '@/hooks/useCauHinhGiaoDien';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import SuspensionRegisterListPage from '../SuspensionRegisterListPage';
import { formatVNDateTime } from '@/lib/dates';

// The choices of the filter panel (teams, directories, articles, officers) are read through `api`; the column layout
// and the row density a person keeps have their own two clients.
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

// The page draws 20 rows of 19 cells and a panel of 20 boxes: in jsdom, with many files in parallel, one render takes
// longer than the 1 s an async query waits by default (see `testTimeout` in vite.config.ts). No case here times anything.
configure({ asyncUtilTimeout: 5000 });

const list = vi.mocked(stayRegisterApi.list);
const listStats = vi.mocked(stayRegisterApi.listStats);
const get = vi.mocked(api.get);
const { INCIDENT, CASE } = StayRecordKind;

/** The columns of AC-02, written from the SPEC: one tab per kind of record, after the column of the actions (AC-03). */
const INCIDENT_COLUMNS = [
  'Thao tác',
  'Mã',
  'Điều luật',
  'Tội danh',
  'Nội dung',
  'Ngày tiếp nhận',
  'Ngày xảy ra',
  'Phân loại',
  'QĐ phân công',
  'QĐ TĐC',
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
const CASE_COLUMNS = INCIDENT_COLUMNS.flatMap((name) => {
  if (name === 'QĐ phân công') return ['QĐ khởi tố vụ án'];
  return name === 'Phân loại' ? [name, 'Số bị can'] : [name];
});

function item(over: Partial<StayListItem> = {}): StayListItem {
  return {
    id: 'e1',
    code: 'TDC-2026-00001',
    register: StayRegisterKind.SUSPENSION,
    recordKind: INCIDENT,
    status: 'ACTIVE',
    crimeAbbreviation: 'TCTS',
    content: 'Mất xe máy tại chợ',
    receivedOn: '2026-01-05T00:00:00.000Z',
    occurredOn: '2025-12-30T00:00:00.000Z',
    severity: 'IT_NGHIEM_TRONG',
    assignmentDecisionNumber: 'PC-77',
    assignmentDecisionDate: '2026-01-06T00:00:00.000Z',
    prosecutionDecisionNumber: null,
    prosecutionDecisionDate: null,
    decisionNumber: 'TDC-99',
    decisionDate: '2026-03-15T00:00:00.000Z',
    legalBasisClause: 'điểm a khoản 1 Điều 229',
    legalBasisContent: 'Chưa xác định được bị can',
    limitationEndsOn: '2031-12-29T00:00:00.000Z',
    limitationMode: 'AUTO',
    alert: null,
    can: { edit: true, delete: true, restore: true },
    incidentId: 'inc1',
    custodyOfficerName: null,
    note: 'Chờ giám định',
    crime: { articleNo: 173, name: 'Tội trộm cắp tài sản' },
    fileStatus: { name: 'Kiểm diện' },
    resolutionResult: { name: 'Chuyển Viện kiểm sát' },
    assignedTeam: { name: 'Đội 2' },
    custodyOfficer: { firstName: 'An', lastName: 'Nguyễn Văn', username: 'annv' },
    reviews: [{ reviewedOn: '2026-05-05T00:00:00.000Z' }],
    _count: { accused: 0 },
    maskedCells: [],
    ...over,
  } as StayListItem;
}

const EMPTY_CELLS: Partial<StayListItem> = {
  crime: null,
  crimeAbbreviation: null,
  content: null,
  severity: null,
  assignmentDecisionNumber: null,
  assignmentDecisionDate: null,
  decisionNumber: null,
  legalBasisClause: null,
  legalBasisContent: null,
  limitationEndsOn: null,
  fileStatus: null,
  resolutionResult: null,
  assignedTeam: null,
  custodyOfficer: null,
  reviews: [],
  note: null,
};

/** The rows each kind of record holds; the mock pages them as the server does (20 a page). */
let rows: Record<StayRecordKind, StayListItem[]>;

/** The entries the mock holds as archived (the row carries no flag of it). */
let archivedIds: Set<string>;

/** The dimensions a card stands for, applied to a row as the server applies them. */
function underCard(row: StayListItem, q: Partial<StayCardFilter>) {
  if (q.reviewOverdue !== undefined && !!row.reviewOverdue !== q.reviewOverdue) return false;
  if ((q.archived ?? false) !== archivedIds.has(row.id)) return false;
  if (q.status && !q.status.includes(row.status)) return false;
  if (q.alertLevel && !(row.alert && q.alertLevel.includes(row.alert.level))) return false;
  if (q.linked !== undefined && (!row.incidentId && !row.caseId) === q.linked) return false;
  return true;
}

function answer(q: StayListQuery) {
  // The search by code (`ma~…`) the list uses to pin an entry just saved; any other tag finds nothing here.
  const byCode = q.tk?.length === 1 && q.tk[0].startsWith('ma~') ? q.tk[0].slice(3) : null;
  const all =
    byCode !== null
      ? rows[q.recordKind].filter((r) => r.code === byCode)
      : q.tk?.length
        ? []
        : rows[q.recordKind].filter((r) => underCard(r, q));
  const page = q.page ?? 1;
  return Promise.resolve({ items: all.slice((page - 1) * 20, page * 20), total: all.length, page, pageSize: 20 });
}

/** The cards of AC-04 as the server declares them: the filter of the list each one stands for. */
const CARD_FILTERS: Record<StayCardKey, StayCardFilter | null> = {
  active: { status: ['ACTIVE'] },
  expiringSoon: { alertLevel: ['GREEN', 'YELLOW', 'RED'] },
  expired: { alertLevel: ['EXPIRED'] },
  reviewOverdue: null,
  unlinked: { linked: false },
  restored: { status: ['RESTORED'] },
  archived: { archived: true },
};
const CARD_KEYS = Object.keys(CARD_FILTERS) as StayCardKey[];

/** One answer for the cards: each number is the number of rows of the list under that card's filter. */
function statsAnswer(q: Omit<StayListQuery, 'page'>): Promise<StayListStats> {
  const held = q.tk?.length ? [] : rows[q.recordKind];
  return Promise.resolve({
    cards: CARD_KEYS.map((key) => {
      const filter = CARD_FILTERS[key];
      return { key, count: filter ? held.filter((r) => underCard(r, filter)).length : 0, filter };
    }),
    recordKinds: { INCIDENT: rows.INCIDENT.length, CASE: rows.CASE.length },
  });
}

/** What the administrator set for a click on a row of the register; `null` = nothing kept, the default of the code. */
let rowClick: string | null;

/** The choices of the filter panel, the screen settings and the incident of the restore, as their routes answer them. */
function choices(url: string, config?: { params?: { type?: string } }) {
  if (url === '/settings/giao-dien') {
    return Promise.resolve({ data: { success: true, data: rowClick ? { BAM_DONG_SO_TAM_DINH_CHI: rowClick } : {} } });
  }
  if (url === '/incidents/inc1') {
    return Promise.resolve({ data: { data: { id: 'inc1', code: 'VV-2026-00007', investigatorId: 'u1' } } });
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
    return Promise.resolve({
      data: { data: [{ id: 'cr1', code: '173', name: 'Tội trộm cắp tài sản', articleNo: 173 }] },
    });
  return Promise.resolve({ data: [] });
}

function refusal(status: number, code?: string) {
  const headers = new AxiosHeaders();
  return new AxiosError('refused', 'ERR', undefined, null, {
    status,
    statusText: '',
    headers,
    config: { headers },
    data: code ? { code } : {},
  });
}

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + decodeURIComponent(search)}</output>;
}

function RecordStub() {
  const navigate = useNavigate();
  const back = () =>
    navigate(
      '/so-tam-dinh-chi' + listSearchFor(sessionStorage.getItem(stayListSearchKey('SUSPENSION')) ?? '', INCIDENT),
    );
  return (
    <>
      <Where />
      <button type="button" onClick={() => navigate(-1)}>
        browser back
      </button>
      <button type="button" onClick={back}>
        form back
      </button>
    </>
  );
}

function open(entry: string | { pathname: string; search?: string; state: unknown } = '/so-tam-dinh-chi') {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path="/so-tam-dinh-chi"
            element={
              <>
                <SuspensionRegisterListPage />
                <Where />
              </>
            }
          />
          <Route path="/so-tam-dinh-chi/new" element={<Where />} />
          <Route path="/so-tam-dinh-chi/:id" element={<RecordStub />} />
          <Route path="/so-tam-dinh-chi/:id/edit" element={<Where />} />
          <Route path="/dashboard" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const row = (id: string) => screen.findByTestId(`stay-row-${id}`);
// The first cell of every row is the tick box of the bulk bar (AC-53): not one of the columns of AC-02.
const columnHeaders = () =>
  screen.getAllByRole('columnheader').filter((th) => !th.querySelector('input[type="checkbox"]'));
const headers = () => columnHeaders().map((th) => th.textContent?.trim());
const tab = (kind: StayRecordKind) => screen.getByTestId(`tab-${kind}`);
const tagBox = () => screen.getByTestId('o-tim-kiem-the');
const where = () => screen.getByTestId('where').textContent ?? '';

beforeEach(() => {
  held.value = null;
  rows = {
    INCIDENT: [item()],
    CASE: [
      item({
        id: 'c1',
        code: 'TDC-2026-00002',
        recordKind: CASE,
        prosecutionDecisionNumber: 'KT-88',
        prosecutionDecisionDate: '2026-01-07T00:00:00.000Z',
        _count: { accused: 2 },
      }),
      item({ id: 'c2', code: 'TDC-2026-00003', recordKind: CASE }),
    ],
  };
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

describe('the list of the suspension register', () => {
  it('shows the columns of incidents, with their values as words and days (AC-02)', async () => {
    open();
    const first = await row('e1');
    expect(headers()).toEqual(INCIDENT_COLUMNS);
    for (const text of [
      'TDC-2026-00001',
      'Điều 173 · Tội trộm cắp tài sản',
      'TCTS',
      'Mất xe máy tại chợ',
      '05/01/2026',
      '30/12/2025',
      'Ít nghiêm trọng',
      'PC-77',
      '06/01/2026',
      'TDC-99',
      '15/03/2026',
      'điểm a khoản 1 Điều 229',
      'Chưa xác định được bị can',
      '29/12/2031',
      'Kiểm diện',
      'Chuyển Viện kiểm sát',
      'Đội 2',
      'Nguyễn Văn An',
      '05/05/2026',
      'Đang hiệu lực',
      'Chờ giám định',
    ]) {
      expect(within(first).getByText(text)).toBeInTheDocument();
    }
  });

  it('the custody unit of a stopped team still shows, with "(đã ngừng)"; a working team shows its plain name (E-05, AC-110)', async () => {
    rows.INCIDENT = [
      item({ id: 'old-unit', assignedTeam: { name: 'Đội cũ', status: 'INACTIVE' } }),
      item({ id: 'live-unit', assignedTeam: { name: 'Đội mới', status: 'ACTIVE' } }),
    ];
    open();
    const old = await row('old-unit');
    expect(within(old).getByText(L.unitStopped('Đội cũ'))).toBeInTheDocument();
    const live = await row('live-unit');
    expect(within(live).getByText('Đội mới')).toBeInTheDocument();
  });

  it('empty cells show a dash, and a typed officer name stands for a missing account', async () => {
    rows.INCIDENT = [
      item({ id: 'bare', ...EMPTY_CELLS }),
      item({ id: 'typed', custodyOfficer: null, custodyOfficerName: 'Lý Quốc Bảo' }),
    ];
    open();
    const bare = await row('bare');
    // Every cell but the actions, the code, the status, the limitation (said in words) and the three days kept
    // (receipt, occurrence, decision).
    expect(within(bare).getAllByText('—').length).toBe(INCIDENT_COLUMNS.length - 7);
    expect(within(bare).getByText(L.list.limitation.insufficient)).toBeInTheDocument();
    expect(within(await row('typed')).getByText('Lý Quốc Bảo')).toBeInTheDocument();
  });

  it('shows the columns of cases: the prosecution decision in place of the assignment one, and the accused', async () => {
    open();
    await row('e1');
    fireEvent.click(tab(CASE));
    const first = await row('c1');
    expect(headers()).toEqual(CASE_COLUMNS);
    expect(within(first).getByText('KT-88')).toBeInTheDocument();
    expect(within(first).getByText('07/01/2026')).toBeInTheDocument();
    expect(within(first).getByTestId('stay-accused-count')).toHaveTextContent('2');
    expect(within(first).queryByText('PC-77')).not.toBeInTheDocument();
    expect(where()).toContain('stdc_loai=CASE');
  });

  it('names the "add from a record" button after the kind of record of the tab (AC-29)', async () => {
    open();
    await row('e1');
    expect(screen.getByTestId('stay-add-from-record')).toHaveTextContent('Thêm từ Vụ việc');
    fireEvent.click(tab(CASE));
    await row('c1');
    expect(screen.getByTestId('stay-add-from-record')).toHaveTextContent('Thêm từ Vụ án');
    fireEvent.click(screen.getByTestId('stay-add-from-record'));
    expect(await screen.findByRole('dialog', { name: 'Thêm từ Vụ án' })).toBeInTheDocument();
  });

  it('names each tab with the number of its rows, asked of the server once per kind', async () => {
    open();
    await row('e1');
    await waitFor(() => expect(tab(CASE)).toHaveTextContent('Vụ án (2)'));
    expect(tab(INCIDENT)).toHaveTextContent('Vụ việc (1)');
    expect(list.mock.calls.map(([q]) => q)).toEqual([
      { register: 'SUSPENSION', recordKind: INCIDENT },
      { register: 'SUSPENSION', recordKind: CASE },
    ]);
  });

  it('opens an entry from its code', async () => {
    open();
    fireEvent.click(within(await row('e1')).getByRole('link', { name: L.list.open('TDC-2026-00001') }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/e1');
  });

  it('pages by 20, on the address; a page past the end goes back to the first', async () => {
    rows.INCIDENT = Array.from({ length: 21 }, (_, n) => item({ id: `p${n}`, code: `TDC-2026-${n}` }));
    const view = open();
    await row('p0');
    // Asked inside the pagination: a query by role over 20 rows and the panel takes seconds in jsdom.
    fireEvent.click(within(screen.getByTestId('list-page-shell-pagination')).getByRole('button', { name: /Sau/ }));
    await row('p20');
    expect(where()).toContain('stdc_page=2');
    expect(tab(INCIDENT)).toHaveTextContent('Vụ việc (21)');
    view.unmount();

    open('/so-tam-dinh-chi?stdc_page=9');
    await row('p0');
    expect(where()).not.toContain('stdc_page');
  });

  it('a change of tab starts at the first page', async () => {
    rows.INCIDENT = Array.from({ length: 21 }, (_, n) => item({ id: `p${n}`, code: `TDC-2026-${n}` }));
    open('/so-tam-dinh-chi?stdc_page=2');
    await row('p20');
    fireEvent.click(tab(CASE));
    await row('c1');
    expect(where()).not.toContain('stdc_page');
  });
});

describe('the three empty states of the list are three different answers (AC-09, QR-26)', () => {
  const emptyState = () => screen.findByTestId('list-page-shell-table-empty');

  it('no entry yet: says so for the kind of the tab, with the create button', async () => {
    rows = { INCIDENT: [], CASE: [] };
    open();
    const state = await emptyState();
    // Only ACTIVE entries are listed by default: the register may hold ended ones.
    expect(state).toHaveTextContent('Sổ chưa có bản ghi Vụ việc nào đang hiệu lực');
    expect(state).toHaveTextContent('Trạng thái bản ghi');
    fireEvent.click(within(state).getByRole('button', { name: L.list.create }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/new');
  });

  it('nothing for the search tags: says so, shows the tags, and clearing them keeps the tab', async () => {
    open('/so-tam-dinh-chi?stdc_loai=CASE&stdc_tk=noiDung~zzqq');
    const state = await screen.findByTestId('list-page-shell-table-empty-filtered');
    expect(state).toHaveTextContent('Không có kết quả phù hợp bộ lọc');
    expect(tagBox()).toHaveTextContent('zzqq');
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ recordKind: CASE, tk: ['noiDung~zzqq'] }));
    // The numbers of the tabs are those of the filtered list.
    await waitFor(() => expect(tab(INCIDENT)).toHaveTextContent('Vụ việc (0)'));
    fireEvent.click(within(state).getByRole('button', { name: 'Xóa bộ lọc' }));
    await row('c1');
    expect(tagBox()).not.toHaveTextContent('zzqq');
    expect(where()).toContain('stdc_loai=CASE');
  });

  it('one tag can be taken away on its own', async () => {
    open('/so-tam-dinh-chi?stdc_tk=noiDung~zzqq');
    await screen.findByTestId('list-page-shell-table-empty-filtered');
    fireEvent.click(within(tagBox()).getByRole('button', { name: /Bỏ thẻ/ }));
    await row('e1');
    expect(where()).not.toContain('stdc_tk');
  });

  it('a failed load is said as such, never as an empty register, with a retry', async () => {
    list.mockRejectedValue(new Error('Network Error'));
    open();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(L.list.loadFailed);
    expect(screen.queryByTestId('list-page-shell-table-empty')).not.toBeInTheDocument();
    expect(tab(INCIDENT)).toHaveTextContent('Vụ việc (—)');
    expect(tab(CASE)).toHaveTextContent('Vụ án (—)');

    list.mockImplementation(answer);
    fireEvent.click(within(alert).getByRole('button', { name: L.list.retry }));
    await row('e1');
    await waitFor(() => expect(tab(CASE)).toHaveTextContent('Vụ án (2)'));
  });

  it('a refusal is "not allowed", not a failure to try again', async () => {
    list.mockRejectedValue(refusal(403));
    open();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(L.list.forbidden);
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('the cards of the register (AC-04)', () => {
  const red = { level: 'RED', timeLeft: { kind: 'REMAINING', months: 0, days: 5 } } as const;
  const expired = { level: 'EXPIRED', timeLeft: { kind: 'OVERDUE', days: 12 } } as const;
  const card = (key: StayCardKey) => screen.getByTestId(`stay-card-${key}`);
  const number = (key: StayCardKey) => within(card(key)).getByText(/^\d+$/).textContent;
  /** The last list asked for the incidents (the other tab's list is asked too, and may come last). */
  const lastIncidentList = () => list.mock.calls.map(([q]) => q).filter((q) => q.recordKind === INCIDENT).at(-1);

  beforeEach(() => {
    rows.INCIDENT = [
      item({ id: 'a1', code: 'TDC-2026-00011', alert: red }),
      item({ id: 'a2', code: 'TDC-2026-00012', alert: expired }),
      item({ id: 'a3', code: 'TDC-2026-00013', incidentId: null }),
      item({ id: 'r1', code: 'TDC-2026-00014', status: 'RESTORED' }),
      item({ id: 'z1', code: 'TDC-2026-00015', status: 'EXPIRED' }),
    ];
    archivedIds = new Set(['z1']);
  });

  it('shows the seven cards in the order of the SPEC, each with the number the server counted', async () => {
    open();
    await screen.findByTestId('stay-card-active');
    await waitFor(() => expect(number('active')).toBe('3'));
    const labels = screen.getAllByTestId(/^stay-card-/).map((el) => el.textContent?.replace(/\d+$/, ''));
    expect(labels).toEqual(CARD_KEYS.map((key) => L.list.cards[key]));
    expect([number('expiringSoon'), number('expired'), number('reviewOverdue'), number('unlinked'), number('restored')]).toEqual(
      ['1', '1', '0', '1', '1'],
    );
    expect(number('archived')).toBe('1');
    expect(listStats).toHaveBeenCalledWith({ register: 'SUSPENSION', recordKind: INCIDENT });
  });

  it('the card with no filter yet is shown but cannot be clicked', async () => {
    open();
    await waitFor(() => expect(number('reviewOverdue')).toBe('0'));
    expect(card('reviewOverdue').tagName).toBe('DIV');
    expect(card('expired').tagName).toBe('BUTTON');
  });

  it('a click on a card writes it on the address and lists the rows it counted', async () => {
    open();
    await waitFor(() => expect(number('expired')).toBe('1'));
    fireEvent.click(card('expired'));
    await waitFor(() => expect(screen.queryByTestId('stay-row-a1')).not.toBeInTheDocument());
    await row('a2');
    expect(where()).toContain('stdc_the=expired');
    expect(lastIncidentList()).toMatchObject({ alertLevel: ['EXPIRED'] });
    expect(card('expired')).toHaveAttribute('aria-pressed', 'true');
    // The number on the card is the number of rows it shows (AC-04), the export says the same.
    expect(within(screen.getByTestId('stay-list-table')).getAllByTestId(/^stay-row-/)).toHaveLength(Number(number('expired')));
    expect(screen.getByTestId('stay-export-matched')).toHaveTextContent('1');
  });

  it('every card lists as many rows as it says (the number is the list)', async () => {
    open();
    await waitFor(() => expect(number('active')).toBe('3'));
    for (const key of CARD_KEYS.filter((k) => CARD_FILTERS[k])) {
      const said = Number(number(key));
      fireEvent.click(card(key));
      await waitFor(() => expect(where()).toContain(`stdc_the=${key}`));
      if (said === 0) await screen.findByTestId('list-page-shell-table-empty-filtered');
      else await waitFor(() => expect(within(screen.getByTestId('stay-list-table')).getAllByTestId(/^stay-row-/)).toHaveLength(said));
    }
  });

  it('the archived card asks for the archived entries', async () => {
    open();
    await waitFor(() => expect(number('archived')).toBe('1'));
    fireEvent.click(card('archived'));
    await waitFor(() => expect(screen.queryByTestId('stay-row-a1')).not.toBeInTheDocument());
    await row('z1');
    expect(lastIncidentList()).toMatchObject({ archived: true });
    expect(screen.queryByTestId('stay-row-a1')).not.toBeInTheDocument();
  });

  it('a click on the chosen card takes it away', async () => {
    open('/so-tam-dinh-chi?stdc_the=restored');
    await row('r1');
    expect(card('restored')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(card('restored'));
    await row('a1');
    expect(where()).not.toContain('stdc_the');
    expect(card('restored')).toHaveAttribute('aria-pressed', 'false');
  });

  it('the page goes back to the first when a card is chosen', async () => {
    rows.INCIDENT = Array.from({ length: 21 }, (_, n) => item({ id: `p${n}`, code: `TDC-2026-${n}`, alert: red }));
    open('/so-tam-dinh-chi?stdc_page=2');
    await row('p20');
    fireEvent.click(await screen.findByTestId('stay-card-expiringSoon'));
    await row('p0');
    expect(where()).not.toContain('stdc_page');
  });

  it('a card replaces the status, alert and link boxes of the panel it stands for, keeps the others', async () => {
    open('/so-tam-dinh-chi?stdc_status=RESTORED&stdc_canh_bao=RED&stdc_gan_ho_so=false&stdc_phan_loai=IT_NGHIEM_TRONG');
    // The numbers of the cards do not move with the boxes of the panel the cards replace.
    await waitFor(() => expect(number('expired')).toBe('1'));
    fireEvent.click(card('expired'));
    await waitFor(() => expect(where()).toContain('stdc_the=expired'));
    expect(where()).not.toMatch(/stdc_(status|canh_bao|gan_ho_so)/);
    expect(where()).toContain('stdc_phan_loai=IT_NGHIEM_TRONG');
    await waitFor(() => expect(lastIncidentList()).toMatchObject({ alertLevel: ['EXPIRED'], severity: ['IT_NGHIEM_TRONG'] }));
    expect(lastIncidentList()).not.toHaveProperty('status');
    expect(lastIncidentList()).not.toHaveProperty('linked');
  });

  it('a card replaces the "quá kỳ rà soát" box too, so it lists as many rows as it says (AC-04)', async () => {
    rows.INCIDENT = [
      item({ id: 'due', code: 'TDC-2026-00031', alert: expired, reviewOverdue: true }),
      item({ id: 'fresh', code: 'TDC-2026-00032', alert: expired, reviewOverdue: false }),
    ];
    open('/so-tam-dinh-chi?stdc_qua_ky_ra_soat=true');
    await row('due');
    await waitFor(() => expect(number('expired')).toBe('2'));
    fireEvent.click(card('expired'));
    await row('fresh');
    expect(within(screen.getByTestId('stay-list-table')).getAllByTestId(/^stay-row-/)).toHaveLength(2);
    expect(where()).toContain('stdc_the=expired');
    expect(where()).not.toContain('stdc_qua_ky_ra_soat');
    expect(lastIncidentList()).not.toHaveProperty('reviewOverdue');
  });

  it('the "quá kỳ rà soát" box chosen later wins over the card', async () => {
    open('/so-tam-dinh-chi?stdc_the=expired&stdc_qua_ky_ra_soat=false');
    await row('a1');
    await waitFor(() => expect(where()).not.toContain('stdc_the'));
    expect(lastIncidentList()).toMatchObject({ reviewOverdue: false });
    expect(lastIncidentList()).not.toHaveProperty('alertLevel');
  });

  it('a box of the panel chosen later wins over the card: the card goes off the address', async () => {
    open('/so-tam-dinh-chi?stdc_the=expired&stdc_status=RESTORED');
    await row('r1');
    await waitFor(() => expect(where()).not.toContain('stdc_the'));
    expect(list).not.toHaveBeenCalledWith(expect.objectContaining({ alertLevel: ['EXPIRED'] }));
    expect(lastIncidentList()).toMatchObject({ status: ['RESTORED'] });
  });

  it('a card the screen does not know is no card', async () => {
    open('/so-tam-dinh-chi?stdc_the=nonsense');
    await row('a1');
    expect(list).toHaveBeenCalledWith({ register: 'SUSPENSION', recordKind: INCIDENT });
    for (const key of CARD_KEYS) expect(card(key)).not.toHaveAttribute('aria-pressed', 'true');
  });

  it('the numbers follow the tags and the panel, not the card, the page nor the order', async () => {
    open('/so-tam-dinh-chi?stdc_the=expired&stdc_page=1&stdc_phan_loai=IT_NGHIEM_TRONG&stdc_sort=code');
    await row('a2');
    await waitFor(() => expect(listStats).toHaveBeenCalled());
    expect(listStats).toHaveBeenLastCalledWith({
      register: 'SUSPENSION',
      recordKind: INCIDENT,
      severity: ['IT_NGHIEM_TRONG'],
    });
  });

  it('the number on the other tab is that of the list under the same card', async () => {
    rows.CASE = [item({ id: 'c1', code: 'TDC-2026-00021', recordKind: CASE, alert: expired }), item({ id: 'c2', recordKind: CASE })];
    open('/so-tam-dinh-chi?stdc_the=expired');
    await row('a2');
    await waitFor(() => expect(tab(CASE)).toHaveTextContent('Vụ án (1)'));
    fireEvent.click(tab(CASE));
    await row('c1');
    expect(where()).toContain('stdc_the=expired');
    expect(where()).toContain('stdc_loai=CASE');
  });

  it('no row under the chosen card is "no result", with the way out, never "no entry yet"', async () => {
    rows.INCIDENT = [item({ id: 'a1' })];
    open('/so-tam-dinh-chi?stdc_the=restored');
    const state = await screen.findByTestId('list-page-shell-table-empty-filtered');
    expect(state).toHaveTextContent('Không có kết quả phù hợp bộ lọc');
    expect(screen.queryByTestId('list-page-shell-table-empty')).not.toBeInTheDocument();
    fireEvent.click(within(state).getByRole('button', { name: 'Xóa bộ lọc' }));
    await row('a1');
    expect(where()).not.toContain('stdc_the');
  });

  it('"Xóa lọc" takes the card away and keeps the tab', async () => {
    open('/so-tam-dinh-chi?stdc_loai=CASE&stdc_the=expired');
    await screen.findByTestId('list-page-shell-table-empty-filtered');
    fireEvent.click(screen.getByTestId('list-page-shell-reset-filters'));
    await row('c1');
    expect(where()).toContain('stdc_loai=CASE');
    expect(where()).not.toContain('stdc_the');
  });

  it('cards that could not be read say so: dashes, never a 0, no click, and a way to ask again', async () => {
    listStats.mockRejectedValue(new Error('Network Error'));
    open();
    const banner = await screen.findByTestId('stay-cards-error');
    expect(banner).toHaveTextContent(L.list.cardsFailed);
    for (const key of CARD_KEYS) {
      expect(within(card(key)).getByText('—')).toBeInTheDocument();
      expect(card(key)).not.toHaveTextContent(/\d/);
    }
    fireEvent.click(card('expired'));
    expect(where()).not.toContain('stdc_the');
    // The rows are there: only the numbers of the cards are missing.
    await row('a1');

    listStats.mockImplementation(statsAnswer);
    fireEvent.click(within(banner).getByRole('button', { name: L.list.retry }));
    await waitFor(() => expect(number('active')).toBe('3'));
    expect(screen.queryByTestId('stay-cards-error')).not.toBeInTheDocument();
  });

  it('a card in the address with its numbers unread says the list could not be read, not that it is empty', async () => {
    listStats.mockRejectedValue(new Error('Network Error'));
    open('/so-tam-dinh-chi?stdc_the=expired');
    const alert = await screen.findByText(L.list.loadFailed);
    expect(alert).toBeInTheDocument();
    expect(screen.queryByTestId('list-page-shell-table-empty')).not.toBeInTheDocument();
    expect(screen.queryByTestId('list-page-shell-table-empty-filtered')).not.toBeInTheDocument();
    // The rows asked for are not guessed: no list without the card's filter is asked while the card is on.
    expect(list).not.toHaveBeenCalledWith(expect.objectContaining({ recordKind: INCIDENT }));
  });

  it('the cards are not asked for when the register is refused', async () => {
    list.mockRejectedValue(refusal(403));
    open();
    await screen.findByText(L.list.forbidden);
    expect(screen.queryByTestId('stay-card-active')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stay-cards-error')).not.toBeInTheDocument();
  });
});

describe('the create button follows the write permission of the register', () => {
  it('is there with the permission', async () => {
    held.value = ['read:SuspensionEntry', 'write:SuspensionEntry'];
    open();
    fireEvent.click(await screen.findByTestId('stay-create'));
    expect(await screen.findByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/new');
  });

  it('is not there without it, neither in the header nor in the empty register', async () => {
    held.value = ['read:SuspensionEntry', 'write:DiscontinuationEntry'];
    rows = { INCIDENT: [], CASE: [] };
    open();
    const state = await screen.findByTestId('list-page-shell-table-empty');
    expect(state).toHaveTextContent(L.list.emptyReadOnly);
    expect(state).toHaveTextContent('Chưa có bản ghi nào đang hiệu lực');
    expect(state).toHaveTextContent('đang hiệu lực');
    expect(state).toHaveTextContent('Trạng thái bản ghi');
    expect(screen.queryByTestId('stay-create')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: L.list.create })).not.toBeInTheDocument();
  });
});

describe('back from the form (AC-16, AC-70)', () => {
  it('says the entry was saved and highlights its row', async () => {
    rows.INCIDENT = [item(), item({ id: 'e2', code: 'TDC-2026-00042' })];
    open({
      pathname: '/so-tam-dinh-chi',
      search: '?stdc_loai=INCIDENT',
      state: { stayEntrySaved: { id: 'e2', code: 'TDC-2026-00042' } },
    });
    expect(await screen.findByTestId('stay-list-notice')).toHaveTextContent(L.list.saved('TDC-2026-00042'));
    expect(await row('e2')).toHaveClass(STAY_SAVED_ROW_CLASS);
    expect(await row('e1')).not.toHaveClass(STAY_SAVED_ROW_CLASS);
  });

  it('brings the highlighted row into view: a row low on the page is not left below the fold (AC-16)', async () => {
    const scrolled = vi.fn();
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrolled;
    try {
      rows.INCIDENT = Array.from({ length: 12 }, (_, i) =>
        item({ id: `r${i + 1}`, code: `TDC-2026-${String(i + 1).padStart(5, '0')}` }),
      );
      open({
        pathname: '/so-tam-dinh-chi',
        search: '?stdc_loai=INCIDENT',
        state: { stayEntrySaved: { id: 'r11', code: 'TDC-2026-00011' } },
      });
      const saved = await row('r11');
      await waitFor(() => expect(scrolled).toHaveBeenCalled());
      expect(scrolled.mock.contexts).toEqual([saved]);
    } finally {
      Element.prototype.scrollIntoView = before;
    }
  });

  it('says the entry was deleted', async () => {
    open({ pathname: '/so-tam-dinh-chi', state: { stayEntryDeleted: { code: 'TDC-2026-00009' } } });
    expect(await screen.findByTestId('stay-list-notice')).toHaveTextContent(L.list.deleted('TDC-2026-00009'));
  });

  it('an entry saved past page 1 (more than 20 rows) is pinned on top of page 1, and the notice says so (I-2)', async () => {
    rows.INCIDENT = Array.from({ length: 25 }, (_, i) =>
      item({ id: `r${i + 1}`, code: `TDC-2026-${String(i + 1).padStart(5, '0')}` }),
    );
    open({
      pathname: '/so-tam-dinh-chi',
      search: '?stdc_loai=INCIDENT',
      state: { stayEntrySaved: { id: 'r25', code: 'TDC-2026-00025' } },
    });
    const pinned = await row('r25');
    expect(pinned).toHaveClass(STAY_SAVED_ROW_CLASS);
    expect(await screen.findByTestId('stay-list-notice')).toHaveTextContent(L.list.savedPinned('TDC-2026-00025'));
    const ids = screen.getAllByTestId(/^stay-row-/).map((r) => r.getAttribute('data-testid'));
    expect(ids[0]).toBe('stay-row-r25');
    expect(ids).toHaveLength(21);
  });

  it('a saved entry pinned under filters is not said to fail them: it may match and sit on another page', async () => {
    rows.INCIDENT = Array.from({ length: 25 }, (_, i) =>
      item({ id: `r${i + 1}`, code: `TDC-2026-${String(i + 1).padStart(5, '0')}` }),
    );
    open({
      pathname: '/so-tam-dinh-chi',
      search: '?stdc_loai=INCIDENT&stdc_canh_bao=RED',
      state: { stayEntrySaved: { id: 'r25', code: 'TDC-2026-00025' } },
    });
    expect(await row('r25')).toHaveClass(STAY_SAVED_ROW_CLASS);
    const notice = screen.getByTestId('stay-list-notice');
    expect(notice).toHaveTextContent('không nằm ở trang đầu của danh sách đang xem (do bộ lọc hoặc thứ tự sắp xếp)');
    expect(notice).not.toHaveTextContent('không khớp');
  });

  it('keeps where the list is, for the form to come back to it (I-4)', async () => {
    sessionStorage.clear();
    open('/so-tam-dinh-chi?stdc_loai=CASE&stdc_page=1');
    await row('c1');
    expect(sessionStorage.getItem('stay-register:list-search:SUSPENSION')).toBe('?stdc_loai=CASE&stdc_page=1');
  });

  it('opened plainly, says nothing and highlights nothing', async () => {
    open();
    expect(await row('e1')).not.toHaveClass(STAY_SAVED_ROW_CLASS);
    expect(screen.queryByTestId('stay-list-notice')).not.toBeInTheDocument();
  });
});

describe('the words of the status', () => {
  it('are those the server uses for the same codes (search and export)', () => {
    const file = resolve(
      dirname(fileURLToPath(import.meta.url)),
      '../../../../../backend/src/common/constants/status-labels.constants.ts',
    );
    const block = readFileSync(file, 'utf8').match(/STAY_ENTRY_STATUS_LABEL[^{]*\{([\s\S]*?)\};/)?.[1] ?? '';
    const server = Object.fromEntries(
      [...block.matchAll(/StayEntryStatus\.([A-Z_]+)\]:\s*'([^']+)'/g)].map((m) => [m[1], m[2]]),
    );
    expect(Object.keys(server).length).toBeGreaterThanOrEqual(6);
    expect(L.status).toEqual(server);
  });
});

const searchInput = () => within(tagBox()).getByRole('combobox');
const press = (key: string, code: string, extra: Record<string, boolean> = { altKey: true }) =>
  fireEvent.keyDown(document.body, { key, code, ...extra });
/** The query of the last page asked for one kind of record. */
const lastQuery = (kind: StayRecordKind = INCIDENT) =>
  list.mock.calls
    .map(([q]) => q)
    .filter((q) => q.recordKind === kind)
    .at(-1);
const choose = (testId: string, value: string) => {
  fireEvent.click(screen.getByTestId(`${testId}-trigger`));
  fireEvent.click(screen.getByTestId(`${testId}-option-${value}`));
};
const apply = () => fireEvent.click(screen.getByTestId('btn-apply-filters'));

describe('the shortcuts of the list (AC-03)', () => {
  it('shows their chips: a new entry, reading again, the search box', async () => {
    open();
    await row('e1');
    expect(within(screen.getByTestId('stay-create')).getByText('Alt+N')).toBeInTheDocument();
    expect(within(screen.getByTestId('stay-refresh')).getByText('Alt+R')).toBeInTheDocument();
    expect(within(screen.getByTestId('stay-search')).getByText('Ctrl+K')).toBeInTheDocument();
  });

  it('Alt+N opens the form of a new entry', async () => {
    open();
    await row('e1');
    press('n', 'KeyN');
    expect(await screen.findByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/new');
  });

  it('Alt+N does nothing for a person who may only read', async () => {
    held.value = ['read:SuspensionEntry'];
    open();
    await row('e1');
    press('n', 'KeyN');
    expect(where()).toBe('/so-tam-dinh-chi');
  });

  it('Alt+R and its button read the list again, with the filters in force', async () => {
    open('/so-tam-dinh-chi?stdc_tk=noiDung~zzqq&stdc_phan_loai=NGHIEM_TRONG');
    await screen.findByTestId('list-page-shell-table-empty-filtered');
    for (const read of [() => press('r', 'KeyR'), () => fireEvent.click(screen.getByTestId('stay-refresh'))]) {
      list.mockClear();
      read();
      await waitFor(() => expect(list).toHaveBeenCalled());
      expect(lastQuery()).toMatchObject({ tk: ['noiDung~zzqq'], severity: ['NGHIEM_TRONG'] });
      expect(where()).toContain('stdc_phan_loai=NGHIEM_TRONG');
    }
  });

  it('Ctrl+K puts the cursor in the search box', async () => {
    open();
    await row('e1');
    expect(searchInput()).not.toHaveFocus();
    press('k', 'KeyK', { ctrlKey: true });
    expect(searchInput()).toHaveFocus();
  });
});

describe('the tag search (AC-03)', () => {
  it('a text typed and chosen is written on the address, sent, and counted as a filter', async () => {
    open('/so-tam-dinh-chi?stdc_page=2');
    await row('e1');
    fireEvent.change(searchInput(), { target: { value: 'tran van cu' } });
    fireEvent.keyDown(searchInput(), { key: 'Enter' });
    await screen.findByTestId('list-page-shell-table-empty-filtered');
    expect(where()).toContain('stdc_tk=*~tran+van+cu');
    expect(where()).not.toContain('stdc_page');
    expect(lastQuery()).toMatchObject({ tk: ['*~tran van cu'] });
    expect(screen.getByTestId('list-page-shell-filter-count')).toHaveTextContent('1');
  });

  it('suggests the columns of the tab: the assignment decision for incidents, the prosecution one for cases', async () => {
    open();
    await row('e1');
    const suggested = () => {
      fireEvent.change(searchInput(), { target: { value: 'PC' } });
      // The columns of the tab come first; the others are under their own heading.
      return within(tagBox()).getByRole('listbox').textContent!.split('Cột khác (đang ẩn trên bảng)')[0];
    };
    expect(suggested()).toContain('Tìm Số QĐ phân công');
    expect(suggested()).not.toContain('Tìm Số QĐ khởi tố vụ án');
    fireEvent.click(tab(CASE));
    await row('c1');
    expect(suggested()).toContain('Tìm Số QĐ khởi tố vụ án');
    expect(suggested()).not.toContain('Tìm Số QĐ phân công');
  });

  it('a tag the server would refuse is not sent, and an empty register under it is not "filtered" (theHopLe)', async () => {
    rows = { INCIDENT: [], CASE: [] };
    open('/so-tam-dinh-chi?stdc_tk=phanLoai~BOGUS');
    await screen.findByTestId('list-page-shell-table-empty');
    expect(lastQuery()).not.toHaveProperty('tk');
    expect(screen.queryByTestId('list-page-shell-filter-count')).not.toBeInTheDocument();
  });
});

describe('the filter panel (AC-06)', () => {
  it('offers every choice as a type-to-search box, never a native one (AC-80)', async () => {
    const { container } = open();
    await row('e1');
    for (const id of [
      'filter-status',
      'filter-canh-bao',
      'filter-phan-loai',
      'filter-dieu-luat',
      'filter-don-vi',
      'filter-can-bo',
      'filter-tinh-trang',
      'filter-ket-qua',
      'filter-nguon',
    ]) {
      expect(screen.getByTestId(`${id}-trigger`)).toBeInTheDocument();
    }
    for (const id of [
      'filter-gan-ho-so',
      'filter-chua-tinh',
      'filter-thieu-qd',
      'filter-thieu-tt',
      'filter-thieu-can-bo',
      'filter-chua-co-don-vi',
    ]) {
      expect(screen.getByTestId(`${id}-trigger`)).toBeInTheDocument();
    }
    expect(container.querySelector('select, datalist')).toBeNull();
    // No list of import batches yet: the box appears only when the address already names one.
    expect(screen.queryByTestId('filter-luot-nhap-trigger')).not.toBeInTheDocument();
  });

  it('says what an empty status box means: entries in effect only, unlike the other boxes', async () => {
    open();
    await row('e1');
    expect(screen.getByTestId('filter-status-trigger')).toHaveTextContent('Mặc định: Đang hiệu lực');
    expect(screen.getByTestId('filter-status-trigger')).not.toHaveTextContent('Tất cả');
    expect(screen.getByTestId('filter-canh-bao-trigger')).toHaveTextContent('— Tất cả —');
  });

  it('under the run of an import the empty status box means every status, as the list then shows (AC-65)', async () => {
    open('/so-tam-dinh-chi?stdc_luot_nhap=batch-000123');
    await row('e1');
    expect(screen.getByTestId('filter-status-trigger')).toHaveTextContent('mọi trạng thái');
    expect(screen.getByTestId('filter-status-trigger')).not.toHaveTextContent('Đang hiệu lực');
  });

  it('names the choices as their routes give them', async () => {
    open();
    await row('e1');
    for (const [box, value, label] of [
      ['filter-don-vi', 't1', 'Đội 2'],
      ['filter-dieu-luat', 'cr1', 'Điều 173 · Tội trộm cắp tài sản'],
      ['filter-can-bo', 'u1', 'Nguyễn Văn An'],
      ['filter-tinh-trang', 'd-STAY_FILE_STATUS', 'Kiểm diện'],
      ['filter-ket-qua', 'd-STAY_RESOLUTION_RESULT', 'Chuyển Viện kiểm sát'],
    ]) {
      fireEvent.click(screen.getByTestId(`${box}-trigger`));
      expect(await screen.findByTestId(`${box}-option-${value}`)).toHaveTextContent(label);
      fireEvent.click(screen.getByTestId(`${box}-trigger`));
    }
  });

  it('applying writes the address, asks the server, goes to page 1 and counts the criteria', async () => {
    rows.INCIDENT = Array.from({ length: 21 }, (_, n) => item({ id: `p${n}`, code: `TDC-2026-${n}` }));
    open('/so-tam-dinh-chi?stdc_page=2');
    await row('p20');
    choose('filter-status', 'ACTIVE');
    fireEvent.click(screen.getByTestId('filter-status-option-RESTORED'));
    choose('filter-thieu-qd', 'true');
    fireEvent.change(screen.getByTestId('filter-qd-tu'), { target: { value: '2026-01-01' } });
    expect(where()).not.toContain('stdc_status');
    apply();
    await row('p0');
    expect(where()).toContain('stdc_status=ACTIVE&stdc_status=RESTORED');
    expect(where()).toContain('stdc_qd_tu=2026-01-01');
    expect(where()).toContain('stdc_thieu_qd=true');
    expect(where()).not.toContain('stdc_page');
    const asked = { status: ['ACTIVE', 'RESTORED'], missingDecision: true, decisionDateFrom: '2026-01-01' };
    expect(lastQuery(INCIDENT)).toEqual({ register: 'SUSPENSION', recordKind: INCIDENT, ...asked });
    // The other tab counts under the same filters.
    expect(lastQuery(CASE)).toEqual({ register: 'SUSPENSION', recordKind: CASE, ...asked });
    expect(screen.getByTestId('list-page-shell-filter-count')).toHaveTextContent('3');
  });

  it('nothing for the filters: "no result", not an empty register, and its button clears them all', async () => {
    list.mockImplementation((q) =>
      q.severity ? Promise.resolve({ items: [], total: 0, page: 1, pageSize: 20 }) : answer(q),
    );
    open(
      '/so-tam-dinh-chi?stdc_loai=CASE&stdc_phan_loai=NGHIEM_TRONG&stdc_tk=noiDung~x&stdc_page=3&stdc_sort=code&stdc_dir=asc',
    );
    const state = await screen.findByTestId('list-page-shell-table-empty-filtered');
    fireEvent.click(within(state).getByRole('button', { name: 'Xóa bộ lọc' }));
    await row('c1');
    expect(where()).toBe('/so-tam-dinh-chi?stdc_loai=CASE');
    expect(lastQuery(CASE)).toEqual({ register: 'SUSPENSION', recordKind: CASE });
  });

  it('"Xóa lọc" of the toolbar takes back filters, tags, order and page, and keeps the tab', async () => {
    open('/so-tam-dinh-chi?stdc_loai=CASE&stdc_don_vi=t1&stdc_don_vi=t2&stdc_tk=noiDung~x&stdc_page=2&stdc_sort=code');
    await screen.findByTestId('list-page-shell-table-empty-filtered');
    fireEvent.click(screen.getByTestId('list-page-shell-reset-filters'));
    await row('c1');
    expect(where()).toBe('/so-tam-dinh-chi?stdc_loai=CASE');
    expect(screen.queryByTestId('filter-don-vi-chip-t1')).not.toBeInTheDocument();
  });

  it('"Xóa lọc" of the panel takes back the panel and the page, and keeps the tags', async () => {
    open('/so-tam-dinh-chi?stdc_don_vi=t1&stdc_tk=noiDung~x&stdc_page=2');
    await screen.findByTestId('list-page-shell-table-empty-filtered');
    fireEvent.click(screen.getByTestId('btn-clear-filters'));
    await waitFor(() => expect(where()).toBe('/so-tam-dinh-chi?stdc_tk=noiDung~x'));
  });

  it('a range that ends before it starts is said at the boxes and cannot be applied (QR-19)', async () => {
    open();
    await row('e1');
    fireEvent.change(screen.getByTestId('filter-het-han-tu'), { target: { value: '2027-02-14' } });
    fireEvent.change(screen.getByTestId('filter-het-han-den'), { target: { value: '2027-01-20' } });
    expect(screen.getByRole('alert')).toHaveTextContent(L.list.filters.reversed.limitationEnds);
    expect(screen.getByTestId('btn-apply-filters')).toBeDisabled();
    fireEvent.change(screen.getByTestId('filter-het-han-den'), { target: { value: '2027-02-14' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('btn-apply-filters')).toBeEnabled();
  });

  it('a reversed range typed into the address is not sent, and is said', async () => {
    open('/so-tam-dinh-chi?stdc_qd_tu=2026-03-02&stdc_qd_den=2026-03-01');
    await row('e1');
    expect(lastQuery()).toEqual({ register: 'SUSPENSION', recordKind: INCIDENT });
    // Once, and outside the panel, which is closed when the screen opens.
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(L.list.filters.reversed.decisionDate);
    expect(screen.getByTestId('list-page-shell-toolbar')).not.toContainElement(alert);
    fireEvent.click(within(alert).getByRole('button', { name: 'Xóa lọc' }));
    await waitFor(() => expect(where()).toBe('/so-tam-dinh-chi'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  // AC-104: the link of a summary notice names the alert run, never its levels.
  it('the run of a summary notice named in the address is sent and shown, named by its moment', async () => {
    const run = '2026-12-11T00:00:00.000Z';
    open(`/so-tam-dinh-chi?stdc_dot_canh_bao=${encodeURIComponent(run)}`);
    await waitFor(() => expect(lastQuery()).toMatchObject({ alertRun: [run] }));
    expect(screen.getByTestId(`filter-dot-canh-bao-chip-${run}`)).toHaveTextContent(
      L.list.filters.alertRunAt(formatVNDateTime(run)),
    );
  });

  it('an import batch named in the address is sent, shown and can be taken away', async () => {
    open('/so-tam-dinh-chi?stdc_luot_nhap=batch-000123');
    await waitFor(() => expect(lastQuery()).toMatchObject({ importBatchId: ['batch-000123'] }));
    expect(screen.getByTestId('filter-luot-nhap-chip-batch-000123')).toHaveTextContent(
      L.list.filters.batch('batch-000123'),
    );
    fireEvent.click(screen.getByTestId('filter-luot-nhap-chip-remove-batch-000123'));
    apply();
    await row('e1');
    expect(where()).toBe('/so-tam-dinh-chi');
  });

  it('the import batches the server names are offered in the box "Lượt nhập", by when they were imported (AC-06)', async () => {
    get.mockImplementation((url, config) =>
      url === '/stay-register/choices'
        ? Promise.resolve({ data: { units: [], officers: [], importBatches: [{ id: 'batch-000123', createdAt: '2026-12-14T03:30:00.000Z' }] } })
        : choices(url, config),
    );
    open();
    await row('e1');
    fireEvent.click(await screen.findByTestId('filter-luot-nhap-trigger'));
    fireEvent.click(await screen.findByTestId('filter-luot-nhap-option-batch-000123'));
    expect(screen.getByTestId('filter-luot-nhap-chip-batch-000123')).toHaveTextContent('Nhập lúc 10:30:00 14/12/2026');
    apply();
    await waitFor(() => expect(lastQuery()).toMatchObject({ importBatchId: ['batch-000123'] }));
  });

  it('a list of choices that failed to load is said as such, with a retry', async () => {
    get.mockImplementation((url) => (url === '/stay-register/choices' ? Promise.reject(new Error('down')) : choices(url)));
    open();
    await row('e1');
    const alert = await screen.findByTestId('stay-filter-options-failed');
    expect(alert).toHaveTextContent(L.form.optionsFailed);
    get.mockImplementation(choices);
    fireEvent.click(within(alert).getByRole('button', { name: L.form.retry }));
    await waitFor(() => expect(screen.queryByTestId('stay-filter-options-failed')).not.toBeInTheDocument());
  });
});

describe('the order of the list (AC-03, AC-07)', () => {
  const header = (name: string) => screen.getByRole('columnheader', { name: new RegExp(name) });

  it('a click on a column sorts it ascending, a second descending, a third takes it back (SDC-01-05)', async () => {
    open('/so-tam-dinh-chi?stdc_page=2');
    await row('e1');
    const click = () => fireEvent.click(within(header('QĐ TĐC')).getByRole('button'));
    click();
    await waitFor(() => expect(where()).toContain('stdc_sort=decisionDate&stdc_dir=asc'));
    expect(where()).not.toContain('stdc_page');
    await waitFor(() => expect(lastQuery()).toMatchObject({ sortBy: 'decisionDate', sortOrder: 'asc' }));
    await row('e1');
    expect(header('QĐ TĐC')).toHaveAttribute('aria-sort', 'ascending');
    click();
    await waitFor(() => expect(lastQuery()).toMatchObject({ sortOrder: 'desc' }));
    await row('e1');
    click();
    await waitFor(() => expect(where()).toBe('/so-tam-dinh-chi'));
  });

  it('the limitation date starts with the nearest', async () => {
    open();
    await row('e1');
    fireEvent.click(within(header('Thời hiệu')).getByRole('button'));
    await waitFor(() => expect(lastQuery()).toMatchObject({ sortBy: 'limitationEndsOn', sortOrder: 'asc' }));
  });

  it('an order the columns of the tab do not have is not sent (the server would refuse or ignore it)', async () => {
    open('/so-tam-dinh-chi?stdc_sort=bogus&stdc_dir=asc');
    await row('e1');
    expect(lastQuery()).toEqual({ register: 'SUSPENSION', recordKind: INCIDENT });
    fireEvent.click(tab(CASE));
    await row('c1');
    expect(lastQuery(CASE)).toEqual({ register: 'SUSPENSION', recordKind: CASE });
  });
});

describe('a record opened and left again keeps the list as it was (AC-07, QR-24)', () => {
  const ADDRESS =
    '/so-tam-dinh-chi?stdc_status=ACTIVE&stdc_status=RESTORED&stdc_tk=noiDung~x&stdc_sort=decisionDate&stdc_dir=desc&stdc_page=2';

  it.each(['browser back', 'form back'])('%s', async (way) => {
    sessionStorage.clear();
    list.mockImplementation((q) => answer({ ...q, tk: undefined }));
    rows.INCIDENT = Array.from({ length: 25 }, (_, n) => item({ id: `p${n}`, code: `TDC-2026-${n}` }));
    open(ADDRESS);
    fireEvent.click(within(await row('p20')).getByRole('link', { name: L.list.open('TDC-2026-20') }));
    fireEvent.click(await screen.findByRole('button', { name: way }));
    await row('p20');
    for (const part of [
      'stdc_status=ACTIVE&stdc_status=RESTORED',
      'stdc_tk=noiDung~x',
      'stdc_sort=decisionDate',
      'stdc_dir=desc',
      'stdc_page=2',
    ]) {
      expect(where()).toContain(part);
    }
    expect(lastQuery()).toMatchObject({
      page: 2,
      status: ['ACTIVE', 'RESTORED'],
      sortBy: 'decisionDate',
      tk: ['noiDung~x'],
    });
  });
});

describe('the rows stay while the next ones are read, never those of the other kind', () => {
  /** Holds every answer asked from now on until released. */
  function holdAnswers() {
    const waiting: (() => void)[] = [];
    list.mockImplementation((q) => new Promise((done) => waiting.push(() => void answer(q).then(done))));
    return () => act(async () => waiting.splice(0).forEach((release) => release()));
  }

  it('keeps the page on screen, marked busy, until the next one is there', async () => {
    rows.INCIDENT = Array.from({ length: 21 }, (_, n) => item({ id: `p${n}`, code: `TDC-2026-${n}` }));
    open();
    await row('p0');
    const release = holdAnswers();
    fireEvent.click(screen.getByRole('button', { name: /Sau/ }));
    expect(screen.getByTestId('stay-row-p0')).toBeInTheDocument();
    expect(screen.getByTestId('stay-list-table')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByTestId('list-page-shell-table-loading')).not.toBeInTheDocument();
    await release();
    await row('p20');
    expect(screen.getByTestId('stay-list-table')).not.toHaveAttribute('aria-busy');
  });

  it('a change of tab shows no row of the kind left behind', async () => {
    // The answers of the cases never come: after the change of tab the list is still waiting for them.
    list.mockImplementation((q) => (q.recordKind === CASE ? new Promise(() => {}) : answer(q)));
    open();
    await row('e1');
    fireEvent.click(tab(CASE));
    expect(screen.getByTestId('list-page-shell-table-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-row-e1')).not.toBeInTheDocument();
  });

  it('an empty result being replaced is "loading", not "the register has nothing"', async () => {
    list.mockImplementation((q) =>
      q.severity ? Promise.resolve({ items: [], total: 0, page: 1, pageSize: 20 }) : answer(q),
    );
    open('/so-tam-dinh-chi?stdc_phan_loai=NGHIEM_TRONG');
    await screen.findByTestId('list-page-shell-table-empty-filtered');
    const release = holdAnswers();
    fireEvent.click(screen.getByTestId('list-page-shell-reset-filters'));
    expect(screen.getByTestId('list-page-shell-table-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('list-page-shell-table-empty')).not.toBeInTheDocument();
    await release();
  });
});

describe('a refusal to read the register (403)', () => {
  beforeEach(() => {
    list.mockRejectedValue(refusal(403));
  });

  it('says the person may not read this register, with a way home, and no tools of a list they cannot see', async () => {
    held.value = ['read:DiscontinuationEntry'];
    open();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(L.list.forbidden);
    for (const id of ['o-tim-kiem-the', 'list-page-shell-toolbar', `tab-${INCIDENT}`, 'stay-create', 'stay-refresh']) {
      expect(screen.queryByTestId(id)).not.toBeInTheDocument();
    }
    fireEvent.click(within(alert).getByRole('link', { name: L.notFound.home }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/dashboard');
  });

  it('keeps the create button for a person who holds the right to add entries', async () => {
    held.value = ['write:SuspensionEntry'];
    open();
    await screen.findByRole('alert');
    expect(screen.getByTestId('stay-create')).toBeInTheDocument();
  });

  it('offers no create button while the rights are not known', async () => {
    open();
    await screen.findByRole('alert');
    expect(screen.queryByTestId('stay-create')).not.toBeInTheDocument();
  });
});

describe('the limitation cell of a row (AC-05)', () => {
  it('shows the day with the level in words, and the words of a date that cannot exist', async () => {
    rows.INCIDENT = [
      item({ id: 'near', alert: { level: 'RED', timeLeft: { kind: 'REMAINING', months: 2, days: 3 } } }),
      item({ id: 'na', limitationMode: 'NOT_APPLICABLE', limitationEndsOn: null }),
    ];
    open();
    const near = await row('near');
    expect(within(near).getByText('29/12/2031')).toBeInTheDocument();
    expect(within(near).getByText('Đỏ · còn 2 tháng 3 ngày')).toHaveAttribute('data-level', 'RED');
    expect(within(await row('na')).getByText('Không áp dụng')).toBeInTheDocument();
  });
});

describe('the actions of a row (AC-03)', () => {
  const actionsOf = async (id: string) =>
    within(await row(id))
      .queryAllByRole('button')
      .map((button) => button.getAttribute('data-testid'))
      .filter((testid) => testid?.startsWith('btn-'));

  it('are the first column, pinned at the left', async () => {
    open();
    await row('e1');
    const [first] = columnHeaders();
    expect(first).toHaveTextContent('Thao tác');
    expect(first.className).toContain('sticky');
  });

  it('offer what the server says of the row: a refused edit is locked with its reason, the rest is not offered', async () => {
    rows.INCIDENT = [item(), item({ id: 'other', can: { edit: false, delete: false, restore: false } })];
    open();
    expect(await actionsOf('e1')).toEqual(['btn-view-e1', 'btn-edit-e1', 'btn-restore-e1', 'btn-delete-e1']);
    expect(await actionsOf('other')).toEqual(['btn-view-other', 'btn-edit-other']);
    expect(screen.getByTestId('btn-edit-e1')).toBeEnabled();
    expect(screen.getByTestId('btn-edit-other')).toBeDisabled();
    expect(screen.getByTestId('btn-edit-other')).toHaveAttribute('title', L.list.actions.editLocked);
  });

  it('offer no edit to a person without the permission to edit', async () => {
    held.value = ['read:SuspensionEntry'];
    rows.INCIDENT = [item({ can: { edit: false, delete: false, restore: false } })];
    open();
    expect(await actionsOf('e1')).toEqual(['btn-view-e1']);
  });

  it.each([
    ['btn-view-e1', '/so-tam-dinh-chi/e1'],
    ['btn-edit-e1', '/so-tam-dinh-chi/e1/edit'],
  ])('%s opens its screen', async (testid, address) => {
    open();
    await row('e1');
    fireEvent.click(screen.getByTestId(testid));
    expect(screen.getByTestId('where')).toHaveTextContent(address);
  });
});

describe('delete from a row (AC-70)', () => {
  const STAMP = '2026-09-09T00:00:00.000Z';
  const impact = vi.mocked(stayRegisterApi.deletionImpact);
  const remove = vi.mocked(stayRegisterApi.remove);
  const deletion = { id: 'e1', code: 'TDC-2026-00001', accusedCount: 0, reviewCount: 1 };

  beforeEach(() => {
    impact.mockReset().mockResolvedValue({ ...deletion, updatedAt: STAMP });
    remove.mockReset();
  });

  const openDialog = async () => {
    open('/so-tam-dinh-chi?stdc_sort=decisionDate&stdc_dir=desc');
    await row('e1');
    fireEvent.click(screen.getByTestId('btn-delete-e1'));
    await screen.findByText(L.form.remove.message(deletion.code, 0, 1));
  };

  it('names what goes with the entry, deletes with the stamp of that count, and keeps the list as it was', async () => {
    remove.mockImplementation(() => {
      rows.INCIDENT = [];
      return Promise.resolve(deletion);
    });
    await openDialog();
    expect(where()).toBe('/so-tam-dinh-chi?stdc_sort=decisionDate&stdc_dir=desc');
    fireEvent.click(screen.getByTestId('stay-delete-confirm'));
    expect(await screen.findByTestId('stay-list-notice')).toHaveTextContent(L.list.deleted(deletion.code));
    expect(remove).toHaveBeenCalledWith('e1', STAMP);
    await waitFor(() => expect(screen.queryByTestId('stay-row-e1')).not.toBeInTheDocument());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(where()).toBe('/so-tam-dinh-chi?stdc_sort=decisionDate&stdc_dir=desc');
  });

  it('cancel deletes nothing', async () => {
    await openDialog();
    fireEvent.click(screen.getByRole('button', { name: L.form.remove.cancel }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();
    expect(where()).toBe('/so-tam-dinh-chi?stdc_sort=decisionDate&stdc_dir=desc');
  });

  it('a refusal is said in the dialog; an entry changed meanwhile offers to read the list again', async () => {
    remove.mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
    await openDialog();
    fireEvent.click(screen.getByTestId('stay-delete-confirm'));
    expect(await screen.findByRole('alert')).toHaveTextContent(L.errors.STAY_ENTRY_CHANGED);
    const before = list.mock.calls.length;
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: L.form.changed.reload }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(before));
  });

  it('a count that cannot be read is said, and nothing can be confirmed', async () => {
    impact.mockReset().mockRejectedValue(refusal(403));
    open();
    await row('e1');
    fireEvent.click(screen.getByTestId('btn-delete-e1'));
    expect(await screen.findByRole('alert')).toHaveTextContent(L.forbidden);
    expect(screen.getByTestId('stay-delete-confirm')).toBeDisabled();
  });
});

describe('restore from a row (S-06 from S-01)', () => {
  afterEach(() => vi.restoreAllMocks());
  const get_ = vi.mocked(stayRegisterApi.get);
  const restore = vi.mocked(stayRegisterApi.restore);
  const detail = {
    ...item(),
    previousStatus: 'DANG_XAC_MINH',
    decisionDate: '2026-03-15T00:00:00.000Z',
    updatedAt: '2026-09-09T00:00:00.000Z',
    accused: [],
  } as unknown as StayEntryDetail;

  beforeEach(() => {
    get_.mockReset().mockResolvedValue(detail);
    restore.mockReset().mockResolvedValue({
      incident: { id: 'inc1', code: 'VV-2026-00007' },
      status: 'DANG_XAC_MINH',
    } as never);
  });

  const press = async () => {
    open();
    await row('e1');
    fireEvent.click(screen.getByTestId('btn-restore-e1'));
  };

  it('opens the restore dialog on the entry as it is now, and reads the list again once it is restored', async () => {
    await press();
    await screen.findByTestId('restore-target-sentence');
    expect(get_).toHaveBeenCalledWith('e1');
    fireEvent.change(screen.getByTestId('restore-decision-number'), { target: { value: 'QĐ-9' } });
    fireEvent.change(screen.getByTestId('restore-decision-date'), { target: { value: '2026-04-01' } });
    fireEvent.change(screen.getByTestId('restore-basis'), { target: { value: 'Đã xác định được bị can' } });
    fireEvent.click(screen.getByTestId('btn-restore-confirm'));
    await screen.findByTestId('restore-done');
    expect(restore).toHaveBeenCalledWith('e1', expect.objectContaining({ expectedUpdatedAt: detail.updatedAt }));
    const before = list.mock.calls.length;
    fireEvent.click(screen.getByTestId('btn-restore-close'));
    expect(screen.queryByTestId('restore-dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(before));
    expect(where()).toBe('/so-tam-dinh-chi');
  });

  it('closed without restoring, the list is not read again', async () => {
    await press();
    await screen.findByTestId('restore-target-sentence');
    const before = list.mock.calls.length;
    fireEvent.click(screen.getByTestId('btn-restore-x'));
    expect(screen.queryByTestId('restore-dialog')).not.toBeInTheDocument();
    expect(list.mock.calls.length).toBe(before);
  });

  it('an entry changed meanwhile: "load again" keeps the dialog and the text; closing reads the list again', async () => {
    restore.mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
    await press();
    await screen.findByTestId('restore-target-sentence');
    fireEvent.change(screen.getByTestId('restore-decision-number'), { target: { value: 'QĐ-9' } });
    fireEvent.change(screen.getByTestId('restore-decision-date'), { target: { value: '2026-04-01' } });
    fireEvent.change(screen.getByTestId('restore-basis'), { target: { value: 'x' } });
    fireEvent.click(screen.getByTestId('btn-restore-confirm'));
    get_.mockResolvedValue({ ...detail, updatedAt: '2026-09-10T00:00:00.000Z', canRestore: true });
    fireEvent.click(await screen.findByTestId('btn-restore-reload'));
    await waitFor(() => expect(screen.queryByTestId('restore-error')).not.toBeInTheDocument());
    expect(screen.getByTestId('restore-decision-number')).toHaveValue('QĐ-9');
    const before = list.mock.calls.length;
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByTestId('btn-restore-x'));
    expect(screen.queryByTestId('restore-dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(before));
  });

  it('refused because the entry is not what the row showed: the list is read again once the dialog closes', async () => {
    restore.mockRejectedValue(refusal(409, 'STAY_RESTORE_LIMITATION_EXPIRED'));
    await press();
    await screen.findByTestId('restore-target-sentence');
    fireEvent.change(screen.getByTestId('restore-decision-number'), { target: { value: 'QĐ-9' } });
    fireEvent.change(screen.getByTestId('restore-decision-date'), { target: { value: '2026-04-01' } });
    fireEvent.change(screen.getByTestId('restore-basis'), { target: { value: 'x' } });
    fireEvent.click(screen.getByTestId('btn-restore-confirm'));
    await screen.findByTestId('restore-error');
    const before = list.mock.calls.length;
    // Typed text is asked about first (BH-31): refused, the dialog stays; agreed, it closes.
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByTestId('btn-restore-x'));
    expect(screen.getByTestId('restore-dialog')).toBeInTheDocument();
    asked.mockReturnValue(true);
    fireEvent.click(screen.getByTestId('btn-restore-x'));
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(before));
  });

  it('an entry that cannot be read is said, with a way to try again', async () => {
    get_.mockReset().mockRejectedValueOnce(refusal(500)).mockResolvedValue(detail);
    await press();
    expect(await screen.findByRole('alert')).toHaveTextContent(L.list.actions.restoreLoadFailed);
    fireEvent.click(screen.getByRole('button', { name: L.list.retry }));
    expect(await screen.findByTestId('restore-dialog')).toBeInTheDocument();
  });

  it('an entry no longer in force when read is said so, without an empty form, and the list is read again', async () => {
    get_.mockReset().mockResolvedValue({ ...detail, status: 'RESTORED' });
    open();
    await row('e1');
    const before = list.mock.calls.length;
    fireEvent.click(screen.getByTestId('btn-restore-e1'));
    expect(await screen.findByRole('alert')).toHaveTextContent(L.list.actions.restoreGone);
    expect(screen.queryByTestId('restore-dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(before));
    expect(screen.queryByRole('button', { name: L.list.retry })).not.toBeInTheDocument();
    // The cross of the dialog and the button under it are both "Đóng": either closes it.
    fireEvent.click(screen.getAllByRole('button', { name: L.list.actions.close }).at(-1)!);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('a click on a row does what the administrator set for this register (M-08)', () => {
  const cellOf = async (id: string) => within(await row(id)).getByText('Mất xe máy tại chợ');
  const settingRead = () => waitFor(() => expect(get).toHaveBeenCalledWith('/settings/giao-dien'));

  it('nothing set: the row opens the entry', async () => {
    open();
    fireEvent.click(await cellOf('e1'));
    expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/e1');
  });

  it('"SUA": the edit screen for a row the person may edit, the entry itself for another', async () => {
    rowClick = 'SUA';
    rows.INCIDENT = [item(), item({ id: 'other', can: { edit: false, delete: false, restore: false } })];
    const view = open();
    await settingRead();
    await waitFor(async () => expect(await row('e1')).toHaveClass('cursor-pointer'));
    fireEvent.click(await cellOf('e1'));
    expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/e1/edit');
    view.unmount();

    open();
    fireEvent.click(await cellOf('other'));
    expect(screen.getByTestId('where').textContent).toBe('/so-tam-dinh-chi/other');
  });

  it('"KHONG": the row opens nothing', async () => {
    rowClick = 'KHONG';
    open();
    await settingRead();
    await waitFor(async () => expect(await row('e1')).not.toHaveClass('cursor-pointer'));
    fireEvent.click(await cellOf('e1'));
    expect(where()).toBe('/so-tam-dinh-chi');
  });

  it('a button inside the row is its own: the accused are listed and the row does not open', async () => {
    vi.mocked(stayRegisterApi.get)
      .mockReset()
      .mockResolvedValue({ accused: [{ id: 'a1', fullName: 'Trần Văn B', birthYear: 1990 }] } as never);
    open('/so-tam-dinh-chi?stdc_loai=CASE');
    await row('c1');
    fireEvent.click(within(screen.getByTestId('stay-row-c1')).getByTestId('stay-accused-count'));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Trần Văn B')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByText('Trần Văn B'));
    expect(where()).toBe('/so-tam-dinh-chi?stdc_loai=CASE');
  });
});

describe('the columns and the row density a person keeps (AC-03)', () => {
  it('a column hidden by this person is not drawn; the actions and the code cannot be hidden', async () => {
    layouts.list.mockResolvedValue({ data: { 'stay-suspension': { note: { hidden: true } } } });
    open();
    await row('e1');
    await waitFor(() => expect(headers()).toEqual(INCIDENT_COLUMNS.filter((name) => name !== 'Ghi chú')));
    fireEvent.click(screen.getByTestId('btn-column-picker'));
    expect(screen.getByTestId('column-toggle-status')).toBeInTheDocument();
    expect(screen.queryByTestId('column-toggle-code')).not.toBeInTheDocument();
    expect(screen.queryByTestId('column-toggle-actions')).not.toBeInTheDocument();
  });

  it('a column switched off in the picker is kept for this register', async () => {
    open();
    await row('e1');
    fireEvent.click(screen.getByTestId('btn-column-picker'));
    fireEvent.click(within(screen.getByTestId('column-toggle-note')).getByRole('checkbox'));
    await waitFor(() => expect(layouts.luu).toHaveBeenCalledWith('stay-suspension', { note: { hidden: true } }));
  });

  it('a tag of a hidden column shows the column again', async () => {
    layouts.list.mockResolvedValue({ data: { 'stay-suspension': { note: { hidden: true } } } });
    open();
    await row('e1');
    await waitFor(() => expect(headers()).not.toContain('Ghi chú'));
    fireEvent.change(searchInput(), { target: { value: 'Ghi chú: giám định' } });
    fireEvent.keyDown(searchInput(), { key: 'Enter' });
    await waitFor(() => expect(layouts.luu).toHaveBeenCalledWith('stay-suspension', { note: { hidden: false } }));
  });

  it('the row density chosen is kept for this register', async () => {
    open();
    await row('e1');
    fireEvent.click(within(screen.getByTestId('chon-mat-do')).getByRole('button', { name: 'Gọn' }));
    await waitFor(() => expect(densities.luu).toHaveBeenCalledWith('stay-suspension', 'gon'));
  });
});

// jsdom lays nothing out: these cases fix what the screen declares, the positions and heights are measured in Chromium.
describe('reading a table much wider and longer than the screen (BH-15, BH-16, BH-17, BH-20)', () => {
  const codeCell = async () => (await row('e1')).querySelectorAll('td')[2];
  const codeHeader = () => columnHeaders()[1];

  it('the code column is pinned after the actions, header and cells (BH-15)', async () => {
    open();
    const cell = await codeCell();
    expect(cell).toHaveTextContent('TDC-2026-00001');
    for (const pinned of [cell, codeHeader()]) {
      expect(pinned.className).toMatch(/\bsticky\b/);
      // After the tick box (2.5rem) and the actions.
      expect(pinned.style.left).toBe('calc(2.5rem + var(--be-rong-cot-thao-tac-hep))');
    }
  });

  it('the rows scroll inside a frame under a header that stays (BH-16)', async () => {
    open();
    await row('e1');
    const table = screen.getByRole('table');
    expect(table.parentElement!.className).toMatch(/\bmax-h-\[/);
    expect(table.querySelector('thead')!.className).toMatch(/\bsticky\b/);
  });

  it('in "Gọn" every data cell is held to one line, also those with their own classes (BH-17)', async () => {
    densities.list.mockResolvedValue({ data: { 'stay-suspension': 'gon' } });
    open();
    const cells = [...(await row('e1')).querySelectorAll('td')].slice(2);
    await waitFor(() => expect(cells[0].className).toContain('!whitespace-nowrap'));
    for (const cell of cells) expect(cell.className).toContain('!whitespace-nowrap');
  });

  it.each(['gon', 'doc', 'day-du'])('density %s: a code is never broken over two lines, and has room (BH-20)', async (density) => {
    densities.list.mockResolvedValue({ data: { 'stay-suspension': density } });
    open();
    const cell = await codeCell();
    const chosen = { gon: 'Gọn', doc: 'Đọc', 'day-du': 'Đầy đủ' }[density]!;
    await waitFor(() =>
      expect(within(screen.getByTestId('chon-mat-do')).getByRole('button', { name: chosen })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
    expect(cell.className).toMatch(/(^| )!?whitespace-nowrap( |$)/);
    expect(codeHeader().style.width).toBe('12rem');
  });

  it('the pinned code column is not resized: a width kept from before neither hides the others nor cuts a code', async () => {
    layouts.list.mockResolvedValue({ data: { 'stay-suspension': { code: { width: 1200 }, note: { width: 300 } } } });
    open();
    const cell = await codeCell();
    await waitFor(() => expect(screen.getByRole('columnheader', { name: 'Ghi chú' }).style.width).toBe('300px'));
    expect(codeHeader().style.width).toBe('12rem');
    expect(screen.queryByRole('separator', { name: 'Kéo giãn cột Mã' })).not.toBeInTheDocument();
    // Should a code ever be longer than the column, its whole text is there on hover.
    expect(within(cell as HTMLElement).getByTitle('TDC-2026-00001')).toHaveTextContent('TDC-2026-00001');
  });

  it('another page starts at the top of the table, the same page read again stays where it was', async () => {
    rows.INCIDENT = Array.from({ length: 21 }, (_, n) => item({ id: `p${n}`, code: `TDC-2026-${n}` }));
    open();
    await row('p0');
    const frameOfTable = screen.getByRole('table').parentElement!;
    frameOfTable.scrollTop = 500;
    // Read again, with another row now first.
    rows.INCIDENT = [item({ id: 'new', code: 'TDC-2026-new' }), ...rows.INCIDENT];
    fireEvent.click(screen.getByTestId('stay-refresh'));
    await row('new');
    expect(screen.getByRole('table').parentElement).toBe(frameOfTable);
    expect(frameOfTable.scrollTop).toBe(500);
    fireEvent.click(within(screen.getByTestId('list-page-shell-pagination')).getByRole('button', { name: /Sau/ }));
    await row('p20');
    expect(screen.getByRole('table').parentElement!.scrollTop).toBe(0);
  });
});

describe('cells the case\'s field policy hides from this person (BR-18)', () => {
  const cellsOf = async (over: Partial<StayListItem>) => {
    rows.INCIDENT = [item({ ...EMPTY_CELLS, ...over })];
    open();
    return await row('e1');
  };

  it('each hidden cell says "Hạn chế", never an empty cell', async () => {
    const line = await cellsOf({
      maskedCells: [
        'crime',
        'crimeAbbreviation',
        'content',
        'occurredOn',
        'severity',
        'decisionNumber',
        'decisionDate',
        'legalBasisClause',
        'legalBasisContent',
        'limitationEndsOn',
        'assignedTeamId',
        'custodyOfficerId',
      ],
    });
    // Ten columns, a decision hidden whole and the legal basis being one cell each.
    expect(within(line).getAllByText('Hạn chế')).toHaveLength(10);
    expect(within(line).queryByText(L.list.limitation.insufficient)).not.toBeInTheDocument();
  });

  it('a decision with one half hidden shows the other', async () => {
    const line = await cellsOf({
      decisionNumber: null,
      decisionDate: '2026-03-15T00:00:00.000Z',
      maskedCells: ['decisionNumber'],
    });
    const cell = within(line).getByText('Hạn chế').closest('td')!;
    expect(cell).toHaveTextContent('15/03/2026');
  });
});
