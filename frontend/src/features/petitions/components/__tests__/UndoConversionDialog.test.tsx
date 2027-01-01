import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { api } from '@/lib/api';
import { UndoConversionDialog } from '../UndoConversionDialog';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
const get = api.get as ReturnType<typeof vi.fn>;
const post = api.post as ReturnType<typeof vi.fn>;

const preview = {
  kind: 'INCIDENT',
  code: 'VV-2027-00012',
  name: 'Vụ việc chuyển nhầm',
  alreadyDeleted: false,
  files: 2,
  allowed: true,
  reasons: [],
};
const open = (answer: object = {}) => {
  get.mockResolvedValue({ data: { data: { ...preview, ...answer } } });
  const onClose = vi.fn();
  const onUndone = vi.fn();
  render(<UndoConversionDialog petitionId="p1" onClose={onClose} onUndone={onUndone} />);
  return { onClose, onUndone };
};
const refusal = (status: number, message: string) =>
  Object.assign(new Error('x'), { isAxiosError: true, response: { status, data: { error: { code: 'X', message, details: [] } } } });

describe('UndoConversionDialog (BH-63)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says what is deleted and what returns, then sends the reason', async () => {
    const { onUndone } = open();
    post.mockResolvedValue({ data: { success: true } });
    expect(await screen.findByText(/Vụ việc chuyển nhầm/)).toBeInTheDocument();
    expect(screen.getByText(/bị xoá khỏi danh sách/)).toBeInTheDocument();
    expect(screen.getByText(/2 tệp của đơn vẫn nằm ở đơn/)).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('undo-conversion-reason'), { target: { value: '  chuyển nhầm  ' } });
    fireEvent.click(screen.getByTestId('undo-conversion-confirm'));
    await waitFor(() => expect(onUndone).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/petitions/p1/undo-conversion', { reason: 'chuyển nhầm' });
  });

  it('asks for a reason before anything is sent', async () => {
    open();
    fireEvent.click(await screen.findByTestId('undo-conversion-confirm'));
    expect(screen.getByText('Nhập lý do hoàn tác.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('says why it cannot be done, and offers no button for it', async () => {
    open({ allowed: false, reasons: ['Vụ việc đã có 1 tệp đính kèm thêm.'] });
    expect(await screen.findByTestId('undo-conversion-blocked')).toHaveTextContent('1 tệp đính kèm thêm');
    expect(screen.queryByTestId('undo-conversion-confirm')).not.toBeInTheDocument();
  });

  it('a record deleted before: only the link goes', async () => {
    open({ alreadyDeleted: true });
    expect(await screen.findByText(/đã bị xoá trước đó/)).toBeInTheDocument();
  });

  it('a refusal of the server is shown and the reason kept', async () => {
    const { onUndone } = open();
    post.mockRejectedValue(refusal(409, 'Đơn vừa được người khác sửa'));
    fireEvent.change(await screen.findByTestId('undo-conversion-reason'), { target: { value: 'nhầm' } });
    fireEvent.click(screen.getByTestId('undo-conversion-confirm'));
    expect(await screen.findByText('Đơn vừa được người khác sửa')).toBeInTheDocument();
    expect(screen.getByTestId('undo-conversion-reason')).toHaveValue('nhầm');
    expect(onUndone).not.toHaveBeenCalled();
  });

  it('a check that failed can be tried again', async () => {
    get.mockRejectedValueOnce(refusal(500, 'Lỗi máy chủ'));
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText(/Vụ việc chuyển nhầm/)).toBeInTheDocument();
    expect(screen.queryByText('Lỗi máy chủ')).not.toBeInTheDocument();
  });
});
