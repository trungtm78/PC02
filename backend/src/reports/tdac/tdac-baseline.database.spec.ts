import { PassThrough } from 'node:stream';
import * as ExcelJS from 'exceljs';
import { AuditService } from '../../audit/audit.service';
import {
  dropOwnDeadlineRules,
  openScratchDatabase,
  ownActiveDeadlineRules,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import { DeadlineRulesService } from '../../deadline-rules/deadline-rules.service';
import { RecordDeadlineWriter } from '../../processing-flow/records/record-deadline-writer.service';
import { StayRegisterService } from '../../stay-register/stay-register.service';
import { CaseGraphAccessService } from '../graph-access/case-graph-access.service';
import { PhuLuc16ExportService } from '../phu-luc-1-6/phu-luc-1-6-export.service';
import { PhuLuc16Service } from '../phu-luc-1-6/phu-luc-1-6.service';
import {
  seedTdacBaseline,
  TDAC_PERIOD,
  type TdacBaseline,
} from './__fixtures__/tdac-baseline.fixture';
import { TdacService } from './tdac.service';

/**
 * REGRESSION CONTRACT (SPEC AC-R01, as-is H4): the numbers the suspension (TĐC) report and Phụ lục 1-6 give TODAY on
 * one fixed set of records (`__fixtures__/tdac-baseline.fixture.ts`; read its table first). Pinned on a real
 * PostgreSQL BEFORE the suspension register changes anything, so that the change can show what it kept.
 *
 * Every expected number below was worked out by hand from the fixture table and then compared with the code; none
 * was copied from a run. Where the code disagrees with the sensible reading, the code's behaviour is pinned and the
 * line says so:
 *
 *  - "by reason" rows (2.x and 5.6.x): one group per reason since Task 98 (a record with two reasons is in both).
 *  - a record loaded without a status history (C10, I11: how the old-system loader writes a suspended record) is
 *    invisible to every history-based row of the report but is listed by Phụ lục 3 / 6 (they read the status column).
 *  - Phụ lục 1 counts a discontinued incident (DINH_CHI) and a recovered one (PHUC_HOI_NGUON_TIN) as "still being
 *    resolved": its exclusion list names neither.
 *
 * Phụ lục 1-6 have no team filter (only a unit filter), so the suite keeps them to its own records with the unit tag
 * of the fixture; the suspension report is kept to them by asking for the fixture's teams.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

/** Row key -> [label, team A value, team B value]. The total is always A + B (no other team is asked about). */
type Table = Record<string, [label: string, a: number, b: number]>;

// ── Vụ án (cases) ───────────────────────────────────────────────────────────
// Worked out from the fixture (period 01/03 - 31/03/2026, teams A and B):
//  1  stock at start   : latest history <= 01/03 is TAM_DINH_CHI: C1 (A), C4 (B), C5 (B). C10 has no history; C7 is
//                        deleted.                                                          => A 1, B 2
//  2  suspended in period: a TAM_DINH_CHI history row inside the period: C2 (03-05), C3 (03-03), C11 (03-22) in A; C6 (03-18)
//                        in B                                                                => A 3, B 1
//  3  restored in period: ngayPhucHoi inside the period: C3 (A), C4 (B)                      => A 1, B 1
//  3.1 suspended in the period AND restored in it: ngayTamDinhChi >= from: C3 only            => A 1, B 0
//  3.2 = row 3 - row 3.1 per team                                                             => A 0, B 1
//  3.3 repeats row 3; 3.3.1 KET_LUAN_DE_NGHI_TRUY_TO = C3 (A); 3.3.2 DINH_CHI_DIEU_TRA = C4 (B)
//  4  discontinued with soLanGiaHan >= 2 in the period: C5 (B)                                => A 0, B 1
//  5  stock at end: latest history <= 31/03 is TAM_DINH_CHI: C1, C2, C11 (A), C6 (B)           => A 3, B 1
//  5.1 high-tech C1; 5.2 extended twice C1; 5.3 reviewed C1; 5.4 meeting in period C1 (C6's is in February);
//  5.5 remedy plan DAM_BAO C1 (C2's is DANG_THUC_HIEN, C3's case is no longer suspended)      => A 1 each
const VU_AN_NON_REASON: Table = {
  '1': ['Tồn đầu kỳ', 1, 2],
  '2': ['Số ra QĐ TĐC trong kỳ', 3, 1],
  '3': ['Số ra QĐ phục hồi', 1, 1],
  '3.1': ['TĐC trong kỳ, phục hồi trong kỳ', 1, 0],
  '3.2': ['TĐC trước kỳ, phục hồi trong kỳ', 0, 1],
  '3.3': ['Tổng phục hồi (= Row 3)', 1, 1],
  '3.3.1': ['Kết luận điều tra đề nghị truy tố', 1, 0],
  '3.3.2': ['Đình chỉ điều tra', 0, 1],
  '3.3.3': ['Tạm đình chỉ điều tra lại', 0, 0],
  '3.3.4': ['Đang điều tra, xác minh', 0, 0],
  '3.3.5': ['Chuyển cơ quan điều tra khác', 0, 0],
  '4': ['Số vụ đình chỉ (soLanGiaHan ≥ 2, trong kỳ)', 0, 1],
  '5': ['Tồn cuối kỳ', 3, 1],
  '5.1': ['Trong đó: Liên quan công nghệ cao', 1, 0],
  '5.2': ['Trong đó: Số lần gia hạn ≥ 2', 1, 0],
  '5.3': ['Trong đó: Đã ra soát', 1, 0],
  '5.4': ['Số lần trao đổi VKS (trong kỳ)', 1, 0],
  '5.5': ['Số kế hoạch khắc phục đảm bảo tiến độ', 1, 0],
};
/** Row order of the whole report, reason rows included (2.1-2.8 follow row 2; 5.6.1-5.6.8 end the report). */
const VU_AN_ROW_ORDER = [
  '1',
  '2',
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => `2.${i}`),
  '3',
  '3.1',
  '3.2',
  '3.3',
  '3.3.1',
  '3.3.2',
  '3.3.3',
  '3.3.4',
  '3.3.5',
  '4',
  '5',
  '5.1',
  '5.2',
  '5.3',
  '5.4',
  '5.5',
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => `5.6.${i}`),
];
const VU_AN_REASON_ROWS = VU_AN_ROW_ORDER.filter((key) =>
  /^(2\.\d|5\.6\.\d)$/.test(key),
);

