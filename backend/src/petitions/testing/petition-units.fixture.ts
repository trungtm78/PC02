import {
  HttpException,
  ValidationPipe,
  type ExecutionContext,
  type INestApplication,
  type Provider,
  type Type,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { App } from 'supertest/types';
import { AuditService } from '../../audit/audit.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { UnitScopeService } from '../../auth/services/unit-scope.service';
import { AuthzScopeService } from '../../authz/authz-scope.service';
import { AuthzService } from '../../authz/authz.service';
import { setEnforcement } from '../../authz/enforcement';
import { SETTINGS_KEY } from '../../common/constants/settings-keys.constants';
import { dangKyBoLocLoi } from '../../common/filters/dang-ky-bo-loc-loi';
import { installTriggerSection } from '../../common/testing/install-trigger-section';
import {
  dropOwnDeadlineRules,
  ensurePermissions,
  openScratchDatabase,
  ownActiveDeadlineRules,
  type EnsuredPermissions,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import { DeadlineRulesService } from '../../deadline-rules/deadline-rules.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  WARD_INTAKE_PERMISSIONS,
  starterTemplates,
} from '../../authz/admin/starter-templates';
import { SettingsService } from '../../settings/settings.service';
import { TeamsService } from '../../teams/teams.service';
import { PetitionsService } from '../petitions.service';

/**
 * People and units for the database specs of petitions processed by units, with permissions by team ENFORCED:
 *
 *   root      the root team "PC02"
 *   d1        "Đội 1", reach TEAM_TREE over petitions, may do everything; `desk` is its member
 *   t7, t8    processing units: see the petitions of the unit, edit only those entered for it, report on all of them
 *   viewer    member of `v`, whose template only reads
 *   editor    member of `e`: edits every petition of the unit, deletes only those entered for it
 *   dispatcher member of d1 with the dispatcher flag; `both` belongs to t7 and t8 (joined t8 first)
 *
 * The names of the teams carry `n`, a number of the suite's own, so that they never meet another suite's units.
 */
export const EVERYTHING = [
  'read:Petition',
  'write:Petition',
  'edit:Petition',
  'delete:Petition',
  'reportResult:Petition',
] as const;
/** What becomes of a petition. */
const FOLLOW_UP = ['Case', 'Incident'].flatMap((subject) =>
  ['read', 'write', 'edit'].map((action) => `${action}:${subject}`),
);
const DOCUMENTS = [
  'read:Document',
  'write:Document',
  'edit:Document',
  'delete:Document',
] as const;

export type Who =
  | 'desk'
  | 'dispatcher'
  | 't7'
  | 't7b'
  | 't8'
  | 'both'
  | 'viewer'
  | 'editor'
  | 'admin';
type Reach = 'TEAM_OWN' | 'TEAM_TREE' | 'TEAM_CREATED';

export class PetitionUnitsFixture {
  readonly tag = `pu-${randomUUID().slice(0, 8)}`;
  readonly team = {} as Record<'root' | 'd1' | 't7' | 't8' | 'v' | 'e', string>;
  readonly unitName = {} as Record<'d1' | 't7' | 't8' | 'v' | 'e', string>;
  readonly user = {} as Record<Who, string>;
  readonly role = {} as Record<'officer' | 'admin', string>;
  db!: PrismaClient;
  scratch!: ScratchDatabase;
  audit!: AuditService;
  petitions!: PetitionsService;
  private permissions!: EnsuredPermissions;
  private authz?: AuthzService;
  private scopes?: AuthzScopeService;
  private unitScopes!: UnitScopeService;
  private app?: INestApplication<App>;
  private count = 0;
  private createdAdminRole = false;
  private lentToAdmin: string[] = [];

  async open(url: string): Promise<void> {
    this.scratch = await openScratchDatabase(url);
    const db = (this.db = this.scratch.db);
    await installTriggerSection(
      this.scratch.pg,
      '20261114100000_authz_foundation',
      'authz_bump',
    );
    await installTriggerSection(
      this.scratch.pg,
      '20261231000000_unit_processing_and_results',
      'pc02_petition_result_append_only',
    );
    await ownActiveDeadlineRules(this.scratch, this.tag, {
      THOI_HAN_TO_CAO: 30,
      THOI_HAN_KHIEU_NAI: 30,
      THOI_HAN_KIEN_NGHI: 15,
      THOI_HAN_PHAN_ANH: 15,
    });
    const keys = [
      ...EVERYTHING,
      ...FOLLOW_UP,
      ...DOCUMENTS,
      ...WARD_INTAKE_PERMISSIONS,
    ];
    this.permissions = await ensurePermissions(this.scratch, keys);
    const ids = this.permissions.ids;
    this.role.officer = (
      await db.role.create({
        data: {
          name: `${this.tag}-officer`,
          permissions: {
            create: EVERYTHING.map((k) => ({ permissionId: ids[k] })),
          },
        },
      })
    ).id;
    const addTeam = async (
      key: keyof PetitionUnitsFixture['team'],
      parentId?: string,
    ) => {
      const name = `Tổ ${key} ${this.tag}`;
      this.team[key] = (
        await db.team.create({
          data: { code: `${this.tag}-${key}`, name, parentId },
        })
      ).id;
      if (key !== 'root') this.unitName[key] = name;
    };
    await addTeam('root');
    for (const key of ['d1', 't7', 't8', 'v', 'e'] as const)
      await addTeam(key, this.team.root);

    const addUser = async (
      who: Who,
      teams: (keyof PetitionUnitsFixture['team'])[],
      extra: Record<string, unknown> = {},
    ) => {
      this.user[who] = (
        await db.user.create({
          data: {
            username: `${this.tag}-${who}`,
            firstName: who,
            lastName: 'Nguyễn',
            passwordHash: 'x',
            roleId: this.role.officer,
            isActive: true,
            ...extra,
            userTeams: {
              create: teams.map((team, i) => ({
                teamId: this.team[team],
                joinedAt: new Date(Date.UTC(2026, 0, 1 + i)),
              })),
            },
          } as never,
        })
      ).id;
    };
    await addUser('desk', ['root', 'd1']);
    await addUser('dispatcher', ['d1'], { canDispatch: true });
    await addUser('t7', ['t7']);
    await addUser('t7b', ['t7']);
    await addUser('t8', ['t8']);
    await addUser('both', ['t8', 't7']);
    await addUser('viewer', ['v']);
    await addUser('editor', ['e']);
    const admin = await db.role.findUnique({ where: { name: 'ADMIN' } });
    this.role.admin = (
      admin ?? (await db.role.create({ data: { name: 'ADMIN' } }))
    ).id;
    this.createdAdminRole = !admin;
    // The role is everybody's: what it lacks of the petition permissions is lent for the suite and taken back.
    const held = await db.rolePermission.findMany({
      where: { roleId: this.role.admin },
      select: { permissionId: true },
    });
    const has = new Set(held.map((row) => row.permissionId));
    this.lentToAdmin = [...EVERYTHING, ...FOLLOW_UP]
      .map((k) => ids[k])
      .filter((id) => !has.has(id));
    await db.rolePermission.createMany({
      data: this.lentToAdmin.map((permissionId) => ({
        roleId: this.role.admin,
        permissionId,
      })),
      skipDuplicates: true,
    });
    await addUser('admin', [], { roleId: this.role.admin });

    const template = async (
      name: string,
      reachOf: Partial<Record<string, Reach>>,
    ) =>
      (
        await db.permissionTemplate.create({
          data: {
            code: `${this.tag}-${name}`,
            name: `${this.tag} ${name}`,
            entries: {
              // A starter template may hold permissions of other modules: the suite has only its own.
              create: Object.entries(reachOf)
                .filter(([key]) => ids[key])
                .map(([key, reach]) => ({
                  permissionId: ids[key],
                  reach: reach as never,
                })),
            },
          },
        })
      ).id;
    const all = (list: readonly string[], reach: Reach) =>
      Object.fromEntries(list.map((k) => [k, reach]));
    const desk = await template('desk', {
      ...all(EVERYTHING, 'TEAM_TREE'),
      ...all(FOLLOW_UP, 'TEAM_TREE'),
      ...all(DOCUMENTS, 'TEAM_TREE'),
    });
    // The template a real unit carries, not a copy of it.
    const unit = await template(
      'unit',
      starterTemplates([...EVERYTHING, ...FOLLOW_UP]).STARTER_PROCESSING_UNIT
        .entries as Partial<Record<string, Reach>>,
    );
    const viewer = await template('viewer', { 'read:Petition': 'TEAM_OWN' });
    const editor = await template('editor', {
      'read:Petition': 'TEAM_OWN',
      'edit:Petition': 'TEAM_OWN',
      'delete:Petition': 'TEAM_CREATED',
    });
    for (const [key, memberTemplateId] of [
      ['d1', desk],
      ['t7', unit],
      ['t8', unit],
      ['v', viewer],
      ['e', editor],
    ] as const)
      await db.teamPermissionConfig.create({
        data: { teamId: this.team[key], mode: 'EXPLICIT', memberTemplateId },
      });

    const prisma = db as never;
    this.audit = new AuditService(prisma);
    this.unitScopes = new UnitScopeService(
      prisma,
      new TeamsService(prisma, this.audit, {} as never),
    );
    this.petitions = new PetitionsService(
      prisma,
      this.audit,
      new SettingsService(prisma, this.audit),
      new DeadlineRulesService(prisma, this.audit, {} as never),
      {} as never,
      { emit: () => false } as never,
      {} as never,
      {} as never,
      {} as never,
    );
    AuthzService.enforceAvailable = true;
    this.authz = new AuthzService(this.enforcing(db) as never);
    this.scopes = new AuthzScopeService(this.authz);
    await this.authz.refresh();
    this.scopes.onApplicationBootstrap();
  }

  /** The real client, except that the mode row says ENFORCE (the scratch database is shared). */
  private enforcing(client: PrismaClient): PrismaClient {
    return new Proxy(client, {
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
  }

  /** Reads the permission configuration again, after a suite changed it. */
  async refresh(): Promise<void> {
    await this.authz!.refresh();
  }

  scopeOf(who: Who) {
    return this.unitScopes.resolveScope(
      this.user[who],
      who === 'admin' ? 'ADMIN' : `${this.tag}-officer`,
      who === 'dispatcher',
    );
  }

  /**
   * Runs `call` while somebody else deletes the petition the way the single delete does it: the person and the role
   * first, the petition last. Answers how both ended; a call that takes its locks the other way round deadlocks.
   */
  async besideASingleDelete<T>(
    who: Who,
    petitionId: string,
    call: () => Promise<T>,
  ) {
    let other!: Promise<PromiseSettledResult<T>[]>;
    const single = this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${this.user[who]} FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM roles WHERE id = ${this.role.officer} FOR UPDATE`;
        other = Promise.allSettled([call()]);
        await new Promise((resolve) => setTimeout(resolve, 400));
        await tx.$queryRaw`SELECT id FROM petitions WHERE id = ${petitionId} FOR UPDATE`;
      },
      { timeout: 20_000 },
    );
    const [first] = await Promise.allSettled([single]);
    const [second] = await other;
    return { single: first.status, call: second };
  }

  /** A petition as it stands in the database, whatever wrote it. */
  async petition(data: Record<string, unknown> = {}): Promise<string> {
    const row = await this.db.petition.create({
      data: {
        stt: `${this.tag}-${++this.count}`,
        receivedDate: new Date('2026-01-05T00:00:00Z'),
        ngayDeXuat: new Date('2026-01-05T00:00:00Z'),
        senderName: `${this.tag} sender`,
        enteredById: this.user.desk,
        createdTeamId: this.team.d1,
        assignedTeamId: this.team.d1,
        ...data,
      } as never,
    });
    return row.id;
  }
  row(id: string) {
    return this.db.petition.findUniqueOrThrow({ where: { id } });
  }
  entries(petitionId: string) {
    return this.db.petitionResultEntry.findMany({
      where: { petitionId },
      orderBy: { seq: 'asc' },
    });
  }
  auditOf(subjectId: string, action?: string) {
    return this.db.auditLog.findMany({ where: { subjectId, action } });
  }

  /** The routes of these controllers over HTTP, with the real permission guard. Requests carry `x-user: <who>`. */
  async http(
    controllers: Type<unknown>[],
    providers: Provider[],
  ): Promise<INestApplication<App>> {
    const who = (context: ExecutionContext) => {
      const request = context.switchToHttp().getRequest<{
        headers: Record<string, string>;
        user: unknown;
        dataScope: unknown;
      }>();
      return { request, name: request.headers['x-user'] as Who };
    };
    const module = await Test.createTestingModule({
      controllers,
      providers: [{ provide: PrismaService, useValue: this.db }, ...providers],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: async (context: ExecutionContext) => {
          const { request, name } = who(context);
          request.user = {
            id: this.user[name],
            roleId: name === 'admin' ? this.role.admin : this.role.officer,
          };
          request.dataScope = await this.scopeOf(name);
          return true;
        },
      })
      .compile();
    this.app = module.createNestApplication();
    this.app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    dangKyBoLocLoi(this.app);
    await this.app.init();
    return this.app;
  }

  async close(): Promise<void> {
    await this.app?.close();
    this.scopes?.onModuleDestroy();
    setEnforcement(null);
    AuthzService.enforceAvailable = false;
    this.authz?.onModuleDestroy();
    if (!this.scratch) return;
    const { db, tag } = this;
    const mine = { startsWith: tag };
    const users = { in: Object.values(this.user) };
    await db.document.deleteMany({ where: { uploadedById: users } });
    await db.auditLog.deleteMany({ where: { userId: users } });
    // Cases made from the petitions of the suite, with the governance rows the database keeps for good.
    const cases = (
      await db.case.findMany({
        where: { createdById: users },
        select: { id: true },
      })
    ).map((row) => row.id);
    if (cases.length > 0) {
      const { pg } = this.scratch;
      await db.petition.updateMany({
        where: { stt: mine },
        data: { linkedCaseId: null },
      });
      await pg.query("SET session_replication_role = 'replica'");
      for (const table of [
        'case_governance_outbox',
        'case_governance_events',
        'case_governance_operations',
      ])
        await pg.query(`DELETE FROM ${table} WHERE "caseId" = ANY($1)`, [
          cases,
        ]);
      await pg.query("SET session_replication_role = 'origin'");
      await db.case.deleteMany({ where: { id: { in: cases } } });
    }
    await db.documentNumberLog.deleteMany({ where: { userId: users } });
    await db.documentNumberTemplate.deleteMany({
      where: { createdById: users },
    });
    await db.petitionAssignment.deleteMany({
      where: { petition: { stt: mine } },
    });
    await dropResultEntries(this.scratch, tag);
    await db.petition.deleteMany({
      where: { OR: [{ stt: mine }, { legacySourceId: mine }] },
    });
    await db.petition.updateMany({
      where: { stt: mine },
      data: { linkedIncidentId: null },
    });
    await db.incidentStatusHistory.deleteMany({
      where: { incident: { name: mine } },
    });
    await db.incident.deleteMany({ where: { name: mine } });
    await dropOwnDeadlineRules(this.scratch, tag);
    await db.teamPermissionConfig.deleteMany({
      where: { team: { code: mine } },
    });
    await db.permissionTemplate.deleteMany({ where: { code: mine } });
    await db.userTeam.deleteMany({ where: { userId: users } });
    await db.team.deleteMany({
      where: { code: mine, parentId: { not: null } },
    });
    await db.team.deleteMany({ where: { code: mine } });
    await db.bulkOperation.deleteMany({ where: { actorId: users } });
    await db.user.deleteMany({ where: { id: users } });
    await db.rolePermission.deleteMany({
      where: {
        roleId: this.role.admin,
        permissionId: { in: this.lentToAdmin },
      },
    });
    if (this.createdAdminRole)
      await db.role.deleteMany({
        where: { id: this.role.admin, users: { none: {} } },
      });
    await db.role.deleteMany({ where: { id: this.role.officer } });
    await this.permissions?.dropCreated();
    await this.scratch.close();
  }
}

/**
 * Deletes the result entries of the petitions whose number (or old-system key) starts with `prefix`. The history is
 * append-only, so only a session that skips triggers can clean up.
 */
export async function dropResultEntries(
  { pg }: ScratchDatabase,
  prefix: string,
): Promise<void> {
  await pg.query("SET session_replication_role = 'replica'");
  try {
    await pg.query(
      `DELETE FROM petition_result_entries WHERE "petitionId" IN
         (SELECT id FROM petitions WHERE starts_with(stt, $1) OR starts_with("legacySourceId", $1))`,
      [prefix],
    );
  } finally {
    await pg.query("SET session_replication_role = 'origin'");
  }
}

/** The error a call ends in, as `{ status, code }`. A call that succeeds answers 200. */
export async function outcome(
  attempt: Promise<unknown>,
): Promise<{ status: number; code?: string }> {
  try {
    await attempt;
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    const body = error.getResponse() as { code?: string };
    return { status: error.getStatus(), code: body.code };
  }
  return { status: 200 };
}
