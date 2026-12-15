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
import { StayCaseMask } from './stay-case-mask';
import {
  STAY_MAX_PAGE,
  STAY_PAGE_SIZE,
  STAY_CARD_DIMENSIONS,
  StayEntryQueryService,
  stayReadWhere,
  type StayCardFilter,
  type StayListQuery,
  type StayListStats,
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
        '/pc02_lane_e_test',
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
      mask: new StayCaseMask(new Map()),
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

  describe('"all columns" finds an entry by the code of the record it comes from', () => {
    const code = (name: string) => `${tag}-VA-${name}`;
    const incidentCode = (name: string) => `${tag}-inc-${name}`;
    let definitionId: string;
    const found = async (
      who: string,
      value: string,
      recordKind: 'CASE' | 'INCIDENT' = 'CASE',
    ) =>
      (
        await service.list(reader(who), {
          register: 'SUSPENSION',
          recordKind,
          tk: `*~${value}`,
        })
      ).items
        .map((row) => row.code.slice(`${tag}-SUSPENSION-`.length))
        .sort();

    beforeAll(async () => {
      for (const [key, name] of [
        ['normalCase', 'NORMAL'],
        ['restrictedCase', 'RESTRICTED'],
      ] as const)
        await db.case.update({
          where: { id: id[key] },
          data: { caseCode: code(name) },
        });
    });
    afterAll(async () => {
      await db.case.updateMany({
        where: { id: { in: [id.normalCase, id.restrictedCase] } },
        data: { caseCode: null, fieldDefinitionVersionId: null },
      });
      if (definitionId)
        await db.caseFieldDefinitionVersion.delete({
          where: { id: definitionId },
        });
    });

    it('a case by its code, whole or in part, whatever the letter case', async () => {
      expect(await found('caseReader', code('NORMAL'))).toEqual([
        'normal-case',
      ]);
      expect(
        await found('caseReader', code('NORMAL').toLowerCase().slice(1)),
      ).toEqual(['normal-case']);
    });

    it('an incident by its code, within the reach over incidents', async () => {
      expect(await found('caseReader', incidentCode('A'), 'INCIDENT')).toEqual([
        'incident-in-A',
      ]);
      expect(await found('caseReader', incidentCode('B'), 'INCIDENT')).toEqual(
        [],
      );
      expect(
        await found('incidentsAll', incidentCode('B'), 'INCIDENT'),
      ).toEqual(['incident-in-B']);
    });

    it('never a record the person may not read', async () => {
      expect(await found('caseReader', code('RESTRICTED'))).toEqual([]);
      expect(await found('sensitiveReader', code('RESTRICTED'))).toEqual([
        'restricted-case',
      ]);
      // No right to read cases at all.
      expect(await found('suspensionOnly', code('NORMAL'))).toEqual([]);
    });

    it('nor by a code the field policy of the case hides from the person', async () => {
      definitionId = (
        await db.caseFieldDefinitionVersion.create({
          data: {
            code: `${tag}-code-hidden`,
            status: 'PUBLISHED',
            publishedAt: new Date(),
            authorId: id.mate,
            contentHash: `${tag}-code-hidden`,
            definition: {
              fields: [],
              fieldPolicies: [{ key: 'caseCode', sensitivity: 'RESTRICTED' }],
            },
          },
        })
      ).id;
      await db.case.update({
        where: { id: id.normalCase },
        data: { fieldDefinitionVersionId: definitionId },
      });

      expect(await found('caseReader', code('NORMAL'))).toEqual([]);
      expect(await found('sensitiveReader', code('NORMAL'))).toEqual([
        'normal-case',
      ]);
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

    // "Chọn tất cả N dòng khớp bộ lọc" reads the matching rows in as few requests as the bulk commands allow (100 each).
    it('a page of the size asked for (up to 100) holds that many rows of the SAME order, and a size over 100 is 100', async () => {
      const all = await service.list(pager(), {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        pageSize: 100,
      });
      const twenty = await service.list(pager(), {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
      });
      expect(all.pageSize).toBe(100);
      expect(all.total).toBe(21);
      expect(all.items.map((r) => r.id)).toEqual([
        ...twenty.items.map((r) => r.id),
        ...(
          await service.list(pager(), {
            register: 'SUSPENSION',
            recordKind: 'INCIDENT',
            page: 2,
          })
        ).items.map((r) => r.id),
      ]);
      const tens = await service.list(pager(), {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        pageSize: 10,
        page: 3,
      });
      expect(tens.items.map((r) => r.id)).toEqual(
        all.items.slice(20, 30).map((r) => r.id),
      );
      const huge = await service.list(pager(), {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        pageSize: 5000,
      });
      expect(huge.pageSize).toBe(100);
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

    it('narrowed to one case: its entries only (the register link of a case, AC-35)', async () => {
      const page = await service.list(reader('caseReader'), {
        register: 'SUSPENSION',
        recordKind: 'CASE',
        caseId: id.normalCase,
      });
      expect(page.items.map((r) => r.code)).toEqual([
        `${tag}-SUSPENSION-normal-case`,
      ]);
      expect(page.total).toBe(1);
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
        assignedTeam: { name: `${tag} B`, status: 'ACTIVE' },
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
        assignedTeam: { name: `${tag} B`, status: 'ACTIVE' },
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

    it('a team that was stopped keeps its entries: the row and the detail still name it, with the status the screens say "(đã ngừng)" by (E-05, AC-110)', async () => {
      const stopped = await db.team.create({
        data: {
          code: `${tag}-STOP`,
          name: `${tag} stopped`,
          status: 'INACTIVE',
        },
      });
      const made = await entry('SUSPENSION', 'stopped-team', {
        assignedTeamId: stopped.id,
      });
      try {
        expect(
          (await row(`${tag}-SUSPENSION-stopped-team`)).assignedTeam,
        ).toEqual({
          name: `${tag} stopped`,
          status: 'INACTIVE',
        });
        expect(
          (await service.detail(reader(holder('ALL')), made.id)).assignedTeam,
        ).toEqual({ name: `${tag} stopped`, status: 'INACTIVE' });
      } finally {
        await db.stayEntry.deleteMany({ where: { id: made.id } });
        await db.team.delete({ where: { id: stopped.id } });
      }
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

    it('a row carries no internal column: no snapshot, no request key, no alert bookkeeping, no search shadow', async () => {
      const item = await row(`${tag}-SUSPENSION-named`);
      const keys = Object.keys(item);
      for (const internal of [
        'endSnapshot',
        'recordSnapshot',
        'mergeSnapshot',
        'requestKey',
        'alertGeneration',
        'alertedLevel',
      ])
        expect(keys).not.toContain(internal);
      expect(keys.filter((key) => key.endsWith('Bd'))).toEqual([]);
      // Exactly what the list and the form read (frontend/src/features/stay-register/types.ts, `StayListItem`): a new
      // column of the table travels only once it is named here and in the select of the list.
      expect(keys.sort()).toEqual(
        [
          ...['id', 'code', 'register', 'recordKind', 'incidentId', 'caseId'],
          ...['source', 'importBatchId', 'sequenceNo', 'status'],
          ...['previousStatus', 'previousInvestigationPhase', 'crimeId'],
          ...['crimeAbbreviation', 'content', 'receivedOn', 'occurredOn'],
          ...['severity', 'assignmentDecisionNumber', 'assignmentDecisionDate'],
          ...['prosecutionDecisionNumber', 'prosecutionDecisionDate'],
          ...['decisionNumber', 'decisionDate', 'reasonCodes'],
          ...['legalBasisClause', 'legalBasisContent', 'limitationEndsOn'],
          ...['limitationMode', 'limitationAdjustReason', 'fileStatusId'],
          ...['resolutionResultId', 'assignedTeamId', 'custodyOfficerId'],
          ...['custodyOfficerName', 'missingInfo', 'missingDecision'],
          ...['officerUnassigned', 'divergesFromRecord', 'everLinked'],
          ...['expiryConfirmed', 'note', 'restoreDecisionNumber'],
          ...['restoreDecisionDate', 'restoreBasis', 'restoreResult'],
          ...['expiryDecisionNumber', 'expiryDecisionDate', 'expiryResult'],
          ...['expiryReason', 'endedAt', 'previousEntryId', 'mergedIntoId'],
          ...['archivedAt', 'archivedById', 'createdById', 'createdAt'],
          ...['updatedAt', 'crime', 'fileStatus', 'resolutionResult'],
          ...['assignedTeam', 'custodyOfficer', 'reviews', '_count'],
        ].sort(),
      );
    });
  });

  /**
   * Filters, sorting and the default view (AC-03, AC-05, AC-06, AC-07, BR-10, BR-29). Expected values come from the
   * SPEC: the default view is the ACTIVE entries not archived, nearest limitation date first and those without one last;
   * the level of an entry is that of BR-10 (the X-month date is D minus X calendar months, cut back to the end of a
   * shorter month; from it the level holds; D itself is still red; D + 1 is "expired"), only for an ACTIVE entry of the
   * suspension register with a date that is not "not applicable".
   */
  describe('filters, sorting and the default view (AC-03, AC-05, AC-06)', () => {
    const prefix = `${tag}-flt-`;
    /** In the note of every entry of this block: the tag that keeps a list to them, without naming a code. */
    const marker = `${tag.replace(/-/g, '')}flt`;
    /** 23:59 in Vietnam on 15/01/2027. */
    const NOW = new Date('2027-01-15T16:59:00.000Z');
    const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
    const made: { crimes: string[]; directories: string[]; batch?: string } = {
      crimes: [],
      directories: [],
    };

    /** The entries of this block a person lists with `query`, every page, in the order served. */
    const listed = async (
      query: Partial<StayListQuery> = {},
      who = 'filterAll',
      now = NOW,
      svc = service,
    ): Promise<string[]> => {
      const base: StayListQuery = {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        ...query,
        tk: [`ghiChu~${marker}`, ...[query.tk ?? []].flat()],
      };
      const names: string[] = [];
      for (let page = 1; ; page++) {
        const served = await svc.list(reader(who), { ...base, page }, now);
        names.push(...served.items.map((r) => r.code.slice(prefix.length)));
        if (served.items.length < served.pageSize) {
          expect(served.total).toBe(names.length);
          return names;
        }
      }
    };
    const sorted = (names: readonly string[]) => [...names].sort();

    const DATED = [
      'expired',
      'red-today',
      'na-dated',
      'red-edge',
      'yellow-edge',
      'month-end',
      'after-month-end',
      'yellow-end',
      'green',
      'green-end',
      'none',
    ];
    const UNDATED = [
      'missing-decision',
      'missing-info',
      'na-no-date',
      'no-date',
      'no-team',
      'officer-none',
      'officer-stopped',
      'officer-typed',
      'other-attrs',
      'sev-crime',
      'team-g',
    ];
    const DEFAULT_VIEW = [...DATED, ...UNDATED];
    const without = (...names: string[]) =>
      DEFAULT_VIEW.filter((name) => !names.includes(name));

    beforeAll(async () => {
      const permissionOf = async (action: string, subject: string) =>
        (
          await db.permission.upsert({
            where: { action_subject: { action, subject } },
            update: {},
            create: { action, subject },
          })
        ).id;
      for (const [key, name] of [
        ['F', 'F'],
        ['G', 'G'],
      ])
        id[key] = (
          await db.team.create({
            data: { code: `${tag}-${key}`, name: `${tag} ${name}` },
          })
        ).id;
      for (const [name, isActive] of [
        ['filterAll', true],
        ['filterTeam', true],
        ['fOfficer', true],
        ['fOfficer2', true],
        ['stoppedOfficer', false],
      ] as const) {
        id[name] = (
          await db.user.create({
            data: {
              username: `${tag}-${name}`,
              passwordHash: 'x',
              roleId: id.role,
              isActive,
            },
          })
        ).id;
        await db.userTeam.create({ data: { userId: id[name], teamId: id.F } });
      }
      const grant = async (
        who: string,
        action: string,
        subject: string,
        reach: Reach,
      ) =>
        db.userPermissionOverride.create({
          data: {
            userId: id[who],
            permissionId: await permissionOf(action, subject),
            effect: 'GRANT',
            reach,
            reason: `${tag} spec`,
          },
        });
      await grant('filterAll', 'read', 'SuspensionEntry', 'ALL');
      await grant('filterAll', 'read', 'DiscontinuationEntry', 'ALL');
      await grant('filterAll', 'read', 'Incident', 'ALL');
      await grant('filterTeam', 'read', 'SuspensionEntry', 'TEAM');
      await grant('filterTeam', 'read', 'Incident', 'ALL');
      await authz.refresh();

      for (const n of [1, 2])
        made.crimes.push(
          (
            await db.crime.create({
              data: {
                code: `${tag}-C${n}`,
                name: `${tag} crime ${n}`,
                articleNo: 9200 + n,
                chapter: 'XVI',
              },
            })
          ).id,
        );
      const directory = async (type: string, key: string) => {
        const created = await db.directory.create({
          data: { type, code: `${tag}-flt-${key}`, name: `${tag} ${key}` },
        });
        made.directories.push(created.id);
        return created.id;
      };
      id.FS1 = await directory('STAY_FILE_STATUS', 'FS1');
      id.FS2 = await directory('STAY_FILE_STATUS', 'FS2');
      id.R1 = await directory('STAY_RESOLUTION_RESULT', 'R1');
      id.R2 = await directory('STAY_RESOLUTION_RESULT', 'R2');
      made.batch = (
        await db.stayImportBatch.create({
          data: {
            kind: 'EXCEL',
            register: 'SUSPENSION',
            createdById: id.filterAll,
          },
        })
      ).id;
      id.incidentF = (
        await db.incident.create({
          data: {
            code: `${tag}-inc-F`,
            name: `${tag} incident F`,
            status: 'TAM_DINH_CHI',
            createdById: id.fOfficer,
            investigatorId: id.fOfficer,
            assignedTeamId: id.F,
            ngayDeXuat: new Date(),
          } as never,
        })
      ).id;

      const rows: Record<
        string,
        Partial<Prisma.StayEntryUncheckedCreateInput>
      > = {
        expired: { limitationEndsOn: day('2027-01-14') },
        'red-today': { limitationEndsOn: day('2027-01-15') },
        'na-dated': {
          limitationEndsOn: day('2027-01-20'),
          limitationMode: 'NOT_APPLICABLE',
        },
        'red-edge': { limitationEndsOn: day('2027-04-15') },
        'yellow-edge': { limitationEndsOn: day('2027-04-16') },
        'month-end': { limitationEndsOn: day('2027-05-31') },
        'after-month-end': { limitationEndsOn: day('2027-06-01') },
        'yellow-end': { limitationEndsOn: day('2027-07-15') },
        green: { limitationEndsOn: day('2027-07-16') },
        'green-end': { limitationEndsOn: day('2028-01-15') },
        none: { limitationEndsOn: day('2028-01-16') },
        'no-date': {},
        'na-no-date': { limitationMode: 'NOT_APPLICABLE' },
        'sev-crime': {
          severity: 'RAT_NGHIEM_TRONG',
          crimeId: made.crimes[0],
          fileStatusId: id.FS1,
          resolutionResultId: id.R1,
          source: 'EXCEL',
          importBatchId: made.batch,
          decisionDate: day('2026-03-10'),
        },
        'other-attrs': {
          severity: 'IT_NGHIEM_TRONG',
          crimeId: made.crimes[1],
          fileStatusId: id.FS2,
          resolutionResultId: id.R2,
          source: 'FROM_INCIDENT',
          incidentId: id.incidentF,
          everLinked: true,
          decisionDate: day('2026-03-11'),
          custodyOfficerId: id.fOfficer2,
        },
        'missing-decision': { missingDecision: true },
        'missing-info': { missingInfo: true },
        'officer-none': { custodyOfficerId: null },
        'officer-typed': {
          custodyOfficerId: null,
          custodyOfficerName: 'Typed Name',
          officerUnassigned: true,
          content: 'Cướp giật xe máy',
        },
        'officer-stopped': {
          custodyOfficerId: id.stoppedOfficer,
          content: 'Cướp giật dây chuyền',
        },
        'no-team': { assignedTeamId: null },
        'team-g': {
          assignedTeamId: id.G,
          custodyOfficerId: null,
          content: 'Cướp giật túi xách',
        },
        restored: {
          status: 'RESTORED',
          endedAt: new Date(),
          limitationEndsOn: day('2027-02-01'),
        },
        'expired-status': { status: 'EXPIRED', endedAt: new Date() },
        archived: {
          status: 'RESTORED',
          endedAt: new Date(),
          archivedAt: new Date(),
        },
        'case-kind': {
          recordKind: 'CASE',
          limitationEndsOn: day('2027-02-01'),
        },
        'disc-dated': {
          register: 'DISCONTINUATION',
          recordKind: 'CASE',
          limitationEndsOn: day('2027-02-01'),
        },
      };
      for (const [name, data] of Object.entries(rows)) {
        const created = await db.stayEntry.create({
          data: {
            code: `${prefix}${name}`,
            note: marker,
            register: 'SUSPENSION',
            recordKind: 'INCIDENT',
            source: 'MANUAL',
            assignedTeamId: id.F,
            custodyOfficerId: id.fOfficer,
            ...data,
          },
        });
        id[`flt-${name}`] = created.id;
      }
      await db.stayImportBatchRow.createMany({
        data: [
          ['sev-crime', 'ADDED'],
          ['missing-info', 'UPDATED'],
          ['missing-decision', 'SKIPPED'],
        ].map(([name, action]) => ({
          batchId: made.batch!,
          entryId: id[`flt-${name}`],
          action: action as 'ADDED' | 'UPDATED' | 'SKIPPED',
        })),
      });
    });

    afterAll(async () => {
      await db.stayEntry.deleteMany({
        where: { code: { startsWith: prefix } },
      });
      if (made.batch)
        await db.stayImportBatch.deleteMany({ where: { id: made.batch } });
      await db.crime.deleteMany({ where: { id: { in: made.crimes } } });
      await db.directory.deleteMany({
        where: { id: { in: made.directories } },
      });
    });

    it('by default: ACTIVE entries not archived, the nearest limitation date first, those without one last, then by code', async () => {
      expect(await listed()).toEqual(DEFAULT_VIEW);
    });

    it('the record status: the statuses asked for replace the default', async () => {
      expect(sorted(await listed({ status: ['RESTORED', 'EXPIRED'] }))).toEqual(
        ['expired-status', 'restored'],
      );
      expect(sorted(await listed({ status: ['ACTIVE', 'RESTORED'] }))).toEqual(
        sorted([...DEFAULT_VIEW, 'restored']),
      );
      expect(await listed({ archived: true })).toEqual(['archived']);
    });

    it('a search tag on the status decides the status itself: the default ACTIVE does not empty it', async () => {
      expect(await listed({ tk: ['trangThai~RESTORED'] })).toEqual([
        'restored',
      ]);
      expect(await listed({ tk: ['trangThai~EXPIRED'] })).toEqual([
        'expired-status',
      ]);
      expect(sorted(await listed({ tk: ['trangThai~ACTIVE'] }))).toEqual(
        sorted(DEFAULT_VIEW),
      );
      // A status filter given as well still holds: both must.
      expect(
        await listed({ status: ['EXPIRED'], tk: ['trangThai~RESTORED'] }),
      ).toEqual([]);
    });

    it('a search by code finds the entry whatever its status (the row pinned after a save), still not an archived one on the live list', async () => {
      expect(await listed({ tk: [`ma~${prefix}restored`] })).toEqual([
        'restored',
      ]);
      expect(await listed({ tk: [`ma~${prefix}expired-status`] })).toEqual([
        'expired-status',
      ]);
      expect(await listed({ tk: [`ma~${prefix}archived`] })).toEqual([]);
      // A search on another column keeps the default view.
      expect(await listed({ tk: ['noiDung~cuop giat'] })).toEqual([
        'officer-stopped',
        'officer-typed',
        'team-g',
      ]);
    });

    it('the kind of record and the register keep to themselves', async () => {
      expect(await listed({ recordKind: 'CASE' })).toEqual(['case-kind']);
      expect(
        await listed({ register: 'DISCONTINUATION', recordKind: 'CASE' }),
      ).toEqual(['disc-dated']);
    });

    describe('the alert level, turned into a range of limitation dates (BR-10)', () => {
      it.each([
        ['EXPIRED', ['expired']],
        ['RED', ['red-today', 'red-edge']],
        [
          'YELLOW',
          ['yellow-edge', 'month-end', 'after-month-end', 'yellow-end'],
        ],
        ['GREEN', ['green', 'green-end']],
        ['NONE', ['none']],
      ] as const)('%s at 23:59 on 15/01/2027', async (level, expected) => {
        expect(await listed({ alertLevel: [level] })).toEqual(expected);
      });

      it('several levels at once are their union; "not applicable" and undated entries have none', async () => {
        expect(
          sorted(await listed({ alertLevel: ['EXPIRED', 'RED'] })),
        ).toEqual(sorted(['expired', 'red-today', 'red-edge']));
        const every = await listed({
          alertLevel: ['NONE', 'GREEN', 'YELLOW', 'RED', 'EXPIRED'],
        });
        expect(sorted(every)).toEqual(sorted(without('na-dated', ...UNDATED)));
      });

      it('at 00:00 in Vietnam the day turns: D is expired from D + 1, and the red date moves by one day', async () => {
        const midnight = new Date('2027-01-15T17:00:00.000Z');
        expect(
          await listed({ alertLevel: ['EXPIRED'] }, 'filterAll', midnight),
        ).toEqual(['expired', 'red-today']);
        expect(
          await listed({ alertLevel: ['RED'] }, 'filterAll', midnight),
        ).toEqual(['red-edge', 'yellow-edge']);
      });

      it('a threshold date cut back to the end of a shorter month still counts from that day (AC-49: 31/05 minus 3 months is 28/02)', async () => {
        const feb28 = new Date('2027-02-28T05:00:00.000Z');
        const at = (level: 'RED' | 'YELLOW' | 'GREEN' | 'NONE') =>
          listed({ alertLevel: [level] }, 'filterAll', feb28);
        expect(await at('RED')).toEqual([
          'red-edge',
          'yellow-edge',
          'month-end',
        ]);
        // 31/08 minus 6 months is 28/02 too; 29/02/2028 minus 12 months is 28/02/2027.
        expect(await at('YELLOW')).toEqual([
          'after-month-end',
          'yellow-end',
          'green',
        ]);
        expect(await at('GREEN')).toEqual(['green-end', 'none']);
        expect(await at('NONE')).toEqual([]);
      });

      it('only for the ACTIVE entries of the suspension register (BR-29)', async () => {
        expect(
          await listed({ status: ['RESTORED'], alertLevel: ['RED'] }),
        ).toEqual([]);
        expect(
          await listed({
            register: 'DISCONTINUATION',
            recordKind: 'CASE',
            alertLevel: ['RED'],
          }),
        ).toEqual([]);
        expect(
          await listed({ recordKind: 'CASE', alertLevel: ['RED'] }),
        ).toEqual(['case-kind']);
      });

      it('reads the thresholds of the settings at each request: a change holds from the next read', async () => {
        const thresholds: Record<string, string> = {
          [SETTINGS_KEY.CANH_BAO_THOI_HIEU_XANH_THANG]: '24',
          [SETTINGS_KEY.CANH_BAO_THOI_HIEU_VANG_THANG]: '12',
          [SETTINGS_KEY.CANH_BAO_THOI_HIEU_DO_THANG]: '6',
        };
        const changed = new Proxy(db, {
          get(target, property, receiver) {
            if (property !== 'systemSetting')
              return Reflect.get(target, property, receiver) as unknown;
            return new Proxy(target.systemSetting, {
              get(setting, method, settingReceiver) {
                if (method !== 'findMany')
                  return Reflect.get(
                    setting,
                    method,
                    settingReceiver,
                  ) as unknown;
                return async (args: { where: { key: { in: string[] } } }) => [
                  ...(await setting.findMany(args as never)).filter(
                    (r) => !(r.key in thresholds),
                  ),
                  ...args.where.key.in
                    .filter((key) => key in thresholds)
                    .map((key) => ({ key, value: thresholds[key] })),
                ];
              },
            });
          },
        });
        const svc = new StayEntryQueryService(
          changed as unknown as PrismaService,
        );
        const at = (level: 'RED' | 'YELLOW' | 'GREEN') =>
          listed({ alertLevel: [level] }, 'filterAll', NOW, svc);
        expect(await at('RED')).toEqual([
          'red-today',
          'red-edge',
          'yellow-edge',
          'month-end',
          'after-month-end',
          'yellow-end',
        ]);
        expect(await at('YELLOW')).toEqual(['green', 'green-end']);
        expect(await at('GREEN')).toEqual(['none']);
      });
    });

    it('the run of an import lists its entries whatever their status since, archived or not (AC-65)', async () => {
      const ended = ['restored', 'expired-status', 'archived'];
      await db.stayImportBatchRow.createMany({
        data: ended.map((name) => ({
          batchId: made.batch!,
          entryId: id[`flt-${name}`],
          action: 'ADDED' as const,
        })),
      });
      try {
        const importBatchId = [made.batch!];
        expect(sorted(await listed({ importBatchId }))).toEqual(
          sorted([...ended, 'missing-info', 'sev-crime']),
        );
        // What is chosen with the run still narrows it.
        expect(
          sorted(await listed({ importBatchId, status: ['RESTORED'] })),
        ).toEqual(['archived', 'restored']);
        expect(await listed({ importBatchId, archived: true })).toEqual([
          'archived',
        ]);
      } finally {
        await db.stayImportBatchRow.deleteMany({
          where: {
            batchId: made.batch!,
            entryId: { in: ended.map((name) => id[`flt-${name}`]) },
          },
        });
      }
    });

    it.each([
      ['severity', { severity: ['RAT_NGHIEM_TRONG'] }, ['sev-crime']],
      [
        'several severities',
        { severity: ['RAT_NGHIEM_TRONG', 'IT_NGHIEM_TRONG'] },
        ['other-attrs', 'sev-crime'],
      ],
      ['the source', { source: ['EXCEL'] }, ['sev-crime']],
      ['another source', { source: ['FROM_INCIDENT'] }, ['other-attrs']],
      [
        'the decision date from',
        { decisionDateFrom: '2026-03-11' },
        ['other-attrs'],
      ],
      ['the decision date to', { decisionDateTo: '2026-03-10' }, ['sev-crime']],
      [
        'one decision day',
        { decisionDateFrom: '2026-03-10', decisionDateTo: '2026-03-10' },
        ['sev-crime'],
      ],
      [
        'the limitation dates, both bounds included',
        { limitationEndsFrom: '2027-04-15', limitationEndsTo: '2027-05-31' },
        ['month-end', 'red-edge', 'yellow-edge'],
      ],
      ['linked to a record', { linked: true }, ['other-attrs']],
      [
        'limitation not computed (a "not applicable" one is not that)',
        { limitationUncomputed: true },
        without(...DATED, 'na-no-date'),
      ],
      ['missing decision', { missingDecision: true }, ['missing-decision']],
      ['missing information', { missingInfo: true }, ['missing-info']],
      [
        'no officer, an officer typed as text, or an officer who stopped',
        { officerMissing: true },
        ['officer-none', 'officer-stopped', 'officer-typed', 'team-g'],
      ],
      ['no custody team', { noTeam: true }, ['no-team']],
    ] as const)('filters by %s', async (_what, query, expected) => {
      expect(sorted(await listed(query as Partial<StayListQuery>))).toEqual(
        sorted(expected),
      );
    });

    it('filters by the ids of a chosen value: article, team, officer, file status, result, import batch', async () => {
      expect(await listed({ crimeId: [made.crimes[0]] })).toEqual([
        'sev-crime',
      ]);
      expect(await listed({ assignedTeamId: [id.G] })).toEqual(['team-g']);
      expect(sorted(await listed({ assignedTeamId: [id.F] }))).toEqual(
        sorted(without('no-team', 'team-g')),
      );
      expect(await listed({ custodyOfficerId: [id.fOfficer2] })).toEqual([
        'other-attrs',
      ]);
      expect(await listed({ fileStatusId: [id.FS2] })).toEqual(['other-attrs']);
      expect(await listed({ resolutionResultId: [id.R1] })).toEqual([
        'sev-crime',
      ]);
      // The batch that created an entry and the one that updated it; a row it skipped is not one of its entries.
      expect(sorted(await listed({ importBatchId: [made.batch!] }))).toEqual([
        'missing-info',
        'sev-crime',
      ]);
    });

    it.each([
      'linked',
      'limitationUncomputed',
      'missingDecision',
      'missingInfo',
      'officerMissing',
      'noTeam',
    ] as const)(
      'the yes/no filter %s set to "no" lists exactly the rest',
      async (key) => {
        const yes = await listed({ [key]: true });
        const no = await listed({ [key]: false });
        expect(yes.filter((name) => no.includes(name))).toEqual([]);
        expect(sorted([...yes, ...no])).toEqual(sorted(DEFAULT_VIEW));
      },
    );

    it('filters, search tags and the reach all hold together', async () => {
      const query: Partial<StayListQuery> = {
        officerMissing: true,
        tk: ['noiDung~cuop giat'],
      };
      expect(sorted(await listed(query))).toEqual([
        'officer-stopped',
        'officer-typed',
        'team-g',
      ]);
      // Team F at reach TEAM: never the entry of team G, never one without a team.
      expect(sorted(await listed(query, 'filterTeam'))).toEqual([
        'officer-stopped',
        'officer-typed',
      ]);
      expect(await listed({ noTeam: true }, 'filterTeam')).toEqual([]);
      expect(await listed({ assignedTeamId: [id.G] }, 'filterTeam')).toEqual(
        [],
      );
      expect(await listed({ officerMissing: true }, 'nobody')).toEqual([]);
    });

    /**
     * The cards of AC-04: each one is a filter of the list (`filter`), and its number is the number of rows the list
     * shows when it is clicked with the other filters on. Clicking a card replaces what the cards stand for (the tab
     * "Đã lưu trữ", the status, the alert level, linked or not) and keeps every other filter and search tag.
     * "Quá kỳ rà soát" (Task 77) is the filter `reviewOverdue`: its fixed number depends on when the fixtures were
     * written (an entry with neither a review nor a decision date is judged from its day of creation), so its numbers
     * are read off fixtures of their own in `stay-review-filters.database.spec.ts`; here it is held to the rule that
     * holds for every card, its number is the rows its filter lists.
     */
    describe('the cards (AC-04, AC-75)', () => {
      const CARD_KEYS = [
        'active',
        'expiringSoon',
        'expired',
        'reviewOverdue',
        'unlinked',
        'restored',
        'archived',
      ];
      const stats = (query: Partial<StayListQuery> = {}, who = 'filterAll') =>
        service.listStats(
          reader(who),
          {
            register: 'SUSPENSION',
            recordKind: 'INCIDENT',
            ...query,
            tk: [`ghiChu~${marker}`, ...[query.tk ?? []].flat()],
          },
          NOW,
        );
      /** The numbers of the cards the fixtures here fix by the SPEC: every card but "Quá kỳ rà soát" (see above). */
      const counts = (served: StayListStats) =>
        Object.fromEntries(
          served.cards
            .filter((card) => card.key !== 'reviewOverdue')
            .map((card) => [card.key, card.count]),
        );
      /** The query of the list once a card is clicked: the card's filter instead of what the cards stand for. */
      const clicked = (
        query: Partial<StayListQuery>,
        filter: StayCardFilter,
      ): Partial<StayListQuery> => {
        const rest: Partial<StayListQuery> = { ...query };
        delete rest.archived;
        delete rest.status;
        delete rest.alertLevel;
        delete rest.linked;
        delete rest.reviewOverdue;
        return { ...rest, ...filter };
      };
      /** At 23:59 on 15/01/2027, read off the fixtures of this block (SPEC BR-10, AC-03, AC-04). */
      const BY_THE_SPEC = {
        active: 22,
        expiringSoon: 8,
        expired: 1,
        unlinked: 21,
        restored: 1,
        archived: 1,
      };

      it('counts each card as the SPEC defines it, in the order of AC-04, and the two kinds of record', async () => {
        const served = await stats();
        expect(served.cards.map((card) => card.key)).toEqual(CARD_KEYS);
        expect(counts(served)).toEqual(BY_THE_SPEC);
        expect(served.recordKinds).toEqual({ INCIDENT: 22, CASE: 1 });
      });

      it('each card is the filter that lists its rows: "Đã hết thời hiệu" is the alert level, not the ended status', async () => {
        const filterOf = (key: string) =>
          stats().then(
            (served) => served.cards.find((card) => card.key === key)!.filter,
          );
        expect(await listed(clicked({}, (await filterOf('expired'))!))).toEqual(
          ['expired'],
        );
        expect(
          sorted(await listed(clicked({}, (await filterOf('expiringSoon'))!))),
        ).toEqual(
          sorted([
            'red-today',
            'red-edge',
            'yellow-edge',
            'month-end',
            'after-month-end',
            'yellow-end',
            'green',
            'green-end',
          ]),
        );
        expect(
          await listed(clicked({}, (await filterOf('restored'))!)),
        ).toEqual(['restored']);
        expect(
          await listed(clicked({}, (await filterOf('archived'))!)),
        ).toEqual(['archived']);
        expect(
          await listed(clicked({}, (await filterOf('unlinked'))!)),
        ).toEqual(without('other-attrs'));
      });

      it('"Quá kỳ rà soát" is the filter of the overdue reviews, and its number is the rows that filter lists', async () => {
        const served = await stats();
        const card = served.cards.find((c) => c.key === 'reviewOverdue')!;
        expect(card.filter).toEqual({ reviewOverdue: true });
        expect(card.count).toBe(
          (await listed(clicked({}, card.filter!))).length,
        );
      });

      it.each<[string, () => Partial<StayListQuery>]>([
        ['no other filter', () => ({})],
        [
          'a filter and a search tag',
          () => ({ officerMissing: true, tk: ['noiDung~cuop giat'] }),
        ],
        [
          'a range of limitation dates and a team',
          () => ({
            limitationEndsFrom: '2027-01-01',
            limitationEndsTo: '2027-12-31',
            assignedTeamId: [id.F],
          }),
        ],
        [
          'filters the cards stand for, already chosen (a card replaces them)',
          () => ({
            status: ['RESTORED'],
            alertLevel: ['RED'],
            linked: true,
            archived: true,
          }),
        ],
        [
          'a search tag that decides the status itself',
          () => ({ tk: ['trangThai~RESTORED'] }),
        ],
      ])(
        'with %s, every card counts exactly the rows the list shows when it is clicked',
        async (_what, queryOf) => {
          const query = queryOf();
          const served = await stats(query);
          for (const card of served.cards) {
            const rows = (await listed(clicked(query, card.filter!))).length;
            expect({ key: card.key, count: card.count }).toEqual({
              key: card.key,
              count: rows,
            });
          }
          for (const kind of ['INCIDENT', 'CASE'] as const)
            expect({ kind, count: served.recordKinds[kind] }).toEqual({
              kind,
              count: (await listed({ ...query, recordKind: kind })).length,
            });
        },
      );

      it('a card replaces the filters the cards stand for: chosen ones do not change its number', async () => {
        const chosen = await stats({
          status: ['RESTORED'],
          alertLevel: ['RED'],
          linked: true,
          archived: true,
        });
        expect(counts(chosen)).toEqual(BY_THE_SPEC);
        // The two kinds of record count the list as it is filtered now.
        expect(chosen.recordKinds).toEqual({ INCIDENT: 0, CASE: 0 });
      });

      it('never counts an entry the reader may not see (AC-75)', async () => {
        // Team F at reach TEAM: not the entry of team G, not the one without a team.
        const team = await stats({}, 'filterTeam');
        expect(counts(team)).toEqual({
          ...BY_THE_SPEC,
          active: 20,
          unlinked: 19,
        });
        expect(team.recordKinds).toEqual({ INCIDENT: 20, CASE: 1 });
        for (const card of team.cards)
          if (card.filter)
            expect({ key: card.key, count: card.count }).toEqual({
              key: card.key,
              count: (await listed(clicked({}, card.filter), 'filterTeam'))
                .length,
            });
        const nobody = await stats({}, 'nobody');
        expect(nobody.cards.every((card) => card.count === 0)).toBe(true);
        expect(nobody.recordKinds).toEqual({ INCIDENT: 0, CASE: 0 });
      });
    });

    describe('the discontinuation register: its own cards and its words, no alert (S-03, AC-10, AC-97)', () => {
      const dscPrefix = `${tag}-dsc-`;
      const dscMarker = `${tag.replace(/-/g, '')}dsc`;
      const CARD_KEYS = [
        'active',
        'running',
        'expired',
        'unlinked',
        'restored',
        'archived',
      ];
      const stats = (query: Partial<StayListQuery> = {}, who = 'dscReader') =>
        service.listStats(
          reader(who),
          {
            register: 'DISCONTINUATION',
            recordKind: 'CASE',
            ...query,
            tk: [`ghiChu~${dscMarker}`, ...[query.tk ?? []].flat()],
          },
          NOW,
        );
      const dscListed = async (
        query: Partial<StayListQuery> = {},
        who = 'dscReader',
      ): Promise<string[]> => {
        const names: string[] = [];
        for (let page = 1; ; page++) {
          const served = await service.list(
            reader(who),
            {
              register: 'DISCONTINUATION',
              recordKind: 'CASE',
              ...query,
              tk: [`ghiChu~${dscMarker}`, ...[query.tk ?? []].flat()],
              page,
            },
            NOW,
          );
          names.push(
            ...served.items.map((r) => r.code.slice(dscPrefix.length)),
          );
          if (served.items.length < served.pageSize) return names;
        }
      };
      const countsOf = (served: StayListStats) =>
        Object.fromEntries(served.cards.map((card) => [card.key, card.count]));

      beforeAll(async () => {
        const permissionOf = async (action: string, subject: string) =>
          (
            await db.permission.upsert({
              where: { action_subject: { action, subject } },
              update: {},
              create: { action, subject },
            })
          ).id;
        id.dscReader = (
          await db.user.create({
            data: {
              username: `${tag}-dscReader`,
              passwordHash: 'x',
              roleId: id.role,
              isActive: true,
            },
          })
        ).id;
        await db.userTeam.create({
          data: { userId: id.dscReader, teamId: id.F },
        });
        for (const subject of ['DiscontinuationEntry', 'Case'])
          await db.userPermissionOverride.create({
            data: {
              userId: id.dscReader,
              permissionId: await permissionOf('read', subject),
              effect: 'GRANT',
              reach: 'ALL',
              reason: `${tag} spec`,
            },
          });
        await authz.refresh();
        // 15/01/2027 is the day of NOW in Vietnam: a limitation ending today is still running, the day before is not.
        const rows: Record<
          string,
          Partial<Prisma.StayEntryUncheckedCreateInput>
        > = {
          'run-far': { limitationEndsOn: day('2030-06-01') },
          'run-today': { limitationEndsOn: day('2027-01-15') },
          'run-linked': {
            limitationEndsOn: day('2028-01-01'),
            caseId: id.normalCase,
            everLinked: true,
          },
          'exp-yesterday': { limitationEndsOn: day('2027-01-14') },
          'exp-old': { limitationEndsOn: day('2020-01-01') },
          'not-applicable': {
            limitationEndsOn: day('2020-01-01'),
            limitationMode: 'NOT_APPLICABLE',
          },
          'no-date': {},
          restored: {
            status: 'RESTORED',
            endedAt: new Date(),
            limitationEndsOn: day('2020-01-01'),
          },
          archived: {
            status: 'RESTORED',
            endedAt: new Date(),
            archivedAt: new Date(),
          },
        };
        for (const [name, data] of Object.entries(rows))
          await db.stayEntry.create({
            data: {
              code: `${dscPrefix}${name}`,
              note: dscMarker,
              register: 'DISCONTINUATION',
              recordKind: 'CASE',
              source: 'MANUAL',
              assignedTeamId: id.F,
              ...data,
            },
          });
        // The same marker in the other register: no card of this one counts it.
        await db.stayEntry.create({
          data: {
            code: `${dscPrefix}other-register`,
            note: dscMarker,
            register: 'SUSPENSION',
            recordKind: 'CASE',
            source: 'MANUAL',
            assignedTeamId: id.F,
            limitationEndsOn: day('2020-01-01'),
          },
        });
      });

      afterAll(async () => {
        await db.stayEntry.deleteMany({
          where: { code: { startsWith: dscPrefix } },
        });
      });

      it('has its own six cards, in the order of S-03, and no card of an alert level or of an overdue review', async () => {
        const served = await stats();
        expect(served.cards.map((card) => card.key)).toEqual(CARD_KEYS);
        expect(countsOf(served)).toEqual({
          active: 7,
          running: 3,
          expired: 2,
          unlinked: 6,
          restored: 1,
          archived: 1,
        });
        // The discontinuation register holds cases only.
        expect(served.recordKinds).toEqual({ INCIDENT: 0, CASE: 7 });
      });

      it('"Còn thời hiệu" and "Đã hết thời hiệu" are the ACTIVE entries by their last day, a day that is today still running', async () => {
        const filterOf = async (key: string) =>
          (await stats()).cards.find((card) => card.key === key)!.filter!;
        expect(sorted(await dscListed(await filterOf('running')))).toEqual(
          sorted(['run-far', 'run-today', 'run-linked']),
        );
        expect(sorted(await dscListed(await filterOf('expired')))).toEqual(
          sorted(['exp-yesterday', 'exp-old']),
        );
      });

      it('"Không áp dụng thời hiệu" and an entry without a date are in neither limitation card', async () => {
        const running = await dscListed({ limitationState: ['RUNNING'] });
        const expired = await dscListed({ limitationState: ['EXPIRED'] });
        for (const name of ['not-applicable', 'no-date', 'restored']) {
          expect(running).not.toContain(name);
          expect(expired).not.toContain(name);
        }
        expect(
          sorted(await dscListed({ limitationState: ['RUNNING', 'EXPIRED'] })),
        ).toEqual(sorted([...running, ...expired]));
      });

      it.each<[string, () => Partial<StayListQuery>]>([
        ['no other filter', () => ({})],
        [
          'a range of limitation dates',
          () => ({
            limitationEndsFrom: '2027-01-01',
            limitationEndsTo: '2031-01-01',
          }),
        ],
        [
          'filters the cards stand for, already chosen (a card replaces them)',
          () => ({
            status: ['RESTORED'],
            limitationState: ['EXPIRED'],
            linked: true,
            archived: true,
          }),
        ],
      ])(
        'with %s, every card counts exactly the rows the list shows when it is clicked',
        async (_what, queryOf) => {
          const query = queryOf();
          const served = await stats(query);
          for (const card of served.cards) {
            const rest: Partial<StayListQuery> = { ...query };
            for (const dimension of STAY_CARD_DIMENSIONS)
              delete rest[dimension];
            expect({
              key: card.key,
              count: card.count,
            }).toEqual({
              key: card.key,
              count: (await dscListed({ ...rest, ...card.filter! })).length,
            });
          }
        },
      );

      it('a reader of the suspension register only reads nothing of it, and the other way round (AC-74)', async () => {
        const wrong = await stats({}, 'suspensionOnly');
        expect(wrong.cards.every((card) => card.count === 0)).toBe(true);
        expect(wrong.recordKinds).toEqual({ INCIDENT: 0, CASE: 0 });
        const mine = await service.listStats(
          reader('discontinuationOnly'),
          { register: 'SUSPENSION', recordKind: 'INCIDENT' },
          NOW,
        );
        expect(mine.cards.every((card) => card.count === 0)).toBe(true);
      });

      it('an alert level asked of the discontinuation register finds nothing: it has none (BR-29)', async () => {
        expect(
          await dscListed({
            alertLevel: ['EXPIRED', 'RED', 'YELLOW', 'GREEN', 'NONE'],
          }),
        ).toEqual([]);
      });
    });

    describe('sorting by a column, empty values last (AC-03, AC-05)', () => {
      it('by decision date, either way, the entries without one after', async () => {
        const asc = await listed({ sortBy: 'decisionDate', sortOrder: 'asc' });
        expect(asc.slice(0, 2)).toEqual(['sev-crime', 'other-attrs']);
        const desc = await listed({
          sortBy: 'decisionDate',
          sortOrder: 'desc',
        });
        expect(desc.slice(0, 2)).toEqual(['other-attrs', 'sev-crime']);
        expect(sorted(desc)).toEqual(sorted(DEFAULT_VIEW));
      });

      it('by limitation date descending: the latest first, the undated still last', async () => {
        const desc = await listed({
          sortBy: 'limitationEndsOn',
          sortOrder: 'desc',
        });
        expect(desc.slice(0, DATED.length)).toEqual([...DATED].reverse());
        expect(sorted(desc.slice(DATED.length))).toEqual(sorted(UNDATED));
      });

      it('by code, the two directions are the reverse of each other; a column given alone sorts ascending', async () => {
        const asc = await listed({ sortBy: 'code' });
        const desc = await listed({ sortBy: 'code', sortOrder: 'desc' });
        expect(desc).toEqual([...asc].reverse());
        expect(sorted(asc)).toEqual(sorted(DEFAULT_VIEW));
      });

      it('a column that cannot be sorted on falls back to the default order', async () => {
        expect(await listed({ sortBy: 'recordSnapshot' })).toEqual(
          DEFAULT_VIEW,
        );
      });

      it('a page boundary never repeats or drops a row, whatever the order', async () => {
        for (const sortBy of ['severity', 'decisionDate', 'status']) {
          const names = await listed({ sortBy });
          expect(new Set(names).size).toBe(DEFAULT_VIEW.length);
        }
      });
    });
  });
});
