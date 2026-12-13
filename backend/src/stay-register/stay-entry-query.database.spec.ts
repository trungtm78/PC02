import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import { thuMucMigrationTimKiemMoiNhat } from '../common/tim-kiem/sinh/tep-sinh';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { AuthzService } from '../authz/authz.service';
import { AuthzScopeService } from '../authz/authz-scope.service';
import { enforcement, setEnforcement } from '../authz/enforcement';
import type { PrismaService } from '../prisma/prisma.service';
import { StayRuleError } from './stay-errors';
import {
  STAY_MAX_PAGE,
  STAY_PAGE_SIZE,
  StayEntryQueryService,
  stayReadWhere,
  type StayReader,
} from './stay-entry-query.service';

/**
 * The read policy of the registers (SPEC BR-18, BR-28, G-07; AC-75, AC-76, AC-96, AC-111) on PostgreSQL, under
 * permissions by team ENFORCED: what `stayReadWhere` lets a real query return, and the list and detail built on it.
 *
 * Expected values come from the SPEC, not from running the code:
 *   OWN        entries whose custody officer is the person, and only those that have a custody team;
 *   TEAM       entries of exactly the person's team, not of the team under it;
 *   TEAM_TREE  entries of the team and of the team under it;
 *   ALL        every entry, including those without a custody team (nobody below ALL sees those);
 *   an entry linked to a record is seen only by a person who can read that record too (a restricted case included);
 *   holding one register gives nothing of the other; holding nothing gives nothing, whatever it is combined with.
 * Out of reach and not there answer the same: "not found".
 *
 * Search (AC-03, UAT group "tags"): typed without accents, in lower case, any part of a value finds the row; a team
 * never finds the entries of another team.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

const REACHES = ['OWN', 'TEAM', 'TEAM_OWN', 'TEAM_TREE', 'ALL'] as const;
type Reach = (typeof REACHES)[number];
type Register = 'SUSPENSION' | 'DISCONTINUATION';

run('reading the stay registers: one read policy, on PostgreSQL', () => {
  jest.setTimeout(90_000);
  let db: PrismaClient;
  let pg: Client;
  let authz: AuthzService;
  let scopes: AuthzScopeService;
  let service: StayEntryQueryService;
  const tag = `seq-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  /** Entry ids by `<register>-<name>`. */
  const entryId: Record<string, string> = {};

  /** The real client, except that the mode row says ENFORCE (the scratch database is shared; it is not written). */
  const enforced = (client: PrismaClient): PrismaClient =>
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
                ? Promise.resolve({ key: args.where.key, value: 'ENFORCE' })
                : setting.findUnique(args as never);
          },
        });
      },
    });

  /** Entries not linked to any record, in both registers. */
  const UNLINKED: Record<
    string,
    { team: string | null; officer: string | null }
  > = {
    'in-A-by-mate': { team: 'A', officer: 'mate' },
    'in-A1-by-junior': { team: 'A1', officer: 'junior' },
    'in-B-by-other': { team: 'B', officer: 'other' },
    'no-team': { team: null, officer: 'mate' },
    'mine-in-B': { team: 'B', officer: 'holds-OWN' },
    'mine-no-team': { team: null, officer: 'holds-OWN' },
    'team-own-in-B': { team: 'B', officer: 'holds-TEAM_OWN' },
  };
  /** Suspension entries of team A linked to a record. */
  const LINKED = [
    'normal-case',
    'restricted-case',
    'incident-in-A',
    'incident-in-B',
    'deleted-case',
    'deleted-restricted-case',
    'deleted-incident-in-A',
  ] as const;
  const holder = (reach: Reach) => `holds-${reach}`;
  const reader = (who: string): StayReader => ({ id: id[who] });

  const entry = async (
    register: Register,
    name: string,
    data: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
  ) => {
    const row = await db.stayEntry.create({
      data: {
        code: `${tag}-${register}-${name}`,
        register,
        recordKind: 'CASE',
        source: 'MANUAL',
        ...data,
      },
    });
    entryId[`${register}-${name}`] = row.id;
    return row;
  };

  beforeAll(async () => {
    const u = new URL(url!);
    if (
      u.hostname !== '127.0.0.1' ||
      ![
        '/pc02_dynamic_reports_test',
        '/pc02_goiy_scope_test',
        '/pc02_unit_chart_test',
      ].includes(u.pathname)
    ) {
      throw new Error(
        'Refused: DYN_REPORTS_DATABASE_URL must point at a local scratch database',
      );
    }
    db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url! }),
    });
    pg = new Client({ connectionString: url! });
    await pg.connect();
    await installTriggerSection(
      pg,
      '20261114100000_authz_foundation',
      'authz_bump',
    );

    const perm: Record<string, string> = {};
    for (const [action, subject] of [
      ['read', 'SuspensionEntry'],
      ['read', 'DiscontinuationEntry'],
      ['read', 'Case'],
      ['read', 'Incident'],
      ['read_sensitive', 'CaseGovernance'],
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
    id.role = (await db.role.create({ data: { name: `${tag}-officer` } })).id;
    const inA = [
      'mate',
      ...REACHES.map(holder),
      'suspensionOnly',
      'discontinuationOnly',
      'nobody',
      'caseReader',
      'sensitiveReader',
      'grantee',
      'incidentsAll',
      'dispatcher',
    ];
    for (const name of [...inA, 'junior', 'other', 'pager']) {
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
    id.A = (
      await db.team.create({ data: { code: `${tag}-A`, name: `${tag} A` } })
    ).id;
    id.A1 = (
      await db.team.create({
        data: { code: `${tag}-A1`, name: `${tag} A1`, parentId: id.A },
      })
    ).id;
    id.B = (
      await db.team.create({ data: { code: `${tag}-B`, name: `${tag} B` } })
    ).id;
    id.P = (
      await db.team.create({ data: { code: `${tag}-P`, name: `${tag} P` } })
    ).id;
    await db.userTeam.createMany({
      data: [
        ...inA.map((name) => ({ userId: id[name], teamId: id.A })),
        { userId: id.junior, teamId: id.A1 },
        { userId: id.other, teamId: id.B },
        { userId: id.pager, teamId: id.P },
      ],
    });
    const grant = (who: string, key: string, reach: Reach) =>
      db.userPermissionOverride.create({
        data: {
          userId: id[who],
          permissionId: perm[key],
          effect: 'GRANT',
          reach,
          reason: `${tag} spec`,
        },
      });
    for (const reach of REACHES) {
      await grant(holder(reach), 'read:SuspensionEntry', reach);
      await grant(holder(reach), 'read:DiscontinuationEntry', reach);
    }
    await grant('suspensionOnly', 'read:SuspensionEntry', 'ALL');
    await grant('discontinuationOnly', 'read:DiscontinuationEntry', 'ALL');
    for (const who of ['caseReader', 'sensitiveReader', 'grantee']) {
      await grant(who, 'read:SuspensionEntry', 'ALL');
      await grant(who, 'read:Case', 'ALL');
    }
    await grant('caseReader', 'read:Incident', 'TEAM');
    for (const who of ['incidentsAll', 'dispatcher'])
      await grant(who, 'read:SuspensionEntry', 'ALL');
    await grant('incidentsAll', 'read:Incident', 'ALL');
    // A dispatcher reads every incident, whatever the reach of `read:Incident`; nothing more of the register.
    await grant('dispatcher', 'read:Incident', 'TEAM');
    await db.user.update({
      where: { id: id.dispatcher },
      data: { canDispatch: true },
    });
    await grant('sensitiveReader', 'read_sensitive:CaseGovernance', 'ALL');
    await grant('pager', 'read:SuspensionEntry', 'TEAM');

    const kase = (
      n: string,
      sensitivity: 'NORMAL' | 'RESTRICTED',
      deletedAt: Date | null = null,
    ) =>
      db.case.create({
        data: {
          name: `${tag} case ${n}`,
          assignedTeamId: id.A,
          createdById: id.mate,
          investigatorId: id.mate,
          caseProvenance: 'DIRECT_DISCOVERY',
          sensitivity,
          deletedAt,
        },
      });
    id.normalCase = (await kase('normal', 'NORMAL')).id;
    id.restrictedCase = (await kase('restricted', 'RESTRICTED')).id;
    id.deletedCase = (await kase('deleted', 'NORMAL', new Date())).id;
    id.deletedRestrictedCase = (
      await kase('deleted-restricted', 'RESTRICTED', new Date())
    ).id;
    await db.caseGovernanceGrant.create({
      data: {
        caseId: id.restrictedCase,
        granteeId: id.grantee,
        capabilities: ['read_sensitive'],
        startsAt: new Date(Date.now() - 60_000),
        createdById: id.mate,
      },
    });
    const incident = (n: string, team: string, deletedAt: Date | null = null) =>
      db.incident.create({
        data: {
          code: `${tag}-inc-${n}`,
          name: `${tag} incident ${n}`,
          status: 'TAM_DINH_CHI',
          createdById: id.mate,
          investigatorId: id.mate,
          assignedTeamId: id[team],
          ngayDeXuat: new Date(),
          deletedAt,
        } as never,
      });
    id.incidentA = (await incident('A', 'A')).id;
    id.incidentB = (await incident('B', 'B')).id;
    id.deletedIncidentA = (await incident('deleted-A', 'A', new Date())).id;

    for (const register of ['SUSPENSION', 'DISCONTINUATION'] as const) {
      for (const [name, e] of Object.entries(UNLINKED)) {
        await entry(register, name, {
          assignedTeamId: e.team ? id[e.team] : null,
          custodyOfficerId: e.officer ? id[e.officer] : null,
        });
      }
      await entry(register, 'archived-in-A', {
        assignedTeamId: id.A,
        custodyOfficerId: id.mate,
        status: 'RESTORED',
        endedAt: new Date(),
        archivedAt: new Date(),
      });
    }
    await db.stayEntryAccused.createMany({
      data: [
        {
          entryId: entryId['SUSPENSION-in-A-by-mate'],
          fullName: `${tag} second`,
          position: 2,
        },
        {
          entryId: entryId['SUSPENSION-in-A-by-mate'],
          fullName: `${tag} first`,
          position: 1,
        },
      ],
    });
    const linked = { assignedTeamId: id.A, custodyOfficerId: id.mate };
    await entry('SUSPENSION', 'normal-case', {
      ...linked,
      caseId: id.normalCase,
      everLinked: true,
    });
    await entry('SUSPENSION', 'restricted-case', {
      ...linked,
      caseId: id.restrictedCase,
      everLinked: true,
    });
    await entry('SUSPENSION', 'incident-in-A', {
      ...linked,
      recordKind: 'INCIDENT',
      incidentId: id.incidentA,
      everLinked: true,
    });
    await entry('SUSPENSION', 'incident-in-B', {
      ...linked,
      recordKind: 'INCIDENT',
      incidentId: id.incidentB,
      everLinked: true,
    });

    await entry('SUSPENSION', 'deleted-case', {
      ...linked,
      caseId: id.deletedCase,
      everLinked: true,
    });
    await entry('SUSPENSION', 'deleted-restricted-case', {
      ...linked,
      caseId: id.deletedRestrictedCase,
      everLinked: true,
    });
    await entry('SUSPENSION', 'deleted-incident-in-A', {
      ...linked,
      recordKind: 'INCIDENT',
      incidentId: id.deletedIncidentA,
      everLinked: true,
    });

    // Team P: 21 incident entries for the pages, with limitation dates out of order and some not computed.
    for (let n = 0; n < 21; n++) {
      await entry('SUSPENSION', `page-${String(n).padStart(2, '0')}`, {
        recordKind: 'INCIDENT',
        assignedTeamId: id.P,
        limitationEndsOn:
          n % 4 === 0 ? null : new Date(Date.UTC(2040, 0, 1 + ((n * 7) % 21))),
      });
    }
    await entry('SUSPENSION', 'page-case-kind', { assignedTeamId: id.P });
    await entry('DISCONTINUATION', 'page-other-register', {
      assignedTeamId: id.P,
    });
    await entry('SUSPENSION', 'page-archived', {
      recordKind: 'INCIDENT',
      assignedTeamId: id.P,
      status: 'EXPIRED',
      endedAt: new Date(),
      archivedAt: new Date(),
    });

    AuthzService.enforceAvailable = true;
    authz = new AuthzService(enforced(db) as never);
    scopes = new AuthzScopeService(authz);
    await authz.refresh();
    scopes.onApplicationBootstrap();
    service = new StayEntryQueryService(db as unknown as PrismaService);
  });

  afterAll(async () => {
    scopes?.onModuleDestroy();
    setEnforcement(null);
    AuthzService.enforceAvailable = false;
    authz?.onModuleDestroy();
    if (!db) return;
    await db.stayEntry.deleteMany({ where: { code: { startsWith: tag } } });
    await db.caseGovernanceGrant.deleteMany({
      where: { case: { name: { startsWith: tag } } },
    });
    await db.case.deleteMany({ where: { name: { startsWith: tag } } });
    await db.incident.deleteMany({ where: { code: { startsWith: tag } } });
    await db.userPermissionOverride.deleteMany({
      where: { reason: `${tag} spec` },
    });
    await db.userTeam.deleteMany({
      where: { team: { code: { startsWith: tag } } },
    });
    await db.team.deleteMany({
      where: { code: { startsWith: tag }, parentId: { not: null } },
    });
    await db.team.deleteMany({ where: { code: { startsWith: tag } } });
    await db.user.deleteMany({ where: { username: { startsWith: tag } } });
    await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    await pg.end();
    await db.$disconnect();
  });

  /** The names of this spec's entries of `register` the read policy lets `who` see, composed with another filter. */
  const seenBy = async (
    who: StayReader,
    register: Register,
  ): Promise<string[]> => {
    const prefix = `${tag}-${register}-`;
    const where = await stayReadWhere(
      db as unknown as PrismaService,
      who,
      register,
    );
    const rows = await db.stayEntry.findMany({
      where: { AND: [{ code: { startsWith: prefix } }, where] },
      select: { code: true },
    });
    return rows
      .map((r) => r.code.slice(prefix.length))
      .filter((name) => !name.startsWith('page-'))
      .sort();
  };
  const seen = (who: string, register: Register) =>
    seenBy(reader(who), register);
  const ALL_UNLINKED = [...Object.keys(UNLINKED), 'archived-in-A'].sort();
  const expectedByReach = (reach: Reach): string[] => {
    switch (reach) {
      case 'OWN':
        return ['mine-in-B'];
      case 'TEAM':
        return ['archived-in-A', 'in-A-by-mate'];
      case 'TEAM_OWN':
        return ['archived-in-A', 'in-A-by-mate', 'team-own-in-B'];
      case 'TEAM_TREE':
        return ['archived-in-A', 'in-A-by-mate', 'in-A1-by-junior'];
      case 'ALL':
        return ALL_UNLINKED;
    }
  };

  describe.each(['SUSPENSION', 'DISCONTINUATION'] as const)(
    '%s register',
    (register) => {
      it.each(REACHES)(
        '%s sees exactly what its reach gives (AC-96)',
        async (reach) => {
          expect(await seen(holder(reach), register)).toEqual(
            expectedByReach(reach),
          );
        },
      );
    },
  );

  it('OWN: only the entries the person keeps, and never one without a custody team', async () => {
    const own = await seen(holder('OWN'), 'SUSPENSION');
    expect(own).toContain('mine-in-B');
    expect(own).not.toContain('mine-no-team');
  });

  it('team A does not see the entries of team B (AC-75)', async () => {
    for (const reach of ['TEAM', 'TEAM_TREE'] as const) {
      const names = await seen(holder(reach), 'SUSPENSION');
      expect(names).not.toContain('in-B-by-other');
      expect(names).not.toContain('mine-in-B');
    }
  });

  it('holding one register gives nothing of the other, even at ALL', async () => {
    expect(await seen('suspensionOnly', 'SUSPENSION')).toEqual(ALL_UNLINKED);
    expect(await seen('suspensionOnly', 'DISCONTINUATION')).toEqual([]);
    expect(await seen('discontinuationOnly', 'DISCONTINUATION')).toEqual(
      ALL_UNLINKED,
    );
    expect(await seen('discontinuationOnly', 'SUSPENSION')).toEqual([]);
  });

  it('the where-clause pins the register column: rows of the other register never pass it', async () => {
    const where = await stayReadWhere(
      db as unknown as PrismaService,
      reader('suspensionOnly'),
      'SUSPENSION',
    );
    const others = await db.stayEntry.count({
      where: {
        AND: [{ code: { startsWith: `${tag}-DISCONTINUATION-` } }, where],
      },
    });
    expect(others).toBe(0);
  });

  it('a person who holds nothing sees nothing, also when the policy is combined with other filters', async () => {
    const where = await stayReadWhere(
      db as unknown as PrismaService,
      reader('nobody'),
      'SUSPENSION',
    );
    for (const combined of [
      where,
      { AND: [{ code: { not: '' } }, where] },
      {
        AND: [
          { code: { startsWith: tag } },
          { OR: [where, { id: { in: [] } }] },
        ],
      },
    ] as Prisma.StayEntryWhereInput[]) {
      expect(await db.stayEntry.count({ where: combined })).toBe(0);
    }
    const page = await service.list(reader('nobody'), {
      register: 'SUSPENSION',
      recordKind: 'CASE',
    });
    expect(page).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: STAY_PAGE_SIZE,
    });
  });

  it('the reach is the server one: a scope handed in by the caller, broader or missing, changes nothing', async () => {
    const team = expectedByReach('TEAM');
    for (const handed of [
      { id: id[holder('TEAM')], scope: null },
      { id: id[holder('TEAM')], scope: undefined },
      { id: id[holder('TEAM')], scope: scopes.scopeOf(id[holder('ALL')]) },
    ]) {
      expect(await seenBy(handed as StayReader, 'SUSPENSION')).toEqual(team);
    }
    // The same for a person who holds nothing: a caller saying "unrestricted" does not make it everything.
    expect(
      await seenBy({ id: id.nobody, scope: null } as StayReader, 'SUSPENSION'),
    ).toEqual([]);
  });

  it('not enforced: the teams of the person do not stand in for the read permission of the register', async () => {
    // Without enforcement the server computes the scope from the teams (team A reaches team A's entries); the person
    // holds no `read` of the register through the role, so still nothing.
    const saved = enforcement();
    setEnforcement(null);
    try {
      expect(await seen('nobody', 'SUSPENSION')).toEqual([]);
    } finally {
      setEnforcement(saved);
    }
  });

  it('without a reader, or with one the server does not know as active, the policy refuses: it never reads everything', async () => {
    const prisma = db as unknown as PrismaService;
    for (const missing of [{}, { id: undefined }, { id: '' }, undefined]) {
      await expect(
        stayReadWhere(prisma, missing as unknown as StayReader, 'SUSPENSION'),
      ).rejects.toThrow('stayReadWhere: the id of the reader is required');
    }
    await expect(
      stayReadWhere(prisma, { id: randomUUID() }, 'SUSPENSION'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await db.user.update({
      where: { id: id.suspensionOnly },
      data: { isActive: false },
    });
    try {
      await expect(
        stayReadWhere(prisma, reader('suspensionOnly'), 'SUSPENSION'),
      ).rejects.toBeInstanceOf(ForbiddenException);
    } finally {
      await db.user.update({
        where: { id: id.suspensionOnly },
        data: { isActive: true },
      });
    }
  });

  describe('an entry linked to a record is seen only by who can read the record (BR-18, AC-76)', () => {
    it('without the right to read cases and incidents, no linked entry is seen, the unlinked ones are', async () => {
      const names = await seen('suspensionOnly', 'SUSPENSION');
      for (const name of LINKED) expect(names).not.toContain(name);
      expect(names).toContain('in-A-by-mate');
    });

    it('a reader of cases who may not read a restricted case does not see the entry linked to it', async () => {
      const names = await seen('caseReader', 'SUSPENSION');
      expect(names).toContain('normal-case');
      expect(names).not.toContain('restricted-case');
    });

    it('the right to read restricted cases, or a grant on that very case, shows the entry', async () => {
      for (const who of ['sensitiveReader', 'grantee']) {
        const names = await seen(who, 'SUSPENSION');
        expect(names).toContain('normal-case');
        expect(names).toContain('restricted-case');
      }
    });

    it('a soft-deleted record keeps its entry visible by the same rules, a deleted restricted case still hidden', async () => {
      const caseReader = await seen('caseReader', 'SUSPENSION');
      expect(caseReader).toContain('deleted-case');
      expect(caseReader).toContain('deleted-incident-in-A');
      expect(caseReader).not.toContain('deleted-restricted-case');
      const sensitive = await seen('sensitiveReader', 'SUSPENSION');
      expect(sensitive).toContain('deleted-restricted-case');
      // No right to read cases: no deleted one either.
      expect(await seen('incidentsAll', 'SUSPENSION')).not.toContain(
        'deleted-case',
      );
    });

    it('incidents at reach ALL, and a dispatcher, see the entries of every incident and nothing more of cases', async () => {
      for (const who of ['incidentsAll', 'dispatcher']) {
        const names = await seen(who, 'SUSPENSION');
        expect(names).toEqual(
          expect.arrayContaining(['incident-in-A', 'incident-in-B']),
        );
        expect(names).not.toContain('normal-case');
      }
    });

    it('an entry linked to an incident follows the reach over incidents', async () => {
      const names = await seen('caseReader', 'SUSPENSION');
      expect(names).toContain('incident-in-A');
      expect(names).not.toContain('incident-in-B');
      // No right to read incidents at all: no entry linked to one.
      expect(await seen('sensitiveReader', 'SUSPENSION')).not.toContain(
        'incident-in-A',
      );
    });
  });

  describe('the list', () => {
    const pager = () => reader('pager');

    it('20 rows a page, by the nearest limitation date first, entries without one last, then by code', async () => {
      const first = await service.list(pager(), {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
      });
      const second = await service.list(pager(), {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        page: 2,
      });
      expect(first.pageSize).toBe(20);
      expect(first.total).toBe(21);
      expect(first.items).toHaveLength(20);
      expect(second.items).toHaveLength(1);
      expect(second.page).toBe(2);
      const rows = [...first.items, ...second.items];
      expect(new Set(rows.map((r) => r.id)).size).toBe(21);
      const dated = rows.filter((r) => r.limitationEndsOn !== null);
      const undated = rows.filter((r) => r.limitationEndsOn === null);
      expect(rows).toEqual([...dated, ...undated]);
      const key = (r: { limitationEndsOn: Date | null; code: string }) =>
        `${r.limitationEndsOn?.toISOString() ?? '9999'}|${r.code}`;
      expect(rows.map(key)).toEqual([...rows.map(key)].sort());
      // The same request twice gives the same order.
      const again = await service.list(pager(), {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
      });
      expect(again.items.map((r) => r.id)).toEqual(
        first.items.map((r) => r.id),
      );
    });

    it('keeps to the register and the kind of record asked for', async () => {
      const cases = await service.list(pager(), {
        register: 'SUSPENSION',
        recordKind: 'CASE',
      });
      expect(cases.items.map((r) => r.code)).toEqual([
        `${tag}-SUSPENSION-page-case-kind`,
      ]);
      // The pager holds nothing of the discontinuation register.
      const other = await service.list(pager(), {
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
      });
      expect(other.total).toBe(0);
    });

    it('archived entries are left out unless the "Đã lưu trữ" tab asks for them, and then only they come', async () => {
      const live = await service.list(pager(), {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        page: 2,
      });
      expect(live.items.map((r) => r.code)).not.toContain(
        `${tag}-SUSPENSION-page-archived`,
      );
      const archived = await service.list(pager(), {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        archived: true,
      });
      expect(archived.items.map((r) => r.code)).toEqual([
        `${tag}-SUSPENSION-page-archived`,
      ]);
    });

    it('a page past the end is empty, and a page below 1 is page 1', async () => {
      const far = await service.list(pager(), {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        page: 9,
      });
      expect(far.items).toEqual([]);
      expect(far.total).toBe(21);
      const low = await service.list(pager(), {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        page: 0,
      });
      expect(low.page).toBe(1);
      expect(low.items).toHaveLength(20);
      for (const odd of [Number.NaN, Infinity, -Infinity, -5, 1.7]) {
        const served = await service.list(pager(), {
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          page: odd,
        });
        expect(served.page).toBe(1);
      }
      const huge = await service.list(pager(), {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        page: Number.MAX_SAFE_INTEGER,
      });
      expect(huge.page).toBe(STAY_MAX_PAGE);
      expect(huge.items).toEqual([]);
    });

    it('narrowed to one incident: its entries only, and still under the policy (the register link of an incident, BR-39)', async () => {
      const ofIncident = (who: string, incidentId: string) =>
        service.list(reader(who), {
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          incidentId,
        });
      const a = await ofIncident('incidentsAll', id.incidentA);
      expect(a.items.map((r) => r.code)).toEqual([
        `${tag}-SUSPENSION-incident-in-A`,
      ]);
      expect(a.total).toBe(1);
      // The case reader does not reach incident B: naming it gives nothing, not the entry.
      const b = await ofIncident('caseReader', id.incidentB);
      expect(b.items).toEqual([]);
      expect(b.total).toBe(0);
    });

    it('applies the same policy as the where-clause: team A never lists team B', async () => {
      const page = await service.list(reader(holder('TEAM')), {
        register: 'SUSPENSION',
        recordKind: 'CASE',
      });
      expect(page.items.every((r) => r.assignedTeamId === id.A)).toBe(true);
      expect(page.items.map((r) => r.code)).toEqual(
        expect.arrayContaining([`${tag}-SUSPENSION-in-A-by-mate`]),
      );
    });
  });

  describe('searching every column (AC-03)', () => {
    const word = tag.replace('-', '');
    /** Entry codes (without the tag) the searcher finds with these tags, in the SUSPENSION register, cases. */
    const found = async (
      tk: string | string[],
      who = 'searcher',
    ): Promise<string[]> => {
      const page = await service.list(reader(who), {
        register: 'SUSPENSION',
        recordKind: 'CASE',
        tk,
      });
      expect(page.total).toBe(page.items.length);
      return page.items.map((r) => r.code.slice(`${tag}-`.length)).sort();
    };
    const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

    beforeAll(async () => {
      await installTriggerSection(
        pg,
        thuMucMigrationTimKiemMoiNhat() as string,
        'pc02_dat_tim_kiem_stay_entries',
        '',
      );
      const team = async (key: string, name: string) => {
        id[key] = (
          await db.team.create({ data: { code: `${tag}-${key}`, name } })
        ).id;
      };
      await team('S', `${tag} Đội Điều tra Trọng án`);
      await team('T', `${tag} Đội Kinh tế`);
      const officer = async (
        key: string,
        teamKey: string,
        name: { lastName?: string; firstName?: string } = {},
      ) => {
        id[key] = (
          await db.user.create({
            data: {
              username: `${tag}-${key}`,
              passwordHash: 'x',
              roleId: id.role,
              isActive: true,
              ...name,
            },
          })
        ).id;
        await db.userTeam.create({
          data: { userId: id[key], teamId: id[teamKey] },
        });
      };
      await officer('searcher', 'S');
      await officer('keeper', 'S', {
        lastName: 'Huỳnh',
        firstName: 'Thị Ngọc Ánh',
      });
      await db.userPermissionOverride.create({
        data: {
          userId: id.searcher,
          permissionId: (
            await db.permission.findUniqueOrThrow({
              where: {
                action_subject: {
                  action: 'read',
                  subject: 'SuspensionEntry',
                },
              },
            })
          ).id,
          effect: 'GRANT',
          reach: 'TEAM',
          reason: `${tag} spec`,
        },
      });
      await authz.refresh();

      id.crime = (
        await db.crime.create({
          data: {
            code: `${word}D999`,
            name: 'Tội cưỡng đoạt tài sản',
            articleNo: 999,
            chapter: 'XVI',
          },
        })
      ).id;
      const directory = async (key: string, type: string, name: string) => {
        id[key] = (
          await db.directory.create({
            data: { type, code: `${tag}-${key}`, name },
          })
        ).id;
      };
      await directory('fileStatus', 'STAY_FILE_STATUS', 'Đã niêm phong');
      await directory(
        'result',
        'STAY_RESOLUTION_RESULT',
        'Chuyển viện kiểm sát',
      );

      const make = async (
        name: string,
        data: Partial<Prisma.StayEntryUncheckedCreateInput>,
        accused: string[] = [],
      ) => {
        const row = await db.stayEntry.create({
          data: {
            code: `${tag}-${name}`,
            register: 'SUSPENSION',
            recordKind: 'CASE',
            source: 'MANUAL',
            ...data,
          },
        });
        await db.stayEntryAccused.createMany({
          data: accused.map((fullName, position) => ({
            entryId: row.id,
            fullName,
            position: position + 1,
          })),
        });
      };
      const full: Partial<Prisma.StayEntryUncheckedCreateInput> = {
        crimeId: id.crime,
        crimeAbbreviation: 'CĐTS',
        content: 'Đối tượng đe dọa chủ tiệm vàng ở chợ Bến Thành',
        severity: 'DAC_BIET_NGHIEM_TRONG',
        receivedOn: day('2026-01-05'),
        occurredOn: day('2025-12-30'),
        assignmentDecisionNumber: 'PC-771/QĐ',
        assignmentDecisionDate: day('2026-01-06'),
        prosecutionDecisionNumber: 'KT-882/QĐ',
        prosecutionDecisionDate: day('2026-01-07'),
        decisionNumber: 'TDC-993/QĐ',
        decisionDate: day('2026-03-15'),
        legalBasisClause: 'điểm a khoản 1 Điều 229',
        legalBasisContent: 'Chưa xác định được bị can ở đâu',
        limitationEndsOn: day('2031-12-29'),
        fileStatusId: id.fileStatus,
        resolutionResultId: id.result,
        note: 'Chờ giám định thương tích',
      };
      await make(
        'find-1',
        { ...full, assignedTeamId: id.S, custodyOfficerId: id.keeper },
        ['Đặng Văn Khôi', 'Trương Thị Mỹ'],
      );
      // The control row: other words everywhere, decision the day BEFORE, officer typed as free text.
      await make(
        'find-2',
        {
          assignedTeamId: id.S,
          content: 'Đánh bạc',
          decisionDate: day('2026-03-14'),
          receivedOn: day('2026-01-04'),
          custodyOfficerName: 'Lý Quốc Bảo',
          severity: 'IT_NGHIEM_TRONG',
        },
        ['Mai Văn Lực'],
      );
      // Same words as find-1, kept by the other team.
      await make('find-other', { ...full, assignedTeamId: id.T }, [
        'Đặng Văn Khôi',
      ]);
    });

    afterAll(async () => {
      await db.stayEntry.deleteMany({
        where: { code: { startsWith: `${tag}-find-` } },
      });
      await db.directory.deleteMany({
        where: { code: { startsWith: tag } },
      });
      await db.crime.deleteMany({ where: { code: { startsWith: word } } });
    });

    it.each([
      ['the code', 'find-1', ['find-1']],
      ['the article number of the crime', 'd999', ['find-1']],
      ['the name of the crime', 'cuong doat', ['find-1']],
      ['the short name of the crime', 'cdts', ['find-1']],
      ['the content', 'cho ben thanh', ['find-1']],
      ['a part of a word of the content', 'iem van', ['find-1']],
      ['the gravity', 'dac biet nghiem trong', ['find-1']],
      ['the assignment decision number', 'pc-771', ['find-1']],
      ['the prosecution decision number', 'kt-882', ['find-1']],
      ['the suspension decision number', 'tdc-993', ['find-1']],
      ['the clause of the legal basis', 'khoan 1 dieu 229', ['find-1']],
      ['the content of the legal basis', 'chua xac dinh', ['find-1']],
      ['the file condition', 'niem phong', ['find-1']],
      ['the result', 'vien kiem sat', ['find-1']],
      ['the custody team', 'trong an', ['find-1', 'find-2']],
      ['the custody officer', 'ngoc anh', ['find-1']],
      ['an officer typed as free text', 'quoc bao', ['find-2']],
      ['an accused', 'van khoi', ['find-1']],
      ['another accused of the same entry', 'thi my', ['find-1']],
      ['the status', 'hieu luc', ['find-1', 'find-2']],
      ['the note', 'giam dinh', ['find-1']],
      ['the received day', '05/01/2026', ['find-1']],
      ['the day it happened', '30/12/2025', ['find-1']],
      ['the assignment decision day', '06/01/2026', ['find-1']],
      ['the prosecution decision day', '07/01/2026', ['find-1']],
      ['the suspension decision day', '15/03/2026', ['find-1']],
      ['the day before it', '14/03/2026', ['find-2']],
      ['a month', '03/2026', ['find-1', 'find-2']],
      ['the last day of the limitation period', '29/12/2031', ['find-1']],
    ])(
      '"all columns" finds by %s, typed without accents: "%s"',
      async (_what, typed, expected) => {
        expect(await found(`*~${typed}`)).toEqual(expected);
      },
    );

    it.each([
      ['ma', 'FIND-2', ['find-2']],
      ['dieuLuat', 'd999', ['find-1']],
      ['toiDanh', 'cdts', ['find-1']],
      ['noiDung', 'danh bac', ['find-2']],
      ['phanLoai', 'IT_NGHIEM_TRONG', ['find-2']],
      // Every date column is a calendar day: the day typed, not the one before.
      ['ngayTiepNhan', '05/01/2026', ['find-1']],
      ['ngayXayRa', '30/12/2025', ['find-1']],
      ['ngayQDPhanCong', '06/01/2026', ['find-1']],
      ['ngayQDKhoiTo', '07/01/2026', ['find-1']],
      ['ngayQuyetDinh', '15/03/2026', ['find-1']],
      ['thoiHieu', '29/12/2031', ['find-1']],
      ['soQDPhanCong', 'pc-771', ['find-1']],
      ['soQDKhoiTo', 'kt-882', ['find-1']],
      ['soQuyetDinh', 'tdc-993', ['find-1']],
      ['canCuNoiDung', 'chua xac dinh', ['find-1']],
      ['canCuDieuLuat', 'dieu 229', ['find-1']],
      ['donViLuuGiu', 'doi dieu tra', ['find-1', 'find-2']],
      ['canBoQuanLy', 'huynh thi', ['find-1']],
      ['canBoGhiTay', 'ly quoc', ['find-2']],
      ['biCan', 'truong thi', ['find-1']],
      ['trangThai', 'ACTIVE', ['find-1', 'find-2']],
      ['tinhTrangHoSo', 'niem', ['find-1']],
      ['ketQuaGiaiQuyet', 'kiem sat', ['find-1']],
      ['ghiChu', 'thuong tich', ['find-1']],
    ])('the tag of the column %s: "%s"', async (key, typed, expected) => {
      expect(await found(`${key}~${typed}`)).toEqual(expected);
    });

    it('two tags must both hold', async () => {
      expect(await found(['noiDung~ben thanh', 'biCan~van khoi'])).toEqual([
        'find-1',
      ]);
      expect(await found(['noiDung~danh bac', 'biCan~van khoi'])).toEqual([]);
    });

    it('team S never finds the entries of team T, by any column (the search is ANDed with the policy)', async () => {
      for (const typed of ['van khoi', 'ben thanh', 'doi kinh te', 'other'])
        expect(await found(`*~${typed}`)).not.toContain('find-other');
      expect(await found('donViLuuGiu~kinh te')).toEqual([]);
      // Who reaches every team does find it: the row is searchable, it was the policy that kept it out.
      expect(await found('*~find-other', 'suspensionOnly')).toEqual([
        'find-other',
      ]);
    });

    it('a person who holds nothing finds nothing', async () => {
      expect(await found('*~ben thanh', 'nobody')).toEqual([]);
    });

    it('a value with nothing to search for matches nothing, not everything', async () => {
      expect(await found(`*~${String.fromCharCode(0x301)}`)).toEqual([]);
    });

    it('a column that is not searchable is refused (400), never silently ignored', async () => {
      await expect(found('khongCo~x')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('keeps to the tab: archived entries are not found on the live list', async () => {
      await db.stayEntry.update({
        where: { code: `${tag}-find-2` },
        data: {
          status: 'RESTORED',
          endedAt: new Date(),
          archivedAt: new Date(),
        },
      });
      expect(await found('*~danh bac')).toEqual([]);
      const archived = await service.list(reader('searcher'), {
        register: 'SUSPENSION',
        recordKind: 'CASE',
        archived: true,
        tk: '*~danh bac',
      });
      expect(archived.total).toBe(1);
    });
  });

  describe('the detail', () => {
    /** What the client would receive for a detail that is refused. */
    const refusal = async (who: string, entry: string) => {
      const error: unknown = await service.detail(reader(who), entry).then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(StayRuleError);
      const e = error as StayRuleError;
      return { status: e.getStatus(), body: e.getResponse() };
    };

    it('opens an entry within reach, with its accused in order, archived ones included', async () => {
      const opened = await service.detail(
        reader(holder('TEAM')),
        entryId['SUSPENSION-archived-in-A'],
      );
      expect(opened.id).toBe(entryId['SUSPENSION-archived-in-A']);
      expect(opened.accused).toEqual([]);
      const withAccused = await service.detail(
        reader(holder('TEAM')),
        entryId['SUSPENSION-in-A-by-mate'],
      );
      expect(withAccused.accused.map((a) => a.fullName)).toEqual([
        `${tag} first`,
        `${tag} second`,
      ]);
      const linked = await service.detail(
        reader('sensitiveReader'),
        entryId['SUSPENSION-restricted-case'],
      );
      expect(linked.caseId).toBe(id.restrictedCase);
    });

    it('out of reach answers exactly as not there: 404 "not found", nothing that tells the two apart (AC-75)', async () => {
      const missing = await refusal(holder('TEAM'), randomUUID());
      expect(missing).toEqual({
        status: 404,
        body: { code: 'STAY_ENTRY_NOT_FOUND', details: [] },
      });
      for (const [who, entry] of [
        [holder('TEAM'), 'SUSPENSION-in-B-by-other'],
        [holder('TEAM_TREE'), 'SUSPENSION-no-team'],
        [holder('OWN'), 'SUSPENSION-mine-no-team'],
        ['caseReader', 'SUSPENSION-restricted-case'],
        ['suspensionOnly', 'DISCONTINUATION-in-A-by-mate'],
        ['nobody', 'SUSPENSION-in-A-by-mate'],
      ] as const) {
        expect(await refusal(who, entryId[entry])).toEqual(missing);
      }
    });
  });

  describe('what a row of the list names beside the ids of the entry (AC-02)', () => {
    const made: { crime?: string; directories: string[] } = { directories: [] };
    let namedEntry: string;

    const row = async (code: string) => {
      const page = await service.list(reader(holder('ALL')), {
        register: 'SUSPENSION',
        recordKind: 'CASE',
        tk: [`ma~${code}`],
      });
      expect(page.items.map((item) => item.code)).toEqual([code]);
      return page.items[0];
    };

    beforeAll(async () => {
      made.crime = (
        await db.crime.create({
          data: {
            code: `${tag}-D9173`,
            name: `${tag} crime`,
            articleNo: 9173,
            chapter: 'XVI',
          },
        })
      ).id;
      for (const [type, name] of [
        ['STAY_FILE_STATUS', 'file status'],
        ['STAY_RESOLUTION_RESULT', 'result'],
      ] as const) {
        made.directories.push(
          (
            await db.directory.create({
              data: { type, code: `${tag}-${type}`, name: `${tag} ${name}` },
            })
          ).id,
        );
      }
      await db.user.update({
        where: { id: id.mate },
        data: { lastName: 'Nguyen Van', firstName: 'An' },
      });
      const created = await entry('SUSPENSION', 'named', {
        assignedTeamId: id.B,
        custodyOfficerId: id.mate,
        crimeId: made.crime,
        fileStatusId: made.directories[0],
        resolutionResultId: made.directories[1],
      });
      namedEntry = created.id;
      await db.stayEntryAccused.createMany({
        data: [
          { entryId: namedEntry, fullName: `${tag} one`, position: 1 },
          { entryId: namedEntry, fullName: `${tag} two`, position: 2 },
        ],
      });
      const review = (day: string, correctsReviewId: string | null = null) =>
        db.stayEntryReview.create({
          data: {
            entryId: namedEntry,
            reviewedOn: new Date(day),
            period: 'MONTH',
            createdById: id.mate,
            correctsReviewId,
          },
        });
      await review('2026-03-05');
      await review('2026-05-05');
      // The latest review is struck through by a correction: neither of the two counts (BR-13).
      const wrong = await review('2026-08-05');
      await review('2026-09-05', wrong.id);
    });

    afterAll(async () => {
      await db.stayEntry.deleteMany({ where: { id: namedEntry } });
      await db.crime.deleteMany({ where: { id: made.crime } });
      await db.directory.deleteMany({
        where: { id: { in: made.directories } },
      });
    });

    it('names the article, the catalogue values, the custody team and officer, the accused count and the last review that counts', async () => {
      const item = await row(`${tag}-SUSPENSION-named`);
      expect(item).toMatchObject({
        crime: { articleNo: 9173, name: `${tag} crime` },
        fileStatus: { name: `${tag} file status` },
        resolutionResult: { name: `${tag} result` },
        assignedTeam: { name: `${tag} B` },
        custodyOfficer: { firstName: 'An', lastName: 'Nguyen Van' },
        _count: { accused: 2 },
      });
      expect(item.reviews).toEqual([{ reviewedOn: new Date('2026-05-05') }]);
      // Only what a cell shows: nothing else of the account travels with the row.
      expect(Object.keys(item.custodyOfficer ?? {}).sort()).toEqual([
        'firstName',
        'lastName',
        'username',
      ]);
    });

    it('the detail names them too, so the form shows a stored value no longer offered for choosing', async () => {
      const opened = await service.detail(reader(holder('ALL')), namedEntry);
      expect(opened).toMatchObject({
        crime: { articleNo: 9173, name: `${tag} crime` },
        fileStatus: { name: `${tag} file status` },
        resolutionResult: { name: `${tag} result` },
        assignedTeam: { name: `${tag} B` },
        custodyOfficer: { firstName: 'An', lastName: 'Nguyen Van' },
      });
      expect(opened.accused.map((a) => a.fullName)).toEqual([
        `${tag} one`,
        `${tag} two`,
      ]);
      expect(Object.keys(opened.custodyOfficer ?? {}).sort()).toEqual([
        'firstName',
        'lastName',
        'username',
      ]);
    });

    it('an entry with none of them says so: null names, no review, no accused', async () => {
      expect(await row(`${tag}-SUSPENSION-page-case-kind`)).toMatchObject({
        crime: null,
        fileStatus: null,
        resolutionResult: null,
        custodyOfficer: null,
        reviews: [],
        _count: { accused: 0 },
      });
    });
  });
});
