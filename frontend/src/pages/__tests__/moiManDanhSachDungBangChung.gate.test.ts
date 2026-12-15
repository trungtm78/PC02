import { describe, it, expect } from 'vitest';
import petitionsRaw from '../petitions/PetitionListPageShell.tsx?raw';
import incidentsRaw from '../incidents/IncidentListPageShell.tsx?raw';
import casesRaw from '../cases/CaseListPageShell.tsx?raw';
import comprehensiveRaw from '../cases/ComprehensiveListPageShell.tsx?raw';
import objectsRaw from '../objects/ObjectListPageShell.tsx?raw';
import lawyersRaw from '../lawyers/LawyerListPageShell.tsx?raw';
import deadlineRaw from '../admin/deadline-rules/DeadlineRulesListPage.tsx?raw';
import processingFlowRaw from '../admin/processing-flow/ProcessingFlowListPage.tsx?raw';
import processingCalendarRaw from '../admin/processing-flow/ProcessingCalendarListPage.tsx?raw';
import wardAssignmentsRaw from '../ward-assignments/WardAssignmentListPage.tsx?raw';
import staySuspensionRaw from '../stay-register/SuspensionRegisterListPage.tsx?raw';
import {
  discontinuationPage,
  discontinuationScreenSource,
  registerListView,
  resolveScreenSource,
} from './registerScreenSource';

/**
 * CỔNG: mọi màn DANH SÁCH đều dùng bảng chung và bật cá nhân hoá cột.
 *
 * Trước 28/08/2026, bảy màn danh sách dùng hai cách khác nhau: bốn màn dùng
 * `ListPageShell.Table`, ba màn tự viết thẻ `<table>`. Hệ quả là cán bộ kéo giãn được cột ở
 * màn này nhưng không ở màn kia — không có lý do nào giải thích được cho người dùng.
 *
 * Đọc mã nguồn bằng `?raw` (Vite) chứ không phải `node:fs`: tsconfig giao diện không khai
 * kiểu của Node, và `?raw` là cách kho này vẫn dùng cho cổng đọc-mã-nguồn.
 */
const MAN_DANH_SACH: Array<[string, string]> = [
  ['petitions/PetitionListPageShell.tsx', petitionsRaw],
  ['incidents/IncidentListPageShell.tsx', incidentsRaw],
  ['cases/CaseListPageShell.tsx', casesRaw],
  ['cases/ComprehensiveListPageShell.tsx', comprehensiveRaw],
  ['objects/ObjectListPageShell.tsx', objectsRaw],
  ['lawyers/LawyerListPageShell.tsx', lawyersRaw],
  ['admin/deadline-rules/DeadlineRulesListPage.tsx', deadlineRaw],
  ['admin/processing-flow/ProcessingFlowListPage.tsx', processingFlowRaw],
  ['admin/processing-flow/ProcessingCalendarListPage.tsx', processingCalendarRaw],
  ['ward-assignments/WardAssignmentListPage.tsx', wardAssignmentsRaw],
  ['stay-register/SuspensionRegisterListPage.tsx', staySuspensionRaw],
  // Built on RegisterListView: the page configuration joined to the shared view (see registerScreenSource.ts).
  ['stay-register/DiscontinuationRegisterListPage.tsx + RegisterListView.tsx', discontinuationScreenSource],
];

/**
 * Bỏ chú thích trước khi dò `<table`.
 *
 * Không bỏ thì chính câu chú thích "chuyển từ `<table>` tự dựng sang ListPageShell.Table"
 * làm cổng đỏ — cổng bắt được cái nó tự đọc chứ không phải mã thật. Bản đầu dính đúng thế.
 */
function maKhongChuThich(ma: string): string {
  return ma
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((d) => !d.trim().startsWith('//'))
    .join('\n');
}

describe('GATE — mọi màn danh sách dùng bảng chung', () => {
  it.each(MAN_DANH_SACH)('%s dùng ListPageShell.Table, không tự dựng <table>', (duong, ma) => {
    expect({ duong, dungBangChung: ma.includes('ListPageShell.Table') }).toEqual({
      duong,
      dungBangChung: true,
    });
    // `<table` tự viết là dấu hiệu quay lại lối cũ. Bảng con trong form không đi qua cổng này.
    expect({ duong, tuDungTable: maKhongChuThich(ma).includes('<table') }).toEqual({
      duong,
      tuDungTable: false,
    });
  });

  it.each(MAN_DANH_SACH)('%s bật kéo giãn cột', (duong, ma) => {
    expect({ duong, co: ma.includes('onKeoGian') }).toEqual({ duong, co: true });
  });

  /**
   * Thiếu `datTongBeRong` thì bảng đặt tổng bề rộng cho MỌI người, kể cả người chưa hề kéo —
   * đúng lỗi P0 Codex bắt được. Cổng này giữ cho màn mới không lặp lại.
   */
  it.each(MAN_DANH_SACH)('%s chỉ đặt tổng bề rộng khi người dùng đã kéo', (duong, ma) => {
    expect({ duong, co: ma.includes('datTongBeRong') }).toEqual({ duong, co: true });
  });

  it.each(MAN_DANH_SACH)('%s có nút chọn cột và cho đổi thứ tự', (duong, ma) => {
    expect({ duong, picker: ma.includes('<ColumnPicker'), doiCho: ma.includes('onDoiCho') }).toEqual(
      { duong, picker: true, doiCho: true },
    );
  });

  /** Mỗi màn một khoá bảng RIÊNG — trùng khoá là bố cục hai màn đè lên nhau. */
  it('mỗi màn dùng một khoá bảng riêng, không trùng', () => {
    const khoa = MAN_DANH_SACH.map(([d, ma]) => {
      const m = /useBoCucCot\(\s*'([^']+)'/.exec(ma);
      expect({ d, timThay: m !== null }).toEqual({ d, timThay: true });
      return m![1];
    });
    expect(new Set(khoa).size).toBe(khoa.length);
  });
});

