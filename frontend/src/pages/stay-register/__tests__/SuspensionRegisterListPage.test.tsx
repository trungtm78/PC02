/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AxiosError, AxiosHeaders } from 'axios';
import { stayRegisterApi } from '@/features/stay-register/api';
import { STAY_SAVED_ROW_CLASS } from '@/features/stay-register/formModel';
import type { StayListItem, StayListQuery } from '@/features/stay-register/types';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import SuspensionRegisterListPage from '../SuspensionRegisterListPage';

vi.mock('@/features/stay-register/api', async (orig) => {
  const real = await orig<typeof import('@/features/stay-register/api')>();
  return { ...real, stayRegisterApi: { list: vi.fn() } };
});
const held = vi.hoisted(() => ({ value: null as string[] | null }));
vi.mock('@/hooks/usePermission', () => ({ usePermission: () => ({ permissions: held.value }) }));

const list = vi.mocked(stayRegisterApi.list);
const { INCIDENT, CASE } = StayRecordKind;

/** The columns of AC-02, written from the SPEC: one tab per kind of record. */
const INCIDENT_COLUMNS = [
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
    custodyOfficerName: null,
    note: 'Chờ giám định',
    crime: { articleNo: 173, name: 'Tội trộm cắp tài sản' },
    fileStatus: { name: 'Kiểm diện' },
    resolutionResult: { name: 'Chuyển Viện kiểm sát' },
    assignedTeam: { name: 'Đội 2' },
    custodyOfficer: { firstName: 'An', lastName: 'Nguyễn Văn', username: 'annv' },
    reviews: [{ reviewedOn: '2026-05-05T00:00:00.000Z' }],
    _count: { accused: 0 },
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

function answer(q: StayListQuery) {
  // The search by code (`ma~…`) the list uses to pin an entry just saved; any other tag finds nothing here.
  const byCode = q.tk?.length === 1 && q.tk[0].startsWith('ma~') ? q.tk[0].slice(3) : null;
  const all = byCode !== null ? rows[q.recordKind].filter((r) => r.code === byCode) : q.tk?.length ? [] : rows[q.recordKind];
  const page = q.page ?? 1;
  return Promise.resolve({ items: all.slice((page - 1) * 20, page * 20), total: all.length, page, pageSize: 20 });
}

function refusal(status: number) {
  const headers = new AxiosHeaders();
  return new AxiosError('refused', 'ERR', undefined, null, {
    status,
    statusText: '',
    headers,
    config: { headers },
    data: {},
  });
}

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + decodeURIComponent(search)}</output>;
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
          <Route path="/so-tam-dinh-chi/:id" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const row = (id: string) => screen.findByTestId(`stay-row-${id}`);
