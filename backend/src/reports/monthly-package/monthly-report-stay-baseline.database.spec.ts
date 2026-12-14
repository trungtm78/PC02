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
import {
  seedTdacBaseline,
  TDAC_PERIOD,
  type TdacBaseline,
} from '../tdac/__fixtures__/tdac-baseline.fixture';
import { MonthlyReportBuilderService } from './monthly-report-builder.service';
import type {
  MonthlyAppendixSnapshot,
  MonthlyReportIssue,
} from './monthly-report.rules';

/**
 * REGRESSION CONTRACT (SPEC AC-R01, as-is H15): what the monthly report package builder gives TODAY for March 2026 on
 * the fixed records of `../tdac/__fixtures__/tdac-baseline.fixture.ts` (read its table first): the six detail
 * appendices PL01-PL06 and the two summaries PL07 (incidents) and PL08 (cases). Pinned on a real PostgreSQL BEFORE the
 * suspension register changes anything.
 *
 * Every expected number was worked out by hand from the fixture and then compared with the code. Things worth
 * knowing, all pinned as they are:
 *
 *  - the package reads the status HISTORY and, for a record with none (C10, I11: the way the old-system loader leaves
 *    a suspended record), falls back to the status column when the record was last touched before the cutoff;
 *  - unlike the TĐC report it counts TDC_HET_THOI_HIEU as suspension (I6; its other TDC_ status is not seeded) and takes the FIRST
 *    reason of a record as "the" reason, raising PRIMARY_REASON_REQUIRED when a record does not have exactly one;
 *  - the PL08 reason list has no entry for YEU_CAU_TAI_LIEU_CHUA_CO (the PL07 list has it), so such a reason in a
 *    case falls on the last bucket, the one numbered 8 (C11 carries it; see the test labelled with Task 98);
 *  - a report for a past period with a team filter always carries HISTORICAL_TEAM_SCOPE_UNKNOWN on every appendix,
 *    because the package uses the CURRENT team of a record.
 *
 * The group ONLY GROUP ALLOWED TO CHANGE IN TASK 98 is kept in its own tests: the by-reason metrics and the
 * PRIMARY_REASON_REQUIRED issues. Every other number must stay what it is.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

/** Metric key -> value, for the metrics with a value above 0 (every other metric is 0). */
type Metrics = Record<string, number>;

// ── PL07 (incidents), worked out by hand ────────────────────────────────────
//  1    suspended at the start of the period (status at 28/02): I1, I4, I5, I6, I11 (I11 by its status column)  = 5
//  1.1  of those high-tech: I1; 1.2 paused (xacDinhVuViecTamDung): I1                                          = 1, 1
//  1.3  of those already past expiry at the start: I1 (31/12/2025), I4 (31/12/2025)                              = 2
//  2    suspended in the period (a TAM_DINH_CHI or TDC_* history row inside it): I2, I3, I6 (TDC_HET_THOI_HIEU), I7 = 4
//  3    restored in the period (ngayPhucHoiVV inside it): I3, I4                                                  = 2
//  3.3  = 3; 3.3.1 QUYET_DINH_KHOI_TO: I3; 3.3.4 DANG_XAC_MINH: I4
//  4    discontinued in the period with HET_THOI_HIEU: I5 (QD 25/03)                                           = 1
//  5    suspended at the end: I1, I2, I6, I7, I11 (I6 by TDC_HET_THOI_HIEU)                                      = 5
//  5.1  high-tech I1; 5.2 paused I1; 5.3 past expiry at the end: I1, I6 (07/03); 5.4 reviewed: I1;
//  5.5  meeting in the period: I1 (I7's was in February); 5.6 remedy DAM_BAO: I1 (I3 is no longer suspended)
const PL07_NON_REASON: Metrics = {
  '1': 5,
  '1.1': 1,
  '1.2': 1,
  '1.3': 2,
  '2': 4,
  '3': 2,
  '3.3': 2,
  '3.3.1': 1,
  '3.3.4': 1,
  '4': 1,
  '5': 5,
  '5.1': 1,
  '5.2': 1,
  '5.3': 2,
  '5.4': 1,
  '5.5': 1,
  '5.6': 1,
};
// By reason, same cohorts, FIRST reason of the record: row 2 -> 2.n, row 5 -> 5.7 and 5.7.n, n = position in the list
// GIAM_DINH 1, DINH_GIA 2, TUONG_TRO 3, TAI_LIEU 4, BAT_KHA_KHANG 5, CAN_CU_KHAC 6.
//  2.x  I2 first reason TAI_LIEU (2.4); I3 BAT_KHA_KHANG and I6 BAT_KHA_KHANG (2.5 = 2); I7 CAN_CU_KHAC (2.6)
//  5.7  the 5 at the end; 5.7.1 I1 GIAM_DINH; 5.7.4 I2 TAI_LIEU; 5.7.5 I6; 5.7.6 I7 (I11 has no reason: no bucket)
const PL07_REASON: Metrics = {
  '2.4': 1,
  '2.5': 2,
  '2.6': 1,
  '5.7': 5,
  '5.7.1': 1,
  '5.7.4': 1,
  '5.7.5': 1,
  '5.7.6': 1,
};

