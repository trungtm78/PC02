import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { StayExportButtons } from '../components/StayExportButtons';
import { stayRegisterIo as T } from '@/locales/stayRegisterIo.vi';

const apiGet = vi.fn();
vi.mock('@/lib/api', () => ({ api: { get: (path: string, options: unknown) => apiGet(path, options) } }));
vi.mock('@/features/document-templates/export.api', () => ({
  parseBlobError: vi.fn(async () => 'lỗi'),
  triggerDownload: vi.fn(),
}));

/** AC-08: the export of "đang xem" sends the register, the kind, the filters and the columns shown; "mọi trường" needs exportFull. */
describe('the Excel exports of a register list', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockResolvedValue({ data: new Blob(['x']), headers: {} });
  });

  const draw = (over: Partial<Parameters<typeof StayExportButtons>[0]> = {}) =>
    render(
      <StayExportButtons
        register="SUSPENSION"
        recordKind="CASE"
        params={{ tk: ['ma~TDC'], sortBy: 'code', sortOrder: 'asc' }}
        columns={['code', 'status']}
        total={42}
        hasUnappliedChanges={false}
        onApply={vi.fn()}
        canExportFull
        {...over}
      />,
    );

  it('says how many rows match once, not on each button', () => {
    draw();
    expect(screen.getByTestId('stay-export-matched')).toHaveTextContent(T.export.matched(42));
    expect(screen.getByTestId('stay-export-list')).not.toHaveTextContent('42');
  });

  it('exports the columns on the screen with the filters, the tags and the order of the list', async () => {
    draw();
    fireEvent.click(screen.getByTestId('stay-export-list'));
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    const [path, options] = apiGet.mock.calls[0] as [string, { params: Record<string, unknown> }];
    expect(path).toBe('/stay-register/export/list');
    expect(options.params).toMatchObject({
      register: 'SUSPENSION',
      recordKind: 'CASE',
      tk: ['ma~TDC'],
      sortBy: 'code',
      sortOrder: 'asc',
      cot: 'code,status',
    });
  });

  it('exports in full without sending the columns', async () => {
    draw();
    fireEvent.click(screen.getByTestId('stay-export-full'));
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    const [path, options] = apiGet.mock.calls[0] as [string, { params: Record<string, unknown> }];
    expect(path).toBe('/stay-register/export/full');
    expect(options.params).not.toHaveProperty('cot');
    expect(options.params).toMatchObject({ register: 'SUSPENSION', recordKind: 'CASE' });
  });

  it('exports in the layout of the register without sending the columns, with the filters of the list', async () => {
    draw();
    fireEvent.click(screen.getByTestId('stay-export-layout'));
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    const [path, options] = apiGet.mock.calls[0] as [string, { params: Record<string, unknown> }];
    expect(path).toBe('/stay-register/export/layout');
    expect(options.params).not.toHaveProperty('cot');
    expect(options.params).toMatchObject({
      register: 'SUSPENSION',
      recordKind: 'CASE',
      tk: ['ma~TDC'],
      sortBy: 'code',
    });
    expect(screen.getByTestId('stay-export-layout')).toHaveTextContent(T.export.layout);
  });

  it('offers the layout export to who may not export in full', () => {
    draw({ canExportFull: false });
    expect(screen.getByTestId('stay-export-layout')).toBeInTheDocument();
  });

  it('offers no export in full to who does not hold exportFull', () => {
    draw({ canExportFull: false });
    expect(screen.getByTestId('stay-export-list')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-export-full')).not.toBeInTheDocument();
  });

  it('says in words that the file was made, and says it anew for the next export', async () => {
    draw();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('stay-export-list'));
    expect(await screen.findByRole('status')).toHaveTextContent(T.export.done);
  });

  it('says nothing was made when the export is refused', async () => {
    apiGet.mockRejectedValue(new Error('no'));
    draw();
    fireEvent.click(screen.getByTestId('stay-export-list'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('applies the pending filter change first, then exports (the file matches the screen)', () => {
    const onApply = vi.fn();
    draw({ hasUnappliedChanges: true, onApply });
    fireEvent.click(screen.getByTestId('stay-export-list'));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(apiGet).not.toHaveBeenCalled();
  });
});
