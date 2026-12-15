import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configure, render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { stayRegisterApi } from '@/features/stay-register/api';
import type { StayEntryDetail, StayListItem } from '@/features/stay-register/types';
import { api } from '@/lib/api';
import { datLaiCauHinhGiaoDienChoCaKiem } from '@/hooks/useCauHinhGiaoDien';
import { locMucTheoQuyen } from '@/lib/features/useMenuSections';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayEntryStatus, StayLimitationMode, StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import DiscontinuationRegisterListPage from '@/pages/stay-register/DiscontinuationRegisterListPage';
import StayEntryFormPage from '@/pages/stay-register/StayEntryFormPage';
import SuspensionRegisterListPage from '@/pages/stay-register/SuspensionRegisterListPage';
import { stayRegisterMenu } from '../menu';
import { LimitationSection } from '../components/LimitationSection';
import { ReviewSection } from '../components/ReviewSection';

/**
 * The permission matrix of SPEC section 2 as the SCREENS show it (Task 94; AC-74, AC-75, AC-76): for each of the five
 * columns (Cán bộ, Tổ trưởng, Lãnh đạo, Quản trị, Không có quyền) and for each register, which controls are drawn and
 * which are not. "Có" means the control is on the screen, "Không" means it is not drawn at all (QR-27: a control the
 * person may not use is not offered).
 *
 * THE ORACLE IS THE SPEC. `SPEC_CELLS` is typed by hand from the table of `docs/spec/SPEC.md` section 2, row by row;
 * `HELD` is the set of permission keys each column holds, typed from the starter templates the SPEC names ("Sổ: cán bộ",
 * "Sổ: tổ trưởng", the leadership template, the role ADMIN). Nothing is read from a page or a component. A control the
 * screen shows that the table does not allow, or hides that the table allows, is red.
 *
 * Not covered here (it is the server's, in `stay-permission-matrix.database.spec.ts`): the answer of a route. The
 * buttons of a row that come from `row.can.*` (restore, delete, lifecycle) are the server's word, not a permission of
 * the screen, and are tested with the list pages.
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
    stayRegisterApi: {
      list: vi.fn(),
      listStats: vi.fn(),
      get: vi.fn(),
      deletionImpact: vi.fn(),
      remove: vi.fn(),
      restore: vi.fn(),
      previewLimitation: vi.fn(),
      adjustLimitation: vi.fn(),
    },
  };
});
vi.mock('@/features/stay-register/review.api', async (orig) => {
  const real = await orig<typeof import('@/features/stay-register/review.api')>();
  return { ...real, stayReviewApi: { ...real.stayReviewApi, history: vi.fn() } };
});
vi.mock('@/stores/auth.store', () => ({
  authStore: { getUser: () => ({ id: 'u1', primaryTeam: { teamId: 't1', teamName: 'Đội 1' } }) },
}));
const held = vi.hoisted(() => ({ value: null as string[] | null }));
vi.mock('@/hooks/usePermission', () => ({ usePermission: () => ({ permissions: held.value }) }));

configure({ asyncUtilTimeout: 8000 });
Element.prototype.scrollIntoView = vi.fn();

type Column = 'officer' | 'chief' | 'leadership' | 'admin' | 'nobody';
type Cell = 'Có' | 'Không';
const COLUMNS: readonly Column[] = ['officer', 'chief', 'leadership', 'admin', 'nobody'];
const Y = 'Có';
const N = 'Không';
const cells = (a: Cell, b: Cell, c: Cell, d: Cell, e: Cell): Record<Column, Cell> => ({
  officer: a,
  chief: b,
  leadership: c,
  admin: d,
  nobody: e,
});

/** The rows of SPEC section 2 that a screen draws a control for, as the table says them (columns in COLUMNS order). */
const SPEC_CELLS = {
  /** Row 1: the menu entry and the list itself. */
  read: cells(Y, Y, Y, Y, N),
  /** Row 2: "Thêm" and "Thêm từ hồ sơ", and the form of a new entry. */
  write: cells(Y, Y, N, Y, N),
  /** Row 3: the "Sửa" of a row. */
  edit: cells(Y, Y, N, Y, N),
  /** Row 4: the "Xoá" of the ticked rows. */
  delete: cells(Y, Y, N, Y, N),
  /** Row 6: "Nhập từ Excel". */
  import: cells(N, Y, N, Y, N),
  /** Row 9: "Ghi nhận rà soát". */
  recordReview: cells(Y, Y, Y, Y, N),
  /** Row 10: "Sửa tay thời hiệu" and "Không áp dụng". */
  adjustLimitation: cells(N, Y, N, Y, N),
  /** Row 13: the history of imports. */
  importHistory: cells(N, Y, N, Y, N),
  /** Row 15: the Excel export of the list and "Theo mẫu sổ". */
  exportList: cells(Y, Y, Y, Y, N),
  /** Row 16: the full Excel export. */
  exportFull: cells(N, Y, Y, Y, N),
} as const;
type Control = keyof typeof SPEC_CELLS;

