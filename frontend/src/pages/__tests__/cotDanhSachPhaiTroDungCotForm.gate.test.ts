import { describe, it, expect } from 'vitest';
import nguonDonThu from '@/pages/petitions/PetitionListPageShell.tsx?raw';
import nguonVuViec from '@/pages/incidents/IncidentListPageShell.tsx?raw';
import nguonVuAn from '@/pages/cases/CaseListPageShell.tsx?raw';
import { cotTheoNhan } from '@/features/legacy-form/registry';

/**
 * CỔNG: cột trên danh sách phải đọc ĐÚNG cột mà ô cùng nhãn trên form ghi vào.
 *
 * Hai lớp ấy nằm ở hai tệp khác nhau và mỗi lớp tự nhất quán, nên khi chúng lệch thì không
 * ca kiểm khứ hồi nào thấy: form ghi cột A rồi đọc lại cột A, danh sách đọc cột B rồi hiện
 * cột B. Chỉ đối chiếu với DỮ LIỆU THẬT mới lộ.
 *
 * Đo trên máy chạy 27/08/2026, ba nhãn đang lệch:
 *
 *   • Đơn thư · "Ngày đề xuất" đọc `receivedDate` (ngày TIẾP NHẬN) — lệch 29.026/46.499 hồ sơ.
 *   • Vụ việc · "Tên cá nhân…" đọc `doiTuongCaNhan` (ĐỐI TƯỢNG BỊ TỐ) — khớp bản gốc 0%.
 *   • Vụ án  · "Tên cá nhân…" đọc `name` (TÊN VỤ ÁN) — khớp bản gốc 0%.
 *
 * Bản đầu của cổng này chốt đúng MỘT nhãn ("Đơn vị giải quyết") nên ba nhãn trên vẫn lọt.
 * Nay tra bảng `cotTheoNhan` cho mọi nhãn — thêm nhãn mới là tự được gác.
 *
 * Đọc mã nguồn dạng văn bản: dựng cây React lên chỉ thấy ô đang mở, không thấy khai báo cột.
 */

interface Man {
  ten: string;
  thucThe: string;
  nguon: string;
}

const BANG: Man[] = [
  { ten: 'Đơn thư', thucThe: 'petition', nguon: nguonDonThu },
  { ten: 'Vụ việc', thucThe: 'incident', nguon: nguonVuViec },
  { ten: 'Vụ án', thucThe: 'case', nguon: nguonVuAn },
];

/**
 * Nhãn KHÔNG thuộc bố cục hệ cũ, hoặc không đọc thẳng một cột.
 *
 * Khai tường minh kèm lý do — im lặng bỏ qua là cách một cột lệch trốn được cổng.
 */
const MIEN_TRU: Readonly<Record<string, string>> = {
  'Thao tác': 'nút bấm, không phải dữ liệu',
  'Trạng thái': 'trạng thái hệ mới, hệ cũ không có cột này',
  'Điều tra viên': 'quan hệ người dùng của hệ mới',
  'Người nhập': 'quan hệ người dùng, đọc qua `enteredBy`/`canBoNhap`',
  'Hạn xử lý': 'thời hạn hệ mới tự tính, hệ cũ không có',
  'Ngày tạo': 'mốc kỹ thuật của hệ mới',

  'Đối tượng bị tố': 'cột ẩn của hệ mới, không nằm trong bộ cột hệ cũ',
  'Đối tượng bị can': 'danh sách bị can dựng từ quan hệ, không đọc một cột',
  STT: 'mã hồ sơ, mỗi thực thể một tên cột riêng (`stt`/`code`/`caseCode`)',
  'Tội danh':
    'cột ẩn của hệ mới (Vụ án) mang thẻ `toiDanh` trên cột chữ `crime`, thay ô lọc "Tội danh" đã gỡ — bố cục hệ cũ chỉ có "Tội danh cũ trước đây"/"Tội danh chính…" (cột khác)',
};

/**
 * Miễn trừ khoá theo CẶP (màn, nhãn), không theo nhãn trần.
 *
 * Miễn trừ theo nhãn là TOÀN CỤC: mọi cột tương lai mang đúng nhãn ấy ở bất kỳ màn nào cũng
 * thoát cổng, kể cả khi nó thật sự có ô form tương ứng và đang đọc sai cột. Hai cột dưới đây là
 * mốc của HỆ MỚI, bố cục hệ cũ không có ô tương ứng — khác "Ngày tiếp nhận nguồn tin" vốn là ô
 * hệ cũ. Mở cho tìm kiếm 21/09/2026 vì đầy dữ liệu: Đơn thư 46.741, Vụ án 3.339.
 */
