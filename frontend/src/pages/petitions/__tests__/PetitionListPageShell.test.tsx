/**
 * Integration test for PetitionListPageShell (PR2/T5).
 *
 * Mirror Cases + Incidents shell test patterns. Petition has no phase tabs
 * (single workflow), so coverage simpler than Incidents.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, Routes, Route } from 'react-router-dom';
import { api } from '@/lib/api';
import { authStore } from '@/stores/auth.store';
import { PetitionListPageShell } from '../PetitionListPageShell';
import { datLaiCauHinhGiaoDienChoCaKiem } from '@/hooks/useCauHinhGiaoDien';
import { PetitionStatus } from '@/shared/enums/generated';
// Bọc CompositeModalProvider chứ không bọc riêng AssignModalProvider: mỗi lần hệ thống thêm
// một modal dùng chung, cách bọc riêng bắt phải sửa lại từng tệp ca kiểm — và ca kiểm đỏ vì
// lý do không liên quan gì tới thứ nó đang chốt.
import { CompositeModalProvider } from '@/features/_shared/modals/CompositeModalProvider';
import { DeleteResourceModalProvider } from '@/features/_shared/modals/DeleteResourceModalProvider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeatureFlagsProvider } from '@/lib/features/FeatureFlagsContext';
import type { FeatureFlag } from '@/lib/features/types';

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(),
  },
}));

function renderWithRouter(initialEntries: string[] = ['/petitions'], flags?: FeatureFlag[]) {
  let lastLocation = '';
  function LocationTracker() {
    const loc = useLocation();
    lastLocation = loc.pathname + loc.search;
    return null;
  }
  const trang = (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={initialEntries}>
      <CompositeModalProvider>
        <DeleteResourceModalProvider>
          <Routes>
            <Route path="/petitions" element={<><PetitionListPageShell /><LocationTracker /></>} />
            <Route path="/petitions/new" element={<div>NewPetitionPage</div>} />
            <Route path="/petitions/:id" element={<div>PetitionDetailPage</div>} />
            <Route path="/petitions/:id/edit" element={<div>PetitionEditPage</div>} />
          </Routes>
        </DeleteResourceModalProvider>
      </CompositeModalProvider>
    </MemoryRouter>
    </QueryClientProvider>
  );
  const result = render(
    flags ? <FeatureFlagsProvider initialFlags={flags}>{trang}</FeatureFlagsProvider> : trang,
  );
  return { ...result, getLocation: () => lastLocation };
}

const sampleRow = {
  id: 'petition-1',
  stt: 'DT-2026-00001',
  receivedDate: '2026-05-15T00:00:00Z',
  unit: 'PC02',
  senderName: 'Nguyễn Văn A',
  suspectedPerson: 'Trần Văn B',
  status: 'MOI_TIEP_NHAN' as PetitionStatus,
  deadline: '2026-06-30T00:00:00Z',
  createdAt: '2026-05-15T00:00:00Z',
};

// Exhaustive byStatus — 13 PetitionStatus keys (thêm 6 kết quả hệ cũ ngày 30/08/2026).
const exhaustiveByStatus: Record<PetitionStatus, number> = {
  MOI_TIEP_NHAN: 8,
  DANG_XU_LY: 15,
  CHO_PHE_DUYET: 2,
  DA_LUU_DON: 1,
  DA_GIAI_QUYET: 4,
  DA_CHUYEN_VU_VIEC: 3,
  DA_CHUYEN_VU_AN: 1,
  DA_TRA_DON: 6,
  DA_HUONG_DAN: 2,
  PHAN_LOAI_DAN_SU: 9,
  TAM_DINH_CHI: 5,
  KHONG_KHOI_TO: 7,
  DA_CHUYEN_DON_VI: 3,
  DA_NHAP_HO_SO_KHAC: 0,
  DINH_CHI: 0,
  CHUYEN_XPHC: 0,
};

// byGroup do SERVER đếm (PETITION_STATUS_GROUPS). Thiếu field này thì thẻ nhóm render
// khung xương vĩnh viễn — fixture phải có, không thì test "xanh giả".
const sampleStats = {
  total: 34,
  byStatus: exhaustiveByStatus,
  byGroup: {
    'moi-tiep-nhan': 8,
    'dang-xu-ly': 17, // DANG_XU_LY 15 + CHO_PHE_DUYET 2
    'da-giai-quyet': 8, // 4 + 3 + 1
    'da-luu-don': 1,
  },
};

// Gỡ spy đo dàn trang (scrollHeight/clientHeight) kể cả khi ca kiểm đỏ giữa chừng — không rò sang ca sau.
afterEach(() => vi.restoreAllMocks());

describe('PetitionListPageShell — initial mount + ready state', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    datLaiCauHinhGiaoDienChoCaKiem();
    (api.get as unknown as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url === '/petitions') {
        return Promise.resolve({ data: { data: [sampleRow], total: 1 } });
      }
      if (url === '/petitions/stats') return Promise.resolve({ data: sampleStats });
      return Promise.reject(new Error('Unknown URL: ' + url));
    });
  });

  it('mount → skeleton → ready với 1 row', async () => {
    renderWithRouter();
    expect(screen.getByTestId('list-page-shell-table-loading')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByTestId('list-page-shell-table-loading')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Nguyễn Văn A')).toBeInTheDocument();
    expect(screen.getByText('DT-2026-00001')).toBeInTheDocument();
  });

  it('header render "Danh sách đơn thư" title', () => {
    renderWithRouter();
    expect(
      screen.getByRole('heading', { level: 1, name: /Danh sách đơn thư/i }),
    ).toBeInTheDocument();
  });

  it('StatusChips render đủ MỌI PetitionStatus + "Tất cả"', async () => {
    renderWithRouter();
    await waitFor(() => screen.getByText('Nguyễn Văn A'));
    // Suy từ chính enum thay vì viết cứng con số — xem chú thích cùng nội dung ở CaseListPageShell.
    expect(screen.getAllByRole('tab')).toHaveLength(Object.values(PetitionStatus).length + 1);
  });

  it('StatusChips render server counts', async () => {
    renderWithRouter();
    await waitFor(() => screen.getByText('Nguyễn Văn A'));
    const chipBar = screen.getByRole('tablist', { name: /lọc theo trạng thái/i });
    expect(within(chipBar).getByText('34')).toBeInTheDocument(); // total
    expect(within(chipBar).getByText('15')).toBeInTheDocument(); // DANG_XU_LY
  });
});

describe('PetitionListPageShell — interactions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    datLaiCauHinhGiaoDienChoCaKiem();
    (api.get as unknown as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url === '/petitions') return Promise.resolve({ data: { data: [sampleRow], total: 1 } });
      if (url === '/petitions/stats') return Promise.resolve({ data: sampleStats });
      return Promise.reject(new Error('Unknown URL'));
    });
  });

  it('click status chip → URL state cập nhật với petitions_ prefix', async () => {
    const { getLocation } = renderWithRouter();
    await waitFor(() => screen.getByText('Nguyễn Văn A'));
    const dangXuLy = screen.getAllByRole('tab').find((t) => t.textContent?.includes('Đang xử lý'));
    expect(dangXuLy).toBeDefined();
    fireEvent.click(dangXuLy!);
    await waitFor(() => {
      expect(getLocation()).toContain('petitions_status=DANG_XU_LY');
      expect(getLocation()).toContain('petitions_page=1');
    });
  });

  // 08/10/2026: cán bộ bôi chữ trên danh sách để chép → mặc định bấm vào dòng KHÔNG chuyển trang. Hành động do
  // admin cấu hình (BAM_DONG_DON_THU) — ca dưới đây chốt cả mặc định lẫn từng giá trị.
  function cauHinhBamDong(giaTri: string) {
    const cu = (api.get as unknown as ReturnType<typeof vi.fn>).getMockImplementation()! as (url: string) => Promise<unknown>;
    (api.get as unknown as ReturnType<typeof vi.fn>).mockImplementation((url: string) =>
      url === '/settings/giao-dien'
        ? Promise.resolve({ data: { success: true, data: { BAM_DONG_DON_THU: giaTri } } })
        : cu(url),
    );
  }

  it('row click: mặc định (chưa cấu hình) → KHÔNG chuyển trang, chữ trên dòng vẫn chép được', async () => {
    renderWithRouter();
    await waitFor(() => screen.getByText('Nguyễn Văn A'));
    fireEvent.click(screen.getByText('Nguyễn Văn A'));
    expect(screen.queryByText('PetitionDetailPage')).not.toBeInTheDocument();
    expect(screen.queryByText('PetitionEditPage')).not.toBeInTheDocument();
  });

  it('row click: cấu hình XEM → mở trang xem', async () => {
    cauHinhBamDong('XEM');
    renderWithRouter();
    await waitFor(() => screen.getByText('Nguyễn Văn A'));
    await waitFor(() => {
      fireEvent.click(screen.getByText('Nguyễn Văn A'));
      expect(screen.getByText('PetitionDetailPage')).toBeInTheDocument();
    });
  });

  it('row click: cấu hình XEM_HAI_CHAM → 1 cú bấm không làm gì, bấm đúp mở trang xem', async () => {
    cauHinhBamDong('XEM_HAI_CHAM');
    renderWithRouter();
    await waitFor(() => screen.getByText('Nguyễn Văn A'));
    await waitFor(() => {
      fireEvent.doubleClick(screen.getByText('Nguyễn Văn A'));
      expect(screen.getByText('PetitionDetailPage')).toBeInTheDocument();
    });
  });

  it('"Tạo mới" → /petitions/new', async () => {
    // Only a person who may create a petition has the button.
    authStore.setProfile({ id: 'u1', email: 'a@b.c', username: 'a', role: 'ADMIN', teams: [], primaryTeam: null });
    renderWithRouter();
    await waitFor(() => screen.getByText('Nguyễn Văn A'));
    fireEvent.click(screen.getByRole('button', { name: /Tạo mới/i }));
    await waitFor(() => expect(screen.getByText('NewPetitionPage')).toBeInTheDocument());
  });
});

describe('PetitionListPageShell — empty + error states', () => {
  it('state=empty → render CTA "Tạo đơn thư mới"', async () => {
    authStore.setProfile({ id: 'u1', email: 'a@b.c', username: 'a', role: 'ADMIN', teams: [], primaryTeam: null });
    (api.get as unknown as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url === '/petitions') return Promise.resolve({ data: { data: [], total: 0 } });
      if (url === '/petitions/stats') {
        return Promise.resolve({ data: { total: 0, byStatus: exhaustiveByStatus } });
      }
      return Promise.reject(new Error('Unknown URL'));
    });
    renderWithRouter();
    await waitFor(() =>
      expect(screen.getByTestId('list-page-shell-table-empty')).toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Tạo đơn thư mới' })).toBeInTheDocument();
  });

  it('state=empty-filtered (status active) → filtered empty', async () => {
    (api.get as unknown as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url === '/petitions') return Promise.resolve({ data: { data: [], total: 0 } });
      if (url === '/petitions/stats') return Promise.resolve({ data: sampleStats });
      return Promise.reject(new Error('Unknown URL'));
    });
    renderWithRouter(['/petitions?petitions_status=DANG_XU_LY']);
    await waitFor(() =>
      expect(screen.getByTestId('list-page-shell-table-empty-filtered')).toBeInTheDocument(),
    );
  });

  it('state=error (500) → Vietnamese message', async () => {
    const axiosError = Object.assign(new Error('Internal Server Error'), {
      isAxiosError: true,
      response: { status: 500, data: {} },
    });
    (api.get as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(axiosError);
    renderWithRouter();
    await waitFor(() =>
      expect(screen.getByTestId('list-page-shell-table-error')).toBeInTheDocument(),
    );
    expect(screen.getByText(/Lỗi máy chủ/i)).toBeInTheDocument();
  });
});

describe('PetitionListPageShell — security + URL load', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    datLaiCauHinhGiaoDienChoCaKiem();
    (api.get as unknown as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url === '/petitions') return Promise.resolve({ data: { data: [sampleRow], total: 1 } });
      if (url === '/petitions/stats') return Promise.resolve({ data: sampleStats });
      return Promise.reject(new Error('Unknown URL'));
    });
  });

  it('malformed status URL param → ignore', async () => {
    renderWithRouter(['/petitions?petitions_status=__proto__']);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/petitions', expect.any(Object)));
    const listCall = (api.get as unknown as ReturnType<typeof vi.fn>).mock.calls.find(
      (c) => c[0] === '/petitions',
    );
    expect(listCall?.[1]?.params.status).toBeUndefined();
  });

  it('byStatus response exhaustive — mọi PetitionStatus key có number', () => {
    Object.values(PetitionStatus).forEach((status) => {
      expect(typeof exhaustiveByStatus[status]).toBe('number');
    });
  });

  it('load với petitions_status filter → fetch với status', async () => {
    renderWithRouter(['/petitions?petitions_status=DA_GIAI_QUYET']);
    await waitFor(() => screen.getByText('Nguyễn Văn A'));
    const listCall = (api.get as unknown as ReturnType<typeof vi.fn>).mock.calls.find(
      (c) => c[0] === '/petitions',
    );
    expect(listCall?.[1]?.params.status).toBe('DA_GIAI_QUYET');
  });

  it('load với petitions_page=2 → fetch offset=20', async () => {
    renderWithRouter(['/petitions?petitions_page=2']);
    await waitFor(() => screen.getByText('Nguyễn Văn A'));
    const listCall = (api.get as unknown as ReturnType<typeof vi.fn>).mock.calls.find(
      (c) => c[0] === '/petitions',
    );
    expect(listCall?.[1]?.params.offset).toBe(20);
  });
});

/**
 * Drill-down: bấm thẻ thống kê để lọc danh sách.
 *
 * Thẻ gộp nhiều trạng thái ("Đang xử lý" = DANG_XU_LY + CHO_PHE_DUYET) nên gửi KEY nhóm
 * (`statusGroup`) lên server, không gửi từng trạng thái.
 */
