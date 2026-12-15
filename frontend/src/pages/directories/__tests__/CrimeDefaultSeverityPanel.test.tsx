import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CrimeDefaultSeverityPanel } from '../CrimeDefaultSeverityPanel';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
import { api } from '@/lib/api';
const m = vi.mocked(api) as unknown as {
  get: ReturnType<typeof vi.fn>;
  patch: ReturnType<typeof vi.fn>;
};

Element.prototype.scrollIntoView = vi.fn();

type Row = {
  id: string;
  code: string;
  name: string;
  articleNo: number;
  pc02Relevant: boolean;
  defaultSeverity: string | null;
  abbreviation: string;
};

/** The server side of the test: a small article table the PATCH route writes into. */
let table: Row[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  table = [
    { id: 'a', code: 'D123', name: 'Tội giết người', articleNo: 123, pc02Relevant: true, defaultSeverity: null, abbreviation: 'Giết người' },
    { id: 'b', code: 'D173', name: 'Tội trộm cắp tài sản', articleNo: 173, pc02Relevant: true, defaultSeverity: 'NGHIEM_TRONG', abbreviation: 'Trộm cắp tài sản' },
    { id: 'c', code: 'D251', name: 'Tội mua bán trái phép chất ma túy', articleNo: 251, pc02Relevant: false, defaultSeverity: null, abbreviation: 'Mua bán trái phép chất ma túy' },
  ];
  m.get.mockImplementation(() => Promise.resolve({ data: { data: table.map((r) => ({ ...r })) } }));
  m.patch.mockImplementation((url: string, body: { defaultSeverity: string | null }) => {
    const id = url.split('/')[2];
    const row = table.find((r) => r.id === id);
    if (row) row.defaultSeverity = body.defaultSeverity;
    return Promise.resolve({ data: row });
  });
});

function dung(canEdit = true) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CrimeDefaultSeverityPanel canEdit={canEdit} />
    </QueryClientProvider>,
  );
}

