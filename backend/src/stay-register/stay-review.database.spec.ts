import { randomUUID } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { Prisma, StayEntry } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import {
  NOTHING,
  RECORD_SUBJECTS,
  type PreciseScopes,
} from '../common/utils/precise-scope';
import {
  BulkCreateStayReviewDto,
  CorrectStayReviewDto,
  CreateStayReviewDto,
} from './dto/stay-review.dto';
import { STAY_DIRECTORY_TYPE } from './stay-directory-types';
import { StayLimitationService } from './stay-limitation.service';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';
import {
  StayReviewService,
  type StayBulkReviewInput,
  type StayReviewInput,
} from './stay-review.service';

/**
 * The review of a register entry (SPEC L7, BR-13, BR-20, BR-21, BR-24; AC-52, AC-54, AC-108), ON REAL POSTGRESQL.
 *
 * Expected values come from the SPEC, not from running the code: a review is one add-only row (period "Tháng" unless
 * said) dated neither in the future nor before the decision; a wrong row is corrected by a new row naming it, and the
 * latest review that counts is then the one before; the record linked to a suspension entry holds "đã rà soát" and the
 * date of that review; an ended entry takes none; every command carries the stamp the person saw and leaves one history
 * row and one audit line without content.
 *
 * The suite makes its own rows (tagged by a random code) and deletes only them.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

/** The clock of every command: 09:00 on 11 Dec 2026 in Việt Nam. */
const NOW = new Date('2026-12-11T02:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const dayText = (value: Date | null | undefined) =>
  value ? value.toISOString().slice(0, 10) : null;

interface Refusal {
  status: number;
  code: string;
  details: Record<string, unknown>[];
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
  const body = http.getResponse() as Omit<Refusal, 'status'>;
  return { status: http.getStatus(), code: body.code, details: body.details };
}

run('StayReviewService on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let otherScratch: ScratchDatabase;
  let service: StayReviewService;
  let otherService: StayReviewService;
  const tag = `srv-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;

  const serviceOn = (on: ScratchDatabase) => {
    const audit = new AuditService(on.db as never);
    return new StayReviewService(
      on.db as never,
      audit,
      new StayLimitationService(audit),
    );
  };

  const actor = () => ({
    id: id.officer,
    ipAddress: '10.0.0.9',
    userAgent: 'jest',
  });

  /** Reads teams A and B, changes team A only (the lists of a scope not enforced). */
  const teamA = (): DataScope => ({
    teamIds: [id.A, id.B],
    userIds: [],
    writableTeamIds: [id.A],
    writableUserIds: [],
  });
  const teamB = (): DataScope => ({
    teamIds: [id.B],
    userIds: [],
    writableTeamIds: [id.B],
    writableUserIds: [],
  });

  /** An ACTIVE entry of team A, decided on 1 June 2026 unless said otherwise. */
  const seeded = (over: Partial<Prisma.StayEntryUncheckedCreateInput> = {}) => {
    n += 1;
    return scratch.db.stayEntry.create({
      data: {
        code: `${tag}-${n}`,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        source: 'MANUAL',
        content: `${tag} seeded ${n}`,
        decisionDate: day('2026-06-01'),
        assignedTeamId: id.A,
        ...over,
      },
    });
  };

  const reload = (entryId: string) =>
    scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });

  const review = async (
    entry: StayEntry,
    over: Partial<StayReviewInput> = {},
    scope: DataScope | null = teamA(),
  ) =>
    service.record(
      actor(),
      scope,
      entry.id,
      {
        expectedUpdatedAt: (await reload(entry.id)).updatedAt,
        conclusionId: id.conclusion,
        ...over,
      },
      NOW,
    );

  const correct = async (
    entry: StayEntry,
    reviewId: string,
    content: string | null = 'recorded on the wrong entry',
    scope: DataScope | null = teamA(),
  ) =>
    service.correct(
      actor(),
      scope,
      entry.id,
      reviewId,
      { expectedUpdatedAt: (await reload(entry.id)).updatedAt, content },
      NOW,
    );

  const rowsOf = (entryId: string) =>
    scratch.db.stayEntryReview.findMany({
      where: { entryId },
      orderBy: { createdAt: 'asc' },
    });

  const newIncident = async (over: object = {}) => {
    n += 1;
    return (
      await scratch.db.incident.create({
        data: {
          code: `${tag}-VV-${n}`,
          name: `${tag} incident ${n}`,
          status: 'TAM_DINH_CHI',
          assignedTeamId: id.A,
          ...over,
        },
      })
    ).id;
  };
  const newCase = async () => {
    n += 1;
    return (
      await scratch.db.case.create({
        data: {
          name: `${tag} case ${n}`,
          assignedTeamId: id.A,
          caseProvenance: 'DIRECT_DISCOVERY',
        },
      })
    ).id;
  };
  const incidentReview = async (incidentId: string) => {
    const row = await scratch.db.incident.findUniqueOrThrow({
      where: { id: incidentId },
    });
    return { reviewed: row.daRaSoatVV, on: dayText(row.ngayRaSoatVV) };
  };
  const caseReview = async (caseId: string) => {
    const row = await scratch.db.case.findUniqueOrThrow({
      where: { id: caseId },
    });
    return { reviewed: row.daRaSoat, on: dayText(row.ngayRaSoat) };
  };

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    otherScratch = await openScratchDatabase(url!);
    const { db } = scratch;
    const role = await db.role.create({ data: { name: `${tag}-officer` } });
    // The read policy asks the right to read the register and the records linked to its entries; the bulk command asks
    // the right to review, of the suspension register only.
    for (const [action, subject] of [
      ['recordReview', 'SuspensionEntry'],
      ['read', 'SuspensionEntry'],
      ['read', 'DiscontinuationEntry'],
      ['read', 'Incident'],
      ['read', 'Case'],
    ]) {
      const permission = await db.permission.upsert({
        where: { action_subject: { action, subject } },
        update: {},
        create: { action, subject },
      });
      await db.rolePermission.create({
        data: { roleId: role.id, permissionId: permission.id },
      });
    }
    for (const who of ['officer', 'readerOfB']) {
      id[who] = (
        await db.user.create({
          data: {
            username: `${tag}-${who}`,
            firstName: who,
            passwordHash: 'x',
            roleId: role.id,
          },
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
    await db.userTeam.createMany({
      data: [
        { userId: id.officer, teamId: id.A },
        { userId: id.officer, teamId: id.B },
        { userId: id.readerOfB, teamId: id.B },
      ],
    });
    const item = async (type: string, code: string, isActive = true) =>
      (
        await db.directory.create({
          data: {
            type,
            code: `${tag}-${code}`,
            name: `${tag} ${code}`,
            isActive,
          },
        })
      ).id;
    id.conclusion = await item(STAY_DIRECTORY_TYPE.REVIEW_CONCLUSION, 'OK');
    id.conclusionOff = await item(
      STAY_DIRECTORY_TYPE.REVIEW_CONCLUSION,
      'OFF',
      false,
    );
    id.otherType = await item(STAY_DIRECTORY_TYPE.FILE_STATUS, 'FS');
    // Holds no right at all: nothing of the register is readable by this person.
    const nothing = await db.role.create({ data: { name: `${tag}-nothing` } });
    id.stranger = (
      await db.user.create({
        data: {
          username: `${tag}-stranger`,
          firstName: 'stranger',
          passwordHash: 'x',
          roleId: nothing.id,
        },
      })
    ).id;
    service = serviceOn(scratch);
    otherService = serviceOn(otherScratch);
  });

  afterAll(async () => {
    const { db } = scratch;
    const mine = { code: { startsWith: tag } };
    const people = [id.officer, id.readerOfB, id.stranger];
    await db.auditLog.deleteMany({ where: { userId: { in: people } } });
    // Review and history rows go with their entry (cascade).
    await db.stayEntry.deleteMany({ where: mine });
    await db.incident.deleteMany({ where: mine });
    await db.case.deleteMany({ where: { name: { startsWith: tag } } });
    await db.directory.deleteMany({ where: mine });
    await db.userTeam.deleteMany({ where: { userId: { in: people } } });
    await db.user.deleteMany({ where: { id: { in: people } } });
    await db.rolePermission.deleteMany({
      where: { role: { name: { startsWith: tag } } },
    });
    await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    await db.team.deleteMany({ where: mine });
    await otherScratch.close();
    await scratch.close();
  });

  describe('recording a review (AC-52, AC-108)', () => {
    it('adds one row dated today with the period "Tháng", and the flag of an overdue entry goes off', async () => {
      const entry = await seeded();
      expect(
        (await service.history({ id: id.officer }, entry.id, NOW)).overdue,
      ).toBe(true);

      const result = await review(entry, { content: '  address checked  ' });

      const rows = await rowsOf(entry.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        period: 'MONTH',
        conclusionId: id.conclusion,
        content: 'address checked',
        correctsReviewId: null,
        createdById: id.officer,
      });
      expect(dayText(rows[0].reviewedOn)).toBe('2026-12-11');
      expect(result.review.id).toBe(rows[0].id);
      expect(dayText(result.lastReviewedOn)).toBe('2026-12-11');
      expect(result.overdue).toBe(false);
      // The entry carries a new stamp, the one the screen sends next.
      const stored = await reload(entry.id);
      expect(result.updatedAt).toEqual(stored.updatedAt);
      expect(stored.updatedAt.getTime()).toBeGreaterThan(
        entry.updatedAt.getTime(),
      );
    });

    it.each(['HALF_YEAR', 'YEAR'] as const)(
      'records the period %s on the row',
      async (period) => {
        const entry = await seeded();
        await review(entry, { period, reviewedOn: '2026-10-05' });
        expect(await rowsOf(entry.id)).toEqual([
          expect.objectContaining({ period, reviewedOn: day('2026-10-05') }),
        ]);
      },
    );

    it('leaves one history row and one audit line, neither with the content', async () => {
      const entry = await seeded();
      const { review: row } = await review(entry, { content: 'secret words' });

      const changes = await scratch.db.stayEntryChange.findMany({
        where: { entryId: entry.id },
      });
      expect(changes).toEqual([
        expect.objectContaining({
          kind: STAY_CHANGE_KIND.REVIEW,
          changedById: id.officer,
          newValue: {
            reviewId: row.id,
            reviewedOn: '2026-12-11',
            period: 'MONTH',
          },
        }),
      ]);
      const audits = await scratch.db.auditLog.findMany({
        where: { subjectId: entry.id },
      });
      expect(audits).toEqual([
        expect.objectContaining({
          action: STAY_AUDIT.ENTRY_REVIEWED,
          subject: 'SuspensionEntry',
          userId: id.officer,
          ipAddress: '10.0.0.9',
          metadata: { code: entry.code, reviewId: row.id },
        }),
      ]);
      expect(JSON.stringify([changes, audits])).not.toContain('secret');
    });

    it.each<[string, string, string]>([
      ['tomorrow', '2026-12-12', STAY_ERROR.REVIEW_DATE_IN_FUTURE],
      [
        'the day before the decision',
        '2026-05-31',
        STAY_ERROR.REVIEW_DATE_BEFORE_DECISION,
      ],
    ])(
      'refuses a review dated %s, and writes nothing',
      async (_when, reviewedOn, code) => {
        const entry = await seeded();
        const refused = await refusal(review(entry, { reviewedOn }));
        expect([refused.status, refused.code]).toEqual([400, code]);
        expect(refused.details[0].field).toBe('reviewedOn');
        expect(await rowsOf(entry.id)).toEqual([]);
        expect((await reload(entry.id)).updatedAt).toEqual(entry.updatedAt);
      },
    );

    it('accepts the day of the decision itself, and "today" turns at midnight in Việt Nam', async () => {
      const entry = await seeded();
      await review(entry, { reviewedOn: '2026-06-01' });
      // 17:30 UTC on 11/12 is already 12/12 in Việt Nam.
      await service.record(
        actor(),
        teamA(),
        entry.id,
        {
          expectedUpdatedAt: (await reload(entry.id)).updatedAt,
          conclusionId: id.conclusion,
          reviewedOn: '2026-12-12',
        },
        new Date('2026-12-11T17:30:00.000Z'),
      );
      expect(
        (await rowsOf(entry.id)).map((r) => dayText(r.reviewedOn)),
      ).toEqual(['2026-06-01', '2026-12-12']);
    });

    it('asks for the conclusion', async () => {
      const entry = await seeded();
      expect(await refusal(review(entry, { conclusionId: '  ' }))).toEqual({
        status: 400,
        code: STAY_ERROR.REQUIRED_FIELD_MISSING,
        details: [{ field: 'conclusionId' }],
      });
      expect(await rowsOf(entry.id)).toEqual([]);
    });

    it.each(['unknown', 'conclusionOff', 'otherType'])(
      'refuses a conclusion that is not a switched-on review conclusion (%s)',
      async (which) => {
        const entry = await seeded();
        const conclusionId = id[which] ?? `${tag}-nothing`;
        expect(await refusal(review(entry, { conclusionId }))).toEqual({
          status: 400,
          code: STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN,
          details: [{ field: 'conclusionId' }],
        });
        expect(await rowsOf(entry.id)).toEqual([]);
      },
    );
  });

  describe('which entry takes a review', () => {
    it.each([
      'RESTORED',
      'EXPIRED',
      'MOVED_TO_DISCONTINUATION',
      'MERGED',
      'RECONCILED',
    ] as const)(
      'an ended entry (%s) takes no review and no correction (AC-40)',
      async (status) => {
        const entry = await seeded();
        const { review: row } = await review(entry);
        await scratch.db.stayEntry.update({
          where: { id: entry.id },
          data: { status },
        });
        const expected = {
          status: 409,
          code: STAY_ERROR.REVIEW_ENTRY_ENDED,
          details: [{ status }],
        };
        expect(await refusal(review(entry))).toEqual(expected);
        expect(await refusal(correct(entry, row.id))).toEqual(expected);
        expect(await rowsOf(entry.id)).toHaveLength(1);
      },
    );

    it('is "not found" outside the reach of the person, though they may read it', async () => {
      const entry = await seeded();
      for (const command of [
        review(entry, {}, teamB()),
        correct(entry, 'any', 'x', teamB()),
      ]) {
        const refused = await refusal(command);
        expect([refused.status, refused.code]).toEqual([
          404,
          STAY_ERROR.ENTRY_NOT_FOUND,
        ]);
      }
      expect(await rowsOf(entry.id)).toEqual([]);
    });

    it('is "not found" for an entry that does not exist, or one the person cannot read', async () => {
      const entry = await seeded();
      const missing = await refusal(
        service.record(
          actor(),
          null,
          `${tag}-missing`,
          { expectedUpdatedAt: NOW, conclusionId: id.conclusion },
          NOW,
        ),
      );
      const unread = await refusal(
        service.history({ id: id.readerOfB }, entry.id, NOW),
      );
      const unknown = await refusal(
        service.history({ id: id.officer }, `${tag}-missing`, NOW),
      );
      for (const refused of [missing, unread, unknown])
        expect(refused.code).toBe(STAY_ERROR.ENTRY_NOT_FOUND);
    });

    it('measures the reach of recording a review by its own permission, not by the reach of editing', async () => {
      const teamTree = {
        ...NOTHING,
        tree: { teamIds: [id.A], userIds: [], includeUnassigned: false },
      };
      const subjects = Object.fromEntries(
        RECORD_SUBJECTS.map((s) => [s, { read: NOTHING, write: NOTHING }]),
      ) as PreciseScopes['subjects'];
      subjects.SuspensionEntry = {
        read: teamTree,
        write: teamTree,
        actions: { recordReview: NOTHING },
      };
      const editsOnly: DataScope = {
        ...teamA(),
        precise: { userId: id.officer, subjects },
      };
      const entry = await seeded();
      const refused = await refusal(review(entry, {}, editsOnly));
      expect(refused.code).toBe(STAY_ERROR.ENTRY_NOT_FOUND);
      expect(await rowsOf(entry.id)).toEqual([]);
    });
  });

  describe('the stamp the person saw (BR-20)', () => {
    it('refuses a stale stamp with the one stored, and writes nothing', async () => {
      const entry = await seeded();
      await review(entry);
      const stored = await reload(entry.id);
      const refused = await refusal(
        review(entry, { expectedUpdatedAt: entry.updatedAt }),
      );
      expect(refused).toEqual({
        status: 409,
        code: STAY_ERROR.ENTRY_CHANGED,
        details: [{ updatedAt: stored.updatedAt.toISOString() }],
      });
      expect(await rowsOf(entry.id)).toHaveLength(1);
    });

    it('a save sent twice at the same moment adds one row', async () => {
      const entry = await seeded();
      const input = {
        expectedUpdatedAt: entry.updatedAt,
        conclusionId: id.conclusion,
      };
      const results = await Promise.allSettled(
        [service, otherService].map((s) =>
          s.record(actor(), teamA(), entry.id, input, NOW),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      expect(await rowsOf(entry.id)).toHaveLength(1);
    });
  });

  describe('correcting a row (AC-52, BR-13)', () => {
    it('adds a row naming the wrong one; neither counts, and the flag comes back', async () => {
      const entry = await seeded();
      const right = await review(entry, { reviewedOn: '2026-09-10' });
      const wrong = await review(entry, {
        reviewedOn: '2026-12-05',
        period: 'YEAR',
      });
      expect(wrong.overdue).toBe(false);
      const before = await rowsOf(entry.id);

      const result = await correct(entry, wrong.review.id, 'not reviewed yet');

      const rows = await rowsOf(entry.id);
      expect(rows.slice(0, 2)).toEqual(before);
      expect(rows[2]).toMatchObject({
        correctsReviewId: wrong.review.id,
        content: 'not reviewed yet',
        conclusionId: null,
        period: 'YEAR',
        createdById: id.officer,
      });
      expect(dayText(rows[2].reviewedOn)).toBe('2026-12-11');
      expect(dayText(result.lastReviewedOn)).toBe('2026-09-10');
      expect(result.overdue).toBe(true);

      const history = await service.history({ id: id.officer }, entry.id, NOW);
      expect(dayText(history.lastReviewedOn)).toBe('2026-09-10');
      expect(history.overdue).toBe(true);
      expect(
        history.items.map((r) => [r.id, r.corrected, r.correctsReviewId]),
      ).toEqual([
        [rows[2].id, false, wrong.review.id],
        [wrong.review.id, true, null],
        [right.review.id, false, null],
      ]);
      expect(history.items[2].conclusion).toEqual({
        id: id.conclusion,
        name: `${tag} OK`,
      });
      expect(history.items[2].createdBy).toMatchObject({
        id: id.officer,
        firstName: 'officer',
      });

      const changes = await scratch.db.stayEntryChange.findMany({
        where: { entryId: entry.id, kind: STAY_CHANGE_KIND.REVIEW_CORRECTION },
      });
      expect(changes.map((c) => c.newValue)).toEqual([
        {
          reviewId: rows[2].id,
          reviewedOn: '2026-12-11',
          period: 'YEAR',
          correctsReviewId: wrong.review.id,
        },
      ]);
      expect(
        await scratch.db.auditLog.count({
          where: {
            subjectId: entry.id,
            action: STAY_AUDIT.ENTRY_REVIEW_CORRECTED,
          },
        }),
      ).toBe(1);
    });

    it('refuses a second correction, a correction of a correction, and a row of another entry', async () => {
      const entry = await seeded();
      const other = await seeded();
      const mine = await review(entry);
      const theirs = await review(other);
      const fix = await correct(entry, mine.review.id);

      for (const rowId of [mine.review.id, fix.review.id]) {
        expect((await refusal(correct(entry, rowId))).code).toBe(
          STAY_ERROR.REVIEW_NOT_CORRECTABLE,
        );
      }
      expect((await refusal(correct(entry, theirs.review.id))).code).toBe(
        STAY_ERROR.REVIEW_NOT_FOUND,
      );
      expect(await rowsOf(entry.id)).toHaveLength(2);
    });

    it('asks for what is right: a correction without content is refused', async () => {
      const entry = await seeded();
      const { review: row } = await review(entry);
      expect(await refusal(correct(entry, row.id, null))).toEqual({
        status: 400,
        code: STAY_ERROR.REQUIRED_FIELD_MISSING,
        details: [{ field: 'content' }],
      });
      expect(await rowsOf(entry.id)).toHaveLength(1);
    });
  });

  describe('the review columns of the linked record (BR-21)', () => {
    it.each(['INCIDENT', 'CASE'] as const)(
      'follow the latest review that counts (%s)',
      async (recordKind) => {
        const recordId =
          recordKind === 'INCIDENT' ? await newIncident() : await newCase();
        const read = () =>
          recordKind === 'INCIDENT'
            ? incidentReview(recordId)
            : caseReview(recordId);
        const entry = await seeded({
          recordKind,
          ...(recordKind === 'INCIDENT'
            ? { incidentId: recordId }
            : { caseId: recordId }),
        });

        const later = await review(entry, { reviewedOn: '2026-11-20' });
        expect(await read()).toEqual({ reviewed: true, on: '2026-11-20' });
        // A review typed late, of an earlier day, does not move the date back.
        const earlier = await review(entry, { reviewedOn: '2026-09-10' });
        expect(await read()).toEqual({ reviewed: true, on: '2026-11-20' });
        await correct(entry, later.review.id);
        expect(await read()).toEqual({ reviewed: true, on: '2026-09-10' });
        await correct(entry, earlier.review.id);
        expect(await read()).toEqual({ reviewed: false, on: null });
      },
    );

    it('keep a date the register did not write when the last review is corrected', async () => {
      const incidentId = await newIncident();
      const entry = await seeded({ incidentId });
      const { review: row } = await review(entry, {
        reviewedOn: '2026-11-20',
      });
      await scratch.db.incident.update({
        where: { id: incidentId },
        data: { ngayRaSoatVV: day('2026-07-07') },
      });
      await correct(entry, row.id);
      expect(await incidentReview(incidentId)).toEqual({
        reviewed: true,
        on: '2026-07-07',
      });
    });

    it('are not written by the discontinuation register, which has no overdue flag either', async () => {
      const caseId = await newCase();
      const entry = await seeded({
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
        caseId,
      });
      const result = await review(entry);
      expect(result.overdue).toBe(false);
      expect(await rowsOf(entry.id)).toHaveLength(1);
      expect(await caseReview(caseId)).toEqual({ reviewed: false, on: null });
    });
  });

  /**
   * "Ghi nhận rà soát" of several rows (AC-53, SPEC: "12 bản ghi trong đó 2 không hợp lệ -> 10 dòng rà soát, 2 lý do"):
   * each row its own command; the rows that cannot take it come back with the code of why, the others are not stopped.
   */
  describe('one review for several rows at once (AC-53)', () => {
    const stampsOf = async (entries: StayEntry[]) =>
      Promise.all(
        entries.map(async (entry) => ({
          id: entry.id,
          expectedUpdatedAt: (await reload(entry.id)).updatedAt,
        })),
      );
    const many = async (
      entries: StayEntry[],
      over: Partial<Omit<StayBulkReviewInput, 'items'>> = {},
      scope: DataScope | null = teamA(),
      withService: StayReviewService = service,
    ) =>
      withService.recordMany(
        actor(),
        scope,
        {
          items: await stampsOf(entries),
          conclusionId: id.conclusion,
          ...over,
        },
        NOW,
      );
    const entriesOf = async (count: number) =>
      Promise.all(Array.from({ length: count }, () => seeded()));

    it('12 rows of which 2 are invalid: 10 review rows are written and the 2 are told with their reasons', async () => {
      const entries = await entriesOf(12);
      const restored = entries[3];
      await scratch.db.stayEntry.update({
        where: { id: restored.id },
        data: { status: 'RESTORED' },
      });
      // Decided after the day of the review: a review cannot come before its own decision (AC-52).
      const decidedLater = entries[8];
      await scratch.db.stayEntry.update({
        where: { id: decidedLater.id },
        data: { decisionDate: day('2026-12-10') },
      });

      const result = await many(entries, { reviewedOn: '2026-12-05' });

      expect(result.reviewed.map((row) => row.id).sort()).toEqual(
        entries
          .filter((entry) => entry !== restored && entry !== decidedLater)
          .map((entry) => entry.id)
          .sort(),
      );
      expect(
        result.refused.map(({ id: refusedId, code }) => ({
          id: refusedId,
          code,
        })),
      ).toEqual([
        { id: restored.id, code: STAY_ERROR.REVIEW_ENTRY_ENDED },
        { id: decidedLater.id, code: STAY_ERROR.REVIEW_DATE_BEFORE_DECISION },
      ]);
      for (const entry of entries) {
        const rows = await rowsOf(entry.id);
        const written = entry !== restored && entry !== decidedLater;
        expect(rows).toHaveLength(written ? 1 : 0);
        if (written)
          expect(rows[0]).toMatchObject({
            period: 'MONTH',
            conclusionId: id.conclusion,
            createdById: id.officer,
          });
      }
    });

    it('answers for each row done: its code, the new row, its new stamp, the latest review and the flag', async () => {
      const [entry] = await entriesOf(1);
      const result = await many([entry], { period: 'HALF_YEAR' });
      const rows = await rowsOf(entry.id);
      expect(result.reviewed).toEqual([
        {
          id: entry.id,
          code: entry.code,
          reviewId: rows[0].id,
          updatedAt: (await reload(entry.id)).updatedAt,
          lastReviewedOn: day('2026-12-11'),
          overdue: false,
        },
      ]);
      expect(rows[0].period).toBe('HALF_YEAR');
    });

    it('each row is its own command: its own history row and its own audit line, without content (BR-24)', async () => {
      const entries = await entriesOf(3);
      await many(entries, { content: 'private words' });
      for (const entry of entries) {
        const changes = await scratch.db.stayEntryChange.findMany({
          where: { entryId: entry.id, kind: STAY_CHANGE_KIND.REVIEW },
        });
        expect(changes).toHaveLength(1);
        const audits = await scratch.db.auditLog.findMany({
          where: {
            subjectId: entry.id,
            action: STAY_AUDIT.ENTRY_REVIEWED,
          },
        });
        expect(audits).toHaveLength(1);
        expect(JSON.stringify(audits[0].metadata)).not.toContain(
          'private words',
        );
      }
    });

    it('the record linked to a row follows its review like a single review does (BR-21)', async () => {
      const incidentId = await newIncident();
      const linked = await seeded({ incidentId, everLinked: true });
      await many([linked]);
      expect(await incidentReview(incidentId)).toEqual({
        reviewed: true,
        on: '2026-12-11',
      });
    });

    it('a row outside the reach of the person is "not found" and the others go on; nothing is written for it', async () => {
      const mine = await seeded();
      const theirs = await seeded({ assignedTeamId: id.B });
      const result = await many([mine, theirs], {}, teamA());
      expect(result.reviewed.map((row) => row.id)).toEqual([mine.id]);
      expect(result.refused).toEqual([
        { id: theirs.id, code: STAY_ERROR.ENTRY_NOT_FOUND, details: [] },
      ]);
      expect(await rowsOf(theirs.id)).toHaveLength(0);
    });

    it('a row nobody may read is told exactly like a row that is not there', async () => {
      const [mine] = await entriesOf(1);
      const result = await service.recordMany(
        { ...actor(), id: id.stranger },
        null,
        {
          items: [
            ...(await stampsOf([mine])),
            { id: 'no-such-entry', expectedUpdatedAt: NOW },
          ],
          conclusionId: id.conclusion,
        },
        NOW,
      );
      expect(result.reviewed).toEqual([]);
      expect(result.refused.map((row) => row.code)).toEqual([
        STAY_ERROR.ENTRY_NOT_FOUND,
        STAY_ERROR.ENTRY_NOT_FOUND,
      ]);
    });

    it('a stale stamp refuses that row only (BR-20)', async () => {
      const [fresh, stale] = await entriesOf(2);
      const items = await stampsOf([fresh, stale]);
      items[1].expectedUpdatedAt = new Date(
        (await reload(stale.id)).updatedAt.getTime() - 60_000,
      );
      const result = await service.recordMany(
        actor(),
        teamA(),
        { items, conclusionId: id.conclusion },
        NOW,
      );
      expect(result.reviewed.map((row) => row.id)).toEqual([fresh.id]);
      expect(result.refused.map((row) => row.code)).toEqual([
        STAY_ERROR.ENTRY_CHANGED,
      ]);
      expect(await rowsOf(stale.id)).toHaveLength(0);
    });

    it('the right to review is asked for the register of each row: the discontinuation register has none here', async () => {
      const suspended = await seeded();
      const caseId = await newCase();
      const discontinued = await seeded({
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
        caseId,
      });
      const result = await many([suspended, discontinued]);
      expect(result.reviewed.map((row) => row.id)).toEqual([suspended.id]);
      expect(result.refused).toEqual([
        { id: discontinued.id, code: STAY_ERROR.BULK_FORBIDDEN, details: [] },
      ]);
      expect(await rowsOf(discontinued.id)).toHaveLength(0);
    });

    it('an id named twice is reviewed once', async () => {
      const [entry] = await entriesOf(1);
      const items = await stampsOf([entry]);
      const result = await service.recordMany(
        actor(),
        teamA(),
        { items: [...items, ...items], conclusionId: id.conclusion },
        NOW,
      );
      expect(result.reviewed).toHaveLength(1);
      expect(result.refused).toEqual([]);
      expect(await rowsOf(entry.id)).toHaveLength(1);
    });

    it('what is wrong with the review itself refuses the whole request before any row is written', async () => {
      const entries = await entriesOf(2);
      const refused = async (over: Partial<StayBulkReviewInput>) => {
        const code = (
          await refusal(
            many(entries, over as Partial<Omit<StayBulkReviewInput, 'items'>>),
          )
        ).code;
        for (const entry of entries)
          expect(await rowsOf(entry.id)).toHaveLength(0);
        return code;
      };
      expect(await refused({ conclusionId: null })).toBe(
        STAY_ERROR.REQUIRED_FIELD_MISSING,
      );
      expect(await refused({ conclusionId: id.conclusionOff })).toBe(
        STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN,
      );
      expect(await refused({ conclusionId: id.otherType })).toBe(
        STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN,
      );
      expect(await refused({ reviewedOn: '2026-12-12' })).toBe(
        STAY_ERROR.REVIEW_DATE_IN_FUTURE,
      );
    });

    it('a failure the register does not name is told as such for that row, the others go on', async () => {
      const [first, broken, last] = await entriesOf(3);
      const audit = new AuditService(scratch.db as never);
      class Flaky extends StayReviewService {
        override record(...args: Parameters<StayReviewService['record']>) {
          if (args[2] === broken.id)
            return Promise.reject(new Error('disk on fire'));
          return super.record(...args);
        }
      }
      const flaky = new Flaky(
        scratch.db as never,
        audit,
        new StayLimitationService(audit),
      );
      const result = await many([first, broken, last], {}, teamA(), flaky);
      expect(result.reviewed.map((row) => row.id)).toEqual([first.id, last.id]);
      expect(result.refused).toEqual([
        { id: broken.id, code: STAY_ERROR.BULK_ITEM_FAILED, details: [] },
      ]);
    });
  });

  describe('the body of the bulk route', () => {
    const errorsOf = async (body: object) =>
      (
        await validate(plainToInstance(BulkCreateStayReviewDto, body), {
          whitelist: true,
          forbidNonWhitelisted: true,
        })
      ).map((e) => e.property);
    const item = { id: 'e1', expectedUpdatedAt: NOW.toISOString() };

    it('takes the rows with their stamps and the review', async () => {
      expect(
        await errorsOf({
          items: [item],
          reviewedOn: '2026-12-11',
          period: 'YEAR',
          conclusionId: 'c',
          content: 'x',
        }),
      ).toEqual([]);
    });

    it.each<[string, object]>([
      ['items', {}],
      ['items', { items: [] }],
      ['items', { items: Array.from({ length: 101 }, () => item) }],
      ['items', { items: [{ id: 'e1' }] }],
      ['period', { items: [item], period: 'WEEK' }],
      ['reviewedOn', { items: [item], reviewedOn: '11/12/2026' }],
    ])('refuses a wrong %s', async (property, body) => {
      expect(await errorsOf(body)).toEqual([property]);
    });
  });

  describe('the body of the two routes', () => {
    const errorsOf = async (dto: new () => object, body: object) =>
      (
        await validate(plainToInstance(dto, body), {
          whitelist: true,
          forbidNonWhitelisted: true,
        })
      ).map((e) => e.property);

    it('takes a review with its stamp', async () => {
      expect(
        await errorsOf(CreateStayReviewDto, {
          expectedUpdatedAt: NOW.toISOString(),
          reviewedOn: '2026-12-11',
          period: 'HALF_YEAR',
          conclusionId: 'c',
          content: 'x',
        }),
      ).toEqual([]);
    });

    it.each<[string, object]>([
      ['expectedUpdatedAt', {}],
      ['reviewedOn', { reviewedOn: '2026-02-30' }],
      ['reviewedOn', { reviewedOn: '2026-12-11T00:00:00Z' }],
      ['period', { period: 'WEEK' }],
      ['content', { content: 'x'.repeat(5001) }],
      ['correctsReviewId', { correctsReviewId: 'r' }],
    ])('refuses a wrong %s', async (property, body) => {
      const stamp =
        property === 'expectedUpdatedAt'
          ? {}
          : { expectedUpdatedAt: NOW.toISOString() };
      expect(
        await errorsOf(CreateStayReviewDto, { ...stamp, ...body }),
      ).toEqual([property]);
    });

    it('a correction takes the content and the stamp only: it has no date of its own', async () => {
      expect(
        await errorsOf(CorrectStayReviewDto, {
          expectedUpdatedAt: NOW.toISOString(),
          content: 'x',
          reviewedOn: '2026-12-11',
        }),
      ).toEqual(['reviewedOn']);
    });
  });
});