describe('PetitionListPageShell — drill-down thẻ thống kê', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    datLaiCauHinhGiaoDienChoCaKiem();
    (api.get as unknown as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url === '/petitions') return Promise.resolve({ data: { data: [sampleRow], total: 1 } });
      if (url === '/petitions/stats') return Promise.resolve({ data: sampleStats });
      return Promise.reject(new Error('Unknown URL: ' + url));
    });
  });

  /**
   * Nhãn như "Đang xử lý" có ở CẢ thẻ thống kê lẫn chip trạng thái. Thẻ là <button> thường,
   * chip là <button role="tab"> → lọc theo đó để nhắm đúng thẻ.
   */
  const cardButton = (label: string) => {
    const btn = screen
      .getAllByText(label)
      .map((el) => el.closest('button'))
      .find((b): b is HTMLButtonElement => b != null && b.getAttribute('role') !== 'tab');
    if (!btn) throw new Error(`Không tìm thấy thẻ thống kê "${label}"`);
    return btn;
  };

  it('thẻ hiển thị số từ byGroup của server (không cộng tay ở client)', async () => {
    renderWithRouter();
    await waitFor(() => expect(screen.getByText('17')).toBeInTheDocument()); // Đang xử lý
    expect(within(cardButton('Đã giải quyết')).getByText('8')).toBeInTheDocument();
  });

  /**
   * Đặt bộ lọc khi đang ở trang 3 phải kéo danh sách về trang 1.
   *
   * Không làm vậy thì cán bộ thấy một BẢNG TRỐNG: tập kết quả sau khi lọc chỉ còn 1 trang,
   * còn địa chỉ trang vẫn giữ `petitions_page=3`. Bảng trống không nói gì cả, nên người ta
   * kết luận "lọc xong không còn hồ sơ nào" trong khi hồ sơ nằm ở trang 1.
   *
   * Ca kiểm này nằm ở TẦNG TRANG chứ không chỉ ở hook, vì bản vá đầu tiên xoá khoá trống
   * `page` trong khi khoá thật là `petitions_page` — ca kiểm mức hook khi ấy vẫn xanh mà
   * không chứng minh được gì trên màn hình thật.
   */
  it('đặt bộ lọc rồi Áp dụng → về trang 1, không để lại bảng trống', async () => {
    const { getLocation } = renderWithRouter(['/petitions?petitions_page=3']);
    await waitFor(() => expect(screen.getByTestId('filter-tinh-theo')).toBeInTheDocument());

    fireEvent.change(screen.getByTestId('filter-tinh-theo'), { target: { value: 'NGAY_TAO' } });
    fireEvent.click(screen.getByTestId('btn-apply-filters'));

    await waitFor(() => expect(getLocation()).toContain('petitions_tinh_theo=NGAY_TAO'));
    expect(getLocation()).not.toContain('petitions_page=3');
  });

  it('bấm thẻ → URL có statusGroup, page về 1, request gửi statusGroup KHÔNG gửi status', async () => {
    const { getLocation } = renderWithRouter(['/petitions?petitions_page=3']);
    await waitFor(() => expect(screen.getAllByText('Đang xử lý').length).toBeGreaterThan(0));

    fireEvent.click(cardButton('Đang xử lý'));

    await waitFor(() => expect(getLocation()).toContain('petitions_statusGroup=dang-xu-ly'));
    expect(getLocation()).toContain('petitions_page=1');

    await waitFor(() => {
      const calls = (api.get as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(
        (c) => c[0] === '/petitions',
      );
      const last = calls[calls.length - 1];
      expect(last?.[1]?.params.statusGroup).toBe('dang-xu-ly');
      expect(last?.[1]?.params.status).toBeUndefined();
    });
  });

  it('bấm thẻ "Tổng" → xoá lọc nhóm', async () => {
    const { getLocation } = renderWithRouter(['/petitions?petitions_statusGroup=dang-xu-ly']);
    await waitFor(() => expect(screen.getAllByText('Tổng đơn thư').length).toBeGreaterThan(0));

    fireEvent.click(cardButton('Tổng đơn thư'));

    await waitFor(() => expect(getLocation()).not.toContain('petitions_statusGroup'));
  });

  it('thẻ đang chọn KHÔNG bấm được (anh chốt) — không phát sinh request mới', async () => {
    renderWithRouter(['/petitions?petitions_statusGroup=dang-xu-ly']);
    await waitFor(() => expect(screen.getAllByText('Đang xử lý').length).toBeGreaterThan(0));
    const before = (api.get as unknown as ReturnType<typeof vi.fn>).mock.calls.length;

    const active = cardButton('Đang xử lý');
    expect(active).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(active);

    expect((api.get as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(before);
  });

  it('chọn chip trạng thái → xoá nhóm đang lọc (hai control loại trừ nhau)', async () => {
    const { getLocation } = renderWithRouter(['/petitions?petitions_statusGroup=dang-xu-ly']);
    const chipBar = await screen.findByRole('tablist');
    const chip = within(chipBar)
      .getAllByRole('tab')
      .find((t) => t.textContent?.includes('Lưu đơn'))!;

    fireEvent.click(chip);

    await waitFor(() => expect(getLocation()).not.toContain('petitions_statusGroup'));
  });

  /** Bấm thẻ chỉ được bắn lại DANH SÁCH — bắn lại stats sẽ nháy khung xương mỗi lần bấm. */
  it('bấm thẻ KHÔNG gọi lại /petitions/stats', async () => {
    renderWithRouter();
    await waitFor(() => expect(screen.getAllByText('Đang xử lý').length).toBeGreaterThan(0));
    const statsBefore = (api.get as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(
      (c) => c[0] === '/petitions/stats',
    ).length;

    fireEvent.click(cardButton('Đang xử lý'));

    await waitFor(() => {
      const calls = (api.get as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(
        (c) => c[0] === '/petitions',
      );
      expect(calls[calls.length - 1]?.[1]?.params.statusGroup).toBe('dang-xu-ly');
    });
    const statsAfter = (api.get as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(
      (c) => c[0] === '/petitions/stats',
    ).length;
    expect(statsAfter).toBe(statsBefore);
  });

  /**
   * REGRESSION #2: trước đây gửi `sender` (DTO chỉ có `senderName`) và `advancedStatus`
   * (DTO không có) → forbidNonWhitelisted trả 400, bộ lọc nâng cao gãy.
   */
  it('KHÔNG gửi param lạ khiến backend trả 400 (sender/advancedStatus)', async () => {
    renderWithRouter(['/petitions?petitions_sender=Nguyen']);
    await waitFor(() => {
      const calls = (api.get as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(
        (c) => c[0] === '/petitions',
      );
      expect(calls.length).toBeGreaterThan(0);
      const p = calls[calls.length - 1]?.[1]?.params ?? {};
      expect(p.sender).toBeUndefined();
      expect(p.advancedStatus).toBeUndefined();
      // Từ 15/09/2026 ô lọc chữ "Người gửi" thành thẻ; đường dẫn cũ vẫn lọc, qua `tk`.
      expect(p.senderName).toBeUndefined();
      expect(p.tk).toEqual(['nguoiGui~Nguyen']);
    });
  });

  /** REGRESSION #1: stats phải nhận cùng bộ lọc với danh sách, nếu không số thẻ lệch. */
  it('stats nhận CÙNG bộ lọc nâng cao với danh sách', async () => {
    renderWithRouter(['/petitions?petitions_sender=Nguyen']);
    await waitFor(() => {
      const statsCalls = (api.get as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(
        (c) => c[0] === '/petitions/stats',
      );
      expect(statsCalls[statsCalls.length - 1]?.[1]?.params.tk).toEqual(['nguoiGui~Nguyen']);
    });
  });
});

/**
 * Bố cục danh sách theo hệ cũ (25/08/2026).
 *
 * Cán bộ vừa chuyển sang hệ mới và nói danh sách "cần giống hệ cũ". Khoảng cách không nằm
 * ở dữ liệu mà ở giao diện: cột Tóm tắt nội dung phủ 99,99% đơn thư nhưng KHÔNG được hiện,
 * nên muốn biết hồ sơ nói gì phải mở từng cái.
 *
 * Anh chốt: giống nội dung và bảng lọc, nhưng GIỮ năng lực mới (chip trạng thái, thẻ thống
 * kê, sắp xếp). Nhóm ca kiểm này chốt cả hai vế.
 */
describe('PetitionListPageShell — bố cục theo hệ cũ', () => {
  const rowDaiDong = {
    ...sampleRow,
    stt: '2026-11171',
    // 27/08/2026: cột "Tóm tắt nội dung" đọc `detailContent` — cột mà ô cùng nhãn trên form
    // ghi vào và khớp bản gốc hệ cũ 46.497/46.497. `summary` là bản rút gọn suy lại lúc lưu,
    // lệch ở 58 hồ sơ nên cán bộ sửa nội dung xong vẫn thấy chữ cũ trên danh sách.
    detailContent:
      'Tố giác bà Phạm Thị Thuỳ Oanh (Sinh năm: 1992; Địa chỉ: 93 Đặng Thuỳ Trâm, phường Bình Lợi Trung, TP. HCM) chiếm đoạt số tiền 769.325.000 đồng thông qua việc vay mượn và tạo các dây hụi ảo để thu tiền của bà Tâm.',
    nguonDon: 'Bưu điện',
    ketQuaXuLyKhac: 'Đã chuyển Tổ 5',
    enteredBy: { id: 'u1', firstName: 'Duy', lastName: 'Trần Hoàng', username: 'duyth' },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    datLaiCauHinhGiaoDienChoCaKiem();
    (api.get as unknown as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url === '/petitions') {
        return Promise.resolve({ data: { data: [rowDaiDong], total: 1 } });
      }
      if (url === '/petitions/stats') return Promise.resolve({ data: sampleStats });
      return Promise.reject(new Error('Unknown URL: ' + url));
    });
  });

  /**
   * Thao tác là cột ĐẦU TIÊN, ngay sau ô tick.
   *
   * MỐC ĐÚNG ĐÃ ĐỔI, KHÔNG PHẢI CA KIỂM BỊ SỬA CHO KHỚP MÃ: PR #231 đưa cột này về CUỐI để
   * giống hệ cũ. Ngày 25/08/2026 anh yêu cầu ngược lại, lý do là thao tác. Ba bảng này rộng
   * 10-13 cột nên phải cuộn ngang; để Thao tác ở cuối thì mỗi lần muốn bấm là phải cuộn sang
   * phải rồi cuộn ngược về. Đây là chỗ hệ mới CỐ Ý khác hệ cũ.
   */
  it('hiện đủ các cột hệ cũ, đúng thứ tự, Thao tác ở ĐẦU', async () => {
    renderWithRouter();
    await waitFor(() => expect(screen.getByText('Bưu điện')).toBeInTheDocument());

    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent?.trim() ?? '');
    const viTri = (nhan: string) => headers.findIndex((h) => h.includes(nhan));

    expect(viTri('STT')).toBeGreaterThanOrEqual(0);
    expect(viTri('Nguồn đơn')).toBeGreaterThan(viTri('STT'));
    expect(viTri('Tóm tắt nội dung')).toBeGreaterThan(viTri('Nguồn đơn'));
    expect(viTri('Người nhập')).toBeGreaterThan(viTri('Tóm tắt nội dung'));

    // Ô tick là tiêu đề cột thứ nhất (không có chữ), nên Thao tác là cột thứ hai.
    expect(viTri('Thao tác')).toBe(1);
  });


  /**
   * Chốt đúng cái người dùng NHÌN THẤY, không chỉ chốt thứ tự trong mảng cột.
   *
   * "Ở vị trí 0 của mảng" là mệnh đề về cấu trúc dữ liệu; "ô thứ hai của hàng, ngay sau ô
   * tick" mới là mệnh đề về màn hình. Hai thứ chỉ trùng nhau chừng nào `Table` còn dựng ô
   * tick trước rồi mới đổ mảng cột — mà đó là thứ có thể đổi.
   */
  it('trong mỗi hàng, ô thứ nhất là ô tick và ô thứ hai là nút thao tác', async () => {
    renderWithRouter();
    await waitFor(() => expect(screen.getByTestId('summary-text')).toBeInTheDocument());

    const hang = screen.getAllByRole('row').slice(1)[0]; // bỏ hàng tiêu đề
    const o = within(hang).getAllByRole('cell');

    expect(within(o[0]).getByRole('checkbox')).toBeInTheDocument();
    expect(within(o[1]).getAllByRole('button').length).toBeGreaterThan(0);
  });


  /**
   * Cột Thao tác phải GHIM khi cuộn ngang.
   *
   * Bảng này cuộn ngang được từ 25/08/2026. Không ghim thì cột Thao tác vừa đưa lên đầu sẽ
   * trôi khỏi màn hình ngay khi cán bộ cuộn sang phải đọc các cột sau — mất đúng cái lợi
   * vừa làm, và phải cuộn ngược về mới bấm được.
   */
  it('cột Thao tác ghim ở mép trái khi cuộn ngang', async () => {
    renderWithRouter();
    await waitFor(() => expect(screen.getByTestId('summary-text')).toBeInTheDocument());

    const th = screen.getByRole('columnheader', { name: 'Thao tác' });
    expect(th.className).toContain('sticky');

    const hang = screen.getAllByRole('row').slice(1)[0];
    const oThaoTac = within(hang).getAllByRole('cell')[1];
    expect(oThaoTac.className).toContain('sticky');
  });


  /**
   * Anh nêu đích danh 25/08/2026: cột "Tóm tắt nội dung" phải RỘNG HƠN cột "Tên cá nhân,
   * cơ quan, tổ chức cung cấp, bị hại".
   *
   * Số đo trên bản chạy thật hậu thuẫn: tóm tắt dài trung vị 350 ký tự (đơn thư) / 309 (vụ
   * án), còn tên người 16 / 40. Chốt bằng ca kiểm vì đây là loại thứ dễ bị đảo ngược lặng
   * lẽ khi ai đó chỉnh bề rộng cho vừa mắt trên một màn hình cụ thể.
   */
  it('cột Tóm tắt nội dung rộng hơn cột Tên cá nhân', async () => {
    renderWithRouter();
    await waitFor(() => expect(screen.getByTestId('summary-text')).toBeInTheDocument());

    const beRong = (nhan: string) => {
      const th = screen
        .getAllByRole('columnheader')
        .find((h) => (h.textContent ?? '').includes(nhan))!;
      return parseFloat((th as HTMLElement).style.width);
    };

    expect(beRong('Tóm tắt nội dung')).toBeGreaterThan(beRong('Tên cá nhân'));
  });


  /**
   * BỘ CỘT MẶC ĐỊNH = ĐÚNG BỘ HỆ CŨ + Trạng thái.
   *
   * Anh gửi ba ảnh hệ cũ ngày 25/08/2026 và yêu cầu cột hiện mặc định đúng như ảnh; Trạng
   * thái giữ hiện thêm vì hệ cũ không có khái niệm ấy còn hệ mới có 15 trạng thái và có chip
   * lọc theo chúng.
   *
   * Ca kiểm liệt kê THẲNG danh sách nhãn chứ không đếm số cột: thiếu nó thì lần sau ai thêm
   * một cột "cho tiện" là bộ mặc định phình ra mà không ai biết, và ta quay lại đúng cảnh
   * bảng chật mà anh đã phải báo.
   */
  it('bộ cột mặc định đúng bằng bộ hệ cũ, không thừa không thiếu', async () => {
    renderWithRouter();
    await waitFor(() => expect(screen.getByTestId('summary-text')).toBeInTheDocument());

    const nhan = screen
      .getAllByRole('columnheader')
      .map((h) => (h.textContent ?? '').trim())
      .filter((t) => t.length > 0);

    // Anh yêu cầu 22/09/2026: "Loại thông tin" đứng NGAY TRƯỚC "Nguồn đơn/Đơn vị giao".
    // Vị trí là mệnh đề, không phải sự có mặt — cột đúng mà đứng sai chỗ thì cán bộ vẫn đọc sai
    // bảng, và `toEqual` trên mảng có thứ tự là chỗ duy nhất giữ được điều đó.
    expect(nhan).toEqual(['Thao tác', 'STT', 'Ngày đề xuất', 'Loại thông tin', 'Nguồn đơn/Đơn vị giao', 'Tên cá nhân, cơ quan, tổ chức cung cấp, bị hại', 'Tóm tắt nội dung', 'Đơn vị giải quyết', 'Kết quả xử lý, giải quyết khác', 'Thời điểm báo cáo', 'Người nhập', 'Trạng thái']);
  });

  it('cột hệ cũ KHÔNG có thì ẩn sẵn, bật lại được từ menu chọn cột', async () => {
    renderWithRouter();
    await waitFor(() => expect(screen.getByTestId('summary-text')).toBeInTheDocument());

    for (const an of ['Đối tượng bị tố', 'Hạn xử lý', 'Ngày tạo']) {
      expect(screen.queryByRole('columnheader', { name: an })).not.toBeInTheDocument();
    }

    fireEvent.click(screen.getByTestId('btn-column-picker'));
    // Tìm TRONG menu chứ không tìm cả trang: nhãn "Điều tra viên" còn xuất hiện ở ô lọc,
    // nên tìm cả trang là trúng hai chỗ và ca kiểm đỏ vì lý do không liên quan.
    const menu = within(screen.getByTestId('column-picker-menu'));
    for (const an of ['Đối tượng bị tố', 'Hạn xử lý', 'Ngày tạo']) {
      expect(menu.getByText(an)).toBeInTheDocument();
    }
  });

  it('hiện tóm tắt nội dung — cột cán bộ đọc nhiều nhất mà hệ mới đang thiếu', async () => {
    // "Xem thêm" chỉ hiện khi chữ TRÀN 5 dòng thật (18/09/2026); jsdom không dàn trang nên giả lập ô tràn.
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
    renderWithRouter();
    await waitFor(() =>
      expect(screen.getByTestId('summary-text')).toHaveTextContent('Tố giác bà Phạm Thị Thuỳ Oanh'),
    );
    const summaryCell = screen.getByTestId('summary-text').closest('td')!;
    expect(within(summaryCell).getByRole('button', { name: /xem thêm/i })).toBeInTheDocument();
  });

  it('mã hồ sơ hiện dạng ngắn như hệ cũ, KHÔNG đổi dữ liệu', async () => {
    renderWithRouter();
    // Máy chủ trả `2026-11171`; màn hình phải hiện `26-11171`.
    await waitFor(() => expect(screen.getByText('26-11171')).toBeInTheDocument());
    expect(screen.queryByText('2026-11171')).not.toBeInTheDocument();
  });

  it('GIỮ chip trạng thái và thẻ thống kê — không đánh đổi năng lực mới lấy giao diện cũ', async () => {
    renderWithRouter();
    await waitFor(() => expect(screen.getByText('Bưu điện')).toBeInTheDocument());
    // Chip trạng thái render bằng role="tab" — hệ cũ không có thứ này, và anh chốt GIỮ.
    expect(screen.getAllByRole('tab').length).toBeGreaterThan(0);
  });


  it('bộ lọc kiểu hệ cũ ĐI VÀO lời gọi API, không chỉ ghi vào địa chỉ trang', async () => {
    // Ca kiểm ĐẶT ĐÚNG TẦNG: mặt lọc có ca kiểm riêng và vẫn xanh kể cả khi trang quên nối
    // tham số xuống API — người dùng thấy ô lọc đổi mà danh sách đứng yên.
    // Khoá địa chỉ trang là khoá của registry (`stt_cu`, `entered_by`), KHÔNG phải tên
    // tham số API (`sttCu`, `enteredById`) — hai thứ khác nhau, và lẫn lộn chúng chính là
    // nguồn gốc của hai ô "Từ ngày" không đồng bộ trước đây.
    renderWithRouter([
      '/petitions?petitions_stt=26-11171&petitions_stt_cu=1964&petitions_entered_by=u1',
    ]);

    await waitFor(() => {
      const goi = (api.get as unknown as ReturnType<typeof vi.fn>).mock.calls.find(
        (c: unknown[]) => c[0] === '/petitions',
      );
      expect(goi).toBeDefined();
      const params = (goi as [string, { params: Record<string, unknown> }])[1].params;
      // STT / STT cũ nay là thẻ; khoá địa chỉ cũ vẫn mở ra đúng bộ lọc.
      expect(params.stt).toBeUndefined();
      expect(params.tk).toEqual(['stt~26-11171', 'sttCu~1964']);
      expect(params.enteredById).toBe('u1');
    });
  });
});

/**
 * MỘT mặt lọc duy nhất cho mỗi trang (25/08/2026).
 *
 * Trước đó trang có HAI bộ lọc: accordion sẵn có (registry v0.62) và thẻ lọc riêng em
 * thêm. Cả hai đều có ô "Từ ngày" nhưng dùng hai khoá khác nhau (`petitions_from_date` và
 * `petitions_fromDate`) nên không đồng bộ: cán bộ đặt ngày ở ô này thì ô kia vẫn trống, đặt cả
 * hai thì một cái ghi đè âm thầm. Không có cách nào cho người dùng biết ô nào đang có hiệu lực.
 */
describe('PetitionListPageShell — một mặt lọc duy nhất', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    datLaiCauHinhGiaoDienChoCaKiem();
    (api.get as unknown as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url === '/petitions') return Promise.resolve({ data: { data: [sampleRow], total: 1 } });
      if (url === '/petitions/stats') return Promise.resolve({ data: sampleStats });
      return Promise.resolve({ data: { data: [], total: 0 } });
    });
  });

  it('chỉ có ĐÚNG MỘT ô "Từ ngày" trên toàn trang', async () => {
    renderWithRouter();
    await waitFor(() => screen.getByText('Nguyễn Văn A'));

    // Mở bộ lọc nâng cao để mọi ô đều được dựng.
    const nutLoc = screen.queryByRole('button', { name: /bộ lọc/i });
    if (nutLoc) fireEvent.click(nutLoc);

    expect(screen.getAllByLabelText(/Từ ngày/i)).toHaveLength(1);
    expect(screen.getAllByLabelText(/Đến ngày/i)).toHaveLength(1);
  });

  it('không còn thẻ lọc riêng bên ngoài thanh công cụ', async () => {
    renderWithRouter();
    await waitFor(() => screen.getByText('Nguyễn Văn A'));
    expect(screen.queryByTestId('legacy-filter-left')).not.toBeInTheDocument();
    expect(screen.queryByTestId('legacy-filter-right')).not.toBeInTheDocument();
  });

  /**
   * STT / STT cũ từ 15/09/2026 tìm qua ô thẻ. Giữ thêm ô chữ riêng là hai lối vào MỘT bộ lọc —
   * đúng lỗi hai ô "Từ ngày" không đồng bộ đã phải gỡ (#233).
   */
  it('STT / STT cũ tìm qua ô thẻ, không còn ô chữ riêng; Cán bộ nhập vẫn ở mặt lọc', async () => {
    // The box is offered while there is somebody to choose (BH-57).
    (api.get as unknown as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url === '/petitions') return Promise.resolve({ data: { data: [sampleRow], total: 1 } });
      if (url === '/petitions/stats') return Promise.resolve({ data: sampleStats });
      if (url === '/admin/users/options') return Promise.resolve({ data: { data: [{ id: 'u9', lastName: 'Trần', firstName: 'B' }], total: 1 } });
      return Promise.resolve({ data: { data: [], total: 0 } });
    });
    renderWithRouter();
    await waitFor(() => screen.getByText('Nguyễn Văn A'));
    const nutLoc = screen.queryByRole('button', { name: /bộ lọc/i });
    if (nutLoc) fireEvent.click(nutLoc);

    // Thu hẹp về ĐÚNG thanh công cụ: từ 28/08/2026 ô tiêu đề cột mang `aria-label` riêng (để
    // nhãn tay nắm kéo giãn không lẫn vào tên cột), nên tìm theo nhãn trên cả trang sẽ vớ luôn
    // tiêu đề cột "STT". Phép kiểm này nói về Ô LỌC, nên phải hỏi đúng chỗ có ô lọc.
    const thanhCongCu = within(screen.getByTestId('list-page-shell-toolbar'));
    expect(thanhCongCu.queryByLabelText(/^STT$/i)).not.toBeInTheDocument();
    expect(thanhCongCu.queryByLabelText(/STT cũ/i)).not.toBeInTheDocument();
    expect(thanhCongCu.getByLabelText(/Cán bộ nhập/i)).toBeInTheDocument();

    const o = thanhCongCu.getByRole('combobox', { name: 'Tìm kiếm trong danh sách' });
    fireEvent.change(o, { target: { value: '26-1' } });
    const goiY = within(screen.getByRole('listbox'))
      .getAllByRole('option')
      .map((x) => x.textContent ?? '');
    expect(goiY.some((t) => t.startsWith('Tìm STT:'))).toBe(true);
    expect(goiY.some((t) => t.startsWith('Tìm STT cũ:'))).toBe(true);
  });
});

