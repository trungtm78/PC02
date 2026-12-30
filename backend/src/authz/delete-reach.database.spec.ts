// The services pull the 2FA chain (ESM only). Same mock shapes as the other database suites.
jest.mock('otplib', () => ({
  generateSecret: jest.fn().mockReturnValue('JBSWY3DPEHPK3PXP'),
  generateURI: jest
    .fn()
    .mockReturnValue(
      'otpauth://totp/PC02:user@test.com?secret=JBSWY3DPEHPK3PXP&issuer=PC02',
    ),
  verify: jest.fn().mockResolvedValue({ valid: true }),
  generate: jest.fn().mockResolvedValue('123456'),
}));
jest.mock('qrcode', () => ({
  toDataURL: jest.fn().mockResolvedValue('data:image/png;base64,fake'),
}));

import { HttpException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { CaseChildAccessService } from '../case-child-access/case-child-access.service';
import { CasesBulkService } from '../cases/bulk/cases.bulk.service';
import { CasesService } from '../cases/cases.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import {
  ensurePermissions,
  openScratchDatabase,
  type EnsuredPermissions,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { IncidentsBulkService } from '../incidents/bulk/incidents.bulk.service';
import { IncidentsService } from '../incidents/incidents.service';
import { PetitionsBulkService } from '../petitions/bulk/petitions.bulk.service';
import { PetitionsService } from '../petitions/petitions.service';
import { AuthzScopeService } from './authz-scope.service';
import { AuthzService } from './authz.service';
import { setEnforcement } from './enforcement';

/**
 * DELETING goes as far as the permission to delete, never as far as editing (SPEC BR-06, BR-15), on a real PostgreSQL
 * with permissions by team enforced. Unit A lets its people edit and not delete; unit B lets them delete. Somebody of
 * A who gets B as well (access to its data, or a second membership) deletes on B and still nothing on A.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

run(
  'deleting reaches as far as the permission to delete, on PostgreSQL',
  () => {
    jest.setTimeout(120_000);
    let scratch: ScratchDatabase;
    let db: PrismaClient;
    let authz: AuthzService;
    let scopes: AuthzScopeService;
    let permissions: EnsuredPermissions;
    let ruleId: string;
    const tag = `del-${randomUUID().slice(0, 8)}`;
    const id: Record<string, string> = {};
    const KEYS = ['Petition', 'Incident', 'Case'].flatMap((s) =>
      ['read', 'edit', 'delete'].map((a) => `${a}:${s}`),
    );

    const enforced = (client: PrismaClient): PrismaClient =>
      new Proxy(client, {
        get(target, property, receiver) {
          if (property !== 'systemSetting')
            return Reflect.get(target, property, receiver) as unknown;
          return {
            findUnique: (args: { where: { key: string } }) =>
              args.where.key === SETTINGS_KEY.QUYEN_THEO_TO_CHE_DO
                ? Promise.resolve({ key: args.where.key, value: 'ENFORCE' })
                : target.systemSetting.findUnique(args),
          };
        },
      });

    interface Deleter {
      create: (unit: string, by: string) => Promise<string>;
      one: (recordId: string, by: string) => Promise<unknown>;
      many: (ids: string[], by: string) => Promise<unknown>;
      deleted: (recordId: string) => Promise<boolean>;
    }
    let kinds: Record<string, Deleter>;
    let n = 0;

    const statusOf = async (attempt: Promise<unknown>) => {
      try {
        await attempt;
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        return error.getStatus();
      }
      return 200;
    };

    beforeAll(async () => {
      scratch = await openScratchDatabase(url!);
      db = scratch.db;
      permissions = await ensurePermissions(scratch, KEYS);
      id.role = (await db.role.create({ data: { name: `${tag}-role` } })).id;
      for (const [key, parent] of [
        ['root', null],
        ['A', 'root'],
        ['B', 'root'],
      ] as const)
        id[key] = (
          await db.team.create({
            data: {
              code: `${tag}-${key}`,
              name: `${tag} ${key}`,
              parentId: parent && id[parent],
            },
          })
        ).id;
      for (const who of ['granted', 'twice', 'other'])
        id[who] = (
          await db.user.create({
            data: {
              username: `${tag}-${who}`,
              passwordHash: 'x',
              roleId: id.role,
              isActive: true,
            },
          })
        ).id;
      await db.userTeam.createMany({
        data: [
          { userId: id.granted, teamId: id.A },
          { userId: id.twice, teamId: id.A },
          { userId: id.twice, teamId: id.B },
        ],
      });
      await db.dataAccessGrant.create({
        data: {
          granteeId: id.granted,
          teamId: id.B,
          accessLevel: 'WRITE',
          grantedById: id.other,
        },
      });
      for (const [unit, keys] of [
        ['A', KEYS.filter((k) => !k.startsWith('delete'))],
        ['B', KEYS],
      ] as const)
        await db.teamPermissionConfig.create({
          data: {
            teamId: id[unit],
            mode: 'EXPLICIT',
            memberTemplateId: (
              await db.permissionTemplate.create({
                data: {
                  code: `${tag}-${unit}`,
                  name: `${tag} ${unit}`,
                  entries: {
                    create: keys.map((k) => ({
                      permissionId: permissions.ids[k],
                      reach: 'TEAM' as const,
                    })),
                  },
                },
              })
            ).id,
          },
        });

      const audit = new AuditService(db as never);
      const core = new CaseGovernanceService(db as never);
      const child = new CaseChildAccessService(db as never, core);
      const settings = { getNumericValue: () => Promise.resolve(72) } as never;
      const none = {} as never;
      const events = { emit: () => false } as never;
      const petitions = new PetitionsService(
        db as never,
        audit,
        settings,
        none,
        none,
        events,
        none,
        child,
        none,
      );
      const incidents = new IncidentsService(
        db as never,
        audit,
        settings,
        none,
        none,
        events,
        none,
        child,
      );
      const cases = new CasesService(
        db as never,
        audit,
        settings,
        none,
        events,
      );
      const bulk = {
        Petition: new PetitionsBulkService(db as never, audit, child),
        Incident: new IncidentsBulkService(db as never, audit, child),
        Case: new CasesBulkService(db as never, audit),
      };
      const scopeOf = (who: string) => scopes.scopeOf(id[who]);
      const batch = (ids: string[], who: string) =>
        ({
          ids,
          reason: tag,
          actorId: id[who],
          actorRole: `${tag}-role`,
          dataScope: scopeOf(who),
        }) as never;
      const gone = (row: { deletedAt: Date | null } | null) => !!row?.deletedAt;
      const label = () => `${tag}:${(n += 1)}`;
      kinds = {
        Petition: {
          create: async (unit) =>
            (
              await db.petition.create({
                data: {
                  stt: label(),
                  receivedDate: new Date('2026-01-05T00:00:00Z'),
                  senderName: tag,
                  assignedTeamId: id[unit],
                  deadline: new Date(
                    unit === 'A' ? '1901-01-01' : '1901-01-02',
                  ),
                },
              })
            ).id,
          one: (recordId, who) =>
            petitions.delete(recordId, id[who], undefined, scopeOf(who)),
          many: (ids, who) => bulk.Petition.bulkDelete(batch(ids, who)),
          deleted: async (recordId) =>
            gone(await db.petition.findUnique({ where: { id: recordId } })),
        },
        Incident: {
          create: async (unit, by) =>
            (
              await db.incident.create({
                data: {
                  code: label(),
                  name: tag,
                  status: 'TIEP_NHAN',
                  assignedTeamId: id[unit],
                  createdById: id[by],
                  deadline: new Date(
                    unit === 'A' ? '1901-01-01' : '1901-01-02',
                  ),
                },
              })
            ).id,
          one: (recordId, who) =>
            incidents.delete(
              recordId,
              tag,
              id[who],
              `${tag}-role`,
              undefined,
              scopeOf(who),
            ),
          many: (ids, who) => bulk.Incident.bulkDelete(batch(ids, who)),
          deleted: async (recordId) =>
            gone(await db.incident.findUnique({ where: { id: recordId } })),
        },
        Case: {
          create: async (unit, by) =>
            (
              await db.case.create({
                data: {
                  name: label(),
                  caseProvenance: 'DIRECT_DISCOVERY',
                  status: 'TIEP_NHAN',
                  assignedTeamId: id[unit],
                  createdById: id[by],
                },
              })
            ).id,
          one: (recordId, who) =>
            cases.delete(
              recordId,
              tag,
              id[who],
              `${tag}-role`,
              undefined,
              scopeOf(who),
            ),
          many: (ids, who) => bulk.Case.bulkDelete(batch(ids, who)),
          deleted: async (recordId) =>
            gone(await db.case.findUnique({ where: { id: recordId } })),
        },
      };
      ruleId = (
        await db.deadlineRuleVersion.create({
          data: {
            ruleKey: 'THOI_HAN_TO_CAO',
            value: 30,
            label: tag,
            legalBasis: 'spec',
            documentType: 'x',
            documentNumber: tag,
            documentIssuer: 'x',
            reason: tag,
            status: 'draft',
            proposedByType: 'SYSTEM',
          },
        })
      ).id;

      AuthzService.enforceAvailable = true;
      authz = new AuthzService(enforced(db) as never);
      scopes = new AuthzScopeService(authz);
      await authz.refresh();
      scopes.onApplicationBootstrap();
    });

    afterAll(async () => {
      if (!scratch) return;
      scopes?.onModuleDestroy();
      setEnforcement(null);
      AuthzService.enforceAvailable = false;
      authz?.onModuleDestroy();
      const people = [id.granted, id.twice, id.other];
      await db.petition.deleteMany({
        where: { stt: { startsWith: `${tag}:` } },
      });
      await db.incident.deleteMany({
        where: { code: { startsWith: `${tag}:` } },
      });
      await db.case.deleteMany({ where: { name: { startsWith: `${tag}:` } } });
      await db.deadlineRuleVersion.deleteMany({
        where: { documentNumber: tag },
      });
      await db.auditLog.deleteMany({ where: { userId: { in: people } } });
      await db.teamPermissionConfig.deleteMany({
        where: { team: { code: { startsWith: tag } } },
      });
      await db.permissionTemplate.deleteMany({
        where: { code: { startsWith: tag } },
      });
      await db.dataAccessGrant.deleteMany({ where: { granteeId: id.granted } });
      await db.userTeam.deleteMany({ where: { userId: { in: people } } });
      await db.user.deleteMany({ where: { id: { in: people } } });
      for (const key of ['A', 'B', 'root'])
        await db.team.delete({ where: { id: id[key] } });
      await db.role.delete({ where: { id: id.role } });
      await permissions.dropCreated();
      await scratch.close();
    });

    describe.each(['Petition', 'Incident', 'Case'])('%s', (kind) => {
      it.each(['granted', 'twice'])(
        '%s: a record of A is refused, one by one and in a batch; a record of B is deleted both ways',
        async (who) => {
          const { create, one, many, deleted } = kinds[kind];
          const ofA = await create('A', who);
          expect(await statusOf(one(ofA, who))).toBe(403);
          const batchOfA = await statusOf(many([ofA], who));
          // A batch of petitions is refused whole (BR-06); one of incidents or cases skips what may not be deleted.
          expect(batchOfA).toBe(kind === 'Petition' ? 403 : 200);
          expect(await deleted(ofA)).toBe(false);

          const [alone, batched] = [
            await create('B', who),
            await create('B', who),
          ];
          expect(await statusOf(one(alone, who))).toBe(200);
          expect(await statusOf(many([batched], who))).toBe(200);
          expect([await deleted(alone), await deleted(batched)]).toEqual([
            true,
            true,
          ]);
        },
      );
    });

    it('the impact of a deadline rule names only records its reader may open; the totals stay the whole organisation’s', async () => {
      const rules = new DeadlineRulesService(
        db as never,
        {} as never,
        {} as never,
      );
      const mine = await kinds.Petition.create('A', 'granted');
      const elsewhere = await db.petition.create({
        data: {
          stt: `${tag}:elsewhere`,
          receivedDate: new Date('2026-01-05T00:00:00Z'),
          senderName: tag,
          assignedTeamId: id.root,
          deadline: new Date('1900-01-01'),
        },
      });
      const everybody = await rules.previewImpact(ruleId, null);
      const reader = await rules.previewImpact(
        ruleId,
        scopes.scopeOf(id.granted),
      );
      const ids = (r: typeof reader) =>
        r.data.soonestPetitions.map((p) => p.id);
      expect(ids(everybody)).toContain(elsewhere.id);
      expect(ids(reader)).toContain(mine);
      expect(ids(reader)).not.toContain(elsewhere.id);
      expect(reader.data.counts).toEqual(everybody.data.counts);
    });
  },
);
