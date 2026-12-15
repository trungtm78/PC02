import { randomUUID } from 'node:crypto';
import {
  NotificationType,
  type Prisma,
  type PrismaClient,
} from '@prisma/client';
import { ALL_PREF_TYPES } from '../../notification-preferences/notification-preferences.service';
import { SETTINGS_KEY } from '../../common/constants/settings-keys.constants';
import { installTriggerSection } from '../../common/testing/install-trigger-section';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import { AuthzService } from '../../authz/authz.service';
import { AuthzScopeService } from '../../authz/authz-scope.service';
import { setEnforcement } from '../../authz/enforcement';
import type { NotificationSseService } from '../../notifications/notification-sse.service';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  StayAlertDispatchService,
  STAY_ALERT_PATHS,
  alertRunWhere,
  wordsOfNotice,
} from './stay-alert.dispatch';

/**
 * The sender of the bells of the suspension register on PostgreSQL (SPEC L9, K-09, BR-11; AC-49, AC-50, AC-87).
 *
 * Expected values come from the SPEC, not from running the code:
 * - the notification and its sent mark are written in the ONE transaction of the pass: a failure after the marks leaves
 *   no mark, no notification and no raised generation;
 * - the screens are told (SSE) only after the commit;
 * - two runs at once, or a second run of the day, never tell a person twice (the unique mark);
 * - 5.000 entries are calculated and told in under 60 seconds.
 *
 * Today is fixed by the clock handed to the run; the limitation dates are counted from it.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const NOW = new Date('2026-12-14T03:00:00.000Z'); // 10:00 on 14/12/2026, Viet Nam
const day = (offset: number) =>
  new Date(NOW.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
const dayDate = (offset: number) => new Date(`${day(offset)}T00:00:00.000Z`);

describe('the words of a notice', () => {
  const codes = new Map([
    ['e1', { code: 'TDC-2026-00001', recordKind: 'INCIDENT' as const }],
  ]);
  const level = (repeatSequence: number) =>
    ({
      kind: 'LEVEL',
      recipientId: 'u',
      item: {
        entryId: 'e1',
        levelGeneration: 2,
        level: 'RED',
        repeatSequence,
      },
    }) as const;

  it('a level notice names the entry by its code and opens it', () => {
    const words = wordsOfNotice(level(0), codes, NOW);
    expect(words.type).toBe('STAY_ALERT_LEVEL');
    expect(words.message).toContain('TDC-2026-00001');
    expect(words.link).toBe(STAY_ALERT_PATHS.entry('e1'));
    expect(words.metadata).toEqual({
      entryId: 'e1',
      code: 'TDC-2026-00001',
      level: 'RED',
      levelGeneration: 2,
      repeatSequence: 0,
    });
  });

  it('a repeat of "Đã hết thời hiệu" does not say the entry changed level', () => {
    const words = wordsOfNotice(
      {
        ...level(1),
        item: { ...level(1).item, level: 'EXPIRED', repeatSequence: 1 },
      },
      codes,
      NOW,
    );
    expect(words.message).not.toMatch(/chuyển sang mức/);
    expect(words.message).toMatch(/vẫn đã hết thời hiệu/);
  });

  it('a summary says how many changed and how many only repeat, and opens the register filtered by the levels', () => {
    const item = (entryId: string, level: 'RED' | 'EXPIRED', repeat: number) =>
      ({ entryId, levelGeneration: 1, level, repeatSequence: repeat }) as const;
    const words = wordsOfNotice(
      {
        kind: 'DIGEST',
        recipientId: 'u',
        items: [
          item('a', 'RED', 0),
          item('b', 'RED', 0),
          item('c', 'EXPIRED', 1),
        ],
      },
      codes,
      NOW,
    );
    expect(words.type).toBe('STAY_ALERT_DIGEST');
    expect(words.message).toBe(
      '2 bản ghi đổi mức cảnh báo; 1 bản ghi vẫn đã hết thời hiệu, chưa ghi nhận.',
    );
    // The run that wrote it, not its levels: a level holds more entries than the notice counted (AC-104).
    expect(words.link).toBe(
      `/so-tam-dinh-chi?stdc_dot_canh_bao=${encodeURIComponent(NOW.toISOString())}`,
    );
    expect(words.metadata).toEqual({
      count: 3,
      changed: 2,
      repeated: 1,
      levels: ['RED', 'EXPIRED'],
    });
  });

  // The register opens on the tab "Vụ việc": a summary of cases alone would open on an empty list.
  it.each<[string, ('CASE' | 'INCIDENT')[], string]>([
    ['only cases', ['CASE', 'CASE'], 'stdc_loai=CASE&'],
    ['only incidents', ['INCIDENT', 'INCIDENT'], ''],
    ['both kinds', ['CASE', 'INCIDENT'], ''],
  ])(
    'a summary of %s opens a tab that has its entries (AC-104)',
    (_what, kinds, tab) => {
      const entries = new Map(
        kinds.map((recordKind, k) => [
          `s${k}`,
          { code: `TDC-${k}`, recordKind },
        ]),
      );
      const words = wordsOfNotice(
        {
          kind: 'DIGEST',
          recipientId: 'u',
          items: [...entries.keys()].map((entryId) => ({
            entryId,
            levelGeneration: 1,
            level: 'RED' as const,
            repeatSequence: 0,
          })),
        },
        entries,
        NOW,
      );
      expect(words.link).toBe(
        `/so-tam-dinh-chi?${tab}stdc_dot_canh_bao=${encodeURIComponent(NOW.toISOString())}`,
      );
    },
  );
});

run('the sender of the bells of the suspension register, on PostgreSQL', () => {
  jest.setTimeout(240_000);
  let scratch: ScratchDatabase;
  let db: PrismaClient;
  let authz: AuthzService;
  let scopes: AuthzScopeService;
  const tag = `sad-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const perm: Record<string, string> = {};
  let n = 0;

  /** The people the SSE was rung for, and what the committed table held at that moment. */
  const rung: { userId: string; committed: number }[] = [];
  const sse = {
    notifyUser: (userId: string) => {
      // A separate connection: it sees only what is committed.
      void scratch.pg
        .query(
          `SELECT count(*)::int AS n FROM notifications WHERE "userId" = $1 AND type::text LIKE 'STAY_ALERT%'`,
          [userId],
        )
        .then((result) =>
          rung.push({
            userId,
            committed: (result.rows[0] as { n: number }).n,
          }),
        );
    },
  } as unknown as NotificationSseService;

  /** The real client, except that the mode row says `mode` (the scratch database is shared; it is not written). */
  const inMode = (
    client: PrismaClient,
    mode: 'ENFORCE' | 'OFF',
  ): PrismaClient =>
    new Proxy(client, {
      get(target, property, receiver) {
        if (property !== 'systemSetting')
          return Reflect.get(target, property, receiver) as unknown;
        return new Proxy(target.systemSetting, {
          get(setting, method, settingReceiver) {
            if (method !== 'findUnique')
              return Reflect.get(setting, method, settingReceiver) as unknown;
            return (args: { where: { key: string } }) =>
              args.where.key === SETTINGS_KEY.QUYEN_THEO_TO_CHE_DO
                ? Promise.resolve({ key: args.where.key, value: mode })
                : setting.findUnique(args as never);
          },
        });
      },
    });

  const service = (client: PrismaClient = db) =>
    new StayAlertDispatchService(client as unknown as PrismaService, sse);

  /** An ACTIVE entry whose limitation ends `daysLeft` days after NOW: 30 days left is RED, 400 days left is no level. */
  const entry = async (
    over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
    daysLeft = 30,
  ) => {
    n += 1;
    return (
      await db.stayEntry.create({
        data: {
          code: `${tag}-${n}`,
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          source: 'MANUAL',
          assignedTeamId: id.T,
          custodyOfficerId: id.officer,
          limitationEndsOn: dayDate(daysLeft),
          ...over,
        },
      })
    ).id;
  };
  const noticesOf = (userId: string) =>
    db.notification.findMany({
      where: {
        userId,
        type: { in: ['STAY_ALERT_LEVEL', 'STAY_ALERT_DIGEST'] },
      },
      orderBy: { createdAt: 'asc' },
    });
  const marksOf = (entryId: string) =>
    db.stayAlertSent.findMany({ where: { entryId } });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

  const grant = (who: string, key: string, reach: string) =>
    db.userPermissionOverride.create({
      data: {
        userId: id[who],
        permissionId: perm[key],
        effect: 'GRANT',
        reach: reach as never,
        reason: `${tag} spec`,
      },
    });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    db = scratch.db;
    await installTriggerSection(
      scratch.pg,
      '20261114100000_authz_foundation',
      'authz_bump',
    );
    for (const [action, subject] of [
      ['read', 'SuspensionEntry'],
      ['read', 'Case'],
      ['read', 'Incident'],
    ] as const) {
      perm[`${action}:${subject}`] = (
        await db.permission.upsert({
          where: { action_subject: { action, subject } },
          update: {},
          create: { action, subject },
        })
      ).id;
    }
    id.role = (await db.role.create({ data: { name: `${tag}-role` } })).id;
    for (const name of ['officer', 'leader', 'bigLeader', 'lateLeader']) {
      id[name] = (
        await db.user.create({
          data: {
            username: `${tag}-${name}`,
            passwordHash: 'x',
            roleId: id.role,
            isActive: true,
          },
        })
      ).id;
    }
    for (const team of ['T', 'B', 'L']) {
      id[team] = (
        await db.team.create({
          data: { code: `${tag}-${team}`, name: `${tag} ${team}` },
        })
      ).id;
    }
    await db.userTeam.createMany({
      data: [
        { userId: id.officer, teamId: id.T },
        { userId: id.leader, teamId: id.T, isLeader: true },
        { userId: id.bigLeader, teamId: id.B, isLeader: true },
        { userId: id.lateLeader, teamId: id.L, isLeader: true },
      ],
    });
    await grant('officer', 'read:SuspensionEntry', 'OWN');
    for (const who of ['leader', 'bigLeader', 'lateLeader']) {
      await grant(who, 'read:SuspensionEntry', 'TEAM');
    }
    AuthzService.enforceAvailable = true;
    authz = new AuthzService(inMode(db, 'ENFORCE') as never);
    scopes = new AuthzScopeService(authz);
    await authz.refresh();
    scopes.onApplicationBootstrap();
  });

  afterAll(async () => {
    scopes?.onModuleDestroy();
    setEnforcement(null);
    AuthzService.enforceAvailable = false;
    authz?.onModuleDestroy();
    if (!scratch) return;
    await db.stayEntry.deleteMany({ where: { code: { startsWith: tag } } });
    await db.userPermissionOverride.deleteMany({
      where: { reason: `${tag} spec` },
    });
    await db.userTeam.deleteMany({
      where: { team: { code: { startsWith: tag } } },
    });
    await db.team.deleteMany({ where: { code: { startsWith: tag } } });
    await db.user.deleteMany({ where: { username: { startsWith: tag } } });
    await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    await scratch.close();
  });

  beforeEach(() => {
    rung.length = 0;
  });

  it('the notification and the mark are written with the raise of the generation, and the screens are told after the commit (AC-49, AC-87)', async () => {
    const entryId = await entry();
    const result = await service().run(NOW, { entryIds: [entryId] });
    expect(result).toMatchObject({
      skipped: false,
      levelChanges: 1,
      items: 1,
      marks: 2,
      notifications: 2,
    });

    const stored = await db.stayEntry.findUniqueOrThrow({
      where: { id: entryId },
    });
    expect([stored.alertGeneration, stored.alertedLevel]).toEqual([1, 'RED']);
    const marks = await marksOf(entryId);
    expect(marks.map((mark) => mark.recipientId).sort()).toEqual(
      [id.officer, id.leader].sort(),
    );
    expect(marks.every((mark) => mark.sentAt.getTime() === NOW.getTime())).toBe(
      true,
    );
    expect(
      marks.every(
        (mark) =>
          mark.levelGeneration === 1 &&
          mark.level === 'RED' &&
          mark.repeatSequence === 0,
      ),
    ).toBe(true);

    for (const who of ['officer', 'leader']) {
      const notices = await noticesOf(id[who]);
      expect(notices).toHaveLength(1);
      expect(notices[0]).toMatchObject({
        type: 'STAY_ALERT_LEVEL',
        link: STAY_ALERT_PATHS.entry(entryId),
        isRead: false,
      });
      expect(notices[0].message).toContain(stored.code);
      expect(notices[0].pushNextRetryAt).not.toBeNull();
    }

    await settle();
    expect(rung.map((r) => r.userId).sort()).toEqual(
      [id.officer, id.leader].sort(),
    );
    // Each ring found its notification already committed.
    expect(rung.every((r) => r.committed === 1)).toBe(true);
  });

  it('a person who switched every notice off still gets the bell: the sender does not read the preferences (AC-124, G-35)', async () => {
    // Everything a person may switch is off, and a stray row (nothing writes it any more) says the bell itself is off.
    await db.notificationPreference.createMany({
      data: [...ALL_PREF_TYPES, NotificationType.STAY_ALERT_LEVEL].map(
        (eventType) => ({
          userId: id.leader,
          eventType,
          inApp: false,
          push: false,
        }),
      ),
    });
    const entryId = await entry();
    await service().run(NOW, { entryIds: [entryId] });
    const notices = (await noticesOf(id.leader)).filter((notice) =>
      notice.link?.endsWith(entryId),
    );
    expect(notices).toHaveLength(1);
    // Queued for the push of the working hours as for everybody: the person's push choice is not read either.
    expect(notices[0].pushNextRetryAt).not.toBeNull();
    await db.notificationPreference.deleteMany({
      where: { userId: id.leader },
    });
  });

  it('a second run of the day tells nobody again, and writes no second mark (AC-49)', async () => {
    const entryId = await entry();
    await service().run(NOW, { entryIds: [entryId] });
    await settle();
    rung.length = 0;
    const again = await service().run(NOW, { entryIds: [entryId] });
    expect(again).toMatchObject({ items: 0, marks: 0, notifications: 0 });
    expect(await marksOf(entryId)).toHaveLength(2);
    expect(
      (await noticesOf(id.leader)).filter((notice) =>
        notice.link?.endsWith(entryId),
      ),
    ).toHaveLength(1);
    await settle();
    expect(rung).toEqual([]);
  });

  it('two runs at the same time tell each person once (AC-49)', async () => {
    const entryId = await entry({
      assignedTeamId: id.L,
      custodyOfficerId: null,
    });
    const results = await Promise.all([
      service().run(NOW, { entryIds: [entryId] }),
      service().run(NOW, { entryIds: [entryId] }),
    ]);
    expect(await marksOf(entryId)).toHaveLength(1);
    const notices = (await noticesOf(id.lateLeader)).filter((notice) =>
      notice.link?.endsWith(entryId),
    );
    expect(notices).toHaveLength(1);
    expect(results.reduce((sum, r) => sum + r.notifications, 0)).toBe(1);
  });

  it('two runs that BOTH find the same item still tell each person once: the second waits on the mark and writes nothing (AC-49)', async () => {
    // "Đã hết thời hiệu", generation 1, nobody told yet: the item is due again on every run, whatever another run does.
    const entryId = await entry(
      {
        assignedTeamId: id.L,
        custodyOfficerId: null,
        alertedLevel: 'EXPIRED',
        alertGeneration: 1,
      },
      -10,
    );
    const results = await Promise.all([
      service().run(NOW, { entryIds: [entryId] }),
      service().run(NOW, { entryIds: [entryId] }),
    ]);
    expect(results.map((r) => r.items)).toEqual([1, 1]);
    expect(await marksOf(entryId)).toHaveLength(1);
    expect(
      (await noticesOf(id.lateLeader)).filter((notice) =>
        notice.link?.endsWith(entryId),
      ),
    ).toHaveLength(1);
    expect(results.reduce((sum, r) => sum + r.notifications, 0)).toBe(1);
  });

  it('a failure after the marks were written leaves no mark, no notification and no raised generation; the screens are not told (AC-87)', async () => {
    const entryId = await entry();
    const failing = new Proxy(db, {
      get(target, property, receiver) {
        if (property !== '$transaction')
          return Reflect.get(target, property, receiver) as unknown;
        return (
          fn: (tx: Prisma.TransactionClient) => Promise<unknown>,
          options: unknown,
        ) =>
          target.$transaction(
            (tx) =>
              fn(
                new Proxy(tx, {
                  get(inner, name) {
                    if (name === 'notification')
                      return {
                        createMany: () => Promise.reject(new Error('boom')),
                      };
                    const value = Reflect.get(inner, name) as unknown;
                    return typeof value === 'function'
                      ? ((value as (...args: unknown[]) => unknown).bind(
                          inner,
                        ) as unknown)
                      : value;
                  },
                }),
              ),
            options as never,
          );
      },
    });
    await expect(
      service(failing).run(NOW, { entryIds: [entryId] }),
    ).rejects.toThrow('boom');
    expect(await marksOf(entryId)).toEqual([]);
    const stored = await db.stayEntry.findUniqueOrThrow({
      where: { id: entryId },
    });
    expect([stored.alertGeneration, stored.alertedLevel]).toEqual([0, 'NONE']);
    await settle();
    expect(rung).toEqual([]);
    // The next run tells it.
    await service().run(NOW, { entryIds: [entryId] });
    expect(await marksOf(entryId)).toHaveLength(2);
  });

  it('more than 5 entries of one leader change level: ONE summary, with a mark per entry (AC-51, L9.4)', async () => {
    const ids: string[] = [];
    for (let k = 0; k < 7; k += 1)
      ids.push(await entry({ assignedTeamId: id.B, custodyOfficerId: null }));
    const result = await service().run(NOW, { entryIds: ids });
    expect(result).toMatchObject({ items: 7, marks: 7, notifications: 1 });
    const notices = await noticesOf(id.bigLeader);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      type: 'STAY_ALERT_DIGEST',
      link: `/so-tam-dinh-chi?stdc_dot_canh_bao=${encodeURIComponent(NOW.toISOString())}`,
      metadata: { count: 7, changed: 7, repeated: 0, levels: ['RED'] },
    });
    // Opening it lists the entries of that run for this person, however many more of the level there are.
    await expect(
      scratch.db.stayEntry.count({
        where: alertRunWhere(id.bigLeader, [NOW.toISOString()]),
      }),
    ).resolves.toBe(7);
    await expect(
      scratch.db.stayEntry.count({
        where: alertRunWhere('nobody', [NOW.toISOString()]),
      }),
    ).resolves.toBe(0);
    for (const entryId of ids) expect(await marksOf(entryId)).toHaveLength(1);
  });

  it('the summary of a run that told of cases only opens the tab of cases (AC-104)', async () => {
    const ids: string[] = [];
    for (let k = 0; k < 7; k += 1)
      ids.push(
        await entry({
          recordKind: 'CASE',
          assignedTeamId: id.B,
          custodyOfficerId: null,
        }),
      );
    // Its own instant: the summary of the case above was sent at NOW.
    const later = new Date(NOW.getTime() + 60_000);
    await service().run(later, { entryIds: ids });
    expect((await noticesOf(id.bigLeader)).map((n) => n.link)).toContain(
      `/so-tam-dinh-chi?stdc_loai=CASE&stdc_dot_canh_bao=${encodeURIComponent(later.toISOString())}`,
    );
  });

  it('a generation nobody could be told of is told once somebody can be (AC-50, AC-105)', async () => {
    // Expired, nobody to tell: no officer, and the team has no leader.
    const orphanTeam = (
      await db.team.create({
        data: { code: `${tag}-orphan`, name: `${tag} orphan` },
      })
    ).id;
    const entryId = await entry(
      { assignedTeamId: orphanTeam, custodyOfficerId: null },
      -10,
    );
    const first = await service().run(NOW, { entryIds: [entryId] });
    expect(first).toMatchObject({ items: 1, marks: 0, notifications: 0 });
    expect(await marksOf(entryId)).toEqual([]);

    await db.userTeam.create({
      data: { userId: id.lateLeader, teamId: orphanTeam, isLeader: true },
    });
    await authz.refresh();
    const second = await service().run(NOW, { entryIds: [entryId] });
    expect(second).toMatchObject({ items: 1, marks: 1, notifications: 1 });
    const [mark] = await marksOf(entryId);
    expect([mark.recipientId, mark.level, mark.repeatSequence]).toEqual([
      id.lateLeader,
      'EXPIRED',
      0,
    ]);
    await db.userTeam.deleteMany({ where: { teamId: orphanTeam } });
    await db.stayEntry.deleteMany({ where: { assignedTeamId: orphanTeam } });
    await db.team.delete({ where: { id: orphanTeam } });
  });

  it('a run limited to some entries leaves the others alone (L9.1)', async () => {
    const mine = await entry();
    const other = await entry();
    await service().run(NOW, { entryIds: [mine] });
    expect(await marksOf(mine)).toHaveLength(2);
    expect(await marksOf(other)).toEqual([]);
    expect(
      (await db.stayEntry.findUniqueOrThrow({ where: { id: other } }))
        .alertGeneration,
    ).toBe(0);
  });

  it('permissions by team not enforced: nothing is calculated, nothing is consumed (K-09)', async () => {
    const entryId = await entry();
    setEnforcement(null);
    try {
      expect(await service().run(NOW, { entryIds: [entryId] })).toMatchObject({
        skipped: true,
        notifications: 0,
      });
    } finally {
      setEnforcement(scopes);
    }
    const stored = await db.stayEntry.findUniqueOrThrow({
      where: { id: entryId },
    });
    expect(stored.alertGeneration).toBe(0);
    expect(await marksOf(entryId)).toEqual([]);
  });

  it('the run after a command does not fail the command when it fails itself', async () => {
    const broken = new Proxy(db, {
      get(target, property, receiver) {
        if (property === '$transaction')
          return () => Promise.reject(new Error('down'));
        return Reflect.get(target, property, receiver) as unknown;
      },
    });
    await expect(
      service(broken).runAfterCommand(['x'], NOW),
    ).resolves.toBeUndefined();
  });

  it('5.000 entries are calculated and told in under 60 seconds (measured)', async () => {
    const team = (
      await db.team.create({
        data: { code: `${tag}-bulk`, name: `${tag} bulk` },
      })
    ).id;
    const leader = (
      await db.user.create({
        data: {
          username: `${tag}-bulkleader`,
          passwordHash: 'x',
          roleId: id.role,
          isActive: true,
        },
      })
    ).id;
    await db.userTeam.create({
      data: { userId: leader, teamId: team, isLeader: true },
    });
    id.bulkLeader = leader;
    await grant('bulkLeader', 'read:SuspensionEntry', 'TEAM');
    await authz.refresh();
    await db.stayEntry.createMany({
      data: Array.from({ length: 5000 }, (_, k) => ({
        code: `${tag}-bulk-${k}`,
        register: 'SUSPENSION' as const,
        recordKind: 'INCIDENT' as const,
        source: 'MANUAL' as const,
        assignedTeamId: team,
        officerUnassigned: true,
        limitationEndsOn: dayDate(k % 2 === 0 ? 30 : -3),
      })),
    });
    // The suite's own entries only: the scratch database is shared, and a run commits.
    const ids = (
      await db.stayEntry.findMany({
        where: { assignedTeamId: team },
        select: { id: true },
      })
    ).map((row) => row.id);
    const started = Date.now();
    const result = await service().run(NOW, { entryIds: ids });
    const seconds = (Date.now() - started) / 1000;
    // The number is the evidence the plan asks for (Task 81): it is in the report.
    console.info(
      `stay alert run over ${5000} entries: ${seconds.toFixed(1)} s`,
    );
    expect(result.notifications).toBeGreaterThanOrEqual(1);
    expect(seconds).toBeLessThan(60);
    const notices = await noticesOf(leader);
    expect(notices).toHaveLength(1);
    expect(notices[0].type).toBe('STAY_ALERT_DIGEST');
    expect(notices[0].metadata).toMatchObject({ count: 5000 });
    await db.stayEntry.deleteMany({ where: { assignedTeamId: team } });
  });
});