/**
 * STT cũ ghép vào ô STT — anh yêu cầu 09/09/2026 để cán bộ tra chiếu lại hệ cũ.
 *
 * Chốt ở TẦNG TRANG chứ không chỉ ở hàm dựng chuỗi: hàm đúng mà ô không truyền `sttCu` xuống
 * thì màn hình vẫn trống, và không gì báo.
 */
describe('PetitionListPageShell — STT cũ trong ô STT', () => {
  it('hồ sơ CÓ số cũ thì hiện đúng chữ của hệ cũ', async () => {
    (api.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url.includes('/stats')) return Promise.resolve({ data: sampleStats });
      return Promise.resolve({
        data: { data: [{ ...sampleRow, stt: '2016-243', sttCu: '208' }], total: 1 },
      });
    });
    renderWithRouter();

    await waitFor(() => expect(screen.getByText(/16-243/)).toBeInTheDocument());

    const hang = screen.getAllByRole('row').slice(1)[0];
    expect(within(hang).getByText(/\(STT cũ: 208\)/)).toBeInTheDocument();
  });

  it('hồ sơ KHÔNG có số cũ thì không hiện gì thêm', async () => {
    // Hai phần ba hồ sơ vụ án không có số cũ; in "(STT cũ: —)" cho tất cả là làm mọi hàng
    // cao thêm mà không nói gì.
    (api.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url.includes('/stats')) return Promise.resolve({ data: sampleStats });
      return Promise.resolve({
        data: { data: [{ ...sampleRow, stt: '2016-198', sttCu: null }], total: 1 },
      });
    });
    renderWithRouter();

    await waitFor(() => expect(screen.getByText(/16-198/)).toBeInTheDocument());

    // Tìm TRONG hàng dữ liệu, không tìm cả trang: nhãn ô lọc cũng mang chữ "STT cũ", nên tìm
    // cả trang là trúng bộ lọc và ca kiểm đỏ vì lý do không liên quan.
    const hang = screen.getAllByRole('row').slice(1)[0];
    expect(within(hang).queryByText(/STT cũ/)).not.toBeInTheDocument();
  });
});

