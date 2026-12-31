import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { DataAccessDialog } from '../DataAccessDialog';
import type { DataAccess } from '../dataAccess';

const get = vi.fn();
const put = vi.fn();
vi.mock('@/lib/api', () => ({ api: { get: (...a: unknown[]) => get(...a), put: (...a: unknown[]) => put(...a) } }));

const read = (over: Partial<DataAccess> = {}): DataAccess => ({
  user: { id: 'u1', name: 'Nguyễn Văn A', isAdmin: false },
  ownUnits: [{ id: 't2', name: 'Đội 2' }],
  units: [
    { id: 't1', name: 'Đội 1 (TT)', view: false, update: false },
    { id: 't4', name: 'Đội 4', view: true, update: false },
    { id: 'c1', name: 'Tổ công tác Số 1', view: true, update: true },
  ],
  version: 'v1',
  ...over,
});

const refusal = (status: number, code: string) =>
  new AxiosError('refused', 'ERR', { headers: new AxiosHeaders() }, null, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { success: false, code, error: { code, message: code, details: [] } },
  });

function open() {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  render(<DataAccessDialog userId="u1" userName="Nguyễn Văn A" onClose={onClose} onSaved={onSaved} />);
  return { onClose, onSaved };
}

const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const all = (column: string) => box(`Chọn tất cả 3 đơn vị, cột ${column}`);
const counts = () => screen.getByTestId('data-access-counts').textContent;
const save = () => fireEvent.click(screen.getByTestId('data-access-save'));

beforeEach(() => {
  vi.restoreAllMocks();
  get.mockReset().mockResolvedValue({ data: read() });
  put.mockReset().mockResolvedValue({ data: {} });
});

