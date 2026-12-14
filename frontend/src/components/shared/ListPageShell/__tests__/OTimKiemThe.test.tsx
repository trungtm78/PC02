import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { OTimKiemThe, type OTimKiemTheProps } from '../OTimKiemThe';

const KHAI = [
  { key: 'stt', nhan: 'STT', kieu: 'ma' },
  { key: 'nguoiGui', nhan: 'Người gửi', kieu: 'chu' },
  { key: 'ngayDeXuat', nhan: 'Ngày đề xuất', kieu: 'ngay' },
  { key: 'trangThai', nhan: 'Trạng thái', kieu: 'chon' },
] as const;

function dung(p: Partial<OTimKiemTheProps> = {}) {
  const props: OTimKiemTheProps = {
    the: [],
    truong: KHAI,
    khai: KHAI,
    giaTriChon: {
      trangThai: [
        { value: 'DANG_XU_LY', label: 'Đang xử lý' },
        { value: 'DA_LUU_DON', label: 'Lưu đơn' },
      ],
    },
    onThem: vi.fn(() => true),
    onBoThe: vi.fn(),
    onBoGiaTri: vi.fn(),
    ...p,
  };
  render(<OTimKiemThe {...props} />);
  const o = screen.getByRole('combobox', { name: 'Tìm kiếm trong danh sách' });
  return { props, o };
}

const goChu = (o: HTMLElement, v: string) => fireEvent.change(o, { target: { value: v } });
const cacLuaChon = () => within(screen.getByRole('listbox')).getAllByRole('option');

