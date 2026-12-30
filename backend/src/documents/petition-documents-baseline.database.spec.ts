import { HttpException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AuditService } from '../audit/audit.service';
import { UnitScopeService } from '../auth/services/unit-scope.service';
import { AuthzScopeService } from '../authz/authz-scope.service';
import { AuthzService } from '../authz/authz.service';
import { setEnforcement } from '../authz/enforcement';
import { CaseEvidenceGovernanceService } from '../cases/evidence-governance/evidence-governance.service';
import { CaseFieldSchemaService } from '../cases/governance/case-field-schema.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import {
  ensurePermissions,
  openScratchDatabase,
  type EnsuredPermissions,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { TeamsService } from '../teams/teams.service';
import { DocumentsService } from './documents.service';

/**
 * REGRESSION CONTRACT (docs/spec/SPEC.md AC-R10, as-is H7): the files of a petition are added, seen, downloaded and
 * removed by whoever may WRITE the petition, with permissions by team ENFORCED, on a real PostgreSQL and a real
 * directory. Every petition is assigned to a team and entered by a member of it.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

run('files of a petition, permissions by team enforced, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let db: PrismaClient;
  let authz: AuthzService;
  let scopes: AuthzScopeService;
  let documents: DocumentsService;
  let unitScopes: UnitScopeService;
  let permissions: EnsuredPermissions;
  let root = '';
  const tag = `pdb-${randomUUID().slice(0, 8)}`;
  const team: Record<string, string> = {};
  const user: Record<string, string> = {};
  let roleId = '';
  let petitionId = '';

  const KEYS = [
    'read:Petition',
    'edit:Petition',
    'read:Document',
    'write:Document',
    'edit:Document',
    'delete:Document',
  ];

  /** The real client, except that the mode row says ENFORCE (the scratch database is shared). */
  const withEnforce = (client: PrismaClient): PrismaClient =>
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

  const scopeOf = (who: string) =>
    unitScopes.resolveScope(user[who], `${tag}-officer`, false);

  const statusOf = async (attempt: Promise<unknown>): Promise<number> => {
    try {
      await attempt;
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      return error.getStatus();
    }
    return 200;
  };

  const add = async (who: string) => {
    const fileName = `${randomUUID()}.txt`;
    const text = `bytes of ${fileName}`;
    await writeFile(join(root, fileName), text, { flag: 'wx' });
    const made = await documents.create(
      {
        title: `${tag} minutes`,
        petitionId,
        fileName,
        originalName: 'minutes.txt',
        mimeType: 'text/plain',
        size: Buffer.byteLength(text),
        filePath: join(root, fileName),
      } as never,
      user[who],
      undefined,
      await scopeOf(who),
    );
    return { id: (made as { data: { id: string } }).data.id, text };
  };
  const listed = async (who: string) => {
    const result = await documents.getList(
      { petitionId } as never,
      await scopeOf(who),
      user[who],
    );
    return result.data.map((row) => (row as { id: string }).id);
  };
  const download = async (who: string, id: string) => {
    const opened = await documents.openDownload(
      id,
      { userId: user[who] },
      await scopeOf(who),
    );
    const { stream } = (
      opened as unknown as { data: { stream: AsyncIterable<Buffer> } }
    ).data;
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks).toString('utf8');
  };
  const remove = async (who: string, id: string) =>
    documents.delete(id, user[who], undefined, await scopeOf(who));

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    db = scratch.db;
    await installTriggerSection(
      scratch.pg,
      '20261114100000_authz_foundation',
      'authz_bump',
    );
    root = await mkdtemp(join(tmpdir(), 'pc02-petition-files-'));

    permissions = await ensurePermissions(scratch, KEYS);
    roleId = (
      await db.role.create({
        data: {
          name: `${tag}-officer`,
          permissions: {
            create: KEYS.map((k) => ({ permissionId: permissions.ids[k] })),
          },
        },
      })
    ).id;
    for (const [key, parent] of [
      ['d1', null],
      ['to2', 'd1'],
      ['t8', null],
    ] as const) {
      team[key] = (
        await db.team.create({
          data: {
            code: `${tag}-${key}`,
            name: `${tag} ${key}`,
            parentId: parent ? team[parent] : null,
          },
        })
      ).id;
      user[key] = (
        await db.user.create({
          data: {
            username: `${tag}-${key}`,
            passwordHash: 'x',
            roleId,
            isActive: true,
          },
        })
      ).id;
      await db.userTeam.create({
        data: { userId: user[key], teamId: team[key] },
      });
    }
    const template = async (name: string, reach: 'TEAM_OWN' | 'TEAM_TREE') =>
      (
        await db.permissionTemplate.create({
          data: {
            code: `${tag}-${name}`,
            name: `${tag} ${name}`,
            entries: {
              create: KEYS.map((k) => ({
                permissionId: permissions.ids[k],
                reach,
              })),
            },
          },
        })
      ).id;
    const own = await template('own', 'TEAM_OWN');
    const tree = await template('tree', 'TEAM_TREE');
    for (const key of ['d1', 'to2', 't8']) {
      await db.teamPermissionConfig.create({
        data: {
          teamId: team[key],
          mode: 'EXPLICIT',
          memberTemplateId: key === 'd1' ? tree : own,
        },
      });
    }
    petitionId = (
      await db.petition.create({
        data: {
          stt: `${tag}-p`,
          receivedDate: new Date('2026-01-05T00:00:00Z'),
          senderName: `${tag} sender`,
          enteredById: user.to2,
          assignedTeamId: team.to2,
        } as never,
      })
    ).id;

    const prisma = db as never;
    const audit = new AuditService(prisma);
    unitScopes = new UnitScopeService(
      prisma,
      new TeamsService(prisma, audit, {} as never),
    );
    const governance = new CaseGovernanceService(prisma);
    const evidence = new CaseEvidenceGovernanceService(
      prisma,
      governance,
      new CaseFieldSchemaService(prisma, governance),
    );
    documents = new DocumentsService(
      prisma,
      audit,
      {} as never,
      governance,
      evidence,
    );
    Object.defineProperty(documents, 'uploadDir', { value: root });

    AuthzService.enforceAvailable = true;
    authz = new AuthzService(withEnforce(db) as never);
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
    const userIds = Object.values(user);
    await db.document.deleteMany({ where: { uploadedById: { in: userIds } } });
    await db.auditLog.deleteMany({ where: { userId: { in: userIds } } });
    await db.petition.deleteMany({ where: { stt: { startsWith: tag } } });
    await db.teamPermissionConfig.deleteMany({
      where: { team: { code: { startsWith: tag } } },
    });
    await db.permissionTemplate.deleteMany({
      where: { code: { startsWith: tag } },
    });
    await db.userTeam.deleteMany({ where: { userId: { in: userIds } } });
    await db.team.deleteMany({
      where: { code: { startsWith: tag }, parentId: { not: null } },
    });
    await db.team.deleteMany({ where: { code: { startsWith: tag } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.rolePermission.deleteMany({ where: { roleId } });
    await db.role.deleteMany({ where: { id: roleId } });
    await permissions?.dropCreated();
    await scratch.close();
    if (root.startsWith(join(tmpdir(), 'pc02-petition-files-')))
      await rm(root, { recursive: true, force: true });
  });

  it.each(['to2', 'd1'])(
    '%s, who may edit the petition, adds a file, sees it, downloads it and removes it',
    async (who) => {
      const { id, text } = await add(who);
      expect(
        await db.document.findUniqueOrThrow({ where: { id } }),
      ).toMatchObject({ petitionId, uploadedById: user[who], deletedAt: null });
      expect(await listed(who)).toContain(id);
      expect(await download(who, id)).toBe(text);
      await remove(who, id);
      expect(
        (await db.document.findUniqueOrThrow({ where: { id } })).deletedAt,
      ).not.toBeNull();
      expect(await listed(who)).not.toContain(id);
    },
  );

  it('a unit that may not edit the petition cannot add a file', async () => {
    const before = await db.document.count({ where: { petitionId } });
    expect(await statusOf(add('t8'))).toBe(403);
    expect(await db.document.count({ where: { petitionId } })).toBe(before);
  });

  it('a unit outside the petition neither lists, downloads nor removes its file', async () => {
    const { id } = await add('to2');
    expect(await listed('t8')).toEqual([]);
    expect(await statusOf(download('t8', id))).toBe(403);
    expect(await statusOf(remove('t8', id))).toBe(403);
    expect(
      (await db.document.findUniqueOrThrow({ where: { id } })).deletedAt,
    ).toBeNull();
  });
});
