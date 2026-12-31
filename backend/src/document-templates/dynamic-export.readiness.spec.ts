/**
 * Test DynamicExportService.getExportReadiness (PR2): theo cờ `required`, auto rỗng = thiếu,
 * manual-required luôn thiếu, savable=false (dynamic = manualValues override).
 */
import { DynamicExportService } from './dynamic-export.service';

function makeService(templates: unknown[]) {
  const prisma = { documentTemplate: { findMany: jest.fn().mockResolvedValue(templates) } } as never;
  return new DynamicExportService(prisma, {} as never, {} as never);
}

describe('DynamicExportService.getExportReadiness', () => {
  it('VU_AN: auto-required rỗng → thiếu; auto có giá trị → ok; manual-required → luôn thiếu; required:false → bỏ qua', async () => {
    const templates = [{
      id: 't1', code: 'QD', variables: [
        { name: 'tenVuAn', source: 'auto', label: 'Tên vụ án', required: true },
        { name: 'toiDanh', source: 'auto', label: 'Tội danh', required: true },
        { name: 'dieuLuat', source: 'manual', label: 'Điều luật', required: true },
        { name: 'soVuAn', source: 'auto', label: 'Mã', required: false },
      ],
    }];
    const svc = makeService(templates);
    const { items } = await svc.getExportReadiness('VU_AN', { name: 'Vụ A', crime: '', updatedAt: 'X' });
    expect(items).toHaveLength(1);
    const fields = items[0].missing.map((x) => x.field);
    expect(fields).toContain('toiDanh');   // auto rỗng (crime='')
    expect(fields).toContain('dieuLuat');  // manual → luôn
    expect(fields).not.toContain('tenVuAn'); // auto có giá trị
    expect(fields).not.toContain('soVuAn');  // required:false
    expect(items[0].ready).toBe(false);
    expect(items[0].missing.every((x) => x.savable === false)).toBe(true);
  });

  it('đủ required → ready, missing rỗng', async () => {
    const templates = [{ id: 't1', code: 'QD', variables: [{ name: 'tenVuAn', source: 'auto', label: 'Tên', required: true }] }];
    const { items } = await makeService(templates).getExportReadiness('VU_AN', { name: 'Vụ A' });
    expect(items[0].ready).toBe(true);
    expect(items[0].missing).toEqual([]);
  });

  it('VU_VIEC: trả updatedAt cho FE', async () => {
    const templates = [{ id: 't1', code: 'TB', variables: [] }];
    const r = await makeService(templates).getExportReadiness('VU_VIEC', { code: 'VV-1', updatedAt: 'T' });
    expect(r.updatedAt).toBe('T');
    expect(r.items[0].ready).toBe(true);
  });

  /** BH-39: a template whose cells were read from its file keeps the placeholder names as labels. */
  it('names a missing cell by the caption of the catalogue, never by its key', async () => {
    const byKey = (name: string, source: 'auto' | 'manual') => ({ name, source, label: name, required: true });
    const templates = [{
      id: 't1', code: 'PDX', variables: [
        byKey('loaiDon', 'auto'), byKey('nhanThay', 'auto'), byKey('tenTruongPhong', 'manual'),
        byKey('ho_ten_ls', 'manual'), { ...byKey('noiDung', 'auto'), label: 'Named by the administrator' },
      ],
    }];
    const { items } = await makeService(templates).getExportReadiness('DON_THU', {});
    expect(items[0].missing.map((m) => m.label)).toEqual([
      'Loại đơn', 'Nhận thấy', 'Trưởng phòng', 'Ô chưa đặt tên trong mẫu ("ho_ten_ls")', 'Named by the administrator',
    ]);
  });
});
