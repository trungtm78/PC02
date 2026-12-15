import {
  INestApplication,
  ValidationPipe,
  type InjectionToken,
} from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { Prisma, StayEntry } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuditService } from '../audit/audit.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { DataScopeInterceptor } from '../auth/interceptors/data-scope.interceptor';
import { UnitScopeService } from '../auth/services/unit-scope.service';
import { dangKyBoLocLoi } from '../common/filters/dang-ky-bo-loc-loi';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { PrismaService } from '../prisma/prisma.service';
import { TeamsService } from '../teams/teams.service';
import { StayBulkController } from './stay-bulk.controller';
import { StayBulkService } from './stay-bulk.service';
import { StayEntryCommandService } from './stay-entry-command.service';
import { StayEntryQueryService } from './stay-entry-query.service';
import { StayLimitationService } from './stay-limitation.service';
import { STAY_AUDIT, STAY_ERROR } from './stay-register.codes';

/**
 * Bulk commands on the list (SPEC AC-03, AC-53) over HTTP on PostgreSQL, group "several rows at once". Expected values
 * come from the SPEC, not from running the code:
 *   deleting five rows of which two cannot be deleted deletes three and says why for the two, without stopping the
 *   others; each row is its own command (its own audit line); a stale stamp refuses that row only; the permission is the
 *   one of the register each row belongs to; a person without the right is refused at the door and nothing is deleted.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

interface BulkBody {
  deleted: { id: string; code: string }[];
  refused: { id: string; code: string; details: unknown[] }[];
}

run('bulk delete of the stay register on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let app: INestApplication;
  const tag = `blk-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const entries: Record<string, StayEntry> = {};
  let n = 0;

  const server = () => app.getHttpServer() as App;
  const stampOf = (name: string) => entries[name].updatedAt.toISOString();
  const item = (name: string, expectedUpdatedAt = stampOf(name)) => ({
    id: entries[name].id,
    expectedUpdatedAt,
  });
  const post = (who: string, items: unknown[]) =>
    request(server())
      .post('/stay-register/bulk/delete')
      .set('x-user', id[who])
      .send({ items });
  const exists = async (name: string) =>
    (await scratch.db.stayEntry.count({ where: { id: entries[name].id } })) ===
    1;
  const make = async (
    name: string,
    over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
  ) => {
    n += 1;
    entries[name] = await scratch.db.stayEntry.create({
      data: {
        code: `${tag}-${name}`,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        source: 'MANUAL',
        crimeId: id.crime,
        content: `${tag} content ${n}`,
        decisionNumber: `${tag}-QD-${name}`,
        decisionDate: day('2084-03-10'),
        receivedOn: day('2084-02-01'),
        occurredOn: day('2084-01-15'),
        severity: 'NGHIEM_TRONG',
        assignedTeamId: id.A,
        custodyOfficerId: id.deleter,
        limitationEndsOn: day('2090-01-01'),
        ...over,
      },
    });
    return entries[name];
  };
  const deletions = (names: string[]) =>
    scratch.db.auditLog.findMany({
      where: {
        action: STAY_AUDIT.ENTRY_DELETED,
        subjectId: { in: names.map((name) => entries[name].id) },
      },
    });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    const keys = [
      'read:SuspensionEntry',
      'read:DiscontinuationEntry',
      // Reading an entry of the discontinuation register needs the case it is linked to to be readable.
      'read:Case',
      'delete:SuspensionEntry',
    ];
    const permission: Record<string, string> = {};
    for (const key of keys) {
      const [action, subject] = key.split(':');
      permission[key] = (
        await db.permission.upsert({
          where: { action_subject: { action, subject } },
          update: {},
          create: { action, subject },
        })
      ).id;
    }
    for (const team of ['A', 'B']) {
      id[team] = (
        await db.team.create({
          data: { code: `${tag}-${team}`, name: `${tag} ${team}` },
        })
      ).id;
    }
    for (const [who, held, team] of [
      ['deleter', keys, 'A'],
      ['reader', keys.slice(0, 2), 'A'],
    ] as [string, string[], string][]) {
      const role = await db.role.create({ data: { name: `${tag}-${who}` } });
      await db.rolePermission.createMany({
        data: held.map((key) => ({
          roleId: role.id,
          permissionId: permission[key],
        })),
      });
      id[who] = (
        await db.user.create({
          data: {
            username: `${tag}-${who}`,
            firstName: who,
            lastName: tag,
            passwordHash: 'x',
            roleId: role.id,
          },
        })
      ).id;
      await db.userTeam.create({
        data: { userId: id[who], teamId: id[team] },
      });
    }
    id.crime = (
      await db.crime.create({
        data: {
          code: `${tag}-crime`,
          name: `${tag} crime`,
          articleNo: 996,
          chapter: 'XIV',
        },
      })
    ).id;

    const prisma = scratch.db as unknown as PrismaService;
    const module = await Test.createTestingModule({
      controllers: [StayBulkController],
      providers: [
        StayBulkService,
        // Other commands of the bulk controller (archive) are not used here: stubs for what it asks for beyond the service.
        ...(
          (Reflect.getMetadata('design:paramtypes', StayBulkController) ??
            []) as InjectionToken[]
        )
          .filter((token) => token !== StayBulkService)
          .map((token) => ({ provide: token, useValue: {} })),
        StayEntryQueryService,
        StayEntryCommandService,
        StayLimitationService,
        AuditService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: FeatureFlagsService,
          useValue: { isEnabled: () => Promise.resolve(true) },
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
    const { db } = scratch;
    const own = { startsWith: tag };
    const users = (
      await db.user.findMany({
        where: { username: own },
        select: { id: true },
      })
    ).map((u) => u.id);
    await db.auditLog.deleteMany({ where: { userId: { in: users } } });
    await db.stayEntry.deleteMany({ where: { code: own } });
    await db.case.deleteMany({ where: { name: own } });
    await db.crime.deleteMany({ where: { code: own } });
    await db.userTeam.deleteMany({ where: { user: { username: own } } });
    await db.user.deleteMany({ where: { username: own } });
    await db.rolePermission.deleteMany({ where: { role: { name: own } } });
    await db.role.deleteMany({ where: { name: own } });
    await db.team.deleteMany({ where: { code: own } });
    await scratch.close();
  });

  describe('several rows at once', () => {
    it('deletes 3 of 5 rows and gives the reason of the 2 that cannot be deleted', async () => {
      await make('d1');
      await make('d2');
      await make('d3');
      await make('ended', { status: 'EXPIRED' });
      await make('foreign', { assignedTeamId: id.B, custodyOfficerId: null });

      const res = await post('deleter', [
        item('d1'),
        item('ended'),
        item('d2'),
        item('foreign'),
        item('d3'),
      ]);

      expect(res.status).toBe(200);
      const body = res.body as BulkBody;
      expect(body.deleted.map((row) => row.code).sort()).toEqual([
        `${tag}-d1`,
        `${tag}-d2`,
        `${tag}-d3`,
      ]);
      const reasons = Object.fromEntries(
        body.refused.map((row) => [row.id, row.code]),
      );
      expect(reasons).toEqual({
        [entries.ended.id]: STAY_ERROR.DELETE_NOT_ACTIVE,
        // An entry outside the person's reach is "not found", as for a single delete: nothing is learnt of it.
        [entries.foreign.id]: STAY_ERROR.ENTRY_NOT_FOUND,
      });
      expect(await exists('d1')).toBe(false);
      expect(await exists('d2')).toBe(false);
      expect(await exists('d3')).toBe(false);
      expect(await exists('ended')).toBe(true);
      expect(await exists('foreign')).toBe(true);
    });

    it('writes one audit line per deleted row and none for a refused one, with no content in them', async () => {
      await make('a1');
      await make('a2');
      await make('a3', { status: 'EXPIRED' });
      await post('deleter', [item('a1'), item('a2'), item('a3')]).expect(200);

      const lines = await deletions(['a1', 'a2', 'a3']);
      expect(lines.map((line) => line.subjectId).sort()).toEqual(
        [entries.a1.id, entries.a2.id].sort(),
      );
      for (const line of lines) {
        expect(line.userId).toBe(id.deleter);
        const text = JSON.stringify(line.metadata);
        expect(text).not.toContain(`${tag} content`);
        expect(text).not.toContain('QD');
      }
    });

    it('refuses a row whose stamp is stale and deletes the others', async () => {
      await make('s1');
      await make('s2');
      const res = await post('deleter', [
        item('s1', '2001-01-01T00:00:00.000Z'),
        item('s2'),
      ]).expect(200);

      const body = res.body as BulkBody;
      expect(body.deleted.map((row) => row.id)).toEqual([entries.s2.id]);
      expect(body.refused).toEqual([
        {
          id: entries.s1.id,
          code: STAY_ERROR.ENTRY_CHANGED,
          details: [expect.anything()],
        },
      ]);
      expect(await exists('s1')).toBe(true);
      expect(await exists('s2')).toBe(false);
    });

    it('deletes a row named twice once, and does not call the second naming a refusal', async () => {
      await make('t1');
      const res = await post('deleter', [item('t1'), item('t1')]).expect(200);

      const body = res.body as BulkBody;
      expect(body.deleted).toHaveLength(1);
      expect(body.refused).toEqual([]);
      expect(await deletions(['t1'])).toHaveLength(1);
    });

    it('asks the permission of the register each row belongs to', async () => {
      await make('own');
      // The register of the discontinuations takes cases only (the CHECK of the migration): a case entry.
      const record = await scratch.db.case.create({
        data: {
          name: `${tag} case`,
          assignedTeamId: id.A,
          caseProvenance: 'DIRECT_DISCOVERY',
        },
      });
      await make('other-register', {
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
        caseId: record.id,
        source: 'FROM_CASE',
      });
      const res = await post('deleter', [
        item('own'),
        item('other-register'),
      ]).expect(200);

      const body = res.body as BulkBody;
      expect(body.deleted.map((row) => row.id)).toEqual([entries.own.id]);
      expect(body.refused.map((row) => row.code)).toEqual([
        STAY_ERROR.BULK_FORBIDDEN,
      ]);
      expect(await exists('other-register')).toBe(true);
    });

    it('is refused at the door, deleting nothing, for a person who does not hold the right to delete', async () => {
      await make('r1');
      await post('reader', [item('r1')]).expect(403);
      expect(await exists('r1')).toBe(true);
    });

    it('does not let one row that fails unexpectedly stop the rows after it', async () => {
      await make('u1');
      await make('u2');
      const commands = app.get<StayEntryCommandService>(
        StayEntryCommandService,
      );
      // `bind` is untyped here (no strictBindCallApply): the original is kept to be called for the other rows.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      const real: typeof commands.remove = commands.remove.bind(commands);
      const spy = jest
        .spyOn(commands, 'remove')
        .mockImplementation((actor, scope, entryId, stamp) =>
          entryId === entries.u1.id
            ? Promise.reject(new Error('disk on fire'))
            : real(actor, scope, entryId, stamp),
        );
      try {
        const res = await post('deleter', [item('u1'), item('u2')]).expect(200);
        const body = res.body as BulkBody;
        expect(body.refused).toEqual([
          { id: entries.u1.id, code: STAY_ERROR.BULK_ITEM_FAILED, details: [] },
        ]);
        // What went wrong is logged, never sent to the screen.
        expect(JSON.stringify(res.body)).not.toContain('disk on fire');
        expect(body.deleted.map((row) => row.id)).toEqual([entries.u2.id]);
      } finally {
        spy.mockRestore();
      }
      expect(await exists('u1')).toBe(true);
      expect(await exists('u2')).toBe(false);
    });

    it('refuses an empty selection and one above the ceiling at the door', async () => {
      await post('deleter', []).expect(400);
      const many = Array.from({ length: 101 }, () => ({
        id: randomUUID(),
        expectedUpdatedAt: new Date().toISOString(),
      }));
      await post('deleter', many).expect(400);
    });
  });
});
