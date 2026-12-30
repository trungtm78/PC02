// AuthService-adjacent imports can pull the 2FA chain (ESM only). Same mock shapes as
// `authz/enforce-end-to-end.database.spec.ts`: suites share a worker's module registry.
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

import { HttpException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AdminService } from '../admin/admin.service';
import { AuditService } from '../audit/audit.service';
import { PERMISSIONS_KEY } from '../auth/decorators/permissions.decorator';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { UnitScopeService } from '../auth/services/unit-scope.service';
import { AuthzScopeService } from '../authz/authz-scope.service';
import { AuthzService } from '../authz/authz.service';
import { setEnforcement } from '../authz/enforcement';
import { ROLE_NAMES } from '../common/constants/role.constants';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import {
  dropOwnDeadlineRules,
  ensurePermissions,
  openScratchDatabase,
  ownActiveDeadlineRules,
  type EnsuredPermissions,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import {
  buildScopeFilter,
  recordInScope,
} from '../common/utils/scope-filter.util';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { resolveField } from '../document-templates/field-catalog';
import { RecordStepAccessService } from '../processing-flow/records/record-step-access.service';
import { SettingsService } from '../settings/settings.service';
import { TeamsService } from '../teams/teams.service';
import type { CreatePetitionDto } from './dto/create-petition.dto';
import type { UpdatePetitionDto } from './dto/update-petition.dto';
import { PetitionsService } from './petitions.service';
import { dropResultEntries } from './testing/petition-units.fixture';

/**
 * REGRESSION CONTRACT (docs/spec/SPEC.md AC-R01..R03, R07..R09): what people reach TODAY with permissions by team
 * ENFORCED, on a real PostgreSQL, before the work on processing units. Every petition here is assigned to a team and
 * entered by a member of that team, so none of the rules about unassigned petitions or dispatchers is stated.
 *
 *   d1  unit "Đội 1", reach TEAM_TREE (its team and the teams under it)
 *   to2 team under d1, reach TEAM_OWN; d4, t7, t8 other units, reach TEAM_OWN
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

run(
  'petition scope baseline, permissions by team enforced, on PostgreSQL',
  () => {
    jest.setTimeout(120_000);
    let scratch: ScratchDatabase;
    let db: PrismaClient;
    let authz: AuthzService;
    let scopes: AuthzScopeService;
    let petitions: PetitionsService;
    let admin: AdminService;
    let unitScopes: UnitScopeService;
    let permissions: EnsuredPermissions;
    let createdAdminRole = false;
    const tag = `psb-${randomUUID().slice(0, 8)}`;
    const team: Record<string, string> = {};
    const user: Record<string, string> = {};
    const role: Record<string, string> = {};
    const petition: Record<string, string> = {};
    const file: Record<string, string> = {};
    const UNIT_TEXT = `${tag} Tổ công tác Số 7`;

    const KEYS = [
      'read:Petition',
      'write:Petition',
      'edit:Petition',
      'read:Incident',
      'edit:Incident',
      'read:Case',
      'edit:Case',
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

    const roleOf = (who: string) =>
      who === 'admin' ? ROLE_NAMES.ADMIN : `${tag}-officer`;
    const scopeOf = (who: string) =>
      unitScopes.resolveScope(user[who], roleOf(who), false);

    const statusOf = async (attempt: Promise<unknown>): Promise<number> => {
      try {
        await attempt;
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        return error.getStatus();
      }
      return 200;
    };

    /** The labels of this suite's petitions the person's LIST returns (the `where` of the real list). */
    const listed = async (who: string) => {
      const { where } = await petitions.dungWhereDanhSach(
        { fromDate: '1990-01-01', toDate: '2100-12-31' } as never,
        await scopeOf(who),
      );
      const rows = await db.petition.findMany({
        where: { AND: [where, { stt: { startsWith: tag } }] },
        select: { id: true },
      });
      const ids = new Set(rows.map((r) => r.id));
      return Object.keys(petition)
        .filter((label) => ids.has(petition[label]))
        .sort();
    };

    const open = async (who: string, label: string) =>
      petitions.getById(petition[label], await scopeOf(who), user[who]);
    const edit = async (
      who: string,
      label: string,
      dto: Record<string, unknown>,
    ) =>
      petitions.update(
        petition[label],
        dto as UpdatePetitionDto,
        user[who],
        undefined,
        await scopeOf(who),
      );
    const stored = (label: string) =>
      db.petition.findUniqueOrThrow({ where: { id: petition[label] } });

    beforeAll(async () => {
      scratch = await openScratchDatabase(url!);
      db = scratch.db;
      await installTriggerSection(
        scratch.pg,
        '20261114100000_authz_foundation',
        'authz_bump',
      );
      await ownActiveDeadlineRules(scratch, tag, {
        THOI_HAN_TO_CAO: 30,
        THOI_HAN_KHIEU_NAI: 30,
        THOI_HAN_KIEN_NGHI: 15,
        THOI_HAN_PHAN_ANH: 15,
      });

      permissions = await ensurePermissions(scratch, KEYS);
      role.officer = (
        await db.role.create({
          data: {
            name: `${tag}-officer`,
            permissions: {
              create: KEYS.map((k) => ({ permissionId: permissions.ids[k] })),
            },
          },
        })
      ).id;
      const existingAdmin = await db.role.findUnique({
        where: { name: ROLE_NAMES.ADMIN },
      });
      createdAdminRole = !existingAdmin;
      role.admin = (
        existingAdmin ??
        (await db.role.create({ data: { name: ROLE_NAMES.ADMIN } }))
      ).id;

      for (const [key, parent] of [
        ['d1', null],
        ['to2', 'd1'],
        // Access is given to a unit under the root, never to the root itself (SPEC BR-16).
        ['pc02', null],
        ['d4', 'pc02'],
        ['t7', null],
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
      }
      for (const name of ['d1', 'to2', 'd4', 't7', 't8', 'admin']) {
        user[name] = (
          await db.user.create({
            data: {
              username: `${tag}-${name}`,
              passwordHash: 'x',
              roleId: name === 'admin' ? role.admin : role.officer,
              isActive: true,
            },
          })
        ).id;
        if (name !== 'admin')
          await db.userTeam.create({
            data: { userId: user[name], teamId: team[name] },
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
      for (const key of ['d1', 'to2', 'd4', 't7', 't8']) {
        await db.teamPermissionConfig.create({
          data: {
            teamId: team[key],
            mode: 'EXPLICIT',
            memberTemplateId: key === 'd1' ? tree : own,
          },
        });
      }

      for (const [label, unit] of [
        ['of-d1', 'd1'],
        ['of-to2', 'to2'],
        ['of-d4', 'd4'],
        ['of-t7', 't7'],
        ['step', 'd4'],
        ['print', 'to2'],
      ] as const) {
        petition[label] = (
          await db.petition.create({
            data: {
              stt: `${tag}-${label}`,
              receivedDate: new Date('2026-01-05T00:00:00Z'),
              ngayDeXuat: new Date('2026-01-05T00:00:00Z'),
              senderName: `${tag} ${label}`,
              enteredById: user[unit],
              assignedTeamId: team[unit],
              ...(label === 'print'
                ? {
                    donViGiaiQuyet: UNIT_TEXT,
                    ketQuaXuLyKhac: `${tag} first result`,
                  }
                : {}),
            } as never,
          })
        ).id;
      }

      // Vụ việc and Vụ án of two units.
      for (const unit of ['d4', 't7']) {
        file[`incident-${unit}`] = (
          await db.incident.create({
            data: {
              code: `${tag}-i-${unit}`,
              name: `${tag} i ${unit}`,
              assignedTeamId: team[unit],
            } as never,
          })
        ).id;
        file[`case-${unit}`] = (
          await db.case.create({
            data: {
              name: `${tag} c ${unit}`,
              caseCode: `${tag}-c-${unit}`,
              caseProvenance: 'DIRECT_DISCOVERY',
              assignedTeamId: team[unit],
            } as never,
          })
        ).id;
      }

      // A step being worked on a petition of d4 names unit t7.
      const flow = `${tag}-flow`;
      await db.procFlow.create({
        data: {
          id: flow,
          recordKind: 'PETITION',
          name: flow,
          createdById: user.admin,
          updatedById: user.admin,
        } as never,
      });
      await db.procFlowVersion.create({
        data: {
          id: `${flow}-v`,
          flowId: flow,
          versionNo: 1,
          status: 'PUBLISHED',
          createdById: user.admin,
        } as never,
      });
      await db.procFlowStep.create({
        data: {
          id: `${flow}-s`,
          versionId: `${flow}-v`,
          stepKey: 's1',
          order: 1,
          name: 'Verify',
          durationValue: 5,
          durationUnit: 'DAY',
          anchor: 'RECEIVED',
          redDays: 1,
          yellowDays: 2,
          greenDays: 3,
        } as never,
      });
      await db.procRecordFlow.create({
        data: {
          id: `${flow}-r`,
          recordKind: 'PETITION',
          recordId: petition.step,
          petitionId: petition.step,
          flowId: flow,
          versionId: `${flow}-v`,
          match: 'MANUAL',
        } as never,
      });
      await db.procRecordStep.create({
        data: {
          id: `${flow}-rs`,
          recordFlowId: `${flow}-r`,
          recordKind: 'PETITION',
          recordId: petition.step,
          stepId: `${flow}-s`,
          stepKey: 's1',
          order: 1,
          status: 'OPEN',
          startAt: new Date('2026-01-05T00:00:00Z'),
        } as never,
      });
      await db.procRecordStepParty.create({
        data: {
          id: `${flow}-p`,
          recordStepId: `${flow}-rs`,
          partyKind: 'TEAM',
          teamId: team.t7,
          role: 'MAIN',
          order: 1,
        } as never,
      });

      const prisma = db as never;
      const audit = new AuditService(prisma);
      const teams = new TeamsService(prisma, audit, {} as never);
      unitScopes = new UnitScopeService(prisma, teams);
      admin = new AdminService(prisma, audit, teams, {} as never);
      const stepAccess = new RecordStepAccessService(prisma, {
        isEnabled: () => Promise.resolve(true),
      } as never);
      await stepAccess.refreshSwitch();
      petitions = new PetitionsService(
        prisma,
        audit,
        new SettingsService(prisma, audit),
        new DeadlineRulesService(prisma, audit, {} as never),
        {} as never,
        { emit: () => false } as never,
        {} as never,
        {} as never,
        {} as never,
        undefined,
        undefined,
        undefined,
        stepAccess,
      );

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
      const flow = `${tag}-flow`;
      await db.procRecordStepParty.deleteMany({
        where: { recordStepId: `${flow}-rs` },
      });
      await db.procRecordStep.deleteMany({ where: { id: `${flow}-rs` } });
      await db.procRecordFlow.deleteMany({ where: { id: `${flow}-r` } });
      await db.procFlowStep.deleteMany({ where: { id: `${flow}-s` } });
      await db.procFlowVersion.deleteMany({ where: { id: `${flow}-v` } });
      await db.procFlow.deleteMany({ where: { id: flow } });
      await db.auditLog.deleteMany({ where: { userId: { in: userIds } } });
      await dropResultEntries(scratch, tag);
      await db.petition.deleteMany({ where: { stt: { startsWith: tag } } });
      await db.incident.deleteMany({ where: { code: { startsWith: tag } } });
      await db.case.deleteMany({ where: { caseCode: { startsWith: tag } } });
      await db.dataAccessGrant.deleteMany({
        where: { granteeId: { in: userIds } },
      });
      await dropOwnDeadlineRules(scratch, tag);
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
      await db.rolePermission.deleteMany({ where: { roleId: role.officer } });
      await db.role.deleteMany({
        where: {
          id: {
            in: createdAdminRole ? [role.officer, role.admin] : [role.officer],
          },
        },
      });
      await permissions?.dropCreated();
      await scratch.close();
    });

    describe('AC-R01: officers keep the rights their template gives over petitions', () => {
      it('TEAM_OWN lists only the petitions assigned to the own team', async () => {
        expect(await listed('to2')).toEqual(['of-to2', 'print']);
        expect(await listed('d4')).toEqual(['of-d4', 'step']);
      });

      it('TEAM_TREE also lists the petitions of the teams under it, never of another unit', async () => {
        expect(await listed('d1')).toEqual(['of-d1', 'of-to2', 'print']);
      });

      it.each([
        ['to2', 'of-to2'],
        ['d1', 'of-to2'],
        ['d1', 'of-d1'],
      ])(
        '%s opens %s with write access and every edited field is saved',
        async (who, label) => {
          expect((await open(who, label)).data).toMatchObject({
            quyenGhi: true,
          });
          const change = {
            senderName: `${tag} ${label} ${who}`,
            senderAddress: `address by ${who}`,
            detailContent: `content by ${who}`,
            notes: `note by ${who}`,
            deXuat: `proposal by ${who}`,
            ketQuaXuLyKhac: `result by ${who}`,
          };
          await edit(who, label, change);
          expect(await stored(label)).toMatchObject(change);
        },
      );

      it.each([
        ['to2', 'of-d1'],
        ['to2', 'of-d4'],
        ['d1', 'of-d4'],
        ['d4', 'of-to2'],
      ])(
        '%s can neither open nor edit %s, and nothing is written',
        async (who, label) => {
          expect(await statusOf(open(who, label))).toBe(403);
          expect(
            await statusOf(edit(who, label, { notes: `intruder ${who}` })),
          ).toBe(403);
          expect((await stored(label)).notes).not.toBe(`intruder ${who}`);
        },
      );

      it('a member whose template gives "add" still adds a petition for the own team and then sees it', async () => {
        const context = {
          getHandler: () => 'handler',
          getClass: () => 'controller',
          switchToHttp: () => ({
            getRequest: () => ({
              user: { id: user.to2, roleId: role.officer },
            }),
          }),
        } as unknown as ExecutionContext;
        const reflector = {
          getAllAndOverride: (key: string) =>
            key === PERMISSIONS_KEY
              ? [{ action: 'write', subject: 'Petition' }]
              : undefined,
        } as unknown as Reflector;
        expect(
          await new PermissionsGuard(reflector, db as never).canActivate(
            context,
          ),
        ).toBe(true);

        const dto = {
          stt: `${tag}-added`,
          receivedDate: '2026-01-05',
          ngayDeXuat: '2026-01-05',
          senderName: `${tag} added`,
          assignedTeamId: team.to2,
        };
        const made = await petitions.create(
          dto as CreatePetitionDto,
          user.to2,
          undefined,
          await scopeOf('to2'),
        );
        petition.added = (made as { data: { id: string } }).data.id;
        expect(await stored('added')).toMatchObject({
          assignedTeamId: team.to2,
          enteredById: user.to2,
        });
        expect(await listed('to2')).toContain('added');
        delete petition.added;
      });
    });

    describe('AC-R02: an administrator', () => {
      it('lists, opens and edits the petitions of every unit', async () => {
        expect(await listed('admin')).toEqual([
          'of-d1',
          'of-d4',
          'of-t7',
          'of-to2',
          'print',
          'step',
        ]);
        for (const label of ['of-d1', 'of-d4', 'of-t7']) {
          expect((await open('admin', label)).data).toMatchObject({
            quyenGhi: true,
          });
          await edit('admin', label, { notes: `admin ${label}` });
          expect((await stored(label)).notes).toBe(`admin ${label}`);
        }
      });
    });

    describe('AC-R03: a unit keeps its incidents (Vụ việc) and cases (Vụ án)', () => {
      it.each([
        ['Incident', 'incident'],
        ['Case', 'case'],
      ] as const)(
        '%s: the own unit sees and writes it, not the one of another unit',
        async (subject, kind) => {
          const scope = await scopeOf('d4');
          const ids = [file[`${kind}-d4`], file[`${kind}-t7`]];
          const where = {
            AND: [
              { id: { in: ids } },
              buildScopeFilter(scope, 'read', subject) as object,
            ],
          };
          const rows =
            kind === 'incident'
              ? await db.incident.findMany({ where, select: { id: true } })
              : await db.case.findMany({ where, select: { id: true } });
          expect(rows.map((r) => r.id)).toEqual([file[`${kind}-d4`]]);
          expect(
            recordInScope(
              { assignedTeamId: team.d4, ownerId: null },
              scope,
              'write',
              subject,
            ),
          ).toBe(true);
          expect(
            recordInScope(
              { assignedTeamId: team.t7, ownerId: null },
              scope,
              'write',
              subject,
            ),
          ).toBe(false);
        },
      );
    });

    describe('AC-R07: the source of a printed petition', () => {
      it('carries the text of "Đơn vị xử lý" and the latest result', async () => {
        const printed = async () => {
          const record = await petitions.loadPetitionForExport(
            petition.print,
            await scopeOf('to2'),
          );
          return {
            unit: resolveField('DON_THU', 'don_vi_giai_quyet', record),
            result: resolveField(
              'DON_THU',
              'ket_qua_xu_ly_giai_quyet_khac',
              record,
            ),
          };
        };
        expect(await printed()).toEqual({
          unit: UNIT_TEXT,
          result: `${tag} first result`,
        });
        await edit('to2', 'print', { ketQuaXuLyKhac: `${tag} latest result` });
        expect(await printed()).toEqual({
          unit: UNIT_TEXT,
          result: `${tag} latest result`,
        });
      });

      it('is refused to a unit that may not open the petition', async () => {
        expect(
          await statusOf(
            petitions.loadPetitionForExport(
              petition.print,
              await scopeOf('t8'),
            ),
          ),
        ).toBe(403);
      });
    });

    describe('AC-R08: a row-level data grant (/admin/data-grants)', () => {
      const grant = async (accessLevel: 'READ' | 'WRITE') => {
        const row = await admin.createDataAccessGrant(
          { granteeId: user.to2, teamId: team.d4, accessLevel } as never,
          user.admin,
        );
        await authz.refresh();
        return row.id;
      };
      const revoke = async (id: string) => {
        await admin.revokeDataAccessGrant(id, user.admin);
        await authz.refresh();
      };

      it('READ shows the petitions of the granted unit without write, is listed, and ends when revoked', async () => {
        const id = await grant('READ');
        try {
          expect(
            (await admin.listDataAccessGrants()).map((g) => g.id),
          ).toContain(id);
          expect(await listed('to2')).toEqual([
            'of-d4',
            'of-to2',
            'print',
            'step',
          ]);
          expect((await open('to2', 'of-d4')).data).toMatchObject({
            quyenGhi: false,
          });
          expect(
            await statusOf(edit('to2', 'of-d4', { notes: 'read grant' })),
          ).toBe(403);
        } finally {
          await revoke(id);
        }
        expect(await listed('to2')).toEqual(['of-to2', 'print']);
        expect(await statusOf(open('to2', 'of-d4'))).toBe(403);
      });

      it('WRITE lets the person edit the petitions of the granted unit', async () => {
        const id = await grant('WRITE');
        try {
          await edit('to2', 'of-d4', { notes: 'write grant' });
          expect((await stored('of-d4')).notes).toBe('write grant');
        } finally {
          await revoke(id);
        }
      });
    });

    describe('AC-R09: a unit named in a step of a processing flow', () => {
      it('opens that petition read-only, without finding it in its list and without editing it', async () => {
        const opened = await open('t7', 'step');
        expect(opened.data).toMatchObject({
          id: petition.step,
          quyenGhi: false,
        });
        expect(await listed('t7')).toEqual(['of-t7']);
        expect(await statusOf(edit('t7', 'step', { notes: 'by step' }))).toBe(
          403,
        );
        expect((await stored('step')).notes).not.toBe('by step');
      });

      it('a unit that is not named in the step cannot open it', async () => {
        expect(await statusOf(open('t8', 'step'))).toBe(403);
      });
    });
  },
);
