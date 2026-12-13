import type { PrismaClient } from '@prisma/client';
import { DIRECTORY_DATA, seedDirectoryTypes } from './seed-directory-types';
import {
  STAY_DIRECTORY_DATA,
  STAY_DIRECTORY_TYPE,
  STAY_DIRECTORY_TYPES,
} from '../src/stay-register/stay-directory-types';

/**
 * Chặn hồi quy cho 3 danh mục TỪNG BỊ BỎ QUÊN.
 *
 * `Subject.occupationId` / `nationalityId` / `districtId` đều là FK trỏ tới
 * `directories`, nhưng seed không hề tạo dòng nào cho ba loại này — kiểm chứng
 * trên CSDL prod: 20 loại danh mục, KHÔNG có OCCUPATION/NATIONALITY/DISTRICT.
 * Hệ quả: ô chọn nghề nghiệp/quốc tịch rỗng, và hồ sơ cũ trỏ tới quận/huyện đã
 * bãi bỏ thì không hiển thị được tên.
 *
 * Màn hình `/danh-muc` lấy danh sách loại bằng `distinct type` trên chính bảng
 * này (directory.service.ts findTypes), nên có dữ liệu là màn hình tự hiện —
 * không cần viết màn hình riêng cho từng danh mục.
 */
describe('seed danh mục — 3 loại từng bị bỏ quên', () => {
  const byType = (t: string) => DIRECTORY_DATA.filter((d) => d.type === t);

  it('OCCUPATION có đủ 7 nghề nghiệp theo dropdown hệ cũ', () => {
    const rows = byType('OCCUPATION');
    expect(rows).toHaveLength(7);
    expect(rows.map((r) => r.name)).toEqual(
      expect.arrayContaining([
        'Công nhân',
        'Nông dân',
        'Học sinh, sinh viên',
        'Công chức, viên chức',
      ]),
    );
  });

  it('NATIONALITY có Việt Nam / nước ngoài / chưa xác định', () => {
    expect(
      byType('NATIONALITY')
        .map((r) => r.code)
        .sort(),
    ).toEqual(['KXD', 'NN', 'VN']);
  });

  it('DISTRICT có đủ 22 quận/huyện cũ (bảng chi_nhanh hệ cũ, loai_don_vi=5)', () => {
    const rows = byType('DISTRICT');
    expect(rows).toHaveLength(22);
    expect(rows.map((r) => r.name)).toEqual(
      expect.arrayContaining(['Quận 1', 'Thủ Đức', 'Cần Giờ', 'Bình Chánh']),
    );
  });

  it('không có cặp (type, code) trùng — vi phạm sẽ làm upsert seed ghi đè nhau', () => {
    const keys = DIRECTORY_DATA.map((d) => `${d.type}|${d.code}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('mọi dòng đều có tên và thứ tự dương', () => {
    for (const d of DIRECTORY_DATA) {
      expect(d.name.trim().length).toBeGreaterThan(0);
      expect(d.order).toBeGreaterThan(0);
    }
  });
});

/**
 * The three directory types of the suspension / discontinuation register (SPEC 7.1, AC-06). The wording and the
 * values come from the SPEC and the locked UAT (08, 12), not from the code under test.
 */
describe('seed directories: the three types of the register', () => {
  const of = (type: string) => DIRECTORY_DATA.filter((d) => d.type === type);
  const names = (type: string) => of(type).map((d) => d.name);

  it('"Tình trạng hồ sơ" is Kiểm diện, Chưa kiểm diện, Mất in that order', () => {
    expect(names(STAY_DIRECTORY_TYPE.FILE_STATUS)).toEqual([
      'Kiểm diện',
      'Chưa kiểm diện',
      'Mất',
    ]);
  });

  it('"Kết luận rà soát" is Tiếp tục TĐC, Đề xuất phục hồi, Đề xuất đình chỉ, Khác', () => {
    expect(names(STAY_DIRECTORY_TYPE.REVIEW_CONCLUSION)).toEqual([
      'Tiếp tục TĐC',
      'Đề xuất phục hồi',
      'Đề xuất đình chỉ',
      'Khác',
    ]);
  });

  it('"Kết quả giải quyết của sổ" has the set of the incident and the set of the case of SPEC 7.1', () => {
    const forKind = (kind: string) =>
      of(STAY_DIRECTORY_TYPE.RESOLUTION_RESULT)
        .filter((d) => {
          const kinds = (d.metadata as { recordKinds?: string[] } | undefined)
            ?.recordKinds;
          return kinds === undefined || kinds.includes(kind);
        })
        .map((d) => d.name);
    expect(forKind('INCIDENT')).toEqual([
      'Khởi tố vụ án',
      'Không khởi tố',
      'Đang xác minh',
      'Chuyển nội bộ PC02',
    ]);
    expect(forKind('CASE')).toEqual([
      'Kết luận điều tra',
      'Đình chỉ',
      'Đang xác minh',
      'Chuyển nội bộ PC02',
    ]);
  });

  it('every item of the three types is in the full seed data, and nothing else of those types is', () => {
    expect(STAY_DIRECTORY_TYPES).toHaveLength(3);
    for (const type of STAY_DIRECTORY_TYPES) {
      expect(of(type).length).toBeGreaterThan(0);
    }
    expect(
      DIRECTORY_DATA.filter((d) => STAY_DIRECTORY_TYPES.includes(d.type)),
    ).toEqual(STAY_DIRECTORY_DATA);
  });

  it('the type codes are the ones of the register and no existing type', () => {
    const others = new Set(
      DIRECTORY_DATA.filter((d) => !STAY_DIRECTORY_TYPES.includes(d.type)).map(
        (d) => d.type,
      ),
    );
    for (const type of STAY_DIRECTORY_TYPES)
      expect(others.has(type)).toBe(false);
  });

  it('item codes are upper-case ASCII words, unique inside the type', () => {
    for (const type of STAY_DIRECTORY_TYPES) {
      const codes = of(type).map((d) => d.code);
      expect(new Set(codes).size).toBe(codes.length);
      for (const code of codes) expect(code).toMatch(/^[A-Z][A-Z0-9_]*$/);
    }
  });
});

/**
 * A fake of the one table the seed writes, with the semantics of `upsert` the seed relies on: a row that exists is
 * updated with `update` (nothing when it is empty), a row that does not is created.
 */
function fakeDirectoryClient() {
  type Row = Record<string, unknown>;
  interface Key {
    type_code: { type: string; code: string };
  }
  const rows = new Map<string, Row>();
  const key = (k: Key) => `${k.type_code.type}|${k.type_code.code}`;
  const directory = {
    findUnique: jest.fn(({ where }: { where: Key }) =>
      Promise.resolve(rows.has(key(where)) ? { id: 'x' } : null),
    ),
    upsert: jest.fn(
      ({ where, update, create }: { where: Key; update: Row; create: Row }) => {
        const existing = rows.get(key(where));
        if (existing) Object.assign(existing, update);
        else rows.set(key(where), { ...create, createdAt: new Date() });
        return Promise.resolve(rows.get(key(where)));
      },
    ),
    updateMany: jest.fn(() => Promise.resolve({ count: 0 })),
    count: jest.fn(({ where }: { where: { type: string } }) =>
      Promise.resolve(
        [...rows.values()].filter((r) => r.type === where.type).length,
      ),
    ),
  };
  return { client: { directory } as unknown as PrismaClient, rows };
}

describe('seedDirectoryTypes: the register types are created once and never overwritten', () => {
  beforeEach(() =>
    jest.spyOn(console, 'log').mockImplementation(() => undefined),
  );
  afterEach(() => jest.restoreAllMocks());

  const stayRows = (rows: Map<string, Record<string, unknown>>) =>
    [...rows.values()].filter((r) =>
      STAY_DIRECTORY_TYPES.includes(r.type as string),
    );

  it('a second run creates no duplicate: same rows, same count', async () => {
    const { client, rows } = fakeDirectoryClient();
    await seedDirectoryTypes(client);
    const first = stayRows(rows).length;
    expect(first).toBe(STAY_DIRECTORY_DATA.length);
    await seedDirectoryTypes(client);
    expect(stayRows(rows)).toHaveLength(first);
  });

  it('an administrator edit of a label, an order or a switch-off survives a second run', async () => {
    const { client, rows } = fakeDirectoryClient();
    await seedDirectoryTypes(client);
    const row = rows.get(`${STAY_DIRECTORY_TYPE.FILE_STATUS}|MAT`)!;
    Object.assign(row, { name: 'Thất lạc', order: 9, isActive: false });
    await seedDirectoryTypes(client);
    expect(rows.get(`${STAY_DIRECTORY_TYPE.FILE_STATUS}|MAT`)).toMatchObject({
      name: 'Thất lạc',
      order: 9,
      isActive: false,
    });
  });

  it('the other types are still refreshed from the code, as before', async () => {
    const { client, rows } = fakeDirectoryClient();
    await seedDirectoryTypes(client);
    Object.assign(rows.get('GENDER|NAM')!, { name: 'Đổi tên' });
    await seedDirectoryTypes(client);
    expect(rows.get('GENDER|NAM')!.name).toBe('Nam');
  });
});
