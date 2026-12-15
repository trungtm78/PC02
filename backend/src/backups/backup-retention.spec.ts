import { localRunsToPrune, type RetainableRun } from './backup-retention';

const day = 24 * 60 * 60 * 1000;
const now = new Date('2026-12-31T03:00:00Z');
const daily = (
  id: string,
  daysAgo: number,
  extra: Partial<RetainableRun> = {},
): RetainableRun => ({
  id,
  kind: 'DAILY',
  status: 'SUCCEEDED',
  startedAt: new Date(now.getTime() - daysAgo * day),
  localPrunedAt: null,
  ...extra,
});

describe('localRunsToPrune', () => {
  it('keeps the seven newest daily runs', () => {
    const runs = Array.from({ length: 7 }, (_, i) => daily(`d${i}`, i));
    expect(localRunsToPrune(runs, now)).toEqual([]);
  });

  it('keeps the first daily run of each of the last four weeks and prunes the rest', () => {
    // one run a day for 40 days: the 7 newest stay, then only the first run (Monday) of each week inside 28 days.
    const runs = Array.from({ length: 40 }, (_, i) => daily(`d${i}`, i));
    const pruned = new Set(localRunsToPrune(runs, now));
    for (let i = 0; i < 7; i += 1) expect(pruned.has(`d${i}`)).toBe(false);
    const kept = runs.filter((r) => !pruned.has(r.id)).map((r) => r.id);
    // 2026-12-31 is a Thursday (VN). Mondays inside 28 days: 28/12 (3 days ago, already among the 7), 21/12 (10), 14/12 (17), 7/12 (24).
    expect(kept).toEqual([
      'd0',
      'd1',
      'd2',
      'd3',
      'd4',
      'd5',
      'd6',
      'd10',
      'd17',
      'd24',
    ]);
    expect(pruned.has('d31')).toBe(true);
    expect(pruned.has('d39')).toBe(true);
  });

  it('keeps manual runs for 30 days', () => {
    const runs = [
      daily('d0', 0),
      { ...daily('m29', 29), kind: 'MANUAL' as const },
      { ...daily('m31', 31), kind: 'MANUAL' as const },
    ];
    expect(localRunsToPrune(runs, now)).toEqual(['m31']);
  });

  it('never prunes the newest successful run, however old', () => {
    const runs = [daily('old', 400), daily('failed', 1, { status: 'FAILED' })];
    expect(localRunsToPrune(runs, now)).toEqual([]);
  });

  it('ignores runs that are not successful or already pruned', () => {
    const runs = [
      ...Array.from({ length: 8 }, (_, i) => daily(`d${i}`, i)),
      daily('gone', 100, { localPrunedAt: new Date() }),
      daily('running', 100, { status: 'RUNNING' }),
    ];
    const pruned = localRunsToPrune(runs, now);
    expect(pruned).not.toContain('gone');
    expect(pruned).not.toContain('running');
  });
});
