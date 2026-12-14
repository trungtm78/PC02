import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { Prisma, StayEntry } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import { CasesService } from '../cases/cases.service';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import { StayCaseActionService } from './stay-case-action.service';
import { StayEntryCommandService } from './stay-entry-command.service';
import { STAY_ERROR } from './stay-register.codes';
import { StayRegisterService } from './stay-register.service';

/**
 * "Phục hồi" of an entry linked to a CASE (L5, S-06; BR-05, BR-32; AC-28, AC-35), ON REAL POSTGRESQL: the command of the
 * route `POST /stay-register/entries/:id/restore` for a case, over the door of the register and the case's own edit.
 *
 * Expected values come from the SPEC, not from running the code:
 *   a case under legal actions is not restored here: the draft RESTORE_SUSPENDED (suspension entry) or RESTORE_DISCONTINUED
 *   (discontinuation entry) is made with the number, the date and the basis typed, the entry stays ACTIVE and the case is
 *   as it was; an action absent from the published rule (RESTORE_DISCONTINUED, F3) is refused with its code;
 *   a case not under them goes back to investigation at once and the entry is "Đã phục hồi" with the decision, in the
 *   transaction of the case's edit; the cells that restore (number, date, basis) are required;
 *   an entry whose limitation has run out is not restored (BR-32);
 *   the person must change the case (its write scope), and the stamp of the entry is compared (E-08).
 *
 * The case's own edit reads the real clock, so the suite lives in the past (the year 2019, whose counters it owns, with
 * the rows it makes, tagged): a decision of 2019 is never "after today", a limitation of 2090 is always still running.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const TAG_PREFIX = 'stay-case-restore-';
const OWN_YEAR = 2019;
/** The clock the register's own commands are given: 10:00 on 31 Dec 2019 in Việt Nam. */
const NOW = new Date('2019-12-31T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const isoDay = (value: Date | null) =>
  value?.toISOString().slice(0, 10) ?? null;

interface Refusal {
  status: number;
  code: string | undefined;
  details: Record<string, unknown>[] | undefined;
}

/** What a refused command was refused with: the HTTP status, the code and the details. */
async function refusal(promise: Promise<unknown>): Promise<Refusal> {
  const error = await promise.then(
    () => {
      throw new Error('expected the command to be refused');
    },
    (e: unknown) => e,
  );
  const http = error as {
    getStatus?: () => number;
    getResponse?: () => unknown;
  };
  if (!http.getStatus || !http.getResponse) throw error;
  const body = http.getResponse() as {
    code?: string;
    details?: Record<string, unknown>[];
  };
  return { status: http.getStatus(), code: body.code, details: body.details };
}

run(
  'Restoring an entry linked to a case from the register on PostgreSQL',
  () => {
    jest.setTimeout(120_000);
    let scratch: ScratchDatabase;
    let door: StayRegisterService;
    let commands: StayEntryCommandService;
    const draft = jest.fn();
    const tag = `${TAG_PREFIX}${randomUUID().slice(0, 8)}`;
    const id: Record<string, string> = {};
    let n = 0;

    const actor = () => ({
      id: id.officer,
      ipAddress: '10.0.0.8',
      userAgent: 'jest',
    });
    const both = (): DataScope => ({
      teamIds: [id.A, id.B],
      userIds: [],
      writableTeamIds: [id.A, id.B],
      writableUserIds: [],
    });
    const changesA = (): DataScope => ({
      teamIds: [id.A, id.B],
      userIds: [],
      writableTeamIds: [id.A],
      writableUserIds: [],
    });

    const DECISION = {
      restoreDecisionNumber: '12/QĐ-PH',
      restoreDecisionDate: '2019-12-05',
      restoreBasis: 'Đã bắt được đối tượng',
    };

    const restore = (
      entry: StayEntry,
      over: Record<string, unknown> = {},
      scope: DataScope | null = both(),
    ) =>
      commands.restoreCase(
        actor(),
        scope,
        entry.id,
        { expectedUpdatedAt: entry.updatedAt, ...DECISION, ...over },
        NOW,
      );

    const entryOf = (entryId: string) =>
      scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });
    const caseOf = (caseId: string) =>
      scratch.db.case.findUniqueOrThrow({ where: { id: caseId } });

    /** A case of this suite held by team A, in `status`, with its ACTIVE entry in the register of that status. */
    const stayedCase = async (
      register: 'SUSPENSION' | 'DISCONTINUATION',
      over: Partial<Prisma.CaseUncheckedCreateInput> = {},
      limitationEndsOn: string | null = '2090-01-01',
    ) => {
      n += 1;
      const made = await scratch.db.case.create({
        data: {
          name: `${tag} case ${n}`,
          moTaChiTiet: `${tag} what happened ${n}`,
          assignedTeamId: id.A,
          createdById: id.officer,
          investigatorId: id.investigator,
          caseProvenance: 'DIRECT_DISCOVERY',
          status: 'DANG_DIEU_TRA',
          investigationPhase: 'INITIAL',
          crimeChinhId: id.crime,
          soQuyetDinhKhoiTo: '5/QĐ-KTVA',
          ngayKhoiTo: day('2019-01-15'),
          receiveDate: day('2019-01-10'),
          ngayXayRa: day('2019-01-02'),
          capDoToiPham: 'NGHIEM_TRONG',
          ...over,
        },
      });
      const { entry } = await scratch.db.$transaction((tx) =>
        door.openForCase(
          tx,
          {
            register,
            caseRecord: made,
            decision: {
              number: `${tag}/QĐ-${n}`,
              date: day('2019-03-10'),
              reasonCodes:
                register === 'SUSPENSION' ? ['CHUA_XAC_DINH_BI_CAN'] : [],
              legalBasisClause: 'Điểm a khoản 1 Điều 229',
              legalBasisContent: 'Chưa xác định được bị can',
            },
          },
          actor(),
          NOW,
        ),
      );
      const record = await scratch.db.case.update({
        where: { id: made.id },
        data: {
          status: register === 'SUSPENSION' ? 'TAM_DINH_CHI' : 'DINH_CHI',
          investigationPhase: null,
        },
      });
      const limited = await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: {
          limitationMode: 'MANUAL',
          limitationEndsOn: limitationEndsOn ? day(limitationEndsOn) : null,
        },
      });
      return { record, entry: limited };
    };

    beforeAll(async () => {
      scratch = await openScratchDatabase(url!);
      const { db } = scratch;
      const role = await db.role.create({ data: { name: `${tag}-officer` } });
      for (const [action, subject] of [
        ['read', 'SuspensionEntry'],
        ['read', 'DiscontinuationEntry'],
        ['read', 'Incident'],
        ['read', 'Case'],
        // The case's own edit asks it again, whoever sent the person there.
        ['edit', 'Case'],
      ] as const) {
        const permission = await db.permission.upsert({
          where: { action_subject: { action, subject } },
          update: {},
          create: { action, subject },
        });
        await db.rolePermission.create({
          data: { roleId: role.id, permissionId: permission.id },
        });
      }
      for (const who of ['officer', 'investigator']) {
        id[who] = (
          await db.user.create({
            data: {
              username: `${tag}-${who}`,
              passwordHash: 'x',
              roleId: role.id,
            },
          })
        ).id;
      }
      for (const team of ['A', 'B']) {
        id[team] = (
          await db.team.create({
            data: { code: `${tag}-${team}`, name: `${tag} Tổ ${team}` },
          })
        ).id;
        await db.userTeam.create({
          data: { userId: id.officer, teamId: id[team] },
        });
      }
      id.crime = (
        await db.crime.create({
          data: {
            code: `${tag}-C`,
            name: `${tag} crime`,
            articleNo: 995,
            chapter: 'XIV',
          },
        })
      ).id;
      const audit = new AuditService(db as never);
      const deadlineRules = new DeadlineRulesService(
        db as never,
        audit,
        {} as never,
      );
      door = new StayRegisterService(
        audit,
        deadlineRules,
        new RecordDeadlineWriter(db as never, {} as never),
      );
      // The case's own edit, with the register's door in it, as the application builds it.
      const cases = new CasesService(
        db as never,
        audit,
        { getKyThongKe: () => Promise.resolve({ ky: 'TAT_CA' }) } as never,
        {} as never,
        { emit: () => false } as never,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        door,
      );
      const actions = new StayCaseActionService(
        db as never,
        {
          get: () => cases,
        } as never,
      );
      // A case under legal actions is drafted by the workflow (its own database spec); here the draft is a double.
      const doubled = Object.assign(Object.create(actions) as object, {
        draft,
      });
      commands = new StayEntryCommandService(
        db as never,
        audit,
        undefined,
        door,
        undefined,
        doubled as unknown as StayCaseActionService,
      );
    });

    afterAll(async () => {
      const { db, pg } = scratch;
      try {
        const cases = (
          await db.case.findMany({
            where: { name: { startsWith: tag } },
            select: { id: true },
          })
        ).map((m) => m.id);
        const entries = (
          await db.stayEntry.findMany({
            where: {
              OR: [{ caseId: { in: cases } }, { createdById: id.officer }],
            },
            select: { id: true },
          })
        ).map((e) => e.id);
        await db.auditLog.deleteMany({
          where: {
            OR: [
              { userId: id.officer },
              { subjectId: { in: [...cases, ...entries] } },
            ],
          },
        });
        await db.stayEntry.deleteMany({
          where: { id: { in: entries }, previousEntryId: { not: null } },
        });
        await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
        await db.caseStatusHistory.deleteMany({
          where: { caseId: { in: cases } },
        });
        await db.case.deleteMany({ where: { id: { in: cases } } });
        await db.userTeam.deleteMany({
          where: { user: { username: { startsWith: tag } } },
        });
        await db.crime.deleteMany({ where: { code: { startsWith: tag } } });
        await db.team.deleteMany({ where: { code: { startsWith: tag } } });
        await db.user.deleteMany({ where: { username: { startsWith: tag } } });
        await db.role.deleteMany({ where: { name: { startsWith: tag } } });
        await pg.query(`DELETE FROM stay_code_counters WHERE year = $1`, [
          OWN_YEAR,
        ]);
      } finally {
        await scratch.close();
      }
    });

    beforeEach(() => draft.mockReset());

    describe('a case not under legal actions: restored at once, by the case edit (AC-28)', () => {
      it.each([['SUSPENSION'], ['DISCONTINUATION']] as const)(
        'the %s entry is closed RESTORED with the decision and the case goes back to investigation',
        async (register) => {
          const { record, entry } = await stayedCase(register);

          const result = await restore(entry);

          expect(result).toMatchObject({
            outcome: 'RESTORED',
            action: null,
            case: { id: record.id },
          });
          expect(await entryOf(entry.id)).toMatchObject({
            status: 'RESTORED',
            restoreDecisionNumber: '12/QĐ-PH',
            restoreBasis: 'Đã bắt được đối tượng',
          });
          expect(isoDay((await entryOf(entry.id)).restoreDecisionDate)).toBe(
            '2019-12-05',
          );
          expect(await caseOf(record.id)).toMatchObject({
            status: 'DANG_DIEU_TRA',
            soQuyetDinhPhucHoi: '12/QĐ-PH',
          });
          expect(draft).not.toHaveBeenCalled();
        },
      );

      it('a result of the case catalogue is kept on the case; one of the incident catalogue is refused', async () => {
        const { record, entry } = await stayedCase('SUSPENSION');
        expect(
          (await refusal(restore(entry, { restoreResult: 'DANG_XAC_MINH' })))
            .status,
        ).toBe(400);
        expect(await entryOf(entry.id)).toEqual(entry);

        await restore(entry, { restoreResult: 'DANG_DIEU_TRA_XAC_MINH' });
        expect(await caseOf(record.id)).toMatchObject({
          ketQuaPhucHoiVuAn: 'DANG_DIEU_TRA_XAC_MINH',
        });
      });

      it.each([
        ['number', { restoreDecisionNumber: '  ' }, 'restoreDecisionNumber'],
        ['date', { restoreDecisionDate: null }, 'restoreDecisionDate'],
        ['basis', { restoreBasis: '' }, 'restoreBasis'],
      ])(
        'refuses no %s, naming the cell, and writes nothing',
        async (_, over, field) => {
          const { record, entry } = await stayedCase('SUSPENSION');

          expect(await refusal(restore(entry, over))).toMatchObject({
            code: STAY_ERROR.REQUIRED_FIELD_MISSING,
            details: [{ field }],
          });
          expect(await entryOf(entry.id)).toEqual(entry);
          expect(await caseOf(record.id)).toEqual(record);
        },
      );

      it('refuses an entry whose limitation has run out (BR-32, AC-91), and writes nothing', async () => {
        const { record, entry } = await stayedCase(
          'SUSPENSION',
          {},
          '2019-06-01',
        );

        expect((await refusal(restore(entry))).code).toBe(
          STAY_ERROR.RESTORE_LIMITATION_EXPIRED,
        );
        expect(await entryOf(entry.id)).toEqual(entry);
        expect(await caseOf(record.id)).toEqual(record);
      });

      it('refuses an entry changed since the person read it (E-08)', async () => {
        const { entry } = await stayedCase('SUSPENSION');
        const stale = new Date(entry.updatedAt.getTime() - 1000);

        expect(
          await refusal(restore({ ...entry, updatedAt: stale })),
        ).toMatchObject({ status: 409, code: STAY_ERROR.ENTRY_CHANGED });
      });

      it('needs the right to change the case: a team the person only reads is refused, and nothing is written', async () => {
        const { record, entry } = await stayedCase('SUSPENSION');
        await scratch.db.case.update({
          where: { id: record.id },
          data: { assignedTeamId: id.B },
        });
        await scratch.db.stayEntry.update({
          where: { id: entry.id },
          data: { assignedTeamId: id.A },
        });
        const fresh = await entryOf(entry.id);
        const held = await caseOf(record.id);

        await expect(restore(fresh, {}, changesA())).rejects.toMatchObject({
          status: 403,
        });
        expect(await entryOf(entry.id)).toEqual(fresh);
        expect(await caseOf(record.id)).toEqual(held);
      });
    });

    describe('a case under legal actions: only the draft action (AC-35)', () => {
      it.each([
        ['SUSPENSION', 'RESTORE_SUSPENDED'],
        ['DISCONTINUATION', 'RESTORE_DISCONTINUED'],
      ] as const)(
        'a %s entry is answered with the draft %s, typed decision in it; the entry stays ACTIVE and the case is as it was',
        async (register, code) => {
          const { record, entry } = await stayedCase(register, {
            governanceRevision: 1,
          });
          draft.mockResolvedValue({ id: 'request-1', actionCode: code });

          const result = await restore(entry, { requestKey: `${tag}-k` });

          expect(result).toMatchObject({
            outcome: 'ACTION_DRAFTED',
            action: { id: 'request-1', actionCode: code },
          });
          expect(draft).toHaveBeenCalledWith(
            record.id,
            code,
            {
              decision: {
                type: code,
                number: '12/QĐ-PH',
                date: '2019-12-05',
                legalBasis: 'Đã bắt được đối tượng',
              },
            },
            expect.objectContaining({ id: id.officer }),
            `${tag}-k`,
          );
          expect(await entryOf(entry.id)).toEqual(entry);
          expect(await caseOf(record.id)).toEqual(record);
        },
      );

      // With the governance switch on the case screen may not change a status, taken over or not: a new case of
      // "Tạo hồ sơ mới" has no revision yet and is restored by the legal action too (BR-17).
      it('a case with no legal revision yet is drafted the action while the governance switch is on (BR-17)', async () => {
        const flag = { key: 'CASE_GOVERNANCE_V1' };
        await scratch.db.featureFlag.upsert({
          where: flag,
          update: { enabled: true },
          create: { ...flag, label: 'Quản trị vụ án', enabled: true },
        });
        try {
          const { record, entry } = await stayedCase('SUSPENSION', {});
          draft.mockResolvedValue({
            id: 'request-2',
            actionCode: 'RESTORE_SUSPENDED',
          });

          const result = await restore(entry, { requestKey: `${tag}-sw` });

          expect(result).toMatchObject({ outcome: 'ACTION_DRAFTED' });
          expect(await caseOf(record.id)).toEqual(record);
        } finally {
          await scratch.db.featureFlag.update({
            where: flag,
            data: { enabled: false },
          });
        }
      });

      it('an action the published rule does not name is refused with its code, and nothing is written (F3, Task 111)', async () => {
        const { record, entry } = await stayedCase('DISCONTINUATION', {
          governanceRevision: 1,
        });
        draft.mockRejectedValue(
          new BadRequestException({
            code: 'ACTION_NOT_IN_PUBLISHED_RULE',
            message: 'Action absent from published rule',
            details: [{ actionCode: 'RESTORE_DISCONTINUED' }],
          }),
        );

        expect(await refusal(restore(entry))).toMatchObject({
          status: 400,
          code: 'ACTION_NOT_IN_PUBLISHED_RULE',
        });
        expect(await entryOf(entry.id)).toEqual(entry);
        expect(await caseOf(record.id)).toEqual(record);
      });

      it.each(['SUSPENSION', 'DISCONTINUATION'] as const)(
        'an entry of the %s register whose limitation has run out drafts nothing (AC-91, SPEC L5)',
        async (register) => {
          const { record, entry } = await stayedCase(
            register,
            { governanceRevision: 1 },
            '2019-06-01',
          );
          draft.mockClear();

          expect((await refusal(restore(entry))).code).toBe(
            STAY_ERROR.RESTORE_LIMITATION_EXPIRED,
          );
          expect(draft).not.toHaveBeenCalled();
          expect(await entryOf(entry.id)).toEqual(entry);
          expect(await caseOf(record.id)).toEqual(record);
        },
      );

      it('refuses a missing number before drafting anything', async () => {
        const { entry } = await stayedCase('SUSPENSION', {
          governanceRevision: 1,
        });

        expect(
          await refusal(restore(entry, { restoreDecisionNumber: '' })),
        ).toMatchObject({ code: STAY_ERROR.REQUIRED_FIELD_MISSING });
        expect(draft).not.toHaveBeenCalled();
      });
    });
  },
);
