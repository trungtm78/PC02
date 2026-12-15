import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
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
import { STAY_DIRECTORY_TYPE } from './stay-directory-types';
import { StayEntryCommandService } from './stay-entry-command.service';
import { StayEntryQueryService } from './stay-entry-query.service';
import { StayLimitationService } from './stay-limitation.service';
import { StayLifecycleService } from './stay-lifecycle.service';
import { StayRegisterController } from './stay-register.controller';
import { StayReviewService } from './stay-review.service';

/**
 * AC-74 per register, on PostgreSQL with the real services, guards and scope, with permissions by team NOT enforced:
 * there the scope is the teams of the person, the same for both registers, so it does not tell the registers apart.
 * A person who works both teams' entries of one register must get nothing of the other through a route that serves
 * both: "not found" without `read` of it, 403 with `read` but without the action.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

const ACTIONS = ['read', 'write', 'edit', 'delete', 'recordReview'] as const;
const SUBJECTS = ['SuspensionEntry', 'DiscontinuationEntry'] as const;
const BASE = '/stay-register/entries';
/** The year of the decisions of this spec: its own, so that no other spec counts the same codes. */
const YEAR = 1963;

run(
  'StayRegisterController on PostgreSQL: the permission of the register addressed',
  () => {
    const tag = `ctl-${randomUUID().slice(0, 8)}`;
    const id: Record<string, string> = {};
    let db: PrismaClient;
    let app: INestApplication;
    let n = 0;

    const as = (who: string) => {
      const server = app.getHttpServer() as App;
      return {
        get: (path: string) => request(server).get(path).set('x-user', id[who]),
        post: (path: string) =>
          request(server).post(path).set('x-user', id[who]),
        patch: (path: string) =>
          request(server).patch(path).set('x-user', id[who]),
        delete: (path: string) =>
          request(server).delete(path).set('x-user', id[who]),
      };
    };

    const form = (register: 'SUSPENSION' | 'DISCONTINUATION') => {
      n += 1;
      return {
        register,
        recordKind: 'CASE',
        crimeId: id.crime,
        content: `${tag} content ${n}`,
        decisionNumber: `${n}/${tag}`,
        decisionDate: `${YEAR}-03-10`,
        assignedTeamId: id.team,
      };
    };

    /** A fresh entry typed by hand by the person who holds both registers. */
    const entryOf = async (register: 'SUSPENSION' | 'DISCONTINUATION') => {
      const res = await as('both').post(BASE).send(form(register)).expect(201);
      return (res.body as { entry: { id: string; updatedAt: string } }).entry;
    };

    const errorCode = (body: unknown) =>
      (body as { error: { code: string } }).error.code;

    const rowOf = (body: unknown, entryId: string) =>
      (body as { items: { id: string }[] }).items.find((x) => x.id === entryId);

    const count = (register: 'SUSPENSION' | 'DISCONTINUATION') =>
      db.stayEntry.count({ where: { register, assignedTeamId: id.team } });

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

      const permission: Record<string, string> = {};
      for (const action of ACTIONS) {
        for (const subject of SUBJECTS) {
          permission[`${action}:${subject}`] = (
            await db.permission.upsert({
              where: { action_subject: { action, subject } },
              update: {},
              create: { action, subject },
            })
          ).id;
        }
      }
      id.team = (
        await db.team.create({ data: { code: `${tag}-T`, name: `${tag} T` } })
      ).id;
      id.crime = (
        await db.crime.create({
          data: {
            code: `${tag}-C`,
            name: `${tag} crime`,
            articleNo: 998,
            chapter: 'XIV',
          },
        })
      ).id;

      id.conclusion = (
        await db.directory.create({
          data: {
            type: STAY_DIRECTORY_TYPE.REVIEW_CONCLUSION,
            code: `${tag}-KL`,
            name: `${tag} KL`,
          },
        })
      ).id;

      const all = (subject: string) =>
        ACTIONS.map((action) => `${action}:${subject}`);
      const people: Record<string, string[]> = {
        both: [...all('SuspensionEntry'), ...all('DiscontinuationEntry')],
        suspensionOnly: all('SuspensionEntry'),
        readsDiscontinuation: [
          ...all('SuspensionEntry'),
          'read:DiscontinuationEntry',
        ],
      };
      for (const [who, keys] of Object.entries(people)) {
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
              passwordHash: 'x',
              roleId: role.id,
              isActive: true,
            },
          })
        ).id;
        await db.userTeam.create({
          data: { userId: id[who], teamId: id.team },
        });
      }

      const prisma = db as unknown as PrismaService;
      const module = await Test.createTestingModule({
        controllers: [StayRegisterController],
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
            useValue: { isEnabled: () => Promise.resolve(true) },
          },
          {
            // Reading the teams of a person takes the database alone.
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
      const users = { username: { startsWith: tag } };
      const userIds = (
        await db.user.findMany({ where: users, select: { id: true } })
      ).map((x) => x.id);
      await db.auditLog.deleteMany({ where: { userId: { in: userIds } } });
      // History rows go with their entry (cascade).
      await db.stayEntry.deleteMany({
        where: { createdById: { in: userIds } },
      });
      await db.$executeRawUnsafe(
        `DELETE FROM stay_code_counters WHERE year = ${YEAR}`,
      );
      await db.userTeam.deleteMany({ where: { user: users } });
      await db.user.deleteMany({ where: users });
      await db.rolePermission.deleteMany({
        where: { role: { name: { startsWith: tag } } },
      });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      await db.directory.deleteMany({ where: { code: { startsWith: tag } } });
      await db.crime.deleteMany({ where: { code: { startsWith: tag } } });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.$disconnect();
    });

    it('a holder of the suspension register alone gets "not found" on a discontinuation entry by id, and writes nothing', async () => {
      const entry = await entryOf('DISCONTINUATION');
      const who = as('suspensionOnly');
      const answers = [
        await who.get(`${BASE}/${entry.id}`),
        await who
          .patch(`${BASE}/${entry.id}`)
          .send({ expectedUpdatedAt: entry.updatedAt, note: 'x' }),
        await who.get(`${BASE}/${entry.id}/deletion-impact`),
        await who.delete(
          `${BASE}/${entry.id}?expectedUpdatedAt=${entry.updatedAt}`,
        ),
      ];
      for (const res of answers) {
        expect([res.status, errorCode(res.body)]).toEqual([
          404,
          'STAY_ENTRY_NOT_FOUND',
        ]);
      }
      const stored = await db.stayEntry.findUniqueOrThrow({
        where: { id: entry.id },
      });
      expect(stored.note).toBeNull();
      expect(stored.updatedAt.toISOString()).toBe(entry.updatedAt);
    });

    it('that holder neither lists nor creates in the discontinuation register (403)', async () => {
      const before = await count('DISCONTINUATION');
      await as('suspensionOnly')
        .get(`${BASE}?register=DISCONTINUATION&recordKind=CASE`)
        .expect(403);
      await as('suspensionOnly')
        .post(BASE)
        .send(form('DISCONTINUATION'))
        .expect(403);
      expect(await count('DISCONTINUATION')).toBe(before);
    });

    it('a person who only READS a register is refused its edits and deletes (403), and writes nothing', async () => {
      const entry = await entryOf('DISCONTINUATION');
      const before = await count('DISCONTINUATION');
      const who = as('readsDiscontinuation');
      await who.get(`${BASE}/${entry.id}`).expect(200);
      // Its row in the list says so before anything is tried.
      const listed = await who
        .get(`${BASE}?register=DISCONTINUATION&recordKind=CASE`)
        .expect(200);
      expect(rowOf(listed.body, entry.id)).toMatchObject({
        can: { edit: false, delete: false, restore: false },
      });
      await who
        .patch(`${BASE}/${entry.id}`)
        .send({ expectedUpdatedAt: entry.updatedAt, note: 'x' })
        .expect(403);
      await who.get(`${BASE}/${entry.id}/deletion-impact`).expect(403);
      await who
        .delete(`${BASE}/${entry.id}?expectedUpdatedAt=${entry.updatedAt}`)
        .expect(403);
      await who.post(BASE).send(form('DISCONTINUATION')).expect(403);
      expect(await count('DISCONTINUATION')).toBe(before);
      const stored = await db.stayEntry.findUniqueOrThrow({
        where: { id: entry.id },
      });
      expect(stored.updatedAt.toISOString()).toBe(entry.updatedAt);
    });

    it('records and corrects a review only with "recordReview" of the register of the entry, through the real guards', async () => {
      const entry = await entryOf('DISCONTINUATION');
      const body = {
        expectedUpdatedAt: entry.updatedAt,
        conclusionId: id.conclusion,
      };
      const reviews = `${BASE}/${entry.id}/reviews`;
      // Neither register right: not found. Read without recordReview: 403.
      const hidden = await as('suspensionOnly').post(reviews).send(body);
      expect([hidden.status, errorCode(hidden.body)]).toEqual([
        404,
        'STAY_ENTRY_NOT_FOUND',
      ]);
      await as('suspensionOnly').get(reviews).expect(404);
      await as('readsDiscontinuation').post(reviews).send(body).expect(403);
      expect(
        await db.stayEntryReview.count({ where: { entryId: entry.id } }),
      ).toBe(0);

      const made = await as('both').post(reviews).send(body).expect(201);
      const { review, updatedAt } = made.body as {
        review: { id: string };
        updatedAt: string;
      };
      await as('readsDiscontinuation')
        .post(`${reviews}/${review.id}/correction`)
        .send({ expectedUpdatedAt: updatedAt, content: 'x' })
        .expect(403);
      await as('both')
        .post(`${reviews}/${review.id}/correction`)
        .send({ expectedUpdatedAt: updatedAt, content: 'x' })
        .expect(201);
      const history = await as('readsDiscontinuation').get(reviews).expect(200);
      expect(
        (history.body as { items: { corrected: boolean }[] }).items.map(
          (row) => row.corrected,
        ),
      ).toEqual([false, true]);
    });

    it('the search tags reach the list through the route and only narrow it (AC-03)', async () => {
      const wanted = await entryOf('SUSPENSION');
      await entryOf('SUSPENSION');
      const { code } = await db.stayEntry.findUniqueOrThrow({
        where: { id: wanted.id },
      });
      const search = (who: string, register: string, tk: string | string[]) =>
        as(who).get(BASE).query({ register, recordKind: 'CASE', tk });
      const ids = (body: unknown) =>
        (body as { items: { id: string }[] }).items.map((x) => x.id);

      for (const tk of [
        `ma~${code}`,
        `*~${code}`,
        [`*~${tag}`, `ma~${code}`],
      ]) {
        const page = await search('both', 'SUSPENSION', tk).expect(200);
        expect(ids(page.body)).toEqual([wanted.id]);
      }
      // A column that cannot be searched is refused, never ignored (which would list everything).
      await search('both', 'SUSPENSION', 'code~x').expect(400);
      // A search gives nothing of a register the person does not hold.
      await search('suspensionOnly', 'DISCONTINUATION', `*~${tag}`).expect(403);
    });

    it.each(['previousEntryId', 'mergedIntoId'] as const)(
      'an entry another entry points at (%s) is not offered for deletion, and the delete is refused (L11)',
      async (link) => {
        const target = await entryOf('SUSPENSION');
        const other = await entryOf('SUSPENSION');
        await db.stayEntry.update({
          where: { id: other.id },
          data: { [link]: target.id },
        });
        const listed = async () => {
          const page = await as('both')
            .get(`${BASE}?register=SUSPENSION&recordKind=CASE`)
            .expect(200);
          return rowOf(page.body, target.id);
        };

        expect(await listed()).toMatchObject({ can: { delete: false } });
        const { updatedAt } = await db.stayEntry.findUniqueOrThrow({
          where: { id: target.id },
        });
        const refused = await as('both')
          .delete(
            `${BASE}/${target.id}?expectedUpdatedAt=${updatedAt.toISOString()}`,
          )
          .expect(409);
        expect(errorCode(refused.body)).toBe('STAY_ENTRY_DELETE_HAS_LINKS');

        // The link gone, the row offers the delete again (and the suite leaves no link behind).
        await db.stayEntry.update({
          where: { id: other.id },
          data: { [link]: null },
        });
        expect(await listed()).toMatchObject({ can: { delete: true } });
      },
    );

    it('in the register they hold, the same person creates, lists, reads, edits and deletes', async () => {
      const who = as('readsDiscontinuation');
      const created = await who.post(BASE).send(form('SUSPENSION')).expect(201);
      const { id: entryId, updatedAt } = (
        created.body as { entry: { id: string; updatedAt: string } }
      ).entry;
      const page = await who
        .get(`${BASE}?register=SUSPENSION&recordKind=CASE`)
        .expect(200);
      // A case typed by hand, in force, of their own team: theirs to edit and delete, nothing to restore here.
      expect(rowOf(page.body, entryId)).toMatchObject({
        can: { edit: true, delete: true, restore: false },
      });
      expect(rowOf(page.body, entryId)).toHaveProperty('alert');
      await who.get(`${BASE}/${entryId}`).expect(200);
      const edited = await who
        .patch(`${BASE}/${entryId}`)
        .send({ expectedUpdatedAt: updatedAt, note: 'edited' })
        .expect(200);
      const stamp = (edited.body as { updatedAt: string }).updatedAt;
      await who.get(`${BASE}/${entryId}/deletion-impact`).expect(200);
      await who
        .delete(`${BASE}/${entryId}?expectedUpdatedAt=${stamp}`)
        .expect(200);
      expect(
        await db.stayEntry.findUnique({ where: { id: entryId } }),
      ).toBeNull();
    });
  },
);
