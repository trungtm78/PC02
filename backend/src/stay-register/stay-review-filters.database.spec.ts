import { randomUUID } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type {
  Prisma,
  PrismaClient,
  StayEntryStatus,
  StayReviewPeriod,
} from '@prisma/client';
import { AuthzService } from '../authz/authz.service';
import { AuthzScopeService } from '../authz/authz-scope.service';
import { setEnforcement } from '../authz/enforcement';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import type { PrismaService } from '../prisma/prisma.service';
import { ListStayEntriesQueryDto } from './dto/list-stay-entries.dto';
import { todayInVietnam } from './alert-level';
import { isReviewOverdue } from './stay-review.rules';
import {
  StayEntryQueryService,
  type StayListQuery,
} from './stay-entry-query.service';

/**
 * The review filters of the suspension register list and the card "Quá kỳ rà soát" (SPEC BR-13, AC-04, AC-06, AC-54,
 * AC-108; Task 77), on PostgreSQL.
 *
 * Expected values come from the SPEC, not from running the code. An ACTIVE entry is overdue when today is AFTER
 * (the date of the latest review that counts, else the decision date, else the day it was created) plus the review
 * period in months: the day the period ends is not overdue yet. A review that was corrected, and the row that corrects
 * it, count for nothing (the HANDOFF of Task 75: not "the latest date" but "the latest valid row").
 *
 * Today is 15/01/2027 23:59 in Viet Nam. With a period of 1 month the last overdue anchor day is 14/12/2026 (a review of
 * 14/12 ran until 14/01; one of 15/12 runs until 15/01, today, so it is not overdue yet).
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const NOW = new Date('2027-01-15T16:59:00.000Z'); // 23:59 on 15/01/2027, Viet Nam
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('the review filters of the list query (DTO)', () => {
  const check = async (query: Record<string, unknown>) =>
    validate(
      plainToInstance(ListStayEntriesQueryDto, {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        ...query,
      }),
    );

  it('"quá kỳ rà soát" takes true or false, and a list of periods takes the known ones', async () => {
    expect(
      await check({ reviewOverdue: 'true', lastReviewPeriod: 'MONTH' }),
    ).toEqual([]);
    expect(
      await check({
        reviewOverdue: 'false',
        lastReviewPeriod: ['HALF_YEAR', 'YEAR'],
      }),
    ).toEqual([]);
  });

  it('a value that is neither is a 400, never an ignored filter', async () => {
    expect((await check({ reviewOverdue: 'maybe' })).length).toBeGreaterThan(0);
    expect(
      (await check({ lastReviewPeriod: ['DECADE'] })).length,
    ).toBeGreaterThan(0);
  });
});

run('the review filters and the card, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let db: PrismaClient;
  let authz: AuthzService;
  let scopes: AuthzScopeService;
  let service: StayEntryQueryService;
  const tag = `srf-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const entryId: Record<string, string> = {};
  let storedPeriod: string | null = null;
  let n = 0;

  const prisma = () => db as unknown as PrismaService;

  /** An ACTIVE entry of the suspension register that nobody reads but the suite's reader. */
  const entry = async (
    name: string,
    over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
    reviews: {
      key: string;
      on: string;
      period?: StayReviewPeriod;
      corrects?: string;
      createdAt?: string;
    }[] = [],
  ) => {
    n += 1;
    const row = await db.stayEntry.create({
      data: {
        code: `${tag}-${n}`,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        source: 'MANUAL',
        status: 'ACTIVE' as StayEntryStatus,
        assignedTeamId: id.T,
        note: `${tag} ${name}`,
        decisionDate: day('2026-01-01'),
        ...over,
      },
    });
    entryId[name] = row.id;
    const created: Record<string, string> = {};
    for (const review of reviews) {
      const written = await db.stayEntryReview.create({
        data: {
          entryId: row.id,
          reviewedOn: day(review.on),
          period: review.period ?? 'MONTH',
          createdById: id.reader,
          correctsReviewId: review.corrects ? created[review.corrects] : null,
          ...(review.createdAt && { createdAt: new Date(review.createdAt) }),
        },
      });
      created[review.key] = written.id;
    }
    return row.id;
  };

  const setReviewPeriod = async (months: number) => {
    await db.systemSetting.upsert({
      where: { key: SETTINGS_KEY.KY_RA_SOAT_THANG },
      update: { value: String(months) },
      create: {
        key: SETTINGS_KEY.KY_RA_SOAT_THANG,
        value: String(months),
        label: 'Review period',
      },
    });
  };

  const query = (over: Partial<StayListQuery> = {}): StayListQuery => ({
    register: 'SUSPENSION',
    recordKind: 'INCIDENT',
    tk: [`ghiChu~${tag}`],
    ...over,
  });
  /** The suite's entries the list shows for `over`, by name. */
  const listed = async (over: Partial<StayListQuery> = {}, who = 'reader') => {
    const page = await service.list({ id: id[who] }, query(over), NOW);
    return page.items
      .map((item) => item.note?.replace(`${tag} `, '') ?? '')
      .sort();
  };
  const names = (...list: string[]) => [...list].sort();

  /** The names of the fixtures that are overdue with a period of 1 month, read off the SPEC rule (see the header). */
  const OVERDUE_1_MONTH = names(
    'review-old',
    'corrected-latest',
    'only-corrected-old-decision',
    'no-review-decision-old',
    'no-review-no-decision-old',
  );
  const NOT_OVERDUE_1_MONTH = names(
    'review-edge',
    'two-reviews-latest-new',
    'same-day',
    'only-corrected-recent-decision',
    'no-review-decision-edge',
    'no-review-no-decision-edge',
  );

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    db = scratch.db;
    await installTriggerSection(
      scratch.pg,
      '20261114100000_authz_foundation',
      'authz_bump',
    );
    const permission = async (action: string, subject: string) =>
      (
        await db.permission.upsert({
          where: { action_subject: { action, subject } },
          update: {},
          create: { action, subject },
        })
      ).id;
    id.role = (await db.role.create({ data: { name: `${tag}-role` } })).id;
    for (const name of ['reader', 'masked']) {
      id[name] = (
        await db.user.create({
          data: {
            username: `${tag}-${name}`,
            passwordHash: 'x',
            roleId: id.role,
            isActive: true,
          },
        })
      ).id;
    }
    id.T = (
      await db.team.create({ data: { code: `${tag}-T`, name: `${tag} T` } })
    ).id;
    for (const [action, subject] of [
      ['read', 'SuspensionEntry'],
      ['read', 'Case'],
      ['read', 'Incident'],
    ] as const) {
      for (const who of ['reader', 'masked']) {
        await db.userPermissionOverride.create({
          data: {
            userId: id[who],
            permissionId: await permission(action, subject),
            effect: 'GRANT',
            reach: 'ALL',
            reason: `${tag} spec`,
          },
        });
      }
    }
    AuthzService.enforceAvailable = true;
    // Permissions by team ENFORCED without writing the mode row, which the whole database shares and other suites read:
    // the real client, except that the mode row says ENFORCE (as `stay-permission-matrix.database.spec.ts` does).
    const enforced = new Proxy(db, {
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
    authz = new AuthzService(enforced as never);
    scopes = new AuthzScopeService(authz);
    await authz.refresh();
    scopes.onApplicationBootstrap();

    storedPeriod =
      (
        await db.systemSetting.findUnique({
          where: { key: SETTINGS_KEY.KY_RA_SOAT_THANG },
        })
      )?.value ?? null;
    service = new StayEntryQueryService(prisma());

    // ── Entries with a review ──
    await entry('review-old', {}, [
      { key: 'a', on: '2026-12-10', period: 'HALF_YEAR' },
    ]);
    await entry('review-edge', {}, [
      { key: 'a', on: '2026-12-15', period: 'MONTH' },
    ]);
    // An old review and a newer one: the latest counts.
    await entry('two-reviews-latest-new', {}, [
      { key: 'a', on: '2026-10-01', period: 'MONTH' },
      { key: 'b', on: '2026-12-20', period: 'YEAR' },
    ]);
    // The newest review was corrected: the row that corrects it counts for nothing either, so the older one is the latest.
    await entry('corrected-latest', {}, [
      { key: 'old', on: '2026-10-01', period: 'MONTH' },
      { key: 'wrong', on: '2026-12-20', period: 'YEAR' },
      { key: 'fix', on: '2026-12-30', period: 'YEAR', corrects: 'wrong' },
    ]);
    // Every review corrected: no review counts, the decision date is the anchor.
    await entry(
      'only-corrected-old-decision',
      { decisionDate: day('2026-06-01') },
      [
        { key: 'wrong', on: '2026-12-20' },
        { key: 'fix', on: '2026-12-21', corrects: 'wrong' },
      ],
    );
    await entry(
      'only-corrected-recent-decision',
      { decisionDate: day('2026-12-31') },
      [
        { key: 'wrong', on: '2026-12-31' },
        { key: 'fix', on: '2027-01-02', corrects: 'wrong' },
      ],
    );
    // ── Entries without a review: the decision date, else the day of creation (Viet Nam day) ──
    await entry('no-review-decision-old', { decisionDate: day('2026-12-14') });
    await entry('no-review-decision-edge', { decisionDate: day('2026-12-15') });
    await entry('no-review-no-decision-old', {
      decisionDate: null,
      createdAt: new Date('2026-12-14T16:59:00.000Z'), // 23:59 on 14/12 in Viet Nam
    });
    await entry('no-review-no-decision-edge', {
      decisionDate: null,
      createdAt: new Date('2026-12-14T17:00:00.000Z'), // 00:00 on 15/12 in Viet Nam
    });
    // Two reviews of the same day: the one written last is the latest.
    await entry('same-day', {}, [
      {
        key: 'a',
        on: '2026-12-20',
        period: 'MONTH',
        createdAt: '2026-12-20T01:00:00.000Z',
      },
      {
        key: 'b',
        on: '2026-12-20',
        period: 'YEAR',
        createdAt: '2026-12-20T02:00:00.000Z',
      },
    ]);
    // An entry that has ended has no flag, however old.
    await entry(
      'ended-old',
      { status: 'RESTORED', decisionDate: day('2025-01-01'), endedAt: NOW },
      [{ key: 'a', on: '2025-02-01' }],
    );
  });

  afterAll(async () => {
    if (!scratch) return;
    if (storedPeriod === null)
      await db.systemSetting.deleteMany({
        where: { key: SETTINGS_KEY.KY_RA_SOAT_THANG },
      });
    else await setReviewPeriod(Number(storedPeriod));
    scopes?.onModuleDestroy();
    setEnforcement(null);
    AuthzService.enforceAvailable = false;
    authz?.onModuleDestroy();
    await db.stayEntry.deleteMany({ where: { code: { startsWith: tag } } });
    await db.caseGovernanceGrant.deleteMany({
      where: { case: { name: { startsWith: tag } } },
    });
    await db.case.deleteMany({ where: { name: { startsWith: tag } } });
    await db.caseFieldDefinitionVersion.deleteMany({
      where: { code: { startsWith: tag } },
    });
    await db.userPermissionOverride.deleteMany({
      where: { reason: `${tag} spec` },
    });
    await db.team.deleteMany({ where: { code: { startsWith: tag } } });
    await db.user.deleteMany({ where: { username: { startsWith: tag } } });
    await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    await scratch.close();
  });

  beforeEach(async () => {
    await setReviewPeriod(1);
  });

  describe('"Quá kỳ rà soát" (AC-54, BR-13)', () => {
    it('lists exactly the active entries whose latest valid review, else decision, else creation, is a period ago', async () => {
      expect(await listed({ reviewOverdue: true })).toEqual(OVERDUE_1_MONTH);
    });

    it('"no" lists exactly the others: those that are not overdue, active ones only by default', async () => {
      expect(await listed({ reviewOverdue: false })).toEqual(
        NOT_OVERDUE_1_MONTH,
      );
    });

    it('an entry that has ended is never overdue, and the filter does not bring it back', async () => {
      expect(
        await listed({ reviewOverdue: true, status: ['RESTORED'] }),
      ).toEqual([]);
      expect(
        await listed({ reviewOverdue: false, status: ['RESTORED'] }),
      ).toEqual(['ended-old']);
    });

    it('the settings change the answer: with 3 months only the entries older than three months are overdue', async () => {
      await setReviewPeriod(3);
      expect(await listed({ reviewOverdue: true })).toEqual(
        names('corrected-latest', 'only-corrected-old-decision'),
      );
      await setReviewPeriod(6);
      expect(await listed({ reviewOverdue: true })).toEqual(
        names('only-corrected-old-decision'),
      );
    });

    it('combines with the other filters: ANDed, never replacing them', async () => {
      expect(
        await listed({
          reviewOverdue: true,
          limitationEndsFrom: '2030-01-01',
        }),
      ).toEqual([]);
    });
  });

  describe('"Kỳ của lần rà soát gần nhất" (AC-108)', () => {
    it('keeps the entries whose latest valid review has one of the periods', async () => {
      expect(await listed({ lastReviewPeriod: ['HALF_YEAR'] })).toEqual(
        names('review-old'),
      );
      // The corrected YEAR row and its correction do not count: the MONTH review before them is the latest.
      expect(await listed({ lastReviewPeriod: ['YEAR'] })).toEqual(
        names('two-reviews-latest-new', 'same-day'),
      );
      expect(await listed({ lastReviewPeriod: ['MONTH'] })).toEqual(
        names('review-edge', 'corrected-latest'),
      );
      expect(await listed({ lastReviewPeriod: ['MONTH', 'YEAR'] })).toEqual(
        names(
          'review-edge',
          'corrected-latest',
          'two-reviews-latest-new',
          'same-day',
        ),
      );
    });

    it('an entry never reviewed, or whose every review was corrected, has no period: no value matches it', async () => {
      const every = await listed({
        lastReviewPeriod: ['MONTH', 'HALF_YEAR', 'YEAR'],
      });
      for (const name of [
        'no-review-decision-old',
        'only-corrected-old-decision',
        'only-corrected-recent-decision',
      ])
        expect(every).not.toContain(name);
    });

    it('of two reviews of the same day, the one written last is the latest', async () => {
      expect(await listed({ lastReviewPeriod: ['YEAR'] })).toContain(
        'same-day',
      );
      expect(await listed({ lastReviewPeriod: ['MONTH'] })).not.toContain(
        'same-day',
      );
    });
  });

  describe('the card (AC-04)', () => {
    const card = async (who = 'reader') =>
      (await service.listStats({ id: id[who] }, query(), NOW)).cards.find(
        (c) => c.key === 'reviewOverdue',
      )!;

    it('carries its filter, and its number is the number of rows the list shows when it is clicked', async () => {
      const served = await card();
      expect(served.filter).toEqual({ reviewOverdue: true });
      expect(served.count).toBe(OVERDUE_1_MONTH.length);
      expect(await listed({ ...served.filter })).toHaveLength(served.count);
    });

    it('follows the settings: the number changes with the period, and still equals the rows', async () => {
      await setReviewPeriod(3);
      const served = await card();
      expect(served.count).toBe(2);
      expect(await listed({ ...served.filter })).toHaveLength(2);
    });

    it('a card replaces the review filter as it replaces the others: the other cards ignore "quá kỳ" in the list query', async () => {
      const stats = await service.listStats(
        { id: id.reader },
        query({ reviewOverdue: true }),
        NOW,
      );
      const active = stats.cards.find((c) => c.key === 'active')!;
      expect(active.count).toBe(
        OVERDUE_1_MONTH.length + NOT_OVERDUE_1_MONTH.length,
      );
    });
  });

  describe('what a reader may not see of a case is not counted by the filter (BR-18)', () => {
    // A case whose decision date `masked` may not read and `reader` may: the same two readers as everywhere above.
    beforeAll(async () => {
      const definition = await db.caseFieldDefinitionVersion.create({
        data: {
          code: `${tag}-def`,
          status: 'PUBLISHED',
          publishedAt: new Date(),
          authorId: id.reader,
          contentHash: `${tag}-def`,
          definition: {
            fields: [],
            fieldPolicies: [
              { key: 'ngayTamDinhChi', sensitivity: 'RESTRICTED' },
            ],
          },
        },
      });
      // One case per entry (a case has one entry in a register); all of them hide the decision date.
      const hidingCase = async (name: string) => {
        const hiding = await db.case.create({
          data: {
            name: `${tag} case hiding the decision date (${name})`,
            assignedTeamId: id.T,
            createdById: id.reader,
            investigatorId: id.reader,
            caseProvenance: 'DIRECT_DISCOVERY',
            fieldDefinitionVersionId: definition.id,
          },
        });
        await db.caseGovernanceGrant.create({
          data: {
            caseId: hiding.id,
            granteeId: id.reader,
            capabilities: ['read_sensitive'],
            startsAt: new Date('2020-01-01T00:00:00.000Z'),
            createdById: id.reader,
          },
        });
        return {
          recordKind: 'CASE',
          caseId: hiding.id,
          everLinked: true,
          decisionDate: day('2026-06-01'),
        } as const;
      };
      await entry('hidden-old', await hidingCase('hidden-old'));
      // Reviewed: the latest review, not the hidden decision date, is the anchor.
      await entry(
        'hidden-reviewed-old',
        await hidingCase('hidden-reviewed-old'),
        [{ key: 'a', on: '2026-12-10', period: 'HALF_YEAR' }],
      );
      await entry(
        'hidden-reviewed-recent',
        await hidingCase('hidden-reviewed-recent'),
        [{ key: 'a', on: '2026-12-20', period: 'MONTH' }],
      );
    });

    const asked = (reviewOverdue: boolean, who: string) =>
      listed({ recordKind: 'CASE', reviewOverdue }, who);

    it('an entry whose case hides the decision date is overdue for neither answer, for the person who may not read it', async () => {
      // The person who may read the date is told: it is overdue.
      expect(await asked(true, 'reader')).toContain('hidden-old');
      // The person who may not read it gets neither answer: either would tell the date.
      expect(await asked(true, 'masked')).not.toContain('hidden-old');
      expect(await asked(false, 'masked')).not.toContain('hidden-old');
    });

    it('an entry with a review is in one answer or the other whatever the case hides: the filter says what the row flag says', async () => {
      // The flag of the row for a reviewed entry is `isReviewOverdue` on the date of its latest review, which is not
      // hidden (SPEC BR-13): 10/12 + 1 month is past, 20/12 + 1 month is not.
      const flag = (reviewedOn: string) =>
        isReviewOverdue(
          {
            register: 'SUSPENSION',
            status: 'ACTIVE',
            decisionDate: day('2026-06-01'),
            createdAt: day('2026-06-01'),
          },
          day(reviewedOn),
          1,
          todayInVietnam(NOW),
        );
      expect(flag('2026-12-10')).toBe(true);
      expect(flag('2026-12-20')).toBe(false);
      for (const who of ['reader', 'masked']) {
        expect(await asked(true, who)).toContain('hidden-reviewed-old');
        expect(await asked(true, who)).not.toContain('hidden-reviewed-recent');
        expect(await asked(false, who)).toContain('hidden-reviewed-recent');
        expect(await asked(false, who)).not.toContain('hidden-reviewed-old');
      }
    });
  });

  describe('the ids of the period filter are a bounded list asked once (BR-13)', () => {
    it('one query per kind answers every card of a stats call, and it is cut to the register and the kind asked', async () => {
      const raw = jest.spyOn(db, '$queryRaw');
      try {
        await service.listStats(
          { id: id.reader },
          query({ lastReviewPeriod: ['MONTH', 'HALF_YEAR', 'YEAR'] }),
          NOW,
        );
        const ofReviews = raw.mock.calls.flatMap((call, at) =>
          String((call[0] as { strings?: string[] }).strings).includes(
            'stay_entry_reviews',
          )
            ? [at]
            : [],
        );
        // One per kind of record the cards count (INCIDENT and CASE), not one per card.
        expect(ofReviews).toHaveLength(2);
        const ids = (
          (await raw.mock.results[ofReviews[0]].value) as { entryId: string }[]
        ).map((row) => row.entryId);
        // The suite's INCIDENT entries with a review are in; the reviewed entries of the other kind (CASE) are not.
        expect(ids).toContain(entryId['review-old']);
        expect(ids).not.toContain(entryId['hidden-reviewed-old']);
      } finally {
        raw.mockRestore();
      }
    });
  });
});
