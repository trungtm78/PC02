import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PrismaClient, type Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuditService } from '../audit/audit.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { DataScopeInterceptor } from '../auth/interceptors/data-scope.interceptor';
import { UnitScopeService } from '../auth/services/unit-scope.service';
import { dangKyBoLocLoi } from '../common/filters/dang-ky-bo-loc-loi';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { PrismaService } from '../prisma/prisma.service';
import { TeamsService } from '../teams/teams.service';
import { StayEntryCommandService } from './stay-entry-command.service';
import { StayEntryQueryService } from './stay-entry-query.service';
import { StayLimitationService } from './stay-limitation.service';
import { StayLifecycleService } from './stay-lifecycle.service';
import {
  StayChoicesController,
  StayRegisterController,
} from './stay-register.controller';
import { StayReviewService } from './stay-review.service';

/**
 * What the screen of an entry reads, over HTTP on PostgreSQL with the real guards, scope and services (permissions by
 * team not enforced: the scope is the teams of the person).
 *
 *   `GET /stay-register/choices`: the units and officers the pickers offer, for a person who holds the register alone
 *   (no `read:Team`, no `read:User`), with the units that person may put an entry in marked;
 *   `GET /stay-register/entries/:id`: the same "may delete / may restore" as the row of the list, why a restoration is
 *   not offered (SPEC L5), and the source record (BR-18).
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const BASE = '/stay-register/entries';
const CHOICES = '/stay-register/choices';
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
/** Limitation dates no run of this suite reaches, and one every run is past. */
const FAR = day('2090-01-01');
const PAST = day('2001-01-01');

interface Choices {
  canCreate: boolean;
  canEdit: boolean;
  units: { id: string; name: string; writable: boolean }[];
  officers: Record<string, unknown>[];
}

interface View {
  canDelete: boolean;
  canRestore: boolean;
  restoreBlock: { reason: string; recordStatus?: string } | null;
  sourceRecord: Record<string, unknown> | null;
  [key: string]: unknown;
}