// ── PL08 (cases), worked out by hand. `.case` counts cases, `.subject` their live suspects (C1 has two, C2 one, the
// others none; the deleted suspect of C1 and the witness of C2 are not counted) ──────────────────────────────────
//  1    suspended at the start: C1, C4, C5, C10                                                               = 4 cases, 2 suspects
//  1.1  high-tech: C1; 1.2 past expiry at the start: C1, C4                                                  = 1 / 2 cases
//  2    suspended in the period: C2, C3, C6, C11                                                             = 4 cases, 1 suspect (C2)
//  3    restored in the period: C3, C4 (3.3 the same; 3.3.1 C3 KET_LUAN_DE_NGHI_TRUY_TO; 3.3.2 C4 DINH_CHI_DIEU_TRA)
//  4    discontinued with expiry before the decision: C5 (expiry 20/03, decision 25/03)                        = 1
//  5    suspended at the end: C1, C2, C6, C10, C11                                                           = 5 cases, 3 suspects
//  5.1 high-tech C1; 5.2 past expiry C1; 5.3 reviewed C1; 5.4 meeting in the period C1; 5.5 remedy DAM_BAO C1 = 1 case, 2 suspects each
const PL08_NON_REASON: Metrics = {
  '1.case': 4,
  '1.subject': 2,
  '1.1.case': 1,
  '1.1.subject': 2,
  '1.2.case': 2,
  '1.2.subject': 2,
  '2.case': 4,
  '2.subject': 1,
  '3.case': 2,
  '3.3.case': 2,
  '3.3.1.case': 1,
  '3.3.2.case': 1,
  '4.case': 1,
  '5.case': 5,
  '5.subject': 3,
  '5.1.case': 1,
  '5.1.subject': 2,
  '5.2.case': 1,
  '5.2.subject': 2,
  '5.3.case': 1,
  '5.3.subject': 2,
  '5.4.case': 1,
  '5.4.subject': 2,
  '5.5.case': 1,
  '5.5.subject': 2,
};
// By reason, FIRST reason of the record, list: CHUA_XAC_DINH_BI_CAN 1, KHONG_BIET 2, BENH_TAM_THAN 3, GIAM_DINH 4,
// DINH_GIA 5, TUONG_TRO 6, BAT_KHA_KHANG 7, KHAC 8 (no YEU_CAU_TAI_LIEU_CHUA_CO).
//  2.3 C3; 2.4 C2 (first of its two reasons, 1 suspect); 2.7 C6; 2.8 C11 (YEU_CAU_TAI_LIEU_CHUA_CO: not in the list, so
//  the last bucket);   5.6 the 5 at the end (3 suspects)
//  5.6.1 C1 (2 suspects); 5.6.4 C2 (1 suspect); 5.6.7 C6; 5.6.8 C11;   C10 has no reason: no bucket
const PL08_REASON: Metrics = {
  '2.3.case': 1,
  '2.4.case': 1,
  '2.4.subject': 1,
  '2.7.case': 1,
  '2.8.case': 1,
  '5.6.case': 5,
  '5.6.subject': 3,
  '5.6.1.case': 1,
  '5.6.1.subject': 2,
  '5.6.4.case': 1,
  '5.6.4.subject': 1,
  '5.6.7.case': 1,
  '5.6.8.case': 1,
};
const isReasonMetric = (code: string, key: string) =>
  code === 'PL07'
    ? /^(2\.\d+|5\.7(\.\d+)?)$/.test(key)
    : /^(2\.\d+\.(case|subject)|5\.6(\.\d+)?\.(case|subject))$/.test(key);

