import { randomUUID } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import type { Prisma, StayEntry, StayEntryStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { StayEntryQueryService } from './stay-entry-query.service';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';
import { StayLifecycleService } from './stay-lifecycle.service';

/**
 * Archiving an ended entry and taking it out of the archive (SPEC L11, BR-19, BR-24; AC-69), on REAL POSTGRESQL.
 *
 * Expected values come from the SPEC, not from running the code:
 *   only an entry that has ended (Đã phục hồi, Hết thời hiệu, Chuyển đình chỉ, Đã gộp, Đóng do đối soát) is archived: an
 *   ACTIVE one is a legal deadline still to follow and the API refuses it;
 *   archiving sets the flag and nothing else of the entry: its status stays, so it moves from the card of its status
 *   to the card "Đã lưu trữ", and the record it is about is not touched;
 *   taking it out of the archive puts it back on the card of its status;
 *   each is one history row and one audit line of metadata (never a value of the entry);
 *   a stale stamp is refused (409), an entry out of reach is not found (404);
 *   the bulk commands do each row by itself and name the reason of every row they did not do.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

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
  const body = http.getResponse() as {
    code: string;
    details: Record<string, unknown>[];
  };
  return { status: http.getStatus(), code: body.code, details: body.details };
}

const ENDED: StayEntryStatus[] = [
  'RESTORED',
  'EXPIRED',
  'MOVED_TO_DISCONTINUATION',
  'MERGED',
  'RECONCILED',
];

run('StayLifecycleService (archive, unarchive) on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let service: StayLifecycleService;
  let queries: StayEntryQueryService;
  const tag = `slc-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;
  /** Permissions this spec added to the shared ADMIN role (and the role itself when it had to be made): removed after. */
  const adminGrants: string[] = [];
  let adminRoleMade: string | null = null;

  const actor = (who: 'officer' | 'editor' | 'admin' = 'officer') => ({
    id: id[who],
    ipAddress: '10.0.0.9',
    userAgent: 'jest',
  });
  /** Reads teams A and B, changes team A only. */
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

  const reload = (entryId: string) =>
    scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });
  const changesOf = (entryId: string) =>
    scratch.db.stayEntryChange.findMany({
      where: { entryId },
      orderBy: { changedAt: 'asc' },
    });
  const auditsOf = (entryId: string) =>
    scratch.db.auditLog.findMany({
      where: { subjectId: entryId },
      orderBy: { createdAt: 'asc' },
    });
  const marker = tag.replace(/-/g, '');

  /** An entry written straight to the table, tagged by its code and its note. */
  const seeded = (over: Partial<Prisma.StayEntryUncheckedCreateInput> = {}) => {
    n += 1;
    return scratch.db.stayEntry.create({
      data: {
        code: `${tag}-e${n}`,
        note: marker,
        register: 'SUSPENSION',
        recordKind: 'CASE',
        source: 'MANUAL',
        content: `${tag} seeded ${n}`,
        decisionNumber: `${n}/${tag}/QĐ-TĐC`,
        decisionDate: new Date('2026-03-10T00:00:00.000Z'),
        assignedTeamId: id.A,
        ...over,
      },
    });
  };

  /** One entry of each ended status (a merged one needs its target). */
  const ended = async (status: StayEntryStatus) => {
    const target =
      status === 'MERGED' ? { mergedIntoId: (await seeded()).id } : {};
    return seeded({ status, endedAt: new Date(), ...target });
  };

  const cards = async (who: 'officer' | 'editor' = 'officer') => {
    const stats = await queries.listStats(
      { id: id[who] },
      { register: 'SUSPENSION', recordKind: 'CASE', tk: [`ghiChu~${marker}`] },
    );
    return Object.fromEntries(stats.cards.map((c) => [c.key, c.count]));
  };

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
    const READS = [
      ['read', 'SuspensionEntry'],
      ['read', 'DiscontinuationEntry'],
      ['read', 'Incident'],
      ['read', 'Case'],
    ] as const;
    const reader = await db.role.create({ data: { name: `${tag}-reader` } });
    const editor = await db.role.create({ data: { name: `${tag}-editor` } });
    for (const [action, subject] of READS)
      for (const role of [reader, editor])
        await db.rolePermission.create({
          data: {
            roleId: role.id,
            permissionId: await permissionId(action, subject),
          },
        });
    for (const subject of ['SuspensionEntry', 'DiscontinuationEntry'])
      await db.rolePermission.create({
        data: {
          roleId: editor.id,
          permissionId: await permissionId('edit', subject),
        },
      });
    for (const [who, role] of [
      ['officer', reader],
      ['editor', editor],
    ] as const)
      id[who] = (
        await db.user.create({
          data: {
            username: `${tag}-${who}`,
            passwordHash: 'x',
            roleId: role.id,
          },
        })
      ).id;
    for (const team of ['A', 'B'])
      id[team] = (
        await db.team.create({
          data: { code: `${tag}-${team}`, name: `${tag} Tổ ${team}` },
        })
      ).id;
    // The administrator: the role every installation has, with the rights to read both registers (the read policy stands
    // for the delete with data as for any command). What this spec adds to the role it takes away again.
    let adminRole = await db.role.findUnique({ where: { name: 'ADMIN' } });
    if (!adminRole) {
      adminRole = await db.role.create({ data: { name: 'ADMIN' } });
      adminRoleMade = adminRole.id;
    }
    const ADMIN_RIGHTS = [
      ...READS,
      ['delete', 'SuspensionEntry'],
      ['delete', 'DiscontinuationEntry'],
    ] as const;
    for (const [action, subject] of ADMIN_RIGHTS) {
      const permission = await permissionId(action, subject);
      const held = await db.rolePermission.findFirst({
        where: { roleId: adminRole.id, permissionId: permission },
      });
      if (!held) {
        await db.rolePermission.create({
          data: { roleId: adminRole.id, permissionId: permission },
        });
        adminGrants.push(permission);
      }
    }
    id.admin = (
      await db.user.create({
        data: {
          username: `${tag}-admin`,
          passwordHash: 'x',
          roleId: adminRole.id,
        },
      })
    ).id;
    await db.userTeam.createMany({
      data: ['officer', 'editor', 'admin'].flatMap((who) =>
        ['A', 'B'].map((team) => ({ userId: id[who], teamId: id[team] })),
      ),
    });
    queries = new StayEntryQueryService(db as never);
    service = new StayLifecycleService(
      db as never,
      new AuditService(db as never),
      queries,
    );
  });

  afterAll(async () => {
    const { db } = scratch;
    try {
      const userIds = (
        await db.user.findMany({
          where: { username: { startsWith: tag } },
          select: { id: true },
        })
      ).map((u) => u.id);
      const entries = (
        await db.stayEntry.findMany({
          where: { code: { startsWith: tag } },
          select: { id: true },
        })
      ).map((e) => e.id);
      await db.auditLog.deleteMany({
        where: {
          OR: [{ userId: { in: userIds } }, { subjectId: { in: entries } }],
        },
      });
      // Merged entries first: they name their target.
      await db.stayEntry.deleteMany({
        where: { id: { in: entries }, mergedIntoId: { not: null } },
      });
      await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
      await db.stayImportBatch.deleteMany({
        where: { createdById: { in: userIds } },
      });
      await db.case.deleteMany({ where: { name: { startsWith: tag } } });
      await db.userTeam.deleteMany({
        where: { user: { username: { startsWith: tag } } },
      });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      if (adminGrants.length > 0)
        await db.rolePermission.deleteMany({
          where: {
            permissionId: { in: adminGrants },
            role: { name: 'ADMIN' },
          },
        });
      if (adminRoleMade)
        await db.role.deleteMany({ where: { id: adminRoleMade } });
    } finally {
      await scratch.close();
    }
  });

  describe('archive', () => {
    it.each(ENDED)(
      'archives an entry that ended %s: the flag is set, the status stays, one history row, one audit line of metadata (AC-69, BR-24)',
      async (status) => {
        const entry = await ended(status);
        const done = await service.archive(
          actor(),
          teamA(),
          entry.id,
          entry.updatedAt,
        );
        const stored = await reload(entry.id);
        expect(done.id).toBe(entry.id);
        expect(stored.archivedAt).not.toBeNull();
        expect(stored.archivedById).toBe(id.officer);
        expect(stored.status).toBe(status);
        // Nothing but the flag, who set it and the stamp moved.
        expect({
          ...stored,
          archivedAt: null,
          archivedById: null,
          updatedAt: entry.updatedAt,
        }).toEqual(entry);
        const changes = await changesOf(entry.id);
        expect(changes).toHaveLength(1);
        expect(changes[0]).toMatchObject({
          kind: STAY_CHANGE_KIND.ARCHIVE,
          changedById: id.officer,
        });
        const audits = await auditsOf(entry.id);
        expect(audits).toHaveLength(1);
        expect(audits[0]).toMatchObject({
          action: STAY_AUDIT.ENTRY_ARCHIVED,
          subject: 'SuspensionEntry',
          userId: id.officer,
        });
        expect(audits[0].metadata).toEqual({
          code: entry.code,
          register: 'SUSPENSION',
          recordKind: 'CASE',
          status,
        });
      },
    );

    it('refuses an entry still in force: it is a legal deadline to follow (409, nothing written)', async () => {
      const entry = await seeded();
      const r = await refusal(
        service.archive(actor(), teamA(), entry.id, entry.updatedAt),
      );
      expect([r.status, r.code, r.details]).toEqual([
        409,
        STAY_ERROR.ARCHIVE_NOT_ENDED,
        [{ status: 'ACTIVE' }],
      ]);
      expect(await reload(entry.id)).toEqual(entry);
      expect(await changesOf(entry.id)).toHaveLength(0);
      expect(await auditsOf(entry.id)).toHaveLength(0);
    });

    it('refuses an entry already archived', async () => {
      const entry = await ended('RESTORED');
      const done = await service.archive(
        actor(),
        teamA(),
        entry.id,
        entry.updatedAt,
      );
      const r = await refusal(
        service.archive(actor(), teamA(), entry.id, done.updatedAt),
      );
      expect([r.status, r.code]).toEqual([409, STAY_ERROR.ALREADY_ARCHIVED]);
    });

    it('a stale stamp is refused with the stamp stored now; an entry out of reach is not found', async () => {
      const entry = await ended('EXPIRED');
      const stale = await refusal(
        service.archive(
          actor(),
          teamA(),
          entry.id,
          new Date(entry.updatedAt.getTime() - 1000),
        ),
      );
      expect([stale.status, stale.code]).toEqual([
        409,
        STAY_ERROR.ENTRY_CHANGED,
      ]);
      const away = await refusal(
        service.archive(actor(), teamB(), entry.id, entry.updatedAt),
      );
      expect([away.status, away.code]).toEqual([
        404,
        STAY_ERROR.ENTRY_NOT_FOUND,
      ]);
      expect(await reload(entry.id)).toEqual(entry);
    });

    it('does not touch the record the entry is about', async () => {
      const kase = await scratch.db.case.create({
        data: {
          name: `${tag} case`,
          assignedTeamId: id.A,
          createdById: id.officer,
          investigatorId: id.officer,
          caseProvenance: 'DIRECT_DISCOVERY',
        },
      });
      const entry = await seeded({
        status: 'RESTORED',
        endedAt: new Date(),
        caseId: kase.id,
        everLinked: true,
      });
      await service.archive(actor(), teamA(), entry.id, entry.updatedAt);
      const after = await scratch.db.case.findUniqueOrThrow({
        where: { id: kase.id },
      });
      expect(after).toEqual(kase);
    });
  });

  describe('unarchive', () => {
    it('puts the entry back where its status is, with one history row and one audit line', async () => {
      const entry = await ended('MOVED_TO_DISCONTINUATION');
      const archived = await service.archive(
        actor(),
        teamA(),
        entry.id,
        entry.updatedAt,
      );
      const back = await service.unarchive(
        actor(),
        teamA(),
        entry.id,
        archived.updatedAt,
      );
      const stored = await reload(entry.id);
      expect(back.id).toBe(entry.id);
      expect(stored.archivedAt).toBeNull();
      expect(stored.archivedById).toBeNull();
      expect(stored.status).toBe('MOVED_TO_DISCONTINUATION');
      expect((await changesOf(entry.id)).map((c) => c.kind)).toEqual([
        STAY_CHANGE_KIND.ARCHIVE,
        STAY_CHANGE_KIND.UNARCHIVE,
      ]);
      expect((await auditsOf(entry.id)).map((a) => a.action)).toEqual([
        STAY_AUDIT.ENTRY_ARCHIVED,
        STAY_AUDIT.ENTRY_UNARCHIVED,
      ]);
    });

    it('refuses an entry that is not archived, and a stale stamp', async () => {
      const entry = await ended('RECONCILED');
      const r = await refusal(
        service.unarchive(actor(), teamA(), entry.id, entry.updatedAt),
      );
      expect([r.status, r.code]).toEqual([409, STAY_ERROR.NOT_ARCHIVED]);
      const archived = await service.archive(
        actor(),
        teamA(),
        entry.id,
        entry.updatedAt,
      );
      const stale = await refusal(
        service.unarchive(actor(), teamA(), entry.id, entry.updatedAt),
      );
      expect(stale.code).toBe(STAY_ERROR.ENTRY_CHANGED);
      expect((await reload(entry.id)).archivedAt).not.toBeNull();
      expect(archived.archivedAt).not.toBeNull();
    });
  });

  describe('the cards (AC-69)', () => {
    it('an archived entry leaves the card of its status for "Đã lưu trữ", and comes back when taken out', async () => {
      const entry = await ended('RESTORED');
      const before = await cards();
      expect(before.restored).toBeGreaterThanOrEqual(1);
      const archived = await service.archive(
        actor(),
        teamA(),
        entry.id,
        entry.updatedAt,
      );
      expect(await cards()).toMatchObject({
        restored: before.restored - 1,
        archived: before.archived + 1,
      });
      await service.unarchive(actor(), teamA(), entry.id, archived.updatedAt);
      expect(await cards()).toEqual(before);
    });
  });

  describe('the bulk commands', () => {
    const rowsOf = (entries: StayEntry[]) =>
      entries.map((e) => ({
        id: e.id,
        expectedUpdatedAt: e.updatedAt.toISOString(),
      }));

    it('archives each row by itself and names the reason of every row it did not do', async () => {
      const restored = await ended('RESTORED');
      const active = await seeded();
      const already = await ended('EXPIRED');
      await service.archive(
        actor('editor'),
        teamA(),
        already.id,
        already.updatedAt,
      );
      const stale = await ended('MERGED');
      const staleRow = {
        id: stale.id,
        expectedUpdatedAt: new Date(
          stale.updatedAt.getTime() - 1000,
        ).toISOString(),
      };
      const out = await seeded({
        status: 'RESTORED',
        endedAt: new Date(),
        assignedTeamId: id.B,
      });

      const result = await service.archiveMany(actor('editor'), teamA(), [
        ...rowsOf([restored, active]),
        {
          id: already.id,
          expectedUpdatedAt: (await reload(already.id)).updatedAt.toISOString(),
        },
        staleRow,
        ...rowsOf([out]),
        {
          id: restored.id,
          expectedUpdatedAt: restored.updatedAt.toISOString(),
        },
      ]);

      expect(result.archived.map((r) => r.id)).toEqual([restored.id]);
      expect(result.refused.map((r) => [r.id, r.code])).toEqual([
        [active.id, STAY_ERROR.ARCHIVE_NOT_ENDED],
        [already.id, STAY_ERROR.ALREADY_ARCHIVED],
        [stale.id, STAY_ERROR.ENTRY_CHANGED],
        [out.id, STAY_ERROR.ENTRY_NOT_FOUND],
      ]);
      expect((await reload(restored.id)).archivedAt).not.toBeNull();
      expect((await reload(active.id)).archivedAt).toBeNull();
    });

    it('takes each row out of the archive by itself', async () => {
      const a = await ended('RESTORED');
      const b = await ended('EXPIRED');
      const notArchived = await ended('RECONCILED');
      const doneA = await service.archive(
        actor('editor'),
        teamA(),
        a.id,
        a.updatedAt,
      );
      const doneB = await service.archive(
        actor('editor'),
        teamA(),
        b.id,
        b.updatedAt,
      );

      const result = await service.unarchiveMany(actor('editor'), teamA(), [
        ...rowsOf([doneA, doneB, notArchived]),
      ]);

      expect(result.unarchived.map((r) => r.id)).toEqual([a.id, b.id]);
      expect(result.refused.map((r) => [r.id, r.code])).toEqual([
        [notArchived.id, STAY_ERROR.NOT_ARCHIVED],
      ]);
    });

    it('refuses every row of a person who does not hold the right to edit the register (the others of the request are not stopped)', async () => {
      const entry = await ended('RESTORED');
      const result = await service.archiveMany(
        actor('officer'),
        teamA(),
        rowsOf([entry]),
      );
      expect(result.archived).toEqual([]);
      expect(result.refused.map((r) => [r.id, r.code])).toEqual([
        [entry.id, STAY_ERROR.BULK_FORBIDDEN],
      ]);
      expect((await reload(entry.id)).archivedAt).toBeNull();
    });
  });
  describe('delete with data (the administrator, AC-72, BR-19)', () => {
    /** What an entry carries that goes with it: every kind of row that names it. */
    const withData = async (
      over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
    ) => {
      const entry = await seeded(over);
      const batch = await scratch.db.stayImportBatch.create({
        data: {
          kind: 'EXCEL',
          register: entry.register,
          createdById: id.admin,
        },
      });
      await scratch.db.stayImportBatchRow.create({
        data: { batchId: batch.id, entryId: entry.id, action: 'ADDED' },
      });
      await scratch.db.stayEntryAccused.createMany({
        data: [
          { entryId: entry.id, fullName: `${tag} Nguyen Van A`, position: 1 },
          { entryId: entry.id, fullName: `${tag} Tran Thi B`, position: 2 },
        ],
      });
      const first = await scratch.db.stayEntryReview.create({
        data: {
          entryId: entry.id,
          reviewedOn: new Date('2026-04-01T00:00:00.000Z'),
          period: 'MONTH',
          content: `${tag} review text`,
          createdById: id.admin,
        },
      });
      // A correction names the row it corrects: the one reference between two rows of the same entry.
      await scratch.db.stayEntryReview.create({
        data: {
          entryId: entry.id,
          reviewedOn: new Date('2026-04-02T00:00:00.000Z'),
          period: 'MONTH',
          correctsReviewId: first.id,
          createdById: id.admin,
        },
      });
      await scratch.db.stayEntryChange.createMany({
        data: [
          { entryId: entry.id, kind: 'CREATE', changedById: id.admin },
          {
            entryId: entry.id,
            kind: 'UPDATE',
            field: 'content',
            changedById: id.admin,
          },
          { entryId: entry.id, kind: 'ARCHIVE', changedById: id.admin },
        ],
      });
      await scratch.db.stayAlertSent.createMany({
        data: [
          {
            entryId: entry.id,
            levelGeneration: 1,
            level: 'GREEN',
            recipientId: id.officer,
          },
          {
            entryId: entry.id,
            levelGeneration: 2,
            level: 'RED',
            recipientId: id.officer,
          },
        ],
      });
      return entry;
    };

    const rowsOf = async (entryId: string) => ({
      entry: await scratch.db.stayEntry.count({ where: { id: entryId } }),
      accused: await scratch.db.stayEntryAccused.count({ where: { entryId } }),
      reviews: await scratch.db.stayEntryReview.count({ where: { entryId } }),
      changes: await scratch.db.stayEntryChange.count({ where: { entryId } }),
      batchRows: await scratch.db.stayImportBatchRow.count({
        where: { entryId },
      }),
      alerts: await scratch.db.stayAlertSent.count({ where: { entryId } }),
    });
    const ALL_THERE = {
      entry: 1,
      accused: 2,
      reviews: 2,
      changes: 3,
      batchRows: 1,
      alerts: 2,
    };
    const ALL_GONE = {
      entry: 0,
      accused: 0,
      reviews: 0,
      changes: 0,
      batchRows: 0,
      alerts: 0,
    };

    const command = (entry: StayEntry, confirmCode: string = entry.code) => ({
      confirmCode,
      expectedUpdatedAt: entry.updatedAt,
    });

    it('says before what goes with the entry: the accused, the reviews, the history, the batch rows, the alert marks', async () => {
      const entry = await withData({ status: 'RESTORED', endedAt: new Date() });
      const impact = await service.deletionWithDataImpact(
        actor('admin'),
        undefined,
        entry.id,
      );
      expect(impact).toEqual({
        id: entry.id,
        code: entry.code,
        status: 'RESTORED',
        accusedCount: 2,
        reviewCount: 2,
        changeCount: 3,
        importRowCount: 1,
        alertCount: 2,
        updatedAt: entry.updatedAt,
      });
      expect(await rowsOf(entry.id)).toEqual(ALL_THERE);
    });

    it.each(['ACTIVE', ...ENDED] as StayEntryStatus[])(
      'deletes an entry %s with every row that names it, and no row of another entry',
      async (status) => {
        const entry = await withData({
          status,
          ...(status === 'ACTIVE' ? {} : { endedAt: new Date() }),
          ...(status === 'MERGED' ? { mergedIntoId: (await seeded()).id } : {}),
          // An entry the registers loaded from the records: the plain delete would refuse its source.
          source: 'LEGACY',
        });
        const bystander = await withData();

        const done = await service.deleteWithData(
          actor('admin'),
          undefined,
          entry.id,
          command(entry),
        );

        expect(done).toEqual({
          id: entry.id,
          code: entry.code,
          accusedCount: 2,
          reviewCount: 2,
          changeCount: 3,
          importRowCount: 1,
          alertCount: 2,
        });
        expect(await rowsOf(entry.id)).toEqual(ALL_GONE);
        // Nothing of another entry went with it.
        expect(await rowsOf(bystander.id)).toEqual(ALL_THERE);
      },
    );

    // The five tables that name an entry take it by CASCADE, so the result above cannot tell whether the service deletes
    // them itself. The statements it sends can: the rows that name the entry go first and the entry last, whatever the
    // foreign keys say (the delete does not rest on how a key happens to be declared).
    it('sends the deletes of the rows that name the entry before the delete of the entry, and none of another entry', async () => {
      const entry = await withData({ status: 'RESTORED', endedAt: new Date() });
      const bystander = await withData();
      const sent: { model: string; operation: string; where: unknown }[] = [];
      const logged = scratch.db.$extends({
        query: {
          $allModels: {
            $allOperations({ model, operation, args, query }) {
              if (operation.startsWith('delete'))
                sent.push({
                  model,
                  operation,
                  where: (args as { where?: unknown }).where,
                });
              return query(args);
            },
          },
        },
      });
      const logging = new StayLifecycleService(
        logged as never,
        new AuditService(logged as never),
        new StayEntryQueryService(logged as never),
      );

      await logging.deleteWithData(
        actor('admin'),
        undefined,
        entry.id,
        command(entry),
      );

      const stay = sent.filter(
        ({ model }) =>
          model.startsWith('StayEntry') ||
          model.startsWith('StayAlert') ||
          model.startsWith('StayImport'),
      );
      expect(
        stay.map(({ model, operation }) => `${model}.${operation}`).sort(),
      ).toEqual(
        [
          'StayAlertSent.deleteMany',
          'StayEntry.delete',
          'StayEntryAccused.deleteMany',
          'StayEntryChange.deleteMany',
          'StayEntryReview.deleteMany',
          'StayImportBatchRow.deleteMany',
        ].sort(),
      );
      // The entry is the last of them.
      expect(stay[stay.length - 1]).toMatchObject({
        model: 'StayEntry',
        operation: 'delete',
      });
      // Every statement names this entry and no other.
      for (const { model, where } of stay)
        expect([model, JSON.stringify(where)].join(' ')).toContain(entry.id);
      expect(JSON.stringify(sent)).not.toContain(bystander.id);
      expect(await rowsOf(bystander.id)).toEqual(ALL_THERE);
    });

    it('takes with it the bells that open the deleted entry, and no other bell', async () => {
      const entry = await withData();
      const other = await withData();
      const bell = (over: Partial<Prisma.NotificationUncheckedCreateInput>) =>
        scratch.db.notification.create({
          data: {
            userId: id.officer,
            type: 'STAY_ALERT_LEVEL',
            title: `${tag} bell`,
            message: `${tag} bell`,
            link: `/so-tam-dinh-chi/${entry.id}`,
            ...over,
          },
        });
      const gone = [await bell({}), await bell({ userId: id.editor })];
      const kept = [
        await bell({ link: `/so-tam-dinh-chi/${other.id}` }),
        await bell({
          type: 'STAY_ALERT_DIGEST',
          link: '/so-tam-dinh-chi?stdc_canh_bao=RED',
        }),
      ];

      await service.deleteWithData(
        actor('admin'),
        undefined,
        entry.id,
        command(entry),
      );

      const left = async (rows: { id: string }[]) =>
        (
          await scratch.db.notification.findMany({
            where: { id: { in: rows.map((row) => row.id) } },
          })
        ).length;
      expect(await left(gone)).toBe(0);
      expect(await left(kept)).toBe(2);
    });

    it('writes one audit line of metadata: the code, the kind and the counts, never a name or a text of the entry (BR-24)', async () => {
      const entry = await withData();
      await service.deleteWithData(
        actor('admin'),
        undefined,
        entry.id,
        command(entry),
      );

      const lines = await auditsOf(entry.id);
      expect(lines).toHaveLength(1);
      expect(lines[0].action).toBe(STAY_AUDIT.ENTRY_DELETED_WITH_DATA);
      expect(lines[0].subject).toBe('SuspensionEntry');
      expect(lines[0].userId).toBe(id.admin);
      expect(lines[0].metadata).toEqual({
        code: entry.code,
        register: 'SUSPENSION',
        recordKind: 'CASE',
        status: 'ACTIVE',
        source: 'MANUAL',
        accusedCount: 2,
        reviewCount: 2,
        changeCount: 3,
        importRowCount: 1,
        alertCount: 2,
      });
      const text = JSON.stringify(lines[0]);
      expect(text).not.toContain('Nguyen Van A');
      expect(text).not.toContain('review text');
      expect(text).not.toContain(entry.content ?? 'no content');
    });

    it('refuses a code typed wrong, or not typed, and deletes nothing (AC-72)', async () => {
      const entry = await withData();
      for (const typed of [
        '',
        `${entry.code}-x`,
        entry.code.slice(1),
        `${tag}-e0`,
      ]) {
        const refused = await refusal(
          service.deleteWithData(
            actor('admin'),
            undefined,
            entry.id,
            command(entry, typed),
          ),
        );
        expect([refused.status, refused.code]).toEqual([
          400,
          STAY_ERROR.DELETE_CODE_MISMATCH,
        ]);
      }
      expect(await rowsOf(entry.id)).toEqual(ALL_THERE);
      expect(await auditsOf(entry.id)).toEqual([]);
    });

    it('refuses a person who is not the administrator, even one who may edit the register, and deletes nothing (AC-72)', async () => {
      const entry = await withData();
      for (const who of ['editor', 'officer'] as const) {
        const refused = await refusal(
          service.deleteWithData(actor(who), teamA(), entry.id, command(entry)),
        );
        expect([refused.status, refused.code]).toEqual([
          403,
          STAY_ERROR.DELETE_WITH_DATA_ADMIN_ONLY,
        ]);
        const impact = await refusal(
          service.deletionWithDataImpact(actor(who), teamA(), entry.id),
        );
        expect([impact.status, impact.code]).toEqual([
          403,
          STAY_ERROR.DELETE_WITH_DATA_ADMIN_ONLY,
        ]);
      }
      expect(await rowsOf(entry.id)).toEqual(ALL_THERE);
    });

    it('refuses an entry that was ever linked to a record, in any status (BR-19)', async () => {
      const everLinked = await withData({
        everLinked: true,
        status: 'RESTORED',
        endedAt: new Date(),
      });
      const kase = await scratch.db.case.create({
        data: {
          name: `${tag} linked case`,
          assignedTeamId: id.A,
          createdById: id.officer,
          investigatorId: id.officer,
          caseProvenance: 'DIRECT_DISCOVERY',
          sensitivity: 'NORMAL',
        },
      });
      const linked = await withData({ caseId: kase.id });
      for (const entry of [everLinked, linked]) {
        const refused = await refusal(
          service.deleteWithData(
            actor('admin'),
            undefined,
            entry.id,
            command(entry),
          ),
        );
        expect([refused.status, refused.code]).toEqual([
          409,
          STAY_ERROR.DELETE_EVER_LINKED,
        ]);
        const impact = await refusal(
          service.deletionWithDataImpact(actor('admin'), undefined, entry.id),
        );
        expect(impact.code).toBe(STAY_ERROR.DELETE_EVER_LINKED);
        expect(await rowsOf(entry.id)).toEqual(ALL_THERE);
      }
    });

    it('refuses an entry something was merged into, and deletes nothing', async () => {
      const target = await withData();
      const merged = await seeded({
        status: 'MERGED',
        endedAt: new Date(),
        mergedIntoId: target.id,
      });

      const refused = await refusal(
        service.deleteWithData(
          actor('admin'),
          undefined,
          target.id,
          command(target),
        ),
      );
      expect(refused.code).toBe(STAY_ERROR.ENTRY_DELETE_HAS_LINKS);
      expect(refused.details).toEqual([{ link: 'mergedFrom' }]);
      expect(await rowsOf(target.id)).toEqual(ALL_THERE);
      expect(await reload(merged.id)).toMatchObject({
        mergedIntoId: target.id,
      });
    });

    // A wrong Excel row whose expiry was recorded leaves two entries that name each other (BR-33, AC-90). The link is
    // RESTRICT, so the only delete there can be is of both, the confirmation naming both (AC-72).
    describe('the chain "tạm đình chỉ → đình chỉ" goes together', () => {
      const chain = async (
        discontinuationOver: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
      ) => {
        const suspension = await withData({
          status: 'MOVED_TO_DISCONTINUATION',
          endedAt: new Date(),
          source: 'EXCEL',
        });
        const discontinuation = await withData({
          register: 'DISCONTINUATION',
          source: 'EXCEL',
          previousEntryId: suspension.id,
          ...discontinuationOver,
        });
        return { suspension, discontinuation };
      };
      const stampsOf = (...entries: StayEntry[]) =>
        entries.map((entry) => ({
          id: entry.id,
          expectedUpdatedAt: entry.updatedAt,
        }));

      it.each(['suspension', 'discontinuation'] as const)(
        'opened from the %s entry: names the other one, and deletes both with every row that names them',
        async (from) => {
          const pair = await chain();
          const opened = pair[from];
          const other =
            from === 'suspension' ? pair.discontinuation : pair.suspension;
          const bystander = await withData();

          const impact = await service.deletionWithDataImpact(
            actor('admin'),
            undefined,
            opened.id,
          );
          expect(impact).toMatchObject({
            code: opened.code,
            accusedCount: 4,
            reviewCount: 4,
            changeCount: 6,
            importRowCount: 2,
            alertCount: 4,
          });
          expect(impact.linked).toEqual([
            {
              id: other.id,
              code: other.code,
              register: other.register,
              status: other.status,
              updatedAt: other.updatedAt,
            },
          ]);

          const done = await service.deleteWithData(
            actor('admin'),
            undefined,
            opened.id,
            { ...command(opened), linked: stampsOf(other) },
          );

          expect(done).toMatchObject({ id: opened.id, accusedCount: 4 });
          expect(await rowsOf(opened.id)).toEqual(ALL_GONE);
          expect(await rowsOf(other.id)).toEqual(ALL_GONE);
          expect(await rowsOf(bystander.id)).toEqual(ALL_THERE);
          for (const [entry, partner] of [
            [opened, other],
            [other, opened],
          ]) {
            const lines = await auditsOf(entry.id);
            expect(lines.map((line) => line.action)).toEqual([
              STAY_AUDIT.ENTRY_DELETED_WITH_DATA,
            ]);
            expect(lines[0].metadata).toEqual({
              code: entry.code,
              register: entry.register,
              recordKind: entry.recordKind,
              status: entry.status,
              source: entry.source,
              accusedCount: 2,
              reviewCount: 2,
              changeCount: 3,
              importRowCount: 1,
              alertCount: 2,
              deletedTogether: [partner.code],
            });
          }
        },
      );

      it('deletes nothing when the other entry was not confirmed, or changed since it was', async () => {
        const { suspension, discontinuation } = await chain();
        const stale = [
          undefined,
          [],
          [{ id: discontinuation.id, expectedUpdatedAt: new Date(0) }],
        ];
        for (const linked of stale) {
          const refused = await refusal(
            service.deleteWithData(actor('admin'), undefined, suspension.id, {
              ...command(suspension),
              linked,
            }),
          );
          expect([refused.status, refused.code]).toEqual([
            409,
            STAY_ERROR.ENTRY_CHANGED,
          ]);
        }
        expect(await rowsOf(suspension.id)).toEqual(ALL_THERE);
        expect(await rowsOf(discontinuation.id)).toEqual(ALL_THERE);
      });

      it('deletes nothing when one entry of the chain was ever linked to a record (BR-19)', async () => {
        const { suspension, discontinuation } = await chain({
          everLinked: true,
        });
        const refused = await refusal(
          service.deleteWithData(actor('admin'), undefined, suspension.id, {
            ...command(suspension),
            linked: stampsOf(discontinuation),
          }),
        );
        expect(refused.code).toBe(STAY_ERROR.DELETE_EVER_LINKED);
        expect(await rowsOf(suspension.id)).toEqual(ALL_THERE);
        expect(await rowsOf(discontinuation.id)).toEqual(ALL_THERE);
      });

      it('deletes nothing when something was merged into one entry of the chain', async () => {
        const { suspension, discontinuation } = await chain();
        await seeded({
          register: 'DISCONTINUATION',
          status: 'MERGED',
          endedAt: new Date(),
          mergedIntoId: discontinuation.id,
        });
        const refused = await refusal(
          service.deletionWithDataImpact(
            actor('admin'),
            undefined,
            suspension.id,
          ),
        );
        expect([refused.code, refused.details]).toEqual([
          STAY_ERROR.ENTRY_DELETE_HAS_LINKS,
          [{ link: 'mergedFrom' }],
        ]);
        expect(await rowsOf(suspension.id)).toEqual(ALL_THERE);
      });

      it('deletes nothing for who may not delete in the register of the other entry', async () => {
        const { suspension, discontinuation } = await chain();
        // Everything is held but the delete of the other register (the reads still answer).
        const held = jest
          .spyOn(CaseGovernanceService.prototype, 'hasEntityPermission')
          .mockImplementation((_tx, _actor, subject, action) =>
            Promise.resolve(
              !(subject === 'DiscontinuationEntry' && action === 'delete'),
            ),
          );
        try {
          await expect(
            service.deleteWithData(actor('admin'), undefined, suspension.id, {
              ...command(suspension),
              linked: stampsOf(discontinuation),
            }),
          ).rejects.toThrow(ForbiddenException);
          expect(held).toHaveBeenCalledWith(
            expect.anything(),
            id.admin,
            'DiscontinuationEntry',
            'delete',
          );
        } finally {
          held.mockRestore();
        }
        expect(await rowsOf(suspension.id)).toEqual(ALL_THERE);
        expect(await rowsOf(discontinuation.id)).toEqual(ALL_THERE);
      });
    });

    it('refuses a stale stamp (409) and an entry out of the reach of the person (404)', async () => {
      const entry = await withData();
      const stale = await refusal(
        service.deleteWithData(actor('admin'), undefined, entry.id, {
          confirmCode: entry.code,
          expectedUpdatedAt: new Date(entry.updatedAt.getTime() - 60_000),
        }),
      );
      expect([stale.status, stale.code]).toEqual([
        409,
        STAY_ERROR.ENTRY_CHANGED,
      ]);
      const outside = await refusal(
        service.deleteWithData(
          actor('admin'),
          {
            teamIds: [id.B],
            userIds: [],
            writableTeamIds: [id.B],
            writableUserIds: [],
          },
          entry.id,
          command(entry),
        ),
      );
      expect([outside.status, outside.code]).toEqual([
        404,
        STAY_ERROR.ENTRY_NOT_FOUND,
      ]);
      expect(await rowsOf(entry.id)).toEqual(ALL_THERE);
    });

    it('is one transaction: a failure after the rows are gone (the audit line) brings every one of them back', async () => {
      const entry = await withData();
      const audit = new AuditService(scratch.db as never);
      jest.spyOn(audit, 'log').mockRejectedValueOnce(new Error('audit down'));
      const failing = new StayLifecycleService(
        scratch.db as never,
        audit,
        queries,
      );

      await expect(
        failing.deleteWithData(
          actor('admin'),
          undefined,
          entry.id,
          command(entry),
        ),
      ).rejects.toThrow('audit down');

      expect(await rowsOf(entry.id)).toEqual(ALL_THERE);
    });
  });
});