const headers = () => screen.getAllByRole('columnheader').map((th) => th.textContent?.trim());
const tab = (kind: StayRecordKind) => screen.getByTestId(`tab-${kind}`);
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
  list.mockReset();
  list.mockImplementation(answer);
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

  it('empty cells show a dash, and a typed officer name stands for a missing account', async () => {
    rows.INCIDENT = [
      item({ id: 'bare', ...EMPTY_CELLS }),
      item({ id: 'typed', custodyOfficer: null, custodyOfficerName: 'Lý Quốc Bảo' }),
    ];
    open();
    const bare = await row('bare');
    // Every cell but the code, the status and the three days kept (receipt, occurrence, decision).
    expect(within(bare).getAllByText('—').length).toBe(INCIDENT_COLUMNS.length - 5);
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
    fireEvent.click(screen.getByRole('button', { name: /Sau/ }));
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
    expect(state).toHaveTextContent('Sổ chưa có bản ghi Vụ việc nào');
    fireEvent.click(within(state).getByRole('button', { name: L.list.create }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/new');
  });

  it('nothing for the search tags: says so, shows the tags, and clearing them keeps the tab', async () => {
    open('/so-tam-dinh-chi?stdc_loai=CASE&stdc_tk=noiDung~zzqq');
    const state = await screen.findByTestId('list-page-shell-table-empty-filtered');
    expect(state).toHaveTextContent('Không có kết quả phù hợp bộ lọc');
    expect(screen.getByTestId('stay-list-tags')).toHaveTextContent('zzqq');
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ recordKind: CASE, tk: ['noiDung~zzqq'] }));
    // The numbers of the tabs are those of the filtered list.
    await waitFor(() => expect(tab(INCIDENT)).toHaveTextContent('Vụ việc (0)'));
    fireEvent.click(within(state).getByRole('button', { name: 'Xóa bộ lọc' }));
    await row('c1');
    expect(screen.queryByTestId('stay-list-tags')).not.toBeInTheDocument();
    expect(where()).toContain('stdc_loai=CASE');
  });

  it('one tag can be taken away on its own', async () => {
    open('/so-tam-dinh-chi?stdc_tk=noiDung~zzqq');
    const tags = await screen.findByTestId('stay-list-tags');
    fireEvent.click(within(tags).getByRole('button'));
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
    expect(alert).toHaveTextContent(L.forbidden);
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument();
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
    expect(screen.queryByTestId('stay-create')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: L.list.create })).not.toBeInTheDocument();
  });
});

describe('back from the form (AC-16, AC-70)', () => {
  it('says the entry was saved and highlights its row', async () => {
    rows.INCIDENT = [item(), item({ id: 'e2', code: 'TDC-2026-00042' })];
    open({ pathname: '/so-tam-dinh-chi', search: '?stdc_loai=INCIDENT', state: { stayEntrySaved: { id: 'e2', code: 'TDC-2026-00042' } } });
    expect(await screen.findByTestId('stay-list-notice')).toHaveTextContent(L.list.saved('TDC-2026-00042'));
    expect(await row('e2')).toHaveClass(STAY_SAVED_ROW_CLASS);
    expect(await row('e1')).not.toHaveClass(STAY_SAVED_ROW_CLASS);
  });

  it('says the entry was deleted', async () => {
    open({ pathname: '/so-tam-dinh-chi', state: { stayEntryDeleted: { code: 'TDC-2026-00009' } } });
    expect(await screen.findByTestId('stay-list-notice')).toHaveTextContent(L.list.deleted('TDC-2026-00009'));
  });

  it('an entry saved past page 1 (more than 20 rows) is pinned on top of page 1, and the notice says so (I-2)', async () => {
    rows.INCIDENT = Array.from({ length: 25 }, (_, i) =>
      item({ id: `r${i + 1}`, code: `TDC-2026-${String(i + 1).padStart(5, '0')}` }),
    );
    open({ pathname: '/so-tam-dinh-chi', search: '?stdc_loai=INCIDENT', state: { stayEntrySaved: { id: 'r25', code: 'TDC-2026-00025' } } });
    const pinned = await row('r25');
    expect(pinned).toHaveClass(STAY_SAVED_ROW_CLASS);
    expect(await screen.findByTestId('stay-list-notice')).toHaveTextContent(L.list.savedPinned('TDC-2026-00025'));
    const ids = screen.getAllByTestId(/^stay-row-/).map((r) => r.getAttribute('data-testid'));
    expect(ids[0]).toBe('stay-row-r25');
    expect(ids).toHaveLength(21);
  });

  it('a saved entry pinned because the search tags leave it out is said so, not blamed on the order', async () => {
    open({
      pathname: '/so-tam-dinh-chi',
      search: '?stdc_loai=INCIDENT&stdc_tk=noiDung~xyz',
      state: { stayEntrySaved: { id: 'e1', code: 'TDC-2026-00001' } },
    });
    expect(await row('e1')).toHaveClass(STAY_SAVED_ROW_CLASS);
    expect(screen.getByTestId('stay-list-notice')).toHaveTextContent(L.list.savedPinnedFiltered('TDC-2026-00001'));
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