// ── Vụ việc (incidents) ─────────────────────────────────────────────────────
//  1  stock at start: I1 (A), I6 (A: its TAM_DINH_CHI of 01-05 is the latest at 03-01), I4 (B), I5 (B)  => A 2, B 2
//  2  suspended in period: I2, I3 (A), I7 (B)                                                          => A 2, B 1
//     (I6 becoming TDC_HET_THOI_HIEU is NOT a TAM_DINH_CHI row)
//  3  restored: ngayPhucHoiVV in period: I3 (A), I4 (B)                                                => A 1, B 1
//  3.1 I3 only (ngayTamDinhChiVV >= from); 3.2 = 3 - 3.1                                               => A 0, B 1
//  3.3.1 QUYET_DINH_KHOI_TO = I3 (A); 3.3.4 DANG_XAC_MINH = I4 (B)
//  4  I5 (B): DINH_CHI with soLanGiaHan >= 2 in the period
//  5  stock at end: I1, I2 (A), I7 (B). I6 is TDC_HET_THOI_HIEU at the end, so this report does not count it; the
//     monthly package does (see the monthly spec).                                                      => A 2, B 1
//  5.1-5.5: all I1 (A), the same way as for cases
const VU_VIEC_NON_REASON: Table = {
  '1': ['Tồn đầu kỳ', 2, 2],
  '2': ['Số ra QĐ TĐC trong kỳ', 2, 1],
  '3': ['Số ra QĐ phục hồi', 1, 1],
  '3.1': ['TĐC trong kỳ, phục hồi trong kỳ', 1, 0],
  '3.2': ['TĐC trước kỳ, phục hồi trong kỳ', 0, 1],
  '3.3': ['Tổng phục hồi (= Row 3)', 1, 1],
  '3.3.1': ['Quyết định khởi tố VAHS', 1, 0],
  '3.3.2': ['Quyết định không khởi tố VAHS', 0, 0],
  '3.3.3': ['Tạm đình chỉ lại', 0, 0],
  '3.3.4': ['Đang xác minh', 0, 1],
  '3.3.5': ['Chuyển cơ quan khác', 0, 0],
  '4': ['Số vụ việc đình chỉ (soLanGiaHan ≥ 2, trong kỳ)', 0, 1],
  '5': ['Tồn cuối kỳ', 2, 1],
  '5.1': ['Trong đó: Liên quan công nghệ cao', 1, 0],
  '5.2': ['Trong đó: Số lần gia hạn ≥ 2', 1, 0],
  '5.3': ['Trong đó: Đã ra soát', 1, 0],
  '5.4': ['Số lần trao đổi VKS (trong kỳ)', 1, 0],
  '5.5': ['Số kế hoạch khắc phục đảm bảo tiến độ', 1, 0],
};
const VU_VIEC_ROW_ORDER = [
  '1',
  '2',
  ...[1, 2, 3, 4, 5, 6].map((i) => `2.${i}`),
  '3',
  '3.1',
  '3.2',
  '3.3',
  '3.3.1',
  '3.3.2',
  '3.3.3',
  '3.3.4',
  '3.3.5',
  '4',
  '5',
  '5.1',
  '5.2',
  '5.3',
  '5.4',
  '5.5',
  ...[1, 2, 3, 4, 5, 6].map((i) => `5.6.${i}`),
];
const VU_VIEC_REASON_ROWS = VU_VIEC_ROW_ORDER.filter((key) =>
  /^(2\.\d|5\.6\.\d)$/.test(key),
);

