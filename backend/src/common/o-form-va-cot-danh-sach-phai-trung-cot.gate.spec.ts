import * as fs from 'fs';
import * as path from 'path';
import { KHAI_TIM_KIEM_DON_THU } from './tim-kiem/khai/don-thu.khai';
import { KHAI_TIM_KIEM_VU_AN } from './tim-kiem/khai/vu-an.khai';
import { KHAI_TIM_KIEM_VU_VIEC } from './tim-kiem/khai/vu-viec.khai';
import type { KhaiThucThe } from './tim-kiem/sinh/sinh-tim-kiem';

/**
 * CỔNG: một nhãn hệ cũ thì ô trên form, cột trên danh sách và bộ lọc phải trỏ CÙNG MỘT CỘT.
 *
 * Ba lớp ấy có thể nhất quán với NHAU mà vẫn sai — và khi đó mọi ca kiểm khứ hồi đều xanh, vì
 * form ghi cột X rồi đọc lại cột X. Chỉ khi đối chiếu với dữ liệu THẬT mới lộ.
 *
 * Đó đúng là chuyện đã xảy ra với "Đơn vị giải quyết", đo trên máy chạy 27/08/2026:
 *
 *   • Đơn thư và Vụ án: ô form ghi `unit`, danh sách đọc `unit`, bộ lọc lọc `unit`.
 *   • Bộ di trú lại đổ vào `donViGiaiQuyet` — 46.642 đơn thư và 3.286 vụ án.
 *   • `unit` có ĐÚNG 0 bản ghi ở cả hai bảng.
 *
 * Hệ quả kép: cột trên danh sách rỗng ở mọi dòng, và bộ lọc theo đơn vị KHÔNG BAO GIỜ ra kết
 * quả — cán bộ lọc theo tổ sẽ tưởng tổ ấy không có hồ sơ nào.
 *
 * Vụ việc trỏ đúng ngay từ đầu, nên nó là bằng chứng rằng cột đúng là `donViGiaiQuyet`.
 *
 * Đọc mã nguồn dạng văn bản: giao diện và máy chủ là hai dự án TypeScript riêng.
 */
const GOC = path.resolve(__dirname, '../..', '..');

interface Man {
  ten: string;
  /** Nơi ô trên form quyết định cột đích. */
  nguonForm: string;
  /** Biểu thức lấy cột đích của ô "Đơn vị giải quyết" từ tệp trên. */
  bieuThucForm: RegExp;
  /** Tệp dựng danh sách. */
  shell: string;
}

const BANG: Man[] = [
  {
    ten: 'Đơn thư',
    nguonForm: 'frontend/src/features/petitions/legacy-form-binding.ts',
    bieuThucForm: /supervisingUnit:\s*'(\w+)'/,
    shell: 'frontend/src/pages/petitions/PetitionListPageShell.tsx',
  },
  {
    ten: 'Vụ việc',
    nguonForm: 'frontend/src/features/incidents/legacy-form-binding.ts',
    bieuThucForm: /supervisingUnit:\s*'(\w+)'/,
    shell: 'frontend/src/pages/incidents/IncidentListPageShell.tsx',
  },
  {
    ten: 'Vụ án',
    nguonForm: 'frontend/src/pages/cases/CaseFormPage/buildCreateCasePayload.ts',
    bieuThucForm: /(\w+):\s*formData\.supervisingUnit/,
    shell: 'frontend/src/pages/cases/CaseListPageShell.tsx',
  },
];

/** Cột mà cột "Đơn vị giải quyết" trên danh sách đang đọc (`r.<cột>`). */
function cotDanhSachDoc(duong: string): string | null {
  const src = fs.readFileSync(duong, 'utf8');
  const i = src.indexOf("header: 'Đơn vị giải quyết'");
  if (i < 0) return null;
  const khoi = src.slice(i, src.indexOf('},', i));
  const m = /\br\.(\w+)/.exec(khoi);
  return m ? m[1] : null;
}

