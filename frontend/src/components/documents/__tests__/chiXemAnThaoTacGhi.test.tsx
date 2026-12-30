/**
 * Chỉ xem (máy chủ trả `quyenGhi: false`) → các khối con của form sửa không còn thao tác GHI (rà mã PR #441,
 * 20/09/2026): tài liệu (tải lên / xoá), bảng ĐTBS (thêm / xoá), popup in chứng từ ("Lưu bổ sung" PUT vào hồ sơ).
 * Máy chủ vẫn 403 như cũ — đây là để cán bộ không bấm rồi mới biết. Mỗi khối có ca đối chứng (không chỉ xem → còn nút).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { EntityDocumentsTab } from '../EntityDocumentsTab';
import { DTBSTable } from '@/pages/cases/CaseFormPage/DTBSTable';
import { ExportReadinessChecklist } from '@/features/document-templates/components/ExportReadinessChecklist';

const apiGet = vi.fn();
const apiPost = vi.fn();
vi.mock('@/lib/api', () => ({
  api: {
    get: (...a: unknown[]) => apiGet(...a),
    post: (...a: unknown[]) => apiPost(...a),
    delete: vi.fn(),
  },
}));
vi.mock('@/hooks/useCatalog', () => ({
  useCatalog: () => ({ options: [{ code: 'VAN_BAN', label: 'Văn bản' }], isLoading: false }),
}));

function boc({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  apiGet.mockReset();
});

describe('Tài liệu hồ sơ', () => {
  beforeEach(() => {
    apiGet.mockResolvedValue({ data: { data: [{ id: 'd1', title: 'Biên bản', documentType: 'VAN_BAN' }] } });
  });

  it('chỉ xem → không Tải lên, không Xoá; vẫn Mở / Tải xuống', async () => {
    render(<EntityDocumentsTab entityKind="petition" entityId="p1" chiXem />, { wrapper: boc });
    expect(await screen.findByText('Biên bản')).toBeInTheDocument();
    expect(screen.queryByText('Tải lên tài liệu')).toBeNull();
    expect(screen.queryByTitle('Xóa')).toBeNull();
    expect(screen.getByTitle('Mở tài liệu')).toBeInTheDocument();
    expect(screen.getByTitle('Tải xuống')).toBeInTheDocument();
  });

  it('đối chứng: ghi được → có Tải lên và Xoá', async () => {
    render(<EntityDocumentsTab entityKind="petition" entityId="p1" />, { wrapper: boc });
    expect(await screen.findByText('Biên bản')).toBeInTheDocument();
    expect(screen.getByText('Tải lên tài liệu')).toBeInTheDocument();
    expect(screen.getByTitle('Xóa')).toBeInTheDocument();
  });
});

describe('each file carries its own right to be deleted', () => {
  it('offers Delete where the server allows it, or says nothing, and not where it refuses', async () => {
    apiGet.mockResolvedValue({
      data: {
        data: [
          { id: 'd1', title: 'Của tôi', documentType: 'VAN_BAN', quyenXoa: true },
          { id: 'd2', title: 'Của người khác', documentType: 'VAN_BAN', quyenXoa: false },
          { id: 'd3', title: 'Không có cờ', documentType: 'VAN_BAN' },
        ],
      },
    });
    render(<EntityDocumentsTab entityKind="petition" entityId="p1" />, { wrapper: boc });
    await screen.findByText('Của tôi');
    expect(screen.getAllByTitle('Xóa')).toHaveLength(2);
    expect(screen.getByText('Của người khác').closest('.border')!.querySelector('[title="Xóa"]')).toBeNull();
  });

  it('files that could not be listed are not shown as "no file"', async () => {
    apiGet.mockRejectedValueOnce(new Error('down')).mockResolvedValue({ data: { data: [{ id: 'd1', title: 'Biên bản', documentType: 'VAN_BAN' }] } });
    render(<EntityDocumentsTab entityKind="petition" entityId="p1" />, { wrapper: boc });
    expect(await screen.findByTestId('documents-load-failed')).toBeInTheDocument();
    expect(screen.queryByText('Chưa có tài liệu nào')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Biên bản')).toBeInTheDocument();
  });

  it('cancelling an upload goes back to the type of this area, not to a type it does not offer', async () => {
    apiGet.mockResolvedValue({ data: { data: [{ id: 'd1', title: 'Biên bản', documentType: 'KET_QUA' }] } });
    render(<EntityDocumentsTab entityKind="petition" entityId="p1" chiLoai={['KET_QUA']} loaiMacDinh="KET_QUA" />, { wrapper: boc });
    await screen.findByText('Biên bản');
    fireEvent.click(screen.getByTestId('btn-mo-tai-len'));
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    fireEvent.click(screen.getByTestId('btn-mo-tai-len'));
    fireEvent.change(screen.getByPlaceholderText(/VD: Biên bản/), { target: { value: 'Tệp' } });
    const picker = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(picker, { target: { files: [new File(['x'], 'a.pdf')] } });
    apiPost.mockResolvedValue({ data: {} });
    fireEvent.click(screen.getByTestId('btn-tai-len'));
    await waitFor(() => expect(apiPost).toHaveBeenCalled());
    expect((apiPost.mock.calls[0][1] as FormData).get('documentType')).toBe('KET_QUA');
  });
});

describe('Tệp đính kèm của báo cáo bước xử lý trong danh sách tài liệu', () => {
  it('không có nút Xoá (máy chủ từ chối 409), có nhãn chỉ chỗ gỡ; tệp thường bên cạnh vẫn xoá được', async () => {
    apiGet.mockResolvedValue({
      data: {
        data: [
          { id: 'd1', title: 'Biên bản', documentType: 'VAN_BAN' },
          { id: 'd2', title: 'Báo cáo xác minh.pdf', documentType: 'VAN_BAN', procStepReportId: 'rp1' },
        ],
      },
    });
    render(<EntityDocumentsTab entityKind="petition" entityId="p1" />, { wrapper: boc });
    expect(await screen.findByText('Báo cáo xác minh.pdf')).toBeInTheDocument();
    expect(screen.getAllByTitle('Xóa')).toHaveLength(1);
    expect(screen.getByTestId('tep-cua-bao-cao-d2')).toHaveTextContent('Tệp của báo cáo bước');
    expect(screen.queryByTestId('tep-cua-bao-cao-d1')).toBeNull();
    // Mở và tải xuống vẫn có cho cả hai.
    expect(screen.getAllByTitle('Tải xuống')).toHaveLength(2);
  });
});

describe('Bảng điều tra bổ sung (form Vụ án)', () => {
  beforeEach(() => {
    apiGet.mockResolvedValue({ data: { data: [{ id: 's1', decisionNumber: 'QĐ-1' }] } });
  });

  it('chỉ xem → không Thêm, không Xoá dòng', async () => {
    render(<DTBSTable caseId="c1" chiXem />, { wrapper: boc });
    await waitFor(() => expect(screen.getByText('QĐ-1')).toBeInTheDocument());
    expect(screen.queryByTestId('dtbs-them')).toBeNull();
    expect(screen.queryByTestId('dtbs-xoa-0')).toBeNull();
  });

  it('đối chứng: ghi được → có Thêm và Xoá', async () => {
    render(<DTBSTable caseId="c1" />, { wrapper: boc });
    await waitFor(() => expect(screen.getByText('QĐ-1')).toBeInTheDocument());
    expect(screen.getByTestId('dtbs-them')).toBeInTheDocument();
    expect(screen.getByTestId('dtbs-xoa-0')).toBeInTheDocument();
  });
});

describe('Popup in chứng từ — thông tin thiếu phải lưu vào hồ sơ', () => {
  const dung = (chiXem?: boolean) =>
    render(
      <ExportReadinessChecklist
        templates={[{ key: 't1', label: 'Mẫu 1' }]}
        readiness={{
          t1: { key: 't1', ready: false, missing: [{ field: 'f', label: 'Nơi ở', type: 'text', savable: true }] },
        }}
        loading={false}
        selected={new Set()}
        onToggle={() => {}}
        fillValues={{}}
        onFillChange={() => {}}
        onSaveFill={() => {}}
        saving={false}
        idPrefix="x"
        chiXem={chiXem}
      />,
    );

  it('chỉ xem → không "Lưu bổ sung", có câu giải thích', () => {
    dung(true);
    expect(screen.queryByTestId('x-save-fill')).toBeNull();
    expect(screen.getByTestId('x-chi-xem')).toBeInTheDocument();
  });

  it('đối chứng: ghi được → có "Lưu bổ sung"', () => {
    dung();
    expect(screen.getByTestId('x-save-fill')).toBeInTheDocument();
    expect(screen.queryByTestId('x-chi-xem')).toBeNull();
  });
});