const MIEN_TRU_THEO_MAN: Readonly<Record<string, string>> = {
  'Đơn thư|Ngày tiếp nhận':
    'mốc tiếp nhận của hệ mới (`receivedDate`), hệ cũ không có ô này',
  'Vụ án|Ngày nhận':
    'mốc nhận hồ sơ của hệ mới (`receiveDate`), hệ cũ không có ô này',
  // 03/11/2026: two fields of the NEW petition form (the "Nội dung phiếu đề xuất" block), not part of the legacy layout.
  'Đơn thư|Đề xuất xử lý':
    'ô của form đơn thư mới (khối "Nội dung phiếu đề xuất"), bố cục hệ cũ không có; đọc cột `deXuat`',
  'Đơn thư|Hướng xử lý':
    'ô của form đơn thư mới (chọn Giao đơn/Chuyển đơn/Trả-Lưu đơn), bố cục hệ cũ không có; đọc cột `huongXuLy`',
  'Đơn thư|Thời điểm báo cáo':
    'written by the server when a result is reported (`ketQuaBaoCaoLuc`, SPEC BR-14); no form has a cell for it',
  // 03/11/2026: the three prosecution fields of a petition have no column - the form keeps them in `metadata` JSON, so
  // the layout registry (which maps captions to COLUMNS) has no entry. The server lifts them onto the list row.
  'Đơn thư|Số Quyết định Khởi tố vụ án':
    'khoá `metadata.soQuyetDinhKhoiTo` của đơn thư, không có cột riêng; máy chủ làm phẳng thành `soQuyetDinhKhoiTo`',
  'Đơn thư|Ngày khởi tố':
    'khoá `metadata.ngayKhoiTo` của đơn thư, không có cột riêng; máy chủ làm phẳng thành `ngayKhoiTo`',
  'Đơn thư|Tội danh chính khi khởi tố':
    'khoá `metadata.toiDanhChinhKhoiToId` (mã tội danh); máy chủ tra TÊN theo mã và gắn `toiDanhChinhKhoiToTen`',
};

/**
 * Nhãn ghi bằng NHIỀU cột — danh sách đọc cột nào trong bộ cũng đúng.
 *
 * "Ngày viết đơn" từ 21/09/2026 ghi vào BA cột: ngày thật (để lọc/sắp), EDTF (ngày thiếu thành
 * phần `2026-XX-XX`), và chữ NGUYÊN VĂN (in ra Word đúng từng chữ — hồ sơ gộp nhiều đơn,
 * "19/4/2021 (03 đơn), 20/4/2021 (9 đơn), …", đo prod 4.454/46.129 hồ sơ).
 *
 * Cổng KHÔNG nới lỏng: danh sách chỉ được đọc cột NẰM TRONG bộ, đọc cột ngoài bộ vẫn đỏ. Và
 * ca kiểm ngay dưới còn đòi nó đọc đúng cột chữ nguyên văn TRƯỚC — đọc EDTF hay ngày thật
 * trước là hồ sơ chỉ có chữ sẽ hiện trống.
 */
const BO_COT_CUNG_NHAN: Readonly<Record<string, readonly string[]>> = {
  'Ngày viết đơn': [
    'petitionDate',
    'ngayVietDon',
    'ngayVietDonEdtf',
    'ngayVietDonChu',
  ],
};

const cungBo = (nhan: string, a: string, b: string): boolean => {
  const bo = BO_COT_CUNG_NHAN[nhan];
  return !!bo && bo.includes(a) && bo.includes(b);
};

/**
 * Nhãn trên DANH SÁCH viết ngắn hơn nhãn trên FORM — hệ cũ cũng làm vậy.
 *
 * Cột danh sách chỉ rộng vài chữ nên hệ cũ rút "Ngày/Tháng/Năm đề xuất" thành "Ngày đề xuất".
 * Không nối hai chữ ấy lại thì cổng tưởng nhãn không có trong bố cục và bỏ qua — đúng cách
 * cột "Ngày đề xuất" của Đơn thư lệch mà không ai thấy.
 */
const NHAN_FORM_CUA_NHAN_DANH_SACH: Readonly<Record<string, string>> = {
  'Ngày đề xuất': 'Ngày/Tháng/Năm đề xuất',
  // Sáu cột ngày mở cho tìm kiếm 21/09/2026. Nhãn trên bảng rút gọn, nhãn trên form giữ
  // nguyên văn hệ cũ — đúng cơ chế đã có cho "Ngày đề xuất".
  'Ngày tiếp nhận nguồn tin':
    'Ngày tiếp nhận (theo biên bản tiếp nhận nguồn tin)',
  'Ngày phiếu chuyển': 'Ngày phiếu chuyển/ Công văn/ Ủy thác điều tra',
  'Ngày QĐ phân công nguồn tin':
    'Ngày ra Quyết định phân công giải quyết nguồn tin tội phạm',
  'Ngày khởi tố': 'Ngày ra Quyết định Khởi tố vụ án',
  // 03/11/2026: the form caption is a whole sentence; the column header keeps the three words an officer says.
  'Tội phạm công nghệ cao':
    'Bấm chọn nếu xác định đây là tội phạm công nghệ cao',
  // AC-26: the column header is the short form of the old system's caption (the date column carries the caption as is).
  'Phân loại tội phạm':
    'Phân loại tội phạm (Chỉ xác định sau khi có Quyết định khởi tố vụ án)',
};