/** The permission keys each column holds in a register (the second half of the starter templates, by action name). */
const ACTIONS: Record<Column, string[]> = {
  officer: ['read', 'write', 'edit', 'delete', 'restore', 'recordReview'],
  chief: ['read', 'write', 'edit', 'delete', 'import', 'restore', 'recordReview', 'adjustLimitation', 'exportFull'],
  leadership: ['read', 'recordReview', 'exportFull'],
  admin: ['read', 'write', 'edit', 'delete', 'import', 'restore', 'recordReview', 'adjustLimitation', 'exportFull'],
  nobody: [],
};
const SUBJECT = {
  [StayRegisterKind.SUSPENSION]: 'SuspensionEntry',
  [StayRegisterKind.DISCONTINUATION]: 'DiscontinuationEntry',
} as const;
const heldBy = (column: Column, register: StayRegisterKind): string[] =>
  ACTIONS[column].map((action) => `${action}:${SUBJECT[register]}`);

/** What the permission of a control is called on the register's subject. */
const PERMISSION_OF: Record<Control, string> = {
  read: 'read',
  write: 'write',
  edit: 'edit',
  delete: 'delete',
  import: 'import',
  recordReview: 'recordReview',
  adjustLimitation: 'adjustLimitation',
  importHistory: 'import',
  exportList: 'read',
  exportFull: 'exportFull',
};

const list = vi.mocked(stayRegisterApi.list);
const get = vi.mocked(api.get);
const { CASE, INCIDENT } = StayRecordKind;

const listItem = (register: StayRegisterKind, over: Partial<StayListItem> = {}) =>
  ({
    id: 'a',
    code: 'E-1',
    register,
    recordKind: register === StayRegisterKind.SUSPENSION ? INCIDENT : CASE,
    status: 'ACTIVE',
    updatedAt: '2026-05-01T08:00:00.000Z',
    // What the server says of the row: the person may edit it. Whether the screen DRAWS the button is the permission's.
    can: { edit: true, delete: true, restore: false },
    alert: null,
    reviews: [],
    maskedCells: [],
    _count: { accused: 0 },
    ...over,
  }) as unknown as StayListItem;

function renderList(register: StayRegisterKind) {
  const path = register === StayRegisterKind.SUSPENSION ? '/so-tam-dinh-chi' : '/so-dinh-chi';
  const Page = register === StayRegisterKind.SUSPENSION ? SuspensionRegisterListPage : DiscontinuationRegisterListPage;
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={path} element={<Page />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  held.value = null;
  list.mockReset().mockImplementation((q) =>
    Promise.resolve({
      items: [listItem(q.register as StayRegisterKind)],
      total: 1,
      page: 1,
      pageSize: 20,
    }),
  );
  vi.mocked(stayRegisterApi.listStats)
    .mockReset()
    .mockResolvedValue({ cards: [], recordKinds: { INCIDENT: 1, CASE: 1 } });
  get.mockReset().mockImplementation((url: string) =>
    Promise.resolve(
      url === '/stay-register/choices'
        ? { data: { canCreate: true, canEdit: true, units: [], officers: [] } }
        : url === '/settings/giao-dien'
          ? { data: { data: {} } }
          : { data: [] },
    ),
  );
  datLaiCauHinhGiaoDienChoCaKiem();
  layouts.list.mockReset().mockResolvedValue({ data: {} });
  layouts.luu.mockReset().mockResolvedValue({ data: {} });
  layouts.datLai.mockReset().mockResolvedValue({ data: { deleted: 1 } });
  densities.list.mockReset().mockResolvedValue({ data: {} });
  densities.luu.mockReset().mockResolvedValue({ data: {} });
  localStorage.clear();
  sessionStorage.clear();
});

