// BH-37: the confirmation named the petition by its id alone, and said nothing about its reports, files or incident.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FlashMessageBar } from '@/components/shared/FlashMessageBar';
import { dismissFlash } from '@/hooks/useFlashMessage';
import { api } from '@/lib/api';
import { DeleteResourceModalProvider } from '../DeleteResourceModalProvider';
import { useDeleteResourceModal } from '../DeleteResourceModalContext';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), delete: vi.fn() } }));
const http = api as unknown as { get: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };

const PETITION = { stt: '2027-692', senderName: 'Sender One', linkedIncident: null, linkedCase: null };

function answer(petition: object, { results = 0, files = 0 as number | 'refused' } = {}) {
  http.get.mockImplementation((url: string) => {
    if (url === '/petitions/p1') return Promise.resolve({ data: { data: { ...PETITION, ...petition } } });
    if (url === '/petitions/p1/results') return Promise.resolve({ data: { total: results } });
    return files === 'refused' ? Promise.reject(new Error('403')) : Promise.resolve({ data: { total: files } });
  });
}

function Opener() {
  const modal = useDeleteResourceModal();
  return (
    <button onClick={() => modal.open({ resourceType: 'petitions', recordId: 'p1' })} data-testid="open">
      open
    </button>
  );
}
const open = () => {
  render(
    <DeleteResourceModalProvider>
      <FlashMessageBar />
      <Opener />
    </DeleteResourceModalProvider>,
  );
  fireEvent.click(screen.getByTestId('open'));
};

beforeEach(() => {
  vi.clearAllMocks();
  dismissFlash();
  http.delete.mockResolvedValue({ data: {} });
});

describe('deleting a petition', () => {
  it('names it as the lists do, with its sender, and counts what goes with it', async () => {
    answer({ linkedIncident: { code: 'VV-2026-00012', name: 'Lost bike' } }, { results: 2, files: 3 });
    open();
    expect(screen.getByTestId('btn-confirm-delete')).toBeDisabled();
    const facts = await screen.findByTestId('xoa-don-he-qua');
    expect(screen.getByTestId('xoa-ten-ban-ghi')).toHaveTextContent('đơn 27-692, người gửi Sender One');
    expect(facts).toHaveTextContent('2 lần báo cáo kết quả xử lý, 3 tệp đính kèm');
    expect(facts).toHaveTextContent('VV-2026-00012, Lost bike');
    expect(screen.getByTestId('btn-confirm-delete')).toBeEnabled();
  });

  it('says there is nothing with it when there is nothing', async () => {
    answer({});
    open();
    expect(await screen.findByTestId('xoa-don-he-qua')).toHaveTextContent('chưa có báo cáo kết quả hay tệp');
  });

  it('files the person may not count are still mentioned', async () => {
    answer({}, { files: 'refused' });
    open();
    expect(await screen.findByTestId('xoa-don-he-qua')).toHaveTextContent('tệp đính kèm nếu có');
  });

  it('is not confirmed while what goes with it is unknown', async () => {
    http.get.mockRejectedValueOnce(new Error('network'));
    http.get.mockRejectedValue(new Error('network'));
    open();
    expect(await screen.findByTestId('xoa-don-loi-tai')).toBeInTheDocument();
    expect(screen.getByTestId('btn-confirm-delete')).toBeDisabled();
    answer({});
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => expect(screen.getByTestId('btn-confirm-delete')).toBeEnabled());
  });

  it('BH-33: says it was deleted', async () => {
    answer({});
    open();
    await screen.findByTestId('xoa-don-he-qua');
    fireEvent.click(screen.getByTestId('btn-confirm-delete'));
    expect(await screen.findByTestId('flash-message')).toHaveTextContent('Đã xóa đơn 27-692, người gửi Sender One.');
  });
});