/** Cột form ứng với một nhãn trên danh sách. */
function cotFormCuaNhan(thucThe: string, nhan: string): string | null {
  return cotTheoNhan(thucThe, NHAN_FORM_CUA_NHAN_DANH_SACH[nhan] ?? nhan);
}

/**
 * Bỏ chú thích trước khi dò cột.
 *
 * Chú thích hay nhắc tên cột CŨ để giải thích vì sao đổi, và cổng dò `r.<tên>` đầu tiên sẽ vớ
 * đúng cái tên bị nhắc ấy — báo lệch trong khi mã chạy thật đã đúng. Chiều ngược nguy hơn:
 * một chú thích nhắc đúng tên cột mới có thể che một dòng mã vẫn còn đọc cột sai.
 */
function boChuThich(ma: string): string {
  return ma.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
}

/** Cặp (nhãn cột, cột mà ô cột ấy đọc từ bản ghi) khai trong tệp dựng danh sách. */
function cotCuaDanhSach(nguon: string): { nhan: string; doc: string | null }[] {
  const ra: { nhan: string; doc: string | null }[] = [];
  const re = /header: '([^']+)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(nguon))) {
    // Khối khai cột bắt đầu ở dấu `{` gần nhất phía trước, kết thúc khi độ sâu về 0.
    const mo = nguon.lastIndexOf('{', m.index);
    let i = mo + 1;
    let sau = 1;
    while (i < nguon.length && sau > 0) {
      if (nguon[i] === '{') sau++;
      else if (nguon[i] === '}') sau--;
      i++;
    }
    const doc = /\br\.(\w+)/.exec(boChuThich(nguon.slice(mo, i)));
    ra.push({ nhan: m[1], doc: doc ? doc[1] : null });
  }
  return ra;
}

describe.each(BANG.map((m) => [m.ten, m] as const))(
  'GATE %s — cột danh sách đọc đúng cột mà ô cùng nhãn trên form ghi',
  (_ten, man) => {
    const cot = cotCuaDanhSach(man.nguon);

    it('đọc được danh sách cột, không rơi về rỗng', () => {
      expect(cot.length).toBeGreaterThan(8);
    });

    it('mọi nhãn đều hoặc có trong bố cục hệ cũ, hoặc được miễn trừ có lý do', () => {
      const la = cot
        .map((c) => c.nhan)
        .filter(
          (n) =>
            !(n in MIEN_TRU) &&
            !(`${man.ten}|${n}` in MIEN_TRU_THEO_MAN) &&
            cotFormCuaNhan(man.thucThe, n) === null,
        );
      expect(la).toEqual([]);
    });

    it('nhãn nào có trong bố cục hệ cũ thì cột danh sách phải trỏ đúng cột form ghi', () => {
      const lech = cot
        .filter((c) => !(c.nhan in MIEN_TRU))
        .map((c) => ({ nhan: c.nhan, danhSach: c.doc, form: cotFormCuaNhan(man.thucThe, c.nhan) }))
        .filter(
          (c) =>
            c.form !== null &&
            c.danhSach !== c.form &&
            !cungBo(c.nhan, String(c.danhSach), String(c.form)),
        );
      expect(lech).toEqual([]);
    });

    /*
      Nhãn ghi bằng nhiều cột thì THỨ TỰ đọc là phần quan trọng nhất, và `cungBo` ở trên cố ý
      không canh nó. Với "Ngày viết đơn": đọc EDTF hay ngày thật trước thì hồ sơ chỉ mang chữ
      nguyên văn hiện TRỐNG trên danh sách — mất im lặng, đúng lớp lỗi đang vá.
    */
    it('nhãn ghi bằng nhiều cột thì danh sách đọc cột NGUYÊN VĂN trước', () => {
      const sai = cot
        .filter((c) => c.nhan in BO_COT_CUNG_NHAN)
        .filter((c) => c.doc !== 'ngayVietDonChu')
        .map((c) => ({ nhan: c.nhan, danhSach: c.doc }));
      expect(sai).toEqual([]);
    });
  },
);
