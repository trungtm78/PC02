import { randomUUID } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import { CaseStatus, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  ensurePermissions,
  openScratchDatabase,
  type EnsuredPermissions,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DocumentNumbersService } from '../document-numbers/document-numbers.service';
import { StayRuleError } from '../stay-register/stay-errors';
import { STAY_ERROR } from '../stay-register/stay-register.codes';
import { CasesService } from './cases.service';
import { CreateCaseDto } from './dto/create-case.dto';

/**
 * REGRESSION CONTRACT: the side doors through which a case (Vụ án) gets a suspension (Tạm đình chỉ) or
 * discontinuance (Đình chỉ) status TODAY without the suspension register, and the soft delete that only a case at
 * TIEP_NHAN may take. Pinned on a real PostgreSQL BEFORE the register closes them, so that the change can show what it
 * altered (SPEC BR-40, AC-114; as-is H12, H14, H16; review fix F4).
 *
 * (b) `POST /cases` takes the status from the request body (`status: dto.status ?? TIEP_NHAN`): a case is created
 *     straight at TAM_DINH_CHI or DINH_CHI, with no decision, no reason and no history row. AC-114 (Task 113) refuses
 *     it, except on the register's own internal path (BR-17).
 * (d) A soft delete is possible only at TIEP_NHAN.
 * (e) The legacy-migration CLI writes the status straight into the table. It is only LISTED, in
 *     `src/stay-register/stay-status-writers.inventory.md`; it is never run from a test.
 *
 * The direct edit `PUT /cases/:id` around suspension is pinned by `case-suspension-baseline.database.spec.ts`.
 *
 * These tests state what the code does, including what looks odd; they do not say it is right. The service is the
 * real one with the real audit log and the real governance checks; only collaborators these paths never touch are
 * stand-ins. Every record is made by this suite (the name carries a tag) and is removed afterwards.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const C = CaseStatus;
const OUT_OF_THE_REGISTER: CaseStatus[] = [C.TAM_DINH_CHI, C.DINH_CHI];

/** The global pipe of `main.ts`, exactly as configured there: what a request body has to pass before the service. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

run('the status side doors of a case, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let cases: CasesService;
  let permissions: EnsuredPermissions;
  const tag = `csd-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;

  /** The smallest body `POST /cases` takes for a case found directly, plus `over`. */
  const body = (over: Record<string, unknown> = {}) => {
    n += 1;
    return {
      name: `${tag} case ${n}`,
      caseProvenance: 'DIRECT_DISCOVERY',
      assignedTeamId: id.team,
      investigatorId: id.officer,
      ...over,
    };
  };
  const create = async (over: Record<string, unknown> = {}) => {
    const result = await cases.create(body(over) as CreateCaseDto, id.officer, {
      ipAddress: '10.0.0.7',
      userAgent: 'jest',
    });
    return (result as { data: { id: string } }).data.id;
  };
  /** A case of this suite written straight into the table, in the given state. */
  const make = async (status: CaseStatus) => {
    n += 1;
    const row = await scratch.db.case.create({
      data: {
        name: `${tag} case ${n}`,
        caseProvenance: 'DIRECT_DISCOVERY',
        assignedTeamId: id.team,
        createdById: id.officer,
        investigatorId: id.officer,
        status,
      },
    });
    return row.id;
  };
  const stored = (caseId: string) =>
    scratch.db.case.findUniqueOrThrow({ where: { id: caseId } });
  const remove = (caseId: string) =>
    cases.delete(caseId, `${tag} reason`, id.officer, 'OFFICER', {
      ipAddress: '10.0.0.7',
      userAgent: 'jest',
    });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    // The case services ask the database what the actor may do: the role holds the case permissions.
    // Permission rows are the whole database's: the ones this suite has to create are taken back at the end.
    permissions = await ensurePermissions(scratch, [
      'read:Case',
      'create:Case',
      'edit:Case',
      'write:Case',
      'delete:Case',
    ]);
    const role = await db.role.create({
      data: {
        name: `${tag}-officer`,
        permissions: {
          create: Object.values(permissions.ids).map((permissionId) => ({
            permissionId,
          })),
        },
      },
    });
    id.officer = (
      await db.user.create({
        data: {
          username: `${tag}-officer`,
          passwordHash: 'x',
          roleId: role.id,
        },
      })
    ).id;
    id.team = (
      await db.team.create({ data: { code: `${tag}-T`, name: `${tag} Tổ` } })
    ).id;
    await db.userTeam.create({ data: { userId: id.officer, teamId: id.team } });
    // The suite numbers its cases from a template of its own, so the real case counter is never moved.
    const documentType = `CASE_SPEC_${tag}`;
    id.template = (
      await db.documentNumberTemplate.create({
        data: {
          name: `${tag} codes`,
          documentType,
          createdById: id.officer,
          segments: [{ type: 'LITERAL', value: tag }, { type: 'COUNTER' }],
          counterConfig: {
            resetPeriod: 'NEVER',
            minValue: 1,
            maxValue: 999999,
            padding: 6,
          },
        },
      })
    ).id;
    const numbers = new DocumentNumbersService(db as never);
    const ownNumbers = {
      commitWithTx: (
        _type: string,
        context: { userId: string },
        tx: Prisma.TransactionClient,
      ) => numbers.commitWithTx(documentType, context, tx),
    };
    const settings = {
      // The delete window, as the setting's default: a case made a moment ago is inside it.
      getNumericValue: (_key: string, fallback: number) =>
        Promise.resolve(fallback),
    };
    cases = new CasesService(
      db as never,
      new AuditService(db as never),
      settings as never,
      ownNumbers as never,
      { emit: () => false } as never,
    );
  });

  afterAll(async () => {
    // A failed beforeAll may have left nothing to clean; the original error is the one to show.
    if (!scratch) return;
    const { db } = scratch;
    try {
      // Every delete is scoped by the tag of this suite, never by an id that may not exist.
      const mine = (
        await db.case.findMany({
          where: { name: { startsWith: tag } },
          select: { id: true },
        })
      ).map((row) => row.id);
      const users = (
        await db.user.findMany({
          where: { username: { startsWith: tag } },
          select: { id: true },
        })
      ).map((row) => row.id);
      await db.auditLog.deleteMany({
        where: {
          OR: [{ userId: { in: users } }, { subjectId: { in: mine } }],
        },
      });
      await db.caseStatusHistory.deleteMany({
        where: { caseId: { in: mine } },
      });
      await db.case.deleteMany({ where: { id: { in: mine } } });
      await db.documentNumberLog.deleteMany({
        where: { template: { name: `${tag} codes` } },
      });
      await db.documentNumberTemplate.deleteMany({
        where: { name: `${tag} codes` },
      });
      await db.userTeam.deleteMany({
        where: { team: { code: { startsWith: tag } } },
      });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      await permissions?.dropCreated();
    } finally {
      await scratch.close();
    }
  });

  describe('(b) POST /cases with a status in the body (create, as-is H12)', () => {
    it('without a status a new case is at TIEP_NHAN', async () => {
      expect((await stored(await create())).status).toBe(C.TIEP_NHAN);
    });

    it.each(OUT_OF_THE_REGISTER)(
      'CHANGED BY TASK 113 (AC-114): a body with status %s is refused with a code and no case is created',
      async (status) => {
        const payload = body({ status });
        const before = await scratch.db.case.count({
          where: { name: payload.name },
        });
        const refusal = await cases
          .create(payload as CreateCaseDto, id.officer, {
            ipAddress: '10.0.0.7',
            userAgent: 'jest',
          })
          .catch((error: unknown) => error);
        expect(refusal).toBeInstanceOf(StayRuleError);
        expect(refusal).toMatchObject({
          code: STAY_ERROR.CASE_CREATE_STATUS_NOT_ALLOWED,
        });
        expect((refusal as StayRuleError).getStatus()).toBe(400);
        expect((refusal as StayRuleError).getResponse()).toEqual({
          code: STAY_ERROR.CASE_CREATE_STATUS_NOT_ALLOWED,
          details: [{ status }],
        });
        expect(
          await scratch.db.case.count({ where: { name: payload.name } }),
        ).toBe(before);
        expect(
          await scratch.db.auditLog.count({
            where: {
              userId: id.officer,
              action: 'CASE_CREATED',
              metadata: { path: ['status'], equals: status },
            },
          }),
        ).toBe(0);
      },
    );

    it('a refused body leaves the case counter where it was (the check comes before any number is taken)', async () => {
      const counter = () =>
        scratch.db.documentNumberLog.count({
          where: { template: { name: `${tag} codes` } },
        });
      const before = await counter();
      await expect(create({ status: C.TAM_DINH_CHI })).rejects.toBeInstanceOf(
        StayRuleError,
      );
      expect(await counter()).toBe(before);
    });

    it.each(
      Object.values(C).filter(
        (status) => !OUT_OF_THE_REGISTER.includes(status),
      ),
    )(
      'a body with status %s still creates the case at that status',
      async (status) => {
        expect((await stored(await create({ status }))).status).toBe(status);
      },
    );

    it.each(OUT_OF_THE_REGISTER)(
      'the global validation pipe lets a body with status %s through',
      async (status) => {
        const dto = (await pipe.transform(body({ status }), {
          type: 'body',
          metatype: CreateCaseDto,
        })) as CreateCaseDto;
        expect(dto).toBeInstanceOf(CreateCaseDto);
        expect(dto.status).toBe(status);
      },
    );
  });

  describe('(d) soft delete (as-is H16)', () => {
    it('a case at TIEP_NHAN is soft deleted', async () => {
      const caseId = await make(C.TIEP_NHAN);
      await remove(caseId);
      const after = await stored(caseId);
      expect(after.deletedAt).not.toBeNull();
      expect(after.status).toBe(C.TIEP_NHAN);
    });

    it.each(Object.values(C).filter((s) => s !== C.TIEP_NHAN))(
      'a case at %s is refused (400) and stays',
      async (status) => {
        const caseId = await make(status);
        const before = await stored(caseId);
        await expect(remove(caseId)).rejects.toMatchObject({
          status: 400,
          message:
            'Chỉ xóa được vụ án ở trạng thái Tiếp nhận. Vụ án đã chuyển trạng thái không thể xóa.',
        });
        expect(await stored(caseId)).toEqual(before);
      },
    );
  });
});