/**
 * Ô tìm kiếm dạng thẻ (15/09/2026). Chốt ở TẦNG TRANG: component có ca kiểm riêng, nhưng chỉ ở
 * đây mới thấy thẻ có thật sự đi xuống CẢ danh sách lẫn thống kê hay không.
 */
describe('PetitionListPageShell — ô tìm kiếm dạng thẻ', () => {
  const mockGet = () => api.get as unknown as ReturnType<typeof vi.fn>;
  const thamSoCuoi = (url: string) => {
    const goi = mockGet().mock.calls.filter((c) => c[0] === url);
    return (goi[goi.length - 1]?.[1]?.params ?? {}) as Record<string, unknown>;
  };
  const oThe = () => screen.findByRole('combobox', { name: 'Tìm kiếm trong danh sách' });

  beforeEach(() => {
    vi.clearAllMocks();
    mockGet().mockImplementation((url: string, cfg?: { params?: { tk?: string[] } }) => {
      if (url === '/petitions/stats') return Promise.resolve({ data: sampleStats });
      if (url === '/petitions') {
        const rong = cfg?.params?.tk?.includes('nguoiGui~Zed');
        return Promise.resolve({ data: { data: rong ? [] : [sampleRow], total: rong ? 0 : 1 } });
      }
      return Promise.reject(new Error('Unknown URL: ' + url));
    });
  });

  it('gõ rồi Enter → thẻ "*" lên URL, về trang 1, đi xuống CẢ danh sách lẫn thống kê', async () => {
    const { getLocation } = renderWithRouter(['/petitions?petitions_page=2']);
    const o = await oThe();
    fireEvent.change(o, { target: { value: 'nguyen' } });
    fireEvent.keyDown(o, { key: 'Enter' });

    await waitFor(() =>
      expect(decodeURIComponent(getLocation())).toContain('petitions_tk=*~nguyen'),
    );
    expect(getLocation()).not.toContain('petitions_page=2');
    await waitFor(() => expect(thamSoCuoi('/petitions').tk).toEqual(['*~nguyen']));
    expect(thamSoCuoi('/petitions').search).toBeUndefined();
    await waitFor(() => expect(thamSoCuoi('/petitions/stats').tk).toEqual(['*~nguyen']));
  });

  /**
   * 21/09/2026: gợi ý nay phủ CẢ cột đang ẩn.
   *
   * Anh yêu cầu tìm được tất cả các cột, mà cột ẩn thì trước đây không có dòng nào để chọn —
   * Đơn thư ẩn sẵn ba cột. Mệnh đề còn nghĩa và được giữ: cột đang HIỆN xếp TRƯỚC, cột ẩn nằm
   * trong nhóm "Cột khác".
   */
  it('gợi ý phủ cả cột ẩn, cột đang HIỆN xếp trước', async () => {
    renderWithRouter();
    const o = await oThe();
    fireEvent.change(o, { target: { value: 'abc' } });
    const goiY = within(screen.getByRole('listbox'))
      .getAllByRole('option')
      .map((x) => x.textContent ?? '');
    expect(goiY).toContain('Tìm Tóm tắt nội dung: "abc"');

    const iHien = goiY.findIndex((t) => t.includes('Tóm tắt nội dung'));
    const iAn = goiY.findIndex((t) => t.includes('Đối tượng bị tố'));
    expect(iAn).toBeGreaterThan(-1);
    expect(iHien).toBeLessThan(iAn);
    expect(screen.getByText(/Cột khác/)).toBeInTheDocument();
  });

  it('đường dẫn cũ `?petitions_q=` → thẻ, có mặt NGAY ở lượt gọi API đầu tiên', async () => {
    renderWithRouter(['/petitions?petitions_q=abc']);
    await waitFor(() => expect(mockGet()).toHaveBeenCalledWith('/petitions', expect.anything()));
    const dauTien = mockGet().mock.calls.find((c) => c[0] === '/petitions');
    expect(dauTien?.[1]?.params.tk).toEqual(['*~abc']);
    expect(await screen.findByTestId('the-tim-kiem')).toHaveTextContent('Tất cả các cột: abc');
  });

  it('cột Trạng thái: gõ không dấu, chọn giá trị → gửi MÃ trạng thái', async () => {
    renderWithRouter();
    const o = await oThe();
    fireEvent.change(o, { target: { value: 'luu don' } });
    const dong = within(screen.getByRole('listbox'))
      .getAllByRole('option')
      .find((x) => /^Trạng thái: .*lưu đơn/i.test(x.textContent ?? ''));
    expect(dong).toBeDefined();
    fireEvent.click(dong!);
    await waitFor(() => expect(thamSoCuoi('/petitions').tk).toEqual(['trangThai~DA_LUU_DON']));
  });

  it('không có kết quả → nói rõ đang lọc bởi thẻ nào, bỏ được từng thẻ ngay tại chỗ', async () => {
    const { getLocation } = renderWithRouter(['/petitions?petitions_tk=nguoiGui~Zed']);
    const vung = await screen.findByTestId('list-page-shell-table-empty-filtered');
    expect(vung).toHaveTextContent('Không tìm thấy với');
    fireEvent.click(
      within(vung).getByRole('button', {
        name: 'Bỏ thẻ Tên cá nhân, cơ quan, tổ chức cung cấp, bị hại',
      }),
    );
    await waitFor(() => expect(getLocation()).not.toContain('petitions_tk'));
  });

  it('"Xóa lọc" xoá cả thẻ', async () => {
    const { getLocation } = renderWithRouter(['/petitions?petitions_tk=*~abc']);
    await screen.findByTestId('the-tim-kiem');
    // Nút của THANH CÔNG CỤ — mặt lọc nâng cao có nút "Xóa lọc" riêng (`btn-clear-filters`),
    // chỉ xoá các ô trong mặt lọc.
    const nutXoa = within(screen.getByTestId('list-page-shell-toolbar'))
      .getAllByRole('button', { name: /Xóa lọc/ })
      .find((b) => b.getAttribute('data-testid') !== 'btn-clear-filters');
    fireEvent.click(nutXoa!);
    await waitFor(() => expect(getLocation()).not.toContain('petitions_tk'));
  });

  it('cờ TIM_KIEM_THE tắt → ô chữ cũ, gửi `search` như trước', async () => {
    renderWithRouter(
      ['/petitions'],
      [
        {
          key: 'TIM_KIEM_THE',
          label: 'Tìm kiếm dạng thẻ',
          description: null,
          enabled: false,
          domain: null,
          rolloutPct: 100,
        },
      ],
    );
    const o = await screen.findByRole('searchbox');
    fireEvent.change(o, { target: { value: 'abc' } });
    await waitFor(() => expect(thamSoCuoi('/petitions').search).toBe('abc'));
    expect(thamSoCuoi('/petitions').tk).toBeUndefined();
    expect(
      screen.queryByRole('combobox', { name: 'Tìm kiếm trong danh sách' }),
    ).not.toBeInTheDocument();
  });
});
/**
 * Anh hỏi 23/09/2026: "đã có kết quả xử lý rồi sửa nhanh bên ngoài danh sách cũng được luôn
 * phải không?"
 *
 * Được — nhưng khi ấy KHÔNG cổng nào chứng minh. Mệnh đề này là chỗ duy nhất đo trọn đường:
 * bảng có chữ → bấm icon → popup nhận ĐÚNG chữ ấy. Truyền chuỗi rỗng vào popup là cán bộ mở
 * ra thấy ô trắng, gõ lại từ đầu, và bấm Lưu là XOÁ MẤT kết quả cũ — hỏng im lặng, không lỗi
 * nào hiện ra.
 */
