import {
  decideNotice,
  evaluateBackupHealth,
  type BackupHealthInput,
} from './backup-alerts';

const hour = 60 * 60 * 1000;
const now = new Date('2026-12-10T02:00:00Z');
const healthy: BackupHealthInput = {
  now,
  firstSucceededAt: new Date(now.getTime() - 30 * 24 * hour),
  lastSucceededAt: new Date(now.getTime() - 10 * hour),
  lastFinishedRunStatus: 'SUCCEEDED',
  lastDrill: {
    status: 'PASSED',
    finishedAt: new Date(now.getTime() - 3 * 24 * hour),
  },
  lastPassedDrillAt: new Date(now.getTime() - 3 * 24 * hour),
  diskFreeRatio: 0.7,
};

describe('evaluateBackupHealth', () => {
  it('is quiet when everything is fresh', () => {
    expect(evaluateBackupHealth(healthy)).toEqual([]);
  });

  it('flags no backup in 26 hours, and no backup at all', () => {
    expect(
      evaluateBackupHealth({
        ...healthy,
        lastSucceededAt: new Date(now.getTime() - 27 * hour),
      }),
    ).toContain('NO_RECENT_BACKUP');
    expect(
      evaluateBackupHealth({
        ...healthy,
        lastSucceededAt: null,
        firstSucceededAt: null,
      }),
    ).toContain('NO_RECENT_BACKUP');
    expect(
      evaluateBackupHealth({
        ...healthy,
        lastSucceededAt: new Date(now.getTime() - 25 * hour),
      }),
    ).not.toContain('NO_RECENT_BACKUP');
  });

  it('flags a failed last run, a failed drill and low disk', () => {
    expect(
      evaluateBackupHealth({ ...healthy, lastFinishedRunStatus: 'FAILED' }),
    ).toContain('LAST_BACKUP_FAILED');
    expect(
      evaluateBackupHealth({
        ...healthy,
        lastDrill: { status: 'FAILED', finishedAt: now },
      }),
    ).toContain('DRILL_FAILED');
    expect(evaluateBackupHealth({ ...healthy, diskFreeRatio: 0.1 })).toContain(
      'DISK_LOW',
    );
  });

  it('flags a stale drill only once backups have existed for more than 8 days', () => {
    const noDrill = { ...healthy, lastDrill: null, lastPassedDrillAt: null };
    expect(evaluateBackupHealth(noDrill)).toContain('DRILL_STALE');
    expect(
      evaluateBackupHealth({
        ...noDrill,
        firstSucceededAt: new Date(now.getTime() - 2 * 24 * hour),
      }),
    ).not.toContain('DRILL_STALE');
    expect(
      evaluateBackupHealth({
        ...healthy,
        lastPassedDrillAt: new Date(now.getTime() - 9 * 24 * hour),
      }),
    ).toContain('DRILL_STALE');
  });
});

describe('decideNotice', () => {
  it('tells a new problem once', () => {
    expect(decideNotice([], ['DISK_LOW'], null, now)).toEqual({
      kind: 'PROBLEM',
      newCodes: ['DISK_LOW'],
    });
    expect(
      decideNotice(
        ['DISK_LOW'],
        ['DISK_LOW'],
        new Date(now.getTime() - 30 * hour),
        now,
      ),
    ).toBeNull();
  });

  it('repeats a missing backup every day', () => {
    expect(
      decideNotice(
        ['NO_RECENT_BACKUP'],
        ['NO_RECENT_BACKUP'],
        new Date(now.getTime() - 21 * hour),
        now,
      ),
    ).toEqual({ kind: 'PROBLEM', newCodes: ['NO_RECENT_BACKUP'] });
    expect(
      decideNotice(
        ['NO_RECENT_BACKUP'],
        ['NO_RECENT_BACKUP'],
        new Date(now.getTime() - 5 * hour),
        now,
      ),
    ).toBeNull();
  });

  it('tells the recovery', () => {
    expect(decideNotice(['DRILL_FAILED'], [], now, now)).toEqual({
      kind: 'RECOVERED',
      newCodes: [],
    });
    expect(decideNotice([], [], null, now)).toBeNull();
  });
});