run('TĐC report and Phụ lục 1-6 baseline, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let fx: TdacBaseline;
  let access: CaseGraphAccessService;
  const teamIds = () => [fx.teams.a, fx.teams.b];

  /** The report as the real request path builds it: the reader's graph, then the service. */
  const asReader = <T>(work: () => Promise<T>) => access.run(fx.actorId, work);
  const tdac = () => new TdacService(access.wrap());
  const phuLuc = () => new PhuLuc16Service(access.wrap());

  /** `rowKey -> [label, A, B]` of a report, after checking that every total is the sum of its two teams. */
  const tableOf = (report: {
    rows: {
      rowKey: string;
      label: string;
      total: number;
      byTeam: { teamId: string; teamName: string; value: number }[];
    }[];
  }): Table =>
    Object.fromEntries(
      report.rows.map((row) => {
        expect(row.byTeam.map((t) => t.teamId)).toEqual(teamIds());
        const [a, b] = row.byTeam.map((t) => t.value);
        expect(row.total).toBe(a + b);
        return [row.rowKey, [row.label, a, b]];
      }),
    );
  const pick = (table: Table, keys: string[]) =>
    Object.fromEntries(keys.map((key) => [key, table[key]]));
  /** Names the fixture records of a list of rows (the services return untyped rows). */
  const keysOf = (rows: unknown[]) =>
    (rows as { id: string }[]).map((row) => fx.keyOf(row.id)).sort();

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    fx = await seedTdacBaseline(scratch);
    access = new CaseGraphAccessService(scratch.db as never);
  });

  afterAll(async () => {
    await fx?.drop();
    await scratch?.close();
  });

  describe('Báo cáo TĐC, Vụ án (computeTdcVuAn)', () => {
    it('lists the rows in the same order, one value per asked team in the order asked', async () => {
      const report = await asReader(() =>
        tdac().computeTdcVuAn(TDAC_PERIOD.from, TDAC_PERIOD.to, teamIds()),
      );
      expect(report.rows.map((row) => row.rowKey)).toEqual(VU_AN_ROW_ORDER);
      expect(report.teamIds).toEqual(teamIds());
      // The team name is the team id: the caller is expected to fill the real name in.
      expect(report.rows[0].byTeam.map((t) => t.teamName)).toEqual(teamIds());
    });

    it('gives the stock, the suspensions, the restorations, the discontinuances and the closing stock by hand-derived numbers', async () => {
      const report = await asReader(() =>
        tdac().computeTdcVuAn(TDAC_PERIOD.from, TDAC_PERIOD.to, teamIds()),
      );
      const table = tableOf(report);
      const nonReason = VU_AN_ROW_ORDER.filter(
        (key) => !VU_AN_REASON_ROWS.includes(key),
      );
      expect(pick(table, nonReason)).toEqual(VU_AN_NON_REASON);
    });

    // Task 98 (SPEC AC-R01, as-is L5): the "by reason" rows 2.1-2.8 and 5.6.1-5.6.8. The reason is an ARRAY column
    // (`lyDoTamDinhChiVuAn[]`); each reason is its own group, so a record with two reasons is counted once in EACH of
    // its reasons (and once in the parent row), and the reason rows may add up to more than the parent row. Before
    // Task 98 the query grouped on the text of the array (`{A,B}`) and every one of these rows was 0.
    // Worked out from the fixture (reasons in the fixture, records as in the table above):
    //  2.x  suspended in the period: C2 (A: CHUA_CO_KET_QUA_GIAM_DINH + BAT_KHA_KHANG), C3 (A: BI_CAN_BENH_TAM_THAN),
    //       C11 (A: YEU_CAU_TAI_LIEU_CHUA_CO), C6 (B: BAT_KHA_KHANG)
    //  5.6.x stock at the end: C1 (A: CHUA_XAC_DINH_BI_CAN), C2 (A, two reasons), C11 (A), C6 (B)
    // Reason order: 1 CHUA_XAC_DINH_BI_CAN, 2 KHONG_BIET_BI_CAN_O_DAU, 3 BI_CAN_BENH_TAM_THAN, 4 CHUA_CO_KET_QUA_GIAM_DINH,
    // 5 CHUA_CO_KET_QUA_DINH_GIA, 6 CHUA_CO_KET_QUA_TUONG_TRO, 7 YEU_CAU_TAI_LIEU_CHUA_CO, 8 BAT_KHA_KHANG.
    const VU_AN_BY_REASON: Record<string, [a: number, b: number]> = {
      '2.1': [0, 0],
      '2.2': [0, 0],
      '2.3': [1, 0],
      '2.4': [1, 0],
      '2.5': [0, 0],
      '2.6': [0, 0],
      '2.7': [1, 0],
      '2.8': [1, 1],
      '5.6.1': [1, 0],
      '5.6.2': [0, 0],
      '5.6.3': [0, 0],
      '5.6.4': [1, 0],
      '5.6.5': [0, 0],
      '5.6.6': [0, 0],
      '5.6.7': [1, 0],
      '5.6.8': [1, 1],
    };

    it('gives every reason its own row: a record with several reasons is counted in each (Task 98)', async () => {
      const report = await asReader(() =>
        tdac().computeTdcVuAn(TDAC_PERIOD.from, TDAC_PERIOD.to, teamIds()),
      );
      const table = tableOf(report);
      expect(
        Object.fromEntries(
          VU_AN_REASON_ROWS.map((key) => [key, [table[key][1], table[key][2]]]),
        ),
      ).toEqual(VU_AN_BY_REASON);
      // C2 carries two reasons: team A suspended 3 records in the period but its reason rows add up to 4.
      const reasonRowsOfA = [1, 2, 3, 4, 5, 6, 7, 8]
        .map((i) => table[`2.${i}`][1])
        .reduce((x, y) => x + y, 0);
      expect(table['2'][1]).toBe(3);
      expect(reasonRowsOfA).toBe(4);
    });

    it('does not move any row that is not a reason row when the reasons are split (Task 98)', async () => {
      const report = await asReader(() =>
        tdac().computeTdcVuAn(TDAC_PERIOD.from, TDAC_PERIOD.to, teamIds()),
      );
      const nonReason = VU_AN_ROW_ORDER.filter(
        (key) => !VU_AN_REASON_ROWS.includes(key),
      );
      expect(pick(tableOf(report), nonReason)).toEqual(VU_AN_NON_REASON);
    });

    it('asked for the team nobody else was asked about, reports only that team (C9 alone: one suspension, one in the closing stock, and its reason)', async () => {
      const report = await asReader(() =>
        tdac().computeTdcVuAn(TDAC_PERIOD.from, TDAC_PERIOD.to, [fx.teams.c]),
      );
      const totals = Object.fromEntries(
        report.rows
          .filter((row) => row.total !== 0)
          .map((row) => [row.rowKey, row.total]),
      );
      // C9 has the one reason CHUA_XAC_DINH_BI_CAN, so since Task 98 its reason rows 2.1 and 5.6.1 carry it too.
      expect(totals).toEqual({ '2': 1, '2.1': 1, '5': 1, '5.6.1': 1 });
    });
  });

  describe('Báo cáo TĐC, Vụ việc (computeTdcVuViec)', () => {
    it('lists the rows in the same order, one value per asked team in the order asked', async () => {
      const report = await asReader(() =>
        tdac().computeTdcVuViec(TDAC_PERIOD.from, TDAC_PERIOD.to, teamIds()),
      );
      expect(report.rows.map((row) => row.rowKey)).toEqual(VU_VIEC_ROW_ORDER);
      expect(report.teamIds).toEqual(teamIds());
    });

    it('gives the stock, the suspensions, the restorations, the discontinuances and the closing stock by hand-derived numbers', async () => {
      const report = await asReader(() =>
        tdac().computeTdcVuViec(TDAC_PERIOD.from, TDAC_PERIOD.to, teamIds()),
      );
      const table = tableOf(report);
      const nonReason = VU_VIEC_ROW_ORDER.filter(
        (key) => !VU_VIEC_REASON_ROWS.includes(key),
      );
      expect(pick(table, nonReason)).toEqual(VU_VIEC_NON_REASON);
    });

    // Task 98: the same split for incidents (`lyDoTamDinhChiVuViec[]`). Worked out from the fixture:
    //  2.x  suspended in the period: I2 (A: YEU_CAU_TAI_LIEU_CHUA_CO + CAN_CU_KHAC), I3 (A: BAT_KHA_KHANG),
    //       I7 (B: CAN_CU_KHAC)
    //  5.6.x stock at the end: I1 (A: CHUA_CO_KET_QUA_GIAM_DINH), I2 (A, two reasons), I7 (B: CAN_CU_KHAC)
    // Reason order: 1 CHUA_CO_KET_QUA_GIAM_DINH, 2 CHUA_CO_KET_QUA_DINH_GIA, 3 CHUA_CO_KET_QUA_TUONG_TRO,
    // 4 YEU_CAU_TAI_LIEU_CHUA_CO, 5 BAT_KHA_KHANG, 6 CAN_CU_KHAC.
    const VU_VIEC_BY_REASON: Record<string, [a: number, b: number]> = {
      '2.1': [0, 0],
      '2.2': [0, 0],
      '2.3': [0, 0],
      '2.4': [1, 0],
      '2.5': [1, 0],
      '2.6': [1, 1],
      '5.6.1': [1, 0],
      '5.6.2': [0, 0],
      '5.6.3': [0, 0],
      '5.6.4': [1, 0],
      '5.6.5': [0, 0],
      '5.6.6': [1, 1],
    };

    it('gives every reason its own row: a record with several reasons is counted in each (Task 98)', async () => {
      const report = await asReader(() =>
        tdac().computeTdcVuViec(TDAC_PERIOD.from, TDAC_PERIOD.to, teamIds()),
      );
      const table = tableOf(report);
      expect(
        Object.fromEntries(
          VU_VIEC_REASON_ROWS.map((key) => [
            key,
            [table[key][1], table[key][2]],
          ]),
        ),
      ).toEqual(VU_VIEC_BY_REASON);
      // I2 carries two reasons: team A suspended 2 records in the period but its reason rows add up to 3.
      const reasonRowsOfA = [1, 2, 3, 4, 5, 6]
        .map((i) => table[`2.${i}`][1])
        .reduce((x, y) => x + y, 0);
      expect(table['2'][1]).toBe(2);
      expect(reasonRowsOfA).toBe(3);
    });

    it('does not count an incident that left suspension for TDC_HET_THOI_HIEU in the closing stock (I6), nor a record without history (I11)', async () => {
      const report = await asReader(() =>
        tdac().computeTdcVuViec(TDAC_PERIOD.from, TDAC_PERIOD.to, teamIds()),
      );
      // Closing stock is I1 + I2 + I7 = 3; I6 and I11 would make it 5.
      expect(tableOf(report)['5'].slice(1)).toEqual([2, 1]);
    });
  });

  describe('Phụ lục 1-6 (PhuLuc16Service)', () => {
    const list = (
      loai: number,
      extra: { fromDate?: string; toDate?: string; limit?: number } = {},
    ) =>
      asReader(() =>
        phuLuc().getForLoai(loai, { loai, unit: fx.unit, ...extra }),
      );

    // Phụ lục 1: incidents whose status is none of the excluded ones. The excluded list names TAM_DINH_CHI, the two
    // TDC_* statuses, DA_GIAI_QUYET, DA_CHUYEN_VU_AN, KHONG_KHOI_TO, CHUYEN_XPHC, DA_CHUYEN_DON_VI, DA_NHAP_VU_KHAC and
    // PHAN_LOAI_DAN_SU, so: I3 and I4 (PHUC_HOI_NGUON_TIN), I5 (DINH_CHI) and I9 (DANG_XAC_MINH) are listed; I8 is deleted.
    it('PL1 lists the incidents not suspended or closed: I3, I4, I5, I9', async () => {
      const result = await list(1);
      expect(result.total).toBe(4);
      expect(result.limited).toBe(false);
      expect(keysOf(result.data)).toEqual(['I3', 'I4', 'I5', 'I9']);
    });

    // Phụ lục 2 / 3: incidents in one of the three suspension statuses, split on the expiry date, or on the deadline
    // when there is no expiry date. EXPIRED = 31/12/2025, VALID = 31/12/2099, the report is read today.
    it('PL2 lists suspended incidents past their expiry: I1, I6 (TDC_HET_THOI_HIEU, 07/03/2026), I7 (no expiry, deadline past)', async () => {
      const result = await list(2);
      expect(result.total).toBe(3);
      expect(keysOf(result.data)).toEqual(['I1', 'I6', 'I7']);
    });

    it('PL3 lists suspended incidents still within their expiry: I2, I10 (team C: this report has no team filter), I11 (no history)', async () => {
      const result = await list(3);
      expect(result.total).toBe(3);
      expect(keysOf(result.data)).toEqual(['I10', 'I11', 'I2']);
    });

    it('PL4 lists the cases not suspended, discontinued, archived or concluded: C3, C4, C8', async () => {
      const result = await list(4);
      expect(result.total).toBe(3);
      expect(keysOf(result.data)).toEqual(['C3', 'C4', 'C8']);
    });

    it('PL5 lists suspended cases past their expiry: C1, C6 (no expiry, deadline past)', async () => {
      const result = await list(5);
      expect(result.total).toBe(2);
      expect(keysOf(result.data)).toEqual(['C1', 'C6']);
    });

    it('PL6 lists suspended cases still within their expiry: C2, C9 (team C), C10 (no history), C11', async () => {
      const result = await list(6);
      expect(result.total).toBe(4);
      expect(keysOf(result.data)).toEqual(['C10', 'C11', 'C2', 'C9']);
    });

    it('lists the live suspect of a case and not a deleted one or a witness (C1: two, C2: one)', async () => {
      const pl5 = await list(5);
      const pl6 = await list(6);
      const suspectsOf = (rows: unknown[], key: string) =>
        (rows as { id: string; subjects: unknown[] }[]).find(
          (row) => fx.keyOf(row.id) === key,
        )!.subjects.length;
      expect(suspectsOf(pl5.data, 'C1')).toBe(2);
      expect(suspectsOf(pl5.data, 'C6')).toBe(0);
      expect(suspectsOf(pl6.data, 'C2')).toBe(1);
    });

    it('narrows to the received-in-period window (created 01/02 - 31/03: only I9 and C8 qualify)', async () => {
      const window = { fromDate: '2026-02-01', toDate: '2026-03-31' };
      expect(keysOf((await list(1, window)).data)).toEqual(['I9']);
      expect(keysOf((await list(4, window)).data)).toEqual(['C8']);
      for (const loai of [2, 3, 5, 6]) {
        expect((await list(loai, window)).total).toBe(0);
      }
    });

    it('reports a capped list: PL1 with limit 2 has 4 in total, 2 rows and says it was limited', async () => {
      const result = await list(1, { limit: 2 });
      expect(result.total).toBe(4);
      expect(result.data).toHaveLength(2);
      expect(result.limited).toBe(true);
    });

    it('gives nothing for an appendix number that does not exist', async () => {
      expect(await list(7)).toEqual({ total: 0, data: [], limited: false });
    });
  });

  describe('Phụ lục 1-6 export (PhuLuc16ExportService)', () => {
    /** Exports one appendix as the controller does and reads the sheet back. */
    const exported = async (loai: number) => {
      const { data } = await asReader(() =>
        phuLuc().getForLoai(loai, { loai, unit: fx.unit }),
      );
      const stream = new PassThrough();
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      const res = Object.assign(stream, { setHeader: () => undefined });
      await new PhuLuc16ExportService().export(loai, data, res as never);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(Buffer.concat(chunks) as never);
      const sheet = workbook.worksheets[0];
      const text = (v: unknown) =>
        v === null || v === undefined
          ? ''
          : typeof v === 'object'
            ? JSON.stringify(v)
            : String(v as string | number);
      const rows: { stt: unknown; cells: string[] }[] = [];
      sheet.eachRow((row, number) => {
        // Data starts under the column-header row 7 and every data row carries the fixture's tag in column 3.
        if (number < 8 || !text(row.getCell(3).value).startsWith(fx.tag))
          return;
        rows.push({
          stt: row.getCell(1).value,
          cells: Array.from({ length: sheet.columnCount }, (_, i) =>
            text(row.getCell(i + 1).value),
          ),
        });
      });
      return { name: sheet.name, header: sheet.getRow(7), rows };
    };
    const strip = (value: string) => value.replace(`${fx.tag} `, '');

    // Incident sheets: STT, code, name, subject, place, type, received, status, note, then for PL2/PL3 the TĐC
    // columns: basis (the reason array as it is stored), decision number, decision date, expiry (or the deadline),
    // remedy, progress, result, note.
    it('PL1 sheet: four rows, in the order of the numbering, with the status as the code', async () => {
      const sheet = await exported(1);
      expect(sheet.name).toBe('PL1 — Vụ việc đang giải quyết');
      expect(sheet.rows.map((r) => r.stt)).toEqual([1, 2, 3, 4]);
      expect(
        sheet.rows
          .map((r) => [strip(r.cells[2]), r.cells[6], r.cells[7]])
          .sort(),
      ).toEqual([
        ['I3', '01/01/2026', 'PHUC_HOI_NGUON_TIN'],
        ['I4', '01/01/2026', 'PHUC_HOI_NGUON_TIN'],
        ['I5', '01/01/2026', 'DINH_CHI'],
        ['I9', '15/02/2026', 'DANG_XAC_MINH'],
      ]);
    });

    it('PL2 sheet: the suspension columns hold the stored reasons, decision number and date, and the expiry or else the deadline', async () => {
      const sheet = await exported(2);
      expect(sheet.name).toBe('PL2 — TĐC hết thời hiệu');
      expect(
        sheet.rows
          .map((r) => [strip(r.cells[2]), ...r.cells.slice(7, 13)])
          .sort(),
      ).toEqual([
        [
          'I1',
          'TAM_DINH_CHI',
          '',
          '["CHUA_CO_KET_QUA_GIAM_DINH"]',
          '20/QĐ-TĐC',
          '20/01/2026',
          '31/12/2025',
        ],
        [
          'I6',
          'TDC_HET_THOI_HIEU',
          '',
          '["BAT_KHA_KHANG"]',
          '',
          '05/01/2026',
          '07/03/2026',
        ],
        [
          'I7',
          'TAM_DINH_CHI',
          '',
          '["CAN_CU_KHAC"]',
          '',
          '18/03/2026',
          '31/12/2025',
        ],
      ]);
    });

    it('PL3 sheet: the same columns for the incidents still within their expiry', async () => {
      const sheet = await exported(3);
      expect(sheet.name).toBe('PL3 — TĐC còn thời hiệu');
      expect(
        sheet.rows
          .map((r) => [strip(r.cells[2]), ...r.cells.slice(7, 13)])
          .sort(),
      ).toEqual([
        [
          'I10',
          'TAM_DINH_CHI',
          '',
          '["CHUA_CO_KET_QUA_GIAM_DINH"]',
          '',
          '06/03/2026',
          '31/12/2099',
        ],
        ['I11', 'TAM_DINH_CHI', '', '[]', '', '20/01/2026', '31/12/2099'],
        [
          'I2',
          'TAM_DINH_CHI',
          '',
          '["YEU_CAU_TAI_LIEU_CHUA_CO","CAN_CU_KHAC"]',
          '',
          '05/03/2026',
          '31/12/2099',
        ],
      ]);
    });

    // Case sheets: STT, code (first 8 characters of the id), name, suspect, birth year, address, crime, class,
    // received, status, note, then for PL5/PL6 the TĐC columns as above.
    it('PL4 sheet: three cases with no suspect, so one row each', async () => {
      const sheet = await exported(4);
      expect(sheet.name).toBe('PL4 — Vụ án đang điều tra');
      expect(sheet.rows.map((r) => r.stt)).toEqual([1, 2, 3]);
      expect(
        sheet.rows
          .map((r) => [strip(r.cells[2]), r.cells[3], r.cells[8], r.cells[9]])
          .sort(),
      ).toEqual([
        ['C3', '', '01/01/2026', 'DANG_DIEU_TRA'],
        ['C4', '', '01/01/2026', 'DANG_DIEU_TRA'],
        ['C8', '', '15/02/2026', 'DANG_DIEU_TRA'],
      ]);
    });

    it('PL5 sheet: one row per live suspect, the number only on the first row of a case (C1: two rows, C6: one blank-suspect row)', async () => {
      const sheet = await exported(5);
      expect(sheet.name).toBe('PL5 — VA-TĐC hết thời hiệu');
      expect(sheet.rows).toHaveLength(3);
      expect(
        sheet.rows.map((r) => r.stt).filter((v) => v !== '' && v !== null),
      ).toEqual([1, 2]);
      expect(
        sheet.rows
          .map((r) => [
            strip(r.cells[2]),
            strip(r.cells[3]),
            ...r.cells.slice(9, 14),
          ])
          .sort(),
      ).toEqual([
        [
          'C1',
          'C1 suspect one',
          'TAM_DINH_CHI',
          '',
          '["CHUA_XAC_DINH_BI_CAN"]',
          '15/QĐ-TĐC',
          '15/01/2026',
        ],
        [
          'C1',
          'C1 suspect two',
          'TAM_DINH_CHI',
          '',
          '["CHUA_XAC_DINH_BI_CAN"]',
          '15/QĐ-TĐC',
          '15/01/2026',
        ],
        ['C6', '', 'TAM_DINH_CHI', '', '["BAT_KHA_KHANG"]', '', '18/03/2026'],
      ]);
      // The expiry column: C1 has 31/12/2025; C6 has none, so its deadline (31/12/2025) is shown.
      expect(sheet.rows.map((r) => r.cells[14])).toEqual([
        '31/12/2025',
        '31/12/2025',
        '31/12/2025',
      ]);
    });

    it('PL6 sheet: C2 lists its suspect (not its witness), C9, C10 and C11 have none', async () => {
      const sheet = await exported(6);
      expect(sheet.name).toBe('PL6 — VA-TĐC còn thời hiệu');
      expect(
        sheet.rows
          .map((r) => [
            strip(r.cells[2]),
            strip(r.cells[3]),
            ...r.cells.slice(9, 15),
          ])
          .sort(),
      ).toEqual([
        ['C10', '', 'TAM_DINH_CHI', '', '[]', '', '20/01/2026', '31/12/2099'],
        [
          'C11',
          '',
          'TAM_DINH_CHI',
          '',
          '["YEU_CAU_TAI_LIEU_CHUA_CO"]',
          '',
          '22/03/2026',
          '31/12/2099',
        ],
        [
          'C2',
          'C2 suspect one',
          'TAM_DINH_CHI',
          '',
          '["CHUA_CO_KET_QUA_GIAM_DINH","BAT_KHA_KHANG"]',
          '',
          '05/03/2026',
          '31/12/2099',
        ],
        [
          'C9',
          '',
          'TAM_DINH_CHI',
          '',
          '["CHUA_XAC_DINH_BI_CAN"]',
          '',
          '06/03/2026',
          '31/12/2099',
        ],
      ]);
    });
  });

  // AC-102, AC-119: taking a restoration back puts the incident, its status history and its columns exactly where they
  // were, so every report counts it as it did before. I2 (team A: suspended 05/03, in the stock at the end) is restored
  // with the real door and the restoration undone with the real door; the table with the restoration is hand-derived
  // (the restoration is in the period: rows 3, 3.1, 3.3 of team A go from 1 to 2), the table after the undo is the pinned one.
  describe('a restoration taken back (AC-119): the reports count as if it never happened', () => {
    const reason = 'nhập nhầm quyết định phục hồi';
    let door: StayRegisterService;
    let entryId: string;

    const vuViec = async () =>
      tableOf(
        await asReader(() =>
          tdac().computeTdcVuViec(TDAC_PERIOD.from, TDAC_PERIOD.to, teamIds()),
        ),
      );
    const entry = () =>
      scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });
    const actor = () => ({ id: fx.officerId, ipAddress: '10.0.0.7', userAgent: 'jest' });

    beforeAll(async () => {
      const { db } = scratch;
      const audit = new AuditService(db as never);
      await ownActiveDeadlineRules(scratch, fx.tag, { THOI_HAN_PHUC_HOI: 30 });
      door = new StayRegisterService(
        audit,
        new DeadlineRulesService(db as never, audit, {} as never),
        new RecordDeadlineWriter(db as never, {} as never),
      );
      // The entry of I2 as the legacy loader leaves it: ACTIVE, linked to the incident, the limitation far ahead.
      entryId = (
        await db.stayEntry.create({
          data: {
            code: `${fx.tag}-E-I2`,
            register: 'SUSPENSION',
            recordKind: 'INCIDENT',
            source: 'LEGACY',
            incidentId: fx.incidents.I2,
            everLinked: true,
            previousStatus: 'DANG_XAC_MINH',
            decisionNumber: `${fx.tag}/QĐ-TĐC`,
            decisionDate: new Date('2026-03-05T00:00:00.000Z'),
            assignedTeamId: fx.teams.a,
            limitationMode: 'MANUAL',
            limitationEndsOn: new Date('2099-12-31T00:00:00.000Z'),
          },
        })
      ).id;
    });

    afterAll(async () => {
      const { db } = scratch;
      await db.auditLog.deleteMany({
        where: { OR: [{ subjectId: entryId }, { subjectId: fx.incidents.I2 }] },
      });
      await db.stayEntry.deleteMany({ where: { id: entryId } });
      await dropOwnDeadlineRules(scratch, fx.tag);
    });

    it('restoring I2 moves the restoration rows of team A; undoing it gives back the pinned table, the stored columns and the history', async () => {
      const { db } = scratch;
      const incidentBefore = await db.incident.findUniqueOrThrow({
        where: { id: fx.incidents.I2 },
      });
      const historyBefore = await db.incidentStatusHistory.findMany({
        where: { incidentId: fx.incidents.I2 },
        orderBy: { createdAt: 'asc' },
      });
      const pinned = await vuViec();
      expect(pick(pinned, ['3', '3.1', '3.2', '3.3'])).toEqual({
        '3': VU_VIEC_NON_REASON['3'],
        '3.1': VU_VIEC_NON_REASON['3.1'],
        '3.2': VU_VIEC_NON_REASON['3.2'],
        '3.3': VU_VIEC_NON_REASON['3.3'],
      });

      const now = new Date();
      await db.$transaction((tx) =>
        door.restoreIncident(
          tx,
          {
            incidentId: fx.incidents.I2,
            entryId,
            restoreDecisionNumber: '28/QĐ-PH',
            restoreDecisionDate: new Date('2026-03-25T00:00:00.000Z'),
            restoreBasis: 'Đã có kết quả giám định',
            defaultTargetByInvestigator: true,
          },
          { id: fx.officerId },
          now,
        ),
      );
      // I2 was suspended and is restored inside the period: its restoration is a second one of team A in the period.
      const restored = await vuViec();
      expect(pick(restored, ['3', '3.1', '3.2', '3.3'])).toEqual({
        '3': ['Số ra QĐ phục hồi', 2, 1],
        '3.1': ['TĐC trong kỳ, phục hồi trong kỳ', 2, 0],
        '3.2': ['TĐC trước kỳ, phục hồi trong kỳ', 0, 1],
        '3.3': ['Tổng phục hồi (= Row 3)', 2, 1],
      });

      const ended = await entry();
      await db.$transaction((tx) =>
        door.undoIncidentEnding(
          tx,
          {
            incidentId: fx.incidents.I2,
            entryId,
            kind: 'RESTORE',
            reason,
            expectedEntryUpdatedAt: ended.updatedAt,
          },
          { id: fx.officerId },
          now,
        ),
      );

      // Every number of the report is the pinned one again, reason rows included.
      expect(await vuViec()).toEqual(pinned);
      // The incident is as the fixture made it (the stamp of its last edit aside), and its history has the same rows.
      const { updatedAt: _after, ...incidentAfter } =
        await db.incident.findUniqueOrThrow({ where: { id: fx.incidents.I2 } });
      const { updatedAt: _before, ...incidentWas } = incidentBefore;
      void _after;
      void _before;
      expect(incidentAfter).toEqual(incidentWas);
      expect(
        await db.incidentStatusHistory.findMany({
          where: { incidentId: fx.incidents.I2 },
          orderBy: { createdAt: 'asc' },
        }),
      ).toEqual(historyBefore);
      expect((await entry()).status).toBe('ACTIVE');
    });
  });
});