describe('PetitionListPageShell — sửa nhanh ô ĐÃ CÓ kết quả xử lý', () => {
  const KET_QUA = 'Đã chuyển Công an phường Bến Nghé xử lý theo thẩm quyền';

  beforeEach(() => {
    vi.clearAllMocks();
    /*
      PHẢI đặt hồ sơ người dùng: `usePermission.canEdit` trả `false` khi chưa có user
      (`usePermission.ts:34`), nên ô rơi về nhánh `chiXem` và KHÔNG dựng nút nào.

      Bản đầu của ca kiểm này quên, và mệnh đề "bấm chữ không mở popup" vẫn XANH — vì không có
      nút nào để mà phân biệt. Đúng lớp cổng xanh rỗng.
    */
    authStore.setProfile({
      id: 'u1',
      email: 'a@b.c',
      username: 'a',
      firstName: 'A',
      lastName: 'B',
      role: 'ADMIN',
    } as never);
    (api.get as unknown as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url === '/petitions')
        return Promise.resolve({
          data: { data: [{ ...sampleRow, ketQuaXuLyKhac: KET_QUA }], total: 1 },
        });
      if (url === '/petitions/stats') return Promise.resolve({ data: sampleStats });
      if (typeof url === 'string' && url.startsWith('/documents'))
        return Promise.resolve({ data: { data: [] } });
      return Promise.reject(new Error('Unknown URL: ' + url));
    });
  });

  it('opens the popup with an EMPTY input: a report is added, never edited (SPEC L2)', async () => {
    renderWithRouter();
    await waitFor(() => expect(screen.getByText(KET_QUA)).toBeInTheDocument());

    fireEvent.click(screen.getByTestId('o-ket-qua-petition-1'));

    const o = await screen.findByTestId('o-ket-qua-xu-ly');
    expect((o as HTMLTextAreaElement).value).toBe('');
  });

  it('ô có chữ: bấm vào CHỮ thì mở hồ sơ, không mở popup', async () => {
    renderWithRouter();
    await waitFor(() => expect(screen.getByText(KET_QUA)).toBeInTheDocument());
    // Chứng minh phép đo có chạm được thứ thật: nút PHẢI tồn tại thì "bấm chữ không mở popup"
    // mới nói lên điều gì.
    expect(screen.getByTestId('o-ket-qua-petition-1')).toBeInTheDocument();

    fireEvent.click(screen.getByText(KET_QUA));
    expect(screen.queryByTestId('modal-ket-qua-xu-ly')).not.toBeInTheDocument();
  });
});