describe('the matrix of the SPEC is consistent with the permissions each column holds', () => {
  it.each(Object.keys(SPEC_CELLS) as Control[])('%s: a column holds the permission exactly where the table says Có', (control) => {
    for (const column of COLUMNS) {
      const holds = ACTIONS[column].includes(PERMISSION_OF[control]);
      expect({ control, column, holds }).toEqual({ control, column, holds: SPEC_CELLS[control][column] === Y });
    }
  });
});

describe('the menu (row 1)', () => {
  it.each(COLUMNS)('%s: each register is in the menu exactly where the table says the person reads it', (column) => {
    for (const register of [StayRegisterKind.SUSPENSION, StayRegisterKind.DISCONTINUATION]) {
      const keys = heldBy(column, register);
      const shown = locMucTheoQuyen(stayRegisterMenu, (key) => keys.includes(key)).flatMap((group) =>
        (group.children ?? []).map((child) => child.path),
      );
      const path = register === StayRegisterKind.SUSPENSION ? '/so-tam-dinh-chi' : '/so-dinh-chi';
      expect({ register, shown: shown.includes(path) }).toEqual({ register, shown: SPEC_CELLS.read[column] === Y });
    }
  });
});

describe.each([StayRegisterKind.SUSPENSION, StayRegisterKind.DISCONTINUATION])('the list of the %s register', (register) => {
  /** Where each control of the list is drawn, and what it is called on the screen. */
  const LIST_CONTROLS: { control: Control; testId: string; extra?: string[] }[] = [
    { control: 'write', testId: 'stay-create' },
    { control: 'write', testId: 'stay-add-from-record' },
    { control: 'import', testId: 'stay-import' },
    { control: 'importHistory', testId: 'stay-import-history-open' },
    { control: 'exportList', testId: 'stay-export-list' },
    { control: 'exportFull', testId: 'stay-export-full' },
  ];

  it.each(COLUMNS)('%s: the buttons of the header and the exports are drawn exactly as the table says', async (column) => {
    // The person who reads nothing never reaches the list (the menu hides it, the server refuses): not drawn here.
    if (SPEC_CELLS.read[column] === N) return;
    held.value = heldBy(column, register);
    renderList(register);
    await screen.findByTestId('stay-row-a');
    for (const { control, testId } of LIST_CONTROLS) {
      const expected = SPEC_CELLS[control][column] === Y;
      expect({ column, testId, drawn: screen.queryByTestId(testId) !== null }).toEqual({ column, testId, drawn: expected });
    }
  });

  it.each(COLUMNS)('%s: the "Sửa" of a row is drawn exactly as the table says (row 3)', async (column) => {
    if (SPEC_CELLS.read[column] === N) return;
    held.value = heldBy(column, register);
    renderList(register);
    const row = await screen.findByTestId('stay-row-a');
    expect({ column, drawn: within(row).queryByTestId('btn-edit-a') !== null }).toEqual({
      column,
      drawn: SPEC_CELLS.edit[column] === Y,
    });
  });

  it.each(COLUMNS)('%s: the commands of the ticked rows (delete, review) are drawn exactly as the table says (rows 4, 9)', async (column) => {
    if (SPEC_CELLS.read[column] === N) return;
    held.value = heldBy(column, register);
    renderList(register);
    const row = await screen.findByTestId('stay-row-a');
    fireEvent.click(within(row).getByRole('checkbox'));
    await screen.findByTestId('stay-bulk-bar');
    expect({ column, delete: screen.queryByTestId('stay-bulk-delete') !== null }).toEqual({
      column,
      delete: SPEC_CELLS.delete[column] === Y,
    });
    expect({ column, review: screen.queryByTestId('stay-bulk-review') !== null }).toEqual({
      column,
      review: SPEC_CELLS.recordReview[column] === Y,
    });
    // Whoever reads may export the ticked rows (row 15).
    expect(screen.queryByTestId('stay-bulk-export')).not.toBeNull();
  });

  it('nobody-held permissions (an empty list, not "unknown") draw none of the controls above', async () => {
    held.value = [];
    renderList(register);
    await screen.findByTestId('stay-row-a');
    for (const { testId } of LIST_CONTROLS.filter((c) => c.control !== 'exportList'))
      expect(screen.queryByTestId(testId)).toBeNull();
  });
});

