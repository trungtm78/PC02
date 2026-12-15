import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  KetQuaPhucHoiVuAn,
  KetQuaPhucHoiVuViec,
  LyDoTamDinhChiVuAn,
  LyDoTamDinhChiVuViec,
  Prisma,
} from '@prisma/client';
import { chonCotXuat } from '../common/xuat-danh-sach/xuat-danh-sach';
import {
  exportColumnsOf,
  KHAI_COT_XUAT_SO_TAM_DINH_CHI,
  STAY_EXPORT_RESTRICTED,
  type StayExportRow,
} from './xuat-danh-sach-so';
import {
  EXPORTED_TABLE_COLUMNS,
  FULL_ENTRY_SELECT,
  KHAI_COT_XUAT_SO_DAY_DU,
  NOT_EXPORTED,
  accusedRowsOf,
  COT_BI_CAN,
  type StayFullRow,
} from './xuat-day-du-so';

/**
 * The columns of the two Excel exports of the stay registers (SPEC AC-08, BR-18): the same keys as the list, a hidden
 * cell worded as the screen words it, spreadsheet formulas escaped, and every column of the entry table either exported
 * or excluded with a reason.
 */
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const row = (over: Partial<Record<string, unknown>> = {}): StayExportRow =>
  ({
    id: 'e1',
    code: 'TDC-2084-00001',
    register: 'SUSPENSION',
    recordKind: 'CASE',
    status: 'ACTIVE',
    crime: { articleNo: 173, name: 'Trộm cắp tài sản' },
    crimeAbbreviation: 'TC',
    content: 'Nội dung vụ án',
    receivedOn: day('2084-02-01'),
    occurredOn: day('2083-12-30'),
    severity: 'NGHIEM_TRONG',
    decisionNumber: '47/QĐ-TĐC',
    decisionDate: day('2084-03-10'),
    prosecutionDecisionNumber: '12/QĐ-KT',
    prosecutionDecisionDate: day('2084-01-05'),
    assignmentDecisionNumber: null,
    assignmentDecisionDate: null,
    legalBasisClause: 'Điểm a khoản 1 Điều 148',
    legalBasisContent: 'Chưa có kết quả giám định',
    limitationEndsOn: day('2090-01-01'),
    limitationMode: 'BY_OCCURRENCE',
    fileStatus: { name: 'Đang tạm đình chỉ' },
    resolutionResult: null,
    assignedTeam: { name: 'Tổ 1' },
    custodyOfficer: { firstName: 'An', lastName: 'Nguyễn', username: 'an' },
    custodyOfficerName: null,
    reviews: [{ reviewedOn: day('2084-06-01') }],
    _count: { accused: 3 },
    note: null,
    maskedCells: [],
    alert: null,
    ...over,
  }) as unknown as StayExportRow;

const cellOf = (key: string, r: StayExportRow) =>
  KHAI_COT_XUAT_SO_TAM_DINH_CHI.find((c) => c.key === key)!.doc(r);