/** Cột mà ô trên form ghi vào. */
function cotFormGhi(man: Man): string | null {
  const src = fs.readFileSync(path.join(GOC, man.nguonForm), 'utf8');
  const m = man.bieuThucForm.exec(src);
  return m ? m[1] : null;
}

describe('GATE "Đơn vị giải quyết" — ô form, cột danh sách và bộ lọc phải trỏ cùng một cột', () => {
  it.each(BANG.map((m) => [m.ten, m] as const))('%s: đọc được cả hai đầu', (_ten, man) => {
    expect(cotFormGhi(man)).not.toBeNull();
    expect(cotDanhSachDoc(path.join(GOC, man.shell))).not.toBeNull();
  });

  it.each(BANG.map((m) => [m.ten, m] as const))(
    '%s: ô form và cột danh sách trỏ cùng một cột',
    (_ten, man) => {
      expect(cotDanhSachDoc(path.join(GOC, man.shell))).toBe(cotFormGhi(man));
    },
  );

  /**
   * Và cột ấy phải là `donViGiaiQuyet` — cột mà bộ di trú đổ dữ liệu vào, và là cột lược đồ
   * ghi rõ nghĩa "Đơn vị giải quyết". `unit` là ĐƠN VỊ TIẾP NHẬN, một khái niệm khác.
   */
  it.each(BANG.map((m) => [m.ten, m] as const))(
    '%s: cột ấy là `donViGiaiQuyet`, không phải `unit`',
    (_ten, man) => {
      expect(cotFormGhi(man)).toBe('donViGiaiQuyet');
    },
  );

  /**
   * Bộ lọc phải lọc trên ĐÚNG cột mà danh sách đang hiện — và phải đúng ở CẢ hàm dựng danh
   * sách lẫn hàm đếm thẻ thống kê.
   *
   * Bản đầu của cổng này chỉ dò chuỗi `if (query.unit)` trên cả tệp, và chuỗi ấy trúng
   * `exportToExcel` chứ không trúng `getList` — nên nó xanh trong khi bộ lọc của danh sách
   * vẫn hỏng. Nay cắt đúng thân hàm rồi mới soi.
   */
  const THAN = (duong: string, ten: string): string => {
    const src = fs.readFileSync(path.join(GOC, duong), 'utf8');
    const i = src.indexOf(`async ${ten}(`);
    expect(i).toBeGreaterThan(0);
    const j = src.indexOf('\n  async ', i + 10);
    return src.slice(i, j > 0 ? j : undefined);
  };

  /**
   * Từ 15/09/2026 cả ba thực thể lọc chữ qua ô tìm dạng thẻ: tham số cũ (`unit` ở Đơn thư/Vụ án,
   * `donViGiaiQuyet` ở Vụ việc) quy về thẻ `donViGiaiQuyet`, và thẻ ấy trỏ cột `donViGiaiQuyet`
   * trong tệp khai. Soi cả BA mắt xích ở cả danh sách lẫn thống kê — thiếu một là bộ lọc theo tổ lại
   * lọc sai cột mà không ca kiểm khứ hồi nào thấy.
   */
  const BANG_THE = [
    [
      'Đơn thư',
      'backend/src/petitions/petitions.service.ts',
      'THAM_SO_CU_DON_THU',
      'unit',
      KHAI_TIM_KIEM_DON_THU,
    ],
    [
      'Vụ việc',
      'backend/src/incidents/incidents.service.ts',
      'THAM_SO_CU_VU_VIEC',
      'donViGiaiQuyet',
      KHAI_TIM_KIEM_VU_VIEC,
    ],
    [
      'Vụ án',
      'backend/src/cases/cases.service.ts',
      'THAM_SO_CU_VU_AN',
      'unit',
      KHAI_TIM_KIEM_VU_AN,
    ],
  ] as const;

  it.each(
    BANG_THE.flatMap((d) => [
      [d[0], 'getList', ...d.slice(1)],
      [d[0], 'getStats', ...d.slice(1)],
    ]) as Array<[string, string, string, string, string, KhaiThucThe]>,
  )(
    '%s · %s lọc `donViGiaiQuyet` qua thẻ tìm kiếm, không lọc `unit`',
    (_ten, ham, duong, tenHang, thamSoCu, khai) => {
      // Từ 18/09/2026 danh sách, thẻ số và bộ xuất dựng điều kiện ở MỘT chỗ (`dungWhereDanhSach`) —
      // soi cả hàm gọi (phải đi qua nó) lẫn chính nó (phải lọc qua thẻ, không lọc `unit`).
      const than = THAN(duong, ham);
      expect(than).toMatch(/this\.dungWhereDanhSach\(\s*query\b/);
      const dung = THAN(duong, 'dungWhereDanhSach');
      expect(dung).toMatch(/this\.timKiem\.dieuKien\(\s*query\s*\)/);
      for (const t of [than, dung]) {
        expect(t).not.toMatch(/where\.unit\s*=/);
        expect(t).not.toMatch(/where\.donViGiaiQuyet\s*=/);
      }

      const src = fs.readFileSync(path.join(GOC, duong), 'utf8');
      expect(src).toMatch(
        new RegExp(
          `${tenHang}\\s*=\\s*\\{[^}]*\\b${thamSoCu}:\\s*'donViGiaiQuyet'`,
        ),
      );
      const truong = khai.truong.find((t) => t.key === 'donViGiaiQuyet');
      expect(truong?.cot).toBe('donViGiaiQuyet');
    },
  );

  /**
   * SỬA hồ sơ cũng phải ghi được cột ấy. Thiếu nhánh trong `update` thì cán bộ sửa, bấm Lưu,
   * nhận báo thành công — và giá trị cũ vẫn nguyên. Máy chủ không báo lỗi gì vì DTO nhận
   * trường, chỉ là không ai đem nó đi ghi.
   */
  it.each([
    ['Đơn thư', 'backend/src/petitions/petition-data.builder.ts'],
    ['Vụ án', 'backend/src/cases/cases.service.ts'],
  ])('%s: đường TẠO ghi `donViGiaiQuyet`', (_ten, duong) => {
    const src = fs.readFileSync(path.join(GOC, duong), 'utf8');
    expect(src).toContain('donViGiaiQuyet: dto.donViGiaiQuyet');
  });

  /**
   * Và đường ĐỌC phải lấy từ đúng cột ấy. Đọc lệch cột thì mở một hồ sơ di trú ra, sửa việc
   * khác, bấm Lưu là XOÁ TRẮNG đơn vị giải quyết: ô nạp rỗng, payload luôn gửi ô ấy, máy chủ
   * ghi đè. Mất dữ liệu mà không một thông báo nào.
   */
  it.each([
    ['Đơn thư', 'frontend/src/pages/petitions/PetitionFormPage/readPetition.ts'],
    ['Vụ việc', 'frontend/src/pages/incidents/mergeIncidentApiToFormData.ts'],
    ['Vụ án', 'frontend/src/pages/cases/CaseFormPage/mergeCaseApiToFormData.ts'],
  ])('%s: đường ĐỌC nạp ô từ `donViGiaiQuyet`', (_ten, duong) => {
    const src = fs.readFileSync(path.join(GOC, duong), 'utf8');
    expect(src).toMatch(/donViGiaiQuyet(\s+)?(as string[^)]*)?\)?\s*(\?\?|\|\|)/);
  });

  it('Vụ án: đường SỬA ghi `donViGiaiQuyet`', () => {
    const than = THAN('backend/src/cases/cases.service.ts', 'update');
    expect(than).toContain('donViGiaiQuyet: dto.donViGiaiQuyet');
  });
});
