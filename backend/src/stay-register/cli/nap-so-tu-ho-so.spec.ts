import {
  BACKFILL_KIND,
  BACKFILL_KINDS,
  type BackfillPlan,
} from '../stay-backfill';
import { formatPlanReport, parseArgs, remoteHostOf } from './nap-so-tu-ho-so';

describe('nap-so-tu-ho-so: argument reading', () => {
  it('is a dry run by default and writes only with --that', () => {
    expect(parseArgs([]).apply).toBe(false);
    expect(parseArgs(['--that']).apply).toBe(true);
  });

  it('reads the actor, the batch to undo and the confirmation number', () => {
    expect(
      parseArgs([
        '--that',
        '--nguoi-thuc-hien',
        'admin',
        '--hoan-tac',
        'batch-1',
        '--xac-nhan',
        '12',
      ]),
    ).toEqual({
      apply: true,
      actorUsername: 'admin',
      undoBatchId: 'batch-1',
      confirmed: 12,
      allowRemoteDatabase: false,
    });
  });

  it('ignores a confirmation that is not a whole number, so it cannot confirm anything', () => {
    expect(parseArgs(['--xac-nhan', 'abc']).confirmed).toBeNull();
    expect(parseArgs(['--xac-nhan', '-3']).confirmed).toBeNull();
    expect(parseArgs(['--xac-nhan', '1.5']).confirmed).toBeNull();
    expect(parseArgs(['--xac-nhan']).confirmed).toBeNull();
  });

  it('does not take the next flag as the value of the one before it', () => {
    const options = parseArgs(['--nguoi-thuc-hien', '--that']);
    expect(options.actorUsername).toBeNull();
    expect(options.apply).toBe(true);
  });

  it('allows a remote database only with the explicit flag', () => {
    expect(parseArgs([]).allowRemoteDatabase).toBe(false);
    expect(parseArgs(['--cho-phep-may-chu-tu-xa']).allowRemoteDatabase).toBe(
      true,
    );
  });
});

describe('nap-so-tu-ho-so: remote host check', () => {
  it.each([
    ['postgresql://u:p@127.0.0.1:5433/db'],
    ['postgresql://u:p@localhost:5432/db'],
    ['postgresql://u:p@[::1]:5432/db'],
  ])('treats %s as this machine', (url) => {
    expect(remoteHostOf(url)).toBeNull();
  });

  it('names the host when it is another machine', () => {
    expect(remoteHostOf('postgresql://u:p@db.example.com:5432/x')).toBe(
      'db.example.com',
    );
  });

  it('treats an unreadable connection string as remote, never as local', () => {
    expect(remoteHostOf('not a url')).toBe('not a url');
  });

  it('has nothing to say when there is no connection string', () => {
    expect(remoteHostOf(null)).toBeNull();
    expect(remoteHostOf(undefined)).toBeNull();
  });
});

describe('nap-so-tu-ho-so: dry-run report', () => {
  const summary = (
    kind: (typeof BACKFILL_KINDS)[number],
    toCreate: number,
  ) => ({
    kind,
    toCreate,
    missingDecisionNumber: 1,
    missingDecisionDate: 2,
    missingClassification: 3,
    withoutPreviousStatus: 4,
    withoutTeam: 5,
  });
  const plan = {
    total: 7,
    kinds: [
      summary(BACKFILL_KIND.INCIDENT_SUSPENSION, 3),
      summary(BACKFILL_KIND.CASE_SUSPENSION, 2),
      summary(BACKFILL_KIND.CASE_DISCONTINUATION, 2),
    ],
    withoutLimitation: { n: 5, m: 7 },
    sample: [],
    diverging: [],
  } as unknown as BackfillPlan;

  it('states the total, the count by kind, what the records lack and the entries without a limitation', () => {
    const report = formatPlanReport(plan).join('\n');
    expect(report).toContain('Bản ghi sẽ tạo: 7');
    expect(report).toContain(': 3');
    expect(report).toContain('thiếu số QĐ 1');
    expect(report).toContain('thiếu ngày QĐ 2');
    expect(report).toContain('thiếu phân loại 3');
    expect(report).toContain('5/7 bản ghi nạp chưa có thời hiệu');
  });

  it('has one line by kind for every kind, so a new kind cannot go unreported', () => {
    const lines = formatPlanReport(plan);
    for (const kind of BACKFILL_KINDS) {
      expect(plan.kinds.some((k) => k.kind === kind)).toBe(true);
    }
    expect(lines.filter((l) => l.includes('thiếu số QĐ'))).toHaveLength(
      BACKFILL_KINDS.length,
    );
  });
});

describe('nap-so-tu-ho-so: entries that diverge from their record (AC-117)', () => {
  const diverging = {
    entryId: 'e1',
    code: 'TDC-2026-00007',
    register: 'SUSPENSION',
    recordKind: 'INCIDENT',
    recordId: 'r1',
    recordCode: 'VV-1',
    recordName: 'A record',
    recordStatus: 'DANG_XAC_MINH',
    expectedStatus: 'TAM_DINH_CHI',
  };
  const report = (list: unknown[]) =>
    formatPlanReport({
      total: 0,
      kinds: BACKFILL_KINDS.map((kind) => ({
        kind,
        toCreate: 0,
        missingDecisionNumber: 0,
        missingDecisionDate: 0,
        missingClassification: 0,
        withoutPreviousStatus: 0,
        withoutTeam: 0,
      })),
      withoutLimitation: { n: 0, m: 0 },
      sample: [],
      diverging: list,
    } as unknown as BackfillPlan);

  it('counts them and names the entry, the record, the status it is in and the status the register needs', () => {
    const lines = report([diverging]);
    expect(lines).toContain(
      'Lệch với hồ sơ gốc: 1 bản ghi đang hiệu lực mà hồ sơ không còn ở trạng thái của sổ (KHÔNG tự đóng).',
    );
    const row = lines.find((line) => line.includes('TDC-2026-00007'))!;
    expect(row).toContain('VV-1');
    expect(row).toContain('DANG_XAC_MINH');
    expect(row).toContain('TAM_DINH_CHI');
    expect(lines.some((line) => line.includes('Đóng do đối soát'))).toBe(true);
  });

  it('says zero when nothing diverges, and then does not tell what to do about it', () => {
    const lines = report([]);
    expect(lines.some((line) => line.startsWith('Lệch với hồ sơ gốc: 0'))).toBe(
      true,
    );
    expect(lines.some((line) => line.includes('Đóng do đối soát'))).toBe(false);
  });
});
