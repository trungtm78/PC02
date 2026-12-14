/// <reference types="node" />
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import donThu from '../petitions/PetitionListPageShell.tsx?raw';
import vuAn from '../cases/CaseListPageShell.tsx?raw';
import vuViec from '../incidents/IncidentListPageShell.tsx?raw';
import hoSoPhanCong from '../ward-assignments/WardAssignmentListPage.tsx?raw';
import soTamDinhChiCot from '../../features/stay-register/columns.tsx?raw';

// Đọc thẳng bằng Node: Vite chặn `?raw` ngoài thư mục frontend, và mở `server.fs.allow` ra thư mục cha
// thì máy chủ dev phục vụ được cả `backend/.env`.
// (Không dùng `new URL(…, import.meta.url)`: Vite biến mẫu ấy thành lượt nạp tài nguyên và chặn lại.)
const THU_MUC_NAY = dirname(fileURLToPath(import.meta.url));
const tepMayChu = (duong: string) =>
  readFileSync(resolve(THU_MUC_NAY, '../../../../backend/src', duong), 'utf8');
const xuatDonThu = tepMayChu('petitions/xuat-danh-sach-don-thu.ts');
const xuatVuAn = tepMayChu('cases/xuat-danh-sach-vu-an.ts');
const xuatVuViec = tepMayChu('incidents/xuat-danh-sach-vu-viec.ts');
const xuatHoSoPhanCong = tepMayChu('ward-assignments/xuat-danh-sach-ho-so-phan-cong.ts');
const xuatSoTamDinhChi = tepMayChu('stay-register/xuat-danh-sach-so.ts');

/**
 * CỔNG hai phía: mỗi cột HIỆN ĐƯỢC trên bảng phải có khai cột xuất Excel ở máy chủ với CÙNG khoá, và
 * ngược lại. Nút "Xuất Excel" gửi khoá các cột đang hiện; thiếu khai ở máy chủ là 400 ngay khi cán bộ bật
 * cột ấy lên (18/09/2026 — bộ xuất theo bộ lọc).
 */
const MAN = [
  ['Đơn thư', donThu, xuatDonThu, 'KHAI_COT_XUAT_DON_THU'],
  ['Vụ án', vuAn, xuatVuAn, 'KHAI_COT_XUAT_VU_AN'],
  ['Vụ việc', vuViec, xuatVuViec, 'KHAI_COT_XUAT_VU_VIEC'],
  ['Hồ sơ phân công', hoSoPhanCong, xuatHoSoPhanCong, 'KHAI_COT_XUAT_HO_SO_PHAN_CONG'],
  // Cột của sổ khai bằng `column('khoá', …)` trong `columns.tsx`, không phải `key: 'khoá',`: xem `khoaBangSo`.
  ['Sổ tạm đình chỉ', soTamDinhChiCot, xuatSoTamDinhChi, 'KHAI_COT_XUAT_SO_TAM_DINH_CHI'],
] as const;

/**
 * Khoá cột dữ liệu trên bảng (bỏ cột thao tác). Bảng của sổ dựng cột bằng hàm `column('khoá', …)`, các màn khác khai
 * `key: 'khoá',`; hai dạng không trộn trong một tệp.
 */
function khoaBang(src: string): string[] {
  const dungHam = /\bcolumn\(\s*'(\w+)'/g;
  const kieuHam = [...src.matchAll(dungHam)].map((m) => m[1]);
  const keys = kieuHam.length > 0 ? kieuHam : [...src.matchAll(/^\s+key: '(\w+)',/gm)].map((m) => m[1]);
  return keys.filter((k) => k !== 'actions');
}

/**
 * Khoá trong ĐÚNG khối khai cột danh sách (`export const <TEN>: …` tới khối `export const` kế tiếp). Tệp còn
 * khai cột riêng cho tệp phường/xã — không thuộc danh sách chính.
 */
function khoaXuat(src: string, ten: string): string[] {
  const source = ts.createSourceFile('registry.ts', src, ts.ScriptTarget.Latest, true);
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== ten) continue;
      const value = declaration.initializer;
      if (!value || !ts.isArrayLiteralExpression(value)) return [];
      return value.elements.flatMap((element) => {
        if (!ts.isObjectLiteralExpression(element)) return [];
        const key = element.properties.find((property) =>
          ts.isPropertyAssignment(property) && property.name.getText(source) === 'key',
        );
        if (!key || !ts.isPropertyAssignment(key) || !ts.isStringLiteral(key.initializer)) return [];
        return [key.initializer.text];
      });
    }
  }
  return [];
}

describe('CỔNG khai cột xuất — khoá bảng ↔ khoá xuất', () => {
  it.each(MAN)('%s: cùng một tập khoá', (_ten, bang, tepXuat, tenKhai) => {
    const xuat = khoaXuat(tepXuat, tenKhai);
    expect(xuat.length).toBeGreaterThan(5);
    expect([...khoaBang(bang)].sort()).toEqual([...xuat].sort());
  });

  it('gieo lỗi: thêm cột trên bảng mà quên khai xuất → cổng bắt được', () => {
    const xuat = khoaXuat(xuatDonThu, 'KHAI_COT_XUAT_DON_THU');
    expect([...khoaBang(donThu), 'cotMoi'].sort()).not.toEqual([...xuat].sort());
  });

  it('gieo lỗi trên Sổ tạm đình chỉ: thêm cột trên bảng mà quên khai xuất, hoặc gỡ khai xuất → cổng bắt được', () => {
    const xuat = khoaXuat(xuatSoTamDinhChi, 'KHAI_COT_XUAT_SO_TAM_DINH_CHI');
    const bang = khoaBang(soTamDinhChiCot);
    expect([...bang].sort()).toEqual([...xuat].sort());
    const themCot = soTamDinhChiCot.replace("column('note',", "column('cotMoi', '8rem', {}, () => null),\n    column('note',");
    expect(themCot).not.toBe(soTamDinhChiCot);
    expect([...khoaBang(themCot)].sort()).not.toEqual([...xuat].sort());
    const boKhai = xuatSoTamDinhChi.replace("key: 'note'", "key: 'khacNote'");
    expect([...bang].sort()).not.toEqual([...khoaXuat(boKhai, 'KHAI_COT_XUAT_SO_TAM_DINH_CHI')].sort());
  });

  it('gieo lỗi: đọc nhầm cả khối khai phường → lệch tập khoá, cổng bắt được', () => {
    const caTep = [...xuatDonThu.matchAll(/key: '(\w+)'/g)].map((m) => m[1]);
    expect([...khoaBang(donThu)].sort()).not.toEqual([...caTep].sort());
  });
});
