import { randomUUID } from 'node:crypto';
import type { Prisma, StayEntry, StayEntryStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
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

  const actor = (who: 'officer' | 'editor' = 'officer') => ({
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
    await db.userTeam.createMany({
      data: ['officer', 'editor'].flatMap((who) =>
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
      await db.case.deleteMany({ where: { name: { startsWith: tag } } });
      await db.userTeam.deleteMany({
        where: { user: { username: { startsWith: tag } } },
      });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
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
});