run('Monthly report package baseline, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let fx: TdacBaseline;
  let access: CaseGraphAccessService;
  let appendices: MonthlyAppendixSnapshot[];
  let contributions: {
    appendix: string;
    metricKey: string;
    entityId: string;
  }[];

  const build = (teamIds: string[]) =>
    access.run(fx.actorId, () =>
      new MonthlyReportBuilderService(access.wrap()).build({
        periodStart: TDAC_PERIOD.from.toISOString(),
        periodEnd: TDAC_PERIOD.to.toISOString(),
        unitName: 'baseline',
        teamIds,
      }),
    );
  const appendix = (code: string) =>
    appendices.find((item) => item.code === code)!;
  /** Names the fixture record inside an issue code (`...:<record id>...` -> `...:C1...`). */
  const label = (code: string) =>
    code.replace(/c[a-z0-9]{24}/g, (id) => fx.keyOf(id) ?? id);
  const issueCodes = (issues: MonthlyReportIssue[] | undefined) =>
    (issues ?? []).map((issue) => label(issue.code)).sort();
  const nonZero = (code: string) =>
    Object.fromEntries(
      appendix(code)
        .metrics.filter((metric) => metric.value > 0)
        .map((metric) => [metric.key, metric.value]),
    );
  const only = (metrics: Metrics, reason: boolean, code: string) =>
    Object.fromEntries(
      Object.entries(metrics).filter(
        ([key]) => isReasonMetric(code, key) === reason,
      ),
    );
  /** metric key -> issue codes, for the metrics that carry any. */
  const issuesByMetric = (code: string, reason: boolean) =>
    Object.fromEntries(
      appendix(code)
        .metrics.map((metric): [string, string[]] => [
          metric.key,
          issueCodes(metric.issues).filter(
            (issue) => issue.startsWith('PRIMARY_REASON_REQUIRED') === reason,
          ),
        ])
        .filter(([, codes]) => codes.length > 0),
    );
  const rowsOf = (code: string) =>
    Object.fromEntries(
      appendix(code).rows.map((row): [string, string[]] => [
        fx.keyOf(row.recordId) ?? row.recordId,
        issueCodes(row.issues),
      ]),
    );

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    fx = await seedTdacBaseline(scratch);
    access = new CaseGraphAccessService(scratch.db as never);
    const built = await build([fx.teams.a, fx.teams.b]);
    appendices = built.snapshot.appendices;
    contributions = built.contributions;
  });

  afterAll(async () => {
    await fx?.drop();
    await scratch?.close();
  });

  it('builds the eight appendices in order, for the asked period', () => {
    expect(appendices.map((item) => [item.code, item.kind])).toEqual([
      ['PL01', 'DETAIL'],
      ['PL02', 'DETAIL'],
      ['PL03', 'DETAIL'],
      ['PL04', 'DETAIL'],
      ['PL05', 'DETAIL'],
      ['PL06', 'DETAIL'],
      ['PL07', 'SUMMARY'],
      ['PL08', 'SUMMARY'],
    ]);
  });

  describe('detail appendices PL01-PL06', () => {
    // Status at the end of the period, from the history (C10 and I11 have none: their status column, as they were last
    // touched before the cutoff). PL01/PL04: not in a "closed" status; PL02/PL05: suspended and past expiry at the end;
    // PL03/PL06: suspended and not (a missing expiry counts as not past).
    // Closed for incidents: the three TDC_* statuses, DA_GIAI_QUYET, DA_CHUYEN_VU_AN, KHONG_KHOI_TO, CHUYEN_XPHC,
    // DA_CHUYEN_DON_VI, DA_NHAP_VU_KHAC, PHAN_LOAI_DAN_SU, DINH_CHI; for cases: TAM_DINH_CHI, DINH_CHI, DA_LUU_TRU,
    // DA_KET_LUAN.
    it('lists the incidents: PL01 I3, I4, I9; PL02 I1, I6; PL03 I2, I7, I11 (I8 deleted, I10 in team C)', () => {
      expect(Object.keys(rowsOf('PL01')).sort()).toEqual(['I3', 'I4', 'I9']);
      expect(Object.keys(rowsOf('PL02')).sort()).toEqual(['I1', 'I6']);
      expect(Object.keys(rowsOf('PL03')).sort()).toEqual(['I11', 'I2', 'I7']);
    });

    it('lists the cases: PL04 C3, C4, C8; PL05 C1; PL06 C2, C6, C10, C11 (C7 deleted, C9 in team C, C5 discontinued)', () => {
      expect(Object.keys(rowsOf('PL04')).sort()).toEqual(['C3', 'C4', 'C8']);
      expect(Object.keys(rowsOf('PL05')).sort()).toEqual(['C1']);
      expect(Object.keys(rowsOf('PL06')).sort()).toEqual([
        'C10',
        'C11',
        'C2',
        'C6',
      ]);
    });

    it('flags a record changed after the period (I2) and a suspended record with no expiry date (I7, C6), nothing else', () => {
      expect(rowsOf('PL01')).toEqual({ I3: [], I4: [], I9: [] });
      expect(rowsOf('PL02')).toEqual({ I1: [], I6: [] });
      expect(rowsOf('PL03')).toEqual({
        I2: ['HISTORICAL_VALUE_UNKNOWN'],
        I7: ['STATUTORY_EXPIRY_REQUIRED:I7'],
        I11: [],
      });
      expect(rowsOf('PL04')).toEqual({ C3: [], C4: [], C8: [] });
      expect(rowsOf('PL05')).toEqual({ C1: [] });
      expect(rowsOf('PL06')).toEqual({
        C2: [],
        C6: ['STATUTORY_EXPIRY_REQUIRED:C6'],
        C10: [],
        C11: [],
      });
    });

    it('carries the suspension columns: decision number and date, expiry and, for cases, the live suspects', () => {
      const cells = (code: string, key: string, names: string[]) => {
        const row = appendix(code).rows.find(
          (item) => fx.keyOf(item.recordId) === key,
        )!;
        return Object.fromEntries(names.map((name) => [name, row.cells[name]]));
      };
      expect(cells('PL02', 'I1', ['suspensionDecision', 'expiryDate'])).toEqual(
        {
          suspensionDecision: '20/QĐ-TĐC - 20/1/2026',
          expiryDate: '31/12/2025',
        },
      );
      expect(cells('PL02', 'I6', ['suspensionDecision', 'expiryDate'])).toEqual(
        {
          suspensionDecision: '5/1/2026',
          expiryDate: '7/3/2026',
        },
      );
      expect(cells('PL03', 'I2', ['suspensionDecision', 'expiryDate'])).toEqual(
        {
          suspensionDecision: '5/3/2026',
          expiryDate: '31/12/2099',
        },
      );
      expect(cells('PL03', 'I7', ['suspensionDecision', 'expiryDate'])).toEqual(
        {
          suspensionDecision: '18/3/2026',
          expiryDate: '',
        },
      );
      expect(
        cells('PL03', 'I11', ['suspensionDecision', 'expiryDate']),
      ).toEqual({
        suspensionDecision: '20/1/2026',
        expiryDate: '31/12/2099',
      });
      expect(
        cells('PL05', 'C1', [
          'suspensionDecision',
          'expiryDate',
          'subjectName',
        ]),
      ).toEqual({
        suspensionDecision: '15/QĐ-TĐC - 15/1/2026',
        expiryDate: '31/12/2025',
        subjectName: `${fx.tag} C1 suspect one; ${fx.tag} C1 suspect two`,
      });
      expect(
        cells('PL06', 'C2', [
          'suspensionDecision',
          'expiryDate',
          'subjectName',
        ]),
      ).toEqual({
        suspensionDecision: '5/3/2026',
        expiryDate: '31/12/2099',
        subjectName: `${fx.tag} C2 suspect one`,
      });
      expect(cells('PL06', 'C6', ['suspensionDecision', 'expiryDate'])).toEqual(
        {
          suspensionDecision: '18/3/2026',
          expiryDate: '',
        },
      );
      expect(
        cells('PL06', 'C10', ['suspensionDecision', 'expiryDate']),
      ).toEqual({
        suspensionDecision: '20/1/2026',
        expiryDate: '31/12/2099',
      });
      expect(
        cells('PL06', 'C11', ['suspensionDecision', 'expiryDate']),
      ).toEqual({
        suspensionDecision: '22/3/2026',
        expiryDate: '31/12/2099',
      });
    });
  });

  describe('summary appendices PL07 and PL08', () => {
    it('PL07: every metric that is not by reason', () => {
      expect(only(nonZero('PL07'), false, 'PL07')).toEqual(PL07_NON_REASON);
    });

    it('PL08: every metric that is not by reason', () => {
      expect(only(nonZero('PL08'), false, 'PL08')).toEqual(PL08_NON_REASON);
    });

    // ONLY GROUP ALLOWED TO CHANGE IN TASK 98 (SPEC AC-R01): the by-reason metrics. Here the reason is the FIRST value
    // of the array, whatever the number of values (so I2 and C2, with two reasons, are counted once, under their first).
    it('ONLY GROUP ALLOWED TO CHANGE IN TASK 98, PL07: the by-reason metrics count the first reason of each record', () => {
      expect(only(nonZero('PL07'), true, 'PL07')).toEqual(PL07_REASON);
    });

    it('ONLY GROUP ALLOWED TO CHANGE IN TASK 98, PL08: the by-reason metrics count the first reason of each record', () => {
      expect(only(nonZero('PL08'), true, 'PL08')).toEqual(PL08_REASON);
    });

    it('the totals the metrics report are the contributions behind them (every metric lists as many contributions as its value)', () => {
      for (const code of ['PL07', 'PL08']) {
        for (const metric of appendix(code).metrics) {
          expect(metric.contributionIds).toHaveLength(metric.value);
        }
      }
      const behind = (code: string, key: string) =>
        contributions.filter(
          (item) => item.appendix === code && item.metricKey === key,
        ).length;
      expect(behind('PL07', '5')).toBe(5);
      expect(behind('PL08', '5.case')).toBe(5);
      expect(behind('PL08', '5.subject')).toBe(3);
    });

    it('PL07 issues, not about reasons: I2 changed after the period and I7 without an expiry date, both on the closing stock', () => {
      expect(issuesByMetric('PL07', false)).toEqual({
        '5': ['HISTORICAL_VALUE_UNKNOWN:I2', 'STATUTORY_EXPIRY_REQUIRED:I7'],
      });
    });

    it('PL08 issues, not about reasons: C6 without an expiry date, on the closing stock (cases and suspects)', () => {
      expect(issuesByMetric('PL08', false)).toEqual({
        '5.case': ['STATUTORY_EXPIRY_REQUIRED:C6'],
        '5.subject': ['STATUTORY_EXPIRY_REQUIRED:C6'],
      });
    });

    // ONLY GROUP ALLOWED TO CHANGE IN TASK 98: a record that does not have exactly one reason raises
    // PRIMARY_REASON_REQUIRED (I2 and C2 have two, I11 and C10 have none).
    it('ONLY GROUP ALLOWED TO CHANGE IN TASK 98: PRIMARY_REASON_REQUIRED on records with two reasons or none', () => {
      expect(issuesByMetric('PL07', true)).toEqual({
        '2': ['PRIMARY_REASON_REQUIRED:I2:2'],
        '5.7': [
          'PRIMARY_REASON_REQUIRED:I11:5.7',
          'PRIMARY_REASON_REQUIRED:I2:5.7',
        ],
      });
      expect(issuesByMetric('PL08', true)).toEqual({
        '2.case': ['PRIMARY_REASON_REQUIRED:C2:2'],
        '2.subject': ['PRIMARY_REASON_REQUIRED:C2:2'],
        '5.6.case': [
          'PRIMARY_REASON_REQUIRED:C10:5.6',
          'PRIMARY_REASON_REQUIRED:C2:5.6',
        ],
        '5.6.subject': [
          'PRIMARY_REASON_REQUIRED:C10:5.6',
          'PRIMARY_REASON_REQUIRED:C2:5.6',
        ],
      });
    });

    // ONLY GROUP ALLOWED TO CHANGE IN TASK 98: PL08 has no bucket for YEU_CAU_TAI_LIEU_CHUA_CO (the PL07 list has one,
    // as 2.4 / 5.7.4: see I2). C11 is a case with that single reason; today it is counted under the LAST bucket, 8, the
    // one that is named for no reason of the cases enum, both when it is suspended in the period (2.8) and at the end
    // (5.6.8). It raises no PRIMARY_REASON_REQUIRED (it has exactly one reason).
    it('ONLY GROUP ALLOWED TO CHANGE IN TASK 98: a case whose reason PL08 does not list (C11) is counted in the last bucket', () => {
      const keysFor = (metricKey: string) =>
        contributions
          .filter(
            (item) => item.appendix === 'PL08' && item.metricKey === metricKey,
          )
          .map((item) => fx.keyOf(item.entityId))
          .sort();
      expect(keysFor('2.8.case')).toEqual(['C11']);
      expect(keysFor('5.6.8.case')).toEqual(['C11']);
      expect(nonZero('PL08')['2.8.subject']).toBeUndefined();
      expect(issuesByMetric('PL08', true)['2.8.case']).toBeUndefined();
      expect(issuesByMetric('PL08', true)['5.6.8.case']).toBeUndefined();
      // The same reason on an incident has its own bucket: I2 is counted at 2.4 and 5.7.4 of PL07.
      expect(nonZero('PL07')['2.4']).toBe(1);
      expect(nonZero('PL07')['5.7.4']).toBe(1);
    });

    it('marks every appendix of a past period built for a team filter as using the current team of a record', () => {
      for (const item of appendices) {
        expect(issueCodes(item.issues)).toEqual([
          `HISTORICAL_TEAM_SCOPE_UNKNOWN:${item.code}`,
        ]);
      }
    });
  });

  describe('for one team only', () => {
    // Team B holds I4, I5, I7 and C4, C5, C6 (the fixture table).
    it('PL07 for team B: stock at start I4, I5; suspended I7; restored I4; discontinued I5; stock at end I7', async () => {
      const built = await build([fx.teams.b]);
      const summary = built.snapshot.appendices.find((a) => a.code === 'PL07')!;
      const values = Object.fromEntries(
        summary.metrics
          .filter((metric) => ['1', '2', '3', '4', '5'].includes(metric.key))
          .map((metric) => [metric.key, metric.value]),
      );
      expect(values).toEqual({ '1': 2, '2': 1, '3': 1, '4': 1, '5': 1 });
    });

    it('PL08 for team B: stock at start C4, C5; suspended C6; restored C4; discontinued C5; stock at end C6', async () => {
      const built = await build([fx.teams.b]);
      const summary = built.snapshot.appendices.find((a) => a.code === 'PL08')!;
      const values = Object.fromEntries(
        summary.metrics
          .filter((metric) =>
            ['1.case', '2.case', '3.case', '4.case', '5.case'].includes(
              metric.key,
            ),
          )
          .map((metric) => [metric.key, metric.value]),
      );
      expect(values).toEqual({
        '1.case': 2,
        '2.case': 1,
        '3.case': 1,
        '4.case': 1,
        '5.case': 1,
      });
    });
  });

  // AC-102, AC-119: a restoration taken back leaves the package as it was. I2 (suspended 05/03) is restored inside the
  // period with the real door and the restoration undone with the real door; the package with the restoration counts
  // one more restoration (PL07 rows 3 and 3.3 go from 2 to 3, by the hand-derived rule "ngayPhucHoiVV inside the
  // period"), the package after the undo is the one built before, metric by metric and row by row.
  describe('a restoration taken back (AC-119): the package counts as if it never happened', () => {
    let door: StayRegisterService;
    let entryId: string;
    const shapeOf = (list: MonthlyAppendixSnapshot[]) =>
      list.map((item) => ({
        code: item.code,
        metrics: item.metrics.map((metric) => [metric.key, metric.value]),
        rows: item.rows.map((row) => row.recordId).sort(),
      }));

    beforeAll(async () => {
      const { db } = scratch;
      const audit = new AuditService(db as never);
      await ownActiveDeadlineRules(scratch, fx.tag, { THOI_HAN_PHUC_HOI: 30 });
      door = new StayRegisterService(
        audit,
        new DeadlineRulesService(db as never, audit, {} as never),
        new RecordDeadlineWriter(db as never, {} as never),
      );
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

    it('counts one more restoration while I2 is restored, and the same package as before once it is taken back', async () => {
      const { db } = scratch;
      const before = shapeOf(appendices);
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
      const restored = (await build([fx.teams.a, fx.teams.b])).snapshot
        .appendices;
      const restoredPl07 = Object.fromEntries(
        restored
          .find((item) => item.code === 'PL07')!
          .metrics.filter((metric) => ['3', '3.3'].includes(metric.key))
          .map((metric) => [metric.key, metric.value]),
      );
      expect(restoredPl07).toEqual({ '3': 3, '3.3': 3 });
      expect(shapeOf(restored)).not.toEqual(before);

      const ended = await db.stayEntry.findUniqueOrThrow({
        where: { id: entryId },
      });
      await db.$transaction((tx) =>
        door.undoIncidentEnding(
          tx,
          {
            incidentId: fx.incidents.I2,
            entryId,
            kind: 'RESTORE',
            reason: 'nhập nhầm quyết định phục hồi',
            expectedEntryUpdatedAt: ended.updatedAt,
          },
          { id: fx.officerId },
          now,
        ),
      );

      const after = (await build([fx.teams.a, fx.teams.b])).snapshot
        .appendices;
      expect(shapeOf(after)).toEqual(before);
    });
  });
});
