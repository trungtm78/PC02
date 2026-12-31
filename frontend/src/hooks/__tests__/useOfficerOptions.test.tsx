import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import { useOfficerOptions } from '../useOfficerOptions';

const get = vi.fn();
vi.mock('@/lib/api', () => ({ api: { get: (...a: unknown[]) => get(...a) } }));

function boc({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

/**
 * BH-126: the boxes that name an officer read a list every unit may read. `/admin/users` is the management list: it
 * refused 92 people on production, and their boxes were empty without a word.
 */
describe('useOfficerOptions', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue({ data: [] });
  });

  it('BH-126: asks for the options, never for the management list, and without a page to cut it short', async () => {
    renderHook(() => useOfficerOptions(true), { wrapper: boc });
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(get.mock.calls).toEqual([['/admin/users/options']]);
  });

  it('gives every person of the reply', async () => {
    const people = Array.from({ length: 501 }, (_, i) => ({ id: `a${i}`, username: `cb${i}` }));
    get.mockResolvedValue({ data: { data: people, total: 501 } });
    const { result } = renderHook(() => useOfficerOptions(true), { wrapper: boc });
    await waitFor(() => expect(result.current.data).toHaveLength(501));
  });

  it('a refused list is an error the boxes can tell, not an empty list', async () => {
    get.mockRejectedValue(new Error('403'));
    const { result } = renderHook(() => useOfficerOptions(true), { wrapper: boc });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });

  /**
   * UAT prod 19/09/2026: 13 cặp trùng họ tên (vd tài khoản cũ `mrtea` và `tra.buithanh.doi2` đều "Bùi Thanh Trà") →
   * hai dòng y hệt trong ô chọn, chọn nhầm là lọc ra 0. Trùng thì ghi kèm tên đăng nhập.
   */
  it('trùng họ tên → ghi kèm tên đăng nhập để phân biệt; không trùng thì giữ nguyên', async () => {
    get.mockResolvedValue({
      data: {
        data: [
          { id: 'u1', firstName: 'Trà', lastName: 'Bùi Thanh', username: 'mrtea' },
          { id: 'u2', firstName: 'Trà', lastName: 'Bùi Thanh', username: 'tra.buithanh.doi2' },
          { id: 'u3', firstName: 'An', lastName: 'Nguyễn', username: 'an' },
        ],
        total: 3,
      },
    });
    const { result } = renderHook(() => useOfficerOptions(true), { wrapper: boc });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data).toEqual([
      { value: 'u1', label: 'Bùi Thanh Trà (mrtea)', teams: [] },
      { value: 'u2', label: 'Bùi Thanh Trà (tra.buithanh.doi2)', teams: [] },
      { value: 'u3', label: 'Nguyễn An', teams: [] },
    ]);
  });

  it('trùng tên mà thiếu tên đăng nhập thì kèm id', async () => {
    get.mockResolvedValue({ data: [{ id: 'x1', firstName: 'Bình', lastName: 'Lê' }, { id: 'x2', firstName: 'Bình', lastName: 'Lê' }] });
    const { result } = renderHook(() => useOfficerOptions(true), { wrapper: boc });
    await waitFor(() => expect(result.current.data?.map((o) => o.label)).toEqual(['Lê Bình (x1)', 'Lê Bình (x2)']));
  });

  it('dựng nhãn từ họ tên, lùi về tên đăng nhập khi thiếu', async () => {
    get.mockResolvedValue({
      data: [
        { id: 'u1', firstName: 'An', lastName: 'Nguyễn' },
        { id: 'u2', username: 'canbo2' },
      ],
    });

    const { result } = renderHook(() => useOfficerOptions(true), { wrapper: boc });

    await waitFor(() => expect(result.current.data).toBeDefined());
    // `teams: []` là khoá THÊM — máy chủ chưa gửi tổ thì quy về mảng rỗng ngay trong hook.
    expect(result.current.data).toEqual([
      { value: 'u2', label: 'canbo2', teams: [] },
      { value: 'u1', label: 'Nguyễn An', teams: [] },
    ]);
  });
});

/**
 * Ô chọn cán bộ trên form gom nhóm theo TỔ, nên phần tử phải mang tổ của người ấy.
 * `teams` là khoá THÊM: ba trang danh sách chỉ đọc `{value,label}` nên không ai vỡ.
 */
describe('useOfficerOptions — tổ của cán bộ', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('mang `teams` của máy chủ xuống từng phần tử', async () => {
    get.mockResolvedValue({
      data: {
        data: [
          {
            id: 'u1',
            lastName: 'Nguyễn Văn',
            firstName: 'A',
            teams: [{ teamId: 't1', teamName: 'Tổ 1', isLeader: false }],
          },
        ],
        total: 1,
      },
    });

    const { result } = renderHook(() => useOfficerOptions(true), { wrapper: boc });
    await waitFor(() => expect(result.current.data).toBeDefined());

    // Giữ NGUYÊN hình máy chủ trả, kể cả `isLeader`: ô chọn theo tổ cần biết ai là tổ trưởng
    // để xếp lên đầu nhóm. Cắt bớt ở đây là buộc tầng trên hỏi lại lần nữa.
    // `laDiaBan` mặc định false khi máy chủ không gửi — tổ chức năng là mặc định an toàn:
    // đoán nhầm thành địa bàn sẽ đẩy cả một tổ công tác thật xuống nhóm gộp.
    expect(result.current.data?.[0]).toEqual({
      value: 'u1',
      label: 'Nguyễn Văn A',
      teams: [
        { teamId: 't1', teamName: 'Tổ 1', isLeader: false, laDiaBan: false },
      ],
    });
  });

  it('người chưa thuộc tổ nào ra `teams: []`, không phải undefined', async () => {
    // Tầng dựng nhóm gom mảng rỗng vào "Chưa có tổ"; `undefined` làm nó nổ.
    get.mockResolvedValue({ data: { data: [{ id: 'u2', username: 'b' }], total: 1 } });

    const { result } = renderHook(() => useOfficerOptions(true), { wrapper: boc });
    await waitFor(() => expect(result.current.data).toBeDefined());

    expect(result.current.data?.[0].teams).toEqual([]);
  });
});
