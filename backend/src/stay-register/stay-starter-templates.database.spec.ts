import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import {
  recordInActionScope,
  recordInScope,
} from '../common/utils/scope-filter.util';
import {
  starterTemplates,
  STARTER_TEMPLATES,
} from '../authz/admin/starter-templates';
import { AuthzService } from '../authz/authz.service';
import { AuthzScopeService } from '../authz/authz-scope.service';
import { AuthzLookupService } from '../authz/authz-lookup.service';
import { setEnforcement } from '../authz/enforcement';

/**
 * The three starter templates of the registers, stored as rows and given to teams, on a real PostgreSQL with
 * permissions by team ENFORCED: what a member holds, how far each permission reaches, and what the lookup screen says
 * about where it comes from.
 *
 * Expected values come from SPEC section 2 (the permission matrix) and AC-77, not from running the code:
 *   "Sổ: cán bộ"     read, write, edit, restore, recordReview across the team tree; delete only entries the person keeps;
 *                    no import, no limitation adjustment, no full export;
 *   "Sổ: tổ trưởng"  all nine permissions of both registers across the team tree;
 *   leadership       read, recordReview and exportFull of both registers at ALL, nothing that adds, changes or deletes;
 *   a person outside every team that was given a template holds nothing about the registers.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

const SUBJECTS = ['SuspensionEntry', 'DiscontinuationEntry'] as const;
const ACTIONS = [
  'read',
  'write',
  'edit',
  'delete',
  'import',
  'restore',
  'recordReview',
  'adjustLimitation',
  'exportFull',
] as const;
const pairs = (actions: readonly string[]) =>
  SUBJECTS.flatMap((subject) =>
    actions.map((action) => `${action}:${subject}`),
  ).sort();

run(
  'starter templates of the registers, given to teams, end to end on PostgreSQL',
  () => {
    jest.setTimeout(60_000);
    let db: PrismaClient;
    let pg: Client;
    let authz: AuthzService;
    let scopes: AuthzScopeService;
    let lookup: AuthzLookupService;
    const tag = `sst-${randomUUID().slice(0, 8)}`;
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

      // The templates exactly as the starter button would make them, stored as rows.
      const docs = starterTemplates([]);
      const codes = [
        'STARTER_STAY_OFFICER',
        'STARTER_STAY_LEADER',
        'STARTER_LEADERSHIP',
      ] as const;
      const perm: Record<string, string> = {};
      for (const key of new Set(
        codes.flatMap((code) => Object.keys(docs[code].entries)),
      )) {
        const [action, subject] = key.split(':');
        perm[key] = (
          await db.permission.upsert({
            where: { action_subject: { action, subject } },
            update: {},
            create: { action, subject },
          })
        ).id;
      }
      const template = async (code: (typeof codes)[number]) =>
        (
          await db.permissionTemplate.create({
            data: {
              code: `${tag}-${code}`,
              name: STARTER_TEMPLATES.find((t) => t.code === code)!.name,
              entries: {
                create: Object.entries(docs[code].entries).map(
                  ([key, reach]) => ({ permissionId: perm[key], reach }),
                ),
              },
            },
          })
        ).id;
      id.officerTpl = await template('STARTER_STAY_OFFICER');
      id.leaderTpl = await template('STARTER_STAY_LEADER');
      id.leadershipTpl = await template('STARTER_LEADERSHIP');

      // The role holds nothing about the registers: only a template given to a team gives that.
      id.role = (await db.role.create({ data: { name: `${tag}-officer` } })).id;
      for (const name of [
        'officer',
        'mate',
        'junior',
        'other',
        'chief',
        'boss',
        'loner',
      ]) {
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
        await db.team.create({
          data: { code: `${tag}-A`, name: 'Tổ công tác Số 10' },
        })
      ).id;
      id.A1 = (
        await db.team.create({
          data: { code: `${tag}-A1`, name: `${tag} A1`, parentId: id.A },
        })
      ).id;
      id.B = (
        await db.team.create({ data: { code: `${tag}-B`, name: `${tag} B` } })
      ).id;
      id.L = (
        await db.team.create({
          data: { code: `${tag}-L`, name: `${tag} Lãnh đạo` },
        })
      ).id;
      await db.userTeam.createMany({
        data: [
          { userId: id.officer, teamId: id.A },
          { userId: id.mate, teamId: id.A },
          { userId: id.chief, teamId: id.A, isLeader: true },
          { userId: id.junior, teamId: id.A1 },
          { userId: id.other, teamId: id.B },
          { userId: id.boss, teamId: id.L },
        ],
      });
      // Team A: members take the officer template, its leader the leader template. Team L: leadership. Team B: nothing.
      await db.teamPermissionConfig.createMany({
        data: [
          {
            teamId: id.A,
            mode: 'EXPLICIT',
            memberTemplateId: id.officerTpl,
            leaderTemplateId: id.leaderTpl,
          },
          {
            teamId: id.L,
            mode: 'EXPLICIT',
            memberTemplateId: id.leadershipTpl,
            leaderTemplateId: id.leadershipTpl,
          },
        ],
      });

      AuthzService.enforceAvailable = true;
      authz = new AuthzService(enforced(db) as never);
      scopes = new AuthzScopeService(authz);
      lookup = new AuthzLookupService(authz);
      await authz.refresh();
      scopes.onApplicationBootstrap();
    });

    afterAll(async () => {
      scopes?.onModuleDestroy();
      setEnforcement(null);
      AuthzService.enforceAvailable = false;
      authz?.onModuleDestroy();
      await db.teamPermissionConfig.deleteMany({
        where: { team: { code: { startsWith: tag } } },
      });
      await db.permissionTemplate.deleteMany({
        where: { code: { startsWith: tag } },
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

    /** An entry of a register, by who keeps it and for which team. */
    const entry = (team: string | null, officer: string | null) => ({
      assignedTeamId: team ? id[team] : null,
      ownerId: officer ? id[officer] : null,
    });
    const held = (who: string) =>
      [...(scopes.keysOf(id[who]) ?? [])]
        .filter((key) => SUBJECTS.some((s) => key.endsWith(`:${s}`)))
        .sort();

    describe.each(SUBJECTS)('%s', (subject) => {
      it('a member given "Sổ: cán bộ" sees, adds and changes entries of the whole team tree, not of another team', () => {
        const scope = scopes.scopeOf(id.officer);
        for (const op of ['read', 'write'] as const) {
          expect(recordInScope(entry('A', 'mate'), scope, op, subject)).toBe(
            true,
          );
          expect(recordInScope(entry('A1', 'junior'), scope, op, subject)).toBe(
            true,
          );
          expect(recordInScope(entry('B', 'other'), scope, op, subject)).toBe(
            false,
          );
          expect(recordInScope(entry(null, 'mate'), scope, op, subject)).toBe(
            false,
          );
        }
      });

      it('restoring and rating reach the team tree too (scoped actions follow their own grant)', () => {
        const scope = scopes.scopeOf(id.officer);
        for (const action of ['restore', 'recordReview'] as const) {
          expect(
            recordInActionScope(entry('A1', 'junior'), scope, subject, action),
          ).toBe(true);
          expect(
            recordInActionScope(entry('B', 'other'), scope, subject, action),
          ).toBe(false);
        }
      });

      it('the leader template reaches the team tree for every scoped action, and the officer template none of the three it withholds', () => {
        const leader = scopes.scopeOf(id.chief);
        for (const action of [
          'restore',
          'recordReview',
          'adjustLimitation',
          'exportFull',
          'import',
        ] as const) {
          expect(
            recordInActionScope(entry('A1', 'junior'), leader, subject, action),
          ).toBe(true);
          expect(
            recordInActionScope(entry('B', 'other'), leader, subject, action),
          ).toBe(false);
        }
        const officer = scopes.scopeOf(id.officer);
        for (const action of [
          'import',
          'adjustLimitation',
          'exportFull',
        ] as const) {
          expect(
            recordInActionScope(entry('A', 'mate'), officer, subject, action),
          ).toBe(false);
        }
      });
    });

    it('"Sổ: cán bộ" gives exactly the six permissions of the officer column, on both registers', () => {
      expect(held('officer')).toEqual(
        pairs(['read', 'write', 'edit', 'delete', 'restore', 'recordReview']),
      );
      expect(held('mate')).toEqual(held('officer'));
    });

    it('"Sổ: tổ trưởng" gives all nine permissions of both registers, to the leader of the team only', () => {
      expect(held('chief')).toEqual(pairs(ACTIONS));
      expect(held('officer')).not.toEqual(held('chief'));
    });

    it('the leadership template gives read, rating and the full export of both registers, and nothing that changes them', async () => {
      expect(held('boss')).toEqual(
        pairs(['read', 'recordReview', 'exportFull']),
      );
      const scope = scopes.scopeOf(id.boss);
      for (const subject of SUBJECTS) {
        expect(recordInScope(entry('B', 'other'), scope, 'read', subject)).toBe(
          true,
        );
        expect(recordInScope(entry(null, null), scope, 'read', subject)).toBe(
          true,
        );
        expect(
          recordInScope(entry('B', 'other'), scope, 'write', subject),
        ).toBe(false);
      }
      const view = await lookup.effectiveOf(id.boss);
      for (const subject of SUBJECTS) {
        for (const action of ['recordReview', 'exportFull']) {
          expect(
            view.permissions.find(
              (p) => p.permission === `${action}:${subject}`,
            )?.reach,
          ).toBe('ALL');
        }
      }
    });

    it('a person in a team without the template, and a person in no team, hold nothing about the registers', () => {
      expect(held('other')).toEqual([]);
      expect(held('loner')).toEqual([]);
    });

    it('delete reaches only what the officer keeps, while the leader deletes across the team tree', async () => {
      const view = async (who: string, permission: string) =>
        (await lookup.effectiveOf(id[who])).permissions.find(
          (p) => p.permission === permission,
        )!;
      for (const subject of SUBJECTS) {
        const own = await view('officer', `delete:${subject}`);
        expect(own.reach).toBe('OWN');
        expect(own.reaches).toMatchObject({ all: false, own: true, teams: [] });
        const tree = await view('chief', `delete:${subject}`);
        expect(tree.reach).toBe('TEAM_TREE');
        expect(tree.reaches?.teams.map((t) => t.name).sort()).toEqual(
          ['Tổ công tác Số 10', `${tag} A1`].sort(),
        );
      }
    });

    it('the lookup says where each permission comes from: the template, and the team that was given it', async () => {
      const officer = await lookup.effectiveOf(id.officer);
      const read = officer.permissions.find(
        (p) => p.permission === 'read:SuspensionEntry',
      )!;
      expect(read.reach).toBe('TEAM_TREE');
      expect(read.grants).toEqual([
        expect.objectContaining({
          source: 'TEMPLATE',
          reach: 'TEAM_TREE',
          teamName: 'Tổ công tác Số 10',
          templateName: 'Sổ: cán bộ',
          asLeader: false,
        }),
      ]);
      // What the officer template withholds is not there, and has no source to name.
      for (const withheld of ['import', 'adjustLimitation', 'exportFull']) {
        const missing = officer.permissions.find(
          (p) => p.permission === `${withheld}:SuspensionEntry`,
        )!;
        expect(missing.reach).toBeNull();
        expect(missing.grants).toEqual([]);
      }
      const chief = await lookup.effectiveOf(id.chief);
      expect(
        chief.permissions.find(
          (p) => p.permission === 'import:DiscontinuationEntry',
        )!.grants,
      ).toEqual([
        expect.objectContaining({
          source: 'TEMPLATE',
          teamName: 'Tổ công tác Số 10',
          templateName: 'Sổ: tổ trưởng',
          asLeader: true,
        }),
      ]);
    });

    it('taking the template off the team takes the permissions away (the member keeps nothing about the registers)', async () => {
      await db.teamPermissionConfig.update({
        where: { teamId: id.A },
        data: { memberTemplateId: null },
      });
      await authz.refresh();
      expect(held('officer')).toEqual([]);
      // The leader template is still given to the leader.
      expect(held('chief')).toEqual(pairs(ACTIONS));
      await db.teamPermissionConfig.update({
        where: { teamId: id.A },
        data: { memberTemplateId: id.officerTpl },
      });
      await authz.refresh();
      expect(held('officer')).toEqual(
        pairs(['read', 'write', 'edit', 'delete', 'restore', 'recordReview']),
      );
    });
  },
);
