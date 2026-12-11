import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import {
  actionConditions,
  recordInScope,
  recordReadable,
  scopeConditions,
} from '../common/utils/scope-filter.util';
import { AuthzService } from '../authz/authz.service';
import { AuthzScopeService } from '../authz/authz-scope.service';
import { setEnforcement } from '../authz/enforcement';
import { readersOf } from '../authz/record-readers';

/**
 * The two register subjects under permissions by team ENFORCED, from stored personal grants to the rows a real query
 * on `stay_entries` returns, on PostgreSQL: `AuthzService` loading the configuration, the registered
 * `AuthzScopeService`, the record helpers and the readers of a notice.
 *
 * Expected values come from SPEC BR-18, BR-28, G-07 and AC-96, not from running the code:
 *   OWN        the entries whose custody officer is the person (and that have a custody team);
 *   TEAM       the entries of exactly the person's team, not of the team under it;
 *   TEAM_OWN   both of the above;
 *   TEAM_TREE  the entries of the team and of the team under it; never an entry kept for another team by a member;
 *   ALL        every entry, including those without a custody team, which nobody below ALL sees.
 * Holding one register gives nothing over the other.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

const REGISTERS = [
  { register: 'SUSPENSION', subject: 'SuspensionEntry' },
  { register: 'DISCONTINUATION', subject: 'DiscontinuationEntry' },
] as const;
const REACHES = ['OWN', 'TEAM', 'TEAM_OWN', 'TEAM_TREE', 'ALL'] as const;
type Reach = (typeof REACHES)[number];

run(
  'stay register entries under permissions by team, end to end on PostgreSQL',
  () => {
    jest.setTimeout(60_000);
    let db: PrismaClient;
    let pg: Client;
    let authz: AuthzService;
    let scopes: AuthzScopeService;
    const tag = `ses-${randomUUID().slice(0, 8)}`;
    const id: Record<string, string> = {};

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

    /** The entries of both registers; `mine-*` entries are kept by the person who holds each reach. */
    const SHARED: Record<
      string,
      { team: string | null; officer: string | null }
    > = {
      'in-A-by-mate': { team: 'A', officer: 'mate' },
      'in-A-by-nobody': { team: 'A', officer: null },
      'in-A1-by-junior': { team: 'A1', officer: 'junior' },
      'in-B-by-other': { team: 'B', officer: 'other' },
      'in-B-by-mate': { team: 'B', officer: 'mate' },
      'no-team-by-mate': { team: null, officer: 'mate' },
      'no-team-by-nobody': { team: null, officer: null },
    };
    const holder = (reach: Reach) => `holds-${reach}`;
    const entry = async (
      register: 'SUSPENSION' | 'DISCONTINUATION',
      name: string,
      team: string | null,
      officer: string | null,
    ) =>
      db.stayEntry.create({
        data: {
          code: `${tag}-${register}-${name}`,
          register,
          recordKind: 'CASE',
          source: 'MANUAL',
          assignedTeamId: team ? id[team] : null,
          custodyOfficerId: officer ? id[officer] : null,
        },
      });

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
      for (const { subject } of REGISTERS) {
        for (const action of ['read', 'edit', 'restore']) {
          perm[`${action}:${subject}`] = (
            await db.permission.upsert({
              where: { action_subject: { action, subject } },
              update: {},
              create: { action, subject },
            })
          ).id;
        }
      }
      // The role holds nothing about the registers: only the personal grants below give that.
      id.role = (await db.role.create({ data: { name: `${tag}-officer` } })).id;
      const people = [
        'mate',
        'junior',
        'other',
        ...REACHES.map(holder),
        'suspensionOnly',
        'discontinuationOnly',
        'restorer',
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
      await db.userTeam.createMany({
        data: [
          ...[
            'mate',
            ...REACHES.map(holder),
            'suspensionOnly',
            'discontinuationOnly',
            'restorer',
          ].map((name) => ({ userId: id[name], teamId: id.A })),
          { userId: id.junior, teamId: id.A1 },
          { userId: id.other, teamId: id.B },
        ],
      });
      // A personal grant is measured from every team of the person: team A here.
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
        for (const { subject } of REGISTERS) {
          await grant(holder(reach), `read:${subject}`, reach);
          await grant(holder(reach), `edit:${subject}`, reach);
        }
      }
      await grant('suspensionOnly', 'read:SuspensionEntry', 'ALL');
      await grant('discontinuationOnly', 'read:DiscontinuationEntry', 'ALL');
      await grant('restorer', 'read:SuspensionEntry', 'ALL');
      await grant('restorer', 'restore:SuspensionEntry', 'TEAM_TREE');

      for (const { register } of REGISTERS) {
        for (const [name, e] of Object.entries(SHARED))
          await entry(register, name, e.team, e.officer);
        for (const reach of REACHES) {
          await entry(register, `mine-in-B-${reach}`, 'B', holder(reach));
          await entry(register, `mine-no-team-${reach}`, null, holder(reach));
        }
      }

      AuthzService.enforceAvailable = true;
      authz = new AuthzService(enforced(db) as never);
      scopes = new AuthzScopeService(authz);
      await authz.refresh();
      scopes.onApplicationBootstrap();
    });

    afterAll(async () => {
      scopes?.onModuleDestroy();
      setEnforcement(null);
      AuthzService.enforceAvailable = false;
      authz?.onModuleDestroy();
      await db.stayEntry.deleteMany({ where: { code: { startsWith: tag } } });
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

    /**
     * The names of the entries of `register` a query with these conditions returns. `[]` means "nothing at all", as the
     * services read it (`OR: []` would not say that to Prisma): it becomes a condition no row meets.
     */
    const query = async (
      register: 'SUSPENSION' | 'DISCONTINUATION',
      conditions: Record<string, unknown>[] | null,
    ): Promise<string[]> => {
      const base = { code: { startsWith: `${tag}-${register}-` }, register };
      if (conditions?.length === 0) conditions = [{ id: { in: [] } }];
      const rows = await db.stayEntry.findMany({
        where: conditions === null ? base : { AND: [base, { OR: conditions }] },
        select: { code: true },
      });
      return rows.map((r) => r.code.slice(`${tag}-${register}-`.length)).sort();
    };
    const everyName = (): string[] =>
      [
        ...Object.keys(SHARED),
        ...REACHES.flatMap((r) => [`mine-in-B-${r}`, `mine-no-team-${r}`]),
      ].sort();
    /** What each reach sees, by name. */
    const expected = (reach: Reach): string[] => {
      const team = ['in-A-by-mate', 'in-A-by-nobody'];
      const own = [`mine-in-B-${reach}`];
      switch (reach) {
        case 'OWN':
          return own;
        case 'TEAM':
          return team;
        case 'TEAM_OWN':
          return [...team, ...own].sort();
        case 'TEAM_TREE':
          return [...team, 'in-A1-by-junior'].sort();
        case 'ALL':
          return everyName();
      }
    };

    describe.each(REGISTERS)('$subject', ({ register, subject }) => {
      it.each(REACHES)(
        '%s: the rows a real query returns, for reading and for changing',
        async (reach) => {
          const scope = scopes.scopeOf(id[holder(reach)]);
          for (const op of ['read', 'write'] as const) {
            expect(
              await query(register, scopeConditions(scope, op, subject)),
            ).toEqual(expected(reach));
          }
        },
      );

      it.each(REACHES)(
        '%s: a row in hand is judged as the query judges it',
        async (reach) => {
          const scope = scopes.scopeOf(id[holder(reach)]);
          const rows = await db.stayEntry.findMany({
            where: { code: { startsWith: `${tag}-${register}-` } },
          });
          expect(rows).toHaveLength(everyName().length);
          const seen = rows
            .filter((row) =>
              recordInScope(
                {
                  assignedTeamId: row.assignedTeamId,
                  ownerId: row.custodyOfficerId,
                },
                scope,
                'read',
                subject,
              ),
            )
            .map((row) => row.code.slice(`${tag}-${register}-`.length))
            .sort();
          expect(seen).toEqual(expected(reach));
          for (const row of rows) {
            expect(recordReadable(subject, row, scope)).toBe(
              seen.includes(row.code.slice(`${tag}-${register}-`.length)),
            );
          }
        },
      );

      it('an entry without a custody team: TEAM_TREE does not see it, ALL does, and only ALL is told about it', async () => {
        const unassigned = [
          'no-team-by-mate',
          'no-team-by-nobody',
          'mine-no-team-TEAM_TREE',
        ];
        const tree = await query(
          register,
          scopeConditions(
            scopes.scopeOf(id[holder('TEAM_TREE')]),
            'read',
            subject,
          ),
        );
        const all = await query(
          register,
          scopeConditions(scopes.scopeOf(id[holder('ALL')]), 'read', subject),
        );
        for (const name of unassigned) {
          expect(tree).not.toContain(name);
          expect(all).toContain(name);
        }
        const everybody = REACHES.map((r) => id[holder(r)]);
        expect(
          readersOf(everybody, subject, {
            assignedTeamId: null,
            ownerId: id[holder('OWN')],
          }),
        ).toEqual([id[holder('ALL')]]);
        expect(
          readersOf(everybody, subject, {
            assignedTeamId: id.A1,
            ownerId: id.junior,
          }),
        ).toEqual([id[holder('TEAM_TREE')], id[holder('ALL')]]);
        expect(
          readersOf(everybody, subject, {
            assignedTeamId: id.B,
            ownerId: id[holder('OWN')],
          }),
        ).toEqual([id[holder('OWN')], id[holder('ALL')]]);
      });
    });

    it('holding one register gives nothing over the other', async () => {
      const suspensionOnly = scopes.scopeOf(id.suspensionOnly);
      const discontinuationOnly = scopes.scopeOf(id.discontinuationOnly);
      expect(
        await query(
          'SUSPENSION',
          scopeConditions(suspensionOnly, 'read', 'SuspensionEntry'),
        ),
      ).toEqual(everyName());
      expect(
        await query(
          'DISCONTINUATION',
          scopeConditions(suspensionOnly, 'read', 'DiscontinuationEntry'),
        ),
      ).toEqual([]);
      expect(
        await query(
          'DISCONTINUATION',
          scopeConditions(discontinuationOnly, 'read', 'DiscontinuationEntry'),
        ),
      ).toEqual(everyName());
      expect(
        await query(
          'SUSPENSION',
          scopeConditions(discontinuationOnly, 'read', 'SuspensionEntry'),
        ),
      ).toEqual([]);
      const both = [id.suspensionOnly, id.discontinuationOnly];
      expect(
        readersOf(both, 'SuspensionEntry', {
          assignedTeamId: id.A,
          ownerId: id.mate,
        }),
      ).toEqual([id.suspensionOnly]);
      expect(
        readersOf(both, 'DiscontinuationEntry', {
          assignedTeamId: id.A,
          ownerId: id.mate,
        }),
      ).toEqual([id.discontinuationOnly]);
    });

    it('a scoped action reaches as far as its own grant: restoring within the team tree, never an entry without a team', async () => {
      const scope = scopes.scopeOf(id.restorer);
      expect(
        await query(
          'SUSPENSION',
          actionConditions(scope, 'SuspensionEntry', 'restore'),
        ),
      ).toEqual(['in-A-by-mate', 'in-A-by-nobody', 'in-A1-by-junior']);
      // Reading everything gives no other action, and nothing on the other register.
      expect(
        await query(
          'SUSPENSION',
          actionConditions(scope, 'SuspensionEntry', 'exportFull'),
        ),
      ).toEqual([]);
      expect(
        await query(
          'DISCONTINUATION',
          actionConditions(scope, 'DiscontinuationEntry', 'restore'),
        ),
      ).toEqual([]);
    });
  },
);