/**
 * Gieo lỗi trên màn Sổ tạm đình chỉ (Task 52): gỡ từng năng lực khỏi mã của màn thì đúng điều kiện của cổng đỏ.
 * Dùng cùng các phép dò như các ca ở trên, áp lên bản mã đã bị gỡ.
 */
describe('GATE — gieo lỗi trên màn Sổ tạm đình chỉ', () => {
  const dungBangChung = (ma: string) => ma.includes('ListPageShell.Table') && !maKhongChuThich(ma).includes('<table');
  const coKeoGian = (ma: string) => ma.includes('onKeoGian');
  const coTongBeRong = (ma: string) => ma.includes('datTongBeRong');
  const coChonCot = (ma: string) => ma.includes('<ColumnPicker') && ma.includes('onDoiCho');
  const khoaBang = (ma: string) => /useBoCucCot\(\s*'([^']+)'/.exec(ma)?.[1];

  it('màn thật qua đủ năm điều kiện', () => {
    expect(dungBangChung(staySuspensionRaw)).toBe(true);
    expect(coKeoGian(staySuspensionRaw)).toBe(true);
    expect(coTongBeRong(staySuspensionRaw)).toBe(true);
    expect(coChonCot(staySuspensionRaw)).toBe(true);
    expect(khoaBang(staySuspensionRaw)).toBe('stay-suspension');
  });

  it('tự dựng <table>, bỏ kéo giãn, bỏ tổng bề rộng, bỏ nút chọn cột, bỏ khoá bảng → mỗi điều kiện đỏ', () => {
    expect(dungBangChung(staySuspensionRaw.replace('<ListPageShell.Table<StayListItem>', '<table'))).toBe(false);
    expect(coKeoGian(staySuspensionRaw.replace('onKeoGian=', 'onKhac='))).toBe(false);
    expect(coTongBeRong(staySuspensionRaw.replace('datTongBeRong=', 'khac='))).toBe(false);
    expect(coChonCot(staySuspensionRaw.replace('<ColumnPicker', '<Khac'))).toBe(false);
    expect(coChonCot(staySuspensionRaw.replace('onDoiCho=', 'onKhac='))).toBe(false);
    expect(khoaBang(staySuspensionRaw.replace("useBoCucCot('stay-suspension'", 'useBoCucCot(ten'))).toBeUndefined();
  });
});

/**
 * Seeded faults on the Sổ đình chỉ screen, which is built on the shared `RegisterListView`: the table keys
 * come from the page configuration, so a page that copies the suspension register's key (or drops one of the
 * table abilities from the view) must turn the gate red.
 */
describe('GATE — seeded faults on the discontinuation register screen', () => {
  const dungBangChung = (ma: string) => ma.includes('ListPageShell.Table') && !maKhongChuThich(ma).includes('<table');
  const khoaBang = (ma: string) => /useBoCucCot\(\s*'([^']+)'/.exec(ma)?.[1];

  it('the real screen passes and has its own table key', () => {
    expect(dungBangChung(discontinuationScreenSource)).toBe(true);
    expect(discontinuationScreenSource.includes('onKeoGian')).toBe(true);
    expect(discontinuationScreenSource.includes('datTongBeRong')).toBe(true);
    expect(khoaBang(discontinuationScreenSource)).toBe('stay-discontinuation');
  });

  it('a page that copies the suspension key makes the keys collide', () => {
    const hong = resolveScreenSource(
      discontinuationPage.replace("layoutKey: 'stay-discontinuation'", "layoutKey: 'stay-suspension'"),
      registerListView,
    );
    expect(khoaBang(hong)).toBe('stay-suspension');
    const khoa = [staySuspensionRaw, hong].map((ma) => khoaBang(ma));
    expect(new Set(khoa).size).not.toBe(khoa.length);
  });

  it('a page whose key is not a literal leaves the key unresolved, so the gate cannot find it', () => {
    const hong = resolveScreenSource(discontinuationPage.replace("layoutKey: 'stay-discontinuation'", 'layoutKey: KEY'), registerListView);
    expect(khoaBang(hong)).toBeUndefined();
  });

  it('own table, drag-resize, total width and column picker removed from the view turn each condition red', () => {
    const view = discontinuationScreenSource;
    expect(dungBangChung(view.replace('<ListPageShell.Table<StayListItem>', '<table'))).toBe(false);
    expect(view.replace('onKeoGian=', 'onKhac=').includes('onKeoGian')).toBe(false);
    expect(view.replace('datTongBeRong=', 'khac=').includes('datTongBeRong')).toBe(false);
    expect(view.replace('<ColumnPicker', '<Khac').includes('<ColumnPicker')).toBe(false);
  });
});