/**
 * Anh báo 23/09/2026: hai nút xuất "đang lệch".
 *
 * Hàng nút của khung Bộ lọc là `flex items-center`; bọc dòng chữ + hai nút vào một khối dọc
 * làm khối ấy CAO hơn hai nút bên cạnh, và căn giữa xong thì hai nút xuất tụt xuống.
 *
 * Đo bằng CÂY DOM, không đo bằng chuỗi lớp CSS: lớp CSS đổi tên là ca kiểm đỏ oan, mà bọc thêm
 * một khối khác vẫn lọt. Thứ quyết định căn hàng là "có phải anh em ruột không".
 */
describe('PetitionListPageShell — hàng nút Bộ lọc căn thẳng', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    datLaiCauHinhGiaoDienChoCaKiem();
    (api.get as unknown as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url === '/petitions')
        return Promise.resolve({ data: { data: [sampleRow], total: 1 } });
      if (url === '/petitions/stats') return Promise.resolve({ data: sampleStats });
      return Promise.reject(new Error('Unknown URL: ' + url));
    });
  });

  // 31/12/2026 (BH-49): the two export buttons moved beside "Cột"; the same rule holds in their new row.
  it('số dòng là anh em ruột của Xóa lọc / Áp dụng; hai nút xuất là anh em ruột trong hàng nút "Cột", ngoài bộ lọc', async () => {
    renderWithRouter();
    await waitFor(() =>
      expect(screen.queryByTestId('list-page-shell-table-loading')).not.toBeInTheDocument(),
    );

    const xoaLoc = screen.getByTestId('btn-clear-filters');
    const apDung = screen.getByTestId('btn-apply-filters');
    const hang = xoaLoc.parentElement;
    expect(hang).toBe(apDung.parentElement);

    const soDong = screen.getByTestId('so-dong-khop-bo-loc');
    const xuatThuong = screen.getByTestId('btn-xuat-excel-theo-bo-loc');
    const xuatDayDu = screen.getByTestId('btn-xuat-day-du');

    // Dòng chữ nằm THẲNG trong hàng nút.
    expect(soDong.parentElement).toBe(hang);
    // Hai nút nằm trong khối bọc riêng của chính chúng (nơi chứa thông báo lỗi), và khối ấy
    // phải là con TRỰC TIẾP của hàng — không có tầng `flex-col` nào chen giữa.
    const rowOfColumns = screen.getByRole('button', { name: /^Cột/ }).closest('.flex-wrap');
    expect(xuatThuong.parentElement?.parentElement).toBe(rowOfColumns);
    expect(xuatDayDu.parentElement?.parentElement).toBe(rowOfColumns);
    expect(xuatThuong.closest('[inert]')).toBeNull();
  });

  it('hàng nút cho xuống dòng khi màn hẹp', async () => {
    renderWithRouter();
    await waitFor(() =>
      expect(screen.queryByTestId('list-page-shell-table-loading')).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId('btn-clear-filters').parentElement?.className).toContain('flex-wrap');
  });
});

