import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useRef } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { ThanhCuonNgangTren } from '../ThanhCuonNgangTren';

/**
 * Anh yêu cầu 18/09/2026: thêm thanh cuộn ngang ở TRÊN bảng — bảng dài thì cán bộ phải kéo xuống cuối trang
 * mới có thanh cuộn. Khuôn "sticky scrollbar" (Ant Design Table): một dải cuộn trên, rộng bằng bảng, đồng bộ
 * hai chiều với khung bảng, tự ẩn khi bảng không tràn.
 */
let goiLai: (() => void) | undefined;

beforeEach(() => {
  goiLai = undefined;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        goiLai = cb;
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Khung({ rongNoiDung, rongKhung, outerWidth }: { rongNoiDung: number; rongKhung: number; outerWidth?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <>
      <ThanhCuonNgangTren khung={ref} />
      <div
        ref={(el) => {
          (ref as { current: HTMLDivElement | null }).current = el;
          if (el) {
            Object.defineProperty(el, 'scrollWidth', { configurable: true, value: rongNoiDung });
            Object.defineProperty(el, 'clientWidth', { configurable: true, value: rongKhung });
            if (outerWidth) Object.defineProperty(el, 'offsetWidth', { configurable: true, value: outerWidth });
          }
        }}
        data-testid="khung-bang"
      />
    </>
  );
}

describe('ThanhCuonNgangTren', () => {
  it('bảng KHÔNG tràn → không có thanh', () => {
    render(<Khung rongNoiDung={800} rongKhung={1000} />);
    act(() => goiLai?.());
    expect(screen.queryByTestId('thanh-cuon-ngang-tren')).not.toBeInTheDocument();
  });

  it('bảng tràn → thanh hiện, phần ruột rộng đúng bằng bảng', () => {
    render(<Khung rongNoiDung={2400} rongKhung={1000} />);
    act(() => goiLai?.());
    const thanh = screen.getByTestId('thanh-cuon-ngang-tren');
    expect((thanh.firstElementChild as HTMLElement).style.width).toBe('2400px');
    expect(thanh).toHaveAttribute('aria-hidden', 'true');
  });

  // The bar is as wide as the frame outside; a frame with its own vertical scrollbar shows 15px less than that, so it
  // scrolls 15px further than a bar of the same content width would.
  it('a frame with a vertical scrollbar: the bar reaches as far as the frame does', () => {
    render(<Khung rongNoiDung={2400} rongKhung={985} outerWidth={1000} />);
    act(() => goiLai?.());
    const bar = screen.getByTestId('thanh-cuon-ngang-tren');
    expect((bar.firstElementChild as HTMLElement).style.width).toBe('2415px');
  });

  it('kéo thanh trên → bảng cuộn theo; cuộn bảng → thanh trên theo', () => {
    render(<Khung rongNoiDung={2400} rongKhung={1000} />);
    act(() => goiLai?.());
    const thanh = screen.getByTestId('thanh-cuon-ngang-tren');
    const khung = screen.getByTestId('khung-bang');

    thanh.scrollLeft = 300;
    fireEvent.scroll(thanh);
    expect(khung.scrollLeft).toBe(300);

    khung.scrollLeft = 700;
    fireEvent.scroll(khung);
    expect(thanh.scrollLeft).toBe(700);
  });

  /**
   * Cuộn mượt (touchpad, Shift+lăn): sự kiện `scroll` phát theo khung hình, KHÔNG phát ngay lúc gán. Tiếng vọng
   * của lần gán trước tới muộn, khi bảng đã cuộn tiếp — không nhận ra tiếng vọng là kéo bảng giật ngược.
   */
  it('tiếng vọng đến muộn của lần đồng bộ trước KHÔNG kéo ngược bảng đang cuộn', () => {
    render(<Khung rongNoiDung={2400} rongKhung={1000} />);
    act(() => goiLai?.());
    const thanh = screen.getByTestId('thanh-cuon-ngang-tren');
    const khung = screen.getByTestId('khung-bang');

    khung.scrollLeft = 100;
    fireEvent.scroll(khung); // bảng cuộn → thanh được gán 100 (sự kiện của thanh chưa tới)
    expect(thanh.scrollLeft).toBe(100);
    khung.scrollLeft = 120; // cán bộ cuộn tiếp
    fireEvent.scroll(thanh); // tiếng vọng muộn của lần gán 100
    expect(khung.scrollLeft).toBe(120);

    // Sau tiếng vọng, thanh vẫn điều khiển được bảng như thường.
    thanh.scrollLeft = 500;
    fireEvent.scroll(thanh);
    expect(khung.scrollLeft).toBe(500);
  });

  /**
   * Trình duyệt KẸP `scrollLeft` ở mép (bảng vừa nở, ruột thanh chưa kịp dài ra): gán mà vị trí không đổi thì
   * không có sự kiện nào — nếu vẫn ghi nhớ "tiếng vọng", lần cuộn thật sau đúng giá trị ấy bị nuốt.
   */
  it('gán bị kẹp (vị trí không đổi) → KHÔNG ghi nhớ tiếng vọng, lần cuộn thật sau vẫn đồng bộ', () => {
    render(<Khung rongNoiDung={2400} rongKhung={1000} />);
    act(() => goiLai?.());
    const thanh = screen.getByTestId('thanh-cuon-ngang-tren');
    const khung = screen.getByTestId('khung-bang');
    let viTri = 0;
    Object.defineProperty(thanh, 'scrollLeft', {
      configurable: true,
      get: () => viTri,
      set: (v: number) => {
        viTri = Math.min(v, 500); // mép phải của thanh đang ở 500
      },
    });
    viTri = 500;

    khung.scrollLeft = 600;
    fireEvent.scroll(khung); // gán thanh = 600 → bị kẹp ở 500, không đổi, không có sự kiện
    expect(thanh.scrollLeft).toBe(500);

    fireEvent.scroll(thanh); // cán bộ kéo thanh — sự kiện thật ở 500
    expect(khung.scrollLeft).toBe(500);
  });

  it('thanh vừa hiện mà bảng đã cuộn sẵn → tay nắm đứng đúng chỗ', () => {
    render(<Khung rongNoiDung={800} rongKhung={1000} />);
    act(() => goiLai?.());
    const khung = screen.getByTestId('khung-bang');
    khung.scrollLeft = 450;
    Object.defineProperty(khung, 'scrollWidth', { configurable: true, value: 2400 });
    act(() => goiLai?.());
    expect(screen.getByTestId('thanh-cuon-ngang-tren').scrollLeft).toBe(450);
  });

  it('trình duyệt không có ResizeObserver → vẫn đo một lần, không vỡ', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    render(<Khung rongNoiDung={2400} rongKhung={1000} />);
    expect(screen.getByTestId('thanh-cuon-ngang-tren')).toBeInTheDocument();
  });
});
