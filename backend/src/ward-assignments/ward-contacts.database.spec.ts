import * as ExcelJS from 'exceljs';
import { PassThrough } from 'stream';
import { randomUUID } from 'node:crypto';
import type { Prisma, WardAssignmentStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import { NOTHING, type PreciseScope } from '../common/utils/precise-scope';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DocumentNumbersService } from '../document-numbers/document-numbers.service';
import { WARD_AUDIT, WARD_ERROR } from './ward-assignment.codes';
import {
  WardAssignmentCommandService,
  type WardAssignmentInput,
} from './ward-assignment-command.service';
import { WardAssignmentQueryService } from './ward-assignment-query.service';
import { buildSlipRecord } from './ward-slip.record';

/**
 * The contacts of a ward unit on its request (SPEC L8, BR-21..BR-23, AC-46..AC-52), on a real PostgreSQL. Expected
 * values are the SPEC's: who may change them and in which state, what the change leaves alone, what the audit log
 * may say (field names, never a name or a phone).
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

const ALL: PreciseScope = { ...NOTHING, all: true };
const tree = (teamIds: string[]): PreciseScope => ({
  ...NOTHING,
  tree: { teamIds, userIds: [], includeUnassigned: false },
});

const CHIEF = 'Nguyễn Văn Trưởng';
const CHIEF_PHONE = '0903.123.456';
const OFFICER = 'Lê Thị Điều Tra';
const OFFICER_PHONE = '028 3838 1234';

run(
  'ward assignment requests: the contacts of the ward unit, on PostgreSQL',
  () => {
    jest.setTimeout(60_000);
    let scratch: ScratchDatabase;
    let commands: WardAssignmentCommandService;
    let queries: WardAssignmentQueryService;
    const tag = `wct-${randomUUID().slice(0, 8)}`;
    const id: Record<string, string> = {};
    const scope: Record<string, DataScope | null> = {};

    const enforced = (
      userId: string,
      ward: { read: PreciseScope; write: PreciseScope; review?: PreciseScope },
      wardTeamId: string | null,
      wardIntake = false,
    ): DataScope => ({
      teamIds: [],
      userIds: [userId],
      writableTeamIds: [],
      writableUserIds: [userId],
      isWardOfficer: wardTeamId !== null,
      wardTeamId,
      precise: {
        userId,
        ...(wardIntake ? { wardIntake: true } : {}),
        subjects: {
          Case: { read: NOTHING, write: NOTHING },
          Incident: { read: NOTHING, write: NOTHING },
          Petition: { read: NOTHING, write: NOTHING },
          WardAssignment: {
            read: ward.read,
            write: ward.write,
            actions: { review: ward.review ?? NOTHING, matchSubjects: NOTHING },
          },
          SuspensionEntry: { read: NOTHING, write: NOTHING },
          DiscontinuationEntry: { read: NOTHING, write: NOTHING },
        },
      },
    });

    const input = (
      over: Partial<WardAssignmentInput> = {},
    ): WardAssignmentInput => ({
      caseType: 'CASE',
      kind: 'NEW',
      crimeOther: 'Đánh bạc',
      summary: `${tag} hồ sơ`,
      content: 'Nội dung',
      place: 'Phường Vườn Lài',
      subjectsUnknown: true,
      subjects: [],
      proposedInvestigatorId: id.investigator,
      entryOfficerName: 'Phạm Thị D',
      ...over,
    });

    const row = (assignmentId: string) =>
      scratch.db.wardAssignment.findUniqueOrThrow({
        where: { id: assignmentId },
      });
    /** A request put straight into a state (what submitting and approving leave behind). */
    const inState = async (
      status: WardAssignmentStatus,
      over: Partial<WardAssignmentInput> = {},
    ) => {
      const made = await commands.create(
        { id: id.wardy },
        scope.wardy,
        input(over),
      );
      if (status === 'DRAFT') return row(made.id);
      return scratch.db.wardAssignment.update({
        where: { id: made.id },
        data: {
          status,
          code: `${tag}-${randomUUID().slice(0, 6)}`,
          submissionCount: 1,
          submittedAt: new Date('2026-11-13T03:00:00Z'),
          resultDueOn: new Date('2027-01-13T00:00:00Z'),
        },
      });
    };
    const change = (
      who: string,
      assignmentId: string,
      expectedUpdatedAt: Date,
      fields: Record<string, string | null | undefined>,
    ) =>
      commands.updateContacts({ id: id[who] }, scope[who], assignmentId, {
        expectedUpdatedAt: expectedUpdatedAt.toISOString(),
        ...fields,
      });
    const refused = async (promise: Promise<unknown>) => {
      try {
        await promise;
        return 'resolved';
      } catch (e) {
        const err = e as {
          getStatus?: () => number;
          getResponse?: () => { code?: string; details?: unknown };
        };
        return {
          status: err.getStatus?.(),
          code: err.getResponse?.().code,
          details: err.getResponse?.().details,
        };
      }
    };
    const auditsOf = (assignmentId: string) =>
      scratch.db.auditLog.findMany({
        where: { subjectId: assignmentId, action: WARD_AUDIT.CONTACTS_UPDATED },
      });

    beforeAll(async () => {
      scratch = await openScratchDatabase(url!);
      const { db } = scratch;
      const role = await db.role.create({ data: { name: `${tag}-officer` } });
      for (const name of [
        'wardy',
        'colleague',
        'otherWard',
        'reviewer',
        'desk',
        'admin',
        'reader',
      ]) {
        id[name] = (
          await db.user.create({
            data: {
              username: `${tag}-${name}`,
              firstName: name,
              passwordHash: 'x',
              roleId: role.id,
              isActive: true,
            },
          })
        ).id;
      }
      const ward = async (key: string) =>
        (
          await db.directory.create({
            data: {
              type: 'WARD',
              code: `${tag}-${key}`,
              name: `${tag} ${key}`,
            },
          })
        ).id;
      id.W = (
        await db.team.create({
          data: {
            code: `${tag}-W`,
            name: `${tag} CAP Vườn Lài`,
            wardId: await ward('w'),
          },
        })
      ).id;
      id.V = (
        await db.team.create({
          data: {
            code: `${tag}-V`,
            name: `${tag} CAP Tân Định`,
            wardId: await ward('v'),
          },
        })
      ).id;
      await db.userTeam.createMany({
        data: [
          { userId: id.wardy, teamId: id.W },
          { userId: id.colleague, teamId: id.W },
          { userId: id.otherWard, teamId: id.V },
        ],
      });
      id.investigator = (
        await db.wardInvestigator.create({
          data: {
            teamId: id.W,
            fullName: `${tag} Lê Văn C`,
            createdById: id.wardy,
          },
        })
      ).id;

      scope.wardy = enforced(
        id.wardy,
        { read: tree([id.W]), write: tree([id.W]) },
        id.W,
      );
      scope.colleague = enforced(
        id.colleague,
        { read: tree([id.W]), write: tree([id.W]) },
        id.W,
      );
      scope.otherWard = enforced(
        id.otherWard,
        { read: tree([id.V]), write: tree([id.V]) },
        id.V,
      );
      scope.reviewer = enforced(
        id.reviewer,
        { read: ALL, write: NOTHING, review: ALL },
        null,
      );
      scope.reader = enforced(id.reader, { read: ALL, write: NOTHING }, null);
      scope.desk = enforced(
        id.desk,
        { read: NOTHING, write: NOTHING },
        null,
        true,
      );
      scope.admin = null;

      const documentType = `WARD_SPEC_${tag}`;
      id.template = (
        await db.documentNumberTemplate.create({
          data: {
            name: `${tag} codes`,
            documentType,
            createdById: id.wardy,
            separator: '-',
            segments: [{ type: 'LITERAL', value: tag }, { type: 'COUNTER' }],
            counterConfig: {
              resetPeriod: 'NEVER',
              minValue: 1,
              maxValue: 999999,
              padding: 1,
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
          options?: object,
        ) => numbers.commitWithTx(documentType, context, tx, options),
      };
      const audit = new AuditService(db as never);
      commands = new WardAssignmentCommandService(
        db as never,
        ownNumbers as never,
        audit,
      );
      queries = new WardAssignmentQueryService(db as never, audit);
    });

    afterAll(async () => {
      const { db } = scratch;
      const ids = (
        await db.wardAssignment.findMany({
          where: { assignedTeam: { code: { startsWith: tag } } },
          select: { id: true },
        })
      ).map((m) => m.id);
      await db.auditLog.deleteMany({
        where: {
          OR: [
            { userId: { in: Object.values(id) } },
            { subjectId: { in: ids } },
          ],
        },
      });
      await db.wardAssignmentRound.deleteMany({
        where: { assignmentId: { in: ids } },
      });
      await db.wardAssignmentSubject.deleteMany({
        where: { assignmentId: { in: ids } },
      });
      await db.wardAssignment.deleteMany({ where: { id: { in: ids } } });
      await db.wardInvestigator.deleteMany({
        where: { team: { code: { startsWith: tag } } },
      });
      await db.documentNumberLog.deleteMany({
        where: { templateId: id.template },
      });
      await db.documentNumberCounter.deleteMany({
        where: { templateId: id.template },
      });
      await db.documentNumberTemplate.deleteMany({
        where: { id: id.template },
      });
      await db.userTeam.deleteMany({
        where: { team: { code: { startsWith: tag } } },
      });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.directory.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      await scratch.close();
    });

    describe('in the form (draft, returned)', () => {
      it('AC-46: stored with the draft and kept by the round; left empty, the request is saved and submitted as before', async () => {
        const empty = await commands.create(
          { id: id.wardy },
          scope.wardy,
          input(),
        );
        expect(empty).toMatchObject({
          wardChiefName: null,
          wardChiefPhone: null,
          wardOfficerName: null,
          wardOfficerPhone: null,
        });
        await expect(
          commands.submit(
            { id: id.wardy },
            scope.wardy,
            empty.id,
            empty.updatedAt.toISOString(),
          ),
        ).resolves.toMatchObject({ status: 'SUBMITTED' });

        const made = await commands.create(
          { id: id.wardy },
          scope.wardy,
          input({ wardChiefName: ` ${CHIEF} `, wardChiefPhone: CHIEF_PHONE }),
        );
        expect(made).toMatchObject({
          wardChiefName: CHIEF,
          wardChiefPhone: CHIEF_PHONE,
          contactsUpdatedAt: null,
        });
        const saved = await commands.update(
          { id: id.wardy },
          scope.wardy,
          made.id,
          {
            ...input({
              wardOfficerName: OFFICER,
              wardOfficerPhone: OFFICER_PHONE,
            }),
            expectedUpdatedAt: made.updatedAt.toISOString(),
          },
        );
        // Keys the body does not carry are left as they were.
        expect(saved).toMatchObject({
          wardChiefName: CHIEF,
          wardOfficerName: OFFICER,
          wardOfficerPhone: OFFICER_PHONE,
        });
        await commands.submit(
          { id: id.wardy },
          scope.wardy,
          made.id,
          saved.updatedAt.toISOString(),
        );
        const round = await scratch.db.wardAssignmentRound.findFirstOrThrow({
          where: { assignmentId: made.id },
        });
        expect(round.snapshot).toMatchObject({
          wardChiefName: CHIEF,
          wardChiefPhone: CHIEF_PHONE,
          wardOfficerName: OFFICER,
          wardOfficerPhone: OFFICER_PHONE,
        });
      });

      it('AC-47: a bad phone is refused on create and update, naming the field', async () => {
        expect(
          await refused(
            commands.create(
              { id: id.wardy },
              scope.wardy,
              input({ wardChiefPhone: '1234567' }),
            ),
          ),
        ).toEqual({
          status: 400,
          code: WARD_ERROR.PHONE_INVALID,
          details: [{ field: 'wardChiefPhone' }],
        });
        const made = await inState('DRAFT');
        const bad = commands.update({ id: id.wardy }, scope.wardy, made.id, {
          ...input({ wardOfficerPhone: 'abc' }),
          expectedUpdatedAt: made.updatedAt.toISOString(),
        });
        expect(await refused(bad)).toEqual({
          status: 400,
          code: WARD_ERROR.PHONE_INVALID,
          details: [{ field: 'wardOfficerPhone' }],
        });
      });

      it('a form save that changes a contact drops the older "updated by" line, which would now be wrong', async () => {
        const made = await inState('DRAFT', { wardChiefName: CHIEF });
        const marked = await scratch.db.wardAssignment.update({
          where: { id: made.id },
          data: {
            contactsUpdatedAt: new Date(),
            contactsUpdatedById: id.reviewer,
            contactsChangedFields: ['wardChiefName'],
          },
        });
        const same = await commands.update(
          { id: id.wardy },
          scope.wardy,
          made.id,
          {
            ...input({ wardChiefName: CHIEF }),
            expectedUpdatedAt: marked.updatedAt.toISOString(),
          },
        );
        expect(same.contactsUpdatedById).toBe(id.reviewer);
        const other = await commands.update(
          { id: id.wardy },
          scope.wardy,
          made.id,
          {
            ...input({ wardChiefName: 'Khác' }),
            expectedUpdatedAt: same.updatedAt.toISOString(),
          },
        );
        expect(other).toMatchObject({
          contactsUpdatedAt: null,
          contactsUpdatedById: null,
          contactsChangedFields: [],
        });
      });
    });

    describe('"Cập nhật liên hệ" on an approved request', () => {
      it.each(['wardy', 'colleague', 'reviewer', 'admin'])(
        'AC-48: %s changes them; decision, due date, status, submissions untouched',
        async (who) => {
          const before = await inState('APPROVED', {
            wardChiefName: CHIEF,
            wardChiefPhone: CHIEF_PHONE,
          });
          const after = await change(who, before.id, before.updatedAt, {
            wardChiefName: CHIEF,
            wardChiefPhone: '',
            wardOfficerName: OFFICER,
            wardOfficerPhone: OFFICER_PHONE,
          });
          expect(after).toMatchObject({
            wardChiefName: CHIEF,
            wardChiefPhone: null,
            wardOfficerName: OFFICER,
            wardOfficerPhone: OFFICER_PHONE,
            contactsUpdatedById: id[who],
          });
          expect(after.contactsChangedFields).toEqual([
            'wardChiefPhone',
            'wardOfficerName',
            'wardOfficerPhone',
          ]);
          expect(after.contactsUpdatedAt).toBeInstanceOf(Date);
          const kept = ({
            status,
            code,
            resultDueOn,
            submissionCount,
            submittedAt,
            completedOn,
          }: typeof after) => ({
            status,
            code,
            resultDueOn,
            submissionCount,
            submittedAt,
            completedOn,
          });
          expect(kept(after)).toEqual(kept(before));
        },
      );

      it('a completed request still takes new contacts; an absent key leaves the value', async () => {
        const before = await inState('APPROVED', { wardChiefName: CHIEF });
        const done = await scratch.db.wardAssignment.update({
          where: { id: before.id },
          data: {
            completedOn: new Date('2026-12-01T00:00:00Z'),
            resultText: 'Xong',
          },
        });
        await expect(
          change('wardy', done.id, done.updatedAt, {
            wardOfficerName: OFFICER,
          }),
        ).resolves.toMatchObject({
          wardChiefName: CHIEF,
          wardOfficerName: OFFICER,
        });
      });

      it('AC-52: one audit line, naming the fields and never a name or a phone', async () => {
        const before = await inState('APPROVED');
        await change('reviewer', before.id, before.updatedAt, {
          wardChiefName: CHIEF,
          wardChiefPhone: CHIEF_PHONE,
          wardOfficerPhone: OFFICER_PHONE,
        });
        const lines = await auditsOf(before.id);
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatchObject({
          userId: id.reviewer,
          subject: 'WardAssignment',
        });
        expect(lines[0].metadata).toEqual({
          fields: ['wardChiefName', 'wardChiefPhone', 'wardOfficerPhone'],
        });
        const said = JSON.stringify(lines[0]);
        for (const secret of [CHIEF, CHIEF_PHONE, OFFICER_PHONE])
          expect(said).not.toContain(secret);
      });

      it('a save that changes nothing writes nothing', async () => {
        const before = await inState('APPROVED', { wardChiefName: CHIEF });
        const after = await change('wardy', before.id, before.updatedAt, {
          wardChiefName: `  ${CHIEF}`,
        });
        expect(after.updatedAt).toEqual(before.updatedAt);
        expect(after.contactsUpdatedAt).toBeNull();
        expect(await auditsOf(before.id)).toHaveLength(0);
      });

      it('AC-48: somebody else is refused: another ward 404, a reader without write or review 403; nothing changes', async () => {
        const before = await inState('APPROVED');
        expect(
          await refused(
            change('otherWard', before.id, before.updatedAt, {
              wardChiefName: 'X',
            }),
          ),
        ).toMatchObject({ status: 404 });
        expect(
          await refused(
            change('reader', before.id, before.updatedAt, {
              wardChiefName: 'X',
            }),
          ),
        ).toMatchObject({ status: 403, code: WARD_ERROR.FORBIDDEN });
        expect((await row(before.id)).wardChiefName).toBeNull();
      });

      it('BR-22: the shared desk is not let back in, even for what it entered', async () => {
        const made = await commands.create({ id: id.desk }, scope.desk, {
          ...input({ entryOfficerPhone: '0900000000' }),
          assignedTeamId: id.W,
        });
        const approved = await scratch.db.wardAssignment.update({
          where: { id: made.id },
          data: { status: 'APPROVED', code: `${tag}-desk` },
        });
        expect(
          await refused(
            change('desk', approved.id, approved.updatedAt, {
              wardChiefName: 'X',
            }),
          ),
        ).toMatchObject({ status: 404 });
      });

      it.each([
        ['SUBMITTED', WARD_ERROR.CONTACTS_SUBMITTED],
        ['DRAFT', WARD_ERROR.NOT_APPROVED],
        ['RETURNED', WARD_ERROR.NOT_APPROVED],
      ] as const)('AC-49: %s is refused with %s', async (status, code) => {
        const before = await inState(status);
        expect(
          await refused(
            change('admin', before.id, before.updatedAt, {
              wardChiefName: 'X',
            }),
          ),
        ).toMatchObject({ status: 409, code });
        expect((await row(before.id)).wardChiefName).toBeNull();
      });

      it('an archived request is refused', async () => {
        const before = await inState('APPROVED');
        const archived = await scratch.db.wardAssignment.update({
          where: { id: before.id },
          data: { archivedAt: new Date() },
        });
        expect(
          await refused(
            change('wardy', archived.id, archived.updatedAt, {
              wardChiefName: 'X',
            }),
          ),
        ).toMatchObject({ status: 409, code: WARD_ERROR.ARCHIVED });
      });

      it('AC-47: a bad phone changes nothing', async () => {
        const before = await inState('APPROVED');
        expect(
          await refused(
            change('wardy', before.id, before.updatedAt, {
              wardChiefName: 'X',
              wardOfficerPhone: '1234567890123456',
            }),
          ),
        ).toEqual({
          status: 400,
          code: WARD_ERROR.PHONE_INVALID,
          details: [{ field: 'wardOfficerPhone' }],
        });
        expect((await row(before.id)).wardChiefName).toBeNull();
      });

      it('AC-51: of two people saving from the same form, one wins and the other is told it changed', async () => {
        const before = await inState('APPROVED');
        const results = await Promise.all([
          refused(
            change('wardy', before.id, before.updatedAt, {
              wardChiefName: 'Một',
            }),
          ),
          refused(
            change('reviewer', before.id, before.updatedAt, {
              wardChiefName: 'Hai',
            }),
          ),
        ]);
        expect(results.filter((r) => r === 'resolved')).toHaveLength(1);
        expect(results.find((r) => r !== 'resolved')).toMatchObject({
          status: 409,
          code: WARD_ERROR.CONFLICT,
        });
        expect(await auditsOf(before.id)).toHaveLength(1);
      });
    });

    describe('reading', () => {
      it('AC-48/49: the detail says who may change them, who did, when and which fields', async () => {
        const approved = await inState('APPROVED');
        await change('reviewer', approved.id, approved.updatedAt, {
          wardChiefName: CHIEF,
        });
        const seen = await queries.get(scope.wardy, id.wardy, approved.id);
        expect(seen.can).toMatchObject({
          editContacts: true,
          contactsBlocked: false,
        });
        expect(seen.contactsUpdatedBy).toMatchObject({ firstName: 'reviewer' });
        expect(Object.keys(seen.contactsUpdatedBy!)).not.toContain(
          'passwordHash',
        );
        expect(seen.contactsChangedFields).toEqual(['wardChiefName']);
        expect(
          (await queries.get(scope.reader, id.reader, approved.id)).can,
        ).toMatchObject({ editContacts: false, contactsBlocked: false });

        const submitted = await inState('SUBMITTED');
        expect(
          (await queries.get(scope.wardy, id.wardy, submitted.id)).can,
        ).toMatchObject({ editContacts: false, contactsBlocked: true });
        expect(
          (await queries.get(scope.reader, id.reader, submitted.id)).can,
        ).toMatchObject({ editContacts: false, contactsBlocked: false });
        const draft = await inState('DRAFT');
        expect(
          (await queries.get(scope.wardy, id.wardy, draft.id)).can,
        ).toMatchObject({ editContacts: false, contactsBlocked: false });
      });

      it('AC-50: the Excel list carries the four values as text, the leading 0 kept', async () => {
        const made = await inState('APPROVED', {
          wardChiefName: CHIEF,
          wardChiefPhone: CHIEF_PHONE,
          wardOfficerName: OFFICER,
          wardOfficerPhone: '0909000111',
        });
        const chunks: Buffer[] = [];
        const sink = new PassThrough();
        sink.on('data', (c: Buffer) => chunks.push(c));
        const ended = new Promise((resolve) => sink.on('end', resolve));
        const res = Object.assign(sink, { setHeader: () => undefined });
        await queries.exportList(
          scope.admin,
          {
            teamId: id.W,
            cot: 'code,wardChiefName,wardChiefPhone,wardOfficerName,wardOfficerPhone',
          },
          res as never,
          { userId: id.admin },
        );
        await ended;
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(Buffer.concat(chunks) as never);
        const cells: unknown[][] = [];
        book.worksheets[0].eachRow((r) =>
          cells.push((r.values as unknown[]).slice(1)),
        );
        expect(cells.find((r) => r.includes(made.code))).toEqual(
          expect.arrayContaining([CHIEF, CHIEF_PHONE, OFFICER, '0909000111']),
        );
      });

      it('AC-R06: the request slip prints the same with or without contacts', async () => {
        const snapshot = {
          caseType: 'CASE',
          summary: 'x',
          content: 'y',
          subjects: [],
        };
        const slip = (extra: object) =>
          scratch.db.$transaction((tx) =>
            buildSlipRecord(tx, {
              assignment: { id: 'a', code: 'c', assignedTeamId: id.W },
              round: {
                submittedAt: new Date(0),
                submissionNo: 1,
                snapshot: { ...snapshot, ...extra },
              },
              decision: {
                kind: 'APPROVE',
                decidedAt: new Date(0),
                reasonCode: null,
                reasonText: null,
                requirements: [],
                assignedInvestigatorId: null,
              },
              slipNumber: '1',
              slipIssuedAt: new Date(0),
              signers: { canBoThamDinh: '', chiHuyDoi: '', lanhDaoPhong: '' },
            }),
          );
        const withContacts = await slip({
          wardChiefName: CHIEF,
          wardChiefPhone: CHIEF_PHONE,
          wardOfficerName: OFFICER,
          wardOfficerPhone: OFFICER_PHONE,
        });
        expect(withContacts).toEqual(await slip({}));
        expect(JSON.stringify(withContacts)).not.toContain(CHIEF);
      });
    });
  },
);