/**
 * 03/11/2026: every form field that holds data is searchable from the list. Each has a column that is hidden by
 * default; choosing the tag of a hidden column filters AND switches that column on, so the officer sees the field
 * they just filtered by.
 */
describe('PetitionListPageShell - hidden-column tags (every form field)', () => {
  const mockGet = () => api.get as unknown as ReturnType<typeof vi.fn>;
  const oThe = () => screen.findByRole('combobox', { name: 'Tìm kiếm trong danh sách' });
  const thamSoCuoi = (url: string) => {
    const goi = mockGet().mock.calls.filter((c) => c[0] === url);
    return (goi[goi.length - 1]?.[1]?.params ?? {}) as Record<string, unknown>;
  };
  const dongDayDu = {
    ...sampleRow,
    stt: '2026-11171',
    nhanThay: 'Bị can do Tổ công tác Số 8 thụ lý',
    soPhieuChuyen: 'A16763',
    huongXuLy: 'CHUYEN_DON',
    laCongNgheCao: true,
    soTienBiThietHai: 1500.5,
    crimeChinhId: 'crime-1',
    crimeChinh: { name: 'Tội lừa đảo chiếm đoạt tài sản' },
    soQuyetDinhKhoiTo: 'KT-9',
    ngayKhoiTo: '2026-09-12',
    toiDanhChinhKhoiToTen: 'Tội giết người',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    datLaiCauHinhGiaoDienChoCaKiem();
    // Saving the column layout is a PUT; the file-level mock only provides `get`.
    (api as unknown as { put: ReturnType<typeof vi.fn> }).put = vi
      .fn()
      .mockResolvedValue({ data: {} });
    mockGet().mockImplementation((url: string) => {
      if (url === '/petitions/stats') return Promise.resolve({ data: sampleStats });
      if (url === '/petitions') return Promise.resolve({ data: { data: [dongDayDu], total: 1 } });
      return Promise.reject(new Error('Unknown URL: ' + url));
    });
  });

  const HEADERS_MOI = [
    'Số phiếu chuyển/ Công văn/ Ủy thác điều tra',
    'Nhận xét',
    'Đề xuất xử lý',
    'Hướng xử lý',
    'Tội phạm công nghệ cao',
    'Số tiền bị thiệt hại (triệu Việt nam Đồng)',
    'Số Quyết định Khởi tố vụ án',
    'Ngày khởi tố',
    'Tội danh chính khi khởi tố',
    'Tội danh chính - BLHS 2015 (nhận định ban đầu)',
  ];

  it('the new columns are hidden by default but offered in the column picker', async () => {
    renderWithRouter();
    await waitFor(() => expect(screen.getByText('26-11171')).toBeInTheDocument());
    for (const h of HEADERS_MOI) {
      expect(screen.queryByRole('columnheader', { name: h })).not.toBeInTheDocument();
    }
    fireEvent.click(screen.getByTestId('btn-column-picker'));
    const menu = within(screen.getByTestId('column-picker-menu'));
    for (const h of HEADERS_MOI) expect(menu.getByText(h)).toBeInTheDocument();
  });

  it('choosing the tag of a HIDDEN column filters by it and shows the column with the value', async () => {
    renderWithRouter();
    const o = await oThe();
    fireEvent.change(o, { target: { value: 'to cong tac' } });
    const dong = within(screen.getByRole('listbox'))
      .getAllByRole('option')
      .find((x) => (x.textContent ?? '').startsWith('Tìm Nhận xét:'));
    expect(dong).toBeDefined();
    fireEvent.click(dong!);

    await waitFor(() => expect(thamSoCuoi('/petitions').tk).toEqual(['nhanXet~to cong tac']));
    expect(await screen.findByRole('columnheader', { name: 'Nhận xét' })).toBeInTheDocument();
    expect(screen.getByText('Bị can do Tổ công tác Số 8 thụ lý')).toBeInTheDocument();
  });

  it('choosing the tag of a VISIBLE column does not switch any hidden column on', async () => {
    renderWithRouter();
    const o = await oThe();
    fireEvent.change(o, { target: { value: 'nguyen' } });
    const dong = within(screen.getByRole('listbox'))
      .getAllByRole('option')
      .find((x) => (x.textContent ?? '').startsWith('Tìm Tên cá nhân'));
    expect(dong).toBeDefined();
    fireEvent.click(dong!);
    await waitFor(() => expect(thamSoCuoi('/petitions').tk).toEqual(['nguoiGui~nguyen']));
    expect(screen.queryByRole('columnheader', { name: 'Nhận xét' })).not.toBeInTheDocument();
  });

  it('"Hướng xử lý" offers its labels and sends the CODE', async () => {
    renderWithRouter();
    const o = await oThe();
    fireEvent.change(o, { target: { value: 'chuyen don' } });
    const dong = within(screen.getByRole('listbox'))
      .getAllByRole('option')
      .find((x) => (x.textContent ?? '').includes('Hướng xử lý: Chuyển đơn'));
    expect(dong).toBeDefined();
    fireEvent.click(dong!);
    await waitFor(() => expect(thamSoCuoi('/petitions').tk).toEqual(['huongXuLy~CHUYEN_DON']));
    // The column is switched on and shows the LABEL (the word also appears in the tag chip, so ask for the header).
    expect(await screen.findByRole('columnheader', { name: 'Hướng xử lý' })).toBeInTheDocument();
  });

  // One page per column: the layout is saved through a mocked server, so a single toggle per render is what is reliable.
  it.each([
    ['soPhieuChuyen', 'Số phiếu chuyển/ Công văn/ Ủy thác điều tra', 'A16763'],
    ['laCongNgheCao', 'Tội phạm công nghệ cao', 'Có'],
    ['soTienBiThietHai', 'Số tiền bị thiệt hại (triệu Việt nam Đồng)', '1.500,5'],
    ['soQuyetDinhKhoiTo', 'Số Quyết định Khởi tố vụ án', 'KT-9'],
    ['toiDanhChinhKhoiTo', 'Tội danh chính khi khởi tố', 'Tội giết người'],
    ['crimeChinh', 'Tội danh chính - BLHS 2015 (nhận định ban đầu)', 'Tội lừa đảo chiếm đoạt tài sản'],
  ])('column %s shows its value once switched on', async (key, tieuDe, giaTri) => {
    renderWithRouter();
    await waitFor(() => expect(screen.getByText('26-11171')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('btn-column-picker'));
    fireEvent.click(within(screen.getByTestId(`column-toggle-${key}`)).getByRole('checkbox'));
    expect(await screen.findByRole('columnheader', { name: tieuDe })).toBeInTheDocument();
    expect(screen.getByText(giaTri)).toBeInTheDocument();
  });

  it('a record without the data shows a muted dash, not "undefined"/"null"', async () => {
    mockGet().mockImplementation((url: string) => {
      if (url === '/petitions/stats') return Promise.resolve({ data: sampleStats });
      return Promise.resolve({ data: { data: [{ ...sampleRow, stt: '2026-11171' }], total: 1 } });
    });
    renderWithRouter();
    await waitFor(() => expect(screen.getByText('26-11171')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('btn-column-picker'));
    fireEvent.click(within(screen.getByTestId('column-toggle-soPhieuChuyen')).getByRole('checkbox'));
    await screen.findByRole('columnheader', { name: 'Số phiếu chuyển/ Công văn/ Ủy thác điều tra' });
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });
});
