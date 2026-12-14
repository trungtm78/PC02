import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { StayCaseMask } from './stay-case-mask';
import { StayEntryCommandService } from './stay-entry-command.service';
import { StayEntryQueryService } from './stay-entry-query.service';
import { describeStayEntry } from './stay-entry-view';
import { stayRowReader } from './stay-list-rows';
import { STAY_ERROR } from './stay-register.codes';

/**
 * The cells an edit may not write (BR-05, BR-20, BR-34; AC-13, AC-40, AC-73) ON REAL POSTGRESQL.
 *
 * Expected values come from the SPEC, not from running the code:
 *   a restored entry keeps every cell but the note, and the refusal names every other cell that was sent changed, the
 *   list of accused included; an entry that ended otherwise stays editable, its flag cleared when its cells are completed;
 *   an entry of a case under legal governance keeps the number, the date and the grounds of its decision, and the other
 *   cells are still saved; an entry flagged "Thiếu thông tin" is saved when only other cells change.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const NOW = new Date('2086-06-15T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

run('Locked cells of an entry on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let commands: StayEntryCommandService;
  let queries: StayEntryQueryService;
  const tag = `lock-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;

  const actor = () => ({
    id: id.writer,
    ipAddress: '10.0.0.9',
    userAgent: 'jest',
  });
  const scope = (): DataScope => ({
    teamIds: [id.A],
    userIds: [],
    writableTeamIds: [id.A],
    writableUserIds: [],
  });

  const seeded = (over: Partial<Prisma.StayEntryUncheckedCreateInput> = {}) => {
    n += 1;
    return scratch.db.stayEntry.create({
      data: {
        code: `${tag}-E${n}`,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        source: 'MANUAL',
        crimeId: id.crime,
        content: `${tag} seeded ${n}`,
        decisionNumber: `${n}/${tag}`,
        decisionDate: day('2086-04-04'),
        receivedOn: day('2086-03-01'),
        assignedTeamId: id.A,
        createdById: id.writer,
        ...over,
      },
    });
  };
  const caseEntry = async (
    marks: Partial<Prisma.CaseUncheckedCreateInput> = {},
    over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
  ) => {
    const record = await scratch.db.case.create({
      data: {
        name: `${tag} case ${++n}`,
        assignedTeamId: id.A,
        createdById: id.writer,
        investigatorId: id.writer,
        caseProvenance: 'DIRECT_DISCOVERY',
        ...marks,
      },
    });
    return seeded({
      recordKind: 'CASE',
      caseId: record.id,
      everLinked: true,
      ...over,
    });
  };
  const edit = (
    entry: { id: string; updatedAt: Date },
    input: Record<string, unknown>,
  ) =>
    commands.update(
      actor(),
      scope(),
      entry.id,
      { expectedUpdatedAt: entry.updatedAt, ...input },
      NOW,
    );
  const refusal = (promise: Promise<unknown>) =>
    promise.then(
      () => {
        throw new Error('expected a refusal');
      },
      (e: {
        getStatus(): number;
        getResponse(): { code: string; details: unknown[] };
      }) => ({
        status: e.getStatus(),
        code: e.getResponse().code,
        details: e.getResponse().details,
      }),
    );
  const reload = (entryId: string) =>
    scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    const permissionId = async (action: string, subject: string) =>
      (
        await db.permission.upsert({
          where: { action_subject: { action, subject } },
          update: {},
          create: { action, subject },
        })
      ).id;
    const role = await db.role.create({ data: { name: `${tag}-role` } });
    for (const [action, subject] of [
      ['read', 'SuspensionEntry'],
      ['read', 'DiscontinuationEntry'],
      ['read', 'Incident'],
      ['read', 'Case'],
    ])
      await db.rolePermission.create({
        data: {
          roleId: role.id,
          permissionId: await permissionId(action, subject),
        },
      });
    id.A = (
      await db.team.create({
        data: { code: `${tag}-A`, name: `${tag} Tổ A` },
      })
    ).id;
    id.writer = (
      await db.user.create({
        data: { username: `${tag}-writer`, passwordHash: 'x', roleId: role.id },
      })
    ).id;
    await db.userTeam.create({ data: { userId: id.writer, teamId: id.A } });
    id.crime = (
      await db.crime.create({
        data: {
          code: `${tag}-C`,
          name: `${tag} crime`,
          articleNo: 996,
          chapter: 'XIV',
        },
      })
    ).id;
    commands = new StayEntryCommandService(
      db as never,
      new AuditService(db as never),
    );
    queries = new StayEntryQueryService(db as never);
  });

  afterAll(async () => {
    const { db, pg } = scratch;
    try {
      const entries = (
        await db.stayEntry.findMany({
          where: { code: { startsWith: tag } },
          select: { id: true },
        })
      ).map((e) => e.id);
      await db.auditLog.deleteMany({
        where: { OR: [{ userId: id.writer }, { subjectId: { in: entries } }] },
      });
      await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
      await db.case.deleteMany({ where: { name: { startsWith: tag } } });
      await db.userTeam.deleteMany({ where: { userId: id.writer } });
      await db.crime.deleteMany({ where: { code: { startsWith: tag } } });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      await pg.query(`DELETE FROM stay_code_counters WHERE year = 2086`);
    } finally {
      await scratch.close();
    }
  });

  describe('an entry that ended (BR-05)', () => {
    it.each([
      'EXPIRED',
      'MOVED_TO_DISCONTINUATION',
      'MERGED',
      'RECONCILED',
    ] as const)(
      'ended as %s, not restored: its cells are still saved',
      async (status) => {
        const entry = await seeded({ status });
        const saved = await edit(entry, { content: `${tag} completed` });
        expect(saved.content).toBe(`${tag} completed`);
      },
    );

    it('a restored entry is refused under its own code (AC-40)', async () => {
      const entry = await seeded({ status: 'RESTORED' });
      const refused = await refusal(edit(entry, { decisionNumber: 'other' }));
      expect(refused).toEqual({
        status: 409,
        code: STAY_ERROR.ENTRY_RESTORED_NOTE_ONLY,
        details: [{ field: 'decisionNumber' }],
      });
    });

    it('a list of accused sent for a restored entry of a case is refused as a cell is', async () => {
      const entry = await caseEntry({}, { status: 'RESTORED' });
      const refused = await refusal(
        edit(entry, { accused: [{ fullName: `${tag} Nguyen` }] }),
      );
      expect(refused).toEqual({
        status: 409,
        code: STAY_ERROR.ENTRY_RESTORED_NOTE_ONLY,
        details: [{ field: 'accused' }],
      });
    });
  });

  describe('a case under legal governance (BR-20, AC-73)', () => {
    it('refuses the number, the date and the grounds, one detail each; the others are saved', async () => {
      const entry = await caseEntry(
        { governanceRevision: 1 },
        { reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'] },
      );
      const refused = await refusal(
        edit(entry, {
          decisionNumber: `${tag}-new`,
          decisionDate: '2086-04-05',
          reasonCodes: [],
          legalBasisClause: 'x',
          legalBasisContent: 'y',
          note: 'n',
        }),
      );
      expect(refused).toEqual({
        status: 409,
        code: STAY_ERROR.DECISION_GOVERNED_BY_CASE,
        details: [
          { field: 'decisionNumber' },
          { field: 'decisionDate' },
          { field: 'reasonCodes' },
          { field: 'legalBasisClause' },
          { field: 'legalBasisContent' },
        ],
      });
      expect((await reload(entry.id)).decisionNumber).toBe(
        entry.decisionNumber,
      );
      const saved = await edit(entry, { note: 'n', severity: 'NGHIEM_TRONG' });
      expect(saved).toMatchObject({ note: 'n', severity: 'NGHIEM_TRONG' });
    });

    it('a case that took no legal governance leaves the decision to the register', async () => {
      const entry = await caseEntry();
      const saved = await edit(entry, { decisionNumber: `${tag}-free` });
      expect(saved.decisionNumber).toBe(`${tag}-free`);
    });
  });

  describe('what the detail hands the form', () => {
    /** `lockedFields` of the detail of an entry, for the person who wrote it. */
    const lockedOf = async (
      entryId: string,
      mask: StayCaseMask = new StayCaseMask(new Map()),
    ) => {
      const detail = await queries.detail({ id: id.writer }, entryId);
      const shown = await describeStayEntry(
        detail,
        scope(),
        stayRowReader(scratch.db as never, () => Promise.resolve(true)),
        mask,
        NOW,
      );
      return shown.lockedFields;
    };

    it('the level and the time left of the limitation, as the row of the list says them, and neither when the date is hidden (BR-10, BR-18)', async () => {
      const entry = await caseEntry(
        {},
        { limitationEndsOn: day('2086-08-18') },
      );
      const shownTo = async (mask: StayCaseMask) =>
        describeStayEntry(
          await queries.detail({ id: id.writer }, entry.id),
          scope(),
          stayRowReader(scratch.db as never, () => Promise.resolve(true)),
          mask,
          NOW,
        );

      await expect(shownTo(new StayCaseMask(new Map()))).resolves.toMatchObject(
        {
          alert: {
            level: 'RED',
            timeLeft: { kind: 'REMAINING', months: 2, days: 3 },
          },
          limitationState: null,
        },
      );
      await expect(
        shownTo(
          new StayCaseMask(
            new Map([[entry.caseId!, new Set(['limitationEndsOn'])]]),
          ),
        ),
      ).resolves.toMatchObject({ alert: null, limitationState: null });
    });

    it('nothing for an entry in force, and for a case that took no legal governance', async () => {
      expect(await lockedOf((await seeded()).id)).toEqual([]);
      expect(await lockedOf((await caseEntry()).id)).toEqual([]);
    });

    it('the number, the date and the grounds for a case under legal governance, each with its reason', async () => {
      const locked = await lockedOf(
        (await caseEntry({ governanceRevision: 1 })).id,
      );
      expect(locked).toEqual(
        [
          'decisionNumber',
          'decisionDate',
          'reasonCodes',
          'legalBasisClause',
          'legalBasisContent',
        ].map((field) => ({ field, reason: 'GOVERNED_BY_CASE' })),
      );
    });

    it('no cell the reader may not read: the lock of a hidden cell would say that the case took legal governance (M-3, BR-18)', async () => {
      const entry = await caseEntry({ governanceRevision: 1 });
      const hides = ['decisionNumber', 'legalBasisContent'];
      const locked = await lockedOf(
        entry.id,
        new StayCaseMask(new Map([[entry.caseId!, new Set(hides)]])),
      );
      expect(locked.map((l) => l.field)).toEqual([
        'decisionDate',
        'reasonCodes',
        'legalBasisClause',
      ]);
      // A reader who hides every governed cell is told of no lock at all.
      expect(
        await lockedOf(
          entry.id,
          new StayCaseMask(
            new Map([
              [
                entry.caseId!,
                new Set([
                  'decisionNumber',
                  'decisionDate',
                  'reasonCodes',
                  'legalBasisClause',
                  'legalBasisContent',
                ]),
              ],
            ]),
          ),
        ),
      ).toEqual([]);
    });

    it('every cell but the note, and the accused, for a restored entry; the same list the save refuses by', async () => {
      const entry = await seeded({ status: 'RESTORED' });
      const locked = await lockedOf(entry.id);
      expect(locked).toContainEqual({ field: 'content', reason: 'RESTORED' });
      expect(locked).toContainEqual({ field: 'accused', reason: 'RESTORED' });
      expect(locked.map((l) => l.field)).not.toContain('note');
      // Whatever the detail says is locked, the save refuses: one cell at a time.
      for (const { field } of locked.filter((l) => l.field !== 'accused')) {
        const sent =
          field.endsWith('On') || field.endsWith('Date')
            ? '2086-01-02'
            : field.endsWith('Id')
              ? '00000000-0000-4000-8000-000000000000'
              : field === 'reasonCodes'
                ? ['CHUA_CO_KET_QUA_GIAM_DINH']
                : `${tag} other`;
        const refused = await refusal(edit(entry, { [field]: sent }));
        expect(refused.code).toBe(STAY_ERROR.ENTRY_RESTORED_NOTE_ONLY);
      }
    });

    it('nothing for an entry that ended otherwise', async () => {
      expect(await lockedOf((await seeded({ status: 'EXPIRED' })).id)).toEqual(
        [],
      );
    });
  });

  describe('an entry flagged "Thiếu thông tin" (AC-13)', () => {
    it('is saved when only other cells change, and refused when a cell is changed to blank', async () => {
      const entry = await seeded({
        source: 'EXCEL',
        missingInfo: true,
        missingDecision: true,
        decisionNumber: null,
        decisionDate: null,
        receivedOn: null,
      });
      const saved = await edit(entry, { note: 'still missing the decision' });
      expect(saved.note).toBe('still missing the decision');
      const blank = await refusal(edit(saved, { content: '' }));
      expect(blank.status).toBe(400);
    });
  });
});