describe('CrimeDefaultSeverityPanel', () => {
  it('lists every article, also those outside PC02, with its abbreviated name and its default or "Chưa đặt"', async () => {
    dung();
    await screen.findByTestId('crime-default-row-D123');
    expect(screen.getByTestId('crime-default-row-D251')).toBeInTheDocument();
    const row = screen.getByTestId('crime-default-row-D173');
    expect(within(row).getByText('Trộm cắp tài sản')).toBeInTheDocument();
    expect(screen.getByTestId('crime-default-value-D173')).toHaveTextContent('Nghiêm trọng');
    expect(screen.getByTestId('crime-default-value-D123')).toHaveTextContent('Chưa đặt');
  });

  it('finds an article by an unaccented part of its name', async () => {
    dung();
    await screen.findByTestId('crime-default-row-D123');
    fireEvent.change(screen.getByTestId('crime-default-search'), { target: { value: 'giet nguoi' } });
    expect(screen.getByTestId('crime-default-row-D123')).toBeInTheDocument();
    expect(screen.queryByTestId('crime-default-row-D173')).toBeNull();
  });

  it('sets a default: pick a gravity in the FKSelect, save, and the row shows it after the reload', async () => {
    dung();
    await screen.findByTestId('crime-default-row-D123');
    fireEvent.click(screen.getByTestId('crime-default-edit-D123'));
    fireEvent.click(screen.getByTestId('crime-default-select-D123-trigger'));
    fireEvent.click(screen.getByTestId('crime-default-select-D123-option-RAT_NGHIEM_TRONG'));
    fireEvent.click(screen.getByTestId('crime-default-save-D123'));

    await waitFor(() =>
      expect(m.patch).toHaveBeenCalledWith('/crimes/a/default-severity', { defaultSeverity: 'RAT_NGHIEM_TRONG' }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('crime-default-value-D123')).toHaveTextContent('Rất nghiêm trọng'),
    );
    expect(screen.queryByTestId('crime-default-select-D123-trigger')).toBeNull();
  });

  it('changes a default that is already set', async () => {
    dung();
    await screen.findByTestId('crime-default-row-D173');
    fireEvent.click(screen.getByTestId('crime-default-edit-D173'));
    // The editor starts from the stored value.
    expect(screen.getByTestId('crime-default-select-D173-trigger')).toHaveTextContent('Nghiêm trọng');
    fireEvent.click(screen.getByTestId('crime-default-select-D173-trigger'));
    fireEvent.click(screen.getByTestId('crime-default-select-D173-option-IT_NGHIEM_TRONG'));
    fireEvent.click(screen.getByTestId('crime-default-save-D173'));
    await waitFor(() =>
      expect(m.patch).toHaveBeenCalledWith('/crimes/b/default-severity', { defaultSeverity: 'IT_NGHIEM_TRONG' }),
    );
  });

  it('clears a default by emptying the FKSelect and saving: null goes to the server', async () => {
    dung();
    await screen.findByTestId('crime-default-row-D173');
    fireEvent.click(screen.getByTestId('crime-default-edit-D173'));
    fireEvent.click(screen.getByTestId('crime-default-select-D173-clear'));
    fireEvent.click(screen.getByTestId('crime-default-save-D173'));
    await waitFor(() =>
      expect(m.patch).toHaveBeenCalledWith('/crimes/b/default-severity', { defaultSeverity: null }),
    );
    await waitFor(() => expect(screen.getByTestId('crime-default-value-D173')).toHaveTextContent('Chưa đặt'));
  });

  it('clears a default with the "Bỏ mức" button, and offers it only on an article that has one', async () => {
    dung();
    await screen.findByTestId('crime-default-row-D173');
    expect(screen.queryByTestId('crime-default-clear-D123')).toBeNull();
    fireEvent.click(screen.getByTestId('crime-default-clear-D173'));
    await waitFor(() =>
      expect(m.patch).toHaveBeenCalledWith('/crimes/b/default-severity', { defaultSeverity: null }),
    );
    await waitFor(() => expect(screen.queryByTestId('crime-default-clear-D173')).toBeNull());
    expect(screen.getByTestId('crime-default-value-D173')).toHaveTextContent('Chưa đặt');
  });

  it('cancelling the edit sends nothing and keeps the stored value', async () => {
    dung();
    await screen.findByTestId('crime-default-row-D173');
    fireEvent.click(screen.getByTestId('crime-default-edit-D173'));
    fireEvent.click(screen.getByTestId('crime-default-cancel-D173'));
    expect(m.patch).not.toHaveBeenCalled();
    expect(screen.getByTestId('crime-default-value-D173')).toHaveTextContent('Nghiêm trọng');
  });

  it('shows the failure and keeps the editor open with the chosen value when the save fails', async () => {
    m.patch.mockRejectedValueOnce({});
    dung();
    await screen.findByTestId('crime-default-row-D123');
    fireEvent.click(screen.getByTestId('crime-default-edit-D123'));
    fireEvent.click(screen.getByTestId('crime-default-select-D123-trigger'));
    fireEvent.click(screen.getByTestId('crime-default-select-D123-option-NGHIEM_TRONG'));
    fireEvent.click(screen.getByTestId('crime-default-save-D123'));
    expect(await screen.findByTestId('crime-default-error')).toHaveTextContent(
      'Không lưu được mức mặc định',
    );
    expect(screen.getByTestId('crime-default-select-D123-trigger')).toHaveTextContent('Nghiêm trọng');
  });

  it('offers no edit control to a person without the right to edit directories', async () => {
    dung(false);
    await screen.findByTestId('crime-default-row-D173');
    expect(screen.queryByTestId('crime-default-edit-D173')).toBeNull();
    expect(screen.queryByTestId('crime-default-clear-D173')).toBeNull();
    expect(screen.getByTestId('crime-default-value-D173')).toHaveTextContent('Nghiêm trọng');
  });

  it('says so when the list cannot be loaded, instead of showing an empty table', async () => {
    m.get.mockRejectedValue(new Error('down'));
    dung();
    expect(await screen.findByTestId('crime-default-load-error')).toBeInTheDocument();
  });
});
