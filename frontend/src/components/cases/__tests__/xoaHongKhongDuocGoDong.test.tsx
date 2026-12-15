import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { VksMeetingsTab } from '../VksMeetingsTab';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

import { api } from '@/lib/api';
const m = vi.mocked(api) as unknown as Record<'get' | 'delete', ReturnType<typeof vi.fn>>;

/**
 * A FAILED delete must leave the row in the list.
 *
 * The meeting-minutes tab once removed the row from local state inside the `catch` of the delete
 * call: the server refused, the screen dropped the row, and a reload brought it back. Minutes of a
 * meeting with the procuracy are procedural records, not drafts.
 */
const LOI = {
  isAxiosError: true,
  response: {
    status: 409,
    data: { success: false, error: { code: 'CONFLICT', message: 'Không xoá được', details: [] } },
  },
};

const BIEN_BAN = [
  { id: 'm1', ngayHop: '2026-01-01', noiDung: 'Nội dung họp', ketLuan: null, nguoiChuTri: null },
];

let xacNhanGoc: typeof window.confirm;
beforeEach(() => {
  vi.clearAllMocks();
  xacNhanGoc = window.confirm;
  window.confirm = () => true;
});
afterEach(() => {
  window.confirm = xacNhanGoc;
});

describe('VksMeetingsTab — xoá thất bại', () => {
  const nap = () => m.get.mockResolvedValue({ data: { data: BIEN_BAN } });

  it('dòng vẫn còn trong danh sách khi máy chủ từ chối xoá', async () => {
    nap();
    m.delete.mockRejectedValue(LOI);
    render(<VksMeetingsTab entityId="c1" entityType="case" />);
    await screen.findByTestId('meeting-row-m1');
    fireEvent.click(screen.getByTestId('btn-delete-meeting-m1'));
    await waitFor(() => expect(m.delete).toHaveBeenCalled());
    expect(screen.getByTestId('meeting-row-m1')).toBeInTheDocument();
  });

  it('nói rõ lý do máy chủ từ chối', async () => {
    nap();
    m.delete.mockRejectedValue(LOI);
    render(<VksMeetingsTab entityId="c1" entityType="case" />);
    await screen.findByTestId('meeting-row-m1');
    fireEvent.click(screen.getByTestId('btn-delete-meeting-m1'));
    expect(await screen.findByTestId('vks-meetings-error')).toHaveTextContent(/Không xoá được/);
  });
});

/**
 * Xoá THÀNH CÔNG nhưng LÀM MỚI danh sách hỏng — không được báo là xoá hỏng.
 *
 * Codex bắt lớp này ngay sau bản vá đầu: gộp `api.delete` và `fetchPlans()` vào cùng một `try`
 * nên lỗi của phép làm mới rơi vào `catch` của phép xoá. Hậu quả: bản ghi đã mất thật trên máy
 * chủ, nhưng giao diện nói "chưa xoá được" và giữ dòng lại — người dùng bấm xoá lại một thứ
 * không còn tồn tại.
 *
 * Ranh giới đúng: hễ lời gọi ghi đã trả về, thao tác coi như xong. Mọi lỗi sau đó thuộc về việc
 * hiển thị, không thuộc về kết quả nghiệp vụ.
 */
describe('Xoá xong nhưng làm mới hỏng', () => {
  it('VksMeetingsTab — dòng vẫn biến mất và KHÔNG báo lỗi', async () => {
    m.get
      .mockResolvedValueOnce({ data: { data: BIEN_BAN } })
      .mockRejectedValue(new Error('mat mang'));
    m.delete.mockResolvedValue({ data: {} });
    render(<VksMeetingsTab entityId="c1" entityType="case" />);
    await screen.findByTestId('meeting-row-m1');
    fireEvent.click(screen.getByTestId('btn-delete-meeting-m1'));
    await waitFor(() => expect(screen.queryByTestId('meeting-row-m1')).not.toBeInTheDocument());
    expect(screen.queryByTestId('vks-meetings-error')).not.toBeInTheDocument();
  });
});