describe.each([
  [StayRegisterKind.SUSPENSION, '/so-tam-dinh-chi/new'],
  [StayRegisterKind.DISCONTINUATION, '/so-dinh-chi/new'],
] as const)('the form of a new entry of the %s register (row 2)', (register, path) => {
  it.each(COLUMNS)('%s: the form is drawn where the table says Có and refused where it says Không', async (column) => {
    if (SPEC_CELLS.read[column] === N && column !== 'nobody') return;
    held.value = heldBy(column, register);
    vi.mocked(stayRegisterApi.previewLimitation).mockResolvedValue({
      status: 'INSUFFICIENT',
      endsOn: null,
      mode: null,
      explanation: null,
      missing: [],
    } as never);
    vi.mocked(api.get).mockImplementation((url: string) =>
      Promise.resolve(
        url === '/stay-register/choices'
          ? { data: { canCreate: true, canEdit: true, units: [{ id: 't1', name: 'Đội 1', writable: true }], officers: [] } }
          : url.startsWith('/crimes')
            ? { data: { data: [] } }
            : { data: [] },
      ),
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={path} element={<StayEntryFormPage register={register} mode="create" />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    if (SPEC_CELLS.write[column] === Y) {
      expect(await screen.findByTestId('stay-save')).toBeInTheDocument();
      expect(screen.queryByText(L.forbidden)).toBeNull();
    } else {
      expect(await screen.findByRole('alert')).toHaveTextContent(L.forbidden);
      expect(screen.queryByTestId('stay-save')).toBeNull();
    }
  });
});

describe.each([StayRegisterKind.SUSPENSION, StayRegisterKind.DISCONTINUATION])('the sections of the form of the %s register', (register) => {
  const ENTRY = { id: 'e1', code: 'E-1', status: StayEntryStatus.ACTIVE, updatedAt: '2026-05-01T08:00:00.000Z' };
  const wrap = (node: React.ReactNode) =>
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);

  it.each(COLUMNS)('%s: "Ghi nhận rà soát" is drawn exactly as the table says (row 9)', async (column) => {
    if (SPEC_CELLS.read[column] === N) return;
    held.value = heldBy(column, register);
    const { stayReviewApi } = await import('../review.api');
    vi.mocked(stayReviewApi.history).mockResolvedValue({ items: [], lastReviewedOn: null, overdue: false });
    wrap(<ReviewSection register={register} entry={ENTRY} onChanged={vi.fn()} onReload={vi.fn()} />);
    await screen.findByTestId('review-last');
    expect({ column, drawn: screen.queryByTestId('review-record') !== null }).toEqual({
      column,
      drawn: SPEC_CELLS.recordReview[column] === Y,
    });
  });

  it.each(COLUMNS)('%s: the commands on the limitation are drawn exactly as the table says (row 10)', async (column) => {
    if (SPEC_CELLS.read[column] === N) return;
    held.value = heldBy(column, register);
    vi.mocked(stayRegisterApi.previewLimitation).mockResolvedValue({
      status: 'INSUFFICIENT',
      endsOn: null,
      mode: null,
      explanation: null,
      missing: [],
    } as never);
    wrap(
      <LimitationSection
        register={register}
        detail={
          {
            id: 'e1',
            status: StayEntryStatus.ACTIVE,
            limitationMode: StayLimitationMode.BY_OCCURRENCE,
            limitationEndsOn: null,
            limitationAdjustReason: null,
            updatedAt: ENTRY.updatedAt,
          } as unknown as StayEntryDetail
        }
        form={{ severity: '', occurredOn: '', receivedOn: '' }}
        masked={[]}
        dirty={false}
        onReload={vi.fn()}
        onChanged={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('limitation-section')).toBeInTheDocument());
    expect({ column, drawn: screen.queryByTestId('limitation-action-manual') !== null }).toEqual({
      column,
      drawn: SPEC_CELLS.adjustLimitation[column] === Y,
    });
  });
});
