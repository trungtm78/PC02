import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DirectoriesPage from '../DirectoriesPage';
import { stayDirectoryTypes } from '@/locales/stayDirectoryTypes.vi';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock('@/hooks/usePermission', () => ({
  usePermission: () => ({
    canCreate: () => true,
    canEdit: () => true,
    canDelete: () => true,
    canView: () => true,
  }),
}));

import { api } from '@/lib/api';
const m = vi.mocked(api) as unknown as { get: ReturnType<typeof vi.fn> };

/** The type codes the server returns for the register's three types (wire format of `Directory.type`). */
const STAY_TYPES = ['STAY_FILE_STATUS', 'STAY_RESOLUTION_RESULT', 'STAY_REVIEW_CONCLUSION'] as const;

function serve(types: string[]) {
  m.get.mockImplementation((url: string, config?: { params?: { type?: string } }) => {
    if (url === '/directories/types') return Promise.resolve({ data: types });
    if (url === '/directories') {
      const mat = {
        id: 'd1',
        type: config?.params?.type ?? 'STAY_FILE_STATUS',
        code: 'MAT',
        name: 'Mất',
        description: null,
        order: 3,
        isActive: true,
        parentId: null,
      };
      return Promise.resolve({ data: { data: [mat], total: 1 } });
    }
    return Promise.resolve({ data: { data: [] } });
  });
}

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '/', element: <DirectoriesPage /> }], { initialEntries: ['/'] });
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('Directories screen: the three directory types of the register', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists the three types by their Vietnamese names, not by their codes', async () => {
    serve(['CRIME', ...STAY_TYPES]);
    mount();
    for (const label of Object.values(stayDirectoryTypes)) {
      expect(await screen.findByRole('button', { name: label })).toBeInTheDocument();
    }
    for (const code of STAY_TYPES) {
      expect(screen.queryByText(code)).not.toBeInTheDocument();
    }
  });

  it('the names are the ones of the SPEC', () => {
    expect(stayDirectoryTypes).toEqual({
      STAY_FILE_STATUS: 'Tình trạng hồ sơ',
      STAY_RESOLUTION_RESULT: 'Kết quả giải quyết của sổ',
      STAY_REVIEW_CONCLUSION: 'Kết luận rà soát',
    });
  });

  it('keeps the crime article entry of the type list beside them', async () => {
    serve(['CRIME', ...STAY_TYPES]);
    mount();
    expect(await screen.findByRole('button', { name: 'Điều luật: mức mặc định' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tình trạng hồ sơ' })).toBeInTheDocument();
  });

  it('choosing a type reads that type and shows its rows, which an administrator can edit', async () => {
    serve(['CRIME', ...STAY_TYPES]);
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Tình trạng hồ sơ' }));
    await waitFor(() => {
      const calls = m.get.mock.calls.filter((c) => (c as [string])[0] === '/directories');
      const last = calls[calls.length - 1] as [string, { params?: { type?: string } }];
      expect(last[1].params?.type).toBe('STAY_FILE_STATUS');
    });
    const row = (await screen.findByText('Mất')).closest('tr') as HTMLElement;
    expect(within(row).getByTitle('Chỉnh sửa')).toBeInTheDocument();
    expect(within(row).getByTitle('Xóa')).toBeInTheDocument();
  });
});