describe('DataAccessDialog', () => {
  it('shows the units the person belongs to as text, and the others with what is held', async () => {
    open();
    expect(await screen.findByTestId('data-access-own-units')).toHaveTextContent('Đơn vị đang thuộc về (đã có quyền, không cần chọn): Đội 2');
    expect(screen.queryByRole('checkbox', { name: 'Xem Đội 2' })).toBeNull();
    expect(box('Xem Đội 4')).toBeChecked();
    expect(box('Cập nhật Đội 4')).not.toBeChecked();
    expect(counts()).toBe('Đang chọn: xem 2, cập nhật 1 đơn vị');
  });

  it('updating includes seeing: ticking one ticks the other, unticking seeing unticks updating', async () => {
    open();
    await screen.findByTestId('data-access-own-units');
    fireEvent.click(box('Cập nhật Đội 1 (TT)'));
    expect(box('Xem Đội 1 (TT)')).toBeChecked();
    fireEvent.click(box('Xem Đội 1 (TT)'));
    expect(box('Cập nhật Đội 1 (TT)')).not.toBeChecked();
    fireEvent.click(box('Cập nhật Tổ công tác Số 1'));
    expect(box('Xem Tổ công tác Số 1')).toBeChecked();
  });

  it('unticking "update" takes back the "view" it brought, and only that (BH-27)', async () => {
    open();
    await screen.findByTestId('data-access-own-units');
    fireEvent.click(all('Cập nhật'));
    expect(counts()).toBe('Đang chọn: xem 3, cập nhật 3 đơn vị');
    fireEvent.click(all('Cập nhật'));
    expect(counts()).toBe('Đang chọn: xem 2, cập nhật 0 đơn vị');
    expect(box('Xem Đội 1 (TT)')).not.toBeChecked();
    expect(box('Xem Đội 4')).toBeChecked();
  });

  it('reloading the page asks first when something was changed, and only then (BH-56)', async () => {
    open();
    await screen.findByTestId('data-access-own-units');
    const reload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(reload()).toBe(false);
    fireEvent.click(box('Xem Đội 1 (TT)'));
    expect(reload()).toBe(true);
    fireEvent.click(box('Xem Đội 1 (TT)'));
    expect(reload()).toBe(false);
  });

  it('searches without accents, and what the search hides stays ticked and is saved', async () => {
    const { onSaved, onClose } = open();
    await screen.findByTestId('data-access-own-units');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'doi 1' } });
    expect(screen.getAllByRole('row')).toHaveLength(2);
    fireEvent.click(box('Xem Đội 1 (TT)'));
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [url, body] = put.mock.calls[0];
    expect(url).toBe('/admin/users/u1/data-access');
    expect(body.version).toBe('v1');
    expect([...body.view].sort()).toEqual(['c1', 't1', 't4']);
    expect(body.update).toEqual(['c1']);
    expect(onSaved).toHaveBeenCalledWith('Đã lưu quyền dữ liệu của Nguyễn Văn A: xem 3, cập nhật 1 đơn vị');
  });

  it('says when the search finds no unit', async () => {
    open();
    await screen.findByTestId('data-access-own-units');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } });
    expect(screen.getByText(/Không có đơn vị nào khớp "zzz".*phường\/xã.*đang thuộc về/)).toBeInTheDocument();
  });

  it('selects every unit of a column, the hidden ones too, and says so while a search is on', async () => {
    open();
    await screen.findByTestId('data-access-own-units');
    expect(all('Xem').indeterminate).toBe(true);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'doi 4' } });
    expect(screen.getByText(/áp dụng cho cả 3 đơn vị/)).toBeInTheDocument();
    fireEvent.click(all('Cập nhật'));
    expect(counts()).toBe('Đang chọn: xem 3, cập nhật 3 đơn vị');
    fireEvent.click(all('Xem'));
    expect(counts()).toBe('Đang chọn: xem 0, cập nhật 0 đơn vị');
  });

  it('a conflict keeps the dialog, loads the new values and saves on the new version', async () => {
    put.mockRejectedValueOnce(refusal(409, 'DATA_ACCESS_CONFLICT'));
    const { onClose, onSaved } = open();
    await screen.findByTestId('data-access-own-units');
    get.mockResolvedValue({ data: read({ version: 'v2', units: [{ id: 't4', name: 'Đội 4', view: true, update: true }] }) });
    fireEvent.click(box('Xem Đội 1 (TT)'));
    save();
    expect(await screen.findByTestId('data-access-error')).toHaveTextContent('Người khác vừa đổi');
    expect(await screen.findByRole('checkbox', { name: 'Cập nhật Đội 4' })).toBeChecked();
    expect(onClose).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByTestId('data-access-save')).toBeDisabled();
    fireEvent.click(box('Cập nhật Đội 4'));
    save();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    expect(put.mock.calls[1][1].version).toBe('v2');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('has nothing to save until something changed, and nothing to tick while saving', async () => {
    let settle: (v: unknown) => void = () => {};
    put.mockReturnValue(new Promise((r) => (settle = r)));
    const { onClose } = open();
    await screen.findByTestId('data-access-own-units');
    expect(screen.getByTestId('data-access-save')).toBeDisabled();
    fireEvent.click(box('Xem Đội 1 (TT)'));
    expect(all('Xem')).toBeEnabled();
    save();
    for (const b of screen.getAllByRole('checkbox')) expect(b).toBeDisabled();
    settle({ data: {} });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('any other failure keeps the ticks', async () => {
    put.mockRejectedValueOnce(refusal(500, 'INTERNAL_ERROR'));
    open();
    await screen.findByTestId('data-access-own-units');
    fireEvent.click(box('Xem Đội 1 (TT)'));
    save();
    expect(await screen.findByTestId('data-access-error')).toHaveTextContent('Các ô đã chọn vẫn còn');
    expect(box('Xem Đội 1 (TT)')).toBeChecked();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('an administrator already sees everything: only that sentence, nothing to tick or save', async () => {
    get.mockResolvedValue({ data: read({ user: { id: 'u1', name: 'A', isAdmin: true }, units: [] }) });
    open();
    expect(await screen.findByText('Quản trị viên đã thấy toàn bộ dữ liệu')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).queryByRole('checkbox')).toBeNull();
    expect(screen.queryByTestId('data-access-save')).toBeNull();
  });

  it('a failed load can be retried and is not shown as an empty list', async () => {
    get.mockRejectedValueOnce(refusal(500, 'INTERNAL_ERROR'));
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByTestId('data-access-own-units')).toBeInTheDocument();
  });

  it('asks before dropping a change, and not when nothing changed', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = open();
    await screen.findByTestId('data-access-own-units');
    fireEvent.click(box('Xem Đội 1 (TT)'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(box('Xem Đội 1 (TT)'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
