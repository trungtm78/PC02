import { ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { SETTINGS_KEY } from '../../common/constants/settings-keys.constants';
import { installTriggerSection } from '../../common/testing/install-trigger-section';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import { AuthzService } from '../../authz/authz.service';
import { AuthzScopeService } from '../../authz/authz-scope.service';
import { setEnforcement } from '../../authz/enforcement';
import type { PrismaService } from '../../prisma/prisma.service';
import { DEFAULT_STAY_SETTINGS } from '../stay-settings';
import {
  calculateStayAlerts,
  type StayAlertItem,
} from './stay-alert.calculator';
import {
  composeStayAlertNotices,
  stayAlertsAddressable,
  STAY_ALERT_DIGEST_ABOVE,
  stayAlertNotices,
  stayAlertRecipients,
  type StayAlertNotice,
} from './stay-alert.recipients';

/**
 * Who is told about a bell of the suspension register, and in how many notices (SPEC L9.2, L9.4, BR-11, BR-18, BR-37,
 * BR-38, F11; AC-51, AC-104, AC-105, AC-111, E-06, E-17).
 *
 * Expected values come from the SPEC, not from running the code:
 * - the recipients are the custody officer of the entry and the members MARKED leader of its custody team; a plain
 *   member of the team is not one, nor a leader of another team;
 * - an entry "Chưa gán cán bộ", or whose officer's account is locked, is told to the leaders only;
 * - every recipient is checked when the notice is made, with the read policy of the register: whoever cannot read the
 *   entry, or the record it is linked to (a restricted case), or has lost the right to read the register, or whose
 *   account is locked, is not told;
 * - more than 5 entries for one recipient in one pass: ONE summary notice for that recipient; 5 or fewer: one each.
 *
 * Permissions by team are ENFORCED (as in production since 14/11): the scope and the permissions come from the real
 * `AuthzService` over the suite's own grants. The suite tags its rows and deletes only them.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const item = (entryId: string, repeatSequence = 0): StayAlertItem => ({
  entryId,
  levelGeneration: 1,
  level: 'RED',
  repeatSequence,
});

describe('composeStayAlertNotices: one notice each, or one summary above 5 entries', () => {
  const recipientsOf = (entries: string[], people: string[]) =>
    new Map(entries.map((entry) => [entry, people]));
  const entries = (count: number, prefix = 'e') =>
    Array.from({ length: count }, (_, n) => `${prefix}${n}`);

  it('the threshold of the SPEC is 5 (L9.4)', () => {
    expect(STAY_ALERT_DIGEST_ABOVE).toBe(5);
  });

  it('5 entries for one person: 5 notices, one per entry', () => {
    const ids = entries(5);
    const notices = composeStayAlertNotices(
      ids.map((id) => item(id)),
      recipientsOf(ids, ['lead']),
    );
    expect(notices).toEqual(
      ids.map((id) => ({ kind: 'LEVEL', recipientId: 'lead', item: item(id) })),
    );
  });

  it('6 entries for one person: one summary naming the 6 items', () => {
    const ids = entries(6);
    const notices = composeStayAlertNotices(
      ids.map((id) => item(id)),
      recipientsOf(ids, ['lead']),
    );
    expect(notices).toEqual([
      { kind: 'DIGEST', recipientId: 'lead', items: ids.map((id) => item(id)) },
    ]);
  });

  it('counted per person: the leader of 6 gets a summary, the officer of 2 of them gets 2 notices', () => {
    const ids = entries(6);
    const recipients = new Map(
      ids.map((id, n) => [id, n < 2 ? ['officer', 'lead'] : ['lead']]),
    );
    const notices = composeStayAlertNotices(
      ids.map((id) => item(id)),
      recipients,
    );
    expect(notices).toEqual([
      { kind: 'DIGEST', recipientId: 'lead', items: ids.map((id) => item(id)) },
      { kind: 'LEVEL', recipientId: 'officer', item: item('e0') },
      { kind: 'LEVEL', recipientId: 'officer', item: item('e1') },
    ]);
  });

  it('an item nobody may be told of gives no notice', () => {
    expect(
      composeStayAlertNotices([item('e0'), item('e1')], new Map([['e0', []]])),
    ).toEqual([]);
  });
});

run('recipients of the bells of the suspension register, on PostgreSQL', () => {
  jest.setTimeout(180_000);
  let scratch: ScratchDatabase;
  let db: PrismaClient;
  let authz: AuthzService;
  let scopes: AuthzScopeService;
  const tag = `sar-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const perm: Record<string, string> = {};
  let n = 0;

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

  const prisma = () => db as unknown as PrismaService;

  const entryData = (
    over: Partial<Prisma.StayEntryUncheckedCreateInput>,
  ): Prisma.StayEntryUncheckedCreateInput => {
    n += 1;
    return {
      code: `${tag}-${n}`,
      register: 'SUSPENSION',
      recordKind: 'INCIDENT',
      source: 'MANUAL',
      assignedTeamId: id.T,
      custodyOfficerId: id.officer,
      ...over,
    };
  };
  const entry = async (
    over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
  ) => (await db.stayEntry.create({ data: entryData(over) })).id;

  const recipientsOf = async (entryId: string) =>
    [
      ...((await stayAlertRecipients(prisma(), db, [entryId])).get(entryId) ??
        []),
    ].sort();
  const names = (...who: string[]) => who.map((name) => id[name]).sort();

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
    // The role holds nothing: only the personal grants below give anything.
    id.role = (await db.role.create({ data: { name: `${tag}-role` } })).id;
    const people = [
      'officer',
      'leader',
      'secondLeader',
      'member',
      'lockedOfficer',
      'lockedLeader',
      'unreadingLeader',
      'formerReader',
      'otherLeader',
      'digestLeader',
      'lateLockedOfficer',
      'lateLockedLeader',
      'stableLeader',
    ];
    for (const name of people) {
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
    for (const team of ['T', 'U', 'D', 'L']) {
      id[team] = (
        await db.team.create({
          data: { code: `${tag}-${team}`, name: `${tag} ${team}` },
        })
      ).id;
    }
    await db.userTeam.createMany({
      data: [
        { userId: id.officer, teamId: id.T },
        { userId: id.lateLockedOfficer, teamId: id.L },
        { userId: id.lateLockedLeader, teamId: id.L, isLeader: true },
        { userId: id.stableLeader, teamId: id.L, isLeader: true },
        { userId: id.leader, teamId: id.T, isLeader: true },
        { userId: id.secondLeader, teamId: id.T, isLeader: true },
        { userId: id.member, teamId: id.T },
        { userId: id.lockedOfficer, teamId: id.T },
        { userId: id.lockedLeader, teamId: id.T, isLeader: true },
        { userId: id.unreadingLeader, teamId: id.T, isLeader: true },
        { userId: id.formerReader, teamId: id.T, isLeader: true },
        { userId: id.otherLeader, teamId: id.U, isLeader: true },
        { userId: id.digestLeader, teamId: id.D, isLeader: true },
      ],
    });
    // The officer reads their own entries and every record; the leaders their team's entries and its records.
    await grant('officer', 'read:SuspensionEntry', 'OWN');
    await grant('officer', 'read:Case', 'ALL');
    await grant('officer', 'read:Incident', 'ALL');
    for (const who of [
      'leader',
      'secondLeader',
      'member',
      'lockedLeader',
      'formerReader',
    ]) {
      await grant(who, 'read:SuspensionEntry', 'TEAM');
      await grant(who, 'read:Case', 'TEAM');
      await grant(who, 'read:Incident', 'TEAM');
    }
    await grant('lockedOfficer', 'read:SuspensionEntry', 'OWN');
    await grant('lateLockedOfficer', 'read:SuspensionEntry', 'OWN');
    await grant('lateLockedLeader', 'read:SuspensionEntry', 'TEAM');
    await grant('stableLeader', 'read:SuspensionEntry', 'TEAM');
    await grant('otherLeader', 'read:SuspensionEntry', 'ALL');
    await grant('digestLeader', 'read:SuspensionEntry', 'TEAM');
    // Reads every case, but a restricted one only with a grant of its own (none here).
    await grant('digestLeader', 'read:Case', 'ALL');
    // `unreadingLeader` holds nothing of the register: marked leader, but may not open its entries.
    await db.user.updateMany({
      where: { id: { in: [id.lockedOfficer, id.lockedLeader] } },
      data: { isActive: false },
    });

    const kase = (name: string, sensitivity: 'NORMAL' | 'RESTRICTED') =>
      db.case.create({
        data: {
          name: `${tag} case ${name}`,
          assignedTeamId: id.T,
          createdById: id.officer,
          investigatorId: id.officer,
          caseProvenance: 'DIRECT_DISCOVERY',
          sensitivity,
        },
      });
    id.normalCase = (await kase('normal', 'NORMAL')).id;
    id.restrictedCase = (await kase('restricted', 'RESTRICTED')).id;
    id.restrictedCaseOfD = (await kase('restricted-of-D', 'RESTRICTED')).id;
    id.incidentU = (
      await db.incident.create({
        data: {
          code: `${tag}-inc-U`,
          name: `${tag} incident U`,
          status: 'TAM_DINH_CHI',
          createdById: id.officer,
          investigatorId: id.officer,
          assignedTeamId: id.U,
          ngayDeXuat: new Date(),
        } as never,
      })
    ).id;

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
    await db.caseGovernanceGrant.deleteMany({
      where: { case: { name: { startsWith: tag } } },
    });
    await db.case.deleteMany({ where: { name: { startsWith: tag } } });
    await db.caseFieldDefinitionVersion.deleteMany({
      where: { code: { startsWith: tag } },
    });
    await db.incident.deleteMany({ where: { code: { startsWith: tag } } });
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

  it('the custody officer and the members marked leader of the custody team; not a plain member, not a leader elsewhere (AC-105)', async () => {
    expect(await recipientsOf(await entry())).toEqual(
      names('officer', 'leader', 'secondLeader', 'formerReader'),
    );
  });

  it('"Chưa gán cán bộ": the leaders only (AC-105, BR-37)', async () => {
    const unassigned = await entry({
      custodyOfficerId: null,
      custodyOfficerName: `${tag} written name`,
      officerUnassigned: true,
    });
    expect(await recipientsOf(unassigned)).toEqual(
      names('leader', 'secondLeader', 'formerReader'),
    );
    // The flag decides, even if an officer is still written on the entry.
    const flagged = await entry({ officerUnassigned: true });
    expect(await recipientsOf(flagged)).toEqual(
      names('leader', 'secondLeader', 'formerReader'),
    );
  });

  it('an officer whose account is locked is not told, the leaders are (AC-105, E-06)', async () => {
    const lockedOwner = await entry({ custodyOfficerId: id.lockedOfficer });
    expect(await recipientsOf(lockedOwner)).toEqual(
      names('leader', 'secondLeader', 'formerReader'),
    );
  });

  it('locked after the permissions were last loaded: neither the officer nor the leader is told, and the pass does not fail (E-06)', async () => {
    const entryId = await entry({
      assignedTeamId: id.L,
      custodyOfficerId: id.lateLockedOfficer,
    });
    expect(await recipientsOf(entryId)).toEqual(
      names('lateLockedOfficer', 'lateLockedLeader', 'stableLeader'),
    );
    await db.user.updateMany({
      where: { id: { in: [id.lateLockedOfficer, id.lateLockedLeader] } },
      data: { isActive: false },
    });
    expect(await recipientsOf(entryId)).toEqual(names('stableLeader'));
  });

  it('a leader whose account is locked, or who may not read the register, is not told (AC-51)', async () => {
    const recipients = await recipientsOf(await entry());
    expect(recipients).not.toContain(id.lockedLeader);
    expect(recipients).not.toContain(id.unreadingLeader);
  });

  it('checked when the notice is made: a leader who has lost the right to read is no longer told (AC-51, AC-111)', async () => {
    const entryId = await entry();
    expect(await recipientsOf(entryId)).toContain(id.formerReader);
    await db.userPermissionOverride.deleteMany({
      where: { reason: `${tag} spec`, userId: id.formerReader },
    });
    await authz.refresh();
    expect(await recipientsOf(entryId)).not.toContain(id.formerReader);
    expect(await recipientsOf(entryId)).toEqual(
      names('officer', 'leader', 'secondLeader'),
    );
  });

  it('linked to a restricted case none of them may read: nobody is told; a normal case of the team: all of them (AC-111, F11)', async () => {
    const restricted = await entry({
      recordKind: 'CASE',
      caseId: id.restrictedCase,
      everLinked: true,
    });
    const normal = await entry({
      recordKind: 'CASE',
      caseId: id.normalCase,
      everLinked: true,
    });
    expect(await recipientsOf(restricted)).toEqual([]);
    expect(await recipientsOf(normal)).toEqual(
      names('officer', 'leader', 'secondLeader'),
    );
  });

  it('a case whose limitation date the person may not read (field policy): not told; told once the person may read it (BR-18, F11)', async () => {
    const definition = await db.caseFieldDefinitionVersion.create({
      data: {
        code: `${tag}-def`,
        status: 'PUBLISHED',
        publishedAt: new Date(),
        authorId: id.officer,
        contentHash: `${tag}-def`,
        definition: {
          fields: [],
          fieldPolicies: [
            { key: 'ngayHetThoiHieu', sensitivity: 'RESTRICTED' },
          ],
        },
      },
    });
    const hiding = await db.case.create({
      data: {
        name: `${tag} case hiding the limitation`,
        assignedTeamId: id.T,
        createdById: id.officer,
        investigatorId: id.officer,
        caseProvenance: 'DIRECT_DISCOVERY',
        fieldDefinitionVersionId: definition.id,
      },
    });
    const entryId = await entry({
      recordKind: 'CASE',
      caseId: hiding.id,
      everLinked: true,
    });
    // Everybody could open the entry, but the level would tell the date they may not read.
    expect(await recipientsOf(entryId)).toEqual([]);
    await db.caseGovernanceGrant.create({
      data: {
        caseId: hiding.id,
        granteeId: id.leader,
        capabilities: ['read_sensitive'],
        startsAt: new Date('2020-01-01T00:00:00.000Z'),
        createdById: id.officer,
      },
    });
    expect(await recipientsOf(entryId)).toEqual(names('leader'));
  });

  it('linked to an incident of another team: the officer who reads every incident is told, the leaders who read their own team only are not', async () => {
    const elsewhere = await entry({
      incidentId: id.incidentU,
      everLinked: true,
    });
    expect(await recipientsOf(elsewhere)).toEqual(names('officer'));
  });

  it('an entry of another team is not told to the leaders of this one (AC-105)', async () => {
    const inU = await entry({ assignedTeamId: id.U });
    expect(await recipientsOf(inU)).toEqual(names('officer', 'otherLeader'));
  });

  it('many entries in one call: each gets its own recipients', async () => {
    const mine = await entry();
    const unassigned = await entry({
      custodyOfficerId: null,
      officerUnassigned: true,
    });
    const inU = await entry({ assignedTeamId: id.U });
    const recipients = await stayAlertRecipients(prisma(), db, [
      mine,
      unassigned,
      inU,
    ]);
    expect([...recipients.keys()].sort()).toEqual(
      [mine, unassigned, inU].sort(),
    );
    expect([...recipients.get(mine)!].sort()).toEqual(
      names('officer', 'leader', 'secondLeader'),
    );
    expect([...recipients.get(unassigned)!].sort()).toEqual(
      names('leader', 'secondLeader'),
    );
    expect([...recipients.get(inU)!].sort()).toEqual(
      names('officer', 'otherLeader'),
    );
  });

  it('when permissions by team are not enforced nobody is told: a register has no earlier rule of recipients to keep', async () => {
    const entryId = await entry();
    setEnforcement(null);
    try {
      expect(await recipientsOf(entryId)).toEqual([]);
    } finally {
      setEnforcement(scopes);
    }
    expect(await recipientsOf(entryId)).toEqual(
      names('officer', 'leader', 'secondLeader'),
    );
  });

  it('enforcement registered but its mode is OFF: nobody is told, and the bells are said not addressable', async () => {
    const entryId = await entry();
    const off = new AuthzService(inMode(db, 'OFF') as never);
    await off.refresh();
    expect(off.state()).toBe('OFF');
    const offScopes = new AuthzScopeService(off);
    setEnforcement(offScopes);
    try {
      expect(stayAlertsAddressable('SUSPENSION')).toBe(false);
      expect(await recipientsOf(entryId)).toEqual([]);
      expect(
        await stayAlertNotices(prisma(), db, [
          { entryId, levelGeneration: 1, level: 'RED', repeatSequence: 0 },
        ]),
      ).toEqual([]);
    } finally {
      setEnforcement(scopes);
      off.onModuleDestroy();
    }
    expect(stayAlertsAddressable('SUSPENSION')).toBe(true);
  });

  it('permissions UNAVAILABLE: the error is thrown, not read as "nobody to tell" (the pass must be taken back)', async () => {
    const entryId = await entry();
    // Never loaded, mode never read: the state of a configuration that cannot be trusted.
    const unavailable = new AuthzService(db as never);
    expect(unavailable.state()).toBe('UNAVAILABLE');
    setEnforcement(new AuthzScopeService(unavailable));
    try {
      expect(() => stayAlertsAddressable('SUSPENSION')).toThrow(
        ServiceUnavailableException,
      );
      await expect(
        stayAlertRecipients(prisma(), db, [entryId]),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      await expect(
        stayAlertNotices(prisma(), db, [
          { entryId, levelGeneration: 1, level: 'RED', repeatSequence: 0 },
        ]),
      ).rejects.toMatchObject({
        response: { code: 'AUTHZ_UNAVAILABLE' },
      });
    } finally {
      setEnforcement(scopes);
      unavailable.onModuleDestroy();
    }
  });

  it('nothing to tell: no query, no recipient', async () => {
    expect(await stayAlertRecipients(prisma(), db, [])).toEqual(new Map());
    expect(await stayAlertNotices(prisma(), db, [])).toEqual([]);
  });

  describe('one pass of the calculator (AC-104, E-17)', () => {
    /** `count` entries of team D, expired long ago and never told, with no officer: told to its leader only. */
    const expiredOfD = async (count: number) => {
      const data = Array.from({ length: count }, () =>
        entryData({
          assignedTeamId: id.D,
          custodyOfficerId: null,
          officerUnassigned: true,
          decisionDate: new Date('2020-01-01T00:00:00.000Z'),
          limitationEndsOn: new Date('2021-01-01T00:00:00.000Z'),
          limitationMode: 'MANUAL',
        }),
      );
      await db.stayEntry.createMany({ data });
      return (
        await db.stayEntry.findMany({
          where: { code: { in: data.map((row) => row.code) } },
          select: { id: true },
        })
      ).map((row) => row.id);
    };
    const noticesOfPass = async (
      entryIds: string[],
    ): Promise<StayAlertNotice[]> =>
      db.$transaction(
        async (tx) => {
          const pass = await calculateStayAlerts(tx, new Date(), {
            entryIds,
            settings: DEFAULT_STAY_SETTINGS,
          });
          expect(pass.items).toHaveLength(entryIds.length);
          return stayAlertNotices(prisma(), tx, pass.items);
        },
        { timeout: 120_000 },
      );

    it('300 entries of one leader change level: exactly ONE summary notice naming the 300', async () => {
      const ids = await expiredOfD(300);
      const notices = await noticesOfPass(ids);
      expect(notices).toHaveLength(1);
      const [digest] = notices;
      expect(digest.kind).toBe('DIGEST');
      expect(digest.recipientId).toBe(id.digestLeader);
      if (digest.kind !== 'DIGEST') throw new Error('unreachable');
      expect(digest.items.map((told) => told.entryId).sort()).toEqual(
        [...ids].sort(),
      );
      expect(new Set(digest.items.map((told) => told.level))).toEqual(
        new Set(['EXPIRED']),
      );
    });

    it('6 entries of one leader, one linked to a restricted case: counted after the read check, 5 notices one each', async () => {
      const ids = await expiredOfD(5);
      const restricted = await entry({
        assignedTeamId: id.D,
        custodyOfficerId: null,
        officerUnassigned: true,
        recordKind: 'CASE',
        caseId: id.restrictedCaseOfD,
        everLinked: true,
        decisionDate: new Date('2020-01-01T00:00:00.000Z'),
        limitationEndsOn: new Date('2021-01-01T00:00:00.000Z'),
        limitationMode: 'MANUAL',
      });
      const notices = await noticesOfPass([...ids, restricted]);
      expect(notices).toHaveLength(5);
      expect(notices.every((notice) => notice.kind === 'LEVEL')).toBe(true);
      expect(
        notices
          .map((notice) => (notice.kind === 'LEVEL' ? notice.item.entryId : ''))
          .sort(),
      ).toEqual([...ids].sort());
    });

    it('3 entries change level: 3 notices, one per entry', async () => {
      const ids = await expiredOfD(3);
      const notices = await noticesOfPass(ids);
      expect(notices).toHaveLength(3);
      expect(notices.every((notice) => notice.kind === 'LEVEL')).toBe(true);
      expect(
        notices.every((notice) => notice.recipientId === id.digestLeader),
      ).toBe(true);
      expect(
        notices
          .map((notice) => (notice.kind === 'LEVEL' ? notice.item.entryId : ''))
          .sort(),
      ).toEqual([...ids].sort());
    });
  });
});