run('What the screen of a stay entry reads, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  const tag = `scr-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let db: PrismaClient;
  let app: INestApplication;
  let switchedOn = true;
  let n = 0;

  const get = (who: string, path: string) =>
    request(app.getHttpServer() as App)
      .get(path)
      .set('x-user', id[who]);

  const choices = async (who: string, register = 'SUSPENSION') =>
    (await get(who, `${CHOICES}?register=${register}`).expect(200))
      .body as Choices;

  /** The units of this suite among the answer (the scratch database is shared). */
  const ownUnits = (body: Choices) =>
    body.units
      .filter((unit) => unit.name.startsWith(tag))
      .map((unit) => [unit.id, unit.writable]);

  const incident = async (
    over: Partial<Prisma.IncidentUncheckedCreateInput> = {},
  ) => {
    n += 1;
    return db.incident.create({
      data: {
        code: `${tag}-VV${n}`,
        name: `${tag} incident ${n}`,
        status: 'TAM_DINH_CHI',
        assignedTeamId: id.A,
        ...over,
      },
    });
  };

  const entry = async (
    over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
  ) => {
    n += 1;
    return db.stayEntry.create({
      data: {
        code: `${tag}-E${n}`,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        source: 'MANUAL',
        assignedTeamId: id.A,
        limitationEndsOn: FAR,
        ...over,
      },
    });
  };

  const view = async (who: string, entryId: string) =>
    (await get(who, `${BASE}/${entryId}`).expect(200)).body as View;

  /** The row of the same entry in the list, to compare what it offers with what the detail offers. */
  const listed = async (who: string, entryId: string, recordKind: string) => {
    const res = await get(who, BASE).query({
      register: 'SUSPENSION',
      recordKind,
      tk: `*~${tag}`,
    });
    expect(res.status).toBe(200);
    const items = (
      res.body as {
        items: { id: string; can: { delete: boolean; restore: boolean } }[];
      }
    ).items;
    const found = items.find((item) => item.id === entryId);
    if (!found) throw new Error(`entry ${entryId} is not in the list`);
    return found.can;
  };

  beforeAll(async () => {
    const u = new URL(url!);
    if (
      u.hostname !== '127.0.0.1' ||
      !['/pc02_dynamic_reports_test', '/pc02_goiy_scope_test'].includes(
        u.pathname,
      )
    ) {
      throw new Error(
        'Refused: DYN_REPORTS_DATABASE_URL must point at the local scratch database',
      );
    }
    db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url! }),
    });

    const register = ['read', 'write', 'edit', 'delete', 'restore'].map(
      (action) => `${action}:SuspensionEntry`,
    );
    const permission: Record<string, string> = {};
    for (const key of [
      ...register,
      'read:DiscontinuationEntry',
      'restore:DiscontinuationEntry',
      'read:Incident',
      'edit:Incident',
      'read:Case',
      'edit:Case',
      'read_sensitive:CaseGovernance',
    ]) {
      const [action, subject] = key.split(':');
      permission[key] = (
        await db.permission.upsert({
          where: { action_subject: { action, subject } },
          update: {},
          create: { action, subject },
        })
      ).id;
    }

    const team = async (
      key: string,
      over: Partial<Prisma.TeamUncheckedCreateInput> = {},
    ) => {
      id[key] = (
        await db.team.create({
          data: { code: `${tag}-${key}`, name: `${tag} ${key}`, ...over },
        })
      ).id;
    };
    await team('A');
    await team('B');
    await team('stopped', { status: 'INACTIVE' });
    const ward = await db.directory.create({
      data: { type: 'WARD', code: `${tag}-ward`, name: `${tag} ward` },
    });
    await team('police', { wardId: ward.id });

    const people: Record<string, { keys: string[]; teams: string[] }> = {
      officer: {
        keys: [...register, 'read:Incident', 'edit:Incident', 'read:Case'],
        teams: ['A'],
      },
      // Reads both registers and the records, changes nothing.
      leader: {
        keys: [
          'read:SuspensionEntry',
          'read:DiscontinuationEntry',
          'read:Incident',
          'read:Case',
        ],
        teams: ['A', 'B'],
      },
      registerOnly: { keys: ['read:SuspensionEntry'], teams: ['A'] },
      // Adds entries, changes none; and the other way round.
      creator: {
        keys: ['read:SuspensionEntry', 'write:SuspensionEntry'],
        teams: ['A'],
      },
      editor: {
        keys: ['read:SuspensionEntry', 'edit:SuspensionEntry'],
        teams: ['A'],
      },
      // Reads restricted case fields.
      sensitive: {
        keys: [
          'read:SuspensionEntry',
          'read:Case',
          'read_sensitive:CaseGovernance',
        ],
        teams: ['A'],
      },
      // Works the register on cases as well as the officer does on incidents, and restores in both registers.
      caseOfficer: {
        keys: [
          ...register,
          'read:DiscontinuationEntry',
          'restore:DiscontinuationEntry',
          'read:Case',
          'edit:Case',
        ],
        teams: ['A'],
      },
      outsider: { keys: ['read:Incident'], teams: ['A'] },
      wardOfficer: { keys: [], teams: ['police'] },
      locked: { keys: [], teams: ['A'] },
    };
    for (const [who, { keys, teams }] of Object.entries(people)) {
      const role = await db.role.create({ data: { name: `${tag}-${who}` } });
      await db.rolePermission.createMany({
        data: keys.map((key) => ({
          roleId: role.id,
          permissionId: permission[key],
        })),
      });
      id[who] = (
        await db.user.create({
          data: {
            username: `${tag}-${who}`,
            email: `${tag}-${who}@example.test`,
            firstName: who,
            lastName: tag,
            passwordHash: 'x',
            roleId: role.id,
            isActive: who !== 'locked',
          },
        })
      ).id;
      await db.userTeam.createMany({
        data: teams.map((key) => ({
          userId: id[who],
          teamId: id[key],
          isLeader: who === 'leader' && key === 'A',
        })),
      });
    }

    const prisma = db as unknown as PrismaService;
    const module = await Test.createTestingModule({
      controllers: [StayRegisterController, StayChoicesController],
      providers: [
        StayEntryCommandService,
        StayEntryQueryService,
        StayLimitationService,
        StayLifecycleService,
        StayReviewService,
        AuditService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: FeatureFlagsService,
          useValue: { isEnabled: () => Promise.resolve(switchedOn) },
        },
        {
          provide: UnitScopeService,
          useValue: new UnitScopeService(
            prisma,
            new TeamsService(prisma, undefined as never, undefined as never),
          ),
        },
        { provide: APP_INTERCEPTOR, useClass: DataScopeInterceptor },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: async (context: {
          switchToHttp(): {
            getRequest(): { headers: Record<string, string>; user?: unknown };
          };
        }) => {
          const req = context.switchToHttp().getRequest();
          const user = await db.user.findUniqueOrThrow({
            where: { id: req.headers['x-user'] },
            include: { role: true },
          });
          req.user = {
            id: user.id,
            role: user.role.name,
            roleId: user.roleId,
            canDispatch: false,
          };
          return true;
        },
      })
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    dangKyBoLocLoi(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    const own = { startsWith: tag };
    await db.stayEntry.deleteMany({ where: { code: own } });
    await db.incident.deleteMany({ where: { code: own } });
    await db.case.deleteMany({ where: { name: own } });
    await db.caseFieldDefinitionVersion.deleteMany({ where: { code: own } });
    await db.userTeam.deleteMany({ where: { user: { username: own } } });
    await db.user.deleteMany({ where: { username: own } });
    await db.rolePermission.deleteMany({ where: { role: { name: own } } });
    await db.role.deleteMany({ where: { name: own } });
    await db.team.deleteMany({ where: { code: own } });
    await db.directory.deleteMany({ where: { code: own } });
    await db.$disconnect();
  });

  describe('GET /stay-register/choices', () => {
    it('gives the holder of the register alone the working units, the own one writable for who writes entries', async () => {
      // Not `read:Team`, not `read:User`: the routes of teams and users would refuse this person.
      const body = await choices('officer');
      // Stopped teams and ward police units are not custody units; team B is outside this person's reach (AC-75).
      expect(ownUnits(body)).toEqual([[id.A, true]]);
      expect(Object.keys(body.units[0]).sort()).toEqual([
        'id',
        'name',
        'writable',
      ]);
    });

    it('says apart whether entries may be added and changed; a unit is writable for either', async () => {
      for (const [who, canCreate, canEdit] of [
        ['officer', true, true],
        ['creator', true, false],
        ['editor', false, true],
        ['registerOnly', false, false],
      ] as const) {
        const body = await choices(who);
        expect([who, body.canCreate, body.canEdit]).toEqual([
          who,
          canCreate,
          canEdit,
        ]);
        expect(ownUnits(body)).toEqual([[id.A, canCreate || canEdit]]);
      }
    });

    it('gives a person who only reads the register the lists of the filter, no unit writable', async () => {
      const body = await choices('leader');
      expect(ownUnits(body)).toEqual([
        [id.A, false],
        [id.B, false],
      ]);
      expect(body.officers.map((o) => o.id)).toContain(id.officer);
    });

    it('lists the officers with their teams and nothing else about them', async () => {
      // Of no unit in reach, but keeping an entry this person reads.
      await entry({ custodyOfficerId: id.wardOfficer });

      const { officers } = await choices('registerOnly');
      const ids = officers.map((o) => o.id);
      expect(ids).toEqual(
        expect.arrayContaining([id.officer, id.leader, id.wardOfficer]),
      );
      expect(ids).not.toContain(id.locked);
      expect(officers.find((o) => o.id === id.leader)).toEqual({
        id: id.leader,
        username: `${tag}-leader`,
        firstName: 'leader',
        lastName: tag,
        isActive: true,
        // The leader is of team B too, which this person does not reach.
        teams: [
          {
            teamId: id.A,
            teamName: `${tag} A`,
            isLeader: true,
            laDiaBan: false,
          },
        ],
      });
      expect(officers.find((o) => o.id === id.wardOfficer)).toMatchObject({
        teams: [],
      });
    });

    it('asks for `read` of the register named: 403 without it, 400 without a register', async () => {
      await get('registerOnly', `${CHOICES}?register=DISCONTINUATION`).expect(
        403,
      );
      await get('outsider', `${CHOICES}?register=SUSPENSION`).expect(403);
      await get('leader', `${CHOICES}?register=DISCONTINUATION`).expect(200);
      await get('officer', CHOICES).expect(400);
      await get('officer', `${CHOICES}?register=OTHER`).expect(400);
    });

    // The form of a legal action on a case offers these lists, and a record is suspended whether or not the register is
    // switched on (BR-26): unlike the routes of the register's screens, this one does not go away (AC-81).
    it('is still there while the registers are switched off', async () => {
      switchedOn = false;
      try {
        await get('officer', `${CHOICES}?register=SUSPENSION`).expect(200);
      } finally {
        switchedOn = true;
      }
    });
  });

  describe('GET /stay-register/entries/:id', () => {
    // The screen offers "Sửa" from this, not from the role: changing reaches no further than the write reach.
    it('says whether the person may edit this entry, as its row of the list does', async () => {
      const own = await entry();
      const other = await entry({ assignedTeamId: id.B });
      const canEdit = async (who: string, entryId: string) =>
        (await view(who, entryId)).canEdit;
      const inList = async (who: string, entryId: string) =>
        (
          (await listed(who, entryId, 'INCIDENT')) as unknown as {
            edit: boolean;
          }
        ).edit;

      expect(await canEdit('officer', own.id)).toBe(true);
      expect(await inList('officer', own.id)).toBe(true);
      // Reads both teams, holds no permission to edit.
      expect(await canEdit('leader', own.id)).toBe(false);
      expect(await inList('leader', own.id)).toBe(false);
      // Holds the permission and reads team B through a grant that writes nothing: the role alone would offer "Sửa".
      await get('editor', `${BASE}/${other.id}`).expect(404);
      const grant = await db.dataAccessGrant.create({
        data: {
          granteeId: id.editor,
          teamId: id.B,
          accessLevel: 'READ',
          grantedById: id.officer,
        },
      });
      try {
        expect(await canEdit('editor', other.id)).toBe(false);
        expect(await inList('editor', other.id)).toBe(false);
        expect(await canEdit('editor', own.id)).toBe(true);
      } finally {
        await db.dataAccessGrant.delete({ where: { id: grant.id } });
      }
    });

    it('offers delete and restore as the row of the list does, and names the source incident', async () => {
      const record = await incident();
      const row = await entry({ incidentId: record.id, everLinked: true });
      const body = await view('officer', row.id);
      // A linked entry is never deleted (BR-19).
      expect(body).toMatchObject({
        canDelete: false,
        canRestore: true,
        restoreBlock: null,
      });
      expect(body.sourceRecord).toEqual({
        kind: 'INCIDENT',
        id: record.id,
        code: record.code,
        name: record.name,
        deleted: false,
      });
      // The raw relations do not travel beside it.
      expect(body).not.toHaveProperty('incident');
      expect(body).not.toHaveProperty('case');
      expect(await listed('officer', row.id, 'INCIDENT')).toMatchObject({
        delete: false,
        restore: true,
      });
      // One never linked, typed by hand: theirs to delete.
      const unlinked = await entry();
      expect(await view('officer', unlinked.id)).toMatchObject({
        canDelete: true,
        canRestore: false,
      });
      expect(await listed('officer', unlinked.id, 'INCIDENT')).toMatchObject({
        delete: true,
      });

      // Who only reads is offered nothing, and no reason: there is no button to replace.
      expect(await view('leader', row.id)).toMatchObject({
        canDelete: false,
        canRestore: false,
        restoreBlock: null,
        sourceRecord: { id: record.id },
      });
    });

    // AC-91, both registers: the restore box of an entry with no record is replaced by why it is not there. The
    // discontinuation entry is what recording an expiry leaves (AC-90).
    it.each(['SUSPENSION', 'DISCONTINUATION'] as const)(
      'offers no restoration of an expired entry with no record, and says why (%s)',
      async (register) => {
        const over = { register, recordKind: 'CASE' as const };
        const running = await entry(over);
        expect(await view('caseOfficer', running.id)).toMatchObject({
          canRestoreUnattached: true,
          restoreBlock: null,
        });
        const expired = await entry({
          ...over,
          limitationEndsOn: new Date('2020-01-01T00:00:00.000Z'),
        });
        expect(await view('caseOfficer', expired.id)).toMatchObject({
          canRestore: false,
          canRestoreUnattached: false,
          canCreateRecord: false,
          restoreBlock: { reason: 'LIMITATION_EXPIRED' },
        });
      },
    );

    it('does not offer to delete an entry the command refuses (ever linked, or loaded from legacy data)', async () => {
      for (const over of [
        { everLinked: true },
        { source: 'LEGACY' as const },
      ]) {
        const row = await entry(over);
        expect(await view('officer', row.id)).toMatchObject({
          canDelete: false,
        });
        expect(await listed('officer', row.id, 'INCIDENT')).toMatchObject({
          delete: false,
        });
      }
    });

    it('says the limitation has run out, to who would otherwise restore it (SPEC L5, AC-91)', async () => {
      const record = await incident();
      const row = await entry({
        incidentId: record.id,
        limitationEndsOn: PAST,
      });
      expect(await view('officer', row.id)).toMatchObject({
        canRestore: false,
        restoreBlock: { reason: 'LIMITATION_EXPIRED' },
      });
      expect(await listed('officer', row.id, 'INCIDENT')).toMatchObject({
        restore: false,
      });
      expect(await view('leader', row.id)).toMatchObject({
        canRestore: false,
        restoreBlock: null,
      });
    });

    it('says the incident is no longer suspended, with the status it is in (SPEC L5)', async () => {
      // In force and run out as well: the status is what the restore door refuses first.
      for (const limitationEndsOn of [FAR, PAST]) {
        const record = await incident({ status: 'DA_GIAI_QUYET' });
        const row = await entry({ incidentId: record.id, limitationEndsOn });
        expect(await view('officer', row.id)).toMatchObject({
          canRestore: false,
          restoreBlock: {
            reason: 'RECORD_NOT_SUSPENDED',
            recordStatus: 'DA_GIAI_QUYET',
          },
        });
      }
    });

    it('offers no restore while the decision is dated after today: no restoration date would be accepted', async () => {
      const record = await incident();
      const row = await entry({
        incidentId: record.id,
        everLinked: true,
        decisionDate: day('2089-01-01'),
      });
      expect(await view('officer', row.id)).toMatchObject({
        canRestore: false,
        restoreBlock: { reason: 'DECISION_DATE_IN_FUTURE' },
      });
      expect(await listed('officer', row.id, 'INCIDENT')).toMatchObject({
        restore: false,
      });
    });

    /** A case whose pinned field definition restricts `keys`, and an entry of it. */
    const restrictedCase = async (keys: string[], status = 'PUBLISHED') => {
      n += 1;
      const definition = await db.caseFieldDefinitionVersion.create({
        data: {
          code: `${tag}-def${n}`,
          status,
          publishedAt: status === 'PUBLISHED' ? new Date() : null,
          authorId: id.officer,
          contentHash: `${tag}-def${n}`,
          definition: {
            fields: [],
            fieldPolicies: keys.map((key) => ({
              key,
              sensitivity: 'RESTRICTED',
            })),
          },
        },
      });
      const record = await db.case.create({
        data: {
          name: `${tag} secret name ${n}`,
          caseCode: `${tag}-SECRET-${n}`,
          assignedTeamId: id.A,
          caseProvenance: 'DIRECT_DISCOVERY',
          fieldDefinitionVersionId: definition.id,
        },
      });
      const row = await entry({
        recordKind: 'CASE',
        caseId: record.id,
        everLinked: true,
      });
      return { record, row };
    };

    it.each([
      ['name', ['name']],
      ['caseCode', ['caseCode']],
    ])(
      'hides the case field restricted by its definition (%s) from who may not read sensitive fields (BR-18)',
      async (_name, keys) => {
        const { record, row } = await restrictedCase(keys);
        const hidden = keys.includes('name') ? record.name : record.caseCode!;

        const res = await get('officer', `${BASE}/${row.id}`).expect(200);
        expect((res.body as View).sourceRecord).toEqual({
          kind: 'CASE',
          id: record.id,
          code: keys.includes('caseCode') ? null : record.caseCode,
          name: keys.includes('name') ? null : record.name,
          deleted: false,
        });
        expect(JSON.stringify(res.body)).not.toContain(hidden);
        expect(res.body).not.toHaveProperty('case');

        expect((await view('sensitive', row.id)).sourceRecord).toMatchObject({
          code: record.caseCode,
          name: record.name,
        });
      },
    );

    it('names nothing of a case whose pinned definition cannot be applied', async () => {
      const { record, row } = await restrictedCase([], 'DRAFT');
      expect((await view('officer', row.id)).sourceRecord).toEqual({
        kind: 'CASE',
        id: record.id,
        code: null,
        name: null,
        deleted: false,
      });
    });

    it('carries the restoration of a restored entry and offers no restore', async () => {
      const record = await incident({ status: 'DANG_XAC_MINH' });
      const row = await entry({
        incidentId: record.id,
        status: 'RESTORED',
        everLinked: true,
        restoreDecisionNumber: '12/QĐ-PH',
        restoreDecisionDate: day('2026-12-10'),
        restoreBasis: 'basis',
        restoreResult: 'DANG_XAC_MINH',
        note: 'note',
      });
      expect(await view('officer', row.id)).toMatchObject({
        status: 'RESTORED',
        restoreDecisionNumber: '12/QĐ-PH',
        restoreDecisionDate: '2026-12-10T00:00:00.000Z',
        restoreBasis: 'basis',
        restoreResult: 'DANG_XAC_MINH',
        note: 'note',
        canDelete: false,
        canRestore: false,
        restoreBlock: null,
      });
    });

    it('offers "Phục hồi" of an entry about a suspended case to who changes that case, row and form alike', async () => {
      const record = await db.case.create({
        data: {
          name: `${tag} restorable case`,
          caseCode: `${tag}-RC`,
          status: 'TAM_DINH_CHI',
          assignedTeamId: id.A,
          caseProvenance: 'DIRECT_DISCOVERY',
        },
      });
      const row = await entry({
        recordKind: 'CASE',
        caseId: record.id,
        everLinked: true,
      });
      expect(await view('caseOfficer', row.id)).toMatchObject({
        canRestore: true,
        restoreBlock: null,
      });
      expect(await listed('caseOfficer', row.id, 'CASE')).toMatchObject({
        restore: true,
      });
      // Without the right to change cases there is no button.
      expect(await view('officer', row.id)).toMatchObject({
        canRestore: false,
        restoreBlock: null,
      });
    });

    it('names the source case by its record code, and nothing for an entry with no record', async () => {
      const record = await db.case.create({
        data: {
          name: `${tag} case`,
          caseCode: `${tag}-HS`,
          assignedTeamId: id.A,
          caseProvenance: 'DIRECT_DISCOVERY',
        },
      });
      const linked = await entry({
        recordKind: 'CASE',
        caseId: record.id,
        everLinked: true,
      });
      expect((await view('officer', linked.id)).sourceRecord).toEqual({
        kind: 'CASE',
        id: record.id,
        code: `${tag}-HS`,
        name: `${tag} case`,
        deleted: false,
      });

      const unlinked = await entry({ recordKind: 'CASE' });
      expect((await view('officer', unlinked.id)).sourceRecord).toBeNull();
    });

    it('marks a source record that was deleted, so that no link leads to it', async () => {
      const record = await incident({ deletedAt: new Date() });
      const row = await entry({
        incidentId: record.id,
        status: 'RESTORED',
        everLinked: true,
      });
      expect((await view('officer', row.id)).sourceRecord).toMatchObject({
        id: record.id,
        deleted: true,
      });
    });

    it('gives nothing of an entry, so nothing of its record, to who cannot read the record (BR-18)', async () => {
      const record = await incident();
      const row = await entry({ incidentId: record.id });
      const res = await get('registerOnly', `${BASE}/${row.id}`).expect(404);
      expect(JSON.stringify(res.body)).not.toContain(record.code);
    });
  });
});