describe('the "Danh sách" columns of the stay registers', () => {
  it('has the keys of the columns of the list screen, no more and no fewer (a column shown can be exported)', () => {
    const source = readFileSync(
      join(
        __dirname,
        '../../../frontend/src/features/stay-register/columns.tsx',
      ),
      'utf8',
    );
    const screen = [...source.matchAll(/column\(\s*'(\w+)'/g)].map((m) => m[1]);
    expect(screen.length).toBeGreaterThan(15);
    expect(KHAI_COT_XUAT_SO_TAM_DINH_CHI.map((c) => c.key).sort()).toEqual(
      [...new Set(screen)].sort(),
    );
  });

  it('offers a register and a kind of record only the columns the list has for them', () => {
    const keys = (kind: 'CASE' | 'INCIDENT') =>
      exportColumnsOf('SUSPENSION', kind).map((c) => c.key);
    expect(keys('CASE')).toContain('accusedCount');
    expect(keys('CASE')).toContain('prosecutionDecision');
    expect(keys('CASE')).not.toContain('assignmentDecision');
    expect(keys('INCIDENT')).toContain('assignmentDecision');
    expect(keys('INCIDENT')).not.toContain('accusedCount');
    expect(keys('INCIDENT')).not.toContain('prosecutionDecision');
  });

  it('gives the discontinuation register the columns of a Vụ án (AC-10), in the same order, and no column of a Vụ việc', () => {
    const keys = (register: 'SUSPENSION' | 'DISCONTINUATION') =>
      exportColumnsOf(register, 'CASE').map((c) => c.key);
    expect(keys('DISCONTINUATION')).toEqual(keys('SUSPENSION'));
    expect(keys('DISCONTINUATION')).toContain('accusedCount');
    expect(keys('DISCONTINUATION')).not.toContain('assignmentDecision');
  });

  it('words the decision column of the discontinuation register as its own', () => {
    const title = (register: 'SUSPENSION' | 'DISCONTINUATION') =>
      exportColumnsOf(register, 'CASE').find(
        (c) => c.key === 'suspensionDecision',
      )!.tieuDe;
    expect(title('SUSPENSION')).toBe('QĐ TĐC');
    expect(title('DISCONTINUATION')).toBe('QĐ đình chỉ');
  });

  it('keeps the order the person has the columns in and refuses an unknown one', () => {
    const offered = exportColumnsOf('SUSPENSION', 'CASE');
    expect(chonCotXuat(offered, ['status', 'code']).map((c) => c.key)).toEqual([
      'status',
      'code',
    ]);
    expect(() =>
      chonCotXuat(offered, ['code', 'assignmentDecision']),
    ).toThrow();
  });

  it('reads a row as the list shows it', () => {
    const r = row();
    expect(cellOf('code', r)).toBe('TDC-2084-00001');
    expect(cellOf('crime', r)).toBe('Điều 173 · Trộm cắp tài sản');
    expect(cellOf('suspensionDecision', r)).toBe('47/QĐ-TĐC\n10/03/2084');
    expect(cellOf('legalBasis', r)).toBe(
      'Điểm a khoản 1 Điều 148\nChưa có kết quả giám định',
    );
    expect(cellOf('custodyOfficer', r)).toBe('Nguyễn An');
    expect(cellOf('accusedCount', r)).toBe(3);
    expect(cellOf('lastReview', r)).toBe('01/06/2084');
    expect(cellOf('status', r)).toBe('Đang hiệu lực');
  });

  it('says the limitation as the list does: the date, the level with its words, "Tạm tính", "Không áp dụng", "Chưa đủ dữ liệu"', () => {
    const alert = {
      level: 'RED',
      timeLeft: { kind: 'REMAINING', months: 2, days: 3 },
    } as StayExportRow['alert'];
    expect(cellOf('limitationEndsOn', row({ alert }))).toBe(
      '01/01/2090\nĐỏ · còn 2 tháng 3 ngày',
    );
    expect(
      cellOf(
        'limitationEndsOn',
        row({
          alert: { level: 'EXPIRED', timeLeft: { kind: 'OVERDUE', days: 12 } },
        }),
      ),
    ).toBe('01/01/2090\nĐã hết 12 ngày');
    expect(
      cellOf('limitationEndsOn', row({ limitationMode: 'PROVISIONAL' })),
    ).toBe('01/01/2090\nTạm tính');
    expect(
      cellOf('limitationEndsOn', row({ limitationMode: 'NOT_APPLICABLE' })),
    ).toBe('Không áp dụng');
    expect(cellOf('limitationEndsOn', row({ limitationEndsOn: null }))).toBe(
      'Chưa đủ dữ liệu',
    );
  });

  it('puts the word of the screen in a cell the case hides from the reader, and never its value', () => {
    const hidden = row({
      crime: null,
      content: null,
      decisionNumber: null,
      decisionDate: null,
      limitationEndsOn: null,
      maskedCells: [
        'crime',
        'content',
        'decisionNumber',
        'decisionDate',
        'limitationEndsOn',
      ],
    });
    for (const key of [
      'crime',
      'content',
      'suspensionDecision',
      'limitationEndsOn',
    ])
      expect(cellOf(key, hidden)).toContain(STAY_EXPORT_RESTRICTED);
    // Half hidden: the number is hidden, the date shows.
    expect(
      cellOf(
        'suspensionDecision',
        row({
          decisionNumber: null,
          maskedCells: ['decisionNumber'],
        }),
      ),
    ).toBe(`${STAY_EXPORT_RESTRICTED}\n10/03/2084`);
  });

  it('escapes what a spreadsheet would run', () => {
    const r = row({
      content: '=HYPERLINK("http://x","go")',
      note: '+1',
      crimeAbbreviation: '@SUM(A1)',
    });
    expect(cellOf('content', r)).toBe(`'=HYPERLINK("http://x","go")`);
    expect(cellOf('note', r)).toBe("'+1");
    expect(cellOf('crimeAbbreviation', r)).toBe("'@SUM(A1)");
  });
});

describe('the "Đầy đủ" columns of the stay registers', () => {
  const model = Prisma.dmmf.datamodel.models.find(
    (m) => m.name === 'StayEntry',
  )!;
  const tableColumns = model.fields
    .filter((f) => f.kind !== 'object')
    .map((f) => f.name);

  it('covers every column of the entry table: exported, or excluded with a reason (a column added later fails here)', () => {
    const undecided = tableColumns.filter(
      (name) =>
        !EXPORTED_TABLE_COLUMNS.includes(name) && !(name in NOT_EXPORTED),
    );
    expect(undecided).toEqual([]);
  });

  it('names no excluded column that does not exist, nor one that is also exported', () => {
    expect(
      Object.keys(NOT_EXPORTED).filter((n) => !tableColumns.includes(n)),
    ).toEqual([]);
    expect(
      Object.keys(NOT_EXPORTED).filter((n) =>
        EXPORTED_TABLE_COLUMNS.includes(n),
      ),
    ).toEqual([]);
    for (const [name, why] of Object.entries(NOT_EXPORTED))
      expect([name, why.length > 5]).toEqual([name, true]);
  });

  it('never reads a stored copy of a cell (snapshots, search shadows): they can hold what the reader may not see', () => {
    expect(
      Object.keys(FULL_ENTRY_SELECT).filter((key) =>
        /(Snapshot|Bd)$/.test(key),
      ),
    ).toEqual([]);
  });

  it('has one title per column and no two columns of one title', () => {
    const titles = KHAI_COT_XUAT_SO_DAY_DU.map((c) => c.tieuDe);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('words a hidden cell, an enum, a day and a flag as the list does', () => {
    const full = {
      ...row(),
      id: 'e1',
      register: 'SUSPENSION',
      source: 'EXCEL',
      limitationMode: 'MANUAL',
      reasonCodes: ['A', 'B'],
      everLinked: true,
      incident: null,
      case: { caseCode: 'VA-1' },
      accused: [],
      previousEntry: null,
      mergedInto: null,
      createdBy: { firstName: 'Bình', lastName: 'Lê', username: 'b' },
    } as unknown as StayFullRow;
    const cell = (key: string, r: StayFullRow = full) =>
      KHAI_COT_XUAT_SO_DAY_DU.find((c) => c.key === key)!.doc(r);
    expect(cell('register')).toBe('Sổ tạm đình chỉ');
    expect(cell('source')).toBe('Nhập Excel');
    expect(cell('limitationMode')).toBe('Sửa tay');
    expect(cell('reasonCodes')).toBe('A, B');
    expect(cell('everLinked')).toBe('Có');
    expect(cell('decisionDate')).toBe('10/03/2084');
    expect(cell('sourceRecord')).toBe('VA-1');
    expect(cell('createdBy')).toBe('Lê Bình');
    expect(cell('sourceRecord', { ...full, maskedCells: ['sourceCode'] })).toBe(
      STAY_EXPORT_RESTRICTED,
    );
    expect(
      cell('crime', { ...full, crime: null, maskedCells: ['crime'] }),
    ).toBe(STAY_EXPORT_RESTRICTED);
  });

  it('words every stored code with the shared labels, never the code itself', () => {
    const entry = (over: Partial<Record<string, unknown>>) =>
      ({
        ...row(),
        previousStatus: null,
        reasonCodes: [],
        restoreResult: null,
        expiryResult: null,
        ...over,
      }) as unknown as StayFullRow;
    const cell = (key: string, over: Partial<Record<string, unknown>>) =>
      KHAI_COT_XUAT_SO_DAY_DU.find((c) => c.key === key)!.doc(entry(over));

    expect(
      cell('previousStatus', {
        recordKind: 'CASE',
        previousStatus: 'TAM_DINH_CHI',
      }),
    ).toBe('Tạm đình chỉ');
    expect(
      cell('previousStatus', {
        recordKind: 'INCIDENT',
        previousStatus: 'DANG_XAC_MINH',
      }),
    ).toBe('Đang xác minh');
    expect(
      cell('reasonCodes', {
        recordKind: 'CASE',
        reasonCodes: ['BAT_KHA_KHANG', 'CHUA_XAC_DINH_BI_CAN'],
      }),
    ).toBe(
      'Bất khả kháng: thiên tai, dịch bệnh (Đ.229.1.e), Chưa xác định được bị can (Đ.229.1.a)',
    );
    expect(
      cell('reasonCodes', {
        recordKind: 'INCIDENT',
        reasonCodes: ['BAT_KHA_KHANG'],
      }),
    ).toBe('Lý do bất khả kháng');
    expect(
      cell('restoreResult', {
        recordKind: 'CASE',
        restoreResult: 'DINH_CHI_DIEU_TRA',
      }),
    ).toBe('Đình chỉ điều tra');
    expect(
      cell('restoreResult', {
        recordKind: 'INCIDENT',
        restoreResult: 'QUYET_DINH_KHOI_TO',
      }),
    ).toBe('Quyết định khởi tố vụ án hình sự');
    expect(
      cell('expiryResult', {
        recordKind: 'INCIDENT',
        expiryResult: 'TDC_HTH_KHONG_KT',
      }),
    ).toBe('TĐC không khởi tố');
    expect(
      cell('expiryResult', {
        recordKind: 'CASE',
        expiryResult: 'EXPIRED_VERIFIED',
      }),
    ).toBe('Đã xác nhận hết thời hiệu');
    // What a person typed (a case entry with no record) stays as typed, escaped like any text.
    expect(cell('expiryResult', { expiryResult: '=đã đình chỉ' })).toBe(
      "'=đã đình chỉ",
    );
    expect(
      cell('previousStatus', {
        previousStatus: 'TAM_DINH_CHI',
        maskedCells: ['previousStatus'],
      }),
    ).toBe(STAY_EXPORT_RESTRICTED);
  });

  it('has words for every code a restoration or a suspension reason can store', () => {
    const words = (
      key: string,
      column: string,
      recordKind: string,
      code: string,
    ) =>
      expect([
        key,
        code,
        KHAI_COT_XUAT_SO_DAY_DU.find((c) => c.key === column)!.doc({
          ...row(),
          recordKind,
          reasonCodes: [code],
          restoreResult: code,
        } as unknown as StayFullRow) === code,
      ]).toEqual([key, code, false]);
    for (const code of Object.values(LyDoTamDinhChiVuAn))
      words('case reason', 'reasonCodes', 'CASE', code);
    for (const code of Object.values(LyDoTamDinhChiVuViec))
      words('incident reason', 'reasonCodes', 'INCIDENT', code);
    for (const code of Object.values(KetQuaPhucHoiVuAn))
      words('case result', 'restoreResult', 'CASE', code);
    for (const code of Object.values(KetQuaPhucHoiVuViec))
      words('incident result', 'restoreResult', 'INCIDENT', code);
  });

  it('shows an accused person with the decision cells the reader may not see worded as hidden', () => {
    const full = {
      ...row(),
      maskedCells: ['decisionNumber'],
      accused: [
        {
          fullName: 'Trần Văn A',
          birthYear: 1990,
          prosecutionDecisionNumber: '1/QĐ',
          prosecutionDecisionDate: day('2084-01-05'),
          stayDecisionNumber: null,
          stayDecisionDate: day('2084-03-10'),
        },
      ],
    } as unknown as StayFullRow;
    const [person] = accusedRowsOf(full);
    const cell = (key: string) =>
      COT_BI_CAN.find((c) => c.key === key)!.doc(person);
    expect(cell('entryCode')).toBe('TDC-2084-00001');
    expect(cell('fullName')).toBe('Trần Văn A');
    expect(cell('stayDecisionNumber')).toBe(STAY_EXPORT_RESTRICTED);
    expect(cell('stayDecisionDate')).toBe('10/03/2084');
    expect(cell('prosecutionDecisionNumber')).toBe('1/QĐ');
  });
});