describe('<OTimKiemThe>', () => {
  it('gõ chữ → dòng đầu là "tất cả các cột", Enter tạo thẻ "*" và xoá ô', () => {
    const { props, o } = dung();
    goChu(o, 'nguyen van');
    expect(cacLuaChon()[0]).toHaveTextContent('Tìm trong tất cả các cột: "nguyen van"');
    fireEvent.keyDown(o, { key: 'Enter' });
    expect(props.onThem).toHaveBeenCalledWith('*', 'nguyen van');
    expect((o as HTMLInputElement).value).toBe('');
  });

  // A browser fires "enter" on whatever appears under a pointer that is not moving; only a moved pointer chooses.
  it('a list that opens under a still pointer leaves Enter to the first line; a moved pointer takes it', () => {
    const { props, o } = dung();
    goChu(o, 'an');
    fireEvent.mouseEnter(cacLuaChon()[2]);
    fireEvent.keyDown(o, { key: 'Enter' });
    expect(props.onThem).toHaveBeenLastCalledWith('*', 'an');

    goChu(o, 'binh');
    fireEvent.mouseMove(cacLuaChon()[2]);
    expect(cacLuaChon()[2]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(o, { key: 'Enter' });
    expect(props.onThem).toHaveBeenLastCalledWith('nguoiGui', 'binh');
  });

  it('gợi ý đi đúng thứ tự cột được truyền vào, không tự thêm cột ẩn', () => {
    const { o } = dung({ truong: [KHAI[1], KHAI[0]] });
    goChu(o, '26-1');
    const nhan = cacLuaChon().map((x) => x.textContent);
    expect(nhan[1]).toContain('Người gửi');
    expect(nhan[2]).toContain('STT');
    expect(nhan.join('|')).not.toContain('Ngày đề xuất');
  });

  it('↓ rồi Enter → thẻ theo cột đang chọn', () => {
    const { props, o } = dung();
    goChu(o, 'An');
    fireEvent.keyDown(o, { key: 'ArrowDown' });
    fireEvent.keyDown(o, { key: 'ArrowDown' });
    expect(cacLuaChon()[2]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(o, { key: 'Enter' });
    expect(props.onThem).toHaveBeenCalledWith('nguoiGui', 'An');
  });

  it('↑ ở dòng đầu vòng về dòng cuối chọn được', () => {
    const { o } = dung();
    goChu(o, 'abc');
    fireEvent.keyDown(o, { key: 'ArrowUp' });
    const ds = cacLuaChon().filter((x) => x.getAttribute('aria-disabled') !== 'true');
    expect(ds[ds.length - 1]).toHaveAttribute('aria-selected', 'true');
  });

  /** Bộ gõ Telex/VNI dùng Enter để chốt chữ — tạo thẻ lúc ấy là thẻ chứa nửa chữ. */
  it('Enter trong lúc bộ gõ đang ghép chữ KHÔNG tạo thẻ', () => {
    const { props, o } = dung();
    goChu(o, 'nguye');
    fireEvent.keyDown(o, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(o, { key: 'Enter', keyCode: 229 });
    fireEvent.compositionStart(o);
    fireEvent.keyDown(o, { key: 'Enter' });
    expect(props.onThem).not.toHaveBeenCalled();
    fireEvent.compositionEnd(o);
    fireEvent.keyDown(o, { key: 'Enter' });
    expect(props.onThem).toHaveBeenCalledWith('*', 'nguye');
  });

  /**
   * 21/09/2026: dòng hướng dẫn ngày gộp thành MỘT cho mọi cột ngày, thay vì mỗi cột một dòng.
   * Đơn thư sắp có chín cột ngày — chín dòng giống hệt nhau là chín dòng rác. Mệnh đề giữ
   * nguyên: chữ không phải ngày thì không chọn được cột ngày, và có hướng dẫn dạng gõ.
   */
  it('cột ngày: chữ không phải ngày thì KHÔNG chọn được, có MỘT dòng hướng dẫn chung', () => {
    const { o } = dung();
    goChu(o, 'abc');
    expect(cacLuaChon().some((x) => x.textContent?.includes('Ngày đề xuất'))).toBe(false);
    const huongDan = cacLuaChon().filter((x) => x.textContent?.includes('12/09/2026'));
    expect(huongDan).toHaveLength(1);
    expect(huongDan[0]).toHaveAttribute('aria-disabled', 'true');

    goChu(o, '09/2026');
    const dong2 = cacLuaChon().find((x) => x.textContent?.includes('Ngày đề xuất'))!;
    expect(dong2).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('selects a calendar date and searches every column', () => {
    const { props, o } = dung({ showDatePicker: true });
    const dateInput = screen.getByLabelText('Chọn ngày tìm kiếm');
    dateInput.focus();
    fireEvent.click(dateInput);
    expect(dateInput).toHaveFocus();
    expect(o).not.toHaveFocus();
    fireEvent.change(dateInput, { target: { value: '2026-09-28' } });
    expect(props.onThem).toHaveBeenCalledWith('*', '2026-09-28');
    expect(dateInput).toHaveValue('');
  });

  it('hides the date picker when the list has no date columns', () => {
    dung({ showDatePicker: true, truong: [KHAI[0], KHAI[1]], khai: [KHAI[0], KHAI[1]] });
    expect(screen.queryByLabelText('Chọn ngày tìm kiếm')).not.toBeInTheDocument();
  });

  it('does not show the date picker on other lists unless enabled', () => {
    dung();
    expect(screen.queryByLabelText('Chọn ngày tìm kiếm')).not.toBeInTheDocument();
  });

  it('keeps the selected date when the search chip is rejected', () => {
    const onThem = vi.fn(() => false);
    dung({ onThem, showDatePicker: true });
    const dateInput = screen.getByLabelText('Chọn ngày tìm kiếm');
    fireEvent.change(dateInput, { target: { value: '2026-09-28' } });
    expect(onThem).toHaveBeenCalledWith('*', '2026-09-28');
    expect(dateInput).toHaveValue('2026-09-28');
  });

  it('cột chọn giá trị: gõ không dấu ra đúng giá trị, chọn gửi MÃ chứ không gửi nhãn', () => {
    const { props, o } = dung();
    goChu(o, 'dang xu');
    const dong = cacLuaChon().find((x) => x.textContent?.includes('Đang xử lý'))!;
    fireEvent.click(dong);
    expect(props.onThem).toHaveBeenCalledWith('trangThai', 'DANG_XU_LY');
    expect(cacLuaChon.bind(null)).toThrow();
  });

  it('ô trống + mở danh sách → liệt kê giá trị của cột chọn', () => {
    const { o } = dung();
    fireEvent.keyDown(o, { key: 'ArrowDown' });
    const nhan = cacLuaChon().map((x) => x.textContent ?? '');
    expect(nhan.some((t) => t.includes('Lưu đơn'))).toBe(true);
    expect(nhan.some((t) => t.includes('tất cả các cột'))).toBe(false);
  });

  /**
   * ĐỔI LUẬT 17/09/2026: tìm kiếm nay khớp CHUỖI CON ở mọi độ dài (như %like%), nên câu nhắc "dưới 3 ký
   * tự chỉ khớp đầu từ" thành SAI. Giữ nó là nói với cán bộ một luật hệ thống không còn chạy.
   */
  it('gõ 1–2 ký tự → KHÔNG còn nhắc "chỉ khớp đầu từ"', () => {
    const { o } = dung();
    goChu(o, 'An');
    expect(screen.queryByText(/Gõ từ 3 ký tự/)).not.toBeInTheDocument();
    expect(screen.queryByText(/đầu từ/)).not.toBeInTheDocument();
  });

  it('Esc đóng danh sách', () => {
    const { o } = dung();
    goChu(o, 'abc');
    fireEvent.keyDown(o, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(o).toHaveAttribute('aria-expanded', 'false');
  });

  it('thẻ hiện "Nhãn: a hoặc b"; giá trị cột chọn hiện NHÃN; × bỏ thẻ', () => {
    const { props } = dung({
      the: [
        { khoa: 'nguoiGui', giaTri: ['An', 'Bình'] },
        { khoa: 'trangThai', giaTri: ['DANG_XU_LY'] },
      ],
    });
    const the = screen.getAllByTestId('the-tim-kiem');
    expect(the[0]).toHaveTextContent('Người gửi: An hoặc Bình');
    expect(the[1]).toHaveTextContent('Trạng thái: Đang xử lý');
    fireEvent.click(within(the[0]).getByRole('button', { name: 'Bỏ thẻ Người gửi' }));
    expect(props.onBoThe).toHaveBeenCalledWith('nguoiGui');
  });

  it('khoá không còn tìm được → thẻ đỏ nói rõ, không âm thầm bỏ', () => {
    dung({ the: [{ khoa: 'cotDaDoiTen', giaTri: ['x'] }] });
    const the = screen.getByTestId('the-tim-kiem');
    expect(the).toHaveAttribute('data-hop-le', 'false');
    expect(the).toHaveTextContent('Cột không còn tìm được');
  });

  it('Backspace ở ô trống → bỏ giá trị cuối của thẻ cuối', () => {
    const { props, o } = dung({ the: [{ khoa: 'nguoiGui', giaTri: ['An', 'Bình'] }] });
    fireEvent.keyDown(o, { key: 'Backspace' });
    expect(props.onBoGiaTri).toHaveBeenCalledWith('nguoiGui', 'Bình');
  });

  it('bấm vào thẻ → giá trị cuối về ô để sửa', () => {
    const { props, o } = dung({ the: [{ khoa: 'nguoiGui', giaTri: ['An'] }] });
    fireEvent.click(screen.getByRole('button', { name: 'Sửa thẻ Người gửi' }));
    expect(props.onBoGiaTri).toHaveBeenCalledWith('nguoiGui', 'An');
    expect((o as HTMLInputElement).value).toBe('An');
    expect(document.activeElement).toBe(o);
  });

  it('phím "/" ở ngoài ô đặt con trỏ vào ô; trong ô khác thì không', () => {
    const { o } = dung();
    fireEvent.keyDown(document.body, { key: '/' });
    expect(document.activeElement).toBe(o);
    o.blur();
    const khac = document.createElement('input');
    document.body.appendChild(khac);
    khac.focus();
    fireEvent.keyDown(khac, { key: '/' });
    expect(document.activeElement).toBe(khac);
    khac.remove();
  });

  it('máy chủ không nhận thêm (quá giới hạn) → giữ chữ trong ô', () => {
    const { o } = dung({ onThem: vi.fn(() => false) });
    goChu(o, 'abc');
    fireEvent.keyDown(o, { key: 'Enter' });
    expect((o as HTMLInputElement).value).toBe('abc');
  });
});

/**
 * Đợt 21/09/2026 — anh yêu cầu tìm được TẤT CẢ các cột.
 *
 * Gợi ý hiện chỉ suy từ cột ĐANG HIỆN trên bảng (`truongGoiY(visibleColumns, …)`), nên trường
 * của cột đang ẩn không có dòng nào để chọn — cán bộ không có đường nào tìm theo chúng. Đơn thư
 * ẩn sẵn ba cột, và đợt này sắp thêm sáu thẻ ngày cũng ở dạng ẩn.
 */
const KHAI_RONG = [
  { key: 'stt', nhan: 'STT', kieu: 'ma' },
  { key: 'nguoiGui', nhan: 'Người gửi', kieu: 'chu' },
  { key: 'ngayDeXuat', nhan: 'Ngày đề xuất', kieu: 'ngay' },
  { key: 'trangThai', nhan: 'Trạng thái', kieu: 'chon' },
  // Bốn trường dưới đây KHÔNG nằm trong `truong` (cột đang ẩn trên bảng).
  { key: 'doiTuong', nhan: 'Đối tượng bị tố', kieu: 'chu' },
  { key: 'hanXuLy', nhan: 'Hạn xử lý', kieu: 'ngay' },
  { key: 'ngayTao', nhan: 'Ngày tạo', kieu: 'ngay' },
  { key: 'ngayVietDon', nhan: 'Ngày viết đơn', kieu: 'ngay' },
] as const;

const dungRong = (p: Partial<OTimKiemTheProps> = {}) =>
  dung({ truong: KHAI, khai: KHAI_RONG, ...p });

const chuCacLuaChon = () => cacLuaChon().map((l) => l.textContent ?? '');

/** Phải khớp `TRAN_AN` trong `OTimKiemThe.tsx` — đổi một bên mà quên bên kia là ca kiểm đỏ. */
const TRAN_AN_MONG_DOI = 6;

describe('<OTimKiemThe> — gợi ý cho cột đang ẩn (đợt 21/09/2026)', () => {
  it('trường của cột ĐANG ẨN vẫn chọn được, nằm trong nhóm "Cột khác"', () => {
    const { o } = dungRong();
    goChu(o, 'nguyen');
    const chu = chuCacLuaChon().join('\n');
    expect(chu).toContain('Đối tượng bị tố');
    expect(screen.getByText(/Cột khác/)).toBeInTheDocument();
  });

  it('cột đang HIỆN xếp trước cột ẩn — mạch đọc theo đúng thứ tự bảng', () => {
    const { o } = dungRong();
    goChu(o, 'nguyen');
    const chu = chuCacLuaChon();
    const iHien = chu.findIndex((c) => c.includes('Người gửi'));
    const iAn = chu.findIndex((c) => c.includes('Đối tượng bị tố'));
    // Chốt TỒN TẠI trước khi so thứ tự: thiếu nó thì 'Người gửi' biến mất (-1) vẫn xanh.
    expect(iHien).toBeGreaterThan(-1);
    expect(iAn).toBeGreaterThan(-1);
    expect(iHien).toBeLessThan(iAn);
  });

  /**
   * Bốn cột ngày × một dòng hướng dẫn mỗi cột = bốn dòng rác giống hệt nhau. Đợt này Đơn thư lên
   * chín cột ngày, tức chín dòng.
   */
  it('chữ không phải ngày → MỘT dòng hướng dẫn ngày chung, không phải mỗi cột một dòng', () => {
    const { o } = dungRong();
    goChu(o, 'nguyen');
    const huongDan = chuCacLuaChon().filter((c) => c.includes('12/09/2026'));
    expect(huongDan).toHaveLength(1);
  });

  it('chữ LÀ ngày → mỗi cột ngày một dòng chọn được, không còn dòng hướng dẫn', () => {
    const { o } = dungRong();
    goChu(o, '12/09/2026');
    const chu = chuCacLuaChon();
    expect(chu.filter((c) => c.includes('gõ 12/09/2026'))).toHaveLength(0);
    for (const nhan of ['Ngày đề xuất', 'Hạn xử lý', 'Ngày tạo', 'Ngày viết đơn'])
      expect(chu.join('\n')).toContain(nhan);
  });

  it('danh sách có TRẦN — không đổ 30 dòng ra màn hình', () => {
    const nhieu = Array.from({ length: 30 }, (_, i) => ({
      key: `c${i}`,
      nhan: `Cột ${i}`,
      kieu: 'chu' as const,
    }));
    const { o } = dung({ truong: KHAI, khai: [...KHAI, ...nhieu] });
    goChu(o, 'nguyen');
    /*
      Siết theo CẤU TRÚC, không theo một con số khó đọc. `toBeLessThanOrEqual(14)` của bản đầu
      nới được một dòng mà không ca nào đỏ — tức trần không thực sự bị cổng nào giữ.

      Bộ mẫu: 4 cột hiện (chỉ `stt` và `nguoiGui` khớp chữ "nguyen") + 30 cột ẩn.
    */
    const chu = chuCacLuaChon();
    const dongCot = chu.filter(
      (c) =>
        c.startsWith('Tìm ') &&
        !c.includes('tất cả các cột') &&
        !c.includes('gõ 12/09'),
    );
    const dongAn = dongCot.filter((c) => /Cột \d+/.test(c));
    expect(dongAn).toHaveLength(TRAN_AN_MONG_DOI);
    expect(dongCot).toHaveLength(2 + TRAN_AN_MONG_DOI);
    expect(screen.getByText(/còn \d+ cột khác/)).toBeInTheDocument();
  });

  /**
   * Cú pháp `tên cột:giá trị` — cách DUY NHẤT với tới 30 trường mà không phải cuộn.
   */
  it('gõ "đối tượng:nguyen" → lọc đúng trường ấy, bỏ trần', () => {
    const { o } = dungRong();
    goChu(o, 'đối tượng:nguyen');
    const chu = chuCacLuaChon();
    expect(chu.join('\n')).toContain('Đối tượng bị tố');
    expect(chu.filter((c) => c.includes('Người gửi'))).toHaveLength(0);
  });

  it('gõ KHÔNG DẤU cũng khớp tên cột: "doi tuong:nguyen"', () => {
    const { o } = dungRong();
    goChu(o, 'doi tuong:nguyen');
    expect(chuCacLuaChon().join('\n')).toContain('Đối tượng bị tố');
  });

  it('cú pháp `tên:` gửi lên ĐÚNG giá trị sau dấu hai chấm, không gửi cả chuỗi', () => {
    const { props, o } = dungRong();
    goChu(o, 'doi tuong:nguyen');
    fireEvent.keyDown(o, { key: 'Enter' });
    expect(props.onThem).toHaveBeenCalledWith('doiTuong', 'nguyen');
  });

  it('tên cột không khớp gì → KHÔNG im lặng trả rỗng, vẫn còn dòng "tất cả các cột"', () => {
    const { o } = dungRong();
    goChu(o, 'khongcocotnao:nguyen');
    expect(chuCacLuaChon()[0]).toContain('tất cả các cột');
  });
});

/**
 * Bảy lỗi lượt soát bắt được ngày 21/09/2026, mỗi lỗi một ca kiểm.
 */
describe('<OTimKiemThe> — lỗi lượt soát bắt', () => {
  /**
   * P1: `ngay:hom qua` khớp TOÀN cột ngày, mà chữ lại không phải ngày nên không dựng được dòng
   * nào. Bản đầu vẫn coi là cú pháp tên cột và trả về đúng một dòng "tất cả các cột" mang giá
   * trị ĐÃ BỊ CẮT — Enter lặng lẽ tìm toàn bảng với `"hom qua"`.
   */
  it('tên cột khớp toàn cột NGÀY mà chữ không phải ngày → KHÔNG cắt mất tiền tố', () => {
    const { props, o } = dungRong();
    goChu(o, 'ngay:hom qua');
    fireEvent.keyDown(o, { key: 'Enter' });
    expect(props.onThem).toHaveBeenCalledWith('*', 'ngay:hom qua');
  });

  /**
   * P2: gõ một câu có dấu hai chấm mà phần đầu tình cờ khớp tên cột. Phải CÒN đường chọn nguyên
   * câu, nếu không ta âm thầm cắt mất phần đầu.
   */
  it('câu có dấu hai chấm vẫn còn dòng "tất cả các cột" mang NGUYÊN câu', () => {
    const { o } = dungRong();
    goChu(o, 'người gửi: nguyen van a');
    const chu = chuCacLuaChon();
    expect(chu.join('\n')).toContain('"người gửi: nguyen van a"');
  });

  /**
   * P1: trần chung để nhóm "Cột khác" đứng sau nên một cột kiểu `chon` khớp nhiều giá trị ăn
   * hết suất, và cột ẩn biến mất — đúng thứ PR này sinh ra để lộ diện.
   */
  it('cột `chon` khớp nhiều giá trị KHÔNG được ăn hết suất của nhóm "Cột khác"', () => {
    const { o } = dung({
      truong: KHAI,
      khai: KHAI_RONG,
      giaTriChon: {
        trangThai: Array.from({ length: 8 }, (_, i) => ({
          value: `V${i}`,
          label: `Đang xử lý ${i}`,
        })),
      },
    });
    goChu(o, 'dang');
    expect(chuCacLuaChon().join('\n')).toContain('Đối tượng bị tố');
  });

  /** P2: nhãn tràn đếm CỘT, không đếm dòng. */
  it('nhãn "còn N cột khác" đếm đúng số CỘT', () => {
    const nhieu = Array.from({ length: 20 }, (_, i) => ({
      key: `c${i}`,
      nhan: `Cột ${i}`,
      kieu: 'chu' as const,
    }));
    const { o } = dung({ truong: KHAI, khai: [...KHAI, ...nhieu] });
    goChu(o, 'nguyen');
    const nhan = chuCacLuaChon().find((c) => c.includes('còn')) ?? '';
    // 20 cột ẩn, hiện 6 → còn 14. Bản đầu đếm dòng nên ra số khác.
    expect(nhan).toContain('còn 14 cột khác');
  });

  /** P2: Escape đóng danh sách rồi Enter — vẫn phải dùng đúng giá trị. */
  it('Escape rồi Enter KHÔNG đưa tiền tố tên cột vào giá trị tìm', () => {
    const { props, o } = dungRong();
    goChu(o, 'doi tuong:nguyen');
    fireEvent.keyDown(o, { key: 'Escape' });
    fireEvent.keyDown(o, { key: 'Enter' });
    expect(props.onThem).toHaveBeenCalledWith('*', 'nguyen');
  });

  /** P3: bàn phím phải bỏ qua tiêu đề nhóm và dòng khoá. */
  it('↓ đi qua đúng các dòng CHỌN ĐƯỢC, bỏ qua tiêu đề nhóm', () => {
    const { o } = dungRong();
    goChu(o, 'nguyen');
    const tuyChon = cacLuaChon();
    const id = (i: number) => tuyChon[i].id;
    expect(o.getAttribute('aria-activedescendant')).toBe(id(0));
    fireEvent.keyDown(o, { key: 'ArrowDown' });
    expect(o.getAttribute('aria-activedescendant')).toBe(id(1));
    // Tiêu đề nhóm không phải `option` nên không bao giờ là đích của aria-activedescendant.
    expect(screen.getByText(/Cột khác/).getAttribute('role')).toBe('presentation');
  });
  /**
   * Hồi quy 21/09/2026: cột Trạng thái khai CUỐI trong nhóm cột hiện, nên bản đầu của trần theo
   * nhóm (8 dòng) cắt đúng các giá trị khớp của nó — gõ đúng tên một trạng thái mà không chọn
   * được. Bộ kiểm màn danh sách bắt được; ca này chốt ngay tại component.
   */
  it('cột `chon` khai CUỐI vẫn còn suất trong trần nhóm hiện', () => {
    const nhieuCot = Array.from({ length: 9 }, (_, i) => ({
      key: `c${i}`,
      nhan: `Cột ${i}`,
      kieu: 'chu' as const,
    }));
    // Trạng thái đứng SAU 9 cột chữ — đúng hình dạng của Vụ việc/Đơn thư thật.
    const truong = [...nhieuCot, KHAI[3]];
    const { o } = dung({
      truong,
      khai: truong,
      giaTriChon: {
        trangThai: [{ value: 'TAM_DINH_CHI', label: 'Tạm đình chỉ' }],
      },
    });
    goChu(o, 'tam dinh chi');
    expect(chuCacLuaChon().join('\n')).toContain('Trạng thái: Tạm đình chỉ');
  });
});

describe('<OTimKiemThe> - choosing a tag of a HIDDEN column (03/11/2026)', () => {
  /**
   * An officer filters by a field whose column is hidden (e.g. "Nhận xét"). The table then shows the matching rows
   * but not the column that matched, so they cannot see why. Choosing such a tag reports it so the page can switch
   * the column on.
   */
  const chonDong = (text: string) => {
    const dong = cacLuaChon().find((l) => (l.textContent ?? '').includes(text));
    expect(dong).toBeDefined();
    fireEvent.mouseDown(dong!);
    fireEvent.click(dong!);
  };

  it('choosing a hidden-column field adds the tag AND reports the column to enable', () => {
    const onChonTruongAn = vi.fn();
    const { props, o } = dungRong({ onChonTruongAn });
    goChu(o, 'nguyen');
    chonDong('Đối tượng bị tố');
    expect(props.onThem).toHaveBeenCalledWith('doiTuong', 'nguyen');
    expect(onChonTruongAn).toHaveBeenCalledTimes(1);
    expect(onChonTruongAn).toHaveBeenCalledWith('doiTuong');
  });

  it('choosing a field whose column is already visible does not report anything', () => {
    const onChonTruongAn = vi.fn();
    const { props, o } = dungRong({ onChonTruongAn });
    goChu(o, 'nguyen');
    chonDong('Người gửi');
    expect(props.onThem).toHaveBeenCalledWith('nguoiGui', 'nguyen');
    expect(onChonTruongAn).not.toHaveBeenCalled();
  });

  it('the "all columns" line never enables a column', () => {
    const onChonTruongAn = vi.fn();
    const { o } = dungRong({ onChonTruongAn });
    goChu(o, 'nguyen');
    chonDong('Tìm trong tất cả các cột');
    expect(onChonTruongAn).not.toHaveBeenCalled();
  });

  it('a tag the page refuses (duplicate / over the limit) does not enable the column either', () => {
    const onChonTruongAn = vi.fn();
    const { o } = dungRong({ onChonTruongAn, onThem: vi.fn(() => false) });
    goChu(o, 'nguyen');
    chonDong('Đối tượng bị tố');
    expect(onChonTruongAn).not.toHaveBeenCalled();
  });

  it('works through the keyboard (Enter) exactly like a click', () => {
    const onChonTruongAn = vi.fn();
    const { o } = dungRong({ onChonTruongAn });
    // "ten cot:" syntax puts only the hidden field in the list.
    goChu(o, 'doi tuong bi to:nguyen');
    const dongDau = cacLuaChon()[0];
    expect(dongDau).toHaveTextContent('Đối tượng bị tố');
    fireEvent.keyDown(o, { key: 'Enter' });
    expect(onChonTruongAn).toHaveBeenCalledWith('doiTuong');
  });

  it('without the prop the behaviour is unchanged (other screens)', () => {
    const { props, o } = dungRong();
    goChu(o, 'nguyen');
    chonDong('Đối tượng bị tố');
    expect(props.onThem).toHaveBeenCalledWith('doiTuong', 'nguyen');
  });
});

describe('<OTimKiemThe> - number fields (kind so)', () => {
  const KHAI_SO = [
    { key: 'nguoiGui', nhan: 'Người gửi', kieu: 'chu' },
    { key: 'soTien', nhan: 'Số tiền thiệt hại', kieu: 'so' },
    { key: 'soNguoi', nhan: 'Số người bị hại', kieu: 'so', soNguyen: true },
  ] as const;
  const dungSo = () => dung({ truong: KHAI_SO, khai: KHAI_SO });

  it('text that is not a number offers no number tag (the server would answer 400)', () => {
    const { o } = dungSo();
    goChu(o, 'nguyen');
    const nhan = cacLuaChon().map((x) => x.textContent ?? '').join('|');
    expect(nhan).toContain('Người gửi');
    expect(nhan).not.toContain('Số tiền thiệt hại');
    expect(nhan).not.toContain('Số người bị hại');
  });

  it('a readable number offers the number tags, and Enter on one adds it', () => {
    const { props, o } = dungSo();
    goChu(o, '1.500');
    const nhan = cacLuaChon().map((x) => x.textContent ?? '').join('|');
    expect(nhan).toContain('Tìm Số tiền thiệt hại: "1.500"');
    expect(nhan).toContain('Tìm Số người bị hại: "1.500"');
    goChu(o, 'so tien thiet hai:2,5');
    fireEvent.keyDown(o, { key: 'Enter' });
    expect(props.onThem).toHaveBeenCalledWith('soTien', '2,5');
  });

  it('an integer field is not offered for a decimal', () => {
    const { o } = dungSo();
    goChu(o, '1,5');
    const nhan = cacLuaChon().map((x) => x.textContent ?? '').join('|');
    expect(nhan).toContain('Số tiền thiệt hại');
    expect(nhan).not.toContain('Số người bị hại');
  });
});
